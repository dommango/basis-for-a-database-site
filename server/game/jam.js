// Name That Jam on the server: each day's song, and the rules a sent game is played through. Both are the
// page's own (hub/src/modules/name-that-jam-game.js over core/data.js's reading of data.json), run here
// rather than written out twice, so the page and the server cannot disagree on a day's song or on what
// naming it is worth. The page's scripts hang what they own off one HUB, so each is compiled as a function
// of it. They are read as this module loads: an image built without them stops at boot rather than serving
// a board that can check nothing.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'hub', 'src');
// The Dockerfile copies these same files into the image the server runs from.
const SHARED = ['core/lineup.js', 'core/data.js', 'modules/name-that-jam-game.js'];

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

// The archive as the page reads it (data.json, parsed) -> each day's song title, or null when the archive has
// no take long enough to play. Only what picks a day is kept of it.
export function createJamSongs(raw) {
  const data = HUB.data.read(raw), pools = jamGame.archivePools(data);
  const slim = (takes) => takes.map(({ key, song }) => ({ key, song }));
  const kept = pools.map((p) => ({ loved: slim(p.loved), marlon: slim(p.marlon) }));
  const titles = data.songs.map((s) => s.title);
  const days = new Map();
  return (day) => {
    if (!days.has(day)) {
      const take = jamGame.pick(kept, day);
      days.set(day, take ? titles[take.song] : null);
    }
    return days.get(day);
  };
}
