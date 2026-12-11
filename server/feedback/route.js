// POST /api/feedback: a reader's note from the page's feedback sheet, no account needed.
// The body is rate-limited, capped and validated, then written to the store before the
// reply, so a 201 means the note is saved. With no store (production without a database),
// the route answers 503 and the page points the reader at GitHub instead.
import express from 'express';
import { z } from 'zod';
import { FEEDBACK_TYPES } from './kinds.js';
import { slidingWindowLimiter } from './rate-limit.js';

export const FEEDBACK_PATH = '/api/feedback';
export const BODY_LIMIT = '16kb';
export const TEXT_MAX = 4000;
export const RATE_LIMIT = { limit: 5, windowMs: 15 * 60_000 };
// The form carries this field hidden from people; only a bot fills it in.
export const HONEYPOT = 'website';

const blankToUndefined = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optional = (schema) => z.preprocess(blankToUndefined, schema.optional());
const httpUrl = z.string().max(2000).refine((v) => URL.canParse(v) && /^https?:$/.test(new URL(v).protocol), 'must be an http(s) URL');

export const feedbackSchema = z.object({
  type: z.enum(Object.keys(FEEDBACK_TYPES)),
  text: z.string().trim().min(1, 'say something').max(TEXT_MAX),
  name: optional(z.string().trim().max(80)),
  email: optional(z.string().trim().max(254).pipe(z.email('that email does not look right'))),
  context: optional(z.string().max(300)),
  pageUrl: optional(httpUrl),
  userAgent: optional(z.string().max(500)),
});

export function createFeedbackRouter({ store, logger, rateLimit = RATE_LIMIT, now }) {
  const router = express.Router();

  router.post(
    FEEDBACK_PATH,
    slidingWindowLimiter({ ...rateLimit, now }),
    express.json({ limit: BODY_LIMIT }),
    async (req, res) => {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      // Answer a bot as if it worked, so it learns nothing, and keep nothing it sent.
      if (blankToUndefined(body[HONEYPOT]) !== undefined) {
        return res.status(201).json({ success: true });
      }
      const parsed = feedbackSchema.safeParse(body);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return res.status(400).json({ success: false, error: `${issue.path.join('.') || 'body'}: ${issue.message}` });
      }
      if (!store) return res.status(503).json({ success: false, error: 'feedback is not taken here right now' });
      const row = await store.add(parsed.data);
      logger.info('feedback received', { feedbackId: row.id, type: row.type });
      return res.status(201).json({ success: true, data: { id: row.id } });
    },
  );

  // The body parser's own refusals: too large, or not JSON at all. Anything else is a
  // real fault and goes on to the app's error handler.
  router.use(FEEDBACK_PATH, (error, _req, res, next) => {
    if (error?.type === 'entity.too.large') return res.status(413).json({ success: false, error: 'too long' });
    if (error?.type === 'entity.parse.failed') return res.status(400).json({ success: false, error: 'body: not JSON' });
    return next(error);
  });

  return router;
}
