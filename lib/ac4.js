'use strict';
// ATSC 3.0 channels use Dolby AC-4 sound, which released FFmpeg versions can't read or copy. A small separate FFmpeg with an AC-4
// decoder (see licenses/ac4) makes a copy of the recording with AC-3 sound and the picture untouched. Every other step works on that copy.
const fs = require('fs'), fsp = fs.promises, path = require('path');
const platform = require('./platform');
const SOURCE = path.join(__dirname, '..', 'licenses', 'ac4', 'ffmpeg-ac4 34dffa60.tar.gz');
const reader = data => process.env.DVR_AC4 || (platform.WIN ? path.join(__dirname, '..', 'windows', 'ac4', 'ac4-ffmpeg.exe') : path.join(data, 'tools', 'ac4-34dffa60-1', 'ac4-ffmpeg'));
const ready = data => fsp.access(reader(data)).then(() => true, () => false);
const PROBE = ['-probesize', '50M', '-analyzeduration', '60M'];
const UNREADABLE = "This recording can't be processed. Its sound is Dolby AC-4, and it could not be read. The recording may be copy-protected (DRM), or use a kind of AC-4 that isn't supported yet. Where a channel also has an ATSC 1.0 version, record that one instead.";
const never = () => Object.assign(new Error(UNREADABLE), { never: true });

// On Windows the reader comes with the app. On a Mac it is built from the source in the app, once.
async function install(engine, live, build) {
  if (await ready(engine.dataDir)) return;
  if (platform.WIN) throw new Error('The AC-4 reader is missing from the app folder. Extract the whole .zip again.');
  live.note = 'Setting up AC-4 sound (first time only)'; live.progress = null; engine.emit('progress');
  await build([SOURCE, reader(engine.dataDir)]);
}

// The audio tracks that hold sound. A channel can announce a track, such as a second language, and send nothing in it.
function tracks(text) {
  return [...text.matchAll(/Stream #0:\d+\[(0x[0-9a-f]+)\](?:\(\w+\))?: Audio: (\w+)[^\n]*?, (\d+) Hz, ([^,\n]+)/g)].map(m => ({ pid: m[1], codec: m[2], layout: m[4].trim() })).filter(t => !/^0 channels/.test(t.layout));
}
const size = l => /^mono/.test(l) ? 1 : /^(stereo|downmix|2 channels)/.test(l) ? 2 : 6;

async function convert(engine, live, src, out, { seconds } = {}) {
  const tool = reader(engine.dataDir), run = (args, o) => engine.run(tool, ['-hide_banner', '-nostdin', ...args], { live, ...o });
  const stopped = () => { if (live.cancelled) throw new Error('Stopped.'); };
  const head = (await run([...PROBE, '-i', src])).stderr, list = tracks(head), d = /Duration: (\d+):(\d\d):([\d.]+)/.exec(head);
  stopped();
  const total = seconds || (d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0), sound = list.filter(t => t.codec === 'ac4');
  if (!sound.length) throw never();
  // A program in 5.1 can have commercials in stereo, or the other way around. AC-3 needs one layout for the whole file, so use the largest found.
  for (const t of sound) {
    t.size = size(t.layout);
    for (const part of seconds ? [] : [0.25, 0.5, 0.75]) {
      if (t.size === 6) break;
      const r = await run([...PROBE, '-ss', String(Math.floor(total * part)), '-t', '2', '-i', src, '-map', `0:i:${t.pid}`, '-f', 'null', '-']);
      stopped();
      const m = /Audio: pcm_s16le, \d+ Hz, ([^,\n]+)/.exec(r.stderr);
      if (m) t.size = Math.max(t.size, size(m[1]));
    }
  }
  const args = list.flatMap((t, i) => ['-map', `0:i:${t.pid}`, ...(t.codec !== 'ac4' ? [`-c:a:${i}`, 'copy'] : [`-c:a:${i}`, 'ac3', `-b:a:${i}`, { 1: '128k', 2: '256k', 6: '640k' }[t.size],
    // Silence goes where sound is missing, so what follows stays in step with the picture.
    `-filter:a:${i}`, `aresample=async=1:min_hard_comp=0.02,aformat=sample_rates=48000:channel_layouts=${{ 1: 'mono', 2: 'stereo', 6: '5.1(side)' }[t.size]}`])]);
  const tmp = out + '.partial';
  try {
    const r = await run(['-v', 'verbose', '-stats', '-y', ...PROBE, ...(seconds ? ['-t', String(seconds)] : []), '-i', src, '-map', '0:v:0', '-c:v', 'copy', ...args, '-f', 'mpegts', tmp], { onText: t => {
      const m = [...t.matchAll(/time=(\d+):(\d\d):(\d\d)/g)].pop();
      if (m && total && !seconds) { live.progress = Math.min((+m[1] * 3600 + +m[2] * 60 + +m[3]) / total, 1); engine.emit('progress'); }
    } });
    stopped();
    let good = 0, bad = 0;
    for (const m of r.stderr.matchAll(/\(audio\): \d+ packets read [^;]*; (\d+) frames decoded(?:; (\d+) decode errors)?/g)) { good += +m[1]; bad += +(m[2] || 0); }
    if (good < bad || !good && r.code === 0) throw never();
    if (r.code) throw new Error('The AC-4 sound could not be converted:\n' + r.stderr.trim().slice(-800));
    await fsp.rename(tmp, out);
    return { layout: sound[0].size === 6 ? '5.1' : sound[0].size === 2 ? 'stereo' : 'mono', missing: bad / (good + bad), total };
  } finally { await fsp.rm(tmp, { force: true }).catch(() => {}); }
}
module.exports = { install, ready, convert };
