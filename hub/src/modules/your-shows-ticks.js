// One year's shows as a list to tick, for marking a run of nights faster than tapping dots in the mark.
(function () {
  const { el } = HUB;

  const place = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');

  // onTick(key) flips one night; render(attended, year) redraws the boxes from the saved list.
  function build(ctx, onTick) {
    const D = ctx.data, { Y0, Y1 } = ctx.derived.range();
    const yearSel = el('select', { class: 'pick', id: 'yours-tick-year', 'aria-label': 'Year to tick shows in' },
      Array.from({ length: Y1 - Y0 + 1 }, (_, i) => el('option', { value: Y0 + i, text: String(Y0 + i) })));
    const count = el('span', { class: 'muted' });
    const list = el('ul', { class: 'yours-ticks' });
    const root = el('section', { class: 'yours-tick' }, [
      el('div', { class: 'yours-tick-head' }, [el('label', { class: 'label' }, ['Tick the shows you saw in ', yearSel]), count]), list]);
    let marked = new Set(), shown = null;

    function row(s) {
      const key = D.showKey[s.i], tag = ctx.derived.showSuffix(s);
      return el('li', {}, [el('label', {}, [el('input', { type: 'checkbox', 'data-key': key }), el('span', { class: 'num', text: s.date }), el('span', { text: place(s) + (tag ? ' · ' + tag : '') })])]);
    }

    // A tick only re-reads the boxes, so the one in focus stays put; a new year rebuilds the list.
    function render(attended, year) {
      marked = new Set(attended);
      if (year != null) yearSel.value = String(year);
      if (+yearSel.value !== shown) {
        shown = +yearSel.value;
        const shows = D.shows.filter((s) => s.year === shown);
        list.replaceChildren(...(shows.length ? shows.map(row) : [el('li', { class: 'muted', text: 'No shows that year.' })]));
      }
      const boxes = [...list.querySelectorAll('input[data-key]')];
      boxes.forEach((b) => { b.checked = marked.has(b.dataset.key); });
      count.textContent = `${boxes.filter((b) => b.checked).length} of ${boxes.length} ticked`;
    }

    yearSel.addEventListener('change', () => render([...marked]));
    list.addEventListener('change', (e) => { if (e.target.dataset.key) onTick(e.target.dataset.key); });
    return { root, render };
  }

  HUB.yoursTicks = Object.freeze({ build });
})();
