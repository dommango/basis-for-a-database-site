// Acceptance checks for Name That Jam's daily and all-time boards: NB1 to NB26, on phones, against the real game server.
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
async function open(ctx, { seed, offline } = {}) {
  const page = await ctx.newPage();
  const log = { errors: [], posts: [], steps: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => { if (q.method() === 'POST') log[q.url().endsWith('/step') ? 'steps' : 'posts'].push({ url: q.url().slice(base.length), body: q.postDataJSON() }); });
  await page.clock.install({ time: Date.now() + clock.ahead });
  if (offline) await page.route('**/api/game/**', (route) => route.abort());
  const ready = () => page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'name-that-jam'
    && !document.querySelector('.nj-board').hidden, null, { timeout: 20000 });
  await mockTapes(page);
  await page.goto(`${base}/#name-that-jam`, { waitUntil: 'load' });
  await ready();
  if (seed) {
    await page.evaluate(([guesses, won]) => {
      const { day, title } = window.__hub.view('name-that-jam').p, g = guesses.map(([s, t]) => [s, t === 'RIGHT' ? title : t]);
      HUB.storage.set('jam', JSON.stringify({ days: { [day]: { h: g[g.length - 1][0], g, r: won } } }));
    }, seed);
    await page.reload({ waitUntil: 'load' });
    await ready();
  }
  r.setPage(page);
  return { page, log };
}

const board = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(`.nj-board ${s}`), shown = (s) => !!q(s).getClientRects().length;
  return { head: q('.sx-h').textContent, text: document.querySelector('.nj-board').innerText, form: shown('.nj-join'),
    own: shown('.nj-own') ? q('.nj-own').textContent : '', status: q('.sx-status').textContent,
    rows: [...document.querySelectorAll('.nj-board .sx-entry')].map((x) => [...x.querySelectorAll('.sx-rank,b,.sx-you-tag,.sx-score')].map((y) => y.textContent).join('|')) };
});
async function put(page, name) {
  await page.fill('.nj-board .sx-name', name);
  await page.click('.nj-add');
  await page.waitForFunction(() => !document.querySelector('.nj-add').disabled, null, { timeout: 5000 });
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
const rowsShown = (page, n) => page.waitForFunction((k) => document.querySelectorAll('.nj-board .sx-entry').length === k, n, { timeout: 5000 });
const onOwnRow = (page) => page.evaluate(() => document.activeElement.matches('.nj-board .sx-you'));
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
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };

const sam = await phone();
await r.check('NB1', 'Before a game is over the day’s board is there to read, says it is new each day, and asks for nothing', async () => {
  const { page, log } = await open(sam);
  const s = await board(page);
  assert(s.head === 'Today’s board' && s.own === 'Nobody’s on it yet.' && !s.form && !s.rows.length, JSON.stringify(s));
  assert(/New game each day/.test(s.text), s.text);
  // Its foot may lead on to another game; the page's own words never speak of a run.
  const view = await page.evaluate(() => [...document.querySelector('#name-that-jam').children].filter((n) => !n.matches('.mod-more')).map((n) => n.innerText).join('\n'));
  assert(!/Ardmore|Sixer|\brun\b/i.test(view), 'run wording: ' + view);
  assert(!log.posts.length && !log.errors.length, JSON.stringify(log));
  await shot(page, '1-before');
  await page.close();
});

await r.check('NB2', 'A game played on the page goes up only when asked, as the names given, and comes back scored on the reader’s own row', async () => {
  const { page, log } = await open(sam);
  const { right, wrong } = await songsOf(page);
  await nameAt(page, 1, wrong);
  await nameAt(page, 2, right);
  await page.waitForFunction(() => !document.querySelector('.nj-end').hidden, null, { timeout: 5000 });
  assert((await board(page)).form && !log.posts.length, 'sent before it was asked to');
  await shot(page, '2-finished');
  await put(page, 'x');
  assert(/2 to 24 characters/.test((await board(page)).status) && !log.posts.length, 'a one-letter name went out');
  await put(page, 'Tractorbeam');
  const s = await board(page), sent = log.posts[0].body;
  assert(s.rows.join() === '1|Tractorbeam|you|2 s · 4 points' && s.own === 'You’re 1st of 1.' && !s.form, JSON.stringify(s));
  assert(Object.keys(sent).sort().join() === 'day,guesses,key,name,night,revealed,website' && JSON.stringify(sent.guesses) === JSON.stringify([[1, wrong.title], [2, right.title]]), JSON.stringify(sent));
  // On a day before the night is scored, there is no night to send and no year was asked for.
  assert(sent.night === '' && sent.revealed === false, JSON.stringify(sent));
  const kept = await page.evaluate(() => ['jam-key', 'sixer-key'].map((k) => !!HUB.storage.get(k)));
  assert(kept.join() === 'true,false', 'keys kept: ' + kept);
  assert(!ours(log.errors).length, log.errors.join('; '));
  await shot(page, '3-on-the-board');
  await page.close();
});

