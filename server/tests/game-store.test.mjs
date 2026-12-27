import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, migrate, migrationFiles, sharedMigration } from '../db.js';
import { createFileGameStore } from '../game/store-file.js';
import { createPgGameStore } from '../game/store-pg.js';

async function withDir(run) {
  const dir = await mkdtemp(join(tmpdir(), 'game-store-'));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

const hash = (c) => c.repeat(64);
const card = (over = {}) => ({ keyHash: hash('a'), name: 'Sam', picks: ['Helicopters', 'Crickets'], opener: 'Helicopters', closer: 'Crickets', segues: 40, ...over });
const tick = () => new Promise((r) => setTimeout(r, 5));

// The store contract both stores share: save (insert, change in place, name taken), mine,
// list oldest first and count, each per run.
async function contract(store) {
  const first = await store.save('run-1', card());
  assert.deepEqual([first.name, first.picks, first.segues], ['Sam', ['Helicopters', 'Crickets'], 40]);
  assert.equal('keyHash' in first, false);
  await tick();
  await store.save('run-1', card({ keyHash: hash('b'), name: 'Alex' }));
  await tick();
  const changed = await store.save('run-1', card({ segues: 12, picks: ['Shelby Rose'] }));
  assert.equal(changed.createdAt, first.createdAt);
  assert.ok(changed.updatedAt > first.updatedAt);
  await assert.rejects(store.save('run-1', card({ keyHash: hash('c'), name: 'sAm' })), (e) => e.code === 'name-taken');
  await store.save('run-2', card({ keyHash: hash('c'), name: 'Sam' }));
  assert.deepEqual((await store.list('run-1')).map((c) => [c.name, c.segues]), [['Sam', 12], ['Alex', 40]]);
  assert.equal(await store.count('run-1'), 2);
  assert.equal(await store.count('run-2'), 1);
  assert.deepEqual((await store.mine('run-1', hash('a'))).picks, ['Shelby Rose']);
  assert.equal(await store.mine('run-1', hash('c')), null);
  assert.ok(!Number.isNaN(Date.parse((await store.mine('run-2', hash('c'))).createdAt)));
}

const NIGHT = { night: '2026-12-14', text: 'Set 1: Helicopters > Crickets', sets: [['Helicopters', 'Crickets']], encore: [], segues: 1 };
const five = (over = {}) => ({ keyHash: hash('a'), name: 'Sam', night: '2026-12-15', picks: ['Shelby Rose', 'I-Man'], opener: 'I-Man', encore: '', ...over });

// Confirmed nights (saved, corrected in place) and Tonight's Five entries (saved, changed in place,
// a name held anywhere in the run by another device refused, listed with a player id and no key).
async function nightsContract(store) {
  await store.save('run-1', card());
  const saved = await store.saveNight('run-1', NIGHT);
  assert.deepEqual([saved.night, saved.sets, saved.segues, 'run' in saved], [NIGHT.night, NIGHT.sets, 1, false]);
  await tick();
  const fixed = await store.saveNight('run-1', { ...NIGHT, sets: [['Helicopters']], segues: 0 });
  assert.ok(fixed.confirmedAt > saved.confirmedAt);
  const counted = { sets: [['Crickets']], encore: [] };
  assert.equal(fixed.counted, null);
  await store.saveNight('run-3', { ...NIGHT, counted });
  assert.deepEqual((await store.saveNight('run-3', NIGHT)).counted, counted);
  // The server's own confirm gives way to a person's, never the other way round.
  assert.equal(await store.saveNight('run-3', { ...NIGHT, auto: true, segues: 9 }), null);
  assert.deepEqual((await store.nights('run-3')).map((n) => [n.segues, n.auto]), [[1, false]]);
  assert.equal((await store.saveNight('run-4', { ...NIGHT, auto: true })).auto, true);
  assert.equal((await store.saveNight('run-4', { ...NIGHT, auto: true, segues: 2 })).segues, 2);
  assert.equal((await store.saveNight('run-4', NIGHT)).auto, false);
  await store.saveNight('run-1', { ...NIGHT, night: '2026-12-15' });
  await store.saveNight('run-2', NIGHT);
  assert.deepEqual((await store.nights('run-1')).map((n) => [n.night, n.segues]), [['2026-12-14', 0], ['2026-12-15', 1]]);

  const first = await store.saveFive('run-1', five());
  assert.deepEqual([first.night, first.name, first.picks, first.opener, 'keyHash' in first], ['2026-12-15', 'Sam', ['Shelby Rose', 'I-Man'], 'I-Man', false]);
  await tick();
  const changed = await store.saveFive('run-1', five({ opener: '', encore: 'Shelby Rose' }));
  assert.equal(changed.createdAt, first.createdAt);
  await store.saveFive('run-1', five({ night: '2026-12-16' }));
  await store.saveFive('run-1', five({ keyHash: hash('b'), name: 'Alex' }));
  await assert.rejects(store.saveFive('run-1', five({ keyHash: hash('c'), name: 'SAM', night: '2026-12-18' })), (e) => e.code === 'name-taken');
  await assert.rejects(store.save('run-1', card({ keyHash: hash('d'), name: 'alex' })), (e) => e.code === 'name-taken');
  await store.saveFive('run-2', five({ keyHash: hash('c'), name: 'Sam' }));
  const all = await store.fives('run-1');
  assert.deepEqual(all.map((f) => [f.night, f.name, f.encore, /^[0-9a-f]{16}$/.test(f.player), 'keyHash' in f]),
    [['2026-12-15', 'Sam', 'Shelby Rose', true, false], ['2026-12-15', 'Alex', '', true, false], ['2026-12-16', 'Sam', '', true, false]]);
  assert.equal(all[0].player, all[2].player);
  assert.notEqual(all[0].player, all[1].player);
  assert.deepEqual((await store.myFives('run-1', hash('a'))).map((f) => f.night), ['2026-12-15', '2026-12-16']);
  assert.deepEqual(await store.fiveCounts('run-1'), { '2026-12-15': 2, '2026-12-16': 1 });
}

const jam = (over = {}) => ({ day: 5, keyHash: hash('a'), name: 'Sam', secs: 2, points: 9, night: true, revealed: true, ...over });

// What a store must have kept of whether the reader asked for the year, over the games jamContract saves on days 5 and 6.
const ASKED = [[5, 'Sam', true], [5, 'Alex', true], [6, 'Sam', false]];
const asked = (rows) => rows.filter((x) => x.day < 7).map((x) => [x.day, x.name, x.revealed]);

// Name That Jam's board: one game per device per day, the first one standing; a name is one device's for
// the day only; listed in the order they came in, with no key and a player id that is the device's for that day only.
async function jamContract(store) {
  const first = await store.saveJam(jam());
  assert.deepEqual({ ...first, player: /^[0-9a-f]{16}$/.test(first.player) }, { name: 'Sam', secs: 2, points: 9, night: true, player: true });
  await tick();
  assert.deepEqual(await store.saveJam(jam({ name: 'Sammy', secs: 1, points: 10 })), first);
  await assert.rejects(store.saveJam(jam({ keyHash: hash('b'), name: 'SAM' })), (e) => e.code === 'name-taken');
  await store.saveJam(jam({ keyHash: hash('b'), name: 'Alex', secs: 0, points: 3, night: true }));
  await store.saveJam(jam({ keyHash: hash('b'), name: 'Sam', day: 6, night: false, points: 4, revealed: false }));
  assert.deepEqual((await store.jams(5)).map((e) => [e.name, e.secs, e.points, e.night]), [['Sam', 2, 9, true], ['Alex', 0, 3, true]]);
  assert.deepEqual((await store.jams(6)).map((e) => e.night), [false], 'a game with no night found says so');
  // Whether the reader asked for the year is kept, and never sent back to any board.
  assert.ok(!JSON.stringify(await store.jams(5)).includes('revealed'));
  assert.deepEqual((await store.jams(6)).map((e) => e.name), ['Sam']);
  assert.deepEqual(await store.jams(7), []);
  const [sam, alex] = await store.jams(5), [alexNext] = await store.jams(6);
  assert.equal(sam.player, first.player);
  assert.equal(new Set([sam.player, alex.player, alexNext.player]).size, 3);
  assert.ok(!JSON.stringify(await store.jams(5)).includes(hash('a')));
  const twice = await Promise.allSettled([store.saveJam(jam({ day: 8 })), store.saveJam(jam({ day: 8 })), store.saveJam(jam({ day: 8, keyHash: hash('c') }))]);
  assert.equal((await store.jams(8)).length, 1, JSON.stringify(twice));
}

// Name That Jam's all-time board, on a store with no games in it yet: totals over every day by device, the newest
// name, the order and its ties, the first 20, and the row of whoever asks. Its days are its own, clear of jamContract's.
async function allTimeContract(store) {
  assert.deepEqual(await store.allTime(hash('a')), { players: 0, entries: [], mine: null });
  const play = async (who, name, day, points) => { await store.saveJam(jam({ keyHash: hash(who), name, day, points })); await tick(); };
  const table = async (who) => { const { players, entries, mine } = await store.allTime(who && hash(who));
    return { players, rows: entries.map((e) => [e.rank, e.name, e.points, e.days].join('|')), mine }; };
  // Two devices go by Sam, on different days, and one of them changes its name.
  await play('a', 'Sam', 105, 4);
  await play('a', 'Sammy', 120, 9);
  await play('b', 'Sam', 106, 5);
  await play('b', 'Sam', 120, 8);
  assert.deepEqual(await table('b'), { players: 2, rows: ['1|Sammy|13|2', '2|Sam|13|2'], mine: { rank: 2, name: 'Sam', points: 13, days: 2 } });
  // Fewer days first on equal points, however late they were reached.
  await play('c', 'Quick', 121, 10);
  await play('c', 'Quick', 122, 3);
  await play('c', 'Quick', 123, 0);
  await play('d', 'Slow', 121, 6);
  await play('d', 'Slow', 122, 7);
  assert.deepEqual((await table()).rows, ['1|Sammy|13|2', '2|Sam|13|2', '3|Slow|13|2', '4|Quick|13|3']);
  // A game worth nothing adds a day and leaves when the total was reached alone.
  for (const who of ['d', 'b', 'a']) await play(who, `Fan ${who}`, 124, 0);
  assert.deepEqual((await table()).rows, ['1|Fan a|13|3', '2|Fan b|13|3', '3|Quick|13|3', '4|Fan d|13|3']);
  // Two devices whose newest names are the same stay two players.
  await play('b', 'Twin', 125, 0);
  await play('a', 'Twin', 126, 0);
  assert.deepEqual((await table()).rows, ['1|Quick|13|3', '2|Fan d|13|3', '3|Twin|13|4', '4|Twin|13|4']);
  // The first 20 only, and the asker's own row wherever it stands; a stranger has none.
  for (let i = 0; i < 20; i++) await store.saveJam(jam({ keyHash: i.toString(16).padStart(64, '0'), name: `Fan ${i}`, day: 130, points: 20 + i }));
  const last = await store.allTime(hash('a')), text = JSON.stringify(last);
  assert.deepEqual([last.players, last.entries.length, last.entries[0].name, last.entries[19].name], [24, 20, 'Fan 19', 'Fan 0']);
  assert.deepEqual(last.mine, { rank: 23, name: 'Twin', points: 13, days: 4 });
  assert.equal((await store.allTime(hash('e'))).mine, null);
  assert.equal((await store.allTime()).mine, null);
  // Nothing on it ties a row to a day, a device or a daily board's player id.
  for (const row of [...last.entries, last.mine]) assert.deepEqual(Object.keys(row), ['rank', 'name', 'points', 'days']);
  const ids = (await Promise.all([120, 124, 126, 130].map((day) => store.jams(day)))).flat().map((e) => e.player);
  for (const hidden of [...ids, hash('a')]) assert.ok(!text.includes(hidden), hidden);
}

// The week's board, on a store with no games in it yet: only its own seven days, each day's points in its place, and
// the all-time board's own order, ties, first 20, asker's row, removals and hidden names.
async function weekContract(store) {
  const WEEK = { from: 101, to: 107 }, NEXT = { from: 108, to: 114 }, _ = null;
  assert.deepEqual(await store.weekTotals(WEEK, hash('a')), { players: 0, entries: [], mine: null });
  const play = async (who, name, day, points) => { const saved = await store.saveJam(jam({ keyHash: hash(who), name, day, points })); await tick(); return saved.player; };
  const rows = async (week) => (await store.weekTotals(week)).entries.map((e) => [e.rank, e.name, e.points, e.days].join('|'));
  // The Sunday before and the Monday after are other weeks'.
  await play('a', 'Before', 100, 10);
  await play('a', 'Sam', 101, 4);
  const sunday = await play('a', 'Sam', 107, 9);
  await play('a', 'After', 108, 7);
  assert.deepEqual(await store.weekTotals(WEEK, hash('a')), { players: 1, entries: [{ rank: 1, name: 'Sam', points: 13, days: 2, each: [4, _, _, _, _, _, 9] }],
    mine: { rank: 1, name: 'Sam', points: 13, days: 2, each: [4, _, _, _, _, _, 9] } });
  assert.deepEqual((await store.weekTotals(NEXT)).entries, [{ rank: 1, name: 'After', points: 7, days: 1, each: [7, _, _, _, _, _, _] }]);
  // On equal points: fewer days, then whoever got there first, a day worth nothing told from one not played.
  await play('c', 'Three days', 101, 10);
  await play('c', 'Three days', 102, 3);
  await play('c', 'Three days', 103, 0);
  await play('b', 'Later', 102, 6);
  await play('b', 'Later', 103, 7);
  assert.deepEqual(await rows(WEEK), ['1|Sam|13|2', '2|Later|13|2', '3|Three days|13|3']);
  assert.deepEqual((await store.weekTotals(WEEK, hash('c'))).mine.each, [10, 3, 0, _, _, _, _]);
  // The same games in the same order on the all-time board, once no other week adds to them.
  const moderate = (action) => store.moderateJam({ day: 107, player: sunday, action });
  for (const day of [100, 108]) await store.moderateJam({ day, player: (await store.jams(day))[0].player, action: 'remove-score' });
  assert.deepEqual((await store.allTime()).entries.map((e) => [e.rank, e.name, e.points, e.days].join('|')), await rows(WEEK));
  assert.deepEqual(await rows(NEXT), []);
  // A score an admin removed leaves its week, and comes back.
  await moderate('remove-score');
  assert.deepEqual(await rows(WEEK), ['1|Later|13|2', '2|Three days|13|3', '3|Sam|4|1']);
  assert.deepEqual((await store.weekTotals(WEEK, hash('a'))).mine.each, [4, _, _, _, _, _, _]);
  await moderate('restore-score');
  await moderate('hide-name');
  assert.deepEqual(await rows(WEEK), ['1|Name hidden|13|2', '2|Later|13|2', '3|Three days|13|3']);
  // The first 20 only, the asker's row wherever it stands, and no id on any row.
  for (let i = 0; i < 20; i++) await store.saveJam(jam({ keyHash: i.toString(16).padStart(64, '0'), name: `Fan ${i}`, day: 105, points: 20 + i }));
  const last = await store.weekTotals(WEEK, hash('c')), text = JSON.stringify(last);
  assert.deepEqual([last.players, last.entries.length, last.mine.rank, (await store.weekTotals(WEEK, hash('e'))).mine], [23, 20, 23, null]);
  for (const row of [...last.entries, last.mine]) assert.deepEqual(Object.keys(row), ['rank', 'name', 'points', 'days', 'each']);
  for (const hidden of [...(await store.jams(105)).map((e) => e.player), sunday, hash('c')]) assert.ok(!text.includes(hidden), hidden);
}

// What an admin does to the boards, on a store with no games in it yet: a removed score leaves every board and number
// and comes back as it was, a hidden name hides on every day with its points kept, a day keeps a flag and a note,
// and each change that changed something is logged once.
async function moderationContract(store) {
  assert.deepEqual([await store.jamDays(), await store.jamLog(), await store.jamDay(5)], [[], [], { flagged: false, note: '', rows: [] }]);
  const play = async (who, name, day, secs, points, night) => { const saved = await store.saveJam(jam({ keyHash: hash(who), name, day, secs, points, night })); await tick(); return saved.player; };
  const sam = await play('a', 'Sam', 5, 1, 10, true), alex = await play('b', 'Alex', 5, 4, 3, false);
  await play('c', 'Pat', 5, 0, 0, false);
  await play('a', 'Sammy', 6, 2, 4, false);
  const act = (action, player = sam, day = 5) => store.moderateJam({ day, player, action });
  const names = async (day) => (await store.jams(day)).map((e) => e.name);
  const totals = async () => (await store.allTime(hash('a'))).entries.map((e) => [e.name, e.points, e.days].join('|'));
  const numbers = async (day) => (await store.jamDays()).find((d) => d.day === day);
  const full = { day: 5, players: 3, removed: 0, named: 2, bestSecs: 1, meanSecs: 2.5, nights: 1, bestPoints: 10, meanPoints: 13 / 3, flagged: false, note: '' };
  assert.deepEqual((await store.jamDays()).map((d) => d.day), [6, 5]);
  const { meanPoints, ...counted } = await numbers(5), { meanPoints: expected, ...rest } = full;
  assert.deepEqual(counted, rest);
  assert.ok(Math.abs(meanPoints - expected) < 1e-9);

  // Removed: off the day's board, the all-time one and the numbers, and not put back by sending the game again.
  assert.equal(await act('remove-score'), true);
  assert.equal(await act('remove-score'), false);
  assert.deepEqual([await names(5), await totals()], [['Alex', 'Pat'], ['Sammy|4|1', 'Alex|3|1', 'Pat|0|1']]);
  assert.deepEqual(await numbers(5), { ...full, players: 2, removed: 1, named: 1, bestSecs: 4, meanSecs: 4, nights: 0, bestPoints: 3, meanPoints: 1.5 });
  await store.saveJam(jam({ name: 'Again', points: 10 }));
  await assert.rejects(store.saveJam(jam({ keyHash: hash('d'), name: 'sam' })), (e) => e.code === 'name-taken');
  assert.deepEqual(await names(5), ['Alex', 'Pat']);
  assert.deepEqual((await store.jamDay(5)).rows.map((r) => [r.name, r.points, r.removed, r.hidden]), [['Sam', 10, true, false], ['Alex', 3, false, false], ['Pat', 0, false, false]]);
  // Restored: as it was, in its old place.
  assert.equal(await act('restore-score'), true);
  assert.equal(await act('restore-score'), false);
  assert.deepEqual([await names(5), await totals()], [['Sam', 'Alex', 'Pat'], ['Sammy|14|2', 'Alex|3|1', 'Pat|0|1']]);

  // A day whose every score is removed is still listed.
  await act('remove-score', (await store.jams(6))[0].player, 6);
  assert.deepEqual(await numbers(6), { day: 6, players: 0, removed: 1, named: 0, bestSecs: null, meanSecs: null, nights: 0, bestPoints: null, meanPoints: null, flagged: false, note: '' });
  await act('restore-score', (await store.jamDay(6)).rows[0].player, 6);

  // Hidden: a stand-in on every day and all time, the games and points kept, and the player's own save still theirs.
  assert.equal(await act('hide-name'), true);
  assert.equal(await act('hide-name'), false);
  assert.deepEqual([await names(5), await names(6), await totals()], [['Name hidden', 'Alex', 'Pat'], ['Name hidden'], ['Name hidden|14|2', 'Alex|3|1', 'Pat|0|1']]);
  assert.equal((await store.allTime(hash('a'))).mine.name, 'Name hidden');
  assert.deepEqual(Object.keys((await store.jams(5))[0]).sort(), ['name', 'night', 'player', 'points', 'secs']);
  assert.equal((await store.saveJam(jam())).name, 'Sam');
  assert.deepEqual((await store.jamDay(6)).rows.map((r) => [r.name, r.hidden]), [['Sammy', true]]);
  assert.equal(await act('show-name'), true);
  assert.equal(await act('show-name'), false);
  assert.deepEqual(await names(6), ['Sammy']);

  // A player is one day's: their id on another day is no row at all.
  assert.equal(await act('remove-score', alex, 6), null);

  // A flag and a note, kept in place, on a day with games or with none.
  const noted = (day, flagged, note) => store.noteJamDay({ day, flagged, note });
  assert.equal(await noted(9, false, ''), false);
  assert.equal(await noted(9, true, 'the tape cut out'), true);
  assert.equal(await noted(9, true, 'the tape cut out'), false);
  assert.equal(await noted(5, false, "O'Brien'; --"), true);
  assert.deepEqual((await store.jamDays()).map((d) => [d.day, d.players, d.flagged, d.note]), [[9, 0, true, 'the tape cut out'], [6, 1, false, ''], [5, 3, false, "O'Brien'; --"]]);
  assert.equal(await noted(9, false, ''), true);
  assert.deepEqual(await store.jamDay(9), { flagged: false, note: '', rows: [] });

  const log = await store.jamLog();
  assert.deepEqual(log.map((e) => [e.action, e.day, e.name]), [['note-day', 9, null], ['note-day', 5, null], ['note-day', 9, null], ['show-name', 5, 'Sam'], ['hide-name', 5, 'Sam'],
    ['restore-score', 6, 'Sammy'], ['remove-score', 6, 'Sammy'], ['restore-score', 5, 'Sam'], ['remove-score', 5, 'Sam']]);
  assert.deepEqual([log.at(-1).actor, log.at(-1).detail, Number.isNaN(Date.parse(log.at(-1).at))], ['admin', { secs: 1, points: 10, night: true }, false]);
  assert.deepEqual(log[2].detail, { flagged: true, note: 'the tape cut out' });
  assert.deepEqual((await store.jamLog(6)).map((e) => e.action), ['restore-score', 'remove-score']);
  const shown = JSON.stringify([log, await store.jamDays(), await store.jamDay(5)]);
  for (const who of ['a', 'b', 'c']) assert.ok(!shown.includes(hash(who)));
  // Two removals at once are one change.
  assert.deepEqual((await Promise.all([act('remove-score'), act('remove-score')])).sort(), [false, true]);
}

// A day's steps are numbers that go up, side by side with the boards and never on them.
async function stepsContract(store) {
  assert.deepEqual(await store.jamSteps(), []);
  await Promise.all([[15, 'opened'], [15, 'opened'], [15, 'heard'], [16, 'opened']].map(([day, step]) => store.countJamStep(day, step)));
  const counted = [{ day: 15, step: 'heard', reached: 1 }, { day: 15, step: 'opened', reached: 2 }];
  assert.deepEqual(await store.jamSteps(15), counted);
  assert.deepEqual(await store.jamSteps(), [...counted, { day: 16, step: 'opened', reached: 1 }]);
  assert.deepEqual([await store.jams(15), await store.jamDays()], [[], []]);
}

// A mark is one per day, take and start, the last one made; another take's or start's stands beside it.
async function marksContract(store) {
  const [one, two] = ['1'.repeat(16), '2'.repeat(16)], put = (day, take, verdict, note = '', start = 100) => store.markJam({ day, take, start, verdict, note });
  assert.deepEqual(await store.jamMarks(1, 99), []);
  await put(20, one, 'fine');
  await put(20, one, 'too-hard', "O'Brien'; --");
  await put(20, two, 'too-easy');
  await put(20, two, 'fine', '', 0);
  await put(21, one, '', 'a note alone');
  await store.startJamMark({ day: 20, take: one, start: 7 }); // it has its start already
  const marks = (await store.jamMarks(20, 21)).sort((a, b) => a.day - b.day || (a.take < b.take ? -1 : a.take > b.take ? 1 : b.start - a.start));
  assert.deepEqual(marks, [{ day: 20, take: one, start: 100, verdict: 'too-hard', note: "O'Brien'; --" }, { day: 20, take: two, start: 100, verdict: 'too-easy', note: '' },
    { day: 20, take: two, start: 0, verdict: 'fine', note: '' }, { day: 21, take: one, start: 100, verdict: '', note: 'a note alone' }]);
  assert.equal((await store.jamMarks(21, 30)).length, 1);
  assert.deepEqual([await store.jamDays(), await store.jamLog()], [[], []]);
}

// A pick is one per day and take, the last one made; one taken off is kept as neither a start nor another jam.
async function picksContract(store) {
  const [one, two] = ['1'.repeat(16), '2'.repeat(16)], put = (day, take, start, otherJam = false) => store.pickJam({ day, take, start, otherJam });
  assert.deepEqual(await store.jamPicks(1, 99), []);
  await put(20, one, 100);
  await put(20, one, 372);
  await put(20, two, null, true);
  await put(21, one, 0);
  await put(21, one, null);
  const picks = (await store.jamPicks(20, 21)).sort((a, b) => a.day - b.day || (a.take < b.take ? -1 : 1));
  assert.deepEqual(picks, [{ day: 20, take: one, start: 372, otherJam: false }, { day: 20, take: two, start: null, otherJam: true }, { day: 21, take: one, start: null, otherJam: false }]);
  assert.equal((await store.jamPicks(21, 30)).length, 1);
  assert.deepEqual([await store.jamMarks(1, 99), await store.jamDays(), await store.jamLog()], [[], [], []]);
}

test('the file store keeps the clip starts an admin picks', async () => {
  await withDir((dir) => picksContract(createFileGameStore({ dir })));
});

test('on a real Postgres an admin’s picks are kept, and only real ones', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_picks_test', async (db) => {
  await migrate(db);
  await migrate(db);
  await picksContract(createPgGameStore(db));
  await assert.rejects(db.query("INSERT INTO game_jam_picks (day, take, start_secs) VALUES (1, '2001-11-02#5', 10)"), /check constraint/);
  await assert.rejects(db.query('INSERT INTO game_jam_picks (day, take, start_secs, other_jam) VALUES (1, $1, 10, true)', ['1'.repeat(16)]), /check constraint/);
}));

