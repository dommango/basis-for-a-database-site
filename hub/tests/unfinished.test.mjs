// derived.unfinished() and derived.leftHanging(): songs left open one night and finished on a later
// one, read off the source's own completions and its marks on both plays, or off a finish its setlist notes name, rather than inferred. Pinned
// here on synthetic setlists rather than on the real archive, which would move under the test.
// Usage: node --test tests/unfinished.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, loadHub, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const SONG = 'Basis for a Day';
const UNFINISHED = 4, ENDING_ONLY = 32;   // core/marks.js

// A night that leaves the song open, as the source marks it.
const openNight = (over = {}) => ({ date: '2002-01-01', venue: 'First room',
  songs: [['Voices Insane', 0, 1, 1679], [SONG, 0, 1, 1163, false, UNFINISHED], ['Bernstein and Chasnoff', 0, 0, 1086]], ...over });
// A night that finishes it: the source links its track 1 back to track 1 of the night left open.
const endNight = (over = {}) => ({ date: '2002-01-02', venue: 'Second room',
  songs: [['M.E.M.P.H.I.S.', 0, 1, 929], [SONG, 0, 0, 300, false, ENDING_ONLY]], finishes: [[1, '2002-01-01', 1]], ...over });
// A setlist with no trace of the song, for counting the distance between two nights.
const filler = (n) => ({ date: `2002-01-1${n}`, venue: `Filler ${n}`, songs: [['Filler One', 0, 0, 400]] });

const derived = (spec) => makeDerived(fixture(spec));

test('a completion is a pair: the night left open, the night it was finished, and the plays on each', () => {
  const rows = derived([openNight(), endNight()]).unfinished();
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.from.date, '2002-01-01');
  assert.equal(row.to.date, '2002-01-02');
  assert.equal(row.open.k, 1);
  assert.equal(row.ending.k, 1);
  assert.equal(row.open.secs, 1163);
  assert.equal(row.ending.secs, 300);
  assert.equal(row.len, 0, 'no setlists in between');
  assert.equal(row.days, 1);
  assert.equal(row.sameRun, false, 'two rooms are two runs');
});

test('only the source’s completions make a pair: a segue out and a short take back are not enough', () => {
  assert.equal(derived([openNight(), endNight({ finishes: [] })]).unfinished().length, 0);
});

// The two nights with the marks given in place of their own, linked by the source either way.
const linked = (openMarks, endMarks) => derived([
  openNight({ songs: [['Voices Insane', 0, 1, 1679], [SONG, 0, 1, 1163, false, openMarks]] }),
  endNight({ songs: [['M.E.M.P.H.I.S.', 0, 1, 929], [SONG, 0, 0, 300, false, endMarks]] })]);

test('a link counts only with both marks: unfinished on the earlier play and ending only on the later', () => {
  const DYSLEXIC = 2;
  assert.equal(linked(UNFINISHED, ENDING_ONLY).unfinished().length, 1);
  assert.equal(linked(UNFINISHED | DYSLEXIC, ENDING_ONLY | DYSLEXIC).unfinished().length, 1, 'other marks beside the two do not matter');
  for (const [openMarks, endMarks] of [[UNFINISHED, 0], [UNFINISHED, DYSLEXIC], [0, ENDING_ONLY], [ENDING_ONLY, ENDING_ONLY], [DYSLEXIC, DYSLEXIC], [0, 0]]) {
    const d = linked(openMarks, endMarks);
    assert.equal(d.unfinished().length, 0, `${openMarks} to ${endMarks} made a pair`);
    assert.equal(d.leftHanging().length, openMarks & UNFINISHED ? 1 : 0, `${openMarks} to ${endMarks}: only the mark leaves a play unfinished`);
  }
});

test('a setlist note makes a pair without the ending mark or the link, but never without the unfinished mark', () => {
  const noted = (openMarks, endMarks, finishes) => derived([
    openNight({ songs: [['Voices Insane', 0, 1, 1679], [SONG, 0, 1, 1163, false, openMarks]] }),
    endNight({ songs: [['M.E.M.P.H.I.S.', 0, 1, 929], [SONG, 0, 0, 300, false, endMarks]], finishes, noted: [[1, '2002-01-01', 1]] })]);
  const link = [[1, '2002-01-01', 1]];
  for (const [what, d] of [['no link', noted(UNFINISHED, 0, [])], ['a link', noted(UNFINISHED, 0, link)], ['a link and both marks', noted(UNFINISHED, ENDING_ONLY, link)]]) {
    assert.deepEqual(d.unfinished().map((r) => [r.from.date, r.to.date]), [['2002-01-01', '2002-01-02']], what);
    assert.equal(d.leftHanging().length, 0, `${what}: still counted as having no finish noted`);
  }
  assert.equal(noted(0, 0, link).unfinished().length, 0, 'the earlier play is not marked unfinished');
});

