// The strip's drawing: every night as one dot, 1995 on the left, coloured by rating and stacked by
// month, painted once to an offscreen canvas; each frame copies it and draws only the nights under
// the disc, magnified, with the night at its centre ringed and named above. Wide screens show every
// year with the disc moving along it; a phone keeps the disc in the middle and the strip moves.
(function () {
  const DESK = Object.freeze({ H: 172, CY: 86, R: 66, Z: 3, P: 3, r: 1.3 });
  const PHONE = Object.freeze({ H: 114, CY: 58, R: 38, Z: 1.9, P: 2.6, r: 1.6, CW: 7 });
  const GAP = 8; // the strip's own margin at each end on a wide screen

  // Each night's month and place in its month's stack; the stacks themselves (strip indices), by month.
  function model(ctx) {
    const { Y0, Y1 } = ctx.derived.range();
    const nights = ctx.derived.countable();
    const months = Array.from({ length: (Y1 - Y0 + 1) * 12 }, () => []);
    const at = nights.map((s, i) => {
      const m = (s.year - Y0) * 12 + (+s.date.slice(5, 7) - 1);
      months[m].push(i);
      return { m, j: months[m].length - 1 };
    });
    return Object.freeze({ nights, months, at, Y0, Y1 });
  }

  function painter(cv, mod, ctx) {
    const P = ctx.palette, mono = HUB.css('--mono') || 'monospace';
    const fill = (s) => (s.votes ? P.rating[HUB.ratingStep(s.cal)] : P.groundFill);
    const base = document.createElement('canvas');
    let g = null, k = null, W = 0, X0 = 0, CW = 0, wide = 0, dpr = 1;

    const X = (i) => X0 + (mod.at[i].m + 0.5) * CW;
    const Y = (i) => k.CY + (mod.at[i].j - (mod.months[mod.at[i].m].length - 1) / 2) * k.P;
    const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };

    // Lay the strip out for a width and paint it once to the offscreen canvas.
    function size(width, phone) {
      k = phone ? PHONE : DESK;
      W = width;
      CW = phone ? k.CW : (W - 2 * GAP) / mod.months.length;
      X0 = phone ? 0 : GAP;
      wide = phone ? X0 + mod.months.length * CW : W;
      g = HUB.setCanvasSize(cv, W, k.H);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      base.width = Math.ceil(wide * dpr);
      base.height = Math.ceil(k.H * dpr);
      const b = base.getContext('2d');
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      b.strokeStyle = P.rule; b.fillStyle = P.textMuted; b.lineWidth = 1;
      b.font = `10.5px ${mono}`;
      b.beginPath();
      b.moveTo(X0, k.CY); b.lineTo(X0 + mod.months.length * CW, k.CY);
      for (let y = mod.Y0; y <= mod.Y1; y++) {
        const x = X0 + (y - mod.Y0) * 12 * CW, named = phone || y % 5 === 0;
        b.moveTo(x, k.H - 20); b.lineTo(x, k.H - (named ? 12 : 16));
        if (named) b.fillText(String(y), x + 3, k.H - 2);
      }
      b.stroke();
      mod.nights.forEach((s, i) => { b.fillStyle = fill(s); dot(b, X(i), Y(i), k.r); });
    }

    // One frame: the strip as far as `reveal` has drawn it, then the disc at `fx` with opacity `lens`.
    // On a phone the strip slides so that fx sits under the disc in the middle.
    function paint(cur, fx, reveal, lens, phone) {
      const shift = phone ? W / 2 - fx : 0, lx = phone ? W / 2 : HUB.clamp(fx, k.R + 2, W - k.R - 2), cy = k.CY, R = k.R;
      g.clearRect(0, 0, W, k.H);
      g.save();
      g.beginPath(); g.rect(0, 0, reveal * W, k.H); g.clip();
      g.drawImage(base, 0, 0, base.width, base.height, shift, 0, base.width / dpr, k.H);
      g.restore();
      if (lens <= 0) return;
      g.globalAlpha = lens;
      g.fillStyle = P.surface; dot(g, lx, cy, R);
      g.save();
      g.beginPath(); g.arc(lx, cy, R, 0, 7); g.clip();
      g.strokeStyle = P.rule; g.lineWidth = 1;
      g.beginPath(); g.moveTo(lx - R, cy); g.lineTo(lx + R, cy); g.stroke();
      const half = R / k.Z, m0 = Math.max(0, Math.floor((fx - half - X0) / CW) - 1), m1 = Math.min(mod.months.length - 1, Math.ceil((fx + half - X0) / CW) + 1);
      const z = (x, y) => [lx + (x - fx) * k.Z, cy + (y - cy) * k.Z];
      for (let m = m0; m <= m1; m++) {
        for (const i of mod.months[m]) { const [x, y] = z(X(i), Y(i)); g.fillStyle = fill(mod.nights[i]); dot(g, x, y, k.r * k.Z); }
      }
      const [rx, ry] = z(X(cur), Y(cur));
      g.strokeStyle = P.now; g.lineWidth = 2;
      g.beginPath(); g.arc(rx, ry, k.r * k.Z + 2.6, 0, 7); g.stroke();
      g.restore();
      g.strokeStyle = P.text; g.lineWidth = 2;
      g.beginPath(); g.arc(lx, cy, R, 0, 7); g.stroke();
      g.fillStyle = P.text;
      g.font = `12px ${mono}`; g.textAlign = 'center';
      g.fillText(mod.nights[cur].date, lx, cy - R - 8);
      g.textAlign = 'left';
      g.globalAlpha = 1;
    }

    // The night under a point on the canvas: the month at x (or the nearest month with a night),
    // and the place in its stack at y as the disc magnifies it.
    function pick(x, y, fx, phone) {
      const sx = phone ? fx + (x - W / 2) : x;
      const list = monthNear(sx);
      const row = Math.round((y - k.CY) / (k.P * (phone ? 1 : k.Z)) + (list.length - 1) / 2);
      return { i: list[HUB.clamp(row, 0, list.length - 1)], sx: HUB.clamp(sx, X0, X0 + mod.months.length * CW) };
    }
    // The night under a strip position while the strip is dragged: across a month's width, its stack in order.
    function along(sx) {
      const at = HUB.clamp(sx, X0, X0 + mod.months.length * CW - 0.01), list = monthNear(at);
      const frac = (at - X0) / CW - Math.floor((at - X0) / CW);
      return { i: list[Math.min(list.length - 1, Math.floor(frac * list.length))], sx: at };
    }
    function monthNear(sx) {
      const m = HUB.clamp(Math.floor((sx - X0) / CW), 0, mod.months.length - 1);
      for (let d = 0; d < mod.months.length; d++) {
        if (mod.months[m - d] && mod.months[m - d].length) return mod.months[m - d];
        if (mod.months[m + d] && mod.months[m + d].length) return mod.months[m + d];
      }
      return [];
    }

    // Where a pointer finds night i: on a wide screen the spot to point at, on a phone the strip position to drag to.
    function aim(i) {
      const { m, j } = mod.at[i];
      return { x: X(i), y: k.CY + (Y(i) - k.CY) * k.Z, sx: X0 + (m + (j + 0.5) / mod.months[m].length) * CW, cy: k.CY };
    }

    return { size, paint, pick, along, aim, X, get height() { return k.H; }, get width() { return W; } };
  }

  HUB.stripPaint = Object.freeze({ model, painter });
})();
