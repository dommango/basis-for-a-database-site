// Name That Jam's rules, kept apart from the page so they can be tested in node, and so the site's server can run
// the very same ones: it works out each day's song and plays a sent game through them (server/game/jam.js).
//
// One take a day, the same for everyone: the reader's own calendar date picks it. The reader says how many seconds
// they need (LADDER), hears that much and names the song; fewer seconds score more (POINTS). A wrong name costs that
// length: the next name needs a longer listen, for fewer points, until 16 seconds are spent.
//
// How a day's take is chosen. A take can be the answer when relisten has the night on tape (and the night is not
// one of EXCLUDED_SHOWS, whose tape was withdrawn), the take is at least MIN_SECS long on it, the song is no jam
// vehicle or placeholder (derived's VEHICLE rule) and has been played MIN_PLAYS times or more, so a fan can know it.
// Most days draw from the well-loved takes: the ones the band's own jam chart marks as all-timers. Every
// MARLON_EVERY-th day draws from the Marlon Lewis era instead, so the current band's catalogue comes round too (that
// era is too new for the jam chart to have caught up). Within a pool every take is scored by a hash of its key and
// the day and the lowest wins, so a take added to the archive moves a day only if it is the new winner; a pick whose
// song was yesterday's gives way to the next. The clip starts START of the way into the take, past the opening notes
// that give a song away and into the jam, where the song's theme still carries.
(function () {
  const LADDER = Object.freeze([1, 2, 4, 8, 16]);
  const POINTS = Object.freeze({ 1: 5, 2: 4, 4: 3, 8: 2, 16: 1 });
  const MIN_SECS = 300;
  const MIN_PLAYS = 40;
  const MARLON_EVERY = 3;
  const START = 0.35;
  const FIRST = Date.UTC(2026, 11, 12);     // Name That Jam #1
  const DAY_MS = 86400000;
  const HOUR_MS = 3600000;
  const VEHICLE = /\bJam\b|Drum|^unknown$|Medley|Soundcheck|Countdown|Improv/;
  const SQUARE = Object.freeze({ named: '🟩', wrong: '🟥', heard: '⬜', unheard: '⬛' });
  // Nights kept out of every pool because their recording can't be heard: archive.org withdrew
  // db2026-07-04 (4 July 2026, Borgata), confirmed 14 December 2026.
  const EXCLUDED_SHOWS = new Set(['2026-07-04']);

  const dayAt = (ms) => Math.floor((ms - FIRST) / DAY_MS) + 1;
  // The puzzle number for a moment on the reader's own clock: their calendar day, not UTC's.
  const dayNumber = (now) => dayAt(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  // The puzzles being played somewhere on Earth at a moment: the calendar days of UTC-12 and UTC+14, and between.
  const openDays = (at) => Object.freeze({ from: dayAt(at - 12 * HOUR_MS), to: dayAt(at + 14 * HOUR_MS) });

  // FNV-1a over a take's key, as a 32-bit integer for HUB.hash01.
  function keyHash(key) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return h | 0;
  }

  // The takes a day can be, as { show, k, key }: { loved, marlon }. `keyOf` gives a show's stable key; `marlonFrom`
  // is the first date of the Marlon era.
  // An archive with no take on tape at all (a contributor's own, or the test fixture) draws on the source's own
  // lengths instead, so the game still draws; a listen there says the tape would not come.
  function pools(shows, songs, keyOf, marlonFrom) {
    const taped = gather(shows, songs, keyOf, marlonFrom, (show, t) => (show.source ? t.tapeSecs : 0));
    return taped.loved.length || taped.marlon.length ? taped : gather(shows, songs, keyOf, marlonFrom, (show, t) => t.secs);
  }

  // The pools of a whole decoded archive (core/data.js).
  function archivePools(D) {
    const era = HUB.lineup.eras[HUB.lineup.eras.length - 1];
    return pools(D.shows.filter((s) => s.tracks.length), D.songs, (s) => D.showKey[s.i], era.first);
  }

  function gather(shows, songs, keyOf, marlonFrom, secsOf) {
    const loved = [], marlon = [];
    for (const show of shows) {
      if (!show.countable || EXCLUDED_SHOWS.has(show.date)) continue;
      for (const t of show.tracks) {
        const song = songs[t.song];
        if (secsOf(show, t) < MIN_SECS || song.timesPlayed < MIN_PLAYS || VEHICLE.test(song.title)) continue;
        const take = Object.freeze({ show, k: t.k, song: t.song, key: `${keyOf(show)}#${t.k}` });
        if (show.date >= marlonFrom) marlon.push(take);
        else if (t.allTimer) loved.push(take);
      }
    }
    return Object.freeze({ loved: Object.freeze(loved), marlon: Object.freeze(marlon) });
  }

  const poolFor = (p, day) => (day % MARLON_EVERY === 0 && p.marlon.length ? p.marlon : p.loved.length ? p.loved : p.marlon);

  // A day's take given the take played the day before: its pool's lowest by hash whose song is not `before`'s.
  function choose(p, day, before) {
    let top = null, topAt = Infinity, ok = null, okAt = Infinity;
    for (const t of poolFor(p, day)) {
      const h = HUB.hash01(keyHash(t.key), day);
      if (h < topAt) { top = t; topAt = h; }
      if (h < okAt && (!before || t.song !== before.song)) { ok = t; okAt = h; }
    }
    return ok || top;
  }

  // The day's take, walked forward from #1 so each day passes over the song really played the day before.
  function pick(p, day) {
    let take = null;
    for (let d = Math.min(1, day); d <= day; d++) take = choose(p, d, take);
    return take;
  }

  // Where the clip starts in the take, in seconds from its top.
  const startAt = (show, k) => Math.round((show.tracks[k].tapeSecs || show.tracks[k].secs) * START);

  // The reader's saved games, read from storage: { days: { [day]: { h: longest heard, g: [[secs, title]], r } } },
  // r 'won', 'lost' or ''. Anything that is not that shape is dropped, a day at a time.
  function readRecord(text) {
    let raw;
    try { raw = JSON.parse(text || '{}'); } catch (e) { raw = {}; }
    const days = {};
    const isGuess = (x) => Array.isArray(x) && LADDER.includes(x[0]) && typeof x[1] === 'string';
    for (const [k, v] of Object.entries((raw && typeof raw.days === 'object' && raw.days) || {})) {
      if (!/^-?\d+$/.test(k) || !v || !LADDER.includes(v.h) || !Array.isArray(v.g) || !v.g.every(isGuess)) continue;
      days[k] = Object.freeze({ h: v.h, g: Object.freeze(v.g.map((x) => Object.freeze([x[0], x[1]]))), r: v.r === 'won' || v.r === 'lost' ? v.r : '' });
    }
    return Object.freeze({ days: Object.freeze(days) });
  }

  const game = (record, day) => record.days[day] || { h: 0, g: [], r: '' };
  const put = (record, day, g) => Object.freeze({ days: Object.freeze({ ...record.days, [day]: Object.freeze(g) }) });

  // Whether the reader may name a song now: they have heard something, and not yet guessed at this length.
  function canGuess(record, day) {
    const g = game(record, day);
    return !g.r && g.h > 0 && !g.g.some(([secs]) => secs === g.h);
  }

  // A new record with `secs` heard on `day`: the longest heard so far only grows.
  function heard(record, day, secs) {
    const g = game(record, day);
    if (g.r || secs <= g.h) return record;
    return put(record, day, { h: secs, g: g.g, r: '' });
  }

  // A new record with a name given at the longest length heard; `right` says whether it was the song.
  function guess(record, day, title, right) {
    if (!canGuess(record, day)) return record;
    const g = game(record, day), r = right ? 'won' : g.h === LADDER[LADDER.length - 1] ? 'lost' : '';
    return put(record, day, { h: g.h, g: Object.freeze([...g.g, Object.freeze([g.h, title])]), r });
  }

  // A sent game, its names as [[secs, title], ...], played through these rules against the day's song: the finished
  // game, or null where the names break them (out of order, or after the song was named) or leave the day open.
  function replay(guesses, song) {
    let record = readRecord('');
    for (const [secs, title] of guesses) {
      record = heard(record, 0, secs);
      if (game(record, 0).h !== secs || !canGuess(record, 0)) return null;
      record = guess(record, 0, title, title === song);
    }
    const g = game(record, 0);
    return g.r ? g : null;
  }

  // The length a finished game was named at, or 0 where it was not.
  const namedAt = (g) => (g.r === 'won' ? g.g[g.g.length - 1][0] : 0);

  // A day's board: most points first, then the order they came in. Players on the same points share a place.
  function board(entries) {
    return [...entries].sort((a, b) => b.points - a.points)
      .map((e) => Object.freeze({ ...e, rank: 1 + entries.filter((x) => x.points > e.points).length }));
  }

  // The points a day scored: the named length's, or 0.
  const points = (g) => POINTS[namedAt(g)] || 0;

  // One square per length, shortest first: named, a wrong name, heard with no name given, or never heard.
  function squares(g) {
    return LADDER.map((secs) => {
      const at = g.g.find(([s]) => s === secs);
      if (at) return SQUARE[g.r === 'won' && at === g.g[g.g.length - 1] ? 'named' : 'wrong'];
      return SQUARE[secs <= g.h ? 'heard' : 'unheard'];
    }).join('');
  }

  // What a reader pastes: the puzzle, the score and the squares, then the link. No song or night is named.
  function shareText(day, g, url) {
    const score = g.r === 'won' ? `${g.g[g.g.length - 1][0]} s · ${points(g)} pts` : 'not named';
    return [`Name That Jam #${day} · ${score}`, squares(g), url].join('\n');
  }

  // Games played and won, points, the streak of wins running to today (or to yesterday while today is open), and
  // the longest streak ever.
  function stats(record, today) {
    const done = Object.entries(record.days).filter(([, v]) => v.r).map(([k, v]) => [+k, v]).sort((a, b) => a[0] - b[0]);
    const won = new Set(done.filter(([, v]) => v.r === 'won').map(([k]) => k));
    let best = 0, run = 0, prev = null;
    for (const [k, v] of done) {
      run = v.r === 'won' ? (prev === k - 1 && run ? run + 1 : 1) : 0;
      best = Math.max(best, run);
      prev = k;
    }
    let streak = 0;
    for (let k = record.days[today] && record.days[today].r ? today : today - 1; won.has(k); k--) streak++;
    return Object.freeze({ played: done.length, won: won.size, points: done.reduce((a, [, v]) => a + points(v), 0), streak, best });
  }

  HUB.jamGame = Object.freeze({ LADDER, POINTS, MIN_SECS, MIN_PLAYS, MARLON_EVERY, START, SQUARE, EXCLUDED_SHOWS, dayNumber, openDays, pools, archivePools, pick, startAt,
    readRecord, game, canGuess, heard, guess, replay, namedAt, board, points, squares, shareText, stats });
})();
