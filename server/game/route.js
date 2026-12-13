// The Sixer Card's API, on the page's own server (no outside host, so acceptance check A7
// sees it as part of the page):
//   GET  /api/game/sixer       the run, whether cards are locked, how many are in, and,
//                              once locked, every card (cards stay private until then)
//   POST /api/game/sixer/card  save this device's card; changes it in place until the lock
//   POST /api/game/sixer/mine  this device's own card, or null
// A player is a public name plus a random key their device keeps; only the key's SHA-256
// hash is stored. The lock is the server's clock against the run's published start, never
// the page's. Every route is rate-limited; with no store (production without a database)
// they answer 503.
import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { slidingWindowLimiter } from '../feedback/rate-limit.js';
import { PICKS, SIXER, isLocked } from './run.js';

export const GAME_PATH = '/api/game/sixer';
export const BODY_LIMIT = '8kb';
// Per client address. A phone network or a venue's Wi-Fi can put many players behind one address,
// so these are roomier than the feedback form's.
export const RATE_LIMITS = Object.freeze({
  card: { limit: 60, windowMs: 15 * 60_000 },
  mine: { limit: 120, windowMs: 15 * 60_000 },
  state: { limit: 300, windowMs: 60_000 },
});
// The form carries this field hidden from people; only a bot fills it in.
export const HONEYPOT = 'website';
export const SEGUES_MAX = 400;

const KEY = /^[A-Za-z0-9_-]{32,128}$/;
// Letters (any script), digits, spaces and . _ ' - : enough for a name or a handle, nothing to style a page with.
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._'’-]*$/u;
const title = z.string().trim().min(1).max(120);
const distinct = (list) => new Set(list.map((t) => t.toLowerCase())).size === list.length;

export const cardSchema = z.object({
  key: z.string().regex(KEY, 'not a device key'),
  name: z.string().trim().min(2, 'at least 2 characters').max(24, 'at most 24 characters').regex(NAME, 'letters, digits, spaces and . _ \' - only'),
  picks: z.array(title).length(PICKS, `pick ${PICKS} songs`).refine(distinct, `pick ${PICKS} different songs`),
  opener: title,
  closer: title,
  segues: z.number().int().min(0).max(SEGUES_MAX),
});
const mineSchema = z.object({ key: z.string().regex(KEY, 'not a device key') });

export const hashKey = (key) => createHash('sha256').update(key).digest('hex');

const bodyOf = (req) => (req.body && typeof req.body === 'object' ? req.body : {});
const refuse = (res, status, error) => res.status(status).json({ success: false, error });
const firstIssue = (error) => {
  const issue = error.issues[0];
  return `${issue.path.join('.') || 'body'}: ${issue.message}`;
};

// `songs`: the archive's song titles, when the server has them (index.js reads them from
// data.json); a card naming anything else is refused. Without them, titles are not checked.
function unknownTitle(card, songs) {
  if (!songs) return null;
  const wanted = [...card.picks.map((t, i) => [`picks.${i}`, t]), ['opener', card.opener], ['closer', card.closer]];
  const miss = wanted.find(([, t]) => !songs.has(t));
  return miss ? `${miss[0]}: ${miss[1]} is not a song in the archive` : null;
}

function publicRun(run) {
  return { id: run.id, title: run.title, venue: run.venue, nights: run.nights, locksAt: run.locksAt, picks: PICKS };
}

export function createGameRouter({ store, logger, songs = null, run = SIXER, rateLimits = RATE_LIMITS, now = () => Date.now() }) {
  const router = express.Router();
  const limiter = (name) => slidingWindowLimiter({ ...rateLimits[name], now });
  const json = express.json({ limit: BODY_LIMIT });

  router.get(GAME_PATH, limiter('state'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    const locked = isLocked(run, now());
    const [entries, cards] = locked ? await store.list(run.id).then((list) => [list.length, list]) : [await store.count(run.id), []];
    return res.json({ success: true, data: { run: publicRun(run), locked, now: new Date(now()).toISOString(), entries, cards } });
  });

  router.post(`${GAME_PATH}/card`, limiter('card'), json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = bodyOf(req);
    // Answer a bot as if it worked, so it learns nothing, and keep nothing it sent.
    if (typeof body[HONEYPOT] === 'string' && body[HONEYPOT].trim()) return res.status(201).json({ success: true });
    const parsed = cardSchema.safeParse(body);
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    const unknown = unknownTitle(parsed.data, songs);
    if (unknown) return refuse(res, 400, unknown);
    if (isLocked(run, now())) return refuse(res, 423, 'cards are locked: the run has started');
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    const { key, ...card } = parsed.data;
    try {
      const saved = await store.save(run.id, { ...card, keyHash: hashKey(key) });
      logger.info('sixer card saved', { run: run.id, changed: saved.createdAt !== saved.updatedAt });
      return res.status(201).json({ success: true, data: saved });
    } catch (error) {
      if (error?.code === 'name-taken') return refuse(res, 409, 'name: someone else already plays as that name');
      throw error;
    }
  });

  router.post(`${GAME_PATH}/mine`, limiter('mine'), json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = mineSchema.safeParse(bodyOf(req));
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    return res.json({ success: true, data: await store.mine(run.id, hashKey(parsed.data.key)) });
  });

  // The body parser's own refusals: too large, or not JSON at all. Anything else is a
  // real fault and goes on to the app's error handler.
  router.use(GAME_PATH, (error, _req, res, next) => {
    if (error?.type === 'entity.too.large') return refuse(res, 413, 'too long');
    if (error?.type === 'entity.parse.failed') return refuse(res, 400, 'body: not JSON');
    return next(error);
  });

  return router;
}
