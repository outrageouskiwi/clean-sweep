'use strict';
// Finds HDHomeRun devices that keep recordings (SCRIBE, SERVIO, FLEX with a drive, or the record engine on a computer or NAS).
// Asks the local network only. Protocol numbers are from the published header hdhomerun_pkt.h.
const dgram = require('dgram'), os = require('os');
const PORT = 65001, ASK = 2, ANSWER = 3;
const TAG = { type: 0x01, id: 0x02, lineup: 0x27, storage: 0x28, base: 0x2a, storageId: 0x2c, types: 0x2d };

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) { c ^= b; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return ~c >>> 0;
}
function frame(type, tags) {
  const body = Buffer.concat(tags.map(([t, v]) => Buffer.concat([Buffer.from(v.length < 128 ? [t, v.length] : [t, v.length & 127 | 128, v.length >> 7]), v])));
  const head = Buffer.alloc(4); head.writeUInt16BE(type, 0); head.writeUInt16BE(body.length, 2);
  const all = Buffer.concat([head, body]), crc = Buffer.alloc(4); crc.writeUInt32LE(crc32(all));
  return Buffer.concat([all, crc]);
}
function parse(b) {
  if (b.length < 8 || b.readUInt16BE(0) !== ANSWER) return null;
  const end = 4 + b.readUInt16BE(2);
  if (b.length !== end + 4 || b.readUInt32LE(end) !== crc32(b.subarray(0, end))) return null;
  const out = {};
  for (let p = 4; p + 2 <= end;) {
    const tag = b[p++]; let n = b[p++];
    if (n & 128) n = n & 127 | b[p++] << 7;
    if (p + n > end) return null;
    out[tag] = b.subarray(p, p + n); p += n;
  }
  return out;
}
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const question = () => [
  frame(ASK, [[TAG.types, Buffer.concat([u32(1), u32(5)])], [TAG.id, u32(0xffffffff)]]),
  frame(ASK, [[TAG.type, u32(5)], [TAG.id, u32(0xffffffff)]]),
  frame(ASK, [[TAG.type, u32(1)], [TAG.id, u32(0xffffffff)]])];

function targets() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list) {
    if (a.family !== 'IPv4' || a.internal) continue;
    const ip = a.address.split('.').map(Number), m = a.netmask.split('.').map(Number);
    out.add(ip.map((x, i) => x | ~m[i] & 255).join('.'));
  }
  return [...out];
}

function ask({ to = targets(), port = PORT, waitMs = 1500 } = {}) {
  return new Promise(resolve => {
    const s = dgram.createSocket('udp4'), found = new Map();
    let problem = '';
    const send = () => { for (const q of question()) for (const t of to) s.send(q, port, t, e => { if (e) problem = e.code || e.message; }); };
    s.on('error', e => { problem = e.code || e.message; });
    s.on('message', (b, from) => {
      const t = parse(b); if (!t) return;
      const text = k => t[k] ? t[k].toString('utf8').replace(/\0+$/, '') : '';
      const old = found.get(from.address) || {};
      found.set(from.address, { ip: from.address, base: text(TAG.base) || old.base || `http://${from.address}`, storage: text(TAG.storage) || old.storage || '' });
    });
    s.bind(0, () => { s.setBroadcast(true); send(); setTimeout(send, waitMs / 3); });
    setTimeout(() => { try { s.close(); } catch {} resolve({ devices: [...found.values()], problem }); }, waitMs);
  });
}

// getJson is hdhr.json; hdhomerun.local is the name HDHomeRun documents for reaching a device without its address.
async function find(getJson, options = {}) {
  const { devices, problem } = await ask(options);
  if (!options.to) devices.push({ ip: 'hdhomerun.local', base: 'http://hdhomerun.local', storage: '', guess: true });
  const out = new Map();
  await Promise.all(devices.map(async d => {
    let info = null;
    try { info = await getJson(d.base.replace(/\/$/, '') + '/discover.json', { idle: 4000 }); } catch { if (d.guess) return; }
    const storage = info?.StorageURL || d.storage, base = info?.BaseURL || d.base;
    const key = info?.StorageID || storage || base;
    if (!out.has(key)) out.set(key, { name: info?.FriendlyName || 'HDHomeRun', model: info?.ModelNumber || '', address: storage ? new URL(storage).origin : base, records: !!storage, free: info?.FreeSpace || null });
  }));
  return { devices: [...out.values()].sort((a, b) => b.records - a.records), problem };
}
module.exports = { ask, find, frame, parse, ANSWER, TAG };
