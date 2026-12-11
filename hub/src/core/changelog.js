// Release notes, hand-written in fans' words in the repo's CHANGELOG.md and inlined here at
// build. The newest date, compared against long-segue:seen, drives the dot on the "What's new"
// link; opening the page writes the newest date back so the dot clears.
(function () {
  const { el } = HUB;
  const ENTRIES = /*@CHANGELOG*/[];

  function page() {
    return el('section', { class: 'about wrap', id: 'whats-new', 'aria-labelledby': 'whats-new-h', hidden: true }, [
      el('h1', { id: 'whats-new-h', tabindex: -1, text: "What's new" }),
      el('div', { class: 'about-groups' }, ENTRIES.map((entry) => el('section', { class: 'about-group' }, [
        el('h2', { class: 'label', text: entry.date }),
        el('ul', {}, entry.items.map((x) => el('li', { text: x }))),
      ]))),
      el('p', { class: 'about-end' }, el('a', { class: 'link', href: '#', text: '← All views', onclick: HUB.hub.go('home') })),
    ]);
  }

  function hasUnseen() {
    return !!ENTRIES.length && HUB.storage.get('seen') !== ENTRIES[0].date;
  }

  function markSeen() {
    if (ENTRIES.length) HUB.storage.set('seen', ENTRIES[0].date);
  }

  HUB.changelog = Object.freeze({ page, hasUnseen, markSeen });
})();
