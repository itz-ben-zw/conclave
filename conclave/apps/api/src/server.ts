import fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import { validatorCompiler, serializerCompiler } from 'fastify-type-provider-zod';
import { env } from './lib/env';
import { prismaSessionStore } from './lib/session-store';
import { InMemoryRateLimiter } from './lib/rate-limit';
import { registerRoutes } from './routes';

export interface BuildAppOptions {
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  logger?: boolean;
}

export function buildApp(options: BuildAppOptions = {}) {
  const rateLimiter = new InMemoryRateLimiter(
    options.rateLimitMax ?? 120,
    options.rateLimitWindowMs ?? 60_000
  );
  const app = fastify({
    logger: options.logger ?? true,
    trustProxy: env.TRUST_PROXY === 'true',
    requestTimeout: 30_000,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error, request, reply) => {
    const err = error as Error & { validation?: unknown };
    if (err.name === 'ZodError' || err.validation) {
      return reply.code(400).send({ error: 'Invalid request', details: err.message });
    }

    app.log.error({ err, requestId: request.id }, 'Unhandled API error');
    return reply.code(500).send({ error: 'Internal server error' });
  });

  app.register(cors, {
    origin: env.FRONTEND_URL,
    credentials: true,
  });

  app.register(cookie, {
    secret: env.SESSION_SECRET,
  });

  app.register(session, {
    secret: env.SESSION_SECRET,
    store: prismaSessionStore,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      // The preview web app and API use separate HTTPS origins. Browsers
      // require SameSite=None; Secure for credentialed cross-origin requests.
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    },
  });

  app.get('/health', async () => {
    return { status: 'ok', service: 'conclave-api' };
  });

  app.register(async (api) => {
    api.addHook('preHandler', async (request, reply) => {
      if (request.method === 'OPTIONS') return;

      const userId = request.session?.userId;
      const key = userId ? `user:${userId}` : `ip:${request.ip}`;
      const decision = rateLimiter.consume(key);

      reply.header('X-RateLimit-Limit', String(decision.limit));
      reply.header('X-RateLimit-Remaining', String(decision.remaining));
      reply.header('X-RateLimit-Reset', String(Math.ceil(decision.resetAt / 1_000)));

      if (!decision.allowed) {
        reply.header('Retry-After', String(decision.retryAfterSeconds));
        return reply.code(429).send({
          error: 'Too many requests',
          retryAfterSeconds: decision.retryAfterSeconds,
        });
      }
    });

    registerRoutes(api);
  }, { prefix: '/api/v1' });

  return app;
}

async function start() {
  const app = buildApp();
  const port = Number(env.PORT) || 3001;
  const host = '0.0.0.0';

  try {
    const address = await app.listen({ port, host });
    app.log.info(`Conclave API listening at ${address}`);
  } catch (err) {
    app.log.error(err);
    await app.close();
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void start();
}
