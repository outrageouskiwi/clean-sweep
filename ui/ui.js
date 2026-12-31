'use strict';
const $ = s => document.querySelector(s);
let view = null, tab = 'queue', recs = null, picked = new Set(), filter = '', loading = false, toolsState = null, editing = null, confirming = null, show = null, tune = null, fixing = null, kind = 'all', info = null, past = null, wiz = null, player = null, adding = false, find = '', removing = null;
const opened = new Set();

// Text is always set as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
    else if (k === 'class') n.className = v; else n[k] = v;
  }
  n.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return n;
}
const btn = (text, f, cls = '') => el('button', { class: cls, on: { click: f } }, text);
function toast(t, good) { const n = $('#toast'); n.className = good ? 'good' : ''; n.textContent = t; n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { n.hidden = true; }, 9000); }
async function call(name, ...a) { const r = await app.call(name, ...a); if (r.error) { toast(r.error); throw new Error(r.error); } return r.ok; }
const act = (name, ...a) => async () => { try { await call(name, ...a); confirming = null; await refresh(true); } catch {} };

const STEP = { download: 'Waiting to download', cut: 'Waiting to cut commercials', captions: 'Waiting to save captions', encode: 'Waiting to encode', deliver: 'Finishing', approve: 'Moving to your library' };
const DOING = { download: 'Downloading', cut: 'Commercials', captions: 'Captions', encode: 'Encoding', deliver: 'Finishing', approve: 'Moving to your library' };

// A second click is needed for anything that deletes.
function sure(key, label, warning, f) {
  if (confirming !== key) return btn(label, () => { confirming = key; draw(); });
  return el('span', { class: 'row', style: 'margin:0' }, el('span', {}, warning), btn('Yes, ' + label.toLowerCase(), f), btn('Cancel', () => { confirming = null; draw(); }));
}

function nameForm(j) {
  const m = editing.meta, set = k => e => { m[k] = e.target.value; if (k === 'kind') draw(); };
  const kind = el('select', { on: { change: set('kind') } }, el('option', { value: '' }, 'Choose'), el('option', { value: 'show' }, 'TV show'), el('option', { value: 'movie' }, 'Movie'));
  kind.value = m.kind || '';
  const inp = (k, cls) => el('input', { class: cls, value: m[k] ?? '', on: { input: set(k) } });
  return el('div', { class: 'row', style: 'align-items:flex-end' },
    el('label', { class: 'f' }, 'Type', kind), el('label', { class: 'f' }, 'Title', inp('title', 'title')), el('label', { class: 'f' }, m.kind === 'movie' ? 'Year' : 'Year (optional)', inp('year', 'num')),
    m.kind === 'show' && [el('label', { class: 'f' }, 'Season', inp('season', 'num')), el('label', { class: 'f' }, 'Episode', inp('episode', 'num'))],
    el('span', { class: 'dim' }, 'Plex recommends including the year.'), btn('Save name', async () => { try { await call('setMeta', j.id, m); editing = null; await refresh(true); } catch {} }, 'main'),
    btn('Cancel', () => { editing = null; draw(); }));
}

const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
// Where does the show start? Pick it by watching, or type the time. Either way it is a time in the video named beside it.
const startIn = {};
const where = j => j.hasCut || j.step === 'review' ? startIn[j.id] || 'copy' : 'original';
const cutName = j => j.hasCut ? 'the first cut' : 'the finished video';
async function startAt(j, t, from) {
  try {
    const r = await call(...(j.step === 'review' ? ['redo', j.id] : ['decide', j.id, 'start']), t, from);
    const i = $('#sec-' + CSS.escape(j.id)); if (i) i.value = '';
    fixing = null; delete startIn[j.id]; closePlayer(); await refresh(true);
    toast(r?.again ? 'Downloading the original again, then cutting it from there.' : 'Cutting from there.', true);
  } catch {}
}
function startForm(j, ...more) {
  const from = where(j), both = (j.hasCut || j.step === 'review') && (j.hasOriginal || j.url);
  const i = el('input', { class: 'num', id: 'sec-' + j.id, placeholder: '0:53', ariaLabel: 'Time the show starts', on: { keydown: e => { if (e.key === 'Enter') startAt(j, i.value, from); } } });
  const names = { copy: cutName(j), original: 'the original' };
  const which = both ? el('div', { class: 'seg', role: 'group', ariaLabel: 'Video the time is from' }, ['copy', 'original'].map(k => el('button', { class: from === k ? 'on' : '', ariaPressed: String(from === k), on: { click: () => { startIn[j.id] = k; if (player) closePlayer(); draw(); } } }, names[k]))) : el('span', {}, names[from]);
  return el('div', { class: 'start' }, el('div', { class: 'row' }, el('span', {}, 'Find the start in'), which, btn('Watch and pick', () => openPlayer(j, from), 'main')),
    el('div', { class: 'row' }, el('span', {}, 'or type the time the show starts in ', el('b', {}, names[from])), i, btn('Cut from there', () => startAt(j, i.value, from)), ...more),
    el('div', { class: 'dim' }, `0:00 is the beginning of ${names[from]}.${from === 'original' ? ' Nothing has been cut from it.' : ' The part that was already cut does not count.'}`),
    from === 'original' && !j.hasOriginal ? el('div', { class: 'dim' }, 'The original was deleted from this Mac, so its beginning plays from the HDHomeRun, and cutting from there downloads it again.') : '',
    player?.id === j.id ? playerRow(j) : '');
}
function openPlayer(j, from) {
  const p = player = { id: j.id, from, video: null, marks: [], error: '' };
  draw();
  call('clip', j.id, from).then(c => {
    if (player !== p) return;
    p.marks = c.marks; p.video = el('video', { src: c.url, controls: true, autoplay: true, ariaLabel: 'The beginning of the video' }); draw();
  }, () => { if (player === p) { player = null; draw(); } });
}
function closePlayer() { if (player) { player = null; app.call('closeClip'); } }
function playerRow(j) {
  const p = player, v = p.video, go = t => { v.pause(); v.currentTime = Math.max(0, t); };
  if (!v) return el('div', { class: 'row' }, 'Getting the beginning ready…', btn('Cancel', () => { closePlayer(); draw(); }));
  return el('div', { class: 'player' }, v,
    p.marks.length ? el('div', { class: 'row' }, el('span', {}, 'Go to where the picture goes black:'), p.marks.map(m => btn(clock(m.at) + (m.quiet ? ' and quiet' : ''), () => go(m.at)))) : '',
    el('div', { class: 'row' }, btn('−5 s', () => go(v.currentTime - 5)), btn('−1 s', () => go(v.currentTime - 1)), btn('+1 s', () => go(v.currentTime + 1)), btn('+5 s', () => go(v.currentTime + 5)),
      btn('The show starts here', () => { v.pause(); startAt(j, v.currentTime.toFixed(2), p.from); }, 'main'), btn('Close', () => { closePlayer(); draw(); })));
}
function holdButtons(j) {
  const play = (w, t) => btn(t, act('play', j.id, w));
  const both = () => [j.hasCut && play('cut', 'Play the first cut'), j.hasOriginal && play('original', 'Play the original')];
  const likely = () => (j.hold.breaks || []).length ? el('div', { class: 'row start' }, el('span', {}, 'In the original, the picture goes black at'), j.hold.breaks.map(t => btn(`Cut from ${clock(t)}`, () => startAt(j, t, 'original')))) : '';
  switch (j.hold.kind) {
    case 'preview': return [...both(), btn('Cuts are good, continue', act('decide', j.id, 'accept'), 'main'), startForm(j)];
    case 'start': return [...both(), btn('Start is fine, continue', act('decide', j.id, 'accept')), likely(), startForm(j)];
    case 'nocut': return [...both(), btn('Use it uncut', act('decide', j.id, 'accept')), likely(), startForm(j)];
    case 'nocaptions': return [btn('Continue without an .srt', act('decide', j.id, 'accept'), 'main')];
    case 'srtgone': return [btn('Continue without an .srt', act('decide', j.id, 'accept'), 'main')];
    case 'short': return [play('original', 'Play it'), btn('Download again', act('decide', j.id, 'retry'), 'main'), btn('Use it anyway', act('decide', j.id, 'accept'))];
    default: return [btn('Try again', act('decide', j.id, 'retry'), 'main')];
  }
}

