"""Fetch the Live Music Archive's tape facts for the band into a cache the export reads.

Usage: python3 -I fetch_lma.py [cache.json]
Default: export.LMA, the file export.py reads ($BISCO_LMA, or lma-cache.json in
$BISCO_ARCHIVE_DIR or ../archive).

One request to archive.org's advancedsearch for the DiscoBiscuits collection: each tape's
date, identifier, taper, source (the mic or board chain) and lineage (the transfer chain).
Taper descriptions and reviews are fans' own writing, so they are left on archive.org. Email
addresses that some tapers put beside their name are cut before anything is written.

export.py never goes to the network: it reads the cache this writes, so the export and the
tests run offline. Re-run this when the archive snapshot moves on, and commit the result.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

COLLECTION = "DiscoBiscuits"
API = "https://archive.org/advancedsearch.php"
FIELDS = ("identifier", "date", "taper", "source", "lineage")
ROWS = 10_000
UA = os.environ.get(
    "LMA_UA", "the-long-segue-hub/1.0 (tape facts for a static Disco Biscuits archive page; "
    "+https://github.com/dommango/basis-for-a-database-site)")
TRIES = 3
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402  (needs HERE on the path first)

# An address beside a name, bracketed or not: "x@y.com", "x at y.org", "x -AT- gmail.com",
# "x at gmail", "xATgmailDOTcom".
EMAIL = re.compile(
    r"\s*[\(\[\{<]?\s*[\w.+-]+(?:@[\w-]+(?:\.[\w-]+)+"
    r"|\s*(?:\(at\)|-at-|\bat\b)\s*(?:(?:gmail|yahoo|hotmail|aol)\b(?:\.com)?"
    r"|[\w-]+\s*(?:\.|dot)\s*(?:com|net|org|edu)\b))\s*[\)\]\}>]?",
    re.IGNORECASE)
SPELT_EMAIL = re.compile(r"\S*AT\w+DOT(?:com|net|org)\S*")
SPACES = re.compile(r"\s+")


def text(value):
    """One string from a field archive.org may send as a string, a list or nothing."""
    if isinstance(value, list):
        value = "; ".join(str(v) for v in value if v)
    return SPACES.sub(" ", str(value or "")).strip()


def scrub(value):
    """The field with any email address taken out."""
    out = SPELT_EMAIL.sub("", EMAIL.sub("", text(value)))
    return SPACES.sub(" ", out).strip(" -~,;")


def query_url():
    params = [("q", f"collection:{COLLECTION}"), *(("fl[]", f) for f in FIELDS),
              ("sort[]", "date asc"), ("rows", str(ROWS)), ("page", "1"), ("output", "json")]
    return f"{API}?{urllib.parse.urlencode(params)}"


def get(url):
    """One polite GET; raises after TRIES failures."""
    for attempt in range(1, TRIES + 1):
        try:
            headers = {"User-Agent": UA, "Accept": "application/json"}
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers),
                                        timeout=120) as response:
                return json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            if attempt == TRIES:
                raise SystemExit(f"{url}: {err}") from err
            time.sleep(3 * attempt)
    return None


def trim(docs):
    """[date, identifier, taper, source, lineage] per tape, sorted, addresses removed."""
    items = []
    for doc in docs:
        date = text(doc.get("date"))[:10]
        if len(date) == 10 and doc.get("identifier"):
            items.append([date, text(doc["identifier"]), scrub(doc.get("taper")),
                          scrub(doc.get("source")), scrub(doc.get("lineage"))])
    return sorted(items)


def serialize(cache):
    """One tape per line, so the diff of a refetch reads as a list of changed tapes."""
    head = {k: v for k, v in cache.items() if k != "items"}
    body = ",\n".join(json.dumps(i, separators=(",", ":"), ensure_ascii=False)
                      for i in cache["items"])
    parts = [f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False)}" for k, v in head.items()]
    parts.append('"items":[\n' + body + "\n]")
    return ("{\n" + ",\n".join(parts) + "\n}\n").encode("utf-8")


def main(argv):
    out = argv[1] if len(argv) > 1 else export.LMA
    doc = get(query_url()) or {}
    response = doc.get("response") or {}
    docs = response.get("docs") or []
    if response.get("numFound", 0) > len(docs):
        raise SystemExit(f"archive.org holds {response['numFound']:,d} tapes, more than the "
                         f"{len(docs):,d} one request returned: raise ROWS")
    items = trim(docs)
    cache = {"v": 1, "collection": COLLECTION, "api": API, "fetched": time.strftime("%Y-%m-%d"),
             "items": items}
    raw = serialize(cache)
    with open(out, "wb") as fh:
        fh.write(raw)
    dates = len({i[0] for i in items})
    print(f"{len(items):,d} tapes on {dates:,d} dates")
    print(f"{os.path.abspath(out)} {len(raw):,d} bytes")


if __name__ == "__main__":
    main(sys.argv)
