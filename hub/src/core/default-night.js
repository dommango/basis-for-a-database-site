// The night the site opens on when the reader has not picked one: one well-rated night a day, the same for everyone
// whose calendar reads that date. The home screen falls back to it on a date the band never played, and the views
// that need a show start on it.
//
// The pool is the counted nights with a setlist and MIN_VOTES votes or more that average MIN_AVG or better. As in
// Name That Jam, every night in it is scored by a hash of itself and the day, and the lowest wins, passing over the
// night that scored lowest the day before, so a night added to the archive moves only the days it wins and the days
// after them. An archive with no such night (a contributor's own, or the
// test fixture) opens on its best-rated one.
(function () {
  const MIN_VOTES = 20;
  const MIN_AVG = 4.5;
  const DAY_MS = 86400000;

  const voted = (derived) => derived.setlists().filter((s) => s.countable && s.votes >= MIN_VOTES);
  const pool = (derived) => voted(derived).filter((s) => s.avg >= MIN_AVG);

  // Whole days since 1970: of the reader's own calendar date, not UTC's, and of a night's.
  const dayOf = (now) => Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS;
  const nightOf = (s) => Date.parse(s.date + 'T00:00:00Z') / DAY_MS;

  function lowest(nights, day) {
    const score = (s) => HUB.hash01(nightOf(s), day);
    return nights.reduce((a, b) => (score(b) < score(a) ? b : a));
  }

  function pick(derived, now = new Date()) {
    const nights = pool(derived), day = dayOf(now);
    if (!nights.length) return voted(derived).reduce((a, b) => (b.avg > a.avg ? b : a));
    const before = lowest(nights, day - 1), rest = nights.filter((s) => s !== before);
    return lowest(rest.length ? rest : nights, day);
  }

  HUB.defaultNight = Object.freeze({ MIN_VOTES, MIN_AVG, pool, pick });
})();
