"""Tests for gazetteer.py. Run: python3 -m unittest test_gazetteer (from this directory)."""
import io
import json
import os
import tempfile
import unittest
import zipfile

import fetch_gazetteer
import gazetteer

ROWS = [
    {"name": "Laramie", "ascii": "Laramie", "alternates": ["Laramie City"], "scope": "WY",
     "lon": -105.5911, "lat": 41.3114, "population": 32711},
    {"name": "New York City", "ascii": "New York City", "alternates": ["New York", "NYC"], "scope": "NY",
     "lon": -74.006, "lat": 40.7143, "population": 8804190},
    {"name": "New York Mills", "ascii": "New York Mills", "alternates": [], "scope": "NY",
     "lon": -75.2918, "lat": 43.1026, "population": 3327},
    {"name": "Saint Simons Island", "ascii": "Saint Simons Island", "alternates": [], "scope": "GA",
     "lon": -81.3665, "lat": 31.1519, "population": 12743},
    {"name": "Springfield", "ascii": "Springfield", "alternates": [], "scope": "MA",
     "lon": -72.5898, "lat": 42.1015, "population": 153606},
    {"name": "Springfield", "ascii": "Springfield", "alternates": [], "scope": "IL",
     "lon": -89.6437, "lat": 39.8017, "population": 116250},
    {"name": "Springfield", "ascii": "Springfield", "alternates": [], "scope": "MA",
     "lon": -72.4, "lat": 42.2, "population": 400},
    {"name": "Malmö", "ascii": "Malmo", "alternates": ["Malmoe"], "scope": "abroad",
     "lon": 13.0007, "lat": 55.6059, "population": 301706},
    {"name": "Neba", "ascii": "Neba", "alternates": [], "scope": "abroad",
     "lon": 137.6, "lat": 35.3, "population": 1900},
]
INDEX = gazetteer.collect(ROWS)


class FoldTest(unittest.TestCase):
    def test_strips_accents_punctuation_and_case(self):
        self.assertEqual(gazetteer.fold("Malmö"), "malmo")
        self.assertEqual(gazetteer.fold("Murrel's Inlet"), "murrel s inlet")
        self.assertEqual(gazetteer.fold("  Santa   Cruz "), "santa cruz")

    def test_reads_the_abbreviations_the_archive_writes(self):
        self.assertEqual(gazetteer.fold("St. Simon's Island"), "saint simon s island")
        self.assertEqual(gazetteer.fold("Ft. Lauderdale"), "fort lauderdale")
        self.assertEqual(gazetteer.fold("Mt. Snow"), "mount snow")

    def test_a_name_with_no_letters_folds_to_nothing(self):
        self.assertEqual(gazetteer.fold("--"), "")


class FindTest(unittest.TestCase):
    def test_an_exact_name_wins(self):
        self.assertEqual(gazetteer.find("Laramie", "WY", INDEX)[3], "name")

    def test_an_alternate_name_is_found_and_marked_as_one(self):
        lon, lat, name, how = gazetteer.find("New York", "NY", INDEX)
        self.assertEqual((name, how), ("New York City", "alias"))
        self.assertAlmostEqual(lon, -74.006)
        self.assertAlmostEqual(lat, 40.7143)

    def test_a_misspelling_is_matched_inside_its_own_state(self):
        lon, _lat, name, how = gazetteer.find("Larmie", "WY", INDEX)
        self.assertEqual(name, "Laramie")
        self.assertTrue(how.startswith("near"))
        self.assertAlmostEqual(lon, -105.5911)

    def test_the_same_name_in_another_state_is_never_borrowed(self):
        self.assertIsNone(gazetteer.find("Laramie", "CA", INDEX))
        self.assertAlmostEqual(gazetteer.find("Springfield", "IL", INDEX)[0], -89.6437)

    def test_the_bigger_town_wins_a_shared_name(self):
        self.assertAlmostEqual(gazetteer.find("Springfield", "MA", INDEX)[1], 42.1015)

    def test_a_name_too_far_off_is_left_unplaced(self):
        self.assertIsNone(gazetteer.find("Nowhere", "WY", INDEX))

    def test_abroad_takes_exact_names_only(self):
        self.assertEqual(gazetteer.find("Malmö", "abroad", INDEX, fuzzy=False)[2], "Malmö")
        self.assertIsNone(gazetteer.find("Naeba", "abroad", INDEX, fuzzy=False))

    def test_an_empty_city_is_unplaced(self):
        self.assertIsNone(gazetteer.find("", "WY", INDEX))


