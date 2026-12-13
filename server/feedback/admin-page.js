// The triage page's HTML: server-rendered, no script, made to read on a phone. Every value
// a reader sent is escaped on the way out.
import { FEEDBACK_STATUSES, FEEDBACK_TYPES } from './kinds.js';
import { ADMIN_PATH } from './admin-auth.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

const STYLE = `
:root{color-scheme:dark;--bg:#130d0a;--card:#1d1713;--rule:#3a302a;--text:#f3e9dc;--muted:#a89a8c;--now:#f5c76b}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:16px}
h1{font-size:1.25rem;margin:0 0 12px}
a{color:var(--now)}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin-bottom:16px}
label{display:grid;gap:4px;font-size:.8125rem;color:var(--muted)}
select,input,button{font:inherit;min-height:44px;padding:0 12px;color:var(--text);background:var(--card);border:1px solid var(--rule);border-radius:0}
button{cursor:pointer}
button.primary{background:var(--now);color:var(--bg);border-color:var(--now);font-weight:600}
.count{color:var(--muted);font-size:.875rem;margin:0 0 12px}
.note{background:var(--card);border:1px solid var(--rule);padding:12px;margin:0 0 12px}
.meta{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:.8125rem;color:var(--muted)}
.kind{color:var(--text);font-weight:600}
.status-new{color:var(--now)}
.text{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}
.who,.where{font-size:.875rem;color:var(--muted);overflow-wrap:anywhere;margin:4px 0}
.ua{font-size:.75rem;color:var(--muted);overflow-wrap:anywhere;margin:4px 0}
.set{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.set button[aria-pressed="true"]{border-color:var(--now);color:var(--now)}
.msg{color:var(--now)}
.out{margin-top:24px}
`;

export function layout(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)}</title><style>${STYLE}</style></head>
<body><main>${body}</main></body></html>`;
}

export function loginPage({ message, title = 'Feedback triage', path = ADMIN_PATH } = {}) {
  return layout(title, `
<h1>${esc(title)}</h1>
${message ? `<p class="msg" role="alert">${esc(message)}</p>` : ''}
<form method="post" action="${path}/login" class="bar">
  <label>Admin token<input type="password" name="token" autocomplete="current-password" required></label>
  <button class="primary" type="submit">Open</button>
</form>`);
}

const options = (values, labels, chosen, anyLabel) => [
  `<option value="">${esc(anyLabel)}</option>`,
  ...values.map((v) => `<option value="${esc(v)}"${v === chosen ? ' selected' : ''}>${esc(labels[v] ?? v)}</option>`),
].join('');

const STATUS_LABELS = { new: 'New', seen: 'Seen', done: 'Done', spam: 'Spam' };

function noteCard(row, filter) {
  const when = new Date(row.createdAt).toISOString().replace('T', ' ').slice(0, 16);
  const buttons = FEEDBACK_STATUSES.map((s) =>
    `<button type="submit" name="status" value="${s}" aria-pressed="${row.status === s}">${STATUS_LABELS[s]}</button>`).join('');
  return `<article class="note">
  <div class="meta"><span class="kind">${esc(FEEDBACK_TYPES[row.type] ?? row.type)}</span>
    <span class="status-${esc(row.status)}">${esc(STATUS_LABELS[row.status] ?? row.status)}</span>
    <time datetime="${esc(row.createdAt)}">${esc(when)} UTC</time></div>
  <p class="text">${esc(row.text)}</p>
  ${row.name || row.email ? `<p class="who">${esc(row.name || '')}${row.name && row.email ? ' · ' : ''}${row.email ? `<a href="mailto:${esc(row.email)}">${esc(row.email)}</a>` : ''}</p>` : ''}
  ${row.context ? `<p class="where">${esc(row.context)}</p>` : ''}
  ${row.pageUrl ? `<p class="where"><a href="${esc(row.pageUrl)}" rel="noopener noreferrer" target="_blank">${esc(row.pageUrl)}</a></p>` : ''}
  ${row.userAgent ? `<p class="ua">${esc(row.userAgent)}</p>` : ''}
  <form method="post" action="${ADMIN_PATH}/${esc(row.id)}/status" class="set">
    <input type="hidden" name="type" value="${esc(filter.type ?? '')}">
    <input type="hidden" name="filter" value="${esc(filter.status ?? '')}">
    ${buttons}
  </form>
</article>`;
}

export function listPage({ rows, filter, limit }) {
  const shown = rows.length >= limit ? `The newest ${rows.length}` : `${rows.length} note${rows.length === 1 ? '' : 's'}`;
  return layout('Feedback triage', `
<h1>Feedback triage</h1>
<form method="get" action="${ADMIN_PATH}" class="bar">
  <label>Kind<select name="type">${options(Object.keys(FEEDBACK_TYPES), FEEDBACK_TYPES, filter.type, 'Every kind')}</select></label>
  <label>Status<select name="status">${options(FEEDBACK_STATUSES, STATUS_LABELS, filter.status, 'Every status')}</select></label>
  <button type="submit">Show</button>
</form>
<p class="count">${esc(shown)}, newest first.</p>
${rows.map((r) => noteCard(r, filter)).join('\n') || '<p>Nothing here.</p>'}
<form method="post" action="${ADMIN_PATH}/logout" class="out"><button type="submit">Sign out</button></form>`);
}
