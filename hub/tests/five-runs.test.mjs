// Tonight's Five's runs after Ardmore (src/modules/five-runs.js): held to the server's (server/game/run.js), the
// words for their times, what a song is worth on them, and that a pick scores only on its own night.
// Usage: node --test tests/five-runs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';
import { RUNS } from '../../server/game/run.js';

const HUB = loadHub(['sixer-card-prices.js', 'five-runs.js', 'sixer-score.js']);
const { fiveRuns: F, sixerScore: S } = HUB;
const PORTLAND = F.byId('portland-2026'), COLORADO = F.byId('colorado-2027');

test('the page and the server describe the same runs, in the same order', () => {
  assert.deepEqual(F.list().map((r) => r.id), RUNS.map((r) => r.id));
  for (const run of RUNS) {
    const page = F.byId(run.id);
    for (const [key, value] of Object.entries(run)) assert.deepEqual(page[key], value, `${run.id}.${key}`);
  }
});

test('every night starts on its own date in its own zone, and is named with Eastern beside it', () => {
  for (const run of F.list()) {
    run.starts.forEach((iso, i) => assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: run.zone }).format(new Date(iso)), run.nights[i]));
  }
  assert.equal(PORTLAND.startWords(0), '8:00 pm Pacific (11:00 pm Eastern) on Thursday 31 December');
  assert.equal(COLORADO.startWords(1), '7:00 pm Mountain (9:00 pm Eastern) on Wednesday 6 January');
  assert.deepEqual([0, 1, 2, 3, 4].map(COLORADO.shortStart), ['8:00 pm MT on Tuesday', '7:00 pm MT on Wednesday', '8:00 pm MT on Thursday', '8:00 pm MT on Friday', '8:00 pm MT on Saturday']);
  assert.deepEqual([COLORADO.where(0), COLORADO.where(1), COLORADO.where(4), PORTLAND.where(2)], ['in Aspen', 'in Beaver Creek', 'in Denver', 'in Portland']);
});

test('by the clock alone, the run on is the last to have reached its opening time', () => {
  const at = (iso) => F.current(Date.parse(iso)).id;
  assert.deepEqual(['2026-12-20T00:00:00Z', '2026-12-25T00:00:00Z', '2027-01-04T16:59:00Z', '2027-01-04T17:00:00Z', '2027-06-01T00:00:00Z'].map(at),
    ['sixer-2026', 'portland-2026', 'portland-2026', 'colorado-2027', 'colorado-2027']);
});

// 200 setlists, a day apart, ending the day before Portland. Often: every 5th night, last played 4 ago. Fresh: the
// same, but played last night too. Old: 20 plays, the last 80 ago. Once: a single play, 10 ago; Jam every night.
const N = 200;
const SPEC = Array.from({ length: N }, (_, k) => ({
  date: new Date(Date.parse(PORTLAND.nights[0] + 'T00:00:00Z') - (N - k) * 864e5).toISOString().slice(0, 10),
  songs: ['Drums Jam', ...(k % 5 === 0 ? ['Often'] : []), ...(k % 5 === 0 || k === N - 1 ? ['Fresh'] : []),
    ...(k < 120 && k % 6 === 5 ? ['Old'] : []), ...(k === N - 11 ? ['Once'] : []), ...(k < 3 ? ['Few'] : [])].map((t) => [t, 0]),
}));
const ctxOf = (spec) => { const D = fixture(spec); return { data: D, derived: HUB.makeDerived(D) }; };
const priced = (run, spec, prior) => F.prices(run, ctxOf(spec), prior);

test('a song is worth half a point over its chance, from 2 to 12', () => {
  assert.deepEqual([0.9, 0.25, 0.2, 0.1, 0.05, 0.026, 0.001].map(F.pointsFor), [2, 2, 3, 5, 10, 12, 12]);
  const list = priced(PORTLAND, SPEC);
  for (const r of list.rows) assert.equal(r.points, F.pointsFor(r.rate));
  assert.deepEqual([...new Set(list.rows.map((r) => r.title))].sort(), ['Fresh', 'Often', 'Old', 'Once']);
  assert.match(list.byTitle.get('Often').chance, /^\d+% a night$/);
});

test('a song just played is worth more than one as common that has had a rest, and one long gone the most', () => {
  const by = (t) => priced(PORTLAND, SPEC).byTitle.get(t);
  assert.ok(by('Fresh').rate < by('Often').rate / 2, `${by('Fresh').rate} against ${by('Often').rate}`);
  assert.deepEqual([by('Often').tier, by('Old').tier, by('Old').points], ['likely', 'reach', 12]);
});

test('Portland’s prices never move once its nights reach the archive; Colorado’s count Portland’s setlists, sent or archived alike', () => {
  const played = PORTLAND.nights.map((date) => ({ date, songs: [['Often', 0], ['Old', 0]] }));
  const plain = (list) => list.rows.map((r) => [r.title, r.points, r.rate]);
  assert.deepEqual(plain(priced(PORTLAND, [...SPEC, ...played])), plain(priced(PORTLAND, SPEC)));
  const prior = PORTLAND.nights.map((night) => ({ night, sets: [['Often']], encore: ['Old', 'A Debut Nobody Has Heard'] }));
  const early = priced(COLORADO, SPEC, prior), late = priced(COLORADO, [...SPEC, ...played], prior);
  assert.deepEqual(plain(late), plain(early));
  assert.ok(early.byTitle.get('Often').rate < priced(COLORADO, SPEC).byTitle.get('Often').rate);
});

test('a pick earns its points only on the night it was called for, so a later night never moves an earlier board', () => {
  const rows = [['A', 3], ['B', 12], ['C', 2], ['D', 7]].map(([title, points]) => ({ title, points, tier: 'maybe', gap: 1 }));
  const prices = { rows, byTitle: new Map(rows.map((r) => [r.title, r])) };
  const lists = [{ sets: [['D']], encore: [], segues: 0 }, { sets: [['C']], encore: [], segues: 0 }, { sets: [['A', 'C']], encore: ['B'], segues: 0 }];
  const after = (n) => PORTLAND.nights.map((date, i) => ({ date, setlist: i < n ? lists[i] : null }));
  const five = (player, picks) => ({ night: PORTLAND.nights[1], player, name: player, picks, opener: '', encore: '' });
  const fives = [five('Al', ['A', 'B']), five('Bea', ['C', 'D'])];
  assert.deepEqual(S.fiveScore({ ...fives[0], opener: 'A', encore: 'B' }, lists[1], prices), { points: 0, hits: [], opener: false, encore: false });
  const board = (n) => S.fiveRunBoard(fives, after(n), prices).map((r) => [r.rank, r.name, r.points]);
  assert.deepEqual(board(2), [[1, 'Bea', 2], [2, 'Al', 0]]);
  assert.deepEqual(board(3), board(2));
});

test('a song at the top price earns a badge, one long gone the bust-out badge instead, and a cheaper one neither', () => {
  const badges = (points, gap) => S.badges({ hits: ['B'] }, ['B', 'A'], { byTitle: new Map([['B', { tier: 'reach', points, gap }]]) });
  assert.deepEqual([badges(12, 20), badges(12, 60), badges(11, 20)], [['Hit a 12-point song'], ['Caught a bust-out'], []]);
});
