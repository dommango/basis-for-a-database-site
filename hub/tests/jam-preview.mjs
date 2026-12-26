// Acceptance checks for /admin/game/jams/upcoming, Call the Jam's days to come for the admin's ear: JP1 to JP12, on a
// phone unless a check says otherwise, against the real server (server/app.js) with the file store in a throwaway
// directory, a clock this suite moves and an admin token made up here. Every jam is invented and both tape hosts are
// answered in the page, so it needs no archive and no picture it takes can give a day away. Keep it so: its log and
// pictures go in public pull requests. Anything else asked of the network, by a page or the server, is refused and fails JP12.
// Usage: node tests/jam-preview.mjs [screenshot folder]
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser, reporter, assert, silentAudio, sleep } from './harness.mjs';
import { PHONE, DESK, RELISTEN, ARCHIVE, rangeOf } from './cracked-story.mjs';
import { createApp } from '../../server/app.js';
import { createFileGameStore } from '../../server/game/store-file.js';
import { jamGame } from '../../server/game/jam.js';

const shots = process.argv[2];
const TOKEN = 'invented-admin-token-0123456789';
const PATH = '/admin/game/jams/upcoming';
const NOON = Date.UTC(2027, 0, 13, 17);   // noon Eastern on #33
const { from: OPEN, to: OPEN_TO } = jamGame.openDays(NOON);
const FIRST = OPEN_TO + 1;                // the first day not open anywhere
const HOUR = 3600_000;
const CORS = { 'access-control-allow-origin': '*' };
const RATE = 8000;                        // bytes a second of the invented tapes

// The invented jams: a song and a night for each day, on a tape of two tracks, the take the second.
const LENGTHS = [300, 677], AT = 135, FILLER = 41;
const nightOf = (day) => `1987-${String(1 + Math.floor(day / 28)).padStart(2, '0')}-${String(1 + (day % 28)).padStart(2, '0')}`;
const songOf = (day) => `Invented Song ${day}`;
const moved = new Set();                  // days whose draw has changed
const shifted = new Set();                // days whose clip starts somewhere else
const takeOf = (day) => ({ title: songOf(day), key: nightOf(day), nights: new Set([nightOf(day)]), takeKey: `${nightOf(day)}#${moved.has(day) ? 0 : 1}`,
  clip: { date: nightOf(day), source: 1000 + day, lengths: LENGTHS, k: 1, at: shifted.has(day) ? AT + 60 : AT }, rulesAt: AT });

const clock = { at: NOON };
const dir = await mkdtemp(join(tmpdir(), 'jam-preview-'));
const store = createFileGameStore({ dir });
// Kept by host alone: a tape's address has its night in it.
const strays = [];
const refused = (url) => { strays.push(new URL(url).host); };
globalThis.fetch = async (input) => { refused(input.url ?? input); throw new Error('this suite is offline'); };

const app = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: { info() {}, warn() {}, error() {} }, page: '<!doctype html>', assets: new Map(),
  game: { store, adminToken: TOKEN, now: () => clock.at, jam: { takeOf } } });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const r = reporter();

async function context(options) {
  const ctx = await b.newContext(options);
  await ctx.route((url) => /^https?:$/.test(url.protocol) && url.origin !== base, (route) => { refused(route.request().url()); return route.abort(); });
  return ctx;
}

async function tapes(page, { down = false } = {}) {
  await page.route(RELISTEN, (route) => {
    const date = route.request().url().split('/').pop(), day = Array.from({ length: 300 }, (_, i) => i + 1).find((d) => nightOf(d) === date);
    const tracks = [FILLER, ...LENGTHS].map((duration, i) => ({ title: `Track ${i}`, duration, track_position: i + 1, mp3_url: `https://archive.org/download/night-${day}/t${i}.mp3` }));
    return route.fulfill({ status: down ? 503 : 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ sources: [{ id: 1000 + day, sets: [{ index: 1, tracks }] }] }) });
  });
  await page.route(ARCHIVE, (route) => {
    const q = route.request(), size = RATE * LENGTHS[1], range = rangeOf(q);
    if (down || q.url().includes('/metadata/')) return route.fulfill({ status: 404, headers: CORS, body: '' });
    if (q.method() === 'HEAD') return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { ...CORS, 'content-length': String(size) }, body: '' });
    const [from, to] = range || [0, size - 1];
    return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { ...CORS, 'content-range': `bytes ${from}-${to}/${size}` }, body: silentAudio((to + 1 - from) / RATE, 0.1) });
  });
}

