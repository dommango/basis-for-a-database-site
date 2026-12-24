// Release notes, hand-written in fans' words in the repo's CHANGELOG.md and inlined here at
// build. The newest day and how many notes it holds, compared against long-segue:seen, drive the dot
// on the "Release notes" link, so a note added later the same day lights it again; opening the page
// writes both back so the dot clears.
(function () {
  const { el } = HUB;
  const ENTRIES = /*@CHANGELOG*/[];

  function page() {
    return el('section', { class: 'about wrap', id: 'whats-new', 'aria-labelledby': 'whats-new-h', hidden: true }, [
      el('h1', { id: 'whats-new-h', tabindex: -1, text: 'Release notes' }),
      el('div', { class: 'about-groups' }, ENTRIES.map((entry) => el('section', { class: 'about-group' }, [
        el('h2', { class: 'label', text: entry.date }),
        el('ul', {}, entry.items.map((x) => el('li', { text: x }))),
      ]))),
      el('p', { class: 'about-end' }, el('a', { class: 'link', href: '#', text: '← Home', onclick: HUB.hub.go('home') })),
    ]);
  }

  // The newest day with its count of notes: "2026-12-24 10". A browser that kept only the day, as this page once
  // wrote it, reads as not having seen that day's later notes.
  const newest = () => `${ENTRIES[0].date} ${ENTRIES[0].items.length}`;

  function hasUnseen() {
    return !!ENTRIES.length && HUB.storage.get('seen') !== newest();
  }

  function markSeen() {
    if (ENTRIES.length) HUB.storage.set('seen', newest());
  }

  HUB.changelog = Object.freeze({ page, hasUnseen, markSeen });
})();
