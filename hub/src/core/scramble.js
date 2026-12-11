// Text scramble means one thing everywhere: a different show just loaded.
(function () {
  const GLYPHS = '0123456789#%@?¥ABCDEFGHJKLMNPRSTUVWXYZ';
  const running = new WeakMap();

  HUB.scramble = function scramble(node, text, dur = HUB.motion.T.beat) {
    const prev = running.get(node);
    if (prev) prev.cancel = true;
    if (HUB.env.reducedMotion) { node.textContent = text; return; }
    const job = { cancel: false };
    running.set(node, job);
    const seed = Math.floor(performance.now());
    HUB.clock.animate(dur, (p) => {
      if (job.cancel) return;
      const fixed = Math.floor(p * text.length);
      let out = '';
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (i < fixed || ch === ' ' || ch === ',' || ch === '-') out += ch;
        else out += GLYPHS[Math.floor(HUB.hash01(i + Math.floor(p * 12), seed) * GLYPHS.length)];
      }
      node.textContent = p >= 1 ? text : out;
    });
  };
})();
