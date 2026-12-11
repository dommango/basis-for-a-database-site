"""The archive bot's daily refresh, and on Sundays (UTC) its weekly sweep, run inside a fresh
clone of main (see run.py).

0. If the bot's pull request is still open, its archive files are carried over first (see
   git_ops.carry_forward), so a run adds to the open proposal instead of dropping what an earlier
   run, such as Sunday's sweep, found.
1. The official tour feed: the announced dates (fetch_upcoming.py).
2. New and recently changed shows on discobiscuits.net (fetch_shows.py: REST to find them, MCP
   for their full detail), 3. added to the archive (add_shows.py, which runs import_setlists.py
   and sanitize_archive.py), and archive/upcoming.json rewritten against the result. The weekly
   sweep re-reads every show the source lists instead (fetch_shows.fetch_full). If the source's
   setlists changed shape (import_setlists.verify), nothing from it is imported.
4. Tapes for the last TAPE_DAYS days only (fetch_relisten.py --since; the sweep re-fetches every
   tape) and the Live Music Archive's one request (fetch_lma.py). A cache whose only change is its
   fetched date is put back, so it is not a change.
5. What needs a person's judgement is filed as issues (quality.py, issues.py): the archive's
   consistency checks failing, the source changing shape, and on the sweep a slug the source no
   longer lists, a stale export-time adjustment, an announced date gone by with no setlist and a
   city the gazetteer cannot place.
6. If any fact changed: the archive's build date is stamped, export.py must pass its own size
   and coverage checks, its counts are held to the regression guards, and the change is proposed
   as one rolling pull request (proposal.py).
"""
import datetime
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile

import config
import git_ops
import github_api
import issues
import proposal
import quality

HUB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HUB)

import add_shows  # noqa: E402
import archive_diff  # noqa: E402
import fetch_setlists  # noqa: E402
import fetch_shows  # noqa: E402
import fetch_upcoming  # noqa: E402
import gazetteer  # noqa: E402
import import_setlists  # noqa: E402
import upcoming  # noqa: E402

TAPE_DAYS = 60
DB = "archive/db.sqlite"
UPCOMING = "archive/upcoming.json"
CACHES = ("archive/relisten-cache.json", "archive/lma-cache.json")
GAZETTEER = "archive/gazetteer.json"
ALLOWLIST = "archive/check-allowlist.json"
PROPOSED = (DB, UPCOMING, *CACHES)
# Vote counts move every day a night is fresh; they are shipped, but they alone are not a new
# proposal, so a PR a person closed is not reopened over a rating, and the PR sums them up.
VOLATILE = ("average_rating", "calibrated_rating", "ratings_count", "likes_count",
            "show_youtubes_count", "show_photos_count")


def log(line):
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def key_check(rest):
    """One keyed request, logged with its status and rate-limit headers: proves the key works
    from wherever this runs. Returns the HTTP status."""
    status, headers, _ = rest.request("/shows", {"limit": 1})
    limits = {k: v for k, v in headers.items() if k.startswith(("ratelimit", "retry-after"))}
    log(f"key check: GET /api/v1/shows?limit=1 -> HTTP {status} {json.dumps(limits)}")
    return status


def run_script(root, *args, env=None):
    """Run one of hub/'s scripts on the clone; its output goes to the log. SystemExit if it
    fails."""
    done = subprocess.run([sys.executable, "-I", os.path.join(root, "hub", args[0]), *args[1:]],
                          cwd=root, capture_output=True, text=True, check=False,
                          env={**os.environ, **(env or {})})
    for line in (done.stdout + done.stderr).strip().splitlines()[-6:]:
        log(f"  {args[0]}: {line}")
    if done.returncode:
        raise SystemExit(f"{args[0]} failed")
    return done.stdout