await r.check('NB3', 'Coming back the same day finds the reader’s row again, with nothing left to fill in', async () => {
  const { page, log } = await open(sam);
  const s = await board(page);
  assert(s.rows.join() === '1|Tractorbeam|you|2 s · 4 points' && !s.form && !log.posts.length, JSON.stringify(s));
  await page.close();
});

await r.check('NB4', 'Others join: a name already on the board is refused in words, most points lead, ties share a place and a miss scores none', async () => {
  for (const [name, seed] of [['Crickets fan', [[[1, 'RIGHT']], 'won']], ['Mr. Don', [[[2, 'RIGHT']], 'won']]]) {
    const { page } = await open(await phone(), { seed });
    await put(page, name);
    await page.context().close();
  }
  const { page, log } = await open(await phone(), { seed: [[[16, 'Nope']], 'lost'] });
  await put(page, 'TRACTORBEAM');
  assert(/Someone else is on today’s board under that name/.test((await board(page)).status), (await board(page)).status);
  await put(page, 'WWWWWWWWWWWWWWWWWWWWWWWW');
  const s = await board(page);
  assert(s.rows.join(', ') === [
    '1|Crickets fan|1 s · 5 points', '2|Tractorbeam|2 s · 4 points', '2|Mr. Don|2 s · 4 points', '4|WWWWWWWWWWWWWWWWWWWWWWWW|you|not named · 0 points'].join(', '), JSON.stringify(s.rows));
  assert(s.own === 'You’re 4th of 4.' && s.head === 'Today’s board · 4 players' && !ours(log.errors).length, JSON.stringify(s));
  await shot(page, '4-four-players');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const over = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth,
      rows: [...document.querySelectorAll('.nj-board .sx-entry')].filter((x) => x.scrollWidth > x.clientWidth + 1).length,
      tallest: Math.round(Math.max(...[...document.querySelectorAll('.nj-board .sx-entry')].map((x) => x.offsetHeight))) }));
    assert(over.page <= 0 && !over.rows && over.tallest <= 100, `${width} px: ${JSON.stringify(over)}`);
    await shot(page, `5-four-players-${width}`);
  }
  await page.context().close();
});

await r.check('NB5', 'A game edited in the browser to say it was won is refused, and never reaches the board', async () => {
  const { page } = await open(await phone(), { seed: [[[1, 'Nope']], 'won'] });
  await put(page, 'Cheater');
  const s = await board(page);
  assert(/^Not added/.test(s.status) && s.form && s.rows.length === 4 && !/Cheater/.test(s.rows.join()), JSON.stringify(s));
  await page.context().close();
});

