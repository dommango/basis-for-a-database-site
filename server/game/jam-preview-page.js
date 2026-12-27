// /admin/game/jams/upcoming's HTML: a card for each Call the Jam day being played or to come, made for a phone. A card
// says its day and date and whatever was marked on it, never the song or the night, nor does anything else in the page's
// source: the script (jam-preview-client.js) asks for those. Every value is escaped on the way out.
import { esc, layout } from '../feedback/admin-page.js';
import { JAM_ADMIN_PATH, JAM_ADMIN_TITLE, JAM_UPCOMING_PATH, JAM_UPCOMING_TITLE, NOTE_MAX, dateOf, signOut } from './jam-admin-page.js';
import { jamGame } from './jam.js';
import { VERDICTS } from './jam-marks.js';
import { OTHER_JAM, pickWords } from './jam-picks.js';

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
.picker{margin-top:12px;padding-top:4px;border-top:1px solid var(--rule)}
.jumps{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px}
.at{margin:12px 0 0;font-variant-numeric:tabular-nums;color:var(--muted)}
.at b{color:var(--text);font-size:1.5rem;font-weight:600}
input[type=range]{display:block;width:100%;height:44px;margin:0;padding:0;border:0;background:none;accent-color:var(--now)}
.strip{position:relative;height:12px;margin:0 8px;border:1px solid var(--rule);background:var(--bg)}
.strip i{position:absolute;top:0;bottom:0;background:var(--muted)}
.strip i.start{top:-4px;bottom:-4px;width:3px;margin-left:-1px;background:var(--now)}
.wide{display:block;width:100%;margin-top:8px}
.go,[data-answer]{margin-top:8px}
.picked{margin:12px 0 0;font-size:.875rem}
@media (min-width:600px){.jumps{grid-template-columns:repeat(6,1fr)}}
[hidden]{display:none!important}
.told small{color:var(--muted)}
.was{margin:12px 0;font-size:.875rem;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere}
.more{display:block;padding:12px 0}
</style>`;

const words = ({ verdict, note }) => [VERDICTS[verdict] || 'No mark', note].filter(Boolean).join(': ');

// A button for each length of clip; `kind` names what they play, the day's clip or the start being picked.
const lengths = (kind, off = '') => jamGame.LADDER.map((secs) =>
  `<button type="button" data-${kind}="${secs}" aria-pressed="false" aria-label="${secs} second${secs === 1 ? '' : 's'}"${off}>${secs} s</button>`).join('');

const plays = (day) => `<p class="lead" id="hear-${day}">Hear the clip, in seconds</p>
<div class="row" role="group" aria-labelledby="hear-${day}">${lengths('secs', ' disabled')}</div>
<p class="say" role="status" data-heard></p>`;

// What was picked for a day, on a locked one too.
const pickLine = (pick, start) => {
  const { said, copied } = pickWords(pick, start);
  return `<p class="picked" role="status" data-picked data-copied-as="${esc(copied)}"${said ? '' : ' hidden'}>${esc(said)}</p>`;
};
const otherPick = (pick) => `<p class="was" data-held><b>Picked for a different jam</b>, which this day has since dropped: ${esc(pickWords(pick, null).copied)}</p>`;

const JUMPS = Object.freeze([-30, -5, -1, 1, 5, 30]);
const jump = (secs) => `<button type="button" data-jump="${secs}" aria-label="${secs < 0 ? 'Back' : 'On'} ${Math.abs(secs)} second${Math.abs(secs) === 1 ? '' : 's'}">${secs < 0 ? '−' : '+'}${Math.abs(secs)} s</button>`;

// The whole jam to go through and pick the clip's start from by ear (jam-picker-client.js), shut until it is asked for.
const picking = (day, pick) => `<button type="button" class="wide" data-pick aria-expanded="false" aria-controls="pick-${day}" disabled>Pick the 16 seconds</button>
<div class="picker" id="pick-${day}" data-picker hidden>
<p class="told" data-pick-told></p>
<p class="at"><b data-now></b> of <span data-end></span></p>
<input type="range" min="0" step="1" data-scrub aria-label="Where in the jam">
<div class="strip" data-strip aria-hidden="true"></div>
<p class="say" data-strip-says></p>
<div class="jumps">${JUMPS.map(jump).join('')}</div>
<div class="row go"><button type="button" data-play>Play</button><button type="button" class="primary" data-set>Start here</button></div>
<p class="say" role="status" data-pick-heard></p>
<div data-chosen hidden>
<p class="lead" id="try-${day}">What players will hear from <b data-from></b>, in seconds</p>
<div class="row" role="group" aria-labelledby="try-${day}">${lengths('try')}</div>
<p class="say" role="status" data-tried></p>
<button type="button" class="wide primary" data-choose="start">Save this start</button>
</div>
<button type="button" class="wide" data-choose="${OTHER_JAM}" aria-pressed="${!!pick?.otherJam}">Use a different jam</button>
<button type="button" class="wide" data-choose=""${pick ? '' : ' hidden'}>Remove my pick</button>
<p class="say" role="status" data-pick-saved></p>
</div>`;

const marking = (day, mark) => `<div class="row" role="group" aria-label="How hard #${day} is">${Object.entries(VERDICTS).map(([id, label]) =>
  `<button type="button" data-verdict="${id}" aria-pressed="${mark?.verdict === id}">${label}</button>`).join('')}</div>
<label class="lead">Note, seen only here<textarea data-note rows="2" maxlength="${NOTE_MAX}">
${esc(mark?.note)}</textarea></label>
<button type="button" data-save hidden>Save note</button>
<p class="say" role="status" data-saved></p>`;

const heldMark = (mark) => `<p class="was"${mark ? ' data-held' : ''}>${mark ? esc(words(mark)) : 'Never marked'}</p>`;
const earlierMark = (mark) => `<p class="was" data-held><b>Earlier clip</b>, the same jam from another start: ${esc(words(mark))}</p>`;
const otherMark = (mark) => `<p class="was" data-held><b>For a different jam</b>, which this day has since dropped: ${esc(words(mark))}</p>`;

// A day as jam-preview.js gives it: { day, take, start, locked, hasTape, mark, earlier, others, picks }; `take` is null with nothing to play.
function dayCard({ day, take, start, locked, hasTape, mark, earlier, others, picks }) {
  const attrs = take ? ` data-take="${take}" data-start="${start}" data-marked="${mark?.verdict || ''}"${locked ? ' data-locked' : ''}` : '';
  const tag = locked ? ' <span class="tag">locked</span>' : '';
  const body = take ? `${hasTape ? plays(day) : '<p class="say">There is no tape to play for this day.</p>'}
${locked ? heldMark(mark) : marking(day, mark)}
${pickLine(picks.pick, start)}
${locked || !hasTape ? '' : picking(day, picks.pick)}` : '<p class="say">There is no jam for this day.</p>';
  return `<section class="note" id="day-${day}" data-day="${day}"${attrs}>
<h2>#${day} · ${esc(dateOf(day))}${tag}</h2>
${body}
${[...earlier.map(earlierMark), ...others.map(otherMark), ...picks.others.map(otherPick)].join('\n')}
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
<p class="count">Each day’s real clip, from where the game will start it. The song and night stay hidden until you ask, a day at a time. A mark saves as you make it; press it again to take it off. A day marked locked has already opened somewhere in the world: it still plays, but nothing about it can change.</p>
<p class="count"><b>Pick the 16 seconds</b> plays a day’s whole jam, song and night showing, so you can choose where its clip starts. The game keeps its own start until your pick is put in by hand; Copy my marks copies your picks too.</p>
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
