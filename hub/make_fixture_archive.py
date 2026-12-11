"""Build a stand-in archive from the hand-built tests/fixture-archive.json, for working without
the real one.

Usage: python3 -I make_fixture_archive.py [OUT_DIR]
Default OUT_DIR: ../fixture-archive (gitignored), kept out of dist/, which the server serves.

Writes OUT_DIR/db.sqlite in the real archive's schema, filled with the fixture's invented shows,
songs and marks, plus an empty relisten-cache.json and lma-cache.json, so the export reads no
real tape data either, a gazetteer.json holding only the fixture's own cities and an
upcoming.json of invented announced dates, so the build needs nothing under archive/. Point the
build at it with BISCO_ARCHIVE_DIR=OUT_DIR, BISCO_GAZETTEER=OUT_DIR/gazetteer.json and
BISCO_UPCOMING=OUT_DIR/upcoming.json; export.py takes the first from the repository root when
relative (npm run build:fixture does all of it from the root).
Needs no API key and never reaches the network.
"""
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FIXTURE = os.path.join(HERE, "tests", "fixture-archive.json")
DEFAULT_OUT = os.path.join(HERE, "..", "fixture-archive")

# archive/db.sqlite's schema, table for table (test_fixture_archive.py holds the two together).
SCHEMA = """
CREATE TABLE shows (
    slug TEXT PRIMARY KEY, source_id TEXT, date TEXT, venue_name TEXT, venue_city TEXT,
    venue_state TEXT, average_rating REAL, calibrated_rating REAL, ratings_count INTEGER,
    notes TEXT, relisten_url TEXT, count_for_stats INTEGER, day_order INTEGER,
    rock_opera_slugs TEXT, show_youtubes_count INTEGER, show_photos_count INTEGER,
    likes_count INTEGER, venue_slug TEXT, fetched_at TEXT, status text);
CREATE TABLE setlist_tracks (
    show_slug TEXT NOT NULL REFERENCES shows(slug), set_name TEXT NOT NULL,
    position INTEGER NOT NULL, song_title TEXT, segue TEXT, notes TEXT, all_timer integer,
    duration_sec integer, track_uuid text, annotations text,
    PRIMARY KEY (show_slug, set_name, position));
CREATE TABLE songs (
    slug TEXT PRIMARY KEY, title TEXT, author TEXT, lyrics TEXT, notes TEXT,
    times_played INTEGER, debut TEXT, last_played TEXT, fetched_at TEXT);
CREATE TABLE song_yearly_plays (
    song_slug TEXT NOT NULL REFERENCES songs(slug), year INTEGER NOT NULL, plays INTEGER,
    PRIMARY KEY (song_slug, year));
CREATE TABLE venues (
    slug TEXT PRIMARY KEY, name TEXT, city TEXT, state TEXT, country TEXT, fetched_at TEXT);
CREATE TABLE rock_operas (slug TEXT PRIMARY KEY, name TEXT, short_name TEXT);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE fetch_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, stage TEXT, key TEXT, status TEXT, detail TEXT,
    ts TEXT);
CREATE TABLE track_flags (
    show_slug text not null references shows(slug), set_name text not null,
    position integer not null, flag text not null,
    primary key (show_slug, set_name, position, flag));
CREATE TABLE completions (
    show_slug text not null references shows(slug), set_name text not null,
    position integer not null, completed_show_slug text not null, completed_set text not null,
    completed_position integer not null,
    primary key (show_slug, set_name, position,
                 completed_show_slug, completed_set, completed_position));
CREATE TABLE musicians (slug text primary key, name text);
CREATE TABLE show_lineup (
    show_slug text not null references shows(slug),
    musician text not null references musicians(slug), instruments text,
    primary key (show_slug, musician));
CREATE TABLE sit_ins (
    show_slug text not null references shows(slug), set_name text, position integer,
    musician text not null references musicians(slug), instruments text);
CREATE TABLE teases (
    show_slug text not null references shows(slug), set_name text not null,
    position integer not null, kind text not null, title text not null, artist text,
    song_slug text references songs(slug));
"""


def read_doc(path=FIXTURE):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    if doc.get("v") != 1:
        raise SystemExit(f"{path} is version {doc.get('v')}, not the expected 1")
    return doc


def read_fixture(path=FIXTURE):
    return read_doc(path)["tables"]


def columns(con, table):
    return [r[1] for r in con.execute(f"pragma table_info({table})")]


def fill(con, tables):
    """Insert each fixture row; a column the row leaves out is NULL."""
    for table, rows in tables.items():
        cols = columns(con, table)
        unknown = {k for row in rows for k in row} - set(cols)
        if unknown:
            raise SystemExit(f"fixture {table}: no such column {sorted(unknown)}")
        marks = ", ".join("?" for _ in cols)
        con.executemany(f"insert into {table} ({', '.join(cols)}) values ({marks})",
                        [tuple(row.get(c) for c in cols) for row in rows])


def write_json(path, value):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(value, fh)
        fh.write("\n")


def build(out_dir, tables=None):
    """Write the fixture archive into out_dir and return the db.sqlite path."""
    os.makedirs(out_dir, exist_ok=True)
    db = os.path.join(out_dir, "db.sqlite")
    if os.path.exists(db):
        os.remove(db)
    con = sqlite3.connect(db)
    con.executescript(SCHEMA)
    fill(con, read_fixture() if tables is None else tables)
    con.commit()
    con.close()
    write_json(os.path.join(out_dir, "relisten-cache.json"), {"v": 1, "shows": []})
    write_json(os.path.join(out_dir, "lma-cache.json"), {"v": 1, "items": []})
    doc = read_doc()
    write_json(os.path.join(out_dir, "gazetteer.json"), {"v": 1, **doc["gazetteer"]})
    upcoming = {"v": 1, "events": doc["upcoming"]["events"]}
    write_json(os.path.join(out_dir, "upcoming.json"), upcoming)
    return db


def main(argv):
    out_dir = argv[1] if len(argv) > 1 else DEFAULT_OUT
    sys.stdout.write(f"fixture archive -> {build(out_dir)}\n")


if __name__ == "__main__":
    main(sys.argv)
