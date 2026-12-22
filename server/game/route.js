// The game's API, on the page's own server (no outside host, so acceptance check A7 sees it
// as part of the page):
//   GET  /api/game/sixer       the run on now (or ?run=<id>), whether cards are locked, how many are in, each night's
//                              confirmed setlist and Tonight's Five state, the setlists of the run
//                              before it that its prices count (prior), and every card once
//                              locked and every five once its night starts (private until then)
//   POST /api/game/sixer/card  save this device's Sixer Card; changes it in place until the lock
//   POST /api/game/sixer/five  save this device's Tonight's Five for one night of any run; changes it in
//                              place until that night starts
//   POST /api/game/sixer/mine  this device's own card (or null) and its fives, for the run on now or `run`
// A player is a public name plus a random key their device keeps; only the key's SHA-256
// hash is stored, and a name belongs to one device across the run. Every lock is the server's
// clock against a night's start, never the page's. Every route is rate-limited;
// with no store (production without a database) they answer 503. Setlists are confirmed at
// /admin/game (admin.js).
import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { slidingWindowLimiter } from '../feedback/rate-limit.js';
import { createIpPlayerCap } from './ip-cap.js';
import { FIVE, FIVE_FROM, PICKS, RUNS, SIXER, isLocked, nightStarted } from './run.js';
import { currentRun, nightRows, priorNights, runOpen, songsOf } from './nights.js';

export const GAME_PATH = '/api/game/sixer';
export const BODY_LIMIT = '8kb';
// Per client address. A phone network or a venue's Wi-Fi can put many players behind one address,
// so these are roomier than the feedback form's.
export const RATE_LIMITS = Object.freeze({
  card: { limit: 60, windowMs: 15 * 60_000 },
  five: { limit: 60, windowMs: 15 * 60_000 },
  mine: { limit: 120, windowMs: 15 * 60_000 },
  state: { limit: 300, windowMs: 60_000 },
});
// The form carries this field hidden from people; only a bot fills it in.
export const HONEYPOT = 'website';
export const SEGUES_MAX = 400;
// Distinct players (device keys) one client address may have on Sixer Card for the run, on
// Tonight's Five for one night, or on Name That Jam's board for one day - no accounts, so
// this is the only thing stopping one visitor from submitting many differently-named entries.
export const MAX_PLAYERS_PER_IP = 25;
export const tooManyPlayers = (game) =>
  `Too many players from this address for ${game}: ${MAX_PLAYERS_PER_IP} players have already saved from your network, which is the limit. Switch between Wi-Fi and mobile data and save again, or tell us with the speech-bubble button at the bottom of the page`;

const KEY = /^[A-Za-z0-9_-]{32,128}$/;
// Letters (any script), digits, spaces and . _ ' - : enough for a name or a handle, nothing to style a page with.
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._'’-]*$/u;
const title = z.string().trim().min(1).max(120);
const distinct = (list) => new Set(list.map((t) => t.toLowerCase())).size === list.length;

// Shared with Name That Jam's board (jam-route.js), as are the helpers below.
export const keyField = z.string().regex(KEY, 'not a device key');
export const nameField = z.string().trim().min(2, 'at least 2 characters').max(24, 'at most 24 characters').regex(NAME, 'letters, digits, spaces and . _ \' - only');
const tag = z.string().trim().max(120).default('');

export const cardSchema = z.object({
  key: keyField,
  name: nameField,
  picks: z.array(title).length(PICKS, `pick ${PICKS} songs`).refine(distinct, `pick ${PICKS} different songs`),
  opener: title,
  closer: title,
  segues: z.number().int().min(0).max(SEGUES_MAX),
});
// The opener and encore tags each name one of the five, or nothing.
export const fiveSchema = z.object({
  key: keyField,
  name: nameField,
  night: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'not a date'),
  picks: z.array(title).length(FIVE, `pick ${FIVE} songs`).refine(distinct, `pick ${FIVE} different songs`),
  opener: tag,
  encore: tag,
}).refine((f) => !f.opener || f.picks.includes(f.opener), { message: 'tag one of your five', path: ['opener'] })
  .refine((f) => !f.encore || f.picks.includes(f.encore), { message: 'tag one of your five', path: ['encore'] })
  .refine((f) => !f.opener || f.opener !== f.encore, { message: 'tag two different songs', path: ['encore'] });
