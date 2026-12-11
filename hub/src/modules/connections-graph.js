// Song connections helpers: graph building, particle allocation and the hyperbolic lattice behind the network.
(function () {
  HUB.webGraph = {
    plays(ctx) {
      const m = new Map();
      for (const s of ctx.derived.setlists()) for (const t of s.tracks) m.set(t.song, (m.get(t.song) || 0) + 1);
      return m;
    },
    // Keep node objects (and their positions) across threshold changes.
    build(ctx, min, plays, prev) {
      const pairs = ctx.derived.pairs().list.filter((p) => p.c >= min && p.a !== p.b);
      const old = new Map((prev || []).map((n) => [n.id, n]));
      const ids = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
      const nodes = ids.map((id) => old.get(id) || { id, name: ctx.data.songs[id].title, p: plays.get(id) });
      const links = pairs.map((p) => ({ source: p.a, target: p.b, c: p.c }));
      return { nodes, links };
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
