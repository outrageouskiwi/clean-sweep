#!/usr/bin/env python3
"""Find commercials in one recording with Comskip and write a copy without them.
If the first cut begins within the first minute, whatever comes before it is the end of
the prior program (the DVR starts early), so that is left out too.

  python3 cut_commercials.py "recording.mpg"
  python3 cut_commercials.py --ini settings.ini "recording.mpg"  uses these Comskip settings
  python3 cut_commercials.py --start 53 "recording.mpg"    also removes the first 53 seconds
  python3 cut_commercials.py --likely 53 45 "recording.mpg"  the same, but only if the copy would begin before second 45
  python3 cut_commercials.py --trim 53 "recording.mpg"     removes only the first 53 seconds, without Comskip
  python3 cut_commercials.py --mark chapters.txt "recording.mpg"   removes nothing, and lists the commercials as chapters

First run: builds Comskip and puts one program, "comskip", in Homebrew's bin folder.
The original recording is never changed. Nothing is transcoded. No logs are left.
"""
import os, re, shutil, subprocess, sys, tempfile

FIRST_MINUTE = 60.0         # a piece that ends before this, ahead of a cut, is the prior program
WRAP = 2 ** 33 / 90000      # where a recording's clock starts over (33 bits at 90 kHz)
REPO = "https://github.com/erikkaashoek/Comskip"
COMMIT = "9d10ec8"          # the version this script was tested with
PACKAGES = ["autoconf", "automake", "libtool", "pkgconf", "argtable"]


def stop(msg):
    sys.exit("\nSTOPPED: " + msg)


def out(cmd):
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    if r.returncode:
        stop("%s failed:\n%s" % (cmd[0], r.stderr[-1500:]))
    return r.stdout


