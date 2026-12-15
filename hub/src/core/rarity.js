// Show rarity: how rare a night's setlist was, as the average gap of its songs. A song's gap is
// the setlists since the band last played it, counted the way Bust-outs counts one: setlists only,
// so a night with no setlist is not a night without the song. The average is plain, over the
// night's distinct songs, and a night is scored only when there is enough of it to say:
//  - it is a counted show (no radio, studio or VIP set) with a complete setlist, two sets or more,
//    the Record book's rule, so a part-typed setlist is not ranked as a short rare one;
//  - at least SONGS_MIN of its songs had been played before. A song's first play in the archive has
//    no gap to average and is left out, and jams and placeholders are never counted.
// Any reading about the newest night stops at the frontier: the newest night that could be scored,
// not the newest date in the archive, which may have no setlist or too little of one.
(function () {
  const SONGS_MIN = 8;      // the fewest songs with an earlier play a night needs before it gets a score
  const SETS_MIN = 2;       // a setlist with fewer sets than this is partial, and not scored

  // setlists: every show with a setlist, in date order. isVehicle: jams and placeholders.
  HUB.makeRarity = function makeRarity(setlists, isVehicle) {
    const lastPos = new Map(), byShow = new Map();
    setlists.forEach((show, pos) => {
      const gaps = [];
      for (const t of show.tracks) {
        if (isVehicle(t.song) || gaps.some((g) => g.song === t.song)) continue;
        if (lastPos.has(t.song)) gaps.push({ song: t.song, k: t.k, len: pos - lastPos.get(t.song) - 1 });
      }
      for (const t of show.tracks) lastPos.set(t.song, pos);
      const sets = new Set(show.tracks.map((t) => t.set)).size;
      if (!show.countable || sets < SETS_MIN || gaps.length < SONGS_MIN) return;
      const top = gaps.reduce((a, b) => (b.len > a.len ? b : a));
      byShow.set(show.i, Object.freeze({ show, avg: gaps.reduce((a, g) => a + g.len, 0) / gaps.length,
        songs: gaps.length, top: top.song, k: top.k, longest: top.len }));
    });
    const scored = Object.freeze([...byShow.values()]);
    const ranked = Object.freeze([...scored].sort((a, b) => b.avg - a.avg || a.show.i - b.show.i));
    return Object.freeze({
      of: (show) => byShow.get(show.i) || null,
      ranked,
      rarerThan: (x) => Math.floor((100 * ranked.filter((r) => r.avg < x.avg).length) / ranked.length),
      frontier: scored.length ? scored[scored.length - 1] : null,
    });
  };
  HUB.makeRarity.SONGS_MIN = SONGS_MIN;
})();
