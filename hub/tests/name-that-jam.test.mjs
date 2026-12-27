// Name That Jam's rules (modules/name-that-jam-game.js): which take a day picks, where its clip starts, the hints a
// wrong name earns, the lengths, the points, the share text and the saved games; its home tile (modules/name-that-jam-tile.js); its song finder
// (modules/name-that-jam-names.js); and the steps it tells the server (modules/name-that-jam-steps.js). Pinned on synthetic setlists so they hold whatever the archive does.
// Usage: node --test tests/name-that-jam.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHub, fixture } from './derived-harness.mjs';

// core/util.js hangs its helpers off window.HUB and touches the document only when one is called.
const win = {};
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('window', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'util.js'), 'utf8'))(win);
const HUB = loadHub(['name-that-jam-list.js', 'name-that-jam-game.js', 'name-that-jam-names.js', 'name-that-jam-nights.js', 'name-that-jam-level.js', 'name-that-jam-week.js', 'name-that-jam-tile.js', 'past-jams-calendar.js']);
HUB.hash01 = win.HUB.hash01;
HUB.fmt = win.HUB.fmt;
const G = HUB.jamGame;
const MARLON = '2025-10-31';

// An archive whose shows all have tapes; a track is [title, secs, allTimer]. plays sets each song's timesPlayed
// (200 unless given, enough for every set of rules).
function archive(spec, plays = {}) {
  const D = fixture(spec.map((s) => ({ ...s, tape: s.tape !== false, songs: s.songs.map(([title, secs = 600, at = true]) => [title, 0, 0, secs, at]) })));
  const songs = D.songs.map((s) => ({ ...s, timesPlayed: plays[s.title] ?? 200 }));
  const shows = D.shows.map((s) => ({ ...s, tracks: s.tracks.map((t) => ({ ...t, tapeSecs: s.source ? t.secs : 0 })) }));
  return { shows, songs, key: (s) => D.showKey[s.i] };
}
const pools = (A) => G.pools(A.shows, A.songs, A.key, MARLON);
// The takes under the rules the game opened on, and under the easier ones, the last before the list.
const EASIER = G.RULES.length - 2;
const first = (A) => pools(A)[0], easier = (A) => pools(A)[EASIER];
const EASY = G.EASIER_FROM, LIST = G.LIST_FROM;
const many = (n, from = 2000) => Array.from({ length: n }, (_, i) => ({ date: `${from + (i % 20)}-0${1 + (i % 9)}-1${i % 10}`, songs: [[`Song ${i % 30}`], [`Tune ${i % 17}`]] }));

test('the home tile: new to a stranger, up until the day is over, then its score and the time left', () => {
  const at = (...t) => new Date(2026, 11, ...t), rec = (days) => G.readRecord(JSON.stringify({ days }));
  const won = (secs, more = {}) => ({ h: secs, g: [[secs, 'Tune']], r: 'won', ...more }), lost = { h: 16, g: [[16, 'Tune']], r: 'lost' };
  const says = (days, now) => HUB.jamTile.words(rec(days), now);
  const night = { night: '2003-04-03', right: true };
  assert.equal(says({}, at(26, 9)).badge, 'New game each day');
  assert.equal(says({ 14: won(1), 13: won(2) }, at(26, 9)).badge, 'Today’s is up · streak 2');
  assert.equal(says({ 14: lost }, at(26, 9)).badge, 'Today’s is up');
  assert.equal(says({ 12: won(1) }, at(26, 9)).badge, 'Today’s is up');
  assert.equal(says({ 15: won(1) }, at(26, 9)).badge, 'Today’s is up · streak 1', 'its night is still to play');
  assert.deepEqual({ ...says({ 15: won(8, night) }, at(26, 18, 48)) }, { badge: 'Done · 7 of 10', does: 'Next jam in 5h 12min' });
  assert.deepEqual({ ...says({ 11: won(2) }, at(22, 23, 59, 30)) }, { badge: 'Done · 4 of 5', does: 'Next jam in 1min' });
  assert.equal(says({ 11: lost }, at(22, 23)).does, 'Next jam in 1h 0min');
});

test('the puzzle number is the reader’s own calendar day, #1 on 12 December 2026', () => {
  assert.equal(G.dayNumber(new Date(2026, 11, 12, 0, 1)), 1);
  assert.equal(G.dayNumber(new Date(2026, 11, 12, 23, 59)), 1);
  assert.equal(G.dayNumber(new Date(2026, 11, 16, 9)), 5);
});

test('a week runs Monday to Sunday, #1 being a Saturday, and moves on whole at each Monday', () => {
  const week = (day) => { const { from, to } = G.weekOf(day); return [from, to].join(); };
  assert.deepEqual([1, 2, 3, 9, 10].map(week), ['-4,2', '-4,2', '3,9', '3,9', '10,16']);
  for (let day = 1; day < 800; day++) {
    const { from, to } = G.weekOf(day);
    assert.ok(from <= day && day <= to && to - from === 6 && new Date(G.dateOf(from)).getUTCDay() === 1, `#${day}`);
  }
});

test('the days open anywhere on Earth run from the last place still in one to the first place in the next', () => {
  const at = (h, m = 0) => ({ ...G.openDays(Date.UTC(2026, 11, 16, h, m)) });
  assert.deepEqual(at(9), { from: 4, to: 5 });
  assert.deepEqual(at(10), { from: 4, to: 6 });
  assert.deepEqual(at(11, 59), { from: 4, to: 6 });
  assert.deepEqual(at(12), { from: 5, to: 6 });
});

test('a day is closed everywhere from noon UTC the day after, 7:00 am Eastern, and not a moment sooner', () => {
  const noon = Date.UTC(2026, 11, 16, 12);   // #4 is 15 December
  assert.equal(G.closesAt(4), noon);
  assert.equal(G.closedEverywhere(4, noon - 1), false);
  assert.equal(G.closedEverywhere(4, noon), true);
  assert.equal(G.closedEverywhere(5, noon), false);
  for (let day = 1; day < 400; day += 37) {
    assert.equal(G.closedEverywhere(day, G.closesAt(day)), true);
    assert.equal(G.closedEverywhere(day, G.closesAt(day) - 1), false);
  }
});

test('every clip is brought to one level, short of clipping its peaks or turning near-silence into hiss', () => {
  const { gainFor, LEVEL, PLAIN, PEAK, MOST } = HUB.jamLevel;
  const wave = (amp, n = 4000) => Float32Array.from({ length: n }, (_, i) => (i % 40 < 20 ? amp : -amp));
  for (const amp of [0.03, 0.1, 0.5]) assert.ok(Math.abs(gainFor([wave(amp)]) * amp - LEVEL) < 1e-6);
  assert.ok(Math.abs(gainFor([wave(0.1), wave(0.1)]) - LEVEL / 0.1) < 1e-6);
  const clap = wave(0.02);
  clap[7] = 0.9;
  assert.ok(gainFor([clap]) * 0.9 <= PEAK + 1e-6);
  assert.equal(gainFor([wave(0.0001)]), MOST);
  assert.equal(gainFor([new Float32Array(100)]), PLAIN);
});

test('a take can be the answer only on tape, five minutes or longer, of a song fans know that is no jam vehicle', () => {
  const A = archive([
    { date: '2010-01-01', songs: [['Helicopters'], ['Shorty', 120], ['Rarity'], ['Jigsaw Earth Jam'], ['Not Marked', 600, false]] },
    { date: '2010-01-02', tape: false, songs: [['Untaped']] },
    { date: '2026-01-02', songs: [['Fresh', 600, false], ['Rarity']] },
  ], { Rarity: 3 });
  const p = first(A);
  assert.deepEqual(p.loved.map((t) => t.key), ['2010-01-01#0']);
  assert.deepEqual(p.marlon.map((t) => t.key), ['2026-01-02#0']);
});

