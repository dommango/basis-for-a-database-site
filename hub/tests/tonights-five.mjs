// Acceptance checks for Tonight's Five, and the Sixer Card's board once nights are confirmed, played end
// to end against the real game server: TF1 to TF22.
// Usage: node tests/tonights-five.mjs   (after the export and build; holds on the fixture archive too)
//
// The page is served by the site's own express app (server/app.js) with the game's file store in a
// throwaway directory and a clock this suite moves through the run; each night's setlist goes in the
// way /admin/game puts it, through the store, so nothing reaches discobiscuits.net or any other host.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, reporter, assert } from './harness.mjs';
import { readDist } from '../../server/static.js';
import { createApp } from '../../server/app.js';
import { createFileGameStore } from '../../server/game/store-file.js';
import { SIXER } from '../../server/game/run.js';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const [N1, N2] = SIXER.nights;
const START = SIXER.starts.map((s) => Date.parse(s));
// A 4xx answer the suite asks for (a taken name, a late save) is logged by the browser as a failed load.
const ours = (errors) => errors.filter((m) => !/Failed to load resource: the server responded with a status of (409|423)/.test(m));

const dir = await mkdtemp(join(tmpdir(), 'tonights-five-'));
const clock = { at: START[0] - 3600_000 };
const store = createFileGameStore({ dir });
const { page: html, previewPage, landings, assets } = readDist(dist);
const songs = new Set(JSON.parse(assets.get('/data.json').body.toString('utf8')).songs.map((row) => row[0]));
const quiet = { info() {}, warn() {}, error() {} };
const app = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: quiet, page: html, previewPage, landings, assets,
  game: { store, songs, rateLimits: { card: { limit: 1000, windowMs: 60_000 }, five: { limit: 1000, windowMs: 60_000 }, mine: { limit: 1000, windowMs: 60_000 }, state: { limit: 1000, windowMs: 60_000 } },
    now: () => clock.at } });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await browser();
const r = reporter();

async function open(id, ctx, opts = {}) {
  const context = ctx || await b.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, isMobile: !!opts.isMobile, hasTouch: !!opts.isMobile });
  const page = await context.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push(q.url()));
  if (opts.offline) await page.route('**/api/game/**', (route) => route.abort());
  if (opts.at) await page.clock.install({ time: opts.at });
  await page.goto(`${base}/#${id}`, { waitUntil: 'load' });
  await page.waitForFunction((v) => window.__hub && window.__hub.ready && window.__hub.active() === v, id, { timeout: 15000 });
  await page.waitForFunction((v) => window.__hub.view(v).server !== undefined && (v !== 'tonights-five' || window.__hub.view(v).loaded), id, { timeout: 5000 });
  r.setPage(page);
  return { ctx: context, page, log };
}
const five = (page) => page.evaluate(() => {
  const v = window.__hub.view('tonights-five'), q = (s) => document.querySelector(`#tonights-five ${s}`);
  return { i: v.i, five: v.five, note: q('.sx-count').textContent, head: q('.sx-card .sx-h').textContent, status: q('.sx-status').textContent,
    entryHidden: q('.sx-grid').hidden, shareShown: !!q('.sx-share').getClientRects().length, statusInCard: !!q('.sx-card .sx-status'), statusShown: !!q('.sx-status').getClientRects().length,
    tabs: [...document.querySelectorAll('#tonights-five .sx-nights button')].map((x) => [x.textContent, x.getAttribute('aria-pressed')]),
    listed: [...document.querySelectorAll('#tonights-five .sx-song')].map((x) => x.dataset.title),
    meanwhile: !q('.sx-meanwhile').hidden, result: q('.sx-last').hidden ? null : q('.sx-last').innerText,
    board: [...document.querySelectorAll('#tonights-five section[aria-label="Every five for the night"] .sx-entry')].map((x) => x.textContent) };
});
// What a share picture draws, from the real draw functions on a context that only records: its text and
// how many outlined (missed) chips it has.
const drawn = (page, which, F) => page.evaluate(([which, F]) => {
  const out = { text: [], outlined: 0 };
  const g = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === 'measureText' ? () => ({ width: 0 }) : k === 'fillText' ? (x) => out.text.push(x)
    : k === 'strokeRect' ? () => { out.outlined++; } : () => {}, set: (t, k, val) => { t[k] = val; return true; } });
  window.HUB[which].draw(g, F);
  return out;
}, [which, F]);
const titles = (page) => page.evaluate(() => window.__hub.view('tonights-five').prices.rows.map((x) => x.title));
const night = (date, sets, encore, segues = 1) => ({ night: date, text: '', sets, encore, segues });
const saveAndWait = async (page) => {
  await page.locator('#tonights-five .sx-save').click();
  await page.waitForFunction(() => !/Saving/.test(document.querySelector('#tonights-five .sx-status').textContent), null, { timeout: 5000 });
};

// A Sixer Card saved before the lock, for the board checks at the end, on the phone that then plays
// Tonight's Five under the same name.
let rows = [];
const phone = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
{
  const { page } = await open('sixer-card', phone);
  rows = await page.evaluate(() => window.__hub.view('sixer-card').prices.rows.map((x) => ({ title: x.title, points: x.points })));
  const list = page.locator('#sixer-card .sx-song');
  for (let k = 0; k < 12; k++) await list.nth(k).click();
  await page.locator('#sixer-card .sx-opener').selectOption(rows[0].title);
  await page.locator('#sixer-card .sx-closer').selectOption(rows[1].title);
  await page.locator('#sixer-card .sx-segues').fill('20');
  await page.locator('#sixer-card .sx-name').fill('Tractorbeam');
  await page.locator('#sixer-card .sx-save').click();
  await page.waitForFunction(() => /^Saved/.test(document.querySelector('.sx-status').textContent), null, { timeout: 5000 });
  await page.close();
}
const T = rows.map((x) => x.title);
// Night 1 opens with the most played song on offer and has three more of the first dozen.
const NIGHT_1 = night(N1, [[T[0], T[3]], [T[5]]], [T[7]], 2);

