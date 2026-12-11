"""Add the shows a fetch_shows.py bundle holds to the archive, then load their facts and sanitize.

Usage: python3 -I add_shows.py BUNDLE.json [db.sqlite]
       DISCOBISCUITS_API_KEY=... python3 -I add_shows.py --from-scratch NEW.sqlite
Default archive: $BISCO_DB or ../archive/db.sqlite.

--from-scratch builds a whole archive from nothing, with your own discobiscuits.net API key
(personal, non-commercial; Settings on your discobiscuits.net profile): it walks the source's
full show list the way the daily refresh walks the newest nights (fetch_shows.py), writes every
show, venue, song and setlist into a new file, then imports and sanitizes it the same way. It
refuses to overwrite a file that is already there, and removes the file it started if the run
fails or is interrupted, so the same command can simply be run again. About 220 requests, spaced
under the source's limits: a few minutes. Copy the result over archive/db.sqlite to build the
page from it.

import_setlists.py only enriches shows the archive already holds; this is the step before it that
makes a new night a row at all. For each show the bundle adds or refreshes, it writes the shows
row, any venue and song the archive has never seen, and the setlist itself (song, segue and the
source's track note, per set and position). Then it runs import_setlists.py's import on every
setlist the bundle holds, for the per-track facts, and sanitize_archive.py, so no lyric, fan note
or annotation text it wrote stays in the file. A field the source does not give is left null.

Nothing is written if the bundle's setlists changed shape (import_setlists.verify), if a set is
one the page cannot draw, or if a track names a song the archive has no row for: the page joins
tracks to songs by title, so such a track would break the export.
"""
import datetime
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402
import import_setlists as imp  # noqa: E402
import sanitize_archive  # noqa: E402

SHOW_COLUMNS = ("slug", "source_id", "date", "venue_name", "venue_city", "venue_state",
                "average_rating", "calibrated_rating", "ratings_count", "notes", "relisten_url",
                "count_for_stats", "day_order", "rock_opera_slugs", "show_youtubes_count",
                "show_photos_count", "likes_count", "venue_slug", "fetched_at")
META_COUNTS = (("shows_count", "select count(*) from shows"),
               ("setlists_count", "select count(distinct show_slug) from setlist_tracks"),
               ("tracks_count", "select count(*) from setlist_tracks"),
               ("songs_count", "select count(*) from songs"),
               ("venues_count", "select count(*) from venues"))


def now_stamp():
    return datetime.datetime.now(datetime.UTC).isoformat()


def flag(value):
    return None if value is None else int(bool(value))


def show_row(rec, fetched):
    venue = rec.get("venue") or {}
    return (rec["slug"], rec.get("sourceId"), rec["date"], venue.get("name") or "",
            venue.get("city") or "", venue.get("state") or "", rec.get("averageRating"),
            rec.get("calibratedRating"), rec.get("ratingsCount"), rec.get("notes"),
            rec.get("relistenUrl"), flag(rec.get("countForStats")), rec.get("dayOrder"),
            json.dumps(rec.get("rockOperaSlugs") or []), rec.get("showYoutubesCount"),
            rec.get("showPhotosCount"), rec.get("likesCount"), venue.get("slug"), fetched)


def track_rows(item):
    return [(item["showSlug"], s["label"], t["position"], t["songTitle"], t.get("segue"),
             t.get("note")) for s in item["sets"] for t in s["tracks"]]


def problems(con, bundle):
    """Why the bundle cannot be added, one line each: empty when it can."""
    out = imp.verify({"setlists": bundle.get("setlists") or {}})
    if out:
        return out
    whole = {r["slug"] for r in bundle.get("shows") or []}
    titles = {r[0] for r in con.execute("select title from songs")}
    titles |= {s.get("title") for s in bundle.get("songs") or []}
    for slug in sorted(whole):
        item = bundle["setlists"].get(slug)
        if not item:
            continue
        for s in item["sets"]:
            if s["label"] not in export.SETS:
                out.append(f"{slug}: set {s['label']!r} is not one the page draws")
            out += [f"{slug} {s['label']} {t['position']}: no song row for {t['songTitle']!r}"
                    for t in s["tracks"] if t["songTitle"] not in titles]
    return out


def write_rows(con, bundle, fetched):
    for v in bundle.get("venues") or []:
        con.execute("insert or ignore into venues (slug, name, city, state, country, fetched_at) "
                    "values (?, ?, ?, ?, ?, ?)",
                    (v["slug"], v.get("name"), v.get("city"), v.get("state"), v.get("country"),
                     fetched))
    for s in bundle.get("songs") or []:
        # Lyrics and notes are never written: sanitize_archive.py would only empty them again.
        con.execute("insert or ignore into songs (slug, title, author, lyrics, notes, "
                    "times_played, debut, last_played, fetched_at) "
                    "values (?, ?, ?, null, null, ?, ?, ?, ?)",
                    (s["slug"], s.get("title"), s.get("author"), s.get("timesPlayed"),
                     s.get("dateFirstPlayed"), s.get("dateLastPlayed"), fetched))
    for o in bundle.get("rockOperas") or []:
        con.execute("insert or replace into rock_operas (slug, name, short_name) values (?, ?, ?)",
                    (o["slug"], o.get("name"), o.get("shortName")))
    marks = ", ".join("?" * len(SHOW_COLUMNS))
    # An upsert, not a replace: a held show keeps the reason sanitize_archive.py kept for it in
    # shows.status, which its notes may no longer give.
    updates = ", ".join(f"{c} = excluded.{c}" for c in SHOW_COLUMNS if c != "slug")
    for rec in bundle.get("shows") or []:
        con.execute(f"insert into shows ({', '.join(SHOW_COLUMNS)}) values ({marks}) "
                    f"on conflict(slug) do update set {updates}", show_row(rec, fetched))
        item = bundle["setlists"].get(rec["slug"])
        if not item:  # a night the source has no setlist for, or did not send: tracks left as held
            continue
        con.execute("delete from setlist_tracks where show_slug = ?", (rec["slug"],))
        con.executemany("insert into setlist_tracks (show_slug, set_name, position, song_title, "
                        "segue, notes) values (?, ?, ?, ?, ?, ?)",
                        track_rows(item))


