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
// (plus PATH, so Node itself runs). Once it is up, each of `paths` is requested from it.
function boot(env, paths = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ENTRY], { env: { PATH: process.env.PATH, ...env } });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`still running after 5s:\n${output}`)); }, 5_000);
    const onOutput = async () => {
      if (!/the long segue is up/.test(output)) return;
      clearTimeout(timer);
      child.removeListener('close', onClose);
      child.stdout.removeListener('data', onOutput);
      try {
        resolve({ output, responses: await Promise.all(paths.map((path) => fetch(`http://127.0.0.1:${env.PORT}${path}`))) });
      } catch (error) {
        reject(error);
      } finally {
        child.kill('SIGTERM');
      }
    };
    const onClose = (code) => { clearTimeout(timer); reject(new Error(`exited ${code} before coming up:\n${output}`)); };
    child.stdout.on('data', onOutput);
    child.on('close', onClose);
  });
}

test('boots and serves the page with no database or admin token set', async () => {
  const { output } = await boot({ PORT: String(await freePort()) });
  assert.match(output, /\[info\] the long segue is up/);
});

test('boots and serves the page with an invalid FEEDBACK_ADMIN_TOKEN, with only the triage page turned off', async () => {
  const { output, responses: [health, page, admin] } = await boot(
    { PORT: String(await freePort()), FEEDBACK_ADMIN_TOKEN: 'too-short' },
    ['/healthz', '/', '/admin/feedback'],
  );
  assert.match(output, /\[warn\] invalid FEEDBACK_ADMIN_TOKEN: the feedback triage page is disabled/);
  assert.doesNotMatch(output, /too-short/);
  assert.match(output, /\[info\] the long segue is up .*triage=false/);
  assert.equal(health.status, 200);
  assert.equal(page.status, 200);
  assert.equal(admin.status, 404);
});