await r.check('NB6', 'A day that is over everywhere takes no more scores, and says so; the controls are big enough to tap', async () => {
  const { page } = await open(await phone(), { seed: [[[4, 'RIGHT']], 'won'] });
  const sizes = await page.evaluate(() => ['.nj-board .sx-name', '.nj-add'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
  assert(sizes.every((h) => h >= 44), 'heights: ' + sizes);
  clock.ahead = BASE_AHEAD + 3 * DAY_MS;
  await put(page, 'Latecomer');
  clock.ahead = BASE_AHEAD;
  const s = await board(page);
  assert(s.status === 'This jam’s day is over, so its board has closed.' && s.rows.length === 4, JSON.stringify(s));
  await page.context().close();
});

await r.check('NB7', 'With no game server the jam still plays and its streak still counts; the board says it can’t be reached', async () => {
  const { page, log } = await open(await phone(), { seed: [[[1, 'RIGHT']], 'won'], offline: true });
  const s = await board(page), stats = await page.evaluate(() => document.querySelector('.nj-stats').textContent);
  assert(/can’t be reached/.test(s.own) && !s.form && !s.rows.length && /1/.test(stats), JSON.stringify({ s, stats }));
  assert(!ours(log.errors).length, log.errors.join('; '));
  await shot(page, '6-offline');
  await page.context().close();
});

await r.check('NB8', 'A board that failed to load as the page opened is asked for again when the jam is named, and the game can go on it', async () => {
  const { page, log } = await open(await phone(), { offline: true });
  assert(/can’t be reached/.test((await board(page)).own), 'the first load did not fail');
  await page.unroute('**/api/game/**');
  await nameAt(page, 1, (await songsOf(page)).right);
  await formShown(page);
  assert((await board(page)).rows.length === 4, JSON.stringify(await board(page)));
  await put(page, 'Signal back');
  await rowsShown(page, 5);
  const s = await board(page);
  assert(s.rows[1] === '1|Signal back|you|1 s · 5 points' && !ours(log.errors).length, JSON.stringify({ s, errors: log.errors }));
  await page.context().close();
});

await r.check('NB9', 'A game already over when its board failed to load gets the board on the next return to the tab', async () => {
  const { page, log } = await open(await phone(), { seed: [[[8, 'RIGHT']], 'won'], offline: true });
  await page.unroute('**/api/game/**');
  let asks = 0;
  page.on('request', (q) => { if (q.url().includes('/api/game/jam')) asks++; });
  await setHidden(page, true);
  await setHidden(page, false);
  await formShown(page);
  assert(asks === 1, `${asks} asks for one return to the tab`);
  const s = await board(page);
  assert(s.rows.length === 5 && !/can’t be reached/.test(s.text) && !ours(log.errors).length, JSON.stringify(s));
  await page.context().close();
});

await r.check('NB10', 'After a save, focus stays on the reader’s own row through the reload, and an older answer arriving late changes nothing', async () => {
  const { page, log } = await open(await phone());
  const held = [];
  await page.route(BOARD, async (route) => { held.push({ route, response: await route.fetch() }); });
  const asked = async (n) => {
    for (let k = 0; k < 100 && held.length < n; k++) await sleep(50);
    assert(held.length === n, `${held.length} asks for the board, not ${n}`);
  };
  await nameAt(page, 4, (await songsOf(page)).right);
  await asked(1);
  await put(page, 'Quick hands');
  await asked(2);
  assert(await onOwnRow(page), 'the save did not focus the row');
  await answer(page, held[0]);
  const late = await board(page);
  assert(late.rows.some((x) => /Quick hands\|you/.test(x)) && !late.form && await onOwnRow(page), 'after the older answer: ' + JSON.stringify(late));
  await page.evaluate(() => { window.oldRow = document.activeElement; });
  await answer(page, held[1]);
  const s = await board(page);
  assert(await page.evaluate(() => !window.oldRow.isConnected), 'the reload never redrew the board');
  assert(s.rows.length === 6 && await onOwnRow(page) && !ours(log.errors).length, 'after the reload: ' + JSON.stringify({ s, errors: log.errors }));
  await page.context().close();
});

await r.check('NB11', 'The next day the game goes up by itself under the same name, the reader’s row is found on the new board, and nothing on it matches yesterday’s', async () => {
  clock.ahead = BASE_AHEAD + DAY_MS;
  const { page, log } = await open(sam, { seed: [[[4, 'RIGHT']], 'won'] });
  await rowsShown(page, 1);
  const by = await board(page);
  assert(!by.form && by.status === 'Your score is up.' && log.posts.length === 1 && log.posts[0].body.name === 'Tractorbeam', JSON.stringify({ by, posts: log.posts }));
  assert(!(await onOwnRow(page)), 'a score that went up by itself took the focus');
  await page.close();
  const again = await open(sam);
  const s = await board(again.page);
  assert(s.rows.join() === '1|Tractorbeam|you|4 s · 3 points' && !s.form && !ours([...log.errors, ...again.log.errors]).length, JSON.stringify(s));
  const days = await again.page.evaluate(async () => {
    const { day } = window.__hub.view('name-that-jam').p;
    return Promise.all([day - 1, day].map(async (d) => (await (await fetch(`/api/game/jam?day=${d}`)).json()).data.entries));
  });
  const ids = days.map((entries) => entries.find((e) => e.name === 'Tractorbeam').player);
  assert(days[0].length === 6 && ids[0] !== ids[1], JSON.stringify(ids));
  clock.ahead = BASE_AHEAD;
  await again.page.close();
});

await r.check('NB12', 'Leaving while a save is on its way draws nothing more, and coming back the same day finds the reader’s row, with nothing left to fill in', async () => {
  const { page, log } = await open(await phone(), { seed: [[[8, 'RIGHT']], 'won'] });
  const sent = hold(page, SAVE);
  await page.fill('.nj-board .sx-name', 'Gone early');
  await page.click('.nj-add');
  const reply = await sent;
  await page.evaluate(() => { window.leftBoard = document.querySelector('.nj-board'); window.__hub.open('home'); });
  const left = () => page.evaluate(() => [window.__hub.active(), window.leftBoard.isConnected, window.leftBoard.querySelectorAll('.sx-entry').length, document.querySelectorAll('.nj-board').length].join());
  const before = await left();
  let asks = 0;
  page.on('request', (q) => { if (q.url().includes('/api/game/jam')) asks++; });
  await answer(page, reply);
  assert(await left() === before && asks === 0, `after leaving: ${before} became ${await left()}, ${asks} asks`);
  await page.evaluate(() => window.__hub.open('name-that-jam'));
  await rowsShown(page, 7);
  const s = await board(page);
  assert(s.rows.includes('6|Gone early|you|8 s · 2 points') && s.own === 'You’re 6th of 7.' && !s.form && !ours(log.errors).length, JSON.stringify({ s, errors: log.errors }));
  await page.context().close();
});

await r.check('NB13', 'Back on the page before a save’s reply is in, the reader’s row is theirs as soon as the board loads', async () => {
  const { page, log } = await open(await phone(), { seed: [[[16, 'RIGHT']], 'won'] });
  const sent = hold(page, SAVE);
  await page.fill('.nj-board .sx-name', 'Back already');
  await page.click('.nj-add');
  const saved = await sent, asked = hold(page, BOARD);
  await page.evaluate(() => { window.__hub.open('home'); window.__hub.open('name-that-jam'); });
  const loaded = await asked;
  await answer(page, saved);
  await answer(page, loaded);
  await rowsShown(page, 8);
  const s = await board(page);
  assert(s.rows.includes('7|Back already|you|16 s · 1 point') && s.own === 'You’re 7th of 8.' && !s.form && !ours(log.errors).length, JSON.stringify({ s, errors: log.errors }));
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
  assert(!(await board(page)).form, 'the board asked for a name while the night was still open');
  await page.click(`.nj-nyear[data-year="${mine.slice(0, 4)}"]`);
  await page.click(`.nj-night[data-key="${mine}"]`);
  await page.click('.nj-ncall');
  await formShown(page);
  await put(page, 'Night owl');
  const s = await board(page), sent = log.posts[0].body;
  // Four for the song at two seconds, three for the night, two more for both.
  assert(s.rows.join() === '1|Night owl|you|2 s · and the night · 9 points' && s.own === 'You’re 1st of 1.', JSON.stringify(s));
  assert(sent.night === mine && sent.revealed === false, JSON.stringify(sent));
  // The night the reader picked is never sent back, and neither is the song.
  const text = JSON.stringify(await page.evaluate(() => fetch(location.origin + '/api/game/jam?day=' + window.__hub.view('name-that-jam').p.day).then((x) => x.json())));
  for (const hidden of [mine, right.title, 'revealed']) assert(!text.includes(hidden), hidden);
  assert(!ours(log.errors).length, log.errors.slice(0, 3).join('; '));
  await shot(page, '14-night');
  await ctx.close();
  clock.ahead = BASE_AHEAD;
  return s.rows[0];
});

const ALL = '**/api/game/jam/all';
const allBoard = (page) => page.evaluate(() => {
  const all = document.querySelector('.nj-all'), own = all.querySelector('.nj-own');
  return { shown: !all.hidden, today: !document.querySelector('.nj-today').hidden, head: all.querySelector('.sx-h').textContent, own: own.hidden ? '' : own.textContent, text: all.innerText,
    pressed: [...document.querySelectorAll('.nj-board .switch button')].map((x) => `${x.textContent}:${x.getAttribute('aria-pressed')}`).join(),
    rows: [...all.querySelectorAll('.sx-entry')].map((x) => [...x.querySelectorAll('.sx-rank,b,.sx-you-tag,.sx-score')].map((y) => y.textContent).join('|')) };
});
async function turnTo(page, which) {
  await page.click(`.nj-board .switch button[data-board="${which}"]`);
  if (which === 'all') await page.waitForFunction(() => !/Adding up/.test(document.querySelector('.nj-all .nj-own').textContent), null, { timeout: 5000 });
}

await r.check('NB15', 'Today’s board is the one shown first; All time adds the reader’s days up under their name, and asks nothing until it is pressed', async () => {
  const { page, log } = await open(sam);
  const first = await allBoard(page);
  assert(first.today && !first.shown && first.pressed === 'Today:true,All time:false' && !log.posts.length, JSON.stringify({ first, posts: log.posts }));
  await turnTo(page, 'all');
  const s = await allBoard(page);
  // Four points on #11 and three on #12 (NB2, NB11); Night owl's nine came on one day (NB14).
  assert(s.shown && !s.today && s.pressed === 'Today:false,All time:true' && s.head === 'All-time board · 9 players', JSON.stringify(s));
  assert(s.rows[0] === '1|Night owl|9 points · 1 day' && s.rows[1] === '2|Tractorbeam|you|7 points · 2 days' && s.own === 'You’re 2nd of 9.', JSON.stringify(s));
  assert(/Days before 26 December were worth up to 5 points, later days up to 10\./.test(s.text), s.text);
  assert(log.posts.length === 1 && log.posts[0].url === '/api/game/jam/all' && Object.keys(log.posts[0].body).join() === 'key', 'what was sent');
  await turnTo(page, 'today');
  assert((await allBoard(page)).today && (await board(page)).head === 'Today’s board · 8 players' && !ours(log.errors).length, JSON.stringify(log.errors));
  await page.close();
});

await r.check('NB16', 'With more than 20 players the reader’s own row stands under the first 20, on a phone and a desk, with nothing spilling over', async () => {
  for (let i = 0; i < 20; i++) await store.saveJam({ day: 20 + (i % 3), keyHash: String(i).padStart(64, '0'), name: i ? `Fan ${i}` : 'WWWWWWWWWWWWWWWWWWWWWWWW', secs: 1, points: 10 });
  const { page, log } = await open(sam);
  await turnTo(page, 'all');
  const s = await allBoard(page);
  assert(s.rows.length === 21 && s.rows[20] === '22|Tractorbeam|you|7 points · 2 days' && s.own === 'You’re 22nd of 29.', JSON.stringify(s));
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const at = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth,
      rows: [...document.querySelectorAll('.nj-all .sx-entry')].filter((x) => x.scrollWidth > x.clientWidth + 1).length,
      tabs: [...document.querySelectorAll('.nj-board .switch button')].map((x) => Math.round(x.getBoundingClientRect().height)) }));
    assert(at.page <= 0 && !at.rows && at.tabs.every((h) => h >= 44), `${width} px: ${JSON.stringify(at)}`);
    await shot(page, `16-all-time-${width}`);
  }
  assert(!ours(log.errors).length, log.errors.join('; '));
  await page.close();
});

