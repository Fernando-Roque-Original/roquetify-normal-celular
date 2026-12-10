import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

const FOLDERS_FILENAME = 'local-folders.json';
const MAX_DEPTH = 6;
const MAX_TRACKS = 5000;
const MAX_FOLDERS = 64;
const MAX_TAG_READ_BYTES = 4 * 1024 * 1024;
const MAX_COVER_BYTES = 8 * 1024 * 1024;
const MAX_LRC_BYTES = 512 * 1024;
const COVER_CACHE_MAX = 48;

const AUDIO_MIME_BY_EXT = new Map([
  ['.mp3', 'audio/mpeg'],
  ['.flac', 'audio/flac'],
  ['.m4a', 'audio/mp4'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
  ['.opus', 'audio/opus'],
]);

const fail = (message, httpStatus = 400, code = 'LOCAL_LIBRARY_ERROR') =>
  Object.assign(new Error(message), { httpStatus, code });

function normalizePathKey(p) {
  const abs = resolve(String(p ?? ''));
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

export function isPathContained(candidatePath, allowedDir) {
  if (!candidatePath || !allowedDir) return false;
  const base = resolve(allowedDir);
  const target = resolve(candidatePath);
  const rel = process.platform === 'win32'
    ? relative(base.toLowerCase(), target.toLowerCase())
    : relative(base, target);
  if (rel === '') return true;
  if (rel.startsWith('..') || isAbsolute(rel)) return false;
  return true;
}

function opaqueTrackId(realFilePath) {
  const normalized = normalizePathKey(realFilePath);
  return createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 24);
}

function sanitizeTrackIdParam(raw) {
  let clean = String(raw ?? '').trim();
  if (clean.startsWith('local:')) clean = clean.slice('local:'.length);
  return /^[a-f0-9]{24}$/i.test(clean) ? clean.toLowerCase() : '';
}

function sniffImageMime(buf, declared = '') {
  if (buf && buf.length >= 4) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF'
      && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  }
  const lower = String(declared ?? '').trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (/^image\/(?:jpeg|png|webp|gif)$/.test(lower)) return lower;
  return '';
}

function readSyncsafe32(buf, offset) {
  return (
    ((buf[offset] & 0x7f) << 21)
    | ((buf[offset + 1] & 0x7f) << 14)
    | ((buf[offset + 2] & 0x7f) << 7)
    | (buf[offset + 3] & 0x7f)
  ) >>> 0;
}

function decodeUtf16Be(buf) {
  const len = buf.length - (buf.length % 2);
  const swapped = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i += 2) {
    swapped[i] = buf[i + 1];
    swapped[i + 1] = buf[i];
  }
  return swapped.toString('utf16le');
}

function decodeId3Text(encoding, data) {
  if (!data || !data.length) return '';
  let str = '';
  if (encoding === 0) {
    str = data.toString('latin1');
  } else if (encoding === 1) {
    if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
      str = data.subarray(2).toString('utf16le');
    } else if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
      str = decodeUtf16Be(data.subarray(2));
    } else {
      str = data.toString('utf16le');
    }
  } else if (encoding === 2) {
    str = decodeUtf16Be(data);
  } else if (encoding === 3) {
    str = data.toString('utf8');
  } else {
    str = data.toString('utf8');
  }
  return str.replace(/^\uFEFF/, '').replace(/\0+/g, ' ').replace(/\s+/g, ' ').trim();
}

function findNullTerminator(buf, start, doubleByte) {
  if (!doubleByte) {
    const idx = buf.indexOf(0x00, start);
    return idx === -1 ? buf.length : idx;
  }
  for (let i = start; i + 1 < buf.length; i += 2) {
    if (buf[i] === 0x00 && buf[i + 1] === 0x00) return i;
  }
  return buf.length;
}

function parseApicFrame(payload) {
  if (!payload || payload.length < 6) return null;
  const encoding = payload[0];
  const mimeEnd = payload.indexOf(0x00, 1);
  if (mimeEnd < 0 || mimeEnd + 2 >= payload.length) return null;
  const declaredMime = payload.subarray(1, mimeEnd).toString('latin1').trim();
  const descStart = mimeEnd + 2; // skip NUL + 1-byte picture type
  const isUtf16 = encoding === 1 || encoding === 2;
  const descEnd = findNullTerminator(payload, descStart, isUtf16);
  const imgStart = Math.min(payload.length, descEnd + (isUtf16 ? 2 : 1));
  if (imgStart >= payload.length) return null;
  const imageBuf = payload.subarray(imgStart);
  if (!imageBuf.length || imageBuf.length > MAX_COVER_BYTES) return null;
  const mimeType = sniffImageMime(imageBuf, declaredMime);
  if (!mimeType) return null;
  return { mimeType, buffer: Buffer.from(imageBuf) };
}

function desfazerUnsyncId3(slice) {
  const out = Buffer.allocUnsafe(slice.length);
  let w = 0;
  for (let i = 0; i < slice.length; i += 1) {
    const b = slice[i];
    out[w] = b;
    w += 1;
    if (b === 0xff && i + 1 < slice.length && slice[i + 1] === 0x00) {
      i += 1;
    }
  }
  return out.subarray(0, w);
}

function formatarTimestampLrc(ms) {
  const segTotal = Math.max(0, Number(ms) || 0) / 1000;
  const min = Math.floor(segTotal / 60);
  const seg = segTotal - min * 60;
  return `[${String(min).padStart(2, '0')}:${seg.toFixed(2).padStart(5, '0')}]`;
}

