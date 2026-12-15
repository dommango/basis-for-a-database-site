"""Tests for fetch_shows.py, add_shows.py and archive_diff.py: the daily refresh's offline core.

Run: python3 -m unittest test_add_shows (from this directory). Offline: the fetch is driven by
fake transports, and the add reads tests/new-shows-fixture.json, a hand-built bundle whose shows,
venue, song, ratings, notes, flags and annotations are all invented.
"""
import copy
import datetime
import json
import os
import shutil
import sqlite3
import tempfile
import unittest
from urllib.parse import parse_qs, urlsplit

import add_shows
import archive_diff
import export
import fetch_setlists as fs
import fetch_shows

DB = os.environ.get("BISCO_DB", os.path.join(export.HERE, "..", "archive", "db.sqlite"))
FIXTURE = os.path.join(export.HERE, "tests", "new-shows-fixture.json")
ARDMORE = "2026-12-14-ardmore-music-hall-ardmore-pa"
FIXTURE_HALL = "2026-12-15-fixture-hall-fixture-town-pa"
PALLADIUM = "2026-10-31-the-palladium-worcester-ma"


def bundle():
    with open(FIXTURE, encoding="utf-8") as fh:
        return json.load(fh)


def archive_copy():
    """A copy of the archive as it stood before 2026-12-14, the night the fixture invents a
    setlist for: the real one is taken out, so the fixture's is always a show to add."""
    fd, path = tempfile.mkstemp(suffix=".sqlite")
    os.close(fd)
    shutil.copyfile(DB, path)
    con = sqlite3.connect(path)
    with con:
        for table in (*archive_diff.SHOW_KEYED, "shows"):
            column = "slug" if table == "shows" else "show_slug"
            con.execute(f"delete from {table} where {column} = ?", (ARDMORE,))
    con.close()
    return path


def rows(path, sql, *params):
    con = sqlite3.connect(path)
    out = con.execute(sql, params).fetchall()
    con.close()
    return out


class FakeHttp:
    """Answers REST GETs from a {path: [pages]} table, recording each URL and when it was sent."""

    def __init__(self, pages, statuses=()):
        self.pages, self.statuses = pages, list(statuses)
        self.now, self.sent = 0.0, []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds

    def get(self, url, headers):
        self.sent.append((self.now, url, dict(headers)))
        if self.statuses:
            return self.statuses.pop(0), {}, ""
        path = url.split("/api/v1", 1)[1].split("?")[0]
        reply = self.pages[path].pop(0)
        return 200, {"RateLimit-Remaining": "299"}, json.dumps(reply)


class FakeMcp:
    """Stands in for fetch_setlists.Client: answers each tool from the fixture bundle."""

    def __init__(self, source):
        self.source, self.calls = source, []

    def open(self):
        self.calls.append(("open", None))

    def call(self, tool, arguments):
        self.calls.append((tool, arguments))
        asked = next(iter(arguments.values()), [])
        src = self.source
        if tool == "get_shows":
            return {"shows": [{"id": s["sourceId"], "slug": s["slug"],
                               "calibratedRating": s["calibratedRating"], "notes": s["notes"]}
                              for s in src["shows"] if s["slug"] in asked]}
        if tool == "get_setlists":
            return {"setlists": [src["setlists"][s] for s in asked if s in src["setlists"]]}
        if tool == "get_rock_operas":
            return {"rockOperas": src.get("rockOperas") or []}
        if tool == "get_venues":
            return {"venues": [v for v in src["venues"] if v["slug"] in asked]}
        return {"songs": [s for s in src["songs"] if s["slug"] in asked]}


def listed(*shows):
    return [{"slug": s, "date": s[:10], "venue": {"slug": "v", "name": "V", "city": "C",
                                                     "state": "ST", "country": "United States"},
             "countForStats": True, "dayOrder": None, "rating": 4.0, "ratingsCount": 1}
            for s in shows]


