// The song disc (core/song-disc.js): where its bars, baseline and mark sit, the mark's blue, and the per-song
// segue share it reads from derived.songSegues(), pinned on synthetic setlists.
// Usage: node --test tests/song-disc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const HUB = {};
new Function('HUB', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'song-disc.js'), 'utf8'))(HUB); // eslint-disable-line no-new-func
const { layout, scale, tint } = HUB.songDisc;
const TOP = -Math.PI / 2, TAU = 2 * Math.PI;
const close = (a, b) => Math.abs(a - b) < 1e-9;

// Two nights at the archive's ends, so its span is 1995 to 2026 as the live archive's is.
const span = (extra = []) => makeDerived(fixture([
  { date: '1995-03-01', songs: [['Basis for a Day']] }, ...extra, { date: '2026-03-01', songs: [['Basis for a Day']] }]));

test('the baseline breaks at the two drummer changes, 2005-09-13 and 2025-10-31, and only there', () => {
  const s = scale(span());
  assert.equal(s.breaks.length, 2, 'the guest drummers and Allen’s first night are one change, not two');
  assert.ok(close(s.breaks[0], 2005 + 255 / 365), '2005-09-13 is 255 days into 2005');
  assert.ok(close(s.breaks[1], 2025 + 303 / 365), '2025-10-31 is 303 days into 2025');
  const L = layout(new Map(), s, 170);
  assert.equal(L.baseline.length, 3, 'three stretches of baseline');
  assert.ok(close(L.baseline[0][0], TOP) && close(L.baseline[2][1], TOP + TAU), 'it starts and ends at the top, unbroken there');
  const at = (y) => TOP + (y - 1995) * TAU / 32;
  assert.ok(L.baseline[0][1] < at(s.breaks[0]) && L.baseline[1][0] > at(s.breaks[0]), 'a gap straddles the first change');
});

test('one bar per year played, none for a year without the song, longer for more plays', () => {
  const s = { Y0: 1995, Y1: 2026, breaks: [], max: 64 };
  const L = layout(new Map([[1998, 64], [1999, 16], [2026, 1]]), s, 100);
  assert.deepEqual(L.bars.map((b) => b.year), [1998, 1999, 2026], 'no bar, and no placeholder, for a year it sat out');
  const len = (b) => b.r1 - b.r0;
  assert.ok(close(len(L.bars[0]), 100 * 0.14), 'the busiest year reaches the full stretch');
  assert.ok(close(len(L.bars[1]), 100 * 0.14 * 0.5), 'length grows with the square root of plays');
  assert.ok(close(len(layout(new Map([[2001, 1]]), { ...s, max: 10000 }, 100).bars[0]), 1.2), 'a single play is still a visible stub');
  assert.ok(close(L.bars[0].a, TOP + 3.5 * TAU / 32), 'a year sits in the middle of its own slice, 1995 at the top');
  assert.ok(L.bars.every((b) => b.r0 > L.rb), 'bars grow outward from the baseline');
});

test('the busiest year stays inside the disc at every size, a list row as well as a header', () => {
  const s = { Y0: 1995, Y1: 2026, breaks: [], max: 62 };
  for (const size of [HUB.songDisc.SIZE.row, HUB.songDisc.SIZE.header]) {
    const L = layout(new Map([[1998, 62], [1999, 44]]), s, size);
    assert.ok(L.bars[0].r1 <= size / 2 + 1e-9, `the full-stretch bar ends inside the ${size}px disc`);
    assert.ok(L.bars[0].r1 > L.bars[1].r1, `at ${size}px a busier year still reaches further`);
    assert.ok(L.rm > 0 && L.rm < L.rb, 'the mark still sits inside the baseline');
  }
});

test('the mark is one blue, deeper for a song that segued more often, and none for a song that never did', () => {
  const ramp = ['#d5e8f1', '#81c9e9', '#2f7fcf'];
  assert.equal(tint(0, ramp), null, 'a song that never segued takes no blue');
  assert.equal(tint(0.5, ramp), 'rgb(129, 201, 233)', 'half its plays is the middle of the ramp');
  assert.equal(tint(1, ramp), 'rgb(47, 127, 207)', 'every play is the deep end');
  const light = (share) => tint(share, ramp).match(/\d+/g).reduce((a, v) => a + +v, 0);
  const shares = [0.01, 0.2, 0.4, 0.6, 0.8, 1];
  assert.ok(shares.every((x, i) => !i || light(x) < light(shares[i - 1])), 'each step up is a deeper blue');
});

test('songSegues counts every play and those that segued within the set, over every setlist', () => {
  const d = span([
    { date: '2001-03-01', songs: [['Crickets', 0, 1], ['Aceetobee', 0, 1], ['Crickets', 1, 0]] },
    { date: '2001-03-02', countable: false, songs: [['Crickets', 0, 1], ['Helicopters', 1, 0]] },
  ]);
  const crickets = d.songSegues().get(1);
  assert.deepEqual(crickets, { plays: 3, segued: 1 }, 'a segue into the next set is a stop, and an uncounted night still counts');
  assert.equal(HUB.songDisc.seguedShare({ derived: d }, 1), 1 / 3);
  assert.equal(HUB.songDisc.seguedShare({ derived: d }, 99), 0, 'a song never played has no share');
});
