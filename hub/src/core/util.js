// Shared helpers. Everything the hub owns hangs off window.HUB.
const HUB = (window.HUB = window.HUB || {});

const SVGNS = 'http://www.w3.org/2000/svg';

// Build an element with attributes and children. Text is always set with textContent.
HUB.el = function el(tag, attrs, children) {
  const node = document.createElement(tag);
  return assign(node, attrs, children);
};
HUB.svg = function svg(tag, attrs, children) {
  const node = document.createElementNS(SVGNS, tag);
  return assign(node, attrs, children);
};
function assign(node, attrs, children) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children || [])) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

HUB.fmt = (n) => Number(n).toLocaleString('en-US');
// Track lengths read as a clock; a whole show reads in hours and minutes.
HUB.mmss = (secs) => {
  const whole = Math.floor(secs);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
HUB.hm = function hm(secs) {
  const m = Math.round(secs / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};
// A track length is discobiscuits.net's own. Where the source gives none, relisten's tape stands
// in (a track's relisten flag), and wherever such a length is shown it says where it came from.
HUB.FROM_RELISTEN = 'length from relisten.net';
HUB.relistenCount = (n) => `${HUB.fmt(n)} length${n === 1 ? '' : 's'} from relisten.net`;
// A night's tapes as relisten.net holds them: how many, and the best rating its listeners gave one (out of 10).
HUB.tapeLine = (s) => {
  if (!s.tapes) return '';
  const n = `${s.tapes} tape${s.tapes === 1 ? '' : 's'}`;
  if (!s.bestTape) return `${n} · ${s.tapes === 1 ? 'not' : 'none'} rated yet`;
  return `${n} · ${s.tapes === 1 ? 'rated' : 'best rated'} ${s.bestTape.toFixed(1)}/10`;
};
// A night's tapes on the Live Music Archive: soundboard, audience or matrix, and who taped them.
HUB.LMA_KINDS = Object.freeze([[1, 'soundboard'], [4, 'matrix'], [2, 'audience']]);
HUB.lmaLine = (s) => {
  if (!s.lma) return '';
  const kinds = HUB.LMA_KINDS.filter(([bit]) => s.lma.kinds & bit).map(([, word]) => word);
  const what = kinds.length ? `${kinds.join(' and ')} tapes` : '';
  const shown = s.lma.tapers.slice(0, 3), more = s.lma.tapers.length - shown.length;
  const names = more ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown.join('');
  const by = names ? `taped by ${names}` : '';
  const line = [what, by].filter(Boolean).join(' · ');
  return line ? line[0].toUpperCase() + line.slice(1) : '';
};
// The Live Music Archive's tapes of one date: a search link built from the date, so data.json carries no ids.
HUB.lmaSearch = (date) => 'https://archive.org/search?query=' + encodeURIComponent(`collection:DiscoBiscuits AND date:${date}`);
HUB.pct = (x) => Math.round(x * 100) + '%';
HUB.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
HUB.lerp = (a, b, t) => a + (b - a) * t;

// Seeded integer hash: the only source of jitter. Never Math.random() in a draw path.
HUB.hash01 = function hash01(n, stream = 0) {
  let h = (n * 374761393 + stream * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

// localStorage is a per-viewer convenience only; it may be empty or throw. Where the browser refuses it, what the
// reader saves is kept for this visit only, so Bisco Cracked can still play the shows just pasted.
HUB.storage = (function () {
  const visit = new Map();
  return {
    get(key) {
      if (visit.has(key)) return visit.get(key);
      try { return localStorage.getItem('long-segue:' + key); } catch (e) { return null; }
    },
    set(key, value) {
      try { localStorage.setItem('long-segue:' + key, value); visit.delete(key); } catch (e) { visit.set(key, String(value)); }
    },
  };
})();

HUB.css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Read the palette once; canvas code needs literal colours.
HUB.palette = function palette() {
  const names = ['surface', 'surface-raised', 'rule', 'text', 'text-muted', 'segue', 'return', 'now', 'ground',
    'segue-fill', 'return-fill', 'now-fill', 'ground-fill'];
  const p = {};
  for (const n of names) p[n.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = HUB.css('--' + n);
  p.rating = [1, 2, 3, 4, 5, 6].map((i) => HUB.css('--rating-' + i));
  p.segueRamp = [1, 2, 3].map((i) => HUB.css('--segue-ramp-' + i));
  p.peak = [1, 2, 3, 4, 5, 6, 7].map((i) => HUB.css('--peak-' + i));
  return Object.freeze(p);
};

// Rating → ramp step (0..5). Steps follow the handoff: <3.0, 3.0–3.4, 3.4–3.7, 3.7–4.0, 4.0–4.3, ≥4.3.
HUB.ratingStep = function ratingStep(r) {
  if (r >= 4.3) return 5;
  if (r >= 4.0) return 4;
  if (r >= 3.7) return 3;
  if (r >= 3.4) return 2;
  if (r >= 3.0) return 1;
  return 0;
};

HUB.setCanvasSize = function setCanvasSize(cv, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.height = h + 'px';
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
};

HUB.debounce = function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
};

HUB.icons = {
  play: 'M8 5.5 L19 12 L8 18.5 Z',
  pause: 'M7 5 H10 V19 H7 Z M14 5 H17 V19 H14 Z',
  prev: 'M15 6 L9 12 L15 18',
  next: 'M9 6 L15 12 L9 18',
  skipPrev: 'M17 6 L11 12 L17 18 M7 6 V18',
  skipNext: 'M7 6 L13 12 L7 18 M17 6 V18',
  close: 'M6 6 L18 18 M18 6 L6 18',
  random: 'M4 7 H8 L16 17 H20 M4 17 H8 L10.5 13.9 M13.5 10.1 L16 7 H20 M18 4.5 L20.5 7 L18 9.5 M18 14.5 L20.5 17 L18 19.5',
  search: 'M11 4 A7 7 0 1 0 11 18 A7 7 0 1 0 11 4 Z M16 16 L21 21',
  volume: 'M4 9.5 H7.5 L12 5.5 V18.5 L7.5 14.5 H4 Z M15.5 9 A4.5 4.5 0 0 1 15.5 15',
  muted: 'M4 9.5 H7.5 L12 5.5 V18.5 L7.5 14.5 H4 Z M16 9.5 L21 14.5 M21 9.5 L16 14.5',
  full: 'M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15',
  notes: 'M6 4 H18 V20 H6 Z M9 9 H15 M9 12.5 H15 M9 16 H12.5',
  share: 'M12 15 V4 M8 8 L12 4 L16 8 M5 12 V19 H19 V12',
};
HUB.icon = function icon(name, size = 18, filled = false) {
  return HUB.svg('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
  [HUB.svg('path', { d: HUB.icons[name], fill: filled ? 'currentColor' : 'none' })]);
};
