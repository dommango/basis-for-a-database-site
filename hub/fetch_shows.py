"""Fetch what discobiscuits.net holds about new and recently changed shows, into a bundle.

Usage: DISCOBISCUITS_API_KEY=... python3 -I fetch_shows.py BUNDLE.json [db.sqlite]
Default archive: $BISCO_DB or ../archive/db.sqlite, which says which shows are already held.

The REST API (/api/v1, the source's own API for services that fetch on their own schedule) finds
the shows: every show from the archive's last date (or 2 x RECENT_DAYS back, if earlier, so a
night held back for its setlist is still listed) on, and every show the source changed since
the archive's build date (less a day, as the source's docs advise). The MCP tools then give what
REST does not: get_shows the show-level facts (the source's id, the calibrated rating, the
relisten link), get_setlists every track, get_venues and get_songs any venue or song the archive
has never seen. add_shows.py reads the bundle; nothing here writes to the archive.

Which shows land in the bundle, and why:
- add: a show the source lists that the archive does not hold, dated before today. A night is
  only added the day after it is played, and a recent one only once its setlist is posted, so an
  announced show keeps its upcoming line until then.
- refresh: a show the archive holds from the last RECENT_DAYS days. Its setlist is still settling
  upstream (lengths, flags and late corrections arrive a few days after the night), so it is
  replaced whole.
- reimport: an older show the source changed since the archive's build. Only its per-track facts
  are re-read (import_setlists.py); the setlist columns themselves are left for a person. When
  the source re-stamps more than UPDATED_CAP shows at once, none are re-read here: that is a
  bulk change for the weekly sweep, not a daily one.

The weekly sweep (fetch_full) asks for the source's whole listing instead and refreshes every
show the archive holds that the source still lists, setlist columns included: a correction
anywhere upstream is mirrored once a week, for a person to look over in the pull request.

The key is read from DISCOBISCUITS_API_KEY only and sent as a Bearer token, never printed. The
bundle holds the source's fan notes and annotations, so like fetch_setlists.py's cache it is
refused anywhere git could stage it.
"""
import datetime
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import fetch_setlists as fs  # noqa: E402

API = "https://discobiscuits.net/api/v1"
REST_GAP = 3.1  # the source allows 20 filtered listings a minute
PAGE = 500
RECENT_DAYS = 14
UPDATED_CAP = 200
TRIES = 4


def http_get(url, headers):
    """One GET: (status, headers, body text). An HTTP error status is returned, not raised."""
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310 (fixed host)
            return response.status, dict(response.headers), response.read().decode("utf-8")
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers or {}), ""


class Rest:
    """The source's read-only REST API: every GET waits its turn and names this project."""

    def __init__(self, key, get=None, clock=time.monotonic, sleep=time.sleep):
        self.headers = {"Authorization": f"Bearer {key}", "Accept": "application/json",
                        "User-Agent": fs.UA}
        self.http = get or http_get
        self.clock, self.sleep = clock, sleep
        self.last = None

    def wait_turn(self):
        if self.last is not None:
            wait = REST_GAP - (self.clock() - self.last)
            if wait > 0:
                self.sleep(wait)
        self.last = self.clock()

    def request(self, path, params=None):
        """One GET as it came back: (status, lower-cased headers, body text)."""
        query = f"?{urllib.parse.urlencode(params)}" if params else ""
        self.wait_turn()
        status, headers, text = self.http(f"{API}{path}{query}", self.headers)
        return status, {k.lower(): v for k, v in headers.items()}, text

    def get(self, path, params=None):
        for attempt in range(1, TRIES + 1):
            status, _, text = self.request(path, params)
            if status == 429 or status >= 500:
                self.sleep(10 * attempt)
                continue
            if status in (401, 403):
                raise SystemExit(f"GET {path}: HTTP {status}. Check that {fs.KEY_VAR} holds a "
                                 "current discobiscuits.net API key")
            if status != 200:
                raise SystemExit(f"GET {path}: HTTP {status}")
            return json.loads(text)
        raise SystemExit(f"GET {path}: still refused after {TRIES} tries")

    def shows(self, **params):
        """Every show a listing holds, following its cursor."""
        out, cursor = [], None
        while True:
            page = {**params, "limit": PAGE, **({"cursor": cursor} if cursor else {})}
            doc = self.get("/shows", page)
            out += doc.get("data") or []
            cursor = doc.get("nextCursor")
            if not cursor or not doc.get("data"):
                return out


