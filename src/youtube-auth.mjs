import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'roquetify_yt_session';
const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_ACTIVE_ENTRIES = 32;
const MAX_PLAYLISTS = 50;
const MAX_HTML_BYTES = 8 * 1024 * 1024;
const MAX_WALK_NODES = 25000;
const FETCH_TIMEOUT_MS = 8000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

const fail = (message, httpStatus = 400, code = 'YOUTUBE_AUTH_ERROR') =>
  Object.assign(new Error(message), { httpStatus, code });

function readSessionCookie(cookieHeader) {
  const parts = String(cookieHeader ?? '').split(';');
  const prefix = `${COOKIE_NAME}=`;
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length);
  }
  return '';
}

function buildCookie(value, expired = false) {
  const base = `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Lax; Path=/`;
  return expired ? `${base}; Max-Age=0` : base;
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function validateLoopbackOrigin(origin) {
  if (typeof origin !== 'string' || !origin) {
    throw fail('Use um endereço local (127.0.0.1, localhost ou [::1]) para conectar o YouTube neste PC.', 400, 'INVALID_ORIGIN');
  }
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw fail('Use um endereço local (127.0.0.1, localhost ou [::1]) para conectar o YouTube neste PC.', 400, 'INVALID_ORIGIN');
  }
  if (url.origin !== origin || url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) {
    throw fail('Use um endereço local (127.0.0.1, localhost ou [::1]) para conectar o YouTube neste PC.', 400, 'INVALID_ORIGIN');
  }
  return origin;
}

function safeHttpsUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  const candidate = raw.startsWith('//') ? `https:${raw}` : raw;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

function pickBestThumbnail(list) {
  if (!Array.isArray(list) || !list.length) return '';
  let bestUrl = '';
  let bestWidth = -1;
  for (const item of list) {
    const url = safeHttpsUrl(item?.url);
    if (!url) continue;
    const width = Number.isFinite(Number(item?.width)) ? Number(item.width) : 0;
    if (width >= bestWidth) {
      bestWidth = width;
      bestUrl = url;
    }
  }
  return bestUrl;
}

function readYtText(field) {
  if (typeof field === 'string') return field.trim();
  if (!field || typeof field !== 'object') return '';
  if (typeof field.simpleText === 'string') return field.simpleText.trim();
  if (typeof field.content === 'string') return field.content.trim();
  if (Array.isArray(field.runs)) {
    return field.runs.map((run) => (typeof run?.text === 'string' ? run.text : '')).join('').trim();
  }
  return '';
}

function parseItemCount(value) {
  if (Number.isSafeInteger(value) && value >= 0) return value;
  const text = typeof value === 'string' ? value : readYtText(value);
  const match = text.match(/(\d+(?:[.,]\d{3})*)/);
  if (!match) return 0;
  const parsed = Number(match[1].replace(/[.,]/g, ''));
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function normalizePlaylistId(raw) {
  let id = typeof raw === 'string' ? raw.trim() : '';
  if (id.startsWith('VL') && id.length > 4) id = id.slice(2);
  return /^[A-Za-z0-9_-]{2,128}$/.test(id) ? id : '';
}

/**
 * Pure parser for YouTube channel inputs:
 * - `@handle`
 * - `UC...` channel ID
 * - `https://www.youtube.com/@handle(/playlists)`
 * - `https://www.youtube.com/channel/UC...(/playlists)`
 * - `https://www.youtube.com/c/<custom>` or `/user/<username>`
 */
export function parseYouTubeChannelInput(raw) {
  const input = typeof raw === 'string' ? raw.trim() : '';
  if (!input || input.length > 512 || /[\r\n]/.test(input)) return null;

  if (input.startsWith('@')) {
    const match = input.match(/^@([A-Za-z0-9._-]{2,64})$/);
    if (!match || /^\.{1,2}$/.test(match[1])) return null;
    const handle = `@${match[1]}`;
    return {
      type: 'handle',
      value: handle,
      handle,
      channelId: null,
      path: `/${handle}`,
      playlistsUrl: `https://www.youtube.com/${handle}/playlists`
    };
  }

  if (/^UC[A-Za-z0-9_-]{10,64}$/.test(input)) {
    return {
      type: 'channelId',
      value: input,
      handle: null,
      channelId: input,
      path: `/channel/${input}`,
      playlistsUrl: `https://www.youtube.com/channel/${input}/playlists`
    };
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.port || !YOUTUBE_HOSTS.has(url.hostname)) {
    return null;
  }

  const handleMatch = url.pathname.match(/^\/@([A-Za-z0-9._-]{2,64})(?:\/playlists)?\/?$/);
  if (handleMatch && !/^\.{1,2}$/.test(handleMatch[1])) {
    const handle = `@${handleMatch[1]}`;
    return {
      type: 'handle',
      value: handle,
      handle,
      channelId: null,
      path: `/${handle}`,
      playlistsUrl: `https://www.youtube.com/${handle}/playlists`
    };
  }

  const channelMatch = url.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{10,64})(?:\/playlists)?\/?$/);
  if (channelMatch) {
    const channelId = channelMatch[1];
    return {
      type: 'channelId',
      value: channelId,
      handle: null,
      channelId,
      path: `/channel/${channelId}`,
      playlistsUrl: `https://www.youtube.com/channel/${channelId}/playlists`
    };
  }

  const legacyMatch = url.pathname.match(/^\/(c|user)\/([A-Za-z0-9._-]{2,64})(?:\/playlists)?\/?$/);
  if (legacyMatch && !/^\.{1,2}$/.test(legacyMatch[2])) {
    const kind = legacyMatch[1];
    const name = legacyMatch[2];
    return {
      type: kind === 'c' ? 'custom' : 'user',
      value: name,
      handle: null,
      channelId: null,
      path: `/${kind}/${name}`,
      playlistsUrl: `https://www.youtube.com/${kind}/${name}/playlists`
    };
  }

  return null;
}

