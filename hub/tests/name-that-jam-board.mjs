// Acceptance checks for Name That Jam's boards, the day's, the week's and all time's, and the way onto them from the
// game's result: NB1 to NB30, on phones, against the real game server.
// The page is served by the site's own express app (server/app.js) with the file store in a throwaway directory
// and a clock this suite can move; the tape hosts are answered in the page (cracked-story.mjs's mockTapes). Needs an
// archive with tapes: the invented fixture archive has none, so this suite runs with the real one.
// Usage: node tests/name-that-jam-board.mjs [screenshot folder]   (after a build)
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, reporter, assert, sleep } from './harness.mjs';
import { mockTapes, PHONE } from './cracked-story.mjs';
import { readDist } from '../../server/static.js';
import { createApp } from '../../server/app.js';
import { createFileGameStore } from '../../server/game/store-file.js';
import { createJamSongs, jamGame } from '../../server/game/jam.js';

const shots = process.argv[2];
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const dir = await mkdtemp(join(tmpdir(), 'name-that-jam-board-'));
// Every check plays Name That Jam #11, from noon, under the easier rules and before the night is scored, unless it
// moves the clock itself: `ahead` is how far the server's clock and each opened page's are from the machine's.
const BASE_AHEAD = Date.UTC(2026, 11, 22, 17) - Date.now();
const clock = { ahead: BASE_AHEAD };
const { page: html, previewPage, landings, assets } = readDist(dist);
const raw = JSON.parse(assets.get('/data.json').body.toString('utf8'));
const quiet = { info() {}, warn() {}, error() {} };
const roomy = { limit: 1000, windowMs: 60_000 };
const store = createFileGameStore({ dir });
const app = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: quiet, page: html, previewPage, landings, assets,
  game: { store, songs: null, now: () => Date.now() + clock.ahead,
    jam: { takeOf: createJamSongs(raw), rateLimits: { save: roomy, board: roomy } } } });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const r = reporter();
const DAY_MS = 86_400_000;
// A refusal the suite asks for is logged by the browser as a failed load.
const ours = (errors) => errors.filter((m) => !/Failed to load resource/.test(m));

const phone = (over = {}) => b.newContext({ ...PHONE, ...over });

// `seed`: this device's game for today, as [guesses, result], with 'RIGHT' standing for today's song.
// `at`: the address opened, the game itself unless given.
async function open(ctx, { seed, offline, at = 'name-that-jam' } = {}) {
  const page = await ctx.newPage();
  const log = { errors: [], posts: [], steps: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => { if (q.method() === 'POST') log[q.url().endsWith('/step') ? 'steps' : 'posts'].push({ url: q.url().slice(base.length), body: q.postDataJSON() }); });
  await page.clock.install({ time: Date.now() + clock.ahead });
  if (offline) await page.route('**/api/game/**', (route) => route.abort());
  const ready = () => page.waitForFunction(() => window.__hub && window.__hub.ready && ['name-that-jam', 'jam-boards'].includes(window.__hub.active()), null, { timeout: 20000 });
  await mockTapes(page);
  await page.goto(`${base}/#${at}`, { waitUntil: 'load' });
  await ready();
  if (seed) {
    await page.evaluate(([guesses, won]) => {
      const { day, title } = window.__hub.view('name-that-jam').p, g = guesses.map(([s, t]) => [s, t === 'RIGHT' ? title : t]);
      HUB.storage.set('jam', JSON.stringify({ days: { [day]: { h: g[g.length - 1][0], g, r: won } } }));
    }, seed);
    await page.reload({ waitUntil: 'load' });
    await ready();
    await page.waitForFunction(() => document.querySelector('.nj-stands')?.getClientRects().length, null, { timeout: 5000 });
  }
  r.setPage(page);
  return { page, log };
}

