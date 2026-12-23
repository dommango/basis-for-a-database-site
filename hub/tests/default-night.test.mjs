// The night the site opens on when nobody has picked one (core/default-night.js): the same all day, a different one
// on other days, and never one from outside the well-rated pool.
// Usage: node --test tests/default-night.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDerived, fixture } from './derived-harness.mjs';

const core = (file) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', file), 'utf8');
// core/util.js hangs its helpers off window.HUB and touches the document only when one is called.
const win = {};
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('window', core('util.js'))(win);
// eslint-disable-next-line no-new-func -- as above
new Function('HUB', core('default-night.js'))(win.HUB);
const N = win.HUB.defaultNight, makeDerived = loadDerived();

const show = (date, cal, votes, over = {}) => ({ date, cal, votes, songs: [['Basis for a Day'], ['Helicopters']], ...over });
const GOOD = Array.from({ length: 12 }, (_, i) => show(`${2000 + i}-03-1${i % 10}`, i % 2 ? 4.5 : 4.8, 20 + i));
const BAD = [show('1999-04-01', 5, 19), show('1999-04-02', 4.49, 90), show('1999-04-03', 5, 90, { countable: false }), show('1999-04-04', 5, 90, { songs: [] })];
const archive = (spec) => makeDerived(fixture([...spec].sort((a, b) => (a.date < b.date ? -1 : 1))));
const D = archive([...GOOD, ...BAD]);
const YEAR = Array.from({ length: 365 }, (_, i) => new Date(2026, 0, 1 + i, 12));

test('the pool is the counted setlists with enough votes and a high enough rating', () => {
  assert.deepEqual(N.pool(D).map((s) => s.date), GOOD.map((s) => s.date));
});

test('one calendar date picks one night, whatever the hour and however often it is asked', () => {
  for (const day of [1, 2, 3]) {
    const at = [[0, 0], [9, 30], [23, 59]].map(([h, m]) => N.pick(D, new Date(2026, 11, day, h, m)).date);
    assert.equal(new Set(at).size, 1, at.join(', '));
    assert.equal(N.pick(archive([...GOOD, ...BAD]), new Date(2026, 11, day)).date, at[0]);
  }
});

test('over a year every night in the pool comes round, and none from outside it', () => {
  const seen = new Set(YEAR.map((now) => N.pick(D, now).date));
  assert.deepEqual([...seen].sort(), GOOD.map((s) => s.date));
});

test('the next day opens on another night', () => {
  const picks = YEAR.map((now) => N.pick(D, now).date);
  // Twelve nights would repeat about thirty times a year if yesterday's were not passed over.
  assert.ok(picks.filter((date, i) => i && date === picks[i - 1]).length <= 5, picks.join(', '));
  assert.equal(N.pick(archive([GOOD[0]]), YEAR[0]).date, GOOD[0].date);
});

test('a night added to the pool moves only the days it wins and the days after them', () => {
  const added = '2020-07-04', more = archive([...GOOD, ...BAD, show(added, 4.9, 50)]);
  const was = YEAR.map((now) => N.pick(D, now).date), is = YEAR.map((now) => N.pick(more, now).date);
  const moved = is.flatMap((date, i) => (date === was[i] ? [] : [i]));
  assert.ok(moved.length > 0 && moved.length < YEAR.length / 4, `${moved.length} days moved`);
  assert.ok(moved.every((i) => is[i] === added || is[i - 1] === added), moved.join(', '));
});

test('an archive with no night in the pool opens on its best-rated one', () => {
  const few = archive([show('2001-01-01', 3.9, 30), show('2002-01-01', 4.2, 25), show('2003-01-01', 5, 3)]);
  for (const now of YEAR.slice(0, 10)) assert.equal(N.pick(few, now).date, '2002-01-01');
});
