// HUB.topSongsStory: the story the Top songs film tells, worked out from the run by rule.
// Usage: node --test tests/top-songs-story.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';
import { storyArchive } from './top-songs-story-archive.mjs';

const { songRun, makeDerived, topSongsStory } = loadHub(['top-songs-run.js', 'top-songs-story-scenes.js', 'top-songs-story.js']);
const JAM = 0.5;   // where this file's stand-in for HUB.tapeJam puts a start: halfway in
const { topSongsFilmStart } = loadHub(['top-songs-film-starts.js'], { tapeJam: () => JAM });
const TAPED = ['1992-01-05', '1992-11-05', '2000-01-10', '2001-02-20', '2001-03-05'];
function told(taped = TAPED, more = []) {
  const a = storyArchive(taped, more), run = songRun(makeDerived(a.D)), story = topSongsStory(run, a.songs);
  const title = (song) => a.songs[song].title, date = (i) => run.shows[i].date;
  const scene = (id) => story.scenes.find((s) => s.id === id), lines = (id) => scene(id).lines.map((l) => l.text);
  // Every tenth of a second of a cut, as moments.
  const sweep = (cut, still = false) => Array.from({ length: Math.floor(cut.total * 10) }, (_, n) => story.moment(cut, n / 10, still));
  return { ...a, run, story, title, date, scene, lines, sweep };
}
const A = told();

test('the cast is found by rule: who leads, who led longest, the first of their own songs to lead, its rival and the climber', () => {
  const { cast } = A.story;
  assert.deepEqual(['now', 'king', 'founder', 'rival', 'climber'].map((n) => A.title(cast[n])), ['Now', 'King', 'Founder', 'Rival', 'Climber']);
});

test('the moments are shows of the run: the first tie and first lead, the long stretch alone, the catch and the show that pulled clear', () => {
  const { at } = A.story, dates = Object.fromEntries(['share', 'alone', 'aloneFrom', 'widest', 'caught', 'firstLead', 'clear', 'inTen', 'third'].map((n) => [n, A.date(at[n])]));
  assert.deepEqual(dates, { share: '1992-04-05', alone: '1992-05-05', aloneFrom: '1992-11-05', widest: '1994-03-10', caught: '2001-02-20',
    firstLead: '2001-03-05', clear: '2001-05-05', inTen: '1996-04-10', third: '1997-04-10' });
  assert.equal(at.levels, 2, 'King drew level twice more after Now first led');
});

test('every name and number in a line is read from the run', () => {
  assert.deepEqual(A.lines('covers'), ['1990. The most-played song is a Dylan cover.', 'Then a Zappa one.']);
  assert.deepEqual(A.lines('founders'), ['Founder: the first of their own songs to lead.', 'Rival takes the top once. Founder takes it back once.']);
  assert.deepEqual(A.lines('scramble'), ['It does not last. Founder takes the top.', 'King takes it back once.', 'Alone again. Nobody draws level for 8 years.']);
  assert.deepEqual(A.lines('chase'), ['Back at the top. End of 1994: Now is 12 plays behind.', 'End of 1996: 6 behind.', 'End of 1998: two behind.',
    'Then two more years, never more than three apart, never level.']);
  assert.deepEqual(A.lines('finish'), ['2001. King 30, Now 29.', 'One behind.', 'Level at 31.', 'Now leads, for the first time.',
    'King draws level two more times. Now answers every time.', 'Now by one. They have not been level since.']);
  assert.deepEqual(A.lines('since'), ['Since then Now has been played 3 times, King 1.', 'Today: Now 37, King 34.']);
  assert.deepEqual(A.lines('next').slice(0, 3), ['Next: Climber is seven plays behind King.', 'Since the start of 2000: Climber 5 plays, King 6.', 'And 8th place: three songs one play apart.']);
  assert.deepEqual(A.lines('door'), ['In the five years since, the top ten has let in one new song.', 'Climber keeps climbing: 3rd.', 'Filler 7 in, Founder out.'],
    'the lines of a scene go in the order of their shows');
});

