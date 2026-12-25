// Segue Network helper: the picked song as a sun. Each song it segues into rides a solid orbit, nearer for more
// times, songs with the same count sharing one; the songs that only segue into it sit on a dashed orbit outside.
(function () {
  const TAU = 2 * Math.PI;
  const START = -0.3 * Math.PI;         // where the most common segue out sits, up and to the right
  const TURN_MS = 240000;               // one turn of the solid orbits
  const TAIL = 0.6;                     // radians of bright tail behind a moving song
  const COMPACT = 620;                  // px of stage: narrower has no room for the dashed orbit and its names
  const NEAR = 0.357, FAR = 0.765;      // the innermost and outermost solid orbit, as shares of the dashed one
  const MIN_STEP = 7;                   // px kept between two orbits

  const isCompact = (W) => W < COMPACT;

  // The orbits' shares of full reach, by count: in step with the count, but never on top of one another.
  function reaches(counts, near, far, full) {
    if (counts.length === 1) return new Map([[counts[0], (near + far) / 2]]);
    const lo = counts[counts.length - 1], hi = counts[0], step = Math.min(MIN_STEP / full, (far - near) / (counts.length - 1));
    const out = new Map();
    let limit = far;
    for (const c of [...counts].reverse()) {   // fewest times first: from the outside in
      const at = Math.min(limit, HUB.lerp(far, near, (c - lo) / (hi - lo)));
      out.set(c, at);
      limit = at - step;
    }
    // Pushed past the innermost place, they share the room evenly instead.
    if (out.get(hi) < near - 1e-9) counts.forEach((c, i) => out.set(c, HUB.lerp(near, far, i / (counts.length - 1))));
    return out;
  }

  // outs, ins: [{ id, c }], most common first. radiusOf: a song's circle, from how often it was played.
  function build(song, outs, ins, { W, H, nameOf, radiusOf }) {
    const compact = isCompact(W), cx = W / 2, cy = H / 2;
    const ry = compact ? Math.min(W, H) / 2 - 28 : H / 2 - 57;
    const rx = compact ? ry : Math.min(W / 2 - 70, ry * 1.26);
    const near = compact ? 0.477 : NEAR, far = compact ? 1 : FAR;
    const counts = [...new Set(outs.map((o) => o.c))], share = reaches(counts, near, far, ry);
    const into = new Set(ins.map((p) => p.id)), outIds = new Set(outs.map((o) => o.id));
    // Every song here is big enough to wear its ring, and small enough to leave room for the next one.
    const room = (TAU * far * (rx + ry)) / 2 / Math.max(1, outs.length);
    const r = (id) => Math.max(HUB.songDisc.RING_MIN / 2, Math.min(radiusOf(id), room * 0.34));
    const item = (p, kind, at, k) => ({ id: p.id, name: nameOf(p.id), c: p.c, kind, r: r(p.id), rx: rx * k, ry: ry * k, at });
    const only = compact ? [] : ins.filter((p) => !outIds.has(p.id));
    const sunR = compact ? 18 : 26;
    return Object.freeze({ song, compact, cx, cy, rx, ry,
      rings: counts.map((c) => ({ c, rx: rx * share.get(c), ry: ry * share.get(c) })),
      sun: { id: song, name: nameOf(song), kind: 'sun', r: sunR, rx: 0, ry: 0, at: 0 },
      outs: outs.map((p, i) => ({ ...item(p, 'out', START + (i / outs.length) * TAU, share.get(p.c)), two: into.has(p.id) })),
      ins: only.map((p, i) => item(p, 'in', -Math.PI / 2 + ((i + 0.5) / only.length) * TAU, 1)) });
  }

  const items = (o) => [o.sun, ...o.outs, ...o.ins];
  // Every solid orbit turns at the one rate, so the room between their songs never changes.
  const angle = (it, drift) => it.at + (it.kind === 'out' ? drift : 0);
  const spot = (o, it, drift) => ({ x: o.cx + it.rx * Math.cos(angle(it, drift)), y: o.cy + it.ry * Math.sin(angle(it, drift)) });
  // How far a song reaches, with the ring drawn round it.
  const reach = (it) => it.r + (it.kind === 'sun' ? 9 : it.two ? 8 : 1);

  // The orbits themselves, and a tail behind each moving song.
  function lines(g, P, o, { drift, moving, alpha }) {
    const most = o.rings.length ? o.rings[0].c : 1;
    for (const ring of o.rings) {
      g.globalAlpha = 0.5 * alpha; g.strokeStyle = P.segue; g.lineWidth = 0.7 + 0.7 * (ring.c / most);
      g.beginPath(); g.ellipse(o.cx, o.cy, ring.rx, ring.ry, 0, 0, TAU); g.stroke();
    }
    if (o.ins.length) {
      g.globalAlpha = 0.7 * alpha; g.strokeStyle = P.ground; g.lineWidth = 1; g.setLineDash([3, 5]);
      g.beginPath(); g.ellipse(o.cx, o.cy, o.rx, o.ry, 0, 0, TAU); g.stroke(); g.setLineDash([]);
    }
    if (!moving) return;
    const PARTS = 8, long = Math.min(TAIL, (0.6 * TAU) / Math.max(1, o.outs.length));
    g.strokeStyle = P.segue; g.lineWidth = 1.6;
    for (const it of o.outs) {
      const head = angle(it, drift);
      for (let k = 0; k < PARTS; k++) {
        g.globalAlpha = 0.75 * alpha * ((PARTS - k) / PARTS);
        g.beginPath(); g.ellipse(o.cx, o.cy, it.rx, it.ry, 0, head - ((k + 1) / PARTS) * long, head - (k / PARTS) * long); g.stroke();
      }
    }
  }

  // The ring round a song: cream round the picked one, dashed round a song that goes both ways.
  function ring(g, P, it, { x, y }) {
    if (it.kind !== 'sun' && !it.two) return;
    const sun = it.kind === 'sun';
    g.strokeStyle = sun ? P.now : P.ground; g.lineWidth = sun ? 2 : 1;
    if (!sun) g.setLineDash([3, 3]);
    g.beginPath(); g.arc(x, y, reach(it), 0, TAU); g.stroke(); g.setLineDash([]);
  }

  // What each name needs to be placed: the sun's first, then the songs it segues into with their counts, then the rest.
  function named(o, drift) {
    return items(o).map((it) => {
      const at = spot(o, it, drift);
      return { id: it.id, ...at, reach: reach(it) + 1, name: it.name, count: it.kind === 'out' ? it.c : null, bold: it.kind === 'sun', muted: it.kind === 'in',
        sides: it.kind === 'sun' ? ['below', 'above'] : it.kind === 'in' && at.y > o.cy + 0.4 * o.ry ? ['below', 'above', 'right', 'left'] : undefined };
    });
  }

  HUB.webOrbit = Object.freeze({ TURN_MS, isCompact, reaches, build, items, spot, reach, lines, ring, named });
})();
