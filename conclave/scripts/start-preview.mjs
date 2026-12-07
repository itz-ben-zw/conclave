import { spawn } from 'node:child_process';

const children = [];
let stopping = false;

function start(label, args, cwd) {
  const child = spawn(process.execPath, args, {
    cwd,
    env: process.env,
    stdio: 'inherit',
  });
  child.on('error', (error) => {
    console.error(`[Conclave preview] ${label} failed to start:`, error);
    shutdown(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[Conclave preview] ${label} exited (code=${code}, signal=${signal})`);
      shutdown(code ?? 1);
    }
  });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  setTimeout(() => {
    for (const child of children) {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    process.exit(code);
  }, 8_000).unref();
}

process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));

console.log('[Conclave preview] Applying the Prisma schema...');
const migration = spawn('pnpm', ['db:push'], { stdio: 'inherit', env: process.env });
const migrationCode = await new Promise((resolve) => {
  migration.on('error', (error) => {
    console.error('[Conclave preview] Could not start schema setup:', error);
    resolve(1);
  });
  migration.on('exit', (code) => resolve(code ?? 1));
});

if (migrationCode !== 0) {
  console.error('[Conclave preview] Database schema setup failed.');
  process.exit(Number(migrationCode));
}

console.log('[Conclave preview] Starting API and orchestration worker...');
start('API', ['--import', 'tsx', 'src/server.ts'], new URL('../apps/api/', import.meta.url));
start('worker', ['--import', 'tsx', 'src/worker.ts'], new URL('../apps/worker/', import.meta.url));
