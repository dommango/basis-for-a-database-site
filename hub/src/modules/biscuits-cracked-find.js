// Bisco Cracked's show search, on its shows step: one field that finds a night by its date, venue, city or year,
// the few nights that match to tap on and off, and the reader's marked nights as small chips, each one press from
// coming off again. It keeps no list of its own: has(key) and the keys handed to render() are the step's.
(function () {
  const { el, fmt } = HUB;
  const MAX = 8;      // nights listed for one search
  const CHIPS = 12;   // chips shown before the rest fold away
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
    const chips = el('ul', { class: 'ck-chips', 'aria-label': 'Your marked shows' });
    const root = el('section', { class: 'ck-find' }, [
      el('label', { class: 'label', for: 'ck-find', text: 'Or find a show: a date, venue, city or year' }), box, said, hits, chips]);
    let marked = new Set(), unfolded = false;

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

    function chip(key) {
      const s = ctx.data.shows[byKey.get(key)];
      return el('li', {}, el('button', { type: 'button', class: 'ck-chip-x', 'data-key': key, 'aria-label': `Take off ${s.date}, ${place(s)}` }, [
        el('span', { class: 'num', text: key }), el('span', { 'aria-hidden': 'true', text: '×' })]));
    }

    // keys: the reader's marked nights, in the order they were marked. Chips go oldest night first.
    function render(keys) {
      marked = new Set(keys);
      const shown = keys.filter((k) => byKey.has(k)).sort((a, b) => byKey.get(a) - byKey.get(b));
      const folded = !unfolded && shown.length > CHIPS;
      const rest = el('li', {}, el('button', { type: 'button', class: 'link ck-chips-more', text: `+${fmt(shown.length - CHIPS)} more` }));
      chips.replaceChildren(...(folded ? [...shown.slice(0, CHIPS).map(chip), rest] : shown.map(chip)));
      chips.hidden = !shown.length;
      for (const b of hits.querySelectorAll('[data-key]')) b.setAttribute('aria-pressed', String(marked.has(b.dataset.key)));
    }

    // o: { toggle(key) for a night in the list, remove(key, keyboard) for a chip, keyboard when it was pressed from the
    // keyboard }. Returns the way to stop listening.
    function wire(o) {
      const onHit = (e) => { const b = e.target.closest('[data-key]'); if (b) o.toggle(b.dataset.key); };
      const onChip = (e) => {
        if (e.target.closest('.ck-chips-more')) { unfolded = true; render([...marked]); return; }
        const b = e.target.closest('[data-key]');
        if (b) o.remove(b.dataset.key, b.matches(':focus-visible'));
      };
      box.addEventListener('input', search);
      hits.addEventListener('click', onHit);
      chips.addEventListener('click', onChip);
      return () => { box.removeEventListener('input', search); hits.removeEventListener('click', onHit); chips.removeEventListener('click', onChip); };
    }

    return { root, box, render, wire };
  }

  HUB.crackedFind = Object.freeze({ build, find, index });
})();
