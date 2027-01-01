"""Makes a recording whose sound is labeled Dolby AC-4, like an ATSC 3.0 channel's: python3 ac4.py SECONDS OUT.mpg
FFmpeg can't make AC-4 sound, so this makes AC-3 and changes the label in the program table. Only for testing."""
import subprocess, sys
out = sys.argv[2]
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30000/1001", "-f", "lavfi", "-i", "sine", "-t", sys.argv[1],
                "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error", "-c:a", "ac3", "-f", "mpegts", out], check=True)
def crc(b):
    c = 0xFFFFFFFF
    for x in b:
        c ^= x << 24
        for _ in range(8): c = ((c << 1) ^ 0x04C11DB7 if c & 0x80000000 else c << 1) & 0xFFFFFFFF
    return c.to_bytes(4, "big")
d, n = bytearray(open(out, "rb").read()), 0
for i in range(0, len(d), 188):
    p = d[i:i + 188]
    if p[1] & 0x40 and p[3] & 0x30 == 0x10 and p[4] == 0 and p[5] == 2:
        end = 8 + ((p[6] & 15) << 8 | p[7]); k = p.find(b"\x05\x04AC-3", 0, end); assert k > 0
        p[k + 5] = ord("4"); p[k - 5] = 6; p[end - 4:end] = crc(p[5:end - 4]); d[i:i + 188] = p; n += 1
assert n; open(out, "wb").write(d)