def apply(db_path, bundle, fetched=None):
    """Add and refresh the bundle's shows, re-read every setlist's facts, then sanitize.

    Returns (shows written, setlists imported, tracks unplaced, new flag values)."""
    con = sqlite3.connect(db_path)
    found = problems(con, bundle)
    if found:
        con.close()
        raise SystemExit("the bundle cannot be added; nothing written:\n  " +
                         "\n  ".join(found[:40]))
    with con:
        write_rows(con, bundle, fetched or now_stamp())
    cache = {"setlists": bundle.get("setlists") or {}}
    loaded, _, unplaced = imp.import_cache(con, cache)
    with con:
        for key, sql in META_COUNTS:
            con.execute("insert or replace into meta (key, value) values (?, ?)",
                        (key, str(con.execute(sql).fetchone()[0])))
    con.close()
    sanitize_archive.sanitize(db_path)
    shows = [r["slug"] for r in bundle.get("shows") or []]
    return shows, loaded, unplaced, imp.new_flags(cache) if cache["setlists"] else []


def stamp(db_path, when=None):
    """Mark the archive as refreshed now: the page shows this date as its build date."""
    con = sqlite3.connect(db_path)
    with con:
        con.execute("insert or replace into meta (key, value) values ('build_date', ?)",
                    (when or now_stamp(),))
    con.close()


# The archive's own tables before any show is in it, as the committed archive declares them;
# import_setlists.py adds its columns and tables, and sanitize_archive.py shows.status.
SCHEMA = """
create table shows (slug text primary key, source_id text, date text, venue_name text,
    venue_city text, venue_state text, average_rating real, calibrated_rating real,
    ratings_count integer, notes text, relisten_url text, count_for_stats integer,
    day_order integer, rock_opera_slugs text, show_youtubes_count integer,
    show_photos_count integer, likes_count integer, venue_slug text, fetched_at text);
create table setlist_tracks (show_slug text not null references shows(slug),
    set_name text not null, position integer not null, song_title text, segue text, notes text,
    primary key (show_slug, set_name, position));
create table songs (slug text primary key, title text, author text, lyrics text, notes text,
    times_played integer, debut text, last_played text, fetched_at text);
create table song_yearly_plays (song_slug text not null references songs(slug),
    year integer not null, plays integer, primary key (song_slug, year));
create table venues (slug text primary key, name text, city text, state text, country text,
    fetched_at text);
create table rock_operas (slug text primary key, name text, short_name text);
create table meta (key text primary key, value text);
create table fetch_log (id integer primary key autoincrement, stage text, key text,
    status text, detail text, ts text);
create index idx_tracks_song on setlist_tracks(song_title);
create index idx_tracks_show on setlist_tracks(show_slug);
create index idx_venues_name on venues(name);
create view v_segues as select t1.show_slug as show_slug, t1.set_name as set_name,
    t1.position as position, t1.song_title as from_song, t2.song_title as to_song
    from setlist_tracks t1 join setlist_tracks t2 on t2.show_slug = t1.show_slug
    and t2.set_name = t1.set_name and t2.position = t1.position + 1 where t1.segue = '>';
"""


def create(db_path, source):
    """A new, empty archive at db_path; SystemExit if a file is already there."""
    if os.path.exists(db_path):
        raise SystemExit(f"{db_path} is already there; name a new file (nothing overwritten)")
    con = sqlite3.connect(db_path)
    con.executescript(SCHEMA)
    with con:
        con.execute("insert into meta (key, value) values ('source', ?)", (source,))
    con.close()


def from_scratch(db_path, environ, today=None):
    """Build a whole archive at db_path from the source, with the key in environ."""
    import fetch_setlists
    import fetch_shows
    key = fetch_setlists.api_key(environ)
    create(db_path, fetch_setlists.MCP_URL)
    try:
        bundle = fetch_shows.fetch_everything(fetch_shows.Rest(key), fetch_setlists.Client(key),
                                              today or datetime.date.today())
        result = apply(db_path, bundle)
    except BaseException:
        os.remove(db_path)
        raise
    stamp(db_path)
    return result


def main(argv):
    if len(argv) < 2:
        raise SystemExit(__doc__)
    if argv[1] == "--from-scratch":
        if len(argv) != 3:
            raise SystemExit(__doc__)
        shows, loaded, unplaced, flags = from_scratch(argv[2], os.environ)
        sys.stdout.write(f"{len(shows):,d} shows, {len(loaded):,d} setlists -> {argv[2]}\n")
        return
    db = argv[2] if len(argv) > 2 else os.environ.get(
        "BISCO_DB", os.path.join(HERE, "..", "archive", "db.sqlite"))
    with open(argv[1], encoding="utf-8") as fh:
        bundle = json.load(fh)
    shows, loaded, unplaced, flags = apply(db, bundle)
    if shows or loaded:
        stamp(db)
    out = [f"{len(shows):,d} shows written, {len(loaded):,d} setlists' facts loaded into {db}"]
    if unplaced:
        out.append(f"{len(unplaced):,d} tracks with no matching archive row, skipped:\n  "
                   + "\n  ".join(unplaced[:40]))
    if flags:
        out.append("flags not seen before, kept as sent: " + ", ".join(flags))
    sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main(sys.argv)