test('the file store keeps an admin’s marks on the days to come', async () => {
  await withDir((dir) => marksContract(createFileGameStore({ dir })));
});

test('the file store gives a mark saved before starts were kept its start, once, and loses nothing of it', async () => {
  await withDir(async (dir) => {
    const old = { day: 20, take: '1'.repeat(16), verdict: 'fine', note: 'kept' };
    await writeFile(join(dir, 'game.ndjson'), `${JSON.stringify({ event: 'mark', mark: old })}\n`);
    const store = createFileGameStore({ dir });
    assert.deepEqual(await store.jamMarks(1, 99), [{ ...old, start: null }]);
    await store.startJamMark({ ...old, start: 100 });
    await store.startJamMark({ ...old, start: 200 });
    assert.deepEqual(await createFileGameStore({ dir }).jamMarks(1, 99), [{ ...old, start: 100 }]);
  });
});

test('on a real Postgres the marks saved before starts were kept are all still there, each for the start its day had then', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_old_marks_test', async (db) => {
  const files = migrationFiles(), upTo = files.findIndex((f) => f.name.startsWith('011')), take = '1'.repeat(16), store = createPgGameStore(db);
  await migrate(db, files.slice(0, upTo));
  const add = (day, at) => db.query("INSERT INTO game_jam_marks (day, take, verdict, note, marked_at) VALUES ($1, $2, 'fine', 'kept', $3)", [day, take, at]);
  await add(18, '2026-12-25T23:00:00Z');
  await add(19, '2026-12-26T03:00:00Z');
  await add(40, '2026-12-26T03:00:00Z');
  await migrate(db);
  await store.startJamMark({ day: 18, take, start: 100 });
  await store.markJam({ day: 18, take, start: 557, verdict: 'too-hard', note: '' });
  await migrate(db);
  const was = { take, verdict: 'fine', note: 'kept' };
  assert.deepEqual((await store.jamMarks(1, 99)).sort((a, b) => a.day - b.day || a.start - b.start), [{ day: 18, ...was, start: 100 },
    { day: 18, take, start: 557, verdict: 'too-hard', note: '' }, { day: 19, ...was, start: 561 }, { day: 40, ...was, start: null }]);
}));

