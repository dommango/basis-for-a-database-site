// HUB.tapeLayout(): Inside one show's setlist drawn as tape. Each song is as wide as it ran, every
// set shares one scale, a segued run is one unbroken length, and a night with no lengths draws none.
// Usage: node --test tests/tape.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'one-show-tape.js');
const HUB = {};
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('HUB', readFileSync(file, 'utf8'))(HUB);
const { tapeLayout } = HUB;

// A show from `[set, segue, secs]` rows, shaped the way core/data.js decodes one.
const show = (rows) => {
  const tracks = rows.map(([set, segue, secs], k) => ({ k, set, segue, secs }));
  return { tracks, timed: tracks.filter((t) => t.secs).length };
};
const cell = (G, k) => G.rows.flatMap((r) => r.cells).find((c) => c.k === k);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('a night with no lengths draws no tape', () => {
  assert.equal(tapeLayout(show([[0, 1, 0], [0, 0, 0], [1, 0, 0]]), 900), null);
});

test('each song is as wide as it ran, on one scale across every set', () => {
  const G = tapeLayout(show([[0, 0, 300], [0, 0, 600], [1, 0, 1200], [1, 0, 600]]), 900);
  close(cell(G, 1).w, 2 * cell(G, 0).w);
  close(cell(G, 2).w, 4 * cell(G, 0).w);
  close(cell(G, 3).w, cell(G, 1).w);
  // The longer set fills the strip; the shorter one stops where its own minutes run out.
  const end = (r) => r.runs[r.runs.length - 1].x + r.runs[r.runs.length - 1].w;
  close(end(G.rows[1]), 900 - 4);
  assert.ok(end(G.rows[0]) < end(G.rows[1]));
  assert.deepEqual(G.rows.map((r) => r.secs), [900, 1800]);
});

test('a segued run is one unbroken length; a stop leaves a gap', () => {
  const G = tapeLayout(show([[0, 1, 400], [0, 1, 500], [0, 0, 300], [0, 0, 200]]), 900);
  const [joined, alone] = G.rows[0].runs;
  assert.equal(G.rows[0].runs.length, 2);
  assert.ok(joined.segued && !alone.segued);
  close(cell(G, 1).x, cell(G, 0).x + cell(G, 0).w);
  close(cell(G, 2).x, cell(G, 1).x + cell(G, 1).w);
  assert.ok(cell(G, 3).x > cell(G, 2).x + cell(G, 2).w, 'no gap where the band stopped');
  close(joined.w, cell(G, 0).w + cell(G, 1).w + cell(G, 2).w);
});

test('a song with no length is a fixed stub, and the strip still fits', () => {
  const G = tapeLayout(show([[0, 0, 600], [0, 0, 0], [1, 0, 0], [1, 1, 900], [1, 0, 300]]), 375);
  assert.equal(cell(G, 1).timed, false);
  assert.equal(cell(G, 1).w, cell(G, 2).w);
  assert.ok(cell(G, 1).w > 0 && cell(G, 1).w < 20);
  const last = G.rows[1].cells[G.rows[1].cells.length - 1];
  assert.ok(last.x + last.w <= 375);
  close(cell(G, 3).w, 3 * cell(G, 4).w);
});

test('a mostly untimed set on a narrow strip still gives its timed songs width', () => {
  const rows = [[0, 1, 600], ...Array.from({ length: 24 }, () => [0, 1, 0]), [0, 0, 300]];
  const G = tapeLayout(show(rows), 280);
  assert.ok(cell(G, 0).w > 0 && cell(G, 25).w > 0);
  close(cell(G, 0).w, 2 * cell(G, 25).w);
  const last = G.rows[0].cells[G.rows[0].cells.length - 1];
  assert.ok(last.x + last.w <= 280);
});
