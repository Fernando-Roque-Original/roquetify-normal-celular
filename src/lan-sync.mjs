import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

const MAX_TTL_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_FAILED_PIN_ATTEMPTS = 12;
const PULL_TIMEOUT_MS = 10_000;

const SENSITIVE_KEY_RE = /^(?:accessToken|refreshToken|clientSecret|apiKey|authorization|cookie|sessionKey|token|password|secret)$/i;

const fail = (message, httpStatus = 400, code = 'LAN_SYNC_ERROR') =>
  Object.assign(new Error(message), { httpStatus, code });

// ============================================================================
// QR CODE SVG GENERATOR (ISO/IEC 18004, Versions 1-6, Byte Mode, EC Level L)
// ============================================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(dataBytes, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < dataBytes.length; i += 1) {
    const factor = dataBytes[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

const QR_VERSIONS_L = [
  null,
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
];

const MASK_FNS = [
  (r, c) => ((r + c) & 1) === 0,
  (r) => (r & 1) === 0,
  (_r, c) => (c % 3) === 0,
  (r, c) => ((r + c) % 3) === 0,
  (r, c) => ((Math.floor(r / 2) + Math.floor(c / 3)) & 1) === 0,
  (r, c) => (((r * c) & 1) + ((r * c) % 3)) === 0,
  (r, c) => ((((r * c) & 1) + ((r * c) % 3)) & 1) === 0,
  (r, c) => ((((r + c) & 1) + ((r * c) % 3)) & 1) === 0,
];

function formatInfoBitsL(maskIndex) {
  const data = (0b01 << 3) | (maskIndex & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function encodeQrCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  // Mode 0100 (Byte), 8-bit length (for versions 1-9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

  const capacityBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < termLen; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    data[byteIdx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let padPos = 0;
  while (byteIdx < spec.dataCodewords) {
    data[byteIdx++] = padBytes[padPos & 1];
    padPos += 1;
  }

  // Split into blocks, compute RS EC per block, interleave
  const blockSize = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = data.subarray(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const totalLen = spec.dataCodewords + spec.blocks * spec.ecPerBlock;
  const interleaved = new Uint8Array(totalLen);
  let out = 0;
  for (let i = 0; i < blockSize; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) interleaved[out++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) interleaved[out++] = ecBlocks[b][i];
  }
  return interleaved;
}

function buildQrTemplate(spec) {
  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Uint8Array(n));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  const setFn = (r, c, dark) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark ? 1 : 0;
    reserved[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6
          || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFn(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    const dark = (i & 1) === 0;
    if (!reserved[6][i]) setFn(6, i, dark);
    if (!reserved[i][6]) setFn(i, 6, dark);
  }

  // Alignment patterns (versions 2-6)
  for (const rCenter of spec.align) {
    for (const cCenter of spec.align) {
      if (reserved[rCenter][cCenter]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(rCenter + dr, cCenter + dc, dist !== 1);
        }
      }
    }
  }

  // Dark module
  setFn(4 * spec.version + 9, 8, true);

  // Reserve format info slots
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][n - 1 - i] = 1;
    if (i < 7) reserved[n - 1 - i][8] = 1;
  }

  return { modules, reserved };
}

function writeFormatInfo(modules, n, formatBits) {
  const bit = (idx) => (formatBits >>> idx) & 1;
  // Top-left copy
  const tlCols = [0, 1, 2, 3, 4, 5, 7, 8];
  for (let i = 0; i < tlCols.length; i += 1) modules[8][tlCols[i]] = bit(14 - i);
  const tlRows = [7, 5, 4, 3, 2, 1, 0];
  for (let i = 0; i < tlRows.length; i += 1) modules[tlRows[i]][8] = bit(6 - i);
  // Bottom-left & top-right copy
  for (let i = 0; i < 7; i += 1) modules[n - 1 - i][8] = bit(14 - i);
  for (let i = 0; i < 8; i += 1) modules[8][n - 8 + i] = bit(7 - i);
}