test('on a real Postgres an admin’s marks are kept, and only real ones', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_marks_test', async (db) => {
  await migrate(db);
  await migrate(db);
  await marksContract(createPgGameStore(db));
  await assert.rejects(db.query("INSERT INTO game_jam_marks (day, take, verdict) VALUES (1, '2001-11-02#5', 'fine')"), /check constraint/);
  await assert.rejects(db.query("INSERT INTO game_jam_marks (day, take, verdict) VALUES (1, $1, 'great')", ['1'.repeat(16)]), /check constraint/);
}));

test('the file store counts the steps of a day’s game', async () => {
  await withDir((dir) => stepsContract(createFileGameStore({ dir })));
});

test('on a real Postgres the steps of a day’s game are counted, in a table with room for nothing else', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_steps_test', async (db) => {
  await migrate(db);
  await migrate(db);
  await stepsContract(createPgGameStore(db));
  const { rows } = await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'game_jam_steps' ORDER BY ordinal_position");
  assert.deepEqual(rows.map((r) => r.column_name), ['day', 'step', 'reached']);
}));

test('the file store lets an admin look after Name That Jam’s boards, and keeps it for a fresh instance', async () => {
  await withDir(async (dir) => {
    await moderationContract(createFileGameStore({ dir }));
    assert.deepEqual((await createFileGameStore({ dir }).jams(5)).map((e) => e.name), ['Alex', 'Pat']);
  });
});

