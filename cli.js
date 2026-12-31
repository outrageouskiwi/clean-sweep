'use strict';
const path = require('path'), os = require('os'), fs = require('fs');
const { send, serve } = require('./lib/control');
const { Engine } = require('./lib/engine');
const names = require('./lib/names'), hdhr = require('./lib/hdhr'), discover = require('./lib/discover');
// The same folder the app uses. It keeps the app's first name so older settings carry over.
const DATA = process.env.DVR_DATA || path.join(os.homedir(), 'Library', 'Application Support', 'DVR Cleanup');

const HELP = `Clean Sweep ${require('./package.json').version}

Usage: cleansweep <command>

Look
  status                       Every recording Clean Sweep is working on
  recordings [--movies|--shows] [--find TEXT]
                               What is on the HDHomeRun
  history [NUMBER]             What was cut, moved and deleted, newest first
  find                         HDHomeRun devices on this network

Bring in
  import ID ...                Import recordings by the ID that "recordings" shows
  import --show "TITLE"        Import every recording of one show
      --original               With either: only download the untouched recording
  add FILE ...                 Process files from this Mac
  auto                         Shows on the Always import list, and what happens to each
  auto add "TITLE" [--original]  Add a show, or change it. With --original, only download the original
  auto remove "TITLE"          Take it off the list
  check                        Look for new Always import recordings now

Work on
  encode ID|all                Encode now instead of overnight
  approve ID|all               Move finished videos to the library
  start ID TIME [--first-cut]  Cut again from where the show starts, such as 53 or 0:53. The time is in the
                               original, or with --first-cut, in the first cut or the finished video
  keep ID                      Carry on with a recording that was set aside
  recut ID                     Cut again, such as after changing Comskip settings
  retry ID                     Try the step that failed again
  name ID "TITLE" [SxxEyy|movie] [--year YYYY]
  remove ID                    Stop working on it, or delete its finished video

Settings
  settings                     Show all settings
  set NAME VALUE               Change one
  comskip                      Show the Comskip settings you changed
  comskip NAME VALUE           Change one ("comskip reset" clears them all)

Without the app window
  run                          Keep working until you press Control-C
  run --once                   Do everything there is to do now, encodes included, then stop

Add --json to status, recordings, history, settings, comskip, auto or find for scripts.
Commands other than run, find and history need the app, or "cleansweep run", to be running.`;

const say = t => console.log(t);
const two = n => String(n).padStart(2, '0');
const title = j => j.meta.title + (j.meta.year ? ` (${j.meta.year})` : '') + (j.meta.kind === 'show' && names.complete(j.meta) ? ` S${two(j.meta.season)}E${two(j.meta.episode)}` : '');
const STEP = { download: 'to download', cut: 'to cut', captions: 'to save captions', encode: 'to encode', deliver: 'finishing', review: 'ready to review', approve: 'moving to library', done: 'done' };
const describe = j => (j.step === 'deliver' || j.step === 'approve') && !j.hold ? STEP[j.step] : j.hold ? 'NEEDS YOU: ' + j.hold.text.replace(/\n/g, ' ') : j.running ? `${{ download: 'downloading', cut: 'cutting', captions: 'saving captions', encode: 'encoding', deliver: 'finishing', approve: 'moving to library' }[j.step] || 'working'}${j.progress ? ` ${Math.floor(j.progress * 100)}%` : ''}`
  : j.step === 'review' || j.step === 'done' ? STEP[j.step] : 'waiting ' + STEP[j.step];
const table = rows => rows.forEach(r => say(r.join('  ')));