function scoreQrPenalty(modules, n) {
  let penalty = 0;
  // Rule 1: adjacent modules in row/col of same color
  for (let r = 0; r < n; r += 1) {
    let runRow = 1;
    let runCol = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === modules[r][c - 1]) runRow += 1;
      else {
        if (runRow >= 5) penalty += 3 + (runRow - 5);
        runRow = 1;
      }
      if (modules[c][r] === modules[c - 1][r]) runCol += 1;
      else {
        if (runCol >= 5) penalty += 3 + (runCol - 5);
        runCol = 1;
      }
    }
    if (runRow >= 5) penalty += 3 + (runRow - 5);
    if (runCol >= 5) penalty += 3 + (runCol - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }
  // Rule 4: dark/light ratio
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) dark += modules[r][c];
  }
  const pct = (dark * 100) / (n * n);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

export function gerarMatrizQr(text) {
  const bytes = Buffer.from(String(text ?? ''), 'utf8');
  if (!bytes.length) throw fail('Texto vazio para geração de QR Code.');
  let spec = null;
  for (let v = 1; v < QR_VERSIONS_L.length; v += 1) {
    // Byte mode overhead: 4 bits mode + 8 bits length = 12 bits -> 2 bytes
    if (bytes.length <= QR_VERSIONS_L[v].dataCodewords - 2) {
      spec = QR_VERSIONS_L[v];
      break;
    }
  }
  if (!spec) throw fail('Payload grande demais para QR Code v1-v6 (máximo 134 bytes).');

  const codewords = encodeQrCodewords(bytes, spec);
  const { modules: baseModules, reserved } = buildQrTemplate(spec);
  const n = spec.size;

  // Place raw unmasked data bits in zigzag
  const dataGrid = Array.from({ length: n }, (_, r) => Uint8Array.from(baseModules[r]));
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let rightCol = n - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < n; step += 1) {
      const r = upward ? (n - 1 - step) : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = rightCol - dc;
        if (reserved[r][c]) continue;
        let bitVal = 0;
        if (bitIdx < totalBits) {
          bitVal = (codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        dataGrid[r][c] = bitVal;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and choose lowest penalty
  let bestModules = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m += 1) {
    const maskFn = MASK_FNS[m];
    const candidate = Array.from({ length: n }, (_, r) => {
      const row = Uint8Array.from(dataGrid[r]);
      for (let c = 0; c < n; c += 1) {
        if (!reserved[r][c] && maskFn(r, c)) row[c] ^= 1;
      }
      return row;
    });
    writeFormatInfo(candidate, n, formatInfoBitsL(m));
    const score = scoreQrPenalty(candidate, n);
    if (score < bestScore) {
      bestScore = score;
      bestModules = candidate;
    }
  }

  return { version: spec.version, size: n, modules: bestModules };
}

export function gerarQrSvg(text, { margin = 4, darkColor = '#000000', lightColor = '#ffffff' } = {}) {
  const { size, modules } = gerarMatrizQr(text);
  const quiet = Math.max(0, Math.min(8, Math.floor(Number(margin) || 0)));
  const viewSize = size + quiet * 2;
  const segments = [];
  for (let r = 0; r < size; r += 1) {
    let c = 0;
    while (c < size) {
      if (!modules[r][c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < size && modules[r][c]) c += 1;
      const run = c - start;
      segments.push(`M${start + quiet},${r + quiet}h${run}v1h-${run}z`);
    }
  }
  const safeDark = /^#[0-9a-fA-F]{3,8}$/.test(darkColor) ? darkColor : '#000000';
  const safeLight = /^#[0-9a-fA-F]{3,8}$/.test(lightColor) ? lightColor : '#ffffff';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code de sincronização"><rect width="${viewSize}" height="${viewSize}" fill="${safeLight}"/><path fill="${safeDark}" d="${segments.join('')}"/></svg>`;
}

// ============================================================================
// RFC 1918 PRIVATE IP VALIDATION & LAN DISCOVERY
// ============================================================================

export function ehIpPrivadoRfc1918(hostname) {
  const raw = String(hostname ?? '').trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw);
  if (!m) return false;
  const octets = m.slice(1).map(Number);
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return false;
  const [a, b, c, d] = octets;
  if (a === 127 && b === 0 && c === 0 && d === 1) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function validarUrlLanPrivada(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw fail('Informe o endereço LAN do outro dispositivo (ex.: http://192.168.x.x:PORTA).');
  }
  const trimmed = rawUrl.trim();
  const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    throw fail('Endereço LAN inválido.');
  }
  if (parsed.protocol !== 'http:' || parsed.username || parsed.password) {
    throw fail('Use apenas HTTP na rede privada local (sem credenciais na URL).');
  }
  if (!ehIpPrivadoRfc1918(parsed.hostname)) {
    throw fail('Endereço fora da rede privada local (permitido apenas 192.168.*, 10.*, 172.16-31.* ou 127.0.0.1).', 403, 'NON_PRIVATE_IP');
  }
  const port = Number(parsed.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw fail('Informe uma porta válida (1-65535) no endereço LAN.');
  }
  const pinFromUrl = parsed.searchParams.get('pin') ?? '';
  const tokenFromUrl = parsed.searchParams.get('token') ?? parsed.searchParams.get('t') ?? '';
  return {
    origin: `http://${parsed.hostname}:${port}`,
    hostname: parsed.hostname,
    port,
    pinFromUrl,
    tokenFromUrl,
  };
}