function classificarTextoLetra(texto) {
  const limpo = String(texto ?? '').replace(/^\uFEFF/, '').trim();
  if (!limpo) return null;
  const temCarimbos = /^\s*\[\d{1,3}:\d{2}(?:[.,]\d+|:\d{2})?\]/m.test(limpo);
  return {
    syncedLyrics: temCarimbos ? limpo : '',
    plainLyrics: temCarimbos ? lrcToPlain(limpo) : limpo,
  };
}

function parseUsltFrame(buf) {
  if (!buf || buf.length < 5) return null;
  const enc = buf[0];
  let pos = 4; // encoding (1) + language (3)
  if (enc === 1 || enc === 2) {
    while (pos + 1 < buf.length && !(buf[pos] === 0x00 && buf[pos + 1] === 0x00)) pos += 2;
    pos += 2;
  } else {
    while (pos < buf.length && buf[pos] !== 0x00) pos += 1;
    pos += 1;
  }
  if (pos >= buf.length) return null;
  const texto = decodeId3Text(enc, buf.subarray(pos));
  return classificarTextoLetra(texto);
}

function parseSyltFrame(buf) {
  if (!buf || buf.length < 8) return null;
  const enc = buf[0];
  const timeStampFormat = buf[4]; // 2 = milliseconds
  if (timeStampFormat !== 2) return null;
  let pos = 6; // enc(1) + lang(3) + fmt(1) + contentType(1)
  if (enc === 1 || enc === 2) {
    while (pos + 1 < buf.length && !(buf[pos] === 0x00 && buf[pos + 1] === 0x00)) pos += 2;
    pos += 2;
  } else {
    while (pos < buf.length && buf[pos] !== 0x00) pos += 1;
    pos += 1;
  }
  const linhas = [];
  let atual = '';
  let tempoLinha = 0;
  let temTempo = false;
  while (pos < buf.length && linhas.length < 2000) {
    const inicioTxt = pos;
    if (enc === 1 || enc === 2) {
      while (pos + 1 < buf.length && !(buf[pos] === 0x00 && buf[pos + 1] === 0x00)) pos += 2;
      const trecho = decodeId3Text(enc, buf.subarray(inicioTxt, pos));
      pos += 2;
      if (pos + 4 > buf.length) break;
      const ms = buf.readUInt32BE(pos);
      pos += 4;
      const partes = trecho.split(/\r?\n/);
      for (let i = 0; i < partes.length; i += 1) {
        if (i > 0 && atual.trim()) {
          linhas.push(`${formatarTimestampLrc(tempoLinha)} ${atual.trim()}`);
          atual = '';
          temTempo = false;
        }
        if (partes[i]) {
          if (!temTempo) { tempoLinha = ms; temTempo = true; }
          atual += partes[i];
        }
      }
    } else {
      while (pos < buf.length && buf[pos] !== 0x00) pos += 1;
      const trecho = decodeId3Text(enc, buf.subarray(inicioTxt, pos));
      pos += 1;
      if (pos + 4 > buf.length) break;
      const ms = buf.readUInt32BE(pos);
      pos += 4;
      const partes = trecho.split(/\r?\n/);
      for (let i = 0; i < partes.length; i += 1) {
        if (i > 0 && atual.trim()) {
          linhas.push(`${formatarTimestampLrc(tempoLinha)} ${atual.trim()}`);
          atual = '';
          temTempo = false;
        }
        if (partes[i]) {
          if (!temTempo) { tempoLinha = ms; temTempo = true; }
          atual += partes[i];
        }
      }
    }
  }
  if (atual.trim()) linhas.push(`${formatarTimestampLrc(tempoLinha)} ${atual.trim()}`);
  if (!linhas.length) return null;
  const lrc = linhas.join('\n');
  return { syncedLyrics: lrc, plainLyrics: lrcToPlain(lrc) };
}