class Plan(unittest.TestCase):
    TODAY = datetime.date(2026, 12, 16)

    def test_new_shows_are_added_but_not_before_their_date(self):
        steps = fetch_shows.plan({}, listed(ARDMORE, "2026-12-31-later-show"), [], self.TODAY)
        self.assertEqual(steps["add"], [ARDMORE])

    def test_tonights_show_waits_until_the_day_after(self):
        held = {"2026-12-05-recent": "2026-12-05"}
        steps = fetch_shows.plan(held, listed(ARDMORE), [], datetime.date(2026, 12, 14))
        self.assertEqual((steps["add"], steps["refresh"]), ([], ["2026-12-05-recent"]))
        steps = fetch_shows.plan(held, listed(ARDMORE), [], datetime.date(2026, 12, 15))
        self.assertEqual(steps["add"], [ARDMORE])

    def test_held_shows_from_the_last_fortnight_are_refreshed_whole(self):
        held = {PALLADIUM: "2026-10-31", "2026-12-05-recent": "2026-12-05"}
        steps = fetch_shows.plan(held, [], [], self.TODAY)
        self.assertEqual(steps["refresh"], ["2026-12-05-recent"])

    def test_older_changed_shows_only_have_their_track_facts_reread(self):
        held = {PALLADIUM: "2026-10-31", "2026-12-05-recent": "2026-12-05"}
        steps = fetch_shows.plan(held, [], listed(PALLADIUM, "2026-12-05-recent", "x-unknown"),
                                 self.TODAY)
        self.assertEqual((steps["reimport"], steps["bulk"]), ([PALLADIUM], 0))

    def test_a_bulk_restamp_is_left_for_the_weekly_sweep(self):
        held = {f"2001-01-{i:02d}-s{n}": "2001-01-01" for i in range(1, 29) for n in range(9)}
        updated = [{"slug": s, "date": "2001-01-01"} for s in held]
        steps = fetch_shows.plan(held, [], updated, self.TODAY)
        self.assertEqual((steps["reimport"], steps["bulk"]), ([], len(held)))

    def test_the_watermark_is_a_day_before_the_build(self):
        self.assertEqual(fetch_shows.since_stamp("2026-11-30T21:50:46+00:00"),
                         "2026-11-29T00:00:00Z")
        self.assertIsNone(fetch_shows.since_stamp(None))


class Rest(unittest.TestCase):
    def test_the_key_rides_in_a_header_and_the_agent_names_a_contact(self):
        http = FakeHttp({"/shows": [{"data": [], "nextCursor": None}]})
        fetch_shows.Rest("k-test", http.get, http.clock, http.sleep).shows(statsOnly="false")
        _, url, headers = http.sent[0]
        self.assertEqual(headers["Authorization"], "Bearer k-test")
        self.assertNotIn("k-test", url)
        self.assertIn("github.com/dommango/basis-for-a-database-site", headers["User-Agent"])
        self.assertEqual(headers["User-Agent"], fs.UA)

    def test_listings_follow_the_cursor_and_keep_under_the_rate_limit(self):
        pages = [{"data": listed("a"), "nextCursor": "MQ"},
                 {"data": listed("b"), "nextCursor": None}]
        http = FakeHttp({"/shows": pages})
        rest = fetch_shows.Rest("k", http.get, http.clock, http.sleep)
        out = rest.shows(**{"from": "2026-10-01"})
        self.assertEqual([r["slug"] for r in out], ["a", "b"])
        self.assertIn("cursor=MQ", http.sent[1][1])
        times = [t for t, *_ in http.sent]
        self.assertGreaterEqual(times[1] - times[0], fetch_shows.REST_GAP)

    def test_a_refused_key_stops_the_run_and_a_busy_server_is_retried(self):
        http = FakeHttp({}, statuses=[401])
        with self.assertRaises(SystemExit):
            fetch_shows.Rest("k", http.get, http.clock, http.sleep).get("/shows")
        http = FakeHttp({"/shows": [{"data": []}]}, statuses=[429])
        self.assertEqual(fetch_shows.Rest("k", http.get, http.clock, http.sleep).get("/shows"),
                         {"data": []})


