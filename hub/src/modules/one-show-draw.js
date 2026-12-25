// Arc diagram renderer. Songs are nodes on one baseline; SEGUE segments join songs that flow into each other;
// REPRISE arcs join a song to its reprise later that night. Horizontal on wide stages, vertical on phones.
(function () {
  const { svg } = HUB;
  const FILM = ['In the Hall of the Mountain King', 'Dance of the Sugar Plum Fairies'];

  const NAME_MAX = 28, SLANT_MAX = 24; // a slanted name any longer runs off the drawing's foot

  HUB.arcLayout = function arcLayout(show, width, derived) {
    const n = show.tracks.length, vertical = width < 640, SET_GAP = 48;
    const sets = new Set(show.tracks.map((t) => t.set)).size;
    const step = vertical ? 38 : HUB.clamp((width - 80 - (sets - 1) * SET_GAP) / Math.max(1, n), 30, 64);
    let p = vertical ? 44 : 40, prev = null;
    const pos = show.tracks.map((t) => { if (prev !== null && t.set !== prev) p += SET_GAP; prev = t.set; const v = p; p += step; return v; });
    const arcs = derived.returns(show);
    const len = p + (vertical ? 20 : 30);
    const base = vertical ? Math.max(120, Math.round(width * 0.36)) : 250;
    const maxOff = base - (vertical ? 14 : 44);
    const span = (a, b) => Math.abs(pos[b] - pos[a]);
    const arcH = (a, b) => Math.min(maxOff, span(a, b) * (vertical ? 0.42 : 0.55) + 18);
    const pt = (q, off) => (vertical ? [base - off, q] : [q, base - off]);
    return { vertical, pos, arcs, base, pt, arcH, W: vertical ? width : Math.max(width, len), H: vertical ? len : base + 160, step };
  };

  HUB.arcDraw = function arcDraw(host, ctx) {
    const P = ctx.palette;
    const root = svg('svg', { class: 'arc-svg', role: 'img' });
    host.append(root);
    let G = null, show = null, layers = {};

    function arcPath(a, b, h, scale = 1) {
      const A = G.pt(G.pos[a], 0), B = G.pt(G.pos[b], 0), C1 = G.pt(G.pos[a], h * scale), C2 = G.pt(G.pos[b], h * scale);
      return `M${A} C${C1} ${C2} ${B}`;
    }

    function render(s, width, opts = {}) {
      show = s;
      G = HUB.arcLayout(s, width, ctx.derived);
      root.replaceChildren();
      root.setAttribute('width', G.W); root.setAttribute('height', G.H); root.setAttribute('viewBox', `0 0 ${G.W} ${G.H}`);
      root.setAttribute('aria-label', `Setlist of ${s.date}: ${ctx.derived.songsOf(s).length} songs, ${G.arcs.length} reprises`);
      const L = (layers = { pool: svg('g'), arcs: svg('g'), moire: svg('g'), base: svg('g'), peak: svg('g'), nodes: svg('g'), busts: svg('g'), film: svg('g'), labels: svg('g'), head: svg('g') });
      Object.values(L).forEach((g) => root.append(g));
      L.pool.append(svg('circle', { class: 'pool', r: 120, cx: -200, cy: -200, fill: 'url(#arcpool)' }));
      root.prepend(svg('defs', {}, svg('radialGradient', { id: 'arcpool' }, [svg('stop', { offset: 0, 'stop-color': P.now, 'stop-opacity': 0.16 }),
        svg('stop', { offset: 1, 'stop-color': P.now, 'stop-opacity': 0 })])));
      // set labels
      const groups = new Map();
      s.tracks.forEach((t) => { if (!groups.has(t.set)) groups.set(t.set, []); groups.get(t.set).push(t.k); });
      for (const [set, ks] of groups) {
        const a = G.pos[ks[0]], b = G.pos[ks[ks.length - 1]];
        const [x, y] = G.vertical ? [G.base + 16, a - 18] : [(a + b) / 2, 18];
        L.labels.append(svg('text', { class: 'lbl', x, y, 'text-anchor': G.vertical ? 'start' : 'middle', text: ctx.data.setNames[set].toUpperCase() }));
      }
      // return arcs: a single RETURN line at rest; the moiré families appear while the playhead is inside
      G.arcs.forEach(([a, b], idx) => {
        const h = G.arcH(a, b);
        const path = svg('path', { d: arcPath(a, b, h), class: 'arc', fill: 'none', stroke: P.return, 'stroke-width': 2, 'stroke-linecap': 'round', 'data-a': a, 'data-b': b });
        L.arcs.append(path);
        const fam = svg('g', { class: 'moire', 'data-a': a, 'data-b': b, opacity: 0 });
        for (let j = 0; j < 10; j++) fam.append(svg('path', { d: arcPath(a, b, h, 1 - j * 0.045 - (j % 2) * 0.022), fill: 'none', stroke: j % 2 ? P.peak[j % 7] : P.return, 'stroke-width': 0.75 }));
        L.moire.append(fam);
        if (opts.animate && !HUB.env.reducedMotion) {
          const len = path.getTotalLength();
          path.style.strokeDasharray = len; path.style.strokeDashoffset = len;
          setTimeout(() => HUB.clock.animate(HUB.motion.T.bar, (p) => { path.style.strokeDashoffset = len * (1 - HUB.motion.easeInOut(p)); }), 300 + idx * HUB.motion.stagger(G.arcs.length));
        }
      });
      // baseline: SEGUE where songs flow into each other, a break where the band stopped
      s.tracks.forEach((t, k) => {
        if (!ctx.derived.segueAt(s, k)) return;
        const [x1, y1] = G.pt(G.pos[k], 0), [x2, y2] = G.pt(G.pos[k + 1], 0);
        L.base.append(svg('line', { x1, y1, x2, y2, stroke: P.segue, 'stroke-width': 3, 'stroke-linecap': 'round' }));
      });
      // nodes, labels
      s.tracks.forEach((t, k) => {
        const [x, y] = G.pt(G.pos[k], 0);
        const title = HUB.drumJam.lineTitle(ctx.data.songs[t.song]);
        L.nodes.append(svg('circle', { class: 'node', cx: x, cy: y, r: 5, 'data-k': k }));
        const max = G.vertical ? NAME_MAX : SLANT_MAX;
        const short = title.length > max ? title.slice(0, max - 1) + '…' : title;
        const lbl = G.vertical
          ? svg('text', { class: 'song', x: G.base + 16, y: y + 4, 'data-k': k, text: short })
          : svg('text', { class: 'song', transform: `translate(${x + 3},${y + 22}) rotate(55)`, 'data-k': k, text: short });
        if (FILM.includes(title)) lbl.classList.add('film');
        L.labels.append(lbl);
      });
      bustTags(s, L.busts);
      L.head.append(svg('circle', { class: 'head', r: 9, cx: -50, cy: -50, fill: 'none', stroke: P.now, 'stroke-width': 2 }));
      setCursor(-1);
      return G;
    }

    // Bust-out tags: a gold flag on the first play of a song the band had set aside for 100
    // setlists or more. Songs that came back together (Help on the Way > Slipknot!) share one
    // tag, and a tag that would still collide steps one lane further from the baseline.
    function bustTags(s, layer) {
      const busts = ctx.derived.bustOutsFor(s), groups = new Map(), tagged = new Set();
      s.tracks.forEach((t, k) => {
        if (!busts.has(t.song) || tagged.has(t.song)) return;
        tagged.add(t.song);
        const len = busts.get(t.song);
        if (groups.has(len)) groups.get(len).push(k); else groups.set(len, [k]);
      });
      let lane = 0, prevEnd = -Infinity;
      for (const [len, ks] of [...groups].sort((a, b) => a[1][0] - b[1][0])) {
        const tag = bustTag(ks, len);
        lane = tag.from < prevEnd + 6 ? (lane + 1) % 2 : 0;
        prevEnd = tag.to;
        layer.append(tag.draw(lane));
      }
    }

    function bustTag(ks, len) {
      const label = `BUST-OUT ${HUB.fmt(len)}`;
      const w = label.length * 5.9 + 12;
      const mid = (G.pos[ks[0]] + G.pos[ks[ks.length - 1]]) / 2;
      const half = (G.vertical ? 18 : w) / 2;
      const draw = (lane) => {
        const [x, y] = G.pt(mid, 24 + lane * 22);
        const left = HUB.clamp(G.vertical ? x - w - 4 : x - w / 2, 2, Math.max(2, G.W - w - 2));
        return svg('g', { class: 'bust', 'data-k': ks[0] }, [
          svg('rect', { x: left, y: y - 9, width: w, height: 18, fill: P.surface, stroke: P.return, 'stroke-width': 1 }),
          svg('text', { class: 'bust-t', x: left + w / 2, y: y + 4, 'text-anchor': 'middle', text: label }),
        ]);
      };
      return { draw, from: mid - half, to: mid + half };
    }

    function at(k) { return G.pt(G.pos[k], 0); }

    // Played songs fill in GROUND, songs ahead stay hollow, the current one wears the NOW ring.
    function setCursor(k, opts = {}) {
      root.querySelectorAll('circle.node').forEach((c) => c.classList.toggle('played', +c.dataset.k <= k));
      root.querySelectorAll('text.song').forEach((t) => t.classList.toggle('cur', +t.dataset.k === k));
      const head = root.querySelector('.head');
      if (k < 0) { head.setAttribute('cx', -50); head.setAttribute('cy', -50); return; }
      const [x, y] = at(k);
      const from = [+head.getAttribute('cx'), +head.getAttribute('cy')];
      if (opts.glide && from[0] > -50 && !HUB.env.reducedMotion) {
        HUB.clock.animate(HUB.motion.T.beat, (p) => { const e = HUB.motion.glide(p); head.setAttribute('cx', HUB.lerp(from[0], x, e)); head.setAttribute('cy', HUB.lerp(from[1], y, e)); });
      } else { head.setAttribute('cx', x); head.setAttribute('cy', y); }
      const pool = root.querySelector('.pool');
      pool.setAttribute('cx', x); pool.setAttribute('cy', y);
    }

    // While the playhead is inside a return arc, the moiré families shimmer; a PEAK band rides the playhead.
    function shimmer(k, t) {
      if (!G) return false;
      let any = false;
      root.querySelectorAll('g.moire').forEach((g) => {
        const inside = k > +g.dataset.a && k < +g.dataset.b && !HUB.env.reducedMotion;
        g.setAttribute('opacity', inside ? 0.55 + 0.35 * Math.sin(t / 160) : 0);
        if (inside) { any = true; g.setAttribute('transform', `translate(0 ${Math.sin(t / 240) * 0.8})`); }
      });
      root.querySelectorAll(`path.arc`).forEach((p) => p.setAttribute('opacity', k > +p.dataset.a && k < +p.dataset.b ? 0.35 : 1));
      return any;
    }

    function peakBand(k) {
      layers.peak.replaceChildren();
      if (k < 0 || HUB.env.reducedMotion) return;
      const w = 4;
      P.peak.forEach((c, i) => {
        const [x, y] = G.pt(G.pos[k] - 14 + i * w, 0);
        layers.peak.append(svg('rect', { x: G.vertical ? x - 3 : x, y: G.vertical ? y : y - 3, width: G.vertical ? 6 : w, height: G.vertical ? w : 6, fill: c }));
      });
      setTimeout(() => layers.peak.replaceChildren(), HUB.motion.T.beat);
    }

    // The stage light rises 22% and decays when the playhead closes a return arc.
    function flash() {
      const pool = root.querySelector('.pool');
      if (!pool || HUB.env.reducedMotion) return;
      HUB.clock.animate(HUB.motion.T.step, (p) => pool.setAttribute('r', 120 * (1 + 0.22 * (1 - p))));
    }

    // Film tie-in: a falling bar lands on the node five frames before the playhead, as in the films' piano roll.
    function filmBar(k) {
      if (HUB.env.reducedMotion) return;
      const [x, y] = at(k);
      const bar = svg('rect', { x: x - 3, y: 0, width: 6, height: 26, fill: P.text, opacity: 0.85 });
      layers.film.append(bar);
      const dur = HUB.motion.T.beat - HUB.motion.T.lead;
      HUB.clock.animate(dur, (p) => bar.setAttribute('y', HUB.lerp(-30, y - 26, p * p))).then(() => setTimeout(() => bar.remove(), HUB.motion.T.beat));
    }

    return { root, render, setCursor, shimmer, peakBand, flash, filmBar, at, isFilm: (k) => FILM.includes(ctx.data.songs[show.tracks[k].song].title), get G() { return G; } };
  };
})();
