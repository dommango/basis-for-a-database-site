// Bisco Cracked's card frame: one skeleton for every card, six rows top to bottom (the strip, the
// name and the song under it, the big figure, the drawing, the facts, the foot), all sized in u. The foot
// row is kept empty until the sound ship puts the tape line there. The fan's colour, the cards' names
// (plain words first, each card's song title kept small under them) and which cards the story holds live here too.
(function () {
  const { el, fmt, clamp } = HUB;
  const { h, t, fitWords } = HUB.crackedParts;
  const { paint, span } = HUB.crackedDraw;
  // A card's own clock, in ms from the moment it is put on the stage: nothing builds for LEAD (the hand-off is
  // still landing), the drawing builds for the card's own `build`, the fact lines rise over LINES, and it holds
  // for as long as its words take to read.
  const LEAD = 250, LINES = 500, RISE = 250, STAGGER = 125, COUNT = 500, SETTLED = 1500;
  const HOLD_MIN = 3000, HOLD_MAX = 6000, PER_WORD = 180;
  const round250 = (ms) => Math.ceil(ms / 250) * 250;
  const FACES = { ...HUB.crackedFacesEarly, ...HUB.crackedFacesLate, ...HUB.crackedFacesShare };
  const SHORT = 660;   // a card under this many u tall is short: its longest lists are cut to fit
  const SETS = Object.freeze(['Set I', 'Set II', 'Encore']);
  const SET_OF = Object.freeze({ nights: 0, first: 0, hours: 0, songs: 0, segues: 1, bustOuts: 1, versions: 1, drums: 1, rarest: 1,
    where: 2, whale: 2, missed: 2, card: 2 });
  // What each card shows, in plain words: its headline. The songs card's depends on whether a song follows the fan.
  const PLAIN = Object.freeze({ nights: 'Your nights', first: 'Your first show', hours: 'Hours in the room', segues: 'Segues you heard',
    bustOuts: 'Songs brought back', versions: 'Songs turned around', drums: 'Who was on drums', rarest: 'Your rarest night',
    where: 'Where you saw them', whale: 'Your white whale', missed: 'The night you missed' });
  // The Biscuits song each card is named for (HUB.crackedFacts.TUNES) is kept small under the headline. It names
  // the card, not what plays under it: the soundtrack does that, and the tape line in the foot says which song.
  // The last card is the one whose song title says it best, so it keeps Photograph as its headline and its plain
  // words go under. A song fans call by a shorter name goes by that name here.
  const SAID = Object.freeze({ 'Little Shimmy in a Conga Line': 'Conga Line' });
  const NOTE = '\u266A ';

  // The cards this story tells, in order: the cards that exist for this fan, ending on the Photograph.
  const shown = (F) => HUB.crackedFacts.CARDS.filter((id) => F.cards[id] && FACES[id]);

  function songOf(id, c) {
    if (id === 'hours' && Math.round(c.hours.days) >= 2) return `Basis for ${Math.round(c.hours.days)} Days`;
    if (id === 'songs') return c.songs.follows ? 'Shadow' : 'Sound One';
    const title = HUB.crackedFacts.TUNES[id];
    return SAID[title] || title;
  }

  // A card's headline: what it shows, in plain words.
  function nameOf(id, c) {
    if (id === 'card') return 'Photograph';
    if (id === 'songs') return c.songs.follows ? 'It follows you' : 'Your top song';
    return PLAIN[id];
  }

  // The line under the headline: the card's song, marked as one.
  const plainOf = (id, c) => (id === 'card' ? 'Your card' : NOTE + songOf(id, c));

  // The fan's colour: the drummer era most of their nights fall in (a tie goes to the later era),
  // in the colour every fingerprint already gives it. The guest drummers' grey gives way to amber.
  function colourOf(F, P) {
    const top = [...F.cards.card.eras].sort((a, b) => b.n - a.n || b.k - a.k)[0];
    const c = top ? HUB.fingerprintGlyph.eraColour(P, top.k) : P.return;
    return { colour: c === P.ground ? P.return : c, who: top ? top.who : null };
  }

  // The progress strip: the story drawn as a setlist on tape. A set's cards join; a set break is a gap,
  // and each set takes its share of the width by its count of cards.
  function strip(ids, id) {
    const at = ids.indexOf(id), bySet = [0, 1, 2].map((s) => ids.filter((x) => SET_OF[x] === s)).filter((s) => s.length);
    return h('div', 'ck-strip', bySet.map((set) => el('span', { style: { flexGrow: set.length } },
      set.map((x) => { const i = ids.indexOf(x); return el('i', { class: i < at ? 'done' : i === at ? 'now' : null }); }))));
  }

  // One card. o: { u (px per u), height (px), you (the fan's colour), ids (the story's cards) }.
  // The drawing takes whatever height the card has left, so draw() runs once the card is on the page.
  function build(k, F, id, o) {
    const c = F.cards, made = FACES[id](k, c, F, o.you), at = o.ids.indexOf(id);
    const art = h('div', 'ck-art');
    const root = el('article', { class: o.height / o.u < SHORT ? 'ck-card short' : 'ck-card', 'data-card': id, 'data-set': SET_OF[id] }, [
      h('header', 'ck-chrome', [strip(o.ids, id), h('div', 'ck-where', [t('span', '', `${SETS[SET_OF[id]]} · ${at + 1} of ${o.ids.length}`)])]),
      h('div', 'ck-name', [t('h2', '', nameOf(id, c)), t('p', '', plainOf(id, c))]),
      made.figure, art, h('div', 'ck-lines', made.lines), h('footer', 'ck-foot')]);
    root.style.setProperty('--you', o.you);
    root.style.setProperty('--u', o.u + 'px');
    root.style.height = o.height + 'px';
    const px = o.u * Math.min(2, window.devicePixelRatio || 1);
    const B0 = made.build || 0, big = made.count ? root.querySelector('.ck-figure .ck-n') : null;
    // A drawing that a hand-off carried in whole has nothing left to build: the lines come straight after it lands.
    let B = B0;
    const buildFor = (held) => { const cs = [...art.querySelectorAll('canvas')]; return held && cs.length && cs.every((c) => c.dataset.carry === held) ? 0 : B0; };
    const rows = () => [...root.querySelector('.ck-lines').children];
    const now = root.querySelector('.ck-strip i.now');

    // The words a reader has to take in: the drawing's own labels and the fact lines, less the fine print and the controls.
    function words() {
      const skip = '.ck-fine, .ck-chips, .ck-btns, .ck-said';
      return [art, ...rows().filter((n) => !n.matches(skip))].reduce((a, n) => a + (n.textContent.trim().match(/\S+/g) || []).length, 0);
    }

    // The card as it stands ct ms into its own clock; ct null is the card at rest, whole. `held` is the
    // piece a hand-off carried in: it is whole from the start and the rest builds round it.
    // Once everything has landed nothing is touched again until the clock is moved: a held card costs no drawing.
    let stood = NaN;
    function stand(ct, held) {
      if (ct != null && buildFor(held) !== B) { B = buildFor(held); stood = NaN; }
      const rest = ct == null, tick = rest ? -1 : Math.min(ct, LEAD + B + SETTLED);
      if (tick === stood) return;
      stood = tick;
      const p = rest || !B ? 1 : clamp((ct - LEAD) / B, 0, 1);
      for (const c of art.querySelectorAll('canvas')) paint(c, rest || (held && c.dataset.carry === held) ? 1 : p);
      for (const n of art.querySelectorAll('[data-in]')) { const [a, b] = n.dataset.in.split(',').map(Number); n.style.opacity = rest ? '' : span(p, a, b); }
      if (big) big.textContent = made.count(p);
      for (const b of root.querySelectorAll('.ck-figure [data-n]')) b.textContent = fmt(Math.round(+b.dataset.n * HUB.motion.easeOut(p)));
      rows().forEach((row, i) => {
        const from = LEAD + Math.max(0, B - RISE) + i * STAGGER, q = rest ? 1 : clamp((ct - from) / RISE, 0, 1), e = HUB.motion.easeOut(q);
        row.style.opacity = rest ? '' : e;
        row.style.transform = rest || q >= 1 ? '' : `translateY(calc(var(--u) * ${(6 * (1 - e)).toFixed(2)}))`;
        const c = rest ? 1 : HUB.motion.easeOut(clamp((ct - from) / COUNT, 0, 1));
        for (const b of row.querySelectorAll('[data-n]')) b.textContent = fmt(Math.round(+b.dataset.n * c));
        for (const bar of row.querySelectorAll('[data-grow]')) bar.style.transform = rest || c >= 1 ? '' : `scaleX(${c.toFixed(3)})`;
      });
    }

    return Object.freeze({
      root,
      id,
      // A drawing may set a fact line's words (the bust-outs card's "And N more"), which can move the rows: draw again once if so.
      draw() {
        fitWords(root);
        for (let pass = 0, hh = -1; pass < 2 && Math.abs(art.clientHeight / o.u - hh) > 0.5; pass++) {
          hh = art.clientHeight / o.u;
          art.replaceChildren(...made.art(342, hh, px).flat());
        }
        stood = NaN;
      },
      at: stand,
      // How far the card's own segment of the strip has filled, 0 to 1; null leaves it whole (at rest, calm, the Photograph).
      fill(part) {
        if (!now) return;
        if (part == null) now.style.removeProperty('--p'); else now.style.setProperty('--p', clamp(part, 0, 1).toFixed(4));
      },
      // How long the card stays up, in ms; the last card stays until the reader leaves it.
      dwell(held) { return id === 'card' ? Infinity : LEAD + buildFor(held) + LINES + clamp(round250(words() * PER_WORD), HOLD_MIN, HOLD_MAX); },
      // landed: the point on the card's clock by which everything has arrived.
      parts: (held) => Object.freeze({ lead: LEAD, build: buildFor(held), lines: LINES, landed: LEAD + buildFor(held) + SETTLED }),
    });
  }

  HUB.crackedCards = Object.freeze({ SETS, SET_OF, FACES, shown, nameOf, plainOf, colourOf, build, strip });
})();
