// Acceptance checks for Name That Jam: NJ1 to NJ34. The tape hosts are answered in the page (cracked-story.mjs's
// mockTapes), and today's take and the wrong names are read off the page's own data and rules. Needs an archive
// with tapes: the invented fixture archive has none, so this suite runs with the real one.
// Usage: node tests/name-that-jam.mjs   (after a build)
// On its own: npm --prefix hub run test:name-that-jam
import { serve, browser, reporter, assert, sleep, showAllTries } from './harness.mjs';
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
// Noon on Name That Jam #11, under the easier rules and before the night is scored: the day a check plays unless it
// names its own, so what these checks expect never depends on the date they run.
const SONG_ONLY_NOON = Date.UTC(2026, 11, 22, 17);

// Counts, in the page, every audio element told to play and every audio context made, and keeps the gains clips rise to.
const countPlays = () => {
  window.__sound = { plays: 0, contexts: 0, gains: [] };
  window.__els = [];
  const { play } = HTMLMediaElement.prototype, ramp = AudioParam.prototype.linearRampToValueAtTime, AC = window.AudioContext;
  HTMLMediaElement.prototype.play = function () { window.__sound.plays++; if (!window.__els.includes(this)) window.__els.push(this); return play.call(this); };
  AudioParam.prototype.linearRampToValueAtTime = function (v, t) { if (v) window.__sound.gains.push(v); return ramp.call(this, v, t); };
  window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__sound.contexts++; } };
};
const sounds = (page) => page.evaluate(() => window.__sound);

