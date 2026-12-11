// Tree rings: every night at once, drawn one time to a canvas. The archive's first year is the
// innermost ring and its last the rim; angle is the day of the year, 1 January at the top and running
// clockwise over that year's own length, so a leap year's 31 December still lands just short of the top.
// Each night is a short tick in its fan rating colour, as Every show colours its dots, quietest first so
// the top-rated nights sit on top. A drummer change is one hairline that runs along the outside of its
// year's ring up to the day the drummer changed, crosses the ring there, and follows the inside after.
// Twelve ticks and four month names sit on the rim, the end years on the 12 o'clock line. The mark is
// only a faint watermark behind the whole drawing: it frames nothing, clips nothing and labels nothing.
(function () {
  const TOP = -Math.PI / 2, TAU = 2 * Math.PI, DAY = 864e5;
  const SMALL = 300;          // px: below this the rim goes, and the rings run out to the edge
  const WATERMARK = 0.04;     // the mark behind the rings: there if you look for it, never a focal point
  const MONTHS = Object.freeze(['Jan', 'Apr', 'Jul', 'Oct']);

  const yearStart = (y) => Date.UTC(y, 0, 1);
  const yearDays = (y) => (yearStart(y + 1) - yearStart(y)) / DAY;
  // How far into its year a date falls, in days from the start of 1 January.
  const dayOf = (date) => (Date.parse(date + 'T00:00:00Z') - yearStart(+date.slice(0, 4))) / DAY;
  // The middle of a night's own day, on its year's ring.
  const angleOf = (date) => TOP + ((dayOf(date) + 0.5) / yearDays(+date.slice(0, 4))) * TAU;

  // A night's place in the drawing order and its colour step: a date the page does not count first,
  // then a night with no votes, then the rating ramp from the bottom step to the top.
  const stepOf = (s) => (!s.countable ? -2 : s.votes ? HUB.ratingStep(s.cal) : -1);

  // The days the drummer changed: where a regular drummer's era begins. The guest drummers between
  // Sammy and Allen are one change, at the first of their nights, not two.
  const changes = (eras) => eras.filter((e, k) => k > 0 && eras[k - 1].drums !== 'guest drummers').map((e) => e.first);

  // Where everything sits on a drawing size px wide, for the archive's shows, its span and its eras.
  function layout(shows, { Y0, Y1 }, eras, size) {
    const small = size < SMALL, c = size / 2, r0 = size * 0.15, r1 = size * (small ? 0.47 : 0.4);
    const pitch = (r1 - r0) / Math.max(1, Y1 - Y0), rOf = (y) => r0 + (y - Y0) * pitch;
    const ticks = shows.filter((s) => +s.date.slice(0, 4) >= Y0 && +s.date.slice(0, 4) <= Y1)
      .map((s) => Object.freeze({ i: s.i, r: rOf(+s.date.slice(0, 4)), a: angleOf(s.date), step: stepOf(s) }))
      .sort((a, b) => a.step - b.step || a.i - b.i);
    const steps = changes(eras).filter((d) => +d.slice(0, 4) >= Y0 && +d.slice(0, 4) <= Y1).map((d) => {
      const y = +d.slice(0, 4);
      return Object.freeze({ date: d, a: TOP + (dayOf(d) / yearDays(y)) * TAU, rOut: rOf(y) + pitch / 2, rIn: rOf(y) - pitch / 2 });
    });
    return Object.freeze({ size, small, c, r0, r1, pitch, tick: pitch * 0.72, lw: small ? 1 : 1.6,
      ticks: Object.freeze(ticks), steps: Object.freeze(steps), rm: r1 + pitch, Y0, Y1 });
  }

  let pieces = null;
  const markPath = () => pieces || (pieces = new Path2D(HUB.mark.PIECES.map((p) => p.d).join(' ')));

  // The mark at radius rm about (c, c), barely there.
  function watermark(g, L, P) {
    const k = L.rm / 255;
    g.save();
    g.translate(L.c, L.c); g.scale(k, k); g.translate(-750, -375);
    g.beginPath(); g.arc(750, 375, 255, 0, TAU); g.clip();
    g.globalAlpha = WATERMARK; g.fillStyle = P.text; g.fill(markPath());
    g.restore();
  }

  const at = (L, r, a) => [L.c + r * Math.cos(a), L.c + r * Math.sin(a)];

  function nights(g, L, P) {
    g.lineCap = 'butt'; g.lineWidth = L.lw;
    for (const t of L.ticks) {
      g.strokeStyle = t.step >= 0 ? P.rating[t.step] : P.ground;
      g.globalAlpha = t.step >= 0 ? 1 : t.step === -1 ? 0.5 : 0.3;
      g.beginPath(); g.moveTo(...at(L, t.r - L.tick / 2, t.a)); g.lineTo(...at(L, t.r + L.tick / 2, t.a)); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function drummers(g, L, P) {
    g.strokeStyle = P.now; g.globalAlpha = 0.55; g.lineWidth = 1;
    for (const s of L.steps) {
      g.beginPath(); g.arc(L.c, L.c, s.rOut, TOP, s.a); g.lineTo(...at(L, s.rIn, s.a)); g.arc(L.c, L.c, s.rIn, s.a, TOP + TAU); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function rim(g, L, P) {
    g.strokeStyle = P.rule; g.lineWidth = 1;
    for (let m = 0; m < 12; m++) {
      const a = TOP + (m / 12) * TAU;
      g.beginPath(); g.moveTo(...at(L, L.r1 + 8, a)); g.lineTo(...at(L, L.r1 + 14, a)); g.stroke();
    }
    g.fillStyle = P.textMuted; g.font = '10px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    MONTHS.forEach((m, k) => g.fillText(m, ...at(L, L.r1 + 24, TOP + (k / 4) * TAU + TAU / 24)));
    g.textAlign = 'right';
    g.fillText(String(L.Y0), L.c - 5, L.c - L.r0 + L.pitch * 0.2);
    g.fillText(String(L.Y1), L.c - 5, L.c - L.r1 - 2);
  }

  function draw(g, L, P) {
    watermark(g, L, P);
    nights(g, L, P);
    drummers(g, L, P);
    if (!L.small) rim(g, L, P);
  }

  // The drawing at size px, as an image read out by its label.
  function make(ctx, size) {
    const { Y0, Y1 } = ctx.derived.range();
    const cv = HUB.el('canvas', { class: 'tree-rings', role: 'img',
      'aria-label': `Every night from ${Y0} to ${Y1} as rings, one ring a year from ${Y0} in the middle out to ${Y1}, each night coloured by its fan rating` });
    const g = HUB.setCanvasSize(cv, size, size);
    cv.style.width = size + 'px';
    draw(g, layout(ctx.data.shows, { Y0, Y1 }, ctx.derived.eras(), size), ctx.palette);
    return cv;
  }

  // The rings at the top of the notes on the data, as wide as the page allows up to MAX px. The page is
  // hidden when it is built, so it draws when it is shown and again when its width changes.
  const MAX = 560;
  function figure(ctx) {
    const { Y0, Y1 } = ctx.derived.range();
    const stage = HUB.el('div', { class: 'tree-rings-stage' });
    const node = HUB.el('figure', { class: 'tree-rings-figure' }, [stage, HUB.el('figcaption', { class: 'muted',
      text: `Every night at once. ${Y0} is the middle ring and ${Y1} the rim. January is at the top and each year runs clockwise. Each night is coloured by its fan rating. The line that steps across a ring is the day the drummer changed.` })]);
    let drawn = 0;
    function draw() {
      const size = Math.floor(Math.min(MAX, stage.clientWidth));
      if (!size || size === drawn) return;
      drawn = size;
      stage.replaceChildren(make(ctx, size));
    }
    // The month names and end years are canvas text: draw again once the page's fonts have arrived.
    if (document.fonts) document.fonts.ready.then(() => { drawn = 0; draw(); });
    return Object.freeze({ node, draw });
  }

  HUB.treeRings = Object.freeze({ SMALL, make, layout, angleOf, figure });
})();
