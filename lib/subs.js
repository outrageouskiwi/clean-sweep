'use strict';
// The shows an HDHomeRun is set to record, and the guide search for new ones.
// HDHomeRun keeps the recording rules on its own web service, so this needs the internet.
// https://github.com/Silicondust/documentation/wiki : Guide API Recording Rules, Search, Episodes, Upcoming Recordings, and Tuner API Recording Rule Sync.
// DeviceAuth is the key to a person's account. It is read from the tuners each time, kept in memory only, and never put in a message or the history.
const http = require('http'), https = require('https');
const discover = require('./discover'), hdhr = require('./hdhr');

const MAX_START = 3600, MAX_END = 10800;      // the limits HDHomeRun documents, in seconds
const list = v => String(v || '').split('|').map(s => s.trim()).filter(Boolean);
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));

function request(url, { method = 'GET', form, secret = '', idle = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), body = form ? new URLSearchParams(form).toString() : '';
    // The address can hold the key, so messages name only the host.
    const fail = t => reject(new Error(secret ? t.replaceAll(secret, '…').replaceAll(encodeURIComponent(secret), '…') : t));
    const req = (u.protocol === 'https:' ? https : http).request(u, { method, agent: false, headers: method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {} }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('error', e => fail(`${u.host}: ${e.message}`));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        if (res.statusCode !== 200) return fail(`${u.host} answered with error ${res.statusCode}. ${/^\s*</.test(text) ? '' : text.trim().slice(0, 200)}`.trim());
        try { resolve(text.trim() ? JSON.parse(text) : null); } catch { fail(`${u.host} gave an answer that Clean Sweep could not read.`); }
      });
    });
    req.setTimeout(idle, () => req.destroy(new Error('no answer')));
    req.on('error', e => fail(`Could not reach ${u.host}: ${e.code || e.message}`));
    req.end(body);
  });
}

// What the person can choose, in the form HDHomeRun wants it. Every option is sent, so a change never depends on what was there before.
function options(o, once) {
  const secs = (v, max, t) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`${t} is out of range.`); return n; };
  const out = { StartPadding: secs(o.startPadding, MAX_START, 'Start early'), EndPadding: secs(o.endPadding, MAX_END, 'End late') };
  if (once) return out;
  for (const c of o.channels || []) if (!/^\d+(\.\d+)?$/.test(c)) throw new Error(`${c} is not a channel number.`);
  if ((o.teams || []).some(t => t.includes('|'))) throw new Error('That team name can not be used.');
  const since = o.since ? Date.parse(o.since + 'T00:00:00Z') / 1000 : 0;
  if (!Number.isInteger(since) || since < 0) throw new Error('That is not a date.');
  return { ...out, RecentOnly: o.recent ? 1 : 0, ChannelOnly: (o.channels || []).join('|'), TeamOnly: (o.teams || []).join('|'), AfterOriginalAirdateOnly: since || '' };
}
// A rule as the window shows it.
// The show's picture, as HDHomeRun's ImageURL gives it. Only a web address is passed to the window.
const picture = v => /^https?:\/\//i.test(String(v || '')) ? String(v) : '';
const tidy = r => ({ id: String(r.RecordingRuleID), series: r.SeriesID, image: picture(r.ImageURL), title: r.Title || 'Untitled', synopsis: r.Synopsis || '', once: Number(r.DateTimeOnly) || 0,
  recent: !!Number(r.RecentOnly || 0), channels: list(r.ChannelOnly), teams: list(r.TeamOnly), since: Number(r.AfterOriginalAirdateOnly) ? new Date(Number(r.AfterOriginalAirdateOnly) * 1000).toISOString().slice(0, 10) : '',
  startPadding: Number(r.StartPadding ?? 30), endPadding: Number(r.EndPadding ?? 30) });

// Which choices the service's own list does not show after a change.
function missed(rule, o) {
  const out = [];
  if (rule.startPadding !== Number(o.startPadding)) out.push('start early');
  if (rule.endPadding !== Number(o.endPadding)) out.push('end late');
  if (rule.once) return out;
  if (rule.recent !== !!o.recent) out.push('which episodes');
  if (!same(rule.channels, o.channels || [])) out.push('channels');
  if (!same(rule.teams, o.teams || [])) out.push('teams');
  if (rule.since !== (o.since || '')) out.push('first aired');
  return out;
}

