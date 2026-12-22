// The Sixer Card's run and its price list: what each song is worth if it is played during the run.
//
// Prices come from the counted setlists before the run's first night, so a later archive that
// already holds the run's own nights prices every song exactly as it stood at the lock:
//  - a song played on 12% or more of the last WINDOW setlists is a staple, worth 1 point;
//  - 6% or more, a regular, worth 2;
//  - less than that, but in the window, a rarity, worth 5;
//  - a song BUSTOUT_GAP setlists or more since its last play is a bust-out, worth 12.
// The songs on offer are those in the window plus every song played OFFER_MIN times or more; jams and
// placeholders are never songs to pick. The run itself must match server/game/run.js, which locks
// the cards and each night's Tonight's Five (tests/sixer-run.test.mjs holds the two to each other).
(function () {
  const RUN = Object.freeze({
    id: 'sixer-2026',
    title: 'Bisco Sixer ’26',
    venue: 'The Ardmore Music Hall',
    nights: Object.freeze(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18', '2026-12-19', '2026-12-20']),
    locksAt: '2026-12-15T00:00:00Z',
    lockWords: '7:00 pm Eastern on Monday 14 December',
    starts: Object.freeze(['2026-12-15T00:00:00Z', '2026-12-16T01:00:00Z', '2026-12-17T01:00:00Z',
      '2026-12-19T01:00:00Z', '2026-12-20T01:00:00Z', '2026-12-21T01:00:00Z']),
  });
  const PICKS = 12;
  const FIVE = 5;        // Tonight's Five: songs a night
  const FIVE_FROM = 0;   // the first night it is played on (Night 1)
  const CALL_POINTS = 10;   // calling the run's first song, and its last
  const WINDOW = 60;
  const BUSTOUT_GAP = 50;
  const OFFER_MIN = 5;
  const TIERS = Object.freeze([
    Object.freeze({ id: 'staple', points: 1, name: 'staples', one: 'staple', min: 0.12 }),
    Object.freeze({ id: 'regular', points: 2, name: 'regulars', min: 0.06 }),
    Object.freeze({ id: 'rare', points: 5, name: 'rarities', min: 0 }),
    Object.freeze({ id: 'bustout', points: 12, name: 'bust-outs', min: null }),
  ]);
  const BUST = TIERS[3];

  function tierOf(rate, gap) {
    if (gap >= BUSTOUT_GAP) return BUST;
    return TIERS.find((t) => t.min !== null && rate >= t.min);
  }

  // setlists: the counted shows with a setlist, in date order. songs: data.songs. isVehicle(song index).
  // before: the run's first night; only setlists dated earlier count.
  function priceList(setlists, songs, isVehicle, before) {
    const prior = setlists.filter((s) => s.date < before);
    const n = prior.length, from = Math.max(0, n - WINDOW), seen = new Map();
    prior.forEach((show, pos) => {
      for (const song of new Set(show.tracks.map((t) => t.song))) {
        const row = seen.get(song) || { plays: 0, recent: 0, last: -1 };
        seen.set(song, { plays: row.plays + 1, recent: row.recent + (pos >= from ? 1 : 0), last: pos });
      }
    });
    const window = n - from;
    const rows = [...seen].filter(([song, r]) => !isVehicle(song) && (r.recent > 0 || r.plays >= OFFER_MIN)).map(([song, r]) => {
      const rate = window ? r.recent / window : 0, gap = n - 1 - r.last, tier = tierOf(rate, gap);
      return Object.freeze({ song, title: songs[song].title, points: tier.points, tier: tier.id, recent: r.recent, rate, gap, plays: r.plays });
    }).sort((a, b) => a.points - b.points || b.rate - a.rate || b.plays - a.plays || a.title.localeCompare(b.title));
    return Object.freeze({
      rows: Object.freeze(rows),
      byTitle: new Map(rows.map((r) => [r.title, r])),
      tiers: TIERS, window, from: n ? prior[from].date : null, to: n ? prior[n - 1].date : null,
    });
  }

  // The most a card can score: every song played, and both calls right.
  function ceiling(card, prices) {
    const songs = card.picks.reduce((a, t) => a + (prices.byTitle.get(t)?.points || 0), 0);
    return songs + (card.opener ? CALL_POINTS : 0) + (card.closer ? CALL_POINTS : 0);
  }

  const memo = new WeakMap();
  function prices(ctx) {
    if (!memo.has(ctx)) {
      const setlists = ctx.derived.countable().filter((s) => s.tracks.length);
      memo.set(ctx, priceList(setlists, ctx.data.songs, ctx.derived.records.isVehicle, RUN.nights[0]));
    }
    return memo.get(ctx);
  }

  // The words for a run's times, in its own zone (Eastern unless it says): zone's name, and its short name.
  const ZONES = Object.freeze({ 'America/New_York': ['Eastern', 'ET'], 'America/Denver': ['Mountain', 'MT'], 'America/Los_Angeles': ['Pacific', 'PT'] });
  function wordsFor({ nights, starts, zone = 'America/New_York' }) {
    const [zoneName, zoneShort] = ZONES[zone];
    const parts = (i, timeZone) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true })
      .formatToParts(new Date(starts[i])).map((x) => [x.type, x.value]));
    const clock = (p) => `${p.hour}:${p.minute} ${p.dayPeriod.toLowerCase()}`;
    // Night i's start: "8:00 pm Eastern on Tuesday 15 December", and elsewhere with Eastern beside it,
    // "8:00 pm Pacific (11:00 pm Eastern) on Thursday 31 December".
    function startWords(i) {
      const p = parts(i, zone), east = zoneName === 'Eastern' ? '' : ` (${clock(parts(i, 'America/New_York'))} Eastern)`;
      return `${clock(p)} ${zoneName}${east} on ${p.weekday} ${p.day} ${p.month}`;
    }
    // The same moment told short: "8:00 pm ET on Tuesday".
    function shortStart(i) {
      const p = parts(i, zone);
      return `${clock(p)} ${zoneShort} on ${p.weekday}`;
    }
    // Its day: "Tue", or "Tuesday 15 December" when long.
    const dayWords = (i, long) => new Intl.DateTimeFormat('en-GB', long ? { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' } : { timeZone: 'UTC', weekday: 'short' })
      .format(new Date(`${nights[i]}T12:00:00Z`));
    // The day night i opens for picks, the one after the night before it: "Thursday" for Ardmore's Night 4.
    const openingDay = (i) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' })
      .format(new Date(Date.parse(`${nights[i - 1]}T12:00:00Z`) + 86400000));
    return { zoneShort, startWords, shortStart, dayWords, openingDay };
  }

  // The time left to an ISO timestamp ("7 hr, 19 min"), or null once it has passed: the words the
  // game pages and the home screen (core/home-games.js) all count down in.
  function countdownWords(iso, now = Date.now()) {
    const t = Date.parse(iso);
    if (now >= t) return null;
    const mins = Math.max(1, Math.round((t - now) / 60000));
    const days = Math.floor(mins / 1440), hours = Math.floor((mins % 1440) / 60), rest = mins % 60;
    const parts = [days ? `${days} day${days === 1 ? '' : 's'}` : null, days || hours ? `${hours} hr` : null, `${rest} min`].filter(Boolean);
    return parts.join(', ');
  }

  HUB.sixer = Object.freeze({ RUN, PICKS, CALL_POINTS, FIVE, FIVE_FROM, WINDOW, BUSTOUT_GAP, OFFER_MIN, TIERS, priceList, ceiling, prices, wordsFor, ...wordsFor(RUN), countdownWords });
})();
