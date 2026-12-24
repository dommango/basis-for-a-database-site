// Acceptance checks for moving Call the Jam to another device: MJ1 to MJ7. Holds on any archive. Every key is a
// made-up placeholder, and no check's own line prints a link.
// Usage: node tests/move-jam.mjs   (after a build)
// On its own: npm --prefix hub run test:move-jam
import { serve, browser, reporter, assert, sleep, stubTapeLookup } from './harness.mjs';

const { server, base } = await serve({ sentryKey: 'fakekey123' });
const r = reporter();
const b = await browser();
const OLD = 'FAKE-OLD-DEVICE-KEY'.padEnd(43, '0'), NEW = 'FAKE-NEW-DEVICE-KEY'.padEnd(43, '0');
const won = (secs, title = 'A song') => ({ h: secs, g: [[secs, title]], r: 'won' });
const lost = { h: 16, g: [[16, 'Another song']], r: 'lost' };
const open1 = (title) => ({ h: 1, g: [[1, title]], r: '' });
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const WARNING = 'Anyone who has this can play as you.';
const NOON = Date.UTC(2026, 11, 24, 17);   // #13

// A browser holding `kept` ({ key, name, live, past }), on `at`.
async function open({ key, name, live, past } = {}, at = '#move-jam', opts = {}, site = base) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York', permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  const kept = { 'jam-key': key, 'jam-board': name && JSON.stringify({ name, player: 'p1', day: 12, auto: true }), jam: live && JSON.stringify({ days: live }), 'jam-past': past && JSON.stringify({ days: past }) };
  // The Sentry stand-in notes every address the page has as it loads and after, the way the real one reports them.
  await ctx.route(/^https:\/\/js\.sentry-cdn\.com\//, (route) => route.fulfill({ contentType: 'text/javascript',
    body: 'window.__seen=[location.href];for(const e of ["popstate","hashchange"])addEventListener(e,()=>window.__seen.push(location.href));window.Sentry={init(){},captureException(){}};' }));
  const page = await ctx.newPage(), log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { log.errors.push(...(m.type() === 'error' ? [m.text()] : [])); });
  page.on('request', (q) => log.requests.push([q.url(), q.postData() || '', JSON.stringify(q.headers())].join(' ')));
  await stubTapeLookup(page);
  await page.clock.setFixedTime(NOON);
  await page.goto(site + '/manifest.webmanifest');
  await page.evaluate((all) => { for (const [k, v] of Object.entries(all)) if (v) localStorage.setItem('long-segue:' + k, v); }, kept);
  log.requests.length = 0;
  await page.goto(`${site}/${at}`);
  await ready(page);
  return { ctx, page, log };
}
const ready = (page) => page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
const text = (page) => page.innerText('#move-jam');
const kept = (page) => page.evaluate(() => { const at = (k) => localStorage.getItem('long-segue:' + k), days = (k) => JSON.parse(at(k) || '{"days":{}}').days;
  return { key: at('jam-key'), name: (JSON.parse(at('jam-board') || 'null') || {}).name || '', live: days('jam'), past: days('jam-past') }; });
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function linkFrom(device) {
  const { ctx, page } = await open(device);
  await press(page, 'Copy the link');
  await page.waitForFunction(() => /copied/.test(document.querySelector('#move-jam').innerText));
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await ctx.close();
  return link.slice(link.indexOf('#'));
}
// Nothing of the code anywhere the page can keep it or send it (the browser's own saved history is out of its reach): the address, this tab's history, a request, or what an error reporter saw.
async function assertClean(page, log, hash) {
  const code = hash.split('=')[1];
  assert(code.length > 60, 'no code to look for');
  const cdp = await page.context().newCDPSession(page);
  const { entries } = await cdp.send('Page.getNavigationHistory');
  const seen = await page.evaluate(() => window.__seen);
  assert(seen && seen.length, 'the stand-in for the error reporter did not load');
  for (const [where, list] of Object.entries({ address: [page.url()], history: entries.map((e) => e.url), 'error reporter': seen, requests: log.requests })) {
    assert(!list.some((x) => x.includes(code) || x.includes('#move-jam=')), `the code is still in the ${where}`);
  }
  assert(!(await page.content()).includes(code), 'the code is in the page');
}

const DEVICE = { key: OLD, name: 'Sam', live: { 9: won(1), 10: won(2), 11: lost, 12: won(4) }, past: { 5: won(1) } };
const LINK = await linkFrom(DEVICE);

