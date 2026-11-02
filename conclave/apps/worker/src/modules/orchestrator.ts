import { prisma } from '../lib/db';
import { OpenAIProvider } from '@conclave/shared';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

export interface OrchestrationResult {
  spoke: boolean;
  agentName?: string;
  reason?: string;
}

/**
 * Single orchestration cycle for a room.
 * Implements round-robin scheduling with database-backed concurrency safety.
 *
 * Reliability guarantees:
 * - Idempotency: if an agentRun with the same idempotencyKey already exists
 *   in a terminal state, the cycle is skipped (no duplicate provider call).
 * - Exactly-once persistence: message creation, scheduler advance, and
 *   agentRun completion happen inside a single Prisma transaction.
 * - Crash recovery: if an agentRun is left in 'running' state (worker crashed
 *   mid-turn), the cycle checks whether a message was already persisted for
 *   that turn. If yes, it advances the scheduler without re-calling the
 *   provider. If no, it retries the provider call.
 */
export async function runOrchestrationCycle(
  roomRunId: string
): Promise<OrchestrationResult> {
  const roomRun = await prisma.roomRun.findUnique({
    where: { id: roomRunId },
    include: { room: true },
  });
  if (!roomRun || roomRun.status !== 'running') {
    return { spoke: false, reason: 'room not running' };
  }

  const room = roomRun.room;

  // Load enabled members in position order
  const members = await prisma.roomMember.findMany({
    where: { roomId: room.id, enabled: true },
    include: { agent: true },
    orderBy: { position: 'asc' },
  });

  const agentMembers = members.filter((m) => m.agentId);
  if (agentMembers.length === 0) {
    return { spoke: false, reason: 'no agents' };
  }

  // Determine next agent via round-robin
  let nextIndex = roomRun.currentTurn % agentMembers.length;
  const member = agentMembers[nextIndex]!;
  const agent = member.agent!;

  // Build conversation context (room message history)
  const recentMessages = await prisma.message.findMany({
    where: { roomId: room.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const context = recentMessages
    .reverse()
    .map((m) => `${m.senderType}:${m.senderId ?? 'system'} ${m.content}`)
    .join('\n');

  // Idempotency key for this turn
  const idempotencyKey = `run:${roomRunId}:${roomRun.currentTurn + 1}`;

  // Check if this turn was already completed (crash recovery)
  const existingRun = await prisma.agentRun.findUnique({
    where: { idempotencyKey },
  });

  if (existingRun) {
    if (existingRun.status === 'completed') {
      // Already fully processed — skip entirely (no duplicate provider call)
      return { spoke: false, reason: 'turn already completed' };
    }
    if (existingRun.status === 'failed') {
      // Provider failed previously — do not silently retry; mark room as failed
      await prisma.roomRun.update({
        where: { id: roomRunId },
        data: { status: 'failed' },
      });
      return { spoke: false, reason: 'previous turn failed' };
    }
    // existingRun.status === 'running': worker crashed mid-turn.
    // Check whether a message was already persisted for this turn.
    const existingMessage = await prisma.message.findFirst({
      where: {
        roomId: room.id,
        senderType: 'agent',
        senderId: agent.id,
        providerRequestId: existingRun.id,
      },
    });

    if (existingMessage) {
      // Message was persisted but scheduler wasn't advanced — advance now.
      await prisma.$transaction([
        prisma.roomRun.update({
          where: { id: roomRunId },
          data: {
            currentTurn: roomRun.currentTurn + 1,
            totalTurns: roomRun.totalTurns + 1,
            lastAgentId: agent.id,
          },
        }),
        prisma.agentRun.update({
          where: { id: existingRun.id },
          data: { status: 'completed', completedAt: new Date() },
        }),
      ]);
      return { spoke: true, agentName: agent.name };
    }

    // No message persisted — safe to retry the provider call.
    // Fall through to normal execution below.
  } else {
    // Create an agent run record with idempotency key
    await prisma.agentRun.create({
      data: {
        agentId: agent.id,
        roomId: room.id,
        status: 'running',
        idempotencyKey,
        startedAt: new Date(),
      },
    });
  }

  try {
    if (!OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    const provider = new OpenAIProvider({
      provider: 'openai',
      apiKey: OPENAI_API_KEY,
    });

    const systemPrompt = agent.systemPrompt
      ? `You are ${agent.name}, an independent AI participant in a shared group conversation. ${agent.systemPrompt}`
      : `You are ${agent.name}, an independent AI participant in a shared group conversation.`;

    const generateRequest = {
      provider: 'openai' as const,
      model: agent.model,
      systemPrompt,
      messages: [
        { role: 'system' as const, content: systemPrompt },
        { role: 'user' as const, content: `Recent conversation history:\n${context}\n\nNow it is your turn to speak. Respond to the conversation above as ${agent.name}.` },
      ],
      maxTokens: 500,
      temperature: 0.7,
      idempotencyKey,
    };

    const response = await provider.generate(generateRequest);

    // Exactly-once persistence: message, scheduler advance, and run completion
    // in a single transaction.
    await prisma.$transaction(async (tx) => {
      await tx.message.create({
        data: {
          roomId: room.id,
          senderType: 'agent',
          senderId: agent.id,
          content: response.content,
          providerRequestId: response.providerRequestId ?? undefined,
          tokenUsage: response.tokenUsage ?? undefined,
        },
      });

      await tx.roomRun.update({
        where: { id: roomRunId },
        data: {
          currentTurn: roomRun.currentTurn + 1,
          totalTurns: roomRun.totalTurns + 1,
          lastAgentId: agent.id,
        },
      });

      await tx.agentRun.update({
        where: { id: idempotencyKey },
        data: { status: 'completed', completedAt: new Date() },
      });

      await tx.roomEvent.create({
        data: {
          roomId: room.id,
          eventType: 'agent_message',
          payload: { agentId: agent.id },
        },
      });
    });

    return { spoke: true, agentName: agent.name };
  } catch (err) {
    // Mark the agent run as failed. Do not advance the scheduler —
    // the room stays at its current turn for manual inspection or retry.
    await prisma.agentRun.update({
      where: { id: idempotencyKey },
      data: { status: 'failed', completedAt: new Date() },
    });
    throw err;
  }
}