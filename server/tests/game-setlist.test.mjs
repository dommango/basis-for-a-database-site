import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSetlist, SETLIST_MAX } from '../game/setlist.js';

const SONGS = new Set(['Basis for a Day', 'Helicopters', 'Spacebirdmatingcall', 'Shelby Rose', 'Crickets', 'I-Man', 'Mulberry\'s Dream',
  'Story of the World', 'Above the Waves']);

test('sets, an encore and segues read the way discobiscuits.net shows them', () => {
  const r = parseSetlist('Set 1: Helicopters > Shelby Rose, Crickets -> I-Man\nSet 2: Basis for a Day → Spacebirdmatingcall > Basis for a Day\nEncore: Story of the World', SONGS);
  assert.deepEqual(r, { ok: true, sets: [['Helicopters', 'Shelby Rose', 'Crickets', 'I-Man'], ['Basis for a Day', 'Spacebirdmatingcall', 'Basis for a Day']],
    encore: ['Story of the World'], segues: 4, unknown: [] });
});

test('labels in numerals or words, a line carrying on its set, footnote marks, case and curly apostrophes', () => {
  const r = parseSetlist('SET I: helicopters* , shelby rose[1]\n  I-Man^, crickets\n\nSet Two - basis for a day\nE: mulberry’s dream (2)', SONGS);
  assert.deepEqual([r.sets, r.encore, r.segues, r.unknown], [[['Helicopters', 'Shelby Rose', 'I-Man', 'Crickets'], ['Basis for a Day']], ['Mulberry\'s Dream'], 0, []]);
});

test('a title the archive does not know is kept as first typed and named back once; without a song list nothing is checked', () => {
  const r = parseSetlist('Set 1: Helicopters > The New One, Crickets\nEncore: the new one', SONGS);
  assert.deepEqual([r.sets, r.encore, r.segues, r.unknown], [[['Helicopters', 'The New One', 'Crickets']], ['The New One'], 1, ['The New One']]);
  assert.deepEqual(parseSetlist('Set 1: Anything At All').unknown, []);
});

test('a segue at the end of a set counts once, whatever opens the next', () => {
  assert.equal(parseSetlist('Set 1: Helicopters >\nSet 2: > Crickets', SONGS).segues, 1);
});

test('nothing pasted, a first line with no label, a set with no songs or a paste too long is refused', () => {
  assert.equal(parseSetlist('  ', SONGS).ok, false);
  assert.match(parseSetlist('Helicopters, Crickets', SONGS).error, /line 1: start each set with its label/);
  assert.match(parseSetlist('Encore: Crickets', SONGS).error, /no songs in a set/);
  assert.match(parseSetlist(`Set 1: ${'x'.repeat(SETLIST_MAX)}`, SONGS).error, /over 4000 characters/);
});
