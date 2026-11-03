import { createHash } from 'node:crypto';
import { prisma } from './db';

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}

/**
 * Persists Fastify sessions in PostgreSQL rather than the process-local
 * in-memory store. Only the authenticated user ID is stored.
 */
export const prismaSessionStore = {
  set(
    sessionId: string,
    session: any,
    callback: (error?: Error | null) => void
  ) {
    if (!session.userId) {
      callback(null);
      return;
    }

    const expires = session.cookie?.expires
      ? new Date(session.cookie.expires)
      : new Date(Date.now() + DEFAULT_SESSION_TTL_MS);

    prisma.session.upsert({
      where: { sessionToken: hashSessionId(sessionId) },
      create: {
        sessionToken: hashSessionId(sessionId),
        userId: session.userId,
        expires,
      },
      update: {
        userId: session.userId,
        expires,
      },
    }).then(
      () => callback(null),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)))
    );
  },

  get(
    sessionId: string,
    callback: (error: Error | null, session?: any) => void
  ) {
    prisma.session.findUnique({
      where: { sessionToken: sessionId },
    }).then(async (stored) => {
      if (!stored) {
        callback(null, null);
        return;
      }

      if (stored.expires.getTime() <= Date.now()) {
        await prisma.session.deleteMany({ where: { sessionToken: sessionId } });
        callback(null, null);
        return;
      }

      callback(null, {
        userId: stored.userId,
        cookie: { expires: stored.expires },
      });
    }).catch((error: unknown) => {
      callback(error instanceof Error ? error : new Error(String(error)));
    });
  },

  destroy(sessionId: string, callback: (error?: Error | null) => void) {
    prisma.session.deleteMany({
      where: { sessionToken: sessionId },
    }).then(
      () => callback(null),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)))
    );
  },
};