async function open(ctx, o = {}) {
  const page = await ctx.newPage();
  await page.clock.setFixedTime(o.at || SONG_ONLY_NOON);
  await page.addInitScript(countPlays);
  const log = { errors: [], requests: [], ranges: 0 };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => { log.requests.push(q.url()); if (ARCHIVE.test(q.url()) && rangeOf(q)) log.ranges++; });
  await mockTapes(page, o);
  await page.goto(base + '/' + (o.home ? '' : '#' + VIEW), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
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
// The day's own night, two nights the song was played that are not it, one it was not played on, how many nights it
// was played, and how many the archive has.
const nightsOf = (page) => page.evaluate(() => {
  const v = window.__hub.view('name-that-jam'), D = window.__hub.ctx().data;
  const mine = D.showKey[v.p.take.show.i];
  const has = (s) => s.tracks.some((t) => t.song === v.p.take.song), all = D.shows.filter((s) => s.countable);
  const others = all.filter(has).map((s) => D.showKey[s.i]).filter((k) => k !== mine);
  return { mine, others: others.slice(0, 2), never: D.showKey[all.find((s) => !has(s)).i], of: others.length + 1, all: all.length };
});
// `asking` while the list is on screen; `mine` is the result line, which stands in the list's place until the end
// of the day takes it; `inEnd` once it has.
const nightState = (page) => page.evaluate(() => ({
  asking: !!document.querySelector('.nj-nlist').getClientRects().length,
  inEnd: !!document.querySelector('.nj-end .nj-nmine'),
  rows: document.querySelectorAll('.nj-night').length,
  says: document.querySelector('.nj-nsay').textContent,
  find: document.querySelector('.nj-nfind').value,
  mine: document.querySelector('.nj-nmine')?.textContent ?? '',
  badge: document.querySelector('.nj-badge')?.textContent || '',
  year: !document.querySelector('.nj-year').hidden,
  clues: [...document.querySelectorAll('.nj-clue')].map((x) => x.textContent).join('|'),
}));
const state = (page) => page.evaluate(() => ({
  lens: document.querySelectorAll('.nj-len').length,
  heard: [...document.querySelectorAll('.nj-len.heard')].map((x) => +x.dataset.secs),
  status: document.querySelector('.nj-status').textContent,
  asking: !document.querySelector('.nj-ask').hidden,
  verdict: document.querySelector('.nj-verdict')?.textContent || '',
  end: document.querySelector('.nj-end').textContent,
  grid: [...document.querySelectorAll('.nj-grid i')].map((i) => i.className.replace('nj-', '')).join(' '),
  stats: document.querySelector('.nj-stats')?.textContent || '',
}));
async function listen(page, secs) {
  await page.click(`.nj-len[data-secs="${secs}"]`);
  await page.waitForFunction((s) => /^(Heard|Not that one|One second)/.test(document.querySelector('.nj-status').textContent) || !!document.querySelector('.nj-verdict')
    || /would not load/.test(document.querySelector('.nj-status').textContent), secs, { timeout: 20000 });
}
async function name(page, song) {
  await page.fill('.nj-find', song.title);
  await page.click(`.nj-opt[data-i="${song.i}"]`);
  await sleep(50);
}

const desk = await b.newContext({ ...DESK, permissions: ['clipboard-read', 'clipboard-write'] });

await r.check('NJ1', 'Name That Jam opens on five lengths, shortest first, with nothing to name yet; the clip is fetched as it opens, and nothing plays', async () => {
  const { page, log } = await open(desk);
  const s = await state(page);
  const lens = await page.$$eval('.nj-len', (n) => n.map((x) => x.textContent));
  assert(s.lens === 5 && lens.join('|') === '1 s5 pts|2 s4 pts|4 s3 pts|8 s2 pts|16 s1 pt' && !s.asking && /^One second of tape\. Name the song\.$/.test(s.status), JSON.stringify({ s, lens }));
  await page.waitForFunction(() => window.__hub.view('name-that-jam').sound.load().then((c) => !!c), null, { timeout: 10000 });
  assert(log.ranges === 1 && tapeAsked(log).some((u) => RELISTEN.test(u)), 'the clip was not fetched once as the page opened: ' + tapeAsked(log).join(' '));
  const quiet = await sounds(page);
  assert(quiet.plays === 0 && quiet.contexts === 0, 'something sounded, or was made ready to, before a press: ' + JSON.stringify(quiet));
  assert(!outside(log).filter((u) => !TAPE.some((re) => re.test(u))).length && !log.errors.length, [...log.errors, ...outside(log)].slice(0, 3).join('; '));
  await page.close();
});

await r.check('NJ2', 'Pressing 1 s plays a second of the clip already fetched, asking the tape hosts for nothing more, then asks for a name', async () => {
  const { page, log } = await open(desk);
  await page.evaluate(() => window.__hub.view('name-that-jam').sound.load());
  const asked = tapeAsked(log).length, t0 = Date.now();
  await listen(page, 1);
  assert(tapeAsked(log).length === asked, 'the press asked the tape hosts again: ' + tapeAsked(log).slice(asked).join(' '));
  const s = await state(page);
  assert(/^Heard 1 s\.$/.test(s.status) && s.asking && s.heard.join() === '1', JSON.stringify(s));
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
  assert(/^Call the Jam #\d+ · 2 s · 4 pts\n🟥🟩⬛⬛⬛\nhttp:\/\/[^\n]+#name-that-jam$/u.test(text), JSON.stringify(text));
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
  assert(/would not load.*archive\.org/.test(s.status) && !/relisten/.test(s.status) && !s.asking && !s.heard.length, JSON.stringify(s));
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
  const at = await (async () => { const p = await ctx.newPage(); await mockTapes(p); await p.goto(base + '/#' + VIEW); await p.waitForFunction(() => window.HUB && window.HUB.jamGame);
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
  const { verdict, end } = await state(page);
  assert(verdict && !/null/.test(end), 'the end of a day with no night to score reads: ' + end);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return two.join(' ');
});

// Noon on the first day the night is scored, read off the page's own rules.
const nightNoon = await (async () => {
  const p = await desk.newPage();
  await mockTapes(p);
  await p.goto(base + '/#' + VIEW);
  await p.waitForFunction(() => window.HUB && window.HUB.jamGame);
  const from = await p.evaluate(() => window.HUB.jamGame.NIGHTS_FROM);
  await p.close();
  return Date.UTC(2026, 11, 11 + from, 17);
})();

await r.check('NJ9', 'On a day that scores the night, every night in the archive is listed until the song is named, then its own; typing narrows them, and both together score ten of ten', async () => {
  const ctx = await b.newContext({ ...DESK, permissions: ['clipboard-read', 'clipboard-write'] });
  const { page, log } = await open(ctx, { at: nightNoon });
  const t = await today(page), n = await nightsOf(page);
  const before = await nightState(page);
  assert(before.asking && before.rows === n.all && n.all > n.of, JSON.stringify({ rows: before.rows, n }));
  assert(/^[\d,]+ nights in the archive\. One of them is the tape\.$/.test(before.says), before.says);
  // The box reads a night as loosely as the song box reads a title, and the pick is always a tap on a row.
  await page.fill('.nj-nfind', t.date.slice(0, 7));
  const few = await nightState(page);
  assert(few.rows > 0 && few.rows < before.rows && / of /.test(few.says), JSON.stringify(few));
  // Naming the song does not end the day while the night is still open.
  await listen(page, 1);
  await name(page, { i: t.song, title: t.title });
  const mid = await state(page);
  assert(!mid.verdict && /^That’s the song\. .*which night/.test(mid.status), JSON.stringify(mid));
  await page.fill('.nj-nfind', '');
  const own = await nightState(page);
  assert(own.rows === n.of && /this song was played/.test(own.says), JSON.stringify({ rows: own.rows, says: own.says, of: n.of }));
  await page.click(`.nj-night[data-key="${n.mine}"]`);
  await sleep(50);
  const after = await nightState(page), s = await state(page);
  assert(/^Named in 1 s for 5 points/.test(s.verdict), JSON.stringify(s));
  assert(after.badge === '10 of 10Bisco Elite', JSON.stringify(after.badge));
  assert(!/null/.test(s.end), 'the end of a day with the night found reads: ' + s.end);
  assert(/^You had the night: /.test(after.mine) && !after.asking && after.inEnd, JSON.stringify(after));
  const order = await page.evaluate(() => [...document.querySelector('.nj-end').children].map((x) => x.className));
  assert(order.indexOf('nj-verdict') < order.indexOf('nj-nmine') && order.indexOf('nj-nmine') < order.indexOf('nj-badge'),
    'the day reads song, night, badge: ' + order.join(','));
  assert(!order.some((c) => c.startsWith('nj-take')), 'the night a right pick already named is written out twice: ' + order.join(','));
  await page.click('.nj-share');
  await sleep(200);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert(/^Call the Jam #\d+ · 1 s · 10\/10\n🟩⬛⬛⬛⬛\n🟩\nhttp:\/\/[^\n]+#name-that-jam$/u.test(text), JSON.stringify(text));
  for (const said of [t.title, t.date, t.venue, t.date.slice(0, 4)]) assert(!text.includes(said), 'the share text gives it away: ' + text);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return `${n.all} nights listed, then the song’s ${n.of}`;
});

await r.check('NJ10', 'The year is there for the asking, costs nothing, and puts itself in the night finder’s box', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { at: nightNoon });
  const t = await today(page), year = t.date.slice(0, 4);
  const before = await nightState(page);
  assert(before.year && !before.clues && !before.find, JSON.stringify(before));
  await page.click('.nj-year');
  await sleep(50);
  const after = await nightState(page);
  assert(after.clues === `From a night in ${year}.` && !after.year, JSON.stringify(after));
  assert(after.find === year && after.rows < before.rows, JSON.stringify({ find: after.find, rows: after.rows, was: before.rows }));
  assert(!after.clues.includes(t.venue) && !after.clues.includes(t.title), 'the year gave the night or the song away');
  // It costs nothing: the song is still worth five at one second.
  await listen(page, 1);
  await name(page, { i: t.song, title: t.title });
  await page.click('.nj-nskip');
  await page.click('.nj-ngive');
  await sleep(50);
  const s = await state(page), end = await nightState(page);
  assert(/for 5 points/.test(s.verdict) && end.badge === '5 of 10Wannabe Wook', JSON.stringify({ verdict: s.verdict, badge: end.badge }));
  assert(end.mine === 'You gave no night.', end.mine);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return `${year}, then ${end.badge}`;
});

await r.check('NJ11', 'The night stands on its own: a wrong name at every length still scores three for the night', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { at: nightNoon });
  const t = await today(page), n = await nightsOf(page);
  await page.click(`.nj-night[data-key="${n.mine}"]`);
  await sleep(50);
  await listen(page, 1);
  assert((await state(page)).asking && !(await nightState(page)).asking, 'the night list is still on screen after the pick, with the song being named');
  await name(page, t.wrong[0]);
  for (const [i, secs] of [2, 4, 8, 16].entries()) { await listen(page, secs); await name(page, t.wrong[i + 1]); }
  const s = await state(page), end = await nightState(page);
  assert(s.verdict === `Not this time. It was ${t.title}.`, JSON.stringify(s));
  assert(end.badge === '3 of 10Custy', JSON.stringify(end.badge));
  assert(/nights 1/.test(s.stats) && /streak 0/.test(s.stats), s.stats);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return end.badge;
});

await r.check('NJ12', 'On a phone the night finder is tappable and the page does not scroll sideways, however many nights are listed', async () => {
  const ctx = await b.newContext(PHONE);
  const { page, log } = await open(ctx, { at: nightNoon });
  const n = await nightsOf(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const box = await page.evaluate(() => {
    const list = document.querySelector('.nj-nlist'), row = document.querySelector('.nj-night');
    return { tall: list.getBoundingClientRect().height, scrolls: list.scrollHeight > list.clientHeight + 1,
      row: row.getBoundingClientRect().height, wide: row.getBoundingClientRect().width <= innerWidth };
  });
  assert(wide <= 1, `${wide} px too wide with ${n.all} nights listed`);
  assert(box.tall <= 520 && box.scrolls, `the night list is ${Math.round(box.tall)} px tall and ${box.scrolls ? 'scrolls' : 'does not scroll'}`);
  assert(box.row >= 44 && box.wide, `a night row is ${Math.round(box.row)} px tall`);
  // A row deep in the list can still be reached and tapped.
  await page.click(`.nj-night[data-key="${n.others[1]}"]`);
  await sleep(50);
  const end = await nightState(page);
  assert(/^You picked /.test(end.mine) && !end.asking && !end.inEnd, JSON.stringify(end));
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return `${n.all} nights, ${Math.round(box.tall)} px of list, rows ${Math.round(box.row)} px`;
});

await r.check('NJ13', 'A night picked first is only repeated back, right or wrong, and is still spent after a reload; a lost song is not called right, and leaves its own nights and the year', async () => {
  const lines = [];
  for (const pick of ['mine', 'never']) {
    const ctx = await b.newContext(DESK);
    const { page } = await open(ctx, { at: nightNoon });
    const n = await nightsOf(page);
    await page.click(`.nj-night[data-key="${n[pick]}"]`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('.nj-nlist'), null, { timeout: 20000 });
    const s = await nightState(page);
    assert(!s.asking && /^You picked /.test(s.mine) && !(await page.$('.nj-nmine s')), `${pick}: ${JSON.stringify(s)}`);
    lines.push(s.mine.replace(/^You picked .*/, 'You picked'));
    await ctx.close();
  }
  assert(lines[0] === lines[1], 'a right pick reads differently from a wrong one: ' + lines.join(' / '));
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { at: nightNoon });
  const t = await today(page), n = await nightsOf(page);
  await listen(page, 16);
  await name(page, t.wrong[0]);
  const s = await state(page), night = await nightState(page);
  assert(!/That’s the song/.test(s.status) && /which night/.test(s.status) && !s.verdict, JSON.stringify(s));
  assert(night.asking && night.rows === n.of && night.clues === `From a night in ${t.date.slice(0, 4)}.`, JSON.stringify(night));
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('NJ14', 'A clip that ends while a night is being typed leaves the typing where it is; otherwise the song box is ready', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { at: nightNoon });
  const at = () => page.evaluate(() => document.activeElement.className);
  await page.click('.nj-len[data-secs="1"]');
  await page.focus('.nj-nfind');
  await page.waitForFunction(() => /^Heard/.test(document.querySelector('.nj-status').textContent), null, { timeout: 20000 });
  await page.keyboard.type('200');
  assert(await at() === 'nj-nfind' && (await nightState(page)).find === '200', `the typing went to ${await at()}`);
  await listen(page, 2);
  assert(await at() === 'nj-find', `after a clip the focus is on ${await at()}`);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('NJ15', 'Two shows on one date at one venue read apart in the list and in every line about the pick, and only the taped one scores the night', async () => {
  // The archive with the show after the day's own moved to its date and venue, and left without a tape so that it
  // is never the one drawn.
  const first = await open(desk, { at: nightNoon });
  const i = await first.page.evaluate(() => window.__hub.view('name-that-jam').p.take.show.i);
  await first.page.close();
  const raw = await (await fetch(base + '/data.json')).json();
  const [date, venue] = raw.shows[i], timed = (raw.audio.find((x) => x[0] === i + 1) || [0, '', []])[2].filter(Boolean).length;
  const body = JSON.stringify({ ...raw, audio: raw.audio.filter((x) => x[0] !== i + 1), check: { ...raw.check, timed: raw.check.timed - timed },
    shows: raw.shows.map((s, k) => (k === i + 1 ? [date, venue, s[2], s[3], s[4], 0, s[6]] : s)) });
  const said = [];
  for (const [key, badge] of [[date, '10 of 10Bisco Elite'], [`${date}-2`, '5 of 10Wannabe Wook']]) {
    const ctx = await b.newContext(DESK);
    await ctx.route('**/data.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page);
    assert(n.mine === date, `the day's night is ${n.mine}, not ${date}`);
    await page.fill('.nj-nfind', date);
    const rows = await page.$$eval('.nj-night', (x) => x.map((y) => y.innerText));
    assert(rows.length === 2 && rows[0] !== rows[1] && !/show/.test(rows[0].split('\n')[0]) && rows[1].startsWith(`${date} · show 2`), JSON.stringify(rows));
    await page.click(`.nj-night[data-key="${key}"]`);
    const picked = (await nightState(page)).mine;
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    const end = await nightState(page);
    assert(end.badge === badge, `${key}: ${end.badge}`);
    said.push([picked, end.mine]);
    if (key !== date) {
      const take = await page.textContent('.nj-take');
      assert(end.mine.includes(`${date} (show 2)`) && !take.includes('show 2'), JSON.stringify({ mine: end.mine, take }));
    }
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
  assert(said[0][0] !== said[1][0] && said[1][0].includes('(show 2)'), JSON.stringify(said));
  return said[1][1];
});

await r.check('NJ16', 'The home screen, tile and all, asks the tape hosts for nothing; opening Call the Jam does', async () => {
  const { page, log } = await open(desk, { home: true });
  await page.locator('.tile[data-id="name-that-jam"]').scrollIntoViewIfNeeded();
  await sleep(400);
  assert(!tapeAsked(log).length, 'the home screen asked for ' + tapeAsked(log).join(' '));
  await page.click('.tile[data-id="name-that-jam"]');
  await page.waitForFunction(() => window.__hub.active() === 'name-that-jam');
  await sleep(400);
  assert(tapeAsked(log).length && (await sounds(page)).plays === 0, 'opening the page fetched nothing, or played');
  await page.close();
});

await r.check('NJ17', 'A press before the clip is in joins the fetch under way; one that failed as the page opened is asked for again by the press', async () => {
  const slow = await open(await b.newContext(DESK), { delay: 700 });
  await listen(slow.page, 1);
  assert(/^Heard 1 s/.test((await state(slow.page)).status) && slow.log.ranges === 1, `${slow.log.ranges} slices; ${(await state(slow.page)).status}`);
  await slow.page.context().close();
  const ctx = await b.newContext(DESK);
  await ctx.addInitScript(() => {
    const real = window.fetch;
    let lost = false;
    window.fetch = (u, o) => { if (!lost && String(u).includes('api.relisten.net')) { lost = true; return Promise.reject(new TypeError('lost')); } return real(u, o); };
  });
  const { page, log } = await open(ctx);
  assert(!tapeAsked(log).length, 'the first lookup was not lost');
  await listen(page, 1);
  assert(/^Heard 1 s/.test((await state(page)).status), (await state(page)).status);
  await ctx.close();
});

await r.check('NJ18', 'A clip rises to a gain worked out from its own loudness, a quiet tape turned up and a loud one down', async () => {
  const got = [];
  for (const amp of [0.03, 0.3]) {
    const ctx = await b.newContext(DESK);
    const { page } = await open(ctx, { amp });
    await listen(page, 1);
    got.push((await sounds(page)).gains[0] * amp);
    await ctx.close();
  }
  assert(got.every((x) => Math.abs(x - 0.09) < 0.01), 'a square wave of either size should come out at 0.09: ' + got.join(', '));
  return got.map((x) => x.toFixed(3)).join(' and ');
});

await r.check('NJ19', 'No night guess asks first: Keep looking leaves the night open, a night can still be picked while it asks, and only Give no night ends it', async () => {
  for (const size of [PHONE, DESK]) {
    const ctx = await b.newContext(size);
    const { page, log } = await open(ctx, { at: nightNoon });
    const kept = () => page.evaluate(() => Object.values(window.__hub.view('name-that-jam').record.days)[0] || null);
    const asks = () => page.evaluate(() => !!document.querySelector('.nj-nsure').getClientRects().length);
    assert(!(await asks()), 'it asks before it is pressed');
    await page.click('.nj-nskip');
    assert(await asks() && !(await kept()) && (await nightState(page)).asking, 'one press ended the night, or asked nothing');
    const tall = await page.$$eval('.nj-nsure button', (n) => n.map((x) => x.getBoundingClientRect().height));
    assert(tall.every((h) => h >= 44), 'too small to tap: ' + tall.join());
    await page.click('.nj-nkeep');
    assert(!(await asks()) && !(await kept()) && await page.evaluate(() => document.activeElement.className.includes('nj-nskip')), 'Keep looking did not put things back');
    await page.click('.nj-nskip');
    await page.click('.nj-ngive');
    assert((await kept()).skip === true && !(await asks()) && !(await nightState(page)).asking, JSON.stringify(await kept()));
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    await ctx.close();
  }
});

await r.check('NJ20', 'Every night row holds its own text at phone and desktop widths, and the feedback button never covers the board’s scores on a phone', async () => {
  for (const size of [PHONE, DESK]) {
    const ctx = await b.newContext(size);
    await ctx.route('**/api/game/jam?day=*', (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { day: 1, entries: Array.from({ length: 12 }, (_, i) => ({ player: `p${i}`, name: `Player with a long name ${i}`, secs: 2, points: 9, night: true })) } }) }));
    const { page } = await open(ctx, { at: nightNoon });
    const spilt = await page.$$eval('.nj-night', (rows) => rows.filter((x) => x.scrollHeight > x.clientHeight + 1
      || (x.nextElementSibling && x.lastElementChild.getBoundingClientRect().bottom > x.nextElementSibling.getBoundingClientRect().top + 1)).map((x) => x.textContent));
    assert(!spilt.length, `${spilt.length} rows spill at ${size.viewport.width} px: ${spilt[0]}`);
    const under = await page.evaluate(() => {
      const fb = document.querySelector('.fb-open').getBoundingClientRect();
      return [...document.querySelectorAll('.nj-board .sx-score')].filter((x) => x.getBoundingClientRect().right > fb.left).length;
    });
    const scores = await page.locator('.nj-board .sx-score').count();
    assert(scores === 12 && !under, `${under} of ${scores} scores reach under the feedback button at ${size.viewport.width} px`);
    await ctx.close();
  }
});

await r.check('NJ21', 'Yesterday’s jam is told only once its day is over everywhere; until then the Try says when, and names nothing', async () => {
  const said = async (timezoneId, at) => {
    const ctx = await b.newContext({ ...DESK, timezoneId });
    const { page } = await open(ctx, { at });
    const title = await page.evaluate(() => { const v = window.__hub.view('name-that-jam'), G = HUB.jamGame, D = window.__hub.ctx().data; return D.songs[G.pick(G.archivePools(D), v.p.day - 1).song].title; });
    await showAllTries(page, VIEW);
    await page.click(`#${VIEW} [data-try="1"]`);
    await sleep(100);
    const text = await page.textContent(`#${VIEW} .try-answer`);
    await ctx.close();
    return { text, named: text.includes(title) };
  };
  // Half past midnight on 23 December in Auckland, where the 22nd has still to be played in most of the world.
  const [early, before, after] = await Promise.all([said('Pacific/Auckland', Date.UTC(2026, 11, 22, 11, 30)),
    said('America/New_York', Date.UTC(2026, 11, 22, 11, 59)), said('America/New_York', Date.UTC(2026, 11, 22, 12, 0))]);
  assert(!early.named && /out at 1:00 AM tomorrow, your time/.test(early.text), JSON.stringify(early));
  assert(!before.named && /out at 7:00 AM, your time/.test(before.text), JSON.stringify(before));
  assert(after.named, JSON.stringify({ named: after.named }));
  return early.text;
});

await r.check('NJ22', 'A tape that is found but never starts is said not to load, naming archive.org, and the next press can play it', async () => {
  const ctx = await b.newContext(DESK);
  await ctx.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    window.__stall = true;
    HTMLMediaElement.prototype.play = function () { return window.__stall ? new Promise(() => {}) : play.call(this); };
  });
  const { page } = await open(ctx);
  await listen(page, 1);
  const s = await state(page);
  assert(/would not load.*archive\.org/.test(s.status) && !s.heard.length, JSON.stringify(s));
  await page.evaluate(() => { window.__stall = false; });
  await page.click('.nj-len[data-secs="1"]');
  await page.waitForFunction(() => /^Heard 1 s/.test(document.querySelector('.nj-status').textContent), null, { timeout: 10000 });
  await ctx.close();
});

