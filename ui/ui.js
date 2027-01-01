'use strict';
const $ = s => document.querySelector(s);
const WIN = app.windows, HERE = WIN ? 'this PC' : 'this Mac';
let atLogin = false, view = null, tab = 'queue', recs = null, picked = new Set(), filter = '', loading = false, toolsState = null, editing = null, confirming = null, show = null, tune = null, kind = 'all', info = null, past = null, wiz = null, player = null, adding = false, find = '', removing = null, bulk = null, asking = null, clearing = null;
const opened = new Set();

// Text is always set as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
    else if (k === 'class') n.className = v; else n[k] = v;
  }
  n.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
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
// Where does the show start? One panel, one video at a time. Every time in it belongs to the video named at the top, and one button cuts.
const canSee = j => [...(j.hasCut || j.step === 'review' ? ['copy'] : []), ...(j.hasOriginal || j.url ? ['original'] : [])];
const videoName = (j, from) => from === 'original' ? ['Original', 'the original', 'nothing removed'] : j.hasCut ? ['First cut', 'the first cut', 'commercials removed'] : ['Finished video', 'the finished video', 'commercials removed'];
const readTime = t => { const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(t); return m ? Number(m[1] || 0) * 60 + Number(m[2]) : NaN; };
function openPlayer(j, from = canSee(j)[0]) {
  const p = player = { id: j.id, from, video: null, marks: [], failed: false, typed: null };
  draw();
  app.call('clip', j.id, from).then(r => {
    if (player !== p) return;
    if (r.error) p.failed = r.error;
    else {
      const quiet = r.ok.marks.filter(m => m.quiet);
      p.marks = (quiet.length ? quiet : r.ok.marks).slice(0, 6);
      p.video = el('video', { src: r.ok.url, controls: true, autoplay: true, ariaLabel: `The beginning of ${videoName(j, from)[1]}` });
      for (const e of ['timeupdate', 'seeking', 'seeked']) p.video.addEventListener(e, () => p.show?.());
      p.video.addEventListener('play', () => { p.typed = null; p.show?.(); });
    }
    draw(); document.querySelector('.panel')?.scrollIntoView({ block: 'nearest' });
  });
}
function closePlayer() { if (player) { player.video?.pause(); player = null; app.call('closeClip'); } }
async function startAt(j, t, from) {
  try {
    const r = await call(...(j.step === 'review' ? ['redo', j.id] : ['decide', j.id, 'start']), t, from);
    closePlayer(); await refresh(true);
    toast(r?.again ? 'Downloading the original again, then cutting it from there.' : 'Cutting from there.', true);
  } catch {}
}
function startPanel(j) {
  const p = player, v = p.video, [title, name, what] = videoName(j, p.from), sees = canSee(j);
  const at = () => p.typed ?? v?.currentTime ?? 0;
  const go = t => { t = Math.max(0, t); if (v && t <= (v.duration || 0)) { p.typed = null; v.pause(); v.currentTime = t; } else { v?.pause(); p.typed = t; } p.show(); };
  const cut = btn('', () => { v?.pause(); startAt(j, String(Math.round(at() * 100) / 100), p.from); }, 'main big'), beyond = el('div', { class: 'dim' });
  p.show = () => { const t = at(); cut.textContent = t > 0 ? `The show starts here, at ${clock(t)}` : 'The show starts here'; cut.disabled = !(t > 0);
    beyond.textContent = p.typed !== null && v ? `${clock(t)} is past the part shown here, so you can't see it in this player.` : ''; };
  const type = el('input', { class: 'num', id: `sec-${j.id}-${p.from}`, placeholder: 'm:ss', ariaLabel: `Go to a time in ${name}` });
  const typed = () => { const t = readTime(type.value); if (t >= 0) go(t); else toast('Type a time such as 0:53.'); };
  type.addEventListener('keydown', e => { if (e.key === 'Enter') typed(); });
  const panel = el('div', { class: 'panel ' + p.from },
    sees.length > 1 ? el('div', { class: 'tabs', role: 'group', ariaLabel: 'Choose the video to watch' }, sees.map(k => el('button', { class: k === p.from ? 'on' : '', ariaPressed: String(k === p.from), on: { click: () => { if (k !== p.from) { p.video?.pause(); openPlayer(j, k); } } } }, (k === p.from ? '✓ ' : '') + videoName(j, k)[0]))) : '',
    el('div', { class: 'screen' }, el('div', { class: 'banner' }, el('span', {}, "You're watching: "), el('b', {}, title.toUpperCase()), el('span', {}, ` (${what})`)),
      v || el('div', { class: 'wait' }, p.failed ? `This video could not be shown here.\n${p.failed}` : `Getting the beginning of ${name} ready…`)),
    v || p.failed ? [
      el('div', { class: 'row' }, v ? [['−5 s', -5], ['−1 s', -1], ['+1 s', 1], ['+5 s', 5]].map(([t, d]) => btn(t, () => go(at() + d))) : '', el('span', { class: 'grow' }), el('label', { htmlFor: type.id }, v ? 'Go to' : 'Time'), type, btn(v ? 'Go' : 'Set', typed)),
      p.marks.length ? el('div', { class: 'row' }, el('span', {}, 'Jump to a black screen:'), p.marks.map(m => btn(clock(m.at), () => go(m.at)))) : '',
      beyond, el('div', { class: 'row' }, cut, btn(`Open all of ${name}`, act('play', j.id, p.from === 'original' ? 'original' : j.hasCut ? 'cut' : 'result')), el('span', { class: 'grow' }), btn('Cancel', () => { closePlayer(); draw(); })),
      el('div', { class: 'dim' }, [`Everything in ${name} before that moment is removed.`, j.step === 'review' && 'The finished video is deleted and made again.', (p.from === 'original' ? !j.hasOriginal : !j.hasCut) && 'The original is downloaded from the HDHomeRun again first.'].filter(Boolean).join(' '))]
      : el('div', { class: 'row' }, el('span', { class: 'grow' }), btn('Cancel', () => { closePlayer(); draw(); })));
  p.show();
  if (p.from === 'original' && !j.hasOriginal) [...panel.querySelectorAll('button')].find(b => b.textContent.startsWith('Open all'))?.remove();
  return panel;
}
function holdButtons(j) {
  const play = (w, t) => btn(t, act('play', j.id, w)), find = (t, cls) => btn(t, () => openPlayer(j), cls);
  const accept = (t, cls) => btn(t, act('decide', j.id, 'accept'), cls);
  switch (j.hold.kind) {
    case 'preview': if (j.options.mark) return [j.hasOriginal && play('original', 'Play the original'), accept('Mark these, continue', 'main')];
      return [j.hasCut && play('cut', 'Play the first cut'), j.hasOriginal && play('original', 'Play the original'), accept('Cuts are good, continue', 'main'), find('Change the start…')];
    case 'start': return [find('Find the start…', 'main'), accept('Start is fine, continue')];
    case 'nocut': if (j.options.mark) return [j.hasOriginal && play('original', 'Play the original'), accept('Use it without marks', 'main')];
      return [find('Find the start…', 'main'), j.hasOriginal && play('original', 'Play the original'), accept('Use it uncut')];
    case 'nocaptions': return [accept('Continue without an .srt', 'main')];
    case 'sound': return [j.hasOriginal && play('original', 'Play the original'), accept('Continue with the gaps', 'main')];
    case 'oddcaptions': return [btn('Continue without an .srt', act('decide', j.id, 'nosrt'), 'main'), accept('Use these captions')];
    case 'srtgone': return [accept('Continue without an .srt', 'main')];
    case 'short': return [play('original', 'Play it'), btn('Download again', act('decide', j.id, 'retry'), 'main'), accept('Use it anyway')];
    default: return [btn('Try again', act('decide', j.id, 'retry'), 'main')];
  }
}

