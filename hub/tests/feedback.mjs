// Acceptance checks for the in-page feedback control and the footer link: F1 to F8.
// Usage: node tests/feedback.mjs   (after python3 -I export.py && node build.mjs)
//
// There is no server-side feedback path any more: the control opens a prefilled
// GitHub issue in a new tab. Nothing here reaches github.com: every request to it
// is answered locally, so a check can follow a click into the new tab without
// leaving the machine.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, reporter, assert, sleep } from './harness.mjs';
import http from 'node:http';
import { wrapPage } from '../skeleton.mjs';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const REPO = 'dommango/basis-for-a-database-site';

function serve() {
  const page = Buffer.from(wrapPage(readFileSync(join(dist, 'the-long-segue.html'), 'utf8')));
  const data = readFileSync(join(dist, 'data.json'));
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0].split('#')[0];
    const nodata = url.startsWith('/nodata/');
    const file = url.replace(/^\/nodata\//, '/').replace(/^\/$/, '/the-long-segue.html');
    if (file === '/the-long-segue.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(page);
    }
    if (file === '/data.json') {
      if (nodata) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(data);
    }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () =>
    resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

const { server, base } = await serve();
const b = await browser();
const r = reporter();

async function open(path = '/', opts = {}) {
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, hasTouch: !!opts.hasTouch, isMobile: !!opts.isMobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const log = { errors: [], warnings: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); if (m.type() === 'warning') log.warnings.push(m.text()); });
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await ctx.route('https://github.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stub</title>' }));
  await page.goto(base + path, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  r.setPage(page);
  return { ctx, page, log };
}

// A closed dialog is display:none, so waiting on a selector would wait for a
// visible element that never comes; the open flag is what these checks mean.
const waitOpen = (page, want) => page.waitForFunction(
  (w) => document.querySelector('dialog.fb-sheet').open === w, want, { timeout: 3000 });
const openSheet = async (page) => {
  await page.locator('.fb-open').click();
  await waitOpen(page, true);
};
// The prompt sections each template's prefilled body must open with: a supplied
// body replaces the template's own, so these have to travel in the link.
const PROMPTS = {
  'data-correction.md': ['**Show or page affected:**', "**What's wrong:**", '**What it should be:**'],
  'bug.md': ['**What happened:**', '**What you expected:**'],
};
const linkHrefs = (page) => page.evaluate(() =>
  [...document.querySelectorAll('.fb-link')].map((a) => ({ template: a.dataset.template, href: a.getAttribute('href') })));

