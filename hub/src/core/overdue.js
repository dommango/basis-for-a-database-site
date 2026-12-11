// Overdue now: songs ranked by how many setlists have gone by since they were last played, and
// whether that wait is already as long as nearly every gap the song has had before. Counted the
// way Bust-outs counts a gap: setlists only, so a night with no setlist is not a night without the
// song. A song played fewer than PLAYS_MIN times has too few gaps to say what is usual for it, and
// is left off the list rather than ranked on a guess.
(function () {
  const PLAYS_MIN = 10;     // the fewest setlists a song must be on before it can be overdue at all
  const DUSTED_FLOOR = 15;  // a wait shorter than this is never dusted off, however short the song's gaps
  const DUSTED_SHARE = 0.95;

  // The song's own 95th-percentile gap, picked as goose-index's isDustedOffGap picks it: index
  // floor(0.95 * (n - 1)) on the sorted gaps. A wait at or past it is dusted off.
  const usualLongest = (gaps) => {
    const sorted = [...gaps].sort((a, b) => a - b);
    return sorted[Math.floor(DUSTED_SHARE * (sorted.length - 1))];
  };

  // setlists: every show with a setlist, in date order. isVehicle: jams and placeholders, which are
  // not songs anyone waits on.
  HUB.makeOverdue = function makeOverdue(setlists, isVehicle) {
    const newest = setlists.length - 1;
    const seen = new Map();
    setlists.forEach((show, pos) => {
      for (const song of new Set(show.tracks.map((t) => t.song))) {
        const row = seen.get(song);
        if (row) { row.gaps.push(pos - row.pos - 1); row.pos = pos; row.plays++; } else seen.set(song, { song, pos, plays: 1, gaps: [] });
      }
    });
    const rows = [...seen.values()]
      .filter((r) => r.plays >= PLAYS_MIN && r.pos < newest && !isVehicle(r.song))
      .map((r) => {
        const len = newest - r.pos, usual = usualLongest(r.gaps);
        return Object.freeze({ song: r.song, songs: Object.freeze([r.song]), plays: r.plays, len, usual,
          dusted: len >= DUSTED_FLOOR && len >= usual, from: setlists[r.pos], fromPos: r.pos, to: null });
      })
      .sort((a, b) => b.len - a.len || b.plays - a.plays || a.song - b.song);
    return Object.freeze(rows);
  };
  HUB.makeOverdue.PLAYS_MIN = PLAYS_MIN;
})();
