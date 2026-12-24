// The top bar: the way home and the Menu of every view on the left, Release notes, the notes on the data, the data dictionary and
// the Motion control on the right. Inside a view the bar also names it, so the reader always knows where they are.
(function () {
  const { el } = HUB;
  let back, jump, here, motionBtn, searchSlot, whatsNewDot;

  const motionLabel = () => `Motion: ${HUB.env.reducedMotion ? 'off' : 'on'}`;

  function motionButton() {
    motionBtn = el('button', { type: 'button', class: 'motion-btn', 'aria-pressed': String(!HUB.env.reducedMotion),
      onclick: () => {
        HUB.motion.setMotion(HUB.env.reducedMotion);
        motionBtn.setAttribute('aria-pressed', String(!HUB.env.reducedMotion));
        motionBtn.textContent = motionLabel();
        HUB.hub.motionChanged();
      } }, motionLabel());
    return motionBtn;
  }

  // A disabled stand-in for the search field, shaped exactly like the real one, so swapping
  // it in once the archive is in moves nothing else in the bar.
  function disabledSearch() {
    const toggle = el('button', { type: 'button', class: 'search-toggle', 'aria-label': 'Search', disabled: true }, HUB.icon('search', 18));
    const input = el('input', { type: 'text', class: 'search-input', disabled: true, placeholder: 'Search shows, songs, venues…',
      'aria-label': 'Search shows, songs, venues and cities' });
    const field = el('div', { class: 'search-field' }, input);
    return el('div', { class: 'search', role: 'search' }, [toggle, field]);
  }

  // Built once, before the archive loads, so the top bar never arrives late and nothing below it shifts.
  function shell() {
    back = el('a', { class: 'deck-back', href: '#', hidden: true, onclick: HUB.hub.go('home') }, el('span', {}, ['←', el('span', { class: 'back-word', text: ' Home' })]));
    jump = HUB.jumpMenu.make();
    here = el('span', { class: 'deck-here', 'aria-hidden': 'true' });
    searchSlot = disabledSearch();
    whatsNewDot = el('span', { class: 'dot', 'aria-hidden': 'true', hidden: true });
    // The narrow bar shows the icon over the one word "Notes" (deck.css); a screen reader is told the whole name at any width.
    const whatsNew = el('a', { class: 'deck-whats-new', href: '#whats-new', onclick: HUB.hub.go('whats-new') }, [HUB.icon('notes', 18),
      el('span', { class: 'wn-label', text: 'Release notes' }), el('span', { class: 'wn-short', 'aria-hidden': 'true', text: 'Notes' }), whatsNewDot]);
    const deck = el('header', { class: 'deck' }, el('div', { class: 'deck-in' }, [
      el('nav', { class: 'deck-left', 'aria-label': 'Site' }, [
        el('a', { class: 'wordmark', href: '#', 'aria-label': 'Basis for a Database, home', onclick: HUB.hub.go('home') },
          [HUB.mark.make(22, null).root, el('span', { text: 'Basis for a Database' })]),
        back, jump.node, here]),
      el('div', { class: 'deck-right' }, [searchSlot, whatsNew,
        el('a', { class: 'deck-about', href: '#about', onclick: HUB.hub.go('about') }, el('span', {}, ['About', el('span', { class: 'about-rest', text: ' the data' })])),
        el('a', { class: 'deck-dictionary', href: '#dictionary', onclick: HUB.hub.go('dictionary') }, 'Dictionary'), motionButton()]),
    ]));
    // The shell reserves the bar's height with a static spacer; swapping it for the real
    // bar here moves nothing below it.
    document.getElementById('deck-spacer').replaceWith(deck);
  }

  // Called once the archive is in: swaps the disabled search box for the working one.
  function build(ctx) {
    searchSlot.replaceWith(HUB.search.build(ctx));
  }

  // Called by the hub whenever the page changes.
  function setPage(where, def) {
    back.hidden = where.page === 'home';
    jump.setPage(where);
    here.textContent = def ? def.title : where.page === 'about' ? 'About the data' : where.page === 'dictionary' ? 'Data dictionary' : where.page === 'whats-new' ? 'Release notes'
      : where.page === 'sixer-card-rules' ? 'Sixer Card rules' : '';
    whatsNewDot.hidden = !HUB.changelog.hasUnseen();
  }

  HUB.deck = Object.freeze({ shell, build, setPage });
})();