def comskip_works(path):
    if not path:
        return False
    r = subprocess.run([path, "--help"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    return "--ini" in r.stdout


def get_comskip():
    found = shutil.which("comskip")
    if comskip_works(found):
        return found
    if os.name == "nt":
        stop("Comskip is not installed yet. See Tools at the bottom of Settings.")
    if not shutil.which("brew"):
        stop("Homebrew was not found.")
    # Install only what is missing, and leave every program already installed as it is.
    env = dict(os.environ, HOMEBREW_NO_AUTO_UPDATE="1", HOMEBREW_NO_INSTALL_UPGRADE="1",
               HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK="1", HOMEBREW_NO_INSTALL_CLEANUP="1")
    have = out(["brew", "list", "--formula", "-1"]).split()
    need = [p for p in PACKAGES if p not in have]
    if need:
        print("Installing build tools:", ", ".join(need), flush=True)
        if subprocess.run(["brew", "install", "--formula"] + need, env=env).returncode:
            stop("Homebrew could not install the build tools (see above).")
    target = os.path.join(out(["brew", "--prefix"]).strip(), "bin", "comskip")
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "Comskip")
        for step in (["git", "clone", "--quiet", REPO, src],
                     ["git", "-C", src, "checkout", "--quiet", COMMIT],
                     ["./autogen.sh"], ["./configure", "--disable-gui"], ["make"]):
            print("Building Comskip:", " ".join(step[:2]), flush=True)
            r = subprocess.run(step, cwd=src if step[0] != "git" else tmp, env=env, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, text=True, errors="replace")
            if r.returncode:
                stop("this step failed: %s\n%s" % (" ".join(step), r.stdout[-3000:]))
        shutil.copy2(os.path.join(src, "comskip"), target)
    if not comskip_works(target):
        stop("Comskip was built but does not start.")
    print("Comskip is installed:", target)
    return target


def clock(s):
    return "%d:%02d:%05.2f" % (s // 3600, s % 3600 // 60, s % 60)


def probe(path, entries, *extra):
    return out(["ffprobe", "-v", "error", *extra, "-show_entries", entries, "-of", "csv=p=0", path]).split("\n")


def number(text):
    try:
        return float(text)
    except ValueError:
        return None


def duration(path):
    d = number(probe(path, "format=duration")[0].strip(","))
    if d is None:
        stop("ffprobe gives no length for " + path)
    return d


def codecs(path):
    """Codec of the first video track and of every audio track."""
    v = [x.strip(",") for x in probe(path, "stream=codec_name", "-select_streams", "v:0") if x.strip(",")]
    a = [x.strip(",") for x in probe(path, "stream=codec_name", "-select_streams", "a") if x.strip(",")]
    # A transport stream can list each track twice (once under its program).
    return v[:1], sorted(set(a))


def jumps(path):
    """Places where the recording's own clock leaps, as (seconds into the recording, size of the leap).
    FFmpeg closes a leap of more than 10 seconds (its -dts_delta_threshold) whenever it copies or encodes."""
    found, first, last = [], None, None
    for line in probe(path, "packet=dts_time", "-select_streams", "v:0"):
        t = number(line.split(",")[0])
        if t is None:
            continue
        first = t if first is None else first
        leap = 0.0 if last is None else (t - last + WRAP / 2) % WRAP - WRAP / 2      # the clock rolling over is not a leap
        if abs(leap) > 10:
            found.append((last - first - sum(size for _, size in found), leap))
        last = t
    return found


def packets(path):
    """How many pieces of picture and of each sound track the file holds."""
    count = lambda kind: sorted({x.strip(",") for x in probe(path, "stream=index,nb_read_packets", "-select_streams", kind, "-count_packets") if x.strip(",")})
    return [sorted(x.split(",")[-1] for x in count(kind)) for kind in ("v:0", "a")]


def steady(video, muxer, tmp):
    """A copy with the leaps in its clock closed, so that Comskip, the cut points and the length check all count the same way."""
    copy = os.path.join(tmp, "steady" + (".ts" if muxer == "mpegts" else ".mpg"))
    out(["ffmpeg", "-v", "error", "-nostdin", "-i", video, "-map", "0:v:0", "-map", "0:a?", "-c", "copy", "-copyinkf", "-f", muxer, copy])
    if packets(video) != packets(copy) or jumps(copy):
        stop("this recording's timing has a jump that could not be repaired, so nothing was cut.")
    return copy


def smoothed(path, tmp):
    """The file to read: the recording itself, or a copy with the leaps closed. For the caption and encode steps."""
    kind = probe(path, "format=format_name")[0].strip().strip(",")
    if kind not in ("mpegts", "mpeg") or not jumps(path):
        return path
    return steady(path, "mpegts" if kind == "mpegts" else "vob", tmp)


def scan(cmd, cwd):
    """Run Comskip and pass on the percentage it reports. It can start over once, so that is counted as a new pass."""
    p = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    said, passes, last, shown = "", 1, 0, None
    while True:
        b = os.read(p.stdout.fileno(), 4096)
        if not b:
            break
        said = (said + b.decode("utf-8", "replace"))[-6000:]
        m = re.findall(r"fps\), *(\d+)%", said)
        if m:
            now = min(int(m[-1]), 100)
            if now < last:
                passes += 1
            last = now
            if (passes, now) != shown:
                shown = (passes, now)
                print("Scanned %d%% in pass %d" % (now, passes), flush=True)
    return p.wait(), said


def readable(path):
    """Stop with a plain explanation if ffmpeg can't work with this recording."""
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=format_name:stream=codec_type,codec_name",
                        "-of", "default=nw=1", path], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    kind = (re.findall(r"^format_name=(.*)$", r.stdout, re.M) or [""])[0]
    if kind not in ("mpegts", "mpeg"):
        stop("this file can't be read as a .ts or .mpg recording%s. Copy-protected (DRM) recordings can't be processed." %
             (" (ffprobe says: %s)" % kind if kind else ""))
    if "codec_name=ac4" in r.stdout:
        stop("the sound in this recording is Dolby AC-4, which ATSC 3.0 channels use. This script can't "
             "read it. Open the recording in the Clean Sweep app, which converts the sound first.")
    return kind


def write_chapters(found, video, path):
    """Chapters in the format FFmpeg documents: https://ffmpeg.org/ffmpeg-formats.html#Metadata-2"""
    total = duration(video)
    whole = number(probe(video, "format=start_time")[0].strip(","))
    first = number(probe(video, "stream=start_time", "-select_streams", "v:0")[0].strip(","))
    shift = first - whole if first is not None and whole is not None else 0.0   # Comskip counts from the first picture
    rows, pos, part = [], 0.0, 1
    for a, b in sorted(found):
        a, b = max(a + shift, pos), min(b + shift, total)
        if b <= a:
            continue
        if a - pos > 0.5:
            rows.append((pos, a, "Part %d" % part))
            part += 1
        else:
            a = pos
        rows.append((a, b, "Commercials"))
        pos = b
    if total - pos > 0.5:
        rows.append((pos, total, "Part %d" % part))
    with open(path, "w", encoding="utf-8") as f:
        f.write(";FFMETADATA1\n")
        for a, b, title in rows:
            f.write("[CHAPTER]\nTIMEBASE=1/1000\nSTART=%d\nEND=%d\ntitle=%s\n" % (round(a * 1000), round(b * 1000), title))


def main():
    args, early, tuning, likely, trim = sys.argv[1:], 0.0, "", None, False
    named = mark = None
    if args[:1] == ["--ini"] and len(args) > 1:
        with open(args[1]) as f:
            tuning = f.read()
        args = args[2:]
    if args[:1] == ["--as"] and len(args) > 2:     # read one file, but name the copy after another
        named, args = os.path.abspath(args[1]), args[2:]
    if args[:1] == ["--mark"] and len(args) > 2:
        mark, args = os.path.abspath(args[1]), args[2:]
    if args[:1] == ["--likely"] and len(args) > 3:
        likely = (float(args[1]), float(args[2]))
        args = args[3:]
    if args[:1] in (["--start"], ["--trim"]) and len(args) > 1:
        trim = args[0] == "--trim"
        early = number(args[1])
        if early is None or not 0 <= early < 36000:
            stop("--start needs a number of seconds, such as --start 75")
        args = args[2:]
    if len(args) != 1 or args[0].startswith("--"):
        sys.exit(__doc__)
    video = os.path.abspath(os.path.expanduser(args[0]))
    if not os.path.isfile(video):
        stop("file not found: " + video)
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            stop(tool + " was not found.")
    base, ext = os.path.splitext(named or video)
    result = base + " - no commercials" + ext
    if os.path.exists(result):
        stop("this file already exists, so nothing was done:\n  " + result)

    kind = readable(video)
    muxer = "mpegts" if kind == "mpegts" else "vob"
    comskip = None if trim else get_comskip()

    leaps = jumps(video)
    with tempfile.TemporaryDirectory() as tmp:
        if shutil.disk_usage(tmp).free < ((0 if mark else 2.2) + (1.1 if leaps else 0)) * os.path.getsize(video):
            stop("not enough free space for the temporary pieces.")
        original = video
        if leaps:
            for at, size in leaps:
                print("The recording's timing jumps %d seconds %s at %s. Part of the show may be missing there, so check that moment."
                      % (round(abs(size)), "ahead" if size > 0 else "back", clock(at)), flush=True)
            video = steady(original, muxer, tmp)
        ini = os.path.join(tmp, "comskip.ini")
        with open(ini, "w") as f:
            f.write("output_edl=1\noutput_default=1\n" + tuning)
        found = []
        if not trim:
            print("\nComskip is looking for commercials ...", flush=True)
            code, said = scan([comskip, "--ini=" + ini, "--output=" + tmp, "--output-filename=scan", video], tmp)
            edl = os.path.join(tmp, "scan.edl")
            if not os.path.exists(edl):
                stop("Comskip gave no result (exit code %d):\n%s" % (code, said[-1500:]))
            with open(edl) as f:
                for line in f:
                    p = line.split()
                    if len(p) >= 2 and float(p[1]) > float(p[0]):
                        found.append((float(p[0]), float(p[1])))
        if not found and not trim:
            print("\nComskip found no commercials.")
            if mark:
                return
            if not early:
                print("No new file was made. If the prior program is at the start, use --start.")
                return
        if mark:
            print("\nCommercials found:")
            for a, b in found:
                print("  %s to %s  (%d s)" % (clock(a), clock(b), round(b - a)))
            write_chapters(found, video, mark)
            print("\nThey are marked as chapters. Nothing was removed.")
            return
        # Leave out a short piece ahead of a cut that begins within the first minute.
        prior = max([a for a, b in found if a < FIRST_MINUTE], default=0.0)
        early = max(early, prior)
        if likely:
            begins = early
            for a, b in sorted(found):
                if a <= begins + 0.5:
                    begins = max(begins, b)
            if begins < likely[1] and likely[0] > begins:
                early = likely[0]
                print("\nStart found: the picture goes black and it is quiet at %s, close to when the show was due." % clock(early))
        # The start is one more piece to remove. Join pieces that overlap.
        breaks = []
        for a, b in sorted(found + ([(0.0, early)] if early else [])):
            if breaks and a <= breaks[-1][1]:
                breaks[-1] = (breaks[-1][0], max(b, breaks[-1][1]))
            else:
                breaks.append((a, b))

        # Comskip counts from the first picture; ffmpeg counts from the start of the file.
        start = number(probe(video, "format=start_time")[0].strip(","))
        times, keys = [], []
        for line in probe(video, "packet=pts_time,dts_time,flags", "-select_streams", "v:0"):
            p = line.split(",")
            t = number(p[0])
            if t is None or start is None:
                continue
            times.append(t - start)
            if len(p) > 2 and "K" in p[2]:
                # ffmpeg cuts copied video by decode time, which is a little before display time.
                d = number(p[1])
                keys.append((t - start, (t if d is None else d) - start))
        if not keys:
            stop("no cut points could be read from the recording.")
        total, shift = duration(video), min(times)

        if early:
            print("\nPrior program: also removing everything before %s" % clock(early))
        else:
            print("\nNo cut begins in the first minute, so the start was left as it is.")
        if found:
            print("\nCommercials found:")
        for a, b in found:
            print("  %s to %s  (%d s)" % (clock(a), clock(b), round(b - a)))

        # Keep what lies between the breaks. A piece can only begin on a complete picture.
        keep, pos = [], 0.0
        for a, b in breaks:
            if a > 0 and a + shift - pos > 0.5:
                keep.append((pos, a + shift))
            pos = max([k for k in keys if k[0] <= b + shift + 0.001], default=(0.0, 0.0))[1]
        if total - pos > 1:
            keep.append((pos, total))
        if not keep:
            stop("nothing would be left of this recording.")

        print("\nThe copy begins %.2f seconds into the recording." % max(keep[0][0] - shift, 0.0))
        print("\nCopying %d piece(s), no transcoding ..." % len(keep), flush=True)
        listing = os.path.join(tmp, "list.txt")
        with open(listing, "w") as f:
            for i, (a, b) in enumerate(keep):
                name = "part%03d.ts" % i
                cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", video]
                if a > 0:
                    cmd += ["-ss", "%.4f" % (a - 0.002)]
                if b < total:
                    cmd += ["-t", "%.4f" % (b - a)]
                out(cmd + ["-map", "0:v:0", "-map", "0:a?", "-c", "copy", "-f", "mpegts", os.path.join(tmp, name)])
                f.write("file '%s'\n" % name)
        joined = os.path.join(tmp, "joined.mpg")
        out(["ffmpeg", "-v", "error", "-nostdin", "-f", "concat", "-i", listing,
             "-map", "0", "-c", "copy", "-f", muxer, joined])

        expected, got = sum(b - a for a, b in keep), duration(joined)
        if abs(expected - got) > 3:
            stop("the new copy is %s long but should be %s, so it was thrown away." % (clock(got), clock(expected)))
        if codecs(original) != codecs(joined):
            stop("the tracks in the new copy do not match the recording, so it was thrown away.")
        partial = result + ".partial"
        try:
            shutil.copyfile(joined, partial)
            os.rename(partial, result)
        finally:
            if os.path.exists(partial):
                os.remove(partial)
    print("\nDONE. %s became %s.\nNew file: %s\nThe original was not changed." % (clock(total), clock(got), result))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        stop("cancelled. The original was not changed.")
