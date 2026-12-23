// Acceptance checks for the Sixer Card, played end to end against the real game server: SX1 to SX18.
// Usage: node tests/sixer-card.mjs   (after the export and build; holds on the fixture archive too)
//
// The page is served by the site's own express app (server/app.js) with the game's file store in a
// throwaway directory and a clock this suite moves, so a card is saved, read back, refused and locked
// exactly as on the live site, with no database and no network.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, reporter, assert, sleep } from './harness.mjs';
import { readDist } from '../../server/static.js';
import { createApp } from '../../server/app.js';
import { createFileGameStore } from '../../server/game/store-file.js';
import { SIXER } from '../../server/game/run.js';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const LOCK = Date.parse(SIXER.locksAt);
const SIXER_TITLE = SIXER.title;
// A 4xx answer the suite asks for (a taken name, a late save) is logged by the browser as a failed load.
const ours = (errors) => errors.filter((m) => !/Failed to load resource: the server responded with a status of (409|423)/.test(m));

const dir = await mkdtemp(join(tmpdir(), 'sixer-card-'));
const clock = { at: LOCK - 3600_000 };
const store = createFileGameStore({ dir });
const { page: html, previewPage, landings, assets } = readDist(dist);
const songs = new Set(JSON.parse(assets.get('/data.json').body.toString('utf8')).songs.map((row) => row[0]));
const quiet = { info() {}, warn() {}, error() {} };
const roomy = { card: { limit: 1000, windowMs: 60_000 }, mine: { limit: 1000, windowMs: 60_000 }, state: { limit: 1000, windowMs: 60_000 } };
const app = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: quiet, page: html, previewPage, landings, assets,
  game: { store, songs, rateLimits: roomy, now: () => clock.at } });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await browser();
const r = reporter();

async function open(ctx, opts = {}) {
  const context = ctx || await b.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, isMobile: !!opts.isMobile, hasTouch: !!opts.isMobile });
  const page = await context.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push(q.url()));
  if (opts.offline) await page.route('**/api/game/**', (route) => route.abort());
  if (opts.at) await page.clock.install({ time: opts.at });
  await page.goto(base + '/#sixer-card', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'sixer-card', null, { timeout: 15000 });
  await page.waitForFunction(() => window.__hub.view('sixer-card').server !== undefined, null, { timeout: 5000 });
  r.setPage(page);
  return { ctx: context, page, log };
}
const view = (page) => page.evaluate(() => {
  const v = window.__hub.view('sixer-card');
  return { card: v.card, saved: v.saved, locked: v.locked, head: document.querySelector('.sx-card .sx-h').textContent,
    count: document.querySelector('.sx-count').textContent, status: document.querySelector('.sx-status').textContent,
    poolHidden: document.querySelector('.sx-pool').hidden, nameDisabled: document.querySelector('.sx-name').disabled,
    saveHidden: !document.querySelector('.sx-save').getClientRects().length, shareShown: !!document.querySelector('.sx-share').getClientRects().length,
    lede: document.querySelector('.sx-lede').textContent };
});
// Fill a whole card the way a reader does: twelve taps on the list, both calls, a guess and a name.
async function fillCard(page, name, from = 0) {
  const songsList = page.locator('#sixer-card .sx-song');
  for (let k = from; k < from + 12; k++) await songsList.nth(k).click();
  const titles = await page.evaluate(() => window.__hub.view('sixer-card').prices.rows.map((x) => x.title));
  await page.locator('#sixer-card .sx-opener').selectOption(titles[0]);
  await page.locator('#sixer-card .sx-closer').selectOption(titles[1]);
  await page.locator('#sixer-card .sx-segues').fill('37');
  await page.locator('#sixer-card .sx-name').fill(name);
  return titles;
}
const saveAndWait = async (page) => {
  await page.locator('#sixer-card .sx-save').click();
  await page.waitForFunction(() => !/Saving/.test(document.querySelector('.sx-status').textContent), null, { timeout: 5000 });
};