/**
 * Linear-time, string-aware JSON object extractor for `ytInitialData`.
 * Avoids regex backtracking on large HTML pages.
 */
function extractYtInitialData(html) {
  if (typeof html !== 'string' || !html) return null;
  const markers = [
    'var ytInitialData',
    'window["ytInitialData"]',
    "window['ytInitialData']",
    'ytInitialData'
  ];

  for (const marker of markers) {
    let searchFrom = 0;
    while (searchFrom < html.length) {
      const idx = html.indexOf(marker, searchFrom);
      if (idx === -1) break;
      searchFrom = idx + marker.length;
      if (marker === 'ytInitialData' && idx > 0 && /[A-Za-z0-9_$]/.test(html[idx - 1])) continue;

      let pos = searchFrom;
      while (pos < html.length && (html[pos] === ' ' || html[pos] === '\t' || html[pos] === '\r' || html[pos] === '\n')) {
        pos += 1;
      }
      if (html[pos] !== '=') continue;
      pos += 1;
      while (pos < html.length && (html[pos] === ' ' || html[pos] === '\t' || html[pos] === '\r' || html[pos] === '\n')) {
        pos += 1;
      }
      if (html[pos] !== '{') continue;

      const start = pos;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = start; i < html.length; i += 1) {
        const ch = html[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
        } else if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          depth += 1;
        } else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              const parsed = JSON.parse(html.slice(start, i + 1));
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
            } catch {
              break;
            }
            break;
          }
        }
      }
    }
  }
  return null;
}

function mapApiPlaylist(item) {
  const id = normalizePlaylistId(item?.id);
  if (!id) return null;
  const snippet = item?.snippet ?? {};
  const thumbs = snippet.thumbnails ?? {};
  const thumbnailUrl = safeHttpsUrl(
    thumbs.maxres?.url ?? thumbs.standard?.url ?? thumbs.high?.url ?? thumbs.medium?.url ?? thumbs.default?.url ?? ''
  );
  const rawCount = Number(item?.contentDetails?.itemCount);
  const itemCount = Number.isSafeInteger(rawCount) && rawCount >= 0 ? rawCount : 0;
  const privacy = typeof item?.status?.privacyStatus === 'string' && item.status.privacyStatus.trim()
    ? item.status.privacyStatus.trim()
    : 'public';
  return {
    id,
    title: String(snippet.title ?? '').trim() || 'Playlist sem título',
    itemCount,
    thumbnailUrl,
    privacy,
    url: `https://www.youtube.com/playlist?list=${id}`
  };
}

