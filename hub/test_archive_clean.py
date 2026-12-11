"""The archive file itself stays sanitized: what sanitize_archive.py strips is not in it.

Run: python3 -m unittest test_archive_clean (from this directory). Reads the archive the build
reads (export.DB: the committed ../archive/db.sqlite unless $BISCO_ARCHIVE_DIR or $BISCO_DB
names another), not a copy seeded by the test. The export ships none of this text, so a leak
here would never show on the page; it would show in the archive file, wherever that is kept.
"""
import sqlite3
import unittest

import export

DB = export.DB


def count(con, sql):
    return con.execute(sql).fetchone()[0]


class ArchiveCleanTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

    @classmethod
    def tearDownClass(cls):
        cls.con.close()

    def test_no_song_lyrics(self):
        self.assertEqual(count(self.con, "select count(*) from songs where lyrics is not null"), 0)

    def test_no_song_notes(self):
        self.assertEqual(count(self.con, "select count(*) from songs where notes is not null"), 0)

    def test_no_show_notes(self):
        self.assertEqual(count(self.con, "select count(*) from shows where notes is not null"), 0)

    def test_no_track_annotations(self):
        self.assertEqual(count(self.con, "select count(*) from setlist_tracks "
                                         "where annotations is not null"), 0)

    def test_no_fetch_log(self):
        self.assertEqual(count(self.con, "select count(*) from fetch_log"), 0)

    def test_no_free_pages_holding_removed_text(self):
        self.assertEqual(count(self.con, "pragma freelist_count"), 0)

    def test_no_track_notes(self):
        self.assertEqual(count(self.con, "select count(*) from setlist_tracks "
                                         "where notes is not null"), 0)


if __name__ == "__main__":
    unittest.main()
