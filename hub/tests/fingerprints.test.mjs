// derived.fingerprints(): each counted night as the facts its glyph draws, and the families of
// nights whose setlists read alike, pinned on synthetic setlists.
// Usage: node --test tests/fingerprints.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const INVERTED = 1, UNFINISHED = 4;   // core/marks.js
const prints = (spec) => makeDerived(fixture(spec)).fingerprints();

test('a night reads its songs, its segues within a set, and the source’s marks on each play', () => {
  const fp = prints([
    { date: '2001-03-01', songs: [['Basis for a Day', 0, 0, 0, false, UNFINISHED]] },
    { date: '2001-03-02', songs: [
      ['Crickets', 0, 1], ['Aceetobee', 0, 1, 0, true], ['Helicopters', 0, 1], ['Spacebirdmatingcall', 1, 0, 0, false, INVERTED],
      ['Basis for a Day', 1, 0, 0, false]] },
  ]);
  const f = fp.prints[1];
  assert.equal(f.songs, 5);
  assert.deepEqual(f.plays.map((p) => p.stop), [false, false, true, true, true], 'a segue into the next set is a stop, and so is the last song');
  assert.deepEqual([f.segues, f.allTimers, f.open], [2, 1, 0]);
  assert.equal(f.plays[3].open, false, 'an inverted play is not drawn as unfinished');
  assert.deepEqual([fp.prints[0].open, fp.prints[0].plays[0].open], [1, true]);
});

test('a song played twice in a night is not unfinished unless the source marks it so', () => {
  const fp = prints([{ date: '2001-03-02', songs: [['Crickets', 0, 1], ['Aceetobee', 0, 1], ['Crickets', 0, 0]] }]);
  assert.equal(fp.prints[0].open, 0);
});

test('each night carries its drummer era', () => {
  const fp = prints([{ date: '1999-12-31', songs: [['Crickets']] }, { date: '2005-11-18', songs: [['Crickets']] },
    { date: '2010-12-31', songs: [['Crickets']] }, { date: '2025-11-02', songs: [['Crickets']] }]);
  assert.deepEqual(fp.prints.map((f) => f.era), [0, 1, 2, 3]);
});

test('only counted nights are drawn; a night with no setlist draws empty and joins no family', () => {
  const fp = prints([{ date: '2001-03-01', songs: [['Crickets']] }, { date: '2001-03-02', countable: false, songs: [['Crickets']] },
    { date: '2001-03-03' }]);
  assert.deepEqual(fp.prints.map((f) => [f.show.date, f.songs]), [['2001-03-01', 1], ['2001-03-03', 0]]);
  assert.deepEqual(fp.families().flat().map((f) => f.show.date), ['2001-03-01']);
});

test('nights whose setlists read alike are one family, biggest first; a night like no other stands alone', () => {
  const set = (titles) => titles.map((t, k) => [t, 0, k % 2]);
  const A = ['Crickets', 'Aceetobee', 'Helicopters', 'Shem-Rah Boo', 'Mindless Dribble', 'Svenghali'];
  const B = ['Spaga', 'Morph Dusseldorf', 'Pygmy Twylyte', 'Little Shimmy', 'Jigsaw Earth', 'Above the Waves'];
  const C = ['Abraxas', 'Bernstein', 'Sound One', 'Highwire', 'Run Like Hell', 'Caterpillar'];
  const fp = prints([{ date: '2001-01-01', songs: set(B) }, { date: '2001-01-02', songs: set(A) }, { date: '2001-01-03', songs: set(C) },
    { date: '2001-01-04', songs: set(A) }, { date: '2001-01-05', songs: set(A.slice(0, 5).concat('Spaga')) }]);
  assert.deepEqual(fp.families().map((fam) => fam.map((f) => f.show.date)),
    [['2001-01-02', '2001-01-04', '2001-01-05'], ['2001-01-01'], ['2001-01-03']]);
});
