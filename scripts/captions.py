#!/usr/bin/env python3
"""Save a recording's captions as an .en.srt and encode it to an AV1 .mp4.

  python3 srt_and_av1.py --srt-only "recording.mpg"     captions only (light work)
  python3 srt_and_av1.py "recording.mpg"                captions, then the AV1 encode

The audio is copied, not re-encoded. The recording is never changed, existing files
are never overwritten, and no logs are left.
"""
import os, re, shutil, subprocess, sys, tempfile

sys.dont_write_bytecode = True          # nothing is added to the app's own folder
from cut_commercials import smoothed

# Picture settings. A lower CRF looks better and makes a bigger file.
# A lower preset is slower and packs better.
CRF = "30"
PRESET = "5"


def stop(msg):
    sys.exit("\nSTOPPED: " + msg)


def out(cmd, cwd=None):
    r = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    if r.returncode:
        stop("%s failed:\n%s" % (cmd[0], r.stderr[-1500:]))
    return r.stdout


def probe(path, entries, *extra):
    text = out(["ffprobe", "-v", "error", *extra, "-show_entries", entries, "-of", "csv=p=0", path])
    return [x.strip().strip(",") for x in text.split("\n") if x.strip().strip(",")]


def number(rows):
    try:
        return float(rows[0])
    except (IndexError, ValueError):
        return None


def place(tmp_file, final):
    """Copy a finished file into its folder; it gets its real name only once complete."""
    partial = final + ".partial"
    try:
        shutil.copyfile(tmp_file, partial)
        if os.path.exists(final):
            stop("this file already exists and was left alone:\n  " + final)
        os.rename(partial, final)
    finally:
        if os.path.exists(partial):
            os.remove(partial)


def ms(stamp):
    h, m, s = stamp.replace(",", ".").split(":")
    return round((int(h) * 3600 + int(m) * 60 + float(s)) * 1000)


