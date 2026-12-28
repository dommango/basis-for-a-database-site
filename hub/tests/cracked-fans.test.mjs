// Bisco Cracked's facts for the five invented sample fans (tests/sample-fans.json) on the real
// archive: the figures the plan quotes, each thin case, and each fan's soundtrack. Pins only
// what a newer show cannot move (the fans' own nights, and the archive before them); a figure read
// against the whole archive, such as a rank, is held to its shape instead.
// Needs a built dist/data.json from the real archive. Usage: node --test tests/cracked-fans.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHub } from './derived-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const HUB = loadHub(['biscuits-cracked-soundtrack.js', 'biscuits-cracked-facts.js']);
new Function('HUB', readFileSync(join(here, '..', 'src', 'core', 'data.js'), 'utf8'))(HUB); // eslint-disable-line no-new-func

async function decoded() {
  const body = readFileSync(join(here, '..', 'dist', 'data.json'), 'utf8');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(body);
  try { return await HUB.data.load('data.json'); } finally { globalThis.fetch = realFetch; }
}

const D = await decoded();
const ctx = { data: D, derived: HUB.makeDerived(D) };
const T = (song) => D.songs[song].title;
const FANS = new Map(JSON.parse(readFileSync(join(here, 'sample-fans.json'), 'utf8')).fans.map((f) => [f.id, f]));
const nightsOf = (id) => FANS.get(id).nights.map((k) => D.shows[ctx.derived.showByKey().get(k)]);
const factsOf = (id, opts = {}) => HUB.crackedFacts(ctx, nightsOf(id), { today: '2026-12-10', ...opts });
const shown = (f) => HUB.crackedFacts.CARDS.filter((id) => f.cards[id]);
const close = (a, b, eps) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('every sample fan\'s night is a counted show in the archive', () => {
  for (const [id, fan] of FANS) {
    const nights = nightsOf(id);
    assert.equal(nights.filter((s) => s && s.countable).length, fan.nights.length, id);
  }
});

test('fan A, the regular: the figures the plan quotes', () => {
  const { stats, cards: c } = factsOf('a');
  assert.deepEqual([c.nights.nights, c.nights.rooms, c.nights.towns, c.nights.states, c.nights.years], [67, 36, 20, 3, 13]);
  assert.equal(c.first.show.date, '2007-02-15');
  close(c.hours.hours, 170.6, 0.05);
  assert.deepEqual([T(c.hours.take.song), c.hours.take.show.date, c.hours.take.secs], ['Basis for a Day', '2013-09-27', 2857]);
  assert.deepEqual(c.songs.top.slice(0, 3).map((x) => [T(x.song), x.n]), [['Above the Waves', 17], ['Cyclone', 15], ['Story of the World', 13]]);
  assert.deepEqual([T(c.songs.follows.song), c.songs.follows.n], ['Sweating Bullets', 7]);
  close(c.songs.follows.expected, 2.5, 0.05);
  assert.equal(c.segues.segues, 505);
  close(c.segues.share.mine, 0.59, 0.005);
  assert.deepEqual([c.segues.chain.show.date, c.segues.chain.len], ['2007-05-21', 8]);
  assert.deepEqual(c.segues.chain.songs.map(T), ['Jam', 'Svenghali', 'Jigsaw Earth', 'Orch Theme', 'Jigsaw Earth', 'Magellan', 'Lunar Pursuit', 'Magellan']);
  assert.deepEqual([c.bustOuts.count, T(c.bustOuts.biggest.song), c.bustOuts.biggest.len, c.bustOuts.biggest.show.date],
    [24, 'The Unspoken Rhyme', 851, '2016-01-01']);
  assert.deepEqual([c.versions.inverted, c.versions.dyslexic], [58, 18]);
  assert.ok(c.versions.leftOpen.some((r) => T(r.song) === 'Floes' && r.from.date === '2016-01-01' && r.days === 34));
  assert.deepEqual(c.drums.eras.map((e) => [e.who, e.n]), [['Allen', 67]]);
  assert.deepEqual(c.drums.stretches, [{ name: 'Mega-Biscuits', n: 2 }]);
  assert.deepEqual([c.drums.peak.y, c.drums.peak.n], [2007, 9]);
  assert.equal(c.rarest.show.date, '2016-01-01');
  assert.equal(c.rarest.best.show.date, '2017-04-29');
  assert.deepEqual([c.rarest.allTimers, c.rarest.allTimerNights], [85, 40]);
  close(c.where.miles, 8478, 1);
  assert.equal(T(c.whale.song), 'Bazaar Escape');
  close(c.whale.expected, 3.2, 0.05);
  const mine = new Set(FANS.get('a').nights);
  const key = (s) => D.showKey[s.i];
  assert.ok(c.missed.show.countable && !mine.has(key(c.missed.show)), 'a counted night fan A was not at');
  assert.ok(mine.has(key(c.missed.like)), 'and it reads like one of their own');
  assert.equal(stats.rarities.sandwiches, 93, 'the Record book\'s 96 rows, with a song wrapped round twice in one chain counted once');
  assert.equal(stats.rarities.sandwichNights, 52);
});

