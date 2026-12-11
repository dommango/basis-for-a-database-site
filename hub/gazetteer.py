"""Turn the archive's city and state names into coordinates, offline.

The archive gives a venue a name, a city and a state, and nothing else: no coordinates, and no
country. `archive/gazetteer.json` holds one resolved place per city and state the archive uses,
looked up once by fetch_relisten.py's sibling fetch_gazetteer.py and committed, so the export and
the page never geocode anything at run time.

Names are matched after folding (accents stripped, punctuation dropped, "St." read as "Saint"),
first against a place's own name, then its asciiname, then the alternate names GeoNames records.
A city the archive misspells ("Larmie, WY") is matched by similarity within its own state only,
and only at or above FLOOR, the same contract relisten.py's title alignment uses. A city that
still has no place is left unplaced: the map leaves it off and the page counts it, because a
venue in the wrong town is worse than a venue the reader is told about.
"""
import difflib
import json
import unicodedata

FLOOR = 0.86  # the least name similarity that may stand in for a misspelled city
# Words the two sources write differently. The archive abbreviates; GeoNames spells it out.
WORDS = {"st": "saint", "ste": "saint", "ft": "fort", "mt": "mount", "mtn": "mountain"}

# Archive places no name match can find, each pinned to one GeoNames place by its id. The archive
# keeps its own spelling: fetch_gazetteer.py writes the pinned coordinates under the archive's
# (city, state), the same way export.py's PHANTOM_SHOWS fixes a row without touching the archive.
# The pin is an id, not a name, because a name can be wrong twice: there are two Yuzawas in Japan.
# Places with no town at all ("The Open Seas", "Unknown") stay unplaced on purpose.
PLACE_ALIASES = {
    ("Carretera Uvero Alto", ""): (3494242, "Punta Cana: the road the Breathless resort is on"),
    ("Nantucket", "RI"): (4944903, "Nantucket, MA: the archive files the island under RI"),
    ("Albuquerque", "MN"): (5454711, "Albuquerque, NM: the archive files the city under MN"),
    ("Martha's Vineyard", "MA"):
        (4935645, "Edgartown, the island's county seat: the archive names only the island"),
    ("Naeba", ""): (1848015, "Yuzawa, Niigata, the town Naeba and Fuji Rock are in"),
    ("Big Cypress", "FL"): (4147702, "Big Cypress Seminole Indian Reservation"),
}


def fold(name):
    """A place name cut back to the words two sources can agree on."""
    text = unicodedata.normalize("NFKD", name)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.lower().replace("&", " and ")
    text = "".join(c if c.isalnum() else " " for c in text)
    return " ".join(WORDS.get(word, word) for word in text.split())


def read(path):
    """The committed gazetteer, as {(city, state): (lon, lat)}."""
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    if doc.get("v") != 1:
        raise ValueError(f"{path} is version {doc.get('v')}, not the expected 1")
    return {(city, state): (lon, lat) for city, state, lon, lat, *_rest in doc["places"]}


def place_ix(venues, places):
    """Coordinates for data.json: the distinct points, and one index per venue.

    Returns (points, index) where points is a flat list of hundredths of a degree, two per
    point (longitude then latitude), and index[v] is the point a venue sits on, or -1 for a
    venue whose city could not be placed. Venues in one city share a point: a map of a
    continent cannot tell two rooms in Philadelphia apart, and repeating the pair costs bytes.
    """
    points, seen, index = [], {}, []
    for _name, city, state in venues:
        found = places.get((city, state))
        if found is None:
            index.append(-1)
            continue
        key = (round(found[0] * 100), round(found[1] * 100))
        if key not in seen:
            seen[key] = len(points) // 2
            points += [key[0], key[1]]
        index.append(seen[key])
    return points, index


def collect(rows):
    """Index place rows by (scope, folded name), keeping the best row for each.

    A row is a dict with name, ascii, alternates, scope, lon, lat and population. The scope is
    whatever bucket the caller searches in: a US or Canadian state code, or one bucket for the
    places abroad, where the archive records no state at all. A place's own name beats an
    alternate name, and within either, the bigger town wins: a venue's city is the one people
    have heard of, not the hamlet that shares its name.
    """
    index = {}
    for row in rows:
        for rank, names in ((0, (row["name"], row["ascii"])), (1, row["alternates"])):
            for name in names:
                key = (row["scope"], fold(name))
                if not key[1]:
                    continue
                entry = (rank, -int(row["population"] or 0), row["lon"], row["lat"], row["name"])
                held = index.get(key)
                if held is None or entry[:2] < held[:2]:
                    index[key] = entry
    return index


def find(city, scope, index, fuzzy=True):
    """Place one city inside one scope: (lon, lat, matched name, how) or None.

    With fuzzy off, only an exact folded name counts. The caller turns it off for a scope too
    wide for a near miss to mean anything: a state narrows the field to one state's towns, but
    the places abroad are a whole continent's worth of names, where something is always nearly
    spelled the same and almost none of it is the venue.
    """
    key = fold(city)
    if not key:
        return None
    held = index.get((scope, key))
    if held:
        return (held[2], held[3], held[4], "name" if held[0] == 0 else "alias")
    if not fuzzy:
        return None
    near = [(difflib.SequenceMatcher(None, key, name).ratio(), name)
            for (s, name) in index if s == scope]
    ratio, name = max(near, default=(0.0, ""))
    if ratio < FLOOR:
        return None
    held = index[(scope, name)]
    return (held[2], held[3], held[4], f"near {ratio:.2f}")
