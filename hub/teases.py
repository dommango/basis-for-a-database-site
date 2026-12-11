"""Read teases, samples and other quoted songs out of a track's annotation text.

An annotation is fan-written free text ("With 'Dark Star' (Grateful Dead) tease."), so it never
ships. What ships is only what this pulls out of it: the quoted title, the artist in brackets
after it if any, and the word that says what kind of quote it was. A quoted title with no such
word straight after it ("This song was announced as 'Patchcord'") is skipped, not guessed at.
"""
import re

OPEN = "'‘\"“"
CLOSE = "'’\"”"
# A title runs to the next closing quote, but an apostrophe between two letters (Don't, Don’t)
# belongs to the title rather than ending it.
TITLE = rf"(?<!\w)[{OPEN}](?P<title>(?:\w[{CLOSE}]\w|[^{CLOSE}])+?)[{CLOSE}](?!\w)"
ARTIST = r"(?:\s*\((?P<artist>[^()]+)\))?"
QUOTED = re.compile(TITLE + r"(?:\s+theme)?" + ARTIST)
JOIN = re.compile(r"\s*(?:,\s*(?:and\b|&)?|&|\+|\band\b|\bplus\b)?\s*", re.I)
# "vocal tease", "peak fake-out": a word saying which part was quoted, then the kind itself.
KIND = re.compile(
    r"\s*(?:theme\s+)?(?:(?:vocal|ending|peak|guitar|bass|keys|keyboard|drum|synth)\s+)?"
    r"(?P<word>teases?|teased|samples?|sampled|jams?|fake[\s-]?outs?|intros?|"
    r"lyrics?|vocals?|quotes?|quoted|chants?)\b", re.I)
# Two titles run together when a note opens one with a straight quote and closes it with a curly
# one: "'Floodlights + ‘Crickets’ tease" reads as one title, "Floodlights + ‘Crickets".
GLUED = re.compile(rf"\s*(?:\+|&|,|\band\b)\s*[{OPEN}]")
KINDS = {"tease": "tease", "sample": "sample", "jam": "jam", "fake": "fakeout",
         "intro": "intro", "lyric": "lyrics", "vocal": "lyrics", "quote": "lyrics",
         "chant": "lyrics"}


def kind_of(word):
    word = word.lower()
    return next(kind for stem, kind in KINDS.items() if word.startswith(stem))


def split_glued(title):
    """A title read with another glued on after an opening quote, as the titles it holds."""
    return [t.strip() for t in GLUED.split(title) if t.strip()]


def parse(annotation):
    """[(kind, title, artist or None)] for every quoted song a kind word follows."""
    found, waiting, end = [], [], 0
    for m in QUOTED.finditer(annotation or ""):
        if waiting and not JOIN.fullmatch(annotation[end:m.start()]):
            waiting = []
        waiting.append((m.group("title").strip(), (m.group("artist") or "").strip() or None))
        end = m.end()
        after = KIND.match(annotation, end)
        if after:
            found += [(kind_of(after.group("word")), title, a)
                      for t, a in waiting for title in split_glued(t)]
            waiting = []
    return found


def parse_all(annotations):
    """Every quote in a track's annotation list, in order, once each."""
    out = []
    for text in annotations or []:
        out += [q for q in parse(text) if q not in out]
    return out
