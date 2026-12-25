// The story Top songs over the years tells as a film: who led, who caught whom, and who is climbing. All of it is
// worked out from the run (top-songs-run.js) and the song list. No date, count or song is written in here: a rule
// finds each one ("the longest stretch on the first row", "the first show it led alone"), so the film stays true as
// shows are added. An archive too thin for a rule to find its moment has no story, and the view offers no film.
//  - "Leads" is said only of the first row. Songs level on plays are "level"; the one that got there first is on top.
//  - A scene's lines are pinned to the show they describe, and a cut (the whole story, or the one-minute race for
//    first) is only a schedule: how long each scene lasts. Every line stays up for at least LINE seconds in any cut.
(function () {
  const LINE = 2.5;         // the least seconds a line is on screen
  const TAKES = 3;          // how many other tapes of a song stand by when its tape will not play
  const DAY = 864e5;

  class NoStory extends Error {}
  const need = (x, why) => { if (x == null || x === false || x === -1) throw new NoStory(why); return x; };
  const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, n) => a + n);

  // What the scenes are written from: the run, read the ways a story needs.
  function reader(run, songs) {
    const { shows, plays, row, order, showsOf } = run, L = run.last;
    const days = (a, b) => Math.round((Date.parse(shows[a].date) - Date.parse(shows[b].date)) / DAY);
    const reigns = [];
    for (let i = 0; i <= L; i++) {
      const last = reigns.at(-1), song = run.leader(i);
      if (last && last.song === song) reigns[reigns.length - 1] = { ...last, to: i }; else reigns.push({ song, from: i, to: i });
    }
    return { run, shows, songs, L, plays, row, order, showsOf, days, reigns, range, need,
      title: (song) => songs[song].title, yr: (i) => shows[i].year,
      // The songs on the top count after show i, and whether two songs are level there.
      topTied: (i) => order(i).filter((s) => plays(s, i) === plays(order(i)[0], i)),
      level: (a, b, i) => plays(a, i) === plays(b, i),
      played: (i, song) => plays(song, i) > (i ? plays(song, i - 1) : 0),
      ten: (i) => order(i).slice(0, 10) };
  }

  // The cast, each found by a rule: today's top song, the song with the longest stretch on top, the first of the
  // band's own songs to lead, the song that first took the top from it, and the song now in the first five that
  // stood lowest at the end of its first year.
  function castOf(k) {
    const { reigns, songs, row, order, showsOf, shows, run, L } = k;
    const long = reigns.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    const firstOwn = need(reigns.find((r) => songs[r.song].kind === 'original'), 'none of the band’s own songs has led');
    const rival = need(reigns.find((r) => r.from > firstOwn.from && r.song !== firstOwn.song), 'nothing took the top from the first of their own songs');
    need(reigns.length > 1 && reigns.at(-2) === long, 'the top song did not pass the song that led longest');
    const firstYear = (s) => row(s, run.endOf(shows[showsOf(s)[0]].year)) || run.depth + 1;
    const climber = order(L).slice(0, 5).reduce((a, b) => (firstYear(b) > firstYear(a) ? b : a));
    return { now: reigns.at(-1).song, king: long.song, founder: firstOwn.song, rival: rival.song, climber, long, firstOwn };
  }

  // The moments, as shows of the run.
  function momentsOf(k, cast) {
    const { range, L, topTied, level, played, ten, row, plays, run } = k, { king, now, climber, long } = cast;
    const firstLead = k.reigns.at(-1).from;
    // The catch: the stretch the two stood level, up to the show the lead changed.
    let caught = firstLead; while (caught > 0 && level(king, now, caught - 1)) caught--;
    need(caught < firstLead, 'the top song never stood level before it led');
    // The long stretch alone begins after the last show anybody else was level with the king before the catch.
    let aloneFrom = long.from; for (let i = long.from; i < caught; i++) if (topTied(i).length > 1) aloneFrom = i + 1;
    let lastLevel = firstLead; for (let i = firstLead; i <= L; i++) if (level(king, now, i)) lastLevel = i;
    const clear = need(range(lastLevel + 1, L).find((i) => played(i, now)), 'the two are level today');
    const doors = range(1, L).map((i) => ({ i, inn: ten(i).filter((s) => !ten(i - 1).includes(s)), out: ten(i - 1).filter((s) => !ten(i).includes(s)) })).filter((c) => c.inn.length);
    const inTen = need(doors.filter((c) => c.inn.includes(climber)).at(-1), 'the climber was always in the top ten').i;
    const gap = (i) => plays(king, i) - plays(now, i);
    return { firstLead, caught, aloneFrom, lastLevel, clear, gap,
      share: need(range(0, L).find((i) => topTied(i).includes(king)), 'no first tie'),
      alone: need(range(0, L).find((i) => run.leader(i) === king && topTied(i).length === 1), 'no first lead'),
      levels: range(firstLead, L).filter((i) => level(king, now, i) && !level(king, now, i - 1)).length,
      inTen, after: doors.filter((c) => c.i > inTen), third: need(range(inTen, L).find((i) => row(climber, i) && row(climber, i) <= 3), 'the climber is not in the first three'),
      widest: range(long.from, caught).reduce((a, i) => (gap(i) > gap(a) ? i : a), long.from) };
  }

  // The tape for a scene: the song on the night it is about (key) when that night's tape has it, else the nearest
  // night that does; the takes after it stand by, nearest first. null when no tape of the song exists at all.
  function tapes(k) {
    const { shows, showsOf, days } = k;
    const rowOf = (i, song) => shows[i].tracks.filter((t) => t.song === song && t.tapeSecs > 0).reduce((a, t) => (!a || t.tapeSecs > a.tapeSecs ? t : a), null);
    const take = (i, song, key) => ({ show: i, k: rowOf(i, song).k, secs: rowOf(i, song).tapeSecs, days: days(i, key) });
    return function tape(song, key, why) {
      const near = showsOf(song).filter((i) => shows[i].source && rowOf(i, song)).sort((a, b) => Math.abs(days(a, key)) - Math.abs(days(b, key)) || a - b);
      if (!near.length) return null;
      const first = Math.min(...near);
      return Object.freeze({ song, key, why, ...take(near[0], song, key), exact: near[0] === key, nightTaped: shows[key].tapes > 0, earliest: near[0] === first,
        backups: Object.freeze(near.slice(1, 1 + TAKES).map((i) => Object.freeze(take(i, song, key)))) });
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
  // share of the time; a line starts with the step that reaches its show (or at its share of the scene).
  function layout(scene, dur) {
    const cum = [0]; for (const s of scene.steps) cum.push(cum.at(-1) + s.w);
    const total = cum.at(-1);
    const stepOf = (i) => { const n = scene.steps.findIndex((s) => s.i >= i); return n < 0 ? scene.steps.length - 1 : n; };
    const marks = scene.lines.map((l, n) => (n === 0 ? 0 : l.i == null ? l.at * total : cum[stepOf(l.i)]));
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

  // A cut: the scenes it plays, in order, each with its start, its length and its layout.
  function cutOf(id, scenes, lasts) {
    let t = 0;
    const parts = scenes.filter((s) => lasts(s) > 0).map((scene) => { const part = Object.freeze({ scene, t0: t, dur: lasts(scene), lay: layout(scene, lasts(scene)) }); t += part.dur; return part; });
    return Object.freeze({ id, total: t, parts: Object.freeze(parts) });
  }

  const lastAt = (starts, x) => Math.max(0, starts.findLastIndex((s) => s <= x + 1e-9));

  // The moment t seconds into a cut: the scene, the show it stands on, the line that is up and the shot. still: a
  // line is one picture, the show its line starts on, held for as long as the line is up (motion off).
  function moment(cut, t, still = false) {
    const n = Math.max(0, cut.parts.findLastIndex((p) => p.t0 <= t)), part = cut.parts[n], { scene, lay } = part;
    const local = Math.min(Math.max(0, t - part.t0), part.dur - 1e-6), line = lastAt(lay.lineAt, local);
    const step = lastAt(lay.stepAt, still ? lay.lineAt[line] : local), p = local / part.dur;
    const shot = scene.shots ? scene.shots.findLast(([from]) => from <= (still ? lay.lineAt[line] / part.dur : p) + 1e-9)[1] : scene.shot;
    return { n, part, scene, local, p, line, lines: scene.lines.length, text: scene.lines[line].text, step, i: scene.steps[step].i,
      was: step ? scene.steps[step - 1].i : null, beat: !!scene.steps[step].beat, shot };
  }

  function build(run, songs) {
    const k = reader(run, songs), cast = castOf(k), at = momentsOf(k, cast);
    const scenes = HUB.topSongsScenes({ ...k, cast, at, tape: tapes(k) }).map((s, n) => Object.freeze({ focus: [], lit: [], short: 0, ...s, n: n + 1 }));
    return Object.freeze({ cast: Object.freeze(cast), at: Object.freeze(at), scenes: Object.freeze(scenes), moment,
      cuts: Object.freeze({ full: cutOf('full', scenes, (s) => s.dur), short: cutOf('short', scenes, (s) => s.short) }) });
  }

  const made = new WeakMap();
  // The story of a run, worked out once; null where the archive has none to tell.
  HUB.topSongsStory = function topSongsStory(run, songs) {
    if (made.has(run)) return made.get(run);
    let story = null;
    try { story = build(run, songs); } catch (e) { if (!(e instanceof NoStory)) throw e; }
    made.set(run, story);
    return story;
  };
  HUB.topSongsStory.LINE = LINE;
})();
