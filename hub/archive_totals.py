"""What the archive's own rows add up to, counted straight from db.sqlite: what the tests hold
export.py to, so a night added to the archive moves both sides and no test is edited for it.

Nothing here goes through export.build(): a count that only agreed with itself would prove
nothing. FLOORS is what stops both sides falling together when an archive loses rows.

DROPPED names the rows export.py leaves out on purpose. It is written out here rather than read
from export.py, so a change there that drops one show more fails the tests.
"""
import collections
import sqlite3

import export
import tease_names
import teases

DROPPED = {
    "2015-04-22-centennial-olympic-park-atlanta-ga": "2016-04-22's setlist, a year early",
    "2023-10-13-harpa-concert-hall-reykjavik": "unconfirmed, with no setlist",
    "2025-10-31": "the second row of the 2025-10-31 Suwannee show",
}

# The songs rows export.py drops by name (PHANTOM_SONGS), written out here for the same reason as
# DROPPED. It also drops a row whose title no kept setlist uses, which SONGS counts the same way
# without naming anything, so an upstream retitle that strands a row needs no entry here.
DROPPED_SONGS = {
    "home-2": "upstream's second \"Home\", the 2000-12-28 track exported as Home Again",
}

# The songs the page shows: the rows above left out, and a row no kept setlist plays left out too.
# TRACK_TITLE_FIXES moves one 2000-12-28 track between two titles that both have other plays, so
# it cannot change this count.
SONGS = ("select count(*) from songs where slug not in ({dropped}) "
         "and title in (select song_title from kept_tracks)")

# The least data.json may ever hold: the archive as it stood on 2026-12-15, exactly for what never
# goes away, with a little room under the marks the source sometimes takes back and more under
# "timed" (14,807 that day), because relisten swaps tapes. A new night only rises above these, so
# they need no upkeep.
FLOORS = {"shows": 1966, "tracks": 23333, "songs": 553, "segues": 11670, "lengths": 21390,
          "allTimers": 1545, "sitIns": 655, "flags": 3210, "completions": 410, "lineupRuns": 110,
          "teases": 1370, "timed": 14500}


def connect(db):
    """The archive, read-only, with the rows the page shows as `kept` and `kept_tracks`."""
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    slugs = ", ".join(f"'{slug}'" for slug in sorted(DROPPED))
    con.execute(f"create temp view kept as select * from shows where slug not in ({slugs})")
    con.execute("create temp view kept_tracks as select * from setlist_tracks "
                "where show_slug in (select slug from kept)")
    return con


def one(con, sql, *params):
    return con.execute(sql, params).fetchone()[0]


def song_slugs():
    """DROPPED_SONGS as a SQL list, for the counts the export leaves them out of."""
    return ", ".join(f"'{slug}'" for slug in sorted(DROPPED_SONGS))


# A credit for a player in that night's own lineup is a band member on another instrument, not a
# guest, unless the source also files them as a guest for the whole show (no set named).
GUESTS = """
    select s.show_slug, s.musician, m.name, coalesce(s.instruments, '') as plays,
           count(distinct s.set_name || ' ' || s.position) as songs
    from sit_ins s join musicians m on m.slug = s.musician
    where s.show_slug in (select slug from kept)
      and ((s.show_slug, s.musician) not in (select show_slug, musician from show_lineup)
           or (s.show_slug, s.musician) in
              (select show_slug, musician from sit_ins where set_name is null))
    group by 1, 2, 4
"""


def guests(con):
    return con.execute(GUESTS).fetchall()


def flags(con):
    """{flag: tracks marked} for the marks the page draws."""
    return dict(con.execute(
        "select flag, count(*) from track_flags join kept_tracks using (show_slug, set_name, "
        f"position) where flag in ({', '.join('?' * len(export.FLAGS))}) group by flag",
        export.FLAGS).fetchall())


def quotes(con):
    """Each song quoted once per track and kind, as (show, set, position, kind, song)."""
    songs = {tease_names.fold(r["title"]): r["slug"]
             for r in con.execute("select slug, title from songs")}
    held = con.execute("select teases.* from teases join kept_tracks using (show_slug, set_name, "
                       "position)").fetchall()
    return {(r["show_slug"], r["set_name"], r["position"], r["kind"],
             (r["song_slug"] if title == r["title"] else None)
             or tease_names.song_of(title, songs) or tease_names.other_key(title))
            for r in held if r["kind"] in export.TEASE_KINDS
            for title in teases.split_glued(r["title"])}


def lineup_runs(con):
    """How many times the lineup changes over the kept shows in order, the first night included."""
    who = export.lineups_held(con)
    nights = [who.get(r["slug"], []) for r in con.execute(
        "select slug from kept order by date, coalesce(day_order, 0), slug")]
    return sum(1 for i, night in enumerate(nights) if i == 0 or night != nights[i - 1])


def without_lineup(con):
    """The kept shows the source gives no lineup for, each as (place in show order, date)."""
    nights = con.execute("select date, slug in (select show_slug from show_lineup) as held "
                         "from kept order by date, coalesce(day_order, 0), slug")
    return [(i, r["date"]) for i, r in enumerate(nights) if not r["held"]]


def check(con):
    """What data.json's "check" block must say, but for "timed", which counts relisten's tapes."""
    return {
        "shows": one(con, "select count(*) from kept"),
        "tracks": one(con, "select count(*) from kept_tracks"),
        "segues": one(con, "select count(*) from kept_tracks where segue = '>'"),
        "songs": one(con, SONGS.format(dropped=song_slugs())),
        "lengths": one(con, "select count(*) from kept_tracks where duration_sec > 0"),
        "allTimers": one(con, "select count(*) from kept_tracks where all_timer = 1"),
        "sitIns": sum(max(1, g["songs"]) for g in guests(con)),
        "flags": sum(flags(con).values()),
        "completions": one(con, "select count(*) from completions c "
                                "where c.show_slug in (select slug from kept) "
                                "and c.completed_show_slug in (select slug from kept)"),
        "lineupRuns": lineup_runs(con),
        "teases": len(quotes(con))}


def nights_with(con, fact):
    """How many kept shows have a track where `fact` (SQL over setlist_tracks) holds."""
    return one(con, f"select count(distinct show_slug) from kept_tracks where {fact}")


def counts(con):
    """What data.json's "counts" block must say."""
    return {"rows": one(con, "select count(*) from shows"),
            "cancelled": one(con, "select count(*) from kept where status = 'cancelled'"),
            "other": one(con, "select count(*) from kept where count_for_stats = 0 "
                              "and coalesce(status, '') != 'cancelled'")}


def reasons(con):
    """{reason: dates} over the dates the archive does not count."""
    return collections.Counter(r[0] for r in con.execute(
        "select status from kept where not count_for_stats"))


def nights_played(con, title):
    """How many counted nights a song was played on, by the title the archive files it under."""
    return one(con, "select count(distinct show_slug) from kept_tracks join kept "
                    "on slug = show_slug where count_for_stats and song_title = ?", title)
