// Environment, read and validated once at the process boundary.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const blank = (v) => (v === '' ? undefined : v);

const schema = z.object({
  NODE_ENV: z.enum(['production', 'development', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  // The site's own absolute origin, for the og:image/twitter:image URL a social
  // preview card needs. Optional: with it unset, the page ships without an image.
  SITE_URL: z.string()
    .refine((v) => URL.canParse(v) && /^https?:$/.test(new URL(v).protocol), 'must be an http(s) URL')
    .optional()
    .transform((v) => v && new URL(v).origin),
  // The Sentry Loader Script's public key: a <key>.min.js path segment, so it is
  // restricted to characters safe to embed unescaped in a script src and in HTML.
  // Unset or empty, the page ships no Sentry loader and no error reporting.
  SENTRY_LOADER_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().regex(/^[A-Za-z0-9]+$/, 'must be alphanumeric').optional(),
  ),
  // Railway sets this at build time; it becomes the Sentry release tag when present.
  // Only a hex commit SHA is kept, so it is safe to embed in the inline Sentry init
  // script; anything else just leaves the release untagged rather than stopping boot.
  RAILWAY_GIT_COMMIT_SHA: z.string().regex(/^[0-9a-f]{7,40}$/i).optional().catch(undefined),
  // A GoatCounter site code, not a secret. Unset or empty, the page ships no analytics meta
  // tag and hub/src/core/visits.js counts nothing; the test harness passes none either.
  GOATCOUNTER_CODE: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().regex(/^[a-z0-9-]+$/).optional(),
  ),
  // Views registered with `preview: true` (hub/src/core/registry.js) are held back from the
  // home tiles until they are ready. 'shown' is for a preview deployment, where every reader
  // sees them; unset or 'hidden', they are hidden by default.
  PREVIEW_VIEWS: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['hidden', 'shown']).default('hidden'),
  ),
  // Opening the site once with ?preview=<key> sets a cookie that shows the held-back views to
  // that browser. A soft gate, not a security boundary: their routes work for anyone who knows
  // them. Unset or empty, no key opens them.
  PREVIEW_KEY: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, 'must be 16 to 128 letters, digits, - or _').optional(),
  ),
  // The project's Railway Postgres (Railway sets it when the database is referenced).
  // Set, reader feedback is stored there; unset, a development server keeps it in a file
  // under FEEDBACK_DIR, and a production one takes none.
  DATABASE_URL: z.preprocess(blank, z.string().optional()),
  // The development-only file store's directory. Outside hub/dist and never served.
  FEEDBACK_DIR: z.preprocess(blank, z.string().default(join(dirname(fileURLToPath(import.meta.url)), '..', 'feedback-store'))),
  // The secret that opens /admin/feedback, the private triage page. Never sent to the page.
  // Unset or empty, the triage page does not exist.
  FEEDBACK_ADMIN_TOKEN: z.preprocess(
    blank,
    z.string().regex(/^[A-Za-z0-9_-]{24,256}$/, 'must be 24 to 256 letters, digits, - or _').optional(),
  ),
});

export function readConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const where = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${where}`);
  }
  return Object.freeze({ ...parsed.data });
}

export const config = readConfig();
