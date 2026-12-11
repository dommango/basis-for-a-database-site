// The encore payoff: every show on a golden-angle spiral (1995 at the centre, 2026 at the rim), drawn only
// where it falls inside the mark, so the mark is made of the archive. The channel stays empty: the gap is the segue.
(function () {
  const PIECES = ['M 0 0 H 665 V 375 A 85 85 0 0 0 750 460 V 760 H 0 Z', 'M 722 0 H 1100 V 292 H 750 Q 722 292 722 300 Z',
    'M 829 347 H 1100 V 760 H 833 V 375 Q 833 355 829 347 Z'];
  const CX = 750, CY = 375, R = 255;

  HUB.yoursField = function yoursField(cv, ctx) {
    const shows = ctx.data.shows, N = shows.length;
    const paths = PIECES.map((d) => new Path2D(d));
    let size = 0, g = null, pts = [];

    function layout(px) {
      size = px;
      g = HUB.setCanvasSize(cv, px, px);
      cv.style.width = px + 'px';
      const k = px / (2 * R), probe = document.createElement('canvas').getContext('2d');
      pts = shows.map((s, i) => {
        const r = R * 0.98 * Math.sqrt((i + 0.5) / N), a = i * 2.399963;
        const mx = CX + Math.cos(a) * r, my = CY + Math.sin(a) * r;
        const inside = paths.some((p) => probe.isPointInPath(p, mx, my));
        return { x: (mx - CX + R) * k, y: (my - CY + R) * k, inside };
      });
      return pts;
    }

    function draw(opts) {
      const P = ctx.palette, rad = Math.max(1.1, size / 230);
      g.clearRect(0, 0, size, size);
      shows.forEach((s, i) => {
        const p = pts[i];
        if (!p.inside) return;
        const lit = !opts.year || s.year >= opts.year;
        g.globalAlpha = (lit ? 1 : 0.22) * (opts.grow == null ? 1 : HUB.clamp(opts.grow * N / (i + 1), 0, 1));
        if (!s.countable) { g.strokeStyle = P.ground; g.lineWidth = 0.8; g.beginPath(); g.arc(p.x, p.y, rad * 0.8, 0, 7); g.stroke(); return; }
        g.fillStyle = s.votes ? P.rating[HUB.ratingStep(s.cal)] : P.groundFill;
        g.beginPath(); g.arc(p.x, p.y, rad, 0, 7); g.fill();
      });
      g.globalAlpha = 1;
      for (const i of opts.attended || []) {
        const p = pts[i];
        if (!p) continue;
        g.strokeStyle = P.now; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, rad + 2.5, 0, 7); g.stroke();
      }
      if (opts.first != null && pts[opts.first]) {
        const p = pts[opts.first];
        g.strokeStyle = P.now; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, rad + 5, 0, 7); g.stroke();
      }
    }

    function hit(x, y) {
      let best = -1, bd = Math.max(5, size / 90);
      pts.forEach((p, i) => { if (!p.inside) return; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
      return best;
    }

    return { layout, draw, hit, inside: () => pts.filter((p) => p.inside).length };
  };
})();
