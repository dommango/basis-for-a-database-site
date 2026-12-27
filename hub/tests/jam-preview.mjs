// Acceptance checks for /admin/game/jams/upcoming, Call the Jam's days to come for the admin's ear: JP1 to JP20, on a
// phone unless a check says otherwise, against the real server (server/app.js) with the file store in a throwaway
// directory, a clock this suite moves and an admin token made up here. Every jam is invented and both tape hosts are
// answered in the page, so it needs no archive and no picture it takes can give a day away. Keep it so: its log and
// pictures go in public pull requests. Anything else asked of the network, by a page or the server, is refused and fails JP20.
// Usage: node tests/jam-preview.mjs [screenshot folder]
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser, reporter, assert, silentAudio, sleep } from './harness.mjs';
import { PHONE, DESK, RELISTEN, ARCHIVE, rangeOf } from './cracked-story.mjs';
import { createApp } from '../../server/app.js';
import { createFileGameStore } from '../../server/game/store-file.js';
import { jamGame } from '../../server/game/jam.js';
import { takeId } from '../../server/game/jam-marks.js';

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

const SUNG = [[100, 200], [400, 420]];     // where the singing detector heard a voice, on one day only
const sung = { [takeId(FIRST + 7, takeOf(FIRST + 7).takeKey)]: SUNG };
const app = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: { info() {}, warn() {}, error() {} }, page: '<!doctype html>', assets: new Map(),
  game: { store, adminToken: TOKEN, now: () => clock.at, jam: { takeOf, sung } } });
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

