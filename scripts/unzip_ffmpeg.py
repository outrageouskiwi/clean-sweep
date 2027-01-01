#!/usr/bin/env python3
"""Windows only: take the programs and the license out of an FFmpeg download.   unzip_ffmpeg.py ffmpeg.zip folder"""
import os, shutil, sys, zipfile

with zipfile.ZipFile(sys.argv[1]) as z:
    for item in z.infolist():
        parts = item.filename.split("/")
        name = parts[-1]
        wanted = len(parts) == 3 and parts[1] == "bin" and name.endswith((".exe", ".dll")) and name != "ffplay.exe"
        if wanted or (len(parts) == 2 and name == "LICENSE.txt"):
            with z.open(item) as a, open(os.path.join(sys.argv[2], name), "wb") as b:
                shutil.copyfileobj(a, b)
