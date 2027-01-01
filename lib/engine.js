'use strict';
const { EventEmitter } = require('events');
const fs = require('fs'), fsp = fs.promises, path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn } = require('child_process');
const names = require('./names'), hdhr = require('./hdhr'), comskip = require('./comskip'), discover = require('./discover'), platform = require('./platform'), ac4 = require('./ac4'), { Subs } = require('./subs');
const { HERE } = platform;

const VIDEO = /\.(mpg|mpeg|ts)$/i;
const SETTLE_MS = 60000;     // a file must stop changing for this long before it is used
const DEFAULTS = {
  watchDir: '', reviewDir: '', libraryShows: '', libraryMovies: '', downloadDir: '', workDir: '', hdhr: '',
  nightStart: '23:00', nightEnd: '07:00', video: 'av1', audio: 'copy', format: 'mp4',
  mode: 'process',          // what Always import does with a new recording: process, or download the original
  keepHevc: true,           // leave a picture that is already HEVC as it is, unless H.264 is chosen
  cutCommercials: true, markOnly: false,   // markOnly: leave the commercials in and mark them as chapters
  checkCuts: false, autoApprove: false, keepAwake: false,
  theme: 'standard',        // colours of the app window only
  deleteWhen: 'approved',   // delete the local recording when its video is 'done', or when it is 'approved'
  minFreeGB: 20, setupDone: false,
};
// The DVR starts about a minute early. A copy that begins sooner than this may still hold the prior program.
const LEAD = 60;               // how early a recording begins, when the HDHomeRun did not say
const START_SLACK = 15;        // a copy that begins this much before the show was due may still hold the prior program
// 53, 53.5 or 0:53
const secondsOf = t => { const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(String(t)); return m ? Number(m[1] || 0) * 60 + Number(m[2]) : NaN; };
// Turns a time in the cut copy, or in the video made from it, into a time in the original, using the job's saved "What was cut".
// The pieces are joined in order, so this walks through what was kept.
const secs = c => c.split(':').reduce((a, x) => a * 60 + Number(x), 0);
// Seconds taken off the start of the first cut since it was made.
const trimmedOff = r => [...r.matchAll(/^Then ([\d.]+) more seconds/gm)].reduce((a, m) => a + Number(m[1]), 0);
const toOriginal = (j, t) => {
  if (j.options.noCut) return t;
  const r = j.report || '';
  t += trimmedOff(r);
  const cuts = [...r.matchAll(/^\s*(\d+:\d+:[\d.]+) to (\d+:\d+:[\d.]+)/gm)].map(m => [secs(m[1]), secs(m[2])]);
  const early = /everything before (\d+:\d+:[\d.]+)/.exec(r), begins = /The copy begins ([\d.]+) seconds/.exec(r);
  if (early) cuts.push([0, secs(early[1])]);
  if (!cuts.length) return NaN;
  let pos = 0, first = true;
  for (const [a, b] of cuts.sort((x, y) => x[0] - y[0])) {
    if (a - pos > 0.5) {
      if (first && begins) pos = Number(begins[1]);
      first = false;
      if (t < a - pos) return pos + t;
      t -= a - pos;
    }
    pos = Math.max(pos, b);
  }
  return (first && begins ? Number(begins[1]) : pos) + t;
};
// The other way round: where a time in the original is in the cut copy. cut: it is in a part that was left out,
// and at is then where the pieces on either side meet. at 0 with cut: it was left out at the start.
const toCopy = (j, t) => {
  const r = j.report || '';
  const cuts = [...r.matchAll(/^\s*(\d+:\d+:[\d.]+) to (\d+:\d+:[\d.]+)/gm)].map(m => [secs(m[1]), secs(m[2])]);
  const early = /everything before (\d+:\d+:[\d.]+)/.exec(r), begins = /The copy begins ([\d.]+) seconds/.exec(r);
  if (early) cuts.push([0, secs(early[1])]);
  if (!cuts.length) return null;
  cuts.sort((x, y) => x[0] - y[0]);
  let pos = 0, kept = 0, first = true, found = null;
  for (const [a, b] of [...cuts, [Infinity, Infinity]]) {
    if (a - pos > 0.5) {
      const from = first && begins ? Number(begins[1]) : pos;
      first = false;
      if (!found && t < a) found = t < from ? { at: kept, cut: true } : { at: kept + t - from, cut: false };
      kept += a - from;
    }
    if (!found && t < b && t >= a) found = { at: first ? 0 : kept, cut: true };
    pos = Math.max(pos, b);
  }
  const off = trimmedOff(r);
  if (!found) return null;
  return found.at - off < 0 ? { at: 0, cut: true } : { at: found.at - off, cut: found.cut };
};
// What the card says about leaps in the recording's clock. The time is always in the video the card's Play button opens.
function jumpNotes(j) {
  return [...(j.report || '').matchAll(/^The recording's timing jumps (\d+) seconds (ahead|back) at (\d+:\d+:\d+(?:\.\d+)?)/gm)].map(([, size, way, at]) => {
    const head = `The recording's timing jumps ${size} seconds ${way}. Part of the show may be missing there.`;
    const whole = j.options.noCut || j.options.mark || !(j.step === 'review' || j.cut);
    const video = j.step === 'review' ? 'the finished video' : whole ? 'the original' : 'the first cut';
    const p = whole ? { at: secs(at), cut: false } : toCopy(j, secs(at));
    if (!p) return `${head} Clean Sweep can't tell where that is in ${video}.`;
    if (!p.cut) return `${head} Check around ${clock(p.at)} in ${video}.`;
    if (p.at <= 0) return `${head} That spot was removed from the start, so it is not in ${video}.`;
    return `${head} That spot was cut out with the commercials. To check the join, go to ${clock(p.at)} in ${video}.`;
  });
}
const CHOICES = { video: ['av1', 'h265', 'h264'], audio: ['copy', 'aac', 'mp3', 'flac'], format: ['mp4', 'mkv'], mode: ['process', 'download'], deleteWhen: ['done', 'approved'], theme: ['standard', 'green', 'vcr', 'cable', 'teevaux'] };
const AC4_NOW = 'Its sound is Dolby AC-4, which earlier versions of Clean Sweep could not read. This version can. Press Try again.';
const POLL_MS = 30 * 60000;    // how often Always import looks for new recordings

