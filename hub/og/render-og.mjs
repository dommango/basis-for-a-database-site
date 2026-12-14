// Renders the committed images in this folder: og/template.html as og.png (the site's own 1200x630
// share card, the mark built from every counted night), og/cracked.html as og-cracked.png (the Bisco
// Cracked share landing), and the mark from skeleton.mjs as favicon-32.png, apple-touch-icon.png and
// the manifest's icon-192.png and icon-512.png (hub/manifest.webmanifest).
// Usage: node og/render-og.mjs [path/to/data.json]   (default: dist/data.json, so build first)
//
// This is a one-off generator, not part of the build or test pipeline: the
// output is committed, and hub/build.mjs copies it into dist/ like any other static
// asset. Re-run this by hand after changing a template, or to refresh the share card's
// dots as the archive grows. The cards are set in the site's own fonts, fetched from
// Google Fonts as the page does, so the render needs network; it refuses to write a card
// set in a fallback font.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from '../tests/harness.mjs';
import { FAVICON_SVG, MARK_PATHS } from '../skeleton.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const FONTS = ['800 76px Unbounded', '400 30px "IBM Plex Mono"'];

// One rating step per counted night, in date order: the rule HUB.ratingStep (src/core/util.js) applies,
// or -1 for a night no one rated.
function ratingSteps(file) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const step = (r) => (r >= 4.3 ? 5 : r >= 4.0 ? 4 : r >= 3.7 ? 3 : r >= 3.4 ? 2 : r >= 3.0 ? 1 : 0);
  return raw.shows.filter(([, , , , , flags]) => !(flags & 1)).map(([, , , votes, cal]) => (votes ? step(cal) : -1));
}

// The touch icon: the mark on the dark room with a margin, square (iOS rounds the corners itself).
function touchIconSvg() {
  const side = 671, x = 750 - side / 2, y = 375 - side / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${side} ${side}">`
    + `<rect x="${x}" y="${y}" width="${side}" height="${side}" fill="#130d0a"/>`
    + '<clipPath id="c"><circle cx="750" cy="375" r="255"/></clipPath>'
    + MARK_PATHS.map((d) => `<path d="${d}" fill="#f3eee6" clip-path="url(#c)"/>`).join('')
    + '</svg>';
}

async function card(page, from, to, ready = async () => {}) {
  await page.goto(`file://${join(dir, from)}`);
  await page.evaluate(() => document.fonts.ready);
  const missing = await page.evaluate((fonts) => fonts.filter((f) => !document.fonts.check(f)), FONTS);
  if (missing.length) throw new Error(`${from}: fonts did not load (${missing.join(', ')}); check the network`);
  await ready();
  await page.screenshot({ path: join(dir, to) });
  console.log(`wrote hub/og/${to}`);
}

async function icon(page, svg, size, to) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: join(dir, to), omitBackground: true });
  console.log(`wrote hub/og/${to}`);
}

const steps = ratingSteps(resolve(process.argv[2] || join(dir, '..', 'dist', 'data.json')));
const b = await browser();
const page = await b.newPage({ viewport: { width: 1200, height: 630 } });
await card(page, 'template.html', 'og.png', () => page.evaluate((s) => window.draw(s), steps));
await card(page, 'cracked.html', 'og-cracked.png');
await icon(page, FAVICON_SVG, 32, 'favicon-32.png');
await icon(page, touchIconSvg(), 180, 'apple-touch-icon.png');
await icon(page, touchIconSvg(), 192, 'icon-192.png');
await icon(page, touchIconSvg(), 512, 'icon-512.png');
await b.close();
