"""Line relisten.net recordings up with the archive's setlists.

relisten's track titles do not line up one to one with the archive's. They carry segue
arrows, parenthesised notes, taper fillers (banter, tuning, crowd noise) and the odd
misspelling, and a song played in two chunks can appear as two tracks. So titles are
normalized and the two sequences are aligned in set order: fillers, splits and extra
tracks fall out as gaps in the alignment instead of dragging the rest of the setlist
out of step. A pair that is still too far apart to be the same song stays unmatched,
and that archive track gets no length. Two cases cannot be told apart from the titles, so
they get none either: a song the archive lists on consecutive rows, and every track of a
night whose recording has a track that names several songs in one title. That recording is
still the night's tape; only the lengths are withheld.
"""
import difflib
import re

ANNOTATION = re.compile(r"\s*(?:-+>|<+|>|\[[^\]]*\]|\([^)]*\))\s*")
NOTE = re.compile(r"\[[^\]]*\]|\([^)]*\)")
MERGE = re.compile(r"\S\s*(?:-+>|<+|>)\s*[a-z0-9]", re.IGNORECASE)
NON_WORD = re.compile(r"[^a-z0-9 ]+")
SPACES = re.compile(r"\s+")
FLOOR = 0.6       # the least title similarity that may count as the same song
GAP = -0.45       # the cost of leaving a track unpaired
MISMATCH = -0.6   # the cost of pairing two titles that are not the same song

_ratios = {}


def normalize(title):
    """A title cut back to the words the two sources agree on."""
    text = title.lower().replace("&", " and ")
    text = ANNOTATION.sub(" ", text)
    text = NON_WORD.sub(" ", text)
    return SPACES.sub(" ", text).strip()


def merged(title):
    """True for a track named for several songs: a segue arrow with another title after it.

    A trailing arrow ("Triumph ->") or one inside a note ("Reactor (4/11 > end)") is not one.
    """
    return bool(MERGE.search(NOTE.sub(" ", title)))


def similarity(a, b):
    """How alike two normalized titles are, 0 to 1. Memoized: titles repeat across recordings."""
    if a == b:
        return 1.0
    key = (a, b) if a < b else (b, a)
    if key not in _ratios:
        _ratios[key] = difflib.SequenceMatcher(None, a, b).ratio()
    return _ratios[key]


def align(left, right):
    """Pair two title sequences in order, skipping what does not match (Needleman-Wunsch).

    Returns the index pairs, in order. Only pairs at or above FLOOR are returned, so a
    forced alignment that holds the sequences in step still reports the odd song as
    unmatched rather than giving it a neighbour's length.
    """
    n, m = len(left), len(right)
    score = [[0.0] * (m + 1) for _ in range(n + 1)]
    back = [[0] * (m + 1) for _ in range(n + 1)]  # 0 pair, 1 skip left, 2 skip right
    for i in range(1, n + 1):
        score[i][0], back[i][0] = score[i - 1][0] + GAP, 1
    for j in range(1, m + 1):
        score[0][j], back[0][j] = score[0][j - 1] + GAP, 2
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            r = similarity(left[i - 1], right[j - 1])
            # A tie prefers the pair, then skipping the left track, so the walk back is stable.
            best, tag = max((score[i - 1][j - 1] + (r if r >= FLOOR else MISMATCH), 0),
                            (score[i - 1][j] + GAP, -1), (score[i][j - 1] + GAP, -2))
            score[i][j], back[i][j] = best, -tag
    pairs = []
    i, j = n, m
    while i > 0 and j > 0:
        move = back[i][j]
        if move == 0:
            if similarity(left[i - 1], right[j - 1]) >= FLOOR:
                pairs.append((i - 1, j - 1))
            i, j = i - 1, j - 1
        elif move == 1:
            i -= 1
        else:
            j -= 1
    pairs.reverse()
    return pairs


def collapse(tracks):
    """Merge neighbouring tracks the normalizer cannot tell apart, adding their lengths.

    A song the band played in two chunks (Spaga (end), then Spaga (beg)) is one row in the
    archive, so the whole time it ran belongs on that row.
    """
    out = []
    for title, duration in tracks:
        key = normalize(title)
        if out and out[-1][0] == key:
            out[-1] = (key, out[-1][1] + (duration or 0))
        else:
            out.append((key, duration or 0))
    return out


def durations(titles, tracks):
    """One length in seconds per archive track, in setlist order; 0 where nothing matched.

    A song the archive lists on consecutive rows gets none on either row: the tape's files
    for it could belong to either, and two of them added together belong to neither.
    """
    keys = [normalize(t) for t in titles]
    tape = collapse(tracks)
    out = [0] * len(titles)
    for i, j in align(keys, [key for key, _ in tape]):
        out[i] = tape[j][1]
    for i, key in enumerate(keys):
        if (i and keys[i - 1] == key) or (i + 1 < len(keys) and keys[i + 1] == key):
            out[i] = 0
    return out


def assign(setlists, sources):
    """Give each show on one date the recording that fits its setlist best.

    A date with two shows gets two different recordings when relisten holds two, because
    the early and the late set are separate tapes. Candidates are taken best first, and
    neither a show nor a recording is used twice. Returns {show key: (source, durations)}.
    The night's tape is the recording that matches most of the setlist; a recording with a track
    that names several songs carries no lengths, so between recordings that match equally the one
    that does carry some is taken first. Coverage comes before lengths because a tape that matches
    one song of fifteen is the wrong tape however many lengths it can bake: 2008-06-05 has a
    filename-titled recording whose only recognisable track is Cyclone beside one that matches ten
    tracks under merged titles, and the merged one is the night's tape.
    """
    candidates = []
    for key, titles in setlists:
        for source in sources:
            secs = durations(titles, source["tracks"])
            matched = sum(1 for s in secs if s)
            if not matched:
                continue
            if any(merged(title) for title, _d in source["tracks"]):
                secs = [0] * len(secs)
            baked = sum(1 for s in secs if s)
            candidates.append((-matched, -baked, -(source["rating"] or 0), source["id"], key, secs))
    candidates.sort()
    taken_shows, taken_sources, out = set(), set(), {}
    for _matched, _baked, _rating, source_id, key, secs in candidates:
        if key in taken_shows or source_id in taken_sources:
            continue
        taken_shows.add(key)
        taken_sources.add(source_id)
        out[key] = (next(s for s in sources if s["id"] == source_id), secs)
    return out


def tapes_by_show(setlists, sources, taken):
    """Share a date's recordings out among its shows: {show key: [source, ...]}.

    A date with one show keeps every recording relisten files under it. On a double date a
    recording assign() took (taken: {show key: source}) stays with its show; every other one goes
    to the show whose setlist it matches most tracks of, the first show on a tie, and one that
    matches neither is left out, since it cannot be told which night it is.
    """
    if len(setlists) == 1:
        return {setlists[0][0]: list(sources)}
    out = {key: [] for key, _titles in setlists}
    owner = {source["id"]: key for key, source in taken.items()}
    for source in sources:
        if source["id"] in owner:
            out[owner[source["id"]]].append(source)
            continue
        hits = [(sum(1 for s in durations(titles, source["tracks"]) if s), -k, key)
                for k, (key, titles) in enumerate(setlists)]
        matched, _k, key = max(hits)
        if matched:
            out[key].append(source)
    return out
