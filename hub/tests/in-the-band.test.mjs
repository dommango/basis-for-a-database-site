// HUB.bandFacts and HUB.bandChance: what It's Good to Have You in the Band counts, and the chances it gives, on made-up setlists.
// Usage: node --test tests/in-the-band.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';

const { bandFacts, bandChance, makeDerived } = loadHub(['in-the-band-facts.js', 'in-the-band-chance.js']);
const night = (date, songs, more = {}) => ({ date, songs: songs.map((s) => [s]), ...more });
function facts(spec, change = (show) => show) {
  const made = fixture(spec), D = { ...made, shows: made.shows.map(change) };
  const f = bandFacts(D, makeDerived(D)), title = (song) => D.songs[song].title;
  return f && { ...f, rows: f.all.map((r) => [title(r.song), r.show.date, r.kind]), left: f.waiting.map((r) => r.title) };
}
// Setlists of a filler song, a day apart, so a song left out of them all has been away that long.
const filler = (many, from = '2025-01-01', songs = ['Filler']) => Array.from({ length: many }, (_, i) => night(new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), songs));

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

const chanceOf = (f, nights = 1) => Object.fromEntries(bandChance.ranked(f, nights).map((r) => [r.title, r.chance]));
const near = (got, want) => assert.ok(Math.abs(got - want) < 1e-9, `${got}, not ${want}`);

test('a shelved song’s chance on one night matches the worked examples', () => {
  const gone = (plays, setlists) => chanceOf(facts([...plays, ...filler(setlists - 1, '2024-01-01'), night('2025-10-31', ['Filler'])])).Floes * 100;
  assert.equal(gone(filler(50, '2023-06-01', ['Floes']), 150).toFixed(2), '0.74');
  assert.equal(gone([night('2023-06-01', ['Floes'])], 500).toFixed(3), '0.017');
});

test('a shelved song is likelier the more it was played, the less long it has been gone and the more nights are ahead', () => {
  const his = ['2025-10-31', '2025-11-01', '2025-11-02'].map((date) => night(date, ['Filler']));
  const after = (n) => facts([night('2024-12-01', ['Stone']), night('2024-12-30', ['Floes']), night('2024-12-31', ['Floes', 'Spy']), ...filler(120), ...his.slice(0, n)]);
  const one = chanceOf(after(1)), three = chanceOf(after(1), 3).Spy, singles = [1, 2, 3].map((n) => chanceOf(after(n)).Spy);
  assert.ok(one.Floes > one.Spy && one.Spy > one.Stone && one.Stone > 0);
  assert.ok(singles[0] > singles[1] && singles[1] > singles[2], 'one more setlist gone each night');
  assert.ok(three > singles[0] && three < singles[0] + singles[1] + singles[2]);
  near(three, 1 - singles.reduce((none, chance) => none * (1 - chance), 1));
});

test('a play since he joined with someone else on drums counts from the next show on, and the song stays shelved', () => {
  const before = [night('2024-12-30', ['Spy']), night('2024-12-31', ['Floes', 'Spy', 'Stone']), ...filler(120), night('2025-06-01', ['Hymn']), night('2025-10-31', ['Filler'])];
  const without = chanceOf(facts([...before, night('2025-11-01', ['Filler'])]));
  const guest = chanceOf(facts([...before, night('2025-11-01', ['Filler', 'Floes'], { sitIns: [['Sam Altman', 'drums', [1]]] })]));
  const standIn = chanceOf(facts([...before, night('2025-11-01', ['Filler', 'Floes'])],
    (s) => (s.date === '2025-11-01' ? { ...s, lineup: [{ name: 'Allen Aucoin', plays: 'drums' }] } : s)));
  near(without.Floes, without.Stone);
  assert.ok(guest.Floes > guest.Spy && guest.Spy > guest.Stone, 'two plays, and the later last one');
  assert.ok(guest.Floes < guest.Hymn);
  near(standIn.Floes, guest.Floes);
  for (const title of ['Hymn', 'Spy', 'Stone']) near(guest[title], without[title]);
});

test('a rotation song slips with every show it misses, and the likeliest are listed first', () => {
  const before = [...filler(40), night('2025-03-01', ['Floes']), night('2025-03-02', ['Floes', 'Spy'])];
  const his = ['2025-10-31', '2025-11-01', '2025-11-02'].map((date) => night(date, ['Hymn']));
  const [one, three] = [1, 3].map((n) => chanceOf(facts([...before, ...his.slice(0, n)])));
  assert.deepEqual(Object.keys(three), ['Filler', 'Floes', 'Spy']);
  assert.ok(Object.keys(three).every((title) => three[title] < one[title] && three[title] > 0));
});

test('first times lift the chance of the rotation songs left, and a song that came has none', () => {
  const before = [...filler(40), night('2025-03-01', ['Floes', 'Spy', 'Stone'])];
  const [none, two] = [['Hymn'], ['Floes', 'Spy']].map((songs) => chanceOf(facts([...before, night('2025-10-31', songs)])));
  assert.ok(two.Stone > none.Stone);
  assert.deepEqual(Object.keys(two), ['Filler', 'Stone']);
});

test('the chance is for the nights left of the run at hand, then the next run’s, or the next show with none ahead', () => {
  const run = (short, ...nights) => ({ short, nights, starts: nights.map((date) => new Date(Date.parse(date) + 28 * 36e5).toISOString()) });
  const runs = [run('Ardmore', '2026-12-20'), run('Portland', '2026-12-31', '2027-01-01', '2027-01-02'), run('Colorado', '2027-01-05', '2027-01-06')];
  const ahead = (last, now) => { const { nights, words } = bandChance.ahead(runs, last, Date.parse(now)); return [nights, words]; };
  const whole = [3, 'on the Portland run, 2026-12-31 to 2027-01-02'], colorado = [2, 'on the Colorado run, 2027-01-05 to 2027-01-06'];
  assert.deepEqual(ahead('2026-12-20', '2026-12-25T12:00Z'), whole);
  assert.deepEqual(ahead('2026-12-20', '2027-01-01T05:00Z'), whole, 'a night under way is not over');
  assert.deepEqual(ahead('2026-12-31', '2027-01-01T09:00Z'), [2, 'on the Portland run, 2027-01-01 to 2027-01-02']);
  assert.deepEqual(ahead('2026-12-20', '2027-01-01T11:00Z'), [2, 'on the Portland run, 2027-01-01 to 2027-01-02'], 'its setlist still awaited');
  assert.deepEqual(ahead('2027-01-01', '2027-01-02T12:00Z'), [1, 'on the last night of the Portland run, 2027-01-02']);
  assert.deepEqual(ahead('2027-01-02', '2027-01-03T12:00Z'), colorado);
  assert.deepEqual(ahead('2027-01-01', '2027-01-03T12:00Z'), colorado, 'the last setlist still awaited');
  assert.deepEqual(ahead('2027-01-06', '2027-01-08T12:00Z'), [1, 'at the next show']);
});
