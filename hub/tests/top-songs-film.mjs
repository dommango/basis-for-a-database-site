// Acceptance checks for the film in Top songs over the years: A7-film and TF1 to TF16, on the real archive (the
// fixture archive has no story to tell, so the view offers no film there and this suite is not part of test:fixture).
// Usage: node tests/top-songs-film.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:top-songs-film
//
// Nothing reaches the network: api.relisten.net answers with a recording built from the lengths this archive baked
// for the night asked about, and archive.org with silent clips (cracked-story.mjs mockTapes). Autoplay is relaxed in
// this browser so a tape asked for after the relisten answer arrives really plays.
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { mockTapes, rangeOf, PHONE, SHORT_PHONE, DESK, ARCHIVE, RELISTEN } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const VIEW = 'top-songs';
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const TAPE = [RELISTEN, ARCHIVE];
const SMALL = Object.freeze({ ...PHONE, viewport: { width: 320, height: 640 } });
const tapeAsks = (log) => log.requests.filter((u) => TAPE.some((re) => re.test(u)));
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:') && !u.startsWith('blob:') && !TAPE.some((re) => re.test(u)));

// A fresh page on the view. o.size: the window; o.tapes: how the tape hosts answer (mockTapes); o.reducedMotion.
async function open(o = {}) {
  const ctx = await b.newContext({ ...(o.size || DESK), deviceScaleFactor: 1, reducedMotion: o.reducedMotion || 'no-preference' });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push(q.url()));
  await mockTapes(page, o.tapes || {});
  await page.goto(base + '/#' + VIEW, { waitUntil: 'load' });
  await page.waitForFunction((id) => window.__hub && window.__hub.ready && window.__hub.active() === id, VIEW, { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  r.setPage(page);
  return { ctx, page, log };
}

const way = (page, name) => page.locator('#top-songs .tsf-way button', { hasText: name });
const film = (page) => page.evaluate(() => { const f = window.HUB.hub.instance('top-songs').film; return f ? f.state() : null; });
const seek = (page, t) => page.evaluate((x) => window.HUB.hub.instance('top-songs').film.seek(x), t);
const sounding = (s) => s.voices.filter((v) => !v.paused && v.gain > 0.01);
const text = (page, sel) => page.evaluate((q) => { const n = document.querySelector(q); return n ? n.textContent : null; }, sel);
const shown = (page, sel) => page.evaluate((q) => { const x = document.querySelector(q); return !!x && x.getClientRects().length > 0; }, sel);
// The cut on stage: each scene with its start and the starts of its lines.
const parts = (page) => page.evaluate(() => {
  const f = window.HUB.hub.instance('top-songs').film, cut = f.story.cuts[f.state().cut];
  return cut.parts.map((p) => ({ id: p.scene.id, t0: p.t0, dur: p.dur, lines: p.scene.lines.map((l, n) => ({ at: p.t0 + p.lay.lineAt[n], text: l.text })) }));
});
// The take the cut plays under second t: its voice's key, its night, where in the row the film should be (from the
// film's own start for it: its line in top-songs-film-starts.js, else the rule), and
// what the tape line says of it.
const takeAt = (page, t) => page.evaluate((x) => {
  const f = window.HUB.hub.instance('top-songs').film, cut = f.story.cuts[f.state().cut], run = window.__hub.view('top-songs').run;
  const n = cut.parts.findLastIndex((p) => p.t0 <= x), part = cut.parts[n], tape = part.tape;
  let g = n; while (cut.parts[g].carries) g--;
  if (!tape) return null;
  const start = window.HUB.topSongsFilmStart(run.shows[tape.show], window.__hub.ctx().data.songs[tape.song].title, tape.secs);
  const said = f.story.tapeSaid(part, f.story.moment(cut, x));
  return { key: `${tape.show}:${tape.k}:`, date: run.shows[tape.show].date, from: cut.parts[g].t0, pos: start + (x - cut.parts[g].t0),
    text: said.text, substitute: said.substitute, backups: tape.backups.map((k) => run.shows[k.show].date) };
}, t);
const upAt = (page, key, ms = 12000) => page.waitForFunction((k) => window.HUB.hub.instance('top-songs').film.state().voices.some((v) => v.key && v.key.startsWith(k) && !v.paused && v.gain > 0.85), key, { timeout: ms });
const until = (page, f, arg, ms = 8000) => page.waitForFunction(f, arg, { timeout: ms });
// The take with this key is the only tape that sounds: the one it crossed in over has faded right out.
const alone = (page, key) => until(page, (k) => { const on = window.HUB.hub.instance('top-songs').film.state().voices.filter((v) => !v.paused && v.gain > 0.01); return on.length === 1 && on[0].key.startsWith(k) && on[0].gain > 0.85; }, key);

await r.check('TF1', 'The view offers the film three ways, with the real lengths, and nothing of it is on the page before a press', async () => {
  const { ctx, page } = await open();
  const story = await page.evaluate(() => { const f = window.HUB.hub.instance('top-songs').film; return f ? { full: f.story.cuts.full.total, short: f.story.cuts.short.total, scenes: f.story.cuts.full.parts.length } : null; });
  assert(story, 'this archive has no story, so there is no film to check: build from the real archive');
  assert(story.full === 177 && story.short === 60 && story.scenes === 10, 'the cuts are ' + JSON.stringify(story));
  const go = (await way(page, 'Watch the story').textContent()).replace(/\s+/g, ' ');
  assert(/Watch the story\s*2 min 57 s · with sound/.test(go), 'the main button reads: ' + go);
  assert(await way(page, 'Watch without sound').isVisible() && await way(page, 'The 1-minute cut').isVisible(), 'a way in is missing');
  assert(!(await shown(page, '.tsf')), 'the stage is on the page before a press');
  assert((await film(page)).on === false, 'the film is on before a press');
  await ctx.close();
  return go;
});

await r.check('A7-film', 'Watched without sound the film asks no tape host for anything; with sound, only after the press, and only api.relisten.net and archive.org', async () => {
  const quiet = await open();
  await way(quiet.page, 'Watch without sound').click();
  for (const p of await parts(quiet.page)) { await seek(quiet.page, p.t0 + p.dur / 2); await sleep(120); }
  const s = await film(quiet.page);
  assert(s.on && !s.sound, 'the film is not playing silent: ' + JSON.stringify({ on: s.on, sound: s.sound }));
  assert(!tapeAsks(quiet.log).length, 'a tape host was asked without sound: ' + tapeAsks(quiet.log)[0]);
  assert(!(await shown(quiet.page, '.tsf-tape b')), 'a tape line shows without sound');
  assert(!outside(quiet.log).length, 'unexpected: ' + outside(quiet.log).join(', '));
  assert(!quiet.log.errors.length, quiet.log.errors.slice(0, 2).join('; '));
  await quiet.ctx.close();

  const loud = await open();
  assert(!tapeAsks(loud.log).length, 'a tape host was asked before the press');
  await way(loud.page, 'Watch the story').click();
  const take = await takeAt(loud.page, 0);
  await upAt(loud.page, take.key);
  const asked = loud.log.requests.filter((u) => RELISTEN.test(u));
  assert(asked[0] === 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/' + take.date, 'asked relisten for ' + asked.join(', '));
  assert(loud.log.requests.some((u) => ARCHIVE.test(u)), 'no archive.org tape was asked for');
  assert(!outside(loud.log).length, 'unexpected: ' + outside(loud.log).join(', '));
  assert(!loud.log.errors.length, loud.log.errors.slice(0, 2).join('; '));
  await loud.ctx.close();
  return `silent: 0 tape requests over 10 scenes; with sound: relisten asked for ${take.date} after the press`;
});

await r.check('TF2', 'With sound the first tape sounds from its start point, and a take that is not the night’s own says what is missing first', async () => {
  const { ctx, page } = await open();
  await way(page, 'Watch the story').click();
  const take = await takeAt(page, 0);
  await upAt(page, take.key);
  const s = await film(page), v = sounding(s).find((x) => x.key.startsWith(take.key));
  assert(!s.waiting && s.playing, 'the film did not start once its tape sounded');
  assert(Math.abs(v.pos - (take.pos + s.t)) < 4, `the tape is at ${v.pos.toFixed(1)} s of its row, the film wants ${(take.pos + s.t).toFixed(1)}`);
  const line = await text(page, '.tsf-tape'), head = await text(page, '.tsf-tape b');
  assert(head.includes(take.date), 'the tape line does not name the night: ' + head);
  assert(take.substitute, 'the first scene’s tape is the night’s own in this archive: this check needs a substitute');
  assert(line.includes(take.text) && !/substitute/i.test(line), `the line reads "${line}", wanted "${take.text}"`);
  assert(!/Tonight/.test(line), 'a substitute is called tonight’s tape');
  await ctx.close();
  return line;
});

await r.check('TF3', 'The film waits for a slow first tape four seconds at most, then plays on and says the tape is slow; the sound joins when it lands', async () => {
  const { ctx, page } = await open({ tapes: { delay: 3000 } });
  await way(page, 'Watch the story').click();
  await sleep(1500);
  const held = await film(page);
  assert(held.waiting && held.t === 0, 'the film did not wait for its tape: ' + JSON.stringify({ waiting: held.waiting, t: held.t }));
  assert((await text(page, '.tsf-tape')) === 'Finding the tape…', 'the line while waiting: ' + await text(page, '.tsf-tape'));
  await until(page, () => { const s = window.HUB.hub.instance('top-songs').film.state(); return !s.waiting && s.t > 0.2; }, null, 5000);
  const going = await film(page);
  assert(!sounding(going).length, 'this check needs the tape still on its way when the film starts');
  assert(/^The tape is slow\./.test(await text(page, '.tsf-tape')), 'the line once started: ' + await text(page, '.tsf-tape'));
  const take = await takeAt(page, 0);
  await upAt(page, take.key, 15000);
  const s = await film(page), v = sounding(s).find((x) => x.key.startsWith(take.key));
  assert(Math.abs(v.pos - (take.pos + s.t)) < 6, `the late tape came in at ${v.pos.toFixed(1)} s, the film is at ${(take.pos + s.t).toFixed(1)}`);
  await ctx.close();
  return `started at ${held.t} after the wait; the tape joined at film second ${s.t.toFixed(1)}`;
});

await r.check('TF4', 'A tape that will not come gives way to the song’s other takes, then the film plays silent and says so; Sound pressed twice asks again', async () => {
  const { ctx, page, log } = await open({ tapes: { relisten: false } });
  await way(page, 'Watch the story').click();
  await until(page, () => /could not be reached/.test(document.querySelector('.tsf-tape').textContent));
  const take = await takeAt(page, 0), asked = log.requests.filter((u) => RELISTEN.test(u)).map((u) => u.split('/').pop());
  assert(JSON.stringify(asked.slice(0, 1 + take.backups.length)) === JSON.stringify([take.date, ...take.backups]), `asked for ${asked.join(', ')}, wanted ${[take.date, ...take.backups].join(', ')}`);
  await until(page, () => window.HUB.hub.instance('top-songs').film.state().t > 0.3);
  const s = await film(page);
  assert(s.playing && !s.waiting && !sounding(s).length, 'the film did not play on silent');
  const before = log.requests.filter((u) => RELISTEN.test(u)).length;
  await page.locator('.tsf-sound').click();
  await page.locator('.tsf-sound').click();
  for (let n = 0; n < 40 && log.requests.filter((u) => RELISTEN.test(u)).length === before; n++) await sleep(50);
  assert(log.requests.filter((u) => RELISTEN.test(u)).length > before, 'Sound pressed twice sent no new request');
  assert(!log.errors.filter((e) => !/404/.test(e)).length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `tried ${asked.slice(0, 1 + take.backups.length).join(', ')}, then silent`;
});

await r.check('TF5', 'No word with a hyphen in it (I-Man, a date) is ever broken across two lines, at any scene, on a small phone, a phone or a desk', async () => {
  const seen = [];
  for (const size of [SMALL, PHONE, DESK]) {
    const { ctx, page } = await open({ size });
    await way(page, 'Watch without sound').click();
    for (const p of await parts(page)) {
      for (const l of p.lines) {
        await seek(page, l.at + 0.05);
        const got = await page.evaluate(() => {
          const line = document.querySelector('.tsf-line'), words = [...document.querySelectorAll('.tsf .tsf-nb')];
          return { line: line.textContent, kept: [...line.querySelectorAll('.tsf-nb')].map((w) => w.textContent),
            broken: words.filter((w) => w.getClientRects().length !== 1 || getComputedStyle(w).whiteSpace !== 'nowrap').map((w) => w.textContent),
            wide: document.documentElement.scrollWidth > innerWidth };
        });
        assert(got.line === l.text, `at ${l.at.toFixed(1)} s the line reads "${got.line}", wanted "${l.text}"`);
        const hyphened = got.line.match(/\S*-\S*/g) || [];
        assert(JSON.stringify(got.kept) === JSON.stringify(hyphened), `${size.viewport.width} px, "${got.line}": kept whole ${JSON.stringify(got.kept)}, has ${JSON.stringify(hyphened)}`);
        assert(!got.broken.length, `${size.viewport.width} px, ${p.id}: broken across lines: ${got.broken.join(', ')}`);
        assert(!got.wide, `${size.viewport.width} px, ${p.id}: the page is wider than the window`);
        seen.push(...got.kept);
      }
    }
    await ctx.close();
  }
  const name = seen.filter((w) => /^I-Man\b/.test(w)).length;
  assert(name > 0, 'no line names I-Man: this check has nothing to stand on');
  return `${seen.length} hyphenated words over 3 widths, I-Man ${name} times, none broken`;
});

await r.check('TF6', 'With sound on a small phone the tape line keeps its hyphenated words whole too, and the stage fits the window', async () => {
  const { ctx, page } = await open({ size: SMALL });
  await way(page, 'Watch the story').click();
  const finish = (await parts(page)).find((p) => p.id === 'finish');
  await seek(page, finish.t0 + 1);
  const take = await takeAt(page, finish.t0 + 1);
  await upAt(page, take.key);
  await until(page, (d) => (document.querySelector('.tsf-tape b') || {}).textContent?.includes(d), take.date);
  const got = await page.evaluate(() => ({ head: document.querySelector('.tsf-tape b').textContent,
    broken: [...document.querySelectorAll('.tsf-tape .tsf-nb')].filter((w) => w.getClientRects().length !== 1).map((w) => w.textContent),
    ctl: document.querySelector('.tsf-ctl').getBoundingClientRect().bottom, stage: document.querySelector('.tsf').getBoundingClientRect().bottom, h: innerHeight,
    wide: document.documentElement.scrollWidth > innerWidth }));
  assert(/I-Man/.test(got.head), 'the finish does not play I-Man: ' + got.head);
  assert(!got.broken.length, 'broken across lines in the tape line: ' + got.broken.join(', '));
  assert(!got.wide, 'the page is wider than the window');
  await ctx.close();
  return got.head;
});

await r.check('TF7', 'The feedback button is never over the film’s controls: it is put away while the stage is on, on a phone and a desk, and comes back after', async () => {
  for (const size of [PHONE, SHORT_PHONE, DESK]) {
    const { ctx, page } = await open({ size });
    assert(await shown(page, '.fb-open'), 'this check needs the feedback button on the page');
    await way(page, 'Watch without sound').click();
    await until(page, () => window.HUB.hub.instance('top-songs').film.state().on);
    assert(!(await shown(page, '.fb-open')), `${size.viewport.width}×${size.viewport.height}: the feedback button shows over the film`);
    const box = await page.evaluate(() => {
      const c = document.querySelector('.tsf-ctl').getBoundingClientRect(), hit = (b) => { const q = b.getBoundingClientRect(); return document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); };
      return { bottom: c.bottom, h: innerHeight, covered: [...document.querySelectorAll('.tsf-ctl button, .tsf-tools button')].filter((x) => !x.contains(hit(x))).map((x) => x.getAttribute('aria-label') || x.textContent) };
    });
    assert(!box.covered.length, `${size.viewport.width}×${size.viewport.height}: something lies over ${box.covered.join(', ')}`);
    await page.locator('.tsf-exit').click();
    assert(await shown(page, '.fb-open'), 'the feedback button did not come back after the film');
    await ctx.close();
  }
  return 'hidden while the stage is on at 390×844, 390×664 and 1280×900; every control can be pressed';
});

await r.check('TF8', 'A jump puts up the new scene’s line at once and the tape follows the film to that second', async () => {
  const { ctx, page } = await open();
  await way(page, 'Watch the story').click();
  await upAt(page, (await takeAt(page, 0)).key);
  const all = await parts(page), scene = all.find((p) => p.id === 'chase');
  await page.locator(`.tsf-seg[data-part="${all.indexOf(scene)}"]`).click();
  const s = await film(page);
  assert(s.scene === 'chase' && Math.abs(s.t - scene.t0) < 0.6, `the bar took the film to ${s.scene} at ${s.t.toFixed(1)}`);
  assert((await text(page, '.tsf-line')) === scene.lines[0].text, 'the line after the jump: ' + await text(page, '.tsf-line'));
  const take = await takeAt(page, scene.t0);
  await upAt(page, take.key);
  await alone(page, take.key);
  const now = await film(page), v = sounding(now).find((x) => x.key.startsWith(take.key)), want = (await takeAt(page, now.t)).pos;
  assert(Math.abs(v.pos - want) < 4, `after the jump the tape is at ${v.pos.toFixed(1)} s of its row, the film wants ${want.toFixed(1)}`);
  assert((await text(page, '.tsf-tape b')).includes(take.date), 'the tape line did not follow: ' + await text(page, '.tsf-tape'));
  await ctx.close();
  return `to ${scene.id}: ${take.date} at ${v.pos.toFixed(0)} s`;
});

await r.check('TF9', 'The finish is one take: it plays on into the scene after it without a new tape, and its held nights without a tape say so', async () => {
  const { ctx, page, log } = await open();
  await way(page, 'Watch the story').click();
  const all = await parts(page), finish = all.find((p) => p.id === 'finish'), since = all.find((p) => p.id === 'since');
  await seek(page, since.t0 - 2.5);
  const take = await takeAt(page, since.t0 - 2.5);
  await upAt(page, take.key);
  await alone(page, take.key);
  const before = await film(page), key = sounding(before)[0].key, asks = tapeAsks(log).length;
  assert((await takeAt(page, finish.t0)).key === take.key && (await takeAt(page, since.t0 + 1)).key === take.key, 'the finish and the scene after it are on different tapes');
  assert(/^No tape of /.test(take.text) && (await text(page, '.tsf-tape')).includes(take.text), `the held night reads "${await text(page, '.tsf-tape')}", wanted "${take.text}"`);
  await until(page, () => window.HUB.hub.instance('top-songs').film.state().scene === 'since', null, 6000);
  await sleep(800);
  const after = await film(page), on = sounding(after);
  assert(on.length === 1 && on[0].key === key && on[0].gain > 0.85, 'the take did not play on across the scenes: ' + JSON.stringify(on.map((v) => [v.key, v.gain])));
  assert(on[0].pos > sounding(before)[0].pos, 'the take started again');
  assert((await text(page, '.tsf-tape')).includes('The tape carries on: '), 'the line in the scene after: ' + await text(page, '.tsf-tape'));
  const more = log.requests.filter((u) => RELISTEN.test(u)).length;
  await ctx.close();
  return `${take.date} from ${finish.id} into ${since.id}, ${tapeAsks(log).length - asks} more tape requests (${more} relisten lookups in all)`;
});

await r.check('TF10', 'With motion off the film still plays: each line is one still, held while the line is up', async () => {
  const { ctx, page } = await open({ reducedMotion: 'reduce' });
  await way(page, 'Watch without sound').click();
  const finish = (await parts(page)).find((p) => p.id === 'finish'), [a, bLine] = [finish.lines[2], finish.lines[3]];
  await seek(page, a.at + 0.1);
  const first = await film(page);
  assert(first.still, 'the film is not in stills with motion off');
  assert(/still 3 of 6/.test(await text(page, '.tsf-chap')), 'the scene label: ' + await text(page, '.tsf-chap'));
  await sleep(1200);
  const held = await film(page);
  assert(held.t > first.t + 0.8, `the film does not run with motion off: ${first.t.toFixed(2)} → ${held.t.toFixed(2)}`);
  assert(held.date === first.date && held.line === a.text, `the still moved: ${first.date} → ${held.date}`);
  await seek(page, bLine.at - 0.6);
  await until(page, (t) => document.querySelector('.tsf-line').textContent === t, bLine.text, 4000);
  const next = await film(page);
  assert(next.date !== first.date, 'the next line is the same still');
  assert(/still 4 of 6/.test(await text(page, '.tsf-chap')), 'the scene label: ' + await text(page, '.tsf-chap'));
  await ctx.close();
  return `${first.date} held ${(held.t - first.t).toFixed(1)} s, then ${next.date}`;
});

await r.check('TF11', 'Pause holds the film and its tape; the keys play and pause, step a line, start again and leave', async () => {
  const { ctx, page } = await open();
  await way(page, 'Watch the story').click();
  const take = await takeAt(page, 0);
  await upAt(page, take.key);
  await page.locator('.tsf-main').click();
  await sleep(600);
  const held = await film(page);
  await sleep(700);
  const still = await film(page);
  assert(!still.playing && Math.abs(still.t - held.t) < 0.01, `the film moved while paused: ${held.t} → ${still.t}`);
  assert(!sounding(still).length, 'the tape sounds while paused');
  await page.locator('.tsf-main').click();
  await upAt(page, take.key);
  const back = await film(page), v = sounding(back)[0], want = (await takeAt(page, back.t)).pos;
  assert(back.playing && back.t >= held.t, 'play did not pick the film up');
  assert(Math.abs(v.pos - want) < 4, `after the pause the tape is at ${v.pos.toFixed(1)}, the film wants ${want.toFixed(1)}`);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Space');
  assert(!(await film(page)).playing, 'space did not pause');
  const lines = (await parts(page))[0].lines;
  await page.keyboard.press('ArrowRight');
  assert((await text(page, '.tsf-line')) === lines[1].text, 'right did not go on a line: ' + await text(page, '.tsf-line'));
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert((await text(page, '.tsf-line')) === lines[0].text, 'left did not go back a line: ' + await text(page, '.tsf-line'));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Home');
  assert((await film(page)).t < 0.1, 'Home did not start again');
  await page.keyboard.press('Escape');
  const off = await film(page);
  assert(!off.on && !(await shown(page, '.tsf')), 'Escape did not leave the film');
  await sleep(500);
  assert(!sounding(await film(page)).length, 'the tape sounds after the film was left');
  await ctx.close();
  return `paused at ${held.t.toFixed(1)} s; space, arrows, Home and Escape`;
});

await r.check('TF12', 'To the board leaves the board standing after the show the film had reached', async () => {
  const { ctx, page } = await open();
  await way(page, 'Watch without sound').click();
  const scramble = (await parts(page)).find((p) => p.id === 'scramble');
  await seek(page, scramble.t0 + scramble.dur - 0.4);
  await page.locator('.tsf-main').click();
  const s = await film(page);
  await page.locator('.tsf-exit').click();
  assert(!(await shown(page, '.tsf')), 'the stage is still up');
  assert((await text(page, '#top-songs .rot-date')) === s.date, `the board stands after ${await text(page, '#top-songs .rot-date')}, the film was on ${s.date}`);
  assert(await page.evaluate(() => document.activeElement.classList.contains('tsf-go')), 'the focus did not go back to the way in');
  assert((await way(page, 'Watch the story').count()) === 1, 'the main button changed though the film was not watched to its end');
  await ctx.close();
  return `left on ${s.date}`;
});

await r.check('TF13', 'At its end the film’s tape fades out and the player bar is left as it was; the board is back on the last show and the button reads Watch it again', async () => {
  const { ctx, page } = await open();
  const held = await page.evaluate(() => { const s = window.__hub.view('top-songs').run.shows.find((x) => x.source); window.HUB.player.play(s, 0, 0); return s.date; });
  await until(page, () => window.HUB.player.state().playing, null, 10000);
  await way(page, 'Watch the story').click();
  const s0 = await film(page), take = await takeAt(page, s0.total - 4);
  await seek(page, s0.total - 4);
  await upAt(page, take.key);
  await until(page, () => !window.HUB.hub.instance('top-songs').film.state().on, null, 9000);
  assert(take.date !== held, 'this check needs the bar on another night than the film’s last tape');
  await sleep(1600);
  const bar = await page.evaluate(() => { const p = window.HUB.player.state(), v = window.__hub.view('top-songs'); return { date: p.show && p.show.date, playing: p.playing, last: v.run.shows[v.run.last].date }; });
  assert(bar.date === held && !bar.playing, `the bar holds ${bar.date}${bar.playing ? ', playing' : ''}; before the film it held ${held}`);
  assert((await text(page, '#top-songs .rot-date')) === bar.last, 'the board is not on the last show');
  assert((await way(page, 'Watch it again').count()) === 1, 'the button does not read Watch it again');
  assert(!sounding(await film(page)).length, 'the film’s tape still sounds after its end');
  const fb = await page.evaluate(() => { const f = document.querySelector('.fb-open').getBoundingClientRect(), p = document.querySelector('.pb').getBoundingClientRect(); return f.bottom <= p.top; });
  assert(fb, 'the feedback button sits on the player bar');
  await ctx.close();
  return `${take.date} faded out; the bar still holds ${bar.date}, paused`;
});

await r.check('TF14', 'The one-minute cut is the race for first in five scenes; the Sound button turns the tapes on and off mid-film, and the bar’s tape stops the film’s', async () => {
  const { ctx, page, log } = await open({ size: PHONE });
  await way(page, 'The 1-minute cut').click();
  const s = await film(page), ids = (await parts(page)).map((p) => p.id);
  assert(s.cut === 'short' && s.total === 60, 'the cut is ' + s.cut + ', ' + s.total + ' s');
  assert(JSON.stringify(ids) === JSON.stringify(['climb', 'scramble', 'chase', 'finish', 'since']), 'its scenes: ' + ids.join(', '));
  assert((await page.locator('.tsf-seg').count()) === 5 && /\/ 1:00$/.test(await text(page, '.tsf-time')), 'the bar and clock: ' + await text(page, '.tsf-time'));
  const take = await takeAt(page, 1);
  await upAt(page, take.key);
  await page.locator('.tsf-sound').click();
  await sleep(700);
  const quiet = await film(page), asks = tapeAsks(log).length;
  assert(!quiet.sound && !sounding(quiet).length && quiet.playing, 'Sound did not turn the tapes off and leave the film playing');
  assert((await page.locator('.tsf-sound').getAttribute('aria-pressed')) === 'false' && !(await shown(page, '.tsf-tape b')), 'the button or the tape line still says sound');
  await seek(page, 20);
  await sleep(500);
  assert(tapeAsks(log).length === asks, 'a tape was asked for with the sound off');
  await page.locator('.tsf-sound').click();
  const again = await takeAt(page, 20);
  await upAt(page, again.key);
  await page.evaluate(() => { const v = window.__hub.view('top-songs'); window.HUB.player.play(v.run.shows[v.run.last], 0, 0); });
  await sleep(700);
  const under = await film(page);
  assert(!under.sound && !sounding(under).length && under.on, 'the film’s tape played on under the player bar');
  await ctx.close();
  return `${ids.join(', ')}; sound off, on (${again.date}), then the bar took over`;
});

await r.check('TF15', 'On a wide window no scene name under the bar is cut short or runs into another, and the scene on stage is always named', async () => {
  const seen = [];
  for (const width of [900, 1280]) {
    const { ctx, page } = await open({ size: { viewport: { width, height: 800 } } });
    for (const name of ['Watch the story', 'The 1-minute cut']) {
      await way(page, name).click();
      const all = await parts(page);
      for (const [at, p] of all.entries()) {
        await seek(page, p.t0 + 0.2);
        await sleep(250);
        const names = await page.evaluate(() => {
          const row = document.querySelector('.tsf-labels').getBoundingClientRect();
          return [...document.querySelectorAll('.tsf-labels span')].map((s) => {
            const style = getComputedStyle(s), range = document.createRange();
            range.selectNodeContents(s);
            const ink = range.getBoundingClientRect(), box = s.getBoundingClientRect();
            return { text: s.textContent, shown: style.visibility !== 'hidden', l: ink.left, r: ink.right, inRow: ink.left >= row.left - 0.5 && ink.right <= row.right + 0.5,
              clipped: style.overflow !== 'visible' && ink.width > box.width + 0.5 };
          });
        });
        const shown = names.filter((x) => x.shown).sort((a, c) => a.l - c.l), where = `${width}px, ${name}, scene ${at + 1}`;
        assert(names[at].shown, `${where}: the scene on stage is not named`);
        assert(names.length === all.length && names[at].text.length > 3 && !/…|\.\.\.$/.test(names[at].text), `${where}: the name reads "${names[at].text}"`);
        const cut = shown.find((x) => x.clipped || !x.inRow);
        assert(!cut, `${where}: "${cut && cut.text}" is cut short`);
        const hit = shown.find((x, k) => k && x.l < shown[k - 1].r + 2);
        assert(!hit, `${where}: "${hit && hit.text}" runs into the name before it`);
        seen.push(shown.length);
      }
      await page.locator('.tsf-exit').click();
    }
    await ctx.close();
  }
  return `${seen.length} scenes at two widths; ${Math.min(...seen)} to ${Math.max(...seen)} names shown at a time, each whole`;
});

await r.check('TF16', 'A take plays on with no silence inside it while archive.org takes 7 s to send each stretch after the first', async () => {
  const { ctx, page, log } = await open();
  let ranges = 0;
  await page.route(ARCHIVE, async (route) => {
    if (rangeOf(route.request()) && ++ranges > 1) await sleep(7000);
    return route.fallback().catch(() => {});
  });
  await way(page, 'Watch without sound').click();
  const finish = (await parts(page)).find((p) => p.id === 'finish');
  await seek(page, finish.t0 + 0.5);
  await page.locator('.tsf-sound').click();
  const take = await takeAt(page, finish.t0 + 0.5);
  await upAt(page, take.key);
  // Every 50 ms for 27 s, past the end of two stretches: where the take stands. A sample that has not moved on is quiet.
  const run = await page.evaluate(([k, span]) => new Promise((done) => {
    const out = [], t0 = performance.now(), f = window.HUB.hub.instance('top-songs').film;
    const tick = () => {
      const x = f.state().voices.find((v) => v.key && v.key.startsWith(k)), t = performance.now() - t0;
      out.push({ t, pos: x && !x.paused && x.gain > 0.85 ? x.pos : -1 });
      if (t < span) setTimeout(tick, 50); else done(out);
    };
    tick();
  }), [take.key, 27000]);
  let gap = 0, longest = 0;
  for (let i = 1; i < run.length; i++) {
    gap = run[i].pos > run[i - 1].pos ? 0 : gap + run[i].t - run[i - 1].t;
    longest = Math.max(longest, gap);
  }
  const played = run.at(-1).pos - run[0].pos;
  assert(longest <= 500, `the take went quiet for ${Math.round(longest)} ms`);
  assert(played > 24, `the take played ${played.toFixed(1)} s in 27`);
  assert(ranges >= 3, `${ranges} stretches were asked for: this check needs the take to run on over two`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${take.date} played ${played.toFixed(1)} s over ${ranges} stretches, longest quiet ${Math.round(longest)} ms`;
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
