"""The archive bot's data-quality reading of a run: what goes in the pull request for a person to
look over, and what becomes an issue instead (issues.py files those).

In the pull request:
- source corrections: shows the archive already held whose facts changed upstream. Mirroring the
  source is always the archive's change; a reviewer who thinks upstream is wrong adds an
  export-time adjustment in hub/export.py, never an archive edit (CONTRIBUTING.md);
- setlist changes (song, segue, a track gained or lost) in shows already held, marked as needing
  a look: the daily run never touches them, so only the weekly sweep brings them;
- rating and vote-count drift, as one count and the biggest movers, not row by row;
- regression guards: export.py's own check counts (tracks, segues, the source's lengths, the
  relisten match rate) must not fall unless the row diff or a changed tape cache explains it.

As issues: the archive's consistency checks failing (check_archive.py); and, on the weekly sweep,
a slug the source no longer lists, an export-time adjustment that no longer applies, an announced
date three or more days past with no setlist, and a city the gazetteer cannot place.
"""
import datetime
import os
import sqlite3
import sys

HUB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HUB)

from issues import finding, short_hash  # noqa: E402

import archive_diff  # noqa: E402
import check_archive  # noqa: E402
import export  # noqa: E402
import fetch_setlists  # noqa: E402
import gazetteer  # noqa: E402

PAST_DAYS = 3
GONE_MANY = 25
TOP_MOVERS = 10
LIMIT = 60
SETLIST_COLUMNS = ("song_title", "segue", "notes")


def capped(lines, limit=LIMIT):
    return lines if len(lines) <= limit else [*lines[:limit],
                                              f"… and {len(lines) - limit:,d} more"]


# ----- issues


def consistency(db, allowlist, today):
    """(findings, PR lines) for every check check_archive.py fails on the proposed archive."""
    result = check_archive.check(db, allowlist, today)
    found, lines = [], []
    for name, cases in result["failures"].items():
        what = check_archive.describe(name)
        found += [finding(f"check {name} {case}", f"Archive check {name}: {case}",
                          [f"`{case}` is one of the {what}."]) for case in cases]
        lines.append(f"`{name}`: {len(cases):,d} {what} ({', '.join(cases[:3])}"
                     f"{', …' if len(cases) > 3 else ''})")
    return found, lines


def gone(held, listed):
    """A held slug the source's full listing no longer holds. A bare-date row the archive's own
    setlist recovery stored beside the real one is not the source's, and a phantom show is
    reported by stale_adjustments instead."""
    keep = set(fetch_setlists.source_slugs(sorted(held))) - set(export.PHANTOM_SHOWS)
    missing = sorted(keep - set(listed))
    if len(missing) > GONE_MANY:
        return [finding(f"gone-many {short_hash(missing)}",
                        f"discobiscuits.net's show list lacks {len(missing):,d} held shows",
                        ["So many at once is more likely a fault in the listing than as many "
                         "deletions upstream; check the source before acting on any.",
                         *missing])]
    return [finding(f"gone {slug}", f"discobiscuits.net no longer lists {slug}",
                    [f"The archive holds `{slug}`, but the source's full show list does not: "
                     "renamed or deleted upstream. The bot leaves the row as it is; decide "
                     "whether the page should still show it."])
            for slug in missing]


def dropped_by_dedupe(con):
    con.row_factory = sqlite3.Row
    tracks = export.load_tracks(con)
    shows = [s for s in con.execute("select * from shows order by date, "
                                    "coalesce(day_order, 0), slug")
             if s["slug"] not in export.PHANTOM_SHOWS]
    return len(shows) - len(export.dedupe(shows, tracks))