// The way onto the board, part of the result: its line, its form and what it says of a save.
const post = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(`.nj-post ${s}`), shown = (s) => !!q(s)?.getClientRects().length;
  return { line: shown('.nj-stands') ? q('.nj-stands').textContent : '', form: shown('.nj-join'), link: shown('.nj-boards'), status: q('.sx-status').textContent,
    inResult: !!document.querySelector('.nj-end .nj-post'), boards: document.querySelectorAll('.nj-board').length };
});
async function put(page, name) {
  await page.fill('.nj-post .sx-name', name);
  await page.click('.nj-add');
  await page.waitForFunction(() => !document.querySelector('.nj-add').disabled, null, { timeout: 5000 });
}
const CLASS = Object.freeze({ today: 'nj-today', week: 'nj-wk', 'all-time': 'nj-all' });
// The boards' screen as it stands: which tab, and that board's heading, line and rows.
const board = (page) => page.evaluate((classes) => {
  const tab = document.querySelector('.nj-board .switch [aria-pressed="true"]').dataset.board, box = document.querySelector(`.${classes[tab]}`), own = box.querySelector('.nj-own');
  return { tab, tabs: [...document.querySelectorAll('.nj-board .switch button')].map((x) => x.textContent).join(), text: box.innerText,
    others: Object.values(classes).filter((c) => document.querySelector(`.${c}`).getClientRects().length).length - 1,
    head: box.querySelector('.sx-h').textContent, own: own.hidden ? '' : own.textContent,
    heat: [...box.querySelectorAll('.nj-heat')].map((x) => x.getAttribute('aria-label')),
    rows: [...box.querySelectorAll('.sx-entry')].map((x) => [...x.querySelectorAll('.sx-rank,b,.sx-you-tag,.sx-score')].map((y) => y.textContent).join('|')) };
}, CLASS);
// Until the tab that is up has its answer, or says it can't be had.
const answered = (page) => page.waitForFunction((classes) => {
  const tab = document.querySelector('.nj-board .switch [aria-pressed="true"]')?.dataset.board, box = tab && document.querySelector(`.${classes[tab]}`);
  return box && (box.querySelector('.sx-entry') || (box.querySelector('.nj-own').textContent && !/Adding up/.test(box.querySelector('.nj-own').textContent)));
}, CLASS, { timeout: 5000 });
async function turnTo(page, tab) {
  await page.click(`.nj-board .switch button[data-board="${tab}"]`);
  await answered(page);
}
// The boards as the same reader sees them, on a page of their own.
async function look(ctx, tab = 'today') {
  const { page, log } = await open(ctx, { at: 'jam-boards' });
  await answered(page);
  if (tab !== 'today') await turnTo(page, tab);
  return { page, log, ...(await board(page)) };
}
async function rowsOf(ctx, tab) {
  const s = await look(ctx, tab);
  await s.page.close();
  return s.rows;
}
// Today's song, and one it is not.
const songsOf = (page) => page.evaluate(() => {
  const v = window.__hub.view('name-that-jam'), D = window.__hub.ctx().data;
  return { right: D.songs[v.p.take.song], wrong: D.songs.find((s) => s.i !== v.p.take.song && s.timesPlayed >= 40) };
});
async function nameAt(page, secs, song) {
  await page.click(`.nj-len[data-secs="${secs}"]`);
  await page.waitForFunction(() => !document.querySelector('.nj-ask').hidden, null, { timeout: 20000 });
  await page.fill('.nj-find', song.title);
  await page.click(`.nj-opt[data-i="${song.i}"]`);
}
const BOARD = '**/api/game/jam?day=*';
const SAVE = '**/api/game/jam';
const formShown = (page) => page.waitForFunction(() => !!document.querySelector('.nj-join').getClientRects().length, null, { timeout: 5000 });
const rowsShown = (page, n) => page.waitForFunction((k) => document.querySelectorAll('.nj-today .sx-entry').length === k, n, { timeout: 5000 });
const isUp = (page) => page.waitForFunction(() => /^You’re/.test(document.querySelector('.nj-stands').textContent), null, { timeout: 5000 });
const onLine = (page) => page.evaluate(() => document.activeElement.matches('.nj-stands'));
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
// The next request to `url`, answered by the server but its reply held back from the page.
const hold = (page, url) => new Promise((resolve) => {
  page.route(url, async (route) => resolve({ route, response: await route.fetch() }));
});
// Let a held reply through, and wait for the page to act on it.
async function answer(page, { route, response }) {
  const done = page.waitForEvent('requestfinished', { predicate: (q) => q === route.request(), timeout: 5000 });
  await route.fulfill({ response });
  await done;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50))));
}
// Nothing on a board spills over at a phone's widths or a desk's, its tabs are big enough to tap, and the feedback button covers no score.
async function fits(page, cls, name) {
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const at = await page.evaluate((c) => {
      const rows = [...document.querySelectorAll(`.${c} .sx-entry`)], fb = document.querySelector('.fb-open').getBoundingClientRect();
      return { page: document.documentElement.scrollWidth - innerWidth, rows: rows.filter((x) => x.scrollWidth > x.clientWidth + 1).length,
        tabs: [...document.querySelectorAll('.nj-board .switch button')].map((x) => Math.round(x.getBoundingClientRect().height)),
        under: rows.filter((x) => x.querySelector('.sx-score').getBoundingClientRect().right > fb.left).length };
    }, cls);
    assert(at.page <= 0 && !at.rows && !at.under && at.tabs.every((h) => h >= 44), `${width} px: ${JSON.stringify(at)}`);
    await shot(page, `${name}-${width}`);
  }
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };

const sam = await phone();
await r.check('NB1', 'Before a game is over no board stands under it, and none is asked for', async () => {
  const { page, log } = await open(sam);
  let asks = 0;
  page.on('request', (q) => { if (/\/api\/game\/jam(\?|\/all|\/week)/.test(q.url())) asks++; });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  await sleep(300);
  const s = await post(page), up = await page.evaluate(() => !!document.querySelector('.nj-post').getClientRects().length);
  assert(!up && !s.boards && !asks, JSON.stringify({ s, up, asks }));
  // Its foot may lead on to another game; the page's own words never speak of a run.
  const view = await page.evaluate(() => [...document.querySelector('#name-that-jam').children].filter((n) => !n.matches('.mod-more')).map((n) => n.innerText).join('\n'));
  assert(!/Ardmore|Sixer|\brun\b/i.test(view), 'run wording: ' + view);
  assert(!log.posts.length && !log.errors.length, JSON.stringify(log));
  await shot(page, '1-before');
  await page.close();
});

await r.check('NB2', 'A game played on the page goes up only when asked, as the names given; the result says where it would stand, then where it does, and leads to the boards', async () => {
  const { page, log } = await open(sam);
  const { right, wrong } = await songsOf(page);
  await nameAt(page, 1, wrong);
  await nameAt(page, 2, right);
  await formShown(page);
  const before = await post(page);
  assert(before.inResult && before.line === 'Nobody’s on it yet.' && before.link && !before.boards && !log.posts.length, JSON.stringify(before));
  await shot(page, '2-finished');
  await put(page, 'x');
  assert(/2 to 24 characters/.test((await post(page)).status) && !log.posts.length, 'a one-letter name went out');
  await put(page, 'Tractorbeam');
  const s = await post(page), sent = log.posts[0].body;
  assert(s.line === 'You’re 1st of 1.' && !s.form && await onLine(page), JSON.stringify(s));
  assert(Object.keys(sent).sort().join() === 'day,guesses,key,name,night,revealed,website' && JSON.stringify(sent.guesses) === JSON.stringify([[1, wrong.title], [2, right.title]]), JSON.stringify(sent));
  // On a day before the night is scored, there is no night to send and no year was asked for.
  assert(sent.night === '' && sent.revealed === false, JSON.stringify(sent));
  const kept = await page.evaluate(() => ['jam-key', 'sixer-key'].map((k) => !!HUB.storage.get(k)));
  assert(kept.join() === 'true,false', 'keys kept: ' + kept);
  await shot(page, '3-on-the-board');
  await page.click('.nj-boards');
  await rowsShown(page, 1);
  const up = await board(page);
  assert(up.tab === 'today' && up.tabs === 'Today,This week,All time' && !up.others && up.rows.join() === '1|Tractorbeam|you|2 s · 4 points' && up.own === 'You’re 1st of 1.', JSON.stringify(up));
  assert(/New game each day/.test(up.text) && await page.evaluate(() => location.hash) === '#jam-boards', up.text);
  await page.goBack();
  await isUp(page);
  assert((await post(page)).inResult && !ours(log.errors).length, 'Back did not return to the result: ' + log.errors.join('; '));
  await page.close();
});

