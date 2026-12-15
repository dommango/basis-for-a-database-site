// The night badge: a night's fingerprint (modules/every-show-glyph.js) beside its date, at one of
// three sizes, or drawn big in the card that explains it (core/fingerprint-card.js). Every badge in a
// list keeps the same outer edge whatever the night's length, so the column lines up like the dates. A
// night with no setlist yet is a dashed ring with the mark quiet inside it. While the archive loads, the
// badge is the mark alone, parting and closing (still under reduced motion).
(function () {
  const { el } = HUB;
  const SIZE = Object.freeze({ header: 56, row: 24, inline: 16 });
  const PERIOD = 2000, PART = 0.4;   // one part-and-close a PERIOD ms, opening to PART of the mark's full parting

  // The badge for show s at size px, drawn from the fingerprint the wall draws.
  function make(ctx, s, size) {
    const cv = el('canvas', { class: 'night-badge', 'aria-hidden': 'true' });
    const g = HUB.setCanvasSize(cv, size, size), c = size / 2, f = ctx.derived.fingerprints().of(s);
    cv.style.width = size + 'px';
    if (f && f.songs) HUB.fingerprintGlyph.draw(g, f, c, c, c, ctx.palette, 'rarity', { even: true });
    else HUB.fingerprintGlyph.drawEmpty(g, c, c, c, ctx.palette);
    return cv;
  }

  // Held closed, parted at the middle of the beat, closed again: a smooth step each way.
  function partAt(t) {
    const x = (t % PERIOD) / PERIOD, open = x < 0.2 || x > 0.8 ? 0 : x < 0.45 ? (x - 0.2) / 0.25 : x > 0.55 ? (0.8 - x) / 0.25 : 1;
    return PART * HUB.motion.smooth(open);
  }

  // The mark alone, parting and closing until it leaves the page.
  function loading(size) {
    const mk = HUB.mark.make(size, null);
    mk.root.classList.add('night-badge');
    if (HUB.env.reducedMotion) return mk.root;
    const tick = (t) => {
      if (!mk.root.isConnected) return;
      mk.setPart(partAt(t));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return mk.root;
  }

  HUB.nightBadge = Object.freeze({ SIZE, make, loading });
})();
