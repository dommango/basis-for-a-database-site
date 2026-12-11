"""Tests for lma.py and fetch_lma.py's address scrub. Run: python3 -m unittest test_lma"""
import os
import unittest

import export
import fetch_lma
import lma


class KindTest(unittest.TestCase):
    def test_board_led_chains_are_soundboards(self):
        for source in ("SBD > DAT @ 44.1", "DSBD", "Digital Soundboard", "Dat Soundboard",
                       "Sound Board>Analog Cassette>DAT", "PreFM -> DAT", "FM Recording",
                       "FMSBD>D8", "SBD (most likely) > Sony PCM R500 > DAT",
                       "Source: FM Internet Broadcast > Net Transport > WAV"):
            self.assertEqual(lma.kind(source), lma.SOUNDBOARD, source)

    def test_mics_placed_by_the_board_are_audience(self):
        for source in ("Audience, at soundboard, 90 feet from stage, Oktava MK-012",
                       "DPA 4022 (NOS/DFC at SBD)-> V3-> MT2496 (24/48)",
                       "Telefunken m62 (hypers @sbd) > MixPre6 II > WAV (32/48)",
                       "(center, behind sbd) Samson c02 > M-Audio Pre",
                       "B&K 4022s > Lunatec V2 > Apogee AD-1000 (48 KHz) > D(m) - Front of Board",
                       "Schoeps mk6>cmc6>sonosax sx-m2 (Omni's Split 11' @ SBD)"):
            self.assertEqual(lma.kind(source), lma.AUDIENCE, source)

    def test_board_and_mics_together_are_a_matrix(self):
        for source in ("Matrix (SBD + AKG C1000->Samson Mixpad 4->D8)", "Neumann Km184 + SBD",
                       "SBD + Schoeps cmc6/mk4> Lunatec V2 > 744T", "DSBD + On Stage mics"):
            self.assertEqual(lma.kind(source), lma.MATRIX, source)

    def test_an_audience_matrix_is_audience(self):
        self.assertEqual(lma.kind("AUD matrix"), lma.AUDIENCE)
        self.assertEqual(lma.kind("Schoeps MK 4V + MK 41V -> KCY", "db2024.mk4v.matrix.bean"),
                         lma.AUDIENCE)

    def test_free_text_before_the_chain_is_skipped(self):
        self.assertEqual(lma.kind("PLAN C APPROVED / Digital SBD (@48khz)"), lma.SOUNDBOARD)
        self.assertEqual(lma.kind("PLAN C APPROVED / AKG 480ck61>Lunatec V2>DAP1 / RM"),
                         lma.AUDIENCE)

    def test_sets_from_different_sources_or_their_kinds(self):
        both = lma.SOUNDBOARD | lma.AUDIENCE
        self.assertEqual(
            lma.kind("Set 1 is an unknown Audience source. Set 2 is a D-SBD source."), both)
        self.assertEqual(
            lma.kind("set I: FM>Sony SBM-1>Sony PCM-M1set II: Schoeps CCM4V>Lunatec V2"), both)
        self.assertEqual(
            lma.kind("Set I: AKG C3000S > DA-P1; Set II+e: Schoeps cmc64v > DA-P1"), lma.AUDIENCE)
        self.assertEqual(
            lma.kind("AKG480 > Lunatec V2 (set1: 25 gain; set2: 20 gain) > DA-P1"), lma.AUDIENCE)

    def test_no_source_falls_back_to_the_identifier(self):
        self.assertEqual(lma.kind("", "db1998-07-25.sbd.flac16"), lma.SOUNDBOARD)
        self.assertEqual(lma.kind("", "db2009-07-16"), 0)


