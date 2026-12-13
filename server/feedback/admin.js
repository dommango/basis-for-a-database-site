// /admin/feedback: the private triage page. With no FEEDBACK_ADMIN_TOKEN configured it
// does not exist (404). Every response is noindex and uncached, every request is
// rate-limited per address, and token attempts have a tighter limit of their own.
import express from 'express';
import { z } from 'zod';
import { FEEDBACK_STATUSES, FEEDBACK_TYPES, LIST_LIMIT } from './kinds.js';
import { ADMIN_PATH, SESSION_COOKIE, SESSION_COOKIE_OPTS, hasSession, sessionValue, tokenMatches } from './admin-auth.js';
import { listPage, loginPage } from './admin-page.js';
import { slidingWindowLimiter } from './rate-limit.js';

export const ADMIN_RATE_LIMIT = { limit: 120, windowMs: 15 * 60_000 };
export const LOGIN_RATE_LIMIT = { limit: 10, windowMs: 15 * 60_000 };

const blank = (v) => (v === '' ? undefined : v);
const filterSchema = z.object({
  type: z.preprocess(blank, z.enum(Object.keys(FEEDBACK_TYPES)).optional()).catch(undefined),
  status: z.preprocess(blank, z.enum(FEEDBACK_STATUSES).optional()).catch(undefined),
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function guard(_req, res, next) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  next();
}

const backTo = ({ type, status }) => {
  const q = new URLSearchParams(Object.entries({ type, status }).filter(([, v]) => v));
  return q.size ? `${ADMIN_PATH}?${q}` : ADMIN_PATH;
};

export function createAdminRouter({ store, token, logger, rateLimit = ADMIN_RATE_LIMIT, loginLimit = LOGIN_RATE_LIMIT, now }) {
  const router = express.Router();
  if (!token) return router;

  const form = express.urlencoded({ extended: false, limit: '4kb' });
  const authed = (req, res, next) => (hasSession(req, token) ? next() : res.status(401).type('html').send(loginPage({ message: 'Sign in first.' })));
  const needStore = (_req, res, next) => (store ? next() : res.status(503).type('text/plain').send('Feedback storage is not available.\n'));

  router.use(ADMIN_PATH, guard, slidingWindowLimiter({ ...rateLimit, now }));

  router.get(ADMIN_PATH, needStore, async (req, res) => {
    if (!hasSession(req, token)) return res.type('html').send(loginPage());
    const filter = filterSchema.parse(req.query);
    const rows = await store.list({ ...filter, limit: LIST_LIMIT });
    return res.type('html').send(listPage({ rows, filter, limit: LIST_LIMIT }));
  });

  router.post(`${ADMIN_PATH}/login`, slidingWindowLimiter({ ...loginLimit, now }), form, (req, res) => {
    if (!tokenMatches(token, req.body?.token)) {
      logger.warn('feedback admin sign-in refused');
      return res.status(401).type('html').send(loginPage({ message: 'That token is not right.' }));
    }
    res.cookie(SESSION_COOKIE, sessionValue(token), SESSION_COOKIE_OPTS);
    return res.redirect(303, ADMIN_PATH);
  });

  router.post(`${ADMIN_PATH}/logout`, (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { ...SESSION_COOKIE_OPTS, maxAge: undefined });
    return res.redirect(303, ADMIN_PATH);
  });

  router.post(`${ADMIN_PATH}/:id/status`, authed, needStore, form, async (req, res) => {
    const status = req.body?.status;
    if (!UUID.test(req.params.id) || !FEEDBACK_STATUSES.includes(status)) {
      return res.status(400).type('text/plain').send('Bad request.\n');
    }
    if (!(await store.setStatus(req.params.id, status))) return res.status(404).type('text/plain').send('No such note.\n');
    logger.info('feedback triaged', { feedbackId: req.params.id, status });
    const filter = filterSchema.parse({ type: req.body.type, status: req.body.filter });
    return res.redirect(303, backTo(filter));
  });

  // A form body too large or malformed is refused plainly.
  router.use(ADMIN_PATH, (error, _req, res, next) => {
    if (error?.type === 'entity.too.large' || error?.type === 'entity.parse.failed') return res.status(400).type('text/plain').send('Bad request.\n');
    return next(error);
  });

  return router;
}
