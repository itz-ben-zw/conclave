import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';

async function findOwnedRoom(roomId: string, userId: string) {
  return prisma.room.findFirst({
    where: { id: roomId, ownerId: userId },
    select: { id: true },
  });
}

export function registerAutonomousRoutes(app: FastifyInstance) {
  app.post('/rooms/:id/start', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    let roomRun = await prisma.roomRun.findUnique({ where: { roomId } });
    if (!roomRun) {
      roomRun = await prisma.roomRun.create({
        data: { roomId, status: 'running', runSequence: 1, startedAt: new Date() },
      });
    } else if (roomRun.status === 'running') {
      return reply.code(409).send({ error: 'Already running' });
    } else if (roomRun.status === 'paused') {
      return reply.code(409).send({ error: 'Room is paused. Use resume instead.' });
    } else {
      roomRun = await prisma.roomRun.update({
        where: { roomId },
        data: {
          status: 'running',
          currentTurn: 0,
          totalTurns: 0,
          runSequence: { increment: 1 },
          lastAgentId: null,
          pausedAt: null,
          completedAt: null,
          startedAt: new Date(),
        },
      });
    }

    await prisma.$transaction([
      prisma.room.update({
        where: { id: roomId },
        data: { status: 'running', autonomousEnabled: true },
      }),
      prisma.roomEvent.create({
        data: { roomId, eventType: 'autonomous_started', payload: {} },
      }),
    ]);

    return { status: 'running', roomRun };
  });

  app.post('/rooms/:id/pause', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const roomRun = await prisma.roomRun.findUnique({ where: { roomId } });
    if (!roomRun || roomRun.status !== 'running') {
      return reply.code(409).send({ error: 'Room is not currently running' });
    }

    await prisma.$transaction([
      prisma.roomRun.update({
        where: { roomId },
        data: { status: 'paused', pausedAt: new Date() },
      }),
      prisma.room.update({
        where: { id: roomId },
        data: { status: 'paused' },
      }),
      prisma.roomEvent.create({
        data: { roomId, eventType: 'autonomous_paused', payload: {} },
      }),
    ]);

    return { status: 'paused' };
  });

  app.post('/rooms/:id/resume', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const roomRun = await prisma.roomRun.findUnique({ where: { roomId } });
    if (!roomRun || roomRun.status !== 'paused') {
      return reply.code(409).send({ error: 'Room is not paused' });
    }
    const pausedDuration = roomRun.pausedAt ? Date.now() - roomRun.pausedAt.getTime() : 0;
    const adjustedStartedAt = roomRun.startedAt
      ? new Date(roomRun.startedAt.getTime() + pausedDuration)
      : new Date();

    await prisma.$transaction([
      prisma.roomRun.update({
        where: { roomId },
        data: { status: 'running', pausedAt: null, startedAt: adjustedStartedAt },
      }),
      prisma.room.update({
        where: { id: roomId },
        data: { status: 'running', autonomousEnabled: true },
      }),
      prisma.roomEvent.create({
        data: { roomId, eventType: 'autonomous_resumed', payload: {} },
      }),
    ]);

    return { status: 'running' };
  });

  app.post('/rooms/:id/stop', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const roomRun = await prisma.roomRun.findUnique({ where: { roomId } });
    if (!roomRun) return reply.code(409).send({ error: 'Room has not been started' });

    await prisma.$transaction([
      prisma.roomRun.update({
        where: { roomId },
        data: { status: 'completed', completedAt: new Date() },
      }),
      prisma.room.update({
        where: { id: roomId },
        data: { status: 'completed', autonomousEnabled: false },
      }),
      prisma.roomEvent.create({
        data: { roomId, eventType: 'autonomous_stopped', payload: {} },
      }),
    ]);

    return { status: 'completed' };
  });

  app.get('/rooms/:id/status', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id: roomId, ownerId: userId },
      select: { id: true, status: true, autonomousEnabled: true },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const run = await prisma.roomRun.findUnique({ where: { roomId } });
    return {
      status: room.status,
      autonomousEnabled: room.autonomousEnabled,
      run,
    };
  });
}
