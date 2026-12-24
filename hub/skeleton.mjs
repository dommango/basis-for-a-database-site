// The document skeleton around the built page.
//
// dist/the-long-segue.html is an Artifact fragment by design: it opens with its
// <title> and carries no <html>, <head> or <body>. A browser needs those, plus a
// charset and a viewport, so whatever serves the page supplies them. The test
// harness and the Node server both wrap with this one function, so the page the
// checks run against is the page the site serves.
// Social preview: the title and tagline every unfurler can show with no network
// access of its own, plus an og:image/twitter:image when the site's absolute
// origin is known (SITE_URL, read in server/config.js). Deep links are hash-only
// and unfurlers drop the fragment, so every shared link shows this one card, but
// for a share landing (LANDINGS below), whose plain path gets its view's own.
const TITLE = 'Basis for a Database';
const DESCRIPTION = 'The Disco Biscuits — Setlist Data &amp; Analytics';

// The mark (hub/src/core/mark.js), redrawn here as a standalone favicon: a data:
// URI so the browser's implicit /favicon.ico request never 404s, and so A7's
// outside-host check (which already allows data: URLs) needs no change. The same
// drawing, rendered by og/render-og.mjs, is the committed favicon-32.png and the
// apple-touch-icon.png (iOS home screens, Safari favourites and compact link cards,
// which take no SVG): same-origin files, so A7 is unaffected by them too.
export const MARK_VIEW = '493 118 514 514';
export const MARK_PATHS = [
  'M 0 0 H 665 V 375 A 85 85 0 0 0 750 460 V 760 H 0 Z',
  'M 722 0 H 1100 V 292 H 750 Q 722 292 722 300 Z',
  'M 829 347 H 1100 V 760 H 833 V 375 Q 833 355 829 347 Z',
];
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEW}">`
  + '<rect x="493" y="118" width="514" height="514" fill="#130d0a"/>'
  + '<clipPath id="c"><circle cx="750" cy="375" r="255"/></clipPath>'
  + MARK_PATHS.map((d) => `<path d="${d}" fill="#f3eee6" clip-path="url(#c)"/>`).join('')
  + '</svg>';
const FAVICON_HREF = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}`;

// The share landings: a plain path per view that fans share (a fragment never reaches an
// unfurler), each with its own preview card and the view it opens. One general card per
// view, the same for everyone, so a shared link carries nothing of the sender's.
export const LANDINGS = Object.freeze({
  cracked: Object.freeze({
    view: 'biscuits-cracked',
    title: 'Bisco Cracked',
    description: 'Every Disco Biscuits show you were at, played back card by card. Crack yours.',
    image: 'og-cracked.png',
    alt: 'A ticket stub card: Bisco Cracked, every Disco Biscuits show you were at, played back card by card.',
  }),
});
const SITE_CARD = Object.freeze({ title: TITLE, description: DESCRIPTION, image: 'og.png',
  alt: 'The Basis for a Database mark, drawn as one dot for every Disco Biscuits show since 1995, coloured by fan rating.' });

function socialTags(siteUrl, landing) {
  const card = LANDINGS[landing] || SITE_CARD;
  const tags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${TITLE}">`,
    `<meta property="og:title" content="${card.title}">`,
    `<meta property="og:description" content="${card.description}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${card.title}">`,
    `<meta name="twitter:description" content="${card.description}">`,
  ];
  // The page never fetches its own og:image, so A7 (outside-host check) is unaffected
  // whether or not this is present.
  if (siteUrl) {
    tags.push(
      `<meta property="og:url" content="${siteUrl}${LANDINGS[landing] ? '/' + landing : ''}">`,
      `<meta property="og:image" content="${siteUrl}/${card.image}">`,
      `<meta property="og:image:width" content="1200">`,
      `<meta property="og:image:height" content="630">`,
      `<meta property="og:image:type" content="image/png">`,
      `<meta property="og:image:alt" content="${card.alt}">`,
      `<meta name="twitter:image" content="${siteUrl}/${card.image}">`,
      `<meta name="twitter:image:alt" content="${card.alt}">`,
    );
  }
  return tags.join('');
}

// A landing opens its view: the address becomes the site's own with the view's hash before
// the page reads it, so the reader's back button and bookmarks see the usual address.
function landingScript(landing) {
  const at = LANDINGS[landing];
  return at ? `<script>history.replaceState(null,'','/#${at.view}')</script>` : '';
}

