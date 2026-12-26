// A mark on a Call the Jam day to come: what the admin made of its clip (jam-preview.js), as both stores keep it.
import { createHash } from 'node:crypto';

export const VERDICTS = Object.freeze({ fine: 'Fine', 'too-easy': 'Too easy', 'too-hard': 'Too hard' });

// What a mark is tied to besides its day: an id of the take the day draws, which says neither the song nor the night,
// so it can sit in the page and the database. Another take for the day has another id, and so has the same take on another day.
export const takeId = (day, takeKey) => createHash('sha256').update(`jam-mark\n${day}\n${takeKey}`).digest('hex').slice(0, 16);

export const isBlank = ({ verdict, note }) => !verdict && !note;

// A mark is of the exact clip that was heard: the day's take and the second it started at (`start`). A day's marks ->
// `mark`, the one on the clip it plays now, or null; `earlier`, those on the same take from another start; and `others`,
// those left on takes it drew before.
export function marksOf(marks, day, take, start) {
  const own = marks.filter((m) => m.day === day && !isBlank(m)), same = own.filter((m) => m.take === take);
  return Object.freeze({ mark: same.find((m) => m.start === start) || null, earlier: same.filter((m) => m.start !== start),
    others: own.filter((m) => m.take !== take) });
}
