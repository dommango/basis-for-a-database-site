// /admin/game/jams: Name That Jam's boards for the admin, inside /admin/game's own sign-in, limits and headers
// (admin.js). Every day's numbers; and for one day, ?day=N, each player's score to take off the boards or put back,
// their name to hide or show, and a flag and a note only the admin sees. Nothing is deleted and every change is
// logged (jam-moderation.js). A change answers with a redirect back to the day, so a reload repeats nothing.
// No song or night is named here: a day is its number and its date.
import { z } from 'zod';
import { PLAYER_ACTIONS, numbersOf } from './jam-moderation.js';
import { NOTE_MAX, JAM_ADMIN_PATH, dayPage, daysPage } from './jam-admin-page.js';
import { jamGame } from './jam.js';

const dayField = z.string().regex(/^\d{1,6}$/, 'not a day').transform(Number);
const playerSchema = z.object({
  day: dayField,
  player: z.string().regex(/^[0-9a-f]{16}$/, 'not a player'),
  action: z.enum(PLAYER_ACTIONS),
});
const noteSchema = z.object({
  day: dayField,
  flagged: z.literal('yes').optional(),
  // A browser sends a text box's line ends as CRLF, each counting twice against what its maxlength let through.
  note: z.string().transform((text) => text.replace(/\r\n/g, '\n').trim()).pipe(z.string().max(NOTE_MAX, `the note is over ${NOTE_MAX} characters`)),
});

const EMPTY = Object.freeze({ ...numbersOf([]), flagged: false, note: '' });

// Days whose board is open now are listed before anyone is on them, so one can be flagged.
function withOpenDays(days, { from, to }) {
  const open = [];
  for (let day = Math.max(from, 1); day <= to; day++) if (!days.some((d) => d.day === day)) open.push({ day, ...EMPTY });
  return [...days, ...open].sort((a, b) => b.day - a.day);
}

// `signedIn`, `login`, `noStore` and `form` are admin.js's own; its error handler comes after these routes.
export function addJamAdminRoutes(router, { store, signedIn, login, noStore, form, logger, now }) {
  const isDay = (day) => day >= 1 && day <= jamGame.openDays(now()).to;

  async function list(res, extra = {}, status = 200) {
    const [days, log] = await Promise.all([store.jamDays(), store.jamLog()]);
    return res.status(status).type('html').send(daysPage({ days: withOpenDays(days, jamGame.openDays(now())), log, ...extra }));
  }

  async function one(res, day, extra = {}, status = 200) {
    const [board, log] = await Promise.all([store.jamDay(day), store.jamLog(day)]);
    return res.status(status).type('html').send(dayPage({ day, board, numbers: numbersOf(board.rows), log, ...extra }));
  }

  const backTo = (res, day) => res.redirect(303, `${JAM_ADMIN_PATH}?day=${day}`);
  const allowed = (req, res, next) => {
    if (!signedIn(req)) return login(res, 'Sign in first.', 401);
    return store ? next() : noStore(res);
  };

  router.get(JAM_ADMIN_PATH, async (req, res) => {
    if (!signedIn(req)) return login(res);
    if (!store) return noStore(res);
    if (req.query.day === undefined) return list(res);
    const day = dayField.safeParse(req.query.day);
    return day.success && isDay(day.data) ? one(res, day.data) : list(res, { error: 'There is no such day.' }, 404);
  });

  router.post(`${JAM_ADMIN_PATH}/player`, form, allowed, async (req, res) => {
    const parsed = playerSchema.safeParse(req.body || {});
    if (!parsed.success) return list(res, { error: 'That was not something this page can do.' }, 400);
    const { day, action } = parsed.data, changed = await store.moderateJam(parsed.data);
    if (changed === null) return list(res, { error: 'That player is not on that day’s board.' }, 404);
    if (changed) logger.info('name that jam board changed', { action, day });
    return backTo(res, day);
  });

  router.post(`${JAM_ADMIN_PATH}/day`, form, allowed, async (req, res) => {
    const day = dayField.safeParse(req.body?.day);
    if (!day.success || !isDay(day.data)) return list(res, { error: 'There is no such day.' }, 400);
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) {
      const draft = { flagged: req.body.flagged === 'yes', note: String(req.body.note ?? '') };
      return one(res, day.data, { error: `Not saved: ${parsed.error.issues[0].message}.`, draft }, 400);
    }
    const { flagged, note } = parsed.data;
    if (await store.noteJamDay({ day: day.data, flagged: !!flagged, note })) logger.info('name that jam day noted', { day: day.data, flagged: !!flagged });
    return backTo(res, day.data);
  });
}