export function parseId3v2(buffer, { includeCover = false, includeLyrics = false } = {}) {
  const meta = { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
  if (!buffer || buffer.length < 10) return meta;
  if (buffer[0] !== 0x49 || buffer[1] !== 0x44 || buffer[2] !== 0x33) return meta;

  const verMajor = buffer[3];
  if (verMajor !== 3 && verMajor !== 4) return meta;
  const flags = buffer[5];
  const tagSize = readSyncsafe32(buffer, 6);
  const tagEnd = Math.min(buffer.length, 10 + tagSize);

  const corpo = (flags & 0x80)
    ? desfazerUnsyncId3(buffer.subarray(10, tagEnd))
    : buffer.subarray(10, tagEnd);
  const corpoEnd = corpo.length;

  let offset = 0;
  if (flags & 0x40) {
    if (offset + 4 > corpoEnd) return meta;
    const extSize = verMajor === 4 ? readSyncsafe32(corpo, offset) : corpo.readUInt32BE(offset);
    offset += verMajor === 4 ? extSize : (extSize + 4);
  }

  let framesRead = 0;
  while (offset + 10 <= corpoEnd && framesRead < 256) {
    framesRead += 1;
    if (corpo[offset] === 0x00) break;
    const frameId = corpo.subarray(offset, offset + 4).toString('ascii');
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    let frameSize = verMajor === 4
      ? readSyncsafe32(corpo, offset + 4)
      : corpo.readUInt32BE(offset + 4);
    if (verMajor === 4 && frameSize > 0 && offset + 10 + frameSize > corpoEnd) {
      const rawSize = corpo.readUInt32BE(offset + 4);
      if (rawSize > 0 && offset + 10 + rawSize <= corpoEnd) frameSize = rawSize;
    }
    if (!frameSize || offset + 10 + frameSize > corpoEnd) break;

    const frameStart = offset + 10;
    const frameEnd = frameStart + frameSize;
    offset = frameEnd;

    if (frameId === 'TIT2' || frameId === 'TPE1' || frameId === 'TALB' || frameId === 'TLEN') {
      if (frameSize < 2) continue;
      const enc = corpo[frameStart];
      const text = decodeId3Text(enc, corpo.subarray(frameStart + 1, frameEnd));
      if (frameId === 'TIT2' && !meta.title) meta.title = text;
      else if (frameId === 'TPE1' && !meta.artist) meta.artist = text;
      else if (frameId === 'TALB' && !meta.album) meta.album = text;
      else if (frameId === 'TLEN' && !meta.durationSeconds) {
        const ms = Number.parseInt(text.replace(/[^\d]/g, ''), 10);
        if (Number.isFinite(ms) && ms > 0) meta.durationSeconds = Math.round(ms / 1000);
      }
    } else if (frameId === 'APIC') {
      meta.hasCover = true;
      if (includeCover && !meta.cover) {
        meta.cover = parseApicFrame(corpo.subarray(frameStart, frameEnd));
      }
    } else if (frameId === 'USLT' || frameId === 'SYLT') {
      meta.hasLyrics = true;
      if (includeLyrics) {
        const extraida = frameId === 'SYLT'
          ? parseSyltFrame(corpo.subarray(frameStart, frameEnd))
          : parseUsltFrame(corpo.subarray(frameStart, frameEnd));
        if (extraida && (!meta.lyrics || (!meta.lyrics.syncedLyrics && extraida.syncedLyrics))) {
          meta.lyrics = extraida;
        }
      }
    }
  }
  return meta;
}

function parseVorbisCommentBlock(buf, meta, { includeLyrics = false } = {}) {
  if (!buf || buf.length < 8) return;
  let offset = 0;
  const vendorLen = buf.readUInt32LE(offset);
  offset += 4;
  if (offset + vendorLen + 4 > buf.length) return;
  offset += vendorLen;
  const count = Math.min(256, buf.readUInt32LE(offset));
  offset += 4;
  for (let i = 0; i < count && offset + 4 <= buf.length; i += 1) {
    const len = buf.readUInt32LE(offset);
    offset += 4;
    if (len > buf.length - offset) break;
    const entry = buf.subarray(offset, offset + len).toString('utf8');
    offset += len;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).trim().toUpperCase();
    const val = entry.slice(eq + 1).replace(/\0+/g, '').trim();
    if (!val) continue;
    if (key === 'TITLE' && !meta.title) meta.title = val;
    else if ((key === 'ARTIST' || key === 'ALBUMARTIST') && !meta.artist) meta.artist = val;
    else if (key === 'ALBUM' && !meta.album) meta.album = val;
    else if (key === 'LYRICS' || key === 'UNSYNCEDLYRICS') {
      meta.hasLyrics = true;
      if (includeLyrics && val.length <= MAX_LRC_BYTES) {
        const extraida = classificarTextoLetra(val);
        if (extraida && (!meta.lyrics || (!meta.lyrics.syncedLyrics && extraida.syncedLyrics))) {
          meta.lyrics = extraida;
        }
      }
    }
  }
}

function parseFlacPictureBlock(buf) {
  if (!buf || buf.length < 32) return null;
  let offset = 4; // picture type
  if (offset + 4 > buf.length) return null;
  const mimeLen = buf.readUInt32BE(offset);
  offset += 4;
  if (offset + mimeLen + 4 > buf.length) return null;
  const declaredMime = buf.subarray(offset, offset + mimeLen).toString('ascii');
  offset += mimeLen;
  const descLen = buf.readUInt32BE(offset);
  offset += 4;
  if (offset + descLen + 20 > buf.length) return null;
  offset += descLen + 16; // desc + width/height/depth/colors
  const dataLen = buf.readUInt32BE(offset);
  offset += 4;
  if (!dataLen || dataLen > MAX_COVER_BYTES || offset + dataLen > buf.length) return null;
  const imgBuf = buf.subarray(offset, offset + dataLen);
  const mimeType = sniffImageMime(imgBuf, declaredMime);
  if (!mimeType) return null;
  return { mimeType, buffer: Buffer.from(imgBuf) };
}

export function parseFlacMetadata(buffer, { includeCover = false, includeLyrics = false } = {}) {
  const meta = { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
  if (!buffer || buffer.length < 8) return meta;
  if (buffer.subarray(0, 4).toString('ascii') !== 'fLaC') return meta;

  let offset = 4;
  let blocks = 0;
  while (offset + 4 <= buffer.length && blocks < 64) {
    blocks += 1;
    const header = buffer[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const length = (buffer[offset + 1] << 16) | (buffer[offset + 2] << 8) | buffer[offset + 3];
    offset += 4;
    if (offset + length > buffer.length) break;

    const block = buffer.subarray(offset, offset + length);
    offset += length;

    if (blockType === 0 && block.length >= 18) {
      // STREAMINFO: bytes 10..17 hold sampleRate(20b), channels(3b), bps(5b), totalSamples(36b)
      const sampleRate = ((block[10] << 12) | (block[11] << 4) | (block[12] >>> 4)) >>> 0;
      const totalSamplesHigh = block[13] & 0x0f;
      const totalSamplesLow = block.readUInt32BE(14);
      const totalSamples = totalSamplesHigh * 4294967296 + totalSamplesLow;
      if (sampleRate > 0 && totalSamples > 0) {
        meta.durationSeconds = Math.round(totalSamples / sampleRate);
      }
    } else if (blockType === 4) {
      parseVorbisCommentBlock(block, meta, { includeLyrics });
    } else if (blockType === 6) {
      meta.hasCover = true;
      if (includeCover && !meta.cover) {
        meta.cover = parseFlacPictureBlock(block);
      }
    }
    if (isLast) break;
  }
  return meta;
}

function readMp4AtomHeader(buf, offset, end) {
  if (offset + 8 > end) return null;
  let size = buf.readUInt32BE(offset);
  const type = buf.subarray(offset + 4, offset + 8).toString('latin1');
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > end) return null;
    const hi = buf.readUInt32BE(offset + 8);
    const lo = buf.readUInt32BE(offset + 12);
    size = hi * 4294967296 + lo;
    headerSize = 16;
  } else if (size === 0) {
    size = end - offset;
  }
  if (size < headerSize || offset + size > end) return null;
  return { type, start: offset, dataStart: offset + headerSize, end: offset + size };
}