function card(j) {
  const m = j.meta, two = n => String(n).padStart(2, '0');
  const title = m.title + (m.year ? ` (${m.year})` : '') + (m.kind === 'show' && j.nameReady ? ` S${two(m.season)}E${two(m.episode)}` : '');
  const mark = j.options.mark && !j.options.noCut, gone = j.keep ? 'The original file stays.' : j.source === 'watch' ? 'The file in the watch folder stays.' : 'The local copy is deleted.';
  const c = el('div', { class: 'card' }, el('h3', {}, title), el('div', { class: 'dim path' }, j.name), j.auto ? el('div', { class: 'dim' }, 'Brought in by Always import') : '', j.sound?.layout ? el('div', { class: 'dim' }, `ATSC 3.0 sound: Dolby AC-4 converted to AC-3, ${j.sound.layout}`) : '', j.keepsPicture && ['encode', 'deliver', 'review'].includes(j.step) ? el('div', { class: 'dim' }, 'Picture: already HEVC (H.265), so it is kept as it is') : '');
  if (j.step === 'done') { c.append(el('div', { class: 'dim path' }, (j.saveTo ? 'Original saved: ' : 'In your library: ') + j.stored)); if (j.warning) c.append(el('div', { class: 'hold' }, j.warning));
    if (j.offHdhr) c.append(el('div', { class: 'dim' }, 'Deleted from the HDHomeRun.')); else if (j.rec) c.append(el('div', { class: 'row' }, btn('Delete from HDHomeRun…', () => askDelete(j.rec))), deleteForm(j.rec));
    return c; }
  if (j.running) c.append(el('div', {}, [j.step === 'encode' && j.keepsPicture ? 'Making the video' : DOING[j.step], j.note, j.progress !== null && Math.floor(j.progress * 100) + '%'].filter(Boolean).join(' · ')),
    el('progress', j.progress === null ? {} : { max: 1, value: j.progress }));
  else if (!j.hold && j.step !== 'review') c.append(el('div', { class: 'dim' },
    j.step === 'encode' && j.keepsPicture ? 'Next to finish' : j.step === 'encode' ? (j.encodeNow || view.night ? 'Next to encode' : `Encodes at ${view.settings.nightStart}`) : STEP[j.step]));
  // While the start is being found, the card shows nothing else, so no time from another video is on it.
  if (player?.id === j.id && !j.running) { c.append(startPanel(j)); return c; }
  if (j.hold?.kind === 'never') {
    c.append(el('div', { class: 'hold' }, j.hold.text), el('div', { class: 'row' }, sure(j.id, 'Remove', `Take this one off the list? ${gone}${j.source === 'hdhr' && !j.offHdhr ? ' The recording on your HDHomeRun stays.' : ''}`, act('drop', j.id))));
    return c;
  }
  if (j.hold) c.append(el('div', { class: 'hold' }, j.hold.kind === 'start' ? "I'm not sure where this show starts. The end of the prior program may still be at the beginning." : j.hold.text), el('div', { class: 'row' }, holdButtons(j)));
  const jumped = j.jumps || [];
  if (jumped.length && (['start', 'nocut', 'preview'].includes(j.hold?.kind) || j.step === 'review')) c.append(el('div', { class: 'hold' }, jumped.map(t => el('div', {}, t))));
  if (j.report && ['start', 'nocut', 'preview'].includes(j.hold?.kind) || j.report && j.step === 'review') c.append(el('details', { open: opened.has(j.id), on: { toggle: e => { e.target.open ? opened.add(j.id) : opened.delete(j.id); } } }, el('summary', { class: 'dim' }, mark ? 'What was marked' : 'What was cut (times in the original)'), el('pre', {}, j.report.split('\n').filter(l => !l.startsWith("The recording's timing jumps")).join('\n'))));
  if (j.warning) c.append(el('div', { class: 'hold' }, j.warning));
  if (editing?.id === j.id) { c.append(nameForm(j)); return c; }
  if (!j.nameReady && !j.saveTo) c.append(el('div', { class: 'hold' }, "I can't tell the season and episode from the file name. Fill in the name before you approve it."));
  const row = el('div', { class: 'row' });
  if (j.step === 'review' && !j.running) row.append(btn('Play', act('play', j.id, 'result')), btn(WIN ? 'Show in File Explorer' : 'Show in Finder', act('reveal', j.id, 'result')),
    el('span', { class: 'dim' }, `${(j.review.size / 1e6).toFixed(0)} MB${j.review.srt ? ' + .srt' : ', no .srt'}`));
  if (j.redoable && !j.running) row.append(btn('Wrong start…', () => openPlayer(j)));
  if (j.step === 'encode' && !j.running && !j.hold && !j.encodeNow && !j.keepsPicture && !view.night) row.append(btn('Encode now', act('encodeNow', j.id)));
  if (!j.running && (j.hasOriginal || j.url) && (j.step === 'captions' || j.step === 'encode' || ['start', 'nocut', 'preview'].includes(j.hold?.kind))) row.append(btn(mark ? 'Look for commercials again' : 'Cut again', act('recut', j.id)));
  if (!j.running && !j.saveTo) row.append(btn('Edit name', () => { editing = { id: j.id, meta: { ...m } }; draw(); }));
  if (!(j.running && ['deliver', 'approve'].includes(j.step))) row.append(j.step === 'review'
    ? sure(j.id, 'Delete result', `Permanently delete this video and .srt?${j.keep ? ' The original file stays.' : j.source === 'hdhr' ? ' You can import it again from the HDHomeRun.' : j.cleaned ? ' The original was already deleted.' : ' The original in the watch folder stays.'}`, act('drop', j.id))
    : sure(j.id, 'Remove', `Stop working on this one? ${gone}`, act('drop', j.id)));
  if (j.step === 'review' && !j.running) row.append(el('span', { class: 'grow' }), el('button', { class: 'main', disabled: !j.nameReady, on: { click: act('approve', j.id) } }, 'Approve'));
  c.append(row);
  return c;
}

