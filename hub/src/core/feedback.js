// In-page feedback: opens a prefilled GitHub issue in a new tab, backed by this
// repo's own issue templates. There is no server-side feedback path any more, so
// nothing here ever reaches a database or Notion — the reporter files directly
// against the repository and needs a GitHub account to do it.
//
// It mounts itself rather than waiting for the archive, so a reader can report
// that the archive would not load. The loaded night is only known once the data is
// in, which is what setContext supplies.
(function () {
  const { el, svg } = HUB;
  // The one place the page names the public code repo, where readers file reports
  // (the real archive lives in a separate private data repo readers never see).
  const REPO = 'dommango/basis-for-a-database-site';
  const REPO_URL = `https://github.com/${REPO}`;
  // Filled in by build.mjs from .github/ISSUE_TEMPLATE: each template's file,
  // name, about line, title prefix and prompt sections.
  const TEMPLATES = /*@ISSUE_TEMPLATES*/[];
  const BUBBLE = 'M4 5 H20 V16 H11 L6 20 V16 H4 Z';
  const CROSS = 'M6 6 L18 18 M18 6 L6 18';
  // navigator.platform only tells Mac apart from everything else, which is all the shortcut
  // label needs: the handler below accepts either Cmd or Ctrl.
  const SHORTCUT_LABEL = /Mac/.test(navigator.platform) ? '⌘⇧F' : 'Ctrl+Shift+F';

  let ctx = null;
  let ui = null;

  // What the report is filed against: the page in the address bar, and the
  // night that is loaded. Shown to the reader before it opens, and folded into
  // the issue body.
  function context() {
    const page = location.hash.replace(/^#/, '') || 'home';
    const i = HUB.store.get().show;
    const show = ctx && i >= 0 ? ctx.data.shows[i] : null;
    const night = show ? `${ctx.data.showKey[i]} · ${show.venue.name}` : 'no night loaded';
    return { page, night, line: `Context: ${page} · ${night}` };
  }

  // A supplied body replaces the template's own, so the body carries the
  // template's prompts followed by the three facts a reporter would otherwise
  // have to type themselves. Kept short: GitHub rejects very long issue URLs.
  function issueUrl(t) {
    const c = context();
    const body = `${t.prompts}\n\n${c.line}\nBrowser: ${navigator.userAgent}`;
    const params = new URLSearchParams({ template: t.file, title: t.title, body });
    return `${REPO_URL}/issues/new?${params.toString()}`;
  }

  function refresh() {
    const c = context();
    ui.note.textContent = `Filed with this note: ${c.page} · ${c.night}`;
    ui.links.forEach((link, i) => { link.href = issueUrl(TEMPLATES[i]); });
  }

  function build() {
    const close = el('button', {
      type: 'button',
      class: 'icon-btn',
      'aria-label': 'Close',
      onclick: () => sheet.close(),
    }, svg('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'aria-hidden': 'true' },
      svg('path', { d: CROSS })));

    const note = el('p', { class: 'fb-context label' });
    const hint = el('p', { class: 'fb-hint label', text: 'Opens a GitHub issue in a new tab. Needs a GitHub account.' });
    const links = TEMPLATES.map((t) => el('a', {
      class: 'pill fb-link',
      'data-template': t.file,
      target: '_blank',
      rel: 'noopener noreferrer',
      onclick: () => sheet.close(),
    }, [
      el('span', { class: 'fb-link-label', text: t.name }),
      el('span', { class: 'fb-link-what', text: t.about }),
    ]));

    const panel = el('div', { class: 'fb-form' }, [
      el('div', { class: 'fb-head' }, [el('h2', { text: 'Report on GitHub' }), close]),
      hint,
      note,
      ...links,
    ]);

    const sheet = el('dialog', { class: 'fb-sheet', 'aria-label': 'Report on GitHub' }, panel);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
    sheet.addEventListener('close', () => { trigger.focus(); });

    const trigger = el('button', {
      type: 'button',
      class: 'fb-open',
      'aria-haspopup': 'dialog',
      title: `Report on GitHub (${SHORTCUT_LABEL})`,
      'aria-keyshortcuts': 'Meta+Shift+F Control+Shift+F',
      'aria-label': 'Report an issue on GitHub',
      onclick: () => show(),
    }, svg('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      svg('path', { d: BUBBLE })));

    ui = { sheet, trigger, note, links };
    document.body.append(trigger, sheet);
  }

  function show() {
    refresh();
    ui.sheet.showModal();
    ui.links[0].focus();
  }

  function onKey(e) {
    if (!(e.shiftKey && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f')) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    e.preventDefault();
    if (!ui.sheet.open) show();
  }

  function mount() {
    if (ui) return;
    build();
    // The footer link is in the shell; its address comes from the same constant.
    document.querySelector('.repo-link').href = REPO_URL;
    addEventListener('keydown', onKey);
  }

  HUB.feedback = Object.freeze({
    mount,
    // Opens the same "Report on GitHub" sheet the footer button does; the view error
    // boundary in hub.js calls this rather than duplicate the issue-filing flow.
    open: () => show(),
    setContext(c) { ctx = c; },
    // Test hooks, as the rest of the page exposes through window.__hub.
    state: () => ({ open: !!(ui && ui.sheet.open) }),
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
