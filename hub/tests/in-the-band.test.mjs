// HUB.bandFacts: what It's Good to Have You in the Band counts, on made-up setlists.
// Usage: node --test tests/in-the-band.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';

const { bandFacts, makeDerived } = loadHub(['in-the-band-facts.js']);
const night = (date, songs, more = {}) => ({ date, songs: songs.map((s) => [s]), ...more });
function facts(spec, change = (show) => show) {
  const made = fixture(spec), D = { ...made, shows: made.shows.map(change) };
  const f = bandFacts(D, makeDerived(D)), title = (song) => D.songs[song].title;
  return f && { ...f, rows: f.all.map((r) => [title(r.song), r.show.date, r.kind]), left: f.waiting.map((r) => r.title) };
}
// Setlists of a filler song, a day apart, so a song left out of them all has been away that long.
const filler = (many) => Array.from({ length: many }, (_, i) => night(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), ['Filler']));

test('each song has one first time with him: new to the band, back after 100 setlists, or neither', () => {
  const f = facts([night('2024-12-30', ['Floes']), night('2024-12-31', ['Spy']), ...filler(99),
    night('2025-10-31', ['Floes', 'Spy', 'Hymn', 'Filler']), night('2025-11-01', ['Floes', 'Hymn'])]);
  assert.deepEqual(f.rows, [['Spy', '2025-10-31', 'first'], ['Filler', '2025-10-31', 'first'], ['Floes', '2025-10-31', 'bust'], ['Hymn', '2025-10-31', 'debut']]);
  assert.equal(f.all.find((r) => r.kind === 'bust').away, 100);
  assert.deepEqual([f.shows.length, f.debuts, f.busts, ...f.sofar], [2, 1, 1, 4, 4]);
  assert.deepEqual(f.steps.map((s) => [s.n, s.lit]), [[0, 1], [0, 2], [0, 3], [0, 4], [1, 0]], 'a night with no first time is one step');
});

test('a song counts only on a take with no guest credited on drums, and says who drummed the one before', () => {
  const f = facts([night('2025-01-01', ['Basis', 'Floes', 'Spy']),
    night('2025-10-31', ['Basis', 'Floes', 'Floes', 'Spy'], { sitIns: [['Sam Altman', 'drums', [0, 1]], ['A Friend', 'guitar', [3]]] }),
    night('2025-11-01', ['Basis'])]);
  assert.deepEqual(f.rows.map((r) => r.slice(0, 2)), [['Floes', '2025-10-31'], ['Spy', '2025-10-31'], ['Basis', '2025-11-01']]);
  assert.deepEqual(f.all.map((r) => r.guest), [null, null, 'Sam Altman']);
});

test('a guest credited on drums with no songs named drummed the whole night', () => {
  const f = facts([night('2025-01-01', ['Basis', 'Floes']), night('2025-10-31', ['Spy']),
    night('2025-11-01', ['Basis', 'Floes'], { sitIns: [['Mike Greenfield', 'drums', []]] }), night('2025-11-02', ['Basis'])]);
  assert.deepEqual(f.rows, [['Spy', '2025-10-31', 'debut'], ['Basis', '2025-11-02', 'first']]);
  assert.deepEqual(f.sofar, [1, 1, 2]);
  assert.deepEqual(f.left, ['Floes']);
  assert.equal(f.all[1].guest, 'Mike Greenfield');
});

test('each song names the guest who drummed it that night, and never Marlon himself', () => {
  const f = facts([night('2025-01-01', ['Basis', 'Floes', 'Spy']),
    night('2025-10-31', ['Basis', 'Floes', 'Spy'], { sitIns: [['Marlon Lewis', 'drums', []], ['Sam Altman', 'drums', [0]], ['Mike Greenfield', 'drums', [1]]] }),
    night('2025-11-01', ['Basis', 'Floes'])]);
  assert.deepEqual(f.all.map((r, i) => [f.rows[i][0], r.show.date, r.guest]),
    [['Spy', '2025-10-31', null], ['Basis', '2025-11-01', 'Sam Altman'], ['Floes', '2025-11-01', 'Mike Greenfield']]);
});

test('a night goes by its own lineup, and by its era where the lineup names no drummer', () => {
  const lineups = { '2025-11-01': [{ name: 'Allen Aucoin', plays: 'drums' }], '2025-11-02': [{ name: 'Marc Brownstein', plays: 'bass' }] };
  const f = facts([night('2025-10-31', ['Floes']), night('2025-11-01', ['Spy']), night('2025-11-02', ['Hymn'])], (s) => ({ ...s, lineup: lineups[s.date] }));
  assert.deepEqual(f.shows.map((s) => s.date), ['2025-10-31', '2025-11-02']);
  assert.deepEqual(f.allen.shows.map((s) => s.date), ['2025-11-01']);
});

test('still to come is every song played before him and not since, latest first, then most played, then by name, and no jams', () => {
  const f = facts([night('2024-01-01', ['Wet', 'Jam', 'Stone', 'Barfly', 'Floes']), night('2024-01-02', ['Stone', 'Barfly', 'Abraxas']),
    night('2024-01-03', ['Wet']), night('2025-10-31', ['Floes', 'Drumz', 'Hymn'])]);
  assert.deepEqual(f.left, ['Wet', 'Barfly', 'Stone', 'Abraxas']);
  assert.deepEqual(f.waiting.map((r) => [r.plays, r.first, r.last, r.since]), [[2, '2024-01-01', '2024-01-03', 1],
    [2, '2024-01-01', '2024-01-02', 2], [2, '2024-01-01', '2024-01-02', 2], [1, '2024-01-02', '2024-01-02', 2]]);
  assert.deepEqual(f.rows.map((r) => r[0]), ['Floes', 'Hymn']);
});

test('a break of more than ten days starts a new tour, and an archive without him has no facts', () => {
  const f = facts([night('2025-10-31', ['Floes']), night('2025-11-10', ['Floes']), night('2025-11-21', ['Floes'])]);
  assert.deepEqual(f.starts, [true, false, true]);
  assert.equal(facts([night('2025-09-07', ['Floes'])]), null);
});