const openFiles = () => btn('Open files…', act('addFiles'));
// Taking many unfinished recordings off the list, a show at a time or by episode.
function clearPage(c) {
  const by = new Map(), js = view.jobs.filter(j => j.removable), left = view.jobs.filter(j => j.offHdhr && ['download', 'cut', 'captions', 'encode'].includes(j.step)).length;
  for (const j of js) { const t = j.meta.title || j.name; if (!by.has(t)) by.set(t, []); by.get(t).push(j); }
  const ids = js.filter(j => c.on.has(j.id)).map(j => j.id), n = ids.length, two = x => String(x).padStart(2, '0');
  const ep = j => j.meta.kind === 'show' && j.meta.season !== null && j.meta.episode !== null ? `S${two(j.meta.season)}E${two(j.meta.episode)}` : j.name;
  const box = list => { const k = list.filter(j => c.on.has(j.id)).length; return el('input', { type: 'checkbox', checked: k === list.length, indeterminate: k > 0 && k < list.length, disabled: !!c.busy, on: { change: e => { list.forEach(j => e.target.checked ? c.on.add(j.id) : c.on.delete(j.id)); draw(); } } }); };
  const show = ([t, list]) => { const k = list.filter(j => c.on.has(j.id)).length, open = c.open.has(t);
    return el('div', { style: 'padding:8px 0' }, el('div', { class: 'row', style: 'margin:0' }, el('label', { class: 'recl grow' }, box(list), el('div', { class: 'grow' }, el('div', {}, t), el('div', { class: 'dim' }, many(list.length) + (k && k < list.length ? `, ${k} checked` : '')))),
      list.length > 1 ? btn(open ? 'Hide episodes' : 'Choose episodes', () => { open ? c.open.delete(t) : c.open.add(t); draw(); }) : ''),
      ...(open ? list.slice().sort((a, b) => ep(a).localeCompare(ep(b), undefined, { numeric: true })).map(j => el('label', { class: 'check', style: 'margin-left:26px' }, box([j]), ep(j))) : [])); };
  const go = el('button', { class: 'main', disabled: !n || !!c.busy, on: { click: async () => {
    c.busy = true; draw();
    try { const k = await call('dropMany', ids); toast(`Took ${many(k)} off the list.`, true); clearing = null; recs = null; } catch {}
    c.busy = false; await refresh(true);
  } } }, c.busy ? 'Removing…' : n ? `Remove ${many(n)}` : 'Remove');
  return el('div', { class: 'card bulk' }, el('h3', {}, 'Remove recordings from this list'), el('div', {}, 'Check what to take off the list. Nothing is deleted from your HDHomeRun or your watch folder, and finished videos stay.'),
    el('div', { class: 'dim' }, `If one was already downloaded, the copy on ${HERE} is deleted.`), el('div', { class: 'row' }, go, btn('Cancel', () => { clearing = null; draw(); })), ...[...by].sort((a, b) => b[1].length - a[1].length).map(show),
    left ? el('div', { class: 'hold' }, `${many(left)} not listed here: deleted from the HDHomeRun, so the copy on ${HERE} may be the last one. Use Remove on the recording itself.`) : '');
}
function drawQueue() {
  if (clearing) { $('#queue').replaceChildren(clearPage(clearing)); return; }
  const s = $('#queue'), js = view.jobs, groups = [
    ['Needs you', js.filter(j => j.hold)], ['Ready to review', js.filter(j => !j.hold && (j.step === 'review' || j.step === 'approve'))],
    ['In progress', js.filter(j => !j.hold && !['review', 'approve', 'done'].includes(j.step))]];
  const out = js.length ? [el('div', { class: 'row', style: 'margin-top:0' }, el('span', { class: 'grow' }), js.filter(j => j.removable).length > 1 ? btn('Remove several…', () => { clearing = { on: new Set(), open: new Set() }; draw(); $('main').scrollTop = 0; }) : '', openFiles())] : [];
  for (const [t, list] of groups) if (list.length) {
    const wait = t === 'In progress' && list.some(j => j.step === 'encode' && !j.running && !j.encodeNow && !j.keepsPicture) && !view.night;
    out.push(el('h2', { class: 'row' }, t, t === 'Ready to review' && list.filter(j => j.nameReady).length > 1 && btn('Approve all', act('approveAll')), wait && btn('Encode all now', act('encodeNow', null))), ...list.map(card));
  }
  const done = js.filter(j => j.step === 'done').reverse();
  if (done.length) out.push(el('h2', { class: 'row' }, 'Finished', btn('Clear this list', act('clearDone'))), ...done.map(card));
  if (!js.length) out.push(el('div', { class: 'card' }, el('h3', {}, 'No recordings yet'), el('div', { class: 'dim' },
    view.settings.watchDir ? 'New recordings in your watch folder show up here. You can also import from the HDHomeRun.' : 'Pick recordings in the Import tab, or choose a watch folder in Settings.'), el('div', { class: 'row' }, openFiles(), el('span', { class: 'dim' }, 'Work on .ts and .mpg recordings you already have. Files you open are never deleted.'))));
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

// Recordings that are selected but not in the list on screen: another show's, or hidden by the TV shows and Movies buttons.
const unseen = () => (recs?.recordings || []).filter(r => picked.has(r.id) && !(r.show === show && (kind === 'all' || r.movie === (kind === 'movies'))));
const label = r => [r.title, r.episodeNumber, r.episodeTitle].filter(Boolean).join(' · ');
async function bring(original, sure) {
  const away = unseen();
  // Nothing comes in that the person can't see: with selections in more than the show on screen, name them all first.
  if (!sure && away.length) { const list = recs.recordings.filter(r => picked.has(r.id)); asking = { original, list, away: new Set(away.map(r => r.id)) }; draw(); $('main').scrollTop = 0; return; }
  asking = null;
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
function askPage(a) {
  const n = a.list.filter(r => picked.has(r.id)).length, here = a.list.filter(r => !a.away.has(r.id)), away = a.list.filter(r => a.away.has(r.id));
  const row = r => el('label', { class: 'rec' }, el('input', { type: 'checkbox', checked: picked.has(r.id), on: { change: e => { e.target.checked ? picked.add(r.id) : picked.delete(r.id); draw(); } } }),
    el('div', { class: 'grow' }, el('div', {}, label(r)), el('div', { class: 'dim' }, [when(r), r.channel].filter(Boolean).join(' · '))));
  return el('div', { class: 'card bulk' }, el('h3', {}, 'You also have recordings selected in other places'), el('div', {}, `Only the ones with a check are ${a.original ? 'downloaded' : 'imported'}.`),
    here.length ? [el('h2', {}, `From the show on screen (${here.length})`), ...here.map(row)] : '', el('h2', {}, `Selected earlier, not on screen (${away.length})`), ...away.map(row),
    el('div', { class: 'row' }, el('button', { class: 'main', disabled: !n, on: { click: () => bring(a.original, true) } }, `${a.original ? 'Download' : 'Import'} ${many(n)}`), btn('Cancel', () => { asking = null; draw(); })));
}
// Deleting several. Three things have to happen: read the list, include the unfinished ones on purpose, and type how many.
async function askBulk() {
  const away = new Set(unseen().map(r => r.id)), b = bulk = { away, list: null, on: new Set(), again: false, result: null }; removing = null; draw(); $('main').scrollTop = 0;
  try { b.list = await call('deleteList', [...picked]); b.on = new Set(b.list.filter(x => !x.stop && !x.warning && !b.away.has(x.id)).map(x => x.id)); } catch { if (bulk === b) bulk = null; }
  draw();
}
async function runBulk(b, typed) {
  const ids = b.list.filter(x => b.on.has(x.id)).map(x => x.id);
  b.busy = true; draw();
  try { b.result = await call('deleteMany', ids, { typed, again: b.again, risky: b.list.filter(x => x.warning && b.on.has(x.id)).map(x => x.id) }); for (const id of b.result.gone) picked.delete(id); } catch {}
  b.busy = false; await refresh(true); if (b.result) load();
}
const many = n => `${n} recording${n === 1 ? '' : 's'}`;
function bulkPage(b) {
  const back = (t = 'Cancel') => btn(t, () => { bulk = null; draw(); });
  if (!b.list) return el('div', { class: 'card' }, 'Checking each recording…', el('div', { class: 'row' }, back()));
  if (b.result) { const r = b.result, n = r.gone.length;
    return el('div', { class: 'card' }, el('h3', {}, n === r.total ? `Deleted ${many(n)} from the HDHomeRun` : `Deleted ${n} of ${r.total}, then stopped`),
      r.problem ? el('div', { class: 'hold' }, `It stopped here:\n${r.problem}`) : '', n < r.total ? el('p', {}, r.problem ? 'The ones after it were not touched.' : 'You pressed Stop. The rest were not touched.') : '', el('div', { class: 'row' }, back('Done'))); }
  if (b.busy) { const d = view.deleting, stop = btn(d?.stopped ? 'Stopping…' : 'Stop', act('stopDeleting')); stop.disabled = !!d?.stopped;
    return el('div', { class: 'card' }, el('h3', {}, 'Deleting from the HDHomeRun'), el('div', {}, d ? `${d.done} of ${d.total} deleted${d.name ? ' · ' + d.name : ''}` : 'Checking…'), el('progress', d ? { max: d.total, value: d.done } : {}), el('div', { class: 'row' }, stop, el('span', { class: 'dim' }, 'Stopping keeps the ones that are left.'))); }
  const safe = b.list.filter(x => !x.stop && !x.warning && !b.away.has(x.id)), other = b.list.filter(x => !x.stop && !x.warning && b.away.has(x.id)), risky = b.list.filter(x => !x.stop && x.warning), held = b.list.filter(x => x.stop), n = b.on.size, chosen = risky.filter(x => b.on.has(x.id)).length;
  const set = (xs, on) => { xs.forEach(x => on ? b.on.add(x.id) : b.on.delete(x.id)); const t = $('#bulk-count'); if (t) t.value = ''; draw(); };
  const row = x => el('label', { class: 'rec' }, x.stop ? '' : el('input', { type: 'checkbox', checked: b.on.has(x.id), on: { change: e => set([x], e.target.checked) } }),
    el('div', { class: 'grow' }, el('div', {}, x.name), el('div', { class: 'dim' }, [when(x), x.channel, x.stop || x.warning].filter(Boolean).join(' · '))));
  const type = el('input', { id: 'bulk-count', class: 'num', inputMode: 'numeric', autocomplete: 'off', ariaLabel: `Type ${n} to confirm` });
  const go = el('button', { class: 'danger', disabled: true, on: { click: () => runBulk(b, type.value.trim()) } }, `Delete ${many(n)} for good`);
  type.addEventListener('input', () => { go.disabled = type.value.trim() !== String(n); });
  return el('div', { class: 'card bulk' }, el('h3', {}, 'Delete recordings from your HDHomeRun'), el('div', {}, `You selected ${many(b.list.length)}. Read the list. Only the ones with a check are deleted.`),
    safe.length ? [el('h2', {}, `Finished video is in your library (${safe.length})`), ...safe.map(row)] : '',
    other.length ? [el('h2', {}, `Selected earlier, not on screen (${other.length})`), el('div', {}, 'Their finished videos are in your library. They are left out unless you check them.'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: other.every(x => b.on.has(x.id)), on: { change: e => set(other, e.target.checked) } }), `Delete ${other.length === 1 ? 'this one' : 'all ' + other.length + ' of these'} as well`), ...other.map(row)] : '',
    risky.length ? [el('h2', {}, `No finished video found (${risky.length})`), el('div', { class: 'hold' }, 'Deleting one of these could delete your only copy. They are left out unless you check them.'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: chosen === risky.length, on: { change: e => set(risky, e.target.checked) } }), `Delete ${risky.length === 1 ? 'this one' : 'all ' + risky.length + ' of these'} too`), ...risky.map(row)] : '',
    held.length ? [el('h2', {}, `Can't be deleted now (${held.length})`), ...held.map(row)] : '',
    n ? el('div', { class: 'hold ask' }, el('div', {}, el('b', {}, `${many(n)} will be deleted from your HDHomeRun for good.`)), chosen ? el('div', {}, el('b', {}, 'Careful: '), `${chosen} of them ${chosen === 1 ? 'has' : 'have'} no finished video in your library.`) : '',
      el('div', {}, "Clean Sweep can't bring them back."), el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: b.again, on: { change: e => { b.again = e.target.checked; } } }), 'Let the HDHomeRun record these episodes again'),
      el('div', { class: 'row' }, el('label', { htmlFor: 'bulk-count' }, `To confirm, type the number of recordings (${n}):`), type), el('div', { class: 'row' }, go, back())) : el('div', { class: 'row' }, el('span', {}, 'Nothing is checked, so nothing will be deleted.'), back()));
}
function drawHdhr() {
  if (bulk) { $('#hdhr').replaceChildren(bulkPage(bulk)); return; }
  if (asking) { $('#hdhr').replaceChildren(askPage(asking)); return; }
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
      picked.size ? btn('Delete selected…', askBulk, 'risk') : '',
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

const MARKS = 'Marked commercials stay in the video as chapters, so a player that shows chapters can jump past them.';
const COMMERCIALS = { cut: { cutCommercials: true, markOnly: false }, mark: { cutCommercials: true, markOnly: true }, leave: { cutCommercials: false, markOnly: false } };
function commercials(s, set) {
  const n = el('select', { ariaLabel: 'Commercials', on: { change: e => set(COMMERCIALS[e.target.value]) } }, [['cut', 'Remove them'], ['mark', 'Leave them in, marked as chapters'], ['leave', 'Leave them alone']].map(([v, t]) => el('option', { value: v }, t)));
  n.value = !s.cutCommercials ? 'leave' : s.markOnly ? 'mark' : 'cut'; return n;
}
// The tools list, for Settings and for setup.
const line = (ok, name, no) => el('div', { class: ok ? 'ok' : '' }, `${ok ? '✓' : '✗'} ${name}${ok ? '' : ': ' + no}`);
const installing = () => view.installing === null ? '' : `Downloading, ${Math.floor(view.installing * 100)}%`;
async function install() { const p = call('installFfmpeg'); await refresh(true); try { await p; } catch {} await refresh(true); checkTools(); }
function windowsTools(t) {
  if (!t) return [el('div', { class: 'dim' }, 'Checking…')];
  const ok = t.ffmpeg && t.comskip;
  return [line(t.python, 'Python', 'missing from the app folder. Extract the whole .zip again'), line(t.ffmpeg, 'FFmpeg', 'not downloaded yet'), line(t.comskip, 'Comskip', 'goes in place with FFmpeg'), line(t.ac4, 'AC-4 sound (ATSC 3.0)', 'missing from the app folder. Extract the whole .zip again'),
    ok ? '' : el('div', { class: 'dim' }, "FFmpeg is a 92 MB download from the FFmpeg builds project on GitHub. It goes in Clean Sweep's own folder and nothing else on this PC changes."),
    el('div', { class: 'row' }, el('span', { id: 'installing' }, installing()), view.installing !== null ? '' : btn('Check again', checkTools), !ok && view.installing === null ? btn('Download the tools', install, 'main') : '')];
}
function drawSettings() {
  const s = view.settings;
  const save = async change => { try { await call('setSettings', change); } catch {} await refresh(true); };
  const folder = (k, t, help) => el('div', { class: 'card' }, el('h3', {}, t), el('div', { class: 'dim' }, help),
    el('div', { class: 'row' }, el('span', { class: 'grow path' }, s[k] || 'Not chosen yet'),
      s[k] && btn('Clear', () => save({ [k]: '' })), btn('Choose…', async () => { const p = await call('pickFolder', s[k]); if (p) save({ [k]: p }); })));
  const time = k => el('input', { type: 'time', value: s[k], on: { change: e => e.target.value && save({ [k]: e.target.value }) } });
  const t = toolsState;
  const choose = (k, options) => { const n = el('select', { on: { change: e => save({ [k]: e.target.value }) } }, ...options.map(([v, t]) => el('option', { value: v }, t))); n.value = s[k]; return n; };
  const tick = (k, t) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: s[k], on: { change: e => save({ [k]: e.target.checked }) } }), t);
  const addr = el('input', { class: 'grow', id: 'addr', value: s.hdhr });
  $('#settings').replaceChildren(
    el('div', { class: 'card row', style: 'margin-top:0' }, el('span', { class: 'grow' }, 'New here, or starting over?'), btn('Run setup again', startSetup)),
    el('div', { class: 'card' }, el('h3', {}, 'Appearance'), el('div', { class: 'row' }, 'Theme', choose('theme', [['standard', 'Standard'], ['green', 'HDHomeRun green'], ['vcr', '1980s VCR'], ['cable', '90s Cable TV'], ['teevaux', 'TeeVaux']]))),
    folder('watchDir', 'Watch folder', 'New recordings here are processed, then deleted as set below.'),
    folder('reviewDir', 'Review folder', 'Finished videos wait here until you approve them.'),
    folder('libraryShows', 'Library folder for TV shows', 'Approved shows move here, in Show/Season folders named for Jellyfin and Plex. It can be on ' + HERE + ', an external drive or a network drive.'),
    folder('libraryMovies', 'Library folder for movies', 'Only needed if you record movies.'),
    folder('downloadDir', 'Folder for original recordings', 'Download original saves here. Clean Sweep never changes or deletes what it saved.'),
    folder('workDir', 'Work folder', 'Recordings are worked on here, and it needs the most free space. If none is chosen, Clean Sweep uses its own folder on ' + HERE + '.'),
    el('div', { class: 'card' }, el('h3', {}, 'HDHomeRun'), el('div', { class: 'dim' }, 'The address of the device that keeps your recordings.'), el('div', { class: 'row' }, addr, btn('Find it', async () => { toast('Looking…', true); try { const f = await call('findDevices'); const d = f.devices.filter(x => x.records); if (d.length === 1) { await save({ hdhr: d[0].address }); toast(`Found ${d[0].name} at ${d[0].address}.`, true); } else toast(d.length ? 'Found: ' + d.map(x => `${x.name} ${x.address}`).join(', ') + '. Type the one to use.' : 'No HDHomeRun with recordings answered.'); } catch {} }), btn('Save', () => save({ hdhr: addr.value })))),
    el('div', { class: 'card' }, el('h3', {}, 'Encoding'), el('div', { class: 'dim' }, 'Used for every encode that starts from now on.'),
      el('div', { class: 'row', style: 'align-items:flex-end' },
        el('label', { class: 'f' }, 'Video', choose('video', [['av1', 'AV1'], ['h265', 'H.265'], ['h264', 'H.264']])),
        el('label', { class: 'f' }, 'Audio', choose('audio', [['copy', 'Passthrough (unchanged)'], ['aac', 'M4A (AAC)'], ['mp3', 'MP3 (stereo)'], ['flac', 'FLAC']])),
        el('label', { class: 'f' }, 'File format', choose('format', [['mp4', 'MP4'], ['mkv', 'MKV']]))),
      tick('keepHevc', 'Keep the original picture when it is already HEVC (H.265), as in ATSC 3.0 recordings'), el('div', { class: 'dim' }, 'Encoding it again loses quality and can make a bigger file. If you choose H.264, it is always encoded.'),
      el('div', { class: 'dim' }, 'ATSC 3.0 recordings with Dolby AC-4 sound are the exception to Passthrough: AC-4 is always converted to AC-3 (Dolby Digital) first, because the released FFmpeg does not support AC-4.')),
    el('div', { class: 'card row', style: 'margin-top:0' }, el('div', { class: 'grow' }, el('h3', {}, 'Finding commercials'),
      el('div', { class: 'dim' }, Object.keys(view.comskip).length ? `${Object.keys(view.comskip).length} Comskip setting(s) changed` : "Using Comskip's own settings")), btn('Comskip settings…', () => { tab = 'comskip'; tune = null; draw(); })),
    el('div', { class: 'card' }, el('h3', {}, 'Cutting and deleting'),
      el('div', { class: 'row' }, 'Commercials', commercials(s, save)), el('div', { class: 'dim' }, 'Applies to recordings added from now on. ' + MARKS),
      tick('checkCuts', 'Preview: show me the cuts before anything is encoded or deleted'),
      el('div', { class: 'row' }, 'Until I approve a video, keep', choose('deleteWhen', [['done', 'only the first cut'], ['approved', 'the first cut and the original recording']])),
      el('div', { class: 'row' }, 'Pause new work when free space is below', el('input', { class: 'num', type: 'number', min: 0, value: s.minFreeGB, on: { change: e => save({ minFreeGB: e.target.value }) } }), 'GB')),
    el('div', { class: 'card' }, el('h3', {}, 'Encode between'), el('div', { class: 'dim' }, 'No new encode starts after the end time, but one already running finishes.'), el('div', { class: 'row' }, time('nightStart'), 'and', time('nightEnd'))),
    el('div', { class: 'card' }, el('h3', {}, `Tools on ${HERE}`), WIN ? windowsTools(t) : [t ? [
      line(t.brew, 'Homebrew', 'install it from brew.sh, then check again'), line(t.python, 'Python 3', 'not found'),
      line(t.ffmpeg, 'ffmpeg with AV1', t.brew ? 'not found' : 'needs Homebrew first'), line(t.comskip, 'Comskip', 'installs itself with the first recording'), line(t.ac4, 'AC-4 sound', 'sets itself up with the first ATSC 3.0 recording that needs it')] : el('div', { class: 'dim' }, 'Checking…'),
      el('div', { class: 'row' }, btn('Check again', checkTools), t && t.brew && !t.ffmpeg && btn('Install ffmpeg', async () => { toolsState = null; draw(); try { await call('installFfmpeg'); } catch {} checkTools(); }))]));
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
  const wcli = `"${cli}"`;
  $('#automate').replaceChildren(
    el('div', { class: 'card' }, el('h3', {}, 'Set and forget'), el('div', { class: 'dim' }, 'When every line has a check, new recordings are handled from start to finish while the app is open. Try a few with review on first.'),
      ...ready.map(([ok, t]) => el('div', { class: ok ? 'ok' : 'dim' }, `${ok ? '✓' : '○'} ${t}`)),
      el('div', { class: 'gap' }, tick('autoApprove', 'Move finished videos to the library without asking me'),
        el('div', { class: 'dim' }, 'A recording that looks off is set aside with its original kept, and the rest go through.'),
        tick('keepAwake', 'Keep ' + HERE + ' awake while Clean Sweep is open'))),
    autoCard(auto),
    WIN ? el('div', { class: 'card' }, el('h3', {}, 'Open when you sign in'), el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: atLogin, on: { change: async e => { try { await call('setAtLogin', e.target.checked); } catch {} atLogin = await call('atLogin'); draw(); } } }), 'Open Clean Sweep when I sign in to Windows'),
      el('div', { class: 'dim' }, 'Clean Sweep works while its window is open or minimized. Closing the window stops it. If you move the Clean Sweep folder, turn this off and on again.')) :
    el('div', { class: 'card' }, el('h3', {}, 'Open when you log in'), el('div', {}, 'In Apple menu > System Settings > General > Login Items & Extensions, click the Add button below the list, choose Clean Sweep, then click Add.'), el('div', { class: 'row' }, btn("Apple's instructions", act('open', 'login')))),
    el('div', { class: 'card' }, el('h3', {}, 'Command line'),
      info?.moved && el('div', { class: 'hold' }, 'Move Clean Sweep to your Applications folder and open it again first. macOS is running it from a temporary place, so this path would stop working.'),
      ...(WIN ? [el('div', {}, 'With the app open, paste this into Command Prompt. The other commands work the same way:'), code(`${wcli} status\n${wcli} recordings --shows --find "columbo"\n${wcli} import --show "Columbo"\n${wcli} encode all\n${wcli} approve all`), el('div', { class: 'dim' }, `${wcli} help lists every command. Add --json to use the answers in a script.`)] : [
      el('div', {}, 'Paste this into Terminal once, so you can type cleansweep from anywhere:'), code(`ln -sf ${q(cli)} "$(brew --prefix)/bin/cleansweep"`),
      el('div', {}, 'Then, with the app open:'),
      code('cleansweep status\ncleansweep recordings --shows --find "columbo"\ncleansweep import --show "Columbo"\ncleansweep import --show "Columbo" --original\ncleansweep auto add "Columbo"\ncleansweep encode all\ncleansweep approve all\ncleansweep history'),
      el('div', { class: 'dim' }, 'cleansweep help lists every command. Add --json to use the answers in a script.')])),
    el('div', { class: 'card' }, el('h3', {}, 'Example script'),
      el('div', {}, 'This does everything there is to do and then stops, encodes included. Quit the app before you run it. It uses the same settings as the app.'),
      WIN ? code(`@echo off\nrem Import new recordings of Always import shows, cut, encode and file them.\ncall ${wcli} run --once\nif errorlevel 2 (echo Some recordings need you. Open Clean Sweep to see them.) else if errorlevel 1 (echo Something went wrong. See the message above.) else (echo All done.)`) :
      code(`#!/bin/zsh\n# Import new recordings of Always import shows, cut, encode and file them.\n${q(cli)} run --once\ncase $? in\n  0) echo "All done." ;;\n  2) echo "Some recordings need you. Open Clean Sweep to see them." ;;\n  *) echo "Something went wrong. See the message above." ;;\nesac`)),
    el('div', { class: 'card' }, el('h3', {}, 'History'), past === null ? el('div', { class: 'dim' }, 'Loading…') : past.length ? past.map(h => el('div', { class: 'rec' }, el('div', { class: 'grow' }, el('div', { class: 'path' }, [h.event[0].toUpperCase() + h.event.slice(1), h.name].filter(Boolean).join(' · ')), el('div', { class: 'dim path' }, new Date(h.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + (h.detail ? ' · ' + h.detail : ''))))) : el('p', { class: 'dim' }, 'Nothing yet.')));
}

