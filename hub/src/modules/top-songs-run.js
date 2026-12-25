// The whole history Top songs over the years plays through: every counted show with a setlist, in date order,
// and where the songs stood after each. A song's plays are the shows that had it, from the first show on; the
// count never starts over.
//  - Songs with the same plays share a place and the next place is skipped: 1, 2, 2, 4.
//  - Within a tie the song that got there first stays ahead, so songs level on plays never trade places.
(function () {
  const SIZE = 10, runs = new WeakMap();

  // How many of a song's shows (their numbers, in order) come no later than show i.
  function upTo(shows, i) {
    let lo = 0, hi = shows.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (shows[mid] <= i) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // Which shows had each song, and the ten songs on top after each show. Re-sorting the order before keeps ties as they were.
  function walk(shows, songsOf) {
    const had = new Map(), tops = [], order = [];
    shows.forEach((show, i) => {
      for (const { song } of songsOf(show)) {
        if (!had.has(song)) { had.set(song, []); order.push(song); }
        if (had.get(song).at(-1) !== i) had.get(song).push(i);
      }
      order.sort((a, b) => had.get(b).length - had.get(a).length);
      tops.push(order.slice(0, SIZE));
    });
    return { had, tops };
  }

  function makeRun(derived) {
    const shows = derived.countable().filter((s) => s.tracks.length), { had, tops } = walk(shows, derived.songsOf);
    const plays = (song, i) => upTo(had.get(song), i);
    // A song's place after show i, or null before its first play.
    function placeAfter(i) {
      const all = [...had.keys()].map((song) => plays(song, i));
      return (song) => { const n = plays(song, i); return n ? 1 + all.filter((m) => m > n).length : null; };
    }
    // The first ten after show i, and how many more songs tie with the last of them.
    function board(i) {
      const place = placeAfter(i), rows = tops[i].map((song) => Object.freeze({ song, n: plays(song, i), rank: place(song) }));
      const last = rows.at(-1).n, level = [...had.keys()].filter((song) => plays(song, i) === last).length;
      return Object.freeze({ rows: Object.freeze(rows), tied: level - rows.filter((r) => r.n === last).length });
    }
    // Places a song gained between two shows, negative for lost; 0 when it was not yet played at the first.
    function movesBetween(from, to) {
      if (from < 0) return () => 0;
      const was = placeAfter(from), is = placeAfter(to);
      return (song) => (was(song) === null ? 0 : was(song) - is(song));
    }
    // The last show up to the end of a year; the first show for a year before it.
    const endOf = (year) => Math.max(0, shows.filter((s) => s.year <= year).length - 1);
    return Object.freeze({ shows, last: shows.length - 1, songs: [...had.keys()], plays, board, movesBetween, endOf,
      debut: (song) => had.get(song)[0], total: (song) => had.get(song).length, leader: (i) => tops[i][0] });
  }

  // Worked out once for an archive.
  HUB.songRun = function songRun(derived) {
    if (!runs.has(derived)) runs.set(derived, makeRun(derived));
    return runs.get(derived);
  };
})();