function mapGridOrPlaylistRenderer(renderer) {
  const id = normalizePlaylistId(renderer?.playlistId);
  if (!id) return null;
  const title = readYtText(renderer?.title) || 'Playlist sem título';
  const itemCount = parseItemCount(
    renderer?.videoCount ?? renderer?.videoCountText ?? renderer?.videoCountShortText ?? ''
  );
  const thumbList = renderer?.thumbnail?.thumbnails ?? renderer?.thumbnails?.[0]?.thumbnails ?? [];
  const thumbnailUrl = pickBestThumbnail(thumbList);
  return {
    id,
    title,
    itemCount,
    thumbnailUrl,
    privacy: 'public',
    url: `https://www.youtube.com/playlist?list=${id}`
  };
}

function mapLockupViewModel(lockup) {
  if (!lockup || typeof lockup !== 'object') return null;
  const contentType = String(lockup.contentType ?? '');
  const onTap = lockup.rendererContext?.commandContext?.onTap?.innertubeCommand ?? {};
  const watchPlaylistId = onTap.watchEndpoint?.playlistId ?? '';
  const browseId = typeof onTap.browseEndpoint?.browseId === 'string' ? onTap.browseEndpoint.browseId : '';
  const isPlaylistLike = contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST'
    || contentType === 'LOCKUP_CONTENT_TYPE_PODCAST'
    || Boolean(watchPlaylistId)
    || browseId.startsWith('VL');
  if (!isPlaylistLike) return null;

  const id = normalizePlaylistId(watchPlaylistId || lockup.contentId || (browseId.startsWith('VL') ? browseId : ''));
  if (!id) return null;

  const meta = lockup.metadata?.lockupMetadataViewModel ?? {};
  const title = readYtText(meta.title) || 'Playlist sem título';

  let itemCount = 0;
  const primaryThumb = lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel
    ?? lockup.contentImage?.thumbnailViewModel
    ?? {};
  const overlays = Array.isArray(primaryThumb.overlays) ? primaryThumb.overlays : [];
  for (const overlay of overlays) {
    const badges = overlay?.thumbnailOverlayBadgeViewModel?.thumbnailBadges;
    if (!Array.isArray(badges)) continue;
    for (const badge of badges) {
      const text = readYtText(badge?.thumbnailBadgeViewModel?.text);
      const count = parseItemCount(text);
      if (count > 0) {
        itemCount = count;
        break;
      }
    }
    if (itemCount > 0) break;
  }

  const thumbnailUrl = pickBestThumbnail(primaryThumb.image?.sources ?? []);
  if (itemCount === 0) {
    const rows = meta.metadata?.contentMetadataViewModel?.metadataRows;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const parts = Array.isArray(row?.metadataParts) ? row.metadataParts : [];
        for (const part of parts) {
          const text = readYtText(part?.text);
          if (/(?:v[ií]deo|faixa|track|m[uú]sica|song|item)/i.test(text)) {
            const count = parseItemCount(text);
            if (count > 0) {
              itemCount = count;
              break;
            }
          }
        }
        if (itemCount > 0) break;
      }
    }
  }
  return {
    id,
    title,
    itemCount,
    thumbnailUrl,
    privacy: 'public',
    url: `https://www.youtube.com/playlist?list=${id}`
  };
}

function extractPlaylistsFromYtInitialData(data) {
  const channelTitle = readYtText(data?.metadata?.channelMetadataRenderer?.title)
    || readYtText(data?.header?.c4TabbedHeaderRenderer?.title)
    || readYtText(data?.header?.pageHeaderRenderer?.pageTitle)
    || null;

  const items = [];
  const seen = new Set();
  const stack = [data];
  let visited = 0;

  while (stack.length && items.length < MAX_PLAYLISTS && visited < MAX_WALK_NODES) {
    const current = stack.pop();
    visited += 1;
    if (!current || typeof current !== 'object') continue;

    if (Array.isArray(current)) {
      for (let i = current.length - 1; i >= 0; i -= 1) {
        const entry = current[i];
        if (entry && typeof entry === 'object') stack.push(entry);
      }
      continue;
    }

    let mapped = null;
    if (current.gridPlaylistRenderer) {
      mapped = mapGridOrPlaylistRenderer(current.gridPlaylistRenderer);
    } else if (current.playlistRenderer) {
      mapped = mapGridOrPlaylistRenderer(current.playlistRenderer);
    } else if (current.lockupViewModel) {
      mapped = mapLockupViewModel(current.lockupViewModel);
    }

    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      items.push(mapped);
    }

    const keys = Object.keys(current);
    for (let i = keys.length - 1; i >= 0; i -= 1) {
      const key = keys[i];
      if (key === 'gridPlaylistRenderer' || key === 'playlistRenderer' || key === 'lockupViewModel') continue;
      const child = current[key];
      if (child && typeof child === 'object') stack.push(child);
    }
  }

  return { channelTitle, items };
}

