// Every show and song links to its discobiscuits.net page. core/data.js builds each slug from the
// date, venue and title the page shows, plus the few data.json names outright; this checks the
// result against the slug the archive itself holds, for every show and song, with no network.
// Needs a built dist/data.json. Usage: node --test tests/site-pages.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');

// The archive's own slugs, in the order export.py writes shows and songs to data.json.
const ARCHIVE = `
import json, sqlite3, sys
sys.path.insert(0, sys.argv[1])
import export
con = sqlite3.connect(f"file:{export.DB}?mode=ro", uri=True)  # the archive the build read
con.row_factory = sqlite3.Row
tracks = export.load_tracks(con)
kept = export.kept_shows(con, tracks)
_, _, title_ix = export.song_rows(con, export.song_stats(kept, tracks))
songs = [None] * len(title_ix)
for r in export.songs_held(con, title_ix):  # the rows the export ships, so a dropped row is not read back
    songs[title_ix[r["title"]]] = r["slug"]
print(json.dumps({"shows": [s["slug"] for s in kept], "songs": songs}))
`;

async function decoded() {
  const HUB = {};
  for (const f of ['drum-jam.js', 'data.js']) new Function('HUB', readFileSync(join(hub, 'src', 'core', f), 'utf8'))(HUB); // eslint-disable-line no-new-func
  const body = readFileSync(join(hub, 'dist', 'data.json'), 'utf8');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(body);
  try { return await HUB.data.load('data.json'); } finally { globalThis.fetch = realFetch; }
}

const archive = JSON.parse(execFileSync('python3', ['-I', '-c', ARCHIVE, hub], { encoding: 'utf8' }));
const data = await decoded();

test('every show links to the discobiscuits.net page under the slug the archive holds', () => {
  assert.equal(data.shows.length, archive.shows.length);
  const wrong = data.shows.filter((s, i) => s.page !== 'https://discobiscuits.net/shows/' + archive.shows[i]);
  assert.deepEqual(wrong.map((s) => s.page), []);
});

test('every song links to the discobiscuits.net page under the slug the archive holds', () => {
  assert.equal(data.songs.length, archive.songs.length);
  const wrong = data.songs.filter((s, i) => s.page !== 'https://discobiscuits.net/songs/' + archive.songs[i]);
  assert.deepEqual(wrong.map((s) => s.page), []);
});

test('a renamed venue and a second slug for one date still land on the archive’s slug', () => {
  const at = (date) => data.shows.filter((s) => s.date === date).map((s) => s.page);
  assert.deepEqual(at('1998-06-30'), ['https://discobiscuits.net/shows/1998-06-30-higher-ground-s-burlington-vt']);
  assert.ok(at('1995-12-01').includes('https://discobiscuits.net/shows/1995-12-01-4000-pine-street-philadelphia-pa-2'));
  assert.equal(data.songs.find((s) => s.title === 'Running into the Night').page, 'https://discobiscuits.net/songs/running');
});
