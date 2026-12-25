// Acceptance checks for Bisco Cracked's video, the reel cut from the story: BV1 to BV12.
// Usage: node tests/biscuits-cracked-film.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:biscuits-cracked-film
//
// Chromium records H.264 MP4 headless, so the video made here is real. Nothing reaches the network: the tape
// hosts are answered in the page (mockTapes), archive.org with a silent clip.
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { FANS, VIEW, openStory, story, mockTapes, RELISTEN, ARCHIVE } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser();
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:') && !u.startsWith('blob:'));
const TAPE = 'Your video is ready.', SILENT = 'Your video is ready. It is silent: the tape of your top night could not be added here.';
// Whether a made video’s bytes hold a sound track: an MP4 AAC or Opus sample entry, or WebM’s Opus codec id.
const hasSound = (page, id) => page.evaluate(async (v) => {
  const b = new Uint8Array(await window.__hub.view(v).film.made.blob.arrayBuffer()), s = new TextDecoder('latin1').decode(b);
  return /mp4a|Opus|A_OPUS/.test(s);
}, id);
const fan = (id) => FANS.find((f) => f.id === id);
const round500 = (ms) => Math.round(ms / 500) * 500;

// Put the Photograph on the stage, as a reader arrives at it.
const toPhotograph = async (page) => {
  const { ids } = await story(page);
  await page.evaluate(([v, i]) => window.HUB.hub.instance(v).player.show(i), [VIEW, ids.length - 1]);
};
// The film of the story on the page, made in the page as window.__ckFilm, with a canvas to draw it on.
const makeFilm = (page) => page.evaluate(async (id) => {
  const v = window.__hub.view(id), F = window.HUB.crackedFilm;
  await F.fonts();
  window.__ckFilm = F.film(v.k, v.F, v.ids, v.you);
  window.__ckCanvas = F.canvas();
  // A frame's pixels, hashed, so a frame can be compared without carrying its 8 MB out of the page.
  window.__ckHash = (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261;
    for (let i = 0; i < d.length; i += 7) h = Math.imul(h ^ d[i], 16777619);
    return h >>> 0;
  };
  const f = window.__ckFilm;
  return { total: f.total, each: f.each, segs: f.segs.map((s) => ({ kind: s.kind, ms: s.ms, id: s.id, set: s.set })) };
}, VIEW);

