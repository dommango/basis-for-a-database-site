// Acceptance checks for Name That Jam: NJ1 to NJ39. The tape hosts are answered in the page (cracked-story.mjs's
// mockTapes), and today's take and the wrong names are read off the page's own data and rules. Needs an archive
// with tapes: the invented fixture archive has none, so this suite runs with the real one. No check's own line names a
// song or a night, since some play days still to come.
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
// The day's own night, two nights the song was played that are not it, and every night it was played.
const nightsOf = (page) => page.evaluate(() => {
  const v = window.__hub.view('name-that-jam'), D = window.__hub.ctx().data;
  const mine = D.showKey[v.p.take.show.i];
  const all = D.shows.filter((s) => s.countable && s.tracks.some((t) => t.song === v.p.take.song)).map((s) => D.showKey[s.i]);
  return { mine, others: all.filter((k) => k !== mine).slice(0, 2), all };
});
// The night step: `asking` while it is on screen, `years` its buttons, `rows` the nights listed under `months`, `bar`
// what the bar at its foot says. `year` is whether the page offers the year on the song's own screen.
const nightState = (page) => page.evaluate(() => {
  const shown = (q) => !!document.querySelector(q)?.getClientRects().length, all = (q) => [...document.querySelectorAll(q)];
  return { asking: shown('.nj-nights'), says: document.querySelector('.nj-nsay').textContent,
    years: shown('.nj-nyears') ? all('.nj-nyear').map((x) => [x.dataset.year, +x.querySelector('small').textContent]) : [],
    on: all('.nj-nyear[aria-pressed="true"]').map((x) => x.dataset.year).join(),
    rows: all('.nj-night').map((x) => x.dataset.key), months: all('.nj-nmonth').map((x) => x.textContent),
    picked: all('.nj-night[aria-pressed="true"]').map((x) => x.dataset.key).join(),
    bar: shown('.nj-nbar') ? document.querySelector('.nj-nbar').innerText.replace(/\s+/g, ' ') : '',
    reveal: shown('.nj-nreveal'), year: shown('.nj-year'), clues: shown('.nj-clues') ? all('.nj-clue').map((x) => x.textContent).join('|') : '',
    banner: shown('.nj-banner') ? document.querySelector('.nj-banner').innerText.replace(/\s+/g, ' ') : '' };
});
// Night keys as [[year, keys]].
const byYear = (keys) => [...new Set(keys.map((k) => k.slice(0, 4)))].map((y) => [y, keys.filter((k) => k.startsWith(y))]);
// Pick a night on its year's list, without calling it.
async function pick(page, key) {
  if (await page.locator(`.nj-nyear[data-year="${key.slice(0, 4)}"]`).isVisible()) await page.click(`.nj-nyear[data-year="${key.slice(0, 4)}"]`);
  await page.click(`.nj-night[data-key="${key}"]`);
}
async function call(page, key) {
  await pick(page, key);
  await page.click('.nj-ncall');
  await sleep(50);
}
async function giveNone(page) {
  await page.click('.nj-nskip');
  await page.click('.nj-ncall');
  await sleep(50);
}
const kept = (page) => page.evaluate(() => { const v = window.__hub.view('name-that-jam'); return v.record.days[v.p.day] || null; });
const state = (page) => page.evaluate(() => ({
  lens: document.querySelectorAll('.nj-len').length,
  heard: [...document.querySelectorAll('.nj-len.heard')].map((x) => +x.dataset.secs),
  status: document.querySelector('.nj-status').textContent,
  asking: !document.querySelector('.nj-ask').hidden,
  over: !document.querySelector('.nj-end').hidden,
  end: document.querySelector('.nj-end').textContent,
  badge: document.querySelector('.nj-badge-name')?.textContent || '',
  score: document.querySelector('.nj-badge-score')?.textContent || '',
  rows: [...document.querySelectorAll('.nj-card dt')].map((x) => [x, x.nextElementSibling, x.nextElementSibling.nextElementSibling].map((y) => y.textContent.trim()).join('|')),
  close: document.querySelector('.nj-close')?.textContent || '',
  grid: [...document.querySelectorAll('.nj-grid i')].map((i) => i.className.replace('nj-', '')).join(' '),
  stats: document.querySelector('.nj-stats')?.textContent || '',
}));
async function listen(page, secs) {
  await page.click(`.nj-len[data-secs="${secs}"]`);
  await page.waitForFunction((s) => /^(Heard|Not that one|One second)/.test(document.querySelector('.nj-status').textContent)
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
  assert(s.over && s.badge === 'Named in 2 s' && s.score === '4 of 5' && s.rows[0] === `Song|${t.title}|+4` && s.rows.length === 2 && /^Night\|[^|]+\|$/.test(s.rows[1]) && !s.close, JSON.stringify(s));
  assert(s.grid === 'wrong named unheard unheard unheard' && /4 pts · best streak 1/.test(s.stats), JSON.stringify(s));
  await page.click('.nj-share');
  await sleep(200);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert(/^Call the Jam #11 · 4\/5\n🎵 🟥🟩⬛⬛⬛\n127[^\n]+\/#name-that-jam$/u.test(text), JSON.stringify(text));
  assert(!text.includes(t.title) && !text.includes(t.date) && !text.includes(t.venue), 'the share text gives it away: ' + text);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await page.close();
  return text.split('\n')[0];
});

await r.check('NJ4', 'Back later the same day, the named jam is still there and takes no more names', async () => {
  const { page } = await open(desk);
  const s = await state(page);
  assert(s.over && s.badge === 'Named in 2 s' && !s.asking, JSON.stringify(s));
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
  assert(s.badge === 'Not this time' && s.score === '0 of 5' && s.rows[0] === `Song|${t.title}|+0` && s.grid === 'wrong wrong wrong wrong wrong' && await page.textContent('.nj-streak') === '0', JSON.stringify(s));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(wide <= 1 && !log.errors.length, `${wide} px too wide; ${log.errors.slice(0, 2).join('; ')}`);
  await ctx.close();
  return s.badge;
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
  assert(!(await nightState(page)).clues, 'hints still shown once the day is over');
  const { over, end } = await state(page);
  assert(over && !/null|undefined/.test(end), 'the end of a day with no night to score reads: ' + end);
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

await r.check('NJ9', 'On a day that scores the night, the night is asked for only once the song is named, under its banner: the song’s years with how many nights each holds, a year’s nights by month, one call, and both together score ten of ten', async () => {
  const ctx = await b.newContext({ ...DESK, permissions: ['clipboard-read', 'clipboard-write'] });
  const { page, log } = await open(ctx, { at: nightNoon });
  const t = await today(page), n = await nightsOf(page), year = n.mine.slice(0, 4);
  const before = await nightState(page);
  assert(!before.asking && !before.banner && !/which night/i.test(await page.innerText('#name-that-jam')), 'the night is offered before the song: ' + JSON.stringify(before));
  await listen(page, 1);
  await name(page, { i: t.song, title: t.title });
  const step = await nightState(page), counts = byYear(n.all).map(([y, x]) => [y, x.length]);
  assert(step.asking && step.banner.toUpperCase() === `NAMED IN 1 S ${t.title.toUpperCase()} +5` && !(await state(page)).over, JSON.stringify(step));
  assert(JSON.stringify(step.years) === JSON.stringify(counts) && !step.on && !step.rows.length && !step.bar, JSON.stringify({ step, counts }));
  assert(step.says === `${n.all.length} nights of it, over ${counts.length} years.`, step.says);
  assert(await page.evaluate(() => document.activeElement.className === 'nj-banner'), 'the reader is not at the top of the step');
  await page.click(`.nj-nyear[data-year="${year}"]`);
  const open1 = await nightState(page);
  assert(open1.on === year && open1.rows.join() === n.all.filter((k) => k.startsWith(year)).join(), JSON.stringify(open1));
  const months = [...new Set(open1.rows.map((k) => new Date(`${k.slice(0, 7)}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })))];
  assert(open1.months.join() === months.join(), JSON.stringify(open1.months));
  await call(page, n.mine);
  const s = await state(page);
  assert(s.over && s.badge === 'Bisco Elite' && s.score === '10 of 10' && s.close === 'You had the night.', JSON.stringify(s));
  assert(s.rows[0] === `Song|${t.title}|+5` && s.rows[1].startsWith(`Night|${t.date} · ${t.venue}`) && s.rows[1].endsWith('|+3') && s.rows[2] === 'Both|Song and night|+2', JSON.stringify(s.rows));
  assert(!/null|undefined/.test(s.end) && !(await nightState(page)).asking && !(await nightState(page)).banner, s.end);
  assert(await page.locator('.nj-axis i').count() === 1, 'a right call is marked twice');
  await page.click('.nj-share');
  await page.waitForFunction(() => document.querySelector('.nj-said').textContent === 'Squares copied.', null, { timeout: 3000 });
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert(/^Call the Jam #\d+ · 10\/10 · Bisco Elite\n🎵 🟩⬛⬛⬛⬛\n🌙 🟩\n127[^\n]+\/#name-that-jam$/u.test(text) && await page.innerText('.nj-copy') === text, JSON.stringify(text));
  for (const said of [t.title, t.date, t.venue, year]) assert(!text.includes(said), 'the share text gives it away: ' + text);
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('NJ10', 'The year is there for the asking on both screens and costs nothing; the night step then lists only that year’s nights', async () => {
  for (const early of [true, false]) {
    const ctx = await b.newContext(DESK);
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page), year = t.date.slice(0, 4), rows = n.all.filter((k) => k.startsWith(year)).join();
    if (early) {
      assert((await nightState(page)).year, 'the year is not on offer');
      await page.click('.nj-year');
      const after = await nightState(page);
      assert(after.clues === `From a night in ${year}.` && !after.year, JSON.stringify(after));
    }
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    if (!early) {
      await pick(page, n.others[0]);
      assert((await nightState(page)).reveal, 'the year is not on offer at the night');
      await page.click('.nj-nreveal');
    }
    const step = await nightState(page);
    assert(step.rows.join() === rows && !step.years.length && !step.reveal && !step.clues && step.says === `${rows.split(',').length} night${rows.includes(',') ? 's' : ''} of it in ${year}.`, JSON.stringify(step));
    assert(!step.bar || step.picked, 'the bar still holds a night of another year: ' + step.bar);
    await giveNone(page);
    const s = await state(page);
    assert(s.score === '5 of 10' && s.badge === 'Wannabe Wook' && s.close === 'You gave no night.', JSON.stringify(s));
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
});

await r.check('NJ11', 'A lost song still leaves the night to play, under a red banner and with its year already known, for three points', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { at: nightNoon });
  const t = await today(page), n = await nightsOf(page);
  await listen(page, 16);
  await name(page, t.wrong[0]);
  const step = await nightState(page);
  assert(step.banner.toUpperCase() === `NOT THIS TIME. IT WAS ${t.title.toUpperCase()} +0` && await page.locator('.nj-banner.lost').count() === 1, step.banner);
  assert(step.asking && !step.years.length && step.rows.includes(n.mine) && step.rows.every((k) => k.startsWith(t.date.slice(0, 4))), JSON.stringify(step));
  await call(page, n.mine);
  const s = await state(page);
  assert(s.badge === 'Custy' && s.score === '3 of 10' && s.rows.length === 2 && s.rows[1].endsWith('|+3') && /nights 1/.test(s.stats), JSON.stringify(s));
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
  return s.badge;
});

await r.check('NJ12', 'On a phone a tap only selects a night: the bar names it at the foot of the screen, clear of the row and the feedback button, Back lets go of it, and only Call it settles the day', async () => {
  for (const size of [PHONE, { ...PHONE, viewport: { width: 320, height: 600 } }, DESK]) {
    const ctx = await b.newContext(size);
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page);
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    const biggest = byYear(n.all).map(([, x]) => x).sort((x, y) => y.length - x.length)[0], key = biggest[Math.floor(biggest.length / 2)];
    await pick(page, key);
    let s = await nightState(page);
    assert(s.picked === key && s.bar.startsWith(`Your one call: ${key.slice(0, 10)}`) && /Call it Back$/.test(s.bar) && !(await kept(page)).night, JSON.stringify(s));
    const at = await page.evaluate(() => {
      const box = (q) => { const { top, bottom, left, right, height } = document.querySelector(q).getBoundingClientRect(); return { top, bottom, left, right, height }; };
      return { bar: box('.nj-nbar'), row: box('.nj-night[aria-pressed="true"]'), yes: box('.nj-ncall'), back: box('.nj-nback'), fb: box('.fb-open'), year: box('.nj-nyear'), fold: innerHeight, wide: document.documentElement.scrollWidth - innerWidth };
    });
    assert(at.bar.bottom <= at.fold + 1 && at.bar.top > 0 && at.row.bottom <= at.bar.top + 1 && at.wide <= 0, `${size.viewport.width} px: ${JSON.stringify(at)}`);
    assert(at.back.right <= at.fb.left || at.back.bottom <= at.fb.top, 'the feedback button is over the bar: ' + JSON.stringify(at));
    assert([at.row, at.yes, at.back, at.year].every((x) => x.height >= 44), 'too small to tap: ' + JSON.stringify(at));
    await page.click('.nj-nback');
    s = await nightState(page);
    assert(!s.bar && !s.picked && s.asking && !(await kept(page)).night && await page.evaluate((k) => document.activeElement.dataset.key === k, key), 'Back did not put things back: ' + JSON.stringify(s));
    await call(page, key);
    assert((await kept(page)).night === key && (await state(page)).over, JSON.stringify(await kept(page)));
    const top = await page.evaluate(() => document.querySelector('.nj-card').getBoundingClientRect().top);
    assert(top >= 48 && top < at.fold / 2, `the result starts at ${Math.round(top)} px`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0 && !log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
});

await r.check('NJ13', 'A game kept from before still plays: a night on record before its song ends the day with the song, a day left at its night opens there, and a finished day opens on its result', async () => {
  const first = await open(desk, { at: nightNoon });
  const t = await today(first.page), n = await nightsOf(first.page), day = await first.page.evaluate(() => window.__hub.view('name-that-jam').p.day);
  await first.page.close();
  const from = async (g) => {
    const ctx = await b.newContext(DESK);
    await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify({ days: { [day]: g } })]);
    return open(ctx, { at: nightNoon });
  };
  const early = await from({ h: 0, g: [], r: '', night: n.mine, right: true });
  await listen(early.page, 1);
  await name(early.page, { i: t.song, title: t.title });
  assert((await state(early.page)).score === '10 of 10', 'an early night: ' + JSON.stringify(await state(early.page)));
  const left = await from({ h: 2, g: [[2, t.title]], r: 'won' });
  assert((await nightState(left.page)).asking && /\+4$/.test((await nightState(left.page)).banner), 'left at its night: ' + JSON.stringify(await nightState(left.page)));
  await call(left.page, n.others[0]);
  await left.page.reload({ waitUntil: 'load' });
  await left.page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('.nj-card').textContent, null, { timeout: 20000 });
  const s = await state(left.page);
  assert(s.score === '4 of 10' && s.close.startsWith(`You called ${n.others[0].slice(0, 10)}`) && !(await nightState(left.page)).asking, JSON.stringify(s));
  for (const x of [early, left]) { assert(!x.log.errors.length, x.log.errors.join('; ')); await x.page.context().close(); }
});

await r.check('NJ14', 'A clip that ends while something is being typed leaves the typing where it is; otherwise the song box is ready', async () => {
  const ctx = await b.newContext(DESK);
  const { page, log } = await open(ctx, { at: nightNoon });
  await listen(page, 1);
  assert(await page.evaluate(() => document.activeElement.className) === 'nj-find', 'the song box is not ready');
  await page.click('.nj-len[data-secs="2"]');
  await page.focus('.deck input');
  await page.waitForFunction(() => document.querySelector('.nj-status').textContent === 'Heard 2 s.', null, { timeout: 20000 });
  assert(await page.evaluate(() => document.activeElement.matches('.deck input')), 'the typing was taken away');
  assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
  await ctx.close();
});

await r.check('NJ15', 'Two shows on one date at one venue read apart in the list, in the bar and on the result, and only the taped one scores the night', async () => {
  // The archive with the show after the day's own moved to its date and venue, and left without a tape so that it
  // is never the one drawn; both nights are given the day's song.
  const first = await open(desk, { at: nightNoon });
  const { i, k } = await first.page.evaluate(() => { const { show, k: at } = window.__hub.view('name-that-jam').p.take; return { i: show.i, k: at }; });
  await first.page.close();
  const raw = await (await fetch(base + '/data.json')).json();
  const [date, venue] = raw.shows[i], timed = (raw.audio.find((x) => x[0] === i + 1) || [0, '', []])[2].filter(Boolean).length;
  const swapped = raw.shows[i + 1][6].map((x, at) => (at ? x : ((raw.shows[i][6][k] >> 4) << 4) | (x & 15)));
  const body = JSON.stringify({ ...raw, audio: raw.audio.filter((x) => x[0] !== i + 1), check: { ...raw.check, timed: raw.check.timed - timed },
    shows: raw.shows.map((s, j) => (j === i + 1 ? [date, venue, s[2], s[3], s[4], 0, swapped] : s)) });
  const said = [];
  for (const [key, score] of [[date, '10 of 10'], [`${date}-2`, '5 of 10']]) {
    const ctx = await b.newContext(DESK);
    await ctx.route('**/data.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page);
    assert(n.mine === date, `the day's night is ${n.mine}, not ${date}`);
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    await pick(page, key);
    const rows = await page.$$eval('.nj-night', (x, d) => x.filter((y) => y.dataset.key.startsWith(d)).map((y) => y.innerText.split('\n')[0]), date);
    assert(rows.join('|') === `${date}|${date} · show 2`, JSON.stringify(rows));
    said.push((await nightState(page)).bar);
    await page.click('.nj-ncall');
    const s = await state(page);
    assert(s.score === score && !s.rows[1].includes('show 2'), `${key}: ${JSON.stringify(s)}`);
    if (key !== date) assert(s.close.startsWith(`You called ${date} (show 2) · `) && s.close.endsWith('. The right date, but the other show.'), s.close);
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
  assert(!said[0].includes('show 2') && said[1].includes(`${date} (show 2)`), JSON.stringify(said));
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

await r.check('NJ19', 'No night guess goes through the same bar: Back leaves the night open, a night can still be picked while it asks, and only Give no night ends the day', async () => {
  for (const size of [PHONE, DESK]) {
    const ctx = await b.newContext(size);
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page);
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    const bar = async () => (await nightState(page)).bar, ask = 'Give no night? The day ends here. Give no night Back';
    assert(!(await bar()), 'it asks before it is pressed');
    await page.click('.nj-nskip');
    assert(await bar() === ask && !(await kept(page)).skip && (await nightState(page)).asking, 'one press ended the night, or asked nothing: ' + await bar());
    assert(await page.evaluate(() => document.activeElement.className.includes('nj-nback')), 'the focus is not on Back, the press that loses nothing');
    await page.click('.nj-nback');
    assert(!(await bar()) && !(await kept(page)).skip && await page.evaluate(() => document.activeElement.className.includes('nj-nskip')), 'Back did not put things back');
    await page.click('.nj-nskip');
    await pick(page, n.others[0]);
    assert((await bar()).startsWith('Your one call: ') && !(await kept(page)).night, 'a night can’t be picked while it asks: ' + await bar());
    await giveNone(page);
    assert((await kept(page)).skip === true && !(await kept(page)).night && (await state(page)).over, JSON.stringify(await kept(page)));
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    await ctx.close();
  }
});

await r.check('NJ20', 'Every night row of every year holds its own two lines, date over venue, at phone and desktop widths, and the feedback button never covers the board’s scores on a phone', async () => {
  for (const size of [PHONE, DESK]) {
    const ctx = await b.newContext(size);
    await ctx.route('**/api/game/jam?day=*', (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { day: 1, entries: Array.from({ length: 12 }, (_, i) => ({ player: `p${i}`, name: `Player with a long name ${i}`, secs: 2, points: 9, night: true })) } }) }));
    const { page } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page);
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    const seen = await page.evaluate(() => {
      const spilt = [];
      let rows = 0;
      // The archive's longest venue name, put in the first row of every year as well, since a song need not have been played there.
      const long = window.__hub.ctx().data.shows.map(window.HUB.jamNights.where).sort((x, y) => y.length - x.length)[0];
      for (const year of document.querySelectorAll('.nj-nyear')) {
        year.click();
        const list = [...document.querySelectorAll('.nj-night')];
        list[0].lastElementChild.textContent = long;
        for (const x of list) {
          rows++;
          const [date, venue] = [...x.children].map((y) => y.getBoundingClientRect()), row = x.getBoundingClientRect(), next = x.nextElementSibling?.getBoundingClientRect();
          if (x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1 || venue.top < date.bottom - 1 || venue.bottom > row.bottom || (next && venue.bottom > next.top + 1)) spilt.push(x.textContent);
        }
      }
      return { spilt, rows, long };
    });
    assert(!seen.spilt.length && seen.rows === n.all.length, `${seen.spilt.length} of ${seen.rows} rows spill at ${size.viewport.width} px: ${seen.spilt[0]}`);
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

await r.check('NJ27', 'Named or lost, the tape plays on from where the clip began, past the clip into the rest of its track, asked for only then; Stop ends it, and Play the tape starts it again', async () => {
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
    assert(!s.play && await page.evaluate(() => document.querySelector('.nj-ladder').hidden && document.querySelector('.nj-replay').hidden) && els[0].slice && els[0].playing, JSON.stringify({ s, els }));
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
    assert(await page.evaluate(() => document.activeElement.className.includes('nj-replay')), 'the focus is not on Play the tape');
    await page.click('.nj-replay');
    await page.waitForFunction(() => document.querySelector('.nj-on [role=status]').textContent === 'The tape plays on.' && document.activeElement.matches('.nj-stop'), null, { timeout: 5000 });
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

await r.check('NJ31', 'Once the day is over its result stands untouched while the tape plays on, the whole jam plays from its first second, or it stops: the focus and Squares copied stay', async () => {
  for (const at of [SONG_ONLY_NOON, nightNoon]) {
    const ctx = await b.newContext({ ...DESK, permissions: ['clipboard-read', 'clipboard-write'] });
    const { page, log } = await open(ctx, { at });
    const t = await today(page);
    await listen(page, 1);
    await page.evaluate(() => {
      window.__redrawn = 0;
      new MutationObserver((all) => { if (all.some((m) => m.target.closest('.nj-card, .nj-copy, .nj-dots, .nj-stats'))) window.__redrawn++; }).observe(document.querySelector('.nj-end'), { childList: true, subtree: true });
    });
    await name(page, { i: t.song, title: t.title });
    if (at === nightNoon) await giveNone(page);
    const on = (text) => page.waitForFunction((x) => document.querySelector('.nj-on [role=status]').textContent === x, text, { timeout: 5000 });
    const whole = () => page.evaluate(() => ({ button: document.querySelector('.nj-whole').textContent, stop: !!document.querySelector('.nj-stop').getClientRects().length }));
    await on('The tape plays on.');
    assert(JSON.stringify(await whole()) === JSON.stringify({ button: 'Play the whole jam', stop: true }), JSON.stringify(await whole()));
    const drawn = await page.evaluate(() => window.__redrawn);
    await page.click('.nj-share');
    await page.waitForFunction(() => document.querySelector('.nj-said').textContent === 'Squares copied.', null, { timeout: 3000 });
    await page.evaluate(() => document.querySelector('.nj-whole').click());
    await on('The whole jam plays.');
    const els = await elements(page), after = await page.evaluate(() => ({ focus: document.activeElement.className, said: document.querySelector('.nj-said').textContent }));
    assert(!els[0].playing && els[1].playing && /archive\.org/.test(els[1].src) && !/#t=/.test(els[1].src), JSON.stringify(els));
    assert(JSON.stringify(await whole()) === JSON.stringify({ button: 'Stop the tape', stop: false }), JSON.stringify(await whole()));
    assert(after.focus.includes('nj-share') && after.said === 'Squares copied.', JSON.stringify(after));
    await page.click('.nj-whole');
    assert((await elements(page)).every((x) => !x.playing) && (await whole()).button === 'Play the whole jam', 'it did not stop');
    assert(await page.evaluate(() => window.__redrawn) === drawn, 'the result was drawn again');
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

await r.check('NJ35', 'The result says how close a wrong call came and marks it and the tape on a line of the song’s nights, all inside a card that reads clearly at 320, 390 and 1280 px', async () => {
  for (const size of [{ ...PHONE, viewport: { width: 320, height: 640 } }, PHONE, DESK]) {
    const ctx = await b.newContext(size);
    const { page, log } = await open(ctx, { at: nightNoon });
    const t = await today(page), n = await nightsOf(page);
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    await call(page, n.others[0]);
    await sleep(500);
    const s = await state(page);
    assert(/ (early|late)(, on the same tour)?\.$/.test(s.close) && s.rows[1].endsWith('|+0') && s.rows.length === 2, JSON.stringify(s));
    const look = await page.evaluate(() => {
      const lum = (c) => { const [x, y, z] = c.match(/[\d.]+/g).map(Number).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
      const card = document.querySelector('.nj-card'), box = card.getBoundingClientRect(), paper = lum(getComputedStyle(card).backgroundColor);
      const text = [...card.querySelectorAll('h2, p, dt, dd, dd b, .nj-ends span')].filter((x) => x.textContent.trim());
      return { nights: (card.querySelector('.nj-axis path').getAttribute('d').match(/M/g) || []).length, marks: [...card.querySelectorAll('.nj-axis i')].map((x) => [x.className, parseFloat(x.style.left)]),
        faint: text.filter((x) => (paper + 0.05) / (lum(getComputedStyle(x).color) + 0.05) < 4.5).map((x) => x.textContent),
        out: text.filter((x) => { const y = x.getBoundingClientRect(); return y.right > box.right || y.left < box.left || x.scrollWidth > x.clientWidth + 1; }).filter((x) => getComputedStyle(x).display !== 'inline').map((x) => x.textContent),
        wide: document.documentElement.scrollWidth - innerWidth };
    });
    assert(look.nights === n.all.length && look.marks.map(([c]) => c).join() === 'nj-at-tape,nj-at-call', JSON.stringify(look));
    assert(look.marks.every(([, x]) => x >= 0 && x <= 100) && look.marks[1][1] < look.marks[0][1] === n.others[0] < n.mine, JSON.stringify(look.marks));
    assert(!look.faint.length && !look.out.length && look.wide <= 0, `${size.viewport.width} px: ${JSON.stringify(look)}`);
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
});

await r.check('NJ36', 'The result shows the streak, seven dots with today’s filled in, and a countdown to midnight that runs, then offers the new jam; a streak past one goes in the share text', async () => {
  const ctx = await b.newContext({ ...PHONE, timezoneId: 'America/New_York' });
  const won = (s) => ({ h: s, g: [[s, 'x']], r: 'won' });
  await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify({ days: { 8: { h: 16, g: [[16, 'x']], r: 'lost' }, 9: won(1), 10: won(2) } })]);
  const { page, log } = await open(ctx);
  const t = await today(page);
  await listen(page, 1);
  await name(page, { i: t.song, title: t.title });
  const next = () => page.evaluate(() => ({ streak: document.querySelector('.nj-streak').textContent, dots: [...document.querySelectorAll('.nj-end .nj-dots i')].map((x) => x.className || '-').join(' '),
    left: document.querySelector('.nj-count').textContent, fresh: !!document.querySelector('.nj-fresh').getClientRects().length, share: document.querySelector('.nj-copy').textContent }));
  let s = await next();
  assert(s.streak === '3' && s.dots === '- - - lost won won won' && s.left === '12:00:00' && !s.fresh, JSON.stringify(s));
  assert(/\n🔥 3\n/u.test(s.share), s.share);
  assert(/Tuesday named$/.test(await page.getAttribute('.nj-end .nj-dots', 'aria-label')), 'today is not told as named');
  const toCome = (at, text) => page.clock.setFixedTime(at).then(() => page.waitForFunction((x) => document.querySelector('.nj-count').textContent === x, text, { timeout: 3000 }));
  await toCome(SONG_ONLY_NOON + 6 * 3600000 + 90000, '05:58:30');
  await toCome(SONG_ONLY_NOON + 12 * 3600000, 'It’s up');
  s = await next();
  assert(s.fresh, 'nothing to open the new jam with');
  await Promise.all([page.waitForEvent('load'), page.click('.nj-fresh')]);
  await page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.view('name-that-jam'), null, { timeout: 20000 });
  assert(await page.evaluate(() => window.__hub.view('name-that-jam').p.day) === 12 && !log.errors.length, log.errors.join('; '));
  await ctx.close();
});

await r.check('NJ37', 'A night called before its song and outside the years the song was played is still marked on the result’s line, inside the card, with the line’s end years reaching it', async () => {
  // The first day whose song came along in a later year than the archive's first night and is not in its last one.
  const first = await open(desk, { at: nightNoon });
  const found = await first.page.evaluate(() => {
    const G = HUB.jamGame, D = window.__hub.ctx().data, all = G.archivePools(D), shows = D.shows.filter((s) => s.countable);
    const year = (s) => s.date.slice(0, 4), key = (s) => D.showKey[s.i], from = window.__hub.view('name-that-jam').p.day;
    for (let day = from; day < from + 200; day++) {
      const nights = G.nights(D, G.pick(all, day).song), a = nights[0], z = nights[nights.length - 1], early = shows[0], late = shows[shows.length - 1];
      if (year(early) < year(a) && late.date > z.date) return { day, noon: G.dateOf(day) + 17 * 3600000, early: [key(early), year(early), year(z)], late: [key(late), year(a), year(late)] };
    }
    return null;
  });
  await first.page.close();
  assert(found, 'no day has a song with nights on record on both sides of its own');
  for (const [side, edge] of [['early', 0], ['late', 100]]) {
    const [key, ...years] = found[side];
    const ctx = await b.newContext(PHONE);
    await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify({ days: { [found.day]: { h: 0, g: [], r: '', night: key, right: false } } })]);
    const { page, log } = await open(ctx, { at: found.noon });
    const t = await today(page);
    await listen(page, 1);
    await name(page, { i: t.song, title: t.title });
    const look = await page.evaluate(() => {
      const card = document.querySelector('.nj-card').getBoundingClientRect(), mark = (q) => document.querySelector(`.nj-axis ${q}`);
      const inside = (q) => { const x = mark(q).getBoundingClientRect(); return x.width > 0 && x.left >= card.left && x.right <= card.right; };
      return { call: inside('.nj-at-call'), tape: inside('.nj-at-tape'), at: parseFloat(mark('.nj-at-call').style.left), tapeAt: parseFloat(mark('.nj-at-tape').style.left),
        years: ['first', 'last'].map((x) => document.querySelector(`.nj-ends > span:${x}-child`).textContent), wide: document.documentElement.scrollWidth - innerWidth };
    });
    assert(look.call && look.tape && look.at === edge && look.tapeAt > 0 && look.tapeAt < 100 && look.wide <= 0, `${side}: ${JSON.stringify({ call: look.call, tape: look.tape, at: look.at, wide: look.wide })}`);
    assert(look.years.join() === years.join(), `${side}: the end years do not match the range`);
    assert(!log.errors.length, log.errors.slice(0, 3).join('; '));
    await ctx.close();
  }
});

await r.check('NJ38', 'A double press at the foot of the screen, on No night guess or on a night, only asks: the day stays open until a later press on the bar', async () => {
  const BAR = '.nj-ncall', LAST = '.nj-night:last-child';
  let under = 0;
  for (const size of [PHONE, { ...PHONE, viewport: { width: 320, height: 568 } }, DESK]) {
    for (const target of ['.nj-nskip', LAST]) {
      const ctx = await b.newContext(size);
      const { page, log } = await open(ctx, { at: nightNoon });
      const t = await today(page), n = await nightsOf(page);
      await listen(page, 1);
      await name(page, { i: t.song, title: t.title });
      await page.click(`.nj-nyear[data-year="${byYear(n.all).sort(([, x], [, y]) => y.length - x.length)[0][0]}"]`);
      // The target's foot at the foot of the screen, then two presses on one point 250 ms apart.
      const at = await page.evaluate((q) => {
        const x = document.querySelector(q);
        scrollBy({ top: x.getBoundingClientRect().bottom - innerHeight, behavior: 'instant' });
        const { left, bottom } = x.getBoundingClientRect();
        return { x: left + 40, y: Math.min(bottom, innerHeight) - 30 };
      }, target);
      const press = () => (size.hasTouch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
      await press();
      assert((await nightState(page)).bar, `${size.viewport.width} px, ${target}: the first press asked nothing`);
      if (await page.evaluate(([p, q]) => !!document.elementFromPoint(p.x, p.y)?.closest(q), [at, BAR])) under++;
      await sleep(250);
      await press();
      await sleep(50);
      const g = await kept(page);
      assert(!g.skip && !g.night && !(await state(page)).over, `${size.viewport.width} px, ${target}: a double press ended the day`);
      if (!(await nightState(page)).bar) await page.click(target);
      await page.click(BAR);
      await sleep(50);
      assert((await state(page)).over && !log.errors.length, `${size.viewport.width} px, ${target}: a later press did not settle it ${log.errors.slice(0, 2).join('; ')}`);
      await ctx.close();
    }
  }
  assert(under > 0, 'the commit button never opened under the press, so nothing was tried');
  return `${under} of 6 opened under the press`;
});

await r.check('NJ39', 'The home tile says a new game to a stranger, today’s waiting with its streak, then the score and the time to the next, from this browser alone, and moves on at midnight', async () => {
  const won = (secs, more = {}) => ({ h: secs, g: [[secs, 'A song']], r: 'won', ...more });
  const tile = (page) => page.evaluate(() => [...document.querySelectorAll('a.tile[data-id="name-that-jam"] :is(.tile-badge,.tile-does)')].map((n) => n.textContent).join(' | '));
  const at = Date.UTC(2026, 11, 26, 23, 48), DOES = 'Name the song from seconds of tape, daily.';   // 18:48 at home
  const before = { 11: won(1), 12: won(2), 13: won(4), 14: won(1) };
  const seen = [];
  for (const [days, want] of [[null, `New game each day | ${DOES}`], [before, `Today’s is up · streak 4 | ${DOES}`],
    [{ ...before, 15: won(8, { night: '2003-04-03', right: true }) }, 'Done · 7 of 10 | Next jam in 5h 12min']]) {
    for (const size of [PHONE, DESK]) {
      const ctx = await b.newContext({ ...size, timezoneId: 'America/New_York' });
      if (days) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ days })]);
      const { page, log } = await open(ctx, { home: true, at });
      const got = await tile(page);
      assert(got === want, `${got}, not ${want}`);
      const wide = await page.evaluate(() => { const t = document.querySelector('a.tile[data-id="name-that-jam"]'); return [document.documentElement.scrollWidth - innerWidth, t.scrollWidth - t.clientWidth]; });
      assert(wide.every((x) => x <= 0), 'spills over: ' + wide);
      assert(!log.requests.some((u) => /game\/jam/.test(u)) && !log.errors.length, 'the home screen asked for the jam');
      if (days && days[15]) {
        await page.clock.setFixedTime(at + 6 * 3600_000);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        assert(await tile(page) === `Today’s is up · streak 5 | ${DOES}`, 'after midnight: ' + await tile(page));
        await page.click('a.tile[data-id="name-that-jam"]');
        await page.waitForFunction(() => window.__hub.active() === 'name-that-jam');
        assert((await page.textContent('.mod-head .how')) === DOES, 'the page’s own line took the tile’s');
      }
      seen.push(got);
      await ctx.close();
    }
  }
  return seen.filter((_, i) => i % 2 === 0).join('; ');
});

await desk.close();
await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