async function main(argv) {
  const flags = {}, a = [];
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (['--find', '--show', '--year'].includes(v)) { if (argv[i + 1] === undefined) throw new Error(`${v} needs a value.`); flags[v.slice(2)] = argv[++i]; }
    else if (['--json', '--movies', '--shows', '--original', '--once', '--first-cut'].includes(v)) flags[v.slice(2)] = true;
    else if (v === '--help' || v === '-h') a.unshift('help');
    else if (v === '--version') a.unshift('version');
    else if (v.startsWith('--')) throw new Error(`Unknown option: ${v}`);
    else a.push(v);
  }
  const [cmd = 'help', ...rest] = a, ask = (n, ...args) => send(DATA, n, args), json = v => say(JSON.stringify(v, null, 2));
  const need = (n, how) => { if (rest.length < n) throw new Error('Usage: cleansweep ' + how); };
  switch (cmd) {
    case 'help': return say(HELP);
    case 'version': return say(require('./package.json').version);
    case 'status': {
      const v = await ask('status');
      if (flags.json) return json(v);
      for (const p of [v.watchProblem, v.pollProblem, v.lowSpace]) if (p) say(p);
      if (v.existing) say(`${v.existing} recording(s) were already in the watch folder and are left alone.`);
      const js = v.jobs.filter(j => j.step !== 'done');
      return js.length ? table(js.map(j => [j.id.slice(0, 8), title(j), '-', describe(j)])) : say('Nothing in progress.');
    }
    case 'recordings': {
      const r = await ask('recordings');
      const list = r.recordings.filter(x => (!flags.movies || x.movie) && (!flags.shows || !x.movie) && (!flags.find || `${x.title} ${x.episodeTitle}`.toLowerCase().includes(flags.find.toLowerCase())));
      if (flags.json) return json(list);
      r.problems.forEach(p => console.error(p));
      return table(list.map(x => [x.id, x.start ? new Date(x.start * 1000).toLocaleDateString('en-CA') : '          ', [x.title, x.episodeNumber, x.episodeTitle].filter(Boolean).join(' - ') + (x.recording ? ' [still recording]' : x.have ? ` [${x.have}]` : '')]));
    }
    case 'import': {
      if (!flags.show) need(1, 'import ID ...   or   import --show "TITLE"');
      const n = flags.show ? await ask('importShow', flags.show, !!flags.original) : await ask('import', rest, !!flags.original);
      return say(`Added ${n} recording(s).`);
    }
    case 'add': need(1, 'add FILE ...'); for (const f of rest) { await ask('add', path.resolve(f)); say('Added ' + f); } return;
    case 'auto': {
      if (!rest.length) { const v = (await ask('status')).auto; return flags.json ? json(v) : say(Object.values(v).map(a => `${a.title}  (${a.mode === 'download' ? 'only download the original' : 'import and process'})`).join('\n') || 'No shows are on the Always import list.'); }
      need(2, 'auto add|remove "TITLE"');
      if (!['add', 'remove'].includes(rest[0])) throw new Error('Usage: cleansweep auto add|remove "TITLE"');
      await ask('auto', rest[1], rest[0] === 'add' && (flags.original ? 'download' : 'process')); return say('Done.');
    }
    case 'check': await ask('check'); { const v = await ask('status'); if (v.pollProblem) throw new Error(v.pollProblem); } return say('Done.');
    case 'encode': case 'keep': case 'recut': case 'retry': case 'remove':
      need(1, `${cmd} ID`); await ask(cmd, rest[0]); return say('Done.');
    case 'approve': need(1, 'approve ID|all'); return say(`Approved ${await ask('approve', rest[0])}.`);
    case 'start': need(2, 'start ID TIME [--first-cut]'); { const r = await ask('start', rest[0], rest[1], flags['first-cut'] ? 'copy' : 'original'); return say(r.again ? 'Done. The original is downloaded again first.' : 'Done.'); }
    case 'name': {
      need(2, 'name ID "TITLE" [SxxEyy|movie] [--year YYYY]');
      const m = { title: rest[1] }, e = /^S(\d+)E(\d+)$/i.exec(rest[2] || '');
      if (e) Object.assign(m, { kind: 'show', season: e[1], episode: e[2] });
      else if (/^movie$/i.test(rest[2] || '')) m.kind = 'movie';
      else if (rest[2]) throw new Error('Write the episode like S06E10, or "movie".');
      if (flags.year) m.year = flags.year;
      await ask('name', rest[0], m); return say('Done.');
    }
    case 'settings': { const v = (await ask('status')).settings; return flags.json ? json(v) : table(Object.entries(v).filter(([k]) => k !== 'setupDone').map(([k, x]) => [k.padEnd(14), String(x)])); }
    case 'set': need(2, 'set NAME VALUE'); await ask('set', rest[0], rest[1]); return say('Done.');
    case 'comskip': {
      if (!rest.length) { const v = await ask('comskipList'); if (flags.json) return json(v); const c = Object.entries(v.changed); return say(c.length ? c.map(([k, x]) => `${k} ${x}  (Comskip uses ${v.own[k]})`).join('\n') : "Using Comskip's own settings."); }
      if (rest[0] === 'reset') { await ask('comskip', null); return say('Done.'); }
      need(2, 'comskip NAME VALUE'); await ask('comskip', rest[0], rest[1]); return say('Done.');
    }
    case 'history': {
      const n = Number(rest[0] || 50); if (!(n > 0)) throw new Error('Usage: cleansweep history [NUMBER]');
      const e = await Engine.prototype.history.call({ logFile: path.join(DATA, 'history.jsonl') }, n);
      return flags.json ? json(e) : table(e.map(x => [new Date(x.at).toLocaleString('en-CA', { hour12: false }).replace(',', ''), x.event, x.name, x.detail.replace(/\n/g, ' ')].filter(Boolean)));
    }
    case 'find': {
      const r = await discover.find(hdhr.json);
      if (flags.json) return json(r.devices);
      if (!r.devices.length) return say('No HDHomeRun answered on this network.' + (r.problem ? ` (${r.problem})` : ''));
      return table(r.devices.map(d => [d.address, `${d.name} ${d.model}`.trim(), d.records ? 'keeps recordings' : 'no recordings here']));
    }
    case 'run': return run(!!flags.once);
    default: throw new Error(`Unknown command: ${cmd}. Run "cleansweep help".`);
  }
}

