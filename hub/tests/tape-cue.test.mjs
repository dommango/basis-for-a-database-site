// HUB.tapeCue(): where one setlist row of a night starts on its tape, from the top, a third of the way
// in, in its jam, its last seconds or a number of seconds in, across a row the tape split in two. Bisco Cracked plays
// each card from it, and the player (core/player.js) every Play.
// Usage: node --test tests/tape-cue.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'player.js');
const HUB = { el: () => null, mmss: String };
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('HUB', readFileSync(file, 'utf8'))(HUB);

// Three rows: 300 s, 600 s (split on the tape into 200 + 400), and an untaped encore; a filler track first.
const show = { tracks: [{ k: 0, tapeSecs: 300 }, { k: 1, tapeSecs: 600 }, { k: 2, tapeSecs: 0 }] };
const tracks = [41, 300, 200, 400].map((secs, i) => ({ title: 't' + i, secs, url: `https://archive.org/download/x/${i}.mp3` }));
const tape = { tracks, map: HUB.tapeMap(show, tracks) };

test('a row from the top starts on its own tape track', () => {
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 0, 'top') }, { j: 1, at: 0 });
});

test('a third of the way in, and the last seconds, land inside the row', () => {
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 0, 'third') }, { j: 1, at: 100 });
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 0, 'tail', 20) }, { j: 1, at: 280 });
});

test('a row the tape split in two is walked into its second piece', () => {
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, 'third') }, { j: 3, at: 0 });
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, 'tail', 20) }, { j: 3, at: 380 });
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, 'top') }, { j: 2, at: 0 });
});

test('a row with no length, or a tape with no map, has no cue', () => {
  assert.equal(HUB.tapeCue(show, tape, 2, 'top'), null);
  assert.equal(HUB.tapeCue(show, { tracks, map: null }, 0, 'top'), null);
  assert.equal(HUB.tapeCue(show, null, 0, 'top'), null);
});

test('in the jam: a short song starts at its middle, one of 8 minutes or more 55% in, never in its first or last 15%', () => {
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 0, 'jam') }, { j: 1, at: 150 });
  // 600 s long, split 200 + 400 on the tape: 330 s in is 130 s into the second piece.
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, 'jam') }, { j: 3, at: 130 });
  for (const secs of [60, 240, 479, 480, 900, 1800]) {
    const one = { tracks: [{ k: 0, tapeSecs: secs }] }, t = [{ title: 'a', secs, url: 'https://archive.org/download/x/a.mp3' }];
    const { at } = HUB.tapeCue(one, { tracks: t, map: HUB.tapeMap(one, t) }, 0, 'jam');
    assert.ok(at >= secs * 0.15 && at <= secs * 0.85, `${secs} s starts at ${at}`);
  }
});

test('a number of seconds into a row lands on its tape track, across a split, and never past the row', () => {
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 0, 0) }, { j: 1, at: 0 });
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 0, 120) }, { j: 1, at: 120 });
  // 250 s into the 600 s row is 50 s into its second piece.
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, 250) }, { j: 3, at: 50 });
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, -5) }, { j: 2, at: 0 });
  assert.deepEqual({ ...HUB.tapeCue(show, tape, 1, 9999) }, { j: 3, at: 400 });
});

test('each tape track names the setlist row it is part of: a filler none, both pieces of a split row the row', () => {
  assert.deepEqual(HUB.tapeRows(show, tape), [-1, 0, 1, 1]);
  assert.deepEqual(HUB.tapeRows(show, { tracks, map: null }), [-1, -1, -1, -1]);
});
