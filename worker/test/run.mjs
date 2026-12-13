import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 8787;
const persist = path.join(root, '.wrangler', 'state');

fs.writeFileSync(path.join(root, '.dev.vars'), 'ACCESS_CODE=TEST-CODE-ONLY-2345\n', { mode: 0o600 });

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', args, { cwd: root, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(args.join(' ') + ' exited ' + code))));
  });
}

await run(['wrangler', 'd1', 'migrations', 'apply', 'leo-vocab-log', '--local', '--persist-to', persist, '-y']);
await run(['wrangler', 'd1', 'execute', 'leo-vocab-log', '--local', '--persist-to', persist, '--command', 'DELETE FROM sessions; DELETE FROM devices; DELETE FROM auth_attempts;']);

const dev = spawn('npx', [
  'wrangler', 'dev',
  '--port', String(port),
  '--ip', '127.0.0.1',
  '--inspector-port', '9237',
  '--local',
  '--persist-to', persist,
  '--show-interactive-dev-session', 'false',
  '--log-level', 'error',
], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });

let logs = '';
dev.stdout.on('data', (buf) => { logs += buf.toString(); });
dev.stderr.on('data', (buf) => { logs += buf.toString(); });

function stop() {
  if (!dev.killed) dev.kill('SIGTERM');
}

let ready = false;
for (let i = 0; i < 60; i++) {
  if (dev.exitCode != null) break;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/health`);
    if (res.ok) { ready = true; break; }
  } catch { /* still booting */ }
  await new Promise((r) => setTimeout(r, 500));
}

if (!ready) {
  stop();
  console.error(logs);
  process.exit(1);
}

const testRun = spawn(process.execPath, ['--test', '--test-concurrency=1', 'test/api.test.mjs'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VOCAB_API: `http://127.0.0.1:${port}` },
});

const code = await new Promise((resolve) => testRun.on('exit', resolve));
stop();
await new Promise((resolve) => dev.on('exit', resolve));
process.exit(code ?? 1);
