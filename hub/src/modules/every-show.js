// Every Show: one disc per show, each night drawn as its fingerprint (every-show-glyph.js) and
// filled by how rare its setlist was, or by its calibrated fan rating. It opens on the clock, every counted night a light in the mark's
// solid (every-show-3d.js), with Eras of look-alikes as the second arrangement there; the flat walls
// (by date, rating, tape, place, day) follow. Where a wall is too dense to read a ring of songs, each night
// is a simpler disc of the same size and fill; the night under the pointer is drawn whole over its place
// and in the side panel. Look-alikes is held back (its switch and Try) unless the page is showing held-back
// views (HUB.previewing, core/registry.js).
(function () {
  const { el, clamp } = HUB;
  const L = HUB.dotLayouts, G = HUB.fingerprintGlyph, PANEL = HUB.everyShowPanel, E3 = HUB.everyShow3d;
  const solid = (v) => E3.SOLID.includes(v.layout);
  const LAYOUT_LABEL = { clock: 'clock', eras: 'eras of look-alikes' };
  const LENS = 18;   // px: the radius the night under the pointer is drawn at, over its place
  // The rain cascade's per-column delay. Halved from a plain T.tick so the full 32-column stagger
  // lands in about 2 s instead of 4 s; the shape is already visible (at low alpha) before each column falls.
  const RAIN_STAGGER = HUB.motion.T.tick / 2;
  // What an empty ring's tooltip says, by the reason the export kept for a date it does not count.
  const NOT_COUNTED = { cancelled: 'cancelled', radio: 'radio session, not counted', studio: 'studio session, not counted',
    VIP: 'VIP set, not counted' };

  const { gapLine, allTimerLine } = PANEL;
  // What fills each disc: drummer era on the look-alike wall, else fan rating when its switch is on, or setlist rarity.
  const fillBy = (v) => (v.layout === 'alike' ? 'era' : v.rated ? 'rating' : 'rarity');
  // The night picked by the reader, a link or another view, or -1 while the page's own first night stands.
  const pickedShow = () => (userPicked ? HUB.store.get().show : -1);

  // The night the legend explains a fingerprint with: the one loaded, or the newest setlist if it has none.
  function askedShow(ctx) {
    const s = ctx.data.shows[HUB.store.get().show];
    return s && s.tracks.length ? s : ctx.derived.setlists().at(-1);
  }

  // One night at (x, y) in a cell of radius R: an empty ring for a date not counted, a plain dot for a
  // night with no setlist, else its fingerprint, whole when the cell can show it (copied from sheet if given).
  function drawNight(g, P, s, f, x, y, R, by, sheet) {
    if (!f) { g.strokeStyle = P.ground; g.lineWidth = 1; g.beginPath(); g.arc(x, y, R * 0.6, 0, 7); g.stroke(); return; }
    if (f.songs) {
      if (R < G.SMALL_BELOW) G.drawSmall(g, f, x, y, R, P, by);
      else if (sheet) sheet.stamp(g, s.i, x, y);
      else G.draw(g, f, x, y, R, P, by);
      return;
    }
    const c = G.fillOf(f, P, by);
    g.globalAlpha *= c === P.groundFill ? 0.6 : 1;
    g.fillStyle = c; g.beginPath(); g.arc(x, y, R * 0.42, 0, 7); g.fill();
  }

  // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
  function showTipFor(ctx, s, x, y, opts) {
    const tag = ctx.derived.showSuffix(s), rare = ctx.derived.rarity().of(s);
    ctx.tip.show([[tag ? `${s.date} · ${tag}` : s.date, ''], ['', [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ')],
      ['', !s.countable ? NOT_COUNTED[s.reason] || 'cancelled or not a concert' : s.votes ? `${s.avg.toFixed(2)} from ${s.votes} vote${s.votes === 1 ? '' : 's'}` : 'no votes yet'],
      ['', s.tracks.length ? `${s.tracks.length} songs${s.opera ? ' · ' + s.opera : ''}` : 'no setlist in the archive'],
      rare ? ['', gapLine(rare)] : null,
      s.allTimers ? ['', allTimerLine(ctx, s, false)] : null,
      s.tapes ? ['', HUB.tapeLine(s)] : null].filter(Boolean), x, y, opts);
  }

  function poster(root, ctx) {
    const D = ctx.data, P = ctx.palette;
    const fp = ctx.derived.fingerprints();
    const v = { ctx, fp, layout: 'clock', depth: 'rating', lens: LENS, fillBy: () => fillBy(v), picked: pickedShow, opera: false, jams: false, rated: false, lit: null, hover: -1, pointer: null, ripple: null, morph: null, rain: null, bloom: null,
      nowFrom: null, nowAt: 0, tops: new Set(), seen: false, panelKey: null,
      prints: D.shows.map((s) => (s.countable ? fp.of(s) : null)) };
    for (const s of D.shows) if (s.countable && s.votes >= 10 && s.avg >= 4.7) v.tops.add(s.i);
    v.best = D.shows.filter((s) => s.countable && s.votes >= 20).reduce((a, b) => (b.avg > a.avg ? b : a)).i;
    v.switchBtns = [...E3.SOLID, ...L.NAMES.filter((n) => n !== 'alike' || HUB.previewing)]
      .map((n) => el('button', { type: 'button', 'data-layout': n, 'aria-pressed': String(n === v.layout), text: LAYOUT_LABEL[n] || n }));
    v.depthBtns = E3.DEPTHS.map((d) => el('button', { type: 'button', 'data-depth': d.id, 'aria-pressed': String(d.id === v.depth), text: d.label }));
    v.depthRow = el('div', { class: 'switch', role: 'group', 'aria-label': 'Toward you on the clock' }, [el('span', { class: 'label', text: 'Toward you' }), ...v.depthBtns]);
    v.faceBtn = el('button', { type: 'button', text: '↺ face on', title: 'Turn the mark back to face you (0 or Home)' });
    v.operaBtn = el('button', { type: 'button', 'aria-pressed': 'false', text: '◆ rock opera nights' });
    v.ratedBtn = el('button', { type: 'button', 'aria-pressed': 'false', text: '◇ colour by fan rating' });
    const frontier = ctx.derived.allTimers().frontier;
    v.jamBtn = el('button', { type: 'button', 'aria-pressed': 'false', text: '★ all-timer nights',
      title: frontier ? `Nights with a track discobiscuits.net marks as an all-timer, charted through ${frontier.date}` : 'No night has an all-timer marked' });
    v.cv = el('canvas', { role: 'img', tabindex: '0' });
    const stage = el('div', { class: 'stage dots-stage', 'data-tip-anchor': '' }, v.cv);
    const swatch = (c, t) => el('span', {}, [el('i', { style: { background: c } }), t]);
    v.legendRating = [
      el('span', {}, ['fill · ', HUB.term('adjusted-rating')]),
      ...['3.0–3.4', '3.4–3.7', '3.7–4.0', '4.0–4.3', '≥ 4.3'].map((t, i) => swatch(P.rating[i + 1], t)),
      swatch(P.rating[0], 'under 3.0'),
      el('span', {}, [el('i', { style: { background: P.groundFill, opacity: 0.6 } }), 'no votes'])];
    v.legendRarity = [
      el('span', { text: 'centre · setlist rarity, the average gap in setlists:' }),
      ...G.RARITY_LEGEND.map((t, i) => swatch(P.rating[i], t)),
      el('span', {}, [el('i', { style: { background: P.groundFill, opacity: 0.6 } }), `too little setlist to score (under ${ctx.derived.RARITY_MIN} songs played before, or one set)`])];
    v.legendFamilies = [
      el('span', { text: 'alike · each night joins the one whose songs and segues read most like it; a shaded strip per family' }),
      el('span', { text: 'alone · nights like no other' }), el('span', { text: 'none · no setlist to compare' }),
      el('span', { text: 'fill · drummer era:' }), ...HUB.lineup.eras.map((e, k) => swatch(G.eraColour(P, k), e.name))];
    v.legendSolid = [el('span', { text: 'drag the mark to turn it' }), el('span', { text: 'one light a night, in the mark · near enough to read, its fingerprint' })];
    v.legendClock = [el('span', { text: 'clockwise from the top · the years, a slice each; hub to rim · the date within the year' }),
      el('span', { text: 'lines · the three nights it reads most like' })];
    v.legendEras = [el('span', { text: 'a piece per era, cut where the lineup changed; inside it, nights whose setlists read alike sit together' }),
      el('span', {}, [el('i', { class: 'line', style: { background: P.return } }), 'a night whose closest look-alike is in another era']),
      el('span', {}, [el('i', { class: 'line', style: { background: P.textMuted } }), 'a night and the one it reads most like'])];
    v.legendFlat = [el('span', { text: 'one disc a night · bigger for more songs' })];
    v.legendTops = el('span', {}, [el('i', { style: { background: 'transparent', boxShadow: `0 0 0 1.5px ${P.return}, 0 0 0 3.5px ${P.surface}, 0 0 0 5px ${P.return}` } }), 'top-rated show']);
    v.legendEmpty = el('span', {}, [el('i', { class: 'ring' }), 'cancelled or not a concert']);
    v.askBtn = el('button', { type: 'button', class: 'link', 'aria-haspopup': 'dialog', 'aria-label': `${HUB.fingerprintCard.ASK} How to read a fingerprint`,
      text: HUB.fingerprintCard.ASK, onclick: () => HUB.fingerprintCard.openShow(ctx, askedShow(ctx), fillBy(v)) });
    const legend = el('div', { class: 'legend' }, [
      ...v.legendSolid, ...v.legendClock, ...v.legendEras, ...v.legendFlat,
      el('span', {}, ['each night’s fingerprint · ', v.askBtn]),
      ...v.legendRating, ...v.legendRarity, ...v.legendFamilies,
      v.legendEmpty, v.legendTops,
      el('span', {}, [el('i', { style: { background: 'transparent', boxShadow: `0 0 0 2px ${P.now}` } }), 'the show you picked']),
    ]);
    const controls = el('div', { class: 'dots-controls' }, [el('div', { class: 'switch', role: 'group', 'aria-label': 'Arrange the nights by' },
      [el('span', { class: 'label', text: 'Arrange by' }), ...v.switchBtns]),
      el('div', { class: 'switch' }, [v.operaBtn, v.jamBtn, v.ratedBtn]), v.depthRow, el('div', { class: 'switch' }, [v.faceBtn])]);
    v.panel = el('aside', { class: 'es-panel', 'aria-label': 'The show you picked' });
    v.said = el('p', { class: 'sr-only', 'aria-live': 'polite' });
    root.append(controls, el('div', { class: 'es-wrap' }, [stage, v.panel]), legend, v.said);
    v.stage = stage;
    E3.make(v);
    setFill(v);
    renderPanel(v);
    size(v);
    draw(v, 0, still());
    return v;
  }

  // The panel beside the wall: the night under the pointer (or the arrow keys), else the one picked,
  // else a prompt. Rebuilt only when what it shows changes.
  function renderPanel(v) {
    const ctx = v.ctx, D = ctx.data, picked = pickedShow();
    const i = v.hover >= 0 && D.shows[v.hover].tracks.length ? v.hover : picked, by = fillBy(v);
    if (picked >= 0) {
      const s = D.shows[picked], tag = ctx.derived.showSuffix(s);
      v.said.textContent = `${s.date}, ${s.venue.name}${tag ? ', ' + tag : ''}`;
    }
    const key = `${i}|${by}`;
    if (key === v.panelKey) return;
    v.panelKey = key;
    PANEL.render(ctx, v.panel, i >= 0 ? D.shows[i] : null, by, v.layout === 'alike' || solid(v));
  }

  // Pick a show: the panel fills, the ring moves, and any highlight from a Try button clears.
  function pick(v, i, source) {
    userPicked = true;
    v.ctx.store.set({ show: i, cursor: 0 }, source);
    renderPanel(v);
    HUB.clock.wake();
  }

  function size(v) {
    v.W = v.stage.clientWidth || 800;
    v.cv.style.touchAction = solid(v) ? 'pan-y' : '';
    if (solid(v)) { E3.size(v); return; }
    const d = v.ctx.derived;
    v.L = L[v.layout](v.ctx.data.shows, v.W, d.range(), d.eras(), d.stretches(), v.fp, Math.max(420, (window.innerHeight || 800) - 260));
    v.g = HUB.setCanvasSize(v.cv, v.W, v.L.H);
    v.grid = buildGrid(v.L, v.ctx.data.shows.length);
  }

  function buildGrid(Lt, n) {
    const cell = Math.max(6, Lt.pitch * 2), m = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.floor(Lt.x[i] / cell) + ':' + Math.floor(Lt.y[i] / cell);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    }
    return { cell, m };
  }
  function find(v, mx, my) {
    const { cell, m } = v.grid, cx = Math.floor(mx / cell), cy = Math.floor(my / cell);
    let best = -1, bd = Math.max(5, v.L.pitch * 0.9);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const i of m.get(cx + dx + ':' + (cy + dy)) || []) {
        const d = Math.hypot(v.L.x[i] - mx, v.L.y[i] - my);
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  // Position of dot i at time t, including morph, rain, dent and ripple.
  function pos(v, i, t, rm) {
    let x = v.L.x[i], y = v.L.y[i], a = 1;
    if (v.morph && !rm) {
      const p = clamp((t - v.morph.start - (i / v.ctx.data.shows.length) * 250) / 1750, 0, 1), e = HUB.motion.easeInOut(p);
      x = HUB.lerp(v.morph.x[i], x, e); y = HUB.lerp(v.morph.y[i], y, e);
    }
    if (v.rain && !rm) {
      const col = v.L.col ? v.L.col(v.ctx.data.shows[i]) : 0;
      const local = t - v.rain - col * RAIN_STAGGER;
      // Not-yet-fallen dots sit in place at low alpha, so the chart's shape reads from frame one.
      if (local < 0) return [x, y, 0.15];
      const s = HUB.motion.settle(local);
      y = HUB.lerp(y - v.L.H * 0.7, y, s); a = clamp(local / 200, 0, 1);
    }
    if (v.pointer && !rm) {
      const dx = x - v.pointer.x, dy = y - v.pointer.y, d = Math.hypot(dx, dy), R = 70;
      if (d < R && d > 0.01) { const f = Math.pow(1 - d / R, 2) * 7; x += (dx / d) * f; y += (dy / d) * f; }
    }
    if (v.ripple && !rm) {
      const dx = x - v.ripple.x, dy = y - v.ripple.y, d = Math.hypot(dx, dy);
      const front = ((t - v.ripple.t) / HUB.motion.T.bar) * Math.max(v.W, v.L.H) * 1.2, w = 40;
      const k = 1 - Math.abs(d - front) / w;
      if (k > 0 && d > 0.01) { const f = k * 5 * (1 - front / (Math.max(v.W, v.L.H) * 1.2)); x += (dx / d) * f; y += (dy / d) * f; }
    }
    return [x, y, a];
  }

  function draw(v, t, still) {
    if (solid(v)) { E3.draw(v, t, still); return; }
    const g = v.g, D = v.ctx.data, P = v.ctx.palette, rm = HUB.env.reducedMotion || !!still, r = Math.max(0.6, v.L.r);
    g.clearRect(0, 0, v.W, v.L.H);
    g.font = '11px "IBM Plex Mono", monospace';
    for (const tl of v.L.tiles) {
      g.fillStyle = P.groundFill; g.globalAlpha = 0.35; g.fillRect(tl.x, tl.y, tl.w, tl.h); g.globalAlpha = 1;
      if (tl.w > 30) { g.fillStyle = P.textMuted; g.textAlign = 'left'; g.fillText(tl.label === '?' ? 'n/a' : tl.label, tl.x + 3, tl.y + tl.h - 4); }
    }
    g.fillStyle = P.textMuted;
    for (const lb of v.L.labels) { g.textAlign = lb.align; g.fillText(lb.text, lb.x, lb.y); }
    const bloomP = v.bloom && !rm ? clamp((t - v.bloom) / HUB.motion.T.bar, 0, 1) : 1;
    const dimOthers = bloomP < 1 ? 0.4 : 1;
    const by = fillBy(v), R = v.L.pitch * 0.48, sheet = R < G.SMALL_BELOW ? null : sheetFor(v, R, by);
    for (const s of D.shows) {
      const p = pos(v, s.i, t, rm);
      if (!p) continue;
      const off = (v.opera && !s.opera) || (v.jams && !s.allTimers) || (v.lit && !v.lit.has(s.i));
      g.globalAlpha = p[2] * (off ? 0.16 : 1) * (s.i === v.best ? 1 : dimOthers);
      drawNight(g, P, s, v.prints[s.i], p[0], p[1], R, by, sheet);
    }
    g.globalAlpha = 1;
    markers(v, t, rm, r);
  }

  // The whole fingerprints at this size and fill, drawn once and kept until either changes.
  function sheetFor(v, R, by) {
    const m = v.g.getTransform(), px = Math.hypot(m.a, m.b), key = `${R}|${by}|${px}`;
    if (!v.sheet || v.sheet.key !== key) v.sheet = { key, art: G.sheet(v.prints, R, v.ctx.palette, by, px) };
    return v.sheet.art;
  }

  function ring(g, x, y, rad, color, w, a = 1) {
    g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.arc(x, y, rad, 0, 7); g.stroke(); g.globalAlpha = 1;
  }

  function markers(v, t, rm, r) {
    const g = v.g, P = v.ctx.palette;
    const pulse = rm ? 0 : ((t % (HUB.motion.T.bar * 4)) / HUB.motion.T.bar);
    for (const i of v.tops) {
      const p = pos(v, i, t, rm); if (!p) continue;
      ring(g, p[0], p[1], r + 1.6, P.return, 1);
      if (!v.clickedTop && pulse < 1) ring(g, p[0], p[1], r + 3.4 + pulse * 8, P.return, 1, 1 - pulse);
      else ring(g, p[0], p[1], r + 3.4, P.return, 1, 0.8);
    }
    if (v.bloom && !rm) bloom(v, t, r);
    const show = HUB.store.get().show;
    if (show >= 0) {
      const p = pos(v, show, t, rm);
      if (p) {
        let x = p[0], y = p[1];
        if (v.nowFrom && !rm) { const s = HUB.motion.settle(t - v.nowAt); x = HUB.lerp(v.nowFrom[0], x, s); y = HUB.lerp(v.nowFrom[1], y, s); }
        ring(g, x, y, r + 4, P.now, 2);
      }
    }
    if (v.hover >= 0) { const p = pos(v, v.hover, t, rm); if (p) lens(v, v.hover, p[0], p[1], r); }
  }

  // The night under the pointer drawn whole over its place, big enough to read its ring of songs.
  function lens(v, i, x, y, r) {
    const g = v.g, P = v.ctx.palette, f = v.prints[i], R = Math.max(LENS, v.L.pitch * 0.48);
    if (!f || !f.songs) { ring(g, x, y, r + 2.5, P.text, 1); return; }
    g.globalAlpha = 1; g.fillStyle = P.surface;
    g.beginPath(); g.arc(x, y, R + 2, 0, 7); g.fill();
    G.draw(g, f, x, y, R, P, fillBy(v));
    ring(g, x, y, R + 2, P.text, 1);
  }

  // PEAK bloom: a golden-angle chrysanthemum around the best show, once per session, then it settles to its ring.
  function bloom(v, t, r) {
    const p = clamp((t - v.bloom) / HUB.motion.T.bar, 0, 1), g = v.g, peak = v.ctx.palette.peak;
    if (p >= 1) return;
    const c = pos(v, v.best, t, false); if (!c) return;
    const grow = Math.sin(Math.PI * p), R = (16 + v.L.pitch * 3) * grow;
    g.globalCompositeOperation = 'screen';
    for (let k = 1; k <= 89; k++) {
      const ang = k * 2.39996, rad = R * Math.sqrt(k / 89);
      g.fillStyle = peak[k % 7]; g.globalAlpha = 0.85 * grow;
      g.beginPath(); g.arc(c[0] + Math.cos(ang) * rad, c[1] + Math.sin(ang) * rad, 1 + 1.6 * (1 - k / 89), 0, 7); g.fill();
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }

  function busy(v, t) {
    // In the solid the night pointed at keeps its pulses running along the lines to its look-alikes.
    if (solid(v)) return v.solid.sky.busy(t) || v.hover >= 0;
    if (v.morph && t - v.morph.start < 2000) return true;
    if (v.rain && t - v.rain < 31 * RAIN_STAGGER + 1200) return true;
    if (v.ripple && t - v.ripple.t < HUB.motion.T.bar) return true;
    if (v.bloom && t - v.bloom < HUB.motion.T.bar) return true;
    if (v.nowFrom && t - v.nowAt < 900) return true;
    return !!v.pointer;
  }

  // The legend, the canvas's label and the panel to match what fills the discs.
  function setFill(v) {
    const by = fillBy(v), three = solid(v);
    v.ratedBtn.setAttribute('aria-pressed', String(v.rated));
    v.legendRating.forEach((n) => { n.hidden = by !== 'rating'; });
    v.legendRarity.forEach((n) => { n.hidden = by !== 'rarity'; });
    v.legendFamilies.forEach((n) => { n.hidden = by !== 'era'; });
    v.legendSolid.forEach((n) => { n.hidden = !three; });
    v.legendClock.forEach((n) => { n.hidden = v.layout !== 'clock'; });
    v.legendEras.forEach((n) => { n.hidden = v.layout !== 'eras'; });
    for (const n of [...v.legendFlat, v.legendTops, v.legendEmpty]) n.hidden = three;
    v.depthRow.hidden = v.layout !== 'clock';
    v.faceBtn.parentNode.hidden = !three;
    const fill = by === 'era' ? 'drummer era, in families of nights whose setlists read alike' : by === 'rarity' ? 'how rare its setlist was' : 'fan rating';
    const depth = E3.DEPTHS.find((d) => d.id === v.depth).label;
    v.cv.setAttribute('aria-label', v.layout === 'clock'
      ? `Every counted Disco Biscuits night as a light in the shape of the site's mark, filled by ${fill}: clockwise from the top the years, hub to rim the date within the year, nearer you a higher ${depth} for its year. Left and right arrows walk the nights by date; Enter picks one; [ and ] turn it, + and − zoom.`
      : three ? `Every counted Disco Biscuits night as a light in the shape of the site's mark, filled by ${fill}: a piece of the mark per era, nights whose setlists read alike together inside it. Left and right arrows walk the nights by date; Enter picks one; [ and ] turn it, + and − zoom.`
        : `Every Disco Biscuits show as its fingerprint, a disc filled by ${fill}. Arrow keys move between nights; Enter picks one.`);
    renderPanel(v);
  }

  // Fill the discs by fan rating or by setlist rarity.
  function setRated(v, on) {
    v.rated = on;
    setFill(v);
  }

  // Dim every night without an all-timer, or bring them all back.
  function setJams(v, on) {
    v.jams = on;
    v.jamBtn.setAttribute('aria-pressed', String(on));
  }

  function setLayout(v, name) {
    if (name === v.layout) return;
    const prev = solid(v) ? null : v.L;
    v.layout = name;
    v.switchBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === name)));
    setFill(v);
    size(v);
    if (solid(v)) E3.arrange(v);
    if (still()) { draw(v, 0, true); return; }
    // From the solid to a wall the nights fall into place; between two walls they move across.
    if (!solid(v)) { v.morph = prev ? { start: performance.now(), x: prev.x, y: prev.y } : null; v.rain = prev ? null : performance.now(); }
    HUB.clock.wake();
  }

  // The clock's fact toward the reader: the nights move to their new depths.
  function setDepth(v, id) {
    v.depth = id;
    v.depthBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.depth === id)));
    setFill(v);
    if (solid(v)) E3.arrange(v);
    redrawNow(v);
  }

  // No frames will come: under reduced motion, or once the clock has stopped the loop for good.
  const still = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
  function redrawNow(v) { if (still()) draw(v, 0, true); else HUB.clock.wake(); }

  function mount(v, ctx) {
    const off = [];
    const on = (node, ev, fn, opts) => { node.addEventListener(ev, fn, opts); off.push(() => node.removeEventListener(ev, fn, opts)); };
    v.switchBtns.forEach((b) => on(b, 'click', () => setLayout(v, b.dataset.layout)));
    v.depthBtns.forEach((b) => on(b, 'click', () => setDepth(v, b.dataset.depth)));
    on(v.faceBtn, 'click', () => { v.solid.sky.home(); v.solid.sky.touch(); redrawNow(v); });
    on(v.operaBtn, 'click', () => { v.opera = !v.opera; v.operaBtn.setAttribute('aria-pressed', String(v.opera)); draw(v, performance.now(), still()); });
    on(v.jamBtn, 'click', () => { setJams(v, !v.jams); draw(v, performance.now(), still()); });
    on(v.ratedBtn, 'click', () => { setRated(v, !v.rated); draw(v, performance.now(), still()); });
    const local = (e) => { const b = v.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const redraw = () => redrawNow(v);
    const at = (x, y) => (solid(v) ? E3.find(v, x, y) : find(v, x, y));
    // In the solid: drag to turn it, the wheel (once it has been clicked) to zoom, a double click to fly in.
    on(v.cv, 'pointerdown', (e) => { if (solid(v)) E3.down(v, e); });
    on(v.cv, 'wheel', (e) => { if (solid(v) && E3.wheel(v, e)) redraw(); }, { passive: false });
    on(v.cv, 'dblclick', (e) => { const i = solid(v) ? at(...local(e)) : -1; if (i >= 0) { E3.flyTo(v, i); redraw(); } });
    on(document, 'pointerdown', (e) => { if (!v.stage.contains(e.target)) v.solid.armed = false; });
    on(v.cv, 'pointermove', (e) => {
      const [x, y] = local(e);
      if (solid(v) && E3.move(v, e)) { v.hover = -1; v.cv.style.cursor = 'grabbing'; ctx.tip.hide(); renderPanel(v); redraw(); return; }
      const i = at(x, y);
      v.hover = i;
      v.cv.style.cursor = i >= 0 ? 'pointer' : solid(v) ? 'grab' : 'default';
      if (i >= 0) showTipFor(ctx, ctx.data.shows[i], e.clientX, e.clientY);
      else ctx.tip.hide();
      if (solid(v)) v.solid.sky.S.held = e.pointerType === 'mouse';
      else if (e.pointerType === 'mouse' || e.buttons) v.pointer = { x, y };
      renderPanel(v);
      redraw();
    });
    on(v.cv, 'pointerleave', () => { v.solid.sky.S.held = false; v.hover = -1; v.pointer = null; ctx.tip.hide(); renderPanel(v); redraw(); });
    // Arrow keys walk the nights by where they sit, reading each in the panel; Enter picks one.
    on(v.cv, 'keydown', (e) => {
      if (e.key === 'Enter' && v.hover >= 0) { choose(v, v.hover); return; }
      if (!(solid(v) ? E3.key(v, e) : step(v, e.key))) return;
      e.preventDefault();
      renderPanel(v);
      redraw();
    });
    on(v.cv, 'blur', () => { if (v.pointer) return; v.hover = -1; renderPanel(v); redraw(); });
    // A tap has no hover: pin the tooltip on the tapped dot instead of letting it vanish unseen.
    on(v.cv, 'pointerup', (e) => {
      if (solid(v)) v.turned = E3.dragged(v);
      if (e.pointerType === 'mouse' || v.turned) return;
      const i = at(...local(e));
      if (i >= 0) showTipFor(ctx, ctx.data.shows[i], e.clientX, e.clientY, { pin: true });
    });
    on(v.cv, 'click', (e) => {
      if (v.turned) { v.turned = false; return; }
      const i = at(...local(e));
      if (i >= 0) choose(v, i);
    });
    on(v.panel, 'click', (e) => {
      const mark = e.target.closest('[data-mark]');
      if (mark) { HUB.attended.press(mark); return; }
      const b = e.target.closest('[data-open]');
      if (b) HUB.hub.openShow(+b.dataset.open);
    });
    const unsub = ctx.store.subscribe(['show'], () => {
      renderPanel(v);
      if (still()) { draw(v, 0, true); return; }
      v.nowAt = performance.now();
      v.nowFrom = v.lastNow || null;
      HUB.clock.wake();
    });
    return {
      loop: true,
      frame(t) {
        if (solid(v)) {
          if (!v.seen) { v.seen = true; v.solid.sky.intro(); }
          draw(v, t);
          return busy(v, t);
        }
        if (!v.seen) {
          v.seen = true;
          v.rain = t;
          if (!sessionBloomed) { sessionBloomed = true; v.bloom = t + 31 * RAIN_STAGGER + 400; }
        }
        draw(v, t);
        const show = HUB.store.get().show;
        if (show >= 0) v.lastNow = [v.L.x[show], v.L.y[show]];
        const more = busy(v, t);
        if (!more && !v.clickedTop) HUB.clock.wakeAt(HUB.motion.T.bar * 4 - (t % (HUB.motion.T.bar * 4)));
        return more || (!v.clickedTop && (t % (HUB.motion.T.bar * 4)) < HUB.motion.T.bar);
      },
      update(st, changed) { if (changed.includes('motion')) draw(v, HUB.env.reducedMotion ? 0 : performance.now(), still()); },
      // The home screen's year door: light one year's nights.
      showYear(y) { light(v, ctx.derived.countable().filter((s) => s.year === y)); HUB.clock.wake(); },
      resize() { size(v); draw(v, performance.now(), still()); },
      still() { draw(v, performance.now(), true); },
      destroy() { off.forEach((f) => f()); unsub(); v.pointer = null; v.hover = -1; v.rain = null; v.morph = null; draw(v, 1e12); },
    };
  }
  // A click or Enter on night i: a ripple from it, any Try's highlight cleared, and the night picked.
  function choose(v, i) {
    if (v.tops.has(i)) v.clickedTop = true;
    if (!solid(v)) v.ripple = { x: v.L.x[i], y: v.L.y[i], t: performance.now() };
    v.lit = null;
    HUB.hub.clearTry();
    if (v.ctx.data.shows[i].tracks.length) pick(v, i, 'every-show');
    redrawNow(v);
  }

  // The nearest night the way an arrow key points, or, with none read yet, the night loaded.
  const DIRS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  function step(v, key) {
    const d = DIRS[key];
    if (!d) return false;
    const { x: X, y: Y } = v.L, loaded = Math.max(0, HUB.store.get().show);
    if (v.hover < 0) { v.hover = loaded; return true; }
    const from = v.hover;
    let best = -1, cost = Infinity;
    for (let i = 0; i < X.length; i++) {
      const dx = X[i] - X[from], dy = Y[i] - Y[from], along = dx * d[0] + dy * d[1];
      if (along <= 0.5) continue;
      const c = along + 3 * Math.abs(dx * d[1] - dy * d[0]);
      if (c < cost) { cost = c; best = i; }
    }
    if (best >= 0) v.hover = best;
    return true;
  }

  let sessionBloomed = false;
  // The page starts with a night loaded so every view has something to draw. The panel stays empty until
  // the reader, a link or another view has chosen one.
  let userPicked = false;
  HUB.store.subscribe(['show'], (st, changed, source) => { if (source !== 'init') userPicked = true; });

  const place = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');

  // Light a set of shows and dim the rest.
  function light(v, shows) {
    v.lit = shows ? new Set(shows.map((s) => s.i)) : null;
    setJams(v, false);
    if (still()) draw(v, 0, true);
  }

  // The smallest hook for another module (search) to light a set of shows and open one of them,
  // the same way a Try button does.
  HUB.everyShowApi = { light, pick };

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December'];

  // Every night played on today's month and day, any year. Only nights with a setlist count toward a rating,
  // and "rated highest" waits for two rated nights to compare.
  function onThisDay(v, ctx) {
    const now = new Date(), mmdd = String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    const day = `${MONTHS[now.getMonth()]} ${now.getDate()}`;
    const { shows, sets, best, open } = ctx.derived.onThisDay(mmdd);
    if (!shows.length) {
      light(v, null);
      draw(v, performance.now(), still());
      return `No show on record was played on ${day}, in any year.`;
    }
    light(v, shows);
    if (open) pick(v, open.i, 'try');
    const years = shows.map((s) => s.date.slice(0, 4));
    const head = shows.length === 1 ? `One show on ${day}: ${years[0]} at ${place(shows[0])}.`
      : years[0] === years[years.length - 1] ? `${shows.length} shows on ${day}, all in ${years[0]}.`
        : `${shows.length} shows on ${day}, from ${years[0]} to ${years[years.length - 1]}.`;
    if (best) return `${head} Fans rate ${best.date.slice(0, 4)} at ${place(best)} highest.`;
    return sets.length ? head : `${head} No setlist for ${shows.length === 1 ? 'it' : 'any of them'} in the archive.`;
  }

  // The newest night that can be scored, read against every scored night. It stops at that
  // frontier rather than the newest date, which may have no setlist or too little of one.
  function newestRarity(v, ctx) {
    const { ranked, frontier: x } = ctx.derived.rarity();
    setRated(v, false);
    if (!x) { light(v, null); draw(v, performance.now(), still()); return 'No night has enough of a setlist to be scored.'; }
    light(v, [x.show]); pick(v, x.show.i, 'try');
    draw(v, performance.now(), still());
    const commoner = ranked.filter((r) => r.avg < x.avg).length;
    return `The newest scored night, ${x.show.date} at ${place(x.show)}: its songs had gone ${x.avg.toFixed(1)} setlists unplayed on average, rarer than ${Math.round((100 * commoner) / ranked.length)}% of the ${HUB.fmt(ranked.length)} scored nights.`;
  }

  // The weekday whose nights hold the most all-timers, against the week's own rate. Like every
  // all-timer reading it stops at the newest charted night and counts counted setlists only.
  function hottestWeekday(v, ctx) {
    const a = ctx.derived.allTimers(), x = a.hottest;
    light(v, x ? a.counted.filter((s) => new Date(s.date + 'T00:00:00Z').getUTCDay() === x.day) : null);
    setJams(v, true);
    if (!x) { draw(v, performance.now(), still()); return 'Too few charted nights to read any weekday.'; }
    pick(v, x.best.i, 'try');
    draw(v, performance.now(), still());
    const coldest = a.weekdays.filter(Boolean).reduce((p, q) => (q.index < p.index ? q : p));
    return `${x.name}s: ${x.perNight.toFixed(2)} all-timers a night over ${HUB.fmt(x.shows)} nights, ${x.index.toFixed(2)}× the week's ${a.mean.toFixed(2)}. Coldest: ${coldest.name}s at ${coldest.index.toFixed(2)}×. Charted through ${a.frontier.date}.`;
  }

  const plural = (n, one, many = one + 's') => `${HUB.fmt(n)} ${n === 1 ? one : many}`;
  // The night that tops one fingerprint count, the earliest of a tie.
  const most = (v, key) => v.fp.prints.reduce((a, f) => (f[key] > a[key] ? f : a));

  const tries = [
    { label: 'On this day', run: onThisDay },
    { label: 'How rare was the newest night', run: newestRarity },
    { label: 'The hottest weekday', run: hottestWeekday },
    { label: 'Highest-rated night', run(v, ctx) {
      const s = ctx.data.shows[v.best];
      light(v, [s]); pick(v, s.i, 'try');
      return `${s.date} at ${place(s)}: ${s.avg.toFixed(2)} from ${s.votes} votes, the best of any night with 20 or more.`;
    } },
    { label: 'New Year’s Eve shows', run(v, ctx) {
      const nye = ctx.derived.countable().filter((s) => s.date.slice(5) === '12-31');
      light(v, nye);
      const best = nye.filter((s) => s.votes >= 5).reduce((a, b) => (b.avg > a.avg ? b : a), nye[0]);
      return `${nye.length} New Year’s Eve shows are lit. Fans rate ${best.date.slice(0, 4)} at ${place(best)} highest.`;
    } },
    { label: 'Longest run at one venue', run(v, ctx) {
      const run = ctx.derived.runs().reduce((a, b) => (b.nights > a.nights ? b : a));
      light(v, run.shows);
      const first = run.shows.find((s) => s.tracks.length);
      if (first) pick(v, first.i, 'try');
      return `${run.nights} nights in a row at ${run.venue.name}, ${run.from} to ${run.to}.`;
    } },
    { label: 'Most-taped night', run(v, ctx) {
      setLayout(v, 'tapes');
      const most = ctx.data.shows.reduce((a, b) => (b.tapes > a.tapes ? b : a));
      const tied = ctx.data.shows.filter((s) => s.tapes === most.tapes);
      light(v, tied); pick(v, most.i, 'try');
      return tied.length > 1
        ? `${tied.length} nights have ${most.tapes} tapes on relisten, more than any other. ${most.date} at ${place(most)} is one.`
        : `${most.date} at ${place(most)}: ${most.tapes} tapes on relisten, more than any other night.`;
    } },
    { label: 'The most songs in a night', run(v) {
      setLayout(v, 'date');
      const f = most(v, 'songs'), tied = v.fp.prints.filter((x) => x.songs === f.songs);
      light(v, tied.map((x) => x.show)); pick(v, f.show.i, 'try');
      return `${f.show.date} at ${place(f.show)}: ${plural(f.songs, 'song')}, ${HUB.fmt(f.segues)} segued into the next`
        + (tied.length > 1 ? `, one of ${tied.length} nights that long.` : ', the biggest disc on the wall.');
    } },
    { label: 'Most all-timers in a night', run(v) {
      setLayout(v, 'date');
      const f = most(v, 'allTimers'), some = v.fp.prints.filter((x) => x.allTimers);
      light(v, some.map((x) => x.show)); pick(v, f.show.i, 'try');
      return `${f.show.date} at ${place(f.show)}: ${plural(f.allTimers, 'all-timer')} of ${plural(f.songs, 'song')}. `
        + `${HUB.fmt(some.length)} nights hold at least one.`;
    } },
    { label: 'Most songs left unfinished', run(v) {
      setLayout(v, 'date');
      const f = most(v, 'open'), some = v.fp.prints.filter((x) => x.open);
      light(v, some.map((x) => x.show)); pick(v, f.show.i, 'try');
      return `${f.show.date} at ${place(f.show)}: ${plural(f.open, 'song')} left unfinished. `
        + `${HUB.fmt(some.length)} nights left at least one open.`;
    } },
    { label: 'The biggest family of look-alikes', alike: true, run(v) {
      setLayout(v, 'alike');
      const fam = v.fp.families()[0], dates = fam.map((f) => f.show.date).sort();
      const eras = HUB.lineup.eras.map((e, k) => [e.name, fam.filter((f) => f.era === k).length]).sort((a, b) => b[1] - a[1]);
      light(v, fam.map((f) => f.show)); pick(v, fam[0].show.i, 'try');
      return `${HUB.fmt(fam.length)} nights whose setlists read alike, from ${dates[0]} to ${dates[dates.length - 1]}; `
        + `${HUB.fmt(eras[0][1])} of them in the ${eras[0][0]}.`;
    } },
    { label: 'The nights between drummers', run(v, ctx) {
      setLayout(v, 'eras');
      const guests = HUB.lineup.eras[1], between = ctx.derived.countable().filter((s) => s.date >= guests.first && s.date <= guests.last);
      if (!between.length) { light(v, null); return 'No night on record falls between the two drummers.'; }
      light(v, between); pick(v, between[0].i, 'try');
      return `${between.length} nights between Sammy and Allen, with guest drummers, stand in the channel between the two eras: ${between.map((s) => s.date).join(', ')}.`;
    } },
    { label: 'Bridges between eras', run(v, ctx) {
      setLayout(v, 'eras');
      const e = E3.eras(ctx), b = E3.base(ctx), ends = new Set(e.links.filter((l) => l[2]).flatMap((l) => [l[0], l[1]]));
      light(v, [...ends].map((j) => b.list[j]));
      return `${HUB.fmt(e.bridges)} nights read most like a night from another era, joined to it across the channel in amber.`;
    } },
    { label: 'Surprise me', run(v, ctx) {
      const great = ctx.derived.setlists().filter((s) => s.countable && s.votes >= 10 && s.avg >= 4.5);
      const s = great[Math.floor(Math.random() * great.length)];
      light(v, [s]); pick(v, s.i, 'try');
      return `${s.date} at ${place(s)}, one of ${great.length} nights rated 4.5 or better.`;
    } },
  ];

  // The tile shows the real thing in miniature: the clock face on, every night its small disc.
  function art(ctx) {
    const cv = el('canvas', { class: 'tile-art', width: 492, height: 188, 'aria-hidden': 'true' });
    if (window.requestIdleCallback) requestIdleCallback(() => E3.art(ctx, cv), { timeout: 1500 });
    else setTimeout(() => E3.art(ctx, cv), 200);
    return cv;
  }

  HUB.register({ id: 'every-show', by: 'dommango', order: 3, group: 'shows', title: 'Every show',
    does: 'Every Biscuits show, visualized.',
    art, tries: tries.filter((t) => HUB.previewing || !t.alike), loop: true, reads: ['show'], poster, mount });
})();
