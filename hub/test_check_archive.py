"""Tests for check_archive.py: the archive's internal-consistency checks and their allowlist.

Run: python3 -m unittest test_check_archive (from this directory). Offline: each test builds a
tiny invented archive with add_shows.py's schema. npm test runs the check itself on the
archive the build reads (test:archive).
"""
import contextlib
import io
import json
import os
import sqlite3
import tempfile
import unittest

import add_shows
import check_archive
import import_setlists

TODAY = "2026-12-10"


def archive(sql=""):
    """A clean two-show archive, then `sql` to break it."""
    fd, path = tempfile.mkstemp(suffix=".sqlite")
    os.close(fd)
    os.remove(path)
    add_shows.create(path, "test")
    con = sqlite3.connect(path)
    import_setlists.ensure_schema(con)
    con.executescript("""
        alter table shows add column status text;
        insert into venues (slug, name) values ('hall', 'Hall');
        insert into songs (slug, title) values
            ('basis', 'Basis for a Day'), ('helicopters', 'Helicopters');
        insert into shows (slug, date, venue_slug, count_for_stats) values
            ('2001-01-01-hall', '2001-01-01', 'hall', 1),
            ('2001-01-02-hall', '2001-01-02', 'hall', 1);
        insert into setlist_tracks (show_slug, set_name, position, song_title, segue) values
            ('2001-01-01-hall', 'S1', 1, 'Basis for a Day', '>'),
            ('2001-01-01-hall', 'S1', 2, 'Helicopters', null),
            ('2001-01-02-hall', 'S1', 1, 'Helicopters', null);
    """ + sql)
    con.commit()
    con.close()
    return path


def failures(path, allowlist=None):
    strict, allowed = check_archive.find(path, TODAY)
    return check_archive.judge(strict, allowed, allowlist or {})


class Strict(unittest.TestCase):
    def test_a_clean_archive_passes(self):
        self.assertEqual(failures(archive()), {"failures": {}, "unneeded": {}})

    def test_each_broken_join_is_named(self):
        broken = {
            "track-song": "insert into setlist_tracks values ('2001-01-02-hall', 'S1', 2, "
                          "'Svenghali', null, null, null, null, null, null);",
            "track-show": "insert into setlist_tracks values ('1999-09-09-gone', 'S1', 1, "
                          "'Helicopters', null, null, null, null, null, null);",
            "show-venue": "update shows set venue_slug = 'nowhere' where slug = '2001-01-02-hall';",
            "set-positions": "update setlist_tracks set position = 3 "
                             "where show_slug = '2001-01-01-hall' and position = 2;",
            "completion-target": "insert into completions values ('2001-01-02-hall', 'S1', 1, "
                                 "'2001-01-01-hall', 'S2', 9);",
            "future-setlist": "update shows set date = '2027-01-01' "
                              "where slug = '2001-01-02-hall';",
        }
        for name, sql in broken.items():
            with self.subTest(name):
                found = failures(archive(sql))["failures"]
                self.assertEqual(list(found), [name])
                self.assertEqual(len(found[name]), 1)

    def test_a_null_key_in_the_joined_table_hides_no_broken_join(self):
        nulls = ("insert into songs (slug, title) values ('untitled', null);"
                 "insert into venues (slug, name) values (null, 'Nameless');"
                 "insert into shows (slug, date, venue_slug, count_for_stats) "
                 "values (null, '2001-01-03', 'hall', 1);")
        broken = ("insert into setlist_tracks values ('1999-09-09-gone', 'S1', 1, "
                  "'Svenghali', null, null, null, null, null, null);"
                  "update shows set venue_slug = 'nowhere' where slug = '2001-01-02-hall';")
        found = failures(archive(nulls + broken))["failures"]
        self.assertEqual(found["track-song"], ["1999-09-09-gone S1 1 Svenghali"])
        self.assertEqual(found["track-show"], ["1999-09-09-gone S1 1"])
        self.assertEqual(found["show-venue"], ["2001-01-02-hall nowhere"])

    def test_a_completion_of_a_track_the_archive_holds_is_fine(self):
        sql = ("insert into completions values ('2001-01-02-hall', 'S1', 1, "
               "'2001-01-01-hall', 'S1', 2);")
        self.assertEqual(failures(archive(sql))["failures"], {})


class Allowed(unittest.TestCase):
    SQL = """
        insert into shows (slug, date, venue_slug, count_for_stats, status) values
            ('2001-01-02-late', '2001-01-02', 'hall', 0, null),
            ('2001-01-03-hall', '2001-01-03', 'hall', 0, 'cancelled');
        update setlist_tracks set segue = '' where show_slug = '2001-01-02-hall';
    """

    def test_every_case_fails_until_it_is_allowlisted(self):
        found = failures(archive(self.SQL))["failures"]
        self.assertEqual(found, {"uncounted-no-reason": ["2001-01-02-late"],
                                 "shared-date": ["2001-01-02"],
                                 "no-setlist": ["2001-01-02-late", "2001-01-03-hall"],
                                 "empty-segue": ["2001-01-02-hall"]})

    def test_only_a_new_case_fails_and_a_fixed_one_is_only_noted(self):
        allow = {"no-setlist": {"2001-01-02-late", "1997-07-19-fixed-upstream"},
                 "shared-date": {"2001-01-02"}, "empty-segue": {"2001-01-02-hall"},
                 "uncounted-no-reason": {"2001-01-02-late"}}
        path = archive(self.SQL + "insert into shows (slug, date, venue_slug, count_for_stats) "
                                  "values ('2001-01-04-new', '2001-01-04', 'hall', 1);")
        result = failures(path, allow)
        self.assertEqual(result["failures"], {"no-setlist": ["2001-01-03-hall",
                                                             "2001-01-04-new"]})
        self.assertEqual(result["unneeded"], {"no-setlist": ["1997-07-19-fixed-upstream"]})

    def test_accept_writes_an_allowlist_that_then_passes(self):
        path = archive(self.SQL)
        allowlist = path + ".allow.json"
        with contextlib.redirect_stdout(io.StringIO()):
            check_archive.main(["check_archive.py", "--accept", path, allowlist])
        with open(allowlist, encoding="utf-8") as fh:
            text = fh.read()
        self.assertIn('"no-setlist":[\n"2001-01-02-late",\n"2001-01-03-hall"\n]', text)
        self.assertEqual(json.loads(text)["shared-date"], ["2001-01-02"])
        self.assertEqual(check_archive.check(path, allowlist, TODAY)["failures"], {})

    def test_a_strict_failure_cannot_be_accepted(self):
        path = archive("update shows set venue_slug = null where slug = '2001-01-01-hall';")
        with self.assertRaises(SystemExit), contextlib.redirect_stdout(io.StringIO()):
            check_archive.main(["check_archive.py", "--accept", path, path + ".allow.json"])

    def test_an_archive_without_the_later_columns_skips_those_checks(self):
        fd, path = tempfile.mkstemp(suffix=".sqlite")
        os.close(fd)
        os.remove(path)
        add_shows.create(path, "test")
        strict, allowed = check_archive.find(path, TODAY)
        self.assertNotIn("uncounted-no-reason", allowed)
        self.assertNotIn("completion-target", strict)


if __name__ == "__main__":
    unittest.main()
