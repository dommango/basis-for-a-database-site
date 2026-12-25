// Bisco Cracked's film: the story cut down to a video the reader can share. It is one canvas, the story
// shape of the share picture (390 x 693.33u at 1080 x 1920), and one pure function of time: draw(g, t) paints
// the frame t ms in, from the same faces the cards are built from, so the film can never say anything a card
// does not. It opens on the Photograph, runs every fact card with its drawing building, and ends on the
// Photograph. The credit is on every frame. Recording is the browser's own MediaRecorder on the canvas, in real
// time; nothing is uploaded. The film carries a tape: from the first card, up to 15 s of the reader's top night
// (HUB.crackedClip), with its credit under the data's while it sounds. That is the one time Make the video asks a
// host for anything: api.relisten.net and archive.org, once pressed. A browser that will not record sound, or a
// tape that will not come, gives the silent film, and the card says so. While it is made, the logo beside the
// words fills with the recording's own fraction, and it parts once the video is ready. AUDIO is the one switch.
(function () {
  const { el, clamp } = HUB;
  const { paint, boxOf, span } = HUB.crackedDraw;
  const { SHAPES, CREDIT, LINK, drawPhotograph } = HUB.crackedPhoto;
  const L = SHAPES.story, W = L.W, H = L.H, PX = L.px;
  const FPS = 30, BITS = 5000000;
  const AUDIO = true;   // a shared film carries a tape. Off, it is silent and asks no host for anything: see record().

  // What the recorder is asked for, in order. H.264 in MP4 plays everywhere a story is posted; a browser that
  // only writes WebM gets WebM. A bare video/mp4 is asked for last of the MP4s because Chromium answers it with VP9.
  const TYPES = Object.freeze(['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E028', 'video/mp4;codecs=avc1', 'video/mp4',
    'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']);
  // With sound, each type that names its codecs is asked for with AAC and then Opus (an MP4 Chromium writes); a type
  // that names none promises no sound, so it is asked for only silent.
  const SOUND = Object.freeze({ mp4: Object.freeze(['mp4a.40.2', 'opus']), webm: Object.freeze(['opus']) });
  const kindOf = (type) => (type.startsWith('video/mp4') ? 'mp4' : 'webm');
  const withSound = (type) => (type.includes('codecs=') ? SOUND[kindOf(type)].map((a) => `${type},${a}`) : []);
  const can = () => typeof MediaRecorder === 'function' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  // Every type this browser says it can record, best first: with sound, or silent.
  const types = (audio) => (can() ? TYPES.flatMap((x) => (audio ? withSound(x) : [x])).filter((x) => MediaRecorder.isTypeSupported(x)) : []);
  // An MP4 that is not H.264 will not play on a phone: such a recording is thrown away and the next type tried.
  const playable = (asked, got) => kindOf(asked) !== 'mp4' || !/codecs=/.test(got || '') || /avc1|h264/i.test(got);

  // The timeline, in ms. The fact cards share 18 s between them, each no shorter than 1.5 s and no longer than 3 s.
  const OPEN = 1000, PLATE = 500, END = 3000, FADE = 250, TAIL = 250, SHARE = 18000, MIN = 1500, MAX = 3000;
  const BUILD_IN = 100, REST = 600;   // within a card: the build starts 100 ms in and is whole 600 ms before the cut
  const ART = Object.freeze({ x: 24, y: 280, w: 342, h: 222 });
  const Y = Object.freeze({ strip: 94, head: 114, name: 148, plain: 164, big: 226, unit: 246, rule: L.y.rule, credit: L.y.credit, tape: 561 });

  const MONO = (px) => `500 ${px}px "IBM Plex Mono", monospace`;
  const BODY = (px, w = 500) => `${w} ${px}px "IBM Plex Sans", sans-serif`;
  const DISP = (px, w) => `${w} ${px}px Unbounded, "Arial Black", sans-serif`;
  // Every face a frame is drawn in. A canvas does not wait for a font: one not yet loaded is drawn in the
  // fallback, so these are loaded before the film is shown or recorded.
  const FONTS = Object.freeze([MONO(10), BODY(13), DISP(13, 600), DISP(13, 700), DISP(13, 800)]);
  const fonts = () => (document.fonts ? Promise.all(FONTS.map((f) => document.fonts.load(f))).catch(() => {}) : Promise.resolve());
  const text = (n, sel) => { const x = n && n.querySelector(sel); return x ? x.textContent : ''; };

  // The largest of sizes at which s fits max u.
  function fitFont(g, s, font, weight, sizes, max) {
    for (const px of sizes) { g.font = font(px, weight); if (g.measureText(s).width <= max) return px; }
    return sizes[sizes.length - 1];
  }
  // s broken into at most `most` lines of max u at the current font, the last cut with an ellipsis.
  function wrap(g, s, max, most) {
    const out = [];
    let line = '';
    for (const word of s.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width <= max || !line) line = next; else { out.push(line); line = word; }
    }
    out.push(line);
    if (out.length <= most) return out;
    let last = out.slice(most - 1).join(' ');
    while (last.length > 1 && g.measureText(last + '…').width > max) last = last.slice(0, -1);
    return [...out.slice(0, most - 1), last + '…'];
  }

  // One fact card, made ready: its words read off the face once, its drawing made at the film's size.
  function ready(k, F, ids, id, you) {
    const C = HUB.crackedCards, made = C.FACES[id](k, F.cards, F, you);
    const fig = made.figure, stats = fig ? [...fig.querySelectorAll('[data-n]')] : [];
    return Object.freeze({
      id, made, set: C.SET_OF[id], at: ids.indexOf(id), name: C.nameOf(id, F.cards), plain: C.plainOf(id, F.cards),
      big: text(fig, '.ck-n, .ck-word'), nth: text(fig, '.ck-n sup'), word: !!(fig && fig.querySelector('.ck-word')),
      unit: text(fig, '.ck-unit'), sub: text(fig, '.ck-sub'),
      stats: stats.map((b) => ({ n: +b.dataset.n, lab: b.nextElementSibling ? b.nextElementSibling.textContent : '' })),
      nodes: made.art(ART.w, ART.h, PX).flat(),
    });
  }

  // k: { D, P, T }; F: the facts; ids: the story's cards; you: the reader's colour.
  function film(k, F, ids, you) {
    const C = HUB.crackedCards, P = k.P;
    const cards = ids.filter((id) => id !== 'card').map((id) => ready(k, F, ids, id, you));
    const each = clamp(Math.round(SHARE / Math.max(1, cards.length) / 500) * 500, MIN, MAX);
    const segs = [{ kind: 'ticket', ms: OPEN }];
    cards.forEach((e, i) => {
      if (i && cards[i - 1].set !== e.set) segs.push({ kind: 'plate', ms: PLATE, set: e.set });
      segs.push({ kind: 'card', ms: each, e });
    });
    segs.push({ kind: 'ticket', ms: END, last: true });
    let t0 = 0;
    for (const s of segs) { s.from = t0; t0 += s.ms; }
    const total = t0;
    const layer = el('canvas', { width: Math.round(W * PX), height: Math.round(H * PX) }), lg = layer.getContext('2d');

    function credit(g) {
      // The dashed rule, 4 on 4 off, as rectangles: a stroked dash here came out differently after a ticket frame.
      g.fillStyle = P.textMuted; g.globalAlpha = 0.55;
      for (let x = 24; x < 366; x += 8) g.fillRect(x, Y.rule - 0.5, Math.min(4, 366 - x), 1);
      g.globalAlpha = 1;
      g.fillStyle = P.textMuted; g.font = MONO(10.5); g.textAlign = 'left';
      CREDIT.forEach((s, i) => g.fillText(s, 24, Y.credit + i * 13));
    }

    function strip(g, e, part) {
      const bySet = [0, 1, 2].map((s) => ids.filter((x) => C.SET_OF[x] === s)).filter((s) => s.length);
      const unit = (342 - (bySet.length - 1) * 8) / ids.length;
      let x = 24;
      for (const set of bySet) {
        for (const id of set) {
          const i = ids.indexOf(id), w = unit - 1;
          g.fillStyle = i < e.at ? you : P.rule; g.fillRect(x, Y.strip, w, 3);
          if (i === e.at) { g.fillStyle = P.now; g.fillRect(x, Y.strip, w * part, 3); }
          x += unit;
        }
        x += 8;
      }
    }

    function figure(g, e, p) {
      g.fillStyle = P.text; g.textAlign = 'left';
      if (e.stats.length && !e.big) {
        e.stats.forEach((s, i) => {
          const x = 24 + i * 118;
          g.fillStyle = P.text; g.font = DISP(44, 700); g.fillText(HUB.fmt(Math.round(s.n * HUB.motion.easeOut(p))), x - 2, Y.big - 6);
          g.fillStyle = P.textMuted; g.font = MONO(10); g.fillText(s.lab.toUpperCase(), x, Y.big + 12);
        });
        return;
      }
      if (e.word) {
        const px = fitFont(g, e.big, DISP, 700, [38, 34, 30, 26], 342);
        g.font = DISP(px, 700);
        const lines = wrap(g, e.big, 342, 2);
        lines.forEach((s, i) => g.fillText(s, 24, Y.big - (lines.length - 1 - i) * px * 1.06));
      } else {
        const n = e.made.count ? e.made.count(p) : e.nth ? e.big.slice(0, -e.nth.length) : e.big;
        const px = fitFont(g, n, DISP, 800, [72, 64, 56], 300);
        g.font = DISP(px, 800); g.fillText(n, 21, Y.big);
        if (e.nth) { const w = g.measureText(n).width; g.font = DISP(px * 0.34, 800); g.fillText(e.nth, 24 + w, Y.big - px * 0.42); }
      }
      g.font = BODY(15);
      const unit = e.unit ? wrap(g, e.unit, 342, 2) : [];
      unit.forEach((s, i) => g.fillText(s, 24, Y.unit + i * 18));
      if (e.sub && unit.length < 2) { g.fillStyle = P.textMuted; g.font = MONO(10); g.fillText(wrap(g, e.sub, 342, 1)[0], 24, Y.unit + unit.length * 18); }
    }

    // The drawing: each canvas the face made, painted at p and set down where the card would put it. Two faces
    // also put words in the drawing as page elements; those are written here from the same elements.
    function art(g, e, p) {
      let half = 0;
      for (const n of e.nodes) {
        if (n instanceof HTMLCanvasElement) { const b = boxOf(n); paint(n, p); g.drawImage(n, ART.x + b.x, ART.y + b.y, b.w, b.h); continue; }
        if (n.classList.contains('ck-rows')) { rows(g, [...n.children], p); continue; }
        if (n.classList.contains('ck-axis')) {
          g.strokeStyle = you; g.lineWidth = 1.5; g.setLineDash([4, 4]);
          g.beginPath(); g.moveTo(ART.x + ART.w / 2, ART.y); g.lineTo(ART.x + ART.w / 2, ART.y + ART.h - 22); g.stroke(); g.setLineDash([]);
          continue;
        }
        if (n.classList.contains('ck-lab')) {
          const [a, b] = (n.dataset.in || '0,0').split(',').map(Number);
          g.globalAlpha = span(p, a, b); g.fillStyle = P.textMuted; g.font = MONO(10); g.textAlign = 'center';
          g.fillText(n.textContent, ART.x + ART.w * (0.25 + 0.5 * half++), ART.y + ART.h - 4);
          g.globalAlpha = 1; g.textAlign = 'left';
        }
      }
    }
    function rows(g, list, p) {
      const rowH = Math.min(46, ART.h / list.length);
      list.forEach((row, i) => {
        const head = row.querySelector('.ck-row-h'), c = row.querySelector('canvas'), y = ART.y + i * rowH;
        const [a, b] = (head.dataset.in || '0,0').split(',').map(Number);
        g.globalAlpha = span(p, a, b);
        g.fillStyle = P.text; g.font = BODY(13); g.textAlign = 'left'; g.fillText(wrap(g, text(head, 'span'), 190, 1)[0], ART.x, y + 12);
        g.fillStyle = P.textMuted; g.font = MONO(9.5); g.textAlign = 'right'; g.fillText(text(head, 'em'), ART.x + ART.w, y + 12);
        g.globalAlpha = 1; g.textAlign = 'left';
        if (c) { const box = boxOf(c); paint(c, p); g.drawImage(c, ART.x, y + 16, box.w, box.h); }
      });
    }

    function card(g, e, ct, ms) {
      const p = clamp((ct - BUILD_IN) / (ms - BUILD_IN - REST), 0, 1);
      g.fillStyle = P.surface; g.fillRect(0, 0, W, H);
      g.textBaseline = 'alphabetic';
      strip(g, e, ct / ms);
      g.fillStyle = P.textMuted; g.font = MONO(10.5);
      g.textAlign = 'left'; g.fillText('BISCO CRACKED', 24, Y.head);
      g.textAlign = 'right'; g.fillText(`${C.SETS[e.set]} · ${e.at + 1} of ${ids.length}`.toUpperCase(), 366, Y.head);
      g.textAlign = 'left';
      g.fillStyle = you; g.font = DISP(fitFont(g, e.name, DISP, 700, [26, 24, 22, 20, 18], 342), 700); g.fillText(e.name, 24, Y.name);
      g.fillStyle = P.textMuted; g.font = MONO(10.5); g.fillText(e.plain.toUpperCase(), 24, Y.plain);
      figure(g, e, p);
      art(g, e, p);
      credit(g);
    }

    function plate(g, s) {
      g.fillStyle = P.surface; g.fillRect(0, 0, W, H);
      g.fillStyle = P.text; g.font = DISP(64, 800); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillText(C.SETS[s.set], 22, H / 2);
      credit(g);
    }

    function seg(g, s, ct) {
      g.save();
      if (s.kind === 'card') card(g, s.e, ct, s.ms);
      else if (s.kind === 'plate') plate(g, s);
      else drawPhotograph(g, k, F, 'story');
      g.restore();
    }

    // The tape's credit, the two lines under the data's, in and out with the sound.
    function tapeCredit(g, tape, at) {
      const ct = at - OPEN;
      if (ct < FADE || ct >= tape.ms) return;
      const { IN, OUT } = HUB.crackedClip;
      g.save();
      g.globalAlpha = Math.min(1, (ct - FADE) / IN, (tape.ms - ct) / OUT);
      g.fillStyle = P.textMuted; g.font = MONO(9.5); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      tape.lines.forEach((s, i) => g.fillText(wrap(g, s, 342, 1)[0], 24, Y.tape + i * 12));
      g.restore();
    }

    // The frame t ms in. g is already scaled to u. tape: the clip under it, whose credit it carries.
    function draw(g, t, tape) {
      const at = clamp(t, 0, total - 1);
      frame(g, at);
      if (tape) tapeCredit(g, tape, at);
    }
    function frame(g, at) {
      const i = segs.findIndex((s) => at < s.from + s.ms), s = segs[i], ct = at - s.from;
      if (!i || ct >= FADE) { seg(g, s, ct); return; }
      // The cut: the frame before, whole, with this one coming up through it. Into the last Photograph it is a flash.
      const q = ct / FADE;
      if (s.last) {
        seg(g, s, ct);
        g.save(); g.globalAlpha = (1 - q) * (1 - q); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.restore();
        return;
      }
      seg(g, segs[i - 1], segs[i - 1].ms);
      lg.setTransform(PX, 0, 0, PX, 0, 0);
      seg(lg, s, ct);
      g.save(); g.globalAlpha = q; g.drawImage(layer, 0, 0, W, H); g.restore();
    }

    // room: how long a tape may sound, from the first card to the last Photograph.
    return Object.freeze({ draw, total, each, room: segs[segs.length - 1].from - OPEN, segs: segs.map((s) => ({ kind: s.kind, id: s.e ? s.e.id : null, set: s.kind === 'plate' ? s.set : null, from: s.from, ms: s.ms })) });
  }

  // A canvas of the film's own size, scaled to u.
  function canvas() {
    const c = el('canvas', { class: 'ck-film', width: Math.round(W * PX), height: Math.round(H * PX) }), g = c.getContext('2d');
    g.scale(PX, PX);
    return { c, g };
  }

  // Record film f as it plays once on canvas c (which must be in the page), and resolve with { blob, type, sound }.
  // o: { told(part) as it runs, clip: HUB.crackedClip's tape }. The clip is used only when AUDIO is on: every
  // type with sound is tried first, then, the silent film, every type without. Rejects when no type this browser
  // offers gives a playable file, or the tab is hidden mid-way.
  function record(f, c, g, o = {}) {
    const clip = AUDIO && o.clip ? o.clip : null;
    const tries = [...(clip ? types(true).map((type) => ({ type, clip })) : []), ...types(false).map((type) => ({ type, clip: null }))];
    const tryType = (list) => new Promise((done, fail) => {
      if (!list.length) { fail(new Error('no recorder')); return; }
      const asked = list[0].type, tape = list[0].clip, stream = c.captureStream(FPS), chunks = [];
      if (tape) stream.addTrack(tape.track);
      let rec;
      try { rec = new MediaRecorder(stream, { mimeType: asked, videoBitsPerSecond: BITS }); } catch (e) {
        for (const tr of stream.getVideoTracks()) tr.stop();
        tryType(list.slice(1)).then(done, fail);
        return;
      }
      let raf = 0, start = 0, bad = false, hidden = false, sounding = false;
      const stop = () => { cancelAnimationFrame(raf); if (tape) tape.stop(); if (rec.state !== 'inactive') rec.stop(); };
      const onHidden = () => { if (document.hidden) { hidden = true; stop(); } };
      const step = (now) => {
        if (!start) start = now;
        const t = now - start;
        if (tape && !sounding && t >= OPEN) { sounding = true; tape.play(tape.ms); }
        f.draw(g, t, tape);
        if (o.told) o.told(Math.min(1, t / f.total));
        if (t >= f.total + TAIL) stop(); else raf = requestAnimationFrame(step);
      };
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onerror = () => { bad = true; stop(); };
      rec.onstart = () => { if (!playable(asked, rec.mimeType)) { bad = true; stop(); } };
      rec.onstop = () => {
        document.removeEventListener('visibilitychange', onHidden);
        for (const tr of stream.getVideoTracks()) tr.stop();
        if (hidden) { fail(new Error('hidden')); return; }
        const blob = new Blob(chunks, { type: `video/${kindOf(asked)}` });
        if (bad || !blob.size) { tryType(list.slice(1)).then(done, fail); return; }
        done({ blob, type: `video/${kindOf(asked)}`, asked, got: rec.mimeType, sound: !!tape });
      };
      document.addEventListener('visibilitychange', onHidden);
      f.draw(g, 0);
      rec.start();
      raf = requestAnimationFrame(step);
    });
    return tryType(tries);
  }

  const fileName = (type) => `bisco-cracked.${kindOf(type)}`;
  function save(blob, type) {
    const href = URL.createObjectURL(blob), a = el('a', { href, download: fileName(type), hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return 'saved';
  }
  // The phone's share sheet with the video attached; where files cannot be shared, save it.
  async function share(blob, type) {
    const file = new File([blob], fileName(type), { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Bisco Cracked', text: `Crack yours: ${location.origin}${LINK}` });
      } catch (e) {
        if (e.name !== 'AbortError') return save(blob, type);
      }
      return 'shared';
    }
    return save(blob, type);
  }

  const SAID = Object.freeze({ making: 'Making your video. Keep this page open.', ready: 'Your video is ready.', saved: 'Video saved.', shared: '',
    silent: 'Your video is ready. It is silent: the tape of your top night could not be added here.',
    failed: 'The video could not be made in this browser. The picture still can.', hidden: 'The page was put away, so the video stopped. Make it again.' });

  // The Video chip on the Photograph, and what it does. v: the story; v.film keeps a made video across redraws.
  // Where this browser cannot record a playable video nothing is added: the Photograph is the pictures only.
  function dress(root, v) {
    const chips = root.querySelector('.ck-chips'), btns = root.querySelector('.ck-btns'), said = root.querySelector('.ck-said');
    const box = () => root.querySelector('.ck-photo-box');   // the drawing is put in after the card is dressed
    if (!chips || !types(false).length) return;
    const st = v.film || (v.film = { on: false, made: null, busy: false });
    const chip = el('button', { type: 'button', class: 'ck-chip ck-chip-film', 'data-shape': 'video', 'aria-pressed': 'false', text: 'Video' });
    chips.prepend(chip);
    const pictures = [...btns.children];
    const logo = HUB.crackedCook.mark(), head = el('b'), sub = el('span'), status = el('div', { class: 'ck-vid', 'aria-hidden': 'true' }, [logo.root, el('div', {}, [head, sub])]);
    const top = v.F.tape ? `${v.k.T(v.F.tape.show.tracks[v.F.tape.k].song)}, ${v.F.tape.show.date}` : '';
    let f = null, cg = null, cover = null;
    // Under reduced motion the preview does not move: the ticket is held over the canvas being recorded.
    const calm = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
    function still() {
      if (!cover) { cover = canvas(); f.draw(cover.g, 0); cover.c.classList.add('ck-film-still'); }
      return cover.c;
    }
    const readyWords = () => (st.made.sound || !v.F.tape ? SAID.ready : SAID.silent);
    const make = el('button', { type: 'button', class: 'ck-btn ck-save ck-film-make', text: 'Make the video' });
    const send = el('button', { type: 'button', class: 'ck-btn ck-save ck-film-share', text: 'Share the video' });
    const keep = el('button', { type: 'button', class: 'ck-btn ck-film-save', text: 'Save the video' });

    // The line under the buttons. What the logo's words already show is kept there for a screen reader only.
    function say(text, shown = false) { said.textContent = text; said.classList.toggle('sr-only', shown); }

    // The logo and its words: the tape being fetched (st.part null), the recording (0 to 1), or the video made.
    function stage() {
      if (!f) return;
      const secs = Math.round(f.total / 1000), part = st.busy ? st.part || 0 : 1;
      for (let i = 0; i < 3; i++) logo.set(i, part);
      logo.part(st.busy ? 0 : 0.45);
      status.classList.toggle('made', !st.busy);
      if (!st.busy) {
        head.textContent = 'Your video is ready';
        sub.textContent = st.made.sound ? `${secs} seconds, with sound: ${top}` : `${secs} seconds, silent${top ? ': the tape of your top night could not be added here' : ''}`;
      } else if (st.part == null) {
        head.textContent = 'Getting the tape for your video';
        sub.textContent = `${top} · recording starts when it is in`;
      } else {
        head.textContent = `Recording your video · ${Math.round((part * f.total) / 1000)} of ${secs} seconds`;
        sub.textContent = 'It records as it plays. Keep this page open.';
      }
    }

    function show() {
      chip.setAttribute('aria-pressed', String(st.on));
      if (!st.on) { if (btns.firstChild !== pictures[0]) btns.replaceChildren(...pictures); return; }
      for (const x of chips.children) if (x !== chip) x.setAttribute('aria-pressed', 'false');
      if (!f) f = film(v.k, v.F, v.ids, v.you);
      if (!cg) cg = canvas();
      // At rest the box shows the film's first frame, the ticket; once the video is made, its last.
      if (!st.busy) f.draw(cg.g, st.made ? f.total : 0);
      if (box()) box().replaceChildren(...(st.busy && calm() ? [cg.c, still()] : [cg.c]));
      if (st.busy || st.made) stage();
      btns.replaceChildren(...(st.busy ? [status] : st.made ? [status, send, keep] : [make]));
    }

    // A card drawn again while its video is being made takes over saying how far it has got.
    st.at = { show, stage, say };

    chips.addEventListener('click', (e) => {
      const hit = e.target.closest('.ck-chip');
      if (!hit || st.busy) { if (st.busy) e.stopPropagation(); return; }
      st.on = hit === chip;
      if (st.on) say(st.made ? readyWords() : '', true); else said.classList.remove('sr-only');
      show();
      // The preview is drawn again once the film's fonts are in.
      if (st.on) fonts().then(() => { if (st.on && !st.busy) show(); });
    }, true);
    make.addEventListener('click', async () => {
      st.busy = true; say(SAID.making, true);
      // The tape's player is made inside the press, so iOS lets it play; it is asked for while the fonts load.
      const tape = AUDIO && v.F.tape ? HUB.crackedClip.open() : null;
      st.part = tape ? null : 0;
      show();
      const [, clip] = await Promise.all([fonts(), tape ? tape.load(v.F.tape, f.room).catch(() => null) : null]);
      st.part = 0;
      show();
      try {
        st.made = await record(f, cg.c, cg.g, { clip, told: (part) => { st.part = part; st.at.stage(); } });
        st.at.say(readyWords(), true);
      } catch (e) {
        st.at.say(e.message === 'hidden' ? SAID.hidden : SAID.failed);
      }
      if (tape) tape.close();
      st.busy = false;
      st.at.show();
    });
    send.addEventListener('click', async () => { say(SAID[await share(st.made.blob, st.made.type)]); });
    keep.addEventListener('click', () => { say(SAID[save(st.made.blob, st.made.type)]); });
    // A card drawn again (the window changed size) comes back in the mode it was left in, once its drawing is in.
    if (st.on) setTimeout(show, 0);
  }

  HUB.crackedFilm = Object.freeze({ TYPES, AUDIO, types, playable, fonts, film, canvas, record, share, save, dress, FPS, BITS });
})();
