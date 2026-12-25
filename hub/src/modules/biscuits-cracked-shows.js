// Bisco Cracked's shows step, where a reader says which nights they were at without leaving the view: the whole list by
// year, each night one press from coming off (and back), a box that takes a pasted list in any shape
// (core/paste-dates.js), the way to copy that list out of Phantasy Tour, a search for one show at a time, and one press
// into the story: Play, with sound, or under it Play without sound. A reader with no shows starts at the box; one with
// shows starts at the list, with the box behind Add shows. Every change is saved as it is made, to the one list Dissect
// a show and Every show also mark (core/attended.js), so a reader who leaves half way loses nothing. Clear all empties
// that list for all three, so it asks first and keeps the old list in this tab for Undo. Phantasy Tour is a plain link
// the reader opens in a tab of their own: the step asks no host for anything. With sound, the story's sound button is
// pressed inside the same press (its first tape is asked of api.relisten.net and archive.org then), the one gesture a
// phone needs to let the tapes play; the cooking screen (biscuits-cracked-cook.js) goes up over it.
(function () {
  const { el, svg, fmt } = HUB;
  const PT_SHOWS = 'https://www.phantasytour.com/my/shows';
  const UNKNOWN_SHOWN = 6;
  const plural = (n) => `${fmt(n)} show${n === 1 ? '' : 's'}`;

  // The list Clear all took away, for Undo: in this tab only, so the other views never see it.
  const CLEARED = 'long-segue:cleared';
  let cleared = null;
  function keepCleared(keys) {
    cleared = keys;
    try { if (keys) sessionStorage.setItem(CLEARED, JSON.stringify(keys)); else sessionStorage.removeItem(CLEARED); } catch (e) { /* this page still has it */ }
  }
  function lastCleared() {
    if (cleared) return cleared;
    try { const keys = JSON.parse(sessionStorage.getItem(CLEARED)); return Array.isArray(keys) ? keys : null; } catch (e) { return null; }
  }

  // The list as it stands: what was saved when the step opened, less what the reader took off, then the nights the
  // box names now, less any of those the reader took off since. Editing the box takes its nights back out.
  function marked(s) {
    const base = new Set(s.base);
    return [...s.base, ...s.pasted.filter((k) => !base.has(k))].filter((k) => !s.off.has(k));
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

  const button = (cls, text) => el('button', { type: 'button', class: `btn ${cls}`, text });

  // The box, the way to fill it from Phantasy Tour, and the search.
  function adding(v) {
    v.box = el('textarea', { id: 'ck-paste', class: 'yours-box ck-paste', rows: '5', spellcheck: 'false', autocomplete: 'off',
      placeholder: '12/31/99\nDec 28 2009\n2016-01-01\n… or your whole Phantasy Tour list' });
    v.found = el('p', { class: 'ck-found', 'aria-live': 'polite' });
    v.unknown = el('p', { class: 'muted ck-unknown' });
    v.find = HUB.crackedFind.build(v.ctx);
    return el('div', { class: 'ck-add', id: 'ck-add' }, [
      el('label', { class: 'label', for: 'ck-paste', text: 'Paste your shows · any format' }), v.box, v.found, v.unknown, helper(), v.find.root]);
  }

  // Clear all's question, and what it says once it is done.
  function clearing(v) {
    v.askHead = el('h3', { id: 'ck-ask-h' });
    v.askText = el('p', {});
    v.yes = button('ck-clear-yes', '');
    v.no = button('ck-clear-no', 'Keep my shows');
    v.ask = el('div', { class: 'ck-ask', role: 'group', 'aria-labelledby': 'ck-ask-h' }, [v.askHead, v.askText, el('div', {}, [v.yes, v.no])]);
    v.doneText = el('p', { role: 'status' });
    v.undo = button('ck-clear-undo', 'Undo');
    v.done = el('div', { class: 'ck-cleared' }, [v.doneText, v.undo]);
  }

  // The one big Play, and Play without sound under it: at the foot of a phone, beside the list on a wide screen.
  function playing(v) {
    v.count = el('p', { class: 'ck-count', 'aria-live': 'polite' });
    v.go = el('button', { type: 'button', class: 'btn ck-crack' }, [el('b', {}, [HUB.icon('play', 26, true), 'Play']), ' ', el('span', {}, [HUB.icon('volume', 20), 'with sound'])]);
    v.quiet = el('button', { type: 'button', class: 'ck-quiet', text: 'Play without sound' });
    return el('div', { class: 'ck-go' }, [v.count, v.go,
      el('p', { class: 'ck-go-note', text: 'Sound comes on with it: six songs from the tapes, under your cards.' }), v.quiet]);
  }

  // The step. Returns the view the hub mounts: { ramp: true, ... }.
  function build(root, ctx) {
    const v = { ramp: true, ctx, s: { base: HUB.attended.load().attended, pasted: [], unknown: [], off: new Set(), asking: false } };
    v.head = el('h2', { class: 'ck-ramp-h', text: 'Your shows' });
    v.sum = el('p', { class: 'ck-sum' });
    v.addBtn = button('ck-add-btn', '');
    v.addBtn.setAttribute('aria-controls', 'ck-add');
    v.clearBtn = button('ck-clear', '');
    v.tools = el('div', { class: 'ck-tools' }, [v.addBtn, v.clearBtn]);
    v.add = adding(v);
    v.list = HUB.crackedFind.list(ctx);
    clearing(v);
    v.main = el('div', { class: 'ck-ramp-main' });
    root.append(el('div', { class: 'ck-ramp' }, [v.main, playing(v)]));
    root.closest('.mod')?.classList.add('ck-ramp-on');
    lay(v);
    render(v);
    return v;
  }

  const real = (v) => { const byKey = v.ctx.derived.showByKey(); return marked(v.s).filter((k) => byKey.has(k)); };

  // The order of the step's parts, set when it opens and when the list is cleared or brought back, never while the
  // reader types: with no shows the box comes first and stays put, and the list grows under it.
  function lay(v) {
    v.fresh = !real(v).length;
    v.open = v.fresh;
    v.main.classList.toggle('fresh', v.fresh);
    v.main.replaceChildren(...(v.fresh ? [v.head, v.done, v.add, v.tools, v.ask, v.list.root] : [v.head, v.done, v.sum, v.tools, v.ask, v.add, v.list.root]));
  }

  function render(v) {
    const s = v.s, keys = real(v), n = keys.length, typed = v.box.value.trim() !== '', one = n === 1;
    if (n && lastCleared()) keepCleared(null);
    const gone = n ? null : lastCleared(), byKey = v.ctx.derived.showByKey();
    v.found.textContent = typed ? `${plural(s.pasted.length)} found` : '';
    const extra = s.unknown.length - UNKNOWN_SHOWN;
    v.unknown.textContent = typed && s.unknown.length
      ? `No Biscuits show in the archive on: ${s.unknown.slice(0, UNKNOWN_SHOWN).join(', ')}${extra > 0 ? ` and ${fmt(extra)} more` : ''}. Fix a mistyped one and it counts.`
      : '';
    v.unknown.hidden = !v.unknown.textContent;
    v.find.render(keys);
    v.list.render(keys, s.off);
    const years = keys.map((k) => k.slice(0, 4)).sort(), y0 = years[0], y1 = years[n - 1];
    v.sum.textContent = plural(n) + (n ? ` · ${y0 === y1 ? y0 : `${y0} to ${y1}`}` : '');
    v.add.hidden = !v.open;
    v.addBtn.hidden = v.fresh;
    v.addBtn.textContent = v.open ? 'Done adding' : '+ Add shows';
    v.addBtn.setAttribute('aria-expanded', String(v.open));
    v.clearBtn.textContent = `Clear all ${fmt(n)}`;
    v.clearBtn.hidden = !n;
    v.tools.hidden = s.asking || (v.fresh && !n);
    v.ask.hidden = !s.asking;
    v.askHead.textContent = one ? 'Clear your 1 show?' : `Clear all ${fmt(n)} shows?`;
    v.askText.textContent = `Your shows are one list for the whole site. Clearing it also takes “I was there” off ${one ? 'this 1 night' : `these ${fmt(n)} nights`} in Dissect a show and Every show.`;
    v.yes.textContent = `Clear all ${fmt(n)}`;
    v.done.hidden = !gone;
    if (gone) {
      const was = gone.filter((k) => byKey.has(k)).length;
      v.doneText.textContent = `${was === 1 ? 'Your 1 show' : `All ${fmt(was)} shows`} cleared, here and in Dissect a show and Every show.`;
    }
    v.count.textContent = n ? `${plural(n)} marked` : 'No shows marked yet';
    v.go.disabled = !n;
    v.quiet.disabled = !n;
  }

  // Every change goes into the saved list at once, beside the list's other answers.
  function update(v, patch) {
    v.s = { ...v.s, asking: false, ...patch };
    HUB.attended.save({ ...HUB.attended.load(), attended: marked(v.s) });
    render(v);
  }

  function add(v, key) {
    const s = v.s, off = new Set(s.off);
    off.delete(key);
    update(v, { base: s.base.includes(key) || s.pasted.includes(key) ? s.base : [...s.base, key], off });
  }

  function remove(v, key) {
    update(v, { off: new Set([...v.s.off, key]) });
  }

  // The box was edited. A night it names now and did not before counts, even one taken off earlier.
  function paste(v) {
    const byKey = v.ctx.derived.showByKey(), { keys, unknown } = HUB.pasteDates(v.box.value, (k) => byKey.has(k)), before = new Set(v.s.pasted);
    const news = new Set(keys.filter((k) => !before.has(k)));
    update(v, { base: v.s.base.filter((k) => !(v.s.off.has(k) && news.has(k))), pasted: keys, unknown, off: new Set([...v.s.off].filter((k) => !news.has(k))) });
  }

  function ask(v, asking) {
    v.s = { ...v.s, asking };
    render(v);
    (asking ? v.no : v.clearBtn).focus({ preventScroll: true });
  }

  // The whole list is swapped for `base`: emptied by Clear all, or brought back by its Undo.
  function swap(v, base) {
    v.box.value = '';
    update(v, { base, pasted: [], unknown: [], off: new Set() });
    lay(v);
    render(v);
    (base.length ? v.clearBtn : v.undo).focus({ preventScroll: true });
  }

  function clear(v) {
    keepCleared(marked(v.s));
    swap(v, []);
    scrollTo(0, 0);
  }

  // Into the story. With sound, its sound starts here, inside the press itself: an iPhone allows it nowhere else. The
  // cooking screen goes up in the same press and waits for the tape on its own.
  function play(loud) {
    HUB.hub.reopen();
    const story = HUB.hub.instance('biscuits-cracked');
    if (!story || !story.cook) return;
    story.cook(loud);
    if (loud) story.sound.start();
  }

  function mount(v) {
    const unwire = [v.find.wire((key) => (marked(v.s).includes(key) ? remove(v, key) : add(v, key))),
      v.list.wire({ remove: (key) => remove(v, key), add: (key) => add(v, key) })];
    v.box.addEventListener('input', () => paste(v));
    v.addBtn.addEventListener('click', () => { v.open = !v.open; render(v); });
    v.clearBtn.addEventListener('click', () => ask(v, true));
    v.no.addEventListener('click', () => ask(v, false));
    v.yes.addEventListener('click', () => clear(v));
    v.undo.addEventListener('click', () => swap(v, lastCleared() || []));
    v.go.addEventListener('click', () => play(true));
    v.quiet.addEventListener('click', () => play(false));
    return { destroy() { for (const f of unwire) f(); } };
  }

  HUB.crackedShows = Object.freeze({ build, mount, marked });
})();
