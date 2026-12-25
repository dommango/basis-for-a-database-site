"""Name each teased song once, however the source's notes spell it.

The notes are fan-written, so one song turns up under several spellings (Shem Rah Boo beside the
archive's Shem-Rah Boo, Funkytown beside Funky Town). fold() reads two spellings that differ
only in case, punctuation, "&" for "and", a leading "The" or "til" for "till" as one; the alias
maps below join the spellings fold() cannot. Applied at export only: the archive keeps the
source's spelling.
"""
import re

QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', "…": "..."})


def fold(title):
    """A title's spelling folded away: lower case, no punctuation, no leading "the", "till"."""
    text = title.translate(QUOTES).casefold().replace("&", " and ")
    text = re.sub(r"(?<=\w)'(?=\w)", "", text)
    words = re.sub(r"[^\w]+", " ", text).split()
    words = ["till" if w == "til" else w for w in words]
    return " ".join(words[1:] if words[:1] == ["the"] and len(words) > 1 else words)


# Spellings of the archive's own songs that fold() leaves apart, as folded spelling: song slug.
SONG_ALIASES = {
    "tourists rocketship": "tourists-rocket-ship",
    "svengali": "svenghali",
    "i saw ya dancin": "i-saw-ya-dancing",
    "spacebirdmatincall": "spacebirdmatingcall",
    "basis": "basis-for-a-day",
    "ladies": "and-the-ladies-were-the-rest-of-the-night",
    "and the ladies": "and-the-ladies-were-the-rest-of-the-night",
    "ladies were the rest of the night": "and-the-ladies-were-the-rest-of-the-night",
    "astronaut sita": "astronaut",
    "berstein and chasnoff": "bernstein-and-chasnoff",
    "little shimmy in conga line": "little-shimmy-in-a-conga-line",
    "funkytown": "funky-town",
    "dance of sugarplum fairies": "dance-of-the-sugar-plum-fairies",
    "dance of the sugarplum fairies": "dance-of-the-sugar-plum-fairies",
    "norweigan wood": "norwegian-wood",
    "peter gunn": "peter-gunn-theme",
}

# Spellings of another artist's song that fold() leaves apart, as folded spelling: the folded
# spelling of the same song that the others join.
OTHER_ALIASES = {
    "history of the disco biscuits 2 0": "history of the disco biscuits pt 2",
    "odd couple theme": "odd couple",
    "muppets theme": "muppet show",
    "mario kart 64": "mario kart",
    "dmt": "divine moments of truth",
    "mind left body jam": "mind left body",
    # The source names one jam both ways: on New Year's Eve 2010, with the countdown folded in.
    "happy new year biscuits are coming home": "biscuits are coming home",
}

# Artist names the source misspells, as the page shows them instead.
ARTIST_FIXES = {"Gratedul Dead": "Grateful Dead"}

# The band's own segments the archive keeps no song for, as other_key spellings. They ship
# credited to the band, so the page files them with the band's songs, not as "artist not named".
# Tractorbeam (Eden) stays apart from the archive's Tractorbeam Jam.
BAND = "The Disco Biscuits"
BAND_SEGMENTS = {"tractorbeam eden", "history of the disco biscuits pt 2"}


def song_of(title, slugs):
    """The archive song a teased title names, if any. slugs: folded archive title -> song slug."""
    key = fold(title)
    return SONG_ALIASES.get(key) or slugs.get(key)


def other_key(title):
    """The one key every spelling of another artist's song shares."""
    key = fold(title)
    return OTHER_ALIASES.get(key, key)


def artist(name, title=""):
    """An artist name as the page shows it: the band's, for one of its own segments."""
    if other_key(title) in BAND_SEGMENTS:
        return BAND
    return ARTIST_FIXES.get(name, name) if name else name

