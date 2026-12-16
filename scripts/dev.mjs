/** Starts the backend and frontend together; stopping this stops both. */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { chooseMode } from './mode.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = (name) => `${root}${name}`;
const WEB_PORT = 5173;
const childEnv = {
  AQUAGUARD_DEV_PID: String(process.pid),
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${new URL('parent-watch.mjs', import.meta.url).href}`,
};

function fail(message) {
  console.error(`\n[dev] ${message}\n`);
  process.exit(1);
}

for (const app of ['backend', 'frontend']) {
  if (!existsSync(dir(`${app}/node_modules`))) fail(`${app} is not installed. Run: npm run setup`);
}

const envFile = dir('backend/.env');
let mode;
try {
  mode = chooseMode({
    forceDemo: process.argv.includes('--demo'),
    env: process.env,
    dotenv: existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {},
  });
} catch (error) {
  fail(error.message);
}

const busy = (port, host) =>
  new Promise((resolve) => {
    const socket = connect({ port, host });
    socket.once('connect', () => resolve(socket.end() && true));
    socket.once('error', () => resolve(false));
  });

for (const port of [mode.port, WEB_PORT]) {
  if ((await busy(port, '127.0.0.1')) || (await busy(port, '::1'))) {
    fail(`Port ${port} is already in use. Stop the other server (another "npm run dev"?) and retry.`);
  }
}

console.log(
  mode.demo
    ? `[dev] DEMO MODE (${mode.reason}): in-memory data, NOT Firestore. Data is lost on restart.`
    : `[dev] FIREBASE MODE (${mode.reason}).`,
);

const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // Windows has no process groups to signal, so end the whole tree.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else child.kill('SIGTERM');
  }
  process.exit(code);
}

function start(label, cwd, args, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: dir(cwd),
    env: { ...process.env, ...childEnv, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const [stream, write] of [[child.stdout, console.log], [child.stderr, console.error]]) {
    createInterface({ input: stream }).on('line', (line) => write(`[${label}] ${line}`));
  }
  child.on('error', (error) => {
    console.error(`[dev] ${label} could not start: ${error.message}`);
    stop(1);
  });
  child.on('exit', (code) => {
    if (stopping) return;
    console.error(`[dev] ${label} stopped (exit code ${code}); stopping the other service.`);
    stop(code || 1);
  });
  children.push(child);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => stop(0));

start(
  'api',
  'backend',
  mode.demo
    ? ['--import', 'tsx', 'test/support/demoServer.ts']
    : ['node_modules/tsx/dist/cli.mjs', 'watch', 'src/index.ts'],
);

const up = (url) => fetch(url, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
/** Waits for a URL to answer; false after 90 seconds. */
async function waitFor(url) {
  for (let second = 0; second < 90; second += 1) {
    if (await up(url)) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.error(`[dev] No answer from ${url} after 90 s. Check the messages above.`);
  return false;
}

// The API first, so the first page load does not meet a backend that is not up yet.
const api = `http://127.0.0.1:${mode.port}/api/health`;
await waitFor(api);
start(
  'web',
  'frontend',
  ['node_modules/vite/bin/vite.js', '--clearScreen', 'false', ...(mode.demo ? ['--mode', 'demo'] : [])],
  // Always use the dev proxy to the backend started above.
  { VITE_API_BASE_URL: '', API_PROXY_TARGET: `http://127.0.0.1:${mode.port}` },
);

if ((await waitFor(`http://localhost:${WEB_PORT}/`)) && (await up(api))) {
  console.log(`\n  AquaGuard AI is running: http://localhost:${WEB_PORT}`);
  console.log(`  Mode: ${mode.demo ? 'DEMO (in-memory, simulated sensors)' : 'Firebase'}`);
  console.log('  Press Ctrl+C to stop both services.\n');
  if (!(await up(`${api}/ready`))) {
    console.error('[dev] The database is NOT reachable, so pages will show errors.');
    console.error('[dev] Check backend/.env, or run the in-memory demo: npm run dev:demo\n');
  }
}
