'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, powerSaveBlocker, Menu } = require('electron');
const path = require('path');
const { Engine } = require('./lib/engine'), control = require('./lib/control');

// A fixed place, so a change of the app's name keeps the settings and the list (it was first called DVR Cleanup). DVR_DATA is used by the tests.
app.setPath('userData', process.env.DVR_DATA || path.join(app.getPath('appData'), 'DVR Cleanup'));
if (!app.requestSingleInstanceLock()) app.quit();
let win, engine, server, quitting = false, awake = null, timer = null;

function show() {
  if (win) { win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1000, height: 760, minWidth: 720, minHeight: 480, title: 'Clean Sweep', backgroundColor: '#f6f6f7',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // Closing the window keeps the app watching; Quit stops it.
  win.on('close', e => { if (!quitting && process.platform === 'darwin') { e.preventDefault(); win.hide(); } });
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
  comskip: 'https://github.com/erikkaashoek/Comskip', ffmpeg: 'https://ffmpeg.org', electron: 'https://www.electronjs.org', homebrew: 'https://brew.sh',
  plex: 'https://support.plex.tv/articles/naming-and-organizing-your-tv-show-files/',
  hdhomerun: 'https://info.hdhomerun.com/info/dvr_api', jellyfin: 'https://jellyfin.org/docs/general/server/media/shows/', login: 'https://support.apple.com/guide/mac-help/open-items-automatically-when-you-log-in-mh15189/mac',
};
const actions = {
  about: () => ({ version: app.getVersion(), author: require('./package.json').author, electron: process.versions.electron, cli: path.join(__dirname, 'bin', 'cleansweep'), moved: process.execPath.includes('/AppTranslocation/') }),
  open: name => { if (Object.hasOwn(LINKS, name)) return shell.openExternal(LINKS[name]); },
  licenses: () => shell.openPath(path.join(__dirname, 'licenses')).then(() => {}),
  copy: text => clipboard.writeText(String(text)),
  findDevices: () => engine.findDevices(),
  setAuto: (id, on) => engine.setAuto(id, on),
  check: () => engine.poll(true),
  history: () => engine.history(100),
  approveAll: () => engine.approveAll(),
  view: () => engine.view(),
  tools: () => engine.tools(),
  installFfmpeg: () => engine.installFfmpeg(),
  setSettings: s => engine.setSettings(s),
  setComskip: v => engine.setComskip(v),
  redo: (id, s, from) => engine.redo(id, s, from),
  clip: async (id, from) => { const c = await engine.clip(id, from); return { url: require('url').pathToFileURL(c.file).href, marks: c.marks }; },
  closeClip: () => engine.closeClip(),
  recut: id => engine.recut(id),
  processExisting: () => engine.processExisting(),
  listHdhr: () => engine.listHdhr(),
  deleteInfo: id => engine.deleteInfo(id),
  deleteHdhr: (id, again) => engine.deleteHdhr(id, again),
  importHdhr: (ids, original) => engine.importHdhr(ids, { original }).length,
  setMeta: (id, m) => engine.setMeta(id, m),
  decide: (id, c, s, from) => engine.decide(id, c, s, from),
  encodeNow: id => engine.encodeNow(id),
  approve: id => engine.approve(id),
  drop: id => engine.drop(id),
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
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  const unpacked = path.join(__dirname, 'scripts');
  engine = new Engine({ dataDir: app.getPath('userData'), scriptsDir: unpacked,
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
app.on('before-quit', e => {
  if (engine?.encoding() && !quitting && !process.env.DVR_DATA) {
    const r = dialog.showMessageBoxSync({ type: 'question', buttons: ['Keep working', 'Quit'], defaultId: 0, cancelId: 0,
      message: 'An encode is running. Quit anyway?', detail: 'The encode will start over from the beginning next time you open the app.' });
    if (r === 0) return e.preventDefault();
  }
  quitting = true; engine?.stop(); server?.close();
});
