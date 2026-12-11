"""Tests for make_fixture_archive.py: the stand-in archive keeps the real one's shape and builds.

Run: python3 -m unittest test_fixture_archive (from this directory). The schema check compares
against the real archive (export.DB) and is skipped where there is none; the rest needs only
tests/fixture-archive.json.
"""
import json
import os
import sqlite3
import tempfile
import unittest
from unittest import mock

import export
import make_fixture_archive as fixture


def table_shapes(path):
    """{table: [(column, declared type, not null, primary key position)]} of a sqlite file."""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        tables = [r[0] for r in con.execute(
            "select name from sqlite_master where type = 'table' and name != 'sqlite_sequence'")]
        return {t: [(r[1], r[2].lower(), r[3], r[5])
                    for r in con.execute(f"pragma table_info({t})")] for t in tables}
    finally:
        con.close()


class FixtureArchiveTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = cls.tmp.name
        cls.db = fixture.build(cls.dir)
        with mock.patch.object(export, "CACHE", os.path.join(cls.dir, "relisten-cache.json")), \
                mock.patch.object(export, "LMA", os.path.join(cls.dir, "lma-cache.json")), \
                mock.patch.object(export, "GAZETTEER", os.path.join(cls.dir, "gazetteer.json")), \
                mock.patch.object(export, "UPCOMING", os.path.join(cls.dir, "upcoming.json")):
            cls.data = export.build(cls.db)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_it_has_every_table_and_column_the_real_archive_has(self):
        if not os.path.exists(export.DB):
            self.skipTest(f"no real archive at {export.DB}")
        self.assertEqual(table_shapes(self.db), table_shapes(export.DB))

    def test_it_writes_empty_tape_caches_beside_the_archive(self):
        for name, key in (("relisten-cache.json", "shows"), ("lma-cache.json", "items")):
            with open(os.path.join(self.dir, name), encoding="utf-8") as fh:
                self.assertEqual(json.load(fh), {"v": 1, key: []})

    def test_the_export_builds_from_it(self):
        check = self.data["check"]
        self.assertEqual(check["shows"], 114)
        self.assertEqual(check["songs"], 28)
        self.assertEqual(check["completions"], 10)
        self.assertEqual(check["teases"], 8)
        self.assertEqual(self.data["counts"], {"rows": 114, "cancelled": 1, "other": 0})

    def test_every_show_is_at_an_invented_venue(self):
        venues = {v[0] for v in self.data["venues"]}
        self.assertEqual(venues, {v["name"] for v in fixture.read_fixture()["venues"]})

    def test_its_own_gazetteer_places_every_venue_without_archive(self):
        with open(os.path.join(self.dir, "gazetteer.json"), encoding="utf-8") as fh:
            self.assertEqual(json.load(fh)["v"], 1)
        self.assertNotIn(-1, self.data["venuePlace"])

    def test_its_own_announced_dates_reach_the_page_less_the_one_it_played(self):
        self.assertEqual(self.data["upcoming"], [
            ["2099-12-30", "Fixture Hall", "Philadelphia", "PA"],
            ["2099-12-31", "Fixture Hall", "Philadelphia", "PA"]])

    def test_it_spans_1999_to_2024(self):
        years = {s[0][:4] for s in self.data["shows"]}
        self.assertTrue({"1999", "2024"} <= years and len(years) >= 8, sorted(years))

    def test_it_holds_none_of_the_text_the_real_archive_strips(self):
        con = sqlite3.connect(self.db)
        try:
            for sql in ("select count(*) from songs where lyrics is not null or notes is not null",
                        "select count(*) from shows where notes is not null",
                        "select count(*) from setlist_tracks "
                        "where notes is not null or annotations is not null",
                        "select count(*) from fetch_log"):
                self.assertEqual(con.execute(sql).fetchone()[0], 0, sql)
        finally:
            con.close()

    def test_a_fixture_row_with_an_unknown_column_is_refused(self):
        with tempfile.TemporaryDirectory() as d, self.assertRaises(SystemExit):
            fixture.build(d, {"meta": [{"key": "a", "value": "b", "colour": "red"}]})


class NoArchiveTest(unittest.TestCase):
    def test_a_build_with_no_archive_names_the_ways_to_get_one_and_writes_nothing(self):
        with tempfile.TemporaryDirectory() as d:
            missing, out = os.path.join(d, "archive", "db.sqlite"), os.path.join(d, "data.json")
            with self.assertRaises(SystemExit) as stop:
                export.main(["export.py", missing, out])
            self.assertEqual(os.listdir(d), [])
        why = str(stop.exception.code)
        for want in (missing, "npm run build:fixture", "BISCO_ARCHIVE_DIR",
                     "BISCO_DATA_REPO_URL", "BISCO_DATA_REPO_TOKEN"):
            self.assertIn(want, why)


if __name__ == "__main__":
    unittest.main()