// ---------- TF1–TF4: Night 1 itself - open immediately, no night before it to wait on ----------
const P = await open('tonights-five');
await r.check('TF1', 'Night 1 opens for picks before it even starts, with the whole archive on offer since nothing has been played yet', async () => {
  const more = P.page.locator('#tonights-five .sx-more');
  if (await more.isVisible()) await more.click();
  const s = await five(P.page);
  assert(s.i === 0 && !s.entryHidden, JSON.stringify(s));
  assert(/^Night 1 is open for picks\. Picks lock at 7:00 pm Eastern on Monday 14 December\.$/.test(s.note), 'note: ' + s.note);
  assert(s.tabs.length === 6 && s.tabs[0][1] === 'true', 'tabs: ' + JSON.stringify(s.tabs));
  assert(T.every((t) => s.listed.includes(t)), 'Night 1 does not offer the whole archive before anything has been played');
  const outside = P.log.requests.filter((u) => !u.startsWith(base) && u !== D3 && !FONTS.test(u));
  assert(!outside.length, 'outside: ' + outside.join(', '));
});
let picks1 = [], opener1 = '', encore1 = '';
await r.check('TF2', 'A whole five for Night 1 saves under a name; a tag moves rather than doubles, and a saved five offers Share', async () => {
  const list = P.page.locator('#tonights-five .sx-song');
  for (let k = 0; k < 5; k++) await list.nth(k).click();
  picks1 = (await five(P.page)).five.picks;
  [opener1, encore1] = [picks1[0], picks1[4]];
  await P.page.locator(`#tonights-five .sx-tag[data-tag="opener"][data-title="${opener1}"]`).click();
  await P.page.locator(`#tonights-five .sx-tag[data-tag="encore"][data-title="${encore1}"]`).click();
  await P.page.locator('#tonights-five .sx-name').fill('Night Owl');
  await saveAndWait(P.page);
  const after = await five(P.page);
  assert(/^Saved\. You can change it until 7:00 pm Eastern on Monday 14 December\.$/.test(after.status), 'status: ' + after.status);
  assert(/^Your five for Night 1 · 5 of 5 songs · up to \d+ points · saved$/.test(after.head), 'head: ' + after.head);
  const kept = await store.fives(SIXER.id);
  assert(kept.length === 1 && kept[0].night === N1 && kept[0].name === 'Night Owl' && kept[0].opener === opener1 && kept[0].encore === encore1, JSON.stringify(kept));
  await P.page.locator(`#tonights-five .sx-tag[data-tag="encore"][data-title="${opener1}"]`).click();
  const f = (await five(P.page)).five;
  assert(f.encore === opener1 && f.opener === '', 'tags: ' + JSON.stringify(f));
  assert(!(await five(P.page)).shareShown, 'Share offered for a five with changes not saved');
  await P.page.locator(`#tonights-five .sx-tag[data-tag="opener"][data-title="${opener1}"]`).click();
  await P.page.locator(`#tonights-five .sx-tag[data-tag="encore"][data-title="${encore1}"]`).click();
  await saveAndWait(P.page);
  assert((await five(P.page)).shareShown, 'no Share for a saved five');
  return picks1.join(', ');
});
const Q = await open('tonights-five');
await r.check('TF3', 'A second device can’t take a name the first holds on Night 1, and saves under its own', async () => {
  const list = Q.page.locator('#tonights-five .sx-song');
  for (let k = 5; k < 10; k++) await list.nth(k).click();
  await Q.page.locator('#tonights-five .sx-name').fill('NIGHT OWL');
  await saveAndWait(Q.page);
  assert((await five(Q.page)).status === 'Someone else already plays under that name. Pick another.', 'status: ' + (await five(Q.page)).status);
  await Q.page.locator('#tonights-five .sx-name').fill('Early Bird');
  await saveAndWait(Q.page);
  assert(/^Saved\./.test((await five(Q.page)).status), 'status: ' + (await five(Q.page)).status);
  assert(!ours(Q.log.errors).length, ours(Q.log.errors).join(' | '));
});
await r.check('TF4', 'A save after Night 1 starts is refused as locked, and the page then shows every five for it, unscored', async () => {
  clock.at = START[0];
  await Q.page.locator('#tonights-five .sx-tag[data-tag="opener"]').first().click();
  await saveAndWait(Q.page);
  await Q.page.waitForFunction(() => window.__hub.view('tonights-five').nights[0].five === 'started', null, { timeout: 5000 });
  const s = await five(Q.page);
  assert(s.status === 'Too late: Night 1 has started and its fives are locked.' && s.statusShown && !s.statusInCard, 'status: ' + JSON.stringify(s));
  assert(s.entryHidden && /^Night 1 has started, scored once its setlist is in\.$/.test(s.note), JSON.stringify(s));
  assert(s.board.length === 2 && s.board.every((t) => !/points/.test(t)), 'board: ' + s.board.join(' | '));
  assert((await store.fives(SIXER.id)).find((f) => f.name === 'Early Bird').opener === '', 'a late save changed a five');
  const you = await Q.page.locator('#tonights-five .sx-you b').allTextContents();
  assert(you.join() === 'Early Bird' && (await Q.page.locator('#tonights-five .sx-jump').count()) === 1 && !(await Q.page.locator('#tonights-five .sx-result').count()), 'unscored, the reader’s row: ' + you.join());
});
await Promise.all([P.ctx.close(), Q.ctx.close()]);

