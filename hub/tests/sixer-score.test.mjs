// Scores for the Sixer Card and Tonight's Five (src/modules/sixer-score.js), from confirmed nights at fixed
// prices: what each entry earns, how boards rank and tie, the badges, and the songs a night still offers.
// Usage: node --test tests/sixer-score.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub } from './derived-harness.mjs';

const HUB = loadHub(['sixer-card-prices.js', 'five-runs.js', 'sixer-score.js', 'tonights-five-result.js']);
const S = HUB.sixerScore;
const { CALL_POINTS } = HUB.sixer;

const PRICE = { Helicopters: 1, Crickets: 1, 'Shelby Rose': 2, 'I-Man': 2, Aceetobee: 5, Svenghali: 12, 'Morph Dusseldorf': 12, 'Home Again': 5 };
const TIER = { 1: 'staple', 2: 'regular', 5: 'rare', 12: 'bustout' };
const rows = Object.entries(PRICE).map(([title, points]) => ({ title, points, tier: TIER[points] }));
const prices = { rows, byTitle: new Map(rows.map((r) => [r.title, r])) };
const setlist = (sets, encore, segues = 0) => ({ sets, encore, segues });
const nights = (...lists) => ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18', '2026-12-19', '2026-12-20']
  .map((date, i) => ({ date, setlist: lists[i] || null }));

const N1 = setlist([['Helicopters', 'Shelby Rose'], ['Svenghali']], ['Crickets'], 3);
const N2 = setlist([['I-Man', 'Aceetobee']], ['Home Again'], 2);

test('a card scores its songs played on any night, and each call once the night that settles it is in', () => {
  const card = { picks: ['Helicopters', 'Svenghali', 'Aceetobee', 'Home Again', 'Morph Dusseldorf'], opener: 'Helicopters', closer: 'Crickets', segues: 9 };
  const two = S.runFacts(nights(N1, N2));
  assert.deepEqual(S.cardScore(card, two, prices), { points: 1 + 12 + 5 + 5 + CALL_POINTS, hits: ['Helicopters', 'Svenghali', 'Aceetobee', 'Home Again'], opener: true, closer: null, off: 4 });
  const six = S.runFacts(nights(N1, N2, null, null, null, setlist([['Crickets']], [])));
  assert.equal(S.cardScore(card, six, prices).closer, true);
  assert.equal(S.cardScore({ ...card, opener: 'Crickets' }, two, prices).opener, false);
  assert.deepEqual([two.confirmed, two.lastConfirmed, two.segues], [2, 1, 5]);
});

test('a five scores its songs played that night, plus the opener and encore tags when they come in', () => {
  const five = { picks: ['I-Man', 'Aceetobee', 'Home Again', 'Svenghali', 'Crickets'], opener: 'I-Man', encore: 'Home Again' };
  assert.deepEqual(S.fiveScore(five, N2, prices), { points: 2 + 5 + 5 + S.OPENER_BONUS + S.ENCORE_BONUS, hits: ['I-Man', 'Aceetobee', 'Home Again'], opener: true, encore: true });
  assert.deepEqual(S.fiveScore({ ...five, opener: 'Aceetobee', encore: '' }, N2, prices), { points: 12, hits: ['I-Man', 'Aceetobee', 'Home Again'], opener: false, encore: null });
  assert.equal(S.fiveScore(five, null, prices), null);
});

test('boards rank by points, ties share a rank, and a card tie goes to the closer segue guess', () => {
  const facts = S.runFacts(nights(N1));
  const cards = [
    { name: 'Bea', picks: ['Helicopters'], opener: 'Crickets', closer: 'Crickets', segues: 10 },
    { name: 'Al', picks: ['Shelby Rose'], opener: 'Crickets', closer: 'Crickets', segues: 3 },
    { name: 'Cy', picks: ['Svenghali'], opener: 'Crickets', closer: 'Crickets', segues: 0 },
    { name: 'Di', picks: ['Shelby Rose'], opener: 'Crickets', closer: 'Crickets', segues: 3 },
  ];
  assert.deepEqual(S.cardBoard(cards, facts, prices).map((c) => [c.rank, c.name, c.score.points]), [[1, 'Cy', 12], [2, 'Al', 2], [2, 'Di', 2], [4, 'Bea', 1]]);
  const fives = [
    { name: 'Al', player: 'p1', night: '2026-12-15', picks: ['I-Man'], opener: '', encore: '' },
    { name: 'Bea', player: 'p2', night: '2026-12-15', picks: ['Aceetobee'], opener: 'Aceetobee', encore: '' },
  ];
  assert.deepEqual(S.nightBoard(fives, N2, prices).map((f) => [f.rank, f.name, f.score.points]), [[1, 'Bea', 5], [2, 'Al', 2]]);
  assert.deepEqual(S.nightBoard(fives, null, prices).map((f) => [f.rank, f.score]), [[null, null], [null, null]]);
});

