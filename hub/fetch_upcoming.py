"""Fetch the band's announced tour dates from its official site into archive/upcoming.json.

Usage: python3 -I fetch_upcoming.py [db.sqlite] [upcoming.json]
Defaults: $BISCO_DB or ../archive/db.sqlite, and ../archive/upcoming.json.

The source is discobiscuits.com/shows, the band's own tour page. That page draws its list with a
Seated widget, which reads one open feed (no key, no account); this asks that feed once. The
archive is read to flip a date to played: once it holds a show on that date in that city (see
upcoming.py), the date leaves the file.

A date already in the file that has passed with no archive show yet stays, waiting for its
setlist. A date that leaves the feed before it happens is dropped and printed as no longer
listed, since it may have been cancelled. export.py reads the file offline, like the other
caches; commit the result.
"""
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import upcoming  # noqa: E402

PAGE = "https://www.discobiscuits.com/shows"
ARTIST = "261deef5-93c4-4d64-8582-dff697ce4644"
FEED = f"https://cdn.seated.com/api/tour/{ARTIST}?include=tour-events"
UA = os.environ.get(
    "UPCOMING_UA", "the-long-segue-hub/1.0 (tour dates for a static Disco Biscuits archive "
    "page; +https://github.com/dommango/basis-for-a-database-site)")
TRIES = 3


def get(url):
    """One GET of the feed; raises after TRIES failures."""
    headers = {"User-Agent": UA, "Accept": "application/vnd.api+json, application/json"}
    for attempt in range(1, TRIES + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers),
                                        timeout=60) as response:  # noqa: S310 (fixed host)
                return json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            if attempt == TRIES:
                raise SystemExit(f"{url}: {err}") from err
            time.sleep(3 * attempt)
    return None


def place(address):
    """('Ardmore', 'PA') from 'Ardmore, PA'; a place with no comma is all city."""
    head, sep, tail = (address or "").rpartition(",")
    return (head.strip(), tail.strip()) if sep else (tail.strip(), "")


def parse(doc):
    """[date, end date, venue, city, state] for each tour event the feed holds, sorted."""
    out = []
    for item in (doc or {}).get("included") or []:
        if item.get("type") != "tour-events":
            continue
        a = item.get("attributes") or {}
        start = a.get("starts-at-date-local")
        if not start:
            continue
        city, state = place(a.get("formatted-address"))
        venue = (a.get("venue-name") or "").strip()
        out.append([start, a.get("ends-at-date-local") or start, venue, city, state])
    return sorted(out)


def key(event):
    return event[0], upcoming.fold(event[2])


def update(held, feed, shows, today):
    """(the file's new events, the dates that left the feed before they happened).

    held: the events the file holds now; feed: what the feed lists today; shows: the archive's
    (date, venue, city, state) rows; today: an ISO date."""
    listed = {key(e) for e in feed}
    waiting = [e for e in held if (e[1] or e[0]) < today and key(e) not in listed]
    vanished = [e for e in held if (e[1] or e[0]) >= today and key(e) not in listed]
    events = {key(e): e for e in waiting + feed if not upcoming.played(e, shows)}
    return sorted(events.values()), vanished


def archive_shows(db_path):
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    rows = con.execute("select date, venue_name, venue_city, venue_state from shows").fetchall()
    con.close()
    return rows


def write(path, events):
    doc = {"v": 1, "source": PAGE, "feed": FEED, "events": events}
    with open(path, "wb") as fh:
        fh.write(upcoming.serialize(doc))


def main(argv):
    db = argv[1] if len(argv) > 1 else os.environ.get(
        "BISCO_DB", os.path.join(HERE, "..", "archive", "db.sqlite"))
    out = argv[2] if len(argv) > 2 else os.path.join(HERE, "..", "archive", "upcoming.json")
    events, vanished = update(upcoming.read(out), parse(get(FEED)), archive_shows(db),
                              time.strftime("%Y-%m-%d"))
    write(out, events)
    print(f"{len(events)} dates -> {os.path.abspath(out)}")
    for e in vanished:
        print(f"no longer listed (cancelled?): {e[0]} {e[2]}, {e[3]} {e[4]}".rstrip())


if __name__ == "__main__":
    main(sys.argv)
