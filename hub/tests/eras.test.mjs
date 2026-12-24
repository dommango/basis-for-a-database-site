// derived.eras() and derived.stretches(): the drummer eras and the Triscuits from core/lineup.js,
// clamped to the archive's span, each placed on a year axis by its first and last show dates.
// Also checks the lineup table itself: every era boundary is a night it lists, with a source.
// Usage: node --test tests/eras.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const derived = (first, last) => makeDerived(fixture([
  { date: `${first}-03-01`, songs: [['Basis for a Day']] },
  { date: `${last}-03-01`, songs: [['Basis for a Day']] },
]));
const eras = (first, last) => derived(first, last).eras();

const core = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core');
const HUB = {};
for (const file of ['lineup.js', 'eras.js']) new Function('HUB', readFileSync(join(core, file), 'utf8'))(HUB); // eslint-disable-line no-new-func

test('the whole archive span holds every era, in order, each from its first show to its last, clamped to the archive’s own first and last shows', () => {
  assert.deepEqual(eras(1995, 2026).map((e) => [e.name, e.first, e.last]), [
    ['Sammy era', '1995-03-01', '2005-08-27'], ['Sammy → Allen', '2005-09-13', '2005-11-19'],
    ['Allen era', '2005-12-28', '2025-09-07'], ['Marlon era', '2025-10-31', '2026-03-01']]);
});

test('bands meet with no gap: each runs to the next era’s first show, inside the changeover year', () => {
  const list = eras(1995, 2026);
  assert.equal(list[0].from, 1994.5);
  assert.equal(list.at(-1).to, 2026.5);
  for (let k = 1; k < list.length; k++) {
    assert.equal(list[k].from, list[k - 1].to, `gap or overlap before ${list[k].name}`);
    assert.equal(list[k].from, HUB.datePos(list[k].first));
  }
  const changeover = list[1];
  assert.ok(changeover.from > 2004.5 && changeover.to < 2005.5, 'the Sammy → Allen band sits inside 2005');
  assert.ok(changeover.from < changeover.to);
});

test('a show date sits in its year’s column by how far through the year it falls', () => {
  assert.equal(HUB.datePos('2005-01-01'), 2004.5);
  assert.ok(Math.abs(HUB.datePos('2005-07-02') - 2005) < 0.01);
  assert.ok(HUB.dateEnd('2005-12-31') === 2005.5);
});

test('a span that misses an era leaves it out and clamps the rest', () => {
  const list = eras(2000, 2010);
  assert.deepEqual(list.map((e) => [e.name, e.first, e.last]), [
    ['Sammy era', '2000-03-01', '2005-08-27'], ['Sammy → Allen', '2005-09-13', '2005-11-19'], ['Allen era', '2005-12-28', '2010-03-01']]);
  assert.equal(list[0].from, 1999.5);
  assert.equal(list.at(-1).to, 2010.5);
});

test('the Triscuits are a stretch over the Sammy era, not a fifth era', () => {
  const d = derived(1995, 2026), [tri] = d.stretches();
  assert.equal(d.eras().length, 4);
  assert.deepEqual([tri.name, tri.first, tri.last], ['Triscuits', '2000-03-11', '2000-07-12']);
  assert.equal(tri.from, HUB.datePos('2000-03-11'));
  assert.equal(tri.to, HUB.dateEnd('2000-07-12'));
  const sammy = d.eras()[0];
  assert.ok(tri.from > sammy.from && tri.to < sammy.to);
  assert.deepEqual(derived(2011, 2026).stretches(), []);
});

test('a show belongs to the last era that starts on or before its date', () => {
  const of = (date) => HUB.eraOf(HUB.lineup.eras, date).name;
  assert.equal(of('1995-02-11'), 'Sammy era');
  assert.equal(of('2005-08-27'), 'Sammy era');
  assert.equal(of('2005-09-13'), 'Sammy → Allen');
  assert.equal(of('2005-12-27'), 'Sammy → Allen');
  assert.equal(of('2005-12-28'), 'Allen era');
  assert.equal(of('2025-09-07'), 'Allen era');
  assert.equal(of('2025-10-31'), 'Marlon era');
});