def stale_adjustments(db, listed=None):
    """Each export-time adjustment in export.py that no longer does anything: a phantom show the
    archive no longer holds (or, with the source's listing, the source no longer lists), a
    dedupe that finds no duplicate, a venue alias no show uses."""
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        held = {r[0] for r in con.execute("select slug from shows")}
        venues = {r[0] for r in con.execute("select distinct venue_slug from shows")}
        dupes = dropped_by_dedupe(con)
    finally:
        con.close()
    out = []
    for slug, why in export.PHANTOM_SHOWS.items():
        where = ("the archive no longer holds it" if slug not in held else
                 "discobiscuits.net no longer lists it" if listed is not None
                 and slug not in listed else None)
        if where:
            out.append(finding(f"stale PHANTOM_SHOWS {slug}",
                               f"Export adjustment no longer applies: PHANTOM_SHOWS {slug}",
                               [f"`{slug}` ({why}): {where}. If upstream fixed it, drop the "
                                "entry from PHANTOM_SHOWS in hub/export.py."]))
    if not dupes:
        out.append(finding("stale dedupe", "Export adjustment no longer applies: dedupe()",
                           ["dedupe() in hub/export.py finds no show stored twice any more "
                            "(it was written for 2025-10-31 at Suwannee). If upstream fixed "
                            "it, the function and its note can go."]))
    for alias, target in export.VENUE_SLUG_ALIASES.items():
        if alias not in venues:
            out.append(finding(f"stale VENUE_SLUG_ALIASES {alias}",
                               f"Export adjustment no longer applies: VENUE_SLUG_ALIASES {alias}",
                               [f"No show uses venue `{alias}` any more (it was merged into "
                                f"`{target}`). Drop the entry from hub/export.py."]))
    return out


def unplayed(events, today):
    """Announced dates PAST_DAYS or more days gone with still no setlist in the archive."""
    cutoff = (today - datetime.timedelta(days=PAST_DAYS)).isoformat()
    out = []
    for start, end, venue, city, state in events:
        if (end or start) <= cutoff:
            place = ", ".join(x for x in (city, state) if x)
            out.append(finding(f"unplayed {start} {place}",
                               f"Announced {start} {venue}, {place}: no setlist yet",
                               [f"The official tour page announced {start} at {venue}, {place}, "
                                f"{PAST_DAYS}+ days ago, and discobiscuits.net has no setlist for "
                                "it yet. Was it played, moved or cancelled?"]))
    return out


def unplaced(db, gazetteer_path):
    """A city some archive show is in that the committed gazetteer cannot place."""
    places = gazetteer.read(gazetteer_path)
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    held = set(con.execute("select venue_city, venue_state from shows"))
    con.close()
    out = []
    for city, state in sorted(c for c in held if c[0] and c not in places):
        place = f"{city}, {state}" if state else city
        out.append(finding(f"unplaced {place}", f"The gazetteer cannot place {place}",
                           [f"Shows in {place} are left off the Follow the Tour map. Run "
                            "hub/fetch_gazetteer.py by hand and commit archive/gazetteer.json, "
                            "or close this if it is not a place."]))
    return out


# ----- the pull request


def setlist_changes(changes, added):
    """Setlist-column changes in shows the archive already held: song, segue, a track gained or
    lost. The archive mirrors them; each still needs a person's look."""
    d = changes.get("setlist_tracks")
    if not d:
        return []
    new = set(added)
    lines = []
    for kind, rows in (("added", d["added"]), ("removed", d["removed"])):
        for r in rows:
            if r["show_slug"] not in new:
                segue = f" {r['segue']}" if r.get("segue") else ""
                lines.append(f"{r['show_slug']} {r['set_name']} {r['position']}: {kind} "
                             f"`{r['song_title']}`{segue}")
    for k, cells in d["changed"]:
        named = dict(zip(d["key"], k, strict=True))
        moved = [(c, a, b) for c, a, b in cells if c in SETLIST_COLUMNS]
        if moved and named["show_slug"] not in new:
            what = ", ".join(f"{c}: {archive_diff.cell(a)} → {archive_diff.cell(b)}"
                             for c, a, b in moved)
            lines.append(f"{named['show_slug']} {named['set_name']} {named['position']}: {what}")
    return capped(sorted(lines))


