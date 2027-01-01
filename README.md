# Clean Sweep

A free Mac and Windows app for people who record TV with an HDHomeRun. It:

- brings in recordings from the HDHomeRun, from a folder it watches, or `.ts` and `.mpg` files you open
- finds the commercials with Comskip, and either cuts them out or leaves them in, marked as chapters
- when it cuts, finds where the show starts if a recording begins early
- saves the captions as an `.srt`
- encodes to AV1, H.265 or H.264, as `.mp4` or `.mkv`
- shows what your HDHomeRun is set to record, with each show's picture, searches its guide, and adds, changes or removes shows after you confirm
- names the result for Jellyfin and Plex, and moves it to your library when you approve it, or by itself

If a cut looks off, it sets that recording aside for you to check.

Remove several… in the Recordings tab takes a whole show, or the episodes you check, off the list without deleting anything from the HDHomeRun. It deletes recordings from the HDHomeRun only when you press Delete and confirm. To delete several at once, it lists every recording, leaves out the ones with no finished video in your library unless you check them, and has you type how many. Nothing automatic deletes from the HDHomeRun, and the command line can't.

The Subscriptions tab changes the real recording rules on your HDHomeRun account, through the [web service HDHomeRun documents](https://github.com/Silicondust/documentation/wiki/Guide-API-Recording-Rules). It sends the key your tuners give out to HDHomeRun only, and never saves it. It was tested on a stand-in, not yet on a real HDHomeRun.

Clean Sweep is independent. It is not made, endorsed or supported by Silicondust, and it is not affiliated with them. HDHomeRun is their product and trademark.

Designed by outrageouskiwi, coded by Claude.

## What it needs on a Mac

- macOS 13 or later
- [Homebrew](https://brew.sh) and `brew install ffmpeg` (the app has a button for ffmpeg)
- Comskip, which the app builds and installs by itself the first time it cuts a recording
- For ATSC 3.0 recordings, the AC-4 reader, which the app builds by itself from the source it comes with, the first time it needs it

## What it needs on Windows

- 64-bit Windows 10 version 22H2 or later, or Windows 11
- FFmpeg, which the app downloads from [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) when you press Download the tools. It goes in the app's own folder

Comskip, Python and the AC-4 reader come with the app. The Windows version is new and was tested with Wine, not yet on a real PC.

## ATSC 3.0

- Recordings with Dolby AC-4 sound, which ATSC 3.0 channels use, work from version 1.5.0 on. The released FFmpeg can't read AC-4, so the app first makes a copy with AC-3 (Dolby Digital) sound and the picture untouched, using a small separate FFmpeg with an [AC-4 decoder](https://github.com/ferrellsl/ffmpeg-ac4). Everything after that works on the copy. 5.1 stays 5.1.
- Their picture is already HEVC (H.265). It is kept as it is, without the captions inside it, unless you choose H.264 or turn that off in Settings. Encoding it again loses quality and made a bigger file in a test.
- This means Passthrough gives you AC-3, not the original AC-4.
- It was tested with one real 31-minute broadcast recording. AC-4 comes in several kinds, and the decoder doesn't support all of them. The app says so if it can't read one.
- Captions come from the ordinary TV captions inside the picture. Captions sent only in the newer ATSC 3.0 track are not read.
- Copy-protected (DRM) recordings can't be processed.
- ATSC 1.0 recordings work.

## Command line

The app includes a command line tool. The Automate tab shows how to use it. `cleansweep help` lists every command, and `cleansweep run` works without the app window.

## Run from source

```
npx electron@45.8.3 .
```

On Windows, first put these in a folder named `windows` beside `main.js`: `python\` (the `tools` folder of the [python NuGet package](https://www.nuget.org/packages/python)) and `comskip\comskip.exe` (built with `tools/build-comskip-win.sh`), and `ac4\ac4-ffmpeg.exe` (built with `scripts/build_ac4.py --windows`). The downloadable app already has them.

## How it is put together

- `lib/engine.js`: the queue and every step, with no window needed
- `lib/platform.js`: everything that differs between Mac and Windows
- `lib/ac4.js`: converting the AC-4 sound of ATSC 3.0 recordings
- `lib/hdhr.js`, `lib/discover.js`: listing, downloading and finding HDHomeRun devices
- `lib/control.js`, `cli.js`, `bin/cleansweep`: the command line
- `scripts/`: the Python scripts that cut, save captions and encode
- `main.js`, `preload.js`, `ui/`: the app window
- `tools/`: tests, which make their own recordings, and packaging. They were run on Linux and expect the app in `/tmp/app`, so change those paths to use them elsewhere

## License

MIT, see `LICENSE`. Comskip, FFmpeg, Python and the other tools are separate programs and keep their own licenses. The Windows app includes Comskip with its source code, see `licenses/windows`. The AC-4 reader is under the GNU LGPL 2.1 or later, and both apps include its source code, see `licenses/ac4`.
