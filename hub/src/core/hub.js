// Boot and page switching. The hub shows one page at a time: the home screen of tiles, one view, or a page
// about the site, such as the notes on the data or the data dictionary. Opening a view builds it, mounts it and hands it the clock; leaving destroys it.
// Reports to Sentry when the loader script (hub/skeleton.mjs, config-gated) is on the page; otherwise
// window.Sentry is undefined and this is a no-op. Left outside the frozen HUB.hub object, so it stays reassignable.
HUB.reportError = function reportError(err, def) {
  if (window.Sentry) window.Sentry.captureException(err, { tags: { view: def && def.id } });
};

// A view whose archive is too thin to draw it (the invented fixture, or a contributor's own new
// archive) returns HUB.tooThin(root, why) from poster instead of a view: the page says why in one
// line, nothing is mounted, and every Try answers with the same line. It draws nothing rather than
// a chart or a fact read off too small a sample.
HUB.tooThin = function tooThin(root, why) {
  root.append(HUB.el('p', { class: 'muted too-thin', text: why }));
  return Object.freeze({ thin: why });
};

(function () {
  const { el } = HUB;
  const NAME = 'Basis for a Database';
  const OWNER = 'dommango'; // a view by the owner alone carries no credit line; the About page names every maker
  let ctx = null, ready = false;
  let where = Object.freeze({ page: 'home' });
  let open = null; // { def, section, view, inst, answer }
  let errorNode = null; // the view error boundary's own element, if one is on screen
  const nodes = {}; // home, main, about, dictionary, whatsNew, sixerCardRules
  let rings = null; // the tree rings at the top of the notes on the data

  const SHOWN_TRIES = 3; // the first three of a view's Tries show; the rest wait behind "Show all"
  const ALL = 'all'; // the phone dropdown's own "Show all" option

  // The Try buttons as a row, and the same Tries as one dropdown that takes the row's place on a phone
  // (base.css shows one or the other by width). Both run the same Try and share its one answer line.
  function tryRow(def, answer) {
    const n = def.tries.length;
    if (!n) return null;
    const all = n > SHOWN_TRIES ? `Show all ${n}` : null;
    const buttons = def.tries.map((t, i) => el('button', { type: 'button', class: 'try', 'data-try': i, hidden: i >= SHOWN_TRIES, text: t.label }));
    const pick = el('select', { class: 'try-pick', 'aria-label': 'Things to try' }, [
      el('option', { value: '', text: 'Pick one…' }),
      ...def.tries.slice(0, SHOWN_TRIES).map(tryOption),
      all && el('option', { value: ALL, text: all }),
    ]);
    return el('div', { class: 'tries' }, [
      el('div', { class: 'try-row', role: 'group', 'aria-label': 'Things to try' }, [el('span', { class: 'label', text: 'Try' }), ...buttons,
        all && el('button', { type: 'button', class: 'link try-all', text: all })]),
      el('label', { class: 'try-pick-row' }, [el('span', { class: 'label', text: 'Try' }), pick]),
      answer,
    ]);
  }

  function tryOption(t, i) {
    return el('option', { value: String(i), text: t.label });
  }

  // Bring out the rest of the open view's Tries, in the row and in the dropdown. The dropdown goes back to its
  // prompt, which now names the count: a page can't reopen a phone's picker, so it has to say there is more to pick.
  function showAllTries() {
    const { section, def } = open, pick = section.querySelector('.try-pick');
    for (const b of section.querySelectorAll('.try[hidden]')) b.hidden = false;
    section.querySelector('.try-all').remove();
    pick.replaceChildren(el('option', { value: '', text: `Pick one of ${def.tries.length}…` }), ...def.tries.map(tryOption));
  }

  // Pressing a Try button, or picking one from the phone's dropdown, asks the view to move its chart;
  // whatever it returns is the one-line answer.
  function runTry(i) {
    if (!open) return;
    HUB.visits.event('try/' + open.def.id + '/' + i);
    const said = open.view.thin || open.def.tries[i].run(open.view, ctx);
    showPicked(String(i));
    open.answer.textContent = said || '';
    HUB.clock.wake();
  }

  function showPicked(i) {
    for (const x of open.section.querySelectorAll('[data-try]')) x.setAttribute('aria-pressed', String(x.dataset.try === i));
    const pick = open.section.querySelector('.try-pick');
    if (pick) pick.value = i;
  }

  function onTryClick(e) {
    const b = e.target.closest('[data-try]');
    if (b) runTry(+b.dataset.try);
    else if (e.target.closest('.try-all')) {
      showAllTries();
      open.section.querySelector(`[data-try="${SHOWN_TRIES}"]`).focus(); // the pressed button is gone
    }
  }

  function onTryPick(e) {
    if (!e.target.matches('.try-pick') || e.target.value === '') return;
    if (e.target.value === ALL) showAllTries();
    else runTry(+e.target.value);
  }

  function build(def) {
    const body = el('div', { class: 'mod-body' });
    const answer = el('p', { class: 'try-answer', 'aria-live': 'polite' });
    const next = HUB.registry.after(def.id);
    const tries = tryRow(def, answer);
    const section = el('section', { class: 'mod', id: def.id, 'aria-labelledby': def.id + '-h' }, [
      el('header', { class: 'mod-head' }, [
        el('h1', { id: def.id + '-h', tabindex: -1, text: def.title }),
        el('p', { class: 'how' }, typeof def.how === 'function' ? def.how(ctx) : def.how),
      ]),
      tries,
      body,
      el('nav', { class: 'mod-more', 'aria-label': 'More views' }, [pageLink('home', '← Home'), pageLink(next.id, `Next: ${next.title} →`)]),
      def.by.some((n) => n !== OWNER) ? el('p', { class: 'mod-by', text: 'Made by ' + names(def.by) }) : null,
    ]);
    section.addEventListener('click', onTryClick);
    section.addEventListener('change', onTryPick);
    return { def, section, body, answer, tries };
  }

  // 'a', 'a and b', 'a, b and c'.
  function names(list) {
    return list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  }

  function pageLink(id, text) {
    return el('a', { class: 'link', href: id === 'home' ? '#' : '#' + id, text, onclick: HUB.hub.go(id) });
  }

  // A Try's answer describes the chart as the Try left it; once the reader moves the chart another way it no longer does.
  function clearTry() {
    if (!open) return;
    showPicked('');
    open.answer.textContent = '';
  }

  function close() {
    if (errorNode) { errorNode.remove(); errorNode = null; }
    if (!open) return;
    if (open.inst.destroy) open.inst.destroy();
    HUB.clock.setActive(null, null);
    HUB.tip.hide(true);
    HUB.term.close();
    HUB.fingerprintCard.close();
    HUB.preview.hide();
    open.section.remove();
    open = null;
  }

  // Shown in place of a view that threw while opening: no orphaned section or heading stays
  // behind, and the reader gets a reason plus a way out instead of a silently broken page.
  function viewError() {
    return el('section', { class: 'mod wrap' }, el('div', { class: 'status', role: 'alert' }, [
      el('p', { text: 'This view couldn’t draw.' }),
      el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px' } }, [
        el('button', { type: 'button', class: 'btn', onclick: () => location.reload() }, 'Reload'),
        el('button', { type: 'button', class: 'btn', onclick: () => HUB.feedback.open() }, 'Report it'),
      ]),
    ]));
  }

  function mountView(def, target) {
    const made = build(def);
    nodes.main.append(made.section);
    try {
      const view = def.poster(made.body, ctx, Object.freeze({ step: target.step || null }));
      const slot = made.body.querySelector('.try-slot'); // where a view keeps its Try row, if not above its body
      if (slot && made.tries) slot.replaceWith(made.tries);
      const inst = (!view.thin && def.mount(view, ctx)) || {};
      open = { ...made, view, inst };
      HUB.clock.setActive(def.id, inst);
    } catch (err) {
      made.section.remove();
      open = null;
      HUB.reportError(err, def);
      errorNode = viewError();
      nodes.main.append(errorNode);
    }
  }

  function heading() {
    if (where.page === 'view') return open ? open.section.querySelector('h1') : null;
    if (where.page === 'about') return nodes.about.querySelector('h1');
    if (where.page === 'dictionary') return nodes.dictionary.querySelector('h1');
    if (where.page === 'whats-new') return nodes.whatsNew.querySelector('h1');
    if (where.page === 'sixer-card-rules') return nodes.sixerCardRules.querySelector('h1');
    return nodes.home.querySelector('.tile');
  }

  function pageTitle() {
    if (open) return `${open.def.title} · ${NAME}`;
    if (where.page === 'about') return `About the data · ${NAME}`;
    if (where.page === 'dictionary') return `Data dictionary · ${NAME}`;
    if (where.page === 'whats-new') return `Release notes · ${NAME}`;
    if (where.page === 'sixer-card-rules') return `Sixer Card rules · ${NAME}`;
    return NAME;
  }

  // Show a page. A view already on screen stays as it is, so a night loaded from the address bar
  // does not rebuild the page around it, unless the target names one of its steps or opts.fresh asks for it built again.
  function show(target, opts = {}) {
    const same = !opts.fresh && !target.step && target.page === 'view' && open && open.def.id === target.id;
    if (!same) {
      close();
      where = Object.freeze({ page: target.page, id: target.page === 'view' ? target.id : null });
      nodes.home.hidden = where.page !== 'home';
      nodes.about.hidden = where.page !== 'about';
      nodes.dictionary.hidden = where.page !== 'dictionary';
      nodes.whatsNew.hidden = where.page !== 'whats-new';
      nodes.sixerCardRules.hidden = where.page !== 'sixer-card-rules';
      nodes.main.hidden = where.page !== 'view';
      document.body.dataset.page = where.page;
      if (where.page === 'view') mountView(HUB.registry.get(where.id), target);
      if (where.page === 'whats-new') HUB.changelog.markSeen();
      if (where.page === 'about') rings.draw();
      HUB.home.shown(where.page === 'home');
      document.title = pageTitle();
      scrollTo(0, 0);
      HUB.deck.setPage(where, open ? open.def : null);
    }
    if (opts.focus) { const h = heading(); if (h) h.focus({ preventScroll: true }); }
  }

  function about(D, derived) {
    const t = derived.totals();
    const timed = derived.timed();
    const unf = derived.unfinished(), sameRun = unf.filter((r) => r.sameRun).length;
    const unplaced = D.shows.filter((s) => s.countable && s.venue.lon == null).length;
    const noSetlist = D.shows.filter((s) => s.countable && !s.tracks.length).length;
    const diff = D.counts.rows - t.shows;
    const { Y1 } = derived.range();
    const reportsErrors = Boolean(document.querySelector('meta[name="error-reporting"]'));
    const countsVisits = Boolean(document.querySelector('meta[name="analytics"]'));
    const offersInstall = Boolean(document.querySelector('meta[name="pwa"]'));
    const groups = [
      ['Where the data comes from', [
        `The data comes from the Biscuits Internet Project, the fan archive at discobiscuits.net. We copied it on ${D.built}. The year ${Y1} is not complete. The last show in the file is on ${D.shows[D.shows.length - 1].date}.`,
        `The archive at discobiscuits.net lists ${HUB.fmt(D.counts.rows)} dates. This page counts ${HUB.fmt(t.shows)} shows. The difference is ${HUB.fmt(diff)} dates: ${HUB.fmt(D.counts.cancelled)} shows that were cancelled, ${HUB.fmt(D.counts.other)} that were not public concerts (radio and studio sessions, web streams, VIP soundchecks), one show that the archive lists two times, one show that the archive files under the wrong year, and one date that no source but the archive's own list of shows records, left out until more turns up. We treat discobiscuits.net as the source of truth and do not mix in other setlist sites, so a count on biscuithead.com or nugs.net can be a little different. ${HUB.fmt(noSetlist)} of the ${HUB.fmt(t.shows)} shows have no setlist in the archive, almost all from 1996 to 1998.`,
        'On 29 dates, the band played two shows. The page puts them in the same order as the archive. The link to the second show ends in -2.',
      ]],
      ['How the page counts', [
        HUB.GLOSSARY.reprise.text,
        `${HUB.GLOSSARY.segue.text} The figures for segues, pairs and reprises use all the setlists in the archive.`,
        `Some views shade the years by drummer: ${derived.eras().map((e) => `${e.name} ${HUB.eraDates(e)}`).join(', ')}. Each era starts on its drummer's first show, so a year with a change is split between two eras. The archive file we copied lists who played most nights, but it does not mark the eras, so these dates come from each show's own page on discobiscuits.net and from the music press. Every show, Dissect a show and Follow the Tour say who played each show, from the archive's lineup for that night, with a link to the source for each night of a change. The hatched stretches are ${derived.stretches().map((s) => `the ${s.name}, the shows from ${HUB.eraDates(s)} ${s.about}`).join(', and ')}.`,
        'One play is one show. If the band starts a song and goes back to it later in the same show, that is one play, not two.',
        'About 24 song titles are mashups, or have parentheses or slashes in them. The archive counts each of these titles as a different song. The page does the same.',
        `${HUB.GLOSSARY['bust-out'].text} ${HUB.GLOSSARY.run.text}`,
        `Sometimes the band starts a song, goes straight into another song, and does not finish the first one that night. Sometimes they play the ending on a later night. The page calls a play unfinished only if the archive at discobiscuits.net marks it unfinished. It calls a later play the finish only if the archive links it to the unfinished one and marks it as the ending only, or if a setlist note there says which night completed it. A link without both marks or a note does not count, and the page does not guess. It finds ${HUB.fmt(unf.length)} of these pairs, ${HUB.fmt(sameRun)} of them finished on a later night of the same run. Another ${HUB.fmt(derived.leftHanging().length)} plays are marked unfinished, with no finish noted.`,
        'The archive also marks how the band played a song. A play can be inverted or dyslexic, or it can be only the beginning, only the middle or only the ending of the song. Dissect a show prints these marks after the song in the setlist and in the song tooltip.',
        HUB.GLOSSARY.sandwich.text,
        'Drumz is a drum jam that a few setlists list by itself, not a song. It prints on those setlists, and the page counts it nowhere, so it is in no list of songs and no record. The Record book also leaves any other jam, a medley or a soundcheck out of its song records, because these are open playing and not a song. They are not ranked as a version of a song, a one-off or a debut, and they cannot be the song a sandwich comes back to. The Record book still counts these, but not Drumz, among the songs of a night. A night counts as a complete setlist when it has two sets or more, because the archive does not say which setlists are partial. A debut is the first setlist in the archive for that song, so the earliest debuts may not be the true first time.',
      ]],
      ['Ratings', [
        HUB.GLOSSARY['adjusted-rating'].text,
      ]],
      ['Places', [
        'The archive does not give a country for each show. For shows outside the USA and Canada, the page uses a list of 14 cities that we made by hand.',
        `Follow the Tour uses a real map. The outlines come from Natural Earth, which anyone may use for free. We looked up each city one time, when we made this file, so the page never asks a map site for anything. A show sits on its city, not on its address: two rooms in one city share a point. ${unplaced ? `${HUB.fmt(unplaced)} shows are in towns we could not find. The map leaves them off, and the view says how many.` : 'Every show could be placed.'}`,
        'The coordinates come from GeoNames (geonames.org) and are used under the CC BY 4.0 licence.',
      ]],
      ['Recordings and track lengths', [
        'The Listen links open relisten.net or archive.org in a new tab.',
        `The track lengths are the archive's own: discobiscuits.net lists how long most songs ran, and the page takes those first. Where it lists no length for a song, the page uses the length of that song on the night's recording on relisten.net, and says so next to the length: ${HUB.fmt(timed.relisten)} songs have a length from relisten.net. We read the relisten.net lengths one time, when we made this file, and we matched each track to the setlist by its title. ${HUB.fmt(timed.tracks)} of ${HUB.fmt(t.tracks)} songs, on ${HUB.fmt(timed.shows)} shows, have a length. The other songs show no length, because the page does not guess. You can still play the recording of any night relisten.net has.`,
        'Dissect a show says whether the tapes of a night on the Live Music Archive (archive.org) are soundboard, audience or a matrix of both, and who taped them. We read this one time, when we made this file, from the source each taper lists. A tape is a soundboard only if its chain starts at the board: audience mics that sat next to the board still make an audience tape. The notes of the tapers and the reviews stay on archive.org, one link away.',
        `The page does not get data from relisten.net or archive.org until you ${HUB.press().toLowerCase()} Hear the tape, Play this night on the home screen, or Play or Continue on the player at the foot of the page; play Follow the Tour; ${HUB.press().toLowerCase()} the sound button or Play, with sound in Bisco Cracked, or make its video; ${HUB.press().toLowerCase()} Watch the story, The 1-minute cut or the film’s Sound button in Top songs over the years; or open Call the Jam or one of its past jams, which gets the day’s clip ready but plays nothing until you press play or a length, and streams on once you have named the song or lost it. Then it gets the recording for that show from api.relisten.net and plays the mp3 file from archive.org. If it cannot connect to one of these sites, it tells you and gives you a link to the show on relisten.net.`,
        'The player keeps playing while you look at other pages. It remembers where you stopped in this browser only, so your next visit can offer Continue; close that and the place is forgotten. It never starts by itself, and what you play is not sent anywhere.',
      ]],
      ['Call the Jam', [
        'The page counts how far games of Call the Jam get each day: how many browsers opened it, heard a clip, named a song, got to the night, picked a night and finished. Each step adds one to that day’s number on this site’s own server, once a day from one browser. The server keeps no name, player key or address with it, and nothing that ties one step to another.',
        'So that no step is counted twice, this browser remembers which steps it has already sent for each day still being played. That list never leaves it.',
        'Past jams are played for fun. No step of one is counted, and how it went is kept in this browser only, apart from the games that count.',
        'Move your games puts your games, your board name and your player key in a link, after the #, the part of an address a browser never sends to a site. Nothing about the move is sent to this site’s server. The page takes them out of the address as soon as the link is opened, but the browser may still keep the link in its own history; the code, pasted in, leaves nothing there. Anyone who has either can play as you.',
      ]],
      ['Visits and errors', [
        ...(reportsErrors ? ['Errors in the page are reported to Sentry, with IP storage turned off. No personal data is sent.'] : []),
        ...(countsVisits ? [
          'The page counts a visit to each view, a Try button and a press of Hear the tape, Play this night or Play the tour. It counts no show date, year, song or anything you mark, and it sets no cookie.',
          'Your marked shows (Bisco Cracked) still never leave this browser.',
          ...(offersInstall ? ['It also counts whether you are running the page installed from your Home Screen, and whether the add-to-Home-Screen hint is shown, dismissed or used.'] : []),
        ] : []),
      ]],
    ];
    return el('section', { class: 'about wrap', id: 'about', 'aria-labelledby': 'about-h', hidden: true }, [
      el('h1', { id: 'about-h', tabindex: -1, text: 'About the data' }),
      el('p', { class: 'about-credit' }, [
        el('a', { class: 'link', href: 'https://discobiscuits.net', target: '_blank', rel: 'noopener', text: 'Setlist data from the Biscuits Internet Project (discobiscuits.net)' }),
        '. Every show, setlist and segue on this page comes from their archive, which fans build and keep. Thank you.',
      ]),
      el('p', { class: 'about-disclaimer', text: 'Unofficial fan project, not affiliated with the Disco Biscuits. Band names and marks belong to their owners.' }),
      el('p', { class: 'about-contributors', text: `Views made by ${names(HUB.registry.contributors())}.` }),
      rings.node,
      el('div', { class: 'about-groups' }, groups.filter(([, notes]) => notes.length).map(([name, notes]) => el('section', { class: 'about-group' }, [
        el('h2', { class: 'label', text: name }),
        el('ul', {}, notes.map((x) => el('li', { text: x }))),
      ]))),
      el('p', { class: 'about-end' }, pageLink('home', '← Home')),
    ]);
  }

  // The skip link is in the shell so it works before the archive loads; it lands on the page's own content.
  function wireSkip() {
    const skip = document.querySelector('.skip');
    if (skip) skip.addEventListener('click', (e) => { e.preventDefault(); const h = heading(); if (h) h.focus(); });
  }

  // The footer's links to the site's own pages are static markup in the shell, like the skip link.
  function wireFooter() {
    for (const id of ['whats-new', 'dictionary']) {
      const link = document.querySelector(`.${id}-link`);
      if (link) link.addEventListener('click', HUB.hub.go(id));
    }
  }

  async function start() {
    HUB.tip.mount();
    HUB.mark.favicon();
    nodes.main = document.getElementById('main');
    nodes.home = document.getElementById('top');
    HUB.home.shell(nodes.home);
    HUB.deck.shell();
    let D;
    try {
      D = await HUB.data.load('data.json');
    } catch (e) {
      HUB.home.failure(nodes.home, e);
      window.__hub.ready = true;
      return;
    }
    const derived = HUB.makeDerived(D);
    ctx = Object.freeze({ data: D, derived, store: HUB.store, tip: HUB.tip, clock: HUB.clock, motion: HUB.motion,
      env: HUB.env, palette: HUB.palette() });
    HUB.store.set({ show: HUB.defaultNight.pick(derived).i }, 'init');
    HUB.feedback.setContext(ctx);
    HUB.deck.build(ctx);
    HUB.player.init(ctx);
    HUB.playerBar.build(ctx);
    HUB.home.fill(nodes.home, ctx);
    rings = HUB.treeRings.figure(ctx);
    nodes.about = about(D, derived);
    nodes.main.after(nodes.about);
    nodes.whatsNew = HUB.changelog.page();
    nodes.dictionary = HUB.dictionary.page(ctx);
    nodes.about.after(nodes.dictionary);
    nodes.dictionary.after(nodes.whatsNew);
    nodes.sixerCardRules = HUB.sixerCardRules.page(ctx);
    nodes.whatsNew.after(nodes.sixerCardRules);
    wireSkip();
    wireFooter();
    addEventListener('resize', HUB.debounce(() => {
      if (where.page === 'home') HUB.home.resize();
      else if (where.page === 'about') rings.draw();
      else if (open && open.inst.resize) open.inst.resize();
    }, 200));
    HUB.router.start(ctx);
    HUB.attract.start();
    ready = true;
    window.__hub.ready = true;
  }

  HUB.hub = Object.freeze({
    instance(id) { return open && open.def.id === id ? open.inst : null; },
    view(id) { return open && open.def.id === id ? open.view : null; },
    where: () => where,
    show,
    // Go to a view, the home screen ('home'), the notes on the data ('about'), the data dictionary
    // ('dictionary'), the release notes
    // ('whats-new') or the Sixer Card rules ('sixer-card-rules'), adding a history entry.
    // Navigation the reader asked for by name passes focus: true, so the keyboard and a screen
    // reader land where the page did.
    open(id, opts = {}) {
      const PAGES = new Set(['home', 'about', 'dictionary', 'whats-new', 'sixer-card-rules']);
      const target = PAGES.has(id) ? { page: id } : { page: 'view', id };
      if (target.page === 'view' && !HUB.registry.get(id)) return;
      show(target, opts);
      HUB.router.push(target);
    },
    // A click handler for a link to a page. A modified or middle click is left to the browser, so it can open a new tab.
    go(id) {
      return (e) => {
        if (!ready || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        HUB.hub.open(id, { focus: true });
      };
    },
    // Build the view on screen again at the same address, on one of its steps or at its start: how a view that
    // moves between steps (Bisco Cracked, from the reader's shows to the story and back) starts each one cleanly.
    reopen(step = null) {
      if (where.page === 'view') show({ page: 'view', id: where.id, step }, { fresh: true, focus: true });
    },
    clearTry,
    // Open one night in Dissect a show, with the playhead on song `cursor`. A night with no setlist has nothing to draw.
    openShow(i, named = -1) {
      if (!ctx.data.shows[i] || !ctx.data.shows[i].tracks.length) return;
      HUB.store.set({ show: i, cursor: Math.max(0, named), named }, 'open');
      this.open('one-show', { focus: true });
    },
    motionChanged() {
      HUB.home.motionChanged();
      if (open && open.inst.update) open.inst.update(HUB.store.get(), ['motion']);
      HUB.clock.wake();
    },
  });

  window.__hub = {
    ready: false,
    state: () => HUB.store.get(),
    loops: () => HUB.clock.loops(),
    mounted: () => (open ? [open.def.id] : []),
    active: () => (open ? open.def.id : null),
    page: () => where.page,
    open: (id) => HUB.hub.open(id),
    frameAvg: () => HUB.clock.frameAvg(),
    view: (id) => (open && open.def.id === id ? open.view : null),
    ctx: () => ctx,
    attract: () => HUB.attract.running(),
    quality: () => HUB.clock.quality(),
    strip: () => HUB.home.strip(),
    renderAt(id, t) { if (open && open.def.id === id && open.inst.frame) open.inst.frame(t); },
    isReady: () => ready,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