class ScopeTest(unittest.TestCase):
    def test_states_provinces_and_everywhere_else(self):
        self.assertEqual(fetch_gazetteer.scope_of("PA"), "PA")
        self.assertEqual(fetch_gazetteer.scope_of("ON"), fetch_gazetteer.CANADA)
        self.assertEqual(fetch_gazetteer.scope_of("Baja California Sur"), fetch_gazetteer.ABROAD)
        self.assertEqual(fetch_gazetteer.scope_of(""), fetch_gazetteer.ABROAD)

    def test_only_the_dumps_the_archive_needs_are_fetched(self):
        self.assertEqual(fetch_gazetteer.countries([("Philadelphia", "PA")]), ["US"])
        self.assertIn(fetch_gazetteer.CANADA, fetch_gazetteer.countries([("Toronto", "ON")]))
        self.assertNotIn("US", fetch_gazetteer.countries([("Toronto", "ON")]))


class PinTest(unittest.TestCase):
    PINS = {4944903: (-70.0995, 41.2835, "Nantucket"), 1848015: (138.8133, 36.938, "Yuzawa")}

    def test_a_pinned_place_beats_the_name_match(self):
        """The archive files Nantucket under RI; the pin puts it on the island, under the archive's spelling."""
        self.assertEqual(fetch_gazetteer.place("Nantucket", "RI", INDEX, self.PINS),
                         (-70.0995, 41.2835, "Nantucket", "pinned 4944903"))

    def test_a_pin_is_an_id_not_a_name(self):
        """Naeba is pinned to Yuzawa in Niigata, not the bigger Yuzawa a name search would pick."""
        self.assertEqual(fetch_gazetteer.place("Naeba", "", INDEX, self.PINS)[3], "pinned 1848015")

    def test_an_unpinned_place_still_goes_by_name(self):
        self.assertEqual(fetch_gazetteer.place("Larmie", "WY", INDEX, self.PINS)[2], "Laramie")

    def test_a_pin_missing_from_every_dump_stops_the_fetch(self):
        with self.assertRaises(SystemExit):
            fetch_gazetteer.place("Albuquerque", "MN", INDEX, self.PINS)

    def test_pins_are_read_from_any_feature_class(self):
        line = "\t".join(["4147702", "Big Cypress Reservation", "", "", "26.29426", "-80.96903", "A"] + [""] * 12)
        body = io.BytesIO()
        with zipfile.ZipFile(body, "w") as zf:
            zf.writestr("US.txt", line + "\n")
        self.assertEqual(fetch_gazetteer.pinned(body.getvalue(), "US", {4147702}),
                         {4147702: (-80.96903, 26.29426, "Big Cypress Reservation")})


class PlaceIndexTest(unittest.TestCase):
    VENUES = [["Tower Theater", "Upper Darby", "PA"], ["The Fillmore", "Upper Darby", "PA"],
              ["Red Rocks", "Morrison", "CO"], ["The Open Seas", "The Open Seas", "FL"]]
    PLACES = {("Upper Darby", "PA"): (-75.2591, 39.9568), ("Morrison", "CO"): (-105.1908, 39.6536)}

    def test_venues_in_one_city_share_a_point(self):
        points, index = gazetteer.place_ix(self.VENUES, self.PLACES)
        self.assertEqual(points, [-7526, 3996, -10519, 3965])
        self.assertEqual(index, [0, 0, 1, -1])

    def test_a_city_with_no_coordinates_is_marked_rather_than_guessed(self):
        _points, index = gazetteer.place_ix(self.VENUES, {})
        self.assertEqual(index, [-1, -1, -1, -1])


class ReadTest(unittest.TestCase):
    def write(self, doc):
        path = os.path.join(self.dir.name, "gazetteer.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(doc, fh)
        return path

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)

    def test_reads_a_version_1_file(self):
        path = self.write({"v": 1, "places": [["Boulder", "CO", -105.2705, 40.015, "Boulder", "name"]]})
        self.assertEqual(gazetteer.read(path), {("Boulder", "CO"): (-105.2705, 40.015)})

    def test_refuses_a_version_it_does_not_know(self):
        path = self.write({"v": 2, "places": []})
        with self.assertRaises(ValueError):
            gazetteer.read(path)


if __name__ == "__main__":
    unittest.main()
