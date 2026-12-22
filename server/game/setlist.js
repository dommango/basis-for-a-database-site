// A night's setlist as discobiscuits.net shows it, pasted into /admin/game, read into its sets,
// its encore and a count of its segues. One set to a line, led by its label ("Set 1:",
// "Set I:", "Set One:", "S1:", "Encore:", "E:"); a line with no label carries on the set before
// it. Songs are parted by commas, a segue by ">" (or "->", "→"). Footnote marks after a title
// ("*", "^", "[1]") are dropped. A title is matched to the archive's whatever its case or
// apostrophes; one the archive doesn't know (a debut, or a typo) is kept as typed and named
// back in `unknown`, so whoever confirms the night can check it.
export const SETLIST_MAX = 4000;
const SONGS_MAX = 80;
const TITLE_MAX = 120;

// A label: "Set" and a numeral or word, "S" and a number, or a bare numeral, then a colon (a dash too
// after "Set" or "Encore", which a song title like "I-Man" never follows a bare numeral with).
const LABEL = /^\s*(?:set\s*(?:\d+|[ivx]+|one|two|three|four)\s*[:.)–—-]|(?:\d+|[ivx]+)\s*[:.)]|s\s*\d+\s*[:.)–—-]|(?<encore>encore\s*\d*\s*[:.)–—-]|e\s*\d*\s*[:.)]))\s*/i;
const SEGUE = /\s*(?:->|→|>)\s*/;
const FOOTNOTE = /(\s*\[\d+\]|\s*\(\d+\)|[*^†‡#~+]+)+\s*$/;

const fold = (t) => t.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
const clean = (t) => t.replaceAll(HELD, ',').replace(FOOTNOTE, '').replace(/\s+/g, ' ').trim();

// A comma inside a title the archive knows ("Straight, No Chaser") is held out of the way of the split.
const HELD = '\u0000';
const escaped = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’‘`]/g, "['’‘`]").replace(/\s+/g, '\\s+');
function commaTitles(songs) {
  const titles = [...(songs || [])].filter((t) => t.includes(',')).sort((a, b) => b.length - a.length);
  if (!titles.length) return (line) => line;
  const whole = new RegExp(`(?<=^\\s*|[,>→]\\s*)(?:${titles.map(escaped).join('|')})(?=\\s*(?:$|,|->|>|→|[*^†‡#~+[(]))`, 'gi');
  return (line) => line.replace(whole, (t) => t.replaceAll(',', HELD));
}

// { song titles in the order played, segues } for one stretch of a set's text.
function readSongs(body) {
  const titles = [];
  let segues = 0;
  for (const chunk of body.split(',')) {
    const pieces = chunk.split(SEGUE);
    pieces.forEach((piece, i) => {
      const title = clean(piece);
      if (title) titles.push(title);
      if (i < pieces.length - 1 && title) segues += 1;
    });
  }
  return { titles, segues };
}

// A source's sets, [{ encore, tracks: [{ title, segue }] }] in order, read the same way but with no text between:
// a title keeps its commas and marks. A segue on a set's last track runs into nothing.
export function readTracks(list, songs = null) {
  const known = new Map(songs ? [...songs].map((t) => [fold(t), t]) : []), unknown = new Set();
  let segues = 0;
  const read = list.filter((s) => s.tracks.length).map(({ encore, tracks }) => ({ encore, titles: tracks.map(({ title, segue }, k) => {
    if (segue && k < tracks.length - 1) segues += 1;
    const match = known.get(fold(title));
    if (songs && !match) unknown.add(title);
    return match || title;
  }) }));
  return { sets: read.filter((s) => !s.encore).map((s) => s.titles), encore: read.filter((s) => s.encore).flatMap((s) => s.titles), segues, unknown: [...unknown] };
}

// { ok: true, sets, encore, segues, unknown } or { ok: false, error }. `songs`: the archive's
// titles (a Set), or null to keep every title as typed.
export function parseSetlist(text, songs = null) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'paste the setlist' };
  if (text.length > SETLIST_MAX) return { ok: false, error: `the setlist is over ${SETLIST_MAX} characters` };
  const known = new Map(songs ? [...songs].map((t) => [fold(t), t]) : []), hold = commaTitles(songs);
  const fresh = new Map(); // a title the archive doesn't know, as first typed
  const sets = [], encore = [], unknown = [];
  let current = null, segues = 0;
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) continue;
    const label = line.match(LABEL);
    if (label) current = label.groups.encore ? encore : (sets.push([]), sets[sets.length - 1]);
    if (!current) return { ok: false, error: `line ${n + 1}: start each set with its label, like "Set 1:" or "Encore:"` };
    const read = readSongs(hold(label ? line.slice(label[0].length) : line));
    segues += read.segues;
    for (const typed of read.titles) {
      if (typed.length > TITLE_MAX) return { ok: false, error: `line ${n + 1}: a title over ${TITLE_MAX} characters` };
      const f = fold(typed), title = known.get(f) || fresh.get(f) || typed;
      if (songs && !known.has(f) && !fresh.has(f)) { fresh.set(f, typed); unknown.push(typed); }
      current.push(title);
    }
  }
  const all = sets.flat().length + encore.length;
  if (!sets.some((s) => s.length)) return { ok: false, error: 'no songs in a set' };
  if (all > SONGS_MAX) return { ok: false, error: `more than ${SONGS_MAX} songs` };
  return { ok: true, sets: sets.filter((s) => s.length), encore, segues, unknown };
}
