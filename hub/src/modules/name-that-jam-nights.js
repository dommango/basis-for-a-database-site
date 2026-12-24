// Call the Jam's night step, played once the song is named or lost: the years the song was played, each with how many
// nights of it, then the chosen year's nights by month. A tap only selects a night. The bar at the foot says which
// one, and Call it settles it; No night guess goes through the same bar, since neither can be taken back. Where the
// year is known, asked for or earned by a wrong name, the list is that year's from the start.
//
// How close a pick came is worked out here too (`closeness`), for the result (name-that-jam-result.js). The page is
// name-that-jam.js and the rules name-that-jam-game.js, which also says which nights a song has (`nights`).
(function () {
  const { el } = HUB;
  const MONTHS = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
  const NONE = 'none';          // the bar is asking about giving no night
  const HOLD_MS = 600;          // how long the bar's commit button takes no press after it asks: past a double tap
  const MONTH_DAYS = 30.44;
  const DAYS_TO = 45;           // a gap shorter than this is told in days
  const MONTHS_TO = 11.5;       // and one shorter than this in months

  const plural = (n, word) => `${HUB.fmt(n)} ${word}${n === 1 ? '' : 's'}`;
  const yearOf = (s) => s.date.slice(0, 4);
  const dayOf = (s) => Math.round(Date.parse(`${s.date}T00:00:00Z`) / 86400000);

  // A night in one line. `tag` tells apart a second show on one date (core/derived.js's showSuffix), and is empty for
  // any other.
  const label = (s, tag) => `${s.date}${tag ? ` (${tag})` : ''} · ${[s.venue.name, s.venue.city].filter(Boolean).join(', ')}`;
  const where = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');

  // Shows, in date order, broken into [{ head, shows }] by `headOf`.
  function grouped(shows, headOf) {
    const out = [];
    for (const show of shows) {
      const head = headOf(show);
      if (!out.length || out[out.length - 1].head !== head) out.push({ head, shows: [] });
      out[out.length - 1].shows.push(show);
    }
    return out;
  }
  const byYear = (shows) => grouped(shows, yearOf);
  const byMonth = (shows) => grouped(shows, (s) => MONTHS[+s.date.slice(5, 7) - 1]);

  function gap(days, sameYear) {
    const months = days / MONTH_DAYS;
    if (days < DAYS_TO) return plural(days, 'day');
    return sameYear || months < MONTHS_TO ? plural(Math.round(months), 'month') : plural(Math.round(days / 365.25), 'year');
  }

  // How far a wrong pick was from the night, in words. `tours` are lists of shows (HUB.toursOf).
  function closeness(pick, answer, tours) {
    const off = dayOf(pick) - dayOf(answer);
    if (!off) return 'The right date, but the other show.';
    const sameYear = yearOf(pick) === yearOf(answer);
    const far = `${gap(Math.abs(off), sameYear)} ${off > 0 ? 'late' : 'early'}`;
    if (tours.some((t) => t.includes(pick) && t.includes(answer))) return `${far}, on the same tour.`;
    return sameYear ? `The right year, ${far}.` : `${far}.`;
  }

  // The step for one day. `nights` are the song's, `keyOf` gives each its archive key and `suffixOf` what tells it from
  // another show on its date. `state()` answers { open, known }: whether the night is what is being played, and the
  // year where it is known. onPick(key) is called with the night called, or '' for none, and onReveal() when the year
  // is asked for.
  function finder({ nights, keyOf, suffixOf, state, onPick, onReveal }) {
    const years = byYear(nights), byKey = new Map(nights.map((s) => [keyOf(s), s]));
    let year = years.length === 1 ? years[0].head : '', call = '', drawn = null, hold = 0;
    const heading = el('h2', { class: 'label nj-nh', tabindex: '-1', text: 'Which night?' });
    const says = el('p', { class: 'nj-nsay muted' });
    const pills = years.map((y) => el('button', { type: 'button', class: 'nj-nyear', 'data-year': y.head, 'aria-label': `${y.head}, ${plural(y.shows.length, 'night')}` },
      [y.head, el('small', { text: String(y.shows.length) })]));
    const shelf = el('div', { class: 'nj-nyears', role: 'group', 'aria-label': 'The years it was played' }, pills);
    const reveal = el('button', { type: 'button', class: 'link nj-nreveal', text: 'Show me the year' });
    const list = el('div', { class: 'nj-nlist', role: 'group', 'aria-label': 'The nights to pick from' });
    const none = el('button', { type: 'button', class: 'link nj-nskip', text: 'No night guess' });
    const asks = el('p', { role: 'status' });
    const yes = el('button', { type: 'button', class: 'btn nj-ncall' });
    const back = el('button', { type: 'button', class: 'btn nj-nback', text: 'Back' });
    const bar = el('div', { class: 'nj-nbar', role: 'group', 'aria-label': 'Your call' }, [asks, el('div', {}, [yes, back])]);
    const box = el('section', { class: 'nj-nights', 'aria-label': 'Which night', hidden: true }, [heading, says, shelf, reveal, list, none, bar]);

    const rowOf = (s) => {
      const tag = suffixOf(s);
      return el('button', { type: 'button', class: 'nj-night', 'data-key': keyOf(s), 'aria-pressed': 'false' },
        [el('b', { class: 'num', text: tag ? `${s.date} · ${tag}` : s.date }), el('span', { class: 'muted', text: where(s) })]);
    };
    const rowFor = (key) => [...list.children].find((x) => x.dataset.key === key);

    function drawList() {
      const { known } = state(), now = years.find((y) => y.head === year);
      drawn = `${known}|${year}`;
      says.textContent = known ? `${plural(now ? now.shows.length : 0, 'night')} of it in ${known}.`
        : `${plural(nights.length, 'night')} of it, over ${plural(years.length, 'year')}.`;
      shelf.hidden = reveal.hidden = !!known;
      for (const p of pills) p.setAttribute('aria-pressed', String(p.dataset.year === year));
      list.replaceChildren(...(now ? byMonth(now.shows).flatMap((m) => [el('h3', { class: 'label nj-nmonth', text: m.head }), ...m.shows.map(rowOf)])
        : [el('p', { class: 'muted', text: 'Pick a year to see its nights.' })]));
    }

    function drawBar() {
      bar.hidden = !call;
      for (const x of list.querySelectorAll('.nj-night')) x.setAttribute('aria-pressed', String(x.dataset.key === call));
      if (!call) { asks.replaceChildren(); return; }
      const s = byKey.get(call);
      asks.replaceChildren(...(s ? ['Your one call: ', el('b', { text: label(s, suffixOf(s)) })] : ['Give no night? The day ends here.']));
      yes.textContent = s ? 'Call it' : 'Give no night';
    }

    function render() {
      const { open, known } = state();
      box.hidden = !open;
      if (!open) return;
      if (known && year !== known) { year = known; call = ''; }
      if (drawn !== `${known}|${year}`) drawList();
      drawBar();
    }

    // The bar can open right under the press that asked for it, so its commit button waits out a double tap.
    function select(key) {
      call = key;
      yes.disabled = true;
      clearTimeout(hold);
      hold = setTimeout(() => { yes.disabled = false; }, HOLD_MS);
      drawBar();
    }

    function wire(on) {
      on(shelf, 'click', (e) => {
        const b = e.target.closest('.nj-nyear');
        if (!b || b.dataset.year === year) return;
        year = b.dataset.year;
        call = '';
        render();
      });
      on(list, 'click', (e) => {
        const b = e.target.closest('.nj-night');
        if (!b) return;
        select(b.dataset.key);
        b.scrollIntoView({ block: 'nearest', behavior: 'instant' });   // clear of the bar, by its scroll margin
      });
      on(none, 'click', () => { select(NONE); back.focus(); });
      on(back, 'click', () => {
        const from = call === NONE ? none : rowFor(call);
        select('');
        from.focus({ preventScroll: true });
      });
      on(yes, 'click', () => onPick(call === NONE ? '' : call));
      on(reveal, 'click', () => { onReveal(); heading.focus({ preventScroll: true }); });
    }

    return Object.freeze({ el: box, render, wire });
  }

  HUB.jamNights = Object.freeze({ label, where, byYear, byMonth, closeness, finder });
})();
