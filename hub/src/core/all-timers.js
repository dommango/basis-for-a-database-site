// All-timers: the tracks discobiscuits.net marks as all-timers, the band's own jam chart, read
// three ways. Which nights hold one, which rooms get them most often, and which night of the week.
// goose-index's method rules hold throughout:
//  - every reading stops at the frontier: the newest setlist with any all-timer marked. Setlists
//    after it have not been charted yet, and counting them would read them as quiet nights;
//  - only counted shows with a setlist are averaged. A night with no setlist says nothing about
//    its jams, and a radio, studio or VIP set is not a show;
//  - a room with fewer than ROOM_MIN such nights, or a weekday with fewer than DAY_MIN, is not
//    ranked at all, because one great night would top the list on its own.
(function () {
  const ROOM_MIN = 3;   // the fewest counted nights a room needs before its share is ranked
  const DAY_MIN = 30;   // the fewest counted nights a weekday needs before it is read
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekday = (s) => new Date(s.date + 'T00:00:00Z').getUTCDay();

  // setlists: every show with a setlist, in date order. countIn(show): its all-timers.
  HUB.makeAllTimers = function makeAllTimers(setlists, countIn) {
    const at = setlists.reduce((last, s, pos) => (countIn(s) ? pos : last), -1);
    const frontier = at < 0 ? null : setlists[at];
    const counted = Object.freeze(setlists.slice(0, at + 1).filter((s) => s.countable));
    const nights = Object.freeze(setlists.filter((s) => countIn(s)));
    const jams = counted.reduce((a, s) => a + countIn(s), 0);

    // The night a room or a weekday is best known by: the most all-timers, the earliest of a tie.
    const best = (shows) => shows.reduce((a, s) => (countIn(s) > countIn(a) ? s : a), shows[0]);
    const groups = (keyOf) => {
      const m = new Map();
      for (const s of counted) {
        const k = keyOf(s);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(s);
      }
      return m;
    };
    const tally = (shows) => ({ shows: shows.length, marked: shows.filter((s) => countIn(s)).length,
      jams: shows.reduce((a, s) => a + countIn(s), 0), best: best(shows) });

    const rooms = Object.freeze([...groups((s) => s.venue)]
      .filter(([, shows]) => shows.length >= ROOM_MIN)
      .map(([venue, shows]) => {
        const t = tally(shows);
        return Object.freeze({ venue, ...t, share: t.marked / t.shows });
      })
      .sort((a, b) => b.share - a.share || b.shows - a.shows || a.best.i - b.best.i));

    // Jams a night on each weekday against the week's own: all-timers per counted night, over the
    // same figure for every night of the week together. A weekday too thin to read is null.
    const mean = counted.length ? jams / counted.length : 0;
    const byDay = groups(weekday);
    const weekdays = Object.freeze(WEEKDAYS.map((name, d) => {
      const shows = byDay.get(d) || [];
      if (shows.length < DAY_MIN || !mean) return null;
      const t = tally(shows);
      return Object.freeze({ day: d, name, ...t, perNight: t.jams / t.shows, index: t.jams / t.shows / mean });
    }));
    const read = weekdays.filter(Boolean);
    const hottest = read.length ? read.reduce((a, b) => (b.index > a.index ? b : a)) : null;

    return Object.freeze({ frontier, counted, nights, jams, rooms, weekdays, mean, hottest });
  };
  HUB.makeAllTimers.ROOM_MIN = ROOM_MIN;
  HUB.makeAllTimers.DAY_MIN = DAY_MIN;
})();
