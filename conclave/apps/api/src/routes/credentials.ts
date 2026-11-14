import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ProviderNameSchema, encryptProviderCredential, loadCredentialEncryptionKey } from '@conclave/shared';
import { prisma } from '../lib/db';
import {
  encryptProviderCredential,
  loadCredentialEncryptionKey,
} from '@conclave/shared';

const credentialBodySchema = z.object({
  apiKey: z.string().min(1).max(4_096),
});

function getAuthenticatedUserId(request: { session?: { userId?: string } }): string | null {
  return request.session?.userId ?? null;
}

function getEncryptionKey(reply: { code: (status: number) => any }): Buffer | null {
  try {
    return loadCredentialEncryptionKey();
  } catch {
    reply.code(503);
    return null;
  }
}

export function registerCredentialRoutes(app: FastifyInstance) {
  app.get('/credentials', async (request, reply) => {
    const userId = getAuthenticatedUserId(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    reply.header('Cache-Control', 'no-store');
    const credentials = await prisma.providerCredential.findMany({
      where: { userId },
      select: { provider: true, createdAt: true, updatedAt: true },
      orderBy: { provider: 'asc' },
    });
    return { credentials };
  });

  app.put('/credentials/:provider', async (request, reply) => {
    const userId = getAuthenticatedUserId(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const params = request.params as { provider?: string };
    const parsedProvider = ProviderNameSchema.safeParse(params.provider);
    if (!parsedProvider.success) {
      return reply.code(400).send({ error: 'Unsupported provider' });
    }

    const parsedBody = credentialBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: 'Invalid credential payload' });
    }

    const key = getEncryptionKey(reply);
    if (!key) return reply.send({ error: 'Credential encryption is not configured' });

    const provider = parsedProvider.data;
    const encryptedSecret = encryptProviderCredential(
      parsedBody.data.apiKey,
      userId,
      provider,
      key
    );

    const credential = await prisma.providerCredential.upsert({
      where: { userId_provider: { userId, provider } },
      create: { userId, provider, encryptedSecret },
      update: { encryptedSecret },
      select: { provider: true, createdAt: true, updatedAt: true },
    });

    reply.header('Cache-Control', 'no-store');
    return reply.code(200).send({ credential });
  });

  app.delete('/credentials/:provider', async (request, reply) => {
    const userId = getAuthenticatedUserId(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const params = request.params as { provider?: string };
    const parsedProvider = ProviderNameSchema.safeParse(params.provider);
    if (!parsedProvider.success) {
      return reply.code(400).send({ error: 'Unsupported provider' });
    }

    const deleted = await prisma.providerCredential.deleteMany({
      where: { userId, provider: parsedProvider.data },
    });
    return { ok: true, deleted: deleted.count === 1 };
  });
}
