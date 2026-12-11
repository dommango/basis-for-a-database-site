// derived.whiteWhale(): among the songs the reader never heard, the one with the most expected
// catches over the shows they marked — that song's plays in a year divided by that year's
// setlists, summed per show. Pinned on a synthetic attendance fixture, never a real reader's.
// Usage: node --test tests/white-whale.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();

// 2001: three setlists, A/B/C. Q plays twice (B, C): 2/3 expected per show attended. P plays all
// three, so attending A hears it. Drumz is a jam vehicle at the same rate as Q, to prove it is
// left out even when its rate would otherwise win.
const showA = { date: '2001-01-01', venue: 'A', songs: [['P', 0, 0, 0]] };
const showB = { date: '2001-02-01', venue: 'B', songs: [['P', 0, 0, 0], ['Q', 0, 0, 0], ['Drumz', 0, 0, 0]] };
const showC = { date: '2001-03-01', venue: 'C', songs: [['P', 0, 0, 0], ['Q', 0, 0, 0], ['Drumz', 0, 0, 0]] };
// 2002: two setlists, D/E. R plays in D only, so attending D hears it. S plays in E only.
const showD = { date: '2002-01-01', venue: 'D', songs: [['R', 0, 0, 0]] };
const showE = { date: '2002-02-01', venue: 'E', songs: [['S', 0, 0, 0]] };

const SHOWS = [showA, showB, showC, showD, showE];

const attended = (D, ...dates) => dates.map((date) => D.shows.find((s) => s.date === date));

test('the whale is the never-heard song with the most expected catches, not the rarest or the most played', () => {
  const D = fixture(SHOWS);
  const d = makeDerived(D);
  const whale = d.whiteWhale(attended(D, '2001-01-01', '2002-01-01'));
  assert.ok(whale, 'no whale found');
  assert.equal(D.songs[whale.song].title, 'Q');
  assert.ok(Math.abs(whale.expected - 2 / 3) < 1e-9, whale.expected);
});

test('a song the reader heard at any marked show is never the whale, however often it plays', () => {
  const D = fixture(SHOWS);
  const d = makeDerived(D);
  const whale = d.whiteWhale(attended(D, '2001-01-01'));
  assert.notEqual(D.songs[whale.song].title, 'P', 'P was heard at the attended show');
});

test('a jam vehicle is excluded even when its rate would otherwise win', () => {
  const D = fixture(SHOWS);
  const d = makeDerived(D);
  const whale = d.whiteWhale(attended(D, '2001-01-01', '2002-01-01'));
  assert.notEqual(D.songs[whale.song].title, 'Drumz');
});

test('expected catches sum across every marked show the song could have played, year by year', () => {
  // U plays at the same rate as Q in 2001 (B, C) and also once more in 2002 (E), so attending one
  // show in each year adds the two years' rates together and should out-rank Q, which has only
  // the one year's rate behind it.
  const withU = SHOWS.map((s) => (s === showB || s === showC || s === showE)
    ? { ...s, songs: [...s.songs, ['U', 0, 0, 0]] } : s);
  const D = fixture(withU);
  const d = makeDerived(D);
  const whale = d.whiteWhale(attended(D, '2001-01-01', '2002-01-01'));
  assert.equal(D.songs[whale.song].title, 'U');
  assert.ok(Math.abs(whale.expected - (2 / 3 + 1 / 2)) < 1e-9, whale.expected);
});

test('with no marked shows, there is no whale', () => {
  const D = fixture(SHOWS);
  const d = makeDerived(D);
  assert.equal(d.whiteWhale([]), null);
});

test('the selector only ranks songs that were actually played somewhere', () => {
  const D = fixture(SHOWS);
  const d = makeDerived(D);
  const whale = d.whiteWhale(attended(D, '2001-01-01'));
  assert.ok(D.songs[whale.song], 'whale.song must index a real song');
});

test('a marked show with no setlist adds nothing to any song\'s odds', () => {
  // F is a 2002 night with no setlist in the archive: it can't say whether R or S was heard there,
  // so marking it alone leaves no whale rather than naming a 2002 song as one never heard.
  const showF = { date: '2002-03-01', venue: 'F', songs: [] };
  const D = fixture([...SHOWS, showF]);
  const d = makeDerived(D);
  assert.equal(d.whiteWhale(attended(D, '2002-03-01')), null);
  const whale = d.whiteWhale(attended(D, '2001-01-01', '2002-03-01'));
  assert.equal(D.songs[whale.song].title, 'Q');
  assert.ok(Math.abs(whale.expected - 2 / 3) < 1e-9, whale.expected);
});

test('a year\'s rate divides by its countable setlists, the same pool the plays are counted from', () => {
  // G is an extra, non-countable 2001 setlist. Q's plays are counted over countable shows only, so
  // G must not join the divisor: Q stays at 2 of 3, not 2 of 4.
  const showG = { date: '2001-04-01', venue: 'G', countable: false, songs: [['P', 0, 0, 0]] };
  const D = fixture([...SHOWS, showG]);
  const d = makeDerived(D);
  const whale = d.whiteWhale(attended(D, '2001-01-01'));
  assert.equal(D.songs[whale.song].title, 'Q');
  assert.ok(Math.abs(whale.expected - 2 / 3) < 1e-9, whale.expected);
});