def put_back_stamp_only(root, path):
    """Restore a cache whose only change is its fetched date: that is not a change."""
    before = git_ops.committed(root, path)
    if before is None:
        return
    with open(os.path.join(root, path), encoding="utf-8") as fh:
        after = json.load(fh)
    old = json.loads(before)
    if {k: v for k, v in old.items() if k != "fetched"} == \
            {k: v for k, v in after.items() if k != "fetched"}:
        with open(os.path.join(root, path), "wb") as fh:
            fh.write(before)


def unplaced(root, added, db):
    """New shows' cities the committed gazetteer cannot place (the map leaves them off)."""
    if not added:
        return []
    places = gazetteer.read(os.path.join(root, GAZETTEER))
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    marks = ", ".join("?" * len(added))
    held = set(con.execute(f"select venue_city, venue_state from shows where slug in ({marks})",
                           added))
    con.close()
    return sorted(f"{c}, {s}" if s else c for c, s in held if c and (c, s) not in places)


def read_bytes(path):
    with open(path, "rb") as fh:
        return fh.read()


def write_bytes(path, data):
    with open(path, "wb") as fh:
        fh.write(data)


def tour_feed(held, today):
    """The official tour feed's dates; when it cannot be read, the dates already held that are
    still ahead, so an outage there neither drops dates nor holds up the setlists."""
    try:
        feed = fetch_upcoming.parse(fetch_upcoming.get(fetch_upcoming.FEED))
    except SystemExit as err:
        log(f"tour feed unavailable ({err}); announced dates left as they were")
        return [e for e in held if (e[1] or e[0]) >= today]
    log(f"tour feed: {len(feed)} announced dates")
    return feed


def tapes(root, today, weekly=False):
    """Step 4: recent tapes (every tape on the weekly sweep) and the Live Music Archive. A host
    that fails leaves its cache as the run found it, and the run goes on: tapes can wait a day,
    a new night should not."""
    since = (today - datetime.timedelta(days=TAPE_DAYS)).isoformat()
    window = () if weekly else ("--since", since)
    steps = ((CACHES[0], ("fetch_relisten.py", *window, os.path.join(root, DB),
                          os.path.join(root, CACHES[0]))),
             (CACHES[1], ("fetch_lma.py", os.path.join(root, CACHES[1]))))
    missed = []
    for path, args in steps:
        held = read_bytes(os.path.join(root, path))
        try:
            run_script(root, *args)
            put_back_stamp_only(root, path)
        except SystemExit as err:
            log(f"{args[0]}: {err}; {path} left as it was")
            write_bytes(os.path.join(root, path), held)
            missed.append(path)
    return missed


def shows_from_source(cfg, db, today, weekly):
    """Step 2: the bundle, and on the weekly sweep the source's full listing (else None)."""
    rest = fetch_shows.Rest(cfg["key"])
    client = fetch_setlists.Client(cfg["key"])
    state = fetch_shows.archive_state(db)
    if weekly:
        bundle, listed = fetch_shows.fetch_full(rest, client, state, today)
    else:
        bundle, listed = fetch_shows.fetch(rest, client, state, today), None
    log(f"discobiscuits.net: {fetch_shows.summary(bundle)}")
    return bundle, listed, sorted(state["shows"])


def gather(cfg, root, today, weekly=False):
    """Steps 1-4 on the clone. Returns what the proposal and the issues need beyond the diff."""
    db = os.path.join(root, DB)
    held = upcoming.read(os.path.join(root, UPCOMING))
    feed = tour_feed(held, today.isoformat())
    bundle, listed, slugs = shows_from_source(cfg, db, today, weekly)
    shape = import_setlists.verify({"setlists": bundle.get("setlists") or {}})
    flags = []
    if shape:
        log(f"the source's setlists changed shape; nothing imported ({len(shape)} problems)")
    elif bundle["shows"] or bundle["setlists"]:
        _, _, _, flags = add_shows.apply(db, bundle)
    events, vanished = fetch_upcoming.update(held, feed, fetch_upcoming.archive_shows(db),
                                             today.isoformat())
    fetch_upcoming.write(os.path.join(root, UPCOMING), events)
    missed = tapes(root, today, weekly)
    return {"vanished": vanished, "flags": flags, "bulk": bundle.get("bulk", 0),
            "missed": missed, "shape": shape, "listed": listed, "held": slugs,
            "events": events, "weekly": weekly}


