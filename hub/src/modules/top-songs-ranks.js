// Where every song placed in each year, for the leaderboard in Top songs by year. Ranks come from
// derived.songYearly(), the plays the rest of that view draws.
//  - Songs with the same plays share a place and the next place is skipped: 1, 2, 2, 4.
//  - Within a tie the song with more plays up to that year is listed first, then by title.
//  - Every song counts, however few plays it has in all, so no place is skipped without a reason.
(function () {
  const SIZE = 10;

  // songYearly: Map song => Map year => plays. titleOf: song => title.
  HUB.songRanks = function songRanks(songYearly, titleOf) {
    const years = new Map();
    const debuts = new Map([...songYearly].map(([song, byYear]) => [song, Math.min(...byYear.keys())]));
    const opening = Math.min(...debuts.values());

    function ranked(year) {
      if (years.has(year)) return years.get(year);
      const played = [];
      for (const [song, byYear] of songYearly) {
        const n = byYear.get(year);
        if (!n) continue;
        let soFar = 0;
        for (const [y, plays] of byYear) if (y <= year) soFar += plays;
        played.push({ song, n, soFar, title: titleOf(song) });
      }
      played.sort((a, b) => b.n - a.n || b.soFar - a.soFar || (a.title < b.title ? -1 : 1));
      const places = new Map();
      let rank = 0;
      played.forEach((p, i) => {
        if (!i || p.n !== played[i - 1].n) rank = i + 1;
        places.set(p.song, Object.freeze({ song: p.song, title: p.title, n: p.n, rank }));
      });
      years.set(year, places);
      return places;
    }

    // How a song got to its place: places gained since the year before (negative for lost), or 'new' in the
    // first year it was played, or 'back' when it was not played the year before. Null in the archive's first year.
    function moveOf(row, year) {
      if (year === opening) return null;
      const was = ranked(year - 1).get(row.song);
      if (was) return was.rank - row.rank;
      return debuts.get(row.song) < year ? 'back' : 'new';
    }

    // One year's board: its first ten rows, and how many more songs tie with the last of them.
    function board(year) {
      const all = [...ranked(year).values()], top = all.slice(0, SIZE), last = top[top.length - 1];
      return Object.freeze({
        rows: Object.freeze(top.map((r) => Object.freeze({ ...r, move: moveOf(r, year) }))),
        tied: all.slice(SIZE).filter((r) => r.n === last.n).length,
      });
    }

    return Object.freeze({ board });
  };
})();
