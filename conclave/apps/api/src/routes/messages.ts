import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SendMessageSchema } from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerMessageRoutes(app: FastifyInstance) {
  app.get('/rooms/:id/messages', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const messages = await prisma.message.findMany({
      where: { roomId: id },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return messages;
  });

  app.post(
    '/rooms/:id/messages',
    { schema: { body: SendMessageSchema } },
    async (req, reply) => {
      const userId = (req.session as any)?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { id: roomId } = req.params as { id: string };
      const { content } = SendMessageSchema.parse(req.body);

      const room = await prisma.room.findUnique({ where: { id: roomId } });
      if (!room) return reply.code(404).send({ error: 'Room not found' });

      const message = await prisma.message.create({
        data: {
          roomId,
          senderType: 'human',
          senderId: userId,
          content,
        },
      });

      // Signal the orchestrator/worker that a human message arrived
      await prisma.roomEvent.create({
        data: {
          roomId,
          eventType: 'human_message',
          payload: { messageId: message.id },
        },
      });

      return reply.code(201).send(message);
    }
  );
}