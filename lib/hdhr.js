'use strict';
// Reads the recordings list from an HDHomeRun. It lists and downloads.
// remove() is the one thing here that changes the HDHomeRun, and only the Delete button in the window leads to it.
const crypto = require('crypto');
const http = require('http'), https = require('https'), fs = require('fs');

function open(url, { idle = 15000, signal } = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error('Not a web address: ' + url)); }
    if (!/^https?:$/.test(u.protocol)) return reject(new Error('Not a web address: ' + url));
    const req = (u.protocol === 'https:' ? https : http).get(u, { signal, agent: false }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 4) {
        res.resume();
        return resolve(open(new URL(res.headers.location, u).href, { idle, signal }, hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${u.href} answered with error ${res.statusCode}`)); }
      resolve(res);
    });
    req.setTimeout(idle, () => req.destroy(new Error(`No answer from ${u.host}`)));
    req.on('error', reject);
  });
}

async function json(url, options) {
  const res = await open(url, options);
  const parts = [];
  for await (const c of res) parts.push(c);
  const text = Buffer.concat(parts).toString('utf8');
  try { return JSON.parse(text); }
  catch { throw new Error(`${url} did not answer with a recordings list. It began: ${text.slice(0, 200)}`); }
}

// Movies carry the category "movie"; a series ID that begins with MV is a movie too.
const isMovie = (r, s) => /^movies?$/i.test(r.Category || s.Category || '') || /^MV/.test(r.SeriesID || s.SeriesID || '');

async function list(address, now = Date.now()) {
  let u;
  const typed = String(address || '').trim();
  if (!typed) throw new Error('Choose your HDHomeRun in Settings first.');
  try { u = new URL(/^https?:\/\//i.test(typed) ? typed : 'http://' + typed); }
  catch { throw new Error('Choose your HDHomeRun in Settings first.'); }
  let storage = u.origin + '/recorded_files.json';
  try { const d = await json(u.origin + '/discover.json'); if (d && d.StorageURL) storage = d.StorageURL; }
  catch (e) { if (e.code) throw e; }           // could not connect at all
  const series = await json(storage);
  if (!Array.isArray(series)) throw new Error(storage + ' did not answer with a list.');
  const out = [], queue = series.slice(), problems = [];
  const add = (r, s = r) => {
    if (!r || !r.PlayURL) return;
    out.push({
      id: crypto.createHash('sha1').update(`${r.SeriesID || s.SeriesID}|${r.StartTime || r.RecordStartTime}|${r.Filename || r.PlayURL}`).digest('hex').slice(0, 10), from: s.EpisodesURL || storage, url: r.PlayURL, cmd: r.CmdURL || '',
      movie: isMovie(r, s), show: s.SeriesID || r.SeriesID || r.Title || '', showTitle: s.Title || r.Title || 'Untitled', title: r.Title || 'Untitled', episodeTitle: r.EpisodeTitle || '',
      episodeNumber: r.EpisodeNumber || '', category: r.Category || '', filename: r.Filename || '',
      airdate: r.OriginalAirdate || null, start: r.StartTime || r.RecordStartTime || null, channel: r.ChannelName || '',
      // How long before the scheduled start the recording begins.
      lead: r.StartTime && r.RecordStartTime && r.StartTime >= r.RecordStartTime ? r.StartTime - r.RecordStartTime : undefined,
      seconds: r.RecordEndTime && r.RecordStartTime ? r.RecordEndTime - r.RecordStartTime : null,
      recording: !!(r.RecordEndTime && r.RecordEndTime * 1000 > now),
    });
  };
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let s; (s = queue.shift());) {
      if (!s.EpisodesURL) { add(s); continue; }
      try { const eps = await json(s.EpisodesURL); (Array.isArray(eps) ? eps : []).forEach(r => add(r, s)); }
      catch (e) { problems.push(`${s.Title || 'A series'}: ${e.message}`); }
    }
  }));
  out.sort((a, b) => (b.start || 0) - (a.start || 0));
  return { recordings: out, problems };
}

// Is the recording still there? Asks for it and hangs up.
async function reach(url) {
  try { (await open(url)).destroy(); } catch (e) { throw new Error('The recording could not be reached on the HDHomeRun, so nothing was changed: ' + e.message); }
}

// After a delete: is it out of the show's own list? null when that list doesn't say.
async function gone(r) {
  try { const eps = await json(r.from); return Array.isArray(eps) ? !eps.some(x => x.PlayURL === r.url) : null; } catch { return null; }
}

// Deletes one recording for good: https://info.hdhomerun.com/info/dvr_api:deleting_recordings
function remove(cmd, again) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(cmd); } catch { return reject(new Error('The HDHomeRun gave no address for deleting this recording.')); }
    if (!/^https?:$/.test(u.protocol)) return reject(new Error('The HDHomeRun gave no address for deleting this recording.'));
    u.search += `${u.search ? '&' : '?'}cmd=delete&rerecord=${again ? 1 : 0}`;
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', agent: false, headers: { 'Content-Length': 0 } }, res => {
      res.resume();
      if (res.statusCode >= 200 && res.statusCode < 300) resolve(); else reject(new Error(`The HDHomeRun answered with error ${res.statusCode}.`));
    });
    req.setTimeout(15000, () => req.destroy(new Error(`No answer from ${u.host}`)));
    req.on('error', reject); req.end();
  });
}

async function download(url, file, { signal, onProgress }) {
  const res = await open(url, { idle: 60000, signal });
  const total = Number(res.headers['content-length']) || 0;
  if (total) {
    const s = await fs.promises.statfs(require('path').dirname(file));
    if (s.bavail * s.bsize < total * 1.05) { res.destroy(); throw new Error(`There is not enough free space on ${require('./platform').HERE} for this download.`); }
  }
  let got = 0;
  const f = await fs.promises.open(file + '.partial', 'w');
  try {
    for await (const c of res) { await f.write(c); got += c.length; onProgress(got, total); }
    await f.sync();
  } finally { await f.close(); }
  if (!got || (total && got !== total)) throw new Error('The download stopped early.');
  await fs.promises.rename(file + '.partial', file);
}

module.exports = { json, list, reach, remove, gone, download };
