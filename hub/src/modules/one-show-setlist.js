// The plain-text setlist, biscuithead/PT form: "Set I: A, B > C", bust-outs, debuts and the
// source's own marks on a play (inverted, dyslexic, unfinished, beginning/middle/ending only) inline. One formatter, so Dissect a show's text setlist and its song tooltip never disagree
// about where a `>` prints. A dangling `>` at the end of a set prints exactly as upstream wrote
// it: the segue bit is read off the track itself, not derived.segueAt, which drops it because
// there is no next track in the same set to join.
(function () {
  const { fmt } = HUB;

  // This night's debuts, by song index, the way the Record book's "Biggest debut nights" board
  // finds them: the archive's first setlist to carry the song, jam vehicles left out.
  function debutsFor(show, ctx) {
    const row = ctx.derived.records.debutNights().find((x) => x.show.i === show.i);
    return row ? new Set(row.songs) : null;
  }

  // This track's label: its title, plus "(debut)" for the archive's first play of the song, or
  // "(bust-out)" with how long it sat out. A debut is never also marked a bust-out, and only the
  // night's first play of a song carries either tag: a later return prints its plain title. The
  // source's marks follow on any play, "(inverted)", "(ending only)".
  function label(show, t, ctx, debuts, first) {
    const marks = HUB.markWords(t.marks).map((w) => ` (${w})`).join('');
    return named(show, t, ctx, debuts, first) + marks;
  }
  function named(show, t, ctx, debuts, first) {
    const song = ctx.data.songs[t.song];
    if (!first || !ctx.derived.isSong(t.song)) return HUB.drumJam.lineTitle(song);
    if (debuts && debuts.has(t.song)) return `${song.title} (debut)`;
    const bust = ctx.derived.bustOutsFor(show).get(t.song);
    return bust ? `${song.title} (bust-out, back after ${fmt(bust)} setlists)` : song.title;
  }

  // The setlist as one line of text per set. `>` joins two tracks in the same set, as the track
  // itself says; anything else is a comma.
  HUB.setlistText = function setlistText(show, ctx) {
    const D = ctx.data, debuts = debutsFor(show, ctx);
    const firstPlay = new Map();
    for (const t of show.tracks) if (!firstPlay.has(t.song)) firstPlay.set(t.song, t);
    const sets = [];
    for (const t of show.tracks) {
      if (!sets.length || sets[sets.length - 1].set !== t.set) sets.push({ set: t.set, tracks: [] });
      sets[sets.length - 1].tracks.push(t);
    }
    return sets.map(({ set, tracks }) => {
      const body = tracks.map((t, i) => {
        const dangling = t.segue && i === tracks.length - 1;
        const sep = i === tracks.length - 1 ? (dangling ? ' >' : '') : (t.segue ? ' > ' : ', ');
        return label(show, t, ctx, debuts, firstPlay.get(t.song) === t) + sep;
      }).join('');
      return `${D.setNames[set]}: ${body}`;
    }).join('\n');
  };
})();
