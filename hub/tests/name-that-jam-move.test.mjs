// Moving Call the Jam between devices (modules/name-that-jam-move.js): the code round-trips what a browser holds, a
// damaged one is refused, and two devices' games come together with the better day kept and nothing lost unasked.
// Every key here is a made-up placeholder.
// Usage: node --test tests/name-that-jam-move.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub } from './derived-harness.mjs';

const HUB = loadHub(['name-that-jam-game.js', 'name-that-jam-rows.js', 'name-that-jam-move.js']);
const M = HUB.jamMove, G = HUB.jamGame;
const FAKE_A = 'FAKE-KEY-A'.padEnd(43, '0'), FAKE_B = 'FAKE-KEY-B'.padEnd(43, '0');
const NIGHT = '2003-04-03';
const won = (secs, more = {}) => ({ h: secs, g: [[secs, 'A song']], r: 'won', ...more });
const lost = (more = {}) => ({ h: 16, g: [[16, 'Another song']], r: 'lost', ...more });
const record = (days = {}) => G.readRecord(JSON.stringify({ days }));
const hold = ({ key = FAKE_A, name = '', day = null, live, past } = {}) => ({ key, board: HUB.jamRows.readKept(JSON.stringify({ name, day, player: name && 'p1', auto: name ? true : null })), live: record(live), past: record(past) });

test('the code carries the key, the board name and both sets of games, and reads back as they were', () => {
  const from = hold({ name: 'Zoë 🎵', day: 12, live: { 3: won(2), 4: lost(), 15: won(4, { night: NIGHT, right: true, shown: true }), 16: { h: 0, g: [], r: '', shown: true } }, past: { 5: won(1), 17: won(1, { skip: true }) } });
  const code = M.pack(from);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(M.unpack(code), from);
  for (const text of [code, `  ${code}\n`, `https://example.test/${M.MARK}${code}`]) assert.equal(M.codeIn(text), code);
});

test('a code cut short, made up or without a proper key is refused, and what is not a game is dropped', () => {
  const code = M.pack(hold({ live: { 3: won(2) } }));
  for (const bad of ['', 'nonsense', '%%%', code.slice(0, -8), code.slice(5), M.pack(hold({ key: 'short' }))]) assert.equal(M.unpack(bad), null, bad.slice(0, 8));
  const odd = M.unpack(M.pack({ ...hold({ name: 'N'.repeat(60) }), live: { days: { 3: won(2), 4: { h: 3, g: [] }, x: won(1) } } }));
  assert.deepEqual(Object.keys(odd.live.days), ['3']);
  assert.equal(odd.board.name.length, 24);
});

test('the better game of a day: the higher score, a finished one over one that has scored no more, one carried further', () => {
  const pick = (a, b, day) => { const [x, y] = [record({ 1: a }).days[1], record({ 1: b }).days[1]], one = M.better(x, y, day), two = M.better(y, x, day);
    assert.equal(one && JSON.stringify(one), two && JSON.stringify(two), 'the order of the two changed the answer');
    return one === null ? null : JSON.stringify(one) === JSON.stringify(x) ? 'a' : 'b'; };
  assert.equal(pick(won(1), won(4), 3), 'a');
  assert.equal(pick(lost(), won(16), 3), 'b');
  assert.equal(pick(won(1, { night: NIGHT }), won(2, { night: NIGHT, right: true }), 15), 'b');
  assert.equal(pick(lost(), { h: 1, g: [], r: '' }, 3), 'a', 'a day over is not opened again');
  assert.equal(pick({ h: 2, g: [[1, 'X']], r: '' }, { h: 1, g: [[1, 'X']], r: '' }, 3), 'a');
  // Not plain: level scores that went differently, a finished one behind one still open, two open games that part ways.
  assert.equal(pick(won(4, { skip: true }), lost({ night: NIGHT, right: true }), 15), null);
  assert.equal(pick(lost({ skip: true }), won(1), 15), null);
  assert.equal(pick({ h: 1, g: [[1, 'X']], r: '' }, { h: 1, g: [[1, 'Y']], r: '' }, 3), null);
});