class Fetch(unittest.TestCase):
    def test_the_bundle_asks_only_for_what_the_archive_lacks(self):
        src = bundle()
        rows_ = [{**listed(s["slug"])[0], "venue": s["venue"], "date": s["date"]}
                 for s in src["shows"]]
        http = FakeHttp({"/shows": [{"data": rows_}, {"data": []}]})
        mcp = FakeMcp(src)
        state = {"shows": {}, "venues": {"ardmore-music-hall", "the-palladium"},
                 "songs": {"basis-for-a-day", "shelby-rose", "42"}, "built": "2026-11-30"}
        out = fetch_shows.fetch(fetch_shows.Rest("k", http.get, http.clock, http.sleep), mcp,
                                state, datetime.date(2026, 12, 16))
        self.assertEqual(out["add"], sorted([ARDMORE, FIXTURE_HALL, PALLADIUM]))
        self.assertIn("updated_since=2026-11-29T00%3A00%3A00Z", http.sent[1][1])
        asked = {tool: args for tool, args in mcp.calls if tool != "open"}
        self.assertEqual(asked["get_venues"], {"slugs": ["fixture-hall"]})
        self.assertEqual(asked["get_songs"], {"slugs": ["fixture-new-song"]})
        ardmore = next(s for s in out["shows"] if s["slug"] == ARDMORE)
        self.assertEqual((ardmore["sourceId"], ardmore["calibratedRating"]),
                         ("00000000-0000-4000-8000-0000000000a1", 4.4))
        self.assertEqual(ardmore["venue"]["state"], "PA")

    def test_a_recent_night_waits_for_its_setlist(self):
        src = bundle()
        src["setlists"].pop(ARDMORE)
        rows_ = [{**listed(s["slug"])[0], "venue": s["venue"], "date": s["date"]}
                 for s in src["shows"]]
        state = {"shows": {}, "venues": {"ardmore-music-hall", "the-palladium"},
                 "songs": {"basis-for-a-day", "shelby-rose", "42"}, "built": "2026-11-30"}

        def run(today, state):
            http = FakeHttp({"/shows": [{"data": copy.deepcopy(rows_)}, {"data": []}]})

            def get(url, headers):
                status, head, body = http.get(url, headers)
                start = parse_qs(urlsplit(url).query).get("from", [""])[0]
                doc = json.loads(body)
                doc["data"] = [r for r in doc["data"] if r["date"] >= start]
                return status, head, json.dumps(doc)
            return fetch_shows.fetch(fetch_shows.Rest("k", get, http.clock, http.sleep),
                                     FakeMcp(src), state, today)
        out = run(datetime.date(2026, 12, 16), state)
        self.assertEqual(out["add"], [FIXTURE_HALL])
        self.assertNotIn(ARDMORE, [s["slug"] for s in out["shows"]])
        later = {**state, "shows": {s: s[:10] for s in out["add"]}}
        self.assertNotIn(ARDMORE, run(datetime.date(2026, 12, 28), later)["add"])
        self.assertEqual(run(datetime.date(2026, 12, 29), later)["add"], [ARDMORE])

    def test_nothing_to_do_asks_the_mcp_nothing(self):
        http = FakeHttp({"/shows": [{"data": []}, {"data": []}]})
        mcp = FakeMcp(bundle())
        state = {"shows": {PALLADIUM: "2026-10-31"}, "venues": set(), "songs": set(),
                 "built": "2026-11-30"}
        out = fetch_shows.fetch(fetch_shows.Rest("k", http.get, http.clock, http.sleep), mcp,
                                state, datetime.date(2026, 12, 9))
        self.assertEqual((out["add"], out["refresh"], mcp.calls), ([], [], []))

    def test_the_bundle_is_refused_where_git_could_stage_it(self):
        with self.assertRaises(SystemExit):
            fetch_shows.write_bundle(os.path.join(export.HERE, "bundle.json"), {})


