// build.mjs refuses to build a page whose root CHANGELOG.md is not dated "## YYYY-MM-DD"
// sections of "- " items, newest first; and every item in the committed CHANGELOG.md keeps to
// the standard at the top of that file: one short line, at most MAX_ITEM_CHARS characters.
// Usage: node --test tests/build-changelog.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const REAL = readFileSync(join(hub, '..', 'CHANGELOG.md'), 'utf8');

// A copy of everything build.mjs reads, with the root CHANGELOG.md replaced by `changelog`
// (a string, or null for no file at all), built in place.
function build(changelog) {
  const dir = mkdtempSync(join(tmpdir(), 'changelog-build-'));
  try {
    cpSync(join(hub, 'build.mjs'), join(dir, 'hub', 'build.mjs'));
    cpSync(join(hub, 'build-version.mjs'), join(dir, 'hub', 'build-version.mjs'));
    cpSync(join(hub, 'build-views.mjs'), join(dir, 'hub', 'build-views.mjs'));
    cpSync(join(hub, 'src'), join(dir, 'hub', 'src'), { recursive: true });
    cpSync(join(hub, 'og'), join(dir, 'hub', 'og'), { recursive: true });
    cpSync(join(hub, 'manifest.webmanifest'), join(dir, 'hub', 'manifest.webmanifest'));
    cpSync(join(hub, 'sw.js'), join(dir, 'hub', 'sw.js'));
    cpSync(join(hub, '..', '.github', 'ISSUE_TEMPLATE'), join(dir, '.github', 'ISSUE_TEMPLATE'), { recursive: true });
    if (changelog !== null) writeFileSync(join(dir, 'CHANGELOG.md'), changelog);
    const run = spawnSync(process.execPath, [join(dir, 'hub', 'build.mjs')], { encoding: 'utf8' });
    return { status: run.status, stderr: run.stderr, built: existsSync(join(dir, 'hub', 'dist', 'the-long-segue.html')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the committed changelog builds', () => {
  const run = build(REAL);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.built);
});

const BAD = {
  'a missing file': null,
  'no dated sections': '# Changelog\n',
  'a section with a bad date': '## not-a-date\n- something\n',
  'a section with an impossible date': '## 2026-13-45\n- something\n',
  'a section with a day past the month\'s end': '## 2026-02-30\n- something\n',
  'a section with no items': '## 2026-12-01\n',
  'a line that is not a "- " item': '## 2026-12-01\nsomething without a dash\n',
  'dates out of order': '## 2026-12-01\n- a\n\n## 2026-12-02\n- b\n',
};

for (const [name, changelog] of Object.entries(BAD)) {
  test(`a CHANGELOG.md with ${name} fails the build`, () => {
    const run = build(changelog);
    assert.notEqual(run.status, 0, 'the build passed');
    assert.match(run.stderr, /CHANGELOG\.md/);
    assert.ok(!run.built, 'a page was written anyway');
  });
}

// The cap on one changelog item, in characters (code points), not counting the leading "- ".
// The standard at the top of CHANGELOG.md asks for one or two short sentences, about 200
// characters; the longest item that meets it today is in the 190s, so 200 holds with room.
const MAX_ITEM_CHARS = 200;

// The "- " items under the dated sections, each with its date; the standard above them is skipped.
function items(changelog) {
  return changelog.split(/^## /m).slice(1).flatMap((block) => {
    const [date, ...lines] = block.split('\n');
    return lines.filter((line) => line.startsWith('- ')).map((line) => ({ date, text: line.slice(2) }));
  });
}

function overCap(changelog) {
  return items(changelog).filter((item) => [...item.text].length > MAX_ITEM_CHARS);
}

test(`every committed changelog item is ${MAX_ITEM_CHARS} characters or fewer`, () => {
  assert.ok(items(REAL).length > 0, 'no items found');
  const long = overCap(REAL).map((item) => `${item.date} (${[...item.text].length} chars): ${item.text.slice(0, 60)}…`);
  assert.deepEqual(long, [], `over the ${MAX_ITEM_CHARS}-character cap; cut each to one short line (see the top of CHANGELOG.md)`);
});

test('the length check catches an item one character over the cap', () => {
  const at = 'x'.repeat(MAX_ITEM_CHARS);
  assert.equal(overCap(`## 2026-12-01\n- ${at}\n`).length, 0);
  assert.equal(overCap(`## 2026-12-01\n- ${at}x\n`).length, 1);
});
