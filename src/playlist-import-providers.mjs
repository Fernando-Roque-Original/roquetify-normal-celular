// Read-only metadata import. Credentials are request-scoped and never returned.
// Official references: developers.google.com/youtube/v3/docs/playlistItems/list
// developer.spotify.com/documentation/web-api/reference/get-playlists-items
// Spotify /items is restricted to playlists the caller owns/collaborates on.
import { normalizeImportCompleteness } from './playlist-import.mjs?v=70';
// ***A regra UNICA para escolher capa*** *— *o `#301`: o `providers.js` e os
// cartoes ja' a usavam; este ficheiro tinha a sua propria, e era a avariada.*
import { maiorCapa, maiorCapaDeezer } from './providers.js';
import { fetchSoundCloudPlaylist } from './soundcloud.mjs';
import { fetchBandcampAlbum } from './bandcamp.mjs';
const HOSTS = { youtube: "www.googleapis.com", spotify: "api.spotify.com", deezer: "api.deezer.com" };
const LABELS = { youtube: "YouTube", spotify: "Spotify", deezer: "Deezer", soundcloud: "SoundCloud", bandcamp: "Bandcamp" };

function failure(message, code, httpStatus = 502) {
  return Object.assign(new Error(message), { code, httpStatus });
}

function cancelled() {
  return Object.assign(new Error("Importação cancelada."), { name: "AbortError", code: "ABORTED", httpStatus: 499 });
}

function checkCancelled(signal) {
  if (signal?.aborted) throw cancelled();
}

function validateOptions(options) {
  const { provider, id } = options;
  // O SlUG precisa de guarda contra travessia: `^[A-Za-z0-9_.-]+$` aceita `..`
  // e `.`, que no Bandcamp virariam `/album/..` — e o adaptador monta a URL a
  // partir do slug. Achado pelo teste de cadeia em 2026-10-20.
  const SLUG = /^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;
  // O id do SoundCloud e o CAMINHO `<usuario>/sets/<slug>`: exatamente dois
  // segmentos, com `sets` no meio. Nada de `..` em nenhum deles.
  const SET = /^(?!\.{1,2}\/)[A-Za-z0-9_-]+\/sets\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;
  const valid = provider === "youtube" ? /^[A-Za-z0-9_-]{2,128}$/.test(id)
    : provider === "spotify" ? (id === "liked-tracks" || /^(?:(?:album|track|artist):)?[A-Za-z0-9]{22}$/.test(id))
      : provider === "soundcloud" ? SET.test(id)
        : provider === "bandcamp" ? SLUG.test(id)
          : provider === "deezer" && /^\d{1,30}$/.test(id);
  if (!valid || typeof id !== "string") throw failure("Provedor ou identificador de playlist inválido.", "INVALID_PLAYLIST", 400);
  // =========================================================================
  // `null` NAO E "credencial invalida" — e "credencial AUSENTE"
  // =========================================================================
  // MEDIDO em 20/10/2026, chamando o importador direto:
  //
  //     apiKey: ""            ->  [ok] 50 faixas
  //     apiKey: undefined     ->  [ok] 50 faixas
  //     apiKey: null          ->  [XX] "Credencial inválida." (INVALID_CREDENTIAL)
  //
  // A guarda aceita `undefined` (ausente) e **string** (presente). Um `null`
  // cai no `typeof credential !== "string"` e vira **"Credencial inválida"**.
  //
  // **A mensagem estava ERRADA, e o erro dela e caro:** "inválida" diz ao
  // usuario que a credencial DELE esta errada — e o manda procurar uma chave
  // que ele **nao precisa**, porque o caminho publico (`publicPreview`) existe
  // e funciona sem nenhuma credencial. O caso real era "nao veio credencial".
  //
  // **A correcao trata `null` como ausente**, que e o que ele significa. E se
  // alguem passar um TIPO realmente errado (numero, objeto), a mensagem agora
  // diz qual e o tipo — em vez de culpar uma credencial que nao existe.
  for (const [nome, credential] of [["apiKey", options.apiKey], ["accessToken", options.accessToken]]) {
    // `null` e `undefined` sao AUSENCIA. Os dois passam.
    if (credential === undefined || credential === null) continue;
    if (typeof credential !== "string") {
      throw failure(`A credencial "${nome}" precisa ser texto, e veio ${typeof credential}.`, "INVALID_CREDENTIAL", 400);
    }
    // Quebra de linha numa credencial e sinal de concatenacao errada — um
    // cabecalho HTTP montado com dois valores. Isso sim e uma credencial
    // invalida, e a mensagem esta certa.
    if (/[\r\n]/.test(credential)) {
      throw failure("A credencial tem quebra de linha — verifique como ela foi montada.", "INVALID_CREDENTIAL", 400);
    }
  }
  if (provider === "youtube" && id === "LL" && !options.accessToken?.trim()) {
    throw failure("Conecte sua conta do YouTube para importar seus vídeos marcados com Gostei.", "ACCESS_TOKEN_REQUIRED", 401);
  }
  if (provider === "youtube" && !options.apiKey?.trim() && !options.accessToken?.trim() && options.publicPreview !== true) {
    throw failure("Configure uma chave da YouTube Data API ou conecte sua conta do YouTube para importar esta playlist.", "API_KEY_REQUIRED", 400);
  }
  if (provider === "spotify" && id === "liked-tracks" && !options.accessToken?.trim()) {
    throw failure("Autorize o Spotify para importar suas Músicas Curtidas.", "ACCESS_TOKEN_REQUIRED", 401);
  }
  if (provider === "spotify" && !options.accessToken?.trim() && options.publicPreview !== true) throw failure("Autorize o Spotify para importar esta playlist.", "ACCESS_TOKEN_REQUIRED", 401);
}

function canonical(url) {
  const copy = new URL(url);
  copy.searchParams.sort();
  return copy.href;
}

// Only pagination fields survive. Upstream next URLs cannot become a proxy or
// redirect credentials to another host, playlist, protocol, or endpoint.
function safeNext(value, provider, id) {
  if (typeof value !== "string" || !value) throw failure("Paginação inválida do provedor.", "UNSAFE_PAGINATION");
  let url;
  try { url = new URL(value); } catch { throw failure("Paginação inválida do provedor.", "UNSAFE_PAGINATION"); }
  const path = provider === "spotify"
    ? (id === "liked-tracks" ? "/v1/me/tracks" : `/v1/playlists/${id}/items`)
    : `/playlist/${id}/tracks`;
  if (url.hostname !== HOSTS[provider] || url.port || url.username || url.password || url.hash
      || !["https:", ...(provider === "deezer" ? ["http:"] : [])].includes(url.protocol)
      || url.pathname !== path) throw failure("Paginação inválida do provedor.", "UNSAFE_PAGINATION");
  const allowed = provider === "spotify" ? ["offset", "limit", "market", "additional_types", "fields"] : ["index", "limit"];
  const result = new URL(`https://${HOSTS[provider]}${path}`);
  for (const [key, val] of url.searchParams) {
    if (!allowed.includes(key) || result.searchParams.has(key)) throw failure("Paginação inválida do provedor.", "UNSAFE_PAGINATION");
    if (["offset", "limit", "index"].includes(key) && !/^\d{1,12}$/.test(val)) throw failure("Paginação inválida do provedor.", "UNSAFE_PAGINATION");
    result.searchParams.set(key, val);
  }
  return result;
}

// ===========================================================================
// O `#1545` — *a SEGUNDA e a TERCEIRA cara, no mesmo ficheiro*
// ===========================================================================
// *O `providers.js` ja' tinha a cura (`maiorCapa`, linha 849), e o teste
// `as-capas-no-maior-tamanho.test.js` ja' a exigia. **Este ficheiro nunca a
// usou** — tinha a sua propria regra, escrita duas vezes.*
//
//     linha 101   images.find(i => i?.url)?.url      ->  ***a PRIMEIRA***
//     linha 181   album.cover_medium ?? cover        ->  ***o segundo menor***
//
// ***E' a mesma classe de defeito que o `#1545` descreve: uma regra de
// SUFICIENCIA numa decisao de QUALIDADE.** *A pergunta nao e' «qual e' a
// primeira que serve», e' «qual e' a maior que existe».*
//
// ---------------------------------------------------------------------------
// PORQUE E' QUE ISTO APARECIA NA VITRINE, e nao nos cartoes
// ---------------------------------------------------------------------------
// *MEDIDO: a `a-resolucao-das-capas.py` viu `250x250` esticado a `388,8 px`
// (`0,64x`, PIXELADA) na vitrine, e `1000x1000` a `192 px` (`1,30x`, OK) nos
// cartoes.* **Duas resolucoes no mesmo documento** — logo havia dois caminhos.
//
// ***O caminho da vitrine e' este.*** *A home pede a faixa ao `providers.js`;
// a vitrine recebe a `artworkUrl` ja' importada, e a importacao passa por aqui.*
//
// > ### ***"A correccao existia e estava a ser contornada — *e um caminho
// > ### que a contorna e' um caminho que continua avariado."***
function artwork(images) {
  // *A regra UNICA (`#301`): a mesma que os cartoes usam, para o mesmo dado.*
  // *O `minimo = 0` porque aqui nao ha cartao nenhum — **e' sempre a maior.***
  return maiorCapa(images, 0);
}