class FactsTest(unittest.TestCase):
    ITEMS = [
        ["1998-01-29", "a.dsbd", "Mark Regopoulos", "DSBD > Sony D8", ""],
        ["1998-01-29", "b.sbd", "Jonathan Lesser", "SBD > Sony D5", ""],
        ["1998-01-29", "c.aud", "MARK REGOPOULOS", "Schoeps > D8", ""],
        ["2001-01-01", "d", "Unknown", "AKG 460 > D8", ""],
        ["2001-01-02", "e", "???", "", ""],
        ["2001-01-03", "f", "Mark Regopoulos", "", ""],
    ]

    def test_kinds_or_together_and_spellings_merge(self):
        by_date, names = lma.facts(self.ITEMS)
        kinds, keys = by_date["1998-01-29"]
        self.assertEqual(kinds, lma.SOUNDBOARD | lma.AUDIENCE)
        self.assertEqual([names[k] for k in keys], ["Mark Regopoulos", "Jonathan Lesser"])
        self.assertEqual(by_date["2001-01-01"], (lma.AUDIENCE, []))
        self.assertEqual(by_date["2001-01-02"], (0, []))

    def test_taper_index_ranks_by_dates_credited(self):
        by_date, names = lma.facts(self.ITEMS)
        tapers, at = lma.taper_index((keys for _k, keys in by_date.values()), names)
        self.assertEqual(tapers, ["Mark Regopoulos", "Jonathan Lesser"])
        self.assertEqual(at[lma.taper_key("Jonathan Lesser")], 1)

    def test_facts_ride_on_the_audio_rows_of_their_date(self):
        facts = lma.facts(self.ITEMS)
        rows = [[0, 11, [], 2, 9], [1, 12, [], 1, 0], [2, 13, [], 1, 0]]
        out, tapers = export.tape_facts(rows, ["1998-01-29", "1998-01-29", "1999-09-09"], facts)
        # Both are credited on the two rows of the double date: the tie goes by name.
        self.assertEqual(tapers, ["Jonathan Lesser", "Mark Regopoulos"])
        self.assertEqual(out[0], [0, 11, [], 2, 9, 3, 1, 0])
        self.assertEqual(out[1][5:], [3, 1, 0])
        self.assertEqual(out[2], rows[2])


class ScrubTest(unittest.TestCase):
    def test_addresses_are_cut_and_names_kept(self):
        cases = {
            "Pat Fixture (pat.fixture@example.invalid)": "Pat Fixture",
            "Pat Fixture (pat.fixture at example.org)": "Pat Fixture",
            "Bean ~ {no.such.taper@example.invalid}": "Bean",
            "Sam Sample (sam.sample.fixture -AT- gmail.com)": "Sam Sample",
            "Todd (fixture.todd at gmail)": "Todd",
            "fixturetaperATgmailDOTcom": "",
            "Kim Example": "Kim Example",
            "SBD > DAT @ 44.1": "SBD > DAT @ 44.1",
            "Audience, at soundboard": "Audience, at soundboard",
        }
        for raw, want in cases.items():
            self.assertEqual(fetch_lma.scrub(raw), want, raw)

    def test_trim_keeps_dated_tapes_in_order(self):
        docs = [{"identifier": "b", "date": "1999-01-02T00:00:00Z", "taper": ["A", "B"]},
                {"identifier": "a", "date": "1999-01-01T00:00:00Z", "source": "SBD"},
                {"identifier": "c"}]
        self.assertEqual(fetch_lma.trim(docs), [["1999-01-01", "a", "", "SBD", ""],
                                               ["1999-01-02", "b", "A; B", "", ""]])


class CacheTest(unittest.TestCase):
    def test_committed_cache_has_no_addresses(self):
        if not os.path.exists(export.LMA):
            self.skipTest(f"no Live Music Archive cache at {export.LMA}")
        with open(export.LMA, encoding="utf-8") as fh:
            text = fh.read()
        self.assertNotRegex(text, r"[\w.+-]+@[\w-]+\.(?:com|net|org|edu)\b")


if __name__ == "__main__":
    unittest.main()
