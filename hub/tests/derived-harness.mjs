// Load core/derived.js (with the marks.js, drum-jam.js, records.js, similar.js, set-stats.js, rarity.js, all-timers.js, guests.js, teases.js and fingerprints.js it composes in), so the selectors can be unit tested in node without a browser.
// The files are browser source: they hang their factories off a global HUB and touch nothing else, so
// wrapping each in a function with its own HUB is enough. It runs in this realm on purpose — a
// vm context would hand back arrays whose prototype no assertion here would recognise.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const CORE = ['marks.js', 'drum-jam.js', 'records.js', 'lineup.js', 'eras.js', 'similar.js', 'set-stats.js', 'rarity.js', 'all-timers.js', 'guests.js', 'teases.js', 'fingerprints.js', 'derived.js'];

// Each file runs against the one HUB, in the order given.
function run(HUB, files) {
  for (const file of files) {
    // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
    new Function('HUB', readFileSync(join(src, file), 'utf8'))(HUB);
  }
  return HUB;
}

// records.js loads first, the way the built page loads it, because makeDerived composes it in.
export function loadDerived() {
  const makeDerived = run({}, CORE.map((f) => join('core', f))).makeDerived;
  if (typeof makeDerived !== 'function') throw new Error('src/core/derived.js did not define HUB.makeDerived');
  return makeDerived;
}

// The same core with helper files from src/modules/ loaded after it, for a helper that reads the
// lineup or the marks off HUB as well as the selectors: the whole HUB comes back. A view that draws takes a
// HUB already dressed with what it draws by.
export function loadHub(modules, dressed = null) {
  const own = modules.map((f) => join('modules', f));
  return dressed ? run(dressed, own) : run({}, [...CORE.map((f) => join('core', f)), ...own]);
}

// A decoded archive, shaped the way core/data.js hands one to makeDerived. Shows are given as
// `{ date, venue, countable, songs: [[title, set, segue, secs, allTimer, marks], …], sitIns: [[guest, plays, [k, …]], …],
// teases: [[k, kind, title, artist], …],
// finishes: [[k, openDate, openK], …], noted }`, where marks are the source's bits (core/marks.js) and each finish
// links that night's track k to the track it finishes on the earlier night dated openDate (noted is the same, for a finish only a setlist note names); every other
// field a selector reads is filled in here. A show may also give `cal` and `votes` (its rating), `tape: true` (a
// relisten recording that finds every one of its songs), and `place: { city, state, lat, lon }` for its venue.
export function fixture(spec) {
  const titles = [];
  const songIndex = (title) => {
    const at = titles.indexOf(title);
    return at < 0 ? titles.push(title) - 1 : at;
  };
  // Venues are interned the way core/data.js hands them out: every show at one venue shares the
  // object, because derived.runs() groups a run by comparing venues by identity.
  const rooms = new Map();
  const venue = (name, place = {}) => {
    if (!rooms.has(name)) rooms.set(name, Object.freeze({ name, city: 'Town', state: '', lon: null, lat: null, ...place }));
    return rooms.get(name);
  };
  // Guests are interned too, so a selector can key on the guest object the way core/data.js hands it out.
  const guests = [];
  const guest = (name) => guests.find((g) => g.name === name) || guests[guests.push(Object.freeze({ i: guests.length, name })) - 1];
  // A teased title with no artist that names one of the fixture's songs is that Biscuits song; any
  // other is another artist's, or one whose artist is not named, interned by title and artist the way core/data.js hands them out.
  const teased = [];
  const quote = (title, artist) => {
    const song = artist ? -1 : titles.indexOf(title);
    const found = teased.find((q) => q.title === title && q.artist === (artist || ''));
    if (found) return found;
    const q = Object.freeze(song >= 0 ? { i: teased.length, song, title, artist: '', by: 'band' }
      : { i: teased.length, song: null, title, artist: artist || '', by: artist ? 'other' : 'unnamed' });
    teased.push(q);
    return q;
  };
  for (const s of spec) for (const [title] of s.songs || []) songIndex(title);
  const shows = spec.map((s, i) => {
    const tracks = (s.songs || []).map(([title, set = 0, segue = 0, secs = 0, allTimer = false, marks = 0], k) =>
      Object.freeze({ k, song: songIndex(title), set, segue, note: null, secs, tapeSecs: s.tape ? secs || 1 : 0, allTimer: !!allTimer, marks }));
    return Object.freeze({
      i, date: s.date, year: +s.date.slice(0, 4), venue: venue(s.venue || 'A room', s.place),
      avg: s.cal || 0, votes: s.votes || 0, cal: s.cal || 0, flags: 0, countable: s.countable !== false, listen: null, opera: null,
      tracks: Object.freeze(tracks), source: s.tape ? 'tape-' + i : null,
      secs: tracks.reduce((a, t) => a + t.secs, 0), timed: tracks.reduce((a, t) => a + (t.secs ? 1 : 0), 0),
      allTimers: tracks.reduce((a, t) => a + (t.allTimer ? 1 : 0), 0),
      sitIns: Object.freeze((s.sitIns || []).map(([name, plays = '', ks = []]) =>
        Object.freeze({ guest: guest(name), plays, ks: Object.freeze(ks) }))),
      teases: Object.freeze((s.teases || []).map(([k, kind, title, artist]) => Object.freeze({ k, kind, teased: quote(title, artist) }))),
    });
  });
  const links = (key) => Object.freeze(spec.flatMap((s, i) => (s[key] || []).map(([k, openDate, openK]) =>
    Object.freeze({ show: i, k, open: spec.findIndex((o) => o.date === openDate), openK }))));
  const songs = titles.map((title, i) => Object.freeze({ i, title, author: 'The Disco Biscuits', original: true,
    timesPlayed: 0, debut: null, lastPlayed: null }));
  return Object.freeze({ built: '2026-01-01', songs: Object.freeze(songs), shows: Object.freeze(shows),
    showKey: Object.freeze(shows.map((s) => s.date)), guests: Object.freeze(guests), completions: links('finishes'), notedFinishes: links('noted'),
    notedEndings: Object.freeze(spec.flatMap((s, show) => (s.notedEndings || []).map((k) => Object.freeze({ show, k })))), setNames: ['Set I', 'Set II'] });
}
