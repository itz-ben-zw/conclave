import type { FastifyInstance } from 'fastify';
import {
  CreateMemorySchema,
  CreateUserMemorySchema,
  UpdateMemorySchema,
  UpdateUserMemorySchema,
} from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerMemoryRoutes(app: FastifyInstance) {
  app.get('/agents/:id/memories', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: agentId } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({
      where: { id: agentId, ownerId: userId },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const memories = await prisma.agentMemory.findMany({
      where: {
        agentId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
    return memories;
  });

  app.post(
    '/agents/:id/memories',
    { schema: { body: CreateMemorySchema } },
    async (req, reply) => {
      const userId = (req.session as any)?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { id: agentId } = req.params as { id: string };
      const agent = await prisma.agent.findFirst({
        where: { id: agentId, ownerId: userId },
      });
      if (!agent) return reply.code(404).send({ error: 'Agent not found' });

      const data = CreateMemorySchema.parse(req.body);
      const memory = await prisma.agentMemory.create({
        data: {
          agentId,
          content: data.content,
          confidence: data.confidence ?? 0.8,
          source: data.source ?? 'manual',
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        },
      });
      return reply.code(201).send(memory);
    }
  );

  app.patch('/agents/:id/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: agentId, memoryId } = req.params as { id: string; memoryId: string };
    const agent = await prisma.agent.findFirst({
      where: { id: agentId, ownerId: userId },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const parsed = UpdateMemorySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });

    const data = parsed.data;
    const updated = await prisma.agentMemory.updateMany({
      where: { id: memoryId, agentId },
      data: {
        content: data.content,
        confidence: data.confidence,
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

    const { id: agentId, memoryId } = req.params as { id: string; memoryId: string };
    const agent = await prisma.agent.findFirst({
      where: { id: agentId, ownerId: userId },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const removed = await prisma.agentMemory.deleteMany({ where: { id: memoryId, agentId } });
    if (removed.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return { ok: true };
  });

  app.get('/users/me/memories', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const memories = await prisma.userMemory.findMany({
      where: {
        userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
    return memories;
  });

  app.post(
    '/users/me/memories',
    { schema: { body: CreateUserMemorySchema } },
    async (req, reply) => {
      const userId = (req.session as any)?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const data = CreateUserMemorySchema.parse(req.body);
      const memory = await prisma.userMemory.create({
        data: {
          userId,
          content: data.content,
          confidence: data.confidence,
          source: data.source,
          visibility: data.visibility,
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        },
      });
      return reply.code(201).send(memory);
    }
  );

  app.patch('/users/me/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { memoryId } = req.params as { memoryId: string };
    const parsed = UpdateUserMemorySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });

    const data = parsed.data;
    const updated = await prisma.userMemory.updateMany({
      where: { id: memoryId, userId },
      data: {
        content: data.content,
        confidence: data.confidence,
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

    const { memoryId } = req.params as { memoryId: string };
    const removed = await prisma.userMemory.deleteMany({ where: { id: memoryId, userId } });
    if (removed.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return { ok: true };
  });

  app.patch('/users/me/memory-settings', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    return reply.code(501).send({ error: 'Memory settings are not implemented yet' });
  });
}