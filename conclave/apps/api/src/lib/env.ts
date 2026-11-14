import { z } from 'zod';
import { loadCredentialEncryptionKey } from '@conclave/shared';

const schema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.string().optional(),
  TRUST_PROXY: z.enum(['true', 'false']).optional(),
  FRONTEND_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32),
  CONCLAVE_CREDENTIALS_KEY: z.string().min(1),
  OPENAI_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
});

export const env = schema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  PORT: process.env.PORT,
  TRUST_PROXY: process.env.TRUST_PROXY,
  FRONTEND_URL: process.env.FRONTEND_URL,
  SESSION_SECRET: process.env.SESSION_SECRET,
  CONCLAVE_CREDENTIALS_KEY: process.env.CONCLAVE_CREDENTIALS_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
});

// Validate encoding and key length before the API begins accepting requests.
loadCredentialEncryptionKey(env.CONCLAVE_CREDENTIALS_KEY);
