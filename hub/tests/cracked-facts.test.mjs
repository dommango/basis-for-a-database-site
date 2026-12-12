// HUB.crackedFacts(): Bisco Cracked's thirteen cards from a reader's own nights, each card's
// moment on tape, and the rule that leaves a card out when the list is too thin to fill it. Pinned on
// invented archives, never a real reader's.
// Usage: node --test tests/cracked-facts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';

const HUB = loadHub(['biscuits-cracked-facts.js']);
const { crackedFacts } = HUB;

// The archive, the facts for the nights on the given dates, and a title lookup.
function facts(spec, dates, opts = {}) {
  const D = fixture(spec);
  const ctx = { data: { ...D, upcoming: opts.upcoming || [] }, derived: HUB.makeDerived(D) };
  const f = crackedFacts(ctx, D.shows.filter((s) => dates.includes(s.date)), { today: '2026-12-10', ...opts });
  return { f, c: f.cards, D, d: ctx.derived, T: (song) => D.songs[song].title };
}
const day = (n) => new Date(Date.UTC(2001, 0, 1) + n * 864e5).toISOString().slice(0, 10);
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const present = (c) => Object.keys(c).filter((k) => c[k]);

test('the cards come in story order, thirteen of them', () => {
  assert.deepEqual([...crackedFacts.CARDS], ['nights', 'first', 'hours', 'songs', 'segues', 'bustOuts', 'versions', 'drums',
    'rarest', 'where', 'whale', 'missed', 'card']);
});

test('no nights marked: every card is left out', () => {
  const { f, c } = facts([{ date: '2001-01-01', songs: [['A']] }], []);
  assert.deepEqual(present(c), []);
  assert.equal(f.stats.shows, 0);
});

test('one night with no setlist gets only the cards that need just a night', () => {
  const { c } = facts([{ date: '2001-01-01' }, { date: '2001-01-02', songs: [['A', 0, 1, 300], ['B', 0, 0, 300]] }], ['2001-01-01']);
  assert.deepEqual(present(c), ['nights', 'first', 'where', 'card']);
  assert.equal(c.nights.nights, 1);
  assert.equal(c.first.show.date, '2001-01-01');
  assert.equal(c.first.moment, null, 'no tape anywhere, so the card is silent');
});

test('your nights: rooms, towns, states, years and the share of every counted show', () => {
  const spec = [
    { date: '2001-01-01', venue: 'R1', place: { city: 'Philadelphia', state: 'PA' }, songs: [['A']] },
    { date: '2001-01-02', venue: 'R2', place: { city: 'Philadelphia', state: 'PA' }, songs: [['A']] },
    { date: '2002-01-01', venue: 'R3', place: { city: 'New York', state: 'NY' }, songs: [['A']] },
    { date: '2002-01-02', venue: 'R3', songs: [['A']] },
  ];
  const { c } = facts(spec, ['2001-01-01', '2001-01-02', '2002-01-01']);
  assert.deepEqual([c.nights.nights, c.nights.rooms, c.nights.towns, c.nights.states, c.nights.years], [3, 3, 2, 2, 2]);
  close(c.nights.share, 3 / 4);
  assert.equal(c.nights.of, 4);
});

test('the year edition counts only that year, and its share against that year\'s shows', () => {
  const spec = [{ date: '2001-01-01', songs: [['A']] }, { date: '2002-01-01', songs: [['A']] }, { date: '2002-02-01', songs: [['A']] },
    { date: '2002-03-01', songs: [['A']] }];
  const { f, c } = facts(spec, ['2001-01-01', '2002-01-01'], { year: 2002 });
  assert.equal(f.year, 2002);
  assert.deepEqual(f.nights.map((s) => s.date), ['2002-01-01']);
  assert.equal(c.first.show.date, '2002-01-01');
  close(c.nights.share, 1 / 3);
});