await r.check('NB3', 'Coming back the same day finds the reader’s place again, with nothing left to fill in', async () => {
  const { page, log } = await open(sam);
  await isUp(page);
  const s = await post(page);
  assert(s.line === 'You’re 1st of 1.' && !s.form && !log.posts.length, JSON.stringify(s));
  await page.close();
});

await r.check('NB4', 'Others join: a name already on the board is refused in words, most points lead, ties share a place and a miss scores none', async () => {
  for (const [name, seed, line] of [['Crickets fan', [[[1, 'RIGHT']], 'won'], '5 would stand 1st of 2.'], ['Mr. Don', [[[2, 'RIGHT']], 'won'], '4 would stand 2nd of 3.']]) {
    const { page } = await open(await phone(), { seed });
    assert((await post(page)).line === line, `${name}: ${(await post(page)).line}`);
    await put(page, name);
    await page.context().close();
  }
  const ctx = await phone(), { page, log } = await open(ctx, { seed: [[[16, 'Nope']], 'lost'] });
  assert((await post(page)).line === '0 would stand 4th of 4.', (await post(page)).line);
  await put(page, 'TRACTORBEAM');
  assert(/Someone else is on today’s board under that name/.test((await post(page)).status), (await post(page)).status);
  await put(page, 'WWWWWWWWWWWWWWWWWWWWWWWW');
  const { page: at, ...s } = await look(ctx);
  assert(s.rows.join(', ') === [
    '1|Crickets fan|1 s · 5 points', '2|Tractorbeam|2 s · 4 points', '2|Mr. Don|2 s · 4 points', '4|WWWWWWWWWWWWWWWWWWWWWWWW|you|not named · 0 points'].join(', '), JSON.stringify(s.rows));
  assert(s.own === 'You’re 4th of 4.' && s.head === 'Today’s board · 4 players' && !ours([...log.errors, ...s.log.errors]).length, JSON.stringify(s));
  for (const width of [390, 320]) {
    for (const p of [page, at]) await p.setViewportSize({ width, height: 844 });
    const over = await at.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth,
      rows: [...document.querySelectorAll('.nj-today .sx-entry')].filter((x) => x.scrollWidth > x.clientWidth + 1).length,
      tallest: Math.round(Math.max(...[...document.querySelectorAll('.nj-today .sx-entry')].map((x) => x.offsetHeight))) }));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over.page <= 0 && wide <= 0 && !over.rows && over.tallest <= 100, `${width} px: ${JSON.stringify({ over, wide })}`);
    await shot(at, `5-four-players-${width}`);
  }
  await ctx.close();
});

await r.check('NB5', 'A game edited in the browser to say it was won is refused, and never reaches the board', async () => {
  const ctx = await phone(), { page } = await open(ctx, { seed: [[[1, 'Nope']], 'won'] });
  await put(page, 'Cheater');
  const s = await post(page), rows = await rowsOf(ctx);
  assert(/^Not added/.test(s.status) && s.form && rows.length === 4 && !/Cheater/.test(rows.join()), JSON.stringify({ s, rows }));
  await ctx.close();
});

