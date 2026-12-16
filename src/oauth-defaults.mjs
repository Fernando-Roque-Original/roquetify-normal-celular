import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CONFIG_FILENAME = 'oauth-config.json';
const MAX_POOL_SIZE = 32;
const BUILTIN_GOOGLE_ID_XOR_HEX = '686e62686b6d636d6b6d6c6a773e382e2f623c3c2c2f3c68376e2b3f6a282f3e696f3c6f3e692e38316a6e3537743b2a2a29743d35353d363f2f293f283935342e3f342e74393537';
const BUILTIN_SPOTIFY_ID_XOR_HEX = '6c6f386d6a626a6d693c396a6e626a3f3b63683b6a6d6d686969393b626d383e';
export const BUILTIN_GOOGLE_TOKEN_PROXY_URL = 'https://roquetify-oauth.vercel.app/google/token';

function decodeXor5aHex(hex) {
  if (typeof hex !== 'string' || !hex || hex.length % 2 !== 0) return '';
  const bytes = Buffer.from(hex, 'hex');
  for (let i = 0; i < bytes.length; i += 1) bytes[i] ^= 0x5a;
  return bytes.toString('utf8');
}

export function isBuiltinGoogleClientId(clientId) {
  if (typeof clientId !== 'string' || !clientId.trim()) return false;
  return clientId.trim() === decodeXor5aHex(BUILTIN_GOOGLE_ID_XOR_HEX);
}

function resolveBuiltinGoogleClient(env) {
  if (String(env?.ROQUETIFY_DISABLE_BUILTIN_OAUTH ?? '').trim() === '1') return null;
  const clientId = decodeXor5aHex(BUILTIN_GOOGLE_ID_XOR_HEX);
  return normalizeGoogleEntry({
    id: 'g-roquetify-oficial',
    label: 'Roquetify Oficial',
    clientId,
    clientSecret: '',
  }, 0);
}

function resolveBuiltinSpotifyClient(env) {
  if (String(env?.ROQUETIFY_DISABLE_BUILTIN_OAUTH ?? '').trim() === '1') return null;
  const rawHex = String(env?.ROQUETIFY_BUILTIN_SPOTIFY_XOR_HEX ?? BUILTIN_SPOTIFY_ID_XOR_HEX).trim();
  if (!rawHex) return null;
  const clientId = decodeXor5aHex(rawHex);
  return normalizeSpotifyEntry({
    id: 's-roquetify-oficial',
    label: 'Roquetify Oficial',
    clientId,
  }, 0);
}

const fail = (message, httpStatus = 400, code = 'INVALID_OAUTH_CONFIG') =>
  Object.assign(new Error(message), { httpStatus, code });

function makeClientEntryId(provider, clientId) {
  const prefix = provider === 'google' ? 'g' : 's';
  return `${prefix}-${createHash('sha256').update(`${provider}:${clientId}`).digest('hex').slice(0, 10)}`;
}

export function validateGoogleClientId(value) {
  if (typeof value !== 'string') throw fail('O Client ID do Google precisa ser texto.');
  const clean = value.trim();
  if (clean.length < 12 || clean.length > 256 || /\s/.test(clean) || /[\r\n]/.test(clean)) {
    throw fail('Configure um Client ID válido do Google OAuth (mínimo de 12 caracteres, sem espaços).');
  }
  return clean;
}

export function validateGoogleClientSecret(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw fail('O Client Secret do Google precisa ser texto.');
  const clean = value.trim();
  if (clean.length > 256 || /[\r\n]/.test(clean)) {
    throw fail('O Client Secret do Google contém caracteres inválidos.');
  }
  return clean;
}

export function validateSpotifyClientId(value) {
  if (typeof value !== 'string') throw fail('O Client ID do Spotify precisa ser texto.');
  const clean = value.trim();
  if (!/^[a-f0-9]{32}$/i.test(clean)) {
    throw fail('Configure um Client ID público válido do aplicativo Spotify (32 caracteres hexadecimais).');
  }
  return clean;
}