export function detectarIpLanPrivado() {
  const ifaces = networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (!info || info.internal) continue;
      const family = typeof info.family === 'string' ? info.family : String(info.family);
      if (family !== 'IPv4' && family !== '4') continue;
      if (!ehIpPrivadoRfc1918(info.address)) continue;
      let priority = 3;
      if (info.address.startsWith('192.168.')) priority = 1;
      else if (info.address.startsWith('10.')) priority = 2;
      if (/vEthernet|WSL|Docker|VirtualBox|VMware|Tailscale/i.test(name)) priority += 10;
      candidates.push({ address: info.address, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? '127.0.0.1';
}

// ============================================================================
// NON-DESTRUCTIVE UNION MERGE (`mesclarBibliotecas`)
// ============================================================================

function stripSensitiveDeep(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => stripSensitiveDeep(item, depth + 1));
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k)) continue;
    out[k] = stripSensitiveDeep(v, depth + 1);
  }
  return out;
}

function trackKey(track) {
  if (!track || typeof track !== 'object') return '';
  if (typeof track.entryId === 'string' && track.entryId.trim()) return `e:${track.entryId.trim()}`;
  if (typeof track.id === 'string' && track.id.trim()) return `i:${track.id.trim()}`;
  if (typeof track.name === 'string' && track.name.trim()) {
    return `n:${track.name.trim().toLowerCase()}|${String(track.creator ?? '').trim().toLowerCase()}`;
  }
  return '';
}

function mergeTrackLists(localTracks, remoteTracks) {
  const result = [];
  const seen = new Set();
  for (const list of [localTracks, remoteTracks]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const key = trackKey(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(stripSensitiveDeep(item));
    }
  }
  return result;
}

function mergePlaylists(localPlaylists, remotePlaylists) {
  const byKey = new Map();
  const order = [];
  const playlistKey = (pl) => {
    if (!pl || typeof pl !== 'object') return '';
    if (typeof pl.id === 'string' && pl.id.trim()) return `id:${pl.id.trim()}`;
    const name = String(pl.nome ?? pl.name ?? '').trim().toLowerCase();
    return name ? `name:${name}` : '';
  };

  for (const pl of Array.isArray(localPlaylists) ? localPlaylists : []) {
    const key = playlistKey(pl);
    if (!key) continue;
    const clean = stripSensitiveDeep(pl);
    byKey.set(key, clean);
    order.push(key);
  }

  for (const pl of Array.isArray(remotePlaylists) ? remotePlaylists : []) {
    const key = playlistKey(pl);
    if (!key) continue;
    const clean = stripSensitiveDeep(pl);
    if (!byKey.has(key)) {
      byKey.set(key, clean);
      order.push(key);
      continue;
    }
    const existing = byKey.get(key);
    const localHasFaixas = Array.isArray(existing.faixas);
    const localTracks = Array.isArray(existing.faixas) ? existing.faixas : (Array.isArray(existing.tracks) ? existing.tracks : []);
    const remoteTracks = Array.isArray(clean.faixas) ? clean.faixas : (Array.isArray(clean.tracks) ? clean.tracks : []);
    const mergedTracks = mergeTrackLists(localTracks, remoteTracks);
    const localUpdated = Number(existing.updatedAt ?? existing.atualizadoEm ?? 0) || 0;
    const remoteUpdated = Number(clean.updatedAt ?? clean.atualizadoEm ?? 0) || 0;
    const base = remoteUpdated > localUpdated ? { ...existing, ...clean } : { ...clean, ...existing };
    if (localHasFaixas || Array.isArray(clean.faixas)) {
      base.faixas = mergedTracks;
      if (Object.hasOwn(base, 'tracks')) base.tracks = mergedTracks;
    } else {
      base.tracks = mergedTracks;
    }
    byKey.set(key, base);
  }

  return order.map((key) => byKey.get(key));
}

