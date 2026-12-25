// Attract mode: after six idle seconds on an active explorable module, a ghost cursor demonstrates it,
// visiting three points in turn. It stops at the first real input and never runs under reduced motion.
(function () {
  const IDLE = 6000, HOP = 1500;
  let ghost = null, idleTimer = 0, hopTimer = 0, running = false, step = 0, shown = null;

  function target() {
    const id = HUB.clock.activeId();
    const def = id && HUB.registry.get(id);
    const inst = def && def.explorable && HUB.hub.instance(id);
    return inst && inst.attract ? inst : null;
  }

  function stop() {
    clearTimeout(hopTimer);
    if (!running) return;
    running = false;
    if (shown) { shown.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); shown = null; }
    HUB.tip.hide(true);
    if (ghost) ghost.classList.remove('on');
  }

  function hop() {
    const inst = target();
    if (!inst || HUB.env.reducedMotion || step >= 3) { stop(); return; }
    const p = inst.attract(step++);
    if (!p || p.x == null) { stop(); return; }
    const b = p.el.getBoundingClientRect(), x = b.left + p.x, y = b.top + p.y;
    ghost.style.transform = `translate(${x - 11}px, ${y - 11}px)`;
    ghost.classList.add('on');
    // Demonstrate with a synthetic hover; isTrusted is false, so it never counts as the reader's input.
    setTimeout(() => {
      if (!running) return;
      shown = p.el;
      shown.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, pointerType: 'mouse' }));
    }, HUB.motion.T.step);
    hopTimer = setTimeout(hop, HOP);
  }

  function arm() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (HUB.env.reducedMotion || !target()) return;
      running = true; step = 0; hop();
    }, IDLE);
  }

  function input(e) {
    if (e && e.isTrusted === false) return;
    stop();
    arm();
  }

  HUB.attract = Object.freeze({
    start() {
      ghost = HUB.el('div', { class: 'ghost-cursor', 'aria-hidden': 'true' });
      document.body.append(ghost);
      for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, input, { passive: true, capture: true });
      addEventListener('scroll', () => input(), { passive: true });
      arm();
    },
    running: () => running,
    stop,
  });
})();
