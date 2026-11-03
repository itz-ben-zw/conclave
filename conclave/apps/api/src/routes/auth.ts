import type { FastifyInstance } from 'fastify';
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/db';
import { prismaSessionStore } from '../lib/session-store';

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
});

const registrationSchema = credentialsSchema.extend({
  name: z.string().trim().min(1).max(100).optional(),
});

function deriveKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derived) => {
      if (error) reject(error);
      else resolve(derived as Buffer);
    });
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await deriveKey(password, salt)).toString('hex');
  return ['scrypt', salt, derived].join(String.fromCharCode(36));
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [algorithm, salt, hash] = storedHash.split('$');
  if (algorithm !== 'scrypt' || !salt || !hash || !/^[a-f0-9]{128}$/i.test(hash)) {
    return false;
  }

  const actual = await deriveKey(password, salt);
  const expected = Buffer.from(hash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function regenerateSession(session: any): Promise<void> {
  const previousSessionId = session.sessionId;

  await new Promise<void>((resolve, reject) => {
    session.regenerate((error?: Error) => {
      if (error) reject(error);
      else resolve();
    });
  });

  // Some session-store implementations do not remove the old record during
  // regeneration. Explicitly revoke it so a previous cookie cannot stay valid.
  if (previousSessionId) {
    await new Promise<void>((resolve, reject) => {
      prismaSessionStore.destroy(previousSessionId, (error?: Error | null) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

function destroySession(session: any): Promise<void> {
  return new Promise((resolve, reject) => {
    session.destroy((error?: Error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

const authAttemptBuckets = new Map<string, { count: number; resetAt: number }>();
const AUTH_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const AUTH_ATTEMPT_LIMIT = 10;

// Process-local protection for the single-instance MVP. Production deployments
// with multiple API replicas should replace this with a shared Redis limiter.
function consumeAuthAttempt(key: string): number {
  const now = Date.now();
  for (const [bucketKey, bucket] of authAttemptBuckets) {
    if (bucket.resetAt <= now) authAttemptBuckets.delete(bucketKey);
  }
  const current = authAttemptBuckets.get(key);

  if (!current || current.resetAt <= now) {
    authAttemptBuckets.set(key, { count: 1, resetAt: now + AUTH_ATTEMPT_WINDOW_MS });
    return 0;
  }

  if (current.count >= AUTH_ATTEMPT_LIMIT) {
    return Math.ceil((current.resetAt - now) / 1000);
  }

  current.count += 1;
  return 0;
}

export function registerAuthRoutes(app: FastifyInstance) {
  app.post(
    '/auth/register',
    { schema: { body: registrationSchema } },
    async (req, reply) => {
      const retryAfter = consumeAuthAttempt('register:' + req.ip);
      if (retryAfter > 0) {
        return reply.header('Retry-After', String(retryAfter))
          .code(429).send({ error: 'Too many registration attempts. Try again later.' });
      }

      const input = registrationSchema.parse(req.body);
      const email = input.email.toLowerCase();

      try {
        const user = await prisma.user.create({
          data: {
            email,
            name: input.name,
            passwordHash: await hashPassword(input.password),
          },
          select: { id: true, email: true, name: true, image: true },
        });

        await regenerateSession(req.session);
        req.session.userId = user.id;
        authAttemptBuckets.delete('register:' + req.ip);

        return reply.code(201).send({ user });
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          return reply.code(409).send({ error: 'An account with this email already exists' });
        }
        throw error;
      }
    }
  );

  app.post(
    '/auth/sign-in',
    { schema: { body: credentialsSchema } },
    async (req, reply) => {
      const retryAfter = consumeAuthAttempt('sign-in:' + req.ip);
      if (retryAfter > 0) {
        return reply.header('Retry-After', String(retryAfter))
          .code(429).send({ error: 'Too many sign-in attempts. Try again later.' });
      }

      const input = credentialsSchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email: input.email.toLowerCase() },
      });

      if (!user?.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
        return reply.code(401).send({ error: 'Invalid email or password' });
      }

      await regenerateSession(req.session);
      req.session.userId = user.id;
      authAttemptBuckets.delete('sign-in:' + req.ip);

      return {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
        },
      };
    }
  );

  app.get('/auth/session', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, image: true },
    });
    if (!user) {
      await destroySession(req.session);
      return reply.code(401).send({ error: 'Not authenticated' });
    }

    return { user };
  });

  app.post('/auth/sign-out', async (req, reply) => {
    if (req.session) await destroySession(req.session);
    return { ok: true };
  });

  app.get('/auth/providers', async () => {
    return { providers: ['email_password'] };
  });
}
);
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [algorithm, salt, hash] = storedHash.split('$');
  if (algorithm !== 'scrypt' || !salt || !hash || !/^[a-f0-9]{128}$/i.test(hash)) {
    return false;
  }

  const actual = await deriveKey(password, salt);
  const expected = Buffer.from(hash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function regenerateSession(session: any): Promise<void> {
  return new Promise((resolve, reject) => {
    session.regenerate((error?: Error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function destroySession(session: any): Promise<void> {
  return new Promise((resolve, reject) => {
    session.destroy((error?: Error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

export function registerAuthRoutes(app: FastifyInstance) {
  app.post(
    '/auth/register',
    { schema: { body: registrationSchema } },
    async (req, reply) => {
      const input = registrationSchema.parse(req.body);
      const email = input.email.toLowerCase();

      try {
        const user = await prisma.user.create({
          data: {
            email,
            name: input.name,
            passwordHash: await hashPassword(input.password),
          },
          select: { id: true, email: true, name: true, image: true },
        });

        await regenerateSession(req.session);
        req.session.userId = user.id;

        return reply.code(201).send({ user });
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          return reply.code(409).send({ error: 'An account with this email already exists' });
        }
        throw error;
      }
    }
  );

  app.post(
    '/auth/sign-in',
    { schema: { body: credentialsSchema } },
    async (req, reply) => {
      const input = credentialsSchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email: input.email.toLowerCase() },
      });

      if (!user?.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
        return reply.code(401).send({ error: 'Invalid email or password' });
      }

      await regenerateSession(req.session);
      req.session.userId = user.id;

      return {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
        },
      };
    }
  );

  app.get('/auth/session', async (req, reply) => {
    const userId = req.session?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, image: true },
    });
    if (!user) {
      await destroySession(req.session);
      return reply.code(401).send({ error: 'Not authenticated' });
    }

    return { user };
  });

  app.post('/auth/sign-out', async (req, reply) => {
    if (req.session) await destroySession(req.session);
    return { ok: true };
  });

  app.get('/auth/providers', async () => {
    return { providers: ['email_password'] };
  });
}
