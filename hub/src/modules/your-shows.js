// Your Shows: two questions, then the archive rebuilds itself around the reader. The reprise of Every Show.
(function () {
  const { el, fmt } = HUB;
  const { load, save } = HUB.attended;

  function figures(ctx, st) {
    const D = ctx.data, d = ctx.derived, since = d.countable().filter((s) => s.year >= st.year);
    const places = new Set(since.map((s) => HUB.dotLayouts.placeKey(s)).filter((k) => HUB.dotLayouts.TILES[k]));
    const debuts = D.songs.filter((s) => s.debut && +s.debut.slice(0, 4) >= st.year).length;
    const home = d.countable().filter((s) => HUB.dotLayouts.placeKey(s) === st.state);
    const homeYears = new Set(home.map((s) => s.year)).size;
    const best = home.filter((s) => s.votes >= 10).reduce((a, b) => (!a || b.avg > a.avg ? b : a), null);
    const att = st.attended.map((k) => d.showByKey().get(k)).filter((i) => i != null).map((i) => D.shows[i])
      .sort((a, b) => a.i - b.i);
    // The saved list can hold keys that no longer resolve; only real shows are counted and copied out.
    return { since: since.length, places: places.size, debuts, home: home.length, homeYears, best, att, keys: att.map((s) => D.showKey[s.i]),
      diary: HUB.crackedFacts.stats(ctx, att) };
  }

  function poster(root, ctx) {
    const st = load();
    const v = { ctx, st, shown: null };
    const states = [...new Set(ctx.derived.countable().map((s) => HUB.dotLayouts.placeKey(s)))].filter((k) => k !== '?').sort();
    const { Y0, Y1 } = ctx.derived.range();
    v.yearSel = el('select', { class: 'pick', id: 'yours-year', 'aria-label': 'Year of your first show' },
      Array.from({ length: Y1 - Y0 + 1 }, (_, i) => el('option', { value: Y0 + i, text: String(Y0 + i) })));
    v.stateSel = el('select', { class: 'pick', id: 'yours-state', 'aria-label': 'Your home state' }, states.map((k) => el('option', { value: k, text: k })));
    v.yearSel.value = String(st.year); v.stateSel.value = st.state;
    v.copy = el('div', { class: 'yours-copy', 'aria-live': 'polite' });
    v.cv = el('canvas', { role: 'img', 'aria-label': 'Every show, drawn as the page’s mark; shows from your first year on are lit' });
    v.field = HUB.yoursField(v.cv, ctx);
    v.stub = el('div', { class: 'stub', tabindex: '0', 'aria-label': 'Your ticket stub' });
    v.clear = el('button', { type: 'button', class: 'link', text: 'Clear my marked shows' });
    v.diary = HUB.yoursDiary.build(ctx);
    v.ticks = HUB.yoursTicks.build(ctx, (key) => v.onTick && v.onTick(key));
    const io = dateBox(v);
    root.append(
      el('div', { class: 'yours-q' }, [el('label', {}, ['The year of my first show ', v.yearSel]), el('label', {}, ['Home state ', v.stateSel])]),
      el('div', { class: 'yours-grid' }, [el('div', { class: 'stage yours-stage', 'data-tip-anchor': '' }, v.cv),
        el('div', { class: 'yours-side' }, [v.copy, v.stub, io, v.clear])]),
      v.ticks.root,
      v.diary.root,
      el('p', { class: 'muted yours-note', text: 'Your marked shows stay in this browser and never go in the address bar. The site counts visits to each view, never what you mark.' }));
    v.field.layout(fieldSize(v));
    v.ticks.render(st.attended, tickYear(ctx, st));
    render(v, false);
    return v;
  }

  // The tick list opens on the newest year with a marked show, else the year of the reader's first show.
  function tickYear(ctx, st) {
    const years = st.attended.map((k) => ctx.derived.showByKey().get(k)).filter((i) => i != null).map((i) => ctx.data.shows[i].year);
    return years.length ? Math.max(...years) : st.year;
  }

  // The bridge to anywhere else that knows which shows you saw: a plain list of dates.
  function dateBox(v) {
    v.box = el('textarea', { class: 'yours-box', id: 'yours-dates', rows: '3', spellcheck: 'false',
      placeholder: '1999-12-31, 12/31/02, Dec 28 2009 … paste a list, other text and all' });
    v.add = el('button', { type: 'button', class: 'btn', text: 'Add these dates' });
    v.copyOut = el('button', { type: 'button', class: 'btn', text: 'Copy my dates' });
    v.ioNote = el('p', { class: 'muted diary-note', 'aria-live': 'polite' });
    return el('div', { class: 'yours-io' }, [el('label', { class: 'label', for: 'yours-dates', text: 'Your show dates' }),
      v.box, el('div', { class: 'yours-io-row' }, [v.add, v.copyOut]), v.ioNote]);
  }
  function fieldSize(v) { return Math.max(240, Math.min(520, (v.cv.parentElement.clientWidth || 520))); }

  function render(v, animate) {
    const ctx = v.ctx, st = v.st, f = figures(ctx, st), D = ctx.data;
    const first = ctx.derived.countable().find((s) => s.year >= st.year);
    v.field.draw({ year: st.year, first: first ? first.i : null, attended: f.att.map((s) => s.i) });
    const n = (x) => el('b', { class: 'num', 'data-n': x, text: fmt(x) });
    const { Y0, Y1 } = ctx.derived.range(), years = Y1 - Y0 + 1;
    const lines = [
      el('p', {}, [`Since ${st.year} the band has played `, n(f.since), ' shows in ', n(f.places), ' states and provinces, and debuted ', n(f.debuts), ' songs.']),
      el('p', {}, [`${st.state} has hosted `, n(f.home), ' shows, in ', n(f.homeYears), ` of the archive’s ${years} calendar years.`,
        f.best ? ` The best-rated was ${f.best.date} at ${f.best.venue.name} (${f.best.avg.toFixed(2)}).` : '']),
    ];
    const dy = f.diary;
    if (f.att.length) {
      lines.push(el('p', {}, ['At your ', n(f.att.length), ' marked shows you heard ', n(dy.songs), ' different songs',
        dy.most ? `, ${D.songs[dy.most.song].title} most of all (${dy.most.n} shows)` : '', '. You were in the room for ', n(dy.returns), ' reprises',
        ...(dy.busts.length ? [' and ', n(dy.busts.length), ' bust-out' + (dy.busts.length === 1 ? '' : 's')] : []), '.',
        dy.rare ? ` The rarest segue you witnessed: ${D.songs[dy.rare.a].title} > ${D.songs[dy.rare.b].title}, played ${dy.rare.c === 1 ? 'only that once' : dy.rare.c + ' times'}.` : '']));
    }
    v.copy.replaceChildren(...lines);
    // Figures tween to their new values when the reader changes an answer.
    if (animate && !HUB.env.reducedMotion) {
      const nums = [...v.copy.querySelectorAll('[data-n]')];
      HUB.clock.animate(HUB.motion.T.step * 3, (p) => nums.forEach((b) => { b.textContent = fmt(Math.round(+b.dataset.n * HUB.motion.easeOut(p))); }));
    }
    const last = ctx.data.shows[ctx.data.shows.length - 1].year;
    v.stub.replaceChildren(...[el('div', { class: 'stub-top' }, [el('span', { text: 'ADMIT ONE' }), el('span', { text: 'THE DISCO BISCUITS' })]),
      el('div', { class: 'stub-big', text: `${st.year}–${last}` }),
      el('div', { class: 'stub-row' }, [el('span', { text: st.state }), el('span', { text: `${fmt(f.since)} shows since` }), el('span', { text: `${f.att.length} marked` })]),
      f.att.length ? el('div', { class: 'stub-counts' }, [stubCount(dy.shows, 'shows'), stubCount(dy.venues, 'venues'),
        stubCount(dy.years, 'years'), stubCount(dy.songs, 'songs')]) : null,
      el('div', { class: 'stub-foot', text: first ? `first show in your era: ${first.date} · ${first.venue.name}` : '' })].filter(Boolean));
    v.diary.render(dy);
    v.ticks.render(st.attended);
    if (document.activeElement !== v.box) v.box.value = HUB.yoursDiary.toText(f.keys);
    v.figures = f;
  }

  function stubCount(value, label) {
    return el('span', { class: 'stub-count' }, [el('b', { text: fmt(value) }), el('span', { text: label })]);
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const update = (patch) => { v.st = { ...v.st, ...patch }; save(v.st); render(v, true); };
    on(v.yearSel, 'change', () => update({ year: +v.yearSel.value }));
    on(v.stateSel, 'change', () => update({ state: v.stateSel.value }));
    on(v.clear, 'click', () => update({ attended: [] }));
    on(v.add, 'click', () => {
      const { keys, unknown } = HUB.yoursDiary.parseDates(v.box.value, ctx);
      const added = keys.filter((k) => !v.st.attended.includes(k));
      v.ioNote.textContent = report(added.length, unknown);
      update({ attended: [...v.st.attended, ...added] });
    });
    on(v.copyOut, 'click', () => {
      const keys = v.figures.keys, text = HUB.yoursDiary.toText(keys);
      v.box.value = text;
      v.box.focus();
      v.box.select();
      v.ioNote.textContent = text ? `${fmt(keys.length)} date${keys.length === 1 ? '' : 's'} in the box, ready to copy.` : 'No marked shows yet.';
      if (navigator.clipboard && text) navigator.clipboard.writeText(text).catch(() => { /* the viewer may refuse */ });
    });
    const local = (e) => { const b = v.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const flip = (key) => update({ attended: v.st.attended.includes(key) ? v.st.attended.filter((k) => k !== key) : [...v.st.attended, key] });
    v.onTick = flip;
    on(v.cv, 'click', (e) => {
      const i = v.field.hit(...local(e));
      if (i < 0) return;
      flip(ctx.data.showKey[i]);
      if (e.pointerType && e.pointerType !== 'mouse') showTipFor(i, e.clientX, e.clientY, { pin: true });
    });
    // Shared with the tap pin in the click handler, so hover and tap agree on what the tooltip says.
    const showTipFor = (i, x, y, opts) => {
      const s = ctx.data.shows[i];
      ctx.tip.show([[s.date, ''], ['', s.venue.name], ['', v.st.attended.includes(ctx.data.showKey[i]) ? 'marked: you were there' : 'click to mark: I was there']], x, y, opts);
    };
    on(v.cv, 'pointermove', (e) => {
      const i = v.field.hit(...local(e));
      if (i < 0) { ctx.tip.hide(); return; }
      showTipFor(i, e.clientX, e.clientY);
    });
    on(v.cv, 'pointerleave', () => ctx.tip.hide());
    // 3D tilt card: the stub turns toward the pointer (max 6°); drag to tilt on touch.
    const tilt = (e) => {
      if (HUB.env.reducedMotion) return;
      const b = v.stub.getBoundingClientRect();
      const rx = HUB.clamp(((e.clientY - b.top) / b.height - 0.5) * -12, -6, 6), ry = HUB.clamp(((e.clientX - b.left) / b.width - 0.5) * 12, -6, 6);
      v.stub.style.transform = `perspective(700px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    };
    on(v.stub, 'pointermove', tilt);
    on(v.stub, 'pointerleave', () => { v.stub.style.transform = ''; });
    return {
      resize() { v.field.layout(fieldSize(v)); render(v, false); v.diary.resize(v.figures.diary); },
      destroy() { off.forEach((f) => f()); v.onTick = null; v.stub.style.transform = ''; },
    };
  }

  function report(added, unknown) {
    const parts = [`Added ${fmt(added)} show${added === 1 ? '' : 's'}.`];
    if (unknown.length) parts.push(`${fmt(unknown.length)} not in the archive: ${unknown.slice(0, 4).join(', ')}${unknown.length > 4 ? ' …' : ''}`);
    return parts.join(' ');
  }

  const art = () => HUB.tileArt([
    ...Array.from({ length: 60 }, (_, k) => ['circle', { cx: 9 + (k % 15) * 7.3, cy: 8 + Math.floor(k / 15) * 10, r: 2, fill: 'var(--ground-fill)', opacity: 0.55 }]),
    ...[3, 4, 22, 23, 24, 41, 52].map((k) => ['circle', { cx: 9 + (k % 15) * 7.3, cy: 8 + Math.floor(k / 15) * 10, r: 2.6, fill: 'var(--now)' }]),
  ]);

  HUB.register({ id: 'your-shows', by: 'dommango', order: 5, group: 'shows', title: 'Your shows', does: 'Mark the ones you saw.',
    how: 'Pick the year of your first show and your home state, then tap the shows you were at.',
    art, poster, mount });
})();
