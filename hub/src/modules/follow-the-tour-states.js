// Follow the Tour's States lens: where they played over a span of years, state by state.
//
// The map's own outlines are shaded by how many shows each state, province or country hosted
// between two dates: whole years from the From and To pickers, or an era's first and last show
// from the era switch. A state picked on the map or in the ranked list (the ranked list is also
// the keyboard's way in, and the easier one on a phone, where small states are small targets)
// narrows the panels under the stage to its best-rated nights and its multi-night stands.
// A show is counted under the state the archive files it in, placed on the map or not.
(function () {
  const { el, svg, fmt } = HUB;
  const BEST = 8;            // best-rated nights listed for a picked state
  const MIN_VOTES = 5;       // ratings a night needs before it is ranked
  const NAMES = { MEX: 'Mexico', DOM: 'Dominican Rep.', JAM: 'Jamaica', NLD: 'Netherlands', ISL: 'Iceland', GBR: 'UK', JPN: 'Japan',
    DEU: 'Germany', DNK: 'Denmark', SWE: 'Sweden' };

  const nameOf = (key) => NAMES[key] || key;
  const plural = (n, one) => `${fmt(n)} ${one}${n === 1 ? '' : 's'}`;

  function yearPicker(id, label, Y0, Y1, value) {
    const years = Array.from({ length: Y1 - Y0 + 1 }, (_y, k) => Y0 + k);
    const sel = el('select', { class: 'pick', id, 'aria-label': label }, years.map((y) => el('option', { value: y, text: String(y) })));
    sel.value = String(value);
    return sel;
  }

  // `geo` is the map group the outlines are drawn in, so the shading rides the camera with them.
  HUB.tourStates = function tourStates(ctx, story, geo, onChange) {
    const { TILES, placeKey } = HUB.dotLayouts;
    const BASE = HUB.tourMapBase;
    const { Y0, Y1 } = ctx.derived.range();
    const firstShape = new Map();
    for (const t of story.towns) if (t.shape && !firstShape.has(t.place)) firstShape.set(t.place, t.shape);
    const owners = new Map();
    for (const outline of firstShape.values()) owners.set(outline, (owners.get(outline) || 0) + 1);
    const shapeOf = new Map([...firstShape].filter(([, outline]) => owners.get(outline) === 1));
    const s = { a: `${Y0}-01-01`, b: `${Y1}-12-31`, pick: null, counts: new Map(), shows: [] };

    const shades = svg('g', { class: 'ftt-shades' });
    const picked = svg('path', { class: 'ftt-picked', d: '' });
    geo.append(shades, picked);
    const shadeEls = new Map();
    function shadeEl(key) {
      if (!shadeEls.has(key)) {
        const [layer, n] = shapeOf.get(key).split(':');
        const node = svg('path', { class: 'ftt-shade', 'data-k': key, d: BASE.shapePath(layer, +n) });
        shades.append(node);
        shadeEls.set(key, node);
      }
      return shadeEls.get(key);
    }

    const fromSel = yearPicker('ftt-from', 'From year', Y0, Y1, Y0);
    const toSel = yearPicker('ftt-to', 'To year', Y0, Y1, Y1);
    const eras = HUB.eraSwitch(ctx, (a, b) => setDates(a, b));
    const controls = el('div', { class: 'ftt-span' }, [
      el('label', { class: 'ftt-jump' }, ['Years ', fromSel, ' to ', toSel]), eras.root,
      el('p', { class: 'muted ftt-era-note', text: 'Era dates are kept by hand from show pages and press, not read off the archive.' })]);

    const rankHead = el('div', { class: 'label' }), rank = el('ol', { class: 'ftt-rank' });
    const bestHead = el('div', { class: 'label' }), best = el('ol', { class: 'ftt-best' });
    const runHead = el('div', { class: 'label' });
    const runSel = el('select', { class: 'pick', id: 'ftt-run', 'aria-label': 'Choose a multi-night stand' });
    const runList = el('div', { class: 'ftt-run' });
    const panels = el('div', { class: 'ftt-panels' }, [
      el('section', {}, [rankHead, rank]), el('section', {}, [bestHead, best]), el('section', {}, [runHead, runSel, runList])]);

    const inside = (show) => show.date >= s.a && show.date <= s.b;
    const wholeYears = () => s.a.endsWith('-01-01') && s.b.endsWith('-12-31');
    // Whole years read as years; an era's nights read as its first and last dates.
    function spanText() {
      const from = s.a.slice(0, 4), to = s.b.slice(0, 4);
      if (wholeYears()) return from === to ? from : `${from}–${to}`;
      return `${s.a} to ${s.b}`;
    }

    function tally() {
      s.shows = ctx.derived.countable().filter(inside);
      s.counts = new Map();
      for (const show of s.shows) { const k = placeKey(show); if (k !== '?') s.counts.set(k, (s.counts.get(k) || 0) + 1); }
    }

    function shade() {
      const max = Math.max(1, ...s.counts.values());
      for (const key of shapeOf.keys()) {
        const n = s.counts.get(key) || 0;
        if (!n && !shadeEls.has(key)) continue;
        const node = shadeEl(key);
        node.classList.toggle('on', n > 0);
        node.style.setProperty('--f', n ? (0.18 + 0.82 * Math.sqrt(n / max)).toFixed(3) : '0');
      }
      const [layer, n] = s.pick && shapeOf.has(s.pick) ? shapeOf.get(s.pick).split(':') : [];
      picked.setAttribute('d', layer ? BASE.shapePath(layer, +n) : '');
    }

    function listRank() {
      const rows = [...s.counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
      const top = rows.length ? rows[0][1] : 1;
      rankHead.textContent = `Where they played, ${spanText()}`;
      // The list is drawn afresh, so a reader picking from the keyboard keeps their place in it.
      const held = rank.contains(document.activeElement) ? document.activeElement.dataset.k : null;
      rank.replaceChildren(...rows.map(([key, n]) => el('li', { class: key === s.pick ? 'on' : '' }, [
        el('button', { type: 'button', class: 'link', 'data-k': key, 'aria-pressed': String(key === s.pick), text: nameOf(key) }),
        el('i', { style: `width:${(100 * n / top).toFixed(1)}%` }), el('span', { class: 'num', text: fmt(n) })])));
      if (held) rank.querySelector(`[data-k="${held}"]`)?.focus();
    }

    function listBest() {
      if (!s.pick) {
        bestHead.textContent = 'Best-rated nights';
        best.replaceChildren(el('li', { class: 'muted', text: 'Pick a state on the map or in the list.' }));
        return;
      }
      const shows = s.shows.filter((show) => placeKey(show) === s.pick);
      const top = shows.filter((show) => show.votes >= MIN_VOTES && show.tracks.length).sort((x, y) => y.avg - x.avg).slice(0, BEST);
      bestHead.textContent = `${nameOf(s.pick)} · best-rated of ${plural(shows.length, 'show')} · click to open`;
      best.replaceChildren(...top.map((show) => el('li', {}, el('button', { type: 'button', class: 'link', 'data-i': show.i,
        text: `${show.date} · ${show.venue.name} · ${show.avg.toFixed(2)}` }))));
    }

    // The stands inside the span, the picked state's only when one is picked, longest first.
    function listRuns() {
      const runs = ctx.derived.runs().filter((r) => r.from >= s.a && r.to <= s.b && (!s.pick || placeKey(r.shows[0]) === s.pick))
        .sort((x, y) => y.nights - x.nights || (x.from < y.from ? -1 : 1));
      runHead.replaceChildren(`${fmt(runs.length)} multi-night stands${s.pick ? ' in ' + nameOf(s.pick) : ''} (`, HUB.term('run'), 's) · click a night to open it');
      runSel.replaceChildren(...runs.map((r) => el('option', { value: r.i, text: `${r.nights} nights · ${r.venue.name} · ${r.from}` })));
      runSel.hidden = !runs.length;
      showRun(runs[0] || null);
    }

    function showRun(run) {
      if (!run) { runList.replaceChildren(); return; }
      runSel.value = String(run.i);
      const nights = run.shows.map((show, k) => {
        const text = `Night ${k + 1} · ${show.date}${show.votes ? ' · ' + show.avg.toFixed(2) : ''}`;
        return el('li', {}, show.tracks.length ? el('button', { type: 'button', class: 'link', 'data-i': show.i, text })
          : el('span', { class: 'muted', text: text + ' · no setlist' }));
      });
      runList.replaceChildren(el('div', { class: 'num', text: `${run.nights} nights · ${run.from} to ${run.to}` }),
        el('div', { class: 'muted', text: [run.venue.name, run.venue.city, run.venue.state].filter(Boolean).join(', ') }),
        el('ol', {}, nights));
    }

    function render() {
      tally();
      if (s.pick && !s.counts.has(s.pick)) s.pick = null;
      shade();
      listRank();
      listBest();
      listRuns();
      fromSel.value = s.a.slice(0, 4);
      toSel.value = s.b.slice(0, 4);
      eras.sync(s.a, s.b);
      onChange();
    }

    function setDates(a, b) { s.a = a; s.b = b; render(); }
    function setYears(from, to) { setDates(`${Math.min(from, to)}-01-01`, `${Math.max(from, to)}-12-31`); }
    function pick(key) { s.pick = key && s.counts.has(key) ? key : null; render(); }
    // A press on the state already picked lets it go.
    const toggle = (key) => pick(key === s.pick ? null : key);

    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const years = () => setYears(+fromSel.value, +toSel.value);
    on(fromSel, 'change', years);
    on(toSel, 'change', years);
    on(rank, 'click', (e) => { const b = e.target.closest('[data-k]'); if (b) toggle(b.dataset.k); });
    on(panels, 'keydown', (e) => { if (e.key === 'Escape' && s.pick) pick(null); });
    on(runSel, 'change', () => showRun(ctx.derived.runs()[+runSel.value]));
    on(panels, 'click', (e) => { const b = e.target.closest('[data-i]'); if (b) HUB.hub.openShow(+b.dataset.i); });

    render();
    return Object.freeze({
      controls, panels, setDates, setYears, pick, toggle, render, spanText, nameOf,
      get: () => ({ a: s.a, b: s.b, pick: s.pick, shows: s.shows.length, places: [...s.counts.keys()].filter((k) => TILES[k]).length, counts: s.counts }),
      // A shade's key, when the reader pressed one on the map.
      keyAt: (node) => { const g = node && node.closest('.ftt-shade'); return g ? g.dataset.k : null; },
      tipRows(key) { const n = s.counts.get(key) || 0; return [[nameOf(key), ''], ['', `${plural(n, 'show')}, ${spanText()}`]]; },
      // The state that hosted the most shows in the span, and the longest stand in it.
      top: () => [...s.counts].reduce((x, y) => (y[1] > x[1] ? y : x), ['', 0]),
      showRun,
      destroy() { off.forEach((f) => f()); },
    });
  };
})();