const mineSchema = z.object({ key: keyField, run: z.string().max(40).optional() });

export const hashKey = (key) => createHash('sha256').update(key).digest('hex');

export const bodyOf = (req) => (req.body && typeof req.body === 'object' ? req.body : {});
export const refuse = (res, status, error) => res.status(status).json({ success: false, error });
export const firstIssue = (error) => {
  const issue = error.issues[0];
  return `${issue.path.join('.') || 'body'}: ${issue.message}`;
};
// The body parser's own refusals: too large, or not JSON at all. Anything else is a
// real fault and goes on to the app's error handler.
export function bodyErrors(error, _req, res, next) {
  if (error?.type === 'entity.too.large') return refuse(res, 413, 'too long');
  if (error?.type === 'entity.parse.failed') return refuse(res, 400, 'body: not JSON');
  return next(error);
}

// `songs`: the archive's song titles, when the server has them (index.js reads them from
// data.json); an entry naming anything else is refused. Without them, titles are not checked.
function unknownTitle(entry, songs) {
  if (!songs) return null;
  const wanted = [...entry.picks.map((t, i) => [`picks.${i}`, t]), ...['opener', 'closer'].filter((k) => k in entry).map((k) => [k, entry[k]])];
  const miss = wanted.find(([, t]) => t && !songs.has(t));
  return miss ? `${miss[0]}: ${miss[1]} is not a song in the archive` : null;
}

function publicRun(run) {
  return { id: run.id, title: run.title, venue: run.venue, nights: run.nights, locksAt: run.locksAt, starts: run.starts,
    picks: PICKS, five: FIVE, fiveFrom: FIVE_FROM };
}

async function nightsState(store, run, at) {
  const nights = await nightRows(store, run, at);
  const started = new Set(nights.filter((n) => n.five === 'started').map((n) => n.date));
  const fives = started.size ? (await store.fives(run.id)).filter((f) => started.has(f.night)) : [];
  return { nights, fives };
}

