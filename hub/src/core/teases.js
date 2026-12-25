// Teases: the songs quoted inside other songs, read from each show's teases. A tease is one
// quote of one song on one track: a tease, a sample, a jam, a fake-out, an intro or a lyric quote.
// Only what the source's notes name is here: the song quoted, its artist, the kind and the track.
(function () {
  const firstOf = (a, b) => (b.show.i < a.show.i ? b : a);
  const byCount = (a, b) => b.count - a.count || b.nights - a.nights || a.first.show.i - b.first.show.i;

  // One song's line: how often, on how many nights, of which kinds, first and last.
  function line(key, list, other) {
    const kinds = new Map();
    for (const t of list) kinds.set(t.kind, (kinds.get(t.kind) || 0) + 1);
    return Object.freeze({ key, list: Object.freeze(list), count: list.length,
      nights: new Set(list.map((t) => t.show)).size,
      others: new Set(list.map(other)).size,
      kinds: Object.freeze([...kinds].sort((a, b) => b[1] - a[1])),
      first: list.reduce(firstOf), last: list.reduce((a, b) => (b.show.i > a.show.i ? b : a)) });
  }

  function rank(all, keyOf, other) {
    const groups = new Map();
    for (const t of all) {
      const key = keyOf(t);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    return Object.freeze([...groups].map(([key, list]) => line(key, list, other)).sort(byCount));
  }

  // shows: every show in date order, each with its teases. isSong(song index): a drum jam neither carries a tease nor is one.
  HUB.makeTeases = function makeTeases(shows, isSong) {
    const all = Object.freeze(shows.flatMap((show) => show.teases.map((t) => Object.freeze({
      show, k: t.k, kind: t.kind, teased: t.teased, host: show.tracks[t.k].song })))
      .filter((t) => isSong(t.host) && HUB.drumJam.isSong(t.teased)));
    // A Biscuits song quoted inside a different song, not one teasing its own return.
    const inside = all.filter((t) => t.teased.by === 'band' && t.teased.song !== t.host);
    // A lyric quote is a line sung, not a song teased: it ranks on its own, apart from the rest.
    const sung = (t) => t.kind === 'lyrics';
    return Object.freeze({
      all,
      nights: new Set(all.map((t) => t.show)).size,
      quoted: rank(all, (t) => t.teased, (t) => t.host),
      teased: rank(all.filter((t) => !sung(t)), (t) => t.teased, (t) => t.host),
      lyrics: rank(all.filter(sung), (t) => t.teased, (t) => t.host),
      hosts: rank(all, (t) => t.host, (t) => t.teased),
      inside: rank(inside, (t) => t.teased, (t) => t.host),
    });
  };
})();
