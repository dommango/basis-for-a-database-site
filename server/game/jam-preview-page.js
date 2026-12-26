// /admin/game/jams/upcoming's HTML: a card for each Call the Jam day being played or to come, made for a phone. A card
// says its day and date and whatever was marked on it, never the song or the night, nor does anything else in the page's
// source: the script (jam-preview-client.js) asks for those. Every value is escaped on the way out.
import { esc, layout } from '../feedback/admin-page.js';
import { JAM_ADMIN_PATH, JAM_ADMIN_TITLE, JAM_UPCOMING_PATH, JAM_UPCOMING_TITLE, NOTE_MAX, dateOf, signOut } from './jam-admin-page.js';
import { jamGame } from './jam.js';
import { VERDICTS } from './jam-marks.js';

const EXTRA = `<style>
h2{font-size:1rem;margin:0}
.tag{color:var(--now);font-weight:400;font-size:.8125rem}
.lead{margin:12px 0 0;font-size:.8125rem;color:var(--muted)}
.row{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;margin-top:4px}
.row button{padding:0 4px;min-height:48px}
.row button[aria-pressed="true"]{border-color:var(--now);color:var(--now)}
button:disabled{opacity:.5;cursor:default}
.say{margin:4px 0 0;min-height:1.5em;font-size:.875rem;color:var(--muted)}
textarea{width:100%;font:inherit;font-size:1rem;padding:8px 12px;color:var(--text);background:var(--bg);border:1px solid var(--rule);border-radius:0}
.told{display:grid;gap:2px;margin:12px 0 0;overflow-wrap:anywhere}
.told[hidden],button[hidden],textarea[hidden]{display:none}
.told small{color:var(--muted)}
.was{margin:12px 0;font-size:.875rem;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere}
.more{display:block;padding:12px 0}
</style>`;

const words = ({ verdict, note }) => [VERDICTS[verdict] || 'No mark', note].filter(Boolean).join(': ');

const plays = (day) => `<p class="lead" id="hear-${day}">Hear the clip, in seconds</p>
<div class="row" role="group" aria-labelledby="hear-${day}">${jamGame.LADDER.map((secs) =>
    `<button type="button" data-secs="${secs}" aria-pressed="false" aria-label="${secs} second${secs === 1 ? '' : 's'}" disabled>${secs} s</button>`).join('')}</div>
<p class="say" role="status" data-heard></p>`;

const marking = (day, mark) => `<div class="row" role="group" aria-label="How hard #${day} is">${Object.entries(VERDICTS).map(([id, label]) =>
  `<button type="button" data-verdict="${id}" aria-pressed="${mark?.verdict === id}">${label}</button>`).join('')}</div>
<label class="lead">Note, seen only here<textarea data-note rows="2" maxlength="${NOTE_MAX}">
${esc(mark?.note)}</textarea></label>
<button type="button" data-save hidden>Save note</button>
<p class="say" role="status" data-saved></p>`;

const heldMark = (mark) => `<p class="was"${mark ? ' data-held' : ''}>${mark ? esc(words(mark)) : 'Never marked'}</p>`;
const earlierMark = (mark) => `<p class="was" data-held><b>Earlier clip</b>, the same jam from another start: ${esc(words(mark))}</p>`;
const otherMark = (mark) => `<p class="was" data-held><b>For a different jam</b>, which this day has since dropped: ${esc(words(mark))}</p>`;

// A day as jam-preview.js gives it: { day, take, start, locked, hasTape, mark, earlier, others }; `take` is null with nothing to play.
function dayCard({ day, take, start, locked, hasTape, mark, earlier, others }) {
  const attrs = take ? ` data-take="${take}" data-start="${start}" data-marked="${mark?.verdict || ''}"${locked ? ' data-locked' : ''}` : '';
  const tag = locked ? ' <span class="tag">locked</span>' : '';
  const body = take ? `${hasTape ? plays(day) : '<p class="say">There is no tape to play for this day.</p>'}
${locked ? heldMark(mark) : marking(day, mark)}` : '<p class="say">There is no jam for this day.</p>';
  return `<section class="note" id="day-${day}" data-day="${day}"${attrs}>
<h2>#${day} · ${esc(dateOf(day))}${tag}</h2>
${body}
${[...earlier.map(earlierMark), ...others.map(otherMark)].join('\n')}
${take ? `<button type="button" data-answer>Show the answer</button>
<p class="told" role="status" data-told hidden></p>` : ''}
</section>`;
}

// days: the cards, soonest first. shown: how many days to come they cover. more: how many the next page would, or null.
export function upcomingPage({ days, shown, more }) {
  const last = days[days.length - 1].day;
  return layout(JAM_UPCOMING_TITLE, `${EXTRA}
<h1>${JAM_UPCOMING_TITLE}</h1>
<p><a href="${JAM_ADMIN_PATH}">${JAM_ADMIN_TITLE}</a></p>
<p class="count">Each day’s real clip, from where the game will start it. The song and night stay hidden until you ask, a day at a time. A mark saves as you make it; press it again to take it off. A day marked locked has already opened somewhere in the world: it still plays, but its mark can’t change.</p>
<button type="button" data-copy>Copy my marks</button>
<p class="say" role="status" data-copied></p>
<textarea data-copy-text rows="6" readonly hidden aria-label="Your marks, to copy"></textarea>
<noscript><p class="msg">This page needs JavaScript to play the clips and keep the marks.</p></noscript>
<div data-upcoming="${JAM_UPCOMING_PATH}" data-days="${shown}">
${days.map(dayCard).join('\n')}
</div>
${more ? `<a class="more" href="${JAM_UPCOMING_PATH}?days=${more}#day-${last + 1}">Show ${more - shown} more days</a>` : ''}
${signOut}
<script src="${JAM_UPCOMING_PATH}/script.js"></script>`);
}