class AddShows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.path = archive_copy()
        cls.written, cls.loaded, cls.unplaced, cls.flags = add_shows.apply(
            cls.path, bundle(), fetched="2026-12-16T00:00:00+00:00")

    @classmethod
    def tearDownClass(cls):
        os.remove(cls.path)

    def test_new_shows_carry_the_sources_show_facts(self):
        got = rows(self.path, "select source_id, venue_name, venue_city, venue_state, "
                   "calibrated_rating, ratings_count, count_for_stats, venue_slug, notes "
                   "from shows where slug = ?", ARDMORE)
        self.assertEqual(got, [("00000000-0000-4000-8000-0000000000a1", "Ardmore Music Hall",
                                "Ardmore", "PA", 4.4, 2, 1, "ardmore-music-hall", None)])

    def test_the_setlist_and_its_facts_land(self):
        got = rows(self.path, "select set_name, position, song_title, segue, all_timer, "
                   "duration_sec from setlist_tracks where show_slug = ? order by set_name desc, "
                   "position", ARDMORE)
        self.assertEqual(got, [("S1", 1, "Basis for a Day", ">", 1, 900),
                               ("S1", 2, "Fixture New Song", None, 0, 400),
                               ("E1", 1, "Shelby Rose", None, 0, None)])
        self.assertEqual(rows(self.path, "select flag from track_flags where show_slug = ?",
                              ARDMORE), [("INVERTED",)])
        self.assertEqual(rows(self.path, "select title from teases where show_slug = ?", ARDMORE),
                         [("Shelby Rose",)])

    def test_no_fan_text_or_lyric_is_left_behind(self):
        self.assertEqual(rows(self.path, "select lyrics, notes from songs where slug = ?",
                              "fixture-new-song"), [(None, None)])
        self.assertEqual(rows(self.path, "select count(*) from setlist_tracks where "
                              "annotations is not null"), [(0,)])
        self.assertEqual(rows(self.path, "select status, notes from shows where slug = ?",
                              FIXTURE_HALL), [("cancelled", None)])

    def test_a_new_venue_and_song_are_added_once(self):
        self.assertEqual(rows(self.path, "select name, city, state from venues where slug = ?",
                              "fixture-hall"), [("Fixture Hall", "Fixture Town", "PA")])
        self.assertEqual(rows(self.path, "select count(*) from venues where slug = ?",
                              "ardmore-music-hall"), [(1,)])
        self.assertEqual(rows(self.path, "select title, author, times_played from songs where "
                              "slug = ?", "fixture-new-song"),
                         [("Fixture New Song", "Marc Brownstein", 1)])

    def test_a_refreshed_show_is_replaced_whole(self):
        got = rows(self.path, "select set_name, position, song_title from setlist_tracks "
                   "where show_slug = ?", PALLADIUM)
        self.assertEqual(sorted(got), [("S2", 1, "42"), ("S2", 2, "Shelby Rose")])
        self.assertEqual(rows(self.path, "select ratings_count from shows where slug = ?",
                              PALLADIUM), [(18,)])

    def test_meta_counts_follow_but_the_build_date_waits_for_stamp(self):
        meta = dict(rows(self.path, "select key, value from meta"))
        (held,), = rows(DB, "select count(*) from shows")
        self.assertEqual(meta["shows_count"], str(held + 1))
        self.assertEqual([(meta["build_date"],)],
                         rows(DB, "select value from meta where key = 'build_date'"))
        path = archive_copy()
        try:
            add_shows.stamp(path, "2026-12-16T14:00:00+00:00")
            self.assertEqual(rows(path, "select value from meta where key = 'build_date'"),
                             [("2026-12-16T14:00:00+00:00",)])
        finally:
            os.remove(path)

    def test_the_export_builds_and_ships_the_new_nights(self):
        data = export.build(self.path)
        dates = [r[0] for r in data["shows"]]
        self.assertIn("2026-12-14", dates)
        self.assertEqual(data["check"]["shows"], len(data["shows"]))


