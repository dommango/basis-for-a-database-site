"""Look up coordinates for the archive's cities, once, and write archive/gazetteer.json.

Usage: python3 -I fetch_gazetteer.py [db.sqlite] [out.json]
       BISCO_GEONAMES_DIR=/some/dir  reuse country dumps already on disk instead of fetching

This is the only part of the project that goes to the network for places, and it is run by hand
and its output committed, the way fetch_relisten.py is: the export and the page read the
committed file and geocode nothing. The source is the GeoNames country dumps, CC BY 4.0 — see
DATA-LICENSE for the attribution.

Only the countries the archive's venues sit in are fetched. A venue in the United States or
Canada is searched inside its own state or province, so two towns of the same name in different
states cannot be confused. A venue the archive records with no state at all is searched across
the countries abroad, where the bigger town wins. A place no name can match is pinned to one
GeoNames id in gazetteer.PLACE_ALIASES and written under the archive's own spelling.
"""
import io
import json
import os
import sqlite3
import sys
import time
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402  (needs HERE on the path first)
import gazetteer  # noqa: E402

DUMP = "https://download.geonames.org/export/dump/{}.zip"
ABROAD = "abroad"
CANADA = "CA"
# The states and provinces the archive uses as a venue's state; anything else is searched abroad.
STATES = {"AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN",
          "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH",
          "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT",
          "VT", "VA", "WA", "WV", "WI", "WY"}
PROVINCES = {"AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"}
# The countries the archive's venues outside the United States and Canada sit in.
ABROAD_COUNTRIES = ("MX", "DO", "JM", "NL", "IS", "GB", "JP", "DE", "DK", "SE")
FIELDS = 19  # columns in a GeoNames dump row


def wanted(db_path):
    """The distinct (city, state) pairs the archive's shows are at, with the scope to search."""
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    pairs = set()
    for city, state in con.execute("select distinct venue_city, venue_state from shows"):
        city, state = (city or "").strip(), (state or "").strip()
        if city:
            pairs.add((city, state))
    con.close()
    return sorted(pairs)


def scope_of(state):
    """The bucket a venue's state is searched in.

    A US state code is its own bucket, because GeoNames files US places under the same codes.
    Canada is one bucket: GeoNames numbers its provinces instead of lettering them, and the
    archive's Canadian cities are the two largest in the country, so a province adds nothing.
    """
    if state in STATES:
        return state
    return CANADA if state in PROVINCES else ABROAD


def countries(pairs):
    """The country dumps needed, in download order: the big ones last."""
    scopes = {scope_of(state) for _city, state in pairs}
    need = [c for c in ABROAD_COUNTRIES if ABROAD in scopes]
    if CANADA in scopes:
        need.append(CANADA)
    if scopes - {ABROAD, CANADA}:
        need.append("US")
    return need


def download(code, cache):
    """The bytes of one country dump, from the cache directory if it is already there."""
    if cache:
        path = os.path.join(cache, f"{code}.zip")
        if os.path.exists(path):
            with open(path, "rb") as fh:
                return fh.read()
    url = DUMP.format(code)
    print(f"fetching {url}")
    with urllib.request.urlopen(url, timeout=120) as res:  # noqa: S310 (fixed https host)
        body = res.read()
    time.sleep(1)  # one request a second: GeoNames asks for it
    return body


def rows(code, body, keep):
    """Populated places from one dump, as gazetteer.collect rows, limited to scopes we search."""
    with zipfile.ZipFile(io.BytesIO(body)) as zf, zf.open(f"{code}.txt") as fh:
        for line in io.TextIOWrapper(fh, encoding="utf-8"):
            f = line.rstrip("\n").split("\t")
            if len(f) < FIELDS or f[6] != "P":
                continue
            scope = f[10] if code == "US" else CANADA if code == CANADA else ABROAD
            if scope not in keep:
                continue
            yield {"name": f[1], "ascii": f[2], "alternates": f[3].split(",") if f[3] else [],
                   "scope": scope, "lon": float(f[5]), "lat": float(f[4]), "population": f[14],
                   "country": code}


def pinned(body, code, ids):
    """The rows of one dump whose GeoNames id is pinned in gazetteer.PLACE_ALIASES, as
    {id: (lon, lat, name)}. Any feature class counts: a pin may name a reservation, not a town."""
    found = {}
    with zipfile.ZipFile(io.BytesIO(body)) as zf, zf.open(f"{code}.txt") as fh:
        for line in io.TextIOWrapper(fh, encoding="utf-8"):
            f = line.split("\t", 6)
            if len(f) > 5 and f[0].isdigit() and int(f[0]) in ids:
                found[int(f[0])] = (float(f[5]), float(f[4]), f[1])
    return found


def place(city, state, index, pins):
    """One archive pair's (lon, lat, matched name, how), or None: a pin first, then the name."""
    alias = gazetteer.PLACE_ALIASES.get((city, state))
    if alias:
        held = pins.get(alias[0])
        if held is None:
            raise SystemExit(
                f"GeoNames id {alias[0]} pinned for {city}, {state} is in none of the dumps")
        return (*held, f"pinned {alias[0]}")
    scope = scope_of(state)
    return gazetteer.find(city, scope, index, fuzzy=scope != ABROAD)


def resolve(pairs, index, pins):
    """Place every pair we can: (places, unplaced)."""
    places, unplaced = [], []
    for city, state in pairs:
        found = place(city, state, index, pins)
        if found is None:
            unplaced.append([city, state])
            continue
        lon, lat, name, how = found
        places.append([city, state, round(lon, 4), round(lat, 4), name, how])
    return places, unplaced


def main(argv):
    db = argv[1] if len(argv) > 1 else export.DB
    out = argv[2] if len(argv) > 2 else os.path.join(HERE, "..", "archive", "gazetteer.json")
    cache = os.environ.get("BISCO_GEONAMES_DIR", "")
    pairs = wanted(db)
    keep = {scope_of(state) for _city, state in pairs}
    ids = {pin for pin, _why in gazetteer.PLACE_ALIASES.values()}
    index, pins = {}, {}
    for code in countries(pairs):
        body = download(code, cache)
        index.update(gazetteer.collect(rows(code, body, keep)))
        pins.update(pinned(body, code, ids))
        print(f"{code:4s} index now {len(index):,d} names")
    places, unplaced = resolve(pairs, index, pins)
    source = "GeoNames country dumps (https://download.geonames.org/export/dump/), CC BY 4.0"
    doc = {"v": 1, "source": source,
           "fetched": time.strftime("%Y-%m-%d", time.gmtime()),
           "places": sorted(places), "unplaced": sorted(unplaced)}
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=0)
        fh.write("\n")
    near = [p for p in places if p[5].startswith("near")]
    print(f"{len(places):,d} placed ({len(near)} by similarity), {len(unplaced)} unplaced -> {out}")
    for city, state, _lon, _lat, name, how in near:
        print(f"  near  {city}, {state} -> {name} ({how})")
    for city, state, _lon, _lat, name, how in places:
        if how.startswith("pinned"):
            print(f"  pin   {city}, {state} -> {name} ({how})")
    for city, state in unplaced:
        print(f"  none  {city}, {state}")


if __name__ == "__main__":
    main(sys.argv)
