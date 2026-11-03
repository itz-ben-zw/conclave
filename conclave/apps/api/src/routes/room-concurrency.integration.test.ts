import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';
import { buildApp } from '../server';

function sessionCookie(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) throw new Error('Expected authentication response to set a session cookie');
  return String(value).split(';')[0]!;
}

describe('room concurrency integration', () => {
  let app: FastifyInstance | undefined;
  let cookie: string;
  const suffix = Date.now();
  const email = `conclave-concurrency-${suffix}@example.test`;
  const password = 'integration-test-password-2026';

  beforeAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    app = buildApp();

    const registration = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password, name: 'Concurrency Test' },
    });
    expect(registration.statusCode).toBe(201);
    cookie = sessionCookie(registration);
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it('allows only one concurrent first-start transition', async () => {
    const server = app!;
    const roomResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/rooms',
      headers: { cookie },
      payload: { title: 'Concurrent start room' },
    });
    expect(roomResponse.statusCode).toBe(201);
    const roomId = roomResponse.json().id as string;

    const responses = await Promise.all([
      server.inject({ method: 'POST', url: `/api/v1/rooms/${roomId}/start`, headers: { cookie } }),
      server.inject({ method: 'POST', url: `/api/v1/rooms/${roomId}/start`, headers: { cookie } }),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const run = await prisma.roomRun.findUnique({ where: { roomId } });
    expect(run?.status).toBe('running');
    expect(run?.runSequence).toBe(1);
    expect(await prisma.roomEvent.count({ where: { roomId, eventType: 'autonomous_started' } })).toBe(1);
  });

  it('allows only one competing pause/stop transition to win', async () => {
    const server = app!;
    const roomResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/rooms',
      headers: { cookie },
      payload: { title: 'Concurrent control room' },
    });
    expect(roomResponse.statusCode).toBe(201);
    const roomId = roomResponse.json().id as string;

    const start = await server.inject({
      method: 'POST',
      url: `/api/v1/rooms/${roomId}/start`,
      headers: { cookie },
    });
    expect(start.statusCode).toBe(200);

    const responses = await Promise.all([
      server.inject({ method: 'POST', url: `/api/v1/rooms/${roomId}/pause`, headers: { cookie } }),
      server.inject({ method: 'POST', url: `/api/v1/rooms/${roomId}/stop`, headers: { cookie } }),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const [run, room] = await Promise.all([
      prisma.roomRun.findUnique({ where: { roomId } }),
      prisma.room.findUnique({ where: { id: roomId } }),
    ]);
    expect(['paused', 'completed']).toContain(run?.status);
    expect(room?.status).toBe(run?.status);
    expect(await prisma.roomEvent.count({
      where: {
        roomId,
        eventType: { in: ['autonomous_paused', 'autonomous_stopped'] },
      },
    })).toBe(1);
  });

  it('enforces the active-agent limit under concurrent additions', async () => {
    const server = app!;
    const roomResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/rooms',
      headers: { cookie },
      payload: { title: 'Concurrent agent limit room' },
    });
    expect(roomResponse.statusCode).toBe(201);
    const roomId = roomResponse.json().id as string;

    const agentIds: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const agentResponse = await server.inject({
        method: 'POST',
        url: '/api/v1/agents',
        headers: { cookie },
        payload: {
          name: `Concurrency Agent ${index}`,
          provider: 'openai',
          model: 'gpt-4o-mini',
        },
      });
      expect(agentResponse.statusCode).toBe(201);
      agentIds.push(agentResponse.json().id as string);
    }

    for (const agentId of agentIds.slice(0, 2)) {
      const response = await server.inject({
        method: 'POST',
        url: `/api/v1/rooms/${roomId}/agents`,
        headers: { cookie },
        payload: { agentId, position: 0, enabled: true },
      });
      expect(response.statusCode).toBe(201);
    }

    const competingAdds = await Promise.all(agentIds.slice(2).map((agentId, index) =>
      server.inject({
        method: 'POST',
        url: `/api/v1/rooms/${roomId}/agents`,
        headers: { cookie },
        payload: { agentId, position: index + 2, enabled: true },
      })
    ));

    expect(competingAdds.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    expect(await prisma.roomMember.count({
      where: { roomId, enabled: true, agentId: { not: null } },
    })).toBe(3);
  });
});