await r.check('NB6', 'A day that is over everywhere takes no more scores, and says so; the controls are big enough to tap', async () => {
  const ctx = await phone(), { page } = await open(ctx, { seed: [[[4, 'RIGHT']], 'won'] });
  const sizes = await page.evaluate(() => ['.nj-post .sx-name', '.nj-add', '.nj-boards'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
  assert(sizes.every((h) => h >= 44), 'heights: ' + sizes);
  clock.ahead = BASE_AHEAD + 3 * DAY_MS;
  await put(page, 'Latecomer');
  clock.ahead = BASE_AHEAD;
  const s = await post(page);
  assert(s.status === 'This jam’s day is over, so its board has closed.' && (await rowsOf(ctx)).length === 4, JSON.stringify(s));
  await ctx.close();
});

await r.check('NB7', 'With no game server the jam still plays and its streak still counts; the result and every board say it can’t be reached', async () => {
  const ctx = await phone(), { page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'], offline: true });
  const s = await post(page), stats = await page.evaluate(() => document.querySelector('.nj-stats').textContent);
  assert(/can’t be reached/.test(s.line) && !s.form && /1/.test(stats), JSON.stringify({ s, stats }));
  await shot(page, '6-offline');
  const off = await open(ctx, { offline: true, at: 'jam-boards' });
  await answered(off.page);
  for (const tab of Object.keys(CLASS)) {
    await turnTo(off.page, tab);
    const at = await board(off.page);
    assert(at.tab === tab && /can’t be reached/.test(at.own) && !at.rows.length, JSON.stringify(at));
  }
  assert(!ours([...log.errors, ...off.log.errors]).length, log.errors.join('; '));
  await ctx.close();
});

await r.check('NB8', 'With the server away as the page opened and back as the jam is named, the game can go on the board', async () => {
  const ctx = await phone(), { page, log } = await open(ctx, { offline: true });
  await page.unroute('**/api/game/**');
  await nameAt(page, 1, (await songsOf(page)).right);
  await formShown(page);
  await put(page, 'Signal back');
  const rows = await rowsOf(ctx);
  assert(rows.length === 5 && rows[1] === '1|Signal back|you|1 s · 5 points' && !ours(log.errors).length, JSON.stringify({ rows, errors: log.errors }));
  await ctx.close();
});

await r.check('NB9', 'A game already over when its board failed to load gets the board on the next return to the tab', async () => {
  const { page, log } = await open(await phone(), { seed: [[[8, 'RIGHT']], 'won'], offline: true });
  await page.unroute('**/api/game/**');
  let asks = 0;
  page.on('request', (q) => { if (q.url().includes('/api/game/jam')) asks++; });
  await setHidden(page, true);
  await setHidden(page, false);
  await formShown(page);
  const s = await post(page);
  assert(asks === 1 && s.line === '2 would stand 5th of 6.' && !ours(log.errors).length, JSON.stringify({ asks, s }));
  await page.context().close();
});

await r.check('NB10', 'The result says nothing of the board until it answers; after a save the focus is on the reader’s line and stays through the reload', async () => {
  const { page, log } = await open(await phone());
  const held = [];
  await page.route(BOARD, async (route) => { held.push({ route, response: await route.fetch() }); });
  const asked = async (n) => {
    for (let k = 0; k < 100 && held.length < n; k++) await sleep(50);
    assert(held.length === n, `${held.length} asks for the board, not ${n}`);
  };
  await nameAt(page, 4, (await songsOf(page)).right);
  await asked(1);
  assert(!(await post(page)).line && !(await post(page)).form, 'the board is spoken for before it answers');
  await answer(page, held[0]);
  await put(page, 'Quick hands');
  await asked(2);
  assert(await onLine(page), 'the save did not focus the line');
  await answer(page, held[1]);
  const s = await post(page);
  assert(s.line === 'You’re 5th of 6.' && !s.form && await onLine(page) && !ours(log.errors).length, 'after the reload: ' + JSON.stringify({ s, errors: log.errors }));
  await page.context().close();
});

await r.check('NB11', 'The next day the game goes up by itself under the same name, the reader’s row is found on the new board, and nothing on it matches yesterday’s', async () => {
  clock.ahead = BASE_AHEAD + DAY_MS;
  const { page, log } = await open(sam, { seed: [[[4, 'RIGHT']], 'won'] });
  await isUp(page);
  const by = await post(page);
  assert(!by.form && by.status === 'Your score is up.' && log.posts.length === 1 && log.posts[0].body.name === 'Tractorbeam', JSON.stringify({ by, posts: log.posts }));
  assert(!(await onLine(page)), 'a score that went up by itself took the focus');
  const { page: at, ...s } = await look(sam);
  assert(s.rows.join() === '1|Tractorbeam|you|4 s · 3 points' && !ours([...log.errors, ...s.log.errors]).length, JSON.stringify(s));
  const days = await page.evaluate(async () => {
    const { day } = window.__hub.view('name-that-jam').p;
    return Promise.all([day - 1, day].map(async (d) => (await (await fetch(`/api/game/jam?day=${d}`)).json()).data.entries));
  });
  const ids = days.map((entries) => entries.find((e) => e.name === 'Tractorbeam').player);
  assert(days[0].length === 6 && ids[0] !== ids[1], JSON.stringify(ids));
  clock.ahead = BASE_AHEAD;
  await at.close();
  await page.close();
});

await r.check('NB12', 'Leaving while a save is on its way draws nothing more, and coming back the same day finds the reader’s place, with nothing left to fill in', async () => {
  const ctx = await phone(), { page, log } = await open(ctx, { seed: [[[8, 'RIGHT']], 'won'] });
  const sent = hold(page, SAVE);
  await page.fill('.nj-post .sx-name', 'Gone early');
  await page.click('.nj-add');
  const reply = await sent;
  await page.evaluate(() => { window.leftPost = document.querySelector('.nj-post'); window.__hub.open('home'); });
  const left = () => page.evaluate(() => [window.__hub.active(), window.leftPost.isConnected, window.leftPost.querySelector('.nj-stands').textContent, document.querySelectorAll('.nj-post').length].join());
  const before = await left();
  let asks = 0;
  page.on('request', (q) => { if (q.url().includes('/api/game/jam')) asks++; });
  await answer(page, reply);
  assert(await left() === before && asks === 0, `after leaving: ${before} became ${await left()}, ${asks} asks`);
  await page.evaluate(() => window.__hub.open('name-that-jam'));
  await isUp(page);
  const s = await post(page), rows = await rowsOf(ctx);
  assert(rows.includes('6|Gone early|you|8 s · 2 points') && s.line === 'You’re 6th of 7.' && !s.form && !ours(log.errors).length, JSON.stringify({ s, rows, errors: log.errors }));
  await ctx.close();
});

await r.check('NB13', 'Back on the page before a save’s reply is in, the reader’s place is theirs as soon as the board loads', async () => {
  const { page, log } = await open(await phone(), { seed: [[[16, 'RIGHT']], 'won'] });
  const sent = hold(page, SAVE);
  await page.fill('.nj-post .sx-name', 'Back already');
  await page.click('.nj-add');
  const saved = await sent, asked = hold(page, BOARD);
  await page.evaluate(() => { window.__hub.open('home'); window.__hub.open('name-that-jam'); });
  const loaded = await asked;
  await answer(page, saved);
  await answer(page, loaded);
  await isUp(page);
  const s = await post(page);
  assert(s.line === 'You’re 7th of 8.' && !s.form && !ours(log.errors).length, JSON.stringify({ s, errors: log.errors }));
  await page.context().close();
});

await r.check('NB14', 'On a day that scores the night, the night goes up with the game, the server scores it out of ten and the board says the night was found', async () => {
  const from = await (async () => { const p = await sam.newPage(); await mockTapes(p); await p.goto(`${base}/#name-that-jam`);
    await p.waitForFunction(() => window.HUB && window.HUB.jamGame); const n = await p.evaluate(() => window.HUB.jamGame.NIGHTS_FROM); await p.close(); return n; })();
  const ctx = await phone();
  clock.ahead = Date.UTC(2026, 11, 11 + from, 17) - Date.now();
  const { page, log } = await open(ctx);
  const { right } = await songsOf(page);
  const mine = await page.evaluate(() => { const v = window.__hub.view('name-that-jam'); return window.__hub.ctx().data.showKey[v.p.take.show.i]; });
  await nameAt(page, 2, right);
  // The song alone does not finish the day, so there is nothing to put on the board yet.
  assert(!(await post(page)).form, 'the board asked for a name while the night was still open');
  await page.click(`.nj-nyear[data-year="${mine.slice(0, 4)}"]`);
  await page.click(`.nj-night[data-key="${mine}"]`);
  await page.click('.nj-ncall');
  await formShown(page);
  await put(page, 'Night owl');
  const { page: at, ...s } = await look(ctx), sent = log.posts[0].body;
  // Four for the song at two seconds, three for the night, two more for both.
  assert(s.rows.join() === '1|Night owl|you|2 s · and the night · 9 points' && s.own === 'You’re 1st of 1.', JSON.stringify(s));
  assert(sent.night === mine && sent.revealed === false, JSON.stringify(sent));
  // The night the reader picked is never sent back, and neither is the song.
  const text = JSON.stringify(await page.evaluate(() => fetch(location.origin + '/api/game/jam?day=' + window.__hub.view('name-that-jam').p.day).then((x) => x.json())));
  for (const hidden of [mine, right.title, 'revealed']) assert(!text.includes(hidden), hidden);
  assert(!ours(log.errors).length, log.errors.slice(0, 3).join('; '));
  await shot(at, '14-night');
  await ctx.close();
  clock.ahead = BASE_AHEAD;
  return s.rows[0];
});

const ALL = '**/api/game/jam/all', WEEK = '**/api/game/jam/week';

await r.check('NB15', 'Today’s board is the one shown first; All time adds the reader’s days up under their name, and asks nothing until it is pressed', async () => {
  const { page, log, ...first } = await look(sam);
  assert(first.tab === 'today' && !first.others && first.head === 'Today’s board · 8 players' && !log.posts.length, JSON.stringify({ first, posts: log.posts }));
  await turnTo(page, 'all-time');
  const s = await board(page);
  // Four points on #11 and three on #12 (NB2, NB11); Night owl's nine came on one day (NB14).
  assert(s.tab === 'all-time' && !s.others && s.head === 'All-time board · 9 players', JSON.stringify(s));
  assert(s.rows[0] === '1|Night owl|9 points · 1 day' && s.rows[1] === '2|Tractorbeam|you|7 points · 2 days' && s.own === 'You’re 2nd of 9.', JSON.stringify(s));
  assert(/Days before 26 December were worth up to 5 points, later days up to 10\./.test(s.text), s.text);
  assert(log.posts.length === 1 && log.posts[0].url === '/api/game/jam/all' && Object.keys(log.posts[0].body).join() === 'key', 'what was sent');
  await turnTo(page, 'today');
  assert((await board(page)).head === first.head && !ours(log.errors).length, JSON.stringify(log.errors));
  await page.close();
});

await r.check('NB16', 'With more than 20 players the reader’s own row stands under the first 20, on a phone and a desk, with nothing spilling over', async () => {
  for (let i = 0; i < 20; i++) await store.saveJam({ day: 20 + (i % 3), keyHash: String(i).padStart(64, '0'), name: i ? `Fan ${i}` : 'WWWWWWWWWWWWWWWWWWWWWWWW', secs: 1, points: 10 });
  const { page, log, ...s } = await look(sam, 'all-time');
  assert(s.rows.length === 21 && s.rows[20] === '22|Tractorbeam|you|7 points · 2 days' && s.own === 'You’re 22nd of 29.', JSON.stringify(s));
  await fits(page, 'nj-all', '16-all-time');
  assert(!ours(log.errors).length, log.errors.join('; '));
  await page.close();
});

await r.check('NB17', 'A reader never on a board sends no key and sees no row of their own; a game put up today is in both totals at the next look', async () => {
  const ctx = await phone(), { page } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] });
  for (const tab of ['week', 'all-time']) {
    const before = await look(ctx, tab), body = before.log.posts[0].body;
    assert(before.rows.length && !before.own && !before.rows.some((x) => /\|you\|/.test(x)), JSON.stringify(before.rows));
    assert(!('key' in body) && !(await page.evaluate(() => HUB.storage.get('jam-key'))), 'a key was made just to look');
    await before.page.close();
  }
  await put(page, 'Fresh ears');
  assert(/\|Fresh ears\|you\|5 of 70$/.test((await rowsOf(ctx, 'week')).find((x) => /\|you\|/.test(x))), 'the week');
  assert(/\|Fresh ears\|you\|5 points · 1 day$/.test((await rowsOf(ctx, 'all-time')).at(-1)), 'all time');
  await ctx.close();
});