function card(j) {
  const m = j.meta, two = n => String(n).padStart(2, '0');
  const title = m.title + (m.year ? ` (${m.year})` : '') + (m.kind === 'show' && j.nameReady ? ` S${two(m.season)}E${two(m.episode)}` : '');
  const gone = j.source === 'watch' ? 'The file in the watch folder stays.' : 'The local copy is deleted.';
  const c = el('div', { class: 'card' }, el('h3', {}, title), el('div', { class: 'dim path' }, j.name));
  if (j.step === 'done') { c.append(el('div', { class: 'dim path' }, (j.saveTo ? 'Original saved: ' : 'In your library: ') + j.stored)); if (j.warning) c.append(el('div', { class: 'hold' }, j.warning));
    if (j.offHdhr) c.append(el('div', { class: 'dim' }, 'Deleted from the HDHomeRun.')); else if (j.rec) c.append(el('div', { class: 'row' }, btn('Delete from HDHomeRun…', () => askDelete(j.rec))), deleteForm(j.rec));
    return c; }
  if (j.running) c.append(el('div', {}, [DOING[j.step], j.note, j.progress !== null && Math.floor(j.progress * 100) + '%'].filter(Boolean).join(' · ')),
    el('progress', j.progress === null ? {} : { max: 1, value: j.progress }));
  else if (!j.hold && j.step !== 'review') c.append(el('div', { class: 'dim' },
    j.step === 'encode' ? (j.encodeNow || view.night ? 'Next to encode' : `Encodes at ${view.settings.nightStart}`) : STEP[j.step]));
  if (j.hold) c.append(el('div', { class: 'hold' }, j.hold.text), el('div', { class: 'row' }, holdButtons(j)));
  if (j.report && ['start', 'nocut', 'preview'].includes(j.hold?.kind) || j.report && j.step === 'review') c.append(el('details', { open: opened.has(j.id), on: { toggle: e => { e.target.open ? opened.add(j.id) : opened.delete(j.id); } } }, el('summary', { class: 'dim' }, 'What was cut'), el('pre', {}, j.report)));
  if (j.warning) c.append(el('div', { class: 'hold' }, j.warning));
  if (editing?.id === j.id) { c.append(nameForm(j)); return c; }
  if (!j.nameReady && !j.saveTo) c.append(el('div', { class: 'hold' }, "I can't tell the season and episode from the file name. Fill in the name before you approve it."));
  const row = el('div', { class: 'row' });
  if (j.step === 'review' && !j.running) row.append(btn('Play', act('play', j.id, 'result')), j.hasCut && btn('Play the first cut', act('play', j.id, 'cut')) || '', j.hasOriginal && btn('Play the original', act('play', j.id, 'original')) || '', btn('Show in Finder', act('reveal', j.id, 'result')),
    el('span', { class: 'dim' }, `${(j.review.size / 1e6).toFixed(0)} MB${j.review.srt ? ' + .srt' : ', no .srt'}`));
  if (j.redoable && !j.running) {
    if (fixing !== j.id) row.append(btn('Wrong start…', () => { fixing = j.id; draw(); }));
    else c.append(el('div', { class: 'dim' }, `Cutting again deletes this finished video and makes a new one.${j.hasCut || j.hasOriginal ? '' : ' The first cut was already deleted, so the original is downloaded again.'}`), startForm(j, btn('Cancel', () => { fixing = null; closePlayer(); draw(); })));
  }
  if (j.step === 'encode' && !j.running && !j.hold && !j.encodeNow && !view.night) row.append(btn('Encode now', act('encodeNow', j.id)));
  if (!j.running && (j.hasOriginal || j.url) && (j.step === 'captions' || j.step === 'encode' || ['start', 'nocut', 'preview'].includes(j.hold?.kind))) row.append(btn('Cut again', act('recut', j.id)));
  if (!j.running && !j.saveTo) row.append(btn('Edit name', () => { editing = { id: j.id, meta: { ...m } }; draw(); }));
  if (!(j.running && ['deliver', 'approve'].includes(j.step))) row.append(j.step === 'review'
    ? sure(j.id, 'Delete result', `Permanently delete this video and .srt?${j.source === 'hdhr' ? ' You can import it again from the HDHomeRun.' : j.cleaned ? ' The original was already deleted.' : ' The original in the watch folder stays.'}`, act('drop', j.id))
    : sure(j.id, 'Remove', `Stop working on this one? ${gone}`, act('drop', j.id)));
  if (j.step === 'review' && !j.running) row.append(el('span', { class: 'grow' }), el('button', { class: 'main', disabled: !j.nameReady, on: { click: act('approve', j.id) } }, 'Approve'));
  c.append(row);
  return c;
}

