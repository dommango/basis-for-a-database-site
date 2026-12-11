"""Tests for fetch_setlists.py, import_setlists.py, teases.py and the sanitize step that follows.

Run: python3 -m unittest test_setlists (from this directory). Offline: the fetch is driven by a
fake transport, and the import reads tests/setlists-fixture.json, a hand-built get_setlists
reply whose flags, links, musicians and annotations are all invented.
"""
import copy
import json
import os
import shutil
import sqlite3
import tempfile
import unittest

import export
import fetch_setlists as fs
import import_setlists as imp
import sanitize_archive
import teases

DB = export.DB
FIXTURE = os.path.join(export.HERE, "tests", "setlists-fixture.json")
FRI = "2026-10-09-town-ballroom-buffalo-ny"
SAT = "2026-10-10-town-ballroom-buffalo-ny"


def fixture():
    with open(FIXTURE, encoding="utf-8") as fh:
        return json.load(fh)


def archive_copy():
    """A copy of the archive with the get_setlists import taken back out, so the fixture loads
    into it as into an archive that never held the source's facts."""
    fd, path = tempfile.mkstemp(suffix=".sqlite")
    os.close(fd)
    shutil.copyfile(DB, path)
    con = sqlite3.connect(path)
    for table in (*imp.RICH_TABLES, "musicians"):
        con.execute(f"drop table if exists {table}")
    have = {row[1] for row in con.execute("pragma table_info(setlist_tracks)")}
    for name, _ in imp.NEW_COLUMNS:
        if name in have:
            con.execute(f"alter table setlist_tracks drop column {name}")
    con.commit()
    con.close()
    return path


def rows(path, sql, *params):
    con = sqlite3.connect(path)
    out = con.execute(sql, params).fetchall()
    con.close()
    return out


class FakeServer:
    """Answers the MCP calls the fetch makes, and records each one with the time it was sent."""

    def __init__(self, refuse=(), status=200, version="2025-06-18", session="s1", lower=False):
        self.now, self.sent, self.refuse, self.status = 0.0, [], set(refuse), status
        self.version, self.session, self.lower = version, session, lower

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds

    def post(self, url, headers, data):
        status, reply_headers, text = self.answer(url, headers, data)
        if self.lower:
            reply_headers = {name.lower(): value for name, value in reply_headers.items()}
        return status, reply_headers, text

    def answer(self, url, headers, data):
        body = json.loads(data)
        self.sent.append((self.now, url, dict(headers), body))
        if self.status != 200:
            return self.status, {}, ""
        if body["method"] == "notifications/initialized":
            return 202, {}, ""
        if body["method"] == "initialize":
            headers = {"Content-Type": "text/event-stream"}
            if self.session:
                headers["Mcp-Session-Id"] = self.session
            result = {"protocolVersion": self.version, "capabilities": {"tools": {}},
                      "serverInfo": {"name": "fixture", "version": "1.0.0"}}
            reply = json.dumps({"jsonrpc": "2.0", "id": body["id"], "result": result})
            return 200, headers, f"event: message\ndata: {reply}\n\n"
        slugs = body["params"]["arguments"]["showSlugs"]
        reply = {"setlists": [{"showSlug": s, "sets": []} for s in slugs if s not in self.refuse],
                 "errors": [{"slug": s, "error": "Not found"} for s in slugs if s in self.refuse]}
        result = {"content": [{"type": "text", "text": json.dumps(reply)}]}
        return 200, {"Content-Type": "application/json"}, \
            json.dumps({"jsonrpc": "2.0", "id": body["id"], "result": result})


def client(server):
    return fs.Client("k-test", post=server.post, clock=server.clock, sleep=server.sleep)