await r.check('BV1', 'The film runs ticket, every fact card in story order, a plate at each change of set, ticket; its length is the rule’s, for every sample fan', async () => {
  const out = [];
  for (const f of FANS) {
    const { ctx, page } = await openStory(b, base, f, { phone: true });
    const { ids } = await story(page);
    const film = await makeFilm(page);
    const SET = await page.evaluate(() => window.HUB.crackedCards.SET_OF);
    const facts = ids.filter((id) => id !== 'card'), n = facts.length;
    const each = Math.min(3000, Math.max(1500, round500(18000 / n)));
    const want = [{ kind: 'ticket', ms: 1000 }];
    facts.forEach((id, i) => {
      if (i && SET[facts[i - 1]] !== SET[id]) want.push({ kind: 'plate', ms: 500, set: SET[id] });
      want.push({ kind: 'card', ms: each, id });
    });
    want.push({ kind: 'ticket', ms: 3000 });
    const got = film.segs.map((s) => ({ kind: s.kind, ms: s.ms, ...(s.id ? { id: s.id } : {}), ...(s.kind === 'plate' ? { set: s.set } : {}) }));
    assert(JSON.stringify(got) === JSON.stringify(want), `fan ${f.id}: ${JSON.stringify(got)}`);
    const total = want.reduce((a, s) => a + s.ms, 0);
    assert(film.total === total && film.each === each, `fan ${f.id}: total ${film.total}, wanted ${total}`);
    assert(total >= 13000 && total <= 24000, `fan ${f.id}: a ${total} ms film`);
    out.push(`${f.id} ${n} cards ${(total / 1000).toFixed(1)} s`);
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BV2', 'Each frame is a pure function of time: the same t twice gives the same pixels, and the first and last frames are the story Photograph', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), { phone: true });
  await makeFilm(page);
  const got = await page.evaluate((id) => {
    const f = window.__ckFilm, { c, g } = window.__ckCanvas, H = window.__ckHash, v = window.__hub.view(id);
    const at = (t) => { f.draw(g, t); return H(c); };
    const mid = f.segs.find((s) => s.kind === 'card').from + 700;
    const a = at(mid), z = at(0), b2 = at(mid);
    const end = at(f.total);
    const photo = window.HUB.crackedFilm.canvas();
    window.HUB.crackedPhoto.drawPhotograph(photo.g, v.k, v.F, 'story');
    return { same: a === b2, differs: a !== z, first: z, last: end, photo: H(photo.c) };
  }, VIEW);
  assert(got.same && got.differs, 'the same t drew different frames: ' + JSON.stringify(got));
  assert(got.first === got.photo, 'the first frame is not the story Photograph');
  assert(got.last === got.photo, 'the last frame is not the story Photograph');
  await ctx.close();
});

await r.check('BV3', 'Every frame, at 250 ms steps, carries the credit on its two lines and draws nothing above 90u or below 583u', async () => {
  const out = [];
  for (const f of [fan('a'), fan('c')]) {
    const { ctx, page } = await openStory(b, base, f, { phone: true });
    await makeFilm(page);
    const bad = await page.evaluate(() => {
      const f = window.__ckFilm, { c, g } = window.__ckCanvas, PX = c.width / 390, W = c.width;
      const rows = (a, z) => g.getImageData(0, Math.round(a * PX), W, Math.round((z - a) * PX)).data;
      const plain = (d, bg) => { for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 6) return false; return true; };
      const inked = (a, z) => { const d = g.getImageData(Math.round(24 * PX), Math.round(a * PX), Math.round(200 * PX), Math.round((z - a) * PX)).data, bg = g.getImageData(2, Math.round(a * PX), 1, 1).data;
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) return true; return false; };
      const out = [];
      for (let t = 0; t <= f.total; t += 250) {
        g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore();
        f.draw(g, t);
        const bg = g.getImageData(2, 2, 1, 1).data;
        if (!plain(rows(0, 90), bg)) out.push(`${t}: drawn above 90u`);
        if (!plain(rows(584, 693), bg)) out.push(`${t}: drawn below 583u`);
        // The cut into the last ticket is a flash: it opens on white, so its first 250 ms are left out of this one.
        const flash = t >= f.segs[f.segs.length - 1].from && t < f.segs[f.segs.length - 1].from + 250;
        if (!flash && (!inked(521, 531) || !inked(534, 544))) out.push(`${t}: no credit`);
      }
      return out;
    });
    assert(!bad.length, `fan ${f.id}: ${bad.slice(0, 4).join('; ')}`);
    out.push(`fan ${f.id}`);
    await ctx.close();
  }
  return out.join(', ');
});

// Opened with MediaRecorder watched: every stream it records, and the type it was asked for.
function watchRecorder() {
  const Real = window.MediaRecorder;
  if (!Real) return;
  window.__ckRec = [];
  window.MediaRecorder = class extends Real {
    constructor(stream, o) { super(stream, o); window.__ckRec.push({ asked: o && o.mimeType, audio: stream.getAudioTracks().length, video: stream.getVideoTracks().length }); }
  };
  window.MediaRecorder.isTypeSupported = (t) => Real.isTypeSupported(t);
}

let recorded = null;   // BV4's video, which BV8 reads