test('hours: every length summed, the longest take a song and never a jam vehicle', () => {
  const spec = [{ date: '2001-01-01', songs: [['Song A', 0, 1, 600], ['Improv Jam', 0, 0, 3000], ['Song B', 1, 0, 900]] },
    { date: '2001-01-02', songs: [['Song A', 0, 0, 0]] }];
  const { c, T } = facts(spec, ['2001-01-01', '2001-01-02']);
  assert.equal(c.hours.secs, 4500);
  close(c.hours.hours, 1.25);
  assert.equal(T(c.hours.take.song), 'Song B');
  assert.equal(c.hours.take.secs, 900);
  assert.equal(c.hours.typical, 900, 'the middle length of the songs that have one');
  assert.deepEqual([c.hours.timed, c.hours.tracks], [3, 4]);
});

test('hours: the moment plays the longest take itself, even when the song came back that night', () => {
  const spec = [{ date: '2001-01-01', tape: true, songs: [['Song A', 0, 1, 300], ['Song B', 0, 1, 200], ['Song A', 0, 0, 900]] }];
  const { c } = facts(spec, ['2001-01-01']);
  assert.equal(c.hours.take.k, 2);
  assert.deepEqual([c.hours.moment.k, c.hours.moment.cue, c.hours.moment.moved], [2, 'jam', false]);
});

test('hours is left out when no night has a length', () => {
  const { c } = facts([{ date: '2001-01-01', songs: [['A'], ['B']] }], ['2001-01-01']);
  assert.equal(c.hours, null);
});

// 2001: six setlists. P plays every night. F plays on the reader's three. R on two of theirs. Drums
// is a jam vehicle on their three only.
const yearOf = (extra = {}) => Array.from({ length: 6 }, (_, j) => {
  const mine = j < 3;
  const songs = [['P'], ...(mine ? [['F'], ['Drums']] : []), ...(j < 2 ? [['R']] : []), [`Filler ${j}`]];
  return { date: day(j), songs, ...(extra[j] || {}) };
});

test('your songs needs three nights with setlists', () => {
  const two = facts(yearOf(), [day(0), day(1)]);
  assert.equal(two.c.songs, null);
  const three = facts(yearOf(), [day(0), day(1), day(2)]);
  assert.ok(three.c.songs);
  assert.equal(three.T(three.c.songs.top[0].song), 'P');
});

test('the song that follows you runs over the band\'s rate, and is heard three times or more', () => {
  const { c, T } = facts(yearOf(), [day(0), day(1), day(2)]);
  const f = c.songs.follows;
  assert.equal(T(f.song), 'F', 'R runs further over its rate but was heard only twice; Drums is a jam vehicle');
  assert.equal(f.n, 3);
  close(f.expected, 3 * (3 / 6));
});

test('no song heard three times: the songs card stays, with nothing following you', () => {
  const spec = [{ date: day(0), songs: [['A'], ['B']] }, { date: day(1), songs: [['C'], ['D']] }, { date: day(2), songs: [['E'], ['A']] }];
  const { c } = facts(spec, [day(0), day(1), day(2)]);
  assert.ok(c.songs);
  assert.equal(c.songs.follows, null);
});

test('segues: every one counted, the longest unbroken run named, a set break never joined', () => {
  const spec = [
    { date: day(0), songs: [['A', 0, 1], ['B', 0, 1], ['C', 0, 1], ['D', 0, 0], ['E', 0, 1], ['F', 1, 0]] },
    { date: day(1), songs: [['X', 0, 1], ['Y', 0, 0]] },
    { date: day(2), songs: [['A', 0, 1], ['B', 0, 0]] },
  ];
  const { c, T } = facts(spec, [day(0), day(1)]);
  assert.equal(c.segues.segues, 4, 'E > F crosses into the next set');
  assert.deepEqual([c.segues.chain.show.date, c.segues.chain.k0, c.segues.chain.len], [day(0), 0, 4]);
  assert.deepEqual(c.segues.chain.songs.map(T), ['A', 'B', 'C', 'D']);
  assert.equal(c.segues.once, 3, 'A > B was played again on a night the reader missed');
  close(c.segues.share.mine, 4 / 8);
});

