// The express app, built from injected parts so tests can run it with no setup.
import express from 'express';
import { createStaticRouter } from './static.js';
import { createFeedbackRouter } from './feedback/route.js';
import { createAdminRouter } from './feedback/admin.js';
import { createGameAdminRouter } from './game/admin.js';
import { createGameRouter } from './game/route.js';
import { createJamRouter } from './game/jam-route.js';

// `feedback` mounts the reader feedback route and, when it carries `adminToken`, the
// private triage page: { store, adminToken?, rateLimit?, adminRateLimit?, loginLimit?, now? }.
// `store` may be null (no storage available): the routes then answer 503. Left out
// altogether, there is no feedback route at all.
// `game` mounts the Sixer Card's routes (server/game/route.js): { store, songs?, runs?, rateLimits?, now? },
// with `store` null meaning they answer 503; left out, there is no game route. Its `jam`, { takeOf?, tapeAt?, sung?, rateLimits? },
// is Call the Jam's boards (server/game/jam-route.js) over the same store and clock; with no `takeOf` it answers 503.
export function createApp({ config, logger, page, previewPage = page, landings, assets, feedback, game }) {
  const app = express();
  app.disable('x-powered-by');
  // Railway's edge proxy is the one hop in front of this process, so the client address
  // the feedback rate limit keys on is the last one it appends to X-Forwarded-For.
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Serving the page is what this service exists to do, so the healthcheck passes
  // whenever the page is in memory.
  app.get('/healthz', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok', pageBytes: page.length });
  });

  if (feedback) {
    const { store, adminToken, rateLimit, adminRateLimit, loginLimit, now } = feedback;
    app.use(createFeedbackRouter({ store, logger, rateLimit, now }));
    app.use(createAdminRouter({ store, token: adminToken, logger, rateLimit: adminRateLimit, loginLimit, now }));
  }

  if (game) {
    app.use(createGameRouter({ ...game, logger }));
    const { store, adminToken, songs, runs, source, now, jam } = game;
    app.use(createJamRouter({ ...jam, store, logger, now }));
    app.use(createGameAdminRouter({ store, token: adminToken, songs, takeOf: jam?.takeOf, sung: jam?.sung, runs, source, logger, now }));
  }

  app.use(createStaticRouter({ page, previewPage, landings, previewKey: config.PREVIEW_KEY, assets }));

  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found\n');
  });

  // Express 5 forwards a rejected handler here. The reader gets no internals.
  app.use((error, req, res, _next) => {
    logger.error('request failed', {
      method: req.method,
      path: req.path,
      error: error instanceof Error ? error.message : String(error),
    });
    if (res.headersSent) return;
    res.status(500).json({ success: false, error: 'something went wrong' });
  });

  return app;
}
