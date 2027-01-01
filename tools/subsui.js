// Presses through the Subscriptions tab in the real window, against the stand-in. Run: node tools/subsui.js ELECTRON OUTFOLDER
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
(async () => {
  const [, , electron, out] = process.argv, D = out + '/data'; fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D, { recursive: true });
  const s = await require('./standin')(); fs.writeFileSync(D + '/state.json', JSON.stringify({ settings: { setupDone: true, hdhr: process.env.TYPED ? s.url : '' }, jobs: [] }));
  const x = spawn('xvfb-run', ['-a', electron, '--no-sandbox', '--remote-debugging-port=9334', path.join(__dirname, '..')], { env: { ...process.env, DVR_DATA: D, DVR_API: s.url + '/api/' }, detached: true, stdio: 'ignore' });
  const wait = t => new Promise(r => setTimeout(r, t));
  try {
    let pg; for (let i = 0; i < 40 && !pg; i++) { await wait(500); try { pg = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(t => t.type === 'page' && t.url.startsWith('file')); } catch {} }
    const ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; }); let n = 0; const w = new Map(), errs = [];
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id) w.get(d.id)(d.result); else if (/exception|entryAdded/i.test(d.method)) errs.push(JSON.stringify(d.params).slice(0, 300)); };
    const c = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    const ev = async t => { const r = await c('Runtime.evaluate', { expression: t, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'ERR ' + r.exceptionDetails.exception?.description : r.result.value; };
    const shot = async f => fs.writeFileSync(`${out}/${f}.png`, Buffer.from((await c('Page.captureScreenshot')).data, 'base64'));
    const click = async (t, i = 0) => { const k = await ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&!b.disabled&&b.textContent===${JSON.stringify(t)});b[${i}]?.click();return b.length})()`); if (!k) console.log('MISSING BUTTON', t); await wait(2300); };
    const text = () => ev("document.querySelector('#subs').innerText"), calls = () => s.log.splice(0), theme = async (t, dark) => { await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }); await ev(`app.call('setSettings',{theme:'${t}'}).then(()=>refresh(true))`); await wait(250); };
    const search = async t => { await ev(`(()=>{const i=document.querySelector('#sub-search');i.value='${t}';i.dispatchEvent(new Event('input'))})()`); await click('Search'); };
    await c('Runtime.enable'); await c('Log.enable'); await wait(1200);
    await click('Subscriptions'); console.log(await text()); await shot('list');
    await click('Remove…', 1); console.log('ask', calls(), await ev("document.querySelector('.ask').innerText")); await shot('remove'); await click('Cancel'); console.log('after cancel', calls());
    await search('fam'); await shot('results'); await click('Choose…'); await wait(300); await shot('add'); console.log(await text());
    await ev("document.querySelector('.boxes input').click()"); await wait(150); await click('Record this show'); console.log('ask', calls(), await ev("document.querySelector('.ask').innerText")); await click('Record this show'); await wait(500); console.log('added', calls(), await ev("document.querySelector('#toast').textContent"));
    await search('rear'); await click('Choose…'); await click('Record this airing…'); await click('Record this airing'); await ev("document.querySelector('.ask').scrollIntoView({block:'center'})"); await shot('once'); await click('Record it'); await wait(500); console.log('once', calls());
    await click('Change…', 2); await wait(300); await shot('change'); await ev("(()=>{const b=document.querySelector('.boxes input:checked');b.click()})()"); await wait(150); await click('Save changes'); await click('Save the change'); await wait(500); console.log('changed', calls());
    await click('Change the order…'); await click('To the top', 1); await shot('order'); await click('Save the order'); await click('Save the order'); await wait(600); console.log('order', calls());
    await click('Remove…', 0); await click('Stop recording it'); await wait(500); console.log('removed', calls()); console.log(await text());
    await search('football'); await click('Choose…'); await wait(400);
    for (const t of ['standard', 'green', 'vcr', 'cable', 'teevaux']) for (const dark of ['standard', 'green'].includes(t) ? [0, 1] : [1]) { await theme(t, dark); await shot(`t-${t}-${dark ? 'dark' : 'light'}`); }
    await c('Emulation.setDeviceMetricsOverride', { width: 720, height: 480, deviceScaleFactor: 1, mobile: false }); await wait(200); await shot('small'); console.log('overflow', await ev("[document.querySelector('main').scrollWidth-document.querySelector('main').clientWidth, document.querySelector('nav').scrollWidth-document.querySelector('nav').clientWidth]+''"));
    console.log('errors', errs, 'key in data', fs.readFileSync(D + '/state.json', 'utf8').includes('keyA') || fs.readFileSync(D + '/history.jsonl', 'utf8').includes('keyA'));
  } finally { try { process.kill(-x.pid); } catch {} s.srv.close(); }
})().catch(e => { console.error(e); process.exit(1); });
