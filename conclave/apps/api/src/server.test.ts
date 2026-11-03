import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './server';

describe('Conclave API bootstrap', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('exposes the health endpoint', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', service: 'conclave-api' });
  });

  it('mounts application routes under /api/v1', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/rooms' });

    expect(response.statusCode).toBe(401);
  });

  it('does not expose application routes outside the versioned prefix', async () => {
    const response = await app.inject({ method: 'GET', url: '/rooms' });

    expect(response.statusCode).toBe(404);
  });
});
