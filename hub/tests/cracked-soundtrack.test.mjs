// HUB.crackedSoundtrack: Bisco Cracked's six songs, the kind of fan that picks two of them, the spare, the pinned
// takes and what stands in for them, and which card brings each song in. Pinned on invented archives.
// Usage: node --test tests/cracked-soundtrack.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';

const HUB = loadHub(['biscuits-cracked-soundtrack.js', 'biscuits-cracked-facts.js']);
const { crackedFacts, crackedSoundtrack: ST } = HUB;

const pad = (n) => String(n).padStart(2, '0');
// Night n of a year, a few days apart, so no two share a date.
const on = (year, n) => `${year}-${pad(1 + Math.floor(n / 9))}-${pad(1 + (n % 9) * 3)}`;
const LA = { city: 'Los Angeles', state: 'CA', lat: 34.05, lon: -118.24 }, NY = { city: 'New York', state: 'NY', lat: 40.71, lon: -74.0 };
// The reader's nights: one plain song each, no segues, one room.
const plain = (dates, o = {}) => dates.map((date, n) => ({ date, songs: [[o.song || 'Plain', 0, 0, 300]], ...(o.at ? o.at(n) : {}) }));
// Shows the reader was not at that hold songs on tape, as [title, cal, allTimer].
const library = (date, songs, o = {}) => ({ date, tape: true, cal: o.cal || 1, venue: 'Elsewhere', songs: songs.map(([t, , all]) => [t, 0, 0, 600, !!all]) });

function facts(spec, dates) {
  const D = fixture(spec);
  const ctx = { data: { ...D, upcoming: [] }, derived: HUB.makeDerived(D) };
  const f = crackedFacts(ctx, D.shows.filter((s) => dates.includes(s.date)), { today: '2026-12-10' });
  return { f, d: ctx.derived, T: (song) => D.songs[song].title };
}
const kindOf = (spec, dates) => facts(spec, dates).f.soundtrack.kind.name;
const allen = (n) => Array.from({ length: n }, (_, k) => on(2010 + Math.floor(k / 30), k % 30));

test('the kind of fan: the first rule that fits wins', () => {
  const few = allen(3);
  assert.equal(kindOf(plain(few), few), 'First Run', 'five nights or fewer');
  const sammyFew = [0, 1, 2, 3].map((n) => on(2001, n));
  assert.equal(kindOf(plain(sammyFew), sammyFew), 'First Run', 'a first run comes before old school');
  const many = allen(75);
  assert.equal(kindOf(plain(many), many), 'Lifer', '75 nights');
  const years = Array.from({ length: 15 }, (_, k) => on(2006 + k, 0));
  assert.equal(kindOf(plain(years), years), 'Lifer', '15 different years');
  const old = [0, 1, 2, 3, 4, 5].map((n) => on(2001, n));
  assert.equal(kindOf(plain(old), old), 'Old School', 'most nights in the Sammy era');
  const tie = [...[0, 1, 2].map((n) => on(2001, n)), ...[0, 1, 2].map((n) => on(2010, n))];
  assert.equal(kindOf(plain(tie), tie), 'Hometown Regular', 'a tie with a later era is not old school');
  const six = allen(6);
  const states = ['PA', 'NY', 'NJ', 'MA', 'CO', 'CO'];
  assert.equal(kindOf(plain(six, { at: (n) => ({ venue: 'R' + n, place: { state: states[n] } }) }), six), 'Road Warrior', 'five states');
  assert.equal(kindOf(plain(six, { at: (n) => ({ venue: n % 2 ? 'East' : 'West', place: n % 2 ? NY : LA }) }), six), 'Road Warrior',
    '10,000 miles between shows');
  assert.equal(kindOf(plain(six), six), 'Hometown Regular', 'everyone else');
});

