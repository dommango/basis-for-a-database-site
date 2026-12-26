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

// The archive as the page reads it (data.json, parsed) -> each day's take, or null when the archive has no take long
// enough to play:
//   title, key  its song, and the night it was taped on
//   nights      the keys of every countable night in the archive, which are the only ones a pick may name, the same set every day
//   tape        the { date, source } of the recording it is heard on, null where the night has none
//   takeKey     which take of that night it is, and
//   clip        what a page needs to play the day, for the admin's preview alone (jam-preview.js): that recording, the tape
//               `lengths` of the night's tracks, the take's place `k` among them and the second `at` its clip starts; null with no tape
//   rulesAt     where the clip would start had the day no start of its own (STARTS), as every clip did when the first marks were made
// Only what a day needs is kept of the archive, and each day is worked out once.
export function createJamSongs(raw) {
  const data = HUB.data.read(raw), pools = jamGame.archivePools(data);
  const tapeOf = ({ date, source }) => (source ? Object.freeze({ date, source }) : null);
  const heard = new Map();   // a night's show -> the little of it that says where a clip starts, kept once
  const heardOf = (show) => {
    if (!heard.has(show)) heard.set(show, Object.freeze({ source: show.source, tracks: show.tracks.map(({ secs, tapeSecs }) => ({ secs, tapeSecs })) }));
    return heard.get(show);
  };
  const slim = (takes) => takes.map(({ key, song, show, k }) => ({ key, song, tape: tapeOf(show), show: heardOf(show), k }));
  const kept = pools.map((p) => ({ loved: slim(p.loved), marlon: slim(p.marlon) }));
  const titles = data.songs.map((s) => s.title);
  const clipOf = ({ tape, show, k }, day) => (tape ? Object.freeze({ ...tape, lengths: show.tracks.map((t) => t.tapeSecs), k, at: jamGame.startAt(show, k, day) }) : null);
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
        takeKey: take.key,
        clip: clipOf(take, day),
        rulesAt: jamGame.startAt(take.show, take.k, day, {}),
      }) : null);
    }
    return days.get(day);
  };
}
