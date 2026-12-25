// Memoized selectors shared by every module. Computed once on first use.
// Show counts use countable shows only (1,925). Song-structure facts (segues, pairs, returns, gaps)
// use every setlist in the archive, as the archive's own v_segues view does.
const BUSTOUT = 100;      // a play that followed this many setlists or more without the song
const SIMILAR_MIN = 5;    // the fewest distinct songs a setlist needs to be worth comparing
const NO_BUSTS = new Map();
const NO_ROWS = Object.freeze([]);
// Jam vehicles and placeholders are not songs that get finished.
const VEHICLE = /\bJam\b|Drum|^unknown$|Medley|Soundcheck|Countdown|Improv/;
const dayNumber = (s) => Date.parse(s.date + 'T00:00:00Z') / 864e5;

HUB.makeDerived = function makeDerived(D) {
  const memo = new Map();
  const once = (key, fn) => () => { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };

  const countable = once('countable', () => D.shows.filter((s) => s.countable));
  const setlists = once('setlists', () => D.shows.filter((s) => s.tracks.length));

  // The drum jam some setlists list (core/drum-jam.js) is no song: these leave it out of a show's songs.
  const isSong = (song) => HUB.drumJam.isSong(D.songs[song]);
  function songsOf(show) {
    const k = 'songs' + show.i;
    if (!memo.has(k)) memo.set(k, show.tracks.every((t) => isSong(t.song)) ? show.tracks : Object.freeze(show.tracks.filter((t) => isSong(t.song))));
    return memo.get(k);
  }

  // How many of a show's songs the source marks as all-timers.
  const allTimerCounts = once('allTimerCounts', () => D.shows.map((s) => songsOf(s).filter((t) => t.allTimer).length));
  const allTimersIn = (show) => allTimerCounts()[show.i];

  function returns(show) {
    const k = 'ret' + show.i;
    if (!memo.has(k)) {
      const last = new Map(), arcs = [];
      for (const t of songsOf(show)) {
        if (last.has(t.song)) arcs.push([last.get(t.song), t.k]);
        last.set(t.song, t.k);
      }
      memo.set(k, arcs);
    }
    return memo.get(k);
  }
  // A segue joins two songs in the same set.
  function segueAt(show, k) {
    const t = show.tracks[k], n = show.tracks[k + 1];
    return !!(t && n && t.segue && t.set === n.set);
  }
  // Whether the song at k ran on into another song with no stop, straight or through a drum jam. This is what
  // every count of segued songs goes by; which song it ran into is pairs(), straight only.
  function songSegueAt(show, k) {
    if (!isSong(show.tracks[k].song)) return false;
    let at = k;
    while (segueAt(show, at)) { at++; if (isSong(show.tracks[at].song)) return true; }
    return false;
  }
  const seguedSongs = (show) => songsOf(show).reduce((n, t) => n + (songSegueAt(show, t.k) ? 1 : 0), 0);

  // Every counted night played on one calendar date (MM-DD), any year, and the one to open: the best
  // rated when two or more of its setlists have 5+ votes to compare, else the latest setlist.
  function onThisDay(mmdd) {
    const shows = countable().filter((s) => s.date.slice(5) === mmdd);
    const sets = shows.filter((s) => s.tracks.length), rated = sets.filter((s) => s.votes >= 5);
    const best = rated.length >= 2 ? rated.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
    return Object.freeze({ shows, sets, best, open: best || sets.at(-1) || null });
  }

  const totals = once('totals', () => {
    let tracks = 0, segues = 0, withReturn = 0;
    for (const s of setlists()) {
      tracks += songsOf(s).length;
      segues += seguedSongs(s);
      if (returns(s).length) withReturn++;
    }
    return { shows: countable().length, songs: D.songs.filter((_, i) => isSong(i)).length, tracks, segues, setlists: setlists().length, withReturn };
  });

  const pairs = once('pairs', () => {
    const m = new Map();
    for (const s of setlists()) {
      for (let k = 0; k < s.tracks.length - 1; k++) {
        if (!segueAt(s, k) || !isSong(s.tracks[k].song) || !isSong(s.tracks[k + 1].song)) continue;
        const key = s.tracks[k].song * 1024 + s.tracks[k + 1].song;
        m.set(key, (m.get(key) || 0) + 1);
      }
    }
    const list = [...m].map(([key, c]) => ({ a: Math.floor(key / 1024), b: key % 1024, c })).sort((x, y) => y.c - x.c);
    // count(a, b) saves a scan of the list when a caller asks about one pair at a time.
    return { list, once: list.filter((p) => p.c === 1).length, count: (a, b) => m.get(a * 1024 + b) || 0 };
  });

  function longestChain(show) {
    let best = 0, run = 0;
    for (let k = 0; k < show.tracks.length; k++) {
      if (isSong(show.tracks[k].song)) run++;
      if (!segueAt(show, k)) { best = Math.max(best, run); run = 0; }
    }
    return best;
  }

  // The first and last show year and date in the data, derived once so no view hardcodes the archive's span.
  const range = once('range', () => {
    let Y0 = Infinity, Y1 = -Infinity, first = '9999-12-31', last = '0000-01-01';
    for (const s of D.shows) {
      if (s.year < Y0) Y0 = s.year; if (s.year > Y1) Y1 = s.year;
      if (s.date < first) first = s.date; if (s.date > last) last = s.date;
    }
    return Object.freeze({ Y0, Y1, first, last });
  });

  // The drummer eras and the marked stretches (core/lineup.js) clamped to that span, each with the
  // stretch of a year axis its band covers.
  const eras = once('eras', () => HUB.eraSpans(HUB.lineup.eras, range()));
  const stretches = once('stretches', () => HUB.stretchSpans(HUB.lineup.stretches, range()));

  // A year's segue share is given only from this many songs on record; fewer is too thin to read.
  const SHARE_MIN = 40;
  const yearly = once('yearly', () => {
    const { Y0, Y1 } = range();
    const years = [];
    for (let y = Y0; y <= Y1; y++) years.push({ y, shows: 0, tracks: 0, segues: 0, chainSum: 0, setlists: 0, wSum: 0, votes: 0 });
    for (const s of D.shows) {
      const row = years[s.year - Y0];
      if (s.countable) row.shows++;
      if (s.countable && s.votes) { row.wSum += s.avg * s.votes; row.votes += s.votes; }
      if (!s.tracks.length) continue;
      row.setlists++;
      row.tracks += songsOf(s).length;
      row.segues += seguedSongs(s);
      row.chainSum += longestChain(s);
    }
    return years.map((r) => Object.freeze({ ...r, share: r.tracks >= SHARE_MIN ? r.segues / r.tracks : null,
      chain: r.setlists ? r.chainSum / r.setlists : null, rating: r.votes ? r.wSum / r.votes : null }));
  });

  // Plays per song per year: distinct countable shows containing the song.
  const songYearly = once('songYearly', () => {
    const m = new Map();
    for (const s of countable()) {
      for (const song of new Set(songsOf(s).map((t) => t.song))) {
        if (!m.has(song)) m.set(song, new Map());
        const ym = m.get(song);
        ym.set(s.year, (ym.get(s.year) || 0) + 1);
      }
    }
    return m;
  });

  // How often each song ran straight into the next: its plays and how many of them segued
  // (songSegueAt), over every setlist, as the other song-structure facts are counted.
  const seguesBySong = once('songSegues', () => {
    const m = new Map();
    for (const s of setlists()) {
      songsOf(s).forEach((t) => {
        const row = m.get(t.song) || { plays: 0, segued: 0 };
        m.set(t.song, { plays: row.plays + 1, segued: row.segued + (songSegueAt(s, t.k) ? 1 : 0) });
      });
    }
    return m;
  });

  // The first and most recent setlist each song appears in — debut and last played, read off
  // the setlists themselves rather than upstream, the same rule export.py's song_stats uses
  // (every exported setlist, countable or not; setlists() is already in date order).
  const songNights = once('songNights', () => {
    const m = new Map();
    for (const s of setlists()) {
      for (const song of new Set(songsOf(s).map((t) => t.song))) {
        const row = m.get(song);
        if (row) row.last = s; else m.set(song, { debut: s, last: s });
      }
    }
    return m;
  });

  // Covers grouped by the artist who wrote them: how many songs, how often played in all,
  // and the most recent of those songs' setlist appearances.
  const coversByArtist = once('coversByArtist', () => {
    const nights = songNights();
    const m = new Map();
    D.songs.forEach((song, i) => {
      if (song.kind !== 'cover') return;
      const row = m.get(song.author) || { artist: song.author, songs: 0, plays: 0, last: null };
      row.songs += 1;
      row.plays += song.timesPlayed;
      const night = nights.get(i);
      if (night && (!row.last || night.last.date > row.last.date)) row.last = night.last;
      m.set(song.author, row);
    });
    return [...m.values()].sort((a, b) => b.plays - a.plays || a.artist.localeCompare(b.artist));
  });

  // Every gap between consecutive appearances of a song, measured the way fans count it:
  // the setlists played strictly in between. Songs that left and came back together
  // (Help on the Way > Slipknot!) share one row.
  const gaps = once('gaps', () => {
    const list = setlists(), lastPos = new Map(), byRun = new Map();
    list.forEach((s, pos) => {
      for (const song of new Set(songsOf(s).map((t) => t.song))) {
        if (lastPos.has(song)) {
          const p = lastPos.get(song), key = p * 4096 + pos;
          const row = byRun.get(key);
          if (row) row.songs.push(song);
          else byRun.set(key, { song, len: pos - p - 1, from: list[p], to: s, fromPos: p, toPos: pos, songs: [song] });
        }
        lastPos.set(song, pos);
      }
    });
    return [...byRun.values()].sort((a, b) => b.len - a.len || a.song - b.song);
  });

  // A bust-out is a play that followed BUSTOUT setlists or more without the song.
  // Keyed by the show it landed in: song index -> how many setlists it sat out.
  const bustOuts = once('bustOuts', () => {
    const m = new Map();
    for (const g of gaps()) {
      if (g.len < BUSTOUT) continue;
      if (!m.has(g.to.i)) m.set(g.to.i, new Map());
      for (const song of g.songs) m.get(g.to.i).set(song, g.len);
    }
    return m;
  });
  function bustOutsFor(show) { return bustOuts().get(show.i) || NO_BUSTS; }

  // Multi-night runs: countable shows at one venue, each within a day of the last.
  // The archive names no runs, so a run is its venue and its dates.
  const runs = once('runs', () => {
    const out = [];
    let cur = [];
    const close = () => {
      if (cur.length > 1) out.push(Object.freeze({ i: out.length, shows: Object.freeze(cur), venue: cur[0].venue,
        from: cur[0].date, to: cur[cur.length - 1].date, nights: cur.length }));
      cur = [];
    };
    for (const s of countable()) {
      const last = cur[cur.length - 1];
      if (last && last.venue === s.venue && dayNumber(s) - dayNumber(last) <= 1) cur = [...cur, s];
      else { close(); cur = [s]; }
    }
    close();
    return out;
  });

  const runIndex = once('runIndex', () => {
    const m = new Map();
    for (const run of runs()) run.shows.forEach((s, k) => m.set(s.i, Object.freeze({ run, night: k + 1 })));
    return m;
  });
  function runOf(show) { return runIndex().get(show.i) || null; }

  // Distinct songs per setlist, for the similarity search.
  const songSets = once('songSets', () => new Map(setlists().map((s) => [s.i, new Set(songsOf(s).map((t) => t.song))])));

  // The nights whose song lists are closest to this one, by Jaccard similarity. Computed on
  // demand, about half a millisecond a show. Thin setlists are skipped: they match everything.
  function similar(show, n = 3) {
    const k = 'sim' + show.i + ':' + n;
    if (memo.has(k)) return memo.get(k);
    const sets = songSets(), mine = sets.get(show.i), out = [];
    if (mine && mine.size >= SIMILAR_MIN) {
      for (const other of setlists()) {
        const theirs = sets.get(other.i);
        if (other.i === show.i || theirs.size < SIMILAR_MIN) continue;
        let shared = 0;
        for (const song of mine) if (theirs.has(song)) shared++;
        if (shared) out.push({ show: other, shared, score: shared / (mine.size + theirs.size - shared) });
      }
      out.sort((a, b) => b.score - a.score || a.show.i - b.show.i);
    }
    const top = Object.freeze(out.slice(0, n));
    memo.set(k, top);
    return top;
  }

  const showByKey = once('showByKey', () => new Map(D.showKey.map((k, i) => [k, i])));

  // What tells apart a second (or later) performance on one date: "show N" from the showKey's
  // -N suffix, "extra set" for the VIP sets and radio sets the archive does not count toward the totals.
  function showSuffix(show) {
    const key = D.showKey[show.i];
    const parts = [];
    if (key !== show.date) parts.push(`show ${key.slice(show.date.length + 1)}`);
    if (!show.countable) parts.push('extra set');
    return parts.join(', ');
  }

  // Every performance with a length, per song, longest first: the source's own length, or the
  // relisten tape's where the source has none (relisten: true). One row per setlist entry, so a
  // song the band played twice in a night is two takes.
  const takes = once('takes', () => {
    const m = new Map();
    for (const s of setlists()) {
      for (const t of songsOf(s)) {
        if (!t.secs) continue;
        if (!m.has(t.song)) m.set(t.song, []);
        m.get(t.song).push(Object.freeze({ show: s, k: t.k, secs: t.secs, relisten: t.relisten }));
      }
    }
    for (const list of m.values()) list.sort((a, b) => b.secs - a.secs || a.show.i - b.show.i);
    return m;
  });

  // Every setlist entry per song, timed or not: the whole that takes() counts a part of.
  const entries = once('entries', () => {
    const m = new Map();
    for (const s of setlists()) for (const t of songsOf(s)) m.set(t.song, (m.get(t.song) || 0) + 1);
    return m;
  });

  // The longest takes of one song, or — with no song chosen — each song's own longest, ranked,
  // so the list reads as the longest jams on tape and not as one song's top twenty.
  function longest(song, n = 8) {
    if (song != null) return (takes().get(song) || []).slice(0, n);
    const k = 'longest' + n;
    if (!memo.has(k)) {
      memo.set(k, Object.freeze([...takes().values()].map((list) => list[0])
        .sort((a, b) => b.secs - a.secs || a.show.i - b.show.i).slice(0, n)));
    }
    return memo.get(k);
  }

  // How many of a night's songs have a length.
  const timedSongs = (show) => songsOf(show).filter((t) => t.secs).length;

  // How much of the archive has lengths at all, for the page to say so plainly.
  const timed = once('timed', () => {
    let tracks = 0, shows = 0, secs = 0, relisten = 0;
    for (const s of setlists()) {
      if (!s.timed) continue;
      shows++;
      tracks += timedSongs(s);
      secs += s.secs;
      relisten += songsOf(s).filter((t) => t.relisten).length;
    }
    return Object.freeze({ shows, tracks, secs, relisten, songs: takes().size });
  });

  // What counts as a finish. The earlier play is always marked unfinished; then either the source links the
  // later one to it and marks that ending only, or a setlist note names the finish (D.notedFinishes). A link
  // without both marks proves neither, so nothing else reads D.completions.
  const finishes = once('finishes', () => {
    const leftOpen = (c) => { const t = D.shows[c.open].tracks[c.openK]; return isSong(t.song) && t.marks & HUB.MARKS.unfinished; };
    const marked = D.completions.filter((c) => leftOpen(c) && D.shows[c.show].tracks[c.k].marks & HUB.MARKS.endingOnly);
    // A noted pair the source has since marked itself is one pair, not two.
    const held = (n) => marked.some((c) => c.open === n.open && c.openK === n.openK && c.show === n.show && c.k === n.k);
    return [...marked, ...D.notedFinishes.filter((n) => leftOpen(n) && !held(n))];
  });

  // Songs left unfinished one night with their finish marked or noted on a later one. Longest wait first.
  const unfinished = once('unfinished', () => {
    const at = new Map(setlists().map((s, pos) => [s.i, pos]));
    const out = finishes().map((c) => {
      const from = D.shows[c.open], to = D.shows[c.show], a = runOf(from), b = runOf(to);
      return Object.freeze({ song: from.tracks[c.openK].song, from, to, open: from.tracks[c.openK], ending: to.tracks[c.k],
        len: at.get(to.i) - at.get(from.i) - 1, days: dayNumber(to) - dayNumber(from), sameRun: !!(a && b && a.run === b.run) });
    });
    out.sort((a, b) => b.days - a.days || a.from.i - b.from.i || a.song - b.song);
    return Object.freeze(out);
  });

  // Whether a play marked unfinished got its ending later the same night: the song comes back in that show
  // marked ending only, or a setlist note says that play completed it (D.notedEndings).
  function finishedSameNight(show, k) {
    const t = show.tracks[k], M = HUB.MARKS;
    const ends = (x) => x.marks & M.endingOnly || D.notedEndings.some((n) => n.show === show.i && n.k === x.k);
    return !!(t.marks & M.unfinished) && show.tracks.some((x) => x.k > k && x.song === t.song && ends(x));
  }

  // Plays the source marks unfinished with no finish noted, on a later night or later the same one.
  const leftHanging = once('leftHanging', () => {
    const finished = new Set(finishes().map((c) => c.open * 64 + c.openK));
    const out = [];
    for (const s of setlists()) {
      for (const t of songsOf(s)) if (t.marks & HUB.MARKS.unfinished && !finished.has(s.i * 64 + t.k) && !finishedSameNight(s, t.k)) out.push(Object.freeze({ show: s, track: t }));
    }
    return Object.freeze(out);
  });

  // The unfinished pairs that touch one show, so a view drawing that night can name them.
  const unfinishedByShow = once('unfinishedByShow', () => {
    const m = new Map();
    const add = (i, row) => { if (!m.has(i)) m.set(i, []); m.get(i).push(row); };
    for (const row of unfinished()) { add(row.from.i, row); add(row.to.i, row); }
    return m;
  });
  function unfinishedFor(show) { return unfinishedByShow().get(show.i) || NO_ROWS; }

  // Countable setlists per year: the same pool songYearly counts plays from.
  const countableSetlistsByYear = once('countableSetlistsByYear', () => {
    const m = new Map();
    for (const s of countable()) if (s.tracks.length) m.set(s.year, (m.get(s.year) || 0) + 1);
    return m;
  });

  // The white whale: among songs the reader has never heard, the one with the most expected
  // catches over the marked shows that have a setlist. One show's expected catch is that song's
  // plays in its year divided by that year's countable setlists; the whale is the song with the
  // largest sum of those across the reader's shows. Marked shows with no setlist are left out of
  // both sides, since they can't say whether the song was heard. Jam vehicles are excluded, the
  // same test the Record book uses.
  function whiteWhale(att) {
    const known = att.filter((s) => s.tracks.length);
    const heard = new Set();
    for (const s of known) for (const t of s.tracks) heard.add(t.song);
    const sy = songYearly(), pool = countableSetlistsByYear();
    let best = null;
    for (let song = 0; song < D.songs.length; song++) {
      if (heard.has(song) || self.records.isVehicle(song)) continue;
      const byYear = sy.get(song);
      if (!byYear) continue;
      let expected = 0;
      for (const s of known) {
        const n = pool.get(s.year);
        if (n) expected += (byYear.get(s.year) || 0) / n;
      }
      if (expected > 0 && (!best || expected > best.expected)) best = { song, expected };
    }
    return best;
  }

  // Shows like this one, by TF-IDF over songs and segue pairs: core/similar.js.
  const { closest } = HUB.makeSimilar(D, songsOf);
  // Openers, closers and encores per song, and a year's typical night: core/set-stats.js.
  const { setPositions, typicalSetlist } = HUB.makeSetStats(D, songsOf, (song) => VEHICLE.test(D.songs[song].title));
  // Each night's rarity, the average gap of its songs, and the nights ranked by it: core/rarity.js.
  const rarity = once('rarity', () => HUB.makeRarity(setlists(), (song) => VEHICLE.test(D.songs[song].title)));
  // The all-timer nights, the deepest rooms and the hottest weekday, up to the charted frontier: core/all-timers.js.
  const allTimers = once('allTimers', () => HUB.makeAllTimers(setlists(), allTimersIn));
  // Who sat in, on which nights and songs, and the songs guests join most: core/guests.js.
  const guests = once('guests', () => HUB.makeGuests(D.shows, isSong));
  // The songs quoted inside other songs, which songs carry them, and Biscuits songs inside others: core/teases.js.
  const teases = once('teases', () => HUB.makeTeases(D.shows, isSong));
  // Each counted night as a glyph's facts, and the families of nights whose setlists read alike: core/fingerprints.js.
  const fingerprints = once('fingerprints', () => HUB.makeFingerprints(self, HUB.lineup.eras));

  const self = { countable, setlists, isSong, songsOf, timedSongs, onThisDay, returns, segueAt, songSegueAt, seguedSongs, totals, pairs, longestChain, yearly, songYearly,
    songSegues: seguesBySong, songNights, coversByArtist, gaps, bustOutsFor, rarity, allTimers, allTimersIn, guests, teases, fingerprints, runs, runOf, similar, closest, setPositions, typicalSetlist, showByKey, showSuffix, takes, entries,
    longest, timed, unfinished, unfinishedFor, finishedSameNight, leftHanging, whiteWhale, BUSTOUT, RARITY_MIN: HUB.makeRarity.SONGS_MIN,
    ROOM_MIN: HUB.makeAllTimers.ROOM_MIN, DAY_MIN: HUB.makeAllTimers.DAY_MIN, range, eras, stretches };
  // The record book's rankings live in records.js, beside this file rather than in it, and read
  // the selectors above so every board counts segues and shows the way the rest of the hub does.
  // whiteWhale needs records.isVehicle, so it is attached to this same object rather than a copy,
  // and returned frozen once that is in place.
  self.records = HUB.makeRecords(D, self);
  return Object.freeze(self);
};