await r.check('MJ1', 'The old device says what goes, gives the link by a button with the warning in plain sight, and never shows the code; Call the Jam leads there', async () => {
  const { ctx, page, log } = await open(DEVICE, '#name-that-jam');
  await page.click('.nj-topast[href="#move-jam"]');
  await page.waitForFunction(() => window.__hub.active() === 'move-jam');
  const said = await text(page);
  assert(said.includes('4 games · 12 points') && said.includes('1 past jam · on the board as Sam'), 'the sums are off');
  const near = await page.evaluate((w) => { const at = [...document.querySelectorAll('#move-jam p')].find((p) => p.textContent === w), shape = document.querySelector('.nj-mvlink');
    return at && at.checkVisibility() && at.getBoundingClientRect().top - shape.getBoundingClientRect().bottom; }, WARNING);
  assert(near !== false && near !== undefined && near < 40, 'the warning is not beside the link');
  await press(page, 'Copy the link');
  await sleep(100);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert(link.startsWith(base + '/#move-jam=') && link.endsWith(LINK), 'the link copied is not this page’s');
  assert(!(await page.content()).includes(LINK.split('=')[1]) && !log.requests.some((q) => q.includes(OLD)), 'the code or key was shown or sent');
  assert(!log.errors.length, log.errors.join('; '));
  await ctx.close();
});

await r.check('MJ2', 'A device with no games takes them as the link opens, asking nothing: the key, the name, both sets of games', async () => {
  const { ctx, page, log } = await open({}, LINK, PHONE);
  assert(/Your games are here/i.test(await text(page)) && !await page.locator('#move-jam input[type=radio]').count(), 'it asked, or did not take them');
  const got = await kept(page);
  assert(got.key === OLD && got.name === 'Sam' && Object.keys(got.live).join() === '9,10,11,12' && Object.keys(got.past).join() === '5', 'what is kept is not what was moved');
  await assertClean(page, log, LINK);
  await page.reload();
  await ready(page);
  assert(/From this device/i.test(await text(page)) && page.url().endsWith('#move-jam'), 'a reload brought the link back');
  assert(!log.errors.length, log.errors.join('; '));
  await ctx.close();
});

await r.check('MJ3', 'A link opened in a page already up is taken and cleared the same way, on any view and on this one, before an error reporter can see it', async () => {
  for (const at of ['#about', '#move-jam']) {
    const { ctx, page, log } = await open({}, at);
    await page.evaluate((h) => { location.hash = h; }, LINK);
    await page.waitForFunction(() => /Your games are here/i.test(document.querySelector('#move-jam')?.innerText || ''));
    assert((await kept(page)).key === OLD, 'the key did not move');
    await assertClean(page, log, LINK);
    assert(!log.errors.length, log.errors.join('; '));
    await ctx.close();
  }
});

await r.check('MJ4', 'A device with its own games is asked first; keeping the best of both keeps every day and the better score, and needs each open question answered', async () => {
  const mine = { key: NEW, name: 'Pat', live: { 8: won(1), 11: won(8), 12: won(16), 13: open1('X') } };
  const link = await linkFrom({ ...DEVICE, live: { ...DEVICE.live, 13: open1('Y') } });
  const { ctx, page, log } = await open(mine, link);
  assert(/This device already has games/i.test(await text(page)), 'it did not ask');
  assert((await kept(page)).key === NEW && Object.keys((await kept(page)).live).length === 4, 'something was written before the answer');
  await assertClean(page, log, link);
  assert(await page.locator('#move-jam input:checked').count() === 0 && await page.locator('.nj-mvask').count() === 2, 'the questions are not the two open ones, unpicked');
  await press(page, 'Keep the best of both');
  assert((await text(page)).includes('Pick one for each question first.') && (await kept(page)).key === NEW, 'it went on without an answer');
  await page.check('[data-ask="player"] input[value="theirs"]');
  await page.check('[data-ask="live-13"] input[value="mine"]');
  await press(page, 'Keep the best of both');
  const got = await kept(page);
  assert(got.key === OLD && got.name === 'Sam', 'the player picked is not the one kept');
  assert(Object.keys(got.live).join() === '8,9,10,11,12,13' && got.live[11].r === 'won' && got.live[12].h === 4 && got.live[13].g[0][1] === 'X' && got.past[5], 'a day was lost or the worse one kept');
  assert(!log.errors.length, log.errors.join('; '));
  await ctx.close();
});

