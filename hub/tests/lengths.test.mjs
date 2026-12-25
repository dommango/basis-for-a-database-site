// Track lengths as core/data.js decodes them: discobiscuits.net's own first, the relisten tape's
// only where the source gives none (and flagged so the page can say so), the tape's own lengths
// kept apart for finding a song on the recording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = ['drum-jam.js', 'data.js'].map((f) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', f), 'utf8')).join('\n');

function decode(raw) {
  const HUB = {};
  // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
  new Function('HUB', 'fetch', source)(HUB, async () => ({ ok: true, json: async () => raw }));
  return HUB.data.load('data.json');
}

// One night of three songs: the source times the first, the tape the second and third, and both
// the third. The tape's 47:31 for the third is the kind of mismatch the source corrects.
const raw = (over = {}) => ({
  v: 2, built: '2026-12-09', counts: {},
  check: { shows: 1, tracks: 3, segues: 0, songs: 3, timed: 2, lengths: 2 },
  authors: [''], kinds: ['cover', 'original', 'mashup'], operas: [], reasons: [],
  songs: [['A', 0, 1, 1, '2026-10-02', '2026-10-02'], ['B', 0, 1, 1, '2026-10-02', '2026-10-02'], ['C', 0, 1, 1, '2026-10-02', '2026-10-02']],
  venues: [['Room', 'Town', 'ST']], links: {},
  shows: [['2026-10-02', 0, 0, 0, 0, 0, [0 * 16, 1 * 16, 2 * 16]]],
  audio: [[0, 7, [0, 300, 2851], 1, 0]],
  lengths: [[0, 500, 0, 821]],
  ...over,
});

test('a length is the source\'s own, and the tape stands in only where it has none', async () => {
  const [s] = (await decode(raw())).shows;
  assert.deepEqual(s.tracks.map((t) => [t.secs, t.relisten, t.tapeSecs]), [[500, false, 0], [300, true, 300], [821, false, 2851]]);
  assert.deepEqual([s.secs, s.timed, s.tapeTimed, s.relistenTimed], [1621, 3, 2, 1]);
});

test('a night with no source lengths keeps the tape\'s, every one flagged', async () => {
  const [s] = (await decode(raw({ lengths: [], check: { shows: 1, tracks: 3, segues: 0, songs: 3, timed: 2 } }))).shows;
  assert.deepEqual(s.tracks.map((t) => [t.secs, t.relisten]), [[0, false], [300, true], [2851, true]]);
  assert.equal(s.relistenTimed, 2);
});

test('a night’s all-timers count its songs, not a drum jam marked as one', async () => {
  const songs = raw().songs.map((row, i) => (i === 1 ? ['Drumz', ...row.slice(1)] : row));
  const [s] = (await decode(raw({ songs, allTimers: [[0, 0, 1]], check: { ...raw().check, allTimers: 2 } }))).shows;
  assert.equal(s.allTimers, 1);
});

test('a file whose source lengths do not match its own check is refused', async () => {
  await assert.rejects(decode(raw({ lengths: [[0, 500, 0, 0]] })), (e) => e.kind === 'integrity');
});
