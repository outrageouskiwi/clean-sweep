'use strict';
// Lets the command line talk to whichever copy of the engine is running, through a private socket in the data folder.
const net = require('net'), fs = require('fs'), path = require('path');
const comskip = require('./comskip');

const socketPath = dataDir => path.join(dataDir, 'control.sock');

function commands(engine) {
  const one = ref => {
    const js = engine.state.jobs.filter(j => j.id.startsWith(ref));
    if (!ref || js.length !== 1) throw new Error(js.length ? `More than one recording starts with ${ref}.` : `No recording has the ID ${ref || '(none given)'}. Run "cleansweep status" to see the IDs.`);
    return js[0].id;
  };
  const recs = async () => { if (!engine.listed) await engine.listHdhr(); return [...engine.listed.values()]; };
  return {
    status: () => engine.view(),
    recordings: () => engine.listHdhr(),
    import: async (ids, original) => {
      const all = await recs(), want = [];
      for (const i of ids) { const r = all.find(x => x.id === i); if (!r) throw new Error(`No recording on the HDHomeRun has the ID ${i}. Run "cleansweep recordings" to see the IDs.`); want.push(i); }
      return engine.importHdhr(want, { original }).length;
    },
    importShow: async (title, original) => {
      await engine.listHdhr();
      const rs = (await recs()).filter(r => r.showTitle.toLowerCase() === title.toLowerCase());
      if (!rs.length) throw new Error(`No show called "${title}" is on the HDHomeRun.`);
      return engine.importHdhr(rs.filter(r => !r.have).map(r => r.id), { original }).length;
    },
    auto: async (title, on) => {
      const saved = Object.entries(engine.state.auto).find(([, a]) => a.title.toLowerCase() === title.toLowerCase());
      if (!on) { if (!saved) throw new Error(`"${title}" is not set to Always import.`); return engine.setAuto(saved[0], false); }
      if (saved) return engine.setAuto(saved[0], on);
      const r = (await recs()).find(x => x.showTitle.toLowerCase() === title.toLowerCase());
      if (!r) throw new Error(`No show called "${title}" is on the HDHomeRun.`);
      return engine.setAuto(r.show, on);
    },
    check: () => engine.poll(true),
    add: file => engine.addFile(file),
    existing: () => engine.processExisting(),
    encode: ref => engine.encodeNow(ref === 'all' ? null : one(ref)),
    approve: ref => ref === 'all' ? engine.approveAll() : (engine.approve(one(ref)), 1),
    keep: ref => engine.decide(one(ref), 'accept'),
    start: (ref, seconds, from) => { const id = one(ref), j = engine.job(id); return j.step === 'review' ? engine.redo(id, seconds, from) : engine.decide(id, 'start', seconds, from); },
    retry: ref => engine.decide(one(ref), 'retry'),
    recut: ref => engine.recut(one(ref)),
    name: (ref, meta) => engine.setMeta(one(ref), { ...engine.job(one(ref)).meta, ...meta }),
    remove: ref => engine.drop(one(ref)),
    set: (k, v) => engine.setSettings({ [k]: v }),
    comskip: (k, v) => engine.setComskip(k === null ? {} : { ...engine.state.comskip, [k]: v }),
    comskipList: () => ({ own: comskip.DEFAULTS, changed: engine.state.comskip }),
    history: n => engine.history(n),
  };
}

function send(dataDir, name, args = []) {
  return new Promise((resolve, reject) => {
    const c = net.connect(socketPath(dataDir)); let text = '';
    c.on('connect', () => c.write(JSON.stringify({ name, args }) + '\n'));
    c.setEncoding('utf8').on('data', d => { text += d; });
    c.on('error', e => reject(Object.assign(e, { offline: ['ENOENT', 'ECONNREFUSED'].includes(e.code) })));
    c.on('end', () => { try { const r = JSON.parse(text); r.error ? reject(new Error(r.error)) : resolve(r.ok); } catch { reject(new Error('Clean Sweep closed before it answered.')); } });
  });
}

// Only one engine may run at a time. Returns null if another one already answers.
async function serve(engine) {
  const file = socketPath(engine.dataDir), cmds = commands(engine);
  try { await send(engine.dataDir, 'ping'); return null; } catch (e) { if (!e.offline) return null; }
  fs.rmSync(file, { force: true });
  const server = net.createServer({ allowHalfOpen: true }, c => {
    let text = '', got = false;
    c.on('error', () => {});
    c.setEncoding('utf8').on('data', async d => {
      text += d;
      if (got || !text.includes('\n')) { if (text.length > 1e6) c.destroy(); return; }
      got = true;
      let out;
      try {
        const { name, args } = JSON.parse(text);
        if (name === 'ping') out = { ok: true };
        else if (!engine.state) throw new Error('Clean Sweep is still starting. Try again in a moment.');
        else if (!Object.hasOwn(cmds, name)) throw new Error(`Unknown command: ${name}`);
        else out = { ok: (await cmds[name](...args)) ?? null };
      } catch (e) { out = { error: e.message }; }
      c.end(JSON.stringify(out));
    });
  });
  await new Promise((res, rej) => { server.on('error', rej); server.listen(file, res); });
  fs.chmodSync(file, 0o600);
  return { close: () => { server.close(); fs.rmSync(file, { force: true }); } };
}
module.exports = { serve, send };
