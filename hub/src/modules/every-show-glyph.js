// One night as a disc, the page's mark made of a setlist. The ring runs clockwise from the top, one
// arc per song, broken wherever the band stopped and unbroken through a segue, so the gap at the top is
// where the night began and ended. A longer night is a bigger disc. All-timers are blue at the ring's
// own weight. Inside the ring sits the mark, filled by the setlist's rarity or its drummer era, with a
// gutter as wide as the mark's own channel, so the disc reads as one piece cut by one tool.
(function () {
  const SONGS_FULL = 28;   // a night this long or longer fills its cell
  const TOP = -Math.PI / 2, TAU = 2 * Math.PI;
  const CHANNEL = 56 / 255;   // the mark's two narrow channels (57 and 55 of its 255 radius, core/mark.js)
  const MIN_CHANNEL = 1.1;    // px: below this the channel is widened so it never closes up
  const EVEN = 0.86;          // a badge's ring sits this far out, whatever the night's length
  const SMALL_BELOW = 6.5;    // px: a cell radius under this can't show a ring of songs, so drawSmall stands in

  // Setlist rarity in the steps Every show colours by, each about double the last.
  const RARITY_STEPS = [3, 6, 12, 25, 50];
  const rarityStep = (avg) => RARITY_STEPS.filter((t) => avg >= t).length;

  const SPRITE_LIMIT = 512;   // small marks kept ready; a page uses a few hundred at most
  const sprites = new Map();
  let pieces = null;
  const markPath = () => pieces || (pieces = new Path2D(HUB.mark.PIECES.map((p) => p.d).join(' ')));

  // The mark's pieces in colour at radius rf about (x, y) on g, clipped to its disc.
  function paintMark(g, x, y, rf, colour) {
    const k = rf / 255;
    g.translate(x, y); g.scale(k, k); g.translate(-750, -375);
    g.beginPath(); g.arc(750, 375, 255, 0, TAU); g.clip();
    g.fillStyle = colour; g.fill(markPath());
  }

  // The small mark at radius rf in one colour, drawn once for a device scale px on its own canvas with
  // each piece eroded by a stroke, so the channel stays open, as a type face does at small sizes.
  function sprite(rf, colour, px) {
    const key = `${rf}|${colour}|${px}`;
    const kept = sprites.get(key);
    if (kept) return kept;
    const side = Math.ceil(2 * rf * px) + 2, c = document.createElement('canvas');
    c.width = side; c.height = side;
    const s = c.getContext('2d');
    s.scale(px, px);
    paintMark(s, side / px / 2, side / px / 2, rf, colour);
    s.globalCompositeOperation = 'destination-out';
    s.lineWidth = (MIN_CHANNEL - CHANNEL * rf) * 255 / rf; s.stroke(markPath());
    if (sprites.size >= SPRITE_LIMIT) sprites.clear();
    sprites.set(key, c);
    return c;
  }

  // The mark filled in one colour at radius rf about (x, y). When its channel would be thinner than
  // MIN_CHANNEL, the eroded small mark (rf to a quarter pixel) is copied in, cutting nothing beneath it.
  function fillMark(g, x, y, rf, colour, alpha) {
    const small = Math.round(rf * 4) / 4;
    g.save();
    g.globalAlpha = alpha;
    if (MIN_CHANNEL - CHANNEL * small <= 0) { paintMark(g, x, y, rf, colour); g.restore(); return; }
    const m = g.getTransform(), px = Math.hypot(m.a, m.b), c = sprite(small, colour, px), w = c.width / px;
    g.drawImage(c, x - w / 2, y - w / 2, w, w);
    g.restore();
  }

  // How far out a night's ring sits in its cell, by how long the night was.
  const reach = (songs) => 0.42 + 0.46 * Math.sqrt(Math.min(1, songs / SONGS_FULL));

  function arc(g, x, y, r, a0, a1, colour, lw) {
    g.strokeStyle = colour; g.lineWidth = lw; g.lineCap = 'butt';
    g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke();
  }

  HUB.fingerprintGlyph = Object.freeze({
    RARITY_LEGEND: Object.freeze(['under 3', '3–6', '6–12', '12–25', '25–50', '50 or more']),
    // The drummer eras of core/lineup.js in order: Sammy, the guest drummers between, Allen, Marlon.
    eraColour: (P, k) => [P.peak[4], P.ground, P.return, P.peak[0]][k] || P.ground,
    SMALL_BELOW,
    // The fill: the night's adjusted fan rating, how rare the setlist was, or whose drums.
    fillOf(f, P, by) {
      if (by === 'era') return f.era < 0 ? P.groundFill : this.eraColour(P, f.era);
      if (by === 'rating') return f.show.votes ? P.rating[HUB.ratingStep(f.show.cal)] : P.groundFill;
      return f.rare ? P.rating[rarityStep(f.rare.avg)] : P.groundFill;
    },
    // Draw night f in a cell of radius R centred on (x, y). o.even keeps the ring at one size whatever
    // the night's length, for a badge in a list.
    draw(g, f, x, y, R, P, by, o = {}) {
      if (!f.songs) {
        g.strokeStyle = P.ground; g.lineWidth = 1; g.globalAlpha *= 0.7;
        g.beginPath(); g.arc(x, y, R * 0.4, 0, 7); g.stroke();
        return;
      }
      const lw = Math.max(1.2, R * 0.12), share = TAU / f.songs;
      const rr = o.even ? EVEN * R - lw / 2 : R * reach(f.songs);
      const gap = Math.min(share * 0.45, Math.max(1, Math.min(R * 0.07, 6)) / rr);
      const fill = this.fillOf(f, P, by), a = g.globalAlpha;
      fillMark(g, x, y, Math.max(0.5, (rr - lw / 2) / (1 + CHANNEL)), fill, a * (fill === P.groundFill ? 0.6 : 1));
      // Every stop is the same width, centred on the boundary between two songs.
      const n = f.songs, ends = (k) => [TOP + k * share + (f.plays[(k + n - 1) % n].stop ? gap / 2 : 0),
        TOP + (k + 1) * share - (f.plays[k].stop ? gap / 2 : 0)];
      // A run of songs joined by segues is one stroke, so the ring breaks only at a stop; all-timers lie over it.
      let start = 0;
      f.plays.forEach((p, k) => {
        if (!p.stop && k < n - 1) return;
        arc(g, x, y, rr, ends(start)[0], ends(k)[1], P.text, lw);
        start = k + 1;
      });
      f.plays.forEach((p, k) => { if (p.allTimer) arc(g, x, y, rr, ...ends(k), P.segue, lw); });
    },
    // Night f where its cell is too small to read the ring of songs: the fill as a plain disc, sized by
    // the night's length as draw sizes it, ringed in blue only if the night holds an all-timer.
    drawSmall(g, f, x, y, R, P, by) {
      const rr = R * reach(f.songs), fill = this.fillOf(f, P, by), a = g.globalAlpha;
      g.globalAlpha = a * (fill === P.groundFill ? 0.6 : 1);
      g.fillStyle = fill; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
      g.globalAlpha = a;
      if (!f.allTimers) return;
      g.strokeStyle = P.segue; g.lineWidth = Math.max(0.8, R * 0.14);
      g.beginPath(); g.arc(x, y, rr, 0, TAU); g.stroke();
    },
    // Every night of prints drawn once onto one sheet at radius R, for a wall redrawn every frame (the
    // pointer, the rain, a morph) to copy rather than draw each ring of songs anew. px: the device scale.
    sheet(prints, R, P, by, px) {
      const list = prints.filter((f) => f && f.songs), side = Math.ceil(2 * R * px) + 2, cols = Math.ceil(Math.sqrt(list.length));
      const cv = document.createElement('canvas'), at = new Map();
      cv.width = cols * side; cv.height = Math.ceil(list.length / cols) * side;
      const g = cv.getContext('2d');
      g.scale(px, px);
      list.forEach((f, k) => {
        const sx = (k % cols) * side, sy = Math.floor(k / cols) * side;
        g.globalAlpha = 1;
        this.draw(g, f, (sx + side / 2) / px, (sy + side / 2) / px, R, P, by);
        at.set(f.show.i, [sx, sy]);
      });
      const w = side / px;
      return Object.freeze({
        // Copy night i's drawing centred on (x, y) of g, at g's own alpha.
        stamp(g2, i, x, y) { const [sx, sy] = at.get(i); g2.drawImage(cv, sx, sy, side, side, x - w / 2, y - w / 2, w, w); },
      });
    },
    // A night with no setlist yet, as a badge: a dashed ring where the songs would be, the mark quiet inside it.
    drawEmpty(g, x, y, R, P) {
      const lw = Math.max(1, R * 0.05), rr = 0.82 * R, dash = Math.max(1.5, R * 0.09), a = g.globalAlpha;
      g.strokeStyle = P.ground; g.lineWidth = lw; g.globalAlpha = a * 0.85; g.setLineDash([dash, dash]);
      g.beginPath(); g.arc(x, y, rr, 0, TAU); g.stroke();
      g.setLineDash([]); g.globalAlpha = a;
      fillMark(g, x, y, (rr - lw) / (1 + CHANNEL), P.ground, a * 0.35);
    },
  });
})();