let session;
async function signIn() {
  const ctx = await context(PHONE), page = await ctx.newPage();
  await page.goto(base + PATH);
  await page.fill('input[name="token"]', TOKEN);
  await page.click('button[type="submit"]');
  await page.waitForURL(`${base}/admin/game`);
  session = await ctx.storageState();
  await ctx.close();
}

async function open(size = PHONE, { query = '', ...o } = {}) {
  const ctx = await context({ ...size, storageState: session }), page = await ctx.newPage(), log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push({ url: q.url(), range: q.headers().range || '' }));
  await tapes(page, o);
  await page.goto(base + PATH + query);
  await page.waitForFunction(() => !document.querySelector('[data-secs]:disabled'), null, { timeout: 5000 });
  r.setPage(page);
  return { ctx, page, log, card: (day) => page.locator(`#day-${day}`) };
}
const text = (locator) => locator.evaluate((el) => el.textContent.trim());
const until = (page, day, name, pattern, ms = 5000) => page.waitForFunction(([d, n, p]) => new RegExp(p).test(document.querySelector(`#day-${d} [data-${n}]`).textContent), [day, name, pattern], { timeout: ms });
const press = (card, secs) => card.locator(`[data-secs="${secs}"]`).click();
const shot = async (page, name, o = {}) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), ...o }); };

await signIn();

await r.check('JP1', 'the board opens on the days open now and two weeks more, and nothing on it names a song or a night', async () => {
  for (const size of [PHONE, DESK]) {
    const { ctx, page, log } = await open(size);
    const got = await page.evaluate(() => ({ title: document.title, days: [...document.querySelectorAll('[data-day]')].map((x) => +x.dataset.day),
      source: document.documentElement.outerHTML, address: location.href }));
    assert(got.days[0] === OPEN && got.days.length === OPEN_TO - OPEN + 1 + 14, `the days are ${got.days}`);
    for (const said of [got.title, got.source, got.address]) assert(!/Invented|1987/.test(said), 'a song or a night is in the page');
    assert(!log.requests.some((q) => RELISTEN.test(q.url) || ARCHIVE.test(q.url)), 'a tape host was asked before a press');
    assert(!log.errors.length, log.errors.join('; '));
    await shot(page, size === PHONE ? 'phone-top' : 'desktop-top');
    await ctx.close();
  }
});

await r.check('JP2', 'each length plays the clip from the day’s own start, for just that long, and says no more than its length', async () => {
  const { ctx, page, log, card } = await open();
  const at = FIRST + 1, from = Math.floor(RATE * AT);
  for (const secs of [1, 2, 4]) {
    await press(card(at), secs);
    await until(page, at, 'heard', `^Playing ${secs} second`);
    assert(await card(at).locator('[data-secs][aria-pressed="true"]').count() === 1, 'the length pressed is not shown as playing');
    const t0 = Date.now();
    await until(page, at, 'heard', '^$', secs * 1000 + 3000);
    const took = Date.now() - t0;
    assert(took > secs * 1000 - 400, `${secs} s stopped after ${took} ms`);
  }
  const cuts = log.requests.filter((q) => q.range).map((q) => q.range);
  assert(cuts.length === 1 && cuts[0].startsWith(`bytes=${from}-`), `the clip was cut at ${cuts}`);
  assert(!/Invented|1987/.test(await page.evaluate(() => document.documentElement.outerHTML)), 'playing it named it');
  assert(!log.errors.some((m) => !/Failed to load resource/.test(m)), log.errors.join('; '));
  await ctx.close();
});

await r.check('JP3', 'one clip sounds at a time: a second press stops it, and another day takes over', async () => {
  const { ctx, page, card } = await open(), one = FIRST, two = FIRST + 1;
  await press(card(one), 16);
  await until(page, one, 'heard', '^Playing 16');
  await card(one).scrollIntoViewIfNeeded();
  await shot(page, 'phone-playing');
  await press(card(one), 16);
  assert(await text(card(one).locator('[data-heard]')) === '', 'a second press did not stop it');
  await press(card(one), 8);
  await until(page, one, 'heard', '^Playing 8');
  await press(card(two), 16);
  await until(page, two, 'heard', '^Playing 16');
  const on = await page.locator('[data-secs][aria-pressed="true"]').count();
  assert(on === 1 && await text(card(one).locator('[data-heard]')) === '', 'the first day still says it is playing');
  await ctx.close();
});

