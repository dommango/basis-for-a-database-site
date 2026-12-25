"""Tests for tease_names.py. Run: python3 -m unittest test_tease_names (from this directory)."""
import unittest

import tease_names


class Fold(unittest.TestCase):
    def test_spellings_of_one_title_fold_together(self):
        for spellings in (["Shem Rah Boo", "Shem-Rah Boo"], ["Great Abyss", "The Great Abyss"],
                          ["Don’t Stop ‘Til You Get Enough", "Don't Stop till You Get Enough"],
                          ["Fresh Prince Of Bel Air", "The Fresh Prince of Bel-Air"],
                          ["Pat & Dex", "Pat and Dex"], ["Part Time Lover", "Part-Time Lover"],
                          ["Piano Concerto #21 - Andante", "Piano Concerto #21 Andante"],
                          ["Strobelights & Martini’s", "Strobelights and Martinis"],
                          ["And The Ladies…", "And the Ladies…."]):
            self.assertEqual(len({tease_names.fold(s) for s in spellings}), 1, spellings)

    def test_different_titles_stay_apart(self):
        self.assertNotEqual(tease_names.fold("The Other One"), tease_names.fold("Other"))
        self.assertEqual(tease_names.fold("The"), "the")


class Names(unittest.TestCase):
    SLUGS = {"shem rah boo": "shem-rah-boo", "funky town": "funky-town"}

    def test_a_spelling_names_the_archive_song_by_fold_or_alias(self):
        self.assertEqual(tease_names.song_of("Shem Rah Boo", self.SLUGS), "shem-rah-boo")
        self.assertEqual(tease_names.song_of("Funkytown", self.SLUGS), "funky-town")
        self.assertEqual(tease_names.song_of("Basis", self.SLUGS), "basis-for-a-day")
        self.assertEqual(tease_names.song_of("Astronaut ‘SITA", self.SLUGS), "astronaut")
        self.assertIsNone(tease_names.song_of("Dark Star", self.SLUGS))

    def test_other_artists_spellings_share_one_key(self):
        self.assertEqual(tease_names.other_key("Odd Couple Theme"),
                         tease_names.other_key("Odd Couple"))
        self.assertEqual(tease_names.other_key("History of the Disco Biscuits 2.0"),
                         tease_names.other_key("History of the Disco Biscuits pt.2"))
        self.assertEqual(tease_names.other_key("Happy New Year Biscuits are coming home"),
                         tease_names.other_key("Biscuits are Coming Home"))

    def test_the_bands_own_segments_are_credited_to_the_band(self):
        for title in ("Tractorbeam (Eden)", "History of the Disco Biscuits pt. 2",
                      "History of the Disco Biscuits 2.0"):
            self.assertEqual(tease_names.artist(None, title), tease_names.BAND, title)
        slugs = {"tractorbeam jam": "tractorbeam-jam"}
        self.assertIsNone(tease_names.song_of("Tractorbeam (Eden)", slugs))
        self.assertIsNone(tease_names.artist(None, "Larry"))

    def test_a_misspelt_artist_reads_right_and_others_pass_through(self):
        self.assertEqual(tease_names.artist("Gratedul Dead"), "Grateful Dead")
        self.assertEqual(tease_names.artist("Phish"), "Phish")
        self.assertIsNone(tease_names.artist(None))


if __name__ == "__main__":
    unittest.main()
