# Contributing

## Reporting a setlist-data correction

Setlist facts (dates, venues, songs, segues) come from
[discobiscuits.net](https://discobiscuits.net), the archive's source of truth —
see README.md's "Data and provenance" section. If you spot a wrong date,
venue, song title, or segue mark there, send the correction to
discobiscuits.net through its own contact form, not here. Once it is fixed
upstream, it reaches this site the next time the archive is refreshed.

Open a GitHub issue here only when discobiscuits.net has a fact right and
this site shows it wrong — a bug in how the archive is read, counted or
drawn. Include the show's date and a link to the show's discobiscuits.net
page.

When this site does have to depart from upstream, the adjustment lives in
`hub/export.py` (see `PHANTOM_SHOWS` and `dedupe()`), never in an edit to
`archive/db.sqlite` — the archive is a faithful but sanitized copy of
upstream (setlist facts untouched; lyrics, fan show notes and fan jam
reviews stripped by `hub/sanitize_archive.py`), and a future re-import from
discobiscuits.net can't quietly undo a fix that lives in the export.

## Building the archive yourself (bring your own key)

You don't need anyone else's copy of the archive, and this project doesn't
hand one out: the setlist data belongs to the Biscuits Internet Project (see
DATA-LICENSE). With your own free discobiscuits.net API key you can pull your
own copy straight from the source and build the site, and your own views,
against it.

**1. Get a key.** Sign in at [discobiscuits.net](https://discobiscuits.net),
open Settings on your profile and create an API key. It is for personal,
non-commercial use, under discobiscuits.net's own terms.

**2. Put it in your environment, nowhere else.** The scripts read it from
`DISCOBISCUITS_API_KEY` only and never print it. Export it in your shell (or
keep it in a gitignored `.env` you source yourself). Never paste it into a
commit, an issue, a PR or a chat, and never write it into a file in the repo.

```bash
export DISCOBISCUITS_API_KEY=...   # your key, typed into your own shell
```

**3. Build your archive** into `my-archive/`, a folder git ignores:

```bash
mkdir -p my-archive
python3 -I hub/add_shows.py --from-scratch my-archive/db.sqlite
```

It walks every show the source lists through its API, the same way the daily
refresh adds new nights, writes them into the new file, and sanitizes it (no
lyrics, fan notes or annotation text kept). It takes a few minutes, spaced
under the source's limits. It never overwrites a file that is already there,
and a run that fails or is interrupted leaves no file behind, so the same
command can be run again. It holds every night played before today, except a
night from the last 14 days whose setlist is not posted yet.

**4. Optional: the tape facts.** Tape lengths and tapers come from relisten.net
and the Live Music Archive, which need no key. Without them the site still
builds, just without tape lengths and tape sources:

```bash
BISCO_ARCHIVE_DIR=my-archive python3 -I hub/fetch_relisten.py
BISCO_ARCHIVE_DIR=my-archive python3 -I hub/fetch_lma.py
```

City coordinates come from the GeoNames dumps (CC BY 4.0, no key). Without
them the site still builds, with no map places:

```bash
python3 -I hub/fetch_gazetteer.py my-archive/db.sqlite my-archive/gazetteer.json
```

**5. Build the site from it:**

```bash
BISCO_ARCHIVE_DIR=my-archive BISCO_GAZETTEER=my-archive/gazetteer.json npm run build
```

`BISCO_ARCHIVE_DIR` points the export (and the tests and scripts that read the
archive) at your folder instead of `archive/`, and `BISCO_GAZETTEER` at your
coordinates; README.md's "The real archive from outside the repository" has
the details. To refresh your copy later, delete `my-archive/db.sqlite` and run
step 3 again.

Your archive is your own copy for building and trying things locally. Don't
commit it, publish it or host it for others: `my-archive/` stays out of git, and
a PR should never include archive data.

## Contributing code

Pull requests are welcome. Before opening one:

- `npm run test:fixture` and `npm run test:server:fixture` must pass. They
  build the page from the invented fixture archive and run every suite that
  needs no real archive (README.md's "Without the real archive" says what
  they cover), so they need no discobiscuits.net API key, and this repository
  carries no real archive for them to need. CI runs the same.
- With a real archive of your own (see "Building the archive yourself"
  above), you can run the full `npm test` too, pointed at it with
  `BISCO_ARCHIVE_DIR`. Say in your PR which one you ran.
- The full `npm test` also runs `hub/check_archive.py`, the archive's
  consistency checks. If your change makes one find a case that is a true
  fact of the source, say so in your PR: the allowlist of accepted cases
  (`check-allowlist.json`) lives beside the real archive in its private data
  repo, not here. Anything else is a fault to fix, at export time, never by
  editing the archive.
- If you touch the Python scripts in `hub/`, CI also lints them with a pinned
  `ruff`; README.md's CI section has the command to run it locally.
- Keep changes focused; match the existing code style (see AGENTS.md for
  project conventions).
- If fans will notice the change, add one line in their words to
  `CHANGELOG.md` under the merge day's `## YYYY-MM-DD` heading (UTC), newest
  first, following the standard at the top of that file. The build inlines it
  into the site's Release notes page and fails on a malformed section; the tests
  fail any item over 200 characters.

## Add a view

A view is one tile on the home screen and the page it opens (Song
timelines, Unfinished, Segue chains). Adding one is a single file; nothing else
needs a list edited.

1. Create `hub/src/modules/<your-view>.js`, kebab-case. The build
   (`hub/build-views.mjs`, run by `hub/build.mjs`) joins every file in that
   folder into the page; a file that calls `HUB.register` is a view.
2. Wrap it in `(function () { ... })();` and end it with one `HUB.register`
   call. The fields are documented at the top of `hub/src/core/registry.js`;
   the smallest view looks like this:

   ```js
   (function () {
     const { el, fmt } = HUB;

     // Build the page inside `root` and draw it at rest. Return whatever the
     // view needs to remember: mount and every Try get it back as `v`.
     function poster(root, ctx) {
       const v = { ctx, line: el('p', { class: 'lede' }) };
       root.append(v.line);
       v.line.textContent = `${fmt(ctx.derived.totals().shows)} shows in the archive.`;
       return v;
     }

     // Wire the events. The object returned may carry frame(now), update(state, keys),
     // resize() and destroy(); the page calls destroy() when the reader leaves.
     function mount(v, ctx) {
       return { destroy() {} };
     }

     HUB.register({
       id: 'your-view', by: 'your-name', order: 17, group: 'songs', title: 'Your view',
       does: 'One line for the tile and the top of the page.', // add `how` only if the page needs a different line
       art: () => HUB.tileArt([['circle', { cx: 60, cy: 26, r: 8, fill: 'var(--segue)' }]]),
       tries: [{ label: 'Busiest year', run(v, ctx) { return `... a one-sentence answer with a number in it.`; } }],
       poster, mount, preview: true,
     });
   })();
   ```

   This skeleton opens, but A3 below fails it until its body holds a picture
   at least 120 px tall, and T1 until its Try answers with a real number:
   both are the view's own work.
3. A file in the same folder that calls no `HUB.register` is a helper: it sets
   `HUB.<name>` for your view to read. The build loads a helper before every
   file that reads it, so a larger view can split its drawing into
   `<your-view>-chart.js` and the like. Two files may not set the same
   `HUB.<name>`. Styles go in the existing sheets under `hub/src/styles/`.
4. Start it with `preview: true`: it has no tile on the public page until the
   maintainer lifts that, but its address (`#your-view`) still opens it. Where
   held-back views are shown (a preview deployment, or the preview key), its
   tile sits on the Workshop shelf, after the other headings; once it goes
   public it moves under its own `group`.
5. Put your name or handle in `by` (a list, `['you', 'a-friend']`, for a view
   made together). The page credits you at the foot of your view and in the
   line of everyone who made a view on About the data.

### What a view receives: `ctx`

`poster`, `mount` and every Try's `run` get the same frozen `ctx`:

| Field | What it holds |
| --- | --- |
| `ctx.data` | The archive, decoded once by `hub/src/core/data.js`. `data.shows[i]` is one show: `date`, `year`, `venue` (`name`, `city`, `lat`, `lon`), `avg` and `votes` (the fan rating), `countable` (false for a cancelled or non-public date), `tracks`, `lineup`, `sitIns`, `teases`, `page` (its discobiscuits.net link). Each track has `song` (an index into `data.songs`), `set`, `segue` (1 when it segues into the next), `secs` and `marks`. `data.songs[n].title` names a song. `data.showKey[i]` is the show's address key. |
| `ctx.derived` | Counts worked out once and shared by every view (`hub/src/core/derived.js`); each is a function, called the first time it is needed and remembered after. `countable()` and `setlists()` are the shows to count and the shows with a setlist; `totals()`, `range()`, `yearly()`, `songYearly()`, `pairs()` (song-to-song segues), `gaps()` and `bustOutsFor()` (bust-outs), `unfinished()`, `rarity()`, `guests()`, `teases()`, `runs()`, `eras()`, `records` (the Record book's boards) and more. Read the list at the end of `derived.js` before working out a count of your own: if it is there, use it, so every view counts shows, songs and segues the same way. |
| `ctx.store` | The shared selection: `store.get()` gives `{ show, song, year, cursor }`; `store.set(patch)` changes it; `store.subscribe(keys, fn)` returns an unsubscribe for `destroy()`. |
| `ctx.palette` | The page's colours, read from `hub/src/styles/tokens.css`: `text`, `textMuted`, `rule`, `segue`, `return`, `now`, `ground` and more. Draw with these, never a literal colour. |
| `ctx.clock`, `ctx.motion`, `ctx.env` | Animation: `frame(now)` on your mount's instance runs while it returns `true`; `clock.wake()` asks for frames again. `env.reducedMotion` and `env.finePointer` say what the reader's device wants. |
| `ctx.tip` | The shared tooltip. |

Everything in `ctx` is read-only. A view keeps its own state on the `v` it
returned from `poster`.

### What the tests check for you

`npm test` finds your view the same way the build does, with no list to edit
in the tests. `hub/tests/acceptance.mjs` then checks, for every view:

- R1: the file registers its view, with a title, a `does` line, `by`, `art`
  (unless it is `retired`, with no tile), `poster` and `mount`, `key: true` or
  a `group` the home screen has a heading for, and every Try has a label and a
  `run`.
- A3: it opens with its title, one line of 28 words or fewer (`how`, or `does`
  when the view has no `how`), and a body at least 120 px tall that is the only
  view on the page.
- T1: at most three Tries show until Show all is pressed, and every Try button
  moves the view and answers in one sentence of 40 words or fewer that holds a
  number, and the view stays open.
- A1, A2: nothing runs wider than a 375 px phone, text keeps a 16 px margin,
  and a home tile's name, badge and line stay inside the tile.
- A1-taps, A1-tap-words: on a phone every control is at least 44 px each way
  (a link inside a sentence aside), and no line says "click". Write
  `${HUB.press()}` for that word: it is Tap on a touch screen, Click elsewhere.
- A4, A8, A9, A14: no animation under reduced motion, no console errors or
  warnings, the view is gone once the reader leaves it, and it still opens
  when the archive gains a show in a new year.
- A7: the page asks no new outside host for anything.
- CR1 and CR2: a view you made, alone or with the owner, names its makers at its
  foot, and About the data names them.

Use the words fans use in every label, line and answer, and add a line to
`CHANGELOG.md` when the view goes public.

## Reporting a security issue

See SECURITY.md — do not open a public issue for a security report.