test('segues is left out when the reader heard none', () => {
  const { c } = facts([{ date: day(0), songs: [['A'], ['B']] }], [day(0)]);
  assert.equal(c.segues, null);
});

// Rare plays once, sits out 100 setlists, then comes back.
const bustSpec = () => Array.from({ length: 102 }, (_, j) => ({ date: day(j), songs: [[j === 0 || j === 101 ? 'Rare' : 'Common'], ['Other']] }));

test('bust-outs: the song back after 100 setlists or more, biggest first', () => {
  const { c, T } = facts(bustSpec(), [day(101)]);
  assert.equal(c.bustOuts.count, 1);
  assert.equal(T(c.bustOuts.biggest.song), 'Rare');
  assert.equal(c.bustOuts.biggest.len, 100);
});

test('bust-outs is left out when the reader caught none', () => {
  assert.equal(facts(bustSpec(), [day(50)]).c.bustOuts, null);
});

test('inverted, dyslexic and unfinished: the source\'s own marks, and songs left open for a night the reader missed', () => {
  const M = HUB.MARKS;
  const spec = [
    { date: day(0), songs: [['Floes', 0, 0, 0, false, M.unfinished], ['Above', 0, 0, 0, false, M.inverted], ['Mirror', 0, 0, 0, false, M.dyslexic]] },
    { date: day(3), songs: [['Floes'], ['Other']], finishes: [[0, day(0), 0]] },
  ];
  const away = facts(spec, [day(0)]).c.versions;
  assert.deepEqual([away.inverted, away.dyslexic, away.leftOpen.length, away.closed], [1, 1, 1, 0]);
  assert.equal(away.leftOpen[0].days, 3);
  const both = facts(spec, [day(0), day(3)]).c.versions;
  assert.deepEqual([both.leftOpen.length, both.closed], [0, 1]);
  assert.equal(facts(spec, [day(3)]).c.versions, null, 'the finishing night alone holds no mark');
});

test('whose drums: shown for two drummers or a marked stretch, else folded into your nights', () => {
  const spec = [{ date: '2000-04-01', songs: [['A']] }, { date: '2005-08-27', songs: [['A']] }, { date: '2006-01-01', songs: [['A']] },
    { date: '2006-02-01', songs: [['A']] }];
  const two = facts(spec, ['2005-08-27', '2006-01-01']).c;
  assert.deepEqual(two.drums.eras.map((e) => [e.who, e.n]), [['Sammy', 1], ['Allen', 1]]);
  assert.equal(two.nights.drummer, null);
  const one = facts(spec, ['2006-01-01', '2006-02-01']).c;
  assert.equal(one.drums, null);
  assert.deepEqual([one.nights.drummer.who, one.nights.drummer.n], ['Allen', 2]);
  const tri = facts(spec, ['2000-04-01']).c;
  assert.deepEqual(tri.drums.stretches, [{ name: 'Triscuits', n: 1 }]);
  assert.deepEqual([tri.drums.peak.y, tri.drums.peak.n], [2000, 1]);
});

// Eight songs played over two sets, five fillers, then the same eight three nights running: the first
// of those nights' every song sat out five setlists, the next two none, and the rarity score can rate
// all three. The first night's songs had no earlier play.
const rareSpec = () => {
  const eight = Array.from({ length: 8 }, (_, j) => [`S${j}`, j < 4 ? 0 : 1]);
  return [{ date: day(0), songs: eight }, ...Array.from({ length: 5 }, (_, j) => ({ date: day(j + 1), songs: [['Filler'], ['Other', 1]] })),
    { date: day(6), songs: eight, cal: 4.5, votes: 9 }, { date: day(7), songs: eight }, { date: day(8), songs: eight }];
};

test('your rarest night: the reader\'s night the rarity score rates highest, ranked among all of them', () => {
  const { c, T } = facts(rareSpec(), [day(0), day(6), day(7), day(8)]);
  assert.equal(c.rarest.show.date, day(6));
  assert.equal(c.rarest.longest, 5);
  assert.equal(T(c.rarest.top), 'S0');
  assert.deepEqual([c.rarest.rank, c.rarest.of], [1, 3]);
  assert.deepEqual([c.rarest.best.show.date, c.rarest.best.rank, c.rarest.best.of], [day(6), 1, 1]);
});

