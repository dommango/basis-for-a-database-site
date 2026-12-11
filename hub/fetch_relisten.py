"""Fetch relisten.net recordings for the archive's shows into a cache the export reads.

Usage: python3 -I fetch_relisten.py [--since YYYY-MM-DD] [db.sqlite] [cache.json]
Defaults: the files export.py reads, export.DB and export.CACHE ($BISCO_DB and $BISCO_RELISTEN,
or db.sqlite and relisten-cache.json in $BISCO_ARCHIVE_DIR or ../archive).

With --since, only the archive's dates from that day on are asked for, and the answers replace
the cache's entries from that day on; every earlier night in the cache is kept as it was. The
daily refresh uses this for the last few weeks, where new tapes still arrive.

export.py never goes to the network: it reads the cache this writes, so the export and the
tests run offline. Re-run this when the archive snapshot moves on, and commit the result.
One request per year plus one per show relisten holds, spaced out ($RELISTEN_DELAY seconds,
default 0.35), with a User-Agent that names this project.
"""
import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request

API = "https://api.relisten.net/api/v2/artists/disco-biscuits"
UA = os.environ.get(
    "RELISTEN_UA",
    "the-long-segue-hub/1.0 (track lengths for a static Disco Biscuits archive page; "
    "+https://github.com/dommango/basis-for-a-database-site)")
DELAY = float(os.environ.get("RELISTEN_DELAY", "0.35"))
TRIES = 3
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402  (needs HERE on the path first)


def get(path):
    """One polite GET. None on 404; raises after TRIES failures on anything else."""
    url = f"{API}/{path}"
    for attempt in range(1, TRIES + 1):
        time.sleep(DELAY)
        try:
            headers = {"User-Agent": UA, "Accept": "application/json"}
            request = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if err.code < 500 or attempt == TRIES:
                raise SystemExit(f"{url}: HTTP {err.code}") from err
            time.sleep(DELAY * 8 * attempt)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            if attempt == TRIES:
                raise SystemExit(f"{url}: {err}") from err
            time.sleep(DELAY * 8 * attempt)
    return None


def archive_dates(db_path):
    """The dates the archive has a setlist for. Nothing else is worth a request."""
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    rows = con.execute(
        "select distinct date from shows where slug in "
        "(select distinct show_slug from setlist_tracks) order by date").fetchall()
    con.close()
    return [r[0] for r in rows]


def relisten_dates(years):
    """The dates relisten holds, from one request per year."""
    out = []
    for year in years:
        doc = get(f"years/{year}") or {}
        out += [s["display_date"] for s in doc.get("shows", []) if s.get("display_date")]
        print(f"  {year}: {len(doc.get('shows', []))} shows", flush=True)
    return out


def trim(doc):
    """Keep only what the export needs: each recording's id, rating and timed tracks, in set
    order."""
    out = []
    for source in doc.get("sources", []):
        tracks = []
        for group in sorted(source.get("sets") or [], key=lambda s: s.get("index") or 0):
            tracks_in_group = sorted(group.get("tracks") or [],
                                      key=lambda t: t.get("track_position") or 0)
            for track in tracks_in_group:
                if track.get("title") and track.get("duration"):
                    tracks.append([track["title"], int(track["duration"])])
        if tracks:
            rating = source.get("avg_rating")
            out.append([source["id"], round(rating, 2) if rating else 0, tracks])
    return out


def serialize(cache):
    """One show per line, so the diff of a refetch reads as a list of changed nights."""
    head = {k: v for k, v in cache.items() if k != "shows"}
    body = ",\n".join(json.dumps(s, separators=(",", ":"), ensure_ascii=False)
                      for s in cache["shows"])
    parts = [f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False)}" for k, v in head.items()]
    parts.append('"shows":[\n' + body + "\n]")
    return ("{\n" + ",\n".join(parts) + "\n}\n").encode("utf-8")


def fetch_dates(dates):
    """[date, sources] for each date relisten has a timed recording of, and the tracks counted."""
    shows, tracks = [], 0
    for n, date in enumerate(dates, 1):
        doc = get(f"shows/{date}")
        sources = trim(doc) if doc else []
        if sources:
            shows.append([date, sources])
            tracks += sum(len(s[2]) for s in sources)
        if n % 100 == 0:
            print(f"  {n:,d}/{len(dates):,d} · {len(shows):,d} with audio · {tracks:,d} tracks",
                  flush=True)
    return shows, tracks


def merge(held, fetched, since):
    """The cache's shows before `since` as they were, and from `since` on as just fetched."""
    return sorted([s for s in held if s[0] < since] + fetched, key=lambda s: s[0])


def args(argv):
    """(since or None, db, cache) from [--since YYYY-MM-DD] [db.sqlite] [cache.json]."""
    rest, since = list(argv[1:]), None
    if rest[:1] == ["--since"]:
        if len(rest) < 2 or not re.match(r"^\d{4}-\d{2}-\d{2}$", rest[1]):
            raise SystemExit("--since needs a date, YYYY-MM-DD")
        since, rest = rest[1], rest[2:]
    db = rest[0] if rest else export.DB
    out = rest[1] if len(rest) > 1 else export.CACHE
    return since, db, out


def main(argv):
    since, db, out = args(argv)
    wanted = {d for d in archive_dates(db) if not since or d >= since}
    print(f"{len(wanted):,d} archive dates with a setlist" + (f" from {since}" if since else ""))
    years = sorted({y["year"] for y in get("years") or []
                    if not since or int(y["year"]) >= int(since[:4])})
    print(f"{len(years)} years on relisten")
    dates = sorted(set(relisten_dates(years)) & wanted)
    print(f"{len(dates):,d} dates on both sides; fetching", flush=True)
    shows, tracks = fetch_dates(dates)
    if since:
        with open(out, encoding="utf-8") as fh:
            shows = merge(json.load(fh)["shows"], shows, since)
        tracks = sum(len(s[2]) for show in shows for s in show[1])
    cache = {"v": 1, "artist": "disco-biscuits", "api": API, "fetched": time.strftime("%Y-%m-%d"),
             "shows": shows}
    raw = serialize(cache)
    with open(out, "wb") as fh:
        fh.write(raw)
    recordings = sum(len(s[1]) for s in shows)
    print(f"{len(shows):,d} shows, {recordings:,d} recordings, {tracks:,d} timed tracks")
    print(f"{os.path.abspath(out)} {len(raw):,d} bytes")


if __name__ == "__main__":
    main(sys.argv)
