// The song disc: one song's life on one ring. Each year, the archive's first at the top running
// clockwise to its last, is a bar of one width growing out from a thin baseline, longer for more
// plays that year (derived.songYearly). A year the song was not played has no bar: the bare baseline
// says so. The baseline breaks where the drummer changed. The mark sits in the middle, filled with the
// segue colour clockwise from the top as far as the song ran straight into the next one (segueAt), and
// ash beyond, as the fingerprint fills the mark: the same pieces (core/mark.js), the channel left empty.
(function () {
  const SIZE = Object.freeze({ header: 72, row: 24 });
  const TOP = -Math.PI / 2, TAU = 2 * Math.PI;
  const CHANNEL = 56 / 255;   // the mark's two narrow channels (57 and 55 of its 255 radius, core/mark.js)
  const MIN_CHANNEL = 1.1;    // px: below this the channel is widened so it never closes up
  const ASH = 0.55;           // the unsegued part of the mark, quiet under the blue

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

  // Where everything sits on a disc size px wide, for a song's plays by year and the share of its plays
  // that segued. Angles run clockwise from the top; a year spans one even slice; breaks are in years.
  function layout(byYear, segued, { Y0, Y1, breaks, max }, size) {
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
      barW: Math.max(0.9, rb * share * 0.62), rm: rb - Math.max(3, size * 0.07), fill: [TOP, TOP + segued * TAU] });
  }

  // The mark at radius rm about (c, c): ash, then blue from the top as far as the song segued, both
  // inside the mark's pieces. When its channel would be thinner than MIN_CHANNEL each piece is eroded by
  // a stroke, cutting only inside the mark's own disc, so the channel stays open at a list's size.
  function drawMark(g, c, rm, fill, P) {
    const k = rm / 255;
    g.save();
    g.translate(c, c); g.scale(k, k); g.translate(-750, -375);
    g.beginPath(); g.arc(750, 375, 255, 0, TAU); g.clip();
    g.clip(markPath());
    g.globalAlpha = ASH; g.fillStyle = P.groundFill; g.fillRect(495, 120, 510, 510);
    g.globalAlpha = 1; g.fillStyle = P.segue;
    if (fill[1] > fill[0]) { g.beginPath(); g.moveTo(750, 375); g.arc(750, 375, 255, fill[0], fill[1]); g.closePath(); g.fill(); }
    const erode = MIN_CHANNEL - CHANNEL * rm;
    if (erode > 0) { g.globalCompositeOperation = 'destination-out'; g.lineWidth = erode / k; g.strokeStyle = '#000'; g.stroke(markPath()); }
    g.restore();
  }

  function draw(g, L, P) {
    drawMark(g, L.c, L.rm, L.fill, P);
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

  // The disc for song (its index) at size px. A labelled disc (a header's) is read out as its facts;
  // without a label it sits beside the song's name and is left to that.
  function make(ctx, song, size, label = false) {
    const share = seguedShare(ctx, song);
    const cv = HUB.el('canvas', { class: 'song-disc', role: label ? 'img' : null, 'aria-hidden': label ? null : 'true',
      'aria-label': label ? `${ctx.data.songs[song].title}: plays by year, segued into the next song ${HUB.pct(share)} of the time` : null });
    const g = HUB.setCanvasSize(cv, size, size);
    cv.style.width = size + 'px';
    draw(g, layout(ctx.derived.songYearly().get(song) || new Map(), share, scale(ctx.derived), size), ctx.palette);
    return cv;
  }

  HUB.songDisc = Object.freeze({ SIZE, make, layout, scale, seguedShare });
})();