// ---------- TF5: Night 1 started, unconfirmed; Night 2 still waits for its setlist ----------
clock.at = START[0] + 3600_000;
const A = await open('tonights-five', phone);
await r.check('TF5', 'Night 1 defaults the view once it has started, locked and unscored; Night 2 still waits for its setlist, with nothing to fill', async () => {
  const s = await five(A.page);
  assert(s.i === 0 && s.entryHidden, JSON.stringify(s));
  assert(/^Night 1 has started, scored once its setlist is in\.$/.test(s.note), 'note: ' + s.note);
  assert(s.tabs.length === 6 && s.tabs[0][1] === 'true', 'tabs: ' + JSON.stringify(s.tabs));
  await A.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  const s2 = await five(A.page);
  assert(s2.i === 1 && s2.entryHidden, JSON.stringify(s2));
  assert(s2.note === 'Night 2 opens by noon ET on Tuesday, as soon as Night 1’s setlist is in. It locks at 8:00 pm ET on Tuesday.', 'note: ' + s2.note);
  assert(!s.meanwhile && s2.meanwhile && s2.result === null, JSON.stringify({ s: s.meanwhile, s2: s2.meanwhile, result: s2.result }));
  assert(await A.page.locator('#tonights-five .sx-meanwhile a').getAttribute('href') === '#name-that-jam', 'the waiting screen does not link Call the Jam');
  await A.page.locator('#tonights-five .sx-nights button[data-i="3"]').click();
  const s4 = await five(A.page);
  assert(s4.note === 'Night 4 opens by noon ET on Thursday, as soon as Night 3’s setlist is in. It locks at 8:00 pm ET on Friday.', 'note: ' + s4.note);
  const outside = A.log.requests.filter((u) => !u.startsWith(base) && u !== D3 && !FONTS.test(u));
  assert(!outside.length, 'outside: ' + outside.join(', '));
  const local = [...new Set(A.log.requests.filter((u) => u.startsWith(base)).map((u) => u.slice(base.length)))];
  assert(local.every((u) => ['/', '/data.json', '/api/game/sixer', '/api/game/sixer/mine'].includes(u)), 'local: ' + local.join(', '));
  const [sw, iw] = await A.page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert(sw <= iw, `scrollWidth ${sw} > ${iw} at 375 px`);
});

// ---------- TF6–TF8: Night 1 confirmed; one device picks, tags, saves and shares for Night 2 ----------
await store.saveNight(SIXER.id, NIGHT_1);
const A2 = await open('tonights-five', A.ctx);
await A.page.close();
let picks = [], opener = '', encore = '';
await r.check('TF6', 'Once Night 1 is confirmed, Night 2 opens with only the songs not yet played; a whole five saves under a name', async () => {
  const s = await five(A2.page);
  assert(s.i === 1 && !s.entryHidden, JSON.stringify({ i: s.i, hidden: s.entryHidden }));
  assert(/^Night 2 is open for picks\. Picks lock at 8:00 pm Eastern on Tuesday 15 December\.$/.test(s.note), 'note: ' + s.note);
  assert(![T[0], T[3], T[5], T[7]].some((t) => s.listed.includes(t)), 'a song Night 1 played is still offered');
  await A2.page.locator('#tonights-five .sx-save').click();
  assert((await five(A2.page)).status === 'Pick 5 more songs.', 'status: ' + (await five(A2.page)).status);
  const list = A2.page.locator('#tonights-five .sx-song');
  for (let k = 0; k < 5; k++) await list.nth(k).click();
  picks = (await five(A2.page)).five.picks;
  await list.nth(5).click();
  assert(/Your five is full/.test((await five(A2.page)).status), 'a sixth pick was not refused');
  [opener, encore] = [picks[0], picks[4]];
  await A2.page.locator(`#tonights-five .sx-tag[data-tag="opener"][data-title="${opener}"]`).click();
  await A2.page.locator(`#tonights-five .sx-tag[data-tag="encore"][data-title="${encore}"]`).click();
  await A2.page.locator('#tonights-five .sx-name').fill('Tractorbeam');
  await saveAndWait(A2.page);
  const after = await five(A2.page);
  assert(/^Saved\. You can change it until 8:00 pm Eastern on Tuesday 15 December\.$/.test(after.status), 'status: ' + after.status);
  assert(after.statusInCard, 'the status line is not beside Save while the night is open');
  assert(/^Your five for Night 2 · 5 of 5 songs · up to \d+ points · saved$/.test(after.head), 'head: ' + after.head);
  const kept = (await store.fives(SIXER.id)).filter((f) => f.night === N2);
  assert(kept.length === 1 && kept[0].name === 'Tractorbeam' && kept[0].opener === opener && kept[0].encore === encore, JSON.stringify(kept));
  return picks.join(', ');
});
await r.check('TF7', 'A tag moves rather than doubles, and taking a tagged song off takes its tag; saved again, Share makes a story picture', async () => {
  await A2.page.locator(`#tonights-five .sx-tag[data-tag="encore"][data-title="${opener}"]`).click();
  let f = (await five(A2.page)).five;
  assert(f.encore === opener && f.opener === '', 'tags: ' + JSON.stringify(f));
  assert(!(await five(A2.page)).shareShown, 'Share offered for a five with changes not saved');
  await A2.page.locator(`#tonights-five .sx-drop[data-title="${opener}"]`).click();
  f = (await five(A2.page)).five;
  assert(f.encore === '' && f.opener === '' && f.picks.length === 4, 'drop: ' + JSON.stringify(f));
  await A2.page.locator(`#tonights-five .sx-song[data-title="${opener}"]`).click();
  await A2.page.locator(`#tonights-five .sx-tag[data-tag="opener"][data-title="${opener}"]`).click();
  await A2.page.locator(`#tonights-five .sx-tag[data-tag="encore"][data-title="${encore}"]`).click();
  await saveAndWait(A2.page);
  assert((await five(A2.page)).shareShown, 'no Share for a saved five');
  await A2.page.evaluate(() => {
    window.__shared = null;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
      const file = d.files[0], bmp = await createImageBitmap(file);
      window.__shared = { name: file.name, type: file.type, w: bmp.width, h: bmp.height, text: d.text };
    } });
  });
  await A2.page.locator('#tonights-five .sx-share').click();
  await A2.page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
  const sh = await A2.page.evaluate(() => window.__shared);
  assert(sh.name === 'tonights-five.png' && sh.type === 'image/png' && sh.w === 1080 && sh.h === 1920 && sh.text.endsWith('/#tonights-five'), JSON.stringify(sh));
  assert((await store.fiveCounts(SIXER.id))[N2] === 1, 'saving again made a second five');
});