class FromScratch(unittest.TestCase):
    def full_bundle(self):
        src = bundle()
        src["songs"] += [{"slug": slug, "title": title, "author": "The Disco Biscuits"}
                         for slug, title in (("basis-for-a-day", "Basis for a Day"),
                                             ("shelby-rose", "Shelby Rose"), ("42", "42"))]
        src["venues"] += [{"slug": "ardmore-music-hall", "name": "Ardmore Music Hall",
                           "city": "Ardmore", "state": "PA"},
                          {"slug": "the-palladium", "name": "The Palladium", "city": "Worcester",
                           "state": "MA"}]
        src["rockOperas"] = [{"slug": "fixture-opera", "name": "Fixture Opera",
                              "shortName": "FO"}]
        return src

    def test_a_whole_archive_is_built_from_nothing_and_exports(self):
        top = tempfile.mkdtemp()
        path = os.path.join(top, "new.sqlite")
        held = fetch_shows.fetch_everything
        try:
            fetch_shows.fetch_everything = lambda rest, client, today: self.full_bundle()
            add_shows.from_scratch(path, {fs.KEY_VAR: "k-test"}, datetime.date(2026, 12, 16))
            self.assertEqual(rows(path, "select count(*) from shows"), [(3,)])
            self.assertEqual(rows(path, "select short_name from rock_operas"), [("FO",)])
            self.assertEqual(rows(path, "select value from meta where key = 'source'"),
                             [(fs.MCP_URL,)])
            data = export.build(path)
            self.assertEqual([r[0] for r in data["shows"]],
                             ["2026-10-31", "2026-12-14", "2026-12-15"])
            with self.assertRaises(SystemExit):
                add_shows.from_scratch(path, {fs.KEY_VAR: "k-test"})
        finally:
            fetch_shows.fetch_everything = held
            shutil.rmtree(top)

    def test_a_failed_fetch_leaves_no_file_behind(self):
        top = tempfile.mkdtemp()
        path = os.path.join(top, "new.sqlite")
        held = fetch_shows.fetch_everything

        def refused(rest, client, today):
            raise SystemExit("still refused after 4 tries")
        try:
            fetch_shows.fetch_everything = refused
            with self.assertRaises(SystemExit):
                add_shows.from_scratch(path, {fs.KEY_VAR: "k-test"})
            self.assertFalse(os.path.exists(path))
            fetch_shows.fetch_everything = lambda rest, client, today: self.full_bundle()
            add_shows.from_scratch(path, {fs.KEY_VAR: "k-test"}, datetime.date(2026, 12, 16))
            self.assertEqual(rows(path, "select count(*) from shows"), [(3,)])
        finally:
            fetch_shows.fetch_everything = held
            shutil.rmtree(top)

    def test_the_walk_asks_for_every_show_venue_and_song(self):
        src = self.full_bundle()
        rows_ = [{**listed(s["slug"])[0], "venue": s["venue"], "date": s["date"]}
                 for s in src["shows"]]
        http = FakeHttp({"/shows": [{"data": rows_}]})
        mcp = FakeMcp(src)
        out = fetch_shows.fetch_everything(fetch_shows.Rest("k", http.get, http.clock,
                                                            http.sleep), mcp,
                                           datetime.date(2026, 12, 15))
        self.assertEqual(out["add"], [PALLADIUM, ARDMORE])
        asked = dict(c for c in mcp.calls if c[0] != "open")
        self.assertEqual(asked["get_venues"]["slugs"], ["ardmore-music-hall", "the-palladium"])
        self.assertEqual(out["rockOperas"][0]["slug"], "fixture-opera")


class Refused(unittest.TestCase):
    def setUp(self):
        self.path = archive_copy()

    def tearDown(self):
        os.remove(self.path)

    def test_a_night_with_no_setlist_keeps_the_tracks_already_held(self):
        src = bundle()
        before = rows(self.path, "select count(*) from setlist_tracks where show_slug = ?",
                      PALLADIUM)
        del src["setlists"][PALLADIUM]
        add_shows.apply(self.path, src)
        self.assertEqual(rows(self.path, "select count(*) from setlist_tracks where "
                              "show_slug = ?", PALLADIUM), before)
        self.assertEqual(rows(self.path, "select ratings_count from shows where slug = ?",
                              PALLADIUM), [(18,)])

    def refused(self, src):
        before = rows(self.path, "select count(*) from shows")
        with self.assertRaises(SystemExit):
            add_shows.apply(self.path, src)
        self.assertEqual(rows(self.path, "select count(*) from shows"), before)

    def test_a_track_with_no_song_row_writes_nothing(self):
        src = bundle()
        src["songs"] = []
        self.refused(src)

    def test_a_set_the_page_cannot_draw_writes_nothing(self):
        src = copy.deepcopy(bundle())
        src["setlists"][ARDMORE]["sets"][0]["label"] = "S9"
        self.refused(src)

    def test_a_misshapen_setlist_writes_nothing(self):
        src = copy.deepcopy(bundle())
        src["setlists"][ARDMORE]["sets"][0]["tracks"][0]["position"] = "one"
        self.refused(src)


