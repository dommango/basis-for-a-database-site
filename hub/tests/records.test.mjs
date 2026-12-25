// The record book's rankings, checked against synthetic setlists where the right answer is
// readable off the fixture. Usage: node --test tests/records.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { records } from './records-fixture.mjs';

test('a chain stops at a set break, so the longest run is the longest run inside one set', () => {
  const { records: r } = records([
    // Four songs segued to the end of Set I, and the set break does not carry the run on,
    // even though the archive left a `>` on the last track.
    { date: '2001-01-01', setlist: 'A > B > C > D > | E > F' },
    { date: '2001-01-02', setlist: 'G > H > I' },
  ]);
  const [best, second] = r.longestRuns(false);
  assert.equal(best.n, 4);
  assert.equal(best.show.date, '2001-01-01');
  assert.equal(best.set, 0);
  assert.equal(second.n, 3);
  assert.equal(second.show.date, '2001-01-02');
  // Set II's own two-song run is still a run, and the set break never joins the two.
  assert.deepEqual(r.longestRuns(false).map((c) => c.n), [4, 3, 2]);
});

test('the clock ranking takes only runs where every song has a length', () => {
  const { records: r } = records([
    { date: '2001-01-01', setlist: 'A:600 > B:600 > C:600' },
    { date: '2001-01-02', setlist: 'D:2000 > E:2000 > F' },
  ]);
  assert.deepEqual(r.longestRuns(true).map((c) => [c.show.date, c.secs]), [['2001-01-01', 1800]]);
  assert.equal(r.counts().timedRuns, 1);
  // By songs both nights tie, and the earlier one leads.
  assert.deepEqual(r.longestRuns(false).map((c) => c.show.date), ['2001-01-01', '2001-01-02']);
});

test('a timed run counts the lengths relisten stood in for', () => {
  const { records: r } = records([
    { date: '2001-01-01', setlist: 'A:600 > B:600r > C:600 > D:600r' },
    { date: '2001-01-02', setlist: 'E:500 > F:500' },
  ]);
  assert.deepEqual(r.longestRuns(true).map((c) => [c.show.date, c.secs, c.relisten]), [['2001-01-01', 2400, 2], ['2001-01-02', 1000, 0]]);
});

test('a strict sandwich is A > B > A, all segued, inside one set', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'I-Man > Cyclone > I-Man' },        // counts
    { date: '2001-01-02', setlist: 'I-Man , Cyclone , I-Man' },        // no segues
    { date: '2001-01-03', setlist: 'I-Man > Cyclone > Astronaut > I-Man' }, // two songs between
    { date: '2001-01-04', setlist: 'I-Man > Cyclone > | I-Man' },      // across a set break
  ]);
  assert.equal(r.counts().sandwiches, 1);
  assert.equal(r.counts().sandwichShows, 1);
  assert.equal(r.counts().pairings, 1);
  const [only] = r.rarestSandwiches();
  assert.equal(only.show.date, '2001-01-01');
  assert.equal(title(only.bread), 'I-Man');
  assert.equal(title(only.filling), 'Cyclone');
});

test('rarest sandwiches keeps the pairings played once, newest night first', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'A > B > A' },
    { date: '2001-01-02', setlist: 'A > B > A' },  // the same pairing twice, so it is not rare
    { date: '2001-01-03', setlist: 'C > D > C' },
    { date: '2001-01-04', setlist: 'E > F > E' },
  ]);
  assert.equal(r.counts().sandwiches, 4);
  assert.equal(r.counts().pairings, 3);
  assert.deepEqual(r.rarestSandwiches().map((x) => [x.show.date, title(x.bread)]), [['2001-01-04', 'E'], ['2001-01-03', 'C']]);
});

test('biggest sandwiches rank by the songs wrapped, and count a nesting of their own', () => {
  const { records: r, title } = records([
    { date: '1999-05-11', setlist: 'Hot Air Balloon > Above the Waves > Eulogy > Above the Waves > Hot Air Balloon' },
    { date: '1999-05-12', setlist: 'Basis for a Day > Little Shimmy > Basis for a Day' },
  ]);
  const rows = r.biggestSandwiches();
  assert.deepEqual(rows.map((x) => [title(x.bread), x.fill]), [['Hot Air Balloon', 3], ['Above the Waves', 1], ['Basis for a Day', 1]]);
  assert.equal(rows[0].from, 0);
  assert.equal(rows[0].to, 4);
  assert.equal(r.counts().nested, 3);
  // Only the inner one is a strict A > B > A, so the headline count stays strict.
  assert.equal(r.counts().sandwiches, 2);
});