await r.check('JP4', 'the answer shows for the one day it was asked of, and hides again', async () => {
  const { ctx, page, card } = await open(), day = FIRST + 2;
  await card(day).locator('[data-answer]').click();
  await card(day).locator('[data-told] b').waitFor({ timeout: 3000 });
  const told = await text(card(day).locator('[data-told]')), all = await page.evaluate(() => document.body.innerText);
  assert(told.includes(songOf(day)) && told.includes('1987') && told.includes('2:15'), `it says ${told}`);
  assert(all.match(/Invented Song/g).length === 1, 'another day’s answer is shown');
  await card(day).scrollIntoViewIfNeeded();
  await shot(page, 'phone-answer');
  await card(day).locator('[data-answer]').click();
  assert(!/Invented/.test(await page.evaluate(() => document.body.innerText)), 'the answer did not hide');
  await ctx.close();
});

await r.check('JP5', 'a mark and a note save as they are made and are there after a reload; pressing the mark again takes it off', async () => {
  const first = await open(), day = FIRST;
  const { page, card } = first;
  await card(day).locator('[data-verdict="too-hard"]').click();
  await until(page, day, 'saved', '^Saved$');
  await card(day).locator('textarea').fill('The crowd is louder than the band.');
  assert(await card(day).locator('[data-save]').isVisible(), 'no way to save the note is shown');
  await card(day).locator('[data-save]').click();
  await until(page, day, 'saved', '^Saved$');
  assert(!(await card(day).locator('[data-save]').isVisible()), 'Save note stayed after saving');
  await page.reload();
  const read = async () => [await card(day).locator('[data-verdict][aria-pressed="true"]').allTextContents(), await card(day).locator('textarea').inputValue()].join('|');
  assert(await read() === 'Too hard|The crowd is louder than the band.', `after a reload: ${await read()}`);
  await shot(page, 'phone-marked', { fullPage: true });
  await card(day).locator('[data-verdict="too-hard"]').click();
  await until(page, day, 'saved', '^Saved$');
  await page.reload();
  assert(await read() === '|The crowd is louder than the band.', `after taking it off: ${await read()}`);
  await first.ctx.close();
});

await r.check('JP6', 'a day that opens while the page is up refuses the mark and says why; reloaded, it is locked, and still plays', async () => {
  const { ctx, page, card } = await open(), day = FIRST;
  clock.at = NOON + 24 * HOUR;
  try {
    await card(day).locator('[data-verdict="fine"]').click();
    await until(page, day, 'saved', '^Not saved: .*locked');
    assert(await card(day).locator('[data-verdict][aria-pressed="true"]').count() === 0, 'the refused mark still shows');
    await page.reload();
    assert(await card(day).locator('[data-verdict], textarea').count() === 0, 'a locked day can still be marked');
    assert(/locked/.test(await text(card(day).locator('h2'))) && /No mark: The crowd is louder/.test(await text(card(day))), 'the locked day does not show its mark');
    await page.waitForFunction(() => !document.querySelector('[data-secs]:disabled'));
    await press(card(day), 1);
    await until(page, day, 'heard', '^Playing 1');
    await shot(page, 'phone-locked');
  } finally { clock.at = NOON; }
  await ctx.close();
});

await r.check('JP7', 'a mark made on a take the day has since dropped is shown as a different jam’s', async () => {
  const day = FIRST + 3, { ctx, page, card } = await open();
  await card(day).locator('[data-verdict="too-easy"]').click();
  await until(page, day, 'saved', '^Saved$');
  moved.add(day);
  try {
    await card(day).locator('[data-verdict="fine"]').click();
    await until(page, day, 'saved', '^Not saved: this day has another jam now');
    await page.reload();
    assert(/For a different jam.*Too easy/.test(await text(card(day))), 'the old mark is not told apart');
    assert(await card(day).locator('[data-verdict][aria-pressed="true"]').count() === 0, 'the old mark is on the new jam');
    await card(day).scrollIntoViewIfNeeded();
    await shot(page, 'phone-different-jam');
  } finally { moved.clear(); }
  await ctx.close();
});

await r.check('JP8', 'a tape that will not come is said plainly, and the length can be pressed again', async () => {
  const { ctx, page, card } = await open(PHONE, { down: true }), day = FIRST;
  await press(card(day), 1);
  await until(page, day, 'heard', 'would not play', 20000);
  assert(await card(day).locator('[data-secs][aria-pressed="true"]').count() === 0, 'the length still shows as playing');
  await ctx.close();
});

