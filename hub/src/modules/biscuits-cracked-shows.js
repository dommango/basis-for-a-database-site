// Bisco Cracked's shows step, where a reader says which nights they were at without leaving the view: a box that
// takes a pasted list in any shape (core/paste-dates.js), the way to copy that list out of Phantasy Tour, a search
// for one show at a time, and one press into the story: Crack it, with sound, or beside it Crack it, without. Every
// change is saved as it is made, to the one list Inside one show and Every show also mark (core/attended.js), so a
// reader who leaves half way loses nothing. Phantasy Tour is a plain link the reader opens in a tab of their own: the
// step asks no host for anything. With sound, the story's sound button is pressed inside the same press (its first
// tape is asked of api.relisten.net and archive.org then), the one gesture a phone needs to let the tapes play.
(function () {
  const { el, svg, fmt } = HUB;
  const PT_SHOWS = 'https://www.phantasytour.com/my/shows';
  const UNKNOWN_SHOWN = 6;

  // The list as it stands: what was saved when the step opened, less what the reader took off, then the nights the
  // box names now, less any of those the reader took off by its chip. Editing the box takes its nights back out.
  function marked(s) {
    const base = new Set(s.base);
    return [...s.base, ...s.pasted.filter((k) => !base.has(k) && !s.dropped.has(k))];
  }

  // The three pictures beside the Phantasy Tour steps, drawn on 48 by 48: the shows page, the list selected for
  // copying, and the list going into the box.
  const PICS = [
    [['rect', { x: 13, y: 4, width: 22, height: 40, rx: 3, class: 'ln' }], ...[13, 20, 27].map((y) => ['path', { d: `M18 ${y} H30`, class: 'ln' }]),
      ['path', { d: 'M33 11 L43 1 M36 1 H43 V8', class: 'hi' }]],
    [['rect', { x: 13, y: 4, width: 22, height: 40, rx: 3, class: 'ln' }], ['rect', { x: 16, y: 16, width: 16, height: 16, class: 'sel' }],
      ...[13, 20, 27, 34].map((y) => ['path', { d: `M18 ${y} H30`, class: 'ln' }]), ['rect', { x: 2, y: 6, width: 18, height: 8, rx: 2, class: 'hi' }]],
    [['rect', { x: 6, y: 22, width: 36, height: 20, class: 'ln' }], ['path', { d: 'M24 2 V18 M18 12 L24 18 L30 12', class: 'hi' }],
      ...[28, 35].map((y) => ['path', { d: `M11 ${y} H33`, class: 'ln' }])],
  ];
  const pic = (shapes) => svg('svg', { class: 'ck-pt-pic', viewBox: '0 0 48 48', 'aria-hidden': 'true' }, shapes.map(([tag, a]) => svg(tag, a)));

  function helper() {
    const go = el('a', { class: 'btn ck-pt-go', href: PT_SHOWS, target: '_blank', rel: 'noopener noreferrer' }, ['Open my Phantasy Tour shows', HUB.icon('share', 16)]);
    const steps = [
      'Open your shows on Phantasy Tour, and sign in there if it asks.',
      'Press and hold a word on that page that is not a link, tap Select All, then Copy.',
      'Come back to this tab, press and hold the box above, and tap Paste.',
    ];
    return el('section', { class: 'ck-pt' }, [el('h3', { class: 'label', text: 'Copy them from Phantasy Tour' }), go,
      el('ol', { class: 'ck-pt-steps' }, steps.map((t, i) => el('li', {}, [pic(PICS[i]), el('span', { text: t })])))]);
  }

  // The step. Returns the view the hub mounts: { ramp: true, ... }.
  function build(root, ctx) {
    const v = { ramp: true, ctx, s: { base: HUB.attended.load().attended, pasted: [], unknown: [], dropped: new Set() } };
    v.box = el('textarea', { id: 'ck-paste', class: 'yours-box ck-paste', rows: '5', spellcheck: 'false', autocomplete: 'off',
      placeholder: '12/31/99\nDec 28 2009\n2016-01-01\n… or your whole Phantasy Tour list' });
    v.found = el('p', { class: 'ck-found', 'aria-live': 'polite' });
    v.unknown = el('p', { class: 'muted ck-unknown' });
    v.find = HUB.crackedFind.build(ctx);
    v.count = el('p', { class: 'ck-count', 'aria-live': 'polite' });
    v.go = el('button', { type: 'button', class: 'btn ck-crack', text: 'Crack it, with sound' });
    v.quiet = el('button', { type: 'button', class: 'btn ck-quiet', 'aria-label': 'Crack it, without sound', text: 'Crack it, without' });
    root.append(el('div', { class: 'ck-ramp' }, [
      el('h2', { class: 'ck-ramp-h', text: 'Your shows' }),
      el('label', { class: 'label', for: 'ck-paste', text: 'Paste your shows · any format' }), v.box, v.found, v.unknown,
      helper(), v.find.root,
      el('div', { class: 'ck-go' }, [v.count, el('div', { class: 'ck-cracks' }, [v.go, v.quiet])])]));
    root.closest('.mod')?.classList.add('ck-ramp-on');
    render(v);
    return v;
  }

  function render(v) {
    const byKey = v.ctx.derived.showByKey(), s = v.s, keys = marked(s), real = keys.filter((k) => byKey.has(k)).length;
    const n = s.pasted.length, typed = v.box.value.trim() !== '';
    v.found.textContent = typed ? `${fmt(n)} show${n === 1 ? '' : 's'} found` : '';
    const extra = s.unknown.length - UNKNOWN_SHOWN;
    v.unknown.textContent = typed && s.unknown.length
      ? `No Biscuits show in the archive on: ${s.unknown.slice(0, UNKNOWN_SHOWN).join(', ')}${extra > 0 ? ` and ${fmt(extra)} more` : ''}. Fix a mistyped one and it counts.`
      : '';
    v.unknown.hidden = !v.unknown.textContent;
    v.find.render(keys);
    v.count.textContent = real ? `${fmt(real)} show${real === 1 ? '' : 's'} marked` : 'No shows marked yet';
    v.go.disabled = !real;
    v.quiet.disabled = !real;
  }

  // Every change goes into the saved list at once, beside the list's other answers.
  function update(v, patch) {
    v.s = { ...v.s, ...patch };
    HUB.attended.save({ ...HUB.attended.load(), attended: marked(v.s) });
    render(v);
  }

  function add(v, key) {
    const dropped = new Set(v.s.dropped);
    dropped.delete(key);
    update(v, { base: [...v.s.base.filter((k) => k !== key), key], dropped });
  }

  function remove(v, key) {
    update(v, { base: v.s.base.filter((k) => k !== key), dropped: v.s.pasted.includes(key) ? new Set([...v.s.dropped, key]) : v.s.dropped });
  }

  function mount(v) {
    const byKey = v.ctx.derived.showByKey();
    const paste = () => { const { keys, unknown } = HUB.pasteDates(v.box.value, (k) => byKey.has(k)); update(v, { pasted: keys, unknown }); };
    const crack = () => HUB.hub.reopen();
    const loud = () => { crack(); const story = HUB.hub.instance('biscuits-cracked'); if (story && story.sound) story.sound.start(); };
    // A chip taken off from the keyboard leaves focus on the search box rather than on nothing; a tap leaves a phone's keyboard shut.
    const unwire = v.find.wire({
      toggle: (key) => (marked(v.s).includes(key) ? remove(v, key) : add(v, key)),
      remove: (key, keyboard) => { remove(v, key); if (keyboard) v.find.box.focus({ preventScroll: true }); },
    });
    v.box.addEventListener('input', paste);
    v.go.addEventListener('click', loud);
    v.quiet.addEventListener('click', crack);
    return {
      destroy() {
        unwire();
        v.box.removeEventListener('input', paste);
        v.go.removeEventListener('click', loud);
        v.quiet.removeEventListener('click', crack);
      },
    };
  }

  HUB.crackedShows = Object.freeze({ build, mount, marked });
})();
