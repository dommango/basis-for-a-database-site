// HUB.songsPlayer: Top songs over the years' playback, show by show at a speed, and on a timer with motion off.
// Usage: node --test tests/top-songs-play.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub } from './derived-harness.mjs';

const HUB = loadHub(['top-songs-play.js']);
let level = 0;
HUB.clock = { wake() {}, level: () => level };

function player(length, reducedMotion = false) {
  HUB.env = { reducedMotion };
  const shown = [], states = [];
  const p = HUB.songsPlayer({ length, show: (i) => { if (shown.at(-1) !== i) shown.push(i); }, changed: (on) => states.push(on) });
  return { p, shown, states };
}
// Run frames ms apart until playback asks for no more; how long that took, in ms.
function run(p, ms = 16) {
  let t = 0;
  while (p.frame(t)) t += ms;
  return t;
}
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

test('playback opens at three shows a second', () => assert.equal(player(9).p.speed(), 3));

test('playback shows every show once, in order, and stops on the last', () => {
  const { p, shown, states } = player(200);
  p.play(0);
  run(p);
  assert.deepEqual(shown, upTo(200));
  assert.deepEqual(states, [true, false]);
});

test('a page too slow for the speed falls behind rather than skipping a show', () => {
  const { p, shown } = player(50);
  p.setSpeed(24);
  p.play(0);
  run(p, 400);
  assert.deepEqual(shown, upTo(50));
});

test('the speed picked sets how long playback takes, and the time given for it is right', () => {
  for (const speed of player(1).p.speeds()) {
    const { p } = player(240);
    p.setSpeed(speed);
    p.play(0);
    const secs = run(p) / 1000;
    assert.ok(Math.abs(secs - p.lasts(speed)) < 0.02 * p.lasts(speed) + 1 / speed, `${speed} a second: ${secs} s, not ${p.lasts(speed)}`);
  }
});

test('with motion off a timer shows whole shows only, no faster than three a second, and frames do nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // A millisecond at a time: the mock counts a timer set during a tick from that tick's end.
  const wait = (ms) => { for (let i = 0; i < ms; i++) t.mock.timers.tick(1); };
  const { p, shown, states } = player(5, true);
  assert.deepEqual(p.speeds(), [1, 3]);
  assert.equal(p.speed(), 3);
  p.play(0);
  assert.equal(p.frame(0), false);
  assert.equal(p.frame(5000), false);
  assert.deepEqual(shown, [0]);
  wait(700);
  assert.deepEqual(shown, [0, 1, 2]);
  p.setSpeed(1);
  wait(999);
  assert.deepEqual(shown, [0, 1, 2]);
  wait(5000);
  assert.deepEqual(shown, upTo(5));
  assert.deepEqual(states, [true, false]);
});

test('when the page proves too slow for frames, playback under way carries on by the timer and still ends', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { p, shown, states } = player(6);
  p.setSpeed(24);
  p.play(0);
  p.frame(0);
  p.frame(50);
  assert.deepEqual(shown, [0, 1]);
  level = 3;
  p.still();
  level = 3;
  assert.equal(p.frame(100), false);
  for (let i = 0; i < 2000; i++) t.mock.timers.tick(1);
  level = 0;
  assert.deepEqual(shown, upTo(6));
  assert.deepEqual(states, [true, false]);
});
