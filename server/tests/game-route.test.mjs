import test from 'node:test';
import assert from 'node:assert/strict';
import { withGameApp } from './helpers.mjs';
import { SIXER, PICKS } from '../game/run.js';
import { hashKey } from '../game/route.js';

const SONGS = ['Basis for a Day', 'Helicopters', 'Spacebirdmatingcall', 'Shelby Rose', 'Crickets', 'I-Man', 'Morph Dusseldorf',
  'Above the Waves', 'Mindless Dribble', 'Confrontation', 'Home Again', 'Aceetobee', 'Story of the World', 'Svenghali'];
const KEY_A = 'a'.repeat(43);
const KEY_B = 'b'.repeat(43);
const CARD = { key: KEY_A, name: 'Sam', picks: SONGS.slice(0, PICKS), opener: 'Helicopters', closer: 'Basis for a Day', segues: 41 };
const ROOMY = { card: { limit: 100, windowMs: 60_000 }, mine: { limit: 100, windowMs: 60_000 }, state: { limit: 100, windowMs: 60_000 } };
const BEFORE = Date.parse(SIXER.locksAt) - 60_000;
const AFTER = Date.parse(SIXER.locksAt);

// A clock the test can move, the way the run's start arrives while the server keeps running.
function clock(at) {
  const c = { at, now: () => c.at };
  return c;
}
const send = (base, path, body, headers = { 'content-type': 'application/json' }) =>
  fetch(`${base}/api/game/sixer${path}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
// `app.set('trust proxy', 1)` trusts exactly this one hop, so this header stands in for a
// different client address the way Railway's edge would report one.
const sendFrom = (base, path, body, ip) => send(base, path, body, { 'content-type': 'application/json', 'x-forwarded-for': ip });
const state = async (base) => (await fetch(`${base}/api/game/sixer`)).json();
const open = (extra = {}) => ({ songs: new Set(SONGS), rateLimits: ROOMY, now: clock(BEFORE).now, ...extra });
const KEYS = Array.from({ length: 30 }, (_, i) => `k${i}`.padEnd(40, String.fromCharCode(97 + (i % 26))));

test('a card is saved before the reply, keeps only the key hash, and is the device’s own card', async () => {
  await withGameApp(open(), async ({ base, store }) => {
    const res = await send(base, '/card', CARD);
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.deepEqual([data.name, data.picks, data.opener, data.closer, data.segues], [CARD.name, CARD.picks, CARD.opener, CARD.closer, CARD.segues]);
    assert.equal('key' in data || 'keyHash' in data, false);
    const mine = await (await send(base, '/mine', { key: KEY_A })).json();
    assert.equal(mine.data.name, 'Sam');
    assert.equal((await (await send(base, '/mine', { key: KEY_B })).json()).data, null);
    assert.deepEqual(await store.mine(SIXER.id, hashKey(KEY_A)), mine.data);
  });
});

test('saving again from the same device changes the card in place', async () => {
  await withGameApp(open(), async ({ base }) => {
    await send(base, '/card', CARD);
    const res = await send(base, '/card', { ...CARD, name: 'Sammy', picks: SONGS.slice(2, 2 + PICKS), segues: 12 });
    assert.equal(res.status, 201);
    assert.equal((await state(base)).data.entries, 1);
    const mine = (await (await send(base, '/mine', { key: KEY_A })).json()).data;
    assert.deepEqual([mine.name, mine.picks[0], mine.segues], ['Sammy', SONGS[2], 12]);
  });
});

test('before the lock the state counts cards but shows none of them', async () => {
  await withGameApp(open(), async ({ base }) => {
    await send(base, '/card', CARD);
    await send(base, '/card', { ...CARD, key: KEY_B, name: 'Alex' });
    const s = await state(base);
    assert.equal(s.success, true);
    assert.deepEqual([s.data.locked, s.data.entries, s.data.cards], [false, 2, []]);
    assert.deepEqual([s.data.run.id, s.data.run.locksAt, s.data.run.picks, s.data.run.nights.length], [SIXER.id, SIXER.locksAt, PICKS, 6]);
  });
});

test('at the published start the server locks every card and makes them public', async () => {
  const c = clock(BEFORE);
  await withGameApp(open({ now: c.now }), async ({ base }) => {
    await send(base, '/card', CARD);
    c.at = AFTER;
    assert.equal((await send(base, '/card', { ...CARD, segues: 3 })).status, 423);
    assert.equal((await send(base, '/card', { ...CARD, key: KEY_B, name: 'Alex' })).status, 423);
    const s = await state(base);
    assert.deepEqual([s.data.locked, s.data.entries], [true, 1]);
    assert.deepEqual(s.data.cards.map((x) => [x.name, x.segues]), [['Sam', 41]]);
    assert.equal(JSON.stringify(s).includes(hashKey(KEY_A)), false);
  });
});

test('a name another device plays as is refused 409, whatever its case', async () => {
  await withGameApp(open(), async ({ base }) => {
    await send(base, '/card', CARD);
    const res = await send(base, '/card', { ...CARD, key: KEY_B, name: 'SAM' });
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /^name:/);
    assert.equal((await state(base)).data.entries, 1);
  });
});

test('invalid cards are refused 400 and nothing is stored', async () => {
  await withGameApp(open(), async ({ base }) => {
    const bad = [
      {},
      { ...CARD, key: 'short' },
      { ...CARD, name: 'S' },
      { ...CARD, name: 'n'.repeat(25) },
      { ...CARD, name: '<b>Sam</b>' },
      { ...CARD, picks: SONGS.slice(0, PICKS - 1) },
      { ...CARD, picks: [...SONGS.slice(0, PICKS - 1), SONGS[0]] },
      { ...CARD, picks: [...SONGS.slice(0, PICKS - 1), 'Not a Song'] },
      { ...CARD, opener: 'Not a Song' },
      { ...CARD, closer: '' },
      { ...CARD, segues: -1 },
      { ...CARD, segues: 2.5 },
      { ...CARD, segues: '41' },
    ];
    for (const body of bad) {
      const res = await send(base, '/card', body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 90));
      assert.equal((await res.json()).success, false);
    }
    assert.equal((await send(base, '/card', '{not json')).status, 400);
    assert.equal((await send(base, '/card', JSON.stringify(CARD), { 'content-type': 'text/plain' })).status, 400);
    assert.equal((await send(base, '/mine', { key: 'nope' })).status, 400);
    assert.equal((await send(base, '/card', { ...CARD, name: 'x'.repeat(10_000) })).status, 413);
    assert.equal((await state(base)).data.entries, 0);
  });
});

test('a filled honeypot is answered as a success but nothing is stored', async () => {
  await withGameApp(open(), async ({ base }) => {
    const res = await send(base, '/card', { ...CARD, website: 'http://spam.test' });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { success: true });
    assert.equal((await state(base)).data.entries, 0);
  });
});

test('each route is rate-limited per client address', async () => {
  const tight = { card: { limit: 2, windowMs: 60_000 }, mine: { limit: 1, windowMs: 60_000 }, state: { limit: 1, windowMs: 60_000 } };
  await withGameApp(open({ rateLimits: tight }), async ({ base }) => {
    assert.equal((await send(base, '/card', CARD)).status, 201);
    assert.equal((await send(base, '/card', { ...CARD, segues: 'x' })).status, 400);
    const third = await send(base, '/card', CARD);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    assert.equal((await send(base, '/mine', { key: KEY_A })).status, 200);
    assert.equal((await send(base, '/mine', { key: KEY_A })).status, 429);
    assert.equal((await fetch(`${base}/api/game/sixer`)).status, 200);
    assert.equal((await fetch(`${base}/api/game/sixer`)).status, 429);
  });
});

test('with no storage available every route answers 503, after validation', async () => {
  await withGameApp(open({ store: null }), async ({ base }) => {
    assert.equal((await send(base, '/card', CARD)).status, 503);
    assert.equal((await send(base, '/card', { ...CARD, picks: [] })).status, 400);
    assert.equal((await send(base, '/mine', { key: KEY_A })).status, 503);
    assert.equal((await fetch(`${base}/api/game/sixer`)).status, 503);
  });
});

test('without a song list, titles are not checked but everything else is', async () => {
  await withGameApp(open({ songs: undefined }), async ({ base }) => {
    assert.equal((await send(base, '/card', { ...CARD, opener: 'Anything Goes' })).status, 201);
    assert.equal((await send(base, '/card', { ...CARD, segues: -3 })).status, 400);
  });
});

test('the state is never cached', async () => {
  await withGameApp(open(), async ({ base }) => {
    assert.equal((await fetch(`${base}/api/game/sixer`)).headers.get('cache-control'), 'no-store');
  });
});

test('one address gets at most 25 distinct Sixer Card players; a 26th is refused, a different address still gets its own 25', async () => {
  await withGameApp(open(), async ({ base }) => {
    for (let i = 0; i < 25; i += 1) {
      const res = await sendFrom(base, '/card', { ...CARD, key: KEYS[i], name: `Name${i}` }, '9.9.9.9');
      assert.equal(res.status, 201, `key ${i} from the capped address`);
    }
    const over = await sendFrom(base, '/card', { ...CARD, key: KEYS[25], name: 'Name25' }, '9.9.9.9');
    assert.equal(over.status, 400);
    assert.match((await over.json()).error, /Too many players from this address for Sixer Card/);
    assert.equal((await state(base)).data.entries, 25);

    // The same, already-counted key may still resubmit (a name change) past the cap.
    const resubmit = await sendFrom(base, '/card', { ...CARD, key: KEYS[0], name: 'RenamedName0' }, '9.9.9.9');
    assert.equal(resubmit.status, 201);
    assert.equal((await state(base)).data.entries, 25);

    // A different client address is not affected by the first address's count.
    const other = await sendFrom(base, '/card', { ...CARD, key: KEYS[26], name: 'Name26' }, '8.8.8.8');
    assert.equal(other.status, 201);
    assert.equal((await state(base)).data.entries, 26);
  });
});

test('a parallel burst of distinct players from one address still saves at most 25', async () => {
  await withGameApp(open(), async ({ base }) => {
    const burst = Array.from({ length: 30 }, (_, i) => sendFrom(base, '/card', { ...CARD, key: KEYS[i], name: `Burst${i}` }, '7.7.7.7'));
    const statuses = (await Promise.all(burst)).map((r) => r.status);
    assert.deepEqual([statuses.filter((s) => s === 201).length, statuses.filter((s) => s === 400).length], [25, 5]);
    assert.equal((await state(base)).data.entries, 25);
  });
});

test('a save refused for a taken name does not use up one of the address’s 4 slots', async () => {
  await withGameApp(open({ maxPlayersPerIp: 4 }), async ({ base }) => {
    assert.equal((await sendFrom(base, '/card', { ...CARD, key: KEYS[0], name: 'Taken' }, '6.6.6.6')).status, 201);
    for (let i = 1; i < 4; i += 1) {
      assert.equal((await sendFrom(base, '/card', { ...CARD, key: KEYS[i], name: 'Taken' }, '6.6.6.6')).status, 409);
    }
    for (let i = 1; i < 4; i += 1) {
      assert.equal((await sendFrom(base, '/card', { ...CARD, key: KEYS[i + 3], name: `Free${i}` }, '6.6.6.6')).status, 201, `key ${i + 3}`);
    }
    assert.equal((await state(base)).data.entries, 4);
  });
});
