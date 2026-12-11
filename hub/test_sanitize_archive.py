"""Tests for sanitize_archive.py. Run: python3 -m unittest test_sanitize_archive (from this directory)."""
import os
import shutil
import sqlite3
import tempfile
import unittest

import export
import sanitize_archive

DB = export.DB
LONG_REVIEW = " ".join(["The jam drifts out of the composed section into a long, patient build."] * 12)


def seeded_copy():
    """A copy of the archive with the unshippable text a fresh upstream snapshot would carry."""
    fd, path = tempfile.mkstemp(suffix=".sqlite")
    os.close(fd)
    shutil.copyfile(DB, path)
    con = sqlite3.connect(path)
    con.execute("update songs set lyrics = 'verse one', notes = 'song note' where rowid = (select min(rowid) from songs)")
    con.execute("update shows set notes = 'fan show note' where rowid = (select min(rowid) from shows)")
    con.execute("insert into fetch_log (stage, key, status, detail, ts) values ('show', 'k', 'ok', 'd', 't')")
    con.execute(
        "update setlist_tracks set notes = ? where rowid = (select min(rowid) from setlist_tracks)",
        (LONG_REVIEW,),
    )
    con.commit()
    con.close()
    return path


def count(path, sql, *params):
    con = sqlite3.connect(path)
    n = con.execute(sql, params).fetchone()[0]
    con.close()
    return n


class SanitizeArchiveTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp_path = seeded_copy()
        cls.before = export.build(cls.tmp_path)
        sanitize_archive.sanitize(cls.tmp_path)
        cls.after = export.build(cls.tmp_path)

    @classmethod
    def tearDownClass(cls):
        os.remove(cls.tmp_path)

    def test_seed_is_unsanitized(self):
        path = seeded_copy()
        try:
            self.assertEqual(count(path, "select count(*) from songs where lyrics is not null"), 1)
            self.assertEqual(count(path, "select count(*) from fetch_log"), 1)
            self.assertEqual(count(path, "select count(*) from setlist_tracks where notes = ?", LONG_REVIEW), 1)
        finally:
            os.remove(path)

    def test_export_is_byte_identical(self):
        """Nulling a track's notes must change nothing data.json ships: export.py never reads them."""
        self.assertEqual(export.serialize(self.before), export.serialize(self.after))

    def test_lyrics_are_gone(self):
        self.assertEqual(count(self.tmp_path, "select count(*) from songs where lyrics is not null"), 0)

    def test_unread_notes_columns_are_gone(self):
        """shows.notes and songs.notes: neither is read by export.py, so both are NULLed."""
        shows_left = count(self.tmp_path, "select count(*) from shows where notes is not null")
        songs_left = count(self.tmp_path, "select count(*) from songs where notes is not null")
        self.assertEqual((shows_left, songs_left), (0, 0))

    def test_fetch_log_is_empty(self):
        self.assertEqual(count(self.tmp_path, "select count(*) from fetch_log"), 0)

    def test_review_notes_are_gone(self):
        self.assertEqual(count(self.tmp_path, "select count(*) from setlist_tracks where notes = ?", LONG_REVIEW), 0)
        self.assertEqual(count(self.tmp_path, "select count(*) from setlist_tracks where notes is not null"), 0)

    def test_a_not_counted_date_keeps_one_word_for_why_and_loses_its_note(self):
        path = seeded_copy()
        try:
            con = sqlite3.connect(path)
            con.execute("update shows set notes = '-- CANCELED --<br>Band injury.', status = null "
                        "where slug = '1999-10-16-pi-kappa-alpha-oxford-ms'")
            con.commit()
            con.close()
            sanitize_archive.sanitize(path)
            self.assertEqual(count(path, "select count(*) from shows where slug = ? and status = 'cancelled' "
                                         "and notes is null", "1999-10-16-pi-kappa-alpha-oxford-ms"), 1)
            sanitize_archive.sanitize(path)
            self.assertEqual(count(path, "select count(*) from shows where status = 'cancelled'"), 23)
        finally:
            os.remove(path)

    def test_a_counted_show_never_gets_a_reason(self):
        self.assertEqual(count(self.tmp_path, "select count(*) from shows where count_for_stats = 1 and status is not null"), 0)

    def test_sanitize_is_idempotent(self):
        path = seeded_copy()
        try:
            sanitize_archive.sanitize(path)
            once = export.serialize(export.build(path))
            sanitize_archive.sanitize(path)
            self.assertEqual(export.serialize(export.build(path)), once)
            self.assertEqual(count(path, "select count(*) from setlist_tracks where notes is not null"), 0)
        finally:
            os.remove(path)


class NotAGigReasonTest(unittest.TestCase):
    def test_the_ways_the_archive_writes_cancelled(self):
        for note in ("-- CANCELED --", "--CANCELLED--<br>The band's van broke down.", "Canceled due to weather"):
            self.assertEqual(sanitize_archive.not_a_gig_reason(note, "Newby's"), "cancelled", note)

    def test_a_vip_set(self):
        self.assertEqual(sanitize_archive.not_a_gig_reason("Camp Bisco 16 <br>VIP Set/Soundcheck", "Montage Mountain"), "VIP")

    def test_a_sirius_session_is_radio_though_it_says_in_studio(self):
        self.assertEqual(sanitize_archive.not_a_gig_reason("Special in-studio performance", "Sirius Satellite Studios"), "radio")

    def test_a_session_with_no_note_is_read_from_its_venue(self):
        self.assertEqual(sanitize_archive.not_a_gig_reason(None, "100.1 WDST Radio Woodstock Studio"), "radio")

    def test_a_studio_or_streamed_session(self):
        self.assertEqual(sanitize_archive.not_a_gig_reason("Special In-Studio Performance", "Olympic Studios"), "studio")
        self.assertEqual(sanitize_archive.not_a_gig_reason("Streaming Session (pre-recorded)", "Ardmore Music Hall"), "studio")

    def test_anything_else_gets_no_word_rather_than_a_guess(self):
        self.assertIsNone(sanitize_archive.not_a_gig_reason("Magner and Barber. Open mic night.", "Chris' Jazz Cafe"))


if __name__ == "__main__":
    unittest.main()
