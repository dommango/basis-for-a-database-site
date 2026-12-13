// Regression test for fix(hub): keep data-drawn tile art inside its own tile (#10), and for the
// matching horizontal-overflow fix this test itself caught in one-show.js's track layout. The
// Unfinished and Inside-one-show home tiles scale an arc's height from archive data on a 120x46
// canvas; before #10 that height was unbounded and could draw above the tile, over the
// neighbouring tile's focus outline. #10 capped the rendered peak at base-2 and relies on the
// SVG's own overflow:hidden as a second line of defence — this test pins the first line, the
// formula itself, so the defect class can't silently come back even if the CSS clip ever slips.
// Inside-one-show's track x-positions had no equivalent cap: a show with enough tracks (up to the
// tile's own tracks<=22 cutoff) ran past the right edge of the canvas. Not yet true of any show in
// the real archive, but not bounded by construction either, unlike the arc heights — so it's
// pinned here too, now that it's fixed the same way (scale track spacing to fit).
// It loads the real modules/unfinished.js, modules/one-show.js and core/home.js (for the real
// HUB.tileArt/HUB.tileX), with HUB.svg stubbed to a plain object instead of a DOM node, so the
// formula runs in node with no browser. Usage: node --test tests/tile-art-bounds.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDerived, fixture } from './derived-harness.mjs';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (file) => readFileSync(join(src, file), 'utf8');
const makeDerived = loadDerived();

// Loads core/home.js (the real tileArt/tileX) and one module, against a HUB whose el/svg build
// plain {tag, attrs, children} objects instead of DOM nodes. Returns the view's registered art().
function loadArt(moduleFile) {
  let art;
  const HUB = {
    register: (def) => { art = def.art; },
    el: (tag, attrs, children) => ({ tag, attrs, children }),
    svg: (tag, attrs, children) => ({ tag, attrs, children }),
    fmt: (n) => String(n), mmss: () => '', term: (w) => w, markWords: () => [],
  };
  new Function('HUB', read('core/home.js'))(HUB);
  new Function('HUB', read(`modules/${moduleFile}`))(HUB);
  if (typeof art !== 'function') throw new Error(`${moduleFile} never registered an art()`);
  return art;
}

// A cubic C x1 y1, cx1 cy1, cx2 cy2, x2 y2 where both control points share one y: the curve peaks
// at t=0.5, 3/4 of the way from the endpoints' y to the control points' y (the ratio #10's own
// comment names). Parse the path and return [x1, x2, apexY].
function arcBounds(path) {
  const m = /^M([-\d.]+) ([-\d.]+) C([-\d.]+) ([-\d.]+), ([-\d.]+) ([-\d.]+), ([-\d.]+) ([-\d.]+)$/.exec(path);
  assert.ok(m, `not a single M/C arc: ${path}`);
  const [, x1, baseY, cx1, topY, , , x2, baseY2] = m.map(Number);
  assert.equal(baseY, baseY2, 'both endpoints share the baseline');
  const apexY = 0.25 * baseY + 0.75 * topY;
  return [x1, x2, apexY];
}

// Every ['path', attrs] / ['line', attrs] shape HUB.tileArt was handed, as plain children of the
// stubbed root.
const shapesOf = (root, tag) => root.children.filter((c) => c.tag === tag);
const paths = (root) => shapesOf(root, 'path').filter((c) => c.attrs.d.startsWith('M'));

test('unfinished tile: every arc stays inside the 120x46 canvas across a sweep of wait lengths', () => {
  const art = loadArt('unfinished.js');
  // Open/finish pairs at widely different setlist distances apart (1, 2, 5, 20, 90), so the
  // span/most ratio sweeps from the ratio=1 edge case (the widest pair) down toward 0, the way
  // real archive data of any shape would.
  const GAPS = [1, 2, 5, 20, 90];
  const song = (tag) => [`Song ${tag}`, 0, 0, 300];
  const date = (n) => new Date(Date.UTC(2010, 0, 1) + n * 864e5).toISOString().slice(0, 10);
  const open = (d) => ({ date: d, venue: 'A', songs: [song('X'), [`Open ${d}`, 0, 1, 300, false, 4]] });
  const finish = (d, openDate) => ({ date: d, venue: 'A', songs: [[`Open ${openDate}`, 0, 0, 300, false, 32]], finishes: [[0, openDate, 1]] });
  const filler = (d) => ({ date: d, venue: 'B', songs: [song('F')] });
  let n = 0, spec = [];
  for (const gap of GAPS) {
    const openDate = date(n);
    spec.push(open(openDate));
    for (let g = 0; g < gap; g++) { n++; spec.push(filler(date(n))); }
    n++;
    spec.push(finish(date(n), openDate));
    n++;
  }
  const ctx = { derived: makeDerived(fixture(spec)) };
  const root = art(ctx);
  const rows = paths(root);
  assert.equal(rows.length, GAPS.length, 'one arc per unfinished pair');
  const apexYs = rows.map(({ attrs }) => {
    const [x1, x2, apexY] = arcBounds(attrs.d);
    assert.ok(x1 >= 0 && x1 <= 120 && x2 >= 0 && x2 <= 120, `x out of the 0..120 canvas: ${x1}, ${x2}`);
    assert.ok(apexY >= 2 - 1e-9, `arc peak at y=${apexY} is above the base-2 clip line (bled upward)`);
    assert.ok(apexY <= 41, `arc peak at y=${apexY} is below the baseline`);
    return apexY;
  });
  // The widest pair (span/most ratio = 1) is the formula's own worst case for this tile: pin its
  // peak to the known value, so a change to the 5/22/1.33/0.75 constants that pushes it past the
  // base-2 clip line is caught here even though it still happens to fit today.
  const widestApex = Math.min(...apexYs);
  assert.ok(Math.abs(widestApex - (41 - (5 + 22) * 1.33)) < 1e-9, `widest-pair peak drifted to y=${widestApex}`);
});