await r.check('MJ5', 'Replacing says how many games go and whose name, even for a link with no name, leaving changes nothing, and a second move of the same games asks nothing', async () => {
  const mine = { key: NEW, name: 'Pat', live: { 8: won(1), 12: won(16) } };
  const stay = await open(mine, LINK);
  assert((await text(stay.page)).includes('1 game on this device is lost for good. You stop playing as Pat here.'), 'it does not say what is lost');
  await press(stay.page, 'Leave this device as it is');
  const left = await kept(stay.page);
  assert(left.key === NEW && Object.keys(left.live).join() === '8,12' && /From this device/i.test(await text(stay.page)), 'leaving it changed something');
  await stay.ctx.close();
  const swap = await open(mine, LINK);
  await press(swap.page, 'Replace this device’s games');
  const got = await kept(swap.page);
  assert(got.key === OLD && Object.keys(got.live).join() === '9,10,11,12', 'the games were not replaced');
  await swap.page.evaluate((h) => { location.hash = h; }, LINK);
  await swap.page.waitForFunction(() => /already has them all/i.test(document.querySelector('#move-jam').innerText));
  await swap.ctx.close();
  for (const [key, name, warned] of [[OLD, '', true], [NEW, '', true], [NEW, 'Pat', false]]) {
    const link = await linkFrom({ key, name, live: { 8: won(1), 9: won(1), 12: won(16) } });
    const { ctx, page } = await open(mine, link);
    const said = await text(page);
    assert(said.includes('No game here is lost.') && said.includes('You stop playing as Pat here.') === warned, `the name is ${warned ? 'dropped unsaid' : 'said to go when it stays'}`);
    await ctx.close();
  }
});

await r.check('MJ6', 'A link or a code can be pasted in instead; one cut short is refused in words, opened or pasted, and nothing is kept; the page fits a phone', async () => {
  const cut = await open({}, LINK.slice(0, -9), PHONE);
  assert((await text(cut.page)).includes('That link isn’t whole.') && !(await kept(cut.page)).key, 'a cut link was not refused');
  await cut.page.fill('#move-jam .sx-input', LINK.slice(0, -9));
  await press(cut.page, 'Bring my games');
  assert((await text(cut.page)).includes('That isn’t a whole link or code.') && await cut.page.inputValue('#move-jam .sx-input') === '', 'a cut link pasted was not refused');
  await cut.page.fill('#move-jam .sx-input', `${base}/${LINK}`);
  await cut.page.keyboard.press('Enter');
  assert((await kept(cut.page)).key === OLD, 'the pasted link was not taken');
  await cut.ctx.close();
  const old = await open(DEVICE);
  assert(/may keep an opened link in its history/.test(await text(old.page)), 'the reader is not told of the browser’s history');
  await press(old.page, 'Copy the code');
  await old.page.waitForFunction(() => /Code copied/.test(document.querySelector('#move-jam').innerText));
  const code = await old.page.evaluate(() => navigator.clipboard.readText());
  assert(LINK.endsWith(code) && !code.includes('#'), 'the code copied is not the link’s own, alone');
  await old.ctx.close();
  const fresh = await open({});
  await fresh.page.fill('#move-jam .sx-input', code);
  await press(fresh.page, 'Bring my games');
  assert((await kept(fresh.page)).key === OLD, 'the pasted code was not taken');
  await fresh.ctx.close();
  const { ctx, page } = await open({ key: NEW, name: 'W'.repeat(24), live: { 8: won(1) } }, LINK, PHONE);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(wide <= 0, `the page runs ${wide}px past a phone’s edge`);
  await ctx.close();
});

await r.check('MJ7', 'On a device that keeps the page for offline, opening the link leaves none of the code in what is kept', async () => {
  const pwa = await serve({ pwa: true });
  const { ctx, page } = await open({}, '#move-jam', {}, pwa.base);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await page.evaluate(async () => { for (const name of await caches.keys()) await (await caches.open(name)).put('/', new Response('stale shell')); });
  await page.goto(pwa.base + '/manifest.webmanifest');
  await page.goto(`${pwa.base}/${LINK}`);
  await ready(page);
  assert((await kept(page)).key === OLD, 'the link was not taken');
  await page.waitForFunction(async () => { const shell = await caches.match('/'); return !!shell && !(await shell.text()).includes('stale shell'); }, null, { timeout: 5000 });
  const stored = await page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(req.url);
    return urls;
  });
  assert(stored.length && !stored.some((url) => url.includes('#')), 'an address kept for offline has a part after #');
  await ctx.close();
  pwa.server.close();
});

const failed = r.summary();
await b.close();
server.close();
process.exit(failed ? 1 : 0);