await r.check('NJ23', 'A press overtaken by another leaves the clip the newer one is waiting for alone when its own patience runs out', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { delay: 2500 });
  for (let i = 0; i < 100 && !log.ranges; i++) await sleep(50);
  await page.click('.nj-len[data-secs="1"]');
  await page.clock.fastForward(15000);
  await page.click('.nj-len[data-secs="2"]');
  await page.clock.fastForward(6000);
  await page.waitForFunction(() => /^(Heard|The tape)/.test(document.querySelector('.nj-status').textContent), null, { timeout: 20000 });
  const s = await state(page);
  assert(/^Heard 2 s/.test(s.status) && log.ranges === 1, `${log.ranges} slices; ${s.status}`);
  await ctx.close();
});

await r.check('NJ24', 'A slice lost as the page opens is asked for again at once by a press; where no slice can be had, a press streams the tape', async () => {
  const ctx = await b.newContext(DESK);
  await ctx.addInitScript(() => {
    const real = window.fetch;
    window.__lost = 0;
    window.fetch = (u, o) => { if (!window.__lost && o && o.headers && o.headers.Range) { window.__lost++; return Promise.reject(new TypeError('lost')); } return real(u, o); };
  });
  const { page, log } = await open(ctx);
  await page.waitForFunction(() => window.__lost === 1);
  await listen(page, 1);
  assert(/^Heard 1 s/.test((await state(page)).status) && log.ranges === 1, `${log.ranges} slices; ${(await state(page)).status}`);
  await ctx.close();
  for (const delay of [0, 700]) {   // pressed after the early fetch has ended, and while it is still under way
    const whole = await open(await b.newContext(DESK), { ranges: false, delay });
    await listen(whole.page, 1);
    assert(/^Heard 1 s/.test((await state(whole.page)).status), `delay ${delay}: ${(await state(whole.page)).status}`);
    await whole.page.context().close();
  }
});