// The fewest moves that turn one order into another: keep the longest run already in order and move the rest.
// HDHomeRun's only reordering command is "put this one right after that one", with 0 for the top.
function moves(from, to) {
  const at = to.map(x => from.indexOf(x)), best = [], prev = [];
  let end = -1;
  at.forEach((v, i) => { best[i] = 1; prev[i] = -1; for (let j = 0; j < i; j++) if (at[j] < v && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; } if (end < 0 || best[i] > best[end]) end = i; });
  const keep = new Set(); for (let i = end; i >= 0; i = prev[i]) keep.add(i);
  return to.flatMap((id, i) => keep.has(i) ? [] : [[id, i ? to[i - 1] : '0']]);
}

class Subs {
  // address: gives the HDHomeRun chosen in Settings. api and find are changed only by the tests.
  constructor({ address, log = () => {}, api = 'https://api.hdhomerun.com/api/', find = () => discover.ask() }) { Object.assign(this, { address, log, api, find }); }

  // Every HDHomeRun on the network: the tuners' keys joined together, and the ones that record.
  async devices() {
    if (this.known && Date.now() - this.known.at < 5 * 60000) return this.known;
    const bases = new Set(), typed = String(this.address() || '').trim();
    try { if (typed) bases.add(new URL(/^https?:\/\//i.test(typed) ? typed : 'http://' + typed).origin); } catch {}
    for (const d of (await this.find()).devices) { try { bases.add(new URL(d.base).origin); if (d.storage) bases.add(new URL(d.storage).origin); } catch {} }
    const auths = new Map(), stores = new Set();
    await Promise.all([...bases].map(async b => {
      let i; try { i = await hdhr.json(b + '/discover.json', { idle: 4000 }); } catch { return; }
      if (i?.DeviceAuth) auths.set(i.DeviceID || b, i.DeviceAuth);
      if (i?.StorageURL) { try { stores.add(new URL(i.StorageURL).origin); } catch {} }
    }));
    if (!auths.size) throw new Error('No HDHomeRun tuner answered on this network, so its subscriptions could not be read. Check that the HDHomeRun is on.');
    return this.known = { at: Date.now(), auth: [...auths].sort(([a], [b]) => a < b ? -1 : 1).map(([, v]) => v).join(''), stores: [...stores] };
  }
  async get(what, params = {}) {
    const { auth } = await this.devices();
    return request(`${this.api}${what}?${new URLSearchParams({ ...params, DeviceAuth: auth })}`, { secret: auth });
  }
  async post(params) {
    const { auth } = await this.devices();
    return request(this.api + 'recording_rules', { method: 'POST', form: { DeviceAuth: auth, ...params }, secret: auth });
  }
  async rules() {
    const r = await this.get('recording_rules');
    if (r !== null && !Array.isArray(r)) throw new Error("HDHomeRun's service did not answer with a list of subscriptions.");
    return (r || []).map(tidy);       // already in order: one-time first, then highest priority first
  }

  async all() {
    this.known = null;
    const rules = await this.rules(), out = { rules, upcoming: [], problem: '' };
    try {
      out.upcoming = (await this.get('upcoming_recordings') || []).map(u => ({ rule: String(u.RecordingRuleID), title: u.Title || '', number: u.EpisodeNumber || '', image: picture(u.ImageURL), episode: u.EpisodeTitle || '', start: u.StartTime, channel: [u.ChannelNumber, u.ChannelName].filter(Boolean).join(' '), skip: u.RecordingRuleExt === 'DeletedDontRerecord' }));
    } catch (e) { out.problem = `Upcoming recordings could not be read: ${e.message}`; }
    return out;
  }
  async search(text) {
    const r = await this.get('search', { Search: String(text).trim() });
    return (Array.isArray(r) ? r : []).map(x => ({ series: x.SeriesID, title: x.Title || 'Untitled', image: picture(x.ImageURL), on: !!x.RecordingRule, movie: /^MV/.test(x.SeriesID) }));
  }
  async show(series) {
    const r = await this.get('episodes', { V: 2, SeriesID: series }) || {}, names = r.Channels || {}, airings = [];
    for (const e of r.Episodes || []) for (const a of e.Airings || []) for (const c of a.Channels || [])
      airings.push({ start: a.StartTime, end: a.EndTime, channel: String(c), name: names[c]?.ChannelName || '', title: e.EpisodeTitle || [e.Team1, e.Team2].filter(Boolean).join(' at '), aired: e.OriginalAirdate || 0, first: !!e.First });
    airings.sort((a, b) => a.start - b.start);
    return { series, title: r.Series?.Title || 'Untitled', synopsis: r.Series?.Synopsis || '', movie: /^MV/.test(series), teams: (r.Teams || []).map(String),
      channels: Object.entries(names).map(([n, c]) => ({ number: n, name: c.ChannelName || '' })).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })), airings };
  }