// ---------- SX1–SX4: one device fills, saves, changes and comes back to its card ----------
let allTitles = [];
{
  const { ctx, page, log } = await open(null, { viewport: { width: 375, height: 812 }, isMobile: true });
  await r.check('SX1', 'The card opens priced, holds the count back below ten, and asks only the page’s own server', async () => {
    const v = await view(page);
    assert(v.count === '', 'count: ' + v.count);
    assert(/0 of 12 songs · up to 0 points · not saved yet/.test(v.head), 'head: ' + v.head);
    assert((await page.locator('#sixer-card .sx-song').count()) >= 12, 'fewer than 12 songs listed');
    const outside = log.requests.filter((u) => !u.startsWith(base) && u !== D3 && !FONTS.test(u));
    assert(!outside.length, 'outside: ' + outside.join(', '));
    const local = log.requests.filter((u) => u.startsWith(base)).map((u) => u.slice(base.length));
    assert(local.every((u) => ['/', '/data.json', '/api/game/sixer', `/api/game/sixer?run=${SIXER.id}`].includes(u)), 'local: ' + local.join(', '));
    const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert(sw <= iw, `scrollWidth ${sw} > ${iw} at 375 px`);
  });
  await r.check('SX2', 'An incomplete card says what it still needs; a whole one saves before the reply, to this device', async () => {
    await page.locator('#sixer-card .sx-save').click();
    assert((await view(page)).status === 'Pick 12 more songs.', 'status: ' + (await view(page)).status);
    const titles = allTitles = await fillCard(page, 'Tractorbeam');
    await page.locator('#sixer-card .sx-song').nth(12).click();
    assert(/already holds 12 songs/.test((await view(page)).status), 'a 13th pick was not refused');
    // A spy in place of the real HUB.pwa (off by default here, pwa:false): saving a card is
    // the one engagement the add-to-Home-Screen hint waits for (hub/src/core/pwa.js).
    await page.evaluate(() => { window.__pwaEngaged = false; window.HUB.pwa = { ...window.HUB.pwa, engaged: () => { window.__pwaEngaged = true; } }; });
    await saveAndWait(page);
    assert(await page.evaluate(() => window.__pwaEngaged), 'saving a card did not engage the pwa hint');
    const v = await view(page);
    assert(/^Saved in this browser\. Come back in this same browser to change it, until 7:00 pm Eastern on Monday 14 December\.$/.test(v.status), 'status: ' + v.status);
    assert(/12 of 12 songs · up to \d+ points · saved$/.test(v.head), 'head: ' + v.head);
    const kept = await store.list(SIXER.id);
    assert(kept.length === 1 && kept[0].name === 'Tractorbeam' && kept[0].picks.length === 12 && kept[0].segues === 37, JSON.stringify(kept));
    assert(kept[0].opener === titles[0] && kept[0].closer === titles[1], 'calls: ' + kept[0].opener + ' / ' + kept[0].closer);
    assert(JSON.stringify(kept[0].picks) === JSON.stringify(v.card.picks), 'the saved picks differ from the card on screen');
    return kept[0].picks.slice(0, 3).join(', ') + ' …';
  });
  await r.check('SX3', 'Taking a song off marks the card unsaved; saving again changes it in place', async () => {
    await page.locator('#sixer-card .sx-drop').first().click();
    assert(/11 of 12 songs .* changes not saved$/.test((await view(page)).head), 'head: ' + (await view(page)).head);
    await page.locator('#sixer-card .sx-song[aria-pressed="false"]').first().click();
    await saveAndWait(page);
    assert(/saved$/.test((await view(page)).head), 'head: ' + (await view(page)).head);
    assert((await store.count(SIXER.id)) === 1, 'saving again made a second card');
  });
  await r.check('SX4', 'Coming back on the same device brings back the saved card, read from the server', async () => {
    const want = (await view(page)).card;
    await page.evaluate(() => localStorage.removeItem('long-segue:sixer-draft'));
    const again = await open(ctx);
    const v = await view(again.page);
    assert(JSON.stringify(v.card) === JSON.stringify(want), 'card: ' + JSON.stringify(v.card));
    assert(/saved$/.test(v.head) && v.count === '', `${v.head} / ${v.count}`);
    assert(again.log.requests.some((u) => u === base + '/api/game/sixer/mine'), 'the card was not read back from the server');
    assert(!ours([...log.errors, ...again.log.errors]).length, ours([...log.errors, ...again.log.errors]).join(' | '));
    await again.page.close();
  });
  await r.check('SX9', 'A saved card offers Share: a story-sized picture made in the page, withdrawn while a change is unsaved', async () => {
    assert((await view(page)).shareShown, 'no Share button for a saved card');
    await page.evaluate(() => {
      window.__shared = null;
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
        const f = d.files[0], bmp = await createImageBitmap(f);
        window.__shared = { name: f.name, type: f.type, size: f.size, w: bmp.width, h: bmp.height, title: d.title, text: d.text };
      } });
    });
    const before = log.requests.length;
    await page.locator('#sixer-card .sx-share').click();
    await page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
    const s = await page.evaluate(() => window.__shared);
    assert(s.name === 'sixer-card.png' && s.type === 'image/png' && s.w === 1080 && s.h === 1920, JSON.stringify(s));
    assert(s.title === SIXER_TITLE && s.text.endsWith('/#sixer-card'), `${s.title} / ${s.text}`);
    const asked = log.requests.slice(before).filter((u) => !/^(blob|data):/.test(u));
    assert(!asked.length, 'sharing asked for: ' + asked.join(', '));
    await page.locator('#sixer-card .sx-drop').first().click();
    assert(!(await view(page)).shareShown, 'Share is offered for a card with changes not saved');
    return `${s.w} by ${s.h}, ${Math.round(s.size / 1024)} kB`;
  });
  await ctx.close();
}

