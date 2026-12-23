// The announcement banner under the home screen's title: a short list of things worth pointing at, one at a time,
// each a link to what it announces. It turns by itself, and holds still while the pointer or the focus is on it,
// while the tab is hidden, and throughout under reduced motion, where only its Next button turns it.
//
// ITEMS is the whole of its content, written here and dated by the clock, so nothing is fetched. To announce
// something new, add an item with an id of its own. Close hides the items the reader has been offered, by id, for good
// (long-segue:banner-dismissed), so the banner comes back only for an item they have not closed, and shows only that.
(function () {
  const { el, svg } = HUB;
  const KEY = 'banner-dismissed';
  const CROSS = 'M6 6 L18 18 M18 6 L6 18';
  const NEXT = 'M9 5 L16 12 L9 19';
  const portland = () => HUB.fiveRuns.byId('portland-2026');

  // id: lowercase words joined by hyphens, never reused; to: an address on this page; from, until: optional, the moments it is
  // up between. The Portland run's picks are up from the run's opening until its last night locks.
  const ITEMS = Object.freeze([
    { id: 'portland-picks', to: 'tonights-five', name: () => portland().title, text: () => `Call five songs for each night ${portland().place}.`,
      from: () => Date.parse(portland().opensAt), until: () => Date.parse(portland().starts[portland().nights.length - 1]) },
    { id: 'jam-all-time', to: 'call-the-jam-all-time', name: () => 'Call the Jam', text: () => 'See who leads the all-time board.' },
  ].map(Object.freeze));

  const readDismissed = () => (HUB.storage.get(KEY) || '').split(' ').filter(Boolean);
  // The items up at a moment, less those this reader has closed.
  function live(now = Date.now(), dismissed = readDismissed()) {
    return ITEMS.filter((x) => (!x.from || now >= x.from()) && (!x.until || now < x.until()) && !dismissed.includes(x.id));
  }

  let node = null, slides = null, count = null, next = null;
  let items = [], at = 0, timer = null;
  let onScreen = false, hovered = false, focused = false;

  const icon = (d) => svg('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, svg('path', { d }));

  function show(i) {
    at = i;
    [...slides.children].forEach((x, k) => x.classList.toggle('on', k === at));
    count.textContent = `${at + 1}/${items.length}`;
  }
  const turn = () => show((at + 1) % items.length);

  // Run the timer only while nothing holds the banner still. While it turns by itself a screen reader is not told of
  // each turn; held still, a turn is one the reader asked for, and is read out politely.
  function sync() {
    clearInterval(timer);
    const running = onScreen && !hovered && !focused && !document.hidden && !HUB.env.reducedMotion;
    timer = running ? setInterval(tick, HUB.motion.T.hold * 2) : null;
    slides.setAttribute('aria-live', running ? 'off' : 'polite');
  }
  // The system's own motion setting, and which items are up, can change under a page left open.
  function tick() {
    const drawn = items;
    refresh();
    if (timer && items === drawn && items.length > 1) turn();
  }

  function slide(x) {
    return el('a', { class: 'banner-item', href: '#' + x.to, 'data-id': x.id }, [
      el('span', { class: 'label banner-name', text: x.name() }), ' ', el('span', { class: 'banner-text' }, [x.text(), ' →'])]);
  }

  // Draw the items up now, if they are not the ones drawn already.
  function refresh() {
    const now = live();
    if (now.map((x) => x.id).join() !== items.map((x) => x.id).join()) {
      items = now;
      slides.replaceChildren(...items.map(slide));
      next.hidden = items.length < 2;
      if (items.length) show(0);
    }
    node.hidden = !items.length;
    sync();
  }

  function dismiss() {
    HUB.storage.set(KEY, [...new Set([...readDismissed(), ...items.map((x) => x.id)])].join(' '));
    hovered = focused = false;
    refresh();
    // The pressed button is gone: the focus goes on to what follows it.
    const after = document.querySelector('#home-doors a, #home-doors button');
    if (after) after.focus({ preventScroll: true });
  }

  function hold(set) {
    return (e) => { set(e); sync(); };
  }

  // In the page from its first paint, so nothing below it moves when the archive arrives.
  function build() {
    slides = el('div', { class: 'banner-items' });
    count = el('span', { class: 'num banner-count', 'aria-hidden': 'true' });
    next = el('button', { type: 'button', class: 'banner-next', 'aria-label': 'Next announcement', onclick: turn }, [count, icon(NEXT)]);
    const close = el('button', { type: 'button', class: 'icon-btn banner-close', 'aria-label': 'Close announcements', onclick: dismiss }, icon(CROSS));
    node = el('section', { class: 'home-banner', 'aria-label': 'Announcements' }, [slides, next, close]);
    node.addEventListener('pointerenter', hold((e) => { hovered = e.pointerType === 'mouse'; }));
    node.addEventListener('pointerleave', hold(() => { hovered = false; }));
    node.addEventListener('focusin', hold(() => { focused = true; }));
    node.addEventListener('focusout', hold((e) => { focused = node.contains(e.relatedTarget); }));
    refresh();
    return node;
  }

  // The home screen came on or went off: the banner turns only while it is there to read.
  function shown(on) {
    onScreen = on;
    if (!on) hovered = focused = false;
    document.removeEventListener('visibilitychange', refresh);
    if (on) document.addEventListener('visibilitychange', refresh);
    refresh();
  }

  HUB.homeBanner = Object.freeze({ ITEMS, live, build, shown, motionChanged: sync });
})();
