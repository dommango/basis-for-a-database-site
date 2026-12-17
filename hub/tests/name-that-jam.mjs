// Acceptance checks for Name That Jam: NJ1 to NJ8. The tape hosts are answered in the page (cracked-story.mjs's
// mockTapes), and today's take and the wrong names are read off the page's own data and rules. Needs an archive
// with tapes: the invented fixture archive has none, so this suite runs with the real one.
// Usage: node tests/name-that-jam.mjs   (after a build)
// On its own: npm --prefix hub run test:name-that-jam
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { mockTapes, rangeOf, RELISTEN, ARCHIVE, PHONE, DESK } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const TAPE = [RELISTEN, ARCHIVE];
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:') && !u.startsWith('blob:'));
const tapeAsked = (log) => log.requests.filter((u) => TAPE.some((re) => re.test(u)));
const VIEW = 'name-that-jam';
const KEY = 'long-segue:jam';

async function open(ctx, o = {}) {
  const page = await ctx.newPage();
  if (o.at) await page.clock.setFixedTime(o.at);
  const log = { errors: [], requests: [], ranges: 0 };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => { log.requests.push(q.url()); if (ARCHIVE.test(q.url()) && rangeOf(q)) log.ranges++; });
  await page.goto(base + '/#' + VIEW, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  await mockTapes(page, o);
  await sleep(300);
  r.setPage(page);
  return { page, log };
}

// Today's take and its song, and other songs to name wrongly.
const today = (page) => page.evaluate(() => {
  const v = window.__hub.view('name-that-jam'), D = window.__hub.ctx().data;
  const wrong = D.songs.filter((s) => s.i !== v.p.take.song && s.timesPlayed >= 40 && /^[A-Za-z ]+$/.test(s.title)).slice(0, 5).map((s) => ({ i: s.i, title: s.title }));
  return { song: v.p.take.song, title: v.p.title, date: v.p.take.show.date, venue: v.p.take.show.venue.name, wrong };
});
const state = (page) => page.evaluate(() => ({
  lens: document.querySelectorAll('.nj-len').length,
  heard: [...document.querySelectorAll('.nj-len.heard')].map((x) => +x.dataset.secs),
  status: document.querySelector('.nj-status').textContent,
  asking: !document.querySelector('.nj-ask').hidden,
  verdict: document.querySelector('.nj-verdict')?.textContent || '',
  grid: [...document.querySelectorAll('.nj-grid i')].map((i) => i.className.replace('nj-', '')).join(' '),
  stats: document.querySelector('.nj-stats')?.textContent || '',
}));
async function listen(page, secs) {
  await page.click(`.nj-len[data-secs="${secs}"]`);
  await page.waitForFunction((s) => /^(Heard|Not that one|Pick)/.test(document.querySelector('.nj-status').textContent) || !!document.querySelector('.nj-verdict')
    || /would not come/.test(document.querySelector('.nj-status').textContent), secs, { timeout: 20000 });
}
async function name(page, song) {
  await page.fill('.nj-find', song.title);
  await page.click(`.nj-opt[data-i="${song.i}"]`);
  await sleep(50);
}

const desk = await b.newContext({ ...DESK, permissions: ['clipboard-read', 'clipboard-write'] });

await r.check('NJ1', 'Name That Jam opens on five lengths, shortest first, with nothing to name yet and nothing asked of the tape hosts', async () => {
  const { page, log } = await open(desk);
  const s = await state(page);
  const lens = await page.$$eval('.nj-len', (n) => n.map((x) => x.textContent));
  assert(s.lens === 5 && lens.join('|') === '1 s5 pts|2 s4 pts|4 s3 pts|8 s2 pts|16 s1 pt' && !s.asking && /^Pick a length/.test(s.status), JSON.stringify({ s, lens }));
  assert(!tapeAsked(log).length && !outside(log).length && !log.errors.length, [...log.errors, ...outside(log)].slice(0, 3).join('; '));
  await page.close();
});

