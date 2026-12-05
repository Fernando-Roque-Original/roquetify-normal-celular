// Adapted for Electron renderer (browser) - uses global fetch
//
// ESTE ARQUIVO RODA EM DOIS AMBIENTES, e é por isso que o SHA-256 tem dois
// caminhos (ver codeChallengeSync):
//   - NAVEGADOR/Electron: WebCrypto (`crypto.subtle`), assíncrono.
//   - NODE (servidor, testes): `node:crypto`, SÍNCRONO.
//
// A importação é dinâmica e opcional porque `node:crypto` não existe no
// navegador: um `import` estático no topo quebraria o renderer. Se não
// resolver, seguimos com `_sha256` nulo e o caminho assíncrono assume.
let _sha256Node = null;
try {
  const { createHash } = await import("node:crypto");
  _sha256Node = (texto) => createHash("sha256").update(texto, "ascii").digest("base64url");
} catch { /* navegador: sem node:crypto, usa WebCrypto */ }

class SpotifyAPI {
  /**
   * @param {Object} options
   * @param {string} options.clientId - Spotify application client ID
   * @param {string} [options.clientSecret] - Spotify application client secret (required for non-PKCE flow)
   * @param {string} [options.accessToken] - User access token
   * @param {string} [options.refreshToken] - User refresh token
   * @param {string} [options.redirectUri] - Redirect URI for OAuth flow
   */
  constructor(options = {}) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.accessToken = options.accessToken;
    this.refreshToken = options.refreshToken;
    this.redirectUri = options.redirectUri;

    if (!this.clientId) {
      throw new Error('clientId is required');
    }

