// Every show's two arrangements in the mark's solid (every-show-solid.js), drawn by every-show-sky.js.
// The clock: clockwise from the top is time, a slice of the mark per year, hub to rim the date order inside
// the year, and toward the reader one fact read against the night's own year (fan rating, how much of the
// night segued, or how rare its setlist was). Look-alikes are not distance here; pointing at a night draws
// lines to the three it reads most like. Eras of look-alikes: each era its own piece, cut where the lineup
// changed, and inside a piece nights whose setlists read alike sit together (worked out by
// make-constellation.mjs, inlined from constellation.json); a night whose closest look-alike is in
// another era is joined to it across the channel in amber.
(function () {
  const SOLID = Object.freeze(['clock', 'eras']);
  const DEPTHS = Object.freeze([
    { id: 'rating', label: 'fan rating', of: (s) => (s.votes ? s.cal : null) },
    { id: 'segues', label: 'segue share', of: (s, f) => (f.songs ? f.segues / f.songs : null) },
    { id: 'rarity', label: 'setlist rarity', of: (s, f) => (f.rare ? f.rare.avg : null) },
  ]);
  // The arrangement inlined by build.mjs from constellation.json.
  const KEPT = /*@CONSTELLATION*/null;
  const M = HUB.markSolid;
  const DEG = Math.PI / 180;
  const known = new WeakMap();

  // Everything the arrangements need from one archive, worked out once and kept with it.
  function base(ctx) {
    if (known.has(ctx.data)) return known.get(ctx.data);
    const D = ctx.data, fp = ctx.derived.fingerprints(), list = ctx.derived.countable();
    const k = new Int32Array(D.shows.length).fill(-1);
    list.forEach((s, j) => { k[s.i] = j; });
    const prints = list.map((s) => fp.of(s));
    const nights = list.map((s) => ({ date: s.date, year: s.year, depth: null }));
    const b = { list, k, prints, nights, keys: list.map((s) => D.showKey[s.i]), sites: M.makeSites(nights, HUB.lineup), clocks: new Map() };
    known.set(ctx.data, b);
    return b;
  }

  // The clock with the given fact toward the reader.
  function clock(ctx, depth) {
    const b = base(ctx);
    if (!b.clocks.has(depth)) {
      const d = DEPTHS.find((x) => x.id === depth);
      const nights = b.nights.map((x, j) => ({ ...x, depth: d.of(b.list[j], b.prints[j]) }));
      b.clocks.set(depth, M.clock(nights, HUB.lineup, b.sites));
    }
    return b.clocks.get(depth);
  }

  // Eras of look-alikes, and its joins: each night to the one it reads most like, when they read alike.
  function eras(ctx) {
    const b = base(ctx);
    if (!b.eras) {
      const piece = clock(ctx, 'rating').piece, links = [];
      for (const s of b.list) {
        const best = ctx.derived.closest(s, 1)[0], j = best ? b.k[best.show.i] : -1;
        if (j >= 0 && best.score >= HUB.makeFingerprints.MATCH_MIN) links.push([b.k[s.i], j, piece[b.k[s.i]] !== piece[j]]);
      }
      b.eras = { pos: M.kept(b.nights, b.keys, HUB.lineup, KEPT, clock(ctx, 'rating').pos), links, bridges: links.filter((l) => l[2]).length };
    }
    return b.eras;
  }

  // Words on the face: the years round the clock's rim, or the years each era's piece holds.
  function labels(ctx, layout, W) {
    const P = ctx.palette, spokes = clock(ctx, 'rating').spokes, out = [];
    const at = (a, r) => [r * Math.sin(a), -r * Math.cos(a)];
    if (layout === 'clock') {
      for (const s of spokes) {
        const wide = (s.a1 - s.a0) / DEG;
        if (s.n < 8 || wide < (W < 560 ? 7 : 2.4)) continue;
        const [u, v] = at((s.a0 + s.a1) / 2, 1.09);
        out.push({ u, v, text: wide > 6 ? String(s.year) : '’' + String(s.year).slice(2), colour: P.textMuted, alpha: 0.95 });
      }
      return out;
    }
    for (const p of [M.TOP, M.BOTTOM, M.LEFT]) {
      const mine = spokes.filter((s) => s.piece === p);
      const [u, v] = at((mine[0].a0 + mine[mine.length - 1].a1) / 2, 1.1);
      const last = mine[mine.length - 1].year;
      out.push({ u, v, text: `${mine[0].year} – ${p === M.LEFT && last >= new Date().getUTCFullYear() ? 'today' : last}`, colour: P.text, alpha: 0.8 });
    }
    return out;
  }

  // The arrangement `layout` (with the clock's depth fact) laid onto v's sky.
  function arrange(v) {
    const ctx = v.ctx, e = v.layout === 'eras' ? eras(ctx) : null;
    v.solid.sky.setPos(e ? e.pos : clock(ctx, v.depth).pos);
    v.solid.links = e ? e.links : null;
    v.solid.labels = labels(ctx, v.layout, v.W);
  }

  function make(v) {
    const b = base(v.ctx), sky = HUB.everyShowSky.make(b.prints, v.ctx.palette);
    v.solid = { b, sky, links: null, labels: [], like: [], likeOf: -1, drag: null, armed: false };
    sky.S.quiet = HUB.env.reducedMotion;
    arrange(v);
    return v.solid;
  }

  // The three nights the one looked at reads most like, found once per night.
  function likeOf(v, i) {
    const s3 = v.solid;
    if (s3.likeOf !== i) {
      s3.likeOf = i;
      s3.like = i < 0 ? [] : v.ctx.derived.closest(v.ctx.data.shows[i], 3).map((r) => s3.b.k[r.show.i]).filter((j) => j >= 0);
    }
    return s3.like;
  }

  // One frame: the dimmed nights (a Try's highlight, the rock opera or all-timer switches) passed as alpha.
  function draw(v, t, still) {
    const s3 = v.solid, b = s3.b, sky = s3.sky, lit = v.lit ? new Set([...v.lit].map((i) => b.k[i]).filter((j) => j >= 0)) : null;
    sky.S.quiet = HUB.env.reducedMotion || !!still;
    sky.setBy(v.fillBy());
    const shown = v.hover >= 0 ? v.hover : v.picked();
    sky.frame(v.g, t, {
      still, glow: HUB.clock.quality() >= 1, lit, links: s3.links, labels: s3.labels, lens: v.lens,
      hover: v.hover >= 0 ? b.k[v.hover] : -1, pick: v.picked() >= 0 ? b.k[v.picked()] : -1, like: likeOf(v, shown),
      alpha: (j) => {
        const s = b.list[j];
        return (v.opera && !s.opera) || (v.jams && !v.ctx.derived.allTimersIn(s)) || (lit && !lit.has(j)) ? 0.13 : 1;
      },
    });
  }

  function size(v) {
    const H = Math.round(Math.max(360, Math.min(v.W * 0.82, (window.innerHeight || 800) - 200)));
    v.g = HUB.setCanvasSize(v.cv, v.W, H);
    v.solid.sky.size(v.W, H, Math.min(2, window.devicePixelRatio || 1));
    v.solid.labels = labels(v.ctx, v.layout, v.W);
    return H;
  }

  // The show under (x, y), as its index in the archive, or -1.
  function find(v, x, y) {
    const j = v.solid.sky.find(x, y);
    return j < 0 ? -1 : v.solid.b.list[j].i;
  }

  // Dragging turns the solid; a drag is never also a click.
  function down(v, e) {
    v.solid.drag = { x: e.clientX, y: e.clientY, moved: 0 };
    v.solid.armed = true;
  }
  function move(v, e) {
    const d = v.solid.drag;
    if (!d || !e.buttons) { v.solid.drag = null; return false; }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.moved += Math.abs(dx) + Math.abs(dy); d.x = e.clientX; d.y = e.clientY;
    if (d.moved <= 5) return false;
    v.solid.sky.turn(dx * 0.0062, dy * 0.0062);
    return true;
  }
  const dragged = (v) => { const d = v.solid.drag; v.solid.drag = null; return !!d && d.moved > 5; };
  // The wheel zooms once the solid has been clicked or holds focus (or with ctrl, a trackpad's pinch), so
  // the page still scrolls past it.
  function wheel(v, e) {
    if (!v.solid.armed && document.activeElement !== v.cv && !e.ctrlKey) return false;
    e.preventDefault();
    v.solid.sky.zoom(Math.exp(e.deltaY * 0.0014));
    return true;
  }

  // Keys: left and right walk the nights in date order, [ and ] turn, + and - zoom, 0 or Home faces it again.
  function key(v, e) {
    const sky = v.solid.sky, list = v.solid.b.list;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const from = v.hover >= 0 ? v.solid.b.k[v.hover] : -1;
      if (from < 0) { const at = v.solid.b.k[Math.max(0, HUB.store.get().show)]; v.hover = list[Math.max(0, at)].i; return true; }
      v.hover = list[HUB.clamp(from + (e.key === 'ArrowRight' ? 1 : -1), 0, list.length - 1)].i;
      return true;
    }
    if (e.key === '[' || e.key === ']') { sky.turn(e.key === ']' ? 0.12 : -0.12, 0); return true; }
    if (e.key === '+' || e.key === '=') { sky.zoom(0.85); return true; }
    if (e.key === '-') { sky.zoom(1.18); return true; }
    if (e.key === '0' || e.key === 'Home' || e.key === 'Escape') { sky.home(); sky.touch(); return true; }
    return false;
  }

  // Fly in to night i (an archive index), or back out to the whole mark.
  function flyTo(v, i) {
    const sky = v.solid.sky, j = v.solid.b.k[i];
    if (j < 0) return;
    const [u, w, z] = sky.worldOf(j);
    sky.flyTo({ tx: u, ty: -w, tz: z * 0.85, dist: 1.4, yaw: 0, pitch: 0 }, 1400);
    sky.touch();
  }

  // The home tile in miniature: the clock face on, each night a small disc of its fill.
  function art(ctx, cv) {
    const g = cv.getContext('2d'), P = ctx.palette, b = base(ctx), c = clock(ctx, 'rating').pos, G = HUB.fingerprintGlyph;
    const R = Math.min(cv.width, cv.height) / 2 - 4, cx = cv.width / 2, cy = cv.height / 2;
    const order = [...b.list.keys()].sort((p, q) => c[3 * p + 2] - c[3 * q + 2]);
    for (const j of order) {
      g.globalAlpha = 0.55 + 0.45 * (c[3 * j + 2] + 1) / 2;
      G.drawSmall(g, b.prints[j], cx + c[3 * j] * R, cy + c[3 * j + 1] * R, R * 0.034, P, 'rarity');
    }
    g.globalAlpha = 1;
  }

  // The counted nights constellation.json does not name: shows added since make-constellation.mjs last ran.
  function unnamed(ctx) {
    const named = new Set((KEPT ? KEPT.pieces : []).flat());
    return base(ctx).keys.filter((key, j) => !named.has(key) && M.pieceOf(base(ctx).list[j].date, HUB.lineup) !== M.CHANNEL);
  }

  HUB.everyShow3d = Object.freeze({ SOLID, DEPTHS, make, arrange, draw, size, find, down, move, dragged, wheel, key, flyTo, art,
    eras, clock, base, unnamed });
})();
