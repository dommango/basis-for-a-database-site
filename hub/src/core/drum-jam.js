// Drumz: a drum jam that seven setlists list on a line of its own. It is not a song, so it is in no list, search,
// count, record or game; only those nights' own setlists print it, named for what it is. Every other jam the archive
// lists (a "… Jam", a medley) is left as records.js has it.
(function () {
  const TITLE = 'Drumz';

  // song: a row of data.songs.
  const isSong = (song) => song.title !== TITLE;

  HUB.drumJam = Object.freeze({
    isSong,
    // The name a setlist line prints.
    lineTitle: (song) => (isSong(song) ? song.title : `${song.title} (drum jam)`),
  });
})();