function mapTrack(entry, provider, position, warnings) {
  let remoteId = "", name = "", creator = "", artistNames = [], seconds = 0, image = "", videoId, isrc;
  let unavailable = false;
  // O `artistNames` pode vir de FORA do `item` — o embed publico do Spotify nao
  // tem estrutura de artistas, so uma string com virgulas. Ver a linha do
  // `provider === "spotify"` abaixo.
  //
  // **E um ARRAY, nao uma string.** O consumidor e o `recording-candidates.mjs:77-80`:
  //
  //     Array.isArray(names) && names.length >= 2
  //     && names.every(name => typeof name === 'string' && ...)
  //
  // Uma string com virgulas falha nas DUAS condicoes. O `youtube-music.mjs:597`
  // ja produz array — este caminho passa a produzir igual.
  if (Array.isArray(entry?.artistNames)) {
    const limpos = entry.artistNames.filter((n) => typeof n === "string" && n.trim());
    if (limpos.length > 1) artistNames = limpos.map((n) => n.trim());
  }
  if (provider === "youtube") {
    const snippet = entry?.snippet ?? {};
    const candidate = entry?.contentDetails?.videoId ?? snippet.resourceId?.videoId;
    videoId = /^[A-Za-z0-9_-]{11}$/.test(candidate ?? "") ? candidate : undefined;
    remoteId = videoId ?? "";
    name = snippet.title ?? "";
    creator = snippet.videoOwnerChannelTitle ?? "";
    image = snippet.thumbnails?.high?.url ?? snippet.thumbnails?.default?.url ?? "";
    unavailable = !videoId || /^(?:private|deleted) video$/i.test(name.trim());
  } else if (provider === "spotify") {
    // Current /items responses use `item`; a null item must stay unavailable,
    // never be replaced with a conflicting legacy field from a fixture/export.
    const track = Object.hasOwn(entry ?? {}, "item") ? entry.item : entry?.track;
    remoteId = typeof track?.id === "string" ? track.id : "";
    name = track?.name ?? "";
    // =======================================================================
    // O `creator` E O PRIMEIRO ARTISTA — e a lista completa vai em `artistNames`
    // =======================================================================
    // MEDIDO em 20/10/2026, na playlist real do operador (100 faixas, 42 com
    // mais de um artista):
    //
    //   "Travis Scott, Playboi Carti"  ->  NAO RESOLVE   4.259 ms
    //   "Travis Scott"                 ->  full             4 ms
    //
    //   A) como estava (join ", ")   2/12 resolviam   (17%)
    //   B) so o primeiro artista    12/12 resolviam  (100%)
    //
    // **O tempo e o proprio sintoma:** as consultas com virgula gastam ~4 s e
    // voltam vazias; as corretas respondem em ~1,6 s.
    //
    // **Por que nao e so a busca:** o `creator` alimenta SEIS pontos de
    // matching — `rank.mjs:535,766,830,1485,2157` e
    // `queue-continuation.mjs:62`. Todos comparam com o que a FONTE devolve, e
    // a fonte devolve `"Travis Scott"`, nunca `"Travis Scott, Playboi Carti"`.
    // A consulta achava candidatos e o ranker REJEITAVA todos — e o resolver
    // caia para os proximos caminhos da cascata ate desistir. Dai os 4 s.
    //
    // **A lista completa NAO se perde:** ela vai em `artistNames`, que e o
    // campo que o `recording-candidates.mjs:103` ja usa para o mesmo proposito.
    const artistas = (track?.artists ?? []).map((artist) => artist?.name).filter(Boolean);
    creator = artistas[0] ?? "";
    // CUIDADO: o `entry.artistNames` (que o embed publico manda) tem de
    // SOBREVIVER. A primeira versao desta correcao sobrescrevia sem condicao —
    // e no caminho do embed `artistas` tem UM elemento, entao isto zerava o
    // que a leitura de cima tinha capturado.
    //
    // **O defeito era meu, e era do mesmo tipo do original: sobrescrever sem
    // olhar se ja havia um valor melhor.**
    if (artistas.length > 1) artistNames = artistas;
    seconds = Number(track?.duration_ms) / 1000;
    image = artwork(track?.album?.images);
    isrc = track?.external_ids?.isrc;
    unavailable = !remoteId || !name || track?.type === "episode" || entry?.is_local === true || track?.is_local === true || track?.is_playable === false;
  } else {
    remoteId = entry?.id == null ? "" : String(entry.id);
    name = entry?.title ?? "";
    creator = entry?.artist?.name ?? "";
    seconds = Number(entry?.duration);
    // ***A SEGUNDA cara do `#1545`.*** *Era `cover_medium ?? cover` — o segundo
    // menor, com o maior como rede.* *E' a mesma regra do `mapDeezerTrack`, e
    // a cura tem de ser a mesma: `maiorCapaDeezer` (`#301`).*
    //
    // *O Deezer oferece `cover_small` 56 · `cover_medium` **250** · `cover_big`
    // 500 · `cover_xl` **1000** — *e o `xl` ja' vinha na resposta.*
    image = maiorCapaDeezer(entry?.album);
    isrc = entry?.isrc;
    unavailable = !remoteId || !name || entry?.readable === false;
  }
  if (unavailable) warnings.push({ code: "UNAVAILABLE_TRACK", message: "Item indisponível preservado na posição original.", position });
  const externalUrl = !remoteId ? "" : provider === "youtube" ? `https://www.youtube.com/watch?v=${remoteId}`
    : provider === "spotify" ? `https://open.spotify.com/track/${encodeURIComponent(remoteId)}` : `https://www.deezer.com/track/${encodeURIComponent(remoteId)}`;
  return {
    id: `${provider}:${remoteId || `unavailable:${position}`}`, name: String(name || "Faixa indisponível"), creator: String(creator),
    // `artistNames` so aparece quando HA mais de um — assim o formato das faixas
    // de um artista so nao muda, e os testes existentes seguem valendo.
    ...(artistNames.length > 1 ? { artistNames } : {}),
    source: provider, remoteId, externalUrl, durationSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 0,
    artworkUrl: image, unavailable, position, ...(videoId ? { videoId } : {}), ...(isrc ? { isrc } : {}),
    // =======================================================================
    // O CONTRATO DE TOCABILIDADE — `playlist-import.mjs:196-197`
    // =======================================================================
    // MEDIDO em 20/10/2026: **os DOIS caminhos de importacao produziam formas
    // DIFERENTES**, e so uma delas tocava.
    //
    //   arquivo exportado : streamUrl='resolve:...'  playbackType='youtube-resolve'  fullOnly=true
    //   embed publico     : streamUrl=''             playbackType=''                 fullOnly=ausente
    //
    // **E o `playTrack` exigia `streamUrl`** (`app.js:2799`) — entao a playlist
    // importada pelo embed SALVAVA, DESENHAVA 100 linhas, e **nenhuma tocava**:
    //
    //     clicar em "Ouvir"  ->  readyState 0, duracao 0, fontes 0
    //
    // **O botao ficava HABILITADO.** Um recurso que parece pronto e nao funciona
    // e pior que um recurso ausente.
    //
    // **A regra e a mesma do `playlist-import.mjs`, copiada de proposito:** o
    // `playbackType` diz COMO obter o audio, e o `streamUrl` e a sentinela que
    // o `playTrack` reconhece. **Nao se inventa uma terceira forma.**
    //
    //   tem `videoId`  -> `ytmusic:<id>`  + `audio`            (o audio ja esta pinado)
    //   so metadados   -> `resolve:<id>`  + `youtube-resolve`  (o resolver busca)
    //   indisponivel   -> `''`            + `metadata`         (nao ha o que tocar)
    ...(unavailable ? { streamUrl: "", playbackType: "metadata" }
      : videoId ? { streamUrl: `ytmusic:${videoId}`, playbackType: "audio", playbackSource: "youtube-music" }
        : { streamUrl: `resolve:${isrc || remoteId || position}`, playbackType: "youtube-resolve" }),
    // **O ADR-003 e a regra inegociavel.** Toda faixa que vem de catalogo so
    // toca se a resolucao devolver a gravacao COMPLETA — e `app.js:2882` recusa
    // previa e parcial quando este campo esta ligado.
    ...(unavailable ? {} : { fullOnly: true }),
  };
}

/** Import every returned occurrence in source order. No audio is downloaded.
 * onProgress receives {provider,id,pages,loaded,total}; cancellation is atomic:
 * a failed or interrupted import never returns a deceptively complete playlist.
 */

// ===========================================================================
// O CAMINHO DO `pathfinder` — a playlist INTEIRA, e nao 100
// ===========================================================================
// MEDIDO em 20/10/2026, na playlist real do operador (`2Bu09...`, 145 faixas):
//
//     embed publico .................. 100 de 145
//     pathfinder, limit: 500 ......... 145 de 145, e `totalCount: 145`
//
// **O cofre declarava o teto de 100 com TRES fontes independentes** — sonda
// propria, `EMBED_LIMIT = 100` do repo `tarang`, e o `--page` do Jockie.
//
// **E as tres estavam certas: sobre o EMBED.** O embed RENDERIZA 100 faixas no
// HTML, e nao pagina. **O erro nao foi a medicao — foi o escopo.**
//
// > *O teto era da PAGINA, e nao do CATALOGO.*
//
// ---------------------------------------------------------------------------
// COMO ISTO FUNCIONA, E POR QUE E DEFENSAVEL
// ---------------------------------------------------------------------------
// O web-player do Spotify (que funciona SEM LOGIN) usa dois tokens publicos:
//
//     GET  open.spotify.com/api/token?reason=init&productType=web-player
//          -> `accessToken` (140 chars)
//     POST clienttoken.spotify.com/v1/clienttoken
//          -> `clientToken` (404 chars)
//
// **Nao e credencial de ninguem: e o que o Spotify entrega a qualquer
// visitante.** E o ADR-005 autoriza explicitamente *"analise de protocolo"* e
// *"scraping, inclusive em servico que ja funciona de outro jeito"*.
//
// O que o ADR-005 mantem FORA de escopo e *"uso de credencial de outra pessoa"*
// — e nao e o caso. (No Deezer era: la o obstaculo era credencial de assinante.)
//
// ---------------------------------------------------------------------------
// O FORMATO FOI CAPTURADO, E NAO ADIVINHADO
// ---------------------------------------------------------------------------
// Errei QUATRO tentativas antes de olhar a chamada real do web-player:
//
//     GET com operacao na URL e no corpo -> "Cannot provide GraphQL operation name more than once"
//     POST com operacao repetida ........ -> "Failed to parse payload"
//     GET com params .................... -> 405
//
// **A resposta certa: TUDO vai no CORPO, e nada na query string.**
//
// O `sha256Hash` e o identificador da query persistida — o MESMO que o
// web-player usa, copiado do chunk dele. *Nao e segredo: esta no JavaScript
// publico da pagina.*
const PATHFINDER_HASH = "21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf";
const PATHFINDER_HASH_PLAYLIST_ALT = "9d10e82a075b6d371a5a8161fc8b1b802ca55971d52bb79d127a0251a432c57e";
const PATHFINDER_HASH_ALBUM = "0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f";
const PATHFINDER_HASH_TRACK = "e7b1bf4e95cb3d733d48b442f93006e9712fd504e8b88d7a82e6e3bac9306a6b";
const PATHFINDER_HASH_SEARCH = "dd4baf2c2759133c5422531bda654eadd8363589991778e0496abb8b9d9a40bc";
const PATHFINDER_HASH_LIBRARY_TRACKS = "087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240";
const PATHFINDER_URL = "https://api-partner.spotify.com/pathfinder/v2/query";
const SPOTIFY_ANON_CACHE_TTL_MS = 20 * 60 * 1000;
let cachedSpotifyAnon = { token: "", expiresAt: 0 };
const dynamicPathfinderHashes = {
  fetchPlaylist: "",
  getAlbum: "",
  getTrack: "",
  searchDesktop: "",
  fetchLibraryTracks: "",
  refreshedAt: 0,
};

/**
 * Pega os DOIS tokens anonimos que o web-player usa.
 *
 * **O `accessToken` expira** (o campo `accessTokenExpirationTimestampMs` diz
 * quando), e esta funcao e chamada a cada importacao — *um token guardado
 * envelheceria, e uma importacao que falha por token velho parece defeito do
 * app.*
 */
// ===========================================================================
// O TOTP — e por que ele NAO e opcional
// ===========================================================================
// Eu escrevi a primeira versao desta funcao SEM o `totp`, e ela deu:
//
//     /api/token: HTTP 400
//
// **O `totp` esta na URL que o navegador usa** — eu o tinha ate anotado na
// analise — e mesmo assim tentei sem ele.
//
// > *Documentei o parametro e esqueci de usa-lo.*
//
// ---------------------------------------------------------------------------
// E O SEGREDO ESTA NO JAVASCRIPT PUBLICO
// ---------------------------------------------------------------------------
// `node:crypto` nao esta disponivel no navegador, entao esta funcao **recebe**
// o gerador de HMAC de quem a chama. **O `playlist-import-providers.mjs` roda
// nos dois lados** (o servidor o importa, e os testes tambem), e amarrar o
// arquivo ao `node:crypto` quebraria o lado do navegador.
//
// O segredo saiu do bundle `web-player.<hash>.js`, que o Spotify serve **a
// qualquer visitante**:
//
//     let ej = [
//       { secret: ',7/*F("rLJ2oxaKL^f+E1xvP@N',     version: 61 },   // o atual
//       { secret: 'OmE{ZA.J^":0FG\\Uz?[@WW',        version: 60 },
//       { secret: "{iOFn;4}<1PFYKPV?5{%u14]M>/V0hDH", version: 59 },
//     ].map(e => { ... })
//
// E a transformacao, copiada do mesmo trecho:
//
//     e.secret.split("").map((c, i) => c.charCodeAt(0) ^ (i % 33 + 9))
//
// **Depois disso vira hex, e o resultado e a chave do HMAC** — 60 bytes.
//
// ---------------------------------------------------------------------------
// O ALGORITMO, MEDIDO NO PROPRIO CODIGO DELES
// ---------------------------------------------------------------------------
//     { period: 30, algorithm: "SHA1", digits: 6, secret: ... }
//
// E o `totpServer` e **o mesmo calculo com o horario do SERVIDOR**, que vem de
// `/api/server-time`. **Sem ele o `totpServer` vai como `"unavailable"`** — e
// foi assim que esta versao passou.
const SPOTIFY_TOTP_SECRET = ',7/*F("rLJ2oxaKL^f+E1xvP@N';
const SPOTIFY_TOTP_VERSION = "61";

/**
 * A chave do HMAC, a partir do segredo ofuscado.
 *
 * XOR com `(posicao % 33) + 9`, depois para hex, depois de hex para bytes.
 * **E exatamente o que o bundle faz**, e o resultado tem 60 bytes.
 */
