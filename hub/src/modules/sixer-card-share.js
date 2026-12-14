// The Sixer Card as a picture to post: a story (1080 by 1920) with the player's name, their twelve songs
// and what each is worth, both calls, the segue guess, and the most the card can score or, once nights
// are confirmed, its score so far with the songs played marked. Drawn in the page and handed over by
// core/share-picture.js. Light, like Bisco Cracked's, so it stands out in a feed, and clear of the top
// 90u and the bottom 110u, where a story's own buttons cover it (one u is 1/390 of the width). It
// carries the live site's address and nothing else of the page. `kit` is the story's frame, which
// Tonight's Five's picture (tonights-five-share.js) draws in too.
(function () {
  const { SITE, blobOf } = HUB.sharePicture;
  const W = 390, H = (390 * 16) / 9, PX = 1080 / 390;
  const INK = '#130d0a', SOFT = 'rgba(19,13,10,.66)', PAPER = '#fbf2d0', CHIP = '#f8ac3d';
  const MONO = (px) => `500 ${px}px "IBM Plex Mono", monospace`;
  const DISP = (px, w) => `${w} ${px}px Unbounded, "Arial Black", sans-serif`;
  const X = 24, WIDE = 342;
  const Y = Object.freeze({ head: 104, name: 146, venue: 166, pick: 196, step: 19, callLabel: 428, call: 444,
    segues: 466, most: 494, rule: 506, credit: 522, cta: 548, when: 562, site: 576 });
  const LINK = '/#sixer-card';
  const FILE = 'sixer-card.png';

  // The text cut with an ellipsis to fit max u at the context's current font.
  function fit(g, text, max) {
    if (g.measureText(text).width <= max) return text;
    let s = text;
    while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s + '…';
  }

  // The frame every game picture shares: paper, the header line, the name (shrunk to fit, then cut)
  // and the line under it.
  function frame(g, left, right, name, under) {
    g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    g.fillStyle = INK; g.font = MONO(11);
    g.textAlign = 'left'; g.fillText(left, X, Y.head);
    g.textAlign = 'right'; g.fillText(right, X + WIDE, Y.head);
    g.textAlign = 'left';
    let size = 26;
    g.font = DISP(size, 800);
    while (size > 16 && g.measureText(name).width > WIDE) g.font = DISP(--size, 800);
    g.fillText(fit(g, name, WIDE), X, Y.name);
    g.fillStyle = SOFT; g.font = MONO(10.5); g.fillText(fit(g, under.toUpperCase(), WIDE), X, Y.venue);
  }

  // One song row at baseline y: its points on a chip (filled when it counts, outlined when the night
  // that would have counted it has gone by without it), the title, and a note after it.
  function row(g, y, points, title, state, note) {
    if (state === 'missed') {
      g.strokeStyle = SOFT; g.lineWidth = 1; g.strokeRect(X + 0.5, y - 11.5, 25, 15);
    } else {
      g.fillStyle = CHIP; g.fillRect(X, y - 12, 26, 16);
    }
    g.fillStyle = state === 'missed' ? SOFT : INK; g.font = DISP(10, 700); g.textAlign = 'center'; g.fillText(String(points), X + 13, y);
    g.textAlign = 'left'; g.font = MONO(13);
    const room = WIDE - 36 - (note ? 64 : 0);
    g.fillText(fit(g, title, room), X + 36, y);
    if (note) { g.fillStyle = SOFT; g.font = MONO(9.5); g.textAlign = 'right'; g.fillText(note, X + WIDE, y); g.textAlign = 'left'; }
  }

  // The foot: the big line, a dashed rule, the credit, the invitation, when, and the address.
  function foot(g, { big, credit, cta, when, link }) {
    g.fillStyle = INK; g.font = DISP(20, 800); g.fillText(fit(g, big, WIDE), X, Y.most);
    g.strokeStyle = INK; g.globalAlpha = 0.55; g.lineWidth = 1; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(X, Y.rule); g.lineTo(X + WIDE, Y.rule); g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
    g.font = MONO(10); g.fillText(fit(g, credit, WIDE), X, Y.credit);
    g.font = DISP(13, 700); g.fillText(cta, X, Y.cta);
    g.fillStyle = SOFT; g.font = MONO(10);
    g.fillText(fit(g, when, WIDE), X, Y.when);
    g.fillText(SITE + link, X, Y.site);
  }

  // A drawing at full size, on a canvas of its own, as a PNG once the page's fonts are in.
  async function render(draw) {
    if (document.fonts) await document.fonts.ready;
    const c = document.createElement('canvas');
    c.width = Math.round(W * PX);
    c.height = Math.round(H * PX);
    const g = c.getContext('2d');
    g.scale(PX, PX);
    draw(g);
    return blobOf(c);
  }

  // What the picture shows, from a whole card and the price list it was priced on. score: its score so
  // far (sixer-score.js) with after, the last night confirmed, or null before any night is.
  function facts(card, prices, locked, score = null, after = null) {
    return { name: card.name.trim(), picks: card.picks.map((title) => ({ title, points: prices.byTitle.get(title).points })),
      opener: card.opener, closer: card.closer, segues: card.segues, most: HUB.sixer.ceiling(card, prices), window: prices.window, locked,
      score: score && { points: score.points, hits: score.hits, opener: score.opener, closer: score.closer }, after };
  }

  const callWord = (right) => (right == null ? '' : right ? ' · CALLED' : ' · MISSED');

  function draw(g, F) {
    const { RUN, CALL_POINTS } = HUB.sixer, hits = new Set(F.score ? F.score.hits : []), over = !!F.score && F.score.closer != null;
    frame(g, 'SIXER CARD', RUN.title.toUpperCase(), F.name, `${RUN.venue} · 14 to 20 December`);
    F.picks.forEach((p, i) => row(g, Y.pick + i * Y.step, p.points, p.title, over && !hits.has(p.title) ? 'missed' : 'counts', F.score && hits.has(p.title) ? 'PLAYED' : ''));
    [[`FIRST SONG · ${CALL_POINTS}${callWord(F.score && F.score.opener)}`, F.opener], [`LAST SONG · ${CALL_POINTS}${callWord(F.score && F.score.closer)}`, F.closer]].forEach(([label, title], i) => {
      const x = X + i * (WIDE / 2);
      g.fillStyle = SOFT; g.font = MONO(9.5); g.fillText(label, x, Y.callLabel);
      g.fillStyle = INK; g.font = DISP(12, 600); g.fillText(fit(g, title, WIDE / 2 - 12), x, Y.call);
    });
    g.font = MONO(11); g.fillText(`Segues across the six nights, guessed: ${F.segues}`, X, Y.segues);
    foot(g, {
      big: F.score ? `${F.score.points} point${F.score.points === 1 ? '' : 's'} after Night ${F.after}` : `Up to ${F.most} points`,
      credit: `Points from the last ${F.window} setlists, via discobiscuits.net`,
      cta: F.locked ? 'Follow the run' : 'Call yours',
      when: F.locked ? 'Cards locked at the start of Night 1' : `Cards lock at ${RUN.lockWords}`,
      link: LINK,
    });
  }

  const picture = (F) => render((g) => draw(g, F));

  // Hand the picture over: the share sheet, the clipboard or a download, as the browser allows.
  const share = (blob, locked) => HUB.sharePicture.share(blob, { file: FILE, title: HUB.sixer.RUN.title,
    text: locked ? `My Sixer Card: ${location.origin}${LINK}`
      : `My guesses for the Disco Biscuits’ six nights at Ardmore. Make your own card before 8 pm ET tonight: ${location.origin}${LINK}` });

  const kit = Object.freeze({ W, H, X, WIDE, Y, INK, SOFT, MONO, DISP, fit, frame, row, foot, render });
  HUB.sixerShare = Object.freeze({ W, H, PX, FILE, facts, draw, picture, share, kit });
})();
