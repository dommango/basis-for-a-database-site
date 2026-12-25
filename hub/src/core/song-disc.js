// The song disc: one song's life on one ring. Each year, the archive's first at the top running
// clockwise to its last, is a bar of one width growing out from a thin baseline, longer for more
// plays that year (derived.songYearly). A year the song was not played has no bar: the bare baseline
// says so. The baseline breaks where the drummer changed. The mark sits in the middle, all of it
// one blue, deeper the more often the song ran straight into the next one (segueAt), or ash if it never
// did, as the fingerprint fills the mark: the same pieces (core/mark.js), the channel left empty.
(function () {
  const SIZE = Object.freeze({ header: 72, row: 24 });
  const TOP = -Math.PI / 2, TAU = 2 * Math.PI;
  const CHANNEL = 56 / 255;   // the mark's two narrow channels (57 and 55 of its 255 radius, core/mark.js)
  const MIN_CHANNEL = 1.1;    // px: below this the channel is widened so it never closes up
  const RING_MIN = 22;        // px across: a ball any smaller goes without its ring of years
  const ASH = 0.55;           // the mark of a song that never segued, quiet beside the blues

  let pieces = null;
  const markPath = () => pieces || (pieces = new Path2D(HUB.mark.PIECES.map((p) => p.d).join(' ')));

  // What every disc shares, read once per archive: its span, where the baseline breaks, and the most
  // plays any song had in one year, the length a bar reaches at full stretch.
  const scales = new WeakMap();
  function scale(derived) {
    if (!scales.has(derived)) {
      const { Y0, Y1 } = derived.range(), eras = derived.eras();
      // A break where a regular drummer's era begins: the guest drummers between Sammy and Allen are
      // one change, at the first of their nights, not two.
      const breaks = eras.filter((e, k) => k > 0 && eras[k - 1].drums !== 'guest drummers').map((e) => e.from + 0.5);
      let max = 1;
      for (const ym of derived.songYearly().values()) for (const n of ym.values()) max = Math.max(max, n);
      scales.set(derived, Object.freeze({ Y0, Y1, breaks: Object.freeze(breaks), max }));
    }
    return scales.get(derived);
  }

  // The mark's blue for the share of a song's plays that segued, blended along ramp (hex colours, palest
  // first); null for a song that never did.
  function tint(share, ramp) {
    if (!share) return null;
    const x = share * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x));
    const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const from = rgb(ramp[i]), to = rgb(ramp[i + 1]);
    return `rgb(${from.map((v, k) => Math.round(v + (to[k] - v) * (x - i))).join(', ')})`;
  }

  // Where everything sits on a disc size px wide, for a song's plays by year. Angles run
  // clockwise from the top; a year spans one even slice; breaks are in years.
  function layout(byYear, { Y0, Y1, breaks, max }, size) {
    const share = TAU / (Y1 - Y0 + 1), at = (y) => TOP + (y - Y0) * share;
    const reach = size * 0.14, bw = Math.max(1, size * 0.008), pad = Math.max(1, size * 0.012);
    const rb = Math.min(size * 0.32, size / 2 - reach - bw / 2 - pad), gap = Math.max(2, size * 0.03) / rb;
    const cuts = [Y0, ...breaks, Y1 + 1], last = cuts.length - 2;
    const baseline = cuts.slice(1).map((to, i) => [at(cuts[i]) + (i ? gap / 2 : 0), at(to) - (i < last ? gap / 2 : 0)]);
    const r0 = rb + bw / 2 + pad, bars = [];
    for (let y = Y0; y <= Y1; y++) {
      const n = byYear.get(y) || 0;
      if (n) bars.push(Object.freeze({ year: y, a: at(y + 0.5), r0, r1: r0 + Math.max(1.2, reach * Math.sqrt(n / max)) }));
    }
    return Object.freeze({ c: size / 2, rb, bw, baseline: Object.freeze(baseline), bars: Object.freeze(bars),
      barW: Math.max(0.9, rb * share * 0.62), rm: rb - Math.max(3, size * 0.07) });
  }

  // The mark at radius rm about (c, c), its pieces all in colour, or in ash without one. When its
  // channel would be thinner than MIN_CHANNEL each piece is eroded by a stroke, cutting only inside the
  // mark's own disc, so the channel stays open at a list's size. Lit, the mark is shaded as a ball.
  function drawMark(g, c, rm, colour, P, lit) {
    const k = rm / 255;
    g.save();
    g.translate(c, c); g.scale(k, k); g.translate(-750, -375);
    g.beginPath(); g.arc(750, 375, 255, 0, TAU); g.clip();
    g.clip(markPath());
    g.globalAlpha = colour ? 1 : ASH; g.fillStyle = colour || P.groundFill; g.fillRect(495, 120, 510, 510);
    g.globalAlpha = 1;
    if (lit) light(g);
    const erode = MIN_CHANNEL - CHANNEL * rm;
    if (erode > 0) { g.globalCompositeOperation = 'destination-out'; g.lineWidth = erode / k; g.strokeStyle = '#000'; g.stroke(markPath()); }
    g.restore();
  }

  // A ball lit from the upper left, in the mark's own units: a highlight there, and shade towards the rim.
  function light(g) {
    const shade = g.createRadialGradient(690, 310, 70, 750, 375, 262);
    shade.addColorStop(0, 'rgba(0, 0, 0, 0)'); shade.addColorStop(0.55, 'rgba(0, 0, 0, .1)'); shade.addColorStop(1, 'rgba(0, 0, 0, .58)');
    const shine = g.createRadialGradient(660, 270, 0, 660, 270, 150);
    shine.addColorStop(0, 'rgba(255, 255, 255, .6)'); shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    for (const fill of [shade, shine]) { g.fillStyle = fill; g.fillRect(495, 120, 510, 510); }
  }

  function draw(g, L, share, P, lit) {
    drawMark(g, L.c, L.rm, tint(share, P.segueRamp), P, lit);
    g.lineCap = 'butt';
    g.strokeStyle = P.ground; g.lineWidth = L.bw;
    for (const [a0, a1] of L.baseline) { g.beginPath(); g.arc(L.c, L.c, L.rb, a0, a1); g.stroke(); }
    g.strokeStyle = P.text; g.lineWidth = L.barW;
    g.beginPath();
    for (const b of L.bars) {
      const cos = Math.cos(b.a), sin = Math.sin(b.a);
      g.moveTo(L.c + b.r0 * cos, L.c + b.r0 * sin); g.lineTo(L.c + b.r1 * cos, L.c + b.r1 * sin);
    }
    g.stroke();
  }

  // The share of a song's plays that ran straight into the next song, 0 when it was never played.
  function seguedShare(ctx, song) {
    const row = ctx.derived.songSegues().get(song);
    return row && row.plays ? row.segued / row.plays : 0;
  }

  // The disc for song (its index) at size px. It sits beside the song's name, and its facts are read out
  // by the card a large one opens (core/fingerprint-card.js).
  function make(ctx, song, size, lit = false) {
    const cv = HUB.el('canvas', { class: 'song-disc', 'aria-hidden': 'true' });
    const g = HUB.setCanvasSize(cv, size, size);
    cv.style.width = size + 'px';
    draw(g, layout(ctx.derived.songYearly().get(song) || new Map(), scale(ctx.derived), size), seguedShare(ctx, song), ctx.palette, lit);
    return cv;
  }

  // The disc with its mark lit as a ball, to be stamped on another canvas (Segue Network). Too small for its ring
  // to read (RING_MIN), it is the ball alone.
  function ball(ctx, song, size) {
    if (size >= RING_MIN) return make(ctx, song, size, true);
    const cv = HUB.el('canvas');
    drawMark(HUB.setCanvasSize(cv, size, size), size / 2, size / 2 - 1, tint(seguedShare(ctx, song), ctx.palette.segueRamp), ctx.palette, true);
    return cv;
  }

  HUB.songDisc = Object.freeze({ SIZE, RING_MIN, make, ball, layout, tint, scale, seguedShare });
})();