function sanitizeLabel(value, fallback) {
  const clean = typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 64) : '';
  return clean || fallback;
}

function normalizeGoogleEntry(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  let clientId;
  try {
    clientId = validateGoogleClientId(raw.clientId);
  } catch {
    return null;
  }
  let clientSecret = '';
  try {
    clientSecret = validateGoogleClientSecret(raw.clientSecret ?? '');
  } catch {
    clientSecret = '';
  }
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{2,48}$/.test(raw.id.trim())
    ? raw.id.trim()
    : makeClientEntryId('google', clientId);
  const label = sanitizeLabel(raw.label, `Google OAuth ${index + 1}`);
  return { id, label, clientId, clientSecret };
}

function normalizeSpotifyEntry(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  let clientId;
  try {
    clientId = validateSpotifyClientId(raw.clientId);
  } catch {
    return null;
  }
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{2,48}$/.test(raw.id.trim())
    ? raw.id.trim()
    : makeClientEntryId('spotify', clientId);
  const label = sanitizeLabel(raw.label, `Spotify OAuth ${index + 1}`);
  return { id, label, clientId };
}

function dedupeClients(entries) {
  const result = [];
  const seen = new Set();
  for (const entry of entries) {
    if (!entry || !entry.clientId) continue;
    const key = entry.clientId.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
    if (result.length >= MAX_POOL_SIZE) break;
  }
  return result;
}

function parseEnvGoogleClients(env) {
  const list = [];
  const rawJson = String(env.ROQUETIFY_GOOGLE_CLIENTS_JSON ?? '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (let i = 0; i < parsed.length; i += 1) {
          const item = normalizeGoogleEntry(parsed[i], list.length);
          if (item) list.push(item);
        }
      }
    } catch {
      // Ignore malformed env JSON without breaking boot.
    }
  }
  const rawIds = String(env.ROQUETIFY_GOOGLE_CLIENT_ID ?? '').trim();
  const rawSecrets = String(env.ROQUETIFY_GOOGLE_CLIENT_SECRET ?? '').trim();
  if (rawIds) {
    const ids = rawIds.split(',').map((s) => s.trim()).filter(Boolean);
    const secrets = rawSecrets ? rawSecrets.split(',').map((s) => s.trim()) : [];
    for (let i = 0; i < ids.length; i += 1) {
      const secret = secrets.length === 1 && ids.length === 1
        ? secrets[0]
        : (secrets[i] ?? '');
      const item = normalizeGoogleEntry({
        clientId: ids[i],
        clientSecret: secret,
        label: ids.length === 1 ? 'Google Padrão (env)' : `Google Env ${i + 1}`,
      }, list.length);
      if (item) list.push(item);
    }
  }
  return dedupeClients(list);
}

function parseEnvSpotifyClients(env) {
  const list = [];
  const rawJson = String(env.ROQUETIFY_SPOTIFY_CLIENTS_JSON ?? '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (let i = 0; i < parsed.length; i += 1) {
          const item = normalizeSpotifyEntry(parsed[i], list.length);
          if (item) list.push(item);
        }
      }
    } catch {
      // Ignore malformed env JSON without breaking boot.
    }
  }
  const rawIds = String(env.ROQUETIFY_SPOTIFY_CLIENT_ID ?? '').trim();
  if (rawIds) {
    const ids = rawIds.split(',').map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < ids.length; i += 1) {
      const item = normalizeSpotifyEntry({
        clientId: ids[i],
        label: ids.length === 1 ? 'Spotify Padrão (env)' : `Spotify Env ${i + 1}`,
      }, list.length);
      if (item) list.push(item);
    }
  }
  return dedupeClients(list);
}

function clampIndex(index, length) {
  if (!Number.isInteger(index) || length <= 0) return 0;
  return Math.max(0, Math.min(length - 1, index));
}

