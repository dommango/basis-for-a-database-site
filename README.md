# Basis for a Database

**This is an unofficial fan project. It is not affiliated with, endorsed by,
or sponsored by the Disco Biscuits.** Band names, song titles and other
marks belong to their owners; this repository only arranges publicly
visible setlist facts about their shows.

## Credit: the Biscuits Internet Project

**Setlist data from the Biscuits Internet Project ([discobiscuits.net](https://discobiscuits.net)).**

Every show, setlist, segue, song, rating and lineup in this project comes
from the [Biscuits Internet Project](https://discobiscuits.net), the fan-run
archive of the Disco Biscuits at discobiscuits.net. This project only draws
pictures of what their fans have collected and kept. Without that archive,
none of this would exist. Thank you, BIP.

The site says the same in its footer, on every page, and again at the top of
its notes on the data. The data is BIP's, used under their terms, and this
repository does not relicense it. See [DATA-LICENSE](DATA-LICENSE).

The Disco Biscuits live archive as something to click around in, built
from a SQLite archive of ~1,925 shows and ~11,676 segues. The home screen
draws every night as one strip of dots with a disc you move along it, and
under it the night at the disc's centre (one played on today's date to begin
with, or on a date the band never played, a highly rated one that changes each day), every part of it a door, and lists its tiles under five headings, the
live games first, then Follow the Tour and Segue Network. A banner under its title, which a reader can
close, points out what's on, one thing at a time. Each tile opens its own interactive view: every show as its
fingerprint in the shape of the site's mark, one night's setlist drawn, song connections, segues year by
year, the chains of segues out of one song, the songs left open one night and
finished on a later one, and more. On every page but the home screen, the Menu in
the top bar goes straight to any of them. Bisco Cracked plays the nights a reader
was at back as a story, card by card, over a soundtrack of six songs on tape
(Home Again, two songs for the kind of fan they are around their own best take,
then I Remember When and Magellan); a reader with none marked yet starts on
its shows step, pasting a list in any shape (a whole Phantasy Tour list
included, with the steps to copy one) or finding shows one at a time. Call the
Jam is a daily game: the reader picks how many seconds of the day's jam they need,
from 1 to 16, hears just that much from its tape and names the song, fewer seconds
scoring more, with a streak and a share grid kept in the browser and a board for the
day to put a finished game on. Three
more views (a record book of all-time boards, the guests who sat in, and the
songs teased inside other songs) are held back from the
home screen until they're checked; their addresses
still open them (see `PREVIEW_VIEWS` below).

Follow the Tour plays the band's reach growing across a map of the world,
from one city to the whole country and abroad, set to one long, highly rated
jam with every show landing on one of its beats. Its Share button hands on a
link to the year on screen (`#follow-the-tour-2001`). Its States lens counts
the states and provinces played over any span of years or an era, with the
multi-night stands under the map, and its tour picker follows one tour stop by
stop; it took over from the retired Tour map, whose old links open the lens.

**Live:** https://basis-for-a-database.up.railway.app

The site is one self-contained HTML page (`hub/dist/the-long-segue.html`)
plus its `data.json`, served by a small Node/Express service.

## Repository layout

```
archive/        The real archive. Not in the public repository: it lives in a private data
                 repo (see "The real archive from a separate data repo"), and a public clone
                 builds from the invented fixture instead ("Without the real archive").
                 A copy checked out here for local builds and tests is gitignored.
                 It holds db.sqlite (the Biscuits setlist archive),
                 relisten-cache.json (committed cache of relisten.net
                 recording metadata, used for audio and for a track length
                 the archive's own duration_sec lacks),
                 lma-cache.json (committed cache of the Live Music Archive's tape
                 facts: taper, source, lineage),
                 gazetteer.json (committed coordinates for the archive's cities) and
                 upcoming.json (the band's announced dates, from its official tour page)
hub/            The page itself
  src/          Page source: core/ (shell, home screen, routing, the player and its bar), modules/ (the views), styles/,
                 vendor/ (third-party scripts kept in-tree: GoatCounter's count.js),
                 shell.html — joined into one file by build.mjs
                 basemap.json: the Natural Earth outlines Follow the Tour draws, inlined by build.mjs
                 jam.json: the jam Follow the Tour runs on and its beat grid, inlined by build.mjs
                 constellation.json: Every show's Eras of look-alikes arrangement, inlined by build.mjs
  manifest.webmanifest, sw.js    The PWA manifest and service worker (installability; core/pwa.js
                 registers sw.js), committed and copied into hub/dist/ by build.mjs like og/'s icons
  export.py     Reads archive/db.sqlite (+ the relisten and LMA caches and gazetteer) -> data.json
  relisten.py   Aligns relisten tracks with archive setlists (export.py imports it)
  gazetteer.py  Matches the archive's city names to gazetteer coordinates (export.py imports it)
  lma.py        Sorts Live Music Archive tapes into soundboard, audience and matrix and credits
                 their tapers (export.py imports it)
  fetch_relisten.py                 Refreshes the committed relisten cache
  fetch_lma.py                      Refreshes the committed Live Music Archive cache
  fetch_setlists.py                 Hand-run: the source's get_setlists replies -> a private raw cache
  fetch_shows.py                    New and recently changed shows from discobiscuits.net -> a bundle
  add_shows.py                      Adds a bundle's shows to archive/db.sqlite, then imports and sanitizes;
                                     --from-scratch builds a whole archive with your own key
  archive_diff.py                   Row-level markdown diff of two archive files (GitHub shows none)
  check_archive.py                  The archive's consistency checks (npm test runs them; allowlist
                                     in archive/check-allowlist.json)
  archive_totals.py                 What the archive's rows add up to, for test_export.py to compare with
  fetch_upcoming.py                 The band's announced dates -> archive/upcoming.json
  upcoming.py                       When an announced date flips to played (export.py imports it)
  bot/          The archive bot, a Railway cron service: run.py clones main and runs refresh.py
                 (daily, and on Sundays the weekly sweep; quality.py and issues.py say what it
                 proposes and what it files as an issue)
  import_setlists.py                Loads that cache's per-track facts into archive/db.sqlite
  teases.py                         Reads teases and samples out of annotation text (sanitize uses it)
  tease_names.py                    Folds the spellings of one teased song into one (export uses it)
  analyse_jam.py                    Measures Follow the Tour's jam -> src/jam.json (needs ffmpeg)
  fetch_gazetteer.py                Refreshes the committed gazetteer from the GeoNames dumps
  sanitize_archive.py               Strips/trims unshippable text from archive/db.sqlite
  make_fixture_archive.py           Builds a stand-in archive from tests/fixture-archive.json
                                     -> fixture-archive/ (gitignored), for working without the real one
  build.mjs     Inlines src/ into hub/dist/the-long-segue.html
  build-version.mjs                 The footer's build stamp (vYYYY.MM.DD-<short commit>), worked out by build.mjs
  build-views.mjs                   Finds every view and helper in src/modules/ and their load order, for build.mjs
                                     and the acceptance tests (CONTRIBUTING.md's "Add a view")
  make-basemap.mjs                  Rebuilds src/basemap.json from the us-atlas/world-atlas packages
  make-constellation.mjs            Works out Every show's Eras of look-alikes -> src/constellation.json
  og/           Social preview cards and PNG icons: template.html and cracked.html, plus the
                 mark from skeleton.mjs, rendered once by render-og.mjs (node og/render-og.mjs
                 [data.json], with network for the site's fonts) to the committed og.png,
                 og-cracked.png, favicon-32.png, apple-touch-icon.png, icon-192.png and
                 icon-512.png (the last two, the manifest's own icons), which build.mjs
                 copies into hub/dist/
  tests/        Playwright acceptance tests (acceptance.mjs, follow-the-tour.mjs,
                 follow-the-tour-sound.mjs, biscuits-cracked.mjs, biscuits-cracked-sound.mjs, biscuits-cracked-play.mjs,
                 biscuits-cracked-slice.mjs, biscuits-cracked-film.mjs, top-songs-film.mjs, name-that-jam.mjs, name-that-jam-wait.mjs, name-that-jam-board.mjs, past-jams.mjs, feedback.mjs, which check the real
                 archive's figures; cracked-story.mjs opens Bisco Cracked for a sample fan;
                 smoke.mjs, biscuits-cracked-shows.mjs, sixer-card.mjs, tonights-five.mjs, winter-runs.mjs, home-banner.mjs, move-jam.mjs and jam-preview.mjs, which hold on any archive; jam-fixture.mjs
                 answers the tape hosts)
                 and node:test suites (build-jam.test.mjs: the build refuses a jam.json with no usable
                 beat grid; drum-jam.test.mjs: Drumz, a drum jam and not a song, out of every count and list and on its own nights' setlists only, from core/drum-jam.js; unfinished.test.mjs: the Unfinished pairs core/derived.js reads off the source's completions, marks and noted finishes, loaded by
                 derived-harness.mjs on synthetic setlists; similar.test.mjs: Shows like this one
                 from core/similar.js, on the same harness; set-stats.test.mjs: openers, closers
                 and a year's typical night from core/set-stats.js, on that harness too; rarity.test.mjs: each night's
                 setlist rarity from core/rarity.js, on it too; all-timers.test.mjs: the deepest rooms
                 and the hottest weekday from core/all-timers.js, on it again; guests.test.mjs: who sat in
                 and the songs guests join most from core/guests.js, on it once more; teases.test.mjs: the songs
                 teased most and the songs that carry them from core/teases.js, on it as well; fingerprints.test.mjs:
                 each night's fingerprint and the look-alike families from core/fingerprints.js, on it too; song-disc.test.mjs:
                 each song disc's bars, baseline breaks, segue share and blue from core/song-disc.js, on it again;
                 web-orbit.test.mjs: how far out each song rides round a picked one on Segue Network, from modules/connections-orbit.js;
                 song-names.test.mjs: the most-played songs keep room for their names there, from modules/connections-names.js;
                 tree-rings.test.mjs:
                 where each night sits on the tree rings and where the drummer changes step across, from core/tree-rings.js; top-songs-run.test.mjs:
                 the plays, places, ties and moves after each show in Top songs over the years, from modules/top-songs-run.js, on that harness;
                 top-songs-story.test.mjs: the story its film tells (cast, moments, lines, both cuts' timing, stills, the tape rule and the tape line's
                 wording for a tape that is not the night's own), from modules/top-songs-story.js and top-songs-story-scenes.js, on the scripted archive in top-songs-story-archive.mjs,
                 and the film's hand-set table of tape starts (modules/top-songs-film-starts.js);
                 top-songs-play.test.mjs: its playback, every show in turn at the speed picked and by a timer with motion off, from modules/top-songs-play.js; in-the-band.test.mjs: first times with Marlon, bust-outs,
                 debuts, guest drummers, the songs still to come and their chances, from modules/in-the-band-facts.js and in-the-band-chance.js, on that harness; tape.test.mjs: Dissect a show's
                 setlist as tape from modules/one-show-tape.js; tape-cue.test.mjs: where a song starts on its tape and which song each tape track is, from core/player.js; every-show-solid.test.mjs: Every show's 3D mark, its even
                 places, the exact assignment and the clock from modules/every-show-solid.js; lengths.test.mjs: each track's length,
                 the source's own first and relisten's only in its place, from core/data.js; eras.test.mjs: the drummer-era bands
                 and the marked stretches from core/lineup.js and core/eras.js; records.test.mjs: the Record book's
                 boards, on records-fixture.mjs; paste-dates.test.mjs: the show dates Bisco Cracked's
                 shows step reads out of a pasted list (12/31/99, Dec 31 1999, a copied Phantasy Tour list, other text
                 around them) from core/paste-dates.js; cracked-facts.test.mjs: Bisco Cracked's cards,
                 the video's tape and the rule that leaves a card out of a thin list, from modules/biscuits-cracked-facts.js,
                 on derived-harness.mjs; sixer-prices.test.mjs: the Sixer Card's song prices, and the words for when each night
                 opens and locks, from modules/sixer-card-prices.js, on that harness; sixer-run.test.mjs: the page's run and the server's (server/game/run.js) held equal;
                 home-games.test.mjs: what the home screen says of the run at each moment, from core/home-games.js;
                 default-night.test.mjs: the highly rated night the site opens on each day, from core/default-night.js, on derived-harness.mjs;
                 sixer-score.test.mjs: the Sixer Card's and Tonight's Five's scores, boards and badges from modules/sixer-score.js,
                 and the newest night's result from modules/tonights-five-result.js;
                 cracked-soundtrack.test.mjs: Bisco Cracked's six-song soundtrack, the kind of
                 fan that picks two of its songs, the spare, the pinned takes and their stand-ins, which card brings each
                 song in, and the backup takes, from modules/biscuits-cracked-soundtrack.js; cracked-fans.test.mjs: the same
                 cards and each one's soundtrack for the five invented fans in sample-fans.json, on the real archive; build-changelog.test.mjs: the build refuses a
                 malformed CHANGELOG.md, and no item runs past 200 characters; changelog.test.mjs: when the unread dot on the Release notes link lights and clears, from core/changelog.js; build-version.test.mjs: the footer's build stamp; build-views.test.mjs: every view in src/modules/ is found and each helper loads before what reads it;
                 name-that-jam.test.mjs: Call the Jam's day's take under each day's rules, the pool walked once through, clip start, hints and the year on request, the song finder, a song's nights by year and month, how close a wrong call came, lengths and how each went, the last seven days, what the home screen's tile says, points out of ten, badges, share text,
                 saved games, the replay of a sent game, the days a board is open, when a day is over everywhere, the week a day is in and the board's order, from modules/name-that-jam-game.js, each step told once a day whatever other tabs are open, from modules/name-that-jam-steps.js, and each clip's loudness, from modules/name-that-jam-level.js, on derived-harness.mjs;
                 name-that-jam-move.test.mjs: the code a move carries, two devices' games brought together and what is asked first, from modules/name-that-jam-move.js;
                 tile-art-bounds.test.mjs: the Unfinished, Dissect a show and Segue Network home tiles' art stays inside
                 its 120x46 canvas, from modules/unfinished.js, modules/one-show.js and modules/connections.js, on that harness;
                 contrast.test.mjs: text colours in src/styles/tokens.css
                 clear WCAG AA)
  test_export.py                    Python unit tests for export.py
  test_gazetteer.py                 Python unit tests for gazetteer.py
  test_sanitize_archive.py          Python unit tests for sanitize_archive.py
  test_archive_clean.py             Checks the archive file itself holds none of the text
                                     sanitize_archive.py strips
  test_fixture_archive.py           Python unit tests for make_fixture_archive.py
  test_setlists.py                  Python unit tests for fetch_setlists.py, import_setlists.py and
                                     teases.py, on the hand-built tests/setlists-fixture.json
  test_tease_names.py               Python unit tests for tease_names.py
  test_add_shows.py                 Python unit tests for fetch_shows.py, add_shows.py and
                                     archive_diff.py, on the hand-built tests/new-shows-fixture.json
  test_upcoming.py                  Python unit tests for the announced dates (tests/seated-fixture.json),
                                     their export, and fetch_relisten.py --since
  test_bot.py                       Python unit tests for the archive bot's settings, PR rules and git
  test_bot_quality.py               Python unit tests for the weekly sweep, its data-quality rules
                                     and issues, and a stubbed Sunday dry run end to end
  test_check_archive.py             Python unit tests for check_archive.py, on tiny invented archives
server/         Express app: serves hub/dist/
  db.js         Postgres pool and the migration runner (migrations/, applied at boot)
  migrations/   versioned, idempotent SQL: the reader_feedback, game_cards, game_nights, game_fives and game_jams tables,
                 and what /admin/game/jams keeps (hidden names, day notes, the log of changes, how many browsers reached each step, the marks on days to come and the clip starts picked for them)
  feedback/     POST /api/feedback (reader notes) and /admin/feedback (the private triage page)
  game/         the Sixer Card's and Tonight's Five's /api/game/sixer routes, the run and its locks, the stores,
                 the setlist reader, /admin/game (where each night's setlist is confirmed) and its
                 discobiscuits.net pre-fill (source.js); and Call the Jam's daily, weekly and all-time boards and step counts at /api/game/jam
                 (jam-route.js), its answers worked out by the page's own rules (jam.js), its totals in jam-totals.js,
                 where the open days' tapes are kept (jam-tape.js)
                 and its boards looked after at /admin/game/jams (jam-admin.js, jam-moderation*.js), its days to come
                 heard, marked and given a start by ear at /admin/game/jams/upcoming (jam-preview*.js, jam-marks.js, jam-picks.js,
                 jam-picker-client.js, jam-take-client.js)
  tests/        node:test unit/integration tests
.claude/skills/verify/
                A skill for coding agents: live.mjs checks the live site after a deploy. Not part of npm test or CI
```

## Data pipeline

```
archive/db.sqlite  --export.py-->  hub/data.json  --build.mjs-->  hub/dist/the-long-segue.html
      ^                                                 ^
      |                                                 |
archive/relisten-cache.json (tape lengths, recording ids, tape counts and ratings; read, never fetched live)
archive/lma-cache.json      (each tape's taper, source and lineage; read, never fetched live)
archive/gazetteer.json      (one coordinate per city; read, never geocoded live)
archive/upcoming.json       (the band's announced dates; read, never fetched live)
                                            hub/src/basemap.json (Natural Earth outlines, inlined)
                                            hub/src/jam.json     (the jam and its beats, inlined)
                                            hub/src/constellation.json (Every show's eras layout, inlined)
                                            CHANGELOG.md         (the Release notes page, inlined)
```

`export.py` never touches the network — it only reads the sqlite archive,
the relisten and Live Music Archive caches (from `archive/`, or from
`BISCO_ARCHIVE_DIR`; see "The real archive from outside the repository"),
the committed gazetteer and the committed announced dates, so the
export and every test run offline and deterministically. `build.mjs` inlines
`hub/src/basemap.json` into the page, so the published site asks no tile or
map server for anything. It enforces a **1,000,000-byte limit** on the
raw `data.json` (`SIZE_LIMIT` in `export.py`) and fails the build if exceeded.

## Data and provenance

- **Sources:** setlist data from the Biscuits Internet Project
  ([discobiscuits.net](https://discobiscuits.net)). The show, rating and
  track-length data come from there too.
  [relisten.net](https://relisten.net) supplies the track timing the archive
  lacks. Whether a night's tapes are soundboard, audience or matrix, and who taped them, comes from the
  [Live Music Archive](https://archive.org/details/DiscoBiscuits) at
  archive.org. This repository is not affiliated with any of these sites.
- **Tape facts:** `hub/lma.py` sorts each tape by its source chain: a chain
  that starts at the board or a broadcast is a soundboard, the board mixed
  with mics is a matrix, anything else is an audience tape (mics placed "at
  SBD" are a taper spot, not a source); a tape whose sets come from different
  sources counts as each. Taper names are shown as archive.org
  has them, with spellings that differ only in case or spacing merged and any
  email address cut at fetch time. Taper notes and reviews stay on
  archive.org; Dissect a show links to the date there.
- **Place data:** `archive/gazetteer.json` holds one coordinate per city the
  archive uses, resolved once from the
  [GeoNames](https://www.geonames.org/) country dumps, which are licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The map outlines
  in `hub/src/basemap.json` are derived from
  [Natural Earth](https://www.naturalearthdata.com/) (public domain) by way of
  the `us-atlas` and `world-atlas` packages. A few archive places no name
  match can find (a misfiled state, an island, a resort road) are pinned to
  one GeoNames id each (see `PLACE_ALIASES` in `hub/gazetteer.py`). A city
  still without a match is left unplaced: the map leaves that venue off and
  Follow the Tour says how many it left off, rather than putting a show
  somewhere it was not.
- **Snapshot:** the archive bot (see "Daily archive refresh") proposes each
  new night as a pull request, so the archive moves with the band; the page's
  About the data page names the date it was last refreshed and its last show.
- **Documented fixes**, applied at export time rather than to the
  source archive, so the archive's setlist facts stay a faithful copy of
  upstream (the archive is a sanitized copy; see below):
  - **2025-10-31 duplicate**: the archive's setlist-recovery step stored the
    2025-10-31 Suwannee Music Park show twice; the export keeps it once.
  - **2015-04-22 phantom**: a row filed as
    `2015-04-22-centennial-olympic-park-atlanta-ga` is upstream mislabeling
    of the real 2016-04-22 SweetWater 420 Fest show; the export drops the
    phantom row entirely (see `PHANTOM_SHOWS` in `hub/export.py`).
  - **2000-12-28 "Home"**: the archive's song "Home" is LCD Soundsystem's,
    debut 2015-07-18; the one 2000-12-28 setlist line under that title is
    almost certainly Home Again (Marc Brownstein, debuted 2000-08-26),
    entered under the wrong title upstream. The export recasts that one
    track as Home Again (see `TRACK_TITLE_FIXES` in `hub/export.py`).
    Upstream has since split that one play onto a second song of its own,
    also called "Home"; with its only track recast the row holds nothing, so
    the export drops it (see `PHANTOM_SONGS` in `hub/export.py`).
  - **2023-10-13 Harpa, Reykjavik**: listed on discobiscuits.net's own index
    only, with no setlist, tape, press or Phantasy Tour record; the band's
    only Harpa run was 2023-05-20 to 05-22. The export leaves it out
    everywhere until more evidence turns up (see `UNCONFIRMED_SHOWS` in
    `hub/export.py`).
  - **2011-01-21 Mayan Holidaze lineup**: upstream's show lineup has Ryan
    Stasik on bass instead of Marc Brownstein, but its own track data has
    Brownstein on every song but the On Time encore, Stasik's one sit-in.
    The export restores Brownstein to the lineup (see `LINEUP_FIXES` in
    `hub/export.py`).
  - **Stranded songs**: a song no exported setlist plays is left out, so
    nothing ships with no plays and no debut. Upstream renames a track by
    filing it under a new song and leaving the old row behind, as it did to
    2026-12-15's Improv Jam, retitled "'Sixer' Improv Jam" (see
    `songs_held()` in `hub/export.py`).
  - **Song stats**: each song's times played, debut and last played are
    recomputed from the exported setlists rather than copied from upstream
    (see `song_stats()` in `hub/export.py`).
  - **Song kinds**: each song is exported as a cover, an original or a
    mashup ("X x Y" titles, counted as neither). Band-written songs the
    archive files as covers (Allen Aucoin's credits, side-project authors,
    songs with no listed author) are exported as originals (see `KINDS` and
    `ORIGINAL_AUTHOR_ALIASES` in `hub/export.py`).
  - **Split venues**: venues are keyed on their slug, so spellings of one
    venue merge, plus an alias map for the rooms whose slugs differ too —
    one long-standing pair in Charlottesville and the rooms upstream has
    given a new slug and moved only some of their shows onto
    (see `VENUE_SLUG_ALIASES` in `hub/export.py`).
  - **Song titles**: the page shows each title with straight quote marks
    and no stray outer spaces; the archive keeps upstream's spelling (see
    `tidy_title()` in `hub/export.py`).
  - **Tease spellings**: the spellings of one teased song count as one,
    linked to the archive's own song where it has one; the band's own
    segments the archive keeps no song for (Tractorbeam (Eden), History of
    the Disco Biscuits) are credited to the band; two titles glued into
    one note are split, and the source's artist misspellings are corrected.
    The `teases` table keeps the source's spelling (see `hub/tease_names.py`
    and `tidy_teases()` in `hub/export.py`).
- **What was deliberately removed, and why:** the committed archive is a
  faithful but sanitized copy of upstream. Setlist facts (dates, venues,
  songs, segues, ratings) are untouched, but it never ships song lyrics (the
  band's copyrighted text), fan-contributed show notes, or fan jam reviews.
  Before it empties the show notes, it keeps one word
  for why a date the archive does not count is not a concert (cancelled,
  radio, studio or VIP) in `shows.status`, so the page can say so without
  shipping the note. Track annotations loaded by `hub/import_setlists.py` go
  the same way: only the teases read out of them (kind, title, artist, the
  song they name) stay, in the `teases` table. `hub/sanitize_archive.py` applies this to
  the archive's `db.sqlite` itself; re-run it after refreshing the archive from a
  new upstream snapshot.
- **License:** the code is MIT-licensed (see [LICENSE](LICENSE)). The data
  under `archive/` and in the generated `data.json` is not this project's to
  license, and no license is granted over it (see
  [DATA-LICENSE](DATA-LICENSE)). The setlist data is the Biscuits Internet
  Project's, used under discobiscuits.net's terms: credit wherever it is
  shown, non-commercial use only, and no resale or redistribution as a
  dataset. The Live Music Archive's tape facts and relisten.net's recording
  data are credited here and not relicensed. The community ratings are
  third-party content from discobiscuits.net users, credited and not
  relicensed.

### Reporting data corrections

Setlist facts (dates, venues, songs, segues) are corrected at the source,
discobiscuits.net; this repo takes reports of facts the site shows wrongly.
See [CONTRIBUTING.md](CONTRIBUTING.md) for which goes where.

## Build, test, run locally

Requires Node >= 22 and Python 3 (stdlib `sqlite3` only, no pip packages).

```bash
npm ci                 # root deps (server): express, zod
npm --prefix hub ci     # hub devDependencies: playwright, us-atlas, world-atlas
npx --prefix hub playwright install chromium   # the browser the tests drive (once)

npm run build:fixture          # builds the page from the invented fixture archive
npm run test:fixture           # build:fixture, then every suite that needs no real archive
npm run test:server:fixture    # the server tests on the same page
```

That is the whole loop for working on the code, and it is what CI runs. It
needs no discobiscuits.net API key and no copy of the real archive, which the
public repository does not carry (see "Without the real archive" below).

With a real archive in reach (the private data repo's own checkout, or your
own copy built with your own key, pointed at with `BISCO_ARCHIVE_DIR`; see
CONTRIBUTING.md's "Building the archive yourself"), the full build and every
suite run too:

```bash
npm run build           # python3 -I hub/export.py && node hub/build.mjs
npm test                 # npm run test:server && npm run test:hub
```

With no archive there, `npm run build` stops at once and names the ways to
get one, rather than building a page with no data.

`npm run test:server` runs the build, then `node --test server/tests/*.test.mjs`
(unit + integration, no live network required; the boot test starts the real
entry point, which serves the built page). `npm run test:hub` runs `hub`'s own
test script, which
chains: Python unit tests for `export.py`, `gazetteer.py`,
`sanitize_archive.py` and the fixture archive, a check that the archive file
itself is sanitized (`test_archive_clean.py`), the build's jam check (`tests/build-jam.test.mjs`) and build-stamp check
(`tests/build-version.test.mjs`), the Unfinished
pairs' unit tests (`tests/unfinished.test.mjs`), the white-whale
check (`tests/white-whale.test.mjs`), the drummer-era spans and the lineup table
(`tests/eras.test.mjs`), the Record book's board checks
(`tests/records.test.mjs`), the palette contrast check (`tests/contrast.test.mjs`:
every text colour token clears WCAG AA, 4.5:1), the build, the discobiscuits.net
link check (`tests/site-pages.test.mjs`: every show's and song's link lands on the
slug the archive holds), Bisco Cracked's facts for the five sample fans
(`tests/cracked-fans.test.mjs`), then the Playwright smoke suite (`tests/smoke.mjs`:
every view opens without "This view couldn't draw", every Try returns without an
error, A7 holds, and Top songs over the years plays through every show,
on whatever archive was built), the Playwright
acceptance suite (`tests/acceptance.mjs`: the home screen, every view, every Try button; the top bar's Menu and search; the data dictionary; the player bar: walking
every page while the tape plays, a reload that starts nothing and offers Continue, Continue reaching only the
two tape hosts (A7-bar), closing the bar forgetting the place, a track that will not load, the phone seek line's drag, and the bar never covering the data credit or the feedback button, at desk and phone width),
the Follow the Tour map suite (`tests/follow-the-tour.mjs`: playing, stepping
years, what the map keeps from earlier years, the camera, the totals and
callouts, sharing a year, reduced motion, a picked tour stepped stop by stop, the
States lens, the stage on a phone), the Follow the Tour sound suite
(`tests/follow-the-tour-sound.mjs`), the Bisco Cracked story suite
(`tests/biscuits-cracked.mjs`: every card for the five sample fans at phone, short-phone and
desk width with motion on and off, the fans' colours, a thin list's short story,
five frames of every segue, stops, reduced motion, the story's input, the way
out into Every show's clock with only the fan's nights lit, the flash into the
Photograph, its four share-picture shapes, silent sharing and the `/cracked`
share landing), the
Bisco Cracked sound suite (`tests/biscuits-cracked-sound.mjs`: A7-recap, that the
story reaches neither tape host before its sound button is pressed; that every card of every
sample fan plays a song of its soundtrack and its tape line names only what is really playing; the next
song's tape primed at its cue and heard within 400 ms of the hand-off on a slow stubbed link; the
crossfades, set breaks with no silence, carries and fast taps; the soundtrack closing on I Remember When and Magellan
under the Photograph; a tape that will not come giving way to its other takes; a fade held at 0 until its tape
plays; on a link slower than a card, the first tape to arrive playing until the card on the
stage has its own; a card whose tape has not sounded 2 s before the end of its dwell standing there for it,
3 s at most (6 s for the card the sound was turned on at), so its last 2 s play under its tape; a paused story pausing the tape;
the playback audio session and Tap to hear it; back from the background with the audio interrupted, a first tap on the card
waking it without moving on; the cooking screen naming the take that plays when another steps in; with both
tape hosts stubbed), the Bisco Cracked play suite (`tests/biscuits-cracked-play.mjs`: the story
playing itself to the Photograph for every sample fan, each card's dwell, its build and count-up,
pause, Space and press-and-keep, reduced motion, a hidden tab), the Bisco Cracked tape-slice suite
(`tests/biscuits-cracked-slice.mjs`: a card's tape fetched as a 12 s slice by byte range from its cue and
played from memory, the next stretch fetched before the slice runs out, the tape streaming as before where
a range is refused, and a slice aborted or freed with its tape; with both tape hosts stubbed), the Bisco Cracked video suite
(`tests/biscuits-cracked-film.mjs`: the reel's timeline and frames, a real recorded MP4 with the
top night's tape and its credit, the step-down from an MP4 that is not H.264, the silent video where a
browser will not record sound, sharing and saving it), the Bisco Cracked shows-step suite
(`tests/biscuits-cracked-shows.mjs`: on a phone, a reader with no shows landing on the step, a
copied Phantasy Tour list and a search each taking three taps into the story, Play, with sound, turning
the story's sound on inside the same press and asking only the two tape hosts, Play without sound asking none, the list by year with Undo,
Clear all asking first and undone, the feedback button clear of Play, Your shows on every card, the cooking screen's steps, slow tape, failed tape, stalled fonts, Skip and reduced motion, the old `#your-shows` address, the `/cracked` landing, refused storage and the home tile), the
Top songs film suite (`tests/top-songs-film.mjs`: the three ways in, no tape host asked without sound or before the press (A7-film), the first
tape from its start point, a slow tape and one that will not come, no hyphenated word broken at three widths, the feedback button put away
while the stage is on, a jump, the finish as one take, no silence inside a take while archive.org is slow, scene names under the bar shown only whole, stills with motion off, pause and the keys, To the board, the last tape fading out at
the end with the player bar left as it was, and the one-minute cut; with both tape hosts stubbed), the
Call the Jam suite (`tests/name-that-jam.mjs`: the clip fetched as the page opens and never from the home screen, nothing played before a press, a 1 s press
playing what was fetched and asking for a name, a lost fetch asked for again, each clip's loudness evened out, Enter naming a song only when it is the one match, a wrong name needing a longer listen, points, a share text that
names no song or night, the day kept on reload, a missing tape said plainly, a lost day on a phone, the year and
first-letter hints on a day of the easier rules, and, on a day that scores the night, the night asked for only once
the song is settled, its years and months, the year on request, a night scored without the song, a tap that only selects and the bar that settles it, games kept from before,
two shows on one date told apart, giving no night asked about first, long venue names inside their own rows, the result card with how close the call was, its streak and countdown, the board's
scores clear of the feedback button, yesterday's answer held until its day is over everywhere, a tape that never starts said plainly, a lost slice streamed only on a press, the play button and strip through a miss and a jump, the ring filling over the clip's length, the tape playing on once the song is settled, the returning reader's streak card, and the play button on a small phone's first screen; with both tape hosts stubbed), the Call the Jam slow-tape suite (`tests/name-that-jam-wait.mjs`: archive.org answering after 1, 9 and 20 s, never answering, failing as the page opens and refusing
slices, the item's own server bringing the clip while the usual address is slow and the usual address bringing it when that server can't, retried and streamed as ever while that server hangs, the clip had with no metadata request where the page's own server says where the tape is and with one where it can't or is wrong, with no slow request dropped, the wait shown on screen throughout, archive.org named only while it is being asked, the bar still for reduced motion, a press using the page's own fetch, the track streamed only once no other request to the usual address is out, and another player taking the speakers ending a press at once), the Past jams suite (`tests/past-jams.mjs`: the calendar's cells, a day locked until it is over everywhere, a past game all blue and kept out of the streak, the tile and every board, each day's own rules, Deal me one, and the calendar at three widths), the Call the Jam board suite (`tests/name-that-jam-board.mjs`: on phones, against the real game
server, a game put on the day's board only when first asked, by itself on later days until the box is unticked, the row found again on reload, a name already taken,
ties, an edited win refused, a day that is over, long names at 320 px, a copy with no game server, a board that failed to load asked for again, focus kept on the
reader's line after a save, the next day's board taking the reader's game under their name but not yesterday's player id, a night sent with its game and scored out of ten, and the all-time board: totals over days, the reader's own row under the first 20, no key made just to look, a link straight to it, and a board that is empty or can't be reached; and the week's: seven bars and a total out of 70, a new one each Monday, and a removed score gone from it), the
feedback-widget and footer-link suite (`tests/feedback.mjs`), and the Sixer Card suite (`tests/sixer-card.mjs`: a card filled,
saved, changed and read back against the real game server, its share picture, a name already taken, a save after
the lock refused and every card public once locked, the home screen's tiles, countdown and phone line following the run and asking for it again on each return, and a copy of the page with no game server) and the Tonight's
Five suite (`tests/tonights-five.mjs`: a night waiting for the night before, a five picked, tagged, saved and shared,
a name held by another device, a save after the night starts refused, fives scored once the setlist is in, last night's
result above the entry, a player's own row marked and linked to on every board, a row opening its picks by tap or key, the
Sixer Card's late-fan link and its scored board, and a copy with no game server), and the home banner suite
(`tests/home-banner.mjs`: the home screen's announcements turning by themselves, held still under the pointer, the focus
and reduced motion, closed for good, taken down once out of date, each opening what it announces, and at phone and desk width), the Move your games suite (`tests/move-jam.mjs`: a link
or a pasted code carrying the key, name and games, the link cleared from the address before the error reporter sees it and kept
out of the offline copy, and a device with its own games asked before any are merged or replaced), and the days-to-come suite (`tests/jam-preview.mjs`: the
admin's board naming no song or night until asked, each clip's start and length, marks kept, locked or told apart when a day's jam or its start changes, a start picked by ear from the whole jam, on invented jams and with any real host refused). `node
tests/screens.mjs [outDir]` screenshots every view (held-back ones included) and
the notes, data dictionary and Release notes pages at desktop and 390 px phone width, lays the phone
shots out on one sheet (`phone-views.png`), then draws Bisco Cracked's
contact sheets (every card of the five sample fans, and five frames of every
hand-off, one picture per width); add `cracked` after the folder for the sheets alone,
or `views` to skip them. Every test runs with
no network access; acceptance test **A7** specifically asserts the page
makes zero network requests outside an allowlist — one script (d3 from
cdnjs), Google Fonts, `data.json`, the game state (Sixer Card and Tonight's Five) and Call the Jam's
boards, step counts and tape location from the page's own server (`/api/game/sixer`, `/api/game/jam`), the GoatCounter beacon host when
`GOATCOUNTER_CODE` is set, and (only after a reader presses "Hear
the tape" or the home screen's "Play this night", plays Follow the Tour, presses Bisco Cracked's sound button or its "Play", with sound, makes its video,
presses "Watch the story", "The 1-minute cut" or the film's Sound button in Top songs over the years,
or presses Continue, or Play on a tape that failed, on the player bar)
`api.relisten.net` and `archive.org`. Call the Jam and a past jam alone ask those two as they open, for the day's clip, and play
nothing until play or a length is pressed.
When `SENTRY_LOADER_KEY` is set, the Sentry loader script
(`js.sentry-cdn.com`) and its report host are also allowed; the test
harness injects no key or code, so A7 itself is unaffected and separate
checks (A7-visits, A7-errors) cover those cases with a fake code and key.
The server's page (`pwa: true`, always on in `server/index.js`) also links the
page's own `/manifest.webmanifest` and registers `/sw.js`, which fetch
`/icon-192.png` and `/icon-512.png`: the one same-origin addition, which the
harness's default `serve()` leaves out and A7-pwa checks.

To run the sound overlay's checks on their own:

```bash
npm --prefix hub run test:follow-the-tour-sound
```

That suite drives the jam behind Follow the Tour with both tape hosts stubbed
(`tests/jam-fixture.mjs` answers `api.relisten.net` with a recording built from
the tape lengths in the page's own data.json, and `archive.org` with a byte-range-serving
silence as long as the jam): play starts the jam, pause and resume hold and
pick it up, mute, jumping a year seeks the jam to that year's place in it, every
stop of the tour sits on a beat of the grid, a recording that cannot be read
says so and the tour runs on silently, no request leaves the two allowed
hosts, and the jam and the player bar never sound together (S11).

### Without the real archive

The real archive is the Biscuits Internet Project's data (see
[DATA-LICENSE](DATA-LICENSE)), and the public repository does not carry it:
it lives in a private data repo that only the live site's build reads (see
"The real archive from a separate data repo" below). You need neither it nor
a discobiscuits.net API key to work on the code:

```bash
npm run build:fixture   # builds the page from a small invented archive
npm run test:fixture    # build:fixture, then every suite that needs no real archive
```

`hub/tests/fixture-archive.json` is an archive in the real one's schema, made
up from end to end: 24 invented venues in real cities, 29 invented songs and
120 nights from 1999 to 2025, with two tours of eight shows or more,
multi-night stands, New Year's runs, a song that sits out more than 100
setlists before it comes back, an overdue song, covers, a mashup, songs left
unfinished and finished on a later night, performance marks, sit-ins, teases,
a drummer change, a cancelled date and a double date. It carries no lyrics,
show notes or fan reviews. Every name and number in it is made up except the
cities' coordinates, which it carries as its own small gazetteer (GeoNames,
CC BY 4.0). `hub/make_fixture_archive.py` turns it into
`fixture-archive/db.sqlite` (gitignored), plus empty relisten and Live Music
Archive caches, that gazetteer and an `upcoming.json` of invented announced
dates, and `build:fixture` points the export at that folder with
`BISCO_ARCHIVE_DIR`, `BISCO_GAZETTEER` and `BISCO_UPCOMING`, so it reads nothing
under `archive/`. `test:fixture` runs the Python tests for the fixture, the
gazetteer and the tape facts, the `node:test` suites that run on synthetic
data (the build checks, the changelog, the derived views, the tape, the white
whale, the eras, the Record book and the colour contrast) and the Playwright
smoke, Bisco Cracked shows-step, Sixer Card, Tonight's Five, winter runs, home banner, Move your games and days-to-come suites on the fixture-built page. `npm run test:server:fixture` runs the
server tests on the same page. The tests that read the real archive, and the
Playwright suites that check its real figures (`acceptance.mjs`,
`follow-the-tour.mjs`, `follow-the-tour-sound.mjs`, `biscuits-cracked.mjs`, `biscuits-cracked-sound.mjs`,
`biscuits-cracked-play.mjs`, `biscuits-cracked-slice.mjs`, `biscuits-cracked-film.mjs`, `top-songs-film.mjs`, `name-that-jam.mjs`, `name-that-jam-wait.mjs`, `name-that-jam-board.mjs`, `past-jams.mjs`, `feedback.mjs`), need the
real archive and run under `npm test`.

A view the archive is too thin to draw (too few rated setlists to chart, no jam
on tape) says so in one line instead of drawing: it returns
`HUB.tooThin(root, why)` from its poster (`hub/src/core/hub.js`). A new view
that needs data the fixture lacks adds invented rows to the fixture in the
same pull request. The smoke suite fails a view that shows that line; set
`SMOKE_ALLOW_THIN=1` to run it on your own archive that really is too thin.

Have a discobiscuits.net API key of your own? CONTRIBUTING.md's "Building the
archive yourself (bring your own key)" walks through pulling your own copy of
the archive from the source into a gitignored `my-archive/` and building
against it.

### The real archive from outside the repository

The export reads `db.sqlite`, `relisten-cache.json` and `lma-cache.json` from
`BISCO_ARCHIVE_DIR` when it is set (a relative path is taken from the
repository root, whatever the working directory), and from the committed
`archive/` when it is not. The tests that read the archive (`test_export.py`,
`test_archive_clean.py`, `test_sanitize_archive.py`, `test_setlists.py`)
follow the same setting, and so do the hand-run scripts below
(`fetch_relisten.py`, `fetch_lma.py`, `fetch_setlists.py`,
`import_setlists.py`, `sanitize_archive.py`, `fetch_gazetteer.py`): with no
path argument they read and write the same files the export does.
`BISCO_DB`, `BISCO_RELISTEN` and `BISCO_LMA` still override one file each.
`archive/gazetteer.json` (GeoNames, CC BY 4.0) is read from `archive/`, not
`BISCO_ARCHIVE_DIR`; `BISCO_GAZETTEER` overrides it (the data-repo build
below and `build:fixture` use that), and `archive/upcoming.json` likewise,
overridden by `BISCO_UPCOMING` (both use that too). The Dockerfile takes `BISCO_ARCHIVE_DIR`
as a build argument: a folder in the build context, relative to the
repository root. With the build argument `BISCO_FIXTURE=1` it builds the
image from the invented fixture archive instead, as CI's `docker` job does.

```bash
BISCO_ARCHIVE_DIR=/path/to/archive npm run build
```

### The real archive from a separate data repo

The code and the real archive live in two repositories. The public code
repo, [`dommango/basis-for-a-database-site`](https://github.com/dommango/basis-for-a-database-site),
carries no archive at all, only the invented fixture. The real archive lives
in the private data repo, `dommango/basis-for-a-database`, as `archive/` at
its root; the archive bot commits its refreshes there. The live site's
Railway build therefore clones the real archive at build time instead of
reading it from the build context: set two Railway service variables on that
build, `BISCO_DATA_REPO_URL` (the data repo's host and path, no scheme:
`github.com/dommango/basis-for-a-database.git`) and `BISCO_DATA_REPO_TOKEN`
(a token scoped to read that repo's contents, never written in either
repository). The Dockerfile clones it into a build-only directory and reads
the export, the gazetteer and the announced dates included, from its
`archive/` subfolder. An optional third variable, `BISCO_DATA_REPO_SHA`,
pins the data commit to build and keys the clone's build cache to it, so a
data change is picked up even on a redeploy of the same code commit. Set neither of
the first two, and the build reads `archive/` from its own build context: a
build of the data repo's own checkout, which still carries the code, works
from its committed archive; a build of the public code repo, which has none,
stops at the export with a message naming both variables, rather than
building a page with no data. Setting only one of the two fails the build on
purpose, rather than silently falling back to a possibly stale committed
archive. The exact human steps (the token's minimal scope, where each
variable goes, and moving the live service onto the public repo) are in
[`docs/private-data-repo-setup.md`](docs/private-data-repo-setup.md).

### Refresh the relisten cache

```bash
python3 -I hub/fetch_relisten.py [db.sqlite] [cache.json]
```

Defaults to the export's `db.sqlite` and `relisten-cache.json` (in
`BISCO_ARCHIVE_DIR` when set, else `archive/`). Re-run and
commit the result when the archive snapshot moves on. This section and the
four after it maintain the real archive, so they run in the private data
repo's checkout (or on your own archive through `BISCO_ARCHIVE_DIR`), and
what they change is committed there, never to the public code repo.

### Refresh the Live Music Archive cache

```bash
python3 -I hub/fetch_lma.py [cache.json]
```

Defaults to the export's `lma-cache.json` (in `BISCO_ARCHIVE_DIR` when set,
else `archive/`). One request to archive.org's
`advancedsearch` for the `DiscoBiscuits` collection. Re-run and commit the
result when the archive snapshot moves on.

### Import the source's per-track facts

```bash
DISCOBISCUITS_API_KEY=... python3 -I hub/fetch_setlists.py [cache.json] [db.sqlite]
python3 -I hub/import_setlists.py private/setlists-raw.json [db.sqlite]
python3 -I hub/sanitize_archive.py [db.sqlite]
```

`fetch_setlists.py` asks the discobiscuits.net MCP server's `get_setlists`
tool for every show the archive holds, 25 at a time and at most one request
every 1.1 seconds (the server allows 60 a minute). It needs your own API key
(Settings on your discobiscuits.net profile; see
https://discobiscuits.net/mcp-info), read from `DISCOBISCUITS_API_KEY` only and
never printed or stored. The raw cache, by default `private/setlists-raw.json`,
holds fan-written text, so the script refuses to write it anywhere git could
stage it. It is rewritten after every batch, so an interrupted run picks up
where it stopped when you run it again.

`import_setlists.py` checks the cache's shape first and imports nothing if a
field it reads has changed shape. It then adds, to the shows and tracks the
archive already holds: the source's track id, all-timer mark, duration,
performance flags (`track_flags`, any value), the earlier tracks a track
completes (`completions`, kept even when that show isn't in the archive),
`musicians`, `show_lineup` and `sit_ins`. It never changes a setlist's own
columns. `export.py` ships the flags it has a word for (inverted, dyslexic,
unfinished, beginning, middle or ending only) and the completions whose two
ends are both exported shows; Unfinished and Dissect a show read them. A completion counts as a finish
only when the earlier play is marked unfinished and the later one ending only (`core/derived.js`), or
when a setlist note at the source names the night that completed it: those pairs are kept by hand in
`NOTED_FINISHES` in `export.py`. A link without both marks or such a note makes no pair. A play marked unfinished whose song comes back later in the
same show marked ending only was finished that night, and is left out of the plays with no finish noted; so is
one whose later play a setlist note says completed it, kept by hand in `NOTED_ENDINGS`. It ships
each track's `duration_sec` as the page's track length, ahead of relisten's,
which stands in (labelled) only where the source gives none. It also
ships each night's `show_lineup`, from which Every show, Dissect a show and
Follow the Tour name who played; `hub/src/core/lineup.js` keeps by hand only the
era boundaries, the marked stretches' players (the Triscuits' bass, the Mega-Biscuits' guitar) and the notes on each change. `sanitize_archive.py` then turns the annotations into `teases` and
empties them; `export.py` ships those parsed teases (the song quoted, its artist,
the kind and the track it was in, never the annotation's own words), which the
Teases view reads. Until it runs, the export refuses to build.

### Daily archive refresh

The archive bot (`hub/bot/`) keeps the archive current: once a day it adds the
nights discobiscuits.net has posted since the last refresh, and proposes them as
one pull request for a person to merge or close. It never pushes to `main` and
never merges. Each run clones fresh `main` and:

1. reads the band's announced dates from its official tour page
   (`fetch_upcoming.py`: one request to the open feed discobiscuits.com/shows
   itself reads) into `archive/upcoming.json`. A date flips to played once the
   archive holds a show on that date in that city (or at that venue), and
   leaves the file; a played date with no setlist yet stays until one arrives;
   a date that leaves the feed before it happens is named in the PR as no
   longer listed;
2. asks discobiscuits.net's REST API for every show from the archive's last
   date (or 28 days back, if earlier) on and every show changed since its last
   refresh (`fetch_shows.py`), then its MCP tools for their full detail: new
   shows are added whole the day after they are played, and a night from the
   last 14 days only once its setlist is posted (so an announced night keeps
   its upcoming line until then), shows from the last 14 days are replaced whole (lengths and flags
   arrive a few days late), and older changed shows have only their per-track facts re-read.
   More than 200 older shows re-stamped at once is a bulk change, left for a
   person;
3. adds them (`add_shows.py`, which runs `import_setlists.py` and
   `sanitize_archive.py`, so nothing unsanitized is ever committed);
4. refreshes tapes for the last 60 days only (`fetch_relisten.py --since`)
   and the Live Music Archive cache;
5. if any fact changed, stamps the archive's build date, runs `export.py`'s
   own size and coverage checks, and force-pushes the `bot/archive-refresh`
   branch with one rolling pull request. The PR body carries the row-level
   diff of `archive/db.sqlite` (`archive_diff.py`), since GitHub shows none
   for the binary file, and a hash of the proposal: a run that finds the same
   proposal changes nothing, and a proposal closed without merging is never
   opened again.

To build a whole archive from nothing with your own key instead (see
CONTRIBUTING.md), one command walks the source's full show list the same way:

```bash
DISCOBISCUITS_API_KEY=... python3 -I hub/add_shows.py --from-scratch NEW.sqlite
```

The daily steps by hand:

```bash
python3 -I hub/fetch_upcoming.py [db.sqlite] [upcoming.json]
DISCOBISCUITS_API_KEY=... python3 -I hub/fetch_shows.py private/bundle.json [db.sqlite]
python3 -I hub/add_shows.py private/bundle.json [db.sqlite]
python3 -I hub/fetch_relisten.py --since YYYY-MM-DD [db.sqlite] [cache.json]
python3 -I hub/archive_diff.py OLD.sqlite NEW.sqlite
python3 -I hub/check_archive.py [db.sqlite] [allowlist.json]
```

### Weekly sweep and data quality

On Sundays (UTC) the same run is also the weekly sweep, in case the source
changes facts the daily windows never see. It re-reads every show
discobiscuits.net lists (its full REST listing, then `get_shows` and
`get_setlists` for each, about 165 requests), re-fetches every relisten tape
and the Live Music Archive, and compares the result with `main` row by row.
If the bot's PR is still open, every run starts from that PR's archive files
rather than from `main`'s, so Monday's daily run adds to Sunday's corrections
instead of dropping them.

What it proposes, in the same rolling PR:

- **source corrections**: facts that changed upstream in shows the archive
  already held. Mirroring discobiscuits.net is always the archive's change; if
  upstream looks wrong, the reviewer adds an export-time adjustment in
  `hub/export.py` (CONTRIBUTING.md), never an archive edit;
- **setlist changes** in those shows (a song, a segue, a track gained or
  lost), mirrored like the rest but listed apart as needing a look;
- **rating and vote-count drift**, as one count and the biggest movers, not
  row by row;
- **regression guards**: `export.py`'s own counts (tracks, segues, tracks with
  the source's own length, the relisten match rate) must not fall unless the
  row diff or a changed tape cache explains it. A fall nothing explains is
  marked as needing a look.

What it files as an issue instead, labelled `data` and `bot` (it creates the
labels if the repository lacks them), each with a stable key at the end of
its title: an issue with that key, open or closed, is never filed again, so
closing one means "seen, leave it":

- a slug the archive holds that the source no longer lists;
- the source's setlists changing shape (`import_setlists.verify()` fails;
  nothing is imported that run);
- an export-time adjustment that no longer applies (a `PHANTOM_SHOWS` slug,
  the 2025-10-31 `dedupe()`, a `VENUE_SLUG_ALIASES` entry);
- an announced date three or more days past with still no setlist;
- a city the gazetteer cannot place;
- any archive check that fails (below).

The shape change and failing checks are filed by the daily run too; the rest
only on Sundays.

`hub/check_archive.py` holds the archive's internal-consistency checks, which
`npm test` (so CI, and every human PR) and every bot run make. Some must find
nothing: a track whose song or show has no row, a show whose venue has none,
a set whose positions skip, a completion naming a track the archive lacks, a
setlist for a night still ahead. Others find cases the source really holds,
so the ones known today are listed in `archive/check-allowlist.json` and only
a new one fails: an uncounted date with no reason kept, a date with several
shows, a show with no setlist, and a show that stores "no segue" as `''`
rather than the usual `NULL`. When a new case is a true fact of the source,
`python3 -I hub/check_archive.py --accept` adds it to the allowlist to
commit.

### Re-measure the Follow the Tour jam

```bash
python3 -I hub/analyse_jam.py [out.json]
```

Defaults to `hub/src/jam.json`, which `build.mjs` inlines into the page; the
build fails if that file is missing or holds fewer than two beats or no length. The
choice of jam is the `JAM` constant at the top of `hub/analyse_jam.py` — one
date and one song title; change it, re-run, commit what it writes. The script
needs `ffmpeg` on PATH and a built `hub/dist/data.json`: it resolves the song
against the export, asks `api.relisten.net` for that night's recording, streams
the one track from `archive.org`, and keeps only the numbers — the recording's
address, the track's length and every beat in it. No audio is committed. Like
`fetch_relisten.py` it is run by hand, never from the build and never from a
test.

### Refresh the gazetteer

```bash
python3 -I hub/fetch_gazetteer.py [db.sqlite] [out.json]
```

Defaults to the export's `db.sqlite` (in `BISCO_ARCHIVE_DIR` when set, else
`archive/`) and `archive/gazetteer.json`. It downloads the
GeoNames dumps for the countries the archive's venues sit in (set
`BISCO_GEONAMES_DIR` to reuse dumps already on disk), matches every city the
archive names, and prints what it matched by similarity and what it could not
place at all. Re-run and commit the result, in the data repo, when the archive
gains a city. Building your own archive, pass both paths
(`my-archive/db.sqlite my-archive/gazetteer.json`) and build with
`BISCO_GAZETTEER` pointed at the second.

`fetch_relisten.py`, `fetch_lma.py`, `fetch_gazetteer.py` and
`fetch_setlists.py` are the only scripts in the pipeline that touch the
network; none is run by the build or the tests.

### Rebuild the map outlines

```bash
npm --prefix hub ci
node hub/make-basemap.mjs
```

Reads the Natural Earth TopoJSON in the `us-atlas` and `world-atlas`
packages, simplifies it, and writes `hub/src/basemap.json`. Run by hand and
committed, so the build needs neither package nor the network.

### Rebuild Every show's Eras of look-alikes

```bash
npm run build
node hub/make-constellation.mjs
```

Reads `hub/dist/data.json` and works out where each night sits in Every show's
second 3D arrangement: each era its own piece of the mark, and inside it nights
whose setlists read alike placed together. Seeded, so the same archive always
gives the same `hub/src/constellation.json`; run by hand and committed, since
the layout takes seconds. Re-run it whenever the archive gains or loses shows.
A night missing from it still gets a place (the free one nearest its place on
the clock), so the acceptance tests tolerate a few; they fail once more than 2%
of counted nights are missing.

### Run the server locally

```bash
npm run build:fixture   # or npm run build, with a real archive in reach
npm start               # node server/index.js, PORT defaults to 8080
```

`GET /healthz` reports `{"status":"ok", "pageBytes":…}`.

## Deployment

Railway project **`basis-for-a-database`**, web service **`basis-for-a-database`**. The
GitHub source is the public code repo, triggered on pushes to `main` once their CI run passes
(**Wait for CI**: step 3 of [`docs/private-data-repo-setup.md`](docs/private-data-repo-setup.md));
Railway builds with its `Dockerfile` (a `node:24-slim` build stage installs Python 3 and git, clones the
data repo only when its variables are set — see "The real archive from a
separate data repo" — and runs `python3 -I hub/export.py && node hub/build.mjs`; a `node:24-slim` runtime
stage, running as the non-root `node` user, copies only `server/`,
`hub/skeleton.mjs`, `hub/dist`, the few `hub/src` files Call the Jam's board runs
(`server/game/jam.js`), `package*.json` and the production `node_modules`) and deploys
with the service's saved settings: start command `node server/index.js`,
healthcheck `/healthz`, restart on failure. Those settings are recorded in
`.railway/railway.ts`. Railway does not read that file when it deploys: after changing it,
preview with `railway config plan`, then run `railway config apply` (Railway CLI 5.42.1 or
newer, Node 22 or newer). Keep its `partial` line, and stop if a preview would destroy
anything: without that line it plans to delete the archive bot and the database.
`railway.json` holds the same settings for Railway's older config format, which Railway
stops reading on 2027-01-01.

The archive bot is a second service in the same project, **`archive-bot`**,
built from the private data repo, where it commits, with its settings entered by hand in
Railway. To set it up:

1. New service from the data repo's GitHub repository, named `archive-bot`.
2. Settings: cron schedule `0 14 * * *` (daily, 14:00 UTC, the morning after a
   show) and restart policy `NEVER`. The variable `RAILWAY_DOCKERFILE_PATH`, set to
   `Dockerfile.bot`, picks the build (Python 3.12 and git only), whose last line is the
   start command, `python3 -I hub/bot/run.py`. `railway.bot.json` is not used.
   Railway skips a run while the previous one is still going, so two runs
   never race on the branch.
3. Variables on this service (never in the repository or in GitHub secrets):
   - `DISCOBISCUITS_API_KEY`: your discobiscuits.net API key. The web service may hold
     it too, only for `/admin/game`'s setlist pre-fill (see `DISCOBISCUITS_API_KEY` in
     the web service's table).
   - `BOT_GITHUB_TOKEN`: a fine-grained personal access token for this one
     repository: Contents, Pull requests and Issues read/write (Metadata read
     comes with them), about a year's expiry. It clones the private
     repository, pushes `bot/archive-refresh` and opens the PR.
   - `BOT_MODE`: `check` for the first deploy. That run only clones `main`,
     makes one keyed `GET /api/v1/shows?limit=1` and logs its status and
     rate-limit headers, which proves the key works from Railway. Then
     `dry-run` (the whole refresh, printing the PR and the issues it would
     file instead of pushing or filing), then unset it (the default is
     `refresh`, the real daily run).
   - `BOT_REPO` (optional): `owner/name`, default `dommango/basis-for-a-database`,
     the data repo.

## Configuration

Read once at the process boundary in `server/config.js`; nothing else in the
server reads `process.env`. Names only — no values belong in docs, chat, or
commits:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | no (default `development`) | `production` \| `development` \| `test`. |
| `PORT` | no (default `8080`) | Server listen port. |
| `SITE_URL` | no | The site's absolute http(s) origin (e.g. `https://example.com`; any path is dropped). When set, the page's `og:image` and `twitter:image` tags point to `<origin>/og.png` (and the Bisco Cracked share landing, `/cracked`, to `<origin>/og-cracked.png`); unset, link previews carry no image. |
| `SENTRY_LOADER_KEY` | no | Sentry's Loader Script public key. When set, the page emits the lazy loader and reports uncaught errors to Sentry (IP storage off, no tracing or replay); unset or empty, the page ships no error reporting at all. |
| `RAILWAY_GIT_COMMIT_SHA` | no (set by Railway) | The deployed commit; used as the Sentry release tag when it is a hex SHA, otherwise ignored. The Dockerfile also passes it to `hub/build.mjs` as a build arg, which stamps the page footer with it (a local build asks git instead). |
| `GOATCOUNTER_CODE` | no | A GoatCounter site code (lowercase letters, digits, hyphens only; not a secret). When set, the page counts a visit to each view, a press of a Try button, a press of Hear the tape, Play this night or Play the tour, Bisco Cracked's card being made (its last card reached) or shared (saved, copied or shared, not a closed share sheet), a visit running installed from the Home Screen, and the add-to-Home-Screen hint being shown, dismissed or used to install (`hub/src/core/pwa.js`), through a vendored `count.js` (`hub/src/vendor/goatcounter-count.js`), never a show date, year, song or any show a reader marked. Unset or empty, the page carries no analytics tag and counts nothing. |
| `PREVIEW_VIEWS` | no (default `hidden`) | `hidden` \| `shown`. While `hidden`, readers are not offered the views registered with `preview: true` (held back until they're ready; `hub/src/core/registry.js` sets out what that hides and the `teaser: true` exception) or the Look-alikes arrangement on Every show. Set `shown` on a preview deployment to offer them to every reader, their tiles on a Workshop shelf after the others. Their addresses (`#teases`) open them either way: a soft gate, not a secret. |
| `PREVIEW_KEY` | no | 16–128 letters, digits, `-` or `_`. When set, opening the site with `?preview=<key>` sets a 30-day cookie that shows the held-back views to that browser. Unset or empty, no key opens them. |
| `DATABASE_URL` | no (set on Railway) | The project's Railway Postgres, which has a volume. Set, reader feedback and the games (Sixer Cards, confirmed setlists, Tonight's Five entries, Call the Jam's daily boards and step counts) are written there, into the `reader_feedback`, `game_cards`, `game_nights`, `game_fives` and `game_jams` tables (and the six behind `/admin/game/jams`) that `server/migrations/` creates on boot. Unset, a development server keeps both in `FEEDBACK_DIR` instead and a production one refuses them (503; the feedback form points readers to GitHub). A database that cannot be reached or migrated at boot only fails feedback and game calls until a later call migrates it, with no restart; the page still serves. |
| `FEEDBACK_DIR` | no (default `feedback-store/` beside `server/`) | Development only: where notes and the games are kept, as append-only `feedback.ndjson` and `game.ndjson`, when `DATABASE_URL` is unset. Never served. |
| `FEEDBACK_ADMIN_TOKEN` | no | 24–256 letters, digits, `-` or `_` (e.g. `openssl rand -hex 32`). Opens the private triage page at `/admin/feedback` and the setlist page at `/admin/game`, with Call the Jam's boards at `/admin/game/jams` and its days to come at `/admin/game/jams/upcoming`. Never sent to the public page. Unset or empty, neither page exists (404). |
| `JAM_SUNG` | no | Where a singing detector, run elsewhere, heard a voice in Call the Jam's days to come: JSON, a take's id (`server/game/jam-marks.js`) to a list of `[from, to]` seconds of the take. Shown only on `/admin/game/jams/upcoming`, never on a public page or in a log. Unset or empty, that page shows no readings. |
| `DISCOBISCUITS_API_KEY` | no | A discobiscuits.net API key (16–512 characters, no spaces), the kind the archive bot holds. Set, `/admin/game` pre-fills each started night's setlist from discobiscuits.net and the server confirms it once it is finished; it is sent only to discobiscuits.net, as a Bearer token, and never logged or sent to a page. Unset or empty, setlists are pasted by hand. |

A bad `NODE_ENV` or `PORT` stops the boot with `Invalid environment: …`. A
bad value in any of the optional feature variables (`SITE_URL`,
`SENTRY_LOADER_KEY`, `GOATCOUNTER_CODE`, `PREVIEW_VIEWS`, `PREVIEW_KEY`,
`FEEDBACK_ADMIN_TOKEN`, `JAM_SUNG`, `DISCOBISCUITS_API_KEY`) does not: the server logs one `[warn] invalid <NAME>`
line naming the problem (never the value), treats that variable as unset, and
serves the page with only that feature off.

## Feedback widget

An in-page button (or Cmd/Ctrl+Shift+F) opens a "Send feedback" sheet. Its
form needs no account: a reader picks a kind (an idea, something broken, a
data fix, or just saying hi), writes a note, optionally adds a name and an
email, and sends it to `POST /api/feedback` with the current page, the loaded
show and the browser's user agent. The server (`server/feedback/`) validates
it, caps its size, rate-limits each address (5 notes per 15 minutes), drops
anything that fills the hidden honeypot field, and writes it to Postgres
before replying (a local file in development; see `DATABASE_URL`). Under the form, links open
a prefilled GitHub "new issue" form for this repository, backed by its own
issue templates (`.github/ISSUE_TEMPLATE/`), for contributors who prefer
that path. A footer link on every page points to the same repository, its
address taken from the same `REPO` constant in `hub/src/core/feedback.js`.

Notes are triaged at `/admin/feedback`, a server-rendered page with no
script that works on a phone. It exists only when `FEEDBACK_ADMIN_TOKEN` is
set: a triager types the token into its sign-in form once, and the browser
keeps a 30-day session cookie derived from it (HttpOnly, Secure,
SameSite=Strict, scoped to `/admin/feedback`; changing the token signs
everyone out). It lists notes newest first, filters by kind and by status,
and sets each note to new, seen, done or spam. Every response is `noindex`
and uncached, every request is rate-limited per address, and sign-in
attempts have a tighter limit of their own.

## Sixer Card

A setlist game for one run: Bisco Sixer ’26, six nights at The Ardmore Music Hall. A
player picks twelve songs, each worth 1, 2, 5 or 12 points by how often it was played in
the last 60 counted setlists before Night 1 (a song 50 or more setlists out is a 12-point
bust-out), calls the run's first and last song for 10 points each, and guesses its segues
to break a tie. The prices are worked out in the page from `data.json`
(`hub/src/modules/sixer-card-prices.js`), from setlists dated before Night 1 only, so a
later archive prices every song as it stood at the lock and `data.json` grows by nothing.

Cards go to the page's own server (`server/game/`): `GET /api/game/sixer` (the run, whether
it is locked, how many cards are in, every card once locked, the confirmed nights, and each
started night's fives), `POST /api/game/sixer/card` (save this device's card) and `POST
/api/game/sixer/mine` (read back this device's card and fives). There are no accounts: a player is a public name plus a random key their device
keeps, stored only as its SHA-256 hash. A name belongs to one device across the run, cards and Tonight's Five alike. Every route is
rate-limited per address, one address may have at most 25 players (`MAX_PLAYERS_PER_IP`
in `server/game/route.js`) on the Sixer Card for the run and on Tonight's Five each night
(counted in memory, so a restart starts the count afresh), a card is validated against the
archive's song titles, a hidden honeypot field drops bots, and the lock is the server's clock against the run's
start (`server/game/run.js`), never the page's. Entry is free and the prizes are bragging
rights and badges.

Each night's setlist confirms itself (`server/game/auto.js`): every ten minutes the server asks
discobiscuits.net for the nights that want one (`server/game/source.js`: the REST listing finds the
night's show and the MCP `get_setlists` tool gives its tracks, with `DISCOBISCUITS_API_KEY`). A setlist is
taken as finished once the night started five hours ago or more, it has an encore, and it has read the same
for 40 minutes; one with no encore waits until 14 hours after the start. The night whose
setlist opens the next run must be whole for two hours, as that run's prices keep it as it stands; short of that
it is taken three hours before the next run opens anyway. The server keeps following
corrections there for 48 hours. It logs a warning if a night has no setlist after 18 hours, and checks at
boot and daily that the source still answers (`setlist source checked`).

`/admin/game`, behind the same token as the triage page (its own cookie, scoped to `/admin/game`), is for
stepping in: a started night with no setlist yet is pre-filled there, and a night confirmed or corrected by
hand is never changed by the server. A night is asked for at most once a minute and a lookup gives up after
10 seconds. With no key, or when the source can't be reached or
hasn't posted the night yet, the page says so and the setlist is pasted as
discobiscuits.net writes it ("Set 1: Helicopters > Crickets"). Either way it is read into
sets, encore and segues (`server/game/setlist.js`), checked against the archive's titles
(a debut is allowed, with a warning), and saved; a correction replaces it. The page
scores from the confirmed nights (`hub/src/modules/sixer-score.js`): a card's songs earn
their points on any night, its first-song call once Night 1 is in and its last-song call
once Night 6 is in, ties going to the closer segue guess. Badges mark a call that came in,
a 12-point bust-out caught and every pick played. On this board and Tonight's Five's, each
row is a place, a name and points, and pressing it opens that player's picks. The card
board and each night's board are hidden until their picks lock, then lead the page; Tonight's Five's
run so far comes after the picks form on an open night, and after the night's board and last result
on a locked one. The
reader's own row is marked "you" with a link to it, and once a night is scored their points,
place and songs played are shown with it; the page finds the row from this device's own card and
fives. After the lock the Sixer Card points late fans to Tonight's Five, and to Call the Jam
when that view is on the site.

## Tonight's Five

A nightly game, first played on the Sixer Card's run and then on two of its own, Portland (31 December
2026 to 2 January 2027) and Colorado (5 to 9 January 2027), each with its own board. At Ardmore, every
night of the run from Night 1: five songs for one
night, picked from the songs the run hasn't played yet at their Sixer Card points, with
one tagged as the opener (5 more if it opens the night) and one as the encore (3 more if
it's played in the encore). Night 1 opens as soon as the run does, with the archive's
full pool, since nothing has been played yet; every night after it opens for picks once
the night before has a confirmed setlist. Until then its screen promises picks by noon Eastern
the day after that earlier night (`openingDay` in `hub/src/modules/sixer-card-prices.js`). That
is wording only: nothing opens by the clock, so the setlist has to be confirmed by then. Above
the entry the page shows the newest scored night (`hub/src/modules/tonights-five-result.js`): a
player who entered it gets their own result and the setlist, anyone else one line on who won it. Each night locks at 8:00 pm Eastern, 7:00 on
Night 1 (`starts` in `server/game/run.js`; 8:00 is the game's own lock time, not the
band's published start). Fives go to `POST
/api/game/sixer/five`, under the same device key and validation as cards; a name belongs
to one device across the whole run. Every five for a night stays private until that
night starts, then shows under its name with a short player id (a hash of the key hash)
so the run's board can add a player's nights together and mark the reader's own. A saved
five shares as a picture too, scored once its night is in
(`hub/src/modules/tonights-five-share.js`).

Portland and Colorado (`RUNS` in `server/game/run.js`, held to `hub/src/modules/five-runs.js` by
`hub/tests/five-runs.test.mjs`) play by newer rules:

- Every night is open from the start of its run and locks at the show time its venue lists.
- A song is worth half a point over its chance of being played on any one night, from 2 to 12. The chance
  comes from how often it has been played lately and how long since its last play; `five-runs.js` holds the
  fitted weights and how they were tried.
- Each of the five songs earns its points if it's played that night. One played only on another night earns nothing.
- Prices don't move with the run's own setlists. Portland's come from the archive before 31 December; Colorado's count
  Portland's setlists too, which the server sends with the run (`prior`).
- Colorado opens once Portland's last setlist is confirmed, or at noon Eastern on 4 January
  if that comes first. Once Colorado is open,
  a late or corrected Portland setlist changes none of its prices.

`GET /api/game/sixer` answers for the run on now, or for the one named in `?run=`; the page's own switch
shows the others, so Ardmore's final board stays up at its Sixer Card prices. The routes keep their first name.
Tested by `hub/tests/winter-runs.mjs` and `server/tests/game-runs.test.mjs`.

A saved card can be shared as a picture: a story-sized PNG (1080 by 1920) of the name, the
twelve songs and their points, both calls and the segue guess (and its score once nights are in), drawn in the page
(`hub/src/modules/sixer-card-share.js`) and handed to the phone's share sheet, or copied or
saved where a browser can't share files (`hub/src/core/share-picture.js`, which Bisco
Cracked's picture uses too). Nothing is uploaded; the picture carries only the live site's
address.

## Call the Jam

A game for every day, whatever the band is doing: name the day's song from 1, 2, 4, 8 or 16 seconds of
tape, fewer seconds scoring more, and say which night that tape was made on. Each day's take is picked from
`data.json` by the day's number (`hub/src/modules/name-that-jam-game.js`), and a reader's games, streak and best
badge are kept in their own browser.

A day is played by one set of `RULES`. The game opened (#1 to #7) with the clip a third of the way into the take,
songs played 40 times or more, and the Marlon era every third day. From `EASIER_FROM` (#8, 19 December 2026) the
clip starts a fifth of the way in, only songs played 120 times or more are drawn, the Marlon era gets one day in
seven, and each wrong name earns a hint: the year of the night after one, the song's first letter after two. The
venue is never a hint: with the year it names the night on about half of days, and the setlist names the song.
Days before `EASIER_FROM` keep their rules, so no day already played changes its song.

From `LIST_FROM` (#21, 1 January 2027) every day draws from one list, whatever the era: the versions fans name as
favorites (`hub/src/modules/name-that-jam-list.js`), each still held to the length, tape and 120-plays rules. Every
version is played once before any comes round again, and a song rests `SONG_GAP` days between its versions. A version
whose tape was measured starts its clip at the measured spot, as long as the game still plays that same recording; the
rest start a fifth of the way in.

The list says which versions can come up, never when. A day's take is worked out from a hash of the take and the day as
it is asked for, passing over what earlier days have used, and is stored nowhere, so nothing in the repository, the data
or the page pairs a day to come with its jam, and nothing added to them may. That keeps answers out of sight, not out of
reach: the rules run in the browser, so someone who runs this code for a later day gets its answer.

A day listed in `STARTS` starts its clip that many seconds into its take instead. The table holds day numbers and
seconds only, and moves nothing but the start: not the take, not the score. A listed start that would leave the
day's take too short for the longest clip is passed over for the rules' share of the way in, never for a measured
spot. A day open anywhere must never change. Days before `STARTS_FROM` (#14) are never read from the table. From #14 on,
`hub/tests/name-that-jam.test.mjs` compares every day open when it runs with `origin/main` and fails on a
difference, in CI as well; a missing `origin/main` fails in CI and skips the check elsewhere. It runs when the checks
run, not at deploy time, so a change to a day's start has to be live before that day opens.

The one open day ever changed was #15: on 25 December 2026, with the day open in the far east and its board empty, the
site owner ordered its take replaced. `DRAWN_AS` draws that day with another number, and `RETIRED` holds the keys of
takes that no draw from #15 on may use; it says nothing of which day drew them.
A day to come before `LIST_FROM` can be drawn again the same way, as long as that is live before it opens anywhere; the
list's own draw never looks at `DRAWN_AS`. Listed in `HOLDS_PLACE` too, its first take still counts as
played that day, so no other day's draw moves.

The page is one play button under a strip of the five lengths (`name-that-jam-deck.js`). The first press plays a
second; after a clip the reader names the song or hears the next length for a point less, and the button plays the same
length again. A wrong name moves it to the next one. The strip keeps score, a part grey once heard and red on a
miss, until the song is settled and it goes, and any part can be pressed to jump to its length. The button's ring and the strip's part fill over
the clip's own length, by the sound's clock (`progress` in `name-that-jam-sound.js`). Someone who has finished a day
before, or started yesterday's, sees their streak, the last seven days and how yesterday went until they play
(`name-that-jam-week.js`). The home screen's tile (`name-that-jam-tile.js`) is worded from the same kept games and asks no
server: New game each day before a first game, Today's is up with the streak until the day is over, then the score and
the time to the next jam.

Once the song is named or lost the tape plays on from where the clip began, until Stop or the end of the track
(`playOn` in `name-that-jam-sound.js`; Play the tape starts it again while the night is being looked for): the clip already fetched first, then the rest of the track streamed from
archive.org by a second element, which asks for nothing before that. If the rest is slow the page says it is waiting;
if it never comes the tape ends with the clip. Play the whole jam, on the result, streams the take from its first second
(`playWhole`).

The page fetches the day's clip as it opens (`load` in `name-that-jam-sound.js`), so the first press usually sounds at
once; it plays nothing before that press, and the home screen fetches nothing. A press joins that fetch, never
starting its own while it is out. archive.org often sends a request for a track on to a slow cache, so the clip is asked
for two ways at once: by the track's usual address, and from the server its item's metadata names
(`archive.org/metadata/<item>`, `name-that-jam-server.js`). The first to bring the clip wins. That metadata can itself take
ten seconds, so the site's server looks up the tapes of the days open somewhere on Earth, and of no other day, every ten
minutes (`server/game/jam-tape.js`), and `GET /api/game/jam/tape?day=N` gives the page the server and folder it found, never
any audio. A day that is not open gets the same empty answer as one with nothing known. The page checks what it is told
against that server, and where it is missing, wrong or slower than 1.5 seconds asks archive.org's metadata itself.
archive.org can take over ten seconds to answer, so no request is dropped for being
slow (`name-that-jam-fetch.js`): after 25 seconds with nothing heard from the usual address one more goes out to it
(on a press the whole track is streamed once no request there can bring the clip, without waiting for the item's own server), and a fetch
that fails before a press is quietly tried again, up to four times. While it waits the
page shows a moving line with the seconds so far (`name-that-jam-wait.js`), which names archive.org as slow only while a
request to it is out. A press waits a minute, then says the tape
still hasn't come; the requests stay out, the page says when the tape is in, and another press joins the
same wait and sends nothing more. Tapes differ in loudness by 10 dB and
more, so each clip is measured and played at a gain of its own (`name-that-jam-level.js`); one that has to be streamed
can't be measured and plays at the old fixed gain. Yesterday's jam names a day's answer only once that day is over
everywhere on Earth, at noon UTC (7:00 am Eastern standard time) the next day: `closedEverywhere`, the test for telling
any past day's answer.

Typed names are matched
by `hub/src/modules/name-that-jam-names.js`, which ignores punctuation, takes run-together words, initials, a
one-letter slip in a longer word, and a short list of fans' own names for a few songs (`ALIASES`). The names offered are
the archive's own song titles, less its placeholders for an unknown song or a drum solo (`choices`).

From `NIGHTS_FROM` (#15, 26 December 2026) the night is played as well, and a day is scored out of ten.

- **The night.** It is its own step once the song is named or lost (`hub/src/modules/name-that-jam-nights.js`), under a
  banner with the song and its points. The reader picks a real night and never types one, so the question stays a
  recognition one: a button for each year the song was played, with how many nights of it that year holds, then the
  year's nights by month, date over venue. Where the year is known the list is that year's from the start. A tap only
  selects; the bar at the foot of the screen names the night, and Call it settles it. No night guess goes through the
  same bar, since neither can be taken back. The second show on one date is marked `show 2`, as everywhere else on the site.
- **The rules take them in either order.** The page asks for the night second, since a night called before its song
  earned nothing extra, but the rules and the server still accept one, and a game kept with an early night ends when its
  song is settled. The day is over, and only then scored and shown, once the song is named or lost **and** the night is
  picked or waved off (`over`).
- **Scoring, out of `MAX_SCORE` (10).** The song's `POINTS` as before (5 down to 1), `NIGHT_POINTS` (3) for the
  night, and `COMBO_POINTS` (2) more for both. Each stands without the other: a wrong name never blocks the
  night's credit, and a wrong night never touches the song's points or the streak, which stays the song's alone.
- **The badge** the score earns, worst to best (`BADGES`): 0 **Likely a Narc**, 1–2 **Noob**, 3–4 **Custy**,
  5–6 **Wannabe Wook**, 7 **Flat Brim Scenester**, 8 **Jaded Vet**, 9–10 **Bisco Elite**. The best one ever earned
  sits beside the streak on the reader's own shelf; days before `NIGHTS_FROM` earned none, so they don't count.
- **The year is theirs for the asking**, free, for as long as the day is open, the song named or not: Show me the year gives the same fact a
  wrong name would have earned, and the night step then lists only that year's nights. That it was asked for is kept with
  the day and sent with the game (`revealed`); nothing is made of it yet.
- **No take drawn from #15 to #20 comes round again** within those days (`once`), since a repeat would hand the night to
  anyone who remembered it. Takes from #1 to #14 aren't counted as drawn there, so one of those can still come up. From
  `LIST_FROM` (#21) on, the list's own round decides what can repeat, as described above.
  Days before `NIGHTS_FROM` keep the draw, the hints and the score they were played on.

The finished day is a card like a tape's label (`hub/src/modules/name-that-jam-result.js`): the badge, the score, the song
with its squares, the night, and the two points for both. It says how far off a wrong call was (`closeness` in
`name-that-jam-nights.js`; a tour is what Follow the Tour counts as one, `HUB.toursOf`) and marks the tape and the call on
a line of every night the song was played. Days before `NIGHTS_FROM` get the same card out of five, with no badge, call or
line. Beside it are the streak, the last seven days and a countdown to midnight on the reader's clock (`jamNext` in
`name-that-jam-week.js`). The share text (`shareText`) gives the score and badge, a row for the song, a row for the night
and the streak once it has passed one, and names no song, night, year or venue.

The day's board is the first tab of the boards' own screen (`hub/src/modules/jam-boards.js`, below): a place, a name, the
seconds, whether the night was found and the points, most points first and equal points sharing a place. The way onto it
is part of the day's result (`hub/src/modules/name-that-jam-board.js`). A reader's first finished game goes on it only when they give a name and press Put me on the board. Unless they untick Put my
score up each day from now on, each later one goes up by itself under that name (the choice is kept in
`long-segue:jam-board`, and from then on the box stays on the game's page, before the game is over too, to turn it off); if it is refused, the form comes back. `POST /api/game/jam`
takes the names they gave, the length each was given at, the show key they picked for the night and whether they
asked for the year, never a score: the server (`server/game/jam-route.js`) works out the day's song and the night
it came from and plays the game through the page's own rules (`server/game/jam.js` runs those files, so the two
can't differ), refuses one that breaks them — including a night that is not in the archive — and stores only
the result. `GET /api/game/jam?day=N` gives a day's board. Neither the names tried, the night picked, the song nor its night is stored or sent back; whether the year
was asked for is stored but not sent back. Privacy, rate limits, the honeypot and the 25 players per address are
the Sixer Card's, counted per day, and the device key is this game's own, so a player here is not tied to their cards.
The short player id beside each name is a hash of the day and the key hash (`server/game/player.js`): the reader's browser
finds their own row by it, and since it is a new one each day it ties no day's game to another's.
One game per device key per day, the first standing, and a name is one key's for that day (Move your games, below, can put one key on two devices). A day is the
player's own calendar date, so its board takes games while that date is today anywhere on Earth.

The boards are a screen of their own (`#jam-boards`, `hub/src/modules/jam-boards.js`), a view with no tile: Today, This week and
All time behind three tabs. Nothing of them stands under the game before it is played. The day's result has one line of
the board, where the reader stands or their score would (`name-that-jam-board.js`), with the form that puts it up and a link to the screen; the
Menu lists it too, and `#call-the-jam-all-time` opens it on All time.

The all-time board (`hub/src/modules/name-that-jam-totals.js`) is every day stored since #1 added up by player, as a place, a name, the
points and the days played. Equal points go to fewer days played, then to whoever reached the total first. It shows
the first 20, and the reader's own row under them when they stand further down. Days before `NIGHTS_FROM` were
worth up to 5 points and later ones up to 10, which the board says. `POST /api/game/jam/all` gives it, under the
day's board's rate limit: the device's key goes in the body, only if it has one already, so the server can find its
row, and nothing is saved. The adding up is done on the server by the stored key hash (`server/game/jam-totals.js`,
and the same in SQL in `store-pg.js`), under the name a player used last, so two players who share a name stay two
rows. A row carries no id and no list of days. Names are public, though, so a player who keeps one name can be
followed from board to board by it, and one who changes it carries the whole total to the new name.

This week's board is the same sum, order and first 20 over one week's days, Monday to Sunday (`weekOf` in `name-that-jam-game.js`), so it
starts over each Monday. `POST /api/game/jam/week` takes a day and gives the board of the week it is in, under the same limit
and with the same optional key. Its rows also carry the points of each of the seven days, drawn as bars that are brighter for more
points and hollow for a day not played, beside a total out of 70. It sends no id either, though a day's points and name can be read across to that day's board.
A score an admin removed is in neither sum.

**Past jams** (`#past-jams`, `hub/src/modules/past-jams.js`) plays any earlier day for fun. It is a view with no tile: Call
the Jam's page links to it and the Menu lists it. Its calendar (`past-jams-calendar.js`) gives each day a cell with its
jam's number and how it went, played on its day (orange) or here (blue), and never a song or a night. A day opens once it
is over everywhere on Earth (`closedEverywhere`, noon UTC the day after); until then its cell is locked and says when it
opens. Today's cell opens the real game, and Deal me one a random day never played. The game is Call the Jam's own page
(`HUB.jamPage`) in blue under a ribbon, by the rules that day had, with no streak, countdown or board. Past games are kept
under `long-segue:jam-past`; the streak, points, badges and home tile read `long-segue:jam` alone, so a missed day played
later mends nothing. Nothing is sent to the site's own server: no score, no step, and no question of where the tape is.

**Move your games** (`#move-jam`, `hub/src/modules/move-jam.js`) takes the game from one browser to another with no
account and no server work. The old device copies a link or a code holding its player key, board name and both sets of games
(`pack` in `name-that-jam-move.js`); either is shown only when the browser refuses to copy it, in a box to copy from by hand, and the page says that whoever has it can play as you. The link
carries the code after `#`, which no browser sends to a server. A script in the page's head (`hub/skeleton.mjs`) takes it
out of the address and its history entry before the error reporter or the router can read it. That is as far as a page can
reach: Chrome still lists the link as opened in its own saved History, so the page says so, and the code, pasted in, never
passes through an address. A device with no games takes the moved ones at once. One with games is asked: keep the best of
both, replace its own, or stay as it is. The best of both keeps every day either has and the better score of a day both
have; a day where neither is plainly better, and which of two board names to go on under, are the player's to pick. The
boards know a player by the key, so scores already up follow it.

What the server can't check is how many seconds someone really heard, or whether they looked the song up:
`data.json` is public and the pick is worked out in the page. The night is in the same position — the page asks
`api.relisten.net` for the night's recording by its date as it opens, so the date is in the
browser's own network tab whether or not the reader asked for the year. The server does make sure that the name
is right, that the night is one in the archive and whether it was the right one, that the lengths go
up, and that a device scores once a day. So a made-up perfect score, sent from a private window by someone who
looked the answers up, stands on the day's board and counts on the week's and the all-time one until it is taken off by hand.

`/admin/game/jams`, linked from `/admin/game` and under the same sign-in, is where that is done
(`server/game/jam-admin.js`). It lists every day with its numbers: players, how many named the song, the best and
average length they needed, nights found, and points; and, under those, how many browsers reached each step of the
day's game. A day opens to its players, in the order they came in.
**Remove score** takes one off the day's board, its week's and the all-time one, and the same device can't send that day again;
**Restore score** puts it back as it was. **Hide name** shows a player as "Name hidden" on every day, every week and the
all-time board, their games and points untouched. A day can also carry a flag and a note, which no public page is
sent. Nothing is deleted, and every change is logged with who, when and the score or note as it stood
(`game_jam_admin_log`); there is one admin token, so who is always `admin`.

The steps are where players drop off: opened the game, heard a clip, named a song (right or wrong), got to the night
(the song is settled and the night still open), picked a night, and finished the day
(`STEPS` in `name-that-jam-game.js`; days before `NIGHTS_FROM` have no night steps). As a reader reaches one,
`hub/src/modules/name-that-jam-steps.js` sends the day and the step, and nothing else, to `POST /api/game/jam/step`,
and `game_jam_steps` adds one to that day's number for that step. Nothing kept says who reached a step or ties one step
to another: there is no key, name, address or time, and the request carries no cookie. The browser keeps the list of
steps it has told for each day still open somewhere (`long-segue:jam-steps`), so it tells each once. The server can't check that, so a private
window, a cleared browser or a made-up request counts again: these are rough numbers, for the shape of the drop-off.

`/admin/game/jams/upcoming`, linked from there, is for hearing the days to come before anyone plays them
(`server/game/jam-preview.js`). There is a card for each day open somewhere now and for the next two weeks, with more on
request. A card plays the day's 1, 2, 4, 8 and 16 second clips from the start the game will use: the day's take and start
come from the game's own rules (`server/game/jam.js`), and the page plays them with the game's own sound files
(`jam-preview-script.js`). A day can be marked Fine, Too easy or Too hard, with a note. Marks are kept in `game_jam_marks`
and never sent to a public page or written to a log; the log says only that a day was marked. A mark belongs to the exact
clip that was heard, the day's take and where it started: if the start moves, the old mark is kept and shown as an earlier
clip's, and if the day's draw changes, as being for a different jam. Once a day has
opened anywhere its mark is locked; its clip still plays. Nothing here changes what a day plays.

**Pick the 16 seconds**, on every day not yet open, shows the day's song and night and plays its whole jam on a bar
(`jam-picker-client.js`). **Start here** sets the clip's start at the second being heard and plays it at 1, 2, 4, 8 and 16
seconds as players would get it; **Save this start** keeps it, or **Use a different jam** asks for another. The game finds a
second of a tape by its share of the file's bytes, on some tapes seconds from where a player says it is, so the jam is fetched
in pieces cut the same way and followed by its mp3 frames (`jam-take-client.js`): the second heard is the second the clip
starts at. A pick is kept in `game_jam_picks` with its day and take, as a mark is, and locks as one does. It does not reach
the game by itself. Where a singing detector has been run on a take, `JAM_SUNG` holds what it heard and the page shades it
under the bar; it decides nothing.

**Copy my marks**, at the top, copies the marks and picks on the page as plain text, one a line: day number, then the mark and note, or the picked start in seconds. A song
or a night is in it only if a note names one.

The page is blind: no song or night is in it, its title or its address until **Show the answer** or **Pick the 16 seconds** is pressed, one day at a
time. The one exception is the browser's own network tab: the page gets each recording's date from the server as it opens, and
asks `api.relisten.net` for a night by its date when a clip or the whole jam is played.

Testing it, by suite or by hand, uses invented jams only, because logs and pictures of a test end up in public pull
requests. `node hub/tests/jam-preview.mjs [folder]` runs the real server on them. If a claim can only be shown with a real
recording, report it as not tested live. `.no-mistakes.yaml` tells the no-mistakes pipeline's own test step the same.

## CI

`.github/workflows/ci.yml` runs three jobs on pushes and pull requests against
`main`, all on the invented fixture archive, so they pass in a copy of the
repository with no `archive/`: `test` (Node 24 + Python 3.12, lints the Python
data scripts with a pinned `ruff` against `hub/ruff.toml`, installs
Playwright's Chromium, runs `npm run test:fixture`), `server` (Node 24,
`npm run test:server:fixture`) and `docker` (builds the image with
`BISCO_FIXTURE=1`, starts it, and waits for `/healthz` to answer). Where the
real archive is committed (the data repo, with `archive/db.sqlite` present), `test` and `server`
also run the full `npm test` and `npm run test:server` on it. When the
`test` job fails it uploads `hub/test-results/` as a `test-results` artifact
(kept 7 days): the `test:fixture` log, the full `npm test` log where that ran,
plus a screenshot of the page for each failing Playwright check. To lint locally, run `uvx ruff@<version> check .`
from `hub/`, using the version pinned in `ci.yml`.
