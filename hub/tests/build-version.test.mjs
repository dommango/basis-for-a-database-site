// The footer's build stamp comes from the build's date and commit, never a hand-bumped number.
// Usage: node --test tests/build-version.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVersion, commitSha, versionHtml } from '../build-version.mjs';

const SHA = '127ad7a0c1b2d3e4f5061728394a5b6c7d8e9f01';
const DAY = new Date('2026-12-08T23:59:00Z');

test('the stamp is the UTC build date plus the short commit, linked to the commit', () => {
  assert.deepEqual(buildVersion({ now: DAY, sha: SHA }), {
    label: 'v2026.12.08-127ad7a',
    url: `https://github.com/dommango/basis-for-a-database-site/commit/${SHA}`,
  });
});

test('a build with no commit still stamps its date, unlinked', () => {
  const version = buildVersion({ now: DAY, sha: null });
  assert.deepEqual(version, { label: 'v2026.12.08', url: null });
  assert.match(versionHtml(version), /^<span [^>]*>v2026\.12\.08<\/span>$/);
});

test('the linked stamp opens the commit in a new tab', () => {
  const html = versionHtml(buildVersion({ now: DAY, sha: SHA }));
  assert.match(html, new RegExp(`^<a [^>]*href="https://github.com/dommango/basis-for-a-database-site/commit/${SHA}"[^>]*>v2026\\.12\\.08-127ad7a</a>$`));
  assert.match(html, /rel="noopener"/);
});

test("Railway's commit variable wins over git", () => {
  assert.equal(commitSha({ RAILWAY_GIT_COMMIT_SHA: SHA.toUpperCase() }, process.cwd()), SHA);
});

test('outside Railway the commit comes from git', () => {
  assert.match(commitSha({}, process.cwd()), /^[0-9a-f]{40}$/);
});

test('a junk Railway value falls back to git, and no git at all gives no commit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-git-'));
  try {
    assert.equal(commitSha({ RAILWAY_GIT_COMMIT_SHA: 'not-a-sha' }, dir), null);
    assert.equal(commitSha({ RAILWAY_GIT_COMMIT_SHA: '  ' }, dir), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