function normalizeStoredConfig(raw) {
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const googleList = [];
  if (Array.isArray(data.googleClients)) {
    for (let i = 0; i < data.googleClients.length; i += 1) {
      const item = normalizeGoogleEntry(data.googleClients[i], googleList.length);
      if (item) googleList.push(item);
    }
  }
  if (googleList.length === 0 && typeof data.googleClientId === 'string' && data.googleClientId.trim()) {
    const legacy = normalizeGoogleEntry({
      label: 'Google Padrão',
      clientId: data.googleClientId,
      clientSecret: typeof data.googleClientSecret === 'string' ? data.googleClientSecret : '',
    }, 0);
    if (legacy) googleList.push(legacy);
  }

  const spotifyList = [];
  if (Array.isArray(data.spotifyClients)) {
    for (let i = 0; i < data.spotifyClients.length; i += 1) {
      const item = normalizeSpotifyEntry(data.spotifyClients[i], spotifyList.length);
      if (item) spotifyList.push(item);
    }
  }
  if (spotifyList.length === 0 && typeof data.spotifyClientId === 'string' && data.spotifyClientId.trim()) {
    const legacy = normalizeSpotifyEntry({
      label: 'Spotify Padrão',
      clientId: data.spotifyClientId,
    }, 0);
    if (legacy) spotifyList.push(legacy);
  }

  const googleClients = dedupeClients(googleList);
  const spotifyClients = dedupeClients(spotifyList);
  return {
    googleClients,
    spotifyClients,
    activeGoogleIndex: clampIndex(Number(data.activeGoogleIndex), googleClients.length),
    activeSpotifyIndex: clampIndex(Number(data.activeSpotifyIndex), spotifyClients.length),
  };
}