test('a show whose recording was withdrawn is kept out of every pool, even one otherwise all-timer or Marlon-era', () => {
  const A = archive([
    { date: '2010-01-01', songs: [['Helicopters']] },
    { date: G.EXCLUDED_SHOWS.values().next().value, songs: [['Unplayable']] },
    { date: '2026-01-02', songs: [['Fresh', 600, false]] },
  ]);
  const p = first(A);
  assert.ok(![...p.loved, ...p.marlon].some((t) => t.show.date === [...G.EXCLUDED_SHOWS][0]), 'the withdrawn night was drawn from');
});

test('an archive with no tapes at all draws on the source’s own lengths, so the game still has a jam', () => {
  const A = archive([{ date: '2010-01-01', tape: false, songs: [['Helicopters', 600], ['Shorty', 120]] }]);
  assert.deepEqual(first(A).loved.map((t) => t.key), ['2010-01-01#0']);
  assert.equal(G.startAt(A.shows[0], 0, 1), 210);
});

test('a day picks the same take every time, days vary, and no song comes two days running', () => {
  const p = pools(archive(many(80)));
  const picks = Array.from({ length: 60 }, (_, d) => G.pick(p, d + 1));
  assert.deepEqual(picks.map((t) => t.key), Array.from({ length: 60 }, (_, d) => G.pick(p, d + 1).key));
  assert.ok(new Set(picks.map((t) => t.key)).size >= 40);
  for (let d = 1; d < picks.length; d++) assert.notEqual(picks[d].song, picks[d - 1].song, `day ${d + 1} repeats day ${d}`);
});

test('a day passes over the song really played the day before, even when that day gave way itself', () => {
  const few = Array.from({ length: 24 }, (_, i) => ({ date: `${2001 + (i % 20)}-0${1 + (i % 9)}-1${i % 10}`, songs: [[`Song ${i % 3}`]] }));
  const p = pools(archive(few));
  const picks = Array.from({ length: 400 }, (_, d) => G.pick(p, d + 1));
  for (let d = 1; d < picks.length; d++) assert.notEqual(picks[d].song, picks[d - 1].song, `day ${d + 1} repeats day ${d}`);
});

test('every third day comes from the Marlon era at first, one day in seven from the easier rules; the rest from the jam chart’s all-timers', () => {
  const p = pools(archive([...many(30), ...many(30, 2025).map((s) => ({ ...s, date: '2026' + s.date.slice(4) }))]));
  for (let d = 1; d < LIST; d++) assert.equal(G.pick(p, d).show.date >= MARLON, (G.DRAWN_AS[d] ?? d) % (d < EASY ? 3 : 7) === 0, `day ${d}`);
  const onlyOld = pools(archive(many(10)));
  assert.ok(G.pick(onlyOld, 3), 'a Marlon day with no Marlon takes still has a jam');
});

test('a take added to the archive leaves a day alone unless it is the new pick', () => {
  const base = many(40), p = pools(archive(base)), more = pools(archive([...base, { date: '2019-12-31', songs: [['Brand New']] }]));
  let moved = 0;
  for (let d = 1; d <= 90; d++) {
    const was = G.pick(p, d).key, now = G.pick(more, d).key;
    if (was !== now) moved++;
  }
  assert.ok(moved < 12, `${moved} days moved`);
});

test('a retired take is never drawn from the first day it is out, and the days before that keep it', () => {
  for (const key of G.RETIRED) {
    const [show, k] = key.split('#');
    const A = archive([...many(12), { date: show.slice(0, 10), songs: Array.from({ length: +k + 1 }, (_, i) => [`Other ${i}`]) }]), p = pools(A);
    G.RULES.forEach((r, i) => assert.equal(p[i].loved.some((t) => t.key === key), r.from < G.RETIRED_FROM && !r.listed, `rules from #${r.from}`));
    for (let d = G.RETIRED_FROM; d < G.RETIRED_FROM + 100; d++) assert.ok(G.pick(p, d).key !== key, `#${d} drew a retired take`);
  }
  assert.ok(HUB.jamList.every((x) => !G.RETIRED.has(x.key)), 'the list holds a retired take');
});

test('only the days listed here were ever drawn again, each from the first day of the night rules on', () => {
  assert.deepEqual(Object.keys(G.DRAWN_AS), ['15', '19']);
  assert.ok(Object.keys(G.DRAWN_AS).every((d) => +d >= G.NIGHTS_FROM && +d < LIST), 'the list’s own draw never looks at DRAWN_AS');
});

test('a day drawn again that holds its place moves no other day, where its new take is one no later day draws from', () => {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'name-that-jam-game.js'), source = readFileSync(file, 'utf8');
  const A = listed(), more = archive(many(200)), at = A.songs.length, key = (s) => (s.key ? s.key : more.key(s));
  const shows = [...A.shows, ...more.shows.map((s) => ({ ...s, tracks: s.tracks.map((t) => ({ ...t, song: t.song + at })) }))];
  const songs = [...A.songs, ...more.songs], onList = new Set(HUB.jamList.map((x) => x.key));
  const drawn = (as, holds, last) => {
    const R = { ...HUB }, table = as ? `{ 19: ${as} }` : '{}';
    // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
    new Function('HUB', source.replace(/(const DRAWN_AS = Object\.freeze\()\{[^}]*\}/, `$1${table}`).replace(/(const HOLDS_PLACE = new Set\()\[[^\]]*\]/, `$1[${holds}]`))(R);
    const p = R.jamGame.pools(shows, songs, key, MARLON);
    return Array.from({ length: last }, (_, i) => R.jamGame.pick(p, i + 1).key);
  };
  const last = LIST + HUB.jamList.length * 2, was = drawn(0, '', last), moved = (is) => is.flatMap((k, i) => (k === was[i] ? [] : [i + 1]));
  assert.ok(onList.has(was[18]), 'the take given up has to be on the list for this to show anything');
  let as = 1000;
  while (as % 7 === 0 || onList.has(drawn(as, '19', 19)[18])) as++;
  assert.deepEqual(moved(drawn(as, '19', last)), [19]);
  assert.ok(moved(drawn(as, '', last)).length > 1, 'without its place held, later days move');
});

test('the clip starts past the opening: a third of the way in at first, a fifth from the easier rules', () => {
  const A = archive([{ date: '2010-01-01', songs: [['Helicopters', 900]] }]);
  assert.equal(G.startAt(A.shows[0], 0, EASY - 1), 315);
  assert.equal(G.startAt(A.shows[0], 0, EASY), 180);
});

const takeOf = (secs) => archive([{ date: '2010-01-01', songs: [['Helicopters', secs]] }]).shows[0];

test('a listed day starts at its own seconds, and every other day where its rules say', () => {
  const show = takeOf(1000);
  assert.equal(G.startAt(show, 0, 20, { 20: 437 }), 437);
  assert.equal(G.startAt(show, 0, 20, { 20: 0 }), 0);
  assert.equal(G.startAt(show, 0, 21, { 20: 437 }), 200);
  assert.equal(G.STARTS[14], 350);
  assert.ok(Object.entries(G.STARTS).every(([d, at]) => +d >= G.STARTS_FROM && Number.isInteger(at) && at >= 0), 'the table holds more than days and whole seconds');
  const long = takeOf(3000), rules = (d) => (d < EASY ? 1050 : 600);
  for (let d = 1; d <= 60; d++) assert.equal(G.startAt(long, 0, d), G.STARTS[d] ?? rules(d), `day ${d}`);
});

test('a listed start that no longer leaves the whole clip gives way to the rules’ own', () => {
  const starts = { 20: 400 }, last = 400 + G.CLIP_SECS;
  assert.ok(G.CLIP_SECS > G.LADDER[G.LADDER.length - 1]);
  assert.equal(G.startAt(takeOf(last), 0, 20, starts), 400);
  assert.equal(G.startAt(takeOf(last - 1), 0, 20, starts), Math.round((last - 1) * 0.2));
  assert.equal(G.startAt(takeOf(300), 0, 20, starts), 60);
});

