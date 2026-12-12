// Bisco Cracked's facts: what a reader's own marked nights add up to, card by card, and the
// moment on tape each card plays. The cards read their counts from stats() here. Nothing here draws, and nothing
// leaves the browser.
//
// HUB.crackedFacts(ctx, nights, { year, today }) returns { year, nights, stats, cards, tape }; today (the
// reader's local date, YYYY-MM-DD, by default) is where the white whale's next chance is looked for. cards holds the
// thirteen cards by id, in story order (CARDS); a card is null when its rule below is not met, so a
// short list gets a short story and no card reads a fact off too small a sample:
//   nights, first, where      one night or more
//   hours                     one night with a setlist and song lengths
//   segues                    one segue at the reader's nights
//   missed                    a night they were not at that reads like one they were
//   songs                     three nights with setlists; songs.follows needs a song heard 3 times
//   bustOuts, versions        at least one to show
//   drums                     nights under two drummers, or a Triscuits or Mega-Biscuits night;
//                             otherwise the one drummer folds into nights.drummer
//   rarest                    three nights the rarity score can rate
//   whale                     the white whale exists, at one expected catch or more
//   card                      one night or more
// A card's moment is the tape it plays: { show, k, cue, other, moved, canon } where cue is 'jam' (inside the
// music, never in a track's first or last stretch: see HUB.tapeCue) or, for the segue card's transition,
// 'tail' (the last TAIL_SECS seconds, running into the next song), other marks a night the reader was
// not at, and moved a stand-in night of theirs when the one the card is about has no tape. CARRY
// means the music carries on from the card before. canon marks the standard take of a song, its top-rated take:
// a card named for a Biscuits song (TUNES, the song on its ♪ line) plays that song's standard take, the same for
// every reader, unless the card is about a take of its own (hours, songs, segues, bustOuts, versions, rarest,
// whale). The songs card plays the standard take of the song it is about, and any card whose own night or take has no tape plays the
// standard take of that card's song, so no card is quiet by design. A card is silent (null) only when nothing in
// the archive is on tape. Every other moment is tied to one night or one take, played from the reader's own tape
// where there is one: what a TUNES card plays when its song has no take on tape. tape is the film's moment (biscuits-cracked-film.js): the strongest
// take of the reader's best rated night on tape, cue 'jam'; the Photograph plays it where Photograph has no take on tape. backups(d, nights, m)
// is what plays when m's tape will not come: the standard take of m's song, then its other takes on tape.
(function () {
  const TOP_N = 8;
  const FOLLOW_MIN = 3;        // the fewest nights a song is heard on before it can follow you
  const FOLLOW_LIFT = 1.25;    // how far over the band's own rate it must run
  const SONGS_SETLISTS = 3;    // nights with setlists the "your songs" card needs
  const MISSED_PER = 5;        // look-alikes asked for per night when finding the night you missed
  const RAREST_MIN = 3;        // scored nights the rarest-night card needs before it ranks one
  const WHALE_MIN = 1;         // expected catches before a song the reader never heard is a white whale
  const TAIL_SECS = 20;
  const CARRY = Object.freeze({ carry: true });
  const CARDS = Object.freeze(['nights', 'first', 'hours', 'songs', 'segues', 'bustOuts', 'versions', 'drums', 'rarest',
    'where', 'whale', 'missed', 'card']);
  const DRUMMERS = Object.freeze({ 'Sam Altman': 'Sammy', 'Allen Aucoin': 'Allen', 'Marlon Lewis': 'Marlon' });
  // The Biscuits song each card is named for: the card's ♪ line (biscuits-cracked-cards.js) and, on every card but the
  // ones about a take of their own (OWN_TAKE), the song it plays, as that song's top-rated take. The songs card's
  // song depends on the reader, so it has none here.
  const TUNES = Object.freeze({ nights: 'Home Again', first: 'The Overture', hours: 'Basis for a Day',
    segues: 'Little Shimmy in a Conga Line', bustOuts: 'Resurrection', versions: 'Jigsaw Earth', drums: 'Boom Shanker',
    rarest: 'Spacebirdmatingcall', where: 'Magellan', whale: 'Above the Waves', missed: 'Mirrors', card: 'Photograph' });
  const OWN_TAKE = Object.freeze(new Set(['hours', 'songs', 'segues', 'bustOuts', 'versions', 'rarest', 'whale']));
  const archiveCache = new WeakMap();   // band-wide figures, once per archive

  // ---- the figures ----

  // The rarest segue in one show, compared against the best found so far.
  function rarestSegue(d, show, best) {
    let out = best;
    for (let k = 0; k < show.tracks.length - 1; k++) {
      if (!d.segueAt(show, k)) continue;
      const a = show.tracks[k].song, b = show.tracks[k + 1].song, c = d.pairs().count(a, b);
      if (c && (!out || c < out.c)) out = { a, b, c, show };
    }
    return out;
  }

  function byYearRows(ctx, att) {
    const counts = new Map();
    for (const s of att) counts.set(s.year, (counts.get(s.year) || 0) + 1);
    const { Y0, Y1 } = ctx.derived.range();
    const rows = [];
    for (let y = Y0; y <= Y1; y++) rows.push({ y, n: counts.get(y) || 0 });
    return rows;
  }

  // The band-wide side of "You vs the band": the same four figures the reader's own shows give,
  // taken over the whole archive instead. Nothing here depends on what's marked.
  function archiveFigures(d) {
    if (archiveCache.has(d)) return archiveCache.get(d);
    const t = d.totals();
    let wSum = 0, votes = 0, busts = 0;
    for (const s of d.countable()) {
      if (s.votes) { wSum += s.avg * s.votes; votes += s.votes; }
      busts += d.bustOutsFor(s).size;
    }
    const out = {
      segueShare: t.tracks ? t.segues / t.tracks : null,
      rating: votes ? wSum / votes : null,
      perNight: t.setlists ? t.tracks / t.setlists : null,
      bustRate: t.shows ? (busts / t.shows) * 100 : null,
    };
    archiveCache.set(d, out);
    return out;
  }

  // How the reader's own marked shows compare to the band-wide figures above.
  function vsBand(d, att, segues, tracks, bustCount) {
    const band = archiveFigures(d);
    const setlisted = att.filter((s) => s.tracks.length);
    let wSum = 0, votes = 0;
    for (const s of att) if (s.votes) { wSum += s.avg * s.votes; votes += s.votes; }
    return {
      segueShare: tracks ? { mine: segues / tracks, band: band.segueShare } : null,
      rating: votes ? { mine: wSum / votes, band: band.rating } : null,
      perNight: setlisted.length ? { mine: tracks / setlisted.length, band: band.perNight } : null,
      bustRate: att.length ? { mine: (bustCount / att.length) * 100, band: band.bustRate } : null,
    };
  }

  // Debuts, one-offs, finished "unfinished" pairs and sandwiches the reader was there for, read off
  // the Record book's own boards. The board lists every return of a song inside one unbroken chain
  // as a row, so a song that wraps round twice (A > B > A > C > A) is two rows there; here it is one
  // sandwich, counted once per chain. A sandwich inside a sandwich still counts as its own, as the
  // board says.
  function rarities(d, marked) {
    const r = d.records;
    const debuts = r.debutNights().filter((x) => marked.has(x.show.i)).reduce((a, x) => a + x.songs.length, 0);
    const oneOffs = r.oneOffs().filter((x) => marked.has(x.show.i)).length;
    const unfinished = d.unfinished().filter((row) => marked.has(row.from.i) && marked.has(row.to.i)).length;
    const mine = r.biggestSandwiches().filter((x) => marked.has(x.show.i));
    const sandwiches = new Set(mine.map((x) => `${x.show.i}:${chainStart(d, x.show, x.from)}:${x.bread}`)).size;
    return { debuts, oneOffs, unfinished, sandwiches, sandwichNights: new Set(mine.map((x) => x.show.i)).size };
  }

  // The first track of the unbroken chain that holds track k.
  function chainStart(d, show, k) {
    let at = k;
    while (at > 0 && d.segueAt(show, at - 1)) at--;
    return at;
  }

  // What the shows the reader marked add up to. Plays count shows, not
  // setlist entries, as the rest of the page does.
  function stats(ctx, att) {
    const d = ctx.derived;
    const venues = new Set(), years = new Set(), heard = new Map(), marked = new Set(), busts = [];
    let returns = 0, rare = null, segues = 0, tracks = 0;
    for (const s of att) {
      venues.add(s.venue);
      years.add(s.year);
      marked.add(s.i);
      returns += d.returns(s).length;
      tracks += s.tracks.length;
      for (let k = 0; k < s.tracks.length - 1; k++) if (d.segueAt(s, k)) segues++;
      const bo = d.bustOutsFor(s);
      for (const song of new Set(s.tracks.map((t) => t.song))) {
        heard.set(song, (heard.get(song) || 0) + 1);
        if (bo.has(song)) busts.push({ song, len: bo.get(song), show: s });
      }
      rare = rarestSegue(d, s, rare);
    }
    const top = [...heard].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, TOP_N).map(([song, n]) => ({ song, n }));
    return {
      shows: att.length, venues: venues.size, years: years.size, songs: heard.size, segues, tracks,
      byYear: byYearRows(ctx, att), top, most: top[0] || null, returns, rare,
      busts: busts.sort((a, b) => b.len - a.len || a.show.i - b.show.i),
      runs: d.runs().map((run) => ({ run, caught: run.shows.filter((s) => marked.has(s.i)).length })).filter((r) => r.caught)
        .sort((a, b) => b.caught - a.caught || b.run.nights - a.run.nights || (a.run.from < b.run.from ? -1 : 1)),
      first: att[0] || null,
      whale: d.whiteWhale(att),
      vsBand: vsBand(d, att, segues, tracks, busts.length),
      rarities: rarities(d, marked),
    };
  }

  // ---- the moment on tape ----

  const onTape = (s, k) => !!(s && s.source && k >= 0 && s.tracks[k] && s.tracks[k].tapeSecs);
  const kOf = (s, song) => s.tracks.findIndex((t) => t.song === song);
  const firstOnTape = (s) => s.tracks.findIndex((t, k) => onTape(s, k));
  const byRating = (a, b) => (b.cal || 0) - (a.cal || 0) || a.i - b.i;
  const moment = (show, k, cue = 'jam', o = {}) => Object.freeze({ show, k, cue, other: !!o.other, moved: !!o.moved, canon: !!o.canon });
  const takesCache = new WeakMap();   // every take of each song on tape, best first, once per archive
  const BACKUPS = 3;                  // takes of a song tried after the one a card asked for
  const greater = (a, b) => { for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return a[n] > b[n]; return false; };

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

  // The standard take of a song, the same for every reader (takesOf's first). Marked other when it is not one
  // of the reader's nights.
  function canonMoment(F, d, song) {
    const c = song == null ? null : takesOf(d, song)[0];
    return c ? moment(c.s, c.k, 'jam', { canon: true, other: !F.att.includes(c.s) }) : null;
  }

  // The song a card falls back on when nothing else of its own is on tape: the reader's most heard song with a
  // take on tape, else the band's most played one. Only an archive with nothing on tape leaves it silent.
  const playsCache = new WeakMap();
  function anthem(F, d) {
    for (const r of F.stats.top) { const m = canonMoment(F, d, r.song); if (m) return m; }
    if (!playsCache.has(d)) {
      const n = new Map();
      for (const s of d.countable()) for (const song of new Set(s.tracks.map((t) => t.song))) if (!d.records.isVehicle(song)) n.set(song, (n.get(song) || 0) + 1);
      playsCache.set(d, [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([song]) => song));
    }
    for (const song of playsCache.get(d)) { const m = canonMoment(F, d, song); if (m) return m; }
    return null;
  }

  // A card's own moment, else the standard take of each of its songs in turn, else the anthem.
  function standIn(F, d, own, songs) {
    if (own) return own;
    for (const song of songs) { const m = canonMoment(F, d, song); if (m) return m; }
    return anthem(F, d);
  }

  // A song's id in this archive, by its title; undefined when the archive has no such song.
  const idsCache = new WeakMap();
  function songIdOf(songs, title) {
    if (!idsCache.has(songs)) idsCache.set(songs, new Map(songs.map((x) => [x.title, x.i])));
    return idsCache.get(songs).get(title);
  }

  // A card named for a song plays that song's top-rated take, the same for every reader; a card about a take of its
  // own keeps it. Where the song has no take on tape the card keeps what it found for itself.
  function tuned(F, ctx, id, card) {
    if (!card || OWN_TAKE.has(id) || !TUNES[id]) return card;
    const m = canonMoment(F, ctx.derived, songIdOf(ctx.data.songs, TUNES[id]));
    return m ? { ...card, moment: m } : card;
  }

  // What plays when moment m's tape will not come: the standard take of m's song, then its other takes on tape,
  // the better rated first; never m itself. nights: the reader's (other and moved are worked out against them).
  function backups(d, nights, m, n = BACKUPS) {
    if (!m || m.carry) return [];
    const song = m.show.tracks[m.k].song, mine = new Set(nights.map((s) => s.i));
    return takesOf(d, song).filter((x) => !(x.s.i === m.show.i && x.k === m.k)).slice(0, n)
      .map((x, j) => moment(x.s, x.k, 'jam', { canon: j === 0 && x === takesOf(d, song)[0], other: !mine.has(x.s.i), moved: mine.has(x.s.i) }));
  }

  // One of the reader's own nights with this song on tape: the take asked for, or their best rated night.
  function songMoment(F, song, cue, prefer) {
    if (prefer && onTape(prefer.show, prefer.k)) return moment(prefer.show, prefer.k, cue);
    const alt = [...F.sets].sort(byRating).find((s) => onTape(s, kOf(s, song)));
    return alt ? moment(alt, kOf(alt, song), cue, { moved: !!prefer }) : null;
  }

  // The film's tape: the strongest take of the reader's top night, their best rated night with anything on tape.
  // Strongest is a take the archive marks as an all-timer, then the longest on tape, then the earlier.
  function filmMoment(F) {
    const s = [...F.sets].sort(byRating).find((x) => firstOnTape(x) >= 0);
    if (!s) return null;
    const rank = (k) => [s.tracks[k].allTimer ? 1 : 0, s.tracks[k].tapeSecs, -k];
    const best = s.tracks.reduce((b, t, k) => (onTape(s, k) && (b < 0 || greater(rank(k), rank(b))) ? k : b), -1);
    return moment(s, best);
  }

  function openerMoment(shows, o) {
    const s = shows.find((x) => firstOnTape(x) >= 0);
    return s ? moment(s, firstOnTape(s), 'jam', o) : null;
  }

  // ---- the cards ----

  const pad = (n) => String(n).padStart(2, '0');
  const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const place = (s) => s.venue.city + '|' + s.venue.state;

  function nightsCard(F, ctx) {
    const scope = ctx.derived.countable().filter((s) => F.year == null || s.year === F.year);
    const states = new Set(F.att.map((s) => s.venue.state).filter(Boolean));
    return {
      nights: F.att.length, rooms: F.stats.venues, towns: new Set(F.att.map(place)).size, states: states.size, years: F.stats.years,
      share: scope.length ? F.att.filter((s) => s.countable).length / scope.length : 0, of: scope.length,
      drummer: F.drums ? null : (F.eras[0] || null),
      moment: standIn(F, ctx.derived, openerMoment([...F.sets].sort(byRating)), F.sets.length ? [[...F.sets].sort(byRating)[0].tracks[0].song] : []),
    };
  }

  function firstCard(F, d) {
    const s = F.att[0];
    const own = firstOnTape(s) >= 0 ? moment(s, firstOnTape(s)) : openerMoment(F.att, { moved: true });
    return { show: s, moment: standIn(F, d, own, s.tracks.length ? [s.tracks[0].song] : []) };
  }

  function hoursCard(F, d) {
    let secs = 0, timed = 0, tracks = 0, take = null;
    const lens = [];
    for (const s of F.att) {
      secs += s.secs; timed += s.timed; tracks += s.tracks.length;
      for (const t of s.tracks) {
        if (!t.secs) continue;
        lens.push(t.secs);
        if (!d.records.isVehicle(t.song) && (!take || t.secs > take.secs)) take = { song: t.song, show: s, k: t.k, secs: t.secs, relisten: t.relisten };
      }
    }
    if (!secs) return null;
    lens.sort((a, b) => a - b);
    return { secs, hours: secs / 3600, days: secs / 86400, timed, tracks, take, typical: lens[lens.length >> 1],
      moment: standIn(F, d, take ? songMoment(F, take.song, 'jam', take) : null, take ? [take.song] : []) };
  }

  // The song that follows you: heard on FOLLOW_MIN nights or more, and most often against the
  // band's own rate over those same nights (the white whale's arithmetic turned round).
  function follows(F, d) {
    const sy = d.songYearly(), pool = new Map();
    for (const s of d.countable()) if (s.tracks.length) pool.set(s.year, (pool.get(s.year) || 0) + 1);
    const heard = new Map();
    for (const s of F.sets) for (const song of new Set(s.tracks.map((t) => t.song))) heard.set(song, (heard.get(song) || 0) + 1);
    const rows = [];
    for (const [song, n] of heard) {
      if (n < FOLLOW_MIN || d.records.isVehicle(song)) continue;
      let expected = 0;
      for (const s of F.sets) expected += ((sy.get(song) && sy.get(song).get(s.year)) || 0) / (pool.get(s.year) || 1);
      if (expected > 0 && n / expected >= FOLLOW_LIFT) rows.push({ song, n, expected });
    }
    rows.sort((a, b) => b.n / b.expected - a.n / a.expected || b.n - a.n || a.song - b.song);
    return rows[0] || null;
  }

  function songsCard(F, d) {
    if (F.sets.length < SONGS_SETLISTS) return null;
    const f = follows(F, d);
    return { songs: F.stats.songs, top: F.stats.top.slice(0, 5), follows: f,
      // A card about a song in general plays that song's standard take, the same for everyone.
      moment: standIn(F, d, canonMoment(F, d, (f || F.stats.most).song), []) };
  }

  // The longest unbroken run of segues in one show: its first track and how many songs it holds.
  function chainOf(d, show) {
    let best = { k0: 0, len: 0 }, k0 = 0;
    for (let k = 0; k < show.tracks.length; k++) {
      if (d.segueAt(show, k)) continue;
      if (k - k0 + 1 > best.len) best = { k0, len: k - k0 + 1 };
      k0 = k + 1;
    }
    return best;
  }

  function seguesCard(F, d) {
    if (!F.stats.segues) return null;
    let once = 0, chain = null;
    for (const s of F.sets) {
      for (let k = 0; k < s.tracks.length - 1; k++) {
        if (d.segueAt(s, k) && d.pairs().count(s.tracks[k].song, s.tracks[k + 1].song) === 1) once++;
      }
      const c = chainOf(d, s);
      if (!chain || c.len > chain.len) chain = { show: s, k0: c.k0, len: c.len };
    }
    const songs = chain.show.tracks.slice(chain.k0, chain.k0 + chain.len).map((t) => t.song);
    return { segues: F.stats.segues, share: F.stats.vsBand.segueShare, once, chain: { ...chain, songs },
      moment: standIn(F, d, segueMoment(F, d, chain, songs), songs) };
  }

  // The segue card plays a real transition, from the last TAIL_SECS seconds of a song into the next: the first
  // segue of the reader's longest run; else the first of their longest run on tape; else that first segue (the
  // same two songs) at the best rated night that has it on tape.
  function segueMoment(F, d, chain, songs) {
    if (onTape(chain.show, chain.k0)) return moment(chain.show, chain.k0, 'tail');
    let best = null;
    for (const s of F.sets) {
      for (let k = 0; k < s.tracks.length - 1; k++) {
        if (!d.segueAt(s, k) || !onTape(s, k)) continue;
        let len = 1;
        while (k + len < s.tracks.length && d.segueAt(s, k + len - 1)) len++;
        if (!best || len > best.len) best = { s, k, len };
      }
    }
    if (best) return moment(best.s, best.k, 'tail', { moved: true });
    if (songs.length < 2) return null;
    const same = (s, k) => s.tracks[k + 1] && s.tracks[k + 1].song === songs[1] && d.segueAt(s, k);
    const x = takesOf(d, songs[0]).find((t) => same(t.s, t.k));
    return x ? moment(x.s, x.k, 'tail', { other: !F.att.includes(x.s), moved: F.att.includes(x.s) }) : null;
  }

  function bustOutsCard(F, d) {
    const busts = F.stats.busts;
    if (!busts.length) return null;
    const x = busts.find((b) => onTape(b.show, kOf(b.show, b.song)));
    return { count: busts.length, busts, biggest: busts[0], moment: standIn(F, d, x ? moment(x.show, kOf(x.show, x.song)) : null, busts.map((b) => b.song)) };
  }

  // The source's own marks on each play, and songs left open: ones the reader heard opened and
  // finished on a later night they missed, and ones they saw both halves of.
  function versionsCard(F, d) {
    const M = HUB.MARKS, marked = new Set(F.att.map((s) => s.i));
    let inverted = 0, dyslexic = 0;
    for (const s of F.att) for (const t of s.tracks) { if (t.marks & M.inverted) inverted++; if (t.marks & M.dyslexic) dyslexic++; }
    const leftOpen = d.unfinished().filter((r) => marked.has(r.from.i) && !marked.has(r.to.i) && r.days >= 1);
    const closed = d.unfinished().filter((r) => marked.has(r.from.i) && marked.has(r.to.i)).length;
    if (!(inverted + dyslexic + leftOpen.length + closed)) return null;
    let m = null;
    const songs = [];
    for (const want of [M.inverted, M.dyslexic]) {
      for (const s of F.sets) {
        const k = s.tracks.findIndex((t, j) => (t.marks & want) && onTape(s, j));
        if (!m && k >= 0) m = moment(s, k);
        for (const t of s.tracks) if (t.marks & want) songs.push(t.song);
      }
    }
    return { inverted, dyslexic, leftOpen, closed, moment: standIn(F, d, m, [...songs, ...leftOpen.map((r) => r.song)]) };
  }

  // The drummer eras the reader's nights fall in, and their nights in the marked stretches.
  function eraCounts(F) {
    const eras = HUB.lineup.eras;
    const rows = eras.map((e, k) => ({ k, name: e.name, drums: e.drums, who: DRUMMERS[e.drums] || e.drums,
      n: F.att.filter((s) => HUB.eraOf(eras, s.date) === e).length })).filter((e) => e.n);
    const stretches = HUB.lineup.stretches.map((st) => ({ name: st.name, n: F.att.filter((s) => s.date >= st.first && s.date <= st.last).length }))
      .filter((s) => s.n);
    return { eras: rows, stretches };
  }

  function drumsCard(F) {
    if (!F.drums) return null;
    const peak = F.stats.byYear.filter((r) => r.n).sort((a, b) => b.n - a.n || a.y - b.y)[0];
    return { eras: F.eras, stretches: F.stretches, peak, moment: CARRY };
  }

  function rarestCard(F, d) {
    const rar = d.rarity();
    const scored = F.att.map((s) => rar.of(s)).filter(Boolean).sort((a, b) => b.avg - a.avg || a.show.i - b.show.i);
    if (scored.length < RAREST_MIN) return null;
    const r = scored[0];
    const rated = d.countable().filter((s) => s.votes >= 5).sort((a, b) => b.cal - a.cal || a.i - b.i);
    const best = F.att.filter((s) => s.countable && s.votes >= 5).sort((a, b) => b.cal - a.cal || a.i - b.i)[0];
    const own = onTape(r.show, r.k) ? moment(r.show, r.k) : (firstOnTape(r.show) >= 0 ? moment(r.show, firstOnTape(r.show)) : null);
    const deep = standIn(F, d, own, [r.top]);
    return {
      show: r.show, avg: r.avg, top: r.top, k: r.k, longest: r.longest, rank: rar.ranked.indexOf(r) + 1, of: rar.ranked.length,
      best: best ? { show: best, rank: rated.indexOf(best) + 1, of: rated.length } : null,
      allTimers: F.att.reduce((a, s) => a + s.allTimers, 0), allTimerNights: F.att.filter((s) => s.allTimers).length,
      moment: deep,
    };
  }

  // Great-circle miles between two placed venues.
  function miles(a, b) {
    const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r;
    const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2;
    return 3959 * 2 * Math.asin(Math.sqrt(x));
  }

  function whereCard(F) {
    const placed = F.att.filter((s) => s.venue.lat != null && s.venue.lon != null);
    let total = 0;
    for (let j = 1; j < placed.length; j++) total += miles(placed[j - 1].venue, placed[j].venue);
    return { states: new Set(F.att.map((s) => s.venue.state).filter(Boolean)).size, towns: new Set(F.att.map(place)).size,
      placed, miles: total, moment: CARRY };
  }

  function whaleCard(F, ctx, today) {
    const w = F.stats.whale;
    if (!w || w.expected < WHALE_MIN) return null;
    const s = ctx.derived.countable().filter((x) => onTape(x, kOf(x, w.song))).sort(byRating)[0];
    const next = (ctx.data.upcoming || []).find((u) => u.date >= today) || null;
    return { song: w.song, expected: w.expected, next, moment: standIn(F, ctx.derived, s ? moment(s, kOf(s, w.song), 'jam', { other: true }) : null, []) };
  }

  // The night you missed: of the nights the reader was not at, the one whose setlist reads most like
  // the ones they were at, summed over every one of their nights' closest look-alikes.
  function missedCard(F, d) {
    const marked = new Set(F.att.map((s) => s.i)), votes = new Map();
    for (const s of F.sets) {
      for (const r of d.closest(s, MISSED_PER)) {
        if (marked.has(r.show.i)) continue;
        const v = votes.get(r.show.i) || { show: r.show, sum: 0, top: 0, like: null, songs: 0, segues: 0 };
        const next = r.score > v.top ? { top: r.score, like: s, songs: r.songs, segues: r.segues } : {};
        votes.set(r.show.i, { ...v, ...next, sum: v.sum + r.score });
      }
    }
    const m = [...votes.values()].sort((a, b) => b.sum - a.sum || a.show.i - b.show.i)[0];
    if (!m) return null;
    const k = firstOnTape(m.show);
    return { show: m.show, like: m.like, songs: m.songs, segues: m.segues, score: m.sum,
      moment: standIn(F, d, k >= 0 ? moment(m.show, k, 'jam', { other: true }) : null, m.show.tracks.map((t) => t.song)) };
  }

  // The share picture's figures: five numbers and the most-heard song. Where Photograph has no take on tape it plays
  // the film's tape, the strongest take of the reader's top night.
  function cardCard(F, cards, d) {
    return { nights: F.att.length, rooms: F.stats.venues, songs: F.stats.songs,
      hours: cards.hours ? cards.hours.hours : null, segues: F.stats.segues, bustOuts: F.stats.busts.length,
      most: F.stats.most, eras: F.eras, moment: standIn(F, d, filmMoment(F), []) };
  }

  function crackedFacts(ctx, nights, { year = null, today = localDay(new Date()) } = {}) {
    const d = ctx.derived;
    const att = [...nights].filter((s) => year == null || s.year === year).sort((a, b) => a.i - b.i);
    const st = stats(ctx, att);
    const { eras, stretches } = eraCounts({ att });
    const F = { att, year, stats: st, sets: att.filter((s) => s.tracks.length), eras, stretches,
      drums: eras.length > 1 || stretches.length > 0 };
    if (!att.length) return Object.freeze({ year, nights: att, stats: st, cards: Object.freeze(Object.fromEntries(CARDS.map((c) => [c, null]))), tape: null });
    const cards = {
      nights: nightsCard(F, ctx), first: firstCard(F, d), hours: hoursCard(F, d), songs: songsCard(F, d),
      segues: seguesCard(F, d), bustOuts: bustOutsCard(F, d), versions: versionsCard(F, d), drums: drumsCard(F),
      rarest: rarestCard(F, d), where: whereCard(F), whale: whaleCard(F, ctx, today), missed: missedCard(F, d),
    };
    const all = { ...cards, card: cardCard(F, cards, d) };
    const out = Object.fromEntries(CARDS.map((id) => [id, tuned(F, ctx, id, all[id])]));
    return Object.freeze({ year, nights: att, stats: st, cards: Object.freeze(out), tape: filmMoment(F) });
  }

  HUB.crackedFacts = Object.freeze(Object.assign(crackedFacts, { stats, backups, CARDS, CARRY, TAIL_SECS, FOLLOW_MIN, TUNES }));
})();
