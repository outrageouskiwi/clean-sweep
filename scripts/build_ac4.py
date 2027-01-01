#!/usr/bin/env python3
"""Builds the small FFmpeg that Clean Sweep uses only to read Dolby AC-4 sound, from the source that comes with the app.

  python3 build_ac4.py "ffmpeg-ac4 34dffa60.tar.gz" RESULT             for this computer
  python3 build_ac4.py --windows "ffmpeg-ac4 34dffa60.tar.gz" RESULT   ac4-ffmpeg.exe, on Linux with gcc-mingw-w64-x86-64 and nasm

Nothing outside RESULT is changed. Every optional library is off, so the result is under the LGPL 2.1 or later.
"""
import glob, os, platform, shutil, subprocess, sys, tarfile, tempfile

FLAGS = """--disable-everything --disable-autodetect --disable-doc --disable-debug --disable-ffplay --disable-ffprobe --disable-avdevice
 --enable-swresample --enable-protocol=file,pipe,http,tcp --enable-demuxer=mpegts,mpegps --enable-muxer=mpegts,null
 --enable-decoder=ac4,hevc,h264,mpeg2video,ac3 --enable-encoder=ac3,pcm_s16le,wrapped_avframe --enable-parser=hevc,h264,mpegvideo,ac3
 --enable-bsf=extract_extradata,hevc_mp4toannexb,h264_mp4toannexb --enable-filter=aresample,aformat,anull,null,format,scale,atrim""".split()
WINDOWS = ["--arch=x86_64", "--target-os=mingw32", "--cross-prefix=x86_64-w64-mingw32-", "--extra-ldflags=-static"]


def main():
    args = sys.argv[1:]
    windows = args[:1] == ["--windows"]
    args = args[windows:]
    if len(args) != 2:
        sys.exit(__doc__)
    source, result = map(os.path.abspath, args)
    for tool in ('make', 'cc'):
        if not windows and not shutil.which(tool):
            sys.exit("\nSTOPPED: %s was not found. It comes with Apple's Command Line Tools, which Homebrew uses too." % tool)
    flags = FLAGS + (WINDOWS if windows else [])
    if not windows and platform.machine() in ("x86_64", "AMD64") and not shutil.which("nasm"):
        flags.append("--disable-x86asm")           # slower, but nothing more to install
    # A short path without spaces, because the build tools can't handle those.
    tmp = os.path.realpath(tempfile.mkdtemp(prefix="cleansweep-", dir="/tmp"))
    try:
        with tarfile.open(source) as t:
            t.extractall(tmp)
        src = os.path.join(tmp, "ffmpeg-ac4")
        for f in [src + "/configure"] + glob.glob(src + "/ffbuild/*.sh"):
            os.chmod(f, 0o755)
        env = dict(os.environ, TMPDIR=tmp)
        for name, step in (("configure", ["./configure"] + flags), ("make", ["make", "-j%d" % (os.cpu_count() or 2)])):
            print("Building the AC-4 reader:", name, flush=True)
            r = subprocess.run(step, cwd=src, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
            if r.returncode:
                sys.exit("\nSTOPPED: the AC-4 reader could not be built. This step failed: %s\n%s" % (name, r.stdout[-1000:]))
        made = os.path.join(src, "ffmpeg.exe" if windows else "ffmpeg")
        if not windows and " ac4 " not in subprocess.run([made, "-hide_banner", "-decoders"], stdout=subprocess.PIPE, text=True).stdout:
            sys.exit("\nSTOPPED: the AC-4 reader was built but does not work.")
        os.makedirs(os.path.dirname(result), exist_ok=True)
        shutil.copy2(made, result + ".partial")
        os.replace(result + ".partial", result)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("The AC-4 reader is ready:", result)


if __name__ == "__main__":
    main()
