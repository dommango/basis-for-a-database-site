// The nights the reader was at, kept in this browser under long-segue:yours (the first name of Your shows, whose
// marking now lives in Bisco Cracked) beside that view's two old answers, kept as they were. Bisco Cracked's shows
// step, Inside one show and Every show's panel all read and write this one list; it never goes in the address bar
// or off the page.
(function () {
  const { el } = HUB;
  const KEY = 'yours';
  const FRESH = { year: 1999, state: 'NY', attended: [] };

  function load() {
    try {
      const o = JSON.parse(HUB.storage.get(KEY) || '{}');
      return { year: +o.year || FRESH.year, state: o.state || FRESH.state, attended: Array.isArray(o.attended) ? o.attended : [] };
    } catch (e) { return { ...FRESH }; }
  }
  function save(st) { HUB.storage.set(KEY, JSON.stringify(st)); }

  const has = (key) => load().attended.includes(key);

  // Marks or unmarks one night and says whether it is now marked. Anything else in the saved list stays as it was.
  function toggle(key) {
    const st = load(), on = !st.attended.includes(key);
    save({ ...st, attended: on ? [...st.attended, key] : st.attended.filter((k) => k !== key) });
    return on;
  }

  // An "I was there" button for one night; press() on a click flips it and the saved list together.
  function button(key) {
    const b = el('button', { type: 'button', class: 'btn was-there', text: 'I was there' });
    show(b, key);
    return b;
  }
  function show(b, key) {
    b.dataset.mark = key;
    b.setAttribute('aria-pressed', String(has(key)));
  }
  function press(b) { b.setAttribute('aria-pressed', String(toggle(b.dataset.mark))); }

  HUB.attended = Object.freeze({ load, save, has, toggle, button, show, press });
})();
