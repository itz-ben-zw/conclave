import type { FastifyInstance } from 'fastify';
import {
  CreateMemorySchema,
  CreateUserMemorySchema,
  MemoryPermissionSchema,
  UpdateMemorySchema,
  UpdateUserMemorySchema,
  UpdateUserMemorySettingsSchema,
} from '@conclave/shared';
import { prisma } from '../lib/db';

function noStore(reply: { header(name: string, value: string): unknown }) {
  reply.header('Cache-Control', 'no-store');
}

function serializeSettings(settings: {
  memoriesEnabled: boolean;
  autoCaptureEnabled: boolean;
  maxPromptMemories: number;
  maxPromptCharacters: number;
  defaultRetentionDays: number | null;
  updatedAt: Date;
}) {
  return {
    memoriesEnabled: settings.memoriesEnabled,
    autoCaptureEnabled: settings.autoCaptureEnabled,
    maxPromptMemories: settings.maxPromptMemories,
    maxPromptCharacters: settings.maxPromptCharacters,
    defaultRetentionDays: settings.defaultRetentionDays,
    updatedAt: settings.updatedAt.toISOString(),
  };
}

export function registerMemoryRoutes(app: FastifyInstance) {
  app.get('/agents/:id/memories', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { id: agentId } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({ where: { id: agentId, ownerId: userId } });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    return prisma.agentMemory.findMany({
      where: {
        agentId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  app.post('/agents/:id/memories', { schema: { body: CreateMemorySchema } }, async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { id: agentId } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({ where: { id: agentId, ownerId: userId } });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const data = CreateMemorySchema.parse(req.body);
    const memory = await prisma.agentMemory.create({
      data: {
        agentId,
        content: data.content,
        kind: data.kind,
        confidence: data.confidence,
        importance: data.importance,
        source: data.source,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      },
    });
    return reply.code(201).send(memory);
  });

  app.patch('/agents/:id/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { id: agentId, memoryId } = req.params as { id: string; memoryId: string };
    const agent = await prisma.agent.findFirst({ where: { id: agentId, ownerId: userId } });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const parsed = UpdateMemorySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });

    const data = parsed.data;
    const updated = await prisma.agentMemory.updateMany({
      where: { id: memoryId, agentId },
      data: {
        content: data.content,
        kind: data.kind,
        confidence: data.confidence,
        importance: data.importance,
        source: data.source,
        expiresAt: data.expiresAt === undefined
          ? undefined
          : data.expiresAt === null ? null : new Date(data.expiresAt),
      },
    });
    if (updated.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return prisma.agentMemory.findUnique({ where: { id: memoryId } });
  });

  app.delete('/agents/:id/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { id: agentId, memoryId } = req.params as { id: string; memoryId: string };
    const agent = await prisma.agent.findFirst({ where: { id: agentId, ownerId: userId } });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const removed = await prisma.agentMemory.deleteMany({ where: { id: memoryId, agentId } });
    if (removed.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return { ok: true };
  });

  app.get('/users/me/memories', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    return prisma.userMemory.findMany({
      where: {
        userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  app.post('/users/me/memories', { schema: { body: CreateUserMemorySchema } }, async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const data = CreateUserMemorySchema.parse(req.body);
    const settings = await prisma.userMemorySettings.findUnique({
      where: { userId },
      select: { defaultRetentionDays: true },
    });
    const retentionDays = settings?.defaultRetentionDays;
    const expiresAt = data.expiresAt
      ? new Date(data.expiresAt)
      : retentionDays
        ? new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1_000)
        : null;

    const memory = await prisma.userMemory.create({
      data: {
        userId,
        content: data.content,
        kind: data.kind,
        confidence: data.confidence,
        importance: data.importance,
        source: data.source,
        visibility: data.visibility,
        expiresAt,
      },
    });
    return reply.code(201).send(memory);
  });

  app.patch('/users/me/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { memoryId } = req.params as { memoryId: string };
    const parsed = UpdateUserMemorySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });

    const data = parsed.data;
    const updated = await prisma.userMemory.updateMany({
      where: { id: memoryId, userId },
      data: {
        content: data.content,
        kind: data.kind,
        confidence: data.confidence,
        importance: data.importance,
        source: data.source,
        visibility: data.visibility,
        expiresAt: data.expiresAt === undefined
          ? undefined
          : data.expiresAt === null ? null : new Date(data.expiresAt),
      },
    });
    if (updated.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return prisma.userMemory.findUnique({ where: { id: memoryId } });
  });

  app.delete('/users/me/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { memoryId } = req.params as { memoryId: string };
    const removed = await prisma.userMemory.deleteMany({ where: { id: memoryId, userId } });
    if (removed.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return { ok: true };
  });

  app.get('/users/me/memory-settings', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const settings = await prisma.userMemorySettings.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
    return serializeSettings(settings);
  });

  app.patch('/users/me/memory-settings', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const parsed = UpdateUserMemorySettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }

    const settings = await prisma.userMemorySettings.upsert({
      where: { userId },
      create: { userId, ...parsed.data },
      update: parsed.data,
    });
    return serializeSettings(settings);
  });

  // A user grants a specific agent access to this user's memory. A grant is
  // keyed by both agent and memory owner, so one user's permission cannot
  // change another user's access decision for the same agent.
  app.get('/users/me/memory-permissions', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const permissions = await prisma.memoryPermission.findMany({
      where: { userId },
      include: {
        agent: {
          select: { id: true, name: true, provider: true, model: true, ownerId: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return permissions;
  });

  app.put('/users/me/memory-permissions/:agentId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { agentId } = req.params as { agentId: string };
    const parsed = MemoryPermissionSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });

    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      select: { id: true },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const permission = await prisma.memoryPermission.upsert({
      where: { agentId_userId: { agentId, userId } },
      create: { agentId, userId, ...parsed.data },
      update: parsed.data,
    });
    return permission;
  });

  app.delete('/users/me/memory-permissions/:agentId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    noStore(reply);

    const { agentId } = req.params as { agentId: string };
    const removed = await prisma.memoryPermission.deleteMany({ where: { agentId, userId } });
    if (removed.count === 0) return reply.code(404).send({ error: 'Memory permission not found' });
    return { ok: true };
  });
}
