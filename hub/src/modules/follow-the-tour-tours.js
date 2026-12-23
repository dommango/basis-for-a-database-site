// The tours Follow the Tour can follow one at a time: runs of eight or more shows with no more
// than four days from one show to the next. The archive names no tours, so a tour is its dates.
//
// A tour is found among every counted show, so its show count includes a night the gazetteer
// could not place; what the map steps through is its placed stops, which sit side by side on the
// line because nothing else was played between them. Nothing in this file draws anything.
(function () {
  const MIN_SHOWS = 8;       // the shortest run that counts as a tour
  const MAX_GAP = 4;         // the most days from one show to the next inside a tour
  const ABROAD = { MEX: 'Mexico', DOM: 'the Dominican Republic', JAM: 'Jamaica', NLD: 'the Netherlands', ISL: 'Iceland', GBR: 'the UK',
    JPN: 'Japan', DEU: 'Germany', DNK: 'Denmark', SWE: 'Sweden' };

  const day = (s) => Date.parse(s.date + 'T00:00:00Z') / 864e5;

  // Every run of shows with no gap over MAX_GAP days, in date order.
  function runsOf(shows) {
    const out = [];
    let cur = [];
    for (const s of shows) {
      if (cur.length && day(s) - day(cur[cur.length - 1]) > MAX_GAP) { out.push(cur); cur = []; }
      cur.push(s);
    }
    if (cur.length) out.push(cur);
    return out;
  }

  // The tours among some shows in date order, each a list of its shows.
  HUB.toursOf = (shows) => runsOf(shows).filter((run) => run.length >= MIN_SHOWS);

  // Where a tour went, for its card: "27 states", or the countries of a tour abroad.
  function where(tour) {
    const parts = [...(tour.states ? [`${tour.states} ${tour.states === 1 ? 'state' : 'states'}`] : []), ...tour.abroad];
    return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  }

  HUB.tourLegs = function tourLegs(ctx, story) {
    const { TILES, placeKey } = HUB.dotLayouts;
    const lineOf = new Map();
    story.flat.forEach((stop, g) => { if (stop) lineOf.set(stop.show.i, g); });
    const all = HUB.toursOf(ctx.derived.countable()).map((shows) => {
      const keys = [...new Set(shows.map(placeKey))];
      const placed = shows.map((s) => lineOf.get(s.i)).filter((g) => g != null);
      return Object.freeze({
        shows, first: placed.length ? placed[0] : -1, last: placed.length ? placed[placed.length - 1] : -1,
        states: keys.filter((k) => TILES[k]).length, abroad: keys.filter((k) => !TILES[k] && k !== '?').map((k) => ABROAD[k] || k),
        days: day(shows[shows.length - 1]) - day(shows[0]) + 1,
        from: shows[0].date, to: shows[shows.length - 1].date,
      });
    }).filter((t) => t.first >= 0);
    // The picker's list, every tour: the longest first, a tie going to the earlier tour.
    const listed = all.slice().sort((a, b) => b.shows.length - a.shows.length || (a.from < b.from ? -1 : 1));
    return Object.freeze({ listed, longest: listed[0] || null, where });
  };

  // The totals of a tour after its stop `g` of the line: what Follow the Tour's top corner reads
  // while one tour is picked, in place of the whole career's.
  HUB.tourLegTally = function tourLegTally(story, tour, g) {
    const stops = story.flat.slice(tour.first, Math.max(tour.first, g + 1)).filter(Boolean);
    const towns = new Set(), states = new Set(), countries = new Set();
    for (const stop of stops) {
      const t = story.towns[stop.town];
      towns.add(stop.town);
      countries.add(t.country);
      if (HUB.dotLayouts.TILES[t.place] && !['DC', 'BC', 'ON'].includes(t.place)) states.add(t.place);
    }
    return { shows: g < tour.first ? 0 : stops.length, towns: towns.size, states: states.size, countries: countries.size,
      miles: g < tour.first ? 0 : story.miles({ stops }) };
  };
  HUB.tourLegs.MIN_SHOWS = MIN_SHOWS;
  HUB.tourLegs.MAX_GAP = MAX_GAP;
})();
