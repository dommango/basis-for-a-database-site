// Bisco Cracked's drawings: pure canvas functions measured in u (one u is 1/390 of the card's
// width), so the same drawing is the phone card and, later, the 1080-wide share picture. Nothing
// here reads the page: each function draws what it is handed onto the context it is handed.
(function () {
  const { el } = HUB;
  const TAU = 2 * Math.PI, TOP = -Math.PI / 2;
  const fieldCache = new WeakMap();   // the field of every show, once per archive
  const PAINT = new WeakMap();        // a canvas's drawing again, at build progress p (0 nothing yet, 1 whole)
  const BOX = new WeakMap();          // where a canvas sits in its drawing, in u
  const span = (p, a, b) => HUB.clamp((p - a) / (b - a), 0, 1);   // how far p is through the part of a build from a to b

  // A canvas w by h u, drawn at px device pixels per u. The drawing code only ever sees u.
  function cv(w, h, px, draw, cls) {
    const c = el('canvas', { 'aria-hidden': 'true', class: cls || null });
    c.width = Math.max(1, Math.round(w * px));
    c.height = Math.max(1, Math.round(h * px));
    c.style.width = `calc(var(--u) * ${w})`;
    c.style.height = `calc(var(--u) * ${h})`;
    const g = c.getContext('2d');
    g.scale(px, px);
    // Each painting starts from the same state: a drawing that scales or clips the context does so once.
    const again = (p) => { g.save(); g.clearRect(0, 0, w, h); draw(g, w, h, p); g.restore(); };
    PAINT.set(c, again);
    BOX.set(c, Object.freeze({ x: 0, y: 0, w, h }));
    again(1);
    return c;
  }

  // Draw canvas c again as it stands p of the way through its build; a canvas made elsewhere is left alone.
  const paint = (c, p) => { const f = PAINT.get(c); if (f) f(p); };
  const boxOf = (c) => BOX.get(c) || null;

  // Show only a wedge of a drawing: clockwise from the top (anticlockwise when `back`), p of the way round.
  function sweep(g, cx, cy, r, p, draw, back) {
    if (p <= 0) return;
    if (p >= 1) { draw(); return; }
    g.save();
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, TOP, TOP + (back ? -1 : 1) * TAU * p, !!back); g.closePath(); g.clip();
    draw();
    g.restore();
  }

  // A piece of a drawing on its own canvas, laid over the drawing at (x, y), so a hand-off can move it alone.
  function piece(key, x, y, w, h, px, draw) {
    const c = cv(w, h, px, draw, 'ck-piece');
    BOX.set(c, Object.freeze({ x, y, w, h }));
    c.dataset.carry = key;
    c.style.left = `calc(var(--u) * ${x})`;
    c.style.top = `calc(var(--u) * ${y})`;
    return c;
  }

  // Every show on the page's golden-angle spiral inside the mark (your-shows-field.js), as unit points.
  function field(D) {
    if (fieldCache.has(D)) return fieldCache.get(D);
    const pieces = HUB.mark.PIECES.map((p) => new Path2D(p.d)), CX = 750, CY = 375, R = 255, N = D.shows.length;
    const probe = document.createElement('canvas').getContext('2d');
    const pts = D.shows.map((s, i) => {
      const r = R * 0.98 * Math.sqrt((i + 0.5) / N), a = i * 2.399963, mx = CX + Math.cos(a) * r, my = CY + Math.sin(a) * r;
      return { u: (mx - CX + R) / (2 * R), v: (my - CY + R) / (2 * R), inside: pieces.some((p) => probe.isPointInPath(p, mx, my)) };
    });
    fieldCache.set(D, pts);
    return pts;
  }

  // The mark made of every show at (x, y), size u square: dim dots, and the lit nights larger, with a glow.
  // Building (at < 1): the band's shows come first, oldest at the centre and spiralling out, over the first
  // half; then the lit nights come on in date order over the second.
  function drawField(g, D, x, y, size, lit, c, at = 1) {
    const rad = Math.max(0.9, size / 250), pts = field(D);
    const shown = at >= 1 ? pts.length : Math.floor(pts.length * span(at, 0, 0.5)), on = at >= 1 ? lit.size : litAt(lit.size, at);
    g.fillStyle = c.dim;
    g.globalAlpha = c.dimAlpha;
    pts.forEach((p, i) => {
      if (i >= shown || !p.inside || lit.has(i)) return;
      g.beginPath(); g.arc(x + p.u * size, y + p.v * size, rad, 0, TAU); g.fill();
    });
    g.globalAlpha = 1;
    if (c.glow) { g.shadowColor = c.glow; g.shadowBlur = size / 40; }
    g.fillStyle = c.lit;
    let n = 0;
    for (const i of lit) {
      if (n++ >= on) break;
      const p = pts[i];
      g.beginPath(); g.arc(x + p.u * size, y + p.v * size, rad * 2.3, 0, TAU); g.fill();
    }
    g.shadowBlur = 0;
  }
  // How many of n lit nights are on at build progress `at`: the figure counts the same number.
  const litAt = (n, at) => Math.floor(n * span(at, 0.5, 1) + 1e-9);

  // One night's fingerprint, filled by drummer; the empty glyph for a night with no setlist.
  function drawGlyph(g, k, show, x, y, R) {
    const G = HUB.fingerprintGlyph, f = k.d.fingerprints().of(show);
    if (f.songs) G.draw(g, f, x, y, R, k.P, 'era'); else G.drawEmpty(g, x, y, R, k.P);
  }

  // The mark as one shape: flipped, mirrored, or with one piece left open as a dashed outline.
  // o.turn (0 to 1) is how far the mark has turned into its version: a flip passes through edge-on, and the
  // open piece empties as its outline comes.
  function drawMark(g, cx, cy, size, o) {
    const s = size / 510, turn = o.turn == null ? 1 : o.turn, flip = (on) => (on ? Math.cos(Math.PI * turn) : 1);
    g.save();
    g.translate(cx, cy);
    g.scale(s * flip(o.flipX), s * flip(o.flipY));
    g.translate(-750, -375);
    g.beginPath(); g.arc(750, 375, 255, 0, TAU); g.clip();
    HUB.mark.PIECES.forEach((p, i) => {
      const path = new Path2D(p.d);
      if (i === o.open) {
        if (turn < 1) { g.globalAlpha = (o.alpha == null ? 1 : o.alpha) * (1 - turn); g.fillStyle = o.fill; g.fill(path); }
        g.globalAlpha = turn;
        g.strokeStyle = o.you; g.lineWidth = 3 / s; g.setLineDash([8 / s, 6 / s]); g.stroke(path); g.setLineDash([]);
        g.globalAlpha = 1;
        return;
      }
      g.globalAlpha = o.alpha == null ? 1 : o.alpha; g.fillStyle = o.fill; g.fill(path); g.globalAlpha = 1;
    });
    g.restore();
  }

  // A day of music: filled clockwise from the top by `part`, ringed in the fan's colour when full.
  function dayCircle(g, P, x, y, r, part, you) {
    g.fillStyle = you;
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, TOP, TOP + TAU * part); g.closePath(); g.fill();
    g.strokeStyle = part >= 1 ? you : P.ground; g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, r - 0.5, 0, TAU); g.stroke();
  }

  // A drum head: a washed disc, an outline and an inner ring; a stretch is hatched and dash-outlined.
  function drumHead(g, x, y, r, colour, hatched) {
    g.fillStyle = colour; g.globalAlpha = 0.2;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.globalAlpha = 1;
    if (hatched) {
      g.save();
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
      g.strokeStyle = colour; g.globalAlpha = 0.55; g.lineWidth = 1;
      for (let k = -r * 2; k < r * 2; k += 5) { g.beginPath(); g.moveTo(x + k, y + r); g.lineTo(x + k + r * 2, y - r); g.stroke(); }
      g.restore();
      g.globalAlpha = 1; g.setLineDash([4, 3]);
    }
    g.strokeStyle = colour; g.lineWidth = 2.5;
    g.beginPath(); g.arc(x, y, r - 1.25, 0, TAU); g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, r * 0.42, 0, TAU); g.stroke();
  }

  HUB.crackedDraw = Object.freeze({ TAU, cv, piece, paint, boxOf, span, sweep, litAt, field, drawField, drawGlyph, drawMark, dayCircle, drumHead });
})();
