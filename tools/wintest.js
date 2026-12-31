// Runs the engine from start to finish on Windows (or in Wine): node or Electron with ELECTRON_RUN_AS_NODE=1.
// usage: wintest.js <app folder> <new folder for the test> <recording with commercials and captions> <the FFmpeg .zip, already downloaded>
const [app, R, REC, ZIP] = process.argv.slice(2), path = require('path'), fs = require('fs'), http = require('http'), assert = require('assert'), cp = require('child_process');
const { Engine } = require(path.join(app, 'lib', 'engine')), platform = require(path.join(app, 'lib', 'platform')), control = require(path.join(app, 'lib', 'control'));
const T = Date.now(), log = (...a) => console.log(((Date.now() - T) / 1000).toFixed(0) + 's', ...a), d = n => { const p = path.join(R, n); fs.mkdirSync(p, { recursive: true }); return p; };
(async () => {
  const data = d("dàta o'x"), watch = d("Watch, [it's] é"), review = d('review'), lib = d('lib'), hand = d('hand');
  const srv = http.createServer((q, r) => { const o = `http://127.0.0.1:${srv.address().port}`;
    if (q.url === '/recorded_files.json') return r.end(JSON.stringify([{ Title: 'Net Show', EpisodeNumber: 'S01E03', Filename: 'Net: Show? S01E03.mpg', PlayURL: o + '/p' }]));
    if (q.url === '/p') { r.setHeader('content-length', fs.statSync(REC).size); return fs.createReadStream(REC).pipe(r); } r.statusCode = 404; r.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const e = new Engine({ dataDir: data, scriptsDir: path.join(app, 'scripts'), settleMs: 500, tickMs: 300 });
  const server = await control.serve(e); assert(server); await e.start();
  log('before', await e.tools());
  await platform.installTools(data, { download: async (u, f, { onProgress }) => { fs.copyFileSync(ZIP, f); onProgress(1, 1); }, run: (c, a) => e.run(c, a), onProgress: () => {} });
  const t = await e.tools(); log('after', t); assert(t.ffmpeg && t.python && t.comskip);
  await assert.rejects(platform.installTools(data, { download: async (u, f) => fs.writeFileSync(f, 'x'), run: (c, a) => e.run(c, a), onProgress: () => {} }), /not the file/); assert((await e.tools()).ffmpeg);
  await e.setSettings({ watchDir: watch, reviewDir: review, libraryShows: lib, video: 'h264', minFreeGB: 0, hdhr: `127.0.0.1:${srv.address().port}`, deleteWhen: 'approved' });
  assert.equal((await control.send(data, 'status')).settings.video, 'h264'); assert.equal(await control.serve(e), null); log('named pipe ok');
  const J = n => e.state.jobs.find(j => j.name.includes(n)), until = async (w, f) => { for (let i = 0; i < 2400; i++) { if (f()) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + w + JSON.stringify(e.state.jobs, null, 1)); };
  const done = n => J(n)?.step === 'review' && !e.live.has(J(n).id);
  const probe = (f, ...a) => cp.execFileSync('ffprobe', ['-v', 'error', ...a, '-of', 'csv=p=0', f], { env: e.env(), encoding: 'utf8' }).trim();
  // 1. the watch folder, commercials removed
  fs.copyFileSync(REC, path.join(watch, 'Cut Show S01E01.mpg'));
  await until('cut', () => J('Cut Show')?.hold || J('Cut Show')?.step === 'encode'); if (J('Cut Show').hold) { log('held:', J('Cut Show').hold.text); assert.equal(J('Cut Show').hold.kind, 'start'); e.decide(J('Cut Show').id, 'accept'); }
  // stopping a tool also stops what it started
  await until('enc', () => J('Cut Show').step === 'encode'); e.encodeNow(J('Cut Show').id); await until('running', () => e.live.get(J('Cut Show').id)?.progress > 0);
  const live = e.live.get(J('Cut Show').id); live.cancel(); await live.done; log('cancelled'); assert.equal(J('Cut Show').step, 'encode');
  e.encodeNow(J('Cut Show').id); await until('review', () => done('Cut Show')); log('removed:', J('Cut Show').report);
  const c = await e.clip(J('Cut Show').id, 'copy'); assert(fs.statSync(c.file).size > 1e4); await e.closeClip(); log('clip ok, left:', fs.readdirSync(path.join(data, 'clips')).length);
  // 2. a file opened by hand, commercials marked
  await e.setSettings({ markOnly: true }); const own = path.join(hand, "Marked Show, it's [1] S01E02.mpg"); fs.copyFileSync(REC, own); await e.addFile(own, true);
  await until('mark', () => J('Marked')?.hold || J('Marked')?.step === 'encode'); assert(!J('Marked').hold, J('Marked').hold?.text); e.encodeNow(J('Marked').id); await until('marked', () => done('Marked'));
  log('chapters:\n' + probe(J('Marked').review.video, '-show_entries', 'chapter=start_time,end_time:chapter_tags=title'));
  log('lengths:', probe(J('Cut Show').review.video, '-show_entries', 'format=duration'), probe(J('Marked').review.video, '-show_entries', 'format=duration')); assert.throws(() => e.restart(J('Marked'), '5', 'original'), /only marked/);
  // 3. from the HDHomeRun, left alone
  await e.setSettings({ cutCommercials: false }); const l = await e.listHdhr(); assert.equal(e.importHdhr([l.recordings[0].id]).length, 1);
  await until('net', () => J('Net')?.hold || J('Net')?.step === 'encode'); assert(!J('Net').hold, J('Net').hold?.text); log('download name:', J('Net').name); e.drop(J('Net').id); await until('drop', () => !J('Net'));
  // 4. approve
  for (const n of ['Cut Show', 'Marked']) e.approve(J(n).id); await until('approved', () => J('Cut Show').step === 'done' && J('Marked').step === 'done');
  log('watch folder:', fs.readdirSync(watch), 'opened by hand:', fs.readdirSync(hand)); assert.equal(fs.readdirSync(watch).length, 0); assert.equal(fs.readdirSync(hand).length, 1);
  log(fs.readdirSync(lib, { recursive: true }).filter(f => /\.\w+$/.test(f)), 'work left:', fs.readdirSync(e.work)); assert.equal(fs.readdirSync(e.work).length, 0);
  const srt = fs.readdirSync(lib, { recursive: true }).filter(f => /srt$/.test(f)); log(fs.readFileSync(path.join(lib, srt[0]), 'utf8').slice(0, 60)); assert.equal(srt.length, 2);
  e.stop(); server.close(); srv.close(); log('WINDOWS PASSED'); process.exit(0);
})().catch(x => { console.error('FAIL', x); process.exit(1); });