// ---------- TF8: a second device ----------
const B = await open('tonights-five');
await r.check('TF8', 'A second device can’t take a name the first holds anywhere in the run, and saves under its own', async () => {
  const list = B.page.locator('#tonights-five .sx-song');
  for (let k = 5; k < 10; k++) await list.nth(k).click();
  await B.page.locator('#tonights-five .sx-name').fill('TRACTORBEAM');
  await saveAndWait(B.page);
  assert((await five(B.page)).status === 'Someone else already plays under that name. Pick another.', 'status: ' + (await five(B.page)).status);
  await B.page.locator('#tonights-five .sx-name').fill('Lunar Pursuit');
  await saveAndWait(B.page);
  assert(/^Saved\./.test((await five(B.page)).status), 'status: ' + (await five(B.page)).status);
  assert(!ours(B.log.errors).length, ours(B.log.errors).join(' | '));
});

// ---------- TF9: the night starts ----------
await r.check('TF9', 'A save after Night 2 starts is refused as locked; the page then shows every five, waiting for the setlist', async () => {
  clock.at = START[1];
  await B.page.locator('#tonights-five .sx-tag[data-tag="opener"]').first().click();
  await saveAndWait(B.page);
  await B.page.waitForFunction(() => window.__hub.view('tonights-five').nights[1].five === 'started', null, { timeout: 5000 });
  const s = await five(B.page);
  assert(s.status === 'Too late: Night 2 has started and its fives are locked.' && s.statusShown && !s.statusInCard, 'status: ' + JSON.stringify(s));
  assert(s.entryHidden && /^Night 2 has started, scored once its setlist is in\.$/.test(s.note), JSON.stringify(s));
  assert(s.board.length === 2 && s.board.every((t) => !/points/.test(t)), 'board: ' + s.board.join(' | '));
  assert((await store.fives(SIXER.id)).find((f) => f.name === 'Lunar Pursuit').opener === '', 'a late save changed a five');
  const pic = await drawn(B.page, 'fiveShare', JSON.parse(await B.page.evaluate(() => window.__hub.view('tonights-five').pictureOf)));
  assert(pic.text.includes('Follow the run') && pic.text.some((t) => /^Picks locked at 8:00 pm Eastern on Tuesday 15 December$/.test(t)), 'picture: ' + pic.text.join(' | '));
  assert(!pic.text.includes('Pick yours'), 'a started night\'s picture still invites picks');
});

// ---------- TF10: Night 2 confirmed, so it scores ----------
// Night 2 opens with the first device's opener pick, plays one more of its five, and has its encore pick in the encore.
const also = () => picks.find((t) => t !== opener && t !== encore);
const NIGHT_2 = night(N2, [[opener, T[40] || T[T.length - 1], also()]], [encore], 1);
await store.saveNight(SIXER.id, NIGHT_2);
clock.at = START[1] + 2 * 3600_000;
const C = await open('tonights-five');
await r.check('TF10', 'Once Night 2’s setlist is in, Night 3 opens; Night 2’s fives are scored and ranked with their calls, the run so far adds them up, and a player can share their scored five', async () => {
  assert((await five(C.page)).i === 2, 'the view did not open on Night 3, now open');
  await C.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  const s = await five(C.page);
  const pts = (t) => rows.find((x) => x.title === t).points;
  const want = pts(opener) + pts(also()) + pts(encore) + 5 + 3;
  assert(s.i === 1 && /^Night 2’s setlist is in\.$/.test(s.note), JSON.stringify({ i: s.i, note: s.note }));
  assert(s.board[0].startsWith(`1Tractorbeam${want} points`), 'top: ' + s.board[0]);
  assert(/Called the opener/.test(s.board[0]) && /Called the encore/.test(s.board[0]), 'badges: ' + s.board[0]);
  const runBoard = await C.page.locator('#tonights-five section[aria-label="The run so far"] .sx-entry').allTextContents();
  assert(runBoard.length === 4 && runBoard[0].includes(`${want} points`) && /1 night · best night/.test(runBoard[0]), 'run: ' + runBoard.join(' | '));
  const A3 = await open('tonights-five', A2.ctx);
  await A3.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  assert((await five(A3.page)).shareShown, 'no Share for a five on a scored night');
  await A3.page.evaluate(() => {
    window.__shared = null;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
      const bmp = await createImageBitmap(d.files[0]);
      window.__shared = { w: bmp.width, h: bmp.height };
    } });
  });
  await A3.page.locator('#tonights-five .sx-share').click();
  await A3.page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
  const drawn = await A3.page.evaluate(() => ({ ...window.__shared, score: JSON.parse(window.__hub.view('tonights-five').pictureOf).score }));
  assert(drawn.w === 1080 && drawn.h === 1920 && drawn.score && drawn.score.points === want, JSON.stringify(drawn));
  await A3.page.close();
  return `Tractorbeam ${want} points`;
});