function parseMp4Ilst(buf, start, end, meta, includeCover, includeLyrics = false) {
  let pos = start;
  let guard = 0;
  while (pos + 8 <= end && guard < 128) {
    guard += 1;
    const atom = readMp4AtomHeader(buf, pos, end);
    if (!atom) break;
    pos = atom.end;

    const isTitle = atom.type === '\xA9nam';
    const isArtist = atom.type === '\xA9ART' || atom.type === 'aART';
    const isAlbum = atom.type === '\xA9alb';
    const isCover = atom.type === 'covr';
    const isLyrics = atom.type === '\xA9lyr';
    if (!isTitle && !isArtist && !isAlbum && !isCover && !isLyrics) continue;

    let childPos = atom.dataStart;
    while (childPos + 8 <= atom.end) {
      const child = readMp4AtomHeader(buf, childPos, atom.end);
      if (!child) break;
      childPos = child.end;
      if (child.type !== 'data' || child.end - child.dataStart < 8) continue;
      const typeIndicator = buf.readUInt32BE(child.dataStart);
      const payload = buf.subarray(child.dataStart + 8, child.end);
      if (isCover) {
        meta.hasCover = true;
        if (includeCover && !meta.cover && payload.length > 0 && payload.length <= MAX_COVER_BYTES) {
          const declared = typeIndicator === 13 ? 'image/jpeg' : (typeIndicator === 14 ? 'image/png' : '');
          const mimeType = sniffImageMime(payload, declared);
          if (mimeType) meta.cover = { mimeType, buffer: Buffer.from(payload) };
        }
      } else if (isLyrics) {
        meta.hasLyrics = true;
        if (includeLyrics && payload.length > 0 && payload.length <= MAX_LRC_BYTES) {
          const extraida = classificarTextoLetra(payload.toString('utf8'));
          if (extraida && !meta.lyrics) meta.lyrics = extraida;
        }
      } else {
        const value = payload.toString('utf8').replace(/\0+/g, '').trim();
        if (!value) continue;
        if (isTitle && !meta.title) meta.title = value;
        else if (atom.type === '\xA9ART') meta.artist = value;
        else if (atom.type === 'aART' && !meta.artist) meta.artist = value;
        else if (isAlbum && !meta.album) meta.album = value;
      }
    }
  }
}

function walkMp4Container(buf, start, end, meta, includeCover, depth = 0, includeLyrics = false) {
  if (depth > 6) return;
  let pos = start;
  let guard = 0;
  while (pos + 8 <= end && guard < 128) {
    guard += 1;
    const atom = readMp4AtomHeader(buf, pos, end);
    if (!atom) break;
    pos = atom.end;

    if (atom.type === 'mvhd') {
      const ver = buf[atom.dataStart];
      if (ver === 0 && atom.dataStart + 20 <= atom.end) {
        const timescale = buf.readUInt32BE(atom.dataStart + 12);
        const duration = buf.readUInt32BE(atom.dataStart + 16);
        if (timescale > 0 && duration > 0) meta.durationSeconds = Math.round(duration / timescale);
      } else if (ver === 1 && atom.dataStart + 32 <= atom.end) {
        const timescale = buf.readUInt32BE(atom.dataStart + 20);
        const hi = buf.readUInt32BE(atom.dataStart + 24);
        const lo = buf.readUInt32BE(atom.dataStart + 28);
        const duration = hi * 4294967296 + lo;
        if (timescale > 0 && duration > 0) meta.durationSeconds = Math.round(duration / timescale);
      }
    } else if (atom.type === 'moov' || atom.type === 'udta') {
      walkMp4Container(buf, atom.dataStart, atom.end, meta, includeCover, depth + 1, includeLyrics);
    } else if (atom.type === 'meta') {
      // FullBox: 4 bytes version + flags before child boxes
      if (atom.dataStart + 4 < atom.end) {
        walkMp4Container(buf, atom.dataStart + 4, atom.end, meta, includeCover, depth + 1, includeLyrics);
      }
    } else if (atom.type === 'ilst') {
      parseMp4Ilst(buf, atom.dataStart, atom.end, meta, includeCover, includeLyrics);
    }
  }
}

