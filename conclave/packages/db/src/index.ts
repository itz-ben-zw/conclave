import { PrismaClient } from '@prisma/client';

export { PrismaClient };
export const prisma = new PrismaClient();
export * from './usage-budget';
