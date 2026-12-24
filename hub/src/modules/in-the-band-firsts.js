// The first times of It's Good to Have You in the Band as lists: the latest, all of them, one night's, and while
// it plays the song that just lit up over the ones before it.
(function () {
  const { el, fmt } = HUB;
  const BEFORE = 6;
  const shows = (n) => `${fmt(n)} show${n === 1 ? '' : 's'}`;
  const square = (row) => el('i', { class: 'band-key ' + row.kind });

  // When the band last played it, as a first time's own line.
  function story(row) {
    if (row.kind === 'debut') return 'the band’s first time ever';
    if (row.kind === 'bust') return `bust-out · first since ${row.last.date} · ${shows(row.away)} without it`;
    return `last played ${row.last.date}${row.guest ? `, ${row.guest} on drums` : ''}`;
  }
  const item = (ctx, row, dated) => el('li', {}, [square(row), dated ? el('span', { class: 'band-date', text: row.show.date }) : null,
    el('span', { class: 'band-name', text: ctx.data.songs[row.song].title }), el('span', { class: 'band-story ' + row.kind, text: story(row) })]);
  const list = (ctx, rows, dated = true) => el('ol', { class: 'band-rows' }, rows.map((r) => item(ctx, r, dated)));
  const label = (text) => el('h2', { class: 'label', text });
  const act = (name, text) => el('button', { type: 'button', class: 'link', 'data-act': name, text });

  // The newest first; first times of one night keep the night's order.
  const latest = ({ firsts }, many) => [...firsts].reverse().flat().slice(0, many);

  HUB.bandFirsts = Object.freeze({
    // many: how many of the latest to list.
    resting(ctx, facts, whole, many) {
      return [label(whole ? `All ${facts.all.length} first times, first to latest` : 'The latest first times'),
        list(ctx, whole ? facts.all : latest(facts, many)),
        facts.all.length > many ? el('p', { class: 'band-acts' }, act('whole', whole ? 'Show only the latest' : `Show all ${facts.all.length}, first to latest`)) : null];
    },
    night(ctx, facts, n) {
      const show = facts.shows[n], rows = facts.firsts[n], played = facts.songs(show).length;
      return [el('p', { class: 'label', text: `Show ${n + 1} with Marlon` }),
        el('h2', { class: 'band-night', text: `${show.date} · ${HUB.bandFirsts.place(show)}` }),
        el('p', { class: 'band-lead' }, [el('b', { text: rows.length ? `${rows.length} first time${rows.length === 1 ? '' : 's'} with Marlon` : 'No first times with Marlon' }),
          ` of the ${played} song${played === 1 ? '' : 's'} played. That made ${facts.sofar[n]}.`]),
        rows.length ? list(ctx, rows, false) : null,
        el('p', { class: 'band-acts' }, [act('open', 'Open this night →'), act('back', 'Back to the latest first times')])];
    },
    // The song that just lit up. A night with no first time keeps the last one up.
    now(ctx, facts, at) {
      const { row } = facts.steps.slice(0, at + 1).findLast((s) => s.row);
      return [el('p', { class: 'label', }, ['First time with Marlon · ', el('span', { class: 'rot-date', text: row.show.date })]),
        el('p', { class: 'band-song' }, [square(row), el('span', { text: ctx.data.songs[row.song].title })]),
        el('p', { class: 'band-story ' + row.kind, text: story(row) })];
    },
    before(ctx, facts, at) {
      const lit = facts.steps.slice(0, at + 1).filter((s) => s.row).map((s) => s.row).reverse().slice(1, BEFORE + 1);
      return lit.length ? [label('Just before'), list(ctx, lit)] : [];
    },
    place: ({ venue }) => [venue.name, venue.city, venue.state].filter(Boolean).join(', '),
  });
})();
