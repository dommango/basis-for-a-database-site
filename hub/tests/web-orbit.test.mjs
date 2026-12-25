// Segue Network's orbits (modules/connections-orbit.js): how far out each count rides, and who sits on which orbit.
// Usage: node --test tests/web-orbit.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = { songDisc: { RING_MIN: 22 }, lerp: (a, b, t) => a + (b - a) * t };
new Function('HUB', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'connections-orbit.js'), 'utf8'))(HUB); // eslint-disable-line no-new-func
const { reaches, build, spot } = HUB.webOrbit;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const opts = { W: 964, H: 598, nameOf: String, radiusOf: () => 20 };

test('an orbit is nearer the more times the segue was made, in step with the count', () => {
  const at = reaches([14, 10, 8, 6], 0.3, 0.7, 250);
  close(at.get(14), 0.3); close(at.get(10), 0.5); close(at.get(8), 0.6); close(at.get(6), 0.7);
});

test('counts far apart or many at once still get orbits that can be told apart, in order and in room', () => {
  for (const counts of [[119, 7, 6, 5, 4, 3], Array.from({ length: 40 }, (_, i) => 60 - i)]) {
    const at = counts.map((c) => reaches(counts, 0.3, 0.7, 250).get(c));
    assert.ok(at.every((x, i) => i === 0 || x > at[i - 1] + 0.005), 'two orbits lie on each other: ' + at.join(', '));
    assert.ok(at[0] >= 0.3 - 1e-9 && at.at(-1) <= 0.7 + 1e-9, 'an orbit is out of its room');
  }
});

test('songs both ways ride a solid orbit once, songs only into it the dashed one, and a narrow stage has no dashed one', () => {
  const outs = [{ id: 1, c: 9 }, { id: 2, c: 6 }], ins = [{ id: 2, c: 8 }, { id: 3, c: 7 }];
  const wide = build(0, outs, ins, opts), narrow = build(0, outs, ins, { ...opts, W: 358, H: 420 });
  assert.deepEqual(wide.outs.map((o) => [o.id, o.two]), [[1, false], [2, true]]);
  assert.deepEqual(wide.ins.map((o) => o.id), [3]);
  assert.deepEqual(narrow.ins, []);
  assert.deepEqual(spot(wide, wide.sun, 1), { x: 482, y: 299 });
});

test('a drift moves the solid orbits and leaves the dashed one where it is', () => {
  const o = build(0, [{ id: 1, c: 9 }], [{ id: 3, c: 7 }], opts);
  assert.notDeepEqual(spot(o, o.outs[0], 1), spot(o, o.outs[0], 0));
  assert.deepEqual(spot(o, o.ins[0], 1), spot(o, o.ins[0], 0));
});

test('a song with no segue drawn is a sun alone', () => {
  const o = build(0, [], [], opts);
  assert.deepEqual([o.rings.length, o.outs.length, o.ins.length], [0, 0, 0]);
});
