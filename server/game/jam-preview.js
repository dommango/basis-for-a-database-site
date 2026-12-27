// /admin/game/jams/upcoming: Call the Jam's days to come, to listen to and mark before anyone plays them, inside
// /admin/game's own sign-in, limits and headers (admin.js). It changes nothing about a day. Which take a day has and where its
// clip starts are the game's own (jam.js), worked out as asked.
//   GET  .../upcoming?days=N        the page: every day open somewhere, locked, then the next N days
//   GET  .../upcoming/script.js     its script, the game's own sound among it (jam-preview-script.js)
//   GET  .../upcoming/clips?days=N  the recording, track and start of each of those days, for the script to play
//   GET  .../upcoming/answer        one day's song and night, asked for by its day and take
//   POST .../upcoming/pick          where a day's clip should start, picked by ear, or that it should have another jam (jam-picks.js)
//   POST .../upcoming/mark          a day's mark: refused once the day has opened anywhere, or if it now has another take or start
// Blind means blind: the page names no song or night. To play a tape the browser must ask the tape hosts for it by its
// date, so the clips' answer and those requests give the night to anyone who opens the browser's network tab.
// A log line here says the day and nothing else.
import { z } from 'zod';
import { JAM_UPCOMING_PATH, NOTE_MAX, dateText } from './jam-admin-page.js';
import { jamGame } from './jam.js';
import { VERDICTS, marksOf, takeId } from './jam-marks.js';
import { OTHER_JAM, clock, fits, pickWords, picksOf, readChoice } from './jam-picks.js';
import { upcomingPage } from './jam-preview-page.js';
import { PREVIEW_SCRIPT } from './jam-preview-script.js';

export const DAYS_STEP = 14;
export const DAYS_MAX = 13 * DAYS_STEP;