test('a sandwich needs the same song back, and never crosses a set break', () => {
  const { records: r } = records([
    { date: '2001-01-01', setlist: 'A > B > | A > C' },
    { date: '2001-01-02', setlist: 'A , B , A' },
  ]);
  assert.deepEqual(r.biggestSandwiches(), []);
  assert.equal(r.counts().sandwiches, 0);
});

test('longest versions give each song one row and leave the jam vehicles off', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'Tractorbeam Jam:4000 , Drumz:3000 , Basis for a Day:1200' },
    { date: '2001-01-02', setlist: 'Basis for a Day:1500 , Cyclone:900' },
  ]);
  assert.deepEqual(r.longestVersions().map((x) => [title(x.song), x.secs]), [['Basis for a Day', 1500], ['Cyclone', 900]]);
  assert.equal(r.longestVersions()[0].show.date, '2001-01-02');
  assert.equal(r.counts().versions, 2);
  assert.equal(r.isVehicle(0), true);
  assert.equal(r.isVehicle(2), false);
});

test('longest takes rank every timed performance, and songs only drops the vehicles', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'Alice in Wonderland Jam:4000 , Basis for a Day:1200' },
    { date: '2001-01-02', setlist: 'Basis for a Day:1500 , Cyclone' },
  ]);
  assert.deepEqual(r.longestTakes(false).map((x) => title(x.song)), ['Alice in Wonderland Jam', 'Basis for a Day', 'Basis for a Day']);
  assert.deepEqual(r.longestTakes(true).map((x) => [title(x.song), x.secs]), [['Basis for a Day', 1500], ['Basis for a Day', 1200]]);
  // Cyclone has no length, so it is on no take board at all.
  assert.ok(!r.longestTakes(false).some((x) => title(x.song) === 'Cyclone'));
});

test('the all-timer ranking keeps only the marked takes, jams included, and every take carries its mark', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'Alice in Wonderland Jam*:4000 , Basis for a Day:1200' },
    { date: '2001-01-02', setlist: 'Basis for a Day*:1500 , Cyclone*' },
  ]);
  assert.deepEqual(r.longestTakes(2).map((x) => [title(x.song), x.secs]), [['Alice in Wonderland Jam', 4000], ['Basis for a Day', 1500]]);
  assert.deepEqual(r.longestTakes(false).map((x) => x.allTimer), [true, true, false]);
  assert.deepEqual(r.longestVersions().map((x) => [title(x.song), x.allTimer]), [['Basis for a Day', true]]);
});

test('longest nights take only the countable shows the tape timed end to end', () => {
  const { records: r } = records([
    { date: '2001-01-01', setlist: 'A:1000 , B:1000' },                       // fully timed, 2000
    { date: '2001-01-02', setlist: 'C:5000 , D' },                            // one song untimed
    { date: '2001-01-03', setlist: 'E:9000 , F:9000', countable: false },     // a radio session
    { date: '2001-01-04', setlist: 'G:1500 , H:1500' },                       // fully timed, 3000
  ]);
  assert.deepEqual(r.longestNights().map((s) => [s.date, s.secs]), [['2001-01-04', 3000], ['2001-01-01', 2000]]);
  assert.equal(r.counts().timedNights, 2);
  assert.equal(r.counts().nights, 3);
});

test('most songs ranks every countable setlist; fewest ranks only the complete ones', () => {
  const { records: r } = records([
    { date: '2001-01-01', setlist: 'A , B , C , D | E , F' },   // 6 songs, two sets
    { date: '2001-01-02', setlist: 'G , H' },                   // 2 songs, one set: partial
    { date: '2001-01-03', setlist: 'I , J | K' },               // 3 songs, two sets
    { date: '2001-01-04', setlist: 'L , M , N , O , P', countable: false },
  ]);
  assert.deepEqual(r.mostSongs().map((s) => [s.date, s.tracks.length]), [['2001-01-01', 6], ['2001-01-03', 3], ['2001-01-02', 2]]);
  assert.deepEqual(r.fewestSongs().map((s) => [s.date, s.tracks.length]), [['2001-01-03', 3], ['2001-01-01', 6]]);
  assert.equal(r.counts().complete, 2);
});

