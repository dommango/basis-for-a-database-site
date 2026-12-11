// tokens.css is "locked in the design handoff" (tokens.css:1): this guards the lock. Every
// color actually used for text must clear WCAG AA (4.5:1) against both surfaces it appears on.
// Usage: node --test tests/contrast.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'styles', 'tokens.css'), 'utf8');
const token = (name) => {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!match) throw new Error(`token --${name} not found in tokens.css`);
  return match[1];
};

const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
function contrastRatio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACE = token('surface');
const SURFACE_RAISED = token('surface-raised');
// Every color the page actually sets as a text color (--ground is a stroke/icon color only,
// never text, so it is deliberately left out — adding it here is the hard line the report
// calls for if that ever changes).
const TEXT_TOKENS = ['text', 'text-muted', 'segue', 'return', 'now'];

for (const name of TEXT_TOKENS) {
  for (const [bgName, bg] of [['--surface', SURFACE], ['--surface-raised', SURFACE_RAISED]]) {
    test(`--${name} on ${bgName} clears WCAG AA (4.5:1)`, () => {
      const ratio = contrastRatio(token(name), bg);
      assert.ok(ratio >= 4.5, `--${name} on ${bgName} is ${ratio.toFixed(2)}:1`);
    });
  }
}