test('fan B, the old-school fan: a full story under Sammy, with the Triscuits', () => {
  const { cards: c } = factsOf('b');
  assert.equal(shown({ cards: c }).length, 13);
  assert.deepEqual([c.nights.nights, c.first.show.date], [51, '1998-01-09']);
  assert.deepEqual(c.drums.eras.map((e) => [e.who, e.n]), [['Sammy', 51]]);
  assert.deepEqual(c.drums.stretches, [{ name: 'Triscuits', n: 2 }]);
  assert.deepEqual([c.segues.segues, c.segues.chain.show.date, c.segues.chain.len], [231, '2001-04-13', 7]);
  assert.deepEqual([c.bustOuts.count, T(c.bustOuts.biggest.song)], [5, 'The Chicken']);
});

test('fan C, four nights: a short story, with the cards a thin list cannot fill left out', () => {
  const f = factsOf('c');
  assert.deepEqual(shown(f), ['nights', 'first', 'hours', 'songs', 'segues', 'versions', 'rarest', 'where', 'missed', 'card']);
  assert.ok(f.stats.whale.expected < 1, 'their likeliest unheard song was not expected even once, so no white whale');
  assert.equal(f.cards.songs.follows, null, 'no song heard three times');
  assert.equal(f.cards.nights.drummer.who, 'Allen', 'one drummer folds into your nights');
});

test('fan D, one year: 2026 under Marlon', () => {
  const { cards: c } = factsOf('d');
  assert.equal(c.nights.nights, 14);
  close(c.hours.hours, 35.2, 0.05);
  assert.equal(c.songs.songs, 96);
  assert.deepEqual([T(c.songs.top[0].song), c.songs.top[0].n], ['Sabre Dance', 4]);
  assert.ok(c.songs.follows && c.songs.follows.n >= HUB.crackedFacts.FOLLOW_MIN);
  assert.equal(c.drums, null);
  assert.equal(c.nights.drummer.who, 'Marlon');
});

test('fan E, the lifer: nights under all four line-ups, so the drums card has four heads', () => {
  const { cards: c } = factsOf('e');
  assert.equal(c.nights.nights, 118);
  assert.deepEqual(c.drums.eras.map((e) => [e.who, e.n]), [['Sammy', 51], ['Allen', 67]]);
  assert.deepEqual(c.drums.stretches, [{ name: 'Triscuits', n: 2 }, { name: 'Mega-Biscuits', n: 2 }]);
});

test('one night alone is never ranked against every night, nor given a whale it was not expected to catch', () => {
  const f = HUB.crackedFacts(ctx, [D.shows[ctx.derived.showByKey().get('2025-06-06')]], { today: '2026-12-10' });
  assert.equal(f.cards.rarest, null);
  assert.equal(f.cards.whale, null);
  assert.ok(f.cards.nights && f.cards.card);
});

test('the year edition is the same cards on one year\'s nights', () => {
  const f = factsOf('a', { year: 2007 });
  assert.equal(f.cards.nights.nights, 9);
  assert.ok(f.nights.every((s) => s.year === 2007));
  assert.equal(f.cards.nights.of, ctx.derived.countable().filter((s) => s.year === 2007).length);
});

