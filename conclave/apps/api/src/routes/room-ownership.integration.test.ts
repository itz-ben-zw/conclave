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

describe('room ownership and tenant isolation integration', () => {
  let app: FastifyInstance | undefined;
  const suffix = Date.now();
  const ownerEmail = `conclave-owner-${suffix}@example.test`;
  const otherEmail = `conclave-other-${suffix}@example.test`;
  const password = 'integration-test-password-2026';

  beforeAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    app = buildApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    await prisma.$disconnect();
  });

  it('prevents another authenticated user from reading, writing or controlling a room', async () => {
    const server = app!;

    const ownerRegistration = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ownerEmail, password, name: 'Room Owner' },
    });
    expect(ownerRegistration.statusCode).toBe(201);
    const ownerCookie = sessionCookie(ownerRegistration);

    const otherRegistration = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: otherEmail, password, name: 'Other User' },
    });
    expect(otherRegistration.statusCode).toBe(201);
    const otherCookie = sessionCookie(otherRegistration);

    const roomResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/rooms',
      headers: { cookie: ownerCookie },
      payload: { title: 'Private owner room' },
    });
    expect(roomResponse.statusCode).toBe(201);
    const roomId = roomResponse.json().id as string;

    const otherAgentResponse = await server.inject({
      method: 'POST',
      url: '/api/v1/agents',
      headers: { cookie: otherCookie },
      payload: {
        name: 'Other User Agent',
        provider: 'openai',
        model: 'gpt-4o-mini',
      },
    });
    expect(otherAgentResponse.statusCode).toBe(201);
    const otherAgentId = otherAgentResponse.json().id as string;

    const ownerMessage = await server.inject({
      method: 'POST',
      url: `/api/v1/rooms/${roomId}/messages`,
      headers: { cookie: ownerCookie },
      payload: { content: 'This message belongs to the room owner.' },
    });
    expect(ownerMessage.statusCode).toBe(201);

    const privateRoutes = [
      { method: 'GET', url: `/api/v1/rooms/${roomId}` },
      { method: 'PATCH', url: `/api/v1/rooms/${roomId}`, payload: { title: 'Hijacked room title' } },
      { method: 'DELETE', url: `/api/v1/rooms/${roomId}` },
      { method: 'GET', url: `/api/v1/rooms/${roomId}/messages` },
      { method: 'GET', url: `/api/v1/rooms/${roomId}/agents` },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/agents`, payload: { agentId: otherAgentId, position: 0, enabled: true } },
      { method: 'GET', url: `/api/v1/rooms/${roomId}/memories` },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/memories`, payload: { content: 'Injected room memory' } },
      { method: 'PATCH', url: `/api/v1/rooms/${roomId}/memories/00000000-0000-4000-8000-000000000000`, payload: { content: 'Changed memory' } },
      { method: 'DELETE', url: `/api/v1/rooms/${roomId}/memories/00000000-0000-4000-8000-000000000000` },
      { method: 'GET', url: `/api/v1/rooms/${roomId}/status` },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/messages`, payload: { content: 'Injected message' } },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/start` },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/pause` },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/resume` },
      { method: 'POST', url: `/api/v1/rooms/${roomId}/stop` },
      { method: 'GET', url: `/api/v1/rooms/${roomId}/events` },
    ] as const;

    for (const route of privateRoutes) {
      const response = await server.inject({
        ...route,
        headers: { cookie: otherCookie },
      });
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(404);
    }

    const ownerMessages = await server.inject({
      method: 'GET',
      url: `/api/v1/rooms/${roomId}/messages`,
      headers: { cookie: ownerCookie },
    });
    expect(ownerMessages.statusCode).toBe(200);
    expect(ownerMessages.json()).toHaveLength(1);
    expect(ownerMessages.json()[0].content).toBe('This message belongs to the room owner.');

    const otherRooms = await server.inject({
      method: 'GET',
      url: '/api/v1/rooms',
      headers: { cookie: otherCookie },
    });
    expect(otherRooms.statusCode).toBe(200);
    expect(otherRooms.json()).toHaveLength(0);
  });
});
