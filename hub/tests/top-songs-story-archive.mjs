// A small archive that has a story for the Top songs film to tell, for the tests: two covers lead, then the first
// of the band's own songs (Founder) and its rival, then King, which leads for years until Now catches it in the
// last year, while Climber rises from outside the top ten to third. Twelve years, a hundred shows.
import { fixture } from './derived-harness.mjs';

const COVERS = { 'Cover One': 'Dylan', 'Cover Two': 'Zappa' };
const pad = (n) => String(n).padStart(2, '0');

// The years played by hand, a list of songs a show: the covers, the founders, King's arrival and the scramble.
const EARLY = {
  1990: [['Cover One'], ['Cover One', 'Cover Two'], ['Cover Two'], ['Cover Two']],
  1991: [['Founder', 'Rival'], ['Founder', 'Rival'], ['Founder', 'Rival'], ['Founder'], ['Rival', 'King'], ['Rival'], ['Founder', 'King'], ['Founder']],
  1992: [['King'], ['King'], ['King'], ['King'], ['King'], ['Founder', 'Rival'], ['Founder'], ['King', 'Now'], ['King'], ['Founder', 'Now'], ['King']],
};
// The middle years, eight shows each: a song is played at the first so many shows of the year.
const YEARS = [1993, 1994, 1995, 1996, 1997, 1998, 1999, 2000];
const QUOTA = {
  King: [4, 3, 2, 2, 2, 2, 3, 2], Now: [1, 2, 5, 5, 4, 4, 2, 3], Climber: [0, 1, 4, 5, 5, 4, 3, 3],
  Founder: [1, 0, 1, 0, 1, 0, 0, 0], Rival: [0, 0, 0, 0, 0, 1, 0, 0],
  'Filler 1': [3, 3, 3, 3, 2, 2, 2, 2], 'Filler 2': [3, 3, 2, 2, 2, 2, 2, 2], 'Filler 3': [2, 2, 2, 2, 2, 2, 2, 2], 'Filler 4': [2, 2, 2, 2, 2, 2, 2, 1],
  'Filler 5': [2, 2, 2, 2, 2, 2, 1, 1], 'Filler 6': [2, 2, 2, 2, 2, 1, 1, 1], 'Filler 7': [2, 2, 2, 2, 1, 1, 1, 2], 'Filler 8': [2, 2, 2, 1, 1, 1, 1, 1],
};
// The last year: the finish (Now draws level, leads, is caught twice and pulls clear), then four more shows.
const LAST = [['Now'], ['King'], ['Now'], ['Now'], ['Now'], ['King'], ['Now'], ['King'], ['Now'], ['Now'], ['King', 'Now'], ['Now', 'Climber'], ['Climber']];

function nights() {
  const early = Object.entries(EARLY).flatMap(([year, shows]) => shows.map((songs, n) => ({ date: `${year}-${pad(n + 1)}-05`, songs })));
  const middle = YEARS.flatMap((year, y) => Array.from({ length: 8 }, (_, n) => ({ date: `${year}-${pad(n + 1)}-10`, songs: Object.keys(QUOTA).filter((s) => n < QUOTA[s][y]) })));
  const last = LAST.map((songs, n) => ({ date: `2001-${pad(Math.floor(n / 2) + 1)}-${n % 2 ? 20 : '05'}`, songs }));
  return [...early, ...middle, ...last];
}

// taped: the dates that have a tape (every song of the night on it, `secs` long each); more: shows played after the last.
export function storyArchive(taped = [], more = [], secs = 600) {
  const D = fixture([...nights(), ...more].map(({ date, songs }) => ({ date, songs: songs.map((s) => [s, 0, 0, secs]), tape: taped.includes(date) })));
  const songs = D.songs.map((s) => Object.freeze({ ...s, kind: COVERS[s.title] ? 'cover' : 'original', author: COVERS[s.title] || s.author }));
  return { D, songs, song: (title) => songs.find((s) => s.title === title).i, at: (date) => D.shows.findIndex((s) => s.date === date) };
}