// ---------- F1: one page, the ordinary path ----------
{
  const { ctx, page, log } = await open('/');

  await r.check('F1', 'The note button is there at rest and nothing is sent to the old endpoint', async () => {
    const button = page.locator('.fb-open');
    assert(await button.count() === 1, 'no feedback button');
    assert(await button.isVisible(), 'the feedback button is not visible');
    assert(await page.locator('dialog.fb-sheet[open]').count() === 0, 'the sheet is open before it was asked for');
    const posts = log.requests.filter((q) => q.url.includes('/api/feedback'));
    assert(!posts.length, 'the page reached the removed feedback endpoint');
    const local = log.requests.filter((q) => q.url.startsWith(base)).map((q) => q.url.slice(base.length));
    assert(local.every((u) => u === '/' || u === '/data.json'), 'local: ' + local.join(', '));
  });

  await r.check('F2', 'Cmd/Ctrl+Shift+F opens it, and the same keys in a text box do not', async () => {
    await page.keyboard.press('Control+Shift+KeyF');
    await waitOpen(page, true);
    await page.keyboard.press('Escape');
    await waitOpen(page, false);

    await page.evaluate(() => window.__hub.open('your-shows'));
    await page.locator('#your-shows .yours-box').first().focus();
    await page.keyboard.press('Control+Shift+KeyF');
    await sleep(200);
    assert(await page.evaluate(() => !document.querySelector('dialog.fb-sheet').open), 'the shortcut fired while typing');
  });

  await r.check('F3', 'Each link opens a prefilled GitHub issue for this repo, URL-encoded, with the page and the loaded night in it', async () => {
    await openSheet(page);
    const links = await linkHrefs(page);
    assert(links.length === 2, 'expected two templates, got ' + links.length);

    for (const { template, href } of links) {
      assert(href.startsWith(`https://github.com/${REPO}/issues/new?`), 'wrong repo/path: ' + href);
      const params = new URL(href).searchParams;
      assert(params.get('template') === template, `template param is ${params.get('template')}, expected ${template}`);
      assert(params.get('title').length > 0, 'no title param');
      const body = params.get('body');
      const prompts = PROMPTS[template];
      assert(prompts, 'unexpected template ' + template);
      assert(body.startsWith(prompts.join('\n\n') + '\n\n'), 'body does not open with the template prompts: ' + JSON.stringify(body));
      assert(!body.includes('<!--'), 'body carries the template comment: ' + JSON.stringify(body));
      assert(/\nContext: \S+ · \d{4}-\d{2}-\d{2}(-2)? · [^\n]+\nBrowser: .+$/.test(body), 'body: ' + JSON.stringify(body));
      // A raw space or newline in the href would mean something went out unencoded.
      assert(!/[\s]/.test(href), 'href carries an unencoded character: ' + href);
    }

    const [tab] = await Promise.all([page.context().waitForEvent('page'), page.locator('.fb-link').first().click()]);
    await tab.waitForLoadState();
    assert(tab.url() === links[0].href, 'the click opened ' + tab.url());
    await waitOpen(page, false);
    await tab.close();
    return `${links.length} templates, both pointing at ${REPO}`;
  });

  await r.check('F4', 'Esc and the close button both close it, and focus returns to the trigger', async () => {
    await openSheet(page);
    await page.keyboard.press('Escape');
    await waitOpen(page, false);
    assert(await page.evaluate(() => document.activeElement.classList.contains('fb-open')), 'focus did not return to the button after Escape');
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement);
      return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
    });
    assert(ring, 'no focus ring on the feedback button');

    await openSheet(page);
    await page.locator('.fb-head button.icon-btn').click();
    await waitOpen(page, false);
  });

  await r.check('F7', 'The footer landmark links to the GitHub repository, in a new tab, with a focus ring', async () => {
    const link = page.getByRole('contentinfo').getByRole('link', { name: /GitHub/ });
    assert(await link.count() === 1, 'no GitHub link in a footer landmark');
    assert(await link.getAttribute('href') === 'https://github.com/dommango/basis-for-a-database-site', 'href: ' + await link.getAttribute('href'));
    assert(await link.getAttribute('target') === '_blank', 'the link does not open a new tab');
    assert((await link.getAttribute('rel') || '').split(' ').includes('noopener'), 'rel lacks noopener');
    await page.keyboard.press('Tab');
    await link.focus();
    const ring = await link.evaluate((a) => parseFloat(getComputedStyle(a).outlineWidth) > 0 && getComputedStyle(a).outlineStyle !== 'none');
    assert(ring, 'no focus ring on the footer link');
  });

  await r.check('F-console', 'Opening and closing the control raises nothing in the console', async () => {
    const msgs = [...log.errors, ...log.warnings];
    assert(!msgs.length, msgs.slice(0, 3).join(' | '));
    return `${log.errors.length} console error(s)`;
  });

  await ctx.close();
}

