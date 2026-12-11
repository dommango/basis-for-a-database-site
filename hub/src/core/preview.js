// Shared show preview: a miniature arc diagram. Floats beside the pointer on fine pointers (tilting with
// horizontal movement); sits inline on touch. Reused by every list of shows in the hub.
(function () {
  const { el } = HUB;
  let card = null, lastX = 0;

  function draw(cv, show, ctx, w = 220, h = 90) {
    const g = HUB.setCanvasSize(cv, w, h), P = ctx.palette, n = show.tracks.length;
    cv.style.width = w + 'px';
    g.clearRect(0, 0, w, h);
    if (!n) return;
    const base = h - 14, step = (w - 16) / Math.max(1, n - 1), x = (k) => 8 + k * step;
    g.lineWidth = 2; g.strokeStyle = P.segue;
    for (let k = 0; k < n - 1; k++) if (ctx.derived.segueAt(show, k)) { g.beginPath(); g.moveTo(x(k), base); g.lineTo(x(k + 1), base); g.stroke(); }
    g.lineWidth = 1.5; g.strokeStyle = P.return;
    for (const [a, b] of ctx.derived.returns(show)) {
      const hh = Math.min(base - 6, (x(b) - x(a)) * 0.6 + 6);
      g.beginPath(); g.moveTo(x(a), base); g.bezierCurveTo(x(a), base - hh, x(b), base - hh, x(b), base); g.stroke();
    }
    g.fillStyle = P.ground;
    for (let k = 0; k < n; k++) { g.beginPath(); g.arc(x(k), base, 2, 0, 7); g.fill(); }
  }

  function ensure() {
    if (card) return card;
    card = el('div', { class: 'preview-card', 'aria-hidden': 'true' }, [el('canvas'), el('div', { class: 'pc-cap' })]);
    document.body.append(card);
    return card;
  }
  function float(show, ctx, e, caption) {
    const c = ensure();
    draw(c.firstChild, show, ctx);
    c.lastChild.textContent = caption;
    const tilt = HUB.env.reducedMotion ? 0 : HUB.clamp((e.clientX - lastX) * 0.8, -6, 6);
    lastX = e.clientX;
    const x = Math.min(innerWidth - 250, e.clientX + 24), y = HUB.clamp(e.clientY - 60, 8, innerHeight - 140);
    c.style.transform = `translate(${x}px, ${y}px) rotate(${tilt}deg)`;
    c.classList.add('on');
  }
  function hide() { if (card) card.classList.remove('on'); }

  HUB.preview = Object.freeze({ draw, float, hide });
})();