def archive_state(db_path):
    """What the archive holds: {slug: date}, its venue and song slugs, and its build date."""
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    shows = dict(con.execute("select slug, date from shows"))
    venues = {r[0] for r in con.execute("select slug from venues")}
    songs = {r[0] for r in con.execute("select slug from songs")}
    row = con.execute("select value from meta where key = 'build_date'").fetchone()
    con.close()
    return {"shows": shows, "venues": venues, "songs": songs, "built": row[0] if row else None}


def plan(held, listed, updated, today):
    """Which shows to add, refresh whole and re-read the track facts of (see the docstring)."""
    recent = (today - datetime.timedelta(days=RECENT_DAYS)).isoformat()
    add = sorted(r["slug"] for r in listed
                 if r["slug"] not in held and r["date"] < today.isoformat())
    refresh = sorted(s for s, d in held.items() if recent <= d < today.isoformat())
    changed = sorted({r["slug"] for r in updated if r["slug"] in held} - set(refresh))
    bulk = len(changed) > UPDATED_CAP
    return {"add": add, "refresh": refresh, "reimport": [] if bulk else changed,
            "bulk": len(changed) if bulk else 0}


def batches(items, size=fs.BATCH):
    return [items[i:i + size] for i in range(0, len(items), size)]


def show_record(row, mcp):
    """One show as add_shows.py stores it: REST's venue and counts, MCP's other show facts."""
    mcp = mcp or {}
    venue = row.get("venue") or {}
    return {"slug": row["slug"], "sourceId": mcp.get("id"), "date": row["date"],
            "venue": {k: venue.get(k) for k in ("slug", "name", "city", "state", "country")},
            "countForStats": row.get("countForStats"), "dayOrder": row.get("dayOrder"),
            "averageRating": mcp.get("averageRating", row.get("rating")),
            "calibratedRating": mcp.get("calibratedRating"),
            "ratingsCount": mcp.get("ratingsCount", row.get("ratingsCount")),
            "notes": mcp.get("notes"), "relistenUrl": mcp.get("relistenUrl"),
            "rockOperaSlugs": mcp.get("rockOperaSlugs") or [],
            "showYoutubesCount": mcp.get("showYoutubesCount"),
            "showPhotosCount": mcp.get("showPhotosCount"), "likesCount": mcp.get("likesCount")}


def call_all(client, tool, arg, slugs, key):
    """One MCP tool asked for every slug, BATCH at a time: the items under `key`."""
    out = []
    for chunk in batches(slugs):
        out += client.call(tool, {arg: chunk}).get(key) or []
    return out


def song_slugs(setlists):
    return {t.get("songSlug") for item in setlists for s in item.get("sets") or []
            for t in s.get("tracks") or [] if t.get("songSlug")}


def fetch_bundle(client, rows, steps, state, recent):
    """The bundle for a plan: show records, setlists, and the venues and songs not yet held.
    A show to add from on or after `recent` with no setlist posted yet waits for a later run."""
    client.open()
    setlists = call_all(client, "get_setlists", "showSlugs",
                        steps["add"] + steps["refresh"] + steps["reimport"], "setlists")
    posted = {i.get("showSlug") for i in setlists}
    steps = {**steps, "add": [s for s in steps["add"]
                              if s in posted or rows[s]["date"] < recent]}
    whole = steps["add"] + steps["refresh"]
    mcp = {s["slug"]: s for s in call_all(client, "get_shows", "slugs", whole, "shows")}
    # A held show get_shows did not answer for keeps its row: rewriting it from REST alone
    # would empty the facts only MCP gives (its source id, calibrated rating, relisten link).
    shows = [show_record(rows[s], mcp.get(s)) for s in whole
             if s in rows and (s in mcp or s in steps["add"])]
    new_venues = sorted({r["venue"]["slug"] for r in shows if r["venue"]["slug"]}
                        - state["venues"])
    venues = call_all(client, "get_venues", "slugs", new_venues, "venues")
    fresh = [i for i in setlists if i.get("showSlug") in set(whole)]
    new_songs = sorted(song_slugs(fresh) - state["songs"])
    songs = call_all(client, "get_songs", "slugs", new_songs, "songs")
    return {"v": 1, "source": API, "fetched": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            **steps, "shows": shows, "venues": venues, "songs": songs,
            "setlists": {i["showSlug"]: i for i in setlists if i.get("showSlug")}}


