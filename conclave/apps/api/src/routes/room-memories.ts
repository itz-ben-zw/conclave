import type { FastifyInstance } from 'fastify';
import { CreateMemorySchema, UpdateMemorySchema } from '@conclave/shared';
import { prisma } from '../lib/db';

async function ownedRoom(roomId: string, userId: string) {
  return prisma.room.findFirst({
    where: { id: roomId, ownerId: userId },
    select: { id: true },
  });
}

export function registerRoomMemoryRoutes(app: FastifyInstance) {
  app.get('/rooms/:id/memories', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    if (!(await ownedRoom(roomId, userId))) {
      return reply.code(404).send({ error: 'Room not found' });
    }

    return prisma.roomMemory.findMany({
      where: {
        roomId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  app.post(
    '/rooms/:id/memories',
    { schema: { body: CreateMemorySchema } },
    async (req, reply) => {
      const userId = req.session?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { id: roomId } = req.params as { id: string };
      if (!(await ownedRoom(roomId, userId))) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      const data = CreateMemorySchema.parse(req.body);
      const memory = await prisma.roomMemory.create({
        data: {
          roomId,
          content: data.content,
          confidence: data.confidence,
          source: data.source,
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        },
      });
      return reply.code(201).send(memory);
    }
  );

  app.patch('/rooms/:id/memories/:memoryId', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId, memoryId } = req.params as { id: string; memoryId: string };
    if (!(await ownedRoom(roomId, userId))) {
      return reply.code(404).send({ error: 'Room not found' });
    }

    const parsed = UpdateMemorySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });

    const data = parsed.data;
    const updated = await prisma.roomMemory.updateMany({
      where: { id: memoryId, roomId },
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
    return prisma.roomMemory.findUnique({ where: { id: memoryId } });
  });

  app.delete('/rooms/:id/memories/:memoryId', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId, memoryId } = req.params as { id: string; memoryId: string };
    if (!(await ownedRoom(roomId, userId))) {
      return reply.code(404).send({ error: 'Room not found' });
    }

    const removed = await prisma.roomMemory.deleteMany({ where: { id: memoryId, roomId } });
    if (removed.count === 0) return reply.code(404).send({ error: 'Memory not found' });
    return { ok: true };
  });
}