test('together the two have every day either had, the better of each, and only the unclear ones are asked about', () => {
  const mine = hold({ key: null, live: { 1: won(1), 2: lost(), 13: { h: 1, g: [[1, 'X']], r: '' } }, past: { 4: won(8) } });
  const theirs = hold({ live: { 2: won(2), 3: won(4), 13: { h: 1, g: [[1, 'Y']], r: '' } }, past: { 5: won(1) } });
  const q = M.questions(mine, theirs);
  assert.deepEqual([q.player, q.days.map((d) => d.id)], [false, ['live-13']]);
  const both = M.merge(mine, theirs, { days: { 'live-13': 'theirs' } });
  assert.deepEqual(both.live, record({ 1: won(1), 2: won(2), 3: won(4), 13: { h: 1, g: [[1, 'Y']], r: '' } }));
  assert.deepEqual(Object.keys(both.past.days), ['4', '5']);
  assert.equal(M.merge(mine, theirs, { days: { 'live-13': 'mine' } }).live.days[13].g[0][1], 'X');
  assert.equal(both.key, FAKE_A);
  assert.equal(M.lost(mine, theirs), 3, 'days 1 and 13 and past jam 4');
});

test('a key that has been on a board is never dropped unasked', () => {
  const A = (more) => hold({ key: FAKE_A, ...more }), B = (more) => hold({ key: FAKE_B, ...more });
  assert.equal(M.playerSide(A(), B()), 'theirs');
  assert.equal(M.playerSide(A(), B({ name: 'Sam' })), 'theirs');
  assert.equal(M.playerSide(A({ name: 'Pat' }), B()), 'mine');
  assert.equal(M.playerSide(A({ name: 'Pat' }), B({ name: 'Sam' })), null);
  assert.equal(M.questions(A({ name: 'Pat' }), B({ name: 'Sam' })).player, true);
  assert.equal(M.merge(A({ name: 'Pat' }), B({ name: 'Sam' }), { player: 'mine' }).key, FAKE_A);
  assert.equal(M.merge(A({ name: 'Pat', day: 9 }), A({ name: 'Patty', day: 12 })).board.name, 'Patty', 'one player: the name used last');
});

test('taking the moved games in place of its own drops a board player unless the link carries that same one', () => {
  const pat = hold({ key: FAKE_A, name: 'Pat' });
  assert.equal(M.dropsPlayer(pat, hold({ key: FAKE_B })), true, 'another key, never on a board');
  assert.equal(M.dropsPlayer(pat, hold({ key: FAKE_B, name: 'Pat' })), true, 'another player of the same name');
  assert.equal(M.dropsPlayer(pat, hold({ key: FAKE_A })), true, 'a link made before the name was given');
  assert.equal(M.dropsPlayer(pat, hold({ key: FAKE_A, name: 'Patty' })), true, 'one player under another name');
  assert.equal(M.dropsPlayer(pat, hold({ key: FAKE_A, name: 'Pat' })), false);
  assert.equal(M.dropsPlayer(hold({ key: FAKE_A }), hold({ key: FAKE_B, name: 'Sam' })), false, 'no name here to lose');
});

test('a device with nothing of its own is told from one with a game or a name, and a move that adds nothing from one that does', () => {
  assert.equal(M.isEmpty(hold({ key: null })), true);
  assert.equal(M.isEmpty(hold({ past: { 4: won(1) } })), false);
  assert.equal(M.isEmpty(hold({ name: 'Pat' })), false);
  const mine = hold({ name: 'Pat', live: { 1: won(1), 2: won(1) } });
  assert.equal(M.adds(mine, hold({ name: 'Pat', live: { 1: won(4) } })), false);
  assert.equal(M.adds(mine, hold({ name: 'Pat', live: { 3: won(4) } })), true);
});
