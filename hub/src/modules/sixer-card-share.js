// The Sixer Card as a picture to post: a story (1080 by 1920) with the player's name, their twelve songs
// and what each is worth, both calls, the segue guess and the most the card can score, drawn in the page
// and handed over by core/share-picture.js. Light, like Bisco Cracked's, so it stands out in a feed, and
// clear of the top 90u and the bottom 110u, where a story's own buttons cover it (one u is 1/390 of the
// width). It carries the live site's address and nothing else of the page.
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

  // What the picture shows, from a whole card and the price list it was priced on.
  function facts(card, prices, locked) {
    return { name: card.name.trim(), picks: card.picks.map((title) => ({ title, points: prices.byTitle.get(title).points })),
      opener: card.opener, closer: card.closer, segues: card.segues, most: HUB.sixer.ceiling(card, prices), window: prices.window, locked };
  }

  function drawPicks(g, picks) {
    picks.forEach((p, i) => {
      const y = Y.pick + i * Y.step;
      g.fillStyle = CHIP; g.fillRect(X, y - 12, 26, 16);
      g.fillStyle = INK; g.font = DISP(10, 700); g.textAlign = 'center'; g.fillText(String(p.points), X + 13, y);
      g.textAlign = 'left'; g.font = MONO(13); g.fillText(fit(g, p.title, WIDE - 36), X + 36, y);
    });
  }

  function drawCalls(g, F) {
    const { CALL_POINTS } = HUB.sixer, half = WIDE / 2;
    [[`FIRST SONG · ${CALL_POINTS}`, F.opener], [`LAST SONG · ${CALL_POINTS}`, F.closer]].forEach(([label, title], i) => {
      const x = X + i * half;
      g.fillStyle = SOFT; g.font = MONO(9.5); g.fillText(label, x, Y.callLabel);
      g.fillStyle = INK; g.font = DISP(12, 600); g.fillText(fit(g, title, half - 12), x, Y.call);
    });
    g.font = MONO(11); g.fillText(`Segues across the six nights, guessed: ${F.segues}`, X, Y.segues);
  }

  function drawFoot(g, F) {
    const { RUN } = HUB.sixer;
    g.fillStyle = INK; g.font = DISP(20, 800); g.fillText(`Up to ${F.most} points`, X, Y.most);
    g.strokeStyle = INK; g.globalAlpha = 0.55; g.lineWidth = 1; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(X, Y.rule); g.lineTo(X + WIDE, Y.rule); g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
    g.font = MONO(10); g.fillText(fit(g, `Points from the last ${F.window} setlists, via discobiscuits.net`, WIDE), X, Y.credit);
    g.font = DISP(13, 700); g.fillText(F.locked ? 'Follow the run' : 'Call yours', X, Y.cta);
    g.fillStyle = SOFT; g.font = MONO(10);
    g.fillText(fit(g, F.locked ? 'Cards locked at the start of Night 1' : `Cards lock at ${RUN.lockWords}`, WIDE), X, Y.when);
    g.fillText(SITE + LINK, X, Y.site);
  }

  // The picture, drawn in u onto g (already scaled to u). F: facts().
  function draw(g, F) {
    const { RUN } = HUB.sixer;
    g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
    g.textBaseline = 'alphabetic';
    g.fillStyle = INK; g.font = MONO(11);
    g.textAlign = 'left'; g.fillText('SIXER CARD', X, Y.head);
    g.textAlign = 'right'; g.fillText(RUN.title.toUpperCase(), X + WIDE, Y.head);
    g.textAlign = 'left';
    let size = 26;
    g.font = DISP(size, 800);
    while (size > 16 && g.measureText(F.name).width > WIDE) g.font = DISP(--size, 800);
    g.fillText(fit(g, F.name, WIDE), X, Y.name);
    g.fillStyle = SOFT; g.font = MONO(10.5); g.fillText(fit(g, `${RUN.venue} · 14 to 20 December`.toUpperCase(), WIDE), X, Y.venue);
    drawPicks(g, F.picks);
    drawCalls(g, F);
    drawFoot(g, F);
  }

  // The picture at full size, on a canvas of its own, as a PNG once the page's fonts are in.
  async function picture(F) {
    if (document.fonts) await document.fonts.ready;
    const c = document.createElement('canvas');
    c.width = Math.round(W * PX);
    c.height = Math.round(H * PX);
    const g = c.getContext('2d');
    g.scale(PX, PX);
    draw(g, F);
    return blobOf(c);
  }

  // Hand the picture over: the share sheet, the clipboard or a download, as the browser allows.
  const share = (blob, locked) => HUB.sharePicture.share(blob, { file: FILE, title: HUB.sixer.RUN.title,
    text: locked ? `My Sixer Card: ${location.origin}${LINK}` : `My Sixer Card. Call yours: ${location.origin}${LINK}` });

  HUB.sixerShare = Object.freeze({ W, H, PX, FILE, facts, draw, picture, share });
})();