await r.check('NB17', 'A reader never on a board sends no key and sees no row of their own; a game put up today is in the total at the next turn', async () => {
  const { page, log } = await open(await phone(), { seed: [[[1, 'RIGHT']], 'won'] });
  await turnTo(page, 'all');
  const before = await allBoard(page);
  assert(before.rows.length === 20 && !before.own && !before.rows.some((x) => /\|you\|/.test(x)), JSON.stringify(before));
  assert(JSON.stringify(log.posts[0].body) === '{}' && !(await page.evaluate(() => HUB.storage.get('jam-key'))), 'a key was made just to look');
  await turnTo(page, 'today');
  await put(page, 'Fresh ears');
  await turnTo(page, 'all');
  await page.waitForFunction(() => document.querySelector('.nj-all .sx-you'), null, { timeout: 5000 });
  const after = await allBoard(page);
  assert(/\|Fresh ears\|you\|5 points · 1 day$/.test(after.rows.at(-1)) && !ours(log.errors).length, JSON.stringify(after));
  await page.context().close();
});

await r.check('NB18', 'The all-time board says when it can’t be reached and is asked for again on the next return; an empty one says so', async () => {
  const { page, log } = await open(await phone());
  await page.route(ALL, (route) => route.abort());
  await turnTo(page, 'all');
  const off = await allBoard(page);
  assert(/can’t be reached/.test(off.own) && !off.rows.length, JSON.stringify(off));
  await page.unroute(ALL);
  await page.route(ALL, (route) => route.fulfill({ json: { success: true, data: { players: 0, entries: [], mine: null } } }));
  await setHidden(page, true);
  await setHidden(page, false);
  await page.waitForFunction(() => /Nobody/.test(document.querySelector('.nj-all .nj-own').textContent), null, { timeout: 5000 });
  const s = await allBoard(page);
  assert(s.own === 'Nobody’s on it yet.' && s.head === 'All-time board' && !s.rows.length && !ours(log.errors).length, JSON.stringify(s));
  await page.context().close();
});

