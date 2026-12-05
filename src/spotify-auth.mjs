import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

const fail = message => Object.assign(new Error(message), { httpStatus: 401 });
const cookieName = 'roquetify_spotify';
const cookieValue = cookie => String(cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? '';
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookie = value => `${cookieName}=${value}; Path=/api/; HttpOnly; SameSite=Lax`;

// Tokens remain only in this server's memory. No keys/tokens go to browser JS,
// localStorage, backups, /providers, diagnostics or the authorization URL.
export function createSpotifyAuth({ clientId: configuredClientId = '', fetchImpl = (...args) => fetch(...args), now = Date.now } = {}) {
  const pending = new Map(), sessions = new Map();
  function originChecked(origin) {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) throw fail('Use http://127.0.0.1:PORTA para conectar o Spotify neste PC.');
    return origin;
  }
  function sweep() {
    for (const [id, entry] of pending) if (entry.deadline < now()) pending.delete(id);
    for (const [id, entry] of sessions) if (entry.deadline < now()) sessions.delete(id);
  }
  function begin({ origin, clientId = configuredClientId }) {
    originChecked(origin); sweep();
    if (!/^[a-f0-9]{32}$/i.test(clientId ?? '')) throw fail('Configure o Client ID público do aplicativo Spotify. Não use Client Secret.');
    if (pending.size >= 32 || sessions.size >= 32) throw fail('Há conexões demais em andamento. Desconecte uma sessão ou tente mais tarde.');
    const id = randomBytes(32).toString('hex'), state = randomBytes(32).toString('hex'), verifier = randomBytes(64).toString('base64url');
    const redirectUri = origin + '/api/spotify/callback';
    pending.set(state, { id, verifier, redirectUri, clientId, deadline: now() + 600000 });
    const params = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri,
      scope: 'playlist-read-private playlist-read-collaborative', state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
    return { url: 'https://accounts.spotify.com/authorize?' + params, cookie: cookie(id) + '; Max-Age=600' };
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
  async function finish({ origin, state, code, cookie: requestCookie }) {
    originChecked(origin); sweep();
    const entry = pending.get(state);
    pending.delete(state); // A failed or replayed callback never retains a verifier.
    if (!entry || entry.redirectUri !== origin + '/api/spotify/callback' || !equal(entry.id, cookieValue(requestCookie)) || typeof code !== 'string' || !code || code.length > 2048) throw fail('Autorização inválida ou expirada. Conecte novamente.');
    const data = await exchange({ grant_type: 'authorization_code', code, redirect_uri: entry.redirectUri, client_id: entry.clientId, code_verifier: entry.verifier });
    const id = randomBytes(32).toString('hex');
    sessions.set(id, { clientId: entry.clientId, accessToken: data.access_token, refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : '', expires: now() + data.expires_in * 1000, deadline: now() + 12 * 3600000 });
    return { cookie: cookie(id), connected: true };
  }
  function connected(requestCookie) { sweep(); return sessions.has(cookieValue(requestCookie)); }
  async function token(requestCookie) {
    sweep(); const id = cookieValue(requestCookie), entry = sessions.get(id);
    if (!entry) return null;
    entry.deadline = now() + 12 * 3600000; // Idle expiration, not an active-use time limit.
    if (entry.expires - now() > 30000) return entry.accessToken;
    if (!entry.refreshToken) { sessions.delete(id); return null; }
    entry.refreshing ??= (async () => {
      try {
        const data = await exchange({ grant_type: 'refresh_token', refresh_token: entry.refreshToken, client_id: entry.clientId });
        if (sessions.get(id) !== entry) return null;
        entry.accessToken = data.access_token; entry.expires = now() + data.expires_in * 1000;
        if (typeof data.refresh_token === 'string' && data.refresh_token) entry.refreshToken = data.refresh_token;
        return entry.accessToken;
      } catch { sessions.delete(id); return null; }
      finally { entry.refreshing = null; }
    })();
    return entry.refreshing;
  }
  function disconnect(requestCookie) { sessions.delete(cookieValue(requestCookie)); return cookie('') + '; Max-Age=0'; }
  return { begin, finish, token, connected, disconnect };
}