await r.check('NB18', 'A board that can’t be reached says so and is asked for again on the next return; an empty one says so', async () => {
  for (const [tab, url, title] of [['week', WEEK, 'This week'], ['all-time', ALL, 'All-time board']]) {
    const { page, log } = await look(await phone());
    await page.route(url, (route) => route.abort());
    await turnTo(page, tab);
    const off = await board(page);
    assert(/can’t be reached/.test(off.own) && !off.rows.length, JSON.stringify(off));
    await page.unroute(url);
    await page.route(url, (route) => route.fulfill({ json: { success: true, data: { players: 0, entries: [], mine: null } } }));
    await setHidden(page, true);
    await setHidden(page, false);
    await page.waitForFunction((c) => /Nobody/.test(document.querySelector(`.${c} .nj-own`).textContent), CLASS[tab], { timeout: 5000 });
    const s = await board(page);
    assert(s.own === 'Nobody’s on it yet.' && s.head === title && !s.rows.length && !ours(log.errors).length, JSON.stringify(s));
    await page.context().close();
  }
});

await r.check('NB19', 'The all-time link lands on that tab of the boards’ screen, and its way back to the game works', async () => {
  const { page, log } = await open(await phone(), { at: 'call-the-jam-all-time' });
  await answered(page);
  const s = await board(page);
  assert(s.tab === 'all-time' && s.rows.length === 20 && await page.evaluate(() => location.hash) === '#jam-boards', JSON.stringify(s));
  await page.click('.nj-togame');
  await page.waitForFunction(() => window.__hub.active() === 'name-that-jam', null, { timeout: 5000 });
  assert(!ours(log.errors).length, log.errors.join('; '));
  await page.context().close();
});

