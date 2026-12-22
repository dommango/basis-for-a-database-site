// The runs Tonight's Five is played on, and what a song is worth on each. The Ardmore run keeps its Sixer Card
// prices (sixer-card-prices.js). The runs after it price a song by its chance of being played on any one night:
// half a point over the chance, from 2 for a likely song to 20 for a long shot, so a safe five and a wild one
// earn about the same over time.
//
// The chance is a logistic model of how often a song has been played lately and how long since its last play: the
// band seldom repeats a song within a few shows and favors one a week or two gone. WEIGHTS were fitted on the 512
// setlists from 2017 to 20 December 2026, each run's songs priced as they stood at its first night. Tried on the
// 82 shows from 30 October 2025, refitted each month on what came before, its five likeliest had 0.83 songs a night
// played against 0.71 for the old prices' five.
//
// A run is priced once, so a pick is worth the same whenever it was made: from the archive's setlists before the
// first of these runs, then those of the run it follows, which the game server sends (`prior`). The runs
// themselves must match server/game/run.js (tests/five-runs.test.mjs holds the two to each other).
(function () {
  const NEW_RUNS = [
    { id: 'portland-2026', title: 'Portland New Year’s run', short: 'Portland', venue: 'Revolution Hall', zone: 'America/Los_Angeles',
      nights: ['2026-12-31', '2027-01-01', '2027-01-02'],
      starts: ['2027-01-01T04:00:00Z', '2027-01-02T04:00:00Z', '2027-01-03T04:00:00Z'],
      locksAt: '2027-01-01T04:00:00Z', openAll: true, opensAt: '2026-12-21T17:00:00Z', at: ['in Portland'], place: 'at Revolution Hall' },
    { id: 'colorado-2027', title: 'Colorado run', short: 'Colorado', venue: 'Aspen, Beaver Creek and Denver', zone: 'America/Denver',
      nights: ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09'],
      starts: ['2027-01-06T03:00:00Z', '2027-01-07T02:00:00Z', '2027-01-08T03:00:00Z', '2027-01-09T03:00:00Z', '2027-01-10T03:00:00Z'],
      locksAt: '2027-01-06T03:00:00Z', openAll: true, opensAt: '2027-01-04T17:00:00Z', after: 'portland-2026',
      at: ['in Aspen', 'in Beaver Creek', 'in Denver', 'in Denver', 'in Denver'], place: 'in Aspen, Beaver Creek and Denver' },
  ];
  const BASE_BEFORE = NEW_RUNS[0].nights[0];

  const WINDOW = 60, OFFER_MIN = 5;      // the songs on offer: as on the Sixer Card
  const HALF_LIVES = [8, 30, 120];       // setlists
  const GAPS = [0, 1, 2, 4, 7, 12, 20, 35, 50, 100];   // setlists since the last play: the top of each band
  const WEIGHTS = { base: 1.7395, recent: [0.7155, 0.6306, 0.1434], life: -0.0838,
    gap: [-2.1673, -1.7042, -1.2728, -0.8022, -0.3981, -0.1657, 0, 0.2691, 0.6373, 1.2684, 0.5029] };
  const POINTS = Object.freeze({ least: 2, most: 20 });
  const TIERS = Object.freeze([
    Object.freeze({ id: 'likely', max: 3, label: '2–3 · likely', name: 'likely songs', one: 'likely song' }),
    Object.freeze({ id: 'maybe', max: 6, label: '4–6 · maybes', name: 'maybes', one: 'maybe' }),
    Object.freeze({ id: 'reach', max: 12, label: '7–12 · reaches', name: 'reaches', one: 'reach' }),
    Object.freeze({ id: 'long', max: POINTS.most, label: '13–20 · long shots', name: 'long shots', one: 'long shot' }),
  ]);

  const pointsFor = (chance) => Math.max(POINTS.least, Math.min(POINTS.most, Math.round(0.5 / chance)));
  const chanceWords = (p) => (p < 0.01 ? 'under 1%' : `${Math.round(p * 100)}%`);

  // plays: the setlists that had the song, counted from 0; n: how many setlists there are.
  function chance(plays, n) {
    const gap = n - 1 - plays[plays.length - 1], band = GAPS.findIndex((top) => gap <= top);
    const recent = HALF_LIVES.map((h) => {
      const keep = 0.5 ** (1 / h);
      return plays.reduce((a, at) => a + keep ** (n - 1 - at), 0) / ((1 - keep ** n) / (1 - keep));
    });
    const z = WEIGHTS.base + recent.reduce((a, r, k) => a + WEIGHTS.recent[k] * Math.log(r + 0.002), 0)
      + WEIGHTS.life * Math.log(plays.length / n + 0.0005) + WEIGHTS.gap[band < 0 ? GAPS.length : band];
    return Math.min(0.95, Math.max(0.0005, 1 / (1 + Math.exp(-z))));
  }

  // nights: the setlists in date order, each a list of song indexes. The rows are the shape priceList gives.
  function priced(nights, songs, isVehicle) {
    const n = nights.length, plays = new Map();
    nights.forEach((night, at) => { for (const song of new Set(night)) plays.set(song, [...(plays.get(song) || []), at]); });
    const rows = [...plays].filter(([song]) => !isVehicle(song)).map(([song, at]) => {
      const rate = chance(at, n), points = pointsFor(rate);
      return Object.freeze({ song, title: songs[song].title, points, tier: TIERS.find((t) => points <= t.max).id, rate, chance: `${chanceWords(rate)} a night`,
        recent: at.filter((k) => k >= n - WINDOW).length, gap: n - 1 - at[at.length - 1], plays: at.length });
    }).filter((r) => r.recent > 0 || r.plays >= OFFER_MIN)
      .sort((a, b) => a.points - b.points || b.rate - a.rate || b.plays - a.plays || a.title.localeCompare(b.title));
    return Object.freeze({ rows: Object.freeze(rows), byTitle: new Map(rows.map((r) => [r.title, r])), window: Math.min(WINDOW, n), tiers: TIERS });
  }

  function list() {
    const S = HUB.sixer;
    return [{ ...S.RUN, short: 'Ardmore', zone: 'America/New_York', at: ['at Ardmore'] }, ...NEW_RUNS];
  }
  // A run with its own words for its times (sixer-card-prices.js), and what it says of where night i is.
  const dressed = (run) => Object.freeze({ ...run, ...HUB.sixer.wordsFor(run), where: (i) => run.at[Math.min(i, run.at.length - 1)] });
  function byId(id) {
    const run = list().find((r) => r.id === id);
    return run ? dressed(run) : null;
  }
  // The run on now by the clock alone, for a page the game server hasn't answered.
  const current = (now = Date.now()) => dressed(list().filter((r) => !r.opensAt || now >= Date.parse(r.opensAt)).pop());

  // What songs are worth on a run. prior: the setlists of the run it follows, as the server sends them.
  function prices(run, ctx, prior = []) {
    if (!run.openAll) return HUB.sixer.prices(ctx);
    const { songs } = ctx.data, index = new Map(songs.map((s, i) => [s.title, i]));
    const before = ctx.derived.countable().filter((s) => s.tracks.length && s.date < BASE_BEFORE).map((s) => s.tracks.map((t) => t.song));
    const after = prior.map((n) => [...n.sets.flat(), ...n.encore].map((t) => index.get(t)).filter((x) => x !== undefined));
    return priced([...before, ...after], songs, ctx.derived.records.isVehicle);
  }

  HUB.fiveRuns = Object.freeze({ list, byId, current, prices, pointsFor, TIERS, POINTS });
})();