// ---------- TF19, TF20: the newest night's result, as the page opens the morning after ----------
await r.check('TF19', 'The page opens on last night’s result for a player: songs called, points and place, the run so far, Share, and the setlist to open, which stays open while picking', async () => {
  const { page, log } = await open('tonights-five', A2.ctx);
  const want = JSON.parse(await page.evaluate(() => { const v = window.__hub.view('tonights-five'); return JSON.stringify(window.HUB.fiveResult.facts(v)); }));
  const s = await five(page);
  assert(s.i === 2 && !s.entryHidden, 'the entry for the open night is not on the page');
  const box = page.locator('#tonights-five .sx-last');
  const head = await box.locator('h2').textContent();
  assert(head === `Night 2: you called 3 of 5 · ${want.row.score.points} points · 1st of 2`, 'head: ' + head);
  assert(new RegExp(`Run so far: ${want.row.score.points} points, 1st of 4`).test(s.result), 'run: ' + s.result);
  const places = await page.evaluate(() => [1, 2, 3, 4, 11, 12, 13, 21, 111].map(window.HUB.fiveBoard.place));
  assert(places.join() === '1st,2nd,3rd,4th,11th,12th,13th,21st,111th', 'places: ' + places.join());
  const line = await box.locator('.sx-entry-picks').first().textContent();
  assert((line.match(/✓/g) || []).length === 3 && line.includes(`✓\u00a0${opener} (opener)`) && line.includes(`✓\u00a0${encore} (encore)`), 'songs: ' + line);
  assert(await page.evaluate(() => document.querySelector('#tonights-five .sx-last').getBoundingClientRect().bottom < document.querySelector('#tonights-five .sx-grid').getBoundingClientRect().top), 'the result is not above the entry');
  await box.locator('summary').click();
  const bold = await box.locator('details b').allTextContents();
  assert(bold.length === 3 && [opener, also(), encore].every((t) => bold.includes(t)), 'bold: ' + bold.join(', '));
  await page.locator('#tonights-five .sx-song').first().click();
  assert(await box.locator('details').evaluate((d) => d.open), 'a pick closed the setlist');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared = d.files[0].name; } });
  });
  await box.locator('.sx-result-share').click();
  await page.waitForFunction(() => window.__shared === 'tonights-five.png', null, { timeout: 5000 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => {} } });
  });
  await box.locator('.sx-result-share').click();
  await box.getByText('Picture copied: paste it into a post.', { exact: true }).waitFor({ timeout: 5000 });
  const elsewhere = await page.locator('#tonights-five .sx-card .sx-status, #tonights-five .sx-bar-said').allTextContents();
  assert(elsewhere.length === 2 && elsewhere.every((t) => t === ''), 'the result’s Share also wrote by the entry: ' + JSON.stringify(elsewhere));
  assert(!ours(log.errors).length, 'sharing the result: ' + ours(log.errors).join(' | '));
  await box.locator('.sx-result-board').click();
  const after = await five(page);
  assert(after.i === 1 && after.board.length === 2, JSON.stringify({ i: after.i, board: after.board }));
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert(sw <= iw, `scrollWidth ${sw} > ${iw} at 375 px`);
  assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  await page.close();
  return head;
});
await r.check('TF20', 'A visitor who sat the night out gets one line instead: who took it, and which night is open', async () => {
  await C.page.locator('#tonights-five .sx-nights button[data-i="2"]').click();
  const s = await five(C.page);
  assert(/^Night 2 is scored: Tractorbeam took it with \d+ points\. Night 3 is open below\.$/.test(s.result), 'result: ' + s.result);
  await C.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  assert(/Night 3 is open for picks\.$/.test((await five(C.page)).result), 'result: ' + (await five(C.page)).result);
  return s.result;
});

// ---------- TF11: Night 3 opens after Night 2's setlist ----------
await r.check('TF11', 'Night 3 is then the open night, and it no longer offers what Night 1 or Night 2 played', async () => {
  const tab = C.page.locator('#tonights-five .sx-nights button[data-i="2"]');
  await tab.click();
  const s = await five(C.page);
  assert(s.i === 2 && !s.entryHidden, JSON.stringify({ i: s.i, hidden: s.entryHidden }));
  assert(![opener, also(), encore, T[0], T[3]].some((t) => s.listed.includes(t)), 'a song already played is still offered');
  assert(!ours([...A2.log.errors, ...C.log.errors]).length, ours([...A2.log.errors, ...C.log.errors]).join(' | '));
});