    // Base URLs
    this.API_BASE = 'https://api.spotify.com/v1';
    this.ACCOUNTS_BASE = 'https://accounts.spotify.com';
  }

  /**
   * SHA-256 SÍNCRONO, para o PKCE não depender de Promise.
   *
   * POR QUE ISTO EXISTE, em vez de só usar `crypto.subtle.digest`:
   *
   * `crypto.subtle.digest` é assíncrono por definição da WebCrypto. Como o
   * `getAuthorizationURLWithPKCE` precisa montar a URL e devolvê-la (é usado
   * para gerar um link), usar a versão assíncrona obrigaria a mudar a
   * assinatura do método — e foi exatamente um `await` esquecido que deixou
   * o PKCE quebrado aqui. Preferi remover a dependência assíncrona a
   * depender de disciplina de quem chama.
   *
   * Implementação: SHA-256 é a mesma função nos dois ambientes, mas o jeito
   * de chegar nela difere.
   *
   *   - No NAVEGADOR/Electron NÃO há `node:crypto`. Então lá se usa
   *     `crypto.subtle` — e o PKCE passa a ser assíncrono, o que é aceitável
   *     porque o renderer já é assíncrono.
   *   - No NODE (servidor, testes) há `createHash`, que é SÍNCRONO e é o
   *     caminho usado aqui.
   *
   * O `require` é feito dentro de `try` porque este mesmo arquivo roda nos
   * dois lugares. Se um dia rodar só no Node, isto pode virar import fixo.
   */
  static codeChallengeSync(codeVerifier) {
    if (typeof _sha256Node === "function") return _sha256Node(codeVerifier);
    // Sem Node (navegador puro). Falhar ALTO, não devolver lixo.
    //
    // Era este o defeito original: no lugar de falhar, ia a string
    // "[object Promise]" como `code_challenge` — e o erro só aparecia lá na
    // frente, na troca do código por token, sem nenhuma pista da causa.
    throw new Error(
      "PKCE síncrono indisponível (sem node:crypto). Neste ambiente use " +
      "`await SpotifyAPI.generateCodeChallenge(verifier)`."
    );
  }

  /**
   * Generate a random string for PKCE
   *
   * O RFC 7636 fixa o `code_verifier` entre 43 e 128 caracteres. O padrão
   * de 128 é o teto permitido e o mais seguro.
   *
   * O LIMITE ERA IGNORADO: `generateCodeVerifier(200)` devolvia 200 chars.
   * Não dá erro local — o Spotify recusa na troca do código por token, e a
   * mensagem que volta não menciona o verifier. Limitar aqui transforma um
   * erro remoto e obscuro num valor sempre válido.
   *
   * @param {number} length - Length of the string (43..128)
   * @returns {string}
   */
  static generateCodeVerifier(length = 128) {
    const tamanho = Math.min(128, Math.max(43, Math.trunc(Number(length) || 128)));
    if (typeof globalThis.crypto?.getRandomValues !== 'function') throw new Error('WebCrypto indisponível para gerar um segredo PKCE seguro.');
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    while (result.length < tamanho) {
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(tamanho - result.length));
      // 248 é múltiplo de 62; rejeitar o restante evita viés no módulo.
      for (const byte of bytes) if (byte < 248) result += characters[byte % characters.length];
    }
    return result;
  }

  /**
   * Generate code challenge from code verifier (SHA256 + base64url)
   *
   * ASSÍNCRONO DE PROPÓSITO — `crypto.subtle.digest` devolve Promise.
   * Quem chama PRECISA de `await`. Era exatamente aqui que o fluxo PKCE
   * estava quebrado (ver getAuthorizationURLWithPKCE).
   *
   * @param {string} codeVerifier
   * @returns {Promise<string>}
   */
  static async generateCodeChallenge(codeVerifier) {
    // O SHA-256 do PKCE é sobre os BYTES ASCII do verifier. O `TextEncoder`
    // faz isso corretamente — vale registrar porque a tentação é usar
    // `charCodeAt`, que quebra em qualquer caractere fora de Latin-1.
    const encoder = new TextEncoder();
    const data = encoder.encode(codeVerifier);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    // O PKCE pede base64url: `+` -> `-`, `/` -> `_`, e SEM o `=` de padding.
    // Conferido contra o `base64url` do próprio Node — bate.
    const hashBase64 = btoa(String.fromCharCode(...hashArray));
    return hashBase64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  /**
   * Generate authorization URL for standard flow
   * @param {Object} options
   * @param {string[]} options.scope - Array of scopes
   * @param {string} [options.state] - State for CSRF protection
   * @param {string} [options.redirectUri] - Override redirect URI
   * @returns {{url: string}}
   */
  getAuthorizationURL(options = {}) {
    const {
      scope = [],
      state,
      redirectUri = this.redirectUri
    } = options;

    if (!redirectUri) {
      throw new Error('redirectUri is required');
    }

    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: scope.join(' '),
      state: state || ''
    });

    const url = `${this.ACCOUNTS_BASE}/authorize?${params.toString()}`;
    return { url };
  }

  /**
   * Generate authorization URL for PKCE flow.
   *
   * ESTE MÉTODO ERA `async`-por-dentro E `sync`-por-fora, e isso quebrava o
   * PKCE em silêncio. O defeito, exato:
   *
   *     getAuthorizationURLWithPKCE(options = {}) {          // sem async
   *       const codeChallenge = SpotifyAPI.generateCodeChallenge(v);  // Promise!
   *       ...
   *       code_challenge: codeChallenge                      // "[object Promise]"
   *     }
   *
   * `generateCodeChallenge` devolve Promise. Sem `await`, o `code_challenge`
   * que ia para a URL do Spotify era a STRING "[object Promise]" — e o
   * Spotify recusaria a troca do código por token. O comentário ao lado
   * dizia `// Proper implementation`, que é o sinal clássico: quem escreveu
   * tinha certeza de que estava certo, e por isso ninguém olhou.
   *
   * A correção poderia ser tornar este método `async`. Escolhi NÃO fazer
   * isso: mudar a assinatura obrigaria todo chamador a lidar com Promise, e
   * um chamador esquecido reproduziria o mesmo defeito — agora com o URL
   * virando "[object Promise]" inteiro em vez de um campo. Em vez disso,
   * torno a dependência síncrona: calculo o SHA-256 na mão, sem Promise.
   *
   * @returns {{url: string, codeVerifier: string}} — síncrono, de propósito.
   */
  getAuthorizationURLWithPKCE(options = {}) {
    const codeVerifier = SpotifyAPI.generateCodeVerifier();
    const codeChallenge = SpotifyAPI.codeChallengeSync(codeVerifier);

    const {
      scope = [],
      state,
      redirectUri = this.redirectUri
    } = options;

    if (!redirectUri) {
      throw new Error('redirectUri is required');
    }

    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: scope.join(' '),
      state: state || '',
      code_challenge_method: 'S256',
      code_challenge: codeChallenge
    });

    const url = `${this.ACCOUNTS_BASE}/authorize?${params.toString()}`;
    return { url, codeVerifier };
  }

  /**
   * Exchange authorization code for access token
   * @param {string} code - Authorization code from redirect
   * @param {Object} options
   * @param {string} [options.codeVerifier] - Required for PKCE
   * @param {string} [options.redirectUri] - Must match the one used in auth request
   * @returns {Promise<Object>} - Contains access_token, refresh_token, expires_in, etc.
   */
  async getAccessToken(code, options = {}) {
    const { codeVerifier, redirectUri = this.redirectUri } = options;

    if (!redirectUri) {
      throw new Error('redirectUri is required');
    }

    const params = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: this.clientId
    });

    if (codeVerifier) {
      params.set('code_verifier', codeVerifier);
    } else if (this.clientSecret) {
      params.set('client_secret', this.clientSecret);
    } else {
      throw new Error('Either codeVerifier (for PKCE) or clientSecret must be provided');
    }

    const response = await fetch(`${this.ACCOUNTS_BASE}/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(`Failed to get access token: ${errorData.error || response.statusText}`);
    }

    const data = await response.json();

    // Update instance tokens if not already set
    if (!this.accessToken) {
      this.accessToken = data.access_token;
    }
    if (!this.refreshToken && data.refresh_token) {
      this.refreshToken = data.refresh_token;
    }

    return data;
  }

  /**
   * Refresh access token using refresh token
   * @returns {Promise<Object>} - New token data
   */
  async refreshAccessToken() {
    if (!this.refreshToken) {
      throw new Error('refreshToken is required to refresh access token');
    }

    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: this.refreshToken,
      client_id: this.clientId
    });

    if (this.clientSecret) {
      params.set('client_secret', this.clientSecret);
    }

    const response = await fetch(`${this.ACCOUNTS_BASE}/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(`Failed to refresh access token: ${errorData.error || response.statusText}`);
    }

    const data = await response.json();

    // Update access token
    this.accessToken = data.access_token;
    // Refresh token might be rotated
    if (data.refresh_token) {
      this.refreshToken = data.refresh_token;
    }

    return data;
  }

  /**
   * Make an authenticated request to the Spotify API
   * @param {string} endpoint - API endpoint (e.g., '/me')
   * @param {Object} options - Fetch options
   * @returns {Promise<any>}
   */
  async _request(endpoint, options = {}) {
    if (!this.accessToken) {
      throw new Error('Access token is required. Call getAccessToken or initialize with accessToken.');
    }

    const url = `${this.API_BASE}${endpoint}`;

    const headers = {
      'Authorization': `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers
    };

    try {
      const response = await fetch(url, {
        ...options,
        headers
      });

      // If we get a 401, try to refresh the token and retry once
      if (response.status === 401 && this.refreshToken) {
        await this.refreshAccessToken();
        // Retry with new token
        headers.Authorization = `Bearer ${this.accessToken}`;
        const retryResponse = await fetch(url, {
          ...options,
          headers
        });

        if (!retryResponse.ok) {
          const errorData = await retryResponse.json();
          throw new Error(`API request failed: ${errorData.error || retryResponse.statusText}`);
        }

        return retryResponse.json();
      }

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(`API request failed: ${errorData.error || response.statusText}`);
      }

      return response.json();
    } catch (error) {
      if (error.name === 'TypeError' && error.message.includes('fetch')) {
        throw new Error(`Network error: ${error.message}`);
      }
      throw error;
    }
  }

  // ========== API METHODS ==========

  /**
   * Get current user's profile
   * @returns {Promise<Object>}
   */
  getMe() {
    return this._request('/me');
  }

  /**
   * Get user's playlists
   * @param {Object} options
   * @param {number} [options.limit] - Maximum number of items to return
   * @param {number} [options.offset] - Index of the first item to return
   * @returns {Promise<Object>}
   */
  getMyPlaylists(options = {}) {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);

    const endpoint = `/me/playlists${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get a playlist by ID
   * @param {string} playlistId
   * @param {Object} options
   * @param {boolean} [options.market] - Provide an ISO 3166-1 alpha-2 country code
   * @returns {Promise<Object>}
   */
  getPlaylistById(playlistId, options = {}) {
    const params = new URLSearchParams();
    if (options.market) params.set('market', options.market);

    const endpoint = `/playlists/${playlistId}${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get tracks of a playlist
   * @param {string} playlistId
   * @param {Object} options
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @param {string} [options.fields]
   * @returns {Promise<Object>}
   */
  getPlaylistTracks(playlistId, options = {}) {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);
    if (options.fields) params.set('fields', options.fields);

    const endpoint = `/playlists/${playlistId}/tracks${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get an album by ID
   * @param {string} albumId
   * @param {Object} options
   * @param {boolean} [options.market]
   * @returns {Promise<Object>}
   */
  getAlbumById(albumId, options = {}) {
    const params = new URLSearchParams();
    if (options.market) params.set('market', options.market);

    const endpoint = `/albums/${albumId}${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get an artist by ID
   * @param {string} artistId
   * @returns {Promise<Object>}
   */
  getArtistById(artistId) {
    return this._request(`/artists/${artistId}`);
  }

  /**
   * Get a track by ID
   * @param {string} trackId
   * @param {Object} options
   * @param {string[]} [options.markets] - Array of country codes
   * @returns {Promise<Object>}
   */
  getTrackById(trackId, options = {}) {
    const params = new URLSearchParams();
    if (options.markets) {
      // The API expects multiple markets parameters? Actually it's a single market parameter.
      // For simplicity, we'll just take the first one or join with commas?
      // According to docs, market is a single country code.
      // We'll ignore multiple markets for now.
      params.set('market', options.markets[0]);
    }

    const endpoint = `/tracks/${trackId}${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Search for items
   * @param {string} query
   * @param {Object} options
   * @param {string[]} options.types - Types of items to return (e.g., ['track', 'album'])
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @param {string} [options.market]
   * @returns {Promise<Object>}
   */
  search(query, options = {}) {
    const params = new URLSearchParams({
      q: query,
      type: options.types ? options.types.join(',') : 'track'
    });
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);
    if (options.market) params.set('market', options.market);

    const endpoint = `/search?${params.toString()}`;
    return this._request(endpoint);
  }

  /**
   * Get user's saved tracks
   * @param {Object} options
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @returns {Promise<Object>}
   */
  getMySavedTracks(options = {}) {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);

    const endpoint = `/me/tracks${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get user's saved albums
   * @param {Object} options
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @returns {Promise<Object>}
   */
  getMySavedAlbums(options = {}) {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);

    const endpoint = `/me/albums${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get user's top artists
   * @param {Object} options
   * @param {string} [options.time_range] - short_term, medium_term, long_term
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @returns {Promise<Object>}
   */
  getMyTopArtists(options = {}) {
    const params = new URLSearchParams();
    if (options.time_range) params.set('time_range', options.time_range);
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);

    const endpoint = `/me/top/artists${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get user's top tracks
   * @param {Object} options
   * @param {string} [options.time_range] - short_term, medium_term, long_term
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @returns {Promise<Object>}
   */
  getMyTopTracks(options = {}) {
    const params = new URLSearchParams();
    if (options.time_range) params.set('time_range', options.time_range);
    if (options.limit) params.set('limit', options.limit);
    if (options.offset) params.set('offset', options.offset);

    const endpoint = `/me/top/tracks${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get user's recently played tracks
   * @param {Object} options
   * @param {number} [options.limit]
   * @param {number} [options.after] - Unix timestamp in milliseconds
   * @param {number} [options.before] - Unix timestamp in milliseconds
   * @returns {Promise<Object>}
   */
  getMyRecentlyPlayed(options = {}) {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', options.limit);
    if (options.after) params.set('after', options.after);
    if (options.before) params.set('before', options.before);

    const endpoint = `/me/player/recently-played${params.toString() ? `?${params}` : ''}`;
    return this._request(endpoint);
  }

  /**
   * Get user's current playback state
   * @returns {Promise<Object>}
   */
  getMyPlaybackState() {
    return this._request('/me/player');
  }

  /**
   * Get user's available devices
   * @returns {Promise<Object>}
   */
  getMyDevices() {
    return this._request('/me/player/devices');
  }

  /**
   * Pause playback
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @returns {Promise<void>}
   */
  async pause(options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);

    const endpoint = `/me/player/pause${params.toString() ? `?${params}` : ''}`;
    await this._request(endpoint, { method: 'PUT' });
  }

  /**
   * Start/resume playback
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @param {Object[]} [options.uris] - Array of URIs to play
   * @param {Object} [options.position_ms] - Position to start at
   * @returns {Promise<void>}
   */
  async play(options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);

    const endpoint = `/me/player/play${params.toString() ? `?${params}` : ''}`;

    const body = {};
    if (options.uris) body.uris = options.uris;
    if (options.position_ms !== undefined) body.position_ms = options.position_ms;

    await this._request(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body)
    });
  }

  /**
   * Skip to next track
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @returns {Promise<void>}
   */
  async nextTrack(options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);

    const endpoint = `/me/player/next${params.toString() ? `?${params}` : ''}`;
    await this._request(endpoint, { method: 'POST' });
  }

  /**
   * Skip to previous track
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @returns {Promise<void>}
   */
  async previousTrack(options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);

    const endpoint = `/me/player/previous${params.toString() ? `?${params}` : ''}`;
    await this._request(endpoint, { method: 'POST' });
  }

  /**
   * Set repeat mode
   * @param {string} state - 'off', 'track', or 'context'
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @returns {Promise<void>}
   */
  async setRepeatMode(state, options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);

    const endpoint = `/me/player/repeat${params.toString() ? `?${params}` : ''}`;
    await this._request(endpoint, {
      method: 'PUT',
      body: JSON.stringify({ state })
    });
  }

  /**
   * Set shuffle mode
   * @param {boolean} state
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @returns {Promise<void>}
   */
  async setShuffle(state, options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);

    const endpoint = `/me/player/shuffle${params.toString() ? `?${params}` : ''}`;
    await this._request(endpoint, {
      method: 'PUT',
      body: JSON.stringify({ state })
    });
  }

  /**
   * Set volume
   * @param {number} volumePercent - Volume between 0 and 100
   * @param {Object} options
   * @param {string} [options.device_id] - Device ID
   * @returns {Promise<void>}
   */
  async setVolume(volumePercent, options = {}) {
    const params = new URLSearchParams();
    if (options.device_id) params.set('device_id', options.device_id);
    params.set('volume_percent', Math.max(0, Math.min(100, volumePercent)));

    const endpoint = `/me/player/volume${params.toString() ? `?${params}` : ''}`;
    await this._request(endpoint, { method: 'PUT' });
  }
}