def fetch_everything(rest, client, today):
    """The bundle for an archive built from nothing: every show the source lists before today,
    every venue and song they name, and the rock operas."""
    listed = rest.shows(statsOnly="false")
    steps = {"add": sorted(r["slug"] for r in listed if r["date"] < today.isoformat()),
             "refresh": [], "reimport": [], "bulk": 0}
    sys.stdout.write(f"{len(steps['add']):,d} shows listed; fetching their detail\n")
    recent = (today - datetime.timedelta(days=RECENT_DAYS)).isoformat()
    bundle = fetch_bundle(client, {r["slug"]: r for r in listed}, steps,
                          {"venues": set(), "songs": set()}, recent)
    return {**bundle, "rockOperas": client.call("get_rock_operas", {}).get("rockOperas") or []}


def fetch_full(rest, client, state, today):
    """The weekly sweep's bundle: every show the source lists, re-read whole (show facts,
    setlist and per-track facts), and any it lists that the archive does not hold yet, added as
    the daily run adds them. Returns (bundle, the source's full listing): the listing also says
    which held shows the source no longer lists, which the bundle leaves alone."""
    listed = rest.shows(statsOnly="false")
    held = state["shows"]
    steps = {"add": sorted(r["slug"] for r in listed
                           if r["slug"] not in held and r["date"] < today.isoformat()),
             "refresh": sorted(r["slug"] for r in listed if r["slug"] in held),
             "reimport": [], "bulk": 0}
    recent = (today - datetime.timedelta(days=RECENT_DAYS)).isoformat()
    return fetch_bundle(client, {r["slug"]: r for r in listed}, steps, state, recent), listed


def since_stamp(built):
    """The updated_since watermark: the archive's build date less a day, or None with none."""
    if not built:
        return None
    day = datetime.date.fromisoformat(built[:10]) - datetime.timedelta(days=1)
    return f"{day.isoformat()}T00:00:00Z"


def fetch(rest, client, state, today):
    """Find the shows to fetch, then fetch them: the bundle (empty lists when nothing to do)."""
    dates = sorted(state["shows"].values())
    recent = (today - datetime.timedelta(days=RECENT_DAYS)).isoformat()
    held_back = (today - datetime.timedelta(days=2 * RECENT_DAYS)).isoformat()
    start = min(dates[-1], held_back) if dates else held_back
    listed = rest.shows(**{"from": start, "statsOnly": "false"})
    stamp = since_stamp(state["built"])
    updated = rest.shows(updated_since=stamp, statsOnly="false") if stamp else []
    steps = plan(state["shows"], listed, updated, today)
    rows = {r["slug"]: r for r in listed}
    if not (steps["add"] or steps["refresh"] or steps["reimport"]):
        return {"v": 1, "source": API, **steps, "shows": [], "venues": [], "songs": [],
                "setlists": {}}
    return fetch_bundle(client, rows, steps, state, recent)


def write_bundle(path, bundle):
    if not fs.ignored(path):
        raise SystemExit(f"refusing to write {path}: git could stage it")
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(bundle, fh, ensure_ascii=False, sort_keys=True)
    os.replace(tmp, path)


def summary(bundle):
    out = [f"add {len(bundle['add'])}, refresh {len(bundle['refresh'])}, "
           f"re-read {len(bundle['reimport'])}"]
    if bundle.get("bulk"):
        out.append(f"{bundle['bulk']:,d} shows re-stamped upstream at once: left for the weekly "
                   "sweep")
    return "; ".join(out)


def main(argv):
    if len(argv) < 2:
        raise SystemExit(__doc__)
    db = argv[2] if len(argv) > 2 else os.environ.get(
        "BISCO_DB", os.path.join(HERE, "..", "archive", "db.sqlite"))
    key = fs.api_key(os.environ)
    bundle = fetch(Rest(key), fs.Client(key), archive_state(db), datetime.date.today())
    write_bundle(argv[1], bundle)
    sys.stdout.write(f"{summary(bundle)} -> {os.path.abspath(argv[1])}\n")


if __name__ == "__main__":
    main(sys.argv)
