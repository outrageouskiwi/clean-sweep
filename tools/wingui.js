// Opens the real window on Windows (or in Wine), presses its buttons and saves pictures. Start Electron on a folder whose main.js is this file.
// environment: CS_APP the app folder, CS_OUT a folder for the pictures, DVR_DATA a new data folder
const { app, BrowserWindow } = require('electron'), path = require('path'), fs = require('fs'), OUT = process.env.CS_OUT;
const log = (...a) => fs.appendFileSync(path.join(OUT, 'log.txt'), a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
process.on('uncaughtException', e => log('UNCAUGHT', e.stack)); const wait = t => new Promise(r => setTimeout(r, t));
app.whenReady().then(async () => { try {
  let w; for (let i = 0; i < 60 && !w; i++) { await wait(500); w = BrowserWindow.getAllWindows()[0]; }
  w.webContents.on('console-message', e => log('CONSOLE', e.message));
  await wait(5000); const ev = s => w.webContents.executeJavaScript(s), shot = async n => { try { fs.writeFileSync(path.join(OUT, n), (await Promise.race([w.webContents.capturePage(), wait(4000).then(() => { throw Error('no picture'); })])).toPNG()); } catch (e) { log(n, e.message); } };
  const click = t => ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.textContent===${JSON.stringify(t)});b[0]?.click();return b.length})()`), text = () => ev('document.querySelector("main").innerText');
  log('first', await text()); await shot('1.png');
  for (let i = 0; i < 4; i++) { await click('Next'); await wait(400); log('--- setup', i + 2, await text()); await shot(`setup${i + 2}.png`); }
  await click('Finish'); await wait(800); await click('Queue'); await wait(300); log('--- queue', await text()); await shot('queue.png');
  await click('Settings'); await wait(1500); log('--- settings', await text());
  await ev("(()=>{const s=[...document.querySelectorAll('#settings select')].find(s=>s.ariaLabel==='Commercials');s.value='mark';s.dispatchEvent(new Event('change'))})()"); await wait(500);
  log('mark:', await ev("app.call('view').then(v=>[v.ok.settings.cutCommercials,v.ok.settings.markOnly])"));
  await click('Automate'); await wait(800); log('--- automate', await text()); await ev("[...document.querySelectorAll('#automate input[type=checkbox]')].find(i=>i.parentElement.textContent.includes('sign in to Windows')).click()"); await wait(800);
  log('at sign-in:', await ev("app.call('atLogin')")); await ev("app.call('setAtLogin', false)"); log('off again:', await ev("app.call('atLogin')")); await shot('automate.png');
  await click('About'); await wait(300); log('--- about', await text()); log('GUI FINISHED');
  } catch (e) { log('FAIL', e.stack); } app.exit(0); });
require(path.join(process.env.CS_APP, 'main.js'));
