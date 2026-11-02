import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockPrisma } from '../__mocks__/db';
import { runOrchestrationCycle } from './orchestrator';

vi.mock('@conclave/db', () => ({ prisma: mockPrisma }));

const mockCreate = vi.fn();

vi.mock('openai', () => ({
  default: class OpenAI {
    responses = { create: mockCreate };
    models = { list: vi.fn().mockResolvedValue({ data: [] }) };
    constructor(_config: { apiKey?: string; baseURL?: string }) {}
  },
}));

process.env.OPENAI_API_KEY = 'sk-test-fake-key-for-integration-tests';

async function setupRoom() {
  const { roomId, agentAId, agentBId, roomRunId } = await mockPrisma.seedRoomWithTwoAgents();
  return { roomId, agentAId, agentBId, roomRunId };
}

describe('Worker Orchestrator Integration', () => {
  beforeEach(() => {
    mockPrisma.reset();
    mockCreate.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('selects agents in round-robin order (A, B, A, B)', async () => {
    const { roomRunId } = await setupRoom();

    mockCreate
      .mockResolvedValueOnce({ id: 'resp_1', output_text: 'Agent A turn 1', usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } })
      .mockResolvedValueOnce({ id: 'resp_2', output_text: 'Agent B turn 1', usage: { input_tokens: 12, output_tokens: 6, total_tokens: 18 } })
      .mockResolvedValueOnce({ id: 'resp_3', output_text: 'Agent A turn 2', usage: { input_tokens: 14, output_tokens: 7, total_tokens: 21 } })
      .mockResolvedValueOnce({ id: 'resp_4', output_text: 'Agent B turn 2', usage: { input_tokens: 16, output_tokens: 8, total_tokens: 24 } });

    const r1 = await runOrchestrationCycle(roomRunId);
    expect(r1.spoke).toBe(true);
    expect(r1.agentName).toBe('ChatGPT');

    const r2 = await runOrchestrationCycle(roomRunId);
    expect(r2.spoke).toBe(true);
    expect(r2.agentName).toBe('Gemini');

    const r3 = await runOrchestrationCycle(roomRunId);
    expect(r3.spoke).toBe(true);
    expect(r3.agentName).toBe('ChatGPT');

    const r4 = await runOrchestrationCycle(roomRunId);
    expect(r4.spoke).toBe(true);
    expect(r4.agentName).toBe('Gemini');

    const roomRun = mockPrisma.getRoomRun(roomRunId)!;
    expect(roomRun.currentTurn).toBe(4);
    expect(roomRun.totalTurns).toBe(4);
  });

  it('persists generated responses as messages with correct metadata', async () => {
    const { roomRunId, roomId } = await setupRoom();

    mockCreate.mockResolvedValueOnce({
      id: 'resp_persist_1',
      output_text: 'This is a test response from ChatGPT.',
      usage: { input_tokens: 20, output_tokens: 10, total_tokens: 30 },
    });

    const result = await runOrchestrationCycle(roomRunId);
    expect(result.spoke).toBe(true);

    const messages = mockPrisma.getRoomMessages(roomId);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('This is a test response from ChatGPT.');
    expect(messages[0].senderType).toBe('agent');
    expect(messages[0].providerRequestId).toBe('resp_persist_1');

    const runs = mockPrisma.getRoomAgentRuns(roomId);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('completed');
    expect(runs[0].idempotencyKey).toBe(`run:${roomRunId}:1`);
  });

  it('passes conversation context to the next agent', async () => {
    const { roomRunId } = await setupRoom();

    mockCreate.mockResolvedValueOnce({
      id: 'resp_ctx_1',
      output_text: 'Agent A says hello.',
      usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    });
    await runOrchestrationCycle(roomRunId);

    mockCreate.mockResolvedValueOnce({
      id: 'resp_ctx_2',
      output_text: 'Agent B acknowledges.',
      usage: { input_tokens: 15, output_tokens: 5, total_tokens: 20 },
    });
    await runOrchestrationCycle(roomRunId);

    expect(mockCreate).toHaveBeenCalledTimes(2);
    const secondCallArgs = mockCreate.mock.calls[1][0];
    const userMessage = secondCallArgs.messages.find(
      (m: { role: string }) => m.role === 'user'
    );
    expect(userMessage.content).toContain('Agent A says hello.');
  });

  it('does not execute a turn when room status is paused', async () => {
    const { roomRunId } = await setupRoom();

    const roomRun = mockPrisma.getRoomRun(roomRunId)!;
    roomRun.status = 'paused';

    const result = await runOrchestrationCycle(roomRunId);
    expect(result.spoke).toBe(false);
    expect(result.reason).toBe('room not running');
    expect(mockCreate).not.toHaveBeenCalled();
  });


  it('recovers from crash: advances scheduler when message already persisted', async () => {
    const { roomRunId, roomId, agentAId } = await setupRoom();

    const idempotencyKey = `run:${roomRunId}:1`;
    const agentRun = await mockPrisma.agentRunCreate({
      data: {
        agentId: agentAId,
        roomId,
        status: 'running',
        idempotencyKey,
        startedAt: new Date(),
      },
    });

    await mockPrisma.messageCreate({
      data: {
        roomId,
        senderType: 'agent',
        senderId: agentAId,
        content: 'Crash-recovered response.',
        providerRequestId: agentRun.id,
        tokenUsage: null,
      },
    });

    const result = await runOrchestrationCycle(roomRunId);
    expect(result.spoke).toBe(true);
    expect(result.agentName).toBe('ChatGPT');
    expect(mockCreate).not.toHaveBeenCalled();

    const roomRun = mockPrisma.getRoomRun(roomRunId)!;
    expect(roomRun.currentTurn).toBe(1);

    const updatedRun = mockPrisma.getRoomAgentRuns(roomId)[0];
    expect(updatedRun.status).toBe('completed');
  });

  it('recovers from crash: retries provider when no message was persisted', async () => {
    const { roomRunId, roomId, agentAId } = await setupRoom();

    const idempotencyKey = `run:${roomRunId}:1`;
    await mockPrisma.agentRunCreate({
      data: {
        agentId: agentAId,
        roomId,
        status: 'running',
        idempotencyKey,
        startedAt: new Date(),
      },
    });

    mockCreate.mockResolvedValueOnce({
      id: 'resp_retry_1',
      output_text: 'Retried response after crash.',
      usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    });

    const result = await runOrchestrationCycle(roomRunId);
    expect(result.spoke).toBe(true);
    expect(result.agentName).toBe('ChatGPT');
    expect(mockCreate).toHaveBeenCalledTimes(1);

    const messages = mockPrisma.getRoomMessages(roomId);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('Retried response after crash.');

    const roomRun = mockPrisma.getRoomRun(roomRunId)!;
    expect(roomRun.currentTurn).toBe(1);
  });

  it('returns no-agents reason when room has no enabled agents', async () => {
    const room: any = {
      id: 'room_empty',
      ownerId: 'user_1',
      title: 'Empty',
      status: 'idle',
      autonomousEnabled: false,
      maxConsecutiveTurns: 12,
      maxDiscussionMinutes: 10,
      maxResponseTokens: 500,
      maxActiveAgents: 3,
      humanStopEnabled: true,
    };
    mockPrisma['rooms'].set(room.id, room);

    const roomRun: any = {
      id: 'run_empty',
      roomId: room.id,
      status: 'running',
      currentTurn: 0,
      totalTurns: 0,
      lastAgentId: null,
      startedAt: new Date(),
      pausedAt: null,
      completedAt: null,
      heartbeatAt: null,
      lockOwner: null,
      lockExpiresAt: null,
      room,
    };
    mockPrisma['roomRuns'].set(roomRun.id, roomRun);

    const result = await runOrchestrationCycle(roomRun.id);
    expect(result.spoke).toBe(false);
    expect(result.reason).toBe('no agents');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('throws when OPENAI_API_KEY is not configured', async () => {
    const { roomRunId, roomId } = await setupRoom();

    const originalKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = '';

    try {
      await expect(runOrchestrationCycle(roomRunId)).rejects.toThrow(
        'OPENAI_API_KEY is not configured'
      );

      const runs = mockPrisma.getRoomAgentRuns(roomId);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('failed');
    } finally {
      process.env.OPENAI_API_KEY = originalKey;
    }
  });
});
  it('does not execute a turn when room status is completed', async () => {
    const { roomRunId } = await setupRoom();

    const roomRun = mockPrisma.getRoomRun(roomRunId)!;
    roomRun.status = 'completed';

    const result = await runOrchestrationCycle(roomRunId);
    expect(result.spoke).toBe(false);
    expect(result.reason).toBe('room not running');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('marks agent run as failed and re-throws on provider error', async () => {
    const { roomRunId, roomId } = await setupRoom();

    const apiError = new Error('Rate limit exceeded') as any;
    apiError.status = 429;
    apiError.code = 'rate_limit_exceeded';
    mockCreate.mockRejectedValue(apiError);

    await expect(runOrchestrationCycle(roomRunId)).rejects.toThrow('OpenAI API error (429)');

    const runs = mockPrisma.getRoomAgentRuns(roomId);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('failed');

    const roomRun = mockPrisma.getRoomRun(roomRunId)!;
    expect(roomRun.currentTurn).toBe(0);
  });