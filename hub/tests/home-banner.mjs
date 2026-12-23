// Acceptance checks for the home screen's announcement banner (src/core/home-banner.js): HB1 to HB10.
// Usage: node tests/home-banner.mjs   (after the export and build; holds on the fixture archive too)
import { serve, browser, reporter, assert } from './harness.mjs';

const { server, base } = await serve();
const b = await browser();
const r = reporter();
const DWELL = 8000;
const DURING = '2026-12-28T17:00:00Z', LAST_LOCK = '2027-01-03T04:00:00Z';
const DESK = { viewport: { width: 1280, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function open(opts = {}, at = DURING, path = '/') {
  const context = await b.newContext({ reducedMotion: 'no-preference', ...DESK, ...opts });
  const page = await context.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push(e.message));
  page.on('request', (q) => log.requests.push(q.url()));
  await page.clock.install({ time: new Date(at) });
  await page.route('**/api/game/jam/all', (route) => route.fulfill({ json: { success: true, data: { players: 1, entries: [{ rank: 1, name: 'Basis', points: 9, days: 2 }], mine: null } } }));
  await load(page, path);
  r.setPage(page);
  return { context, page, log };
}
async function load(page, path = '/') {
  await page.goto(base + path, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
}
const seen = (page) => page.evaluate(() => {
  const node = document.querySelector('.home-banner'), on = node.querySelector('.banner-item.on');
  return { up: !!node.getClientRects().length, id: on && on.dataset.id, ids: [...node.querySelectorAll('.banner-item')].map((x) => x.dataset.id).join(),
    text: on && on.textContent, live: node.querySelector('.banner-items').getAttribute('aria-live'), next: !!node.querySelector('.banner-next').getClientRects().length };
});
const PICKS = 'portland-picks', BOARD = 'jam-all-time';
const at = async (page, id, why) => { const s = await seen(page); assert(s.id === id, `${why}: ${JSON.stringify(s)}`); return s; };

await r.check('HB1', 'The banner opens on the Portland picks, turns by itself to the all-time board and back, and asks for nothing', async () => {
  const { context, page, log } = await open();
  const s = await at(page, PICKS, 'at first');
  assert(s.up && s.live === 'off' && s.text === 'Portland New Year’s run Call five songs for each night at Revolution Hall. →', JSON.stringify(s));
  const asked = log.requests.length;
  await page.clock.runFor(DWELL);
  await at(page, BOARD, 'after one turn');
  await page.clock.runFor(DWELL);
  await at(page, PICKS, 'after two');
  assert(log.requests.length === asked && !log.errors.length, JSON.stringify(log));
  await context.close();
});

await r.check('HB2', 'It holds still under the pointer, and while the focus is on any part of it, then turns again', async () => {
  const { context, page } = await open();
  await page.hover('.banner-item.on');
  await page.clock.runFor(DWELL * 3);
  assert((await at(page, PICKS, 'hovered')).live === 'polite', 'held still, a turn is not read out');
  await page.mouse.move(5, 700);
  await page.clock.runFor(DWELL);
  await at(page, BOARD, 'the pointer gone');
  await page.focus('.banner-item.on');
  for (const part of ['.banner-item', '.banner-next', '.banner-close']) {
    assert(await page.evaluate((sel) => document.activeElement.matches(sel), part), `Tab did not reach ${part}`);
    await page.clock.runFor(DWELL * 3);
    await at(page, BOARD, `focus on ${part}`);
    await page.keyboard.press('Tab');
  }
  await page.clock.runFor(DWELL);
  await at(page, PICKS, 'the focus gone');
  await context.close();
});

await r.check('HB3', 'Under reduced motion it never turns by itself, before or after Next is pressed; the page’s own Motion control counts too', async () => {
  const { context, page } = await open({ reducedMotion: 'reduce' });
  await page.clock.runFor(DWELL * 3);
  assert((await at(page, PICKS, 'untouched')).live === 'polite', 'a turn is not read out');
  await page.click('.banner-next');
  await at(page, BOARD, 'Next');
  await page.mouse.move(5, 700);
  await page.evaluate(() => document.activeElement.blur());
  await page.clock.runFor(DWELL * 3);
  await at(page, BOARD, 'left alone after Next');
  await context.close();
  const own = await open();
  await own.page.evaluate(() => { HUB.motion.setMotion(false); HUB.hub.motionChanged(); });
  await own.page.clock.runFor(DWELL * 3);
  await at(own.page, PICKS, 'Motion off');
  await own.context.close();
});

await r.check('HB4', 'Close takes it away for good, on the keyboard too; it comes back only for an item not closed, and shows only that', async () => {
  const { context, page } = await open();
  await page.focus('.banner-close');
  await page.keyboard.press('Enter');
  const kept = await page.evaluate(() => ({ kept: localStorage.getItem('long-segue:banner-dismissed'), focus: !!document.activeElement.closest('#home-doors') }));
  assert(!(await seen(page)).up && kept.kept === `${PICKS} ${BOARD}` && kept.focus, JSON.stringify(kept));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready);
  assert(!(await seen(page)).up, 'back after a reload');
  await page.evaluate((id) => localStorage.setItem('long-segue:banner-dismissed', id), PICKS);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready);
  const s = await seen(page);
  assert(s.up && s.ids === BOARD && !s.next, JSON.stringify(s));
  await context.close();
});

