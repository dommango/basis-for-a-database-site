// Bisco Cracked's cooking screen: what stands over card one between Play and the story. The logo's three pieces are
// three real jobs: the nights counted, the cards drawn, and the first tape, which rises a third at a time as
// relisten.net answers, archive.org answers and the tape plays (HUB.crackedSound's follow). Its line names the take
// that is coming: another take that steps in is named instead, and no date is given while two race. Once they are done the
// logo parts along its own channel and card one, the same logo made of every show, comes up through it. The story
// starts by SLOW ms whatever is still out: a tape on its way is called slow and its sound joins when it lands; cards
// still waiting for the page's fonts are drawn as the story reaches them. A first tape that would not play is said to
// have failed, and the story starts without it, sooner. Skip is there from the first frame. Without sound there is no
// tape to wait for. With motion off nothing moves and the story comes up with a cut. mark() is the logo by itself, which Make
// the video (biscuits-cracked-film.js) fills with its own recording.
(function () {
  const { el, svg, fmt } = HUB;
  const SLOW = 4000;     // ms from the press: the longest the story waits, for its first tape or its cards
  const NOTICE = 800;    // ms the screen says the story is starting without its tape, before it does
  const CRACK = 700;     // ms the logo takes to part and give way to card one
  const PART = 0.5;      // how far the pieces part, of the mark's own full parting
  const MANY = 150;      // nights past which the dots are drawn small, to keep them under the logo
  const BOX = Object.freeze([[120, 630], [120, 300], [347, 630]]);   // the top and foot of each piece, in the mark's own units
  const NEXT = Object.freeze(['Asking relisten.net where the tape is.', 'Found. Asking archive.org for the file.', 'archive.org answered. The tape is arriving.']);
  const RACE = 'That tape is slow. Trying another take too.';
  const KEYS = Object.freeze(['ArrowRight', 'ArrowLeft', 'Home', 'End', ' ']);
  const calm = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
  let uid = 0;

  // The logo, each piece filling from its foot: set(i, level) with level 0 to 1; part(p) moves the pieces apart.
  function mark() {
    const id = 'ckm' + uid++, fills = [];
    const defs = svg('defs', {}, [svg('clipPath', { id }, [svg('circle', { cx: 750, cy: 375, r: 255 })])]);
    const glow = svg('g', { class: 'ck-mark-glow' }, [svg('circle', { cx: 750, cy: 375, r: 268, opacity: 0.22 }), svg('circle', { cx: 750, cy: 375, r: 255 })]);
    const pieces = HUB.mark.PIECES.map((p, i) => {
      const [top, foot] = BOX[i], bar = (cls) => svg('rect', { class: cls, x: 480, y: top, width: 540, height: foot - top });
      defs.append(svg('clipPath', { id: `${id}-${i}` }, [svg('path', { d: p.d, 'clip-path': `url(#${id})` })]));
      fills.push(bar('ck-mark-fill'));
      return svg('g', { class: 'ck-mark-piece' }, [svg('g', { 'clip-path': `url(#${id}-${i})` }, [bar('ck-mark-base'), fills[i]])]);
    });
    const root = svg('svg', { class: 'ck-mark', viewBox: '493 118 514 514', overflow: 'visible', 'aria-hidden': 'true' }, [defs, glow, ...pieces]);
    function set(i, level) {
      const [top, foot] = BOX[i], x = HUB.clamp(level, 0, 1);
      fills[i].style.transform = `translateY(${((1 - x) * (foot - top)).toFixed(1)}px)`;
      fills[i].classList.toggle('whole', x >= 1);
    }
    const shift = (i, p) => `translate(${HUB.mark.PIECES[i].part[0] * p}px,${HUB.mark.PIECES[i].part[1] * p}px)`;
    const part = (p) => pieces.forEach((g, i) => { g.style.transform = p ? shift(i, p) : ''; });
    pieces.forEach((_, i) => set(i, 0));
    return { root, pieces, glow, set, part, shift };
  }

  // One job's line: its sign, what it is, a smaller line under it, and a word at the right.
  function line(text, right) {
    const sign = el('i', { 'aria-hidden': 'true', text: '·' }), what = el('span', { text }), small = el('small'), end = el('em', { text: right || '' });
    return { li: el('li', {}, [sign, el('span', {}, [what, small]), end]), sign, what, small, end };
  }
  const tick = (x) => { x.li.className = 'done'; x.sign.textContent = '✓'; };

  // The nights as a dot each, by year.
  function dotsOf(nights) {
    const by = new Map();
    for (const s of nights) { const y = s.date.slice(0, 4); by.set(y, (by.get(y) || 0) + 1); }
    return el('div', { class: nights.length > MANY ? 'ck-dots many' : 'ck-dots', 'aria-hidden': 'true' },
      [...by].map(([y, n]) => el('span', {}, [y, el('i', {}, Array.from({ length: n }, () => el('b')))])));
  }

  // The screen's parts. m: the first tape's moment, or null when there is none to wait for.
  function parts(v, m, loud) {
    const n = v.nights.length, y0 = v.nights[0].date.slice(0, 4), y1 = v.nights[n - 1].date.slice(0, 4), one = n === 1 ? '' : 's';
    const nights = line(`${fmt(n)} night${one} counted`, y0 === y1 ? y0 : `${y0} to ${y1}`), drawn = line(`${v.ids.length} cards drawn`);
    const first = m ? line(nameOf(v, m)) : null, logo = mark(), dots = dotsOf(v.nights);
    const skip = el('button', { type: 'button', class: 'ck-pill ck-skip' }, ['Skip', HUB.icon('skipNext', 14)]);
    const back = el('div', { class: 'ck-cook-back' });
    const words = el('div', { class: 'ck-cook-words' }, [
      el('header', { class: 'ck-chrome' }, [HUB.crackedCards.strip(v.ids, ''), el('div', { class: 'ck-where' }, [el('span', { text: 'Bisco Cracked · getting ready' }), skip])]),
      el('div', { class: 'ck-name' }, [el('h2', { text: `Cracking ${fmt(n)} show${one}` }), el('p', { text: loud ? 'With sound' : 'Without sound' })]),
      el('ol', { class: 'ck-steps', 'aria-live': 'polite' }, [nights, drawn, first].filter(Boolean).map((x) => x.li)), dots,
      m && calm() ? el('p', { class: 'ck-cook-calm', text: 'Motion is off: nothing here moves. The story opens when the tape plays.' }) : null]);
    return { root: el('div', { class: 'ck-cook' }, [back, words, logo.root]), nights, drawn, first, logo, dots, skip, back, words };
  }
  const songOf = (v, m) => `First tape · ${v.k.T(m.show.tracks[m.k].song)}`;
  const nameOf = (v, m) => `${songOf(v, m)}, ${m.show.date}`;

  // The channel lights in the fan's colour, the pieces part along it, the words go, and card one comes up through.
  function animate({ words, back, logo }) {
    const run = (node, frames) => node.animate(frames, { duration: CRACK, easing: 'linear', fill: 'both' });
    run(words, [{ opacity: 1, offset: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 0, offset: 1 }]);
    run(back, [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0, offset: 0.7 }, { opacity: 0, offset: 1 }]);
    run(logo.glow, [{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0, offset: 0.5 }, { opacity: 0, offset: 1 }]);
    logo.pieces.forEach((g, i) => {
      run(g, [{ transform: logo.shift(i, 0) }, { transform: logo.shift(i, PART) }]);
      run(g, [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.45 }, { opacity: 0, offset: 0.95 }, { opacity: 0, offset: 1 }]);
    });
  }

  // o: { v the story, stand the box its stage stands in, loud, draw() draws the next card and says whether it found
  //      one to draw, done() as the story starts }. Returns { tape(step, moment), place(), destroy() }.
  function cook(o) {
    const { v, stand } = o, m = o.loud ? (v.F.cards[v.ids[0]] || {}).moment || null : null;
    const p = parts(v, m, o.loud), { root, first, logo } = p, timers = new Set(), before = document.activeElement;
    let cards = false, tape = !m, missed = false, open = false, gone = false;
    const after = (ms, f) => { const t = setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); };

    // The logo stands exactly where card one's own drawing of it does.
    function place() {
      const art = v.stage.querySelector('.ck-art');
      if (gone || !art) return;
      const a = art.getBoundingClientRect(), s = v.stage.getBoundingClientRect(), size = Math.min(a.width, a.height) * (514 / 510);
      root.style.setProperty('--u', v.size.u + 'px');
      Object.assign(logo.root.style, { width: size + 'px', height: size + 'px', left: a.left - s.left + (a.width - size) / 2 + 'px', top: a.top - s.top + (a.height - size) / 2 + 'px' });
      p.dots.style.top = a.bottom - s.top + 10 * v.size.u + 'px';
    }

    // The story's own keys wait for the story.
    function onKey(e) {
      if (open || !KEYS.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
      const on = (sel) => e.target.closest && e.target.closest(sel);
      if (on('input, textarea, select, [contenteditable], dialog') || (e.key === ' ' && on('button, a'))) return;
      e.preventDefault();
      e.stopPropagation();
    }

    function destroy() {
      if (gone) return;
      gone = true;
      for (const t of timers) clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      const held = root.contains(document.activeElement);
      root.remove();
      stand.parentNode.classList.remove('cooking');
      v.stage.inert = false;
      if (held && before && before.isConnected) before.focus({ preventScroll: true });
    }
    // The story starts: its clock runs from here.
    function start() {
      if (open || gone) return;
      open = true;
      o.done();
    }
    function cut() { start(); destroy(); }
    function crack() {
      if (open || gone) return;
      if (calm()) { cut(); return; }
      start();
      animate(p);
      after(CRACK, destroy);
    }
    const ready = () => { if (cards && tape) crack(); };

    // The story is about to start without its first tape: say why.
    function miss(what, small) {
      missed = true;
      first.what.textContent = what;
      first.small.textContent = small;
    }
    function late() { if (!tape && !missed) miss('The first tape is slow', 'Starting now. The sound joins when it lands.'); }

    // How far the first tape has got: 1 relisten.net has it, 2 archive.org is sending it, 3 it plays; -1 none will play.
    // moment: the take that is coming, null while two race for it.
    function reach(step, moment = m) {
      if (!first || open || gone) return;
      if (step < 0) { miss('The first tape would not play', 'Starting without it.'); after(NOTICE, crack); return; }
      logo.set(2, step / 3);
      if (step < 3) {
        if (missed) return;
        const what = moment ? nameOf(v, moment) : songOf(v, m);
        if (first.what.textContent !== what) first.what.textContent = what;   // unchanged words are not read out again
        first.small.textContent = moment ? NEXT[step] : RACE;
        return;
      }
      tape = true;
      tick(first);
      first.what.textContent = nameOf(v, moment);
      first.small.textContent = '';
      first.end.textContent = 'playing';
      ready();
    }

    // The cards are drawn one to a turn, so the screen is up at once and Skip answers throughout.
    function draw() {
      if (gone || open) return;
      if (o.draw()) { after(0, draw); return; }
      cards = true;
      tick(p.drawn);
      logo.set(1, 1);
      if (!first) logo.set(2, 1);
      ready();
    }

    root.style.setProperty('--you', v.you);
    stand.append(root);
    stand.parentNode.classList.add('cooking');
    v.stage.inert = true;
    document.addEventListener('keydown', onKey, true);
    p.skip.addEventListener('click', cut);
    tick(p.nights);
    logo.set(0, 1);
    if (first) { first.li.className = 'now'; first.sign.textContent = '◌'; first.small.textContent = NEXT[0]; after(SLOW - NOTICE, late); }
    after(SLOW, crack);
    place();
    document.fonts.ready.then(() => after(0, draw));
    return { tape: reach, place, destroy };
  }

  HUB.crackedCook = Object.freeze({ cook, mark, SLOW });
})();
