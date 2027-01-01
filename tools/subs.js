// Checks lib/subs.js against the stand-in. Run: node tools/subs.js
const assert = require('assert'), http = require('http'), { Subs, moves } = require('../lib/subs');
(async () => {
  const perms = a => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])), from = ['1', '2', '3', '4', '5'];
  for (const to of perms(from)) { let l = [...from]; for (const [id, after] of moves(from, to)) { l = l.filter(x => x !== id); l.splice(after === '0' ? 0 : l.indexOf(after) + 1, 0, id); } assert.deepEqual(l, to); }
  const s = await require('./standin')(), hist = [], mk = find => new Subs({ address: () => s.url + '/recorded_files.html', api: s.url + '/api/', find: find || (async () => ({ devices: [] })), log: (...a) => hist.push(a) }), subs = mk();
  const o = x => ({ recent: false, channels: [], teams: [], since: '', startPadding: 30, endPadding: 30, ...x });
  const a = await subs.all(); assert.equal(a.rules.length, 4); assert.equal(a.rules.find(r => r.id === '3').since, '2012-10-26');
  assert.equal(await subs.add('C6', 'Feud', o({ channels: ['8.1', '15.2'], recent: true })), ''); assert.equal(s.log.at(-1), 'sync'); console.log(s.log.at(-2));
  await assert.rejects(subs.add('C6', 'Feud', o()), /already set/);
  assert.equal(await subs.change('3', o()), ''); assert.deepEqual((await subs.rules()).find(r => r.id === '3').teams, []);
  s.opt.ignoreClear = true; assert.match(await subs.change('1', o({ endPadding: 600 })), /does not show what you chose for: channels/); s.opt.ignoreClear = false;
  const t = a.upcoming[0].start; assert.equal(await subs.add('MV5', 'Rear Window', { start: t, channel: '8.1', startPadding: 0, endPadding: 60 }), '');
  const ids = (await subs.rules()).filter(r => !r.once).map(r => r.id).reverse(); assert.equal(await subs.order(ids), ''); assert.deepEqual((await subs.rules()).filter(r => !r.once).map(r => r.id), ids);
  await assert.rejects(subs.order(['1']), /changed somewhere else/); await assert.rejects(subs.change('1', o({ startPadding: 3601 })), /out of range/);
  assert.equal(await subs.remove('1'), ''); await assert.rejects(subs.remove('1'), /no longer/);
  s.opt.syncDown = true; assert.match(await subs.remove('2'), /could not be told/); s.opt.syncDown = false;
  // As the app runs it: no find passed in and nothing typed in Settings, so the real network search has to find the HDHomeRun.
  const real = new Subs({ address: () => '', api: s.url + '/api/' }); assert((await real.all()).rules.length); assert.equal((await real.search('colum'))[0].title, 'Columbo'); assert((await real.show('C2')).airings.length);
  assert.equal(await real.add('MV5', 'Rear Window', o()), ''); assert.equal(s.log.at(-1), 'sync');
  // Two tuners: the keys are joined. A refused key never shows up in the message.
  const two = http.createServer((q, r) => r.end(JSON.stringify({ DeviceID: 'B2', DeviceAuth: 'keyB' }))); await new Promise(r => two.listen(0, '127.0.0.1', r));
  const both = mk(async () => ({ devices: [{ base: `http://127.0.0.1:${two.address().port}`, storage: '' }] })); s.opt.auth = s.AUTH + 'keyB'; assert((await both.rules()).length);
  s.opt.auth = 'other'; await assert.rejects(both.rules(), e => /403/.test(e.message) && !e.message.includes('key'));
  assert(!JSON.stringify(hist).includes('key')); s.srv.close(); two.close(); console.log('all passed');
})().catch(e => { console.error(e); process.exit(1); });
