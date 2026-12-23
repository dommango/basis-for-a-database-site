// Call the Jam's waiting line: a moving bar, what is being waited for, and the seconds so far, shown for as long as the
// day's clip is on its way. The words are announced once; the seconds, which would be read out every time, are not.
(function () {
  const { el } = HUB;
  const TICK = 1000;

  function jamWait() {
    const words = el('span', { role: 'status' }), secs = el('span', { class: 'num', 'aria-hidden': 'true' });
    const line = el('p', { class: 'nj-wait mono muted' }, [el('i', { class: 'nj-wait-bar', 'aria-hidden': 'true' }), words, secs]);
    let timer = 0, since = 0;
    line.hidden = true;

    function draw() {
      const n = Math.floor((performance.now() - since) / TICK);
      const text = n ? 'The tape host, archive.org, is slow to answer.' : 'Asking archive.org for the tape…';
      if (words.textContent !== text) words.textContent = text;
      secs.textContent = n ? `${n} s` : '';
    }

    function set(on) {
      if (on && timer) return;
      clearInterval(timer);
      timer = 0;
      line.hidden = !on;
      if (!on) { words.textContent = secs.textContent = ''; return; }
      since = performance.now();
      timer = setInterval(draw, TICK);
      draw();
    }

    return Object.freeze({ el: line, set });
  }

  HUB.jamWait = jamWait;
})();
