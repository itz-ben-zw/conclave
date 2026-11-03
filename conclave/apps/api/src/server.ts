import fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import { env } from './lib/env';
import { registerRoutes } from './routes';

export function buildApp() {
  const app = fastify({
    logger: true,
    requestTimeout: 30_000,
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
    cookie: {
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    },
    saveUninitialized: false,
  });

  app.get('/health', async () => {
    return { status: 'ok', service: 'conclave-api' };
  });

  // The web client consistently calls /api/v1. Keep all application routes
  // inside that prefix rather than exposing a second, unversioned API.
  app.register(async (api) => {
    registerRoutes(api);
  }, { prefix: '/api/v1' });

  return app;
}

const app = buildApp();
const port = Number(env.PORT) || 3001;
const host = '0.0.0.0';

app.listen({ port, host }, (err, address) => {
  if (err) {
    app.log.error(err);
    process.exitCode = 1;
    return;
  }
  app.log.info(`Conclave API listening at ${address}`);
});