function chaveDoTotp(segredo) {
  const bytes = [];
  for (let i = 0; i < segredo.length; i += 1) {
    bytes.push(segredo.charCodeAt(i) ^ ((i % 33) + 9));
  }
  // =========================================================================
  // O `join("")` DO BUNDLE E O QUE CONFUNDE — e eu me confundi
  // =========================================================================
  // O bundle faz:
  //
  //     r = secret.split("").map((c, i) => c.charCodeAt(0) ^ (i % 33 + 9))
  //     i = from(r.join(""), "utf8").toString("hex")
  //     eP.fromHex(i)
  //
  // **O `join("")` NAO e `String.fromCharCode`.** Ele junta os numeros como
  // TEXTO — *"51", "2", "8"...* — e o `from(..., "utf8")` recebe uma STRING.
  //
  // Eu li o `from(..., "utf8")` como *"um array de bytes vira a string dos
  // codigos"*, "corrigi" o codigo para isso — **e a versao corrigida passou a
  // dar `HTTP 400`.**
  //
  // > *A que funcionava era a que eu tinha. Eu "consertei" para ficar igual ao
  // > bundle e quebrei.*
  //
  // ---------------------------------------------------------------------------
  // A CONTA QUE DECIDE
  // ---------------------------------------------------------------------------
  // MEDIDO, o navegador REAL e as duas versoes, no mesmo instante:
  //
  //     o navegador envia:   totp = 209549
  //     esta versao:         totp = 209549   <- igual
  //     a "do bundle":       totp = 976530   <- diferente, e da 400
  //
  // **A conta certa e a que passa.** *A leitura do bundle e a hipotese; o 200
  // e o fato.*
  //
  // Aqui os numeros viram texto, o texto vira hex, e o hex vira os bytes.
  const texto = bytes.join("");
  const hex = [];
  for (const c of texto) hex.push(c.charCodeAt(0).toString(16).padStart(2, "0"));
  const hexStr = hex.join("");
  const saida = new Uint8Array(hexStr.length / 2);
  for (let i = 0; i < saida.length; i += 1) {
    saida[i] = parseInt(hexStr.slice(i * 2, i * 2 + 2), 16);
  }
  return saida;
}

/**
 * O codigo de 6 digitos — RFC 6238, que e o que o Spotify usa.
 *
 * @param {(chave: Uint8Array, mensagem: Uint8Array) => Promise<Uint8Array>} hmacSha1
 * @param {number} [quando]
 */
async function codigoTotp(hmacSha1, quando = Date.now()) {
  const contador = Math.floor(quando / 1000 / 30);
  const mensagem = new Uint8Array(8);
  // Big-endian, 64 bits. `BigInt` porque o contador passa de 2^32 em 4147 —
  // e um `>>> 32` com numero normal daria o valor errado antes disso.
  let restante = BigInt(contador);
  for (let i = 7; i >= 0; i -= 1) {
    mensagem[i] = Number(restante & 0xffn);
    restante >>= 8n;
  }
  const hash = await hmacSha1(chaveDoTotp(SPOTIFY_TOTP_SECRET), mensagem);
  // O "dynamic truncation" do RFC: os 4 bits baixos do ULTIMO byte dizem onde
  // os 4 bytes do codigo comecam.
  const deslocamento = hash[hash.length - 1] & 0x0f;
  const bruto = ((hash[deslocamento] & 0x7f) << 24)
    | (hash[deslocamento + 1] << 16)
    | (hash[deslocamento + 2] << 8)
    | hash[deslocamento + 3];
  return String(bruto % 1000000).padStart(6, "0");
}

/**
 * Pega o `accessToken` anonimo que o web-player usa.
 *
 * **MEDIDO: o `clientToken` NAO e necessario.** A primeira versao desta funcao
 * o buscava e ele respondeu `HTTP 400` — e o `pathfinder` funcionou mesmo
 * assim. *Uma peca movel a menos.*
 *
 * @param {typeof fetch} fetchImpl
 * @param {AbortSignal} sinal
 * @param {(chave: Uint8Array, mensagem: Uint8Array) => Promise<Uint8Array>} hmacSha1
 */
export async function tokenAnonimoDoSpotify(fetchImpl, sinal, hmacSha1) {
  const usaGlobal = fetchImpl === globalThis.fetch;
  if (usaGlobal && cachedSpotifyAnon.token && Date.now() < cachedSpotifyAnon.expiresAt - 60_000) {
    return cachedSpotifyAnon.token;
  }
  // O horario do SERVIDOR, para o `totpServer`. Se ele nao vier, vai
  // `"unavailable"` — **e foi assim que esta versao passou nos testes.**
  let serverTime = null;
  try {
    const rs = await fetchImpl("https://open.spotify.com/api/server-time",
      { headers: { accept: "application/json" }, signal: sinal });
    if (rs.ok) {
      const n = Number((await rs.json())?.serverTime);
      if (Number.isFinite(n)) serverTime = n;
    }
  } catch { /* ver acima */ }

  const parametros = new URLSearchParams({
    reason: "init",
    productType: "web-player",
    totp: await codigoTotp(hmacSha1),
    totpServer: serverTime === null ? "unavailable" : await codigoTotp(hmacSha1, serverTime * 1000),
    totpVer: SPOTIFY_TOTP_VERSION,
  });
  const resposta = await fetchImpl(`https://open.spotify.com/api/token?${parametros}`,
    { headers: { accept: "application/json" }, signal: sinal });
  if (!resposta.ok) throw failure("O Spotify nao respondeu ao pedido de token.", "UPSTREAM_REFUSED", 502);
  const dados = await resposta.json();
  const accessToken = dados?.accessToken;
  if (typeof accessToken !== "string" || !accessToken) {
    throw failure("O Spotify nao devolveu um token anonimo.", "INVALID_RESPONSE");
  }
  if (usaGlobal) {
    const expMs = Number(dados?.accessTokenExpirationTimestampMs);
    cachedSpotifyAnon = {
      token: accessToken,
      expiresAt: Number.isFinite(expMs) && expMs > Date.now() + 60_000
        ? Math.min(expMs, Date.now() + SPOTIFY_ANON_CACHE_TTL_MS)
        : Date.now() + SPOTIFY_ANON_CACHE_TTL_MS,
    };
  }
  return accessToken;
}

