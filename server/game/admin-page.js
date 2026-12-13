// /admin/game's HTML: each night of the run with its confirmed setlist, a form to paste it in from
// discobiscuits.net once the night has started, and how many entries are in. Server-rendered, no
// script, made to read on a phone, in the triage page's dress; every value is escaped on the way out.
import { esc, layout } from '../feedback/admin-page.js';
import { FIVE_FROM } from './run.js';

export const GAME_ADMIN_PATH = '/admin/game';
export const GAME_ADMIN_TITLE = 'Sixer nights';

const EXTRA = `<style>
textarea{width:100%;font:15px/1.5 ui-monospace,monospace;padding:8px 12px;color:var(--text);background:var(--bg);border:1px solid var(--rule);border-radius:0}
form.night{display:grid;gap:10px;margin-top:12px}
form.night input{width:100%}
.sets{margin:8px 0;padding-left:20px;overflow-wrap:anywhere}
.warn{color:var(--now)}
h2{font-size:1rem;margin:0 0 4px}
</style>`;

const FIVE_WORDS = Object.freeze({ waiting: 'opens once the night before is confirmed', open: 'open', started: 'locked' });
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const day = (date) => DAY.format(new Date(`${date}T12:00:00Z`));
const when = (iso) => `${iso.replace('T', ' ').slice(0, 16)} UTC`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

function setsList(s) {
  const rows = s.sets.map((set, k) => `<li><b>Set ${k + 1}</b>: ${esc(set.join(', '))}</li>`);
  if (s.encore.length) rows.push(`<li><b>Encore</b>: ${esc(s.encore.join(', '))}</li>`);
  return `<ol class="sets">${rows.join('')}</ol>`;
}

function nightForm(n, i, draft) {
  const mine = draft && draft.night === n.date;
  const text = mine ? draft.setlist : n.setlist ? n.setlist.text : '';
  const source = mine ? draft.source : n.setlist ? n.setlist.source : '';
  return `<form method="post" action="${GAME_ADMIN_PATH}/night" class="night">
  <input type="hidden" name="night" value="${esc(n.date)}">
  <label>Setlist as discobiscuits.net shows it: one set to a line, "Set 1:", "Set 2:", "Encore:"
    <textarea name="setlist" rows="6" required>${esc(text)}</textarea></label>
  <label>Its page on discobiscuits.net<input type="url" name="source" value="${esc(source)}" placeholder="https://discobiscuits.net/"></label>
  <button class="primary" type="submit">${n.setlist ? 'Correct' : 'Confirm'} Night ${i + 1}</button>
</form>`;
}

function nightCard(n, i, cards, draft) {
  const s = n.setlist;
  const status = s ? `Confirmed ${when(s.confirmedAt)}: ${plural(s.sets.flat().length + s.encore.length, 'song')}, ${plural(s.segues, 'segue')}`
    : n.started ? 'Started; no setlist confirmed yet' : `Starts ${when(n.startsAt)}`;
  const entries = i >= FIVE_FROM ? `Tonight’s Five: ${n.fives} in, ${FIVE_WORDS[n.five]}` : `Sixer Cards: ${cards} in`;
  return `<section class="note" id="night-${esc(n.date)}">
<h2>Night ${i + 1} · ${esc(day(n.date))}</h2>
<p class="meta"><span>${esc(status)}</span><span>${esc(entries)}</span></p>
${s ? setsList(s) : ''}
${n.started ? nightForm(n, i, draft) : ''}
</section>`;
}

// nights: nights.js's nightRows. message: what the last confirm did; warn: titles to check;
// error: why it was refused, with draft (what was sent) kept in its form.
export function nightsPage({ run, nights, cards, message, warn = [], error, draft }) {
  return layout(GAME_ADMIN_TITLE, `${EXTRA}
<h1>${esc(run.title)}: nights</h1>
${message ? `<p class="msg" role="status">${esc(message)}</p>` : ''}
${warn.length ? `<p class="warn" role="alert">Not in the archive, so check the spelling (a debut is fine): ${esc(warn.join(', '))}</p>` : ''}
${error ? `<p class="msg" role="alert">${esc(error)}</p>` : ''}
<p class="count">Paste each night's setlist once discobiscuits.net has it. The Sixer Card and Tonight's Five score from what is confirmed here, and the night after it opens for Tonight's Five. A night can be corrected by confirming it again.</p>
${nights.map((n, i) => nightCard(n, i, cards, draft)).join('\n')}
<form method="post" action="${GAME_ADMIN_PATH}/logout" class="out"><button type="submit">Sign out</button></form>`);
}