test('the story stays true as shows are added: nothing in it is written down', () => {
  const B = told(TAPED, [{ date: '2001-08-05', songs: ['King', 'Climber'] }]);
  assert.equal(B.lines('since').at(-1), 'Today: Now 37, King 35.');
  assert.equal(B.lines('next')[0], 'Next: Climber is seven plays behind King.');
  assert.equal(B.date(B.scene('since').to), '2001-08-05');
});

// Later shows of one song each, a week apart, after the scripted archive's last.
const later = (...songs) => songs.map((s, n) => ({ date: new Date(Date.UTC(2001, 7, 5 + n * 7)).toISOString().slice(0, 10), songs: [s] }));
const many = (song, n) => Array(n).fill(song);

test('the climber drawing level with, passing and leading over the king changes only what the last scenes say', () => {
  const next = (n) => told(TAPED, later(...many('Climber', n)));
  assert.equal(next(6).lines('next')[0], 'Next: Climber is one play behind King.');
  assert.equal(next(7).lines('next')[0], 'Next: Climber is level with King at 34.');
  assert.equal(next(8).lines('next')[0], 'Climber has passed King. Next: it is two plays behind Now.');
  const led = next(11);
  assert.equal(led.lines('next')[0], 'Climber has passed King. No song has more plays.');
  assert.equal(led.lines('since').at(-1), 'Today: Now 37, King 34. Climber leads with 38.');
  assert.deepEqual(led.lines('finish'), A.lines('finish'));
  assert.deepEqual([led.story.cuts.full.total, led.story.cuts.full.parts.length], [177, 10]);
});

test('the top two level again, and the old leader back on top, are told as they stand and the finish claims no more than is true', () => {
  const level = told(TAPED, later(...many('King', 3))), back = told(TAPED, later(...many('King', 4)));
  for (const B of [level, back]) {
    assert.deepEqual(B.lines('finish').slice(-2), ['King draws level two more times. Now answers every time.', 'Now by one.']);
    assert.deepEqual([B.title(B.story.cast.king), B.title(B.story.cast.now)], ['King', 'Now']);
  }
  assert.equal(level.lines('since').at(-1), 'Today: Now 37, King 37. Level again.');
  assert.equal(back.lines('since').at(-1), 'Today: Now 37, King 38. King leads again.');
  const answered = told(TAPED, later(...many('King', 3), 'Now'));
  assert.deepEqual(answered.lines('finish').slice(-2), ['King draws level three more times. Now answers every time.', 'Now by one. They have not been level since.']);
});

test('a song that stood outside the story may lead, and a new long stretch on top may end, and there is still a film', () => {
  const other = told(TAPED, later(...many('Filler 1', 30)));
  assert.equal(other.lines('since').at(-1), `Today: Now 37, King 34. Filler 1 leads with ${other.run.plays(other.song('Filler 1'), other.run.last)}.`);
  const long = told(TAPED, later(...many('Now', 90), ...many('Filler 1', 120)));
  assert.equal(long.title(long.run.leader(long.run.last)), 'Filler 1');
  assert.equal(long.story.cuts.full.parts.length, 10);
  const old = told(TAPED, later(...many('Founder', 60), ...many('Filler 1', 120)));
  assert.equal(old.title(old.run.leader(old.run.last)), 'Filler 1');
  assert.deepEqual([old.title(old.story.cast.king), old.title(old.story.cast.now), old.story.cuts.full.parts.length], ['King', 'Now', 10], 'a stretch with no story round it gives way to the next');
});

