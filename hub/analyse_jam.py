"""Measure the Follow the Tour jam's beat grid and write src/jam.json.

Usage: python3 -I analyse_jam.py [out.json]
Defaults: src/jam.json beside this script. Needs ffmpeg on PATH.

JAM below is the choice: one date and one song title. Everything else in src/jam.json is
measured from the tape. To swap the jam, change JAM, run this script, commit what it writes.

Like fetch_relisten.py this script goes to the network and is run by hand, never from the
build and never from a test: it asks api.relisten.net for the night's recording, streams the
one track the song sits on from archive.org, and keeps only the numbers. No audio is
committed — src/jam.json holds the recording's address, the track's length and its beats.

How the beats are found: ffmpeg decodes the track, keeps the kick drum's band and reports the
loudness of every hundredth of a second. The rises in that envelope are the onsets; the lag
their autocorrelation peaks at is the tempo; a dynamic program then lays beats along the
envelope, letting the tempo drift as the band does while paying for every drift. The report
printed at the end says how clear the result is: how much louder an onset on a beat is than
the average frame, and how much the beat-to-beat interval wanders.
"""
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))

# The choice: the jam Follow the Tour runs on. One night, one song title.
JAM = {"date": "2001-09-01", "song": "House Dog Party Favor"}

API = "https://api.relisten.net/api/v2/artists/disco-biscuits/shows/"
AUDIO_HOST = re.compile(r"^https://(?:[a-z0-9-]+\.)*archive\.org/")
DATA = os.path.join(HERE, "dist", "data.json")
HOP = 0.01          # seconds per envelope frame
KICK_HZ = 160       # the band the groove's pulse sits in
BPM_RANGE = (60, 200)
TIGHTNESS = 100.0   # what the beat tracker pays for letting the tempo drift
SMALLEST = 0.2      # a beat grid this much shorter than the track is not a grid at all


def ffmpeg():
    """The ffmpeg binary, or a clear error saying it is what is missing."""
    found = shutil.which("ffmpeg")
    if not found:
        sys.exit("analyse_jam.py needs ffmpeg on PATH to decode the track")
    return found


def envelope(path):
    """The loudness of the track's kick band, in dB, one reading every HOP seconds."""
    block = int(round(11025 * HOP))
    af = (f"lowpass=f={KICK_HZ},aresample=11025,asetnsamples=n={block}:p=0,"
          "astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-")
    try:
        run = subprocess.run([ffmpeg(), "-v", "error", "-i", path, "-af", af, "-f", "null", "-"],
                             capture_output=True, check=True)
    except subprocess.CalledProcessError as exc:
        sys.exit(f"ffmpeg could not read {path}: {exc.stderr.decode('utf-8', 'replace')[:400]}")
    out = []
    for line in run.stdout.decode("utf-8", "replace").splitlines():
        if not line.startswith("lavfi.astats.Overall.RMS_level="):
            continue
        try:
            value = float(line.split("=", 1)[1])
        except ValueError:
            value = -120.0
        out.append(-120.0 if value != value or value < -120.0 else value)
    if len(out) < 100:
        sys.exit(f"ffmpeg reported only {len(out)} frames of {path}: not a readable track")
    return out


def onsets(rms):
    """Where the band hits: the rises in the loudness envelope, smoothed and scaled to mean 1."""
    rise = [0.0] + [max(0.0, rms[i] - rms[i - 1]) for i in range(1, len(rms))]
    smooth = [(rise[max(i - 1, 0)] + 2 * rise[i] + rise[min(i + 1, len(rise) - 1)]) / 4
              for i in range(len(rise))]
    mean = sum(smooth) / len(smooth)
    return [x / mean for x in smooth] if mean else smooth


