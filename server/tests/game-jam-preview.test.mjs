import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withGameApp } from './helpers.mjs';
import { jamGame } from '../game/jam.js';
import { takeId } from '../game/jam-marks.js';

const TOKEN = 'invented-admin-token-0123456789';
const NOON = Date.UTC(2026, 11, 16, 17); // noon Eastern on day 5: days 5 and 6 are open somewhere
const { from: OPEN_FROM, to: OPEN_TO } = jamGame.openDays(NOON);
const DAY = OPEN_TO + 3;
const PATH = '/admin/game/jams/upcoming';
const DAY_MS = 86_400_000;

// An invented jam for every day, each its own song and night; `redrawn` days have moved on to another.
// `restarted` days play the same take from another second.
const redrawn = new Set(), restarted = new Set();
const songOf = (day) => `Invented Song ${day}${redrawn.has(day) ? ' Again' : ''}`;
const atOf = (day) => (restarted.has(day) ? 400 : 135);
const nightOf = (day) => `19${redrawn.has(day) ? 88 : 87}-03-${String(day).padStart(2, '0')}`;
const takeOf = (day) => Object.freeze({ title: songOf(day), key: nightOf(day), nights: new Set([nightOf(day)]), takeKey: `${nightOf(day)}#1`,
  clip: { date: nightOf(day), source: 1000 + day, lengths: [300, 677], k: 1, at: atOf(day) }, rulesAt: 135 });
const GAME = { adminToken: TOKEN, now: () => NOON, jam: { takeOf } };

const post = (base, path, fields, cookie) => fetch(`${base}${path}`, { method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() });
const signIn = async (base) => (await post(base, '/admin/game/login', { token: TOKEN })).headers.get('set-cookie').split(';')[0];
const get = (base, cookie, rest = '') => fetch(`${base}${PATH}${rest}`, { headers: cookie ? { cookie } : {} });
const page = async (base, cookie, query) => (await get(base, cookie, query)).text();
const idOf = (day) => takeId(day, takeOf(day).takeKey);
const mark = (base, cookie, over = {}) => post(base, `${PATH}/mark`, { day: DAY, take: idOf(over.day || DAY), start: atOf(over.day || DAY), verdict: 'too-hard', note: '', ...over }, cookie);
const cardOf = (html, day) => html.split('<section ').find((x) => x.includes(`data-day="${day}"`)).split('</section>')[0];
const daysIn = (html) => [...html.matchAll(/data-day="(\d+)"/g)].map((m) => Number(m[1]));

test('the preview is behind the game admin’s own sign-in, uncached and unindexed, every part of it', async () => {
  await withGameApp({ ...GAME, adminToken: undefined }, async ({ base }) => {
    for (const rest of ['', '/script.js', '/clips', `/answer?day=${DAY}&take=${idOf(DAY)}`]) assert.equal((await get(base, null, rest)).status, 404, rest);
  });
  await withGameApp(GAME, async ({ base, store }) => {
    const out = await get(base), text = await out.text();
    assert.match(text, /name="token"/);
    assert.ok(!text.includes('data-day'));
    for (const rest of ['/script.js', '/clips', `/answer?day=${DAY}&take=${idOf(DAY)}`]) {
      const res = await get(base, 'game_admin=nope', rest);
      assert.equal(res.status, 401, rest);
      assert.ok(!/Invented|19\d\d-/.test(await res.text()), rest);
    }
    assert.equal((await mark(base)).status, 401);
    assert.deepEqual(await store.jamMarks(1, 999), []);
    const cookie = await signIn(base);
    for (const rest of ['', '/script.js', '/clips', `/answer?day=${DAY}&take=${idOf(DAY)}`]) {
      const { status, headers } = await get(base, cookie, rest);
      assert.deepEqual([status, headers.get('cache-control'), headers.get('x-robots-tag'), headers.get('referrer-policy')], [200, 'no-store', 'noindex, nofollow', 'no-referrer'], rest);
    }
    assert.match(await (await fetch(`${base}/admin/game/jams`, { headers: { cookie } })).text(), /href="\/admin\/game\/jams\/upcoming"/);
  });
  for (const off of [{ store: null }, { jam: { takeOf: null } }, { jam: undefined }]) {
    await withGameApp({ ...GAME, ...off }, async ({ base }) => assert.equal((await get(base, await signIn(base))).status, 503));
  }
});