test('a song that drops out of the top ten and comes back is not counted as a new song twice', () => {
  const B = told(TAPED, later('Founder', 'Founder', 'Founder', 'Filler 7', 'Filler 7', 'Filler 7', 'Founder', 'Founder', 'Founder'));
  const entries = B.story.at.after.length, ten = (i) => B.run.order(i).slice(0, 10), first = ten(B.story.at.inTen), fresh = new Set();
  for (let i = B.story.at.inTen; i <= B.run.last; i++) for (const s of ten(i)) if (!first.includes(s)) fresh.add(s);
  assert.ok(entries > fresh.size, 'this case needs a song that came back');
  assert.match(B.lines('door')[0], new RegExp(`has let in ${['no', 'one', 'two', 'three'][fresh.size]} new songs?\\.$`));
});

test('a place in a line is the board’s: songs level on plays share it, and the next is skipped', () => {
  const spoken = (id, re) => Number(A.lines(id).map((l) => l.match(re)).find(Boolean)[1]);
  // The rule itself, counted from the plays: one more than the songs with more plays.
  const rule = (song, i) => 1 + A.run.songs.filter((s) => A.run.plays(s, i) > A.run.plays(song, i)).length;
  const { king, climber } = A.story.cast, { at } = A.story, climb = A.scene('climb').from;
  assert.notEqual(rule(king, climb), A.run.row(king, climb), 'this case needs a tie above the song');
  assert.equal(spoken('climb', /is (\d+)(?:st|nd|rd|th)\.$/), rule(king, climb));
  assert.equal(spoken('middle', /in (\d+)(?:st|nd|rd|th) place/), rule(climber, at.from));
  assert.equal(spoken('door', /climbing: (\d+)/), rule(climber, at.third));
});

test('an archive too thin for the rules has no story', () => {
  const D = fixture([{ date: '2001-01-01', songs: [['Floes'], ['Crickets']] }, { date: '2001-01-02', songs: [['Floes']] }]);
  assert.equal(topSongsStory(songRun(makeDerived(D)), D.songs.map((s) => ({ ...s, kind: 'original' }))), null);
});

test('the whole story is ten scenes in 2:57 and the one-minute cut is the race for first, each scene starting where the last ended', () => {
  const { full, short } = A.story.cuts;
  assert.deepEqual([full.total, full.parts.length, short.total], [177, 10, 60]);
  assert.deepEqual(short.parts.map((p) => p.scene.id), ['climb', 'scramble', 'chase', 'finish', 'since']);
  for (const cut of [full, short]) cut.parts.forEach((p, n) => assert.equal(p.t0, n ? cut.parts[n - 1].t0 + cut.parts[n - 1].dur : 0));
});

test('in both cuts every line is up for at least the least time, and starts with the show it describes', () => {
  const LINE = topSongsStory.LINE;
  for (const cut of Object.values(A.story.cuts)) {
    for (const p of cut.parts) {
      const starts = [...p.lay.lineAt, p.dur];
      p.scene.lines.forEach((l, n) => {
        assert.ok(starts[n + 1] - starts[n] >= LINE - 1e-9, `${cut.id} ${p.scene.id}: "${l.text}" is up ${(starts[n + 1] - starts[n]).toFixed(2)} s`);
        const m = A.story.moment(cut, p.t0 + starts[n]);
        assert.deepEqual([m.scene.id, m.line, m.text], [p.scene.id, n, l.text]);
        if (l.i != null && n) assert.equal(m.i, p.scene.steps.find((s) => s.i >= l.i).i, `${cut.id} ${p.scene.id}: "${l.text}" starts on its show`);
      });
    }
  }
});

test('the film runs forward: the show never goes back inside a scene, and the last moment is the last show', () => {
  for (const cut of Object.values(A.story.cuts)) {
    const all = A.sweep(cut);
    all.forEach((m, n) => { if (n && all[n - 1].n === m.n) assert.ok(m.i >= all[n - 1].i, `${cut.id} ${m.scene.id} at ${n / 10}`); });
    assert.equal(all.at(-1).i, A.run.last);
  }
});

