// One jargon glossary, used by every in-context term button, by the About page's own notes and by the
// data dictionary (core/dictionary.js), so they can never drift apart.
(function () {
  const { el } = HUB;

  const GLOSSARY = {
    segue: { label: 'segue', text: 'A segue is when the band goes from one song into the next song with no stop. Both songs must be in the same set. A setlist shows it as >.' },
    reprise: { label: 'reprise', text: 'A reprise is a song that came back later the same night. Usually the band started it, played other songs, and then went back to complete it. Its title is in the setlist two times, and each time it comes back is one reprise.' },
    sandwich: { label: 'sandwich', text: 'A sandwich is a song, then one other song, then the same song again. Every step must be a segue, and all of it must be in one set. The Record book counts sandwiches in this way. Its board of the biggest ones is wider: there a song may come back after several songs, as long as the segues never stop.' },
    'bust-out': { label: 'bust-out', text: 'A bust-out is a song that the band had not played for 100 setlists or more.' },
    run: { label: 'run', text: 'A run is two or more shows at the same venue, with no more than one day between them. The archive does not give names to runs, so the page shows each run by its venue and its dates.' },
    'adjusted-rating': { label: 'adjusted rating', text: 'Ratings are votes from fans. Some years have very few votes: 1995 has 2 votes and 1996 has 23. The colours use the archive’s adjusted rating, which moves a show with few votes nearer to the average. The tooltips show the real average and the number of votes.' },
  };
  HUB.GLOSSARY = Object.freeze(GLOSSARY);

  // One shared popover, like the shared tooltip: cheaper than one per button, and only one is
  // ever open at a time.
  let pop = null, openBtn = null;

  function ensure() {
    if (pop) return pop;
    pop = el('div', { class: 'term-pop', role: 'dialog', tabindex: '-1' });
    document.body.append(pop);
    addEventListener('scroll', close, { passive: true });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !pop.classList.contains('on')) return;
      const btn = openBtn;
      close();
      if (btn && btn.isConnected) btn.focus();
    });
    document.addEventListener('pointerdown', (e) => {
      if (pop.classList.contains('on') && !e.target.closest('.term-pop') && !e.target.closest('.term')) close();
    });
    return pop;
  }

  function place(btn) {
    const b = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    let left = b.left, top = b.bottom + 8;
    if (left + w > innerWidth - 8) left = innerWidth - 8 - w;
    if (top + h > innerHeight - 8) top = b.top - h - 8;
    pop.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
  }

  function close() {
    if (!pop) return;
    pop.classList.remove('on');
    if (openBtn) openBtn.setAttribute('aria-expanded', 'false');
    openBtn = null;
  }

  function open(btn, def) {
    ensure();
    if (openBtn && openBtn !== btn) openBtn.setAttribute('aria-expanded', 'false');
    pop.replaceChildren(el('div', { class: 'label', text: def.label }), el('p', { text: def.text }));
    pop.setAttribute('aria-label', def.label);
    pop.classList.add('on');
    openBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    place(btn);
  }

  // A dotted-underline button naming a term; click, tap or Enter opens its definition in a
  // small popover, Esc closes it. The About page renders its own notes from the same `GLOSSARY`
  // map, never a paraphrase of it.
  HUB.term = function term(key) {
    const def = GLOSSARY[key];
    if (!def) throw new Error(`Unknown glossary term: ${key}`);
    const btn = el('button', { type: 'button', class: 'term', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', text: def.label });
    btn.addEventListener('click', () => (openBtn === btn ? close() : open(btn, def)));
    return btn;
  };
  HUB.term.close = close;
})();
