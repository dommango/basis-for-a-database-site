// Tour map: where they went, and what a real tour looked like. A state tile grid, not a geographic map.
(function () {
  const { el, svg, fmt, clamp } = HUB;
  const STRIP_NAMES = { MEX: 'Mexico', DOM: 'Dominican Rep.', JAM: 'Jamaica', NLD: 'Netherlands', ISL: 'Iceland', GBR: 'UK', JPN: 'Japan',
    DEU: 'Germany', DNK: 'Denmark', SWE: 'Sweden', '?': 'Unplaced' };
  const ABROAD_NAMES = { ...STRIP_NAMES, DOM: 'the Dominican Republic', NLD: 'the Netherlands', GBR: 'the UK' };

  function legs(ctx) {
    const list = ctx.derived.countable(), out = [];
    let cur = [];
    const day = (s) => Date.parse(s.date + 'T00:00:00Z') / 864e5;
    for (const s of list) {
      if (cur.length && day(s) - day(cur[cur.length - 1]) > 4) { out.push(cur); cur = []; }
      cur.push(s);
    }
    if (cur.length) out.push(cur);
    return out.filter((l) => l.length >= 8).map((shows) => {
      const keys = [...new Set(shows.map((s) => HUB.dotLayouts.placeKey(s)))];
      return { shows, states: keys.filter((k) => HUB.dotLayouts.TILES[k]).length,
        abroad: keys.filter((k) => !HUB.dotLayouts.TILES[k] && k !== '?').map((k) => ABROAD_NAMES[k]),
        days: day(shows[shows.length - 1]) - day(shows[0]) + 1 };
    });
  }

  function where(l) {
    const parts = [...(l.states ? [`${l.states} ${l.states === 1 ? 'state' : 'states'}`] : []), ...l.abroad];
    return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  }

  function tileXY(key) {
    const T = HUB.dotLayouts.TILES;
    if (T[key]) return [T[key][0], T[key][1] + 1];
    return [HUB.dotLayouts.STRIP.indexOf(key) % 12, 10];
  }

  function poster(root, ctx) {
    const L = HUB.dotLayouts;
    const { Y0, Y1 } = ctx.derived.range();
    const v = { ctx, from: Y0, to: Y1, a: `${Y0}-01-01`, b: `${Y1}-12-31`, legs: legs(ctx), stop: -1, timer: 0 };
    v.runs = ctx.derived.runs().slice().sort((a, b) => b.nights - a.nights || (a.from < b.from ? -1 : 1));
    if (!v.legs.length || !v.runs.length) return HUB.tooThin(root, 'Too few shows on record to draw a tour of eight shows or a multi-night stand.');
    v.leg = v.legs.reduce((a, b) => (b.shows.length > a.shows.length ? b : a));
    v.svgEl = svg('svg', { class: 'road-svg', viewBox: '0 0 1200 1100', role: 'img', 'aria-label': `Shows by state, ${Y0} to ${Y1}` });
    v.fromIn = el('input', { type: 'range', id: 'road-from', min: Y0, max: Y1, value: Y0, 'aria-label': 'From year' });
    v.toIn = el('input', { type: 'range', id: 'road-to', min: Y0, max: Y1, value: Y1, 'aria-label': 'To year' });
    v.range = el('span', { class: 'num' });
    v.eraStrip = HUB.eraStrip(ctx);
    v.eraSwitch = HUB.eraSwitch(ctx, (a, b) => setDates(v, a, b));
    v.legSel = el('select', { class: 'pick', id: 'road-leg', 'aria-label': 'Choose a tour' },
      v.legs.slice().sort((a, b) => b.shows.length - a.shows.length).slice(0, 40).map((l) => el('option', { value: v.legs.indexOf(l),
        text: `${l.shows[0].date} → ${l.shows[l.shows.length - 1].date} · ${l.shows.length} shows` })));
    v.legSel.value = String(v.legs.indexOf(v.leg));
    v.play = el('button', { type: 'button', class: 'pill' }, [HUB.icon('play', 14, true), 'Play the tour']);
    v.prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous stop' }, HUB.icon('prev'));
    v.next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next stop' }, HUB.icon('next'));
    v.card = el('div', { class: 'road-card', 'aria-live': 'polite' });
    v.list = el('div', { class: 'road-list' });
    v.runSel = el('select', { class: 'pick', id: 'road-run', 'aria-label': 'Choose a multi-night stand' },
      v.runs.map((r) => el('option', { value: r.i, text: `${r.nights} nights · ${r.venue.name} · ${r.from}` })));
    v.runList = el('div', { class: 'road-run' });
    const keys = [...Object.keys(L.TILES), ...L.STRIP];
    v.tiles = new Map();
    for (const k of keys) {
      const [cx, cy] = tileXY(k);
      const g = svg('g', { class: 'tile', 'data-k': k, tabindex: '0', role: 'button', 'aria-label': k },
        [svg('rect', { x: cx * 100 + 4, y: cy * 100 + 4, width: 92, height: 92 }),
          svg('text', { x: cx * 100 + 10, y: cy * 100 + 24, class: 'tk', text: k === '?' ? 'n/a' : k }),
          svg('text', { x: cx * 100 + 10, y: cy * 100 + 88, class: 'tn' })]);
      v.svgEl.append(g);
      v.tiles.set(k, g);
    }
    v.svgEl.append(svg('text', { x: 4, y: 990, class: 'tk', text: 'OUTSIDE THE US AND CANADA' }));
    v.route = svg('polyline', { class: 'route', fill: 'none' });
    v.head = svg('circle', { class: 'route-head', r: 14, cx: -100, cy: -100 });
    v.svgEl.append(v.route, v.head);
    root.append(
      el('div', { class: 'road-controls' }, [v.eraSwitch.root, el('label', { class: 'mono road-years' }, ['Years ', v.fromIn, v.toIn, v.range]), v.eraStrip.root,
        el('p', { class: 'muted road-era-note', text: 'Era dates are kept by hand from show pages and press, not read off the archive.' })]),
      el('div', { class: 'road-wrap' }, [el('div', { class: 'stage road-stage', 'data-tip-anchor': '' }, v.svgEl),
        el('div', { class: 'road-side' }, [el('div', { class: 'label', text: 'Tours of eight shows or more' }),
          el('p', { class: 'muted road-rule', text: 'A tour here is a run of eight or more shows with no more than four days from one show to the next.' }), v.legSel,
          el('div', { class: 'road-transport' }, [v.play, v.prev, v.next]), v.card, v.list,
          el('div', { class: 'label road-run-h' }, [`${HUB.fmt(v.runs.length)} multi-night stands (`, HUB.term('run'), 's) · click a night to open it']),
          v.runSel, v.runList])]));
    tint(v);
    showLeg(v);
    showRun(v, v.runs[0]);
    return v;
  }

  // Set whole years from the sliders or a Try: the map counts every show from 1 January of the first
  // to 31 December of the last.
  function setYears(v, from, to) {
    setDates(v, `${from}-01-01`, `${to}-12-31`);
  }

  // Set the nights from an era pick, first show to last: the sliders move to the era's years and the
  // map counts only the shows inside its dates, so a changeover year splits between its eras.
  function setDates(v, a, b) {
    v.a = a; v.b = b; v.from = +a.slice(0, 4); v.to = +b.slice(0, 4);
    v.fromIn.value = v.from; v.toIn.value = v.to;
    tint(v);
  }

  const inside = (v, s) => s.date >= v.a && s.date <= v.b;

  function counts(v) {
    const m = new Map();
    for (const s of v.ctx.derived.countable()) if (inside(v, s)) { const k = HUB.dotLayouts.placeKey(s); m.set(k, (m.get(k) || 0) + 1); }
    return m;
  }

  // Whole years read as years; an era's nights read as its first and last dates.
  function rangeText(v) {
    if (v.a.endsWith('-01-01') && v.b.endsWith('-12-31')) return v.from === v.to ? String(v.from) : `${v.from}–${v.to}`;
    return `${v.a} to ${v.b}`;
  }

  function tint(v) {
    const m = counts(v), max = Math.max(1, ...m.values()), P = v.ctx.palette;
    for (const [k, g] of v.tiles) {
      const n = m.get(k) || 0;
      g.firstChild.setAttribute('fill', n ? P.segueFill : P.surfaceRaised);
      g.firstChild.setAttribute('fill-opacity', n ? 0.25 + 0.75 * Math.sqrt(n / max) : 1);
      g.lastChild.textContent = n ? fmt(n) : '';
      g.setAttribute('aria-label', `${STRIP_NAMES[k] || k}: ${n} shows`);
    }
    v.range.textContent = rangeText(v);
    v.eraStrip.markDates(v.a, v.b);
    v.eraSwitch.sync(v.a, v.b);
  }

  function point(v, k, s) {
    const key = HUB.dotLayouts.placeKey(v.leg.shows[k]);
    const [cx, cy] = tileXY(key);
    return [cx * 100 + 50 + (HUB.hash01(s.i, 1) - 0.5) * 40, cy * 100 + 50 + (HUB.hash01(s.i, 2) - 0.5) * 40];
  }

  function showLeg(v) {
    const l = v.leg;
    v.card.replaceChildren(el('div', { class: 'num', text: `${l.shows.length} shows · ${where(l)} · ${l.days} days` }),
      el('p', { class: 'muted', text: `${l.shows[0].date} to ${l.shows[l.shows.length - 1].date}. Press play to draw it.` }));
    setStop(v, -1);
  }

  function showRun(v, run) {
    v.run = run;
    const nights = run.shows.map((s, k) => {
      const text = `Night ${k + 1} · ${s.date}${s.votes ? ' · ' + s.avg.toFixed(2) : ''}`;
      return el('li', {}, s.tracks.length ? el('button', { type: 'button', class: 'link', 'data-i': s.i, text })
        : el('span', { class: 'muted', text: text + ' · no setlist' }));
    });
    v.runList.replaceChildren(el('div', { class: 'num', text: `${run.nights} nights · ${run.from} to ${run.to}` }),
      el('div', { class: 'muted', text: [run.venue.name, run.venue.city, run.venue.state].filter(Boolean).join(', ') }),
      el('ol', {}, nights));
  }

  // Draw the route up to stop k; the camera glides toward the current stop and pulls back at the end.
  function setStop(v, k) {
    v.stop = k;
    const l = v.leg, pts = l.shows.slice(0, k + 1).map((s, i) => point(v, i, s));
    v.route.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
    const done = k >= l.shows.length - 1;
    if (k < 0) { v.head.setAttribute('cx', -100); camera(v, null); return; }
    const [x, y] = pts[pts.length - 1];
    v.head.setAttribute('cx', x); v.head.setAttribute('cy', y);
    const s = l.shows[k];
    v.card.replaceChildren(el('div', { class: 'label', text: `Stop ${k + 1} of ${l.shows.length}` }),
      el('div', { class: 'num', text: s.date }), el('div', { text: [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ') }));
    camera(v, done ? null : [x, y]);
  }

  function camera(v, at) {
    const target = at ? [clamp(at[0] - 350, 0, 500), clamp(at[1] - 300, 0, 500), 700, 600] : [0, 0, 1200, 1100];
    const from = (v.svgEl.getAttribute('viewBox') || '0 0 1200 1100').split(' ').map(Number);
    if (HUB.env.reducedMotion) { v.svgEl.setAttribute('viewBox', target.join(' ')); return; }
    HUB.clock.animate(at ? HUB.motion.T.beat : HUB.motion.T.bar, (p) => {
      const e = HUB.motion.glide(p);
      v.svgEl.setAttribute('viewBox', from.map((f, i) => HUB.lerp(f, target[i], e)).join(' '));
    });
  }

  function stopPlay(v) {
    clearTimeout(v.timer); v.timer = 0;
    v.play.replaceChildren(HUB.icon('play', 14, true), 'Play the tour');
  }
  function play(v) {
    if (v.timer) { stopPlay(v); return; }
    if (v.stop >= v.leg.shows.length - 1) setStop(v, -1);
    v.play.replaceChildren(HUB.icon('pause', 14, true), 'Pause');
    const tick = () => {
      setStop(v, v.stop + 1);
      if (v.stop >= v.leg.shows.length - 1) { stopPlay(v); v.finished = true; return; }
      v.timer = setTimeout(tick, HUB.motion.T.beat);
    };
    tick();
  }

  function listState(v, key) {
    const shows = v.ctx.derived.countable().filter((s) => HUB.dotLayouts.placeKey(s) === key && inside(v, s));
    const best = shows.filter((s) => s.votes >= 5 && s.tracks.length).sort((a, b) => b.avg - a.avg).slice(0, 8);
    v.list.replaceChildren(el('div', { class: 'label', text: `${STRIP_NAMES[key] || key} · best-rated of ${shows.length} shows · click to open` }),
      el('ol', {}, best.map((s) => el('li', {}, el('button', { type: 'button', class: 'link', 'data-i': s.i, text: `${s.date} · ${s.venue.name} · ${s.avg.toFixed(2)}` })))));
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const years = () => { const a = +v.fromIn.value, b = +v.toIn.value; setYears(v, Math.min(a, b), Math.max(a, b)); };
    on(v.fromIn, 'input', years); on(v.toIn, 'input', years);
    on(v.legSel, 'change', () => { stopPlay(v); v.leg = v.legs[+v.legSel.value]; showLeg(v); });
    on(v.runSel, 'change', () => showRun(v, ctx.derived.runs()[+v.runSel.value]));
    on(v.runList, 'click', (e) => { const b = e.target.closest('[data-i]'); if (b) HUB.hub.openShow(+b.dataset.i); });
    on(v.play, 'click', () => play(v));
    on(v.prev, 'click', () => { stopPlay(v); setStop(v, Math.max(0, v.stop - 1)); });
    on(v.next, 'click', () => { stopPlay(v); setStop(v, Math.min(v.leg.shows.length - 1, v.stop + 1)); });
    // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
    const tipRows = (g) => {
      const n = counts(v).get(g.dataset.k) || 0;
      return [[STRIP_NAMES[g.dataset.k] || g.dataset.k, ''], ['', `${n} show${n === 1 ? '' : 's'}, ${v.range.textContent}`]];
    };
    const showTipFor = (g, x, y, opts) => ctx.tip.show(tipRows(g), x, y, opts);
    on(v.svgEl, 'pointermove', (e) => {
      const g = e.target.closest('.tile');
      if (!g) { ctx.tip.hide(); return; }
      showTipFor(g, e.clientX, e.clientY);
    });
    on(v.svgEl, 'pointerleave', () => ctx.tip.hide());
    // A tap has no hover: pin the tooltip on the tapped tile instead of letting it vanish unseen.
    on(v.svgEl, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const g = e.target.closest('.tile');
      if (g) showTipFor(g, e.clientX, e.clientY, { pin: true });
    });
    on(v.svgEl, 'focusin', (e) => {
      const g = e.target.closest('.tile');
      if (g && g.matches(':focus-visible')) ctx.tip.showAt(tipRows(g), g);
    });
    on(v.svgEl, 'focusout', () => ctx.tip.hide());
    const pickTile = (e) => { const g = e.target.closest('.tile'); if (g) listState(v, g.dataset.k); };
    on(v.svgEl, 'click', pickTile);
    on(v.svgEl, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickTile(e); } });
    on(v.list, 'click', (e) => { const b = e.target.closest('[data-i]'); if (b) HUB.hub.openShow(+b.dataset.i); });
    // showYear is the home screen's year door: the map opens on that one year.
    return { resize() {}, showYear(y) { setYears(v, y, y); }, destroy() { off.forEach((f) => f()); stopPlay(v); } };
  }

  const tries = [
    { label: 'Play the longest tour', run(v) {
      stopPlay(v);
      v.leg = v.legs.reduce((a, b) => (b.shows.length > a.shows.length ? b : a));
      v.legSel.value = String(v.legs.indexOf(v.leg));
      showLeg(v);
      play(v);
      const l = v.leg;
      return `${l.shows.length} shows in ${l.days} days across ${where(l)}, ${l.shows[0].date} to ${l.shows[l.shows.length - 1].date}.`;
    } },
    { label: 'Where did they play most?', run(v) {
      const { Y0, Y1 } = v.ctx.derived.range();
      setYears(v, Y0, Y1);
      const [key, n] = [...counts(v)].reduce((a, b) => (b[1] > a[1] ? b : a));
      listState(v, key);
      return `${STRIP_NAMES[key] || key}: ${fmt(n)} shows. Its best-rated nights are listed beside the map.`;
    } },
    { label: 'The longest stand in one room', run(v) {
      const run = v.runs[0];
      v.runSel.value = String(run.i);
      showRun(v, run);
      v.runList.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
      return `${run.nights} nights at ${run.venue.name}, ${run.from} to ${run.to}.`;
    } },
  ];

  // The tile: the view's own state grid, each square filled by how many shows the state hosted; unplayed ones dim.
  function art(ctx) {
    const { TILES, placeKey } = HUB.dotLayouts, counts = new Map();
    for (const s of ctx.derived.countable()) { const k = placeKey(s); counts.set(k, (counts.get(k) || 0) + 1); }
    const max = Math.max(1, ...Object.keys(TILES).map((k) => counts.get(k) || 0)), cell = 4.6, gx = 60 - 6 * cell;
    return HUB.tileArt(Object.entries(TILES).map(([k, [x, y]]) => {
      const n = counts.get(k) || 0, f = Math.log(n + 1) / Math.log(max + 1);
      return ['rect', { x: gx + x * cell, y: 2.2 + (y + 1) * cell, width: cell - 0.7, height: cell - 0.7,
        fill: n ? HUB.tileRamp(f * 0.999) : 'var(--rule)', opacity: n ? 1 : 0.6 }];
    }));
  }

  HUB.register({ id: 'tour-map', by: 'dommango', order: 6, group: 'shows', title: 'Tour map', does: 'Where they played, year by year.',
    how: 'One square per state, filled by how many shows it hosted. Click a square, drag the years, or play a tour.',
    art, tries, poster, mount });
})();
