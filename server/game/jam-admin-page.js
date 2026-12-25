// /admin/game/jams's HTML: the days with their numbers, and one day with its players. Server-rendered, no script,
// made to read on a phone, in the triage page's dress; every value is escaped on the way out.
import { esc, layout } from '../feedback/admin-page.js';
import { ACTIONS } from './jam-moderation.js';
import { jamGame } from './jam.js';

export const JAM_ADMIN_PATH = '/admin/game/jams';
export const JAM_ADMIN_TITLE = 'Call the Jam boards';
export const JAM_UPCOMING_PATH = `${JAM_ADMIN_PATH}/upcoming`; // jam-preview.js
export const JAM_UPCOMING_TITLE = 'Call the Jam: days to come';
export const NOTE_MAX = 500;
const NIGHTS_PATH = '/admin/game'; // admin-page.js's GAME_ADMIN_PATH, which links here

const EXTRA = `<style>
textarea{width:100%;font:inherit;padding:8px 12px;color:var(--text);background:var(--bg);border:1px solid var(--rule);border-radius:0}
form.day{display:grid;gap:10px;margin-top:12px}
label.flag{display:flex;align-items:center;gap:10px;min-height:44px;font-size:1rem;color:var(--text)}
label.flag input{width:20px;min-height:20px;margin:0}
h2{font-size:1rem;margin:0 0 4px;overflow-wrap:anywhere}
h2.part{margin:24px 0 8px}
.tag{color:var(--now);font-weight:400;font-size:.8125rem}
.off h2 .name{text-decoration:line-through}
.steps{margin:8px 0 0;padding-left:20px;font-size:.875rem;font-variant-numeric:tabular-nums}
.log{margin:0;padding-left:20px;font-size:.875rem;overflow-wrap:anywhere}
.log li{margin:0 0 6px}
</style>`;

const DAY_MS = 86_400_000;
const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
// The game's own count of days, read back into a date: day N is N - 1 days after #1.
export const dateText = (ms) => DATE.format(new Date(ms));
export const dateOf = (day) => dateText((day - 1 - jamGame.openDays(0).from) * DAY_MS);
const when = (iso) => `${iso.replace('T', ' ').slice(0, 16)} UTC`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const round = (x) => String(Math.round(x * 10) / 10);
const scoresNight = (day) => jamGame.rulesFor(day).nights;

const alert = (error) => (error ? `<p class="msg" role="alert">${esc(error)}</p>` : '');
const spans = (parts) => `<p class="meta">${parts.filter(Boolean).map((p) => `<span>${esc(p)}</span>`).join('')}</p>`;

function numbers(d) {
  if (!d.players) return spans(['Nobody on the board', d.removed ? `${plural(d.removed, 'score')} removed` : '']);
  return spans([
    plural(d.players, 'player'),
    d.named ? `named by ${d.named}: best ${d.bestSecs} s, average ${round(d.meanSecs)} s` : 'nobody named it',
    scoresNight(d.day) ? `night found by ${d.nights}` : '',
    `points: best ${d.bestPoints}, average ${round(d.meanPoints)}`,
    d.removed ? `${plural(d.removed, 'score')} removed` : '',
  ]);
}

const STEP_WORDS = Object.freeze({
  opened: 'Opened the game',
  heard: 'Heard a clip',
  named: 'Named a song, right or wrong',
  night: 'Got to the night',
  'night-picked': 'Picked a night',
  finished: 'Finished the day',
});

// How many browsers reached each of the day's steps; a day from before they were counted says so.
function stepList({ day, steps }) {
  if (!Object.keys(steps).length) return '<p class="meta"><span>No steps counted</span></p>';
  return `<ol class="steps">${jamGame.stepsFor(day).map((s) => `<li>${esc(STEP_WORDS[s])}: ${steps[s] || 0}</li>`).join('')}</ol>`;
}

const STEPS_NOTE = 'The numbered steps are how far games got: each adds one the first time a browser reaches it that day, on the board or not. They are bare counts. No name, key or address is kept with them, and nothing ties one step to another or to a player.';

const DONE = Object.freeze({
  [ACTIONS.REMOVE_SCORE]: 'Score removed',
  [ACTIONS.RESTORE_SCORE]: 'Score restored',
  [ACTIONS.HIDE_NAME]: 'Name hidden',
  [ACTIONS.SHOW_NAME]: 'Name shown again',
});

const scoreWords = ({ secs, points, night }) => [secs ? `${secs} s` : 'not named', night ? 'and the night' : '', plural(points, 'point')].filter(Boolean).join(', ');

