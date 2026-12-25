// Acceptance checks for Bisco Cracked's shows step, phone first: BS1 to BS20. The shows each check uses are read off
// the page's own data, so the suite runs on the invented fixture archive as well as the real one.
// Usage: node tests/biscuits-cracked-shows.mjs   (after a build)
// On its own: npm --prefix hub run test:biscuits-cracked-shows
//
// A Phantasy Tour paste here is shaped the way that site prints a list of shows: each show's date tile puts its
// month (moment's 'MMM'), day and year on lines of their own, then the band, the venue and the "i was there"
// button, inside whatever else Select All picked up on the page.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { wrapPage } from '../skeleton.mjs';
import { PHONE, DESK, FANS, VIEW, cooked, mockTapes, RELISTEN, ARCHIVE } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser();
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:'));
const TAPE = [RELISTEN, ARCHIVE];
const tapeAsked = (log) => log.requests.filter((u) => TAPE.some((re) => re.test(u)));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KEY = 'long-segue:yours';

// A phone on Bisco Cracked. opts.saved seeds the saved list once; opts.path is the address to open; opts.init runs first;
// opts.routes(page) answers its requests, and opts.until is the load state to wait for.
async function openCracked(opts = {}) {
  const ctx = await b.newContext({ ...(opts.desk ? DESK : PHONE), deviceScaleFactor: 1, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push(q.url()));
  if (opts.routes) await opts.routes(page);
  if (opts.init) await page.addInitScript(opts.init);
  if (opts.saved) {
    await page.addInitScript(([key, saved]) => {
      if (!sessionStorage.getItem('bs-seeded')) { localStorage.setItem(key, JSON.stringify(saved)); sessionStorage.setItem('bs-seeded', '1'); }
    }, [KEY, opts.saved]);
  }
  await page.goto(base + (opts.path || '/#' + VIEW), { waitUntil: opts.until || 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  await sleep(300);
  r.setPage(page);
  return { ctx, page, log };
}

// Three nights, each the only show on its date, from the archive's first year, and the PT paste that names them.
const nights = (page) => page.evaluate(() => {
  const D = window.__hub.ctx().data, keys = new Set(D.showKey);
  return D.shows.filter((s) => !keys.has(s.date + '-2') && !D.showKey[s.i].endsWith('-2')).slice(0, 3)
    .map((s) => ({ key: D.showKey[s.i], date: s.date, venue: s.venue.name }));
});
function ptPaste(list) {
  const tile = (n) => { const [y, m, d] = n.date.split('-').map(Number); return [MON[m - 1], String(d), String(y)]; };
  return ['Phantasy Tour', 'My Shows', ...list.flatMap((n) => [...tile(n), 'The Disco Biscuits', n.venue, 'i was there']),
    'Jul', '4', '2031', 'Phish', 'Somewhere Else', 'I WAS THERE', '© 1999-2026 Sounding Boards, LLC. All rights reserved.', 'v20261106.50'].join('\n');
}
const saved = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), KEY);
const playing = (page) => page.evaluate((id) => { const i = window.HUB.hub.instance(id); return !!(i && i.clock && i.player && i.clock.state().playing); }, VIEW);

await r.check('BS1', 'A phone with no marked show lands on the shows step: the paste box first, Phantasy Tour in a new tab, a search, Play with sound and without waiting, and nothing asked of another host', async () => {
  const { ctx, page, log } = await openCracked();
  const at = await page.evaluate(() => {
    const root = document.querySelector('#biscuits-cracked .ck-ramp'), order = (q) => [...root.querySelectorAll('textarea, a, input, button')].filter((n) => n.offsetParent).findIndex((n) => n.matches(q));
    const pt = root.querySelector('.ck-pt-go'), box = root.querySelector('#ck-paste');
    return { ramp: !!root, cards: document.querySelectorAll('.ck-card').length, first: order('#ck-paste') === 0, label: root.querySelector('label[for="ck-paste"]').textContent,
      pt: pt && { href: pt.href, target: pt.target, rel: pt.rel }, steps: root.querySelectorAll('.ck-pt-steps li').length, pics: root.querySelectorAll('.ck-pt-steps svg').length,
      find: !!root.querySelector('#ck-find'), crack: [...root.querySelectorAll('.ck-go button')].map((x) => `${x.innerText.replace(/\s+/g, ' ')}:${x.disabled}`).join(' | '), how: getComputedStyle(document.querySelector('#biscuits-cracked .how')).display,
      fontPx: parseFloat(getComputedStyle(box).fontSize), boxBottom: box.getBoundingClientRect().bottom, goBottom: root.querySelector('.ck-go').getBoundingClientRect().bottom,
      screen: innerHeight };
  });
  assert(at.ramp && !at.cards && at.first && /Paste your shows/.test(at.label), JSON.stringify(at));
  assert(at.pt && at.pt.href === 'https://www.phantasytour.com/my/shows' && at.pt.target === '_blank' && /noopener/.test(at.pt.rel), 'Phantasy Tour link ' + JSON.stringify(at.pt));
  assert(at.steps === 3 && at.pics === 3 && at.find && at.crack === 'Play with sound:true | Play without sound:true' && at.how === 'none', JSON.stringify(at));
  assert(at.fontPx >= 16, 'the paste box text is ' + at.fontPx + ' px: a phone zooms in on it');
  assert(at.boxBottom < at.screen && at.goBottom <= at.screen + 1, `paste box ends at ${at.boxBottom}, Play bar at ${at.goBottom} on a ${at.screen} px screen`);
  assert((await page.evaluate(() => location.hash)) === '#' + VIEW, 'the address changed');
  assert(!log.errors.length && !outside(log).length, [...log.errors, ...outside(log)].slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('BS2', 'Paste path: a Phantasy Tour list pasted in is counted live, the date with no show is named, the list is saved in Your shows\' shape, and Play, with sound, plays the story: 3 taps', async () => {
  const { ctx, page, log } = await openCracked();
  await mockTapes(page);
  const list = await nights(page);
  let taps = 0;
  await page.locator('#ck-paste').tap(); taps++;                         // press the box
  await page.keyboard.insertText(ptPaste(list)); taps++;                 // Paste
  const found = await page.locator('.ck-found').innerText(), unknown = await page.locator('.ck-unknown').innerText();
  assert(found === '3 shows found', 'the count reads ' + found);
  assert(/Jul\s+4\s+2031/.test(unknown) && !list.some((n) => unknown.includes(n.date)), 'unknown reads ' + unknown);
  const st = await saved(page);
  assert(st && st.year === 1999 && st.state === 'NY' && JSON.stringify(st.attended) === JSON.stringify(list.map((n) => n.key)), 'saved ' + JSON.stringify(st));
  assert(!tapeAsked(log).length, 'the step asked a tape host before the press: ' + tapeAsked(log).join(', '));
  await page.locator('.ck-crack').tap(); taps++;
  await cooked(page);
  const v = await page.evaluate((id) => window.__hub.view(id).nights.map((s) => s.date), VIEW);
  assert(await playing(page), 'the story is not playing');
  assert(JSON.stringify(v) === JSON.stringify(list.map((n) => n.date)), 'the story plays ' + v.join(', '));
  assert(taps === 3 && (await page.evaluate(() => location.hash)) === '#' + VIEW, `${taps} taps, address ${await page.evaluate(() => location.hash)}`);
  assert(await page.evaluate((id) => window.HUB.hub.instance(id).sound.on(), VIEW), 'the story plays without its sound');
  const other = outside(log).filter((u) => !TAPE.some((re) => re.test(u)));
  assert(!log.errors.length && !other.length, [...log.errors, ...other].slice(0, 3).join('; '));
  await ctx.close();
  return `${taps} taps from landing to the story playing with its sound, with the list already copied`;
});

await r.check('BS3', 'Search path: a date typed in the search finds its night, a tap puts it in the list, and Play without sound plays the story with its sound off: 3 taps', async () => {
  const { ctx, page, log } = await openCracked();
  const [n] = await nights(page);
  const [y, m, d] = n.date.split('-').map(Number);
  let taps = 0;
  await page.locator('#ck-find').tap(); taps++;
  await page.keyboard.type(`${m}/${d}/${String(y).slice(2)}`);
  const hit = page.locator(`.ck-hit[data-key="${n.key}"]`);
  await hit.waitFor({ timeout: 3000 });
  assert((await page.locator('.ck-hit').count()) === 1, 'a whole date lists ' + (await page.locator('.ck-hit').count()) + ' nights');
  await hit.tap(); taps++;
  assert((await hit.getAttribute('aria-pressed')) === 'true' && (await page.locator(`.ck-x[data-key="${n.key}"]`).count()) === 1, 'not in the list after the tap');
  assert(JSON.stringify((await saved(page)).attended) === JSON.stringify([n.key]), 'saved ' + JSON.stringify(await saved(page)));
  await page.locator('.ck-quiet').tap(); taps++;
  await cooked(page);
  assert(await playing(page), 'the story is not playing');
  assert(!(await page.evaluate((id) => window.HUB.hub.instance(id).sound.on(), VIEW)), 'the story plays with its sound on');
  assert(!log.errors.length && !outside(log).length, [...log.errors, ...outside(log)].slice(0, 3).join('; '));
  await ctx.close();
  return `${taps} taps and one typed date`;
});

await r.check('BS4', 'The search finds by venue, city and year, at most eight at a time, and the list takes a night off again; a pasted night taken off stays off while the paste stands', async () => {
  const { ctx, page } = await openCracked();
  const list = await nights(page);
  const venue = list[0].venue;
  await page.fill('#ck-find', venue);
  const byVenue = await page.locator('.ck-hit').allInnerTexts();
  assert(byVenue.length && byVenue.every((t) => t.toLowerCase().includes(venue.toLowerCase())), `${venue}: ` + byVenue.join(' | '));
  await page.fill('#ck-find', list[0].date.slice(0, 4));
  const byYear = await page.locator('.ck-hit .num').allInnerTexts();
  assert(byYear.length > 0 && byYear.length <= 8 && byYear.every((t) => t.startsWith(list[0].date.slice(0, 4))), 'by year: ' + byYear.join(', '));
  // With the list open the step runs past the screen, and Play holds to the foot of it.
  const bar = await page.evaluate(() => [document.querySelector('.ck-go').getBoundingClientRect().bottom, innerHeight, document.documentElement.scrollHeight]);
  assert(bar[2] > bar[1] && Math.abs(bar[0] - bar[1]) < 2, `Play bar ends at ${bar[0]} of ${bar[1]}, page ${bar[2]} tall`);
  await page.fill('#ck-find', 'zzzz no such place');
  assert((await page.locator('.ck-find-said').innerText()) === 'No show matches that.', 'nothing found reads ' + (await page.locator('.ck-find-said').innerText()));
  await page.fill('#ck-paste', ptPaste(list));
  const chip = page.locator(`.ck-x[data-key="${list[1].key}"]`);
  assert((await page.locator('.ck-x').count()) === 3, 'listed: ' + (await page.locator('.ck-x').count()));
  await chip.tap();
  assert(!(await saved(page)).attended.includes(list[1].key) && (await page.locator('.ck-x').count()) === 2, 'the list did not take its night off');
  await page.locator('#ck-paste').press('End');
  await page.keyboard.insertText('\n');
  assert(!(await saved(page)).attended.includes(list[1].key), 'editing the box brought back a night taken off in the list');
  assert((await page.locator('.ck-count').innerText()) === '2 shows marked', 'count reads ' + (await page.locator('.ck-count').innerText()));
  await ctx.close();
});

await r.check('BS5', 'A returning fan goes straight into the story; Your shows, in the card\'s first row and under it, opens the step at the same address with a row for each saved night, and Play goes back', async () => {
  const first = await openCracked();
  const list = await nights(first.page);
  await first.ctx.close();
  const { ctx, page, log } = await openCracked({ saved: { year: 2004, state: 'CO', attended: list.map((n) => n.key) } });
  assert(!(await page.locator('.ck-ramp').count()) && (await page.locator('.ck-card').count()), 'a fan with shows did not open on the story');
  const edit = page.locator('.ck-edit');
  assert(await edit.innerText() === 'Your shows (3)', 'under the story: ' + (await edit.innerText()));
  await page.locator('.ck-stage .ck-yours').tap();
  await page.waitForSelector('.ck-ramp');
  const chips = await page.locator('.ck-x').evaluateAll((bs) => bs.map((x) => x.dataset.key));
  assert(JSON.stringify(chips) === JSON.stringify(list.map((n) => n.key)), 'listed ' + chips.join(', '));
  assert((await page.evaluate(() => location.hash)) === '#' + VIEW, 'Your shows moved the address');
  assert(JSON.stringify(await saved(page)) === JSON.stringify({ year: 2004, state: 'CO', attended: list.map((n) => n.key) }), 'opening the step rewrote the list');
  await page.locator(`.ck-x[data-key="${list[0].key}"]`).tap();
  const st = await saved(page);
  assert(st.year === 2004 && st.state === 'CO' && JSON.stringify(st.attended) === JSON.stringify(list.slice(1).map((n) => n.key)), 'saved ' + JSON.stringify(st));
  await page.locator('.ck-quiet').tap();
  await page.waitForSelector('.ck-card');
  const v = await page.evaluate((id) => window.__hub.view(id).nights.length, VIEW);
  assert(v === 2, 'the story plays ' + v + ' nights');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS6', 'The old Your shows addresses open the shows step even for a fan with shows, and the bar then reads #biscuits-cracked', async () => {
  const first = await openCracked();
  const list = await nights(first.page);
  await first.ctx.close();
  const out = [];
  for (const old of ['your-shows', 'yours']) {
    const { ctx, page, log } = await openCracked({ path: '/#' + old, saved: { year: 1999, state: 'NY', attended: [list[0].key] } });
    await page.waitForSelector('.ck-ramp');
    const at = await page.evaluate(() => ({ hash: location.hash, active: window.__hub.active(), chips: document.querySelectorAll('.ck-x').length }));
    assert(at.hash === '#' + VIEW && at.active === VIEW && at.chips === 1, `#${old}: ` + JSON.stringify(at));
    await page.evaluate(() => { location.hash = 'every-show'; });
    await page.waitForFunction(() => window.__hub.active() === 'every-show');
    await page.evaluate(() => { location.hash = 'your-shows'; });
    await page.waitForFunction((id) => window.__hub.active() === id && !!document.querySelector('.ck-ramp'), VIEW);
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    out.push('#' + old);
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BS7', 'The shared /cracked address lands a fan with none marked on the shows step, at the site\'s own address', async () => {
  const built = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'the-long-segue.html'), 'utf8');
  const landing = wrapPage(built, { landing: 'cracked' });
  const ctx = await b.newContext({ ...PHONE, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.route(base + '/cracked', (q) => q.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: landing }));
  await page.goto(base + '/cracked', { waitUntil: 'load' });
  await page.waitForFunction((id) => window.__hub && window.__hub.ready && window.__hub.active() === id, VIEW, { timeout: 20000 });
  const at = await page.evaluate(() => ({ path: location.pathname, hash: location.hash, ramp: !!document.querySelector('#ck-paste') }));
  assert(at.path === '/' && at.hash === '#' + VIEW && at.ramp, JSON.stringify(at));
  await ctx.close();
});

await r.check('BS8', 'With this browser\'s storage refused, or only its writes refused, a pasted list still plays, and a saved list holding dead keys opens the step without rewriting it', async () => {
  const blocked = await openCracked({ init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage blocked'); } }); } });
  const list = await nights(blocked.page);
  await blocked.page.fill('#ck-paste', ptPaste(list));
  await blocked.page.locator('.ck-quiet').tap();
  await blocked.page.waitForSelector('.ck-card', { timeout: 5000 });
  assert(!blocked.log.errors.length, blocked.log.errors.slice(0, 2).join('; '));
  await blocked.ctx.close();
  const full = await openCracked({ init: () => { Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; } });
  await full.page.fill('#ck-paste', ptPaste(list));
  await full.page.locator('.ck-quiet').tap();
  await full.page.waitForSelector('.ck-card', { timeout: 5000 });
  assert(!full.log.errors.length, full.log.errors.slice(0, 2).join('; '));
  await full.ctx.close();
  const junk = { year: 1999, state: 'NY', attended: [list[0].key, '2025-10-31-2', 'not-a-key', 42, null] };
  const { ctx, page, log } = await openCracked({ path: '/#your-shows', saved: junk });
  await page.waitForSelector('.ck-ramp');
  const chips = await page.locator('.ck-x').evaluateAll((bs) => bs.map((x) => x.dataset.key));
  assert(JSON.stringify(chips) === JSON.stringify([list[0].key]) && (await page.locator('.ck-count').innerText()) === '1 show marked', 'listed ' + chips.join(', '));
  assert(JSON.stringify(await saved(page)) === JSON.stringify(junk), 'opening the step rewrote the list: ' + JSON.stringify(await saved(page)));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS9', 'The home screen tiles Bisco Cracked as a live view under Shows, where Your shows was, with no Your shows tile and no Coming soon tile', async () => {
  const { ctx, page } = await openCracked({ path: '/' });
  const at = await page.evaluate(() => {
    const t = document.querySelector('a.tile[data-id="biscuits-cracked"]');
    return { live: !!t, under: t && t.closest('.tile-group').querySelector('h2').textContent, yours: !!document.querySelector('[data-id="your-shows"]'),
      soon: document.querySelectorAll('.tile-soon').length };
  });
  assert(at.live && at.under === 'Shows' && !at.yours && !at.soon, JSON.stringify(at));
  await page.locator('a.tile[data-id="biscuits-cracked"]').tap();
  await page.waitForSelector('#ck-paste');
  await ctx.close();
});

// Every AudioContext the page makes, kept in window.__acs with the event being handled when it was made: this
// headless browser starts audio without a gesture, so the event is what shows the audio was made inside the press.
function recordContexts() {
  const AC = window.AudioContext;
  window.__acs = [];
  window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acs.push({ ac: this, during: window.event ? window.event.type : null }); } };
}

await r.check('BS10', 'Play, with sound, presses the story\'s sound button inside the same press: its audio starts there, and its first tape is asked of api.relisten.net, then archive.org, and no other host; Play without sound asks no host and makes no audio', async () => {
  const out = [];
  for (const sound of [true, false]) {
    const { ctx, page, log } = await openCracked({ init: recordContexts });
    await mockTapes(page);
    const list = await nights(page);
    await page.fill('#ck-paste', list.map((n) => n.date).join('\n'));
    await sleep(200);
    assert(!tapeAsked(log).length && !(await page.evaluate(() => window.__acs.length)), 'the step asked for sound before the press');
    await page.locator(sound ? '.ck-crack' : '.ck-quiet').tap();
    await cooked(page);
    await sleep(300);
    const at = await page.evaluate((id) => {
      const inst = window.HUB.hub.instance(id), v = window.__hub.view(id), m = v.F.cards[v.ids[0]].moment;
      const btn = document.querySelector('.ck-stage .ck-card:last-child .ck-snd');
      return { on: inst.sound.on(), pressed: btn.getAttribute('aria-pressed'), at: inst.player.at(), date: m && m.show.date, acs: window.__acs.map((x) => `${x.during}:${x.ac.state}`),
        foot: document.querySelector('.ck-stage .ck-card:last-child .ck-foot').textContent };
    }, VIEW);
    const asked = tapeAsked(log);
    if (sound) {
      assert(at.on && at.pressed === 'true', 'the story\'s sound is off after Play, with sound: ' + JSON.stringify(at));
      assert(at.acs.length === 1 && at.acs[0] === 'click:running', 'the audio did not start inside the press: ' + JSON.stringify(at.acs));
      assert(at.foot !== 'Tap to hear it' && at.foot !== '', `the tape line reads "${at.foot}"`);
      // An archive with no tapes (the invented fixture) has nothing to ask for.
      if (at.date) assert(asked.length && asked[0] === 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/' + at.date, 'first asked ' + asked.slice(0, 2).join(', '));
      else assert(!asked.length, 'a story with no tape asked ' + asked.join(', '));
    } else {
      assert(!at.on && at.pressed === 'false' && !at.acs.length && at.foot === '', 'Play without sound made sound: ' + JSON.stringify(at));
      assert(!asked.length, 'Play without sound asked a tape host: ' + asked.join(', '));
    }
    const other = outside(log).filter((u) => !TAPE.some((re) => re.test(u)));
    assert(!log.errors.length && !other.length, [...log.errors, ...other].slice(0, 3).join('; '));
    out.push(`${sound ? 'with sound' : 'without'}: ${asked.length} tape requests`);
    await ctx.close();
  }
  return out.join(', ');
});

// Five nights over the archive's first years, and one marked list of them.
const spread = (page) => page.evaluate(() => { const D = window.__hub.ctx().data, n = D.shows.length; return [0, 0.2, 0.4, 0.6, 0.8].map((x) => D.showKey[D.shows[Math.floor(n * x)].i]); });
async function openList(opts = {}) {
  const first = await openCracked(), keys = await spread(first.page);
  await first.ctx.close();
  const st = { year: 2004, state: 'CO', attended: keys };
  return { ...(await openCracked({ path: '/#your-shows', saved: st, ...opts })), keys, st };
}

await r.check('BS11', 'The list runs by year, oldest first, with each night\'s room and town; one taken off stays in its place struck through until Undo puts it back, and the count follows', async () => {
  const { ctx, page, log, keys } = await openList();
  const read = () => page.evaluate(() => ({ years: [...document.querySelectorAll('.ck-year h3')].map((h) => h.firstChild.textContent), rows: [...document.querySelectorAll('.ck-night')].map((n) => n.querySelector('.num').textContent),
    rooms: [...document.querySelectorAll('.ck-room b')].every((n) => n.textContent), off: [...document.querySelectorAll('.ck-night.off .num')].map((n) => n.textContent), sum: document.querySelector('.ck-sum').textContent,
    count: document.querySelector('.ck-count').textContent, box: !!document.querySelector('#ck-paste').offsetParent }));
  const at = await read(), dates = keys.map((k) => k.slice(0, 10));
  assert(JSON.stringify(at.rows) === JSON.stringify([...dates].sort()) && JSON.stringify(at.years) === JSON.stringify([...new Set(dates.map((d) => d.slice(0, 4)))].sort()) && at.rooms, JSON.stringify(at));
  assert(at.sum === `5 shows · ${at.years[0]} to ${at.years[at.years.length - 1]}` && !at.box, JSON.stringify(at));
  await page.locator(`.ck-x[data-key="${keys[1]}"]`).tap();
  const off = await read();
  assert(off.rows.length === 5 && off.off.join() === dates[1] && off.count === '4 shows marked' && !(await saved(page)).attended.includes(keys[1]), 'taken off: ' + JSON.stringify(off));
  await page.locator(`.ck-undo[data-key="${keys[1]}"]`).tap();
  const back = await read();
  assert(!back.off.length && back.count === '5 shows marked' && (await saved(page)).attended.includes(keys[1]), 'undone: ' + JSON.stringify(back));
  await page.locator('.ck-add-btn').tap();
  assert(await page.locator('#ck-paste').isVisible() && (await page.locator('.ck-add-btn').innerText()) === 'Done adding', 'Add shows did not open the box');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS12', 'Clear all asks first and names the two other views, Keep my shows changes nothing, and once cleared Undo brings the whole list back, even after a reload; marking a show ends the Undo', async () => {
  const { ctx, page, log, st } = await openList();
  await page.locator('.ck-clear').tap();
  const ask = await page.locator('.ck-ask').innerText();
  assert(ask.replace(/\s+/g, ' ') === 'Clear all 5 shows? Your shows are one list for the whole site. Clearing it also takes “I was there” off these 5 nights in Dissect a show and Every show. Clear all 5 Keep my shows', 'asks: ' + ask);
  await page.locator('.ck-clear-no').tap();
  assert(!(await page.locator('.ck-ask').isVisible()) && JSON.stringify(await saved(page)) === JSON.stringify(st), 'Keep my shows changed something');
  const clear = async () => { await page.locator('.ck-clear').tap(); await page.locator('.ck-clear-yes').tap(); };
  await clear();
  const done = await page.locator('.ck-cleared').innerText();
  assert(done.replace(/\s+/g, ' ') === 'All 5 shows cleared, here and in Dissect a show and Every show. Undo', 'says: ' + done);
  assert(JSON.stringify(await saved(page)) === JSON.stringify({ ...st, attended: [] }) && await page.locator('#ck-paste').isVisible() && await page.locator('.ck-crack').isDisabled(), 'cleared: ' + JSON.stringify(await saved(page)));
  await page.reload({ waitUntil: 'load' });
  await page.locator('.ck-clear-undo').tap();
  assert(JSON.stringify(await saved(page)) === JSON.stringify(st) && (await page.locator('.ck-night').count()) === 5 && !(await page.locator('.ck-cleared').isVisible()), 'Undo left ' + JSON.stringify(await saved(page)));
  await clear();
  await page.fill('#ck-paste', st.attended[0].slice(0, 10));
  assert(!(await page.locator('.ck-cleared').isVisible()), 'Undo stands after a show was marked');
  await page.fill('#ck-paste', '');
  assert(!(await page.locator('.ck-cleared').isVisible()), 'Undo came back once the show was gone');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS13', 'On a phone the feedback button covers neither Play nor Play without sound, down to 320 px wide; on a wide screen Play stays in view beside the list', async () => {
  const boxes = (page) => page.evaluate(() => Object.fromEntries(['.ck-crack', '.ck-quiet', '.ck-count', '.fb-open', '.ck-list'].map((q) => { const x = document.querySelector(q).getBoundingClientRect(); return [q, { l: x.left, r: x.right, t: x.top, b: x.bottom }]; })));
  const meet = (x, y) => x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b;
  const { ctx, page } = await openList();
  for (const width of [320, 360, 390, 430, 640]) {
    await page.setViewportSize({ width, height: 844 });
    await sleep(150);
    const at = await boxes(page);
    for (const q of ['.ck-crack', '.ck-quiet', '.ck-count']) assert(!meet(at[q], at['.fb-open']), `${q} is under the feedback button at ${width} px: ` + JSON.stringify(at));
    assert(!meet(at['.ck-count'], at['.ck-quiet']) && at['.ck-crack'].r <= width, `the bar does not fit ${width} px: ` + JSON.stringify(at));
  }
  await ctx.close();
  const wide = await openList({ desk: true }), at = await boxes(wide.page);
  assert(at['.ck-crack'].l > at['.ck-list'].r && at['.ck-crack'].b < 900 && !meet(at['.ck-crack'], at['.fb-open']), 'on a wide screen: ' + JSON.stringify(at));
  await wide.ctx.close();
});

await r.check('BS14', 'Every card, the encore\'s Photograph included, has Your shows in its first row, inside the card and clear of the words beside it', async () => {
  const { ctx, page, log } = await openCracked({ saved: { year: 1999, state: 'NY', attended: FANS.find((f) => f.id === 'a').nights } });
  const ids = await page.evaluate((id) => window.__hub.view(id).ids, VIEW);
  assert(ids[ids.length - 1] === 'card', 'the last card is ' + ids[ids.length - 1]);
  for (let i = 0; i < ids.length; i++) {
    const at = await page.evaluate(([id, j]) => {
      window.HUB.hub.instance(id).player.show(j);
      const w = document.querySelector('.ck-stage .ck-where'), y = w.querySelector('.ck-yours'), a = w.firstElementChild.getBoundingClientRect(), z = y && y.getBoundingClientRect();
      return { text: y && y.textContent, gap: z && z.left - a.right, right: z && w.getBoundingClientRect().right + 0.5 >= w.querySelector('.ck-pp').getBoundingClientRect().left };
    }, [VIEW, i]);
    assert(at.text === 'Your shows' && at.gap >= 6 && at.right, `${ids[i]}: ` + JSON.stringify(at));
  }
  await page.locator('.ck-stage .ck-yours').tap();
  await page.waitForSelector('.ck-list');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${ids.length} cards`;
});

// The cooking screen driven by its own callback, over a story whose sound is never started.
const cookBy = (page, loud = true) => page.evaluate(([id, on]) => {
  const v = window.__hub.view(id), inst = window.HUB.hub.instance(id), m = v.F.cards[v.ids[0]].moment;
  const s = [...v.nights].find((x) => x.tracks.length), fake = { show: s, k: 0, cue: 'start' };
  if (!m) v.F = { ...v.F, cards: { ...v.F.cards, [v.ids[0]]: { ...v.F.cards[v.ids[0]], moment: fake } } };
  v.sound.follow = (f) => { window.__step = f; };
  window.__at = performance.now();
  inst.clock.again();
  inst.cook(on);
}, [VIEW, loud]);
const screen = (page) => page.evaluate((id) => {
  const c = document.querySelector('.ck-cook'), st = window.HUB.hub.instance(id).clock.state();
  return { up: !!c, steps: c ? [...c.querySelectorAll('.ck-steps li')].map((l) => l.innerText.replace(/\s+/g, ' ')) : [], whole: document.querySelectorAll('.ck-cook .whole').length, playing: st.playing, ct: st.ct, skip: !!(c && c.querySelector('.ck-skip')) };
}, VIEW);

await r.check('BS15', 'Cooking: the logo\'s pieces are the nights, the cards and the first tape, which says each real step; the story is held at its start until the tape plays, whatever story key is pressed, with Skip focused or not, then the logo cracks and is gone', async () => {
  const first = await openCracked(), keys = await spread(first.page);
  await first.ctx.close();
  const { ctx, page, log } = await openCracked({ saved: { year: 1999, state: 'NY', attended: keys } });
  await cookBy(page);
  await page.waitForFunction(() => document.querySelectorAll('.ck-cook .whole').length === 2);
  const a = await screen(page);
  assert(a.skip && !a.playing && a.ct === 0 && /^✓ 5 nights counted \d{4} to \d{4}$/.test(a.steps[0]) && /^✓ \d+ cards drawn$/.test(a.steps[1]) && /First tape · .+ Asking relisten\.net where the tape is\.$/.test(a.steps[2]), JSON.stringify(a));
  await page.evaluate(() => window.__step(1));
  assert(/Found\. Asking archive\.org for the file\.$/.test((await screen(page)).steps[2]), 'found: ' + JSON.stringify(await screen(page)));
  await page.evaluate(() => window.__step(2));
  assert(/archive\.org answered\. The tape is arriving\.$/.test((await screen(page)).steps[2]), 'arriving: ' + JSON.stringify(await screen(page)));
  await page.keyboard.press('ArrowRight');
  await page.locator('.ck-skip').focus();
  for (const key of ['ArrowRight', 'End']) await page.keyboard.press(key);
  assert(await page.evaluate(() => document.activeElement.matches('.ck-skip')), 'Skip lost the focus');
  const whole = await page.evaluate(() => { window.__step(3); return { n: document.querySelectorAll('.ck-cook .whole').length, t: document.querySelector('.ck-steps li:last-child').innerText }; });
  assert(whole.n === 3 && /playing$/.test(whole.t), JSON.stringify(whole));
  await cooked(page);
  const z = await screen(page);
  assert(z.playing && z.ct < 4000 && (await page.evaluate((id) => window.HUB.hub.instance(id).player.at(), VIEW)) === 0 && !(await page.evaluate(() => document.querySelector('.ck-stage').inert)), 'after: ' + JSON.stringify(z));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS16', 'A tape that does not come starts the story at 4 seconds, saying the sound joins when it lands; one that fails starts it sooner, saying it would not play; Skip starts it at once; without sound nothing is waited for', async () => {
  const first = await openCracked(), keys = await spread(first.page);
  await first.ctx.close();
  const run = async (o, act) => {
    const { ctx, page, log } = await openCracked({ saved: { year: 1999, state: 'NY', attended: keys }, reduced: o.reduced });
    await cookBy(page, o.loud !== false);
    const said = act ? await act(page) : null;
    await cooked(page);
    const ms = await page.evaluate(() => performance.now() - window.__at), at = await screen(page);
    assert(at.playing && !log.errors.length, JSON.stringify(at) + log.errors.slice(0, 2).join('; '));
    await ctx.close();
    return { ms, said };
  };
  const words = async (page) => { await page.waitForFunction(() => /Starting/.test(document.querySelector('.ck-steps').textContent)); return (await screen(page)).steps[2]; };
  const slow = await run({}, words);
  assert(/The first tape is slow Starting now\. The sound joins when it lands\.$/.test(slow.said) && slow.ms >= 4000, JSON.stringify(slow));
  const failed = await run({}, async (page) => { await page.evaluate(() => window.__step(-1)); return words(page); });
  assert(/The first tape would not play Starting without it\.$/.test(failed.said) && failed.ms < slow.ms, JSON.stringify({ failed, slow }));
  const both = await run({}, async (page) => { await words(page); return page.evaluate(() => { window.__step(-1); return document.querySelector('.ck-steps li:last-child').innerText.replace(/\s+/g, ' '); }); });
  assert(/The first tape would not play Starting without it\.$/.test(both.said), 'a slow tape that then fails: ' + JSON.stringify(both));
  const skipped = await run({}, (page) => page.locator('.ck-skip').tap());
  const quiet = await run({ loud: false }, null);
  assert(skipped.ms < slow.ms && quiet.ms < slow.ms, JSON.stringify({ skipped, quiet, slow }));
  return `slow ${Math.round(slow.ms)} ms, failed ${Math.round(failed.ms)}, skipped ${Math.round(skipped.ms)}, without sound ${Math.round(quiet.ms)}`;
});

await r.check('BS17', 'With motion off the cooking screen moves nothing: it says so, and the story comes up with a cut', async () => {
  const first = await openCracked(), keys = await spread(first.page);
  await first.ctx.close();
  const { ctx, page, log } = await openCracked({ saved: { year: 1999, state: 'NY', attended: keys }, reduced: true });
  await cookBy(page);
  await page.waitForFunction(() => document.querySelectorAll('.ck-cook .whole').length === 2);
  assert(/^Motion is off/.test(await page.locator('.ck-cook-calm').innerText()), 'nothing says motion is off');
  const at = await page.evaluate(() => { window.__step(3); return { up: !!document.querySelector('.ck-cook'), moving: document.getAnimations().filter((x) => x.effect.target && x.effect.target.closest('.ck-stand')).length }; });
  assert(!at.up && !at.moving, JSON.stringify(at));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS18', 'Leaving while it cooks leaves nothing behind: Your shows and another view open, and no timer brings the story back', async () => {
  const { ctx, page, log } = await openList();
  await mockTapes(page, { delay: 20000 });
  await page.locator('.ck-crack').tap();
  await page.waitForSelector('.ck-cook, .ck-card');
  await page.evaluate(() => window.HUB.hub.reopen('shows'));
  await page.waitForSelector('.ck-list');
  await sleep(4500);
  const at = await page.evaluate(() => ({ cook: document.querySelectorAll('.ck-cook').length, list: !!document.querySelector('.ck-list') }));
  assert(!at.cook && at.list && !log.errors.length, JSON.stringify(at) + log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

// The page's fonts asked for and never answered, until let go. The stylesheet is this check's own, so no host is asked.
function stalledFonts() {
  const held = [];
  let open = false;
  const answer = (q) => q.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }).catch(() => {});
  const css = ['Unbounded', 'IBM Plex Sans', 'IBM Plex Mono'].map((f, i) => `@font-face{font-family:'${f}';font-weight:200 900;font-display:swap;src:url(https://fonts.gstatic.com/${i}.woff2)}`).join('');
  return {
    asked: () => held.length,
    async routes(page) {
      await page.route(/^https:\/\/fonts\.googleapis\.com\//, (q) => q.fulfill({ status: 200, contentType: 'text/css', body: css }));
      await page.route(/^https:\/\/fonts\.gstatic\.com\//, (q) => (open ? answer(q) : held.push(q)));
    },
    async letGo() { open = true; await Promise.all(held.map(answer)); },
  };
}

await r.check('BS19', 'With the page\'s fonts stalled the story still starts by 4 seconds, from Play, from Play without sound and with the first tape already playing; the card on screen is drawn again once the fonts settle', async () => {
  const seed = await openCracked(), keys = await spread(seed.page);
  await seed.ctx.close();
  const out = [];
  for (const [how, press] of [['Play', '.ck-crack'], ['Play without sound', '.ck-quiet'], ['tape playing', null]]) {
    const fonts = stalledFonts();
    const { ctx, page, log } = await openCracked({ path: press ? '/#your-shows' : undefined, saved: { year: 1999, state: 'NY', attended: keys }, until: 'domcontentloaded', routes: fonts.routes });
    await mockTapes(page);
    if (press) {
      await page.evaluate(() => document.addEventListener('click', () => { window.__at = performance.now(); }, { capture: true, once: true }));
      await page.locator(press).tap();
    } else {
      await cookBy(page);
      await page.evaluate(() => window.__step(3));
    }
    const ms = await page.waitForFunction((id) => { const i = window.HUB.hub.instance(id); return i && i.clock && i.clock.state().playing && performance.now() - window.__at; }, VIEW, { timeout: 8000 }).then((x) => x.jsonValue());
    assert(ms < 4500, `${how}: the story started ${Math.round(ms)} ms after the press`);
    await cooked(page);
    assert(fonts.asked() && (await page.evaluate(() => document.fonts.status)) === 'loading', `${how}: the fonts were not stalled`);
    await page.evaluate((id) => { window.HUB.hub.instance(id).clock.pause(); window.__card = window.HUB.hub.instance(id).player.card().root; }, VIEW);
    await fonts.letGo();
    await page.waitForFunction((id) => { const c = window.HUB.hub.instance(id).player.card().root; return c !== window.__card && c.isConnected && c.dataset.card === window.__card.dataset.card; }, VIEW, { timeout: 5000 });
    const errors = log.errors.filter((e) => !/404/.test(e));
    assert(!errors.length, errors.slice(0, 2).join('; '));
    await ctx.close();
    out.push(`${how} ${Math.round(ms)} ms`);
  }
  return out.join(', ');
});

await r.check('BS20', 'A saved night that is also in the paste box, taken off and put back from the list or from the search, stays saved once the box is cleared; a night only the box named still leaves with it, and so does a saved night taken off before the box named it, even for one keystroke', async () => {
  for (const by of ['list', 'search']) {
    const { ctx, page, log, keys, st } = await openList();
    const extra = (await nights(page)).find((n) => !keys.includes(n.key)), key = keys[1], date = key.slice(0, 10);
    await page.locator('.ck-add-btn').tap();
    await page.fill('#ck-paste', `${date}\n${extra.date}`);
    assert((await saved(page)).attended.includes(extra.key), `${by}: the pasted night was not saved`);
    if (by === 'search') await page.fill('#ck-find', date);
    const hit = page.locator(`.ck-hit[data-key="${key}"]`);
    await (by === 'list' ? page.locator(`.ck-x[data-key="${key}"]`) : hit).tap();
    assert(!(await saved(page)).attended.includes(key) && (await page.locator('.ck-night.off').count()) === 1 && (await page.locator('.ck-count').innerText()) === '5 shows marked', `${by}: the night was not taken off`);
    await (by === 'list' ? page.locator(`.ck-undo[data-key="${key}"]`) : hit).tap();
    assert((await saved(page)).attended.includes(key) && !(await page.locator('.ck-night.off').count()), `${by}: the night was not put back`);
    await page.fill('#ck-paste', '');
    const left = (await saved(page)).attended;
    assert(JSON.stringify([...left].sort()) === JSON.stringify([...st.attended].sort()), `${by}: clearing the box left ${left.join(', ')}`);
    assert((await page.locator('.ck-count').innerText()) === '5 shows marked' && !log.errors.length, `${by}: ` + log.errors.slice(0, 2).join('; '));
    await ctx.close();
  }
  const seed = await openCracked();
  const [key, other] = await seed.page.evaluate(() => {
    const K = window.__hub.ctx().data.showKey, once = K.filter((k) => K.filter((x) => x.slice(0, 10) === k.slice(0, 10)).length === 1);
    return [once.includes('2019-12-30') ? '2019-12-30' : once.find((k) => k.startsWith('2019-')), once.find((k) => !k.startsWith('2019-') && !k.startsWith('1999-'))];
  });
  await seed.ctx.close();
  assert(key && other, 'the archive has no lone 2019 night to type');
  const [, m, d] = key.split('-').map(Number), named = `${m}/${d}/19`;
  for (const typed of [false, true]) {
    const { ctx, page, log } = await openCracked({ path: '/#your-shows', saved: { year: 2004, state: 'CO', attended: [key, other] } });
    const how = typed ? 'typed' : 'pasted', has = async () => (await saved(page)).attended.includes(key);
    await page.locator(`.ck-x[data-key="${key}"]`).tap();
    assert(!(await has()), `${how}: the night was not taken off`);
    await page.locator('.ck-add-btn').tap();
    if (typed) await page.locator('#ck-paste').pressSequentially(named); else await page.fill('#ck-paste', key);
    assert(await has(), `${how}: the box named the night and it was not marked`);
    if (typed) await page.locator('#ck-paste').pressSequentially('99'); else await page.fill('#ck-paste', '');
    assert((await page.locator('#ck-paste').inputValue()) === (typed ? `${m}/${d}/1999` : ''), `${how}: the box does not read as entered`);
    const left = (await saved(page)).attended;
    assert(!left.includes(key) && left.includes(other), `${how}: a night taken off came back: ${left.join(', ')}`);
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    await ctx.close();
  }
  return `${named}99 typed over ${key}`;
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
