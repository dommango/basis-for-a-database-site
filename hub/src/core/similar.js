// Shows like this one: the counted nights whose setlists read most like a given one. Every
// setlist becomes a bag of terms, its songs and its segue pairs ("Basis > Spacebirdmatingcall"),
// weighted by TF-IDF so a pairing the band rarely plays counts for more than a song they play
// most nights. Closeness is the cosine of two bags, summed through an inverted index so only
// nights sharing a term are ever visited. Built once, on the first ask, from data already loaded.
(function () {
  const CANDIDATE_MIN = 5;   // the fewest distinct songs a night needs to be offered as a match
  const songTerm = (song) => 's' + song;
  const segueTerm = (a, b) => a + '>' + b;

  // A setlist's terms and how often each appears. A segue joins two songs in the same set.
  function terms(show) {
    const tf = new Map(), add = (t) => tf.set(t, (tf.get(t) || 0) + 1);
    show.tracks.forEach((t, k) => {
      add(songTerm(t.song));
      const n = show.tracks[k + 1];
      if (t.segue && n && n.set === t.set) add(segueTerm(t.song, n.song));
    });
    return tf;
  }

  function weigh(tf, idf) {
    const w = new Map();
    let sq = 0;
    for (const [t, c] of tf) { const x = c * (idf.get(t) || 0); w.set(t, x); sq += x * x; }
    return { w, norm: Math.sqrt(sq) };
  }

  function buildIndex(shows) {
    const pool = shows.filter((s) => s.countable && s.tracks.length);
    const bags = new Map(pool.map((s) => [s.i, terms(s)]));
    const df = new Map();
    for (const tf of bags.values()) for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    const idf = new Map([...df].map(([t, n]) => [t, Math.log(pool.length / n)]));
    const vecs = new Map(), postings = new Map();
    for (const s of pool) {
      const v = weigh(bags.get(s.i), idf);
      vecs.set(s.i, v);
      if (new Set(s.tracks.map((t) => t.song)).size < CANDIDATE_MIN) continue;
      for (const [t, x] of v.w) if (x > 0) {
        if (!postings.has(t)) postings.set(t, []);
        postings.get(t).push([s, x]);
      }
    }
    return { idf, vecs, postings };
  }

  HUB.makeSimilar = function makeSimilar(D) {
    let index = null;
    const built = () => index || (index = buildIndex(D.shows));

    // The n counted nights closest to this one, best first, skipping thin setlists, each with how many distinct songs and
    // segue pairs it shares. A show with no setlist matches nothing.
    function closest(show, n = 3) {
      if (!show.tracks.length) return Object.freeze([]);
      const { idf, vecs, postings } = built();
      const mine = vecs.get(show.i) || weigh(terms(show), idf);
      if (!mine.norm) return Object.freeze([]);
      const acc = new Map();
      for (const [t, x] of mine.w) {
        for (const [other, y] of postings.get(t) || []) {
          if (other.i === show.i) continue;
          const a = acc.get(other.i) || { show: other, dot: 0, songs: 0, segues: 0 };
          a.dot += x * y;
          if (t.includes('>')) a.segues++; else a.songs++;
          acc.set(other.i, a);
        }
      }
      const rows = [...acc.values()].map((a) => Object.freeze({ show: a.show, songs: a.songs, segues: a.segues,
        score: a.dot / (mine.norm * vecs.get(a.show.i).norm) }));
      rows.sort((a, b) => b.score - a.score || a.show.i - b.show.i);
      return Object.freeze(rows.slice(0, n));
    }

    return Object.freeze({ closest });
  };
})();
