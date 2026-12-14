// Sixer Card rules: its own address (#sixer-card-rules), linked from the Sixer Card view, for the fan
// who wants the long version of how to play, how it scores, and where its points come from. Not a
// tile: hub.js wires it in next to About the data and What's new, the page's other address-only pages.
(function () {
  const { el } = HUB;

  function group(name, items) {
    return el('section', { class: 'about-group' }, [el('h2', { class: 'label', text: name }), el('ul', {}, items.map((x) => el('li', { text: x })))]);
  }

  function page(ctx) {
    const S = HUB.sixer, { RUN, PICKS, CALL_POINTS, BUSTOUT_GAP } = S, { window } = S.prices(ctx);
    const [staple, regular, rare, bustout] = S.TIERS, pct = (t) => `${Math.round(t.min * 100)}%`;
    return el('section', { class: 'about wrap', id: 'sixer-card-rules', 'aria-labelledby': 'sixer-card-rules-h', hidden: true }, [
      el('h1', { id: 'sixer-card-rules-h', tabindex: -1, text: 'Sixer Card rules' }),
      el('div', { class: 'about-groups' }, [
        group('How to play', [
          `Pick ${PICKS} songs from the list before cards lock, worth their points if the band plays them on any of the six Ardmore nights.`,
          `Call the first song of Night 1 and the last song of Night 6 (the end of the encore): ${CALL_POINTS} points each. They can be any song, not only one of your ${PICKS}.`,
          'Guess how many segues happen across the six nights. The closest guess breaks a tie on the board.',
          `Give your card a name, save it, and share it as a picture once it’s saved. Cards lock at ${RUN.lockWords} and can’t be changed after.`,
        ]),
        group('How it scores', [
          'Each of your songs earns its points if it is played on any of the six nights.',
          `The first song of Night 1 and the last song of Night 6 (the end of the encore) are worth ${CALL_POINTS} points each. They can be any song, not only one of your ${PICKS}.`,
          'The closest segue guess breaks a tie.',
        ]),
        group('Where the points come from', [
          `A song’s points aren’t picked by hand: they come from the real archive, how often the band’s actually played it in the last ${window} setlists before Night 1.`,
          `A song played in ${pct(staple)} or more of those setlists is worth ${staple.points} point, ${pct(regular)} or more is worth ${regular.points}, and less often than that is worth ${rare.points}. One that hasn’t been played in ${BUSTOUT_GAP} setlists or more is worth ${bustout.points}.`,
          'Once the lock passes and Night 1 begins, those points are set for the whole run: nothing that happens over the six nights themselves changes what any song is worth.',
        ]),
      ]),
      el('p', { class: 'about-end' }, el('a', { class: 'link', href: '#sixer-card', text: '← Sixer Card', onclick: HUB.hub.go('sixer-card') })),
    ]);
  }

  HUB.sixerCardRules = Object.freeze({ page });
})();