test('your rarest night is left out when no night of theirs can be rated', () => {
  assert.equal(facts(rareSpec(), [day(0), day(1)]).c.rarest, null);
});

test('your rarest night is left out under three rated nights, so one or two nights are never ranked against them all', () => {
  assert.equal(facts(rareSpec(), [day(0), day(6)]).c.rarest, null);
  assert.equal(facts(rareSpec(), [day(0), day(6), day(7)]).c.rarest, null);
});

test('where you saw them: miles between placed venues, show to show', () => {
  const spec = [
    { date: day(0), venue: 'NYC', place: { city: 'New York', state: 'NY', lat: 40.7128, lon: -74.006 }, songs: [['A']] },
    { date: day(1), venue: 'Nowhere', songs: [['A']] },
    { date: day(2), venue: 'Philly', place: { city: 'Philadelphia', state: 'PA', lat: 39.9526, lon: -75.1652 }, songs: [['A']] },
  ];
  const { c } = facts(spec, [day(0), day(1), day(2)]);
  assert.equal(c.where.placed.length, 2);
  assert.ok(c.where.miles > 75 && c.where.miles < 85, c.where.miles);
  assert.deepEqual([c.where.states, c.where.towns], [2, 3]);
});

test('the white whale: the never-heard song with the most expected catches, and the next announced date', () => {
  const spec = [{ date: day(0), songs: [['P']] }, { date: day(1), songs: [['P'], ['Q']] }, { date: day(2), songs: [['P'], ['Q']] },
    { date: day(3), songs: [['P']] }];
  const upcoming = [{ date: '2026-12-01' }, { date: '2026-12-14', venue: 'Hall' }];
  const { c, T } = facts(spec, [day(0), day(3)], { upcoming });
  assert.equal(T(c.whale.song), 'Q');
  close(c.whale.expected, 1);
  assert.equal(c.whale.next.date, '2026-12-14');
  assert.equal(facts(spec, [day(1)]).c.whale, null, 'nothing left unheard');
});

test('a song the reader was expected to catch less than once is no white whale: the card is left out', () => {
  const spec = [{ date: day(0), songs: [['P']] }, { date: day(1), songs: [['P'], ['Q']] }, { date: day(2), songs: [['P'], ['Q']] }];
  const { f, c } = facts(spec, [day(0)]);
  close(f.stats.whale.expected, 2 / 3);
  assert.equal(c.whale, null);
});

test('the night you missed reads most like the reader\'s own nights', () => {
  const songs = (...t) => t.map((x) => [x]);
  const spec = [
    { date: day(0), songs: songs('A', 'B', 'C', 'D', 'E', 'F') },
    { date: day(1), songs: songs('A', 'B', 'C', 'D', 'E', 'G') },
    { date: day(2), songs: songs('A', 'B', 'H', 'I', 'J', 'K') },
    { date: day(3), songs: songs('L', 'M', 'N', 'O', 'P', 'Q') },
  ];
  const { c } = facts(spec, [day(0)]);
  assert.equal(c.missed.show.date, day(1));
  assert.equal(c.missed.like.date, day(0));
  assert.equal(facts(spec, [day(0), day(1)]).c.missed.show.date, day(2), 'never a night the reader was at');
  assert.equal(facts([{ date: day(0) }, ...spec.slice(1)], [day(0)]).c.missed, null, 'no setlist to compare');
});

test('the card carries the share picture\'s figures', () => {
  const { c } = facts(yearOf(), [day(0), day(1), day(2)]);
  assert.deepEqual([c.card.nights, c.card.songs, c.card.segues, c.card.bustOuts, c.card.hours], [3, 7, 0, 0, null]);
  assert.equal(c.card.moment, null, 'nothing in the archive is on tape, so the picture is silent');
});

