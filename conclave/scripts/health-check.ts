import { prisma } from "../packages/db";

async function checkDatabaseHealth() {
  try {
    // Test basic connectivity using $queryRaw (for SELECT queries)
    const count = await prisma.$queryRaw`SELECT COUNT(*) FROM "RoomRun"`;

    // Test required tables exist using information_schema
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;

    // Required tables for the orchestrator
    const requiredTables = new Set([
      "Room",
      "Agent",
      "RoomMember",
      "Message",
      "AgentRun",
      "RoomRun",
    ]);

    // Check for missing tables (fix variable-shadowing bug)
    const missingTables = [...requiredTables].filter(
      (required) => !tables.some((table) => table.table_name === required)
    );

    if (missingTables.length > 0) {
      console.error(`❌ Missing required tables: ${[...missingTables].join(", ")}`);
      await prisma.$disconnect();
      process.exit(1);
    }

    console.log("✅ Database health check passed");
    console.log(`   - Connected to database`);
    console.log(`   - RoomRuns count: ${count}`);
    console.log(`   - All required tables present`);

    // Clean disconnect
    await prisma.$disconnect();
    process.exit(0);
  } catch (error) {
    console.error("❌ Database health check failed:", error);
    await prisma.$disconnect();
    process.exit(1);
  }
}

checkDatabaseHealth();