import type { FastifyInstance } from 'fastify';
import { registerAuthRoutes } from './auth';
import { registerRoomRoutes } from './rooms';
import { registerAgentRoutes } from './agents';
import { registerMessageRoutes } from './messages';
import { registerAutonomousRoutes } from './autonomous';
import { registerMemoryRoutes } from './memories';
import { registerEventRoutes } from './events';
import { registerRoomMemoryRoutes } from './room-memories';
import { registerCredentialRoutes } from './credentials';
import { registerUsageRoutes } from './usage';

export function registerRoutes(app: FastifyInstance) {
  registerAuthRoutes(app);
  registerRoomRoutes(app);
  registerAgentRoutes(app);
  registerMessageRoutes(app);
  registerAutonomousRoutes(app);
  registerMemoryRoutes(app);
  registerEventRoutes(app);
  registerRoomMemoryRoutes(app);
  registerCredentialRoutes(app);
  registerUsageRoutes(app);
}