function drawQueue() {
  const s = $('#queue'), js = view.jobs, groups = [
    ['Needs you', js.filter(j => j.hold)], ['Ready to review', js.filter(j => !j.hold && (j.step === 'review' || j.step === 'approve'))],
    ['In progress', js.filter(j => !j.hold && !['review', 'approve', 'done'].includes(j.step))]];
  const out = [];
  for (const [t, list] of groups) if (list.length) {
    const wait = t === 'In progress' && list.some(j => j.step === 'encode' && !j.running && !j.encodeNow) && !view.night;
    out.push(el('h2', { class: 'row' }, t, t === 'Ready to review' && list.filter(j => j.nameReady).length > 1 && btn('Approve all', act('approveAll')), wait && btn('Encode all now', act('encodeNow', null))), ...list.map(card));
  }
  const done = js.filter(j => j.step === 'done').reverse();
  if (done.length) out.push(el('h2', { class: 'row' }, 'Finished', btn('Clear this list', act('clearDone'))), ...done.map(card));
  if (!js.length) out.push(el('div', { class: 'card' }, el('h3', {}, 'No recordings yet'), el('div', { class: 'dim' },
    view.settings.watchDir ? 'New recordings in your watch folder show up here. You can also import from the HDHomeRun.' : 'Pick recordings in the Import tab, or choose a watch folder in Settings.')));
  s.replaceChildren(...out);
}

const when = r => r.start && new Date(r.start * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const free = r => !r.recording && r.have !== 'In the queue';
function shows() {
  const by = new Map();
  for (const r of recs?.recordings || []) {
    if (!by.has(r.show)) by.set(r.show, { id: r.show, title: r.showTitle, list: [] });
    by.get(r.show).list.push(r);
  }
  const plain = t => t.replace(/^(the|a|an) /i, '');
  return [...by.values()].sort((x, y) => plain(x.title).localeCompare(plain(y.title), undefined, { numeric: true }));
}
// Episodes in season and episode order; anything without a number goes last, oldest first.
const order = (a, b) => (a.episodeNumber ? 0 : 1) - (b.episodeNumber ? 0 : 1) || a.episodeNumber.localeCompare(b.episodeNumber, undefined, { numeric: true }) || (a.start || 0) - (b.start || 0);

async function bring(original) {
  try { await call('importHdhr', [...picked], original); picked.clear(); recs = null; tab = 'queue'; await refresh(true); } catch {}
}
// Deleting from the HDHomeRun is for good, so it names the recording, says what is missing, and needs a second press.
async function askDelete(id) {
  const d = removing = { id, info: null, again: false }; draw();
  try { d.info = await call('deleteInfo', id); } catch { if (removing === d) removing = null; }
  draw();
}
function deleteForm(id) {
  const d = removing;
  if (d?.id !== id) return '';
  if (!d.info) return el('div', { class: 'hold' }, 'Checking…');
  const at = when(d.info);
  return el('div', { class: 'hold ask', role: 'alertdialog', ariaLabel: 'Delete from the HDHomeRun' }, el('div', {}, el('b', {}, `Delete "${d.info.name}" from your HDHomeRun?`)), el('div', {}, [at && `Recorded ${at}`, d.info.channel].filter(Boolean).join(' · ')),
    el('div', {}, 'This is permanent. Clean Sweep can\'t bring it back.'), d.info.warning ? el('div', {}, el('b', {}, 'Careful: '), d.info.warning) : el('div', {}, 'Its finished video is in your library.'),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: d.again, on: { change: e => { d.again = e.target.checked; } } }), 'Let the HDHomeRun record this episode again'),
    el('div', { class: 'row' }, el('button', { class: 'danger', disabled: !!d.busy, on: { click: async () => {
      d.busy = true; draw();
      try { const n = await call('deleteHdhr', id, d.again); toast(`Deleted "${n}" from the HDHomeRun.`, true); } catch {}
      removing = null; picked.delete(id); await refresh(true); if (recs) load();
    } } }, d.busy ? 'Deleting…' : 'Delete from the HDHomeRun'), btn('Cancel', () => { removing = null; draw(); })));
}
function drawHdhr() {
  const all = shows().map(x => ({ ...x, list: x.list.filter(r => kind === 'all' || r.movie === (kind === 'movies')) })).filter(x => x.list.length), listed = all.filter(s => s.title.toLowerCase().includes(filter.toLowerCase()));
  if (!all.some(s => s.id === show)) show = null;
  const cur = all.find(s => s.id === show), old = $('#shows')?.scrollTop || 0;
  const search = el('input', { id: 'search', class: 'grow', placeholder: 'Find by title', value: filter, on: { input: e => { filter = e.target.value; draw(); } } });
  const pick = (rs, on) => { rs.forEach(r => on ? picked.add(r.id) : picked.delete(r.id)); draw(); };
  const row = r => el('div', {}, el('div', { class: 'rec' }, el('label', { class: 'recl grow' },
    el('input', { type: 'checkbox', checked: picked.has(r.id), disabled: !free(r), on: { change: e => pick([r], e.target.checked) } }),
    el('div', { class: 'grow' }, el('div', {}, [r.episodeNumber, r.episodeTitle].filter(Boolean).join(' · ') || r.title),
      el('div', { class: 'dim' }, [when(r), r.channel, r.seconds && Math.round(r.seconds / 60) + ' min', r.recording ? 'Still recording' : r.have].filter(Boolean).join(' · ')))),
    r.recording ? '' : btn('Delete…', () => askDelete(r.id))), deleteForm(r.id));
  const eps = cur ? cur.list.slice().sort(order) : [], can = eps.filter(free), allOn = can.length && can.every(r => picked.has(r.id));
  $('#hdhr').replaceChildren(
    el('div', { class: 'bar' }, btn(loading ? 'Loading…' : recs ? 'Refresh' : 'Show recordings', load),
      el('div', { class: 'seg', role: 'group', ariaLabel: 'Show' }, [['all', 'All'], ['shows', 'TV shows'], ['movies', 'Movies']].map(([k, t]) => el('button', { class: kind === k ? 'on' : '', ariaPressed: String(kind === k), on: { click: () => { kind = k; draw(); } } }, t))), el('span', { class: 'grow' }),
      picked.size ? el('span', { class: 'dim' }, `${picked.size} selected`) : '', picked.size ? btn('Clear', () => { picked.clear(); draw(); }) : '',
      el('button', { disabled: !picked.size, title: 'Only save the untouched recording', on: { click: () => bring(true) } }, 'Download original'),
      el('button', { class: 'main', disabled: !picked.size, on: { click: () => bring(false) } }, 'Import')),
    ...(recs?.problems || []).map(p => el('div', { class: 'hold' }, p)),
    !recs ? '' : !all.length ? el('p', { class: 'dim' }, 'No recordings to show.') : el('div', { class: 'browse' },
      el('div', { class: 'side' }, el('div', { class: 'row', style: 'margin:0 0 8px' }, search),
        el('div', { id: 'shows' }, listed.length ? listed.map(s => {
          const n = s.list.filter(r => picked.has(r.id)).length;
          return el('button', { class: 'show' + (s.id === show ? ' on' : ''), on: { click: () => { show = s.id; draw(); } } },
            el('span', { class: 'grow' }, s.title), el('span', { class: n ? 'chosen' : 'dim' }, n ? `${n} of ${s.list.length}` : String(s.list.length)));
        }) : el('p', { class: 'dim' }, 'Nothing by that name.'))),
      el('div', { class: 'grow' }, cur ? [
        el('div', { class: 'row', style: 'margin-top:0' }, el('h2', { class: 'grow', style: 'margin:0' }, cur.title),
          el('label', { class: 'check', title: 'Bring in every new recording of this show by itself' }, el('input', { type: 'checkbox', checked: !!view.auto[cur.id], on: { change: async e => { try { await call('setAuto', cur.id, e.target.checked); } catch {} await refresh(true); } } }), 'Always import'),
          can.length ? btn(allOn ? 'Select none' : 'Select all', () => pick(can, !allOn)) : ''), ...eps.map(row)]
        : el('p', { class: 'dim' }, 'Choose a title to see its recordings.'))));
  if ($('#shows')) $('#shows').scrollTop = old;
}
async function load() {
  if (loading) return; loading = true; draw();
  try { recs = await call('listHdhr'); const ids = new Set(recs.recordings.map(r => r.id)); picked = new Set([...picked].filter(i => ids.has(i))); } catch {}
  loading = false; draw();
}