test('a pair is not capped by distance, and counts the setlists in between', () => {
  const between = Array.from({ length: 9 }, (_, i) => filler(i));
  const rows = derived([openNight(), ...between, filler(9), endNight({ date: '2003-01-01' })]).unfinished();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].len, 10);
  assert.equal(rows[0].days, 365);
});

test('a finish on a later night at the same venue is the same run', () => {
  const [row] = derived([openNight(), endNight({ venue: 'First room' })]).unfinished();
  assert.equal(row.sameRun, true);
});

test('a song finished as another title keeps the song it was left open in', () => {
  const D = fixture([openNight(), endNight({ songs: [['M.E.M.P.H.I.S.', 0, 1, 929], ['Liquid Lazer', 0, 0, 300, false, ENDING_ONLY]] })]);
  const [row] = makeDerived(D).unfinished();
  assert.equal(D.songs[row.song].title, SONG);
  assert.equal(D.songs[row.ending.song].title, 'Liquid Lazer');
});

test('the pairs run longest wait first, and each night can find the pairs it belongs to', () => {
  const second = [{ date: '2003-01-01', venue: 'Third room',
    songs: [['Voices Insane', 0, 1, 1679], [SONG, 0, 1, 1163, false, UNFINISHED]] },
  { date: '2003-03-01', venue: 'Fourth room', songs: [[SONG, 0, 0, 300, false, ENDING_ONLY]], finishes: [[0, '2003-01-01', 1]] }];
  const D = fixture([openNight(), endNight(), ...second]);
  const d = makeDerived(D);
  const rows = d.unfinished();
  assert.deepEqual(rows.map((r) => r.days), [59, 1], 'the longest wait is not first');
  assert.ok(Object.isFrozen(rows));
  const open = D.shows.find((s) => s.date === '2002-01-01');
  assert.deepEqual(d.unfinishedFor(open).map((r) => r.to.date), ['2002-01-02']);
  const end = D.shows.find((s) => s.date === '2002-01-02');
  assert.deepEqual(d.unfinishedFor(end).map((r) => r.from.date), ['2002-01-01']);
  assert.deepEqual(d.unfinishedFor(D.shows.find((s) => s.date === '2003-03-01')).map((r) => r.from.date), ['2003-01-01']);
});

test('a play marked unfinished with no finish noted is left hanging', () => {
  const d = derived([openNight(), endNight(), openNight({ date: '2002-02-01' })]);
  const hanging = d.leftHanging();
  assert.deepEqual(hanging.map((h) => [h.show.date, h.track.k]), [['2002-02-01', 1]]);
  assert.ok(Object.isFrozen(hanging));
  assert.equal(derived([endNight({ finishes: [] })]).leftHanging().length, 0, 'an unmarked play is never left hanging');
});

// What the view says of the longest wait, from its own Try, over a stand-in for the drawn page.
function longestWait(spec) {
  const data = fixture(spec), rows = makeDerived(data).unfinished();
  const HUB = loadHub([]);
  let def = null;
  Object.assign(HUB, { el: () => ({}), fmt: (n) => String(n), mmss: String, register: (d) => { def = d; } });
  loadHub(['unfinished.js'], HUB);
  const node = { replaceChildren() {}, querySelectorAll: () => [], querySelector: () => null };
  return def.tries[0].run({ ctx: { data, derived: makeDerived(data) }, rows, shown: rows.length, i: 0, card: node, listEl: node, strip: { select() {} } });
}

test('the view counts the wait in days, with the setlists in between', () => {
  const said = longestWait([openNight(), filler(1), filler(2), endNight({ date: '2002-12-29' })]);
  assert.match(said, /finished 362 days later, 2 setlists in between\.$/);
  assert.doesNotMatch(said, /nights later/);
});

// What Dissect a show's narrator says as the playhead lands on track k of the night given.
function narrated(spec, date, k) {
  const data = fixture(spec), HUB = loadHub([]);
  Object.assign(HUB, { el: () => ({}), fmt: String, register() {} });
  loadHub(['one-show.js'], HUB);
  const said = HUB.narrateSong({ data, derived: HUB.makeDerived(data) }, data.shows.find((s) => s.date === date), k);
  return said.a + said.b;
}

