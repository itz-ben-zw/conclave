import type { FastifyInstance } from 'fastify';
import {
  AnthropicProvider,
  CreateAgentSchema,
  GeminiProvider,
  OpenAIProvider,
  ProviderNameSchema,
  decryptProviderCredential,
  loadCredentialEncryptionKey,
  UpdateAgentSchema,
  type ProviderName,
} from '@conclave/shared';
import { prisma } from '../lib/db';

export function registerAgentRoutes(app: FastifyInstance) {
  app.get('/agents', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const agents = await prisma.agent.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'desc' },
    });
    return agents;
  });

  app.post(
    '/agents',
    { schema: { body: CreateAgentSchema } },
    async (req, reply) => {
      const userId = (req.session as any)?.userId;
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const data = CreateAgentSchema.parse(req.body);
      const agent = await prisma.agent.create({
        data: { ownerId: userId, ...data },
      });
      return reply.code(201).send(agent);
    }
  );

  app.get('/agents/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({
      where: { id, ownerId: userId },
      include: { memberships: { include: { room: true } } },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });
    return agent;
  });

  app.patch('/agents/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const parsed = UpdateAgentSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.message });
    const data = parsed.data;
    const updated = await prisma.agent.updateMany({
      where: { id, ownerId: userId },
      data,
    });
    if (updated.count === 0) return reply.code(404).send({ error: 'Agent not found' });
    return prisma.agent.findUnique({ where: { id } });
  });

  app.delete('/agents/:id', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const deleted = await prisma.agent.deleteMany({ where: { id, ownerId: userId } });
    if (deleted.count === 0) return reply.code(404).send({ error: 'Agent not found' });
    return { ok: true };
  });

  app.post('/agents/:id/test', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const { id } = req.params as { id: string };
    const agent = await prisma.agent.findFirst({
      where: { id, ownerId: userId },
    });
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });

    const parsedProvider = ProviderNameSchema.safeParse(agent.provider);
    if (!parsedProvider.success) {
      return reply.code(400).send({ error: 'Unsupported provider configuration' });
    }

    const providerName: ProviderName = parsedProvider.data;
    const storedCredential = await prisma.providerCredential.findUnique({
      where: { userId_provider: { userId, provider: providerName } },
      select: { encryptedSecret: true },
    });
    if (!storedCredential) {
      return reply.code(409).send({ error: 'No API credential is saved for this provider' });
    }

    let apiKey: string;
    try {
      apiKey = decryptProviderCredential(
        storedCredential.encryptedSecret,
        userId,
        providerName,
        loadCredentialEncryptionKey()
      );
    } catch {
      return reply.code(503).send({ error: 'Provider credential is unavailable' });
    }

    const config = { provider: providerName, apiKey };
    const provider = providerName === 'openai'
      ? new OpenAIProvider(config)
      : providerName === 'gemini'
        ? new GeminiProvider(config)
        : new AnthropicProvider(config);

    const ok = await provider.validateConfiguration(config);
    return { provider: providerName, model: agent.model, ok };
  });
}