function drawSettings() {
  const s = view.settings;
  const save = async change => { try { await call('setSettings', change); } catch {} await refresh(true); };
  const folder = (k, t, help) => el('div', { class: 'card' }, el('h3', {}, t), el('div', { class: 'dim' }, help),
    el('div', { class: 'row' }, el('span', { class: 'grow path' }, s[k] || 'Not chosen yet'),
      s[k] && btn('Clear', () => save({ [k]: '' })), btn('Choose…', async () => { const p = await call('pickFolder', s[k]); if (p) save({ [k]: p }); })));
  const time = k => el('input', { type: 'time', value: s[k], on: { change: e => e.target.value && save({ [k]: e.target.value }) } });
  const t = toolsState, line = (ok, name, no) => el('div', { class: ok ? 'ok' : '' }, `${ok ? '✓' : '✗'} ${name}${ok ? '' : ': ' + no}`);
  const choose = (k, options) => { const n = el('select', { on: { change: e => save({ [k]: e.target.value }) } }, ...options.map(([v, t]) => el('option', { value: v }, t))); n.value = s[k]; return n; };
  const tick = (k, t) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: s[k], on: { change: e => save({ [k]: e.target.checked }) } }), t);
  const addr = el('input', { class: 'grow', id: 'addr', value: s.hdhr });
  $('#settings').replaceChildren(
    el('div', { class: 'card row', style: 'margin-top:0' }, el('span', { class: 'grow' }, 'New here, or starting over?'), btn('Run setup again', startSetup)),
    folder('watchDir', 'Watch folder', 'New recordings here are processed, then deleted as set below.'),
    folder('reviewDir', 'Review folder', 'Finished videos wait here until you approve them.'),
    folder('libraryShows', 'Library folder for TV shows', 'Approved shows move here, in Show/Season folders named for Jellyfin and Plex. It can be on this Mac, an external drive or a network drive.'),
    folder('libraryMovies', 'Library folder for movies', 'Only needed if you record movies.'),
    folder('downloadDir', 'Folder for original recordings', 'Download original saves here. Clean Sweep never changes or deletes what it saved.'),
    folder('workDir', 'Work folder', 'Recordings are worked on here, and it needs the most free space. If none is chosen, Clean Sweep uses its own folder on this Mac.'),
    el('div', { class: 'card' }, el('h3', {}, 'HDHomeRun'), el('div', { class: 'dim' }, 'The address of the device that keeps your recordings.'), el('div', { class: 'row' }, addr, btn('Find it', async () => { toast('Looking…', true); try { const f = await call('findDevices'); const d = f.devices.filter(x => x.records); if (d.length === 1) { await save({ hdhr: d[0].address }); toast(`Found ${d[0].name} at ${d[0].address}.`, true); } else toast(d.length ? 'Found: ' + d.map(x => `${x.name} ${x.address}`).join(', ') + '. Type the one to use.' : 'No HDHomeRun with recordings answered.'); } catch {} }), btn('Save', () => save({ hdhr: addr.value })))),
    el('div', { class: 'card' }, el('h3', {}, 'Encoding'), el('div', { class: 'dim' }, 'Used for every encode that starts from now on.'),
      el('div', { class: 'row', style: 'align-items:flex-end' },
        el('label', { class: 'f' }, 'Video', choose('video', [['av1', 'AV1'], ['h265', 'H.265'], ['h264', 'H.264']])),
        el('label', { class: 'f' }, 'Audio', choose('audio', [['copy', 'Passthrough (unchanged)'], ['aac', 'M4A (AAC)'], ['mp3', 'MP3 (stereo)'], ['flac', 'FLAC']])),
        el('label', { class: 'f' }, 'File format', choose('format', [['mp4', 'MP4'], ['mkv', 'MKV']])))),
    el('div', { class: 'card row', style: 'margin-top:0' }, el('div', { class: 'grow' }, el('h3', {}, 'Finding commercials'),
      el('div', { class: 'dim' }, Object.keys(view.comskip).length ? `${Object.keys(view.comskip).length} Comskip setting(s) changed` : "Using Comskip's own settings")), btn('Comskip settings…', () => { tab = 'comskip'; tune = null; draw(); })),
    el('div', { class: 'card' }, el('h3', {}, 'Cutting and deleting'),
      tick('cutCommercials', 'Remove commercials'), tick('checkCuts', 'Preview: show me the cuts before anything is encoded or deleted'),
      el('div', { class: 'row' }, 'Until I approve a video, keep', choose('deleteWhen', [['done', 'only the first cut'], ['approved', 'the first cut and the original recording']])),
      el('div', { class: 'row' }, 'Pause new work when free space is below', el('input', { class: 'num', type: 'number', min: 0, value: s.minFreeGB, on: { change: e => save({ minFreeGB: e.target.value }) } }), 'GB')),
    el('div', { class: 'card' }, el('h3', {}, 'Encode between'), el('div', { class: 'dim' }, 'No new encode starts after the end time, but one already running finishes.'), el('div', { class: 'row' }, time('nightStart'), 'and', time('nightEnd'))),
    el('div', { class: 'card' }, el('h3', {}, 'Tools on this Mac'), t ? [
      line(t.brew, 'Homebrew', 'install it from brew.sh, then check again'), line(t.python, 'Python 3', 'not found'),
      line(t.ffmpeg, 'ffmpeg with AV1', t.brew ? 'not found' : 'needs Homebrew first'), line(t.comskip, 'Comskip', 'installs itself with the first recording')] : el('div', { class: 'dim' }, 'Checking…'),
      el('div', { class: 'row' }, btn('Check again', checkTools), t && t.brew && !t.ffmpeg && btn('Install ffmpeg', async () => { toolsState = null; draw(); try { await call('installFfmpeg'); } catch {} checkTools(); }))));
}
const LOOK = [[1, 'Black or plain-color frames'], [2, 'Channel logo'], [4, 'Scene changes'], [8, 'Resolution changes'], [16, 'Closed captions'], [32, 'Aspect ratio changes'], [64, 'Silence']];
const HELP = {
  max_commercialbreak: ['Longest commercial break', 'seconds'], min_commercialbreak: ['Shortest commercial break', 'seconds'],
  max_commercial_size: ['Longest single commercial', 'seconds'], min_commercial_size: ['Shortest single commercial', 'seconds'],
  max_brightness: ['A frame is not black if any checked pixel is brighter than this', '0 to 255'],
  test_brightness: ['A frame is not pure black if any pixel is brighter than this', '0 to 255'],
  max_avg_brightness: ['Highest average brightness for a dim frame to count as black', '0 to 255'],
  give_up_logo_search: ['Stop looking for a channel logo after', 'seconds'],
  remove_before: ['Start each cut earlier by', 'seconds'], remove_after: ['End each cut later by', 'seconds'],
  padding: ['Shorten each cut at both ends by', 'seconds'],
};
function drawComskip() {
  tune = tune || { ...view.comskip };
  const keys = view.comskipKeys, own = Object.fromEntries(keys.map(k => [k.key, k.value]));
  const now = k => tune[k] ?? own[k], put = (k, v) => { if (String(v).trim() === '' || Number(v) === own[k]) delete tune[k]; else tune[k] = v; };
  const field = k => el('label', { class: 'rec' }, el('div', { class: 'grow' }, el('div', {}, HELP[k]?.[0] || k), el('div', { class: 'dim' }, HELP[k] ? `${k} · ${HELP[k][1]} · Comskip uses ${own[k]}` : `Comskip uses ${own[k]}`)),
    el('input', { class: 'num', id: 'cs-' + k, inputMode: 'decimal', value: now(k), on: { input: e => put(k, e.target.value) } }));
  const sections = new Map();
  for (const k of keys) if (k.key !== 'detect_method' && !HELP[k.key]) sections.set(k.section, [...(sections.get(k.section) || []), k.key]);
  const save = async v => { try { await call('setComskip', v); tune = null; await refresh(true); toast('Saved. This applies to the next cut.', true); } catch {} };
  $('#comskip').replaceChildren(
    el('div', { class: 'bar' }, btn('‹ Settings', () => { tab = 'settings'; tune = null; draw(); }), el('span', { class: 'grow' }),
      sure('reset', 'Reset all', "Go back to Comskip's own settings?", () => { confirming = null; save({}); }), btn('Save', () => save(tune), 'main')),
    el('p', { class: 'dim' }, 'Changes apply to the next cut. To redo a recording that is not encoded yet, use Cut again on its card.'),
    el('div', { class: 'card' }, el('h3', {}, 'Look for'), ...LOOK.map(([bit, t]) => el('label', { class: 'rec' },
      el('input', { type: 'checkbox', checked: !!(Number(now('detect_method')) & bit), on: { change: e => { const v = Number(now('detect_method')); put('detect_method', e.target.checked ? v | bit : v & ~bit); if (v && !e.target.checked && v === bit) tune.detect_method = 0; } } }), t))),
    el('div', { class: 'card' }, el('h3', {}, 'Common settings'), ...Object.keys(HELP).map(field)),
    ...[...sections].map(([name, ks]) => el('details', { class: 'card', open: opened.has(name), on: { toggle: e => { e.target.open ? opened.add(name) : opened.delete(name); } } }, el('summary', {}, name), ...ks.map(field))));
}
const code = (text, note) => el('div', { class: 'code' }, el('pre', {}, text), btn('Copy', async () => { await call('copy', text); toast('Copied.', true); }), note || '');
const WHAT = [['process', 'Import and process'], ['download', 'Only download the original']];
function autoCard(auto) {
  const s = view.settings, dl = auto.some(([, a]) => a.mode === 'download') && !s.downloadDir;
  const row = ([id, a]) => { const n = el('select', { ariaLabel: `What to do with ${a.title}`, on: { change: e => act('setAuto', id, e.target.value)() } }, WHAT.map(([v, t]) => el('option', { value: v }, t))); n.value = a.mode;
    return el('div', { class: 'rec' }, el('span', { class: 'grow' }, a.title), n, btn('Remove', act('setAuto', id, false))); };
  const plain = find.trim().toLowerCase(), list = adding ? shows().filter(x => !view.auto[x.id] && x.title.toLowerCase().includes(plain)) : [];
  return el('div', { class: 'card' }, el('h3', {}, 'Always import'),
    el('div', { class: 'dim' }, 'When your HDHomeRun records a new episode of a show on this list, Clean Sweep brings it in by itself. Recordings you already have are left alone.'),
    view.pollProblem && el('div', { class: 'hold' }, view.pollProblem),
    auto.length ? auto.map(row) : el('p', {}, 'No shows chosen, so nothing is imported by itself.'),
    dl && el('div', { class: 'hold row' }, el('span', { class: 'grow' }, 'Choose where original recordings go.'), btn('Choose folder…', async () => { try { const p = await call('pickFolder', ''); if (p) { await call('setSettings', { downloadDir: p }); await refresh(true); } } catch {} })),
    el('div', { class: 'row' }, adding ? btn('Done', () => { adding = false; find = ''; draw(); }) : btn('Add a show', () => { adding = true; draw(); if (!recs) load(); }, 'main'),
      auto.length && !adding ? btn('Check now', act('check')) : '', auto.length && !adding ? el('span', { class: 'dim' }, 'Clean Sweep looks every 30 minutes while it is open.') : ''),
    adding && el('div', {}, el('div', { class: 'row' }, el('input', { id: 'auto-find', class: 'grow', placeholder: 'Find a show on your HDHomeRun', ariaLabel: 'Find a show', value: find, on: { input: e => { find = e.target.value; draw(); } } })),
      loading ? el('p', { class: 'dim' }, 'Reading the list from your HDHomeRun…') : !recs ? el('p', {}, 'The list could not be read. ', btn('Try again', load)) : list.length ? el('div', { class: 'pick' }, list.map(x => el('div', { class: 'rec' }, el('span', { class: 'grow' }, x.title), btn('Add', act('setAuto', x.id, true))))) : el('p', { class: 'dim' }, plain ? 'No other show has that in its title.' : 'Every show is on the list already.')));
}
function drawAutomate() {
  const s = view.settings, save = async c => { try { await call('setSettings', c); } catch {} await refresh(true); };
  const tick = (k, t) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: s[k], on: { change: e => save({ [k]: e.target.checked }) } }), t);
  const auto = Object.entries(view.auto).sort(([, x], [, y]) => x.title.localeCompare(y.title)), downloads = auto.some(([, a]) => a.mode === 'download'), makes = !!s.watchDir || !auto.length || auto.some(([, a]) => a.mode === 'process');
  const ready = [
    [!!s.hdhr || !!s.watchDir, 'Recordings can come in (an HDHomeRun or a watch folder)'],
    [!!auto.length || !!s.watchDir, 'Something brings them in by itself (a show on the Always import list, or a watch folder)'],
    ...(downloads ? [[!!s.downloadDir, 'A folder for original recordings is chosen']] : []), ...(!makes ? [] : [[!!s.reviewDir && !!s.libraryShows, 'Review and library folders are chosen'], [s.autoApprove, 'Finished videos move to the library without asking'], [!s.checkCuts, 'Preview is off in Settings']])];
  const cli = info ? info.cli : '…', q = t => `"${t.replace(/(["\\$`])/g, '\\$1')}"`;
  $('#automate').replaceChildren(
    el('div', { class: 'card' }, el('h3', {}, 'Set and forget'), el('div', { class: 'dim' }, 'When every line has a check, new recordings are handled from start to finish while the app is open. Try a few with review on first.'),
      ...ready.map(([ok, t]) => el('div', { class: ok ? 'ok' : 'dim' }, `${ok ? '✓' : '○'} ${t}`)),
      el('div', { class: 'gap' }, tick('autoApprove', 'Move finished videos to the library without asking me'),
        el('div', { class: 'dim' }, 'A recording that looks off is set aside with its original kept, and the rest go through.'),
        tick('keepAwake', 'Keep this Mac awake while Clean Sweep is open'))),
    autoCard(auto),
    el('div', { class: 'card' }, el('h3', {}, 'Open when you log in'), el('div', {}, 'In Apple menu > System Settings > General > Login Items & Extensions, click the Add button below the list, choose Clean Sweep, then click Add.'), el('div', { class: 'row' }, btn("Apple's instructions", act('open', 'login')))),
    el('div', { class: 'card' }, el('h3', {}, 'Command line'),
      info?.moved && el('div', { class: 'hold' }, 'Move Clean Sweep to your Applications folder and open it again first. macOS is running it from a temporary place, so this path would stop working.'),
      el('div', {}, 'Paste this into Terminal once, so you can type cleansweep from anywhere:'), code(`ln -sf ${q(cli)} "$(brew --prefix)/bin/cleansweep"`),
      el('div', {}, 'Then, with the app open:'),
      code('cleansweep status\ncleansweep recordings --shows --find "columbo"\ncleansweep import --show "Columbo"\ncleansweep import --show "Columbo" --original\ncleansweep auto add "Columbo"\ncleansweep encode all\ncleansweep approve all\ncleansweep history'),
      el('div', { class: 'dim' }, 'cleansweep help lists every command. Add --json to use the answers in a script.')),
    el('div', { class: 'card' }, el('h3', {}, 'Example script'),
      el('div', {}, 'This does everything there is to do and then stops, encodes included. Quit the app before you run it. It uses the same settings as the app.'),
      code(`#!/bin/zsh\n# Import new recordings of Always import shows, cut, encode and file them.\n${q(cli)} run --once\ncase $? in\n  0) echo "All done." ;;\n  2) echo "Some recordings need you. Open Clean Sweep to see them." ;;\n  *) echo "Something went wrong. See the message above." ;;\nesac`)),
    el('div', { class: 'card' }, el('h3', {}, 'History'), past === null ? el('div', { class: 'dim' }, 'Loading…') : past.length ? past.map(h => el('div', { class: 'rec' }, el('div', { class: 'grow' }, el('div', { class: 'path' }, [h.event[0].toUpperCase() + h.event.slice(1), h.name].filter(Boolean).join(' · ')), el('div', { class: 'dim path' }, new Date(h.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + (h.detail ? ' · ' + h.detail : ''))))) : el('p', { class: 'dim' }, 'Nothing yet.')));
}

