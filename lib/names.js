'use strict';
// Names for Jellyfin (https://jellyfin.org/docs/general/server/media/shows/ and /movies/) and Plex
// (https://support.plex.tv/articles/naming-and-organizing-your-tv-show-files/ and /naming-and-organizing-your-movie-media-files/)
const path = require('path');

function clean(text) {
  return String(text || '').replace(/\s*:\s*/g, ' - ').replace(/[<>"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '')
    .replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$1_');   // names Windows keeps for itself
}

function fromFilename(filename) {
  const base = path.basename(filename).replace(/\.[^.]+$/, '');
  const m = base.match(/^(.+?)[ ._-]+S(\d{1,4})E(\d{1,4})\b/i);
  if (m) return { kind: 'show', title: clean(m[1]), season: +m[2], episode: +m[3], year: null };
  const title = clean(base.replace(/\s*\[\d{8}-\d{4}\]\s*$/, '').replace(/\s+\d{8}$/, ''));
  return { kind: null, title: title || clean(base) || 'Recording', season: null, episode: null, year: null };
}

function fromHdhr(rec) {
  const m = /S(\d{1,4})E(\d{1,4})/i.exec(rec.episodeNumber || '');
  if (rec.movie) {
    const y = rec.airdate ? new Date(rec.airdate * 1000).getUTCFullYear() : null;
    return { kind: 'movie', title: clean(rec.title), season: null, episode: null, year: y };
  }
  if (m) return { kind: 'show', title: clean(rec.title), season: +m[1], episode: +m[2], year: null };
  const guess = fromFilename(rec.filename || rec.title);
  return { ...guess, title: clean(rec.title) || guess.title };
}

const complete = m => !!(clean(m.title) && (m.kind === 'movie' ||
  (m.kind === 'show' && Number.isInteger(m.season) && m.season >= 0 && Number.isInteger(m.episode) && m.episode >= 0)));

// Path without an extension, below the library folder.
function relBase(m, fallback) {
  const t = clean(m.title);
  if (!complete(m)) { const n = clean(fallback.replace(/\.[^.]+$/, '')) || 'Recording'; return path.join(n, n); }
  const name = m.year ? `${t} (${m.year})` : t;
  if (m.kind === 'movie') return path.join(name, name);
  const two = n => String(n).padStart(2, '0');
  return path.join(name, `Season ${two(m.season)}`, `${name} S${two(m.season)}E${two(m.episode)}`);
}

module.exports = { clean, fromFilename, fromHdhr, complete, relBase };