def findings(root, found, today):
    """Step 5: the issues this run finds, and the check failures' lines for the PR body."""
    db = os.path.join(root, DB)
    out, check_lines = quality.consistency(db, os.path.join(root, ALLOWLIST), today.isoformat())
    if found["shape"]:
        kinds = sorted({p.split(": ", 1)[-1] for p in found["shape"]})
        out.append(issues.finding(f"shape {issues.short_hash(kinds)}",
                                  "discobiscuits.net's setlists changed shape: nothing imported",
                                  found["shape"]))
    if found["weekly"]:
        listed = {r["slug"] for r in found["listed"] or []}
        out += quality.gone(found["held"], listed)
        out += quality.stale_adjustments(db, listed)
        out += quality.unplayed(found["events"], today)
        out += quality.unplaced(db, os.path.join(root, GAZETTEER))
    return out, check_lines


def notes(found, unplaced_cities, review):
    """The PR body's sections, in the order a reviewer should read them."""
    touched = review["touched"]
    return {
        "Archive checks this proposal fails (CI fails until each is fixed at export time or "
        "accepted with `python3 -I hub/check_archive.py --accept`; each is filed as an issue)":
            review["checks"],
        "Regression guards: export.py's own counts that fell": review["guards"],
        "Setlist changes in shows the archive already held: needs a look":
            review["setlists"],
        f"Source corrections: {len(touched):,d} shows the archive already held changed upstream. "
        "Mirroring discobiscuits.net is always the archive's change; if upstream looks wrong, "
        "add an export-time adjustment in `hub/export.py`, never an archive edit":
            quality.capped(touched, 40),
        "Rating and vote-count drift": review["drift"],
        "The source's setlists changed shape: nothing from it was imported (filed as an issue)":
            found["shape"][:10],
        "No longer listed on the official tour page (cancelled?)":
            [f"{e[0]} {e[2]}, {', '.join(x for x in e[3:5] if x)}" for e in found["vanished"]],
        "Cities the gazetteer cannot place yet (run hub/fetch_gazetteer.py by hand)":
            unplaced_cities,
        "Performance flags the source sent that the archive had not seen":
            found["flags"],
        "Left for the weekly sweep": [f"{found['bulk']:,d} older shows re-stamped upstream at once"]
            if found["bulk"] else [],
        "Not refreshed this run (the host failed; see the run log)": found["missed"],
        "This run was the weekly sweep": [
            "every show discobiscuits.net lists re-read in full, and every relisten tape "
            "re-fetched"] if found["weekly"] else [],
    }


def export_data(root, db, out, env=None):
    """Run export.py (its own size and coverage checks included): (its total line, data.json)."""
    text = run_script(root, "export.py", db, out, env=env)
    with open(out, encoding="utf-8") as fh:
        data = json.load(fh)
    line = next((x.strip() for x in text.splitlines() if x.startswith("total")),
                "export.py passed")
    return line, data


def main_export(root, work, old_db):
    """What export.py made of main's archive and caches, for the regression guards."""
    env = {"BISCO_DB": old_db}
    for path, var in zip(CACHES, ("BISCO_RELISTEN", "BISCO_LMA"), strict=True):
        env[var] = os.path.join(work, "main-" + os.path.basename(path))
        held = git_ops.committed(root, path)
        if held is not None:  # with none, export.py exports without that cache
            write_bytes(env[var], held)
    return export_data(root, old_db, os.path.join(work, "main-data.json"), env)[1]


