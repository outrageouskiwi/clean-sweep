# Clean Sweep

A free Mac app for people who record TV with an HDHomeRun. It:

- brings in recordings from the HDHomeRun, or from a folder it watches
- cuts the commercials with Comskip, and finds where the show starts when a recording begins early
- saves the captions as an `.srt`
- encodes to AV1, H.265 or H.264, as `.mp4` or `.mkv`
- names the result for Jellyfin and Plex, and moves it to your library when you approve it, or by itself

If a cut looks off, it sets that recording aside for you to check.

It deletes a recording from the HDHomeRun only when you press Delete for that one recording and confirm it. Nothing automatic does that, and the command line can't.

Clean Sweep is independent. It is not made, endorsed or supported by Silicondust, and it is not affiliated with them. HDHomeRun is their product and trademark.

Designed by outrageouskiwi, coded by Claude.

## What it needs

- macOS 13 or later
- [Homebrew](https://brew.sh) and `brew install ffmpeg` (the app has a button for ffmpeg)
- Comskip, which the app builds and installs by itself the first time it cuts a recording

## Command line

The app includes a command line tool. The Automate tab shows how to install it. `cleansweep help` lists every command, and `cleansweep run` works without the app window.

## Run from source

```
npx electron@45.8.3 .
```

## How it is put together

- `lib/engine.js`: the queue and every step, with no window needed
- `lib/hdhr.js`, `lib/discover.js`: listing, downloading and finding HDHomeRun devices
- `lib/control.js`, `cli.js`, `bin/cleansweep`: the command line
- `scripts/`: the Python scripts that cut, save captions and encode
- `main.js`, `preload.js`, `ui/`: the app window
- `tools/`: tests, which make their own recordings, and packaging. They were run on Linux and expect the app in `/tmp/app`, so change those paths to use them elsewhere

## License

MIT, see `LICENSE`. Comskip, FFmpeg and the other tools are installed separately and keep their own licenses.
