import { prisma } from '../packages/db';

async function checkDatabaseHealth() {
  try {
    const count = await prisma.$queryRaw`SELECT COUNT(*) FROM "RoomRun"`;
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;

    const requiredTables = new Set([
      'User',
      'Session',
      'Room',
      'Agent',
      'RoomMember',
      'Message',
      'AgentRun',
      'RoomRun',
      'RoomEvent',
      'AgentMemory',
      'UserMemory',
      'RoomMemory',
    ]);

    const missingTables = [...requiredTables].filter(
      (required) => !tables.some((table) => table.table_name === required)
    );

    if (missingTables.length > 0) {
      throw new Error('Missing required tables: ' + missingTables.join(', '));
    }

    console.log('Database health check passed');
    console.log('RoomRuns count:', count);
    console.log('All required tables are present');
  } catch (error) {
    console.error('Database health check failed:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void checkDatabaseHealth();