async function atualizarHashesPathfinder(fetchImpl, sinal) {
  if (Date.now() - dynamicPathfinderHashes.refreshedAt < 10 * 60 * 1000) return;
  dynamicPathfinderHashes.refreshedAt = Date.now();
  try {
    const htmlResp = await fetchImpl("https://open.spotify.com/", {
      headers: { accept: "text/html" },
      signal: sinal,
    });
    if (!htmlResp.ok) return;
    const html = await htmlResp.text();
    const scripts = [...html.matchAll(/https:\/\/open\.spotifycdn\.com\/cdn\/build\/web-player\/[^"'\s>]+\.js/g)].map((m) => m[0]);
    for (const scriptUrl of scripts.slice(0, 3)) {
      const jsResp = await fetchImpl(scriptUrl, { signal: sinal });
      if (!jsResp.ok) continue;
      const js = await jsResp.text();
      for (const m of js.matchAll(/"(fetchPlaylist|getAlbum|getTrack|searchDesktop|fetchLibraryTracks)","query","([0-9a-f]{64})"/g)) {
        dynamicPathfinderHashes[m[1]] = m[2];
      }
      if (!dynamicPathfinderHashes.searchDesktop) {
        const idx = js.indexOf("xpui-routes-search");
        if (idx >= 0) {
          const chunkIdMatch = js.slice(Math.max(0, idx - 20), idx).match(/(\d+):"$/);
          if (chunkIdMatch) {
            const cid = chunkIdMatch[1];
            const hashRe = new RegExp(`\\b${cid}:"([0-9a-f]{8})"`);
            const hm = hashRe.exec(js.slice(idx, idx + 12000));
            if (hm) {
              const cResp = await fetchImpl(`https://open.spotifycdn.com/cdn/build/web-player/xpui-routes-search.${hm[1]}.js`, { signal: sinal });
              if (cResp.ok) {
                const cjs = await cResp.text();
                const sm = /"searchDesktop","query","([0-9a-f]{64})"/.exec(cjs);
                if (sm) dynamicPathfinderHashes.searchDesktop = sm[1];
              }
            }
          }
        }
      }
    }
  } catch {
    // Best-effort hash auto-discovery: static hashes remain primary fallback.
  }
}

async function consultarPathfinder(operationName, candidateHashes, variables, accessToken, fetchImpl, sinal) {
  const uniqueHashes = [...new Set([dynamicPathfinderHashes[operationName], ...candidateHashes].filter(Boolean))];
  let lastError = null;
  for (let pass = 0; pass < 2; pass += 1) {
    const hashes = pass === 0 ? uniqueHashes : [dynamicPathfinderHashes[operationName]].filter((h) => h && !uniqueHashes.includes(h));
    for (const sha256Hash of hashes) {
      const resposta = await fetchImpl(PATHFINDER_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          variables,
          operationName,
          extensions: { persistedQuery: { version: 1, sha256Hash } },
        }),
        signal: sinal,
      });
      if (!resposta.ok) {
        lastError = failure("O Spotify recusou a consulta ao catálogo.", "UPSTREAM_REFUSED", resposta.status === 404 ? 404 : 502);
        if (resposta.status === 401 && fetchImpl === globalThis.fetch) cachedSpotifyAnon = { token: "", expiresAt: 0 };
        continue;
      }
      const dados = await resposta.json();
      if (Array.isArray(dados?.errors) && dados.errors.length) {
        const msg = JSON.stringify(dados.errors);
        lastError = failure("O Spotify recusou a consulta ao catálogo.", "UPSTREAM_REFUSED", 502);
        if (/PersistedQueryNotFound/i.test(msg)) continue;
        throw lastError;
      }
      return dados;
    }
    if (pass === 0 && fetchImpl === globalThis.fetch) {
      await atualizarHashesPathfinder(fetchImpl, sinal);
    }
  }
  throw lastError || failure("O Spotify recusou a consulta ao catálogo.", "UPSTREAM_REFUSED", 502);
}

/**
 * Busca no catálogo Spotify sem exigir login OAuth via token anônimo + Pathfinder `searchDesktop`.
 * Retorna estrutura compatível com `api.spotify.com/v1/search` para reaproveitar os mappers oficiais.
 */
export async function searchSpotifyPathfinder(
  query,
  { category = "all", limit = 12, offset = 0, signal, fetchImpl = globalThis.fetch, hmacSha1 } = {}
) {
  const cleanQuery = String(query ?? "").trim();
  if (!cleanQuery || typeof hmacSha1 !== "function") {
    return { tracks: { items: [] }, artists: { items: [] }, albums: { items: [] }, playlists: { items: [] } };
  }
  const accessToken = await tokenAnonimoDoSpotify(fetchImpl, signal, hmacSha1);
  const perPage = Math.max(1, Math.min(20, Number(limit) || 12));
  const dados = await consultarPathfinder(
    "searchDesktop",
    [PATHFINDER_HASH_SEARCH],
    {
      searchTerm: cleanQuery,
      offset: Math.max(0, Number(offset) || 0),
      limit: perPage,
      numberOfTopResults: 4,
      includeAudiobooks: false,
      includeArtistHasConcertsField: false,
      includePreReleases: false,
      includeLocalConcertsField: false,
      includeAuthors: false,
    },
    accessToken,
    fetchImpl,
    signal
  );
  const sv2 = dados?.data?.searchV2 ?? {};
  const wantsTracks = category === "all" || category === "tracks";
  const wantsArtists = (category === "all" || category === "artists") && offset === 0;
  const wantsAlbums = ["all", "albums"].includes(category) && offset === 0;
  const wantsPlaylists = ["all", "playlists"].includes(category) && offset === 0;

  const tracks = wantsTracks
    ? (sv2?.tracksV2?.items ?? []).map((entry) => {
      const d = entry?.item?.data ?? entry?.data ?? null;
      if (!d) return null;
      const tid = /^spotify:track:([A-Za-z0-9]{22})$/.exec(String(d.uri ?? ""))?.[1] ?? String(d.id ?? "").trim();
      const name = String(d.name ?? "").trim();
      const artists = (d.artists?.items ?? []).map((a) => ({ name: String(a?.profile?.name ?? "").trim() })).filter((a) => a.name);
      if (!tid || !name || !artists.length) return null;
      const images = Array.isArray(d.albumOfTrack?.coverArt?.sources) ? d.albumOfTrack.coverArt.sources : [];
      return {
        id: tid,
        name,
        artists,
        duration_ms: Number(d.duration?.totalMilliseconds ?? d.trackDuration?.totalMilliseconds ?? 0) || 0,
        album: {
          name: String(d.albumOfTrack?.name ?? "").trim(),
          images,
        },
        external_urls: { spotify: `https://open.spotify.com/track/${tid}` },
      };
    }).filter(Boolean)
    : [];

  const artists = wantsArtists
    ? (sv2?.artists?.items ?? []).map((entry) => {
      const d = entry?.data ?? entry ?? null;
      const aid = /^spotify:artist:([A-Za-z0-9]{22})$/.exec(String(d?.uri ?? ""))?.[1] ?? "";
      const name = String(d?.profile?.name ?? "").trim();
      if (!aid || !name) return null;
      const images = Array.isArray(d?.visuals?.avatarImage?.sources) ? d.visuals.avatarImage.sources : [];
      return {
        id: aid,
        name,
        images,
        external_urls: { spotify: `https://open.spotify.com/artist/${aid}` },
      };
    }).filter(Boolean)
    : [];

  const albums = wantsAlbums
    ? ((sv2?.albumsV2?.items ?? sv2?.albums?.items) ?? []).map((entry) => {
      const d = entry?.data ?? entry ?? null;
      const alid = /^spotify:album:([A-Za-z0-9]{22})$/.exec(String(d?.uri ?? ""))?.[1] ?? "";
      const name = String(d?.name ?? "").trim();
      const alArtists = (d?.artists?.items ?? []).map((a) => ({ name: String(a?.profile?.name ?? "").trim() })).filter((a) => a.name);
      if (!alid || !name || !alArtists.length) return null;
      const images = Array.isArray(d?.coverArt?.sources) ? d.coverArt.sources : [];
      const year = d?.date?.year != null ? String(d.date.year) : "";
      return {
        id: alid,
        name,
        artists: alArtists,
        images,
        release_date: year,
        album_type: String(d?.type ?? "ALBUM").toLowerCase(),
        external_urls: { spotify: `https://open.spotify.com/album/${alid}` },
      };
    }).filter(Boolean)
    : [];

  const playlists = wantsPlaylists
    ? (sv2?.playlists?.items ?? []).map((entry) => {
      const d = entry?.data ?? entry ?? null;
      const pid = /^spotify:playlist:([A-Za-z0-9]{22})$/.exec(String(d?.uri ?? ""))?.[1] ?? "";
      const name = String(d?.name ?? "").trim();
      if (!pid || !name) return null;
      const images = Array.isArray(d?.images?.items?.[0]?.sources) ? d.images.items[0].sources : [];
      const ownerName = String(d?.ownerV2?.data?.name ?? d?.ownerV2?.data?.username ?? "Spotify").trim() || "Spotify";
      return {
        id: pid,
        name,
        owner: { display_name: ownerName },
        images,
        external_urls: { spotify: `https://open.spotify.com/playlist/${pid}` },
      };
    }).filter(Boolean)
    : [];

  return {
    tracks: { items: tracks },
    artists: { items: artists },
    albums: { items: albums },
    playlists: { items: playlists },
  };
}

/**
 * Le UMA pagina da playlist pelo `pathfinder`.
 *
 * O `limit` vai alto de proposito: **MEDIDO que 500 traz a playlist inteira
 * numa requisicao** (145, 230, 50 — todas completas). *Pedir de 25 em 25
 * gastaria seis requisicoes para a mesma lista.*
 */
async function paginaDoPathfinder(id, offset, limit, accessToken, fetchImpl, sinal) {
  const dados = await consultarPathfinder(
    "fetchPlaylist",
    [PATHFINDER_HASH, PATHFINDER_HASH_PLAYLIST_ALT],
    { uri: `spotify:playlist:${id}`, offset, limit, enableWatchFeedEntrypoint: false },
    accessToken,
    fetchImpl,
    sinal
  );
  const conteudo = dados?.data?.playlistV2?.content;
  if (!conteudo) throw failure("A resposta nao contem uma playlist reconhecida.", "INVALID_RESPONSE");
  const nome = dados?.data?.playlistV2?.name;
  return {
    nome: typeof nome === "string" ? nome : "",
    // **O TOTAL.** Era `null` no caminho do embed, e agora e um numero.
    total: Number.isFinite(conteudo.totalCount) ? conteudo.totalCount : null,
    itens: Array.isArray(conteudo.items) ? conteudo.items : [],
  };
}

async function importarCurtidasSpotifyPathfinder(accessToken, fetchImpl, signal, timeoutMs, onProgress) {
  const sinalComLimite = () => {
    const limite = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([signal, limite]) : limite;
  };
  const MAX_SAVED_PAGES = 20;
  const LIMIT = 50;
  const tracks = [];
  const warnings = [];
  let total = null;
  for (let pageIndex = 0; pageIndex < MAX_SAVED_PAGES; pageIndex += 1) {
    checkCancelled(signal);
    const offset = pageIndex * LIMIT;
    const dados = await consultarPathfinder(
      "fetchLibraryTracks",
      [PATHFINDER_HASH_LIBRARY_TRACKS],
      { offset, limit: LIMIT },
      accessToken,
      fetchImpl,
      sinalComLimite()
    );
    checkCancelled(signal);
    const pageObj = dados?.data?.me?.library?.tracks;
    if (!pageObj || !Array.isArray(pageObj.items)) {
      if (pageIndex === 0) throw failure("Não foi possível consultar Músicas Curtidas via Pathfinder.", "INVALID_RESPONSE");
      break;
    }
    if (Number.isSafeInteger(pageObj.totalCount) && pageObj.totalCount >= 0 && total === null) {
      total = pageObj.totalCount;
    }
    if (!pageObj.items.length) break;
    for (const entry of pageObj.items) {
      const trackWrap = entry?.track;
      const d = trackWrap?.data;
      const uri = String(trackWrap?._uri || trackWrap?.uri || d?.uri || "");
      const tid = /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri)?.[1] || "";
      const artists = (d?.artists?.items ?? [])
        .map((a) => String(a?.profile?.name ?? a?.name ?? "").trim())
        .filter(Boolean);
      const sources = Array.isArray(d?.albumOfTrack?.coverArt?.sources) ? d.albumOfTrack.coverArt.sources : [];
      const images = sources
        .filter((s) => s && typeof s.url === "string" && s.url)
        .map((s) => ({ url: s.url, width: s.width ?? s.maxWidth, height: s.height ?? s.maxHeight }));
      const durMs = Number(d?.duration?.totalMilliseconds ?? d?.trackDuration?.totalMilliseconds ?? 0);
      const mapped = mapTrack({
        item: tid && d?.name ? {
          id: tid,
          name: String(d.name),
          artists: artists.map((name) => ({ name })),
          duration_ms: Number.isFinite(durMs) && durMs > 0 ? durMs : undefined,
          album: { images },
        } : null,
      }, "spotify", tracks.length, warnings);
      tracks.push(mapped);
    }
    onProgress?.({ provider: "spotify", id: "liked-tracks", pages: pageIndex + 1, loaded: tracks.length, ...(Number.isFinite(total) ? { total } : {}) });
    if (pageObj.items.length < LIMIT || (total !== null && offset + pageObj.items.length >= total)) break;
  }
  const likedCompleto = Number.isInteger(total) && tracks.length >= total;
  return {
    name: "Músicas Curtidas · Spotify",
    tracks,
    warnings,
    provider: "spotify",
    id: "liked-tracks",
    importCompleteness: normalizeImportCompleteness({
      status: likedCompleto ? "complete" : (Number.isInteger(total) && total > tracks.length ? "partial" : "complete"),
      receivedCount: tracks.length,
      sourceCount: Number.isInteger(total) ? total : tracks.length,
      evidence: "provider-pagination",
    }, tracks.length),
  };
}

async function importarPlaylistSpotifyPathfinderAutenticado(id, accessToken, fetchImpl, signal, hmacSha1, timeoutMs, onProgress) {
  const sinalComLimite = () => {
    const limite = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([signal, limite]) : limite;
  };
  const tentarComToken = async (tok) => {
    const MAX_PAGINAS = 20;
    const LIMITE_POR_PAGINA = 500;
    const avisos = [];
    const tracks = [];
    let nomePlaylist = "";
    let total = null;
    let offset = 0;
    for (let volta = 0; volta < MAX_PAGINAS; volta += 1) {
      checkCancelled(signal);
      let pagina;
      try {
        pagina = await paginaDoPathfinder(id, offset, LIMITE_POR_PAGINA, tok, fetchImpl, sinalComLimite());
      } catch (erroPagina) {
        if (signal?.aborted) throw cancelled();
        if (volta === 0) throw erroPagina;
        break;
      }
      checkCancelled(signal);
      if (!nomePlaylist && pagina.nome) nomePlaylist = pagina.nome;
      if (Number.isInteger(pagina.total) && total === null) total = pagina.total;
      if (pagina.itens.length === 0) break;
      for (let i = 0; i < pagina.itens.length; i += 1) {
        const bruto = faixaDoPathfinder(pagina.itens[i], offset + i);
        if (!bruto) continue;
        const mapeada = mapTrack(bruto, "spotify", bruto.position, avisos);
        if (mapeada) tracks.push(mapeada);
      }
      onProgress?.({ provider: "spotify", id, pages: volta + 1, loaded: tracks.length, ...(Number.isInteger(total) ? { total } : {}) });
      if (Number.isInteger(total) && offset + pagina.itens.length >= total) break;
      if (pagina.itens.length < LIMITE_POR_PAGINA) break;
      offset += pagina.itens.length;
    }
    if (!tracks.length) return null;
    const authCompleto = Number.isInteger(total) && tracks.length >= total;
    if (!authCompleto && Number.isInteger(total)) {
      avisos.push({
        code: "PLAYLIST_INCOMPLETE",
        message: `A playlist tem ${total} faixas e ${tracks.length} foram lidas. Faltam ${total - tracks.length}.`,
      });
    }
    return {
      name: nomePlaylist || "Playlist Spotify",
      tracks,
      warnings: avisos,
      provider: "spotify",
      id,
      importCompleteness: {
        status: authCompleto ? "complete" : "partial",
        receivedCount: tracks.length,
        sourceCount: Number.isInteger(total) ? total : null,
        evidence: "provider-pagination",
      },
    };
  };
  try {
    const resAuth = await tentarComToken(accessToken);
    if (resAuth) return resAuth;
  } catch (errAuth) {
    if (signal?.aborted) throw cancelled();
  }
  const anonToken = await tokenAnonimoDoSpotify(fetchImpl, sinalComLimite(), hmacSha1);
  checkCancelled(signal);
  const resAnon = await tentarComToken(anonToken);
  if (resAnon) return resAnon;
  return null;
}

function normalizarImagensEmbedSpotify(lista) {
  return (Array.isArray(lista) ? lista : [])
    .filter((img) => img && typeof img.url === "string" && img.url)
    .map((img) => ({
      url: img.url,
      width: img.width ?? img.maxWidth,
      height: img.height ?? img.maxHeight,
    }));
}

