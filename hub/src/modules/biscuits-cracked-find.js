// Bisco Cracked's show search, on its shows step: one field that finds a night by its date, venue, city or year,
// the few nights that match to tap on and off, and the reader's whole list by year (date, room, town), each night one
// press from coming off again. Neither keeps a list of its own: the keys handed to render() are the step's.
(function () {
  const { el, fmt } = HUB;
  const MAX = 8;      // nights listed for one search
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  const place = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');

  // Every night with the ways a reader might write its date (2009-12-31, 12/31/2009, 12/31/09, december 31 2009)
  // beside its venue and town, folded the way the home screen's search folds them.
  function index(ctx) {
    return ctx.data.shows.map((s) => {
      const [y, m, d] = s.date.split('-').map(Number);
      const dates = [s.date, `${m}/${d}/${y}`, `${m}/${d}/${String(y).slice(2)}`, `${MONTHS[m - 1]} ${d} ${y}`];
      return { s, key: ctx.data.showKey[s.i], hay: HUB.search.fold([...dates, s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(' ')) };
    });
  }

  // A whole date, in any shape the paste box reads, names its night (both, on a date with two); anything else is
  // words that must all appear. Nights come oldest first.
  function find(ctx, rows, text) {
    const tokens = HUB.search.fold(text).trim().split(/\s+/).filter(Boolean);
    if (tokens.join('').length < 2) return [];
    const byKey = ctx.derived.showByKey();
    const dates = new Set(HUB.pasteDates(text, (k) => byKey.has(k)).keys.map((k) => k.slice(0, 10)));
    return dates.size ? rows.filter((r) => dates.has(r.s.date)) : rows.filter((r) => tokens.every((t) => r.hay.includes(t)));
  }

  function build(ctx) {
    const rows = index(ctx), byKey = ctx.derived.showByKey();
    const box = el('input', { type: 'search', id: 'ck-find', class: 'yours-box ck-find-box', autocomplete: 'off', spellcheck: 'false',
      enterkeyhint: 'search', placeholder: 'Red Rocks, 2019, 12/31/99 …' });
    const hits = el('ul', { class: 'ck-hits', 'aria-label': 'Shows that match' });
    const said = el('p', { class: 'muted ck-find-said', 'aria-live': 'polite' });
    const root = el('section', { class: 'ck-find' }, [
      el('label', { class: 'label', for: 'ck-find', text: 'Or find a show: a date, venue, city or year' }), box, said, hits]);
    let marked = new Set();

    function hit(r) {
      const tag = ctx.derived.showSuffix(r.s);
      return el('li', {}, el('button', { type: 'button', class: 'ck-hit', 'data-key': r.key, 'aria-pressed': String(marked.has(r.key)) }, [
        el('span', { class: 'num', text: r.s.date }), el('span', { text: place(r.s) + (tag ? ' · ' + tag : '') })]));
    }

    function search() {
      const text = box.value, found = find(ctx, rows, text);
      hits.replaceChildren(...found.slice(0, MAX).map(hit));
      const more = found.length - MAX;
      said.textContent = !text.trim() ? '' : !found.length ? 'No show matches that.'
        : more > 0 ? `${MAX} of ${fmt(found.length)} shows. Keep typing to narrow it.` : `${found.length} show${found.length === 1 ? '' : 's'}.`;
    }

    // keys: the reader's marked nights.
    function render(keys) {
      marked = new Set(keys);
      for (const b of hits.querySelectorAll('[data-key]')) b.setAttribute('aria-pressed', String(marked.has(b.dataset.key)));
    }

    // toggle(key) for a night pressed in the hits. Returns the way to stop listening.
    function wire(toggle) {
      const onHit = (e) => { const b = e.target.closest('[data-key]'); if (b) toggle(b.dataset.key); };
      box.addEventListener('input', search);
      hits.addEventListener('click', onHit);
      return () => { box.removeEventListener('input', search); hits.removeEventListener('click', onHit); };
    }

    return { root, box, render, wire };
  }

  // The reader's nights under their years, oldest first. A night taken off keeps its place, struck through, with Undo.
  function list(ctx) {
    const byKey = ctx.derived.showByKey(), root = el('div', { class: 'ck-list', role: 'group', 'aria-label': 'Your marked shows' });

    function night(key, off) {
      const s = ctx.data.shows[byKey.get(key)], tag = ctx.derived.showSuffix(s), town = [s.venue.city, s.venue.state].filter(Boolean).join(', ');
      const btn = off
        ? el('button', { type: 'button', class: 'ck-undo', 'data-key': key, 'aria-label': `Undo: put back ${s.date}, ${place(s)}`, text: 'Undo' })
        : el('button', { type: 'button', class: 'ck-x', 'data-key': key, 'aria-label': `Take off ${s.date}, ${place(s)}` }, [HUB.icon('close', 16)]);
      return el('li', { class: off ? 'ck-night off' : 'ck-night' }, [el('span', { class: 'num', text: s.date }),
        el('span', { class: 'ck-room' }, [el('b', { text: s.venue.name }), el('small', { text: [town, tag].filter(Boolean).join(' · ') })]),
        off ? el('span', { class: 'ck-off', text: 'Taken off' }) : null, btn]);
    }

    // keys: the marked nights; off: the ones taken off since the step opened (a Set).
    function render(keys, off) {
      const on = new Set(keys), all = [...new Set([...keys, ...off])].filter((k) => byKey.has(k)).sort((a, b) => byKey.get(a) - byKey.get(b));
      const held = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      root.replaceChildren(...[...new Set(all.map((k) => k.slice(0, 4)))].map((y) => {
        const mine = all.filter((k) => k.startsWith(y)), n = mine.filter((k) => on.has(k)).length;
        return el('section', { class: 'ck-year' }, [el('h3', {}, [y, el('span', { text: `${fmt(n)} show${n === 1 ? '' : 's'}` })]), el('ul', {}, mine.map((k) => night(k, !on.has(k))))]);
      }));
      root.hidden = !all.length;
      // The button just pressed was drawn again: focus goes on to the one now in its place.
      const again = held && root.querySelector(`[data-key="${held}"]`);
      if (again) again.focus({ preventScroll: true });
    }

    // o: { remove(key), add(key) }. Returns the way to stop listening.
    function wire(o) {
      const onClick = (e) => { const b = e.target.closest('button[data-key]'); if (b) (b.matches('.ck-undo') ? o.add : o.remove)(b.dataset.key); };
      root.addEventListener('click', onClick);
      return () => root.removeEventListener('click', onClick);
    }

    return { root, render, wire };
  }

  HUB.crackedFind = Object.freeze({ build, list, find, index });
})();
