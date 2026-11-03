import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';

async function findOwnedRoom(roomId: string, userId: string) {
  return prisma.room.findFirst({
    where: { id: roomId, ownerId: userId },
    select: { id: true },
  });
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002';
}

export function registerAutonomousRoutes(app: FastifyInstance) {
  app.post('/rooms/:id/start', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    let roomRun;
    try {
      roomRun = await prisma.$transaction(async (tx) => {
        const existing = await tx.roomRun.findUnique({ where: { roomId } });
        let startedRun;

        if (!existing) {
          startedRun = await tx.roomRun.create({
            data: { roomId, status: 'running', runSequence: 1, startedAt: new Date() },
          });
        } else {
          const transitioned = await tx.roomRun.updateMany({
            where: { roomId, status: { in: ['idle', 'completed', 'failed'] } },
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
          if (transitioned.count !== 1) return null;
          startedRun = await tx.roomRun.findUnique({ where: { roomId } });
        }

        if (!startedRun) return null;
        await tx.room.update({
          where: { id: roomId },
          data: { status: 'running', autonomousEnabled: true },
        });
        await tx.roomEvent.create({
          data: { roomId, eventType: 'autonomous_started', payload: {} },
        });
        return startedRun;
      });
    } catch (error) {
      // Two first-start requests can both observe no row. The unique roomId
      // constraint elects one winner; the other request becomes a clean conflict.
      if (isUniqueConstraintError(error)) {
        return reply.code(409).send({ error: 'Room is already starting or running' });
      }
      throw error;
    }

    if (!roomRun) {
      const current = await prisma.roomRun.findUnique({ where: { roomId } });
      if (current?.status === 'paused') {
        return reply.code(409).send({ error: 'Room is paused. Use resume instead.' });
      }
      return reply.code(409).send({ error: 'Room is already running or cannot be started' });
    }

    return { status: 'running', roomRun };
  });

  app.post('/rooms/:id/pause', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const transitioned = await prisma.$transaction(async (tx) => {
      const result = await tx.roomRun.updateMany({
        where: { roomId, status: 'running' },
        data: { status: 'paused', pausedAt: new Date() },
      });
      if (result.count !== 1) return false;

      await tx.room.update({
        where: { id: roomId },
        data: { status: 'paused' },
      });
      await tx.roomEvent.create({
        data: { roomId, eventType: 'autonomous_paused', payload: {} },
      });
      return true;
    });

    if (!transitioned) {
      return reply.code(409).send({ error: 'Room is not currently running' });
    }
    return { status: 'paused' };
  });

  app.post('/rooms/:id/resume', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const transitioned = await prisma.$transaction(async (tx) => {
      const existing = await tx.roomRun.findUnique({ where: { roomId } });
      if (!existing || existing.status !== 'paused') return false;

      const pausedDuration = existing.pausedAt
        ? Date.now() - existing.pausedAt.getTime()
        : 0;
      const adjustedStartedAt = existing.startedAt
        ? new Date(existing.startedAt.getTime() + pausedDuration)
        : new Date();

      const result = await tx.roomRun.updateMany({
        where: {
          roomId,
          status: 'paused',
          pausedAt: existing.pausedAt,
          startedAt: existing.startedAt,
        },
        data: {
          status: 'running',
          pausedAt: null,
          startedAt: adjustedStartedAt,
        },
      });
      if (result.count !== 1) return false;

      await tx.room.update({
        where: { id: roomId },
        data: { status: 'running', autonomousEnabled: true },
      });
      await tx.roomEvent.create({
        data: { roomId, eventType: 'autonomous_resumed', payload: {} },
      });
      return true;
    });

    if (!transitioned) return reply.code(409).send({ error: 'Room is not paused' });
    return { status: 'running' };
  });

  app.post('/rooms/:id/stop', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await findOwnedRoom(roomId, userId);
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    const transitioned = await prisma.$transaction(async (tx) => {
      const result = await tx.roomRun.updateMany({
        where: { roomId, status: { in: ['running', 'paused'] } },
        data: { status: 'completed', completedAt: new Date() },
      });
      if (result.count !== 1) return false;

      await tx.room.update({
        where: { id: roomId },
        data: { status: 'completed', autonomousEnabled: false },
      });
      await tx.roomEvent.create({
        data: { roomId, eventType: 'autonomous_stopped', payload: {} },
      });
      return true;
    });

    if (!transitioned) {
      return reply.code(409).send({ error: 'Room is not currently running or paused' });
    }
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
