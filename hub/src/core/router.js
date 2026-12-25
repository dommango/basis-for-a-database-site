// Addresses. No hash is the home screen; #about is the notes on the data and #dictionary the data dictionary; #connections is a view;
// #one-show-1999-05-11(-2) is a view with a night loaded; #follow-the-tour-2001 is a view on one
// year; #connections/i-man is the Segue Network with a song picked, by its slug on discobiscuits.net, and the bar then
// shows the view's own address; #sixer-card-rules is the Sixer Card's own rules page, address-only like About and Release notes.
// Opening a page adds a history entry, so the browser's Back button returns to where the reader was.
(function () {
  const { el } = HUB;
  const RE = /^([a-z]+(?:-[a-z]+)*?)(?:-(\d{4}-\d{2}-\d{2})(?:-([12]))?|-(\d{4}))?$/;
  const SHOW_VIEWS = new Set(['one-show', 'every-show']);
  const YEAR_VIEWS = new Set(['follow-the-tour']);
  const SONG_VIEW = /^connections\/([a-z0-9-]+)$/;
  // Addresses from before the views were renamed, kept so links already shared still land.
  const OLD_NAMES = Object.freeze({ inverted: 'one-show', web: 'connections', lifespans: 'timelines', road: 'tour-map', silence: 'bust-outs',
    gaps: 'bust-outs', rotation: 'top-songs', yours: 'your-shows', climb: 'segues-by-year', 'guess-trend': 'segues-by-year',
    call: 'segue-chains', 'guess-song': 'segue-chains', 'show-fingerprints': 'every-show' });
  // Addresses of views that have gone, and the step of the view that does their job now: marking the shows you were
  // at moved from Your shows into Bisco Cracked, and Tour map's states, tours and stands into Follow the Tour's
  // States lens, whose address the bar then shows. #road still lands: its old name leads to tour-map, then here.
  // Bust-outs has no heir of its own; Song timelines, which shows how long each song was away, is the nearest thing to it.
  const MOVED = Object.freeze({ 'your-shows': Object.freeze({ id: 'biscuits-cracked', step: 'shows' }),
    'tour-map': Object.freeze({ id: 'follow-the-tour', step: 'states' }), 'bust-outs': Object.freeze({ id: 'timelines' }) });
  // Addresses that open a view on one of its steps: a link to them lands there, and the bar then shows the view's own address.
  const STEPS = Object.freeze({ 'call-the-jam-all-time': Object.freeze({ id: 'jam-boards', step: 'all-time' }),
    // Where the skeleton's script leaves the address once it has taken a moved game out of it (hub/skeleton.mjs).
    'move-jam-open': Object.freeze({ id: 'move-jam', step: 'open' }) });
  const HOME = Object.freeze({ page: 'home' });
  let ctx = null;
  let counted = null;

  function parse(hash) {
    const name = hash.replace(/^#/, '');
    if (name === 'about') return { page: 'about', notice: null };
    if (name === 'dictionary') return { page: 'dictionary', notice: null };
    if (name === 'whats-new') return { page: 'whats-new', notice: null };
    if (name === 'sixer-card-rules') return { page: 'sixer-card-rules', notice: null };
    const picked = SONG_VIEW.exec(name);
    if (picked) {
      const song = ctx.data.songs.findIndex((s) => HUB.drumJam.isSong(s) && slugOf(s) === picked[1]);
      return { page: 'view', id: 'connections', show: null, year: null, song: song < 0 ? null : song,
        notice: song < 0 ? `No song at "#${name}" in the archive.` : null };
    }
    const m = RE.exec(name);
    const id = m && (OLD_NAMES[m[1]] || m[1]);
    if (Object.hasOwn(STEPS, name)) return { page: 'view', ...STEPS[name], show: null, year: null, notice: null };
    if (id && Object.hasOwn(MOVED, id)) return { page: 'view', ...MOVED[id], show: null, year: null, notice: null };
    if (!id || !HUB.registry.get(id)) {
      return { ...HOME, notice: name ? `"#${name}" is not an address here. Showing the home screen.` : null };
    }
    let show = null, notice = null;
    if (m[2]) {
      const key = m[3] === '2' ? m[2] + '-2' : m[2];
      const i = ctx.derived.showByKey().get(key);
      if (i != null && ctx.data.shows[i].tracks.length) show = i;
      else notice = missing(m[2], m[3], i) + showing(id);
    }
    // A year the archive has no shows in is not an address: the view opens as if none were given.
    const { Y0, Y1 } = ctx.derived.range();
    let year = null;
    if (m[4] && YEAR_VIEWS.has(id)) {
      if (+m[4] >= Y0 && +m[4] <= Y1) year = +m[4];
      else notice = `No shows from ${m[4]} in the archive.`;
    } else if (m[4]) notice = `${HUB.registry.get(id).title} doesn't open on one year.` + showing(id);
    return { page: 'view', id, show, year, notice };
  }

  const slugOf = (song) => song.page.split('/').pop();
  // The address that opens the Segue Network on one song, for a link that has to work in a new tab too.
  const songAddress = (song) => '#connections/' + slugOf(ctx.data.songs[song]);

  // The address for a page: a view that draws the loaded night carries that night's date, and a
  // view that is on one year carries the year.
  function nameOf(target) {
    if (target.page === 'about') return 'about';
    if (target.page === 'dictionary') return 'dictionary';
    if (target.page === 'whats-new') return 'whats-new';
    if (target.page === 'sixer-card-rules') return 'sixer-card-rules';
    if (target.page !== 'view') return '';
    const { show, year } = HUB.store.get();
    if (YEAR_VIEWS.has(target.id)) return year == null ? target.id : target.id + '-' + year;
    return SHOW_VIEWS.has(target.id) && show >= 0 ? target.id + '-' + ctx.data.showKey[show] : target.id;
  }

  // Why a dated address matched no night: no such date, no second show that date, or a show with no setlist.
  function missing(date, nth, i) {
    if (i != null) return `The show on ${date} has no setlist in the archive.`;
    if (nth === '2' && ctx.derived.showByKey().has(date)) return `There was only one show on ${date}.`;
    return `No show on ${date} in the archive.`;
  }

  // What a night view falls back to when its date is dropped: whatever night the store already holds.
  function showing(id) {
    const { show } = HUB.store.get();
    return SHOW_VIEWS.has(id) && show >= 0 ? ` Showing ${ctx.data.showKey[show]}.` : '';
  }

  function current() { return location.hash.replace(/^#/, ''); }

  // The path a visit is counted under: the view id only, never a show date, year or song.
  function pathFor(target) {
    if (target.page === 'about') return '/about';
    if (target.page === 'dictionary') return '/dictionary';
    if (target.page === 'whats-new') return '/whats-new';
    if (target.page === 'sixer-card-rules') return '/sixer-card-rules';
    if (target.page !== 'view') return '/';
    return '/' + target.id;
  }

  // One count per page change: staying on the page shown last (another night in the same view,
  // an edited address on it) does not count again.
  function count(target) {
    const path = pathFor(target);
    if (path === counted) return;
    counted = path;
    HUB.visits.count(path);
  }

  // A screen-reader-only live region for when a deep link named something the archive dropped
  // (an unmatched date, an out-of-range year, or an address that doesn't exist). Built once and
  // kept outside #main so it survives whatever view opens as the fallback. The region is in the page
  // before any message lands, and each message is set a tick later, so screen readers announce it.
  let noticeEl = null, noticeTimer = 0;
  function notify(message) {
    clearTimeout(noticeTimer);
    noticeEl.textContent = '';
    if (message) noticeTimer = setTimeout(() => { noticeEl.textContent = message; }, 100);
  }

  // An embedding viewer may refuse history writes; the page still works, it just keeps one address.
  function write(target, push) {
    const name = nameOf(target);
    if (current() === name) return;
    const url = name ? '#' + name : location.pathname + location.search;
    try { history[push ? 'pushState' : 'replaceState'](history.state, '', url); } catch (e) { /* refused; harmless */ }
  }

  // Back, Forward or an edited address moves focus to the new page, as a click would; the first load does not.
  // The address is then rewritten to the page actually shown, so an old name or a dead link does not linger.
  function apply(e) {
    const target = parse(location.hash);
    if (target.show != null) HUB.store.set({ show: target.show, cursor: 0 }, 'hash');
    if (target.year != null) HUB.store.set({ year: target.year }, 'hash');
    if (target.song != null) HUB.store.set({ song: target.song }, 'hash');
    HUB.hub.show(target, { focus: !!e });
    write(target, false);
    count(target);
    notify(target.notice);
  }

  function start(c) {
    ctx = c;
    noticeEl = el('p', { class: 'router-notice sr-only', 'aria-live': 'polite' });
    document.body.insertBefore(noticeEl, document.body.firstChild);
    addEventListener('hashchange', apply);
    // Stepping through nights or years inside a view keeps the address current without adding history.
    HUB.store.subscribe(['show', 'year'], HUB.debounce(() => write(HUB.hub.where(), false), 400));
    HUB.store.subscribe(['show', 'year'], (state, changed, source) => { if (source !== 'hash') notify(null); });
    apply();
  }

  function push(target) {
    notify(null);
    write(target, true);
    count(target);
  }

  HUB.router = Object.freeze({ start, parse, push, songAddress });
})();