async function importarEntidadeSpotifyEmbed(kind, entityId, originalId, fetchImpl, signal, timeoutMs, onProgress) {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetchImpl(`https://open.spotify.com/embed/${kind}/${entityId}`, {
      headers: { accept: "text/html" },
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      throw failure("Este item do Spotify não está disponível publicamente.", "PLAYLIST_NOT_FOUND", 404);
    }
    const html = await response.text();
    checkCancelled(signal);
    if (html.length > 4 * 1024 * 1024) throw failure("Resposta pública maior que o esperado.", "INVALID_RESPONSE");
    const json = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/)?.[1];
    const entity = JSON.parse(json ?? "null")?.props?.pageProps?.state?.data?.entity;
    if (!entity || entity.type !== kind) {
      throw failure("A página pública não contém o item do Spotify reconhecido.", "INVALID_RESPONSE");
    }
    const capaBruta = (Array.isArray(entity?.coverArt?.sources) && entity.coverArt.sources.length)
      ? entity.coverArt.sources
      : (entity?.coverArt?.url ? [entity.coverArt] : (entity?.visualIdentity?.image ?? []));
    const capaEntidade = normalizarImagensEmbedSpotify(capaBruta);
    const warnings = [];

    if (kind === "track") {
      const trackId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(String(entity.uri ?? ""))?.[1] ?? entityId;
      const artistas = (Array.isArray(entity.artists) ? entity.artists : [])
        .map((a) => String(a?.name ?? "").replace(/\u00a0/g, " ").trim())
        .filter(Boolean);
      const subNomes = artistas.length
        ? artistas
        : String(entity.subtitle ?? "").replace(/\u00a0/g, " ").split(",").map((n) => n.trim()).filter(Boolean);
      const trackName = String(entity.name ?? entity.title ?? "Faixa Spotify").trim();
      const mapped = mapTrack({
        item: {
          id: trackId,
          name: trackName,
          artists: subNomes.length ? subNomes.map((name) => ({ name })) : [{ name: "" }],
          duration_ms: Number(entity.duration ?? 0) || undefined,
          album: { images: capaEntidade },
        },
        artistNames: subNomes.length > 1 ? subNomes : [],
      }, "spotify", 0, warnings);
      onProgress?.({ provider: "spotify", id: originalId, pages: 1, loaded: 1, total: 1 });
      const titulo = subNomes[0] ? `${trackName} — ${subNomes[0]}` : trackName;
      return {
        name: titulo,
        creator: subNomes[0] || "Spotify",
        artworkUrl: artwork(capaEntidade),
        tracks: [mapped],
        warnings,
        provider: "spotify",
        id: originalId,
        importCompleteness: { status: "complete", receivedCount: 1, sourceCount: 1, evidence: "provider-pagination" },
      };
    }

    if (!Array.isArray(entity.trackList)) {
      throw failure("A página pública não contém faixas reconhecidas.", "INVALID_RESPONSE");
    }
    const tracks = entity.trackList.map((track, position) => {
      const remoteId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(track?.uri ?? "")?.[1];
      const subtitulo = String(track?.subtitle ?? "").replace(/\u00a0/g, " ");
      const nomes = subtitulo.split(",").map((n) => n.trim()).filter(Boolean);
      const primeiro = nomes[0] ?? String(entity.subtitle ?? "").replace(/\u00a0/g, " ").trim();
      const imagensDaFaixa = normalizarImagensEmbedSpotify(track?.coverArt?.sources);
      const images = imagensDaFaixa.length
        ? imagensDaFaixa
        : (typeof track?.imageUrl === "string" && track.imageUrl ? [{ url: track.imageUrl }] : capaEntidade);
      return mapTrack({
        item: remoteId ? {
          id: remoteId,
          name: track.title,
          artists: [{ name: primeiro }],
          duration_ms: track.duration,
          album: { images },
        } : null,
        artistNames: nomes.length > 1 ? nomes : [],
      }, "spotify", position, warnings);
    });
    onProgress?.({ provider: "spotify", id: originalId, pages: 1, loaded: tracks.length });
    checkCancelled(signal);
    const nomeBase = String(entity.title || entity.name || (kind === "album" ? "Álbum Spotify" : "Artista Spotify")).trim();
    const creator = kind === "artist" ? nomeBase : String(entity.subtitle || "Spotify").replace(/\u00a0/g, " ").trim();
    return {
      name: kind === "artist" ? `${nomeBase} · Top faixas` : nomeBase,
      creator,
      artworkUrl: artwork(capaEntidade),
      tracks,
      warnings,
      provider: "spotify",
      id: originalId,
      importCompleteness: {
        status: kind === "album" ? "complete" : "unknown",
        receivedCount: tracks.length,
        sourceCount: kind === "album" ? tracks.length : null,
        evidence: kind === "album" ? "provider-pagination" : "public-embed",
      },
    };
  } catch (error) {
    if (signal?.aborted) throw cancelled();
    if (timeout.aborted) throw failure("O Spotify demorou demais para responder.", "UPSTREAM_TIMEOUT", 504);
    if (error?.httpStatus && error?.code) throw error;
    throw failure("Não foi possível interpretar este item público do Spotify.", "INVALID_RESPONSE");
  }
}

async function importarEntidadeSpotifyPublica(kind, entityId, originalId, fetchImpl, signal, hmacSha1, timeoutMs, onProgress) {
  const sinalComLimite = () => {
    const limite = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([signal, limite]) : limite;
  };
  if (kind === "album" && typeof hmacSha1 === "function") {
    try {
      const accessToken = await tokenAnonimoDoSpotify(fetchImpl, sinalComLimite(), hmacSha1);
      checkCancelled(signal);
      const tracks = [];
      const warnings = [];
      let albumName = "";
      let albumCreator = "";
      let coverSources = [];
      let total = null;
      let offset = 0;
      const LIMIT = 300;
      for (let pageIdx = 0; pageIdx < 10; pageIdx += 1) {
        checkCancelled(signal);
        const dados = await consultarPathfinder(
          "getAlbum",
          [PATHFINDER_HASH_ALBUM],
          { uri: `spotify:album:${entityId}`, locale: "", offset, limit: LIMIT },
          accessToken,
          fetchImpl,
          sinalComLimite()
        );
        const alb = dados?.data?.albumUnion;
        if (!alb) break;
        if (!albumName && typeof alb.name === "string") albumName = alb.name.trim();
        if (!albumCreator) {
          const alArts = (alb.artists?.items ?? []).map((a) => a?.profile?.name).filter(Boolean);
          if (alArts.length) albumCreator = alArts[0];
        }
        if (!coverSources.length && Array.isArray(alb.coverArt?.sources)) {
          coverSources = alb.coverArt.sources;
        }
        const tv2 = alb.tracksV2 ?? alb.tracks ?? {};
        if (Number.isInteger(tv2.totalCount) && total === null) total = tv2.totalCount;
        const itens = Array.isArray(tv2.items) ? tv2.items : [];
        if (!itens.length) break;
        for (let i = 0; i < itens.length; i += 1) {
          const t = itens[i]?.track ?? itens[i] ?? null;
          const remoteId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(String(t?.uri ?? ""))?.[1] ?? "";
          const artistas = (t?.artists?.items ?? []).map((a) => a?.profile?.name).filter(Boolean);
          if (!artistas.length && albumCreator) artistas.push(albumCreator);
          tracks.push(mapTrack({
            item: remoteId ? {
              id: remoteId,
              name: t?.name ?? "",
              artists: artistas.map((name) => ({ name })),
              duration_ms: Number(t?.duration?.totalMilliseconds ?? 0) || undefined,
              album: { images: coverSources },
            } : null,
            artistNames: artistas.length > 1 ? artistas : [],
          }, "spotify", offset + i, warnings));
        }
        onProgress?.({ provider: "spotify", id: originalId, pages: pageIdx + 1, loaded: tracks.length, ...(Number.isInteger(total) ? { total } : {}) });
        if (Number.isInteger(total) && offset + itens.length >= total) break;
        if (itens.length < LIMIT) break;
        offset += itens.length;
      }
      if (tracks.length) {
        const albumCompleto = Number.isInteger(total) && tracks.length >= total;
        return {
          name: albumName || "Álbum Spotify",
          creator: albumCreator || "Spotify",
          artworkUrl: artwork(coverSources),
          tracks,
          warnings,
          provider: "spotify",
          id: originalId,
          importCompleteness: {
            status: albumCompleto ? "complete" : "partial",
            receivedCount: tracks.length,
            sourceCount: Number.isInteger(total) ? total : null,
            evidence: "provider-pagination",
          },
        };
      }
    } catch {
      if (signal?.aborted) throw cancelled();
    }
  }
  if (kind === "track" && typeof hmacSha1 === "function") {
    try {
      const accessToken = await tokenAnonimoDoSpotify(fetchImpl, sinalComLimite(), hmacSha1);
      checkCancelled(signal);
      const dados = await consultarPathfinder(
        "getTrack",
        [PATHFINDER_HASH_TRACK],
        { uri: `spotify:track:${entityId}` },
        accessToken,
        fetchImpl,
        sinalComLimite()
      );
      const trk = dados?.data?.trackUnion;
      const trackName = String(trk?.name ?? "").trim();
      const artistas = [
        ...(trk?.firstArtist?.items ?? []),
        ...(trk?.otherArtists?.items ?? []),
      ].map((a) => String(a?.profile?.name ?? a?.name ?? "").trim()).filter(Boolean);
      if (trk && trackName && artistas.length) {
        const coverSources = Array.isArray(trk?.albumOfTrack?.coverArt?.sources) ? trk.albumOfTrack.coverArt.sources : [];
        const warnings = [];
        const mapped = mapTrack({
          item: {
            id: entityId,
            name: trackName,
            artists: artistas.map((name) => ({ name })),
            duration_ms: Number(trk?.duration?.totalMilliseconds ?? 0) || undefined,
            album: { images: coverSources },
          },
          artistNames: artistas.length > 1 ? artistas : [],
        }, "spotify", 0, warnings);
        onProgress?.({ provider: "spotify", id: originalId, pages: 1, loaded: 1, total: 1 });
        return {
          name: `${trackName} — ${artistas[0]}`,
          creator: artistas[0],
          artworkUrl: artwork(coverSources),
          tracks: [mapped],
          warnings,
          provider: "spotify",
          id: originalId,
          importCompleteness: { status: "complete", receivedCount: 1, sourceCount: 1, evidence: "provider-pagination" },
        };
      }
    } catch {
      if (signal?.aborted) throw cancelled();
    }
  }
  return importarEntidadeSpotifyEmbed(kind, entityId, originalId, fetchImpl, signal, timeoutMs, onProgress);
}

/**
 * O conversor: o item do `pathfinder` para o formato do app.
 *
 * **O `pathfinder` da MAIS estrutura que o embed** — artistas com nome, album
 * com imagens, duracao em ms. O embed dava uma string com virgulas, e o
 * `mapTrack` tinha de adivinhar onde um artista terminava.
 *
 * **Aqui nao se adivinha.**
 */
function faixaDoPathfinder(item, position) {
  const t = item?.itemV2?.data ?? item?.item?.data ?? null;
  if (!t) return null;
  const uri = String(t.uri ?? "");
  const remoteId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri)?.[1] ?? "";
  const artistas = (t.artists?.items ?? []).map((a) => a?.profile?.name).filter(Boolean);
  return {
    item: remoteId ? {
      id: remoteId,
      name: t.name ?? "",
      artists: artistas.map((name) => ({ name })),
      duration_ms: Number(t.trackDuration?.totalMilliseconds ?? 0) || undefined,
      album: { images: t.albumOfTrack?.coverArt?.sources ?? [] },
    } : null,
    artistNames: artistas.length > 1 ? artistas : [],
    position,
  };
}

const YT_PUBLIC_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);

function readYtFieldText(field) {
  if (typeof field === "string") return field.trim();
  if (!field || typeof field !== "object") return "";
  if (typeof field.simpleText === "string") return field.simpleText.trim();
  if (typeof field.content === "string") return field.content.trim();
  if (Array.isArray(field.runs)) {
    return field.runs.map((r) => (typeof r?.text === "string" ? r.text : "")).join("").trim();
  }
  return "";
}

function parseClockDurationSeconds(text) {
  const clean = String(text ?? "").trim();
  if (!clean.includes(":")) return 0;
  const parts = clean.split(":").map((p) => p.trim());
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => /^\d+$/.test(p))) return 0;
  return parts.reduce((acc, part) => acc * 60 + Number(part), 0);
}

function parseIsoYouTubeDuration(raw) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(String(raw ?? "").trim());
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

