// Song connections: which songs lead to which, and how one night travels through that map.
(function () {
  const { el, fmt, clamp } = HUB;
  const G = () => HUB.webGraph;

  function poster(root, ctx) {
    const v = { ctx, min: HUB.env.phone ? 6 : 6, hover: null, pointer: null, view: { x: 0, y: 0 }, quality: 1 };
    v.plays = G().plays(ctx);
    v.knob = el('button', { type: 'button', class: 'scrub', role: 'slider', 'aria-label': 'Minimum times a segue was played',
      'aria-valuemin': 3, 'aria-valuemax': 20, 'aria-valuenow': v.min, text: String(v.min) });
    v.sizeNote = el('span', { class: 'muted' });
    v.cv = el('canvas', { role: 'img', 'aria-label': 'Network of song-to-song segues' });
    v.stage = el('div', { class: 'stage web-stage', 'data-tip-anchor': '' }, v.cv);
    v.ego = el('aside', { class: 'web-ego', 'aria-live': 'polite' });
    root.append(el('p', { class: 'web-knob muted' }, ['Showing segues played at least ', v.knob, ' times', v.sizeNote, '. Drag the number.']),
    el('div', { class: 'web-wrap' }, [v.stage, v.ego]));
    size(v);
    rebuild(v, false);
    for (let i = 0; i < 300; i++) v.sim.tick();
    clampNodes(v);
    renderEgo(v);
    draw(v, 0, 0);
    return v;
  }

  function size(v) {
    v.W = v.stage.clientWidth || 800;
    v.H = Math.round(Math.max(420, Math.min(680, v.W * 0.62)));
    v.g = HUB.setCanvasSize(v.cv, v.W, v.H);
  }

  function rebuild(v, live) {
    const { nodes, links } = G().build(v.ctx, v.min, v.plays, v.nodes);
    v.nodes = nodes; v.links = links;
    v.rS = d3.scaleSqrt().domain([0, d3.max(nodes, (d) => d.p) || 1]).range([2, 13]);
    v.wS = d3.scaleLinear().domain([v.min, d3.max(links, (l) => l.c) || v.min + 1]).range([0.6, 5]);
    if (v.sim) v.sim.stop();
    v.sim = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id((d) => d.id).distance((l) => 70 - Math.min(40, l.c / 3)).strength(0.5))
      .force('charge', d3.forceManyBody().strength(nodes.length > 120 ? -70 : -120)).force('collide', d3.forceCollide((d) => v.rS(d.p) + 3))
      .force('center', d3.forceCenter(v.W / 2, v.H / 2)).force('x', d3.forceX(v.W / 2).strength(0.05)).force('y', d3.forceY(v.H / 2).strength(0.07));
    if (!live) v.sim.stop(); else v.sim.alpha(0.6).restart();
    v.capBase = HUB.env.phone ? 150 : 400;
    v.parts = G().particles(links, Math.round(v.capBase * v.quality));
    v.byPlays = nodes.slice().sort((a, b) => b.p - a.p);
    v.labelled = new Set(v.byPlays.slice(0, 22).map((d) => d.id));
    v.byId = new Map(nodes.map((n) => [n.id, n]));
    v.sizeNote.textContent = ` (${links.length} segues between ${nodes.length} songs)`;
    v.knob.textContent = String(v.min);
    v.knob.setAttribute('aria-valuenow', v.min);
  }
  function clampNodes(v) {
    for (const d of v.nodes) { const r = v.rS(d.p) + 2; d.x = clamp(d.x, r, v.W - r); d.y = clamp(d.y, r + 12, v.H - r); }
  }

  // The loaded show's path, up to the arcs playhead. Songs the web lacks at this threshold become ghost nodes.
  function route(v) {
    const st = HUB.store.get(), s = v.ctx.data.shows[st.show];
    if (!s || !v.routeOn) return null;
    const upto = Math.min(st.cursor, s.tracks.length - 1);
    return s.tracks.slice(0, upto + 1).map((t, k) => v.byId.get(t.song) || {
      ghost: true, id: t.song, name: v.ctx.data.songs[t.song].title,
      x: v.W * (0.08 + 0.84 * HUB.hash01(t.song, 11)), y: v.H * (0.1 + 0.8 * HUB.hash01(t.song, 12)), k });
  }

  function egoSet(v) {
    const song = HUB.store.get().song;
    const n = song != null && v.byId.get(song);
    if (!n) return null;
    return new Set(v.links.filter((l) => l.source === n || l.target === n).flatMap((l) => [l.source.id, l.target.id]));
  }

  function draw(v, t, dt) {
    const g = v.g, P = v.ctx.palette, rm = HUB.env.reducedMotion;
    g.setTransform(Math.min(2, devicePixelRatio || 1), 0, 0, Math.min(2, devicePixelRatio || 1), 0, 0);
    g.clearRect(0, 0, v.W, v.H);
    if (v.quality > 0.3) G().lattice(g, v.W, v.H, rm ? 0 : t, P.peak);
    g.translate(v.view.x, v.view.y);
    const egoSong = HUB.store.get().song, ego = egoSet(v);
    const focus = v.hover || (ego ? v.byId.get(egoSong) : null);
    const N = ego || (v.hover ? new Set(v.links.filter((l) => l.source === v.hover || l.target === v.hover).flatMap((l) => [l.source.id, l.target.id])) : null);
    const lit = (l) => !N || l.source === focus || l.target === focus;
    for (const l of v.links) {
      const on = lit(l);
      g.strokeStyle = on ? (l.c >= 30 ? P.return : P.segue) : P.rule;
      g.globalAlpha = on ? (N ? 0.9 : 0.4) : 0.12;
      g.lineWidth = v.wS(l.c);
      g.beginPath(); g.moveTo(l.source.x, l.source.y); g.lineTo(l.target.x, l.target.y); g.stroke();
      if (rm && on) chevron(g, l);
    }
    if (!rm) {
      g.fillStyle = P.text;
      for (const p of v.parts) {
        p.t = (p.t + dt * (0.00021 + p.l.c / 540000)) % 1;
        if (!lit(p.l)) continue;
        g.globalAlpha = 0.8;
        g.beginPath(); g.arc(HUB.lerp(p.l.source.x, p.l.target.x, p.t), HUB.lerp(p.l.source.y, p.l.target.y, p.t), 1.3 + v.wS(p.l.c) * 0.25, 0, 7); g.fill();
      }
    }
    const path = route(v);
    if (path && path.length) drawRoute(v, path);
    for (const d of v.nodes) {
      g.globalAlpha = !N || N.has(d.id) ? 1 : 0.18;
      g.fillStyle = d === focus ? P.now : P.ground;
      g.beginPath(); g.arc(d.x, d.y, v.rS(d.p), 0, 7); g.fill();
    }
    g.font = '11px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.fillStyle = P.text; g.globalAlpha = 1;
    // Most-played first: a label that would print over one already placed is left out, not stacked on it.
    const placed = [];
    for (const d of v.byPlays) {
      if (N ? !N.has(d.id) : !v.labelled.has(d.id)) continue;
      const text = d.name.length > 22 ? d.name.slice(0, 21) + '…' : d.name;
      const y = d.y - v.rS(d.p) - 4, half = g.measureText(text).width / 2 + 3;
      if (placed.some((b) => Math.abs(b.x - d.x) < b.half + half && Math.abs(b.y - y) < 13)) continue;
      placed.push({ x: d.x, y, half });
      g.fillText(text, d.x, y);
    }
    follower(v);
  }

  function drawRoute(v, path) {
    const g = v.g, P = v.ctx.palette;
    g.globalAlpha = 1; g.strokeStyle = P.now; g.lineWidth = 2;
    g.beginPath();
    path.forEach((n, i) => (i ? g.lineTo(n.x, n.y) : g.moveTo(n.x, n.y)));
    g.stroke();
    for (const n of path.filter((x) => x.ghost)) {
      g.strokeStyle = P.ground; g.lineWidth = 1; g.setLineDash([2, 3]);
      g.beginPath(); g.arc(n.x, n.y, 5, 0, 7); g.stroke(); g.setLineDash([]);
    }
    const cur = path[path.length - 1];
    g.strokeStyle = P.now; g.lineWidth = 2; g.beginPath(); g.arc(cur.x, cur.y, (cur.ghost ? 5 : v.rS(cur.p)) + 5, 0, 7); g.stroke();
    g.fillStyle = P.text; g.font = '12px "IBM Plex Mono", monospace'; g.textAlign = 'left';
    g.fillText(cur.name, cur.x + 12, cur.y + 4);
  }

  // Cursor follower (fine pointers only): a ring that snaps to the hovered song and says what a click does.
  function follower(v) {
    if (!v.pointer || !HUB.env.finePointer || HUB.env.reducedMotion) return;
    const g = v.g, P = v.ctx.palette, n = v.hover;
    const x = n ? n.x : v.pointer.x - v.view.x, y = n ? n.y : v.pointer.y - v.view.y, r = n ? v.rS(n.p) + 6 : 8;
    g.globalAlpha = 0.9; g.strokeStyle = P.text; g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    if (n) { g.font = '10.5px "IBM Plex Mono", monospace'; g.textAlign = 'left'; g.fillStyle = P.textMuted; g.fillText('drag · click', x + r + 4, y + r); }
    g.globalAlpha = 1;
  }

  function chevron(g, l) {
    const mx = (l.source.x + l.target.x) / 2, my = (l.source.y + l.target.y) / 2, a = Math.atan2(l.target.y - l.source.y, l.target.x - l.source.x);
    g.save(); g.translate(mx, my); g.rotate(a); g.beginPath(); g.moveTo(-3, -3); g.lineTo(2, 0); g.lineTo(-3, 3); g.stroke(); g.restore();
  }

  // Below the threshold: just the range the hidden segues span, e.g. "1 to 2 times".
  function hiddenRange(hidden) {
    const counts = hidden.map((p) => p.c), lo = Math.min(...counts), hi = Math.max(...counts);
    return lo === hi ? `${fmt(lo)} time${lo === 1 ? '' : 's'}` : `${fmt(lo)} to ${fmt(hi)} times`;
  }

  // Ego mode: one song's way out of itself, as a bar list. Follows the same v.min threshold
  // as the graph, header and tooltip, instead of listing every pair regardless of count.
  function renderEgo(v) {
    const ctx = v.ctx, song = HUB.store.get().song;
    if (song == null) { v.ego.replaceChildren(el('p', { class: 'muted', text: 'Click a song. Every song it leads into is listed here.' })); return; }
    const all = ctx.derived.pairs().list.filter((p) => p.a === song && p.b !== song);
    const outs = all.filter((p) => p.c >= v.min), hidden = all.filter((p) => p.c < v.min);
    const total = outs.reduce((a, p) => a + p.c, 0);
    const top = outs.slice(0, 8), max = top.length ? top[0].c : 1;
    // Only suggest lowering the number when doing so can actually reveal one of them.
    const reachable = hidden.some((p) => p.c >= minFloor());
    const hiddenNote = hidden.length
      ? ` ${fmt(hidden.length)} rarer one${hidden.length === 1 ? '' : 's'} (${hiddenRange(hidden)}) ${hidden.length === 1 ? 'is' : 'are'} hidden.${reachable ? ' Lower the number to see them.' : ''}`
      : '';
    const summary = !all.length ? 'It never segues into another song.'
      : outs.length ? `${fmt(total)} segue${total === 1 ? '' : 's'} out to ${outs.length} different song${outs.length === 1 ? '' : 's'} at ${v.min}+ plays. The top choice takes ${HUB.pct(top[0].c / total)}.${hiddenNote}`
      : `No segues out at ${v.min}+ plays.${hiddenNote}`;
    v.ego.replaceChildren(
      el('div', { class: 'label', text: 'Where it goes' }),
      el('div', { class: 'ego-head' }, [HUB.songDisc.make(ctx, song, HUB.songDisc.SIZE.header, true),
        el('h3', { class: 'ego-h', text: ctx.data.songs[song].title })]),
      el('a', { class: 'link ego-site', href: ctx.data.songs[song].page, target: '_blank', rel: 'noopener', text: 'Lyrics and notes on discobiscuits.net' }),
      el('p', { class: 'muted', text: summary }),
      el('ol', { class: 'ego-bars' }, top.map((p) => el('li', {}, [el('span', { class: 'eb-name', text: ctx.data.songs[p.b].title }),
        el('span', { class: 'eb-bar' }, el('i', { style: { width: (100 * p.c / max) + '%' } })), el('span', { class: 'num', text: String(p.c) })]))),
      el('button', { type: 'button', class: 'link', 'data-clear': '', text: 'Show the whole web' }));
  }

  // The lowest threshold the scrubber allows.
  function minFloor() { return HUB.env.phone ? 5 : 3; }

  function setMin(v, n) {
    n = clamp(Math.round(n), minFloor(), 20);
    if (n === v.min) return;
    v.min = n;
    rebuild(v, true);
    renderEgo(v);
    HUB.clock.wake();
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f, o) => { n.addEventListener(e, f, o); off.push(() => n.removeEventListener(e, f, o)); };
    let last = 0, drag = null;
    const local = (e) => { const b = v.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const at = (e) => { const [x, y] = local(e); return v.sim.find(x - v.view.x, y - v.view.y, 24); };
    // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
    const showTipFor = (node, x, y, opts) => {
      const outs = v.links.filter((l) => l.source === node).sort((a, b) => b.c - a.c).slice(0, 4).map((l) => ['>', `${l.target.name} (${l.c})`]);
      ctx.tip.show([[node.name, ''], ['', `${fmt(node.p)} plays`], ...outs], x, y, opts);
    };
    // Scrubbable number: drag sideways or use arrow keys.
    on(v.knob, 'pointerdown', (e) => { drag = { x: e.clientX, n: v.min }; v.knob.setPointerCapture(e.pointerId); e.preventDefault(); });
    on(v.knob, 'pointermove', (e) => { if (drag) setMin(v, drag.n + (e.clientX - drag.x) / 14); });
    on(v.knob, 'pointerup', () => { drag = null; });
    on(v.knob, 'keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setMin(v, v.min + 1); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setMin(v, v.min - 1); }
    });
    on(v.cv, 'pointermove', (e) => {
      if (e.buttons) return;
      const [x, y] = local(e);
      v.pointer = { x, y };
      v.hover = at(e) || null;
      v.cv.style.cursor = v.hover ? 'grab' : 'default';
      if (v.hover) showTipFor(v.hover, e.clientX, e.clientY);
      else ctx.tip.hide();
      if (HUB.env.reducedMotion) draw(v, 0, 0); else HUB.clock.wake();
    });
    on(v.cv, 'pointerleave', () => { v.hover = null; v.pointer = null; ctx.tip.hide(); if (HUB.env.reducedMotion) draw(v, 0, 0); });
    // A tap has no hover: pin the tooltip on the tapped song node instead of letting it vanish unseen.
    on(v.cv, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const n = at(e);
      if (n) showTipFor(n, e.clientX, e.clientY, { pin: true });
    });
    on(v.cv, 'click', (e) => {
      const n = at(e);
      const cur = ctx.store.get().song;
      ctx.store.set({ song: n ? (cur === n.id ? null : n.id) : null }, 'connections');
    });
    on(v.ego, 'click', (e) => { if (e.target.closest('[data-clear]')) ctx.store.set({ song: null }, 'connections'); });
    v.sim.on('tick', () => { clampNodes(v); if (HUB.env.reducedMotion) draw(v, 0, 0); });
    const dragB = d3.drag().filter((e) => !e.button).subject((e) => { const [x, y] = local(e.sourceEvent); return v.sim.find(x - v.view.x, y - v.view.y, 24); })
      .on('start', (e) => { if (!e.active) v.sim.alphaTarget(0.25).restart(); e.subject.fx = e.subject.x; e.subject.fy = e.subject.y; })
      .on('drag', (e) => { const [x, y] = local(e.sourceEvent); e.subject.fx = x - v.view.x; e.subject.fy = y - v.view.y; HUB.clock.wake(); })
      .on('end', (e) => { if (!e.active) v.sim.alphaTarget(0); e.subject.fx = null; e.subject.fy = null; });
    d3.select(v.cv).call(dragB);
    off.push(() => { d3.select(v.cv).on('.drag', null); v.sim.on('tick', null); v.sim.stop(); });
    const unsub = ctx.store.subscribe(['song', 'cursor', 'playing', 'show'], (st, changed) => {
      if (changed.includes('song')) renderEgo(v);
      if (changed.includes('show')) v.routeOn = false;
      if (HUB.env.reducedMotion) draw(v, 0, 0); else HUB.clock.wake();
    });
    return {
      loop: true,
      frame(t) {
        const dt = last ? Math.min(50, t - last) : 16;
        last = t;
        if (v.sim.alpha() < 0.02) v.sim.stop();
        // Degrade ladder: halve particles, then drop the lattice, when frames run long.
        const q = HUB.clock.quality();
        if (q !== v.quality) { v.quality = q; v.parts = G().particles(v.links, Math.round(v.capBase * q)); }
        // Camera glide: keep the route's current song inside the middle of the frame.
        const path = route(v);
        if (path && path.length) {
          const cur = path[path.length - 1];
          const tx = clamp(v.W / 2 - cur.x, -v.W * 0.25, v.W * 0.25), ty = clamp(v.H / 2 - cur.y, -v.H * 0.25, v.H * 0.25);
          v.view.x += (tx - v.view.x) * 0.06; v.view.y += (ty - v.view.y) * 0.06;
        } else { v.view.x *= 0.92; v.view.y *= 0.92; }
        draw(v, t, dt);
        return true;
      },
      update(st, changed) { if (changed.includes('motion')) draw(v, 0, 0); },
      resize() { size(v); v.sim.force('center', d3.forceCenter(v.W / 2, v.H / 2)).force('x', d3.forceX(v.W / 2).strength(0.05)).force('y', d3.forceY(v.H / 2).strength(0.07)).alpha(0.5).restart(); draw(v, 0, 0); },
      destroy() { off.forEach((f) => f()); unsub(); if (v.routeOn) ctx.store.set({ cursor: 0 }, 'connections'); stopTrace(v); last = 0; v.hover = null; v.pointer = null; draw(v, 0, 0); },
      attract: (p) => ({ x: v.nodes[p % Math.max(1, v.nodes.length)]?.x, y: v.nodes[p % Math.max(1, v.nodes.length)]?.y, el: v.cv }),
    };
  }

  // Trace the loaded night through the web, one song a beat. The route overlay reads the shared cursor.
  function stopTrace(v) {
    clearInterval(v.tracer);
    v.routeOn = false;
  }

  function trace(v, ctx) {
    stopTrace(v);
    const s = ctx.data.shows[ctx.store.get().show];
    v.routeOn = true;
    ctx.store.set({ cursor: 0 }, 'connections');
    if (HUB.env.reducedMotion) { ctx.store.set({ cursor: s.tracks.length - 1 }, 'connections'); return s; }
    v.tracer = setInterval(() => {
      const k = ctx.store.get().cursor + 1;
      if (k >= s.tracks.length) { clearInterval(v.tracer); return; }
      ctx.store.set({ cursor: k }, 'connections');
    }, HUB.motion.T.beat);
    return s;
  }

  // "Set I 25 times and Set II 15": the sets a count is nonzero in, named the way a setlist names them.
  function bySet(ctx, counts, first) {
    const parts = counts.map((n, i) => [ctx.data.setNames[first + i], n]).filter(([, n]) => n > 0);
    if (!parts.length) return null;
    const said = parts.map(([name, n], i) => (i === 0 ? `${name} ${plural(n, 'time')}` : `${name} ${fmt(n)}`));
    return said.length === 1 ? said[0] : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
  }
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;

  // Where the picked song sits in a show: openers and closers set by set, and its encores. With no song
  // picked it starts from the most-played song on the web.
  function wherePlayed(v, ctx) {
    stopTrace(v);
    const d = ctx.derived;
    let song = ctx.store.get().song;
    if (song == null) song = v.byPlays[0].id;
    ctx.store.set({ song }, 'connections');
    const title = ctx.data.songs[song].title, p = d.setPositions(song);
    if (p.thin) return `${title} is on only ${plural(p.nights, 'counted setlist')}, too few to say where it sits in a show.`;
    const opens = bySet(ctx, p.opens, 0), closes = bySet(ctx, p.closes, 0), encores = p.encores[0] + p.encores[1];
    const said = [opens ? `opens ${opens}` : 'never opens a set', closes ? `closes ${closes}` : 'never closes one',
      encores ? `comes in an encore ${plural(encores, 'time')}` : 'never comes in an encore'];
    return `${title}, on ${plural(p.nights, 'counted setlist')}: ${said[0]}; ${said[1]}; ${said[2]}.`;
  }

  const tries = [
    { label: 'Where this song sits in a show', run: wherePlayed },
    { label: 'The most common segue', run(v, ctx) {
      stopTrace(v);
      const p = ctx.derived.pairs(), top = p.list[0], name = (i) => ctx.data.songs[i].title;
      ctx.store.set({ song: top.a }, 'connections');
      return `${name(top.a)} > ${name(top.b)}, ${fmt(top.c)} times. The runner-up pair has ${fmt(p.list[1].c)}.`;
    } },
    { label: 'The song with the most ways out', run(v, ctx) {
      stopTrace(v);
      const outs = new Map();
      for (const p of ctx.derived.pairs().list) if (p.a !== p.b) outs.set(p.a, (outs.get(p.a) || 0) + 1);
      const [song, n] = [...outs].reduce((a, b) => (b[1] > a[1] ? b : a));
      ctx.store.set({ song }, 'connections');
      return `${ctx.data.songs[song].title} has run straight into ${fmt(n)} different songs.`;
    } },
    { label: 'Show the rarer segues', run(v, ctx) {
      stopTrace(v);
      const p = ctx.derived.pairs();
      ctx.store.set({ song: null }, 'connections');
      setMin(v, 3);
      return `Now drawing every segue played ${v.min} times or more. ${fmt(p.once)} of the ${fmt(p.list.length)} pairs ever played happened exactly once, too many to draw.`;
    } },
    { label: 'Trace one night through the web', run(v, ctx) {
      ctx.store.set({ song: null }, 'connections');
      const s = trace(v, ctx);
      return `${s.date} at ${s.venue.name}, song by song. Dashed rings are songs this web leaves out.`;
    } },
  ];

  // The tile: the song with the most segue partners, its nine most frequent, and where the first five went next.
  function art(ctx) {
    const { list } = ctx.derived.pairs(), from = new Map();
    for (const p of list) { if (!from.has(p.a)) from.set(p.a, []); from.get(p.a).push(p); }
    let hub = null;
    for (const [song, out] of from) if (!hub || out.length > from.get(hub).length) hub = song;
    if (hub == null) return HUB.tileArt([]);
    const top = from.get(hub).slice(0, 9), max = top[0].c;
    const nodes = top.map((p, i) => ({ song: p.b, c: p.c, x: 66 + (i % 2) * 6, y: 4 + (i * 38) / Math.max(1, top.length - 1) }));
    const next = nodes.slice(0, 5).flatMap((n) => (from.get(n.song) || []).filter((p) => p.b !== hub).slice(0, 2)
      .map((p, k) => ({ from: n, c: p.c, x: 104 + k * 8, y: n.y + (k ? 3 : -3) })));
    const nextMax = Math.max(1, ...next.map((s) => s.c));
    const curve = (ax, ay, bx, by) => `M${ax} ${ay} C${(ax + bx) / 2} ${ay}, ${(ax + bx) / 2} ${by}, ${bx} ${by}`;
    return HUB.tileArt([
      ...nodes.map((n) => ['path', { d: curve(22, 23, n.x, n.y), fill: 'none', stroke: 'var(--segue)', 'stroke-width': 0.4 + (1.6 * n.c) / max }]),
      ...next.map((s) => ['path', { d: curve(s.from.x, s.from.y, s.x, s.y), fill: 'none', stroke: 'var(--ground)', 'stroke-width': 0.35 + (0.9 * s.c) / nextMax }]),
      ...next.map((s) => ['circle', { cx: s.x, cy: s.y, r: 1.2, fill: 'var(--ground-fill)' }]),
      ...nodes.map((n) => ['circle', { cx: n.x, cy: n.y, r: 1 + (1.6 * n.c) / max, fill: 'var(--ground)' }]),
      ['circle', { cx: 22, cy: 23, r: 4.2, fill: 'var(--now)' }],
    ]);
  }

  HUB.register({ id: 'connections', by: 'dommango', order: 2, key: true, title: 'Song connections', does: 'Pick a song. See where it goes > next.',
    how: () => ['Each line is a ', HUB.term('segue'), ' from one song into another. Click a song to see where it goes.'],
    art, tries, loop: true, reads: ['song'], poster, mount, explorable: true });
})();
