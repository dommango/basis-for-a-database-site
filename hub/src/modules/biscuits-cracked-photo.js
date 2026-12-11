// Bisco Cracked's share picture, the Photograph: the page's ticket stub grown to a poster, light so it
// stands out in a feed. One pure canvas drawing in u, laid out four ways: a story (1080 by 1920), a feed
// post (1080 by 1350), a square post (1080 by 1080) and a link card (1200 by 630). Every shape carries the
// data credit, the site's address and an invitation to crack your own; none carries anything that leaves
// the page but the picture itself.
(function () {
  const { fmt } = HUB;
  const { drawField } = HUB.crackedDraw;
  const INK = '#130d0a', SOFT = 'rgba(19,13,10,.66)';
  const SITE = 'basis-for-a-database.up.railway.app';
  const LINK = '/cracked';
  const CREDIT = Object.freeze(['Setlist data from the Biscuits Internet Project', '(discobiscuits.net)']);
  const MONO = (px) => `500 ${px}px "IBM Plex Mono", monospace`;
  const DISP = (px, w) => `${w} ${px}px Unbounded, "Arial Black", sans-serif`;
  const word = (n, one) => (n === 1 ? one : one + 's');

  // Each shape in u: its size, pixels per u, the header line, the field of every show, and the column the
  // words sit in with their baselines. The story keeps clear of the top 90u and the bottom 110u, where a
  // story's own buttons cover it.
  const SHAPES = Object.freeze({
    story: Object.freeze({ label: 'Story', W: 390, H: 390 * 16 / 9, px: 1080 / 390, head: [24, 366, 104], field: [85, 114, 220],
      col: [24, 342], big: [96, 72], cols: 4, step: 88.5,
      y: { count: 416, word: 438, stats: 474, most: 506, rule: 514, credit: 530, cta: 561, site: 575 } }),
    feed: Object.freeze({ label: 'Feed', W: 390, H: 487.5, px: 1080 / 390, head: [24, 366, 40], field: [107, 52, 176],
      col: [24, 342], big: [80, 60], cols: 4, step: 88.5,
      y: { count: 302, word: 322, stats: 352, most: 386, rule: 396, credit: 412, cta: 443, site: 457 } }),
    square: Object.freeze({ label: 'Square', W: 390, H: 390, px: 1080 / 390, head: [24, 366, 36], field: [24, 52, 164],
      col: [206, 160], big: [64, 48], cols: 2, step: 80, rowGap: 36, wide: [24, 342],
      y: { count: 118, word: 138, stats: 172, most: 248, rule: 270, credit: 290, cta: 326, site: 340 } }),
    link: Object.freeze({ label: 'Wide', W: 600, H: 315, px: 2, head: [272, 576, 40], field: [24, 44, 228],
      col: [272, 304], big: [72, 56], cols: 4, step: 76,
      y: { count: 124, word: 145, stats: 179, most: 214, rule: 226, credit: 243, cta: 276, site: 290 } }),
  });
  const ORDER = Object.freeze(['story', 'feed', 'square', 'link']);

  // The text cut with an ellipsis to fit max u at the context's current font.
  function fit(g, text, max) {
    if (g.measureText(text).width <= max) return text;
    let s = text;
    while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s + '…';
  }

  // Up to four stats, a stat that is zero left out: in one row, or two by two in the square.
  function drawStats(g, c, L) {
    const rows = [[c.rooms, 'room'], [c.songs, 'song'], [c.segues, 'segue'], [c.bustOuts, 'bust-out']].filter(([v]) => v);
    rows.forEach(([v, lab], i) => {
      const x = L.col[0] + (i % L.cols) * L.step, y = L.y.stats + Math.floor(i / L.cols) * (L.rowGap || 0);
      let size = 22;
      g.fillStyle = INK; g.font = DISP(size, 700);
      while (size > 14 && g.measureText(fmt(v)).width > L.step - 6) g.font = DISP(--size, 700);
      g.fillText(fmt(v), x, y);
      g.fillStyle = SOFT; g.font = MONO(10); g.fillText(word(v, lab).toUpperCase(), x, y + 14);
    });
  }

  // The foot: the most heard song, a dashed rule, the credit, the invitation and the address.
  function drawFoot(g, k, c, L) {
    const [x, w] = L.wide || L.col;
    if (c.most) { g.fillStyle = INK; g.font = MONO(11); g.fillText(fit(g, `Most heard: ${k.T(c.most.song)} · ${c.most.n}`, w), x, L.y.most); }
    g.strokeStyle = INK; g.globalAlpha = 0.55; g.lineWidth = 1; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(x, L.y.rule); g.lineTo(x + w, L.y.rule); g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
    g.fillStyle = INK; g.font = MONO(10.5);
    CREDIT.forEach((s, i) => g.fillText(s, x, L.y.credit + i * 13));
    g.font = DISP(13, 700); g.fillText('Crack yours', x, L.y.cta);
    g.fillStyle = SOFT; g.font = MONO(10); g.fillText(SITE + LINK, x, L.y.site);
  }

  // The picture in shape `shape`, drawn in u onto g (already scaled to u). k: { D, P, T }; F: the facts.
  function drawPhotograph(g, k, F, shape) {
    const L = SHAPES[shape], c = F.cards.card, [fx, fy, size] = L.field;
    g.fillStyle = k.P.now; g.fillRect(0, 0, L.W, L.H);
    g.textBaseline = 'alphabetic';
    g.fillStyle = INK; g.font = MONO(11);
    g.textAlign = 'left'; g.fillText('ADMIT ONE', L.head[0], L.head[2]);
    g.textAlign = 'right'; g.fillText(F.year == null ? 'BISCO CRACKED' : `BISCO CRACKED: ${F.year}`, L.head[1], L.head[2]);
    g.textAlign = 'left';
    drawField(g, k.D, fx, fy, size, new Set(F.nights.map((s) => s.i)), { dim: INK, dimAlpha: 0.14, lit: INK });
    const n = fmt(c.nights), x = L.col[0];
    g.fillStyle = INK; g.font = DISP(n.length <= 3 ? L.big[0] : L.big[1], 800); g.fillText(n, x - 4, L.y.count);
    g.font = DISP(17, 600); g.fillText(word(c.nights, 'night'), x, L.y.word);
    drawStats(g, c, L);
    drawFoot(g, k, c, L);
  }

  // The picture at full size, on a canvas of its own: what Save and Share hand over.
  function picture(k, F, shape) {
    const L = SHAPES[shape], c = document.createElement('canvas');
    c.width = Math.round(L.W * L.px);
    c.height = Math.round(L.H * L.px);
    const g = c.getContext('2d');
    g.scale(L.px, L.px);
    drawPhotograph(g, k, F, shape);
    return c;
  }

  HUB.crackedPhoto = Object.freeze({ SHAPES, ORDER, SITE, LINK, CREDIT, drawPhotograph, picture });
})();