await r.check('JP9', 'more days load from the foot of the page, and everything to press is easy to hit on the smallest phone', async () => {
  const { ctx, page, card } = await open({ ...PHONE, viewport: { width: 320, height: 568 } });
  const small = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth,
    low: [...document.querySelectorAll('section button')].filter((x) => x.getClientRects().length && (x.offsetHeight < 44 || x.offsetWidth < 44)).map((x) => x.textContent),
    cut: [...document.querySelectorAll('section button')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent) }));
  assert(small.wide <= 0, `the page runs ${small.wide}px wide of the screen`);
  assert(!small.low.length && !small.cut.length, `too small: ${small.low}; cut short: ${small.cut}`);
  await page.click('.more');
  await page.waitForFunction((n) => document.querySelectorAll('[data-day]').length === n, OPEN_TO - OPEN + 1 + 28);
  await sleep(200);
  const top = await card(OPEN_TO + 15).evaluate((el) => el.getBoundingClientRect().top);
  assert(top > -5 && top < 568, `the first of the new days is ${Math.round(top)}px down the screen`);
  await ctx.close();
});

await r.check('JP10', 'a mark made on a clip that has since moved is shown, and copied, as an earlier clip’s, and the new clip starts unmarked', async () => {
  const day = FIRST + 6, { ctx, page, card } = await open();
  await card(day).locator('[data-verdict="too-easy"]').click();
  await until(page, day, 'saved', '^Saved$');
  shifted.add(day);
  try {
    await card(day).locator('[data-verdict="fine"]').click();
    await until(page, day, 'saved', '^Not saved: .*starts somewhere else now');
    await page.reload();
    const said = await text(card(day));
    assert(/Earlier clip.*Too easy/.test(said) && !/different jam/.test(said), 'the old mark is not told apart');
    assert(await card(day).locator('[data-verdict][aria-pressed="true"]').count() === 0, 'the old mark is on the new clip');
    await card(day).locator('[data-verdict="too-hard"]').click();
    await until(page, day, 'saved', '^Saved$');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.copied = text; } } }));
    await page.click('[data-copy]');
    await page.waitForFunction((d) => (window.copied || '').includes(`#${d}: Earlier clip`), day);
    const lines = (await page.evaluate(() => window.copied)).split('\n').filter((l) => l.startsWith(`#${day}:`));
    assert(lines.join('|') === `#${day}: Too hard|#${day}: Earlier clip, the same jam from another start: Too easy`, `it copied ${lines.join('|')}`);
    await card(day).scrollIntoViewIfNeeded();
    await shot(page, 'phone-earlier-clip');
    await card(day).locator('[data-verdict="too-hard"]').click();
    await until(page, day, 'saved', '^Saved$');
  } finally { shifted.clear(); }
  await card(day).evaluate(() => location.reload());
  await page.waitForFunction((d) => document.querySelector(`#day-${d}`)?.dataset.marked === 'too-easy', day);
  await card(day).locator('[data-verdict="too-easy"]').click();   // cleared, for the count the next check makes
  await until(page, day, 'saved', '^Saved$');
  await ctx.close();
});

await r.check('JP11', 'Copy my marks copies each marked day’s number, mark and note as plain text, with no song or night, and shows it where a browser won’t copy', async () => {
  const { ctx, page, card } = await open(), copy = () => page.click('[data-copy]'), said = (p) => page.waitForFunction((x) => new RegExp(x).test(document.querySelector('[data-copied]').textContent), p);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.copied = text; } } }));
  await card(FIRST + 1).locator('[data-verdict="too-easy"]').click();
  await card(FIRST + 1).locator('textarea').fill('Singing\nfrom the start.');
  await card(FIRST + 4).locator('[data-verdict="fine"]').click();
  await card(FIRST + 5).locator('[data-answer]').click();
  await card(FIRST + 5).locator('[data-told] b').waitFor();
  await copy();
  await said('^Copied 4 marks');
  const marksWith = (third) => [`#${FIRST}: No mark: The crowd is louder than the band.`, `#${FIRST + 1}: Too easy: Singing from the start.`,
    `#${FIRST + 3}: ${third}`, `#${FIRST + 4}: Fine`].join('\n');
  const copied = await page.evaluate(() => window.copied);
  assert(copied === marksWith('Too easy'), `the clipboard was given ${copied}`);
  moved.add(FIRST + 3);
  try {
    await until(page, FIRST + 1, 'saved', '^Saved$');
    await until(page, FIRST + 4, 'saved', '^Saved$');
    await page.reload();
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no'); } } }));
    await copy();
    await said('would not copy');
    const box = await page.locator('[data-copy-text]').inputValue();
    assert(box === marksWith('For a different jam, which this day has since dropped: Too easy'), `the box holds ${box}`);
    assert(!/Invented|1987/.test(box), 'a song or a night is in the text');
    await shot(page, 'phone-copy');
  } finally { moved.clear(); }
  await ctx.close();
});

await r.check('JP12', 'no check above asked anything of a real host', async () => {
  assert(!strays.length, `asked of ${[...new Set(strays)].join(', ')}`);
});

const failed = r.summary();
await b.close();
await new Promise((resolve) => server.close(resolve));
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
