import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateMemorySchema } from '@conclave/shared';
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
      where: { agentId },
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

    const memory = await prisma.agentMemory.update({
      where: { id: memoryId, agentId },
      data: req.body as { content?: string; confidence?: number; source?: string; expiresAt?: string | null },
    });
    return memory;
  });

  app.delete('/agents/:id/memories/:memoryId', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: agentId, memoryId } = req.params as { id: string; memoryId: string };
    const agent = await prisma.agent.findFirst({
      where: { id: agentId, ownerId: userId },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    await prisma.agentMemory.delete({ where: { id: memoryId, agentId } });
    return { ok: true };
  });

  app.get('/users/me/memories', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const memories = await prisma.userMemory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return memories;
  });

  app.patch('/users/me/memory-settings', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    return { ok: true };
  });
}