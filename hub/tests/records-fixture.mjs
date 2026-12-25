// A synthetic archive for the record book's unit tests: the shape data.js decodes to, built
// from setlists written the way a fan writes them, so a test reads as the night it describes.
//
// A show is { date, venue, countable, setlist }. In a setlist, `|` is a set break, `>` a segue
// and `,` a plain stop; a title may carry its length on tape as "I-Man:1800". A `>` left at the
// end of a set stays on the track, the way four of the archive's own rows do, so a test can
// prove a chain still stops there.
//
//   { date: '1999-05-11', setlist: 'Hot Air Balloon > Eulogy > Hot Air Balloon | Basis for a Day' }
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const SET_NAMES = ['Set I', 'Set II', 'Set III', 'Set IV', 'Encore', 'Encore 2'];

// The source files under test, loaded the way the built page loads them: drum-jam.js, records.js,
// similar.js, set-stats.js, rarity.js and all-timers.js first, because derived.js composes them in.
export function loadDerived() {
  const HUB = {};
  for (const file of ['core/drum-jam.js', 'core/records.js', 'core/similar.js', 'core/set-stats.js', 'core/rarity.js', 'core/all-timers.js', 'core/derived.js']) {
    new Function('HUB', readFileSync(join(src, file), 'utf8'))(HUB);
  }
  return HUB.makeDerived;
}

function parseSet(text, set, from) {
  const parts = text.split(/\s*([>,])\s*/).filter((p) => p !== '');
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    // A title ending in * is an all-timer: "Basis for a Day*:1500".
    const [name, secs] = parts[i].split(':');
    // A length ending in r is relisten's, where the source gives none: "Spaga:900r".
    const allTimer = name.endsWith('*'), title = allTimer ? name.slice(0, -1) : name;
    const relisten = !!secs && secs.endsWith('r');
    out.push({ k: from + out.length, title, set, segue: parts[i + 1] === '>' ? 1 : 0, secs: secs ? parseInt(secs, 10) : 0, allTimer, relisten });
  }
  return out;
}

export function makeData(spec) {
  const titles = [];
  const index = (title) => {
    if (!titles.includes(title)) titles.push(title);
    return titles.indexOf(title);
  };
  const shows = spec.map((s, i) => {
    const raw = [];
    (s.setlist || '').split('|').forEach((text, set) => { raw.push(...parseSet(text, set, raw.length)); });
    const tracks = Object.freeze(raw.map((t) => Object.freeze({ k: t.k, song: index(t.title), set: t.set, segue: t.segue, note: null, secs: t.secs,
      allTimer: t.allTimer, relisten: t.relisten })));
    const venue = Object.freeze({ name: s.venue || 'Wetlands Preserve', city: s.city || 'New York', state: 'NY' });
    return {
      i, date: s.date, year: +s.date.slice(0, 4), venue, avg: 4, votes: 20, cal: 0, flags: 0,
      countable: s.countable !== false, listen: null, opera: null, tracks, source: s.source || 'tape',
      secs: tracks.reduce((a, t) => a + t.secs, 0), timed: tracks.reduce((a, t) => a + (t.secs ? 1 : 0), 0),
      allTimers: tracks.reduce((a, t) => a + (t.allTimer ? 1 : 0), 0),
    };
  });
  // times_played the way export.py counts it: one countable show is one play, however many
  // times the song came round that night.
  const played = new Map();
  for (const s of shows) {
    if (!s.countable) continue;
    for (const song of new Set(s.tracks.map((t) => t.song))) played.set(song, (played.get(song) || 0) + 1);
  }
  const songs = Object.freeze(titles.map((title, i) => Object.freeze({
    i, title, author: 'The Disco Biscuits', original: true, timesPlayed: played.get(i) || 0,
    debut: (shows.find((s) => s.tracks.some((t) => t.song === i)) || {}).date || '',
    lastPlayed: ([...shows].reverse().find((s) => s.tracks.some((t) => t.song === i)) || {}).date || '',
  })));
  return Object.freeze({ built: '2026-12-07', songs, shows: Object.freeze(shows.map((s) => Object.freeze(s))),
    showKey: Object.freeze(shows.map((s) => s.date)), setNames: SET_NAMES });
}

// The records of one synthetic archive, ready to assert on.
export function records(spec) {
  const D = makeData(spec);
  return { D, records: loadDerived()(D).records, title: (song) => D.songs[song].title };
}
