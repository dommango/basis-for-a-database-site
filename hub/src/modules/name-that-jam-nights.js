// Call the Jam's night list: real nights, one of which is the night the day's take was taped on. The reader picks
// one of them, and never types one, so the question stays "which of these nights?" however many there are. Until the
// song is named or lost they are every night in the archive, and nothing here, the count and the wording included,
// may say anything about the song; after it they are the nights that song was played.
//
// It is the song search again, pointed at nights: the same box, the same rows (classes of its own, styled with the
// song's, so neither finder's buttons answer to the other's selectors) and the same loose reading of what was typed
// (name-that-jam-names.js's `fold`, so case, accents, apostrophes and full stops don't count and the words may come
// in any order). A night answers to its date, venue, city and state, so "portland", "crystal ball" or
// "2001-11" all find it; a month or a whole date typed the archive's way finds only the nights in it. Asking for the year fills the box with it. Rows are grouped by year, so even an
// unfiltered list reads as a shelf rather than a wall. One pick per day; once it is made, or the reader asks for no
// night and says so twice, the list goes and what it was is shown with the rest of the day's result.
//
// The page is name-that-jam.js; which nights are listed at all is a rule, so it lives in name-that-jam-game.js
// (`listed`).
(function () {
  const { el, fmt } = HUB;

  // A month or a whole date at the start of a typed word, as the archive writes them.
  const TYPED_DATE = /^\d{4}-\d{2}(?!\d)(?:-\d{2}(?!\d))?/;

  // A night as the reader reads it once it is picked and on the end screen. `tag` tells apart a second show on one
  // date (core/derived.js's showSuffix), and is empty for any other.
  const label = (s, tag) => `${s.date}${tag ? ` (${tag})` : ''} · ${[s.venue.name, s.venue.city].filter(Boolean).join(', ')}`;
  const where = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');

  // What a row answers to, read as loosely as a song title is.
  const haystack = (s) => HUB.jamNames.fold([s.date, s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(' '));

  // The nights `text` could mean: those whose date starts with every date typed, and that every other typed word is
  // somewhere in. An empty box lists them all.
  function narrow(rows, text) {
    const words = text.trim().split(/\s+/);
    const dates = words.map((w) => (w.match(TYPED_DATE) || [''])[0]);
    const typed = HUB.jamNames.fold(words.map((w) => w.replace(TYPED_DATE, '')).join(' ')).split(' ').filter(Boolean);
    return rows.filter((x) => dates.every((d) => x.show.date.startsWith(d)) && typed.every((t) => x.hay.includes(t)));
  }

  // The rows broken into [{ head, rows }] by year, in the order they came.
  function grouped(rows) {
    const out = [];
    for (const x of rows) {
      const head = String(x.show.year);
      if (!out.length || out[out.length - 1].head !== head) out.push({ head, rows: [] });
      out[out.length - 1].rows.push(x);
    }
    return out;
  }

  // The list for one day. `nights` are all the shows a pick may name, `listed()` those of them to pick from now, and
  // `keyOf` gives each its archive key and `suffixOf` what tells it from another show on its date; `state()` answers { open, settled, over, picked, right, skip } — whether a
  // pick can still be made, whether the song is named or lost, whether the day is over, the key picked, whether it
  // was the night, and whether the reader asked for none. `onPick(key)` is called with the key tapped, or '' for no night.
  function finder({ nights, listed, keyOf, suffixOf, state, onPick }) {
    let drawnSettled = null; // whether the song was settled when the list was last drawn
    let asking = false;      // whether the reader has asked for no night and not yet said they are sure
    const rows = nights.map((show) => Object.freeze({ show, key: keyOf(show), tag: suffixOf(show), hay: haystack(show) }));
    const heading = el('h2', { class: 'label nj-nh', text: 'Which night is it?' });
    const says = el('p', { class: 'nj-nsay muted' });
    const find = el('input', { type: 'text', class: 'nj-nfind', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Find the night', placeholder: 'Venue, city or date' });
    const list = el('div', { class: 'nj-nlist', role: 'group', 'aria-label': 'The nights to pick from' });
    const none = el('button', { type: 'button', class: 'link nj-nskip', text: 'No night guess' });
    // Giving no night can't be taken back, so the first press only asks.
    const giveUp = el('button', { type: 'button', class: 'btn nj-ngive', text: 'Give no night' });
    const keep = el('button', { type: 'button', class: 'link nj-nkeep', text: 'Keep looking' });
    const sure = el('div', { class: 'nj-nsure', role: 'group', 'aria-label': 'Give no night?', hidden: true }, [
      el('p', { text: 'Finish without a night? You can’t pick one for this jam afterwards.' }), giveUp, keep]);
    // What the pick turned out to be. It belongs with the rest of the day's result, so the page places it there.
    const said = el('p', { class: 'nj-nmine' });
    const box = el('section', { class: 'nj-nights', 'aria-label': 'Which night' }, [heading, says, find, list, none, sure]);

    const rowOf = (x) => el('button', { type: 'button', class: 'nj-night', 'data-key': x.key },
      [el('span', { text: x.tag ? `${x.show.date} · ${x.tag}` : x.show.date }), el('span', { class: 'nj-nwhere mono muted', text: where(x.show) })]);

    function draw() {
      const { settled } = state(), now = new Set(listed());
      const pool = rows.filter((x) => now.has(x.show)), shown = narrow(pool, find.value);
      drawnSettled = settled;
      list.replaceChildren(...(shown.length
        ? grouped(shown).flatMap((g) => [el('p', { class: 'nj-nyear label', text: g.head }), ...g.rows.map(rowOf)])
        : [el('p', { class: 'muted', text: settled ? 'No night of this song reads like that.' : 'No night reads like that.' })]));
      says.textContent = shown.length === pool.length
        ? `${fmt(pool.length)} night${pool.length === 1 ? '' : 's'} ${settled ? 'this song was played' : 'in the archive'}. One of them is the tape.`
        : `${fmt(shown.length)} of ${fmt(pool.length)} nights.`;
    }

    // What the pick was, written into `said`. While the song is open it only repeats the pick back, right or wrong,
    // since a verdict on the night would say something about the song.
    function fill(s) {
      const mine = rows.find((x) => x.key === s.picked), read = mine ? label(mine.show, mine.tag) : s.picked;
      said.replaceChildren(...(s.skip ? ['You gave no night.']
        : !s.settled ? ['You picked ', el('b', { text: read }), '.']
        : s.right ? ['You had the night: ', el('b', { text: read }), '.']
          : ['You said ', el('s', { text: read }), '.']));
    }

    // The list while a pick can be made; after it, what the pick was, standing where the list did until the day is
    // over and the page takes the line for the end (`result`), leaving nothing here to show.
    function render() {
      const s = state();
      for (const n of [says, find, list]) n.hidden = !s.open;
      none.hidden = !s.open || asking;
      sure.hidden = !s.open || !asking;
      if (s.open) { box.hidden = false; if (drawnSettled !== s.settled) draw(); return; }
      fill(s);
      if (!s.over) box.append(said);
      box.hidden = s.over;
    }

    // The line for the end of the day, which moves out of the list's place; null while the list is still open.
    function result() {
      const s = state();
      if (s.open) return null;
      fill(s);
      return said;
    }

    function ask(now) {
      asking = now;
      render();
      (now ? keep : none).focus();
    }

    function wire(on) {
      on(find, 'input', draw);
      on(list, 'click', (e) => { const b = e.target.closest('.nj-night'); if (b) onPick(b.dataset.key); });
      on(none, 'click', () => ask(true));
      on(keep, 'click', () => ask(false));
      on(giveUp, 'click', () => onPick(''));
    }

    // What the year, once the reader asks for it, puts in the box for them. A box they have already typed in is
    // their own, and is left alone.
    function narrowTo(text) {
      if (find.value.trim()) return;
      find.value = text;
      draw();
    }

    return Object.freeze({ el: box, render, result, wire, narrowTo });
  }

  HUB.jamNights = Object.freeze({ label, where, haystack, narrow, grouped, finder });
})();