class Fetch(unittest.TestCase):
    def test_the_key_comes_only_from_the_environment(self):
        with self.assertRaises(SystemExit):
            fs.api_key({})
        with self.assertRaises(SystemExit):
            fs.api_key({fs.KEY_VAR: "  "})
        self.assertEqual(fs.api_key({fs.KEY_VAR: "abc"}), "abc")

    def test_batches_stay_under_sixty_requests_a_minute(self):
        server = FakeServer(refuse={"s-7"})
        slugs = [f"s-{i}" for i in range(60)]
        saved = []
        cache = fs.fetch(client(server), slugs, fs.read_cache("/nonexistent"), saved.append)
        calls = [b for _, _, _, b in server.sent if b["method"] == "tools/call"]
        self.assertEqual([len(c["params"]["arguments"]["showSlugs"]) for c in calls], [25, 25, 10])
        self.assertEqual({c["params"]["name"] for c in calls}, {"get_setlists"})
        times = [t for t, *_ in server.sent]
        self.assertTrue(all(b - a >= fs.MIN_GAP for a, b in zip(times, times[1:], strict=False)))
        self.assertEqual(len(saved), 3)
        self.assertEqual(len(cache["setlists"]), 59)
        self.assertEqual(cache["errors"], {"s-7": "Not found"})

    def test_the_key_and_session_ride_in_headers_only(self):
        server = FakeServer()
        fs.fetch(client(server), ["a"], fs.read_cache("/nonexistent"), lambda c: None)
        _, url, headers, body = server.sent[-1]
        self.assertEqual(url, "https://discobiscuits.net/mcp")
        self.assertEqual(headers["Authorization"], "Bearer k-test")
        self.assertEqual(headers["Mcp-Session-Id"], "s1")
        self.assertNotIn("k-test", json.dumps(body))

    def test_an_older_protocol_the_server_settles_on_is_accepted_and_sent_back(self):
        server = FakeServer(version="2024-11-05", session=None)
        cache = fs.fetch(client(server), ["a", "b"], fs.read_cache("/nonexistent"),
                         lambda c: None)
        self.assertEqual(server.sent[0][3]["params"]["protocolVersion"], fs.PROTOCOL)
        later = [h for _, _, h, b in server.sent if b["method"] != "initialize"]
        self.assertTrue(all(h["MCP-Protocol-Version"] == "2024-11-05" for h in later))
        self.assertTrue(all("Mcp-Session-Id" not in h for h in later))
        self.assertEqual(sorted(cache["setlists"]), ["a", "b"])

    def test_the_session_and_version_the_server_names_ride_on_later_calls(self):
        server = FakeServer()
        fs.fetch(client(server), ["a"], fs.read_cache("/nonexistent"), lambda c: None)
        self.assertNotIn("MCP-Protocol-Version", server.sent[0][2])
        self.assertEqual(server.sent[-1][2]["MCP-Protocol-Version"], "2025-06-18")
        self.assertEqual(server.sent[-1][2]["Mcp-Session-Id"], "s1")

    def test_reply_headers_are_read_whatever_their_case(self):
        server = FakeServer(lower=True)
        cache = fs.fetch(client(server), ["a"], fs.read_cache("/nonexistent"), lambda c: None)
        self.assertEqual(server.sent[-1][2]["Mcp-Session-Id"], "s1")
        self.assertEqual(sorted(cache["setlists"]), ["a"])

    def test_a_rerun_asks_only_for_what_the_cache_lacks(self):
        server = FakeServer(refuse={"b"})
        first = fs.fetch(client(server), ["a", "b"], fs.read_cache("/nonexistent"), lambda c: None)
        server = FakeServer()
        again = fs.fetch(client(server), ["a", "b", "c"], first, lambda c: None)
        calls = [b for _, _, _, b in server.sent if b["method"] == "tools/call"]
        self.assertEqual(calls[0]["params"]["arguments"]["showSlugs"], ["b", "c"])
        self.assertEqual(sorted(again["setlists"]), ["a", "b", "c"])
        self.assertEqual(again["errors"], {})

    def test_the_cache_survives_a_write_and_reads_back(self):
        server = FakeServer()
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "raw.json")
            fs.fetch(client(server), ["a"], fs.read_cache(path), lambda c: fs.write_cache(path, c))
            self.assertEqual(list(fs.read_cache(path)["setlists"]), ["a"])
            self.assertEqual(os.listdir(d), ["raw.json"])

    def test_a_refused_key_stops_the_run(self):
        with self.assertRaises(SystemExit):
            fs.fetch(client(FakeServer(status=401)), ["a"], fs.read_cache("/x"), lambda c: None)

    def test_the_default_cache_is_somewhere_git_never_stages(self):
        self.assertTrue(fs.ignored(os.path.join(fs.PRIVATE_DIR, "setlists-raw.json")))
        self.assertFalse(fs.ignored(os.path.join(export.HERE, "setlists-raw.json")))

    def test_every_archive_show_is_asked_for_once(self):
        slugs = fs.archive_slugs(DB)
        self.assertIn(FRI, slugs)
        self.assertEqual(len(slugs), len(set(slugs)))
        self.assertEqual(len(slugs), rows(DB, "select count(*) from shows")[0][0] - 1)

    def test_the_bare_date_suwannee_row_is_asked_for_by_the_source_slug(self):
        slugs = fs.archive_slugs(DB)
        self.assertNotIn("2025-10-31", slugs)
        self.assertEqual(slugs.count("2025-10-31-suwannee-music-park-live-oak-fl"), 1)

    def test_a_bare_date_maps_only_to_a_single_dated_row(self):
        self.assertEqual(fs.source_slugs(["2001-01-01", "2001-01-01-a-b"]), ["2001-01-01-a-b"])
        self.assertEqual(fs.source_slugs(["2001-01-01"]), ["2001-01-01"])
        both = ["2001-01-01", "2001-01-01-a-b", "2001-01-01-c-d"]
        self.assertEqual(fs.source_slugs(both), both)

    def test_a_refusal_of_a_mapped_bare_date_is_dropped_without_asking_again(self):
        cache = {**fs.read_cache("/nonexistent"), "setlists": {"a-x": {"showSlug": "a-x"}},
                 "errors": {"a": "Not found"}}
        saved, server = [], FakeServer()
        out = fs.fetch(client(server), ["a-x"], cache, saved.append)
        self.assertEqual(out["errors"], {})
        self.assertEqual(saved[-1]["errors"], {})
        self.assertEqual(server.sent, [])


