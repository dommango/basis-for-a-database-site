// The mark: a disc a channel passes through, stepping sideways without stopping. It appears in the top bar,
// as the favicon, and as the field Bisco Cracked packs every show into. Always --text on --surface; the channel stays empty.
// Geometry is the design canvas's redraw; swap in the original vector master when it is available.
(function () {
  const { svg, el } = HUB;
  const VIEW = '493 118 514 514';
  // The disc is radius 255 about (750, 375); each piece is clipped to it.
  const PIECES = Object.freeze([
    { d: 'M 0 0 H 665 V 375 A 85 85 0 0 0 750 460 V 760 H 0 Z', part: [-90, 31.5] },
    { d: 'M 722 0 H 1100 V 292 H 750 Q 722 292 722 300 Z', part: [90, -31.5] },
    { d: 'M 829 347 H 1100 V 760 H 833 V 375 Q 833 355 829 347 Z', part: [90, 31.5] },
  ].map((p) => Object.freeze({ d: p.d, part: Object.freeze(p.part) })));
  let uid = 0;

  // Returns the svg plus setPart(p): 0 = closed disc, 1 = fully parted along the channel.
  function make(size, label = 'Basis for a Database mark') {
    const id = 'mk' + uid++;
    const root = svg('svg', { width: size, height: size, viewBox: VIEW, class: 'mark', role: label ? 'img' : null,
      'aria-label': label || null, 'aria-hidden': label ? null : 'true', overflow: 'visible' });
    root.append(svg('defs', {}, svg('clipPath', { id }, svg('circle', { cx: 750, cy: 375, r: 255 }))));
    const groups = PIECES.map((p) => {
      const g = svg('g', {}, svg('path', { d: p.d, fill: 'currentColor', 'clip-path': `url(#${id})` }));
      root.append(g);
      return g;
    });
    function setPart(p) {
      PIECES.forEach((piece, i) => groups[i].setAttribute('transform', `translate(${piece.part[0] * p} ${piece.part[1] * p})`));
    }
    return { root, setPart };
  }

  function favicon() {
    const s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + VIEW + '"><rect x="493" y="118" width="514" height="514" fill="#130d0a"/>' +
      '<clipPath id="c"><circle cx="750" cy="375" r="255"/></clipPath>' +
      PIECES.map((p) => `<path d="${p.d}" fill="#f3eee6" clip-path="url(#c)"/>`).join('') + '</svg>';
    document.head.append(el('link', { rel: 'icon', type: 'image/svg+xml', href: 'data:image/svg+xml,' + encodeURIComponent(s) }));
  }

  // PIECES: for drawings that fill or clip to the mark (the fingerprint glyph).
  HUB.mark = Object.freeze({ make, favicon, PIECES });
})();
