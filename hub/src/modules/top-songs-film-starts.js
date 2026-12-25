// Where each take of the Top songs film starts, set by hand: one line a take, "date song" and minutes:seconds into
// the song on that night's tape. Change a time here to move where the film comes in. A take that is not listed (a
// night the story picks later as the archive grows, or a stand-by take) starts by rule: inside its jam (HUB.tapeJam).
(function () {
  const STARTS = Object.freeze({
    '1997-01-17 Nughuffer': '6:42',
    '1997-11-07 Morph Dusseldorf': '3:18',
    '1998-06-12 Morph Dusseldorf': '3:47',
    '2007-12-31 Helicopters': '2:54',
    '2009-12-31 I-Man': '8:09',
    '2023-08-12 I-Man': '13:08',
    '2026-12-18 Helicopters': '4:46',
  });
  const EDGE = 2;   // seconds of a take's end a start keeps short of
  const secs = (at) => at.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

  // The second of a song the film comes in at. show: the night; title: the song; long: seconds it runs on the tape.
  HUB.topSongsFilmStart = function topSongsFilmStart(show, title, long) {
    const set = STARTS[`${show.date} ${title}`];
    return Math.min(set == null ? long * HUB.tapeJam(long) : secs(set), Math.max(0, long - EDGE));
  };
  HUB.topSongsFilmStart.STARTS = STARTS;
})();