// ---------- F5: the phone ----------
{
  const { ctx, page } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await r.check('F5', 'It fits 375 px: no horizontal scroll, and every control inside the screen', async () => {
    await openSheet(page);
    const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert(iw === 375, `layout viewport widened to ${iw} px`);
    assert(sw <= iw, `scrollWidth ${sw} > innerWidth ${iw}`);
    const outside = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('.fb-form *, .fb-open')) {
        if (!el.getClientRects().length) continue;
        const rc = el.getBoundingClientRect();
        if (rc.width === 0) continue;
        if (rc.left < -0.5 || rc.right > innerWidth + 0.5) out.push(`${el.tagName}.${el.className} ${Math.round(rc.left)}..${Math.round(rc.right)}`);
      }
      return out;
    });
    assert(!outside.length, outside.slice(0, 4).join('; '));
    return `${sw} <= ${iw}`;
  });
  await r.check('F8', 'At 375 px the note button does not cover the footer link', async () => {
    await page.keyboard.press('Escape');
    await waitOpen(page, false);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const a = await page.getByRole('contentinfo').getByRole('link', { name: /GitHub/ }).boundingBox();
    const f = await page.locator('.fb-open').boundingBox();
    const apart = a.x + a.width <= f.x || f.x + f.width <= a.x || a.y + a.height <= f.y || f.y + f.height <= a.y;
    assert(apart, 'the note button overlaps the footer link');
  });
  await r.check('F10', 'At 375 px the note button does not cover chart content either', async () => {
    await page.keyboard.press('Escape');
    await waitOpen(page, false);
    await page.evaluate(() => window.__hub.open('timelines'));
    await sleep(300);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const chart = await page.locator('#timelines .stage').boundingBox();
    const f = await page.locator('.fb-open').boundingBox();
    const apart = chart.x + chart.width <= f.x || f.x + f.width <= chart.x || chart.y + chart.height <= f.y || f.y + f.height <= chart.y;
    assert(apart, 'the note button overlaps Timelines: chart ' + JSON.stringify(chart) + ' button ' + JSON.stringify(f));
  });
  await ctx.close();
}

// ---------- F9: the shortcut label follows the platform ----------
{
  const mac = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await mac.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }));
  const macPage = await mac.newPage();
  await macPage.goto(base + '/', { waitUntil: 'load' });
  await macPage.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });

  const other = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await other.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }));
  const otherPage = await other.newPage();
  await otherPage.goto(base + '/', { waitUntil: 'load' });
  await otherPage.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });

  r.setPage(otherPage);
  await r.check('F9', 'The note button shows Cmd+Shift+F on a Mac and Ctrl+Shift+F everywhere else', async () => {
    const macTitle = await macPage.locator('.fb-open').getAttribute('title');
    const otherTitle = await otherPage.locator('.fb-open').getAttribute('title');
    assert(macTitle.includes('⌘⇧F'), 'Mac title: ' + macTitle);
    assert(otherTitle.includes('Ctrl+Shift+F') && !otherTitle.includes('⌘'), 'non-Mac title: ' + otherTitle);
    const keys = await otherPage.locator('.fb-open').getAttribute('aria-keyshortcuts');
    assert(/Meta\+Shift\+F/.test(keys) && /Control\+Shift\+F/.test(keys), 'aria-keyshortcuts: ' + keys);
  });
  await mac.close();
  await other.close();
}

// ---------- F6: the archive did not load ----------
{
  const { ctx, page, log } = await open('/nodata/');
  await r.check('F6', 'It is still there when the archive did not load, and says no night is loaded', async () => {
    assert(await page.locator('section.mod').count() === 0, 'a module drew without data');
    await openSheet(page);
    const links = await linkHrefs(page);
    const body = new URL(links[0].href).searchParams.get('body');
    assert(/no night loaded/.test(body), 'context: ' + body);
    assert(await page.getByRole('contentinfo').getByRole('link', { name: /GitHub/ }).getAttribute('href') === `https://github.com/${REPO}`, 'no footer link without the archive');
    const uncaught = log.errors.filter((e) => e.startsWith('pageerror'));
    assert(!uncaught.length, uncaught.join(' | '));
  });
  await ctx.close();
}

const failed = r.summary();
await b.close();
server.close();
process.exit(failed ? 1 : 0);
