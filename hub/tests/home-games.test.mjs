// The home screen's lines about the run on now (src/core/home-games.js): which state the run is in at a
// moment, what the countdown, the two tiles and the phone's line say in it, and where the Sixer Card's tile sits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const HUB = { fmt: (n) => Number(n).toLocaleString('en-US') };
for (const file of ['modules/sixer-card-prices.js', 'modules/five-runs.js', 'core/home-games.js']) {
  // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
  new Function('HUB', readFileSync(join(src, file), 'utf8'))(HUB);
}
const { RUN } = HUB.sixer, { words, cardStage } = HUB.homeGames;
const RESULTS = 'Results: every card from all six nights.';
const HOUR = 3600_000;
const eastern = (text) => Date.parse(`${text}:00-05:00`);

// The server's answer at a moment, with the first `scored` nights' setlists in (server/game/nights.js).
function game(at, scored, { cards = 0, fives = 0 } = {}) {
  const locked = at >= Date.parse(RUN.locksAt);
  return { run: { id: RUN.id }, locked, entries: cards, cards: locked ? Array(cards).fill({}) : [],
    nights: RUN.nights.map((date, i) => {
      const started = at >= Date.parse(RUN.starts[i]);
      return { date, started, setlist: i < scored ? {} : null, five: started ? 'started' : i === 0 || i <= scored ? 'open' : 'waiting', fives };
    }) };
}
const at = (text, scored, counts) => words(game(eastern(text), scored, counts), eastern(text));

test('before the lock: the countdown is to the lock, and the tiles say when it is', () => {
  const w = at('2026-12-14T15:25', 0, { cards: 11 });
  assert.deepEqual(w.countdown, { label: 'Night 1 locks in', value: '3 hr, 35 min' });
  assert.deepEqual([w.cardBadge, w.fiveBadge], ['Ardmore run', RUN.title]);
  assert.equal(w.card, '11 cards in so far. Call twelve songs by 7 pm ET.');
  assert.equal(at('2026-12-14T15:25', 0, { cards: 9 }).card, 'Call twelve songs for the six nights. Locks 7 pm ET.');
  assert.equal(w.five, 'Night 1 is open. Call five before 7 pm ET.');
  assert.equal(w.tonight, 'Tonight at Ardmore: call your five before 7 pm ET →');
  assert.equal(at('2026-12-13T15:25', 0).tonight, null);
});

test('a night being played: the entries locked in, told only from ten on', () => {
  const w = at('2026-12-15T21:00', 1, { cards: 37, fives: 41 });
  assert.deepEqual(w.countdown, { label: 'On now', value: 'Night 2' });
  assert.equal(w.card, '37 cards locked in. Scores land after each night.');
  assert.equal(w.five, '41 fives locked in. Scores land once the setlist’s in.');
  assert.equal(w.tonight, 'Night 2 is on: 41 fives locked in →');
  const few = at('2026-12-15T21:00', 1, { cards: 4, fives: 4 });
  assert.deepEqual([few.card, few.five, few.tonight], ['Cards are locked. Scores land after each night.', 'Fives are locked. Scores land once the setlist’s in.', 'Night 2 is on: fives are locked →']);
});

test('a page left open across a lock says the night is on, without the count read before it', () => {
  const start = Date.parse(RUN.starts[1]), w = words(game(start - HOUR, 1, { cards: 37, fives: 30 }), start + 1000);
  assert.equal(w.five, 'Fives are locked. Scores land once the setlist’s in.');
  assert.equal(w.tonight, 'Night 2 is on: fives are locked →');
});

test('the next night not open yet: what it waits for, and its lock counted down', () => {
  const w = at('2026-12-16T09:00', 1);
  assert.deepEqual(w.countdown, { label: 'Night 3 locks in', value: '11 hr, 0 min' });
  assert.equal(w.card, 'Scores after Night 1. See where your card stands.');
  assert.equal(w.five, 'Night 3 opens once Night 2’s setlist is in.');
  assert.equal(w.tonight, 'Night 2 is played: scores land once the setlist’s in →');
  assert.equal(at('2026-12-15T09:00', 0, { cards: 37 }).card, '37 cards locked in. Scores land after each night.');
});