// What the store has counted for a day, as { [step]: reached }.
const counted = async (day) => Object.fromEntries((await store.jamSteps(day)).map((s) => [s.step, s.reached]));
const dayOf = (page) => page.evaluate(() => window.__hub.view('name-that-jam').p.day);
const stepsSent = (log) => log.steps.map((s) => s.body.step).join();
async function until(what, ok) {
  for (let i = 0; i < 50; i++) { if (await ok()) return; await sleep(100); }
  throw new Error(what);
}

await r.check('NB20', 'Each step of a game is told once, as a day and a step with no cookie: more listens, names and a reload add nothing', async () => {
  clock.ahead = BASE_AHEAD + DAY_MS;
  const ctx = await phone();
  await ctx.addCookies([{ name: 'someone', value: 'me', url: base }]);
  const day = jamGame.dayNumber(new Date(Date.now() + clock.ahead)), before = await counted(day);
  const { page, log } = await open(ctx);
  assert(await dayOf(page) === day, 'the page plays another day');
  const sent = [];
  page.on('request', (q) => { if (q.url().endsWith('/step')) sent.push(q.allHeaders()); });
  const { right, wrong } = await songsOf(page);
  await nameAt(page, 1, wrong);
  await nameAt(page, 2, right);
  await page.waitForFunction(() => !document.querySelector('.nj-end').hidden, null, { timeout: 5000 });
  await until('the steps never went: ' + stepsSent(log), () => log.steps.length >= 4);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'name-that-jam', null, { timeout: 20000 });
  await sleep(500);
  assert(stepsSent(log) === 'opened,heard,named,finished', stepsSent(log));
  assert(log.steps.every((s) => s.url === '/api/game/jam/step' && Object.keys(s.body).sort().join() === 'day,step' && s.body.day === day), JSON.stringify(log.steps));
  const headers = await Promise.all(sent);
  assert(headers.length === 3 && headers.every((h) => !h.cookie), 'a cookie went with a step: ' + JSON.stringify(headers));
  const now = await counted(day);
  for (const step of ['opened', 'heard', 'named', 'finished']) assert(now[step] === (before[step] || 0) + 1, `${step}: ${before[step]} became ${now[step]}`);
  const kept = await page.evaluate(() => [HUB.storage.get('jam-steps'), HUB.storage.get('jam-key')]);
  assert(kept[0] === JSON.stringify({ [day]: ['opened', 'heard', 'named', 'finished'] }) && kept[1] === null, 'kept: ' + kept);
  assert(!ours(log.errors).length, log.errors.join('; '));
  await ctx.close();
  clock.ahead = BASE_AHEAD;
});

await r.check('NB21', 'Once the night is scored, its two steps are counted: got to with the song settled, picked only by a pick; a game with no server to tell plays on', async () => {
  const from = await (async () => { const { page } = await open(await phone()); const n = await page.evaluate(() => HUB.jamGame.NIGHTS_FROM); await page.context().close(); return n; })();
  clock.ahead = Date.UTC(2026, 11, 11 + from, 17) - Date.now();
  const play = async (finish, o) => {
    const { page, log } = await open(await phone(), o);
    await nameAt(page, 1, (await songsOf(page)).right);
    await page.waitForFunction(() => !document.querySelector('.nj-nights').hidden, null, { timeout: 20000 });
    const asked = stepsSent(log);
    await finish(page);
    await page.waitForFunction(() => !document.querySelector('.nj-end').hidden, null, { timeout: 5000 });
    await sleep(200);
    const out = [asked, stepsSent(log)];
    assert(!ours(log.errors).length, log.errors.join('; '));
    await page.context().close();
    return out;
  };
  const callOne = async (page) => { for (const q of ['.nj-nyear', '.nj-night', '.nj-ncall']) await page.click(q); };
  const picked = await play(callOne);
  assert(picked.join(' > ') === 'opened,heard,named,night > opened,heard,named,night,night-picked,finished', picked.join(' > '));
  const none = await play(async (page) => { await page.click('.nj-nskip'); await page.click('.nj-ncall'); });
  assert(none[1] === 'opened,heard,named,night,finished', none[1]);
  await play(callOne, { offline: true });
  clock.ahead = BASE_AHEAD;
});

const box = (page) => page.evaluate(() => { const n = document.querySelector('.nj-auto'), i = n.querySelector('input'); return { shown: !!n.getClientRects().length, on: i.checked, tall: Math.round(n.getBoundingClientRect().height) }; });
const nextDay = (n) => { clock.ahead = BASE_AHEAD + n * DAY_MS; };