def drift(changes, volatile):
    """Rating and vote-count moves as one count and the TOP_MOVERS biggest, not row by row."""
    moved = []
    for k, cells in changes.get("shows", {}).get("changed", []):
        held = {c: (a, b) for c, a, b in cells if c in volatile}
        if held:
            moved.append((k[0], held))
    if not moved:
        return []

    def size(item):
        a, b = item[1].get("average_rating", (0, 0))
        va, vb = item[1].get("ratings_count", (0, 0))
        return (-abs((b or 0) - (a or 0)), -abs((vb or 0) - (va or 0)), item[0])

    def words(slug, held):
        parts = [f"{c.replace('_', ' ')} {fmt(a)} → {fmt(b)}" for c, (a, b) in held.items()
                 if c in ("average_rating", "ratings_count")]
        return f"{slug}: {', '.join(parts) or 'likes, photos or videos only'}"
    top = sorted(moved, key=size)[:TOP_MOVERS]
    return [f"{len(moved):,d} shows' ratings or vote counts moved; the biggest moves:",
            *[words(slug, held) for slug, held in top]]


def fmt(value):
    if isinstance(value, float):
        return f"{value:.2f}"
    return "∅" if value is None else str(value)


def metrics(data):
    """The figures the guards watch, from a data.json export.py wrote."""
    c = data["check"]
    return {"tracks": c["tracks"], "segues": c["segues"], "lengths": c["lengths"],
            "timed": c["timed"], "taped": sum(len(r[2]) for r in data["audio"])}


def explain(changes, tapes_changed):
    """What in the row diff (or a changed tape cache) can account for each guarded figure."""
    d = changes.get("setlist_tracks", {"added": [], "removed": [], "changed": []})
    cells = [(c, a, b) for _, cs in d["changed"] for c, a, b in cs]
    segues = sum(1 for c, a, _ in cells if c == "segue" and a == ">")
    segues += sum(1 for r in d["removed"] if r.get("segue") == ">")
    lengths = sum(1 for c, a, b in cells if c == "duration_sec" and a and not b)
    lengths += sum(1 for r in d["removed"] if r.get("duration_sec"))
    setlists = len(d["removed"]) + len(d["added"]) + sum(1 for c, *_ in cells
                                                         if c == "song_title")
    return {"tracks": f"{len(d['removed']):,d} tracks removed upstream" if d["removed"] else None,
            "segues": f"{segues:,d} segue marks dropped upstream" if segues else None,
            "lengths": f"{lengths:,d} source lengths dropped upstream" if lengths else None,
            "rate": "; ".join(x for x in (
                "relisten's tapes changed" if tapes_changed else None,
                f"{setlists:,d} setlist rows changed upstream" if setlists else None) if x)
            or None}


def rate(m):
    return m["timed"] / m["taped"] if m["taped"] else 0.0


def guards(before, after, changes, tapes_changed):
    """One line per guarded figure that fell (by as much as it is shown to), saying what explains
    it or that nothing does."""
    why = explain(changes, tapes_changed)
    figures = (("tracks", "tracks", before["tracks"], after["tracks"], "{:,d}"),
               ("segues", "segues", before["segues"], after["segues"], "{:,d}"),
               ("lengths", "tracks with the source's own length", before["lengths"],
                after["lengths"], "{:,d}"),
               ("rate", "relisten match rate", rate(before), rate(after), "{:.1%}"))
    out = []
    for key, name, a, b, form in figures:
        if b < a and form.format(b) != form.format(a):
            reason = why[key]
            verdict = f"explained: {reason}" if reason else \
                "**not explained by any upstream change: needs a look**"
            out.append(f"{name} {form.format(a)} → {form.format(b)}, {verdict}")
    return out