// ---------- Subscriptions: what the HDHomeRun is set to record, and a guide search to add more.
// cur: the show on screen, with its guide data and the options being chosen. ask: the change waiting for a yes. order: the new order, while it is being changed.
const subs = { data: null, loading: false, text: '', results: null, searching: false, cur: null, ask: null, order: null, warning: '', busy: false };
const day = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
const showTime = t => new Date(t * 1000).toLocaleString([], day);
const airedOn = t => new Date(t * 1000).toLocaleDateString([], { dateStyle: 'medium', timeZone: 'UTC' });      // HDHomeRun gives original dates without a time zone
const span = s => !s ? 'on time' : s < 60 || s % 60 ? `${s} seconds` : s % 3600 ? `${s / 60} minute${s === 60 ? '' : 's'}` : `${s / 3600} hour${s === 3600 ? '' : 's'}`;
const fresh = r => ({ recent: !!r?.recent, channels: [...r?.channels || []], teams: [...r?.teams || []], since: r?.since || '', startPadding: r?.startPadding ?? 30, endPadding: r?.endPadding ?? 30 });
const pads = o => [`starts ${o.startPadding ? span(o.startPadding) + ' early' : 'on time'}`, `ends ${o.endPadding ? span(o.endPadding) + ' late' : 'on time'}`];
const summary = (o, film) => [!film && (o.recent ? 'Recent episodes only' : 'All episodes'), o.channels.length ? `channel ${o.channels.join(', ')}` : 'any channel', o.teams.length && o.teams.join(', '), o.since && `first aired ${airedOn(Date.parse(o.since + 'T00:00:00Z') / 1000)} or later`, ...pads(o)].filter(Boolean).join(' · ');
const isFilm = r => /^MV/.test(r.series);
async function loadSubs() {
  if (subs.loading) return; subs.loading = true; draw();
  try { subs.data = await call('subs'); subs.failed = ''; } catch (e) { subs.failed = e.message; }
  subs.loading = false; if (tab === 'subs') draw();
}
async function searchSubs() {
  const t = subs.text.trim(); if (subs.searching) return;
  // HDHomeRun ignores words of one or two letters.
  if (!/\d/.test(t) && !t.split(/\s+/).some(w => w.length > 2)) return toast('Type at least one word of three letters or more.');
  subs.searching = true; subs.ask = null; draw();
  try { subs.results = { text: t, list: await call('subSearch', t) }; subs.cur = null; } catch {}
  subs.searching = false; if (tab === 'subs') draw();
}
async function openSub(series, title, rule) {
  const c = subs.cur = { series, title, rule, o: fresh(rule), once: null, guide: null }; subs.ask = null; draw(); $('main').scrollTop = 0;
  try { c.guide = await call('subShow', series); } catch (e) { c.failed = e.message; }
  if (subs.cur === c && tab === 'subs') draw();
}
// Every change says what it will do to the real recordings and needs a second press.
const askSub = (key, text, yes, go) => { subs.ask = { key, text, yes, go }; draw(); document.querySelector('.ask')?.scrollIntoView({ block: 'nearest' }); };
function subAsk(key) {
  const a = subs.ask; if (a?.key !== key) return '';
  return el('div', { class: 'hold ask', role: 'alertdialog', ariaLabel: a.yes }, a.text.map((t, i) => el('div', {}, i ? t : el('b', {}, t))),
    el('div', { class: 'row' }, el('button', { class: a.yes.startsWith('Stop') ? 'danger' : 'main', disabled: subs.busy, on: { click: a.go } }, subs.busy ? 'Saving…' : a.yes), el('button', { disabled: subs.busy, on: { click: () => { subs.ask = null; draw(); } } }, 'Cancel')));
}
const sendSub = (done, ...a) => async () => {
  if (subs.busy) return; subs.busy = true; draw();
  let ok = false;
  try { subs.warning = await call(...a); ok = true; } catch {}
  Object.assign(subs, { busy: false, ask: null }, ok ? { cur: null, results: null, order: null, text: '' } : {});
  if (ok) { $('main').scrollTop = 0; if (!subs.warning) toast(done, true); }
  await loadSubs();
};
const pick1 = (value, choices, set, label) => { const n = el('select', { ariaLabel: label, on: { change: e => set(e.target.value) } }, choices.map(([v, t]) => el('option', { value: v }, t))); n.value = value; return n; };
const padding = (o, k, most, label) => pick1(String(o[k]), [...new Set([0, 30, 60, 120, 180, 300, 600, 900, 1800, 3600, 5400, 7200, 10800, o[k]])].filter(s => s <= most).sort((a, b) => a - b).map(s => [String(s), s ? span(s) : 'On time']), v => { o[k] = Number(v); subs.ask = null; draw(); }, label);
const padRow = o => el('div', { class: 'row', style: 'align-items:flex-end' }, el('label', { class: 'f' }, 'Start early', padding(o, 'startPadding', 3600, 'Start early')), el('label', { class: 'f' }, 'End late', padding(o, 'endPadding', 10800, 'End late')));
function subOptions(c) {
  const o = c.o, g = c.guide, film = isFilm(c), put = (k, v) => { o[k] = v; subs.ask = null; draw(); };
  const flip = (k, v, on) => put(k, on ? [...o[k], v] : o[k].filter(x => x !== v));
  const boxes = (k, all) => el('div', { class: 'boxes' }, all.map(([v, t]) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: o[k].includes(v), on: { change: e => flip(k, v, e.target.checked) } }), t)));
  // A channel or team already chosen stays on the list when the guide no longer has it.
  const extra = (k, all) => [...all, ...o[k].filter(v => !all.some(([x]) => x === v)).map(v => [v, v])];
  const channels = extra('channels', (g?.channels || []).map(x => [x.number, `${x.number} ${x.name}`.trim()])), teams = extra('teams', (g?.teams || []).map(t => [t, t]));
  return [
    film ? '' : el('div', { class: 'row' }, 'Record', pick1(o.recent ? 'recent' : 'all', [['all', 'All episodes, old and new'], ['recent', 'Recent episodes only']], v => put('recent', v === 'recent'), 'Which episodes')),
    film ? '' : el('div', { class: 'dim' }, 'HDHomeRun counts an episode as recent when it is new or first aired less than 90 days ago. Either way, it skips duplicates.'),
    teams.length ? [el('div', { class: 'gap' }, 'Only games with these teams'), boxes('teams', teams), el('div', { class: 'dim' }, 'None checked means every game.')] : '',
    channels.length ? [el('div', { class: 'gap' }, 'Only on these channels'), boxes('channels', channels), el('div', { class: 'dim' }, 'None checked means any channel.')] : '',
    film ? '' : el('div', { class: 'row' }, el('label', { htmlFor: 'sub-since' }, 'Only if first aired on or after'), el('input', { id: 'sub-since', type: 'date', value: o.since, on: { change: e => put('since', e.target.value) } }), o.since ? btn('Clear', () => put('since', '')) : ''),
    film ? '' : el('div', { class: 'dim' }, 'Leave the date empty for no limit.'),
    padRow(o)];
}
function subPage(c) {
  const g = c.guide, film = isFilm(c), mine = subs.data?.rules || [], rule = c.rule, what = film ? 'movie' : 'show', name = c.title;
  const back = btn(subs.results ? '‹ Search results' : '‹ Subscriptions', () => { subs.cur = null; subs.ask = null; draw(); });
  const save = rule?.once
    ? () => askSub('rule', [`Change this one-time recording of "${name}"?`, `It ${pads(c.o).join(' and ')}.`], 'Save the change', sendSub(`Changed "${name}".`, 'subChange', rule.id, c.o))
    : rule ? () => askSub('rule', [`Change what your HDHomeRun records for "${name}"?`, `From now on: ${summary(c.o, film)}.`], 'Save the change', sendSub(`Changed "${name}".`, 'subChange', rule.id, c.o))
    : () => askSub('rule', [`Set your HDHomeRun to record "${name}"?`, summary(c.o, film) + '.', film ? 'It records the first showing it can, then this ends.' : 'It keeps recording new matches until you remove it.'], `Record this ${what}`, sendSub(`"${name}" is set to record.`, 'subAdd', c.series, name, c.o));
  const air = a => { const key = `${a.start}|${a.channel}`, set = mine.find(r => r.once === a.start && r.channels[0] === a.channel), o = c.once?.key === key ? c.once.o : null;
    return el('div', {}, el('div', { class: 'rec' }, el('div', { class: 'grow' }, el('div', {}, `${showTime(a.start)} · ${a.channel} ${a.name}`), el('div', { class: 'dim' }, [a.title, a.first ? 'New' : a.aired && `First aired ${airedOn(a.aired)}`, `${Math.round((a.end - a.start) / 60)} min`].filter(Boolean).join(' · '))),
      set ? el('span', { class: 'ok' }, '✓ Set to record') : o ? '' : btn('Record this airing…', () => { c.once = { key, o: { startPadding: 30, endPadding: 30 } }; subs.ask = null; draw(); })),
      o && !set ? el('div', { style: 'padding:0 4px 10px' }, padRow(o), subs.ask?.key === key ? subAsk(key) : el('div', { class: 'row' }, btn('Record this airing', () => askSub(key, [`Record "${name}" once?`, `${showTime(a.start)} on channel ${a.channel}. It ${pads(o).join(' and ')}.`], 'Record it', sendSub(`"${name}" is set to record once.`, 'subAdd', c.series, name, { ...o, start: a.start, channel: a.channel })), 'main'), btn('Cancel', () => { c.once = null; draw(); }))) : ''); };
  return [el('div', { class: 'bar' }, back), el('div', { class: 'card' }, el('h3', {}, name), el('p', { class: 'dim' }, g?.synopsis || rule?.synopsis || ''),
    rule?.once ? el('div', {}, `One-time recording, ${showTime(rule.once)} on channel ${rule.channels.join(', ')}`) : '',
    !rule && !g && !c.failed ? el('p', {}, 'Reading the guide…') : rule?.once ? padRow(c.o) : subOptions(c),
    rule || film ? '' : el('div', { class: 'dim' }, 'HDHomeRun requires its DVR guide subscription to record a whole series. Recording one airing works without it.'),
    subs.ask?.key === 'rule' ? subAsk('rule') : el('div', { class: 'row' }, el('button', { class: 'main', disabled: !rule && !g, on: { click: save } }, rule ? 'Save changes' : `Record this ${what}`), rule ? btn('Cancel', () => { subs.cur = null; draw(); }) : '')),
    c.failed ? el('div', { class: 'hold' }, `The guide for this ${what} could not be read. ${c.failed}`) : '',
    g ? el('div', { class: 'card' }, el('h3', {}, 'In the guide'), g.airings.length ? g.airings.map(air) : el('p', { class: 'dim' }, 'No upcoming airings in the guide right now.')) : ''];
}
// A show's picture in front of its row. Its first letter holds the place until the picture arrives, and stays if none does.
const noPicture = new Set();
function icon(url, title, small) {
  const box = el('span', { class: small ? 'icon small' : 'icon', ariaHidden: 'true' }, el('span', {}, (title.replace(/^(the|a|an) /i, '').match(/[\p{L}\p{N}]/u)?.[0] || '•').toUpperCase()));
  if (url && !noPicture.has(url)) {
    const img = el('img', { alt: '', loading: 'lazy' });
    img.addEventListener('load', () => box.classList.add('has'));
    img.addEventListener('error', () => { noPicture.add(url); img.remove(); });
    img.src = url; box.append(img);
  }
  return box;
}
function subList() {
  const d = subs.data, up = id => d.upcoming.filter(u => u.rule === id && !u.skip).sort((a, b) => a.start - b.start), series = d.rules.filter(r => !r.once), once = d.rules.filter(r => r.once).sort((a, b) => a.once - b.once);
  const stop = r => askSub('remove' + r.id, r.once ? [`Stop this one-time recording of "${r.title}"?`, `${showTime(r.once)} on channel ${r.channels.join(', ')} will not be recorded.`] : [`Stop recording "${r.title}"?`, 'Your HDHomeRun will not record any more of it. Recordings you already have stay.'], r.once ? 'Stop this recording' : 'Stop recording it', sendSub(`"${r.title}" will no longer record.`, 'subRemove', r.id));
  const picture = r => r.image || d.upcoming.find(u => u.rule === r.id && u.image)?.image;
  const row = r => { const n = up(r.id), a = n[0]; return el('div', {}, el('div', { class: 'rec' }, icon(picture(r), r.title), el('div', { class: 'grow' }, el('div', {}, el('b', {}, r.title), isFilm(r) && !r.once ? ' (movie)' : ''),
    el('div', { class: 'dim' }, r.once ? [`${showTime(r.once)} on channel ${r.channels.join(', ')}`, ...pads(r)].join(' · ') : summary(r, isFilm(r))),
    r.once ? '' : a ? el('div', {}, `Next: ${showTime(a.start)}, ${a.channel}${[a.number, a.episode].filter(Boolean).length ? ` · ${[a.number, a.episode].filter(Boolean).join(' ')}` : ''}${n.length > 1 ? ` (and ${n.length - 1} more)` : ''}`) : ''),
    btn('Change…', () => openSub(r.series, r.title, r)), btn('Remove…', () => stop(r), 'risk')), subAsk('remove' + r.id)); };
  const o = subs.order, shift = (i, by) => { const x = o.splice(i, 1)[0]; o.splice(i + by, 0, x); subs.ask = null; draw(); };
  const orderRow = (id, i) => { const r = series.find(x => x.id === id); return el('div', { class: 'rec' }, el('span', { class: 'dim num' }, String(i + 1)), icon(picture(r), r.title, true), el('span', { class: 'grow' }, r.title),
    el('button', { disabled: !i || subs.busy, ariaLabel: `Move ${r.title} up`, on: { click: () => shift(i, -1) } }, '↑'), el('button', { disabled: i === o.length - 1 || subs.busy, ariaLabel: `Move ${r.title} down`, on: { click: () => shift(i, 1) } }, '↓'),
    el('button', { disabled: !i || subs.busy, on: { click: () => shift(i, -i) } }, 'To the top')); };
  const moved = o && o.some((id, i) => id !== series[i].id);
  return [
    el('div', { class: 'card' }, el('div', { class: 'row', style: 'margin-top:0' }, el('h3', { class: 'grow' }, `Set to record (${series.length})`), !o && series.length > 1 ? btn('Change the order…', () => { subs.order = series.map(r => r.id); subs.ask = null; draw(); }) : ''),
      series.length > 1 ? el('div', { class: 'dim' }, 'When shows compete for a tuner, the one higher on this list wins.') : '',
      o ? [...o.map(orderRow), subs.ask?.key === 'order' ? subAsk('order') : el('div', { class: 'row' }, el('button', { class: 'main', disabled: !moved, on: { click: () => askSub('order', ['Save this order on your HDHomeRun?', `"${series.find(r => r.id === o[0]).title}" will come first.`], 'Save the order', sendSub('Saved the order.', 'subOrder', o)) } }, 'Save the order'), btn('Cancel', () => { subs.order = null; subs.ask = null; draw(); }))]
        : series.length ? series.map(row) : el('p', { class: 'dim' }, 'No shows are set to record. Search for one above.')),
    once.length && !o ? el('div', { class: 'card' }, el('h3', {}, `One-time recordings (${once.length})`), el('div', { class: 'dim' }, 'These always come before the shows above.'), ...once.map(row)) : ''];
}
function drawSubs() {
  const box = el('input', { id: 'sub-search', class: 'grow', placeholder: 'Search the guide for a show, movie or team', ariaLabel: 'Search the guide', value: subs.text, on: { input: e => { subs.text = e.target.value; }, keydown: e => { if (e.key === 'Enter') searchSubs(); } } });
  const c = subs.cur, res = subs.results, rules = subs.data?.rules || [];
  $('#subs').replaceChildren(...(c ? subPage(c) : [
    el('div', { class: 'bar' }, box, el('button', { class: 'main', disabled: subs.searching, on: { click: searchSubs } }, subs.searching ? 'Searching…' : 'Search'), btn(subs.loading ? 'Loading…' : 'Refresh', loadSubs)),
    el('p', { class: 'dim' }, 'These are the recording settings on your real HDHomeRun, the same ones its own app shows. HDHomeRun keeps them online, so this tab needs the internet. Its guide reaches 3 days ahead, or 14 with its DVR guide subscription.'),
    subs.warning ? el('div', { class: 'hold' }, subs.warning, el('div', { class: 'row' }, subs.warning.includes('Tell it again') ? btn('Tell it again', async () => { try { subs.warning = await call('subSync'); if (!subs.warning) toast('Your HDHomeRun knows about the change.', true); } catch {} draw(); }) : '', btn('Dismiss', () => { subs.warning = ''; draw(); }))) : '',
    subs.failed ? el('div', { class: 'hold' }, subs.failed) : '', subs.data?.problem ? el('div', { class: 'hold' }, subs.data.problem) : '',
    ...(res ? [el('div', { class: 'card' }, el('div', { class: 'row', style: 'margin-top:0' }, el('h3', { class: 'grow' }, `Found for "${res.text}" (${res.list.length === 100 ? 'first 100' : res.list.length})`), btn('Back to subscriptions', () => { subs.results = null; draw(); })),
      res.list.length ? res.list.map(x => { const rule = rules.find(r => r.series === x.series && !r.once); return el('div', { class: 'rec' }, icon(x.image || rule?.image, x.title), el('span', { class: 'grow' }, x.title, x.movie ? el('span', { class: 'dim' }, ' (movie)') : ''), rule || x.on ? el('span', { class: 'ok' }, '✓ Set to record') : '', btn(rule ? 'Change…' : 'Choose…', () => openSub(x.series, x.title, rule))); }) : el('p', { class: 'dim' }, 'Nothing by that name in the guide right now.'))]
      : subs.data ? subList() : subs.loading ? [el('p', { class: 'dim' }, 'Reading your subscriptions…')] : []),
  ]).flat(Infinity).filter(Boolean));
}
function drawAbout() {
  const link = (t, k) => el('button', { class: 'link', on: { click: act('open', k) } }, t);
  const credit = (name, k, what) => el('div', { class: 'rec' }, el('div', { class: 'grow' }, k ? link(name, k) : name, el('div', { class: 'dim' }, what)));
  $('#about').replaceChildren(
    el('div', { class: 'card' }, el('h3', {}, 'Clean Sweep ' + (info?.version || '')), el('p', {}, 'Clean Sweep removes commercials from HDHomeRun recordings, saves the captions, and encodes and names the result for your media library.'),
      el('p', {}, `Designed by ${info?.author || ''}, coded by Claude, an AI model made by Anthropic. Free to use and change under the MIT license.`),
      el('p', {}, 'Clean Sweep is a free, independent add-on for people who own an HDHomeRun. It is not made, endorsed or supported by Silicondust, and it is not affiliated with them. HDHomeRun is their product and trademark.')),
    el('div', { class: 'card' }, el('h3', {}, 'Built with open source'),
      credit('Comskip', 'comskip', 'Finds the commercials. GNU GPL version 2 or later. ' + (WIN ? 'Comes with Clean Sweep as a separate program, with its source code in the license files.' : 'Installed separately the first time it is needed.')),
      credit('FFmpeg', 'ffmpeg', 'Reads, cuts and encodes video and audio, using SVT-AV1, x264, x265 and LAME. Installed separately ' + (WIN ? 'from the FFmpeg builds project' : 'through Homebrew') + ', under each project\'s own license.'),
      credit('FFmpeg with AC-4', 'ac4', 'Reads the Dolby AC-4 sound of ATSC 3.0 recordings. GNU LGPL version 2.1 or later, with its source code in the license files. ' + (WIN ? 'Comes with Clean Sweep as a separate program.' : 'Built on this Mac the first time it is needed.') + ' Not made or endorsed by Dolby.'),
      WIN ? credit('Python', null, 'Runs the steps that cut and encode. Python Software Foundation License. Comes with Clean Sweep.') : credit('Homebrew', 'homebrew', 'Installs the tools above. BSD 2-Clause.'),
      credit(`Electron ${info?.electron || ''}`, 'electron', 'Runs the app window. MIT. Includes Chromium and Node.js.'),
      el('div', { class: 'row' }, btn('Show license files', act('licenses')))),
    el('div', { class: 'card' }, el('h3', {}, 'Documentation used'), credit('HDHomeRun DVR', 'hdhomerun', 'How recordings and subscriptions are listed and changed, and how devices are found, as published by Silicondust.'), credit('Jellyfin', 'jellyfin', 'How shows and movies are named.'), credit('Plex', 'plex', 'How shows and movies are named.')));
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
      return [el('p', { class: 'dim' }, 'Clean Sweep looks for any HDHomeRun that keeps recordings: SCRIBE, SERVIO, FLEX with a drive, or the HDHomeRun record engine on a computer or network drive. ' + (WIN ? '' : 'If macOS asks, allow it to find devices on your local network.')),
        w.looking ? el('p', {}, 'Looking…') : '', ...d.filter(x => x.records).map(x => radio('hdhr', x.address, `${x.name} ${x.model}`.trim(), x.address)),
        !w.looking && w.found && !d.some(x => x.records) ? el('div', { class: 'hold' }, d.length ? 'An HDHomeRun answered, but it does not keep recordings.' : 'None answered. You can type its address, or leave this empty and use a watch folder.') : '',
        el('div', { class: 'row' }, 'Address', el('input', { class: 'grow', id: 'w-addr', value: v.hdhr, on: { input: e => { v.hdhr = e.target.value; } } }), btn('Look again', look))];
    }],
    ['What should Clean Sweep do?', () => [radio('mode', 'process', 'Process recordings', 'Save the captions, encode the video, and name it for your library.'), radio('mode', 'download', 'Only download the originals', 'Copy untouched recordings from the HDHomeRun to a folder.'), el('p', { class: 'dim' }, 'Shows you add to Always import start with this choice. You can change it for each show in the Automate tab.'),
      only ? '' : [el('div', { class: 'row' }, 'Commercials', commercials(v, c => { Object.assign(v, c); draw(); })), el('div', { class: 'dim' }, MARKS)]].flat()],
    ['Where should things go?', () => only ? [folder('downloadDir', 'Original recordings', 'Not chosen yet')] : [
      folder('workDir', 'Work on recordings in', `Clean Sweep's own folder on ${HERE}`), folder('reviewDir', 'Finished videos wait in', 'Not chosen yet'),
      folder('libraryShows', 'Approved TV shows go to', 'Not chosen yet'), folder('libraryMovies', 'Approved movies go to', 'Not chosen yet'),
      folder('watchDir', 'Also process files that appear in (optional)', 'No watch folder')]],
    ...(only ? [] : [['Do you want to check the results?', () => [
      el('div', {}, 'When a video is finished'), radio('autoApprove', false, 'Let me review it first', 'Recommended until you trust the results.'), radio('autoApprove', true, 'Move it to my library without asking', 'Recordings that look off are still set aside for you.'),
      el('div', { class: 'gap' }, v.autoApprove ? 'Until the video is in my library, keep' : 'Until I approve the video, keep'), radio('deleteWhen', 'approved', 'The first cut and the original recording', 'Safest. Uses the most space.'), radio('deleteWhen', 'done', 'Only the first cut', 'The original on ' + HERE + ' is deleted as soon as the video is finished. The recording on the HDHomeRun stays.')]]]),
    [`Tools on ${HERE}`, () => { const t = toolsState; return [el('p', { class: 'dim' }, 'Clean Sweep uses these free tools.'), ...(WIN ? windowsTools(t) : [...(t ? [
      el('div', { class: t.brew ? 'ok' : '' }, `${t.brew ? '✓' : '✗'} Homebrew${t.brew ? '' : ': install it from brew.sh, then check again'}`), el('div', { class: t.ffmpeg ? 'ok' : '' }, `${t.ffmpeg ? '✓' : '✗'} ffmpeg`), el('div', { class: t.comskip ? 'ok' : 'dim' }, `${t.comskip ? '✓' : '○'} Comskip${t.comskip ? '' : ': installs itself with the first recording'}`)] : [el('p', {}, 'Checking…')]),
      el('div', { class: 'row' }, !t?.brew ? btn('Open brew.sh', act('open', 'homebrew')) : '', btn('Check again', checkTools), t?.brew && !t.ffmpeg ? btn('Install ffmpeg', async () => { toolsState = null; draw(); try { await call('installFfmpeg'); } catch {} checkTools(); }) : '')])]; }],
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
  document.documentElement.dataset.theme = view.settings.theme;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === (tab === 'comskip' ? 'settings' : tab)));
  for (const t of ['queue', 'hdhr', 'subs', 'settings', 'comskip', 'automate', 'about', 'setup']) $('#' + t).hidden = t !== tab;
  if (draw.tab !== tab) { $('main').scrollTop = 0; draw.tab = tab; }
  const b = [];
  if (view.lowSpace) b.push(el('div', { class: 'hold card' }, view.lowSpace));
  if (view.watchProblem) b.push(el('div', { class: 'hold card' }, view.watchProblem));
  if (view.existing) b.push(el('div', { class: 'card row', style: 'margin-top:0' }, el('span', { class: 'grow' }, `${view.existing} recording${view.existing > 1 ? 's were' : ' was'} already in the watch folder and left alone. If you process them, each original is deleted ${view.settings.deleteWhen === 'done' ? 'once its video is done' : 'after its video is approved'}.`), btn('Process them', act('processExisting'))));
  if (toolsState && !(toolsState.ffmpeg && toolsState.python && (toolsState.comskip || toolsState.brew)) && view.installing === null && !['settings', 'setup'].includes(tab)) b.push(el('div', { class: 'hold card' }, `Some tools are missing on ${HERE}. See the bottom of Settings.`));
  document.querySelector('nav').hidden = tab === 'setup';
  $('#banner').replaceChildren(...(tab === 'setup' ? [] : b));
  ({ queue: drawQueue, hdhr: drawHdhr, subs: drawSubs, settings: drawSettings, comskip: drawComskip, automate: drawAutomate, about: drawAbout, setup: drawSetup })[tab]();
  for (const [id, v] of secs) { const n = document.getElementById(id); if (n) n.value = v; }
  if (keep) { const n = document.getElementById(keep.id); if (n) { n.value = keep.value; n.focus(); try { n.setSelectionRange(keep.at, keep.at); } catch {} } }
}
async function refresh(force) {
  view = await call('view');
  if ($('#installing')) $('#installing').textContent = installing();
  // Leave a form alone while someone is typing or choosing in it.
  if (!force && ((editing || player || removing || clearing) && tab === 'queue' || tab !== 'queue' && !(tab === 'hdhr' && bulk?.busy))) return;
  if (pressed) { late = true; return; }    // replacing a button mid-click would lose the click
  draw();
}
let pressed = false, late = false;
addEventListener('pointerdown', () => { pressed = true; }, true);
// Only the window's own blur counts: pressing a button also blurs the field that was being typed in, and that comes before the click.
for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, ev => (e !== 'blur' || ev.target === window) && setTimeout(() => { pressed = false; if (late) { late = false; refresh(false); } }, 0), true);
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => { closePlayer(); removing = null; asking = null; if (!clearing?.busy) clearing = null; if (!bulk?.busy) bulk = null; tab = b.dataset.tab; confirming = null; draw(); if (tab === 'hdhr' && !recs) load(); if (tab === 'subs' && !subs.data) loadSubs(); if (tab === 'automate') { if (WIN) call('atLogin').then(v => { atLogin = v; draw(); }, () => {}); past = null; call('history').then(h => { past = h; draw(); }, () => {}); } }));
app.onChange(() => refresh(false));
call('about').then(a => { info = a; draw(); });
refresh(true).then(() => { if (!view.settings.setupDone) startSetup(); });
checkTools();