def tempo(onset):
    """The onset envelope's period in frames, by autocorrelation under a prior around 120 BPM."""
    lo = int(round(60.0 / (BPM_RANGE[1] * HOP)))
    hi = int(round(60.0 / (BPM_RANGE[0] * HOP)))
    mean = sum(onset) / len(onset)
    centred = [v - mean for v in onset]
    raw = {}
    for lag in range(lo, hi + 1):
        total = 0.0
        for i in range(0, len(centred) - lag, 3):
            total += centred[i] * centred[i + lag]
        raw[lag] = total / max(1, (len(centred) - lag) // 3)
    peak = max(raw.values()) or 1.0
    scored = []
    for lag, value in raw.items():
        bpm = 60.0 / (lag * HOP)
        prior = math.exp(-0.5 * (math.log2(bpm / 120.0) / 0.9) ** 2)
        scored.append(((value / peak) * prior, lag, value / peak))
    scored.sort(reverse=True)
    return scored[0]


def beat_frames(onset, period):
    """Beats laid along the envelope: loud frames, period apart, drift paid for at TIGHTNESS."""
    lo, hi = max(2, int(period * 0.5)), max(3, int(period * 2.0))
    cost = {d: -TIGHTNESS * (math.log(d / period) ** 2) for d in range(lo, hi + 1)}
    score, back = [0.0] * len(onset), [-1] * len(onset)
    for i in range(len(onset)):
        if i - lo < 0:
            score[i] = onset[i]
            continue
        best, arg = -1e18, -1
        for j in range(max(0, i - hi), i - lo + 1):
            value = score[j] + cost[i - j]
            if value > best:
                best, arg = value, j
        score[i], back[i] = onset[i] + best, arg
    tail = max(range(int(len(onset) * 0.9), len(onset)), key=lambda i: score[i])
    beats = []
    while tail >= 0:
        beats.append(tail)
        tail = back[tail]
    beats.reverse()
    return beats


def report(onset, beats):
    """How clear the grid is: onset strength on the beat, and how much the interval wanders."""
    gaps = [beats[i] - beats[i - 1] for i in range(1, len(beats))]
    mean_gap = sum(gaps) / len(gaps)
    spread = (sum((g - mean_gap) ** 2 for g in gaps) / len(gaps)) ** 0.5
    return {"beats": len(beats), "bpm": 60.0 / (mean_gap * HOP),
            "strength": sum(onset[b] for b in beats) / len(beats) * len(onset) / sum(onset),
            "wander_ms": spread * HOP * 1000}


def read_tape(doc, wanted):
    """The page's own boundary check: an https archive.org mp3 with a positive length, in order."""
    source = next((s for s in (doc.get("sources") or []) if s and s.get("id") == wanted), None)
    if not source:
        return []
    tracks = []
    for part in sorted(source.get("sets") or [], key=lambda s: s.get("index") or 0):
        for track in sorted(part.get("tracks") or [], key=lambda t: t.get("track_position") or 0):
            url = track.get("mp3_url") if isinstance(track.get("mp3_url"), str) else ""
            try:
                secs = float(track.get("duration"))
            except (TypeError, ValueError):
                continue
            if AUDIO_HOST.match(url) and secs > 0:
                tracks.append({"secs": secs, "url": url})
    return tracks


def tape_track(secs, tracks, k):
    """Which tape track setlist entry k was timed from, the way HUB.tapeMap finds it."""
    frm = 0
    for i, want in enumerate(secs):
        if not want:
            continue
        found = -1
        for a in range(frm, len(tracks)):
            total = 0.0
            for b in range(a, len(tracks)):
                total += tracks[b]["secs"]
                if total == want:
                    found, frm = a, b + 1
                    break
                if total > want:
                    break
            if found >= 0:
                break
        if found < 0:
            sys.exit("the recording no longer matches the lengths in dist/data.json")
        if i == k:
            return found
    sys.exit(f"setlist track {k} has no length in dist/data.json")


def locate(jam):
    """Resolve JAM against dist/data.json and the live recording: the track's address and length."""
    if not os.path.exists(DATA):
        sys.exit(f"no {DATA}: run python3 -I export.py first")
    with open(DATA, encoding="utf-8") as fh:
        data = json.load(fh)
    titles = [row[0] for row in data["songs"]]
    audio = {row[0]: (row[1], row[2]) for row in data["audio"]}
    for i, show in enumerate(data["shows"]):
        if show[0] != jam["date"] or i not in audio:
            continue
        source, secs = audio[i]
        for k, packed in enumerate(show[6]):
            if titles[packed >> 4] != jam["song"] or k >= len(secs) or not secs[k]:
                continue
            venue = ", ".join(part for part in data["venues"][show[1]] if part)
            return {"date": show[0], "source": source, "track": k, "song": jam["song"],
                    "venue": venue, "secs": secs[k], "rating": show[4] or show[2], "k_secs": secs}
    sys.exit(f"{jam['song']} on {jam['date']} has no timed recording in dist/data.json")


def fetch(url, binary):
    accept = "*/*" if binary else "application/json"
    request = urllib.request.Request(url, headers={"accept": accept})
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read()


def download(url, into):
    path = os.path.join(into, "jam.mp3")
    with open(path, "wb") as fh:
        fh.write(fetch(url, True))
    return path


def encode(beats):
    """Beat times in milliseconds: the first, then the gap to each one after it."""
    times = [int(round(b * HOP * 1000)) for b in beats]
    return [times[0]] + [times[i] - times[i - 1] for i in range(1, len(times))]


def main(argv):
    out = argv[1] if len(argv) > 1 else os.path.join(HERE, "src", "jam.json")
    pick = locate(JAM)
    doc = json.loads(fetch(API + pick["date"], False).decode("utf-8"))
    tracks = read_tape(doc, pick["source"])
    if not tracks:
        sys.exit(f"api.relisten.net has no readable recording {pick['source']} for {pick['date']}")
    track = tracks[tape_track(pick["k_secs"], tracks, pick["track"])]
    print(f"{pick['song']} · {pick['date']} · {pick['venue']}")
    print(f"tape track {track['url']} ({track['secs']:.0f}s)")
    with tempfile.TemporaryDirectory() as tmp:
        path = download(track["url"], tmp)
        onset = onsets(envelope(path))
    _score, period, acf = tempo(onset)
    beats = beat_frames(onset, period)
    if beats[-1] * HOP < len(onset) * HOP * (1 - SMALLEST):
        sys.exit(f"the beat grid stops at {beats[-1] * HOP:.0f}s of {len(onset) * HOP:.0f}s")
    card = report(onset, beats)
    jam = {"date": pick["date"], "source": pick["source"], "track": pick["track"],
           "song": pick["song"], "venue": pick["venue"], "secs": pick["secs"],
           "bpm": round(card["bpm"], 2), "beats": encode(beats)}
    body = json.dumps(jam, separators=(",", ":"))
    print(f"{card['beats']:,d} beats at {card['bpm']:.2f} BPM; autocorrelation peak {acf:.3f}, "
          f"onset strength on the beat {card['strength']:.2f}x the average frame, "
          f"interval wanders {card['wander_ms']:.0f} ms")
    print(f"{out} {len(body):,d} bytes")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write(body + "\n")


if __name__ == "__main__":
    main(sys.argv)