test('with motion off a line is one still: the show its line starts on, held as long as the line is up', () => {
  const cut = A.story.cuts.full, p = cut.parts.find((x) => x.scene.id === 'finish'), n = p.scene.lines.findIndex((l) => l.text === 'Level at 31.');
  const from = p.lay.lineAt[n], to = p.lay.lineAt[n + 1], stills = [0, 0.4, 0.9].map((f) => A.story.moment(cut, p.t0 + from + (to - from) * f, true));
  assert.deepEqual(stills.map((m) => A.date(m.i)), ['2001-02-20', '2001-02-20', '2001-02-20']);
  assert.ok(Math.abs(stills[0].stays - (to - from)) < 1e-9);
  const pictures = new Set(A.sweep(cut, true).filter((m) => m.scene.id === 'finish').map((m) => `${m.line}:${m.i}`));
  assert.equal(pictures.size, p.scene.lines.length, 'one still a line');
});

test('a scene plays the tape of its song on its night, else the nearest night that has one, and none where the song was never taped', () => {
  const tape = (id) => A.scene(id).tape, of = (t) => [A.title(t.song), A.date(t.show), t.exact];
  assert.deepEqual(of(tape('scramble')), ['King', '1992-11-05', true]);
  assert.deepEqual(of(tape('climb')), ['King', '1992-01-05', false], 'the night it first led alone has no tape: the nearest taped night');
  assert.deepEqual(of(tape('finish')), ['Now', '2001-02-20', true]);
  assert.deepEqual(tape('finish').backups.map((b) => A.date(b.show)), ['2001-03-05', '2000-01-10'], 'the other takes stand by, nearest first');
  assert.equal(tape('founders'), null);
});

test('scenes that share a tape are one take: the finish runs on into the scene after it, and the one-minute cut has two tapes', () => {
  const takes = (cut) => cut.parts.filter((p) => !p.carries).map((p) => (p.tape ? `${A.title(p.tape.song)} ${A.date(p.tape.show)}` : 'none'));
  assert.deepEqual(A.story.cuts.full.parts.filter((p) => p.carries).map((p) => p.scene.id), ['door', 'since']);
  assert.deepEqual(takes(A.story.cuts.full), ['none', 'none', 'King 1992-01-05', 'King 1992-11-05', 'Climber 2000-01-10', 'Now 2000-01-10', 'Now 2001-02-20', 'Climber 2000-01-10']);
  assert.deepEqual(takes(A.story.cuts.short), ['King 1992-11-05', 'Now 2001-02-20']);
});

test('the tape line never calls another night’s tape tonight’s, and says plainly what is missing when the night has none', () => {
  const { story } = A, cut = story.cuts.full;
  const said = (id, pick) => { const m = A.sweep(cut).filter((x) => x.scene.id === id && x.part.tape).find(pick); return story.tapeSaid(m.part, m).text; };
  for (const m of A.sweep(cut).filter((x) => x.part.tape)) {
    const s = story.tapeSaid(m.part, m);
    assert.equal(s.substitute, /^(No tape of |The \S+ tape (does not have|would not play)|The (earliest|nearest) tape of )/.test(s.text), s.text);
    assert.ok(!/substitute/i.test(s.text), s.text);
    if (s.text === 'Tonight’s tape.') assert.equal(m.part.tape.show, m.i);
    if ((m.beat || m.stays >= 1) && !A.run.shows[m.i].source) assert.ok(s.text.startsWith(`No tape of ${A.date(m.i)}. This is `) || s.text.startsWith(`No tape of ${A.title(m.part.tape.song)} from these nights. This is `), `${A.date(m.i)}: ${s.text}`);
  }
  assert.equal(said('finish', (m) => m.i === story.at.caught), 'Tonight’s tape.');
  assert.equal(said('finish', (m) => m.i === story.at.firstLead), 'The tape of the night the two drew level.', 'a taped night under the one long take is not a substitute');
  assert.equal(said('since', (m) => m.i === story.at.clear && !m.beat), 'The tape carries on: the night the two drew level.');
  assert.equal(said('finish', (m) => m.i === story.at.clear), 'No tape of 2001-05-05. This is 2001-02-20, the night the two drew level.');
  assert.equal(said('climb', (m) => m.i === story.at.alone), 'No tape of 1992-05-05. This is the nearest, from 1992-01-05.');
  assert.equal(said('middle', (m) => m.beat), 'No tape of 1996-04-10. This is the earliest, from 2000-01-10.', 'a held moment is said by its own date');
  const after = cut.parts.find((x) => x.scene.id === 'since'), carried = cut.parts.find((x) => x.scene.id === 'finish').tape;
  assert.equal(story.tapeSaid(after, story.moment(cut, after.t0 + 0.1), carried).text, 'The tape carries on: the night the two drew level.', 'the take carried in from the scene before is the scene’s own');
  const p = cut.parts.find((x) => x.scene.id === 'finish'), m = story.moment(cut, p.t0 + 1);
  assert.equal(story.tapeSaid(p, m, p.tape.backups[0]).text, 'No tape of 2001-01-05. The 2001-02-20 tape would not play. This is another tape of the song, from 2001-03-05.');
});

