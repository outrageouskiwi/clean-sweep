'use strict';
// Everything that differs between Mac and Windows, so the rest of the app is the same on both.
const path = require('path'), os = require('os'), fs = require('fs'), fsp = fs.promises, crypto = require('crypto');
const { execFile } = require('child_process');
const WIN = process.platform === 'win32';
const HERE = WIN ? 'this PC' : 'this Mac';

// On a Mac the folder keeps the app's first name, so older settings carry over.
const dataDir = () => process.env.DVR_DATA || (WIN ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Clean Sweep')
  : path.join(os.homedir(), 'Library', 'Application Support', 'DVR Cleanup'));

// ---------- Windows tools. comskip.exe and Python come with the app. FFmpeg is downloaded when the person presses the button.
// The comskip.exe in the app was built for exactly this FFmpeg, so change them together. BtbN keeps the last build of each month for two years.
const FFMPEG = {
  url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n9.1-7-gb19b76de55-win64-gpl-shared-9.1.zip',
  sha256: '65b78c3dd8e2885e1ac98f8ff39ae04fde4d88e9373fe30f24b87a4644ff3df4', name: 'ffmpeg-9.1-comskip-9d10ec8',
};
const WINDOWS = path.join(__dirname, '..', 'windows');
const toolsDir = data => path.join(data, 'tools', FFMPEG.name);
const system = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const toolPath = data => WIN ? [toolsDir(data), system()].join(';')
  : ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
// -I keeps another Python's settings on the PC from changing this one.
const python = script => WIN ? [path.join(WINDOWS, 'python', 'python.exe'), ['-I', '-u', '-X', 'utf8', ...script]] : ['python3', script];

// Stop a tool and everything it started.
function kill(p) {
  if (WIN) execFile(path.join(system(), 'taskkill.exe'), ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else try { process.kill(-p.pid, 'SIGTERM'); } catch {}
}
const spawnOptions = WIN ? { windowsHide: true } : { detached: true };

// Where the command line reaches the running app. Windows uses a named pipe instead of a socket file.
const socketPath = data => WIN ? `\\\\.\\pipe\\cleansweep-${crypto.createHash('sha256').update(path.resolve(data).toLowerCase()).digest('hex').slice(0, 24)}` : path.join(data, 'control.sock');

// Windows does not allow these characters in a file name.
const fileName = n => WIN ? n.replace(/[<>:"|?*\x00-\x1f]/g, '') : n;

async function sha256(file) {
  const h = crypto.createHash('sha256');
  for await (const d of fs.createReadStream(file, { highWaterMark: 1 << 20 })) h.update(d);
  return h.digest('hex');
}
async function installTools(data, { download, run, onProgress }) {
  const dir = toolsDir(data), part = dir + '.partial', zip = dir + '.zip';
  await fsp.mkdir(path.dirname(dir), { recursive: true });
  try {
    await download(FFMPEG.url, zip, { onProgress });
    if (await sha256(zip) !== FFMPEG.sha256) throw new Error('The FFmpeg download is not the file that was expected, so it was thrown away.');
    await fsp.rm(part, { recursive: true, force: true });
    await fsp.mkdir(part);
    const [cmd, args] = python([path.join(__dirname, '..', 'scripts', 'unzip_ffmpeg.py'), zip, part]);
    const r = await run(cmd, args);
    if (r.code) throw new Error('FFmpeg could not be unpacked:\n' + r.stderr.slice(-1200));
    await fsp.copyFile(path.join(WINDOWS, 'comskip', 'comskip.exe'), path.join(part, 'comskip.exe'));
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await fsp.rename(part, dir);
  } finally { await fsp.rm(zip, { force: true }).catch(() => {}); await fsp.rm(zip + '.partial', { force: true }).catch(() => {}); await fsp.rm(part, { recursive: true, force: true }).catch(() => {}); }
}
module.exports = { WIN, HERE, dataDir, toolPath, python, kill, spawnOptions, socketPath, fileName, installTools };
