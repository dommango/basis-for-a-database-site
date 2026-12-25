// The ten scenes of the Top songs film, written from the story's cast and moments (top-songs-story.js). A scene is
//   id, title; dur and short: its seconds in the whole story and in the one-minute cut (0: not in that cut)
//   shot: what part of the board is in frame: { kind: 'rows', top, rows }, { kind: 'follow', song, rows, lead } (the
//         frame rides with one song) or { kind: 'duel', a, b, cells } (two songs, large); shots: [[share, shot], …]
//   focus, lit: the songs drawn in their own colour, and those lit plainly; every other row is dimmed
//   steps: the shows it stands on, in order, each with a weight (its share of the scene); beat marks a held moment
//   lines: one on screen at a time, each starting with the step that reaches show i, or at a share of the scene
//   tape: the song the scene is about, on the night it is about (the story's tape rule); shortWith: the scene whose
//         tape it plays under in the one-minute cut, which has two tapes only
// Every number and name in a line is read from the run.
(function () {
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter'];
  const word = (x) => WORDS[x] || String(x);
  const times = (x) => (x === 1 ? 'once' : x === 2 ? 'twice' : `${word(x)} times`);
  const ord = (x) => `${x}${x % 10 === 1 && x % 100 !== 11 ? 'st' : x % 10 === 2 && x % 100 !== 12 ? 'nd' : x % 10 === 3 && x % 100 !== 13 ? 'rd' : 'th'}`;
  const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
  const said = (text) => ({ at: 0, i: null, text });
  const on = (i, text) => ({ at: null, i, text });
  const share = (at, text) => ({ at, i: null, text });

  // Steps: every show from a to b, or only those that pass keep; hold gives one show a longer stay.
  const even = (k, a, b) => k.range(a, b).map((i) => ({ i, w: 1 }));
  const hold = (steps, i, w, more = {}) => steps.map((s) => (s.i === i ? { ...s, w, ...more } : s));

  // 1. Before any of the band's own songs led.
  function covers(k) {
    const { firstOwn, founder } = k.cast, before = k.reigns.filter((r) => r.to < firstOwn.from);
    k.need(before.length > 0, 'their own song led from the first show');
    return { id: 'covers', title: 'Other people’s songs', dur: 9, from: 0, to: firstOwn.from - 1, shot: { kind: 'rows', top: 1, rows: 8 },
      lit: before.map((r) => r.song), steps: even(k, 0, firstOwn.from - 1),
      lines: [said(`${k.yr(0)}. The most-played song is a ${k.songs[before[0].song].author} cover.`),
        ...(before[1] ? [on(before[1].from, `Then a ${k.songs[before[1].song].author} one.`)] : [])],
      tape: k.tape(founder, firstOwn.from, 'the night one of their own songs first led') };
  }

  // 2. The first of their own songs to lead and its rival, to the last time it took the top back before the king came.
  function founders(k) {
    const { firstOwn, founder, rival } = k.cast, { title, reigns } = k;
    const end = k.need(reigns.filter((r) => r.song === founder && r.from < k.at.share).at(-1), 'the first of their own songs did not lead before the song that led longest').from;
    const duel = reigns.filter((r) => r.from >= firstOwn.from && r.from <= end), took = duel.filter((r) => r.song === rival);
    const first = k.need(took[0], 'its rival did not lead in between').from;
    return { id: 'founders', title: `${title(founder)} and ${title(rival)}`, dur: 13, from: firstOwn.from, to: end, shot: { kind: 'rows', top: 1, rows: 6 },
      lit: [founder, rival], steps: hold(hold(even(k, firstOwn.from, end), firstOwn.from, 14), first, 10),
      lines: [said(`${title(founder)}: the first of their own songs to lead.`),
        on(first, `${title(rival)} takes the top ${times(took.length)}. ${title(founder)} takes it back ${times(took.length)}.`)],
      tape: k.tape(founder, firstOwn.from, 'the night one of their own songs first led') };
  }

  // 3. The king's climb, from where scene 2 stopped to its first show alone on top.
  function climb(k, from) {
    const { king } = k.cast, { title, place, shows, at } = k, months = Math.round(k.days(at.alone, from) / 30.44);
    const level = k.topTied(at.share).filter((s) => s !== king).map(title);
    return { id: 'climb', title: `${title(king)} arrives`, dur: 15, short: 10, shortWith: 'scramble', from, to: at.alone, shot: { kind: 'follow', song: king, rows: 9 },
      focus: [king], lit: [k.cast.founder, k.cast.rival], steps: hold(hold(hold(even(k, from, at.alone), from, 16), at.share, 14), at.alone, 26, { beat: true }),
      lines: [said(`${title(king)}, first played ${shows[k.showsOf(king)[0]].date}, is ${ord(place(king, from))}.`),
        on(from + 1, `It climbs ${word(place(king, from) - 1)} places in ${word(months)} months.`),
        on(at.share, `Level with ${list(level)} at ${k.plays(king, at.share)}.`),
        on(at.alone, `${title(king)} leads alone.`)],
      tape: k.tape(king, at.alone, 'the night it first led alone') };
  }

  // 4. The top changes hands, until the king's long stretch alone begins.
  function scramble(k) {
    const { king } = k.cast, { title, at, shows } = k;
    const turns = k.reigns.filter((r) => r.from > at.alone && r.from <= at.aloneFrom), back = turns.filter((r) => r.song === king);
    const takers = [...new Set(turns.map((r) => r.song).filter((s) => s !== king))];
    k.need(takers.length > 0 && back.length > 0, 'nothing took the top from the song that led longest');
    const held = turns.reduce((steps, r) => hold(steps, r.from, 12), even(k, at.alone, at.aloneFrom));
    const years = Math.floor(k.days(at.caught, at.aloneFrom) / 365.25);
    return { id: 'scramble', title: `${SEASONS[+shows[turns[0].from].date.slice(5, 7) - 1]} ${k.yr(turns[0].from)}`, dur: 16, short: 8, from: at.alone, to: at.aloneFrom,
      shot: { kind: 'rows', top: 1, rows: 5 }, focus: [king], lit: takers, steps: hold(held, at.aloneFrom, 44, { beat: true }),
      lines: [said(`It does not last. ${list(takers.map(title))} ${takers.length === 1 ? 'takes' : 'each take'} the top.`),
        on(back.at(-1).from, `${title(king)} takes it back ${times(back.length)}.`),
        on(at.aloneFrom, `Alone again. Nobody draws level for ${years} years.`)],
      tape: k.tape(king, at.aloneFrom, 'the night its long stretch alone began') };
  }

  // 5. Further down the board: the climber rises through the songs that led first.
  function middle(k) {
    const { climber } = k.cast, { title, yr, at } = k, { from, fell, passes } = at, debut = k.showsOf(climber)[0];
    const span = yr(passes[0].i) === yr(passes.at(-1).i) ? `in ${yr(passes[0].i)}` : `between ${yr(passes[0].i)} and ${yr(passes.at(-1).i)}`;
    return { id: 'middle', title: 'Further down', dur: 22, from, to: at.inTen, shot: { kind: 'follow', song: climber, rows: 11 },
      focus: [climber], lit: fell, steps: hold(hold(even(k, from, at.inTen), from, 60), at.inTen, 110, { beat: true }),
      lines: [said(`Further down. ${title(climber)}, first played ${k.shows[debut].date}, ends ${yr(debut)} in ${ord(k.place(climber, from))} place.`),
        share(0.3, 'The songs that led first are still played. They keep slipping.'),
        on(passes[0].i, `${title(climber)} passes ${list(passes.map((p) => title(p.s)))} ${span}.`),
        on(at.inTen, `${title(climber)} is in the top ten.`)],
      tape: k.tape(climber, at.inTen, 'the night it entered the top ten') };
  }

  // 6. The edge of the ten, from then to the eve of the catch.
  function door(k) {
    const { climber } = k.cast, { title, yr, at, L } = k, { eve } = at, after = at.after.filter((c) => c.i <= eve);
    const held = after.reduce((steps, c) => hold(steps, c.i, 90), even(k, at.inTen, eve));
    return { id: 'door', title: 'The top ten shuts', dur: 16, from: at.inTen, to: eve, shot: { kind: 'follow', song: climber, rows: 10, lead: 3 },
      focus: [climber], lit: after.flatMap((c) => [...c.inn, ...c.out]), steps: hold(held, at.third, 130, { beat: true }),
      // The climber may reach the first three before or after a song comes in: the lines go in the order of their shows.
      lines: [said(`In the ${word(yr(L) - yr(at.inTen))} years since, the top ten has let in ${word(at.fresh)} new song${at.fresh === 1 ? '' : 's'}.`),
        ...[...after.map((c) => on(c.i, `${list(c.inn.map(title))} in, ${list(c.out.map(title))} out.`)),
          ...(at.third <= eve ? [on(at.third, `${title(climber)} keeps climbing: ${ord(k.place(climber, at.third))}.`)] : [])].sort((a, b) => a.i - b.i)],
      tape: k.tape(climber, at.inTen, 'the night it entered the top ten') };
  }

  // 7. Back at the top: the gap between the king and the song that catches it, a year end at a time.
  function chase(k) {
    const { king, now } = k.cast, { title, yr, at } = k, { gap, eve } = at;
    const ends = k.range(yr(at.widest), yr(eve)).map(k.run.endOf);
    const least = ends.find((i) => gap(i) === Math.min(...ends.map(gap))), mid = ends.find((i) => gap(i) <= Math.round((gap(ends[0]) + gap(least)) / 2));
    const next = ends[ends.indexOf(least) + 1], most = Math.max(...ends.filter((i) => i >= least).map(gap));
    k.need(ends.length > 3 && mid > ends[0] && least > mid && next != null, 'the chase was too short to tell');
    const w = (i) => (i === ends[0] || i === mid ? 4 : i === least ? 5 : i === eve ? 3 : 1);
    return { id: 'chase', title: 'Meanwhile, at the top', dur: 20, short: 10, shortWith: 'finish', from: ends[0], to: eve, shot: { kind: 'duel', a: king, b: now },
      focus: [king, now], steps: ends.map((i) => ({ i, w: w(i) })),
      lines: [said(`Back at the top. End of ${yr(ends[0])}: ${title(now)} is ${gap(ends[0])} plays behind.`),
        on(mid, `End of ${yr(mid)}: ${gap(mid)} behind.`),
        on(least, `End of ${yr(least)}: ${word(gap(least))} behind.`),
        on(next, `Then ${word(yr(eve) - yr(least))} more years, never more than ${word(most)} apart, never level.`)],
      tape: k.tape(now, mid, `the last night of ${yr(mid)}`) };
  }

  // 8. The finish: every show that had either song, from the start of the year of the catch to the show that pulled clear.
  function finish(k) {
    const { king, now } = k.cast, { title, plays, at } = k, { eve } = at, either = (i) => k.played(i, king) || k.played(i, now);
    const kind = (i) => (i === at.caught ? 'level' : i === at.firstLead ? 'lead' : i === at.clear ? 'clear' : i < at.firstLead ? 'before' : k.level(king, now, i) ? 'again' : 'answer');
    const W = { before: 1, level: 5.5, lead: 5.5, again: 2, answer: 2, clear: 6.5 };
    const steps = k.range(eve + 1, at.clear).filter(either).map((i) => ({ i, kind: kind(i), w: kind(i) === 'before' && at.gap(i) === 1 ? 2.5 : W[kind(i)], beat: ['level', 'lead', 'clear'].includes(kind(i)) }));
    const one = steps.find((s) => s.kind === 'before' && at.gap(s.i) === 1), again = steps.find((s) => s.kind === 'again');
    const lo = Math.min(plays(now, steps[0].i), plays(king, steps[0].i)) - 3, hi = Math.max(plays(now, at.clear), plays(king, at.clear)) + 2;
    return { id: 'finish', title: 'The finish', dur: 40, short: 26, from: eve + 1, to: at.clear, shot: { kind: 'duel', a: king, b: now, cells: [lo, hi] },
      focus: [king, now], steps,
      lines: [said(`${k.yr(steps[0].i)}. ${title(king)} ${plays(king, steps[0].i)}, ${title(now)} ${plays(now, steps[0].i)}.`),
        ...(one ? [on(one.i, 'One behind.')] : []),
        on(at.caught, `Level at ${plays(now, at.caught)}.`),
        on(at.firstLead, `${title(now)} leads, for the first time.`),
        ...(again ? [on(again.i, `${title(king)} draws level ${word(at.levels)} more time${at.levels === 1 ? '' : 's'}. ${title(now)} answers every time.`)] : []),
        ...(at.clear > at.firstLead ? [on(at.clear, `${title(now)} by one.${at.levelSince ? '' : ' They have not been level since.'}`)] : [])],
      tape: k.tape(now, at.caught, 'the night the two drew level') };
  }

  // How the race for first stands today, where it is not as the finish left it.
  function standing(k) {
    const { king, now } = k.cast, { title, L } = k, leader = k.run.leader(L), level = k.level(king, now, L);
    if (leader !== king && leader !== now) return `${level ? ' Level again.' : ''} ${title(leader)} leads with ${k.plays(leader, L)}.`;
    return level ? ' Level again.' : leader === king ? ` ${title(king)} leads again.` : '';
  }

  // 9. Since the finish, to today. The finish's tape carries on.
  function since(k) {
    const { king, now } = k.cast, { title, plays, at, L } = k, either = (i) => k.played(i, king) || k.played(i, now);
    const more = (s) => plays(s, L) - plays(s, at.clear);
    return { id: 'since', title: 'Since', dur: 10, short: 6, from: at.clear, to: L, shot: { kind: 'duel', a: king, b: now },
      focus: [king, now], steps: [...k.range(at.clear, L - 1).filter((i) => i === at.clear || either(i)).map((i) => ({ i, w: 1 })), { i: L, w: 26, beat: true }],
      lines: [said(`Since then ${title(now)} has been played ${more(now)} times, ${title(king)} ${more(king)}.`),
        on(L, `Today: ${title(now)} ${plays(now, L)}, ${title(king)} ${plays(king, L)}.${standing(k)}`)],
      tape: k.tape(now, at.caught, 'the night the two drew level') };
  }

  // Where the climber stands to the king today: behind it, level with it, or past it and after the next song up.
  function pursuit(k) {
    const { king, climber } = k.cast, { title, plays, L } = k, behind = (s) => plays(s, L) - plays(climber, L);
    const off = (s) => `${word(behind(s))} play${behind(s) === 1 ? '' : 's'} behind ${title(s)}`;
    if (behind(king) > 0) return `Next: ${title(climber)} is ${off(king)}.`;
    if (behind(king) === 0) return `Next: ${title(climber)} is level with ${title(king)} at ${plays(king, L)}.`;
    const ahead = k.order(L).findLast((s) => behind(s) > 0);
    return `${title(climber)} has passed ${title(king)}. ${ahead === undefined ? 'No song has more plays.' : `Next: it is ${off(ahead)}.`}`;
  }

  // The three rows from row n + 1 down: how close they stand, and all the songs at that place when they are level.
  function huddle(k, n) {
    const { plays, L } = k, top = k.order(L), spread = plays(top[n], L) - plays(top[n + 2], L);
    if (spread) return `three songs ${word(spread)} play${spread === 1 ? '' : 's'} apart`;
    return `${word(k.run.songs.filter((s) => plays(s, L) === plays(top[n], L)).length)} songs level`;
  }

  // 10. What to watch next, then the board pulled back to its first twenty rows.
  function next(k) {
    const { king, now, climber } = k.cast, { title, plays, L, yr } = k, top = k.order(L), lately = k.run.endOf(yr(L) - 2);
    const lately2 = (s) => plays(s, L) - plays(s, lately);
    // The tightest three rows in a row among rows 4 to 20.
    const spread = (n) => plays(top[n], L) - plays(top[n + 2], L);
    const tight = k.range(3, Math.min(17, top.length - 3)).reduce((a, n) => (a === null || spread(n) < spread(a) ? n : a), null);
    k.need(tight !== null, 'the board is too short for a last scene');
    return { id: 'next', title: 'Next', dur: 16, from: L, to: L, shot: { kind: 'rows', top: 1, rows: 4 },
      shots: [[0, { kind: 'rows', top: 1, rows: 4 }], [0.42, { kind: 'rows', top: Math.max(1, tight - 1), rows: 7 }], [0.75, { kind: 'rows', top: 1, rows: 20 }]],
      focus: [king, now, climber], lit: [top[tight], top[tight + 1], top[tight + 2]], steps: [{ i: L, w: 1 }],
      lines: [said(pursuit(k)),
        share(0.2, `Since the start of ${yr(lately) + 1}: ${title(climber)} ${lately2(climber)} plays, ${title(king)} ${lately2(king)}.`),
        share(0.42, `And ${ord(k.place(top[tight], L))} place: ${huddle(k, tight)}.`),
        share(0.75, 'The board is yours.')],
      tape: k.tape(climber, k.showsOf(climber).at(-1), 'its latest play') };
  }

  HUB.topSongsScenes = function topSongsScenes(k) {
    const two = founders(k);
    return [covers(k), two, climb(k, two.to), scramble(k), middle(k), door(k), chase(k), finish(k), since(k), next(k)];
  };
})();
