// /admin/game: where each night's setlist is confirmed from discobiscuits.net, the golden
// source, once the night has started. It opens with the site's admin token
// (FEEDBACK_ADMIN_TOKEN) under a cookie of its own; with no token configured it does not
// exist (404). Every response is noindex and uncached, every request is rate-limited per
// address, and token attempts have a tighter limit of their own.
import express from 'express';
import { z } from 'zod';
import { SESSION_COOKIE_OPTS, hasSession, sessionValue, tokenMatches } from '../feedback/admin-auth.js';
import { ADMIN_RATE_LIMIT, LOGIN_RATE_LIMIT, guard } from '../feedback/admin.js';
import { loginPage } from '../feedback/admin-page.js';
import { slidingWindowLimiter } from '../feedback/rate-limit.js';
import { GAME_ADMIN_PATH, GAME_ADMIN_TITLE, nightsPage } from './admin-page.js';
import { nightRows } from './nights.js';
import { SIXER, nightStarted } from './run.js';
import { SETLIST_MAX, parseSetlist } from './setlist.js';

const COOKIE = 'game_admin';
const LABEL = 'sixer-game-admin-session-v1';
const COOKIE_OPTS = Object.freeze({ ...SESSION_COOKIE_OPTS, path: GAME_ADMIN_PATH });

const nightSchema = z.object({
  night: z.string().max(10),
  setlist: z.string().max(SETLIST_MAX, `the setlist is over ${SETLIST_MAX} characters`),
  source: z.string().trim().max(300, 'the address is too long').refine((s) => !s || /^https?:\/\/\S+$/.test(s), 'the source must be a web address').default(''),
});

export function createGameAdminRouter({ store, token, songs = null, run = SIXER, logger, rateLimit = ADMIN_RATE_LIMIT, loginLimit = LOGIN_RATE_LIMIT, now = () => Date.now() }) {
  const router = express.Router();
  if (!token) return router;

  const form = express.urlencoded({ extended: false, limit: '16kb' });
  const signedIn = (req) => hasSession(req, token, COOKIE, LABEL);
  const login = (res, message, status = 200) => res.status(status).type('html').send(loginPage({ message, title: GAME_ADMIN_TITLE, path: GAME_ADMIN_PATH }));
  const noStore = (res) => res.status(503).type('text/plain').send('Game storage is not available.\n');

  async function page(res, extra = {}, status = 200) {
    const [nights, cards] = await Promise.all([nightRows(store, run, now()), store.count(run.id)]);
    return res.status(status).type('html').send(nightsPage({ run, nights, cards, ...extra }));
  }

  router.use(GAME_ADMIN_PATH, guard, slidingWindowLimiter({ ...rateLimit, now }));

  router.get(GAME_ADMIN_PATH, async (req, res) => {
    if (!signedIn(req)) return login(res);
    return store ? page(res) : noStore(res);
  });

  router.post(`${GAME_ADMIN_PATH}/login`, slidingWindowLimiter({ ...loginLimit, now }), form, (req, res) => {
    if (!tokenMatches(token, req.body?.token)) {
      logger.warn('game admin sign-in refused');
      return login(res, 'That token is not right.', 401);
    }
    res.cookie(COOKIE, sessionValue(token, LABEL), COOKIE_OPTS);
    return res.redirect(303, GAME_ADMIN_PATH);
  });

  router.post(`${GAME_ADMIN_PATH}/logout`, (_req, res) => {
    res.clearCookie(COOKIE, { ...COOKIE_OPTS, maxAge: undefined });
    return res.redirect(303, GAME_ADMIN_PATH);
  });

  router.post(`${GAME_ADMIN_PATH}/night`, form, async (req, res) => {
    if (!signedIn(req)) return login(res, 'Sign in first.', 401);
    if (!store) return noStore(res);
    const parsed = nightSchema.safeParse(req.body || {});
    if (!parsed.success) return page(res, { error: parsed.error.issues[0].message }, 400);
    const { night, setlist, source } = parsed.data, i = run.nights.indexOf(night);
    if (i < 0) return page(res, { error: 'There is no such night in the run.' }, 400);
    const draft = { night, setlist, source };
    if (!nightStarted(run, i, now())) return page(res, { error: `Night ${i + 1} hasn't started yet.`, draft }, 400);
    const read = parseSetlist(setlist, songs);
    if (!read.ok) return page(res, { error: `Night ${i + 1} was not saved: ${read.error}.`, draft }, 400);
    const saved = await store.saveNight(run.id, { night, text: setlist.trim(), sets: read.sets, encore: read.encore, segues: read.segues, source });
    const count = saved.sets.flat().length + saved.encore.length;
    logger.info('sixer night confirmed', { run: run.id, night, songs: count, segues: saved.segues, unknown: read.unknown.length });
    return page(res, { message: `Night ${i + 1} confirmed: ${count} songs, ${saved.segues} segue${saved.segues === 1 ? '' : 's'}.`, warn: read.unknown });
  });

  // A form body too large or malformed is refused plainly.
  router.use(GAME_ADMIN_PATH, (error, _req, res, next) => {
    if (error?.type === 'entity.too.large' || error?.type === 'entity.parse.failed') return res.status(400).type('text/plain').send('Bad request.\n');
    return next(error);
  });

  return router;
}
