import { prisma } from './lib/db';
import { runOrchestrationCycle } from './modules/orchestrator';

const WORKER_ID = `worker-${process.pid}-${Date.now()}`;
const LOCK_TTL_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
const POLL_INTERVAL_MS = 2_000;

let running = true;

process.on('SIGTERM', () => {
  running = false;
});
process.on('SIGINT', () => {
  running = false;
});

async function acquireLock(roomRunId: string): Promise<boolean> {
  const now = new Date();
  const expiry = new Date(now.getTime() + LOCK_TTL_MS);
  const result = await prisma.roomRun.updateMany({
    where: {
      id: roomRunId,
      status: 'running',
      OR: [
        { lockOwner: null },
        { lockExpiresAt: { lt: now } },
      ],
    },
    data: {
      lockOwner: WORKER_ID,
      lockExpiresAt: expiry,
      heartbeatAt: now,
    },
  });
  return result.count === 1;
}

async function renewLock(roomRunId: string): Promise<boolean> {
  const now = new Date();
  const result = await prisma.roomRun.updateMany({
    where: {
      id: roomRunId,
      status: 'running',
      lockOwner: WORKER_ID,
    },
    data: {
      lockExpiresAt: new Date(now.getTime() + LOCK_TTL_MS),
      heartbeatAt: now,
    },
  });
  return result.count === 1;
}

async function releaseLock(roomRunId: string): Promise<void> {
  await prisma.roomRun.updateMany({
    where: {
      id: roomRunId,
      lockOwner: WORKER_ID,
    },
    data: {
      lockOwner: null,
      lockExpiresAt: null,
    },
  });
}

async function processRoom(roomRunId: string): Promise<void> {
  if (!(await acquireLock(roomRunId))) return;

  let heartbeatInProgress = false;
  let lockLost = false;

  const heartbeat = setInterval(async () => {
    if (heartbeatInProgress || lockLost) return;
    heartbeatInProgress = true;
    try {
      if (!(await renewLock(roomRunId))) {
        lockLost = true;
        console.error(`[Conclave Worker] Lost lock for roomRun ${roomRunId}`);
      }
    } catch (error) {
      lockLost = true;
      console.error(`[Conclave Worker] Lock heartbeat failed for ${roomRunId}:`, error);
    } finally {
      heartbeatInProgress = false;
    }
  }, HEARTBEAT_INTERVAL_MS);

  try {
    if (!lockLost) {
      await runOrchestrationCycle(roomRunId, WORKER_ID);
    }
  } catch (error) {
    console.error(`[Conclave Worker] Orchestration error for roomRun ${roomRunId}:`, error);
  } finally {
    clearInterval(heartbeat);
    try {
      await releaseLock(roomRunId);
    } catch (error) {
      // The lock expires automatically if the worker cannot release it.
      console.error(`[Conclave Worker] Failed to release lock for ${roomRunId}:`, error);
    }
  }
}

async function main() {
  console.log(`[Conclave Worker] Started as ${WORKER_ID}`);

  while (running) {
    try {
      const activeRuns = await prisma.roomRun.findMany({
        where: { status: 'running' },
        select: { id: true },
      });

      for (const run of activeRuns) {
        if (!running) break;
        await processRoom(run.id);
      }
    } catch (error) {
      console.error('[Conclave Worker] Poll cycle error:', error);
    }

    if (running) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }

  console.log('[Conclave Worker] Shutting down...');
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error('[Conclave Worker] Fatal:', error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