test('every era boundary and the Triscuits’ ends are nights the lineup table lists, each with a source', () => {
  const nights = new Map(HUB.lineup.changes.flatMap((c) => c.nights).map((n) => [n.date, n]));
  const ends = [...HUB.lineup.eras.flatMap((e) => [e.first, e.last]), ...HUB.lineup.stretches.flatMap((s) => [s.first, s.last])].filter(Boolean);
  for (const date of ends) assert.ok(nights.has(date), `${date} is a boundary with no night in the table`);
  for (const n of nights.values()) {
    assert.match(n.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(n.who, `${n.date} names no one`);
    assert.match(n.source, /^https:\/\//, `${n.date} has no source`);
  }
  for (const c of HUB.lineup.changes) {
    const dates = c.nights.map((n) => n.date);
    assert.deepEqual(dates, [...dates].sort(), `${c.name} nights are out of order`);
  }
});

test('a Triscuits night takes its drums from its own entry, never the era’s drummer, and names Sammy one way', () => {
  const machine = 'Sammy, and DJ Mauricio on a Roland MC-505 drum machine when Sammy plays bass';
  for (const date of ['2000-03-11', '2000-04-15', '2000-04-21', '2000-04-22', '2000-04-29', '2000-05-19', '2000-05-20']) {
    const l = HUB.lineupOn(date);
    assert.equal(l.drums, machine, date);
    assert.match(l.bass, /Sammy/, date);
    assert.doesNotMatch(HUB.lineupLine(date), /Sam Altman/, date);
  }
  for (const date of ['2000-05-13', '2000-06-22', '2000-06-27', '2000-07-12']) assert.ok(HUB.lineupLine(date).startsWith('Drums: Sammy · Triscuits'), date);
  assert.equal(HUB.lineupOn('2000-04-01').drums, 'not specified for this Triscuits night');
  assert.equal(HUB.lineupLine('2000-04-22'), `Drums: ${machine} · Triscuits · Bass: Sammy`);
  assert.equal(HUB.lineupOn('2000-02-01').drums, 'Sam Altman');
  assert.equal(HUB.lineupOn('2000-07-13').drums, 'Sam Altman');
});

test('a night’s drums come from the source’s lineup, then the lineup table, then the drummers it says sat in, then the era', () => {
  const m = (name, plays) => ({ name, plays });
  const band = [m('Jon Gutwillig', 'guitar, vocals'), m('Aron Magner', 'keyboards, vocals'), m('Marc Brownstein', 'bass, vocals')];
  const sat = (name, plays) => ({ guest: { name }, plays });
  assert.equal(HUB.lineupLine('2012-04-20', { lineup: [...band, m('Marlon Lewis', 'drums')] }), 'Drums: Marlon Lewis');
  assert.equal(HUB.lineupOn('2004-01-15', { lineup: [...band, m('Mike Greenfield', 'drums'), m('Sam Altman', 'drums')] }).drums, 'Mike Greenfield, Sam Altman');
  assert.equal(HUB.lineupOn('2005-11-19', { lineup: band, sitIns: [sat('Allen Aucoin', 'drums')] }).drums, 'Mike Greenfield, Jim Riordan, Allen Aucoin');
  const night = { lineup: band, sitIns: [sat('Johnny Rabb', 'drums'), sat('Johnny Rabb', 'drums'), sat('Sam Altman', 'drums'), sat('Ana', 'vocals')] };
  assert.equal(HUB.lineupOn('2010-12-31', night).drums, 'Johnny Rabb, Sam Altman');
  assert.equal(HUB.lineupOn('2006-04-14', { lineup: null }).drums, 'Allen Aucoin');
  assert.equal(HUB.lineupOn('2012-04-20', { lineup: band.slice(0, 2) }).drums, 'not listed');
});

test('the lineup line names who else played and which of the three was missing, but not one of them on their own instrument', () => {
  const m = (name, plays) => ({ name, plays });
  const spring = [m('Tom Hamilton', 'guitar'), m('Chris Michetti', 'guitar'), m('Jon Gutwillig', 'midi, vocals'), m('Aron Magner', 'keyboards'), m('Allen Aucoin', 'drums')];
  assert.equal(HUB.lineupLine('2012-04-21', { lineup: spring }),
    'Drums: Allen Aucoin · With: Tom Hamilton (guitar), Chris Michetti (guitar), Jon Gutwillig (midi, vocals) · Without: Marc Brownstein');
  const plain = [m('Jon Gutwillig', 'guitar'), m('Aron Magner', 'keyboards'), m('Marc Brownstein', 'bass'), m('Allen Aucoin', 'drums')];
  assert.equal(HUB.lineupLine('2012-04-20', { lineup: plain }), 'Drums: Allen Aucoin');
  const tri = [m('Jon Gutwillig', 'guitar, vocals'), m('Aron Magner', 'keyboards, vocals'), m('Sam Altman', 'drums')];
  assert.equal(HUB.lineupLine('2000-04-22', { lineup: tri }),
    'Drums: Sammy, and DJ Mauricio on a Roland MC-505 drum machine when Sammy plays bass · Triscuits · Bass: Sammy');
});

test('the Mega-Biscuits are a stretch over the Allen era, each night naming who played guitar, and Michetti and Hamilton are its fill-ins', () => {
  const d = derived(1995, 2026), mega = d.stretches()[1];
  assert.deepEqual([mega.name, mega.first, mega.last], ['Mega-Biscuits', '2010-03-19', '2010-05-08']);
  assert.deepEqual(HUB.lineup.stretches[1].fillIns, ['Chris Michetti', 'Tom Hamilton']);
  const m = (name, plays) => ({ name, plays });
  const april = [m('Jon Gutwillig', 'midi, vocals'), m('Aron Magner', 'keyboards, vocals'), m('Marc Brownstein', 'bass, vocals'),
    m('Allen Aucoin', 'drums'), m('Tom Hamilton', 'guitar'), m('Chris Michetti', 'guitar')];
  assert.equal(HUB.lineupLine('2010-04-16', { lineup: april }),
    'Drums: Allen Aucoin · Mega-Biscuits · Guitar: Chris Michetti, Tom Hamilton · With: Jon Gutwillig (midi, vocals)');
  const boston = [m('Aron Magner', 'keyboards, vocals'), m('Marc Brownstein', 'bass, vocals'), m('Allen Aucoin', 'drums'), m('Chris Michetti', 'guitar')];
  assert.equal(HUB.lineupLine('2010-03-19', { lineup: boston }),
    'Drums: Allen Aucoin · Mega-Biscuits · Guitar: Chris Michetti, Joe Zarick · Without: Jon Gutwillig');
  assert.match(HUB.lineupOn('2010-03-19').note, /^Jon out/);
  assert.match(HUB.lineupOn('2010-04-14').note, /MIDI keyboard and vocals/);
  assert.match(HUB.lineupOn('2010-05-07').note, /back on guitar/);
  assert.equal(HUB.lineupOn('2010-05-27').stretch, null);
});

test('the 2010 New Year’s Run names each night’s drummers, with Allen out in hospital', () => {
  const m = (name, plays) => ({ name, plays });
  const band = [m('Jon Gutwillig', 'guitar, vocals'), m('Aron Magner', 'keyboards, vocals'), m('Marc Brownstein', 'bass, vocals')];
  const sourceLineup = {
    '2010-12-27': [...band, m('Mike Greenfield', 'drums')], '2010-12-28': band, '2010-12-29': [...band, m('Sam Altman', 'drums')],
    '2010-12-30': [...band, m('Sam Altman', 'drums')], '2010-12-31': band,
  };
  const want = { '2010-12-27': 'Mike Greenfield', '2010-12-28': 'Adam Deitch, Darren Shearer', '2010-12-29': 'Sam Altman',
    '2010-12-30': 'Sam Altman', '2010-12-31': 'Johnny Rabb, Sam Altman' };
  for (const [date, who] of Object.entries(want)) {
    const l = HUB.lineupOn(date, { lineup: sourceLineup[date] });
    assert.equal(l.drums, who, date);
    assert.match(l.note, /^Allen out: asthma attack/, date);
    assert.match(l.source, /^https:\/\//, date);
  }
  assert.match(HUB.lineupOn('2010-12-30', { lineup: sourceLineup['2010-12-30'] }).note, /Johnny Rabb on Save the Robots, Air Song and Spacebirdmatingcall/);
  assert.equal(HUB.lineupOn('2011-01-13').drums, 'Allen Aucoin');
});

test('1999-12-07 is a Magner & Barber duo set, not a band show missing Brownstein', () => {
  const m = (name, plays) => ({ name, plays });
  const duo = [m('Jon Gutwillig', 'guitar, vocals'), m('Aron Magner', 'keyboards, vocals')];
  const line = HUB.lineupLine('1999-12-07', { lineup: duo });
  assert.equal(line, 'Duo set: Aron Magner (piano), Jon Gutwillig (electric guitar) · no drums or bass');
  assert.doesNotMatch(line, /Without/);
});

test('one show’s lineup line never names an era, while the charts and filters keep every one', () => {
  const names = HUB.lineup.eras.map((e) => e.name);
  for (const date of ['1999-10-31', '2000-04-22', '2005-11-19', '2012-04-20', '2025-10-31', '2026-12-20']) {
    const line = HUB.lineupLine(date);
    for (const name of names) assert.ok(!line.includes(name), `${date}: ${line}`);
    assert.match(line, /^Drums: ./);
  }
  assert.equal(HUB.lineupLine('2026-12-20'), 'Drums: Marlon Lewis');
  assert.deepEqual(derived(1995, 2026).eras().map((e) => e.name), names);
});
