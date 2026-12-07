import { prisma } from './lib/db';
import { runOrchestrationCycle } from './modules/orchestrator';
import { loadCredentialEncryptionKey } from '@conclave/shared';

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
  const expiry = new Date(Date.now() + LOCK_TTL_MS);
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
  return result.count > 0;
}

async function renewLock(roomRunId: string): Promise<boolean> {
  const now = new Date();
  const expiry = new Date(Date.now() + LOCK_TTL_MS);
  const result = await prisma.roomRun.updateMany({
    where: {
      id: roomRunId,
      status: 'running',
      lockOwner: WORKER_ID,
      lockExpiresAt: { gt: now },
    },
    data: {
      lockExpiresAt: expiry,
      heartbeatAt: now,
    },
  });
  return result.count > 0;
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
  const locked = await acquireLock(roomRunId);
  if (!locked) return;

  let heartbeatInFlight: Promise<void> | undefined;
  const heartbeat = setInterval(() => {
    heartbeatInFlight = renewLock(roomRunId)
      .then((renewed) => {
        if (!renewed) {
          console.error(`[Conclave Worker] Lost lease for roomRun ${roomRunId}`);
        }
      })
      .catch((err) => {
        console.error(`[Conclave Worker] Lease renewal failed for roomRun ${roomRunId}:`, err);
      });
  }, HEARTBEAT_INTERVAL_MS);

  try {
    await runOrchestrationCycle(roomRunId, WORKER_ID);
  } catch (err) {
    console.error(`Orchestration error for roomRun ${roomRunId}:`, err);
  } finally {
    clearInterval(heartbeat);
    if (heartbeatInFlight) await heartbeatInFlight;

    try {
      await releaseLock(roomRunId);
    } catch (err) {
      // The lease will eventually expire if the database is unavailable.
      console.error(`[Conclave Worker] Could not release lease for roomRun ${roomRunId}:`, err);
    }
  }
}

async function main() {
  // Refuse to start polling if stored credentials cannot be decrypted.
  loadCredentialEncryptionKey();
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
    } catch (err) {
      console.error('[Conclave Worker] Poll cycle error:', err);
    }

    if (running) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }

  console.log('[Conclave Worker] Shutting down...');
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('[Conclave Worker] Fatal:', err);
  await prisma.$disconnect();
  process.exitCode = 1;
});