await r.check('NB22', 'The box beside the name is ticked, and unticked before the first save it keeps the board asking each day, with the name filled in', async () => {
  const ctx = await phone();
  let { page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] });
  const first = await box(page);
  assert(first.shown && first.on && first.tall >= 44, JSON.stringify(first));
  await page.click('.nj-auto');
  await put(page, 'One at a time');
  assert((await box(page)).shown && !(await box(page)).on, 'the choice was lost with the save');
  await page.close();
  nextDay(1);
  ({ page, log } = await open(ctx, { seed: [[[2, 'RIGHT']], 'won'] }));
  await formShown(page);
  assert(!log.posts.length && !(await box(page)).on && await page.inputValue('.nj-post .sx-name') === 'One at a time', JSON.stringify(log.posts));
  // Ticked beside the form it sends nothing until the button is pressed, and a reload before that still asks.
  await page.click('.nj-auto');
  await page.reload({ waitUntil: 'load' });
  await formShown(page);
  assert(!log.posts.length, 'a tick alone sent the score');
  await ctx.close();
  clock.ahead = BASE_AHEAD;
});

await r.check('NB23', 'A game played through goes up by itself the day after, once; unticked before the next is played, that one waits to be asked', async () => {
  const ctx = await phone();
  let { page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] });
  await put(page, 'Every day');
  await page.close();
  nextDay(1);
  ({ page, log } = await open(ctx));
  assert((await box(page)).shown && (await box(page)).on && !log.posts.length, 'the box is not there before the game');
  await nameAt(page, 2, (await songsOf(page)).right);
  await isUp(page);
  assert(log.posts.length === 1 && !(await post(page)).form, JSON.stringify(log.posts));
  await shot(page, '23-by-itself');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  await isUp(page);
  assert(log.posts.length === 1, 'a reload sent it again');
  await page.close();
  nextDay(2);
  ({ page, log } = await open(ctx));
  await page.click('.nj-auto');
  await nameAt(page, 1, (await songsOf(page)).right);
  await formShown(page);
  assert(!log.posts.length && !ours(log.errors).length, JSON.stringify(log));
  await ctx.close();
  clock.ahead = BASE_AHEAD;
});

await r.check('NB24', 'A name someone else took first that day is said in words and the form comes back, once, for another', async () => {
  const ctx = await phone(), other = await phone();
  let { page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] });
  await put(page, 'Shared name');
  await page.close();
  nextDay(1);
  ({ page } = await open(other, { seed: [[[1, 'RIGHT']], 'won'] }));
  await put(page, 'Shared name');
  await other.close();
  ({ page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] }));
  await formShown(page);
  assert(/Someone else is on today’s board under that name/.test((await post(page)).status) && log.posts.length === 1, JSON.stringify(await post(page)));
  await put(page, 'Another name');
  await isUp(page);
  assert(log.posts.length === 2 && (await box(page)).on, JSON.stringify(log.posts));
  await ctx.close();
  clock.ahead = BASE_AHEAD;
});

await r.check('NB25', 'A name kept from before scores went up by themselves is filled in and asked for once more, never sent unasked', async () => {
  const ctx = await phone();
  await ctx.addInitScript(() => { if (!localStorage.getItem('long-segue:jam-board')) localStorage.setItem('long-segue:jam-board', JSON.stringify({ name: 'Old hand', player: 'abc' })); });
  const { page, log } = await open(ctx, { seed: [[[4, 'RIGHT']], 'won'] });
  await formShown(page);
  const b0 = await box(page);
  assert(!log.posts.length && b0.shown && b0.on && await page.inputValue('.nj-post .sx-name') === 'Old hand', JSON.stringify({ b0, posts: log.posts }));
  await page.click('.nj-add');
  await isUp(page);
  const kept = await page.evaluate(() => { const v = window.__hub.view('name-that-jam').p.day, k = JSON.parse(HUB.storage.get('jam-board')); return [k.name, k.auto, k.day === v].join(); });
  assert(kept === 'Old hand,true,true' && !ours(log.errors).length, kept);
  await ctx.close();
});

await r.check('NB26', 'With the week and All time read already, a game that goes up by itself is in both at the next turn', async () => {
  const ctx = await phone();
  let { page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] });
  await put(page, 'Always looking');
  await page.close();
  nextDay(1);
  const { page: at } = await look(ctx, 'all-time');
  const ownRow = async () => (await board(at)).rows.find((x) => /\|you\|/.test(x)) || '';
  assert(/\|Always looking\|you\|5 points · 1 day$/.test(await ownRow()), await ownRow());
  ({ page, log } = await open(ctx));
  await nameAt(page, 2, (await songsOf(page)).right);
  await isUp(page);
  await turnTo(at, 'week');
  await until('the week never took in the new score', async () => /\|Always looking\|you\|9 of 70$/.test(await ownRow()));
  await turnTo(at, 'all-time');
  await until('the all-time row never took in the new score', async () => /\|Always looking\|you\|9 points · 2 days$/.test(await ownRow()));
  assert(log.posts.length === 1 && !ours(log.errors).length, JSON.stringify({ posts: log.posts, errors: log.errors }));
  await ctx.close();
  clock.ahead = BASE_AHEAD;
});

// A week in the past of these checks' clock and clear of every game above: #31 to #37, Monday 11 to Sunday 17 January 2027.
const PAST_WEEK = 31;
const WEEKS = { tractorbeam: [10, 7, 9, 4, 10, 8, 10], crystal_b: [3, 8, null, 5, 7, 9, 8], shimmy_kev: [4, null, 5, 5, 0, 3, 4], 'helicopter mom': [2, 3, null, null, 5, 1, null], WWWWWWWWWWWWWWWWWWWWWWWW: [null, 10, 10, 10, null, null, null] };
const onDay = (day) => { clock.ahead = Date.UTC(2026, 11, 11 + day, 17) - Date.now(); };

