import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateAgentSchema, UpdateAgentSchema } from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerAgentRoutes(app: FastifyInstance) {
  app.get('/agents', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const agents = await prisma.agent.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'desc' },
    });
    return agents;
  });

  app.post(
    '/agents',
    { schema: { body: CreateAgentSchema } },
    async (req, reply) => {
      const userId = (req.session as any)?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const data = CreateAgentSchema.parse(req.body);
      const agent = await prisma.agent.create({
        data: { ownerId: userId, ...data },
      });
      return reply.code(201).send(agent);
    }
  );

  app.get('/agents/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({
      where: { id, ownerId: userId },
      include: { memberships: { include: { room: true } } },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });
    return agent;
  });

  app.patch('/agents/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const data = UpdateAgentSchema.parse(req.body);
    const agent = await prisma.agent.update({
      where: { id, ownerId: userId },
      data,
    });
    return agent;
  });

  app.delete('/agents/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    await prisma.agent.delete({ where: { id, ownerId: userId } });
    return { ok: true };
  });

  app.post('/agents/:id/test', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({
      where: { id, ownerId: userId },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    return { provider: agent.provider, model: agent.model, ok: true };
  });
}