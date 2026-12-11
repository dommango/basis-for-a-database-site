// In-page feedback: one sheet with two ways to reach the archive. First, a short form any
// reader can send with no account: it POSTs to the page's own server (/api/feedback,
// server/feedback/route.js), which saves the note for triage at /admin/feedback. Under it, for
// contributors who would rather, the prefilled GitHub issue links backed by this repo's own
// issue templates.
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
  // The four kinds of note the server accepts (FEEDBACK_TYPES in server/feedback/kinds.js).
  const KINDS = [
    ['idea', 'An idea'],
    ['broken', 'Something broken'],
    ['data', 'A data fix'],
    ['hi', 'Just saying hi'],
  ];
  const ENDPOINT = '/api/feedback';
  const TEXT_MAX = 4000;
  // The server's caps on what the page adds by itself (feedbackSchema in server/feedback/route.js).
  const CONTEXT_MAX = 300;
  const PAGE_URL_MAX = 2000;
  const USER_AGENT_MAX = 500;
  const SENT = 'Thanks — your note is in.';
  const FAILED = 'That did not go through. Try again in a bit, or open a GitHub issue below.';
  // navigator.platform only tells Mac apart from everything else, which is all the shortcut
  // label needs: the handler below accepts either Cmd or Ctrl.
  const SHORTCUT_LABEL = /Mac/.test(navigator.platform) ? '⌘⇧F' : 'Ctrl+Shift+F';

  let ctx = null;
  let ui = null;

  // What the report is filed against: the page in the address bar, and the
  // night that is loaded. Shown to the reader in the sheet, sent with the note,
  // and folded into the issue body.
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
    ui.note.textContent = `Sent with this note: ${c.page} · ${c.night}`;
    ui.links.forEach((link, i) => { link.href = issueUrl(TEMPLATES[i]); });
  }

  const field = (label, control) => el('label', { class: 'fb-field' }, [el('span', { class: 'label', text: label }), control]);

  // The no-account form. `website` is a honeypot: hidden from people and from assistive
  // technology, so only a bot fills it in, and the server keeps nothing that does.
  function buildForm() {
    const kind = el('select', { class: 'pick fb-kind', name: 'type' },
      KINDS.map(([value, text]) => el('option', { value, text })));
    const text = el('textarea', { class: 'yours-box fb-text', name: 'text', rows: 5, maxlength: TEXT_MAX, required: true, placeholder: 'What is on your mind?' });
    const name = el('input', { class: 'yours-box fb-name', name: 'name', type: 'text', maxlength: 80, autocomplete: 'name' });
    const email = el('input', { class: 'yours-box fb-email', name: 'email', type: 'email', maxlength: 254, autocomplete: 'email' });
    const trap = el('input', { name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' });
    const send = el('button', { type: 'submit', class: 'pill fb-send', text: 'Send' });
    const status = el('p', { class: 'fb-status', role: 'status', 'aria-live': 'polite' });
    const node = el('form', { class: 'fb-note', novalidate: true }, [
      field('Kind of note', kind),
      field('Your note', text),
      el('div', { class: 'fb-pair' }, [field('Name (optional)', name), field('Email (optional, only to reply)', email)]),
      el('div', { class: 'fb-trap', 'aria-hidden': 'true' }, field('Website', trap)),
      el('p', { class: 'fb-hint label', text: 'No account needed.' }),
      send,
      status,
    ]);
    const form = { node, kind, text, name, email, trap, send, status };
    node.addEventListener('submit', (e) => { e.preventDefault(); submit(form); });
    return form;
  }

  function say(form, message, state) {
    form.status.textContent = message;
    form.status.dataset.state = state;
  }

  // What the server said, in the reader's terms.
  async function reply(res) {
    if (res.ok) return { ok: true };
    if (res.status === 429) return { ok: false, message: 'Too many notes from here just now. Try again later, or open a GitHub issue below.' };
    if (res.status === 413) return { ok: false, message: 'That note is too long to send.' };
    if (res.status === 400) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, message: `Check the note: ${body.error || 'something in it was refused.'}` };
    }
    return { ok: false, message: FAILED };
  }

  async function submit(form) {
    if (!form.text.value.trim()) {
      say(form, 'Write a note first.', 'error');
      form.text.focus();
      return;
    }
    const c = context();
    const body = {
      type: form.kind.value,
      text: form.text.value,
      name: form.name.value,
      email: form.email.value,
      website: form.trap.value,
      context: `${c.page} · ${c.night}`.slice(0, CONTEXT_MAX),
      pageUrl: location.href.length <= PAGE_URL_MAX ? location.href : undefined,
      userAgent: navigator.userAgent.slice(0, USER_AGENT_MAX),
    };
    form.send.disabled = true;
    say(form, 'Sending…', 'busy');
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const r = await reply(res);
      if (r.ok) form.text.value = '';
      say(form, r.ok ? SENT : r.message, r.ok ? 'sent' : 'error');
    } catch {
      say(form, FAILED, 'error');
    } finally {
      form.send.disabled = false;
    }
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
    const form = buildForm();
    const links = TEMPLATES.map((t) => el('a', {
      class: 'fb-link link',
      'data-template': t.file,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: t.about,
      onclick: () => sheet.close(),
    }, t.name));
    const github = el('p', { class: 'fb-github' }, [
      'Or open a GitHub issue (needs an account): ',
      ...links.flatMap((a, i) => (i ? [' · ', a] : [a])),
    ]);

    const panel = el('div', { class: 'fb-form' }, [
      el('div', { class: 'fb-head' }, [el('h2', { text: 'Send feedback' }), close]),
      form.node,
      note,
      github,
    ]);

    const sheet = el('dialog', { class: 'fb-sheet', 'aria-label': 'Send feedback' }, panel);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
    sheet.addEventListener('close', () => { trigger.focus(); });

    const trigger = el('button', {
      type: 'button',
      class: 'fb-open',
      'aria-haspopup': 'dialog',
      title: `Send feedback (${SHORTCUT_LABEL})`,
      'aria-keyshortcuts': 'Meta+Shift+F Control+Shift+F',
      'aria-label': 'Send feedback',
      onclick: () => show(),
    }, svg('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      svg('path', { d: BUBBLE })));

    ui = { sheet, trigger, note, links, form };
    document.body.append(trigger, sheet);
  }

  function show() {
    refresh();
    say(ui.form, '', 'idle');
    ui.sheet.showModal();
    ui.form.kind.focus();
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
    // Opens the same feedback sheet the footer button does; the view error
    // boundary in hub.js calls this rather than duplicate the issue-filing flow.
    open: () => show(),
    setContext(c) { ctx = c; },
    // Test hooks, as the rest of the page exposes through window.__hub.
    state: () => ({ open: !!(ui && ui.sheet.open) }),
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
