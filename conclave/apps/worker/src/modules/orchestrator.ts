import { prisma } from '../lib/db';
import { OpenAIProvider } from '@conclave/shared';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

export interface OrchestrationResult {
  spoke: boolean;
  agentName?: string;
  reason?: string;
}

/**
 * Runs at most one agent turn. The worker supplies its lock owner so every
 * state-changing transaction can reject a stale worker.
 *
 * Database writes are atomic. Provider execution is not exactly-once: a
 * process can crash after the provider responds but before the response is
 * committed. The message idempotency key prevents duplicate persisted turns;
 * a provider retry may still incur a second API call.
 */
export async function runOrchestrationCycle(
  roomRunId: string,
  lockOwner?: string
): Promise<OrchestrationResult> {
  const now = new Date();
  const roomRun = await prisma.roomRun.findFirst({
    where: {
      id: roomRunId,
      status: 'running',
      ...(lockOwner
        ? { lockOwner, lockExpiresAt: { gt: now } }
        : {}),
    },
    include: { room: true },
  });

  if (!roomRun) {
    return { spoke: false, reason: 'room not running or worker lock not owned' };
  }

  const room = roomRun.room;
  const members = await prisma.roomMember.findMany({
    where: { roomId: room.id, enabled: true, agentId: { not: null } },
    include: { agent: true },
    orderBy: { position: 'asc' },
  });
  const agentMembers = members.filter((member) => member.agent !== null);

  if (agentMembers.length === 0) {
    return { spoke: false, reason: 'no enabled agents' };
  }

  const member = agentMembers[roomRun.currentTurn % agentMembers.length]!;
  const agent = member.agent!;
  const idempotencyKey = `run:${roomRunId}:${roomRun.currentTurn + 1}`;

  let agentRun = await prisma.agentRun.findUnique({
    where: { idempotencyKey },
  });

  if (agentRun?.status === 'completed') {
    return { spoke: false, reason: 'turn already completed' };
  }

  if (agentRun?.status === 'failed') {
    await prisma.roomRun.updateMany({
      where: {
        id: roomRunId,
        status: 'running',
        ...(lockOwner ? { lockOwner } : {}),
      },
      data: { status: 'failed' },
    });
    return { spoke: false, reason: 'previous turn failed' };
  }

  if (!agentRun) {
    agentRun = await prisma.agentRun.create({
      data: {
        agentId: agent.id,
        roomId: room.id,
        status: 'running',
        idempotencyKey,
        startedAt: new Date(),
      },
    });
  }

  const existingMessage = await prisma.message.findUnique({
    where: { idempotencyKey },
  });

  if (existingMessage) {
    await prisma.$transaction(async (tx) => {
      if (lockOwner) {
        const lock = await tx.roomRun.findFirst({
          where: {
            id: roomRunId,
            status: 'running',
            lockOwner,
            lockExpiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!lock) throw new Error('Worker lock lost before recovery commit');
      }

      await tx.roomRun.update({
        where: { id: roomRunId },
        data: {
          currentTurn: roomRun.currentTurn + 1,
          totalTurns: roomRun.totalTurns + 1,
          lastAgentId: agent.id,
        },
      });
      await tx.agentRun.update({
        where: { id: agentRun!.id },
        data: { status: 'completed', completedAt: new Date() },
      });
    });

    return { spoke: true, agentName: agent.name };
  }

  if (!OPENAI_API_KEY) {
    await prisma.agentRun.update({
      where: { id: agentRun.id },
      data: { status: 'failed', completedAt: new Date() },
    });
    throw new Error('OPENAI_API_KEY is not configured');
  }

  const recentMessages = await prisma.message.findMany({
    where: { roomId: room.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  const context = recentMessages
    .reverse()
    .map((message) => `${message.senderType}:${message.senderId ?? 'system'} ${message.content}`)
    .join('\n');

  const provider = new OpenAIProvider({
    provider: 'openai',
    apiKey: OPENAI_API_KEY,
  });
  const systemPrompt = agent.systemPrompt
    ? `You are ${agent.name}, an independent AI participant in a shared group conversation. ${agent.systemPrompt}`
    : `You are ${agent.name}, an independent AI participant in a shared group conversation.`;

  let providerResponseReceived = false;
  try {
    // The same logical turn key is retained when recovering a running AgentRun.
    const response = await provider.generate({
      provider: 'openai',
      model: agent.model,
      systemPrompt,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Recent conversation history:\n${context}\n\nNow it is your turn to speak. Respond to the conversation above as ${agent.name}.`,
        },
      ],
      maxTokens: room.maxResponseTokens,
      temperature: 0.7,
      idempotencyKey,
    });
    providerResponseReceived = true;

    await prisma.$transaction(async (tx) => {
      if (lockOwner) {
        const lock = await tx.roomRun.findFirst({
          where: {
            id: roomRunId,
            status: 'running',
            lockOwner,
            lockExpiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!lock) throw new Error('Worker lock lost before turn commit');
      }

      await tx.message.create({
        data: {
          roomId: room.id,
          senderType: 'agent',
          senderId: agent.id,
          content: response.content,
          providerRequestId: response.providerRequestId ?? undefined,
          idempotencyKey,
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
        where: { id: agentRun.id },
        data: {
          status: 'completed',
          completedAt: new Date(),
          usage: response.tokenUsage ?? undefined,
        },
      });

      await tx.roomEvent.create({
        data: {
          roomId: room.id,
          eventType: 'agent_message',
          payload: { agentId: agent.id, messageIdempotencyKey: idempotencyKey },
        },
      });
    });

    return { spoke: true, agentName: agent.name };
  } catch (error) {
    // If a provider response was received but its DB transaction failed, leave
    // the run recoverable. Marking it failed would lose the chance to reconcile.
    if (!providerResponseReceived) {
      await prisma.agentRun.updateMany({
        where: {
          id: agentRun.id,
          status: 'running',
        },
        data: { status: 'failed', completedAt: new Date() },
      });
    }
    throw error;
  }
}