export function parseMp4Metadata(buffer, { includeCover = false, includeLyrics = false } = {}) {
  const meta = { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
  if (!buffer || buffer.length < 12) return meta;
  walkMp4Container(buffer, 0, buffer.length, meta, includeCover, 0, includeLyrics);
  return meta;
}

function parseOggComments(buffer, { includeLyrics = false } = {}) {
  const meta = { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
  if (!buffer || buffer.length < 32) return meta;
  const opusIdx = buffer.indexOf(Buffer.from('OpusTags', 'ascii'));
  if (opusIdx >= 0 && opusIdx + 16 <= buffer.length) {
    parseVorbisCommentBlock(buffer.subarray(opusIdx + 8), meta, { includeLyrics });
    return meta;
  }
  const vorbisIdx = buffer.indexOf(Buffer.from('\x03vorbis', 'latin1'));
  if (vorbisIdx >= 0 && vorbisIdx + 15 <= buffer.length) {
    parseVorbisCommentBlock(buffer.subarray(vorbisIdx + 7), meta, { includeLyrics });
  }
  return meta;
}

function parseWavDuration(buffer) {
  if (!buffer || buffer.length < 44) return 0;
  if (buffer.subarray(0, 4).toString('ascii') !== 'RIFF'
    || buffer.subarray(8, 12).toString('ascii') !== 'WAVE') return 0;
  let pos = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (pos + 8 <= buffer.length) {
    const id = buffer.subarray(pos, pos + 4).toString('ascii');
    const size = buffer.readUInt32LE(pos + 4);
    pos += 8;
    if (id === 'fmt ' && pos + 16 <= buffer.length) {
      byteRate = buffer.readUInt32LE(pos + 8);
    } else if (id === 'data') {
      dataSize = size;
      break;
    }
    pos += size + (size % 2);
  }
  return byteRate > 0 && dataSize > 0 ? Math.round(dataSize / byteRate) : 0;
}

export function parseFilenameFallback(filePath) {
  const ext = extname(filePath);
  const stem = basename(filePath, ext).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const folderName = basename(dirname(filePath)).trim();

  // Strip leading track numbers like "01 - ", "01. ", "1) ", "01] "
  const withoutTrackNum = stem.replace(/^\d{1,3}\s*(?:[-–—.]|[)\]])\s+/, '').trim();
  const dashSplit = withoutTrackNum.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const first = dashSplit[0].replace(/^\d{1,3}\s+/, '').trim();
    const rest = dashSplit.slice(1).join(' - ').trim();
    if (first && rest) {
      return { artist: first, title: rest, album: folderName };
    }
  }
  const cleanTitle = withoutTrackNum.replace(/^\d{1,3}\s*[-–—]\s*/, '').trim() || stem || 'Faixa local';
  return { artist: folderName || 'Biblioteca local', title: cleanTitle, album: folderName };
}

async function readMp4MoovBuffer(fh, fileSize) {
  const head = Buffer.alloc(16);
  let pos = 0;
  let atoms = 0;
  while (pos + 8 <= fileSize && atoms < 64) {
    atoms += 1;
    const { bytesRead } = await fh.read(head, 0, Math.min(16, fileSize - pos), pos);
    if (bytesRead < 8) break;
    let size = head.readUInt32BE(0);
    const type = head.subarray(4, 8).toString('latin1');
    let headerSize = 8;
    if (size === 1) {
      if (bytesRead < 16) break;
      const hi = head.readUInt32BE(8);
      const lo = head.readUInt32BE(12);
      size = hi * 4294967296 + lo;
      headerSize = 16;
    } else if (size === 0) {
      size = fileSize - pos;
    }
    if (size < headerSize) break;
    if (type === 'moov') {
      const toRead = Math.min(size, MAX_TAG_READ_BYTES);
      const moovBuf = Buffer.alloc(toRead);
      const res = await fh.read(moovBuf, 0, toRead, pos);
      return moovBuf.subarray(0, res.bytesRead);
    }
    pos += size;
  }
  return null;
}