function drawAbout() {
  const link = (t, k) => el('button', { class: 'link', on: { click: act('open', k) } }, t);
  const credit = (name, k, what) => el('div', { class: 'rec' }, el('div', { class: 'grow' }, k ? link(name, k) : name, el('div', { class: 'dim' }, what)));
  $('#about').replaceChildren(
    el('div', { class: 'card' }, el('h3', {}, 'Clean Sweep ' + (info?.version || '')), el('p', {}, 'Clean Sweep removes commercials from HDHomeRun recordings, saves the captions, and encodes and names the result for your media library.'),
      el('p', {}, `Designed by ${info?.author || ''}, coded by Claude, an AI model made by Anthropic. Free to use and change under the MIT license.`),
      el('p', {}, 'Clean Sweep is a free, independent add-on for people who own an HDHomeRun. It is not made, endorsed or supported by Silicondust, and it is not affiliated with them. HDHomeRun is their product and trademark.')),
    el('div', { class: 'card' }, el('h3', {}, 'Built with open source'),
      credit('Comskip', 'comskip', 'Finds the commercials. GNU GPL version 2. Installed separately the first time it is needed.'),
      credit('FFmpeg', 'ffmpeg', 'Reads, cuts and encodes video and audio, using SVT-AV1, x264, x265 and LAME. Installed separately through Homebrew, under each project\'s own license.'),
      credit('Homebrew', 'homebrew', 'Installs the tools above. BSD 2-Clause.'),
      credit(`Electron ${info?.electron || ''}`, 'electron', 'Runs the app window. MIT. Includes Chromium and Node.js.'),
      el('div', { class: 'row' }, btn('Show license files', act('licenses')))),
    el('div', { class: 'card' }, el('h3', {}, 'Documentation used'), credit('HDHomeRun DVR', 'hdhomerun', 'How recordings are listed and devices are found, as published by Silicondust.'), credit('Jellyfin', 'jellyfin', 'How shows and movies are named.'), credit('Plex', 'plex', 'How shows and movies are named.')));
}