test('a ranked card is ranked among every night the archive scores', () => {
  for (const id of FANS.keys()) {
    const r = factsOf(id).cards.rarest;
    assert.ok(r.rank >= 1 && r.rank <= r.of, id);
    assert.ok(!r.best || (r.best.rank >= 1 && r.best.rank <= r.best.of), id);
  }
});

// The fan's best rated night with a song on tape, a tie going to the earlier night: worked out here from the
// archive's ratings, which move with every vote, so no test names the night or the song it gives.
const songOnTape = (s, t) => !!(s.source && t.tapeSecs && ctx.derived.isSong(t.song));
const bestTapedNight = (id) => nightsOf(id).filter((s) => s.tracks.some((t) => songOnTape(s, t)))
  .reduce((best, s) => ((s.cal || 0) > (best.cal || 0) || ((s.cal || 0) === (best.cal || 0) && s.i < best.i) ? s : best));

test('each fan\'s soundtrack: Home Again, the kind of fan\'s two songs around a song from their own best rated taped night, I Remember When, then Magellan', () => {
  const T2 = (m) => `${T(m.show.tracks[m.k].song)} ${m.show.date}`;
  // Each kind's two songs, then the spare that steps in when one of them is the fan's own song.
  const HOMETOWN = ['Hometown Regular', ['I-Man 2002-12-29', 'Helicopters 2002-10-05', 'Crickets 2004-12-31']];
  const want = {
    a: HOMETOWN,
    b: ['Old School', ['Mindless Dribble 2001-09-01', 'Shem-Rah Boo 2002-10-05', 'Vassillios 1999-12-30']],
    c: ['First Run', ['Story of the World 2001-09-01', 'Hot Air Balloon 2002-10-05', 'Save the Robots 2002-10-05']],
    d: HOMETOWN,
    e: ['Lifer', ['Basis for a Day 1999-04-09', 'Above the Waves 2001-09-01', 'Morph Dusseldorf 2005-05-27']],
  };
  for (const [id, [kind, songs]] of Object.entries(want)) {
    const { soundtrack: st, tape } = factsOf(id), own = st.parts[2].moment, best = bestTapedNight(id);
    assert.equal(st.kind.name, kind, id);
    assert.equal(own.show.date, best.date, `${id}: the middle song is from their best rated taped night`);
    assert.equal(own.show.i, best.i, `${id}: and from that very show`);
    assert.ok(songOnTape(own.show, own.show.tracks[own.k]), `${id}: the middle song is on tape`);
    const ownTitle = T(own.show.tracks[own.k].song);
    const [one, two] = songs.filter((x) => x.replace(/ \S+$/, '') !== ownTitle);
    assert.deepEqual(st.parts.map((p) => T2(p.moment)), ['Home Again 2007-07-19', one, T2(own), two, 'I Remember When 2004-12-31', 'Magellan 2001-12-30'], id);
    assert.equal(own, tape, `${id}: the middle song is the film's tape`);
  }
});

test('every soundtrack song is on tape, cued inside the music, and comes in on the first card of its part', () => {
  for (const id of FANS.keys()) {
    const f = factsOf(id), marked = new Set(f.nights.map((s) => s.i)), byPart = new Map(f.soundtrack.parts.map((p) => [p.part, p.moment]));
    const seen = new Set();
    for (const card of shown(f)) {
      const m = f.cards[card].moment, part = HUB.crackedSoundtrack.PARTS[card];
      if (seen.has(part)) { assert.equal(m, HUB.crackedSoundtrack.CARRY, `${id} ${card} carries`); continue; }
      seen.add(part);
      assert.equal(m, byPart.get(part), `${id} ${card} brings in the ${part} song`);
      assert.ok(m.show.source && m.show.tracks[m.k].tapeSecs, `${id} ${card}: not on tape`);
      assert.equal(m.other, !marked.has(m.show.i), `${id} ${card}: other is ${m.other}`);
      assert.equal(m.cue, 'jam', `${id} ${card}: cue ${m.cue}`);
    }
    assert.ok(seen.has('open') && seen.has('close'), `${id}: every story opens on Home Again and closes on Magellan`);
  }
});