test('only this page may run a script, and only its own', async () => {
  await withGameApp(GAME, async ({ base }) => {
    const cookie = await signIn(base), policy = async (path) => (await fetch(`${base}${path}`, { headers: { cookie } })).headers.get('content-security-policy');
    assert.match(await policy(PATH), /script-src 'self';/);
    assert.ok(!(await policy('/admin/game/jams')).includes('script-src'));
    assert.ok(!/<script>|\son[a-z]+="/.test(await page(base, cookie)));
  });
});

test('the page names no song and no night, on a marked day or not, until one day’s answer is asked for', async () => {
  await withGameApp(GAME, async ({ base }) => {
    const cookie = await signIn(base);
    await mark(base, cookie, { note: 'too quiet' });
    const html = await page(base, cookie, '?days=28');
    for (const day of daysIn(html)) for (const secret of [songOf(day), nightOf(day), takeOf(day).takeKey, String(takeOf(day).clip.source)]) assert.ok(!html.includes(secret), `day ${day}`);
    assert.ok(!/Invented|198\d/.test(html));
    const res = await get(base, cookie, `/answer?day=${DAY}&take=${idOf(DAY)}`);
    assert.deepEqual((await res.json()).data, { song: songOf(DAY), night: 'Mon, 9 Mar 1987', clip: 'The clip starts 2:15 into a take of 11:17.' });
  });
});

test('the cards are the days open somewhere, locked, then two weeks to come, and more when asked', async () => {
  await withGameApp(GAME, async ({ base }) => {
    const cookie = await signIn(base), html = await page(base, cookie);
    const run = (n) => Array.from({ length: OPEN_TO - OPEN_FROM + 1 + n }, (_, i) => OPEN_FROM + i);
    assert.deepEqual(daysIn(html), run(14));
    assert.match(html, /href="\/admin\/game\/jams\/upcoming\?days=28#day-21">Show 14 more days</);
    assert.deepEqual(daysIn(await page(base, cookie, '?days=28')), run(28));
    assert.deepEqual(daysIn(await page(base, cookie, '?days=99999')), run(14));
    assert.ok(!(await page(base, cookie, '?days=182')).includes('more days'));
    for (const day of run(14)) {
      const card = cardOf(html, day), locked = day <= OPEN_TO;
      assert.deepEqual([card.includes('class="tag">locked<'), card.includes('data-verdict'), card.includes('<textarea')], [locked, !locked, !locked], `day ${day}`);
      assert.equal(card.match(/data-secs/g).length, 5);
    }
    const { data } = await (await get(base, cookie, '/clips')).json();
    assert.deepEqual(data.map((c) => c.day), run(14));
    assert.deepEqual(data.find((c) => c.day === DAY), { day: DAY, take: idOf(DAY), ...takeOf(DAY).clip });
  });
});

test('a mark is kept, changed and taken off, and no public page or log line is told of it', async () => {
  await withGameApp(GAME, async ({ base, logger }) => {
    const cookie = await signIn(base);
    assert.equal((await mark(base, cookie, { note: ' <b>quiet</b>\r\nstart ' })).status, 200);
    const card = cardOf(await page(base, cookie), DAY);
    assert.match(card, /data-marked="too-hard"/);
    assert.match(card, /data-verdict="too-hard" aria-pressed="true"/);
    assert.ok(card.includes('&lt;b&gt;quiet&lt;/b&gt;\nstart</textarea>'));
    for (const path of [`/api/game/jam?day=${DAY}`, `/api/game/jam/tape?day=${DAY}`]) assert.ok(!/quiet|too-hard/.test(await (await fetch(base + path)).text()));
    await mark(base, cookie, { verdict: 'fine' });
    assert.match(cardOf(await page(base, cookie), DAY), /data-marked="fine"/);
    await mark(base, cookie, { verdict: '' });
    assert.match(cardOf(await page(base, cookie), DAY), /data-marked=""/);
    assert.deepEqual(logger.lines.map((l) => l.fields), [{ day: DAY }, { day: DAY }, { day: DAY }]);
    assert.ok(!/quiet|too-hard|fine|Invented|198\d/.test(JSON.stringify(logger.lines)));
  });
});

test('when a day draws another take, its old mark is shown as a different jam’s and the page that heard it can’t mark the new one', async (t) => {
  t.after(() => redrawn.clear());
  await withGameApp(GAME, async ({ base, store }) => {
    const cookie = await signIn(base), before = idOf(DAY);
    await mark(base, cookie, { note: 'starts in the crowd' });
    redrawn.add(DAY);
    const card = cardOf(await page(base, cookie), DAY);
    assert.match(card, /data-marked=""/);
    assert.ok(!card.includes('aria-pressed="true"'));
    assert.match(card, /For a different jam<\/b>[^<]*: Too hard: starts in the crowd</);
    assert.ok(!/<textarea[^>]*>\s*starts/.test(card));
    assert.equal((await mark(base, cookie, { take: before })).status, 409);
    assert.equal((await get(base, cookie, `/answer?day=${DAY}&take=${before}`)).status, 409);
    assert.equal((await mark(base, cookie, { verdict: 'fine' })).status, 200);
    assert.deepEqual((await store.jamMarks(DAY, DAY)).map((m) => m.verdict).sort(), ['fine', 'too-hard']);
    // Drawn again, the first take has its own mark back.
    redrawn.clear();
    assert.match(cardOf(await page(base, cookie), DAY), /data-marked="too-hard"/);
  });
});

test('when a day’s clip starts elsewhere, its old mark is kept as an earlier clip’s, and the page that heard it can’t mark the new one', async (t) => {
  t.after(() => restarted.clear());
  await withGameApp(GAME, async ({ base, store }) => {
    const cookie = await signIn(base);
    await mark(base, cookie, { note: 'sung' });
    restarted.add(DAY);
    const card = cardOf(await page(base, cookie), DAY);
    assert.match(card, /data-start="400" data-marked=""/);
    assert.ok(!card.includes('aria-pressed="true"') && !card.includes('different jam'));
    assert.match(card, /data-held><b>Earlier clip<\/b>[^<]*: Too hard: sung</);
    assert.ok(!/<textarea[^>]*>\s*sung/.test(card));
    assert.equal((await mark(base, cookie, { start: 135 })).status, 409);
    assert.equal((await mark(base, cookie, { verdict: 'fine' })).status, 200);
    assert.deepEqual((await store.jamMarks(DAY, DAY)).map((m) => [m.start, m.verdict]).sort(), [[135, 'too-hard'], [400, 'fine']]);
    const both = cardOf(await page(base, cookie), DAY);
    assert.ok(/data-marked="fine"/.test(both) && /Earlier clip/.test(both));
    // Back at its first start, the day has that clip's own mark again.
    restarted.clear();
    assert.match(cardOf(await page(base, cookie), DAY), /data-marked="too-hard"/);
  });
});

test('a mark saved before starts were kept is for the clip its day had then: an earlier clip’s if the day has moved, its own if not', async (t) => {
  t.after(() => restarted.clear());
  await withGameApp(GAME, async ({ base, store, dir }) => {
    const cookie = await signIn(base), old = (day) => ({ day, take: idOf(day), verdict: 'too-easy', note: `old ${day}` });
    await writeFile(join(dir, 'game.ndjson'), [DAY, DAY + 1].map((day) => `${JSON.stringify({ event: 'mark', mark: old(day) })}\n`).join(''));
    restarted.add(DAY);
    const html = await page(base, cookie);
    assert.match(cardOf(html, DAY), /data-marked=""[\s\S]*Earlier clip<\/b>[^<]*: Too easy: old/);
    assert.match(cardOf(html, DAY + 1), /data-marked="too-easy"/);
    assert.deepEqual(await store.jamMarks(DAY, DAY + 1), [DAY, DAY + 1].map((day) => ({ ...old(day), start: 135 })));
    // Taken off the day that never moved, it does not come back.
    await mark(base, cookie, { day: DAY + 1, verdict: '' });
    const after = cardOf(await page(base, cookie), DAY + 1);
    assert.ok(/data-marked=""/.test(after) && !after.includes(`old ${DAY + 1}`));
  });
});

test('a day’s mark locks the moment the day opens anywhere, its clip and mark still there', async () => {
  let at = NOON;
  await withGameApp({ ...GAME, now: () => at }, async ({ base, store }) => {
    const cookie = await signIn(base);
    await mark(base, cookie, { note: 'good one' });
    const opens = Date.UTC(2026, 11, 11 + DAY) - 14 * 3600_000; // midnight in UTC+14
    at = opens - 1;
    assert.equal((await mark(base, cookie, { verdict: 'fine', note: 'good one' })).status, 200);
    at = opens;
    assert.equal((await mark(base, cookie, { verdict: 'too-easy' })).status, 423);
    assert.deepEqual((await store.jamMarks(DAY, DAY)).map((m) => m.verdict), ['fine']);
    const card = cardOf(await page(base, cookie), DAY);
    assert.match(card, />Fine: good one</);
    assert.ok(!card.includes('data-verdict') && card.includes('data-secs'));
    assert.ok((await (await get(base, cookie, '/clips')).json()).data.some((c) => c.day === DAY));
    at = opens + 3 * DAY_MS;
    assert.ok(!daysIn(await page(base, cookie)).includes(DAY));
  });
});

test('what is no day here, no jam, no verdict or too long a note is refused, and nothing is kept', async () => {
  await withGameApp(GAME, async ({ base, store }) => {
    const cookie = await signIn(base), status = async (over) => (await mark(base, cookie, { take: idOf(DAY), ...over })).status;
    assert.deepEqual([await status({ day: 'x' }), await status({ take: 'x' }), await status({ verdict: 'great' }), await status({ note: 'x'.repeat(501) }), await status({ start: 'x' }), await status({ day: 1 }), await status({ day: 99999 })],
      [400, 400, 400, 400, 400, 404, 404]);
    assert.equal((await post(base, `${PATH}/mark`, {}, cookie)).status, 400);
    assert.equal((await get(base, cookie, `/answer?day=1&take=${idOf(1)}`)).status, 404);
    assert.deepEqual(await store.jamMarks(1, 99999), []);
  });
});

test('a day with no tape, or no jam at all, says so and offers nothing to press', async () => {
  const thin = (day) => (day === DAY ? { ...takeOf(day), clip: null } : day === DAY + 1 ? null : takeOf(day));
  await withGameApp({ ...GAME, jam: { takeOf: thin } }, async ({ base }) => {
    const cookie = await signIn(base), html = await page(base, cookie);
    assert.match(cardOf(html, DAY), /There is no tape to play/);
    assert.ok(!cardOf(html, DAY).includes('data-secs'));
    assert.match(cardOf(html, DAY + 1), /There is no jam for this day/);
    assert.ok(!/<button/.test(cardOf(html, DAY + 1)));
    assert.ok(!(await (await get(base, cookie, '/clips')).json()).data.some((c) => [DAY, DAY + 1].includes(c.day)));
  });
});

test('the marks of the file store are lines of their own and outlive it', async () => {
  await withGameApp(GAME, async ({ base, dir }) => {
    await mark(base, await signIn(base), { note: 'n' });
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'game.ndjson'), 'utf8')), { event: 'mark', mark: { day: DAY, take: idOf(DAY), start: 135, verdict: 'too-hard', note: 'n' } });
  });
});