def stamp(t):
    t = max(t, 0)
    return "%02d:%02d:%02d,%03d" % (t // 3600000, t // 60000 % 60, t // 1000 % 60, t % 1000)


def captions(video, srt, tmp, delay):
    # The path goes inside a filter, so it is escaped once for the option and once for the filter list.
    name = re.sub(r"([\\':])", r"\\\1", video.replace("\\", "/") if os.name == "nt" else video)
    name = re.sub(r"([\\'\[\],;])", r"\\\1", name)
    raw = os.path.join(tmp, "raw.srt")
    # Each picture carries one of two caption channels, in turn. Left alone, FFmpeg stays with whichever a recording happens to
    # begin with, and the second can hold filler such as HD@@HD@@. The captions of the program are in the first.
    out(["ffmpeg", "-v", "error", "-nostdin", "-data_field", "first", "-f", "lavfi", "-i", "movie=%s[out+subcc]" % name,
         "-map", "0:s", "-c:s", "srt", "-f", "srt", raw], cwd=tmp)
    with open(raw, encoding="utf-8", errors="replace") as f:
        text = f.read()
    caps = []
    for m in re.finditer(r"(\d+:\d\d:\d\d,\d+) --> (\d+:\d\d:\d\d,\d+)[^\n]*\n(.*?)(?=\n\n\d+\n\d+:\d\d:|\Z)", text, re.S):
        body = re.sub(r"</?font[^>]*>|\{\\[^}]*\}", "", m.group(3)).replace("\\h", " ")
        lines = [" ".join(x.split()) for x in body.split("\n")]
        lines = [x for x in lines if x]
        if lines:
            caps.append([ms(m.group(1)) + delay, ms(m.group(2)) + delay, lines])
    if not caps:
        print("\nCAPTIONS: none found in this recording, so no .srt was made.")
        return
    # "Roll-up" captions show the previous line again above each new one. Keep the new line only.
    repeats = []
    for a, b in zip(caps, caps[1:]):
        n = 0
        if b[0] - a[1] <= 50:
            for k in range(min(len(a[2]), len(b[2]) - 1), 0, -1):
                if a[2][-k:] == b[2][:k]:
                    n = k
                    break
        repeats.append(n)
    rolled = sum(1 for n in repeats if n) > 0.3 * len(caps)
    if rolled:
        for cap, n in zip(caps[1:], repeats):
            cap[2] = cap[2][n:]
    done = os.path.join(tmp, "done.srt")
    with open(done, "w", encoding="utf-8") as f:
        for i, (a, b, lines) in enumerate(caps, 1):
            f.write("%d\n%s --> %s\n%s\n\n" % (i, stamp(a), stamp(b), "\n".join(lines)))
    place(done, srt)
    words = " ".join(" ".join(c[2]) for c in caps)
    length = (number(probe(video, "format=duration")) or 0) / 60
    odd = sum(not (c.isalnum() or c.isspace()) for c in words) > len(words) / 2 or "@@" in words
    if odd or length >= 5 and len(caps) < length:
        print("\nCAPTIONS LOOK WRONG: %d in %d minutes, such as: %s" % (len(caps), round(length), " ".join(words.split())[:80]))
    print("\nCAPTIONS: %d saved, first at %s, last at %s\n  %s" % (len(caps), stamp(caps[0][0]), stamp(caps[-1][0]), srt))
    if rolled:
        print("  Repeated roll-up lines were removed.")
    if sum(c.isupper() for c in words) > 4 * sum(c.islower() for c in words):
        print("  These captions are ALL CAPS.")


def audio_hash(path):
    rows = out(["ffmpeg", "-v", "error", "-nostdin", "-i", path, "-map", "0:a", "-c", "copy", "-f", "streamhash", "-"])
    # The first checksum on each line covers the sound itself; later ones are container notes.
    found = [re.search(r"[0-9a-f]{64}", x) for x in rows.split("\n") if not x.startswith("#")]
    return [m.group(0) for m in found if m]


def encode(video, mp4, tmp):
    if " libsvtav1 " not in out(["ffmpeg", "-hide_banner", "-encoders"]):
        stop("this ffmpeg has no AV1 encoder (libsvtav1).")
    new = os.path.join(tmp, "new.mp4")
    print("\nEncoding to AV1. ffmpeg shows its progress below.", flush=True)
    r = subprocess.run(["ffmpeg", "-v", "error", "-stats", "-nostdin", "-i", video,
                        "-map", "0:v:0", "-map", "0:a", "-vf", "bwdif=mode=send_frame:deint=interlaced",
                        "-c:v", "libsvtav1", "-preset", PRESET, "-crf", CRF, "-g", "240",
                        "-pix_fmt", "yuv420p10le", "-svtav1-params", "tune=0",
                        "-c:a", "copy", "-movflags", "+faststart", new])
    if r.returncode:
        stop("the encode failed (see above). No .mp4 was made.")
    before, after = number(probe(video, "format=duration")), number(probe(new, "format=duration"))
    if before is None or after is None or abs(before - after) > 2:
        stop("the .mp4 is %s s long and the recording %s s, so it was thrown away." % (after, before))
    kinds = set(probe(video, "stream=codec_name", "-select_streams", "a"))
    if "aac" in kinds:
        note = "copied (AAC is repackaged for .mp4, so I can't compare it byte for byte)"
    elif audio_hash(video) and audio_hash(video) == audio_hash(new):
        note = "copied and identical to the recording"
    else:
        stop("the audio in the .mp4 is not identical to the recording, so it was thrown away.")
    place(new, mp4)
    print("\nVIDEO: done, %d MB became %d MB\n  %s\n  Audio: %s." %
          (os.path.getsize(video) / 1e6, os.path.getsize(mp4) / 1e6, mp4, note))


def main():
    args = sys.argv[1:]
    srt_only = "--srt-only" in args
    args = [a for a in args if a != "--srt-only"]
    named = None
    if args[:1] == ["--as"] and len(args) > 2:     # read one file, but name the results after another
        named, args = os.path.abspath(args[1]), args[2:]
    if len(args) != 1 or args[0].startswith("--"):
        sys.exit(__doc__)
    video = os.path.abspath(os.path.expanduser(args[0]))
    if not os.path.isfile(video):
        stop("file not found: " + video)
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            stop(tool + " was not found.")
    base = os.path.splitext(named or video)[0]
    srt, mp4 = base + ".en.srt", base + ".mp4"
    if not srt_only and os.path.exists(mp4):
        stop("this file already exists, so nothing was done:\n  " + mp4)
    if not probe(video, "stream=codec_name", "-select_streams", "a"):
        stop("this recording has no audio track.")
    with tempfile.TemporaryDirectory() as tmp:
        video = smoothed(video, tmp)
        v = number(probe(video, "stream=start_time", "-select_streams", "v:0"))
        whole = number(probe(video, "format=start_time"))
        delay = round((v - whole) * 1000) if v is not None and whole is not None else 0
        if os.path.exists(srt):
            print("\nCAPTIONS: the .en.srt is already there and was left alone.")
        else:
            print("\nReading the captions ...", flush=True)
            captions(video, srt, tmp, delay)
        if not srt_only:
            encode(video, mp4, tmp)
    print("\nThe recording was not changed.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        stop("cancelled. The recording was not changed.")
