// Serving the built hub.
//
// hub/dist is build output, not source: hub/export.py writes data.json from the
// committed sqlite archive and hub/build.mjs joins hub/src into one page. The
// Dockerfile runs both, so the image serves a page built from the sources of the
// commit it was built from. The committed artifacts are hub/og/og.png and
// hub/og/og-cracked.png, the social preview images, and hub/og/favicon-32.png,
// hub/og/apple-touch-icon.png, hub/og/icon-192.png and hub/og/icon-512.png, all
// rendered once by hub/og/render-og.mjs, plus the hand-written hub/manifest.webmanifest
// and hub/sw.js, which the build copies into dist alongside the page and data.
//
// The build is a few small files, so they are read once at boot and served from
// memory. That also keeps the server off express.static, whose dotfile rule
// refuses any path with a dot-segment in it — which is what a git worktree under
// a hidden directory looks like.
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDINGS, wrapPage } from '../hub/skeleton.mjs';

export const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'hub', 'dist');
const PAGE_FILE = 'the-long-segue.html';

const TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

// The page and its data change only on deploy, and the page fetches data.json by
// relative path on load, so both revalidate rather than sit in a stale cache.
// Express adds an ETag, which turns a revalidation into a 304.
const REVALIDATE = 'public, max-age=0, must-revalidate';

// Read the build: the page as a document, and every other file as it stands. The page comes
// twice: as most readers get it (held-back views hidden unless `preview`), and with every view
// shown, for a browser holding the preview key. Each share landing gets the same two, with its
// own preview card.
export function readDist(dir = DIST, { siteUrl, analytics, sentryKey, release, preview = false, pwa = false } = {}) {
  const fragment = readFileSync(join(dir, PAGE_FILE), 'utf8');
  const wrap = (shown, landing) => wrapPage(fragment, { siteUrl, analytics, sentryKey, release, preview: shown, landing, pwa });
  const page = wrap(preview), previewPage = wrap(true);
  const landings = new Map(Object.keys(LANDINGS).map((name) => [name, { page: wrap(preview, name), previewPage: wrap(true, name) }]));
  const assets = new Map();
  for (const name of readdirSync(dir)) {
    if (name === PAGE_FILE) continue;
    assets.set(`/${name}`, {
      body: readFileSync(join(dir, name)),
      contentType: TYPES[extname(name)] ?? 'application/octet-stream',
    });
  }
  return { page, previewPage, landings, assets };
}

// The preview key: ?preview=<key> on any visit sets a cookie, and that browser gets the page
// with every view shown from then on. A soft gate, so a month's cookie is plenty.
const PREVIEW_COOKIE = 'preview';
const PREVIEW_COOKIE_OPTS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 30 * 24 * 3600 * 1000 };

function cookieValue(header, name) {
  for (const part of (header || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

function previewMatcher(key) {
  if (!key) return null;
  const want = Buffer.from(key);
  return (value) => {
    if (typeof value !== 'string') return false;
    const got = Buffer.from(value);
    return got.length === want.length && timingSafeEqual(got, want);
  };
}

export function createStaticRouter({ page, previewPage = page, landings = new Map(), previewKey, assets = new Map() }) {
  const router = express.Router();
  const matches = previewMatcher(previewKey);

  // Which page this request gets: the preview one when it carries the key, by query or cookie.
  const choose = (req, res, body, previewBody) => {
    if (!matches) return body;
    res.setHeader('Vary', 'Cookie');
    if (matches(req.query.preview)) {
      res.cookie(PREVIEW_COOKIE, previewKey, PREVIEW_COOKIE_OPTS);
      return previewBody;
    }
    return matches(cookieValue(req.headers.cookie, PREVIEW_COOKIE)) ? previewBody : body;
  };

  const sender = (one, preview) => {
    const body = Buffer.from(one), previewBody = Buffer.from(preview);
    return (req, res) => {
      const chosen = choose(req, res, body, previewBody);
      res.setHeader('Content-Type', TYPES['.html']);
      res.setHeader('Cache-Control', REVALIDATE);
      res.send(chosen);
    };
  };
  const sendPage = sender(page, previewPage);
  // Deep links are hash-only, so the named routes are the page itself and its share landings.
  router.get('/', sendPage);
  router.get(`/${PAGE_FILE}`, sendPage);
  for (const [name, at] of landings) router.get(`/${name}`, sender(at.page, at.previewPage));

  router.get('/:name', (req, res, next) => {
    const asset = assets.get(`/${req.params.name}`);
    if (!asset) return next();
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Cache-Control', REVALIDATE);
    res.send(asset.body);
  });

  return router;
}
