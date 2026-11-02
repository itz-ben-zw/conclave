import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AutonomousControlSchema } from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerAutonomousRoutes(app: FastifyInstance) {
  app.post('/rooms/:id/start', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await prisma.room.findFirst({
      where: { id: roomId, ownerId: userId },
    });
    if (!room) return reply.code(404).send({ error: 'Room not found' });

    let roomRun = await prisma.roomRun.findUnique({ where: { roomId } });
    if (!roomRun) {
      roomRun = await prisma.roomRun.create({
        data: { roomId, status: 'running' },
      });
    } else if (roomRun.status === 'running') {
      return reply.code(409).send({ error: 'Already running' });
    } else {
      roomRun = await prisma.roomRun.update({
        where: { roomId },
        data: { status: 'running', currentTurn: roomRun.currentTurn },
      });
    }

    await prisma.room.update({
      where: { id: roomId },
      data: { status: 'running', autonomousEnabled: true },
    });

    await prisma.roomEvent.create({
      data: { roomId, eventType: 'autonomous_started', payload: {} },
    });

    return { status: 'running', roomRun };
  });

  app.post('/rooms/:id/pause', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    await prisma.roomRun.update({
      where: { roomId },
      data: { status: 'paused', pausedAt: new Date() },
    });
    await prisma.room.update({
      where: { id: roomId },
      data: { status: 'paused' },
    });
    return { status: 'paused' };
  });

  app.post('/rooms/:id/resume', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    await prisma.roomRun.update({
      where: { roomId },
      data: { status: 'running' },
    });
    await prisma.room.update({
      where: { id: roomId },
      data: { status: 'running' },
    });
    return { status: 'running' };
  });

  app.post('/rooms/:id/stop', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    await prisma.roomRun.update({
      where: { roomId },
      data: { status: 'completed', completedAt: new Date() },
    });
    await prisma.room.update({
      where: { id: roomId },
      data: { status: 'completed', autonomousEnabled: false },
    });
    return { status: 'completed' };
  });

  app.get('/rooms/:id/status', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id: roomId } = req.params as { id: string };
    const room = await prisma.room.findUnique({ where: { id: roomId } });
    const run = await prisma.roomRun.findUnique({ where: { roomId } });
    return {
      status: room?.status,
      autonomousEnabled: room?.autonomousEnabled,
      run,
    };
  });
}