// A link that moves Call the Jam to another device (hub/src/modules/move-jam.js) carries the player's key and games after
// #move-jam=. This takes them out of the address, and out of its history entry, before any other script on the page can
// read or report it: it stands ahead of the Sentry loader, and hears a link opened in a page already up before a later
// listener does. The code is held here and handed over once. What the browser itself saved of the address as it opened
// (Chrome's History list) is out of any page's reach.
const MOVE_SCRIPT = `<script>(function(){var held=null,mark='#move-jam=',next='#move-jam-open';
function take(){if(location.hash.indexOf(mark)!==0)return;held=location.hash.slice(mark.length);
try{history.replaceState(history.state,'',next)}catch(e){location.replace(next)}}
take();addEventListener('popstate',take);addEventListener('hashchange',take);
window.jamMoveCode=function(){var code=held;held=null;return code}})()</script>`;

// The Sentry Loader Script, only when a key is configured (SENTRY_LOADER_KEY,
// read in server/config.js). `sentryOnLoad` is defined before the loader tag so
// the loader's own shim can queue calls to it as soon as it parses; the shim also
// buffers captureException calls made before the full SDK has downloaded.
// sendDefaultPii stays false and the tracing and replay sample rates are pinned
// to 0, so no transactions or replays are sent whatever the loader's dashboard
// settings (keep Performance and Replay off there too, or the loader fetches the
// full SDK up front instead of on the first error). beforeSend drops any
// extra/context data a future caller might attach from local storage; the event's
// own URL (hash included) is left alone, since show dates are public.
function sentryTags(sentryKey, release) {
  if (!sentryKey) return '';
  const onLoad = 'window.sentryOnLoad=function(){Sentry.init({'
    + 'sendDefaultPii:false,'
    + 'tracesSampleRate:0,replaysSessionSampleRate:0,replaysOnErrorSampleRate:0,'
    + `release:${JSON.stringify(release || undefined)},`
    + 'beforeSend:function(e){delete e.extra;if(e.contexts)delete e.contexts.state;return e;}'
    + '});};';
  return '<meta name="error-reporting" content="sentry">'
    + `<script>${onLoad}</script>`
    + `<script src="https://js.sentry-cdn.com/${sentryKey}.min.js" crossorigin="anonymous"></script>`;
}

// Visitor counts (hub/src/core/visits.js, vendored GoatCounter): a meta tag only when the
// server has a GOATCOUNTER_CODE (server/config.js). Unset, the page carries no tag and the
// vendored script's own calls stay no-ops, so the test harness — which passes none — loads
// nothing new.
function analyticsTag(analytics) {
  return analytics ? `<meta name="analytics" content="${analytics}">` : '';
}

// Held-back views (hub/src/core/registry.js): the tag is present only on a page that shows
// them, a preview deployment or a browser holding the preview key (server/static.js).
function previewTag(preview) {
  return preview ? '<meta name="preview-views" content="shown">' : '';
}

// Installability: the web app manifest (hub/manifest.webmanifest) and the marker
// hub/src/core/pwa.js reads before it registers /sw.js or wires the add-to-Home-Screen
// hint. True only when the server builds the page that way (server/index.js, always on
// there); the test harness's default serve() passes none, so by default the page links
// no manifest, registers no service worker, and A7 (hub/tests/acceptance.mjs) is
// unaffected — A7-pwa covers the case with this on, the one exception to A7's local-path
// allowlist, same shape as A7-visits and A7-errors for GoatCounter and Sentry.
function pwaTag(pwa) {
  return pwa ? '<link rel="manifest" href="/manifest.webmanifest"><meta name="pwa" content="shown">' : '';
}

function head({ siteUrl, analytics, sentryKey, release, preview, landing, pwa }, liftedHead) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
    + `<link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}">`
    + '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">'
    + '<link rel="apple-touch-icon" href="/apple-touch-icon.png">'
    + '<meta name="theme-color" content="#130d0a">'
    + pwaTag(pwa)
    + analyticsTag(analytics)
    + previewTag(preview)
    + socialTags(siteUrl, landing)
    + landingScript(landing)
    + MOVE_SCRIPT
    + sentryTags(sentryKey, release)
    + liftedHead
    + '<style>:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>'
    + '</head><body>';
}
const FOOT = '</body></html>';

// The fragment is an Artifact by design, so it opens with its own <title>, <meta>
// and <link> tags rather than a <head>. A browser (and crawlers, unfurlers) expect
// those in <head>, not <body>, so lift the fragment's leading run of them there and
// leave the rest - the Artifact fragment itself - untouched in <body>.
const LEADING_HEAD_TAG = /^\s*(<title>[^<]*<\/title>|<meta\b[^>]*>|<link\b[^>]*>)/i;

function splitLeadingHead(fragment) {
  let rest = fragment;
  let lifted = '';
  let m;
  while ((m = LEADING_HEAD_TAG.exec(rest))) {
    lifted += m[1];
    rest = rest.slice(m[0].length);
  }
  return { lifted, rest };
}

export function wrapPage(fragment, opts = {}) {
  const { lifted, rest } = splitLeadingHead(fragment);
  return head(opts, lifted) + rest + FOOT;
}