// ---------- TF18: a player finds themselves on every board ----------
// What a board shows of the reader: its headings, the rows marked as theirs, and each row's points and hits.
const marked = (page, section) => page.evaluate((sel) => {
  const box = document.querySelector(sel), you = [...box.querySelectorAll('.sx-you')];
  return { heads: [...box.querySelectorAll('.sx-h')].map((x) => x.textContent), you: you.map((x) => x.querySelector('b').textContent),
    tags: box.querySelectorAll('.sx-you-tag').length, scores: [...box.querySelectorAll('.sx-score')].map((x) => x.textContent),
    ticked: you.flatMap((x) => [...x.querySelectorAll('.sx-hit')].map((h) => h.textContent)), jumps: [...box.querySelectorAll('.sx-jump')].map((x) => x.textContent) };
}, section);
const jumpTo = async (page, view, link, row) => {
  const hash = await page.evaluate(() => location.hash);
  await page.locator(link).click();
  await page.waitForFunction((sel) => { const n = document.querySelector(sel), b = n.getBoundingClientRect(); return document.activeElement === n && b.top >= 0 && b.bottom <= innerHeight; }, row, { timeout: 5000 });
  assert(await page.evaluate(([h, v]) => location.hash === h && window.__hub.active() === v, [hash, view]), 'the link left the view');
};
await r.check('TF18', 'Once scored, the reader’s result heads each board, their row is marked and linked to, and every row gives its points', async () => {
  const D = await open('tonights-five', A2.ctx), NIGHT = '#tonights-five section[aria-label="Every five for the night"]', RUN = '#tonights-five section[aria-label="The run so far"]';
  await D.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  const pts = (t) => rows.find((x) => x.title === t).points, want = pts(opener) + pts(also()) + pts(encore) + 5 + 3;
  const n = await marked(D.page, NIGHT), run = await marked(D.page, RUN);
  assert(JSON.stringify(n.heads) === JSON.stringify([`Your five for Night 2 · ${want} points · 1st of 2 · 3 of 5 played`, 'Every five for Night 2 · 2']), 'night heads: ' + n.heads.join(' | '));
  assert(n.you.join() === 'Tractorbeam' && n.tags === 1 && n.jumps.length === 1, 'night: ' + JSON.stringify(n));
  assert(n.scores.length === 2 && n.scores.every((t) => /^\d+ points?$/.test(t)), 'night scores: ' + n.scores.join(' | '));
  assert(n.ticked.length === 3 && n.ticked.every((t) => t.startsWith('✓\u00a0')), 'ticked: ' + n.ticked.join(' | '));
  assert(run.heads[0] === `Your run so far · ${want} points after 1 night · 1st of 4 · 3 of 5 played` && run.you.join() === 'Tractorbeam', 'run: ' + JSON.stringify(run));
  assert(run.scores.length === 4 && run.scores.every((t) => /^\d+ points?$/.test(t)), 'run scores: ' + run.scores.join(' | '));
  await jumpTo(D.page, 'tonights-five', `${NIGHT} .sx-jump`, `${NIGHT} .sx-you`);
  await jumpTo(D.page, 'tonights-five', `${RUN} .sx-jump`, `${RUN} .sx-you`);
  // A night the reader sat out has no result, link or marked row on its board.
  await D.page.locator('#tonights-five .sx-nights button[data-i="0"]').click();
  const out = await marked(D.page, NIGHT);
  assert(out.heads.length === 1 && !out.you.length && !out.jumps.length, 'a night not played: ' + JSON.stringify(out));
  // The Sixer Card on the same phone, among other cards. The name on its board is the saved card's.
  for (const [k, name] of ['Ahead', 'Behind'].entries()) {
    await store.save(SIXER.id, { picks: k ? T.slice(-12) : [...T.slice(0, 11), opener === T[11] ? T[12] : opener], opener: k ? T[2] : T[0], closer: T[1], segues: 3, name, keyHash: `tf18-${k}` });
  }
  const E = await open('sixer-card', A2.ctx);
  await E.page.waitForFunction(() => window.__hub.view('sixer-card').saved, null, { timeout: 5000 });
  const c = await marked(E.page, '#sixer-card .sx-cards');
  const own = await E.page.evaluate(() => ({ head: document.querySelector('#sixer-card .sx-card .sx-h').textContent, calls: [...document.querySelectorAll('#sixer-card .sx-call')].map((x) => x.textContent),
    ticked: [...document.querySelectorAll('#sixer-card .sx-slot.sx-hit .sx-t')].map((x) => x.textContent), row: document.querySelector('#sixer-card .sx-you .sx-score').textContent,
    place: document.querySelector('#sixer-card .sx-you .sx-rank').textContent, overflow: document.documentElement.scrollWidth - innerWidth }));
  const played = new Set([...NIGHT_1.sets.flat(), ...NIGHT_1.encore, ...NIGHT_2.sets.flat(), ...NIGHT_2.encore]), hit = T.slice(0, 12).filter((t) => played.has(t));
  const points = hit.reduce((a, t) => a + pts(t), 0) + 10, suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[own.place];
  assert(own.head === `Your card · ${points} points after Night 2 · ${own.place}${suffix} of 3 · ${hit.length} of 12 played`, 'card head: ' + own.head);
  assert(own.row === `${points} points`, 'card row: ' + own.row);
  assert(JSON.stringify(own.ticked) === JSON.stringify(hit), 'card ticks: ' + own.ticked.join(', '));
  assert(own.calls[0] === ' · ✓ called' && own.calls[1] === '', 'calls: ' + JSON.stringify(own.calls));
  assert(c.you.join() === 'Tractorbeam' && c.tags === 1 && c.scores.length === 3, 'cards: ' + JSON.stringify(c));
  assert(own.overflow <= 0, `the page runs ${own.overflow} px past a 375 px screen`);
  await jumpTo(E.page, 'sixer-card', '#sixer-card .sx-jump', '#sixer-card .sx-you');
  const errors = ours([...D.log.errors, ...E.log.errors]);
  assert(!errors.length, errors.join(' | '));
  return own.head;
});