// The play button and what stands round it.
const deck = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s), shown = (s) => !!q(s) && !!q(s).getClientRects().length;
  return { play: shown('.nj-play') ? q('.nj-play-says').textContent : '', named: q('.nj-play').getAttribute('aria-label'), busy: q('.nj-play').getAttribute('aria-disabled') === 'true',
    lens: [...document.querySelectorAll('.nj-len')].map((x) => x.querySelector('.nj-pts').textContent), missed: shown('.nj-tried') ? q('.nj-tried').innerText.replace(/\s+/g, ' ') : '',
    ask: shown('.nj-find') ? q('.nj-find').placeholder : '', more: shown('.nj-more') ? q('.nj-more').textContent : '', on: shown('.nj-on') ? q('.nj-on [role=status]').textContent : '',
    week: shown('.nj-week') ? q('.nj-week').innerText : '' };
});
const heardOut = (page, secs) => page.waitForFunction((s) => document.querySelector('.nj-status').textContent === `Heard ${s} s.`, secs, { timeout: 20000 });

await r.check('NJ25', 'One button plays the game: a second first, then Again beside the two ways on; a wrong name turns its part red, is listed under the strip and moves the button to the next length; any part still jumps', async () => {
  const ctx = await b.newContext(PHONE);
  const { page, log } = await open(ctx, { delay: 400 });
  const t = await today(page);
  let s = await deck(page);
  assert(s.play === '1 second' && !s.busy && !s.ask && !s.week && !s.missed, 'at the start: ' + JSON.stringify(s));
  await page.click('.nj-play');
  s = await deck(page);
  assert(s.play === 'Cueing' && s.busy, 'while the tape is fetched: ' + JSON.stringify(s));
  await heardOut(page, 1);
  s = await deck(page);
  assert(s.play === 'Again' && s.ask === 'Name the song for 5 points' && s.more === 'Hear 2 s instead, for 4', 'after a clip: ' + JSON.stringify(s));
  const beside = await page.evaluate(() => { const [x, y] = ['.nj-find', '.nj-more'].map((q) => document.querySelector(q).getBoundingClientRect()); return Math.abs(x.top - y.top) < 1 && y.left >= x.right && y.right <= innerWidth; });
  assert(beside, 'the song box and the longer listen are not side by side');
  await name(page, t.wrong[0]);
  s = await deck(page);
  assert(s.lens.join('|') === 'missed|4 pts|3 pts|2 pts|1 pt' && s.missed === `1 s ${t.wrong[0].title}` && s.play === '2 s' && !s.ask, 'after a miss: ' + JSON.stringify(s));
  assert(await page.evaluate(() => document.querySelector('.nj-play').classList.contains('nj-shake') && !!document.querySelector('.nj-clue')), 'no shake, or no hint');
  await page.click('.nj-play');
  await heardOut(page, 2);
  await page.click('.nj-more');
  await heardOut(page, 4);
  await page.click('.nj-len[data-secs="16"]');
  await page.waitForFunction(() => /^Playing 16 s/.test(document.querySelector('.nj-status').textContent), null, { timeout: 5000 });
  s = await deck(page);
  assert(s.ask === 'Name the song for 1 point' && !s.more, 'at the longest: ' + JSON.stringify(s));
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('NJ26', 'The ring and the strip’s part fill together over just the clip’s length; with reduced motion they stand full instead', async () => {
  const sample = (page) => page.evaluate(() => new Promise((done) => {
    const got = [], look = () => {
      const on = document.querySelector('.nj-len.playing');
      if (on) got.push([performance.now(), +getComputedStyle(document.querySelector('.nj-play')).getPropertyValue('--nj-f'), +getComputedStyle(on).getPropertyValue('--nj-f')]);
      if (!on && got.length) done(got); else requestAnimationFrame(look);
    };
    look();
    document.querySelector('.nj-len[data-secs="2"]').click();
  }));
  const ctx = await b.newContext(DESK);
  const { page } = await open(ctx);
  const got = await sample(page), took = got[got.length - 1][0] - got[0][0];
  assert(got.every(([, x, y], i) => x === y && (!i || x >= got[i - 1][1])), 'the fill went back, or the two differ');
  const half = got.find(([, x]) => x >= 0.5);
  assert(got[got.length - 1][1] > 0.97 && Math.abs(took - 2000) < 250 && Math.abs(half[0] - got[0][0] - 1000) < 200, `${Math.round(took)} ms, half by ${Math.round(half[0] - got[0][0])}, last ${got[got.length - 1][1]}`);
  assert(await page.evaluate(() => document.querySelector('.nj-play').style.getPropertyValue('--nj-f') === '0.0000'), 'the ring is not emptied');
  await ctx.close();
  const still = await b.newContext({ ...DESK, reducedMotion: 'reduce' }), calm = await open(still);
  assert((await sample(calm.page)).every(([, x]) => x === 1), 'the ring moved under reduced motion');
  await still.close();
  return `${Math.round(took)} ms`;
});

// Every element that has been told to play: whether it sounds now, and whether it holds the slice.
const elements = (page) => page.evaluate(() => window.__els.map((a) => ({ playing: !a.paused && !a.ended, slice: a.src.startsWith('blob:'), src: a.getAttribute('src') || '' })));

await r.check('NJ27', 'Named or lost, the tape plays on from where the clip began, past the clip into the rest of its track, asked for only then; Stop ends it, and a length still plays', async () => {
  for (const won of [true, false]) {
    const ctx = await b.newContext(DESK);
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), whole = () => log.requests.filter((u) => ARCHIVE.test(u) && !/\/metadata\//.test(u)).length;
    await page.click('.nj-len[data-secs="16"]');
    await page.waitForFunction(() => !!document.querySelector('.nj-find').getClientRects().length, null, { timeout: 10000 });
    const before = whole();
    await name(page, won ? { i: t.song, title: t.title } : t.wrong[0]);
    await page.waitForFunction(() => document.querySelector('.nj-on [role=status]').textContent === 'The tape plays on.', null, { timeout: 5000 });
    let s = await deck(page), els = await elements(page);
    assert(!s.play && s.lens[4] === (won ? '+1' : 'missed') && els[0].slice && els[0].playing, JSON.stringify({ s, els }));
    assert(await page.evaluate(() => window.__els[0].currentTime < 3), 'it did not start again from the clip’s beginning');
    await page.clock.fastForward(17000);
    await page.waitForFunction(() => window.__els[1] && !window.__els[1].paused && window.__els[1].currentTime > 0, null, { timeout: 5000 });
    els = await elements(page);
    assert(before === 2 && whole() > before && /archive\.org.*#t=\d/.test(els[1].src), JSON.stringify({ before, after: whole(), els }));
    await page.evaluate(() => { window.__els[0].currentTime = 16.9; });
    await sleep(600);
    assert((await deck(page)).on === 'The tape plays on.', 'it stopped with the slice');
    await page.click('.nj-stop');
    s = await deck(page);
    assert(!s.on && (await elements(page)).every((x) => !x.playing) && !(await elements(page))[1].src, 'Stop left it going: ' + JSON.stringify(await elements(page)));
    await page.click('.nj-len[data-secs="1"]');
    await page.waitForFunction(() => /^Playing 1 s/.test(document.querySelector('.nj-status').textContent), null, { timeout: 5000 });
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
});

await r.check('NJ28', 'Where the rest of the track is slow the page says it is waiting; where it never comes, the tape ends with the slice and nothing is said to have failed', async () => {
  for (const lost of [false, true]) {
    const ctx = await b.newContext(DESK);
    const { page } = await open(ctx);
    const t = await today(page);
    await listen(page, 1);
    await page.route(ARCHIVE, (route) => (lost ? route.abort('connectionreset') : undefined));
    await name(page, { i: t.song, title: t.title });
    await page.waitForFunction(() => document.querySelector('.nj-on [role=status]').textContent === 'The tape plays on.', null, { timeout: 5000 });
    await page.clock.fastForward(16500);
    await page.evaluate(() => { window.__els[0].currentTime = 16.8; });
    if (lost) {
      await page.waitForFunction(() => document.querySelector('.nj-on').hidden, null, { timeout: 5000 });
      assert(!(await state(page)).status && await page.evaluate(() => document.querySelector('.nj-wait').hidden), (await state(page)).status);
    } else {
      await page.waitForFunction(() => !document.querySelector('.nj-wait').hidden, null, { timeout: 5000 });
      await page.click('.nj-stop');
      assert(await page.evaluate(() => document.querySelector('.nj-wait').hidden && document.querySelector('.nj-on').hidden), 'the wait outlived Stop');
    }
    await ctx.close();
  }
});

await r.check('NJ29', 'A returning reader sees the streak, seven days as dots and how yesterday went before playing, with no song or night named; it goes once they play, and their games are kept', async () => {
  const ctx = await b.newContext(PHONE);
  const days = { 7: { h: 2, g: [[2, 'Seven']], r: 'won' }, 8: { h: 16, g: [[16, 'Eight']], r: 'lost' }, 9: { h: 1, g: [[1, 'Nine']], r: 'won' }, 10: { h: 4, g: [[1, 'Other'], [4, 'Ten']], r: 'won' } };
  await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify({ days })]);
  const { page, log } = await open(ctx);
  const s = await deck(page);
  assert(/^streak 2 · last seven days/i.test(s.week) && /Yesterday: named in 4 s\.$/.test(s.week) && !/Seven$|Eight|Nine|Ten/.test(s.week), s.week);
  const dots = await page.evaluate(() => [[...document.querySelectorAll('.nj-dots i')].map((x) => x.className || '-').join(' '), document.querySelector('.nj-dots').getAttribute('aria-label')]);
  assert(dots[0] === '- - won lost won won today' && /Monday named; Tuesday still to play$/.test(dots[1]), JSON.stringify(dots));
  await listen(page, 1);
  assert(!(await deck(page)).week, 'the card is still there once the game is on');
  const kept = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).days, KEY);
  for (const [d, g] of Object.entries(days)) assert(kept[d].r === g.r && kept[d].h === g.h && JSON.stringify(kept[d].g) === JSON.stringify(g.g), `day ${d}: ${JSON.stringify(kept[d])}`);
  assert(kept[11].h === 1 && !log.errors.length, JSON.stringify(kept[11]) + log.errors.join());
  await ctx.close();
});

