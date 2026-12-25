// One shared tooltip. Rows are [label, value] pairs, or [label, value, rest], built with textContent, never innerHTML,
// because venue names and reviews are external data.
(function () {
  // No role/aria-live: every pointer hover would otherwise be announced, and the facts a
  // keyboard path needs belong in that view's own live region, not this shared tooltip.
  const tip = HUB.el('div', { id: 'tip' });
  let pinned = false;

  function render(rows) {
    tip.replaceChildren();
    rows.forEach((row, i) => {
      const line = HUB.el('div');
      if (Array.isArray(row)) {
        if (row[0]) line.append(HUB.el('span', { class: 'k', text: row[0] + ' ' }));
        line.append(HUB.el('span', { class: i === 0 ? 'h' : '', text: row[1] }));
        if (row[2]) line.append(HUB.el('span', { class: 'k', text: row[2] }));
      } else line.append(HUB.el('span', { class: i === 0 ? 'h' : '', text: row }));
      tip.append(line);
    });
  }
  function place(x, y) {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = x + 14, top = y - h - 12;
    if (left + w > innerWidth - 8) left = x - w - 14;
    if (top < 8) top = y + 18;
    tip.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
  }
  function show(rows, x, y, opts = {}) {
    render(rows);
    tip.classList.add('on');
    place(x, y);
    pinned = !!opts.pin;
  }
  function hide(force) {
    if (pinned && !force) return;
    pinned = false;
    tip.classList.remove('on');
    if (force) tip.replaceChildren();
  }
  // Anchor to an element (keyboard focus, taps).
  function showAt(rows, node, opts) {
    const b = node.getBoundingClientRect();
    show(rows, b.left + b.width / 2, b.top, opts);
  }

  function mountTip() {
    document.body.append(tip);
    addEventListener('scroll', () => hide(true), { passive: true });
    document.addEventListener('pointerdown', (e) => { if (pinned && !e.target.closest('[data-tip-anchor]')) hide(true); });
  }
  HUB.tip = Object.freeze({ show, showAt, hide, mount: mountTip });
})();
