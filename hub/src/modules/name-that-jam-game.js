// Call the Jam's rules, kept apart from the page so they can be tested in node, and so the site's server can run
// the very same ones: it works out each day's song and plays a sent game through them (server/game/jam.js).
//
// One take a day, the same for everyone: the reader's own calendar date picks it. The reader says how many seconds
// they need (LADDER), hears that much and names the song; fewer seconds score more (POINTS). A wrong name costs that
// length: the next name needs a longer listen, for fewer points, until 16 seconds are spent.
//
// How a day's take is chosen. A take can be the answer when relisten has the night on tape (and the night is not
// one of EXCLUDED_SHOWS, whose tape was withdrawn), the take is at least MIN_SECS long on it, the song is no jam
// vehicle or placeholder (derived's VEHICLE rule) and has been played the day's `minPlays` times or more, so a fan
// can know it. Most days draw from the well-loved takes: the ones the band's own jam chart marks as all-timers. Every
// `marlonEvery`-th day draws from the Marlon Lewis era instead, so the current band's catalogue comes round too (that
// era is too new for the jam chart to have caught up). Within a pool every take is scored by a hash of its key and
// the day and the lowest wins, so a take added to the archive moves a day only if it is the new winner; a pick whose
// song was yesterday's gives way to the next. The clip starts `start` of the way into the take, past the opening
// notes that give a song away and into the jam, where the song's theme still carries.
//
// Those three numbers, the hints a wrong name earns, whether the night is scored and whether a take may come round
// again are a day's RULES. The game opened on the first set, which most players found too hard: the clip came deep
// in the jam and the rarer songs came round often. From EASIER_FROM on, the clip starts nearer the theme, only songs
// played often enough for a regular to know them are drawn, the Marlon era gets one day in seven, and each wrong
// name earns a hint: the year of the night, then the song's first letter.
//
// From NIGHTS_FROM on the night is played too. The reader names the song and picks the night it was played, from a
// list of real nights, and may give either, both or neither. The page asks for the night once the song is named or
// lost, from the nights that song was played, but these rules, and so the server, take the two in either order. The
// night is worth NIGHT_POINTS, and both together COMBO_POINTS more, so a day is scored out of ten and earns a BADGES
// name. The year of the night is the reader's to ask for, whenever they like, at no cost to the score: the first of
// the nudges a wrong name earns, asked for rather than waited for, while the song's first letter is still only
// earned. That they asked is kept with the day (`shown`) and sent with the game, so the board knows it, though
// nothing is made of it yet. A take drawn from NIGHTS_FROM on is also drawn only once before any of those comes round
// again, since a repeat would hand a reader who remembers it the night for nothing.
//
// From LIST_FROM on every day draws from one list, the versions fans name as favorites (name-that-jam-list.js), whatever
// their era, and each starts where the tape itself was measured to be worth hearing, if it was. Every version on the
// list is played once before any comes round again, those the game had already played counting as played, and a song
// rests SONG_GAP days between its versions (`spread`). Like every pick before it, a day's is worked out from the hash as
// the day is asked for and written down nowhere: no file, page or note may pair a day to come with its jam.
//
// Days keep the rules they were played on, so no day already played changes its song, its hints or its night.
(function () {
  const LADDER = Object.freeze([1, 2, 4, 8, 16]);
  const POINTS = Object.freeze({ 1: 5, 2: 4, 4: 3, 8: 2, 16: 1 });
  const NIGHT_POINTS = 3;                   // the night picked right
  const COMBO_POINTS = 2;                   // on top, for the song and the night both
  const MIN_SECS = 300;
  const FIRST = Date.UTC(2026, 11, 12);     // Call the Jam #1
  const EASIER_FROM = 8;                    // 19 December 2026
  const NIGHTS_FROM = 15;                   // 26 December 2026
  const LIST_FROM = 21;                     // 1 January 2027
  const SONG_GAP = 10;                      // days from one version of a song to the next, where the pool allows it
  // A wrong name earns a hint: after `after` of them, `kind` is shown. Never the venue: with the year it names the
  // night on about half of days, and the night's setlist names the song.
  const HINTS = Object.freeze([Object.freeze({ after: 1, kind: 'year' }), Object.freeze({ after: 2, kind: 'letter' })]);
  const RULES = Object.freeze([
    Object.freeze({ from: 1, minPlays: 40, marlonEvery: 3, start: 0.35, hints: Object.freeze([]), reveal: false, nights: false, once: false }),
    Object.freeze({ from: EASIER_FROM, minPlays: 120, marlonEvery: 7, start: 0.2, hints: HINTS, reveal: false, nights: false, once: false }),
    Object.freeze({ from: NIGHTS_FROM, minPlays: 120, marlonEvery: 7, start: 0.2, hints: HINTS, reveal: true, nights: true, once: true }),
    Object.freeze({ from: LIST_FROM, minPlays: 120, marlonEvery: 0, start: 0.2, hints: HINTS, reveal: true, nights: true, once: true, listed: true }),
  ]);
  // Where a day's clip starts, in seconds from the top of its take, for the days whose standard start was moved: the
  // day's number and the seconds, nothing else, since this file is public and the day may be yet to come. Never put the
  // same seconds beside a take anywhere else (name-that-jam-list.js, say), or the two together tell the day. A day not
  // listed starts where its RULES say. Only the start moves: the take a day draws, and what a game scores, never look here.
  // #14 is a stand-in, 35% of the way into its take. #16 to #31 were chosen by measurement, not by ear: seventeen
  // seconds in which two sound models found no singing and no talking, past the song's first sung part, and lively.
  // From #32 on the site owner picks each by ear (server/game/jam-picks.js), and the picks are put in here by hand.
  // A clip the site owner has judged good by ear keeps the take and start they heard, whatever the models say of it.
  // Never add, change or drop a day that is open anywhere (openDays), or its players hear different clips: the tests
  // compare every open day with origin/main. The clock can't be the guard here, since it would drop a listed start
  // the moment its day opened. STARTS_FROM is the first day not yet open when the table came in; it never moves, and
  // an entry for an earlier day is ignored.
  const STARTS_FROM = 14;
  const STARTS = Object.freeze({ 14: 350, 16: 587, 18: 557, 20: 664, 21: 1056, 22: 1141, 23: 745, 24: 1037, 25: 323, 26: 818, 27: 758, 28: 831, 29: 933, 30: 269, 31: 513 });
  const CLIP_SECS = 17;                     // seconds of tape a day needs from its start: the longest clip and its fall
  // The name a day's score out of ten earns, worst to best: `from` is the lowest score that earns it. The words are
  // the fans' own, kept exactly as they were given.
  const BADGES = Object.freeze([
    Object.freeze({ from: 0, name: 'Likely a Narc' }),
    Object.freeze({ from: 1, name: 'Noob' }),
    Object.freeze({ from: 3, name: 'Custy' }),
    Object.freeze({ from: 5, name: 'Wannabe Wook' }),
    Object.freeze({ from: 7, name: 'Flat Brim Scenester' }),
    Object.freeze({ from: 8, name: 'Jaded Vet' }),
    Object.freeze({ from: 9, name: 'Bisco Elite' }),
  ]);
  // The steps of a day's game whose reaching is counted (name-that-jam-steps.js), in the order most games take them:
  // the page opened, a clip first heard, a first song named, right or wrong, the night being all that is left to play,
  // a night picked, and the day over. The two of the night are only a day's that scores one.
  const STEPS = Object.freeze(['opened', 'heard', 'named', 'night', 'night-picked', 'finished']);
  const NIGHT_STEPS = Object.freeze(['night', 'night-picked']);
  const DAY_MS = 86400000;
  const HOUR_MS = 3600000;
  const VEHICLE = /\bJam\b|Drum|^unknown$|Medley|Soundcheck|Countdown|Improv/;
  // A night is picked as the archive's own key for that show: its date, and -2 on the second show of a double date.
  const NIGHT_KEY = /^\d{4}-\d{2}-\d{2}(?:-\d+)?$/;
  const SQUARE = Object.freeze({ named: '🟩', wrong: '🟥', heard: '⬜', unheard: '⬛' });
  // Nights kept out of every pool because their recording can't be heard: archive.org withdrew
  // db2026-07-04 (4 July 2026, Borgata), confirmed 14 December 2026.
  const EXCLUDED_SHOWS = new Set(['2026-07-04']);

  // Takes that make a poor game, judged by ear or measured to have no clip fit to play: every draw from RETIRED_FROM on
  // passes over them. They are takes' keys and nothing more: never say here which day one was drawn for.
  const RETIRED_FROM = NIGHTS_FROM;
  const RETIRED = new Set(['1999-10-19#3', '2003-04-11#8']);
  // A day drawn again: its number, and the number its draw is made with in place of it, which picks the pool and the hash.
  // Each number was chosen so that the draw lands on a clip already judged good or fair by ear, at the start it was heard
  // from. A day to come before LIST_FROM (the list never looks here) may be drawn again before it opens anywhere, as when
  // its song would come round too soon; the take it gives up is not retired.
  // One open day, once: #15 was already open east of Europe when this came in, and a day open anywhere is never changed; it was
  // changed all the same, on the site owner's explicit order of 25 December 2026, because its clip was too indistinct to
  // name and nobody was on its board yet. Not a way to change any other open day.
  const DRAWN_AS = Object.freeze({ 15: 96110, 19: 4077 });
  // The days drawn again whose first take still counts as played that day, so that no other day's draw moves. That take
  // sits out the round, unheard, and comes back in the next.
  const HOLDS_PLACE = new Set([19]);

  // The rules a day is played by: the last set that has begun by then.
  const rulesFor = (day) => RULES.reduce((at, r) => (day >= r.from ? r : at), RULES[0]);

  const stepsFor = (day) => (rulesFor(day).nights ? STEPS : STEPS.filter((s) => !NIGHT_STEPS.includes(s)));

  const dayAt = (ms) => Math.floor((ms - FIRST) / DAY_MS) + 1;
  // The puzzle number for a moment on the reader's own clock: their calendar day, not UTC's.
  const dayNumber = (now) => dayAt(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  // The puzzles being played somewhere on Earth at a moment: the calendar days of UTC-12 and UTC+14, and between.
  const openDays = (at) => Object.freeze({ from: dayAt(at - 12 * HOUR_MS), to: dayAt(at + 14 * HOUR_MS) });

  // A puzzle's calendar day, as that date's midnight UTC.
  const dateOf = (day) => FIRST + (day - 1) * DAY_MS;

  // The moment a puzzle's day is over everywhere on Earth: noon UTC the next day, 7:00 am Eastern standard time.
  const closesAt = (day) => FIRST + day * DAY_MS + 12 * HOUR_MS;
  // Whether nobody anywhere can still be playing a puzzle: the one test for telling a past day's song or night.
  const closedEverywhere = (day, at) => day < openDays(at).from;

  // FNV-1a over a take's key, as a 32-bit integer for HUB.hash01.
  function keyHash(key) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return h | 0;
  }

  // The takes a day can be, as { show, k, key }: one { loved, marlon } for each set of RULES, in the same order.
  // `keyOf` gives a show's stable key; `marlonFrom` is the first date of the Marlon era.
  // An archive with no take on tape at all (a contributor's own, or the test fixture) draws on the source's own
  // lengths instead, so the game still draws; a listen there says the tape would not come.
  function pools(shows, songs, keyOf, marlonFrom) {
    const tapeOf = (show, t) => (show.source ? t.tapeSecs : 0);
    const anyTaped = RULES.some((r) => { const p = gather(shows, songs, keyOf, marlonFrom, tapeOf, r); return p.loved.length || p.marlon.length; });
    const secsOf = anyTaped ? tapeOf : (show, t) => t.secs;
    return Object.freeze(RULES.map((r) => gather(shows, songs, keyOf, marlonFrom, secsOf, r)));
  }

  // The pools of a whole decoded archive (core/data.js).
  function archivePools(D) {
    const era = HUB.lineup.eras[HUB.lineup.eras.length - 1];
    return pools(D.shows.filter((s) => s.tracks.length), D.songs, (s) => D.showKey[s.i], era.first);
  }

  // Under rules that draw from the list, `loved` is every take on it that can be the answer, and there is no Marlon pool.
  function gather(shows, songs, keyOf, marlonFrom, secsOf, { from, minPlays, listed }) {
    const loved = [], marlon = [], list = new Map(listed ? HUB.jamList.map((x) => [x.key, x.song]) : []);
    for (const show of shows) {
      if (!show.countable || EXCLUDED_SHOWS.has(show.date)) continue;
      for (const t of show.tracks) {
        const song = songs[t.song];
        if (secsOf(show, t) < MIN_SECS || song.timesPlayed < minPlays || VEHICLE.test(song.title)) continue;
        const take = Object.freeze({ show, k: t.k, song: t.song, key: `${keyOf(show)}#${t.k}` });
        if (from >= RETIRED_FROM && RETIRED.has(take.key)) continue;
        if (listed) { if (list.get(take.key) === song.title) loved.push(take); }
        else if (show.date >= marlonFrom) marlon.push(take);
        else if (t.allTimer) loved.push(take);
      }
    }
    return Object.freeze({ loved: Object.freeze(loved), marlon: Object.freeze(marlon) });
  }

  // A day's pool. A small archive (a contributor's own, or the test fixture) may have no take under a day's rules;
  // that day then draws on the takes of the latest rules that have some, so the game still has a jam.
  // `as` is the number the day is drawn with (DRAWN_AS), its own but for a day drawn again.
  function poolFor(all, day, as = day) {
    const r = rulesFor(day);
    let at = RULES.indexOf(r);
    while (at > 0 && !all[at].loved.length && !all[at].marlon.length) at--;
    const p = all[at];
    return r.marlonEvery && as % r.marlonEvery === 0 && p.marlon.length ? p.marlon : p.loved.length ? p.loved : p.marlon;
  }

  // The lowest takes of a pool by hash for a day, passing over any already `spent`: `ok` the lowest whose song is
  // not `before`'s, `top` the lowest of all. Either is null where nothing is left to draw.
  function lowest(pool, day, before, spent) {
    let top = null, topAt = Infinity, ok = null, okAt = Infinity;
    for (const t of pool) {
      if (spent && spent.has(t.key)) continue;
      const h = HUB.hash01(keyHash(t.key), day);
      if (h < topAt) { top = t; topAt = h; }
      if (h < okAt && (!before || t.song !== before.song)) { ok = t; okAt = h; }
    }
    return { ok, top };
  }

  // A day's take given the take played the day before: its pool's lowest by hash whose song is not `before`'s.
  // Under rules that draw each take `once`, the takes already drawn from that pool this round are passed over, so
  // no take comes round again until nearly all have been played; `drawn` carries those sets from day to day, a pool
  // each. A round that has only yesterday's song left ends there rather than giving that song two days running.
  function choose(all, day, before, drawn, as = DRAWN_AS[day] ?? day) {
    const pool = poolFor(all, day, as);
    if (!rulesFor(day).once) { const { ok, top } = lowest(pool, as, before, null); return ok || top; }
    let spent = drawn.get(pool) || new Set();
    if (spent.size >= pool.length) spent = new Set();
    let { ok, top } = lowest(pool, as, before, spent);
    if (!ok) { spent = new Set(); ({ ok, top } = lowest(pool, as, before, spent)); }
    const take = ok || top;
    if (take) spent.add(take.key);
    drawn.set(pool, spent);
    return take;
  }

  // How many of `takes` each song has.
  const perSong = (takes) => takes.reduce((n, t) => n.set(t.song, (n.get(t.song) || 0) + 1), new Map());

  // A day's take under the list's rules, given the days each take and each song were last played. A round is one walk of
  // the pool: only takes not yet played in it can be drawn, and the first round counts those played before the list came
  // in. Of those, a song must have rested; one with so many versions left that they would no longer fit into the round
  // goes first; and in a new round, a take played late in the last one waits. The lowest hash wins, as ever.
  function spread(pool, day, { round, takeAt, songAt }) {
    if (!round.has(pool)) round.set(pool, new Set(pool.filter((t) => takeAt.has(t.key)).map((t) => t.key)));
    const rest = (t) => day - (songAt.get(t.song) ?? -Infinity), most = Math.max(...perSong(pool).values());
    const gap = Math.min(SONG_GAP, Math.floor(pool.length / most));
    const unplayed = () => pool.filter((t) => !round.get(pool).has(t.key));
    let left = unplayed();
    if (!left.some((t) => rest(t) > 1)) { round.set(pool, new Set()); left = unplayed(); }
    const longest = Math.min(gap, Math.max(...left.map(rest))), rested = left.filter((t) => rest(t) >= longest);
    const n = perSong(left), due = rested.filter((t) => n.get(t.song) > 1 && n.get(t.song) * gap >= left.length);
    const from = due.length ? due : rested, stale = from.filter((t) => day - (takeAt.get(t.key) ?? -Infinity) >= pool.length / 2);
    const take = lowest(stale.length ? stale : from, day, null, null).top;
    if (take) round.get(pool).add(take.key);
    return take;
  }

  // The day's take, walked forward from #1 so each day passes over the song really played the day before, and so
  // the takes a `once` round has already spent are known.
  // Each set of pools keeps its walk, so a later day goes on from the last one asked for.
  const walks = new WeakMap();
  function pick(p, day) {
    if (day < 1) return choose(p, day, null, new Map());
    if (!walks.has(p)) walks.set(p, { takes: [], drawn: new Map(), round: new Map(), takeAt: new Map(), songAt: new Map() });
    const walk = walks.get(p), { takes } = walk;
    const played = (take, d) => { walk.takeAt.set(take.key, d); walk.songAt.set(take.song, d); };
    for (let d = takes.length + 1; d <= day; d++) {
      const first = HOLDS_PLACE.has(d) ? choose(p, d, takes[d - 2], walk.drawn, d) : null;
      if (first) played(first, d);
      const take = rulesFor(d).listed ? spread(poolFor(p, d), d, walk) : choose(p, d, takes[d - 2], walk.drawn);
      takes.push(take);
      if (take) played(take, d);
    }
    return takes[day - 1];
  }

  // Every countable night, oldest first, as the archive's own shows: the only ones a pick may name. Given a `song`,
  // the nights it was played.
  const nights = (D, song = null) => Object.freeze(D.shows.filter((s) => s.countable && (song === null || s.tracks.some((t) => t.song === song))));

  // The start measured on the very recording the game plays for a take, or undefined.
  const measured = (show, k) => HUB.jamList.find((x) => x.source === show.source && x.key.endsWith(`#${k}`) && x.start !== null)?.start;

  // Where day `day`'s clip starts in the take, in seconds from its top: its place in `starts` where it has one, else
  // under the list's rules the take's own measured start, else its rules' share of the way in. A listed start was chosen
  // for the take the day drew then; if the archive has since given the day a take too short to play the whole clip from
  // there, the rules' share stands.
  function startAt(show, k, day, starts = STARTS) {
    const secs = show.tracks[k].tapeSecs || show.tracks[k].secs, r = rulesFor(day);
    const at = (day >= STARTS_FROM ? starts[day] : undefined) ?? (r.listed ? measured(show, k) : undefined);
    return at !== undefined && at + CLIP_SECS <= secs ? at : Math.round(secs * r.start);
  }

  // How many wrong names a game has had: the right one is the last of a game that was won.
  const misses = (g) => g.g.length - (g.r === 'won' ? 1 : 0);

  // The hints on screen now, as [{ kind, text }]: the year of the take's night, the song's first letter or digit.
  // Only while the day is open; a finished one shows the song and the night. The letter goes once the song is named
  // or lost, and the year stays as long as the night is being looked for. A wrong name earns them in the rules'
  // own order, and under rules that let the year be revealed, asking for it brings that one forward.
  function hints(g, day, take, title) {
    const r = rulesFor(day);
    if (over(g, day)) return [];
    const said = { year: take.show.date.slice(0, 4), letter: ((title.match(/[A-Za-z0-9]/) || [title[0] || ''])[0]).toUpperCase() };
    const earned = r.hints.filter((h) => (h.kind === 'year' || !g.r) && (misses(g) >= h.after || (r.reveal && g.shown && h.kind === 'year')));
    return earned.map((h) => Object.freeze({ kind: h.kind, text: said[h.kind] }));
  }

  // The reader's saved games, read from storage: { days: { [day]: { h: longest heard, g: [[secs, title]], r, night,
  // right, skip, shown } } }, r 'won', 'lost' or ''; `night` the show key picked for the night and `right` whether it
  // was the one, `skip` set where the reader asked for no night, `shown` whether they asked for the year. `h` is 0
  // on a day whose night was picked, or year asked for, before any of it was heard: no song can have been named yet.
  // Anything that is not that shape is dropped, a day at a time; a day saved before the night was played reads as one
  // with no night picked and no year asked for, which is what it was.
  function readRecord(text) {
    let raw;
    try { raw = JSON.parse(text || '{}'); } catch (e) { raw = {}; }
    const days = {};
    const isHeard = (v) => LADDER.includes(v.h) || (v.h === 0 && !v.g.length && v.r !== 'won' && v.r !== 'lost');
    const isGuess = (x) => Array.isArray(x) && LADDER.includes(x[0]) && typeof x[1] === 'string';
    for (const [k, v] of Object.entries((raw && typeof raw.days === 'object' && raw.days) || {})) {
      if (!/^-?\d+$/.test(k) || !v || !Array.isArray(v.g) || !v.g.every(isGuess) || !isHeard(v)) continue;
      days[k] = Object.freeze({ h: v.h, g: Object.freeze(v.g.map((x) => Object.freeze([x[0], x[1]]))), r: v.r === 'won' || v.r === 'lost' ? v.r : '',
        night: NIGHT_KEY.test(v.night) ? v.night : '', right: v.right === true, skip: v.skip === true, shown: v.shown === true });
    }
    return Object.freeze({ days: Object.freeze(days) });
  }

  const game = (record, day) => record.days[day] || { h: 0, g: [], r: '', night: '', right: false, skip: false, shown: false };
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
    return put(record, day, { ...g, h: secs, g: g.g, r: '' });
  }

  // Whether the reader may still ask for the year: the day's rules let them, the day is open, and they have neither
  // asked already nor earned it with a wrong name.
  function canReveal(record, day) {
    const g = game(record, day), r = rulesFor(day);
    return r.reveal && !over(g, day) && !g.shown && !r.hints.some((h) => h.kind === 'year' && misses(g) >= h.after);
  }

  // A new record with the year asked for on `day`. It costs nothing; that it was asked is kept and sent on.
  function reveal(record, day) {
    if (!canReveal(record, day)) return record;
    return put(record, day, { ...game(record, day), shown: true });
  }

  // A new record with a name given at the longest length heard; `right` says whether it was the song.
  function guess(record, day, title, right) {
    if (!canGuess(record, day)) return record;
    const g = game(record, day), r = right ? 'won' : g.h === LADDER[LADDER.length - 1] ? 'lost' : '';
    return put(record, day, { ...g, h: g.h, g: Object.freeze([...g.g, Object.freeze([g.h, title])]), r });
  }

  // Whether the reader may pick the night now: the day's rules score one and they have neither picked nor asked for
  // no night. The song has no part in it: the page waits until that is named or lost, these rules don't.
  function canPickNight(record, day) {
    const g = game(record, day);
    return rulesFor(day).nights && !g.night && !g.skip;
  }

  // A new record with the night picked on `day`, as the archive's key for that show; `right` says whether it was the
  // night. An empty key is the reader asking for no night at all, which scores nothing and settles the day.
  function pickNight(record, day, key, right) {
    if (!canPickNight(record, day)) return record;
    const g = game(record, day);
    return put(record, day, key ? { ...g, night: key, right: !!right } : { ...g, night: '', right: false, skip: true });
  }

  // Whether a day is over and can be scored: the song named or lost, and the night settled where the rules score one.
  const over = (g, day) => !!g.r && (!rulesFor(day).nights || !!g.night || g.skip);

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

  // A sent game with the night pick laid over it, for the server to score: `key` is the show key the reader picked
  // ('' where they asked for none) and `answer` the day's real one. The song stage is left exactly as `replay` left
  // it, so nothing about naming the song is decided twice.
  const withNight = (g, key, answer) => Object.freeze(key ? { ...g, night: key, right: key === answer, skip: false }
    : { ...g, night: '', right: false, skip: true });

  // The length a finished game was named at, or 0 where it was not.
  const namedAt = (g) => (g.r === 'won' ? g.g[g.g.length - 1][0] : 0);

  // A day's board: most points first, then the order they came in. Players on the same points share a place.
  function board(entries) {
    return [...entries].sort((a, b) => b.points - a.points)
      .map((e) => Object.freeze({ ...e, rank: 1 + entries.filter((x) => x.points > e.points).length }));
  }

  // The points the song itself scored: the named length's, or 0.
  const points = (g) => POINTS[namedAt(g)] || 0;

  // A day's whole score, out of MAX_SCORE: the song's points, the night's where the day's rules score one, and
  // COMBO_POINTS on top for getting both. Either stands without the other.
  const score = (g, day) => points(g) + (rulesFor(day).nights && g.right ? NIGHT_POINTS + (g.r === 'won' ? COMBO_POINTS : 0) : 0);
  const MAX_SCORE = POINTS[LADDER[0]] + NIGHT_POINTS + COMBO_POINTS;
  // The most a day can score: MAX_SCORE where its rules score the night, else the song's best.
  const maxScore = (day) => (rulesFor(day).nights ? MAX_SCORE : POINTS[LADDER[0]]);

  // The name a score earns, worst to best.
  const badge = (points) => BADGES.reduce((at, b) => (points >= b.from ? b : at), BADGES[0]).name;

  // How each length went, shortest first: named, a wrong name, heard with no name given, or never heard.
  const states = (g) => LADDER.map((secs) => {
    const at = g.g.find(([s]) => s === secs);
    if (at) return g.r === 'won' && at === g.g[g.g.length - 1] ? 'named' : 'wrong';
    return secs <= g.h ? 'heard' : 'unheard';
  });

  // The same, one square per length.
  const squares = (g) => states(g).map((s) => SQUARE[s]).join('');

  // The shortest length longer than any heard, or null once sixteen seconds have been.
  const next = (g) => LADDER.find((secs) => secs > g.h) || null;

  // One square for the night: picked right, picked wrong, or no night given.
  const nightSquare = (g) => SQUARE[g.right ? 'named' : g.night ? 'wrong' : 'unheard'];

  // What a reader pastes: the puzzle, the score and, on days that score the night, the badge; the song's squares; the
  // night's own on those days; the streak once it has passed one; then the link. No song, night, year or venue is named.
  // A `past` jam says it was one, played for fun.
  function shareText(day, g, url, streak = 0, past = false) {
    const { nights: scored } = rulesFor(day), total = score(g, day);
    return [[`Call the Jam #${day}${past ? ' (past jam, for fun)' : ''}`, `${total}/${maxScore(day)}`, ...(scored ? [badge(total)] : [])].join(' · '),
      `🎵 ${squares(g)}`, ...(scored ? [`🌙 ${nightSquare(g)}`] : []), ...(streak > 1 ? [`🔥 ${streak}`] : []), url].join('\n');
  }

  // Games played and won, points, the nights found, the best badge ever earned (only a finished day that scores the
  // night earns one), the streak of wins running to today
  // (or to yesterday while today is open), and the longest streak ever. The streak is the song's alone, so a night
  // missed never breaks it.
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
    const scored = done.filter(([k, v]) => rulesFor(k).nights && over(v, k));
    const top = scored.reduce((a, [k, v]) => Math.max(a, score(v, k)), 0);
    return Object.freeze({ played: done.length, won: won.size, points: done.reduce((a, [k, v]) => a + score(v, k), 0),
      nights: done.filter(([, v]) => v.right).length, bestBadge: scored.length ? badge(top) : '', streak, best });
  }

  // The last seven days, today last, as [{ day, r, started }]: r 'won' or 'lost', '' where the song was never settled;
  // `started` where anything of the day was saved.
  const week = (record, today) => Array.from({ length: 7 }, (_, i) => {
    const day = today - 6 + i;
    return Object.freeze({ day, r: game(record, day).r, started: !!record.days[day] });
  });

  // The week a day is in, Monday to Sunday, as its first and last days' numbers. #1 was a Saturday.
  const weekOf = (day) => {
    const from = day - ((new Date(dateOf(day)).getUTCDay() + 6) % 7);
    return Object.freeze({ from, to: from + 6 });
  };

  // Whether the reader has finished a song on any day before `today`.
  const playedBefore = (record, today) => Object.entries(record.days).some(([day, g]) => +day < today && !!g.r);

  HUB.jamGame = Object.freeze({ LADDER, POINTS, NIGHT_POINTS, COMBO_POINTS, MAX_SCORE, MIN_SECS, EASIER_FROM, NIGHTS_FROM, LIST_FROM, SONG_GAP, RULES, STARTS, STARTS_FROM, CLIP_SECS, BADGES, SQUARE, EXCLUDED_SHOWS, RETIRED, RETIRED_FROM, HOLDS_PLACE, DRAWN_AS,
    rulesFor, stepsFor, dateOf, dayNumber, openDays, closesAt, closedEverywhere, pools, archivePools, pick, nights, startAt, hints,
    readRecord, game, canGuess, heard, guess, canReveal, reveal, canPickNight, pickNight, over,
    replay, withNight, namedAt, board, points, score, maxScore, badge, states, next, week, weekOf, playedBefore, squares, nightSquare, shareText, stats });
})();