await r.check('NJ30', 'The play button is on a small phone’s first screen, every control is big enough to tap, and the Try row stands under the game and over the board', async () => {
  for (const size of [{ ...PHONE, viewport: { width: 390, height: 600 } }, { ...PHONE, viewport: { width: 320, height: 600 } }, DESK]) {
    const ctx = await b.newContext(size);
    const { page } = await open(ctx);
    await page.waitForFunction(() => !document.querySelector('.nj-board').hidden);
    const at = await page.evaluate(() => {
      const box = (q) => { const x = document.querySelector(q).getBoundingClientRect(); return { top: x.top, bottom: x.bottom }; };
      return { play: box('.nj-play'), tries: box('.tries'), board: box('.nj-board'), rows: document.querySelectorAll('.tries').length, fold: innerHeight, wide: document.documentElement.scrollWidth - innerWidth,
        spill: [...document.querySelectorAll('.nj-len')].filter((x) => x.scrollWidth > x.clientWidth || x.offsetHeight < 44).length };
    });
    assert(at.play.bottom <= at.fold && at.tries.top > at.play.bottom && at.board.top > at.tries.bottom && at.rows === 1 && at.wide <= 1 && !at.spill, `${size.viewport.width} px: ${JSON.stringify(at)}`);
    await listen(page, 1);
    const fits = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, tall: ['.nj-find', '.nj-more'].map((q) => document.querySelector(q).offsetHeight) }));
    assert(fits.wide <= 1 && fits.tall.every((h) => h >= 44), `${size.viewport.width} px: ${JSON.stringify(fits)}`);
    await ctx.close();
  }
});

