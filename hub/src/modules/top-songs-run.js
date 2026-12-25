// The whole history Top songs over the years plays through: every counted show with a setlist, in date order,
// and where the songs stood after each. A song's plays are the shows that had it, from the first show on; the
// count never starts over.
//  - Songs with the same plays share a place and the next place is skipped: 1, 2, 2, 4.
//  - Within a tie the song that got there first stays ahead, so songs level on plays never trade places.
// The board shows the first ten. The order is kept DEPTH rows deep, for the film (top-songs-story.js), which
// frames rows further down.
(function () {
  const SIZE = 10, DEPTH = 60, runs = new WeakMap();

  // How many of a song's shows (their numbers, in order) come no later than show i.
  function upTo(shows, i) {
    let lo = 0, hi = shows.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (shows[mid] <= i) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // Which shows had each song, and the first DEPTH songs after each show. Re-sorting the order before keeps ties as they were.
  function walk(shows, songsOf) {
    const had = new Map(), tops = [], order = [];
    shows.forEach((show, i) => {
      for (const { song } of songsOf(show)) {
        if (!had.has(song)) { had.set(song, []); order.push(song); }
        if (had.get(song).at(-1) !== i) had.get(song).push(i);
      }
      order.sort((a, b) => had.get(b).length - had.get(a).length);
      tops.push(Object.freeze(order.slice(0, DEPTH)));
    });
    for (const list of had.values()) Object.freeze(list);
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
      const place = placeAfter(i), rows = tops[i].slice(0, SIZE).map((song) => Object.freeze({ song, n: plays(song, i), rank: place(song) }));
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
    // The row a song stands on after show i, 1 for the top, or null when it is below the rows kept.
    const row = (song, i) => { const at = tops[i].indexOf(song); return at < 0 ? null : at + 1; };
    return Object.freeze({ shows, last: shows.length - 1, songs: [...had.keys()], plays, placeAfter, board, movesBetween, endOf,
      debut: (song) => had.get(song)[0], total: (song) => had.get(song).length, leader: (i) => tops[i][0],
      // The first DEPTH songs after show i, in order; a song's row in that order; and the shows that had a song.
      order: (i) => tops[i], row, showsOf: (song) => had.get(song) || Object.freeze([]), depth: DEPTH });
  }

  // Worked out once for an archive.
  HUB.songRun = function songRun(derived) {
    if (!runs.has(derived)) runs.set(derived, makeRun(derived));
    return runs.get(derived);
  };
})();
