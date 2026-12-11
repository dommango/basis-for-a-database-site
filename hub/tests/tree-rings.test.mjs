// The tree rings (core/tree-rings.js): where each night's tick sits, the order they are drawn in, and
// where the drummer-change hairline steps across its year, pinned on synthetic archives.
// Usage: node --test tests/tree-rings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
// core/util.js's ramp steps, which the rings colour by; util.js itself needs a browser to load.
const HUB = { ratingStep: (r) => (r >= 4.3 ? 5 : r >= 4.0 ? 4 : r >= 3.7 ? 3 : r >= 3.4 ? 2 : r >= 3.0 ? 1 : 0) };
new Function('HUB', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'tree-rings.js'), 'utf8'))(HUB); // eslint-disable-line no-new-func
const { layout, angleOf, SMALL } = HUB.treeRings;
const TOP = -Math.PI / 2, TAU = 2 * Math.PI;
const close = (a, b) => Math.abs(a - b) < 1e-9;

// Two nights at the archive's ends, so its span is 1995 to 2026 as the live archive's is.
const archive = (extra = []) => makeDerived(fixture([
  { date: '1995-03-01', songs: [['Basis for a Day']] }, ...extra, { date: '2026-03-01', songs: [['Basis for a Day']] }]));
const span = { Y0: 1995, Y1: 2026 };
const night = (i, date, o = {}) => ({ i, date, countable: true, votes: 0, cal: 0, ...o });

test('each year runs once round over its own length, so a leap year’s 31 December still sits short of the top', () => {
  assert.ok(close(angleOf('2001-01-01'), TOP + (0.5 / 365) * TAU), '1 January is half a day past the top');
  assert.ok(close(angleOf('2000-01-01'), TOP + (0.5 / 366) * TAU), 'in a leap year a day is a 366th of the turn');
  for (const date of ['2000-12-31', '2004-12-31', '2001-12-31']) {
    assert.ok(angleOf(date) < TOP + TAU, `${date} lands before the top, not past it`);
    assert.ok(close(TOP + TAU - angleOf(date), (0.5 / (date.startsWith('2001') ? 365 : 366)) * TAU), `${date} is half a day short of the top`);
  }
});

test('one tick per night, 1995 the middle ring and 2026 the rim, inside the drawing at every size', () => {
  const shows = [night(0, '1995-03-01'), night(1, '2010-07-04'), night(2, '2026-03-01')];
  for (const size of [150, 358, 560]) {
    const L = layout(shows, span, [], size);
    assert.equal(L.ticks.length, 3, 'every night is drawn');
    const r = (i) => L.ticks.find((t) => t.i === i).r;
    assert.ok(close(r(0), L.r0) && close(r(2), L.r1), 'the first year is the middle ring and the last the rim');
    assert.ok(close(r(1), L.r0 + 15 * L.pitch), 'a year sits on its own ring, evenly spaced');
    assert.ok(L.r1 + L.tick / 2 <= size / 2, `the rim's ticks stay inside the ${size}px drawing`);
    assert.equal(L.small, size < SMALL, 'the rim and its labels drop only at a small size');
    if (!L.small) assert.ok(L.r1 + 24 + 8 <= size / 2, 'the month names fit inside the drawing');
  }
});

test('the quietest nights are drawn first, so the top-rated sit on top', () => {
  const shows = [night(0, '2001-12-29', { votes: 30, cal: 4.6 }), night(1, '2001-12-30', { votes: 0 }),
    night(2, '2001-12-31', { countable: false }), night(3, '2002-12-31', { votes: 12, cal: 2.5 }), night(4, '2003-12-31', { votes: 9, cal: 3.8 })];
  const order = layout(shows, span, [], 560).ticks.map((t) => [t.i, t.step]);
  assert.deepEqual(order, [[2, -2], [1, -1], [3, 0], [4, 3], [0, 5]],
    'a date not counted, then no votes, then the rating ramp from the bottom step to the top');
});

test('each drummer change is one step across its year, on the day the drummer changed', () => {
  const d = archive();
  const L = layout([], d.range(), d.eras(), 560);
  assert.deepEqual(L.steps.map((s) => s.date), ['2005-09-13', '2025-10-31'], 'the guest drummers and Allen’s first night are one change, not two');
  const [a, b] = L.steps;
  assert.ok(close(a.a, TOP + (255 / 365) * TAU), '2005-09-13 is 255 days into 2005');
  assert.ok(close(b.a, TOP + (303 / 365) * TAU), '2025-10-31 is 303 days into 2025');
  const ring = (y) => L.r0 + (y - 1995) * L.pitch;
  assert.ok(close((a.rOut + a.rIn) / 2, ring(2005)) && close(a.rOut - a.rIn, L.pitch), 'it runs outside 2005’s ring, then inside it');
  assert.ok(close((b.rOut + b.rIn) / 2, ring(2025)), 'and the same across 2025');
  const shows = [night(0, '2005-09-12'), night(1, '2005-09-13')];
  const [before, after] = layout(shows, d.range(), d.eras(), 560).ticks;
  assert.ok(before.a < a.a && after.a > a.a, 'the last night before the change is on the old side, the first after it on the new');
});
