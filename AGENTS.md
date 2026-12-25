# AGENTS.md

Guidance for coding agents working in this repository. The Disco Biscuits
live archive, exported to a single static page ("Basis for a Database"; earlier "The Long Segue", the name the built file and localStorage keys still carry) plus a
small Node service that serves it.
See `README.md` for what the project is and how to run it; this file is
conventions and constraints that aren't obvious from reading the code once.

## Stack

- Node >= 22 (`engines` in `package.json`), ESM (`"type": "module"`)
- `server/`: Express 5, `zod` for config validation
- `hub/`: no framework — vanilla JS modules joined by `build.mjs`;
  `playwright` (devDependency) drives the acceptance tests
- `hub/export.py`, `hub/fetch_relisten.py`, `hub/fetch_lma.py`, `hub/fetch_setlists.py`: Python 3, stdlib only
  (`sqlite3`, `urllib`) — no `requirements.txt`, no virtualenv

## Commands

```bash
npm ci && npm --prefix hub ci   # install both package.json's deps
npm run build                   # python3 -I hub/export.py && node hub/build.mjs
npm test                        # test:server (node --test) + test:hub (python unit
                                 # tests, build, Playwright acceptance + feedback suites)
npm start                       # node server/index.js
```

Run `npm test` after any change under `hub/` or `server/` and report the
actual pass/fail output; in a checkout with no `archive/` (the public code
repo never has one) run `npm run test:fixture` and `npm run test:server:fixture`
instead. Every test is offline — no live network.

## Conventions

- **`data.json` has a hard 1,000,000-byte ceiling** (`SIZE_LIMIT` in
  `hub/export.py`). The export script fails the build if the raw JSON
  exceeds it. Adding fields to the export means checking this budget, not
  raising the limit casually.
- **`export.py` never touches the network.** It reads only local files: the committed
  `archive/db.sqlite`, `archive/relisten-cache.json` and
  `archive/lma-cache.json` (or the same three from `BISCO_ARCHIVE_DIR` when
  set), `archive/gazetteer.json` and `archive/upcoming.json`. Network access for
  relisten.net metadata lives only in `hub/fetch_relisten.py`,
  `hub/analyse_jam.py` and, at run time, `server/game/jam-tape.js` (where
  archive.org keeps the tapes of Call the Jam's open days, never a day to
  come), and for the Live Music Archive's tape facts only in
  `hub/fetch_lma.py`, and for discobiscuits.net only in
  `hub/fetch_setlists.py` and `hub/fetch_shows.py` (the user's own API key;
  their raw replies stay out of git) and, at run time, in
  `server/game/source.js` (`/admin/game`'s setlist pre-fill, behind the admin
  token, only when `DISCOBISCUITS_API_KEY` is set on the web service; nothing
  is saved until the token holder confirms), and for the band's announced dates only
  in `hub/fetch_upcoming.py`. The archive bot (`hub/bot/`, a Railway cron
  service) runs those fetchers and talks to GitHub; all of it runs separately,
  never from the build or from tests.