// ---------- first-run setup. Nothing is saved until the last step.
function startSetup() { wiz = { step: 0, v: { ...view.settings }, found: null, looking: false }; tab = 'setup'; draw(); }
async function look() {
  if (wiz.looking) return; const w = wiz; w.looking = true; draw();
  try { w.found = await call('findDevices'); const d = w.found.devices.filter(x => x.records); if (!w.v.hdhr && d.length) w.v.hdhr = d[0].address; } catch { w.found = { devices: [] }; }
  w.looking = false; if (wiz === w) draw();
}
function drawSetup() {
  const w = wiz, v = w.v, set = (k, x) => { v[k] = x; draw(); };
  const radio = (k, x, t, help) => el('label', { class: 'choice' + (v[k] === x ? ' on' : '') }, el('input', { type: 'radio', name: k, checked: v[k] === x, on: { change: () => set(k, x) } }), el('div', {}, el('div', {}, t), help && el('div', { class: 'dim' }, help)));
  const folder = (k, t, help) => el('div', { class: 'rec' }, el('div', { class: 'grow' }, el('div', {}, t), el('div', { class: 'dim path' }, v[k] || help)), v[k] ? btn('Clear', () => set(k, '')) : '', btn('Choose…', async () => { const p = await call('pickFolder', v[k]); if (p) set(k, p); }));
  const only = v.mode === 'download';
  const steps = [
    ['Where are your recordings?', () => {
      if (!w.found && !w.looking) setTimeout(look);
      const d = (w.found?.devices || []);
      return [el('p', { class: 'dim' }, 'Clean Sweep looks for any HDHomeRun that keeps recordings: SCRIBE, SERVIO, FLEX with a drive, or the HDHomeRun record engine on a computer or network drive. If macOS asks, allow it to find devices on your local network.'),
        w.looking ? el('p', {}, 'Looking…') : '', ...d.filter(x => x.records).map(x => radio('hdhr', x.address, `${x.name} ${x.model}`.trim(), x.address)),
        !w.looking && w.found && !d.some(x => x.records) ? el('div', { class: 'hold' }, d.length ? 'An HDHomeRun answered, but it does not keep recordings.' : 'None answered. You can type its address, or leave this empty and use a watch folder.') : '',
        el('div', { class: 'row' }, 'Address', el('input', { class: 'grow', id: 'w-addr', value: v.hdhr, on: { input: e => { v.hdhr = e.target.value; } } }), btn('Look again', look))];
    }],
    ['What should Clean Sweep do?', () => [radio('mode', 'process', 'Process recordings', 'Save the captions, encode the video, and name it for your library.'), radio('mode', 'download', 'Only download the originals', 'Copy untouched recordings from the HDHomeRun to a folder.'), el('p', { class: 'dim' }, 'Shows you add to Always import start with this choice. You can change it for each show in the Automate tab.'),
      only ? '' : el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: v.cutCommercials, on: { change: e => set('cutCommercials', e.target.checked) } }), 'Remove commercials')]],
    ['Where should things go?', () => only ? [folder('downloadDir', 'Original recordings', 'Not chosen yet')] : [
      folder('workDir', 'Work on recordings in', "Clean Sweep's own folder on this Mac"), folder('reviewDir', 'Finished videos wait in', 'Not chosen yet'),
      folder('libraryShows', 'Approved TV shows go to', 'Not chosen yet'), folder('libraryMovies', 'Approved movies go to', 'Not chosen yet'),
      folder('watchDir', 'Also process files that appear in (optional)', 'No watch folder')]],
    ...(only ? [] : [['Do you want to check the results?', () => [
      el('div', {}, 'When a video is finished'), radio('autoApprove', false, 'Let me review it first', 'Recommended until you trust the results.'), radio('autoApprove', true, 'Move it to my library without asking', 'Recordings that look off are still set aside for you.'),
      el('div', { class: 'gap' }, v.autoApprove ? 'Until the video is in my library, keep' : 'Until I approve the video, keep'), radio('deleteWhen', 'approved', 'The first cut and the original recording', 'Safest. Uses the most space.'), radio('deleteWhen', 'done', 'Only the first cut', 'The original on this Mac is deleted as soon as the video is finished. The recording on the HDHomeRun stays.')]]]),
    ['Tools on this Mac', () => { const t = toolsState; return [el('p', { class: 'dim' }, 'Clean Sweep uses these free tools.'), ...(t ? [
      el('div', { class: t.brew ? 'ok' : '' }, `${t.brew ? '✓' : '✗'} Homebrew${t.brew ? '' : ': install it from brew.sh, then check again'}`), el('div', { class: t.ffmpeg ? 'ok' : '' }, `${t.ffmpeg ? '✓' : '✗'} ffmpeg`), el('div', { class: t.comskip ? 'ok' : 'dim' }, `${t.comskip ? '✓' : '○'} Comskip${t.comskip ? '' : ': installs itself with the first recording'}`)] : [el('p', {}, 'Checking…')]),
      el('div', { class: 'row' }, !t?.brew ? btn('Open brew.sh', act('open', 'homebrew')) : '', btn('Check again', checkTools), t?.brew && !t.ffmpeg ? btn('Install ffmpeg', async () => { toolsState = null; draw(); try { await call('installFfmpeg'); } catch {} checkTools(); }) : '')]; }],
  ];
  w.step = Math.min(w.step, steps.length - 1);
  const [head, body] = steps[w.step], last = w.step === steps.length - 1;
  const leave = async all => { try { await call('setSettings', all ? { ...v, setupDone: true } : { setupDone: true }); wiz = null; tab = all && v.hdhr ? 'hdhr' : 'queue'; await refresh(true); if (tab === 'hdhr') load(); } catch {} };
  $('#setup').replaceChildren(el('div', { class: 'card wiz' }, el('div', { class: 'dim' }, `Setup, step ${w.step + 1} of ${steps.length}`), el('h1', {}, head), ...body(),
    el('div', { class: 'row end' }, btn('Skip setup', () => leave(false)), el('span', { class: 'grow' }), w.step ? btn('Back', () => { w.step--; draw(); }) : '',
      last ? btn('Finish', () => leave(true), 'main') : btn('Next', () => { w.step++; draw(); }, 'main'))));
}
async function checkTools() { toolsState = null; if (tab === 'settings') draw(); try { toolsState = await call('tools'); } catch {} draw(); }