await r.check('BV4', 'Make the video makes a 1080 by 1920 MP4 the length of the film, under 8 MB, and the box rests on its last frame', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('c'), { phone: true, init: watchRecorder });
  await mockTapes(page);
  await toPhotograph(page);
  const chip = page.locator('.ck-chip-film');
  assert(await chip.count() === 1, 'no Video chip on the Photograph');
  assert(await page.locator('.ck-chip[aria-pressed="true"]').getAttribute('data-shape') === 'story', 'the Photograph does not open on Story');
  await chip.click();
  assert(await page.locator('.ck-photo-box canvas.ck-film').count() === 1, 'the box does not show the film');
  const total = await page.evaluate((id) => { const v = window.__hub.view(id); return window.HUB.crackedFilm.film(v.k, v.F, v.ids, v.you).total; }, VIEW);
  const before = log.requests.length;
  await page.locator('.ck-film-make').click();
  await sleep(1500);
  const making = await page.locator('.ck-vid').innerText(), said = await page.locator('.ck-said').textContent();
  assert(/^(Getting the tape for your video|Recording your video · \d+ of 23 seconds)\n/.test(making) && !(await page.locator('.ck-film-make').count()), `while making the card says "${making}"`);
  assert(said === 'Making your video. Keep this page open.', `while making the card says "${said}"`);
  await page.waitForFunction((x) => document.querySelector('.ck-said').textContent === x, TAPE, { timeout: total + 20000 });
  const made = await page.evaluate((id) => new Promise((done) => {
    const m = window.__hub.view(id).film.made, url = URL.createObjectURL(m.blob), vid = document.createElement('video');
    vid.muted = true; vid.preload = 'metadata';
    vid.onloadedmetadata = () => {
      const finish = () => done({ type: m.type, blobType: m.blob.type, size: m.blob.size, w: vid.videoWidth, h: vid.videoHeight, secs: vid.duration, got: m.got });
      if (vid.duration !== Infinity) { finish(); return; }
      vid.ondurationchange = () => { if (vid.duration !== Infinity) finish(); };
      vid.currentTime = 1e6;
    };
    vid.onerror = () => done({ error: String(vid.error && vid.error.message) });
    vid.src = url;
  }), VIEW);
  assert(made.type === 'video/mp4' && made.blobType === 'video/mp4', 'made ' + JSON.stringify(made));
  assert(made.w === 1080 && made.h === 1920, `the video is ${made.w}x${made.h}`);
  assert(Math.abs(made.secs * 1000 - (total + 250)) < 500, `the video runs ${made.secs} s for a ${total + 250} ms film`);
  assert(made.size < 8 * 1024 * 1024, `the video is ${made.size} bytes`);
  const done = await page.locator('.ck-vid').innerText();
  assert(/^Your video is ready\n23 seconds, with sound: .+, \d{4}-\d\d-\d\d$/.test(done), `once made the card says "${done}"`);
  const btns = await page.locator('.ck-btns button').allTextContents();
  assert(JSON.stringify(btns) === '["Share the video","Save the video"]', 'after making: ' + JSON.stringify(btns));
  // The box rests on the film's last frame, the ticket.
  const rest = await page.evaluate(() => {
    const c = document.querySelector('.ck-photo-box canvas.ck-film'), F = window.HUB.crackedFilm, v = window.__hub.view('biscuits-cracked');
    const f = F.film(v.k, v.F, v.ids, v.you), ref = F.canvas();
    f.draw(ref.g, f.total);
    return !!c && c.toDataURL() === ref.c.toDataURL();
  });
  assert(rest, 'the box does not rest on the film’s last frame');
  made.asked = outside({ requests: log.requests.slice(before) });
  made.streams = await page.evaluate(() => window.__ckRec);
  made.sound = await hasSound(page, VIEW);
  made.top = await page.evaluate((id) => window.__hub.view(id).F.tape.show.date, VIEW);
  recorded = made;
  // Another shape brings the picture back; Video again shows the made video, not Make.
  await page.locator('.ck-chip[data-shape="square"]').click();
  assert(JSON.stringify(await page.locator('.ck-btns button').allTextContents()) === '["Save the picture","Share"]', 'the picture’s buttons did not come back');
  await chip.click();
  assert(JSON.stringify(await page.locator('.ck-btns button').allTextContents()) === '["Share the video","Save the video"]', 'Video again offers to make it again');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${(made.secs).toFixed(2)} s, ${(made.size / 1e6).toFixed(2)} MB, recorder said ${made.got}`;
});

await r.check('BV5', 'An MP4 the recorder makes as VP9 is thrown away: with only a bare video/mp4 offered and VP9 reported, the result is WebM', async () => {
  const { ctx, page } = await openStory(b, base, fan('c'), { phone: true, init: () => {
    const Real = window.MediaRecorder;
    window.MediaRecorder = class extends Real {
      constructor(stream, o) { super(stream, o && o.mimeType === 'video/mp4' ? { ...o, mimeType: 'video/webm;codecs=vp9' } : o); this.__asked = o && o.mimeType; }
      get mimeType() { return this.__asked === 'video/mp4' ? 'video/mp4;codecs=vp9' : super.mimeType; }
    };
    window.MediaRecorder.isTypeSupported = (t) => t === 'video/mp4' || t.startsWith('video/webm');
  } });
  const got = await page.evaluate(async () => {
    const F = window.HUB.crackedFilm, cv = F.canvas();
    cv.c.style.cssText = 'position:fixed;left:0;top:0;width:90px;height:160px';
    document.body.append(cv.c);
    const tiny = { total: 600, draw: (g, t) => { g.fillStyle = `rgb(${Math.round(t / 3) % 255},40,90)`; g.fillRect(0, 0, 390, 693); } };
    const out = await F.record(tiny, cv.c, cv.g);
    cv.c.remove();
    return { type: out.type, asked: out.asked, size: out.blob.size };
  });
  assert(got.type === 'video/webm' && got.asked.startsWith('video/webm') && got.size > 0, 'the step-down gave ' + JSON.stringify(got));
  await ctx.close();
  return got.asked;
});

await r.check('BV6', 'With no MediaRecorder there is no Video chip, and the picture still saves and shares', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { phone: true, init: () => { delete window.MediaRecorder; } });
  await toPhotograph(page);
  assert(await page.locator('.ck-chip-film').count() === 0, 'a Video chip with no recorder');
  const chips = await page.locator('.ck-chip').evaluateAll((xs) => xs.map((x) => x.dataset.shape));
  assert(JSON.stringify(chips) === '["story","feed","square","link"]', 'chips: ' + JSON.stringify(chips));
  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('.ck-save').click()]);
  assert(saved.suggestedFilename() === 'bisco-cracked-story.png', 'saved ' + saved.suggestedFilename());
  await page.evaluate(() => {
    window.__shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared.push(d.files[0].name); } });
  });
  await page.locator('.ck-share').click();
  await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 5000 });
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BV7', 'Share the video hands the sheet one file, bisco-cracked.mp4 of type video/mp4, with the picture’s title and text; without a sheet it downloads', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { phone: true });
  // A made video, as Make the video leaves it, so the check does not wait the length of a film.
  await page.evaluate((id) => {
    const blob = new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], { type: 'video/mp4' });
    window.__hub.view(id).film = { on: false, made: { blob, type: 'video/mp4' }, busy: false };
    window.__shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
      window.__shared.push({ n: d.files.length, name: d.files[0].name, type: d.files[0].type, title: d.title, text: d.text, url: d.url || null });
    } });
  }, VIEW);
  await toPhotograph(page);
  await page.locator('.ck-chip-film').click();
  await page.locator('.ck-film-share').click();
  await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 5000 });
  const s = await page.evaluate(() => window.__shared[0]);
  assert(s.n === 1 && s.name === 'bisco-cracked.mp4' && s.type === 'video/mp4', 'shared ' + JSON.stringify(s));
  assert(s.title === 'Bisco Cracked' && s.text === `Crack yours: ${base}/cracked` && !s.url, 'shared ' + JSON.stringify(s));
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined }); });
  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('.ck-film-share').click()]);
  assert(saved.suggestedFilename() === 'bisco-cracked.mp4', 'a desk saved ' + saved.suggestedFilename());
  const [kept] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('.ck-film-save').click()]);
  assert(kept.suggestedFilename() === 'bisco-cracked.mp4', 'Save the video saved ' + kept.suggestedFilename());
  assert((await page.locator('.ck-said').textContent()) === 'Video saved.', 'the card said ' + await page.locator('.ck-said').textContent());
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BV8', 'Making the video asks only api.relisten.net for the top night and archive.org for its tape, and the video carries the sound', async () => {
  assert(recorded, 'BV4 made no video');
  const relisten = recorded.asked.filter((u) => RELISTEN.test(u)), other = recorded.asked.filter((u) => !RELISTEN.test(u) && !ARCHIVE.test(u));
  assert(!other.length, 'making the video asked ' + other.join(', '));
  assert(relisten.length === 1 && relisten[0].endsWith('/' + recorded.top), 'asked relisten for ' + relisten.join(', '));
  assert(recorded.asked.some((u) => ARCHIVE.test(u)), 'no archive.org stream was asked for');
  const rec = recorded.streams;
  assert(rec.length >= 1 && rec.every((x) => x.audio === 1 && x.video === 1) && /^video\/mp4;codecs=avc1[^,]*,(mp4a|opus)/.test(rec[0].asked), 'recorded streams: ' + JSON.stringify(rec));
  assert(recorded.sound, 'the video holds no sound track');
  return `${recorded.top}, asked ${rec[0].asked}`;
});

await r.check('BV9', 'Under reduced motion the box holds the ticket still over the recording, and the words beside the logo count the progress', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('c'), { phone: true, reducedMotion: 'reduce' });
  await mockTapes(page);
  await toPhotograph(page);
  await page.locator('.ck-chip-film').click();
  await page.locator('.ck-film-make').click();
  await sleep(1200);
  const got = await page.evaluate(() => {
    const cs = [...document.querySelectorAll('.ck-photo-box canvas')];
    return { n: cs.length, top: cs.length ? cs[cs.length - 1].className : '', text: document.querySelector('.ck-vid').textContent };
  });
  assert(got.n === 2 && /ck-film-still/.test(got.top), 'under reduced motion the box shows ' + JSON.stringify(got));
  assert(/^(Getting the tape|Recording your video · \d+ of \d+ seconds)/.test(got.text), 'the card says ' + got.text);
  await ctx.close();
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
});

await r.check('BV10', 'The tape is the strongest take of each fan’s best rated night on tape, from its jam, up to 15 s and short of its last 15%', async () => {
  const out = [];
  for (const f of FANS) {
    const { ctx, page } = await openStory(b, base, f, { phone: true });
    await mockTapes(page);
    const got = await page.evaluate(async (id) => {
      const v = window.__hub.view(id), m = v.F.tape;
      if (!m) return { none: true, taped: v.F.nights.filter((s) => s.tracks.some((t) => t.tapeSecs) && s.source).length };
      const onTape = (s) => s.source && s.tracks.some((t) => t.tapeSecs);
      const best = v.F.nights.filter((s) => s.tracks.length && onTape(s)).sort((a, b) => (b.cal || 0) - (a.cal || 0) || a.i - b.i)[0];
      const rank = (t, k) => [t.allTimer ? 1 : 0, t.tapeSecs, -k];
      const takes = m.show.tracks.map((t, k) => ({ t, k })).filter(({ t }) => t.tapeSecs);
      const top = takes.reduce((a, x) => { const p = rank(x.t, x.k), q = rank(a.t, a.k); for (let n = 0; n < 3; n++) if (p[n] !== q[n]) return p[n] > q[n] ? x : a; return a; });
      const film = window.HUB.crackedFilm.film(v.k, v.F, v.ids, v.you), tape = window.HUB.crackedClip.open();
      const clip = await tape.load(m, film.room);
      tape.close();
      const secs = m.show.tracks[m.k].tapeSecs, from = secs * window.HUB.tapeJam(secs);
      return { date: m.show.date, best: best.date, k: m.k, top: top.k, cue: m.cue, secs, from, ms: clip && clip.ms, room: film.room, lines: clip && clip.lines };
    }, VIEW);
    await ctx.close();
    if (got.none) { assert(got.taped === 0, `fan ${f.id} has ${got.taped} nights on tape but no tape`); out.push(`${f.id} none`); continue; }
    assert(got.date === got.best && got.k === got.top && got.cue === 'jam', `fan ${f.id}: ${JSON.stringify(got)}`);
    assert(got.ms >= 3000 && got.ms <= 15000 && got.ms <= got.room, `fan ${f.id}: a ${got.ms} ms clip`);
    assert(got.from >= 0.15 * got.secs && got.from + got.ms / 1000 <= 0.85 * got.secs + 1e-6, `fan ${f.id}: ${got.from} s + ${got.ms} ms of ${got.secs} s`);
    assert(got.lines[0].startsWith(`${got.date} · `) && /^(\w+( and \w+)* tapes|Tapes) on archive\.org/.test(got.lines[1]), `fan ${f.id}: ${JSON.stringify(got.lines)}`);
    out.push(`${f.id} ${got.date} #${got.k} ${(got.ms / 1000).toFixed(1)} s`);
  }
  return out.join(', ');
});

