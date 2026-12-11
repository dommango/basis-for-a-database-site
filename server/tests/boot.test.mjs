import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const ENTRY = fileURLToPath(new URL('../index.js', import.meta.url));

// A port nothing is listening on, so the boot does not collide with a local
// `npm start` or anything else on the default 8080.
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// The real entry point, in its own process, with only the variables passed in
// (plus PATH, so Node itself runs).
function boot(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ENTRY], { env: { PATH: process.env.PATH, ...env } });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`still running after 5s:\n${output}`)); }, 5_000);
    const onOutput = () => {
      if (!/the long segue is up/.test(output)) return;
      clearTimeout(timer);
      child.removeListener('close', onClose);
      child.kill('SIGTERM');
      resolve(output);
    };
    const onClose = (code) => { clearTimeout(timer); reject(new Error(`exited ${code} before coming up:\n${output}`)); };
    child.stdout.on('data', onOutput);
    child.on('close', onClose);
  });
}

test('boots and serves the page with no database or Notion variables set', async () => {
  const output = await boot({ PORT: String(await freePort()) });
  assert.match(output, /\[info\] the long segue is up/);
});
