import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';

export function registerEventRoutes(app: FastifyInstance) {
  app.get('/rooms/:id/events', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id: roomId, ownerId: userId },
      select: { id: true },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const lastEventHeader = req.headers['last-event-id'];
    const lastEventId = Array.isArray(lastEventHeader) ? lastEventHeader[0] : lastEventHeader;
    const lastEvent = lastEventId
      ? await prisma.roomEvent.findFirst({
          where: { id: lastEventId, roomId },
          select: { createdAt: true },
        })
      : null;

    let cursorTime = lastEvent?.createdAt ?? new Date();
    const sentIds = new Set<string>();
    if (lastEventId) sentIds.add(lastEventId);

    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    response.write(': connected\n\n');

    let closed = false;
    let polling = false;

    const poll = async () => {
      if (closed || polling) return;
      polling = true;

      try {
        const queryStartedAt = new Date();
        const events = await prisma.roomEvent.findMany({
          where: {
            roomId,
            createdAt: { gte: new Date(cursorTime.getTime() - 1_000) },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 500,
        });

        for (const event of events) {
          if (sentIds.has(event.id)) continue;
          response.write(`id: ${event.id}\n`);
          response.write(`data: ${JSON.stringify(event)}\n\n`);
          sentIds.add(event.id);
        }

        cursorTime = queryStartedAt;
        if (sentIds.size > 2_000) {
          const keep = Array.from(sentIds).slice(-1_000);
          sentIds.clear();
          for (const id of keep) sentIds.add(id);
        }
      } catch (error) {
        app.log.error({ error, roomId }, 'SSE event polling failed');
        if (!response.destroyed) response.write(': temporary event polling error\n\n');
      } finally {
        polling = false;
      }
    };

    const heartbeat = setInterval(() => {
      if (!closed && !response.destroyed) response.write(': heartbeat\n\n');
    }, 15_000);
    const pollTimer = setInterval(() => void poll(), 1_000);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearInterval(pollTimer);
    };

    response.on('close', cleanup);
    req.raw.socket.on('close', cleanup);

    void poll();
  });
}