test('each card\'s moment on tape: the right night, the right song and where to start', () => {
  const spec = [
    { date: day(0), songs: [['Opener', 0, 0, 300], ['Long', 0, 0, 1200]] },
    { date: day(1), tape: true, cal: 3, songs: [['Start', 0, 1, 300], ['Next', 0, 1, 300], ['Long', 0, 0, 400]] },
    { date: day(2), tape: true, cal: 4.5, songs: [['Best', 0, 0, 300], ['Long', 0, 0, 500]] },
    // The night they missed: a look-alike needs five songs or more to be offered as one.
    { date: day(3), tape: true, songs: [['Start', 0, 1, 300], ['Next', 0, 0, 300], ['Long', 0, 0, 300], ['Best', 0, 0, 300], ['Opener', 0, 0, 300]] },
  ];
  const { c, T } = facts(spec, [day(0), day(1), day(2)]);
  const at = (m) => [m.show.date, T(m.show.tracks[m.k].song), m.cue, m.other, m.moved];
  assert.deepEqual(at(c.nights.moment), [day(2), 'Best', 'jam', false, false], 'the opener of their best-rated night on tape');
  assert.deepEqual(at(c.first.moment), [day(1), 'Start', 'jam', false, true], 'no tape of the first night: their earliest that has one');
  assert.deepEqual(at(c.hours.moment), [day(2), 'Long', 'jam', false, true], 'the longest take, from their best-rated night with it on tape');
  assert.deepEqual(at(c.segues.moment), [day(1), 'Start', 'tail', false, false], 'the first segue of the longest run');
  assert.deepEqual(at(c.missed.moment), [day(3), 'Start', 'jam', true, false], 'a night they were not at says so');
  assert.equal(c.where.moment, crackedFacts.CARRY);
});

test('the film\'s tape: the strongest take of their best rated night on tape, an all-timer before a longer one', () => {
  const spec = [
    { date: day(0), cal: 5, songs: [['Huge', 0, 0, 1500]] },
    { date: day(1), tape: true, cal: 3, songs: [['Big', 0, 0, 1400]] },
    { date: day(2), tape: true, cal: 4.5, songs: [['Short', 0, 0, 300], ['Long', 0, 0, 900], ['Gem', 0, 0, 600, true]] },
    { date: day(3), tape: true, cal: 4.5, songs: [['Other', 0, 0, 1000]] },
  ];
  const { f, T } = facts(spec, [day(0), day(1), day(2), day(3)]);
  assert.deepEqual([f.tape.show.date, T(f.tape.show.tracks[f.tape.k].song), f.tape.cue, f.tape.other, f.tape.moved], [day(2), 'Gem', 'jam', false, false]);
  const plain = facts(spec.map((s) => ({ ...s, songs: s.songs.map(([t, a, b, secs]) => [t, a, b, secs]) })), [day(1), day(2)]);
  assert.equal(plain.T(plain.f.tape.show.tracks[plain.f.tape.k].song), 'Long', 'no all-timer: the longest take');
  assert.equal(facts(spec, [day(0)]).f.tape, null, 'no night on tape: the film is silent');
  assert.equal(facts(spec, []).f.tape, null);
});

test('a card is silent only when nothing in the archive is on tape', () => {
  const { c } = facts([{ date: day(0), songs: [['A', 0, 1, 300], ['B', 0, 0, 300]] }], [day(0)]);
  for (const id of ['nights', 'first', 'hours', 'segues', 'card']) assert.equal(c[id].moment, null, id);
});

