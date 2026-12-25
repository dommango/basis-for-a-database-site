// The chance that a song still to come gets its first time with Marlon in the nights ahead, read off the setlists
// alone. It walks his shows in order, each night seeing only the nights before it. Songs fall in two piles:
//  - In rotation, played in the ROTATION setlists before he joined: base × slip × pace. base is how much the band was
//    playing it, recent plays counting more; slip lowers it for every chance it has had and not taken; pace is how
//    fast first times have been arriving lately against how fast base and slip would have had them arrive.
//  - Shelved, not played in those: how often a song played that many times and gone that long came back, SHELVED
//    being fitted on the 700 setlists before he joined.
// The settings were picked on Allen's first 150 shows and tried on Marlon's first 82: songs given about 26% over
// three shows came 23% of the time.
(function () {
  const ROTATION = 100, HALF_LIFE = 20;   // setlists
  const SLIP = 4, PACE_KEEP = 0.5 ** (1 / 5), TOP = 0.6;
  const SHELVED = Object.freeze({ base: -1.16875598, plays: 0.59992569, gap: -1.21208737 });

  // at: the setlists that had the song, counted from 0; n: how many there are. 1 for a song played every night.
  function rate(at, n) {
    const keep = 0.5 ** (1 / HALF_LIFE);
    return at.reduce((sum, k) => sum + keep ** (n - 1 - k), 0) / ((1 - keep ** n) / (1 - keep));
  }
  const shelved = (plays, gap) => 1 / (1 + Math.exp(-(SHELVED.base + SHELVED.plays * Math.log(plays) + SHELVED.gap * Math.log(Math.max(ROTATION, gap)))));

  // A song's pile, and a rotation song's base, are fixed as of when Marlon joined: a later play with a guest on drums
  // does not raise that base. `all` is every setlist that had the song, before and since; only a shelved song's chance reads it.
  function entry(all, joined) {
    const before = all.filter((k) => k < joined);
    return { all, base: rate(before, joined), turning: before.at(-1) >= joined - ROTATION, had: 0, none: 1 };
  }
  function shelvedAt(all, at) {
    const before = all.filter((k) => k < at);
    return shelved(before.length, at - 1 - before.at(-1));
  }

  // past: { joined, next, plays, shows, came } from in-the-band-facts.js. Returns a Map of each song still out to its
  // chance of coming in the next `ahead` nights.
  function chances({ joined, next, plays, shows, came }, ahead) {
    const songs = new Map([...plays].map(([song, all]) => [song, entry(all, joined)]));
    let arrived = 0, expected = 0;
    // One night at setlist `at`: every song's chance on it, and what the rotation pile's bases and slips add up to.
    function night(at) {
      const pace = (arrived + 1) / (expected + 1);
      let sum = 0;
      for (const s of songs.values()) {
        const raw = s.turning ? s.base * SLIP / (SLIP + s.had) : 0;
        sum += raw;
        s.tonight = Math.min(TOP, s.turning ? pace * raw : shelvedAt(s.all, at));
      }
      for (const s of songs.values()) s.had += s.tonight;
      return sum;
    }
    shows.forEach((at, n) => {
      const sum = night(at), hits = came[n].filter((song) => songs.has(song));
      arrived = arrived * PACE_KEEP + hits.filter((song) => songs.get(song).turning).length;
      expected = expected * PACE_KEEP + sum;
      hits.forEach((song) => songs.delete(song));
    });
    for (let n = 0; n < ahead; n++) {
      night(next + n);
      for (const s of songs.values()) s.none *= 1 - s.tonight;
    }
    return new Map([...songs].map(([song, s]) => [song, 1 - s.none]));
  }

  // The nights the chance is for: those left of the first run with any, else the next show. A night is over once the
  // archive has its setlist (last: the latest one's date) or, while that is awaited, OVER after its start.
  const OVER = 6 * 36e5;
  function ahead(runs, last, now = Date.now()) {
    const left = (run) => run.nights.filter((date, i) => date > last && now < Date.parse(run.starts[i]) + OVER);
    const run = runs.find((r) => left(r).length);
    if (!run) return Object.freeze({ nights: 1, words: 'at the next show' });
    const nights = left(run), from = nights[0], to = nights.at(-1);
    return Object.freeze({ nights: nights.length, words: from === to ? `on the last night of the ${run.short} run, ${to}` : `on the ${run.short} run, ${from} to ${to}` });
  }

  // The songs still to come with their chances, the likeliest first.
  function ranked(facts, nights) {
    const by = chances(facts.past, nights);
    return Object.freeze(facts.waiting.map((r) => Object.freeze({ ...r, chance: by.get(r.song) }))
      .sort((a, b) => b.chance - a.chance || a.title.localeCompare(b.title)));
  }

  HUB.bandChance = Object.freeze({ ahead, ranked, words: (chance) => `1 in ${HUB.fmt(Math.round(1 / chance))}` });
})();