// Tokens and client secrets live strictly in server RAM for the active session
// or pending PKCE exchange and are never persisted to disk or exposed to JS.
export function createYouTubeAuth({ fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  const pending = new Map();
  const sessions = new Map();

  function sweep() {
    const current = now();
    for (const [stateKey, entry] of pending) {
      if (entry.expiresAt < current) pending.delete(stateKey);
    }
    for (const [sessionId, session] of sessions) {
      if (session.expiresAt <= current) sessions.delete(sessionId);
    }
  }

  function getActiveSession(cookieHeader) {
    sweep();
    const sessionId = readSessionCookie(cookieHeader);
    if (!sessionId) return null;
    const session = sessions.get(sessionId);
    if (!session) return null;
    if (session.expiresAt <= now()) {
      sessions.delete(sessionId);
      return null;
    }
    return session;
  }

  function status(cookieHeader, origin = '') {
    const redirectUri = origin ? `${validateLoopbackOrigin(origin)}/api/youtube/callback` : '';
    const session = getActiveSession(cookieHeader);
    return {
      connected: Boolean(session),
      redirectUri,
      channelTitle: session?.channelTitle ?? null
    };
  }

  function start({ clientId, clientSecret = '', origin } = {}) {
    const validOrigin = validateLoopbackOrigin(origin);
    sweep();

    const cleanClientId = typeof clientId === 'string' ? clientId.trim() : '';
    if (cleanClientId.length < 12 || /\s/.test(cleanClientId)) {
      throw fail('Configure um Client ID válido do Google OAuth (mínimo de 12 caracteres).', 400, 'INVALID_CLIENT_ID');
    }

    if (clientSecret !== undefined && clientSecret !== null && typeof clientSecret !== 'string') {
      throw fail('O Client Secret do Google precisa ser texto.', 400, 'INVALID_CLIENT_SECRET');
    }
    const cleanClientSecret = typeof clientSecret === 'string' ? clientSecret.trim() : '';
    if (/[\r\n]/.test(cleanClientSecret)) {
      throw fail('O Client Secret informado contém caracteres inválidos.', 400, 'INVALID_CLIENT_SECRET');
    }

    if (pending.size >= MAX_ACTIVE_ENTRIES || sessions.size >= MAX_ACTIVE_ENTRIES) {
      throw fail('Há conexões demais em andamento. Desconecte uma sessão ou tente mais tarde.', 429, 'TOO_MANY_SESSIONS');
    }

    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const state = randomBytes(18).toString('base64url');
    const sessionId = randomBytes(32).toString('base64url');
    const redirectUri = `${validOrigin}/api/youtube/callback`;

    pending.set(state, {
      sessionId,
      codeVerifier,
      clientId: cleanClientId,
      clientSecret: cleanClientSecret,
      redirectUri,
      expiresAt: now() + PENDING_TTL_MS
    });

    const params = new URLSearchParams({
      client_id: cleanClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.readonly',
      code_challenge_method: 'S256',
      code_challenge: codeChallenge,
      state,
      access_type: 'online',
      prompt: 'select_account'
    });

    return {
      authorizeUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
      cookie: buildCookie(sessionId)
    };
  }

  async function callback({ code, state, error, cookieHeader } = {}) {
    sweep();

    const stateKey = typeof state === 'string' ? state : '';
    const entry = stateKey ? pending.get(stateKey) : undefined;
    if (stateKey) pending.delete(stateKey); // Single-use: never retain verifier or secret after callback.

    if (error) {
      throw fail('Autorização do Google cancelada ou recusada.', 401, 'OAUTH_DENIED');
    }

    const cookieSessionId = readSessionCookie(cookieHeader);
    if (
      !entry
      || entry.expiresAt < now()
      || !cookieSessionId
      || !safeEqual(entry.sessionId, cookieSessionId)
      || typeof code !== 'string'
      || !code.trim()
      || code.length > 2048
    ) {
      throw fail('Autorização do YouTube inválida ou expirada. Inicie a conexão novamente.', 401, 'INVALID_CALLBACK');
    }

    const bodyParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code.trim(),
      client_id: entry.clientId,
      redirect_uri: entry.redirectUri,
      code_verifier: entry.codeVerifier
    });
    if (entry.clientSecret) {
      bodyParams.set('client_secret', entry.clientSecret);
    }

    let tokenData;
    try {
      const response = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json'
        },
        body: bodyParams,
        redirect: 'error',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!response.ok) throw new Error();
      tokenData = await response.json();
      const expiresIn = Number(tokenData?.expires_in);
      if (
        typeof tokenData?.access_token !== 'string'
        || !tokenData.access_token
        || /[\r\n]/.test(tokenData.access_token)
        || !Number.isFinite(expiresIn)
        || expiresIn <= 0
      ) {
        throw new Error();
      }
    } catch {
      throw fail(
        'Não foi possível autorizar o YouTube. Confira o Client ID, o endereço de retorno e tente novamente.',
        401,
        'TOKEN_EXCHANGE_FAILED'
      );
    }

    const accessToken = tokenData.access_token;
    const expiresAt = now() + (Number(tokenData.expires_in) - 60) * 1000;

    let channelTitle = null;
    try {
      const channelResponse = await fetchImpl(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
        {
          method: 'GET',
          headers: {
            authorization: `Bearer ${accessToken}`,
            accept: 'application/json'
          },
          redirect: 'error',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
        }
      );
      if (channelResponse.ok) {
        const channelJson = await channelResponse.json();
        const title = String(channelJson?.items?.[0]?.snippet?.title ?? '').trim();
        if (title) channelTitle = title;
      }
    } catch {
      // Best-effort profile lookup: failure must not break OAuth login.
    }

    sessions.set(entry.sessionId, { accessToken, expiresAt, channelTitle });
    return { ok: true, channelTitle };
  }

  function token(cookieHeader) {
    const session = getActiveSession(cookieHeader);
    return session ? session.accessToken : null;
  }

  function disconnect(cookieHeader) {
    const sessionId = readSessionCookie(cookieHeader);
    if (sessionId) {
      sessions.delete(sessionId);
      for (const [stateKey, entry] of pending) {
        if (safeEqual(entry.sessionId, sessionId)) pending.delete(stateKey);
      }
    }
    return { ok: true, cookie: buildCookie('', true) };
  }

  async function fetchYouTubeApiJson(url, headers = {}) {
    let response;
    try {
      response = await fetchImpl(url.href, {
        method: 'GET',
        headers: { accept: 'application/json', ...headers },
        redirect: 'error',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
    } catch {
      throw fail('Não foi possível consultar as playlists do YouTube agora.', 502, 'UPSTREAM_FAILURE');
    }

    if (!response.ok) {
      if (response.status === 401) {
        throw fail('Autorização do YouTube expirada ou recusada. Conecte novamente.', 401, 'UPSTREAM_401');
      }
      if (response.status === 403 || response.status === 429) {
        throw fail('Limite ou permissão da API do YouTube atingido. Tente novamente depois.', response.status, `UPSTREAM_${response.status}`);
      }
      if (response.status === 404) {
        throw fail('Canal ou playlists do YouTube não encontrados.', 404, 'UPSTREAM_404');
      }
      throw fail(`O YouTube recusou a consulta de playlists (HTTP ${response.status}).`, 502, `UPSTREAM_${response.status}`);
    }

    try {
      const data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
      return data;
    } catch {
      throw fail('Resposta inválida recebida da API do YouTube.', 502, 'INVALID_RESPONSE');
    }
  }

  async function listPlaylists({ cookieHeader = '', apiKey = '', channelQuery = '' } = {}) {
    const cleanQuery = typeof channelQuery === 'string' ? channelQuery.trim() : '';
    const cleanApiKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (/[\r\n]/.test(cleanApiKey)) {
      throw fail('A chave da API do YouTube contém caracteres inválidos.', 400, 'INVALID_API_KEY');
    }

    // Path A: authenticated OAuth user playlists (`mine=true`)
    if (!cleanQuery) {
      const session = getActiveSession(cookieHeader);
      if (!session) {
        throw fail(
          'Conecte sua conta do YouTube ou informe um canal público (@handle, ID UC... ou link) para listar playlists.',
          401,
          'AUTH_OR_CHANNEL_REQUIRED'
        );
      }
      const url = new URL('https://www.googleapis.com/youtube/v3/playlists');
      url.search = new URLSearchParams({
        part: 'snippet,contentDetails,status',
        mine: 'true',
        maxResults: String(MAX_PLAYLISTS)
      });
      const data = await fetchYouTubeApiJson(url, { authorization: `Bearer ${session.accessToken}` });
      const rawItems = Array.isArray(data.items) ? data.items : [];
      const items = rawItems.map(mapApiPlaylist).filter(Boolean).slice(0, MAX_PLAYLISTS);
      return {
        mode: 'oauth',
        channelTitle: session.channelTitle,
        items
      };
    }

    // Path B: public channel query (`@handle`, `UC...`, or channel URL)
    const parsed = parseYouTubeChannelInput(cleanQuery);
    if (!parsed) {
      throw fail('Informe um canal válido do YouTube (@handle, ID UC... ou link do canal).', 400, 'INVALID_CHANNEL');
    }

    // Path B1: API key lookup when provided and resolvable via Data API
    if (cleanApiKey && (parsed.type === 'channelId' || parsed.type === 'handle' || parsed.type === 'user')) {
      let channelId = parsed.channelId;
      let channelTitle = null;

      if (!channelId) {
        const lookupUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        const params = { part: 'id,snippet', key: cleanApiKey };
        if (parsed.type === 'handle') params.forHandle = parsed.handle;
        else params.forUsername = parsed.value;
        lookupUrl.search = new URLSearchParams(params);
        const channelData = await fetchYouTubeApiJson(lookupUrl);
        const first = channelData?.items?.[0];
        channelId = typeof first?.id === 'string' ? first.id : '';
        channelTitle = String(first?.snippet?.title ?? '').trim() || null;
        if (!/^UC[A-Za-z0-9_-]{10,64}$/.test(channelId)) {
          throw fail('Canal do YouTube não encontrado.', 404, 'CHANNEL_NOT_FOUND');
        }
      }

      const listUrl = new URL('https://www.googleapis.com/youtube/v3/playlists');
      listUrl.search = new URLSearchParams({
        part: 'snippet,contentDetails',
        channelId,
        maxResults: String(MAX_PLAYLISTS),
        key: cleanApiKey
      });
      const data = await fetchYouTubeApiJson(listUrl);
      const rawItems = Array.isArray(data.items) ? data.items : [];
      const items = rawItems.map(mapApiPlaylist).filter(Boolean).slice(0, MAX_PLAYLISTS);
      return {
        mode: 'api-key',
        channelQuery: cleanQuery,
        channelTitle,
        items
      };
    }

    // Path B2: zero-login, zero-API-key public channel HTML (`ytInitialData`)
    let response;
    try {
      response = await fetchImpl(parsed.playlistsUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
          cookie: 'CONSENT=YES+cb'
        }
      });
    } catch {
      throw fail('Não foi possível carregar as playlists públicas deste canal no YouTube.', 502, 'UPSTREAM_FAILURE');
    }

    if (response.url) {
      try {
        const finalUrl = new URL(response.url);
        if (finalUrl.protocol !== 'https:' || !YOUTUBE_HOSTS.has(finalUrl.hostname)) {
          throw fail('Redirecionamento inesperado ao consultar o canal do YouTube.', 502, 'UNSAFE_REDIRECT');
        }
      } catch (err) {
        if (err?.code === 'UNSAFE_REDIRECT') throw err;
      }
    }

    if (!response.ok) {
      if (response.status === 404) {
        throw fail('Canal do YouTube não encontrado.', 404, 'CHANNEL_NOT_FOUND');
      }
      throw fail(`O YouTube recusou a página pública do canal (HTTP ${response.status}).`, 502, `UPSTREAM_${response.status}`);
    }

    let html;
    try {
      html = await response.text();
    } catch {
      throw fail('Não foi possível ler a página pública do canal do YouTube.', 502, 'INVALID_RESPONSE');
    }

    if (html.length > MAX_HTML_BYTES) {
      throw fail('A resposta da página pública do canal excedeu o limite esperado.', 502, 'INVALID_RESPONSE');
    }

    const initialData = extractYtInitialData(html);
    if (!initialData) {
      throw fail('Não foi possível interpretar as playlists públicas deste canal do YouTube.', 502, 'INVALID_RESPONSE');
    }

    const { channelTitle, items } = extractPlaylistsFromYtInitialData(initialData);
    return {
      mode: 'public-channel',
      channelQuery: cleanQuery,
      channelTitle,
      items
    };
  }

  return { status, start, callback, token, disconnect, listPlaylists };
}
