import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

const fail = message => Object.assign(new Error(message), { httpStatus: 401 });
const cookieName = 'roquetify_spotify';
const cookieValue = cookie => String(cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? '';
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookie = value => `${cookieName}=${value}; Path=/api/; HttpOnly; SameSite=Lax`;

function maiorImagem(images) {
  if (!Array.isArray(images) || !images.length) return '';
  let bestUrl = '';
  let bestSize = -1;
  for (const img of images) {
    const raw = typeof img?.url === 'string' ? img.url.trim() : '';
    if (!raw) continue;
    let href = '';
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) href = parsed.href;
    } catch { continue; }
    if (!href) continue;
    const size = Number(img?.width) || Number(img?.height) || 0;
    if (size > bestSize) {
      bestSize = size;
      bestUrl = href;
    }
  }
  return bestUrl;
}

const SESSION_MAX_AGE_SECONDS = 2592000; // 30 dias
const SESSION_PERSISTENT_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const SESSION_IDLE_TTL_MS = 12 * 3600000;
const MAX_PLAYLIST_PAGES = 4;
const MAX_SAVED_TRACK_PAGES = 20;
const PAGE_LIMIT = 50;

// Tokens remain only in this server's memory (and optional encrypted local sessionStore).
// No keys/tokens go to browser JS, localStorage, backups, /providers, diagnostics or the authorization URL.
export function createSpotifyAuth({ clientId: configuredClientId = '', fetchImpl = (...args) => fetch(...args), now = Date.now, sessionStore = null } = {}) {
  const pending = new Map(), sessions = new Map();

  function persistSessions() {
    if (!sessionStore || typeof sessionStore.save !== 'function') return;
    try {
      const entries = [];
      for (const [id, entry] of sessions) {
        if (!entry || !entry.accessToken) continue;
        entries.push({
          id,
          clientId: entry.clientId,
          accessToken: entry.accessToken,
          refreshToken: entry.refreshToken || '',
          expires: entry.expires,
          deadline: entry.deadline,
        });
      }
      sessionStore.save(entries);
    } catch {
      // Persistence failure never breaks live OAuth operations.
    }
  }

  function hydrateSessions() {
    if (!sessionStore || typeof sessionStore.load !== 'function') return;
    try {
      const loaded = sessionStore.load();
      if (!Array.isArray(loaded)) return;
      const current = now();
      for (const raw of loaded) {
        if (sessions.size >= 32) break;
        if (!raw || typeof raw.id !== 'string' || !raw.id || typeof raw.accessToken !== 'string' || !raw.accessToken) continue;
        const deadline = Number(raw.deadline);
        if (!Number.isFinite(deadline) || deadline < current) continue;
        const expires = Number(raw.expires);
        const refreshToken = typeof raw.refreshToken === 'string' ? raw.refreshToken : '';
        if (!refreshToken && (!Number.isFinite(expires) || expires <= current)) continue;
        sessions.set(raw.id, {
          clientId: typeof raw.clientId === 'string' ? raw.clientId : '',
          accessToken: raw.accessToken,
          refreshToken,
          expires: Number.isFinite(expires) ? expires : 0,
          deadline,
        });
      }
    } catch {
      // Corrupted or unavailable store starts empty cleanly.
    }
  }
  hydrateSessions();

  function originChecked(origin) {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) throw fail('Use http://127.0.0.1:PORTA para conectar o Spotify neste PC.');
    return origin;
  }
  function sweep() {
    let changed = false;
    for (const [id, entry] of pending) if (entry.deadline < now()) pending.delete(id);
    for (const [id, entry] of sessions) if (entry.deadline < now()) { sessions.delete(id); changed = true; }
    if (changed) persistSessions();
  }
  function begin({ origin, clientId = configuredClientId, externalBrowser = false }) {
    originChecked(origin); sweep();
    if (!/^[a-f0-9]{32}$/i.test(clientId ?? '')) throw fail('Configure o Client ID público do aplicativo Spotify. Não use Client Secret.');
    if (pending.size >= 32 || sessions.size >= 32) throw fail('Há conexões demais em andamento. Desconecte uma sessão ou tente mais tarde.');
    const isExternal = Boolean(externalBrowser);
    const id = randomBytes(32).toString('hex'), state = randomBytes(32).toString('hex'), verifier = randomBytes(64).toString('base64url');
    const redirectUri = origin + '/api/spotify/callback';
    pending.set(state, { id, verifier, redirectUri, clientId, externalBrowser: isExternal, deadline: now() + 600000 });
    const params = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri,
      scope: 'playlist-read-private playlist-read-collaborative user-library-read', state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
    return { url: 'https://accounts.spotify.com/authorize?' + params, cookie: cookie(id) + (isExternal ? '; Max-Age=43200' : '; Max-Age=600') };
  }
  async function exchange(params) {
    try {
      const response = await fetchImpl('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams(params), redirect: 'error', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !data.access_token || /[\r\n]/.test(data.access_token) || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw Error();
      return data;
    } catch { throw fail('Não foi possível autorizar o Spotify. Conecte novamente e confira o Client ID/endereço de retorno no painel oficial.'); }
  }
  async function finish({ origin, state, code, error, cookie: requestCookie }) {
    originChecked(origin);
    const entry = typeof state === 'string' ? pending.get(state) : undefined;
    pending.delete(state); // A failed or replayed callback never retains a verifier.
    sweep();
    const isExternal = entry?.externalBrowser === true;
    const failFinish = message => Object.assign(fail(message), isExternal ? { externalBrowser: true } : {});
    if (error) throw failFinish('Autorização do Spotify cancelada ou recusada.');
    const cookieOk = isExternal || equal(entry?.id, cookieValue(requestCookie));
    if (!entry || entry.deadline < now() || entry.redirectUri !== origin + '/api/spotify/callback' || !cookieOk || typeof code !== 'string' || !code || code.length > 2048) throw failFinish('Autorização inválida ou expirada. Conecte novamente.');
    let data;
    try {
      data = await exchange({ grant_type: 'authorization_code', code, redirect_uri: entry.redirectUri, client_id: entry.clientId, code_verifier: entry.verifier });
    } catch (err) {
      if (isExternal && err && typeof err === 'object') err.externalBrowser = true;
      throw err;
    }
    const id = isExternal ? entry.id : randomBytes(32).toString('hex');
    const refreshToken = typeof data.refresh_token === 'string' ? data.refresh_token : '';
    const sessionTtl = refreshToken ? SESSION_PERSISTENT_TTL_MS : SESSION_IDLE_TTL_MS;
    sessions.set(id, { clientId: entry.clientId, accessToken: data.access_token, refreshToken, expires: now() + data.expires_in * 1000, deadline: now() + sessionTtl });
    persistSessions();
    const sessionCookie = `${cookie(id)}; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
    return isExternal ? { cookie: sessionCookie, connected: true, externalBrowser: true } : { cookie: sessionCookie, connected: true };
  }
  function connected(requestCookie) { sweep(); return sessions.has(cookieValue(requestCookie)); }
  async function token(requestCookie) {
    sweep(); const id = cookieValue(requestCookie), entry = sessions.get(id);
    if (!entry) return null;
    entry.deadline = now() + (entry.refreshToken ? SESSION_PERSISTENT_TTL_MS : SESSION_IDLE_TTL_MS); // Idle expiration, not an active-use time limit.
    if (entry.expires - now() > 30000) return entry.accessToken;
    if (!entry.refreshToken) { sessions.delete(id); persistSessions(); return null; }
    entry.refreshing ??= (async () => {
      try {
        const data = await exchange({ grant_type: 'refresh_token', refresh_token: entry.refreshToken, client_id: entry.clientId });
        if (sessions.get(id) !== entry) return null;
        entry.accessToken = data.access_token; entry.expires = now() + data.expires_in * 1000;
        if (typeof data.refresh_token === 'string' && data.refresh_token) entry.refreshToken = data.refresh_token;
        persistSessions();
        return entry.accessToken;
      } catch { sessions.delete(id); persistSessions(); return null; }
      finally { entry.refreshing = null; }
    })();
    return entry.refreshing;
  }

  async function fetchSpotifyJson(href, accessToken, errorContext) {
    let response;
    try {
      response = await fetchImpl(href, {
        headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
      });
    } catch {
      throw Object.assign(new Error(`Não foi possível consultar ${errorContext} do Spotify agora.`), { httpStatus: 502 });
    }
    if (!response.ok) {
      if (response.status === 401) throw Object.assign(new Error('Sessão do Spotify expirada ou recusada. Conecte novamente.'), { httpStatus: 401 });
      if (response.status === 403) throw Object.assign(new Error(`Sem permissão para listar ${errorContext} do Spotify. Conecte novamente.`), { httpStatus: 403 });
      if (response.status === 429) throw Object.assign(new Error('Limite de requisições do Spotify atingido. Tente novamente depois.'), { httpStatus: 429 });
      throw Object.assign(new Error(`O Spotify recusou a consulta de ${errorContext} (HTTP ${response.status}).`), { httpStatus: 502 });
    }
    try {
      const data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
      return data;
    } catch {
      throw Object.assign(new Error('Resposta inválida recebida da API do Spotify.'), { httpStatus: 502 });
    }
  }

  async function listPlaylists(requestCookie) {
    const accessToken = await token(requestCookie);
    if (!accessToken) throw fail('Conecte sua conta Spotify para listar suas playlists.');
    const items = [];
    const seen = new Set();
    for (let page = 0; page < MAX_PLAYLIST_PAGES; page += 1) {
      const offset = page * PAGE_LIMIT;
      const endpoint = page === 0
        ? `https://api.spotify.com/v1/me/playlists?limit=${PAGE_LIMIT}`
        : `https://api.spotify.com/v1/me/playlists?limit=${PAGE_LIMIT}&offset=${offset}`;
      const data = await fetchSpotifyJson(endpoint, accessToken, 'suas playlists');
      const rawItems = Array.isArray(data.items) ? data.items : [];
      for (const item of rawItems) {
        if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id)) continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push({
          id: item.id,
          title: String(item.name || 'Playlist Spotify'),
          itemCount: Math.max(0, Number(item.items?.total ?? item.tracks?.total ?? 0) || 0),
          thumbnailUrl: maiorImagem(item.images),
          privacy: item.public === false ? 'private' : (item.collaborative ? 'collaborative' : 'public'),
          owner: String(item.owner?.display_name || ''),
          url: 'https://open.spotify.com/playlist/' + item.id
        });
      }
      if (!data.next || rawItems.length === 0) break;
    }
    return { items };
  }

  async function listSavedTracks(requestCookie) {
    const accessToken = await token(requestCookie);
    if (!accessToken) throw fail('Conecte sua conta Spotify para listar suas músicas curtidas.');
    const items = [];
    let total = null;
    for (let page = 0; page < MAX_SAVED_TRACK_PAGES; page += 1) {
      const offset = page * PAGE_LIMIT;
      const endpoint = `https://api.spotify.com/v1/me/tracks?limit=${PAGE_LIMIT}&offset=${offset}`;
      const data = await fetchSpotifyJson(endpoint, accessToken, 'suas músicas curtidas');
      if (Number.isSafeInteger(data.total) && data.total >= 0 && total === null) total = data.total;
      const rawItems = Array.isArray(data.items) ? data.items : [];
      if (!rawItems.length) break;
      for (const entry of rawItems) {
        const track = entry?.track;
        if (!track || typeof track.id !== 'string' || !/^[A-Za-z0-9]{22}$/.test(track.id)) continue;
        const name = String(track.name ?? '').trim();
        if (!name) continue;
        const artists = (track.artists ?? []).map((a) => String(a?.name ?? '').trim()).filter(Boolean);
        const creator = artists[0] ?? '';
        const durationSeconds = Number.isFinite(Number(track.duration_ms)) && Number(track.duration_ms) > 0
          ? Number(track.duration_ms) / 1000
          : 0;
        const rawIsrc = String(track.external_ids?.isrc ?? '').toUpperCase().replace(/[-\s]/g, '');
        const isrc = /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(rawIsrc) ? rawIsrc : '';
        const position = items.length;
        items.push({
          id: `spotify:${track.id}`,
          remoteId: track.id,
          type: 'tracks',
          name,
          creator,
          ...(artists.length > 1 ? { artistNames: artists } : {}),
          durationSeconds,
          source: 'spotify',
          catalogSource: 'spotify',
          sourceLabel: 'Spotify · Músicas Curtidas',
          artworkUrl: maiorImagem(track.album?.images),
          externalUrl: `https://open.spotify.com/track/${track.id}`,
          ...(isrc ? { isrc } : {}),
          ...(typeof entry?.added_at === 'string' && entry.added_at ? { addedAt: entry.added_at } : {}),
          position,
          streamUrl: `resolve:${isrc || track.id}`,
          playbackType: 'youtube-resolve',
          fullOnly: true,
        });
      }
      if (!data.next || (total !== null && offset + rawItems.length >= total)) break;
    }
    return {
      name: 'Músicas Curtidas · Spotify',
      provider: 'spotify',
      id: 'liked-tracks',
      total: total ?? items.length,
      items,
      tracks: items,
    };
  }

  function disconnect(requestCookie) {
    const id = cookieValue(requestCookie);
    if (sessions.delete(id)) persistSessions();
    return cookie('') + '; Max-Age=0';
  }
  const hasConfiguredClientId = /^[a-f0-9]{32}$/i.test(configuredClientId ?? '');
  return { begin, finish, token, connected, disconnect, listPlaylists, listSavedTracks, hasConfiguredClientId };
}