function logLine({ at, actor, action, day, name, detail }) {
  const what = action === ACTIONS.NOTE_DAY
    ? `${detail.flagged ? 'Flagged' : 'Not flagged'}, ${detail.note ? `note: ${detail.note}` : 'no note'}`
    : `${DONE[action] || action}: ${name} (${scoreWords(detail)})`;
  return `<li>${esc(when(at))} · ${esc(actor)} · #${day} · ${esc(what)}</li>`;
}

const logPart = (log) => `<h2 class="part">Changes, newest first</h2>
${log.length ? `<ol class="log">${log.map(logLine).join('')}</ol>` : '<p class="count">None yet.</p>'}`;

export const signOut = `<form method="post" action="${NIGHTS_PATH}/logout" class="out"><button type="submit">Sign out</button></form>`;
const flagTag = (d) => (d.flagged ? ' <span class="tag">flagged</span>' : '');

function dayCard(d) {
  return `<section class="note">
<h2><a href="${JAM_ADMIN_PATH}?day=${d.day}">#${d.day} · ${esc(dateOf(d.day))}</a>${flagTag(d)}</h2>
${numbers(d)}
${stepList(d)}
${d.note ? `<p class="text">${esc(d.note)}</p>` : ''}
</section>`;
}

// days: the store's jamDays, the newest first. log: every day's latest changes.
export function daysPage({ days, log, error }) {
  return layout(JAM_ADMIN_TITLE, `${EXTRA}
<h1>${JAM_ADMIN_TITLE}</h1>
<p><a href="${NIGHTS_PATH}">Game nights</a></p>
<p><a href="${JAM_UPCOMING_PATH}">${JAM_UPCOMING_TITLE}</a></p>
${alert(error)}
<p class="count">Open a day to remove a score, hide a name, or leave a flag or a note. Removed scores count in none of the board’s numbers.</p>
<p class="count">${STEPS_NOTE}</p>
${days.map(dayCard).join('\n')}
${logPart(log)}
${signOut}`);
}

function playerCard(day, r) {
  const tags = [r.removed && 'score removed', r.hidden && 'name hidden'].filter(Boolean).join(', ');
  const button = (action, text) => `<button type="submit" name="action" value="${action}">${text}</button>`;
  return `<section class="note${r.removed ? ' off' : ''}">
<h2><span class="name">${esc(r.name)}</span>${tags ? ` <span class="tag">${tags}</span>` : ''}</h2>
${spans([scoreWords(r), `sent ${when(r.createdAt)}`])}
<form method="post" action="${JAM_ADMIN_PATH}/player" class="set">
  <input type="hidden" name="day" value="${day}"><input type="hidden" name="player" value="${esc(r.player)}">
  ${r.removed ? button(ACTIONS.RESTORE_SCORE, 'Restore score') : button(ACTIONS.REMOVE_SCORE, 'Remove score')}
  ${r.hidden ? button(ACTIONS.SHOW_NAME, 'Show name') : button(ACTIONS.HIDE_NAME, 'Hide name')}
</form>
</section>`;
}

// board: the store's jamDay. log: that day's changes. draft: a note that was refused, kept in its form.
export function dayPage({ day, board, numbers: counted, steps, log, error, draft }) {
  const { flagged, note } = draft || board;
  return layout(`${JAM_ADMIN_TITLE}: #${day}`, `${EXTRA}
<h1>Call the Jam #${day} · ${esc(dateOf(day))}</h1>
<p><a href="${JAM_ADMIN_PATH}">Every day</a></p>
${alert(error)}
${numbers({ day, ...counted })}
${stepList({ day, steps })}
<p class="count">${STEPS_NOTE}</p>
<form method="post" action="${JAM_ADMIN_PATH}/day" class="day">
  <input type="hidden" name="day" value="${day}">
  <label class="flag"><input type="checkbox" name="flagged" value="yes"${flagged ? ' checked' : ''}>Flag this day</label>
  <label>Note, seen only here<textarea name="note" rows="3" maxlength="${NOTE_MAX}">
${esc(note)}</textarea></label>
  <button class="primary" type="submit">Save flag and note</button>
</form>
<h2 class="part">Players, in the order they came in</h2>
<p class="count">Removing a score takes it off this day’s board, its week’s and the all-time one until you restore it. Hiding a name hides it on every day, every week and the all-time board; the scores still count.</p>
${board.rows.map((r) => playerCard(day, r)).join('\n') || '<p>Nobody has put a score up.</p>'}
${logPart(log)}
${signOut}`);
}
