import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const DEFAULT_PORT = 4200;
const SERVER_TIMEOUT_MS = 180_000;
const POLL_MS = 1000;

function parsePort(raw) {
  if (raw === undefined || raw === '') return DEFAULT_PORT;
  if (!/^\d+$/.test(String(raw))) {
    throw new Error(`Invalid BDD_PORT "${raw}": expected a positive integer.`);
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid BDD_PORT "${raw}": expected a port between 1 and 65535.`);
  }
  return port;
}

function resolveBaseUrl(port) {
  const derived = `http://localhost:${port}`;
  const raw = process.env.BASE_URL;
  if (raw === undefined || raw === '') return derived;

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid BASE_URL "${raw}": expected a valid URL.`);
  }

  const actualPort = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (url.protocol !== 'http:' || !allowedHosts.has(url.hostname) || actualPort !== port) {
    throw new Error(
      `BASE_URL "${raw}" must be a local http origin on port ${port}. ` +
      `Set BDD_PORT and BASE_URL to the same local port, or omit BASE_URL to use ${derived}.`,
    );
  }

  return url.origin;
}

const PORT = parsePort(process.env.BDD_PORT);
const BASE_URL = resolveBaseUrl(PORT);
const featureArgs = process.argv.slice(2);

async function assertPortAvailable(port) {
  await new Promise((resolve, reject) => {
    const socket = net.createConnection({ port, host: '127.0.0.1' });
    const onConnect = () => {
      socket.destroy();
      reject(new Error(`Cannot start BDD server: port ${port} is already in use.`));
    };
    const onError = (err) => {
      socket.destroy();
      // ECONNREFUSED means nothing is listening there; treat as available.
      if (err && (err.code === 'ECONNREFUSED' || err.code === 'EHOSTUNREACH')) {
        resolve();
        return;
      }
      // Other errors (e.g. EPERM) are ambiguous; fail fast rather than risk wrong server.
      reject(new Error(`Cannot verify BDD port ${port} is free (${err.code ?? err.message}).`));
    };
    socket.setTimeout(1000, () => {
      socket.destroy();
      reject(new Error(`Cannot verify BDD port ${port} is free (connection timed out).`));
    });
    socket.once('connect', onConnect);
    socket.once('error', onError);
  });
}

function startServer() {
  const cmd = `npx ng serve --configuration e2e --port ${PORT}`;
  const child = spawn(cmd, {
    cwd: process.cwd(),
    env: { ...process.env, BDD_PORT: String(PORT), BASE_URL },
    stdio: 'inherit',
    shell: true,
  });

  let spawnError = null;
  child.on('error', (err) => {
    spawnError = err;
    console.error('[bdd] failed to start Angular server:', err.message);
  });

  return {
    child,
    getSpawnError: () => spawnError,
  };
}

async function isServerReady() {
  try {
    const res = await fetch(BASE_URL, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      headers: { accept: 'text/html' },
    });
    if (res.status !== 200) return false;

    const body = await res.text();
    return body.includes('<app-root') && body.includes('<title>Shadowing</title>');
  } catch {
    return false;
  }
}

async function waitForServer(server) {
  const { child, getSpawnError } = server;
  const started = Date.now();

  while (Date.now() - started < SERVER_TIMEOUT_MS) {
    const spawnError = getSpawnError();
    if (spawnError) {
      throw new Error(`Angular server failed to start: ${spawnError.message}`);
    }
    if (child.exitCode !== null) {
      throw new Error(`Angular server exited early with code ${child.exitCode}`);
    }
    if (await isServerReady()) return;
    await delay(POLL_MS);
  }

  const spawnError = getSpawnError();
  if (spawnError) {
    throw new Error(`Angular server failed to start: ${spawnError.message}`);
  }
  throw new Error(`Timed out waiting for Angular server at ${BASE_URL}`);
}

async function stopServer(child) {
  if (!child?.pid) return;

  if (process.platform === 'win32') {
    const result = spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    if (result.error) {
      console.error(`[bdd] taskkill failed for pid ${child.pid}: ${result.error.message}`);
    } else if (result.status !== 0) {
      // Non-zero can mean the process already exited; report for diagnosability.
      console.error(`[bdd] taskkill exited with code ${result.status} for pid ${child.pid}`);
    }
    return;
  }

  if (child.exitCode === null) {
    child.kill('SIGTERM');
    const deadline = Date.now() + 10_000;
    while (child.exitCode === null && Date.now() < deadline) {
      await delay(200);
    }
  }
  if (child.exitCode === null) {
    child.kill('SIGKILL');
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
  await assertPortAvailable(PORT);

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
    await stopServer(server.child);
  }
  process.exit(exitCode);
}

run().catch((err) => {
  console.error('[bdd] ' + (err && err.stack ? err.stack : String(err)));
  process.exit(1);
});