test('debut nights count the first setlist the archive holds for each song', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'A , B , C' },
    { date: '2001-01-02', setlist: 'A , B , D , E' },  // two new ones
    { date: '2001-01-03', setlist: 'A , F' },          // one new one
  ]);
  const rows = r.debutNights();
  assert.deepEqual(rows.map((x) => [x.show.date, x.songs.length]), [['2001-01-01', 3], ['2001-01-02', 2], ['2001-01-03', 1]]);
  assert.deepEqual(rows[1].songs.map(title), ['D', 'E']);
  // The row opens the night with the playhead on the first of its debuts.
  assert.equal(rows[1].k, 2);
});

test('one-offs are the songs played at one show, however often they came round that night', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'A > B > A , C' },                      // A twice in one night
    { date: '2001-01-02', setlist: 'C , D' },                              // C at a second show
    { date: '2001-01-03', setlist: 'E , F', countable: false },            // a radio session only
  ]);
  const rows = r.oneOffs();
  assert.deepEqual(rows.map((x) => title(x.song)), ['D', 'A', 'B']);
  assert.equal(rows.find((x) => title(x.song) === 'A').show.date, '2001-01-01');
  assert.equal(r.counts().oneOffs, 3);
  // A song the archive only has on an uncounted date is played at no show, so it is not a one-off.
  assert.ok(!rows.some((x) => ['E', 'F'].includes(title(x.song))));
});

test('a jam vehicle is never the bread of a ranked sandwich, but may sit in the filling', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'Tractorbeam Jam > Cyclone > Tractorbeam Jam' },        // vehicle bread
    { date: '2001-01-02', setlist: 'Vocal Jam > Basis for a Day > Eulogy > Vocal Jam' },    // vehicle bread, wider
    { date: '2001-01-03', setlist: 'I-Man > Vocal Jam > I-Man' },                           // vehicle filling
    { date: '2001-01-04', setlist: 'Astronaut > Tractorbeam Jam > Cyclone > Astronaut' },   // vehicle inside the chain
  ]);
  assert.deepEqual(r.biggestSandwiches().map((x) => [title(x.bread), x.fill]), [['Astronaut', 2], ['I-Man', 1]]);
  assert.equal(r.counts().nested, 2);
  assert.deepEqual(r.rarestSandwiches().map((x) => [title(x.bread), title(x.filling)]), [['I-Man', 'Vocal Jam']]);
  assert.equal(r.counts().pairingsOnce, 1);
  // The headline stays the strict count over every song, vehicles included.
  assert.equal(r.counts().sandwiches, 2);
  assert.equal(r.counts().pairings, 2);
});

test('a jam vehicle is no debut, and a night with only vehicle debuts leaves the board', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'A , Tractorbeam Jam , B' },
    { date: '2001-01-02', setlist: 'A , Drumz , Vocal Jam' },  // only vehicles are new
    { date: '2001-01-03', setlist: 'A , C' },
  ]);
  const rows = r.debutNights();
  assert.deepEqual(rows.map((x) => [x.show.date, x.songs.map(title)]), [['2001-01-01', ['A', 'B']], ['2001-01-03', ['C']]]);
  assert.equal(rows[1].k, 1);
});

test('a jam vehicle played once is not a one-off', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'A , Tractorbeam Jam , B' },
    { date: '2001-01-02', setlist: 'A , Drumz' },
  ]);
  assert.deepEqual(r.oneOffs().map((x) => title(x.song)), ['B']);
  assert.equal(r.counts().oneOffs, 1);
});

test('a one-off opens the show that counts, not an earlier radio session', () => {
  const { records: r, title } = records([
    { date: '2001-01-01', setlist: 'X , Y , A', countable: false },  // a radio session first
    { date: '2001-01-02', setlist: 'B , A' },                        // the one counted play
    { date: '2001-01-03', setlist: 'B' },
  ]);
  const rows = r.oneOffs();
  assert.deepEqual(rows.map((x) => title(x.song)), ['A']);
  assert.equal(rows[0].show.date, '2001-01-02');
  assert.equal(rows[0].k, 1);
});

test('an archive with a show the setlists have not reached yet ranks without a throw', () => {
  const { records: r } = records([
    { date: '2001-01-01', setlist: 'A:600 > B:600' },
    { date: '2027-01-15', setlist: '' },
  ]);
  for (const board of [r.longestVersions(), r.longestNights(), r.mostSongs(), r.fewestSongs(),
    r.biggestSandwiches(), r.rarestSandwiches(), r.debutNights(), r.oneOffs(), r.longestRuns(false), r.longestRuns(true)]) {
    assert.ok(Array.isArray(board));
    assert.ok(!board.some((x) => (x.show || x).date === '2027-01-15'), 'a night with no setlist reached a board');
  }
  assert.equal(r.counts().nights, 1);
});
