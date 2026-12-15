// Song timelines: the catalogue, song by year. Three SEGUE fill steps for plays per year; RETURN fill marks a
// year a song came back after two or more silent years. The Spotlight lens prints the counts under the colours.
(function () {
  const { el, fmt, clamp } = HUB;
  let YEARS = [];
  const SORTS = { debut: 'debut', plays: 'plays', dark: 'longest dark', alive: 'still played' };
  // The header above the rows: drummer-era names on the first line, years on the second.
  const TOP = 34;

  // Which songs' kind-filter button value maps to which songs[].kind.
  const KIND_FILTER = { originals: 'original', covers: 'cover', mashups: 'mashup' };

  function allRows(ctx) {
    return [...ctx.derived.songYearly()].map(([song, ym]) => {
      const yrs = [...ym.keys()].sort((a, b) => a - b);
      let dark = 0;
      for (let i = 1; i < yrs.length; i++) dark = Math.max(dark, yrs[i] - yrs[i - 1] - 1);
      return { song, ym, title: ctx.data.songs[song].title, kind: ctx.data.songs[song].kind,
        total: [...ym.values()].reduce((a, b) => a + b, 0), debut: yrs[0], last: yrs[yrs.length - 1], dark };
    });
  }
  const order = {
    debut: (a, b) => a.debut - b.debut || b.total - a.total,
    plays: (a, b) => b.total - a.total,
    dark: (a, b) => b.dark - a.dark || b.total - a.total,
    alive: (a, b) => b.last - a.last || b.total - a.total,
  };

  // The picked song (from search, a click, or another view) always gets a row, even outside the
  // top 36 or the 50-plus filter. Pass pin = null to see only the filter's own rows.
  function pickRows(v, pin = HUB.store.get().song) {
    let rows = v.all.filter((r) => v.kind === 'all' || r.kind === KIND_FILTER[v.kind]);
    rows = rows.sort((a, b) => b.total - a.total);
    rows = v.size === 'top' ? rows.slice(0, 36) : rows.filter((r) => r.total >= 50);
    const picked = v.all.find((r) => r.song === pin);
    if (picked && !rows.includes(picked)) rows.push(picked);
    return rows.sort(order[v.sort]);
  }

  function seg(label, opts, cur, key) {
    return el('div', { class: 'switch', role: 'group', 'aria-label': label },
      Object.entries(opts).map(([k, t]) => el('button', { type: 'button', 'data-key': key, 'data-val': k, 'aria-pressed': String(k === cur), text: t })));
  }

  function poster(root, ctx) {
    const { Y0, Y1 } = ctx.derived.range();
    YEARS = Array.from({ length: Y1 - Y0 + 1 }, (_, i) => Y0 + i);
    const v = { ctx, all: allRows(ctx), size: 'top', sort: 'debut', kind: 'all', numbers: false, lens: null, ypos: new Map(), top: TOP };
    v.takes = HUB.longestTakes(ctx);
    v.coversPanel = HUB.coversByArtistPanel(ctx);
    v.cv = el('canvas', { role: 'img', 'aria-label': 'Plays per year for the most-played songs' });
    v.stage = el('div', { class: 'stage scroll-x life-stage', 'data-tip-anchor': '' }, v.cv);
    v.numBtn = el('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', text: 'Show numbers' });
    const P = ctx.palette;
    root.append(
      el('div', { class: 'life-controls' }, [seg('Songs shown', { top: 'top 36', all: '50+ plays' }, 'top', 'size'),
        seg('Sort by', SORTS, 'debut', 'sort'),
        seg('Which songs', { all: 'all', originals: 'originals', covers: 'covers', mashups: 'mashups' }, 'all', 'kind'), v.numBtn]),
      v.coversPanel.root,
      el('p', { class: 'view-hint', text: 'Each row is a song. Click one to follow it.' }),
      v.stage,
      el('div', { class: 'legend' }, [
        el('span', {}, [el('i', { style: { background: P.segueFill, opacity: 0.35, borderRadius: 0 } }), '1–3 plays']),
        el('span', {}, [el('i', { style: { background: P.segueFill, opacity: 0.65, borderRadius: 0 } }), '4–9']),
        el('span', {}, [el('i', { style: { background: P.segueFill, borderRadius: 0 } }), '10 or more']),
        el('span', {}, [el('i', { style: { background: P.returnFill, borderRadius: 0 } }), 'back after 2+ silent years'])]),
      v.takes.root);
    v.takes.render(HUB.store.get().song);
    v.rows = pickRows(v);
    layout(v);
    v.rows.forEach((r, i) => v.ypos.set(r.song, i));
    draw(v);
    return v;
  }

  function layout(v) {
    const avail = v.stage.clientWidth || 900;
    v.lw = Math.min(200, Math.max(116, avail * 0.22));
    v.cw = Math.max(14, (avail - v.lw - 12) / YEARS.length);
    v.rh = v.rows.length > 40 ? 14 : 18;
    v.W = Math.round(v.lw + v.cw * YEARS.length + 12);
    v.H = v.rows.length * v.rh + TOP + 6;
    v.g = HUB.setCanvasSize(v.cv, v.W, v.H);
    v.cv.style.width = v.W + 'px';
  }

  // A song's title cut to the label column's width, so a long one on a phone ends in … rather than off the canvas's edge.
  function fit(g, title, w) {
    if (title.length <= 24 && g.measureText(title).width <= w) return title;
    let n = Math.min(title.length - 1, 23);
    while (n > 1 && g.measureText(title.slice(0, n) + '…').width > w) n--;
    return title.slice(0, n) + '…';
  }

  function cell(v, r, y) {
    const n = r.ym.get(y) || 0;
    let prev = null;
    for (const yy of r.ym.keys()) if (yy < y && (prev === null || yy > prev)) prev = yy;
    return { n, comeback: n > 0 && prev !== null && y - prev >= 3 };
  }

  function draw(v) {
    const g = v.g, P = v.ctx.palette, song = HUB.store.get().song;
    g.clearRect(0, 0, v.W, v.H);
    HUB.drawEraBands(g, v.ctx.derived.eras(), (p) => v.lw + (p - YEARS[0] + 0.5) * v.cw, 0, v.H, P, v.ctx.derived.stretches());
    g.font = '11px "IBM Plex Mono", monospace';
    g.fillStyle = P.textMuted; g.textAlign = 'center';
    YEARS.forEach((y, i) => { if (y % 5 === 0) g.fillText(String(y), v.lw + i * v.cw + v.cw / 2, TOP - 8); });
    for (const r of v.rows) {
      const yy = TOP + v.ypos.get(r.song) * v.rh;
      g.textAlign = 'right'; g.fillStyle = r.song === song ? P.now : P.text;
      g.fillText(fit(g, r.title, v.lw - 12), v.lw - 8, yy + v.rh * 0.7);
      YEARS.forEach((y, i) => {
        const { n, comeback } = cell(v, r, y), x = v.lw + i * v.cw + 1;
        if (n) {
          g.fillStyle = comeback ? P.returnFill : P.segueFill;
          g.globalAlpha = comeback ? 1 : n >= 10 ? 1 : n >= 4 ? 0.65 : 0.35;
          g.fillRect(x, yy + 1, v.cw - 2, v.rh - 2);
        } else { g.strokeStyle = P.rule; g.globalAlpha = 0.35; g.strokeRect(x + 0.5, yy + 1.5, v.cw - 3, v.rh - 3); }
        g.globalAlpha = 1;
      });
      if (r.song === song) { g.strokeStyle = P.now; g.lineWidth = 1.5; g.strokeRect(v.lw - 1, yy, v.cw * YEARS.length + 1, v.rh); g.lineWidth = 1; }
    }
    numbers(v);
  }

  // The lens: inside a soft circle around the pointer (or everywhere, with "Show numbers"), print each count.
  function numbers(v) {
    if (!v.lens && !v.numbers) return;
    const g = v.g, P = v.ctx.palette;
    g.save();
    if (!v.numbers) {
      g.beginPath(); g.arc(v.lens.x, v.lens.y, 58, 0, 7);
      g.fillStyle = P.surface; g.globalAlpha = 0.72; g.fill(); g.globalAlpha = 1;
      g.strokeStyle = P.text; g.lineWidth = 1; g.stroke(); g.clip();
    }
    g.font = `${Math.min(11, v.rh - 4)}px "IBM Plex Mono", monospace`; g.textAlign = 'center'; g.fillStyle = P.text;
    for (const r of v.rows) {
      const yy = TOP + v.ypos.get(r.song) * v.rh;
      YEARS.forEach((y, i) => {
        const n = r.ym.get(y) || 0, cx = v.lw + i * v.cw + v.cw / 2;
        if (!n) return;
        if (!v.numbers && Math.hypot(cx - v.lens.x, yy + v.rh / 2 - v.lens.y) > 62) return;
        g.fillText(String(n), cx, yy + v.rh * 0.72);
      });
    }
    g.restore();
  }

  function hit(v, x, y) {
    const row = v.rows.find((r) => { const yy = TOP + v.ypos.get(r.song) * v.rh; return y >= yy && y < yy + v.rh; });
    if (!row) return null;
    const i = Math.floor((x - v.lw) / v.cw);
    return { row, year: i >= 0 && i < YEARS.length ? YEARS[i] : null };
  }

  // Live dashboard: a pure re-order of the same rows slides to new places over one beat.
  // A change in the row set snaps straight to final positions and fades the canvas in over one tick,
  // since a slide through slots new rows already hold leaves overlapping labels mid-flight.
  function reorder(v) {
    const from = new Map(v.ypos);
    v.coversPanel.show(v.kind === 'covers');
    v.rows = pickRows(v);
    layout(v);
    const to = new Map(v.rows.map((r, i) => [r.song, i]));
    const sameSet = from.size === to.size && [...to.keys()].every((song) => from.has(song));
    const run = (v.run = {});
    if (!sameSet) {
      v.ypos = to;
      v.cv.style.opacity = 0;
      draw(v);
      HUB.clock.animate(HUB.motion.T.tick, (p) => { v.cv.style.opacity = p; });
      return;
    }
    HUB.clock.animate(HUB.motion.T.beat, (p) => {
      if (v.run !== run) return;
      const e = HUB.motion.easeInOut(p);
      v.ypos = new Map(v.rows.map((r) => [r.song, HUB.lerp(from.get(r.song), to.get(r.song), e)]));
      draw(v);
    });
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const local = (e) => { const b = v.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
    const showTipFor = (h, x, y, opts) => {
      const n = h.row.ym.get(h.year) || 0;
      ctx.tip.show([[h.row.title, ''], ['', `${h.year}: ${n} play${n === 1 ? '' : 's'}`], ['', `${fmt(h.row.total)} plays in all · debut ${h.row.debut}`]], x, y, opts);
    };
    on(v.stage.parentElement, 'click', (e) => {
      const b = e.target.closest('button[data-key]');
      if (!b) return;
      HUB.hub.clearTry();
      v[b.dataset.key] = b.dataset.val;
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      reorder(v);
    });
    on(v.numBtn, 'click', () => { v.numbers = !v.numbers; v.numBtn.setAttribute('aria-pressed', String(v.numbers)); draw(v); });
    on(v.cv, 'pointermove', (e) => {
      const [x, y] = local(e);
      v.lens = e.pointerType === 'mouse' ? { x, y } : null;
      const h = hit(v, x, y);
      if (h && h.year) showTipFor(h, e.clientX, e.clientY);
      else ctx.tip.hide();
      draw(v);
    });
    on(v.cv, 'pointerleave', () => { v.lens = null; ctx.tip.hide(); draw(v); });
    on(v.cv, 'click', (e) => {
      const [x, y] = local(e), h = hit(v, x, y);
      if (h) ctx.store.set({ song: ctx.store.get().song === h.row.song ? null : h.row.song }, 'timelines');
    });
    // A tap has no hover: pin the tooltip on the tapped mark instead of letting it vanish unseen.
    on(v.cv, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const [x, y] = local(e), h = hit(v, x, y);
      if (h && h.year) showTipFor(h, e.clientX, e.clientY, { pin: true });
    });
    v.takes.wire(on);
    const unsub = ctx.store.subscribe(['song'], () => {
      const next = pickRows(v);
      if (next.length === v.rows.length && next.every((r, i) => r === v.rows[i])) draw(v);
      else reorder(v);
      v.takes.render(ctx.store.get().song);
    });
    return {
      resize() { layout(v); draw(v); },
      destroy() { off.forEach((f) => f()); unsub(); v.lens = null; draw(v); HUB.preview.hide(); },
      attract: (p) => ({ x: v.lw + ((p * 7) % YEARS.length) * v.cw + v.cw / 2, y: TOP + ((p * 5) % v.rows.length) * v.rh + v.rh / 2, el: v.cv }),
    };
  }

  HUB.lifespansApi = { cellCount: (v, title, year) => { const r = v.rows.find((x) => x.title === title); return r ? r.ym.get(year) || 0 : null; } };

  // Re-sort the grid the way a Try button asks, press the matching control, and pick the row that tops it.
  function sortBy(v, ctx, sort, size = 'top') {
    v.sort = sort; v.size = size; v.kind = 'all';
    for (const b of v.stage.parentElement.querySelectorAll('button[data-key]')) b.setAttribute('aria-pressed', String(v[b.dataset.key] === b.dataset.val));
    // Unpinned, so a previously picked rare song can't top the sort and become a Try's answer.
    const top = pickRows(v, null)[0];
    ctx.store.set({ song: top.song }, 'timelines');
    reorder(v);
    return top;
  }

  // Switches the "Which songs" filter the way sortBy switches a sort; reorder() then opens or
  // closes the covers-by-artist panel to match the new kind.
  function pickKind(v, ctx, kind) {
    v.kind = kind;
    for (const b of v.stage.parentElement.querySelectorAll('button[data-key]')) b.setAttribute('aria-pressed', String(v[b.dataset.key] === b.dataset.val));
    reorder(v);
  }

  const tries = [
    { label: 'Which song was gone longest?', run(v, ctx) {
      const r = sortBy(v, ctx, 'dark', 'all');
      return `${r.title} went ${r.dark} straight years without a play, the longest of any song played 50 times or more.`;
    } },
    { label: 'Which song is played most?', run(v, ctx) {
      const r = sortBy(v, ctx, 'plays');
      return `${r.title}: ${fmt(r.total)} shows since its debut in ${r.debut}.`;
    } },
    { label: 'Which are still played?', run(v, ctx) {
      const r = sortBy(v, ctx, 'alive');
      const n = v.rows.filter((x) => x.last === r.last).length;
      return `${n} of these 36 songs were played in ${r.last}. ${r.title} is the most-played of them.`;
    } },
    { label: 'When did they last play Floyd?', run(v, ctx) {
      pickKind(v, ctx, 'covers');
      const row = ctx.derived.coversByArtist().find((a) => a.artist === 'Pink Floyd');
      return row ? `Pink Floyd: ${fmt(row.songs)} songs, ${fmt(row.plays)} plays, last played ${row.last.date}.`
        : 'No Pink Floyd covers in the archive.';
    } },
  ];

  // The tile: the sixteen most-played songs, one row each in order of debut, one column a year, brighter for more plays.
  function art(ctx) {
    const { Y0, Y1 } = ctx.derived.range(), yearly = ctx.derived.songYearly(), cols = Y1 - Y0 + 1;
    const total = (m) => [...m.values()].reduce((a, n) => a + n, 0);
    const rows = [...yearly].sort((a, b) => total(b[1]) - total(a[1])).slice(0, 16)
      .sort((a, b) => Math.min(...a[1].keys()) - Math.min(...b[1].keys()));
    const w = 108 / cols, h = 38 / Math.max(1, rows.length);
    return HUB.tileArt(rows.flatMap(([, m], r) => {
      const max = Math.max(...m.values());
      return [...m].map(([y, n]) => ['rect', { x: 6 + (y - Y0) * w, y: 4 + r * h, width: w - 0.3, height: h - 0.5,
        fill: n / max > 0.85 ? 'var(--return-fill)' : 'var(--segue-fill)', opacity: 0.2 + (0.8 * n) / max }]);
    }));
  }

  HUB.register({ id: 'timelines', by: 'dommango', order: 9, group: 'songs', title: 'Song timelines', does: 'When each song was in and out of play.',
    how: 'When each song was in and out of play.',
    art, tries, reads: ['song'], poster, mount, explorable: true });
})();
