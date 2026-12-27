// A pick on a Call the Jam day to come: where the admin wants its clip to start, chosen by ear, or that they want another
// jam for it (jam-preview.js). It is tied to the day and its take by the same id as a mark (jam-marks.js), and holds the
// second it picked. Nothing here changes a day: until a pick is put into the game, the clip starts where it did.
import { jamGame } from './jam.js';

export const OTHER_JAM = 'other-jam';

export const clock = (secs) => `${Math.floor(secs / 60)}:${String(Math.floor(secs) % 60).padStart(2, '0')}`;

// What the page sends -> what is kept: a second of the take, OTHER_JAM, or '' to take the pick off.
export const readChoice = (choice) => ({ start: /^\d+$/.test(choice) ? Number(choice) : null, otherJam: choice === OTHER_JAM });

// Whether the longest clip fits into a take of `secs` seconds from there.
export const fits = (start, secs) => start + jamGame.CLIP_SECS <= secs;

const picked = ({ start, otherJam }) => start !== null || otherJam;

// A day's picks -> `pick`, the one on the take it plays now, or null, and `others`, those left on takes it drew before.
export function picksOf(picks, day, take) {
  const own = picks.filter((p) => p.day === day && picked(p));
  return Object.freeze({ pick: own.find((p) => p.take === take) || null, others: own.filter((p) => p.take !== take) });
}

// A pick in words: `said` on its card, `copied` in the text Copy my marks makes. `live` is where the game starts the clip now.
export function pickWords(pick, live) {
  if (!pick || !picked(pick)) return Object.freeze({ said: '', copied: '' });
  if (pick.otherJam) return Object.freeze({ said: 'You asked for a different jam. The game still has this one.', copied: 'Use a different jam' });
  const at = clock(pick.start), there = pick.start === live;
  return Object.freeze({
    said: `Your pick: the clip starts at ${at}. ${there ? 'The game starts it there.' : `The game still starts it at ${clock(live)}.`}`,
    copied: `Clip start picked: ${pick.start} seconds in (${at})${there ? ', as the game has it' : ''}`,
  });
}
