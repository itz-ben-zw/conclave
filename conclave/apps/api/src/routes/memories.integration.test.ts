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

describe('user memory controls and permissions', () => {
  let app: FastifyInstance | undefined;
  const suffix = Date.now();
  const ownerEmail = `memory-owner-${suffix}@example.test`;
  const agentOwnerEmail = `memory-agent-owner-${suffix}@example.test`;
  const password = 'integration-test-password-2026';
  let ownerId = '';
  let agentOwnerId = '';
  let ownerCookie = '';
  let agentOwnerCookie = '';
  let foreignAgentId = '';

  beforeAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, agentOwnerEmail] } },
    });
    app = buildApp();

    const register = async (email: string, name: string) => {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password, name },
      });
      expect(response.statusCode).toBe(201);
      return sessionCookie(response);
    };

    ownerCookie = await register(ownerEmail, 'Memory Owner');
    agentOwnerCookie = await register(agentOwnerEmail, 'Agent Owner');
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id;
    agentOwnerId = (await prisma.user.findUniqueOrThrow({ where: { email: agentOwnerEmail } })).id;
    const agent = await prisma.agent.create({
      data: {
        ownerId: agentOwnerId,
        name: 'Foreign Agent',
        provider: 'openai',
        model: 'gpt-4o',
      },
    });
    foreignAgentId = agent.id;
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, agentOwnerEmail] } },
    });
    await prisma.$disconnect();
  });

  it('defaults automatic capture off and persists explicit user settings', async () => {
    const unauthenticated = await app!.inject({
      method: 'GET',
      url: '/api/v1/users/me/memory-settings',
    });
    expect(unauthenticated.statusCode).toBe(401);

    const defaults = await app!.inject({
      method: 'GET',
      url: '/api/v1/users/me/memory-settings',
      headers: { cookie: ownerCookie },
    });
    expect(defaults.statusCode).toBe(200);
    expect(defaults.headers['cache-control']).toBe('no-store');
    expect(defaults.json()).toMatchObject({
      memoriesEnabled: true,
      autoCaptureEnabled: false,
      maxPromptMemories: 8,
      maxPromptCharacters: 4_000,
      defaultRetentionDays: null,
    });

    const invalid = await app!.inject({
      method: 'PATCH',
      url: '/api/v1/users/me/memory-settings',
      headers: { cookie: ownerCookie },
      payload: { maxPromptMemories: 21 },
    });
    expect(invalid.statusCode).toBe(400);

    const saved = await app!.inject({
      method: 'PATCH',
      url: '/api/v1/users/me/memory-settings',
      headers: { cookie: ownerCookie },
      payload: {
        memoriesEnabled: true,
        autoCaptureEnabled: false,
        maxPromptMemories: 4,
        maxPromptCharacters: 1_500,
        defaultRetentionDays: 30,
      },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      memoriesEnabled: true,
      autoCaptureEnabled: false,
      maxPromptMemories: 4,
      maxPromptCharacters: 1_500,
      defaultRetentionDays: 30,
    });

    const persisted = await prisma.userMemorySettings.findUniqueOrThrow({
      where: { userId: ownerId },
    });
    expect(persisted.autoCaptureEnabled).toBe(false);
    expect(persisted.defaultRetentionDays).toBe(30);
  });

  it('creates new user memories as private and applies the configured retention default', async () => {
    const response = await app!.inject({
      method: 'POST',
      url: '/api/v1/users/me/memories',
      headers: { cookie: ownerCookie },
      payload: {
        content: 'The user prefers concise technical explanations.',
        kind: 'preference',
        importance: 0.9,
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      userId: ownerId,
      visibility: 'private',
      kind: 'preference',
      importance: 0.9,
      source: 'manual',
    });
    const expiresAt = new Date(response.json().expiresAt).getTime();
    const now = Date.now();
    expect(expiresAt).toBeGreaterThan(now + 29 * 24 * 60 * 60 * 1_000);
    expect(expiresAt).toBeLessThan(now + 31 * 24 * 60 * 60 * 1_000);
  });

  it('allows a user to grant and revoke a specific agent memory permissions without cross-user mutation', async () => {
    const grant = await app!.inject({
      method: 'PUT',
      url: `/api/v1/users/me/memory-permissions/${foreignAgentId}`,
      headers: { cookie: ownerCookie },
      payload: { canRead: true, canWrite: false },
    });
    expect(grant.statusCode).toBe(200);
    expect(grant.json()).toMatchObject({
      userId: ownerId,
      agentId: foreignAgentId,
      canRead: true,
      canWrite: false,
    });

    const listed = await app!.inject({
      method: 'GET',
      url: '/api/v1/users/me/memory-permissions',
      headers: { cookie: ownerCookie },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toHaveLength(1);
    expect(listed.json()[0].agent.name).toBe('Foreign Agent');

    const otherUserRead = await app!.inject({
      method: 'GET',
      url: '/api/v1/users/me/memory-permissions',
      headers: { cookie: agentOwnerCookie },
    });
    expect(otherUserRead.statusCode).toBe(200);
    expect(otherUserRead.json()).toHaveLength(0);

    const otherUserGrant = await app!.inject({
      method: 'PUT',
      url: `/api/v1/users/me/memory-permissions/${foreignAgentId}`,
      headers: { cookie: agentOwnerCookie },
      payload: { canRead: false, canWrite: false },
    });
    expect(otherUserGrant.statusCode).toBe(200);
    expect(await prisma.memoryPermission.findUnique({
      where: { agentId_userId: { agentId: foreignAgentId, userId: ownerId } },
    })).toMatchObject({ canRead: true, canWrite: false });
    expect(await prisma.memoryPermission.findUnique({
      where: { agentId_userId: { agentId: foreignAgentId, userId: agentOwnerId } },
    })).toMatchObject({ canRead: false, canWrite: false });

    const revoked = await app!.inject({
      method: 'DELETE',
      url: `/api/v1/users/me/memory-permissions/${foreignAgentId}`,
      headers: { cookie: ownerCookie },
    });
    expect(revoked.statusCode).toBe(200);
    expect(await prisma.memoryPermission.findUnique({
      where: { agentId_userId: { agentId: foreignAgentId, userId: ownerId } },
    })).toBeNull();
  });

  it('prevents users from reading another user’s memory records', async () => {
    const previousOwnerCount = await prisma.userMemory.count({ where: { userId: ownerId } });
    await prisma.userMemory.create({
      data: {
        userId: ownerId,
        content: 'Owner-only memory record',
        visibility: 'private',
      },
    });

    const ownerRead = await app!.inject({
      method: 'GET',
      url: '/api/v1/users/me/memories',
      headers: { cookie: ownerCookie },
    });
    const otherRead = await app!.inject({
      method: 'GET',
      url: '/api/v1/users/me/memories',
      headers: { cookie: agentOwnerCookie },
    });
    expect(ownerRead.statusCode).toBe(200);
    expect(ownerRead.json()).toHaveLength(previousOwnerCount + 1);
    expect(ownerRead.json().every((memory: { userId: string }) => memory.userId === ownerId)).toBe(true);
    expect(otherRead.statusCode).toBe(200);
    expect(otherRead.json()).toHaveLength(0);
  });
});
