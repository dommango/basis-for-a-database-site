// Segue Network helpers: graph building, the lines' bow, particle allocation and the hyperbolic lattice behind the network.
(function () {
  HUB.webGraph = {
    plays(ctx) {
      const m = new Map();
      for (const s of ctx.derived.setlists()) for (const t of ctx.derived.songsOf(s)) m.set(t.song, (m.get(t.song) || 0) + 1);
      return m;
    },
    // Keep node objects (and their positions) across threshold changes.
    build(ctx, min, plays, prev) {
      const pairs = HUB.segueWords.segues(ctx).filter((p) => p.c >= min);
      const old = new Map((prev || []).map((n) => [n.id, n]));
      const ids = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
      const nodes = ids.map((id) => old.get(id) || { id, name: ctx.data.songs[id].title, p: plays.get(id) });
      const links = pairs.map((p) => ({ source: p.a, target: p.b, c: p.c }));
      return { nodes, links };
    },
    // Where songs new to the web start: the big knot of songs that all reach one another in the middle, and the small
    // groups that never touch it down the two sides, so they don't push it off centre.
    seed(nodes, links, W, H) {
      const group = new Map(nodes.map((n) => [n.id, n.id]));
      const root = (id) => { let r = id; while (group.get(r) !== r) r = group.get(r); return r; };
      for (const l of links) group.set(root(l.source.id ?? l.source), root(l.target.id ?? l.target));
      const size = new Map(), ties = new Map();
      for (const l of links) for (const end of [l.source, l.target]) ties.set(end.id ?? end, (ties.get(end.id ?? end) || 0) + 1);
      for (const n of nodes) size.set(root(n.id), (size.get(root(n.id)) || 0) + 1);
      const order = [...size].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id), sides = Math.max(1, order.length - 1);
      nodes.forEach((n) => {
        const k = order.indexOf(root(n.id)), jx = HUB.hash01(n.id, 5) - 0.5, jy = HUB.hash01(n.id, 6) - 0.5;
        n.ties = ties.get(n.id) || 0;
        n.aside = k === 0 ? 0 : k % 2 ? 1 : -1;
        if (n.x != null) return;
        n.x = k === 0 ? W / 2 + jx * W * 0.45 : W * (n.aside > 0 ? 0.92 : 0.08) + jx * 60;
        n.y = k === 0 ? H / 2 + jy * H * 0.7 : H * (k / (sides + 1)) + jy * 60;
      });
    },
    // A line bows to the right of its way from one song to the next, so A into B and B into A are two lines.
    bend(l) {
      const dx = l.target.x - l.source.x, dy = l.target.y - l.source.y;
      return { x: (l.source.x + l.target.x) / 2 - dy * 0.16, y: (l.source.y + l.target.y) / 2 + dx * 0.16 };
    },
    // The place a share t of the way along that bow.
    along(l, t) {
      const c = this.bend(l), a = (1 - t) * (1 - t), b = 2 * t * (1 - t), d = t * t;
      return { x: a * l.source.x + b * c.x + d * l.target.x, y: a * l.source.y + b * c.y + d * l.target.y };
    },
    // The home tile's network on its 120x46 canvas: the song with the most partners (ring 0), the songs it trades the
    // most segues with (ring 1), up to two strong partners of each (ring 2). Equal counts
    // go by song number, so the picture is the same on every load.
    miniature(list) {
      const near = new Map();
      const add = (a, b, c) => { if (!near.has(a)) near.set(a, new Map()); near.get(a).set(b, (near.get(a).get(b) || 0) + c); };
      for (const p of list) if (p.a !== p.b) { add(p.a, p.b, p.c); add(p.b, p.a, p.c); }
      if (!near.size) return { nodes: [], links: [] };
      const count = (a, b) => near.get(a).get(b) || 0;
      const partners = (song) => [...near.get(song)].sort((x, y) => y[1] - x[1] || x[0] - y[0]).map(([id]) => id);
      const hub = [...near].reduce((a, b) => (b[1].size > a[1].size || (b[1].size === a[1].size && b[0] < a[0]) ? b : a))[0];
      // Each inner song sits next to the one it shares most with, so the ties round the ring stay short.
      const left = new Set(partners(hub).slice(0, 8)), inner = [];
      while (left.size) {
        const last = inner[inner.length - 1];
        const next = last == null ? [...left][0] : [...left].reduce((a, b) => (count(last, b) > count(last, a) ? b : a));
        inner.push(next); left.delete(next);
      }
      const n = inner.length;
      const place = (id, ring, slot, turn, rx, ry) => ({ id, ring, slot, x: 60 + rx * Math.cos(turn * 2 * Math.PI), y: 23 + ry * Math.sin(turn * 2 * Math.PI) });
      const used = new Set([hub, ...inner]), nodes = [place(hub, 0, 0, 0, 0, 0)];
      inner.forEach((id, i) => nodes.push(place(id, 1, i, (i + 0.5) / n, i % 2 ? 26 : 33, i % 2 ? 10 : 13)));
      inner.forEach((id, i) => partners(id).filter((b) => !used.has(b)).slice(0, 2).forEach((b, k) => {
        used.add(b);
        nodes.push(place(b, 2, i, (i + 0.27 + k * 0.46) / n, k ? 54 : 48, k ? 18 : 20));
      }));
      // Drawn: the middle song's ties, and each ring song's ties to the songs beside it, on the ring or outside. Outer ties first, so they lie underneath.
      const beside = (a, b) => [0, 1, n - 1].includes(Math.abs(a.slot - b.slot));
      const links = nodes.flatMap((a, i) => nodes.slice(i + 1)
        .filter((b) => count(a.id, b.id) && (a.ring ? a.ring === 1 && beside(a, b) : b.ring === 1)).map((b) => ({ a, b, c: count(a.id, b.id) })))
        .sort((x, y) => y.b.ring - x.b.ring);
      return { nodes: nodes.map((m) => ({ ...m, c: links.reduce((t, l) => t + (l.a === m || l.b === m ? l.c : 0), 0) })), links };
    },
    // One particle per ~12 plays of a link, sampled by weight so the total stays under the cap.
    particles(links, cap) {
      const want = links.map((l) => Math.max(1, Math.round(l.c / 12)));
      const total = want.reduce((a, b) => a + b, 0);
      const k = total > cap ? cap / total : 1;
      const out = [];
      links.forEach((l, li) => {
        let n = want[li] * k;
        n = Math.floor(n) + (HUB.hash01(li, 3) < n % 1 ? 1 : 0);
        for (let j = 0; j < n; j++) out.push({ l, t: HUB.hash01(li * 31 + j, 7) });
      });
      return out.slice(0, cap);
    },
    // "Always tripping", only here: a Poincaré-disk lattice that breathes behind the web, in PEAK at the rim,
    // where the band's one-time segues live. Static under reduced motion.
    lattice(g, W, H, t, peak) {
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.48, breathe = 1 + 0.015 * Math.sin(t / 1600);
      g.save();
      g.globalCompositeOperation = 'screen';
      g.lineWidth = 0.8;
      for (let i = 1; i <= 9; i++) {
        const r = R * Math.tanh(i * 0.32) * breathe;
        g.strokeStyle = peak[i % 7]; g.globalAlpha = 0.03 + 0.05 * (i / 9);
        g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
      }
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2 + t / 40000;
        g.strokeStyle = peak[k % 7]; g.globalAlpha = 0.05;
        g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + Math.cos(a + 0.5) * R * 0.6, cy + Math.sin(a + 0.5) * R * 0.6, cx + Math.cos(a) * R * breathe, cy + Math.sin(a) * R * breathe); g.stroke();
      }
      g.restore();
    },
  };
})();
