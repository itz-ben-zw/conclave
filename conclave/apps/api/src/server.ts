import fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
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

  // Health check
  app.get('/health', async () => {
    return { status: 'ok', service: 'conclave-api' };
  });

  registerRoutes(app);

  return app;
}

const app = buildApp();

const port = Number(env.PORT) || 3001;
const host = '0.0.0.0';

app.listen({ port, host }, (err, address) => {
  if (err) {
    app.log.error(err);
    process.exit(1);
  }
  app.log.info(`Conclave API listening at ${address}`);
});