async function tapes(page, { down = false, held = null } = {}) {   // held: a promise the tapes wait for
  await page.route(RELISTEN, async (route) => {
    await held;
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
const copySays = (page, pattern) => page.waitForFunction((p) => new RegExp(p).test(document.querySelector('[data-copied]').textContent), pattern, { timeout: 5000 });
const press = (card, secs) => card.locator(`[data-secs="${secs}"]`).click();
const cardShot = async (card, name) => { if (shots) await card.screenshot({ path: join(shots, `${name}.png`) }); };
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
  const long = await card(FIRST).locator('[data-pick]');
  await long.click();
  await card(FIRST).locator('[data-pick-told] b').waitFor();
  const picker = await card(FIRST).evaluate((el) => ({ wide: document.documentElement.scrollWidth - innerWidth,
    bad: [...el.querySelectorAll('[data-picker] button, [data-scrub]')].filter((x) => x.getClientRects().length && (x.offsetHeight < 44 || x.offsetWidth < 44 || x.scrollWidth > x.clientWidth + 1)).map((x) => x.textContent) }));
  assert(picker.wide <= 0 && !picker.bad.length, `the picker is ${picker.wide}px wide of the screen; too small or cut short: ${picker.bad}`);
  await long.click();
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
    assert(/Earlier clip.*Too easy/.test(said) && !/For a different jam/.test(said), 'the old mark is not told apart');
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

// ---- picking a clip's start by ear

const picker = async (page, day) => {
  const at = page.locator(`#day-${day}`);
  await at.locator('[data-pick]').click();
  await at.locator('[data-pick-told] b').waitFor({ timeout: 3000 });
  return { at, now: () => text(at.locator('[data-now]')), jump: (n) => at.locator(`[data-jump="${n}"]`).click(), press: (name) => at.locator(`[data-${name}]`).click() };
};
const rangesOf = (log) => log.requests.filter((q) => q.range).map((q) => Number(/=(\d+)-/.exec(q.range)[1]));

await r.check('JP12', 'Pick the 16 seconds shows the day’s song and night, and plays its whole jam from where the clip starts now, on into the next piece of tape', async () => {
  for (const size of [PHONE, DESK]) {
    const { ctx, page, log } = await open(size), day = FIRST + 7, p = await picker(page, day);
    assert((await text(p.at.locator('[data-pick-told]'))).startsWith(songOf(day)), 'the song is not shown');
    assert((await page.evaluate(() => document.body.innerText)).match(/Invented Song/g).length === 1, 'another day’s song is shown');
    assert(await p.now() === '2:15' && await text(p.at.locator('[data-end]')) === '11:17', `the bar is at ${await p.now()}`);
    assert(!rangesOf(log).length, 'the tape was asked for before a press');
    await p.press('play');
    await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '2:17', day, { timeout: 8000 });
    assert(await text(p.at.locator('[data-play]')) === 'Pause', 'it does not offer to pause');
    // Pieces of 677 / 34 s: the seventh holds 2:15, and the eighth is ready behind it.
    const piece = (677 / 34) * RATE;
    assert(rangesOf(log).join() === [6, 7].map((i) => Math.floor(i * piece)).join(), `it asked for the tape from ${rangesOf(log)}`);
    await cardShot(p.at, size === PHONE ? 'phone-picker' : 'desktop-picker');
    await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '2:21', day, { timeout: 8000 });
    await p.press('play');
    const held = await p.now();
    await sleep(500);
    assert(await p.now() === held && await text(p.at.locator('[data-play]')) === 'Play', 'it did not pause');
    assert(!log.errors.length, log.errors.join('; '));
    await ctx.close();
  }
});

await r.check('JP13', 'the bar and the jumps move through the jam, playing or not, and stop at its ends', async () => {
  const { ctx, page } = await open(), day = FIRST + 7, p = await picker(page, day);
  for (const [n, says] of [[30, '2:45'], [-5, '2:40'], [1, '2:41'], [-1, '2:40'], [5, '2:45'], [-30, '2:15']]) {
    await p.jump(n);
    assert(await p.now() === says, `${n} s went to ${await p.now()}`);
  }
  await p.at.locator('[data-scrub]').fill('10');
  await p.jump(-30);
  assert(await p.now() === '0:00', `before the start it says ${await p.now()}`);
  await p.press('play');
  await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '0:01', day, { timeout: 8000 });
  await p.at.locator('[data-scrub]').fill('500');
  await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '8:22', day, { timeout: 8000 });
  await p.at.locator('[data-scrub]').fill('674');
  await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-play]`).textContent === 'Play', day, { timeout: 8000 });
  assert(await p.now() === '11:17' || await p.now() === '11:16', `it ended at ${await p.now()}`);
  await p.press('set');
  await until(page, day, 'pick-heard', 'latest start is 11:00');
  assert(!await p.at.locator('[data-chosen]').isVisible(), 'a start too late for the clip was taken');
  await ctx.close();
});

await r.check('JP14', 'one press starts the clip at the second being heard and plays it at each length, cut where the game would; Save keeps it, and Copy my marks copies it', async () => {
  const { ctx, page, log, card } = await open(), day = FIRST + 7, p = await picker(page, day);
  await p.at.locator('[data-scrub]').fill('300');
  await p.press('play');
  await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '5:02', day, { timeout: 8000 });
  await p.press('set');
  assert(await text(p.at.locator('[data-from]')) === '5:02' && await text(p.at.locator('[data-play]')) === 'Play', `it set ${await text(p.at.locator('[data-from]'))}`);
  for (const secs of [1, 2, 4]) await until(page, day, 'tried', `^Playing ${secs} second`, 9000);
  assert(rangesOf(log).includes(302 * RATE), `the clip was cut from ${rangesOf(log)}`);
  await cardShot(p.at, 'phone-picked');
  await p.at.locator('[data-try="1"]').click();
  await until(page, day, 'tried', '^Playing 1 second');
  await until(page, day, 'tried', '^$');
  await sleep(300);
  assert(await text(p.at.locator('[data-tried]')) === '', 'the lengths went on after one was pressed');
  await p.at.locator('[data-choose="start"]').click();
  await until(page, day, 'pick-saved', '^Saved$');
  const said = 'Your pick: the clip starts at 5:02. The game still starts it at 2:15.';
  assert(await text(card(day).locator('[data-picked]')) === said, 'the pick is not on the card');
  await cardShot(card(day), 'phone-saved');
  await page.reload();
  assert(await text(card(day).locator('[data-picked]')) === said && await card(day).getAttribute('data-start') === String(AT), 'after a reload the pick is gone, or the clip moved');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { window.copied = x; } } }));
  await page.click('[data-copy]');
  await copySays(page, 'and 1 pick\\.$');
  const lines = (await page.evaluate(() => window.copied)).split('\n').filter((l) => l.startsWith(`#${day}:`));
  assert(lines.join('|') === `#${day}: Clip start picked: 302 seconds in (5:02)`, `it copied ${lines.join('|')}`);
  await ctx.close();
});

