// A stand-in for HDHomeRun's web service, a tuner and a recorder, following the published API pages. For tests only.
const http = require('http'), dgram = require('dgram'), { frame, ANSWER, TAG } = require('../lib/discover');
module.exports = async function standin() {
  const now = Math.floor(Date.now() / 1000), H = 3600, log = [], opt = { ignoreClear: false, syncDown: false }, AUTH = 'keyA+/=';
  const base = now - now % H;
  const S = { C1: 'Alfred Hitchcock Presents', C2: 'Columbo', C3: 'The Beverly Hillbillies', C4: 'College Football', MV5: 'Rear Window', C6: '<b>Family</b> Feud' };
  const pictures = { C1: '/img/C1.png', C2: '/img/C2.png', C4: '/img/gone.png', C6: '/img/C6.png' };
  let n = 10, rules = [
    { RecordingRuleID: '1', SeriesID: 'C1', Title: S.C1, Synopsis: 'Suspense stories.', ChannelOnly: '15.2', Priority: 3, StartPadding: 30, EndPadding: 30 },
    { RecordingRuleID: '2', SeriesID: 'C2', Title: S.C2, Synopsis: 'A detective.', RecentOnly: 1, Priority: 2, StartPadding: 60, EndPadding: 300 },
    { RecordingRuleID: '3', SeriesID: 'C4', Title: S.C4, Synopsis: 'Games.', TeamOnly: 'Georgia', AfterOriginalAirdateOnly: 1351209600, Priority: 1, StartPadding: 30, EndPadding: 3600 },
    { RecordingRuleID: '4', SeriesID: 'C3', Title: S.C3, Synopsis: 'Hills.', DateTimeOnly: base + 5 * H, ChannelOnly: '8.1', StartPadding: 30, EndPadding: 30 }];
  const sorted = () => [...rules.filter(r => r.DateTimeOnly), ...rules.filter(r => !r.DateTimeOnly)];
  const srv = http.createServer(async (q, r) => {
    let body = ''; for await (const c of q) body += c;
    const u = new URL(q.url, 'http://x'), o = `http://127.0.0.1:${srv.address().port}`, p = new URLSearchParams(body), g = k => u.searchParams.get(k), send = x => r.end(JSON.stringify(x)), no = (c, t = '') => { r.statusCode = c; r.end(t); };
    if (q.url === '/discover.json') return send({ DeviceID: 'A1', DeviceAuth: AUTH, StorageURL: o + '/recorded_files.json', BaseURL: o });
    if (q.url === '/recorded_files.json') return send([]);
    // Made-up show pictures, when a folder of them is given. "gone" is a picture address that answers nothing.
    if (q.url.startsWith('/img/')) { const f = process.env.PICTURES && require('path').join(process.env.PICTURES, require('path').basename(q.url)); return f && require('fs').existsSync(f) ? r.end(require('fs').readFileSync(f)) : no(404); }
    if (q.url === '/recording_events.post?sync') { if (q.method !== 'POST') return no(400); log.push('sync'); return opt.syncDown ? no(500) : r.end('null'); }
    const auth = q.method === 'POST' ? p.get('DeviceAuth') : g('DeviceAuth');
    if (auth !== (opt.auth || AUTH)) return no(403, 'bad ' + auth);
    if (u.pathname === '/api/recording_rules') {
      if (q.method === 'GET') return send(rules.length ? sorted().map(r => (pictures[r.SeriesID] ? { ...r, ImageURL: o + pictures[r.SeriesID] } : r)) : null);
      const cmd = p.get('Cmd'), id = p.get('RecordingRuleID'), x = rules.find(r => r.RecordingRuleID === id); p.delete('DeviceAuth'); log.push(decodeURIComponent(p.toString()));
      const put = r => { for (const k of ['ChannelOnly', 'TeamOnly', 'RecentOnly', 'AfterOriginalAirdateOnly', 'StartPadding', 'EndPadding', 'DateTimeOnly']) if (p.has(k)) { const v = p.get(k); if (v === '') { if (!opt.ignoreClear) delete r[k]; } else r[k] = /Only$/.test(k) && /^(Ch|Te)/.test(k) ? v : Number(v); } };
      if (cmd === 'delete') rules = rules.filter(r => r !== x);
      else if (cmd === 'add') { const r = { RecordingRuleID: String(++n), SeriesID: p.get('SeriesID'), Title: S[p.get('SeriesID')], StartPadding: 30, EndPadding: 30 }; put(r); rules.push(r); }
      else if (p.has('AfterRecordingRuleID')) { rules = rules.filter(r => r !== x); const a = p.get('AfterRecordingRuleID'); rules.splice(a === '0' ? 0 : rules.findIndex(r => r.RecordingRuleID === a) + 1, 0, x); }
      else if (cmd === 'change' && x) put(x); else return no(400);
      return send(sorted());
    }
    if (u.pathname === '/api/upcoming_recordings') return send(rules.filter(r => !r.DateTimeOnly && r.SeriesID !== 'C4').flatMap((r, i) => [1, 2].map(k => ({ RecordingRuleID: r.RecordingRuleID, Title: r.Title, EpisodeNumber: 'S02E0' + k, EpisodeTitle: 'Part ' + k, StartTime: base + (i + k * 24) * H, ChannelNumber: '15.2', ChannelName: 'KMEE', RecordingRuleExt: 'RecordIfNotRecorded' }))));
    if (u.pathname === '/api/search') return send(Object.entries(S).filter(([, t]) => t.toLowerCase().includes(g('Search').toLowerCase())).map(([SeriesID, Title]) => ({ SeriesID, Title, ...(pictures[SeriesID] ? { ImageURL: o + pictures[SeriesID] } : {}), ...(rules.some(r => r.SeriesID === SeriesID) ? { RecordingRule: 1 } : {}) })));
    if (u.pathname === '/api/episodes') { const s = g('SeriesID'); return send({ Series: { SeriesID: s, Title: S[s], Synopsis: 'About ' + S[s] + '.' }, RecordingRules: [], Channels: { '15.2': { ChannelName: 'KMEE' }, '8.1': { ChannelName: 'KAETDT' } }, ...(s === 'C4' ? { Teams: ['Georgia', 'Kentucky'] } : {}),
      Episodes: [1, 2, 3].map(k => ({ ProgramID: 'EP' + k, ...(s === 'C4' ? { Team1: 'Kentucky', Team2: 'Georgia', First: 1 } : { EpisodeTitle: 'Episode ' + k }), OriginalAirdate: 1351209600, Airings: [{ StartTime: base + k * 20 * H, EndTime: base + k * 20 * H + 1800, Channels: k === 2 ? ['15.2', '8.1'] : ['8.1'] }] })) }); }
    no(404);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  // Answers the app's real search of the network, so a test can run with nothing typed in Settings.
  const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true }), url = `http://127.0.0.1:${srv.address().port}`;
  udp.on('message', (m, from) => { if (m.readUInt16BE(0) === ANSWER) return; udp.send(frame(ANSWER, [[TAG.base, Buffer.from(url)], [TAG.storage, Buffer.from(url + '/recorded_files.json')]]), from.port, from.address); });
  await new Promise(r => udp.bind(65001, r)); srv.on('close', () => udp.close());
  return { srv, log, opt, AUTH, url: `http://127.0.0.1:${srv.address().port}`, rules: sorted };
};
