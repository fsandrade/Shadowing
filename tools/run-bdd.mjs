import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const PORT = Number(process.env.BDD_PORT ?? 4200);
const BASE_URL = process.env.BASE_URL ?? `http://localhost:${PORT}`;
const SERVER_TIMEOUT_MS = 180_000;
const POLL_MS = 1000;
const featureArgs = process.argv.slice(2);

function startServer() {
  const cmd = `npx ng serve --configuration e2e --port ${PORT}`;
  const child = spawn(cmd, {
    cwd: process.cwd(),
    env: { ...process.env, BDD_PORT: String(PORT), BASE_URL },
    stdio: 'inherit',
    shell: true,
  });
  child.on('error', (err) => {
    console.error('[bdd] failed to start Angular server:', err.message);
  });
  return child;
}

async function isServerReady() {
  try {
    const res = await fetch(BASE_URL, { redirect: 'manual' });
    return res.status > 0;
  } catch {
    return false;
  }
}

async function waitForServer(child) {
  const started = Date.now();
  while (Date.now() - started < SERVER_TIMEOUT_MS) {
    if (child.exitCode !== null) {
      throw new Error(`Angular server exited early with code ${child.exitCode}`);
    }
    if (await isServerReady()) return;
    await delay(POLL_MS);
  }
  throw new Error(`Timed out waiting for Angular server at ${BASE_URL}`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
    const started = Date.now();
    while (child.exitCode === null && Date.now() - started < 10_000) {
      await delay(200);
    }
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

function runCucumber() {
  const args = [
    '--import',
    'tsx',
    './node_modules/@cucumber/cucumber/bin/cucumber.js',
    '--config',
    'cucumber.mjs',
    ...featureArgs,
  ];
  return spawnSync(process.execPath, args, {
    cwd: process.cwd(),
    env: { ...process.env, BASE_URL },
    stdio: 'inherit',
    shell: false,
  });
}

async function run() {
  const server = startServer();
  let exitCode = 1;
  try {
    await waitForServer(server);
    const result = runCucumber();
    exitCode = result.status ?? 1;
    if (result.error) {
      console.error('[bdd] failed to run cucumber:', result.error.message);
      exitCode = 1;
    }
  } finally {
    await stopServer(server);
  }
  process.exit(exitCode);
}

run().catch((err) => {
  console.error('[bdd] ' + (err && err.stack ? err.stack : String(err)));
  process.exit(1);
});