test('the next night open: the scores lead in the morning and on a day off, tonight’s five from noon', () => {
  const w = at('2026-12-16T11:00', 2);
  assert.deepEqual(w.countdown, { label: 'Night 3 locks in', value: '9 hr, 0 min' });
  assert.equal(w.card, 'Scores after Night 2. See where your card stands.');
  assert.equal(w.five, 'Night 3 is open. Call five before 8 pm ET.');
  assert.equal(w.tonight, 'Night 2 is scored: see how you did →');
  assert.equal(at('2026-12-16T12:00', 2).tonight, 'Tonight at Ardmore: call your five before 8 pm ET →');
  const off = at('2026-12-17T15:00', 3);
  assert.equal(off.tonight, 'Night 3 is scored: see how you did →');
  assert.equal(off.five, 'Night 4 is open. Call five before Fri 8 pm ET.');
  assert.equal(at('2026-12-18T09:00', 3).tonight, 'Tonight at Ardmore: call your five before 8 pm ET →');
});

test('a setlist confirmed the same night ends the night at once', () => {
  assert.equal(at('2026-12-15T23:30', 2).kind, 'open');
  assert.equal(at('2026-12-15T23:30', 2).tonight, 'Night 2 is scored: see how you did →');
});

test('after the run: final only once every night is scored, with no countdown and no line', () => {
  const done = at('2026-12-21T12:00', 6);
  assert.deepEqual([done.countdown, done.card, done.five, done.tonight], [null, RESULTS, 'Final: six nights of fives, scored.', null]);
  const short = at('2026-12-21T12:00', 5);
  assert.deepEqual([short.countdown, short.card, short.five, short.tonight], [null, RESULTS, 'The run is over. Final scores land with the last setlist.', null]);
});

test('the Sixer Card’s tile: the run’s until its last night is over, Results through five more days in New York, then gone', () => {
  const stages = [['2026-12-14T12:00', 'run'], ['2026-12-20T21:00', 'run'], ['2026-12-21T00:59', 'run'], ['2026-12-21T01:00', 'results'],
    ['2026-12-23T12:00', 'results'], ['2026-12-25T23:59', 'results'], ['2026-12-26T00:00', 'gone'], ['2027-01-05T12:00', 'gone']];
  for (const [when, stage] of stages) {
    const w = words(null, eastern(when));
    assert.equal(cardStage(eastern(when)), stage, when);
    assert.equal(w.cardBadge, stage === 'run' ? 'Ardmore run' : 'Results', when);
    assert.equal(w.card === RESULTS, stage !== 'run', `${when}: ${w.card}`);
  }
});

test('Tonight’s Five names its run from the run’s own data, by the clock with no server and by the server once it answers', () => {
  const [, P, C] = HUB.fiveRuns.list();
  assert.equal(words(null, Date.parse(P.opensAt)).fiveBadge, 'Portland New Year’s run');
  assert.equal(words(null, Date.parse(C.opensAt)).fiveBadge, 'Colorado run');
  const early = Date.parse(C.opensAt) - 12 * HOUR;
  const w = words({ run: { id: C.id }, cards: [], nights: C.nights.map((date) => ({ date, started: false, setlist: null, five: 'open', fives: 0 })) }, early);
  assert.deepEqual([w.fiveBadge, w.countdown.label, w.five], [C.title, 'Night 1 locks in', 'Night 1 is open. Call five before Tue 8 pm MT.']);
});

