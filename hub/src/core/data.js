// Load data.json (schema v2), verify it against its own check block, decode once into frozen arrays.
(function () {
  const SET_NAMES = ['Set I', 'Set II', 'Set III', 'Set IV', 'Encore', 'Encore 2'];

  class DataError extends Error {
    constructor(kind, message) { super(message); this.kind = kind; }
  }

  // The archive's link field is free text (one reads "Sherwood Court Stage"); only a real https address becomes a link.
  const httpsOnly = (url) => (typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url) ? url : null);

  // discobiscuits.net's own page for a show or song. Its slug is the site's rule (export.py's
  // slugify) applied to what the page already shows; raw.pages names the few it cannot rebuild.
  // A show entry is the slug after the show's "date-" unless it starts with a date of its own.
  const SITE = 'https://discobiscuits.net/';
  const siteSlug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const named = (rows) => new Map((rows || []).filter(([, slug]) => /^[a-z0-9-]+$/.test(slug)));
  const DATED = /^\d{4}-\d\d-\d\d(-|$)/;

  function showPage(i, date, venue, slugs) {
    const slug = slugs.get(i);
    if (slug) return SITE + 'shows/' + (DATED.test(slug) ? slug : date + '-' + slug);
    return SITE + 'shows/' + siteSlug([date, venue.name, venue.city, venue.state].join(' '));
  }

  // The source's lineup for each night: who played and on what, in the source's own order, or null
  // for a night it gives none. Shipped as runs, [showIdx, lineupIdx] wherever the lineup changes.
  function lineups(raw) {
    const players = raw.players || [], plays = raw.instruments || [];
    const sets = (raw.lineups || []).map((row) => Object.freeze(Array.from({ length: row.length / 2 },
      (_, k) => Object.freeze({ name: players[row[2 * k]], plays: plays[row[2 * k + 1]] || '' }))));
    const runs = raw.lineupRuns || [];
    let r = -1;
    return (i) => {
      while (r + 1 < runs.length && runs[r + 1][0] <= i) r++;
      return r >= 0 && runs[r][1] >= 0 ? sets[runs[r][1]] : null;
    };
  }

  function decode(raw) {
    const pages = raw.pages || {}, showSlugs = named(pages.shows), songSlugs = named(pages.songs);
    const kinds = raw.kinds;
    const songs = raw.songs.map(([title, author, kind, timesPlayed, debut, lastPlayed], i) =>
      Object.freeze({ i, title, author: raw.authors[author], kind: kinds[kind], timesPlayed, debut, lastPlayed,
        page: SITE + 'songs/' + (songSlugs.get(i) || siteSlug(title)) }));
    // Venue coordinates, resolved once at export time from the committed gazetteer. A city the
    // gazetteer could not place has none, and Follow the Tour leaves that venue off the map.
    const points = raw.points || [], where = raw.venuePlace || [];
    const venues = raw.venues.map(([name, city, state], i) => {
      const at = where[i] == null ? -1 : where[i];
      const placed = at >= 0 && at * 2 + 1 < points.length;
      return Object.freeze({ name, city, state, lon: placed ? points[at * 2] / 100 : null, lat: placed ? points[at * 2 + 1] / 100 : null });
    });
    // A track's length is the source's own (raw.lengths), discobiscuits.net being the source of
    // truth. Only where it gives none does the length relisten's tape was baked with stand in, and
    // the track says so (relisten: true) so the page can label it. A track neither has keeps 0
    // seconds, and the page shows no length for it.
    const lengths = new Map((raw.lengths || []).map(([showIdx, ...secs]) => [showIdx, secs]));
    // The tape lengths, baked in at export time from the relisten recording whose id travels with
    // them, stay on each track as tapeSecs: they are what finds a song on that recording.
    // Each row also says how many recordings relisten holds of the night and the best of their
    // ratings (out of 10, 0 when none is rated). A night the Live Music Archive has tapes of adds
    // what kind they are (bits: 1 soundboard, 2 audience, 4 matrix) and who taped them.
    const tapes = new Map(), tapers = raw.tapers || [];
    for (const [showIdx, source, secs, count, best, kinds, ...by] of raw.audio || []) {
      const lma = kinds == null ? null : Object.freeze({ kinds, tapers: Object.freeze(by.map((t) => tapers[t]).filter(Boolean)) });
      tapes.set(showIdx, { source, secs, count: count || 1, best: best || 0, lma });
    }
    // The source's all-timer marks, the band's own jam chart: per show, the tracks it marked.
    const marks = new Map((raw.allTimers || []).map(([showIdx, ...ks]) => [showIdx, new Set(ks)]));
    // The source's sit-ins: per show, each guest, what they played and the tracks they played on.
    // A guest with no tracks sat in for the whole night rather than on any one song.
    const guests = Object.freeze((raw.guests || []).map((name, i) => Object.freeze({ i, name })));
    const sits = new Map();
    for (const [showIdx, g, p, ...ks] of raw.sitIns || []) {
      if (!sits.has(showIdx)) sits.set(showIdx, []);
      sits.get(showIdx).push(Object.freeze({ guest: guests[g], plays: (raw.plays || [])[p] || '', ks: Object.freeze(ks) }));
    }
    // The teases read out of the source's track notes: only the parsed facts, never the note's text.
    // A teased song is one of the archive's own songs when it names one, else a title and an artist.
    // by: 'band' for a Biscuits song, 'other' for another artist's, 'unnamed' when no artist is named.
    // A segment of the band's own the archive keeps no song for ships credited to BAND (export.py).
    const BAND = 'The Disco Biscuits';
    const teasedBy = (original, artist) => (original ? 'band' : artist ? 'other' : 'unnamed');
    const teased = Object.freeze((raw.teased || []).map((t, i) => {
      const linked = typeof t === 'number';
      const original = linked ? songs[t].kind === 'original' : t[1] === BAND;
      const artist = original ? '' : linked ? songs[t].author || '' : t[1] || '';
      return Object.freeze({ i, song: linked ? t : null, title: linked ? songs[t].title : t[0], artist, by: teasedBy(original, artist) });
    }));
    const teaseKinds = raw.teaseKinds || [];
    const teasesAt = new Map((raw.teases || []).map(([showIdx, ...ns]) => [showIdx, Object.freeze(
      Array.from({ length: ns.length / 2 }, (_, j) => Object.freeze({ k: ns[2 * j] >> 3, kind: teaseKinds[ns[2 * j] & 7], teased: teased[ns[2 * j + 1]] })))]));
    // The source's performance marks, per show: track index -> bits (core/marks.js).
    const playMarks = new Map((raw.flags || []).map(([showIdx, ...ns]) => [showIdx, new Map(ns.map((n) => [n >> 6, n & 63]))]));
    const lineupOf = lineups(raw);
    const shows = raw.shows.map(([date, v, avg, votes, cal, flags, packed], i) => {
      const tape = tapes.get(i), own = lengths.get(i), marked = marks.get(i), played = playMarks.get(i);
      const tracks = Object.freeze(packed.map((n, k) => {
        const source = (own && own[k]) || 0, tapeSecs = (tape && tape.secs[k]) || 0;
        return Object.freeze({
          k, song: n >> 4, set: (n >> 1) & 7, segue: n & 1,
          secs: source || tapeSecs, tapeSecs, relisten: !source && !!tapeSecs, allTimer: !!(marked && marked.has(k)),
          marks: (played && played.get(k)) || 0,
        });
      }));
      // flags: bit 0 not counted, bit 1 on relisten, bits 2-3 rock opera, bits 4-6 why it is not counted.
      const opera = (flags >> 2) & 3, reason = flags >> 4;
      return Object.freeze({
        i, date, year: +date.slice(0, 4), venue: venues[v], avg, votes, cal, flags,
        countable: !(flags & 1),
        page: showPage(i, date, venues[v], showSlugs),
        listen: flags & 2 ? 'https://relisten.net/disco-biscuits/' + date.replace(/-/g, '/') : httpsOnly(raw.links[String(i)]),
        opera: opera ? raw.operas[opera - 1][1] : null,
        reason: reason && raw.reasons ? raw.reasons[reason - 1] : null,
        tracks,
        source: tape ? tape.source : null,
        tapes: tape ? tape.count : 0,
        bestTape: tape ? tape.best : 0,
        lma: tape ? tape.lma : null,
        secs: tracks.reduce((a, t) => a + t.secs, 0),
        timed: tracks.reduce((a, t) => a + (t.secs ? 1 : 0), 0),
        tapeTimed: tracks.reduce((a, t) => a + (t.tapeSecs ? 1 : 0), 0),
        relistenTimed: tracks.reduce((a, t) => a + (t.relisten ? 1 : 0), 0),
        allTimers: tracks.reduce((a, t) => a + (t.allTimer ? 1 : 0), 0),
        sitIns: Object.freeze(sits.get(i) || []),
        lineup: lineupOf(i),
        teases: teasesAt.get(i) || Object.freeze([]),
      });
    });
    // Second show on a double date gets a -2 suffix for deep links.
    const seen = new Map();
    const key = shows.map((s) => { const n = (seen.get(s.date) || 0) + 1; seen.set(s.date, n); return n === 1 ? s.date : s.date + '-' + n; });
    // The source's completions: each play it links back to an earlier night's. A link alone is no proof that
    // either play was unfinished or finished; core/derived.js reads the marks on both.
    const links = (rows) => Object.freeze((rows || []).map(([showIdx, k, openIdx, openK]) =>
      Object.freeze({ show: showIdx, k, open: openIdx, openK })));
    const completions = links(raw.completions);
    // The few finishes a setlist note names where the marks don't (NOTED_FINISHES in export.py).
    const notedFinishes = links(raw.notedFinishes);
    // The plays a setlist note says completed the song's earlier play that same night (NOTED_ENDINGS in export.py).
    const notedEndings = Object.freeze((raw.notedEndings || []).map(([show, k]) => Object.freeze({ show, k })));
    // The band's announced dates the archive has no show for yet, from its official tour page:
    // [date, venue, city, state], sorted. Whether one is still ahead is read against the reader's own clock.
    const upcoming = Object.freeze((raw.upcoming || []).map(([date, venue, city, state]) => Object.freeze({ date, venue, city, state })));
    return Object.freeze({ built: raw.built, songs: Object.freeze(songs), shows: Object.freeze(shows), showKey: Object.freeze(key), guests, completions, notedFinishes, notedEndings, teased, upcoming,
      setNames: SET_NAMES, counts: Object.freeze(raw.counts) });
  }

  function verify(raw) {
    if (!raw || raw.v !== 2 || !Array.isArray(raw.shows) || !raw.check) throw new DataError('version', 'The archive file is not the expected version.');
    const tracks = raw.shows.reduce((a, s) => a + (Array.isArray(s[6]) ? s[6].length : 0), 0);
    const segues = raw.shows.reduce((a, s) => a + (Array.isArray(s[6]) ? s[6].reduce((b, n) => b + (n & 1), 0) : 0), 0);
    const timed = (raw.audio || []).reduce((a, r) => a + r[2].reduce((b, s) => b + (s ? 1 : 0), 0), 0);
    const lengths = (raw.lengths || []).reduce((a, r) => a + r.slice(1).reduce((b, s) => b + (s ? 1 : 0), 0), 0);
    const allTimers = (raw.allTimers || []).reduce((a, r) => a + r.length - 1, 0);
    const sitIns = (raw.sitIns || []).reduce((a, r) => a + Math.max(1, r.length - 3), 0);
    const bits = (n) => { let c = 0; for (let b = n & 63; b; b >>= 1) c += b & 1; return c; };
    const flags = (raw.flags || []).reduce((a, r) => a + r.slice(1).reduce((b, n) => b + bits(n), 0), 0);
    const teases = (raw.teases || []).reduce((a, r) => a + (r.length - 1) / 2, 0);
    const c = raw.check;
    if (raw.shows.length !== c.shows || tracks !== c.tracks || segues !== c.segues || raw.songs.length !== c.songs
      || timed !== c.timed || lengths !== (c.lengths || 0) || allTimers !== (c.allTimers || 0) || sitIns !== (c.sitIns || 0)
      || flags !== (c.flags || 0) || (raw.completions || []).length !== (c.completions || 0) || (raw.lineupRuns || []).length !== (c.lineupRuns || 0)
      || teases !== (c.teases || 0)) {
      throw new DataError('integrity', 'The archive file looks incomplete.');
    }
  }

  // The archive file's JSON, checked and decoded.
  function read(raw) {
    verify(raw);
    return decode(raw);
  }

  async function load(url) {
    let res;
    try { res = await fetch(url); } catch (e) { throw new DataError('network', e.message); }
    if (!res.ok) throw new DataError('network', 'HTTP ' + res.status);
    let raw;
    try { raw = await res.json(); } catch (e) { throw new DataError('integrity', 'The archive file looks incomplete.'); }
    return read(raw);
  }

  HUB.data = Object.freeze({ load, read, DataError, SET_NAMES });
})();