test('a card whose own night has no tape plays the standard take of its song; the segue card the same segue elsewhere', () => {
  const spec = [
    { date: day(0), cal: 4, songs: [['A', 0, 1, 300], ['B', 0, 0, 300], ['C', 0, 0, 900]] },
    { date: day(1), tape: true, cal: 2, songs: [['A', 0, 1, 300], ['B', 0, 0, 300], ['C', 0, 0, 400]] },
    { date: day(2), tape: true, cal: 3, songs: [['C', 0, 0, 500], ['A', 0, 0, 300]] },
  ];
  const { c, f, T } = facts(spec, [day(0)]);
  const at = (m) => [m.show.date, T(m.show.tracks[m.k].song), m.cue, m.canon, m.other];
  assert.deepEqual(at(c.nights.moment), [day(2), 'A', 'jam', true, true], 'the opener of their best night, as the standard take');
  assert.deepEqual(at(c.first.moment), [day(2), 'A', 'jam', true, true]);
  assert.deepEqual(at(c.hours.moment), [day(2), 'C', 'jam', true, true], 'their longest take\'s song, as the standard take');
  assert.deepEqual(at(c.segues.moment), [day(1), 'A', 'tail', false, true], 'the same segue, A into B, where it is on tape');
  assert.equal(f.tape, null, 'none of their nights is on tape, so the film has no tape of theirs');
  assert.deepEqual(at(c.card.moment), [day(2), 'A', 'jam', true, true], 'the Photograph falls back on their most heard song');
});

test('a card named for a song plays that song\'s top-rated take, the same for every reader; a card about a take of its own keeps it', () => {
  const M = HUB.MARKS;
  const spec = [
    { date: day(0), tape: true, cal: 4, songs: [['Opener', 0, 1, 300], ['Home Again', 0, 0, 300], ['Jigsaw Earth', 0, 0, 300, false, M.inverted]] },
    { date: day(1), tape: true, cal: 2, songs: [['Home Again', 0, 0, 600, true], ['Magellan', 0, 0, 400], ['Jigsaw Earth', 0, 0, 500, true]] },
    { date: day(2), tape: true, cal: 3, songs: [['Little Shimmy in a Conga Line', 0, 0, 500], ['Magellan', 0, 0, 300]] },
  ];
  const at = (m) => [m.show.date, m.k, m.cue, m.canon, m.other];
  const one = facts(spec, [day(0)]), two = facts(spec, [day(0), day(1)]);
  assert.deepEqual(at(one.c.nights.moment), [day(1), 0, 'jam', true, true], 'Home Again\'s all-timer, at a night they were not at');
  assert.deepEqual(at(two.c.nights.moment), [day(1), 0, 'jam', true, false], 'the same take for a reader who was there');
  assert.deepEqual(at(one.c.where.moment), [day(2), 1, 'jam', true, true], 'Magellan\'s best rated take, where the card used to carry on');
  assert.deepEqual(at(one.c.segues.moment), [day(0), 0, 'tail', false, false], 'the segues card keeps the transition they heard, not Conga Line\'s take');
  assert.deepEqual(at(one.c.versions.moment), [day(0), 2, 'jam', false, false], 'the versions card keeps the inverted take they heard');
  assert.equal(one.c.first.moment.canon, false, 'no Overture on tape: the card keeps its own night');
  assert.equal(one.T(one.c.first.moment.show.tracks[one.c.first.moment.k].song), 'Opener');
  assert.equal(facts(spec.slice(0, 1), [day(0)]).c.where.moment, crackedFacts.CARRY, 'no Magellan on tape: the card carries on');
  assert.equal(crackedFacts.TUNES.where, 'Magellan', 'the song a card plays is the one its line names');
});

test('the Photograph plays the film\'s tape: the strongest take of their best rated night', () => {
  const spec = [
    { date: day(0), tape: true, cal: 2, songs: [['A', 0, 0, 300]] },
    { date: day(1), tape: true, cal: 4, songs: [['B', 0, 0, 300], ['C', 0, 0, 700]] },
  ];
  const { c, f } = facts(spec, [day(0), day(1)]);
  assert.deepEqual([c.card.moment.show.date, c.card.moment.k], [f.tape.show.date, f.tape.k]);
  assert.deepEqual([c.card.moment.show.date, c.card.moment.k], [day(1), 1]);
});

