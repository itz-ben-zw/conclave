import { createHash } from 'node:crypto';
import { prisma } from './db';

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const METADATA_KEY = '__fastifySessionMetadata';

function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}

function sessionExpiry(session: any): Date {
  return session.cookie?.expires
    ? new Date(session.cookie.expires)
    : new Date(Date.now() + DEFAULT_SESSION_TTL_MS);
}

function sessionGeneration(session: any, fallback: string): string {
  return session?.[METADATA_KEY]?.generation ?? fallback;
}

function storeError(message: string) {
  return Object.assign(new Error(message), { code: 'ENOENT' });
}

/**
 * PostgreSQL-backed store for @fastify/session v11.
 * The generation value lets the plugin invalidate stale concurrent sessions
 * after a session ID rotation.
 */
export const prismaSessionStore = {
  set(sessionId: string, session: any, callback: (error?: Error | null) => void) {
    if (!session.userId) {
      callback(null);
      return;
    }

    prisma.session.upsert({
      where: { sessionToken: hashSessionId(sessionId) },
      create: {
        sessionToken: hashSessionId(sessionId),
        userId: session.userId,
        expires: sessionExpiry(session),
        generation: sessionGeneration(session, sessionId),
      },
      update: {
        userId: session.userId,
        expires: sessionExpiry(session),
        generation: sessionGeneration(session, sessionId),
      },
    }).then(
      () => callback(null),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)))
    );
  },

  compareAndSet(
    sessionId: string,
    expectedGeneration: string,
    session: any,
    callback: (error?: Error | null) => void
  ) {
    if (!session.userId) {
      callback(storeError('Cannot persist an unauthenticated session'));
      return;
    }

    prisma.session.updateMany({
      where: {
        sessionToken: hashSessionId(sessionId),
        generation: expectedGeneration,
      },
      data: {
        userId: session.userId,
        expires: sessionExpiry(session),
        generation: sessionGeneration(session, expectedGeneration),
      },
    }).then(
      (result) => callback(
        result.count === 1 ? null : storeError('The session does not exist or has changed')
      ),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)))
    );
  },

  get(sessionId: string, callback: (error: Error | null, session?: any) => void) {
    prisma.session.findUnique({
      where: { sessionToken: hashSessionId(sessionId) },
    }).then(async (stored) => {
      if (!stored) {
        callback(null, null);
        return;
      }

      if (stored.expires.getTime() <= Date.now()) {
        await prisma.session.deleteMany({
          where: { sessionToken: hashSessionId(sessionId) },
        });
        callback(null, null);
        return;
      }

      callback(null, {
        userId: stored.userId,
        cookie: { expires: stored.expires },
        [METADATA_KEY]: { generation: stored.generation },
      });
    }).catch((error: unknown) => {
      callback(error instanceof Error ? error : new Error(String(error)));
    });
  },

  destroy(sessionId: string, callback: (error?: Error | null) => void) {
    prisma.session.deleteMany({
      where: { sessionToken: hashSessionId(sessionId) },
    }).then(
      () => callback(null),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)))
    );
  },
};