  // One change at a time. Each one is checked against the service's list, then the recorders are told to look again.
  async write(f) {
    if (this.busy) throw new Error('Another change is still being saved.');
    this.busy = true;
    try { const warning = await f(); return [warning, await this.sync()].filter(Boolean).join('\n'); } finally { this.busy = false; }
  }
  check(rule, o) {
    if (!rule) throw new Error("HDHomeRun accepted the request, but the subscription is not in its list. Press Refresh to look again.");
    const m = missed(rule, o);
    return m.length ? `Saved, but HDHomeRun's list does not show what you chose for: ${m.join(', ')}. Look at the subscription, and change it in the HDHomeRun app if it is wrong.` : '';
  }
  add(series, title, o) {
    const once = o.start ? { DateTimeOnly: o.start, ChannelOnly: o.channel } : null, send = { ...options(o, !!once), ...once };
    if (once && (!Number.isInteger(o.start) || !/^\d+(\.\d+)?$/.test(o.channel))) throw new Error('That airing can not be recorded.');
    const mine = r => r.series === series && (once ? r.once === o.start && r.channels[0] === o.channel : !r.once);
    return this.write(async () => {
      // Adding one that exists would overwrite its options, so that is refused.
      if ((await this.rules()).some(mine)) throw new Error('That is already set to record. Press Refresh to see it.');
      for (const k of Object.keys(send)) if (send[k] === '') delete send[k];
      await this.post({ Cmd: 'add', SeriesID: series, ...send });
      this.log(once ? 'one-time recording added' : 'subscription added', title);
      return this.check((await this.rules()).find(mine), o);
    });
  }
  change(id, o) {
    return this.write(async () => {
      const r = (await this.rules()).find(x => x.id === id);
      if (!r) throw new Error('That subscription is no longer on your HDHomeRun. Press Refresh.');
      await this.post({ Cmd: 'change', RecordingRuleID: id, ...options(o, !!r.once) });
      this.log('subscription changed', r.title);
      return this.check((await this.rules()).find(x => x.id === id), o);
    });
  }
  remove(id) {
    return this.write(async () => {
      const r = (await this.rules()).find(x => x.id === id);
      if (!r) throw new Error('That subscription is no longer on your HDHomeRun. Press Refresh.');
      await this.post({ Cmd: 'delete', RecordingRuleID: id });
      this.log(r.once ? 'one-time recording removed' : 'subscription removed', r.title);
      if ((await this.rules()).some(x => x.id === id)) throw new Error('HDHomeRun accepted the request, but the subscription is still in its list. Press Refresh to look again.');
    });
  }
  order(ids) {
    return this.write(async () => {
      const now = async () => (await this.rules()).filter(r => !r.once).map(r => r.id), from = await now();
      if (!same(from, ids) || new Set(ids).size !== ids.length) throw new Error('Your subscriptions changed somewhere else, so the order was not saved. Press Refresh and try again.');
      for (const [id, after] of moves(from, ids)) await this.post({ Cmd: 'change', RecordingRuleID: id, AfterRecordingRuleID: after });
      this.log('subscription order changed');
      if ((await now()).join() !== ids.join()) return "HDHomeRun's list does not show the order you chose. Look at the list, and try again.";
    });
  }
  // Without this a recorder does not know that the rules changed.
  async sync() {
    const { stores } = await this.devices(), bad = [];
    await Promise.all(stores.map(async s => { try { await request(s + '/recording_events.post?sync', { method: 'POST', idle: 10000 }); } catch { bad.push(new URL(s).host); } }));
    return bad.length || !stores.length ? `Your HDHomeRun's recorder${bad.length ? ` at ${bad.join(', ')}` : ''} could not be told about the change, so it may not follow it yet. Press Tell it again.` : '';
  }
}
module.exports = { Subs, moves };