test('a segue chaser hears segues at 25% over the band\'s own rate or more', () => {
  const six = allen(6);
  const theirs = six.map((date) => ({ date, songs: [['A', 0, 1, 300], ['B', 0, 0, 300]] }));
  const rest = (n) => Array.from({ length: n }, (_, k) => ({ date: on(2015, k), songs: [['A', 0, 0, 300], ['B', 0, 0, 300]] }));
  // Theirs: one segue in two tracks. The band's: 6 of 6 + 2n tracks.
  assert.equal(kindOf([...theirs, ...rest(4)], six), 'Segue Chaser', '0.5 against 0.3');
  assert.equal(kindOf([...theirs, ...rest(1)], six), 'Hometown Regular', '0.5 against 0.43 is under 25% over');
});

// A Hometown Regular (six plain nights) and an archive holding the kind's songs on tape.
const home = allen(6);
const songs = [
  library('2007-07-19', [['Home Again']]), library('2001-12-30', [['Magellan']]),
  library('2002-12-29', [['I-Man']]), library('2002-10-05', [['Helicopters']]), library('2004-12-31', [['Crickets'], ['I Remember When']]),
];
const titled = ({ f, T }) => f.soundtrack.parts.map((p) => (p.moment ? `${T(p.moment.show.tracks[p.moment.k].song)} ${p.moment.show.date}` : null));

test('six parts: Home Again, the kind\'s first song, the reader\'s own best take, its second, I Remember When, then Magellan', () => {
  const spec = [...plain(home), library(on(2010, 20), [['Mine']], { cal: 2 }), ...songs];
  const theirs = [...home, on(2010, 20)];
  const r = facts(spec.map((s) => (s.date === on(2010, 20) ? { ...s, venue: 'A room' } : s)), theirs);
  assert.deepEqual(r.f.soundtrack.parts.map((p) => p.part), ['open', 'one', 'own', 'two', 'remember', 'close']);
  assert.deepEqual(titled(r), ['Home Again 2007-07-19', 'I-Man 2002-12-29', `Mine ${on(2010, 20)}`, 'Helicopters 2002-10-05',
    'I Remember When 2004-12-31', 'Magellan 2001-12-30']);
  assert.equal(r.f.soundtrack.parts[2].moment, r.f.tape, 'with no collision, the middle song is the film\'s tape');
  assert.equal(r.f.soundtrack.parts[1].moment.say, 'Your Hometown Regular soundtrack.');
  assert.equal(r.f.soundtrack.parts[0].moment.say, 'Every soundtrack opens on this take.');
});

test('the reader\'s own song never repeats a bookend\'s take: the next-strongest take of their night plays instead', () => {
  const night = { ...library('2001-12-30', [['Magellan', 0, true], ['Other']], { cal: 5 }), venue: 'A room' };
  const spec = [...plain(home), night, ...songs.filter((s) => s.date !== '2001-12-30')];
  const r = facts(spec, [...home, '2001-12-30']);
  assert.deepEqual(titled(r).slice(2), ['Other 2001-12-30', 'Helicopters 2002-10-05', 'I Remember When 2004-12-31', 'Magellan 2001-12-30']);
  assert.equal(`${r.T(r.f.tape.show.tracks[r.f.tape.k].song)} ${r.f.tape.show.date}`, 'Magellan 2001-12-30', 'the film keeps the reader\'s true best take');
});

test('each song plays the take it is pinned to, even over a better rated one; where that take is not on tape, the song\'s own best', () => {
  const better = library('2009-01-01', [['I-Man', 5, true], ['Helicopters', 5, true]], { cal: 5 });
  const r = facts([...plain(home), ...songs, better], home);
  assert.deepEqual(titled(r).slice(0, 2), ['Home Again 2007-07-19', 'I-Man 2002-12-29']);
  const unpinned = facts([...plain(home), ...songs.filter((s) => s.date !== '2002-12-29'), better], home);
  assert.equal(titled(unpinned)[1], 'I-Man 2009-01-01');
});

