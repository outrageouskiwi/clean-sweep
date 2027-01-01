#!/bin/sh
# Builds comskip.exe on Ubuntu 24.04 for 64-bit Windows, against the FFmpeg shared build that Clean Sweep installs.
# needs: gcc-mingw-w64-x86-64-posix autoconf automake libtool pkgconf
# usage: build-win.sh <Comskip source> <argtable2-13 source> <unpacked FFmpeg win64-gpl-shared> <new empty folder>
set -e
C=$1 A=$2 F=$3 O=$4
# argtable2 uses a name that newer Windows headers also define.
sed -i 's/\bEOVERFLOW\b/EARGOVERFLOW/g' "$A"/src/arg_*.c
cd "$A" && CFLAGS="-O2 -std=gnu89" ./configure --host=x86_64-w64-mingw32 --disable-shared --enable-static && make -C src
cd "$C" && ./autogen.sh
cd "$O" && LDFLAGS=-static argtable2_CFLAGS="-I$A/src" argtable2_LIBS="$A/src/.libs/libargtable2.a" ffmpeg_CFLAGS="-I$F/include" \
 ffmpeg_LIBS="$F/lib/libavformat.dll.a $F/lib/libavcodec.dll.a $F/lib/libswscale.dll.a $F/lib/libavutil.dll.a" \
 "$C/configure" --host=x86_64-w64-mingw32 --disable-gui && make
x86_64-w64-mingw32-strip comskip.exe
