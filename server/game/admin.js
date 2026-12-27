// /admin/game: where a night's setlist can be confirmed or corrected by hand, once the night has started.
// Nobody has to: auto.js confirms each night from discobiscuits.net, the golden source, once it is finished there. With a source (source.js, on when DISCOBISCUITS_API_KEY is
// set) a started night with no setlist yet is pre-filled from it, for one tap to confirm; without
// one, or when the source has nothing yet, the setlist is pasted. It opens with the site's admin token
// (FEEDBACK_ADMIN_TOKEN) under a cookie of its own; with no token configured it does not
// exist (404). Every response is noindex and uncached, every request is rate-limited per
// address, and token attempts have a tighter limit of their own. Call the Jam's boards are looked after one
// page down, at /admin/game/jams (jam-admin.js), and its days to come are heard, marked and given a start at
// /admin/game/jams/upcoming (jam-preview.js), both under the same sign-in.
import express from 'express';
import { z } from 'zod';
import { SESSION_COOKIE_OPTS, hasSession, sessionValue, tokenMatches } from '../feedback/admin-auth.js';
import { ADMIN_RATE_LIMIT, LOGIN_RATE_LIMIT, guard } from '../feedback/admin.js';
import { loginPage } from '../feedback/admin-page.js';
import { slidingWindowLimiter } from '../feedback/rate-limit.js';
import { GAME_ADMIN_PATH, GAME_ADMIN_TITLE, nightsPage } from './admin-page.js';
import { addJamAdminRoutes } from './jam-admin.js';
import { addJamPreviewRoutes } from './jam-preview.js';
import { confirmNight, nightRows, runOpen, songsOf } from './nights.js';
import { RUNS, nightStarted } from './run.js';
import { SETLIST_MAX, parseSetlist } from './setlist.js';

const COOKIE = 'game_admin';
const LABEL = 'sixer-game-admin-session-v1';
const COOKIE_OPTS = Object.freeze({ ...SESSION_COOKIE_OPTS, path: GAME_ADMIN_PATH });

const nightSchema = z.object({
  night: z.string().max(10),
  setlist: z.string().max(SETLIST_MAX, `the setlist is over ${SETLIST_MAX} characters`),
});

// A lookup that failed for a reason worth a look (not just a setlist not posted yet) is logged.
const TROUBLE = new Set(['refused', 'unreachable', 'unreadable']);

export function createGameAdminRouter({ store, token, songs = null, takeOf = null, sung = {}, runs = RUNS, source = null, logger, rateLimit = ADMIN_RATE_LIMIT, loginLimit = LOGIN_RATE_LIMIT, now = () => Date.now() }) {
  const router = express.Router();
  if (!token) return router;

  const form = express.urlencoded({ extended: false, limit: '16kb' });
  const signedIn = (req) => hasSession(req, token, COOKIE, LABEL);
  const login = (res, message, status = 200) => res.status(status).type('html').send(loginPage({ message, title: GAME_ADMIN_TITLE, path: GAME_ADMIN_PATH }));
  const noStore = (res) => res.status(503).type('text/plain').send('Game storage is not available.\n');

  // What the source holds for each started night with no setlist yet (bar one being redrafted):
  // { [date]: { ok: true, text, slug, unknown } | { ok: false, reason } }.
  async function prefills(nights, draft) {
    if (!source) return {};
    const wanted = nights.filter((n) => n.started && !n.setlist && !(draft && draft.night === n.date));
    const answers = await Promise.all(wanted.map((n) => source.night(n.date, songs)));
    return Object.fromEntries(wanted.map((n, k) => {
      const a = answers[k];
      if (!a.ok && TROUBLE.has(a.reason)) logger.warn('sixer setlist prefill failed', { night: n.date, reason: a.reason, detail: a.detail });
      if (!a.ok) return [n.date, a];
      const read = parseSetlist(a.text, songs);
      return [n.date, { ...a, unknown: read.ok ? read.unknown : [] }];
    }));
  }

  // A night that confirmed itself has had nobody look at its titles, so any the archive doesn't know are named.
  const unknownIn = (n) => ({ ...n, unknown: songs && n.setlist?.auto ? songsOf(n.setlist).filter((t) => !songs.has(t)) : [] });

  async function page(res, extra = {}, status = 200) {
    // Every run that has opened, the newest first; the one before a run stays up to be corrected.
    const at = now(), up = [];
    for (const run of [...runs].reverse()) if (await runOpen(store, run, at)) up.push({ run, nights: (await nightRows(store, run, at)).map(unknownIn), cards: await store.count(run.id) });
    const prefill = await prefills(up.flatMap((x) => x.nights), extra.draft);
    return res.status(status).type('html').send(nightsPage({ runs: up, prefill, sourceOn: !!source, ...extra }));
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
    const { night, setlist } = parsed.data, run = runs.find((r) => r.nights.includes(night));
    if (!run) return page(res, { error: 'There is no such night in the run.' }, 400);
    const i = run.nights.indexOf(night), name = `${run.title}, Night ${i + 1}`, draft = { night, setlist };
    if (!nightStarted(run, i, now())) return page(res, { error: `${name} hasn't started yet.`, draft }, 400);
    const read = parseSetlist(setlist, songs);
    if (!read.ok) return page(res, { error: `${name} was not saved: ${read.error}.`, draft }, 400);
    const saved = await confirmNight(store, run, { night, text: setlist.trim(), sets: read.sets, encore: read.encore, segues: read.segues }, now(), runs);
    const count = saved.sets.flat().length + saved.encore.length;
    logger.info('sixer night confirmed', { run: run.id, night, songs: count, segues: saved.segues, unknown: read.unknown.length });
    return page(res, { message: `${name} confirmed: ${count} songs, ${saved.segues} segue${saved.segues === 1 ? '' : 's'}.`, warn: read.unknown });
  });

  addJamAdminRoutes(router, { store, signedIn, login, noStore, form, logger, now });
  addJamPreviewRoutes(router, { store, takeOf, sung, signedIn, login, noStore, form, logger, now });

  // A form body too large or malformed is refused plainly.
  router.use(GAME_ADMIN_PATH, (error, _req, res, next) => {
    if (error?.type === 'entity.too.large' || error?.type === 'entity.parse.failed') return res.status(400).type('text/plain').send('Bad request.\n');
    return next(error);
  });

  return router;
}
