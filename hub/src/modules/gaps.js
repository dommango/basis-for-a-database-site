// Bust-outs: scroll through every setlist a song sat out, one at a time, until it gets busted out.
// An overdue song's gap is still open (`to` is null): the strip runs to the newest setlist instead.
(function () {
  const { el, fmt, clamp } = HUB;
  const PX = 7; // scroll pixels per show
  const RINGS = 46;

  // In the order they were played that night.
  function order(g) {
    const at = (song) => g.from.tracks.findIndex((t) => t.song === song);
    return [...g.songs].sort((a, b) => at(a) - at(b));
  }

  function names(ctx, g) {
    return order(g).map((i) => ctx.data.songs[i].title).join(' and ');
  }

  function markers(list, g) {
    const out = [];
    for (let k = 1; k <= g.len; k++) {
      const s = list[g.fromPos + k];
      const prev = list[g.fromPos + k - 1];
      if (s.date.slice(5) === '12-31') out.push({ k, text: `New Year’s Eve ${s.year} at ${s.venue.name}. Still not played.` });
      else if (s.year - prev.year >= 1 && s.year === 2004) out.push({ k, text: '2004–05: the band slows down. Few shows, and none of them bring it back.' });
      else if (s.year !== prev.year && s.year % 5 === 0) out.push({ k, text: `${s.year} begins. ${fmt(k)} setlists without it so far.` });
    }
    return out;
  }

  function poster(root, ctx) {
    const list = ctx.derived.setlists(), gaps = ctx.derived.gaps().filter((x) => x.len >= ctx.derived.BUSTOUT);
    if (!gaps.length) return HUB.tooThin(root, `No song on record sat out ${ctx.derived.BUSTOUT} setlists or more, so there is no bust-out to ride.`);
    const v = { ctx, list, rows: gaps, shown: 10, k: 0 };
    v.head = el('p', { class: 'lede sil-head' });
    v.count = el('div', { class: 'sil-count num', 'aria-hidden': 'true' });
    v.countLbl = el('div', { class: 'sil-count-lbl', text: 'setlists without it' });
    v.now = el('div', { class: 'sil-now mono' });
    v.mark = el('p', { class: 'sil-mark', 'aria-live': 'polite' });
    v.tunnel = el('canvas', { class: 'sil-tunnel', 'aria-hidden': 'true' });
    v.strip = el('canvas', { class: 'sil-strip', 'aria-hidden': 'true' });
    v.spacer = el('div', { class: 'sil-spacer' });
    v.track = el('div', { class: 'sil-track', tabindex: '0' }, [el('div', { class: 'sil-sticky' }, [v.strip, v.now, v.mark]), v.spacer]);
    v.skip = el('button', { type: 'button', class: 'btn', text: 'Skip to the bust-out' });
    v.openBtn = el('button', { type: 'button', class: 'link', text: 'Open the night it came back' });
    v.listEl = el('ol', { class: 'sil-list' });
    v.more = el('button', { type: 'button', class: 'link', text: `Show all ${v.rows.length} bust-outs` });
    root.append(v.head,
      el('div', { class: 'sil-stage' }, [v.tunnel, v.track, el('div', { class: 'sil-side' }, [v.count, v.countLbl, v.skip, v.openBtn])]),
      el('h2', { class: 'label sil-h', text: `Every bust-out of ${ctx.derived.BUSTOUT} setlists or more · click one to ride it` }),
      v.listEl, v.more);
    setGap(v, gaps[0]);
    v.k = v.last;
    render(v);
    return v;
  }

  // Ride a different gap: the strip, the counter and the markers all restart for that song.
  function setGap(v, g) {
    v.g = g;
    v.last = g.to ? g.len + 1 : g.len;
    v.marks = markers(v.list, g);
    v.title = names(v.ctx, g);
    if (g.to) {
      v.head.replaceChildren('They played ', el('b', { text: v.title }), ' on ', el('b', { text: g.from.date }), '. Then nothing — until they busted it out on ',
        el('b', { text: g.to.date }), ', after ', el('b', { text: fmt(g.len) }), ' setlists.');
    } else {
      v.head.replaceChildren('They last played ', el('b', { text: v.title }), ' on ', el('b', { text: g.from.date }), '. ', el('b', { text: fmt(g.len) }),
        ' setlists since, and still waiting', g.dusted ? ' — already at or past its usual gap.' : '.');
    }
    v.skip.textContent = g.to ? 'Skip to the bust-out' : 'Skip to the newest setlist';
    v.openBtn.hidden = !g.to;
    v.spacer.style.height = v.last * PX + 'px';
    v.track.setAttribute('aria-label', g.to ? `Scroll inside to travel through the ${fmt(g.len)} setlists between plays of ${v.title}`
      : `Scroll inside to travel through the ${fmt(g.len)} setlists since ${v.title} was last played`);
    v.track.scrollTop = 0;
    v.k = 0;
    renderList(v, v.shown);
    render(v);
  }

  function renderList(v, n) {
    const ctx = v.ctx;
    v.shown = n;
    v.listEl.replaceChildren(...v.rows.slice(0, n).map((g, i) => {
      const thumb = el('canvas', { class: 'sil-thumb', 'aria-hidden': 'true' });
      const row = el('li', {}, el('button', { type: 'button', class: 'sil-row', 'data-i': i, 'aria-pressed': String(g === v.g) }, [
        el('span', { class: 'num rk', text: String(i + 1) }),
        el('span', { class: 'st' }, [HUB.songDisc.make(ctx, order(g)[0], HUB.songDisc.SIZE.row), names(ctx, g)]),
        el('span', { class: 'num ln', text: fmt(g.len) + ' setlists' }), el('span', { class: 'mono dt muted', text: `${g.from.date} → ${g.to.date}` }), thumb]));
      if (!HUB.env.finePointer) HUB.preview.draw(thumb, g.to, ctx, 160, 60);
      return row;
    }));
    v.more.hidden = n >= v.rows.length;
  }

  function render(v) {
    const { g, list, ctx } = v, P = ctx.palette, k = v.k;
    const done = k >= v.last, back = done && !!g.to;
    v.count.textContent = fmt(Math.min(k, g.len));
    v.count.classList.toggle('back', back);
    const s = list[g.fromPos + clamp(k, 1, v.last)];
    v.countLbl.textContent = back ? `setlists without it, then back on ${g.to.date}` : done ? `setlists without it, through ${s.date}` : 'setlists without it';
    v.now.textContent = `${s.date}  ${[s.venue.name, s.venue.city].filter(Boolean).join(', ')}`;
    const passed = v.marks.filter((m) => m.k <= k).pop();
    v.mark.textContent = back ? `${g.to.date}, ${g.to.venue.name}: ${v.title} busted out after ${fmt(g.len)} setlists.`
      : done ? `${s.date}, the newest setlist: still no ${v.title}, ${fmt(g.len)} setlists on.`
        : passed ? passed.text : 'Scroll inside the strip. Every step is one show.';
    // Strip: the visible window of shows as dots; the route fills behind you.
    const W = v.strip.clientWidth || 300, H = 64, gg = HUB.setCanvasSize(v.strip, W, H);
    const span = Math.ceil(W / 9), first = k - Math.floor(span * 0.7);
    for (let j = 0; j < span; j++) {
      const idx = first + j;
      if (idx < 0 || idx > v.last) continue;
      const x = j * 9 + 4, sh = list[g.fromPos + idx], isEnd = idx === 0 || (idx === v.last && !!g.to);
      gg.fillStyle = isEnd ? P.return : idx <= k ? P.ground : P.rule;
      gg.beginPath(); gg.arc(x, H / 2, isEnd ? 4 : 2.2, 0, 7); gg.fill();
      if (sh.date.slice(5) === '12-31') { gg.fillStyle = P.textMuted; gg.fillRect(x - 0.5, H / 2 + 8, 1, 8); }
    }
    gg.fillStyle = P.now; const cx = (k - first) * 9 + 4; gg.fillRect(cx - 1, 8, 2, H - 16);
    tunnel(v, k / v.last);
  }

  // Tunnel: one ring per ~28 shows, fading from ash to RETURN amber as the return gets closer.
  function tunnel(v, p) {
    const cv = v.tunnel;
    if (cv.offsetParent === null) return;
    const W = cv.clientWidth || 300, H = cv.clientHeight || 420, g = HUB.setCanvasSize(cv, W, H), P = v.ctx.palette;
    const cam = p * RINGS, R = Math.min(W, H) * 0.08;
    const ash = d3.rgb(P.ground), amber = d3.rgb(P.return);
    for (let i = RINGS; i >= 1; i--) {
      const dz = i - cam + 0.6;
      if (dz <= 0.05) continue;
      const r = R / dz * 4, t = i / RINGS;
      if (r > Math.max(W, H)) continue;
      g.strokeStyle = d3.interpolateRgb(ash, amber)(t * t);
      g.globalAlpha = clamp(1 - dz / 14, 0.08, 1);
      g.lineWidth = i === RINGS ? 3 : 1.2;
      g.beginPath(); g.arc(W / 2, H / 2, r, 0, 7); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f, o) => { n.addEventListener(e, f, o); off.push(() => n.removeEventListener(e, f, o)); };
    let flashed = false;
    const fromScroll = () => {
      const max = v.track.scrollHeight - v.track.clientHeight;
      v.k = Math.round(clamp(v.track.scrollTop / Math.max(1, max), 0, 1) * v.last);
      render(v);
      if (v.k >= v.last && v.g.to && !flashed) {
        flashed = true;
        if (!HUB.env.reducedMotion) HUB.clock.animate(HUB.motion.T.step * 3, (p) => { v.count.style.transform = `scale(${1 + 0.22 * (1 - p)})`; });
      }
      if (v.k < v.last) flashed = false;
    };
    on(v.track, 'scroll', fromScroll, { passive: true });
    on(v.skip, 'click', () => { v.track.scrollTop = v.track.scrollHeight; });
    on(v.more, 'click', () => renderList(v, v.rows.length));
    on(v.listEl, 'click', (e) => {
      const b = e.target.closest('.sil-row'); if (!b) return;
      setGap(v, v.rows[+b.dataset.i]);
      v.head.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
    });
    on(v.openBtn, 'click', () => HUB.hub.openShow(v.g.to.i));
    on(v.listEl, 'pointermove', (e) => {
      const b = e.target.closest('.sil-row');
      if (!b || !HUB.env.finePointer) { HUB.preview.hide(); return; }
      const g = v.rows[+b.dataset.i];
      HUB.preview.float(g.to, ctx, e, `${g.to.date} · busted out after ${fmt(g.len)} setlists`);
    });
    on(v.listEl, 'pointerleave', () => HUB.preview.hide());
    // Start at the beginning of the silence when the reader arrives; the poster shows the end state.
    if (v.track.scrollTop === 0) { v.k = 0; render(v); }
    return {
      resize() { render(v); },
      destroy() { off.forEach((f) => f()); HUB.preview.hide(); },
    };
  }

  // The most overdue song, ridden to the newest setlist, and the two waiting next longest.
  function mostOverdue(v) {
    const d = v.ctx.derived, rows = d.overdue(), name = (g) => v.ctx.data.songs[g.song].title;
    if (!rows.length) return `No song on ${fmt(d.OVERDUE_MIN)} setlists or more is waiting on a bust-out.`;
    const [top, ...next] = rows;
    setGap(v, top);
    const then = next.slice(0, 2).map((g) => `${name(g)} ${fmt(g.len)}`).join(' and ');
    return `Most overdue of songs played ${fmt(d.OVERDUE_MIN)}+ times: ${name(top)}, ${fmt(top.len)} setlists since ${top.from.date}`
      + `${top.dusted ? ', already at or past its usual gap' : ''}.${then ? ` Next: ${then}.` : ''}`;
  }

  const said = (v, g) => `${names(v.ctx, g)} busted out on ${g.to.date}, after ${fmt(g.len)} setlists away since ${g.from.date}.`;
  const tries = [
    { label: 'Most overdue now', run: mostOverdue },
    { label: 'The longest wait of all', run(v) { setGap(v, v.rows[0]); return said(v, v.rows[0]); } },
    { label: 'The most recent comeback', run(v) {
      const g = v.rows.reduce((a, b) => (b.to.date > a.to.date ? b : a));
      setGap(v, g);
      return said(v, g);
    } },
    { label: 'The earliest song to vanish', run(v) {
      const g = v.rows.reduce((a, b) => (b.from.date < a.from.date ? b : a));
      setGap(v, g);
      return said(v, g);
    } },
  ];

  // The tile: the longest silence any song broke, on a line of every setlist: its plays, the gap bracketed,
  // and the night it came back.
  function art(ctx) {
    const list = ctx.derived.setlists(), gap = ctx.derived.gaps()[0];
    if (!gap) return HUB.tileArt([]);
    const n = list.length, x = (pos) => HUB.tileX(pos, n);
    const plays = list.flatMap((s, pos) => (pos !== gap.toPos && s.tracks.some((t) => t.song === gap.song) ? [pos] : []));
    return HUB.tileArt([
      ['line', { x1: 6, y1: 30, x2: 114, y2: 30, stroke: 'var(--rule)', 'stroke-width': 0.8 }],
      ...plays.map((pos) => ['line', { x1: x(pos), y1: 26, x2: x(pos), y2: 34, stroke: 'var(--text)', 'stroke-width': 0.9 }]),
      ['path', { d: `M${x(gap.fromPos)} 16 H${x(gap.toPos)} M${x(gap.fromPos)} 12 V20 M${x(gap.toPos)} 12 V20`, fill: 'none', stroke: 'var(--return)', 'stroke-width': 0.9 }],
      ['circle', { cx: x(gap.toPos), cy: 30, r: 3, fill: 'var(--return)' }],
    ]);
  }

  HUB.register({ id: 'bust-outs', by: 'dommango', order: 11, group: 'songs', title: 'Bust-outs', does: 'Songs that vanished, then busted out.',
    how: 'Pick a song from the list, then scroll inside the strip to sit through every setlist it missed.',
    art, tries, poster, mount });
})();