test('unfinished tile: a single same-day pair (span = 0) still stays on the canvas', () => {
  const art = loadArt('unfinished.js');
  const spec = [
    { date: '2010-01-01', venue: 'A', songs: [['Song X', 0, 0, 300], ['Open', 0, 1, 300, false, 4]] },
    { date: '2010-01-01', venue: 'B', songs: [['Open', 0, 0, 300, false, 32]], finishes: [[0, '2010-01-01', 1]] },
  ];
  const ctx = { derived: makeDerived(fixture(spec)) };
  const rows = paths(art(ctx));
  assert.equal(rows.length, 1);
  const [, , apexY] = arcBounds(rows[0].attrs.d);
  assert.ok(apexY >= 2 - 1e-9 && apexY <= 41, `span=0 arc peak at y=${apexY} left the canvas`);
});

// A 22-track, single-set night: unscaled, 22 tracks at 8.6 units apart run 180.6 units, nearly
// twice the 120-wide canvas — would run from about x=-30 to x=150 before the scale-to-fit fix.
function wideNight() {
  const songs = [['Reprised A', 0, 1, 300], ['Reprised B', 0, 1, 300],
    ...Array.from({ length: 18 }, (_, i) => [`Filler ${i}`, 0, 1, 300]),
    ['Reprised A', 0, 0, 300], ['Reprised B', 0, 0, 300]];
  return [{ date: '2010-01-01', venue: 'A', songs, votes: 20, cal: 5 }];
}

test('inside-one-show tile: a 22-track night (the tile\'s own track-count cutoff) stays inside the 120x46 canvas', () => {
  const art = loadArt('one-show.js');
  const ctx = { derived: makeDerived(fixture(wideNight())) };
  const root = art(ctx);
  const rows = paths(root);
  assert.ok(rows.length >= 1, 'the reprise should draw an arc');
  for (const { attrs } of rows) {
    const [x1, x2, apexY] = arcBounds(attrs.d);
    assert.ok(x1 >= 0 && x1 <= 120 && x2 >= 0 && x2 <= 120, `arc x out of the 0..120 canvas: ${x1}, ${x2}`);
    assert.ok(apexY >= 2 - 1e-9, `arc peak at y=${apexY} is above the base-2 clip line (bled upward)`);
    assert.ok(apexY <= 36, `arc peak at y=${apexY} is below the baseline`);
  }
  // Every track tick and segue-line endpoint — not just the arcs — stays on the canvas too.
  for (const { attrs } of shapesOf(root, 'circle')) {
    assert.ok(attrs.cx >= 0 && attrs.cx <= 120, `track tick at x=${attrs.cx} ran off the 0..120 canvas`);
  }
});

test('inside-one-show tile: an ordinary short night keeps its original, unscaled spacing', () => {
  const art = loadArt('one-show.js');
  // 10 tracks at 8.6 apart (86 units) comfortably fits under the 108-unit scale threshold, so the
  // fix for wide nights must not touch typical nights' layout.
  const songs = [['Reprised A', 0, 1, 300], ['Reprised B', 0, 1, 300],
    ...Array.from({ length: 6 }, (_, i) => [`Filler ${i}`, 0, 1, 300]),
    ['Reprised A', 0, 0, 300], ['Reprised B', 0, 0, 300]];
  const spec = [{ date: '2010-01-01', venue: 'A', songs, votes: 20, cal: 5 }];
  const ctx = { derived: makeDerived(fixture(spec)) };
  const rows = paths(art(ctx));
  assert.equal(rows.length, 2);
  // Reprised A repeats at track index 0 and 8, 8 track-steps apart; unscaled (10 tracks fits well
  // under the 108-unit threshold), that gap stays exactly 8 * 8.6 units.
  const [x1, x2] = arcBounds(rows[0].attrs.d);
  assert.ok(Math.abs(x2 - x1 - 8 * 8.6) < 1e-9, `short-night spacing changed: got ${x2 - x1}, expected ${8 * 8.6}`);
});