// Each line of the tape line as a cut plays, in order: what it says, the scene, how long it is up, and the nights on
// screen under it.
function spoken(cut, S = A) {
  return S.sweep(cut).filter((m) => m.part.tape).reduce((all, m) => {
    const text = S.story.tapeSaid(m.part, m).text, last = all.at(-1);
    return last && last.text === text && last.part === m.part ? [...all.slice(0, -1), { ...last, secs: last.secs + 0.1, nights: last.nights.add(m.i) }] : [...all, { text, part: m.part, secs: 0.1, nights: new Set([m.i]) }];
  }, []);
}

test('stops on one untaped night after another are said once, of them all, not night by night', () => {
  const { story } = A, cut = story.cuts.full, scramble = spoken(cut).filter((x) => x.part.scene.id === 'scramble');
  // The scripted spring: the film stops on 1992-07-05 and 1992-09-05, neither taped, on its way to the taped 1992-11-05.
  assert.deepEqual(scramble.map((x) => x.text), ['No tape of King from these nights. This is 1992-11-05, the night its long stretch alone began.', 'Tonight’s tape.']);
  assert.ok(['1992-07-05', '1992-09-05'].every((d) => [...scramble[0].nights].map(A.date).includes(d)));
  // Years of untaped year-ends on both sides of the song's first tape: one line, and it claims no more than is true of each.
  const chase = spoken(cut).filter((x) => x.part.scene.id === 'chase');
  assert.deepEqual(chase.map((x) => x.text), ['No tape of Now from these nights. This is another tape of the song, from 2000-01-10.']);
  for (const c of Object.values(story.cuts)) {
    for (const x of spoken(c)) assert.ok(x.secs >= 0.95 || x.nights.has(x.part.tape.show), `"${x.text}" is up for ${x.secs.toFixed(1)} s in ${x.part.scene.id}`);
  }
});

test('a night with a tape of the song is never on screen under a line that says a night has none, though the film does not stop there', () => {
  // 1992-08-05 goes by between the stops on 1992-07-05 and 1992-09-05; the other sets tape every show, or every third.
  const all = A.run.shows.map((s) => s.date), stops = ['1992-07-05', '1992-09-05'];
  const sets = [[...TAPED, '1992-08-05'], all.filter((d) => !stops.includes(d)), all.filter((d, n) => n % 3 === 0 || TAPED.includes(d))];
  for (const taped of sets) {
    const S = told(taped);
    let passing = 0;
    for (const cut of Object.values(S.story.cuts)) {
      for (const still of [false, true]) {
        for (const m of S.sweep(cut, still).filter((x) => x.part.tape && taped.includes(S.date(x.i)) && S.run.showsOf(x.part.tape.song).includes(x.i))) {
          const { text } = S.story.tapeSaid(m.part, m);
          assert.ok(!/No tape of|does not have/.test(text), `${S.date(m.i)} in ${m.scene.id}: ${text}`);
          if (m.stays < 1 && !m.beat) passing++;
        }
      }
    }
    assert.ok(passing > 0);
  }
  const S = told(sets[0]), scramble = spoken(S.story.cuts.full, S).filter((x) => x.part.scene.id === 'scramble');
  assert.deepEqual(scramble.map((x) => x.text).filter((t) => t.startsWith('No tape of ')), stops.map((d) => `No tape of ${d}. This is 1992-11-05, the night its long stretch alone began.`), 'the taped night between them parts the two stops');
});

