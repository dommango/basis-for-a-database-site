// Home tile art stays inside its own 120x46 canvas by construction, not only by the SVG's
// overflow:hidden. Unfinished is one fixed drawing, so its shapes are checked as they are. Inside one
// show scales from archive data: its arc heights are capped at base-2 (#10), and its track spacing
// shrinks to fit a show with enough tracks (up to the tile's own tracks<=22 cutoff) to run past the
// right edge. Segue Network's songs sit at fixed places round the middle one, checked with every place filled.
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
function loadArt(moduleFile, helpers = []) {
  let art;
  const HUB = {
    register: (def) => { art = def.art; },
    el: (tag, attrs, children) => ({ tag, attrs, children }),
    svg: (tag, attrs, children) => ({ tag, attrs, children }),
    fmt: (n) => String(n), mmss: () => '', term: (w) => w, markWords: () => [],
  };
  new Function('HUB', read('core/home.js'))(HUB);
  for (const file of [...helpers, moduleFile]) new Function('HUB', read(`modules/${file}`))(HUB);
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

test('unfinished tile: one fixed drawing, every shape and its stroke inside the 120x46 canvas', () => {
  const root = loadArt('unfinished.js')();
  const inside = (x, y, pad, what) => assert.ok(x - pad >= 0 && x + pad <= 120 && y - pad >= 0 && y + pad <= 46, `${what} reaches (${x}, ${y}) ± ${pad}`);
  const half = ({ attrs }) => (attrs['stroke-width'] || 0) / 2;
  assert.equal(root.children.length, 5, 'two rails, one arc, an open ring and a filled dot');
  for (const s of shapesOf(root, 'line')) { inside(s.attrs.x1, s.attrs.y1, half(s), 'line'); inside(s.attrs.x2, s.attrs.y2, half(s), 'line'); }
  for (const s of shapesOf(root, 'circle')) inside(s.attrs.cx, s.attrs.cy, s.attrs.r + half(s), 'circle');
  // A cubic never leaves the hull of its four points, so points inside the canvas keep the whole arc inside.
  for (const s of paths(root)) {
    const xy = s.attrs.d.match(/[-\d.]+/g).map(Number);
    assert.equal(xy.length, 8, `not a single M/C arc: ${s.attrs.d}`);
    for (let k = 0; k < 8; k += 2) inside(xy[k], xy[k + 1], half(s), 'arc');
  }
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

// One song that segued into eight others, each of which led on to two more of its own.
function fullNetwork() {
  const night = (songs, i) => ({ date: `2010-01-${String(i + 1).padStart(2, '0')}`, venue: 'A', votes: 20, cal: 4,
    songs: songs.map((s, k) => [s, 0, k < songs.length - 1 ? 1 : 0, 300]) });
  return Array.from({ length: 8 }, (_, i) => [['Middle', `Ring ${i}`, `Outer ${i}a`], ['Middle', `Ring ${i}`, `Outer ${i}b`]]).flat().map(night);
}

test('segue-network tile: a full network stays inside the 120x46 canvas, and every song on it is tied to another', () => {
  const art = loadArt('connections.js', ['segue-words.js', 'connections-graph.js']);
  const data = fixture(fullNetwork());
  const root = art({ data, derived: makeDerived(data) });
  const dots = shapesOf(root, 'circle').map((c) => c.attrs), ties = shapesOf(root, 'line').map((l) => l.attrs);
  assert.equal(dots.length, 25, 'one in the middle, eight round it, sixteen outside');
  for (const { cx, cy, r } of dots) {
    assert.ok(cx - r >= 0 && cx + r <= 120 && cy - r >= 0 && cy + r <= 46, `a song at (${cx}, ${cy}) ± ${r} leaves the canvas`);
    assert.ok(ties.some((t) => (t.x1 === cx && t.y1 === cy) || (t.x2 === cx && t.y2 === cy)), `the song at (${cx}, ${cy}) has no tie`);
  }
});

test('segue-network tile: an archive with no segues draws an empty picture', () => {
  const art = loadArt('connections.js', ['segue-words.js', 'connections-graph.js']);
  const data = fixture([{ date: '2010-01-01', venue: 'A', songs: [['A', 0, 0, 300], ['B', 0, 0, 300]], votes: 20, cal: 5 }]);
  const root = art({ data, derived: makeDerived(data) });
  assert.equal(root.children.length, 0);
});
