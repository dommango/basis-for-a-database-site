// Bisco Cracked's small parts of a card: the stat row, a fact line, fine print, an eyebrow, a chain
// of titles, the two bars, and the big figure, each in the type the F1 spec sets for it (sizes in u).
(function () {
  const { el, fmt } = HUB;

  const h = (tag, cls, kids) => el(tag, cls ? { class: cls } : {}, kids);
  const t = (tag, cls, text) => el(tag, { class: cls, text });
  const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : (many || one + 's')}`;
  const word = (n, one, many) => (n === 1 ? one : (many || one + 's'));
  // 6 -> ['6', 'th']: the number and its suffix, which the figure sets raised and small.
  const nth = (n) => { const v = n % 100, s = ['th', 'st', 'nd', 'rd']; return [fmt(n), s[(v - 20) % 10] || s[v] || s[0]]; };
  const place = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');

  const stats = (rows, cls) => h('div', 'ck-stats' + (cls ? ' ' + cls : ''),
    rows.map(([n, lab]) => h('div', '', [el('b', { 'data-n': typeof n === 'number' ? n : null, text: typeof n === 'number' ? fmt(n) : n }), t('span', '', lab)])));
  const line = (...kids) => h('p', 'ck-line', kids);
  const fine = (text) => t('p', 'ck-fine', text);
  const eyebrow = (text) => t('p', 'ck-eyebrow', text);
  const num = (text) => t('b', 'ck-num', text);
  const chain = (titles, sep) => h('p', 'ck-chain', titles.flatMap((x, i) => [t('span', '', x), i < titles.length - 1 ? t('i', '', sep) : null]));
  // Bars at their share of the longest; the fan's own bar is the piece that carries into the next card.
  const bars = (rows, max) => h('div', 'ck-bars', rows.map(([label, n, mine]) => h('div', 'ck-bar' + (mine ? ' mine' : ''), [
    t('span', '', label),
    el('i', { 'data-carry': mine ? 'take-bar' : null, 'data-grow': '', style: { width: Math.max(3, (n / max) * 100) + '%' } }),
  ])));

  // The figure's size by the printed string's length, comma included: 96u up to 3 characters, 72u to 5, 56u past.
  const sizeOf = (s) => (s.length <= 3 ? 'xl' : s.length <= 5 ? 'l' : 'm');

  // The big figure: a number, an ordinal ([number, suffix]), or a word fitted to the card.
  function figure(kind, text, unit, sub) {
    const big = kind === 'word' ? t('b', 'ck-word', text)
      : kind === 'nth' ? h('b', 'ck-n ' + sizeOf(text[0] + text[1]), [text[0], t('sup', '', text[1])])
        : t('b', 'ck-n ' + sizeOf(text), text);
    return h('div', 'ck-figure', [big, unit ? t('span', 'ck-unit', unit) : null, sub ? t('span', 'ck-sub', sub) : null]);
  }

  // A word figure starts at 40u and a card's name at 26u; each steps down 2u at a time until no single
  // word overflows the card, to a floor of 20u and 18u.
  function fitWords(root) {
    for (const b of root.querySelectorAll('.ck-word, .ck-name h2')) {
      const word = b.classList.contains('ck-word'), max = word ? 40 : 26, min = word ? 20 : 18;
      let size = max;
      b.style.fontSize = `calc(var(--u) * ${size})`;
      while (size > min && b.scrollWidth > b.clientWidth + 0.5) {
        size -= 2;
        b.style.fontSize = `calc(var(--u) * ${size})`;
      }
    }
  }

  HUB.crackedParts = Object.freeze({ h, t, plural, word, nth, place, stats, line, fine, eyebrow, num, chain, bars, figure, fitWords });
})();