test('#13, open when the table came in, starts a fifth of the way in whether the table lists it or not', () => {
  const show = takeOf(1000);
  assert.deepEqual({ ...G.openDays(Date.UTC(2026, 11, 23, 16)) }, { from: 12, to: 13 });
  assert.equal(G.STARTS_FROM, 14);
  for (const starts of [undefined, {}, { 13: 500 }, { 13: 0, 14: 350 }]) assert.equal(G.startAt(show, 0, 13, starts), 200);
});

// The table can't know what a day was when it opened, but origin/main does: it is what the site is serving. CI
// fetches it and fails without it; elsewhere, a copy of the repository that has no origin/main skips this.
test('no day open anywhere right now draws another take, or starts anywhere but where origin/main starts it', (t) => {
  const main = (file) => execFileSync('git', ['show', `origin/main:hub/src/modules/${file}`],
    { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  let source, list = '';
  try {
    source = main('name-that-jam-game.js');
    if (source.includes('HUB.jamList')) list = main('name-that-jam-list.js');
  } catch {
    assert.ok(!process.env.CI, "can't read hub/src/modules/name-that-jam-game.js on origin/main: fetch refs/remotes/origin/main before the tests");
    t.skip('no origin/main here');
    return;
  }
  const live = { hash01: HUB.hash01 };
  // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
  new Function('HUB', `${list}\n${source}`)(live);
  const { from, to } = G.openDays(Date.now());
  for (let d = from; d <= to; d++) {
    for (const secs of [300, 600, 1000, 2000, 4000]) {
      const show = takeOf(secs);
      assert.equal(G.startAt(show, 0, d), live.jamGame.startAt(show, 0, d), `#${d} is open: its start can't change now`);
    }
  }
  // #15 was drawn again while open, once, on the site owner's order (DRAWN_AS). It is let through only until origin/main
  // has the change; from then on it is held like any other day.
  const again = source.includes('DRAWN_AS') ? [] : [15];
  const drawn = (R, d) => { const A = listed(), take = R.pick(R.pools(A.shows, A.songs, A.key, MARLON), d); return `${take.key} ${R.startAt(take.show, take.k, d)}`; };
  for (let d = from; d <= to; d++) if (!again.includes(d)) assert.ok(drawn(G, d) === drawn(live.jamGame, d), `#${d} is open: its take and start can't change now`);
});

// The nights of the committed list as an archive: every listed take at its own place, twenty minutes long, on the
// recording its row names, among songs that are not listed. What a day draws from it is close to that day's real answer,
// so nothing below may say which: a check that fails gives a day's number or a line, never a song or a night.
const LISTED_SECS = 1200;
function listed(rows = HUB.jamList) {
  const titles = [...new Set(['Filler', ...rows.map((x) => x.song)])], byShow = new Map();
  for (const x of rows) { const [key] = x.key.split('#'); byShow.set(key, [...(byShow.get(key) || []), x]); }
  const shows = [...byShow].map(([key, on]) => ({ key, date: key.slice(0, 10), countable: true, source: on[0].source,
    tracks: Array.from({ length: 1 + Math.max(...on.map((x) => +x.key.split('#')[1])) }, (_, k) => {
      const row = on.find((x) => x.key === `${key}#${k}`);
      return { k, song: titles.indexOf(row ? row.song : 'Filler'), secs: LISTED_SECS, tapeSecs: LISTED_SECS, allTimer: !!row };
    }) }));
  return { shows, songs: titles.map((title, i) => ({ i, title, timesPlayed: 200 })), key: (s) => s.key };
}

test('from the list’s first day every take comes from the list, off the chart or in any era, and still has to be fit to play', () => {
  const [a, b, c, d] = HUB.jamList, A = listed([a, b, c, d]), at = (key) => key.split('#')[0];
  const take = (x) => A.shows.find((s) => s.key === at(x.key)).tracks[+x.key.split('#')[1]];
  take(a).allTimer = false;
  assert.deepEqual(pools(A)[EASIER + 1].loved.map((t) => t.key).sort(), [a, b, c, d].map((x) => x.key).sort());
  assert.equal(pools(A)[EASIER + 1].marlon.length, 0);
  take(b).tapeSecs = G.MIN_SECS - 1;
  take(c).song = 0;                                        // the setlist has moved: another song is in its place
  A.songs[take(d).song].timesPlayed = 119;
  assert.deepEqual(pools(A)[EASIER + 1].loved.map((t) => t.key), [a.key]);
  assert.equal(G.rulesFor(LIST - 1), G.RULES[EASIER]);
  assert.equal(new Date(G.dateOf(LIST)).toISOString().slice(0, 10), '2027-01-01');
});

test('the list is walked once through before any version repeats, its songs kept apart all the way', () => {
  const A = listed(), p = pools(A), size = HUB.jamList.length;
  assert.equal(p[EASIER + 1].loved.length, size, 'a listed version cannot be drawn');
  const picks = Array.from({ length: LIST - 1 + size * 2 }, (_, d) => G.pick(p, d + 1));
  const held = G.HOLDS_PLACE.size;                        // takes that sit out the round: a day drawn again gave them up
  const played = new Set(picks.slice(0, LIST - 1).map((t) => t.key)), one = picks.slice(LIST - 1, LIST - 1 + size - played.size - held);
  assert.equal(new Set([...played, ...one.map((t) => t.key)]).size, size - held, 'a version repeated before the list was used up');
  const two = picks.slice(LIST - 1 + one.length, LIST - 1 + one.length + size);
  assert.equal(new Set(two.map((t) => t.key)).size, size, 'a version repeated in the second round');
  const song = new Map(), take = new Map();
  picks.forEach((t, i) => {
    if (i >= LIST - 1) {
      assert.ok(!(i - song.get(t.song) < G.SONG_GAP), `#${i + 1} plays a song again too soon`);
      assert.ok(!(i - take.get(t.key) < size / 2), `#${i + 1} plays a version again too soon`);
    }
    song.set(t.song, i);
    take.set(t.key, i);
  });
});

test('a measured start is used from the list’s first day, on its own recording only and where the whole clip fits', () => {
  const x = HUB.jamList.find((r) => r.start !== null && r.start !== LISTED_SECS * 0.2 && r.start + G.CLIP_SECS <= LISTED_SECS);
  const show = listed([x]).shows[0], k = +x.key.split('#')[1], fifth = LISTED_SECS * 0.2;
  const having = (over) => ({ ...show, ...over, tracks: show.tracks.map((t) => ({ ...t, tapeSecs: over.secs || t.tapeSecs })) });
  assert.equal(G.startAt(show, k, LIST, {}), x.start);
  assert.equal(G.startAt(show, k, LIST, { [LIST]: 7 }), 7);
  assert.equal(G.startAt(show, k, LIST - 1, {}), fifth);
  assert.equal(G.startAt(having({ source: x.source + 1 }), k, LIST, {}), fifth);
  assert.equal(G.startAt(having({ secs: x.start + G.CLIP_SECS }), k, LIST, {}), x.start);
  assert.equal(G.startAt(having({ secs: x.start + G.CLIP_SECS - 1 }), k, LIST, {}), Math.round((x.start + G.CLIP_SECS - 1) * 0.2));
});

// The built archive, or null where none has been built.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
function builtArchive() {
  const file = join(ROOT, 'hub', 'dist', 'data.json'), core = { ...win.HUB };
  if (!existsSync(file)) return null;
  // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
  new Function('HUB', readFileSync(join(ROOT, 'hub', 'src', 'core', 'data.js'), 'utf8'))(core);
  return core.data.read(JSON.parse(readFileSync(file, 'utf8')));
}

test('no answer and no name to choose is a drum solo or a placeholder, and Moshi-Drum Jam stays', () => {
  const titles = ['Drums', 'Drumz', 'drum solo', 'Drums Jam', 'unknown', 'Moshi-Drum Jam', 'Helicopters'];
  const songs = titles.map((title, i) => ({ title, timesPlayed: i }));
  assert.deepEqual(HUB.jamNames.choices(songs).map((s) => s.title), ['Helicopters', 'Moshi-Drum Jam']);
  assert.deepEqual(songs.map((s) => s.title), titles, 'the archive’s own songs were reordered');
  assert.deepEqual(HUB.jamList.filter((x) => /drum/i.test(x.song)), []);
});

test('every song on the list is a title in the archive, at its own place in that night’s setlist', (t) => {
  const D = builtArchive();
  if (!D || !D.shows.some((s) => s.source)) { t.skip('no archive with tapes is built here'); return; }
  const names = new Set(HUB.jamNames.choices(D.songs).map((s) => s.title));
  for (const [i, x] of HUB.jamList.entries()) {
    const [key, k] = x.key.split('#'), track = D.shows[D.showKey.indexOf(key)]?.tracks[k];
    assert.ok(names.has(x.song), `row ${i + 1} is no song a reader can name`);
    assert.ok(track && D.songs[track.song].title === x.song, `row ${i + 1} is not that night’s song at that place`);
  }
});

// What these two hold: no file here pairs a day to come with its jam, and the list's own order gives no hint of one. The
// answer only exists once the rules are run for that day.
test('the list says which versions can come up and nothing of when: no day in a row, and an order the draw ignores', () => {
  const place = (x) => { const [show, k] = x.key.split('#'); return `${show}#${k.padStart(3, '0')}`; };
  const keys = HUB.jamList.map(place);
  assert.deepEqual(keys, [...new Set(keys)].sort(), 'the rows are not in date order, each once');
  for (const [i, x] of HUB.jamList.entries()) {
    assert.deepEqual(Object.keys(x), ['key', 'song', 'source', 'start'], `row ${i + 1}`);
    assert.ok(Number.isInteger(x.source) && (x.start === null || (Number.isInteger(x.start) && x.start >= 0)), `row ${i + 1}`);
  }
  const A = pools(listed()), B = pools(listed([...HUB.jamList].reverse()));
  for (let d = LIST; d < LIST + 120; d++) assert.ok(G.pick(A, d).key === G.pick(B, d).key, `#${d} depends on the order of the list`);
});

test('no file in the repository names a day to come beside its jam', (t) => {
  const root = ROOT;
  let files;
  try {
    files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\0');
  } catch {
    t.skip('not a git checkout');
    return;
  }
  // The real answers where the archive has been built, and the list's alone where it has not.
  const data = builtArchive();
  const draws = [listed(), ...(data ? [{ songs: data.songs, p: G.archivePools(data) }] : [])].map((A) => ({ songs: A.songs, p: A.p || pools(A) })).filter(({ p }) => G.pick(p, LIST));
  const from = Math.max(LIST, G.openDays(Date.now()).to + 1);
  // Every way a line might name the day: its number, as #21 or a table's 21:, and its date.
  const days = Array.from({ length: 250 }, (_, i) => {
    const day = from + i, on = new Date(G.dateOf(day)), month = on.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
    const date = on.getUTCDate(), named = `(?:${month}|${month.slice(0, 3)})`;
    const names = draws.flatMap(({ songs, p }) => { const take = G.pick(p, day); return [take.key, songs[take.song].title]; });
    return { names, when: new RegExp(`(?<![\\w-])#?${day}\\s*:|(?<!\\d)#${day}\\b|${on.toISOString().slice(0, 10)}|\\b${date} ${named}\\b|\\b${named}\\.? ${date}\\b`) };
  });
  const tells = (line) => days.some(({ names, when }) => names.some((name) => line.includes(name)) && when.test(line));
  const { names: [key, title] } = days[0], date = new Date(G.dateOf(from)).toISOString().slice(0, 10);
  for (const line of [`#${from} ${title}`, `${from}: '${key}'`, `${title} on ${date}`]) assert.ok(tells(line), 'the check would miss a day told outright');
  const told = files.filter((f) => /\.(?:js|mjs|json|md|py|html|yml|css|ts)$/.test(f) && !f.startsWith('archive/') && existsSync(join(root, f)))
    .flatMap((f) => readFileSync(join(root, f), 'utf8').split('\n').flatMap((line, i) => (tells(line) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(told, []);
});

test('from the easier rules on only songs played 120 times or more are drawn, and no day already played changes its song', () => {
  const A = archive([
    { date: '2010-01-01', songs: [['Helicopters'], ['Rare Gem'], ['Shelby Rose']] },
    { date: '2011-01-01', songs: [['Rare Gem'], ['Crickets']] },
  ], { 'Rare Gem': 80 });
  assert.ok(first(A).loved.some((t) => t.key.startsWith('2010') && A.songs[t.song].title === 'Rare Gem'));
  assert.ok(!easier(A).loved.some((t) => A.songs[t.song].title === 'Rare Gem'));
  const p = pools(A), opened = [first(A), first(A)];
  for (let d = 1; d < EASY; d++) assert.equal(G.pick(p, d).key, G.pick(opened, d).key, `day ${d} changed`);
  for (let d = EASY; d < EASY + 60; d++) assert.notEqual(A.songs[G.pick(p, d).song].title, 'Rare Gem', `day ${d}`);
  assert.equal(G.rulesFor(EASY - 1), G.RULES[0]);
  assert.equal(G.rulesFor(EASY).minPlays, 120);
});

test('an archive with no take under the easier rules still has a jam on their days', () => {
  const p = pools(archive(many(10), Object.fromEntries(Array.from({ length: 30 }, (_, i) => [[`Song ${i}`, 50], [`Tune ${i}`, 50]]).flat())));
  assert.equal(p[EASIER].loved.length, 0);
  assert.ok(G.pick(p, EASY + 3));
});

test('a wrong name earns the night’s year, a second its first letter; never the venue, and none once the day is over', () => {
  const A = archive([{ date: '2004-07-04', songs: [['M.E.M.P.H.I.S.']] }]);
  const take = first(A).loved[0], title = 'M.E.M.P.H.I.S.';
  const at = (misses, r = '', day = EASY) => G.hints({ h: 4, g: Array.from({ length: misses }, (_, i) => [G.LADDER[i], 'x']), r }, day, take, title).map((h) => `${h.kind} ${h.text}`);
  assert.deepEqual(at(0), []);
  assert.deepEqual(at(1), ['year 2004']);
  assert.deepEqual(at(2), ['year 2004', 'letter M']);
  assert.deepEqual(at(4), ['year 2004', 'letter M']);
  assert.deepEqual(at(2, 'won'), []);
  assert.deepEqual(at(2, '', EASY - 1), [], 'a day played under the first rules had no hints');
  assert.ok(G.RULES.every((r) => r.hints.every((h) => h.kind !== 'venue')));
  assert.deepEqual(G.hints({ h: 2, g: [[1, 'x'], [2, 'y']], r: '' }, EASY, take, '7-11').map((h) => h.text), ['2004', '7']);
});

test('the song finder reads names loosely: punctuation, run-together words, initials, one letter off and fans’ own names', () => {
  const N = HUB.jamNames;
  const songs = N.index(['Helicopters', 'M.E.M.P.H.I.S.', 'Svenghali', 'House Dog Party Favor', 'Shem-Rah Boo', '7-11', 'Mr. Don',
    'Bernstein and Chasnoff', 'Pygmy Twylyte', 'Morph Dusseldorf', 'Spaga', "Humuhumunukunukuapua'a"].map((title, i) => ({ i, title, timesPlayed: 100 - i })));
  const top = (text) => (N.find(songs, text)[0] || { s: {} }).s.title;
  for (const [typed, title] of [['memphis', 'M.E.M.P.H.I.S.'], ['svengali', 'Svenghali'], ['housedog', 'House Dog Party Favor'], ['hdpf', 'House Dog Party Favor'],
    ['shemrahboo', 'Shem-Rah Boo'], ['711', '7-11'], ['seven eleven', '7-11'], ['mister don', 'Mr. Don'], ['bernstein & chasnoff', 'Bernstein and Chasnoff'],
    ['pygmy twilight', 'Pygmy Twylyte'], ['düsseldorf', 'Morph Dusseldorf'], ['HELICOPTORS', 'Helicopters'], ['humu', "Humuhumunukunukuapua'a"]]) {
    assert.equal(top(typed), title, typed);
  }
  assert.deepEqual(N.find(songs, 'spag').map((x) => x.s.title), ['Spaga'], 'a short word is read as typed');
  assert.deepEqual(N.find(songs, 'zzzz'), []);
  assert.deepEqual(N.find(songs, '   '), []);
  assert.deepEqual(N.find(songs, 'memphis', new Set(['M.E.M.P.H.I.S.'])), [], 'a title already named is left out');
  const both = N.index([{ i: 0, title: 'Stone', timesPlayed: 9 }, { i: 1, title: 'Stones', timesPlayed: 1 }, { i: 2, title: 'Stoner', timesPlayed: 50 }]);
  assert.deepEqual(N.find(both, 'stone').map((x) => x.s.title), ['Stone', 'Stones', 'Stoner'], 'every title holding the word, in the order given');
  for (const title of Object.keys(N.ALIASES)) assert.ok(N.ALIASES[title].every((a) => typeof a === 'string' && a === a.toLowerCase()), title);
});

test('the night step groups a song’s nights by year and by month, and tells how far a wrong call was', () => {
  const N = HUB.jamNights;
  const night = (date, name = 'Hall') => ({ date, venue: { name, city: 'Portland', state: 'OR' } });
  const [a, b, c, d, e] = ['2001-03-11', '2001-11-02', '2001-11-30', '2003-04-11', '2005-06-07'].map((x) => night(x));
  assert.deepEqual(N.byYear([a, b, c, d, e]).map((g) => [g.head, g.shows.length]), [['2001', 3], ['2003', 1], ['2005', 1]]);
  assert.deepEqual(N.byMonth([a, b, c]).map((g) => [g.head, g.shows.map((s) => s.date)]), [['March', ['2001-03-11']], ['November', ['2001-11-02', '2001-11-30']]]);
  assert.equal(N.label(b, ''), '2001-11-02 · Hall, Portland');
  assert.equal(N.label(b, 'show 2'), '2001-11-02 (show 2) · Hall, Portland');
  const far = (pick, answer, tours = []) => N.closeness(pick, answer, tours);
  assert.equal(far(night('2003-04-03'), night('2003-12-31')), 'The right year, 9 months early.');
  assert.equal(far(night('2003-12-31'), night('2003-12-30')), 'The right year, 1 day late.');
  assert.equal(far(b, c, [[b, c]]), '28 days early, on the same tour.');
  const [eve, after] = [night('2002-12-30'), night('2003-01-02')];
  assert.equal(far(after, eve, [[a], [eve, after]]), '3 days late, on the same tour.', 'a tour over the new year');
  assert.equal(far(after, eve), '3 days late.', 'two years by the calendar, three days by the clock');
  assert.equal(far(night('2002-12-30'), night('2004-01-02')), '1 year early.');
  assert.equal(far(night('2003-12-31'), night('2003-01-01')), 'The right year, 12 months late.');
  assert.equal(far(night('2010-01-01'), night('2001-01-01')), '9 years late.');
  assert.equal(far(night('2003-12-31', 'Early'), night('2003-12-31', 'Late')), 'The right date, but the other show.');
});

test('a name needs a listen first, one name per length, and a wrong name needs a longer listen', () => {
  let r = G.readRecord('');
  assert.equal(G.canGuess(r, 1), false);
  r = G.heard(r, 1, 2);
  assert.equal(G.canGuess(r, 1), true);
  r = G.guess(r, 1, 'Basis for a Day', false);
  assert.equal(G.canGuess(r, 1), false);
  assert.equal(G.heard(r, 1, 1), r, 'a shorter listen changes nothing');
  r = G.heard(r, 1, 4);
  r = G.guess(r, 1, 'Spacebirdmatingcall', true);
  assert.equal(r.days[1].r, 'won');
  assert.equal(G.points(r.days[1]), G.POINTS[4]);
  assert.equal(G.guess(r, 1, 'Again', true), r);
});

test('a wrong name at sixteen seconds loses the day; the record handed in is never changed', () => {
  const start = G.heard(G.readRecord(''), 7, 16);
  const lost = G.guess(start, 7, 'Nope', false);
  assert.equal(start.days[7].g.length, 0);
  assert.equal(lost.days[7].r, 'lost');
  assert.equal(G.points(lost.days[7]), 0);
});

test('a sent game is played through the same rules: only an ordered, finished one counts, won or lost by the song itself', () => {
  const end = (guesses) => { const g = G.replay(guesses, 'Right'); return g && [g.r, G.namedAt(g), G.points(g)]; };
  assert.deepEqual(end([[1, 'Right']]), ['won', 1, 5]);
  assert.deepEqual(end([[1, 'Wrong'], [8, 'Right']]), ['won', 8, 2]);
  assert.deepEqual(end([[16, 'Wrong']]), ['lost', 0, 0]);
  assert.equal(end([[1, 'Wrong']]), null, 'still open');
  assert.equal(end([[4, 'Wrong'], [2, 'Right']]), null, 'a shorter length after a longer one');
  assert.equal(end([[2, 'Wrong'], [2, 'Right']]), null, 'two names at one length');
  assert.equal(end([[1, 'Right'], [2, 'Right']]), null, 'a name after the song was named');
  assert.equal(end([]), null);
});

test('the board puts most points first, keeps the order they came in, and shares a place between equal points', () => {
  const rows = G.board([['A', 3], ['B', 5], ['C', 3], ['D', 0]].map(([name, points]) => ({ name, points })));
  assert.deepEqual(rows.map((r) => [r.rank, r.name]), [[1, 'B'], [2, 'A'], [2, 'C'], [4, 'D']]);
});

test('fewer seconds score more', () => {
  assert.deepEqual(G.LADDER.map((s) => G.POINTS[s]), [5, 4, 3, 2, 1]);
});

test('the share text names no song or night: the puzzle, the length and points, a square per length, the link', () => {
  let r = G.heard(G.readRecord(''), 3, 1);
  r = G.guess(r, 3, 'Wrong', false);
  r = G.heard(r, 3, 8);
  r = G.guess(r, 3, 'Right', true);
  assert.equal(G.shareText(3, r.days[3], 'https://example.test/#name-that-jam'), 'Call the Jam #3 · 2/5\n🎵 🟥⬜⬜🟩⬛\nhttps://example.test/#name-that-jam');
  const lost = G.guess(G.heard(G.readRecord(''), 4, 16), 4, 'Wrong', false);
  assert.equal(G.shareText(4, lost.days[4], 'u'), 'Call the Jam #4 · 0/5\n🎵 ⬜⬜⬜⬜🟥\nu');
});

test('saved games survive junk in storage, a day at a time', () => {
  assert.deepEqual(G.readRecord('{').days, {});
  const r = G.readRecord(JSON.stringify({ days: { 1: { h: 4, g: [[4, 'A']], r: 'won' }, 2: { h: 3, g: [] }, 3: { h: 2, g: [[2, 5]] }, 4: { h: 1, g: [], r: '?' } } }));
  assert.deepEqual(Object.keys(r.days), ['1', '4']);
  assert.equal(r.days[4].r, '');
});

test('the streak runs to today, or to yesterday while today is open; points add up over the days named', () => {
  const rec = (days) => G.readRecord(JSON.stringify({ days }));
  const won = (s) => ({ h: s, g: [[s, 'x']], r: 'won' }), lost = { h: 16, g: [[16, 'x']], r: 'lost' };
  assert.deepEqual({ ...G.stats(rec({ 1: won(1), 2: won(4), 3: won(16) }), 3) },
    { played: 3, won: 3, points: 9, nights: 0, bestBadge: '', streak: 3, best: 3 });
  assert.equal(G.stats(rec({ 1: won(1), 2: won(1), 3: { h: 2, g: [], r: '' } }), 3).streak, 2);
  assert.equal(G.stats(rec({ 1: won(1) }), 3).streak, 0);
  assert.deepEqual({ ...G.stats(rec({ 1: won(2), 2: won(2), 3: lost, 4: won(8) }), 4) },
    { played: 4, won: 3, points: 10, nights: 0, bestBadge: '', streak: 1, best: 2 });
});

test('each length reads as named, wrong, heard or unheard, and the next is the shortest not yet heard', () => {
  const g = (h, names, r = '') => ({ h, g: names.map((s) => [s, 'x']), r });
  assert.deepEqual(G.states(g(0, [])), ['unheard', 'unheard', 'unheard', 'unheard', 'unheard']);
  assert.deepEqual(G.states(g(4, [1, 4], 'won')), ['wrong', 'heard', 'named', 'unheard', 'unheard']);
  assert.deepEqual(G.states(g(16, [16], 'lost')), ['heard', 'heard', 'heard', 'heard', 'wrong']);
  assert.deepEqual([0, 1, 4, 8, 16].map((h) => G.next(g(h, []))), [1, 2, 8, 16, null]);
});

test('the last seven days end today, and a reader has played before only once a day before it is settled', () => {
  const rec = G.readRecord(JSON.stringify({ days: { 3: { h: 1, g: [[1, 'x']], r: 'won' }, 9: { h: 16, g: [[16, 'x']], r: 'lost' }, 10: { h: 2, g: [], r: '' } } }));
  assert.deepEqual(G.week(rec, 10).map((d) => `${d.day}${d.r}`), ['4', '5', '6', '7', '8', '9lost', '10']);
  assert.equal(G.week(rec, 9)[0].r, 'won');
  assert.deepEqual(G.week(rec, 10).filter((d) => d.started).map((d) => d.day), [9, 10]);
  assert.deepEqual([3, 4, 10].map((day) => G.playedBefore(rec, day)), [false, true, true]);
  assert.equal(G.playedBefore(G.readRecord(JSON.stringify({ days: { 5: { h: 2, g: [], r: '' } } })), 6), false);
  assert.equal(G.dateOf(1), Date.UTC(2026, 11, 12));
  assert.equal(G.dayNumber(new Date(2026, 11, 31)), (G.dateOf(20) - G.dateOf(1)) / 86400000 + 1);
});

const NIGHTS = G.NIGHTS_FROM;
// A day of the rules that score the night: the song named at `secs`, and the night picked right, wrong or not at all.
const dayOf = ({ secs = 2, r = 'won', night = '', right = false, skip = false, shown = false } = {}) =>
  ({ h: secs, g: [[secs, 'x']], r, night, right, skip, shown });

test('a night is worth three, both together two more, and either stands without the other', () => {
  const at = (over) => G.score(dayOf(over), NIGHTS);
  assert.equal(at({ secs: 1, night: '2001-11-02', right: true }), 10, 'the top of the game');
  assert.equal(at({ secs: 2, night: '2001-11-02', right: true }), 9);
  assert.equal(at({ secs: 16, night: '2001-11-02', right: true }), 6);
  assert.equal(at({ secs: 2, night: '2003-04-11' }), 4, 'a wrong night leaves the song’s points alone');
  assert.equal(at({ secs: 2, skip: true }), 4, 'no night given leaves the song’s points alone');
  assert.equal(at({ secs: 16, r: 'lost', night: '2001-11-02', right: true }), 3, 'the night stands without the song');
  assert.equal(at({ secs: 16, r: 'lost', skip: true }), 0);
  assert.equal(G.MAX_SCORE, 10);
  // The same game on a day before those rules scores the song alone, so no day already played changes its score.
  assert.equal(G.score(dayOf({ secs: 2, night: '2001-11-02', right: true }), NIGHTS - 1), 4);
});

test('every score out of ten earns a badge, worst to best, with nothing right at all earning the narc', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(G.badge),
    ['Likely a Narc', 'Noob', 'Noob', 'Custy', 'Custy', 'Wannabe Wook', 'Wannabe Wook', 'Flat Brim Scenester', 'Jaded Vet', 'Bisco Elite', 'Bisco Elite']);
  assert.deepEqual(G.BADGES.map((b) => b.name), ['Likely a Narc', 'Noob', 'Custy', 'Wannabe Wook', 'Flat Brim Scenester', 'Jaded Vet', 'Bisco Elite']);
  // Every score the game can really reach has a badge, and the top of the game is the best of them.
  assert.equal(G.badge(G.MAX_SCORE), 'Bisco Elite');
  assert.equal(G.badge(0), 'Likely a Narc');
});

test('a night picked, or the year asked for, before a note is heard is still there after a reload, so neither can be had twice', () => {
  const reload = (r) => G.readRecord(JSON.stringify(r));
  const picked = reload(G.pickNight(G.readRecord(''), NIGHTS, '2003-04-11', false));
  assert.deepEqual([G.game(picked, NIGHTS).night, G.game(picked, NIGHTS).right], ['2003-04-11', false]);
  assert.equal(G.canPickNight(picked, NIGHTS), false, 'a reload gave the night guess back');
  assert.equal(G.game(G.pickNight(picked, NIGHTS, '2001-11-02', true), NIGHTS).night, '2003-04-11');
  const waved = reload(G.pickNight(G.readRecord(''), NIGHTS, '', false));
  assert.equal(G.canPickNight(waved, NIGHTS), false, 'a reload took back the night waved off');
  const asked = reload(G.reveal(G.readRecord(''), NIGHTS));
  assert.equal(G.game(asked, NIGHTS).shown, true, 'a reload forgot the year was asked for');
  assert.equal(G.canReveal(asked, NIGHTS), false);
  // Both together, then a listen and the song: the day finishes as it would have without the reload.
  const both = reload(G.pickNight(asked, NIGHTS, '2001-11-02', true));
  assert.equal(G.canPickNight(both, NIGHTS), false);
  const end = G.game(reload(G.guess(G.heard(both, NIGHTS, 1), NIGHTS, 'Right', true)), NIGHTS);
  assert.deepEqual([end.night, end.right, end.shown, G.score(end, NIGHTS)], ['2001-11-02', true, true, 10]);
  // A day with a name or a result but nothing heard is no game at all.
  const junk = G.readRecord(JSON.stringify({ days: { 15: { h: 0, g: [[1, 'x']], r: '' }, 16: { h: 0, g: [], r: 'won' } } }));
  assert.deepEqual(Object.keys(junk.days), []);
});

test('the night is picked once, from the first screen to the last, and neither waits on the song', () => {
  let r = G.readRecord('');
  assert.equal(G.canPickNight(r, NIGHTS), true, 'the night is open before a note is heard');
  assert.equal(G.canPickNight(r, NIGHTS - 1), false, 'a day of the older rules has no night to pick');
  // Naming the song leaves the night to play, and the day is not over until it is settled.
  r = G.guess(G.heard(r, NIGHTS, 1), NIGHTS, 'Right', true);
  assert.equal(r.days[NIGHTS].r, 'won');
  assert.equal(G.over(r.days[NIGHTS], NIGHTS), false, 'the day ended with the night still open');
  r = G.pickNight(r, NIGHTS, '2001-11-02', true);
  assert.deepEqual([r.days[NIGHTS].night, r.days[NIGHTS].right, r.days[NIGHTS].skip], ['2001-11-02', true, false]);
  assert.equal(G.over(r.days[NIGHTS], NIGHTS), true);
  assert.equal(G.canPickNight(r, NIGHTS), false, 'a second pick');
  assert.equal(G.pickNight(r, NIGHTS, '2003-04-11', false), r, 'a second pick changed the record');
  // No night given settles the day just the same, and scores nothing for it.
  const waved = G.pickNight(G.heard(G.readRecord(''), NIGHTS, 16), NIGHTS, '', false);
  assert.deepEqual([waved.days[NIGHTS].skip, waved.days[NIGHTS].night], [true, '']);
  assert.equal(G.over(waved.days[NIGHTS], NIGHTS), false, 'the night was settled but the song was not');
  // A night picked before the song is named counts all the same.
  const first = G.pickNight(G.readRecord(''), NIGHTS, '2001-11-02', true);
  assert.equal(G.score(G.guess(G.heard(first, NIGHTS, 1), NIGHTS, 'Right', true).days[NIGHTS], NIGHTS), 10);
});

test('the year is there for the asking, free, until a wrong name has already given it', () => {
  const A = archive([{ date: '2004-07-04', songs: [['M.E.M.P.H.I.S.']] }]);
  const take = first(A).loved[0], title = 'M.E.M.P.H.I.S.';
  const said = (r, day = NIGHTS) => G.hints(G.game(r, day), day, take, title).map((h) => `${h.kind} ${h.text}`);
  let r = G.heard(G.readRecord(''), NIGHTS, 1);
  assert.deepEqual(said(r), [], 'the year was given before it was asked for');
  assert.equal(G.canReveal(r, NIGHTS), true);
  assert.equal(G.canReveal(r, NIGHTS - 1), false, 'a day of the older rules has no year to ask for');
  r = G.reveal(r, NIGHTS);
  assert.deepEqual(said(r), ['year 2004']);
  assert.equal(r.days[NIGHTS].shown, true, 'that the year was asked for is not kept');
  assert.equal(G.canReveal(r, NIGHTS), false);
  assert.equal(G.score(G.guess(r, NIGHTS, title, true).days[NIGHTS], NIGHTS), 5, 'asking for the year cost points');
  // A wrong name gives the year itself, so there is nothing left to ask for; the letter still comes after a second.
  const missed = G.guess(G.heard(G.readRecord(''), NIGHTS, 1), NIGHTS, 'Wrong', false);
  assert.deepEqual(said(missed), ['year 2004']);
  assert.equal(G.canReveal(missed, NIGHTS), false);
  const twice = G.guess(G.heard(missed, NIGHTS, 2), NIGHTS, 'Wrong again', false);
  assert.deepEqual(said(twice), ['year 2004', 'letter M']);
  // Named or lost, the year stays while the night is still open, and goes with the letter once the day is over.
  assert.deepEqual(said(G.guess(G.heard(twice, NIGHTS, 4), NIGHTS, title, true)), ['year 2004']);
  const lost = G.guess(G.heard(twice, NIGHTS, 16), NIGHTS, 'Wrong', false);
  assert.deepEqual(said(lost), ['year 2004']);
  assert.deepEqual(said(G.pickNight(lost, NIGHTS, '2004-07-04', true)), []);
  // The right name is no miss: it gives no year away, and leaves it there to ask for.
  const won = G.guess(G.heard(G.readRecord(''), NIGHTS, 1), NIGHTS, title, true);
  assert.deepEqual(said(won), []);
  assert.equal(G.canReveal(won, NIGHTS), true, 'the year can’t be asked for once the song is named');
  assert.deepEqual(said(G.reveal(won, NIGHTS)), ['year 2004']);
  assert.equal(G.canReveal(G.pickNight(won, NIGHTS, '', false), NIGHTS), false, 'the year is still offered once the day is over');
});

test('a song’s own nights are every countable night it was played, and never another song’s', () => {
  const A = archive([
    { date: '2001-11-02', songs: [['Helicopters'], ['Spaga']] },
    { date: '2003-04-11', songs: [['Spaga']] },
    { date: '2005-06-07', songs: [['Helicopters']] },
  ]);
  const D = { shows: A.shows, showKey: A.shows.map((s) => A.key(s)) };
  const heli = A.songs.find((s) => s.title === 'Helicopters').i;
  assert.deepEqual(G.nights(D, heli).map((s) => s.date), ['2001-11-02', '2005-06-07']);
  assert.deepEqual(G.nights(D, A.songs.find((s) => s.title === 'Spaga').i).map((s) => s.date), ['2001-11-02', '2003-04-11']);
  // The night a day's take comes from is always one of them, so a reader can always reach the right answer.
  const p = pools(A), take = G.pick(p, NIGHTS);
  assert.ok(G.nights(D, take.song).some((s) => A.key(s) === take.key.split('#')[0]), 'the take’s own night is not listed');
});

test('from the night rules on, no take comes round again until the pool has been walked, and still no song two days running', () => {
  // Every day of this archive draws on the all-timers, there being no Marlon-era take in it, so one walk of that
  // pool is one round of days.
  // No take in it is on the list, so the days from LIST_FROM on fall back to that same pool.
  const A = archive(many(80)), p = pools(A), round = p[EASIER].loved.length;
  assert.ok(round > 20, `the fixture pool is too small to tell: ${round}`);
  const played = new Set(Array.from({ length: LIST - 1 }, (_, d) => G.pick(p, d + 1).key)), rest = round - played.size;
  const picks = Array.from({ length: LIST - 1 + rest + round }, (_, d) => G.pick(p, d + 1));
  const keys = picks.map((t) => t.key);
  assert.equal(new Set(keys.slice(NIGHTS - 1, LIST - 1)).size, LIST - NIGHTS);
  assert.ok(keys.slice(LIST - 1, LIST - 1 + rest).every((key) => !played.has(key)), 'the first round repeated a take already played');
  for (const walk of [keys.slice(LIST - 1, LIST - 1 + rest), keys.slice(LIST - 1 + rest)]) {
    assert.equal(new Set(walk).size, walk.length, 'a take came round twice inside one walk of the pool');
  }
  for (let d = 1; d < picks.length; d++) assert.notEqual(picks[d].song, picks[d - 1].song, `day ${d + 1} repeats day ${d}`);
  // A day still picks the same take every time it is asked.
  assert.deepEqual(picks.map((t) => t.key), Array.from({ length: picks.length }, (_, d) => G.pick(p, d + 1).key));
});

test('the days before the night rules keep the takes they were published with, repeats and all', () => {
  // Recorded from the draw as it stood before any take was drawn only once. The pool is small enough that takes
  // came round again within these days, so drawing them once here would change the list.
  const published = ['2006-07-16#1', '2001-02-11#0', '2010-02-10#0', '2006-07-16#1', '2010-02-10#1', '2005-06-15#1', '2009-01-19#0',
    '2003-04-13#0', '2011-03-11#1', '2002-03-12#0', '2008-09-18#1', '2003-04-13#1', '2001-02-11#1', '2011-03-11#1'];
  const p = pools(archive(many(12)));
  assert.deepEqual(published.map((_, d) => G.pick(p, d + 1).key), published);
});

test('the share text of a day that scores the night gives the score out of ten and a square for the night, and still names nothing', () => {
  const at = (over) => G.shareText(NIGHTS, dayOf(over), 'u');
  assert.equal(at({ secs: 2, night: '2001-11-02', right: true }), `Call the Jam #${NIGHTS} · 9/10 · Bisco Elite
🎵 ⬜🟩⬛⬛⬛
🌙 🟩
u`);
  assert.equal(at({ secs: 2, night: '2003-04-11' }), `Call the Jam #${NIGHTS} · 4/10 · Custy
🎵 ⬜🟩⬛⬛⬛
🌙 🟥
u`);
  assert.equal(at({ secs: 2, skip: true }), `Call the Jam #${NIGHTS} · 4/10 · Custy
🎵 ⬜🟩⬛⬛⬛
🌙 ⬛
u`);
  assert.equal(at({ secs: 16, r: 'lost', skip: true }), `Call the Jam #${NIGHTS} · 0/10 · Likely a Narc
🎵 ⬜⬜⬜⬜🟥
🌙 ⬛
u`);
  const streak = (n) => G.shareText(NIGHTS, dayOf({ secs: 2, skip: true }), 'u', n);
  assert.equal(streak(1), streak(0), 'a streak of one is not told');
  assert.ok(streak(5).endsWith('\n🌙 ⬛\n🔥 5\nu'), streak(5));
  for (const text of ['2001-11-02', '2003-04-11', '2001', 'Crystal']) {
    assert.ok(!at({ secs: 2, night: '2001-11-02', right: true }).includes(text), text);
  }
});

test('the best badge ever earned is kept beside the streak, over the days that are really over', () => {
  const rec = (days) => G.readRecord(JSON.stringify({ days }));
  const st = G.stats(rec({ [NIGHTS]: dayOf({ secs: 2, night: '2001-11-02', right: true }), [NIGHTS + 1]: dayOf({ secs: 8, skip: true }) }), NIGHTS + 1);
  assert.deepEqual([st.played, st.nights, st.points, st.bestBadge], [2, 1, 11, 'Bisco Elite']);
  // A day whose night is still open is not scored for the badge yet.
  assert.equal(G.stats(rec({ [NIGHTS]: dayOf({ secs: 1 }) }), NIGHTS).bestBadge, '', 'a day with its night still open earned a badge');
  assert.equal(G.stats(G.readRecord(''), NIGHTS).bestBadge, '');
  // Nor does a day played before the night was scored, however well it went: it never had a badge to earn.
  const old = { h: 1, g: [[1, 'x']], r: 'won' };
  assert.equal(G.stats(rec({ [NIGHTS - 1]: old }), NIGHTS).bestBadge, '');
  assert.equal(G.stats(rec({ [NIGHTS - 1]: old, [NIGHTS]: dayOf({ secs: 16, skip: true }) }), NIGHTS).bestBadge, 'Noob');
});

// A browser at a moment: its tabs share one storage, and `sent` is every step any of them told the server.
function stepBrowser(t, at, kept = null) {
  const store = new Map(kept === null ? [] : [['jam-steps', kept]]), sent = [];
  t.mock.timers.enable({ apis: ['Date'], now: at });
  t.mock.method(globalThis, 'fetch', async (url, o) => { sent.push(JSON.parse(o.body)); return new Response(null, { status: 204 }); });
  const tab = () => {
    const hub = loadHub(['name-that-jam-game.js', 'name-that-jam-steps.js']);
    hub.storage = { get: (k) => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } };
    return hub.jamSteps;
  };
  return { tab, sent, kept: () => JSON.parse(store.get('jam-steps')) };
}

test('two tabs on different days tell each step of each day once, and send only the day and the step', (t) => {
  const { tab, sent } = stepBrowser(t, G.closesAt(NIGHTS) - 3600000);
  const old = tab(), today = tab();
  old.count(NIGHTS, 'opened');
  old.count(NIGHTS, 'heard');
  today.count(NIGHTS + 1, 'opened');
  old.count(NIGHTS, 'named');
  old.count(NIGHTS, 'heard');
  tab().count(NIGHTS + 1, 'opened');
  tab().count(NIGHTS, 'opened');
  assert.deepEqual(sent, [
    { day: NIGHTS, step: 'opened' }, { day: NIGHTS, step: 'heard' },
    { day: NIGHTS + 1, step: 'opened' }, { day: NIGHTS, step: 'named' },
  ]);
});

test('the steps told are kept for a day until it is closed everywhere', (t) => {
  const { tab, kept } = stepBrowser(t, G.closesAt(NIGHTS) - 1);
  tab().count(NIGHTS, 'opened');
  tab().count(NIGHTS + 1, 'opened');
  assert.deepEqual(kept(), { [NIGHTS]: ['opened'], [NIGHTS + 1]: ['opened'] });
  t.mock.timers.setTime(G.closesAt(NIGHTS));
  tab().count(NIGHTS + 1, 'heard');
  assert.deepEqual(kept(), { [NIGHTS + 1]: ['opened', 'heard'] });
});

test('a list of steps told that can’t be read counts as none, and is written over whole', async (t) => {
  for (const bad of ['{', 'null', '7', '"x"', '[["opened"]]', `{"${NIGHTS}":"opened"}`, '{"day":15,"told":["opened"]}']) {
    await t.test(bad, (each) => {
      const { tab, sent, kept } = stepBrowser(each, G.closesAt(NIGHTS) - 1, bad);
      tab().count(NIGHTS, 'opened');
      assert.deepEqual(sent, [{ day: NIGHTS, step: 'opened' }]);
      assert.deepEqual(kept(), { [NIGHTS]: ['opened'] });
    });
  }
});

// Past jams: played later for fun, under a key of their own.
test('the share text of a past jam says it was for fun, and never carries a streak', () => {
  const g = G.game(G.readRecord(JSON.stringify({ days: { 3: { h: 2, g: [[2, 'x']], r: 'won' } } })), 3);
  assert.equal(G.shareText(3, g, 'u', 0, true), 'Call the Jam #3 (past jam, for fun) · 4/5\n🎵 ⬜🟩⬛⬛⬛\nu');
  assert.equal(G.shareText(3, g, 'u'), 'Call the Jam #3 · 4/5\n🎵 ⬜🟩⬛⬛⬛\nu');
});

const records = (live, fun) => ({ live: G.readRecord(JSON.stringify({ days: live })), fun: G.readRecord(JSON.stringify({ days: fun })) });
const WON = { h: 1, g: [[1, 'x']], r: 'won' }, LOST = { h: 16, g: [[16, 'x']], r: 'lost' };

test('Deal me one draws evenly from the days over everywhere that were never played, on the day or here', () => {
  const at = G.closesAt(8), deal = (kept, x) => HUB.jamPast.deal(kept, at, () => x);   // the moment #8 opens
  const kept = records({ 1: WON, 2: LOST, 9: WON }, { 3: WON, 4: { h: 2, g: [], r: '' } });
  assert.deepEqual([0, 0.2, 0.4, 0.6, 0.8, 0.999].map((x) => deal(kept, x)), [4, 5, 6, 7, 8, 8]);
  assert.equal(HUB.jamPast.deal(kept, at - 1, () => 0.999), 7, 'a day was dealt before it was over everywhere');
  assert.equal(HUB.jamPast.deal(records({}, {}), G.closesAt(1) - 1), null);
  assert.equal(deal(records(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((d) => [d, WON])), {}), 0), null);
});

test('a cell tells a day played on the day from one played here, and is locked until the day is over everywhere', () => {
  const kept = records({ 5: LOST, 7: WON }, { 5: WON, 6: WON, 4: { h: 2, g: [], r: '' } }), at = G.closesAt(7) - 1;
  const cell = (day) => { const { kind, live, fun } = HUB.jamPast.cell(kept, day, 8, at); return [kind, live, fun].join('|'); };
  assert.deepEqual([3, 4, 5, 6, 7, 8].map(cell), ['open||', 'open||', 'open|missed it|fun 5', 'open||fun 5', 'locked|1 s|', 'today||']);
  assert.equal(HUB.jamPast.cell(kept, 7, 8, at + 1).kind, 'open');
});

test('a month of the calendar numbers only the days from the first jam to today', () => {
  const dec = HUB.jamPast.month(HUB.jamPast.monthOf(1), 12), jan = HUB.jamPast.month(HUB.jamPast.monthOf(1) + 1, 22);
  assert.deepEqual([dec.title, dec.blanks, dec.days.length], ['December 2026', 2, 31]);
  assert.deepEqual(dec.days.filter((d) => d.day).map((d) => `${d.date}:${d.day}`), Array.from({ length: 12 }, (_, i) => `${i + 12}:${i + 1}`));
  assert.deepEqual([jan.title, jan.blanks, jan.days[0].day, jan.days[1].day, jan.days[2].day], ['January 2027', 5, 21, 22, null]);
});