- **Acceptance test A7 is an outside-load allowlist.** The live page may
  load, at most: one external script (d3 from cdnjs), Google Fonts, its own
  `data.json`, the Sixer Card's and Tonight's Five's game state and Call the Jam's daily, weekly and all-time boards, step counts and tape location from its own server
  (`/api/game/sixer` and `/api/game/jam`, same origin, so no outside host), the GoatCounter beacon host when `GOATCOUNTER_CODE` is set
  (`server/config.js`), and — only after a reader presses "Hear the tape"
  or the home screen's "Play this night",
  plays Follow the Tour, presses Bisco Cracked's sound button or its
  "Play", with sound, makes its video, presses "Watch the story", "The 1-minute cut" or the film's
  Sound button in Top songs over the years, opens Call the
  Jam or a past jam (which fetches its clip but plays nothing until play or a length is pressed), or presses Continue (or Play on
  a tape that failed) on the player bar — exactly
  `api.relisten.net` and `archive.org`.
  When `SENTRY_LOADER_KEY` is configured (`server/config.js`), the Sentry
  loader script (`js.sentry-cdn.com`) and its report host are also allowed.
  Nothing else, and not sooner. The vendor IDs come from server config,
  never a literal in the page source, so the test harness — which passes
  none — loads nothing new and the default run of A7 is unaffected; separate
  checks (A7-visits, A7-errors) cover the GoatCounter and Sentry cases.
  A new module that reaches any other host, or reaches the tape hosts
  before one of those, fails A7 (`hub/tests/acceptance.mjs`).
  One same-origin exception, approved for PWA installability: when the
  server builds the page with `pwa: true` (`server/index.js`, always on in
  production), it links `/manifest.webmanifest` and registers `/sw.js`
  (`hub/manifest.webmanifest`, `hub/sw.js`, `hub/src/core/pwa.js`), which also
  fetch `/icon-192.png` and `/icon-512.png`. The test harness's default
  `serve()` passes no `pwa` option, so the default run of A7 still sees none
  of this; A7-pwa is the dedicated check for `pwa: true`, the same shape as
  A7-visits and A7-errors.
- **Tests never hit the network.** `hub/tests/*` serve the built page from a
  local static server and assert on `log.requests` (see A7 above) rather
  than hitting real hosts.
- **A merge is not done until the live site is checked.** After a merge to
  `main` that touches `hub/` or `server/`, follow `.claude/skills/verify/SKILL.md`:
  its script waits for the deploy and plays real tapes, which no test does.
- **discobiscuits.net is the golden source of truth for every fact.**
  Phantasy Tour is the second source; anything else (relisten, press,
  hand-kept tables) is only a fallback, and must be labelled when used.
- **Export-time data adjustments are documented in `hub/export.py`, not the
  source archive**: the 2025-10-31 Suwannee duplicate is deduplicated, and
  the 2015-04-22 Atlanta row (really the 2016-04-22 SweetWater 420 Fest show,
  filed under the wrong year upstream) is dropped entirely. Don't "fix" the
  sqlite archive itself to match — the adjustments belong at export time so
  the archive stays a faithful copy of the upstream source.
- **One view per tile**, registered with `HUB.register` from a file under
  `hub/src/modules/` (larger views split helpers into sibling files); the
  home screen's tiles come from that registry. The contract is documented at
  the top of `hub/src/core/registry.js`: a plain `title`, a one-line `does`
  for the tile and `how` for the view, optional `tries` (buttons that move
  the chart and return a one-sentence answer), `poster` and `mount`.
- **One page on screen at a time**: the home screen, one view, the notes
  on the data, the data dictionary, Release notes, or the Sixer Card rules. Leaving a view destroys it. Name views for what they show
  ("Tour map", not "On the Road") and keep explanatory prose out of them —
  facts belong behind a Try button or in the reader's own clicking.
- **Old addresses keep working**: `OLD_NAMES` in `hub/src/core/router.js`
  maps pre-rename hashes (`#inverted-1999-05-11`) to today's views. Renaming
  a view means adding its old id there; a retired view's address goes in
  `MOVED` there, to the view (and step) that took its job, as `#your-shows`
  opens Bisco Cracked's shows step. Marked shows still store under the
  `long-segue:yours` localStorage key for the same reason.
- **Config is read once, at the boundary**, in `server/config.js` via a
  `zod` schema; nothing else in `server/` reads `process.env` directly.
- Immutability, small functions/files, explicit error handling, boundary
  input validation, no debug logging, no hardcoded secrets — the project
  already follows these; match the existing style rather than reintroducing
  patterns it doesn't use.
- Files kebab-case, functions camelCase, constants UPPER_SNAKE_CASE (JS);
  standard Python naming in the `hub/*.py` scripts.

## Layout

See `README.md`'s "Repository layout" and "Data pipeline" sections — not
duplicated here to avoid drift between the two files.