await r.check('BV11', 'The tape’s credit shows under the data’s only while the tape sounds, and a frame without the tape has none', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), { phone: true });
  await makeFilm(page);
  const got = await page.evaluate(() => {
    const f = window.__ckFilm, { c, g } = window.__ckCanvas, PX = c.width / 390;
    const tape = { ms: 9000, lines: ['1999-12-31 · Somewhere, Philadelphia, PA', 'Audience tapes on archive.org · taped by Somebody'] };
    const inked = () => { const d = g.getImageData(Math.round(24 * PX), Math.round(550 * PX), Math.round(300 * PX), Math.round(26 * PX)).data, bg = g.getImageData(2, Math.round(550 * PX), 1, 1).data;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) return true; return false; };
    const at = (t, x) => { f.draw(g, t, x); return inked(); };
    return { during: at(1000 + 4000, tape), plain: at(1000 + 4000), after: at(1000 + 9500, tape) };
  });
  assert(got.during && !got.plain && !got.after, JSON.stringify(got));
  await ctx.close();
});

await r.check('BV12', 'A browser that will not record sound makes the silent video, and the card says it is silent', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('c'), { phone: true, init: () => {
    const Real = window.MediaRecorder;
    window.__ckRec = [];
    window.MediaRecorder = class extends Real { constructor(stream, o) { super(stream, o); window.__ckRec.push({ asked: o && o.mimeType, audio: stream.getAudioTracks().length }); } };
    window.MediaRecorder.isTypeSupported = (t) => !/mp4a|opus/.test(t) && Real.isTypeSupported(t);
  } });
  await mockTapes(page);
  await toPhotograph(page);
  await page.locator('.ck-chip-film').click();
  const total = await page.evaluate((id) => { const v = window.__hub.view(id); return window.HUB.crackedFilm.film(v.k, v.F, v.ids, v.you).total; }, VIEW);
  await page.locator('.ck-film-make').click();
  await page.waitForFunction((x) => document.querySelector('.ck-said').textContent === x, SILENT, { timeout: total + 20000 });
  const rec = await page.evaluate(() => window.__ckRec);
  assert(rec.length >= 1 && rec.every((x) => x.audio === 0), 'recorded streams: ' + JSON.stringify(rec));
  assert(!(await hasSound(page, VIEW)), 'the silent video holds a sound track');
  assert(JSON.stringify(await page.locator('.ck-btns button').allTextContents()) === '["Share the video","Save the video"]', 'no video to share');
  // No tape to be had, from the same press, is the same silent video.
  const none = await page.evaluate(async (id) => {
    const v = window.__hub.view(id), tape = window.HUB.crackedClip.open();
    const m = { ...v.F.tape, show: { ...v.F.tape.show, source: 'gone' } };
    const clip = await tape.load(m, 15000);
    tape.close();
    return clip;
  }, VIEW);
  assert(none === null, 'a night relisten does not hold gave a clip');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return rec[0].asked;
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
