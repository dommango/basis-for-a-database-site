// The stage of the Top songs film: one moment of the story (top-songs-story.js) drawn large. The board is never
// shown whole until the last shot: a camera frames the part the scene is about, as a window of rows (the top, or a
// window that rides with one song) or as two songs alone, each with its count and a rack of cells, one cell a show
// that had the song. A strip on the right edge shows where on the board the frame is.
//  - paint(t) draws any second of the cut given to setCut; playing, a jump, a still and the tests are all that call.
//  - Inside a scene the frame and the rows glide to where they belong (frame(dt)); a new scene, a jump and motion off
//    cut there at once. A row comes into the frame in its place and leaves it in its place: none is flown across.
//  - A word with a hyphen in it (I-Man, a date) is never broken across two lines.
(function () {
  const { el, fmt } = HUB;
  const ROW_T = 0.16, CAM_T = 0.3;      // seconds a row, and the frame, take to close most of the way
  const MAP = 40;                       // rows the strip on the right stands for
  const DESK = 1.45, MOST = 26;         // a wide stage frames that many times the rows, and never more than MOST
  const TIGHT = 34;                     // px: a row lower than this is drawn small, its bar a line
  const BAND = { narrow: 132, wide: 178 }, GAP = 52;
  const TEN = 16;                       // px kept clear under the tenth row, for the top-ten line and its label
  const APART = 10;                     // px kept clear between two scene names under the bar
  const PLACES = ['', 'First', 'Second', 'Third'];
  const WIDE = '(min-width:900px)';

  const words = (text) => text.split(/(\S*-\S*)/).filter(Boolean).map((w) => (w.includes('-') ? el('span', { class: 'tsf-nb', text: w }) : w));
  const ease = (from, to, dt, over) => (Math.abs(to - from) < 0.002 ? to : from + (to - from) * (1 - Math.exp(-dt / over)));
  const flag = (node, name, on) => { if (on) node.setAttribute(name, ''); else node.removeAttribute(name); };
  const place = (x) => PLACES[x] || `${x}${x % 10 === 1 && x % 100 !== 11 ? 'st' : x % 10 === 2 && x % 100 !== 12 ? 'nd' : x % 10 === 3 && x % 100 !== 13 ? 'rd' : 'th'}`;

  function controls() {
    const ico = (name, label, cls = '') => el('button', { type: 'button', class: `icon-btn ${cls}`, 'aria-label': label }, HUB.icon(name, 20));
    const c = { main: ico('pause', 'Pause', 'tsf-main'), prev: ico('skipPrev', 'Scene before'), next: ico('skipNext', 'Next scene'),
      again: ico('prev', 'Start again'), time: el('span', { class: 'tsf-time num' }) };
    c.again.replaceChildren(HUB.svg('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      [HUB.svg('path', { d: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5' })]));
    c.root = el('div', { class: 'tsf-ctl' }, [c.main, c.prev, c.next, c.again, c.time]);
    return c;
  }

  function nodes() {
    const n = { ctl: controls() };
    n.chap = el('span', { class: 'tsf-chap' });
    n.sound = el('button', { type: 'button', class: 'tsf-btn tsf-sound' });
    n.exit = el('button', { type: 'button', class: 'tsf-btn tsf-exit' }, [HUB.icon('close', 14), 'To the board']);
    n.date = el('span', { class: 'tsf-date num' });
    n.show = el('span', { class: 'tsf-show' });
    n.where = el('span', { class: 'tsf-where' });
    n.line = el('p', { class: 'tsf-line', role: 'status' });
    n.ten = el('div', { class: 'tsf-ten', hidden: true }, el('span', { text: 'top ten' }));
    n.marks = Array.from({ length: MAP }, () => el('i'));
    n.frame = el('u');
    n.duel = el('div', { class: 'tsf-duel', hidden: true });
    n.board = el('div', { class: 'tsf-board' }, [n.ten, n.duel, el('div', { class: 'tsf-map', 'aria-hidden': 'true' }, [...n.marks, n.frame])]);
    n.tape = el('div', { class: 'tsf-tape' });
    n.bar = el('div', { class: 'tsf-bar' });
    n.labels = el('div', { class: 'tsf-labels', 'aria-hidden': 'true' });
    n.in = el('div', { class: 'tsf-in' }, [el('div', { class: 'tsf-top' }, [n.chap, el('span', { class: 'tsf-tools' }, [n.sound, n.exit])]),
      el('div', { class: 'tsf-when' }, [n.date, n.show, n.where]), n.line, n.board, n.tape, n.bar, n.labels, n.ctl.root]);
    n.root = el('section', { class: 'tsf', 'aria-label': 'The story of the top songs' }, n.in);
    return n;
  }

  function band(song, kind, title) {
    const b = { song, rank: el('span', { class: 'tsf-band-rank' }), n: el('span', { class: 'tsf-band-n num' }), cells: el('div', { class: 'tsf-cells' }), axis: el('div', { class: 'tsf-axis' }) };
    b.root = el('div', { class: 'tsf-band', 'data-c': kind }, [el('div', { class: 'tsf-band-h' }, [el('div', {}, [b.rank, el('span', { class: 'tsf-band-name', text: title })]), b.n]), b.cells, b.axis]);
    return b;
  }

  HUB.topSongsStage = function topSongsStage(run, story, titleOf) {
    const { cast } = story, wide = matchMedia(WIDE), n = nodes(), rows = new Map();
    const KIND = new Map([[cast.king, 'king'], [cast.now, 'now'], [cast.climber, 'climber']]);
    const where = ({ name, city, state }) => [name, city, state].filter(Boolean).join(', ');
    // cam: the frame as drawn ({ top, rows }, in rows); aim: where it belongs; duel: the two bands while they are up.
    let cam = null, aim = null, duel = null, height = 0, drawn = '', part = null, cut = null, said = {};

    const kindOf = (scene, song) => (scene.focus.includes(song) ? KIND.get(song) || 'lit' : scene.lit.includes(song) ? 'lit' : '');
    const once = (key, value, write) => { if (said[key] !== value) { said[key] = value; write(); } };

    function row(song) {
      const r = { rank: el('span', { class: 'tsf-rank num' }), count: el('span', { class: 'tsf-n num' }), fill: el('span', { class: 'tsf-fill' }), pos: null, to: 0 };
      r.root = el('div', { class: 'tsf-row' }, [r.rank, el('span', { class: 'tsf-name', text: titleOf(song) }), r.count, el('span', { class: 'tsf-track' }, r.fill)]);
      n.board.append(r.root);
      rows.set(song, r);
      return r;
    }

    // Put the frame and the rows where they stand now. Where the frame holds both the tenth row and the eleventh,
    // the rows from the eleventh down stand TEN px lower, and the top-ten line runs in the gap.
    function draw() {
      const edge = 11 - cam.top, split = run.order(aim.i).length > 10 && edge > 0.25 && edge < cam.rows - 0.25 ? TEN : 0;
      const h = (height - split) / cam.rows, unit = height / MAP;
      const y = (pos) => (pos - cam.top) * h + split * Math.min(1, Math.max(0, pos - 10));
      n.board.dataset.d = h < TIGHT ? 'tight' : 'full';
      for (const r of rows.values()) { r.root.style.height = `${h}px`; r.root.style.transform = `translateY(${y(r.pos)}px)`; }
      n.ten.hidden = !split;
      n.ten.style.transform = `translateY(${edge * h + split / 2}px)`;
      n.frame.style.top = `${(cam.top - 1) * unit}px`;
      n.frame.style.height = `${Math.max(1, Math.min(cam.rows, MAP - cam.top + 1)) * unit}px`;
    }

    // The strip: a mark a row, the scene's cast in their colours.
    function strip(scene, i) {
      const order = run.order(i), unit = height / MAP;
      n.marks.forEach((mark, at) => {
        mark.hidden = at >= order.length;
        mark.dataset.c = at < order.length && scene.focus.includes(order[at]) ? KIND.get(order[at]) || '' : '';
        mark.style.top = `${at * unit + unit / 2 - 1}px`;
      });
    }

    function clearDuel() { if (duel) { n.duel.replaceChildren(); n.duel.hidden = true; duel = null; } }

    // A window of rows after show m.i. snap: cut to it; otherwise the frame and the rows glide there.
    function paintRows(m, snap) {
      const shot = m.shot, order = run.order(m.i), placed = run.placeAfter(m.i), lead = run.plays(order[0], m.i);
      const count = Math.min(wide.matches ? Math.round(shot.rows * DESK) : shot.rows, MOST);
      const top = shot.kind === 'follow' ? Math.max(1, (run.row(shot.song, m.i) || run.depth) - (shot.lead || Math.round(count * 0.42))) : shot.top;
      clearDuel();
      aim = { top, rows: count, i: m.i };
      if (snap || !cam) cam = { top, rows: count };
      const lo = Math.floor(Math.min(cam.top, top)) - 1, hi = Math.ceil(Math.max(cam.top + cam.rows, top + count)) + 1;
      const want = new Set(order.filter((song, at) => at + 1 >= lo && at + 1 <= hi));
      for (const [song, r] of [...rows]) if (!want.has(song)) { r.root.remove(); rows.delete(song); }
      for (const song of want) {
        const r = rows.get(song) || row(song), at = order.indexOf(song) + 1;
        r.to = at;
        if (snap || r.pos === null) r.pos = at;
        r.root.dataset.c = kindOf(m.scene, song);
        r.rank.textContent = placed(song);
        r.count.textContent = fmt(run.plays(song, m.i));
        r.fill.style.width = `${(run.plays(song, m.i) / lead) * 100}%`;
      }
      strip(m.scene, m.i);
      draw();
    }

    function cells(b, plays, was, lo, hi) {
      b.cells.style.gridTemplateColumns = `repeat(${hi - lo}, 1fr)`;
      b.cells.replaceChildren(...Array.from({ length: hi - lo }, (_, at) => {
        const cell = el('i');
        flag(cell, 'data-on', lo + at + 1 <= plays);
        flag(cell, 'data-new', lo + at + 1 === plays && plays > was);
        return cell;
      }));
      b.axis.replaceChildren(el('span', { text: fmt(lo + 1) }), el('span', { text: 'one cell, one show that had it' }), el('span', { text: fmt(hi) }));
    }

    // Two songs alone after show m.i, the one on the first row above. The cells frame only the plays that part them.
    function paintDuel(m) {
      const { a, b, cells: fixed } = m.shot, i = m.i, pa = run.plays(a, i), pb = run.plays(b, i), order = run.order(i), placed = run.placeAfter(i);
      for (const r of rows.values()) r.root.remove();
      rows.clear();
      n.ten.hidden = true;
      cam = null;
      aim = null;
      if (!duel || duel.a.song !== a || duel.b.song !== b) {
        duel = { a: band(a, KIND.get(a), titleOf(a)), b: band(b, KIND.get(b), titleOf(b)), gap: el('div', { class: 'tsf-gap' }), third: el('div', { class: 'tsf-third' }) };
        n.duel.replaceChildren(duel.a.root, duel.gap, duel.b.root, duel.third);
      }
      n.duel.hidden = false;
      const h = wide.matches ? BAND.wide : BAND.narrow, y0 = Math.max(0, (height - h * 2 - GAP - 40) / 2), aFirst = order.indexOf(a) < order.indexOf(b);
      n.duel.style.setProperty('--band', `${h}px`);
      duel.a.root.style.transform = `translateY(${aFirst ? y0 : y0 + h + GAP}px)`;
      duel.b.root.style.transform = `translateY(${aFirst ? y0 + h + GAP : y0}px)`;
      duel.gap.style.top = `${y0 + h + 8}px`;
      duel.third.style.top = `${y0 + h * 2 + GAP + 12}px`;
      duel.third.hidden = y0 + h * 2 + GAP + 32 > height;
      const [lo, hi] = fixed || [Math.min(pa, pb) - 6, Math.max(pa, pb) + 3];
      for (const [x, plays] of [[duel.a, pa], [duel.b, pb]]) {
        x.n.textContent = fmt(plays);
        x.rank.textContent = pa !== pb ? place(placed(x.song)) : order.indexOf(x.song) < order.indexOf(x === duel.a ? b : a) ? 'Level · first there' : 'Level';
        cells(x, plays, m.was === null ? plays : run.plays(x.song, m.was), lo, hi);
      }
      duel.gap.replaceChildren(...(pa === pb ? [el('b', { text: 'Level' })] : [`${titleOf(pa > pb ? a : b)} by`, el('b', { class: 'num', text: String(Math.abs(pa - pb)) })]));
      const third = order.find((s) => s !== a && s !== b);
      duel.third.replaceChildren(...(third == null ? [] : [el('span', { text: `${placed(third)}  ${titleOf(third)}` }), el('span', { class: 'num', text: fmt(run.plays(third, i)) })]));
      strip(m.scene, i);
      n.frame.style.top = '0px';
      n.frame.style.height = `${(2 * height) / MAP}px`;
    }

    // The words round the board: the scene, the show, the line, the scenes' bar and the clock.
    function head(m, t, still) {
      const show = run.shows[m.i];
      once('chap', `${m.n}:${still ? m.line : ''}`, () => n.chap.replaceChildren(el('b', { text: `${m.n + 1} / ${cut.parts.length}` }), ' · ', ...words(m.scene.title),
        ...(still ? [` · still ${m.line + 1} of ${m.lines}`] : [])));
      once('show', m.i, () => {
        n.date.textContent = show.date;
        n.show.textContent = `show ${fmt(m.i + 1)} of ${fmt(run.shows.length)}`;
        n.where.textContent = where(show.venue);
      });
      once('line', m.text, () => n.line.replaceChildren(el('span', { class: 'tsf-words' }, words(m.text))));
      once('time', Math.floor(t), () => { n.ctl.time.textContent = `${HUB.mmss(t)} / ${HUB.mmss(cut.total)}`; });
      once('names', m.n, () => names(m.n));
      cut.parts.forEach((p, at) => {
        const seg = n.bar.children[at];
        seg.firstChild.style.width = `${at < m.n ? 100 : at === m.n ? m.p * 100 : 0}%`;
        once(`seg${at}`, at === m.n, () => { seg.setAttribute('aria-current', String(at === m.n)); flag(n.labels.children[at], 'data-now', at === m.n); });
      });
    }

    // The scene names under the bar (a wide stage only). A name shows only where it fits whole under its own part
    // of the bar; the scene on stage always shows whole, moved left where it would run off the end, and a name it
    // would touch gives way to it. No name is ever cut short.
    function names(current) {
      const spans = [...n.labels.children], row = n.labels.getBoundingClientRect();
      if (!row.width) return;
      const box = spans.map((s) => { const r = s.getBoundingClientRect(); return { x: r.left - row.left, w: r.width, text: s.firstChild.offsetWidth }; });
      const x0 = Math.max(0, Math.min(box[current].x, row.width - box[current].text)), x1 = x0 + box[current].text;
      spans.forEach((s, at) => {
        const b = box[at], shown = at === current || (b.text <= b.w && (b.x + b.text + APART <= x0 || b.x >= x1 + APART));
        s.style.visibility = shown ? '' : 'hidden';
        s.firstChild.style.transform = at === current ? `translateX(${x0 - b.x}px)` : '';
      });
    }

    // A cut takes the stage: its scenes become the bar, one part a scene, as wide as the scene is long.
    function setCut(next) {
      cut = next;
      said = {};
      drawn = '';
      part = null;
      const sized = (node, p) => { node.style.flex = `${p.dur} 0 0`; return node; };
      n.bar.replaceChildren(...cut.parts.map((p, at) => sized(el('button', { type: 'button', class: 'tsf-seg', 'data-part': at, 'aria-label': `Scene ${at + 1}: ${p.scene.title}` }, el('i')), p)));
      n.labels.replaceChildren(...cut.parts.map((p) => sized(el('span', {}, el('i', { text: p.scene.title })), p)));
    }

    // Draw second t of the cut. still: motion is off, a line is one picture; jump: cut straight to it.
    function paint(t, { still = false, jump = false } = {}) {
      const m = story.moment(cut, t, still), key = `${m.n}:${m.i}:${m.step}:${JSON.stringify(m.shot)}`;
      flag(n.root, 'data-calm', still);
      head(m, t, still);
      if (key !== drawn || jump) {
        height = n.board.clientHeight;
        if (m.shot.kind === 'duel') paintDuel(m); else paintRows(m, still || jump || m.part !== part);
        drawn = key;
        part = m.part;
      }
      return m;
    }

    // dt seconds on: the frame and the rows glide on. True while anything is still moving.
    function frame(dt) {
      if (!cam || !aim) return false;
      let moving = false;
      const move = (from, to, over) => { const x = ease(from, to, dt, over); if (x !== to) moving = true; return x; };
      cam = { top: move(cam.top, aim.top, CAM_T), rows: move(cam.rows, aim.rows, CAM_T) };
      for (const r of rows.values()) r.pos = move(r.pos, r.to, ROW_T);
      draw();
      return moving;
    }

    function setPlaying(playing) {
      n.ctl.main.replaceChildren(HUB.icon(playing ? 'pause' : 'play', 20, true));
      n.ctl.main.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    function setSound(on) {
      n.sound.replaceChildren(HUB.icon(on ? 'volume' : 'muted', 16), on ? 'Sound' : 'Sound off');
      n.sound.setAttribute('aria-pressed', String(on));
      n.sound.setAttribute('aria-label', on ? 'Sound on: press to turn the tapes off' : 'Sound off: press to hear the tapes');
    }
    // The tape line. off: sound is off, the line is put away; note: a plain sentence; else the take that sounds:
    // head, what it is and who taped it.
    function setTape(info) {
      once('tape', JSON.stringify(info), () => {
        flag(n.tape, 'data-off', !!info.off);
        if (info.off) n.tape.replaceChildren();
        else if (info.note) n.tape.replaceChildren(info.note);
        else n.tape.replaceChildren(el('b', {}, ['♪ ', ...words(info.head)]), ...words(info.text), ` · ${info.credit}`);
      });
    }

    return Object.freeze({ root: n.root, nodes: n, setCut, paint, frame, setPlaying, setSound, setTape,
      // The window changed size: the next paint measures and cuts to its place again.
      resized() { drawn = ''; part = null; said.names = null; } });
  };
})();
