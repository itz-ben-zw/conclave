import { z } from 'zod';

export const ProviderNameSchema = z.enum(['openai', 'gemini', 'anthropic']);
export const ParticipantTypeSchema = z.enum(['human', 'agent']);
export const RoomStatusSchema = z.enum(['idle', 'running', 'paused', 'completed', 'failed']);
export const MessageSenderTypeSchema = z.enum(['human', 'agent', 'system']);
export const RunStatusSchema = z.enum(['idle', 'running', 'paused', 'completed', 'failed']);

export const CreateRoomSchema = z.object({
  title: z.string().min(1).max(200),
  autonomousEnabled: z.boolean().default(false),
  turnLimit: z.number().int().min(1).max(100).default(12),
  maxDiscussionMinutes: z.number().int().min(1).max(1440).default(10),
  maxResponseTokens: z.number().int().min(1).max(4000).default(500),
});
export const UpdateRoomSchema = CreateRoomSchema.partial();

export const CreateAgentSchema = z.object({
  name: z.string().min(1).max(100),
  provider: ProviderNameSchema,
  model: z.string().min(1),
  systemPrompt: z.string().optional(),
  personality: z.string().optional(),
});
export const UpdateAgentSchema = CreateAgentSchema.partial();

export const AddRoomAgentSchema = z.object({
  agentId: z.string().uuid(),
  position: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
});

export const SendMessageSchema = z.object({
  content: z.string().min(1).max(10000),
});
export const AutonomousControlSchema = z.enum(['start', 'pause', 'resume', 'stop']);

export const MemoryKindSchema = z.enum([
  'context',
  'preference',
  'fact',
  'goal',
  'project',
  'instruction',
]);

export const CreateMemorySchema = z.object({
  content: z.string().min(1).max(5000),
  kind: MemoryKindSchema.default('context'),
  confidence: z.number().min(0).max(1).default(0.8),
  importance: z.number().min(0).max(1).default(0.5),
  source: z.string().min(1).max(100).default('manual'),
  expiresAt: z.string().datetime().optional(),
});

const UpdateMemoryBaseSchema = z.object({
  content: z.string().min(1).max(5000).optional(),
  kind: MemoryKindSchema.optional(),
  confidence: z.number().min(0).max(1).optional(),
  importance: z.number().min(0).max(1).optional(),
  source: z.string().min(1).max(100).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
}).strict();

export const UpdateMemorySchema = UpdateMemoryBaseSchema.refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one memory field must be provided' }
);

export const CreateUserMemorySchema = CreateMemorySchema.extend({
  visibility: z.enum(['private', 'agents', 'all']).default('private'),
});

export const UpdateUserMemorySchema = UpdateMemoryBaseSchema.extend({
  visibility: z.enum(['private', 'agents', 'all']).optional(),
}).refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one memory field must be provided' }
);

export const UpdateUserMemorySettingsSchema = z.object({
  memoriesEnabled: z.boolean().optional(),
  autoCaptureEnabled: z.literal(false).optional(),
  maxPromptMemories: z.number().int().min(0).max(20).optional(),
  maxPromptCharacters: z.number().int().min(0).max(10_000).optional(),
  defaultRetentionDays: z.number().int().min(1).max(3_650).nullable().optional(),
}).strict().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one memory setting must be provided' }
);

export const MemoryPermissionSchema = z.object({
  canRead: z.boolean(),
  canWrite: z.literal(false),
}).strict();

export type CreateRoomInput = z.infer<typeof CreateRoomSchema>;
export type UpdateRoomInput = z.infer<typeof UpdateRoomSchema>;
export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;
export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema>;
export type AddRoomAgentInput = z.infer<typeof AddRoomAgentSchema>;
export type SendMessageInput = z.infer<typeof SendMessageSchema>;
export type CreateMemoryInput = z.infer<typeof CreateMemorySchema>;
export type MemoryKind = z.infer<typeof MemoryKindSchema>;
export type UpdateUserMemorySettingsInput = z.infer<typeof UpdateUserMemorySettingsSchema>;
