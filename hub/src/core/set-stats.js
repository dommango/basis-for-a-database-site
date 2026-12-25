// Where a song sits in a show, and what a typical night of one year looked like. Both read only
// counted setlists: a night with no setlist says nothing about openers, so it is left out of every
// count here rather than counted as a night the song didn't open. A sample too thin to read gives
// back no answer at all instead of a guess.
// Sets 0-3 are the main sets, each with an opener and a closer; sets 4-5 are the encores.
(function () {
  const MAIN_SETS = [0, 1, 2, 3];
  const ENCORE_SETS = [4, 5];
  const SONG_MIN = 10;   // the fewest counted setlists a song needs before its positions are read
  const YEAR_MIN = 10;   // the fewest counted setlists a year needs before it has a typical night
  const SLOT_MIN = 3;    // the fewest nights one song must hold a slot to be called its regular
  const TIE_MAX = 2;     // more songs than this tied for a slot means it has no regular

  // Each set of one setlist: its first and last song, and the distinct songs in it. songs: the show's tracks that are songs.
  function setsOf(songs) {
    const sets = new Map();
    for (const t of songs) {
      const row = sets.get(t.set);
      if (row) { row.last = t; row.songs.add(t.song); } else sets.set(t.set, { first: t, last: t, songs: new Set([t.song]) });
    }
    return sets;
  }

  // The song or songs that held a slot most often, or none when no song held it SLOT_MIN times
  // or too many share the lead.
  function leaders(count) {
    const top = Math.max(0, ...count.values());
    const songs = [...count].filter(([, n]) => n === top).map(([song]) => song).sort((a, b) => a - b);
    return top < SLOT_MIN || songs.length > TIE_MAX ? { songs: [], n: top } : { songs, n: top };
  }

  HUB.makeSetStats = function makeSetStats(D, songsOf, isVehicle) {
    const pool = D.shows.filter((s) => s.countable && s.tracks.length);
    const sets = new Map(pool.map((s) => [s.i, setsOf(songsOf(s))]));
    let positions = null;

    // Per song: how many counted setlists carry it, and how often it opened or closed each main
    // set or was played in each encore.
    function buildPositions() {
      const m = new Map();
      const row = (song) => {
        if (!m.has(song)) m.set(song, { nights: 0, opens: [0, 0, 0, 0], closes: [0, 0, 0, 0], encores: [0, 0] });
        return m.get(song);
      };
      for (const s of pool) {
        for (const song of new Set(songsOf(s).map((t) => t.song))) row(song).nights++;
        for (const [set, x] of sets.get(s.i)) {
          if (set < 4) { row(x.first.song).opens[set]++; row(x.last.song).closes[set]++; }
          else for (const song of x.songs) row(song).encores[set - 4]++;
        }
      }
      return m;
    }

    // Where one song sits in a show; marked thin when too few counted setlists carry it to say.
    function setPositions(song) {
      positions = positions || buildPositions();
      const p = positions.get(song);
      return p && p.nights >= SONG_MIN ? p : { nights: p ? p.nights : 0, thin: true };
    }

    // A typical night of one year: for every set that most of the year's setlists have, the song
    // that most often opened and closed it, and the song most often in the encore.
    function typicalSetlist(year) {
      const nights = pool.filter((s) => s.year === year);
      if (nights.length < YEAR_MIN) return { year, nights: nights.length, thin: true };
      const slots = [];
      for (const set of [...MAIN_SETS, ENCORE_SETS[0]]) {
        const had = nights.filter((s) => sets.get(s.i).has(set));
        if (had.length * 2 < nights.length) continue;
        const count = (pick) => {
          const c = new Map();
          for (const s of had) for (const song of pick(sets.get(s.i).get(set))) if (!isVehicle(song)) c.set(song, (c.get(song) || 0) + 1);
          return c;
        };
        if (set < 4) {
          slots.push({ set, role: 'opens', ...leaders(count((x) => [x.first.song])) });
          slots.push({ set, role: 'closes', ...leaders(count((x) => [x.last.song])) });
        } else slots.push({ set, role: 'encore', ...leaders(count((x) => x.songs)) });
      }
      const held = (s, slot) => {
        const x = sets.get(s.i).get(slot.set);
        if (!x || !slot.songs.length) return false;
        if (slot.role === 'encore') return slot.songs.some((song) => x.songs.has(song));
        return slot.songs.includes((slot.role === 'opens' ? x.first : x.last).song);
      };
      const scored = nights.map((s) => ({ show: s, matched: slots.filter((slot) => held(s, slot)).length }));
      const closest = scored.reduce((a, b) => (b.matched > a.matched ? b : a));
      return { year, nights: nights.length, slots, slotMin: SLOT_MIN, closest: closest.matched ? closest : null };
    }

    return Object.freeze({ setPositions, typicalSetlist, MAIN_SETS, ENCORE_SETS, SONG_MIN, YEAR_MIN });
  };
})();
