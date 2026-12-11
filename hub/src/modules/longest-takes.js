// The longest versions on tape: a list that reads the track lengths back as a ranking.
// With a song chosen in the catalogue it ranks that song's own takes; with none it is the top of
// the Record book's Longest versions board, each song's longest with the jams and scores left
// out, so the two agree on what a version is. A chosen song's disc (core/song-disc.js) heads it.
(function () {
  const { el, mmss, fmt } = HUB;
  const ROWS = 8;
  const SOURCE = 'Lengths are discobiscuits.net\'s own, with relisten.net\'s tape standing in where the source gives none.';

  HUB.longestTakes = function longestTakes(ctx) {
    const heading = el('div', { class: 'label' });
    const debutLine = el('p', { class: 'muted takes-debut' });
    const note = el('p', { class: 'muted takes-note' });
    const site = el('a', { class: 'link takes-site', target: '_blank', rel: 'noopener', text: 'Lyrics and notes on discobiscuits.net' });
    const list = el('ol', { class: 'takes-list' });
    const disc = el('span', { class: 'takes-disc' });
    const head = el('div', { class: 'takes-head' }, [disc, el('div', {}, [heading, debutLine])]);
    const root = el('div', { class: 'takes', 'data-tip-anchor': '' }, [head, site, note, list]);
    let rows = [];

    // "Debut: 2000-12-28, Wetlands… · Last: …", from the setlists (songNights), not upstream.
    // A song whose only known appearances start in 1995–98 gets the caveat: many shows from
    // those years have no setlist at all, so an early "debut" may not be the song's real first.
    function debutText(song) {
      const nights = ctx.derived.songNights().get(song);
      if (!nights) return '';
      const at = (show) => [show.venue.name, show.venue.city].filter(Boolean).join(', ');
      const early = nights.debut.year >= 1995 && nights.debut.year <= 1998;
      return `Debut: ${nights.debut.date}, ${at(nights.debut)}${early ? ' (first known setlist)' : ''} · `
        + `Last: ${nights.last.date}, ${at(nights.last)}`;
    }

    function render(song) {
      const named = song != null;
      rows = named ? ctx.derived.longest(song, ROWS) : ctx.derived.records.longestVersions().slice(0, ROWS);
      heading.textContent = named ? `The longest ${ctx.data.songs[song].title} on tape` : 'The longest versions on tape';
      debutLine.textContent = named ? debutText(song) : '';
      disc.replaceChildren(...(named ? [HUB.songDisc.make(ctx, song, HUB.songDisc.SIZE.header, true)] : []));
      site.hidden = !named;
      if (named) site.href = ctx.data.songs[song].page;
      const t = ctx.derived.timed();
      const timedTakes = named ? (ctx.derived.takes().get(song) || []).length : 0;
      const performances = named ? ctx.derived.entries().get(song) || 0 : 0;
      note.textContent = named && !rows.length
        ? 'Neither discobiscuits.net nor relisten.net has a length for this song, so there is nothing to rank.'
        : named
          ? `Every take with a length, longest first. Click one to open that night with the playhead on the song. ${fmt(timedTakes)} of ${fmt(performances)} performances are on tape. ${SOURCE}`
          : `Each song's own longest version, longest first, with the jams and scores left out, as the Record book ranks them. Lengths cover ${fmt(t.shows)} shows, so a take from any other night cannot appear. ${SOURCE}`;
      list.replaceChildren(...rows.map((take, i) => el('li', {}, el('button', { type: 'button', class: 'takes-row', 'data-i': i }, [
        el('span', { class: 'rk num', text: String(i + 1) }),
        el('span', { class: 'tt', text: named ? take.show.date : ctx.data.songs[take.show.tracks[take.k].song].title }),
        el('span', { class: 'tv', text: (named ? [take.show.venue.name, take.show.venue.city].filter(Boolean).join(', ') : take.show.date)
          + (take.relisten ? ` · ${HUB.FROM_RELISTEN}` : '') }),
        el('span', { class: 'ts num', text: mmss(take.secs) }),
      ]))));
    }

    // The rows behave like every other show list in the hub: preview on hover, load on click.
    function wire(on) {
      const rowAt = (e) => {
        const b = e.target.closest('.takes-row');
        return b ? rows[+b.dataset.i] : null;
      };
      on(list, 'click', (e) => {
        const take = rowAt(e);
        if (take) HUB.hub.openShow(take.show.i, take.k);
      });
      on(list, 'pointermove', (e) => {
        const take = HUB.env.finePointer ? rowAt(e) : null;
        if (!take) { HUB.preview.hide(); return; }
        const title = ctx.data.songs[take.show.tracks[take.k].song].title;
        HUB.preview.float(take.show, ctx, e, `${title} · ${mmss(take.secs)}${take.relisten ? ` (${HUB.FROM_RELISTEN})` : ''} · ${take.show.date}`);
      });
      on(list, 'pointerleave', () => HUB.preview.hide());
    }

    return { root, render, wire };
  };
})();
