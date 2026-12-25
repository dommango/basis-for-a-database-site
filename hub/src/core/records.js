// The record book's rankings. Every board is computed here, in the browser, from the setlists
// the page already loads, so data.json carries no extra byte for them. derived.js composes this
// in as `ctx.derived.records`, which keeps the boards on the same segue, show and tape rules as
// the rest of the hub.
//
// The rules the boards keep to:
//  - A sandwich is strict: a song, one other song, then the same song again, every step a segue
//    inside one set. That is the count the page quotes. Biggest sandwiches widens to the same
//    song twice inside one unbroken chain, ranked by how many songs the bread wrapped round.
//  - A chain stops at a set break, because a segue does (derived.segueAt).
//  - A complete setlist has two sets or more. Fewest songs ranks only those: the archive's
//    one- and two-song nights are partial setlists, and it exports no flag that says so.
//  - Drumz, a drum jam a few setlists list by itself, is not a song (core/drum-jam.js) and is on no board:
//    it is not counted in a night's songs, in a run or inside a sandwich.
//  - Any other jam vehicle (a "… Jam", a medley, a soundcheck) is off the per-song boards:
//    versions, songs-only takes, one-offs, debuts and the bread of a sandwich. It stays on the
//    show boards, which count a night's songs either way, and inside a sandwich's filling.
//  - A length is discobiscuits.net's own duration for the track. Only where it gives none does the
//    relisten tape's length stand in, and a row ranked on one carries relisten: true to say so.
//  - A debut is the first setlist the archive holds for a song. Setlists are missing, almost all
//    of them from 1995 to 1998, so the earliest debuts are first known ones.
(function () {
  // Titles the archive uses for open playing rather than for a song.
  const VEHICLE = /\bJam\b|Drum|^unknown$|Medley|Soundcheck|Countdown|Improv/i;
  const SETS_FOR_COMPLETE = 2;

  HUB.makeRecords = function makeRecords(D, d) {
    const memo = new Map();
    const once = (key, fn) => () => { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };
    const rows = (list) => Object.freeze(list.map((r) => Object.freeze(r)));
    const vehicle = (song) => VEHICLE.test(D.songs[song].title);
    const byShow = (a, b) => a.show.i - b.show.i;

    // Countable nights the archive has a setlist for: the pool every show board ranks.
    const nights = once('nights', () => Object.freeze(d.countable().filter((s) => s.tracks.length)));
    const setsIn = (s) => new Set(s.tracks.map((t) => t.set)).size;

    // Every unbroken segue chain of two songs or more, in the order they were played, from its first song to its last.
    const songsIn = (show, from, to) => show.tracks.slice(from, to + 1).filter((t) => d.isSong(t.song));
    function chainAt(show, songs) {
      const from = songs[0].k, to = songs[songs.length - 1].k, run = show.tracks.slice(from, to + 1);
      return { show, from, to, n: songs.length, set: run[0].set,
        secs: run.reduce((a, t) => a + t.secs, 0), whole: run.every((t) => t.secs > 0),
        relisten: run.filter((t) => t.relisten).length };
    }
    const chains = once('chains', () => {
      const out = [];
      for (const s of d.setlists()) {
        let from = 0;
        for (let k = 0; k < s.tracks.length; k++) {
          if (d.segueAt(s, k)) continue;
          const songs = songsIn(s, from, k);
          if (songs.length > 1) out.push(chainAt(s, songs));
          from = k + 1;
        }
      }
      return rows(out);
    });

    const runsBySongs = once('runs-songs', () => Object.freeze([...chains()].sort((a, b) => b.n - a.n || byShow(a, b))));
    const runsByClock = once('runs-clock', () => Object.freeze(chains().filter((c) => c.whole).sort((a, b) => b.secs - a.secs || byShow(a, b))));
    function longestRuns(byClock) { return byClock ? runsByClock() : runsBySongs(); }

    // Strict sandwiches: A > B > A, both steps a segue, B a different song.
    const strict = once('strict', () => {
      const out = [];
      for (const s of d.setlists()) {
        for (let k = 0; k + 2 < s.tracks.length; k++) {
          const [a, b, c] = [s.tracks[k], s.tracks[k + 1], s.tracks[k + 2]];
          if (a.song !== c.song || a.song === b.song || !d.isSong(a.song) || !d.isSong(b.song)) continue;
          if (!d.segueAt(s, k) || !d.segueAt(s, k + 1)) continue;
          out.push({ show: s, k, bread: a.song, filling: b.song });
        }
      }
      return rows(out);
    });
    const pairKey = (x) => x.bread * 1024 + x.filling;
    const pairings = once('pairings', () => {
      const m = new Map();
      for (const x of strict()) m.set(pairKey(x), (m.get(pairKey(x)) || 0) + 1);
      return m;
    });
    // The pairings the band played once and never came back to, the newest night first.
    const rarestSandwiches = once('rarest', () => {
      const seen = pairings();
      return Object.freeze(strict().filter((x) => !vehicle(x.bread) && seen.get(pairKey(x)) === 1)
        .sort((a, b) => byShow(b, a) || b.k - a.k));
    });

    // The same song twice inside one unbroken chain, ranked by the songs it wrapped round. One
    // chain can hold several, nested inside each other, and each nesting is its own row.
    const biggestSandwiches = once('biggest', () => {
      const out = [];
      for (const c of chains()) {
        const seen = new Map();
        for (let k = c.from; k <= c.to; k++) {
          const song = c.show.tracks[k].song;
          const fill = seen.has(song) && !vehicle(song) ? songsIn(c.show, seen.get(song) + 1, k - 1).length : 0;
          if (fill) out.push({ show: c.show, from: seen.get(song), to: k, bread: song, fill, set: c.set });
          seen.set(song, k);
        }
      }
      return rows(out.sort((a, b) => b.fill - a.fill || byShow(a, b)));
    });

    // Each song's own longest take on tape. Jam vehicles are left off: they are a night's open
    // playing, not versions of a song to compare.
    const longestVersions = once('versions', () => rows([...d.takes()]
      .filter(([song]) => !vehicle(song))
      .map(([song, list]) => ({ song, show: list[0].show, k: list[0].k, secs: list[0].secs, relisten: list[0].relisten,
        allTimer: list[0].show.tracks[list[0].k].allTimer }))
      .sort((a, b) => b.secs - a.secs || byShow(a, b))));

    const allTakes = once('takes-all', () => {
      const out = [];
      for (const [song, list] of d.takes()) {
        for (const t of list) out.push({ song, show: t.show, k: t.k, secs: t.secs, relisten: t.relisten, allTimer: t.show.tracks[t.k].allTimer });
      }
      return rows(out.sort((a, b) => b.secs - a.secs || byShow(a, b)));
    });
    const songTakes = once('takes-songs', () => Object.freeze(allTakes().filter((t) => !vehicle(t.song))));
    // The takes discobiscuits.net marks as all-timers, jams and all: the chart is the band's, not ours.
    const allTimerTakes = once('takes-all-timers', () => Object.freeze(allTakes().filter((t) => t.allTimer)));
    // which: 0 (or false) every take, 1 (or true) songs only, 2 the all-timers.
    function longestTakes(which) { return which === 2 ? allTimerTakes() : which ? songTakes() : allTakes(); }

    // Only a night whose every line has a length, a drum jam's included, can be timed against another night.
    const longestNights = once('longest-nights', () => Object.freeze(nights()
      .filter((s) => s.timed === s.tracks.length).sort((a, b) => b.secs - a.secs || a.i - b.i)));
    const songs = (s) => d.songsOf(s).length;
    const mostSongs = once('most-songs', () => Object.freeze([...nights()].sort((a, b) => songs(b) - songs(a) || a.i - b.i)));
    const complete = once('complete', () => Object.freeze(nights().filter((s) => setsIn(s) >= SETS_FOR_COMPLETE)));
    const fewestSongs = once('fewest-songs', () => Object.freeze([...complete()].sort((a, b) => songs(a) - songs(b) || a.i - b.i)));

    // The first night in a list of setlists that holds each song, and where in that night it sits.
    function firstIn(shows) {
      const m = new Map();
      for (const s of shows) for (const t of s.tracks) if (!m.has(t.song)) m.set(t.song, Object.freeze({ show: s, k: t.k }));
      return m;
    }
    const firstPlays = once('first-plays', () => firstIn(d.setlists()));
    const firstCounted = once('first-counted', () => firstIn(nights()));
    const debutNights = once('debut-nights', () => {
      const m = new Map();
      for (const [song, at] of firstPlays()) {
        if (vehicle(song)) continue;
        if (!m.has(at.show.i)) m.set(at.show.i, { show: at.show, songs: [] });
        m.get(at.show.i).songs.push(song);
      }
      const order = (s, song) => s.tracks.findIndex((t) => t.song === song);
      const out = [...m.values()].map((x) => {
        const songs = [...x.songs].sort((a, b) => order(x.show, a) - order(x.show, b));
        return { show: x.show, songs: Object.freeze(songs), k: order(x.show, songs[0]) };
      });
      return rows(out.sort((a, b) => b.songs.length - a.songs.length || byShow(a, b)));
    });

    // A song the band played at one counted show only. The count is the exported play count, so the
    // board agrees with every other place on the page that counts plays, and the row opens the
    // countable show that play was.
    const oneOffs = once('one-offs', () => {
      const out = [];
      for (const song of D.songs) {
        const at = song.timesPlayed === 1 && !vehicle(song.i) ? firstCounted().get(song.i) : null;
        if (at) out.push({ song: song.i, show: at.show, k: at.k });
      }
      return rows(out.sort((a, b) => byShow(b, a) || a.k - b.k));
    });

    // The figures the boards quote about themselves.
    const counts = once('counts', () => Object.freeze({
      sandwiches: strict().length,
      sandwichShows: new Set(strict().map((x) => x.show.i)).size,
      pairings: pairings().size,
      pairingsOnce: rarestSandwiches().length,
      nested: biggestSandwiches().length,
      nights: nights().length,
      timedNights: longestNights().length,
      complete: complete().length,
      versions: longestVersions().length,
      songs: d.totals().songs,
      oneOffs: oneOffs().length,
      timedRuns: runsByClock().length,
    }));

    return Object.freeze({ longestVersions, longestTakes, longestNights, mostSongs, fewestSongs, longestRuns,
      biggestSandwiches, rarestSandwiches, debutNights, oneOffs, counts, chains, isVehicle: vehicle });
  };
})();