class ReplyStream(unittest.TestCase):
    def test_notifications_before_the_reply_are_skipped(self):
        stream = ('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress",'
                  '"params":{"progress":1}}\n\n'
                  'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n')
        self.assertEqual(fs.rpc_result("tools/call", "text/event-stream", stream), {"ok": True})

    def test_a_stream_with_no_reply_stops_the_run(self):
        stream = 'data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n'
        with self.assertRaises(SystemExit):
            fs.rpc_result("tools/call", "text/event-stream", stream)


class Verify(unittest.TestCase):
    def test_the_fixture_has_the_expected_shape(self):
        self.assertEqual(imp.verify(fixture()), [])

    def test_a_field_that_changes_shape_is_caught(self):
        cache = fixture()
        track = cache["setlists"][FRI]["sets"][0]["tracks"][1]
        for field, value in (("flags", "INVERTED"), ("allTimer", 1), ("duration", "14:05"),
                             ("completes", [{"showSlug": FRI, "set": "S1"}]),
                             ("position", True), ("trackMusicians", [{"name": "x"}])):
            bad = copy.deepcopy(cache)
            bad["setlists"][FRI]["sets"][0]["tracks"][1][field] = value
            self.assertTrue(imp.verify(bad), field)
        bad = copy.deepcopy(cache)
        bad["setlists"][FRI]["sets"][0]["tracks"][1]["flags"] = ["inverted"]
        self.assertTrue(imp.verify(bad))
        self.assertEqual(track["flags"], ["INVERTED", "UNFINISHED"])

    def test_a_misshapen_cache_imports_nothing(self):
        path = archive_copy()
        try:
            bad = fixture()
            bad["setlists"][SAT]["lineup"] = "everyone"
            con = sqlite3.connect(path)
            with self.assertRaises(SystemExit):
                imp.import_cache(con, bad)
            con.close()
            self.assertEqual(rows(path, "select name from sqlite_master where name = 'teases'"), [])
        finally:
            os.remove(path)

    def test_flags_the_source_never_sent_before_are_named(self):
        self.assertEqual(imp.new_flags(fixture()), ["SOMETHING_NEW"])