function mergeFolders(localFolders, remoteFolders) {
  const byId = new Map();
  const order = [];
  const folderKey = (f) => {
    if (!f || typeof f !== 'object') return '';
    if (typeof f.id === 'string' && f.id.trim()) return `id:${f.id.trim()}`;
    const name = String(f.nome ?? f.name ?? '').trim().toLowerCase();
    return name ? `name:${name}` : '';
  };

  for (const list of [localFolders, remoteFolders]) {
    if (!Array.isArray(list)) continue;
    for (const folder of list) {
      const key = folderKey(folder);
      if (!key) continue;
      const clean = stripSensitiveDeep(folder);
      if (!byId.has(key)) {
        byId.set(key, clean);
        order.push(key);
      } else {
        const existing = byId.get(key);
        const idsA = Array.isArray(existing.playlistIds) ? existing.playlistIds : [];
        const idsB = Array.isArray(clean.playlistIds) ? clean.playlistIds : [];
        const mergedIds = [...new Set([...idsA, ...idsB].filter((id) => typeof id === 'string' && id.trim()))];
        byId.set(key, { ...existing, ...clean, playlistIds: mergedIds });
      }
    }
  }
  return order.map((k) => byId.get(k));
}

function mergeHistory(localHistory, remoteHistory) {
  const byId = new Map();
  for (const list of [localHistory, remoteHistory]) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const key = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : trackKey(entry);
      if (!key) continue;
      const clean = stripSensitiveDeep(entry);
      const ts = Number(clean.playedAt ?? clean.timestamp ?? 0) || 0;
      const prev = byId.get(key);
      const prevTs = Number(prev?.playedAt ?? prev?.timestamp ?? 0) || 0;
      if (!prev || ts >= prevTs) byId.set(key, clean);
    }
  }
  return [...byId.values()]
    .sort((a, b) => (Number(b.playedAt ?? b.timestamp ?? 0) || 0) - (Number(a.playedAt ?? a.timestamp ?? 0) || 0))
    .slice(0, 200);
}

function mergeBlocked(localBlocked, remoteBlocked) {
  const seen = new Set();
  const result = [];
  for (const list of [localBlocked, remoteBlocked]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === 'string' && item.trim()) {
        const k = `s:${item.trim()}`;
        if (!seen.has(k)) { seen.add(k); result.push(item.trim()); }
      } else if (item && typeof item === 'object') {
        const k = trackKey(item);
        if (k && !seen.has(k)) { seen.add(k); result.push(stripSensitiveDeep(item)); }
      }
    }
  }
  return result;
}

function mergePlainObject(localObj, remoteObj) {
  const a = localObj && typeof localObj === 'object' && !Array.isArray(localObj) ? stripSensitiveDeep(localObj) : {};
  const b = remoteObj && typeof remoteObj === 'object' && !Array.isArray(remoteObj) ? stripSensitiveDeep(remoteObj) : {};
  const merged = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    if (!Object.hasOwn(merged, k)) {
      merged[k] = v;
    } else if (v && typeof v === 'object' && merged[k] && typeof merged[k] === 'object') {
      const tsA = Number(merged[k].updatedAt ?? merged[k].chosenAt ?? 0) || 0;
      const tsB = Number(v.updatedAt ?? v.chosenAt ?? 0) || 0;
      if (tsB >= tsA) merged[k] = { ...merged[k], ...v };
    } else {
      merged[k] = v;
    }
  }
  return merged;
}

export function normalizeSnapshot(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    playlists: Array.isArray(src.playlists) ? stripSensitiveDeep(src.playlists) : [],
    favorites: Array.isArray(src.favorites) ? stripSensitiveDeep(src.favorites) : [],
    folders: Array.isArray(src.folders) ? stripSensitiveDeep(src.folders) : [],
    history: Array.isArray(src.history) ? stripSensitiveDeep(src.history) : [],
    blocked: Array.isArray(src.blocked) ? stripSensitiveDeep(src.blocked) : [],
    appearance: src.appearance && typeof src.appearance === 'object' && !Array.isArray(src.appearance)
      ? stripSensitiveDeep(src.appearance)
      : {},
    recordingChoices: src.recordingChoices && typeof src.recordingChoices === 'object' && !Array.isArray(src.recordingChoices)
      ? stripSensitiveDeep(src.recordingChoices)
      : {},
  };
}

