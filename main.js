'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, powerSaveBlocker, Menu } = require('electron');
const path = require('path');
const { Engine } = require('./lib/engine'), control = require('./lib/control'), { WIN, dataDir } = require('./lib/platform');

// A fixed place, so a change of the app's name keeps the settings and the list. DVR_DATA is used by the tests.
app.setPath('userData', dataDir());
if (!app.requestSingleInstanceLock()) app.quit();
if (WIN) app.setAppUserModelId(process.execPath);       // Windows needs this to show notifications
let win, engine, server, quitting = false, awake = null, timer = null;

function show() {
  if (win) { win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1000, height: 760, minWidth: 720, minHeight: 480, title: 'Clean Sweep', backgroundColor: '#f6f6f7',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // On a Mac, closing the window keeps the app watching, and Quit stops it. On Windows, closing the window quits.
  win.on('close', e => { if (quitting) return; if (process.platform === 'darwin') { e.preventDefault(); win.hide(); } else if (!mayQuit()) e.preventDefault(); else quitting = true; });
  win.on('closed', () => { win = null; });
}

function changed() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (win && !win.isDestroyed()) win.webContents.send('change');
    const need = engine.state.jobs.filter(j => j.hold || j.step === 'review').length;
    app.dock?.setBadge(need ? String(need) : '');
    const busy = engine.busy() || engine.state.settings.keepAwake;
    if (busy && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    if (!busy && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
  }, 700);
}

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  n.on('click', show); n.show();
}

const LINKS = {
  comskip: 'https://github.com/erikkaashoek/Comskip', ffmpeg: 'https://ffmpeg.org', ac4: 'https://github.com/ferrellsl/ffmpeg-ac4', electron: 'https://www.electronjs.org', homebrew: 'https://brew.sh',
  plex: 'https://support.plex.tv/articles/naming-and-organizing-your-tv-show-files/',
  hdhomerun: 'https://info.hdhomerun.com/info/dvr_api', jellyfin: 'https://jellyfin.org/docs/general/server/media/shows/', login: 'https://support.apple.com/guide/mac-help/open-items-automatically-when-you-log-in-mh15189/mac',
};
const actions = {
  about: () => ({ version: app.getVersion(), author: require('./package.json').author, electron: process.versions.electron, cli: path.join(__dirname, 'bin', WIN ? 'cleansweep.cmd' : 'cleansweep'), moved: process.execPath.includes('/AppTranslocation/') }),
  open: name => { if (Object.hasOwn(LINKS, name)) return shell.openExternal(LINKS[name]); },
  licenses: () => shell.openPath(path.join(__dirname, 'licenses')).then(() => {}),
  copy: text => clipboard.writeText(String(text)),
  findDevices: () => engine.findDevices(),
  setAuto: (id, on) => engine.setAuto(id, on),
  check: () => engine.poll(true),
  history: () => engine.history(100),
  subs: () => engine.subs.all(),
  subSearch: text => engine.subs.search(text),
  subShow: series => engine.subs.show(series),
  subAdd: (series, title, o) => engine.subs.add(series, title, o),
  subChange: (id, o) => engine.subs.change(id, o),
  subRemove: id => engine.subs.remove(id),
  subOrder: ids => engine.subs.order(ids),
  subSync: () => engine.subs.sync(),
  approveAll: () => engine.approveAll(),
  view: () => engine.view(),
  tools: () => engine.tools(),
  installFfmpeg: () => engine.installFfmpeg(),
  setSettings: s => engine.setSettings(s),
  addFiles: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Recordings', extensions: ['ts', 'mpg', 'mpeg'] }] });
    for (const f of r.canceled ? [] : r.filePaths) await engine.addFile(f, true);
  },
  atLogin: () => WIN && app.getLoginItemSettings().openAtLogin,
  setAtLogin: on => { if (WIN) app.setLoginItemSettings({ openAtLogin: on === true }); },
  setComskip: v => engine.setComskip(v),
  redo: (id, s, from) => engine.redo(id, s, from),
  clip: async (id, from) => { const c = await engine.clip(id, from); return { url: require('url').pathToFileURL(c.file).href, marks: c.marks }; },
  closeClip: () => engine.closeClip(),
  recut: id => engine.recut(id),
  processExisting: () => engine.processExisting(),
  listHdhr: () => engine.listHdhr(),
  deleteInfo: id => engine.deleteInfo(id),
  deleteList: ids => engine.deleteList(ids),
  deleteMany: (ids, o) => engine.deleteMany(ids, o),
  stopDeleting: () => engine.stopDeleting(),
  deleteHdhr: (id, again) => engine.deleteHdhr(id, again),
  importHdhr: (ids, original) => engine.importHdhr(ids, { original }).length,
  setMeta: (id, m) => engine.setMeta(id, m),
  decide: (id, c, s, from) => engine.decide(id, c, s, from),
  encodeNow: id => engine.encodeNow(id),
  approve: id => engine.approve(id),
  drop: id => engine.drop(id),
  dropMany: ids => engine.dropMany(ids),
  clearDone: () => engine.clearDone(),
  play: async (id, which) => { const e = await shell.openPath(await engine.playable(id, which)); if (e) throw new Error(e); },
  reveal: async (id, which) => shell.showItemInFolder(await engine.playable(id, which)),
  pickFolder: async current => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: current || undefined });
    return r.canceled ? null : r.filePaths[0];
  },
};
ipcMain.handle('call', async (e, name, args) => {
  if (!Object.hasOwn(actions, name)) return { error: 'Unknown action' };
  try { return { ok: await actions[name](...args) }; } catch (err) { return { error: err.message }; }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(WIN ? null : Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  const unpacked = path.join(__dirname, 'scripts');
  engine = new Engine({ dataDir: app.getPath('userData'), scriptsDir: unpacked,
    ...(process.env.DVR_API ? { api: process.env.DVR_API } : {}),
    ...(process.env.DVR_PATH ? { toolPath: process.env.DVR_PATH, settleMs: 2000, tickMs: 500 } : {}) });
  engine.on('change', changed); engine.on('progress', changed);
  engine.on('attention', j => notify('A recording needs you', j.name));
  engine.on('ready', j => notify('Ready to review', j.name));
  server = await control.serve(engine);
  if (!server) {
    dialog.showErrorBox('Clean Sweep is already running', 'It is running from the command line ("cleansweep run"). Stop it there first, then open the app.');
    return app.exit(0);
  }
  await engine.start();
  show();
}).catch(e => { dialog.showErrorBox('Clean Sweep could not start', String(e.stack || e)); app.exit(1); });

app.on('second-instance', show);
app.on('activate', show);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
function mayQuit() {
  if (engine?.encoding() && !process.env.DVR_DATA) {
    const r = dialog.showMessageBoxSync({ type: 'question', buttons: ['Keep working', 'Quit'], defaultId: 0, cancelId: 0,
      message: 'An encode is running. Quit anyway?', detail: 'The encode will start over from the beginning next time you open the app.' });
    if (r === 0) return false;
  }
  return true;
}
app.on('before-quit', e => {
  if (!quitting && !mayQuit()) return e.preventDefault();
  quitting = true; engine?.stop(); server?.close();
});