test('the run board adds each player’s scored nights under their latest name', () => {
  const n3 = setlist([['Crickets', 'Morph Dusseldorf']], []);
  const fives = [
    { name: 'Al', player: 'p1', night: '2026-12-15', picks: ['I-Man', 'Home Again'], opener: '', encore: 'Home Again' },
    { name: 'Alan', player: 'p1', night: '2026-12-16', picks: ['Morph Dusseldorf'], opener: '', encore: '' },
    { name: 'Bea', player: 'p2', night: '2026-12-15', picks: ['Aceetobee'], opener: '', encore: '' },
    { name: 'Bea', player: 'p2', night: '2026-12-18', picks: ['Svenghali'], opener: '', encore: '' },
  ];
  assert.deepEqual(S.fiveRunBoard(fives, nights(N1, N2, n3), prices).map((r) => [r.rank, r.name, r.points, r.nights, r.best, r.hits]),
    [[1, 'Alan', 22, 2, 12, 3], [2, 'Bea', 5, 1, 5, 1]]);
});

test('badges name the calls that came in, a bust-out caught, and every pick played', () => {
  const five = { picks: ['I-Man', 'Aceetobee'], opener: 'I-Man', encore: '' };
  assert.deepEqual(S.badges(S.fiveScore(five, N2, prices), five.picks, prices), ['Called the opener', '2 for 2']);
  const card = { picks: ['Svenghali', 'Crickets', 'Home Again'], opener: 'Helicopters', closer: 'Crickets', segues: 3 };
  assert.deepEqual(S.badges(S.cardScore(card, S.runFacts(nights(N1)), prices), card.picks, prices), ['Called the opener', 'Caught a bust-out']);
  assert.deepEqual(S.badges(null, [], prices), []);
});

test('a night offers every song no confirmed night before it has played', () => {
  assert.deepEqual(S.pool(prices, nights(N1, N2), 2).map((r) => r.title), ['Morph Dusseldorf']);
  assert.equal(S.pool(prices, nights(N1, N2), 1).length, rows.length - 4);
  assert.equal(S.pool(prices, nights(), 1).length, rows.length);
});

test('the newest scored night’s result finds the reader’s own row and run total, or names who took it', () => {
  const own = (night, name, picks) => ({ night, name, picks, opener: '', encore: '' });
  const [D1, D2] = nights().map((n) => n.date);
  const fives = [{ ...own(D1, 'Owl', ['Helicopters']), player: 'o' }, { ...own(D1, 'Lark', ['Svenghali']), player: 'l' },
    { ...own(D2, 'Owl', ['I-Man', 'Crickets']), player: 'o' }, { ...own(D2, 'Wren', ['Home Again']), player: 'w' }, { ...own(D2, 'Rook', ['Aceetobee']), player: 'r' }];
  const facts = (list, mine) => HUB.fiveResult.facts({ nights: list, fives, prices, mine: new Map(mine.map((f) => [f.night, f])) });
  assert.equal(facts(nights(), [fives[0]]), null);
  const played = facts(nights(N1, N2), [fives[0], fives[2]]);
  assert.deepEqual([played.i, played.row.score.points, played.row.score.hits, played.place, played.total], [1, 2, ['I-Man'], { rank: 3, of: 3 }, { points: 3, rank: 4, of: 4 }]);
  const missed = facts(nights(N1, N2), [fives[1]]);
  assert.deepEqual([missed.i, missed.row, missed.leaders, missed.best], [1, undefined, ['Rook', 'Wren'], 5]);
});
