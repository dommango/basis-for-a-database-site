// core/changelog.js: when the dot on the Release notes link lights and clears, on made-up notes.
// Usage: node --test tests/changelog.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'changelog.js'), 'utf8');

// The file as the build ships it, its notes inlined, over a browser's store.
function changelog(entries, store) {
  const HUB = { el() {}, storage: { get: (k) => store.get(k) ?? null, set: (k, v) => store.set(k, v) } };
  // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
  new Function('HUB', src.replace('/*@CHANGELOG*/[]', () => JSON.stringify(entries)))(HUB);
  return HUB.changelog;
}
const day = (date, ...items) => ({ date, items });

test('the dot lights for a fresh reader and stays out once the notes are read', () => {
  const store = new Map(), notes = [day('2026-12-24', 'One'), day('2026-12-23', 'Old')];
  assert.equal(changelog(notes, store).hasUnseen(), true);
  changelog(notes, store).markSeen();
  assert.equal(changelog(notes, store).hasUnseen(), false);
});

test('a second note on the day last read lights the dot again, and reading it clears it', () => {
  const store = new Map();
  changelog([day('2026-12-24', 'One')], store).markSeen();
  const later = changelog([day('2026-12-24', 'Two', 'One')], store);
  assert.equal(later.hasUnseen(), true);
  later.markSeen();
  assert.equal(later.hasUnseen(), false);
});

test('a new day lights the dot even with as many notes as the last one', () => {
  const store = new Map();
  changelog([day('2026-12-24', 'One')], store).markSeen();
  assert.equal(changelog([day('2026-12-25', 'Two'), day('2026-12-24', 'One')], store).hasUnseen(), true);
});

test('a browser that kept only the day, as the page once did, is shown the dot once', () => {
  const store = new Map([['seen', '2026-12-24']]), log = changelog([day('2026-12-24', 'Two', 'One')], store);
  assert.equal(log.hasUnseen(), true);
  log.markSeen();
  assert.equal(log.hasUnseen(), false);
});