await r.check('HB5', 'The Portland picks come down as the last night locks, on a page left open and in view too', async () => {
  const { context, page } = await open({}, new Date(Date.parse(LAST_LOCK) - 60_000).toISOString());
  assert((await seen(page)).ids === `${PICKS},${BOARD}`, 'not up a minute before the lock');
  await page.clock.runFor(60_000 + DWELL);
  assert((await seen(page)).ids === BOARD, 'still up after the lock');
  await context.close();
  const alone = await open({}, new Date(Date.parse(LAST_LOCK) - 60_000).toISOString());
  await alone.page.evaluate((id) => localStorage.setItem('long-segue:banner-dismissed', id), BOARD);
  await load(alone.page);
  assert((await seen(alone.page)).ids === PICKS, 'not up by themselves');
  await alone.page.clock.runFor(60_000 + DWELL);
  assert(!(await seen(alone.page)).up, 'up by themselves after the lock');
  await alone.context.close();
});

await r.check('HB6', 'Each item opens what it announces, and Back returns: Tonight’s Five, and Call the Jam on its all-time board', async () => {
  const { context, page, log } = await open(PHONE);
  await page.tap('.banner-item.on');
  await page.waitForFunction(() => window.__hub.active() === 'tonights-five');
  await page.goBack();
  await page.waitForFunction(() => window.__hub.page() === 'home');
  await page.tap('.banner-next');
  await page.tap('.banner-item.on');
  await page.waitForFunction(() => window.__hub.active() === 'name-that-jam');
  assert(await page.evaluate(() => location.hash) === '#name-that-jam', 'the address bar');
  // An archive with no take on tape has no jam and so no board.
  const thin = await page.evaluate(() => !!window.__hub.view('name-that-jam').thin);
  if (!thin) {
    await page.waitForFunction(() => /1 player/.test(document.querySelector('.nj-all').textContent));
    await page.clock.runFor(100);
    const s = await page.evaluate(() => {
      const h = document.querySelector('.nj-all .sx-h'), top = h.getBoundingClientRect().top;
      return { focus: document.activeElement === h, seen: top >= document.querySelector('.deck').getBoundingClientRect().bottom && top < innerHeight,
        pressed: document.querySelector('.nj-board [aria-pressed="true"]').textContent, today: document.querySelector('.nj-today').hidden };
    });
    assert(s.focus && s.seen && s.pressed === 'All time' && s.today, JSON.stringify(s));
  }
  assert(!log.errors.length, log.errors.join('; '));
  await context.close();
  return thin ? 'no jam on this archive' : '';
});

await r.check('HB7', 'At 320, 390 and 1280 px it fits, its controls are 44 px or more, and nothing below it moves as it turns', async () => {
  for (const shape of [{ ...PHONE, viewport: { width: 320, height: 640 } }, PHONE, DESK]) {
    const { context, page } = await open(shape);
    const measure = () => page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, doors: document.querySelector('#home-doors').getBoundingClientRect().top,
      small: [...document.querySelectorAll('.home-banner a, .home-banner button')].map((x) => x.getBoundingClientRect()).filter((x) => x.width < 44 || x.height < 44).length }));
    const before = await measure();
    await page.clock.runFor(DWELL);
    await at(page, BOARD, 'turned');
    const after = await measure();
    assert(before.wide <= 0 && !before.small && before.doors === after.doors, JSON.stringify({ width: shape.viewport.width, before, after }));
    await context.close();
  }
});

await r.check('HB8', 'It turns only while the home screen is on, and goes with the rest where the archive can’t load', async () => {
  const { context, page } = await open();
  await page.evaluate(() => window.__hub.open('about'));
  await page.clock.runFor(DWELL);
  await at(page, PICKS, 'behind another page');
  await page.evaluate(() => window.__hub.open('home'));
  await page.clock.runFor(DWELL);
  await at(page, BOARD, 'back home');
  await load(page, '/nodata/');
  assert(!(await page.locator('.home-banner').count()), 'links left up with nothing to open them');
  await context.close();
});

await r.check('HB9', 'A pointer or the focus already on it as the archive arrives still holds it', async () => {
  for (const [way, reach, leave] of [
    ['hover', (page) => page.hover('.banner-item.on'), (page) => page.mouse.move(5, 700)],
    ['focus', (page) => page.focus('.banner-item.on'), (page) => page.evaluate(() => document.activeElement.blur())],
  ]) {
    const { context, page } = await open();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/data.json', async (route) => { await held; await route.continue(); });
    await page.reload({ waitUntil: 'load' });
    await reach(page);
    assert(!(await page.evaluate(() => !!(window.__hub && window.__hub.ready))), 'the archive was in too soon');
    release();
    await page.waitForFunction(() => window.__hub && window.__hub.ready);
    await page.clock.runFor(DWELL * 3);
    await at(page, PICKS, way);
    if (way === 'focus') assert(await page.evaluate(() => document.activeElement.matches('.banner-item.on')), 'the focus was lost');
    await leave(page);
    await page.clock.runFor(DWELL);
    await at(page, BOARD, `${way} gone`);
    await context.close();
  }
});

await r.check('HB10', 'With the focus on it, it holds still while the reader is in another window, and keeps their place', async () => {
  const { context, page } = await open();
  await page.focus('.banner-item.on');
  await page.evaluate(() => { window.blurs = 0; window.addEventListener('blur', () => { window.blurs += 1; }); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const other = await context.newPage();
  await other.bringToFront();
  await page.waitForFunction(() => window.blurs > 0, null, { timeout: 5000, polling: 50 });
  assert(await page.evaluate(() => !document.hidden && !document.hasFocus()), 'the page should be in view without the focus');
  await page.clock.runFor(DWELL * 3);
  await at(page, PICKS, 'in another window');
  assert(await page.evaluate(() => document.activeElement.matches('.banner-item.on')), 'the focus was lost');
  await context.close();
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
