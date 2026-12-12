// The tour as one story: every show in date order, the town it was in, and what it was the first of.
//
// Follow the Tour draws a growing picture, so everything it shows is a running total: how many
// shows, towns, states and countries by this night, how many miles between them as the crow flies, and which nights
// were a first. All of that is worked out here, once, from the shows themselves. Nothing in this
// file draws anything.
(function () {
  const BASE = HUB.tourMapBase;
  const EARTH_MILES = 3958.8;
  const NOT_STATES = ['DC', 'BC', 'ON'];           // tiles that are not one of the fifty states
  const WEST_COAST = ['CA', 'OR', 'WA'];
  const COUNTS = [500, 1000, 1500, 2000];          // show totals that get a callout
  // Only the names a callout needs: the countries, and the state the band started in.
  const COUNTRY = { US: 'the United States', CAN: 'Canada', MEX: 'Mexico', DOM: 'the Dominican Republic', JAM: 'Jamaica',
    NLD: 'the Netherlands', ISL: 'Iceland', GBR: 'the United Kingdom', JPN: 'Japan', DEU: 'Germany', DNK: 'Denmark', SWE: 'Sweden' };
  const STATE = { PA: 'Pennsylvania' };

  const rad = (d) => d * Math.PI / 180;

  // The great-circle distance between two venues, in miles.
  function hop(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // How far a year travelled: every hop between its placed stops, in date order.
  function miles(row) {
    let sum = 0;
    for (let i = 1; i < row.stops.length; i++) sum += hop(row.stops[i - 1].show.venue, row.stops[i].show.venue);
    return sum;
  }

  function country(show) {
    const key = HUB.dotLayouts.placeKey(show);
    if (key === 'BC' || key === 'ON') return 'CAN';
    return HUB.dotLayouts.TILES[key] ? 'US' : key;
  }

  // The map is a strip with the date line at both ends, so a town more than half the world east
  // of home is nearer going west: Japan is across the Pacific from Philadelphia, not across
  // Europe and Asia. Such a town is placed one whole map to the left, where the stage draws a
  // second copy of the world for it to stand on.
  const nearSide = (x, home) => (x - home > BASE.W / 2 ? x - BASE.W : x);
  const onMap = (x) => (x < 0 ? x + BASE.W : x);

  const where = (show) => [show.venue.name, show.venue.city, show.venue.state].filter(Boolean).join(', ');

  // Each year's shows in date order, each placed stop pointing at its town and saying whether it
  // was the first show there. A venue the gazetteer could not place has no stop; the year counts
  // it in `off`.
  function gather(ctx) {
    const rows = new Map(), towns = new Map();
    let played = 0;
    for (const show of ctx.derived.countable()) {
      played++;
      if (!rows.has(show.year)) rows.set(show.year, { year: show.year, stops: [], off: 0 });
      const row = rows.get(show.year);
      if (show.venue.lon == null) { row.off++; continue; }
      const key = show.venue.city + '|' + show.venue.state;
      const first = !towns.has(key);
      if (first) {
        const [mx, y] = BASE.project(show.venue.lon, show.venue.lat);
        const home = towns.size ? towns.values().next().value.x : mx;
        towns.set(key, { n: towns.size, name: show.venue.city, state: show.venue.state, place: HUB.dotLayouts.placeKey(show),
          country: country(show), x: nearSide(mx, home), y });
      }
      const town = towns.get(key);
      row.stops.push(Object.freeze({ show, x: town.x, y: town.y, town: town.n, played, first }));
    }
    return { years: [...rows.values()].sort((a, b) => a.year - b.year), towns: [...towns.values()] };
  }

  // Which outline to light for each town: its state, or its country when it has no state on the
  // map. A state's outline is the one most of its towns fall inside, so a harbour town the
  // simplified coast leaves in the water still lights its own state. The strongest claims are
  // settled first and an outline goes to one state only, so two Nevada towns on the California
  // line cannot outvote Las Vegas and hand Nevada's shows to California.
  function shapes(towns) {
    const votes = new Map();
    for (const t of towns) {
      if (!HUB.dotLayouts.TILES[t.place]) continue;
      const n = BASE.shapeAt('states', onMap(t.x), t.y);
      if (n < 0) continue;
      const key = t.place + ':' + n;
      votes.set(key, { place: t.place, n, count: (votes.get(key) ? votes.get(key).count : 0) + 1 });
    }
    const byState = new Map(), taken = new Set();
    for (const claim of [...votes.values()].sort((a, b) => b.count - a.count)) {
      if (byState.has(claim.place) || taken.has(claim.n)) continue;
      byState.set(claim.place, claim.n);
      taken.add(claim.n);
    }
    return towns.map((t) => {
      if (byState.has(t.place)) return 'states:' + byState.get(t.place);
      if (t.country === 'US') return null;
      const n = BASE.shapeAt('countries', onMap(t.x), t.y);
      return n < 0 ? null : 'countries:' + n;
    });
  }

  // Every stop of the tour in one line, which is what the jam's beats are handed out to. A year
  // the gazetteer could place nothing from still takes its turn, as one stop with nothing drawn.
  function lineUp(years) {
    const line = [];
    years.forEach((row, yi) => {
      if (!row.stops.length) line.push({ yi, at: -1 });
      else row.stops.forEach((_s, at) => line.push({ yi, at }));
    });
    return line;
  }

  // The running totals after each stop of the line, and the callout for each stop that is a first.
  function tell(flat, towns) {
    const totals = [], firsts = new Map();
    const seenTowns = new Set(), seenStates = new Set(), seenCountries = new Set();
    let road = 0, prev = null, played = 0, due = 0;
    const home = flat.find(Boolean);
    const homeTown = home ? towns[home.town] : null;
    let leftTown = false, leftState = false, west = false;
    flat.forEach((stop, g) => {
      if (stop) {
        const town = towns[stop.town];
        const call = (title) => { if (!firsts.has(g)) firsts.set(g, { title, sub: `${stop.show.date} · ${where(stop.show)}` }); };
        if (prev) road += hop(prev.show.venue, stop.show.venue);
        else call('The first show in the archive');
        // The strongest first wins a stop: a new country says more than a new state.
        if (!seenCountries.has(town.country) && seenCountries.size) call(`First show in ${COUNTRY[town.country] || town.name}`);
        if (!west && WEST_COAST.includes(town.place)) { west = true; call('First show in a West Coast state'); }
        if (!leftState && town.place !== homeTown.place) {
          leftState = leftTown = true;
          call(`First show outside ${STATE[homeTown.place] || homeTown.place}`);
        }
        if (!leftTown && town !== homeTown) { leftTown = true; call(`First show outside ${homeTown.name}`); }
        while (due < COUNTS.length && stop.played >= COUNTS[due]) { call(`${HUB.fmt(COUNTS[due])} shows played`); due++; }
        seenTowns.add(stop.town);
        seenCountries.add(town.country);
        if (HUB.dotLayouts.TILES[town.place] && !NOT_STATES.includes(town.place)) seenStates.add(town.place);
        played = stop.played;
        prev = stop;
      }
      totals.push({ shows: played, towns: seenTowns.size, states: seenStates.size, countries: seenCountries.size, miles: road });
    });
    return { totals, firsts };
  }

  // Each place's outline, worked out once per archive: the home tile and the States lens both shade by it.
  const outlineCache = new WeakMap();
  HUB.tourOutlines = function tourOutlines(ctx) {
    if (outlineCache.has(ctx.derived)) return outlineCache.get(ctx.derived);
    const { towns } = gather(ctx);
    const lit = shapes(towns), byPlace = new Map();
    towns.forEach((t, n) => { if (lit[n] && !byPlace.has(t.place)) byPlace.set(t.place, lit[n]); });
    outlineCache.set(ctx.derived, byPlace);
    return byPlace;
  };

  HUB.tourStory = function tourStory(ctx) {
    const { years, towns } = gather(ctx);
    const lit = shapes(towns);
    const line = lineUp(years);
    const flat = line.map((p) => (p.at < 0 ? null : years[p.yi].stops[p.at]));
    const { totals, firsts } = tell(flat, towns);
    const starts = years.map((_row, yi) => line.findIndex((p) => p.yi === yi));
    const ZERO = Object.freeze({ shows: 0, towns: 0, states: 0, countries: 0, miles: 0 });
    return Object.freeze({
      years, line, flat, firsts, starts,
      towns: towns.map((t, n) => Object.freeze({ ...t, shape: lit[n] })),
      // The totals once stop `g` of the line has been played; before the first stop, nothing.
      tally: (g) => (g < 0 ? ZERO : totals[Math.min(g, totals.length - 1)]),
      miles,
    });
  };
})();
