// What Segue chains and Segue Network both say about the segues out of one song, so the two read the same.
// A song is played, a segue goes out of one song and into the next, and both are counted in times: every
// appearance in a setlist, so a song that came back the same night counts again.
(function () {
  const { el, fmt } = HUB;

  const COUNTED = 'counting every appearance, not shows (a reprise counts again)';
  const times = (n) => (n === 1 ? 'once' : `${fmt(n)} times`);

  // Drumz has a line in seven setlists but is neither a song nor a jam: it stays on those nights' own setlists, and no
  // segue is counted into or out of it.
  const isSong = (ctx, id) => ctx.data.songs[id].title !== 'Drumz';

  // Every segue from one song into another one, most common first.
  const segues = (ctx) => ctx.derived.pairs().list.filter((p) => p.a !== p.b && isSong(ctx, p.a) && isSong(ctx, p.b));

  // The segues out of this song.
  function movesOut(ctx, song) {
    const list = segues(ctx).filter((p) => p.a === song);
    return { list, total: list.reduce((a, p) => a + p.c, 0) };
  }

  // The lead: the song this one segues into most, and how many of its segues out that is.
  function leadLine(ctx, list, total) {
    if (!list.length) return [];
    const top = el('b', { text: ctx.data.songs[list[0].b].title });
    if (total === 1) return ['Its only segue out is into ', top, '.'];
    const level = list.filter((p) => p.c === list[0].c).length - 1;
    return [list.length === 1 ? 'Always into ' : 'Most often into ', top, ': ', el('b', { class: 'call-n', text: fmt(list[0].c) }),
      ` of its ${fmt(total)} segues out${level ? `, level with ${fmt(level)} other${level === 1 ? '' : 's'}` : ''}.`];
  }

  // Follows how many times the song was played: how many of those it segued into another.
  function segued(list, total) {
    if (total === 1) return 'Once it segued into another song.';
    return `${fmt(total)} of those times it segued into another song${list.length > 1 ? `, ${fmt(list.length)} different songs in all` : ''}.`;
  }

  HUB.segueWords = Object.freeze({ COUNTED, times, isSong, segues, movesOut, leadLine, segued });
})();
