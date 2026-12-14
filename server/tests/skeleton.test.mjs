import test from 'node:test';
import assert from 'node:assert/strict';
import { wrapPage } from '../../hub/skeleton.mjs';

test('the page always carries a social preview card and a data: favicon', () => {
  const page = wrapPage('<title>Basis for a Database</title>');
  assert.match(page, /<meta property="og:title" content="Basis for a Database">/);
  assert.match(page, /<meta property="og:description" content="[^"]+">/);
  assert.match(page, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(page, /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/);
  assert.match(page, /<meta property="og:site_name" content="Basis for a Database">/);
  // iOS takes no SVG icon: the PNGs og/render-og.mjs renders, served from the site's own origin.
  assert.match(page, /<link rel="icon" type="image\/png" sizes="32x32" href="\/favicon-32\.png">/);
  assert.match(page, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
  // No SITE_URL: no image to point at, since a relative og:image would not resolve for an unfurler.
  assert.doesNotMatch(page, /property="og:image"/);
  // No GOATCOUNTER_CODE: no analytics tag, so hub/src/core/visits.js counts nothing.
  assert.doesNotMatch(page, /name="analytics"/);
});

test('a configured analytics code adds the meta tag hub/src/core/visits.js reads', () => {
  const page = wrapPage('<title>Basis for a Database</title>', { analytics: 'basis-for-a-database' });
  assert.match(page, /<meta name="analytics" content="basis-for-a-database">/);
});

test('held-back views are hidden unless the page is wrapped as a preview, which adds the tag registry.js reads', () => {
  assert.doesNotMatch(wrapPage('<title>Basis for a Database</title>'), /name="preview-views"/);
  assert.match(wrapPage('<title>Basis for a Database</title>', { preview: true }), /<meta name="preview-views" content="shown">/);
});

test('pwa:true adds the manifest link and the marker hub/src/core/pwa.js reads before registering /sw.js; off by default', async () => {
  assert.doesNotMatch(wrapPage('<title>Basis for a Database</title>'), /rel="manifest"|name="pwa"/);
  const page = wrapPage('<title>Basis for a Database</title>', { pwa: true });
  assert.match(page, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(page, /<meta name="pwa" content="shown">/);
  const { readDist } = await import('../static.js');
  const { assets } = readDist();
  assert.equal(assets.get('/manifest.webmanifest').contentType, 'application/manifest+json; charset=utf-8');
  assert.equal(assets.get('/sw.js').contentType, 'text/javascript; charset=utf-8');
  assert.equal(assets.get('/icon-192.png').contentType, 'image/png');
  assert.equal(assets.get('/icon-512.png').contentType, 'image/png');
});

test('a configured SITE_URL adds an absolute og:image and twitter:image', () => {
  const page = wrapPage('<title>Basis for a Database</title>', { siteUrl: 'https://example.org' });
  assert.match(page, /<meta property="og:url" content="https:\/\/example\.org">/);
  assert.match(page, /<meta property="og:image" content="https:\/\/example\.org\/og\.png">/);
  assert.match(page, /<meta name="twitter:image" content="https:\/\/example\.org\/og\.png">/);
  assert.match(page, /<meta property="og:image:type" content="image\/png">/);
  assert.match(page, /<meta property="og:image:alt" content="[^"]+">/);
  assert.match(page, /<meta name="twitter:image:alt" content="[^"]+">/);
});

test('the fragment\'s leading title/meta/link block lands in <head>, not <body>', () => {
  const fragment = '<title>Basis for a Database</title>'
    + '<meta name="description" content="The Disco Biscuits live archive.">'
    + '<link rel="preconnect" href="https://fonts.googleapis.com">'
    + '<main id="main"></main>';
  const page = wrapPage(fragment);
  const head = page.slice(page.indexOf('<head>'), page.indexOf('</head>'));
  const body = page.slice(page.indexOf('<body>'));
  assert.match(head, /<title>Basis for a Database<\/title>/);
  assert.match(head, /<meta name="description" content="The Disco Biscuits live archive\.">/);
  assert.match(head, /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">/);
  assert.match(head, /<meta name="theme-color" content="#130d0a">/);
  assert.doesNotMatch(body, /<title>|<meta name="description"|<link rel="preconnect"/);
  assert.match(body, /<main id="main"><\/main>/);
});

test('the Bisco Cracked landing carries its own general preview card, with nothing of the reader in it', () => {
  const page = wrapPage('<title>Basis for a Database</title>', { siteUrl: 'https://example.org', landing: 'cracked' });
  assert.match(page, /<meta property="og:title" content="Bisco Cracked">/);
  assert.match(page, /<meta property="og:description" content="[^"]*Crack yours\.">/);
  assert.match(page, /<meta name="twitter:title" content="Bisco Cracked">/);
  assert.match(page, /<meta property="og:url" content="https:\/\/example\.org\/cracked">/);
  assert.match(page, /<meta property="og:image" content="https:\/\/example\.org\/og-cracked\.png">/);
  assert.match(page, /<meta name="twitter:image" content="https:\/\/example\.org\/og-cracked\.png">/);
  assert.match(page, /<meta property="og:image:alt" content="A ticket stub card: Bisco Cracked[^"]*">/);
  // The site's own page keeps its own card.
  const site = wrapPage('<title>Basis for a Database</title>', { siteUrl: 'https://example.org' });
  assert.match(site, /<meta property="og:title" content="Basis for a Database">/);
});

test('every same-origin file the head links to, and each share card, is in the build', async () => {
  const { readDist } = await import('../static.js');
  const { assets } = readDist();
  const page = wrapPage('<title>Basis for a Database</title>', { siteUrl: 'https://example.org' });
  const linked = [...page.matchAll(/<link [^>]*href="(\/[^"]+)"/g)].map((m) => m[1]);
  const cards = [...page.matchAll(/content="https:\/\/example\.org(\/[^"]+\.png)"/g)].map((m) => m[1]);
  assert.ok(linked.length >= 2, 'no same-origin icons linked: ' + linked.join(', '));
  for (const path of [...new Set([...linked, ...cards]), '/og-cracked.png']) {
    assert.ok(assets.has(path), `${path} is linked from the page but missing from the build`);
    assert.equal(assets.get(path).contentType, 'image/png', path);
  }
});
