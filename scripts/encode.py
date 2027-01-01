#!/usr/bin/env python3
"""Encode a recording to an .mp4 or .mkv. Picture and sound only, no subtitles.

  python3 encode.py [--video av1|h265|h264] [--audio copy|aac|mp3|flac] [--format mp4|mkv] "recording.mpg"

The recording is never changed, existing files
are never overwritten, and no logs are left.
"""
import os, re, shutil, subprocess, sys, tempfile

# Picture settings. A lower CRF looks better and makes a bigger file.
# For AV1 a lower preset number is slower and packs better.
VIDEO = {
    "av1": ("libsvtav1", ["-preset", "5", "-crf", "30", "-g", "240", "-pix_fmt", "yuv420p10le", "-svtav1-params", "tune=0"]),
    "h265": ("libx265", ["-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p", "-x265-params", "log-level=error"]),
    "h264": ("libx264", ["-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-a53cc", "0"]),
}
AUDIO = {"copy": "copy", "aac": "aac", "mp3": "libmp3lame", "flac": "flac"}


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


def audio_hash(path):
    rows = out(["ffmpeg", "-v", "error", "-nostdin", "-i", path, "-map", "0:a", "-c", "copy", "-f", "streamhash", "-"])
    # The first checksum on each line covers the sound itself; later ones are container notes.
    found = [re.search(r"[0-9a-f]{64}", x) for x in rows.split("\n") if not x.startswith("#")]
    return [m.group(0) for m in found if m]


def audio_options(video, audio):
    if audio == "copy":
        return ["-c:a", "copy"]
    opts = ["-c:a", AUDIO[audio]]
    if audio == "flac":
        return opts + ["-sample_fmt", "s16"]
    if audio == "mp3":                          # MP3 holds two channels at most
        return opts + ["-ac", "2", "-b:a", "256k"]
    channels = [int(x) for x in probe(video, "stream=channels", "-select_streams", "a") if x.isdigit()]
    return opts + ["-b:a", "384k" if max(channels or [2]) > 2 else "192k"]


def encode(video, result, tmp, kind, audio, chapters=None):
    ext = os.path.splitext(result)[1]
    encoder, options = VIDEO[kind]
    have = out(["ffmpeg", "-hide_banner", "-encoders"])
    for name in (encoder, AUDIO[audio]):
        if name != "copy" and " %s " % name not in have:
            stop("this ffmpeg does not have the encoder %s." % name)
    new = os.path.join(tmp, "new" + ext)
    extra = []
    if ext == ".mp4":
        extra = ["-movflags", "+faststart"] + (["-tag:v", "hvc1"] if kind == "h265" else [])
    print("\nEncoding. ffmpeg shows its progress below.", flush=True)
    r = subprocess.run(["ffmpeg", "-v", "error", "-stats", "-nostdin", "-i", video,
                        *(["-f", "ffmetadata", "-i", chapters, "-map_chapters", "1"] if chapters else []),
                        "-map", "0:v:0", "-map", "0:a", "-sn", "-dn", "-vf", "sidedata=mode=delete:type=A53_CC,bwdif=mode=send_frame:deint=interlaced",
                        "-c:v", encoder, *options, *audio_options(video, audio), *extra, new])
    if r.returncode:
        stop("the encode failed (see above). No video was made.")
    before, after = number(probe(video, "format=duration")), number(probe(new, "format=duration"))
    if before is None or after is None or abs(before - after) > 2:
        stop("the new video is %s s long and the recording %s s, so it was thrown away." % (after, before))
    kinds = set(probe(video, "stream=codec_name", "-select_streams", "a"))
    if audio != "copy":
        if set(probe(new, "stream=codec_name", "-select_streams", "a")) != {audio}:
            stop("the audio in the new video is not %s, so it was thrown away." % audio)
        note = "converted to " + audio
    elif "aac" in kinds:
        note = "copied (AAC is repackaged, so I can't compare it byte for byte)"
    elif audio_hash(video) and audio_hash(video) == audio_hash(new):
        note = "copied and identical to the recording"
    else:
        stop("the audio in the new video is not identical to the recording, so it was thrown away.")
    place(new, result)
    print("\nVIDEO: done, %d MB became %d MB\n  %s\n  Audio: %s." %
          (os.path.getsize(video) / 1e6, os.path.getsize(result) / 1e6, result, note))


def main():
    args, picked = sys.argv[1:], {"--video": "av1", "--audio": "copy", "--format": "mp4"}
    choices = {"--video": VIDEO, "--audio": AUDIO, "--format": ("mp4", "mkv")}
    while len(args) > 2 and args[0] in choices:
        if args[1] not in choices[args[0]]:
            stop("unknown choice: %s %s" % (args[0], args[1]))
        picked[args[0]] = args[1]
        args = args[2:]
    named = chapters = None
    if args[:1] == ["--chapters"] and len(args) > 2:
        chapters, args = os.path.abspath(args[1]), args[2:]
    if args[:1] == ["--as"] and len(args) > 2:     # read one file, but name the result after another
        named, args = os.path.abspath(args[1]), args[2:]
    if len(args) != 1 or args[0].startswith("-"):
        sys.exit(__doc__)
    video = os.path.abspath(os.path.expanduser(args[0]))
    if not os.path.isfile(video):
        stop("file not found: " + video)
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            stop(tool + " was not found.")
    base = os.path.splitext(named or video)[0]
    result = base + "." + picked["--format"]
    if os.path.exists(result):
        stop("this file already exists, so nothing was done:\n  " + result)
    sound = probe(video, "stream=codec_name", "-select_streams", "a")
    if not sound:
        stop("this recording has no audio track.")
    if "ac4" in sound:
        stop("the sound in this recording is Dolby AC-4, which ATSC 3.0 channels use. This script can't read it. Open the recording in the Clean Sweep app, which converts the sound first.")
    with tempfile.TemporaryDirectory() as tmp:
        encode(video, result, tmp, picked["--video"], picked["--audio"], chapters)
    print("\nThe recording was not changed.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        stop("cancelled. The recording was not changed.")