// ---------- SX5: a second device cannot take the first one's name ----------
{
  const { ctx, page, log } = await open();
  await r.check('SX5', 'A second device asking for a name already on the board is told to pick another, and keeps its card', async () => {
    await fillCard(page, 'TRACTORBEAM', 3);
    await saveAndWait(page);
    const v = await view(page);
    assert(v.status === 'That name is taken. If it is your own card, open the site in the browser you saved it in: a card can only be changed there. If not, pick another name.', 'status: ' + v.status);
    assert(v.card.picks.length === 12 && /not saved yet$/.test(v.head), v.head);
    await page.locator('#sixer-card .sx-name').fill('Lunar Pursuit');
    await saveAndWait(page);
    assert(/^Saved in this browser\./.test((await view(page)).status), 'status: ' + (await view(page)).status);
    assert((await store.count(SIXER.id)) === 2, 'two devices should hold two cards');
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  });
  // ---------- SX6: the lock is the server's clock ----------
  await r.check('SX6', 'A save sent after the run starts is refused as locked, and the page locks the card', async () => {
    clock.at = LOCK;
    await page.locator('#sixer-card .sx-segues').fill('12');
    await saveAndWait(page);
    const v = await view(page);
    assert(v.status === 'Too late: the run has started and cards are locked.', 'status: ' + v.status);
    assert(v.locked && v.saveHidden && v.nameDisabled && v.poolHidden, JSON.stringify(v));
    assert((await store.list(SIXER.id)).every((c) => c.segues === 37), 'a late save changed a card');
  });
  await r.check('SX10', 'After the lock, a fan with a change left unsaved comes back to the saved card, and can share it', async () => {
    const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('long-segue:sixer-draft')));
    assert(draft && draft.segues === 12, 'no unsaved change was kept: ' + JSON.stringify(draft));
    const again = await open(ctx);
    await again.page.waitForFunction(() => window.__hub.view('sixer-card').saved, null, { timeout: 5000 });
    const v = await view(again.page);
    assert(v.locked && v.card.segues === 37 && /saved$/.test(v.head), `${v.head} / ${JSON.stringify(v.card)}`);
    assert(v.shareShown && v.saveHidden, JSON.stringify(v));
    assert(!ours(again.log.errors).length, ours(again.log.errors).join(' | '));
    await again.page.close();
  });
  await ctx.close();
}

// ---------- SX7: after the lock, every card is public ----------
{
  const { ctx, page, log } = await open();
  await r.check('SX7', 'Once locked, the page shows every card and offers nothing to change', async () => {
    const v = await view(page);
    assert(/Cards are locked: the run has started\./.test(v.lede) && v.count === '', `${v.lede} / ${v.count}`);
    assert(v.poolHidden && v.saveHidden && v.nameDisabled, JSON.stringify(v));
    const names = await page.locator('#sixer-card .sx-entry b').allTextContents();
    assert(JSON.stringify(names) === JSON.stringify(['Tractorbeam', 'Lunar Pursuit']), 'board: ' + names.join(', '));
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
    return names.join(', ');
  });
  await ctx.close();
}

