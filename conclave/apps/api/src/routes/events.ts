import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';
import { buildRoomEventCursorFilter } from './events.cursor';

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
          select: { id: true, createdAt: true },
        })
      : null;

    if (lastEventId && !lastEvent) {
      return reply.code(400).send({ error: 'Invalid event cursor for this room' });
    }

    // On a new connection, anchor to the newest persisted event using the
    // database's own timestamps. The client refreshes its snapshot on "open";
    // events committed after this query are then delivered by the stream.
    const latestEvent = !lastEventId
      ? await prisma.roomEvent.findFirst({
          where: { roomId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, createdAt: true },
        })
      : null;
    let cursor = lastEvent ?? latestEvent ?? { id: '', createdAt: new Date(0) };

    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    response.write('retry: 3000\n: connected\n\n');

    let closed = false;
    let polling = false;
    let backpressured = response.writableNeedDrain;

    const poll = async () => {
      if (closed || polling || backpressured || response.destroyed) return;
      polling = true;

      try {
        const events = await prisma.roomEvent.findMany({
          where: buildRoomEventCursorFilter(roomId, cursor),
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 500,
        });

        for (const event of events) {
          if (closed || response.destroyed) break;

          // A successful write(false) still queues this frame in Node's writable
          // buffer. Advance only to that accepted frame, then wait for drain.
          const writable = response.write(
            `id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`
          );
          cursor = { id: event.id, createdAt: event.createdAt };

          if (!writable) {
            backpressured = true;
            break;
          }
        }
      } catch (error) {
        app.log.error({ error, roomId }, 'SSE event polling failed');
        if (!response.destroyed && !response.writableNeedDrain) {
          response.write(': temporary event polling error\n\n');
        }
      } finally {
        polling = false;
      }
    };

    const heartbeat = setInterval(() => {
      if (!closed && !response.destroyed && !response.writableNeedDrain) {
        const writable = response.write(': heartbeat\n\n');
        if (!writable) backpressured = true;
      }
    }, 15_000);
    const pollTimer = setInterval(() => void poll(), 1_000);

    const handleDrain = () => {
      backpressured = false;
      void poll();
    };
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearInterval(pollTimer);
      response.off('drain', handleDrain);
      req.raw.socket.off('close', cleanup);
    };

    response.on('drain', handleDrain);
    response.on('close', cleanup);
    req.raw.socket.on('close', cleanup);

    void poll();
  });
}
