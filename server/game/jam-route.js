// Name That Jam's daily board, on the page's own server (no outside host, so acceptance check A7 sees it
// as part of the page):
//   GET  /api/game/jam?day=N  everyone on day N's board: a public name, a short player id for that
//                             day, the length the jam was named at (0 when it was not) and the points
//   POST /api/game/jam        put this device's finished game on its day's board
// A game is sent as the names given and the length each was given at, never as a score or a claim to have
// won: the server plays them through the page's own rules against the day's song (jam.js) and works out
// the points itself. One game per device per day, and the first one sent stands. The names a player tried
// are not kept, and neither they nor the song are ever sent back.
// Privacy is the Sixer Card's: no accounts, a public name plus a random key the device keeps, stored only as
// its SHA-256 hash. The device's key for this game is its own, so nothing here ties a player to their cards,
// and their public id is a new one each day (player.js), so it ties no day's game to another's.
// A day is the player's own calendar date, so a board takes games while that date is today anywhere on Earth.
import express from 'express';
import { z } from 'zod';
import { slidingWindowLimiter } from '../feedback/rate-limit.js';
import { createIpPlayerCap } from './ip-cap.js';
import { jamGame } from './jam.js';
import { BODY_LIMIT, HONEYPOT, MAX_PLAYERS_PER_IP, bodyErrors, bodyOf, firstIssue, hashKey, keyField, nameField, refuse, tooManyPlayers } from './route.js';

export const JAM_PATH = '/api/game/jam';
export const JAM_RATE_LIMITS = Object.freeze({
  save: { limit: 60, windowMs: 15 * 60_000 },
  board: { limit: 300, windowMs: 60_000 },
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
});
const dayParam = z.string().regex(/^\d{1,6}$/, 'not a day').transform(Number);

// `songOf`: a day -> its song title (jam.js), or null when the archive could not be read; the routes then
// answer 503, as they do with no store.
export function createJamRouter({ store, songOf = null, logger, rateLimits = {}, now = () => Date.now(), maxPlayersPerIp = MAX_PLAYERS_PER_IP }) {
  const router = express.Router();
  const limits = { ...JAM_RATE_LIMITS, ...rateLimits };
  const limiter = (name) => slidingWindowLimiter({ ...limits[name], now });

  // One address's players are counted per day, and a day's count is dropped once its board closes: this game
  // has no last night, so the counts would otherwise only grow.
  let caps = new Map();
  function capFor(day, { from }) {
    caps = new Map([...caps].filter(([d]) => d >= from));
    if (!caps.has(day)) caps.set(day, createIpPlayerCap({ max: maxPlayersPerIp }));
    return caps.get(day);
  }

  router.get(JAM_PATH, limiter('board'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = dayParam.safeParse(req.query.day);
    if (!parsed.success) return refuse(res, 400, 'day: which day’s board');
    if (!store || !songOf) return refuse(res, 503, OFF);
    return res.json({ success: true, data: { day: parsed.data, entries: await store.jams(parsed.data) } });
  });

  router.post(JAM_PATH, limiter('save'), express.json({ limit: BODY_LIMIT }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = bodyOf(req);
    // Answer a bot as if it worked, so it learns nothing, and keep nothing it sent.
    if (typeof body[HONEYPOT] === 'string' && body[HONEYPOT].trim()) return res.status(201).json({ success: true });
    const parsed = jamSchema.safeParse(body);
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    const { key, name, day, guesses } = parsed.data, open = jamGame.openDays(now());
    if (day > open.to) return refuse(res, 425, 'day: that jam is not up yet');
    if (day < open.from) return refuse(res, 423, 'day: that day’s board has closed');
    const song = store && songOf ? songOf(day) : null;
    if (!song) return refuse(res, 503, OFF);
    const played = jamGame.replay(guesses, song);
    if (!played) return refuse(res, 422, 'guesses: not a finished game of that day’s jam');

    const keyHash = hashKey(key), ip = req.ip || 'unknown', cap = capFor(day, open);
    if (!cap.reserve(ip, day, keyHash)) return refuse(res, 400, tooManyPlayers('Name That Jam'));
    let saved;
    try {
      saved = await store.saveJam({ day, keyHash, name, secs: jamGame.namedAt(played), points: jamGame.points(played) });
    } catch (error) {
      cap.release(ip, day, keyHash);
      if (error?.code === 'name-taken') return refuse(res, 409, 'name: someone else is on that day’s board as that name');
      throw error;
    }
    cap.commit(ip, day, keyHash);
    logger.info('name that jam score saved', { day, points: saved.points });
    return res.status(201).json({ success: true, data: saved });
  });

  router.use(JAM_PATH, bodyErrors);
  return router;
}