const TAPE_HOSTS = 'https://archive.org https://*.archive.org';
const CSP = `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' https://api.relisten.net ${TAPE_HOSTS}; `
  + `media-src blob: data: ${TAPE_HOSTS}; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;

const daysField = z.coerce.number().int().min(DAYS_STEP).max(DAYS_MAX).catch(DAYS_STEP);
const dayTake = z.object({
  day: z.string().regex(/^\d{1,6}$/, 'not a day').transform(Number),
  take: z.string().regex(/^[0-9a-f]{16}$/, 'not a jam'),
});
const markSchema = dayTake.extend({
  start: z.string('this page is out of date; reload it').regex(/^\d{1,5}$/, 'not a start').transform(Number),
  verdict: z.enum(['', ...Object.keys(VERDICTS)]),
  note: z.string().transform((text) => text.replace(/\r\n/g, '\n').trim()).pipe(z.string().max(NOTE_MAX, `the note is over ${NOTE_MAX} characters`)),
});

const pickSchema = dayTake.extend({ choice: z.string().regex(new RegExp(`^(?:\\d{1,5}|${OTHER_JAM})?$`), 'not a start') });

// A night's key in words: its date, and which show it was on a day with two.
function nightWords(key) {
  const [, date, nth] = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/.exec(key);
  return `${dateText(Date.parse(`${date}T00:00:00Z`))}${nth ? `, show ${nth} of the day` : ''}`;
}

// `takeOf`: jam.js's, or null when the archive could not be read. `sung`: a take's id -> the stretches of it, [from, to] in
// seconds, where a singing detector heard a voice; shown beside the tape and used for nothing else. The rest are admin.js's own.
export function addJamPreviewRoutes(router, { store, takeOf, sung = {}, signedIn, login, noStore, form, logger, now }) {
  const lastOpen = () => jamGame.openDays(now()).to;
  const idOf = (day) => { const take = takeOf(day); return take ? takeId(day, take.takeKey) : null; };
  const startOf = (day) => takeOf(day)?.clip?.at ?? 0;   // a day with no tape has no clip to tell apart
  const refuse = (res, status, error) => res.status(status).json({ success: false, error });
  const allowed = (req, res, next) => (signedIn(req) ? next() : refuse(res, 401, 'sign in first'));

  function listed(days) {
    const { from, to } = jamGame.openDays(now()), first = Math.max(from, 1);
    return Array.from({ length: Math.max(to, 0) + days - first + 1 }, (_, i) => first + i);
  }

  // The day and take a request names, if that is still the day's take and one the page could show.
  function current(req, res, schema, body) {
    const parsed = schema.safeParse(body || {});
    if (!parsed.success) { refuse(res, 400, parsed.error.issues[0].message); return null; }
    const { day, take } = parsed.data, days = takeOf ? listed(DAYS_MAX) : [];
    if (!days.includes(day)) { refuse(res, 404, 'there is no such day here'); return null; }
    if (idOf(day) !== take) { refuse(res, 409, 'this day has another jam now; reload the page'); return null; }
    return parsed.data;
  }

  // The marks on some days, each with the start of the clip it was made on. One saved before starts were kept has none:
  // its clip started where the rules put it, which is kept now, so that no later change to a start can alter it.
  async function marksOn(list) {
    const marks = await store.jamMarks(list[0], list[list.length - 1]);
    return Promise.all(marks.map(async (mark) => {
      if (mark.start !== null || mark.take !== idOf(mark.day)) return mark;
      const dated = { ...mark, start: takeOf(mark.day).rulesAt };
      await store.startJamMark(dated);
      return dated;
    }));
  }

  router.get(JAM_UPCOMING_PATH, async (req, res) => {
    if (!signedIn(req)) return login(res);
    if (!store) return noStore(res);
    if (!takeOf) return res.status(503).type('text/plain').send('The archive could not be read, so there are no days to show.\n');
    const shown = daysField.parse(req.query.days), list = listed(shown), to = lastOpen();
    const [marks, picks] = await Promise.all([marksOn(list), store.jamPicks(list[0], list[list.length - 1])]);
    const days = list.map((day) => {
      const take = idOf(day), start = startOf(day);
      return { day, take, start, locked: day <= to, hasTape: !!takeOf(day)?.clip, ...marksOf(marks, day, take, start), picks: picksOf(picks, day, take) };
    });
    res.setHeader('Content-Security-Policy', CSP);
    return res.type('html').send(upcomingPage({ days, shown, more: shown < DAYS_MAX ? Math.min(shown + DAYS_STEP, DAYS_MAX) : null }));
  });

  router.get(`${JAM_UPCOMING_PATH}/script.js`, allowed, (_req, res) => res.type('text/javascript').send(PREVIEW_SCRIPT));

  router.get(`${JAM_UPCOMING_PATH}/clips`, allowed, (req, res) => {
    const days = takeOf ? listed(daysField.parse(req.query.days)) : [];
    return res.json({ success: true, data: days.filter((day) => takeOf(day)?.clip).map((day) => ({ day, take: idOf(day), ...takeOf(day).clip, ...(sung[idOf(day)] && { sung: sung[idOf(day)] }) })) });
  });

  router.get(`${JAM_UPCOMING_PATH}/answer`, allowed, (req, res) => {
    const asked = current(req, res, dayTake, req.query);
    if (!asked) return undefined;
    const { title, key, clip } = takeOf(asked.day);
    return res.json({ success: true, data: { song: title, night: nightWords(key),
      clip: clip ? `The clip starts ${clock(clip.at)} into a take of ${clock(clip.lengths[clip.k])}.` : '' } });
  });

  // Why a day to come can't be changed now, as [status, reason], or null.
  function shut(day) {
    if (day <= lastOpen()) return [423, 'this day has opened somewhere, so it is locked'];
    return store ? null : [503, 'game storage is not available'];
  }

  router.post(`${JAM_UPCOMING_PATH}/pick`, allowed, form, async (req, res) => {
    const asked = current(req, res, pickSchema, req.body);
    if (!asked) return undefined;
    const { day, take } = asked, { clip } = takeOf(day), pick = { day, take, ...readChoice(asked.choice) }, no = shut(day);
    if (no) return refuse(res, ...no);
    if (pick.start !== null && !(clip && fits(pick.start, clip.lengths[clip.k]))) return refuse(res, 400, 'the longest clip does not fit into the jam from there');
    await store.pickJam(pick);
    logger.info('call the jam day picked', { day });
    return res.json({ success: true, data: pickWords(pick, startOf(day)) });
  });

  router.post(`${JAM_UPCOMING_PATH}/mark`, allowed, form, async (req, res) => {
    const mark = current(req, res, markSchema, req.body);
    if (!mark) return undefined;
    if (mark.start !== startOf(mark.day)) return refuse(res, 409, 'this day’s clip starts somewhere else now; reload the page');
    const no = shut(mark.day);
    if (no) return refuse(res, ...no);
    await store.markJam(mark);
    logger.info('call the jam day marked', { day: mark.day });
    return res.json({ success: true, data: {} });
  });
}
