// Shared by tests/biscuits-cracked.mjs and tests/screens.mjs: open Bisco Cracked for one of the five
// invented sample fans (tests/sample-fans.json), move through the story, measure the card on screen, and
// hold a segue still at a chosen frame. Nothing here reaches the network: mockTapes answers for the tape hosts.
import { readFileSync } from 'node:fs';
import { silentAudio } from './harness.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const FANS = JSON.parse(readFileSync(join(here, 'sample-fans.json'), 'utf8')).fans;
// Each fan's colour, the drummer era most of their nights fall in: Allen amber, Sammy teal, Marlon pink.
export const COLOURS = Object.freeze({ a: '#f8ac3d', b: '#47d6cf', c: '#f8ac3d', d: '#e9a1e3', e: '#f8ac3d' });
export const PHONE = Object.freeze({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
export const DESK = Object.freeze({ viewport: { width: 1280, height: 900 } });
// A phone with its browser's bars showing: a card shorter than the 390 by 844 one.
export const SHORT_PHONE = Object.freeze({ ...PHONE, viewport: { width: 390, height: 664 } });
export const FRAMES = Object.freeze([0, 125, 250, 375, 500]);
export const VIEW = 'biscuits-cracked';

// A fresh page with the fan's nights marked in this browser, on the story's own address; opts.init is a
// script to run in the page before its own; opts.play leaves the story playing.
export async function openStory(b, base, fan, opts = {}) {
  const size = opts.short ? SHORT_PHONE : opts.phone ? PHONE : DESK;
  const ctx = await b.newContext({ ...size, deviceScaleFactor: 1, reducedMotion: opts.reducedMotion || 'no-preference' });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push(q.url()));
  const nights = fan ? fan.nights : [];
  await page.addInitScript((attended) => {
    if (!sessionStorage.getItem('ck-seeded')) {
      localStorage.setItem('long-segue:yours', JSON.stringify({ year: 1999, state: 'NY', attended }));
      sessionStorage.setItem('ck-seeded', '1');
    }
  }, nights);
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(base + '/#' + VIEW, { waitUntil: 'load' });
  await page.waitForFunction((id) => window.__hub && window.__hub.ready && window.__hub.active() === id, VIEW, { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  // The story plays itself; a check that measures cards stops it on its first card, whole, so every card it
  // shows arrives at rest. A check of play mode passes opts.play and lets it run.
  if (!opts.play) await page.evaluate((id) => { const c = (window.HUB.hub.instance(id) || {}).clock; if (c) { c.pause(); c.seek(null); } }, VIEW);
  return { ctx, page, log };
}

// The cooking screen over the story has gone, so the story is playing under nothing.
export const cooked = (page) => page.waitForFunction(() => document.querySelector('.ck-card') && !document.querySelector('.ck-cook'), null, { timeout: 15000 });

export const story = (page) => page.evaluate((id) => {
  const inst = window.HUB.hub.instance(id), v = window.__hub.view(id);
  return inst && inst.player ? { at: inst.player.at(), ids: v.ids, busy: inst.player.busy() } : null;
}, VIEW);

// Start a hand-off to card j and leave it running; settle() waits for it to land.
export const start = (page, j) => page.evaluate(([id, to]) => { window.__ckRun = window.HUB.hub.instance(id).player.go(to); }, [VIEW, j]);
export const settle = (page) => page.evaluate(() => window.__ckRun);
export async function go(page, j) { await start(page, j); await settle(page); }
// Put card i on the stage with no hand-off, for a still look at every card.
export const showCard = (page, i) => page.evaluate(([id, to]) => window.HUB.hub.instance(id).player.show(to), [VIEW, i]);

// Everything wrong with the card on the stage: rows that overlap or overflow, text outside the card or
// its margins, a word wider than the card, a drawing under 120u. Also its name, colour, strip and counter.
export const measure = (page) => page.evaluate(() => {
  const stage = document.querySelector('.ck-stage'), cards = stage.querySelectorAll('.ck-card'), card = cards[cards.length - 1];
  const bad = [], u = parseFloat(card.style.getPropertyValue('--u')), cr = card.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const id = card.dataset.card, say = (s) => bad.push(`${id}: ${s}`);
  if (cards.length !== 1) say(`${cards.length} cards on the stage`);
  if (Math.abs(cr.width - 390 * u) > 1 || Math.abs(cr.width - sr.width) > 1 || Math.abs(cr.height - sr.height) > 1) say('the card does not fill the stage');
  if (card.scrollHeight > card.clientHeight + 1) say(`the rows run ${card.scrollHeight - card.clientHeight}px past the card`);
  const left = cr.left + 24 * u, right = cr.right - 24 * u;
  for (const el of card.querySelectorAll('*')) {
    if (!el.getClientRects().length || el.closest('canvas')) continue;
    const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!text) continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    // The big number is pulled 4u left so its glyph edge meets the margin.
    const pull = el.matches('.ck-n, .ck-n *') ? 4.5 * u : 0.5;
    if (r.left < left - pull || r.right > right + 0.5 || r.top < cr.top - 0.5 || r.bottom > cr.bottom + 0.5) say(`"${el.textContent.slice(0, 30)}" sits outside the card's margins`);
  }
  for (const el of card.querySelectorAll('.ck-name h2, .ck-word, .ck-row-h em')) if (el.scrollWidth > el.clientWidth + 0.5) say(`"${el.textContent}" is wider than the card`);
  const rows = ['.ck-chrome', '.ck-name', '.ck-figure', '.ck-art', '.ck-lines', '.ck-foot'].map((s) => card.querySelector(':scope > ' + s)).filter(Boolean);
  for (let i = 1; i < rows.length; i++) if (rows[i].getBoundingClientRect().top < rows[i - 1].getBoundingClientRect().bottom - 0.5) say(`${rows[i].className} overlaps ${rows[i - 1].className}`);
  const lines = [...card.querySelector('.ck-lines').children];
  for (let i = 1; i < lines.length; i++) if (lines[i].getBoundingClientRect().top < lines[i - 1].getBoundingClientRect().bottom - 0.5) say('two fact lines overlap');
  const art = card.querySelector('.ck-art'), ar = art.getBoundingClientRect();
  if (ar.height < 120 * u - 0.5) say(`the drawing is ${(ar.height / u).toFixed(1)}u tall`);
  for (const el of art.querySelectorAll('canvas, .ck-axis, .ck-lab, .ck-row')) {
    const r = el.getBoundingClientRect();
    if (r.left < ar.left - 0.5 || r.right > ar.right + 0.5 || r.top < ar.top - 0.5 || r.bottom > ar.bottom + 0.5) say(`a part of the drawing (${el.dataset.carry || el.className}) leaves its box`);
  }
  const strip = [...card.querySelectorAll('.ck-strip i')].map((i) => i.className);
  return { id, bad, u, name: card.querySelector('.ck-name h2').textContent, song: card.querySelector('.ck-name p').textContent, colour: getComputedStyle(card.querySelector('.ck-name h2')).color,
    you: card.style.getPropertyValue('--you'), strip, done: strip.includes('done') ? getComputedStyle(card.querySelector('.ck-strip i.done')).backgroundColor : null,
    counter: card.querySelector('.ck-where > span').textContent, art: ar.height / u };
});

// Hold the running segue at t ms: every animation on the page paused at that time.
export const holdAt = (page, t) => page.evaluate((ms) => new Promise((done) => {
  for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms; }
  requestAnimationFrame(() => requestAnimationFrame(done));
}), t);
export const release = (page) => page.evaluate(() => { for (const a of document.getAnimations()) a.play(); });
// Wait for a segue's view transition to be under way, and say what it carries.
export async function segueStarted(page) {
  await page.waitForFunction(() => document.getAnimations().some((a) => (a.effect.pseudoElement || '').startsWith('::view-transition')), null, { timeout: 3000 });
  return page.evaluate(() => {
    const names = [...new Set(document.getAnimations().map((a) => a.effect.pseudoElement).filter(Boolean)
      .map((p) => /\((.*)\)/.exec(p)[1]))].sort();
    const carry = [...document.querySelectorAll('.ck-card *')].find((n) => n.style && n.style.viewTransitionName === 'ck-carry');
    return { names, carry: carry ? carry.dataset.carry || carry.className : null };
  });
}

export const hex = (h) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;

// The tape hosts, answered in the page: api.relisten.net with a recording built from the lengths this archive
// baked for the night asked about (a filler track, then one tape track per setlist row with a length), and
// archive.org as it answers: a HEAD gives a tape track's size (an 8 kHz, one byte a sample wav of the track's
// length), a byte range is answered 206 with that many bytes' worth of silent wav, and a whole file with a silent
// clip. o.relisten: false answers every night with a 404; o.ranges: false answers a range with the whole file,
// as a host that ignores ranges does; o.delay (ms) holds every archive.org answer back that long, as a slow link would;
// o.amp makes a slice a square wave that loud (0 to 1).
// It can be called before the page loads, for a view that asks for its tape as it opens: the archive is read off the
// page at the first question then.
export const RELISTEN = /^https:\/\/api\.relisten\.net\//;
export const ARCHIVE = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;
const CORS = { 'access-control-allow-origin': '*' };
const WAV_RATE = 8000;
// The [from, to] of a request's Range header, or null.
export const rangeOf = (request) => {
  const m = /^bytes=(\d+)-(\d+)$/.exec(request.headers().range || '');
  return m ? [+m[1], +m[2]] : null;
};
export async function mockTapes(page, o = {}) {
  // Each date's recordings, as relisten answers them: two where the band played twice that day.
  const read = () => page.evaluate(() => window.__hub.ctx().data.shows.filter((s) => s.source)
    .reduce((all, s) => ({ ...all, [s.date]: [...(all[s.date] || []), { source: s.source, tape: s.tracks.map((t) => t.tapeSecs || 0) }] }), {}));
  const ready = () => page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  let nights = page.url() === 'about:blank' ? null : await read();
  const lengths = new Map();
  await page.route(RELISTEN, async (route) => {
    // A page that has moved on or closed since it asked has no use for the answer.
    try { if (!nights) { await ready(); nights = await read(); } } catch (e) { return route.abort().catch(() => {}); }
    const date = route.request().url().split('/').pop(), n = o.relisten === false ? null : nights[date];
    if (!n) return route.fulfill({ status: 404, headers: CORS, body: '' });
    const sources = n.map(({ source, tape }, i) => {
      const at = `https://archive.org/download/${date}${i ? `-${i + 1}` : ''}`;
      const tracks = [{ title: 'Crowd', duration: 41, mp3_url: `${at}/filler.mp3` },
        ...tape.flatMap((secs, k) => (secs ? [{ title: `Track ${k}`, duration: secs, mp3_url: `${at}/t${k}.mp3` }] : []))];
      for (const t of tracks) lengths.set(t.mp3_url, t.duration);
      return { id: source, sets: [{ index: 1, tracks: tracks.map((x, k) => ({ ...x, track_position: k + 1 })) }] };
    });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ sources }) });
  });
  const clip = silentAudio(120);
  // A slice the page has stopped waiting for (the sound turned off, the tape let go) is aborted: its answer goes nowhere.
  const answer = (q) => {
    const size = 44 + WAV_RATE * (lengths.get(q.url().split('#')[0]) || 120), range = rangeOf(q);
    if (q.method() === 'HEAD') return { status: 200, contentType: 'audio/wav', headers: { ...CORS, 'content-length': String(size) }, body: '' };
    if (!range || o.ranges === false) return { status: 200, contentType: 'audio/wav', headers: CORS, body: clip };
    const to = Math.min(range[1], size - 1);
    return { status: 206, contentType: 'audio/wav', headers: { ...CORS, 'content-range': `bytes ${range[0]}-${to}/${size}` },
      body: silentAudio(Math.max(1, to + 1 - range[0] - 44) / WAV_RATE, o.amp) };
  };
  await page.route(ARCHIVE, async (route) => {
    if (o.delay) await new Promise((done) => setTimeout(done, o.delay));
    return route.fulfill(answer(route.request())).catch(() => {});
  });
}
