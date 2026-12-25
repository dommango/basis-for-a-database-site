// Bisco Cracked's soundtrack: six songs under the story rather than a tape per card. It opens on Home Again and
// closes on I Remember When, the look back, then Magellan, the same takes for every reader; between them come two
// songs set by the kind of fan the reader is and, in the middle, the reader's own best take. Each part plays under a run of cards (PARTS): the
// first card of a part that the story holds brings its song in, and the rest carry it on, so a story with fewer
// cards just hears less of a song. Nothing here draws or plays, and nothing leaves the browser: the kind of fan is
// read off the facts the story already works out (biscuits-cracked-facts.js).
//
// HUB.crackedSoundtrack.score(ctx, F, cards) returns { kind, parts, moments, tape }. kind is the first of KINDS
// whose rule fits; parts the six songs in order, each { part, moment, backups }; moments each card's moment by id
// (CARRY for a card that carries its part's song on); tape the film's moment, the reader's own best take,
// the own song too unless that take is already a bookend's.
// A moment is { show, k, cue, other, moved, canon, say }: cue is always 'jam' (inside the music, see HUB.tapeCue),
// other marks a night the reader was not at, canon the song's top-rated take, and say the tape line's second half.
// Each song is pinned to the take the captain listened to; where that take is not on tape in this archive the
// song's own top-rated take stands in, then the kind's spare, then the anthem (the reader's most heard song).
// backups are what play when a part's tape will not come: a category song's spare first, then the song's other
// takes, best first.
(function () {
  const BACKUPS = 3;                  // takes of a song tried after the one a part asked for
  const CARRY = Object.freeze({ carry: true });
  const PARTS = Object.freeze({ nights: 'open', first: 'open', hours: 'one', songs: 'one', segues: 'own', bustOuts: 'own',
    versions: 'own', drums: 'two', rarest: 'two', where: 'remember', whale: 'remember', missed: 'close', card: 'close' });
  const pin = (song, date) => Object.freeze({ song, date });
  const OPEN = pin('Home Again', '2007-07-19'), REMEMBER = pin('I Remember When', '2004-12-31'), CLOSE = pin('Magellan', '2001-12-30');
  const kind = (id, name, fits, songs) => Object.freeze({ id, name, fits, songs: Object.freeze(songs) });
  // The six kinds of fan, first rule that fits wins: each with its two songs and a spare, in that order.
  const KINDS = Object.freeze([
    kind('first-run', 'First Run', (x) => x.nights <= 5,
      [pin('Story of the World', '2001-09-01'), pin('Hot Air Balloon', '2002-10-05'), pin('Save the Robots', '2002-10-05')]),
    kind('lifer', 'Lifer', (x) => x.nights >= 75 || x.years >= 15,
      [pin('Basis for a Day', '1999-04-09'), pin('Above the Waves', '2001-09-01'), pin('Morph Dusseldorf', '2005-05-27')]),
    kind('old-school', 'Old School', (x) => x.sammy,
      [pin('Mindless Dribble', '2001-09-01'), pin('Shem-Rah Boo', '2002-10-05'), pin('Vassillios', '1999-12-30')]),
    kind('road-warrior', 'Road Warrior', (x) => x.states >= 5 || x.miles >= 10000,
      [pin('Astronaut', '2002-10-05'), pin('Jigsaw Earth', '2008-01-16'), pin('Bazaar Escape', '2008-03-18')]),
    kind('segue-chaser', 'Segue Chaser', (x) => x.segueLift >= 1.25,
      [pin('Little Shimmy in a Conga Line', '1999-10-29'), pin('Spacebirdmatingcall', '2009-02-15'), pin('Confrontation', '2006-12-29')]),
    kind('hometown', 'Hometown Regular', () => true,
      [pin('I-Man', '2002-12-29'), pin('Helicopters', '2002-10-05'), pin('Crickets', '2004-12-31')]),
  ]);

  // ---- takes on tape ----

  const onTape = (s, k) => !!(s && s.source && k >= 0 && s.tracks[k] && s.tracks[k].tapeSecs);
  const kOf = (s, song) => s.tracks.findIndex((t) => t.song === song);
  const byRating = (a, b) => (b.cal || 0) - (a.cal || 0) || a.i - b.i;
  const moment = (show, k, o = {}) => Object.freeze({ show, k, cue: 'jam', other: !!o.other, moved: !!o.moved, canon: !!o.canon, say: o.say || null });
  const greater = (a, b) => { for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return a[n] > b[n]; return false; };
  const takesCache = new WeakMap();   // every take of each song on tape, best first, once per archive
  const playsCache = new WeakMap();   // the band's songs, most played first, once per archive
  const idsCache = new WeakMap();

  // Every take of a song on tape in the archive, best first: a take the archive marks as an all-timer, then the
  // better rated night, then the longer take, then the earlier night. The first is the song's standard take.
  function takesOf(d, song) {
    if (!takesCache.has(d)) takesCache.set(d, new Map());
    const cache = takesCache.get(d);
    if (!cache.has(song)) {
      const rows = [];
      for (const s of d.countable()) {
        const k = kOf(s, song);
        if (onTape(s, k)) rows.push({ s, k, rank: [s.tracks[k].allTimer ? 1 : 0, s.cal || 0, s.tracks[k].tapeSecs, -s.i] });
      }
      cache.set(song, Object.freeze(rows.sort((a, b) => (greater(a.rank, b.rank) ? -1 : greater(b.rank, a.rank) ? 1 : 0))));
    }
    return cache.get(song);
  }

  // A song's id in this archive, by its title; undefined when the archive has no such song.
  function songIdOf(songs, title) {
    if (!idsCache.has(songs)) idsCache.set(songs, new Map(songs.map((x) => [x.title, x.i])));
    return idsCache.get(songs).get(title);
  }

  // The take a pin names, else that song's standard take; null when the song has no take on tape here.
  function pinned(R, p, say) {
    const song = songIdOf(R.ctx.data.songs, p.song);
    const takes = song == null ? [] : takesOf(R.d, song);
    const x = takes.find((t) => t.s.date === p.date) || takes[0];
    return x ? moment(x.s, x.k, { canon: true, other: !R.mine.has(x.s.i), say: there(R, x.s, say) }) : null;
  }
  const there = (R, s, say) => (R.mine.has(s.i) ? `${say} You were there.` : say);

  // The song a part falls back on when nothing else is on tape: the reader's most heard song with a take on tape,
  // else the band's most played one. Only an archive with nothing on tape leaves it silent.
  function anthem(R) {
    const take = (song) => { const x = takesOf(R.d, song)[0]; return x ? moment(x.s, x.k, { canon: true, other: !R.mine.has(x.s.i), say: there(R, x.s, 'The top-rated take of this song.') }) : null; };
    for (const r of R.F.stats.top) { const m = take(r.song); if (m) return m; }
    if (!playsCache.has(R.d)) {
      const n = new Map();
      for (const s of R.d.countable()) for (const song of new Set(s.tracks.map((t) => t.song))) if (!R.d.records.isVehicle(song)) n.set(song, (n.get(song) || 0) + 1);
      playsCache.set(R.d, [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([song]) => song));
    }
    for (const song of playsCache.get(R.d)) { const m = take(song); if (m) return m; }
    return null;
  }

  // The reader's own best take: the strongest take of their best rated night with anything on tape. Strongest is
  // a take the archive marks as an all-timer, then the longest on tape, then the earlier. taken: the takes the
  // bookends already play, as show:k, which the reader's own song never repeats.
  function filmMoment(d, F, taken = new Set()) {
    const free = (x, k) => onTape(x, k) && d.isSong(x.tracks[k].song) && !taken.has(`${x.i}:${k}`);
    const s = [...F.sets].sort(byRating).find((x) => x.tracks.some((t, k) => free(x, k)));
    if (!s) return null;
    const rank = (k) => [s.tracks[k].allTimer ? 1 : 0, s.tracks[k].tapeSecs, -k];
    const best = s.tracks.reduce((b, t, k) => (free(s, k) && (b < 0 || greater(rank(k), rank(b))) ? k : b), -1);
    return moment(s, best, { say: 'Your best take on tape.' });
  }

  // What plays when moment m's tape will not come: the standard take of m's song, then its other takes on tape,
  // the better rated first; never m itself. nights: the reader's (other and moved are worked out against them).
  function backups(d, nights, m, n = BACKUPS) {
    if (!m || m.carry) return [];
    const song = m.show.tracks[m.k].song, mine = new Set(nights.map((s) => s.i)), takes = takesOf(d, song);
    return takes.filter((x) => !(x.s.i === m.show.i && x.k === m.k)).slice(0, n)
      .map((x) => moment(x.s, x.k, { canon: x === takes[0], other: !mine.has(x.s.i), moved: mine.has(x.s.i) }));
  }

  // ---- the kind of fan ----

  // The facts the kinds read: nights, years, whether most nights fell in the Sammy era (a tie goes to the later
  // era, as the fan's colour does), states and miles from the where card, and the segue share over the band's.
  function factsOf(F, cards) {
    const top = [...F.eras].sort((a, b) => b.n - a.n || b.k - a.k)[0];
    const share = F.stats.vsBand.segueShare;
    return { nights: F.att.length, years: F.stats.years, sammy: !!top && top.drums === HUB.lineup.eras[0].drums,
      states: cards.where ? cards.where.states : 0, miles: cards.where ? cards.where.miles : 0,
      segueLift: share && share.band ? share.mine / share.band : 0 };
  }

  const kindOf = (F, cards) => { const x = factsOf(F, cards); return KINDS.find((c) => c.fits(x)); };

  // The kind's two songs, leaving out the reader's own song: the spare steps in for it. What is left over backs
  // the two up.
  function categorySongs(R, kd, own) {
    const T = (p) => songIdOf(R.ctx.data.songs, p.song);
    const pins = kd.songs.filter((p) => !own || T(p) == null || T(p) !== own.show.tracks[own.k].song);
    return { one: pins[0], two: pins[1], spare: pins[2] || null };
  }

  function part(R, id, m, extra = []) {
    const seen = new Set(), cands = [];
    for (const x of [...extra, ...backups(R.d, R.F.att, m)]) {
      const key = `${x.show.i}:${x.k}`;
      if (m && key === `${m.show.i}:${m.k}`) continue;
      if (!seen.has(key)) { seen.add(key); cands.push(x); }
    }
    return Object.freeze({ part: id, moment: m, backups: Object.freeze(cands) });
  }

  // The six parts, in order. ends: the bookends' takes; own: the reader's own best take, the middle song.
  function partsOf(R, kd, ends, own) {
    const { one, two, spare } = categorySongs(R, kd, own);
    const say = `Your ${kd.name} soundtrack.`;
    const spareM = spare && pinned(R, spare, say);
    const fallback = anthem(R);
    const cat = (p) => (p && pinned(R, p, say)) || spareM || fallback;
    const ms = { open: ends.open || fallback, one: cat(one), own: own || fallback,
      two: cat(two), remember: ends.remember || fallback, close: ends.close || fallback };
    const sp = (m) => (spareM && m !== spareM ? [spareM] : []);
    return Object.freeze([part(R, 'open', ms.open), part(R, 'one', ms.one, sp(ms.one)), part(R, 'own', ms.own),
      part(R, 'two', ms.two, sp(ms.two)), part(R, 'remember', ms.remember), part(R, 'close', ms.close)]);
  }

  // Each card's moment: the first card of a part the story holds brings the part's song in, the rest carry it.
  function momentsOf(cards, parts) {
    const by = Object.fromEntries(parts.map((p) => [p.part, p.moment])), out = {}, begun = new Set();
    for (const id of Object.keys(PARTS)) {
      if (!cards[id]) continue;
      const p = PARTS[id];
      out[id] = by[p] && begun.has(p) ? CARRY : by[p];
      begun.add(p);
    }
    return out;
  }

  // F: the reader's facts (att, sets, stats, eras); cards: their cards by id, a missing card null.
  function score(ctx, F, cards) {
    const R = { ctx, d: ctx.derived, F, mine: new Set(F.att.map((s) => s.i)) };
    const ends = { open: pinned(R, OPEN, 'Every soundtrack opens on this take.'),
      remember: pinned(R, REMEMBER, 'Every soundtrack looks back on this take.'), close: pinned(R, CLOSE, 'Every soundtrack closes on this take.') };
    const taken = new Set(Object.values(ends).filter(Boolean).map((m) => `${m.show.i}:${m.k}`));
    const tape = filmMoment(R.d, F), own = tape && taken.has(`${tape.show.i}:${tape.k}`) ? filmMoment(R.d, F, taken) : tape;
    const kd = kindOf(F, cards), parts = partsOf(R, kd, ends, own);
    return Object.freeze({ kind: Object.freeze({ id: kd.id, name: kd.name }), parts, moments: momentsOf(cards, parts), tape });
  }

  HUB.crackedSoundtrack = Object.freeze({ score, backups, takesOf, CARRY, KINDS, PARTS, OPEN, REMEMBER, CLOSE });
})();
