// build.mjs refuses to build a page whose src/jam.json holds no usable beat grid.
// Usage: node --test tests/build-jam.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const REAL = JSON.parse(readFileSync(join(hub, 'src', 'jam.json'), 'utf8'));

// A copy of everything build.mjs reads, with src/jam.json replaced by `jam` (a string, or
// null for no file at all), built in place.
function build(jam) {
  const dir = mkdtempSync(join(tmpdir(), 'jam-build-'));
  try {
    cpSync(join(hub, 'build.mjs'), join(dir, 'hub', 'build.mjs'));
    cpSync(join(hub, 'build-version.mjs'), join(dir, 'hub', 'build-version.mjs'));
    cpSync(join(hub, 'build-views.mjs'), join(dir, 'hub', 'build-views.mjs'));
    cpSync(join(hub, 'src'), join(dir, 'hub', 'src'), { recursive: true });
    cpSync(join(hub, 'og'), join(dir, 'hub', 'og'), { recursive: true });
    cpSync(join(hub, 'manifest.webmanifest'), join(dir, 'hub', 'manifest.webmanifest'));
    cpSync(join(hub, 'sw.js'), join(dir, 'hub', 'sw.js'));
    cpSync(join(hub, '..', '.github', 'ISSUE_TEMPLATE'), join(dir, '.github', 'ISSUE_TEMPLATE'), { recursive: true });
    cpSync(join(hub, '..', 'CHANGELOG.md'), join(dir, 'CHANGELOG.md'));
    const file = join(dir, 'hub', 'src', 'jam.json');
    if (jam === null) rmSync(file); else writeFileSync(file, jam);
    const run = spawnSync(process.execPath, [join(dir, 'hub', 'build.mjs')], { encoding: 'utf8' });
    return { status: run.status, stderr: run.stderr, built: existsSync(join(dir, 'hub', 'dist', 'the-long-segue.html')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the committed jam builds', () => {
  const run = build(JSON.stringify(REAL));
  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.built);
});

const BAD = {
  'a missing file': null,
  'a file that is not JSON': '{"beats": [1, 2',
  'no beats array': JSON.stringify({ ...REAL, beats: undefined }),
  'a single beat': JSON.stringify({ ...REAL, beats: [30] }),
  'no length': JSON.stringify({ ...REAL, secs: undefined }),
  'a length of zero': JSON.stringify({ ...REAL, secs: 0 }),
  'null': 'null',
};

for (const [name, jam] of Object.entries(BAD)) {
  test(`a jam.json with ${name} fails the build`, () => {
    const run = build(jam);
    assert.notEqual(run.status, 0, 'the build passed');
    assert.match(run.stderr, /src\/jam\.json/);
    assert.ok(!run.built, 'a page was written anyway');
  });
}
