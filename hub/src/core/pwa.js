// Installability: registers /sw.js and offers a fan-language add-to-Home-Screen hint, both
// only when the server built the page with pwa:true (hub/skeleton.mjs's "pwa" meta tag; off
// in the test harness's default serve(), on in production, server/index.js). A7-pwa
// (hub/tests/acceptance.mjs) is the dedicated check for this on; the shared A7 stays as it was.
//
// The hint never shows on the first load: HUB.pwa.engaged() (sixer-card.js calls it once a
// card is saved) or a second visit unlocks it, whichever comes first, and only while the
// platform offers a real way to install — Android/Chrome's beforeinstallprompt, iOS Safari's
// Share sheet, or, inside an in-app browser with neither, a line to open a real one. Phones and
// tablets only (a coarse pointer): a desktop browser never sees it, even one that offers an
// install. Dismissing is for good (long-segue:pwa-hint-dismissed localStorage); never shown
// already standalone. Until the last run of the games is over (RUN_OVER), never shown to a browser
// holding a player key, and taken down the moment one is made (HUB.pwa.keyMinted), in this
// tab or, through the storage event, any other tab of the same browser.
(function () {
  const { el, svg } = HUB;
  if (!document.querySelector('meta[name="pwa"]')) { HUB.pwa = Object.freeze({ engaged() {}, keyMinted() {} }); return; }

  const CROSS = 'M6 6 L18 18 M18 6 L6 18';
  // The iOS Share glyph: an open-top box under an arrow pointing out of it.
  const SHARE_BOX = 'M6 11 V19 A2 2 0 0 0 8 21 H16 A2 2 0 0 0 18 19 V11';
  const SHARE_ARROW = 'M12 15 V3 M7 8 L12 3 L17 8';

  function standalone() {
    return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  }

  // In-app browsers (X, Instagram, Facebook, TikTok, LinkedIn, Line, Snapchat, Pinterest, the
  // Google app's own in-app tab…) offer no Share sheet and never fire beforeinstallprompt, so
  // the hint can only point a fan at a real browser. Checked on an iPhone too: the glyph here
  // wins over the iOS Share steps below, since a webview's own share icon doesn't add to the
  // Home Screen.
  const IN_APP = /FBAN|FBAV|Instagram|Line\/|Twitter|TikTok|LinkedInApp|GSA\/|MicroMessenger|Snapchat|Pinterest/;
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  // A Sixer Card lives in this browser's localStorage. An iPhone gives a Home Screen app its own
  // storage, apart from Safari's, and an in-app browser keeps its own too, so only elsewhere
  // (Android/Chrome) does a saved card follow the fan into the installed copy — the one place
  // the hint may promise the card comes along.
  const CARD_CARRIES = !IOS && !IN_APP.test(navigator.userAgent);
  // The morning after Colorado's last night (9 January), Eastern. Until then a browser holding a player key
  // (HUB.sixerApi.deviceKey: a saved Sixer Card or Tonight's Five) is never offered the install,
  // on any platform, so no fan mid-run moves to a copy that may not carry their key.
  const RUN_OVER = Date.parse('2027-01-10T00:00:00-05:00');

  function playingThisRun() {
    return Date.now() < RUN_OVER && !!HUB.sixerApi.deviceKey(false);
  }

  if ('serviceWorker' in navigator) {
    addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  }

  if (standalone()) HUB.visits.event('pwa/standalone');

  // Every load counts toward the second visit, whatever the platform offers during it.
  const RETURNING = HUB.storage.get('pwa-visited') === '1';
  HUB.storage.set('pwa-visited', '1');

  let deferred = null;
  let node = null;
  let shown = false;
  let engagedThisVisit = false;

  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    maybeShow();
  });
  addEventListener('appinstalled', hide);
  // A player key made in another tab of this browser lands in the same localStorage.
  addEventListener('storage', withdrawForKey);

  function variant() {
    if (!matchMedia('(pointer: coarse)').matches) return null;
    if (IN_APP.test(navigator.userAgent)) return 'inapp';
    if (deferred) return 'android';
    if (IOS) return 'ios';
    return null;
  }

  function eligible() {
    return !standalone() && !shown && HUB.storage.get('pwa-hint-dismissed') !== '1'
      && variant() && (engagedThisVisit || RETURNING) && !playingThisRun();
  }

  function maybeShow() {
    if (eligible()) show();
  }

  // The page keeps the hint's height clear at its foot while it shows (--pwa-hint), stacked
  // on the player bar's (--player), the same way core/player-bar.js keeps its own.
  function sized() {
    document.documentElement.style.setProperty('--pwa-hint', (node ? node.offsetHeight : 0) + 'px');
  }

  function remove() {
    if (node) { node.remove(); node = null; }
    shown = false;
    document.body.classList.remove('has-pwa-hint');
    sized();
  }

  function hide() {
    HUB.storage.set('pwa-hint-dismissed', '1');
    remove();
  }

  // A hint already on screen comes down once this browser holds a player key mid-run, not
  // dismissed for good, so it can come back once the run is over.
  function withdrawForKey() {
    if (shown && playingThisRun()) remove();
  }

  function onDismiss() {
    HUB.visits.event('pwa/hint-dismissed');
    hide();
  }

  async function onInstallClick() {
    const e = deferred;
    if (!e) return;
    deferred = null;
    e.prompt();
    const { outcome } = await e.userChoice;
    HUB.visits.event(outcome === 'accepted' ? 'pwa/hint-installed' : 'pwa/hint-dismissed');
    hide();
  }

  function closeButton() {
    return el('button', { type: 'button', class: 'icon-btn pwa-hint-close', 'aria-label': 'Dismiss', onclick: onDismiss },
      svg('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'aria-hidden': 'true' },
        svg('path', { d: CROSS })));
  }

  function action() {
    const v = variant();
    if (v === 'android') {
      return el('button', { type: 'button', class: 'btn pwa-hint-action', onclick: onInstallClick, text: 'Install' });
    }
    if (v === 'ios') {
      return el('p', { class: 'pwa-hint-steps' }, [
        'Tap ',
        svg('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'pwa-hint-share' },
          [svg('path', { d: SHARE_BOX }), svg('path', { d: SHARE_ARROW })]),
        ' Share, then “Add to Home Screen”.',
      ]);
    }
    return el('p', { class: 'pwa-hint-steps', text: 'Open this page in Safari or Chrome to add it to your Home Screen.' });
  }

  function show() {
    shown = true;
    HUB.visits.event('pwa/hint-shown');
    node = el('div', { class: 'pwa-hint', role: 'status' }, [
      el('div', { class: 'pwa-hint-body' }, [
        el('p', { class: 'pwa-hint-head', text: 'Keep this on your Home Screen' }),
        el('ul', { class: 'pwa-hint-why' }, [
          'Full screen, no browser bars.',
          'One tap to tonight’s countdown.',
          ...(CARD_CARRIES ? ['Your Sixer Card stays right here — cards are saved per browser.'] : []),
        ].map((x) => el('li', { text: x }))),
        action(),
      ]),
      closeButton(),
    ]);
    document.body.append(node);
    document.body.classList.add('has-pwa-hint');
    sized();
    if (typeof ResizeObserver === 'function') new ResizeObserver(sized).observe(node);
  }

  HUB.pwa = Object.freeze({
    // sixer-card.js calls this once a card is saved; a saved card unlocks the hint on the
    // very first visit, the one engagement the brief calls out by name.
    engaged() { engagedThisVisit = true; maybeShow(); },
    // sixer-card-api.js calls this when it makes this browser's player key (a first Sixer Card
    // or Tonight's Five save).
    keyMinted: withdrawForKey,
    // Test hook, as the rest of the page exposes through window.__hub.
    state: () => ({ shown, variant: variant(), engaged: engagedThisVisit, dismissedForGood: HUB.storage.get('pwa-hint-dismissed') === '1' }),
  });

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', maybeShow);
  else maybeShow();
})();