// ---------- TF21, TF22: a row is a place, a name and points until it is opened, and a board leads the page once its picks lock ----------
const shown = (page, sel) => page.locator(sel).evaluate((n) => ({ text: n.innerText.replace(/\s+/g, ' ').trim(), open: n.querySelector('.sx-entry-head').getAttribute('aria-expanded') }));
const top = (page, sel) => page.locator(sel).evaluate((n) => n.getBoundingClientRect().top);
await r.check('TF21', 'On a phone each row shows a place, a name and points; a tap, Enter or Space opens that player’s picks and closes them again, on every board, and an open row stays open on another night’s tab', async () => {
  const D = await open('tonights-five', A2.ctx), E = await open('sixer-card', A2.ctx);
  await E.page.waitForFunction(() => window.__hub.view('sixer-card').saved, null, { timeout: 5000 });
  await D.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  for (const [page, board, song] of [[D.page, '#tonights-five section[aria-label="Every five for the night"]', opener],
    [D.page, '#tonights-five section[aria-label="The run so far"]', opener], [E.page, '#sixer-card section[aria-label="Every card"]', T[0]]]) {
    const own = `${board} .sx-you`, button = page.locator(`${own} .sx-entry-head`);
    const shut = await shown(page, own);
    assert(shut.open === 'false' && /^\d+ Tractorbeam you \d+ points$/i.test(shut.text), `${board} shut: ${JSON.stringify(shut)}`);
    assert(await page.locator(`${board} .sx-detail:visible`).count() === 0, `${board}: picks shown before a tap`);
    assert((await button.boundingBox()).height >= 44, `${board}: the row is under 44 px tall`);
    await button.tap();
    const opened = await shown(page, own);
    assert(opened.open === 'true' && opened.text.includes(song) && /of \d+ played/.test(opened.text), `${board} opened: ${JSON.stringify(opened)}`);
    assert(await button.evaluate((b) => document.getElementById(b.getAttribute('aria-controls')) === b.nextElementSibling), `${board}: aria-controls names another element`);
    assert(await page.locator(`${board} .sx-detail:visible`).count() === 1, `${board}: a tap opened more than one row`);
    await button.focus();
    await page.keyboard.press('Enter');
    assert((await shown(page, own)).open === 'false', `${board}: Enter did not close the row`);
    await page.keyboard.press('Space');
    assert((await shown(page, own)).open === 'true', `${board}: Space did not open the row`);
  }
  // Another night's tab draws the run so far again: the row opened there stays open, and only that one.
  const ownRun = '#tonights-five section[aria-label="The run so far"] .sx-you', before = await D.page.locator(ownRun).elementHandle();
  await D.page.locator('#tonights-five .sx-nights button[data-i="2"]').tap();
  assert((await five(D.page)).i === 2 && await before.evaluate((n) => !n.isConnected), 'another night’s tab did not draw the run so far again');
  const again = await shown(D.page, ownRun);
  assert(again.open === 'true' && again.text.includes(opener), 'drawn again: ' + JSON.stringify(again));
  assert(await D.page.locator('#tonights-five section[aria-label="The run so far"] .sx-detail:visible').count() === 1, 'drawing the run so far again opened another row');
  const errors = ours([...D.log.errors, ...E.log.errors]);
  assert(!errors.length, errors.join(' | '));
  await Promise.all([D.page.close(), E.page.close()]);
});
await r.check('TF22', 'Once picks lock the board leads the page: above the card on Sixer Card, above last night’s result and the run so far on a locked night; an open night has last night’s result, its picks, then the run so far', async () => {
  const D = await open('tonights-five', A2.ctx), E = await open('sixer-card', A2.ctx);
  const NIGHT = '#tonights-five section[aria-label="Every five for the night"]', RUN = '#tonights-five section[aria-label="The run so far"]';
  assert(await D.page.locator(NIGHT).isHidden(), 'an open night shows a board');
  const [last, entry, run] = [await top(D.page, '#tonights-five .sx-last'), await top(D.page, '#tonights-five .sx-grid'), await top(D.page, RUN)];
  assert(last < entry && entry < run, `open night: result ${last}, entry ${entry}, run ${run}`);
  await D.page.locator('#tonights-five .sx-nights button[data-i="1"]').click();
  const [board, result, after] = [await top(D.page, NIGHT), await top(D.page, '#tonights-five .sx-last'), await top(D.page, RUN)];
  assert(board < result && result < after, `locked night: board ${board}, result ${result}, run ${after}`);
  const [cards, card] = [await top(E.page, '#sixer-card .sx-cards'), await top(E.page, '#sixer-card .sx-grid')];
  assert(cards < card, `cards ${cards}, the reader’s own ${card}`);
  await Promise.all([D.page.close(), E.page.close()]);
});
await Promise.all([A2.ctx.close(), B.ctx.close(), C.ctx.close()]);

// ---------- TF12: the Sixer Card after the lock ----------
{
  const { ctx, page, log } = await open('sixer-card');
  await r.check('TF12', 'After the lock, the Sixer Card points late fans to Tonight’s Five and scores every card from the nights confirmed', async () => {
    const late = await page.locator('#sixer-card .sx-late').textContent();
    assert(/^Missed the lock\? Pick five songs for a night at a time in Tonight’s Five/.test(late), 'late: ' + late);
    const head = await page.locator('#sixer-card .sx-cards .sx-h').textContent();
    assert(head === 'Every card · 3 · scored after Night 2', 'head: ' + head);
    assert(!(await page.locator('#sixer-card .sx-you, #sixer-card .sx-jump:visible').count()), 'a reader with no card is shown one as theirs');
    const entry = await page.locator('#sixer-card .sx-entry', { hasText: 'Tractorbeam' }).textContent();
    const played = new Set([...NIGHT_1.sets.flat(), ...NIGHT_1.encore, ...NIGHT_2.sets.flat(), ...NIGHT_2.encore]);
    const want = T.slice(0, 12).filter((t) => played.has(t)).reduce((a, t) => a + rows.find((x) => x.title === t).points, 0) + 10;
    assert(entry.includes(`Tractorbeam${want} points`) && entry.includes(' of 12 played') && /First: .* \(called\)/.test(entry) && /Called the opener/.test(entry), `want ${want}: ${entry}`);
    const card = (closer) => ({ name: 'Tractorbeam', picks: T.slice(0, 12).map((title) => ({ title, points: 1 })), opener: T[0], closer: T[1], segues: 3, most: 50,
      window: 60, locked: true, score: { points: 7, hits: [T[0]], opener: true, closer }, after: closer == null ? 2 : 6 });
    const early = await drawn(page, 'sixerShare', card(null)), done = await drawn(page, 'sixerShare', card(false));
    assert(early.outlined === 0, `${early.outlined} picks drawn as missed with nights still to come`);
    assert(done.outlined === 11, `${done.outlined} picks drawn as missed after the last night, wanted 11`);
    await page.locator('#sixer-card .sx-late a[href="#tonights-five"]').click();
    await page.waitForFunction(() => window.__hub.active() === 'tonights-five', null, { timeout: 5000 });
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
    return `${want} points`;
  });
  await ctx.close();
}

