// Call the Jam's boards, the day's, the week's and the all-time one, on the page's own server (no outside host, so acceptance check A7 sees it
// as part of the page):
//   GET  /api/game/jam?day=N  everyone on day N's board: a public name, a short player id for that
//                             day, the length the jam was named at (0 when it was not), whether the
//                             night was found and the points
//   POST /api/game/jam        put this device's finished game on its day's board
//   POST /api/game/jam/all    the all-time board: every day's points added up by player, the first 20 (a place, a
//                             name, the points and the days played) and, for a device that sends its key, its own
//                             row. A POST only so the key stays out of addresses and logs; it saves nothing
//   POST /api/game/jam/week   the board of the week day N is in, Monday to Sunday: { day } and, like the all-time one, the
//                             key; answered the same way, each row with the points of each of its seven days as well
//   POST /api/game/jam/step   add one to a day's count of a step of the game reached: the day and the step
//   GET  /api/game/jam/tape?day=N  where archive.org keeps day N's tape, { server, dir }, as jam-tape.js last found it; never
//                             any audio. An empty 204 for a day that is not open, or that nothing is known of: the two are
//                             answered alike, so asking about a day to come tells nothing
// A game is sent as the names given and the length each was given at, the night picked and whether the
// reader asked for the year, never as a score or a claim to have won: the server plays them through the
// page's own rules against the day's song and night (jam.js) and works out the points itself. A night that
// is not in the archive is refused; any other wrong one, the song's own or not, just scores nothing. One game per device per day, and the first one sent
// stands. The names a player tried and the night they picked are not kept, and neither they nor the song or
// its night are ever sent back; the board says only whether the night was found.
// Privacy is the Sixer Card's: no accounts, a public name plus a random key the device keeps, stored only as
// its SHA-256 hash. The device's key for this game is its own, so nothing here ties a player to their cards,
// and their public id is a new one each day (player.js), so it ties no day's game to another's. The all-time board
// adds a device's days up by that stored hash and sends no id at all, nor which days they were; the week's says
// what each of its days scored, which is all it shows of them (jam-totals.js).
// A step is counted and nothing more: no key, name or address is asked for, stored or logged with it, and a body that
// carries anything besides the day and the step is refused. The page sends each step once a day (name-that-jam-steps.js);
// the server, which knows no player here, can't tell a second time from a second player. The limit on it, like every
// route's, holds an address in memory for its window.
// A day is the player's own calendar date, so a board takes games while that date is today anywhere on Earth.
import express from 'express';
import { z } from 'zod';
import { slidingWindowLimiter } from '../feedback/rate-limit.js';
import { createIpPlayerCap } from './ip-cap.js';
import { jamGame } from './jam.js';
import { BODY_LIMIT, HONEYPOT, MAX_PLAYERS_PER_IP, bodyErrors, bodyOf, firstIssue, hashKey, keyField, nameField, refuse, tooManyPlayers } from './route.js';

export const JAM_PATH = '/api/game/jam';
export const JAM_ALL_PATH = `${JAM_PATH}/all`;
export const JAM_WEEK_PATH = `${JAM_PATH}/week`;
export const JAM_STEP_PATH = `${JAM_PATH}/step`;
export const JAM_TAPE_PATH = `${JAM_PATH}/tape`;
export const JAM_RATE_LIMITS = Object.freeze({
  save: { limit: 60, windowMs: 15 * 60_000 },
  board: { limit: 300, windowMs: 60_000 },
  step: { limit: 360, windowMs: 15 * 60_000 }, // a save's, for each of the six steps
  tape: { limit: 300, windowMs: 60_000 },
});

const { LADDER } = jamGame;
const OFF = 'the board is not running here right now';

export const jamSchema = z.object({
  key: keyField,
  name: nameField,
  day: z.number().int(),
  guesses: z.array(z.tuple([
    z.number().refine((secs) => LADDER.includes(secs), `one of ${LADDER.join(', ')} seconds`),
    z.string().min(1).max(120),
  ])).min(1, 'name a song first').max(LADDER.length, 'one name per length'),
  // The night picked, as the archive's key for that show; left out or empty where no night was given.
  night: z.string().regex(/^(?:\d{4}-\d{2}-\d{2}(?:-\d+)?)?$/, 'a night of the archive').optional(),
  // Whether the reader asked for the year. It costs nothing and shows nowhere yet; it is kept so it can.
  revealed: z.boolean().optional(),
});
const allSchema = z.object({ key: keyField.optional() });
const weekSchema = allSchema.extend({ day: z.number().int().min(1) });
const stepSchema = z.strictObject({ day: z.number().int(), step: z.string().max(20) });
const dayParam = z.string().regex(/^\d{1,6}$/, 'not a day').transform(Number);

