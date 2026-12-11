"""Tape facts from the Live Music Archive: what kind of tape each one is, and who taped it.

fetch_lma.py caches each tape's date, identifier, taper, source and lineage. Here a tape's
source (the mic or board chain), and failing that its identifier, decide its kind:

- matrix: the board mixed with audience mics ("Matrix (SBD + AKG C1000)", "SBD + Schoeps");
- soundboard: a chain that starts at the board or a broadcast ("SBD > DAT", "DSBD",
  "Digital Soundboard", "PreFM", "FM"). Mics placed by the board ("Audience, at soundboard",
  "DPA 4022 (behind SBD)", "hypers @sbd") are taper spots, not sources;
- audience: any other named source;
- unknown: no source at all.

Taper names are kept as archive.org has them, less the placeholders ("Unknown", "???").
Spellings that differ only in case, spaces or punctuation ("BRIAN PORTER", "NickColovos")
count as one taper, shown in the spelling used most.
"""
import collections
import re

SOUNDBOARD, AUDIENCE, MATRIX = 1, 2, 4

MATRIX_TEXT = re.compile(r"\b(?:matrix|mtx)\b", re.IGNORECASE)
BOARD_ANYWHERE = re.compile(r"\b(?:d?sbd|sound ?board|board)\b", re.IGNORECASE)
# The board has to lead the chain: "SBD > DAT", "Digital Soundboard", "(Pre-FM) DSBD". Mics
# placed by the board ("Schoeps (DIN, behind SBD) > ...", "hypers @sbd") are audience tapes.
NOTES = re.compile(r"\([^)]*\)|\[[^\]]*\]|\{[^}]*\}")
FIRST_LINK = re.compile(r"\s*(?:-+>|>|<)\s*")
# A tape spliced from two sources labels each set: "set I: FM > ... set II: Schoeps > ...",
# "Set 1 is an unknown Audience source. Set 2 is a D-SBD source."
SET_LABEL = re.compile(
    r"(?<![a-z])set\s*(?:[ivx]+|\d+)(?:\+\w+)?\s*(?::|-(?!>)|\bis\b(?:\s+an?\b)?)\s*",
    re.IGNORECASE)
# Free text before the chain: "PLAN C APPROVED / Digital SBD".
PREFIX = re.compile(r"^.*\s/\s")
BOARD_LEAD = re.compile(
    r"^\W*(?:source\s*\d*:\s*)?(?:(?:digital|analog|mono|dat|fm|d-)\s*)?"
    r"(?:d?sbd|sound ?board|board|pre-?fm|fm)\b",
    re.IGNORECASE)
PLACEHOLDER = re.compile(r"^(?:unknown(?: taper)?|\?+|n/?a|none|various)?$", re.IGNORECASE)
KEY = re.compile(r"[^a-z0-9]+")


def kind(source, identifier=""):
    """SOUNDBOARD, AUDIENCE, MATRIX, or 0 when archive.org names no source; a tape whose sets
    come from different sources ORs the kind of each set.

    A first link that adds the board to mics ("SBD + Schoeps", "Neumann + SBD mix") is a matrix.
    So is a tape called a matrix that names the board. Tapers also call a mix of several audience
    mics a matrix ("AUD matrix", "Schoeps MK 4V + MK 41V ... matrix"): with no board, that is an
    audience tape.
    """
    either = f"{source} {identifier}"
    if MATRIX_TEXT.search(either) and BOARD_ANYWHERE.search(either):
        return MATRIX
    if not source:
        return SOUNDBOARD if re.search(r"\bsbd\b", identifier, re.IGNORECASE) else 0
    out = 0
    for chain in SET_LABEL.split(NOTES.sub(" ", source)):
        if chain.strip():
            out |= chain_kind(chain)
    return out


def chain_kind(chain):
    first = PREFIX.sub("", FIRST_LINK.split(chain, maxsplit=1)[0])
    parts = [bool(BOARD_LEAD.match(p)) for p in first.split("+") if p.strip()]
    if any(parts):
        return SOUNDBOARD if all(parts) else MATRIX
    return AUDIENCE


def taper_key(name):
    return KEY.sub("", name.lower())


def facts(items):
    """({date: (kinds, [taper keys])}, {taper key: shown name}) from the cache's items.

    kinds ORs the kind of every tape of the date; the taper keys keep the order tapes appear.
    """
    by_date = collections.defaultdict(lambda: [0, []])
    spellings = collections.defaultdict(collections.Counter)
    for date, identifier, taper, source, _lineage in items:
        held = by_date[date]
        held[0] |= kind(source, identifier)
        if PLACEHOLDER.match(taper):
            continue
        key = taper_key(taper)
        spellings[key][taper] += 1
        if key not in held[1]:
            held[1].append(key)
    names = {key: max(c.items(), key=lambda kv: (kv[1], kv[0]))[0] for key, c in spellings.items()}
    return {date: (k, keys) for date, (k, keys) in by_date.items()}, names


def taper_index(key_lists, names):
    """The tapers credited in key_lists, most-credited first, and {key: index} into that list."""
    dates = collections.Counter(key for keys in key_lists for key in keys)
    order = sorted(dates, key=lambda key: (-dates[key], names[key].lower()))
    return [names[key] for key in order], {key: i for i, key in enumerate(order)}