export function mesclarBibliotecas(local, remoto) {
  const a = normalizeSnapshot(local);
  const b = normalizeSnapshot(remoto);
  return {
    playlists: mergePlaylists(a.playlists, b.playlists),
    favorites: mergeTrackLists(a.favorites, b.favorites),
    folders: mergeFolders(a.folders, b.folders),
    history: mergeHistory(a.history, b.history),
    blocked: mergeBlocked(a.blocked, b.blocked),
    appearance: mergePlainObject(a.appearance, b.appearance),
    recordingChoices: mergePlainObject(a.recordingChoices, b.recordingChoices),
  };
}

// ============================================================================
// ON-DEMAND LAN HTTP SYNC SERVER + PULL CLIENT
// ============================================================================

function safeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function codificarTextoSeguro(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderizarPaginaHtmlPareamento({ url = '', syncUrl = '', pin = '', remainingSeconds = 0 } = {}) {
  const safeUrl = codificarTextoSeguro(url);
  const safeSyncUrl = codificarTextoSeguro(syncUrl || url);
  const safePin = codificarTextoSeguro(pin);
  const mins = Math.max(1, Math.ceil((Number(remainingSeconds) || 0) / 60));
  const jsSyncUrl = JSON.stringify(String(syncUrl || url || '')).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Roquetify — Pareamento Wi-Fi</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 20px; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: radial-gradient(circle at top, #182235 0%, #0b0c16 60%); color: #f3f5fa; }
    .card { width: min(460px, 100%); background: #141628; border: 1px solid #2b3050; border-radius: 18px; padding: 24px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45); }
    h1 { margin: 0 0 8px; font-size: 1.3rem; }
    p { margin: 0 0 14px; color: #b5bdd6; font-size: 0.94rem; line-height: 1.5; }
    .pin { font-size: 2rem; font-weight: 800; letter-spacing: 0.22em; text-align: center; padding: 14px; margin: 12px 0; border-radius: 12px; background: #0d1020; border: 1px solid #30375e; color: #38bdf8; }
    .addr { word-break: break-all; font-family: ui-monospace, Consolas, monospace; font-size: 0.85rem; padding: 10px 12px; border-radius: 10px; background: #0d1020; border: 1px solid #282d4a; color: #dbeafe; margin-bottom: 14px; }
    button { width: 100%; border: 0; border-radius: 999px; padding: 13px 18px; font-weight: 700; font-size: 0.96rem; cursor: pointer; background: linear-gradient(135deg, #8b5cf6, #22d3ee); color: #090b16; }
    .status { margin-top: 10px; text-align: center; font-size: 0.86rem; color: #67e8f9; min-height: 1.2em; }
    ol { margin: 14px 0 0; padding-left: 20px; color: #b5bdd6; font-size: 0.88rem; line-height: 1.55; }
  </style>
</head>
<body>
  <main class="card">
    <h1>Roquetify — Pareamento Wi-Fi</h1>
    <p>Sessão ativa por ~${mins} min na rede local. Copie o código abaixo e cole dentro do app Roquetify para mesclar PC e Celular.</p>
    <div class="pin" aria-label="PIN de 6 dígitos">${safePin}</div>
    <div class="addr"><strong>Endereço:</strong> ${safeUrl}<br /><strong>Link completo:</strong> ${safeSyncUrl}</div>
    <button id="copy-btn" type="button">Copiar código para colar no Roquetify</button>
    <div id="status" class="status" role="status"></div>
    <ol>
      <li>Abra o app <strong>Roquetify</strong> neste aparelho.</li>
      <li>Vá em <strong>Configurações → Sincronizar PC ↔ Celular (Wi-Fi)</strong>.</li>
      <li>Cole o código em <strong>Endereço do outro dispositivo</strong> (o PIN será preenchido sozinho) e toque em <strong>Sincronizar agora</strong>.</li>
    </ol>
  </main>
  <script>
    (function () {
      var texto = ${jsSyncUrl};
      var btn = document.getElementById('copy-btn');
      var st = document.getElementById('status');
      btn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(texto).then(function () {
            st.textContent = 'Código copiado! Agora cole dentro do app Roquetify.';
          }).catch(function () { fallback(); });
        } else {
          fallback();
        }
      });
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = texto;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); st.textContent = 'Código copiado! Agora cole dentro do app Roquetify.'; }
        catch (e) { st.textContent = 'Copie manualmente o link acima.'; }
        document.body.removeChild(ta);
      }
    })();
  </script>
</body>
</html>`;
}

function sendJsonRes(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

function readJsonRequest(req, maxBytes = MAX_BODY_BYTES, timeoutMs = PULL_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    let timer = null;

    const finalizar = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      fn(value);
    };

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        try { req.destroy(); } catch { /* segue */ }
        finalizar(reject, fail('Tempo limite ao ler payload de sincronização.', 408, 'REQUEST_TIMEOUT'));
      }, timeoutMs);
      timer.unref?.();
    }

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        try { req.destroy(); } catch { /* segue */ }
        finalizar(reject, fail('Payload de sincronização grande demais.', 413, 'PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.once('end', () => {
      if (settled) return;
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        finalizar(resolve, parsed);
      } catch {
        finalizar(reject, fail('Envie um JSON válido para sincronização.', 400, 'INVALID_JSON'));
      }
    });
    req.once('error', (err) => finalizar(reject, err));
  });
}

export function createLanSyncManager({
  ttlMs = MAX_TTL_MS,
  now = Date.now,
  fetchImpl = (...args) => fetch(...args),
  bindHost = '0.0.0.0',
  detectIp = detectarIpLanPrivado,
} = {}) {
  let state = null;

  async function stop() {
    if (!state) return { ok: true, active: false };
    const current = state;
    state = null;
    if (current.timer) clearTimeout(current.timer);
    current.server.closeAllConnections?.();
    await new Promise((resolve) => current.server.close(() => resolve()));
    return { ok: true, active: false };
  }

  function status() {
    if (!state) return { ok: true, active: false };
    const remainingMs = Math.max(0, state.expiresAt - now());
    if (remainingMs <= 0) {
      void stop();
      return { ok: true, active: false };
    }
    return {
      ok: true,
      active: true,
      url: state.url,
      syncUrl: state.syncUrl,
      ip: state.ip,
      port: state.port,
      pin: state.pin,
      expiresAt: state.expiresAt,
      remainingSeconds: Math.ceil(remainingMs / 1000),
      syncCount: state.syncCount,
      lastSyncAt: state.lastSyncAt,
      qrSvg: state.qrSvg,
      merged: state.snapshot,
    };
  }

  async function start(rawSnapshot = {}) {
    await stop();
    const effectiveTtl = Math.max(1000, Math.min(MAX_TTL_MS, Number(ttlMs) || MAX_TTL_MS));
    const pin = String(randomInt(100000, 1000000));
    const token = randomBytes(12).toString('hex');
    const ip = detectIp();

    const session = {
      server: null,
      timer: null,
      ip,
      port: 0,
      url: '',
      syncUrl: '',
      pin,
      token,
      qrSvg: '',
      expiresAt: now() + effectiveTtl,
      syncCount: 0,
      lastSyncAt: null,
      failedAttempts: 0,
      snapshot: normalizeSnapshot(rawSnapshot?.snapshot ?? rawSnapshot),
    };

    const server = createServer(async (req, res) => {
      if (!state || state !== session) {
        return sendJsonRes(res, 410, { ok: false, error: 'Sessão de sincronização encerrada.' });
      }
      if (now() >= session.expiresAt) {
        void stop();
        return sendJsonRes(res, 410, { ok: false, error: 'Sessão de sincronização expirada.' });
      }

      let reqUrl;
      try {
        reqUrl = new URL(req.url, `http://${session.ip}:${session.port}`);
      } catch {
        return sendJsonRes(res, 400, { ok: false, error: 'URL inválida.' });
      }

      if (reqUrl.pathname !== '/sync') {
        return sendJsonRes(res, 404, { ok: false, error: 'Endpoint de sincronização não encontrado.' });
      }

      const providedPin = String(reqUrl.searchParams.get('pin') ?? '').trim();
      const providedToken = String(
        reqUrl.searchParams.get('token')
        ?? reqUrl.searchParams.get('t')
        ?? req.headers['x-roquetify-sync-token']
        ?? ''
      ).trim();

      const pinOk = safeEqualString(providedPin, session.pin);
      const tokenOk = !providedToken || safeEqualString(providedToken, session.token);

      if (!pinOk || !tokenOk) {
        session.failedAttempts += 1;
        if (session.failedAttempts >= MAX_FAILED_PIN_ATTEMPTS) {
          void stop();
          return sendJsonRes(res, 429, { ok: false, error: 'Muitas tentativas inválidas. Sincronização encerrada por segurança.' });
        }
        return sendJsonRes(res, 401, { ok: false, error: 'PIN ou token de sincronização inválido.' });
      }

      if (req.method === 'GET') {
        const accept = String(req.headers.accept ?? '').toLowerCase();
        if (accept.includes('text/html') && !accept.includes('application/json')) {
          const html = renderizarPaginaHtmlPareamento({
            url: session.url,
            syncUrl: session.syncUrl,
            pin: session.pin,
            remainingSeconds: Math.max(0, Math.ceil((session.expiresAt - now()) / 1000)),
          });
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
          });
          return res.end(html);
        }
        return sendJsonRes(res, 200, {
          ok: true,
          snapshot: session.snapshot,
          updatedAt: session.lastSyncAt ?? now(),
        });
      }

      if (req.method === 'POST') {
        try {
          const body = await readJsonRequest(req, MAX_BODY_BYTES);
          const remoteSnapshot = body.snapshot && typeof body.snapshot === 'object' ? body.snapshot : body;
          const merged = mesclarBibliotecas(session.snapshot, remoteSnapshot);
          session.snapshot = merged;
          session.syncCount += 1;
          session.lastSyncAt = now();
          return sendJsonRes(res, 200, { ok: true, merged, syncCount: session.syncCount });
        } catch (err) {
          const status = [400, 413].includes(err?.httpStatus) ? err.httpStatus : 400;
          return sendJsonRes(res, status, { ok: false, error: err?.message || 'Erro ao processar sincronização.' });
        }
      }

      return sendJsonRes(res, 405, { ok: false, error: 'Método não permitido.' });
    });

    session.server = server;
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, bindHost, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const addr = server.address();
    session.port = typeof addr === 'object' && addr ? addr.port : 0;
    session.url = `http://${session.ip}:${session.port}`;
    session.syncUrl = `${session.url}/sync?pin=${session.pin}&t=${session.token}`;
    session.qrSvg = gerarQrSvg(session.syncUrl);

    session.timer = setTimeout(() => {
      if (state === session) void stop();
    }, effectiveTtl);
    session.timer.unref?.();

    state = session;
    return {
      ok: true,
      active: true,
      url: session.url,
      syncUrl: session.syncUrl,
      ip: session.ip,
      port: session.port,
      pin: session.pin,
      token: session.token,
      expiresAt: session.expiresAt,
      remainingSeconds: Math.ceil(effectiveTtl / 1000),
      qrSvg: session.qrSvg,
    };
  }

  async function pull({ url, pin = '', snapshot = {} } = {}) {
    const validated = validarUrlLanPrivada(url);
    const effectivePin = String(pin || validated.pinFromUrl || '').trim();
    if (!/^\d{6}$/.test(effectivePin)) {
      throw fail('Informe o PIN numérico de 6 dígitos exibido no outro dispositivo.', 400, 'INVALID_PIN');
    }

    const endpoint = new URL(`${validated.origin}/sync`);
    endpoint.searchParams.set('pin', effectivePin);
    if (validated.tokenFromUrl) endpoint.searchParams.set('t', validated.tokenFromUrl);

    const localSnapshot = normalizeSnapshot(snapshot);
    let response;
    try {
      response = await fetchImpl(endpoint.href, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ snapshot: localSnapshot }),
        redirect: 'error',
        signal: AbortSignal.timeout(PULL_TIMEOUT_MS),
      });
    } catch {
      throw fail('Não foi possível conectar ao outro dispositivo na rede Wi-Fi local.', 502, 'LAN_PEER_UNREACHABLE');
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw fail('Resposta inválida do dispositivo na rede local.', 502, 'LAN_INVALID_RESPONSE');
    }

    if (!response.ok || !data?.ok) {
      const status = [400, 401, 410, 413, 429].includes(response.status) ? response.status : 502;
      throw fail(data?.error || `Falha na sincronização (HTTP ${response.status}).`, status, 'LAN_SYNC_REJECTED');
    }

    const merged = mesclarBibliotecas(localSnapshot, data.merged ?? data.snapshot ?? {});
    return { ok: true, merged };
  }

  return { start, status, stop, pull };
}
