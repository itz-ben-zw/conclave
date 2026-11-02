import type { FastifyInstance } from 'fastify';

export function registerAuthRoutes(app: FastifyInstance) {
  app.get('/auth/session', async (req, reply) => {
    const session = req.session;
    if (!session || !session.userId) {
      return reply.code(401).send({ error: 'Not authenticated' });
    }
    return { user: { id: session.userId } };
  });

  app.post('/auth/sign-out', async (req, reply) => {
    await req.session.destroy();
    return { ok: true };
  });

  app.get('/auth/providers', async () => {
    return { providers: ['google', 'email'] };
  });
}