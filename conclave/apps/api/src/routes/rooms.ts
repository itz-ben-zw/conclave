import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateRoomSchema, UpdateRoomSchema } from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerRoomRoutes(app: FastifyInstance) {
  app.get('/rooms', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const rooms = await prisma.room.findMany({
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
    return rooms;
  });

  app.post(
    '/rooms',
    { schema: { body: CreateRoomSchema } },
    async (req, reply) => {
      const userId = (req.session as any)?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { title, autonomousEnabled, turnLimit, maxDiscussionMinutes } =
        req.body as z.infer<typeof CreateRoomSchema>;

      const room = await prisma.room.create({
        data: {
          ownerId: userId,
          title,
          autonomousEnabled: autonomousEnabled ?? false,
          maxConsecutiveTurns: turnLimit ?? 12,
          maxDiscussionMinutes: maxDiscussionMinutes ?? 10,
        },
        include: { members: { include: { agent: true } } },
      });
      return reply.code(201).send(room);
    }
  );

  app.get('/rooms/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id, ownerId: userId },
      include: {
        members: { include: { agent: true }, orderBy: { position: 'asc' } },
        messages: { orderBy: { createdAt: 'asc' }, take: 100 },
      },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });
    return room;
  });

  app.patch('/rooms/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const data = UpdateRoomSchema.parse(req.body);
    const room = await prisma.room.update({
      where: { id, ownerId: userId },
      data,
    });
    return room;
  });

  app.delete('/rooms/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    await prisma.room.delete({ where: { id, ownerId: userId } });
    return { ok: true };
  });
}