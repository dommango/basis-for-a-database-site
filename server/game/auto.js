// Confirms each night's setlist with nobody there: once discobiscuits.net has it posted, finished and left alone
// for a while, it is saved just as /admin/game would, and corrected if the source corrects it over the next two
// days. A night a person confirmed is never written over.
//
// discobiscuits.net fills a setlist in song by song and has no word for "finished", so a setlist counts as
// finished when:
//   - the night started at least EARLIEST ago (1 am after an 8 pm show, past midnight on New Year's Eve);
//   - it has an encore and at least FULL songs, or MORNING has gone by since the start and it has THIN of them;
//   - it has read the same for SETTLED.
// The night that opens the next run is held to more, as that run's prices then keep it as it stands: it must be
// whole for SETTLED_LAST, and one that never gets there is taken only LAST_CALL before the next run opens anyway.
// What has been read, and since when, is kept in memory: a restart only starts that wait again.
import { confirmNight, runOpen, songsOf } from './nights.js';
import { RUNS } from './run.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
export const EARLIEST = 5 * HOUR;
export const SETTLED = 40 * MINUTE;
export const SETTLED_LAST = 2 * HOUR;
export const LAST_CALL = 3 * HOUR;
export const MORNING = 14 * HOUR;
export const TICK = 10 * MINUTE;
const FULL = 8, THIN = 5;
const LATE = 18 * HOUR;                 // still nothing by now: worth a warning
const CORRECTED_FOR = 48 * HOUR;        // how long a night this confirmed follows the source's corrections
const GIVES_UP = 7 * 24 * HOUR;
const HOURLY_AFTER = 24 * HOUR;         // asked for every tick until then (or until confirmed), hourly after

const same = (a, b) => JSON.stringify([a.sets, a.encore, a.segues]) === JSON.stringify([b.sets, b.encore, b.segues]);

export function createAutoConfirm({ store, source, songs = null, runs = RUNS, logger, now = () => Date.now() }) {
  if (!store || !source) return null;
  const seen = new Map();     // night -> { key, since }: what the source last said, and since when
  const asked = new Map();    // night -> when it was last asked for
  const warned = new Set();
  let running = false;

  // opens: when the next run opens at the latest, if confirming this night would open it now; else null.
  function finished(night, read, age, opens) {
    const count = songsOf(read).length, key = JSON.stringify([read.sets, read.encore, read.segues]);
    const before = seen.get(night), since = before && before.key === key ? before.since : now();
    seen.set(night, { key, since });
    const whole = read.encore.length > 0 && count >= FULL, pressed = opens !== null && now() >= opens - LAST_CALL;
    const thin = count >= THIN && (opens === null ? age >= MORNING : pressed);
    return (whole || thin) && age >= EARLIEST && now() - since >= (opens === null || pressed ? SETTLED : SETTLED_LAST);
  }

  async function look(run, i, held, opens) {
    const night = run.nights[i], age = now() - Date.parse(run.starts[i]);
    if (age < EARLIEST - SETTLED - TICK || age > (held ? CORRECTED_FOR : GIVES_UP) || (held && !held.auto)) return;
    // A little under the hour, so a tick that lands early is not skipped.
    if ((held || age > HOURLY_AFTER) && now() - (asked.get(night) ?? -Infinity) < HOUR - TICK / 2) return;
    asked.set(night, now());
    const answer = await source.night(night, songs);
    if (!held && age > LATE && !warned.has(night)) {
      warned.add(night);
      logger.warn('night still has no setlist', { run: run.id, night, reason: answer.ok ? 'unfinished' : answer.reason });
    }
    if (!answer.ok || !answer.sure) return;
    if (!finished(night, answer.read, age, held ? null : opens) || (held && same(held, answer.read))) return;
    const { sets, encore, segues, unknown } = answer.read;
    const saved = await confirmNight(store, run, { night, text: answer.text, sets, encore, segues, auto: true }, now(), runs);
    if (!saved) return;       // a person confirmed it meanwhile
    logger.info(held ? 'night corrected by itself' : 'night confirmed by itself', { run: run.id, night, songs: songsOf(saved).length, segues, unknown });
  }

  // One look at every night that wants one. A night that fails is logged and tried again next time.
  async function tick() {
    if (running) return;
    running = true;
    try {
      for (const run of runs) {
        const at = now();
        if (at < Date.parse(run.starts[0]) || at > Date.parse(run.starts[run.starts.length - 1]) + GIVES_UP || !(await runOpen(store, run, at))) continue;
        const held = new Map((await store.nights(run.id)).map((n) => [n.night, n]));
        const next = runs.find((r) => r.after === run.id);
        for (let i = 0; i < run.nights.length; i++) {
          const night = run.nights[i], opens = next && at < Date.parse(next.opensAt) && run.nights.every((n) => n === night || held.has(n)) ? Date.parse(next.opensAt) : null;
          try {
            await look(run, i, held.get(night) || null, opens);
          } catch (error) {
            logger.warn('night could not be confirmed by itself', { run: run.id, night: run.nights[i], error: error instanceof Error ? error.message : String(error) });
          }
        }
      }
    } catch (error) {
      logger.warn('nights could not be looked at', { error: error instanceof Error ? error.message : String(error) });
    } finally { running = false; }
  }

  // Read the newest confirmed night again and say in the log whether the source still answers and agrees, so a
  // key gone dead shows up before a show rather than after it.
  async function check() {
    try {
      const nights = (await Promise.all(runs.map((run) => store.nights(run.id)))).flat();
      const last = nights.sort((a, b) => (a.night < b.night ? 1 : -1))[0];
      if (!last) return logger.info('setlist source not checked: no night confirmed yet');
      const answer = await source.night(last.night, songs);
      if (!answer.ok) return logger.warn('setlist source check failed', { night: last.night, reason: answer.reason, detail: answer.detail });
      return logger.info('setlist source checked', { night: last.night, songs: songsOf(answer.read).length, agrees: same(last, answer.read), sure: answer.sure });
    } catch (error) {
      return logger.warn('setlist source check failed', { error: error instanceof Error ? error.message : String(error) });
    }
  }

  return Object.freeze({ tick, check });
}