test('the file store adds up Name That Jam’s all-time board', async () => {
  await withDir((dir) => allTimeContract(createFileGameStore({ dir })));
});

test('the file store adds up Call the Jam’s week', async () => {
  await withDir((dir) => weekContract(createFileGameStore({ dir })));
});

test('on a real Postgres a week of Call the Jam adds up the same', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_week_test', async (db) => {
  await migrate(db);
  await weekContract(createPgGameStore(db));
}));

test('the Postgres store asks for the all-time board with the key hash as a parameter, and sends back no hash', async () => {
  const calls = [], row = (rank, c) => ({ rank, players: 40, name: `Fan ${c}`, points: 9, days: 2, keyHash: hash(c) });
  const store = createPgGameStore({ async query(text, params) { calls.push({ text, params }); return { rows: [row(1, 'a'), row(33, 'b')] }; } });
  const got = await store.allTime(hash('b'));
  assert.deepEqual(got, { players: 40, entries: [{ rank: 1, name: 'Fan a', points: 9, days: 2 }], mine: { rank: 33, name: 'Fan b', points: 9, days: 2 } });
  assert.deepEqual(calls[0].params, [20, hash('b')]);
  assert.ok(!calls[0].text.includes(hash('b')));
});

test('the file store keeps Name That Jam’s board', async () => {
  await withDir(async (dir) => {
    await jamContract(createFileGameStore({ dir }));
    const lines = (await readFile(join(dir, 'game.ndjson'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(asked(lines.filter((x) => x.event === 'jam').map((x) => x.jam)), ASKED);
  });
});

// game_jams as the Postgres store's own statements see it: its two unique indexes, and the columns they name.
function jamTable() {
  let rows = [];
  const shown = ({ name, secs, points, night, keyHash }) => ({ name, secs, points, night, keyHash });
  return {
    rows: () => rows,
    async query(text, [day, keyHash, name, secs, points, night, revealed]) {
      const here = rows.filter((x) => x.day === day);
      if (!/INSERT INTO game_jams/.test(text)) return { rows: here.filter((x) => !keyHash || x.keyHash === keyHash).map(shown) };
      if (here.some((x) => x.keyHash === keyHash || x.name.toLowerCase() === name.toLowerCase())) return { rows: [] };
      rows = [...rows, { day, keyHash, name, secs, points, night, revealed }];
      return { rows: rows.slice(-1).map(shown) };
    },
  };
}

test('the Postgres store keeps Name That Jam’s board', async () => {
  const table = jamTable();
  await jamContract(createPgGameStore(table));
  assert.deepEqual(asked(table.rows()), ASKED);
});

test('the file store keeps the game store contract', async () => {
  await withDir((dir) => contract(createFileGameStore({ dir })));
});

test('the file store keeps nights and fives', async () => {
  await withDir((dir) => nightsContract(createFileGameStore({ dir })));
});

test('the file store skips a torn last line and survives a fresh instance', async () => {
  await withDir(async (dir) => {
    await createFileGameStore({ dir }).save('run-1', card());
    await appendFile(join(dir, 'game.ndjson'), '{"event":"card","card":');
    const again = createFileGameStore({ dir });
    assert.deepEqual((await again.list('run-1')).map((c) => c.name), ['Sam']);
  });
});

test('two saves at once with one name: exactly one gets it', async () => {
  await withDir(async (dir) => {
    const store = createFileGameStore({ dir });
    const results = await Promise.allSettled([store.save('r', card()), store.save('r', card({ keyHash: hash('b') }))]);
    assert.deepEqual(results.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(await store.count('r'), 1);
  });
});

test('the Postgres store sends every value as a parameter and maps a taken name', async () => {
  const calls = [];
  const db = {
    async query(text, params) {
      calls.push({ text, params });
      if (/INSERT INTO game_cards/.test(text)) {
        if (params[2] === 'Taken') throw Object.assign(new Error('duplicate'), { code: '23505', constraint: 'idx_game_cards_run_name' });
        return { rows: [{ name: params[2], picks: JSON.parse(params[3]), opener: params[4], closer: params[5], segues: params[6], createdAt: new Date(0), updatedAt: new Date(0) }] };
      }
      if (/count\(\*\)/.test(text)) return { rows: [{ n: 3 }] };
      return { rows: [] };
    },
  };
  const store = createPgGameStore(db);
  const saved = await store.save('run-1', card({ name: "O'Brien'; --" }));
  assert.equal(saved.createdAt, new Date(0).toISOString());
  assert.equal(saved.name, "O'Brien'; --");
  await assert.rejects(store.save('run-1', card({ name: 'Taken' })), (e) => e.code === 'name-taken');
  assert.equal(await store.count('run-1'), 3);
  assert.equal(await store.mine('run-1', hash('a')), null);
  for (const { text } of calls) assert.ok(!text.includes("O'Brien") && !text.includes(hash('a')) && !text.includes('run-1'), text);
});

test('the Postgres store refuses a five whose name another device holds, and maps a racing one', async () => {
  const db = {
    async query(text, params) {
      if (!/INSERT INTO game_fives/.test(text)) return { rows: [] };
      if (params[3] === 'Racer') throw Object.assign(new Error('duplicate'), { code: '23505', constraint: 'idx_game_fives_run_night_name' });
      if (params[3] === 'Held') return { rows: [] };
      return { rows: [{ night: params[1], name: params[3], picks: JSON.parse(params[4]), opener: params[5], encore: params[6], createdAt: new Date(0), updatedAt: new Date(0) }] };
    },
  };
  const store = createPgGameStore(db);
  assert.deepEqual((await store.saveFive('run-1', five())).picks, ['Shelby Rose', 'I-Man']);
  await assert.rejects(store.saveFive('run-1', five({ name: 'Held' })), (e) => e.code === 'name-taken');
  await assert.rejects(store.saveFive('run-1', five({ name: 'Racer' })), (e) => e.code === 'name-taken');
});

test('the Postgres store passes on any other database failure', async () => {
  const db = { async query() { throw Object.assign(new Error('other unique'), { code: '23505', constraint: 'game_cards_pkey' }); } };
  await assert.rejects(createPgGameStore(db).save('run-1', card()), /other unique/);
});

test('a shared migration runs once for every store at once, and is tried again after a failure', async () => {
  let runs = 0, fail = true;
  const db = { async query() { runs++; if (fail) throw new Error('down'); return { rows: [] }; } };
  const prepare = sharedMigration(db, [{ name: '001.sql', sql: 'select 1' }]);
  await assert.rejects(Promise.all([prepare(), prepare()]), /001\.sql failed: down/);
  assert.equal(runs, 1);
  fail = false;
  await Promise.all([prepare(), prepare(), prepare()]);
  assert.equal(runs, 2);
});

// Against a real Postgres only when one is offered (TEST_DATABASE_URL): CI has none, so
// this is skipped there. Each run works in its own schema and drops it afterwards.
async function withSchema(name, run) {
  const schema = `${name}_${process.pid}`;
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const admin = createDb(process.env.TEST_DATABASE_URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  const db = createDb(url.toString());
  try {
    await run(db);
  } finally {
    await db.close();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.close();
  }
}

test('on a real Postgres the game migration is idempotent, its constraints hold, and the store keeps its contract', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_test', async (db) => {
  await migrate(db);
  await migrate(db);
  await allTimeContract(createPgGameStore(db));
  await contract(createPgGameStore(db));
  await nightsContract(createPgGameStore(db));
  await jamContract(createPgGameStore(db));
  await assert.rejects(db.query("INSERT INTO game_jams (day, key_hash, name, secs, points) VALUES (1, 'nothex', 'n', 1, 5)"), /check constraint/);
  await assert.rejects(db.query("INSERT INTO game_fives (run, night, key_hash, name, picks) VALUES ('r', 'monday', $1, 'n', '[]')", ['e'.repeat(64)]), /check constraint/);
  await assert.rejects(db.query("INSERT INTO game_nights (run, night, text, sets, encore, segues) VALUES ('r', '2026-12-14', '', '{}', '[]', 0)"), /check constraint/);
  await assert.rejects(db.query("INSERT INTO game_cards (run, key_hash, name, picks, opener, closer, segues) VALUES ('r', 'nothex', 'n', '[]', 'a', 'b', 1)"), /check constraint/);
  await assert.rejects(db.query(`INSERT INTO game_cards (run, key_hash, name, picks, opener, closer, segues) VALUES ('r', '${'d'.repeat(64)}', 'n', '[]', 'a', 'b', -1)`), /check constraint/);
}));

test('on a real Postgres an admin looks after Name That Jam’s boards', { skip: !process.env.TEST_DATABASE_URL }, () => withSchema('game_admin_test', async (db) => {
  await migrate(db);
  await moderationContract(createPgGameStore(db));
}));