// ---------- SX8: a copy of the page with no game behind it ----------
{
  clock.at = LOCK - 3600_000;
  const { ctx, page } = await open(null, { offline: true, at: clock.at });
  await r.check('SX8', 'With no game server to reach, the card still fills and says it can’t be saved here', async () => {
    const v = await view(page);
    assert(/can’t reach the game/.test(v.count), 'count: ' + v.count);
    await fillCard(page, 'Offline Fan');
    await saveAndWait(page);
    assert(/can’t be reached from this copy of the page/.test((await view(page)).status), 'status: ' + (await view(page)).status);
  });
  await ctx.close();
}

// ---------- SX13: before the lock, the reader's own save that makes ten shows the count at once ----------
{
  clock.at = LOCK - 3600_000;
  for (let k = 0; k < 7; k++) {
    await store.save(SIXER.id, { picks: allTitles.slice(0, 12), opener: allTitles[0], closer: allTitles[1], segues: k, name: `Filler ${k}`, keyHash: `filler-key-${k}` });
  }
  const { ctx, page, log } = await open(null, { at: clock.at });
  await r.check('SX13', 'Before the lock, the save that makes ten cards shows the count without a reload, and the tile says in so far', async () => {
    assert((await view(page)).count === '', 'count before the tenth card: ' + (await view(page)).count);
    await fillCard(page, 'Tenth Card');
    await saveAndWait(page);
    assert(/^Saved in this browser\./.test((await view(page)).status), 'status: ' + (await view(page)).status);
    await page.waitForFunction(() => document.querySelector('.sx-count').textContent === '10 cards in so far.', null, { timeout: 5000 });
    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('a.tile[data-id="sixer-card"]'), null, { timeout: 15000 });
    await page.waitForFunction(() => /^10 cards in so far\./.test(document.querySelector('a.tile[data-id="sixer-card"] .tile-does').textContent), null, { timeout: 5000 });
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  });
  const again = await open(ctx);
  await r.check('SX14', 'A save whose follow-up count fails keeps the count and the Saved line, not the offline note', async () => {
    await again.page.waitForFunction(() => window.__hub.view('sixer-card').saved, null, { timeout: 5000 });
    await again.page.route(`${base}/api/game/sixer?run=${SIXER.id}`, (route) => route.abort());
    const failed = again.page.waitForEvent('requestfailed', { predicate: (q) => q.url() === `${base}/api/game/sixer?run=${SIXER.id}`, timeout: 5000 });
    await again.page.locator('#sixer-card .sx-segues').fill('41');
    await saveAndWait(again.page);
    await failed;
    await again.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
    const v = await view(again.page);
    assert(/^Saved in this browser\./.test(v.status) && v.count === '10 cards in so far.', `${v.status} / ${v.count}`);
  });
  await ctx.close();
}

// ---------- SX12: once entries reach ten, the live count appears on the game page and the home tile ----------
{
  clock.at = LOCK;
  const { ctx, page, log } = await open(null, { at: clock.at });
  await r.check('SX12', 'Once entries reach ten, the game page and the home-screen tile both show the live count', async () => {
    const v = await view(page);
    assert(v.count === '10 cards locked in.', 'count: ' + v.count);
    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('a.tile[data-id="sixer-card"]'), null, { timeout: 15000 });
    await page.waitForFunction(() => /^10 cards? locked in\./.test(document.querySelector('a.tile[data-id="sixer-card"] .tile-does').textContent), null, { timeout: 5000 });
    const tileText = await page.evaluate(() => document.querySelector('a.tile[data-id="sixer-card"] .tile-does').textContent);
    assert(/^10 cards locked in\./.test(tileText), 'tile: ' + tileText);
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  });
  await ctx.close();
}

