// Acceptance checks from the plan (section 7): A1–A14 every phase, plus the phase 1 extras.
// Real archive only: many checks open the real archive's own nights, so npm test runs this and
// test:fixture does not; tests/smoke.mjs is the browser suite that holds on any archive, the fixture
// included. No check pins a total the next show would move: a total is read from the built data.json
// (TOTAL) or recounted off its shows and tracks, a few of those also over a floor, at or just
// under the figure of 2026-12-15, that a longer archive only passes.
// Usage: node tests/acceptance.mjs   (after python3 -I export.py && node build.mjs)
import { serve, browser, reporter, assert, sleep, showAllTries, silentAudio, stubTapeLookup, jamLookup } from './harness.mjs';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverViews } from '../build-views.mjs';

// What the built page has to add up to. test_export.py holds data.json itself to the archive.
const TOTAL = (() => {
  const { shows, songs, allTimers, check, counts } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'data.json'), 'utf8'));
  const counted = shows.filter((row) => !(row[5] & 1));
  // An all-timer mark on Drumz is on no song, so the page's all-timers leave it out.
  const drumJams = allTimers.flatMap(([i, ...ks]) => ks.filter((k) => songs[shows[i][6][k] >> 4][0] === 'Drumz')).length;
  return { ...counts, shows: check.shows, counted: counted.length, allTimers: check.allTimers - drumJams, bare: counted.filter((row) => !row[6].length).length,
    nye: counted.filter((row) => row[0].endsWith('-12-31')).length };
})();
const commas = (n) => n.toLocaleString('en-US');
// Bust-outs counted off the raw setlists, never through derived.gaps(): a play `line` setlists or more
// after the song's last one, with songs that left and came back together sharing a row.
const recountBustOuts = (page, line = 100) => page.evaluate((line) => {
  const played = new Map();
  const { shows, songs } = window.__hub.ctx().data;
  shows.filter((s) => s.tracks.length).forEach((s, at) => {
    for (const song of new Set(s.tracks.map((t) => t.song).filter((song) => songs[song].title !== 'Drumz'))) played.set(song, [...(played.get(song) || []), at]);
  });
  const waits = [...played.values()].flatMap((ats) => ats.slice(1).map((to, k) => ({ from: ats[k], to, len: to - ats[k] - 1 })));
  const long = waits.filter((w) => w.len >= line);
  return { rows: new Set(long.map((w) => `${w.from}-${w.to}`)).size, plays: long.length, shows: new Set(long.map((w) => w.to)).size,
    top: waits.reduce((most, w) => Math.max(most, w.len), 0) };
}, line);

const { server, base } = await serve();
// The same page wrapped as a preview (PREVIEW_VIEWS=shown or the preview key, server/config.js):
// every view offered, the held-back ones included.
const { server: previewServer, base: previewBase } = await serve({ preview: true });
const b = await browser();
const r = reporter();
// The views come from where the build finds them (build-views.mjs) and from the page's own registry,
// so a new view is opened, drawn and has its Try buttons pressed by every check below with no list here
// to edit. The preview page offers every view, held-back ones included, in tile order: Live games
// first, then the key views (Explore), Shows, Songs, and Segues and records, each by its own `order`, then the
// held-back views on the Workshop shelf.
const FOUND = discoverViews(join(dirname(fileURLToPath(import.meta.url)), '..', 'src')).views;
const REGISTRY = await (async () => {
  const { ctx, page } = await open('/', { base: previewBase });
  const list = await page.evaluate(() => {
    const { registry, GROUPS } = window.HUB;
    // Every view also needs a heading of its own to go to once it leaves the Workshop.
    const heading = (m) => GROUPS.findIndex(([id]) => id === (m.key ? 'key' : m.group));
    return registry.shelves().flatMap((s) => s.views.map((m) => ({ m, shelf: s.id }))).map(({ m, shelf }) => ({
      id: m.id, title: m.title, preview: m.preview, teaser: m.teaser, retired: m.retired(), group: m.group, shelf, heading: heading(m) >= 0, by: m.by,
      does: ['string', 'function'].includes(typeof m.does), how: ['string', 'function'].includes(typeof m.how), parts: ['art', 'poster', 'mount'].filter((k) => typeof m[k] === 'function'),
      tries: m.tries.map((t) => ({ label: t.label, run: typeof t.run === 'function' })) }));
  });
  await ctx.close();
  return list;
})();
// VIEWS is every view, as a preview page offers them; a held-back one still opens by its address.
const VIEWS = REGISTRY.map((m) => m.id);
// Held back from the public page (`preview: true` in their HUB.register): no tile, no Next link to them.
const HELD = REGISTRY.filter((m) => m.preview).map((m) => m.id);
// A held-back view may carry `teaser: true`: the public page then tiles it, inert, as "Coming soon".
const TEASERS = REGISTRY.filter((m) => m.preview && m.teaser);
const OFFERED = VIEWS.filter((id) => !HELD.includes(id));
// The one view whose long name the top bar may cut short with an ellipsis; its page has the whole of it right below.
const CUT_SHORT = 'in-the-band';
const TITLES = REGISTRY.map((m) => m.title);
// A view whose tile has had its time (the Sixer Card, days after its run) keeps its place in the Menu.
const TILED = REGISTRY.filter((m) => !m.retired).map((m) => m.id);
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
// A7 allows exactly these two hosts, and only once the reader presses Hear the tape, but for Call the Jam and
// a past jam, which ask for their day's clip as they open (stubTapeLookup answers it; log.past holds the past jams T1 opened; tests/name-that-jam.mjs checks what it asks). The
// GoatCounter beacon host A7-visits checks below needs its own config, so this baseline
// (this suite's harness sets no GOATCOUNTER_CODE) stays just these two.
const RELISTEN = /^https:\/\/api\.relisten\.net\//;
const ARCHIVE = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;
const TAPE = [RELISTEN, ARCHIVE];
// Everything the page asked the network for that is not the page, its data, d3 or the fonts.
const tapeAsked = (log) => log.requests.filter((q) => TAPE.some((re) => re.test(q.url)) && q.url !== log.jam && !log.past?.includes(q.url));
const outside = (log, base, allow = []) => log.requests.filter((q) => !q.url.startsWith(base) && q.url !== log.jam && !log.past?.includes(q.url)
  && !FONTS.test(q.url) && q.url !== D3 && !q.url.startsWith('data:') && !allow.some((re) => re.test(q.url)));

async function open(path = '/', opts = {}) {
  const ctx = await (opts.browser || b).newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, reducedMotion: opts.reducedMotion || 'no-preference',
    hasTouch: !!opts.hasTouch, isMobile: !!opts.isMobile, deviceScaleFactor: 1, userAgent: opts.userAgent });
  const page = await ctx.newPage();
  const log = { errors: [], warnings: [], requests: [], past: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); if (m.type() === 'warning') log.warnings.push(m.text()); });
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await stubTapeLookup(page);
  // Before the first navigation, so a route or init script (openPwa's GoatCounter stub) covers
  // that load too, not just a later reload.
  if (opts.beforeGoto) await opts.beforeGoto(page);
  await page.goto((opts.base || base) + path, { waitUntil: 'load', referer: opts.referer });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  log.jam = await jamLookup(page);
  r.setPage(page);
  return { ctx, page, log };
}
async function scrollThrough(page, pause = 120) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = await page.evaluate(() => innerHeight);
  for (let y = 0; y <= h; y += Math.round(vh * 0.6)) { await page.evaluate((yy) => scrollTo(0, yy), y); await sleep(pause); }
}
const hub = (page, expr) => page.evaluate(expr);
// Open a view the way a tile does, and wait until it is the one on screen.
async function go(page, id) {
  await page.evaluate((i) => window.__hub.open(i), id);
  await page.waitForFunction((i) => (['home', 'about', 'dictionary', 'whats-new'].includes(i) ? window.__hub.page() === i : window.__hub.active() === i), id, { timeout: 10000 });
}

// ---------- R1: the views the build found are the views the page registered ----------
await r.check('R1', 'Every view file the build found registers its view, with a name, a tile line, a how line, who made it, a page and its wiring, and a picture if it has a tile', async () => {
  const found = FOUND.map((v) => v.id).sort(), registered = [...VIEWS].sort();
  assert(JSON.stringify(found) === JSON.stringify(registered), `found ${found.join(', ')}; registered ${registered.join(', ')}`);
  const bad = REGISTRY.flatMap((m) => [
    ...(!m.title || !m.does || !m.how ? [`${m.id}: a title, a does line and a how line`] : []),
    ...(!m.by.length || m.by.some((n) => !n) ? [`${m.id}: by, who made it`] : []),
    ...(!m.heading ? [`${m.id}: key: true or a group with a heading on the home screen`] : []),
    ...(m.retired ? ['poster', 'mount'] : ['art', 'poster', 'mount']).filter((k) => !m.parts.includes(k)).map((k) => `${m.id}: ${k}`),
    ...m.tries.filter((t) => !t.label || !t.run).map((t) => `${m.id}: a Try without a label or a run (${t.label})`),
  ]);
  assert(!bad.length, 'missing ' + bad.join('; '));
  return `${VIEWS.length} views, ${REGISTRY.reduce((n, m) => n + m.tries.length, 0)} Try buttons`;
});

// Text nearer than 16 px to a side of the screen. Text kept for a screen reader is passed over only while
// it is really clipped away, wherever the layout happens to leave it.
const inGutter = (page) => page.evaluate(() => {
  const out = [];
  const unseen = (el) => { const sr = el.closest('.sr-only'); return !!sr && getComputedStyle(sr).clipPath === 'inset(50%)'; };
  const skip = (el) => el.closest('.scroll-x, dialog, .deck, #tip, .preview-card, svg, canvas, [hidden]') || unseen(el);
  for (const el of document.querySelectorAll('#top *, #main *, #about *, #dictionary *, #whats-new *')) {
    if (skip(el) || !el.getClientRects().length) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!hasText && !/^(BUTTON|A|SELECT|INPUT)$/.test(el.tagName)) continue;
    const rc = el.getBoundingClientRect();
    if (rc.width === 0) continue;
    if (rc.left < 15.5 || rc.right > innerWidth - 15.5) out.push(`${el.tagName}.${el.className} ${Math.round(rc.left)}..${Math.round(rc.right)}`);
  }
  return out;
});
// A tile in the left column can run past its own edge and still clear the screen's gutter.
const pastTile = (page) => page.evaluate(() => [...document.querySelectorAll('.tile, .tile-soon')].flatMap((t) => {
  const edge = t.getBoundingClientRect().right;
  return [...t.querySelectorAll('.tile-name, .tile-badge, .tile-does')].flatMap((n) => {
    const right = n.getBoundingClientRect().right, at = `${t.dataset.id} .${n.className}`;
    return [...(right > edge + 0.5 ? [`${at} ${Math.round(right)} past ${Math.round(edge)}`] : []),
      ...(n.clientWidth && n.scrollWidth > n.clientWidth + 1 ? [`${at} text ${n.scrollWidth} wide in ${n.clientWidth}`] : [])];
  });
}));
// The home screen is laid out differently while a run is being played and between runs, so A2 looks at both,
// each at a fixed moment: Night 2 of the December 2026 run under way, and the day after that run ended.
const RUN_STATES = [{ name: 'a night on', at: '2026-12-16T02:00:00Z', tonight: true }, { name: 'between runs', at: '2026-12-21T19:00:00Z', tonight: false }];

// ---------- A1, A2: phone width ----------
{
  const { ctx, page } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const everyPage = ['home', ...VIEWS, 'about', 'dictionary', 'whats-new'];
  await r.check('A1', 'No horizontal scroll at 375 px, on the home screen or in any view', async () => {
    for (const id of everyPage) {
      await go(page, id);
      await sleep(150);
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert(iw === 375, `${id}: layout viewport widened to ${iw} px: something is wider than the screen`);
      assert(sw <= iw, `${id}: scrollWidth ${sw} > innerWidth ${iw}`);
    }
    return `${everyPage.length} pages`;
  });
  await r.check('A1-deck', 'At 375 px every top-bar control takes its own tap: none is covered by another', async () => {
    // A first visit, with the Release notes dot showing (A1 above already opened Release notes and cleared it).
    await page.evaluate(() => localStorage.removeItem('long-segue:seen'));
    for (const id of ['home', 'every-show', 'about', 'dictionary', 'whats-new']) {
      await go(page, id);
      await sleep(150);
      const covered = await page.evaluate(() => [...document.querySelectorAll('.deck a, .deck button')]
        .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
        .filter((el, _, all) => {
          const rc = el.getBoundingClientRect();
          const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
          // Edges, not just the centre: a control whose box runs into another's is drawn over it.
          const overlaps = all.some((o) => {
            if (o === el) return false;
            const ro = o.getBoundingClientRect();
            return rc.left < ro.right - 0.5 && ro.left < rc.right - 0.5 && rc.top < ro.bottom - 0.5 && ro.top < rc.bottom - 0.5;
          });
          return !hit || !el.contains(hit) || overlaps;
        }).map((el) => el.className || el.tagName));
      assert(!covered.length, `${id}: covered: ${covered.join(', ')}`);
    }
  });
  await r.check('A2', 'Side gutter of at least 16 px at 375 px, and every home tile holds its own text, with a night on and between runs', async () => {
    for (const state of RUN_STATES) {
      // With no word from the game's server the page goes by its own clock, which is fixed here.
      const { ctx: phoneCtx, page: phone } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, beforeGoto: async (pg) => {
        await pg.clock.setFixedTime(new Date(state.at));
        await pg.route('**/api/game/sixer*', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false}' }));
      } });
      try {
        for (const id of everyPage) {
          await go(phone, id);
          await sleep(150);
          const bad = await inGutter(phone);
          assert(!bad.length, `${state.name}, ${id}: ${bad.slice(0, 5).join('; ')}`);
        }
        await go(phone, 'home');
        assert(await phone.locator('.home-tonight').isVisible() === state.tonight, `${state.name}: the line about tonight is ${state.tonight ? 'missing' : 'showing'}`);
        const past = await pastTile(phone);
        assert(!past.length, `${state.name}: text past its own tile: ${past.join('; ')}`);

        // Broken on purpose, each fault has to be seen.
        await phone.evaluate(() => { document.querySelector('#home-lede').style.cssText = 'position:fixed;left:0;top:200px;width:auto;height:auto;clip-path:none'; });
        assert((await inGutter(phone)).some((x) => x.includes('home-lede')), `${state.name}: a screen-reader line showing at the screen's edge went unseen`);
        await phone.evaluate(() => { document.querySelector('#home-lede').style.cssText = '';
          const name = document.querySelector('.tile .tile-name'); name.style.transform = `translateX(${5 - name.getBoundingClientRect().left}px)`; });
        assert((await inGutter(phone)).some((x) => x.includes('tile-name')), `${state.name}: a tile's name 5 px from the edge went unseen`);
        await phone.evaluate(() => { const name = document.querySelector('.tile .tile-name');
          name.style.cssText = 'white-space:nowrap'; name.textContent = 'A name far too long for its tile '.repeat(4); });
        assert((await pastTile(phone)).some((x) => x.includes('tile-name')), `${state.name}: a name wider than its tile went unseen`);
      } finally { await phoneCtx.close(); }
    }
    return RUN_STATES.map((s) => s.name).join(', ');
  });
  await r.check('A1-taps', 'At 375 px every control on every page is 44 px each way to tap, a word in a sentence aside', async () => {
    const small = (id) => page.evaluate((at) => [...document.querySelectorAll('button, select, input, textarea, a')]
      .filter((n) => n.checkVisibility({ visibilityProperty: true }) && !n.matches('.term, .fb-trap') && !(n.tagName === 'A' && getComputedStyle(n).display === 'inline'))
      .map((n) => ({ n, box: n.getBoundingClientRect(), label: n.closest('label')?.getBoundingClientRect().height || 0 }))
      .filter(({ box }) => box.width > 1 && box.height > 1)
      .filter(({ box, label }) => box.width < 43.5 || Math.max(box.height, label) < 43.5)
      .map(({ n, box }) => `${at}: ${n.className || n.tagName} ${Math.round(box.width)}x${Math.round(box.height)}`), id);
    const bad = [];
    const pages = [...VIEWS.filter((v) => v !== 'biscuits-cracked'), 'about', 'dictionary', 'whats-new', 'home'];
    for (const id of pages) {
      await go(page, id);
      await sleep(150);
      bad.push(...await small(id));
    }
    assert(!bad.length, [...new Set(bad)].slice(0, 12).join('; '));
    return `${pages.length} pages`;
  });
  await r.check('A1-tap-words', 'A touch screen is told to tap, never to click, and a desktop is still told to click', async () => {
    const said = async (p, id) => { await go(p, id); await sleep(150); return p.evaluate(() => document.querySelector('#main').innerText); };
    const pages = [...VIEWS.filter((v) => v !== 'biscuits-cracked'), 'about', 'dictionary', 'home']; // Release notes quote older wording
    const bad = [];
    for (const id of pages) if (/\bclick\b/i.test(await said(page, id))) bad.push(id);
    assert(!bad.length, 'still says click on a phone: ' + bad.join(', '));
    assert(/Tap a song to see where it fits/.test(await said(page, 'one-show')), 'Dissect a show does not say tap');
    const desk = await open('/');
    try {
      assert(/Click a song to see where it fits/.test(await said(desk.page, 'one-show')), 'Dissect a show no longer says click on a desktop');
      assert(/Click one to follow it/.test(await said(desk.page, 'timelines')), 'Song timelines no longer says click on a desktop');
    } finally { await desk.ctx.close(); }
    return `${pages.length} pages`;
  });
  await r.check('A1-tries', 'At 375 px each view’s Tries are one dropdown in place of the row, and picking one answers as its button does', async () => {
    let picked = 0;
    for (const id of VIEWS) {
      await go(page, id);
      await sleep(150);
      if (!(await page.locator(`#${id} .try`).count())) continue;
      assert(!(await page.locator(`#${id} .try-row`).isVisible()), `${id}: the row of Try buttons still shows`);
      const pick = page.locator(`#${id} .try-pick`);
      assert(await pick.isVisible(), `${id}: no Try dropdown`);
      const box = await pick.boundingBox();
      assert(box.height >= 44, `${id}: the dropdown is ${box.height} px tall`);
      const options = () => pick.locator('option:not([value=""])').allTextContents();
      const want = await page.locator(`#${id} .try`).allTextContents();
      if (want.length > 3) {
        const few = await options();
        assert(few.join('|') === [...want.slice(0, 3), `Show all ${want.length}`].join('|'), `${id}: the dropdown opens on ${few.join('|')}`);
        await pick.selectOption('all');
        const prompt = await pick.locator('option:checked').textContent();
        assert(prompt === `Pick one of ${want.length}…`, `${id}: after Show all the dropdown reads ${prompt}`);
      }
      const labels = await options();
      assert(labels.join('|') === want.join('|'), `${id}: dropdown ${labels.join('|')} vs buttons ${want.join('|')}`);
      const k = Math.min(1, want.length - 1); // the second, or the only one
      await pick.selectOption(String(k));
      await sleep(250);
      const said = await page.locator(`#${id} .try-answer`).textContent();
      assert(said.length > 20 && !/undefined|NaN|null/.test(said), `${id} · ${labels[k]}: ${JSON.stringify(said)}`);
      assert((await page.locator(`#${id} .try`).nth(k).getAttribute('aria-pressed')) === 'true', `${id}: the picked Try is not marked as pressed`);
      picked++;
    }
    assert(picked >= 10, `only ${picked} views have a Try dropdown`);
    return `${picked} views`;
  });
  await ctx.close();
}
{
  // Segues by year: the real line is on screen the moment the view opens, and the switch moves between all four charts.
  const { ctx, page } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await r.check('P1-charts', 'Segues by year opens on a drawn line at 375 px and switches between its four charts', async () => {
    assert((await page.evaluate(() => innerWidth)) === 375, 'layout viewport is not 375 px');
    await go(page, 'segues-by-year');
    await sleep(400);
    const first = await page.evaluate(() => ({ state: window.__hub.view('segues-by-year').chart.state,
      cap: document.querySelector('.climb-cap').textContent, points: document.querySelectorAll('.climb-svg circle').length }));
    assert(first.state === 'share', 'the view opened on ' + first.state);
    assert(first.points > 15, 'the opening chart drew only ' + first.points + ' points');
    assert(first.cap.length > 30 && !/undefined|NaN|null/.test(first.cap), 'opening caption: ' + first.cap);
    for (const [label, state] of [['Longest run without a stop', 'chain'], ['Fan rating', 'rating'], ['Rating by reprises', 'returns'], ['Segue share', 'share']]) {
      await page.locator('.climb-side .switch button', { hasText: label }).click();
      await sleep(400);
      const at = await page.evaluate(() => ({ state: window.__hub.view('segues-by-year').chart.state, cap: document.querySelector('.climb-cap').textContent }));
      assert(at.state === state, `${label} drew ${at.state}`);
      assert(at.cap.length > 30 && !/undefined|NaN|null/.test(at.cap), `${label} caption: ${at.cap}`);
    }
    return `${first.points} points, four charts`;
  });
  await ctx.close();
}
{
  const { ctx, page } = await open('/', { reducedMotion: 'reduce' });
  await r.check('P1-half', 'Segues by year names the year songs passed half at 375, 768 and 1280 px, clear of everything else drawn, whichever sentence is showing', async () => {
    const measure = () => page.evaluate(() => {
      const root = document.querySelector('.climb-svg'), label = root.querySelector('.peak-label');
      if (!label) return { bad: ['no label'] };
      const box = label.getBoundingClientRect(), frame = root.getBoundingClientRect();
      const hits = (b) => b.left < box.right && b.right > box.left && b.top < box.bottom && b.bottom > box.top;
      const path = root.querySelector('path[stroke-width="2.5"]'), toScreen = path.getScreenCTM();
      const line = Array.from({ length: Math.ceil(path.getTotalLength()) + 1 }, (_, i) => path.getPointAtLength(i).matrixTransform(toScreen));
      const texts = [...root.querySelectorAll('text')].filter((t) => t !== label && t.textContent);
      const half = window.__hub.ctx().derived.yearly().find((d) => d.share >= 0.5).y;
      const bad = [
        !(box.width > 60 && box.height > 8 && label.checkVisibility({ opacityProperty: true, visibilityProperty: true })) && 'not visible',
        label.textContent !== `half of all songs by ${half}` && `says ${label.textContent}`,
        getComputedStyle(label).fontSize !== '11px' && 'not 11px',
        !(box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom) && 'outside the drawing',
        line.some((p) => hits({ left: p.x - 1.25, right: p.x + 1.25, top: p.y - 1.25, bottom: p.y + 1.25 })) && 'on the data line',
        [...root.querySelectorAll('circle')].some((c) => hits(c.getBoundingClientRect())) && 'on a dot',
        ...texts.filter((t) => hits(t.getBoundingClientRect())).map((t) => `on ${t.textContent}`),
        [...root.querySelectorAll('.era-stretch rect')].some((n) => hits(n.getBoundingClientRect())) && 'on a dashed band',
      ].filter(Boolean);
      return { bad, lines: label.querySelectorAll('tspan').length || 1, cap: document.querySelector('.climb-cap').textContent };
    });
    const seen = [];
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await go(page, 'home');
      await go(page, 'segues-by-year');
      await page.evaluate(() => document.fonts.ready);
      await sleep(300);
      const rest = await measure();
      assert(!rest.bad.length, `${width} px: ${rest.bad.join(', ')}`);
      const years = await page.evaluate(() => window.__hub.ctx().derived.yearly().filter((d) => d.share != null).map((d) => d.y));
      for (const year of years) {
        await page.evaluate((y) => window.HUB.hub.instance('segues-by-year').showYear(y), year);
        await sleep(50);
        const door = await measure();
        assert(door.cap?.startsWith(`${year}: `), `${width} px: the door for ${year} says ${door.cap}`);
        assert(!door.bad.length, `${width} px, ${year}: ${door.bad.join(', ')}`);
      }
      seen.push(`${width} px: ${rest.lines} line${rest.lines === 1 ? '' : 's'}`);
    }
    return seen.join(', ');
  });
  await r.check('P5-covers-phone', 'On a phone Covers by artist gives the name the row’s width, with the plays on a line of their own', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await go(page, 'timelines');
    await page.locator('#timelines button[data-key="kind"][data-val="covers"]').click();
    const rows = await page.evaluate(() => [...document.querySelectorAll('.covers-by-artist .takes-row')].map((row) => {
      const [all, name, songs, plays] = [row, ...['.tt', '.tv', '.ts'].map((c) => row.querySelector(c))].map((n) => n.getBoundingClientRect());
      return { wide: name.width / all.width, apart: plays.top >= songs.bottom - 1 && songs.top >= name.bottom - 1, inside: plays.right <= all.right + 1 };
    }));
    assert(rows.length > 0 && rows.every((q) => q.wide > 0.8 && q.apart && q.inside), JSON.stringify(rows));
    return `${rows.length} rows`;
  });
  await ctx.close();
}

// ---------- Desktop run: the home screen, opening views, and the checks that hold across all of them ----------
const OFFERED_TILES = OFFERED.filter((id) => TILED.includes(id));
const OFFERED_TITLES = REGISTRY.filter((m) => OFFERED_TILES.includes(m.id)).map((m) => m.title);
const GROUPS = ['Live games', 'Explore', 'Shows', 'Songs', 'Segues and records'];
{
  const { page, log, ctx } = await open('/');
  await r.check('H1', 'Home is the title, two doors, every night as a strip, one night and one plainly named tile per view under its heading', async () => {
    const home = await page.evaluate(() => ({
      text: document.getElementById('top').innerText,
      // The night's own song names (drawn, and again in the setlist line) are the night, not the menu.
      songs: [...document.querySelectorAll('#home-night .night-stage, #home-night .night-setlist')].map((n) => n.innerText).join(' '),
      lede: document.getElementById('home-lede').textContent,
      doors: [...document.querySelectorAll('#home-doors .door')].map((d) => d.querySelector('.label').textContent),
      groups: [...document.querySelectorAll('.tile-group-h')].map((h) => h.textContent),
      tiles: [...document.querySelectorAll('.tile')].map((t) => ({ id: t.dataset.id, name: t.querySelector('.tile-name').textContent,
        does: t.querySelector('.tile-does').textContent, art: !!t.querySelector('.tile-art'), h: t.getBoundingClientRect().height })),
      heights: [...document.querySelectorAll('.tiles li')].map((li) => Math.round(li.getBoundingClientRect().height)),
      mounted: window.__hub.mounted(), main: document.getElementById('main').hidden,
      strip: { canvas: !!document.querySelector('#home-strip canvas'), max: +document.querySelector('#home-strip input[type="range"]')?.max,
        years: [...document.querySelectorAll('.night-years .year-door')].map((a) => a.dataset.id) },
    }));
    assert(home.strip.canvas && home.strip.max === TOTAL.counted - 1, 'the strip does not hold every night: ' + JSON.stringify(home.strip));
    assert(JSON.stringify(home.strip.years) === JSON.stringify(['every-show', 'follow-the-tour', 'top-songs', 'segues-by-year']), 'year doors: ' + home.strip.years.join(', '));
    assert(home.lede && !/^[\d,]+ shows/.test(home.lede), 'the repeated totals line is still on the home screen: ' + home.lede);
    assert(home.doors.length === 2 && /^On \d+ [A-Z][a-z]+$/.test(home.doors[0]) && home.doors[1] === 'Newest night',
      'doors: ' + home.doors.join(', '));
    assert(JSON.stringify(home.groups) === JSON.stringify(GROUPS), 'headings: ' + home.groups.join(', '));
    assert(JSON.stringify(home.tiles.map((t) => t.name)) === JSON.stringify(OFFERED_TITLES), 'tiles read ' + home.tiles.map((t) => t.name).join(', '));
    assert(JSON.stringify(home.tiles.map((t) => t.id)) === JSON.stringify(OFFERED_TILES), 'tile order: ' + home.tiles.map((t) => t.id).join(', '));
    const thin = home.tiles.filter((t) => !t.art || t.does.length < 12 || t.does.split(' ').length > 12);
    assert(!thin.length, 'tiles without a picture or a short line: ' + thin.map((t) => t.id).join(', '));
    assert(!home.mounted.length && home.main, 'a view was mounted behind the home screen: ' + home.mounted.join(','));
    // A menu's words: twenty for the page around the tiles and ten a tile (160 when there were fourteen),
    // plus eighty for the two doors, the five headings and the night's name, facts,
    // buttons and two key doors, thirty for the four year doors and their year, and ten for the band's next
    // announced show, and ten for It's Good to Have You in the Band, a long name that needs its line to say what it is. The night's song names are counted apart: they are its setlist,
    // and its length is the band's. A separator like "·" or ">" is not a word.
    const count = (t) => t.split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
    const words = count(home.text) - count(home.songs), budget = 20 + 10 * home.tiles.length + 130;
    assert(words < budget, `the home screen carries ${words} words, over ${budget}; it is a menu, not an essay`);
    return `${home.tiles.length} tiles, ${words} words around a ${count(home.songs)}-word night`;
  });
  await r.check('H2', 'A tile opens its view under its own address, and Back returns to the tiles', async () => {
    await page.locator('.tile', { hasText: 'Segue Network' }).click();
    await sleep(400);
    const at = await page.evaluate(() => ({ active: window.__hub.active(), hash: location.hash, home: document.getElementById('top').hidden,
      focus: document.activeElement === document.querySelector('#connections h1'), top: scrollY,
      back: !document.querySelector('.deck-back').hidden, here: document.querySelector('.deck-here').textContent }));
    assert(at.active === 'connections' && at.hash === '#connections', JSON.stringify(at));
    assert(at.home && at.focus && at.top === 0, 'the view did not take over the page: ' + JSON.stringify(at));
    assert(at.back && at.here === 'Segue Network', 'the top bar does not name the view: ' + JSON.stringify(at));
    await page.locator('#connections .mod-more a', { hasText: 'Next:' }).click();
    await sleep(300);
    const next = OFFERED[OFFERED.indexOf('connections') + 1];
    assert((await hub(page, () => window.__hub.active())) === next, `Next did not open the following view, ${next}`);
    await page.goBack();
    await sleep(300);
    assert((await hub(page, () => window.__hub.active())) === 'connections', 'Back did not return to the view before');
    const back = await page.evaluate(() => ({ focus: document.activeElement?.id, title: document.title }));
    assert(back.focus === 'connections-h' && back.title === 'Segue Network · Basis for a Database', 'after Back: ' + JSON.stringify(back));
    await page.goBack();
    await sleep(300);
    const home = await page.evaluate(() => ({ page: window.__hub.page(), hash: location.hash, tiles: document.querySelectorAll('.tile').length,
      shown: !document.getElementById('top').hidden, mounted: window.__hub.mounted().length }));
    assert(home.page === 'home' && home.hash === '' && home.shown && home.tiles === OFFERED_TILES.length && home.mounted === 0, JSON.stringify(home));
    await go(page, 'timelines');
    await page.locator('.deck-back').click();
    await sleep(200);
    assert((await hub(page, () => window.__hub.page())) === 'home', 'Home in the top bar did not go home');
  });
  await r.check('A3', 'Every view opens complete: its name, one line on how to use it, and a drawn body', async () => {
    for (const [i, id] of VIEWS.entries()) {
      await go(page, id);
      await sleep(250);
      const bad = await page.evaluate(([vid, title]) => {
        const s = document.getElementById(vid), out = [];
        if (!s) return [vid + ' missing'];
        if (s.querySelector('h1')?.textContent !== title) out.push(vid + ' heading reads ' + s.querySelector('h1')?.textContent);
        const how = s.querySelector('.mod-head .how')?.textContent.trim() || '';
        if (!how) out.push(vid + ' has no how line');
        if (how.split(/\s+/).length > 28) out.push(vid + ' how line runs to ' + how.split(/\s+/).length + ' words');
        const body = s.querySelector('.mod-body');
        // A view that needs the reader's own marked shows (Bisco Cracked) says in one line how to start when none are marked.
        const thin = body && body.querySelector(':scope > .too-thin')?.textContent.trim();
        if (!body || !body.children.length || (body.getBoundingClientRect().height < 120 && !thin)) out.push(vid + ' body');
        for (const el of [s.querySelector('.mod-head'), ...body.children]) if (getComputedStyle(el).opacity === '0') out.push(vid + ' hidden block');
        if (document.querySelectorAll('section.mod').length !== 1) out.push(vid + ' is not the only view on the page');
        return out;
      }, [id, TITLES[i]]);
      assert(!bad.length, bad.join(', '));
    }
  });
  await r.check('T1', 'A view shows three Tries at most until Show all, and every Try moves its view and answers in a sentence', async () => {
    let pressed = 0;
    for (const id of VIEWS) {
      await go(page, id);
      await sleep(200);
      const n = await page.locator(`#${id} .try`).count();
      const shown = await page.locator(`#${id} .try:visible`).count();
      assert(shown === Math.min(3, n), `${id}: ${shown} of its ${n} Tries show at first`);
      assert((await page.locator(`#${id} .try-all`).count()) === (n > 3 ? 1 : 0), `${id}: wrong Show all for ${n} Tries`);
      await showAllTries(page, id);
      assert((await page.locator(`#${id} .try:visible`).count()) === n, `${id}: Show all left some of its ${n} Tries put away`);
      for (let k = 0; k < n; k++) {
        const btn = page.locator(`#${id} .try`).nth(k);
        await btn.click();
        await sleep(250);
        const said = await page.locator(`#${id} .try-answer`).textContent();
        const label = await btn.textContent();
        assert(said.length > 20 && /\d/.test(said) && !/undefined|NaN|null|\[object/.test(said), `${id} · ${label}: ${JSON.stringify(said)}`);
        assert(said.split(/\s+/).length <= 40, `${id} · ${label} answers in ${said.split(/\s+/).length} words`);
        assert((await btn.getAttribute('aria-pressed')) === 'true', `${id} · ${label} is not marked as pressed`);
        assert((await hub(page, () => window.__hub.active())) === id, `${id} · ${label} left the view`);
        pressed++;
        const past = await hub(page, () => { const v = window.__hub.view('past-jams'); return v && v.p ? HUB.relisten.API + v.p.take.show.date : null; });
        if (past) log.past.push(past);
      }
    }
    assert(pressed >= 20, 'only ' + pressed + ' Try buttons on the page');
    return pressed + ' buttons';
  });
  await r.check('T2', 'Every show: New Year’s Eve lights only 12-31 shows, and a clicked dot clears the highlight', async () => {
    await go(page, 'every-show');
    await sleep(2600);
    await showAllTries(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'New Year’s Eve' }).click();
    const lit = await page.evaluate(() => { const v = window.__hub.view('every-show'); return [...v.lit].map((i) => v.ctx.data.shows[i].date.slice(5)); });
    assert(lit.length === TOTAL.nye && lit.every((d) => d === '12-31'), `${lit.length} lit: ${[...new Set(lit)].join(',')}`);
    return lit.length + ' shows lit';
  });
  await r.check('T3-tapes', 'Every show: Most-taped night sorts by best tape and picks 2026-07-10, the 9-tape night', async () => {
    await go(page, 'every-show');
    await sleep(400);
    await showAllTries(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'Most-taped night' }).click();
    await sleep(400);
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show');
      return { layout: v.layout, lit: [...v.lit].map((i) => v.ctx.data.shows[i].date), panel: document.querySelector('.es-panel .es-tapes')?.textContent };
    });
    assert(got.layout === 'tapes', 'layout ' + got.layout);
    assert(got.lit.length === 1 && got.lit[0] === '2026-07-10', 'lit ' + got.lit.join(','));
    assert(got.panel === '9 tapes · none rated yet', 'panel ' + got.panel);
    const said = await page.locator('#every-show .try-answer').textContent();
    assert(/^2026-07-10 at .*: 9 tapes on relisten, more than any other night\.$/.test(said), said);
    return said;
  });
  await r.check('A11', 'Clicking a dot fills the panel with that night, and Open this show opens it', async () => {
    await go(page, 'every-show');
    await page.locator('#every-show .switch button[data-layout="date"]').click();
    await sleep(2300);
    const target = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), shows = v.ctx.data.shows;
      const s = shows.find((x) => x.date === '1999-05-11');
      // The dot can sit below the fold (a Try may have left a taller layout on), and a click there lands on nothing.
      scrollBy(0, v.cv.getBoundingClientRect().top + v.L.y[s.i] - innerHeight / 2);
      const rc = v.cv.getBoundingClientRect();
      return { x: rc.left + v.L.x[s.i], y: rc.top + v.L.y[s.i], i: s.i };
    });
    await page.mouse.click(target.x, target.y);
    await sleep(600);
    const st = await page.evaluate(() => ({ show: window.__hub.state().show, lit: window.__hub.view('every-show').lit,
      date: document.querySelector('.es-panel .es-date')?.textContent, sets: document.querySelectorAll('.es-panel .es-set').length }));
    assert(st.show === target.i, `store show ${st.show} != ${target.i}`);
    assert(st.date === '1999-05-11' && st.sets >= 2, 'panel: ' + JSON.stringify(st));
    assert(st.lit === null, 'the highlight stayed after a dot was clicked');
    await page.locator('.es-panel [data-open]').click();
    await sleep(600);
    const arcs = await page.evaluate(() => ({ active: window.__hub.active(), date: document.querySelector('.inv-info .num')?.textContent, hash: location.hash }));
    assert(arcs.active === 'one-show' && arcs.date === '1999-05-11' && arcs.hash === '#one-show-1999-05-11', JSON.stringify(arcs));
  });
  await r.check('P1-layouts', 'All five public flat Every show walls keep every night', async () => {
    await go(page, 'every-show');
    const counts = [];
    for (const name of ['date', 'rating', 'tapes', 'place', 'day']) {
      await page.locator(`#every-show .switch button[data-layout="${name}"]`).click();
      await sleep(2300);
      counts.push(await page.evaluate(() => {
        const v = window.__hub.view('every-show');
        let n = 0;
        for (let i = 0; i < v.L.x.length; i++) if (Number.isFinite(v.L.x[i]) && v.L.x[i] >= 0 && v.L.x[i] <= v.W && v.L.y[i] >= 0 && v.L.y[i] <= v.L.H) n++;
        return n;
      }));
    }
    assert(counts.length === 5 && counts.every((c) => c === TOTAL.shows), counts.join(','));
    return counts.join(',');
  });
  await r.check('P7-rarity', 'Show rarity: the Record book ranks the rarest setlist first, Every show colours by it, and the newest reading stops at the frontier', async () => {
    await go(page, 'record-book');
    await sleep(300);
    const want = await page.evaluate(() => {
      const v = window.__hub.view('record-book'), D = v.ctx.data, list = D.shows.filter((s) => s.tracks.length), last = new Map(), scored = [];
      const vehicle = /\bJam\b|Drum|^unknown$|Medley|Soundcheck|Countdown|Improv/;
      list.forEach((s, pos) => {
        const gaps = [...new Set(s.tracks.map((t) => t.song))].filter((song) => !vehicle.test(D.songs[song].title) && last.has(song))
          .map((song) => pos - last.get(song) - 1);
        for (const t of s.tracks) last.set(t.song, pos);
        if (s.countable && new Set(s.tracks.map((t) => t.set)).size >= 2 && gaps.length >= 8) scored.push({ s, avg: gaps.reduce((a, b) => a + b, 0) / gaps.length });
      });
      const top = scored.reduce((a, b) => (b.avg > a.avg ? b : a)), newest = scored[scored.length - 1];
      return { top: top.s.date, avg: top.avg.toFixed(1), n: scored.length, newest: newest.s.date, newestAvg: newest.avg.toFixed(1), lastSetlist: list[list.length - 1].date };
    });
    await showAllTries(page, 'record-book');
    await page.locator('#record-book .try', { hasText: 'The rarest night' }).click();
    await sleep(300);
    const n = (k) => k.toLocaleString('en-US');
    const rb = await page.evaluate(() => ({ said: document.querySelector('#record-book .try-answer').textContent, board: window.__hub.view('record-book').board.id,
      row: [...document.querySelector('#record-book .rec-row').children].map((c) => c.textContent) }));
    assert(rb.board === 'rarity' && rb.row[1] === want.top && rb.row[3] === `${want.avg} avg gap`, JSON.stringify(rb));
    assert(rb.said.startsWith(`${want.top} at `) && rb.said.includes(`${want.avg} setlists unplayed on average`) && rb.said.includes(`of the ${n(want.n)} nights`), rb.said);
    await go(page, 'every-show');
    await sleep(300);
    await page.locator('#every-show .try', { hasText: 'How rare was the newest night' }).click();
    await sleep(300);
    const es = await page.evaluate(() => { const v = window.__hub.view('every-show');
      return { said: document.querySelector('#every-show .try-answer').textContent, rated: v.rated, pressed: v.ratedBtn.getAttribute('aria-pressed'),
        lit: [...v.lit].map((i) => v.ctx.data.shows[i].date), legend: [...document.querySelectorAll('#every-show .legend span')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | '),
        label: v.cv.getAttribute('aria-label') }; });
    assert(!es.rated && es.pressed === 'false' && /rare/.test(es.label) && es.legend.includes('50 or more') && !es.legend.includes('no votes'), JSON.stringify(es));
    assert(es.lit.length === 1 && es.lit[0] === want.newest && es.said.startsWith(`The newest scored night, ${want.newest} at `) && es.said.includes(`${want.newestAvg} setlists`), JSON.stringify(es));
    await page.locator('#every-show .switch button', { hasText: 'colour by fan rating' }).click();
    const off = await page.evaluate(() => { const v = window.__hub.view('every-show');
      return { rated: v.rated, legend: [...document.querySelectorAll('#every-show .legend span')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | ') }; });
    assert(off.rated && off.legend.includes('no votes') && !off.legend.includes('50 or more'), JSON.stringify(off));
    return `${rb.said} | ${es.said}${want.newest === want.lastSetlist ? '' : ` (newest setlist ${want.lastSetlist} is too thin to score)`}`;
  });
  await r.check('P7-all-timers', 'All-timers: Longest takes ranks only marked takes, Deepest rooms and the hottest weekday stop at the charted frontier, and Every show dims the rest', async () => {
    await go(page, 'record-book');
    await sleep(300);
    // Recounted off the decoded tracks, not through derived.allTimers().
    const want = await page.evaluate(() => {
      const D = window.__hub.view('record-book').ctx.data, list = D.shows.filter((s) => s.tracks.length);
      const marked = (s) => s.tracks.filter((t) => t.allTimer && D.songs[t.song].title !== 'Drumz').length;
      let at = -1;
      list.forEach((s, pos) => { if (marked(s)) at = pos; });
      const counted = list.slice(0, at + 1).filter((s) => s.countable), rooms = new Map(), days = Array.from({ length: 7 }, () => [0, 0]);
      for (const s of counted) {
        const r = rooms.get(s.venue) || [0, 0];
        rooms.set(s.venue, [r[0] + 1, r[1] + (marked(s) ? 1 : 0)]);
        const d = days[new Date(s.date + 'T00:00:00Z').getUTCDay()];
        d[0]++; d[1] += marked(s);
      }
      const deep = [...rooms].filter(([, r]) => r[0] >= 3).sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0] || b[1][0] - a[1][0])[0];
      const mean = days.reduce((a, d) => a + d[1], 0) / counted.length;
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const hot = days.map((d, k) => ({ k, idx: d[0] >= 30 ? d[1] / d[0] / mean : -1 })).reduce((a, b) => (b.idx > a.idx ? b : a));
      const takes = D.shows.flatMap((s) => s.tracks.filter((t) => t.allTimer && t.secs && D.songs[t.song].title !== 'Drumz').map((t) => t.secs)).sort((a, b) => b - a);
      return { frontier: list[at].date, newest: list[list.length - 1].date, room: deep[0].name, share: `${Math.round((100 * deep[1][1]) / deep[1][0])}%`,
        day: names[hot.k], idx: hot.idx.toFixed(2), mean: mean.toFixed(2), takes: takes.length, longest: takes[0],
        nights: D.shows.filter((s) => marked(s)).length, total: D.shows.reduce((a, s) => a + marked(s), 0),
        rows: D.shows.flatMap((s) => s.tracks.filter((t) => t.allTimer && t.secs && D.songs[t.song].title !== 'Drumz').map((t) => `${s.date} ${window.HUB.mmss(t.secs)}${t.relisten ? ' relisten' : ''}`)) };
    });
    const { rows: markedRows, ...totals } = want, known = new Set(markedRows);
    assert(want.total === TOTAL.allTimers && want.frontier <= want.newest, JSON.stringify(totals));
    await page.selectOption('#record-book .pick', 'takes');
    await sleep(200);
    await page.locator('#record-book .rec-opts button', { hasText: 'All-timers' }).click();
    await sleep(250);
    const tk = await page.evaluate(() => { const v = window.__hub.view('record-book');
      return { n: v.ctx.derived.records.longestTakes(2).length, top: v.ctx.derived.records.longestTakes(2)[0].secs,
        rows: [...document.querySelectorAll('#record-book .rec-row')].map((x) => ({ sub: x.querySelector('.rs').textContent, value: x.children[3].textContent })),
        pressed: document.querySelector('#record-book .rec-opts [aria-pressed="true"]').textContent, note: document.querySelector('#record-book .rec-note').textContent }; });
    assert(tk.n === want.takes && tk.top === want.longest && tk.pressed === 'All-timers' && tk.rows.length > 0, JSON.stringify(tk));
    // A row says all-timer, then relisten.net where that is whose length it is, and both have to be so of a take that night.
    const wrong = (rows) => rows.filter(({ sub, value }) => {
      const m = /^(\d{4}-\d\d-\d\d) · .+ · all-timer( · length from relisten\.net)?$/.exec(sub);
      return !m || !known.has(`${m[1]} ${value}${m[2] ? ' relisten' : ''}`);
    });
    assert(!wrong(tk.rows).length, 'mislabelled: ' + JSON.stringify(wrong(tk.rows)));
    // Broken on purpose, every row has to be caught: its all-timer mark gone, or its length credited to the wrong source.
    const FROM = ' · length from relisten.net', recredit = (sub) => (sub.endsWith(FROM) ? sub.slice(0, -FROM.length) : sub + FROM);
    for (const [fault, sub] of [['no all-timer mark', (x) => x.replace(' · all-timer', '')], ['the wrong source', recredit]]) {
      const broken = tk.rows.map((x) => ({ ...x, sub: sub(x.sub) }));
      assert(wrong(broken).length === broken.length, `rows with ${fault} went unseen`);
    }
    assert(tk.note.includes(`${commas(TOTAL.allTimers)} all-timers`), tk.note);
    await page.locator('#record-book .try', { hasText: 'The deepest room' }).click();
    await sleep(300);
    const rb = await page.evaluate(() => ({ said: document.querySelector('#record-book .try-answer').textContent, board: window.__hub.view('record-book').board.id,
      row: [...document.querySelector('#record-book .rec-row').children].map((c) => c.textContent), note: document.querySelector('#record-book .rec-note').textContent }));
    assert(rb.board === 'rooms' && rb.row[1] === want.room && rb.row[3] === want.share && rb.said.startsWith(want.room) && rb.said.includes(want.frontier), JSON.stringify(rb));
    assert(rb.note.includes(want.frontier), rb.note);
    await go(page, 'every-show');
    await sleep(300);
    await showAllTries(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'The hottest weekday' }).click();
    await sleep(300);
    const es = await page.evaluate(() => { const v = window.__hub.view('every-show'), D = v.ctx.data;
      return { said: document.querySelector('#every-show .try-answer').textContent, jams: v.jams, pressed: v.jamBtn.getAttribute('aria-pressed'),
        lit: [...v.lit].map((i) => D.shows[i]), panel: document.querySelector('#every-show .es-at')?.textContent || '' }; });
    assert(es.jams && es.pressed === 'true' && es.said.startsWith(`${want.day}s: `) && es.said.includes(`${want.idx}× the week's ${want.mean}`) && es.said.includes(want.frontier), JSON.stringify({ ...es, lit: es.lit.length }));
    assert(es.lit.every((s) => s.date <= want.frontier && s.countable && s.tracks.length && want.day.startsWith(new Date(s.date + 'T00:00:00Z').toUTCString().slice(0, 3))), 'a lit night is past the frontier, uncounted or on another weekday');
    assert(/^\d+ all-timers?: /.test(es.panel), 'the panel does not name the picked night\'s all-timers: ' + es.panel);
    await page.locator('#every-show .switch button', { hasText: 'all-timer nights' }).click();
    const off = await page.evaluate(() => window.__hub.view('every-show').jams);
    assert(!off, 'the all-timer switch did not turn off');
    await showAllTries(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'The hottest weekday' }).click();
    await sleep(200);
    await page.locator('#every-show .try', { hasText: 'Highest-rated night' }).click();
    await sleep(200);
    const after = await page.evaluate(() => { const v = window.__hub.view('every-show'); return { jams: v.jams, pressed: v.jamBtn.getAttribute('aria-pressed') }; });
    assert(!after.jams && after.pressed === 'false', 'the all-timer switch stayed on under the next Try: ' + JSON.stringify(after));
    return `${tk.n} timed all-timer takes | ${rb.said} | ${es.said}`;
  });
  await r.check('A12', 'Keyboard: Tab reaches controls with a visible focus ring; arrows step through one show, where Hear the tape is the only play button', async () => {
    const noRing = [];
    for (const [id, tabs] of [['home', 16], ['every-show', 22], ['one-show', 22]]) {
      await go(page, id);
      await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
      await page.locator('body').focus();
      for (let i = 0; i < tabs; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return { tag: el.tagName + '.' + (el.getAttribute('class') || ''), ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 };
        });
        if (f && !f.ring) noRing.push(id + ' ' + f.tag);
      }
    }
    assert(!noRing.length, 'no focus ring on ' + [...new Set(noRing)].join(', '));
    await go(page, 'home');
    const tile = page.locator('.tile').first(), opens = await tile.getAttribute('data-id');
    await tile.focus();
    await page.keyboard.press('Enter');
    await sleep(300);
    assert((await hub(page, () => window.__hub.active())) === opens, 'Enter on a tile did not open its view');
    await go(page, 'one-show');
    await sleep(500);
    const plays = await page.evaluate(() => [...document.querySelectorAll('#one-show button')].map((b) => b.textContent.trim()).filter((t) => /play|speed|hear/i.test(t)));
    assert(JSON.stringify([...new Set(plays)]) === JSON.stringify(['Hear the tape']), 'Hear the tape is not the one way to play the show: ' + plays.join(', '));
    await page.locator('.inv-stage').focus();
    await page.keyboard.press('ArrowRight');
    await sleep(200);
    const c0 = await hub(page, () => window.__hub.state().cursor);
    await page.keyboard.press('ArrowRight');
    await sleep(200);
    const c1 = await hub(page, () => window.__hub.state().cursor);
    assert(c1 === c0 + 1, `arrow stepped ${c0} -> ${c1}`);
  });
  await r.check('A9', 'One view at a time: after visiting every view only the last is mounted, and home runs no loop', async () => {
    for (const id of VIEWS) { await go(page, id); await sleep(150); }
    await sleep(300);
    const [m, l, n] = await page.evaluate(() => [window.__hub.mounted(), window.__hub.loops(), document.querySelectorAll('section.mod').length]);
    assert(m.length === 1 && m[0] === VIEWS[VIEWS.length - 1] && l <= 1 && n === 1, `mounted ${m.join(',')} loops ${l} sections ${n}`);
    await go(page, 'home');
    await sleep(2500);
    const [m2, l2] = await page.evaluate(() => [window.__hub.mounted(), window.__hub.loops()]);
    assert(m2.length === 0 && l2 === 0, `on the home screen: mounted ${m2.join(',')} loops ${l2}`);
    return `mounted ${m.length}, loops ${l}; home ${m2.length}, ${l2}`;
  });
  await r.check('S1', 'Search: a show query opens that night', async () => {
    await go(page, 'home');
    await page.locator('#search-input').fill('wetlands 2001');
    await sleep(150);
    const want = await page.evaluate(() => window.__hub.ctx().data.shows
      .filter((s) => s.tracks.length && s.venue.name === 'Wetlands Preserve' && s.date.startsWith('2001')).map((s) => s.date).sort()[0]);
    await page.keyboard.press('Enter');
    await sleep(500);
    const at = await page.evaluate(() => ({ active: window.__hub.active(), date: window.__hub.view('one-show')?.show.date }));
    assert(at.active === 'one-show' && at.date === want, JSON.stringify(at) + ' wanted ' + want);
    return at.date;
  });
  await r.check('S2', 'Search: a song query sets the song and opens Timelines with its row highlighted', async () => {
    await go(page, 'home');
    await page.locator('#search-input').fill('Stone');
    await sleep(150);
    const songIdx = await page.evaluate(() => window.__hub.ctx().data.songs.findIndex((s) => s.title === 'Stone'));
    await page.locator('.search-option', { hasText: 'Stone ·' }).first().click();
    await sleep(400);
    const at = await page.evaluate(() => ({ active: window.__hub.active(), song: window.__hub.state().song,
      row: window.__hub.view('timelines').rows.some((r) => r.song === window.__hub.state().song) }));
    assert(at.active === 'timelines' && at.song === songIdx && at.row, JSON.stringify(at) + ' wanted song ' + songIdx);
  });
  await r.check('S4', 'Search: a rarely played song gets its own row in Timelines, and a stale Try answer clears', async () => {
    await go(page, 'timelines');
    await sleep(200);
    await page.locator('#timelines .try').first().click();
    await sleep(250);
    const rare = await page.evaluate(() => {
      const shown = new Set(window.__hub.view('timelines').rows.map((r) => r.song));
      const s = window.__hub.ctx().data.songs.filter((x) => x.timesPlayed >= 2 && x.timesPlayed < 20 && !shown.has(x.i) && /^[A-Za-z ]{6,}$/.test(x.title))[0];
      return { i: s.i, title: s.title };
    });
    await page.locator('#search-input').fill(rare.title);
    await sleep(150);
    await page.locator('.search-option', { hasText: rare.title + ' ·' }).first().click();
    await sleep(600);
    const at = await page.evaluate(() => ({ song: window.__hub.state().song, rows: window.__hub.view('timelines').rows.map((r) => r.song),
      said: document.querySelector('#timelines .try-answer').textContent, pressed: document.querySelectorAll('#timelines .try[aria-pressed="true"]').length }));
    assert(at.song === rare.i && at.rows.includes(rare.i), `${rare.title} (${rare.i}) has no row: ${JSON.stringify(at.song)}`);
    assert(at.said === '' && at.pressed === 0, 'stale Try answer: ' + JSON.stringify(at.said));
    return rare.title;
  });
  await r.check('S5', 'Timelines: a pinned rare song never answers a Try about the songs on show', async () => {
    await go(page, 'timelines');
    await sleep(200);
    const rare = await page.evaluate(() => {
      const all = window.__hub.view('timelines').all, big = all.filter((r) => r.total >= 50);
      const most = Math.max(...big.map((r) => r.dark));
      const r = all.find((x) => x.total < 50 && x.dark > most);
      return r && { song: r.song, title: r.title };
    });
    assert(rare, 'no rare song is gone longer than every 50+ song');
    await page.locator('#search-input').fill(rare.title);
    await sleep(150);
    await page.locator('.search-option', { hasText: rare.title + ' ·' }).first().click();
    await sleep(600);
    await page.locator('#timelines .try', { hasText: 'gone longest' }).click();
    await sleep(600);
    const at = await page.evaluate(() => {
      const v = window.__hub.view('timelines'), song = window.__hub.state().song;
      return { song, total: v.all.find((r) => r.song === song).total, said: document.querySelector('#timelines .try-answer').textContent };
    });
    assert(at.song !== rare.song && at.total >= 50 && !at.said.startsWith(rare.title), JSON.stringify(at));
    return at.said;
  });
  await r.check('S3', 'Search: a venue query lights every one of its shows in Every show', async () => {
    await go(page, 'home');
    await page.locator('#search-input').fill('Wetlands');
    await sleep(150);
    const want = await page.evaluate(() => window.__hub.ctx().derived.setlists().filter((s) => s.venue.name === 'Wetlands Preserve').length);
    await page.locator('.search-option', { hasText: /^Wetlands Preserve, New York · \d+ shows$/ }).first().click();
    await sleep(600);
    const at = await page.evaluate(() => {
      const v = window.__hub.view('every-show');
      return { active: window.__hub.active(), lit: v.lit ? v.lit.size : 0, allWetlands: v.lit && [...v.lit].every((i) => v.ctx.data.shows[i].venue.name === 'Wetlands Preserve') };
    });
    assert(at.active === 'every-show' && at.lit === want && at.allWetlands, JSON.stringify(at) + ' wanted ' + want);
    return at.lit + ' shows lit';
  });
  await r.check('S6', 'Search: an exact song title outranks a venue that only partially matches', async () => {
    await go(page, 'home');
    await page.locator('#search-input').fill('Stone');
    await sleep(150);
    const labels = await page.locator('.search-option').allTextContents();
    const songAt = labels.findIndex((t) => t.startsWith('Stone ·'));
    const showAt = labels.findIndex((t) => /^\d{4}-\d{2}-\d{2}\b.*Blarney Stone/.test(t));
    assert(songAt !== -1 && showAt !== -1 && songAt < showAt, 'order: ' + JSON.stringify(labels));
  });
  await r.check('S7', 'Search: a query that matches nothing announces it, in the open listbox', async () => {
    await go(page, 'home');
    await page.locator('#search-input').fill('zzzqqq');
    await sleep(150);
    const at = await page.evaluate(() => ({
      empty: document.querySelector('.search-empty')?.textContent,
      hidden: document.querySelector('.search-listbox').hidden,
      said: document.querySelector('.search .sr-only').textContent,
    }));
    assert(!at.hidden && /No shows, songs or places match/.test(at.empty) && at.said === at.empty, JSON.stringify(at));
  });
  await r.check('S9', 'Search: Drumz is not offered as a song, and the seven nights that list it still name it', async () => {
    await go(page, 'home');
    await page.locator('#search-input').fill('drumz');
    await sleep(150);
    const offered = await page.locator('.search-option').allTextContents();
    assert(!offered.some((t) => t.startsWith('Drumz')), 'offered: ' + offered.join(' | '));
    await page.locator('#search-input').fill('');
    const nights = ['1998-01-28', '1998-06-04', '1999-01-19', '1999-01-28', '2000-08-25', '2014-02-21', '2014-02-22'];
    for (const night of nights) {
      await page.evaluate((d) => { const { shows } = window.__hub.ctx().data; window.HUB.hub.openShow(shows.find((s) => s.date === d && s.tracks.length).i); }, night);
      await sleep(400);
      assert(/\bDrumz\b/.test(await page.locator('#one-show').innerText()), night + ' no longer lists Drumz');
    }
  });
  await r.check('S8', 'Search: "/" focuses the search box, but not while already typing in a field', async () => {
    await go(page, 'home');
    await page.locator('body').click();
    await page.keyboard.press('/');
    await sleep(100);
    const focused = await page.evaluate(() => document.activeElement.id);
    assert(focused === 'search-input', 'focus landed on ' + focused);
    await page.locator('#search-input').fill('');
    await page.keyboard.type('a/b');
    const val = await page.locator('#search-input').inputValue();
    assert(val === 'a/b', '"/" was intercepted while typing in the search box itself: ' + val);
  });
  await r.check('A8', 'Console: zero errors and warnings through every view and every Try button', async () => {
    const msgs = [...log.errors, ...log.warnings];
    assert(!msgs.length, msgs.slice(0, 3).join(' | '));
  });
  // A7 allows one external script (d3), Google Fonts and data.json, and on Play exactly
  // api.relisten.net and archive.org. Before Play those two must not be touched at all:
  // A7-play below checks that pressing Hear the tape reaches them and nothing else. This
  // harness sets no GOATCOUNTER_CODE, so visits.js makes no outside calls here either; see
  // A7-visits for that path with a code set.
  await r.check('A7', 'One external script, Google Fonts and data.json; nothing from the tape before Play', async () => {
    const scripts = log.requests.filter((q) => q.type === 'script');
    assert(scripts.length === 1 && scripts[0].url === D3, 'scripts: ' + scripts.map((s) => s.url).join(', '));
    const other = outside(log, base);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    const early = tapeAsked(log);
    assert(!early.length, 'the tape loaded before Play: ' + early.map((q) => q.url).join(', '));
    // The page's own server: the page, its data, the Sixer Card's game state (server/game/route.js) and Name
    // That Jam's boards and its step counts (server/game/jam-route.js).
    const local = log.requests.filter((q) => q.url.startsWith(base)).map((q) => q.url.slice(base.length));
    assert(local.every((u) => u === '/' || u === '/data.json' || /^\/api\/game\/sixer(\?run=sixer-2026)?$/.test(u) || /^\/api\/game\/jam(\?day=\d+|\/step|\/week|\/all)$/.test(u)), 'local: ' + local.join(', '));
  });
  await r.check('A13', 'Frame time under 20 ms on a 4x CPU throttle (busiest loop: Song connections)', async () => {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await go(page, 'connections');
    await page.mouse.move(640, 500);
    await sleep(3000);
    const avg = await hub(page, () => window.__hub.frameAvg());
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    assert(avg < 20, `average ${avg.toFixed(1)} ms`);
    return `${avg.toFixed(1)} ms`;
  });
  await r.check('A13-home', 'Frame time under 20 ms on a 4x CPU throttle while the disc follows the pointer along the strip', async () => {
    await go(page, 'home');
    await sleep(300);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const box = await page.locator('#home-strip canvas').boundingBox();
    const t0 = Date.now();
    let n = 0;
    while (Date.now() - t0 < 3000) {
      const p = (n++ % 90) / 89, x = n % 180 < 90 ? p : 1 - p;
      await page.mouse.move(box.x + 8 + x * (box.width - 16), box.y + box.height / 2);
    }
    const [avg, quality] = await page.evaluate(() => [window.__hub.frameAvg(), window.__hub.quality()]);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    assert(quality > 0, 'the clock stopped drawing frames: quality ' + quality);
    assert(avg < 20, `average ${avg.toFixed(1)} ms over ${n} moves`);
    return `${avg.toFixed(1)} ms over ${n} moves`;
  });
  await ctx.close();
}

// ---------- A7-errors: with a Sentry key configured, a thrown view reports exactly once ----------
// A fresh server, built with wrapPage's sentryKey option (hub/skeleton.mjs), so the page carries
// the loader script this once; every other check above uses the default serve(), which injects no
// key, so A7 above is unaffected. The loader script itself is stubbed to a tiny stand-in SDK that
// calls the page's real onLoad config, so the check exercises the actual wiring (the inline
// Sentry.init in skeleton.mjs, and HUB.reportError in core/hub.js) without reaching Sentry.
{
  const FAKE_KEY = 'fakekey123';
  const SENTRY_SCRIPT = `https://js.sentry-cdn.com/${FAKE_KEY}.min.js`;
  const SENTRY_SCRIPT_RE = /^https:\/\/js\.sentry-cdn\.com\/fakekey123\.min\.js$/;
  const SENTRY_REPORT = /^https:\/\/o0\.ingest\.us\.sentry\.io\//;
  const FAKE_SDK = `window.Sentry={init:function(o){this._opts=o||{};},captureException:function(err){
    var e={message:String(err&&err.message||err)};
    if(this._opts&&this._opts.beforeSend)e=this._opts.beforeSend(e)||e;
    if(!e)return;
    fetch('https://o0.ingest.us.sentry.io/api/1/envelope/',{method:'POST',body:JSON.stringify(e)}).catch(function(){});
  }};if(typeof window.sentryOnLoad==='function')window.sentryOnLoad();`;

  const { server: sServer, base: sBase } = await serve({ sentryKey: FAKE_KEY, release: 'test-sha' });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const log = { requests: [] };
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await page.route(SENTRY_SCRIPT, (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_SDK }));
  await page.route(SENTRY_REPORT, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.goto(sBase + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  r.setPage(page);

  await r.check('A7-errors', 'A Sentry key adds exactly one more script, and a view that throws sends exactly one report, none before it; the notes then name Sentry', async () => {
    const scripts = log.requests.filter((q) => q.type === 'script').map((q) => q.url);
    assert(scripts.length === 2 && scripts.includes(D3) && scripts.includes(SENTRY_SCRIPT), 'scripts: ' + scripts.join(', '));
    const before = log.requests.filter((q) => SENTRY_REPORT.test(q.url));
    assert(!before.length, 'a report was sent before any error: ' + before.map((q) => q.url).join(', '));
    const opts = await page.evaluate(() => {
      const o = window.Sentry._opts;
      return { pii: o.sendDefaultPii, traces: o.tracesSampleRate, replays: o.replaysSessionSampleRate, onError: o.replaysOnErrorSampleRate };
    });
    assert(opts.pii === false && opts.traces === 0 && opts.replays === 0 && opts.onError === 0, 'init: ' + JSON.stringify(opts));

    // Make one registered view throw on open, the same way a real bug in a poster would.
    await page.evaluate(() => {
      const orig = HUB.registry.get.bind(HUB.registry);
      HUB.registry.get = (id) => {
        if (id !== 'timelines') return orig(id);
        const real = orig(id);
        return real && { ...real, poster: () => { throw new Error('A7-errors synthetic failure'); } };
      };
    });
    await page.evaluate(() => window.__hub.open('timelines'));
    await page.waitForSelector('[role="alert"]', { timeout: 10000 });
    await sleep(200);

    const other = outside(log, sBase, [SENTRY_SCRIPT_RE, SENTRY_REPORT]);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    const reports = log.requests.filter((q) => SENTRY_REPORT.test(q.url));
    assert(reports.length === 1, 'reports: ' + reports.length);

    await page.evaluate(() => { location.hash = 'about'; });
    await page.waitForFunction(() => window.__hub.page() === 'about', null, { timeout: 10000 });
    const notes = await page.evaluate(() => [...document.querySelectorAll('#about .about-group')]
      .filter((g) => g.querySelector('h2').textContent === 'Visits and errors')
      .map((g) => g.querySelector('li').textContent));
    assert(notes.length === 1 && /Sentry/.test(notes[0]), 'the notes do not mention error reporting with a key set: ' + JSON.stringify(notes));
  });

  await ctx.close();
  sServer.close();
}

// ---------- A10: deep links ----------
{
  const { page, ctx } = await open('/#one-show-1999-05-11');
  await r.check('A10', 'A deep link opens its view on its night, and stepping nights rewrites the address without adding history', async () => {
    await sleep(800);
    const st = await page.evaluate(() => ({ active: window.__hub.active(), date: window.__hub.view('one-show').show.date,
      home: document.getElementById('top').hidden, len: history.length }));
    assert(st.active === 'one-show' && st.date === '1999-05-11' && st.home, JSON.stringify(st));
    await page.locator('#one-show [aria-label="Next show"]').click();
    await sleep(900);
    const hash = await page.evaluate(() => location.hash);
    assert(/^#one-show-\d{4}-\d{2}-\d{2}(-2)?$/.test(hash) && hash !== '#one-show-1999-05-11', 'hash ' + hash);
    const len = await page.evaluate(() => history.length);
    assert(len === st.len, `history grew ${st.len} -> ${len}`);
    return hash;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#one-show-1999-05-11');
  await r.check('A10-like', 'Inside one show: Shows like this one opens the closest counted night and says what it shares', async () => {
    await sleep(800);
    const want = await page.evaluate(() => {
      const v = window.__hub.view('one-show'), [n] = v.ctx.derived.closest(v.show, 1);
      return { date: n.show.date, countable: n.show.countable, songs: n.songs, segues: n.segues };
    });
    assert(want.countable && want.songs > 0, 'closest night: ' + JSON.stringify(want));
    await page.locator('#one-show .try', { hasText: 'Shows like this one, by songs and segues' }).click();
    await sleep(600);
    const got = await page.evaluate(() => ({ date: window.__hub.view('one-show').show.date,
      said: document.querySelector('#one-show .try-answer').textContent }));
    assert(got.date === want.date, `opened ${got.date}, wanted ${want.date}`);
    const line = new RegExp(`^Closest counted night to 1999-05-11 by songs and segue pairs: ${want.date} .+, sharing ${want.songs} songs? and ${want.segues} segues?\\.$`);
    assert(line.test(got.said), got.said);
    return got.said;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#one-show-1999-05-11');
  await r.check('A10-typical', 'Inside one show: The typical night that year names each set\'s regular opener and closer and opens the closest night', async () => {
    await sleep(800);
    // Counted straight off the raw tracks, not through set-stats, so the Try's own sums are checked.
    const want = await page.evaluate(() => {
      const D = window.__hub.view('one-show').ctx.data;
      const nights = D.shows.filter((s) => s.countable && s.tracks.length && s.year === 1999), first = new Map(), last = new Map();
      const add = (m, t) => m.set(t.song, (m.get(t.song) || 0) + 1);
      for (const s of nights) {
        const one = s.tracks.filter((x) => x.set === 0), two = s.tracks.filter((x) => x.set === 1);
        add(first, one[0]);
        if (two.length) add(last, two[two.length - 1]);
      }
      const top = (m) => D.songs[[...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0]].title;
      return { nights: nights.length, opener: top(first), closer: top(last) };
    });
    await page.locator('#one-show .try', { hasText: 'The typical night that year' }).click();
    await sleep(600);
    const got = await page.evaluate(() => ({ date: window.__hub.view('one-show').show.date, said: document.querySelector('#one-show .try-answer').textContent }));
    assert(got.said.startsWith(`Typical 1999 night (${want.nights} setlists): ${want.opener} opens Set I `), got.said);
    assert(got.said.includes(`; `) && new RegExp(`${want.closer} closes (it|Set II)`).test(got.said.split('; ')[1]), `Set II closer ${want.closer}: ${got.said}`);
    const close = got.said.match(/ Closest: (\d{4}-\d\d-\d\d)\.$/);
    assert(close && close[1] === got.date && close[1].startsWith('1999'), `opened ${got.date}: ${got.said}`);
    return got.said;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#connections');
  await r.check('T3-sits', 'Song connections: Where this song sits in a show counts openers and closers by set and its encores, and says nothing for a thin song', async () => {
    const want = await page.evaluate(() => {
      const D = window.__hub.view('connections').ctx.data, pool = D.shows.filter((s) => s.countable && s.tracks.length);
      const count = (song) => {
        const c = { nights: 0, open1: 0, close2: 0, encore: 0 };
        for (const s of pool) {
          if (!s.tracks.some((t) => t.song === song)) continue;
          c.nights++;
          const one = s.tracks.filter((t) => t.set === 0), two = s.tracks.filter((t) => t.set === 1);
          if (one[0] && one[0].song === song) c.open1++;
          if (two.length && two[two.length - 1].song === song) c.close2++;
          c.encore += [4, 5].filter((set) => s.tracks.some((t) => t.set === set && t.song === song)).length;
        }
        return c;
      };
      const basis = D.songs.findIndex((x) => x.title === 'Basis for a Day');
      const plays = new Map();
      for (const s of pool) for (const song of new Set(s.tracks.map((t) => t.song))) plays.set(song, (plays.get(song) || 0) + 1);
      const [rare, n] = [...plays].find(([, k]) => k > 1 && k < 10);
      return { basis, title: D.songs[basis].title, c: count(basis), rare, rareTitle: D.songs[rare].title, rareN: n };
    });
    const press = async (song) => {
      await page.evaluate((s) => window.__hub.view('connections').ctx.store.set({ song: s }, 'test'), song);
      await page.locator('#connections .try', { hasText: 'Where this song sits in a show' }).click();
      await sleep(300);
      return page.evaluate(() => ({ song: window.__hub.view('connections').ctx.store.get().song, said: document.querySelector('#connections .try-answer').textContent }));
    };
    const got = await press(want.basis);
    const { c } = want, n = (k) => k.toLocaleString('en-US');
    assert(got.song === want.basis, 'song changed to ' + got.song);
    assert(got.said.startsWith(`${want.title}, on ${n(c.nights)} counted setlists: `), got.said);
    assert(c.open1 ? got.said.includes(`opens Set I ${n(c.open1)} time`) : true, `Set I opens ${c.open1}: ${got.said}`);
    assert(c.close2 && new RegExp(`closes [^;]*Set II ${n(c.close2)}\\b`).test(got.said), `Set II closes ${c.close2}: ${got.said}`);
    assert(c.encore && got.said.endsWith(`; comes in an encore ${n(c.encore)} times.`), `encores ${c.encore}: ${got.said}`);
    const thin = await press(want.rare);
    assert(thin.said === `${want.rareTitle} is on only ${want.rareN} counted setlists, too few to say where it sits in a show.`, thin.said);
    return got.said + ' | ' + thin.said;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#every-show');
  await r.check('T2-day', 'Every show: On this day lights every show on today\'s month and day, and says so plainly when there are none', async () => {
    const days = await page.evaluate(() => {
      const shows = window.__hub.view('every-show').ctx.derived.countable(), count = new Map();
      for (const s of shows) count.set(s.date.slice(5), (count.get(s.date.slice(5)) || 0) + 1);
      const all = [];
      for (let d = new Date(Date.UTC(2024, 0, 1)); d.getUTCFullYear() === 2024; d.setUTCDate(d.getUTCDate() + 1)) all.push(d.toISOString().slice(5, 10));
      return { none: all.find((k) => !count.has(k)), one: all.find((k) => count.get(k) === 1), nye: count.get('12-31') };
    });
    assert(days.none && days.one, 'no test dates: ' + JSON.stringify(days));
    const press = async (mmdd) => {
      await page.clock.setFixedTime(`2026-${mmdd}T12:00:00Z`);
      await go(page, 'home');
      await go(page, 'every-show');
      await page.locator('#every-show .try', { hasText: 'On this day' }).click();
      await sleep(300);
      return page.evaluate(() => {
        const v = window.__hub.view('every-show');
        return { said: document.querySelector('#every-show .try-answer').textContent,
          lit: v.lit && [...v.lit].map((i) => v.ctx.data.shows[i].date.slice(5)), panel: document.querySelector('#every-show .es-panel .es-date')?.textContent };
      });
    };
    const nye = await press('12-31');
    assert(nye.lit.length === days.nye && nye.lit.every((d) => d === '12-31'), `${nye.lit.length} lit: ${[...new Set(nye.lit)].join(',')}`);
    assert(new RegExp(`^${days.nye} shows on December 31, from \\d{4} to \\d{4}\\. Fans rate \\d{4} at .+ highest\\.$`).test(nye.said), nye.said);
    assert(nye.panel && nye.panel.endsWith('-12-31'), 'panel ' + nye.panel);
    const one = await press(days.one);
    assert(one.lit.length === 1 && one.lit[0] === days.one, 'lit ' + JSON.stringify(one.lit));
    assert(/^One show on [A-Z][a-z]+ \d{1,2}: \d{4} at .+\.( No setlist for it in the archive\.)?$/.test(one.said), one.said);
    const none = await press(days.none);
    const [m, d] = days.none.split('-').map(Number);
    const name = new Date(Date.UTC(2024, m - 1, d)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
    assert(none.said === `No show on record was played on ${name} ${d}, in any year.`, none.said);
    assert(none.lit === null, 'a day with no shows still dims the dots: ' + JSON.stringify(none.lit));
    return [nye.said, one.said, none.said].join(' | ');
  });
  await ctx.close();
}
{
  // Links shared before the views had plain names must still land.
  const { page, ctx } = await open('/#inverted-1999-05-11');
  await r.check('A10-old', 'An address from before the rename still opens the right view and night', async () => {
    await sleep(600);
    const st = await page.evaluate(() => ({ active: window.__hub.active(), date: window.__hub.view('one-show')?.show.date }));
    assert(st.active === 'one-show' && st.date === '1999-05-11', JSON.stringify(st));
    for (const [old, now] of [['web', 'connections'], ['lifespans', 'timelines'], ['road', 'follow-the-tour'], ['tour-map', 'follow-the-tour'], ['silence', 'timelines'],
      ['gaps', 'timelines'], ['bust-outs', 'timelines'], ['rotation', 'top-songs'],
      ['yours', 'biscuits-cracked'], ['your-shows', 'biscuits-cracked'], ['climb', 'segues-by-year'], ['call', 'segue-chains'],
      ['guess-trend', 'segues-by-year'], ['guess-song', 'segue-chains'], ['show-fingerprints', 'every-show']]) {
      await page.evaluate((h) => { location.hash = h; }, old);
      await sleep(250);
      assert((await hub(page, () => window.__hub.active())) === now, `#${old} did not open ${now}`);
      // Tour map's addresses land on the part of Follow the Tour that took over its job.
      if (now === 'follow-the-tour') assert((await hub(page, () => window.__hub.view('follow-the-tour').lens)) === 'states', `#${old} did not open the States lens`);
    }
    for (const dead of ['no-such-view', 'notebook', 'reviews']) {
      await page.evaluate((h) => { location.hash = h; }, dead);
      await sleep(250);
      assert((await hub(page, () => window.__hub.page())) === 'home', `#${dead} did not fall back to the home screen`);
      assert((await page.evaluate(() => location.hash)) === '', `#${dead} stayed in the bar`);
    }
  });
  await ctx.close();
}

// ---------- CN: Release notes ----------
{
  const { page, ctx } = await open('/');
  await r.check('CN1', "Release notes renders the newest changelog entry, above the one before it", async () => {
    await go(page, 'whats-new');
    await sleep(200);
    const whatsNew = await page.evaluate(() => ({
      h1: document.querySelector('#whats-new h1')?.textContent,
      groups: [...document.querySelectorAll('#whats-new .about-group')].map((g) => ({
        date: g.querySelector('h2').textContent,
        items: [...g.querySelectorAll('li')].map((li) => li.textContent),
      })),
    }));
    assert(whatsNew.h1 === 'Release notes', 'heading reads ' + whatsNew.h1);
    assert(whatsNew.groups.length >= 2, 'expected more than one dated section: ' + whatsNew.groups.length);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(whatsNew.groups[0].date), 'first section is not a date: ' + whatsNew.groups[0].date);
    assert(whatsNew.groups[0].date > whatsNew.groups[1].date, 'sections are not newest-first: ' + whatsNew.groups[0].date + ' then ' + whatsNew.groups[1].date);
    assert(whatsNew.groups[0].items.length && whatsNew.groups[0].items.every((x) => x.length > 0), 'the newest section has an empty item');
    const named = await page.evaluate(() => ({ title: document.title, hash: location.hash, here: document.querySelector('.deck-here').textContent,
      links: [...document.querySelectorAll('.deck-whats-new .wn-label, .whats-new-link')].map((n) => n.textContent) }));
    assert(named.title.startsWith('Release notes · ') && named.hash === '#whats-new' && named.here === 'Release notes'
      && named.links.length === 2 && named.links.every((t) => t === 'Release notes'), JSON.stringify(named));
    return whatsNew.groups[0].date;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#whats-new', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await r.check('CN3', 'An old #whats-new link opens Release notes, and on a phone its link keeps an icon and a word, with or without the unread dot', async () => {
    assert(await page.evaluate(() => window.__hub.page() === 'whats-new' && !document.getElementById('whats-new').hidden), 'the old link did not open the page');
    const link = () => page.evaluate(() => {
      const box = (s) => { const n = document.querySelector('.deck-whats-new ' + s), b = n.getBoundingClientRect(); return n.getClientRects().length ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null; };
      const a = document.querySelector('.deck-whats-new').getBoundingClientRect();
      return { icon: box('svg'), word: box('.wn-short'), dot: box('.dot'), name: document.querySelector('.wn-label').textContent, w: a.width, h: a.height, left: a.left, right: a.right };
    });
    const read = await link();
    await page.evaluate(() => localStorage.removeItem('long-segue:seen'));
    await go(page, 'home');
    const unread = await link();
    for (const at of [read, unread]) {
      assert(at.icon && at.word && at.name === 'Release notes' && at.h >= 44, 'the link has no readable name: ' + JSON.stringify(at));
      assert(at.word[0] >= at.left - 1 && at.word[2] <= at.right + 1, 'the word spills out of its link: ' + JSON.stringify(at));
    }
    assert(!read.dot && unread.dot, `the dot: ${JSON.stringify(read.dot)} once read, ${JSON.stringify(unread.dot)} unread`);
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/');
  await r.check('CN2', 'A dot marks Release notes for a fresh visitor, visiting the page clears it for a return visit, and a later note the same day lights it again', async () => {
    const fresh = await page.evaluate(() => document.querySelector('.deck-whats-new .dot').hidden);
    assert(fresh === false, 'the dot is missing for a fresh visitor');
    await go(page, 'whats-new');
    await sleep(200);
    const visited = await page.evaluate(() => document.querySelector('.deck-whats-new .dot').hidden);
    assert(visited === true, 'the dot did not clear after visiting the page');
    const seen = await page.evaluate(() => localStorage.getItem('long-segue:seen'));
    assert(typeof seen === 'string' && seen.length > 0, 'nothing was written to long-segue:seen');
    await page.reload();
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(200);
    const returning = await page.evaluate(() => document.querySelector('.deck-whats-new .dot').hidden);
    assert(returning === true, 'the dot came back for a visitor who already saw the news');
    // The same day, read when it held one note fewer.
    await go(page, 'home');
    await page.evaluate((s) => { const [date, n] = s.split(' '); localStorage.setItem('long-segue:seen', `${date} ${n - 1}`); }, seen);
    await page.reload();
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(200);
    assert(await page.evaluate(() => document.querySelector('.deck-whats-new .dot').hidden === false), 'a second note on the same day did not light the dot');
  });
  await ctx.close();
}
{
  // A deep link the archive can't match says what it dropped, in a live region that is in the page before the message.
  const { page, ctx } = await open('/#one-show-1990-01-01');
  const notice = async () => { await sleep(300); return page.evaluate(() => document.querySelector('.router-notice[aria-live="polite"]').textContent); };
  await r.check('A10-notice', 'A dropped date, year or name is announced, naming the night actually shown', async () => {
    const first = await page.evaluate(() => ({ active: window.__hub.active(), date: window.__hub.view('one-show').show.date }));
    assert(first.active === 'one-show', JSON.stringify(first));
    let text = await notice();
    assert(text === `No show on 1990-01-01 in the archive. Showing ${first.date}.`, text);
    await page.evaluate(() => { location.hash = 'one-show-1999-05-11'; });
    assert((await notice()) === '', 'a matched date left a notice');
    await page.evaluate(() => { location.hash = 'one-show-1990-01-01'; });
    text = await notice();
    assert(text === 'No show on 1990-01-01 in the archive. Showing 1999-05-11.', text);
    await page.evaluate(() => { location.hash = 'one-show-1996-03-23'; });
    text = await notice();
    assert(text === 'The show on 1996-03-23 has no setlist in the archive. Showing 1999-05-11.', text);
    await page.evaluate(() => { location.hash = 'one-show-1999-05-11-2'; });
    text = await notice();
    assert(text === 'There was only one show on 1999-05-11. Showing 1999-05-11.', text);
    await page.evaluate(() => { location.hash = 'one-show-2001'; });
    text = await notice();
    const title = await page.evaluate(() => document.getElementById('one-show-h').textContent);
    assert(text === `${title} doesn't open on one year. Showing 1999-05-11.`, `${text} (title ${title})`);
    await page.locator('#one-show [aria-label="Next show"]').click();
    assert((await notice()) === '', 'the notice outlived stepping to the next night');
    await page.evaluate(() => { location.hash = 'timelines-1990-01-01'; });
    text = await notice();
    assert(text === 'No show on 1990-01-01 in the archive.' && (await hub(page, () => window.__hub.active())) === 'timelines', text);
    await page.evaluate(() => { location.hash = 'follow-the-tour-1980'; });
    text = await notice();
    assert(text === 'No shows from 1980 in the archive.' && (await hub(page, () => window.__hub.active())) === 'follow-the-tour', text);
    await page.evaluate(() => { location.hash = 'no-such-view'; });
    text = await notice();
    assert(text === '"#no-such-view" is not an address here. Showing the home screen.' && (await hub(page, () => window.__hub.page())) === 'home', text);
    await go(page, 'timelines');
    assert((await notice()) === '', 'the notice outlived the next page the reader opened');
    assert((await page.locator('.router-notice').count()) === 1, 'more than one notice region');
  });
  await ctx.close();
}

// ---------- HN: the home screen's drawn night, its doors, and the shelves that lead the tiles ----------
// A page whose clock reads a fixed day, so the night on this day is the same on every run.
async function openOn(day, opts = {}) {
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1280, height: 800 }, reducedMotion: opts.reducedMotion || 'no-preference',
    hasTouch: !!opts.isMobile, isMobile: !!opts.isMobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const log = { errors: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.errors.push(m.text()); });
  await page.clock.setFixedTime(new Date(day + 'T12:00:00'));
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  r.setPage(page);
  return { ctx, page, log };
}
// A calendar date the band never played on, read from the built data.
const NEVER = (() => {
  const raw = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'data.json'), 'utf8'));
  const played = new Set(raw.shows.map((row) => row[0].slice(5)));
  for (let d = new Date(Date.UTC(2027, 0, 1)); d.getUTCFullYear() === 2027; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (!played.has(iso.slice(5))) return iso;
  }
  return null;
})();
for (const [label, viewport, isMobile] of [['1280 by 800', { width: 1280, height: 800 }, false], ['375 by 812', { width: 375, height: 812 }, true]]) {
  const { ctx, page } = await openOn('2026-12-08', { viewport, isMobile });
  await r.check('K1 ' + label, 'The live games lead the tiles, Follow the Tour and Song connections follow under Explore, with no duplicate doors on the night above them', async () => {
    const at = await page.evaluate(() => ({
      doors: document.querySelectorAll('#home-night .key-door').length,
      shelves: [...document.querySelectorAll('.tile-group')].slice(0, 2).map((g) => g.querySelector('h2').textContent),
      explore: [...document.querySelectorAll('[aria-labelledby="group-key"] .tile')].map((t) => t.dataset.id), y: scrollY }));
    assert(at.y === 0, 'the page opened scrolled to ' + at.y);
    assert(at.doors === 0, 'the night still carries key-door tiles: ' + at.doors);
    assert(JSON.stringify(at.shelves) === JSON.stringify(['Live games', 'Explore']), 'first shelves: ' + at.shelves.join(', '));
    assert(JSON.stringify(at.explore) === JSON.stringify(['follow-the-tour', 'connections']), 'Explore holds ' + at.explore.join(', '));
    return at.shelves.join(', ');
  });
  await ctx.close();
}
{
  const { ctx, page, log } = await openOn('2026-12-08');
  const home = () => go(page, 'home');
  const want = await page.evaluate(() => {
    const d = window.__hub.ctx().derived, sets = d.countable().filter((s) => s.date.slice(5) === '12-08' && s.tracks.length);
    const rated = sets.filter((s) => s.votes >= 5), s = rated.length >= 2 ? rated.reduce((a, b) => (b.avg > a.avg ? b : a)) : sets[sets.length - 1];
    return { i: s.i, date: s.date, year: s.year, n: s.tracks.length, days: d.countable().filter((x) => x.date.slice(5) === '12-08').length };
  });
  await r.check('HN1', 'Home opens on a night played on today’s date, drawn, with its facts and its setlist line', async () => {
    await page.waitForFunction(() => !document.querySelector('#home-night .night-stage.waiting'), null, { timeout: 5000 });
    const at = await page.evaluate(() => ({ kicker: document.querySelector('.night-kicker').textContent, date: document.querySelector('.night-date').textContent,
      href: document.querySelector('.night-date').getAttribute('href'), nodes: document.querySelectorAll('#home-night .arc-svg circle.node').length,
      links: document.querySelectorAll('#home-night .night-setlist a').length, facts: document.querySelector('.night-facts').textContent,
      day: document.querySelector('#home-doors .door').textContent }));
    assert(at.kicker === 'On this day · 8 December', 'kicker: ' + at.kicker);
    assert(at.date === want.date && at.href === '#one-show-' + want.date, `night ${at.date} (${at.href}), wanted ${want.date}`);
    assert(at.nodes === want.n && at.links === want.n, `${at.nodes} songs drawn and ${at.links} linked, of ${want.n}`);
    assert(new RegExp(`${want.n} songs · \\d+ segues? · \\d+ reprises?$`).test(at.facts), 'facts: ' + at.facts);
    assert(at.day.includes(`${want.days} nights`), 'on-this-day door: ' + at.day);
    return `${at.date}, ${want.n} songs`;
  });
  await r.check('HN2', 'Each part of the night is a door: a song and the date', async () => {
    const song = await page.evaluate(() => { const a = document.querySelector('#home-night .night-setlist a[data-k="1"]');
      return { k: +a.dataset.k, title: a.textContent }; });
    await page.locator('#home-night .night-setlist a[data-k="1"]').click();
    await sleep(400);
    let at = await page.evaluate(() => ({ active: window.__hub.active(), song: window.__hub.state().song }));
    const songIdx = await page.evaluate(([i, k]) => window.__hub.ctx().data.shows[i].tracks[k].song, [want.i, song.k]);
    assert(at.active === 'connections' && at.song === songIdx, `a song opened ${JSON.stringify(at)}, wanted connections on ${song.title}`);
    await home();
    await page.locator('#home-night .arc-svg text.song[data-k="0"]').click();
    await sleep(400);
    at = await page.evaluate(() => ({ active: window.__hub.active(), song: window.__hub.state().song }));
    const first = await page.evaluate((i) => window.__hub.ctx().data.shows[i].tracks[0].song, want.i);
    assert(at.active === 'connections' && at.song === first, 'a song in the drawing opened ' + JSON.stringify(at));
    await home();
    await page.locator('.night-date').click();
    await sleep(400);
    at = await page.evaluate(() => ({ active: window.__hub.active(), show: window.__hub.state().show, hash: location.hash }));
    assert(at.active === 'one-show' && at.show === want.i && at.hash === '#one-show-' + want.date, 'the date opened ' + JSON.stringify(at));
    await home();
  });
  await r.check('HN3', 'The two doors: tonight’s date lights its nights, and the newest night opens', async () => {
    await page.locator('.door[data-door="on-this-day"]').click();
    await sleep(500);
    let at = await page.evaluate(() => ({ active: window.__hub.active(), lit: window.__hub.view('every-show')?.lit?.size,
      answer: document.querySelector('#every-show .try-answer')?.textContent }));
    assert(at.active === 'every-show' && at.lit === want.days && /on December 8/.test(at.answer), 'on-this-day door: ' + JSON.stringify(at));
    await home();
    const newest = await page.evaluate(() => window.__hub.ctx().derived.setlists().filter((s) => s.countable).at(-1).date);
    await page.locator('.door[data-door="newest"]').click();
    await sleep(400);
    at = await page.evaluate(() => ({ active: window.__hub.active(), date: window.__hub.view('one-show')?.show.date }));
    assert(at.active === 'one-show' && at.date === newest, `newest door opened ${JSON.stringify(at)}, wanted ${newest}`);
    await home();
  });
  await r.check('HN4', 'Deal another night draws a different night and says which', async () => {
    const before = await page.locator('.night-date').textContent();
    await page.locator('.night-deal').click();
    await sleep(300);
    const at = await page.evaluate(() => ({ date: document.querySelector('.night-date').textContent, kicker: document.querySelector('.night-kicker').textContent,
      said: document.querySelector('#home-night [aria-live]').textContent, links: document.querySelectorAll('#home-night .night-setlist a').length }));
    assert(at.date !== before && /^\d{4}-\d{2}-\d{2}$/.test(at.date), `dealt ${at.date} after ${before}`);
    assert(at.said.startsWith(`Dealt ${at.date}, `) && at.kicker === 'Dealt from the archive', JSON.stringify(at));
    assert(at.links >= 8, 'the dealt night has only ' + at.links + ' songs');
    assert(!log.errors.length, log.errors.join(' | '));
    return `${before} -> ${at.date}`;
  });
  await r.check('HN7', 'The night redraws to the window’s new width, on the home and on coming back to it', async () => {
    const width = () => page.evaluate(() => ({ svg: +document.querySelector('#home-night .arc-svg').getAttribute('width'),
      stage: document.querySelector('#home-night .night-stage').clientWidth }));
    const size = page.viewportSize();
    const before = await width();
    await page.setViewportSize({ width: size.width + 200, height: size.height });
    await sleep(500);
    const wide = await width();
    assert(wide.stage > before.stage && wide.svg === wide.stage, `widened: ${JSON.stringify(before)} -> ${JSON.stringify(wide)}`);
    await go(page, 'about');
    await page.setViewportSize(size);
    await sleep(500);
    await home();
    await sleep(100);
    const back = await width();
    assert(back.svg === back.stage && back.svg === before.svg, `back home: ${JSON.stringify(back)}, wanted ${JSON.stringify(before)}`);
    return `${before.svg} -> ${wide.svg} -> ${back.svg}`;
  });
  await ctx.close();
}
{
  const { ctx, page } = await openOn(NEVER);
  await r.check('HN5', 'On a date the band never played, home opens on that day’s highly rated night, and so do the views', async () => {
    const at = await page.evaluate(() => {
      const c = window.__hub.ctx(), N = window.HUB.defaultNight, pool = N.pool(c.derived), top = N.pick(c.derived);
      return { kicker: document.querySelector('.night-kicker').textContent, date: document.querySelector('.night-date').textContent, want: top.date,
        view: c.data.shows[c.store.get().show].date, pool: pool.length, inPool: pool.includes(top),
        day: document.querySelector('#home-doors .door').textContent };
    });
    assert(at.kicker === 'Highly rated night' && at.date === at.want && at.view === at.want && at.inPool && at.pool > 1, JSON.stringify(at));
    assert(at.day.includes('Never played on this date'), 'on-this-day door: ' + at.day);
    return `${NEVER}: ${at.date}, one of ${at.pool}`;
  });
  await ctx.close();
}
{
  const { ctx, page, log } = await openOn('2026-12-08', { reducedMotion: 'reduce' });
  await r.check('HN6', 'Reduced motion: the night is drawn at once, printed as linked songs in setlist order, and Deal is a button', async () => {
    const at = await page.evaluate(() => {
      const c = window.__hub.ctx(), key = document.querySelector('.night-date').getAttribute('href').slice('#one-show-'.length);
      const s = c.data.shows[c.derived.showByKey().get(key)];
      return { titles: c.derived.songsOf(s).map((t) => c.data.songs[t.song].title),
        links: [...document.querySelectorAll('#home-night .night-setlist a')].map((a) => a.textContent),
        dashed: [...document.querySelectorAll('#home-night path.arc')].filter((p) => p.style.strokeDasharray).length,
        deal: document.querySelector('.night-deal').tagName, loops: window.__hub.loops(),
        strip: !!document.querySelector('#home-strip canvas') };
    });
    assert(at.strip, 'reduced motion has no strip: ' + JSON.stringify(at));
    assert(JSON.stringify(at.links) === JSON.stringify(at.titles), 'setlist links out of order: ' + at.links.join(', '));
    assert(at.dashed === 0, at.dashed + ' arcs are waiting to draw in');
    assert(at.deal === 'BUTTON' && at.loops === 0, JSON.stringify(at));
    await page.locator('.night-deal').focus();
    await page.keyboard.press('Enter');
    await sleep(200);
    const said = await page.evaluate(() => document.querySelector('#home-night [aria-live]').textContent);
    assert(/^Dealt \d{4}-\d{2}-\d{2}, /.test(said), 'Deal was not announced: ' + said);
    assert(!log.errors.length, log.errors.join(' | '));
    return `${at.links.length} songs`;
  });
  await ctx.close();
}

// ---------- SC: the strip of every night, and the disc that reads it ----------
// The night the disc should show, read from the page: its date, and the slider's spoken value.
const discAt = (page) => page.evaluate(() => {
  const c = window.__hub.ctx(), s = c.data.shows[window.__hub.strip().night()];
  return { i: s.i, date: s.date, year: s.year, value: document.querySelector('#home-strip input').getAttribute('aria-valuetext'),
    shown: document.querySelector('.night-date').textContent };
});
const STEPS = 30; // the night the checks aim for: this many nights after the one home opens on
{
  const { ctx, page, log } = await openOn('2026-12-08');
  await page.waitForFunction(() => !document.querySelector('#home-night .night-stage.waiting'), null, { timeout: 5000 });
  const start = await discAt(page);
  const want = await page.evaluate((k) => { const n = window.__hub.ctx().derived.countable(), at = n.findIndex((s) => s.i === window.__hub.strip().night());
    const s = n[at + k]; return { i: s.i, date: s.date, where: [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ') }; }, STEPS);
  await r.check('SC1', 'The disc: a pointer and the keyboard reach the same night, which is ringed, read out and drawn below', async () => {
    const range = page.locator('#home-strip input[type="range"]');
    await range.focus();
    for (let k = 0; k < STEPS; k++) await page.keyboard.press('ArrowRight');
    await sleep(300);
    const keys = await discAt(page);
    assert(keys.i === want.i && keys.shown === want.date, `the arrows reached ${keys.date} (drawn ${keys.shown}), wanted ${want.date}`);
    assert(keys.value === `${want.date}, ${want.where}`, 'the slider reads ' + keys.value);
    await page.keyboard.press('Home');
    await sleep(200);
    const first = await discAt(page);
    assert(first.year === 1995, 'Home went to ' + first.date);
    const at = await page.evaluate((i) => window.__hub.strip().at(i), want.i);
    await page.mouse.move(at.x, at.y);
    await sleep(300);
    const pointed = await discAt(page);
    assert(pointed.i === want.i && pointed.shown === want.date, `the pointer reached ${pointed.date} (drawn ${pointed.shown}), wanted ${want.date}`);
    await page.mouse.move(5, 5);
    await range.focus();
    await page.keyboard.press('PageDown');
    await sleep(200);
    const back = await discAt(page);
    await page.keyboard.press('End');
    await sleep(200);
    const last = await discAt(page);
    const newest = await page.evaluate(() => window.__hub.ctx().derived.countable().at(-1).date);
    assert(back.year < pointed.year && last.date === newest, `Page Down went to ${back.date}, End to ${last.date} (newest ${newest})`);
    return `${start.date} -> ${want.date} by keys and by pointer; Page Down ${back.date}; End ${last.date}`;
  });
  await r.check('SC4', 'The year doors name the disc’s year, answer for it and open their views on it', async () => {
    const heading = () => page.locator('.night-years .year-doors-h').textContent();
    await page.locator('#home-strip input[type="range"]').focus();
    await page.keyboard.press('Home');
    await sleep(300);
    const first = [await heading(), (await discAt(page)).year];
    for (let k = 0; k < 5; k++) await page.keyboard.press('PageUp');
    await sleep(300);
    const at = await discAt(page), named = await heading();
    assert(first[0] === `In ${first[1]}` && named === `In ${at.year}` && at.year !== first[1], `the doors read ${first[0]} on ${first[1]}, then ${named} on ${at.year}`);
    const facts = await page.evaluate((y) => {
      const d = window.__hub.ctx().derived;
      return { nights: d.countable().filter((s) => s.year === y).length, line: document.querySelector('.year-door[data-id="every-show"]').textContent };
    }, at.year);
    assert(facts.line.includes(`${facts.nights} night`), `${at.year}: ${facts.line}, wanted ${facts.nights}`);
    await page.locator('.year-door[data-id="every-show"]').click();
    await sleep(500);
    const lit = await page.evaluate(() => [window.__hub.active(), window.__hub.view('every-show')?.lit?.size]);
    assert(lit[0] === 'every-show' && lit[1] === facts.nights, 'Every show opened with ' + JSON.stringify(lit));
    await go(page, 'home');
    const toured = await page.locator('.year-door[data-id="follow-the-tour"]').textContent();
    await page.locator('.year-door[data-id="follow-the-tour"]').click();
    await sleep(500);
    const map = await page.evaluate(() => { const v = window.__hub.view('follow-the-tour'), st = v?.states.get(); return [window.__hub.active(), v?.lens, st?.a, st?.b, st?.places]; });
    assert(map[0] === 'follow-the-tour' && map[1] === 'states' && map[2] === `${at.year}-01-01` && map[3] === `${at.year}-12-31`, 'Follow the Tour opened on ' + JSON.stringify(map));
    assert(toured.includes(`${map[4]} state`), `the door says ${toured}, the States lens counts ${map[4]}`);
    await go(page, 'home');
    const byThen = await page.locator('.year-door[data-id="top-songs"]').textContent();
    await page.locator('.year-door[data-id="top-songs"]').click();
    await sleep(500);
    const leader = await page.evaluate(() => ['.lb-name', '.lb-n'].map((c) => document.querySelector(c).textContent));
    assert(byThen.includes(`${leader[0]}, ${leader[1]} play`), `the door says ${byThen}, the board ${leader.join(', ')}`);
    const top = await page.evaluate(() => [window.__hub.active(), +document.querySelector('.rot-year')?.textContent]);
    assert(top[0] === 'top-songs' && top[1] === at.year, 'Top songs over the years opened on ' + JSON.stringify(top));
    await go(page, 'home');
    const segued = await page.evaluate((y) => {
      const row = window.__hub.ctx().derived.yearly().find((d) => d.y === y);
      return { tracks: row.tracks, line: document.querySelector('.year-door[data-id="segues-by-year"]').textContent };
    }, at.year);
    assert(segued.tracks >= 40 ? /\d+%/.test(segued.line) : !/%/.test(segued.line), `${at.year}, ${segued.tracks} songs: ${segued.line}`);
    await page.locator('.year-door[data-id="segues-by-year"]').click();
    await sleep(500);
    const climb = await page.evaluate(() => [window.__hub.active(), window.__hub.view('segues-by-year')?.chart.state,
      document.querySelectorAll('#segues-by-year .climb-mark').length, document.querySelector('.climb-cap').textContent]);
    assert(climb[0] === 'segues-by-year' && climb[1] === 'share' && climb[3].startsWith(`${at.year}: `) && climb[2] === (segued.tracks >= 40 ? 1 : 0),
      'Segues by year opened on ' + JSON.stringify(climb));
    await go(page, 'home');
    return `${at.year}: ${facts.nights} nights; ${segued.line}`;
  });
  await ctx.close();
}
{
  const { ctx, page, log } = await openOn('2026-12-08');
  await r.check('SC6', 'When the clock stops drawing frames, the entrance finishes and the night is drawn', async () => {
    await page.evaluate(() => window.HUB.clock.degrade(3));
    await sleep(100);
    const waiting = await page.evaluate(() => !!document.querySelector('#home-night .night-stage.waiting'));
    assert(!waiting, 'the night is still waiting after the clock gave up mid-entrance');
    assert(!log.errors.length, log.errors.join(' | '));
    return 'the night landed at once';
  });
  await ctx.close();
}
{
  const { ctx, page, log } = await openOn('2026-12-08', { viewport: { width: 375, height: 812 }, isMobile: true });
  await page.waitForFunction(() => !document.querySelector('#home-night .night-stage.waiting'), null, { timeout: 5000 });
  await r.check('SC3', 'On a phone a sideways drag pulls the strip through the disc to the same night, and an up-and-down swipe still scrolls', async () => {
    const want = await page.evaluate((k) => { const n = window.__hub.ctx().derived.countable(), at = n.findIndex((s) => s.i === window.__hub.strip().night());
      return n[at + k].i; }, STEPS);
    const at = await page.evaluate((i) => window.__hub.strip().at(i), want);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', at.x, at.y);
    for (let k = 1; k <= 12; k++) await touch('touchMove', at.x + (at.dx * k) / 12, at.y);
    await touch('touchEnd');
    await sleep(400);
    const dragged = await discAt(page);
    const date = await page.evaluate((i) => window.__hub.ctx().data.shows[i].date, want);
    assert(dragged.i === want && dragged.shown === date, `the drag reached ${dragged.date} (drawn ${dragged.shown}), wanted ${date}`);
    await touch('touchStart', at.x, at.y + 40);
    for (let k = 1; k <= 8; k++) await touch('touchMove', at.x, at.y + 40 - k * 25);
    await touch('touchEnd');
    await sleep(600);
    const after = await page.evaluate(() => [scrollY, window.__hub.strip().night()]);
    assert(after[0] > 0 && after[1] === want, `an up-and-down swipe on the strip scrolled ${after[0]} px and left the disc on ${after[1]}`);
    const order = await page.evaluate(() => [...document.querySelectorAll('#home-strip, #home-night, #home-strip-foot, #home-tiles')].map((n) => n.id));
    assert(JSON.stringify(order) === JSON.stringify(['home-strip', 'home-night', 'home-strip-foot', 'home-tiles']), 'page order on a phone: ' + order.join(', '));
    assert(!log.errors.length, log.errors.join(' | '));
    return `dragged ${Math.round(at.dx)} px to ${date}; swipe scrolled ${after[0]} px`;
  });
  await ctx.close();
}

// ---------- A4: reduced motion ----------
{
  const { page, ctx, log } = await open('/', { reducedMotion: 'reduce' });
  await r.check('A4', 'Reduced motion: no loops, content present, controls work', async () => {
    await sleep(2000);
    assert((await hub(page, () => window.__hub.loops())) === 0, 'loop running after load');
    for (const id of VIEWS) {
      await go(page, id);
      await sleep(600);
      const l = await hub(page, () => window.__hub.loops());
      assert(l === 0, 'loop running at ' + id);
    }
    await go(page, 'every-show');
    await page.locator('#every-show .switch button', { hasText: 'place' }).click();
    assert((await page.evaluate(() => window.__hub.view('every-show').layout)) === 'place', 'layout switch failed');
    // A Try that reads the archive, not today's date: "On this day" rightly picks nothing on a day with no shows (T2-day).
    const picked = () => page.locator('#every-show .es-panel .es-date').allTextContents();
    const newest = await page.evaluate(() => window.__hub.view('every-show').ctx.derived.rarity().frontier.show.date);
    assert(!(await picked()).length, 'the panel held a night before a Try was pressed, so a Try that fills nothing would go unseen');
    await page.locator('#every-show .try', { hasText: 'How rare was the newest night' }).click();
    assert((await picked()).join() === newest, `a Try button did not fill the panel with ${newest}: ${(await picked()).join() || 'empty'}`);
    assert(!log.errors.length, log.errors.join(' | '));
    // The loop count has to be able to say otherwise: the same view, with motion allowed, runs one.
    const moving = await open('/#every-show');
    try {
      await moving.page.waitForFunction(() => window.__hub.loops() > 0, null, { timeout: 5000 });
    } finally { await moving.ctx.close(); r.setPage(page); }
  });
  await ctx.close();
}

// ---------- A5, A6: failures ----------
for (const [id, path, text] of [['A5', '/nodata/', 'The archive could not load. Check your connection and reload.'], ['A6', '/trunc/', 'The archive file looks incomplete']]) {
  const { page, ctx, log } = await open(path);
  await r.check(id, id === 'A5' ? 'Load failure message' : 'Integrity failure message', async () => {
    const t = await page.locator('#top').innerText();
    assert(t.includes(text), 'message missing');
    if (id === 'A5') assert(await page.locator('#top button', { hasText: 'Reload' }).count() === 1, 'no Reload button');
    assert((await page.locator('section.mod').count()) === 0 && (await page.locator('.tile').count()) === 0, 'a view or a tile drew');
    const uncaught = log.errors.filter((e) => e.startsWith('pageerror'));
    assert(!uncaught.length, uncaught.join(' | '));
  });
  await ctx.close();
}

// ---------- A14: a show in the year after the last real one doesn't crash a view ----------
{
  const { page, ctx, log } = await open('/nextyear/');
  await r.check('A14', 'Every view opens without a page error when the archive gains a show in a new year', async () => {
    for (const id of ['home', ...VIEWS, 'about', 'dictionary', 'whats-new']) {
      await go(page, id);
      await sleep(150);
    }
    assert(!log.errors.length, log.errors.join(' | '));
  });
  await ctx.close();
}

// ---------- Phase 2 ----------
{
  const { page, ctx } = await open('/');
  await r.check('P2-threshold', 'Segue web at threshold 3 holds frame time with the particle cap engaged', async () => {
    await go(page, 'connections');
    await sleep(500);
    await page.locator('#connections .scrub').focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
    const g = await page.evaluate(() => { const v = window.__hub.view('connections'); return { min: v.min, links: v.links.length, nodes: v.nodes.length, parts: v.parts.length }; });
    assert(g.min === 3, 'threshold ' + g.min);
    const want = await page.evaluate((min) => {
      const played = new Map();
      for (const { tracks } of window.__hub.ctx().data.shows) {
        tracks.slice(1).forEach((to, k) => {
          const from = tracks[k], pair = `${from.song}>${to.song}`;
          if (from.segue && from.set === to.set && from.song !== to.song) played.set(pair, (played.get(pair) || 0) + 1);
        });
      }
      const links = [...played].filter(([, n]) => n >= min).map(([pair]) => pair);
      return { links: links.length, nodes: new Set(links.flatMap((pair) => pair.split('>'))).size };
    }, g.min);
    assert(g.links === want.links && g.nodes === want.nodes, `graph ${g.links} links, ${g.nodes} songs; the setlists hold ${want.links} and ${want.nodes}`);
    assert(g.parts <= 400, `${g.parts} particles over the cap`);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.mouse.move(640, 600);
    await sleep(3000);
    const [avg, q] = await page.evaluate(() => [window.__hub.frameAvg(), window.__hub.quality()]);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    assert(avg < 20 || q < 1, `average ${avg.toFixed(1)} ms and the ladder did not engage`);
    return `${g.links} links, ${g.parts} particles, ${avg.toFixed(1)} ms`;
  });
  await r.check('P2-road', 'Follow the Tour steps the 49-stop winter 1999 tour end to end, and a tour abroad names its countries', async () => {
    await go(page, 'follow-the-tour');
    await sleep(400);
    await page.selectOption('#ftt-tour', '0');
    const leg = await page.evaluate(() => { const t = window.__hub.view('follow-the-tour').tour; return { n: t.shows.length, first: t.from, last: t.to, states: t.states, stops: t.last - t.first + 1 }; });
    assert(leg.n === 49 && leg.first === '1999-01-18' && leg.last === '1999-03-27', JSON.stringify(leg));
    for (let k = 0; k < leg.stops; k++) await page.locator('#follow-the-tour [aria-label="Next stop"]').click();
    const end = await page.evaluate(() => { const v = window.__hub.view('follow-the-tour'); return { at: v.i - v.tour.first, hops: (v.stage.route.getAttribute('d').match(/Q/g) || []).length, card: v.count.textContent }; });
    assert(end.at === leg.stops - 1 && end.hops === leg.stops - 1 && end.card === `Tour · stop ${leg.stops} of ${leg.stops}`, JSON.stringify(end));
    const abroad = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour'), k = v.tours.listed.findIndex((t) => t.shows.some((s) => s.venue.city === 'London'));
      if (k < 0) return null;
      v.tourPick.value = String(k);
      v.tourPick.dispatchEvent(new Event('change'));
      return v.count.textContent;
    });
    assert(abroad === '8 shows · the UK, the Netherlands, Germany, Denmark and Sweden · 11 days', 'a tour abroad names its countries, not states: ' + abroad);
    return `${leg.n} shows, ${leg.stops} stops, ${leg.states} states; ${abroad}`;
  });
  await r.check('P2-eras', 'Picking a drummer era in Follow the Tour\'s States lens counts only that era’s nights, first show to last', async () => {
    await go(page, 'follow-the-tour');
    await sleep(300);
    await page.locator('#follow-the-tour [data-lens="states"]').click();
    const eras = await page.evaluate(() => window.__hub.ctx().derived.eras().map((e) => [e.name, e.first, e.last]));
    assert(eras.map((e) => e[0]).join('|') === 'Sammy era|Sammy → Allen|Allen era|Marlon era', JSON.stringify(eras));
    const [name, first, last] = eras[1];
    assert(first === '2005-09-13' && last === '2005-11-19', JSON.stringify(eras[1]));
    await page.locator('#follow-the-tour .era-switch button', { hasText: name }).first().click();
    const got = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour'), st = v.states.get();
      return { years: [+document.getElementById('ftt-from').value, +document.getElementById('ftt-to').value], range: v.states.spanText(),
        total: [...st.counts.values()].reduce((n, c) => n + c, 0), head: v.yearOut.textContent };
    });
    assert(got.years[0] === 2005 && got.years[1] === 2005 && got.range === `${first} to ${last}` && got.head === name, JSON.stringify(got));
    assert(got.total === 3, `the changeover holds 3 counted shows on the map, not ${got.total}`);
    const pressed = await page.locator('#follow-the-tour .era-switch button[aria-pressed="true"]').innerText();
    assert(pressed === name, 'pressed: ' + pressed);
    await page.locator('#follow-the-tour .era-switch button', { hasText: 'Triscuits' }).click();
    const tri = await page.evaluate(() => window.__hub.view('follow-the-tour').states.spanText());
    assert(tri === '2000-03-11 to 2000-07-12', 'Triscuits: ' + tri);
    await page.selectOption('#ftt-from', '1999');
    const whole = await page.evaluate(() => [window.__hub.view('follow-the-tour').states.spanText(), document.querySelectorAll('#follow-the-tour .era-switch button[aria-pressed="true"]').length]);
    assert(whole[0] === '1999–2000' && whole[1] === 0, 'moving a year picker goes back to whole years: ' + JSON.stringify(whole));
    return `${name}: ${got.range}, ${got.total} shows`;
  });
  await r.check('P2-lineup', 'Inside one show says who drummed the night, from the source’s lineup, with its source on a night of a change', async () => {
    const at = async (date) => {
      await go(page, 'one-show');
      await sleep(200);
      await page.evaluate((d) => window.HUB.hub.openShow(window.__hub.view('one-show').ctx.data.shows.findIndex((s) => s.date === d)), date);
      await sleep(300);
      return page.evaluate(() => { const n = document.querySelector('#one-show .inv-lineup'); return n && [n.textContent, n.querySelector('a')?.href || '']; });
    };
    const lines = { '2005-08-27': await at('2005-08-27'), '2005-11-19': await at('2005-11-19'), '2005-12-28': await at('2005-12-28'),
      '2000-04-22': await at('2000-04-22'), '2025-10-31': await at('2025-10-31'),
      '2010-12-28': await at('2010-12-28'), '2010-04-16': await at('2010-04-16') };
    assert(lines['2005-08-27'][0].startsWith('Drums: Sam Altman') && lines['2005-08-27'][1].startsWith('https://discobiscuits.net/'), JSON.stringify(lines['2005-08-27']));
    assert(lines['2005-11-19'][0].startsWith('Drums: Mike Greenfield, Jim Riordan, Allen Aucoin'), JSON.stringify(lines['2005-11-19']));
    assert(lines['2005-12-28'][0].startsWith('Drums: Allen Aucoin'), JSON.stringify(lines['2005-12-28']));
    assert(lines['2000-04-22'][0].startsWith('Drums: Sammy, and DJ Mauricio on a Roland MC-505 drum machine when Sammy plays bass · Triscuits · Bass: Sammy'), JSON.stringify(lines['2000-04-22']));
    assert(lines['2025-10-31'][0].startsWith('Drums: Marlon Lewis'), JSON.stringify(lines['2025-10-31']));
    const reykjavik = await page.evaluate(() => window.__hub.view('one-show').ctx.data.shows.some((x) => x.date === '2023-10-13'));
    for (const [date, [line]] of Object.entries(lines)) assert(!/ era\b|→/.test(line), `${date} names an era: ${line}`);
    assert(!reykjavik, 'the unconfirmed 2023-10-13 Harpa date is still on the page');
    assert(lines['2010-12-28'][0].startsWith('Drums: Adam Deitch, Darren Shearer — Allen out: asthma attack') && lines['2010-12-28'][1].startsWith('https://discobiscuits.net/'),
      'the New Year’s Run names who drummed: ' + JSON.stringify(lines['2010-12-28']));
    assert(lines['2010-04-16'][0].startsWith('Drums: Allen Aucoin · Mega-Biscuits · Guitar: Chris Michetti, Tom Hamilton · With: Jon Gutwillig (midi, vocals) — Jon on MIDI keyboard'),
      JSON.stringify(lines['2010-04-16']));
    const duo = await at('1999-12-07');
    assert(duo[0].startsWith('Duo set: Aron Magner (piano), Jon Gutwillig (electric guitar) · no drums or bass') && !/Without/.test(duo[0]), JSON.stringify(duo));
    const plain = await page.evaluate(() => window.HUB.lineupLine('2012-04-20'));
    assert(plain === 'Drums: Allen Aucoin', plain);
    return lines['2005-11-19'][0];
  });
  await r.check('P2-lens', 'The lens shows counts that match the tooltip', async () => {
    await go(page, 'timelines');
    await sleep(500);
    const target = await page.evaluate(() => {
      const v = window.__hub.view('timelines'), r = v.rows.find((x) => x.title === 'Basis for a Day'), rc = v.cv.getBoundingClientRect();
      const yi = 2001 - 1995;
      return { x: rc.left + v.lw + yi * v.cw + v.cw / 2, y: rc.top + v.top + v.ypos.get(r.song) * v.rh + v.rh / 2 };
    });
    await page.mouse.move(target.x, target.y);
    await sleep(200);
    const tip = await page.locator('#tip').innerText();
    const m = /2001: (\d+) play/.exec(tip);
    assert(m, 'tooltip: ' + tip);
    const [lens, count] = await page.evaluate(() => { const v = window.__hub.view('timelines'); return [!!v.lens, HUB.lifespansApi.cellCount(v, 'Basis for a Day', 2001)]; });
    assert(lens, 'lens not active under the pointer');
    assert(+m[1] === count, `tooltip ${m[1]} vs lens ${count}`);
    return `Basis for a Day, 2001: ${count}`;
  });
  await ctx.close();
}

// ---------- Phase 3 ----------
{
  const { page, ctx } = await open('/');
  await r.check('P3-chains', 'Segue chains opens on the most common opener and one click carries the chain on', async () => {
    await go(page, 'segue-chains');
    await sleep(400);
    const at = await page.evaluate(() => ({
      map: document.querySelector('#segue-chains .call-map').textContent,
      run: document.querySelector('#segue-chains .call-run').hidden,
      lead: document.querySelector('#segue-chains .call-lead').textContent,
      sum: document.querySelector('#segue-chains .call-sum').textContent,
      moves: [...document.querySelectorAll('#segue-chains .call-move .cm')].map((n) => n.textContent),
      counts: [...document.querySelectorAll('#segue-chains .call-move .cn')].map((n) => +n.textContent.replace(/,/g, '')),
      openers: document.querySelectorAll('#segue-chains .call-open').length,
    }));
    assert(/opened [\d,]+ shows$/.test(at.map) && at.run, 'the opening chain reads ' + JSON.stringify(at.map));
    assert(at.lead.startsWith(`Most often into ${at.moves[0]}: ${at.counts[0]} of its `), 'the lead reads ' + JSON.stringify(at.lead));
    assert(/played [\d,]+ times, counting every appearance, not shows .*[\d,]+ of those times it segued into another song/.test(at.sum), 'the counts read ' + JSON.stringify(at.sum));
    assert(at.moves.length === 8 && at.openers === 10, `${at.moves.length} ways out, ${at.openers} openers listed`);
    assert(at.counts.every((n, i) => i === 0 || n <= at.counts[i - 1]), 'the ways out are not ordered by how often: ' + at.counts.join(','));
    await page.locator('#segue-chains .call-move').first().click();
    await sleep(700);
    const next = await page.evaluate(() => ({
      path: [...document.querySelectorAll('#segue-chains .call-map .cq')].map((n) => n.textContent),
      hops: [...document.querySelectorAll('#segue-chains .call-hop .num')].map((n) => n.textContent),
      run: document.querySelector('#segue-chains .call-run').hidden,
      head: document.querySelector('#segue-chains .call-q').textContent,
    }));
    assert(next.path.length === 2 && next.path[1] === at.moves[0], 'the chain reads ' + next.path.join(' > '));
    assert(next.hops.join() === `${at.counts[0]} times` && next.run, 'the segue is counted ' + JSON.stringify(next.hops));
    assert(next.head === 'Segues out of ' + at.moves[0], 'the list is headed ' + JSON.stringify(next.head));
    await page.locator('#segue-chains .try', { hasText: 'Follow the most common chain' }).click();
    await sleep(700);
    const road = await page.evaluate(() => ({ run: document.querySelector('#segue-chains .call-run').textContent,
      said: document.querySelector('#segue-chains .try-answer').textContent }));
    assert(/^The band has segued through all \d+ songs in a row (?:once: \d{4}-\d\d-\d\d|[\d,]+ times)\.$/.test(road.run), 'the Try lands on a chain the band never made: ' + JSON.stringify(road.said));
    assert(road.said.endsWith(' ' + road.run), `the Try answer ${JSON.stringify(road.said)} disagrees with the chain line ${JSON.stringify(road.run)}`);
    // A chain the band never made whole says nothing: walk the first row until the count runs out.
    const whole = () => page.evaluate(() => {
      const D = window.__hub.ctx().derived, T = window.__hub.ctx().data.songs;
      const path = [...document.querySelectorAll('#segue-chains .call-map .cq')].map((n) => n.textContent);
      const n = D.setlists().reduce((a, s) => a + s.tracks.filter((_, k) => path.every((t, j) => s.tracks[k + j]
        && T[s.tracks[k + j].song].title === t && (j === path.length - 1 || D.segueAt(s, k + j)))).length, 0);
      return { n, len: path.length, hidden: document.querySelector('#segue-chains .call-run').hidden,
        hops: [...document.querySelectorAll('#segue-chains .call-hop .num')].map((x) => x.textContent) };
    });
    let step = await whole();
    while (step.n && step.len < 10) {
      await page.locator('#segue-chains .call-move').first().click();
      await sleep(50);
      step = await whole();
    }
    assert(!step.n && step.hidden, 'a chain never made whole still has a line: ' + JSON.stringify(step));
    assert(step.hops.length === step.len - 1 && step.hops.every((h) => /^(once|[1-9][\d,]* times)$/.test(h)), 'a step has no count: ' + step.hops.join(', '));
    // The way to the Segue Network keeps the song on a plain click and in a tab of its own.
    const song = await page.evaluate(() => [...document.querySelectorAll('#segue-chains .call-map .cq')].at(-1).textContent);
    const door = page.locator('#segue-chains .call-door');
    const onNetwork = (p) => p.waitForFunction((t) => document.querySelector('#connections .ego-h')?.textContent === t, song, { timeout: 10000 });
    const [tab] = await Promise.all([ctx.waitForEvent('page'), door.click({ modifiers: ['ControlOrMeta'] })]);
    await onNetwork(tab);
    await tab.close();
    await door.click();
    await onNetwork(page);
    assert(await page.evaluate(() => location.hash) === '#connections', 'the bar does not show the view\'s own address');
    await page.goBack();
    await page.waitForFunction(() => HUB.hub.where().id === 'segue-chains', null, { timeout: 5000 });
    return `${next.path.join(' > ')} — ${next.hops[0]}`;
  });
  await r.check('P3-attract', 'Attract mode starts after six idle seconds and stops at the first input', async () => {
    await go(page, 'connections');
    await sleep(7500);
    assert(await page.evaluate(() => window.__hub.attract()), 'attract mode did not start');
    await page.mouse.move(100, 100);
    await sleep(100);
    assert(!(await page.evaluate(() => window.__hub.attract())), 'attract mode kept running after input');
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/', { reducedMotion: 'reduce' });
  await r.check('P3-attract-rm', 'Attract mode never starts under reduced motion', async () => {
    await go(page, 'connections');
    await sleep(7500);
    assert(!(await page.evaluate(() => window.__hub.attract())), 'attract mode started under reduced motion');
  });
  await ctx.close();
}

// ---------- Phase 4: the Second Set enrichments ----------
{
  const { page, ctx } = await open('/#one-show-2015-04-17');
  await r.check('P4-bustout', 'A bust-out tag reads 1,289 on the 2015-04-17 arcs and the narrator says so', async () => {
    await sleep(600);
    const tags = await page.evaluate(() => [...document.querySelectorAll('#one-show .arc-svg .bust-t')].map((t) => t.textContent));
    // Help on the Way and Slipknot! came back together, so the pair wears one tag.
    assert(tags.length === 1 && tags[0] === 'BUST-OUT 1,289', 'tags: ' + JSON.stringify(tags));
    const info = await page.locator('#one-show .inv-info').innerText();
    assert(/2 bust-outs/.test(info), 'info line: ' + info.replace(/\n/g, ' '));
    const k = await page.evaluate(() => {
      const v = window.__hub.view('one-show');
      return v.show.tracks.findIndex((t) => v.ctx.data.songs[t.song].title === 'Help on the Way');
    });
    assert(k >= 0, 'Help on the Way is not in that setlist');
    await page.locator(`#one-show .arc-svg circle.node[data-k="${k}"]`).click();
    await sleep(600);
    const cap = await page.locator('#one-show .inv-caption').innerText();
    assert(/back after 1,289 setlists away/.test(cap), 'caption: ' + cap);
    return tags.join(' / ');
  });
  await r.check('P4-bustout-many', 'A night with four separate bust-outs draws four tags inside the stage', async () => {
    await page.evaluate(() => { location.hash = '#one-show-2007-02-15'; });
    await sleep(900);
    const got = await page.evaluate(() => {
      const svgEl = document.querySelector('#one-show .arc-svg');
      const box = svgEl.viewBox.baseVal;
      return [...svgEl.querySelectorAll('.bust')].map((g) => {
        const r = g.firstChild;
        return { text: g.lastChild.textContent, x: +r.getAttribute('x'), right: +r.getAttribute('x') + +r.getAttribute('width'),
          y: +r.getAttribute('y'), w: box.width };
      });
    });
    assert(got.length === 4, 'drew ' + got.length + ' tags: ' + JSON.stringify(got.map((g) => g.text)));
    assert(got.every((g) => g.x >= 0 && g.right <= g.w), 'a tag left the stage: ' + JSON.stringify(got));
    assert(new Set(got.map((g) => g.y)).size > 1, 'crowded tags did not step into a second lane');
    return got.map((g) => g.text).join(', ');
  });
  await r.check('P4-bustout-count', 'Bust-outs use Second Set’s definition: a play 100 or more setlists after the last', async () => {
    const got = await page.evaluate(() => {
      const d = window.__hub.ctx().derived;
      const long = d.gaps().filter((g) => g.len >= d.BUSTOUT);
      return { threshold: d.BUSTOUT, rows: long.length, plays: long.reduce((a, g) => a + g.songs.length, 0),
        shows: new Set(long.map((g) => g.to.i)).size, top: d.gaps()[0].len, all: d.gaps().length };
    });
    const want = await recountBustOuts(page);
    assert(got.threshold === 100 && Object.keys(want).every((k) => got[k] === want[k]), JSON.stringify({ got, want }));
    assert(got.all > got.rows, 'gaps() dropped the short gaps: ' + JSON.stringify(got));
    return `${got.all} gaps kept, ${got.plays} plays of ${got.threshold}+ in ${got.shows} shows`;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#one-show-2001-09-01');
  await r.check('P4-setlist', 'Inside one show prints the plain-text setlist, biscuithead form', async () => {
    await sleep(600);
    const text = await page.locator('#one-show .inv-setlist').textContent();
    const want = [
      'Set I: Story of the World, Triumph > Haleakala Crater, Kamaole Sands, Home Again',
      'Set II: Once the Fiddler Paid, Mindless Dribble > Above the Waves (inverted) > Mindless Dribble > Floes > House Dog Party Favor',
      'Encore: Pygmy Twylyte > Run Like Hell > Pygmy Twylyte > Run Like Hell',
    ].join('\n');
    assert(text === want, 'setlist text: ' + JSON.stringify(text));
    const selectable = await page.evaluate(() => getComputedStyle(document.querySelector('#one-show .inv-setlist')).userSelect);
    assert(selectable !== 'none', 'the setlist text is not selectable: ' + selectable);
    return text.split('\n')[0];
  });
  await ctx.close();
}
{
  // 2016-07-14: Papercut busts out and comes back later the same night. Only its first play is
  // tagged, the way the arc diagram flags it once; the return prints the plain title.
  const { page, ctx } = await open('/#one-show-2016-07-14');
  await r.check('P4-setlist-tag-once', 'A bust-out played twice in one night is tagged on its first play only', async () => {
    await sleep(600);
    const text = await page.locator('#one-show .inv-setlist').textContent();
    const plays = text.match(/Papercut/g) || [], tags = text.match(/Papercut \(bust-out, back after [\d,]+ setlists\)/g) || [];
    assert(plays.length >= 2 && tags.length === 1, 'setlist text: ' + JSON.stringify(text));
    assert(text.indexOf(tags[0]) === text.indexOf('Papercut'), 'the tag is not on the first play: ' + JSON.stringify(text));
    return tags[0];
  });
  // The source marks The Great Abyss and 42 inverted and Nughuffer dyslexic, ending only: the
  // setlist prints each mark after the song, and the song's tooltip names them too.
  await r.check('P4-setlist-marks', 'The source’s marks print after the song, in the setlist and its tooltip', async () => {
    const text = await page.locator('#one-show .inv-setlist').textContent();
    for (const want of ['The Great Abyss (inverted)', '42 (inverted)', 'Nughuffer (dyslexic) (ending only)']) {
      assert(text.includes(want), `no "${want}" in the setlist: ` + JSON.stringify(text));
    }
    const k = await page.evaluate(() => {
      const v = window.__hub.view('one-show'), D = window.__hub.ctx().data;
      return v.show.tracks.findIndex((t) => D.songs[t.song].title === 'Nughuffer');
    });
    await page.evaluate(() => document.querySelector('#one-show .inv-stage').scrollIntoView({ block: 'center' }));
    await page.locator(`#one-show .inv-stage [data-k="${k}"]`).first().hover({ force: true });
    await sleep(200);
    const tip = await page.evaluate(() => document.getElementById('tip').innerText);
    assert(tip.includes('dyslexic, ending only'), 'the tooltip reads ' + JSON.stringify(tip));
    return 'Nughuffer (dyslexic) (ending only)';
  });
  await ctx.close();
}
{
  // 1999-01-19 lists Drumz on a line of its own: a drum jam, not a song (core/drum-jam.js).
  const { page, ctx } = await open('/#one-show-1999-01-19');
  await r.check('DJ1', 'Drumz prints on its own night as a drum jam, uncounted, and is in no search, song page or list', async () => {
    await sleep(600);
    const at = await page.evaluate(() => {
      const c = window.__hub.ctx(), s = window.__hub.view('one-show').show;
      return { text: document.querySelector('#one-show .inv-setlist').textContent, info: document.querySelector('#one-show .inv-info').textContent,
        lines: s.tracks.length, nights: c.derived.setlists().filter((x) => x.tracks.some((t) => !c.derived.isSong(t.song))).map((x) => x.date) };
    });
    assert(at.text.includes('Trooper McCue > Drumz (drum jam) > Bernstein and Chasnoff'), 'the setlist reads ' + JSON.stringify(at.text));
    assert(at.info.includes(`${at.lines - 1} songs`), 'the drum jam is counted as a song: ' + JSON.stringify(at.info));
    assert(at.nights.join() === '1998-01-28,1998-06-04,1999-01-19,1999-01-28,2000-08-25,2014-02-21,2014-02-22', 'the nights that list it: ' + at.nights.join());
    await page.locator('#search-input').fill('drumz');
    await sleep(200);
    assert(await page.locator('.search-option').count() === 0, 'search offers Drumz');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { location.hash = '#connections/drumz'; });
    await sleep(600);
    const song = await page.evaluate(() => HUB.store.get().song);
    assert(song === null, 'Drumz still has a song page');
    // Dealt on the home screen, the night's drawing names the drum jam, and clicking it opens nothing.
    await go(page, 'home');
    await page.evaluate(() => {
      const from = document.querySelector('.night-date').textContent, real = Math.random;
      const pool = window.__hub.ctx().derived.setlists().filter((s) => s.countable && s.tracks.length >= 8 && s.date !== from);
      Math.random = () => (pool.findIndex((s) => s.date === '1999-01-19') + 0.5) / pool.length;
      if (from !== '1999-01-19') document.querySelector('.night-deal').click();
      Math.random = real;
    });
    await sleep(1200);
    assert(await page.locator('.night-date').textContent() === '1999-01-19', 'the home screen did not deal 1999-01-19');
    const label = page.locator('#home-night .arc-svg text.song', { hasText: 'Drumz (drum jam)' }), k = await label.getAttribute('data-k');
    await label.click();
    await page.locator(`#home-night .arc-svg circle.node[data-k="${k}"]`).click();
    await sleep(400);
    const home = await page.evaluate(() => ({ page: window.__hub.page(), song: window.__hub.state().song }));
    assert(home.page === 'home' && home.song === null, 'the drum jam in the drawing opened ' + JSON.stringify(home));
    return at.nights.length + ' nights list it';
  });
  await ctx.close();
}
{
  // 1997-12-12 at Bogie's: Jam carries a segue bit with no next track in Set I to join, the
  // dangling `>` the audit found. The formatter prints it exactly as upstream wrote it (Q2),
  // rather than dropping it or treating it as a segue into Set II.
  const { page, ctx } = await open('/#one-show-1997-12-12');
  await r.check('P4-setlist-dangling', 'A set that ends mid-segue keeps its dangling `>`, unjoined to the next set', async () => {
    await sleep(600);
    const text = await page.locator('#one-show .inv-setlist').textContent();
    assert(/Jam >(\n|$)/.test(text), 'dangling `>` missing or joined across sets: ' + JSON.stringify(text));
    return text;
  });
  await ctx.close();
}
{
  const { page, ctx, log } = await open('/');
  await r.check('P4-info-plain', 'A night with no bust-out ends its info line at the segue figure, with no stray text', async () => {
    const quiet = await page.evaluate(() => {
      const { data, derived } = window.__hub.ctx();
      const s = data.shows.find((x) => x.tracks.length && x.date.startsWith('2003') && !derived.bustOutsFor(x).size);
      return { date: s.date, key: data.showKey[s.i] };
    });
    await page.evaluate((key) => { location.hash = '#one-show-' + key; }, quiet.key);
    await sleep(900);
    const info = await page.locator('#one-show .inv-info').innerText();
    assert(info.includes(quiet.date) && !/null|undefined|bust-out/.test(info), 'info line: ' + info.replace(/\n/g, ' '));
  });
  await r.check('P4-tapes', 'The info line counts a night’s tapes and their best rating, splits a double date and is silent with no tape', async () => {
    const lines = [];
    for (const key of ['2010-10-31', '2010-10-31-2', '2001-09-01']) {
      await page.evaluate((k) => { location.hash = '#one-show-' + k; }, key);
      await sleep(700);
      lines.push(await page.locator('#one-show .inv-tapes').textContent());
    }
    assert(lines[0] === '7 tapes · best rated 10.0/10' && lines[1] === '3 tapes · none rated yet', lines.join(' | '));
    assert(/^1 tape · rated \d+\.\d\/10$|^\d+ tapes · best rated \d+\.\d\/10$/.test(lines[2]), lines[2]);
    const bare = await page.evaluate(() => window.__hub.ctx().data.shows.find((x) => x.tracks.length && !x.tapes));
    await page.evaluate((k) => { location.hash = '#one-show-' + k; }, await page.evaluate((i) => window.__hub.ctx().data.showKey[i], bare.i));
    await sleep(700);
    assert((await page.locator('#one-show .inv-tapes').count()) === 0, 'a night with no tape still shows a tape line');
    return lines.join(' | ');
  });
  await r.check('P4-lma', 'The info line says what kind of tapes the Live Music Archive has and who taped them, links there and loads nothing from it', async () => {
    const lines = [];
    for (const key of ['1998-01-29', '2024-09-06', '1999-02-19']) {
      await page.evaluate((k) => { location.hash = '#one-show-' + k; }, key);
      await sleep(700);
      lines.push((await page.locator('#one-show .inv-lma').textContent()).trim());
    }
    assert(lines[0] === 'Soundboard tapes · taped by Mark Regopoulos and Jonathan Lesser · on archive.org', lines[0]);
    assert(/^Audience tapes · taped by \S.*, \S.*, \S.* and \d+ more · on archive\.org$/.test(lines[1]), lines[1]);
    assert(lines[2] === 'Matrix tapes · on archive.org', lines[2]);
    const href = await page.locator('#one-show .inv-lma a').getAttribute('href');
    assert(href === 'https://archive.org/search?query=collection%3ADiscoBiscuits%20AND%20date%3A1999-02-19', href);
    const bare = await page.evaluate(() => window.__hub.ctx().data.shows.find((x) => x.tracks.length && !x.lma));
    await page.evaluate((k) => { location.hash = '#one-show-' + k; }, await page.evaluate((i) => window.__hub.ctx().data.showKey[i], bare.i));
    await sleep(700);
    assert((await page.locator('#one-show .inv-lma').count()) === 0, 'a night with no archive.org tape still shows a tape-facts line');
    const away = log.requests.filter((q) => /archive\.org/.test(q.url)).map((q) => q.url);
    assert(!away.length, 'loaded ' + away.join(', '));
    return lines.join(' | ');
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/#one-show-1999-05-11');
  await r.check('P4-near', 'Nights like this one ranks by shared songs and loads the night clicked', async () => {
    await sleep(600);
    const top = await page.evaluate(() => {
      const v = window.__hub.view('one-show');
      return v.ctx.derived.similar(v.show, 3).map((n) => ({ date: n.show.date, shared: n.shared, score: +n.score.toFixed(3) }));
    });
    assert(top.length === 3, 'similar returned ' + top.length);
    assert(top[0].date === '2002-04-01' && top[0].shared === 11 && top[0].score === 0.647, JSON.stringify(top[0]));
    assert(top[0].score >= top[1].score && top[1].score >= top[2].score, 'not ranked: ' + JSON.stringify(top));
    const rows = page.locator('#one-show .inv-near .near-row');
    assert((await rows.count()) === 3, 'drew ' + (await rows.count()) + ' rows');
    const date = (await rows.first().locator('.nd').innerText()).trim();
    assert(date === top[0].date, `row reads ${date}, expected ${top[0].date}`);
    await rows.first().click();
    await sleep(600);
    assert((await page.locator('#one-show .inv-info .num').first().textContent()) === date, 'the view did not load ' + date);
    return top.map((n) => `${n.date} ${n.shared}`).join(', ');
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/');
  await r.check('P4-runs', 'Multi-night runs: every stand, and a night opened from Follow the Tour’s stands is labelled Night 2 of 6 at Ardmore', async () => {
    const got = await page.evaluate(() => {
      const d = window.__hub.ctx().derived, runs = d.runs();
      const longest = runs.reduce((a, b) => (b.nights > a.nights ? b : a));
      return { runs: runs.length, three: runs.filter((x) => x.nights >= 3).length, inside: runs.reduce((a, x) => a + x.nights, 0),
        longest: { nights: longest.nights, venue: longest.venue.name, from: longest.from, to: longest.to } };
    });
    const want = await page.evaluate(() => {
      const day = (s) => Date.parse(s.date) / 864e5, stands = [];
      for (const s of window.__hub.ctx().data.shows.filter((x) => x.countable)) {
        const last = stands.at(-1)?.at(-1);
        if (last && last.venue === s.venue && day(s) - day(last) <= 1) stands.at(-1).push(s);
        else stands.push([s]);
      }
      const nights = stands.map((x) => x.length).filter((n) => n > 1);
      return { runs: nights.length, three: nights.filter((n) => n >= 3).length, inside: nights.reduce((a, n) => a + n, 0) };
    });
    assert(Object.keys(want).every((k) => got[k] === want[k]), JSON.stringify({ got, want }));
    assert(got.longest.nights === 6 && got.longest.venue === 'Ardmore Music Hall' && got.longest.from === '2025-08-19'
      && got.longest.to === '2025-08-24', JSON.stringify(got.longest));
    await go(page, 'follow-the-tour');
    await sleep(500);
    await page.locator('#follow-the-tour [data-lens="states"]').click();
    const head = await page.locator('#follow-the-tour .ftt-run .num').innerText();
    assert(head === '6 nights · 2025-08-19 to 2025-08-24', 'run card reads ' + head);
    const blank = await page.evaluate(() => {
      const d = window.__hub.ctx().derived, run = d.runs().find((x) => x.shows.some((y) => !y.tracks.length));
      window.__hub.view('follow-the-tour').states.showRun(run);
      const s = run.shows.find((y) => !y.tracks.length);
      return { date: s.date, offered: [...document.querySelectorAll('#follow-the-tour .ftt-run [data-i]')].some((b) => +b.dataset.i === s.i),
        said: document.querySelector('#follow-the-tour .ftt-run').textContent.includes(s.date + ' · no setlist') };
    });
    assert(!blank.offered && blank.said, 'a night with no setlist is offered as a link: ' + JSON.stringify(blank));
    const ardmore = await page.evaluate(() => window.__hub.ctx().derived.runs().find((x) => x.nights === 6).i);
    await page.selectOption('#ftt-run', String(ardmore));
    await page.locator('#follow-the-tour .ftt-run ol li', { hasText: 'Night 2' }).locator('.link').click();
    await sleep(600);
    const [view, date, night] = await page.evaluate(() => [window.__hub.active(), document.querySelector('#one-show .inv-info .num')?.textContent,
      document.querySelector('#one-show .inv-info .sn')?.textContent]);
    assert(view === 'one-show' && date === '2025-08-20' && night === 'Night 2 of 6', `${view} reads ${date} / ${night}`);
    return `${got.runs} stands, ${got.inside} shows inside one`;
  });
  await ctx.close();
}

{
  // Marking: the date shapes fans keep and one search in Bisco Cracked's shows step, and "I was there" where a night
  // is already on screen, all in the one saved list.
  const { page, ctx, log } = await open('/');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('long-segue:yours') || '{"attended":[]}').attended);
  await r.check('P4-paste-shapes', 'Pasting a mixed list into Bisco Cracked finds the shows in every shape, saves them as it goes, and names the date that is not a show', async () => {
    await go(page, 'biscuits-cracked');
    await sleep(500);
    await page.fill('#ck-paste', 'My shows: 1999-12-31, 12/31/02, Dec 28 2009, 4/9/99, 2016-01-01, 1/1/2031 (that last one is a typo)');
    const found = await page.locator('#biscuits-cracked .ck-found').innerText(), unknown = await page.locator('#biscuits-cracked .ck-unknown').innerText();
    assert(found === '5 shows found' && /: 1\/1\/2031\./.test(unknown), `reads ${found} / ${unknown}`);
    const got = await saved();
    assert(JSON.stringify(got) === JSON.stringify(['1999-12-31', '2002-12-31', '2009-12-28', '1999-04-09', '2016-01-01']), 'saved ' + JSON.stringify(got));
    return found;
  });
  await r.check('P4-find', 'Bisco Cracked\'s search finds a night by its date or year, marks it, and the list takes it off again, in the same saved list', async () => {
    await page.fill('#ck-find', '12/31/99');
    assert((await page.locator('#biscuits-cracked .ck-hit[data-key="1999-12-31"]').getAttribute('aria-pressed')) === 'true', '1999-12-31 does not read as marked');
    await page.fill('#ck-find', '2001');
    const key = await page.locator('#biscuits-cracked .ck-hit[aria-pressed="false"]').first().getAttribute('data-key');
    await page.locator(`#biscuits-cracked .ck-hit[data-key="${key}"]`).click();
    assert((await saved()).includes(key), key + ' was not saved');
    const row = page.locator(`#biscuits-cracked .ck-x[data-key="${key}"]`);
    assert((await row.count()) === 1, 'no row for ' + key);
    await row.click();
    assert(!(await saved()).includes(key), key + ' stayed saved after it was taken off');
    return key;
  });
  await r.check('P4-was-there', 'I was there marks a night from Every show\'s panel and from Inside one show', async () => {
    await go(page, 'every-show');
    await page.locator('#every-show .switch button[data-layout="date"]').click();
    await sleep(2300);
    const target = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), s = v.ctx.data.shows.find((x) => x.date === '1999-05-11');
      scrollBy(0, v.cv.getBoundingClientRect().top + v.L.y[s.i] - innerHeight / 2);
      const rc = v.cv.getBoundingClientRect();
      return { x: rc.left + v.L.x[s.i], y: rc.top + v.L.y[s.i] };
    });
    await page.mouse.click(target.x, target.y);
    await sleep(600);
    const mark = page.locator('#every-show .es-panel .was-there');
    assert((await mark.getAttribute('aria-pressed')) === 'false', 'an unmarked night reads as marked');
    await mark.click();
    assert((await mark.getAttribute('aria-pressed')) === 'true' && (await saved()).includes('1999-05-11'), 'the panel did not mark 1999-05-11');
    await page.locator('.es-panel [data-open]').click();
    await sleep(600);
    const there = page.locator('#one-show .was-there');
    assert((await there.getAttribute('aria-pressed')) === 'true', 'Dissect a show does not know 1999-05-11 is marked');
    await there.click();
    assert((await there.getAttribute('aria-pressed')) === 'false' && !(await saved()).includes('1999-05-11'), 'Dissect a show did not unmark it');
    await page.locator('#one-show [aria-label="Next show"]').click();
    await sleep(400);
    const next = await page.evaluate(() => { const v = window.__hub.view('one-show'); return v.ctx.data.showKey[v.show.i]; });
    assert((await there.getAttribute('aria-pressed')) === 'false', 'the next night reads as marked');
    await there.click();
    assert((await saved()).includes(next), 'Dissect a show did not mark ' + next);
    assert(!log.errors.length, log.errors.join(' | '));
    return next;
  });
  await r.check('P4-shared', 'A night marked in Inside one show is in Bisco Cracked\'s list of shows, which the old #your-shows address opens', async () => {
    const keys = await saved();
    await page.evaluate(() => { location.hash = 'your-shows'; });
    await sleep(600);
    const at = await page.evaluate(() => ({ hash: location.hash, active: window.__hub.active(),
      rows: [...document.querySelectorAll('#biscuits-cracked .ck-x')].map((b) => b.dataset.key) }));
    assert(at.hash === '#biscuits-cracked' && at.active === 'biscuits-cracked', JSON.stringify({ hash: at.hash, active: at.active }));
    assert(JSON.stringify([...at.rows].sort()) === JSON.stringify([...keys].sort()), `listed ${at.rows.join(', ')}; saved ${keys.join(', ')}`);
    assert(!log.errors.length, log.errors.join(' | '));
    return `${at.rows.length} listed`;
  });
  await ctx.close();
}

// ---------- Phase 5: track lengths and the tape ----------
// The mocked recording is built from the tape lengths this file baked for the show under test
// (tapeSecs, not the source's own lengths), with a filler track in front, so the page's own walk
// from setlist track to tape track is what runs.
function tapeFixture(show) {
  const tracks = [{ title: 'Crowd/Tuning', duration: 41, mp3_url: 'https://archive.org/download/test/filler.mp3' }];
  show.tape.forEach((secs, k) => {
    if (secs) tracks.push({ title: `Tape track ${k}`, duration: secs, mp3_url: `https://archive.org/download/test/t${k}.mp3` });
  });
  return { sources: [{ id: show.source, sets: [{ index: 1, tracks: tracks.map((t, i) => ({ ...t, track_position: i + 1 })) }] }] };
}
const loadedShow = (page) => page.evaluate(() => {
  const s = window.__hub.view('one-show').show;
  return { date: s.date, source: s.source, secs: s.tracks.map((t) => t.secs), tape: s.tracks.map((t) => t.tapeSecs),
    timed: s.timed, tapeTimed: s.tapeTimed, n: s.tracks.length };
});
async function mountArcs(page) {
  await go(page, 'one-show');
  await sleep(400);
}
const wholeTape = (page) => page.evaluate(() => {
  const d = window.__hub.ctx().derived;
  const s = d.setlists().find((x) => x.tapeTimed === x.tracks.length && x.tracks.length >= 10);
  return s ? s.i : -1;
});

{
  const { page, ctx } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await r.check('P5-durations', 'Lengths ride the setlist: the info line totals the tape, the tooltip reads mm:ss', async () => {
    const i = await wholeTape(page);
    assert(i >= 0, 'no show has a length for every one of ten or more tracks');
    await page.evaluate((ix) => window.HUB.store.set({ show: ix, cursor: 0 }, 'test'), i);
    await mountArcs(page);
    const show = await loadedShow(page);
    const info = await page.locator('#one-show .inv-info').innerText();
    const total = await page.evaluate((secs) => window.HUB.hm(secs.reduce((a, b) => a + b, 0)), show.secs);
    assert(info.includes(`${total} on tape`), `info line reads ${JSON.stringify(info)}, wanted ${total} on tape`);
    assert(!info.includes('of ' + show.n + ' songs'), 'a fully timed show should not qualify its running time: ' + info);
    // Scroll into view first: hover()'s own auto-scroll fires a native scroll event after the
    // pointerover, and the tooltip now clears on that (correctly, for #5) instead of just fading.
    const node = page.locator('#one-show .arc-svg circle.node[data-k="2"]');
    await node.scrollIntoViewIfNeeded();
    await node.hover();
    await sleep(300);
    const tip = await page.locator('#tip').textContent();
    const want = await page.evaluate((secs) => window.HUB.mmss(secs), show.secs[2]);
    assert(tip.includes(`${want} on tape`), `tooltip reads ${JSON.stringify(tip)}, wanted ${want} on tape`);
    return `${show.date} · ${total} · ${show.timed}/${show.n} timed`;
  });
  await r.check('P5-untimed-plain', 'A night with no recording and no lengths says so and shows no running time', async () => {
    const i = await page.evaluate(() => {
      const d = window.__hub.ctx().derived;
      const s = d.setlists().find((x) => !x.source && !x.timed);
      return s ? s.i : -1;
    });
    assert(i >= 0, 'every setlist has a recording or a length, so this case cannot be checked');
    await page.evaluate((ix) => window.HUB.store.set({ show: ix, cursor: 0 }, 'test'), i);
    await sleep(600);
    const info = await page.locator('#one-show .inv-info').innerText();
    assert(!info.includes('on tape'), 'untimed show still claims a running time: ' + info);
    const hear = page.locator('#one-show .aud-start');
    assert(await hear.isDisabled(), 'Hear the tape is offered for a night with no recording');
    const said = await page.locator('#one-show .aud-status').innerText();
    assert(/could be matched/.test(said), 'status reads ' + JSON.stringify(said));
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/');
  await r.check('P5-longest', 'Longest versions ranks takes, follows the chosen song, and opens the night clicked with the playhead on the song', async () => {
    await go(page, 'timelines');
    await sleep(500);
    const mmss = async () => (await page.locator('#timelines .takes-row .ts').allInnerTexts())
      .map((t) => t.split(':').reduce((a, b) => a * 60 + +b, 0));
    const head = await page.locator('#timelines .takes .label').textContent();
    assert(head === 'The longest versions on tape', 'heading reads ' + JSON.stringify(head));
    const counts = await page.evaluate(() => {
      const list = window.__hub.ctx().derived.setlists();
      return { timed: window.HUB.fmt(list.filter((x) => x.timed).length), recorded: list.filter((x) => x.source).length,
        withLengths: list.filter((x) => x.timed).length };
    });
    assert(counts.withLengths > counts.recorded, 'the source times no night relisten has no recording of, so a count of timed nights cannot be told from a count of recordings');
    const note = await page.locator('#timelines .takes-note').textContent();
    const said = note.match(/Lengths cover ([\d,]+) shows/);
    assert(said && said[1] === counts.timed, `the note reads ${JSON.stringify(note)}, wanted lengths covering ${counts.timed} shows`);
    assert(/discobiscuits\.net's own/.test(note), 'the note does not name the source of the lengths: ' + note);
    const all = await mmss();
    assert(all.length === 8, 'drew ' + all.length + ' rows');
    assert(all.every((s, i) => i === 0 || all[i - 1] >= s), 'not ranked by length: ' + all.join(', '));
    // With no song chosen the panel is the top of the Record book's Longest versions: no jams or scores.
    const board = await page.evaluate(() => window.__hub.ctx().derived.records.longestVersions().slice(0, 8)
      .map((x) => [x.show.date, x.secs]));
    const drawn = (await page.locator('#timelines .takes-row .tv').allInnerTexts()).map((t) => t.slice(0, 10));
    assert(JSON.stringify(drawn) === JSON.stringify(board.map(([date]) => date)) && JSON.stringify(all) === JSON.stringify(board.map(([, secs]) => secs)),
      `the panel draws ${drawn.join(', ')}, the Record book's Longest versions ${board.map(([date]) => date).join(', ')}`);
    const song = await page.evaluate(() => {
      const d = window.__hub.ctx().derived;
      const [song] = [...d.takes()].sort((a, b) => b[1].length - a[1].length)[0];
      window.HUB.store.set({ song }, 'test');
      return song;
    });
    await sleep(300);
    const title = await page.evaluate((s) => window.__hub.ctx().data.songs[s].title, song);
    const mine = await page.locator('#timelines .takes .label').textContent();
    assert(mine === `The longest ${title} on tape`, 'heading reads ' + JSON.stringify(mine));
    const own = await mmss();
    assert(own.every((s, i) => i === 0 || own[i - 1] >= s), 'not ranked: ' + own.join(', '));
    const want = await page.evaluate((s) => {
      const t = window.__hub.ctx().derived.longest(s, 8)[0];
      return { date: t.show.date, k: t.k, secs: t.secs };
    }, song);
    await page.locator('#timelines .takes-row').first().click();
    await sleep(600);
    const got = await page.evaluate(() => ({ view: window.__hub.active(), date: document.querySelector('#one-show .inv-info .num')?.textContent,
      cursor: window.__hub.state().cursor, drawn: window.__hub.view('one-show')?.cursor }));
    assert(got.view === 'one-show' && got.date === want.date && got.cursor === want.k && got.drawn === want.k,
      `clicked the top take and got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
    await go(page, 'timelines');
    return `${title}: ${own.length} takes, longest ${want.secs}s on ${want.date}`;
  });
  await r.check('P5-longest-note', 'The note counts timed takes against the same setlist entries: not the rows drawn, not the archive play count', async () => {
    // Both counts come from the setlists themselves. The first song has more timed takes than
    // the list draws; the second has more timed takes than the archive's own play count.
    const picks = await page.evaluate(() => {
      const { data, derived } = window.__hub.ctx();
      const timed = new Map(), all = new Map();
      for (const s of derived.setlists()) {
        for (const t of s.tracks) {
          all.set(t.song, (all.get(t.song) || 0) + 1);
          if (t.secs) timed.set(t.song, (timed.get(t.song) || 0) + 1);
        }
      }
      const most = [...timed].sort((a, b) => b[1] - a[1])[0][0];
      const over = [...timed.keys()].filter((s) => timed.get(s) > data.songs[s].timesPlayed)
        .sort((a, b) => (timed.get(b) - data.songs[b].timesPlayed) - (timed.get(a) - data.songs[a].timesPlayed))[0];
      return [most, over].map((song) => (song == null ? null : { song, n: timed.get(song), of: all.get(song),
        played: data.songs[song].timesPlayed,
        text: `${window.HUB.fmt(timed.get(song))} of ${window.HUB.fmt(all.get(song))} performances are on tape` }));
    });
    assert(picks[1], 'no song has more timed takes than its archive play count, so that case cannot be checked');
    const seen = [];
    for (const [i, pick] of picks.entries()) {
      await page.evaluate((song) => window.HUB.store.set({ song }, 'test'), pick.song);
      await sleep(300);
      const note = await page.locator('#timelines .takes-note').innerText();
      if (i === 0) {
        const rows = await page.locator('#timelines .takes-row').count();
        assert(pick.n > rows, `the song has ${pick.n} timed takes and the list draws ${rows}, so the slice would show through`);
      }
      assert(pick.n <= pick.of, `${pick.n} timed takes of ${pick.of} entries is not a share`);
      assert(note.includes(pick.text), `note reads ${JSON.stringify(note)}, wanted ${pick.text}`);
      const [shown, outOf] = note.match(/([\d,]+) of ([\d,]+) performances/).slice(1).map((x) => +x.replace(/,/g, ''));
      assert(shown <= outOf, `the note claims ${shown} of ${outOf}`);
      seen.push(`${pick.n} of ${pick.of} (archive says ${pick.played})`);
    }
    return seen.join('; ');
  });
  await r.check('P5-tape-map', 'Every baked night can be walked onto the recording its lengths were read off', async () => {
    // archive/relisten-cache.json is the committed recording cache the lengths were baked from.
    const file = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'archive', 'relisten-cache.json');
    const cache = JSON.parse(readFileSync(file, 'utf8'));
    const recordings = new Map(cache.shows.flatMap(([, sources]) => sources.map(([id, , tracks]) => [id, tracks.map(([, secs]) => secs).filter((s) => s > 0)])));
    const nights = (await page.evaluate(() => window.__hub.ctx().data.shows.filter((s) => s.source)
      .map((s) => ({ i: s.i, date: s.date, source: s.source })))).map((n) => ({ ...n, secs: recordings.get(n.source) }));
    assert(nights.length > 1000, 'only ' + nights.length + ' nights carry a recording');
    const missing = nights.filter((n) => !n.secs).map((n) => n.date);
    assert(!missing.length, 'no cached recording for ' + missing.slice(0, 3).join(', '));
    const lost = await page.evaluate((list) => {
      const { shows } = window.__hub.ctx().data;
      return list.filter((n) => !window.HUB.tapeMap(shows[n.i], n.secs.map((secs) => ({ secs })))).map((n) => n.date);
    }, nights);
    assert(!lost.length, `${lost.length} nights cannot be mapped onto their recording: ${lost.slice(0, 3).join(', ')}`);
    return `${nights.length} nights mapped`;
  });
  await r.check('P5-clock', 'A clock fed fractional seconds from the player never reads :60', async () => {
    const got = await page.evaluate(() => [0, 59.6, 119.7, 539.6, 61.2, 3599.99, 5524].map((s) => window.HUB.mmss(s)));
    const want = ['0:00', '0:59', '1:59', '8:59', '1:01', '59:59', '92:04'];
    assert(JSON.stringify(got) === JSON.stringify(want), `read ${got.join(' ')}, wanted ${want.join(' ')}`);
    return got.join(' ');
  });
  await r.check('P5-covers-panel', 'Choosing "covers" opens the Covers by artist panel, listing songs/plays/last by artist', async () => {
    await go(page, 'timelines');
    await page.locator('#timelines button[data-key="kind"][data-val="covers"]').click();
    await sleep(300);
    assert(await page.locator('#timelines .covers-by-artist').isVisible(), 'the panel did not open');
    const want = await page.evaluate(() => window.__hub.ctx().derived.coversByArtist().slice(0, 12)
      .map((a) => ({ artist: a.artist, songs: window.HUB.fmt(a.songs), plays: window.HUB.fmt(a.plays), last: a.last.date })));
    const rows = await page.locator('#timelines .covers-by-artist .takes-row').allInnerTexts();
    assert(rows.length === want.length, `drew ${rows.length} rows, wanted ${want.length}`);
    for (const [i, row] of rows.entries()) {
      const w = want[i];
      assert(row.includes(w.artist), `row ${i} reads ${JSON.stringify(row)}, wanted artist ${w.artist}`);
      assert(row.includes(`${w.songs} song`), `row ${i} missing the song count ${w.songs}: ${row}`);
      assert(row.includes(`${w.plays} plays`) && row.includes(w.last), `row ${i} missing plays/last ${w.plays}/${w.last}: ${row}`);
    }
    return `${rows.length} artists, top ${want[0].artist}`;
  });
  await r.check('P5-floyd-try', 'The "When did they last play Floyd?" Try opens covers and answers from the archive', async () => {
    await go(page, 'timelines');
    await page.locator('#timelines .try', { hasText: 'Floyd' }).click();
    await sleep(300);
    const got = await page.evaluate(() => ({ kind: window.__hub.view('timelines').kind,
      visible: !document.querySelector('#timelines .covers-by-artist').hidden,
      said: document.querySelector('#timelines .try-answer').textContent }));
    assert(got.kind === 'covers' && got.visible, 'the Try did not open the covers-by-artist panel: ' + JSON.stringify(got));
    const want = await page.evaluate(() => {
      const row = window.__hub.ctx().derived.coversByArtist().find((a) => a.artist === 'Pink Floyd');
      return { songs: window.HUB.fmt(row.songs), plays: window.HUB.fmt(row.plays), last: row.last.date };
    });
    assert(got.said.includes('Pink Floyd') && got.said.includes(want.last), `answer reads ${JSON.stringify(got.said)}, wanted last ${want.last}`);
    assert(got.said.includes(want.songs) && got.said.includes(want.plays), `answer missing the songs/plays counts: ${got.said}`);
    await page.locator('#timelines .try', { hasText: 'gone longest' }).click();
    await sleep(300);
    const after = await page.evaluate(() => ({ kind: window.__hub.view('timelines').kind,
      visible: !document.querySelector('#timelines .covers-by-artist').hidden }));
    assert(after.kind === 'all' && !after.visible, 'a sort Try left the covers-by-artist panel open: ' + JSON.stringify(after));
    return got.said;
  });
  await r.check('P5-debut-line', 'Picking a song shows Debut/Last with venue from the setlists, with the early-years caveat', async () => {
    await go(page, 'timelines');
    const early = await page.evaluate(() => {
      // A song whose only known appearances start in the 1995-98 "first known setlist" window.
      const [song] = [...window.__hub.ctx().derived.songNights()].find(([, n]) => n.debut.year >= 1995 && n.debut.year <= 1998);
      window.HUB.store.set({ song }, 'test');
      return song;
    });
    await sleep(300);
    const text = await page.locator('#timelines .takes-debut').textContent();
    const want = await page.evaluate((song) => {
      const n = window.__hub.ctx().derived.songNights().get(song);
      const at = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');
      return `Debut: ${n.debut.date}, ${at(n.debut)} (first known setlist) · Last: ${n.last.date}, ${at(n.last)}`;
    }, early);
    assert(text === want, `reads ${JSON.stringify(text)}, wanted ${JSON.stringify(want)}`);
    await page.evaluate(() => {
      const [song] = [...window.__hub.ctx().derived.songNights()].find(([, n]) => n.debut.year >= 2010);
      window.HUB.store.set({ song }, 'test');
    });
    await sleep(300);
    const laterText = await page.locator('#timelines .takes-debut').textContent();
    assert(!laterText.includes('first known setlist'), `a 2010+ debut should not carry the early-years caveat: ${laterText}`);
    return text;
  });
  await ctx.close();
}
// The player bar (core/player-bar.js) as a reader meets it: what the player holds and what the bar says.
const bar = (page) => page.evaluate(() => {
  const p = window.HUB.player.state(), pb = document.querySelector('.pb'), note = pb.querySelector('.pb-note');
  return { shown: !pb.hidden, state: p.state, playing: p.playing, i: p.show ? p.show.i : -1, j: p.j, k: p.k, src: window.HUB.player.src(),
    song: pb.querySelector('.pb-song').textContent, clock: pb.querySelector('.pb-clock').textContent,
    toggle: pb.querySelector('.pb-toggle').getAttribute('aria-label'), note: note.hidden ? '' : note.textContent };
});
const barReady = (page) => page.waitForFunction(() => window.HUB.player.state().state === 'ready' && !document.querySelector('.pb').hidden,
  null, { timeout: 10000 });
// Hand the home screen a night through the strip's slider, as a reader does.
async function putNight(page, i) {
  await page.evaluate((ix) => {
    const range = document.querySelector('#home-strip input[type="range"]');
    range.value = window.__hub.ctx().derived.countable().findIndex((s) => s.i === ix);
    range.dispatchEvent(new Event('input', { bubbles: true }));
  }, i);
  await page.waitForFunction((ix) => document.querySelector('.night-date').textContent === window.__hub.ctx().data.shows[ix].date, i, { timeout: 10000 });
}
// The pages a reader can walk to: every view, the notes on the data, Release notes and the home screen.
const PAGES = () => [...VIEWS, 'about', 'dictionary', 'whats-new', 'home'];
{
  const ab = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const phone = { browser: ab, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
  const { page, ctx, log } = await open('/', phone);
  await r.check('HN-play', 'On a phone Play this night plays the night’s tape in the bar without leaving home, after the press and not before, and it plays on elsewhere', async () => {
    const i = await wholeTape(page);
    await putNight(page, i);
    const show = await page.evaluate((ix) => { const s = window.__hub.ctx().data.shows[ix];
      return { date: s.date, source: s.source, tape: s.tracks.map((t) => t.tapeSecs) }; }, i);
    await page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tapeFixture(show)) }));
    await page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio() }));
    assert(!tapeAsked(log).length && !(await bar(page)).shown, 'the tape or the bar came before the press');
    const press = page.locator('.night-play');
    assert((await press.textContent()) === 'Play this night', 'the button reads ' + (await press.textContent()));
    await press.tap();
    await page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
    const at = await page.evaluate(() => { const b = document.querySelector('.pb').getBoundingClientRect();
      return { page: window.__hub.page(), hash: location.hash, mounted: window.__hub.mounted().length, top: b.top, bottom: b.bottom, right: b.right, h: innerHeight, w: innerWidth }; });
    assert(at.page === 'home' && at.hash === '' && !at.mounted, 'the press left home: ' + JSON.stringify(at));
    assert(at.top > 0 && at.bottom <= at.h + 1 && at.right <= at.w + 1, 'the bar is not on the screen: ' + JSON.stringify(at));
    const playing = await bar(page);
    assert(playing.shown && playing.i === i && playing.j === 0, 'the bar holds ' + JSON.stringify(playing));
    const other = outside(log, base, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    await go(page, 'segue-chains');
    const away = await bar(page);
    assert(away.shown && away.playing && away.i === i, 'the tape stopped on another page: ' + JSON.stringify(away));
    await go(page, 'home');
    return show.date;
  });
  await r.check('HN-play-again', 'Play this night pressed again leaves a playing tape alone and picks a paused one up where it stopped', async () => {
    const press = page.locator('.night-play');
    const into = (j) => page.waitForFunction((n) => { const p = window.HUB.player.state(); return p.playing && p.j === n && p.at > 1; }, j, { timeout: 10000 });
    const held = () => page.evaluate(() => { const { playing, j, at } = window.HUB.player.state(); return { playing, j, at }; });
    await page.locator('.pb button[aria-label="Next track"]').tap();
    await into(1);
    const before = await held();
    await press.tap();
    await sleep(300);
    const on = await held();
    assert(on.playing && on.j === 1 && on.at >= before.at, `a press while playing moved the tape from ${JSON.stringify(before)} to ${JSON.stringify(on)}`);
    await page.locator('.pb-toggle').tap();
    await page.waitForFunction(() => !window.HUB.player.state().playing, null, { timeout: 10000 });
    const paused = await held();
    await press.tap();
    await page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
    const back = await held();
    assert(back.j === 1 && back.at >= paused.at, `a press on the paused tape moved it from ${JSON.stringify(paused)} to ${JSON.stringify(back)}`);
    assert((await page.evaluate(() => window.__hub.page())) === 'home', 'the press left home');
    assert((await press.textContent()) === 'Play this night' && await press.isVisible(), 'the button changed');
    return `track 2 held at ${paused.at.toFixed(1)} s`;
  });
  await r.check('HN-no-tape', 'A night with no recording offers no Play this night, and its date still opens it', async () => {
    const i = await page.evaluate(() => { const s = window.__hub.ctx().derived.setlists().find((x) => x.countable && !x.source); return s ? s.i : -1; });
    if (i < 0) return 'every night has a recording';
    await putNight(page, i);
    assert(!(await page.locator('.night-play').isVisible()), 'Play this night is offered with nothing to play');
    await page.locator('.night-date').tap();
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 10000 });
    const show = await page.evaluate(() => window.__hub.state().show);
    assert(show === i, `the date opened show ${show}, wanted ${i}`);
    return 'hidden, and the date opens it';
  });
  await ctx.close();
  const later = await open('/', phone);
  await r.check('HN-play-kept', 'Play this night on a night with a kept place continues it from where it stopped, and a second press while the tape is found does not lose it', async () => {
    const kept = await keepPlace(later.page);
    await putNight(later.page, kept.i);
    let found;
    const finding = new Promise((done) => { found = done; });
    await later.page.route(RELISTEN, async (route) => {
      await finding;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tapeFixture(kept)) });
    });
    await later.page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio(90) }));
    assert((await bar(later.page)).state === 'saved', 'no kept place to continue');
    await later.page.locator('.night-play').tap();
    await later.page.waitForFunction(() => window.HUB.player.state().state === 'finding', null, { timeout: 10000 });
    await later.page.locator('.night-play').tap();
    found();
    await barReady(later.page);
    const got = await bar(later.page);
    assert(got.i === kept.i && got.j === 5 && got.k === 4 && got.src === 'https://archive.org/download/test/t4.mp3#t=40.00', 'continued at ' + JSON.stringify(got));
    assert((await later.page.evaluate(() => window.__hub.page())) === 'home', 'the press left home');
    return `${got.song} from 0:40`;
  });
  await later.ctx.close();
  const weak = await open('/', phone);
  await r.check('HN-play-no-answer', 'Play this night pressed again after its tape could not be found continues the kept place, not the top', async () => {
    const kept = await keepPlace(weak.page);
    await putNight(weak.page, kept.i);
    let answers = false;
    await weak.page.route(RELISTEN, (route) => (answers
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tapeFixture(kept)) }) : route.abort()));
    await weak.page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio(90) }));
    await weak.page.locator('.night-play').tap();
    await weak.page.waitForFunction(() => window.HUB.player.state().state === 'failed', null, { timeout: 10000 });
    answers = true;
    await weak.page.locator('.night-play').tap();
    await barReady(weak.page);
    const got = await bar(weak.page);
    assert(got.i === kept.i && got.j === 5 && got.k === 4 && got.src === 'https://archive.org/download/test/t4.mp3#t=40.00', 'continued at ' + JSON.stringify(got));
    return `${got.song} from 0:40`;
  });
  await weak.ctx.close();
  const lost = await open('/', phone);
  await r.check('HN-play-no-load', 'Play this night pressed again after a track would not load plays that track once archive.org answers', async () => {
    const i = await wholeTape(lost.page);
    await putNight(lost.page, i);
    const show = await lost.page.evaluate((ix) => { const s = window.__hub.ctx().data.shows[ix];
      return { source: s.source, tape: s.tracks.map((t) => t.tapeSecs) }; }, i);
    let answers = false;
    await lost.page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tapeFixture(show)) }));
    await lost.page.route(ARCHIVE, (route) => (answers || route.request().url().endsWith('/filler.mp3')
      ? route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio() }) : route.fulfill({ status: 503, body: '' })));
    const press = lost.page.locator('.night-play');
    await press.tap();
    await lost.page.waitForFunction(() => window.HUB.player.state().at > 0, null, { timeout: 10000 });
    await lost.page.locator('.pb button[aria-label="Next track"]').tap();
    await lost.page.locator('.pb-note').waitFor({ state: 'visible', timeout: 10000 });
    answers = true;
    await press.tap();
    await lost.page.waitForFunction(() => { const p = window.HUB.player.state(); return p.playing && p.at > 0.5; }, null, { timeout: 10000 });
    const got = await bar(lost.page);
    assert(got.i === i && got.j === 1 && !got.note, 'the press after the failure left ' + JSON.stringify(got));
    return `${got.song} plays`;
  });
  await lost.ctx.close();
  await ab.close();
}
{
  // Autoplay is relaxed in this one browser so the archive.org request really happens: the
  // page calls play() after an await, which a strict autoplay policy would refuse.
  const ab = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const { page, ctx, log } = await open('/', { browser: ab });
  await r.check('A7-play', 'Hear the tape reaches exactly api.relisten.net and archive.org, after a click and not before', async () => {
    const i = await wholeTape(page);
    await page.evaluate((ix) => window.HUB.store.set({ show: ix, cursor: 3 }, 'test'), i);
    await mountArcs(page);
    const show = await loadedShow(page);
    assert(show.source, 'the show under test has no recording id baked in');
    await page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify(tapeFixture(show)) }));
    await page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio() }));
    assert(!tapeAsked(log).length, 'the tape loaded before the click');
    assert(!(await bar(page)).shown, 'the player bar shows before anything was played');
    await page.locator('#one-show .aud-start').click();
    await barReady(page);
    const { src } = await bar(page);
    assert(src === 'https://archive.org/download/test/t3.mp3', 'started on ' + src + ', wanted the song at the playhead');
    const asked = log.requests.filter((q) => RELISTEN.test(q.url)).map((q) => q.url);
    assert(asked.length === 1 && asked[0] === 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/' + show.date,
      'asked relisten for ' + asked.join(', '));
    assert(log.requests.some((q) => q.url === src), 'the mp3 at the playhead was never requested');
    const other = outside(log, base, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    return `${asked.length} relisten call, ${log.requests.filter((q) => ARCHIVE.test(q.url)).length} archive.org`;
  });
  await r.check('P5-play-seek', 'With the tape open a song on the arcs plays it, moves the playhead, and the bar names it', async () => {
    await page.locator('#one-show .arc-svg circle.node[data-k="6"]').dispatchEvent('click');
    await sleep(600);
    const got = await page.evaluate(() => {
      const s = window.__hub.view('one-show').show;
      return { src: window.HUB.player.src(), song: document.querySelector('.pb-song').textContent, cursor: window.__hub.state().cursor,
        want: window.__hub.ctx().data.songs[s.tracks[6].song].title };
    });
    assert(got.src === 'https://archive.org/download/test/t6.mp3', 'playing ' + got.src);
    assert(got.song === got.want, `the bar names ${JSON.stringify(got.song)}, wanted ${JSON.stringify(got.want)}`);
    assert(got.cursor === 6, 'the playhead sits at ' + got.cursor);
    return got.song;
  });
  await r.check('P5-play-advance', 'When a track ends the tape rolls on, the playhead follows, and the bar names the song', async () => {
    // A clip that ends at once, so the end of a track arrives inside the check. Playwright
    // matches the newest route first, so this replaces the long clip until the next one.
    await page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio(0.05) }));
    await page.locator('#one-show .arc-svg circle.node[data-k="4"]').dispatchEvent('click');
    await page.waitForFunction(() => window.__hub.state().cursor > 4, null, { timeout: 10000 });
    const got = await page.evaluate(() => {
      const s = window.__hub.view('one-show').show, cursor = window.__hub.state().cursor;
      return { src: window.HUB.player.src(), song: document.querySelector('.pb-song').textContent, cursor,
        want: window.__hub.ctx().data.songs[s.tracks[cursor].song].title };
    });
    assert(/\/t\d+\.mp3$/.test(got.src), 'rolled on to ' + got.src);
    assert(got.song === got.want, `the bar says ${JSON.stringify(got.song)} at song ${got.cursor}, ${JSON.stringify(got.want)}`);
    return `walked from song 4 to ${got.cursor}`;
  });
  await r.check('PB-walk', 'Walk every page while the tape plays: it plays on, the bar stays, and nothing but the tape is asked for', async () => {
    await page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio() }));
    await page.locator('#one-show .arc-svg circle.node[data-k="2"]').dispatchEvent('click');
    await page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
    const night = (await bar(page)).i, stopped = [];
    for (const id of PAGES()) {
      await go(page, id);
      await sleep(250);
      const got = await bar(page);
      if (!got.shown || !got.playing || got.i !== night) stopped.push(`${id}: ${JSON.stringify({ shown: got.shown, playing: got.playing, i: got.i })}`);
    }
    assert(!stopped.length, 'the tape stopped or the bar went: ' + stopped.slice(0, 3).join('; '));
    const other = outside(log, base, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    return `${PAGES().length} pages, the tape playing on every one`;
  });
  await r.check('P5-play-errors', 'Playing the tape, and walking the pages with it, raises nothing in the console', async () => {
    const msgs = [...log.errors, ...log.warnings];
    assert(!msgs.length, msgs.slice(0, 3).join(' | '));
  });
  await ctx.close();
  await ab.close();
}
{
  const { page, ctx, log } = await open('/');
  await r.check('P5-blocked', 'A blocked request degrades to a quiet notice and a link to relisten.net', async () => {
    const i = await wholeTape(page);
    await page.evaluate((ix) => window.HUB.store.set({ show: ix, cursor: 0 }, 'test'), i);
    await mountArcs(page);
    const show = await loadedShow(page);
    await page.route(RELISTEN, (route) => route.abort('blockedbyclient'));
    await page.locator('#one-show .aud-start').click();
    await page.waitForFunction(() => /^Audio unavailable/.test(document.querySelector('#one-show .aud-status').textContent),
      null, { timeout: 10000 });
    const away = page.locator('#one-show .aud a.link');
    assert(await away.isVisible(), 'no way out to relisten.net');
    const href = await away.getAttribute('href');
    assert(href === 'https://relisten.net/disco-biscuits/' + show.date.replace(/-/g, '/'), 'link points at ' + href);
    const got = await bar(page);
    assert(got.state === 'failed' && !got.playing && got.src === null, 'the player went on with no tape behind it: ' + JSON.stringify(got));
    assert(/^Could not get this tape/.test(got.note), 'the bar does not say so: ' + JSON.stringify(got.note));
    assert(await page.locator('#one-show .aud-start').isVisible(), 'Hear the tape is gone, so it cannot be retried');
    // The page still works: the arcs still step.
    await page.locator('#one-show .arc-svg circle.node[data-k="2"]').dispatchEvent('click');
    await sleep(400);
    assert((await page.evaluate(() => window.__hub.state().cursor)) === 2, 'the arcs stopped responding');
    // The browser logs its own note about the request it refused; the page must add nothing to it.
    const ours = log.errors.filter((m) => !/api\.relisten\.net|net::ERR_/.test(m));
    assert(!ours.length, ours.slice(0, 2).join(' | '));
    assert(!log.requests.some((q) => ARCHIVE.test(q.url)), 'archive.org was asked for audio that never arrived');
    return 'quiet fallback, arcs still live';
  });
  await ctx.close();
}
{
  // How the tape behaves around the view's own lifecycle, now that it plays in the frame. The recording and the
  // mp3s are mocked, and autoplay is relaxed so play() after an await is allowed to run.
  const ab = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
  async function tapeNight(delayed, reply = tapeFixture, pick = wholeTape) {
    const t = await open('/', { browser: ab });
    const i = await pick(t.page);
    await t.page.evaluate((ix) => window.HUB.store.set({ show: ix, cursor: 0 }, 'test'), i);
    await mountArcs(t.page);
    const show = await loadedShow(t.page);
    let release = () => {};
    const gate = delayed ? new Promise((res) => { release = res; }) : Promise.resolve();
    await t.page.route(RELISTEN, async (route) => {
      await gate;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply(show)) });
    });
    await t.page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio() }));
    return { ...t, show, release };
  }
  // Hear the tape's line in the view, and what the player in the frame holds.
  const transport = (page) => page.evaluate(() => {
    const root = document.querySelector('#one-show .aud'), start = root.querySelector('.aud-start'), p = window.HUB.player.state();
    return { bar: !document.querySelector('.pb').hidden, state: p.state, playing: p.playing, i: p.show ? p.show.i : -1, k: p.k,
      start: !start.hidden, enabled: !start.disabled, label: start.textContent, src: window.HUB.player.src(),
      status: root.querySelector('.aud-status').textContent, cursor: window.__hub.state().cursor };
  });
  const relistenCalls = (log) => log.requests.filter((q) => RELISTEN.test(q.url)).length;
  const scrollAway = (page) => go(page, 'segue-chains');
  const next = (page) => page.evaluate(() => document.querySelector('.pb button[aria-label="Next track"]').click());
  // The view's line offers Hear the tape for its own night, whatever the bar is playing.
  const assertIdle = (got, where) => {
    assert(got.start && got.enabled && got.label === 'Hear the tape', `Hear the tape is not offered ${where}: ${JSON.stringify(got)}`);
    assert(got.status.includes('Nothing loads until you press it'), `status reads ${JSON.stringify(got.status)} ${where}`);
  };

  await r.check('P5-late-reply-moved-on', 'A reply that lands after the reader picked another night plays the night asked for in the bar, and attaches nothing to the new one', async () => {
    const t = await tapeNight(true);
    try {
      const asked = await t.page.evaluate(() => window.__hub.view('one-show').show.i);
      await t.page.locator('#one-show .aud-start').click();
      await t.page.waitForFunction(() => /^Asking api\.relisten\.net/.test(document.querySelector('#one-show .aud-status').textContent));
      const other = await t.page.evaluate((a) => {
        const s = window.__hub.ctx().derived.setlists().find((x) => x.i !== a && x.source);
        window.HUB.store.set({ show: s.i, cursor: 0 }, 'test');
        return s.i;
      }, asked);
      await t.page.waitForFunction((i) => window.__hub.view('one-show').show.i === i, other);
      const replied = t.page.waitForResponse(RELISTEN);
      t.release();
      await replied;
      await barReady(t.page);
      const got = await transport(t.page);
      assertIdle(got, 'on the night picked after the press');
      assert(got.bar && got.i === asked, `the bar holds night ${got.i}, not ${asked}, the night asked for`);
      return 'the night asked for plays in the bar; the new night is untouched';
    } finally { await t.ctx.close(); }
  });
  await r.check('P5-late-reply-scrolled-off', 'A reply that lands after the reader left the view plays in the bar, and the view follows it on return', async () => {
    const t = await tapeNight(true);
    try {
      await t.page.locator('#one-show .aud-start').click();
      await t.page.waitForFunction(() => /^Asking api\.relisten\.net/.test(document.querySelector('#one-show .aud-status').textContent));
      assert((await bar(t.page)).shown, 'the bar does not show the night being found');
      await scrollAway(t.page);
      const replied = t.page.waitForResponse(RELISTEN);
      t.release();
      await replied;
      await t.page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
      const away = await bar(t.page);
      assert(away.shown && away.src && away.src.startsWith('https://archive.org/'), 'the tape did not play in the bar: ' + JSON.stringify(away));
      await mountArcs(t.page);
      const back = await transport(t.page);
      assert(!back.start && /^Streaming from archive\.org/.test(back.status), 'the view does not follow the tape on return: ' + JSON.stringify(back));
      return 'played in the bar, followed on return';
    } finally { await t.ctx.close(); }
  });
  await r.check('P5-remount-playing', 'After leaving the view and coming back the tape plays on in the bar, the playhead is on its song, and nothing is asked for again', async () => {
    const t = await tapeNight(false);
    try {
      await t.page.locator('#one-show .aud-start').click();
      await barReady(t.page);
      await t.page.locator('#one-show .arc-svg circle.node[data-k="5"]').dispatchEvent('click');
      await t.page.waitForFunction(() => window.HUB.player.state().k === 5, null, { timeout: 10000 });
      const before = relistenCalls(t.log);
      await scrollAway(t.page);
      await mountArcs(t.page);
      const back = await transport(t.page);
      assert(back.playing && back.bar, 'the tape stopped while the reader was away: ' + JSON.stringify(back));
      assert(!back.start && /^Streaming from archive\.org/.test(back.status), 'the view does not follow the tape: ' + JSON.stringify(back));
      assert(back.cursor === back.k && back.k === 5, `the playhead is on song ${back.cursor}, the tape on ${back.k}`);
      assert(relistenCalls(t.log) === before, 'coming back asked api.relisten.net again');
      return `still on song ${back.k}, ${before} relisten call`;
    } finally { await t.ctx.close(); }
  });
  await r.check('P5-rapid-skips', 'Skipping tracks quickly raises no false "would not start" notice', async () => {
    const t = await tapeNight(false);
    try {
      await t.page.locator('#one-show .aud-start').click();
      await barReady(t.page);
      await t.page.evaluate(() => {
        const n = document.querySelector('.pb button[aria-label="Next track"]');
        n.click(); n.click(); n.click();
      });
      await sleep(600);
      const got = await transport(t.page);
      assert(!/would not start/.test(got.status), 'status reads ' + JSON.stringify(got.status));
      assert(!/would not start/.test((await bar(t.page)).note), 'the bar says it would not start');
      assert(got.src === 'https://archive.org/download/test/t3.mp3', 'ended on ' + got.src);
      return 'three quick skips, no notice';
    } finally { await t.ctx.close(); }
  });
  await r.check('P5-notice-clears', 'A track that would not load is reported, and the notice goes once the next one plays', async () => {
    const t = await tapeNight(false);
    try {
      await t.page.route('https://archive.org/download/test/t0.mp3', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'gone' }));
      await t.page.locator('#one-show .aud-start').click();
      await t.page.waitForFunction(() => /would not (load|start)/.test(document.querySelector('#one-show .aud-status').textContent), null, { timeout: 10000 });
      assert(/would not (load|start)/.test((await bar(t.page)).note), 'the bar does not report it');
      await next(t.page);
      await t.page.waitForFunction(() => /^Streaming from archive\.org/.test(document.querySelector('#one-show .aud-status').textContent), null, { timeout: 10000 });
      const got = await transport(t.page);
      assert(got.src === 'https://archive.org/download/test/t1.mp3', 'playing ' + got.src);
      assert(!(await bar(t.page)).note, 'the bar still reports it');
      return 'notice cleared on the next track';
    } finally { await t.ctx.close(); }
  });
  await r.check('P5-toggle-label', 'The bar’s play/pause control is named for what it will do', async () => {
    const t = await tapeNight(false);
    try {
      const label = (want) => t.page.waitForFunction((w) => document.querySelector('.pb-toggle').getAttribute('aria-label') === w, want, { timeout: 5000 });
      assert(!(await bar(t.page)).shown, 'the bar shows before anything was played');
      await t.page.locator('#one-show .aud-start').click();
      await barReady(t.page);
      await label('Pause');
      await t.page.locator('.pb-toggle').click();
      await label('Play');
      await t.page.locator('.pb-toggle').click();
      await label('Pause');
      return 'Pause, Play, Pause';
    } finally { await t.ctx.close(); }
  });
  const otherTape = (show) => ({ id: show.source + 1, sets: [{ index: 1, tracks: [
    { title: 'Some other night', duration: 99, mp3_url: 'https://archive.org/download/other/o1.mp3', track_position: 1 }] }] });
  await r.check('P5-other-tape-refused', 'A reply without the recording the lengths came from streams nothing and offers relisten.net', async () => {
    const t = await tapeNight(false, (show) => ({ sources: [otherTape(show)] }));
    try {
      await t.page.locator('#one-show .aud-start').click();
      await t.page.waitForFunction(() => /^Audio unavailable/.test(document.querySelector('#one-show .aud-status').textContent), null, { timeout: 10000 });
      const got = await transport(t.page);
      assert(got.state === 'failed' && !got.playing, 'the player went on with another tape: ' + JSON.stringify(got));
      assert(got.start && got.enabled, 'Hear the tape is gone, so it cannot be retried');
      assert(got.src === null, 'the player holds ' + got.src);
      const away = t.page.locator('#one-show .aud a.link');
      assert(await away.isVisible(), 'no way out to relisten.net');
      assert((await away.getAttribute('href')) === 'https://relisten.net/disco-biscuits/' + t.show.date.replace(/-/g, '/'), 'link points at ' + await away.getAttribute('href'));
      assert(!t.log.requests.some((q) => ARCHIVE.test(q.url)), 'another tape was streamed');
      return 'nothing streamed, link offered';
    } finally { await t.ctx.close(); }
  });
  await r.check('P5-exact-tape-chosen', 'The recording is picked by its id, not by where it sits in the reply', async () => {
    const t = await tapeNight(false, (show) => ({ sources: [otherTape(show), ...tapeFixture(show).sources] }));
    try {
      await t.page.locator('#one-show .aud-start').click();
      await barReady(t.page);
      const got = await transport(t.page);
      assert(got.src === 'https://archive.org/download/test/t0.mp3', 'playing ' + got.src);
      assert(/^Streaming from archive\.org/.test(got.status), 'status reads ' + JSON.stringify(got.status));
      return got.src;
    } finally { await t.ctx.close(); }
  });
  // 2007-10-25's tape runs several songs together on one track, so it has a recording id and no
  // lengths. The mocked recording carries real running times of its own.
  const nightOn = (date) => (page) => page.evaluate((d) => {
    const s = window.__hub.ctx().derived.setlists().find((x) => x.date === d);
    return s ? s.i : -1;
  }, date);
  const lengthless = (show) => ({ sources: [{ id: show.source, sets: [{ index: 1, tracks: [
    { title: 'Set one', duration: 1500, mp3_url: 'https://archive.org/download/test/m1.mp3', track_position: 1 },
    { title: 'Shimmy > Cyclone > Shimmy', duration: 2400, mp3_url: 'https://archive.org/download/test/m2.mp3', track_position: 2 },
    { title: 'Encore', duration: 600, mp3_url: 'https://archive.org/download/test/m3.mp3', track_position: 3 }] }] }] });
  await r.check('P5-merged-night-plays', 'A night whose tape has no baked lengths still offers Play, in order, and states no length it lacks', async () => {
    const t = await tapeNight(false, lengthless, nightOn('2007-10-25'));
    try {
      assert(t.show.date === '2007-10-25', 'loaded ' + t.show.date);
      assert(t.show.source && t.show.tapeTimed === 0 && t.show.tape.every((x) => !x), `expected a recording with no lengths: ${JSON.stringify(t.show)}`);
      const idle = await transport(t.page);
      assert(idle.start && idle.enabled, 'Hear the tape is not offered: ' + JSON.stringify(idle));
      assert(/no track lengths/.test(idle.status), 'status reads ' + JSON.stringify(idle.status));
      // The source's own lengths still show: only the tape has none to find a song by.
      const info = await t.page.locator('#one-show .inv-info').innerText();
      assert(info.includes('on tape') === t.show.timed > 0, `the info line and the night's ${t.show.timed} lengths disagree: ${info}`);
      await t.page.locator('#one-show .arc-svg circle.node[data-k="2"]').hover();
      await sleep(300);
      const tip = await t.page.locator('#tip').textContent();
      assert(tip.includes('on tape') === t.show.secs[2] > 0 && !/\b0:00\b/.test(tip), 'the tooltip and the song\'s length disagree: ' + JSON.stringify(tip));
      assert(t.log.requests.filter((q) => TAPE.some((re) => re.test(q.url))).length === 0, 'the tape was asked for before the press');
      await t.page.locator('#one-show .aud-start').click();
      await barReady(t.page);
      const open = await transport(t.page);
      assert(open.src === 'https://archive.org/download/test/m1.mp3', 'started on ' + open.src);
      assert(/in order/.test(open.status) && /no track lengths/.test(open.status), 'status reads ' + JSON.stringify(open.status));
      const clock = () => t.page.locator('.pb-clock').innerText();
      assert((await clock()).endsWith('/ 25:00'), 'the clock reads ' + (await clock()));
      assert((await bar(t.page)).song === 'Set one', 'the bar names ' + JSON.stringify((await bar(t.page)).song) + ', not the tape\'s own track');
      await t.page.locator('#one-show .arc-svg circle.node[data-k="4"]').dispatchEvent('click');
      await sleep(400);
      assert((await transport(t.page)).src === open.src, 'a song on the arcs moved a tape that has no map to it');
      await next(t.page);
      await sleep(400);
      assert((await transport(t.page)).src === 'https://archive.org/download/test/m2.mp3', 'Next did not advance the tape');
      const texts = [await clock(), await t.page.locator('#one-show .aud-status').innerText()];
      assert(!texts.some((x) => /\b0:00 \/ 0:00\b/.test(x)), 'a zero length reached the page: ' + texts.join(' | '));
      return 'plays in order, claims no lengths';
    } finally { await t.ctx.close(); }
  });
  const oneBigTrack = (show) => ({ sources: [{ id: show.source, sets: [{ index: 1, tracks: [
    { title: 'The whole night', duration: show.tape.reduce((a, b) => a + b, 0) + 1, mp3_url: 'https://archive.org/download/test/whole.mp3', track_position: 1 }] }] }] });
  await r.check('P5-drifted-tape', 'A tape that does not match the baked lengths streams in order and says so, without denying the lengths on the page', async () => {
    const t = await tapeNight(false, oneBigTrack);
    try {
      assert(t.show.timed > 0, 'the night under test has no lengths');
      await t.page.locator('#one-show .aud-start').click();
      await barReady(t.page);
      const open = await transport(t.page);
      assert(open.src === 'https://archive.org/download/test/whole.mp3', 'started on ' + open.src);
      assert(/^Streaming from archive\.org, in order\./.test(open.status) && /does not match the lengths/.test(open.status),
        'status reads ' + JSON.stringify(open.status));
      assert(!/no track lengths/.test(open.status), 'the status denies lengths the page is showing: ' + JSON.stringify(open.status));
      const info = await t.page.locator('#one-show .inv-info').innerText();
      assert(info.includes('on tape'), 'the page stopped showing its lengths: ' + info);
      await t.page.locator('#one-show .arc-svg circle.node[data-k="2"]').dispatchEvent('click');
      await sleep(400);
      assert((await transport(t.page)).src === open.src, 'a song on the arcs moved a tape that does not match');
      return 'in order, lengths still shown';
    } finally { await t.ctx.close(); }
  });
  await ab.close();
}
// ---------- The player bar: a kept place, Continue, and the foot of every page ----------
// A place an earlier visit kept: song 4 of a night with every song on tape, 40 seconds in. tapeFixture puts a filler
// track first, so song k is tape track k + 1.
async function keepPlace(page) {
  const i = await wholeTape(page);
  const kept = await page.evaluate((ix) => {
    const D = window.__hub.ctx().data, s = D.shows[ix];
    localStorage.setItem('long-segue:player', JSON.stringify({ key: D.showKey[ix], source: s.source, j: 5, at: 40, k: 4, queue: [] }));
    return { i: ix, date: s.date, source: s.source, tape: s.tracks.map((t) => t.tapeSecs), song: D.songs[s.tracks[4].song].title };
  }, i);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  return kept;
}
{
  const ab = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const { page, ctx, log } = await open('/', { browser: ab });
  const kept = await keepPlace(page);
  await r.check('PB-reload', 'Reload starts nothing: a kept place is a Continue button, and walking every page asks the tape hosts for nothing', async () => {
    const got = await bar(page);
    assert(got.shown && got.state === 'saved' && !got.playing, 'the kept place is not offered as it should be: ' + JSON.stringify(got));
    assert(got.song === kept.song && got.clock === '0:40 in', `the bar reads ${JSON.stringify(got.song)} ${JSON.stringify(got.clock)}`);
    assert((await page.locator('.pb-toggle').innerText()).trim() === `Continue ${kept.date}` && got.toggle.startsWith(`Continue ${kept.date}, the show you were playing`), 'the button does not name the kept night: ' + got.toggle);
    for (const id of PAGES()) { await go(page, id); await sleep(150); }
    const early = tapeAsked(log);
    assert(!early.length, 'the tape was asked for before Continue: ' + early.map((q) => q.url).join(', '));
    const still = await bar(page);
    assert(still.state === 'saved' && !still.playing, 'the player moved by itself: ' + JSON.stringify(still));
    return `Continue ${kept.song}, 0:40 in; nothing asked for across ${PAGES().length} pages`;
  });
  await r.check('A7-bar', 'The bar’s Continue reaches exactly api.relisten.net and archive.org, after the press and not before, from where it stopped', async () => {
    await page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tapeFixture(kept)) }));
    await page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio(90) }));
    assert(!tapeAsked(log).length, 'the tape loaded before the press');
    await page.locator('.pb-toggle').click();
    await barReady(page);
    const got = await bar(page);
    assert(got.j === 5 && got.k === 4 && got.src === 'https://archive.org/download/test/t4.mp3#t=40.00', 'continued at ' + JSON.stringify(got));
    const asked = tapeAsked(log).filter((q) => RELISTEN.test(q.url)).map((q) => q.url);
    assert(asked.length === 1 && asked[0] === 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/' + kept.date, 'asked relisten for ' + asked.join(', '));
    assert(log.requests.some((q) => q.url === 'https://archive.org/download/test/t4.mp3'), 'the kept song was never requested');
    const other = outside(log, base, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${got.song} from 0:40, ${asked.length} relisten call`;
  });
  await r.check('PB-night-ends', 'A night played to its end keeps no place, even when the reader then leaves the page', async () => {
    const tracks = tapeFixture(kept).sources[0].sets[0].tracks;
    const start = tracks.slice(0, -1).reduce((n, t) => n + t.duration, 0);
    const lastUrl = tracks[tracks.length - 1].mp3_url;
    await page.route(new RegExp('^' + lastUrl.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '$'),
      (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio(2) }));
    await page.evaluate((s) => window.HUB.player.seek(s), start);
    await page.waitForFunction(() => localStorage.getItem('long-segue:player') === '' && !window.HUB.player.state().playing, null, { timeout: 10000 });
    await page.evaluate(() => { dispatchEvent(new Event('pagehide')); });
    const kept2 = await page.evaluate(() => localStorage.getItem('long-segue:player'));
    assert(kept2 === '', 'leaving the page kept a place at the end of the night: ' + kept2);
    return 'no place kept after the last track ended';
  });
  await ctx.close();
  await ab.close();
}
for (const [label, opts] of [['desk', {}], ['phone', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true }]]) {
  const { page, ctx } = await open('/', opts);
  await keepPlace(page);
  await r.check('PB-credit ' + label, `At ${label} width the bar never covers the data credit or the feedback button, at the foot of any page`, async () => {
    const covered = [];
    for (const id of PAGES()) {
      await go(page, id);
      await sleep(200);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await sleep(150);
      const got = await page.evaluate(() => {
        const box = (q) => { const n = document.querySelector(q); return n ? n.getBoundingClientRect().toJSON() : null; };
        return { bar: box('.pb'), credit: box('.site-foot .data-credit'), fb: box('.fb-open'), vh: innerHeight };
      });
      if (!got.bar || !got.bar.height) { covered.push(`${id}: no bar`); continue; }
      if (got.credit.bottom > got.bar.top + 0.5 || got.credit.top < 0) covered.push(`${id}: credit ${Math.round(got.credit.top)}–${Math.round(got.credit.bottom)}, bar from ${Math.round(got.bar.top)}`);
      if (got.fb && got.fb.bottom > got.bar.top + 0.5) covered.push(`${id}: feedback button to ${Math.round(got.fb.bottom)}, bar from ${Math.round(got.bar.top)}`);
    }
    assert(!covered.length, covered.slice(0, 4).join('; '));
    return `${PAGES().length} pages`;
  });
  await ctx.close();
}

{
  const { page, ctx } = await open('/');
  await r.check('HN-first-press', 'With the opening night kept in the bar, Play this night pressed the moment the strip moves plays the night picked, on the first press', async () => {
    await page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"sources":[]}' }));
    const kept = await page.evaluate(() => {
      const D = window.__hub.ctx().data, s = D.shows.find((x) => x.date === document.querySelector('.night-date').textContent);
      localStorage.setItem('long-segue:player', JSON.stringify({ key: D.showKey[s.i], source: s.source, j: 1, at: 40, k: 1, queue: [] }));
      return { i: s.i, source: s.source };
    });
    assert(kept.source, 'the opening night has no tape to keep');
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    const got = await page.evaluate(() => {
      const nights = window.__hub.ctx().derived.countable(), at = nights.findLastIndex((s) => s.source && s.tracks.length), range = document.querySelector('.strip-range');
      const before = window.HUB.player.state();
      range.value = at;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.night-play').click();   // before the strip's next tick
      return { before: [before.state, before.show.i], want: nights[at].i, holds: window.HUB.player.state().show.i, drawn: document.querySelector('.night-date').textContent, date: nights[at].date };
    });
    assert(got.before[0] === 'saved' && got.before[1] === kept.i && got.want !== kept.i, 'the kept show was not in the bar: ' + JSON.stringify(got));
    assert(got.holds === got.want && got.drawn === got.date, 'the press went to another night: ' + JSON.stringify(got));
    return `${got.date}, not the kept night`;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/');
  // Night `date` and Play this night on the screen together, and a straight move of the mouse between two points.
  const spots = (date) => page.evaluate((d) => {
    const strip = document.querySelector('#home-strip');
    scrollTo(0, scrollY + strip.getBoundingClientRect().top - 60);
    const s = window.__hub.ctx().derived.countable().find((x) => x.date === d), at = window.__hub.strip().at(s.i), b = document.querySelector('.night-play').getBoundingClientRect();
    return { night: [at.x, at.y], play: [b.left + b.width / 2, b.top + b.height / 2] };
  }, date);
  const straight = async ([x0, y0], [x1, y1]) => {
    for (let i = 1; i <= 30; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 30, y0 + ((y1 - y0) * i) / 30);
  };
  const drawn = () => page.evaluate(() => document.querySelector('.night-date').textContent);
  const shows = (date) => page.waitForFunction((d) => document.querySelector('.night-date').textContent === d, date, { timeout: 5000 });
  await r.check('HN-strip-holds', 'The strip keeps the night clicked while the mouse goes straight from it to Play this night, which plays it; before a click, pointing only browses', async () => {
    await page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"sources":[]}' }));
    // 2026-12-20 on the full archive; the newest night with a tape on a smaller one.
    const date = await page.evaluate(() => { const taped = window.__hub.ctx().derived.countable().filter((s) => s.source && s.tracks.length);
      return (taped.find((s) => s.date === '2026-12-20') || taped.at(-1)).date; });
    const { night } = await spots(date);
    await page.mouse.move(...night);
    await shows(date);
    const { play } = await spots(date);
    await straight(night, play);
    await sleep(200);
    const browsed = await drawn();
    assert(browsed !== date, 'the path never crossed another night, so it proves nothing');
    await page.mouse.move(...night);
    await shows(date);
    await page.mouse.click(...night);
    await page.evaluate(() => { window.__passed = new Set(); const at = document.querySelector('.strip-range');
      document.querySelector('.strip-cv').addEventListener('pointermove', () => window.__passed.add(at.value)); });
    const to = (await spots(date)).play;
    await straight(night, to);
    const left = await drawn(), passed = await page.evaluate(() => window.__passed.size);
    assert(passed > 1, 'pointing at the strip no longer shows other nights after a click');
    assert(left === date, `off the strip the page shows ${left}, not ${date}`);
    await page.mouse.click(...to);
    const got = await page.evaluate(() => { const p = window.HUB.player.state(); return p.show && p.show.date; });
    assert(got === date, `the press went to ${got}, not ${date}`);
    return `${date} played; without the click the strip was left on ${browsed}`;
  });
  await r.check('HN-strip-holds-next', 'A night picked by keyboard or dealt takes the place of the one clicked, and leaving the strip goes back to it', async () => {
    const pass = async () => {
      const b = await page.locator('.strip-cv').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await sleep(200);
      const over = await drawn();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height + 40);
      return over;
    };
    await page.mouse.move(2, 2);
    await page.locator('.strip-range').focus();
    await page.keyboard.press('Home');
    const first = await page.evaluate(() => window.__hub.ctx().derived.countable()[0].date);
    await shows(first);
    assert((await pass()) !== first, 'the pointer showed no other night');
    assert((await drawn()) === first, `after the keyboard, leaving went to ${await drawn()}, not ${first}`);
    await page.evaluate(() => document.querySelector('.night-deal').click());
    const dealt = await drawn();
    await pass();
    assert((await drawn()) === dealt, `after a deal, leaving went to ${await drawn()}, not ${dealt}`);
    return `${first}, then ${dealt}`;
  });
  await ctx.close();
}
{
  const { page, ctx, log } = await open('/');
  const kept = await keepPlace(page);
  await r.check('HN-no-tape', 'Play this night pressed the moment the strip moves to a night with no tape leaves the kept show in the bar and asks for nothing', async () => {
    const taped = await page.evaluate(() => {
      const nights = window.__hub.ctx().derived.countable(), at = nights.findLastIndex((s) => s.source && s.tracks.length), range = document.querySelector('.strip-range');
      range.value = at;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      return nights[at].date;
    });
    await page.waitForFunction((date) => document.querySelector('.night-date').textContent === date, taped);
    const got = await page.evaluate(() => {
      const nights = window.__hub.ctx().derived.countable(), at = nights.findLastIndex((s) => !s.source), range = document.querySelector('.strip-range'), play = document.querySelector('.night-play');
      const look = () => { const { state, show } = window.HUB.player.state(); return { state, show: show && show.i, place: localStorage.getItem('long-segue:player') }; };
      const offered = !play.hidden, before = look();
      range.value = at;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      play.click();
      return { at, offered, before, after: look(), drawn: document.querySelector('.night-date').textContent, date: nights[at]?.date };
    });
    assert(got.at >= 0 && got.offered && got.before.state === 'saved' && got.before.show === kept.i, 'not set up: ' + JSON.stringify(got));
    assert(got.drawn === got.date, 'the strip’s night was not drawn: ' + JSON.stringify(got));
    await sleep(300);
    assert(JSON.stringify(got.after) === JSON.stringify(got.before), 'the kept show was disturbed: ' + JSON.stringify(got));
    assert(!tapeAsked(log).length, 'asked for a tape: ' + tapeAsked(log).map((q) => q.url).join(', '));
    return `${got.date} has no tape; ${kept.date} still kept`;
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const kept = await keepPlace(page);
  await r.check('PB-phone', 'On a phone Continue and its night’s date sit inside their button, clear of everything else in the bar, on every page and from 320 px', async () => {
    const bad = [];
    const look = () => page.evaluate(() => {
      const box = (n) => n.getBoundingClientRect(), b0 = document.querySelector('.pb-toggle'), b = box(b0), t = document.querySelector('.pb-go-t');
      const text = document.createRange(); text.selectNodeContents(t);
      const w = box(text), others = [...document.querySelectorAll('.pb-tr .icon-btn:not(.pb-toggle), .pb-text')].filter((n) => n.getClientRects().length).map(box);
      const ink = (n) => getComputedStyle(n).color;
      return { says: t.textContent, inked: ink(document.querySelector('.pb-go-date')) === ink(b0) && ink(b0) !== getComputedStyle(b0).backgroundColor, inside: w.left >= b.left && w.right <= b.right && w.top >= b.top && w.bottom <= b.bottom, tall: b.height, on: b.right <= innerWidth,
        over: others.filter((o) => o.left < b.right && o.right > b.left).length, song: box(document.querySelector('.pb-song')).width, wide: document.documentElement.scrollWidth > innerWidth };
    });
    const judge = (where, at) => { if (at.says !== `Continue ${kept.date}` || !at.inked || !at.inside || at.tall < 44 || !at.on || at.over || at.song < 60 || at.wide) bad.push(`${where}: ${JSON.stringify(at)}`); };
    for (const id of PAGES()) { await go(page, id); judge(id, await look()); }
    for (const width of [320, 360, 430, 640, 641]) { await page.setViewportSize({ width, height: 844 }); judge(width, await look()); }
    assert(!bad.length, bad.slice(0, 3).join('; '));
    return `${PAGES().length} pages`;
  });
  await ctx.close();
}

{
  const ab = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const { page, ctx, log } = await open('/', { browser: ab, viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const kept = await keepPlace(page);
  const place = () => page.evaluate(() => localStorage.getItem('long-segue:player'));
  let answers = false, loads = true;
  await page.route(RELISTEN, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answers ? tapeFixture(kept) : { sources: [] }) }));
  await page.route(ARCHIVE, (route) => (loads ? route.fulfill({ status: 200, contentType: 'audio/wav', body: silentAudio(90) }) : route.fulfill({ status: 503, body: '' })));
  await r.check('PB-close', 'Close on Continue takes the bar away, forgets the place for good and gives the page its room back, asking the tape hosts for nothing', async () => {
    await page.locator('.pb-close').tap();
    const got = await bar(page);
    assert(!got.shown && got.state === 'idle' && (await place()) === '', 'the bar is still there: ' + JSON.stringify(got) + (await place()));
    assert((await page.evaluate(() => document.documentElement.style.getPropertyValue('--player'))) === '0px', 'the page still keeps room for the bar');
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    assert(!(await bar(page)).shown, 'Continue came back after it was closed');
    assert(!tapeAsked(log).length, 'closing asked for a tape');
    return 'gone after a reload too';
  });
  await keepPlace(page);
  await r.check('PB-failed', 'On a phone a tape that failed says so in one line beside a 44 px link to relisten.net, in a bar no taller than 100 px that can be closed', async () => {
    await page.locator('.pb-toggle').tap();
    await page.waitForFunction(() => window.HUB.player.state().state === 'failed', null, { timeout: 10000 });
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 740 });
      const got = await page.evaluate(() => { const box = (q) => document.querySelector(q).getBoundingClientRect();
        return { bar: box('.pb').height, said: box('.pb-said').height, sayEnd: box('.pb-said').right, link: box('.pb-away').height, from: box('.pb-away').left, to: box('.pb-away').right }; });
      assert(got.bar <= 100 && got.said < 24 && got.link >= 44 && got.from >= got.sayEnd && got.to <= width, `${width}: ${JSON.stringify(got)}`);
    }
    assert((await page.locator('.pb-away').getAttribute('href')) === 'https://relisten.net/disco-biscuits/' + kept.date.replace(/-/g, '/'), 'the link goes elsewhere');
    await page.locator('.pb-close').tap();
    assert(!(await bar(page)).shown && (await place()) === '', 'the failed tape did not close');
    return 'one line, closed';
  });
  await page.setViewportSize({ width: 360, height: 740 });
  answers = true;
  await keepPlace(page);
  await r.check('PB-track-failed', 'On a phone a track that will not load keeps its place and leaves a bar no taller than 100 px, nothing overlapping, where Play tries it again, the arrows still move and Close forgets it', async () => {
    loads = false;
    const failed = () => page.locator('.pb-note').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('.pb-toggle').tap();
    await failed();
    await sleep(200);
    const at = JSON.parse(await place());
    assert(at.j === 5 && at.at === 40, 'the place kept is ' + JSON.stringify(at));
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 740 });
      const got = await page.evaluate(() => { const box = (n) => n.getBoundingClientRect(), one = (q) => box(document.querySelector(q));
        const buttons = [...document.querySelectorAll('.pb-tr .icon-btn')].map(box), row = [one('.pb-text'), ...buttons];
        return { bar: one('.pb').height, buttons: buttons.filter((x) => x.width >= 40 && x.height >= 44).length, end: row.at(-1).right, text: row[0].width,
          over: row.slice(1).filter((x, n) => x.left < row[n].right).length, said: one('.pb-said').height, sayEnd: one('.pb-said').right,
          link: one('.pb-away .link').left, linkEnd: one('.pb-away .link').right, tall: one('.pb-away').height }; });
      assert(got.bar <= 100 && got.buttons === 4 && got.end <= width && got.text >= 60 && !got.over && got.said < 24 && got.link >= got.sayEnd && got.linkEnd <= width && got.tall >= 44,
        `${width}: ${JSON.stringify(got)}`);
    }
    assert((await bar(page)).toggle === 'Play', 'the button reads ' + (await bar(page)).toggle);
    loads = true;
    await page.locator('.pb-toggle').tap();
    await page.waitForFunction(() => window.HUB.player.state().playing && window.HUB.player.state().at > 0 && document.querySelector('.pb-note').hidden, null, { timeout: 10000 });
    const again = await bar(page);
    assert(again.src === 'https://archive.org/download/test/t4.mp3#t=40.00', 'Play tried ' + again.src);
    assert(!(await page.locator('.pb-close').isVisible()), 'a playing tape offers Close');
    loads = false;
    await page.locator('.pb button[aria-label="Next track"]').tap();
    await failed();
    assert((await bar(page)).j === 6, 'Next went to track ' + (await bar(page)).j);
    await page.locator('.pb-close').tap();
    await sleep(200);
    const gone = await bar(page);
    assert(!gone.shown && gone.state === 'idle' && gone.src === null && (await place()) === '', 'the bar did not close: ' + JSON.stringify(gone) + (await place()));
    return 'tried again from 0:40, then closed';
  });
  loads = true;
  await page.setViewportSize({ width: 360, height: 740 });
  await keepPlace(page);
  await r.check('PB-seek', 'On a phone the seek line is 44 px tall with a handle and the clock; a drag reads out the song and time under it, and only letting go moves the tape', async () => {
    await page.locator('.pb-toggle').tap();
    await page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
    const box = (q) => page.locator(q).boundingBox();
    const line = await box('.pb-segs'), head = await box('.pb-head'), seek = await box('.pb-seek'), clock = await box('.pb-clock');
    assert(seek.height >= 44 && head.width >= 12 && head.height >= 12 && clock && clock.height > 0, JSON.stringify({ seek, head, clock }));
    assert(!(await page.locator('.pb-close').isVisible()), 'a playing tape offers Close');
    assert(await page.locator('.pb-where').evaluate((n) => /^\d{4}-\d\d-\d\d · /.test(n.innerText) && !/Set|Encore/.test(n.innerText)), 'the second line reads ' + (await page.locator('.pb-where').innerText()));
    const read = () => page.evaluate(() => { const p = window.HUB.player.state(); return { j: p.j, song: document.querySelector('.pb-song').textContent, clock: document.querySelector('.pb-clock').textContent }; });
    // The night's tape as tapeFixture lays it out, and the track two thirds of the way along it.
    const tracks = tapeFixture(kept).sources[0].sets[0].tracks, total = tracks.reduce((n, t) => n + t.duration, 0);
    let want = 0;
    for (let at = tracks[0].duration; at < total * 2 / 3; at += tracks[want].duration) want++;
    const name = await page.evaluate(([i, k]) => { const D = window.__hub.ctx().data; return D.songs[D.shows[i].tracks[k].song].title; }, [kept.i, want - 1]);
    const cdp = await ctx.newCDPSession(page), x0 = head.x + head.width / 2, x1 = line.x + line.width * 2 / 3, y = seek.y + 10;
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const before = await read();
    await touch('touchStart', x0);
    for (let n = 1; n <= 8; n++) await touch('touchMove', x0 + (x1 - x0) * n / 8);
    const during = await read();
    assert(during.j === before.j && before.j === 5, `the drag moved the tape: ${JSON.stringify([before, during])}`);
    assert(during.song === name && during.clock !== before.clock, `the drag reads ${JSON.stringify(during)}, wanted ${name}`);
    await touch('touchEnd');
    await page.waitForFunction((j) => window.HUB.player.state().j === j, want, { timeout: 5000 });
    const skipped = log.requests.filter((q) => ARCHIVE.test(q.url)).map((q) => +(/\/t(\d+)\.mp3/.exec(q.url) || [])[1]).filter((k) => k > 5 && k < want - 1);
    assert(!skipped.length, 'songs passed over were loaded: ' + skipped.join(', '));
    return `track ${before.j} to ${want}, ${name}`;
  });
  await ctx.close();
  await ab.close();
}

// ---------- Record book: every board ranks, says what it ranks, and opens the night ----------
{
  const { page, ctx, log } = await open('/');
  const boards = async () => page.locator('#record-book .pick option').evaluateAll((os) => os.map((o) => o.value));
  const pickBoard = async (id) => {
    await page.selectOption('#record-book .pick', id);
    await sleep(200);
  };
  // Whether the reader sees the board's more button, judged with the skeleton's [hidden] rule taken away
  // so the page's own CSS has to do the hiding.
  const moreShown = () => page.evaluate(() => {
    const skeleton = [...document.head.querySelectorAll('style')];
    skeleton.forEach((n) => n.remove());
    const shown = getComputedStyle(document.querySelector('#record-book .rec-more')).display !== 'none';
    skeleton.forEach((n) => document.head.append(n));
    return shown;
  });
  await r.check('P6-boards', 'Every board ranks its rows, says what it ranks, and its first row opens that night', async () => {
    await go(page, 'record-book');
    await sleep(300);
    const ids = await boards();
    assert(ids.length === 12, 'the picker offers ' + ids.length + ' boards: ' + ids.join(', '));
    const seen = [];
    for (const id of ids) {
      await go(page, 'record-book');
      await sleep(200);
      await pickBoard(id);
      const at = await page.evaluate(() => {
        const v = window.__hub.view('record-book'), top = v.rows[0];
        return { board: v.board.id, note: document.querySelector('#record-book .rec-note').textContent,
          drawn: document.querySelectorAll('#record-book .rec-row').length, total: v.rows.length,
          ranks: [...document.querySelectorAll('#record-book .rec-row .rk')].map((x) => +x.textContent.replace(/,/g, '')),
          cells: [...document.querySelectorAll('#record-book .rec-row')].map((b) => [...b.children].map((c) => c.textContent)),
          want: { date: top.show.date, i: top.show.i, k: top.k, lead: top.lead, value: top.value } };
      });
      assert(at.board === id, `the picker chose ${id} and the view shows ${at.board}`);
      assert(at.note.split(/\s+/).length > 8 && !/undefined|NaN|null/.test(at.note), `${id} note: ${JSON.stringify(at.note)}`);
      assert(at.drawn > 0 && at.drawn <= at.total, `${id} drew ${at.drawn} of ${at.total} rows`);
      assert(at.ranks.every((n, k) => n === k + 1), `${id} ranks read ${at.ranks.join(', ')}`);
      assert(at.cells.every((row) => row.length === 4 && row.every((c) => c.trim() && !/undefined|NaN/.test(c))),
        `${id} has an empty cell: ${JSON.stringify(at.cells[0])}`);
      await page.locator('#record-book .rec-row').first().click();
      await sleep(600);
      const got = await page.evaluate(() => ({ view: window.__hub.active(), show: window.__hub.state().show,
        cursor: window.__hub.state().cursor, drawn: window.__hub.view('one-show')?.cursor }));
      // A record about a whole night names no song (k -1), so there the playhead opens at rest;
      // a record about a night's first song puts it on that song.
      const drawn = at.want.k >= 0 ? at.want.k : -1;
      assert(got.view === 'one-show' && got.show === at.want.i && got.cursor === Math.max(0, at.want.k) && got.drawn === drawn,
        `${id}: clicking ${at.want.lead} (${at.want.date}) gave ${JSON.stringify(got)}, wanted show ${at.want.i} cursor ${at.want.k}`);
      seen.push(`${id} ${at.want.value}`);
    }
    return seen.join('; ');
  });
  await r.check('P6-rules', 'The boards keep the rules: strict sandwiches, timed nights, complete setlists, no vehicles', async () => {
    await go(page, 'record-book');
    await sleep(200);
    const got = await page.evaluate(() => {
      const { data, derived } = window.__hub.ctx(), R = derived.records, c = R.counts();
      // The strict rule, recounted off the raw tracks rather than through the selector.
      let strict = 0;
      const shows = new Set();
      for (const s of derived.setlists()) {
        for (let k = 0; k + 2 < s.tracks.length; k++) {
          const [a, b, d] = [s.tracks[k], s.tracks[k + 1], s.tracks[k + 2]];
          if (a.song === d.song && a.song !== b.song && derived.segueAt(s, k) && derived.segueAt(s, k + 1)) { strict++; shows.add(s.i); }
        }
      }
      const nights = derived.countable().filter((s) => s.tracks.length);
      const sets = (s) => new Set(s.tracks.map((t) => t.set)).size;
      const run = R.longestRuns(false)[0], big = R.biggestSandwiches()[0], most = R.mostSongs()[0];
      return { strict, strictShows: shows.size, counts: c,
        timed: nights.filter((s) => s.timed === s.tracks.length).length,
        complete: nights.filter((s) => sets(s) >= 2).length,
        run: { n: run.n, inOneSet: run.show.tracks.slice(run.from, run.to + 1).every((t) => t.set === run.set) },
        big: { fill: big.fill, date: big.show.date }, most: { n: most.tracks.length, date: most.date },
        vehicles: R.longestVersions().filter((x) => R.isVehicle(x.song)).length,
        versions: new Set(data.shows.flatMap((s) => s.tracks.filter((t) => t.secs && !R.isVehicle(t.song)).map((t) => t.song))).size,
        versionsAreOnePerSong: new Set(R.longestVersions().map((x) => x.song)).size === R.longestVersions().length,
        oneOffs: data.songs.filter((x, i) => x.timesPlayed === 1 && !R.isVehicle(i)).length, oneOffsOffBy: R.oneOffs().filter((x) => data.songs[x.song].timesPlayed !== 1).length,
        oneOffsUncounted: R.oneOffs().filter((x) => !x.show.countable).length,
        songBoardVehicles: R.oneOffs().filter((x) => R.isVehicle(x.song)).length
          + R.debutNights().reduce((n, x) => n + x.songs.filter((song) => R.isVehicle(song)).length, 0)
          + R.biggestSandwiches().filter((x) => R.isVehicle(x.bread)).length
          + R.rarestSandwiches().filter((x) => R.isVehicle(x.bread)).length,
        fewestSets: Math.min(...R.fewestSongs().map((s) => sets(s))) };
    });
    assert(got.strict >= 1231 && got.strictShows >= 849, `strict A > B > A: ${got.strict} in ${got.strictShows} shows`);
    assert(got.counts.sandwiches === got.strict && got.counts.sandwichShows === got.strictShows,
      'the headline count is not the strict count: ' + JSON.stringify(got.counts));
    assert(got.counts.nested > got.strict, 'the chain-wide count should be the wider one: ' + JSON.stringify(got.counts));
    assert(got.counts.timedNights === got.timed && got.timed >= 1500, `fully timed nights: ${got.timed}`);
    assert(got.counts.complete === got.complete && got.complete >= 1513, `complete setlists: ${got.complete}`);
    assert(got.fewestSets >= 2, 'a partial setlist reached Fewest songs');
    assert(got.run.n === 15 && got.run.inOneSet, 'longest run: ' + JSON.stringify(got.run));
    assert(got.big.fill === 12 && got.big.date === '1999-05-11', 'biggest sandwich: ' + JSON.stringify(got.big));
    assert(got.most.n === 28 && got.most.date === '2003-12-31', 'most songs: ' + JSON.stringify(got.most));
    assert(!got.vehicles && got.versionsAreOnePerSong && got.counts.versions === got.versions,
      `Longest versions: ${got.counts.versions} rows for ${got.versions} timed songs, ${got.vehicles} vehicles`);
    assert(!got.oneOffsOffBy && !got.oneOffsUncounted && got.counts.oneOffs === got.oneOffs,
      `one-offs: ${got.counts.oneOffs}, ${got.oneOffsOffBy} disagree with the play count, ${got.oneOffsUncounted} on an uncounted date`);
    assert(!got.songBoardVehicles, `${got.songBoardVehicles} jam vehicles on the song boards`);
    return `${got.strict} strict sandwiches, ${got.timed} timed nights, ${got.complete} complete setlists, ${got.counts.oneOffs} one-offs`;
  });
  await r.check('P6-find', 'Longest versions filters by song and keeps each row’s place on the whole board', async () => {
    await go(page, 'record-book');
    await sleep(200);
    await pickBoard('versions');
    const want = await page.evaluate(() => {
      const v = window.__hub.view('record-book'), row = v.rows[4];
      return { lead: row.lead, rank: row.rank };
    });
    await page.locator('#record-book .rec-find').fill(want.lead);
    await sleep(250);
    const got = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#record-book .rec-row')]
      .map((b) => [b.querySelector('.rk').textContent, b.querySelector('.rl').textContent]) }));
    assert(got.rows.length >= 1 && got.rows.every(([, lead]) => lead === want.lead), 'filtered to ' + JSON.stringify(got.rows));
    assert(got.rows[0][0] === String(want.rank), `the filtered row reads rank ${got.rows[0][0]}, its place on the board is ${want.rank}`);
    assert(!(await moreShown()), `a filtered list of ${got.rows.length} rows still offers to show more`);
    await page.locator('#record-book .rec-find').fill('zzzznotasong');
    await sleep(250);
    const none = await page.evaluate(() => ({ rows: document.querySelectorAll('#record-book .rec-row').length,
      said: document.querySelector('#record-book .rec-empty').textContent }));
    assert(!none.rows && none.said.length > 10, 'a search that matches nothing says: ' + JSON.stringify(none));
    assert(!(await moreShown()), 'a search that matches nothing still offers to show more rows');
    return `${want.lead} keeps rank ${want.rank}`;
  });
  await r.check('P6-depth', 'A board that holds thousands of rows still draws a readable top of the list', async () => {
    await go(page, 'record-book');
    await sleep(200);
    await pickBoard('takes');
    const whole = await page.evaluate(() => window.__hub.ctx().derived.records.longestTakes(false).length);
    assert(whole > 1000, 'the takes board holds only ' + whole + ' rows, so the cap cannot be checked');
    const before = await page.locator('#record-book .rec-row').count();
    const label = await page.locator('#record-book .rec-more').textContent();
    assert(await moreShown(), 'the capped board does not offer its top rows');
    await page.locator('#record-book .rec-more').click();
    await sleep(300);
    const after = await page.evaluate(() => ({ rows: document.querySelectorAll('#record-book .rec-row').length,
      ranked: [...document.querySelectorAll('#record-book .rec-row .rk')].every((x, k) => +x.textContent.replace(/,/g, '') === k + 1) }));
    after.more = await moreShown();
    assert(before === 12 && after.rows === 150 && !after.more && after.ranked,
      `drew ${before} then ${after.rows} of ${whole}, more button ${after.more}`);
    assert(/top/.test(label), 'the button reads ' + JSON.stringify(label) + ' on a board it cannot show whole');
    return `${before} of ${whole}, then ${after.rows}`;
  });
  await r.check('P6-no-loads', 'The record book loads nothing from outside', async () => {
    const other = outside(log, base);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    const local = log.requests.filter((q) => q.url.startsWith(base)).map((q) => q.url.slice(base.length));
    assert(local.every((u) => u === '/' || u === '/data.json' || /^\/api\/game\/sixer(\?run=sixer-2026)?$/.test(u)), 'local: ' + local.join(', '));
  });
  await ctx.close();
}

// ---------- Wayfinding: the top bar names where the reader is, and the notes on the data are reachable ----------
{
  const { page, ctx } = await open('/', { reducedMotion: 'reduce' });
  await r.check('W1', 'The top bar names the open view and offers the way back; on the home screen it shows neither', async () => {
    const bar = () => page.evaluate(() => ({ back: !document.querySelector('.deck-back').hidden, here: document.querySelector('.deck-here').textContent,
      title: document.title, page: document.body.dataset.page }));
    const home = await bar();
    assert(!home.back && home.here === '' && home.page === 'home', 'home: ' + JSON.stringify(home));
    await go(page, 'one-show');
    const view = await bar();
    assert(view.back && view.here === 'Dissect a show' && view.page === 'view', 'view: ' + JSON.stringify(view));
    await page.locator('.deck .wordmark').click();
    await sleep(200);
    assert((await hub(page, () => window.__hub.page())) === 'home', 'the wordmark did not go home');
    return view.here;
  });
  await r.check('W3', 'The notes on the data are grouped, hold every note, and open from the top bar with the heading focused', async () => {
    await page.locator('.deck-about').click();
    await sleep(200);
    const at = await page.evaluate(() => {
      const about = document.getElementById('about');
      const deck = document.querySelector('.deck').getBoundingClientRect();
      const h = about.querySelector('h1').getBoundingClientRect();
      return { groups: [...about.querySelectorAll('.about-group h2')].map((x) => x.textContent), notes: about.querySelectorAll('.about-group li').length,
        clear: h.top >= deck.bottom && h.bottom <= innerHeight, focus: document.activeElement === about.querySelector('h1'),
        alone: document.getElementById('top').hidden && document.getElementById('main').hidden, hash: location.hash };
    });
    assert(at.groups.length === 6, 'groups: ' + at.groups.join(', '));
    assert(at.notes === 26, at.notes + ' notes, expected 26');
    assert(!at.groups.includes('Visits and errors'), 'the notes claim visits or error reporting with neither configured: ' + at.groups.join(', '));
    assert(at.clear, 'the heading is hidden under the top bar or below the fold');
    assert(at.focus, 'focus did not land on the heading');
    assert(at.alone && at.hash === '#about', 'the notes are not a page of their own: ' + JSON.stringify(at));
    return at.groups.join(' / ');
  });
  await r.check('W3-counts', 'The dates-listed vs shows-counted note reconciles the archive and the page in one place, from exported numbers', async () => {
    const at = await page.evaluate(() => {
      const about = document.getElementById('about');
      const note = [...about.querySelectorAll('.about-group li')].find((li) => li.textContent.includes('discobiscuits.net lists'));
      const { data, derived } = window.__hub.ctx();
      return { text: note ? note.textContent : '', rows: data.counts.rows, shows: derived.totals().shows,
        cancelled: data.counts.cancelled, other: data.counts.other };
    });
    const { rows, counted, cancelled, other, bare } = TOTAL;
    assert(at.rows === rows && at.shows === counted && at.cancelled === cancelled && at.other === other, JSON.stringify(at));
    assert(at.text.includes(`${commas(rows)} dates`) && at.text.includes(`${commas(counted)} shows`) && at.text.includes(`${rows - counted} dates`)
      && at.text.includes(`${cancelled} shows that were cancelled`) && at.text.includes(`${other} that were not public concerts`)
      && at.text.includes(`${bare} of the ${commas(counted)} shows have no setlist`), 'the note: ' + at.text);
    return at.text;
  });
  await r.check('W3-rings', 'The notes open on the tree rings: every night drawn on its year’s ring, the drummer changes stepping across 2005 and 2025', async () => {
    const at = await page.evaluate(() => {
      const about = document.getElementById('about'), cv = about.querySelector('.tree-rings-figure canvas.tree-rings');
      if (!cv) return null;
      const { data, derived } = window.__hub.ctx();
      const L = window.HUB.treeRings.layout(data.shows, derived.range(), derived.eras(), cv.clientWidth);
      const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let painted = 0;
      for (let k = 3; k < px.length; k += 4) if (px[k]) painted++;
      return { w: cv.clientWidth, room: about.clientWidth, label: cv.getAttribute('aria-label'), ticks: L.ticks.length, shows: data.shows.length,
        steps: L.steps.map((s) => s.date), painted, before: cv.compareDocumentPosition(about.querySelector('.about-groups')) & Node.DOCUMENT_POSITION_FOLLOWING };
    });
    assert(at, 'no tree rings on the notes on the data');
    assert(at.w > 0 && at.w <= 560 && at.w <= at.room, 'the rings do not fit the page: ' + JSON.stringify(at));
    assert(at.painted > 1000, 'the rings canvas is blank: ' + at.painted + ' painted pixels');
    assert(at.ticks === at.shows, `${at.ticks} ticks for ${at.shows} nights`);
    assert(at.steps.join() === '2005-09-13,2025-10-31', 'drummer changes: ' + at.steps.join());
    assert(/as rings/.test(at.label || ''), 'the rings are not labelled: ' + at.label);
    assert(at.before, 'the rings are not above the notes');
    const size = page.viewportSize();
    await page.setViewportSize({ width: 390, height: size.height });
    await sleep(400);
    const narrow = await page.evaluate(() => {
      const about = document.getElementById('about'), cv = about.querySelector('.tree-rings-figure canvas.tree-rings');
      return { w: cv.clientWidth, room: about.clientWidth, scroll: document.documentElement.scrollWidth, view: window.innerWidth };
    });
    await page.setViewportSize(size);
    assert(narrow.w < at.w && narrow.w <= narrow.room, 'the rings did not shrink with the window: ' + JSON.stringify(narrow));
    assert(narrow.scroll <= narrow.view, 'the narrowed notes scroll sideways: ' + JSON.stringify(narrow));
    return `${at.ticks} nights at ${at.w}px, ${narrow.w}px when narrowed`;
  });
  await r.check('W4', '#about is a deep link to the notes on the data, and its link back goes home', async () => {
    await go(page, 'home');
    await page.evaluate(() => { location.hash = 'about'; });
    await sleep(300);
    assert((await hub(page, () => window.__hub.page())) === 'about', '#about did not open the notes');
    await page.locator('#about .about-end a').click();
    await sleep(200);
    assert((await hub(page, () => window.__hub.page())) === 'home', 'Home did not go home');
  });
  await r.check('DD1', 'The data dictionary opens from the top bar and the footer, heading focused, every term defined and the buttons’ words among them', async () => {
    for (const link of ['.deck-dictionary', '.dictionary-link']) {
      await go(page, 'home');
      await page.locator(link).click();
      await sleep(200);
      const at = await page.evaluate(() => {
        const d = document.getElementById('dictionary');
        return { focus: document.activeElement === d.querySelector('h1'), hash: location.hash, title: document.title, here: document.querySelector('.deck-here').textContent,
          alone: ['top', 'main', 'about', 'whats-new'].every((id) => document.getElementById(id).hidden) && !d.hidden };
      });
      assert(at.focus && at.alone && at.hash === '#dictionary' && at.here === 'Data dictionary' && /^Data dictionary/.test(at.title), `${link}: ${JSON.stringify(at)}`);
    }
    const { terms, gaps, bad } = await page.evaluate(() => {
      const terms = [...document.querySelectorAll('#dictionary dt')].map((t) => [t.textContent, t.nextElementSibling?.textContent || '']);
      return { terms, gaps: Object.values(HUB.GLOSSARY).filter((g) => !terms.some(([t, d]) => t === g.label && d.startsWith(g.text))).map((g) => g.label),
        bad: terms.filter(([, d]) => d.length < 20 || /undefined|NaN|null|\[object/.test(d)).map(([t]) => t) };
    });
    assert(!gaps.length, 'not in the words of their buttons: ' + gaps.join(', '));
    assert(!bad.length, 'badly defined: ' + bad.join(', '));
    assert(new Set(terms.map(([t]) => t)).size === terms.length, 'a term is defined twice');
    const missing = ['reprise', 'segue', 'bust-out', 'all-timer', 'setlist rarity', 'drummer era', 'show fingerprint', 'song fingerprint', 'look-alikes', 'lock', 'squares',
      'longest dark', 'hottest weekday', 'rock opera nights']
      .filter((t) => !terms.some(([x]) => x === t));
    assert(!missing.length, 'no entry for ' + missing.join(', '));
    return `${terms.length} terms`;
  });
  await r.check('DD2', 'On a phone the dictionary is one tap away: in the top bar on the home screen, in the footer everywhere', async () => {
    const size = page.viewportSize();
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 812 });
      for (const [id, bar] of [['home', true], ['every-show', false]]) {
        await go(page, id);
        const at = await page.evaluate(() => ({ bar: document.querySelector('.deck-dictionary').getClientRects().length > 0,
          foot: document.querySelector('.dictionary-link').getClientRects().length > 0, wide: document.documentElement.scrollWidth > innerWidth }));
        assert(at.bar === bar && at.foot && !at.wide, `${id} at ${width}: ${JSON.stringify(at)}`);
      }
    }
    await page.setViewportSize(size);
  });
  await ctx.close();
}
{
  // The bar at its fullest: the Release notes dot showing and "Motion: off", the longer of that button's two words.
  const { page, ctx } = await open('/', { reducedMotion: 'reduce' });
  await page.evaluate(() => localStorage.removeItem('long-segue:seen'));
  await r.check('DD3', 'Off the home screen the top bar’s Dictionary link shows only where the page’s name is whole; home and the footer keep theirs at every width', async () => {
    const bad = [];
    for (const id of PAGES().filter((p) => p !== 'whats-new')) {
      await go(page, id);
      for (const width of [701, 820, 821, 861, 900, 960, 961, 1000, 1100, 1101, 1160, 1200, 1280, 1290, 1291, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        const at = await page.evaluate(() => {
          const shows = (s) => document.querySelector(s).getClientRects().length > 0, here = document.querySelector('.deck-here');
          return { dot: shows('.deck-whats-new .dot'), bar: shows('.deck-dictionary'), foot: shows('.dictionary-link'),
            whole: here.clientWidth > 0 && here.scrollWidth <= here.clientWidth, wide: document.documentElement.scrollWidth > innerWidth };
        });
        const ok = at.dot && at.foot && !at.wide && at.bar === (id === 'home' || width > 1290) && (id === 'home' || !at.bar || at.whole || id === CUT_SHORT);
        if (!ok) bad.push(`${id} at ${width}: ${JSON.stringify(at)}`);
      }
    }
    assert(!bad.length, bad.join('; '));
    return `${PAGES().length - 1} pages`;
  });
  await r.check('DD4', 'On a phone’s home screen About and Dictionary read as two links with the Release notes dot showing, and the fullest bar still fits from 320 px', async () => {
    await go(page, 'home');
    const bad = [], gaps = [];
    for (const width of [320, 340, 341, 360, 374, 375, 380, 381, 390, 412, 430, 520, 521, 600, 700, 701]) {
      await page.setViewportSize({ width, height: 812 });
      const at = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const all = [...document.querySelectorAll('.deck a, .deck button')].filter((n) => n.getClientRects().length)
          .map((n) => ({ name: n.className, rc: n.getBoundingClientRect() })).sort((a, b) => a.rc.left - b.rc.left);
        return { dot: document.querySelector('.deck-whats-new .dot').getClientRects().length > 0, motion: document.querySelector('.motion-btn').textContent,
          gap: box('.deck-dictionary').left - box('.deck-about').right,
          over: all.slice(1).filter((x, i) => x.rc.left < all[i].rc.right - 0.5).map((x) => x.name),
          spill: all.filter((x) => x.rc.left < 0 || x.rc.right > innerWidth).map((x) => x.name), wide: document.documentElement.scrollWidth > innerWidth };
      });
      gaps.push(at.gap);
      if (!at.dot || at.motion !== 'Motion: off' || at.gap < 9.5 || at.over.length || at.spill.length || at.wide) bad.push(`${width}: ${JSON.stringify(at)}`);
    }
    assert(!bad.length, bad.join('; '));
    return `${Math.min(...gaps).toFixed(1)}px apart at the least`;
  });
  await r.check('DD4-view', 'In a view on a phone nothing in the fullest top bar overlaps, from 320 px', async () => {
    await go(page, 'every-show');
    const bad = [];
    for (const width of [320, 340, 341, 360, 374, 375, 389, 390, 412, 430, 520, 521, 600, 601, 700]) {
      await page.setViewportSize({ width, height: 812 });
      const over = await page.evaluate(() => {
        const all = [...document.querySelectorAll('.deck a, .deck button, .deck-jump')].filter((n) => n.getClientRects().length)
          .map((n) => ({ name: n.className, rc: n.getBoundingClientRect() })).sort((a, b) => a.rc.left - b.rc.left);
        return all.slice(1).filter((x, i) => x.rc.left < all[i].rc.right - 0.5).map((x) => x.name);
      });
      if (over.length) bad.push(`${width}: ${over}`);
    }
    assert(!bad.length, bad.join('; '));
  });
  await r.check('DD5', 'On a phone, and just above one, the open search box and its results sit wholly on the screen, on the home screen and in a view, however full the bar is', async () => {
    const bad = [];
    for (const id of ['home', 'every-show']) {
      await go(page, id);
      for (const width of [320, 360, 375, 390, 412, 430, 520, 600, 700, 701, 720]) {
        await page.setViewportSize({ width, height: 812 });
        await page.locator(width > 700 ? '.search-input' : '.search-toggle').click();
        await page.keyboard.type('a');
        await page.locator('.search-option').first().waitFor({ timeout: 5000 });
        const at = await page.evaluate(() => {
          const input = document.querySelector('.search-input'), rc = input.getBoundingClientRect(), list = document.querySelector('.search-listbox').getBoundingClientRect();
          const inside = (x) => x.width > 0 && x.left >= 0 && x.right <= innerWidth && x.top >= 0 && x.bottom <= innerHeight;
          return { box: inside(rc), list: inside(list), typed: input.value, clear: document.elementFromPoint(rc.left + 4, rc.top + rc.height / 2) === input,
            from: [rc.left, list.left].map(Math.round), wide: document.documentElement.scrollWidth > innerWidth };
        });
        if (!at.box || !at.list || !at.clear || at.typed !== 'a' || at.wide) bad.push(`${id} at ${width}: ${JSON.stringify(at)}`);
        await page.locator('.search-input').fill('');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.search').classList.contains('open'), null, { timeout: 5000 });
      }
    }
    assert(!bad.length, bad.join('; '));
  });
  await ctx.close();
}
{
  const { page, ctx } = await open('/', { reducedMotion: 'reduce' });
  await r.check('W5', 'The first Tab stop is a skip link that lands on the page’s own content', async () => {
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => {
      const a = document.activeElement, b = a.getBoundingClientRect();
      return { cls: a.className, onScreen: b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight };
    });
    assert(first.cls === 'skip' && first.onScreen, 'the first stop is .' + first.cls + (first.onScreen ? '' : ', off screen'));
    await page.keyboard.press('Enter');
    await sleep(200);
    const [home, lead] = await page.evaluate(() => [document.activeElement.dataset.id, document.querySelector('.tile').dataset.id]);
    assert(home && home === lead, 'on the home screen the skip link landed on ' + home + ', not the first tile');
    await go(page, 'timelines');
    await page.locator('.skip').focus();
    await page.keyboard.press('Enter');
    await sleep(200);
    assert((await page.evaluate(() => document.activeElement.id)) === 'timelines-h', 'in a view the skip link did not land on its heading');
  });
  await ctx.close();
}
{
  const widths = [320, 341, 360, 375, 520, 521, 600, 700, 701, 761, 860, 861, 961, 1001, 1181, 1440, 1680];
  await r.check('W6', 'At every width the top bar fits on one line and the page does not scroll sideways', async () => {
    const bad = [];
    for (const width of widths) {
      const { page, ctx } = await open('/#one-show-2025-08-20', { viewport: { width, height: 800 }, reducedMotion: 'reduce' });
      const at = await page.evaluate(() => {
        const rc = (q) => document.querySelector(q).getBoundingClientRect();
        const kids = [...document.querySelectorAll('.deck-left > *, .deck-right > *')].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect());
        // The page's name may shrink to nothing in a tight bar; a box with no width covers nothing.
        const lefts = [...document.querySelectorAll('.deck-left > *')].filter((k) => k.getBoundingClientRect().width > 0).map((k) => k.getBoundingClientRect().right);
        return { left: Math.max(rc('.deck-left').right, ...lefts), right: rc('.deck-right').left, end: Math.max(...kids.map((k) => k.right)),
          rows: new Set(kids.map((k) => Math.round(k.top + k.height / 2))).size, tall: rc('.deck').height,
          scroll: document.documentElement.scrollWidth, inner: innerWidth };
      });
      if (at.left > at.right + 0.5) bad.push(`${width}: the left side runs to ${Math.round(at.left)}, the right starts at ${Math.round(at.right)}`);
      if (at.end > at.inner) bad.push(`${width}: the bar runs to ${Math.round(at.end)} of ${at.inner}`);
      if (at.tall > 72) bad.push(`${width}: the bar is ${Math.round(at.tall)} px tall`);
      if (at.scroll > at.inner) bad.push(`${width}: the page scrolls sideways, ${at.scroll} > ${at.inner}`);
      await ctx.close();
    }
    assert(!bad.length, bad.join('; '));
    return widths.join(', ') + ' px';
  });
}
{
  const { page, ctx } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await r.check('W7', 'On a phone every tile is a full tap target, and a view’s way home and Next link clear the feedback button', async () => {
    const small = await page.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect())
      .filter((b) => b.width < 120 || b.height < 88).length);
    assert(small === 0, small + ' tiles are too small to tap');
    await page.locator('.tile', { hasText: 'Song timelines' }).tap();
    await sleep(300);
    assert((await hub(page, () => window.__hub.active())) === 'timelines', 'a tap on a tile did not open its view');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await sleep(200);
    const hit = await page.evaluate(() => {
      const fb = document.querySelector('.fb-open').getBoundingClientRect();
      return [...document.querySelectorAll('.mod-more a')].filter((a) => {
        const b = a.getBoundingClientRect();
        return b.left < fb.right && b.right > fb.left && b.top < fb.bottom && b.bottom > fb.top;
      }).map((a) => a.textContent);
    });
    assert(!hit.length, 'under the feedback button at the end of the page: ' + hit.join(', '));
    await page.locator('.mod-more a', { hasText: 'Home' }).tap();
    await sleep(200);
    assert((await hub(page, () => window.__hub.page())) === 'home', 'Home did not go home');
  });
  await ctx.close();
}

// ---------- The top bar's Menu: any view from any page, without the home screen between ----------
{
  const menu = '.deck-jump select';
  const listed = (page) => page.evaluate(() => [...document.querySelectorAll('.deck-jump optgroup')].map((g) => [g.label, [...g.children].map((o) => [o.value, o.textContent])]));
  const tiled = (page) => page.evaluate(() => [...document.querySelectorAll('.tile-group')].map((g) => [g.querySelector('h2').textContent,
    [...g.querySelectorAll('.tile')].map((t) => [t.dataset.id, t.querySelector('.tile-name').textContent])]).filter(([, tiles]) => tiles.length));
  const phone = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
  {
    const { page, ctx } = await open('/', { ...phone, base: previewBase });
    await r.check('JM1', 'On a phone the Menu is on every view, top and foot of the page, lists every tile under its heading, and goes straight to the one picked', async () => {
      assert(!(await page.locator('.deck-jump').isVisible()), 'the Menu shows on the home screen, over the same list as tiles');
      const want = JSON.stringify(await tiled(page));
      const menuTiles = (await listed(page)).map(([name, views]) => [name, views.filter(([id]) => TILED.includes(id))]);
      assert(JSON.stringify(menuTiles) === want, 'the Menu does not list the tiles: ' + JSON.stringify(await listed(page)));
      await go(page, VIEWS[0]);
      for (const [i, id] of VIEWS.entries()) {
        for (const foot of [false, true]) {
          await page.evaluate((y) => scrollTo(0, y ? document.documentElement.scrollHeight : 0), foot);
          await sleep(100);
          const at = await page.evaluate((q) => {
            const s = document.querySelector(q), b = s.getBoundingClientRect();
            return { hit: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === s, w: b.width, h: b.height, value: s.value };
          }, menu);
          assert(at.hit && at.w >= 44 && at.h >= 44, `${id}, ${foot ? 'foot' : 'top'}: the Menu is not there to tap: ` + JSON.stringify(at));
          assert(at.value === id, `on ${id} the Menu is on ${at.value || 'nothing'}`);
        }
        const to = VIEWS[(i + 1) % VIEWS.length];
        await page.locator(menu).selectOption(to);
        await page.waitForFunction((v) => window.__hub.active() === v, to);
        const now = await page.evaluate(() => ({ hash: location.hash, top: scrollY, focus: document.activeElement.id }));
        assert(now.hash.startsWith('#' + to) && now.top === 0 && now.focus === to + '-h', `${id} to ${to}: ` + JSON.stringify(now));
      }
      return `${VIEWS.length} views, each reached from another`;
    });
    await ctx.close();
  }
  {
    const { page, ctx } = await open('/', phone);
    await r.check('JM2', 'The public Menu leaves out the held-back views, and reads as no pick on one opened by its address or on the notes', async () => {
      const ids = (await listed(page)).flatMap(([, views]) => views.map(([id]) => id));
      assert(JSON.stringify(ids) === JSON.stringify(OFFERED), 'the public Menu lists ' + ids.join(', '));
      for (const id of [...HELD.slice(0, 1), 'about', 'dictionary', 'whats-new', 'sixer-card-rules']) {
        await page.evaluate((i) => window.__hub.open(i), id);
        await sleep(200);
        assert(await page.locator('.deck-jump').isVisible() && (await page.locator(menu).inputValue()) === '', `on ${id} the Menu is hidden or on a view`);
      }
      await page.locator(menu).selectOption('timelines');
      await page.waitForFunction(() => window.__hub.active() === 'timelines');
      return `${ids.length} offered`;
    });
    await ctx.close();
  }
  {
    const { page, ctx } = await open('/#timelines');
    await r.check('JM3', 'From the keyboard an arrow or a letter opens the Menu and goes nowhere; Enter on a view goes there, and Back returns', async () => {
      const is = () => page.evaluate((q) => ({ open: document.querySelector(q).matches(':open'), on: window.__hub.active() }), menu);
      const box = page.getByRole('combobox', { name: 'Menu: jump to a view' });
      assert((await box.count()) === 1, 'the Menu has no name of its own for a screen reader');
      for (const key of ['ArrowDown', 's']) {
        await box.focus();
        await page.keyboard.press(key);
        await sleep(200);
        const at = await is();
        assert(at.open && at.on === 'timelines', `${key} on the closed Menu: ` + JSON.stringify(at));
        await page.keyboard.press('Escape');
        await sleep(200);
        const shut = await is();
        assert(!shut.open && shut.on === 'timelines', 'Escape: ' + JSON.stringify(shut));
      }
      await page.keyboard.press('ArrowDown');
      await sleep(200);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      const next = OFFERED[OFFERED.indexOf('timelines') + 1];
      await page.waitForFunction((v) => window.__hub.active() === v, next);
      assert((await page.evaluate(() => document.activeElement.id)) === next + '-h', 'focus did not land on the heading of ' + next);
      await page.goBack();
      await page.waitForFunction(() => window.__hub.active() === 'timelines');
      assert((await box.inputValue()) === 'timelines', 'after Back the Menu is still on the view left');
      return `timelines to ${next} and back`;
    });
    await ctx.close();
  }
  {
    const ctx = await b.newContext();
    const page = await ctx.newPage();
    r.setPage(page);
    let release;
    const held = new Promise((res) => { release = res; });
    await page.route(base + '/data.json', async (route) => { await held; await route.continue(); });
    const bar = () => page.evaluate(() => Object.fromEntries(['.wordmark', '.deck-about'].map((q) => [q, document.querySelector('.deck ' + q).getBoundingClientRect().width])));
    const widths = [375, 740, 1000];
    const atEach = async () => {
      const seen = [];
      for (const width of widths) { await page.setViewportSize({ width, height: 800 }); seen.push(await bar()); }
      return JSON.stringify(seen);
    };
    await r.check('JM4', 'The home screen bar keeps its full words while the archive loads and when it fails to load', async () => {
      await page.goto(base + '/', { waitUntil: 'load' });
      await page.waitForSelector('.deck');
      await page.evaluate(() => document.fonts.ready);
      const loading = await atEach();
      release();
      await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
      const home = await atEach();
      assert(loading === home, `loading ${loading}, loaded ${home}`);
      await page.goto(base + '/nodata/', { waitUntil: 'load' });
      await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
      await page.evaluate(() => document.fonts.ready);
      const failed = await atEach();
      assert(failed === home, `failed ${failed}, loaded ${home}`);
      return widths.join(', ') + ' px';
    });
    release();
    await ctx.close();
  }
  {
    const ctx = await b.newContext();
    const page = await ctx.newPage();
    r.setPage(page);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await r.check('JM5', 'Inside another site’s frame, where the browser refuses to open the Menu for a key, the key goes nowhere and throws nothing', async () => {
      await page.goto(previewBase + '/favicon-32.png', { waitUntil: 'load' });
      const holder = await page.evaluateHandle((src) => {
        const f = Object.assign(document.createElement('iframe'), { src, width: 1000, height: 700 });
        document.body.replaceChildren(f);
        return f;
      }, base + '/#timelines');
      const frame = await holder.asElement().contentFrame();
      await frame.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
      for (const key of ['ArrowDown', 's']) {
        await frame.locator(menu).focus();
        await page.keyboard.press(key);
        await sleep(200);
        const on = await frame.evaluate(() => window.__hub.active());
        assert(on === 'timelines', `${key} left for ${on}`);
      }
      assert(!errors.length, errors.join(' | '));
    });
    await ctx.close();
  }
  {
    const { page, ctx } = await open('/', { viewport: { width: 667, height: 375 } });
    await r.check('JM6', 'Beside the Menu the bar names the view wherever there is room: in full from 600 to 700 px, and not where search or a narrow phone needs the space', async () => {
      const bad = [];
      for (const id of OFFERED) {
        await go(page, id);
        for (const [width, shown] of [[520, false], [521, true], [600, true], [667, true], [700, true], [701, false], [860, false], [861, true]]) {
          await page.setViewportSize({ width, height: 375 });
          const at = await page.evaluate(() => { const h = document.querySelector('.deck-here'); return { w: h.clientWidth, cut: h.scrollWidth > h.clientWidth }; });
          if ((at.w > 0) !== shown) bad.push(`${id} at ${width}: the name is ${shown ? 'missing' : 'showing'}`);
          if (width >= 600 && width <= 700 && at.cut && id !== CUT_SHORT) bad.push(`${id} at ${width}: the name is cut short`);
        }
      }
      assert(!bad.length, bad.join('; '));
      return `${OFFERED.length} views`;
    });
    await ctx.close();
  }
}

// ---------- Segue Network: a picked song in orbit ----------
{
  // At rest: a picked song's orbits are in place, or the whole web is back. Orbits still up with no song picked are on
  // their way out, even before the glide's first frame.
  const settled = (page) => page.waitForFunction(() => {
    const v = window.__hub.view('connections');
    return v.orbit ? window.__hub.ctx().store.get().song !== null && v.mix === 1 && !v.was : v.mix === 0;
  }, null, { timeout: 8000 });
  // Where a song of the orbit view is on the screen, by its title.
  const seat = (page, title) => page.evaluate((t) => {
    const v = window.__hub.view('connections'), b = v.cv.getBoundingClientRect(), it = window.HUB.webOrbit.items(v.orbit).find((x) => x.name === t);
    const at = window.HUB.webOrbit.spot(v.orbit, it, v.drift);
    return { x: b.left + at.x, y: b.top + at.y };
  }, title);
  const pickSong = async (page, title) => {
    await page.evaluate((t) => { const c = window.__hub.ctx(); c.store.set({ song: c.data.songs.findIndex((s) => s.title === t) }, 'test'); }, title);
    await settled(page);
  };
  const { page, ctx, log } = await open('/#connections');
  await r.check('SN1', 'Segue Network: a picked song takes the middle, and the panel lists every orbiting song with its count', async () => {
    await pickSong(page, 'I-Man');
    const got = await page.evaluate(() => {
      const v = window.__hub.view('connections'), c = window.__hub.ctx(), song = c.store.get().song, name = (i) => c.data.songs[i].title;
      const text = (q) => [...document.querySelectorAll('#connections ' + q)].map((n) => n.textContent);
      const list = c.derived.pairs().list.filter((p) => p.a !== p.b && p.c >= v.min), sun = window.HUB.webOrbit.spot(v.orbit, v.orbit.sun, v.drift);
      return { outs: list.filter((p) => p.a === song).map((p) => name(p.b) + ' ' + p.c), ins: list.filter((p) => p.b === song).map((p) => name(p.a) + ' ' + p.c),
        rows: [...document.querySelectorAll('#connections .eb-row')].map((n) => n.querySelector('.eb-name').textContent + ' ' + n.querySelector('.num').textContent),
        into: text('.ego-into li'), orbit: v.orbit.outs.map((o) => o.name + ' ' + o.c), far: v.orbit.outs.map((o) => o.rx),
        dashed: v.orbit.ins.map((o) => o.name), two: v.orbit.outs.filter((o) => o.two).map((o) => o.name), sum: text('.ego-sum')[0], mid: [sun.x / v.W, sun.y / v.H] };
    });
    assert(got.outs.length === 9 && JSON.stringify(got.rows) === JSON.stringify(got.outs) && JSON.stringify(got.orbit) === JSON.stringify(got.outs), 'orbits and rows: ' + JSON.stringify(got));
    assert(JSON.stringify(got.into) === JSON.stringify(got.ins), 'segues into it: ' + got.into.join(', '));
    const names = new Set([...got.dashed, ...got.two]);
    assert(names.size === got.ins.length && got.ins.every((t) => names.has(t.replace(/ \d+$/, ''))), 'a song that segues into it is on no orbit: ' + [...names].join(', '));
    assert(got.far.every((x, i) => i === 0 || x >= got.far[i - 1]), 'a more common segue is not nearer: ' + got.far.join(', '));
    assert(got.mid[0] === 0.5 && got.mid[1] === 0.5, 'the picked song is off the middle: ' + got.mid.join(', '));
    assert(/counting every appearance, not shows/.test(got.sum), 'the counts do not say what they count: ' + got.sum);
    return `${got.orbit.length} segues out, ${got.ins.length} in`;
  });
  await r.check('SN2', 'Segue Network: pointing says how often a song was played and segued, a click walks on, and there is a way back', async () => {
    const to = await seat(page, 'Basis for a Day');
    await page.evaluate((y) => scrollTo(0, scrollY + y - 400), to.y);
    await sleep(200);
    const at = await seat(page, 'Basis for a Day');
    await page.mouse.move(at.x, at.y);
    await sleep(200);
    const tip = await page.evaluate(() => document.getElementById('tip').innerText);
    assert(/^Basis for a Day\s+Played \d+ times\s+Segued out of \d+ times \(\d+%\)\s+Most often into .+, \d+ times\s+Click for its segues out$/.test(tip), tip);
    await page.mouse.click(at.x, at.y);
    await settled(page);
    assert(await page.locator('#connections .ego-h').textContent() === 'Basis for a Day', 'the click did not pick the song');
    await page.locator('#connections .eb-row').first().click();
    await settled(page);
    assert(await page.locator('#connections .ego-h').textContent() === 'I-Man', 'the row did not pick its song');
    assert(await page.evaluate(() => document.activeElement.classList.contains('ego-h')), 'focus was lost with the row');
    const back = page.locator('#connections .ego-back');
    const seen = await page.evaluate(() => { const b = document.querySelector('#connections .ego-back').getBoundingClientRect(), s = document.querySelector('#connections .web-stage').getBoundingClientRect(); return b.top >= s.top - 1 && b.bottom < s.top + 100; });
    assert(seen, 'the way back is not beside the top of the picture');
    await back.click();
    await settled(page);
    assert(await page.evaluate(() => window.__hub.view('connections').orbit === null && window.__hub.ctx().store.get().song === null), 'the web did not come back');
    assert(!(await back.isVisible()), 'the way back stays up with nothing to go back from');
    assert(!log.errors.length, log.errors.join(' | '));
  });
  await r.check('SN5', 'Drumz is no song: the Segue Network and Segue chains neither pick it nor count a segue into it or out of it', async () => {
    const got = await page.evaluate(() => {
      const c = window.__hub.ctx(), id = c.data.songs.findIndex((s) => s.title === 'Drumz'), W = window.HUB.segueWords;
      // The songs that ran straight into it, read off the setlists; the pairs must hold none of these segues.
      const near = [...new Set(c.data.shows.flatMap((s) => s.tracks.filter((t, k) => c.derived.segueAt(s, k) && s.tracks[k + 1].song === id).map((t) => t.song)))];
      return { id, near: near.length, nights: c.data.shows.filter((s) => s.tracks.some((t) => t.song === id)).length, in: [...c.derived.pairs().list, ...W.segues(c)].filter((p) => p.a === id || p.b === id).length,
        short: near.every((a) => { const m = W.movesOut(c, a).list; return m.length > 0 && m.every((p) => p.b !== id); }) };
    });
    assert(got.id >= 0 && got.near > 0 && got.nights === 7, 'Drumz left the setlists: ' + JSON.stringify(got));
    assert(got.in === 0 && got.short, 'a segue still ends at Drumz: ' + JSON.stringify(got));
    await page.evaluate(() => { location.hash = '#connections/drumz'; });
    await sleep(500);
    await settled(page);
    const at = await page.evaluate(() => ({ orbit: window.__hub.view('connections').orbit, head: document.querySelector('#connections .ego-h')?.textContent }));
    assert(at.orbit === null && !at.head, 'its address picks it: ' + at.head);
    await go(page, 'segue-chains');
    if (await page.locator('#segue-chains .call-more').isVisible()) await page.locator('#segue-chains .call-more').click();
    const opens = await page.locator('#segue-chains .call-open .st').allTextContents();
    assert(opens.length > 10 && !opens.includes('Drumz'), 'Segue chains offers Drumz as a start, among ' + opens.length);
    return '7 setlists, no segues';
  });
  await ctx.close();

  const still = await open('/#connections', { reducedMotion: 'reduce' });
  await r.check('SN3', 'Segue Network: the orbits drift with Motion on, and nothing moves with it off', async () => {
    const shot = (p) => p.evaluate(() => window.__hub.view('connections').cv.toDataURL());
    await pickSong(still.page, 'I-Man');
    const one = await shot(still.page);
    await sleep(1200);
    assert(await shot(still.page) === one, 'the picture changed with Motion off');
    const live = await open('/#connections');
    await pickSong(live.page, 'I-Man');
    const drift = () => live.page.evaluate(() => window.__hub.view('connections').drift);
    const from = await drift();
    await sleep(1200);
    assert(await drift() > from, 'the orbits do not drift with Motion on');
    await live.ctx.close();
  });
  await still.ctx.close();

  const phone = await open('/#connections', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await r.check('SN4', 'Segue Network on a phone: a finger on a song in the picture scrolls the page, a tap picks it, and the songs into it are listed below', async () => {
    const p = phone.page;
    await p.evaluate(() => document.querySelector('#connections .web-stage').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await sleep(1500);
    // The most-played song, where a node drag used to catch the finger.
    const on = () => p.evaluate(() => { const v = window.__hub.view('connections'), b = v.cv.getBoundingClientRect(), d = v.byPlays[0]; return { x: b.left + d.x, y: b.top + d.y, name: d.name, top: scrollY, touch: getComputedStyle(v.cv).touchAction }; });
    const at = await on();
    assert(at.touch === 'pan-y', 'touch-action is ' + at.touch);
    const cdp = await phone.ctx.newCDPSession(p);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
    for (let i = 1; i <= 16; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y - i * 10 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(300);
    const after = await on();
    assert(after.top - at.top > 100, `the page moved ${after.top - at.top}px under a 160px swipe`);
    await p.touchscreen.tap(after.x, after.y);
    await settled(p);
    const got = await p.evaluate(() => { const v = window.__hub.view('connections'), box = (q) => document.querySelector('#connections ' + q).getBoundingClientRect();
      return { sun: v.orbit.sun.name, dashed: v.orbit.ins.length, into: document.querySelectorAll('#connections .ego-into li').length, below: box('.ego-into').top > box('.web-stage').bottom,
        back: box('.ego-back').top - box('.web-stage').bottom, wide: document.documentElement.scrollWidth <= innerWidth }; });
    assert(got.sun === at.name, `a tap on ${at.name} picked ${got.sun}`);
    assert(got.dashed === 0 && got.into > 0 && got.below, 'the songs into it: ' + JSON.stringify(got));
    assert(got.back >= 0 && got.back < 40, `the way back is ${got.back}px under the picture`);
    assert(got.wide, 'the page scrolls sideways');
    return `${Math.round(after.top - at.top)}px scrolled, ${got.sun} picked`;
  });
  await phone.ctx.close();

  await r.check('SN6', 'Segue Network opens with its most-played songs named, room between linked songs, and Tap in place of Click on a phone', async () => {
    const out = [];
    for (const [what, opts, word] of [['desktop', {}, 'Click'], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 'Tap']]) {
      const { page: p, ctx: c } = await open('/#connections', { reducedMotion: 'reduce', ...opts });
      const got = await p.evaluate(() => {
        const v = window.__hub.view('connections'), len = (l) => Math.hypot(l.target.x - l.source.x, l.target.y - l.source.y) - v.rS(l.source.p) - v.rS(l.target.p);
        return { unnamed: v.byPlays.slice(0, 10).filter((d) => !v.names.has(d.id)).map((d) => d.name), named: v.names.size, songs: v.nodes.length,
          near: Math.min(...v.links.map(len)), thickest: len(v.links.reduce((a, b) => (b.c > a.c ? b : a))), say: document.querySelector('#connections .web-ego').innerText };
      });
      assert(!got.unnamed.length, `${what}: no name on ${got.unnamed.join(', ')}`);
      assert(got.near > 4, `${what}: two linked songs are ${got.near.toFixed(1)}px apart`);
      assert(got.thickest > 20, `${what}: the thickest line is ${got.thickest.toFixed(1)}px long`);
      assert(got.say.includes(`${word} a song to see`), `${what}: ${got.say}`);
      out.push(`${what} ${got.named} of ${got.songs} named`);
      await c.close();
    }
    return out.join(', ');
  });

  const mouse = await open('/#connections');
  await r.check('SN7', 'Segue Network: a mouse drags a song along with it on a freshly opened page', async () => {
    const p = mouse.page, at = () => p.evaluate(() => { const v = window.__hub.view('connections'), b = v.cv.getBoundingClientRect(), d = v.byPlays[0]; return { x: b.left + v.view.x + d.x, y: b.top + v.view.y + d.y }; });
    await p.evaluate(() => document.querySelector('#connections .web-stage').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await sleep(300);
    const from = await at(), to = { x: from.x + 90, y: from.y + 50 };
    await p.mouse.move(from.x, from.y);
    await p.mouse.down();
    for (let i = 1; i <= 10; i++) { await p.mouse.move(from.x + 9 * i, from.y + 5 * i); await sleep(40); }
    await sleep(100);
    const now = await at(), off = Math.hypot(now.x - to.x, now.y - to.y);
    await p.mouse.up();
    assert(off < 6, `the song is ${off.toFixed(1)}px from the mouse that drags it`);
  });
  await mouse.ctx.close();

  const idle = await open('/#connections', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await r.check('SN8', 'Segue Network on a phone: the idle demo says Tap, and the orbits drift again once it ends', async () => {
    const p = idle.page;
    await pickSong(p, 'I-Man');
    await p.waitForFunction(() => window.__hub.attract() && /for (its segues out|the whole web)/.test(document.getElementById('tip').innerText), null, { timeout: 12000 });
    const tip = await p.evaluate(() => document.getElementById('tip').innerText);
    assert(/Tap for (its segues out|the whole web)$/.test(tip.trim()), tip);
    await p.waitForFunction(() => !window.__hub.attract(), null, { timeout: 12000 });
    const drift = () => p.evaluate(() => window.__hub.view('connections').drift), from = await drift();
    await sleep(600);
    assert(await drift() !== from, 'the orbits stay frozen after the demo');
  });
  await idle.ctx.close();

  const lower = await open('/#connections');
  await r.check('SN9', 'Segue Network: with Motion on, lowering the number to 3 still leaves the ten most-played songs named once the web comes to rest', async () => {
    const p = lower.page;
    await p.locator('#connections .scrub').focus();
    for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowLeft');
    await p.waitForFunction(() => {
      const v = window.__hub.view('connections'), at = v.nodes.map((d) => [d.x, d.y]), was = window.wasAt;
      window.wasAt = at;
      return was && was.length === at.length && at.every(([x, y], i) => Math.hypot(x - was[i][0], y - was[i][1]) < 0.05);
    }, null, { timeout: 40000, polling: 400 });
    await sleep(400);
    const got = await p.evaluate(() => { const v = window.__hub.view('connections'); return { min: v.min, songs: v.nodes.length, named: v.names.size, unnamed: v.byPlays.slice(0, 10).filter((d) => !v.names.has(d.id)).map((d) => d.name) }; });
    assert(got.min === 3, 'the number is ' + got.min);
    assert(!got.unnamed.length, 'no name on ' + got.unnamed.join(', '));
    return `${got.named} of ${got.songs} named`;
  });
  await lower.ctx.close();

  const bar = await open('/#connections', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await r.check('SN10', 'Segue Network on a phone: the address bar coming or going moves no song and keeps the focus, and turning the phone still refits the web', async () => {
    const p = bar.page;
    await pickSong(p, 'I-Man');
    await p.locator('#connections .eb-row').first().click();
    await settled(p);
    const look = () => p.evaluate(() => { const v = window.__hub.view('connections'); return { w: v.W, fits: v.cv.clientWidth === v.stage.clientWidth, at: v.nodes.map((d) => [d.x, d.y]), focus: document.activeElement.classList.contains('ego-h') }; });
    const from = await look();
    assert(from.focus, 'the row did not hand its focus to the new song');
    await p.setViewportSize({ width: 390, height: 780 });
    await sleep(700);
    const now = await look();
    assert(JSON.stringify(now.at) === JSON.stringify(from.at), 'the songs moved with only the height changed');
    assert(now.focus, 'the focus was lost with only the height changed');
    await p.setViewportSize({ width: 780, height: 390 });
    await sleep(700);
    const turned = await look();
    assert(turned.w > from.w && turned.fits, `the web is ${turned.w}px wide after the turn, ${from.w}px before`);
  });
  await bar.ctx.close();
}

// ---------- Ship 2: correctness & accessibility (findings #3, #4, #5) ----------
{
  const { page, ctx } = await open('/');
  await r.check('S2-connections', 'The panel lists every segue the picture draws out of a picked song, and follows the threshold', async () => {
    await go(page, 'connections');
    const pygmy = await hub(page, () => window.__hub.ctx().data.songs.findIndex((s) => s.title === 'Pygmy Twylyte'));
    await page.evaluate((i) => window.__hub.ctx().store.set({ song: i }, 'probe'), pygmy);
    await sleep(300);
    const min = await hub(page, () => window.__hub.view('connections').min);
    assert(min === 6, 'default threshold ' + min);
    let nums = await page.locator('#connections .ego-bars .num').allTextContents();
    assert(nums.length === 4, `panel shows ${nums.length} rows at threshold 6, expected 4`);
    assert(nums.every((n) => +n >= min), `a row is below the threshold: ${nums.join(', ')}`);
    const summary = await page.locator('#connections .ego-left').innerText();
    assert(/not drawn/.test(summary), 'summary does not say rarer segues are not drawn: ' + summary);
    assert(/Lower the number/.test(summary), 'at 6+ the 3-5 play segues are reachable, so the summary should say to lower the number: ' + summary);
    await page.locator('#connections .scrub').focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    await sleep(200);
    const min2 = await hub(page, () => window.__hub.view('connections').min);
    assert(min2 === 3, 'threshold after stepping down: ' + min2);
    nums = await page.locator('#connections .ego-bars .num').allTextContents();
    const drawn = await page.evaluate((i) => window.__hub.ctx().derived.pairs().list.filter((p) => p.a === i && p.b !== i && p.c >= 3).length, pygmy);
    assert(drawn > 8 && nums.length === drawn, `panel shows ${nums.length} rows at threshold 3, the picture ${drawn}`);
    assert(nums.every((n) => +n >= min2), `a row is below the lowered threshold: ${nums.join(', ')}`);
    const floorSummary = await page.locator('#connections .ego-left').innerText();
    assert(/not drawn/.test(floorSummary), 'at the floor the summary should still say rarer segues are not drawn: ' + floorSummary);
    assert(!/Lower the number/.test(floorSummary), 'at the floor (3) the summary tells the reader to lower a number that cannot go lower: ' + floorSummary);
    return `4 rows at 6+, ${drawn} rows at 3+`;
  });
  await r.check('S2-picker', 'The show picker tells apart a date with two real performances', async () => {
    await go(page, 'one-show');
    const texts = await page.locator('#inverted-pick option', { hasText: '2021-05-30' }).allTextContents();
    assert(texts.length === 2, `found ${texts.length} options for 2021-05-30, expected 2`);
    assert(texts.some((t) => /extra set/.test(t)) && !/show \d/.test(texts.find((t) => /extra set/.test(t))),
      'the first (VIP) performance should read "extra set" with no show number: ' + texts.join(' | '));
    assert(texts.some((t) => /show 2/.test(t)), 'the second performance should read "show 2": ' + texts.join(' | '));
    assert(texts[0] !== texts[1], 'the two options still read identically: ' + texts.join(' | '));
    return texts.join(' | ');
  });
  await r.check('S2-ring', 'An empty ring says why the date does not count', async () => {
    await go(page, 'every-show');
    await page.locator('#every-show .switch button[data-layout="date"]').click();
    await sleep(2300);
    const said = [];
    for (const [key, want] of [['2001-09-11', 'cancelled'], ['2021-05-30', 'VIP set, not counted'], ['2008-03-15', 'studio session, not counted']]) {
      // Scroll the ring into view first: the tooltip hides on scroll, so the hover must come after it lands.
      await page.evaluate((k) => {
        const v = window.__hub.view('every-show'), i = window.__hub.ctx().data.showKey.indexOf(k);
        scrollBy(0, v.cv.getBoundingClientRect().top + v.L.y[i] - innerHeight / 2);
      }, key);
      await sleep(250);
      const [cx, cy] = await page.evaluate((k) => {
        const v = window.__hub.view('every-show'), i = window.__hub.ctx().data.showKey.indexOf(k);
        const b = document.querySelector('.dots-stage canvas').getBoundingClientRect();
        return [b.left + v.L.x[i], b.top + v.L.y[i]];
      }, key);
      await page.mouse.move(cx, cy);
      await page.waitForFunction((k) => document.getElementById('tip').textContent.includes(k), key);
      const tip = await page.evaluate(() => document.getElementById('tip').textContent);
      assert(tip.includes(want), `${key} tooltip reads ${JSON.stringify(tip)}, wanted "${want}"`);
      said.push(`${key}: ${want}`);
    }
    return said.join(' | ');
  });
  await r.check('S2-tooltip', 'Leaving a view after a hover clears the tooltip from the page and the accessibility tree', async () => {
    await go(page, 'every-show');
    await page.locator('#every-show .switch button[data-layout="date"]').click();
    await sleep(2300);
    const [cx, cy] = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), b = document.querySelector('.dots-stage canvas').getBoundingClientRect();
      return [b.left + v.L.x[v.best], b.top + v.L.y[v.best]];
    });
    await page.mouse.move(cx, cy);
    await page.waitForFunction(() => document.getElementById('tip').classList.contains('on'));
    const shown = await page.evaluate(() => document.getElementById('tip').textContent);
    assert(shown.length > 0, 'tooltip has no content while shown');
    await go(page, 'timelines');
    await sleep(200);
    const [text, vis] = await page.evaluate(() => {
      const t = document.getElementById('tip');
      return [t.textContent, getComputedStyle(t).visibility];
    });
    assert(text === '', `tooltip still holds text after leaving the view: "${text}"`);
    assert(vis === 'hidden', `tooltip visibility is "${vis}", expected hidden once off`);
    return 'cleared and hidden after leaving the view';
  });
  await ctx.close();
}

{
  const { page, ctx } = await open('/');
  await r.check('M2', 'Timelines: a row-set change snaps straight to final positions instead of sliding through overlaps', async () => {
    await go(page, 'timelines');
    await sleep(200);
    await page.locator('#timelines .try', { hasText: 'gone longest' }).click();
    await sleep(600);
    const at = await page.evaluate(() => {
      const ypos = [...window.__hub.view('timelines').ypos.values()];
      return { whole: ypos.every((p) => Number.isInteger(p)), distinct: new Set(ypos).size, n: ypos.length };
    });
    assert(at.whole, 'a row sat at a non-whole position after the row set changed');
    assert(at.distinct === at.n, `only ${at.distinct} distinct positions for ${at.n} rows`);
    return at.n + ' rows settled';
  });
  await r.check('M2b', 'Timelines: a row-set change during a sort slide is not overwritten by the slide', async () => {
    await go(page, 'timelines');
    await page.locator('#timelines button[data-key="size"][data-val="top"]').click();
    await sleep(800);
    await page.locator('#timelines button[data-key="sort"][data-val="plays"]').click();
    await sleep(100);
    await page.locator('#timelines button[data-key="size"][data-val="all"]').click();
    await sleep(800);
    const at = await page.evaluate(() => {
      const v = window.__hub.view('timelines'), ypos = v.rows.map((r) => v.ypos.get(r.song));
      return { whole: ypos.every((p) => Number.isInteger(p)), distinct: new Set(ypos).size, rows: v.rows.length };
    });
    assert(at.whole, 'a row sat at a missing or non-whole position after a slide was interrupted');
    assert(at.distinct === at.rows, `only ${at.distinct} distinct positions for ${at.rows} rows`);
    return at.rows + ' rows settled';
  });
  await r.check('M6', 'Segues by year: the trend line is whole the moment the view opens, with no stub', async () => {
    await go(page, 'segues-by-year');
    await sleep(200);
    // The trend line is the one thick stroke; the axes' domain paths never carry a dash offset.
    const off = await page.evaluate(() => {
      const line = document.querySelector('.climb-svg path[stroke-width="2.5"]');
      return line ? parseFloat(getComputedStyle(line).strokeDashoffset) || 0 : null;
    });
    assert(off !== null, 'no trend line was drawn when the view opened');
    assert(off === 0, `the trend line's stroke-dashoffset is ${off}px when the view opened`);
  });
  await r.check('M7', 'Every show: the chart’s shape reads well before the nights settle', async () => {
    await go(page, 'every-show');
    await sleep(300);
    const at = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), W = v.cv.width, H = v.cv.height;
      const img = v.g.getImageData(0, 0, W, H).data;
      let lit = 0, total = 0;
      for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) { total++; if (img[(y * W + x) * 4 + 3] > 10) lit++; }
      return { frac: lit / total };
    });
    assert(at.frac > 0.1, `only ${(at.frac * 100).toFixed(1)}% of the chart was lit 300 ms after opening`);
    return (at.frac * 100).toFixed(1) + '% lit at 300 ms';
  });
  await ctx.close();
}

{
  // Unfinished: the strip, the pair on screen, the two deep links, and one check per Try button.
  const { page, ctx } = await open('/');
  const card = () => page.evaluate(() => ({
    song: document.querySelector('#unfinished .unf-song').textContent,
    chip: document.querySelector('#unfinished .unf-top .chip')?.textContent || null,
    when: [...document.querySelectorAll('#unfinished .unf-when')].map((n) => n.textContent),
    segs: [...document.querySelectorAll('#unfinished .unf-seg')].map((n) => n.textContent.trim()),
    wait: document.querySelector('#unfinished .unf-wait').textContent,
    said: document.querySelector('#unfinished .try-answer').textContent,
    picked: [...document.querySelectorAll('#unfinished .unf-row[aria-pressed="true"]')].map((n) => n.textContent),
    lit: document.querySelectorAll('#unfinished .unf-arc.on').length,
  }));
  const pairs = () => page.evaluate(() => window.__hub.ctx().derived.unfinished().map((r) => ({
    song: window.__hub.ctx().data.songs[r.song].title, from: r.from.date, to: r.to.date,
    days: r.days, len: r.len, sameRun: r.sameRun })));

  await r.check('U1', 'Unfinished opens on one arc per pair, with the first pair read out beside it', async () => {
    await go(page, 'unfinished');
    await sleep(400);
    const rows = await pairs();
    const source = await page.evaluate(() => {
      const { data, derived } = window.__hub.ctx(), M = window.HUB.MARKS, isSong = (t) => data.songs[t.song].title !== 'Drumz';
      const both = data.completions.filter((c) => isSong(data.shows[c.open].tracks[c.openK]) && data.shows[c.open].tracks[c.openK].marks & M.unfinished && data.shows[c.show].tracks[c.k].marks & M.endingOnly);
      const marked = derived.setlists().reduce((a, s) => a + s.tracks.filter((t) => isSong(t) && t.marks & M.unfinished).length, 0);
      const sameNight = derived.setlists().flatMap((s) => s.tracks.filter((t) => isSong(t) && t.marks & M.unfinished
        && s.tracks.slice(t.k + 1).some((x) => x.song === t.song
          && (x.marks & M.endingOnly || data.notedEndings.some((n) => n.show === s.i && n.k === x.k)))).map((t) => `${s.date} ${data.songs[t.song].title}`));
      const noted = data.notedFinishes.filter((n) => !both.some((c) => c.open === n.open && c.openK === n.openK && c.show === n.show && c.k === n.k));
      return { both: both.length, noted: noted.length, marked, sameNight, hanging: derived.leftHanging().length };
    });
    assert(rows.length === source.both + source.noted && rows.length > 0, `${rows.length} pairs for the source's ${source.both} links with both marks and ${source.noted} finishes its notes name`);
    assert(rows.length + source.sameNight.length + source.hanging === source.marked, `${rows.length} pairs, ${source.sameNight.length} finished the same night and ${source.hanging} left hanging for ${source.marked} plays marked unfinished`);
    assert(source.sameNight.includes('2006-11-25 Echoes'), 'Echoes 2006-11-25 is not read as finished the same night: ' + source.sameNight);
    assert(source.sameNight.includes('2026-12-19 Spraypaint'), 'Spraypaint 2026-12-19, named by a setlist note, is not read as finished the same night: ' + source.sameNight);
    const has = (song, from, to) => rows.some((x) => x.song === song && x.from === from && (!to || x.to === to));
    assert(has('Hot Air Balloon', '2017-06-03', '2017-09-23'), 'the 2017 Hot Air Balloon pair, marked on both nights, is missing');
    for (const [song, from, to] of [['Magellan', '2003-04-10', '2003-04-12'], ['Helicopters', '2002-05-03', '2002-05-05']]) {
      assert(has(song, from, to), `${song} ${from} to ${to}, named by a setlist note, is missing`);
    }
    for (const [song, from] of [['Svenghali', '2002-12-31'], ['Shelby Rose', '2002-12-31'], ['Helicopters', '2013-01-26'], ['Svenghali', '2024-02-11'], ['Hot Air Balloon', '2017-09-23']]) {
      assert(!has(song, from), `${song} ${from} is listed without both marks`);
    }
    assert(rows.every((x) => x.len >= 0 && x.to >= x.from), 'a pair is finished before it was left open');
    assert(rows.every((x, i) => i === 0 || x.days <= rows[i - 1].days), 'the pairs are not ordered by how long the wait was');
    const at = await page.evaluate(() => ({ arcs: document.querySelectorAll('#unfinished .unf-arc').length,
      hits: document.querySelectorAll('#unfinished .unf-hit').length,
      rows: document.querySelectorAll('#unfinished .unf-row').length,
      head: document.querySelector('#unfinished .lede').textContent }));
    assert(at.arcs === rows.length && at.hits === rows.length, `${at.arcs} arcs and ${at.hits} hit paths for ${rows.length} pairs`);
    assert(at.rows === 10, 'the list opened with ' + at.rows + ' rows');
    assert(at.head.includes(rows.length.toLocaleString('en-US')), 'the head line does not count the pairs: ' + at.head);
    assert(source.hanging > 0 && at.head.includes(source.hanging.toLocaleString('en-US')), 'the head line does not count the plays left hanging: ' + at.head);
    const first = await card();
    assert(first.song === rows[0].song, `the card opened on ${first.song}, not ${rows[0].song}`);
    assert(first.when.join(' ') === `${rows[0].from} ${rows[0].to}`, 'the card reads ' + first.when.join(' '));
    assert(first.segs.length === 2, 'the card does not show both halves: ' + JSON.stringify(first.segs));
    assert(first.lit === 1 && first.picked.length === 1, `${first.lit} arcs and ${first.picked.length} rows marked`);
    return `${rows.length} pairs, ${at.arcs} arcs, opening on ${first.song}`;
  });

  await r.check('U2', 'Clicking a row moves the card, the lit arc and the list mark together', async () => {
    await go(page, 'unfinished');
    await sleep(300);
    const rows = await pairs();
    await page.locator('#unfinished .unf-row').nth(4).click();
    await sleep(250);
    const at = await card();
    assert(at.song === rows[4].song, `the card shows ${at.song}, not ${rows[4].song}`);
    assert(at.when.join(' ') === `${rows[4].from} ${rows[4].to}`, 'the card reads ' + at.when.join(' '));
    assert(at.chip === (rows[4].sameRun ? 'same run' : null), `the chip reads ${at.chip} for a pair ${rows[4].sameRun ? '' : 'not '}in one run`);
    assert(at.lit === 1, at.lit + ' arcs lit');
    assert(at.picked.length === 1 && at.picked[0].includes(rows[4].song), 'the marked row reads ' + at.picked[0]);
    assert(/\d/.test(at.wait) || /next night|same day/.test(at.wait), 'the wait line reads ' + at.wait);
    return `${at.song} · ${at.when.join(' → ')} · ${at.chip}`;
  });

  await r.check('U3', 'Both buttons open that night in Inside one show with the song under the playhead', async () => {
    await go(page, 'unfinished');
    await sleep(300);
    const rows = await pairs();
    for (const [label, end] of [['Open the night it was left', 'from'], ['Open the night it was finished', 'to']]) {
      await go(page, 'unfinished');
      await sleep(250);
      await page.locator('#unfinished .unf-row').first().click();
      await sleep(200);
      await page.locator('#unfinished .unf-open .btn', { hasText: label }).click();
      await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
      await sleep(400);
      const at = await page.evaluate(() => {
        const v = window.__hub.view('one-show');
        return { date: v.show.date, song: window.__hub.ctx().data.songs[v.show.tracks[v.cursor].song].title,
          caption: document.querySelector('#one-show .inv-caption').textContent };
      });
      assert(at.date === rows[0][end], `${label} opened ${at.date}, not ${rows[0][end]}`);
      assert(at.song === rows[0].song, `${label} left the playhead on ${at.song}, not ${rows[0].song}`);
      const other = end === 'from' ? rows[0].to : rows[0].from;
      assert(at.caption.includes(other), `the narrator did not name ${other}: ${JSON.stringify(at.caption)}`);
    }
    return rows[0].song + ' on both nights';
  });

  await r.check('U4', 'Try · The longest wait for an ending lands on the pair that waited longest', async () => {
    await go(page, 'unfinished');
    await sleep(300);
    const rows = await pairs();
    await page.locator('#unfinished .try', { hasText: 'The longest wait for an ending' }).click();
    await sleep(300);
    const at = await card();
    assert(at.song === rows[0].song && at.when[0] === rows[0].from, `it landed on ${at.song} ${at.when[0]}`);
    assert(at.said.includes(rows[0].song) && at.said.includes(rows[0].from), 'the answer reads ' + at.said);
    assert(at.said.includes(String(rows[0].days)), `the answer does not give the ${rows[0].days}-day wait: ` + at.said);
    return at.said;
  });

  await r.check('U5', 'Try · The song they come back to finish most names the song with the most pairs', async () => {
    await go(page, 'unfinished');
    await sleep(300);
    const rows = await pairs();
    const count = new Map();
    for (const row of rows) count.set(row.song, (count.get(row.song) || 0) + 1);
    const [song, n] = [...count].sort((a, b) => b[1] - a[1])[0];
    await page.locator('#unfinished .try', { hasText: 'The song they come back to finish most' }).click();
    await sleep(300);
    const at = await card();
    assert(at.song === song, `it landed on ${at.song}, not ${song}`);
    assert(at.said.startsWith(song), 'the answer reads ' + at.said);
    assert(at.said.includes(String(n)), `the answer does not say ${n} times: ` + at.said);
    const earliest = rows.filter((x) => x.song === song).map((x) => x.from).sort()[0];
    assert(at.when[0] === earliest, `it opened on ${at.when[0]}, not that song's first night ${earliest}`);
    return at.said;
  });

  await r.check('U7', 'Show all lists every pair, and the strip still answers a pointer', async () => {
    await go(page, 'unfinished');
    await sleep(300);
    const rows = await pairs();
    await page.locator('#unfinished .unf-more').click();
    await sleep(400);
    const n = await page.evaluate(() => document.querySelectorAll('#unfinished .unf-row').length);
    assert(n === rows.length, `${n} rows listed for ${rows.length} pairs`);
    assert(await page.evaluate(() => document.querySelector('#unfinished .unf-more').hidden), 'Show all stayed on screen');
    // An arc's bounding box is mostly empty, so hover a point that is genuinely on its stroke.
    await page.evaluate(() => document.querySelector('#unfinished .unf-svg').scrollIntoView({ block: 'center' }));
    const at = await page.evaluate(() => {
      const path = document.querySelector('#unfinished .unf-hit');
      const mid = path.getPointAtLength(path.getTotalLength() / 2);
      const p = new DOMPoint(mid.x, mid.y).matrixTransform(path.getScreenCTM());
      return { x: p.x, y: p.y };
    });
    await page.mouse.move(at.x, at.y);
    await sleep(200);
    const tip = await page.evaluate(() => (document.getElementById('tip').classList.contains('on') ? document.getElementById('tip').innerText : ''));
    assert(tip.includes('left open') && tip.includes('finished'), 'the arc tooltip reads ' + JSON.stringify(tip));
    return `${n} rows`;
  });
  await ctx.close();
}

{
  // Guests: the strip of sit-in nights, the guest on screen, the night links, and one check per Try.
  const { page, ctx } = await open('/');
  const card = () => page.evaluate(() => ({
    name: document.querySelector('#guests .gst-name').textContent,
    sum: document.querySelector('#guests .gst-sum').textContent,
    nights: [...document.querySelectorAll('#guests .gst-night .gst-when')].map((n) => n.textContent),
    said: (document.querySelector('#guests .try-answer') || {}).textContent || '',
    picked: [...document.querySelectorAll('#guests .gst-row[aria-pressed="true"]')].map((n) => n.querySelector('.nm').textContent),
    lit: document.querySelectorAll('#guests .gst-tick.on').length,
  }));
  const players = () => page.evaluate(() => window.__hub.ctx().derived.guests().players.map((p) => ({
    name: p.name, nights: p.nights.map((n) => n.show.date), credits: p.credits })));
  const press = async (label) => {
    await go(page, 'guests');
    await sleep(300);
    await showAllTries(page, 'guests');
    await page.locator('#guests .try', { hasText: label }).click();
    await sleep(300);
    return card();
  };

  await r.check('GU1', 'Guests opens on one tick per sit-in night, with the guest who sat in most read out', async () => {
    await go(page, 'guests');
    await sleep(400);
    const list = await players();
    const at = await page.evaluate(() => ({ ticks: document.querySelectorAll('#guests .gst-tick').length,
      rows: document.querySelectorAll('#guests .gst-row').length, head: document.querySelector('#guests .lede').textContent,
      nights: window.__hub.ctx().derived.guests().nights.length }));
    assert(list.length > 100, 'only ' + list.length + ' guests');
    assert(list.every((p, i) => i === 0 || p.nights.length <= list[i - 1].nights.length), 'the guests are not ordered by nights');
    assert(at.ticks === at.nights && at.nights > 150, `${at.ticks} ticks for ${at.nights} nights`);
    assert(at.rows === 12, 'the list opened with ' + at.rows + ' rows');
    assert(at.head.includes(String(list.length)) && at.head.includes(String(at.nights)), 'the head line reads ' + at.head);
    const first = await card();
    assert(first.name === list[0].name && first.picked.join() === list[0].name, `the card opened on ${first.name}`);
    assert(first.nights.join() === list[0].nights.join(), 'the card lists other nights than ' + list[0].name + '’s');
    assert(first.lit === list[0].nights.length, `${first.lit} ticks lit for ${list[0].nights.length} nights`);
    return `${list.length} guests, ${at.ticks} nights, opening on ${first.name}`;
  });

  await r.check('GU2', 'Clicking a name moves the card and the lit ticks, and a night opens in Inside one show on their song', async () => {
    await go(page, 'guests');
    await sleep(300);
    const list = await players();
    await page.locator('#guests .gst-row').nth(2).click();
    await sleep(250);
    const at = await card();
    assert(at.name === list[2].name && at.picked.join() === list[2].name, `the card shows ${at.name}, not ${list[2].name}`);
    assert(at.lit === list[2].nights.length, `${at.lit} ticks lit for ${list[2].nights.length} nights`);
    const want = await page.evaluate(() => {
      const p = window.__hub.view('guests').g.players[2], n = p.nights.find((x) => x.ks.length && x.show.tracks.length);
      return { date: n.show.date, song: window.__hub.ctx().data.songs[n.show.tracks[n.ks[0]].song].title, at: p.nights.indexOf(n) };
    });
    await page.locator('#guests .gst-night').nth(want.at).locator('button.gst-open').click();
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    await sleep(300);
    const got = await page.evaluate(() => {
      const v = window.__hub.view('one-show');
      return { date: v.show.date, song: window.__hub.ctx().data.songs[v.show.tracks[v.cursor].song].title };
    });
    assert(got.date === want.date && got.song === want.song, `opened ${got.date} on ${got.song}, not ${want.date} on ${want.song}`);
    return `${at.name} → ${got.date}, ${got.song}`;
  });

  await r.check('GU3', 'Try · Who sat in most names the guest with the most nights', async () => {
    const list = await players();
    const at = await press('Who sat in most');
    assert(at.name === list[0].name && at.said.startsWith(list[0].name), 'the answer reads ' + at.said);
    assert(at.said.includes(`${list[0].nights.length} nights`) && at.said.includes(list[0].nights[0]), 'the answer reads ' + at.said);
    return at.said;
  });

  await r.check('GU4', 'Try · The night with the most guests lands on the night with the most different guests', async () => {
    const want = await page.evaluate(() => {
      const g = window.__hub.ctx().derived.guests();
      const most = Math.max(...g.nights.map((s) => new Set(s.sitIns.map((x) => x.guest)).size));
      return { date: g.nights.find((s) => new Set(s.sitIns.map((x) => x.guest)).size === most).date, most };
    });
    const at = await press('The night with the most guests');
    assert(at.said.startsWith(want.date) && at.said.includes(`${want.most} guests`), 'the answer reads ' + at.said);
    assert(at.nights.includes(want.date), `the card for ${at.name} does not list ${want.date}`);
    return at.said;
  });

  await r.check('GU5', 'Try · The song guests join most names that song and the guest who joined it most', async () => {
    const want = await page.evaluate(() => {
      const ctx = window.__hub.ctx(), top = ctx.derived.guests().songs[0];
      return { song: ctx.data.songs[top.song].title, credits: top.credits };
    });
    const at = await press('The song guests join most');
    assert(at.said.startsWith(want.song) && at.said.includes(`${want.credits} times`), 'the answer reads ' + at.said);
    assert(at.said.includes(at.name), `the answer does not name ${at.name}, the guest on screen: ` + at.said);
    return at.said;
  });

  await r.check('GU6', 'Try · The newest sit-in lands on the newest night a guest sat in', async () => {
    const want = await page.evaluate(() => { const n = window.__hub.ctx().derived.guests().nights; return n[n.length - 1].date; });
    const at = await press('The newest sit-in');
    assert(at.said.startsWith(want) && at.nights.includes(want), 'the answer reads ' + at.said);
    return at.said;
  });

  await r.check('GU7', 'Show all lists every guest, and a tick on the strip answers a pointer and a click', async () => {
    await go(page, 'guests');
    await sleep(300);
    const list = await players();
    await page.locator('#guests .gst-more').click();
    await sleep(300);
    const n = await page.evaluate(() => document.querySelectorAll('#guests .gst-row').length);
    assert(n === list.length, `${n} rows listed for ${list.length} guests`);
    await page.evaluate(() => document.querySelector('#guests .gst-svg').scrollIntoView({ block: 'center' }));
    const hit = await page.evaluate(() => {
      const s = window.__hub.ctx().derived.guests().busiest, r = document.querySelector(`#guests .gst-hit[data-show="${s.i}"]`).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height - 6, date: s.date };
    });
    await page.mouse.move(hit.x, hit.y);
    await sleep(200);
    const tip = await page.evaluate(() => (document.getElementById('tip').classList.contains('on') ? document.getElementById('tip').innerText : ''));
    assert(tip.includes(hit.date), 'the tick tooltip reads ' + JSON.stringify(tip));
    await page.mouse.click(hit.x, hit.y);
    await sleep(300);
    const at = await card();
    assert(at.nights.includes(hit.date), `clicking ${hit.date} read ${at.name}, who was not there`);
    return `${n} rows; the tick reads ${hit.date}`;
  });
  await ctx.close();
}

{
  // Teases: the three charts, the card for one song, the show links, the parsed-facts-only boundary
  // and one check per Try.
  const { page, ctx } = await open('/');
  const card = () => page.evaluate(() => ({
    name: document.querySelector('#teases .tz-name').textContent,
    ones: [...document.querySelectorAll('#teases .tz-one')].map((n) => n.querySelector('.tz-when').textContent),
    said: (document.querySelector('#teases .try-answer') || {}).textContent || '',
    picked: [...document.querySelectorAll('#teases .tz-row[aria-pressed="true"]')].map((n) => n.querySelector('.nm').textContent),
    mode: (document.querySelector('#teases .tz-opts [aria-pressed="true"]') || {}).textContent,
  }));
  const press = async (label) => {
    await go(page, 'teases');
    await sleep(300);
    await showAllTries(page, 'teases');
    await page.locator('#teases .try', { hasText: label }).click();
    await sleep(300);
    return card();
  };

  await r.check('TZ1', 'Teases opens on the most-teased songs, the card reading the top one, every quote listed', async () => {
    await go(page, 'teases');
    await sleep(400);
    const want = await page.evaluate(() => {
      const t = window.__hub.ctx().derived.teases();
      const by = (b) => t.quoted.filter((r) => r.key.by === b).length.toLocaleString('en-US');
      return { all: t.all.length, nights: t.nights, top: t.teased[0].key.title, count: t.teased[0].count,
        split: `${by('band')} of the band’s own, ${by('other')} by other artists and ${by('unnamed')} with no artist named`,
        ordered: t.teased.every((r, i) => i === 0 || r.count <= t.teased[i - 1].count),
        sung: t.teased.filter((r) => r.kinds.some(([k]) => k === 'lyrics')).length };
    });
    const at = await page.evaluate(() => ({ rows: document.querySelectorAll('#teases .tz-row').length,
      head: document.querySelector('#teases .lede').textContent }));
    assert(want.all > 1000 && want.ordered, `${want.all} teases, ordered: ${want.ordered}`);
    assert(!want.sung, `${want.sung} songs on Most teased count a lyric quote`);
    assert(at.rows === 15, 'the chart opened with ' + at.rows + ' rows');
    assert(at.head.includes(want.all.toLocaleString('en-US')) && at.head.includes(String(want.nights))
      && at.head.includes(want.split), 'the head line reads ' + at.head);
    const first = await card();
    assert(first.name === want.top && first.picked.join() === want.top && first.mode === 'Most teased', `the card opened on ${first.name}`);
    assert(first.ones.length === want.count, `${first.ones.length} quotes listed for ${want.count}`);
    return `${want.all} teases on ${want.nights} nights, opening on ${first.name}`;
  });

  await r.check('TZ8', 'Teases files the band’s own segments with the band’s songs, apart from Tractorbeam Jam', async () => {
    const got = await page.evaluate(() => {
      const ctx = window.__hub.ctx(), q = ctx.derived.teases().quoted.map((r) => r.key);
      const find = (title) => q.find((k) => k.title.startsWith(title)) || {};
      return ['Tractorbeam (Eden)', 'History of the Disco Biscuits'].map((t) => [t, find(t).by, find(t).artist, find(t).song]);
    });
    assert(got.every(([, by, artist, song]) => by === 'band' && artist === '' && song === null), JSON.stringify(got));
    await go(page, 'teases');
    await sleep(300);
    const subs = await page.evaluate(() => [...document.querySelectorAll('#teases .tz-row .sb')].map((n) => n.textContent));
    assert(!subs.includes('The Disco Biscuits'), 'a row names the band as another artist: ' + subs.join(', '));
    return got.map(([t]) => t).join(', ') + ': Biscuits segments';
  });

  await r.check('TZ2', 'Teases shows only parsed facts: each song quoted is a title and artist, never a note', async () => {
    const leak = await page.evaluate(async () => {
      const raw = await (await fetch('data.json')).json();
      const strings = raw.teased.filter((q) => typeof q !== 'number').flat();
      return { long: strings.filter((x) => x.length > 60), keys: Object.keys(raw).filter((k) => /annot/i.test(k)) };
    });
    assert(!leak.long.length && !leak.keys.length, 'data.json carries ' + JSON.stringify(leak));
    return 'titles and artists only';
  });

  await r.check('TZ3', 'Each chart switches the list, and a quote opens in Inside one show on the song it was in', async () => {
    await go(page, 'teases');
    await sleep(300);
    await page.locator('#teases .tz-opts button', { hasText: 'Carries teases' }).click();
    await sleep(250);
    const host = await card();
    const want = await page.evaluate(() => {
      const ctx = window.__hub.ctx(), r = ctx.derived.teases().hosts[0], t = r.list[0];
      return { name: ctx.data.songs[r.key].title, date: t.show.date, song: ctx.data.songs[t.host].title };
    });
    assert(host.name === want.name && host.mode === 'Carries teases', `the card shows ${host.name}, not ${want.name}`);
    await page.locator('#teases .tz-opts button', { hasText: 'Biscuits inside others' }).click();
    await sleep(250);
    const inside = await page.evaluate(() => [...document.querySelectorAll('#teases .tz-row')].length);
    assert(inside > 0, 'the Biscuits-inside chart is empty');
    await page.locator('#teases .tz-opts button', { hasText: 'Lyric quotes' }).click();
    await sleep(250);
    const sung = await card();
    const top = await page.evaluate(() => window.__hub.ctx().derived.teases().lyrics[0].key.title);
    assert(sung.mode === 'Lyric quotes' && sung.name === top, `the lyric-quote card shows ${sung.name}, not ${top}`);
    await page.locator('#teases .tz-opts button', { hasText: 'Carries teases' }).click();
    await sleep(250);
    await page.locator('#teases .tz-one').first().locator('button.tz-open').click();
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    await sleep(300);
    const got = await page.evaluate(() => {
      const v = window.__hub.view('one-show');
      return { date: v.show.date, song: window.__hub.ctx().data.songs[v.show.tracks[v.cursor].song].title };
    });
    assert(got.date === want.date && got.song === want.song, `opened ${got.date} on ${got.song}, not ${want.date} on ${want.song}`);
    return `${want.name} → ${got.date}, ${got.song}`;
  });

  for (const [id, label, pick] of [
    ['TZ4', 'The most-teased song', 'teased'], ['TZ5', 'The song that carries the most', 'hosts'],
    ['TZ6', 'The Biscuits song most teased inside others', 'inside']]) {
    await r.check(id, `Try · ${label} lands on the top of its chart and names it`, async () => {
      const want = await page.evaluate((key) => {
        const ctx = window.__hub.ctx(), r = ctx.derived.teases()[key][0];
        return { name: key === 'hosts' ? ctx.data.songs[r.key].title : r.key.title, count: r.count };
      }, pick);
      const at = await press(label);
      assert(at.name === want.name && at.said.startsWith(want.name), 'the answer reads ' + at.said);
      assert(at.said.includes(`${want.count} `), `the answer does not count ${want.count}: ` + at.said);
      return at.said;
    });
  }

  await r.check('TZ7', 'Try · The newest tease lands on the newest night with a tease', async () => {
    const want = await page.evaluate(() => { const a = window.__hub.ctx().derived.teases().all; return a[a.length - 1].show.date; });
    const at = await press('The newest tease');
    assert(at.said.startsWith(want) && at.ones.includes(want), 'the answer reads ' + at.said);
    return at.said;
  });
  await ctx.close();
}

{
  // Every show draws each night as its fingerprint: a simpler disc at full-wall density, the whole
  // one where the cell can hold it, under the pointer and in the panel; the source's own unfinished
  // marks; the keyboard path; and the look-alike families (held back from the public page, so this
  // block runs on the preview page).
  const { page, ctx } = await open('/', { base: previewBase });
  const arrange = async (name) => {
    await page.locator(`#every-show .switch button[data-layout="${name}"]`).click();
    await sleep(2300);
  };
  const discAt = (i) => page.evaluate((n) => {
    const v = window.__hub.view('every-show');
    scrollBy(0, v.cv.getBoundingClientRect().top + v.L.y[n] - innerHeight / 2);
    const b = v.cv.getBoundingClientRect();
    return { x: b.left + v.L.x[n], y: b.top + v.L.y[n] };
  }, i);

  await r.check('SF1', 'Every show draws the whole fingerprint by date, every night once and in date order', async () => {
    await go(page, 'every-show');
    await arrange('date');
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), n = v.ctx.data.shows.length, W = v.cv.clientWidth, H = v.cv.clientHeight;
      const ids = [...Array(n).keys()];
      const out = ids.filter((i) => !(v.L.x[i] > 0 && v.L.x[i] < W && v.L.y[i] > 0 && v.L.y[i] < H));
      const read = [...ids].sort((a, b) => v.L.y[a] - v.L.y[b] || v.L.x[a] - v.L.x[b]);
      const cells = new Set(ids.map((i) => v.L.x[i] + ':' + v.L.y[i]));
      return { n, out: out.length, inOrder: read.every((i, k) => i === k), cells: cells.size, whole: v.L.pitch * 0.48 >= window.HUB.fingerprintGlyph.SMALL_BELOW, pitch: v.L.pitch };
    });
    assert(got.n === TOTAL.shows && !got.out && got.inOrder && got.cells === got.n && got.whole, JSON.stringify(got));
    return `${got.n} discs at ${got.pitch} px by date`;
  });

  await r.check('SF2', 'The fingerprints read unfinished from the source’s own marks', async () => {
    const got = await page.evaluate(() => {
      const ctx = window.__hub.ctx(), fp = ctx.derived.fingerprints(), M = window.HUB.MARKS;
      const shows = ctx.derived.countable(), count = (bit) => shows.reduce((a, s) => a + s.tracks.filter((t) => t.marks & bit).length, 0);
      return { open: [fp.prints.reduce((a, f) => a + f.open, 0), count(M.unfinished)] };
    });
    for (const [k, [a, b]] of Object.entries(got)) assert(a === b && a > 0, `${k}: ${a} drawn, ${b} in the source`);
    return `${got.open[0]} unfinished`;
  });

  await r.check('SF3', 'Pointing at a disc draws it whole and reads it in the panel; clicking keeps it, and Open this show opens it', async () => {
    await go(page, 'every-show');
    await arrange('date');
    const want = await page.evaluate(() => window.__hub.ctx().derived.fingerprints().prints.find((f) => f.allTimers && f.open).show);
    const at = await discAt(want.i);
    await page.mouse.move(at.x, at.y);
    await sleep(200);
    const read = await page.evaluate(() => ({ hover: window.__hub.view('every-show').hover, big: !!document.querySelector('#every-show .es-panel .es-big'),
      panel: document.querySelector('#every-show .es-panel').textContent }));
    assert(read.hover === want.i && read.big, 'the night under the pointer: ' + JSON.stringify(read));
    assert(read.panel.includes(want.date) && /all-timer/.test(read.panel) && /Left unfinished/.test(read.panel), 'the panel reads ' + read.panel);
    assert(!/null|undefined|NaN/.test(read.panel), 'the panel prints a stray value: ' + read.panel);
    await page.mouse.click(at.x, at.y);
    await sleep(300);
    assert((await page.evaluate(() => window.__hub.state().show)) === want.i, 'the click did not keep the night');
    await page.locator('#every-show .es-panel [data-open]').click();
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    const opened = await page.evaluate(() => window.__hub.view('one-show').show.date);
    assert(opened === want.date, `opened ${opened}, not ${want.date}`);
    return want.date;
  });

  await r.check('SF4', 'The wall walks by keyboard: arrows move between nights and read each in the panel, Enter keeps one', async () => {
    await go(page, 'every-show');
    await arrange('date');
    // Load a night with another beside it on its row, so the second arrow has somewhere to go.
    await page.evaluate(() => {
      const v = window.__hub.view('every-show'), i = v.ctx.data.shows.findIndex((s, k) => s.tracks.length && v.L.y[k] === v.L.y[k + 1]);
      window.HUB.store.set({ show: i, cursor: 0 }, 'test');
    });
    await page.locator('#every-show canvas').first().focus();
    await page.keyboard.press('ArrowRight');
    const first = await page.evaluate(() => ({ hover: window.__hub.view('every-show').hover, loaded: window.__hub.state().show }));
    await page.keyboard.press('ArrowRight');
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), s = v.ctx.data.shows[v.hover];
      return { hover: v.hover, date: s.date, panel: document.querySelector('#every-show .es-panel .es-date')?.textContent };
    });
    assert(first.hover === first.loaded, 'the first arrow did not start on the loaded night: ' + JSON.stringify(first));
    assert(got.hover === first.hover + 1 && got.panel === got.date, 'the second arrow: ' + JSON.stringify({ first, got }));
    await page.keyboard.press('Enter');
    await sleep(200);
    assert((await page.evaluate(() => window.__hub.state().show)) === got.hover, 'Enter did not keep the night');
    return got.date;
  });

  await r.check('SF5', 'Look-alikes places every night once, biggest family first, coloured by drummer era', async () => {
    await go(page, 'every-show');
    await arrange('alike');
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), fams = v.fp.families(), n = v.ctx.data.shows.length, W = v.cv.clientWidth, H = v.cv.clientHeight;
      const ids = [...Array(n).keys()];
      const inside = ids.filter((i) => v.L.x[i] > 0 && v.L.x[i] < W && v.L.y[i] > 0 && v.L.y[i] < H).length;
      const read = [...ids].sort((a, b) => v.L.y[a] - v.L.y[b] || v.L.x[a] - v.L.x[b]);
      const legend = [...document.querySelectorAll('#every-show .legend span')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | ');
      return { layout: v.layout, n, inside, cells: new Set(ids.map((i) => v.L.x[i] + ':' + v.L.y[i])).size, first: fams[0].length,
        leads: JSON.stringify(read.slice(0, fams[0].length).sort((a, b) => a - b)) === JSON.stringify(fams[0].map((f) => f.show.i).sort((a, b) => a - b)),
        sorted: fams.every((f, k) => !k || f.length <= fams[k - 1].length), legend };
    });
    assert(got.layout === 'alike' && got.inside === got.n && got.cells === got.n && got.leads && got.sorted && got.first > 10, JSON.stringify(got));
    assert(/drummer era/.test(got.legend) && /Allen era/.test(got.legend) && !/setlist rarity/.test(got.legend) && !/no votes/.test(got.legend), 'the legend reads ' + got.legend);
    await showAllTries(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'The biggest family of look-alikes' }).click();
    await sleep(300);
    const said = await page.locator('#every-show .try-answer').textContent();
    assert(said.startsWith(`${got.first} nights`), 'the answer reads ' + said);
    return `${got.n} nights, biggest family ${got.first}`;
  });
  await ctx.close();
}

{
  // Every show opens on the clock: every counted night a light in the mark's solid, with Eras of
  // look-alikes as the second arrangement (modules/every-show-3d.js).
  const { page, ctx, log } = await open('/');
  // Where night i's light sits on screen, scrolled into view.
  const lightAt = (i) => page.evaluate((n) => {
    const v = window.__hub.view('every-show'), j = v.solid.b.k[n];
    v.cv.scrollIntoView({ block: 'center' });
    const s = v.solid.sky.screenOf(j), b = v.cv.getBoundingClientRect();
    return s && { x: b.left + s[0], y: b.top + s[1] };
  }, i);
  // Every counted night's place in the arrangement on screen, as [date, piece it stands in, piece its date belongs to].
  const places = () => page.evaluate(() => {
    const v = window.__hub.view('every-show'), M = window.HUB.markSolid, L = window.HUB.lineup;
    return v.solid.b.list.map((s, j) => { const [u, w, z] = v.solid.sky.worldOf(j); return [s.date, M.pieceAt(u, w), M.pieceOf(s.date, L), `${u},${w},${z}`]; });
  });
  const arrange = async (name) => {
    await page.locator(`#every-show .switch button[data-layout="${name}"]`).click();
    await sleep(2300);
  };

  await r.check('ES3D-1', 'Every show opens on the clock: every counted night its own place, each era in its own piece of the mark, the years clockwise', async () => {
    await go(page, 'every-show');
    await sleep(800);
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), d = v.ctx.derived;
      const spokes = window.HUB.everyShow3d.clock(v.ctx, 'rating').spokes;
      return { layout: v.layout, nights: v.solid.b.list.length, counted: d.countable().length, h: v.cv.clientHeight,
        clockwise: [0, 1, 2].every((p) => spokes.filter((s) => s.piece === p).every((s, k, a) => !k || s.year > a[k - 1].year && s.a0 >= a[k - 1].a1 - 1e-9)),
        pressed: document.querySelector('#every-show .switch button[aria-pressed="true"]').dataset.layout };
    });
    assert(got.layout === 'clock' && got.pressed === 'clock' && got.nights === got.counted && got.h >= 360 && got.clockwise, JSON.stringify(got));
    const at = await places();
    const wrong = at.filter(([, here, want]) => here !== want);
    assert(!wrong.length, 'nights outside their era’s piece: ' + wrong.slice(0, 5).map((x) => x[0]).join(', '));
    assert(new Set(at.map((x) => x[3])).size === at.length, 'two nights share a place');
    assert(at.filter((x) => x[2] === -1).map((x) => x[0]).join(',') === '2005-09-13,2005-11-18,2005-11-19', 'the guest-drummer nights are not the channel’s');
    return `${at.length} nights`;
  });

  await r.check('ES3D-2', 'The clock’s depth switch moves the nights to a new fact read against their own year, each still in its own piece', async () => {
    await go(page, 'every-show');
    const before = (await places()).map((x) => x[3]);
    await page.locator('#every-show button[data-depth="segues"]').click();
    await sleep(2300);
    const after = await places();
    const moved = after.filter((x, k) => x[3] !== before[k]).length;
    const pressed = await page.evaluate(() => document.querySelector('#every-show button[data-depth][aria-pressed="true"]').dataset.depth);
    assert(pressed === 'segues' && moved > after.length / 4 && after.every(([, here, want]) => here === want), JSON.stringify({ pressed, moved }));
    await page.locator('#every-show button[data-depth="rating"]').click();
    return `${moved} nights moved`;
  });

  await r.check('ES3D-3', 'Pointing at a light reads it in the panel with lines to its three closest look-alikes; clicking keeps it; Open this show opens it', async () => {
    await go(page, 'every-show');
    await sleep(5000);   // the arrival's swing round to face the mark
    // The first night with a setlist whose light is the front one at its own place.
    const want = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), sky = v.solid.sky;
      v.cv.scrollIntoView({ block: 'center' });
      const j = v.solid.b.list.findIndex((s, k) => { const p = sky.screenOf(k); return s.tracks.length && p && sky.find(p[0], p[1]) === k; });
      return { i: v.solid.b.list[j].i, date: v.solid.b.list[j].date };
    });
    const at = await lightAt(want.i);
    await page.mouse.move(at.x, at.y);
    await sleep(250);
    const read = await page.evaluate(() => {
      const v = window.__hub.view('every-show');
      return { hover: v.hover, like: v.solid.like.length, panel: document.querySelector('#every-show .es-panel').textContent, big: !!document.querySelector('#every-show .es-panel .es-big') };
    });
    assert(read.hover === want.i && read.big && read.like === 3, JSON.stringify({ ...read, panel: undefined }));
    assert(read.panel.includes(want.date) && /Reads most like/.test(read.panel), 'the panel reads ' + read.panel);
    await page.mouse.click(at.x, at.y);
    await sleep(300);
    assert((await page.evaluate(() => window.__hub.state().show)) === want.i, 'the click did not keep the night');
    await page.locator('#every-show .es-panel [data-open]').click();
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    return want.date;
  });

  await r.check('ES3D-4', 'Dragging turns the mark and picks nothing; ↺ face on turns it back', async () => {
    await go(page, 'every-show');
    await sleep(5000);   // the arrival's swing round to face the mark
    const box = await page.evaluate(() => { const v = window.__hub.view('every-show'); v.cv.scrollIntoView({ block: 'center' }); const b = v.cv.getBoundingClientRect(); return { x: b.left + 40, y: b.top + 40 }; });
    const was = await page.evaluate(() => window.__hub.state().show);
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 40, { steps: 8 });
    await page.mouse.up();
    await sleep(200);
    const turned = await page.evaluate(() => ({ ...window.__hub.view('every-show').solid.sky.S.cam, show: window.__hub.state().show }));
    assert(turned.yaw > 0.5 && turned.pitch > 0.1 && turned.show === was, 'the drag: ' + JSON.stringify(turned));
    await page.locator('#every-show button', { hasText: 'face on' }).click();
    await sleep(1800);
    const back = await page.evaluate(() => window.__hub.view('every-show').solid.sky.S.cam);
    assert(Math.abs(back.yaw) < 1e-6 && Math.abs(back.pitch) < 1e-6, 'face on: ' + JSON.stringify(back));
    return `turned to ${turned.yaw.toFixed(2)}`;
  });

  await r.check('ES3D-5', 'In the solid, left and right walk the nights in date order and read each; Enter keeps one; ] turns it', async () => {
    await go(page, 'every-show');
    await page.evaluate(() => window.HUB.store.set({ show: window.__hub.ctx().data.shows.find((s) => s.date === '2001-12-31').i, cursor: 0 }, 'test'));
    await page.locator('#every-show canvas').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), list = v.solid.b.list, j = v.solid.b.k[v.hover];
      return { date: list[j].date, before: list[j - 1].date, panel: document.querySelector('#every-show .es-panel .es-date')?.textContent };
    });
    assert(got.before === '2001-12-31' && got.panel === got.date, JSON.stringify(got));
    await page.keyboard.press('Enter');
    await sleep(200);
    const kept = await page.evaluate(() => window.__hub.ctx().data.shows[window.__hub.state().show].date);
    const yaw = await page.evaluate(async () => { const s = window.__hub.view('every-show').solid.sky.S.cam.yaw; return s; });
    await page.keyboard.press(']');
    const yaw2 = await page.evaluate(() => window.__hub.view('every-show').solid.sky.S.cam.yaw);
    assert(kept === got.date && yaw2 > yaw, JSON.stringify({ kept, yaw, yaw2 }));
    return got.date;
  });

  await r.check('ES3D-6', 'Eras of look-alikes keeps each night in its era’s piece, names all but a few counted nights, and joins the bridges across the channel', async () => {
    await go(page, 'every-show');
    await arrange('eras');
    const at = await places();
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), E = window.HUB.everyShow3d.eras(v.ctx);
      return { layout: v.layout, links: E.links.length, bridges: E.bridges, crossing: E.links.every((l) => l[2] === (window.HUB.markSolid.pieceOf(v.solid.b.list[l[0]].date, window.HUB.lineup) !== window.HUB.markSolid.pieceOf(v.solid.b.list[l[1]].date, window.HUB.lineup))),
        missing: window.HUB.everyShow3d.unnamed(v.ctx), counted: v.solid.b.list.length, legend: [...document.querySelectorAll('#every-show .legend span')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | '),
        depth: document.querySelector('#every-show [aria-label="Toward you on the clock"]').hidden };
    });
    assert(got.layout === 'eras' && at.every(([, here, want]) => here === want) && new Set(at.map((x) => x[3])).size === at.length, 'eras: ' + JSON.stringify(got));
    // A show the archive gained since constellation.json was made still gets a place (ES3D-8); only once
    // more than 2% of counted nights are unnamed is the file too stale to read as the eras.
    assert(got.missing.length <= Math.floor(0.02 * got.counted), `constellation.json does not name ${got.missing.length} of ${got.counted} counted nights (${got.missing.slice(0, 3).join(', ')}): run node hub/make-constellation.mjs`);
    assert(got.links > 1000 && got.bridges > 100 && got.bridges < got.links / 2 && got.crossing, JSON.stringify(got));
    assert(/another era/.test(got.legend) && !/hub to rim/.test(got.legend) && got.depth, 'the legend reads ' + got.legend);
    await showAllTries(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'The nights between drummers' }).click();
    await sleep(300);
    const lit = await page.evaluate(() => { const v = window.__hub.view('every-show'); return [...v.lit].map((i) => v.ctx.data.shows[i].date).sort().join(','); });
    assert(lit === '2005-09-13,2005-11-18,2005-11-19', 'between drummers lit ' + lit);
    return `${got.bridges} bridges of ${got.links} joins`;
  });

  await r.check('ES3D-7', 'Switching from the solid to a flat wall and back keeps every night', async () => {
    await go(page, 'every-show');
    await arrange('date');
    const flat = await page.evaluate(() => { const v = window.__hub.view('every-show'); return { layout: v.layout, n: v.L.x.length }; });
    await arrange('clock');
    const back = await page.evaluate(() => window.__hub.view('every-show').layout);
    assert(flat.layout === 'date' && flat.n === TOTAL.shows && back === 'clock' && !log.errors.length, JSON.stringify({ flat, back, errors: log.errors }));
    return 'date and back';
  });
  await ctx.close();
}

{
  // A night the kept arrangement does not name (here one dated into next year) still gets its own place.
  // The kept arrangement runs to 2026-10-31, so every real night added since is unnamed too.
  const { page, ctx, log } = await open('/nextyear/');
  await r.check('ES3D-8', 'A night newer than constellation.json still gets its own place on the clock and in the eras', async () => {
    await go(page, 'every-show');
    const got = await page.evaluate(() => {
      const v = window.__hub.view('every-show'), E3 = window.HUB.everyShow3d, n = v.solid.b.list.length;
      const key = (p, j) => `${p[3 * j]},${p[3 * j + 1]},${p[3 * j + 2]}`;
      const clock = E3.clock(v.ctx, 'rating').pos, eras = E3.eras(v.ctx).pos;
      const last = v.solid.b.list[n - 1];
      return { n, last: last.date, missing: E3.unnamed(v.ctx), clock: new Set([...Array(n).keys()].map((j) => key(clock, j))).size,
        eras: new Set([...Array(n).keys()].map((j) => key(eras, j))).size,
        inside: window.HUB.markSolid.pieceAt(eras[3 * (n - 1)], eras[3 * (n - 1) + 1]) === window.HUB.markSolid.LEFT };
    });
    assert(got.missing.includes(got.last) && got.missing.every((d) => d > '2026-10-31') && got.clock === got.n && got.eras === got.n && got.inside && !log.errors.length, JSON.stringify(got));
    return got.last;
  });
  await ctx.close();
}

{
  // Under reduced motion the solid opens still and assembled, and switching arrangement is a cut.
  const { page, ctx, log } = await open('/', { reducedMotion: 'reduce' });
  await r.check('ES3D-RM', 'Reduced motion: the clock opens assembled with no loop, and switching to the eras is a cut', async () => {
    await go(page, 'every-show');
    await sleep(600);
    const lit = () => page.evaluate(() => {
      const v = window.__hub.view('every-show'), g = v.cv.getContext('2d'), { width: w, height: h } = v.cv, px = g.getImageData(0, 0, w, h).data;
      let n = 0; for (let k = 3; k < px.length; k += 16) if (px[k] > 40) n++;
      return n;
    });
    const a = await lit();
    assert((await hub(page, () => window.__hub.loops())) === 0 && a > 2000, 'clock: loops ' + (await hub(page, () => window.__hub.loops())) + ', lit ' + a);
    await page.locator('#every-show .switch button[data-layout="eras"]').click();
    const quiet = await page.evaluate(() => ({ layout: window.__hub.view('every-show').layout, loops: window.__hub.loops() }));
    assert(quiet.layout === 'eras' && quiet.loops === 0 && (await lit()) > 2000 && !log.errors.length, JSON.stringify(quiet) + log.errors.join(' | '));
    return `${a} lit samples`;
  });
  await ctx.close();
}

{
  // When the clock stops the loop mid-arrival, the mark settles at once and the arrangement still switches.
  const { page, ctx, log } = await open('/');
  await r.check('ES3D-STILL', 'When the clock stops drawing frames mid-arrival, the clock faces the reader and switching to the eras is a cut', async () => {
    await go(page, 'every-show');
    await sleep(300);
    await page.evaluate(() => window.HUB.clock.degrade(3));
    const places = () => page.evaluate(() => {
      const sky = window.__hub.view('every-show').solid.sky, at = [];
      for (let j = 0; j < sky.N; j++) at.push(sky.screenOf(j));
      return { cam: { ...sky.S.cam }, home: sky.HOME, at };
    });
    const a = await places();
    const faced = Object.keys(a.home).every((k) => Math.abs(a.cam[k] - a.home[k]) < 1e-6);
    await page.locator('#every-show .switch button[data-layout="eras"]').click();
    const b = await places();
    const moved = a.at.filter((p, j) => p && b.at[j] && Math.hypot(p[0] - b.at[j][0], p[1] - b.at[j][1]) > 2).length;
    const loops = await hub(page, () => window.__hub.loops());
    assert(faced && moved > a.at.length * 0.5 && loops === 0 && !log.errors.length,
      JSON.stringify({ cam: a.cam, moved, n: a.at.length, loops }) + log.errors.join(' | '));
    return `${moved} of ${a.at.length} nights moved to the eras`;
  });
  await ctx.close();
}

// ---------- The night badge: a night's fingerprint beside its date ----------
{
  const { page, ctx } = await open('/');
  // How far from the middle a drawing reaches: the outermost painted pixel, in px of the drawing.
  const reach = `(cv) => { const g = cv.getContext('2d'), { width: w, height: h } = cv, px = g.getImageData(0, 0, w, h).data, k = w / parseFloat(cv.style.width);
    let far = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) far = Math.max(far, Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2));
    return far / k; }`;

  await r.check('NB1', 'The night badge sits beside the date in Inside one show and beside each show in search', async () => {
    await page.evaluate(() => window.HUB.hub.openShow(window.__hub.ctx().data.shows.find((s) => s.date === '2001-09-01').i));
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    const head = await page.evaluate(() => document.querySelector('#one-show .inv-head .night-badge')?.getBoundingClientRect().width);
    assert(head === 56, 'the header badge is ' + head + ' px');
    await page.locator('#search-input').fill('Wetlands');
    await sleep(150);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.search-option')].map((o) => ({
      text: o.textContent, badge: o.querySelector('.night-badge')?.getBoundingClientRect().width || 0 })));
    const shows = rows.filter((o) => /^\d{4}-\d\d-\d\d/.test(o.text));
    assert(shows.length && shows.every((o) => o.badge === 24), 'show rows: ' + JSON.stringify(shows));
    assert(rows.filter((o) => !/^\d{4}-\d\d-\d\d/.test(o.text)).every((o) => !o.badge), 'a song or place row has a badge: ' + JSON.stringify(rows));
    await page.locator('#search-input').fill('');
    return `56 px header, ${shows.length} search rows at 24 px`;
  });

  await r.check('NB2', 'Badges in a list share one outer edge, nothing is drawn outside the ring, and a night with no setlist still has its badge', async () => {
    const got = await page.evaluate((src) => {
      const far = eval(src), ctx = window.__hub.ctx(), fp = ctx.derived.fingerprints(), B = window.HUB.nightBadge;
      const withSongs = fp.prints.filter((f) => f.songs);
      const short = withSongs.reduce((a, f) => (f.songs < a.songs ? f : a)), long = withSongs.reduce((a, f) => (f.songs > a.songs ? f : a));
      const open = withSongs.filter((f) => f.open).reduce((a, f) => (f.open > a.open ? f : a));
      const none = fp.prints.find((f) => !f.songs);
      const at = (f) => far(B.make(ctx, f.show, 56));
      // The wall's own drawing of the night with the most unfinished plays reaches no further than its ring.
      const cv = document.createElement('canvas'), g = window.HUB.setCanvasSize(cv, 60, 60); cv.style.width = '60px';
      window.HUB.fingerprintGlyph.draw(g, open, 30, 30, 28, ctx.palette, 'rarity');
      return { short: [short.songs, at(short)], long: [long.songs, at(long)], none: [none.show.date, at(none)], open: [open.open, far(cv)] };
    }, reach);
    assert(Math.abs(got.short[1] - got.long[1]) <= 1, 'a short and a long night reach different edges: ' + JSON.stringify(got));
    assert(got.long[1] <= 28.5, 'a badge spills out of its square: ' + JSON.stringify(got));
    assert(got.none[1] > 18 && got.none[1] <= 28.5, 'the no-setlist badge: ' + JSON.stringify(got));
    assert(got.open[1] <= 28 * 0.94 + 1, 'something is drawn outside the ring: ' + JSON.stringify(got));
    return JSON.stringify(got);
  });

  await r.check('NB4', 'A night with a setlist outside the count gets its fingerprint, not the no-setlist ring, and the wall keeps counted nights only', async () => {
    const got = await page.evaluate(() => {
      const ctx = window.__hub.ctx(), fp = ctx.derived.fingerprints(), B = window.HUB.nightBadge;
      const before = fp.prints.length, s = ctx.data.shows.find((x) => !x.countable && x.tracks.length);
      const pixels = (cv) => [...cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data].join();
      const empty = document.createElement('canvas'), g = window.HUB.setCanvasSize(empty, 56, 56);
      window.HUB.fingerprintGlyph.drawEmpty(g, 28, 28, 28, ctx.palette);
      const badge = B.make(ctx, s, 56);
      return { date: s.date, songs: fp.of(s).songs, tracks: s.tracks.length, dashed: pixels(badge) === pixels(empty),
        prints: [before, fp.prints.length, ctx.derived.countable().length] };
    });
    assert(got.songs === got.tracks && !got.dashed, 'the uncounted night ' + JSON.stringify(got));
    assert(got.prints[0] === got.prints[1] && got.prints[1] === got.prints[2], 'the wall\'s prints changed: ' + JSON.stringify(got));
    return `${got.date}: ${got.songs} songs drawn`;
  });

  await r.check('NB3', 'The mark parts and closes beside the loading line, and holds still with reduced motion', async () => {
    const parts = (rm) => page.evaluate(async (still) => {
      window.HUB.storage.set('motion', still ? 'off' : 'on');
      const mk = window.HUB.nightBadge.loading(16);
      document.body.append(mk);
      const seen = new Set();
      for (let i = 0; i < 30; i++) { await new Promise((f) => setTimeout(f, 70)); seen.add(mk.querySelector('g').getAttribute('transform')); }
      mk.remove();
      localStorage.removeItem('long-segue:motion');
      return [...seen].length;
    }, rm);
    const moving = await parts(false), still = await parts(true);
    assert(moving > 3 && still <= 1, `moving: ${moving} positions, reduced motion: ${still}`);
    return `${moving} positions in 2 s; still under reduced motion`;
  });

  await ctx.close();
}

// ---------- The fingerprint card: what a large fingerprint shows, opened from it or from "What's this?" ----------
{
  const card = (page) => page.evaluate(() => { const d = document.querySelector('dialog.fp-sheet'), b = d && d.getBoundingClientRect();
    return d && { open: d.open, title: d.querySelector('h2').textContent, parts: [...d.querySelectorAll('.fp-parts li > span:last-child')].map((n) => n.textContent),
      facts: [...d.querySelectorAll('.fp-facts li')].map((n) => n.textContent), chips: d.querySelectorAll('.fp-art [data-part]').length,
      fits: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight && d.scrollWidth <= d.clientWidth }; });
  const show = (page, date) => page.evaluate((d) => window.HUB.hub.openShow(window.__hub.ctx().data.shows.find((s) => s.date === d).i), date);
  const { page, ctx } = await open('/');

  await r.check('FC1', 'The fingerprint in Inside one show opens its card by keyboard, says that night’s own facts, and Escape gives focus back', async () => {
    await show(page, '2001-09-01');
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    const ask = page.getByRole('button', { name: "What's this? The fingerprint for 2001-09-01" });
    await ask.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: /^2001-09-01, Wetlands/ }).waitFor({ timeout: 3000 });
    const got = await card(page);
    const want = await page.evaluate(() => { const s = window.__hub.ctx().data.shows.find((x) => x.date === '2001-09-01'), d = window.__hub.ctx().derived;
      return { songs: s.tracks.length, segued: s.tracks.filter((t, k) => d.segueAt(s, k)).length, allTimers: s.allTimers, gap: d.rarity().of(s).avg.toFixed(1) }; });
    assert(got.parts.length === 4 && got.chips === 4 && /clockwise/.test(got.parts[0]) && /stopped/.test(got.parts[1]) && /all-timer/.test(got.parts[2]) && /rare/.test(got.parts[3]), JSON.stringify(got));
    assert(got.facts[0] === `${want.songs} songs, ${want.segued} segued into the next` && got.facts[1].startsWith(`${want.allTimers} all-timers: `) && got.facts[2].includes(`${want.gap} setlists`), JSON.stringify([got.facts, want]));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.fp-sheet'), null, { timeout: 3000 });
    assert(await ask.evaluate((n) => n === document.activeElement), 'focus did not go back to the fingerprint');
    return got.facts.join(' | ');
  });

  await r.check('FC2', 'A song’s fingerprint opens its card in Top songs, Song connections and Longest takes, and leaving the page closes it', async () => {
    const song = await page.evaluate(() => window.__hub.ctx().data.songs.findIndex((s) => s.title === 'Basis for a Day'));
    for (const id of ['top-songs', 'connections', 'timelines']) {
      await go(page, id);
      await page.evaluate((i) => window.__hub.ctx().store.set({ song: i }, 'test'), song);
      await page.locator(`#${id} .fp-ask`).click();
      const got = await card(page);
      const want = await page.evaluate((i) => { const x = window.__hub.ctx().derived.songSegues().get(i); return `${x.segued} of ${x.plays} plays`; }, song);
      assert(got && got.open && got.title === 'Basis for a Day' && got.parts.length === 4 && got.chips === 4 && /Sammy, then Allen, then Marlon/.test(got.parts[2]), id + ': ' + JSON.stringify(got));
      assert(got.facts.some((t) => t.includes(want)), `${id}: ${want} is not in ${JSON.stringify(got.facts)}`);
      await page.evaluate(() => window.__hub.open('home'));
      await page.waitForFunction(() => !document.querySelector('dialog.fp-sheet'), null, { timeout: 3000 });
    }
    return 'three views, one card';
  });

  await r.check('FC3', 'Every show opens coloured by setlist rarity; its "What\'s this?" opens the card, which says so when fan rating is on', async () => {
    await go(page, 'every-show');
    const legend = () => page.evaluate(() => [...document.querySelectorAll('#every-show .legend > span')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | '));
    const first = await legend();
    assert(/setlist rarity/.test(first) && /not scored/.test(first) && /What's this\?/.test(first) && !/one arc a song|played before/.test(first), 'the legend reads ' + first);
    const ask = page.locator('#every-show .legend button.link');
    await ask.click();
    const plain = await card(page);
    await page.keyboard.press('Escape');
    await page.locator('#every-show .switch button', { hasText: 'colour by fan rating' }).click();
    await ask.click();
    const rated = await card(page);
    await page.keyboard.press('Escape');
    assert(plain.parts.length === 4 && !plain.facts.some((t) => /fan rating/.test(t)) && rated.facts.some((t) => /coloured by fan rating/.test(t)), JSON.stringify([plain, rated]));
    const thin = await page.evaluate(() => { const c = window.__hub.ctx(), s = c.derived.setlists().find((x) => !c.derived.rarity().of(x));
      c.store.set({ show: s.i }, 'test'); return { date: s.date, min: c.derived.RARITY_MIN }; });
    await page.waitForFunction((d) => document.querySelector('#every-show .es-panel .es-date')?.textContent === d, thin.date, { timeout: 3000 });
    const asks = await page.locator('#every-show').getByRole('button', { name: /What's this\?/ }).count();
    assert(asks === 1, `${asks} ways to ask with a night picked`);
    await ask.click();
    const grey = await card(page);
    await page.keyboard.press('Escape');
    assert(grey.title.startsWith(thin.date) && grey.parts[3].includes(`under ${thin.min} songs played before, only one set, or not a counted show`), JSON.stringify([thin, grey]));
    return first;
  });

  await r.check('FC4', 'No night or song in the archive puts two of its card’s numbers on top of one another', async () => {
    const got = await page.evaluate(() => {
      const c = window.__hub.ctx(), F = window.HUB.fingerprintCard, S = window.HUB.songDisc, scale = S.scale(c.derived);
      const near = (spots) => { const a = Object.entries(spots).filter(([k, v]) => k !== 'big' && v !== null).map(([, v]) => v); let least = Infinity;
        a.forEach((p, i) => a.slice(i + 1).forEach((q) => { const d = Math.abs(p - q) % (2 * Math.PI); least = Math.min(least, d, 2 * Math.PI - d); })); return least; };
      const nights = c.data.shows.filter((s) => s.tracks.length).map((s) => near(F.nightSpots(c.derived.fingerprints().of(s))));
      const songs = c.data.songs.map((_, i) => near(F.songSpots(S.layout(c.derived.songYearly().get(i) || new Map(), scale, 200), scale)));
      return { nights: nights.length, songs: songs.length, least: Math.min(...nights, ...songs) };
    });
    // Two numbers 20 px across, 112 px out from the middle, touch at 0.18 radians.
    assert(got.least >= 0.18, JSON.stringify(got));
    return JSON.stringify(got);
  });

  await r.check('FC6', 'The card closes when another night or song loads under it, so it never describes one that is no longer on the page', async () => {
    const gone = () => page.waitForFunction(() => !document.querySelector('dialog.fp-sheet'), null, { timeout: 3000 });
    const at = (hash) => page.waitForFunction((h) => location.hash === h, hash, { timeout: 3000 });
    const loaded = () => page.evaluate(() => { const { ctx, state } = window.__hub; return ctx().data.shows[state().show].date; });
    await go(page, 'home');
    await show(page, '2001-09-01');
    await at('#one-show-2001-09-01');
    await show(page, '1999-05-11');
    await at('#one-show-1999-05-11');
    await page.locator('#one-show .fp-ask').click();
    const before = await card(page);
    assert(before.open && before.title.startsWith('1999-05-11'), JSON.stringify(before));
    await page.goBack();
    await at('#one-show-2001-09-01');
    await gone();
    const back = { night: await loaded(), focus: await page.evaluate(() => document.activeElement.tagName) };
    assert(back.night === '2001-09-01' && back.focus === 'H1', JSON.stringify(back));

    await go(page, 'every-show');
    await page.locator('#every-show .legend button.link').click();
    assert((await card(page)).title.startsWith('2001-09-01'), 'the legend’s card is not the loaded night');
    await page.evaluate(() => { location.hash = '#every-show-1999-05-11'; });
    await gone();
    assert(await loaded() === '1999-05-11', 'the address did not load its night');

    const [one, two] = await page.evaluate(() => ['Basis for a Day', 'Helicopters'].map((t) => window.__hub.ctx().data.songs.findIndex((s) => s.title === t)));
    for (const id of ['top-songs', 'connections', 'timelines']) {
      await go(page, id);
      await page.evaluate((song) => window.__hub.ctx().store.set({ song }, 'test'), one);
      await page.locator(`#${id} .fp-ask`).click();
      assert((await card(page)).title === 'Basis for a Day', id + ' opened another song’s card');
      await page.evaluate((song) => window.__hub.ctx().store.set({ song }, 'test'), two);
      await gone();
    }
    return 'a night by Back, a night by address, a song in three views';
  });

  await r.check('FC7', 'The rarest night’s card never says it is rarer than every scored night, and Every show’s answer on the newest one agrees with its card', async () => {
    const share = (text) => Number(/rarer than (\d+)% of/.exec(text)?.[1]);
    const want = await page.evaluate(() => { const c = window.__hub.ctx(), rarity = c.derived.rarity();
      const scored = c.data.shows.map((s) => rarity.of(s)).filter(Boolean), top = scored.reduce((a, b) => (b.avg > a.avg ? b : a));
      window.HUB.hub.openShow(top.show.i);
      return { date: top.show.date, share: Math.floor((100 * scored.filter((x) => x.avg < top.avg).length) / scored.length) }; });
    await page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    await page.locator('#one-show .fp-ask').click();
    const top = await card(page), topShare = share(top.facts.join(' | '));
    await page.keyboard.press('Escape');
    assert(top.title.startsWith(want.date) && topShare === want.share && topShare < 100, JSON.stringify([want, top]));

    await go(page, 'every-show');
    await page.locator('#every-show .try', { hasText: 'How rare was the newest night' }).click();
    const said = await page.locator('#every-show .try-answer').textContent();
    await page.locator('#every-show .legend button.link').click();
    const newest = await card(page);
    await page.keyboard.press('Escape');
    assert(said.includes(newest.title.slice(0, 10)) && share(said) === share(newest.facts.join(' | ')), JSON.stringify([said, newest]));
    return `${want.date}: rarer than ${topShare}%, the newest ${share(said)}%`;
  });
  await ctx.close();

  const phone = await open('/', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await r.check('FC5', 'On a phone the fingerprint is a thumb-sized target and its card stays on the screen, closed by a tap outside it', async () => {
    await show(phone.page, '2001-09-01');
    await phone.page.waitForFunction(() => window.__hub.active() === 'one-show', null, { timeout: 8000 });
    const ask = phone.page.locator('#one-show .fp-ask'), box = await ask.boundingBox();
    assert(box.width >= 44 && box.height >= 44, 'the target is ' + JSON.stringify(box));
    await ask.tap();
    const got = await card(phone.page);
    assert(got.open && got.fits, JSON.stringify(got));
    await phone.page.touchscreen.tap(4, 400);
    await phone.page.waitForFunction(() => !document.querySelector('dialog.fp-sheet'), null, { timeout: 3000 });
    return `${Math.round(box.width)} × ${Math.round(box.height)} px`;
  });
  await phone.ctx.close();
}

// ---------- Credit: a view an outside contributor had a hand in names its makers, and About names everyone ----------
{
  const { page, ctx } = await open('/');
  await r.check('CR1', 'A view by the site’s owner alone carries no credit line, and About the data names everyone who made a view', async () => {
    const wrong = [];
    for (const m of REGISTRY) {
      await go(page, m.id);
      const said = await page.locator(`#${m.id} .mod-by`).allTextContents();
      const outside = m.by.some((n) => n !== 'dommango');
      if (outside ? said.length !== 1 || !said[0].startsWith('Made by ') || !m.by.every((n) => said[0].includes(n)) : said.length) wrong.push(`${m.id}: ${said.join(' / ')}`);
    }
    assert(!wrong.length, 'credit lines: ' + wrong.join('; '));
    await go(page, 'about');
    const line = await page.locator('#about .about-contributors').textContent();
    const everyone = [...new Set(REGISTRY.flatMap((m) => m.by))];
    assert(line.startsWith('Views made by ') && everyone.every((n) => line.includes(n)), 'About credits: ' + line);
    return line;
  });
  // The real page with two views credited to someone else: one shared with the owner, one not.
  await r.check('CR2', 'A view an outside contributor made, alone or with the owner, names its makers at its foot', async () => {
    const credit = (html, id, by) => {
      const was = `id: '${id}', by: 'dommango'`;
      assert(html.split(was).length === 2, `${id} is not registered once in the page`);
      return html.replace(was, `id: '${id}', by: ${by}`);
    };
    await page.route(base + '/', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: credit(credit(await res.text(), 'timelines', "['dommango', 'a-friend']"), 'top-songs', "'a-friend'") });
    });
    await page.goto(base + '/');
    await page.waitForSelector('.tile');
    const foot = async (id) => { await go(page, id); return (await page.locator(`#${id} .mod-by`).allTextContents()).join(' / '); };
    const said = [await foot('timelines'), await foot('top-songs'), await foot('unfinished')];
    assert(JSON.stringify(said) === JSON.stringify(['Made by dommango and a-friend', 'Made by a-friend', '']), 'credit lines: ' + JSON.stringify(said));
    return said.slice(0, 2).join('; ');
  });
  await ctx.close();
}

// ---------- Held-back views: off the public page's menu, on the preview page's, reachable by address on both ----------
{
  const tileIds = (page) => page.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.dataset.id));
  // The Artifact skeleton adds [hidden]{display:none!important}; take it away so the page's own CSS has to do the hiding.
  const lookAlikes = (page) => page.evaluate(() => ({
    switch: [...document.querySelectorAll('#every-show .switch button')].some((b) => b.textContent === 'alike'),
    tries: [...document.querySelectorAll('#every-show .try')].map((t) => t.textContent) }));
  const { page, ctx } = await open('/');
  await r.check('HB1', 'The public page holds back Record book, Guests, Teases and Look-alikes: no tile, no Next link, but the address opens it', async () => {
    const tiles = await tileIds(page);
    assert(!tiles.some((id) => HELD.includes(id)), 'a held-back tile is on the home screen: ' + tiles.join(', '));
    const nexts = [];
    for (const id of VIEWS) {
      await go(page, id);
      const href = await page.locator(`#${id} .mod-more a`, { hasText: 'Next:' }).getAttribute('href');
      nexts.push([id, href.slice(1)]);
    }
    const toHeld = nexts.filter(([, n]) => HELD.includes(n));
    assert(!toHeld.length, 'Next leads to a held-back view: ' + JSON.stringify(toHeld));
    await go(page, 'every-show');
    const fp = await lookAlikes(page);
    assert(!fp.switch && !fp.tries.some((t) => /look-alike/i.test(t)), 'Look-alikes is offered: ' + JSON.stringify(fp));
    await go(page, 'teases');
    assert(await page.locator('#teases h1').textContent() === 'Teases', 'the #teases address did not open Teases');
    return `${tiles.length} tiles; ${HELD.length} held back, each still open by its address`;
  });
  await ctx.close();

  const soon = await open('/');
  await r.check('HB4', 'A held-back view with a teaser has an inert Coming soon tile on the public page: under its own heading, nothing to press, and not a Next destination', async () => {
    const { page } = soon;
    // No view is held back behind a teaser today: the public page then tiles none.
    if (!TEASERS.length) {
      assert(!(await page.locator('.tile-soon').count()), 'a Coming soon tile is on the page with no teaser registered');
      return 'no teaser registered, and no Coming soon tile';
    }
    const found = await page.evaluate(() => [...document.querySelectorAll('.tile-soon')].map((t) => ({ id: t.dataset.id, tag: t.tagName,
      name: t.querySelector('.tile-name').textContent, line: t.querySelector('.tile-does').textContent, art: !!t.querySelector('.tile-art'),
      under: t.closest('.tile-group').querySelector('h2').textContent, linked: !!t.closest('a') || !!t.querySelector('a'),
      attrs: ['href', 'tabindex', 'role', 'onclick'].filter((a) => t.hasAttribute(a)), tab: t.tabIndex, style: getComputedStyle(t).borderTopStyle })));
    assert(JSON.stringify(found.map((t) => t.id)) === JSON.stringify(TEASERS.map((m) => m.id)), 'teaser tiles: ' + found.map((t) => t.id).join(', '));
    const heading = (group) => GROUPS[['games', 'key', 'shows', 'songs', 'segues'].indexOf(group)];
    for (const t of found) {
      const m = TEASERS.find((x) => x.id === t.id);
      assert(t.tag === 'DIV' && !t.linked && !t.attrs.length && t.tab === -1, `${t.id} is not inert: ` + JSON.stringify(t));
      assert(t.name === m.title && t.line === 'Coming soon' && t.art, `${t.id} reads ${t.name} / ${t.line}, art ${t.art}`);
      assert(t.under === heading(m.group) && t.style === 'dashed', `${t.id} sits under ${t.under}, border ${t.style}`);
    }
    // A press and the keyboard get nowhere: the page stays home, and no Tab stop lands on it.
    await page.locator('.tile-soon').first().click();
    await sleep(300);
    const after = await page.evaluate(() => ({ page: window.__hub.page(), hash: location.hash, mounted: window.__hub.mounted().length }));
    assert(after.page === 'home' && after.hash === '' && !after.mounted, 'pressing the teaser went somewhere: ' + JSON.stringify(after));
    const stops = await page.evaluate(() => [...document.querySelectorAll('#home-tiles a, #home-tiles button, #home-tiles [tabindex]')]
      .map((n) => n.closest('.tile-soon')).filter(Boolean).length);
    assert(stops === 0, 'the teaser holds ' + stops + ' tab stops');
    // The tile is a caption, not a destination: no view's Next link leads to it (HB1 reads every Next on this page).
    for (const t of found) {
      await go(page, t.id);
      assert((await page.locator(`#${t.id} h1`).textContent()) === t.name, 'the address #' + t.id + ' did not open the view');
    }
    return `${found.length} teaser tile, inert, its address still opens it`;
  });
  await soon.ctx.close();

  const preview = await open('/', { base: previewBase });
  await r.check('HB2', 'The preview page offers every view, in tile order, the held-back ones on the Workshop shelf, and Every show with its Look-alikes switch and Try', async () => {
    const tiles = await tileIds(preview.page);
    assert(JSON.stringify(tiles) === JSON.stringify(TILED), 'tile order: ' + tiles.join(', '));
    const workshop = await preview.page.evaluate(() => {
      const shelf = document.getElementById('group-workshop')?.closest('.tile-group');
      return shelf && { name: shelf.querySelector('h2').textContent, last: shelf === shelf.parentElement.lastElementChild,
        tiles: [...shelf.querySelectorAll('.tile')].map((t) => t.dataset.id) };
    });
    assert(HELD.length ? workshop?.name === 'Workshop' && workshop.last && JSON.stringify(workshop.tiles) === JSON.stringify(HELD) : !workshop,
      'the Workshop shelf does not hold exactly the held-back views, last: ' + JSON.stringify(workshop));
    assert(!(await preview.page.locator('.tile-soon').count()), 'a teaser tile is on the page that shows held-back views');
    const names = await preview.page.evaluate(() => [...document.querySelectorAll('.tile .tile-name')].map((t) => t.textContent));
    assert(JSON.stringify(names) === JSON.stringify(REGISTRY.filter((m) => !m.retired).map((m) => m.title)), 'tiles read ' + names.join(', '));
    await go(preview.page, 'every-show');
    const fp = await lookAlikes(preview.page);
    assert(fp.switch && fp.tries.some((t) => /look-alike/i.test(t)), 'Look-alikes is missing: ' + JSON.stringify(fp));
    return `${tiles.length} tiles`;
  });
  await r.check('HB3', 'On the preview page every view\u2019s Next link goes to the following tile, Workshop included, wrapping round', async () => {
    const wrong = [];
    for (const [i, id] of VIEWS.entries()) {
      await go(preview.page, id);
      const href = await preview.page.locator(`#${id} .mod-more a`, { hasText: 'Next:' }).getAttribute('href');
      const want = [...VIEWS.slice(i + 1), ...VIEWS].find((v) => TILED.includes(v));
      if (href !== '#' + want) wrong.push(`${id} \u2192 ${href} (tiles say #${want})`);
    }
    assert(!wrong.length, 'Next is out of tile order: ' + wrong.join('; '));
    return `${VIEWS.length} Next links in tile order`;
  });
  await preview.ctx.close();
}

// ---------- Ship 3: steady first paint and a view error boundary (findings #1, #2, #14) ----------
{
  async function clsOf(viewport) {
    const ctx = await b.newContext({ viewport });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__cls += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(1000);
    const cls = await page.evaluate(() => window.__cls);
    await ctx.close();
    return cls;
  }
  await r.check('FP1', 'Cumulative layout shift on a cold load stays under 0.1, desktop and mobile', async () => {
    const desktop = await clsOf({ width: 1280, height: 900 });
    const mobile = await clsOf({ width: 375, height: 812 });
    assert(desktop < 0.1, `desktop CLS ${desktop}`);
    assert(mobile < 0.1, `mobile CLS ${mobile}`);
    return `desktop ${desktop.toFixed(3)}, mobile ${mobile.toFixed(3)}`;
  });
}
{
  const ctx = await b.newContext();
  const page = await ctx.newPage();
  await page.route('https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js', (route) => route.abort());
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  r.setPage(page);
  // Opening a view the usual way, but waiting for the error boundary rather than for the
  // view itself to become active (which never happens: connections and segues-by-year both need d3,
  // and d3 is blocked).
  async function openBroken(id) {
    await page.evaluate((i) => window.__hub.open(i), id);
    await page.waitForFunction(() => document.querySelector('#main .status[role="alert"]'), null, { timeout: 10000 });
  }
  await r.check('VB1', 'A view that throws while opening is torn down: one section, a message, no orphaned heading', async () => {
    await openBroken('connections'); // connections needs d3; it throws while mounting
    const first = await page.evaluate(() => ({
      sections: document.querySelectorAll('#main section').length,
      active: window.__hub.active(),
      hash: location.hash,
      message: document.querySelector('#main .status p')?.textContent || '',
      h1s: [...document.querySelectorAll('#main h1')].map((h) => h.textContent),
    }));
    assert(first.sections === 1, 'sections on screen: ' + first.sections);
    assert(first.active === null, 'a broken view still reports itself mounted: ' + first.active);
    assert(first.hash === '#connections', 'the address was not updated: ' + first.hash);
    assert(/couldn.t draw/i.test(first.message), 'no failure message: ' + JSON.stringify(first.message));
    assert(first.h1s.length === 0, 'an orphaned heading stayed on the page: ' + first.h1s.join(', '));
    await openBroken('segues-by-year'); // segues-by-year also needs d3; opening a second broken view must not pile up behind the first
    const second = await page.evaluate(() => ({
      sections: document.querySelectorAll('#main section').length,
      h1s: [...document.querySelectorAll('#main h1')].map((h) => h.textContent),
    }));
    assert(second.sections === 1, 'sections after opening a second broken view: ' + second.sections);
    assert(second.h1s.length === 0, 'an orphaned heading stayed after opening a second broken view: ' + second.h1s.join(', '));
    return 'one section, no orphaned heading, address updated';
  });
  await ctx.close();
}
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  let release;
  await page.route('**/data.json', async (route) => {
    await new Promise((res) => { release = res; });
    route.continue();
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  r.setPage(page);
  const navigated = page.goto(base + '/', { waitUntil: 'load' });
  await r.check('LA1', 'The loading text arrives in a live region already on the page, which then says the archive is in', async () => {
    await page.waitForSelector('#home-lede');
    await page.waitForFunction(() => document.getElementById('home-lede').textContent === 'Loading the archive…');
    const loading = await page.evaluate(() => {
      const lede = document.getElementById('home-lede');
      lede.__loadingNode = true;
      return {
        role: lede.getAttribute('role'),
        busyTop: document.getElementById('top').getAttribute('aria-busy'),
        busyTiles: document.getElementById('home-tiles').getAttribute('aria-busy'),
      };
    });
    assert(loading.role === 'status', 'loading lede role: ' + loading.role);
    assert(loading.busyTop !== 'true', 'the live region sits inside a busy #top, so it is held back');
    assert(loading.busyTiles === 'true', '#home-tiles aria-busy while loading: ' + loading.busyTiles);
    return 'loading text set after the region is on the page';
  });
  await r.check('LA2', 'Top-bar links pressed while the archive loads do not throw, and the page opens where they point', async () => {
    await page.click('.deck-about');
    assert(errors.length === 0, 'page errors: ' + errors.join('; '));
    assert(new URL(page.url()).hash === '#about', 'address after pressing About the data: ' + page.url());
    release();
    await navigated;
    await page.waitForFunction(() => window.__hub && window.__hub.ready);
    await sleep(100);
    const ready = await page.evaluate(() => {
      const lede = document.getElementById('home-lede');
      return { page: window.__hub.page(), same: lede.__loadingNode === true, role: lede.getAttribute('role'), text: lede.textContent,
        busy: document.getElementById('home-tiles').getAttribute('aria-busy') };
    });
    assert(ready.page === 'about', 'page shown once ready: ' + ready.page);
    assert(ready.same && ready.role === 'status', 'the lede was replaced rather than updated, so nothing is announced');
    assert(ready.text !== 'Loading the archive…', 'the lede still says it is loading');
    assert(ready.busy !== 'true', '#home-tiles still marked busy once filled: ' + ready.busy);
    assert(errors.length === 0, 'page errors: ' + errors.join('; '));
    return 'no errors; about shown; lede updated in place';
  });
  await ctx.close();
}
// ---------- A7-visits: GoatCounter, with a fake code and the beacon host stubbed ----------
{
  const CODE = 'test-code';
  const { server: serverV, base: baseV } = await serve({ analytics: CODE });
  const GOATCOUNTER = new RegExp(`^https://${CODE}\\.goatcounter\\.com/count`);
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const log = { requests: [] };
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await page.route(GOATCOUNTER, (route) => route.fulfill({ status: 204, body: '' }));
  // The vendored script filters out 127.0.0.1 (the test server) as "localhost" by default;
  // tell it not to, so the stub below actually sees the hits. visits.js preserves whatever
  // `window.goatcounter` already carries, since it only sets the keys it owns.
  await page.addInitScript(() => { window.goatcounter = { allow_local: true }; });
  await page.goto(baseV + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  await sleep(300); // the boot count's beacon
  r.setPage(page);

  await r.check('A7-visits', 'One count per page change, a path with no date or year, and no other new host', async () => {
    const hits = () => log.requests.filter((q) => GOATCOUNTER.test(q.url));
    assert(hits().length === 1, `boot: ${hits().length} counts, wanted 1`);
    assert(/[?&]p=%2F(&|$)/.test(hits()[0].url), 'boot path: ' + hits()[0].url);

    await go(page, 'one-show');
    await sleep(300);
    assert(hits().length === 2, `after opening a view: ${hits().length} counts, wanted 2`);
    assert(/[?&]p=%2Fone-show(&|$)/.test(hits()[1].url), 'view path: ' + hits()[1].url);
    assert(!/-\d{4}(-\d{2}-\d{2})?/.test(decodeURIComponent(hits()[1].url)), 'a date or year reached the path: ' + hits()[1].url);

    // Loading one night inside the same view (as a deep link does) must not count again:
    // the path carries the view id only, store.set never goes through the router.
    const i = await page.evaluate(() => window.__hub.ctx().derived.setlists()[0].i);
    await page.evaluate((ix) => window.HUB.store.set({ show: ix, cursor: 0 }, 'test'), i);
    await sleep(300);
    assert(hits().length === 2, `picking a night counted again: ${hits().length}`);

    // Opening another night through the hub (as search does) or editing the address to another
    // night stays on the same page, so neither counts again.
    const [a, z] = await page.evaluate(() => { const s = window.__hub.ctx().derived.setlists(); return [s[1].i, s[s.length - 1].i]; });
    await page.evaluate((ix) => window.HUB.hub.openShow(ix), a);
    await sleep(300);
    assert(hits().length === 2, `opening a night in the open view counted again: ${hits().length}`);
    await page.evaluate((ix) => { location.hash = '#one-show-' + window.__hub.ctx().data.showKey[ix]; }, z);
    await sleep(300);
    assert(hits().length === 2, `editing the address to another night counted again: ${hits().length}`);

    await page.evaluate(() => window.HUB.hub.open('home'));
    await sleep(300);
    assert(hits().length === 3, `going home: ${hits().length} counts, wanted 3`);
    assert(/[?&]p=%2F(&|$)/.test(hits()[2].url), 'home path: ' + hits()[2].url);

    await page.evaluate(() => { location.hash = 'whats-new'; });
    await page.waitForFunction(() => window.__hub.page() === 'whats-new', null, { timeout: 10000 });
    await sleep(300);
    assert(hits().length === 4, `opening Release notes from home: ${hits().length} counts, wanted 4`);
    assert(/[?&]p=%2Fwhats-new(&|$)/.test(hits()[3].url), 'whats-new path: ' + hits()[3].url);

    const other = log.requests.filter((q) => !q.url.startsWith(baseV) && !FONTS.test(q.url) && q.url !== D3
      && !q.url.startsWith('data:') && !GOATCOUNTER.test(q.url));
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));

    // With a code set and no Sentry key, the notes on the data say what is counted, and only that.
    await page.evaluate(() => { location.hash = 'about'; });
    await page.waitForFunction(() => window.__hub.page() === 'about', null, { timeout: 10000 });
    const notes = await page.evaluate(() => [...document.querySelectorAll('#about .about-group')]
      .filter((g) => g.querySelector('h2').textContent === 'Visits and errors')
      .map((g) => [...g.querySelectorAll('li')].map((li) => li.textContent)));
    assert(notes.length === 1 && notes[0].length === 2 && /counts a visit/.test(notes[0][0]) && !notes[0].some((x) => /Sentry/.test(x)),
      'the notes do not describe the visit count alone: ' + JSON.stringify(notes));
  });
  await ctx.close();
  serverV.close();
}

// ---------- A7-pwa: pwa:true links the manifest, registers /sw.js, and offers the add-to-Home-Screen
// hint only once engaged, on the platform's own real install path ----------
{
  const CODE = 'pwa-test';
  const { server: serverP, base: baseP } = await serve({ pwa: true, analytics: CODE });
  const GOATCOUNTER = new RegExp(`^https://${CODE}\\.goatcounter\\.com/count`);
  const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const INAPP_UA = `${IOS_UA} Instagram 300.0.0.23.112`;
  const EVENT = (path) => new RegExp(`[?&]p=${encodeURIComponent(path)}(&|$)`);
  // A beacon's request event can lag a busy box past a fixed sleep (see Bisco Cracked's own
  // timing notes), so poll for it rather than assert right after one.
  async function waitForEvent(log, path, timeout = 5000) {
    const re = EVENT(path), t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (log.requests.some((q) => re.test(q.url))) return true;
      await sleep(50);
    }
    return false;
  }

  // A phone unless asked otherwise: touch gives the coarse pointer the hint waits for, since it
  // is for phones and tablets only.
  const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  async function openPwa(opts = {}) {
    return open('/', { ...(opts.desktop ? {} : PHONE), ...opts, base: baseP, beforeGoto: async (page) => {
      await page.route(GOATCOUNTER, (route) => route.fulfill({ status: 204, body: '' }));
      await page.addInitScript(() => { window.goatcounter = { allow_local: true }; });
      if (opts.at) await page.clock.setFixedTime(new Date(opts.at));
      // A player key as sixer-card-api.js keeps it once a Sixer Card or Tonight's Five is saved.
      if (opts.playerKey) await page.addInitScript(() => { localStorage.setItem('long-segue:sixer-key', 'k'.repeat(43)); });
      if (opts.standalone) await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }); });
    } });
  }
  async function revisit(page) {
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(300);
  }
  const beacons = (log) => log.requests.filter((q) => GOATCOUNTER.test(q.url)).map((q) => new URL(q.url).searchParams);

  await r.check('A7-pwa', 'pwa:true links /manifest.webmanifest and registers /sw.js; the manifest and icons it names are the one addition to the local allowlist, and no new outside host', async () => {
    const { ctx, page, log } = await openPwa({ userAgent: IOS_UA });
    const href = await page.evaluate(() => document.querySelector('link[rel="manifest"]').getAttribute('href'));
    assert(href === '/manifest.webmanifest', href);
    const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
    assert(manifest.name === 'Basis for a Database' && manifest.display === 'standalone' && manifest.start_url === '/'
      && manifest.icons.length === 2 && manifest.icons.every((i) => /^\/icon-(192|512)\.png$/.test(i.src))
      && manifest.short_name === 'Basis'
      && manifest.icons.find((i) => i.sizes === '512x512').purpose.split(' ').includes('maskable'), JSON.stringify(manifest));
    await page.waitForFunction(async () => { const reg = await navigator.serviceWorker.getRegistration(); return !!(reg && reg.active); }, null, { timeout: 15000 });
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).scope);
    assert(scope === `${baseP}/`, 'scope: ' + scope);
    // This server carries an analytics code too (the later checks in this block need it), so
    // the boot count's own beacon is allowed alongside the real outside-load allowlist.
    const other = outside(log, baseP, [GOATCOUNTER]);
    assert(!other.length, 'outside: ' + other.map((q) => q.url).join(', '));
    const local = [...new Set(log.requests.filter((q) => q.url.startsWith(baseP)).map((q) => q.url.slice(baseP.length)))];
    const allowed = ['/', '/data.json', '/api/game/sixer', '/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png'];
    assert(local.every((u) => allowed.includes(u)), 'local: ' + local.join(', '));
    // The notes on the data say this install/hint counting happens too, only when both an
    // analytics code and pwa:true are on (hub/src/core/hub.js's offersInstall).
    await go(page, 'about');
    const notes = await page.evaluate(() => [...document.querySelectorAll('#about .about-group')]
      .filter((g) => g.querySelector('h2').textContent === 'Visits and errors')[0].querySelectorAll('li')[2].textContent);
    assert(/Home Screen/.test(notes) && /add-to-Home-Screen hint/.test(notes), notes);
    await ctx.close();
  });

  await r.check('A7-pwa-hint', 'The hint stays hidden on the first load; a second visit offers an iPhone Share → Add to Home Screen with no Sixer Card promise (its Home Screen app has its own storage), counted shown, and dismissing is for good, counted too', async () => {
    const { ctx, page, log } = await openPwa({ userAgent: IOS_UA });
    await sleep(200);
    assert(!(await page.evaluate(() => window.HUB.pwa.state())).shown, 'the hint showed on the first load');

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(300);
    const second = await page.evaluate(() => window.HUB.pwa.state());
    assert(second.shown && second.variant === 'ios', 'second visit: ' + JSON.stringify(second));
    const steps = await page.locator('.pwa-hint-steps').textContent();
    assert(/Share/.test(steps) && /Add to Home Screen/.test(steps), steps);
    const hint = await page.locator('.pwa-hint').evaluate((n) => ({ text: n.textContent, h: n.offsetHeight }));
    assert(!/Sixer Card/.test(hint.text), 'an iPhone hint promised the card comes along: ' + hint.text);
    assert(hint.h <= 56, 'the hint is more than one line: ' + hint.h);
    assert(await waitForEvent(log, 'pwa/hint-shown'), 'pwa/hint-shown was not counted');

    await page.locator('.pwa-hint-close').click();
    await sleep(200);
    assert(!(await page.evaluate(() => document.querySelector('.pwa-hint'))), 'the hint is still on screen after Dismiss');
    assert(await waitForEvent(log, 'pwa/hint-dismissed'), 'pwa/hint-dismissed was not counted');
    assert((await page.evaluate(() => window.HUB.pwa.state())).dismissedForGood, 'not marked dismissed for good');

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(300);
    assert(!(await page.evaluate(() => window.HUB.pwa.state())).shown, 'the hint came back after being dismissed for good');
    await ctx.close();
  });

  await r.check('A7-pwa-cracked', 'The hint never covers Bisco Cracked: away and taking no room while it is open, back on the home screen', async () => {
    const { ctx, page } = await openPwa({ userAgent: IOS_UA });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await page.locator('.pwa-hint').waitFor({ state: 'visible' });
    await page.evaluate(() => { location.hash = '#biscuits-cracked'; });
    await page.locator('#biscuits-cracked').waitFor();
    await page.locator('.pwa-hint').waitFor({ state: 'hidden' });
    const room = await page.evaluate(() => getComputedStyle(document.getElementById('biscuits-cracked')).getPropertyValue('--pwa-hint').trim());
    assert(room === '0px', 'the story still keeps room for the hint: ' + room);
    await page.evaluate(() => { location.hash = ''; });
    await page.locator('.pwa-hint').waitFor({ state: 'visible' });
    await ctx.close();
  });

  await r.check('A7-pwa-inapp', 'Inside an in-app browser the hint tells the fan to open Safari or Chrome instead of offering Share steps, with no Sixer Card promise (the card stays in that webview)', async () => {
    const { ctx, page } = await openPwa({ userAgent: INAPP_UA });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(300);
    const state = await page.evaluate(() => window.HUB.pwa.state());
    assert(state.shown && state.variant === 'inapp', JSON.stringify(state));
    const steps = await page.locator('.pwa-hint-steps').textContent();
    assert(/open in safari or chrome/i.test(steps), steps);
    const why = await page.locator('.pwa-hint').textContent();
    assert(!/Sixer Card/.test(why), 'an in-app hint promised the card comes along: ' + why);
    await ctx.close();
  });

  await r.check('A7-pwa-standalone', 'Running standalone counts a visit and never shows the hint, even on a second visit', async () => {
    const { ctx, page, log } = await openPwa({ userAgent: IOS_UA });
    await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(300);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
    await sleep(300);
    assert(!(await page.evaluate(() => window.HUB.pwa.state())).shown, 'the hint showed while running standalone');
    assert(await waitForEvent(log, 'pwa/standalone'), 'pwa/standalone was not counted');
    await ctx.close();
  });

  await r.check('A7-pwa-android', 'Android/Chrome\'s real beforeinstallprompt is deferred to the hint\'s own Install button, which counts the install once accepted', async () => {
    const { ctx, page, log } = await openPwa();
    await sleep(200);
    // A fan who saves a card is engaged on the very first visit — the one case the brief
    // names — so the real event, synthesised the way Chrome ships it, shows the hint at once.
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => { window.__prompted = true; };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
      window.HUB.pwa.engaged();
    });
    await sleep(200);
    const state = await page.evaluate(() => window.HUB.pwa.state());
    assert(state.shown && state.variant === 'android', JSON.stringify(state));
    const tall = await page.locator('.pwa-hint').evaluate((n) => n.offsetHeight);
    assert(tall <= 56, 'the hint is more than one line: ' + tall);
    await page.locator('.pwa-hint-action').click();
    await sleep(200);
    assert(await page.evaluate(() => window.__prompted), 'Install did not call the deferred prompt');
    assert(!(await page.evaluate(() => document.querySelector('.pwa-hint'))), 'the hint is still on screen after Install');
    assert(await waitForEvent(log, 'pwa/hint-installed'), 'pwa/hint-installed was not counted');
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await sleep(300);
    const installs = log.requests.filter((q) => EVENT('pwa/hint-installed').test(q.url)).length;
    assert(installs === 1, 'the install was counted ' + installs + ' times');
    await ctx.close();
  });

  await r.check('A7-pwa-player-bar', 'The hint never shows with the player bar: not while Continue is offered, only once that is closed, and one on screen comes down when a tape goes on, without being dismissed for good', async () => {
    const { ctx, page, log } = await openPwa({ userAgent: IOS_UA });
    const kept = await keepPlace(page);
    const seen = () => page.evaluate(() => ({ hint: !!document.querySelector('.pwa-hint'), bar: !document.querySelector('.pb').hidden, ...window.HUB.pwa.state() }));
    const offered = await seen();
    assert(offered.bar && !offered.hint && !log.requests.some((q) => EVENT('pwa/hint-shown').test(q.url)), 'with Continue: ' + JSON.stringify(offered));
    await page.locator('.pb-close').tap();
    const closed = await seen();
    assert(!closed.bar && closed.hint, 'after Close: ' + JSON.stringify(closed));
    await page.evaluate((i) => window.HUB.player.play(window.__hub.ctx().data.shows[i]), kept.i);
    const playing = await seen();
    assert(playing.bar && !playing.hint && !playing.dismissedForGood, 'with a tape on: ' + JSON.stringify(playing));
    await ctx.close();
  });

  await r.check('A7-pwa-foot', 'While the hint shows, the page keeps its height clear at the foot as it does for the player bar: the feedback button stays in view above it and the footer is padded past it; dismissing gives the room back', async () => {
    const { ctx, page } = await openPwa({ userAgent: IOS_UA });
    await revisit(page);
    const foot = () => page.evaluate(() => {
      const hint = document.querySelector('.pwa-hint'), fb = document.querySelector('.fb-open');
      return { h: hint ? hint.offsetHeight : 0, top: hint ? hint.getBoundingClientRect().top : innerHeight,
        cleared: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pwa-hint')),
        fbShown: getComputedStyle(fb).display !== 'none', fbGap: innerHeight - fb.getBoundingClientRect().bottom, fbBottom: fb.getBoundingClientRect().bottom,
        footPad: parseFloat(getComputedStyle(document.querySelector('.site-foot')).paddingBottom) };
    });
    const up = await foot();
    assert(up.h > 0 && up.cleared === up.h, 'the hint\'s height is not kept clear: ' + JSON.stringify(up));
    assert(up.fbShown && up.fbBottom <= up.top, 'the feedback button is hidden or under the hint: ' + JSON.stringify(up));
    assert(up.footPad >= 76 + up.h, 'the footer is not padded past the hint: ' + JSON.stringify(up));
    await page.locator('.pwa-hint-close').click();
    await sleep(200);
    const down = await foot();
    assert(down.cleared === 0 && down.fbShown && down.fbGap === 16 && down.footPad === 76, 'the room was not given back after Dismiss: ' + JSON.stringify(down));
    await ctx.close();
  });

  await r.check('A7-pwa-menu-install', 'An install from the browser\'s own menu, with the hint never shown, is not counted as a hint install', async () => {
    const { ctx, page, log } = await openPwa();
    await sleep(200);
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await sleep(500);
    assert(!log.requests.some((q) => EVENT('pwa/hint-installed').test(q.url)), 'a menu install was counted as a hint install');
    await ctx.close();
  });

  await r.check('A7-pwa-player-key', 'Until the morning after the last run’s last night, a browser holding a player key is never offered the install, on any platform or trigger; after it, the hint is back', async () => {
    const during = '2027-01-09T23:30:00-05:00';
    {
      const { ctx, page } = await openPwa({ userAgent: IOS_UA, at: during, playerKey: true });
      await revisit(page);
      assert(!(await page.evaluate(() => window.HUB.pwa.state())).shown, 'an iPhone with a player key was offered the install on a second visit mid-run');
      await ctx.close();
    }
    {
      const { ctx, page } = await openPwa({ at: during, playerKey: true });
      await page.evaluate(() => {
        const e = new Event('beforeinstallprompt', { cancelable: true });
        e.prompt = () => {};
        e.userChoice = Promise.resolve({ outcome: 'dismissed' });
        window.dispatchEvent(e);
        window.HUB.pwa.engaged();
      });
      await sleep(200);
      const state = await page.evaluate(() => window.HUB.pwa.state());
      assert(!state.shown && state.variant === 'android' && state.engaged, 'Android with a player key was offered the install mid-run: ' + JSON.stringify(state));
      await ctx.close();
    }
    {
      const { ctx, page } = await openPwa({ userAgent: IOS_UA, at: '2027-01-10T00:30:00-05:00', playerKey: true });
      await revisit(page);
      const state = await page.evaluate(() => window.HUB.pwa.state());
      assert(state.shown && state.variant === 'ios', 'the hint did not come back once the run was over: ' + JSON.stringify(state));
      await ctx.close();
    }
  });

  await r.check('A7-pwa-desktop', 'A desktop browser never sees the hint, even once it offers an install and a card is saved', async () => {
    const { ctx, page } = await openPwa({ desktop: true });
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => {};
      e.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(e);
      window.HUB.pwa.engaged();
    });
    await sleep(200);
    const state = await page.evaluate(() => window.HUB.pwa.state());
    assert(!state.shown && state.variant === null && !(await page.evaluate(() => document.querySelector('.pwa-hint'))), 'desktop: ' + JSON.stringify(state));
    await ctx.close();
  });

  await r.check('A7-pwa-key-minted', 'A hint already on screen comes down when a first Tonight\'s Five save makes a player key mid-run, without being dismissed for good, and returns once the run is over', async () => {
    const { ctx, page } = await openPwa({ userAgent: IOS_UA, at: '2026-12-16T12:00:00-05:00' });
    await revisit(page);
    assert((await page.evaluate(() => window.HUB.pwa.state())).shown, 'no hint on a second visit with no player key');
    await page.evaluate(() => window.HUB.sixerApi.five({ night: '2026-12-16', picks: [] }, ''));
    await sleep(200);
    const after = await page.evaluate(() => window.HUB.pwa.state());
    assert(!after.shown && !after.dismissedForGood && !(await page.evaluate(() => document.querySelector('.pwa-hint'))), 'after the key was made: ' + JSON.stringify(after));
    await page.clock.setFixedTime(new Date('2027-01-10T00:30:00-05:00'));
    await revisit(page);
    assert((await page.evaluate(() => window.HUB.pwa.state())).shown, 'the hint did not come back once the run was over');
    await ctx.close();
  });

  await r.check('A7-pwa-android-revisit', 'On Android a first visit counts toward the second even when Chrome offered no install during it, so the hint shows on the second visit once Chrome does', async () => {
    const { ctx, page } = await openPwa();
    await sleep(200);
    await revisit(page);
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => {};
      e.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(e);
    });
    await sleep(200);
    const state = await page.evaluate(() => window.HUB.pwa.state());
    assert(state.shown && state.variant === 'android' && !state.engaged, 'second visit: ' + JSON.stringify(state));
    await ctx.close();
  });

  await r.check('A7-pwa-key-other-tab', 'A hint on screen in one tab comes down when another tab of the same browser makes a player key mid-run, without being dismissed for good', async () => {
    const { ctx, page } = await openPwa({ userAgent: IOS_UA, at: '2026-12-16T12:00:00-05:00' });
    await revisit(page);
    assert((await page.evaluate(() => window.HUB.pwa.state())).shown, 'no hint on a second visit with no player key');
    // The other tab: the key as sixer-card-api.js stores it on a first save, in the same browser's storage.
    const other = await ctx.newPage();
    await other.goto(baseP + '/manifest.webmanifest');
    await other.evaluate(() => localStorage.setItem('long-segue:sixer-key', 'k'.repeat(43)));
    await page.waitForFunction(() => !document.querySelector('.pwa-hint'), null, { timeout: 5000 }).catch(() => {});
    const state = await page.evaluate(() => window.HUB.pwa.state());
    assert(!state.shown && !state.dismissedForGood && !(await page.evaluate(() => document.querySelector('.pwa-hint'))), 'after another tab made the key: ' + JSON.stringify(state));
    await ctx.close();
  });

  await r.check('A7-pwa-referrer', 'A hint event sent before the first page count leaves the visitor\'s referrer to that page count', async () => {
    const { ctx, page, log } = await openPwa({ userAgent: IOS_UA, standalone: true, referer: 'http://example.com/post' });
    assert(await waitForEvent(log, 'pwa/standalone'), 'pwa/standalone was not counted');
    assert(await waitForEvent(log, '/'), 'the page view was not counted');
    const sent = beacons(log);
    const standalone = sent.find((q) => q.get('p') === 'pwa/standalone'), view = sent.find((q) => q.get('p') === '/');
    assert(sent.indexOf(standalone) < sent.indexOf(view), 'the event did not go out before the page count: ' + sent.map((q) => q.get('p')).join(', '));
    assert(!standalone.get('r'), 'the event carried a referrer: ' + standalone.get('r'));
    assert(/example\.com/.test(view.get('r')), 'the page count lost the referrer: ' + view.get('r'));
    await ctx.close();
  });

  await r.check('A7-pwa-sw', 'The service worker answers the shell from the network first, keeps it and data.json for offline, and never stores the game API or any other address', async () => {
    const { ctx, page } = await openPwa({ userAgent: IOS_UA });
    // The worker's clients.claim() puts this page under it once it activates, no reload needed.
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    const stale = await page.evaluate(async () => {
      for (const name of await caches.keys()) await (await caches.open(name)).put('/', new Response('stale shell'));
      return (await (await fetch('/')).text()).includes('stale shell');
    });
    assert(!stale, 'an online request for / was answered from the cache');
    // '/trunc/' answers 200 with the page here, the stand-in for any address outside the shell
    // (the admin pages, /healthz) that the worker must leave alone.
    await page.evaluate(async () => { await fetch('/data.json'); await fetch('/api/game/sixer'); await fetch('/trunc/'); });
    // The fresh page the network answered replaces the planted copy, and data.json joins it,
    // for the next offline open.
    await page.waitForFunction(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        const shell = await cache.match('/');
        if (shell && !(await shell.text()).includes('stale shell') && await cache.match('/data.json')) return true;
      }
      return false;
    }, null, { timeout: 5000 });
    const stored = await page.evaluate(async () => {
      const paths = [];
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) paths.push(new URL(req.url).pathname);
      return paths;
    });
    assert(stored.includes('/') && stored.includes('/data.json'), 'stored: ' + stored.join(', '));
    assert(!stored.some((p) => p.startsWith('/api/') || p === '/trunc/'), 'stored outside the shell: ' + stored.join(', '));
    await ctx.setOffline(true);
    const offline = await page.evaluate(async () => {
      const ok = (path) => fetch(path).then(async (res) => res.ok && !(await res.text()).includes('stale shell'), () => false);
      return { shell: await ok('/'), data: await ok('/data.json'), game: await ok('/api/game/sixer') };
    });
    await ctx.setOffline(false);
    assert(offline.shell && offline.data && !offline.game, 'offline: ' + JSON.stringify(offline));
    await ctx.close();
  });

  serverP.close();
}

{
  const { page, ctx } = await open('/', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await r.check('T1', 'Segues by year: tapping a point at 375 px pins the tooltip', async () => {
    await go(page, 'segues-by-year');
    await sleep(200);
    const [cx, cy] = await page.evaluate(() => {
      const b = document.querySelector('.climb-svg circle').getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    });
    await page.touchscreen.tap(cx, cy);
    await page.waitForFunction(() => document.getElementById('tip').classList.contains('on'));
    const shown = await page.evaluate(() => document.getElementById('tip').textContent);
    assert(shown.length > 0, 'tapping a point left the tooltip empty');
    // A tapped tooltip stays pinned without a pointer still resting on it, unlike a hover.
    await sleep(300);
    const stillOn = await page.evaluate(() => document.getElementById('tip').classList.contains('on'));
    assert(stillOn, 'the tapped tooltip disappeared on its own');
    return 'tooltip shown and pinned after a tap';
  });
  await ctx.close();
}

{
  const { page, ctx } = await open('/');
  await r.check('G1', 'Enter on a glossary term opens a popover naming the term, Esc closes it and returns focus', async () => {
    await go(page, 'connections');
    await sleep(200);
    await page.locator('#connections .term').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.term-pop.on'));
    const text = await page.evaluate(() => document.querySelector('.term-pop').textContent);
    assert(/segue/i.test(text), `popover does not name "segue": "${text}"`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.term-pop.on'));
    const refocused = await page.evaluate(() => document.activeElement.classList.contains('term'));
    assert(refocused, 'focus did not return to the term button after Escape');
    return 'opened on Enter, named the term, closed and refocused on Escape';
  });
  await r.check('G2', 'A glossary popover opened from the keyboard closes when the reader leaves the view', async () => {
    await go(page, 'connections');
    await sleep(200);
    await page.locator('#connections .term').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.term-pop.on'));
    await page.locator('#connections .mod-more a').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__hub.page() === 'home');
    const stillOn = await page.evaluate(() => !!document.querySelector('.term-pop.on'));
    assert(!stillOn, 'the popover stayed on screen over the home page');
    return 'popover closed on leaving the view';
  });
  await r.check('G3', 'Run and adjusted rating each open their own definition from a view', async () => {
    const read = async (id, label) => {
      await go(page, id);
      await sleep(200);
      if (id === 'every-show') await page.locator('#every-show .switch button', { hasText: 'colour by fan rating' }).click();
      await page.locator(`#${id} .term`, { hasText: label }).first().click();
      await page.waitForFunction(() => document.querySelector('.term-pop.on'));
      return page.evaluate(() => document.querySelector('.term-pop p').textContent);
    };
    const run = await read('unfinished', 'run');
    assert(/^A run is/.test(run), 'run popover reads ' + JSON.stringify(run));
    const rating = await read('every-show', 'adjusted rating');
    assert(/adjusted rating/.test(rating), 'adjusted rating popover reads ' + JSON.stringify(rating));
    return 'both terms open their own text';
  });
  await r.check('G4', 'Follow the Tour\'s States lens: a state is picked from the keyboard in the ranked list', async () => {
    await go(page, 'follow-the-tour');
    await sleep(200);
    await page.locator('#follow-the-tour [data-lens="states"]').click();
    await page.locator('#follow-the-tour .ftt-rank [data-k]').first().focus();
    await page.keyboard.press('Enter');
    const picked = await page.evaluate(() => [window.__hub.view('follow-the-tour').states.get().pick, document.activeElement.dataset.k || null]);
    assert(picked[0] && picked[0] === picked[1], 'Enter on a ranked state did not pick it: ' + JSON.stringify(picked));
    await page.keyboard.press('Escape');
    assert(!(await page.evaluate(() => window.__hub.view('follow-the-tour').states.get().pick)), 'Escape did not let the state go');
    return `picked ${picked[0]} from the keyboard`;
  });
  await r.check('G5', 'A glossary term inside an uppercase label renders in the label\'s case', async () => {
    await go(page, 'follow-the-tour');
    await sleep(200);
    await page.locator('#follow-the-tour [data-lens="states"]').click();
    const shown = await page.locator('#follow-the-tour .ftt-panels section:last-child .label').innerText();
    assert(/\(RUNS\)/.test(shown), 'the stands label renders as ' + JSON.stringify(shown));
    return shown;
  });
  await ctx.close();
}
{
  // The show and song pages are plain links: following one is the reader's choice, so having
  // them on the page must not load anything from discobiscuits.net.
  const { page, ctx, log } = await open('/#one-show-1998-06-30');
  await r.check('L1', 'Inside one show, Song connections and Song timelines link to the discobiscuits.net page, loading nothing from it', async () => {
    await sleep(600);
    const show = await page.locator('#one-show .inv-site').getAttribute('href');
    assert(show === 'https://discobiscuits.net/shows/1998-06-30-higher-ground-s-burlington-vt', 'show link ' + show);
    const song = await page.evaluate(() => window.__hub.ctx().data.songs.findIndex((s) => s.title === 'Running into the Night'));
    const want = 'https://discobiscuits.net/songs/running';
    await go(page, 'connections');
    await page.evaluate((s) => window.HUB.store.set({ song: s }, 'test'), song);
    await sleep(300);
    const web = await page.locator('#connections .ego-site').getAttribute('href');
    assert(web === want, 'connections link ' + web);
    await go(page, 'timelines');
    await sleep(300);
    const takes = page.locator('#timelines .takes-site');
    assert(await takes.isVisible() && await takes.getAttribute('href') === want, 'timelines link ' + await takes.getAttribute('href'));
    await page.evaluate(() => window.HUB.store.set({ song: null }, 'test'));
    await sleep(300);
    assert(!(await takes.isVisible()), 'the timelines link stays up with no song picked');
    const away = log.requests.filter((q) => /discobiscuits\.net/.test(q.url)).map((q) => q.url);
    assert(!away.length, 'loaded ' + away.join(', '));
    return `${show} · ${want}`;
  });
  await ctx.close();
}

{
  const { page, ctx } = await open('/#one-show-2001-09-01');
  await r.check('P5-setlist-tape', 'Inside one show draws the setlist as tape: songs as wide as they ran, segued runs unbroken', async () => {
    await sleep(600);
    const got = await page.evaluate(() => {
      const s = window.__hub.view('one-show').show;
      const cells = [...document.querySelectorAll('#one-show .tape-cell > rect')].map((r) => ({ k: +r.dataset.k, x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width') }));
      return { secs: s.tracks.map((t) => t.secs), segue: s.tracks.map((_, k) => window.__hub.ctx().derived.segueAt(s, k)), cells,
        runs: document.querySelectorAll('#one-show .tape-run.segued').length, hidden: document.querySelector('#one-show .inv-tape').hidden };
    });
    assert(!got.hidden && got.cells.length === got.secs.length, `drew ${got.cells.length} of ${got.secs.length} songs`);
    const per = got.cells.map((c) => c.w / got.secs[c.k]);
    assert(per.every((p) => Math.abs(p - per[0]) < 1e-6), 'widths are not to one scale: ' + JSON.stringify(per));
    got.cells.slice(0, -1).forEach((c, i) => {
      const next = got.cells[i + 1], gap = next.x - (c.x + c.w);
      if (next.y !== c.y) return;
      assert(got.segue[c.k] ? Math.abs(gap) < 1e-6 : gap > 0, `song ${c.k} to ${next.k}: gap ${gap}, segue ${got.segue[c.k]}`);
    });
    assert(got.runs > 0, 'no segued run drawn');
    await page.locator('#one-show .tape-cell[data-k="3"] rect').click();
    await sleep(500);
    const cursor = await page.evaluate(() => ({ k: window.__hub.view('one-show').cursor,
      head: document.querySelector('#one-show .tape-head').getAttribute('x'), cell: document.querySelector('#one-show .tape-cell[data-k="3"] rect').getAttribute('x') }));
    assert(cursor.k === 3 && cursor.head === cursor.cell, 'clicking the tape: ' + JSON.stringify(cursor));
    return `${got.cells.length} songs, ${got.runs} segued runs`;
  });
  await r.check('P5-setlist-tape-none', 'A night with no lengths on tape keeps the arcs and draws no tape', async () => {
    await page.evaluate(() => { location.hash = '#one-show-2014-09-25'; });
    await sleep(900);
    const got = await page.evaluate(() => ({ timed: window.__hub.view('one-show').show.timed, hidden: document.querySelector('#one-show .inv-tape').hidden,
      shown: document.querySelector('#one-show .inv-tape').offsetHeight,
      cells: document.querySelectorAll('#one-show .tape-cell').length, nodes: document.querySelectorAll('#one-show .arc-svg circle.node').length }));
    assert(got.timed === 0 && got.hidden && got.shown === 0 && got.cells === 0 && got.nodes > 0, JSON.stringify(got));
    await page.evaluate(() => { location.hash = '#one-show-2001-09-01'; });
    await sleep(900);
    const back = await page.evaluate(() => ({ host: document.querySelector('#one-show .inv-tape').clientWidth,
      svg: +document.querySelector('#one-show .tape-svg').getAttribute('width') }));
    assert(back.host > 0 && Math.abs(back.host - back.svg) <= 2, 'tape after an untimed night: ' + JSON.stringify(back));
    return `${got.nodes} songs on the arcs, no tape`;
  });
  await ctx.close();
}


// ---------- UP: the band's next announced show on the home screen, and the source's credit line ----------
// data.json is served with a fixed list of announced dates and the clock is fixed, so the check reads the
// same whatever archive/upcoming.json holds today.
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const requests = [];
  page.on('request', (q) => requests.push(q.url()));
  await page.route('**/data.json', async (route) => {
    const raw = await (await route.fetch()).json();
    raw.upcoming = [['2026-12-14', 'The Ardmore Music Hall', 'Ardmore', 'PA'], ['2026-12-15', 'The Ardmore Music Hall', 'Ardmore', 'PA'],
      ['2027-01-05', 'Belly Up Aspen', 'Aspen', 'CO']];
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(raw) });
  });
  await page.clock.setFixedTime(new Date('2026-12-15T12:00:00'));
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  r.setPage(page);
  await r.check('UP1', 'The home screen names tonight\'s show and the played night still waiting for its setlist, linking the band\'s tour page', async () => {
    const got = await page.evaluate(() => {
      const p = document.getElementById('home-next');
      return p && { text: p.textContent, href: p.querySelector('a').href, target: p.querySelector('a').target };
    });
    assert(got, 'no upcoming line on the home screen');
    assert(got.text === '14 December, Ardmore: setlist to come · Tonight: Ardmore, PA · Tour dates', got.text);
    assert(got.href === 'https://www.discobiscuits.com/shows' && got.target === '_blank', JSON.stringify(got));
    assert(!requests.some((u) => u.includes('discobiscuits.com')), 'the page loaded something from the tour page');
    return got.text;
  });
  await r.check('UP2', 'The footer carries the source\'s credit line, linked to discobiscuits.net', async () => {
    const link = page.getByRole('contentinfo').getByRole('link', { name: 'Setlist data from the Biscuits Internet Project (discobiscuits.net)' });
    assert(await link.count() === 1, 'no credit line in the footer');
    const href = await link.getAttribute('href');
    assert(href === 'https://discobiscuits.net', 'credit links to ' + href);
    return href;
  });
  await ctx.close();
}

// Top songs over the years: the leaderboard, after any show.
const toYear = (page, y) => page.evaluate((year) => {
  const scrub = document.querySelector('#rot-year');
  scrub.value = year;
  scrub.dispatchEvent(new Event('input'));
}, y);
const boardRows = (page) => page.evaluate(() => [...document.querySelectorAll('.lb-list > li:not(.lb-gone)')].map((li) => {
  const text = (c) => li.querySelector(c).textContent;
  return { rank: +text('.lb-rank'), title: text('.lb-name'), n: +text('.lb-n') };
}));
// Where the view says it stands, and every song's plays up to that show, recounted off the setlists.
const stand = (page) => page.evaluate(() => {
  const D = window.__hub.ctx().data, { at } = window.__hub.view('top-songs'), n = new Map();
  const shows = D.shows.filter((s) => s.countable && s.tracks.length), show = shows[at];
  for (const s of shows.slice(0, at + 1)) for (const song of new Set(s.tracks.map((t) => t.song))) n.set(D.songs[song].title, (n.get(D.songs[song].title) || 0) + 1);
  return { at, of: shows.length, date: show.date, year: show.year, said: document.querySelector('.rot-after').textContent,
    label: +document.querySelector('.rot-year').textContent, scrub: +document.querySelector('#rot-year').value, plays: [...n].sort((p, q) => q[1] - p[1]) };
});
// The board on screen holds that recount, and the line and the slider say the same show.
const agrees = async (page) => {
  await page.waitForFunction(() => !document.querySelector('.lb-list').getAnimations({ subtree: true }).length, null, { timeout: 5000 });
  const got = await stand(page), rows = await boardRows(page), counts = new Map(got.plays), at = `after ${got.date}`;
  assert(rows.map((x) => x.n).join() === got.plays.slice(0, 10).map((x) => x[1]).join(), `${at}: ${JSON.stringify(rows)}`);
  for (const x of rows) assert(counts.get(x.title) === x.n && x.rank === 1 + got.plays.filter((p) => p[1] > x.n).length, `${at}: ${JSON.stringify(x)}`);
  assert(got.said.startsWith(`After show ${commas(got.at + 1)} of ${commas(got.of)} · ${got.date} · `), got.said);
  assert(got.label === got.year && got.scrub === got.year, `${at}: ${got.label}, slider on ${got.scrub}`);
  return got;
};
const pressPlay = (page) => page.locator('#top-songs .pill').click();
{
  const { ctx, page, log } = await open('/', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await r.check('TL1', 'Top songs over the years opens on the latest show', async () => {
    await go(page, 'top-songs');
    const opened = await agrees(page);
    assert(opened.at === opened.of - 1, `opened on show ${opened.at + 1} of ${opened.of}`);
    assert(!log.errors.length, log.errors.join(' | '));
    return opened.said;
  });
  await r.check('TL2', 'A jump moves the rows and leaves ten behind, and a song picked on the board is marked and shown under it, alone', async () => {
    await toYear(page, 1997);
    await sleep(1000);
    await toYear(page, 2002);
    const moving = await page.evaluate(() => document.querySelector('.lb-list').getAnimations({ subtree: true }).length);
    assert(moving > 0, 'nothing moved');
    await sleep(1000);
    const still = await page.evaluate(() => [document.querySelectorAll('.lb-list > li').length, document.querySelectorAll('.lb-gone').length]);
    assert(still.join() === '10,0', 'rows left: ' + still);
    const second = (await boardRows(page))[1].title;
    await page.locator('.lb-row').nth(3).click();
    await page.locator('.lb-row').nth(1).click();
    const got = await page.evaluate(() => [...document.querySelectorAll('.lb-row[aria-pressed="true"] .lb-name, .rot-picked-t')].map((n) => n.textContent));
    assert(got.join('|') === [second, second].join('|'), JSON.stringify(got));
    assert(await page.locator('#top-songs .switch, #top-songs canvas:not(.rot-picked canvas)').count() === 0, 'a tab or a second chart is still there');
    return second;
  });
  await r.check('TL3', 'Play goes on show by show from the point jumped to, from the first show once the latest is up, and a paused board is exact', async () => {
    const seen = [];
    for (const [speed, year] of [[3, 1998], [24, 2001]]) {
      await page.locator('#rot-speed').selectOption(String(speed));
      await toYear(page, year);
      const from = (await stand(page)).at;
      await pressPlay(page);
      await sleep(2000);
      await pressPlay(page);
      const { at } = await agrees(page);
      assert(at > from && at <= from + speed * 4, `${speed} a second: from show ${from + 1} to ${at + 1}`);
      seen.push(`${from + 1} to ${at + 1}`);
    }
    await toYear(page, 2100);
    await pressPlay(page);
    await sleep(500);
    await pressPlay(page);
    const { at } = await agrees(page);
    assert(at < 30, `Play from the latest show started at show ${at + 1}`);
    return seen.join(', ');
  });
  await r.check('TL9', 'The speed control opens on three shows a second, says how long every show takes, and playback keeps to it, even as it plays', async () => {
    await go(page, 'home');
    await go(page, 'top-songs');
    const options = await page.locator('#rot-speed option').allTextContents();
    assert(await page.locator('#rot-speed').inputValue() === '3', 'opens on ' + await page.locator('#rot-speed').inputValue());
    assert(options.length === 4 && options.every((t) => /^\d+ shows? a second · \d+ (sec|min) in all$/.test(t)), options.join(' | '));
    const gone = async (speed, ms) => {
      const from = (await stand(page)).at;
      await page.locator('#rot-speed').selectOption(String(speed));
      await sleep(ms);
      return (await stand(page)).at - from;
    };
    await toYear(page, 1999);
    await pressPlay(page);
    const slow = await gone(1, 3000), fast = await gone(8, 3000);
    await pressPlay(page);
    assert(slow >= 1 && slow <= 5 && fast >= 12 && fast <= 32, `${slow} shows at 1 a second, ${fast} at 8`);
    return `${slow} and ${fast} shows in 3 s; ${options.join(' | ')}`;
  });
  await r.check('TL10', 'At every speed the playing board can be read in any frame: no row over another, and order, places and plays all of one show', async () => {
    const said = [];
    for (const speed of [1, 3, 8, 24]) {
      await page.locator('#rot-speed').selectOption(String(speed));
      // The first months, when places change most.
      await toYear(page, 1996);
      await sleep(700);
      const got = await page.evaluate(async ({ ms, speed }) => {
        const v = window.__hub.view('top-songs'), bad = [], moves = new Set(), shows = new Set();
        const boards = new Map(), board = (i) => boards.get(i) || boards.set(i, new Map(v.run.board(i).rows.map((r) => [r.song, r]))).get(i);
        // The latest show, up to a second and a half back, that every row in sight is right for.
        const oneShow = (rows) => {
          for (let i = v.at; i >= Math.max(0, v.at - Math.ceil(speed * 1.5)); i--) if (rows.every((r) => board(i).get(r.song)?.n === r.n && board(i).get(r.song).rank === r.rank)) return i;
          return -1;
        };
        document.querySelector('#top-songs .pill').click();
        for (const end = performance.now() + ms; performance.now() < end && !bad.length;) {
          await new Promise(requestAnimationFrame);
          const rows = [...document.querySelectorAll('.lb-list > li')].filter((li) => +getComputedStyle(li).opacity > 0.02)
            .map((li) => ({ y: li.getBoundingClientRect().top, h: li.offsetHeight, rank: +li.querySelector('.lb-rank').textContent, n: +li.querySelector('.lb-n').textContent, song: +li.querySelector('.lb-row').dataset.song, name: li.querySelector('.lb-name').textContent })).sort((a, b) => a.y - b.y);
          rows.slice(1).forEach((row, i) => {
            if (row.y < rows[i].y + rows[i].h - 1) bad.push(`${rows[i].name} over ${row.name} after show ${v.at + 1}`);
            if (row.rank < rows[i].rank) bad.push(`${rows[i].rank} above ${row.rank} after show ${v.at + 1}`);
          });
          moves.add([...document.querySelectorAll('.lb-list > li:not(.lb-gone) .lb-name')].map((n) => n.textContent).join());
          shows.add(v.at);
          if (oneShow(rows) < 0) bad.push(`after show ${v.at + 1} no one show has ${rows.map((r) => `${r.rank} ${r.name} ${r.n}`).join(', ')}`);
        }
        document.querySelector('#top-songs .pill').click();
        return { bad: bad.slice(0, 3), orders: moves.size, shows: shows.size };
      }, { ms: speed === 1 ? 6000 : 4000, speed });
      assert(!got.bad.length && (speed === 1 || got.orders > 1), `${speed} a second: ${JSON.stringify(got)}`);
      said.push(`${speed} a second: ${got.shows} shows, ${got.orders} orders`);
      await agrees(page);
    }
    return said.join('; ');
  });
  await ctx.close();
}
{
  const { ctx, page } = await open('/', { reducedMotion: 'reduce' });
  await r.check('TL4', 'With motion off the leaderboard jumps to a year at once, with nothing moving', async () => {
    await go(page, 'top-songs');
    await toYear(page, 1997);
    await toYear(page, 2001);
    const got = await page.evaluate(() => [document.querySelectorAll('.lb-list > li').length, document.querySelector('.lb').getAnimations({ subtree: true }).length]);
    assert(got.join() === '10,0', JSON.stringify(got));
    await agrees(page);
  });
  await r.check('TL11', 'At the end of every year the leaderboard ranks all the plays so far, recounted off the setlists, and fits a phone', async () => {
    const { Y0, Y1 } = await page.evaluate(() => window.__hub.ctx().derived.range());
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (let y = Y0; y <= Y1; y++) {
        await toYear(page, y);
        await agrees(page);
        const fit = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth,
          cut: [...document.querySelectorAll('.lb-rank,.lb-move,.lb-n,.rot-after')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent),
          short: [...document.querySelectorAll('.lb-row')].filter((n) => n.offsetHeight < 44).length }));
        assert(!fit.wide && !fit.cut.length && !fit.short, `${y} at ${width}: ${JSON.stringify(fit)}`);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    return `${Y0} to ${Y1} at 320 and 390 px`;
  });
  await r.check('TL5', 'With motion off, Play shows one show at a time on a timer, never faster than three a second, and draws no frames between', async () => {
    const speeds = await page.evaluate(() => [...document.querySelectorAll('#rot-speed option')].map((o) => +o.value));
    assert(speeds.join() === '1,3', 'speeds: ' + speeds);
    await toYear(page, 1998);
    const got = await page.evaluate(async () => {
      const v = window.__hub.view('top-songs'), seen = [];
      let moving = 0;
      document.querySelector('#top-songs .pill').click();
      for (const end = performance.now() + 2000; performance.now() < end;) {
        if (seen.at(-1) !== v.at) seen.push(v.at);
        if (window.__hub.loops() || document.querySelector('.lb').getAnimations({ subtree: true }).length) moving++;
        await new Promise((f) => setTimeout(f, 20));
      }
      document.querySelector('#top-songs .pill').click();
      return { seen, moving };
    });
    assert(!got.moving && got.seen.length >= 4 && got.seen.length <= 8 && got.seen.every((at, i) => at === got.seen[0] + i), JSON.stringify(got));
    await agrees(page);
  });
  await r.check('TL6', 'A Try’s answer goes once the reader moves the chart: a row, the slider or Play', async () => {
    const moves = {
      row: () => page.locator('.lb-row').nth(1).click(),
      slider: () => toYear(page, 2001),
      play: () => page.locator('#top-songs .pill').click(),
    };
    const said = () => page.evaluate(() => ({ answer: document.querySelector('#top-songs .try-answer').textContent, pressed: document.querySelectorAll('#top-songs .try[aria-pressed="true"]').length }));
    for (const [name, move] of Object.entries(moves)) {
      await page.locator('#top-songs .try').first().click();
      const before = await said();
      assert(before.answer && before.pressed === 1, `${name}: the Try did not answer: ${JSON.stringify(before)}`);
      await move();
      const after = await said();
      assert(!after.answer && !after.pressed, `${name}: ${JSON.stringify(after)}`);
    }
    return Object.keys(moves).join(', ');
  });
  await ctx.close();
}

// It's Good to Have You in the Band: every song played with Marlon, counted again here off the setlists.
const bandCount = (page) => page.evaluate(() => {
  const D = window.__hub.ctx().data, JAM = /\bJam\b|Drum|^unknown$|Medley|Soundcheck|Countdown|Improv/i, title = (t) => D.songs[t.song].title;
  const nights = D.shows.filter((s) => s.tracks.length), his = nights.filter((s) => s.date >= '2025-10-31'), before = new Set(), first = new Map();
  for (const s of nights) {
    if (s.date < '2025-10-31') { s.tracks.forEach((t) => before.add(title(t))); continue; }
    const guest = s.sitIns.filter((x) => /\bdrums\b/.test(x.plays) && x.guest.name !== 'Marlon Lewis').flatMap((x) => (x.ks.length ? x.ks : s.tracks.map((t) => t.k)));
    for (const t of s.tracks) if (!guest.includes(t.k) && !JAM.test(title(t)) && !first.has(title(t))) first.set(title(t), s.date);
  }
  return { shows: his.length, first: [...first], debuts: [...first.keys()].filter((x) => !before.has(x) && !his.some((s) => s.date < first.get(x) && s.tracks.some((t) => title(t) === x))).length,
    left: [...before].filter((x) => !JAM.test(x) && !first.has(x)) };
});
const bandScrub = (page, n) => page.evaluate((show) => {
  const s = document.querySelector('.band-controls input');
  s.value = show;
  s.dispatchEvent(new Event('input'));
}, n);
{
  const { ctx, page, log } = await open('/', { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
  const press = () => page.locator('#in-the-band .pill').click();
  const bars = () => page.locator('.still tbody tr').count();
  await r.check('MB1', 'The numbers, the first times and the songs still to come are the setlists’ own, with no percentage anywhere', async () => {
    await go(page, 'in-the-band');
    const want = await bandCount(page), stats = await page.locator('.band-stats dd').allTextContents();
    assert(stats.slice(0, 3).join() === [want.shows, want.first.length, want.debuts].join(), `${stats} on the page, ${want.shows}, ${want.first.length}, ${want.debuts} counted`);
    await page.locator('.band-panel [data-act="whole"]').click();
    const listed = await page.evaluate(() => [...document.querySelectorAll('.band-rows li')].map((li) => [li.querySelector('.band-name').textContent, li.querySelector('.band-date').textContent]));
    assert(JSON.stringify([...listed].sort()) === JSON.stringify([...want.first].sort()), 'the first times differ from the setlists');
    assert(listed.every((x, i) => !i || listed[i - 1][1] <= x[1]), 'the first times are out of order');
    assert(await bars() === 10, `${await bars()} rows before Show all`);
    await page.locator('.still .band-acts .link').click();
    const left = await page.locator('.still tbody th').allTextContents();
    assert(JSON.stringify([...left].sort()) === JSON.stringify([...want.left].sort()), `${left.length} still to come, ${want.left.length} counted`);
    const ones = (await page.locator('.still tbody .still-chance').allTextContents()).map((t) => +/^1 in ([\d,]+)$/.exec(t)?.[1].replace(/,/g, ''));
    assert(ones.length === left.length && ones.every((n, i) => n >= 1 && (!i || ones[i - 1] <= n)), 'the chances are missing or out of order: ' + ones.slice(0, 12));
    assert(!/%/.test(await page.locator('#in-the-band').innerText()), 'a percentage is on the page');
    assert(!log.errors.length, log.errors.join(' | '));
    return `${want.first.length} first times in ${want.shows} shows, ${left.length} still to come`;
  });
  await r.check('MB2', 'On a phone, Play brings itself, the song and the chart onto one screen, and the chart holds still from song to song', async () => {
    const bad = [];
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 664 });
      await go(page, 'home');
      await go(page, 'in-the-band');
      // The chart is tallest on a night of many first times, so give the first show sixteen, however few this archive has.
      await page.evaluate(() => {
        const v = window.__hub.view('in-the-band'), [first, ...rest] = v.facts.firsts;
        window.bandOwn = v.facts;
        v.facts = { ...v.facts, firsts: [[...first, ...Array(Math.max(0, 16 - first.length)).fill(first[0])], ...rest] };
      });
      await press();
      await sleep(1200);
      const at = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        return { deck: box('.deck').bottom, play: box('.band-controls'), now: box('.band-now'), chart: box('.band-svg'), high: innerHeight, wide: document.documentElement.scrollWidth > innerWidth };
      });
      if (at.play.top < at.deck || at.now.top < at.play.bottom || at.chart.top < at.now.bottom || at.chart.bottom > at.high || at.wide) bad.push(`${width}: ${JSON.stringify(at)}`);
      await press();
      const tops = await page.evaluate(() => {
        const v = window.__hub.view('in-the-band'), seen = new Set(), board = document.querySelector('.band-board').getBoundingClientRect().top;
        v.facts.steps.forEach((_, i) => { v.player.play(i); v.player.stop(); seen.add(Math.round(document.querySelector('.band-svg').getBoundingClientRect().top - board)); });
        return [...seen];
      });
      if (tops.length !== 1) bad.push(`${width}: the chart stands at ${tops}`);
      await page.evaluate(() => { window.__hub.view('in-the-band').facts = window.bandOwn; });
    }
    await page.setViewportSize({ width: 390, height: 664 });
    assert(!bad.length, bad.join('; '));
  });
  await r.check('MB2-end', 'Play ends with the newest first time still up, and from there, or from the latest show, Play has something to play', async () => {
    const { first, shows } = await bandCount(page), on = (date) => first.filter((x) => x[1] === date).map((x) => x[0]);
    const newest = on(first.at(-1)[1]), opening = on(first[0][1]), latest = await page.evaluate(() => window.__hub.ctx().data.shows.filter((s) => s.tracks.length).at(-1).date);
    const playOut = async () => {
      await page.evaluate(() => { const v = window.__hub.view('in-the-band'); v.player.play(v.facts.steps.length - 2); });
      await page.waitForFunction(() => !window.__hub.view('in-the-band').player.playing());
      await sleep(300);
    };
    const seen = () => page.evaluate(() => ({ song: document.querySelector('.band-song')?.textContent, lit: document.querySelectorAll('.band-sq:not(.dark)').length, live: !!document.querySelector('.band-board.live'),
      button: document.querySelector('#in-the-band .pill').textContent, playing: window.__hub.view('in-the-band').player.playing() }));
    const start = async () => { await page.evaluate(() => document.querySelector('#in-the-band .pill').click()); const got = await seen(); await press(); return got; };
    await playOut();
    const end = await seen();
    assert(end.live && !end.playing && newest.includes(end.song) && end.lit === first.length && end.button === 'Play every first time', 'at the end: ' + JSON.stringify(end));
    const again = await start();
    assert(again.playing && again.lit === 1 && opening.includes(again.song), 'Play from the end: ' + JSON.stringify(again));
    await bandScrub(page, shows);
    const picked = await start(), many = on(latest).length;
    assert(picked.playing && picked.lit === (many > 1 ? first.length - many + 1 : 1), 'Play from the latest show: ' + JSON.stringify(picked));
    await playOut();
    await bandScrub(page, 1);
    assert(!(await seen()).live && await page.locator('.band-rows li').count() === opening.length, 'the slider did not leave the last step');
    await playOut();
    await page.locator('.try-pick').selectOption({ label: 'Allen at the same point' });
    assert(!(await seen()).live && await page.locator('.band-allen').count() === 1, 'a Try did not leave the last step');
    return `ends on ${end.song}`;
  });
  await r.check('MB3', 'Play lights one song a second to begin with, or three, goes on from a pause, and starts from the show picked', async () => {
    await go(page, 'home');
    await go(page, 'in-the-band');
    const speeds = await page.locator('#in-the-band select.pick option').allTextContents();
    assert(speeds.length === 2 && /^1 song a second/.test(speeds[0]) && /^3 songs a second/.test(speeds[1]), speeds.join(' | '));
    const at = () => page.evaluate(() => window.__hub.view('in-the-band').look.at);
    await bandScrub(page, 20);
    const from = await page.evaluate(() => window.__hub.view('in-the-band').facts.steps.findIndex((s) => s.n === 19));
    await press();
    await sleep(2500);
    await press();
    const slow = await at();
    assert(slow - from >= 1 && slow - from <= 4, `from step ${from} to ${slow} in 2.5 s`);
    await page.locator('#in-the-band select.pick').selectOption('3');
    await press();
    await sleep(2500);
    await press();
    const fast = await at();
    assert(fast - slow >= 5 && fast - slow <= 10, `from step ${slow} to ${fast} in 2.5 s at three`);
    const lit = await page.evaluate(() => [document.querySelectorAll('.band-sq:not(.dark)').length, +document.querySelector('.band-total').textContent,
      window.__hub.view('in-the-band').facts.steps.slice(0, window.__hub.view('in-the-band').look.at + 1).filter((s) => s.row).length]);
    assert(lit[0] === lit[1] && lit[1] === lit[2], 'squares lit, the count and the songs so far: ' + lit);
    return `${slow - from} then ${fast - slow} steps`;
  });
  await r.check('MB4', 'A show picked on the chart lists its first times and opens; a Try’s answer goes once the chart moves', async () => {
    await page.locator('.try-pick').selectOption({ label: 'The longest wait he ended' });
    assert(/^.+, on \d{4}-\d\d-\d\d: the first time since/.test(await page.locator('.try-answer').textContent()), 'no answer');
    await page.locator('.band-stage').scrollIntoViewIfNeeded();
    const box = await page.locator('.band-svg').boundingBox();
    await page.touchscreen.tap(box.x + 28, box.y + 80);
    const got = await page.evaluate(() => ({ answer: document.querySelector('.try-answer').textContent, picked: window.__hub.view('in-the-band').look.picked, rows: document.querySelectorAll('.band-rows li').length,
      want: window.__hub.view('in-the-band').facts.firsts[0].length }));
    assert(!got.answer && got.picked === 0 && got.rows === got.want, JSON.stringify(got));
    await page.locator('[data-act="open"]').click();
    const night = await page.evaluate(() => [window.__hub.active(), window.__hub.ctx().data.shows[window.__hub.state().show].date]);
    assert(night.join() === 'one-show,2025-10-31', night.join());
  });
  await r.check('MB5', 'Still to come is searched and filtered, says when nothing matches, and fits a phone', async () => {
    await go(page, 'in-the-band');
    for (const [kind, test] of [['original', /original1 in [\d,]+$/], ['cover', /cover1 in [\d,]+$/], ['once', /^.*1 time/]]) {
      await page.locator(`.still [data-kind="${kind}"]`).click();
      const rows = await page.locator('.still tbody tr').allTextContents();
      assert(rows.length === 10 && rows.every((t) => test.test(t)), `${kind}: ${rows[0]}`);
    }
    await page.locator('.still [data-kind="all"]').click();
    await page.locator('.still input').fill('VERY moon');
    assert((await page.locator('.still tbody th').allTextContents()).join() === 'The Very Moon', 'the search did not find it');
    await page.locator('.still input').fill('zzz');
    assert(await bars() === 0 && /No song/.test(await page.locator('.still .band-acts').innerText()), 'nothing says there is no match');
    await page.locator('.still input').fill('');
    for (const width of [320, 390, 700, 900]) {
      await page.setViewportSize({ width, height: 800 });
      await sleep(300);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `wider than the screen at ${width}`);
    }
  });
  await ctx.close();
}
{
  const { ctx, page } = await open('/', { reducedMotion: 'reduce' });
  await r.check('MB6', 'With motion off, Play steps song by song on a timer and draws no frames, the list opens on twenty rows, and Allen’s line waits for its Try', async () => {
    await go(page, 'in-the-band');
    assert(await page.locator('.still tbody tr').count() === 20, 'rows: ' + await page.locator('.still tbody tr').count());
    assert(await page.locator('.band-allen').count() === 0, 'Allen’s line is up at rest');
    await page.locator('.try', { hasText: 'Allen at the same point' }).click();
    assert(await page.locator('.band-allen').count() === 1, 'the Try drew no line');
    await page.locator('#in-the-band .pill').click();
    const got = await page.evaluate(async () => {
      const seen = [];
      let frames = 0;
      for (const end = performance.now() + 2600; performance.now() < end;) {
        const name = document.querySelector('.band-song').textContent;
        if (seen.at(-1) !== name) seen.push(name);
        if (window.__hub.loops()) frames++;
        await new Promise((f) => setTimeout(f, 20));
      }
      return { seen, frames };
    });
    await page.locator('#in-the-band .pill').click();
    assert(got.seen.length >= 2 && got.seen.length <= 4 && !got.frames, JSON.stringify(got));
    return got.seen.join(', ');
  });
  await ctx.close();
}

const failed = r.summary();
await b.close();
server.close();
previewServer.close();
process.exit(failed ? 1 : 0);