test('the narrator names a finish night only for a pair, and says no finish is noted for the rest', () => {
  assert.equal(narrated([openNight(), endNight()], '2002-01-01', 1), `${SONG} left open … finished on 2002-01-02 · unfinished`);
  const bare = [openNight(), endNight({ songs: [['M.E.M.P.H.I.S.', 0, 1, 929], [SONG, 0, 0, 300]] })];
  assert.equal(narrated(bare, '2002-01-01', 1), `${SONG} left unfinished, no finish noted >`);
  assert.equal(narrated(bare, '2002-01-02', 1), SONG);
});

test('a song that came back the same night was left unfinished only if the source marks it so', () => {
  const night = (marks) => [{ date: '2002-01-01', songs: [[SONG, 0, 1, 600, false, marks], ['Voices Insane', 0, 1, 500], [SONG, 0, 0, 300]] }];
  assert.equal(narrated(night(0), '2002-01-01', 0), `${SONG} … reprised 2 songs from now`);
  assert.equal(narrated(night(UNFINISHED), '2002-01-01', 0), `${SONG} left unfinished … reprised 2 songs from now`);
});

test('a marked play whose song comes back the same night marked ending only was finished that night', () => {
  const night = (first, last) => [{ date: '2002-01-01', songs: [[SONG, 0, 1, 600, false, first], ['Voices Insane', 0, 0, 500], [SONG, 1, 0, 300, false, last]] }];
  const done = night(UNFINISHED, ENDING_ONLY);
  assert.equal(derived(done).leftHanging().length, 0, 'it still counts as having no finish noted');
  assert.equal(derived(done).unfinished().length, 0, 'it is not a wait between two nights');
  assert.equal(narrated(done, '2002-01-01', 0), `${SONG} left unfinished … finished later that night`);
  assert.equal(derived(night(UNFINISHED, 0)).leftHanging().length, 1, 'coming back without the mark is not a finish');
  assert.equal(derived(night(ENDING_ONLY, UNFINISHED)).leftHanging().length, 1, 'an ending before it is not its finish');
  assert.equal(derived(night(UNFINISHED | ENDING_ONLY, 0)).leftHanging().length, 1, 'a play is not its own finish');
});

test('a setlist note naming a same-night finish counts as the ending only mark does, once, with or without that mark', () => {
  const night = (first, last, notedEndings = [2]) => [{ date: '2002-01-01', songs: [[SONG, 0, 1, 600, false, first], ['Voices Insane', 0, 0, 500], [SONG, 1, 0, 300, false, last]], notedEndings }];
  for (const [what, last] of [['no mark', 0], ['the source has since marked it', ENDING_ONLY]]) {
    const done = night(UNFINISHED, last);
    assert.equal(derived(done).leftHanging().length, 0, `${what}: it still counts as having no finish noted`);
    assert.equal(derived(done).unfinished().length, 0, `${what}: it is not a wait between two nights`);
    assert.equal(narrated(done, '2002-01-01', 0), `${SONG} left unfinished … finished later that night`, what);
  }
  assert.equal(derived(night(0, 0)).finishedSameNight(fixture(night(0, 0)).shows[0], 0), false, 'the earlier play is not marked unfinished');
  assert.equal(derived(night(UNFINISHED, 0, [1])).leftHanging().length, 1, 'a note on another song is not its finish');
  assert.equal(derived([...night(UNFINISHED, 0, []), { ...night(0, 0)[0], date: '2002-01-02' }]).leftHanging().length, 1, 'a note on another night is not its finish');
});

test('the drum jam is no song left unfinished, with a finish noted or without', () => {
  const d = derived([openNight({ songs: [['Voices Insane'], ['Drumz', 0, 0, 0, false, UNFINISHED]] }),
    endNight({ songs: [['M.E.M.P.H.I.S.'], ['Drumz', 0, 0, 0, false, ENDING_ONLY]] }),
    { date: '2002-01-03', venue: 'Third room', songs: [['Drumz', 0, 0, 0, false, UNFINISHED], [SONG, 0, 0, 900, false, UNFINISHED]] }]);
  assert.equal(d.unfinished().length, 0);
  assert.deepEqual(d.leftHanging().map((x) => [x.show.date, x.track.k]), [['2002-01-03', 1]]);
});