test('the server not answering: the tile says so and still counts down, but a night under way is told by the clock', () => {
  const failed = (text) => words(null, eastern(text), true);
  const w = failed('2026-12-29T23:00');
  assert.equal(w.five, 'The game can’t be reached right now. Try again soon.');
  assert.deepEqual(w.countdown, { label: 'Night 1 locks in', value: '2 days, 0 hr, 0 min' });
  assert.equal(failed('2027-01-01T00:00').five, 'Fives are locked. Scores land once the setlist’s in.');
  const g = game(eastern('2026-12-16T11:00'), 2);
  assert.equal(words(g, eastern('2026-12-16T11:00'), true).five, 'Night 3 is open. Call five before 8 pm ET.');
});

test('with no word from the server, nothing is said to be open, shut or scored', () => {
  const w = words(null, eastern('2026-12-16T15:00'));
  assert.deepEqual([w.countdown, w.card, w.five, w.tonight], [{ label: 'Night 3 locks in', value: '5 hr, 0 min' }, 'Cards are locked. Scores land after each night.',
    'Call five songs for each Ardmore night, before it starts.', 'Six nights at Ardmore: play along →']);
});

test('Portland: every night open at once, told in Pacific time, the next one open while a setlist is still to come', () => {
  const P = HUB.fiveRuns.byId('portland-2026');
  const on = (iso, scored) => {
    const t = Date.parse(iso);
    return words({ run: { id: P.id }, locked: false, entries: 0, cards: [], nights: P.nights.map((date, i) => {
      const started = t >= Date.parse(P.starts[i]);
      return { date, started, setlist: i < scored ? {} : null, five: started ? 'started' : 'open', fives: 0 };
    }) }, t);
  };
  const week = on('2026-12-25T18:00:00Z', 0);
  assert.deepEqual([week.five, week.card, week.tonight], ['Night 1 is open. Call five before Thu 8 pm PT.', RESULTS, null]);
  assert.equal(week.countdown.label, 'Night 1 locks in');
  assert.match(week.countdown.value, /^6 days, /);
  assert.equal(on('2027-01-01T17:00:00Z', 0).five, 'Night 2 is open. Night 1’s scores land with its setlist.');
  assert.equal(on('2026-12-31T20:00:00Z', 0).tonight, 'Tonight in Portland: call your five before 8 pm PT →');
  assert.equal(on('2027-01-01T06:00:00Z', 0).tonight, 'Night 1 is on: fives are locked →');
  assert.equal(on('2027-01-01T17:00:00Z', 0).tonight, 'Night 1 is played: scores land once the setlist’s in →');
  assert.equal(on('2027-01-01T17:00:00Z', 1).tonight, 'Night 1 is scored: see how you did →');
  assert.equal(on('2027-01-01T21:00:00Z', 0).tonight, 'Tonight in Portland: call your five before 8 pm PT →');
  assert.equal(on('2027-01-03T20:00:00Z', 3).five, 'Final: three nights of fives, scored.');
  for (let t = Date.parse(P.opensAt); t < Date.parse(P.starts[2]) + 48 * HOUR; t += HOUR) {
    for (const line of [words(null, t).five, on(new Date(t).toISOString(), 0).five]) assert.ok(line.split(' ').length <= 12 && !/undefined|null|NaN/.test(line), line);
  }
});

test('every tile line of the run, hour by hour, fits a tile: 12 words', () => {
  for (let t = Date.parse(RUN.starts[0]) - 48 * HOUR; t < Date.parse(RUN.starts[5]) + 48 * HOUR; t += HOUR) {
    const played = RUN.starts.filter((s) => t >= Date.parse(s)).length;
    for (const g of [null, ...[played - 1, played].filter((n) => n >= 0).map((n) => game(t, n, { cards: 1250, fives: 1250 }))]) {
      const w = words(g, t);
      for (const line of [w.card, w.five]) assert.ok(line.length >= 12 && line.split(' ').length <= 12 && !/undefined|null|NaN/.test(line), `${new Date(t).toISOString()}: ${line}`);
      for (const line of [w.countdown && `${w.countdown.label} ${w.countdown.value}`, w.tonight]) assert.ok(line === null || !/undefined|null|NaN|Night 0/.test(line), `${new Date(t).toISOString()}: ${line}`);
    }
  }
});
