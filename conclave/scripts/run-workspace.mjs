import { spawn } from 'node:child_process';
import { loadEnvFile } from 'node:process';

try {
  loadEnvFile('.env');
} catch (error) {
  if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') {
    throw error;
  }
}

const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const filters = ['--filter', '@conclave/api', '--filter', '@conclave/worker', '--filter', '@conclave/web'];

const tasks = {
  dev: [
    ['db:generate'],
    ['--parallel', ...filters, 'dev'],
  ],
  build: [
    ['db:generate'],
    ['--filter', '@conclave/api', 'build'],
    ['--filter', '@conclave/worker', 'build'],
    ['--filter', '@conclave/web', 'build'],
  ],
  test: [
    ['db:generate'],
    ['--filter', '@conclave/shared', 'test'],
    ['--filter', '@conclave/api', 'test'],
    ['--filter', '@conclave/worker', 'test'],
    ['--filter', '@conclave/web', 'test'],
  ],
  'db:push': [
    ['--filter', '@conclave/db', 'exec', 'prisma', 'db', 'push'],
  ],
};

const taskName = process.argv[2];
const steps = tasks[taskName];

if (!steps) {
  console.error('Usage: node scripts/run-workspace.mjs <dev|build|test|db:push>');
  process.exitCode = 2;
} else {
  for (const args of steps) {
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        stdio: 'inherit',
        env: process.env,
        shell: process.platform === 'win32',
      });
      child.on('error', reject);
      child.on('exit', (code) => resolve(code ?? 1));
    });

    if (exitCode !== 0) {
      process.exitCode = Number(exitCode);
      break;
    }
  }
}