async function readAudioFileTags(filePath, ext, fileSize, { includeCover = false, includeLyrics = false } = {}) {
  const lowerExt = ext.toLowerCase();
  let fh;
  try {
    fh = await open(filePath, 'r');
    if (lowerExt === '.m4a') {
      const moovBuf = await readMp4MoovBuffer(fh, fileSize);
      return moovBuf ? parseMp4Metadata(moovBuf, { includeCover, includeLyrics }) : { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
    }

    const headLen = Math.min(fileSize, 64 * 1024);
    const headBuf = Buffer.alloc(headLen);
    const { bytesRead } = await fh.read(headBuf, 0, headLen, 0);
    const slice = headBuf.subarray(0, bytesRead);

    if (lowerExt === '.mp3' || (slice.length >= 3 && slice[0] === 0x49 && slice[1] === 0x44 && slice[2] === 0x33)) {
      let fullSlice = slice;
      if (slice.length >= 10 && slice[0] === 0x49 && slice[1] === 0x44 && slice[2] === 0x33) {
        const tagTotal = 10 + readSyncsafe32(slice, 6);
        const cap = Math.min(fileSize, tagTotal, includeCover || includeLyrics ? MAX_COVER_BYTES + 256 * 1024 : MAX_TAG_READ_BYTES);
        if (cap > slice.length) {
          const bigBuf = Buffer.alloc(cap);
          const r2 = await fh.read(bigBuf, 0, cap, 0);
          fullSlice = bigBuf.subarray(0, r2.bytesRead);
        }
      }
      const id3 = parseId3v2(fullSlice, { includeCover, includeLyrics });
      if (!id3.title && !id3.artist && fileSize >= 128) {
        const tail = Buffer.alloc(128);
        const rt = await fh.read(tail, 0, 128, fileSize - 128);
        if (rt.bytesRead === 128 && tail.subarray(0, 3).toString('ascii') === 'TAG') {
          id3.title = tail.subarray(3, 33).toString('latin1').replace(/\0+/g, '').trim();
          id3.artist = tail.subarray(33, 63).toString('latin1').replace(/\0+/g, '').trim();
          id3.album = tail.subarray(63, 93).toString('latin1').replace(/\0+/g, '').trim();
        }
      }
      return { ...id3, durationSeconds: id3.durationSeconds || 0 };
    }

    if (lowerExt === '.flac') {
      const cap = Math.min(fileSize, includeCover || includeLyrics ? MAX_COVER_BYTES + 256 * 1024 : 512 * 1024);
      let fullSlice = slice;
      if (cap > slice.length) {
        const bigBuf = Buffer.alloc(cap);
        const r2 = await fh.read(bigBuf, 0, cap, 0);
        fullSlice = bigBuf.subarray(0, r2.bytesRead);
      }
      return parseFlacMetadata(fullSlice, { includeCover, includeLyrics });
    }

    if (lowerExt === '.ogg' || lowerExt === '.opus') {
      return parseOggComments(slice, { includeLyrics });
    }

    if (lowerExt === '.wav') {
      return { title: '', artist: '', album: '', durationSeconds: parseWavDuration(slice), hasCover: false, cover: null, hasLyrics: false, lyrics: null };
    }

    return { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
  } catch {
    return { title: '', artist: '', album: '', durationSeconds: 0, hasCover: false, cover: null, hasLyrics: false, lyrics: null };
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

export function parseByteRange(rangeHeader, totalSize) {
  if (!Number.isSafeInteger(totalSize) || totalSize < 0) return null;
  const raw = String(rangeHeader ?? '').trim();
  if (!raw) return { partial: false, start: 0, end: Math.max(0, totalSize - 1), total: totalSize };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(raw);
  if (!match || (!match[1] && !match[2])) return null;
  if (totalSize === 0) return null;

  let start;
  let end;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(match[1]);
    if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) return null;
    if (match[2] === '') {
      end = totalSize - 1;
    } else {
      end = Number(match[2]);
      if (!Number.isSafeInteger(end) || end < start) return null;
      end = Math.min(end, totalSize - 1);
    }
  }
  return { partial: true, start, end, total: totalSize };
}

function lrcToPlain(rawLrc) {
  return String(rawLrc ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, '').trim())
    .filter(Boolean)
    .join('\n');
}

export function createLocalLibrary({ dataDir = '', env = process.env } = {}) {
  let memoryFolders = null;
  let tracksIndex = [];
  const trackMap = new Map(); // opaqueId -> { realPath, rootRealPath, ext, mimeType, lrcRealPath, track }
  const coverCache = new Map(); // opaqueId -> { mimeType, buffer }
  let hasScanned = false;
  let scanInFlight = null;

  function resolveDataDir() {
    const explicit = typeof dataDir === 'string' ? dataDir.trim() : '';
    if (explicit) return explicit;
    return String(env?.ROQUETIFY_DATA_DIR ?? '').trim();
  }

  function foldersFilePath() {
    const dir = resolveDataDir();
    return dir ? join(dir, FOLDERS_FILENAME) : '';
  }

  function readFoldersFromStore() {
    const file = foldersFilePath();
    if (!file) return Array.isArray(memoryFolders) ? [...memoryFolders] : [];
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      const raw = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.folders) ? parsed.folders : parsed?.pastas);
      if (!Array.isArray(raw)) return [];
      const seen = new Set();
      const out = [];
      for (const item of raw) {
        if (typeof item !== 'string' || !item.trim()) continue;
        const abs = resolve(item.trim());
        const key = normalizePathKey(abs);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(abs);
        if (out.length >= MAX_FOLDERS) break;
      }
      return out;
    } catch {
      return Array.isArray(memoryFolders) ? [...memoryFolders] : [];
    }
  }

  function writeFoldersToStore(folders) {
    memoryFolders = [...folders];
    const dir = resolveDataDir();
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const file = join(dir, FOLDERS_FILENAME);
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify({ version: 1, folders, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
    renameSync(tmp, file);
  }

  function getFolders() {
    return readFoldersFromStore();
  }

  async function validateDirectoryPath(rawPath) {
    if (typeof rawPath !== 'string') throw fail('Caminho de pasta inválido.');
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.length > 512 || /[\0\r\n]/.test(trimmed)) {
      throw fail('Caminho de pasta inválido.');
    }
    const abs = resolve(trimmed);
    let info;
    try {
      info = await stat(abs);
    } catch {
      throw fail(`Pasta não encontrada ou inacessível: ${basename(abs) || abs}`, 400, 'FOLDER_NOT_FOUND');
    }
    if (!info.isDirectory()) {
      throw fail(`O caminho informado não é uma pasta: ${basename(abs) || abs}`, 400, 'NOT_A_DIRECTORY');
    }
    try {
      return await realpath(abs);
    } catch {
      return abs;
    }
  }

  async function saveFolders(rawList, { merge = false } = {}) {
    if (!Array.isArray(rawList)) throw fail('Envie uma lista válida de pastas.');
    if (rawList.length > MAX_FOLDERS) throw fail(`Limite máximo de ${MAX_FOLDERS} pastas autorizadas.`);
    const existing = merge ? readFoldersFromStore() : [];
    const seen = new Set(existing.map(normalizePathKey));
    const result = [...existing];
    for (const item of rawList) {
      const realDir = await validateDirectoryPath(item);
      const key = normalizePathKey(realDir);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(realDir);
      if (result.length >= MAX_FOLDERS) break;
    }
    writeFoldersToStore(result);
    coverCache.clear();
    const tracks = await rescan();
    return { folders: result, tracksCount: tracks.length };
  }

  async function removeFolder(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw fail('Informe o caminho da pasta para remover.');
    }
    const targetKey = normalizePathKey(rawPath.trim());
    let realKey = targetKey;
    try {
      realKey = normalizePathKey(await realpath(resolve(rawPath.trim())));
    } catch {
      // Folder may already have been deleted on disk; still allow removing from list.
    }
    const current = readFoldersFromStore();
    const filtered = current.filter((dir) => {
      const k = normalizePathKey(dir);
      return k !== targetKey && k !== realKey;
    });
    writeFoldersToStore(filtered);
    coverCache.clear();
    const tracks = await rescan();
    return { folders: filtered, tracksCount: tracks.length };
  }

  async function scanDirectoryTree(dirPath, rootRealPath, depth, acc, seenIds) {
    if (depth > MAX_DEPTH || acc.length >= MAX_TRACKS) return;
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    // Build case-insensitive sibling .lrc lookup in this directory
    const lrcByStem = new Map();
    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (extname(entry.name).toLowerCase() === '.lrc') {
        const stem = basename(entry.name, extname(entry.name)).toLowerCase();
        lrcByStem.set(stem, join(dirPath, entry.name));
      }
    }

    const subdirs = [];
    for (const entry of entries) {
      if (acc.length >= MAX_TRACKS) break;
      const fullPath = join(dirPath, entry.name);
      if (entry.isDirectory()) {
        subdirs.push(fullPath);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      const ext = extname(entry.name).toLowerCase();
      const mimeType = AUDIO_MIME_BY_EXT.get(ext);
      if (!mimeType) continue;

      let realFile;
      let fileStat;
      try {
        realFile = await realpath(fullPath);
        if (!isPathContained(realFile, rootRealPath)) continue;
        fileStat = await stat(realFile);
        if (!fileStat.isFile() || fileStat.size <= 0) continue;
      } catch {
        continue;
      }

      const id = opaqueTrackId(realFile);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const fallback = parseFilenameFallback(realFile);
      const tags = await readAudioFileTags(realFile, ext, fileStat.size, { includeCover: false });

      const stem = basename(entry.name, ext).toLowerCase();
      let lrcRealPath = '';
      const candidateLrc = lrcByStem.get(stem);
      if (candidateLrc) {
        try {
          const resolvedLrc = await realpath(candidateLrc);
          if (isPathContained(resolvedLrc, rootRealPath)) {
            const lrcStat = await stat(resolvedLrc);
            if (lrcStat.isFile() && lrcStat.size > 0 && lrcStat.size <= MAX_LRC_BYTES) {
              lrcRealPath = resolvedLrc;
            }
          }
        } catch {
          lrcRealPath = '';
        }
      }

      const title = tags.title || fallback.title;
      const artist = tags.artist || fallback.artist;
      const album = tags.album || fallback.album;
      const hasCover = Boolean(tags.hasCover);
      const hasEmbeddedLyrics = Boolean(tags.hasLyrics);
      const hasLrc = Boolean(lrcRealPath || hasEmbeddedLyrics);

      const track = {
        id: `local:${id}`,
        localId: id,
        type: 'tracks',
        name: title,
        creator: artist,
        album,
        durationSeconds: Number.isFinite(tags.durationSeconds) && tags.durationSeconds > 0 ? tags.durationSeconds : 0,
        format: ext.slice(1),
        sizeBytes: fileStat.size,
        folderName: basename(rootRealPath),
        source: 'local',
        catalogSource: 'local',
        sourceLabel: 'Biblioteca local',
        streamUrl: `/api/local-library/stream?id=${id}`,
        artworkUrl: hasCover ? `/api/local-library/cover?id=${id}` : '',
        hasCover,
        hasLrc,
        lrcUrl: hasLrc ? `/api/local-library/lrc?id=${id}` : '',
        playbackType: 'audio',
        playbackSource: 'local',
        fullOnly: true,
      };

      acc.push({
        id,
        realPath: realFile,
        rootRealPath,
        ext,
        mimeType,
        lrcRealPath,
        hasEmbeddedLyrics,
        track,
      });
    }

    for (const sub of subdirs) {
      if (acc.length >= MAX_TRACKS) break;
      try {
        const subReal = await realpath(sub);
        if (!isPathContained(subReal, rootRealPath)) continue;
        await scanDirectoryTree(subReal, rootRealPath, depth + 1, acc, seenIds);
      } catch {
        continue;
      }
    }
  }

  async function rescan() {
    if (scanInFlight) return scanInFlight;
    scanInFlight = (async () => {
      const folders = readFoldersFromStore();
      const collected = [];
      const seenIds = new Set();
      for (const dir of folders) {
        if (collected.length >= MAX_TRACKS) break;
        let rootReal;
        try {
          rootReal = await realpath(dir);
          const s = await stat(rootReal);
          if (!s.isDirectory()) continue;
        } catch {
          continue;
        }
        await scanDirectoryTree(rootReal, rootReal, 0, collected, seenIds);
      }

      collected.sort((a, b) => {
        const artistCmp = a.track.creator.localeCompare(b.track.creator, 'pt-BR', { sensitivity: 'base' });
        if (artistCmp !== 0) return artistCmp;
        return a.track.name.localeCompare(b.track.name, 'pt-BR', { sensitivity: 'base' });
      });

      trackMap.clear();
      for (const entry of collected) {
        trackMap.set(entry.id, entry);
      }
      tracksIndex = collected.map((entry) => entry.track);
      hasScanned = true;
      return tracksIndex;
    })().finally(() => {
      scanInFlight = null;
    });
    return scanInFlight;
  }

  async function listTracks() {
    if (!hasScanned) await rescan();
    return {
      tracks: tracksIndex,
      folders: readFoldersFromStore(),
      total: tracksIndex.length,
    };
  }

  async function verifyEntryContained(rawId) {
    const id = sanitizeTrackIdParam(rawId);
    if (!id) throw fail('Identificador de faixa local inválido.', 400, 'INVALID_LOCAL_ID');
    if (!hasScanned) await rescan();
    const entry = trackMap.get(id);
    if (!entry) throw fail('Faixa local não encontrada.', 404, 'LOCAL_TRACK_NOT_FOUND');

    const currentFolders = readFoldersFromStore();
    let allowed = false;
    for (const dir of currentFolders) {
      try {
        const realDir = await realpath(dir);
        if (isPathContained(entry.realPath, realDir)) {
          allowed = true;
          break;
        }
      } catch {
        continue;
      }
    }
    if (!allowed) throw fail('Acesso fora das pastas autorizadas.', 403, 'PATH_OUTSIDE_AUTHORIZED');
    return entry;
  }

  async function openStreamDescriptor(rawId, rangeHeader = '') {
    const entry = await verifyEntryContained(rawId);
    let fileStat;
    try {
      fileStat = await stat(entry.realPath);
      if (!fileStat.isFile()) throw new Error('not a file');
    } catch {
      throw fail('Arquivo local indisponível no disco.', 404, 'LOCAL_FILE_MISSING');
    }

    const range = parseByteRange(rangeHeader, fileStat.size);
    if (!range) {
      throw Object.assign(fail('Intervalo de bytes inválido.', 416, 'RANGE_NOT_SATISFIABLE'), {
        totalSize: fileStat.size,
      });
    }

    const stream = range.partial
      ? createReadStream(entry.realPath, { start: range.start, end: range.end })
      : createReadStream(entry.realPath);

    return {
      stream,
      mimeType: entry.mimeType,
      range,
      size: fileStat.size,
    };
  }

  async function getCover(rawId) {
    const entry = await verifyEntryContained(rawId);
    if (coverCache.has(entry.id)) {
      const hit = coverCache.get(entry.id);
      coverCache.delete(entry.id);
      coverCache.set(entry.id, hit);
      return hit;
    }
    let fileStat;
    try {
      fileStat = await stat(entry.realPath);
    } catch {
      return null;
    }
    const tags = await readAudioFileTags(entry.realPath, entry.ext, fileStat.size, { includeCover: true });
    const cover = tags.cover ?? null;
    const coverBytes = cover?.buffer?.length ?? 0;
    const maxSingleCacheBytes = 2 * 1024 * 1024;
    const maxTotalCacheBytes = 16 * 1024 * 1024;
    if (coverBytes <= maxSingleCacheBytes) {
      let totalBytes = 0;
      for (const cached of coverCache.values()) totalBytes += cached?.buffer?.length ?? 0;
      while (coverCache.size >= COVER_CACHE_MAX || (coverCache.size > 0 && totalBytes + coverBytes > maxTotalCacheBytes)) {
        const oldestKey = coverCache.keys().next().value;
        if (oldestKey === undefined) break;
        const oldestVal = coverCache.get(oldestKey);
        totalBytes -= oldestVal?.buffer?.length ?? 0;
        coverCache.delete(oldestKey);
      }
      coverCache.set(entry.id, cover);
    }
    return cover;
  }

  async function getLrc(rawId) {
    const entry = await verifyEntryContained(rawId);
    if (entry.lrcRealPath) {
      const currentFolders = readFoldersFromStore();
      let allowed = false;
      for (const dir of currentFolders) {
        try {
          const realDir = await realpath(dir);
          if (isPathContained(entry.lrcRealPath, realDir)) {
            allowed = true;
            break;
          }
        } catch {
          continue;
        }
      }
      if (!allowed) throw fail('Acesso fora das pastas autorizadas.', 403, 'PATH_OUTSIDE_AUTHORIZED');
      try {
        const s = await stat(entry.lrcRealPath);
        if (s.isFile() && s.size <= MAX_LRC_BYTES) {
          const text = await readFile(entry.lrcRealPath, 'utf8');
          const clean = text.replace(/^\uFEFF/, '').trim();
          if (clean) {
            return {
              id: `local:${entry.id}`,
              syncedLyrics: clean,
              plainLyrics: lrcToPlain(clean),
              source: 'local-lrc',
            };
          }
        }
      } catch {
        // segue para tag embutida se houver
      }
    }
    if (entry.hasEmbeddedLyrics) {
      try {
        const fileStat = await stat(entry.realPath);
        const tags = await readAudioFileTags(entry.realPath, entry.ext, fileStat.size, { includeCover: false, includeLyrics: true });
        if (tags?.lyrics && (tags.lyrics.syncedLyrics || tags.lyrics.plainLyrics)) {
          return {
            id: `local:${entry.id}`,
            syncedLyrics: tags.lyrics.syncedLyrics || '',
            plainLyrics: tags.lyrics.plainLyrics || '',
            source: 'embedded-tag',
          };
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  return {
    getFolders,
    saveFolders,
    removeFolder,
    rescan,
    listTracks,
    openStreamDescriptor,
    getCover,
    getLrc,
  };
}