test('the spare steps in for a kind\'s song that is the reader\'s own, or that has no take on tape; the spare backs both songs up', () => {
  const own = [...plain(home), library(on(2010, 20), [['I-Man']], { cal: 3 }), ...songs];
  const theirs = [...home, on(2010, 20)];
  const r = facts(own.map((s) => (s.date === on(2010, 20) ? { ...s, venue: 'A room' } : s)), theirs);
  assert.deepEqual(titled(r).slice(1, 4), ['Helicopters 2002-10-05', `I-Man ${on(2010, 20)}`, 'Crickets 2004-12-31'], 'the rest move up, the spare comes last');
  const gone = facts([...plain(home), ...songs.filter((s) => s.date !== '2002-10-05')], home);
  assert.equal(titled(gone)[3], 'Crickets 2004-12-31', 'no Helicopters on tape: the spare');
  const full = facts([...plain(home), ...songs], home);
  const backupTitles = (p) => p.backups.map((m) => `${full.T(m.show.tracks[m.k].song)} ${m.show.date}`);
  assert.deepEqual(backupTitles(full.f.soundtrack.parts[1]), ['Crickets 2004-12-31']);
  assert.deepEqual(backupTitles(full.f.soundtrack.parts[3]), ['Crickets 2004-12-31']);
  assert.deepEqual(backupTitles(full.f.soundtrack.parts[0]), [], 'a bookend has no spare');
});

test('with none of the soundtrack on tape, the reader\'s most heard song stands in; with nothing on tape, it is silent', () => {
  const spec = [...plain(home, { song: 'Theirs' }), library('2011-05-05', [['Theirs']])];
  const r = facts(spec, home);
  assert.deepEqual(new Set(titled(r)), new Set(['Theirs 2011-05-05']));
  const none = facts(plain(home), home);
  assert.deepEqual(titled(none), [null, null, null, null, null, null]);
  for (const id of crackedFacts.CARDS) if (none.f.cards[id]) assert.equal(none.f.cards[id].moment, null, id);
});

test('the first card of a part the story holds brings its song in; the rest carry it on', () => {
  const r = facts([...plain(home), ...songs], home);
  const ids = crackedFacts.CARDS.filter((id) => r.f.cards[id]);
  assert.deepEqual(ids, ['nights', 'first', 'hours', 'songs', 'where', 'card'], 'no segues, bust-outs or versions: the own song never comes in');
  const by = Object.fromEntries(r.f.soundtrack.parts.map((p) => [p.part, p.moment]));
  assert.equal(r.f.cards.nights.moment, by.open);
  assert.equal(r.f.cards.first.moment, ST.CARRY);
  assert.equal(r.f.cards.hours.moment, by.one);
  assert.equal(r.f.cards.songs.moment, ST.CARRY);
  assert.equal(r.f.cards.where.moment, by.remember);
  assert.equal(r.f.cards.card.moment, by.close, 'no night you missed: Magellan comes in on the Photograph');
  assert.deepEqual(Object.keys(ST.PARTS), [...crackedFacts.CARDS], 'every card has a part');
});

test('backups: the standard take of the song, then its other takes on tape, best rated first, never the moment itself', () => {
  const day = (n) => on(2001, n);
  const spec = [
    { date: day(0), tape: true, cal: 1, songs: [['S', 0, 0, 300]] },
    { date: day(1), tape: true, cal: 3, songs: [['S', 0, 0, 300]] },
    { date: day(2), tape: true, cal: 2, songs: [['X', 0, 0, 300], ['S', 0, 0, 300, true]] },
    { date: day(3), cal: 5, songs: [['S', 0, 0, 300]] },
    { date: day(4), tape: true, cal: 4, songs: [['S', 0, 0, 300]] },
  ];
  const { d, f } = facts(spec, [day(0), day(1)]);
  const own = Object.freeze({ show: f.nights[0], k: 0, cue: 'jam' });
  const list = ST.backups(d, f.nights, own).map((m) => [m.show.date, m.k, m.canon, m.other, m.moved]);
  assert.deepEqual(list, [[day(2), 1, true, true, false], [day(4), 0, false, true, false], [day(1), 0, false, false, true]],
    'the all-timer first, then by rating; a night of theirs is another of theirs; no tape, no take');
  assert.deepEqual(ST.backups(d, f.nights, ST.CARRY), []);
});