export function createOAuthDefaults({ dataDir = '', env = process.env } = {}) {
  let memoryStore = null;
  const roundRobinCursor = { google: 0, spotify: 0 };

  function resolveDataDir() {
    const explicit = typeof dataDir === 'string' ? dataDir.trim() : '';
    if (explicit) return explicit;
    return String(env?.ROQUETIFY_DATA_DIR ?? '').trim();
  }

  function configFilePath() {
    const dir = resolveDataDir();
    return dir ? join(dir, CONFIG_FILENAME) : '';
  }

  function readPersistedConfig() {
    const file = configFilePath();
    if (!file) return memoryStore ? normalizeStoredConfig(memoryStore) : null;
    try {
      const raw = readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      return normalizeStoredConfig(parsed);
    } catch {
      return memoryStore ? normalizeStoredConfig(memoryStore) : null;
    }
  }

  function writePersistedConfig(config) {
    const normalized = normalizeStoredConfig(config);
    memoryStore = normalized;
    const dir = resolveDataDir();
    if (!dir) return normalized;
    mkdirSync(dir, { recursive: true });
    const file = join(dir, CONFIG_FILENAME);
    const activeGoogle = normalized.googleClients[normalized.activeGoogleIndex] ?? null;
    const activeSpotify = normalized.spotifyClients[normalized.activeSpotifyIndex] ?? null;
    const payload = {
      version: 2,
      googleClientId: activeGoogle?.clientId ?? '',
      googleClientSecret: activeGoogle?.clientSecret ?? '',
      spotifyClientId: activeSpotify?.clientId ?? '',
      googleClients: normalized.googleClients,
      spotifyClients: normalized.spotifyClients,
      activeGoogleIndex: normalized.activeGoogleIndex,
      activeSpotifyIndex: normalized.activeSpotifyIndex,
      updatedAt: new Date().toISOString(),
    };
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, file);
    return normalized;
  }

  function getResolvedState() {
    const stored = readPersistedConfig();
    const envGoogle = parseEnvGoogleClients(env ?? {});
    const envSpotify = parseEnvSpotifyClients(env ?? {});

    const googleClients = dedupeClients([
      ...(stored?.googleClients ?? []),
      ...envGoogle,
    ]);
    const spotifyClients = dedupeClients([
      ...(stored?.spotifyClients ?? []),
      ...envSpotify,
    ]);

    const activeGoogleIndex = clampIndex(stored?.activeGoogleIndex ?? 0, googleClients.length);
    const activeSpotifyIndex = clampIndex(stored?.activeSpotifyIndex ?? 0, spotifyClients.length);

    const activeGoogle = googleClients[activeGoogleIndex] ?? null;
    const activeSpotify = spotifyClients[activeSpotifyIndex] ?? null;
    const builtinGoogle = googleClients.length === 0 ? resolveBuiltinGoogleClient(env) : null;
    const builtinSpotify = spotifyClients.length === 0 ? resolveBuiltinSpotifyClient(env) : null;
    const effectiveGoogle = activeGoogle ?? builtinGoogle;
    const effectiveSpotify = activeSpotify ?? builtinSpotify;

    return {
      googleClientId: effectiveGoogle?.clientId ?? '',
      googleClientSecret: effectiveGoogle?.clientSecret ?? '',
      spotifyClientId: effectiveSpotify?.clientId ?? '',
      googleClients,
      spotifyClients,
      builtinGoogle,
      builtinSpotify,
      activeGoogleIndex,
      activeSpotifyIndex,
      googlePoolSize: googleClients.length > 0 ? googleClients.length : (effectiveGoogle ? 1 : 0),
      spotifyPoolSize: spotifyClients.length > 0 ? spotifyClients.length : (effectiveSpotify ? 1 : 0),
      activeGoogleLabel: effectiveGoogle?.label ?? '',
      activeSpotifyLabel: effectiveSpotify?.label ?? '',
    };
  }

  function getPublicConfig() {
    const state = getResolvedState();
    return {
      googleClients: state.googleClients.map((entry) => ({
        id: entry.id,
        label: entry.label,
        clientId: entry.clientId,
        hasSecret: Boolean(entry.clientSecret),
      })),
      spotifyClients: state.spotifyClients.map((entry) => ({
        id: entry.id,
        label: entry.label,
        clientId: entry.clientId,
      })),
      activeGoogleIndex: state.activeGoogleIndex,
      activeSpotifyIndex: state.activeSpotifyIndex,
      hasGoogleDefault: Boolean(state.googleClientId),
      hasSpotifyDefault: Boolean(state.spotifyClientId),
      googleDefaultClientId: state.googleClientId,
      spotifyDefaultClientId: state.spotifyClientId,
      googlePoolSize: state.googlePoolSize,
      spotifyPoolSize: state.spotifyPoolSize,
      activeGoogleLabel: state.activeGoogleLabel,
      activeSpotifyLabel: state.activeSpotifyLabel,
    };
  }

  function getProviderStatus(provider) {
    const state = getResolvedState();
    if (provider === 'google' || provider === 'youtube') {
      return {
        hasDefaultClientId: Boolean(state.googleClientId),
        defaultClientId: state.googleClientId,
        poolSize: state.googlePoolSize,
        activeClientLabel: state.activeGoogleLabel,
      };
    }
    return {
      hasDefaultClientId: Boolean(state.spotifyClientId),
      defaultClientId: state.spotifyClientId,
      poolSize: state.spotifyPoolSize,
      activeClientLabel: state.activeSpotifyLabel,
    };
  }

  /**
   * Returns ordered candidate clients from the pool for automatic selection,
   * round-robin rotation across clients (when poolSize > 1), and failover.
   */
  function pickCandidates(provider, { clientIndex = undefined, rotate = true } = {}) {
    const state = getResolvedState();
    const isGoogle = provider === 'google' || provider === 'youtube';
    const customPool = isGoogle ? state.googleClients : state.spotifyClients;
    const pool = customPool.length > 0
      ? customPool
      : (isGoogle
        ? (state.builtinGoogle ? [state.builtinGoogle] : [])
        : (state.builtinSpotify ? [state.builtinSpotify] : []));
    if (!pool.length) return [];

    if (clientIndex !== undefined && clientIndex !== null && clientIndex !== '') {
      const idx = Number(clientIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= pool.length) {
        throw fail(`Índice de cliente OAuth inválido (${clientIndex}).`, 400, 'INVALID_CLIENT_INDEX');
      }
      return [
        pool[idx],
        ...pool.slice(idx + 1),
        ...pool.slice(0, idx),
      ];
    }

    const activeIdx = isGoogle ? state.activeGoogleIndex : state.activeSpotifyIndex;
    const key = isGoogle ? 'google' : 'spotify';
    let startIdx = activeIdx;
    if (rotate && pool.length > 1) {
      startIdx = (activeIdx + roundRobinCursor[key]) % pool.length;
      roundRobinCursor[key] = (roundRobinCursor[key] + 1) % pool.length;
    }
    return [
      ...pool.slice(startIdx),
      ...pool.slice(0, startIdx),
    ];
  }

  function saveConfig(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw fail('Envie um objeto JSON válido para configurar OAuth.');
    }

    const base = readPersistedConfig() ?? {
      googleClients: parseEnvGoogleClients(env ?? {}),
      spotifyClients: parseEnvSpotifyClients(env ?? {}),
      activeGoogleIndex: 0,
      activeSpotifyIndex: 0,
    };

    const next = {
      googleClients: base.googleClients.map((e) => ({ ...e })),
      spotifyClients: base.spotifyClients.map((e) => ({ ...e })),
      activeGoogleIndex: base.activeGoogleIndex,
      activeSpotifyIndex: base.activeSpotifyIndex,
    };

    const action = typeof input.action === 'string' ? input.action.trim().toLowerCase() : '';
    const provider = typeof input.provider === 'string' ? input.provider.trim().toLowerCase() : '';

    if (action) {
      if (!['add', 'remove', 'select', 'set'].includes(action)) {
        throw fail('Ação OAuth inválida. Use add, remove, select ou set.');
      }
      if (!['google', 'youtube', 'spotify'].includes(provider)) {
        throw fail('Provedor OAuth inválido. Use google ou spotify.');
      }
      const isGoogle = provider === 'google' || provider === 'youtube';
      const list = isGoogle ? next.googleClients : next.spotifyClients;

      if (action === 'add') {
        if (list.length >= MAX_POOL_SIZE) {
          throw fail(`Limite máximo de ${MAX_POOL_SIZE} clientes no pool atingido.`);
        }
        const cleanId = isGoogle
          ? validateGoogleClientId(input.clientId)
          : validateSpotifyClientId(input.clientId);
        const cleanSecret = isGoogle ? validateGoogleClientSecret(input.clientSecret ?? '') : '';
        const existingIdx = list.findIndex((e) => e.clientId.toLowerCase() === cleanId.toLowerCase());
        if (existingIdx >= 0) {
          list[existingIdx] = {
            ...list[existingIdx],
            label: sanitizeLabel(input.label, list[existingIdx].label),
            ...(isGoogle && input.clientSecret !== undefined ? { clientSecret: cleanSecret } : {}),
          };
          if (isGoogle) next.activeGoogleIndex = existingIdx;
          else next.activeSpotifyIndex = existingIdx;
        } else {
          const entry = isGoogle
            ? {
              id: makeClientEntryId('google', cleanId),
              label: sanitizeLabel(input.label, `Google OAuth ${list.length + 1}`),
              clientId: cleanId,
              clientSecret: cleanSecret,
            }
            : {
              id: makeClientEntryId('spotify', cleanId),
              label: sanitizeLabel(input.label, `Spotify OAuth ${list.length + 1}`),
              clientId: cleanId,
            };
          list.push(entry);
          if (isGoogle) next.activeGoogleIndex = list.length - 1;
          else next.activeSpotifyIndex = list.length - 1;
        }
      } else if (action === 'remove') {
        let removeIdx = -1;
        if (typeof input.id === 'string' && input.id.trim()) {
          removeIdx = list.findIndex((e) => e.id === input.id.trim());
        } else if (typeof input.clientId === 'string' && input.clientId.trim()) {
          removeIdx = list.findIndex((e) => e.clientId.toLowerCase() === input.clientId.trim().toLowerCase());
        } else if (input.index !== undefined && input.index !== null) {
          const idx = Number(input.index);
          if (Number.isInteger(idx) && idx >= 0 && idx < list.length) removeIdx = idx;
        }
        if (removeIdx < 0) {
          throw fail('Cliente OAuth não encontrado no pool para remoção.', 404, 'CLIENT_NOT_FOUND');
        }
        list.splice(removeIdx, 1);
        if (isGoogle) next.activeGoogleIndex = clampIndex(next.activeGoogleIndex, list.length);
        else next.activeSpotifyIndex = clampIndex(next.activeSpotifyIndex, list.length);
      } else if (action === 'select') {
        let targetIdx = -1;
        if (typeof input.id === 'string' && input.id.trim()) {
          targetIdx = list.findIndex((e) => e.id === input.id.trim());
        } else if (input.index !== undefined && input.index !== null) {
          const idx = Number(input.index);
          if (Number.isInteger(idx) && idx >= 0 && idx < list.length) targetIdx = idx;
        }
        if (targetIdx < 0) {
          throw fail('Cliente OAuth não encontrado no pool para seleção.', 404, 'CLIENT_NOT_FOUND');
        }
        if (isGoogle) next.activeGoogleIndex = targetIdx;
        else next.activeSpotifyIndex = targetIdx;
        roundRobinCursor[isGoogle ? 'google' : 'spotify'] = 0;
      } else if (action === 'set') {
        if (Array.isArray(input.clients)) {
          const rebuilt = [];
          for (let i = 0; i < input.clients.length; i += 1) {
            const rawItem = input.clients[i];
            const cleanId = isGoogle
              ? validateGoogleClientId(rawItem?.clientId)
              : validateSpotifyClientId(rawItem?.clientId);
            const cleanSecret = isGoogle ? validateGoogleClientSecret(rawItem?.clientSecret ?? '') : '';
            rebuilt.push(isGoogle
              ? {
                id: makeClientEntryId('google', cleanId),
                label: sanitizeLabel(rawItem?.label, `Google OAuth ${i + 1}`),
                clientId: cleanId,
                clientSecret: cleanSecret,
              }
              : {
                id: makeClientEntryId('spotify', cleanId),
                label: sanitizeLabel(rawItem?.label, `Spotify OAuth ${i + 1}`),
                clientId: cleanId,
              });
          }
          const deduped = dedupeClients(rebuilt);
          if (isGoogle) {
            next.googleClients = deduped;
            next.activeGoogleIndex = clampIndex(Number(input.index ?? next.activeGoogleIndex), deduped.length);
          } else {
            next.spotifyClients = deduped;
            next.activeSpotifyIndex = clampIndex(Number(input.index ?? next.activeSpotifyIndex), deduped.length);
          }
        } else {
          const cleanId = isGoogle
            ? validateGoogleClientId(input.clientId)
            : validateSpotifyClientId(input.clientId);
          const cleanSecret = isGoogle ? validateGoogleClientSecret(input.clientSecret ?? '') : '';
          const entry = isGoogle
            ? {
              id: makeClientEntryId('google', cleanId),
              label: sanitizeLabel(input.label, 'Google Padrão'),
              clientId: cleanId,
              clientSecret: cleanSecret,
            }
            : {
              id: makeClientEntryId('spotify', cleanId),
              label: sanitizeLabel(input.label, 'Spotify Padrão'),
              clientId: cleanId,
            };
          const existingIdx = list.findIndex((e) => e.clientId.toLowerCase() === cleanId.toLowerCase());
          if (existingIdx >= 0) {
            list[existingIdx] = {
              ...list[existingIdx],
              ...entry,
              ...(isGoogle && input.clientSecret === undefined ? { clientSecret: list[existingIdx].clientSecret } : {}),
            };
            if (isGoogle) next.activeGoogleIndex = existingIdx;
            else next.activeSpotifyIndex = existingIdx;
          } else if (list.length === 0) {
            list.push(entry);
            if (isGoogle) next.activeGoogleIndex = 0;
            else next.activeSpotifyIndex = 0;
          } else {
            const idx = clampIndex(isGoogle ? next.activeGoogleIndex : next.activeSpotifyIndex, list.length);
            list[idx] = entry;
          }
        }
      }
    } else {
      // Simple payload: { googleClientId, googleClientSecret, spotifyClientId }
      const hasGoogleKey = Object.hasOwn(input, 'googleClientId') || Object.hasOwn(input, 'googleClientSecret');
      const hasSpotifyKey = Object.hasOwn(input, 'spotifyClientId');
      if (!hasGoogleKey && !hasSpotifyKey) {
        throw fail('Informe googleClientId e/ou spotifyClientId para salvar a configuração OAuth.');
      }

      if (Object.hasOwn(input, 'googleClientId')) {
        const raw = input.googleClientId;
        if (raw === '' || raw === null) {
          next.googleClients = [];
          next.activeGoogleIndex = 0;
        } else {
          const cleanId = validateGoogleClientId(raw);
          const cleanSecret = Object.hasOwn(input, 'googleClientSecret')
            ? validateGoogleClientSecret(input.googleClientSecret)
            : (next.googleClients[next.activeGoogleIndex]?.clientSecret ?? '');
          const idx = next.googleClients.findIndex((e) => e.clientId.toLowerCase() === cleanId.toLowerCase());
          if (idx >= 0) {
            next.googleClients[idx] = {
              ...next.googleClients[idx],
              label: sanitizeLabel(input.googleLabel ?? input.label, next.googleClients[idx].label),
              clientSecret: cleanSecret,
            };
            next.activeGoogleIndex = idx;
          } else {
            next.googleClients.unshift({
              id: makeClientEntryId('google', cleanId),
              label: sanitizeLabel(input.googleLabel ?? input.label, 'Google Padrão'),
              clientId: cleanId,
              clientSecret: cleanSecret,
            });
            next.activeGoogleIndex = 0;
          }
        }
      } else if (Object.hasOwn(input, 'googleClientSecret')) {
        const cleanSecret = validateGoogleClientSecret(input.googleClientSecret);
        if (!next.googleClients.length) {
          throw fail('Informe um googleClientId antes de configurar googleClientSecret.');
        }
        const idx = clampIndex(next.activeGoogleIndex, next.googleClients.length);
        next.googleClients[idx] = { ...next.googleClients[idx], clientSecret: cleanSecret };
      }

      if (Object.hasOwn(input, 'spotifyClientId')) {
        const raw = input.spotifyClientId;
        if (raw === '' || raw === null) {
          next.spotifyClients = [];
          next.activeSpotifyIndex = 0;
        } else {
          const cleanId = validateSpotifyClientId(raw);
          const idx = next.spotifyClients.findIndex((e) => e.clientId.toLowerCase() === cleanId.toLowerCase());
          if (idx >= 0) {
            next.spotifyClients[idx] = {
              ...next.spotifyClients[idx],
              label: sanitizeLabel(input.spotifyLabel ?? input.label, next.spotifyClients[idx].label),
            };
            next.activeSpotifyIndex = idx;
          } else {
            next.spotifyClients.unshift({
              id: makeClientEntryId('spotify', cleanId),
              label: sanitizeLabel(input.spotifyLabel ?? input.label, 'Spotify Padrão'),
              clientId: cleanId,
            });
            next.activeSpotifyIndex = 0;
          }
        }
      }
    }

    writePersistedConfig(next);
    return { ok: true, ...getPublicConfig() };
  }

  return {
    getDefaults: getResolvedState,
    getPublicConfig,
    getProviderStatus,
    pickCandidates,
    saveConfig,
  };
}
