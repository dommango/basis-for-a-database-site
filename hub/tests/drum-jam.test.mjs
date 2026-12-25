// Drumz is a drum jam a few setlists list by itself, not a song: it is in no list, count or record, and only
// those nights' own setlists print it. Usage: node --test tests/drum-jam.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeData } from './records-fixture.mjs';
import { loadHub, fixture } from './derived-harness.mjs';

const HUB = loadHub(['one-show-setlist.js', 'top-songs-run.js', 'name-that-jam-names.js', 'every-show-panel.js']);

function archive(spec) {
  const D = makeData(spec), d = HUB.makeDerived(D);
  return { D, d, ctx: { data: D, derived: d }, id: (title) => D.songs.findIndex((s) => s.title === title), title: (i) => D.songs[i].title };
}

const NIGHTS = [
  { date: '1999-01-19', setlist: 'Eulogy , Helicopters:700 > Trooper McCue:500 > Drumz > Bernstein:500 > Helicopters:140|Barfly:800 > Drumz:102' },
  { date: '1999-01-20', setlist: 'Eulogy , Barfly , Bernstein , Trooper McCue , Moshi-Drum Jam|Helicopters' },
];

test('a night’s own setlist prints Drumz as a drum jam, with its segues, and no other title changes', () => {
  const { D, ctx } = archive(NIGHTS);
  const [one, two] = HUB.setlistText(D.shows[0], ctx).split('\n');
  assert.match(one, /Trooper McCue \(debut\) > Drumz \(drum jam\) > Bernstein \(debut\)/);
  assert.match(two, /Barfly \(debut\) > Drumz \(drum jam\)$/);
  assert.match(HUB.setlistText(D.shows[1], ctx), /Moshi-Drum Jam/);
  assert.doesNotMatch(HUB.setlistText(D.shows[1], ctx), /drum jam/);
});

test('Drumz is in no song count, catalogue, pair or list of takes', () => {
  const { D, d, id, title } = archive(NIGHTS), drumz = id('Drumz');
  assert.equal(d.songsOf(D.shows[0]).length, 6);
  assert.equal(d.timedSongs(D.shows[0]), 5);
  assert.deepEqual([d.totals().songs, d.totals().tracks], [D.songs.length - 1, 12]);
  assert.equal(d.records.counts().songs, D.songs.length - 1);
  for (const held of [d.songYearly(), d.songSegues(), d.songNights(), d.takes(), d.entries()]) assert.ok(!held.has(drumz));
  assert.ok(!d.pairs().list.some((p) => p.a === drumz || p.b === drumz));
  assert.ok(!d.gaps().some((g) => g.songs.includes(drumz)));
  assert.ok(!HUB.songRun(d).songs.includes(drumz));
  assert.ok(!HUB.jamNames.choices(D.songs).some((s) => s.title === 'Drumz'));
  // It is no return of itself either, though the setlist lists it twice.
  assert.deepEqual(d.returns(D.shows[0]).map(([a]) => title(D.shows[0].tracks[a].song)), ['Helicopters']);
});

test('a song that ran through the drum jam into another song still segued; one that ended in it did not', () => {
  const { D, d } = archive(NIGHTS), s = D.shows[0];
  const segued = s.tracks.filter((t) => d.songSegueAt(s, t.k)).map((t) => D.songs[t.song].title);
  assert.deepEqual(segued, ['Helicopters', 'Trooper McCue', 'Bernstein']);
  assert.equal(d.seguedSongs(s), 3);
  assert.equal(d.longestChain(s), 4);
  const print = d.fingerprints().of(s);
  assert.deepEqual([print.songs, print.segues], [6, 3]);
});

test('the Record book counts Drumz in no night, run or sandwich, and ranks no take of it', () => {
  const { d, title } = archive(NIGHTS), r = d.records;
  assert.deepEqual(r.mostSongs().map((s) => s.date), ['1999-01-19', '1999-01-20']);
  // Barfly > Drumz is one song and a jam, so it is no run.
  assert.deepEqual(r.longestRuns().map((x) => x.n), [4]);
  assert.deepEqual(r.biggestSandwiches().map((x) => [title(x.bread), x.fill]), [['Helicopters', 2]]);
  assert.ok(!r.longestTakes(0).some((t) => title(t.song) === 'Drumz'));
  const only = archive([{ date: '2001-01-03', setlist: 'I-Man > Drumz > I-Man' }]).d.records;
  assert.deepEqual([only.counts().sandwiches, only.biggestSandwiches().length, only.rarestSandwiches().length], [0, 0, 0]);
});

test('a set that ends in the drum jam was closed by the song before it', () => {
  const { d, id } = archive(Array.from({ length: 10 }, (_, i) => (
    { date: `2001-02-${String(i + 10)}`, setlist: 'Eulogy , Barfly > Drumz|Drumz > Helicopters' })));
  assert.equal(d.setPositions(id('Barfly')).closes[0], 10);
  assert.equal(d.setPositions(id('Helicopters')).opens[1], 10);
  assert.deepEqual(d.setPositions(id('Drumz')), { nights: 0, thin: true });
});

test('an all-timer mark on Drumz is on no song: no count, room, night or line of all-timers has it', () => {
  const { D, d, ctx } = archive([
    { date: '2001-03-01', setlist: 'Eulogy* > Drumz* > Barfly' },
    { date: '2001-03-02', setlist: 'Helicopters , Drumz*' },
    { date: '2001-03-03', setlist: 'Eulogy*:900 , Barfly*:800' },
    { date: '2001-03-04', setlist: 'Bernstein , Drumz*' },
  ]);
  const a = d.allTimers();
  assert.deepEqual(D.shows.map(d.allTimersIn), [1, 0, 2, 0]);
  assert.deepEqual([a.jams, a.nights.map((s) => s.date), a.frontier.date], [3, ['2001-03-01', '2001-03-03'], '2001-03-03']);
  assert.equal(HUB.everyShowPanel.allTimerLine(ctx, D.shows[0], true), '1 all-timer: Eulogy');
});

test('a room is ranked by its songs’ all-timers, not by one marked on Drumz', () => {
  const nights = [[['Eulogy', 0, 0, 0, true], ['Drumz', 0, 0, 0, true]], [['Drumz', 0, 0, 0, true]], [['Eulogy', 0, 0, 0, true]]];
  const [room] = HUB.makeDerived(fixture(nights.map((songs, i) => ({ date: `2001-03-0${i + 1}`, songs })))).allTimers().rooms;
  assert.deepEqual([room.shows, room.marked, room.jams, room.best.date], [3, 2, 2, '2001-03-01']);
});
