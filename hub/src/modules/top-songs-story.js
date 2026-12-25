// The story Top songs over the years tells as a film: who led, who caught whom, and who is climbing. All of it is
// worked out from the run (top-songs-run.js) and the song list. No date, count or song is written in here: a rule
// finds each one ("the longest stretch on the first row", "the first show it led alone"), so the film stays true as
// shows are added. An archive too thin for a rule to find its moment has no story, and the view offers no film. Once
// there is a story, no later show takes it away: it turns on a lead already lost, and only what is said of today moves.
//  - "Leads" is said only of the first row. Songs level on plays are "level"; the one that got there first is on top.
//  - A place is the board's: songs level on plays share it, and the next is skipped (1, 2, 2, 4).
//  - A scene's lines are pinned to the show they describe, and a cut (the whole story, or the one-minute race for
//    first) is only a schedule: how long each scene lasts. Every line stays up for at least LINE seconds in any cut.
(function () {
  const LINE = 2.5;         // the least seconds a line is on screen
  const TAKES = 3;          // how many other tapes of a song stand by when its tape will not play
  const STAND = 1;          // seconds the film must stand on a night for its tape to be called tonight's
  const DAY = 864e5;

  class NoStory extends Error {}
  const need = (x, why) => { if (x == null || x === false || x === -1) throw new NoStory(why); return x; };
  const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, n) => a + n);

  // What the scenes are written from: the run, read the ways a story needs.
  function reader(run, songs) {
    const { shows, plays, row, order, showsOf, placeAfter } = run, L = run.last;
    const days = (a, b) => Math.round((Date.parse(shows[a].date) - Date.parse(shows[b].date)) / DAY);
    const reigns = [];
    for (let i = 0; i <= L; i++) {
      const last = reigns.at(-1), song = run.leader(i);
      if (last && last.song === song) reigns[reigns.length - 1] = { ...last, to: i }; else reigns.push({ song, from: i, to: i });
    }
    const has = (i, song) => !!shows[i].source && shows[i].tracks.some((t) => t.song === song && t.tapeSecs > 0);
    return { run, shows, songs, L, plays, row, order, showsOf, days, reigns, range, need,
      title: (song) => songs[song].title, yr: (i) => shows[i].year,
      // The songs on the top count after show i, and whether two songs are level there.
      topTied: (i) => order(i).filter((s) => plays(s, i) === plays(order(i)[0], i)),
      level: (a, b, i) => plays(a, i) === plays(b, i),
      played: (i, song) => plays(song, i) > (i ? plays(song, i - 1) : 0),
      ten: (i) => order(i).slice(0, 10),
      // A song's place after show i, as the board gives it.
      place: (song, i) => placeAfter(i)(song),
      // Is the song on the tape of show i, and the shows whose tape has it.
      has, taped: (song) => showsOf(song).filter((i) => has(i, song)) };
  }

  // The cast, each found by a rule: the song of the stretch on top the story turns on (long), the song that ended it,
  // the first of the band's own songs to lead, and the song that first took the top from that one.
  function castOf(k, long) {
    const { reigns, songs } = k;
    const reign = reigns[reigns.indexOf(long) + 1];
    const firstOwn = need(reigns.find((r) => songs[r.song].kind === 'original'), 'none of the band’s own songs has led');
    const rival = need(reigns.find((r) => r.from > firstOwn.from && r.song !== firstOwn.song), 'nothing took the top from the first of their own songs');
    return { now: reign.song, king: long.song, founder: firstOwn.song, rival: rival.song, long, reign, firstOwn };
  }

  // The moments of the race for first, as shows of the run.
  function momentsOf(k, cast) {
    const { L, topTied, level, played, plays, run } = k, { king, now, long, reign } = cast, firstLead = reign.from;
    // The catch: the stretch the two stood level, up to the show the lead changed.
    let caught = firstLead; while (caught > 0 && level(king, now, caught - 1)) caught--;
    need(caught < firstLead, 'the top song never stood level before it led');
    // The long stretch alone begins after the last show anybody else was level with the king before the catch.
    let aloneFrom = long.from; for (let i = long.from; i < caught; i++) if (topTied(i).length > 1) aloneFrom = i + 1;
    // The last time the king drew level and was answered before the top changed again; the first lead if it never was.
    const clear = range(firstLead + 1, reign.to).findLast((i) => played(i, now) && level(king, now, i - 1) && !level(king, now, i)) ?? firstLead;
    const gap = (i) => plays(king, i) - plays(now, i);
    return { firstLead, caught, aloneFrom, clear, gap, eve: run.endOf(k.yr(caught) - 1),
      share: need(range(0, L).find((i) => topTied(i).includes(king)), 'no first tie'),
      alone: need(range(0, L).find((i) => run.leader(i) === king && topTied(i).length === 1), 'no first lead'),
      levels: range(firstLead, clear).filter((i) => level(king, now, i) && !level(king, now, i - 1)).length,
      levelSince: range(clear, L).some((i) => level(king, now, i)),
      widest: range(long.from, caught).reduce((a, i) => (gap(i) > gap(a) ? i : a), long.from) };
  }

  // The first show from which a song stays above song s, up to show `to`; null if it does not.
  function passed(k, song, s, to) {
    const { row, showsOf } = k;
    let at = null;
    for (let i = showsOf(song)[0]; i <= to; i++) {
      if (row(song, i) && row(s, i) && row(song, i) < row(s, i)) { if (at === null) at = i; } else at = null;
    }
    return at;
  }

  // A song's rise from outside the top ten to the first three, past songs that led first; null if it made none
  // before the eve of the catch. doors: every show at which the top ten let a song in.
  function riseOf(k, song, cast, at, doors) {
    const { L, row, place, order, run, yr, showsOf } = k, { king, founder, rival } = cast;
    const entries = doors.filter((c) => c.inn.includes(song)).map((c) => c.i);
    if (!entries.length) return null;
    const third = range(entries[0], L).find((i) => place(song, i) <= 3);
    if (third === undefined) return null;
    const inTen = entries.findLast((i) => i <= third), from = run.endOf(yr(showsOf(song)[0]));
    const old = [founder, rival, ...order(at.alone).slice(0, 3).filter((s) => ![king, founder, rival].includes(s))];
    const fell = old.filter((s) => !(row(s, inTen) <= 10));
    const passes = fell.map((s) => ({ s, i: passed(k, song, s, inTen) })).filter((p) => p.i !== null).sort((a, b) => a.i - b.i);
    if (from >= inTen || inTen > at.eve || !passes.length) return null;
    const after = doors.filter((c) => c.i > inTen), ten = k.ten(inTen);
    return { climber: song, inTen, third, from, fell, passes, after, fresh: new Set(after.flatMap((c) => c.inn).filter((s) => !ten.includes(s))).size };
  }

  // The climber: of the songs with such a rise, the one that stood lowest at the end of its first year, among
  // today's first five where one of them made it.
  function climbOf(k, cast, at) {
    const { L, ten, row, order, showsOf, run, yr } = k;
    const doors = range(1, L).map((i) => ({ i, inn: ten(i).filter((s) => !ten(i - 1).includes(s)), out: ten(i - 1).filter((s) => !ten(i).includes(s)) })).filter((c) => c.inn.length);
    const firstYear = (s) => row(s, run.endOf(yr(showsOf(s)[0]))) || run.depth + 1;
    const first = (songs) => {
      for (const s of songs.filter((x) => x !== cast.king && x !== cast.now).sort((a, b) => firstYear(b) - firstYear(a))) {
        const rise = riseOf(k, s, cast, at, doors);
        if (rise) return rise;
      }
      return null;
    };
    return need(first(order(L).slice(0, 5)) || first(run.songs), 'no song rose from outside the top ten to the first three');
  }

  // The tape for a scene: the song on the night it is about (key) when that night's tape has it, else the nearest
  // night that does; the takes after it stand by, nearest first. null when no tape of the song exists at all.
  function tapes(k) {
    const { shows, taped, days } = k;
    const rowOf = (i, song) => shows[i].tracks.filter((t) => t.song === song && t.tapeSecs > 0).reduce((a, t) => (!a || t.tapeSecs > a.tapeSecs ? t : a), null);
    const take = (i, song) => ({ show: i, k: rowOf(i, song).k, secs: rowOf(i, song).tapeSecs });
    return function tape(song, key, why) {
      const near = taped(song).sort((a, b) => Math.abs(days(a, key)) - Math.abs(days(b, key)) || a - b);
      if (!near.length) return null;
      return Object.freeze({ song, key, why, ...take(near[0], song), exact: near[0] === key,
        backups: Object.freeze(near.slice(1, 1 + TAKES).map((i) => Object.freeze(take(i, song)))) });
    };
  }

  // Seconds for each stretch between two lines: its share of the scene, but never under LINE while the scene has room.
  function fit(secs, dur) {
    if (LINE * secs.length >= dur) return secs.map(() => dur / secs.length);
    const held = new Set();
    for (;;) {
      const free = dur - LINE * held.size, sum = secs.reduce((a, s, n) => (held.has(n) ? a : a + s), 0);
      const short = secs.map((s, n) => n).filter((n) => !held.has(n) && (sum ? (secs[n] / sum) * free : 0) < LINE);
      if (!short.length) return secs.map((s, n) => (held.has(n) ? LINE : (s / sum) * free));
      for (const n of short) held.add(n);
    }
  }

  // When each step and each line of a scene starts, in seconds, in a scene dur seconds long. A step's weight is its
  // share of the time; a line starts with the step that reaches its show (or at its share of the scene), and never
  // before the line above it.
  function layout(scene, dur) {
    const cum = [0]; for (const s of scene.steps) cum.push(cum.at(-1) + s.w);
    const total = cum.at(-1);
    const stepOf = (i) => { const n = scene.steps.findIndex((s) => s.i >= i); return n < 0 ? scene.steps.length - 1 : n; };
    const asked = scene.lines.map((l, n) => (n === 0 ? 0 : l.i == null ? l.at * total : cum[stepOf(l.i)]));
    const marks = asked.map((m, n) => Math.max(...asked.slice(0, n + 1)));
    const bounds = [...marks, total], secs = fit(marks.map((m, n) => ((bounds[n + 1] - m) / total) * dur), dur);
    const lineAt = [0]; for (const s of secs.slice(0, -1)) lineAt.push(lineAt.at(-1) + s);
    function when(w) {
      const pinned = marks.indexOf(w);
      if (pinned >= 0) return lineAt[pinned];
      const n = marks.findLastIndex((m) => m <= w), len = bounds[n + 1] - marks[n];
      return lineAt[n] + (len ? ((w - marks[n]) / len) * secs[n] : 0);
    }
    return Object.freeze({ dur, lineAt: Object.freeze(lineAt), stepAt: Object.freeze(scene.steps.map((s, n) => when(cum[n]))) });
  }

  // A cut: the scenes it plays, in order, each with its start, its length, its layout and its tape. tapeOf: the
  // tape a scene plays under in this cut; carries: it is the tape of the scene before, playing on.
  function cutOf(id, scenes, lasts, tapeOf) {
    const same = (a, b) => !!a && !!b && a.song === b.song && a.show === b.show;
    const parts = [];
    for (const scene of scenes.filter((s) => lasts(s) > 0)) {
      const before = parts.at(-1), tape = tapeOf(scene);
      parts.push(Object.freeze({ scene, t0: before ? before.t0 + before.dur : 0, dur: lasts(scene), lay: layout(scene, lasts(scene)), tape, carries: same(before && before.tape, tape) }));
    }
    return Object.freeze({ id, total: parts.at(-1).t0 + parts.at(-1).dur, parts: Object.freeze(parts) });
  }

  // What the tape line says under a take while the film stands on moment m: whose night it is, and plainly when it
  // is not the tape of the night on screen: first what is missing, then what this is. The film stands on a night at
  // a held moment, or when it stays there STAND seconds or more: only then is the take called tonight's, or the
  // night said to have no tape, so the line does not flicker as the shows run by. Where it stops on one such night
  // after another (runs, below) it says so once, of them all, instead of a new line for each. On the take's own
  // night nothing is ever said to be missing. In between, the line says only what the take is.
  function sayer(k) {
    const { shows, title, days, has, taped } = k;
    const none = (i, song) => (shows[i].tapes > 0 ? `The ${shows[i].date} tape does not have ${title(song)}` : `No tape of ${shows[i].date}`);
    // What a take is to a night with no tape of the song.
    function standsIn(show, song, night) {
      const { date } = shows[show], off = days(show, night), nights = taped(song);
      if (off > 0 && show === nights[0]) return `This is the earliest, from ${date}.`;
      if (nights.some((i) => Math.abs(days(i, night)) < Math.abs(off))) return `This is another tape of the song, from ${date}.`;
      return `This is the nearest, from ${off === -1 ? 'the night before' : off === 1 ? 'the night after' : date}.`;
    }
    // What a take from another night than the scene's own is, with no night said to be missing.
    function known(tape) {
      const { date } = shows[tape.show], song = title(tape.song);
      return days(tape.show, tape.key) > 0 && tape.show === taped(tape.song)[0] ? `The earliest tape of ${song}, from ${date}.` : `The nearest tape of ${song} to ${shows[tape.key].date}, from ${date}.`;
    }
    // What the line says at each step of a scene under its own tape, as the shows run: 'tonight' on the take's
    // night when the film stands there; a night (its show) where it stands on one with no tape of the song; a run
    // (its nights) where it stops, STAND seconds or more each and not at a held moment, on two or more such nights
    // one after another with under LINE seconds of passing shows between them; else null, the take as it is. A held
    // moment ends a run, and so does any night with a tape of the song, even one that only goes by. A stretch of
    // null shorter than STAND keeps the line before it (or, opening a scene, takes the one after), unless a night
    // in it has a tape of the song: no such night is ever under a line that says a night is missing.
    const made = new WeakMap();
    function plan(part) {
      if (made.has(part)) return made.get(part);
      const { scene, lay, tape } = part, own = (u) => u.i === tape.show, on = (u) => has(u.i, tape.song);
      const steps = scene.steps.map((s, n) => ({ i: s.i, beat: !!s.beat, from: lay.stepAt[n], to: n + 1 < lay.stepAt.length ? lay.stepAt[n + 1] : part.dur }));
      const stands = (u) => u.beat || u.to - u.from >= STAND, bare = (u) => stands(u) && !on(u);
      const runs = steps.reduce((all, u, n) => {
        const open = all.at(-1);
        if (bare(u) && !u.beat) return open && !open.shut && u.from - open.to < LINE ? [...all.slice(0, -1), { ...open, last: n, to: u.to, nights: [...open.nights, u.i] }] : [...all, { first: n, last: n, to: u.to, nights: [u.i] }];
        return open && (u.beat || on(u)) ? [...all.slice(0, -1), { ...open, shut: true }] : all;
      }, []).map((r) => ({ ...r, nights: Object.freeze([...new Set(r.nights)]) })).filter((r) => r.nights.length > 1);
      const said = steps.map((u, n) => {
        const run = runs.find((r) => r.first <= n && n <= r.last);
        return own(u) ? (stands(u) ? 'tonight' : null) : run ? run.nights : bare(u) ? u.i : null;
      });
      // The stretches of steps that say one thing, then the short quiet ones given to a neighbour.
      const spans = said.reduce((all, say, n) => (all.length && all.at(-1).say === say ? [...all.slice(0, -1), { ...all.at(-1), last: n }] : [...all, { say, first: n, last: n }]), []);
      const missing = (x) => !!x && x.say !== null && x.say !== 'tonight';
      const kept = spans.map((x, k) => {
        const short = x.say === null && steps[x.last].to - steps[x.first].from < STAND && !steps.slice(x.first, x.last + 1).some(on);
        const from = !short ? null : missing(spans[k - 1]) ? spans[k - 1] : k === 0 && missing(spans[1]) ? spans[1] : null;
        return from ? { ...x, say: from.say } : x;
      });
      const out = Object.freeze(steps.map((u, n) => kept.find((x) => x.first <= n && n <= x.last).say));
      made.set(part, out);
      return out;
    }
    return function tapeSaid(part, m, take = part.tape) {
      const tape = part.tape, date = shows[take.show].date, stands = m.beat || m.stays >= STAND, bare = stands && !has(m.i, tape.song);
      if (take.show === m.i && stands) return { substitute: false, text: 'Tonight’s tape.' };
      if (take.show !== tape.show) return { substitute: true, text: `${bare ? `${none(m.i, tape.song)}. ` : ''}The ${shows[tape.show].date} tape would not play. This is another tape of the song, from ${date}.` };
      const plain = tape.exact ? { substitute: false, text: part.carries ? `The tape carries on: ${tape.why}.` : `The tape of ${tape.why}.` } : { substitute: true, text: known(tape) };
      // A still is one held picture: it speaks for its own night only.
      const say = m.still ? (bare ? m.i : null) : plan(part)[m.step];
      if (say === null || say === 'tonight') return plain;
      const what = (night) => (tape.exact ? `This is ${date}, ${tape.why}.` : standsIn(take.show, tape.song, night));
      if (!Array.isArray(say)) return { substitute: true, text: `${none(say, tape.song)}. ${what(say)}` };
      const each = [...new Set(say.map(what))];
      return { substitute: true, text: `No tape of ${title(tape.song)} from these nights. ${each.length === 1 ? each[0] : `This is another tape of the song, from ${date}.`}` };
    };
  }

  const lastAt = (starts, x) => Math.max(0, starts.findLastIndex((s) => s <= x + 1e-9));

  // The moment t seconds into a cut: the scene, the show it stands on, the line that is up and the shot. still: a
  // line is one picture, the show its line starts on, held for as long as the line is up (motion off).
  function moment(cut, t, still = false) {
    const n = Math.max(0, cut.parts.findLastIndex((p) => p.t0 <= t)), part = cut.parts[n], { scene, lay } = part;
    const local = Math.min(Math.max(0, t - part.t0), part.dur - 1e-6), line = lastAt(lay.lineAt, local);
    const step = lastAt(lay.stepAt, still ? lay.lineAt[line] : local), p = local / part.dur;
    const shot = scene.shots ? scene.shots.findLast(([from]) => from <= (still ? lay.lineAt[line] / part.dur : p) + 1e-9)[1] : scene.shot;
    const ends = (starts, n) => (n + 1 < starts.length ? starts[n + 1] : part.dur);
    return { n, part, scene, local, p, line, still, lines: scene.lines.length, text: scene.lines[line].text, step, i: scene.steps[step].i,
      was: step ? scene.steps[step - 1].i : null, beat: !!scene.steps[step].beat, shot,
      // How long the film stands on this show, in seconds.
      stays: still ? ends(lay.lineAt, line) - lay.lineAt[line] : ends(lay.stepAt, step) - lay.stepAt[step] };
  }

  function build(k, long) {
    const race = castOf(k, long), moments = momentsOf(k, race), { climber, ...rise } = climbOf(k, race, moments);
    const cast = { ...race, climber }, at = { ...moments, ...rise };
    const scenes = HUB.topSongsScenes({ ...k, cast, at, tape: tapes(k) }).map((s, n) => Object.freeze({ focus: [], lit: [], short: 0, ...s, n: n + 1 }));
    const tapeOf = (id) => scenes.find((s) => s.id === id).tape;
    return Object.freeze({ cast: Object.freeze(cast), at: Object.freeze(at), scenes: Object.freeze(scenes), moment, tapeSaid: sayer(k),
      // The one-minute cut is the race for first only, under two tapes: a scene may play under a later scene's.
      cuts: Object.freeze({ full: cutOf('full', scenes, (s) => s.dur, (s) => s.tape), short: cutOf('short', scenes, (s) => s.short, (s) => (s.shortWith ? tapeOf(s.shortWith) : s.tape)) }) });
  }

  const made = new WeakMap();
  // The story of a run, worked out once; null where the archive has none to tell.
  HUB.topSongsStory = function topSongsStory(run, songs) {
    if (made.has(run)) return made.get(run);
    const k = reader(run, songs);
    // It turns on the longest stretch on top that has ended and has a whole story round it.
    let story = null;
    for (const long of k.reigns.slice(0, -1).sort((a, b) => (b.to - b.from) - (a.to - a.from))) {
      try { story = build(k, long); break; } catch (e) { if (!(e instanceof NoStory)) throw e; }
    }
    made.set(run, story);
    return story;
  };
  HUB.topSongsStory.LINE = LINE;
})();