await r.check('NB19', 'By the all-time link before the day’s board answers, Today offers no form and no bare heading, and the boards stay up', async () => {
  const { page, log } = await open(await phone());
  const held = hold(page, BOARD);
  await page.goto('about:blank');
  await page.goto(`${base}/#call-the-jam-all-time`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready && !!document.querySelector('.nj-board .switch').getClientRects().length, null, { timeout: 20000 });
  const waiting = await held;
  await page.click('.nj-board [data-board="today"]');
  await page.click('.nj-len[data-secs="1"]');
  const s = await board(page);
  assert(/today’s board/i.test(s.text) && s.head === 'Today’s board' && !s.form && !s.own, JSON.stringify(s));
  await answer(page, waiting);
  const after = await board(page);
  assert((after.own || / player/.test(after.head)) && !after.form && !ours(log.errors).length, JSON.stringify(after));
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
  assert(!log.posts.length && !(await box(page)).on && await page.inputValue('.nj-board .sx-name') === 'One at a time', JSON.stringify(log.posts));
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
  await page.waitForFunction(() => document.querySelector('.nj-board .sx-you'), null, { timeout: 5000 });
  assert(log.posts.length === 1 && !(await board(page)).form, JSON.stringify(log.posts));
  await shot(page, '23-by-itself');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('.nj-board .sx-you'), null, { timeout: 20000 });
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
  assert(/Someone else is on today’s board under that name/.test((await board(page)).status) && log.posts.length === 1, JSON.stringify(await board(page)));
  await put(page, 'Another name');
  await page.waitForFunction(() => document.querySelector('.nj-board .sx-you'), null, { timeout: 5000 });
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
  assert(!log.posts.length && b0.shown && b0.on && await page.inputValue('.nj-board .sx-name') === 'Old hand', JSON.stringify({ b0, posts: log.posts }));
  await page.click('.nj-add');
  await page.waitForFunction(() => document.querySelector('.nj-board .sx-you'), null, { timeout: 5000 });
  const kept = await page.evaluate(() => { const v = window.__hub.view('name-that-jam').p.day, k = JSON.parse(HUB.storage.get('jam-board')); return [k.name, k.auto, k.day === v].join(); });
  assert(kept === 'Old hand,true,true' && !ours(log.errors).length, kept);
  await ctx.close();
});

await r.check('NB26', 'With All time open, a game that goes up by itself is in the reader’s all-time row without switching tabs', async () => {
  const ctx = await phone();
  let { page, log } = await open(ctx, { seed: [[[1, 'RIGHT']], 'won'] });
  await put(page, 'Always looking');
  await page.close();
  nextDay(1);
  ({ page, log } = await open(ctx));
  await turnTo(page, 'all');
  const ownRow = async () => (await allBoard(page)).rows.find((x) => /\|you\|/.test(x)) || '';
  assert(/\|Always looking\|you\|5 points · 1 day$/.test(await ownRow()), await ownRow());
  await nameAt(page, 2, (await songsOf(page)).right);
  await until('the all-time row never took in the new score', async () => /\|Always looking\|you\|9 points · 2 days$/.test(await ownRow()));
  const s = await allBoard(page), saves = log.posts.filter((x) => x.url === '/api/game/jam');
  assert(s.shown && !s.today && saves.length === 1 && !ours(log.errors).length, JSON.stringify({ s, posts: log.posts, errors: log.errors }));
  await ctx.close();
  clock.ahead = BASE_AHEAD;
});

const failed = r.summary();
await b.close();
server.close();
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