class Import(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.path = archive_copy()
        cls.before_data = export.build(cls.path)
        cls.before_data["check"].pop("allTimers")
        cls.before_data["check"].pop("sitIns")
        cls.before_flags = [cls.before_data["check"].pop(k) for k in ("flags", "completions")]
        cls.before_marks = cls.before_data.pop("allTimers")
        cls.before_guests = [cls.before_data.pop(k) for k in ("guests", "plays", "sitIns")]
        cls.before_plays = [cls.before_data.pop(k) for k in ("flags", "completions")]
        cls.before_lined = cls.before_data["check"].pop("lineupRuns")
        cls.before_teased = cls.before_data["check"].pop("teases")
        cls.before_teases = [cls.before_data.pop(k) for k in ("teaseKinds", "teased", "teases")]
        cls.before_lineups = [cls.before_data.pop(k)
                              for k in ("players", "instruments", "lineups", "lineupRuns")]
        cls.before_lengths = [cls.before_data["check"].pop("lengths"),
                              cls.before_data.pop("lengths")]
        con = sqlite3.connect(cls.path)
        cls.loaded, cls.unknown, cls.unplaced = imp.import_cache(con, fixture())
        con.close()

    @classmethod
    def tearDownClass(cls):
        os.remove(cls.path)

    def test_known_shows_load_and_others_are_reported(self):
        self.assertEqual(self.loaded, [FRI, SAT])
        self.assertEqual(self.unknown, ["1990-01-01-a-show-not-in-the-archive"])
        self.assertEqual(self.unplaced, [f"{FRI} S2 5 A Song The Archive Does Not Have Here"])

    def test_track_facts_land_on_the_matching_rows(self):
        got = rows(self.path, "select position, all_timer, duration_sec, track_uuid from "
                   "setlist_tracks where show_slug = ? and set_name = 'S1' and "
                   "track_uuid is not null order by position", FRI)
        self.assertEqual(got, [(1, 0, 412, "00000000-0000-4000-8000-000000000001"),
                               (3, 1, 846, "00000000-0000-4000-8000-000000000003"),
                               (6, 0, None, "00000000-0000-4000-8000-000000000006")])

    def test_flags_keep_any_value_and_skip_unplaced_tracks(self):
        got = rows(self.path, "select show_slug, set_name, position, flag from track_flags "
                   "order by 1, 2, 3, 4")
        self.assertEqual(got, [(FRI, "S1", 3, "INVERTED"), (FRI, "S1", 3, "UNFINISHED"),
                               (FRI, "S1", 6, "ENDING_ONLY"), (SAT, "S2", 5, "BEGINNING_ONLY"),
                               (SAT, "S2", 5, "SOMETHING_NEW")])

    def test_completions_keep_targets_the_archive_does_not_hold(self):
        got = rows(self.path, "select * from completions order by show_slug")
        self.assertEqual(got, [(FRI, "S1", 6, FRI, "S1", 3),
                               (SAT, "S2", 5, "1990-01-01-a-show-not-in-the-archive", "S2", 4)])

    def test_lineup_guests_and_sit_ins(self):
        lineup = rows(self.path, "select show_slug, musician, instruments from show_lineup "
                      "order by 1, 2")
        self.assertIn((FRI, "fixture-guitar", "guitar, vocals"), lineup)
        self.assertIn((SAT, "fixture-guitar", "guitar"), lineup)
        sits = rows(self.path, "select * from sit_ins order by musician")
        self.assertEqual(sits, [(FRI, None, None, "fixture-guest-horn", "saxophone"),
                                (FRI, "S1", 3, "fixture-guest-keys", "keyboards")])
        self.assertEqual(rows(self.path, "select name from musicians where slug = "
                              "'fixture-guest-keys'"), [("Fixture Guest Keys",)])

    def test_a_reimport_replaces_rather_than_doubles(self):
        path = archive_copy()
        try:
            con = sqlite3.connect(path)
            imp.import_cache(con, fixture())
            imp.import_cache(con, fixture())
            con.close()
            self.assertEqual(rows(path, "select count(*) from sit_ins"), [(2,)])
            self.assertEqual(rows(path, "select count(*) from track_flags"), [(5,)])
        finally:
            os.remove(path)

    def test_a_reimport_drops_teases_the_source_no_longer_annotates(self):
        path = archive_copy()
        try:
            con = sqlite3.connect(path)
            imp.import_cache(con, fixture())
            con.commit()
            con.close()
            sanitize_archive.sanitize(path)
            fixed = fixture()
            for item in fixed["setlists"].values():
                for s in item["sets"]:
                    for t in s["tracks"]:
                        t["annotations"] = []
            con = sqlite3.connect(path)
            imp.import_cache(con, fixed)
            con.commit()
            con.close()
            sanitize_archive.sanitize(path)
            self.assertEqual(rows(path, "select count(*) from teases"), [(0,)])
        finally:
            os.remove(path)

    def test_the_setlist_columns_it_does_not_own_are_untouched(self):
        self.assertEqual(rows(self.path, "select notes from setlist_tracks where show_slug = ? "
                              "and set_name = 'S2' and position = 5", SAT), [(None,)])

    def test_an_unsanitized_import_cannot_be_built(self):
        with self.assertRaises(SystemExit):
            export.build(self.path)

    def test_sanitize_keeps_parsed_teases_drops_the_text_and_ships_only_the_facts(self):
        path = archive_copy()
        try:
            con = sqlite3.connect(path)
            imp.import_cache(con, fixture())
            con.close()
            sanitize_archive.sanitize(path)
            sanitize_archive.sanitize(path)
            self.assertEqual(rows(path, "select count(*) from setlist_tracks "
                                  "where annotations is not null"), [(0,)])
            got = rows(path, "select show_slug, set_name, position, kind, title, artist, "
                       "song_slug from teases order by show_slug, position, title")
            self.assertEqual(got, [
                (FRI, "S1", 3, "tease", "Basis for a Day", None, "basis-for-a-day"),
                (FRI, "S1", 3, "tease", "Dark Star", "Grateful Dead", None),
                (SAT, "S2", 5, "sample", "Muppet Show", "Fixture Composer", None),
                (SAT, "S2", 5, "tease", "Shem-Rah Boo", None, "shem-rah-boo"),
            ])
            # The import's all-timer marks, sit-ins, flags, completions, lineups and parsed teases
            # are the only things data.json takes from it.
            after = export.build(path)
            marks = rows(path, "select count(*) from setlist_tracks where all_timer = 1")[0][0]
            self.assertEqual(after["check"].pop("allTimers"), marks)
            self.assertEqual(sum(len(r) - 1 for r in after.pop("allTimers")), marks)
            self.assertGreater(marks, 0)
            self.assertEqual(self.before_marks, [])
            self.assertEqual(self.before_guests, [[], [], []])
            self.assertEqual(after["check"].pop("sitIns"), 2)
            guests = [after.pop(k) for k in ("guests", "plays", "sitIns")]
            self.assertEqual(guests[:2], [["Fixture Guest Horn", "Fixture Guest Keys"],
                                          ["keyboards", "saxophone"]])
            # The horn sat in all night, with no track; the keys on one song.
            self.assertEqual(sorted(r[1:3] + [len(r) - 3] for r in guests[2]),
                             [[0, 1, 0], [1, 0, 1]])
            # A flag the page has no word for (SOMETHING_NEW) does not ship: four of the five.
            self.assertEqual(self.before_flags, [0, 0])
            self.assertEqual(self.before_plays, [[], []])
            self.assertEqual([after["check"].pop(k) for k in ("flags", "completions")], [4, 1])
            flags, completions = (after.pop(k) for k in ("flags", "completions"))
            self.assertEqual(len(flags), 2)
            self.assertEqual(sum(bin(n % 64).count("1") for r in flags for n in r[1:]), 4)
            # Only the finish whose two ends are both on exported shows ships.
            self.assertEqual(len(completions), 1)
            # The two fixture nights' lineups: one each, every other night none; before the
            # import, no runs at all.
            self.assertEqual(self.before_lined, 0)
            self.assertEqual(self.before_lineups, [[], [], [], []])
            self.assertEqual(after["check"].pop("lineupRuns"), len(after["lineupRuns"]))
            players, _, lineups, runs = (
                after.pop(k) for k in ("players", "instruments", "lineups", "lineupRuns"))
            self.assertIn("Fixture Guitar", players)
            self.assertEqual(len(lineups), 2)
            self.assertEqual(sum(1 for r in runs if r[1] >= 0), 2)
            # The four teases ship as their parsed facts alone: the song, its artist, the kind and
            # the track. Before the import there were none, and no annotation's own words ship.
            self.assertEqual([self.before_teased, self.before_teases[1:]], [0, [[], []]])
            self.assertEqual(after["check"].pop("teases"), 4)
            kinds, teased, teases = (after.pop(k) for k in ("teaseKinds", "teased", "teases"))
            named = [after["songs"][q][0] if isinstance(q, int) else q for q in teased]
            self.assertEqual(sorted(map(str, named)), sorted(map(str, [
                "Basis for a Day", "Shem-Rah Boo", ["Dark Star", "Grateful Dead"],
                ["Muppet Show", "Fixture Composer"]])))
            self.assertEqual(sorted(kinds[n & 7] for r in teases for n in r[1::2]),
                             ["sample", "tease", "tease", "tease"])
            text = export.serialize({"teased": teased, "teases": teases}).decode("utf-8")
            for words in ("With", "teases.", "vocal", "theme", "announced"):
                self.assertNotIn(words, text)
            # The source's own lengths: none before the import, the three fixture tracks with a
            # duration that land on archive tracks after it, each at its place in the setlist.
            self.assertEqual(self.before_lengths, [0, []])
            durations = rows(
                path, "select count(*) from setlist_tracks where duration_sec is not null")[0][0]
            self.assertEqual(after["check"].pop("lengths"), durations)
            lengths = after.pop("lengths")
            self.assertEqual(sum(1 for r in lengths for x in r[1:] if x), durations)
            self.assertGreater(durations, 0)
            self.assertEqual(export.serialize(after), export.serialize(self.before_data))
        finally:
            os.remove(path)


class TeaseParser(unittest.TestCase):
    def test_quoted_songs_followed_by_a_kind(self):
        cases = {
            "With 'Slipknot!' and 'Disco Bisquick' teases.":
                [("tease", "Slipknot!", None), ("tease", "Disco Bisquick", None)],
            "With ‘Don’t Stop’ (Fleetwood Mac) + ‘Spy’ teases":
                [("tease", "Don’t Stop", "Fleetwood Mac"), ("tease", "Spy", None)],
            "with 'A', 'B', & 'C' teases in intro":
                [("tease", "A", None), ("tease", "B", None), ("tease", "C", None)],
            "with 'Peter Gunn' (Henry Mancini) theme teases":
                [("tease", "Peter Gunn", "Henry Mancini")],
            "with 'Superman' theme (John Williams) tease": [("tease", "Superman", "John Williams")],
            "preceded by 'Plan B' peak fake-out": [("fakeout", "Plan B", None)],
            "'I want to go...' vocals only.": [("lyrics", "I want to go...", None)],
            "with 'We want the dub' chant": [("lyrics", "We want the dub", None)],
            "With 'X' (Y) samples": [("sample", "X", "Y")],
            "with banter over ‘Shem-Rah Boo’ intro": [("intro", "Shem-Rah Boo", None)],
            "With 'Jam On It' tease": [("tease", "Jam On It", None)],
            "With 'Floodlights + ‘Crickets’ teases":
                [("tease", "Floodlights", None), ("tease", "Crickets", None)],
        }
        for text, want in cases.items():
            self.assertEqual(teases.parse(text), want, text)

    def test_quotes_with_no_kind_word_are_not_guessed(self):
        for text in ("This song was announced as 'Patchcord'.", "with Ein Kleine Nachtmusik Jam",
                     "It's either Jam > Mike's Song", "", None,
                     "'A' was the opener and 'B' tease"):
            got = teases.parse(text)
            self.assertNotIn("A", [t for _, t, _ in got], text)
            self.assertLessEqual(len(got), 1, text)

    def test_a_track_list_reads_each_quote_once(self):
        self.assertEqual(teases.parse_all(["With 'A' tease.", "With 'A' tease."]),
                         [("tease", "A", None)])


if __name__ == "__main__":
    unittest.main()
