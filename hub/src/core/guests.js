// Guests: the musicians discobiscuits.net credits as sitting in, read from each show's sitIns.
// A guest's turn on one song is a credit; a guest the source names for the whole night, with no
// song given, counts the night but no credit, because nobody wrote down which songs they were on.
// A player who filled a gap in the band inside a marked stretch (core/lineup.js's fillIns: Michetti
// and Hamilton in the Mega-Biscuits) was in the lineup, not sitting in, so those nights stay out of
// the tally; their other nights count as usual. The show's own sitIns keep them either way.
(function () {
  const firstOf = (a, b) => (b.show.i < a.show.i ? b : a);
  const filledIn = (sit, show) => HUB.lineup.stretches.some((s) => s.fillIns
    && s.fillIns.includes(sit.guest.name) && s.first <= show.date && s.last >= show.date);

  // shows: every show in date order, each with its sitIns. isSong(song index): a turn on a drum jam is no credit.
  HUB.makeGuests = function makeGuests(shows, isSong) {
    const sitting = (show) => show.sitIns.filter((sit) => !filledIn(sit, show));
    const nights = Object.freeze(shows.filter((s) => sitting(s).length));
    const byGuest = new Map(), bySong = new Map();
    for (const show of nights) {
      for (const sit of sitting(show)) {
        if (!byGuest.has(sit.guest)) byGuest.set(sit.guest, []);
        byGuest.get(sit.guest).push({ show, sit });
        for (const k of sit.ks) {
          const song = show.tracks[k].song;
          if (!isSong(song)) continue;
          if (!bySong.has(song)) bySong.set(song, []);
          bySong.get(song).push({ show, guest: sit.guest });
        }
      }
    }

    const players = Object.freeze([...byGuest].map(([guest, turns]) => player(guest, turns, isSong))
      .sort((a, b) => b.nights.length - a.nights.length || b.credits - a.credits || a.first.i - b.first.i));

    const songs = Object.freeze([...bySong].map(([song, turns]) => Object.freeze({
      song, credits: turns.length, guests: new Set(turns.map((t) => t.guest)).size,
      first: turns.reduce(firstOf),
    })).sort((a, b) => b.credits - a.credits || b.guests - a.guests || a.first.show.i - b.first.show.i));

    const crowd = (s) => new Set(sitting(s).map((x) => x.guest)).size;
    const busiest = nights.reduce((a, s) => (!a || crowd(s) > crowd(a) ? s : a), null);
    const credits = players.reduce((a, p) => a + p.credits, 0);

    return Object.freeze({ players, nights, songs, busiest, crowd, credits, sitIns: sitting,
      playerOf: (guest) => players.find((p) => p.guest === guest) || null });
  };

  // One guest's record: the nights they sat in (a night once, however many songs), the songs they
  // were on and how often, what they played, and their first and last nights.
  function player(guest, turns, isSong) {
    const nights = new Map();
    for (const { show, sit } of turns) {
      if (!nights.has(show)) nights.set(show, { show, plays: [], ks: [] });
      const n = nights.get(show);
      if (sit.plays && !n.plays.includes(sit.plays)) n.plays.push(sit.plays);
      n.ks.push(...sit.ks);
    }
    const list = Object.freeze([...nights.values()].map((n) => Object.freeze({ show: n.show,
      plays: Object.freeze(n.plays), ks: Object.freeze([...new Set(n.ks)].sort((a, b) => a - b)) })));
    const songs = new Map();
    for (const song of list.flatMap((n) => n.ks.map((k) => n.show.tracks[k].song)).filter(isSong)) songs.set(song, (songs.get(song) || 0) + 1);
    const plays = [...new Set(list.flatMap((n) => n.plays.flatMap((p) => p.split(/,\s*/))))].filter(Boolean);
    return Object.freeze({ guest, name: guest.name, nights: list,
      credits: [...songs.values()].reduce((a, n) => a + n, 0),
      whole: list.filter((n) => !n.ks.length).length,
      songs: Object.freeze([...songs].sort((a, b) => b[1] - a[1] || a[0] - b[0])),
      plays: Object.freeze(plays), first: list[0].show, last: list[list.length - 1].show });
  }
})();
