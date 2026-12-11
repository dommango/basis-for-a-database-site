// The mark as a solid (modules/every-show-solid.js): which piece a point falls in, the evenly spread
// places, the exact assignment, the clock and a kept arrangement laid on today's nights.
// Usage: node --test tests/every-show-solid.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const HUB = {};
for (const file of ['core/lineup.js', 'modules/every-show-solid.js']) {
  // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
  new Function('HUB', readFileSync(join(src, file), 'utf8'))(HUB);
}
const M = HUB.markSolid, lineup = HUB.lineup;

// A run of nights, `per` a year from `from` to `to`, spread through each year in date order.
function nights(from, to, per, depth = () => null) {
  const out = [];
  for (let y = from; y <= to; y++) {
    for (let k = 0; k < per; k++) {
      const m = 1 + Math.floor((12 * k) / per), d = 1 + (k % 27);
      out.push({ date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, year: y, depth: depth(out.length) });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
const angle = (u, v) => ((Math.atan2(u, -v) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

test('the pieces are the mark’s: left, top right, bottom right, with the channel and hub empty', () => {
  const at = (u, v) => M.pieceAt(u, v);
  assert.equal(at(-0.6, -0.5), M.LEFT);
  assert.equal(at(-0.1, 0.6), M.LEFT, 'left of the bottom arm');
  assert.equal(at(0.5, -0.6), M.TOP);
  assert.equal(at(0.6, 0.4), M.BOTTOM);
  for (const [u, v, where] of [[0, 0, 'hub'], [-0.2, -0.7, 'top arm'], [0.7, -0.2, 'right arm'], [0.16, 0.7, 'bottom arm'], [-0.25, 0.1, 'hub step']]) {
    assert.equal(at(u, v), M.CHANNEL, `the ${where} is channel`);
  }
});

test('the places fill a piece evenly, inside the ball, the same on every run, and adding one moves none', () => {
  const a = M.places(M.TOP, 160), b = M.places(M.TOP, 160), c = M.places(M.TOP, 200);
  assert.deepEqual([...a], [...b]);
  assert.deepEqual([...a], [...c.subarray(0, a.length)], 'the first places do not depend on how many are asked for');
  const near = [];
  for (let k = 0; k < 160; k++) {
    const [u, v, z] = a.subarray(3 * k, 3 * k + 3);
    assert.ok(u * u + v * v + z * z <= 1 && M.pieceAt(u, v) === M.TOP, `place ${k} is outside the top-right piece`);
    let d = Infinity;
    for (let j = 0; j < 160; j++) if (j !== k) d = Math.min(d, Math.hypot(a[3 * j] - u, a[3 * j + 1] - v, a[3 * j + 2] - z));
    near.push(d);
  }
  const mean = near.reduce((s, x) => s + x, 0) / near.length;
  assert.ok(Math.min(...near) > 0.4 * mean, `two places crowd each other: ${Math.min(...near).toFixed(3)} against a mean gap of ${mean.toFixed(3)}`);
});

test('the assignment is the cheapest there is', () => {
  const rnd = M.random(42), perms = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
  for (let n = 1; n <= 6; n++) {
    const cost = Float64Array.from({ length: n * n }, () => Math.round(rnd() * 100));
    const col = M.assign(cost, n), got = [...col].reduce((s, j, i) => s + cost[i * n + j], 0);
    const best = Math.min(...perms([...Array(n).keys()]).map((p) => p.reduce((s, j, i) => s + cost[i * n + j], 0)));
    assert.equal(new Set(col).size, n, 'two rows share a column');
    assert.equal(got, best, `n = ${n}`);
  }
});

test('the clock: each era in its own piece, the years clockwise, the date out from the hub, the guest drummers in the channel', () => {
  const list = nights(1995, 2026, 24).concat([
    { date: '2005-09-13', year: 2005, depth: null }, { date: '2005-11-18', year: 2005, depth: null }, { date: '2005-11-19', year: 2005, depth: null },
  ]).sort((a, b) => (a.date < b.date ? -1 : 1));
  const { pos, piece, spokes } = M.clock(list, lineup);
  const seen = new Set();
  list.forEach((x, k) => {
    const [u, v] = pos.subarray(3 * k, 3 * k + 2), want = M.pieceOf(x.date, lineup);
    assert.equal(piece[k], want);
    assert.equal(M.pieceAt(u, v), want, `${x.date} stands outside its piece`);
    seen.add(pos.subarray(3 * k, 3 * k + 3).join(','));
  });
  assert.equal(seen.size, list.length, 'two nights share a place');
  assert.equal(M.pieceOf('1999-12-31', lineup), M.TOP);
  assert.equal(M.pieceOf('2000-03-11', lineup), M.BOTTOM, 'the Triscuits open the second piece');
  assert.equal(M.pieceOf('2005-08-27', lineup), M.BOTTOM, 'Sammy’s last night closes it');
  assert.equal(M.pieceOf('2005-12-28', lineup), M.LEFT, 'Allen’s first night opens the left');
  // Within each piece the years follow one another clockwise.
  for (const p of [M.LEFT, M.TOP, M.BOTTOM]) {
    const mine = spokes.filter((s) => s.piece === p);
    mine.slice(1).forEach((s, k) => assert.ok(s.a0 >= mine[k].a1 - 1e-9, `${s.year} starts before ${mine[k].year} ends`));
  }
  // Within each year, later nights sit farther from the hub.
  for (const y of [1998, 2003, 2015]) {
    const ks = list.map((x, k) => [x, k]).filter(([x]) => x.year === y).map(([, k]) => k);
    const r = ks.map((k) => Math.hypot(pos[3 * k], pos[3 * k + 1]));
    const firstHalf = r.slice(0, r.length / 2).reduce((s, x) => s + x, 0), lastHalf = r.slice(r.length / 2).reduce((s, x) => s + x, 0);
    assert.ok(lastHalf > firstHalf, `${y}: the later nights are not farther out`);
  }
  assert.ok(angle(pos[0], pos[1]) > 300 * Math.PI / 180 || angle(pos[0], pos[1]) < Math.PI / 2, 'the first night is not near the top');
});

test('the clock’s depth: within a year, the higher a night’s fact, the nearer the reader', () => {
  const list = nights(2010, 2012, 40, (k) => (k * 37) % 101);
  const { pos } = M.clock(list, lineup);
  for (const y of [2010, 2011, 2012]) {
    const ks = list.map((x, k) => [x, k]).filter(([x]) => x.year === y).map(([, k]) => k).sort((a, b) => list[a].depth - list[b].depth);
    const share = (k) => pos[3 * k + 2] / Math.sqrt(Math.max(1e-6, 1 - pos[3 * k] ** 2 - pos[3 * k + 1] ** 2));
    const low = ks.slice(0, 10).reduce((s, k) => s + share(k), 0), high = ks.slice(-10).reduce((s, k) => s + share(k), 0);
    assert.ok(high > low, `${y}: the highest facts are not in front`);
  }
});

test('a kept arrangement keeps every night it names and seats the rest in free places', () => {
  const list = nights(2010, 2011, 30), keys = list.map((x) => x.date);
  const fallback = M.clock(list, lineup).pos;
  // The file names the first 50 nights, in reverse, and one night the archive no longer has.
  const file = { pieces: [['1990-01-01', ...keys.slice(0, 50).reverse()], [], []] };
  const pos = M.kept(list, keys, lineup, file, fallback), sites = M.places(M.LEFT, 61);
  keys.slice(0, 50).reverse().forEach((key, s) => {
    const k = keys.indexOf(key);
    assert.deepEqual([...pos.subarray(3 * k, 3 * k + 3)], [...Float32Array.from(sites.subarray(3 * (s + 1), 3 * s + 6))], `${key} left its kept place`);
  });
  const seen = new Set(list.map((_, k) => pos.subarray(3 * k, 3 * k + 3).join(',')));
  assert.equal(seen.size, list.length, 'two nights share a place');
  for (let k = 0; k < list.length; k++) assert.equal(M.pieceAt(pos[3 * k], pos[3 * k + 1]), M.LEFT);
});
