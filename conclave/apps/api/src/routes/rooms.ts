import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AddRoomAgentSchema,
  CreateRoomSchema,
  UpdateRoomSchema,
} from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerRoomRoutes(app: FastifyInstance) {
  app.get('/rooms', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    return prisma.room.findMany({
      where: { ownerId: userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        members: {
          include: { agent: true },
          orderBy: { position: 'asc' },
        },
        _count: { select: { messages: true } },
      },
    });
  });

  app.post(
    '/rooms',
    { schema: { body: CreateRoomSchema } },
    async (req, reply) => {
      const userId = req.session?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const {
        title,
        autonomousEnabled,
        turnLimit,
        maxDiscussionMinutes,
        maxResponseTokens,
      } = req.body as z.infer<typeof CreateRoomSchema>;

      const room = await prisma.room.create({
        data: {
          ownerId: userId,
          title,
          autonomousEnabled: autonomousEnabled ?? false,
          maxConsecutiveTurns: turnLimit ?? 12,
          maxDiscussionMinutes: maxDiscussionMinutes ?? 10,
          maxResponseTokens: maxResponseTokens ?? 500,
        },
        include: { members: { include: { agent: true } } },
      });
      return reply.code(201).send(room);
    }
  );

  app.get('/rooms/:id', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id, ownerId: userId },
      include: {
        members: { include: { agent: true }, orderBy: { position: 'asc' } },
        messages: { orderBy: { createdAt: 'desc' }, take: 100 },
      },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });
    room.messages.reverse();
    return room;
  });

  app.get('/rooms/:id/agents', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id: roomId, ownerId: userId },
      select: { id: true },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    return prisma.roomMember.findMany({
      where: { roomId, agentId: { not: null } },
      include: { agent: true },
      orderBy: { position: 'asc' },
    });
  });

  app.post(
    '/rooms/:id/agents',
    { schema: { body: AddRoomAgentSchema } },
    async (req, reply) => {
      const userId = req.session?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { id: roomId } = req.params as { id: string };
      const { agentId, position, enabled } = AddRoomAgentSchema.parse(req.body);

      const room = await prisma.room.findFirst({
        where: { id: roomId, ownerId: userId },
        select: { id: true, maxActiveAgents: true },
      });
      if (!room) return reply.code(404).send({ error: 'Room not found' });

      const agent = await prisma.agent.findFirst({
        where: { id: agentId, ownerId: userId },
        select: { id: true },
      });
      if (!agent) return reply.code(404).send({ error: 'Agent not found' });

      try {
        const result = await prisma.$transaction(async (tx) => {
          // Updating the room row takes a PostgreSQL row lock. Concurrent
          // additions to this room serialize here, so each count sees the
          // previous transaction's committed membership.
          const lockedRoom = await tx.room.update({
            where: { id: roomId },
            data: { updatedAt: new Date() },
            select: { id: true, maxActiveAgents: true },
          });

          if (enabled) {
            const activeCount = await tx.roomMember.count({
              where: { roomId, enabled: true, agentId: { not: null } },
            });
            if (activeCount >= lockedRoom.maxActiveAgents) {
              return { limitReached: true as const };
            }
          }

          const member = await tx.roomMember.create({
            data: { roomId, agentId, position, enabled },
            include: { agent: true },
          });
          return { member };
        });

        if ('limitReached' in result) {
          return reply.code(409).send({ error: 'Room has reached its active-agent limit' });
        }
        return reply.code(201).send(result.member);
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          return reply.code(409).send({ error: 'Agent is already in this room' });
        }
        throw error;
      }
    }
  );

  app.delete('/rooms/:id/agents/:agentId', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId, agentId } = req.params as { id: string; agentId: string };
    const room = await prisma.room.findFirst({
      where: { id: roomId, ownerId: userId },
      select: { id: true },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const removed = await prisma.roomMember.deleteMany({
      where: { roomId, agentId },
    });
    if (removed.count === 0) return reply.code(404).send({ error: 'Agent is not in this room' });

    return { ok: true };
  });

  app.patch('/rooms/:id', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const parsed = UpdateRoomSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    const data = parsed.data;
    const updated = await prisma.room.updateMany({
      where: { id, ownerId: userId },
      data: {
        title: data.title,
        autonomousEnabled: data.autonomousEnabled,
        maxConsecutiveTurns: data.turnLimit,
        maxDiscussionMinutes: data.maxDiscussionMinutes,
        maxResponseTokens: data.maxResponseTokens,
      },
    });
    if (updated.count === 0) return reply.code(404).send({ error: 'Room not found' });

    return prisma.room.findFirst({ where: { id, ownerId: userId } });
  });

  app.delete('/rooms/:id', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const deleted = await prisma.room.deleteMany({ where: { id, ownerId: userId } });
    if (deleted.count === 0) return reply.code(404).send({ error: 'Room not found' });
    return { ok: true };
  });
}
