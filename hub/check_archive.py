"""Check that the archive agrees with itself, offline: the checks every PR and every bot run make.

Usage: python3 -I check_archive.py [db.sqlite] [allowlist.json]
       python3 -I check_archive.py --accept [db.sqlite] [allowlist.json]
Default archive: export.DB ($BISCO_DB, or db.sqlite in $BISCO_ARCHIVE_DIR or ../archive). Default
allowlist: check-allowlist.json beside the archive (a missing file allows nothing).

Two kinds of check. The STRICT ones must find nothing: a track whose song or show has no row, a
show whose venue has none, a set whose positions skip or repeat, a completion that names a track
the archive does not hold, a setlist for a night that has not happened yet. The page joins on
every one of these, so a case is a fault, whatever upstream says.

The ALLOWED ones find cases the source really holds and the page copes with, so the cases known
today are listed in the allowlist and only a new one fails: an uncounted date with no reason kept
for it, a date with more than one show, a show with no setlist, and "no segue" stored as '' rather
than the NULL most rows use (by show). A new case is either a fault to fix at export time
(hub/export.py, never the archive) or a true fact of the source; --accept adds every case found
today to the allowlist, for a person to commit once they have looked. An allowlisted case that is
gone is printed as no longer needed and fails nothing.

Exits 1 when a strict check finds anything or an allowed one finds a case the allowlist lacks.
"""
import datetime
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402

ALLOWLIST = "check-allowlist.json"
TRACK = "show_slug || ' ' || set_name || ' ' || position"

STRICT = {
    "track-song": ("tracks whose song has no songs row",
                   f"select {TRACK} || ' ' || coalesce(song_title, '∅') from setlist_tracks t "
                   "where song_title is null or not exists "
                   "(select 1 from songs s where s.title = t.song_title)"),
    "track-show": ("tracks whose show has no shows row",
                   f"select {TRACK} from setlist_tracks t "
                   "where not exists (select 1 from shows s where s.slug = t.show_slug)"),
    "show-venue": ("shows whose venue has no venues row",
                   "select slug || ' ' || coalesce(venue_slug, '∅') from shows s "
                   "where venue_slug is null or not exists "
                   "(select 1 from venues v where v.slug = s.venue_slug)"),
    "set-positions": ("sets whose positions are not 1, 2, 3 … with no gap or repeat",
                      "select show_slug || ' ' || set_name from setlist_tracks "
                      "group by show_slug, set_name "
                      "having min(position) != 1 or max(position) != count(*) "
                      "or count(distinct position) != count(*)"),
    "completion-target": ("completions that name a track the archive does not hold",
                          "select c.show_slug || ' ' || c.set_name || ' ' || c.position || "
                          "' -> ' || c.completed_show_slug || ' ' || c.completed_set || ' ' || "
                          "c.completed_position from completions c where not exists ("
                          "select 1 from setlist_tracks t where t.show_slug = "
                          "c.completed_show_slug and t.set_name = c.completed_set "
                          "and t.position = c.completed_position)"),
    "future-setlist": ("setlists for a night after today",
                       "select slug from shows where date > :today and slug in "
                       "(select show_slug from setlist_tracks)"),
}

ALLOWED = {
    "uncounted-no-reason": ("uncounted dates with no reason kept in shows.status",
                            "select slug from shows where count_for_stats = 0 "
                            "and status is null"),
    "shared-date": ("dates with more than one show",
                    "select date from shows group by date having count(*) > 1"),
    "no-setlist": ("shows with no setlist",
                   "select slug from shows s where not exists "
                   "(select 1 from setlist_tracks t where t.show_slug = s.slug)"),
    "empty-segue": ("shows that store \"no segue\" as '' rather than NULL",
                    "select distinct show_slug from setlist_tracks where segue = ''"),
}
NEEDS = {"uncounted-no-reason": ("shows", "status"), "completion-target": ("completions", None)}


def runnable(con, name):
    """False for a check whose table or column this archive does not have yet (an archive that
    import_setlists.py or sanitize_archive.py has not run on)."""
    table, column = NEEDS.get(name, (None, None))
    if not table:
        return True
    cols = {r[1] for r in con.execute(f"pragma table_info({table})")}
    return bool(cols) and (column is None or column in cols)


def cases(con, checks, today):
    return {name: sorted(r[0] for r in con.execute(sql, {"today": today}))
            for name, (_, sql) in checks.items() if runnable(con, name)}


def find(db_path, today=None):
    """({strict check: cases}, {allowed check: cases}) for the archive at db_path."""
    today = today or datetime.datetime.now(datetime.UTC).date().isoformat()
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        return cases(con, STRICT, today), cases(con, ALLOWED, today)
    finally:
        con.close()


def read_allowlist(path):
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    return {name: set(doc.get(name) or []) for name in ALLOWED}


def judge(strict, allowed, allowlist):
    """{'failures': {check: cases}, 'unneeded': {check: allowlisted cases no longer found}}."""
    failures = {name: found for name, found in strict.items() if found}
    unneeded = {}
    for name, found in allowed.items():
        known = allowlist.get(name, set())
        new = [c for c in found if c not in known]
        if new:
            failures[name] = new
        gone = sorted(known - set(found))
        if gone:
            unneeded[name] = gone
    return {"failures": failures, "unneeded": unneeded}


def check(db_path, allowlist_path, today=None):
    strict, allowed = find(db_path, today)
    return judge(strict, allowed, read_allowlist(allowlist_path))


def describe(name):
    return (STRICT.get(name) or ALLOWED[name])[0]


def serialize(allowed):
    """The allowlist, one case per line, so its diff reads as a list of accepted cases."""
    parts = []
    for name in ALLOWED:
        body = ",\n".join(json.dumps(c, ensure_ascii=False) for c in allowed.get(name, []))
        parts.append(f"{json.dumps(name)}:[\n{body}\n]" if body else f"{json.dumps(name)}:[]")
    return ("{\n" + ",\n".join(parts) + "\n}\n").encode("utf-8")


def report(result, limit=20):
    out = []
    for name, found in result["failures"].items():
        kind = "" if name in STRICT else "new "
        out.append(f"FAIL {name}: {len(found):,d} {kind}{describe(name)}")
        out += [f"  {c}" for c in found[:limit]]
        if len(found) > limit:
            out.append(f"  … and {len(found) - limit:,d} more")
    for name, gone in result["unneeded"].items():
        out.append(f"note {name}: {len(gone):,d} allowlisted no longer found (can be removed): "
                   + ", ".join(gone[:10]))
    return out


def main(argv):
    args = list(argv[1:])
    accept = args[:1] == ["--accept"]
    args = args[1:] if accept else args
    db = args[0] if args else export.DB
    allowlist = args[1] if len(args) > 1 else os.path.join(os.path.dirname(db), ALLOWLIST)
    if accept:
        _, allowed = find(db)
        with open(allowlist, "wb") as fh:
            fh.write(serialize(allowed))
        sys.stdout.write(f"{sum(map(len, allowed.values())):,d} cases accepted -> {allowlist}\n")
    result = check(db, allowlist)
    lines = report(result)
    sys.stdout.write("\n".join(lines) + "\n" if lines else "")
    if result["failures"]:
        raise SystemExit(f"archive check failed: {', '.join(result['failures'])} "
                         f"(see {os.path.basename(__file__)}'s docstring)")
    sys.stdout.write(f"archive check passed: {len(STRICT) + len(ALLOWED)} checks on {db}\n")


if __name__ == "__main__":
    main(sys.argv)
