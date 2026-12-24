// Call the Jam on the server: each day's song and night, and the rules a sent game is played through. Both
// are the page's own (hub/src/modules/name-that-jam-game.js over core/data.js's reading of data.json), run
// here rather than written out twice, so the page and the server cannot disagree on a day's song, on which
// night it came from, or on what either is worth. The page's scripts hang what they own off one HUB, so each
// is compiled as a function of it. They are read as this module loads: an image built without them stops at
// boot rather than serving a board that can check nothing.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'hub', 'src');
// The Dockerfile copies these same files into the image the server runs from.
const SHARED = ['core/lineup.js', 'core/data.js', 'modules/name-that-jam-list.js', 'modules/name-that-jam-game.js'];

function run(file, name, value) {
  const path = join(SRC, file);
  compileFunction(readFileSync(path, 'utf8'), [name], { filename: path })(value);
}

function loadRules() {
  const page = {};
  run('core/util.js', 'window', page); // makes page.HUB, which the others add to
  for (const file of SHARED) run(file, 'HUB', page.HUB);
  return page.HUB;
}

const HUB = loadRules();
export const jamGame = HUB.jamGame;

// The archive as the page reads it (data.json, parsed) -> each day's take: its song `title`, the `key` of the night
// it was taped on, and `nights`, the keys of every countable night in the archive, which are the only ones a pick may
// name, the same set every day, and `tape`, the { date, source } of the recording it is heard on, null where the night has none. Null when the archive has no take long enough to play. Only what a day needs is kept of it, and each day is
// worked out once.
export function createJamSongs(raw) {
  const data = HUB.data.read(raw), pools = jamGame.archivePools(data);
  const tapeOf = ({ date, source }) => (source ? Object.freeze({ date, source }) : null);
  const slim = (takes) => takes.map(({ key, song, show }) => ({ key, song, tape: tapeOf(show) }));
  const kept = pools.map((p) => ({ loved: slim(p.loved), marlon: slim(p.marlon) }));
  const titles = data.songs.map((s) => s.title);
  const nights = new Set(jamGame.nights(data).map((s) => data.showKey[s.i]));
  const days = new Map();
  return (day) => {
    if (!days.has(day)) {
      const take = jamGame.pick(kept, day);
      days.set(day, take ? Object.freeze({
        title: titles[take.song],
        key: take.key.split('#')[0],
        nights,
        tape: take.tape,
      }) : null);
    }
    return days.get(day);
  };
}
