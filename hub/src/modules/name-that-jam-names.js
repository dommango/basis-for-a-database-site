// Call the Jam's song finder: the songs a typed name could mean, kept apart from the page so it can be tested in
// node. A name matches when every word typed is in the title, read loosely: case, accents, apostrophes and full
// stops don't count (memphis finds M.E.M.P.H.I.S.), a hyphen or & reads as a space or "and", words may run together
// (housedog, shemrahboo), a title of three words or more answers to its initials (hdpf, rlh), a word of five letters
// or more may be one letter off (svengali, vassilios, acetobee), and a few names fans use that are spelled nothing
// like the title are kept in ALIASES. Exact matches list first, the
// most played first within them.
(function () {
  const ALIASES = Object.freeze({
    'Pygmy Twylyte': ['pygmy twilight'],
    '7-11': ['seven eleven'],
    'Mr. Don': ['mister don'],
    'Sound One': ['sound 1'],
    'To Be Continued': ['tbc'],
    'Orch Theme': ['orchestra theme'],
    '42': ['forty two'],
  });
  const LOOSE_FROM = 5;

  const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’‘`.]/g, '').replace(/&/g, ' and ')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // Whether `word` starts with something at most one letter off `typed`: a typed word is read as it is typed, so the
  // rest of the title's word needn't be there yet.
  function nearStart(typed, word) {
    let row = Array.from({ length: word.length + 1 }, (_, j) => j);
    for (let i = 1; i <= typed.length; i++) {
      const next = [i];
      for (let j = 1; j <= word.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (typed[i - 1] === word[j - 1] ? 0 : 1));
      }
      row = next;
      if (Math.min(...row) > 1) return false;
    }
    return Math.min(...row) <= 1;
  }

  // The songs to search, as { s, hay, squashed, words }: `songs` is the archive's, most played first.
  function index(songs) {
    return songs.map((s) => {
      const names = [s.title, ...(ALIASES[s.title] || [])].map(fold), words = names.join(' ').split(' ');
      const initials = names.map((n) => n.split(' ')).filter((w) => w.length >= 3).map((w) => w.map((x) => x[0]).join(''));
      return Object.freeze({ s, hay: names.join(' '), squashed: [...names.map((n) => n.replace(/ /g, '')), ...initials].join(' '), words });
    });
  }

  // The songs `text` could mean, leaving out titles in `taken`: those every typed word is in first, then those that
  // need a word read one letter off.
  function find(songs, text, taken = new Set()) {
    const typed = fold(text).split(' ').filter(Boolean);
    if (!typed.length) return [];
    const exact = [], loose = [];
    for (const x of songs) {
      if (taken.has(x.s.title)) continue;
      let near = false;
      const all = typed.every((t) => {
        if (x.hay.includes(t) || x.squashed.includes(t)) return true;
        if (t.length >= LOOSE_FROM && x.words.some((w) => nearStart(t, w))) return (near = true);
        return false;
      });
      if (all) (near ? loose : exact).push(x);
    }
    return [...exact, ...loose];
  }

  // The archive's songs a reader may name, most played first: its own titles and no others. A setlist's placeholder
  // for a song nobody knows, or for the drummer playing alone (Drumz), is not a song to name; Moshi-Drum Jam is.
  const NO_SONG = /^(?:unknown|drum[sz]?(?: (?:solo|jam|break))?)$/i;
  const choices = (songs) => songs.filter((s) => !NO_SONG.test(s.title)).sort((a, b) => b.timesPlayed - a.timesPlayed);

  HUB.jamNames = Object.freeze({ ALIASES, fold, choices, index, find });
})();
