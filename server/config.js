// Environment, read and validated once at the process boundary.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { logger } from './logger.js';

const blank = (v) => (v === '' ? undefined : v);
function readJson(text, ctx) {
  try { return JSON.parse(text); } catch { ctx.addIssue({ code: 'custom', message: 'must be JSON' }); return z.NEVER; }
}

// Required: the process cannot run correctly without these, so a bad value stops the boot.
const required = z.object({
  NODE_ENV: z.enum(['production', 'development', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  // Railway sets this at build time; it becomes the Sentry release tag when present.
  // Only a hex commit SHA is kept, so it is safe to embed in the inline Sentry init
  // script; anything else just leaves the release untagged rather than stopping boot.
  RAILWAY_GIT_COMMIT_SHA: z.string().regex(/^[0-9a-f]{7,40}$/i).optional().catch(undefined),
  // The project's Railway Postgres (Railway sets it when the database is referenced).
  // Set, reader feedback is stored there; unset, a development server keeps it in a file
  // under FEEDBACK_DIR, and a production one takes none.
  DATABASE_URL: z.preprocess(blank, z.string().optional()),
  // The development-only file store's directory. Outside hub/dist and never served.
  FEEDBACK_DIR: z.preprocess(blank, z.string().default(join(dirname(fileURLToPath(import.meta.url)), '..', 'feedback-store'))),
});

// Optional features: each turns one feature on. A value that fails its own check turns
// just that feature off, as if it were unset, with a warning, rather than stopping the
// whole site from booting.
const optional = {
  // The site's own absolute origin, for the og:image/twitter:image URL a social
  // preview card needs. Unset, the page ships without an image.
  SITE_URL: {
    feature: 'the social preview image',
    schema: z.string()
      .refine((v) => URL.canParse(v) && /^https?:$/.test(new URL(v).protocol), 'must be an http(s) URL')
      .optional()
      .transform((v) => v && new URL(v).origin),
  },
  // The Sentry Loader Script's public key: a <key>.min.js path segment, so it is
  // restricted to characters safe to embed unescaped in a script src and in HTML.
  // Unset or empty, the page ships no Sentry loader and no error reporting.
  SENTRY_LOADER_KEY: {
    feature: 'error reporting',
    schema: z.preprocess(blank, z.string().regex(/^[A-Za-z0-9]+$/, 'must be alphanumeric').optional()),
  },
  // A GoatCounter site code, not a secret. Unset or empty, the page ships no analytics meta
  // tag and hub/src/core/visits.js counts nothing; the test harness passes none either.
  GOATCOUNTER_CODE: {
    feature: 'visit counting',
    schema: z.preprocess(blank, z.string().regex(/^[a-z0-9-]+$/, 'must be lowercase letters, digits or -').optional()),
  },
  // Views registered with `preview: true` are held back until they are ready; what that hides is
  // set out in hub/src/core/registry.js. 'shown' is for a preview deployment, where every reader
  // sees them; unset or 'hidden', they are hidden by default.
  PREVIEW_VIEWS: {
    feature: 'showing preview views to every reader',
    schema: z.preprocess(blank, z.enum(['hidden', 'shown']).default('hidden')),
  },
  // Opening the site once with ?preview=<key> sets a cookie that shows the held-back views to
  // that browser. A soft gate, not a security boundary: their routes work for anyone who knows
  // them. Unset or empty, no key opens them.
  PREVIEW_KEY: {
    feature: 'the preview key',
    schema: z.preprocess(blank, z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, 'must be 16 to 128 letters, digits, - or _').optional()),
  },
  // The secret that opens /admin/feedback, the private triage page. Never sent to the page.
  // Unset or empty, the triage page does not exist.
  FEEDBACK_ADMIN_TOKEN: {
    feature: 'the feedback triage page',
    schema: z.preprocess(blank, z.string().regex(/^[A-Za-z0-9_-]{24,256}$/, 'must be 24 to 256 letters, digits, - or _').optional()),
  },
  // A discobiscuits.net API key, the same kind the archive bot holds. Set, /admin/game pre-fills a
  // started night's setlist from the source (server/game/source.js); it is sent only to
  // discobiscuits.net, as a Bearer token. Unset or empty, setlists are pasted by hand.
  DISCOBISCUITS_API_KEY: {
    feature: 'setlist pre-fill on /admin/game',
    schema: z.preprocess(blank, z.string().regex(/^[\x21-\x7e]{16,512}$/, 'must be 16 to 512 characters with no spaces').optional()),
  },
  // Where a singing detector, run elsewhere, heard a voice in Call the Jam's days to come, to show beside the tape on
  // /admin/game/jams/upcoming: JSON, a mark's take id (server/game/jam-marks.js) -> [[from, to], ...] in seconds of the take.
  // Kept here and not in the code, which is public. Unset or empty, that page shows no readings.
  JAM_SUNG: {
    feature: 'the singing readings on /admin/game/jams/upcoming',
    schema: z.preprocess(blank, z.string().transform(readJson)
      .pipe(z.record(z.string().regex(/^[0-9a-f]{16}$/), z.array(z.tuple([z.number().min(0), z.number().min(0)])).max(500), 'must be take ids, each with its stretches')).optional()),
  },
};

// The value is never logged: some of these are secrets.
function readOptional(env, warn) {
  return Object.fromEntries(Object.entries(optional).map(([name, { feature, schema }]) => {
    const parsed = schema.safeParse(env[name]);
    if (parsed.success) return [name, parsed.data];
    const problem = parsed.error.issues.map((i) => i.message).join('; ');
    warn(`invalid ${name}: ${feature} is disabled`, { variable: name, problem });
    return [name, schema.parse(undefined)];
  }));
}

const logWarning = (message, fields) => logger.warn(message, fields);

export function readConfig(env = process.env, warn = logWarning) {
  const parsed = required.safeParse(env);
  if (!parsed.success) {
    const where = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${where}`);
  }
  return Object.freeze({ ...parsed.data, ...readOptional(env, warn) });
}

export const config = readConfig();