// ---------- SX11, SX16: the home screen follows the run night by night ----------
{
  const HOUR = 3600_000, starts = SIXER.starts.map(Date.parse);
  const confirm = (i) => store.saveNight(SIXER.id, { night: SIXER.nights[i], sets: [['Helicopters']], encore: [], segues: 0, text: '' });
  // The home screen with the page's clock and the server's both at `at`, read once the server has answered.
  const homeAt = async (at, opts = {}) => {
    clock.at = at;
    const context = await b.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date(at));
    const told = page.waitForResponse(base + '/api/game/sixer');
    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('#group-games'), null, { timeout: 15000 });
    await (await told).finished();
    await sleep(100);
    const seen = await page.evaluate(() => {
      const text = (sel) => { const n = document.querySelector(sel); return n && n.getClientRects().length ? n.textContent : null; };
      return { countdown: text('.tile-count'), badge: text('a.tile[data-id="sixer-card"] .tile-badge'), order: [...document.querySelectorAll('[aria-labelledby="group-games"] a.tile')].map((t) => t.dataset.id), card: text('a.tile[data-id="sixer-card"] .tile-does'), five: text('a.tile[data-id="tonights-five"] .tile-does'), line: text('.home-tonight') };
    });
    return { context, page, seen, errors };
  };
  const read = async (at) => { const { context, seen } = await homeAt(at); await context.close(); return seen; };
  await r.check('SX11', 'The Live games shelf follows the run: before the lock, a night on, the next night waiting, then open, and after the run', async () => {
    const seen = { before: await read(starts[0] - 26 * HOUR - 5 * 60_000), on: await read(starts[0] + HOUR), waiting: await read(starts[0] + 12 * HOUR) };
    await confirm(0);
    seen.open = await read(starts[0] + 12 * HOUR);
    for (const i of [1, 2, 3, 4, 5]) await confirm(i);
    seen.after = await read(starts[5] + 12 * HOUR);
    seen.next = await read(starts[5] + 50 * HOUR);
    seen.gone = await read(starts[5] + 125 * HOUR);
    const want = {
      before: ['Night 1 locks in 1 day, 2 hr, 5 min', '10 cards in so far. Call twelve songs by 7 pm ET.', 'Night 1 is open. Call five before Mon 7 pm ET.'],
      on: ['On now Night 1', '10 cards locked in. Scores land after each night.', 'Fives are locked. Scores land once the setlist’s in.'],
      waiting: ['Night 2 locks in 13 hr, 0 min', '10 cards locked in. Scores land after each night.', 'Night 2 opens once Night 1’s setlist is in.'],
      open: ['Night 2 locks in 13 hr, 0 min', 'Scores after Night 1. See where your card stands.', 'Night 2 is open. Call five before 8 pm ET.'],
      after: [null, 'Results: every card from all six nights.', 'Final: six nights of fives, scored.'],
      next: ['Night 1 locks in 9 days, 1 hr, 0 min', 'Results: every card from all six nights.', 'Night 1 is open. Call five before Thu 8 pm PT.'],
      gone: ['Night 1 locks in 5 days, 22 hr, 0 min', null, 'Night 1 is open. Call five before Thu 8 pm PT.'],
    };
    for (const [k, w] of Object.entries(want)) assert(JSON.stringify([seen[k].countdown, seen[k].card, seen[k].five]) === JSON.stringify(w), `${k}: ${JSON.stringify(seen[k])}`);
    assert(Object.values(seen).every((s) => s.line === null), 'the phone’s line shows on a desktop');
    for (const [k, badge, order] of [['before', 'Ardmore run', 'sixer-card,tonights-five,name-that-jam'], ['on', 'Ardmore run', 'sixer-card,tonights-five,name-that-jam'],
      ['after', 'Results', 'tonights-five,name-that-jam,sixer-card'], ['next', 'Results', 'tonights-five,name-that-jam,sixer-card'], ['gone', null, 'tonights-five,name-that-jam']]) {
      assert(seen[k].badge === badge && seen[k].order.join() === order, `${k}: ${seen[k].badge}, ${seen[k].order}`);
    }
  });
  await r.check('SX16', 'On a phone one line under the title says where the run stands, and pressing it lands on the Live games shelf', async () => {
    const { context, page, seen, errors } = await homeAt(starts[1] - 5 * HOUR, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    r.setPage(page);
    assert(seen.line === 'Tonight at Ardmore: call your five before 8 pm ET →', 'the line: ' + seen.line);
    const box = await page.evaluate(() => {
      const at = (sel) => document.querySelector(sel).getBoundingClientRect(), n = at('.home-tonight');
      return { top: n.top, bottom: n.bottom, h: n.height, title: at('.mq-title .main').bottom, doors: at('#home-doors').top, wide: document.documentElement.scrollWidth - innerWidth };
    });
    assert(box.top >= box.title - 8 && box.bottom <= box.doors && box.h >= 44 && box.wide <= 1, JSON.stringify(box));
    await page.tap('.home-tonight');
    await page.waitForFunction(() => {
      const top = document.querySelector('#group-games').getBoundingClientRect().top;
      return top >= document.querySelector('.deck').getBoundingClientRect().bottom && top < innerHeight / 3;
    }, null, { timeout: 5000 });
    const after = await page.evaluate(() => ({ focus: document.activeElement.id, page: window.__hub.page() }));
    assert(after.focus === 'group-games' && after.page === 'home' && !errors.length, JSON.stringify({ after, errors }));
    await context.close();
    for (const [at, want] of [[starts[0] + HOUR * 16, 'Night 1 is scored: see how you did →'], [starts[5] + 12 * HOUR, null]]) {
      const next = await homeAt(at, { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
      assert(next.seen.line === want, `${new Date(at).toISOString()}: ${next.seen.line}`);
      await next.context.close();
    }
  });
}

// ---------- SX17, SX18: the home screen left open, and its phone line pressed while the archive loads ----------
{
  const HOUR = 3600_000, starts = SIXER.starts.map(Date.parse), STATE = '/api/game/sixer';
  // A run of its own, with only Night 1's setlist in, so the next one can be confirmed while the page is open.
  const runDir = await mkdtemp(join(tmpdir(), 'sixer-home-')), runStore = createFileGameStore({ dir: runDir });
  const confirm = (i) => runStore.saveNight(SIXER.id, { night: SIXER.nights[i], sets: [['Helicopters']], encore: [], segues: 0, text: '' });
  const runServer = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: quiet, page: html, previewPage, landings, assets,
    game: { store: runStore, songs, rateLimits: roomy, now: () => clock.at } }).listen(0, '127.0.0.1');
  await new Promise((resolve) => runServer.once('listening', resolve));
  const site = `http://127.0.0.1:${runServer.address().port}`;
  const phone = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
  await confirm(0);
  const openPhone = async (at) => {
    clock.at = at;
    const context = await b.newContext(phone), page = await context.newPage();
    const log = { errors: [], asks: 0 };
    page.on('pageerror', (e) => log.errors.push(e.message));
    page.on('request', (q) => { if (q.url() === site + STATE) log.asks += 1; });
    await page.clock.install({ time: at });
    r.setPage(page);
    return { context, page, log };
  };
  const ready = (page) => page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('#group-games'), null, { timeout: 15000 });
  const lines = (page) => page.evaluate(() => ['.tile-count', 'a.tile[data-id="sixer-card"] .tile-does', 'a.tile[data-id="tonights-five"] .tile-does', '.home-tonight'].map((sel) => document.querySelector(sel).textContent));
  const says = (page, sel, want) => page.waitForFunction(([q, w]) => document.querySelector(q).textContent === w, [sel, want], { timeout: 5000 });
  const FIVE_TILE = 'a.tile[data-id="tonights-five"] .tile-does';
  const setHidden = (page, hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);

  await r.check('SX17', 'The home screen asks where the run stands once on the way in, again when its tab or the screen is returned to, never on its tick, and keeps the last answer when an ask fails', async () => {
    const { context, page, log } = await openPhone(starts[1] + 13 * HOUR);
    await page.goto(site + '/', { waitUntil: 'load' });
    await ready(page);
    await says(page, FIVE_TILE, 'Night 3 opens once Night 2’s setlist is in.');
    assert(log.asks === 1, `asked ${log.asks} times on the first load`);

    await confirm(1);
    clock.at = starts[2] - 5 * HOUR;
    await page.clock.setSystemTime(clock.at);
    await page.clock.runFor(65_000);
    assert(log.asks === 1, `the tick asked the server: ${log.asks} asks`);
    await setHidden(page, true);
    assert(log.asks === 1, `going out of sight asked the server: ${log.asks} asks`);
    await setHidden(page, false);
    await says(page, FIVE_TILE, 'Night 3 is open. Call five before 8 pm ET.');
    const back = await lines(page);
    assert(/^Night 3 locks in 4 hr, \d+ min$/.test(back[0]) && back[1] === 'Scores after Night 2. See where your card stands.'
      && back[3] === 'Tonight at Ardmore: call your five before 8 pm ET →', 'back on the tab: ' + JSON.stringify(back));
    assert(log.asks === 2, `${log.asks} asks after one return to the tab`);

    await page.route(site + STATE, (route) => route.abort());
    const failed = page.waitForEvent('requestfailed', { predicate: (q) => q.url() === site + STATE, timeout: 5000 });
    await setHidden(page, true);
    await setHidden(page, false);
    await failed;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
    const kept = await lines(page);
    assert(kept[2] === back[2] && kept[3] === back[3], 'after a failed ask: ' + JSON.stringify(kept));
    await page.unroute(site + STATE);

    await page.evaluate(() => window.__hub.open('top-songs'));
    const away = log.asks;
    await setHidden(page, true);
    await setHidden(page, false);
    await confirm(2);
    clock.at = starts[2] + 13 * HOUR;
    await page.clock.setSystemTime(clock.at);
    assert(log.asks === away, 'a view with no game on it asked for the run');
    await page.evaluate(() => window.__hub.open('home'));
    await says(page, FIVE_TILE, 'Night 4 is open. Call five before Fri 8 pm ET.');
    assert(log.asks === away + 1, `${log.asks - away} asks on coming back to the home screen`);
    assert((await lines(page))[3] === 'Night 3 is scored: see how you did →' && !log.errors.length, JSON.stringify({ lines: await lines(page), errors: log.errors }));
    await context.close();
  });

  await r.check('SX19', 'A home screen left open past the end of the run turns the Sixer Card’s tile to Results at the back of the shelf, then drops it; its page, its rules and the way there from Tonight’s Five stay', async () => {
    const { context, page, log } = await openPhone(starts[5] + 4 * HOUR);
    await page.goto(site + '/', { waitUntil: 'load' });
    await ready(page);
    const shelf = () => page.evaluate(() => [...document.querySelectorAll('[aria-labelledby="group-games"] a.tile')].map((t) => `${t.dataset.id}:${t.querySelector('.tile-badge').textContent}`));
    const at = async (when) => { clock.at = when; await page.clock.setSystemTime(when); await page.clock.runFor(31_000); return shelf(); };
    assert((await shelf())[0] === 'sixer-card:Ardmore run', JSON.stringify(await shelf()));
    const results = await at(starts[5] + 6 * HOUR);
    assert(results.length === 3 && results[2] === 'sixer-card:Results', JSON.stringify(results));
    const gone = await at(starts[5] + 130 * HOUR);
    assert(gone.length === 2 && !gone.join().includes('sixer-card'), JSON.stringify(gone));
    await page.evaluate(() => window.__hub.open('name-that-jam'));
    const next = await page.locator('#name-that-jam .mod-more a', { hasText: 'Next:' }).getAttribute('href');
    assert(next !== '#sixer-card', 'Name That Jam’s Next link still leads to the finished run’s card');
    await page.goto(site + '/#tonights-five', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'tonights-five' && window.__hub.view('tonights-five').loaded, null, { timeout: 15000 });
    const link = page.locator('#tonights-five a[href="#sixer-card"]');
    assert(!(await link.isVisible()), 'Portland’s page links the Ardmore card');
    await page.locator('#tonights-five .sx-runs button[data-run="sixer-2026"]').tap();
    await link.tap();
    await page.waitForFunction(() => window.__hub.active() === 'sixer-card', null, { timeout: 5000 });
    await page.locator('#sixer-card a[href="#sixer-card-rules"]').first().tap();
    await page.waitForFunction(() => window.__hub.page() === 'sixer-card-rules', null, { timeout: 5000 });
    await page.locator('#sixer-card-rules a[href="#sixer-card"]').tap();
    await page.waitForFunction(() => window.__hub.active() === 'sixer-card', null, { timeout: 5000 });
    await page.locator('#sixer-card .sx-late a[href="#tonights-five"]').tap();
    await page.waitForFunction(() => window.__hub.active() === 'tonights-five', null, { timeout: 5000 });
    assert(!log.errors.length, log.errors.join(' | '));
    await context.close();
  });

  await r.check('SX20', 'With no answer from the server Tonight’s Five’s tile says the game can’t be reached, and still names its run and counts down', async () => {
    const { context, page } = await openPhone(starts[5] + 60 * HOUR);
    await page.route(site + STATE, (route) => route.abort());
    await page.goto(site + '/', { waitUntil: 'load' });
    await ready(page);
    await says(page, FIVE_TILE, 'The game can’t be reached right now. Try again soon.');
    const tile = await page.evaluate(() => ['.tile-badge', '.tile-count'].map((s) => document.querySelector(`a.tile[data-id="tonights-five"] ${s}`).textContent));
    assert(tile[0] === 'Portland New Year’s run' && /^Night 1 locks in 8 days, /.test(tile[1]), JSON.stringify(tile));
    await context.close();
  });

  await r.check('SX18', 'The phone’s line pressed while the archive is still loading goes to the Live games shelf once it is there, from a view’s address too', async () => {
    for (const address of ['/', '/#top-songs']) {
      const { context, page, log } = await openPhone(starts[3] - 5 * HOUR);
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route(site + '/data.json', async (route) => { await held; await route.continue(); });
      await page.goto(site + address, { waitUntil: 'domcontentloaded' });
      await page.tap('.home-tonight');
      assert(!(await page.evaluate(() => !!document.querySelector('#group-games'))), 'the shelves were there before the archive');
      release();
      await ready(page);
      await page.waitForFunction(() => {
        const top = document.querySelector('#group-games').getBoundingClientRect().top;
        return window.__hub.page() === 'home' && top >= document.querySelector('.deck').getBoundingClientRect().bottom && top < innerHeight / 3;
      }, null, { timeout: 5000 });
      const focus = await page.evaluate(() => document.activeElement.id);
      assert(focus === 'group-games' && !log.errors.length, `${address} ${JSON.stringify({ focus, errors: log.errors })}`);
      await context.close();
    }
  });
  runServer.close();
  await rm(runDir, { recursive: true, force: true });
}

