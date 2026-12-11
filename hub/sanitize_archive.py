"""Strip or trim unshippable text from the discobiscuits.net archive, in place.

Usage: python3 -I sanitize_archive.py [db.sqlite]
Default: the archive export.py reads ($BISCO_DB, or db.sqlite in $BISCO_ARCHIVE_DIR or ../archive).

Keeps a one-word reason (cancelled, radio, studio, VIP) for each date that does not count, in
shows.status, then NULLs out copyrighted lyrics, every fan review and the columns export.py
never reads, turns the track annotations import_setlists.py loaded into the teases table and
empties them, empties fetch_log, then VACUUMs so the removed text does not linger in the
file's free pages. Safe to re-run: the other columns are already empty on a second pass, and
a reason once kept or a tease once read stays when its text is gone.
"""
import json
import os
import re
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# Needs HERE on the path first, to import export the same way export.py imports its own siblings.
sys.path.insert(0, HERE)

import export  # noqa: E402
import teases  # noqa: E402


def not_a_gig_reason(notes, venue):
    """One word for why a date does not count, read from its fan note and venue name, or None.

    The note itself never ships, so this keeps only the word a reader needs: was the show
    cancelled, a radio or studio session, or a VIP set. Order matters: a Sirius session is
    "in-studio" on a radio channel, so radio is tested before studio.
    """
    text = f"{notes or ''} {venue or ''}"
    if re.search(r"cancel", text, re.I):
        return "cancelled"
    if re.search(r"\bVIP\b", text):
        return "VIP"
    if re.search(r"radio|broadcast|sirius", text, re.I):
        return "radio"
    if re.search(r"studio|stream", text, re.I):
        return "studio"
    return None


def keep_reasons(con):
    """Write each not-counted date's reason into shows.status before the notes are emptied.

    A date already given a reason keeps it when a later pass finds its note gone.
    """
    if "status" not in {row[1] for row in con.execute("pragma table_info(shows)")}:
        con.execute("alter table shows add column status text")
    rows = con.execute(
        "select slug, notes, venue_name from shows where count_for_stats = 0").fetchall()
    for slug, notes, venue in rows:
        reason = not_a_gig_reason(notes, venue)
        if reason:
            con.execute("update shows set status = ? where slug = ?", (reason, slug))


def keep_teases(con):
    """Rebuild each annotated track's teases from its annotations, then empty the annotations.

    Only the parsed facts stay: kind, title, artist and the archive song it names, if any. A
    track whose annotations are already gone keeps the teases an earlier pass read.
    """
    if "annotations" not in {row[1] for row in con.execute("pragma table_info(setlist_tracks)")}:
        return
    songs = {export.tidy_title(t).casefold(): slug
             for slug, t in con.execute("select slug, title from songs")}
    rows = con.execute("select show_slug, set_name, position, annotations from setlist_tracks "
                       "where annotations is not null").fetchall()
    for show_slug, set_name, position, annotations in rows:
        key = (show_slug, set_name, position)
        con.execute("delete from teases where show_slug = ? and set_name = ? and position = ?",
                    key)
        for kind, title, artist in teases.parse_all(json.loads(annotations)):
            song = songs.get(export.tidy_title(title).casefold())
            con.execute("insert into teases values (?, ?, ?, ?, ?, ?, ?)",
                        (*key, kind, title, artist, song))
    con.execute("update setlist_tracks set annotations = null where annotations is not null")


def sanitize(db_path):
    con = sqlite3.connect(db_path)
    keep_reasons(con)
    con.execute("update songs set lyrics = null where lyrics is not null")
    con.execute("update songs set notes = null where notes is not null")
    con.execute("update shows set notes = null where notes is not null")
    keep_teases(con)
    con.execute("delete from fetch_log")
    con.execute("update setlist_tracks set notes = null where notes is not null")
    con.commit()
    con.execute("vacuum")
    con.close()


def main(argv):
    db = argv[1] if len(argv) > 1 else export.DB
    sanitize(db)
    print(f"sanitized {db}")


if __name__ == "__main__":
    main(sys.argv)