await r.check('NJ31', 'Once the day is over its result stands untouched while the tape plays on, stops, or a length is heard again: the focus and Squares copied stay', async () => {
  for (const at of [SONG_ONLY_NOON, nightNoon]) {
    const ctx = await b.newContext({ ...DESK, permissions: ['clipboard-read', 'clipboard-write'] });
    const { page, log } = await open(ctx, { at });
    const t = await today(page), scored = at === nightNoon;
    if (scored) { await page.click('.nj-nskip'); await page.click('.nj-ngive'); }
    await listen(page, 1);
    await page.evaluate(() => {
      window.__redrawn = 0;
      new MutationObserver((all) => { if (all.some((m) => !m.target.closest('.nj-said'))) window.__redrawn++; }).observe(document.querySelector('.nj-end'), { childList: true, subtree: true });
    });
    await name(page, { i: t.song, title: t.title });
    await page.waitForFunction(() => document.querySelector('.nj-on [role=status]').textContent === 'The tape plays on.', null, { timeout: 5000 });
    await page.click('.nj-share');
    await page.waitForFunction(() => document.querySelector('.nj-said').textContent === 'Squares copied.', null, { timeout: 3000 });
    await page.evaluate(() => document.querySelector('.nj-len[data-secs="1"]').click());
    await page.waitForFunction(() => /^Playing 1 s/.test(document.querySelector('.nj-status').textContent), null, { timeout: 3000 });
    await page.waitForFunction(() => !document.querySelector('.nj-status').textContent, null, { timeout: 3000 });
    const after = await page.evaluate(() => ({ focus: document.activeElement.className, said: document.querySelector('.nj-said').textContent }));
    assert(after.focus.includes('nj-share') && after.said === 'Squares copied.', JSON.stringify(after));
    await page.click('.nj-len[data-secs="16"]');
    await page.waitForFunction(() => /^Playing 16 s/.test(document.querySelector('.nj-status').textContent), null, { timeout: 5000 });
    assert(await page.evaluate(() => window.__redrawn) === 1, `the result was drawn ${await page.evaluate(() => window.__redrawn)} times`);
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
});

await r.check('NJ32', 'A day started but not finished is called not finished, in the dots and in yesterday’s line; a day never opened is not played and gets no line', async () => {
  const seen = async (days) => {
    const ctx = await b.newContext(DESK);
    await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ days })]);
    const { page } = await open(ctx);
    const got = { week: (await deck(page)).week, dots: await page.evaluate(() => document.querySelector('.nj-dots')?.getAttribute('aria-label') || '') };
    await ctx.close();
    return got;
  };
  const won = { h: 1, g: [[1, 'Eight']], r: 'won' }, open4 = { h: 4, g: [[1, 'Other']], r: '' };
  const started = await seen({ 8: won, 10: open4 }), never = await seen({ 8: won, 9: open4 }), only = await seen({ 10: open4 });
  assert(/Sunday not played; Monday not finished; Tuesday still to play$/.test(started.dots) && /You didn’t finish yesterday’s\.$/.test(started.week), JSON.stringify(started));
  assert(/Sunday not finished; Monday not played; Tuesday still to play$/.test(never.dots) && !/yesterday/i.test(never.week), JSON.stringify(never));
  assert(/You didn’t finish yesterday’s\.$/.test(only.week), 'with yesterday the only day started: ' + JSON.stringify(only));
});

