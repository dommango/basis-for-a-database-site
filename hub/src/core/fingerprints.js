// Show fingerprints: each counted night read as the handful of things a glyph draws. How many
// songs (a drum jam is none), where the band stopped and where it segued, which plays the source marks as all-timers,
// how rare the setlist was and whose drums it was; plus the plays left unfinished, which the glyph
// doesn't draw but its hover names.
// Look-alikes: the same nights grouped by setlist alone. Each night is joined to the one whose setlist
// reads most like it (core/similar.js, songs and segue pairs) when the two read at least MATCH_MIN
// alike, and a family is every night those joins reach. A night joined to none is like no other.
(function () {
  const MATCH_MIN = 0.2;   // the least closeness for a night to join the one it reads most like

  // derived: the selectors of core/derived.js. eras: the drummer eras of core/lineup.js.
  HUB.makeFingerprints = function makeFingerprints(derived, eras) {
    const rarity = derived.rarity(), M = HUB.MARKS;

    function print(show) {
      const plays = Object.freeze(derived.songsOf(show).map((t) => Object.freeze({
        stop: !derived.songSegueAt(show, t.k), allTimer: t.allTimer, open: !!(t.marks & M.unfinished) })));
      const count = (key) => plays.reduce((a, p) => a + (p[key] ? 1 : 0), 0);
      const era = HUB.eraOf(eras, show.date);
      return Object.freeze({ show, plays, songs: plays.length, segues: plays.length - count('stop'),
        allTimers: count('allTimer'), open: count('open'), rare: rarity.of(show), era: era ? eras.indexOf(era) : -1 });
    }

    const prints = Object.freeze(derived.countable().map(print));
    const byShow = new Map(prints.map((f) => [f.show.i, f]));

    let families = null;
    function group() {
      const pool = prints.filter((f) => f.songs), up = new Map(pool.map((f) => [f.show.i, f.show.i]));
      const root = (i) => (up.get(i) === i ? i : root(up.get(i)));
      for (const f of pool) {
        const best = derived.closest(f.show, 1)[0];
        if (best && best.score >= MATCH_MIN) up.set(root(f.show.i), root(best.show.i));
      }
      const fams = new Map();
      for (const f of pool) {
        const k = root(f.show.i);
        if (!fams.has(k)) fams.set(k, []);
        fams.get(k).push(f);
      }
      return Object.freeze([...fams.values()].map((fam) => Object.freeze(fam))
        .sort((a, b) => b.length - a.length || a[0].show.i - b[0].show.i));
    }

    return Object.freeze({
      prints,
      // Any night's print: the counted ones above, or one drawn on demand for a night outside the count.
      of: (show) => byShow.get(show.i) || byShow.set(show.i, print(show)).get(show.i),
      // Families of look-alike nights, biggest first, each in date order; a night like no other is a family of one.
      families: () => families || (families = group()),
    });
  };
  HUB.makeFingerprints.MATCH_MIN = MATCH_MIN;
})();