test('on the take’s own night the line never says a night is missing', () => {
  let seen = 0;
  for (const cut of Object.values(A.story.cuts)) {
    for (const still of [false, true]) {
      for (const m of A.sweep(cut, still).filter((x) => x.part.tape && x.part.tape.show === x.i)) {
        const { text } = A.story.tapeSaid(m.part, m);
        assert.ok(!/No tape of|does not have|would not play/.test(text), `${A.date(m.i)} in ${m.scene.id}: ${text}`);
        seen++;
      }
    }
  }
  assert.ok(seen > 0);
  // The climb plays under the nearest tape to the night King first led alone; passing that tape's own night, the line says what the tape is.
  const climb = A.sweep(A.story.cuts.full).find((m) => m.scene.id === 'climb' && m.i === m.part.tape.show);
  assert.equal(A.story.tapeSaid(climb.part, climb).text, climb.stays >= 1 ? 'Tonight’s tape.' : 'The nearest tape of King to 1992-05-05, from 1992-01-05.');
});

test('with motion off too, every still of a night with no tape says so, and the nearest is said only of the night named', () => {
  for (const cut of Object.values(A.story.cuts)) {
    for (const m of A.sweep(cut, true).filter((x) => x.part.tape && !A.run.shows[x.i].source)) {
      const { text } = A.story.tapeSaid(m.part, m), days = (d) => Math.abs(Date.parse(d) - Date.parse(A.date(m.i)));
      assert.ok(text.startsWith(`No tape of ${A.date(m.i)}. This is `), text);
      if (!/the nearest/.test(text)) continue;
      const nights = A.run.showsOf(m.part.tape.song).map(A.date).filter((d) => TAPED.includes(d));
      assert.equal(days(A.date(m.part.tape.show)), Math.min(...nights.map(days)), text);
    }
  }
  const { finish } = Object.fromEntries(A.story.cuts.full.parts.map((p) => [p.scene.id, p])), m = A.story.moment(A.story.cuts.full, finish.t0 + finish.dur - 0.1);
  assert.equal(A.story.tapeSaid(finish, m, finish.tape.backups[0]).text, 'No tape of 2001-05-05. The 2001-02-20 tape would not play. This is another tape of the song, from 2001-03-05.');
});

test('a take starts where the hand table sets it, by rule when it is not listed, and never past its own end', () => {
  const lines = Object.entries(topSongsFilmStart.STARTS);
  assert.ok(lines.length > 0);
  for (const [key, at] of lines) {
    assert.match(key, /^\d{4}-\d{2}-\d{2} \S/, `"${key}" is not a date and a song`);
    assert.match(at, /^\d+:[0-5]\d$/, `${key}: "${at}" is not minutes:seconds`);
    const [date, ...song] = key.split(' '), [min, sec] = at.split(':').map(Number);
    assert.equal(topSongsFilmStart({ date }, song.join(' '), 100000), min * 60 + sec, key);
    assert.equal(topSongsFilmStart({ date }, song.join(' '), min * 60 + sec + 1), Math.max(0, min * 60 + sec - 1), `${key}: a start is kept two seconds short of a short take’s end`);
  }
  assert.equal(topSongsFilmStart({ date: '1900-01-01' }, 'No Such Song', 600), 600 * JAM, 'a take with no line starts by rule');
  assert.equal(topSongsFilmStart({ date: '1900-01-01' }, 'No Such Song', 3), 1, 'the rule too keeps short of the end');
});