await r.check('NJ2', 'Pressing 1 s asks relisten and archive.org for a slice of the take, plays a second of it, then asks for a name', async () => {
  const { page, log } = await open(desk);
  const t0 = Date.now();
  await listen(page, 1);
  const s = await state(page);
  assert(/^Heard 1 s\. Name it for 5 points/.test(s.status) && s.asking && s.heard.join() === '1', JSON.stringify(s));
  assert(tapeAsked(log).some((u) => RELISTEN.test(u)) && log.ranges >= 1, 'no relisten lookup or byte-range slice: ' + tapeAsked(log).slice(0, 4).join(' '));
  assert(!outside(log).filter((u) => !TAPE.some((re) => re.test(u))).length && !log.errors.length, [...log.errors, ...outside(log)].slice(0, 3).join('; '));
  const paused = await page.evaluate(() => [...document.querySelectorAll('audio')].every((a) => a.paused));
  const kept = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  assert(Object.values(kept.days)[0].h === 1, JSON.stringify(kept));
  await page.close();
  return `${Date.now() - t0} ms to a name${paused ? '' : ', an element still playing'}`;
});

await r.check('NJ3', 'A wrong name needs a longer listen; naming it at 2 s scores 4 points and the squares to share name no song or night', async () => {
  const { page, log } = await open(desk);
  const t = await today(page);
  await name(page, t.wrong[0]);
  let s = await state(page);
  assert(!s.asking && /^Not that one/.test(s.status), JSON.stringify(s));
  await listen(page, 2);
  await name(page, { i: t.song, title: t.title });
  s = await state(page);
  assert(s.verdict === `Named in 2 s for 4 points: ${t.title}.` && s.grid === 'wrong named unheard unheard unheard' && /4 pts · streak 1/.test(s.stats), JSON.stringify(s));
  await page.click('.nj-share');
  await sleep(200);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert(/^Name That Jam #\d+ · 2 s · 4 pts\n🟥🟩⬛⬛⬛\nhttp:\/\/[^\n]+#name-that-jam$/u.test(text), JSON.stringify(text));
  assert(!text.includes(t.title) && !text.includes(t.date) && !text.includes(t.venue), 'the share text gives it away: ' + text);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await page.close();
  return text.split('\n')[0];
});

await r.check('NJ4', 'Back later the same day, the named jam is still there and takes no more names', async () => {
  const { page } = await open(desk);
  const s = await state(page);
  assert(/^Named in 2 s/.test(s.verdict) && !s.asking, JSON.stringify(s));
  await page.close();
});

await r.check('NJ5', 'When relisten has no tape the page says so, keeps the day open and asks no other host', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { relisten: false });
  await listen(page, 4);
  const s = await state(page);
  assert(/would not come/.test(s.status) && !s.asking && !s.heard.length, JSON.stringify(s));
  assert(!outside(log).filter((u) => !RELISTEN.test(u)).length, outside(log).slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('NJ6', 'On a phone, a wrong name at every length loses the day and names the song, with no sideways scroll', async () => {
  const ctx = await b.newContext(PHONE);
  const { page, log } = await open(ctx);
  const t = await today(page);
  for (const [n, secs] of [1, 2, 4, 8, 16].entries()) { await listen(page, secs); await name(page, t.wrong[n]); }
  const s = await state(page);
  assert(s.verdict === `Not this time. It was ${t.title}.` && s.grid === 'wrong wrong wrong wrong wrong' && /streak 0/.test(s.stats), JSON.stringify(s));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(wide <= 1 && !log.errors.length, `${wide} px too wide; ${log.errors.slice(0, 2).join('; ')}`);
  await ctx.close();
  return s.verdict;
});

await r.check('NJ7', 'Enter names a song only when it is the one match; with several it spends nothing, keeps the list open and marks the first Tap to name it', async () => {
  const ctx = await b.newContext(PHONE);
  const { page, log } = await open(ctx);
  const t = await today(page);
  // A title no other holds, so typing it whole leaves one match.
  const sole = await page.evaluate((song) => {
    const { songs } = window.__hub.view('name-that-jam');
    const x = songs.find((y) => y.s.i !== song && /^[a-z]{6,}$/.test(y.hay) && window.HUB.jamNames.find(songs, y.s.title).length === 1);
    return { i: x.s.i, title: x.s.title };
  }, t.song);
  await listen(page, 1);
  const box = () => page.evaluate(() => ({ named: window.__hub.view('name-that-jam').record, text: document.querySelector('.nj-find').value,
    opts: [...document.querySelectorAll('.nj-opt')].map((o) => !!o.querySelector('.nj-tap')), tap: document.querySelector('.nj-tap')?.textContent, hint: document.querySelector('.nj-hint').textContent }));
  const guesses = (s) => Object.values(s.named.days)[0].g.length;
  await page.fill('.nj-find', 'sp');
  await page.press('.nj-find', 'Enter');
  const several = await box();
  assert(guesses(several) === 0 && several.text === 'sp' && several.opts.length > 1, 'Enter on several matches: ' + JSON.stringify(several));
  assert(several.tap === 'Tap to name it' && several.opts[0] && !several.opts.slice(1).some(Boolean), 'the first option is not the one marked: ' + JSON.stringify(several));
  assert(several.hint === 'One name per length. Tap a song to lock it in.', several.hint);
  await page.fill('.nj-find', 'zzzz');
  await page.press('.nj-find', 'Enter');
  assert(guesses(await box()) === 0, 'Enter on no match spent the name');
  await page.fill('.nj-find', sole.title);
  const one = await box();
  assert(one.opts.length === 1 && !one.opts[0], 'one match: ' + JSON.stringify(one.opts));
  await page.press('.nj-find', 'Enter');
  const after = await box();
  assert(guesses(after) === 1 && Object.values(after.named.days)[0].g[0][1] === sole.title, 'Enter on the one match did not name it: ' + JSON.stringify(after.named));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${several.opts.length} listed for "sp", then ${sole.title} by Enter`;
});

await r.check('NJ8', 'On a day of the easier rules, a wrong name shows the night’s year and a second the song’s first letter, never the venue', async () => {
  const ctx = await b.newContext(DESK);
  const at = await (async () => { const p = await ctx.newPage(); await p.goto(base + '/#' + VIEW); await p.waitForFunction(() => window.HUB && window.HUB.jamGame);
    const from = await p.evaluate(() => window.HUB.jamGame.EASIER_FROM); await p.close(); return Date.UTC(2026, 11, 11 + from + 1, 17); })();
  const { page, log } = await open(ctx, { at });
  const t = await today(page);
  const clues = () => page.$$eval('.nj-clue', (n) => n.map((x) => x.textContent));
  const none = await clues();
  await listen(page, 1);
  await name(page, t.wrong[0]);
  const one = await clues();
  await listen(page, 2);
  await name(page, t.wrong[1]);
  const two = await clues();
  const letter = (t.title.match(/[A-Za-z0-9]/) || [''])[0].toUpperCase();
  assert(!none.length && one.join('|') === `From a night in ${t.date.slice(0, 4)}.`, JSON.stringify({ none, one }));
  assert(two.join('|') === `From a night in ${t.date.slice(0, 4)}.|The song starts with ${letter}.`, JSON.stringify(two));
  assert(!two.join(' ').includes(t.venue) && !two.join(' ').includes(t.title), 'a hint gives the song or the venue away: ' + two.join(' '));
  await listen(page, 4);
  await name(page, { i: t.song, title: t.title });
  assert(!(await clues()).length, 'hints still shown once the day is over');
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return two.join(' ');
});

await desk.close();
await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