def review(root, changes, files, work, check_lines):
    """Everything the PR body says beyond the notes the run gathered."""
    facts = {k: v for k, v in changes.items() if k != "meta"}
    export_line, data = export_data(root, os.path.join(root, DB),
                                    os.path.join(work, "data.json"))
    before = quality.metrics(main_export(root, work, os.path.join(work, "old.sqlite")))
    added, touched = archive_diff.shows_touched(changes, VOLATILE)
    return {"facts": facts, "export_line": export_line, "added": added, "touched": touched,
            "checks": check_lines,
            "guards": quality.guards(before, quality.metrics(data), facts, CACHES[0] in files),
            "setlists": quality.setlist_changes(facts, added),
            "drift": quality.drift(facts, VOLATILE)}


def propose(cfg, root, changes, files, found, work, gh, pulls, check_lines):
    """Stamp, check the export, then open or update the one rolling PR (or print it)."""
    add_shows.stamp(os.path.join(root, DB))
    seen = review(root, changes, files, work, check_lines)
    facts = seen["facts"]
    diff_text = archive_diff.render(archive_diff.drop_columns(facts, VOLATILE))
    rated = bool(seen["drift"])
    # The archive enters the hash as its row diff, less vote counts: its bytes move with every
    # build stamp.
    digest = proposal.digest(archive_diff.fingerprint(facts, VOLATILE),
                             {p: read_bytes(os.path.join(root, p)) for p in files if p != DB})
    title = proposal.title([a[:10] for a in seen["added"]], len(seen["touched"]),
                           UPCOMING in files, any(p in files for p in CACHES), rated)
    cities = unplaced(root, seen["added"], os.path.join(root, DB))
    body = proposal.body(digest, notes(found, cities, seen), diff_text, seen["export_line"])
    action, detail = proposal.decide(pulls, digest)
    log(f"proposal {digest}: {title} -> {action}")
    if cfg["mode"] == "dry-run":
        log(body)
        return
    if action == "skip":
        log(f"nothing pushed: {detail}")
        return
    git_ops.commit(root, list(PROPOSED), title)
    git_ops.push(root, cfg["token"])
    pr = (gh.update(detail["number"], title, body) if action == "update"
          else gh.create(title, body, config.BRANCH, config.BASE))
    log(f"pull request: {pr['html_url']}")


def main(cfg, root, today=None):
    rest = fetch_shows.Rest(cfg["key"])
    if key_check(rest) != 200:
        raise SystemExit("the discobiscuits.net key check failed; nothing else was tried")
    if cfg["mode"] == "check":
        return
    today = today or datetime.datetime.now(datetime.UTC).date()
    weekly = config.is_sweep(today)
    log(f"run: {'weekly sweep' if weekly else 'daily refresh'} ({cfg['mode']})")
    gh = github_api.GitHub(cfg["token"], cfg["repo"])
    pulls = gh.pulls(config.BRANCH)
    work = tempfile.mkdtemp(prefix="archive-bot-")
    try:
        old = os.path.join(work, "old.sqlite")
        shutil.copyfile(os.path.join(root, DB), old)
        if any(p["state"] == "open" for p in pulls) and \
                git_ops.carry_forward(root, cfg["token"], list(PROPOSED)):
            log("carried the open proposal's archive files forward")
        found = gather(cfg, root, today, weekly)
        found_issues, check_lines = findings(root, found, today)
        issues.file_all(gh, found_issues, cfg["mode"] == "dry-run", log)
        changes = archive_diff.diff(old, os.path.join(root, DB))
        files = git_ops.changed(root, [UPCOMING, *CACHES])
        if not archive_diff.substantive(changes) and not files:
            log("nothing to propose: the archive matches the source")
            return
        propose(cfg, root, changes, [DB, *files], found, work, gh, pulls, check_lines)
    finally:
        shutil.rmtree(work, ignore_errors=True)