await r.check('NJ33', 'The play button’s ring shows nothing at all when empty, and fills by half and in full', async () => {
  const ctx = await b.newContext({ ...DESK, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const { page } = await open(ctx);
  const box = await page.locator('.nj-ring').boundingBox();
  const shot = async () => (await page.screenshot({ clip: box })).toString('base64');
  await page.evaluate(() => { document.querySelector('.nj-arc').style.display = 'none'; });
  const bare = await shot();
  await page.evaluate(() => { document.querySelector('.nj-arc').style.display = ''; });
  // How many pixels the fill changes from the ring with no arc on it at all.
  const lit = async (f) => {
    await page.evaluate((x) => document.querySelector('.nj-play').style.setProperty('--nj-f', x), f);
    return page.evaluate(async (pair) => {
      const [x, y] = await Promise.all(pair.map(async (data) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + data;
        await img.decode();
        const g = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        g.drawImage(img, 0, 0);
        return new Uint32Array(g.getImageData(0, 0, img.width, img.height).data.buffer);
      }));
      return x.reduce((n, v, k) => n + (v !== y[k]), 0);
    }, [bare, await shot()]);
  };
  const [none, half, full] = [await lit('0.0000'), await lit('0.5000'), await lit('1.0000')];
  assert(none === 0 && full > 1500 && Math.abs(half / full - 0.5) < 0.03, `${none}, ${half} and ${full} pixels`);
  await ctx.close();
  return `${none}, ${half} and ${full} pixels`;
});

await r.check('NJ34', 'A day whose song is settled with its night neither picked nor waved off says night left open, in the dots and in yesterday’s line; a finished day, and one before nights were scored, does not', async () => {
  const won = { h: 1, g: [[1, 'Made Up']], r: 'won' }, lost = { h: 16, g: [[16, 'Made Up']], r: 'lost' };
  const picked = { night: '1999-01-01', right: true }, skipped = { skip: true };
  const seen = async (last) => {
    const ctx = await b.newContext(DESK);
    // Friday is the last day before nights are scored, Saturday the first with them.
    const days = { 14: won, 15: won, 16: lost, 17: { ...won, ...picked }, 18: { ...lost, ...skipped }, 19: last };
    await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ days })]);
    const { page } = await open(ctx, { at: nightNoon + 5 * 86400000 });
    const got = { line: (await deck(page)).week.split('\n').pop(), dots: await page.getAttribute('.nj-dots', 'aria-label'), tones: await page.$$eval('.nj-dots i', (n) => n.map((x) => x.className).join(' ')) };
    await ctx.close();
    return got;
  };
  const cases = [
    [won, 'named, night left open', 'Yesterday: named in 1 s, night left open.'],
    [lost, 'missed, night left open', 'Yesterday: not named, night left open.'],
    [{ ...won, ...picked }, 'named', 'Yesterday: named in 1 s, 10 of 10.'],
    [{ ...lost, ...skipped }, 'missed', 'Yesterday: not named, 0 of 10.'],
  ];
  await Promise.all(cases.map(async ([last, word, line]) => {
    const got = await seen(last);
    assert(got.dots === `Friday named; Saturday named, night left open; Sunday missed, night left open; Monday named; Tuesday missed; Wednesday ${word}; Thursday still to play`, got.dots);
    assert(got.line === line, got.line);
    assert(got.tones === `won won lost won lost ${last.r} today`, got.tones);
  }));
});

await desk.close();
await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
