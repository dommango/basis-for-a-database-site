// Segue Network: which songs segue into which, every song drawn as its own fingerprint, and how one night travels
// through that map. A picked song takes the middle with its segues in orbit round it.
(function () {
  const { el, fmt, clamp } = HUB;
  const G = () => HUB.webGraph, O = () => HUB.webOrbit;
  const FIND = 24;          // px round the pointer in which a song is found
  const GLIDE = 900;        // ms for a picked song to reach the middle, or for the web to come back
  const NAMES_EVERY = 250;  // ms between two placings of the names while songs are moving

  function poster(root, ctx) {
    const v = { ctx, min: HUB.env.phone ? 8 : 6, hover: null, pointer: null, view: { x: 0, y: 0 }, quality: 1,
      orbit: null, mix: 0, turn: 1, drift: 0, sprites: new Map(), names: new Map(), namedAt: 0 };
    v.plays = G().plays(ctx);
    v.knob = el('button', { type: 'button', class: 'scrub', role: 'slider', 'aria-label': 'Minimum times a segue was made',
      'aria-valuemin': minFloor(), 'aria-valuemax': 20, 'aria-valuenow': v.min, text: String(v.min) });
    v.sizeNote = el('span');
    v.cv = el('canvas', { role: 'img', 'aria-label': 'Network of song-to-song segues' });
    v.stage = el('div', { class: 'stage web-stage', 'data-tip-anchor': '' }, v.cv);
    v.panel = HUB.webPanel.make();
    v.key = HUB.webPanel.key(ctx);
    root.append(el('p', { class: 'web-knob muted' }, ['Each line is a ', HUB.term('segue'), ' out of one song into another, made at least ', v.knob, ' times', v.sizeNote, '. Drag the number.']),
      v.key.root, el('div', { class: 'web-wrap' }, [v.stage, v.panel.root]));
    size(v);
    rebuild(v, false);
    pick(v, false);
    draw(v, 0, 0);
    return v;
  }

  function size(v) {
    v.W = v.stage.clientWidth || 800;
    v.H = Math.round(Math.max(420, Math.min(680, v.W * 0.62)));
    v.g = HUB.setCanvasSize(v.cv, v.W, v.H);
    v.small = O().isCompact(v.W);
    v.px = v.small ? 10.5 : 11.5;
    v.key.compact(v.small);
  }

  // The forces that spread the songs out, with room between them for their names.
  function forces(v) {
    const crowd = v.nodes.length > 100;
    v.sim.force('link', d3.forceLink(v.links).id((d) => d.id).distance(v.small ? 52 : 96).strength((l) => (l.source.aside ? 0.6 : v.small ? 0.2 : 0.14)))
      .force('charge', d3.forceManyBody().strength(v.small ? -70 : crowd ? -150 : -330).distanceMax(v.W * 0.6))
      .force('collide', d3.forceCollide((d) => v.rS(d.p) + (v.small ? 5 : crowd ? 5 : 12)).iterations(2))
      .force('room', HUB.songNames.roomForce(HUB.songNames.roomy(v.g, webItems(v), v, 0.45), (d) => v.rS(d.p) + 4, v.W))
      .force('center', null)
      // The songs with the most lines are held closest to the middle, and those with one or two spread out round them.
      .force('x', d3.forceX((d) => v.W * (0.5 + 0.42 * d.aside)).strength((d) => (d.aside ? 0.12 : 0.02 + 0.012 * Math.min(20, d.ties))))
      .force('y', d3.forceY(v.H / 2).strength((d) => (d.aside ? 0.02 : 0.05 + 0.014 * Math.min(20, d.ties))));
  }

  function rebuild(v, live) {
    const { nodes, links } = G().build(v.ctx, v.min, v.plays, v.nodes);
    v.nodes = nodes; v.links = links;
    const [least, most] = v.small ? (nodes.length > 60 ? [4, 10] : [5, 14]) : nodes.length > 100 ? [6, 20] : [7, 24];
    v.rS = d3.scaleSqrt().domain([0, d3.max(nodes, (d) => d.p) || 1]).range([least, most]);
    v.wS = d3.scaleLinear().domain([v.min, d3.max(links, (l) => l.c) || v.min + 1]).range([0.8, 6]);
    if (v.sim) v.sim.on('tick', null).on('end', null).stop();
    G().seed(nodes, links, v.W, v.H);
    v.sim = d3.forceSimulation(nodes).alphaMin(0.00005).stop();   // long enough for the names' room to clear
    v.byPlays = nodes.slice().sort((a, b) => b.p - a.p);
    v.byId = new Map(nodes.map((n) => [n.id, n]));
    forces(v);
    v.sim.on('end', () => clearNames(v, true));
    v.sim.on('tick', () => { clampNodes(v); v.moved = true; if (HUB.env.reducedMotion) draw(v, 0, 0); });
    settle(v, live);
    v.capBase = HUB.env.phone ? 150 : 400;
    v.parts = G().particles(links, Math.round(v.capBase * v.quality));
    v.sizeNote.textContent = ` (${fmt(links.length)} line${links.length === 1 ? '' : 's'}, ${fmt(nodes.length)} songs)`;
    v.knob.textContent = String(v.min);
    v.knob.setAttribute('aria-valuenow', v.min);
  }

  const settled = (v) => v.sim.alpha() < v.sim.alphaMin() && v.sim.alphaTarget() === 0;

  // Let the songs find their places: in view where things may move, at once where they may not.
  function settle(v, live) {
    v.moved = true;
    if (live && !HUB.env.reducedMotion) { v.sim.alpha(0.6).restart(); return; }
    v.sim.alpha(1).stop();
    for (let i = 0; i < 500; i++) { v.sim.tick(); clampNodes(v); }
    v.sim.alpha(0);
    clearNames(v, false);
  }

  // Once the songs are at rest, the few still in the way of a most-played song's name move out of it.
  function clearNames(v, live) {
    const { moved, sides } = HUB.songNames.clear(v.g, webItems(v), v), clearing = {};
    const from = new Map([...moved.keys()].map((id) => { const { x, y } = v.byId.get(id); return [id, { x, y }]; }));
    v.clearing = clearing;
    const step = (p) => {
      if (v.clearing !== clearing || !settled(v)) return;   // a drag or a new number has set the songs moving again
      const e = HUB.motion.easeInOut(p);
      for (const [id, to] of moved) { const n = v.byId.get(id), was = from.get(id); n.x = HUB.lerp(was.x, to.x, e); n.y = HUB.lerp(was.y, to.y, e); }
      v.moved = true;
      if (p >= 1) { v.clearing = null; v.sides = sides; }
      if (live && HUB.env.reducedMotion) draw(v, 0, 0);
    };
    if (live && moved.size) HUB.clock.animate(GLIDE, step); else step(1);
  }

  function clampNodes(v) {
    for (const d of v.nodes) { const r = v.rS(d.p) + 4; d.x = clamp(d.x, r, v.W - r); d.y = clamp(d.y, r + 18, v.H - r - 6); }
  }

  // ---- A picked song and its orbits ----

  // The song the store holds, where it is one: Drumz is not.
  function picked(ctx) {
    const { song } = ctx.store.get();
    return song != null && HUB.segueWords.isSong(ctx, song) ? song : null;
  }

  // Bring the picture round to the song the store holds: into orbit, from one sun to the next, or back to the web.
  function pick(v, live) {
    const song = picked(v.ctx), glide = {};
    v.glide = glide;
    v.hover = null;
    HUB.webPanel.render(v.panel, v.ctx, song, v.min, minFloor());
    v.key.show(song != null);
    v.cv.setAttribute('aria-label', song == null ? 'Network of song-to-song segues' : `The segues out of ${v.ctx.data.songs[song].title}, in orbit round it`);
    if (song == null && !v.orbit) return;
    const fromMix = v.mix, was = v.orbit && song != null ? spots(v) : null;
    if (song != null) {
      const all = HUB.segueWords.segues(v.ctx), by = (key, other) => all.filter((p) => p[key] === song && p.c >= v.min).map((p) => ({ id: p[other], c: p.c }));
      v.orbit = O().build(song, by('a', 'b'), by('b', 'a'), { W: v.W, H: v.H, nameOf: (id) => v.ctx.data.songs[id].title, radiusOf: (id) => v.rS(v.plays.get(id) || 0) });
      v.was = was;
      v.orbitNames = new Map();
    }
    const step = (p) => {
      if (v.glide !== glide) return;
      const e = HUB.motion.easeInOut(p);
      v.mix = HUB.lerp(fromMix, song == null ? 0 : 1, e);
      v.turn = was ? e : 1;
      if (p >= 1) { v.was = null; if (song == null) v.orbit = null; }
      if (HUB.env.reducedMotion || !HUB.clock.quality()) draw(v, 0, 0);
    };
    if (live) HUB.clock.animate(GLIDE, step); else step(1);
  }

  // Where every song of the orbit view is right now, part way along its glide or not, and how much of it shows.
  function spots(v) {
    return new Map(O().items(v.orbit).map((it) => {
      let at = O().spot(v.orbit, it, v.drift), alpha = 1;
      const from = v.was && v.turn < 1 ? v.was.get(it.id) : null, home = v.byId.get(it.id);
      if (from) at = { x: HUB.lerp(from.x, at.x, v.turn), y: HUB.lerp(from.y, at.y, v.turn) };
      else if (v.was) alpha = v.turn;
      if (v.mix < 1 && home) at = { x: HUB.lerp(home.x + v.view.x, at.x, v.mix), y: HUB.lerp(home.y + v.view.y, at.y, v.mix) };
      else if (v.mix < 1) alpha = v.mix;
      return [it.id, { it, ...at, alpha }];
    }));
  }

  // ---- Drawing ----

  // A song's fingerprint on a disc of the page's own colour, so no line runs through it. Drawn once per size, then stamped.
  function stamp(v, song, r, x, y) {
    const d = Math.round(2 * r), key = song + '|' + d;
    if (!v.sprites.has(key)) v.sprites.set(key, HUB.songDisc.ball(v.ctx, song, d));
    const g = v.g;
    g.fillStyle = v.ctx.palette.surface;
    g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.fill();
    g.drawImage(v.sprites.get(key), x - d / 2, y - d / 2, d, d);
  }

  function draw(v, t, dt) {
    const g = v.g, dpr = Math.min(2, devicePixelRatio || 1), rm = HUB.env.reducedMotion;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, v.W, v.H);
    if (v.quality > 0.3) G().lattice(g, v.W, v.H, rm ? 0 : t, v.ctx.palette.peak);
    if (v.mix < 1) drawWeb(v, dt, 1 - v.mix);
    if (v.orbit) drawOrbit(v);
    g.globalAlpha = 1;
  }

  // The loaded show's path, up to the arcs playhead. Songs the web lacks at this threshold, and a drum jam, become ghost nodes.
  function route(v) {
    const st = HUB.store.get(), s = v.ctx.data.shows[st.show];
    if (!s || !v.routeOn) return null;
    const upto = Math.min(st.cursor, s.tracks.length - 1);
    return s.tracks.slice(0, upto + 1).map((t, k) => v.byId.get(t.song) || {
      ghost: true, id: t.song, name: HUB.drumJam.lineTitle(v.ctx.data.songs[t.song]),
      x: v.W * (0.08 + 0.84 * HUB.hash01(t.song, 11)), y: v.H * (0.1 + 0.8 * HUB.hash01(t.song, 12)), k });
  }

  const webItems = (v) => v.byPlays.map((d) => ({ id: d.id, x: d.x, y: d.y, reach: v.rS(d.p) + 1, name: d.name }));

  // The names that fit, most-played songs first. Placed again only once songs have moved, and not every frame.
  function webNames(v) {
    const now = performance.now(), rest = settled(v) && !v.clearing, still = HUB.env.reducedMotion || rest;
    if (v.moved && (still || now - v.namedAt > NAMES_EVERY)) {
      v.webItems = webItems(v);
      // Moving, a name keeps its side so it does not hop about; at rest all are placed afresh, the
      // most-played on the sides cleared for them, so no side kept from the way there takes their room.
      v.names = HUB.songNames.place(v.g, v.webItems, v, rest ? v.sides : v.names);
      v.namedAt = now;
      v.moved = !still;
    }
    return v.webItems || [];
  }

  // A line's thickness: by its count, and never so thick for the length that shows that it reads as a stub.
  function thick(v, l) {
    const shows = Math.hypot(l.target.x - l.source.x, l.target.y - l.source.y) - v.rS(l.source.p) - v.rS(l.target.p) - 8;
    return Math.min(v.wS(l.c), Math.max(0.8, shows * 0.08));
  }

  function drawWeb(v, dt, alpha) {
    const g = v.g, P = v.ctx.palette, flying = v.orbit ? new Set(O().items(v.orbit).map((it) => it.id)) : null;
    g.save();
    g.translate(v.view.x, v.view.y);
    g.strokeStyle = P.segue; g.globalAlpha = (v.links.length > 500 ? 0.22 : 0.45) * alpha;
    for (const l of v.links) {
      const c = G().bend(l);
      g.lineWidth = thick(v, l);
      g.beginPath(); g.moveTo(l.source.x, l.source.y); g.quadraticCurveTo(c.x, c.y, l.target.x, l.target.y); g.stroke();
    }
    if (!HUB.env.reducedMotion) {
      g.fillStyle = P.text; g.globalAlpha = 0.8 * alpha;
      for (const p of v.parts) {
        p.t = (p.t + dt * (0.00021 + p.l.c / 540000)) % 1;
        const at = G().along(p.l, p.t);
        g.beginPath(); g.arc(at.x, at.y, 1.2 + thick(v, p.l) * 0.2, 0, 7); g.fill();
      }
    }
    const path = route(v);
    if (path && path.length) drawRoute(v, path, alpha);
    g.globalAlpha = alpha;
    for (const d of v.nodes) if (!flying || !flying.has(d.id)) stamp(v, d.id, v.rS(d.p), d.x, d.y);
    if (v.hover && !v.orbit) pointed(v, v.hover, v.rS(v.hover.p) + 6);
    for (const it of webNames(v)) {
      const side = v.names.get(it.id), d = v.byId.get(it.id);
      if (side && d) HUB.songNames.draw(g, P, { ...it, x: d.x, y: d.y }, side, v);
    }
    g.restore();
  }

  // The cream ring round the song under the pointer.
  function pointed(v, at, r) {
    v.g.strokeStyle = v.ctx.palette.text; v.g.lineWidth = 1;
    v.g.beginPath(); v.g.arc(at.x, at.y, r, 0, 7); v.g.stroke();
  }

  function drawOrbit(v) {
    const g = v.g, P = v.ctx.palette, o = v.orbit, moving = !HUB.env.reducedMotion, arrived = v.mix * v.turn;
    O().lines(g, P, o, { drift: v.drift, moving, alpha: arrived });
    const at = spots(v);
    for (const s of [...at.values()].reverse()) {   // the sun last, over everything
      g.globalAlpha = s.alpha;
      const r = v.mix < 1 && v.byId.has(s.it.id) ? HUB.lerp(v.rS(v.byId.get(s.it.id).p), s.it.r, v.mix) : s.it.r;
      stamp(v, s.it.id, r, s.x, s.y);
      g.globalAlpha = s.alpha * arrived;
      O().ring(g, P, s.it, s);
      if (v.hover === s.it && s.it.kind !== 'sun') pointed(v, s, O().reach(s.it) + 5);
    }
    // The names come in once the songs are nearly in place.
    g.globalAlpha = clamp((arrived - 0.6) / 0.4, 0, 1);
    if (!g.globalAlpha) return;
    const items = O().named(o, v.drift), now = performance.now();
    if (!v.orbitNames.size || now - v.namedAt > NAMES_EVERY) { v.orbitNames = HUB.songNames.place(g, items, v, v.orbitNames); v.namedAt = now; }
    for (const it of items) if (v.orbitNames.has(it.id)) HUB.songNames.draw(g, P, it, v.orbitNames.get(it.id), v);
  }

  function drawRoute(v, path, alpha) {
    const g = v.g, P = v.ctx.palette;
    g.globalAlpha = alpha; g.strokeStyle = P.now; g.lineWidth = 2;
    g.beginPath();
    path.forEach((n, i) => (i ? g.lineTo(n.x, n.y) : g.moveTo(n.x, n.y)));
    g.stroke();
    for (const n of path.filter((x) => x.ghost)) {
      g.strokeStyle = P.ground; g.lineWidth = 1; g.setLineDash([2, 3]);
      g.beginPath(); g.arc(n.x, n.y, 5, 0, 7); g.stroke(); g.setLineDash([]);
    }
    const cur = path[path.length - 1];
    g.strokeStyle = P.now; g.lineWidth = 2; g.beginPath(); g.arc(cur.x, cur.y, (cur.ghost ? 5 : v.rS(cur.p)) + 6, 0, 7); g.stroke();
    if (!cur.ghost && v.names.has(cur.id)) return;
    g.fillStyle = P.text; g.font = '12px "IBM Plex Mono", monospace'; g.textAlign = 'left';
    g.fillText(cur.name, cur.x + (cur.ghost ? 12 : v.rS(cur.p) + 12), cur.y + 4);
  }

  // The lowest threshold the scrubber allows.
  function minFloor() { return HUB.env.phone ? 5 : 3; }

  function setMin(v, n) {
    n = clamp(Math.round(n), minFloor(), 20);
    if (n === v.min) return;
    v.min = n;
    rebuild(v, true);
    pick(v, true);
    refresh(v);
  }

  // Under reduced motion nothing asks for frames, so a change is drawn on the spot.
  function refresh(v) { if (HUB.env.reducedMotion) draw(v, 0, 0); else HUB.clock.wake(); }

  // What pointing at a song says: how often it was played, how often it segued on, and into what.
  function facts(v, id) {
    const { ctx } = v, { list, total } = HUB.segueWords.movesOut(ctx, id), n = v.plays.get(id) || 0;
    const count = (k) => (k === 1 ? ['once', ''] : [fmt(k), ' times']);
    return [ctx.data.songs[id].title, ['Played', ...count(n)],
      ...(list.length ? [['Segued out of', count(total)[0], `${count(total)[1]} (${HUB.pct(total / n)})`],
        [list.length === 1 ? 'Always into' : 'Most often into', ctx.data.songs[list[0].b].title, `, ${HUB.segueWords.times(list[0].c)}`]] : [['Never segued into another song', '']]),
      [`${HUB.webPanel.press()} for ${picked(ctx) === id ? 'the whole web' : 'its segues out'}`, '']];
  }

  // The song at a place on the canvas, in whichever of the two pictures is up: { id, hover } or null.
  function songAt(v, x, y) {
    if (!v.orbit) { const n = v.sim.find(x - v.view.x, y - v.view.y, FIND); return n ? { id: n.id, hover: n } : null; }
    let best = null, near = Infinity;
    for (const s of spots(v).values()) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < Math.max(FIND, O().reach(s.it)) && d < near) { best = { id: s.it.id, hover: s.it }; near = d; }
    }
    return best;
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f, o) => { n.addEventListener(e, f, o); off.push(() => n.removeEventListener(e, f, o)); };
    let last = 0, drag = null;
    const local = (e) => { const b = v.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    // Scrubbable number: drag sideways or use arrow keys.
    on(v.knob, 'pointerdown', (e) => { drag = { x: e.clientX, n: v.min }; v.knob.setPointerCapture(e.pointerId); e.preventDefault(); });
    on(v.knob, 'pointermove', (e) => { if (drag) setMin(v, drag.n + (e.clientX - drag.x) / 14); });
    on(v.knob, 'pointerup', () => { drag = null; });
    on(v.knob, 'keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setMin(v, v.min + 1); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setMin(v, v.min - 1); }
    });
    const point = (hit, x, y) => {
      v.hover = hit ? hit.hover : null;
      v.cv.style.cursor = hit ? 'pointer' : 'default';
      if (hit) ctx.tip.show(facts(v, hit.id), x, y); else ctx.tip.hide();
    };
    on(v.cv, 'pointermove', (e) => {
      if (e.buttons || e.pointerType === 'touch') return;
      point(songAt(v, ...local(e)), e.clientX, e.clientY);
      refresh(v);
    });
    on(v.cv, 'pointerleave', () => { point(null); refresh(v); });
    on(v.cv, 'click', (e) => {
      const hit = songAt(v, ...local(e)), cur = picked(ctx);
      point(null);
      ctx.store.set({ song: hit && hit.id !== cur ? hit.id : null }, 'connections');
    });
    on(v.panel.root, 'click', (e) => {
      const row = e.target.closest('[data-song]');
      if (row) ctx.store.set({ song: +row.dataset.song }, 'connections');
      else if (e.target.closest('[data-clear]')) ctx.store.set({ song: null }, 'connections');
      else return;
      // The row just pressed is gone: the reader follows it to the new song, and to its picture if that is off the screen.
      if (row) v.panel.now.querySelector('.ego-h').focus({ preventScroll: true });
      if (v.cv.getBoundingClientRect().bottom < v.H / 2) v.stage.scrollIntoView({ block: 'start', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
    });
    // A mouse can drag a song about the web. A finger can't: one that lands on the picture scrolls the page.
    const dragB = d3.drag().touchable(false).filter((e) => !e.button && !v.orbit)
      .subject((e) => { const [x, y] = local(e.sourceEvent); return v.sim.find(x - v.view.x, y - v.view.y, FIND); })
      .on('drag', (e) => {
        const [x, y] = local(e.sourceEvent);
        if (e.subject.fx == null) { v.sim.alphaTarget(0.25).restart(); ctx.tip.hide(); }
        e.subject.fx = x - v.view.x; e.subject.fy = y - v.view.y;
        HUB.clock.wake();
      })
      .on('end', (e) => { v.sim.alphaTarget(0); e.subject.fx = null; e.subject.fy = null; });
    d3.select(v.cv).call(dragB);
    off.push(() => { d3.select(v.cv).on('.drag', null); v.sim.on('tick', null).on('end', null).stop(); v.clearing = null; });
    const unsub = ctx.store.subscribe(['song', 'cursor', 'show'], (st, changed) => {
      if (changed.includes('song')) { if (picked(ctx) != null) stopTrace(v); pick(v, true); }
      if (changed.includes('show')) v.routeOn = false;
      refresh(v);
    });
    return {
      loop: true,
      frame(t) {
        const dt = last ? Math.min(50, t - last) : 16;
        last = t;
        // Degrade ladder: halve particles, then drop the lattice, when frames run long.
        const q = HUB.clock.quality();
        if (q !== v.quality) { v.quality = q; v.parts = G().particles(v.links, Math.round(v.capBase * q)); }
        // The orbits drift, and wait while the reader points at a song on them.
        if (v.orbit && !v.hover) v.drift = (v.drift + dt * (2 * Math.PI / O().TURN_MS)) % (2 * Math.PI);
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
      resize() {
        const was = v.W;
        size(v);
        if (v.W !== was) { rebuild(v, true); pick(v, false); }
        draw(v, 0, 0);
      },
      destroy() { v.glide = null; off.forEach((f) => f()); unsub(); if (v.routeOn) ctx.store.set({ cursor: 0 }, 'connections'); stopTrace(v); last = 0; v.hover = null; draw(v, 0, 0); },
      attract(p) {
        const all = v.orbit ? [...spots(v).values()] : v.nodes, at = all[p % Math.max(1, all.length)];
        return { x: at?.x, y: at?.y, el: v.cv };
      },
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
    let song = picked(ctx);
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
      const list = HUB.segueWords.segues(ctx), top = list[0], name = (i) => ctx.data.songs[i].title;
      ctx.store.set({ song: top.a }, 'connections');
      return `${name(top.a)} segued into ${name(top.b)} ${fmt(top.c)} times. The next most common segue was made ${fmt(list[1].c)}.`;
    } },
    { label: 'Trace one night through the web', run(v, ctx) {
      ctx.store.set({ song: null }, 'connections');
      const s = trace(v, ctx);
      return `${s.date} at ${s.venue.name}, in setlist order. Dashed rings are songs and other setlist entries this web leaves out.`;
    } },
    { label: 'The song that segues into the most others', run(v, ctx) {
      stopTrace(v);
      const outs = new Map();
      for (const p of HUB.segueWords.segues(ctx)) outs.set(p.a, (outs.get(p.a) || 0) + 1);
      const [song, n] = [...outs].reduce((a, b) => (b[1] > a[1] ? b : a));
      ctx.store.set({ song }, 'connections');
      return `${ctx.data.songs[song].title} has segued into ${fmt(n)} different songs.`;
    } },
    { label: 'Show the rarer segues', run(v, ctx) {
      stopTrace(v);
      const list = HUB.segueWords.segues(ctx);
      ctx.store.set({ song: null }, 'connections');
      setMin(v, 3);
      return `Now drawing every segue made ${v.min} times or more. ${fmt(list.filter((p) => p.c === 1).length)} of the ${fmt(list.length)} segues from one song into another were made exactly once, too many to draw.`;
    } },
  ];

  // The tile: this view's network in miniature. The song with the most segue partners sits in the middle, the
  // songs it trades segues with most ring it, and the songs those lead on to sit outside, every tie as wide as it was played.
  function art(ctx) {
    const { nodes, links } = G().miniature(HUB.segueWords.segues(ctx));
    const widest = Math.max(1, ...links.map((l) => l.c)), busiest = Math.max(1, ...nodes.map((n) => n.c));
    const FILLS = ['var(--now)', 'var(--segue)', 'var(--ground)'];
    return HUB.tileArt([
      ...links.map((l) => ['line', { x1: l.a.x, y1: l.a.y, x2: l.b.x, y2: l.b.y,
        stroke: l.a.ring + l.b.ring < 3 ? 'var(--segue)' : 'var(--ground)', 'stroke-width': 0.4 + (1.6 * l.c) / widest }]),
      ...nodes.map((n) => ['circle', { cx: n.x, cy: n.y, r: n.ring ? 1.3 + (1.7 * n.c) / busiest : 4.2, fill: FILLS[n.ring] }]),
    ]);
  }

  HUB.register({ id: 'connections', by: 'dommango', order: 2, key: true, title: 'Segue Network', does: 'See which songs each song segues into.',
    art, tries, loop: true, reads: ['song'], poster, mount, explorable: true });
})();