test('backups: the standard take of the song, then its other takes on tape, best rated first, never the moment itself', () => {
  const spec = [
    { date: day(0), tape: true, cal: 1, songs: [['S', 0, 0, 300]] },
    { date: day(1), tape: true, cal: 3, songs: [['S', 0, 0, 300]] },
    { date: day(2), tape: true, cal: 2, songs: [['X', 0, 0, 300], ['S', 0, 0, 300, true]] },
    { date: day(3), cal: 5, songs: [['S', 0, 0, 300]] },
    { date: day(4), tape: true, cal: 4, songs: [['S', 0, 0, 300]] },
  ];
  const { c, d, f } = facts(spec, [day(0), day(1)]);
  const own = c.first.moment;
  assert.equal(own.show.date, day(0));
  const list = crackedFacts.backups(d, f.nights, own).map((m) => [m.show.date, m.k, m.canon, m.other, m.moved]);
  assert.deepEqual(list, [[day(2), 1, true, true, false], [day(4), 0, false, true, false], [day(1), 0, false, false, true]],
    'the all-timer first, then by rating; a night of theirs is another of theirs; no tape, no take');
  assert.deepEqual(crackedFacts.backups(d, f.nights, crackedFacts.CARRY), []);
});

test('a song wrapped round twice in one chain is one sandwich; a sandwich inside one is its own', () => {
  const spec = [
    { date: day(0), songs: [['A', 0, 1], ['B', 0, 1], ['A', 0, 1], ['C', 0, 1], ['A', 0, 0]] },
    { date: day(1), songs: [['X', 0, 1], ['A', 0, 1], ['B', 0, 1], ['A', 0, 1], ['X', 0, 0]] },
  ];
  const { f, d } = facts(spec, [day(0), day(1)]);
  assert.equal(d.records.biggestSandwiches().length, 4, 'the Record book lists every return');
  assert.equal(f.stats.rarities.sandwiches, 3);
  assert.equal(f.stats.rarities.sandwichNights, 2);
});

test('the band-wide figures are worked out per archive, never carried over from another', () => {
  const one = facts([{ date: day(0), songs: [['A', 0, 1], ['B', 0, 0]] }], [day(0)]).f.stats.vsBand.segueShare.band;
  const two = facts([{ date: day(0), songs: [['A', 0, 0], ['B', 0, 0]] }], [day(0)]).f.stats.vsBand.segueShare.band;
  assert.deepEqual([one, two], [0.5, 0]);
});

test('The songs card plays the standard take of its song, the same for every reader: an all-timer first, then the best rated night', () => {
  const spec = [
    { date: day(0), songs: [['Song', 0, 0, 300], ['A', 0, 0, 300]] },
    { date: day(1), tape: true, cal: 3, songs: [['Song', 0, 0, 300], ['B', 0, 0, 300]] },
    { date: day(2), tape: true, cal: 4.5, songs: [['Song', 0, 0, 300], ['C', 0, 0, 300]] },
    { date: day(3), tape: true, cal: 1, songs: [['D', 0, 0, 300], ['Song', 0, 0, 600, true]] },
    { date: day(4), songs: [['Song', 0, 0, 300], ['E', 0, 0, 300]] },
  ];
  const at = (m) => [m.show.date, m.k, m.canon, m.other];
  const one = facts(spec, [day(0), day(1), day(2)]), two = facts(spec, [day(1), day(3), day(4)]);
  assert.equal(one.T(one.c.songs.moment.show.tracks[one.c.songs.moment.k].song), 'Song');
  assert.deepEqual(at(one.c.songs.moment), [day(3), 1, true, true], 'the all-timer, at a night they were not at');
  assert.deepEqual(at(two.c.songs.moment), [day(3), 1, true, false], 'the same take for another reader, who was there');
  const plain = spec.map((s) => ({ ...s, songs: s.songs.map(([t, a, b, c]) => [t, a, b, c]) }));
  assert.deepEqual(at(facts(plain, [day(0), day(1), day(4)]).c.songs.moment), [day(2), 0, true, true], 'no all-timer: the best rated night with it on tape');
  for (const id of ['nights', 'first', 'hours', 'segues']) if (one.c[id] && one.c[id].moment) assert.equal(one.c[id].moment.canon, false, id);
});
