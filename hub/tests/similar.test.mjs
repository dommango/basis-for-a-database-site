// derived.closest(): Shows like this one, TF-IDF over songs and segue pairs (core/similar.js).
// Pinned on synthetic setlists so the ranking rules hold whatever the real archive does.
// Usage: node --test tests/similar.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
// A song on every background night, so it is common and weighs little.
const COMMON = 'Basis for a Day';
const background = [1, 2, 3, 4, 5, 6].map((n) => ({
  date: `2001-0${n}-01`, venue: `Room ${n}`, songs: [[COMMON], [`Only ${n}`], [`Lone ${n}`]],
}));
const closest = (spec, date, n = 5) => {
  const D = fixture(spec);
  return makeDerived(D).closest(D.shows.find((s) => s.date === date), n);
};
const dates = (rows) => rows.map((r) => r.show.date);
// Songs no other night plays, to lift a setlist past the five a night needs to be offered.
const pad = (tag, n) => Array.from({ length: n }, (_, k) => [`${tag} ${k}`]);

test('a night with the identical setlist ranks first, at full score', () => {
  const songs = [['Aceetobee', 0, 1], ['Mindless Dribble', 0, 0], [COMMON], ['Helicopters'], ['Home Again']];
  const rows = closest([...background,
    { date: '2002-01-01', songs },
    { date: '2002-01-02', songs: [['Aceetobee'], ['Other'], ...pad('Two', 3)] },
    { date: '2002-01-03', songs }], '2002-01-01');
  assert.equal(rows[0].show.date, '2002-01-03');
  assert.ok(Math.abs(rows[0].score - 1) < 1e-9, 'score ' + rows[0].score);
  assert.equal(rows[0].songs, 5);
  assert.equal(rows[0].segues, 1);
  assert.ok(rows[1].score < 1);
});

test('a shared rare segue outweighs a shared common song', () => {
  const rows = closest([...background,
    { date: '2002-01-01', songs: [['Svenghali', 0, 1], ['Spacebirdmatingcall'], [COMMON]] },
    // Shares the two songs and the segue between them.
    { date: '2002-01-02', songs: [['Svenghali', 0, 1], ['Spacebirdmatingcall'], ...pad('Two', 3)] },
    // Shares the same two songs, unsegued, plus the common song.
    { date: '2002-01-03', songs: [['Svenghali'], ['Spacebirdmatingcall'], [COMMON], ...pad('Three', 2)] },
    // Keeps the two songs from being rare on their own.
    { date: '2002-01-04', songs: [['Svenghali'], ['Spacebirdmatingcall']] }], '2002-01-01');
  assert.deepEqual(dates(rows).slice(0, 2), ['2002-01-02', '2002-01-03']);
  assert.equal(rows[0].segues, 1);
  assert.equal(rows[1].segues, 0);
});

test('a segue only counts inside one set', () => {
  const rows = closest([...background,
    { date: '2002-01-01', songs: [['Shem-Rah Boo', 0, 1], ['Morph Dusseldorf', 1]] },
    { date: '2002-01-02', songs: [['Shem-Rah Boo', 0, 1], ['Morph Dusseldorf', 1], ...pad('Two', 3)] }], '2002-01-01');
  assert.equal(rows[0].show.date, '2002-01-02');
  assert.equal(rows[0].segues, 0);
});

test('uncounted and empty shows are never offered, and an empty show matches nothing', () => {
  const songs = [['Crickets', 0, 1], ['Hope'], [COMMON], ['Jigsaw Earth'], ['Kitchen Mitts']];
  const spec = [...background,
    { date: '2002-01-01', songs },
    { date: '2002-01-02', songs, countable: false },
    { date: '2002-01-03', songs: [] },
    { date: '2002-01-04', songs: [['Crickets'], ...pad('Four', 4)] }];
  const rows = closest(spec, '2002-01-01', 50);
  assert.ok(!dates(rows).includes('2002-01-02'), 'offered an uncounted show');
  assert.ok(!dates(rows).includes('2002-01-03'), 'offered an empty show');
  assert.equal(rows[0].show.date, '2002-01-04');
  assert.deepEqual(closest(spec, '2002-01-03'), []);
  // An uncounted show can still ask, and finds its counted twin.
  assert.equal(closest(spec, '2002-01-02')[0].show.date, '2002-01-01');
});

test('a thin setlist is never offered, even when it holds a rare song, but can still ask', () => {
  const spec = [...background,
    { date: '2002-01-01', songs: [['Bazaar Escape'], ['Hot Air Balloon'], ['Tricycle'], [COMMON], ...pad('One', 1)] },
    // A one-song fragment holding the night's rarest song.
    { date: '2002-01-02', songs: [['Bazaar Escape']] },
    { date: '2002-01-03', songs: [['Hot Air Balloon'], ['Tricycle'], [COMMON], ...pad('Three', 2)] },
    { date: '2002-01-04', songs: [['Hot Air Balloon'], ['Tricycle'], ...pad('Four', 3)] }];
  const rows = closest(spec, '2002-01-01', 50);
  assert.ok(!dates(rows).includes('2002-01-02'), 'offered a one-song fragment');
  assert.ok(!dates(rows).some((d) => d.startsWith('2001-')), 'offered a three-song night');
  assert.equal(rows[0].show.date, '2002-01-03');
  assert.equal(closest(spec, '2002-01-02')[0].show.date, '2002-01-01');
});
