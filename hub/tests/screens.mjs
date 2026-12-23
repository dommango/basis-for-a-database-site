// Screenshots of the home screen and every view at desktop and phone width, for visual review, with the
// phone shots also laid out on one contact sheet, then Bisco Cracked's contact sheets: every card of the
// five sample fans, and five frames of every hand-off, at each width on one picture.
// Usage: node tests/screens.mjs [outDir] [cracked|views]   ("cracked": its sheets only; "views": no Cracked sheets)
import { serve, browser, sleep, stubTapeLookup } from './harness.mjs';
import { mkdirSync } from 'node:fs';
import { FANS, FRAMES, openStory, story, start, settle, go, showCard, holdAt, release, segueStarted } from './cracked-story.mjs';

const out = process.argv[2] || new URL('./shots/', import.meta.url).pathname;
const onlyCracked = process.argv[3] === 'cracked';
const onlyViews = process.argv[3] === 'views';
mkdirSync(out, { recursive: true });
// The preview page offers every view, the held-back ones too, so every view is shot.
const { server, base } = await serve({ preview: true });
const b = await browser();
const WIDTHS = [['desk', { width: 1280, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]];
const phoneCells = [];
for (const [tag, vp, mobile] of onlyCracked ? [] : WIDTHS) {
  const ctx = await b.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await stubTapeLookup(page);
  await page.goto(base + '/');
  await page.waitForFunction(() => window.__hub && window.__hub.ready);
  await sleep(1200);
  const keep = async (name) => {
    const png = await page.screenshot({ path: `${out}/${tag}-${name}.png`, fullPage: true });
    if (mobile) phoneCells.push({ src: `data:image/png;base64,${png.toString('base64')}`, cap: name });
  };
  await keep('00-home');
  // Bisco Cracked has its own sheets below.
  const ids = await page.evaluate(() => [...window.HUB.registry.list().map((m) => m.id).filter((id) => id !== 'biscuits-cracked'), 'about', 'dictionary', 'whats-new']);
  let n = 1;
  for (const id of ids) {
    await page.evaluate((i) => window.__hub.open(i), id);
    await sleep(700);
    await keep(`${String(n++).padStart(2, '0')}-${id}`);
  }
  await ctx.close();
}
// Every phone page on one sheet, six to a row, each shot whole at its own height.
if (phoneCells.length) {
  const rows = Array.from({ length: Math.ceil(phoneCells.length / 6) }, (_, r) => ({ head: '', cells: phoneCells.slice(r * 6, r * 6 + 6) }));
  await sheet(`${out}/phone-views.png`, `Every page at ${WIDTHS[1][1].width} px`, rows, 240);
}

// ---- Bisco Cracked's contact sheets ----
const shot = async (page) => `data:image/png;base64,${(await page.locator('.ck-stage').screenshot()).toString('base64')}`;

// Every card for one fan, still, in story order.
async function cardsOf(fan, phone) {
  const { ctx, page } = await openStory(b, base, fan, { phone, reducedMotion: 'reduce' });
  const { ids } = await story(page), cells = [];
  for (let i = 0; i < ids.length; i++) {
    await showCard(page, i);
    await sleep(60);
    cells.push({ src: await shot(page), cap: `${i + 1} · ${ids[i]}` });
  }
  await ctx.close();
  return { head: `Fan ${fan.id} · ${fan.label} · ${fan.nights.length} nights · ${ids.length} cards`, cells };
}

// Five frames of every hand-off between neighbours, for fan A: a segue held still at each frame, and a stop
// caught as it plays (its phases chain one after another, so they cannot all be held), each frame a beat apart.
async function handoffs(phone) {
  const { ctx, page } = await openStory(b, base, FANS[0], { phone });
  const { ids } = await story(page), rows = [];
  for (let i = 0; i + 1 < ids.length; i++) {
    await go(page, i);
    const kind = await page.evaluate(([a, z]) => window.HUB.crackedPlayer.kindOf(a, z), [ids[i], ids[i + 1]]);
    await start(page, i + 1);
    const cells = [];
    if (kind === 'segue') {
      const vt = await segueStarted(page);
      for (const t of FRAMES) { await holdAt(page, t); cells.push({ src: await shot(page), cap: `${t} ms` }); }
      await release(page);
      rows.push({ head: `${ids[i]} > ${ids[i + 1]} · segue · carries ${vt.carry}`, cells });
    } else {
      const t0 = Date.now();
      for (const t of [0, 500, 1000, 1500, 2000]) { await sleep(Math.max(0, t - (Date.now() - t0))); cells.push({ src: await shot(page), cap: `≈${Date.now() - t0} ms` }); }
      rows.push({ head: `${ids[i]} ‖ ${ids[i + 1]} · ${kind}`, cells });
    }
    await settle(page);
  }
  await ctx.close();
  return rows;
}

// One picture of rows of screenshots, drawn by the browser itself.
async function sheet(path, title, rows, cellWidth) {
  const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  await page.setContent(`<!doctype html><body style="margin:0;padding:24px;background:#0b0806;color:#f3eee6;font:13px ui-monospace,monospace;width:max-content">
    <h1 style="font:600 20px system-ui;margin:0 0 16px">${esc(title)}</h1>
    ${rows.map((r) => `<h2 style="font:500 13px ui-monospace,monospace;margin:18px 0 8px;color:#aca39b">${esc(r.head)}</h2>
      <div style="display:flex;gap:10px">${r.cells.map((c) => `<figure style="margin:0;width:${cellWidth}px"><img src="${c.src}" style="width:100%;display:block;outline:1px solid #39312d">
        <figcaption style="margin-top:4px;color:#aca39b">${esc(c.cap)}</figcaption></figure>`).join('')}</div>`).join('')}</body>`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path, fullPage: true });
  await ctx.close();
}

for (const [tag, phone, cell] of onlyViews ? [] : [['desk', false, 180], ['phone', true, 170]]) {
  const fans = [];
  for (const fan of FANS) fans.push(await cardsOf(fan, phone));
  await sheet(`${out}/${tag}-cracked-cards.png`, `Bisco Cracked · every card · ${tag}`, fans, cell);
  await sheet(`${out}/${tag}-cracked-handoffs.png`, `Bisco Cracked · five frames of each hand-off · fan A · ${tag}`, await handoffs(phone), cell);
}

await b.close();
server.close();
console.log('screenshots in', out);