function draw() {
  if (!view) return;
  const f = document.activeElement, keep = f?.id && { id: f.id, value: f.value, at: f.selectionStart };
  const secs = [...document.querySelectorAll('input[id^=sec-]')].map(i => [i.id, i.value]);
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === (tab === 'comskip' ? 'settings' : tab)));
  for (const t of ['queue', 'hdhr', 'settings', 'comskip', 'automate', 'about', 'setup']) $('#' + t).hidden = t !== tab;
  if (draw.tab !== tab) { $('main').scrollTop = 0; draw.tab = tab; }
  const b = [];
  if (view.lowSpace) b.push(el('div', { class: 'hold card' }, view.lowSpace));
  if (view.watchProblem) b.push(el('div', { class: 'hold card' }, view.watchProblem));
  if (view.existing) b.push(el('div', { class: 'card row', style: 'margin-top:0' }, el('span', { class: 'grow' }, `${view.existing} recording${view.existing > 1 ? 's were' : ' was'} already in the watch folder and left alone. If you process them, each original is deleted ${view.settings.deleteWhen === 'done' ? 'once its video is done' : 'after its video is approved'}.`), btn('Process them', act('processExisting'))));
  if (toolsState && !(toolsState.ffmpeg && toolsState.python && (toolsState.comskip || toolsState.brew)) && !['settings', 'setup'].includes(tab)) b.push(el('div', { class: 'hold card' }, 'Some tools are missing on this Mac. See the bottom of Settings.'));
  document.querySelector('nav').hidden = tab === 'setup';
  $('#banner').replaceChildren(...(tab === 'setup' ? [] : b));
  ({ queue: drawQueue, hdhr: drawHdhr, settings: drawSettings, comskip: drawComskip, automate: drawAutomate, about: drawAbout, setup: drawSetup })[tab]();
  for (const [id, v] of secs) { const n = document.getElementById(id); if (n) n.value = v; }
  if (keep) { const n = document.getElementById(keep.id); if (n) { n.value = keep.value; n.focus(); try { n.setSelectionRange(keep.at, keep.at); } catch {} } }
}
async function refresh(force) {
  view = await call('view');
  // Leave a form alone while someone is typing or choosing in it.
  if (!force && ((editing || player || removing) && tab === 'queue' || tab !== 'queue')) return;
  if (pressed) { late = true; return; }    // replacing a button mid-click would lose the click
  draw();
}
let pressed = false, late = false;
addEventListener('pointerdown', () => { pressed = true; }, true);
// Only the window's own blur counts: pressing a button also blurs the field that was being typed in, and that comes before the click.
for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, ev => (e !== 'blur' || ev.target === window) && setTimeout(() => { pressed = false; if (late) { late = false; refresh(false); } }, 0), true);
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => { closePlayer(); removing = null; tab = b.dataset.tab; confirming = null; draw(); if (tab === 'hdhr' && !recs) load(); if (tab === 'automate') { past = null; call('history').then(h => { past = h; draw(); }, () => {}); } }));
app.onChange(() => refresh(false));
call('about').then(a => { info = a; draw(); });
refresh(true).then(() => { if (!view.settings.setupDone) startSetup(); });
checkTools();
