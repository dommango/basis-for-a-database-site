// /admin/game's HTML: each night of the run with its confirmed setlist, a form to confirm it once the
// night has started (pre-filled from discobiscuits.net when the source has it, else pasted), and how
// many entries are in. Server-rendered, no
// script, made to read on a phone, in the triage page's dress; every value is escaped on the way out.
import { esc, layout } from '../feedback/admin-page.js';
import { JAM_ADMIN_PATH, JAM_ADMIN_TITLE } from './jam-admin-page.js';
import { FIVE_FROM, SIXER } from './run.js';

export const GAME_ADMIN_PATH = '/admin/game';
export const GAME_ADMIN_TITLE = 'Game nights';

const EXTRA = `<style>
textarea{width:100%;font:15px/1.5 ui-monospace,monospace;padding:8px 12px;color:var(--text);background:var(--bg);border:1px solid var(--rule);border-radius:0}
form.night{display:grid;gap:10px;margin-top:12px}
form.night input{width:100%}
.sets{margin:8px 0;padding-left:20px;overflow-wrap:anywhere}
.warn{color:var(--now)}
.from{margin:8px 0 0}
h2{font-size:1rem;margin:0 0 4px}
</style>`;

const FIVE_WORDS = Object.freeze({ waiting: 'opens once the night before it is confirmed', open: 'open', started: 'locked' });
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const day = (date) => DAY.format(new Date(`${date}T12:00:00Z`));
const when = (iso) => `${iso.replace('T', ' ').slice(0, 16)} UTC`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

function setsList(s) {
  const rows = s.sets.map((set, k) => `<li><b>Set ${k + 1}</b>: ${esc(set.join(', '))}</li>`);
  if (s.encore.length) rows.push(`<li><b>Encore</b>: ${esc(s.encore.join(', '))}</li>`);
  return `<ol class="sets">${rows.join('')}</ol>`;
}

// Where the form's text came from, or why it is empty, for a started night with no setlist yet.
const MISSED = Object.freeze({
  'not-listed': (i) => `discobiscuits.net doesn’t list a show for Night ${i + 1} yet. Reload to look again, or paste the setlist.`,
  'not-posted': (i) => `discobiscuits.net hasn’t posted Night ${i + 1}’s setlist yet. Reload to look again, or paste it.`,
  refused: () => 'discobiscuits.net refused this server’s API key, so paste the setlist.',
  unreachable: () => 'Couldn’t reach discobiscuits.net just now. Reload to try again, or paste the setlist.',
  unreadable: () => 'Couldn’t read discobiscuits.net’s answer. Reload to try again, or paste the setlist.',
});

function fromLine(fill, i, sourceOn) {
  if (!sourceOn) return '<p class="from meta">Pre-fill is off on this server (no DISCOBISCUITS_API_KEY), so paste the setlist.</p>';
  if (!fill) return '';
  if (!fill.ok) return `<p class="from meta" role="status">${esc((MISSED[fill.reason] || MISSED.unreadable)(i))}</p>`;
  const warn = fill.unknown.length ? `<p class="warn">Not in the archive, so check the spelling (a debut is fine): ${esc(fill.unknown.join(', '))}</p>` : '';
  return `<p class="from" role="status">Pre-filled from discobiscuits.net (${esc(fill.slug)}). It confirms itself once it’s finished there, or confirm it now.</p>${warn}`;
}

function nightForm(n, i, draft, fill, sourceOn) {
  const mine = draft && draft.night === n.date;
  const prefilled = !mine && !n.setlist && fill && fill.ok;
  const text = mine ? draft.setlist : n.setlist ? n.setlist.text : prefilled ? fill.text : '';
  return `${mine || n.setlist ? '' : fromLine(fill, i, sourceOn)}<form method="post" action="${GAME_ADMIN_PATH}/night" class="night">
  <input type="hidden" name="night" value="${esc(n.date)}">
  <label>Setlist as discobiscuits.net shows it: one set to a line, "Set 1:", "Set 2:", "Encore:"
    <textarea name="setlist" rows="6" required>${esc(text)}</textarea></label>
  <button class="primary" type="submit">${n.setlist ? 'Correct' : 'Confirm'} Night ${i + 1}</button>
</form>`;
}

function nightCard(run, n, i, cards, draft, fill, sourceOn) {
  const s = n.setlist;
  const status = s ? `Confirmed ${s.auto ? 'by itself ' : ''}${when(s.confirmedAt)}: ${plural(s.sets.flat().length + s.encore.length, 'song')}, ${plural(s.segues, 'segue')}`
    : n.started ? 'Started; no setlist confirmed yet' : `Starts ${when(n.startsAt)}`;
  const fiveLine = `Tonight’s Five: ${n.fives} in, ${FIVE_WORDS[n.five]}`;
  const entries = run.id === SIXER.id && i === FIVE_FROM ? `Sixer Cards: ${cards} in · ${fiveLine}` : fiveLine;
  return `<section class="note" id="night-${esc(n.date)}">
<h2>Night ${i + 1} · ${esc(day(n.date))}</h2>
<p class="meta"><span>${esc(status)}</span><span>${esc(entries)}</span></p>
${s ? setsList(s) : ''}
${n.unknown?.length ? `<p class="warn">Not in the archive, so check the spelling (a debut is fine): ${esc(n.unknown.join(', '))}</p>` : ''}
${n.started ? nightForm(n, i, draft, fill, sourceOn) : ''}
</section>`;
}

// runs: the runs that have opened, newest first: { run, nights (nights.js's nightRows), cards }. message: what the last confirm did; warn: titles to check;
// error: why it was refused, with draft (what was sent) kept in its form. prefill: admin.js's
// lookups by night; sourceOn: whether this server reads discobiscuits.net at all.
export function nightsPage({ runs, message, warn = [], error, draft, prefill = {}, sourceOn = false }) {
  return layout(GAME_ADMIN_TITLE, `${EXTRA}
<h1>${GAME_ADMIN_TITLE}</h1>
<p><a href="${JAM_ADMIN_PATH}">${JAM_ADMIN_TITLE}</a></p>
${message ? `<p class="msg" role="status">${esc(message)}</p>` : ''}
${warn.length ? `<p class="warn" role="alert">Not in the archive, so check the spelling (a debut is fine): ${esc(warn.join(', '))}</p>` : ''}
${error ? `<p class="msg" role="alert">${esc(error)}</p>` : ''}
<p class="count">Each night confirms itself from discobiscuits.net, usually within a few hours of the show, and follows corrections made there for two days. There is nothing to do here unless one is wrong or missing. A night you confirm yourself is never changed. The Sixer Card and Tonight's Five score only from what is confirmed here, and the songs it played come off the nights after it. A night can be corrected by confirming it again.</p>
${runs.map(({ run, nights, cards }) => `<h2>${esc(run.title)}</h2>\n${nights.map((n, i) => nightCard(run, n, i, cards, draft, prefill[n.date], sourceOn)).join('\n')}`).join('\n')}
<form method="post" action="${GAME_ADMIN_PATH}/logout" class="out"><button type="submit">Sign out</button></form>`);
}