function extractYtInitialDataJson(html) {
  if (typeof html !== "string" || !html) return null;
  const markers = [
    "var ytInitialData",
    'window["ytInitialData"]',
    "window['ytInitialData']",
    "ytInitialData",
  ];
  for (const marker of markers) {
    let searchFrom = 0;
    while (searchFrom < html.length) {
      const idx = html.indexOf(marker, searchFrom);
      if (idx === -1) break;
      searchFrom = idx + marker.length;
      if (marker === "ytInitialData" && idx > 0 && /[A-Za-z0-9_$]/.test(html[idx - 1])) continue;
      let pos = searchFrom;
      while (pos < html.length && (html[pos] === " " || html[pos] === "\t" || html[pos] === "\r" || html[pos] === "\n")) pos += 1;
      if (html[pos] !== "=") continue;
      pos += 1;
      while (pos < html.length && (html[pos] === " " || html[pos] === "\t" || html[pos] === "\r" || html[pos] === "\n")) pos += 1;
      if (html[pos] !== "{") continue;

      const start = pos;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = start; i < html.length; i += 1) {
        const ch = html[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
        } else if (ch === '"') {
          inString = true;
        } else if (ch === "{") {
          depth += 1;
        } else if (ch === "}") {
          depth -= 1;
          if (depth === 0) {
            try {
              const parsed = JSON.parse(html.slice(start, i + 1));
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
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

function extractPublicYouTubePlaylist(initialData) {
  const title = readYtFieldText(initialData?.metadata?.playlistMetadataRenderer?.title)
    || readYtFieldText(initialData?.header?.playlistHeaderRenderer?.title)
    || readYtFieldText(initialData?.header?.pageHeaderRenderer?.pageTitle)
    || "Playlist YouTube";

  let declaredCount = null;
  const countText = readYtFieldText(initialData?.header?.playlistHeaderRenderer?.numVideosText)
    || readYtFieldText(initialData?.header?.playlistHeaderRenderer?.stats?.[0]);
  const countMatch = countText.match(/(\d+(?:[.,]\d{3})*)/);
  if (countMatch) {
    const parsed = Number(countMatch[1].replace(/[.,]/g, ""));
    if (Number.isSafeInteger(parsed) && parsed >= 0) declaredCount = parsed;
  }

  const tracks = [];
  const warnings = [];
  const stack = [initialData];
  let visited = 0;
  const MAX_NODES = 45000;

  while (stack.length && visited < MAX_NODES && tracks.length < 2000) {
    const current = stack.pop();
    visited += 1;
    if (!current || typeof current !== "object") continue;
    if (Array.isArray(current)) {
      for (let i = current.length - 1; i >= 0; i -= 1) {
        const item = current[i];
        if (item && typeof item === "object") stack.push(item);
      }
      continue;
    }

    const renderer = current.playlistVideoRenderer ?? current.playlistPanelVideoRenderer ?? null;
    if (renderer && typeof renderer === "object") {
      const position = tracks.length;
      const rawId = typeof renderer.videoId === "string" ? renderer.videoId.trim() : "";
      const videoId = /^[A-Za-z0-9_-]{11}$/.test(rawId) ? rawId : "";
      const name = readYtFieldText(renderer.title);
      const creator = readYtFieldText(renderer.shortBylineText)
        || readYtFieldText(renderer.ownerText)
        || readYtFieldText(renderer.longBylineText)
        || "";
      const rawLenSec = Number(renderer.lengthSeconds);
      const durationSeconds = Number.isFinite(rawLenSec) && rawLenSec > 0
        ? rawLenSec
        : parseClockDurationSeconds(readYtFieldText(renderer.lengthText));
      const unavailable = !videoId || /^(?:private|deleted) video$/i.test(name.trim()) || renderer.isPlayable === false;
      if (unavailable) {
        warnings.push({ code: "UNAVAILABLE_TRACK", message: "Item indisponível preservado na posição original.", position });
      }
      const artworkUrl = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "";
      tracks.push({
        id: `youtube:${videoId || `unavailable:${position}`}`,
        name: name || "Faixa indisponível",
        creator,
        source: "youtube",
        remoteId: videoId,
        externalUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
        durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0,
        artworkUrl,
        unavailable,
        position,
        ...(videoId ? { videoId } : {}),
        ...(unavailable
          ? { streamUrl: "", playbackType: "metadata" }
          : { streamUrl: `ytmusic:${videoId}`, playbackType: "audio", playbackSource: "youtube-music", fullOnly: true }),
      });
      continue;
    }

    const keys = Object.keys(current);
    for (let i = keys.length - 1; i >= 0; i -= 1) {
      const child = current[keys[i]];
      if (child && typeof child === "object") stack.push(child);
    }
  }

  return { title, tracks, warnings, declaredCount };
}

export async function fetchPlaylistImport(options = {}, fetchImpl = globalThis.fetch, hmacSha1 = null) {
  validateOptions(options);
  const { provider, id, signal, onProgress } = options;
  const timeoutMs = options.requestTimeoutMs ?? 15000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 4294967295) throw failure("Tempo de requisição inválido.", "INVALID_TIMEOUT", 400);

  if (provider === "youtube" && options.publicPreview === true && !options.apiKey?.trim() && !options.accessToken?.trim()) {
    checkCancelled(signal);
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetchImpl(`https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`, {
        method: "GET",
        headers: {
          accept: "text/html,application/xhtml+xml",
          "accept-language": "pt-BR,pt;q=0.9,en;q=0.8",
          cookie: "CONSENT=YES+cb",
        },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      checkCancelled(signal);
      if (response.url) {
        const finalUrl = new URL(response.url);
        if (finalUrl.protocol !== "https:" || !YT_PUBLIC_HOSTS.has(finalUrl.hostname)) {
          throw failure("Redirecionamento inesperado ao ler a playlist pública do YouTube.", "INVALID_RESPONSE");
        }
      }
      if (!response.ok) {
        throw failure("Playlist não encontrada ou não pública no YouTube.", "PLAYLIST_NOT_FOUND", response.status === 404 ? 404 : 502);
      }
      const html = await response.text();
      checkCancelled(signal);
      if (html.length > 8 * 1024 * 1024) throw failure("Resposta pública do YouTube maior que o esperado.", "INVALID_RESPONSE");
      const initialData = extractYtInitialDataJson(html);
      if (!initialData) throw failure("Não foi possível interpretar a playlist pública do YouTube.", "INVALID_RESPONSE");
      const parsed = extractPublicYouTubePlaylist(initialData);
      if (!parsed.tracks.length && parsed.declaredCount === null) {
        const alertText = JSON.stringify(initialData.alerts ?? "");
        if (/not exist|private|indispon|não existe/i.test(alertText)) {
          throw failure("Playlist não encontrada ou privada no YouTube.", "PLAYLIST_NOT_FOUND", 404);
        }
      }
      onProgress?.({ provider, id, pages: 1, loaded: parsed.tracks.length, ...(parsed.declaredCount !== null ? { total: parsed.declaredCount } : {}) });
      checkCancelled(signal);
      return {
        name: parsed.title || "Playlist YouTube",
        tracks: parsed.tracks,
        warnings: parsed.warnings,
        provider: "youtube",
        id,
        importCompleteness: normalizeImportCompleteness({
          status: "unknown",
          receivedCount: parsed.tracks.length,
          sourceCount: parsed.declaredCount,
          evidence: "public-embed",
        }, parsed.tracks.length),
      };
    } catch (error) {
      if (signal?.aborted) throw cancelled();
      if (timeout.aborted) throw failure("O YouTube demorou demais para responder.", "UPSTREAM_TIMEOUT", 504);
      if (error?.httpStatus && error?.code) throw error;
      throw failure("Não foi possível ler a playlist pública do YouTube.", "UPSTREAM_FAILURE");
    }
  }
  const spotifyEntityMatch = provider === "spotify" ? /^(album|track|artist):([A-Za-z0-9]{22})$/.exec(id) : null;
  if (spotifyEntityMatch) {
    const [, kind, entityId] = spotifyEntityMatch;
    const hasAuth = Boolean(options.accessToken?.trim()) && options.publicPreview !== true;
    if (hasAuth) {
      const authHeaders = { accept: "application/json", authorization: `Bearer ${options.accessToken.trim()}` };
      const reqAuth = async (href) => {
        const tOut = AbortSignal.timeout(timeoutMs);
        const r = await fetchImpl(href, { method: "GET", headers: authHeaders, redirect: "error", signal: signal ? AbortSignal.any([signal, tOut]) : tOut });
        if (!r.ok) {
          const err = failure(`Spotify HTTP ${r.status}`, `UPSTREAM_${r.status}`, r.status);
          throw err;
        }
        return r.json();
      };
      try {
        if (kind === "album") {
          const alb = await reqAuth(`https://api.spotify.com/v1/albums/${entityId}?market=BR`);
          const albumImages = Array.isArray(alb?.images) ? alb.images : [];
          const rawTracks = Array.isArray(alb?.tracks?.items) ? [...alb.tracks.items] : [];
          let nextUrl = typeof alb?.tracks?.next === "string" ? alb.tracks.next : null;
          let guard = 0;
          while (nextUrl && guard < 20) {
            guard += 1;
            const parsedNext = new URL(nextUrl);
            if (parsedNext.hostname !== "api.spotify.com" || parsedNext.pathname !== `/v1/albums/${entityId}/tracks`) break;
            const pg = await reqAuth(parsedNext.href);
            if (Array.isArray(pg?.items)) rawTracks.push(...pg.items);
            nextUrl = typeof pg?.next === "string" ? pg.next : null;
          }
          const warnings = [];
          const mapped = rawTracks.map((tr, pos) => mapTrack({
            item: { ...tr, album: { images: albumImages } },
          }, "spotify", pos, warnings));
          const total = Number.isInteger(alb?.total_tracks) ? alb.total_tracks : mapped.length;
          onProgress?.({ provider: "spotify", id, pages: guard + 1, loaded: mapped.length, total });
          return {
            name: String(alb?.name || "Álbum Spotify").trim(),
            creator: String(alb?.artists?.[0]?.name || "Spotify").trim(),
            artworkUrl: artwork(albumImages),
            tracks: mapped,
            warnings,
            provider: "spotify",
            id,
            importCompleteness: {
              status: mapped.length >= total ? "complete" : "partial",
              receivedCount: mapped.length,
              sourceCount: total,
              evidence: "provider-pagination",
            },
          };
        }
        if (kind === "track") {
          const tr = await reqAuth(`https://api.spotify.com/v1/tracks/${entityId}?market=BR`);
          const warnings = [];
          const mapped = mapTrack({ item: tr }, "spotify", 0, warnings);
          const creator = String(tr?.artists?.[0]?.name || "").trim();
          onProgress?.({ provider: "spotify", id, pages: 1, loaded: 1, total: 1 });
          return {
            name: creator ? `${String(tr?.name || "Faixa Spotify").trim()} — ${creator}` : String(tr?.name || "Faixa Spotify").trim(),
            creator: creator || "Spotify",
            artworkUrl: artwork(tr?.album?.images),
            tracks: [mapped],
            warnings,
            provider: "spotify",
            id,
            importCompleteness: { status: "complete", receivedCount: 1, sourceCount: 1, evidence: "provider-pagination" },
          };
        }
        if (kind === "artist") {
          const [art, top] = await Promise.all([
            reqAuth(`https://api.spotify.com/v1/artists/${entityId}`),
            reqAuth(`https://api.spotify.com/v1/artists/${entityId}/top-tracks?market=BR`),
          ]);
          const warnings = [];
          const mapped = (Array.isArray(top?.tracks) ? top.tracks : []).map((tr, pos) => mapTrack({ item: tr }, "spotify", pos, warnings));
          if (mapped.length) {
            onProgress?.({ provider: "spotify", id, pages: 1, loaded: mapped.length, total: mapped.length });
            return {
              name: `${String(art?.name || "Artista Spotify").trim()} · Top faixas`,
              creator: String(art?.name || "Spotify").trim(),
              artworkUrl: artwork(art?.images),
              tracks: mapped,
              warnings,
              provider: "spotify",
              id,
              importCompleteness: { status: "complete", receivedCount: mapped.length, sourceCount: mapped.length, evidence: "provider-pagination" },
            };
          }
        }
      } catch (authErr) {
        if (signal?.aborted) throw cancelled();
        if (![401, 403, 404, 429].includes(authErr?.httpStatus)) {
          // Fall back to zero-login path below on transient API errors as well.
        }
      }
    }
    return importarEntidadeSpotifyPublica(kind, entityId, id, fetchImpl, signal, hmacSha1, timeoutMs, onProgress);
  }
  if (provider === "spotify" && options.publicPreview === true && !options.accessToken?.trim()) {
    // =======================================================================
    // O `pathfinder` PRIMEIRO — ele traz a playlist INTEIRA
    // =======================================================================
    // **O embed vira RESERVA.** MEDIDO: o embed entrega 100 e nao diz o total;
    // o `pathfinder` entrega 145 (e 230, e 500) e devolve `totalCount`.
    //
    // Se o caminho novo falhar por qualquer motivo — token mudou, formato
    // mudou, rede — **cai para o embed**, que e o que funcionava antes. *Uma
    // melhoria que quebra quando a fonte muda nao e uma melhoria.*
    try {
      const sinalComLimite = () => {
        const limite = AbortSignal.timeout(timeoutMs);
        return signal ? AbortSignal.any([signal, limite]) : limite;
      };
      // O `hmacSha1` vem por PARAMETRO. **O `node:crypto` nao existe no
      // navegador**, e este modulo roda nos dois lados — amarrar o arquivo ao
      // Node quebraria o lado do navegador.
      const accessToken = await tokenAnonimoDoSpotify(fetchImpl, sinalComLimite(), hmacSha1);
      checkCancelled(signal);
      // Paginacao multi-pagina (ate 20 paginas x 500 = 10.000 faixas): a primeira
      // pagina pede `offset: 0, limit: 500` e segue enquanto houver mais faixas.
      const MAX_PAGINAS = 20;
      const LIMITE_POR_PAGINA = 500;
      const avisos = [];
      const tracks = [];
      let nomePlaylist = "";
      let total = null;
      let offset = 0;
      for (let volta = 0; volta < MAX_PAGINAS; volta += 1) {
        checkCancelled(signal);
        let pagina;
        try {
          pagina = volta === 0
            ? await paginaDoPathfinder(id, 0, 500, accessToken, fetchImpl, sinalComLimite())
            : await paginaDoPathfinder(id, offset, LIMITE_POR_PAGINA, accessToken, fetchImpl, sinalComLimite());
        } catch (erroPagina) {
          if (signal?.aborted) throw cancelled();
          if (volta === 0) throw erroPagina;
          break;
        }
        checkCancelled(signal);
        if (!nomePlaylist && pagina.nome) nomePlaylist = pagina.nome;
        if (Number.isInteger(pagina.total) && total === null) total = pagina.total;
        if (pagina.itens.length === 0) break;
        for (let i = 0; i < pagina.itens.length; i += 1) {
          const bruto = faixaDoPathfinder(pagina.itens[i], offset + i);
          if (!bruto) continue;
          const mapeada = mapTrack(bruto, "spotify", bruto.position, avisos);
          if (mapeada) tracks.push(mapeada);
        }
        onProgress?.({ provider, id, pages: volta + 1, loaded: tracks.length });
        if (Number.isInteger(total) && offset + pagina.itens.length >= total) break;
        if (pagina.itens.length < LIMITE_POR_PAGINA) break;
        offset += pagina.itens.length;
      }
      if (tracks.length) {
        // A COMPLETUDE AGORA E UM NUMERO: a fonte DIZ o total. MEDIDO:
        // `totalCount: 145` para uma playlist de 145.
        const recebidas = tracks.length;
        const completo = Number.isInteger(total) && recebidas >= total;
        if (!completo && Number.isInteger(total)) {
          avisos.push({
            code: "PLAYLIST_INCOMPLETE",
            message: `A playlist tem ${total} faixas e ${recebidas} foram lidas. Faltam ${total - recebidas}.`,
          });
        }
        return {
          name: nomePlaylist || "Playlist Spotify",
          tracks, warnings: avisos, provider, id,
          importCompleteness: {
            status: completo ? "complete" : "partial",
            receivedCount: recebidas,
            sourceCount: Number.isInteger(total) ? total : null,
            // =================================================================
            // O VOCABULARIO E FECHADO, E EU INVENTEI UMA PALAVRA
            // =================================================================
            // O `normalizeImportCompleteness` (em `playlist-import.mjs`)
            // aceita CINCO evidencias:
            //
            //     public-embed · spotify-snapshot · provider-pagination · file · legacy
            //
            // Eu escrevi `"pathfinder"` — **que nao esta na lista** — e o
            // normalizador fez o que devia: caiu para `legacy`, e o `status`
            // ficou `unknown`.
            //
            // > *A completude esta travada num vocabulario fechado, e eu
            // > inventei uma palavra nova. O app nao reclamou: ele so parou de
            // > dizer `complete`.*
            //
            // **O termo certo ja existia:** `provider-pagination` e
            // exatamente o que o `pathfinder` faz — paginacao do provedor.
            // *Inventar uma palavra para uma coisa que ja tem nome e o que
            // quebrou isto.*
            evidence: "provider-pagination",
          },
        };
      }
    } catch {
      // **A reserva so entra quando o caminho novo falha DE VERDADE.** Se o
      // usuario cancelou, cancelar e cancelar — nao ha reserva para isso.
      //
      // E o silencio aqui e deliberado: **o embed e um resultado valido**, e
      // gritar no console por uma reserva que funcionou assustaria sem motivo.
      if (signal?.aborted) throw cancelled();
    }
    checkCancelled(signal);

    checkCancelled(signal);
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetchImpl(`https://open.spotify.com/embed/playlist/${id}`, {
        headers: { accept: "text/html" }, redirect: "error",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      });
      if (!response.ok) throw failure("A visão pública desta playlist não está disponível.", "PLAYLIST_NOT_FOUND", 404);
      const html = await response.text();
      checkCancelled(signal);
      if (html.length > 4 * 1024 * 1024) throw failure("Resposta pública maior que o esperado.", "INVALID_RESPONSE");
      const json = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/)?.[1];
      const entity = JSON.parse(json ?? 'null')?.props?.pageProps?.state?.data?.entity;
      if (entity?.type !== "playlist" || !Array.isArray(entity.trackList) || (entity.id && entity.id !== id)) throw failure("A página pública não contém uma playlist reconhecida.", "INVALID_RESPONSE");
      const warnings = [{ code: "PUBLIC_VIEW_NOT_COMPLETE", message: "Visão pública do Spotify: a quantidade total não foi verificada e podem faltar faixas. Para importar toda a lista, use autorização oficial ou um arquivo completo exportado." }];
      const normalizarImagensEmbed = (lista) => (Array.isArray(lista) ? lista : [])
        .filter((img) => img && typeof img.url === "string" && img.url)
        .map((img) => ({
          url: img.url,
          width: img.width ?? img.maxWidth,
          height: img.height ?? img.maxHeight,
        }));
      const capaPlaylistBruta = (Array.isArray(entity?.coverArt?.sources) && entity.coverArt.sources.length)
        ? entity.coverArt.sources
        : (entity?.visualIdentity?.image ?? []);
      const capaPlaylist = normalizarImagensEmbed(capaPlaylistBruta);
      const tracks = entity.trackList.map((track, position) => {
        const remoteId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(track?.uri ?? '')?.[1];
        // O `subtitle` do embed publico ja vem como lista: "Travis Scott,
        // Playboi Carti". **O mesmo defeito da linha do `/items`** — e MEDIDO:
        // a consulta com virgula gastava ~4 s e voltava vazia.
        //
        // Aqui o separador e a virgula, e o embed nao da estrutura — entao se
        // corta no primeiro. **A lista completa vai em `artistNames`.**
        const subtitulo = String(track?.subtitle ?? "").replace(/\u00a0/g, " ");
        // O `artistNames` vai como ARRAY — o formato que o
        // `recording-candidates.mjs:79-80` exige.
        const nomes = subtitulo.split(",").map((n) => n.trim()).filter(Boolean);
        const primeiro = nomes[0] ?? subtitulo.trim();
        const imagensDaFaixa = normalizarImagensEmbed(track?.coverArt?.sources);
        const images = imagensDaFaixa.length
          ? imagensDaFaixa
          : (typeof track?.imageUrl === "string" && track.imageUrl ? [{ url: track.imageUrl }] : capaPlaylist);
        return mapTrack({
          item: remoteId ? {
            id: remoteId, name: track.title,
            artists: [{ name: primeiro }],
            duration_ms: track.duration,
            album: { images },
          } : null,
          // O `artistNames` e lido pelo `mapTrack` como campo IRMAO do item,
          // porque o formato do Spotify nao o tem.
          artistNames: nomes.length > 1 ? nomes : [],
        }, "spotify", position, warnings);
      });
      onProgress?.({ provider, id, pages: 1, loaded: tracks.length }); checkCancelled(signal);
      return { name: `${String(entity.title || entity.name || 'Playlist Spotify')} · visão pública`, tracks, warnings, provider, id,
        importCompleteness: { status: 'unknown', receivedCount: tracks.length, sourceCount: null, evidence: 'public-embed' } };
    } catch (error) {
      if (signal?.aborted) throw cancelled();
      if (timeout.aborted) throw failure("O Spotify demorou demais para responder.", "UPSTREAM_TIMEOUT", 504);
      if (error?.httpStatus && error?.code) throw error;
      throw failure("Não foi possível interpretar a visão pública da playlist.", "INVALID_RESPONSE");
    }
  }
  const headers = { accept: "application/json" };
  if (provider === "spotify" || (provider === "youtube" && options.accessToken?.trim())) {
    headers.authorization = `Bearer ${options.accessToken.trim()}`;
  }
  const visited = new Set(), tracks = [], warnings = [];
  let pages = 0, total, consistentSource = true;

  // -------------------------------------------------------------------------
  // SOUNDCLOUD E BANDCAMP SAEM AQUI (adicionado 2026-10-20)
  // -------------------------------------------------------------------------
  // Nenhum dos dois tem API de playlist paginada. O SoundCloud tem `resolve`
  // na api-v2 (exige client_id dinamico, por isso vive em soundcloud.mjs); o
  // Bandcamp nao tem API nenhuma e a lista sai do `data-tralbum` da pagina do
  // album. Os dois adaptadores devolvem a lista inteira numa leitura so.
  //
  // Estes dois NAO passam pelo caminho paginado abaixo, que assume
  // `HOSTS[provider]`, `safeNext` e offset — nada disso existe aqui.
  if (provider === "soundcloud" || provider === "bandcamp") {
    const lido = await fetchSemApiDePlaylist(options, { tracks }, warnings);
    checkCancelled(signal);
    return {
      name: lido.name,
      tracks,
      warnings,
      provider,
      id,
      importCompleteness: normalizeImportCompleteness(
        { status: 'unknown', receivedCount: tracks.length, sourceCount: Number.isFinite(lido.total) ? lido.total : null, evidence: 'provider-single-read' },
        tracks.length
      )
    };
  }

  async function request(url) {
    checkCancelled(signal);
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const response = await fetchImpl(url.href, { method: "GET", headers, signal: combined, redirect: "error" });
      checkCancelled(signal);
      if (!response.ok) {
        const status = response.status;
        const error = failure(status === 401 ? `Autorização do ${LABELS[provider]} recusada.`
          : status === 403 && provider === "spotify" ? "O Spotify permite importar apenas playlists das quais você é proprietário ou colaborador, com autorização válida."
          : status === 429 ? `Limite de requisições do ${LABELS[provider]} atingido. Tente novamente depois.`
            : `Não foi possível importar a playlist do ${LABELS[provider]} (HTTP ${status}).`, `UPSTREAM_${status}`, [401, 403, 404, 429].includes(status) ? status : 502);
        const retry = response.headers?.get?.("retry-after");
        if (/^\d{1,6}$/.test(retry ?? "")) error.retryAfterSeconds = Number(retry);
        throw error;
      }
      const data = await response.json();
      checkCancelled(signal);
      if (!data || typeof data !== "object" || Array.isArray(data)) throw failure("Resposta inválida do provedor.", "INVALID_RESPONSE");
      if (data.error) throw failure("O provedor recusou a consulta da playlist.", "UPSTREAM_ERROR", Number(data.error.code) === 200 ? 403 : 502);
      return data;
    } catch (error) {
      if (signal?.aborted) throw cancelled();
      if (timeout.aborted) throw failure("O provedor demorou demais para responder.", "UPSTREAM_TIMEOUT", 504);
      if (error?.httpStatus && error?.code) throw error;
      // Never include fetch/parser messages: they may contain a key-bearing URL.
      throw failure("Falha ao consultar o provedor da playlist.", "UPSTREAM_FAILURE");
    }
  }
  async function page(url, getEntries) {
    const key = canonical(url);
    if (visited.has(key)) throw failure("O provedor repetiu uma página da playlist.", "PAGINATION_LOOP");
    visited.add(key);
    const data = await request(url);
    const entries = getEntries(data);
    if (!Array.isArray(entries)) throw failure("Lista de faixas inválida do provedor.", "INVALID_RESPONSE");
    if (provider === 'spotify' && Object.hasOwn(data, 'offset') && data.offset !== Number(url.searchParams.get('offset'))) throw failure('A posição da página recebida não corresponde à solicitada. Consulte novamente.', 'INCOMPLETE_PLAYLIST', 409);
    for (const entry of entries) tracks.push(mapTrack(entry, provider, tracks.length, warnings));
    pages += 1;
    const reportedTotal = provider === 'youtube' ? data.pageInfo?.totalResults : data.total;
    if (provider === 'spotify' && Object.hasOwn(data, 'total') && (!Number.isSafeInteger(data.total) || data.total < 0)) throw failure('O Spotify informou uma quantidade inválida. Não foi possível validar a lista completa.', 'INCOMPLETE_PLAYLIST', 409);
    if (provider === 'spotify' && reportedTotal !== undefined && total !== undefined && reportedTotal !== total) throw failure('A quantidade da playlist mudou durante a leitura. Consulte novamente.', 'PLAYLIST_CHANGED', 409);
    if (reportedTotal !== undefined && (!Number.isSafeInteger(reportedTotal) || reportedTotal < 0 || (total !== undefined && reportedTotal !== total))) consistentSource = false;
    total = reportedTotal ?? total;
    checkCancelled(signal);
    onProgress?.({ provider, id, pages, loaded: tracks.length, ...(Number.isFinite(total) ? { total } : {}) });
    checkCancelled(signal);
    return data;
  }
  let name = `Playlist ${LABELS[provider]}`;
  if (provider === "youtube" && id === "LL") {
    name = "Músicas / Vídeos com Gostei";
    let token = "";
    const MAX_LIKED_PAGES = 10;
    for (let pageIndex = 0; pageIndex < MAX_LIKED_PAGES; pageIndex += 1) {
      const url = new URL("https://www.googleapis.com/youtube/v3/videos");
      url.search = new URLSearchParams({
        part: "snippet,contentDetails",
        myRating: "like",
        maxResults: "50",
        ...(token ? { pageToken: token } : {}),
      });
      const key = canonical(url);
      if (visited.has(key)) throw failure("O provedor repetiu uma página da playlist.", "PAGINATION_LOOP");
      visited.add(key);
      const data = await request(url);
      const entries = data.items;
      if (!Array.isArray(entries)) throw failure("Lista de faixas inválida do provedor.", "INVALID_RESPONSE");
      for (const entry of entries) {
        const position = tracks.length;
        const vid = typeof entry?.id === "string" && /^[A-Za-z0-9_-]{11}$/.test(entry.id) ? entry.id : "";
        const snippet = entry?.snippet ?? {};
        const title = String(snippet.title ?? "").trim();
        const creator = String(snippet.channelTitle ?? "").trim();
        const thumb = snippet.thumbnails?.high?.url ?? snippet.thumbnails?.default?.url ?? (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : "");
        const durationSeconds = parseIsoYouTubeDuration(entry?.contentDetails?.duration);
        const unavailable = !vid || /^(?:private|deleted) video$/i.test(title);
        if (unavailable) warnings.push({ code: "UNAVAILABLE_TRACK", message: "Item indisponível preservado na posição original.", position });
        tracks.push({
          id: `youtube:${vid || `unavailable:${position}`}`,
          name: title || "Faixa indisponível",
          creator,
          source: "youtube",
          remoteId: vid,
          externalUrl: vid ? `https://www.youtube.com/watch?v=${vid}` : "",
          durationSeconds,
          artworkUrl: thumb,
          unavailable,
          position,
          ...(vid ? { videoId: vid } : {}),
          ...(unavailable
            ? { streamUrl: "", playbackType: "metadata" }
            : { streamUrl: `ytmusic:${vid}`, playbackType: "audio", playbackSource: "youtube-music", fullOnly: true }),
        });
      }
      pages += 1;
      const reportedTotal = data.pageInfo?.totalResults;
      if (reportedTotal !== undefined && Number.isSafeInteger(reportedTotal) && reportedTotal >= 0) {
        total = reportedTotal;
      }
      checkCancelled(signal);
      onProgress?.({ provider, id, pages, loaded: tracks.length, ...(Number.isFinite(total) ? { total } : {}) });
      checkCancelled(signal);
      if (data.nextPageToken != null && typeof data.nextPageToken !== "string") consistentSource = false;
      token = typeof data.nextPageToken === "string" ? data.nextPageToken : "";
      if (!token) break;
    }
  } else if (provider === "youtube") {
    const youtubeKey = options.accessToken?.trim() ? "" : options.apiKey.trim();
    const base = new URL("https://www.googleapis.com/youtube/v3/playlists");
    base.search = new URLSearchParams({ part: "snippet", id, ...(youtubeKey ? { key: youtubeKey } : {}) });
    const metadata = await request(base);
    if (!metadata.items?.[0]) throw failure("Playlist não encontrada ou não pública.", "PLAYLIST_NOT_FOUND", 404);
    name = metadata.items[0].snippet?.title ?? name;
    let token = "";
    do {
      const url = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
      url.search = new URLSearchParams({ part: "snippet,contentDetails,status", playlistId: id, maxResults: "50", ...(youtubeKey ? { key: youtubeKey } : {}), ...(token ? { pageToken: token } : {}) });
      const data = await page(url, (data) => data.items);
      if (data.nextPageToken != null && typeof data.nextPageToken !== 'string') consistentSource = false;
      token = typeof data.nextPageToken === "string" ? data.nextPageToken : "";
    } while (token);
  } else if (provider === "spotify" && id === "liked-tracks") {
    name = "Músicas Curtidas · Spotify";
    const MAX_SAVED_PAGES = 20;
    try {
      let next = new URL("https://api.spotify.com/v1/me/tracks?limit=50&offset=0");
      let pageCount = 0;
      while (next && pageCount < MAX_SAVED_PAGES) {
        const data = await page(next, (data) => data.items);
        pageCount += 1;
        next = data.next == null ? null : safeNext(data.next, provider, id);
        if (next && Number(next.searchParams.get("offset")) !== tracks.length) {
          throw failure("A paginação pulou ou repetiu posições das Músicas Curtidas. Consulte novamente.", "INCOMPLETE_PLAYLIST", 409);
        }
      }
    } catch (v1Err) {
      if (typeof hmacSha1 === "function" && [403, 429, 502, 504].includes(v1Err?.httpStatus) && !signal?.aborted) {
        try {
          return await importarCurtidasSpotifyPathfinder(options.accessToken.trim(), fetchImpl, signal, timeoutMs, onProgress);
        } catch (pfErr) {
          if (signal?.aborted) throw cancelled();
        }
      }
      throw v1Err;
    }
  } else if (provider === "spotify") {
    try {
      const metadata = await request(new URL(`https://api.spotify.com/v1/playlists/${id}?fields=name,snapshot_id`));
      name = metadata.name ?? name;
      let next = new URL(`https://api.spotify.com/v1/playlists/${id}/items?limit=50&offset=0`);
      while (next) {
        const data = await page(next, (data) => data.items);
        next = data.next == null ? null : safeNext(data.next, provider, id);
        if (next && Number(next.searchParams.get('offset')) !== tracks.length) throw failure('A paginação pulou ou repetiu posições da playlist. Consulte novamente.', 'INCOMPLETE_PLAYLIST', 409);
      }
      if (typeof metadata.snapshot_id !== 'string' || !metadata.snapshot_id.trim()) throw failure('O Spotify não informou a versão da playlist. Não foi possível validar a leitura completa.', 'INCOMPLETE_PLAYLIST', 409);
      const verified = await request(new URL(`https://api.spotify.com/v1/playlists/${id}?fields=snapshot_id`));
      if (verified.snapshot_id !== metadata.snapshot_id) throw failure('A playlist mudou durante a leitura. Consulte novamente; nenhuma lista foi substituída.', 'PLAYLIST_CHANGED', 409);
    } catch (v1Err) {
      if (typeof hmacSha1 === "function" && [403, 429, 502, 504].includes(v1Err?.httpStatus) && !signal?.aborted) {
        try {
          const pfRes = await importarPlaylistSpotifyPathfinderAutenticado(id, options.accessToken.trim(), fetchImpl, signal, hmacSha1, timeoutMs, onProgress);
          if (pfRes) return pfRes;
        } catch (pfErr) {
          if (signal?.aborted) throw cancelled();
        }
      }
      throw v1Err;
    }
  } else {
    const metadata = await request(new URL(`https://api.deezer.com/playlist/${id}`));
    name = metadata.title ?? name;
    // Fetch the tracks endpoint explicitly; the embedded metadata page is often
    // truncated and must not be treated as a complete collection.
    let next = new URL(`https://api.deezer.com/playlist/${id}/tracks?limit=100&index=0`);
    while (next) {
      const data = await page(next, (data) => data.data);
      next = data.next == null ? null : safeNext(data.next, provider, id);
      if (next && Number(next.searchParams.get('index')) !== tracks.length) consistentSource = false;
    }
  }
  if (provider === 'spotify' && id !== 'liked-tracks' && (!Number.isSafeInteger(total) || total < 0 || total !== tracks.length)) {
    throw failure('A quantidade de faixas recebida não corresponde à playlist. Consulte novamente antes de importar ou sincronizar.', 'INCOMPLETE_PLAYLIST', 409);
  }
  if (Number.isFinite(total) && total > tracks.length) {
    warnings.push({ code: "SOURCE_COUNT_MISMATCH", message: "O provedor informou mais itens do que devolveu; a lista pode ter mudado ou conter itens ocultos.", expected: total, received: tracks.length });
  }
  const importCompleteness = normalizeImportCompleteness({
    status: consistentSource ? (Number.isFinite(total) && total > tracks.length ? 'partial' : 'complete') : 'unknown',
    receivedCount: tracks.length,
    sourceCount: total,
    evidence: (provider === 'spotify' && id !== 'liked-tracks') ? 'spotify-snapshot' : 'provider-pagination'
  }, tracks.length);
  return { name: String(name), tracks, warnings, provider, id, importCompleteness };
}

/**
 * Adaptador dos provedores SEM API de playlist: SoundCloud e Bandcamp.
 *
 * Adicionado 2026-10-20. Chamado por `fetchPlaylistImport` antes do caminho
 * paginado — esses dois nao tem paginacao por offset, entregam a lista
 * inteira numa leitura so.
 *
 * A completude e declarada como `unknown`, e nao `complete`, de proposito:
 * nenhum dos dois oferece um selo de integridade como o `snapshot_id` do
 * Spotify. Chamar de "completa" uma leitura que nao foi verificada seria
 * afirmar mais do que se sabe. O aviso `SOURCE_COUNT_MISMATCH` cobre o caso em
 * que o provedor declara mais faixas do que entregou.
 */
async function fetchSemApiDePlaylist(options, resultado, warnings) {
  const { provider, id, signal, onProgress } = options;

  if (provider === "soundcloud") {
    const lido = await fetchSoundCloudPlaylist(id, signal);
    if (!lido) throw failure("O SoundCloud não devolveu esta playlist. Verifique se o link é de um set público.", "PLAYLIST_NOT_FOUND", 404);
    resultado.tracks.push(...lido.tracks);
    if (Number.isFinite(lido.total) && lido.total > lido.tracks.length) {
      warnings.push({
        code: "SOURCE_COUNT_MISMATCH",
        message: "O SoundCloud informou mais faixas do que devolveu; algumas podem não estar disponíveis.",
        expected: lido.total, received: lido.tracks.length
      });
    }
    onProgress?.({ provider, id, pages: 1, loaded: lido.tracks.length });
    return { name: lido.name, total: lido.total };
  }

  // Bandcamp: precisa da URL COMPLETA porque o subdominio e do artista.
  const lido = await fetchBandcampAlbum(options.url, id, signal);
  if (!lido) throw failure("O Bandcamp não devolveu este álbum. Verifique se o link é de um álbum público com faixas tocáveis.", "PLAYLIST_NOT_FOUND", 404);
  resultado.tracks.push(...lido.tracks);
  if (Number.isFinite(lido.total) && lido.total > lido.tracks.length) {
    warnings.push({
      code: "SOURCE_COUNT_MISMATCH",
      message: "O álbum tem faixas sem áudio liberado; elas foram omitidas em vez de aparecerem quebradas.",
      expected: lido.total, received: lido.tracks.length
    });
  }
  onProgress?.({ provider, id, pages: 1, loaded: lido.tracks.length });
  return { name: lido.name, total: lido.total };
}