class ArchiveDiff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old = archive_copy()
        cls.new = archive_copy()
        add_shows.apply(cls.new, bundle(), fetched="2026-12-16T00:00:00+00:00")
        cls.changes = archive_diff.diff(cls.old, cls.new)

    @classmethod
    def tearDownClass(cls):
        os.remove(cls.old)
        os.remove(cls.new)

    def test_the_same_facts_are_no_change_whatever_the_bytes(self):
        path = archive_copy()
        try:
            con = sqlite3.connect(path)
            con.execute("update shows set fetched_at = 'later'")
            con.commit()
            con.execute("vacuum")
            con.close()
            self.assertEqual(archive_diff.diff(self.old, path), {})
            self.assertEqual(archive_diff.render({}), "No changes.\n")
        finally:
            os.remove(path)

    def test_a_build_date_alone_is_not_substantive(self):
        path = archive_copy()
        try:
            add_shows.stamp(path, "2026-12-16T14:00:00+00:00")
            changes = archive_diff.diff(self.old, path)
            self.assertEqual(list(changes), ["meta"])
            self.assertFalse(archive_diff.substantive(changes))
        finally:
            os.remove(path)

    def test_new_and_changed_shows_are_told_apart(self):
        self.assertTrue(archive_diff.substantive(self.changes))
        added, touched = archive_diff.shows_touched(self.changes)
        self.assertEqual(added, [ARDMORE, FIXTURE_HALL])
        self.assertEqual(touched, [PALLADIUM])

    def test_the_markdown_reads_by_kind_then_by_show(self):
        text = archive_diff.render(self.changes)
        self.assertLess(text.index("### Shows"), text.index("### Setlists"))
        self.assertIn(f"- {ARDMORE}\n  - added S1 1: Basis for a Day >", text)
        self.assertIn(f"- added {ARDMORE}: venue_name=`Ardmore Music Hall`", text)
        self.assertIn("ratings_count: `17` → `18`", text)
        self.assertIn("- added slug=`fixture-hall`", text)
        self.assertNotIn("fetched_at", text)

    def test_vote_counts_can_be_left_out_of_the_fingerprint(self):
        volatile = ("average_rating", "calibrated_rating", "ratings_count")
        path = archive_copy()
        try:
            con = sqlite3.connect(path)
            con.execute("update shows set ratings_count = 99, average_rating = 1 where slug = ?",
                        (PALLADIUM,))
            con.commit()
            con.close()
            votes = archive_diff.diff(self.old, path)
            self.assertEqual(archive_diff.fingerprint(votes, volatile), "")
            self.assertIn("ratings_count", archive_diff.fingerprint(votes))
            self.assertEqual(archive_diff.shows_touched(votes, volatile), ([], []))
            self.assertEqual(archive_diff.shows_touched(votes), ([], [PALLADIUM]))
        finally:
            os.remove(path)
        self.assertIn(ARDMORE, archive_diff.fingerprint(self.changes, volatile))

    def test_a_table_with_no_key_is_compared_as_whole_rows(self):
        d = self.changes.get("sit_ins")
        self.assertIsNone(d)  # the fixture adds no sit-in; the Palladium had none to lose
        path = archive_copy()
        try:
            con = sqlite3.connect(path)
            con.execute("insert into sit_ins values (?, 'S1', 1, 'jon-gutwillig', 'kazoo')",
                        (PALLADIUM,))
            con.commit()
            con.close()
            d = archive_diff.diff(self.old, path)["sit_ins"]
            self.assertEqual([r["instruments"] for r in d["added"]], ["kazoo"])
        finally:
            os.remove(path)


if __name__ == "__main__":
    unittest.main()