await r.check('JP15', 'a day can be sent back for a different jam in place of a start, a pick can be removed, and a day that has opened takes neither', async () => {
  const { ctx, page, card } = await open(), day = FIRST + 7;
  await page.waitForFunction((d) => !document.querySelector(`#day-${d} [data-pick]`).disabled, day);
  const p = await picker(page, day), other = p.at.locator('[data-choose="other-jam"]'), remove = p.at.locator('[data-choose=""]');
  await other.click();
  await until(page, day, 'pick-saved', '^Saved$');
  assert(/different jam/.test(await text(card(day).locator('[data-picked]'))) && await other.getAttribute('aria-pressed') === 'true', 'it does not say so');
  await cardShot(p.at, 'phone-other-jam');
  await remove.click();
  await until(page, day, 'pick-saved', '^Removed$');
  assert(!await card(day).locator('[data-picked]').isVisible() && !await remove.isVisible() && await other.getAttribute('aria-pressed') === 'false', 'the pick is still there');
  clock.at = NOON + 8 * 24 * HOUR;
  try {
    await other.click();
    await until(page, day, 'pick-saved', '^Not saved: .*locked');
    await page.reload();
    assert(await card(day).locator('[data-pick], [data-picker]').count() === 0, 'an open day can still be picked for');
  } finally { clock.at = NOON; }
  await ctx.close();
});

await r.check('JP16', 'the singing readings are shaded where they are along the jam, only on the day that has them, and one sound plays at a time', async () => {
  const { ctx, page, card } = await open(), day = FIRST + 7, p = await picker(page, day);
  const spans = await p.at.locator('[data-strip] i:not(.start)').evaluateAll((all) => all.map((x) => [x.offsetLeft / x.parentElement.clientWidth, x.offsetWidth / x.parentElement.clientWidth]));
  assert(spans.length === 2 && spans.every(([left, wide], i) => Math.abs(left - SUNG[i][0] / 677) < 0.01 && Math.abs(wide - (SUNG[i][1] - SUNG[i][0]) / 677) < 0.01), `the shading is at ${JSON.stringify(spans)}`);
  await p.press('play');
  await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '2:16', day, { timeout: 8000 });
  await press(card(day), 1);
  await until(page, day, 'heard', '^Playing 1');
  assert(await text(p.at.locator('[data-play]')) === 'Play', 'the jam plays on under the clip');
  const q = await picker(page, FIRST + 8);
  assert(await q.at.locator('[data-strip] i:not(.start)').count() === 0 && !/Shaded/.test(await text(q.at)), 'a day with no readings shows some');
  await p.press('play');
  await q.press('play');
  await page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '2:16', FIRST + 8, { timeout: 8000 });
  assert(await text(p.at.locator('[data-play]')) === 'Play' && await text(q.at.locator('[data-play]')) === 'Pause', 'two jams are up at once');
  await ctx.close();
});

await r.check('JP17', 'Start here pressed again, while the first try is loading or sounding, plays the new start from its shortest length', async () => {
  const day = FIRST + 7;
  let release;
  const { ctx, page, log } = await open(PHONE, { held: new Promise((done) => { release = done; }) }), p = await picker(page, day);
  await p.at.locator('[data-scrub]').fill('300');
  await p.press('set');
  await until(page, day, 'tried', '^Getting the tape');
  await p.jump(1);
  await p.press('set');
  release();
  await until(page, day, 'tried', '^Playing 1 second');
  assert(rangesOf(log).includes(301 * RATE), `while loading, the clip was cut from ${rangesOf(log)}`);
  await p.jump(1);
  await p.press('set');
  assert(await text(p.at.locator('[data-from]')) === '5:02', `it set ${await text(p.at.locator('[data-from]'))}`);
  for (const secs of [1, 2]) await until(page, day, 'tried', `^Playing ${secs} second`, 9000);
  assert(rangesOf(log).includes(302 * RATE), `while sounding, the clip was cut from ${rangesOf(log)}`);
  await p.at.locator('[data-try="2"]').click();
  await sleep(300);
  assert(await text(p.at.locator('[data-tried]')) === '' && await p.at.locator('[data-try][aria-pressed="true"]').count() === 0, 'a press on the length playing did not stop it');
  await ctx.close();
});