// ---------- SX15: the game page's own countdown, and the page at the lock ----------
{
  clock.at = LOCK - 20_000;
  const { ctx, page, log } = await open(null, { at: LOCK - 20_000 });
  await r.check('SX15', 'The game page counts down to the lock as a timer, and once it runs out asks the server until it has locked the card', async () => {
    const lock = () => page.evaluate(() => { const n = document.querySelector('#sixer-card .sx-countdown'); return { text: n.textContent, role: n.getAttribute('role'), shown: !n.hidden }; });
    const before = await lock();
    assert(before.shown && before.text === 'Locks in 1 min.' && before.role === 'timer', JSON.stringify(before));
    assert(!(await view(page)).locked, 'locked before the lock');
    clock.at = LOCK - 5_000;
    await page.evaluate(() => { window.__asked = window.__hub.view('sixer-card').server; });
    await page.clock.runFor(30_000);
    await page.waitForFunction(() => window.__hub.view('sixer-card').server !== window.__asked, null, { timeout: 5000 });
    const early = await view(page);
    assert(!early.locked && !early.saveHidden, 'the card locked before the server’s clock reached the lock');
    clock.at = LOCK + 1000;
    await page.clock.runFor(30_000);
    await page.waitForFunction(() => window.__hub.view('sixer-card').locked, null, { timeout: 5000 });
    const v = await view(page);
    assert(v.saveHidden && v.nameDisabled && /Cards are locked: the run has started\./.test(v.lede), JSON.stringify(v));
    assert(!(await lock()).shown, 'the countdown is still shown after the lock');
    assert(!ours(log.errors).length, ours(log.errors).join(' | '));
  });
  await ctx.close();
}

const failed = r.summary();
await b.close();
server.close();
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