async function run(once) {
  fs.mkdirSync(DATA, { recursive: true });
  const e = new Engine({ dataDir: DATA, scriptsDir: path.join(__dirname, 'scripts'), ...(process.env.DVR_PATH ? { toolPath: process.env.DVR_PATH, settleMs: 1000, tickMs: 300 } : {}) });
  const server = await serve(e);
  if (!server) throw new Error('Clean Sweep is already running. Use the other commands to tell it what to do.');
  const last = new Map(), stamp = t => say(`${new Date().toLocaleTimeString('en-CA', { hour12: false })}  ${t}`);
  let stopped; const end = new Promise(r => { stopped = r; });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stopped(s));
  e.on('change', () => { for (const j of e.view().jobs) { const d = describe({ ...j, progress: null }); if (last.get(j.id) !== d) { last.set(j.id, d); stamp(`${title(j)}: ${d}`); } } });
  await e.start();
  for (const j of e.view().jobs) if (j.step === 'done') last.set(j.id, 'done');
  try {
    if (!once) { stamp('Running. Press Control-C to stop.'); await end; return; }
    await e.poll(true);
    if (e.pollProblem) stamp(e.pollProblem);
    const quiet = Date.now() + e.settleMs + e.tickMs * 3;      // long enough to notice files in the watch folder
    for (let sig; !sig;) {
      if (e.state.jobs.some(j => j.step === 'encode' && !j.hold && !j.encodeNow)) e.encodeNow(null);
      if (Date.now() > quiet && !e.busy() && !e.seen.size) break;
      if (e.lowSpace && !e.live.size) { stamp(e.lowSpace); process.exitCode = 1; break; }
      sig = await Promise.race([end, new Promise(r => setTimeout(() => r(null), 500))]);
    }
    const left = e.state.jobs.filter(j => j.hold).length, review = e.state.jobs.filter(j => !j.hold && j.step === 'review').length;
    stamp(`Finished.${review ? ` ${review} ready to review.` : ''}${left ? ` ${left} need you: run the app to see why.` : ''}`);
    if (left) process.exitCode = 2;
  } finally { e.stop(); server.close(); await new Promise(r => setTimeout(r, 300)); }
}

main(process.argv.slice(2)).then(() => process.exit(process.exitCode || 0), e => {
  console.error(e.offline ? 'Clean Sweep is not running. Open the app, or use "cleansweep run".' : e.message);
  process.exit(1);
});