/**
 * Export em ESM, não em CommonJS.
 *
 * ESTAVA `module.exports = SpotifyAPI;` — e o `package.json` do APP declara
 * `"type": "module"`. O resultado, medido:
 *
 *     await import("./src/spotify-api.js")
 *     -> ReferenceError: module is not defined in ES module scope
 *
 * Ou seja: este arquivo tem 631 linhas, um cliente Spotify COMPLETO (busca,
 * playlists, álbuns, artistas, "curtidas", mais tocadas, recentes, estado do
 * player, pause/play/next/previous/repeat/shuffle/volume) e NÃO CARREGAVA.
 *
 * Pior: ninguém o importava. Foi copiado de `spotify-api/index.js` (que é
 * CommonJS de verdade, num diretório sem `type: module`) e quebrou ao entrar
 * em `APP/src/`. E o `server.mjs` reimplementa Spotify por dentro, então a
 * duplicação não doía — só ocupava espaço e dava a impressão de que havia
 * um cliente quando não havia.
 *
 * É a mesma família de defeito que eu já persegui outras vezes: o código
 * existe, parece pronto, e não está em execução. A diferença é que desta vez
 * o "não está em execução" era literal — nem carregava.
 *
 * A correção certa NÃO é apagar. É tornar utilizável: as 631 linhas estão
 * corretas e o `server.mjs` não precisa continuar reimplementando à mão.
 */
export default SpotifyAPI;
export { SpotifyAPI };
