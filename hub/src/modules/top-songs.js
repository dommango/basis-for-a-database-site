// Top songs by year, drawn two ways over one year slider. The leaderboard (top-songs-board.js) ranks the year's
// ten most-played songs. The bubbles are every song with 20 or more plays, travelling through the years at once:
// x = cumulative plays (log), y = plays this year, area = plays this year. RETURN marks a comeback year.
// The picked song's disc (core/song-disc.js) sits under the chart.
(function () {
  const { el, fmt, clamp } = HUB;
  const MODES = [['board', 'Leaderboard'], ['bubbles', 'Bubbles']];
  const HINTS = { board: 'The number on the right is how many shows had the song that year. The arrow is its move since the year before.',
    bubbles: 'Higher means played more that year. Click a bubble to trace it.' };
  let Y0, Y1;

  function series(ctx) {
    const out = [];
    for (const [song, ym] of ctx.derived.songYearly()) {
      const total = [...ym.values()].reduce((a, b) => a + b, 0);
      if (total < 20) continue;
      const per = [], cum = [];
      let c = 0, debut = null;
      for (let y = Y0; y <= Y1; y++) { const n = ym.get(y) || 0; if (n && debut === null) debut = y; c += n; per.push(n); cum.push(c); }
      out.push({ song, title: ctx.data.songs[song].title, per, cum, debut, total });
    }
    return out;
  }
  const comeback = (s, yi) => { if (!s.per[yi]) return false; let k = yi - 1, gap = 0; while (k >= 0 && !s.per[k]) { gap++; k--; } return k >= 0 && gap >= 2; };

  function poster(root, ctx) {
    ({ Y0, Y1 } = ctx.derived.range());
    const v = { ctx, S: series(ctx), year: Y1 - 1, playing: false, trails: [], mode: 'board' };
    v.board = HUB.topSongsBoard(HUB.songRanks(ctx.derived.songYearly(), (song) => ctx.data.songs[song].title));
    v.cv = el('canvas', { role: 'img', 'aria-label': 'Songs as bubbles moving through the years' });
    v.stage = el('div', { class: 'stage rot-stage', 'data-tip-anchor': '' }, v.cv);
    v.play = el('button', { type: 'button', class: 'pill' }, [HUB.icon('play', 14, true), 'Play the years']);
    v.scrub = el('input', { type: 'range', id: 'rot-year', min: Y0, max: Y1, step: 1, value: Y1 - 1, 'aria-label': 'Year' });
    v.yearEl = el('span', { class: 'rot-year num', text: String(Y1 - 1) });
    v.eraStrip = HUB.eraStrip(ctx);
    v.picked = el('div', { class: 'rot-picked' });
    v.modeBtns = MODES.map(([mode, text]) => el('button', { type: 'button', 'data-mode': mode, text }));
    v.hint = el('p', { class: 'view-hint' });
    root.append(
      el('div', { class: 'switch', role: 'group', 'aria-label': 'How to draw the year' }, v.modeBtns),
      el('div', { class: 'rot-controls' }, [v.play, el('div', { class: 'rot-scrub' }, [v.scrub, v.eraStrip.root]), v.yearEl]), v.board.root, v.stage, v.hint, v.picked);
    setMode(v, v.mode);
    showPicked(v);
    return v;
  }

  // Leaderboard or bubbles, on the year already showing. The canvas can only be measured once it is on the page.
  function setMode(v, mode) {
    v.mode = mode;
    v.modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    v.board.root.hidden = mode !== 'board';
    v.stage.hidden = mode !== 'bubbles';
    v.hint.textContent = HINTS[mode];
    if (mode === 'bubbles') size(v);
    draw(v, v.year);
  }

  // The picked song, wherever it was picked, as its disc and name under the chart.
  function showPicked(v) {
    const song = HUB.store.get().song;
    v.picked.hidden = song == null;
    v.picked.replaceChildren(...(song == null ? [] : [HUB.fingerprintCard.song(v.ctx, song),
      el('span', { class: 'rot-picked-t', text: v.ctx.data.songs[song].title })]));
  }

  function size(v) {
    v.W = v.stage.clientWidth || 800;
    v.H = Math.round(clamp(v.W * 0.62, 320, 560));
    v.g = HUB.setCanvasSize(v.cv, v.W, v.H);
    const maxCum = Math.max(...v.S.map((s) => s.total)), maxPer = Math.max(...v.S.flatMap((s) => s.per));
    v.x = d3.scaleLog().domain([1, maxCum]).range([48, v.W - 20]).clamp(true);
    v.y = d3.scaleLinear().domain([0, maxPer]).range([v.H - 30, 16]);
    v.r = d3.scaleSqrt().domain([0, maxPer]).range([1.5, v.W < 500 ? 10 : 16]);
  }

  function at(v, s, yf) {
    const i = clamp(Math.floor(yf - Y0), 0, Y1 - Y0), j = Math.min(i + 1, Y1 - Y0), f = yf - Y0 - i;
    const e = HUB.env.reducedMotion ? Math.round(f) : clamp(HUB.motion.settle(f * HUB.motion.T.bar), 0, 1.2);
    const per = HUB.lerp(s.per[i], s.per[j], e), cum = HUB.lerp(s.cum[i], s.cum[j], e);
    return { x: v.x(Math.max(1, cum)), y: v.y(per), r: v.r(per), live: s.debut !== null && s.debut <= yf + 0.001, back: comeback(s, Math.round(yf - Y0)) };
  }

  function draw(v, yf) {
    const year = Math.round(yf);
    v.scrub.value = year;
    v.yearEl.textContent = String(year);
    if (v.marked !== year) { v.marked = year; v.eraStrip.mark(year, year); }
    if (v.mode === 'board') v.board.show(year, HUB.store.get().song);
    else drawBubbles(v, yf);
  }

  function drawBubbles(v, yf) {
    const g = v.g, P = v.ctx.palette, song = HUB.store.get().song;
    g.clearRect(0, 0, v.W, v.H);
    g.font = '11px "IBM Plex Mono", monospace'; g.fillStyle = P.textMuted; g.strokeStyle = P.rule;
    for (const t of [1, 10, 100, 1000]) { const x = v.x(t); g.beginPath(); g.moveTo(x, 16); g.lineTo(x, v.H - 30); g.stroke(); g.textAlign = 'center'; g.fillText(fmt(t), x, v.H - 12); }
    g.textAlign = 'left'; g.fillText('plays so far →', v.W - 120, v.H - 30 - 6); g.fillText('↑ plays this year', 52, 26);
    g.font = '600 64px Unbounded, sans-serif'; g.fillStyle = P.rule; g.textAlign = 'right'; g.fillText(String(Math.round(yf)), v.W - 24, 82);
    for (const tr of v.trails) {
      const s = v.S[tr];
      g.strokeStyle = P.now; g.globalAlpha = 0.6; g.lineWidth = 1.2; g.beginPath();
      for (let y = Math.max(Y0, s.debut || Y0); y <= yf; y++) { const p = at(v, s, y); y === Math.max(Y0, s.debut || Y0) ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y); }
      g.stroke(); g.globalAlpha = 1;
    }
    v.pos = v.S.map((s) => at(v, s, yf));
    v.S.forEach((s, i) => {
      const p = v.pos[i];
      if (!p.live || p.r <= 1.6 && !s.per[Math.round(yf - Y0)]) return;
      g.globalAlpha = 0.85; g.fillStyle = p.back ? P.returnFill : P.groundFill;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
      if (s.song === song || v.trails.includes(i)) { g.globalAlpha = 1; g.strokeStyle = P.now; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, p.r + 3, 0, 7); g.stroke(); }
    });
    g.globalAlpha = 1;
  }

  function hit(v, x, y) {
    let best = -1, bd = 14;
    (v.pos || []).forEach((p, i) => { if (!p.live) return; const d = Math.hypot(p.x - x, p.y - y) - p.r; if (d < bd) { bd = d; best = i; } });
    return best;
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    let start = 0, from = Y0;
    const setPlaying = (p) => {
      v.playing = p;
      v.play.replaceChildren(HUB.icon(p ? 'pause' : 'play', 14, true), p ? 'Pause' : 'Play the years');
      if (p) { if (v.year >= Y1 - 1) v.year = Y0; from = v.year; start = 0; HUB.clock.wake(); }
    };
    const stepYear = () => { v.year = Math.min(Y1, Math.floor(v.year) + 1); draw(v, v.year); if (v.year >= Y1) setPlaying(false); };
    let rmTimer = 0;
    on(v.play, 'click', () => {
      setPlaying(!v.playing);
      if (HUB.env.reducedMotion && v.playing) { clearInterval(rmTimer); rmTimer = setInterval(() => { if (!v.playing) { clearInterval(rmTimer); return; } stepYear(); }, HUB.motion.T.bar); }
    });
    on(v.scrub, 'input', () => { setPlaying(false); v.year = +v.scrub.value; draw(v, v.year); });
    v.modeBtns.forEach((b) => on(b, 'click', () => setMode(v, b.dataset.mode)));
    // A song picked on the leaderboard is the one traced when the reader turns to the bubbles.
    on(v.board.root, 'click', (e) => {
      const b = e.target.closest('[data-song]');
      if (!b) return;
      const song = +b.dataset.song, i = v.S.findIndex((s) => s.song === song);
      if (i >= 0 && !v.trails.includes(i)) v.trails = [...v.trails, i].slice(-5);
      ctx.store.set({ song }, 'top-songs');
    });
    const local = (e) => { const b = v.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
    const showTipFor = (i, x, y, opts) => {
      const s = v.S[i], yi = Math.round(v.year - Y0);
      ctx.tip.show([[s.title, ''], ['', `${Math.round(v.year)}: ${s.per[yi]} plays`], ['', `${fmt(s.cum[yi])} so far · debut ${s.debut}`]], x, y, opts);
    };
    on(v.cv, 'pointermove', (e) => {
      const i = hit(v, ...local(e));
      if (i < 0) { ctx.tip.hide(); return; }
      showTipFor(i, e.clientX, e.clientY);
    });
    on(v.cv, 'pointerleave', () => ctx.tip.hide());
    // A tap has no hover: pin the tooltip on the tapped song's mark instead of letting it vanish unseen.
    on(v.cv, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const i = hit(v, ...local(e));
      if (i >= 0) showTipFor(i, e.clientX, e.clientY, { pin: true });
    });
    on(v.cv, 'click', (e) => {
      const i = hit(v, ...local(e));
      if (i < 0) return;
      v.trails = v.trails.includes(i) ? v.trails.filter((x) => x !== i) : [...v.trails, i].slice(-5);
      ctx.store.set({ song: v.S[i].song }, 'top-songs');
      draw(v, v.year);
    });
    const unsub = ctx.store.subscribe(['song'], () => { draw(v, v.year); showPicked(v); });
    return {
      loop: true,
      frame(t) {
        if (!v.playing) return false;
        if (!start) start = t;
        v.year = Math.min(Y1, from + (t - start) / HUB.motion.T.bar);
        draw(v, v.year);
        if (v.year >= Y1) { setPlaying(false); return false; }
        return true;
      },
      update(st, changed) { if (changed.includes('motion')) draw(v, Math.round(v.year)); },
      // The home screen's year door: open on that year.
      showYear(y) { showYear(v, y); },
      resize() { if (v.mode !== 'bubbles') return; size(v); draw(v, v.year); },
      destroy() { off.forEach((f) => f()); unsub(); clearInterval(rmTimer); setPlaying(false); draw(v, Math.round(v.year)); },
      // Only the bubbles answer a hover, so only they are demonstrated.
      attract: (p) => { if (v.mode !== 'bubbles') return null; const live = (v.pos || []).map((q, i) => [q, i]).filter(([q]) => q.live).sort((a, b) => b[0].r - a[0].r); const q = (live[p % Math.max(1, live.length)] || [{ x: 0, y: 0 }])[0]; return { x: q.x, y: q.y, el: v.cv }; },
    };
  }

  // Stop any playback and show one year.
  function showYear(v, year) {
    v.playing = false;
    v.play.replaceChildren(HUB.icon('play', 14, true), 'Play the years');
    v.year = year;
    draw(v, year);
  }
  const topOf = (v, year) => v.S.map((s, i) => [s, i]).reduce((a, b) => (b[0].per[year - Y0] > a[0].per[year - Y0] ? b : a));

  const tries = [
    { label: 'The busiest year for one song', run(v, ctx) {
      let best = null;
      for (const s of v.S) s.per.forEach((n, yi) => { if (!best || n > best.n) best = { s, n, year: Y0 + yi }; });
      showYear(v, best.year);
      v.trails = [v.S.indexOf(best.s)];
      ctx.store.set({ song: best.s.song }, 'top-songs');
      draw(v, v.year);
      return `${best.s.title} in ${best.year}: ${best.n} shows, the most any song has been played in one year.`;
    } },
    { label: 'The top song of 1999', run(v, ctx) {
      showYear(v, 1999);
      const [s, i] = topOf(v, 1999);
      v.trails = [i];
      ctx.store.set({ song: s.song }, 'top-songs');
      draw(v, v.year);
      return `${s.title}, played at ${s.per[1999 - Y0]} shows that year.`;
    } },
    { label: 'The top song last year', run(v, ctx) {
      showYear(v, Y1 - 1);
      const [s, i] = topOf(v, Y1 - 1);
      v.trails = [i];
      ctx.store.set({ song: s.song }, 'top-songs');
      draw(v, v.year);
      return `${s.title}, played at ${s.per[Y1 - 1 - Y0]} shows in ${Y1 - 1}.`;
    } },
  ];

  // The tile: the year the view opens on, its nine most-played songs as bubbles, higher and bigger for more plays.
  function art(ctx) {
    const year = ctx.derived.range().Y1 - 1, plays = [];
    for (const m of ctx.derived.songYearly().values()) if (m.get(year)) plays.push(m.get(year));
    const top = plays.sort((a, b) => b - a).slice(0, 9);
    if (!top.length) return HUB.tileArt([]);
    const max = top[0], min = top[top.length - 1], fill = ['var(--return-fill)', 'var(--segue-fill)', 'var(--segue-fill)', 'var(--rating-3)', 'var(--rating-3)', 'var(--rating-3)'];
    const radii = top.map((n) => 2.4 + (n / max) * 4.6), gap = 1.6;
    const k = Math.min(1, 108 / (radii.reduce((a, r) => a + 2 * r, 0) + gap * (top.length - 1)));
    let x = 8;
    return HUB.tileArt([
      ['line', { x1: 4, y1: 42, x2: 116, y2: 42, stroke: 'var(--rule)', 'stroke-width': 0.6 }],
      ...top.map((n, i) => {
        const r = radii[i] * k, cx = x + r;
        x += 2 * r + gap * k;
        return ['circle', { cx, cy: 38 - (max > min ? ((n - min) / (max - min)) * 22 : 11) - r * 0.2, r, fill: fill[i] || 'var(--ground-fill)' }];
      }),
    ]);
  }

  HUB.register({ id: 'top-songs', by: 'dommango', order: 10, group: 'songs', title: 'Top songs by year', does: 'Drag the year, watch the favourites change.',
    art, tries, loop: true, reads: ['song'], poster, mount, explorable: true });
})();