// `takeOf`: a day -> its take, { title, key, nights } (jam.js), or null when the archive could not be read;
// the routes then answer 503, as they do with no store. `tapeAt`: an open day -> { server, dir } or null (jam-tape.js).
export function createJamRouter({ store, takeOf = null, tapeAt = () => null, logger, rateLimits = {}, now = () => Date.now(), maxPlayersPerIp = MAX_PLAYERS_PER_IP }) {
  const router = express.Router();
  const limits = { ...JAM_RATE_LIMITS, ...rateLimits };
  const limiter = (name) => slidingWindowLimiter({ ...limits[name], now });
  const boards = limiter('board'); // every board is read under the one limit

  // One address's players are counted per day, and a day's count is dropped once its board closes: this game
  // has no last night, so the counts would otherwise only grow.
  let caps = new Map();
  function capFor(day, { from }) {
    caps = new Map([...caps].filter(([d]) => d >= from));
    if (!caps.has(day)) caps.set(day, createIpPlayerCap({ max: maxPlayersPerIp }));
    return caps.get(day);
  }

  router.get(JAM_PATH, boards, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = dayParam.safeParse(req.query.day);
    if (!parsed.success) return refuse(res, 400, 'day: which day’s board');
    if (!store || !takeOf) return refuse(res, 503, OFF);
    return res.json({ success: true, data: { day: parsed.data, entries: await store.jams(parsed.data) } });
  });

  router.post(JAM_PATH, limiter('save'), express.json({ limit: BODY_LIMIT }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = bodyOf(req);
    // Answer a bot as if it worked, so it learns nothing, and keep nothing it sent.
    if (typeof body[HONEYPOT] === 'string' && body[HONEYPOT].trim()) return res.status(201).json({ success: true });
    const parsed = jamSchema.safeParse(body);
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    const { key, name, day, guesses, night = '', revealed = false } = parsed.data, open = jamGame.openDays(now());
    if (day > open.to) return refuse(res, 425, 'day: that jam is not up yet');
    if (day < open.from) return refuse(res, 423, 'day: that day’s board has closed');
    const take = store && takeOf ? takeOf(day) : null;
    if (!take) return refuse(res, 503, OFF);
    const played = jamGame.replay(guesses, take.title);
    if (!played) return refuse(res, 422, 'guesses: not a finished game of that day’s jam');
    // A night only counts on a day whose rules score one, and must be one of the archive's, of the day's song or not.
    const scores = jamGame.rulesFor(day).nights;
    if (night && scores && !take.nights.has(night)) return refuse(res, 422, 'night: not a night of the archive');
    const whole = scores ? jamGame.withNight(played, night, take.key) : played;

    const keyHash = hashKey(key), ip = req.ip || 'unknown', cap = capFor(day, open);
    if (!cap.reserve(ip, day, keyHash)) return refuse(res, 400, tooManyPlayers('Call the Jam'));
    let saved;
    try {
      saved = await store.saveJam({ day, keyHash, name, secs: jamGame.namedAt(whole), points: jamGame.score(whole, day),
        night: !!whole.right, revealed: scores && revealed });
    } catch (error) {
      cap.release(ip, day, keyHash);
      if (error?.code === 'name-taken') return refuse(res, 409, 'name: someone else is on that day’s board as that name');
      throw error;
    }
    cap.commit(ip, day, keyHash);
    logger.info('name that jam score saved', { day, points: saved.points });
    return res.status(201).json({ success: true, data: saved });
  });

  router.post(JAM_ALL_PATH, boards, express.json({ limit: BODY_LIMIT }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = allSchema.safeParse(bodyOf(req));
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    if (!store || !takeOf) return refuse(res, 503, OFF);
    const { key } = parsed.data;
    return res.json({ success: true, data: await store.allTime(key ? hashKey(key) : null) });
  });

  router.post(JAM_WEEK_PATH, boards, express.json({ limit: BODY_LIMIT }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = weekSchema.safeParse(bodyOf(req));
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    const { key, day } = parsed.data;
    if (day > jamGame.openDays(now()).to) return refuse(res, 425, 'day: that jam is not up yet');
    if (!store || !takeOf) return refuse(res, 503, OFF);
    return res.json({ success: true, data: await store.weekTotals(jamGame.weekOf(day), key ? hashKey(key) : null) });
  });

  router.post(JAM_STEP_PATH, limiter('step'), express.json({ limit: BODY_LIMIT }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = stepSchema.safeParse(bodyOf(req));
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    const { day, step } = parsed.data, open = jamGame.openDays(now());
    if (day < open.from || day > open.to) return refuse(res, 422, 'day: not a day being played');
    if (!jamGame.stepsFor(day).includes(step)) return refuse(res, 422, 'step: not a step of that day’s game');
    if (!store) return refuse(res, 503, OFF);
    await store.countJamStep(day, step);
    return res.status(204).end();
  });

  router.get(JAM_TAPE_PATH, limiter('tape'), (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { data: day = null } = dayParam.safeParse(req.query.day), open = jamGame.openDays(now());
    const found = day !== null && day >= open.from && day <= open.to ? tapeAt(day) : null;
    if (!found) return res.status(204).end();
    return res.json({ success: true, data: { server: found.server, dir: found.dir } });
  });

  router.use(JAM_PATH, bodyErrors);
  return router;
}
