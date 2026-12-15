"""Tests for upcoming.py, fetch_upcoming.py, the export's upcoming list and fetch_relisten --since.

Run: python3 -m unittest test_upcoming (from this directory). Offline: the feed is
tests/seated-fixture.json, a hand-built reply in the Seated feed's shape with invented dates.
"""
import json
import os
import tempfile
import unittest

import export
import fetch_relisten
import fetch_upcoming
import upcoming

FEED = os.path.join(export.HERE, "tests", "seated-fixture.json")
ARDMORE = ["2026-12-14", "2026-12-14", "The Ardmore Music Hall", "Ardmore", "PA"]
VILAR = ["2027-01-06", "2027-01-06", "Vilar Performing Arts Center", "Beaver Creek", "CO"]


def feed():
    with open(FEED, encoding="utf-8") as fh:
        return fetch_upcoming.parse(json.load(fh))


class Parse(unittest.TestCase):
    def test_each_dated_event_is_read_and_sorted(self):
        got = feed()
        self.assertEqual([e[0] for e in got], ["2026-12-14", "2026-12-15", "2027-01-06",
                                               "2027-08-01"])
        self.assertEqual(got[0], ARDMORE)

    def test_a_missing_end_date_is_the_start_and_a_place_abroad_is_all_city(self):
        got = {e[0]: e for e in feed()}
        self.assertEqual(got["2027-01-06"], VILAR)
        self.assertEqual(got["2027-08-01"][1:], ["2027-08-03", "Fixture Festival Grounds",
                                                 "Reykjavik", ""])

    def test_the_contact_rides_in_the_user_agent(self):
        self.assertIn("github.com/dommango/basis-for-a-database-site", fetch_upcoming.UA)


class Played(unittest.TestCase):
    def test_a_show_on_the_date_in_the_same_city_flips_the_date(self):
        shows = [("2026-12-14", "Ardmore Music Hall", "Ardmore", "PA")]
        self.assertTrue(upcoming.played(ARDMORE, shows))

    def test_another_city_or_date_does_not(self):
        self.assertFalse(upcoming.played(ARDMORE, [("2026-12-14", "Elsewhere", "Bethel", "PA")]))
        self.assertFalse(upcoming.played(ARDMORE, [("2026-12-15", "Ardmore Music Hall",
                                                    "Ardmore", "PA")]))

    def test_the_venue_settles_a_place_the_two_spell_differently(self):
        shows = [("2027-01-06", "Vilar Performing Arts Center", "Avon", "CO")]
        self.assertTrue(upcoming.played(VILAR, shows))

    def test_a_festival_matches_any_day_it_covers(self):
        fest = ["2027-08-01", "2027-08-03", "Fixture Festival Grounds", "Reykjavik", ""]
        self.assertTrue(upcoming.played(fest, [("2027-08-02", "Stage B", "Reykjavik", "")]))

    def test_the_export_ships_only_unplayed_dates(self):
        shows = [("2026-12-14", "Ardmore Music Hall", "Ardmore", "PA")]
        self.assertEqual(upcoming.unplayed([VILAR, ARDMORE], shows),
                         [["2027-01-06", "Vilar Performing Arts Center", "Beaver Creek", "CO"]])


class Update(unittest.TestCase):
    TODAY = "2026-12-20"

    def test_a_played_date_waits_for_its_setlist_then_leaves(self):
        events, _ = fetch_upcoming.update([ARDMORE], [VILAR], [], self.TODAY)
        self.assertEqual(events, [ARDMORE, VILAR])
        shows = [("2026-12-14", "Ardmore Music Hall", "Ardmore", "PA")]
        events, _ = fetch_upcoming.update([ARDMORE, VILAR], [VILAR], shows, self.TODAY)
        self.assertEqual(events, [VILAR])

    def test_a_future_date_that_leaves_the_feed_is_named(self):
        events, vanished = fetch_upcoming.update([ARDMORE, VILAR], [], [], self.TODAY)
        self.assertEqual((events, vanished), ([ARDMORE], [VILAR]))

    def test_a_date_on_the_feed_is_kept_once(self):
        events, vanished = fetch_upcoming.update([VILAR], [VILAR], [], self.TODAY)
        self.assertEqual((events, vanished), ([VILAR], []))

    def test_the_file_is_one_date_per_line_and_reads_back(self):
        fd, path = tempfile.mkstemp(suffix=".json")
        os.close(fd)
        try:
            fetch_upcoming.write(path, [ARDMORE, VILAR])
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
            self.assertIn('\n["2026-12-14", "2026-12-14", "The Ardmore Music Hall", "Ardmore", '
                          '"PA"],\n', text)
            self.assertEqual(upcoming.read(path), [ARDMORE, VILAR])
            self.assertEqual(upcoming.read(path + ".missing"), [])
        finally:
            os.remove(path)


class Export(unittest.TestCase):
    def test_the_export_reads_the_file_offline_and_drops_played_dates(self):
        fd, path = tempfile.mkstemp(suffix=".json")
        os.close(fd)
        played = ["2026-10-31", "2026-10-31", "The Palladium", "Worcester", "MA"]
        ahead = ["2099-01-01", "2099-01-01", "The Ardmore Music Hall", "Ardmore", "PA"]
        held = export.UPCOMING
        try:
            fetch_upcoming.write(path, [played, ahead])
            export.UPCOMING = path
            data = export.build(os.path.join(export.HERE, "..", "archive", "db.sqlite"))
            self.assertEqual(data["upcoming"], [["2099-01-01", "The Ardmore Music Hall",
                                                 "Ardmore", "PA"]])
            export.UPCOMING = path + ".missing"
            self.assertEqual(export.build(os.path.join(export.HERE, "..", "archive",
                                                       "db.sqlite"))["upcoming"], [])
        finally:
            export.UPCOMING = held
            os.remove(path)


class RelistenSince(unittest.TestCase):
    def test_since_reads_its_date_and_keeps_the_defaults(self):
        since, db, out = fetch_relisten.args(["x", "--since", "2026-10-10"])
        self.assertEqual(since, "2026-10-10")
        self.assertTrue(db.endswith("db.sqlite") and out.endswith("relisten-cache.json"))
        self.assertEqual(fetch_relisten.args(["x", "a.sqlite", "c.json"]), (None, "a.sqlite",
                                                                            "c.json"))
        with self.assertRaises(SystemExit):
            fetch_relisten.args(["x", "--since", "last week"])

    def test_nights_before_since_are_kept_and_later_ones_replaced(self):
        held = [["2026-09-01", ["old"]], ["2026-10-20", ["stale"]], ["2026-10-31", ["gone"]]]
        fetched = [["2026-10-20", ["fresh"]], ["2026-11-02", ["new"]]]
        self.assertEqual(fetch_relisten.merge(held, fetched, "2026-10-10"),
                         [["2026-09-01", ["old"]], ["2026-10-20", ["fresh"]],
                          ["2026-11-02", ["new"]]])


if __name__ == "__main__":
    unittest.main()
