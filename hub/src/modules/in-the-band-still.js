// "Still to come" on It's Good to Have You in the Band: every song played before Marlon and not yet with him, to
// search and to filter, the likeliest to come first, each with its chance (in-the-band-chance.js).
(function () {
  const { el, fmt } = HUB;
  const PAGE = 20, PHONE_PAGE = 10;
  const KINDS = Object.freeze([['all', 'All', () => true], ['original', 'Originals', (r) => r.kind === 'original'],
    ['cover', 'Covers', (r) => r.kind === 'cover'], ['once', 'Played once', (r) => r.plays === 1]]);
  const COLUMNS = ['Song', 'Times played', 'First', 'Last', 'Shows since', 'Kind', 'Chance'];
  const songs = (n) => `${fmt(n)} song${n === 1 ? '' : 's'}`;
  const cell = (cls, short, long = short) => el('td', { class: cls }, [short, long === short ? null : el('span', { class: 'still-unit', text: long })]);

  function rowOf(r, marked) {
    return el('tr', { 'data-song': r.song, class: [r.song === marked && 'on', r.plays === 1 && 'once'].filter(Boolean).join(' ') || null }, [
      el('th', { scope: 'row', text: r.title }),
      cell('n still-plays', fmt(r.plays), r.plays === 1 ? ' time' : ' times'),
      cell('still-first', r.first), cell('still-last', r.last),
      cell('n still-since', fmt(r.since), r.since === 1 ? ' show since' : ' shows since'), cell('still-kind', r.kind),
      cell('n still-chance', HUB.bandChance.words(r.chance))]);
  }

  // waiting: the songs, in the order to list them. when: the nights their chances are for, in words.
  // root: the node to put in the page. mark(song): show one song's row, whatever was being looked for, and light it.
  HUB.bandStill = function bandStill(waiting, when, isPhone) {
    let kind = 'all', whole = false, marked = null;
    const find = el('input', { type: 'search', class: 'yours-box', placeholder: 'Find a song', 'aria-label': 'Find a song still to come', autocomplete: 'off', spellcheck: 'false' });
    const kinds = el('div', { class: 'switch', role: 'group', 'aria-label': 'Which songs' }, KINDS.map(([id, name, of]) =>
      el('button', { type: 'button', 'data-kind': id, text: `${name} ${fmt(waiting.filter(of).length)}` })));
    const body = el('tbody'), count = el('span', { class: 'muted', 'aria-live': 'polite' }), more = el('button', { type: 'button', class: 'link' });
    const table = el('table', { class: 'still-list' }, [
      el('thead', {}, el('tr', {}, COLUMNS.map((name, i) => el('th', { scope: 'col', class: i === 1 || i === 4 || i === 6 ? 'n' : null, text: name })))), body]);

    function draw() {
      const wanted = find.value.trim().toLowerCase();
      const rows = waiting.filter(KINDS.find(([id]) => id === kind)[2]).filter((r) => r.title.toLowerCase().includes(wanted));
      const page = Math.max(isPhone() ? PHONE_PAGE : PAGE, rows.findIndex((r) => r.song === marked) + 1), shown = whole ? rows : rows.slice(0, page);
      body.replaceChildren(...shown.map((r) => rowOf(r, marked)));
      table.hidden = !rows.length;
      count.textContent = !rows.length ? 'No song still to come matches.' : shown.length < rows.length ? `${fmt(shown.length)} of ${fmt(rows.length)}` : songs(rows.length);
      more.hidden = shown.length === rows.length;
      more.textContent = `Show all ${fmt(rows.length)}`;
      for (const b of kinds.children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    }
    find.addEventListener('input', () => { whole = false; draw(); });
    kinds.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kind]');
      if (b) { kind = b.dataset.kind; whole = false; draw(); }
    });
    more.addEventListener('click', () => { whole = true; draw(); });
    draw();

    const root = el('section', { class: 'still', 'aria-labelledby': 'still-h' }, [
      el('h2', { id: 'still-h', class: 'still-h', text: 'Still to come' }),
      el('p', { class: 'band-lead' }, [el('b', { text: songs(waiting.length) }), ' the band played before Marlon and has not yet played with him, the likeliest first. ',
        'The chance beside each is an estimate, from the setlists alone, that they play it ', ...when.split(/(\d{4}-\d\d-\d\d)/).map((part, i) => (i % 2 ? el('span', { class: 'still-day', text: part }) : part)), '.']),
      el('div', { class: 'still-find' }, [find, kinds]), table, el('p', { class: 'band-acts' }, [count, more])]);
    return Object.freeze({ root, draw,
      mark(song) {
        marked = song;
        if (song != null) { kind = 'all'; find.value = ''; }
        draw();
      } });
  };
})();