await r.check('NB27', 'This week: each player’s seven days as bars, brighter for more points and hollow for a day not played, and a total out of 70', async () => {
  for (const [i, [name, points]] of Object.entries(WEEKS).entries()) {
    for (const [d, p] of points.entries()) if (p !== null) await store.saveJam({ day: PAST_WEEK + d, keyHash: String(i).repeat(64).replace(/^./, 'e'), name, secs: 1, points: p });
  }
  onDay(PAST_WEEK + 6);
  const { page, log, ...s } = await look(await phone(), 'week');
  assert(s.head === 'This week · 5 players' && /Ends Sunday at midnight, and a fresh one starts on Monday\.$/m.test(s.text) && !/26 December/.test(s.text), s.text);
  assert(s.rows.join(', ') === '1|tractorbeam|58 of 70, 2|crystal_b|40 of 70, 3|WWWWWWWWWWWWWWWWWWWWWWWW|30 of 70, 4|shimmy_kev|21 of 70, 5|helicopter mom|11 of 70', s.rows.join(', '));
  assert(s.heat[3] === 'Monday 4, Tuesday not played, Wednesday 5, Thursday 5, Friday 0, Saturday 3, Sunday 4', s.heat[3]);
  assert(JSON.stringify(log.posts.map((x) => [x.url, x.body])) === JSON.stringify([['/api/game/jam/week', { day: PAST_WEEK + 6 }]]), JSON.stringify(log.posts));
  const drawn = await page.evaluate(() => [...document.querySelectorAll('.nj-heat')].map((x) => [...x.children].map((i) => { const c = getComputedStyle(i); return [i.className, c.backgroundColor, c.boxShadow !== 'none'].join('|'); })));
  assert(drawn.every((x) => x.length === 7) && drawn[0][0] === drawn[0][4] && new Set(drawn[0]).size === 5, JSON.stringify(drawn[0]));
  assert(/^off\|.*\|true$/.test(drawn[3][1]) && /^\|.*\|false$/.test(drawn[3][4]) && drawn[3][1] !== drawn[3][4], 'a day not played looks like one that scored none: ' + JSON.stringify(drawn[3]));
  await fits(page, 'nj-wk', '27-week');
  assert(!ours(log.errors).length, log.errors.join('; '));
  await page.context().close();
  clock.ahead = BASE_AHEAD;
});

await r.check('NB28', 'On Monday the week’s board starts over, and midweek a day still to come is not told as missed', async () => {
  onDay(PAST_WEEK + 7);
  const monday = await look(await phone(), 'week');
  assert(monday.own === 'Nobody’s on it yet.' && !monday.rows.length, JSON.stringify(monday.rows));
  await monday.page.context().close();
  onDay(PAST_WEEK + 1);
  const { page, heat } = await look(await phone(), 'week');
  assert(heat.at(-1) === 'Monday 2, Tuesday 3, Friday 5, Saturday 1', 'days to come: ' + heat.at(-1));
  await page.context().close();
  clock.ahead = BASE_AHEAD;
  // The week the rules changed in says what its earlier days were worth.
  const early = await look(await phone(), 'week');
  assert(/Days before 26 December were worth up to 5 points, later days up to 10\./.test(early.text), early.text);
  await early.page.context().close();
});

await r.check('NB29', 'A score an admin removes is gone from the week, its bar with it', async () => {
  onDay(PAST_WEEK + 6);
  const sunday = (await store.jams(PAST_WEEK + 6)).find((x) => x.name === 'tractorbeam');
  await store.moderateJam({ day: PAST_WEEK + 6, player: sunday.player, action: 'remove-score' });
  const { page, rows, heat } = await look(await phone(), 'week');
  assert(rows[0] === '1|tractorbeam|48 of 70' && /Sunday not played$/.test(heat[0]), rows[0] + heat[0]);
  await page.context().close();
  clock.ahead = BASE_AHEAD;
});

await r.check('NB30', 'A screen left open past midnight is on the new day at the next return, tab or Try; a return on the same day moves nothing', async () => {
  onDay(PAST_WEEK + 6);
  const { page, log, ...sunday } = await look(await phone(), 'week');
  const midnight = async (day) => { onDay(day); await page.clock.setSystemTime(Date.now() + clock.ahead); };
  const back = async () => { await setHidden(page, true); await setHidden(page, false); };
  const lastAsk = () => log.posts.at(-1).body.day;
  assert(sunday.rows.length === 5 && lastAsk() === PAST_WEEK + 6, JSON.stringify(sunday));

  await page.setViewportSize({ width: 390, height: 400 });
  const still = () => page.evaluate(() => [window.keptBoard === document.querySelector('.nj-board'), document.activeElement.dataset.board, Math.round(scrollY)].join());
  await page.evaluate(() => { window.keptBoard = document.querySelector('.nj-board'); document.querySelector('[data-board="week"]').focus(); scrollTo(0, 120); });
  const before = await still(), asked = log.posts.length;
  await back();
  assert(/^true,week,[1-9]/.test(before) && await still() === before && log.posts.length === asked, `${before} became ${await still()}`);

  await midnight(PAST_WEEK + 7);
  await back();
  await answered(page);
  const monday = await board(page);
  assert(monday.tab === 'week' && monday.own === 'Nobody’s on it yet.' && !monday.rows.length && lastAsk() === PAST_WEEK + 7, JSON.stringify(monday));

  await midnight(PAST_WEEK + 8);
  const [ask] = await Promise.all([page.waitForRequest(BOARD), turnTo(page, 'today')]);
  assert(ask.url().endsWith(`day=${PAST_WEEK + 8}`) && (await board(page)).tab === 'today', ask.url());

  await midnight(PAST_WEEK + 14);
  await page.selectOption('.try-pick', '0');
  await answered(page);
  const said = await page.textContent('.try-answer');
  assert(/ends on Sunday, 31 January,/.test(said) && (await board(page)).tab === 'week' && lastAsk() === PAST_WEEK + 14, said);
  assert(!ours(log.errors).length, log.errors.join('; '));
  await page.context().close();
  clock.ahead = BASE_AHEAD;
});

const failed = r.summary();
await b.close();
server.close();
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
