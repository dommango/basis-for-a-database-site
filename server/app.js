// The express app, built from injected parts so tests can run it with no setup.
import express from 'express';
import { createStaticRouter } from './static.js';

export function createApp({ config, logger, page, previewPage = page, landings, assets }) {
  const app = express();
  app.disable('x-powered-by');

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
