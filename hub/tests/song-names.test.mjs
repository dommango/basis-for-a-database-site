// Segue Network's names (modules/connections-names.js): the most-played songs get a name however the songs came to rest.
// Usage: node --test tests/song-names.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = { clamp: (x, a, b) => Math.max(a, Math.min(b, x)) };
new Function('HUB', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'connections-names.js'), 'utf8'))(HUB); // eslint-disable-line no-new-func
const { place, clear } = HUB.songNames;
const g = { measureText: (t) => ({ width: t.length * 7 }) };   // a canvas whose every letter is 7px wide
const stage = { W: 900, H: 560, px: 11.5 };
const song = (id, x, y, reach = 9) => ({ id, x, y, reach, name: `Song number ${id}` });

// Clears the room, moves the songs, places the names, and holds the result to what a reader sees.
function settle(items) {
  const { moved, sides } = clear(g, items, stage), after = items.map((it) => ({ ...it, ...moved.get(it.id) }));
  const names = place(g, after, stage, sides), apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) - a.reach - b.reach;
  for (const it of after) {
    assert.ok(it.x >= it.reach && it.x <= stage.W - it.reach && it.y >= it.reach && it.y <= stage.H - it.reach, `song ${it.id} left the canvas`);
    for (const o of after) if (moved.has(it.id) && o.id !== it.id) assert.ok(apart(it, o) >= 4, `song ${it.id} moved onto song ${o.id}`);
  }
  return { moved, names };
}

test('a most-played song hemmed in on every side gets its name, and the songs in the way step aside', () => {
  const ring = Array.from({ length: 12 }, (_, i) => song(i + 20, 450 + 38 * Math.cos(i * Math.PI / 6), 280 + 38 * Math.sin(i * Math.PI / 6)));
  // Song 0 is hemmed in; the eleven after it have room of their own.
  const items = [song(0, 450, 280, 20), ...Array.from({ length: 11 }, (_, i) => song(i + 1, 120 + (i % 6) * 130, i < 6 ? 60 : 500)), ...ring];
  assert.ok(!place(g, items, stage).has(0), 'the song is not hemmed in, so this proves nothing');
  const { moved, names } = settle(items);
  assert.deepEqual(items.slice(0, 12).filter((it) => !names.has(it.id)).map((it) => it.id), []);
  assert.ok(moved.size > 0 && moved.size < ring.length, `${moved.size} songs moved`);
});

test('twelve most-played songs knotted together among a crowd all get their names', () => {
  const items = Array.from({ length: 120 }, (_, i) => (i < 12 ? song(i, 390 + (i % 4) * 44, 230 + Math.floor(i / 4) * 44, 16)
    : song(i, 40 + ((i - 12) % 18) * 48, 40 + Math.floor((i - 12) / 18) * 90)));
  assert.ok(items.slice(0, 12).some((it) => !place(g, items, stage).has(it.id)), 'the knot leaves room for every name, so this proves nothing');
  const { names } = settle(items);
  assert.deepEqual(items.slice(0, 12).filter((it) => !names.has(it.id)).map((it) => it.id), []);
});

test('songs whose names already have room stay where they are', () => {
  const { moved } = settle(Array.from({ length: 12 }, (_, i) => song(i, 150 + (i % 4) * 200, 100 + Math.floor(i / 4) * 160)));
  assert.equal(moved.size, 0);
});