const isDir = async p => { try { return !!p && (await fsp.stat(p)).isDirectory(); } catch { return false; } };
const exists = async p => { try { await fsp.lstat(p); return true; } catch { return false; } };
const clock = s => `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function hashFile(p) {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p, { highWaterMark: 1 << 20 }).on('data', d => h.update(d)).on('error', rej).on('end', () => res(h.digest('hex')));
  });
}

// Copy, read the copy back, and only then give it its real name. Never overwrites a different file.
async function safeCopy(from, to) {
  const want = await hashFile(from);
  if (await exists(to)) {
    if (await hashFile(to) === want) return;
    throw new Error(`A different file already has this name, so nothing was overwritten:\n${to}`);
  }
  await fsp.mkdir(path.dirname(to), { recursive: true });
  const tmp = to + '.partial';
  try {
    await fsp.rm(tmp, { force: true });
    await fsp.copyFile(from, tmp);
    if (await hashFile(tmp) !== want) throw new Error(`The copy did not match, so it was thrown away:\n${to}`);
    if (await exists(to)) throw new Error(`A file with this name appeared while copying:\n${to}`);
    await fsp.rename(tmp, to);
  } finally { await fsp.rm(tmp, { force: true }).catch(() => {}); }
}

class Engine extends EventEmitter {
  constructor({ dataDir, scriptsDir, toolPath = platform.toolPath(dataDir), settleMs = SETTLE_MS, tickMs = 5000, pollMs = POLL_MS, api }) {
    super();
    Object.assign(this, { dataDir, scriptsDir, toolPath, settleMs, tickMs, pollMs });
    this.file = path.join(dataDir, 'state.json');
    this.logFile = path.join(dataDir, 'history.jsonl');
    this.work = path.join(dataDir, 'work');
    this.subs = new Subs({ address: () => this.state.settings.hdhr, log: (event, name) => this.log(event, null, name), ...(api ? { api } : {}) });
    this.lanes = {}; this.live = new Map(); this.seen = new Map(); this.watchProblem = ''; this.pollProblem = ''; this.lowSpace = ''; this.nextPoll = 0;
  }

  // ---------- saved state
  async start() {
    await fsp.mkdir(this.work, { recursive: true });
    let s = null;
    try { s = JSON.parse(await fsp.readFile(this.file, 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') await fsp.rename(this.file, this.file + '.unreadable-' + Date.now());
    }
    s = s || {};
    const old = s.settings || {};
    // Before 1.5 a recording with AC-4 sound always stopped.
    for (const j of s.jobs || []) if (!('sound' in j) && ['error', 'never'].includes(j.hold?.kind) && /\bac-?4\b/i.test(j.hold.text)) j.hold = { kind: 'error', text: AC4_NOW };
    if ('nasShows' in old) {         // settings saved by versions before 1.2: same places, and the same rule for deleting
      Object.assign(old, { libraryShows: old.nasShows, libraryMovies: old.nasMovies, deleteWhen: 'done', setupDone: true });
      for (const j of s.jobs || []) if (j.step === 'review') j.cleaned = true;
    }
    // Before 1.2.2 one setting covered every Always import show. Each show starts with what that setting was.
    for (const k in s.auto || {}) if (typeof s.auto[k] === 'string') s.auto[k] = { title: s.auto[k], mode: old.mode || DEFAULTS.mode };
    for (const j of s.jobs || []) if (j.review?.mp4) { j.review.video = j.review.mp4; delete j.review.mp4; }
    for (const k in old) if (!(k in DEFAULTS)) delete old[k];
    this.state = { auto: s.auto || {}, fetched: s.fetched || {}, settings: { ...DEFAULTS, ...old }, known: s.known || {}, jobs: s.jobs || [], showNames: s.showNames || {}, comskip: s.comskip || {} };
    // Clear pieces left by a step that was interrupted.
    for (const j of this.state.jobs) delete j.dropping;
    for (const j of this.state.jobs) await fsp.rm(path.join(this.dir(j), 'tmp'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await fsp.rm(path.join(this.dataDir, 'clips'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    this.timer = setInterval(() => this.tick(), this.tickMs);
    await this.tick();
  }

  // Each recording keeps the work folder it started in, so changing the setting never strands one.
  dir(j) { return path.join(j.work || this.work, j.id); }

  log(event, j, detail = '') {
    const line = { at: new Date().toISOString(), event, name: j?.name || '', detail };
    try { fs.appendFileSync(this.logFile, JSON.stringify(line) + '\n'); } catch {}
  }
  async history(limit = 200) {
    let text = ''; try { text = await fsp.readFile(this.logFile, 'utf8'); } catch {}
    return text.trim().split('\n').filter(Boolean).slice(-limit).reverse().flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
  }

  save() {
    const text = JSON.stringify(this.state, null, 1);
    fs.writeFileSync(this.file + '.new', text);
    fs.renameSync(this.file + '.new', this.file);
    this.emit('change');
  }

  stop() {
    this.stopping = true;
    clearInterval(this.timer);
    for (const l of this.live.values()) l.cancel();
    this.clipping?.live.cancel();
  }

  view() {
    return {
      settings: this.state.settings, installing: this.installing ?? null, deleting: this.deleting || null, auto: this.state.auto, pollProblem: this.pollProblem, lowSpace: this.lowSpace, watchProblem: this.watchProblem, night: this.isNight(),
      comskip: this.state.comskip, comskipKeys: comskip.KEYS,
      existing: Object.values(this.state.known).filter(k => k === 'existing').length,
      jobs: this.state.jobs.map(j => ({
        ...j, running: this.live.has(j.id), progress: this.live.get(j.id)?.progress ?? null,
        note: this.live.get(j.id)?.note || '', keepsPicture: this.keepsPicture(j), removable: this.canDropMany(j), hasOriginal: !j.cleaned, hasCut: !!j.cut, jumps: jumpNotes(j), redoable: j.step === 'review' && this.canRedo(j), nameReady: names.complete(j.meta), target: names.relBase(j.meta, j.name),
      })),
    };
  }

  job(id) { const j = this.state.jobs.find(x => x.id === id); if (!j) throw new Error('That recording is no longer in the list.'); return j; }
  idle(j) { if (this.live.has(j.id)) throw new Error('This recording is being worked on. Try again when the step ends.'); return j; }

  // ---------- settings
  async findDevices() { return discover.find(hdhr.json); }

  async setSettings(change) {
    const next = { ...this.state.settings };
    for (const [k, v] of Object.entries(change)) {
      if (!Object.hasOwn(DEFAULTS, k)) throw new Error(`There is no setting called ${k}.`);
      const kind = typeof DEFAULTS[k], text = String(v).trim();
      if (kind === 'boolean') { if (!/^(true|false)$/.test(text)) throw new Error(`${k} needs to be true or false.`); next[k] = text === 'true'; }
      else if (kind === 'number') { if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`${k} needs to be a number.`); next[k] = Number(text); }
      else next[k] = text;
      if (/Dir$|^library/.test(k) && text && !path.isAbsolute(text)) throw new Error(`${k} needs the full path of a folder.`);
    }
    for (const k of ['nightStart', 'nightEnd']) if (!/^\d\d:\d\d$/.test(next[k])) throw new Error('Times need to look like 23:00.');
    for (const k in CHOICES) if (!CHOICES[k].includes(next[k])) throw new Error(`${k} needs to be one of: ${CHOICES[k].join(', ')}.`);
    const real = async p => { try { return await fsp.realpath(p); } catch { return p; } };
    const review = next.reviewDir && await real(next.reviewDir);
    for (const k of ['libraryShows', 'libraryMovies']) if (review && next[k] && await real(next[k]) === review) throw new Error('The review folder and the library folder need to be different folders.');
    if (next.watchDir) for (const k of ['downloadDir', 'workDir']) if (next[k] && await real(next[k]) === await real(next.watchDir)) throw new Error('The watch folder needs to be separate, because recordings that appear there are processed.');
    const moved = next.watchDir !== this.state.settings.watchDir;
    if (moved) {
      // Files already in a newly chosen folder are left alone until told otherwise.
      const known = {};
      if (next.watchDir) for (const f of await this.watchFiles(next.watchDir)) known[f.key] = 'existing';
      this.state.known = known; this.seen.clear();
    }
    if (next.hdhr !== this.state.settings.hdhr || next.downloadDir !== this.state.settings.downloadDir) this.nextPoll = 0;
    this.state.settings = next;
    this.save(); this.tick();
  }

  // Used from the next cut on. Recordings already cut stay as they are until they are cut again.
  setComskip(values) { this.state.comskip = comskip.check(values); this.save(); }

  recut(id) {
    const j = this.idle(this.job(id));
    if (!['cut', 'captions', 'encode'].includes(j.step)) throw new Error('This recording can no longer be cut again.');
    if (j.cleaned && !j.url) throw new Error('The original is gone, so it can not be cut again.');
    Object.assign(j, { step: j.cleaned ? 'download' : 'cut', hold: null, cleaned: false }); j.options = { ...(this.marking() ? { mark: true } : {}), ...(j.options.gaps ? { gaps: true } : {}) }; j.cut = null;
    this.save(); this.tick();
  }

  marking() { return this.state.settings.cutCommercials && this.state.settings.markOnly; }

  isNight(d = new Date()) {
    const min = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const a = min(this.state.settings.nightStart), b = min(this.state.settings.nightEnd), n = d.getHours() * 60 + d.getMinutes();
    return a === b ? true : a < b ? n >= a && n < b : n >= a || n < b;
  }

  // ---------- watch folder
  async watchFiles(dir) {
    const out = [];
    for (const name of await fsp.readdir(dir)) {
      if (name.startsWith('.') || !VIDEO.test(name) || / - no commercials\.[^.]+$/i.test(name)) continue;
      const p = path.join(dir, name);
      let st; try { st = await fsp.lstat(p); } catch { continue; }
      if (st.isFile() && st.size) out.push({ path: p, name, size: st.size, mtime: st.mtimeMs, key: `${name}|${st.size}|${Math.round(st.mtimeMs)}` });
    }
    return out;
  }

  async scan() {
    const dir = this.state.settings.watchDir;
    this.watchProblem = '';
    if (!dir) return;
    let files;
    try { files = await this.watchFiles(dir); }
    catch (e) { this.watchProblem = `The watch folder can't be read right now (${e.code || e.message}).`; return; }
    if (dir !== this.state.settings.watchDir) return;
    const now = Date.now();
    for (const f of files) {
      if (this.state.known[f.key]) continue;
      const s = this.seen.get(f.name);
      if (!s || s.key !== f.key) { this.seen.set(f.name, { key: f.key, since: now }); continue; }
      if (now - s.since < this.settleMs) continue;
      this.seen.delete(f.name);
      this.addWatched(f);
    }
  }

  // keep: a file the person opened by hand is never deleted, whatever the settings say.
  addWatched(f, keep = false) {
    this.state.known[f.key] = 'taken';
    if (this.state.jobs.some(j => j.step !== 'done' && j.original?.path === f.path && j.original.size === f.size)) return;
    this.add({ source: 'watch', ...(keep ? { keep } : {}), name: f.name, original: { path: f.path, size: f.size, mtime: f.mtime }, step: 'cut', meta: names.fromFilename(f.name) });
  }

  // Process a file that is not in the watch folder.
  async addFile(file, keep = false) {
    const p = path.resolve(file), name = path.basename(p);
    if (!VIDEO.test(name)) throw new Error('Only .mpg, .mpeg and .ts recordings can be processed.');
    let st; try { st = await fsp.lstat(p); } catch { throw new Error('File not found: ' + p); }
    if (!st.isFile()) throw new Error('This is not a file: ' + p);
    this.addWatched({ path: p, name, size: st.size, mtime: st.mtimeMs, key: `${name}|${st.size}|${Math.round(st.mtimeMs)}` }, keep);
    this.tick();
  }

  async processExisting() {
    for (const f of await this.watchFiles(this.state.settings.watchDir)) if (this.state.known[f.key] === 'existing') this.addWatched(f);
    for (const k in this.state.known) if (this.state.known[k] === 'existing') delete this.state.known[k];
    this.save(); this.tick();
  }

  add(j) {
    j.meta.raw = j.meta.title;
    const known = this.state.showNames[j.meta.title];
    if (known && j.meta.kind === 'show') Object.assign(j.meta, known);
    const s = this.state.settings;
    if (!s.cutCommercials && !j.saveTo) { j.options = { noCut: true }; if (j.step === 'cut') j.step = 'captions'; }
    else if (this.marking() && !j.saveTo) j.options = { mark: true };
    this.state.jobs.push({ id: crypto.randomUUID(), created: Date.now(), options: {}, hold: null, encodeNow: false,
      work: s.workDir ? path.join(s.workDir, 'Clean Sweep work') : this.work, ...j });
    this.log(j.saveTo ? 'download' : 'added', j, j.source === 'hdhr' ? `from the HDHomeRun, ${j.auto ? 'by Always import' : 'picked by hand'}` : j.original.path);
    this.save();
  }

  // ---------- HDHomeRun
  async listHdhr() {
    const r = await hdhr.list(this.state.settings.hdhr);
    const have = new Map(this.state.jobs.filter(j => j.url).map(j => [j.rec || j.url, j.step === 'done' ? (j.saveTo ? 'Original downloaded' : 'Imported before') : 'In the queue']));
    r.recordings.forEach(x => { x.have = have.get(x.id) || have.get(x.url) || ''; });
    this.listed = new Map(r.recordings.map(x => [x.id, x]));
    return r;
  }

  // Shows marked Always import. Recordings already on the HDHomeRun are left for the user to pick.
  // on: false takes the show off the list, 'process' or 'download' says what to do with it, true uses the choice made in setup.
  async setAuto(showId, on) {
    if (!on) { delete this.state.auto[showId]; this.save(); return; }
    const have = this.state.auto[showId], mode = CHOICES.mode.includes(on) ? on : have?.mode || this.state.settings.mode;
    if (have) { have.mode = mode; this.save(); this.nextPoll = 0; this.tick(); return; }
    if (!this.listed) await this.listHdhr();
    const rs = [...this.listed.values()].filter(r => r.show === showId);
    if (!rs.length) throw new Error('That show is not in the HDHomeRun list.');
    for (const r of rs) if (!r.recording) this.state.fetched[r.id] = 1;
    this.state.auto[showId] = { title: rs[0].showTitle, mode };
    this.log('always import', null, rs[0].showTitle);
    this.save();
  }

  async poll(force) {
    if (!Object.keys(this.state.auto).length || (!force && Date.now() < this.nextPoll) || this.polling) return;
    this.polling = true; this.nextPoll = Date.now() + this.pollMs;
    try {
      const { recordings } = await this.listHdhr(); this.pollProblem = '';
      const fresh = recordings.filter(r => this.state.auto[r.show] && !r.recording && !this.state.fetched[r.id]);
      const ids = mode => fresh.filter(r => this.state.auto[r.show].mode === mode).map(r => r.id), originals = ids('download');
      const done = this.importHdhr(ids('process'), { auto: true });
      if (originals.length && !this.state.settings.downloadDir) this.pollProblem = 'New originals are waiting. Choose a folder for original recordings first.';
      else if (originals.length) done.push(...this.importHdhr(originals, { original: true, auto: true }));
      for (const id of done) this.state.fetched[id] = 1;
      if (done.length) this.save();
    } catch (e) { this.pollProblem = `Always import could not read the HDHomeRun: ${e.message}`; this.nextPoll = Date.now() + Math.min(this.pollMs, 5 * 60000); }
    finally { this.polling = false; }
  }

  // Deleting from the HDHomeRun. Only from the window, and only after the person confirms it there.
  // What to tell the person about one recording. stop: why it can't be deleted now. warning: what would be lost.
  async aboutDeleting(r) {
    const js = this.state.jobs.filter(j => j.rec === r.id || j.url === r.url);
    let filed = false, saved = false, lost = false;
    for (const j of js) if (j.step === 'done' && j.stored && !await exists(j.stored)) lost = true; else if (j.step === 'done' && j.stored) { if (j.saveTo) saved = true; else filed = true; }
    const name = [r.title, r.episodeNumber, r.episodeTitle].filter(Boolean).join(' · ');
    return { id: r.id, name, start: r.start, channel: r.channel, filed, working: js.some(j => j.step !== 'done'),
      stop: r.recording ? 'This one is still being recorded.' : js.some(j => j.step === 'download') ? 'This recording is being downloaded. Try again when that is done.' : '',
      warning: filed ? '' : saved ? `The original was downloaded to ${HERE}, but there is no finished video of it in your library.`
        : lost ? "Its finished file can't be found right now. The drive may not be connected." : js.some(j => j.step !== 'done') ? 'Its finished video is not in your library yet.' : 'Clean Sweep has no record of a finished video of it in your library.' };
  }
  async deleteInfo(id) {
    const r = (await this.listHdhr()).recordings.find(x => x.id === id);
    if (!r) throw new Error('That recording is no longer on the HDHomeRun.');
    const info = await this.aboutDeleting(r);
    if (info.stop) throw new Error(info.stop);
    return info;
  }
  // Sends the delete for one recording, then looks in the HDHomeRun's list to see that it is gone.
  async deleteOne(r, name, again) {
    await hdhr.remove(r.cmd, again === true);
    this.log('deleted from the HDHomeRun', null, name);
    for (const j of this.state.jobs) if (j.rec === r.id || j.url === r.url) Object.assign(j, { url: null, offHdhr: true });
    this.save();
    let gone = await hdhr.gone(r);
    if (gone === null) {          // the show's own list may go away with its last recording, so look at the whole list
      const all = await this.listHdhr().catch(() => null);
      if (!all || all.problems?.some(p => p.startsWith(r.showTitle + ':'))) throw new Error("The HDHomeRun accepted the request, but its list couldn't be read to check that the recording is gone. Press Refresh to look again.");
      gone = !all.recordings.some(x => x.id === r.id);
    }
    if (!gone) throw new Error('The HDHomeRun accepted the request, but the recording is still in its list. Press Refresh to look again.');
  }
  async deleteHdhr(id, again) {
    const info = await this.deleteInfo(id);
    await this.deleteOne(this.listed.get(id), info.name, again);
    return info.name;
  }

  // Several at once. The window lists every recording first, and the person types how many.
  async deleteList(ids) {
    const all = new Map((await this.listHdhr()).recordings.map(r => [r.id, r])), out = [];
    for (const id of new Set(ids)) {
      const r = all.get(id);
      if (!r) continue;
      const a = await this.aboutDeleting(r);
      out.push({ ...a, stop: a.stop || (a.working ? 'Clean Sweep is still working on this one, or it is waiting for your review.' : '') });
    }
    return out;
  }
  // typed: the number the person typed. risky: the ones they agreed to delete without a finished video.
  // One at a time, and it stops at the first thing that is not as expected.
  async deleteMany(ids, { typed, risky = [], again = false } = {}) {
    if (this.deleting) throw new Error('Recordings are already being deleted.');
    if (!ids.length || new Set(ids).size !== ids.length || Number(typed) !== ids.length) throw new Error('The number typed does not match the number of recordings, so nothing was deleted.');
    const d = this.deleting = { done: 0, total: ids.length, name: '', stopped: false }, gone = [];
    let problem = '';
    try {
      const infos = new Map((await this.deleteList(ids)).map(x => [x.id, x])), ok = new Set(risky);
      const recs = new Map(ids.map(id => [id, this.listed.get(id)]));
      for (const id of ids) {          // check all of them before deleting any
        const x = infos.get(id);
        if (!x) throw new Error('One of these recordings is no longer on the HDHomeRun, so nothing was deleted. Go back and look at the list again.');
        if (x.stop) throw new Error(`${x.name}: ${x.stop} Nothing was deleted.`);
        if (x.warning && !ok.has(id)) throw new Error(`${x.name}: ${x.warning} Nothing was deleted.`);
      }
      for (const id of ids) {
        if (d.stopped || this.stopping) break;
        d.name = infos.get(id).name; this.emit('progress');
        try {          // look again: something may have started on it since the check above
          const x = await this.aboutDeleting(recs.get(id));
          if (x.stop || x.working || (x.warning && !ok.has(id))) throw new Error((x.stop || x.warning) + ' It was not deleted.');
          await this.deleteOne(recs.get(id), d.name, again); } catch (e) { problem = `${d.name}: ${e.message}`; break; }
        gone.push(id); d.done++; this.emit('progress');
      }
    } finally { this.deleting = null; this.emit('progress'); }
    return { gone, total: ids.length, problem, stopped: d.stopped };
  }
  stopDeleting() { if (this.deleting) this.deleting.stopped = true; }

  importHdhr(ids, { original = false, auto = false } = {}) {
    const saveTo = this.state.settings.downloadDir, taken = [];
    if (original && !saveTo) throw new Error('Choose a folder for original recordings in Settings first.');
    for (const id of ids) {
      const r = this.listed?.get(id);
      if (!r || r.recording || this.state.jobs.some(j => (j.rec === r.id || j.url === r.url) && j.step !== 'done')) continue;
      let name = platform.fileName(path.basename((r.filename || '').replace(/\\/g, '/')));
      name = VIDEO.test(name) && !name.startsWith('.') ? name : (names.clean(`${r.title} ${r.episodeNumber}`) || 'Recording') + '.mpg';
      taken.push(id);
      this.add({ source: 'hdhr', name, url: r.url, rec: r.id, lead: r.lead, ...(auto ? { auto } : {}), ...(original ? { saveTo } : {}), seconds: r.seconds, step: 'download', meta: names.fromHdhr(r) });
    }
    this.tick();
    return taken;
  }

  // ---------- what the user decides
  setMeta(id, m) {
    const j = this.idle(this.job(id)), was = j.meta;
    const int = v => (v === '' || v === null || v === undefined || !/^\d+$/.test(String(v)) ? null : Number(v));
    const next = { kind: ['show', 'movie'].includes(m.kind) ? m.kind : null, title: names.clean(m.title), season: int(m.season), episode: int(m.episode), year: int(m.year) };
    if (!next.title) throw new Error('The title is empty.');
    return this.renameReview(j, next).then(() => {
      if (next.kind === 'show') {
        const raw = next.raw = was.raw || was.title;
        this.state.showNames[raw] = { title: next.title, year: next.year };
      }
      j.meta = next;
      if (j.hold?.kind === 'error') j.hold = null;
      this.save(); this.tick();
    });
  }

  async renameReview(j, meta) {
    if (j.step !== 'review' || !j.review) return;
    const base = path.join(j.review.root, names.relBase(meta, j.name)), old = j.review;
    const ext = path.extname(old.video);
    if (base + ext === old.video) return;
    const pairs = [[old.video, base + ext]];
    if (old.srt) pairs.push([old.srt, base + '.en.srt']);
    for (const [a, b] of pairs) {
      if (!await exists(a)) throw new Error('This file is missing from the review folder:\n' + a);
      if (await exists(b)) throw new Error('A file with that name is already there:\n' + b);
    }
    await fsp.mkdir(path.dirname(base), { recursive: true });
    for (const [a, b] of pairs) await fsp.rename(a, b);
    j.review = { root: old.root, video: base + ext, srt: old.srt ? base + '.en.srt' : null };
    await this.prune(path.dirname(old.video), old.root);
  }

  // Cut again from where the show starts. from 'copy': the time was read from the first cut (or the finished video), else from the original.
  // The first cut is trimmed where it is still here. Otherwise the original is cut again, and downloaded again if it is gone.
  restart(j, text, from) {
    if (j.options.mark) throw new Error('Commercials are only marked in this one, so nothing is removed from its start.');
    const t = secondsOf(text);
    if (!(t > 0 && t < 36000)) throw new Error('Type where the show starts, in seconds, such as 53, or as minutes and seconds, such as 0:53.');
    if (from === 'copy' && j.cut && fs.existsSync(j.cut)) {
      Object.assign(j, { step: 'cut', options: { ...j.options, trim: t } });
      return { at: t, again: false };
    }
    const n = from === 'copy' ? Math.round(toOriginal(j, t) * 100) / 100 : t;
    if (Number.isNaN(n)) throw new Error('What was cut is not saved for this recording, so give the time in the original instead.');
    const here = !j.cleaned && (j.source === 'watch' || fs.existsSync(path.join(this.dir(j), j.name)));
    if (!here && !j.url) throw new Error('The original is gone, so it can not be cut again.');
    Object.assign(j, { step: here ? 'cut' : 'download', report: '', cleaned: false, options: { start: n, ...(j.options.gaps ? { gaps: true } : {}) } });
    return { at: n, again: !here };
  }

  decide(id, choice, seconds, from) {
    const j = this.idle(this.job(id)), h = j.hold;
    if (!h) return;
    if (choice === 'start') {
      const r = this.restart(j, seconds, from);
      j.hold = null; this.save(); this.tick();
      return r;
    } else if (choice === 'nosrt' && h.kind === 'oddcaptions') {
      const src = j.options.noCut || j.options.mark ? path.join(this.dir(j), j.name) : j.cut;
      fs.rmSync(src.replace(/\.[^.]+$/, '.en.srt'), { force: true });
      j.options.noCaptions = true; j.step = 'encode';
    } else if (choice === 'accept') {
      if (h.kind === 'start') j.step = 'captions';
      if (h.kind === 'nocut') { j.options.noCut = true; j.step = 'captions'; }
      if (h.kind === 'nocaptions') { j.options.noCaptions = true; j.step = 'encode'; }
      if (h.kind === 'short') j.step = j.options.noCut ? 'captions' : 'cut';
      if (h.kind === 'preview') { j.options.checked = true; j.step = 'captions'; }
      if (h.kind === 'oddcaptions') j.step = 'encode';
      if (h.kind === 'srtgone') j.review.srt = null;
      if (h.kind === 'sound') j.options.gaps = true;
    }                                          // 'retry' just clears the hold
    j.hold = null;
    this.save(); this.tick();
  }

  // A finished video with a wrong start.
  canRedo(j) { return !j.options.mark && (!!j.url || !j.cleaned || !!j.cut); }
  async redo(id, seconds, from) {
    const j = this.idle(this.job(id));
    if (j.step !== 'review' || !this.canRedo(j)) throw new Error('The recording is gone, so this one can not be done again.');
    const old = j.review, next = { ...j }, r = this.restart(next, seconds, from);
    if (r.again) await hdhr.reach(j.url);          // before the finished video is deleted
    this.idle(j);
    if (j.step !== 'review') throw new Error('This recording has already moved on.');
    Object.assign(j, next, { hold: null, review: null, warning: '', encodeNow: false });
    for (const p of [old.video, old.srt]) if (p) await fsp.rm(p, { force: true });
    await this.prune(path.dirname(old.video), old.root);
    this.save(); this.tick();
    return r;
  }

  encodeNow(id) {
    for (const j of this.state.jobs) if (id ? j.id === id : j.step === 'encode') j.encodeNow = true;
    this.save(); this.tick();
  }

  approve(id) {
    const j = this.idle(this.job(id));
    if (j.step !== 'review') return;
    if (!names.complete(j.meta)) throw new Error('Fill in the name first, so Jellyfin and Plex can recognize it.');
    const root = this.libraryRoot(j);
    if (!root) throw new Error(`Choose the library folder for ${j.meta.kind === 'movie' ? 'movies' : 'TV shows'} in Settings first.`);
    j.step = 'approve'; this.save(); this.tick();
  }
  libraryRoot(j) { return this.state.settings[j.meta.kind === 'movie' ? 'libraryMovies' : 'libraryShows']; }

  approveAll() { let n = 0; for (const j of [...this.state.jobs]) if (j.step === 'review' && !j.hold && !this.live.has(j.id) && names.complete(j.meta) && this.libraryRoot(j)) { this.approve(j.id); n++; } return n; }

  // Drop a recording. A file in the watch folder stays; a downloaded copy goes (it is still on the HDHomeRun).
  // Takes unfinished recordings off the list in one go. Never touches the HDHomeRun, the watch folder or a finished video.
  // Left alone: anything finished or waiting for review, and a recording that is gone from the HDHomeRun, since the local copy may be the last one.
  canDropMany(j) { return ['download', 'cut', 'captions', 'encode'].includes(j.step) && !j.review && !j.offHdhr && !j.dropping; }
  async dropMany(ids) {
    const want = new Set(ids), js = this.state.jobs.filter(j => want.has(j.id) && this.canDropMany(j));
    for (const j of js) j.dropping = true;          // none of them starts while the others are being removed
    if (js.some(j => this.clipping?.id === j.id)) await this.closeClip();
    await Promise.all(js.map(j => { const l = this.live.get(j.id); l?.cancel(); return l?.done; }));
    const gone = new Set();
    try {
      for (const j of js) { await this.forget(j); gone.add(j); }
    } finally {
      for (const j of js) delete j.dropping;
      this.state.jobs = this.state.jobs.filter(j => !gone.has(j));
      this.save(); this.tick();
    }
    return gone.size;
  }
  // Removes the local pieces of one job. Always import won't bring the same recording back; picking it by hand still does.
  async forget(j) {
    await fsp.rm(this.dir(j), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (j.saveTo && j.step === 'download') await fsp.rm(path.join(j.saveTo, j.name + '.partial'), { force: true });
    if (j.rec) this.state.fetched[j.rec] = 1;
    if (j.step !== 'done') this.log('removed', j, j.step === 'review' ? 'the finished video was deleted' : '');
  }

  async drop(id) {
    const j = this.job(id), l = this.live.get(id);
    if (this.clipping?.id === id) await this.closeClip();
    if (['deliver', 'approve'].includes(j.step) && l) throw new Error('The finished files are being moved. Try again in a moment.');
    j.dropping = true;
    if (l) { l.cancel(); await l.done; }
    if (j.review && j.step !== 'done') {
      for (const p of [j.review.video, j.review.srt]) if (p) await fsp.rm(p, { force: true });
      await this.prune(path.dirname(j.review.video), j.review.root);
    }
    await this.forget(j);
    this.state.jobs = this.state.jobs.filter(x => x !== j);
    this.save();
  }

  clearDone() { this.state.jobs = this.state.jobs.filter(j => j.step !== 'done'); this.save(); }

  async playable(id, which) {
    const j = this.job(id);
    const p = which === 'result' ? j.review?.video : which === 'cut' ? j.cut : j.original?.path || path.join(this.dir(j), j.name);
    if (!p || !await exists(p)) throw new Error('That file is not there.');
    return p;
  }

  // ---------- the work
  tick() {
    if (this.stopping || !this.state) return Promise.resolve();
    if (!this.ticking) this.ticking = this.scan().then(() => { this.poll(); return this.checkSpace(); }).catch(e => { this.watchProblem = e.message; }).then(() => {
      this.ticking = null; this.launch(); this.emit('change');
    });
    return this.ticking;
  }

  // New downloads, cuts and encodes wait while the disk they use is nearly full. Finishing and approving free space, so they go on.
  async checkSpace() {
    const need = this.state.settings.minFreeGB; this.lowSpace = '';
    if (!need) return;
    for (const p of [this.state.settings.workDir || this.work]) {
      try {
        const s = await fsp.statfs(p), free = s.bavail * s.bsize / 1e9;
        if (free < need) this.lowSpace = `Paused: ${free.toFixed(1)} GB is free where recordings are worked on, and the limit in Settings is ${need} GB.`;
      } catch {}
    }
  }

  launch() {
    if (this.stopping) return;
    const lanes = {
      download: j => j.step === 'download', process: j => j.step === 'cut' || j.step === 'captions',
      encode: j => j.step === 'encode' && (j.encodeNow || this.keepsPicture(j) || this.isNight()), move: j => j.step === 'deliver' || j.step === 'approve',
    };
    for (const [lane, fits] of Object.entries(lanes)) {
      if (this.lanes[lane] || (this.lowSpace && lane !== 'move')) continue;
      const j = this.state.jobs.find(x => !x.hold && !x.dropping && !this.live.has(x.id) && fits(x));
      if (!j) continue;
      this.lanes[lane] = true;
      const abort = new AbortController();
      const live = { progress: null, note: '', cancelled: false, signal: abort.signal, cancel: () => { live.cancelled = true; abort.abort(); live.kill?.(); } };
      this.live.set(j.id, live);
      const step = j.step;
      live.done = this['do_' + step](j, live).catch(e => {
        if (!live.cancelled) { j.hold = { kind: e.never ? 'never' : 'error', text: e.message }; this.log('stopped', j, e.message); }
      }).then(async () => {
        await fsp.rm(path.join(this.dir(j), 'tmp'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
        this.live.delete(j.id); this.lanes[lane] = false;
        if (this.stopping || !this.state.jobs.includes(j)) return;
        this.settle(j, step);
        this.save();
        if (j.hold && !live.cancelled) this.emit('attention', j);
        if (j.step === 'review' && step === 'deliver') this.emit('ready', j);
        setImmediate(() => this.launch());
      });
    }
  }

  // Set and forget: a finished video goes straight on. Anything that looks off still waits for the user.
  settle(j, step) {
    const s = this.state.settings;
    if (j.hold && j.hold.kind !== 'error') this.log('looks off', j, j.hold.text);
    if (!s.autoApprove) return;
    if (step === 'deliver' && j.step === 'review' && !j.hold && !j.report?.includes("The recording's timing jumps") && names.complete(j.meta) && this.libraryRoot(j)) j.step = 'approve';
  }

  // A picture that is already HEVC is not encoded again, unless H.264 was chosen. That takes a moment, so it doesn't wait for the night.
  keepsPicture(j) { return j.picture === 'hevc' && this.state.settings.keepHevc && this.state.settings.video !== 'h264'; }

  busy() { return this.live.size > 0 || this.state.jobs.some(j => !j.hold && !['review', 'done'].includes(j.step)); }
  encoding() { return [...this.live.keys()].some(id => this.state.jobs.find(j => j.id === id)?.step === 'encode'); }

  env(extra) { return { ...process.env, PATH: this.toolPath, LANG: 'en_US.UTF-8', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', ...extra }; }

  // Runs a tool in its own process group, so stopping it also stops whatever it started.
  run(cmd, args, { live, env, cwd, onText } = {}) {
    return new Promise((resolve, reject) => {
      const p = spawn(cmd, args, { cwd, env: env || this.env(), ...platform.spawnOptions, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      p.stdout.setEncoding('utf8').on('data', d => { stdout += d; onText?.(d); });
      p.stderr.setEncoding('utf8').on('data', d => { stderr = (stderr + d).slice(-6000); onText?.(d); });
      if (live) live.kill = () => platform.kill(p);
      if (live?.cancelled) live.kill();
      p.on('error', e => reject(new Error(e.code === 'ENOENT' ? `${cmd} was not found on ${HERE}. See Settings.` : e.message)));
      p.on('close', code => { if (live) live.kill = null; const text = t => t.replace(/\r\n/g, '\n'); resolve({ code, stdout: text(stdout), stderr: text(stderr) }); });
    });
  }

  async script(j, live, name, args, onText) {
    const dir = this.dir(j), tmp = path.join(dir, 'tmp');
    await fsp.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await fsp.mkdir(tmp, { recursive: true });
    const r = await this.run(...platform.python([path.join(this.scriptsDir, name), ...args]), { live, cwd: dir, env: this.env({ TMPDIR: tmp }), onText });
    if (live.cancelled) throw new Error('Stopped.');
    if (r.code !== 0) {
      const m = r.stderr.match(/STOPPED: ([\s\S]*)$/);
      throw new Error((m ? m[1] : r.stderr || r.stdout || 'It stopped without saying why.').trim().slice(-1500));
    }
    return r.stdout;
  }

  async length(p) {
    const r = await this.run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]);
    return parseFloat(r.stdout) || null;
  }

  // The scripts read a watched recording where it is, but name what they make as if it were in the work folder.
  async input(j) {
    const dir = this.dir(j), p = path.join(dir, j.name);
    await this.makeDir(j);
    if (j.source === 'watch') {
      let st; try { st = await fsp.stat(j.original.path); } catch { throw new Error('The recording is no longer in the watch folder:\n' + j.original.path); }
      if (st.size !== j.original.size) throw new Error('The recording changed after it was picked up. Remove it from the list, and it will be picked up again.');
    } else if (!await exists(p)) { j.step = 'download'; throw new Error('The downloaded recording is missing. Try again to download it once more.'); }
    return p;
  }
  // A recording with AC-4 sound is read from its copy with AC-3 sound instead.
  real(j, p) { return p !== path.join(this.dir(j), j.name) ? p : j.sound && fs.existsSync(this.soundFile(j)) ? this.soundFile(j) : this.untouched(j, p); }
  soundFile(j) { return path.join(this.dir(j), j.name.replace(/\.[^.]+$/, '') + ' - AC-3 sound.ts'); }
  untouched(j, p) { return j.source === 'watch' && p === path.join(this.dir(j), j.name) ? j.original.path : p; }

  // A work drive that is not connected must not turn into a new folder on this computer.
  async makeDir(j) {
    if (j.work && j.work !== this.work && !await isDir(path.dirname(j.work))) throw new Error("The folder for work in progress can't be reached:\n" + path.dirname(j.work));
    await fsp.mkdir(this.dir(j), { recursive: true });
  }

  async do_download(j, live) {
    const dir = j.saveTo || this.dir(j), p = path.join(dir, j.name);
    if (j.saveTo) {
      if (!await isDir(dir)) throw new Error("The folder for original recordings can't be reached:\n" + dir);
      if (await exists(p)) throw new Error('A file with this name is already there, so nothing was downloaded:\n' + p);
    } else await this.makeDir(j);
    await hdhr.download(j.url, p, { signal: live.signal, onProgress: (got, total) => {
      live.progress = total ? got / total : null; live.note = `${(got / 1e9).toFixed(2)} GB${total ? ` of ${(total / 1e9).toFixed(2)} GB` : ''}`; this.emit('progress');
    } });
    const got = await this.length(p);
    if (j.saveTo) {
      if (j.seconds && got && got < j.seconds * 0.95) j.warning = `This file is ${clock(got)} long, but the HDHomeRun says the recording is ${clock(j.seconds)}.`;
      Object.assign(j, { step: 'done', stored: p }); this.log('original saved', j, p);
      return;
    }
    j.step = j.options.noCut ? 'captions' : 'cut';
    if (j.seconds && got && got < j.seconds * 0.95)
      Object.assign(j, { step: 'download', hold: { kind: 'short', text: `The download is ${clock(got)} long, but the HDHomeRun says the recording is ${clock(j.seconds)}.` } });
  }

  // Is this something FFmpeg can work with? Asked before anything else reads the recording, so the person gets this answer and not FFmpeg's.
  // Gives false if the person has to decide something first.
  async prepare(j, file, live) {
    const r = await this.run('ffprobe', ['-v', 'error', '-show_entries', 'format=format_name:stream=codec_name', '-of', 'default=nw=1', this.real(j, file)]);
    if (!/^format_name=(mpegts|mpeg)$/m.test(r.stdout)) throw new Error("This file can't be read as a .ts or .mpg recording. Copy-protected (DRM) recordings can't be processed.");
    if (!/^codec_name=ac4$/m.test(r.stdout)) return true;
    j.sound = {};
    const src = this.untouched(j, file), disk = await fsp.statfs(this.dir(j)).catch(() => null), need = (await fsp.stat(src)).size * 1.1;
    if (disk && disk.bavail * disk.bsize < need) throw new Error(`There is not enough free space to convert the AC-4 sound. It needs ${(need / 1e9).toFixed(1)} GB where recordings are worked on.`);
    await ac4.install(this, live, args => this.script(j, live, 'build_ac4.py', args));
    live.note = 'Converting AC-4 sound to AC-3'; this.emit('progress');
    j.sound = await ac4.convert(this, live, src, this.soundFile(j));
    live.progress = null; live.note = '';
    const a = await this.length(src), b = await this.length(this.soundFile(j));
    if (!a || !b || Math.abs(a - b) > 3) { await fsp.rm(this.soundFile(j), { force: true }); throw new Error(`The copy with AC-3 sound is ${clock(b || 0)} long and the recording is ${clock(a || 0)}, so it was thrown away.`); }
    this.log('sound converted', j, `Dolby AC-4 to AC-3, ${j.sound.layout}`);
    if (j.sound.missing > 0.01 && !j.options.gaps) { j.hold = { kind: 'sound', text: `About ${Math.ceil(j.sound.missing * 100)}% of the sound in this recording could not be read. Those moments are silent.` }; return false; }
    return true;
  }

  async do_cut(j, live) {
    if (j.options.trim) return this.trim(j, live);
    const input = await this.input(j);
    if (!await this.prepare(j, input, live)) return;
    const ext = path.extname(input), cut = input.slice(0, -ext.length) + ' - no commercials' + ext;
    await fsp.rm(cut, { force: true });
    j.cut = null;
    const ini = path.join(this.dir(j), 'comskip-settings.ini'), marks = path.join(this.dir(j), 'chapters.txt'), mark = !!j.options.mark;
    await fsp.rm(marks, { force: true });
    await fsp.writeFile(ini, comskip.ini(this.state.comskip));
    // Where does the show start? A black picture together with silence, close to when it was due, is taken if there is just one.
    let found = null, likely = null;
    const lead = j.lead ?? LEAD, enough = lead - START_SLACK;
    if (!mark && !j.options.start && enough > 0) {
      live.note = 'Finding where the show starts'; this.emit('progress');
      found = await this.moments(['-t', String(Math.min(lead + 65, 1800)), '-i', this.real(j, input)], live);
      const near = found.filter(m => m.quiet && Math.abs(m.at - lead) <= 12);
      if (near.length === 1) likely = near[0].at;
      found = found.filter(m => Math.abs(m.at - lead) <= 45).sort((a, b) => b.quiet - a.quiet || Math.abs(a.at - lead) - Math.abs(b.at - lead)).slice(0, 4).map(m => m.at).sort((a, b) => a - b);
    }
    let text;
    try { text = await this.script(j, live, 'cut_commercials.py', ['--ini', ini, '--as', input, ...(mark ? ['--mark', marks] : j.options.start ? ['--start', String(j.options.start)] : likely ? ['--likely', String(likely), String(enough)] : []), this.real(j, input)], t => {
      const m = t.match(/(Installing build tools|Building Comskip|Comskip is looking|Copying \d+ piece)/);
      if (m) { live.note = { I: 'Installing Comskip (first time only)', B: 'Installing Comskip (first time only)', C: m[1].startsWith('Copy') ? 'Cutting' : 'Looking for commercials' }[m[1][0]]; live.progress = null; this.emit('progress'); }
      const at = [...t.matchAll(/Scanned (\d+)% in pass (\d+)/g)].pop();
      if (at) { live.note = at[2] === '1' ? 'Looking for commercials' : `Looking for commercials, pass ${at[2]}`; live.progress = at[1] / 100; this.emit('progress'); }
    }); } catch (e) {
      if (!/nothing would be left/.test(e.message)) throw e;
      j.hold = { kind: 'nocut', breaks: found, text: 'Comskip marked this whole recording as commercials, so nothing was cut.' };
      return;
    }
    j.cutWith = { ...this.state.comskip };
    j.report = (text.match(/(The recording's timing jumps[^\n]*|Prior program:[^\n]*|Start found:[^\n]*|The copy begins[^\n]*|Commercials found:\n(?: {2}[^\n]*\n)*)/g) || []).join('\n').trim();
    if (!await exists(mark ? marks : cut)) { j.hold = { kind: 'nocut', breaks: found, text: 'Comskip found no commercials in this recording.' }; return; }
    if (mark) {
      this.log('marked', j, j.report);
      if (this.state.settings.checkCuts && !j.options.checked) { j.hold = { kind: 'preview', text: 'The commercials that will be marked are listed below. Nothing has been encoded or deleted.' }; return; }
      j.step = 'captions'; return;
    }
    j.cut = cut;
    const begins = Number((text.match(/The copy begins ([\d.]+) seconds/) || [])[1] || 0);
    if (!j.options.start && begins < enough) {
      j.hold = { kind: 'start', breaks: found,
        text: begins < 1 ? 'Comskip cut nothing from the start, so the end of the prior program may still be there.'
          : `Comskip's first cut ends ${Math.round(begins)} seconds in, so the end of the prior program may still be at the start.` };
      return;
    }
    this.log('cut', j, j.report);
    if (this.state.settings.checkCuts && !j.options.checked) { j.hold = { kind: 'preview', text: 'The cut copy is ready for you to check. Nothing has been encoded or deleted.' }; return; }
    j.step = 'captions';
  }

  // Trim the start of the first cut. Nothing is transcoded and Comskip is not needed.
  async trim(j, live) {
    const t = j.options.trim, dir = this.dir(j), src = j.cut, ext = path.extname(src), out = src.slice(0, -ext.length) + ' - no commercials' + ext;
    delete j.options.trim;
    live.note = 'Cutting'; this.emit('progress');
    await fsp.rm(out, { force: true });
    let text;
    try { text = await this.script(j, live, 'cut_commercials.py', ['--trim', String(t), src]); }
    catch (e) {
      if (live.cancelled) { j.options.trim = t; throw e; }
      j.hold = { kind: 'preview', text: `The first cut could not be started at ${clock(t)}, so it was left as it is.\n${e.message}` }; return;
    }
    await fsp.rename(out, src);
    const n = Number((text.match(/The copy begins ([\d.]+) seconds/) || [])[1] || t);
    j.trimmed = (j.trimmed || 0) + n;
    j.report = `${j.report}\nThen ${n.toFixed(2)} more seconds were removed from the start of that copy.`.trim();
    this.log('cut', j, `${n.toFixed(2)} more seconds from the start`);
    if (this.state.settings.checkCuts && !j.options.checked) { j.hold = { kind: 'preview', text: 'The cut copy is ready for you to check. Nothing has been encoded or deleted.' }; return; }
    j.step = 'captions';
  }

  // Moments where the picture goes black, and whether it is also quiet then. One program often gives way to the next like that.
  async moments(input, live, output = ['-f', 'null', '-'], video = '') {
    let log = '';
    const r = await this.run('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-y', ...input, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'blackdetect=d=0.05' + video, '-af', 'silencedetect=noise=-45dB:d=0.1', ...output],
      { live, onText: t => { log += t; } });
    if (live.cancelled) throw new Error('Stopped.');
    if (r.code !== 0) throw new Error('The beginning of the video could not be read:\n' + r.stderr.trim().slice(-600));
    const quiet = [];
    for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) if (m[1] === 'start') quiet.push([Number(m[2]), Infinity]); else if (quiet.length) quiet[quiet.length - 1][1] = Number(m[2]);
    return [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => ({ at: Math.round(m[2] * 100) / 100, quiet: quiet.some(([a, b]) => a <= Number(m[2]) + 0.3 && b >= Number(m[1]) - 0.3) })).filter(m => m.at > 1);
  }

  // A small copy of the beginning that the app's own window can play, for picking the start by eye.
  async clip(id, from) {
    const j = this.job(id);
    await this.closeClip();
    const src = from !== 'copy' ? (j.cleaned || j.source === 'hdhr' && !await exists(path.join(this.dir(j), j.name)) ? j.url : await this.playable(id, 'original'))
      : j.cut && await exists(j.cut) ? j.cut : await this.playable(id, 'result');
    if (!src) throw new Error('The original is gone.');
    const live = { cancelled: false, cancel: () => { live.cancelled = true; live.kill?.(); } }, dir = path.join(this.dataDir, 'clips'), file = path.join(dir, `${crypto.randomUUID()}.mp4`);
    this.clipping = { id, live, file };
    await fsp.mkdir(dir, { recursive: true });
    const seconds = Math.min((j.lead ?? LEAD) + 120, 1800);
    // The original of a recording with AC-4 sound: make a short copy with sound that can be read.
    let from2 = src; const short = path.join(dir, `${crypto.randomUUID()}.ts`);
    if (j.sound && from !== 'copy') {
      if (!j.cleaned && await exists(this.soundFile(j))) from2 = this.soundFile(j);
      else { await ac4.convert(this, live, src, short, { seconds }); from2 = short; }
    }
    const marks = await this.moments(['-t', String(seconds), '-i', from2], live, ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', '-sn', '-dn', '-movflags', '+faststart', file], ',yadif=deint=interlaced,scale=-2:360').finally(() => fsp.rm(short, { force: true }).catch(() => {}));
    return { file, marks: marks.slice(0, 12) };
  }
  async closeClip() {
    const c = this.clipping; this.clipping = null;
    if (c) { c.live.cancel(); await fsp.rm(c.file, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {}); }
  }

  // The file to finish from: the cut copy, or the whole recording if it is to be used uncut.
  async source(j) {
    if (j.options.noCut || j.options.mark) return this.input(j);
    if (!j.cut || !await exists(j.cut)) { j.step = 'cut'; throw new Error('The cut copy is missing. Try again to make it once more.'); }
    return j.cut;
  }

  async do_captions(j, live) {
    const src = await this.source(j), srt = src.replace(/\.[^.]+$/, '.en.srt');
    if ((j.options.noCut || j.options.mark) && !await this.prepare(j, src, live)) return;
    await fsp.rm(srt, { force: true });
    live.note = 'Reading the captions'; this.emit('progress');
    j.picture = (await this.run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', this.real(j, src)])).stdout.split(/[\s,]/)[0];
    const said = await this.script(j, live, 'captions.py', ['--srt-only', '--as', src, this.real(j, src)]);
    const odd = /CAPTIONS LOOK WRONG: (\d+) in (\d+) minutes, such as: ([^\n]*)/.exec(said);
    if (odd) j.hold = { kind: 'oddcaptions', text: `The captions look wrong. ${odd[1] === '1' ? 'Only 1 caption was' : `${odd[1]} captions were`} found in ${odd[2]} minutes, such as:\n${odd[3]}` };
    else if (await exists(srt)) j.step = 'encode';
    else j.hold = { kind: 'nocaptions', text: 'This recording has no captions, so there is no .srt.' };
  }

  async do_encode(j, live) {
    const src = await this.source(j), { video, audio, format, keepHevc } = this.state.settings;
    if ((j.options.noCut || j.options.mark) && !await this.prepare(j, src, live)) return;
    for (const f of CHOICES.format) await fsp.rm(src.replace(/\.[^.]+$/, '.' + f), { force: true });
    const total = await this.length(this.real(j, src)), marks = path.join(this.dir(j), 'chapters.txt');
    if (j.options.mark && !j.options.noCut && !await exists(marks)) { j.step = 'cut'; throw new Error('The list of commercials is missing. Try again to make it once more.'); }
    await this.script(j, live, 'encode.py', ['--video', video, '--audio', audio, '--format', format, '--hevc', keepHevc ? 'keep' : 'encode', ...(j.options.mark && !j.options.noCut ? ['--chapters', marks] : []), '--as', src, this.real(j, src)], t => {
      const m = [...t.matchAll(/time=(\d+):(\d\d):(\d\d)/g)].pop(), sp = [...t.matchAll(/speed=\s*([\d.]+)x/g)].pop();
      if (!m || !total) return;
      const at = +m[1] * 3600 + +m[2] * 60 + +m[3];
      live.progress = Math.min(at / total, 1);
      if (sp && +sp[1] > 0) live.note = `about ${clock((total - at) / +sp[1])} left`;
      this.emit('progress');
    });
    j.ext = '.' + format;
    j.step = 'deliver';
  }

  async do_deliver(j, live) {
    live.note = 'Moving to the review folder'; this.emit('progress');
    const root = this.state.settings.reviewDir;
    if (!root) throw new Error('Choose a review folder in Settings, then try again.');
    if (!await isDir(root)) throw new Error("The review folder can't be reached:\n" + root);
    const src = await this.source(j), stem = src.replace(/\.[^.]+$/, ''), base = path.join(root, names.relBase(j.meta, j.name));
    const srt = await exists(stem + '.en.srt') ? stem + '.en.srt' : null;
    if (!srt && !j.options.noCaptions) { j.step = 'captions'; throw new Error('The .srt is missing. Try again to make it once more.'); }
    const ext = j.ext || '.mp4';
    if (!await exists(stem + ext)) { j.step = 'encode'; throw new Error('The encoded video is missing. Try again to make it once more.'); }
    await safeCopy(stem + ext, base + ext);
    if (srt) await safeCopy(srt, base + '.en.srt');
    j.review = { root, video: base + ext, srt: srt ? base + '.en.srt' : null, size: (await fsp.stat(base + ext)).size };
    j.step = 'review'; j.finished = Date.now();
    this.save();
    this.log('finished', j, base + ext);
    j.warning = '';
    // The first cut stays until the video is approved, so its start can still be corrected. The original stays too if Settings says so.
    const dir = this.dir(j), keep = [j.cut && path.basename(j.cut), j.source === 'hdhr' && j.name];
    for (const n of await fsp.readdir(dir).catch(() => [])) if (!keep.includes(n)) await fsp.rm(path.join(dir, n), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (this.state.settings.deleteWhen === 'done') await this.dropOriginal(j);
  }

  async dropOriginal(j) {
    if (j.cleaned || j.keep) return;
    await fsp.rm(path.join(this.dir(j), j.name), { force: true });
    j.cleaned = true;
    if (j.source === 'watch') {
      const o = j.original;
      try {
        const st = await fsp.lstat(o.path);
        if (st.isFile() && st.size === o.size && Math.round(st.mtimeMs) === Math.round(o.mtime)) { await fsp.unlink(o.path); this.log('deleted', j, o.path); }
        else j.warning = 'The recording in the watch folder changed, so it was not deleted.';
      } catch (e) { if (e.code !== 'ENOENT') j.warning = `The recording in the watch folder could not be deleted (${e.code || e.message}).`; }
    } else this.log('deleted', j, 'the downloaded copy');
  }

  async do_approve(j, live) {
    live.note = 'Moving to your library'; this.emit('progress');
    try {
      const root = this.libraryRoot(j), r = j.review;
      // A drive that is not connected must not turn into a new folder on this computer.
      if (!await isDir(root)) throw new Error("The library folder can't be reached. Connect to it, then approve again:\n" + root);
      if (!await exists(r.video)) throw new Error('The video is missing from the review folder:\n' + r.video);
      if (r.srt && !await exists(r.srt)) { j.step = 'review'; j.hold = { kind: 'srtgone', text: 'The .srt is missing from the review folder.' }; return; }
      const base = path.join(root, names.relBase(j.meta, j.name));
      const ext = path.extname(r.video);
      await safeCopy(r.video, base + ext);
      if (r.srt) await safeCopy(r.srt, base + '.en.srt');
      await fsp.unlink(r.video);
      if (r.srt) await fsp.unlink(r.srt);
      await this.prune(path.dirname(r.video), r.root);
      // Both final files are in place and checked, so everything else local can go.
      if (this.clipping?.id === j.id) await this.closeClip();
      await this.dropOriginal(j);
      await fsp.rm(this.dir(j), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); j.cut = null;
      j.stored = base + ext; j.step = 'done'; j.review = null;
      this.log('moved to library', j, j.stored);
      const done = this.state.jobs.filter(x => x.step === 'done');
      if (done.length > 200) this.state.jobs = this.state.jobs.filter(x => x !== done[0]);
    } catch (e) { j.step = 'review'; throw e; }
  }

  // Remove folders this app emptied, up to but not including the root.
  async prune(dir, root) {
    while (dir !== root && dir.startsWith(root + path.sep)) {
      let left; try { left = await fsp.readdir(dir); } catch { return; }
      if (left.some(n => n !== '.DS_Store')) return;
      try { if (left.length) await fsp.unlink(path.join(dir, '.DS_Store')); await fsp.rmdir(dir); } catch { return; }
      dir = path.dirname(dir);
    }
  }

  // ---------- tools
  async tools() {
    if (platform.WIN) return this.toolsWindows();
    const has = async (cmd, args, re) => { try { const r = await this.run(cmd, args); return re.test(r.stdout + r.stderr); } catch { return false; } };
    const [brew, ffmpeg, python, comskip] = await Promise.all([
      has('brew', ['--version'], /Homebrew/), has('ffmpeg', ['-hide_banner', '-encoders'], / libsvtav1 /),
      has('python3', ['--version'], /Python 3/), has('comskip', ['--help'], /--ini/)]);
    return { brew, ffmpeg, python, comskip, ac4: await ac4.ready(this.dataDir) };
  }
  async toolsWindows() {
    const has = async (cmd, args, re) => { try { const r = await this.run(cmd, args); return re.test(r.stdout + r.stderr); } catch { return false; } };
    const [py, args] = platform.python(['--version']);
    const [ffmpeg, python, comskip] = await Promise.all([has('ffmpeg', ['-hide_banner', '-encoders'], / libsvtav1 /), has(py, args, /Python 3/), has('comskip', ['--help'], /--ini/)]);
    return { ffmpeg, python, comskip, ac4: await ac4.ready(this.dataDir) };
  }
  async installFfmpeg() {
    if (platform.WIN) {
      if (this.installing !== undefined) throw new Error('The tools are already being downloaded.');
      this.installing = 0;
      try { await platform.installTools(this.dataDir, { download: hdhr.download, run: (c, a) => this.run(c, a), onProgress: (got, total) => { this.installing = total ? got / total : 0; this.emit('progress'); } }); }
      finally { this.installing = undefined; this.emit('progress'); }
      this.log('installed', null, 'FFmpeg and Comskip');
      return;
    }
    const r = await this.run('brew', ['install', 'ffmpeg']);
    if (r.code) throw new Error('Homebrew could not install ffmpeg:\n' + r.stderr.slice(-1200));
  }
}
module.exports = { Engine, safeCopy, jumpNotes };
