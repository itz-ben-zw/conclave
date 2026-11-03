import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './server';

describe('API request rate limiting', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = buildApp({ rateLimitMax: 2, rateLimitWindowMs: 60_000, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('limits unauthenticated requests by source IP and returns retry headers', async () => {
    const first = await app.inject({ method: 'GET', url: '/api/v1/auth/session' });
    const second = await app.inject({ method: 'GET', url: '/api/v1/auth/session' });
    const blocked = await app.inject({ method: 'GET', url: '/api/v1/auth/session' });

    expect(first.statusCode).toBe(401);
    expect(second.statusCode).toBe(401);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['x-ratelimit-limit']).toBe('2');
    expect(blocked.json()).toMatchObject({ error: 'Too many requests' });
  });
});
