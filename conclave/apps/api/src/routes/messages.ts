import type { FastifyInstance } from 'fastify';
import { SendMessageSchema } from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerMessageRoutes(app: FastifyInstance) {
  app.get('/rooms/:id/messages', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id: roomId, ownerId: userId },
      select: { id: true },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const messages = await prisma.message.findMany({
      where: { roomId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return messages.reverse();
  });

  app.post(
    '/rooms/:id/messages',
    { schema: { body: SendMessageSchema } },
    async (req, reply) => {
      const userId = req.session?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { id: roomId } = req.params as { id: string };
      const { content } = SendMessageSchema.parse(req.body);

      const room = await prisma.room.findFirst({
        where: { id: roomId, ownerId: userId },
        select: { id: true },
      });
      if (!room) return reply.code(404).send({ error: 'Room not found' });

      const message = await prisma.$transaction(async (tx) => {
        const created = await tx.message.create({
          data: {
            roomId,
            senderType: 'human',
            senderId: userId,
            content,
          },
        });

        await tx.roomEvent.create({
          data: {
            roomId,
            eventType: 'human_message',
            payload: { messageId: created.id },
          },
        });

        return created;
      });

      return reply.code(201).send(message);
    }
  );
}