export function createGameRouter({ store, logger, songs = null, runs = RUNS, rateLimits = RATE_LIMITS, now = () => Date.now(), maxPlayersPerIp = MAX_PLAYERS_PER_IP }) {
  const router = express.Router();
  const limits = { ...RATE_LIMITS, ...rateLimits };
  const limiter = (name) => slidingWindowLimiter({ ...limits[name], now });
  const json = express.json({ limit: BODY_LIMIT });
  // Sixer Card is capped per IP for the whole run; Tonight's Five per IP per night, so the
  // same address can still have up to the cap on a different night.
  const cardCap = createIpPlayerCap({ max: maxPlayersPerIp });
  const fiveCap = createIpPlayerCap({ max: maxPlayersPerIp });
  const clientIp = (req) => req.ip || 'unknown';
  // The run asked for by id, or the one on now; undefined for an id no run has.
  const runFor = (id, at) => (id === undefined ? currentRun(store, runs, at) : runs.find((r) => r.id === id));

  router.get(GAME_PATH, limiter('state'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    const at = now(), run = await runFor(req.query.run, at);
    if (!run) return refuse(res, 400, 'run: no such run');
    const locked = isLocked(run, at);
    const [entries, cards] = locked ? await store.list(run.id).then((list) => [list.length, list]) : [await store.count(run.id), []];
    const [{ nights, fives }, before] = await Promise.all([nightsState(store, run, at), priorNights(store, run)]);
    const prior = before.map(({ night, sets, encore }) => ({ night, sets, encore }));
    return res.json({ success: true, data: { run: publicRun(run), locked, now: new Date(at).toISOString(), entries, cards, nights, fives, prior } });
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
    const run = SIXER;
    if (isLocked(run, now())) return refuse(res, 423, 'cards are locked: the run has started');
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    const { key, ...card } = parsed.data, keyHash = hashKey(key);
    const ip = clientIp(req);
    if (!cardCap.reserve(ip, run.id, keyHash)) return refuse(res, 400, tooManyPlayers('Sixer Card'));
    let saved;
    try {
      saved = await store.save(run.id, { ...card, keyHash });
    } catch (error) {
      cardCap.release(ip, run.id, keyHash);
      if (error?.code === 'name-taken') return refuse(res, 409, 'name: someone else already plays as that name');
      throw error;
    }
    cardCap.commit(ip, run.id, keyHash);
    logger.info('sixer card saved', { run: run.id, changed: saved.createdAt !== saved.updatedAt });
    return res.status(201).json({ success: true, data: saved });
  });

  router.post(`${GAME_PATH}/five`, limiter('five'), json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = bodyOf(req);
    if (typeof body[HONEYPOT] === 'string' && body[HONEYPOT].trim()) return res.status(201).json({ success: true });
    const parsed = fiveSchema.safeParse(body);
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    const { key, ...five } = parsed.data, run = runs.find((r) => r.nights.includes(five.night)), i = run ? run.nights.indexOf(five.night) : -1;
    if (i < FIVE_FROM) return refuse(res, 400, 'night: Tonight’s Five is not played that night');
    const unknown = unknownTitle(five, songs);
    if (unknown) return refuse(res, 400, unknown);
    if (nightStarted(run, i, now())) return refuse(res, 423, 'that night has started: its fives are locked');
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    if (!(await runOpen(store, run, now()))) return refuse(res, 425, 'that run is not open for picks yet');
    const confirmed = await store.nights(run.id);
    if (!run.openAll && i !== FIVE_FROM && !confirmed.some((n) => n.night === run.nights[i - 1])) return refuse(res, 425, 'that night opens once the night before has its setlist');
    const played = new Set(confirmed.filter((n) => n.night < five.night).flatMap(songsOf));
    const again = five.picks.findIndex((t) => played.has(t));
    if (again >= 0) return refuse(res, 400, `picks.${again}: ${five.picks[again]} was already played this run`);
    const keyHash = hashKey(key), nightScope = `${run.id}\n${five.night}`;
    const ip = clientIp(req);
    if (!fiveCap.reserve(ip, nightScope, keyHash)) return refuse(res, 400, tooManyPlayers('Tonight’s Five'));
    let saved;
    try {
      saved = await store.saveFive(run.id, { ...five, keyHash });
    } catch (error) {
      fiveCap.release(ip, nightScope, keyHash);
      if (error?.code === 'name-taken') return refuse(res, 409, 'name: someone else already plays as that name');
      throw error;
    }
    fiveCap.commit(ip, nightScope, keyHash);
    logger.info('tonight’s five saved', { run: run.id, night: five.night, changed: saved.createdAt !== saved.updatedAt });
    return res.status(201).json({ success: true, data: saved });
  });

  router.post(`${GAME_PATH}/mine`, limiter('mine'), json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = mineSchema.safeParse(bodyOf(req));
    if (!parsed.success) return refuse(res, 400, firstIssue(parsed.error));
    if (!store) return refuse(res, 503, 'the game is not running here right now');
    const keyHash = hashKey(parsed.data.key), run = await runFor(parsed.data.run, now());
    if (!run) return refuse(res, 400, 'run: no such run');
    const [card, fives] = await Promise.all([store.mine(run.id, keyHash), store.myFives(run.id, keyHash)]);
    return res.json({ success: true, data: card, fives });
  });

  router.use(GAME_PATH, bodyErrors);
  return router;
}
