// What It's Good to Have You in the Band counts: every show with Marlon Lewis on drums, each song's first time
// with him, and the songs played before him and not yet with him.
//  - A show is his by its own lineup, or by its era on a night the source names no drummer.
//  - A song counts on a night unless a guest drummer is credited on every take of it. One he drummed on is enough.
//  - Jams and placeholders are not songs here (records.js, isVehicle).
//  - Waits and shows since are counted in setlists, as every gap on the site is.
(function () {
  const OFF = 10;       // a break of more days than this between shows ends a tour
  const DRUMS = /\bdrums\b/;
  const RANK = Object.freeze({ first: 0, bust: 1, debut: 2 });
  const daysFrom = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

  function drummed(show, name) {
    const named = (show.lineup || []).filter((m) => DRUMS.test(m.plays));
    return named.length ? named.some((m) => m.name === name) : HUB.eraOf(HUB.lineup.eras, show.date).drums === name;
  }
  // The guests on drums for a take, never the drummer of that name; a credit with no tracks is for the whole night.
  const guestsOn = (show, k, name) => show.sitIns.filter((s) => DRUMS.test(s.plays) && s.guest.name !== name && (!s.ks.length || s.ks.includes(k)));
  // The songs of a night, each once; with `name`, only those the drummer of that name is not known to have sat out.
  function songsOf(show, isSong, name = null) {
    return [...new Set(show.tracks.filter((t) => !name || !guestsOn(show, t.k, name).length).map((t) => t.song))].filter(isSong);
  }
  // How many different songs a drummer had played after each of these shows.
  function climb(shows, songs) {
    const seen = new Set();
    return shows.map((s) => { songs(s).forEach((x) => seen.add(x)); return seen.size; });
  }
  const guestOf = (show, song, name) => show.tracks.filter((t) => t.song === song).flatMap((t) => guestsOn(show, t.k, name))[0]?.guest.name || null;

  // Each song's nights in order, over every setlist.
  function nightsBySong(setlists, isSong) {
    const nights = new Map();
    setlists.forEach((show, at) => {
      for (const song of songsOf(show, isSong)) nights.set(song, [...(nights.get(song) || []), { show, at }]);
    });
    return nights;
  }

  // One row a song, on the night of its first time with him: { song, show, n (his show, from 0), kind, last, away, guest }.
  // last is the band's play before it (null for the band's first time ever), guest who drummed that one if it was in his time.
  function firstTimes(shows, nights, songs, derived, name) {
    const seen = new Set();
    return shows.map((show, n) => Object.freeze(songs(show).filter((song) => !seen.has(song)).map((song) => {
      seen.add(song);
      const all = nights.get(song), last = all[all.findIndex((x) => x.show === show) - 1]?.show || null;
      const away = derived.bustOutsFor(show).get(song) || 0;
      return Object.freeze({ song, show, n, last, away, kind: !last ? 'debut' : away ? 'bust' : 'first',
        guest: last && last.date >= shows[0].date ? guestOf(last, song, name) : null });
    }).sort((a, b) => RANK[a.kind] - RANK[b.kind])));
  }

  // Every song played before him and not yet with him, the latest played first, then the most played, then by name.
  function stillToCome(D, setlists, nights, first, had) {
    const rows = [...nights].filter(([song, all]) => all[0].show.date < first.date && !had.has(song)).map(([song, all]) => {
      const { title, kind } = D.songs[song], last = all.at(-1);
      return Object.freeze({ song, title, kind, plays: all.length, first: all[0].show.date, last: last.show.date, since: setlists.length - 1 - last.at });
    });
    return Object.freeze(rows.sort((a, b) => a.since - b.since || b.plays - a.plays || a.title.localeCompare(b.title)));
  }

  // Null for an archive with no show of his.
  HUB.bandFacts = function bandFacts(D, derived) {
    const setlists = derived.setlists(), isSong = (song) => !derived.records.isVehicle(song);
    const [before, now] = HUB.lineup.eras.slice(-2);
    const shows = setlists.filter((s) => drummed(s, now.drums));
    if (!shows.length) return null;
    const songs = (s) => songsOf(s, isSong, now.drums), nights = nightsBySong(setlists, isSong);
    const firsts = firstTimes(shows, nights, songs, derived, now.drums), all = firsts.flat();
    const plays = new Map();
    for (const s of shows) for (const song of songs(s)) plays.set(song, (plays.get(song) || 0) + 1);
    const order = new Map(setlists.map((s, at) => [s, at])), joined = order.get(shows[0]);
    const allenShows = setlists.filter((s) => drummed(s, before.drums) && s.date >= before.first);
    return Object.freeze({
      shows, firsts, all, plays, songs,
      sofar: climb(shows, songs),
      starts: shows.map((s, n) => n === 0 || daysFrom(shows[n - 1].date, s.date) > OFF),
      debuts: all.filter((r) => r.kind === 'debut').length,
      busts: all.filter((r) => r.kind === 'bust').length,
      // The record the chances are read off (in-the-band-chance.js), in setlists counted from 0: his first show, the
      // next one to come, his shows, the songs that had their first time at each, and every play of the songs older than him.
      past: Object.freeze({ joined, next: setlists.length, shows: shows.map((s) => order.get(s)), came: firsts.map((rows) => rows.map((r) => r.song)),
        plays: new Map([...nights].map(([song, all]) => [song, all.map((x) => x.at)]).filter(([, at]) => at[0] < joined)) }),
      waiting: stillToCome(D, setlists, nights, shows[0], plays),
      allen: Object.freeze({ shows: allenShows, sofar: climb(allenShows, (s) => songsOf(s, isSong, before.drums)) }),
      // The steps of playback: one for each first time, and one for a night with none. lit: songs of that night so far.
      steps: Object.freeze(firsts.flatMap((rows, n) => (rows.length ? rows.map((row, k) => Object.freeze({ n, lit: k + 1, row })) : [Object.freeze({ n, lit: 0, row: null })]))),
    });
  };
  HUB.bandFacts.daysFrom = daysFrom;
})();
