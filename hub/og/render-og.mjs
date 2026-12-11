// Renders the committed 1200x630 social preview cards: og/template.html as og.png (the
// site's own) and og/cracked.html as og-cracked.png (the Bisco Cracked share landing).
// Usage: node og/render-og.mjs
//
// This is a one-off generator, not part of the build or test pipeline: the
// output (og.png, og-cracked.png) is committed, and hub/build.mjs copies them into dist/ like
// any other static asset. Re-run this by hand after changing the template.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from '../tests/harness.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const b = await browser();
const page = await b.newPage({ viewport: { width: 1200, height: 630 } });
await page.setViewportSize({ width: 1200, height: 630 });
for (const [from, to] of [['template.html', 'og.png'], ['cracked.html', 'og-cracked.png']]) {
  await page.goto(`file://${join(dir, from)}`);
  await page.screenshot({ path: join(dir, to) });
  console.log(`wrote hub/og/${to}`);
}
await b.close();
