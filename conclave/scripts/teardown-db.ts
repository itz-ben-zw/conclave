import { prisma } from "../packages/db";

async function teardownDatabase() {
  // STRICT SAFETY CHECKS
  
  // 1. Refuse to run unless database is explicitly identified as conclave_test
  const envDb = process.env.DATABASE_URL;
  if (!envDb || !envDb.includes("conclave_test")) {
    console.error("❌ Teardown refused: DATABASE_URL does not identify 'conclave_test' database");
    console.error(`   DATABASE_URL: ${envDb?.substring(0, 50)}...`);
    process.exit(1);
  }
  
  // 2. Refuse production connections
  if (envDb?.includes("conclave") && !envDb.includes("conclave_test")) {
    console.error("❌ Teardown refused: Protecting production/convention database");
    process.exit(1);
  }
  
  // 3. Require explicit confirmation environment variable
  if (process.env.CONFIRM_TEARDOWN !== "true") {
    console.error("❌ Teardown refused: Set CONFIRM_TEARDOWN=true to confirm teardown");
    process.exit(1);
  }
  
  console.log("🔧 Teardown Conclave test database...");
  
  // 3. Never delete data from the development database
  // The teardown only operates on the identified test database
  
  // 4. Delete test data (preserve structure)
  try {
    await prisma.$executeRaw`DELETE FROM "Message"`;
    await prisma.$executeRaw`DELETE FROM "AgentRun"`;
    await prisma.$executeRaw`DELETE FROM "RoomMember"`;
    await prisma.$executeRaw`DELETE FROM "Room"`;
    console.log("✅ Test data cleared");
  } catch (error) {
    console.error("❌ Teardown data clearance failed:", error);
    process.exit(1);
  }
  
  // 5. Disconnect Prisma cleanly
  await prisma.$disconnect();
  
  console.log("✅ Database teardown complete");
  process.exit(0);
}

teardownDatabase();