// ---------- TF13: a copy of the page with no game behind it ----------
{
  const { ctx, page } = await open('tonights-five', null, { offline: true });
  await r.check('TF13', 'With no game server to reach, Tonight’s Five says it can only be played on the site itself', async () => {
    const s = await five(page);
    assert(/can’t reach the game/.test(s.note) && s.entryHidden, JSON.stringify(s));
  });
  await ctx.close();
}

// ---------- TF14: once a night's fives reach ten, its live count appears ----------
{
  for (let k = 0; k < 8; k++) {
    await store.saveFive(SIXER.id, { night: N1, picks: T.slice(10, 15), opener: '', encore: '', name: `Filler ${k}`, keyHash: `tf14-filler-${k}` });
  }
  const { ctx, page } = await open('tonights-five');
  await r.check('TF14', 'Once a night’s fives reach ten, the view shows the live count for it', async () => {
    await page.locator('#tonights-five .sx-nights button[data-i="0"]').click();
    const s = await five(page);
    assert(s.i === 0 && /^Night 1’s setlist is in: 10 fives scored\.$/.test(s.note), 'note: ' + s.note);
  });
  await ctx.close();
}

// ---------- TF15: the reader's own five that makes ten shows the count at once ----------
{
  for (let k = 0; k < 9; k++) {
    await store.saveFive(SIXER.id, { night: SIXER.nights[2], picks: T.slice(20, 25), opener: '', encore: '', name: `Night 3 Filler ${k}`, keyHash: `tf15-filler-${k}` });
  }
  const { ctx, page, log } = await open('tonights-five');
  await r.check('TF15', 'On an open night, the save that makes ten fives shows the count without a reload', async () => {
    const s = await five(page);
    assert(s.i === 2 && /^Night 3 is open for picks\./.test(s.note), JSON.stringify({ i: s.i, note: s.note }));
    const list = page.locator('#tonights-five .sx-song');
    for (let k = 0; k < 5; k++) await list.nth(k).click();
    await page.locator('#tonights-five .sx-name').fill('Tenth Five');
    await saveAndWait(page);
    assert(/^Saved\./.test((await five(page)).status), 'status: ' + (await five(page)).status);
    await page.waitForFunction(() => /^Night 3: 10 fives in so far\./.test(document.querySelector('#tonights-five .sx-count').textContent), null, { timeout: 5000 });
    assert(/^Saved\./.test((await five(page)).status), 'the refresh cleared the status: ' + (await five(page)).status);
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  });
  await r.check('TF16', 'A save whose follow-up count fails keeps the count and the Saved line, not the offline note', async () => {
    await page.route(base + '/api/game/sixer', (route) => route.abort());
    const failed = page.waitForEvent('requestfailed', { predicate: (q) => q.url() === base + '/api/game/sixer', timeout: 5000 });
    await page.locator('#tonights-five .sx-name').fill('Tenth Five Again');
    await saveAndWait(page);
    await failed;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
    const s = await five(page);
    assert(/^Saved\./.test(s.status) && /^Night 3: 10 fives in so far\./.test(s.note), `${s.status} / ${s.note}`);
  });
  await ctx.close();
}

// ---------- TF17: the open night's countdown, and the page at its start ----------
{
  clock.at = START[2] - 20_000;
  const { ctx, page, log } = await open('tonights-five', null, { at: START[2] - 20_000 });
  await r.check('TF17', 'The open night counts down to its start as a timer, and once it runs out the page asks the server until it shows it locked', async () => {
    const lock = () => page.evaluate(() => { const n = document.querySelector('#tonights-five .sx-countdown'); return { text: n.textContent, role: n.getAttribute('role'), shown: !n.hidden }; });
    const before = await lock();
    assert(before.shown && before.text === 'Night 3 locks in 1 min.' && before.role === 'timer', JSON.stringify(before));
    assert(!(await five(page)).entryHidden, 'Night 3 is not open before its start');
    clock.at = START[2] - 5_000;
    await page.evaluate(() => { window.__asked = window.__hub.view('tonights-five').server; });
    await page.clock.runFor(30_000);
    await page.waitForFunction(() => window.__hub.view('tonights-five').server !== window.__asked, null, { timeout: 5000 });
    const early = await five(page);
    assert(early.i === 2 && !early.entryHidden, 'Night 3 closed before the server’s clock reached its start');
    clock.at = START[2] + 1000;
    await page.clock.runFor(30_000);
    await page.waitForFunction(() => window.__hub.view('tonights-five').nights[2].five === 'started', null, { timeout: 5000 });
    const s = await five(page);
    assert(s.i === 2 && s.entryHidden && /^Night 3 has started/.test(s.note), JSON.stringify({ i: s.i, hidden: s.entryHidden, note: s.note }));
    assert(!(await lock()).shown, 'the countdown is still shown after the night started');
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  });
  await ctx.close();
}

const failed = r.summary();
await b.close();
server.close();
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