await r.check('JP18', 'Start here too near the end of a jam that is playing says why and goes on saying it, and a jam left for another day’s stops saying it is on its way', async () => {
  const day = FIRST + 7, one = await open(), p = await picker(one.page, day);
  await p.at.locator('[data-scrub]').fill('662');
  await p.press('play');
  await one.page.waitForFunction((d) => document.querySelector(`#day-${d} [data-now]`).textContent === '11:03', day, { timeout: 8000 });
  await p.press('set');
  await sleep(500);
  assert(/latest start is 11:00/.test(await text(p.at.locator('[data-pick-heard]'))), `it says “${await text(p.at.locator('[data-pick-heard]'))}”`);
  assert(await text(p.at.locator('[data-play]')) === 'Play' && !await p.at.locator('[data-chosen]').isVisible(), 'the jam plays on, or the start was taken');
  await one.ctx.close();
  let release;
  const { ctx, page } = await open(PHONE, { held: new Promise((done) => { release = done; }) }), left = await picker(page, day), next = await picker(page, FIRST + 8);
  await left.press('play');
  await until(page, day, 'pick-heard', '^Getting the tape');
  await next.press('play');
  await until(page, FIRST + 8, 'pick-heard', '^Getting the tape');
  assert(await text(left.at.locator('[data-pick-heard]')) === '', 'the jam left behind still says it is on its way');
  release();
  await ctx.close();
});

await r.check('JP19', 'a jam whose next piece of tape comes late goes on from where it stopped, and never says an earlier second', async () => {
  const day = FIRST + 7, piece = 677 / 34, from = 6 * piece + 0.01, { ctx, page } = await open();   // from the head of the seventh piece
  const starts = (route, i) => (route.request().headers().range || '').startsWith(`bytes=${Math.floor(i * piece * RATE)}-`);
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route(ARCHIVE, async (route) => {
    if (starts(route, 7)) await held;
    if (!starts(route, 6)) return route.fallback();
    const [a, z] = rangeOf(route.request());   // sound enough for a second and a half, so its end is soon
    return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { ...CORS, 'content-range': `bytes ${a}-${z}/${RATE * LENGTHS[1]}` }, body: silentAudio(1.5, 0.1) });
  });
  await page.evaluate(({ show, k, from }) => {
    const take = HUB.jamTake.make(show, k);
    window.heardAt = [];
    take.play(from);
    setInterval(() => window.heardAt.push(take.at()), 4);
  }, { show: { date: nightOf(day), source: 1000 + day, tracks: LENGTHS.map((tapeSecs, i) => ({ k: i, tapeSecs })) }, k: 1, from });
  await page.waitForFunction(() => { const all = window.heardAt; return all.at(-1) > 139 && all.length > 100 && all.at(-1) === all.at(-100); }, null, { timeout: 8000 });
  release();
  await page.waitForFunction(() => window.heardAt.at(-1) > 140, null, { timeout: 8000 });
  const back = await page.evaluate(() => window.heardAt.reduce((most, x, i, all) => Math.max(most, i ? all[i - 1] - x : 0), 0));
  assert(back < 0.05, `it went back ${back.toFixed(2)} s`);
  await ctx.close();
});

await r.check('JP20', 'no check above asked anything of a real host', async () => {
  assert(!strays.length, `asked of ${[...new Set(strays)].join(', ')}`);
});

const failed = r.summary();
await b.close();
await new Promise((resolve) => server.close(resolve));
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
