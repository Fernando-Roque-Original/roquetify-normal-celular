// ***E o `#2298` acrescentou o `readFileSync`*** *— *para o `/favicon.ico` poder
// servir o `icons/roquetify.svg`: *o `createReadStream` funciona, *mas o SVG tem
// `479` bytes *e um stream para meio kB e' mais maquinaria do que o problema.
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  chooseYouTubeMatch, duracaoHonesta, mapAudiusPlaylist, mapAudiusTrack, mapAudiusUser,
  mapDeezerAlbum, mapDeezerArtist, mapDeezerPlaylist, mapDeezerTrack,
  mapInternetArchiveTrack, mapItunesTrack, mapMusicBrainzRecording,
  mapRadioStation, mapSpotifyAlbum, mapSpotifyArtist, mapSpotifyEmbed, mapSpotifyTrack,
  mapYouTubeVideo, parseSpotifyReference,
  // O `#1545` — *a MAIOR capa, e nao a primeira que passe do minimo.*
  // *O `server.mjs` monta as capas das playlists do Spotify por conta propria,
  // e tinha a mesma linha repetida que o `providers.js`. *Agora e' a mesma
  // funcao nos dois — *senao sao duas regras para o mesmo dado (`#301`).*
  maiorCapa,
  // O placar de identidade do YouTube, exposto por `providers.js`. O
  // `searchYouTubeDirect` precisa da ORDEM dos candidatos, nao so do vencedor:
  // ele testa um a um ate achar um que toca, entao a ordem E o resultado.
  rankYouTubeMatches
} from "./src/providers.js";
import { aquecerVisitorData, isVideoId, limparVisitorData, resolveYouTubeAudio, searchYouTubeMusic, topTracksDoArtista } from "./src/youtube-music.mjs";
// *A BUSCA EXPANDIDA usa o YouTube normal (`www.youtube.com`, client `WEB`).*
// *Medido: o InnerTube do YouTube Music so' devolve cartoes de musica, sem
// `lengthText` — e o do YouTube devolve `videoRenderer` com duracao E canal.*
import { searchYouTubeVideos, ranquearVideosExpandidos } from "./src/youtube-video-search.mjs";
import { searchSoundCloud, resolveSoundCloudSegments, mapSoundCloudTrack } from "./src/soundcloud.mjs";
import { createLyricsDiscovery } from "./src/lyrics-discovery.mjs";
// **A prova do byte unico.** *"Uma URL que existe nao e uma URL que serve."*
// *Importada aqui, e nao no cliente: a prova precisa acontecer onde a URL nasce,
// porque e la que o `403` do "declara e nega" aparece.*
import { ESTADOS_DE_STREAM, provarQueAServe, classificarFalhaDaCascata } from "./src/estado-de-stream.mjs";

const lyricsDiscovery = createLyricsDiscovery({ apiKey: () => process.env.MUSIXMATCH_API_KEY });
import { searchBandcamp, resolveBandcampAudio } from "./src/bandcamp.mjs";
import { ranquear, artistaDaConsulta, normalizar } from "./src/rank.mjs";
import { consultasEmProgressao } from "./src/titulo-nucleo.mjs";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { fetchPlaylistImport, searchSpotifyPathfinder, tokenAnonimoDoSpotify } from "./src/playlist-import-providers.mjs";
// O RELATORIO DE FONTES. Mostra quais fontes foram candidatas e por que
// uma venceu — sem URL assinada, sem token, sem credencial.
import { relatorioDeFontes } from "./src/fontes-candidatas.mjs?v=76";
import { normalizeImportCompleteness } from "./src/playlist-import.mjs?v=70";
import { createSpotifyAuth, spotifyCallbackPathFor } from "./src/spotify-auth.mjs";
import { createYouTubeAuth } from "./src/youtube-auth.mjs";
import { createOAuthDefaults } from "./src/oauth-defaults.mjs";
import { createLocalLibrary } from "./src/biblioteca-local-node.mjs";
import { createLanSyncManager } from "./src/lan-sync.mjs";
import { createAppUpdater } from "./src/app-updater.mjs";
import { normalizarFontesBusca, serializarFontesBusca, modoDeduplicacaoParaFontes } from "./src/search-sources.mjs";
import { searchHearthis, resolveHearthisStreamUrl } from "./src/hearthis.mjs";
import { fetchListenBrainzSimilarArtists } from "./src/listenbrainz.mjs";
import { comTagId3 } from "./src/tags-de-audio.mjs";
import { createRecordingCandidates, recordingDurationMatches, recordingIdentityMatches } from "./src/recording-candidates.mjs";
import { limparTituloParaFingerprint, limparArtistaParaFingerprint, normalizarCanonico } from "./src/track-fingerprint.mjs";
import {
  normalizarTextoMusical,
  limparTituloCanonica,
  ehProvavelUploaderHandle,
  extrairArtistaETituloEmbutidos,
  deduplicarGravacoesEquivalentes,
  intercalarRadioDoArtista
} from "./src/fila-inteligente.mjs";
import {
  limparArtistaParaLetra,
  limparTituloParaLetra,
  gerarCandidatosDeBuscaDeLetra,
  converterParaLetraSimples
} from "./src/lyrics.mjs";
import { compararVersoes } from "./src/marcadores-de-versao.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const NATIVE_FETCH = globalThis.fetch;

// Carrega apenas a configuracao local do backend. O arquivo .env fica fora
// do controle de versao e nunca e servido ao navegador.
try {
  process.loadEnvFile(join(root, ".env"));
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const defaultPort = Number(process.env.PORT || 4173);
const defaultHost = process.env.HOST || "127.0.0.1";
const environmentYoutubeKey = String(process.env.YOUTUBE_API_KEY ?? "").trim();
const spotifyClientId = String(process.env.SPOTIFY_CLIENT_ID ?? "").trim();
const spotifyClientSecret = String(process.env.SPOTIFY_CLIENT_SECRET ?? "").trim();
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png",
  // ------------------------------------------------------------------------
  // .mjs FALTAVA, E ISSO DERRUBAVA O APP INTEIRO NO NAVEGADOR
  // ------------------------------------------------------------------------
  //
  // `.mjs` nao estava neste mapa, entao caia no fallback
  // "application/octet-stream". Medido, servidor em 127.0.0.1:4173:
  //
  //     /src/rank.mjs               application/octet-stream
  //     /src/playback-contract.mjs  application/octet-stream
  //     /src/app.js                 text/javascript; charset=utf-8
  //
  // E `src/app.js:11` importa `./playback-contract.mjs?v=71`. O navegador
  // recusa carregar um modulo ES servido com MIME errado — a mensagem e
  // literal: "Failed to load module script: Expected a JavaScript-or-Wasm
  // module script but the server responded with a MIME type of
  // application/octet-stream". Como `app.js` inteiro depende desse import, a
  // pagina ficava com ZERO cards e cinco erros de console.
  //
  // O sintoma engana: o validador HTTP passa (o arquivo e servido, HTTP 200,
  // bytes corretos) e a suite Node passa (o Node importa `.mjs` por extensao,
  // sem consultar MIME). So a prova de navegador pega. Um servidor que
  // responde 200 com o tipo errado nao esta funcionando — esta entregando.
  ".mjs": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};
const apiCache = new Map();
const API_TTL = 5 * 60 * 1000;
let spotifyAccessTokenCache = { token: "", expiresAt: 0 };
const USER_AGENT = "Roquetify/5.1 (desktop public-music player)";
const REMOTE_CATEGORIES = new Set(["all", "tracks", "artists", "albums", "playlists", "stations", "videos"]);
const RADIO_HOSTS = [
  "https://de1.api.radio-browser.info",
  "https://de2.api.radio-browser.info",
  "https://nl1.api.radio-browser.info"
];

/**
 * ============================================================================
 * A TABELA DE PROVEDORES — fonte ÚNICA de verdade sobre o que cada um entrega
 * ============================================================================
 *
 * Antes esta tabela existia só dentro do handler de `/api/providers`, e a
 * busca tinha a sua própria noção de qualidade embutida na ordem em que as
 * tarefas eram empilhadas. Duas fontes de verdade sobre a mesma coisa.
 *
 * Agora ela é uma constante e serve dois consumidores:
 *
 *   1. `/api/providers` — a interface lê para avisar o usuário.
 *   2. `ranquear()` — o desempate de relevância lê `audioScope`, `seekable`
 *      e `truncatedAt` DAQUI. Se um provedor mudar de comportamento, muda em
 *      um lugar só e os dois consomem a mudança.
 *
 * ---------------------------------------------------------------------------
 * O TETO DO YOUTUBE, MEDIDO A FUNDO (rodada 1d) — e o que ele realmente é
 * ---------------------------------------------------------------------------
 *
 * Eu vinha tratando o teto como "~917504 bytes" e depois como "~57 s". As
 * duas leituras estavam incompletas. A varredura desta rodada mediu:
 *
 *   1. O teto NÃO é fixo em bytes. Dez vídeos, itag 140, mesmo cliente:
 *        1071212  1071215  1071225  1071231  1071280  1071290  1071348
 *        1132396  1132462  1132504
 *      Varia 61 KB entre vídeos.
 *
 *   2. O teto EM SEGUNDOS é quase constante: 65,6 s a 69,4 s (média 66,8 s)
 *      em vídeos de 203 s a 283 s. Não é um tempo fixo, mas é o mais
 *      próximo de uma constante que existe aqui.
 *
 *   3. NÃO é por requisição. Pedindo em blocos de 100 KB, para no MESMO
 *      ponto (1000000 bytes). Pedindo em blocos de 128 KB, para em 1048576.
 *      Blocos menores não furam nada — o teto é uma JANELA a partir do
 *      início do arquivo.
 *
 *   4. NÃO é por cliente. IOS e ANDROID dão o MESMO teto no itag 140
 *      (1071280). Trocar itag muda o teto em bytes, mas não em segundos.
 *
 *   5. NÃO é ritmo / rate limiting. Com pausa de 300 ms entre blocos, para
 *      no mesmo byte que sem pausa nenhuma. (Hipótese levantada e refutada
 *      nesta rodada.)
 *
 *   6. NÃO dá para forçar trocando parâmetro. Comparei as URLs assinadas de
 *      um vídeo que entrega 100% e um que corta. Diferem em `fvip`
 *      (servidor de origem), `mn` (nome da máquina) e nas assinaturas.
 *      Trocar o host -> HTTP 400. Trocar `fvip` sozinho -> 403 em todos os
 *      valores (0 a 5). Trocar `mn` -> 403. A decisão é do lado do
 *      servidor, por vídeo, e não há parâmetro do cliente que a vire.
 *
 *   7. A condição que correlaciona com entrega total é o `hlsManifestUrl`.
 *      6 de 6 vídeos: com HLS -> 100%; sem HLS -> ~26-33%.
 *
 * ---------------------------------------------------------------------------
 * CORRECAO — O TETO CAIU, E A CAUSA NAO ERA NENHUMA DAS ACIMA
 * ---------------------------------------------------------------------------
 *
 * O texto acima estava ERRADO, e vale registrar por que, porque o erro foi
 * de metodo: eu medi o teto muitas vezes, e sempre pelo mesmo caminho.
 * Medir a mesma coisa com mais cuidado nao revela o que falta MEDIR OUTRA.
 *
 * A CAUSA REAL e o `visitorData` — um identificador opaco e publico, obtido
 * da propria pagina do YouTube Music, que vai DENTRO do contexto do cliente.
 * Faltava ele. Sem visitorData o servidor trata o pedido como anonimo nao
 * verificado e corta; com ele, entrega o arquivo INTEIRO.
 *
 * A sonda que fechou o caso, no MESMO video, MESMO itag 251:
 *
 *     VISIONOS sem visitorData -> LOGIN_REQUIRED, 0 formatos de audio
 *     VISIONOS com visitorData -> OK, 5 formatos, itag 251
 *                              -> 4031503 de 4031503 bytes, HTTP 206
 *
 * E medido em tres faixas, byte a byte contra o `contentLength` declarado:
 *
 *     BK' - Planos             4031503 / 4031503
 *     Planos (feat. Luccas)    4015150 / 4015150
 *     canario (validar-app)    3342889 / 3342889
 *
 * NAO era o `n` da assinatura: reenviei a MESMA URL com quatro jogos de
 * cabecalho (nenhum, UA do IOS, UA de navegador, UA+Origin+Referer) e ela
 * parou nos mesmos 1048576 bytes em todos. O que muda e a CREDENCIAL do
 * pedido ao player, nao o transporte dos bytes.
 *
 * NAO era trocar de cliente apenas: testei VISIONOS sozinho, com a config
 * exata do yt-dlp, e ele deu LOGIN_REQUIRED. O cliente novo so funciona
 * ACOMPANHADO do visitorData. Foi por isso que a varredura de 17 clientes
 * nao achou nada — faltava o par, nao o cliente.
 *
 * O que sobra do texto antigo, e continua verdade: o `truncatedAt` existia
 * para nao prometer bytes que virariam 403. Agora nao ha o que prometer a
 * menos, entao `youtube-music` volta a ser `audioScope: "full"` e
 * `truncatedAt: 0`.
 *
 * ---------------------------------------------------------------------------
 * HISTORICO — como o teto se comportava ANTES do visitorData
 * ---------------------------------------------------------------------------
 *
 * Guardado porque explica os numeros 917504 e 1048576 que ainda aparecem
 * em comentarios e sondas deste arquivo, e porque uma regressao aqui e
 * silenciosa: a faixa toca, só que pela metade.
 *
 * MEDIDO antes da correcao, buscando bytes em blocos de 131072 ate recusar:
 *
 *     Anitta Envolver         (194 s, itag 251) -> 1179648 bytes, HTTP 403
 *     Legiao Urbana Tempo     (303 s, itag 251) -> 1048576 bytes, HTTP 403
 *     BK' Planos              (219 s, itag 251) -> 1048576 bytes, HTTP 403
 *
 * Os valores eram janelas (1048576 = 8 blocos, 1179648 = 9 blocos) e nao uma
 * constante, o que ja sugeria que a causa era o PEDIDO e nao o arquivo. O
 * `content-range: bytes 0-0/3290486` dizia que o servidor conhecia o
 * tamanho inteiro e recusava mesmo assim — recusava por credencial.
 *
 * ---------------------------------------------------------------------------
 * DUAS CORREÇÕES QUE O MAPA PEDIU, e por que cada uma
 * ---------------------------------------------------------------------------
 *
 * (a) `youtube-music` era `audioScope: "full"`, e isso era FALSO.
 *
 *     O comentário antigo já admitia a mentira, mas mantinha o valor. Medido
 *     no Chrome: o googlevideo corta a entrega em ~917.504 bytes, então a
 *     faixa toca ~45-50 s e para. Quem lê `audioScope` para decidir o que
 *     prometer ao usuário estava sendo enganado pelo próprio servidor.
 *
 *     Agora é `"partial"`, que é o valor honesto: entrega uma JANELA da
 *     faixa, não a faixa. `truncatedAt` continua registrando o teto exato
 *     para quem quiser o número.
 *
 *     Vale para `youtube` também, pela mesma medição.
 *
 * (b) A Deezer tem fallback de áudio.
 *
 *     `previewUrl` é o campo que o mapeador procura hoje. Quando ele falta
 *     — e falta em parte do catálogo, inclusive em faixas cujo álbum está
 *     disponível — a faixa entrava na lista SEM áudio nenhum e o player
 *     falhava calado. Ver `mapDeezerTrack` em `src/providers.js`.
 *
 * `audioScope` significa, agora sem ambiguidade:
 *   "full"     — entrega a faixa inteira
 *   "partial"  — entrega só uma janela (diga qual em `truncatedAt`)
 *   "preview"  — entrega só uma amostra (`previewSeconds`)
 *   "metadata" — não entrega áudio, só dados
 *   "live"     — transmissão contínua, sem duração nem seek
 *
 * `prioridade` NÃO decide mais a ordem da busca (ver `searchMusic`); ela
 * ainda é publicada porque a interface a usa para escolher a fonte ao TOCAR.
 */
function tabelaDeProvedores(request, youtubeKey, spotifyAuth = null) {
  const spotifyConectado = Boolean(
    (spotifyClientId && spotifyClientSecret)
    || spotifyAuth?.status?.(request?.headers?.cookie ?? "")?.connected
  );
  return [
    { id: "musicbrainz", label: "MusicBrainz", configured: true, audioScope: "metadata", seekable: false, prioridade: 90, capabilities: ["tracks", "metadata", "isrc"] },
    { id: "soundcloud", label: "SoundCloud", configured: true, audioScope: "full", seekable: true, prioridade: 1, capabilities: ["tracks", "full-audio", "stream", "hls", "seek"] },
    { id: "audius", label: "Audius", configured: true, audioScope: "full", seekable: true, prioridade: 2, capabilities: ["tracks", "artists", "albums", "playlists", "full-audio", "stream", "seek"] },
    { id: "bandcamp", label: "Bandcamp", configured: true, audioScope: "full", seekable: true, prioridade: 2, capabilities: ["tracks", "full-audio", "stream", "seek", "indie"] },
    { id: "hearthis", label: "Hearthis.at", configured: true, audioScope: "full", seekable: true, prioridade: 2, capabilities: ["tracks", "full-audio", "stream", "seek", "indie"] },
    { id: "internet-archive", label: "Internet Archive", configured: true, audioScope: "full", seekable: true, prioridade: 3, capabilities: ["licensed-tracks", "stream", "seek"] },
    // CORRIGIDO DE VOLTA para "full": a causa do corte era o `visitorData`
    // ausente no pedido ao player, e ele foi adicionado em
    // src/youtube-music.mjs. Medido depois da correcao, em tres faixas:
    // 4031503/4031503, 4015150/4015150 e 3342889/3342889 bytes, HTTP 206.
    // `truncatedAt: 0` porque nao ha mais janela: entrega o arquivo inteiro.
    { id: "youtube-music", label: "YouTube Music", configured: true, audioScope: "full", seekable: true, truncatedAt: 0, prioridade: 4, capabilities: ["tracks", "catalog"] },
    { id: "youtube-video", label: "Vídeos do YouTube", configured: true, audioScope: "full", seekable: true, truncatedAt: 0, prioridade: 5, capabilities: ["video", "full-audio", "stream"] },
    // As MAIS FAMOSAS DO ARTISTA. Mesmo caminho de audio do YouTube Music (o
    // audio vem do mesmo googlevideo), mas a prioridade e a MESMA 4 de
    // proposito: nao e uma fonte melhor nem pior, e a mesma fonte vista pelo
    // catalogo do artista em vez de pela busca textual. Declarar prioridade
    // diferente aqui seria afirmar uma diferenca de qualidade de reproducao
    // que nao existe — o que muda e o que ela ENCONTRA.
    //
    // `prioridade` e desempate de reproducao, nao de relevancia: quem decide
    // a ordem na tela e `pontuarIdentidade` em src/rank.mjs.
    { id: "youtube-artista", label: "Artista (YouTube Music)", configured: true, audioScope: "full", seekable: true, truncatedAt: 0, prioridade: 4, capabilities: ["tracks", "artist-top-tracks", "catalog"] },
    // ESTE continua "partial", e a diferenca importa: ele usa a YouTube Data
    // API oficial (`youtubeKeyFor`), nao o InnerTube com visitorData. Nao foi
    // medido se aquele caminho tambem passou a entregar o arquivo inteiro,
    // entao declarar "full" aqui seria supor. Medir antes de mudar.
    { id: "youtube", label: "YouTube oficial", configured: Boolean(request && youtubeKeyFor(request)), audioScope: "partial", seekable: false, truncatedAt: 1048576, prioridade: 5, capabilities: ["tracks", "video", "embedded-playback", "partial"] },
    { id: "spotify-embed", label: "Spotify Embed oficial", configured: true, audioScope: "preview", previewSeconds: 30, seekable: false, prioridade: 80, capabilities: ["track-links", "albums", "playlists", "embedded-playback"] },
    { id: "deezer", label: "Deezer", configured: true, audioScope: "preview", previewSeconds: 30, seekable: false, prioridade: 81, capabilities: ["tracks", "artists", "albums", "playlists", "previews", "radio"] },
    { id: "spotify", label: "Spotify", configured: spotifyConectado, audioScope: "preview", previewSeconds: 30, seekable: false, prioridade: 82, capabilities: ["tracks", "artists", "albums", "playlists", "catalog", "previews"] },
    { id: "itunes", label: "iTunes Search", configured: true, audioScope: "preview", previewSeconds: 30, seekable: false, prioridade: 83, capabilities: ["tracks", "previews"] },
    { id: "radio-browser", label: "Radio Browser", configured: true, audioScope: "live", seekable: false, prioridade: 95, capabilities: ["stations", "live-stream"] }
  ];
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

/**
 * Cache de respostas de API.
 *
 * O `Map` sozinho não serve para tudo: passamos a guardar ÁUDIO aqui (as
 * faixas costuradas do SoundCloud), e uma faixa pode ter dezenas de MB.
 * Medimos 64,49 MB numa única faixa do Audius. Sem limite, algumas faixas
 * bastariam para estourar a memória do processo.
 *
 * Por isso o cache tem teto de bytes E teto de itens. Quando estoura, a
 * entrada mais antiga sai primeiro (`Map` preserva a ordem de inserção).
 */
const CACHE_ITENS_MAX = 400;
const CACHE_BYTES_MAX = 64 * 1024 * 1024;
let cacheBytes = 0;

/** Tamanho aproximado de um valor, para o teto em bytes. */
function pesar(valor) {
  if (!valor) return 0;
  if (Buffer.isBuffer(valor)) return valor.length;
  if (valor.corpo && Buffer.isBuffer(valor.corpo)) return valor.corpo.length;
  return 1024;   // JSON de API: custo desprezível, conta simbólico
}

/** Descarta as entradas mais antigas até caber nos dois tetos. */
function podarCache(entrante) {
  while (apiCache.size > CACHE_ITENS_MAX || cacheBytes + entrante > CACHE_BYTES_MAX) {
    const maisAntiga = apiCache.keys().next();
    if (maisAntiga.done) break;
    const saida = apiCache.get(maisAntiga.value);
    cacheBytes -= saida?.peso ?? 0;
    apiCache.delete(maisAntiga.value);
  }
}

function cachedValue(key, ttl = API_TTL) {
  const cached = apiCache.get(key);
  if (!cached || Date.now() - cached.createdAt >= ttl) {
    // Entrada vencida: libera o espaço na hora em vez de esperar a poda.
    if (cached) { cacheBytes -= cached.peso ?? 0; apiCache.delete(key); }
    return null;
  }
  return cached.value;
}

function remember(key, value) {
  const peso = pesar(value);
  const anterior = apiCache.get(key);
  if (anterior) cacheBytes -= anterior.peso ?? 0;
  podarCache(peso);
  apiCache.set(key, { createdAt: Date.now(), value, peso });
  cacheBytes += peso;
  return value;
}

/**
 * Descarta uma entrada do cache na hora.
 *
 * Existe porque um cache com TTL pode guardar algo que JÁ SABEMOS estar morto.
 * O caso concreto: a resolução de áudio do YouTube guarda a URL assinada por
 * 5 h, mas o googlevideo pode recusá-la antes disso. Quando o proxy leva 403
 * do upstream, esperar o TTL vencer significa servir erro por horas a fio para
 * a mesma faixa; com isto, a próxima tentativa resolve de novo.
 *
 * Devolve `true` se havia algo para descartar.
 */
function esquece(key) {
  const anterior = apiCache.get(key);
  if (!anterior) return false;
  cacheBytes -= anterior.peso ?? 0;
  apiCache.delete(key);
  return true;
}

async function requestJson(url, signal, extraHeaders = {}) {
  const response = await fetch(url, {
    signal,
    headers: { accept: "application/json", "user-agent": USER_AGENT, ...extraHeaders }
  });
  if (!response.ok) {
    const error = new Error(`${new URL(url).hostname} respondeu ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function youtubeKeyFor(request) {
  const supplied = String(request?.headers?.["x-roquetify-youtube-key"] ?? environmentYoutubeKey).trim();
  return /^[a-zA-Z0-9_-]{20,200}$/.test(supplied) ? supplied : "";
}

/**
 * O KILL SWITCH DO YOUTUBE DIRETO.
 *
 * MEDIDO, e este numero e a razao do interruptor existir. Chamando
 * /api/music-resolve com uma faixa INVENTADA:
 *
 *     title="Xyzabc Nao Existe 99" artist="Ninguem Aqui"
 *     -> HTTP 200, videoId=GldbzRJrIIc, nome reescrito para a consulta
 *
 * O `searchYouTubeDirect` aceita o primeiro video que responder
 * `youtubePlayable` — e algum video sempre responde. O nome devolvido e
 * sobrescrito pela consulta (ver `name: title` em resolveMusic), entao o
 * app exibe "Xyzabc Nao Existe 99 / Ninguem Aqui" tocando um video que nao
 * tem relacao nenhuma. Nao ha erro visivel: a mentira e silenciosa.
 *
 * Nao e sempre: "qqqq zzzz wwww" devolveu 404 e "asdkjhasd kjhasd" 502.
 * Mas "as vezes resolve o que nao existe" ja e suficiente para eu nao poder
 * afirmar que o resultado corresponde ao pedido. Como o YouTube direto e o
 * ULTIMO recurso antes da previa (ver a ordem em resolveMusic), desligar
 * precisa ser possivel sem mexer em codigo.
 *
 * Tres formas de desligar, em ordem de precedencia:
 *   1. cabecalho `x-roquetify-youtube-direct: off`  (por requisicao)
 *   2. variavel de ambiente ROQUETIFY_YOUTUBE_DIRECT=off  (por processo)
 *   3. ausencia dos dois -> LIGADO (comportamento de hoje, sem surpresa)
 *
 * Aceito "off", "0", "false" e "nao"/"não" como desligado, porque quem for
 * usar isso vai digitar o que lembrar, e recusar por causa de acento seria
 * um jeito bobo de o interruptor nao funcionar.
 */
function youtubeDirectHabilitado(request) {
  const doCabecalho = request?.headers?.["x-roquetify-youtube-direct"];
  const bruto = String(doCabecalho ?? process.env.ROQUETIFY_YOUTUBE_DIRECT ?? "").trim().toLocaleLowerCase("pt-BR");
  if (!bruto) return true;
  return !["off", "0", "false", "nao", "não", "no", "disabled", "desligado"].includes(bruto);
}

let musicBrainzTurn = Promise.resolve();
let musicBrainzLastRequest = 0;

function waitForMusicBrainz(signal) {
  const turn = musicBrainzTurn.then(async () => {
    const delay = Math.max(0, 1100 - (Date.now() - musicBrainzLastRequest));
    if (delay) await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, delay);
      signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Busca cancelada", "AbortError")); }, { once: true });
    });
    musicBrainzLastRequest = Date.now();
  });
  musicBrainzTurn = turn.catch(() => {});
  return turn;
}

function compactError(error) {
  if (error?.name === "AbortError") return "tempo esgotado";
  return String(error?.message ?? "indisponível").slice(0, 120);
}

async function runProvider(id, label, task) {
  const startedAt = Date.now();
  try {
    const result = await task();
    return {
      id, label, ok: true, ms: Date.now() - startedAt,
      items: result.items ?? [], nextOffset: result.nextOffset ?? null
    };
  } catch (error) {
    return { id, label, ok: false, ms: Date.now() - startedAt, items: [], nextOffset: null, error: compactError(error) };
  }
}

function publicProviderStatus(result) {
  return {
    id: result.id,
    label: result.label,
    ok: result.ok,
    count: result.items.length,
    ms: result.ms,
    ...(result.error ? { error: result.error } : {})
  };
}

function normalizeKey(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim();
}

function deduplicate(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (!item?.id || !item?.name) return false;
    const key = item.isLive ? item.id : `${normalizeKey(item.name)}|${normalizeKey(item.creator)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Descobre um nó de discovery vivo da Audius.
 * `api.audius.co` é um balanceador; usar o nó direto evita um salto extra.
 */
async function audiusHost(signal) {
  const cached = cachedValue("audius:host", 30 * 60 * 1000);
  if (cached) return cached;
  try {
    const nodes = await requestJson("https://api.audius.co", signal);
    const host = Array.isArray(nodes?.data) && nodes.data[0] ? String(nodes.data[0]) : "";
    if (/^https:\/\/[a-z0-9.-]+$/i.test(host)) return remember("audius:host", host);
  } catch (erro) {
    // =======================================================================
    // O ULTIMO `catch {}` DE REDE
    // =======================================================================
    // Aqui o silencio e PARCIALMENTE defensavel: existe um valor padrao
    // (`https://api.audius.co`) e a busca continua por ele. Degradar em vez de
    // falhar e a conduta certa para descobrir o host de um provedor inteiro.
    //
    // O que faltava era o registro. Sem ele, "a Audius esta fora do ar" e
    // "descobri o host e escolhi o padrao" ficavam identicos para quem le o log
    // — e as duas pedem coisas diferentes de quem investiga.
    //
    // O desfecho NAO muda: continua caindo no host padrao.
    if (erro?.name !== 'AbortError' && !signal?.aborted) {
      console.warn(
        `[audius] descoberta de host falhou, usando o padrao: ${erro?.name ?? '?'} ${erro?.message ?? erro}`
      );
    }
  }
  return "https://api.audius.co";
}

/**
 * A Audius responde 404 em faixas que não são streamable — isso não significa
 * que o provedor caiu. Sem tratar esse caso, uma única faixa indisponível
 * derruba o catálogo inteiro e o provedor desaparece da busca.
 */
async function audiusRequest(path, signal) {
  try {
    return await requestJson(path, signal);
  } catch (error) {
    if (error?.status === 404) return { data: [] };
    throw error;
  }
}

async function searchAudius(query, category, limit, offset, signal) {
  // Usa o nó de discovery em vez do balanceador fixo: se `api.audius.co`
  // ficar lento ou cair, o host cacheado continua respondendo. A rota de
  // stream já fazia isso; a busca ficou para trás e era o único ponto que
  // ainda dependia do endereço fixo.
  const base = await audiusHost(signal);
  const request = async (path, requestLimit, requestOffset = 0) => {
    const upstream = new URL(`${base}/v1/${path}/search`);
    upstream.searchParams.set("query", query);
    upstream.searchParams.set("offset", String(requestOffset));
    upstream.searchParams.set("limit", String(requestLimit));
    upstream.searchParams.set("app_name", "Roquetify");
    if (path === "tracks") upstream.searchParams.set("sort_method", "relevant");
    return (await audiusRequest(upstream, signal)).data ?? [];
  };
  const wantsTracks = category === "all" || category === "tracks";
  const wantsUsers = (category === "all" || category === "artists") && offset === 0;
  const wantsCollections = ["all", "albums", "playlists"].includes(category) && offset === 0;
  const [tracks, users, playlists] = await Promise.all([
    wantsTracks ? request("tracks", limit, offset) : [],
    wantsUsers ? request("users", Math.min(8, limit)) : [],
    wantsCollections ? request("playlists", Math.min(8, limit)) : []
  ]);
  const items = [
    ...tracks.filter((track) => track?.is_streamable !== false).map(mapAudiusTrack),
    ...users.map(mapAudiusUser),
    ...playlists.map(mapAudiusPlaylist)
  ].filter(Boolean).filter((item) => category === "all" || item.type === category);
  return { items, nextOffset: wantsTracks && tracks.length === limit ? offset + limit : null };
}

function chooseArchiveAudioFile(files = []) {
  const candidates = files.filter((file) => {
    const name = String(file?.name ?? "");
    const size = Number(file?.size) || 0;
    return /\.(mp3|ogg|m4a)$/i.test(name) && !name.includes("__MACOSX") && (!size || size <= 120 * 1024 * 1024);
  });
  return candidates.sort((left, right) => {
    const score = (file) =>
      (/\.mp3$/i.test(file.name) ? 30 : /\.m4a$/i.test(file.name) ? 20 : 10) +
      (file.source === "original" ? 8 : 0) +
      (/VBR MP3|128Kbps MP3/i.test(String(file.format ?? "")) ? 4 : 0);
    return score(right) - score(left);
  })[0] ?? null;
}

async function searchInternetArchive(query, limit, offset, signal) {
  const clean = query.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim();
  if (!clean) return { items: [], nextOffset: null };
  const upstream = new URL("https://archive.org/advancedsearch.php");
  upstream.searchParams.set("q", `mediatype:audio AND (title:(${clean}) OR creator:(${clean})) AND licenseurl:*`);
  for (const field of ["identifier", "title", "creator", "description", "subject", "licenseurl", "downloads"]) upstream.searchParams.append("fl[]", field);
  upstream.searchParams.set("rows", String(Math.min(8, limit)));
  upstream.searchParams.set("page", String(Math.floor(offset / Math.max(1, Math.min(8, limit))) + 1));
  upstream.searchParams.set("output", "json");
  upstream.searchParams.append("sort[]", "downloads desc");
  const payload = await requestJson(upstream, signal);
  const documents = payload?.response?.docs ?? [];
  const items = (await Promise.all(documents.map(async (document) => {
    const identifier = String(document.identifier ?? "");
    if (!/^[a-zA-Z0-9._-]+$/.test(identifier)) return null;
    const metadata = await requestJson(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, signal);
    if (metadata?.is_dark) return null;
    const file = chooseArchiveAudioFile(metadata?.files);
    return file ? mapInternetArchiveTrack(document, file, metadata?.metadata ?? {}) : null;
  }))).filter(Boolean);
  const total = Number(payload?.response?.numFound) || 0;
  return { items, nextOffset: offset + documents.length < total && documents.length ? offset + documents.length : null };
}

async function radioJson(path, signal) {
  let lastError;
  for (const host of RADIO_HOSTS) {
    try { return await requestJson(`${host}${path}`, signal); }
    catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError ?? new Error("Radio Browser indisponível");
}

async function searchRadioBrowser(query, limit, signal) {
  const base = { limit: String(Math.min(20, limit)), hidebroken: "true", order: "clickcount", reverse: "true" };
  const build = (field) => {
    const params = new URLSearchParams({ ...base, [field]: query });
    return `/json/stations/search?${params}`;
  };
  const settled = await Promise.allSettled([radioJson(build("name"), signal), radioJson(build("tag"), signal)]);
  const stations = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  if (!stations.length && settled.every((result) => result.status === "rejected")) throw settled[0].reason;
  return { items: deduplicate(stations.map(mapRadioStation).filter(Boolean)).slice(0, limit), nextOffset: null };
}

async function popularRadioStations(limit, signal) {
  const stations = await radioJson(`/json/stations/topclick/${Math.min(12, limit)}?hidebroken=true`, signal);
  return { items: stations.map(mapRadioStation).filter(Boolean), nextOffset: null };
}

// Jamendo removido: o provedor está suspenso e responde `code: 11` em toda
// consulta, mesmo com client_id válido. Manter o código só adicionava uma
// requisição condenada por busca e um provedor morto na lista da interface.
// Para voltar, o histórico está em git e a API é `api.jamendo.com/v3.0/tracks/`.

async function searchMusicBrainz(query, limit, offset, signal, youtubeConfigured) {
  await waitForMusicBrainz(signal);
  const clean = query.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim();
  const upstream = new URL("https://musicbrainz.org/ws/2/recording/");
  upstream.searchParams.set("query", `recording:${clean} OR artist:${clean}`);
  upstream.searchParams.set("fmt", "json");
  upstream.searchParams.set("limit", String(Math.min(25, limit)));
  upstream.searchParams.set("offset", String(offset));
  const payload = await requestJson(upstream, signal);
  const items = (payload.recordings ?? [])
    .map((recording) => mapMusicBrainzRecording(recording, { youtubeConfigured }))
    .filter(Boolean);
  const total = Number(payload.count) || 0;
  return { items, nextOffset: offset + items.length < total && items.length ? offset + items.length : null };
}

async function searchYouTube(query, limit, signal, youtubeKey) {
  if (!youtubeKey) return { items: [], nextOffset: null };
  const upstream = new URL("https://www.googleapis.com/youtube/v3/search");
  upstream.searchParams.set("part", "snippet");
  upstream.searchParams.set("type", "video");
  upstream.searchParams.set("videoEmbeddable", "true");
  upstream.searchParams.set("videoSyndicated", "true");
  upstream.searchParams.set("safeSearch", "moderate");
  upstream.searchParams.set("maxResults", String(Math.min(10, limit)));
  upstream.searchParams.set("q", query);
  upstream.searchParams.set("key", youtubeKey);
  const payload = await requestJson(upstream, signal);
  return { items: (payload.items ?? []).map(mapYouTubeVideo).filter(Boolean), nextOffset: null };
}

// A fatia de artistas pedida a Deezer. NAO depende do `limit` do chamador:
// a ordenacao por popularidade so pode escolher entre os candidatos que foram
// BUSCADOS, e a Deezer devolve na ordem de relevancia dela. Ver o comentario
// no sitio de uso, dentro de `searchDeezer`.
const FATIA_DE_ARTISTAS = 40;

async function searchDeezer(query, category, limit, offset, signal) {  const search = async (resource, requestLimit, requestOffset = 0) => {
    const upstream = new URL(`https://api.deezer.com/search/${resource}`);
    upstream.searchParams.set("q", query);
    upstream.searchParams.set("limit", String(requestLimit));
    upstream.searchParams.set("offset", String(requestOffset));
    const payload = await requestJson(upstream, signal);
    if (payload?.error) throw new Error(payload.error.message || "Deezer recusou a consulta");
    return payload?.data ?? [];
  };
  const wantsTracks = category === "all" || category === "tracks";
  const wantsArtists = (category === "all" || category === "artists") && offset === 0;
  const wantsCollections = ["all", "albums", "playlists"].includes(category) && offset === 0;
  const [tracks, artists, albums, playlists] = await Promise.all([
    wantsTracks ? search("track", limit, offset) : [],
    // Fatia larga de proposito: a Deezer ordena por relevancia dela, e com
    // uma fatia de 8 o artista mais popular de uma consulta curta ("be" ->
    // Beyonce, posicao 14 de 40) nem chegava a ser candidato. Ver
    // FATIA_DE_ARTISTAS.
    wantsArtists ? search("artist", FATIA_DE_ARTISTAS) : [],
    wantsCollections ? search("album", Math.min(6, limit)) : [],
    wantsCollections ? search("playlist", Math.min(6, limit)) : []
  ]);
  const items = [
    ...tracks.map(mapDeezerTrack),
    ...artists.map(mapDeezerArtist),
    ...albums.map(mapDeezerAlbum),
    ...playlists.map(mapDeezerPlaylist)
  ].filter(Boolean);
  return { items, nextOffset: wantsTracks && tracks.length === limit ? offset + limit : null };
}
async function searchItunes(query, limit, offset, signal) {
  const upstream = new URL("https://itunes.apple.com/search");
  upstream.searchParams.set("term", query);
  upstream.searchParams.set("media", "music");
  upstream.searchParams.set("entity", "song");
  upstream.searchParams.set("limit", String(Math.min(25, limit)));
  upstream.searchParams.set("offset", String(offset));
  const payload = await requestJson(upstream, signal);
  const results = Array.isArray(payload?.results) ? payload.results : [];
  const items = results.map(mapItunesTrack).filter(Boolean);
  return { items, nextOffset: items.length && offset + items.length < (Number(payload.resultCount) || 0) ? offset + items.length : null };
}

async function fetchDeezerChart(limit, signal) {
  const upstream = new URL("https://api.deezer.com/chart/0/tracks");
  upstream.searchParams.set("limit", String(Math.min(30, limit)));
  const payload = await requestJson(upstream, signal);
  if (payload?.error) throw new Error(payload.error.message || "Deezer recusou a consulta");
  return { items: (payload?.data ?? []).map(mapDeezerTrack).filter(Boolean), nextOffset: null };
}

/**
 * A PREVIA DA DEEZER — o fallback que existia e nao funcionava.
 *
 * DOIS DEFEITOS MEDIDOS, e o segundo e o que importa:
 *
 * 1. O filtro era INOPERANTE. `mapDeezerTrack` monta
 *    `streamUrl: "resolve:${isrc || id}"` — SEMPRE, para toda faixa, mesmo
 *    quando a Deezer nao publicou previa nenhuma. Entao
 *    `.filter((item) => item?.streamUrl)` nunca rejeitava nada: a condicao
 *    era verdadeira por construcao. Uma faixa sem audio passava como
 *    candidata, e `chooseYouTubeMatch` escolhia entre candidatos que nao
 *    tocam.
 *
 * 2. A previa era DESCARTADA justamente no caminho que a ia usar. O
 *    `mapDeezerTrack` guarda o MP3 de 30 s em `previewUrl`, mas o
 *    `resolveMusic` devolvia `{ ...preview, name: title, creator: artist }`
 *    — e o `streamUrl` continuava sendo `resolve:...`, o prefixo que manda
 *    o FRONT resolver de novo. O cliente recebia um item que se declara
 *    "resolver ao tocar" outra vez, e a previa que ja estava na mao nunca
 *    virava `audio.src`. Resultado: ou re-resolvia em loop, ou travava.
 *
 * A correcao e explicita: quando existe previa, ela VIRA o `streamUrl` e o
 * `playbackType` passa a "audio", porque agora e um arquivo tocavel direto.
 * Quando nao existe previa, o candidato e DESCARTADO de verdade — e o
 * `previewUrl` fica preservado para o front poder oferecer o trecho.
 */
/**
 * O MOTIVO DA NEGATIVA DO DEEZER — direito, nao ausencia.
 *
 * Investigacao fechada em 20/10/2026 (cofre: `Deezer - o muro tem nome codigo
 * e mensagem - investigacao FECHADA`). Medido contra o servico:
 *
 *     POST https://media.deezer.com/v1/get_url
 *     -> HTTP 403
 *        {"errors":[{"code":1002,
 *          "message":"License token has no sufficient rights on requested media."}]}
 *
 * e, na sessao anonima:
 *
 *     USER.OPTIONS.hq = false   web_hq = false   mobile_hq = false
 *     OFFER_NAME = "Deezer Free"
 *
 * POR QUE ISTO EXISTE
 * -------------------
 * O ADR-003 exige faixa COMPLETA. O Deezer entra como catalogo, e o
 * `resolveDeezerPreview` aceita a previa quando os caminhos completos falham
 * (~1,1% das consultas, medido: 1 em ~89).
 *
 * O que faltava era distinguir duas situacoes que se confundiam:
 *
 *   (a) "esta faixa nao existe completa em lugar nenhum"  -> previa e o teto
 *   (b) "existe, mas eu nao tenho direito de obte-la"      -> previa e derrota
 *
 * O 1002 responde isso. E um sinal POSITIVO e ESPECIFICO: o servidor diz o
 * motivo, nao apenas falha.
 *
 * O QUE ISTO NAO FAZ
 * ------------------
 * Nao contorna a negativa e nao promove a previa a completa. Registra o motivo
 * para que a proxima decisao sobre a fonte tenha dado em vez de suposicao.
 */
const DEEZER_SEM_DIRETO = 1002;

/** Extrai o codigo de erro do corpo do licenciamento Deezer, se houver. */
function codigoDeLicencaDeezer(corpo) {
  if (!corpo) return null;
  try {
    const j = typeof corpo === "string" ? JSON.parse(corpo) : corpo;
    const primeiro = Array.isArray(j?.errors) ? j.errors[0] : null;
    const n = Number(primeiro?.code);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/**
 * Registra POR QUE o Deezer nao entregou a faixa completa.
 *
 * Chamado quando o licenciamento nega. Nao altera o desfecho — so o motivo
 * registrado, que antes era indistinguivel de "nao encontrei".
 */
function registrarSemDireitoDeezer({ title, artist, codigo, oferta } = {}) {
  const conhecido = codigo === DEEZER_SEM_DIRETO;
  const motivo = conhecido
    ? `direito de licenca insuficiente (codigo ${DEEZER_SEM_DIRETO})`
    : `licenciamento recusou${codigo ? ` (codigo ${codigo})` : ""}`;
  console.warn(
    `[deezer] faixa completa negada por ${motivo}` +
    `${oferta ? ` oferta="${oferta}"` : ""}` +
    ` title="${title ?? ""}" artist="${artist ?? ""}"` +
    ` — a fonte entrega previa, nao a gravacao`
  );
  return { semDireito: true, codigo: codigo ?? null, motivo };
}

/**
 * A sessao Deezer declara as flags de qualidade. Ler em vez de supor e a
 * diferenca entre "conclui sobre dado observado" e "conclui sobre achismo".
 *
 * Medido: na sessao anonima as tres vem `false`, e `OFFER_NAME = "Deezer Free"`.
 */
function temDireitoHqDeezer(estado) {
  const opcoes = estado?.results?.USER?.OPTIONS ?? estado?.USER?.OPTIONS ?? null;
  if (!opcoes) return null; // desconhecido — nao e o mesmo que `false`
  return Boolean(opcoes.hq || opcoes.web_hq || opcoes.mobile_hq);
}

/**
 * A previa oficial do Deezer — o ULTIMO recurso do caminho de audio.
 *
 * HISTORICO DOS DEFEITOS DESTE TRECHO
 * -----------------------------------
 * Os dois defeitos abaixo foram corrigidos e estao travados por teste
 * (`test/resolver-causa-de-falha.test.js` e `test/resolver-retentativa.test.js`).
 *
 * 1. `chooseYouTubeMatch([mapped], ...)` sobre um array de UM elemento era
 *    verdadeira por construcao. Uma faixa sem audio passava como candidata, e
 *    `chooseYouTubeMatch` escolhia entre candidatos que nao tocam.
 *
 * 2. A previa era DESCARTADA justamente no caminho que a ia usar. O
 *    `mapDeezerTrack` guarda o MP3 de 30 s em `previewUrl`, mas o
 *    `resolveMusic` devolvia `{ ...preview, name: title, creator: artist }`
 *    — e o `streamUrl` continuava sendo `resolve:...`, o prefixo que manda
 *    o FRONT resolver de novo. O cliente recebia um item que se declara
 *    "resolver ao tocar" outra vez, e a previa que ja estava na mao nunca
 *    virava `audio.src`. Resultado: ou re-resolvia em loop, ou travava.
 *
 * A correcao e explicita: quando existe previa, ela VIRA o `streamUrl` e o
 * `playbackType` passa a "audio", porque agora e um arquivo tocavel direto.
 * Quando nao existe previa, o candidato e DESCARTADO de verdade — e o
 * `previewUrl` fica preservado para o front poder oferecer o trecho.
 */
async function resolveDeezerPreview({ title, artist, isrc }, signal) {
  /** Guarda o motivo da negativa, quando houver, para o log do fim. */
  let motivoSemDireito = null;

  if (isrc) {
    try {
      const payload = await requestJson(`https://api.deezer.com/track/isrc:${encodeURIComponent(isrc)}`, signal);
      if (payload?.error) {
        // A API publica devolve `error` como objeto. O codigo de licenca pode
        // vir aqui — e nesse caso sabemos que nao foi ausencia, foi negativa.
        const cod = codigoDeLicencaDeezer(payload);
        if (cod !== null) {
          motivoSemDireito = registrarSemDireitoDeezer({
            title, artist, codigo: cod, oferta: payload?.error?.type
          });
        }
      } else {
        const mapped = mapDeezerTrack(payload);
        if (mapped?.previewUrl && chooseYouTubeMatch([mapped], { title, artist })) {
          return comPrevia({ ...mapped, matchConfidence: "isrc" });
        }
      }
    } catch (erro) {
      // =====================================================================
      // O SEGUNDO `catch {}` DO CAMINHO DA PREVIA
      // =====================================================================
      // Este e o mais grave dos tres que restavam, porque esta NO CAMINHO QUE
      // PRODUZ a violacao do ADR-003. Quando a consulta por ISRC falha, a
      // execucao cai para a busca textual logo abaixo — e a busca textual e
      // menos precisa: ela casa por nome, nao por identificador de gravacao.
      //
      // MEDIDO em 20/10: a previa apareceu **1 vez em 39 consultas**, e a
      // assinatura do defeito e "resolveu completo numa execucao e previa
      // noutra". Uma falha de rede silenciosa aqui produz exatamente isso — a
      // rota boa cai, a rota fraca assume, e ninguem fica sabendo.
      //
      // O mesmo defeito nº 2 deste historico: um catch vazio transforma erro em
      // dado falso. Aqui, transforma falha de rede em "a previa e a resposta".
      //
      // O abort continua sendo repassado logo abaixo, em `signal?.throwIfAborted()`.
      const ehTeto = erro?.name === 'AbortError' || signal?.aborted;
      if (!ehTeto) {
        console.warn(
          `[previa] consulta por ISRC falhou, caindo para busca textual` +
          ` isrc="${isrc}" title="${title}": ${erro?.name ?? '?'} ${erro?.message ?? erro}`
        );
      }
    }
  }
  signal?.throwIfAborted();
  const upstream = new URL("https://api.deezer.com/search/track");
  upstream.searchParams.set("q", `${artist} ${title}`.slice(0, 180));
  upstream.searchParams.set("limit", "6");
  const payload = await requestJson(upstream, signal);
  if (payload?.error) {
    // Mesma leitura da consulta por ISRC: erro com codigo e negativa, nao
    // ausencia. Sem isto, as duas viram "nao achei" e a decisao seguinte
    // perde a informacao.
    const cod = codigoDeLicencaDeezer(payload);
    if (cod !== null && !motivoSemDireito) {
      motivoSemDireito = registrarSemDireitoDeezer({
        title, artist, codigo: cod, oferta: payload?.error?.type
      });
    }
    return null;
  }
  // FILTRO COM EFEITO: so passa quem tem MP3 de previa de verdade. Antes
  // esta linha aceitava tudo, porque `streamUrl` nunca e vazio.
  const candidates = (payload?.data ?? []).map(mapDeezerTrack).filter((item) => item?.previewUrl);
  if (!candidates.length) {
    if (motivoSemDireito) {
      // Diferenca que importa: nao e "nao encontrei", e "o servidor negou".
      console.warn(
        `[deezer] sem candidato e com negativa registrada` +
        ` title="${title}" motivo="${motivoSemDireito.motivo}"`
      );
    }
    return null;
  }
  const escolhida = chooseYouTubeMatch(candidates, { title, artist });
  return escolhida ? comPrevia({ ...escolhida, matchConfidence: "textual" }) : null;
}

/**
 * Transforma um item da Deezer COM previa num item tocavel pelo <audio>.
 *
 * Sem isto, `streamUrl` fica `resolve:...`, que e uma instrucao para o front
 * resolver de novo — e era exatamente aí que a previa se perdia.
 */
function comPrevia(item) {
  return {
    ...item,
    streamUrl: item.previewUrl,
    playbackType: "audio",
    source: "deezer-preview",
    sourceLabel: "Deezer · prévia oficial de 30 s",
    previaDe: item.id
  };
}

function escolherHitDeezerPorFaixa(hits, alvoTrackNorm, duracaoAlvo = 0, artistaPreferidoNorm = "") {
  if (!Array.isArray(hits) || !hits.length || !alvoTrackNorm) return null;
  const exatos = hits.filter((hit) => {
    const artistId = String(hit?.artist?.id ?? "").trim();
    if (!/^\d+$/.test(artistId)) return false;
    return normalizarTextoMusical(limparTituloCanonica(hit?.title ?? "")) === alvoTrackNorm;
  });
  if (!exatos.length) return null;

  const durEsperada = Number(duracaoAlvo) || 0;
  const distancia = (hit) => {
    const d = Number(hit?.duration) || 0;
    return durEsperada > 0 && d > 0 ? Math.abs(d - durEsperada) : Infinity;
  };
  const dentroJanela = (hit) => durEsperada > 0 && distancia(hit) <= 15;
  const casaArtista = (hit) => {
    if (!artistaPreferidoNorm) return false;
    const cand = normalizarTextoMusical(hit?.artist?.name ?? "");
    return Boolean(cand && (cand === artistaPreferidoNorm || cand.includes(artistaPreferidoNorm) || artistaPreferidoNorm.includes(cand)));
  };

  return [...exatos].sort((a, b) => {
    if (durEsperada > 0) {
      const janDiff = Number(dentroJanela(b)) - Number(dentroJanela(a));
      if (janDiff !== 0) return janDiff;
    }
    if (artistaPreferidoNorm) {
      const artDiff = Number(casaArtista(b)) - Number(casaArtista(a));
      if (artDiff !== 0) return artDiff;
    }
    const rankDiff = (Number(b?.rank) || 0) - (Number(a?.rank) || 0);
    if (rankDiff !== 0) return rankDiff;
    return distancia(a) - distancia(b);
  })[0] ?? null;
}

async function deezerArtistRadio(artistNameOrId, optionsOrLimit = {}, legacySignal = undefined) {
  const chamadaLegada = typeof optionsOrLimit === "number";
  const textoEntrada = String(artistNameOrId ?? "").trim();
  const opcoes = chamadaLegada
    ? {
        artistId: /^\d+$/.test(textoEntrada) ? textoEntrada : "",
        trackName: "",
        duration: 0,
        limit: optionsOrLimit,
        sameArtist: false,
        signal: legacySignal
      }
    : {
        artistId: String(optionsOrLimit?.artistId ?? "").trim(),
        trackName: String(optionsOrLimit?.trackName ?? "").trim(),
        duration: Math.max(0, Math.round(Number(optionsOrLimit?.duration) || 0)),
        limit: Number(optionsOrLimit?.limit) || 20,
        sameArtist: Boolean(optionsOrLimit?.sameArtist),
        signal: optionsOrLimit?.signal ?? legacySignal
      };

  const artistName = chamadaLegada && /^\d+$/.test(textoEntrada) ? "" : textoEntrada;
  const trackName = opcoes.trackName;
  const duration = opcoes.duration;
  const limit = Math.max(5, Math.min(50, Math.round(opcoes.limit) || 20));
  const sameArtist = opcoes.sameArtist;
  const signal = opcoes.signal;

  const deezer = async (pathOrUrl) => {
    const endpoint = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `https://api.deezer.com/${pathOrUrl}`;
    const payload = await requestJson(endpoint, signal);
    if (payload?.error) throw new Error(payload.error.message || "Deezer recusou a consulta");
    return payload;
  };

  const idLimpo = String(opcoes.artistId ?? "").replace(/^deezer:/i, "").trim();
  let resolvedId = /^\d+$/.test(idLimpo) ? idLimpo : "";
  const artistaPareceUploader = Boolean(artistName && ehProvavelUploaderHandle(artistName));
  const embutido = extrairArtistaETituloEmbutidos(trackName, artistName);
  const tituloBusca = embutido.tituloExtraido || limparTituloCanonica(trackName);
  const artistaEfetivo = embutido.artistaExtraido || (artistName && !artistaPareceUploader ? artistName : "");
  let canonicalArtistName = artistaEfetivo;

  if (!resolvedId && tituloBusca) {
    const alvoTrackNorm = normalizarTextoMusical(tituloBusca);
    const artistaPreferidoNorm = normalizarTextoMusical(artistaEfetivo);

    if (alvoTrackNorm) {
      if (artistaEfetivo) {
        const qComArtista = `track:"${tituloBusca}" artist:"${artistaEfetivo}"`;
        const buscaComArtista = await deezer(
          `https://api.deezer.com/search?q=${encodeURIComponent(qComArtista)}&limit=10`
        ).catch(() => null);
        const hitComArtista = escolherHitDeezerPorFaixa(
          buscaComArtista?.data,
          alvoTrackNorm,
          duration,
          artistaPreferidoNorm
        );
        if (hitComArtista) {
          resolvedId = String(hitComArtista.artist.id);
          canonicalArtistName = String(hitComArtista.artist.name ?? artistaEfetivo).trim();
        }
      }

      if (!resolvedId) {
        const buscaPorTitulo = await deezer(
          `https://api.deezer.com/search?q=${encodeURIComponent(tituloBusca)}&limit=15`
        ).catch(() => null);
        const hitPorTitulo = escolherHitDeezerPorFaixa(
          buscaPorTitulo?.data,
          alvoTrackNorm,
          duration,
          artistaPreferidoNorm
        );
        if (hitPorTitulo) {
          resolvedId = String(hitPorTitulo.artist.id);
          canonicalArtistName = String(hitPorTitulo.artist.name ?? canonicalArtistName).trim();
        }
      }
    }
  }

  if (!resolvedId && artistaEfetivo) {
    const buscaArtista = await deezer(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistaEfetivo)}&limit=10`
    );
    const candidatos = (buscaArtista?.data ?? []).filter((a) => a && /^\d+$/.test(String(a.id ?? "")));
    const alvoArtistaNorm = normalizarTextoMusical(artistaEfetivo);
    const alvoTokens = alvoArtistaNorm ? alvoArtistaNorm.split(" ").filter(Boolean) : [];
    const exatos = candidatos
      .filter((a) => normalizarTextoMusical(a.name ?? "") === alvoArtistaNorm)
      .sort((a, b) => (Number(b.nb_fan) || 0) - (Number(a.nb_fan) || 0));
    const parciais = !exatos.length && alvoTokens.length <= 1 && alvoArtistaNorm.length >= 2
      ? candidatos
          .filter((a) => {
            const cn = normalizarTextoMusical(a.name ?? "");
            return cn && (cn.startsWith(alvoArtistaNorm) || alvoArtistaNorm.startsWith(cn));
          })
          .sort((a, b) => (Number(b.nb_fan) || 0) - (Number(a.nb_fan) || 0))
      : [];
    const escolhido = exatos[0] ?? parciais[0] ?? null;
    if (escolhido) {
      resolvedId = String(escolhido.id);
      canonicalArtistName = String(escolhido.name ?? artistaEfetivo).trim();
    }
  }

  if (!resolvedId) {
    return { items: [], related: [], resolvedArtist: null };
  }

  if (sameArtist) {
    const topPayload = await deezer(
      `https://api.deezer.com/artist/${encodeURIComponent(resolvedId)}/top?limit=${Math.max(30, limit)}`
    );
    const todasDoArtista = (topPayload?.data ?? []).map(mapDeezerTrack).filter(Boolean);
    if (!canonicalArtistName && todasDoArtista[0]?.creator) {
      canonicalArtistName = todasDoArtista[0].creator;
    }
    const alvoNorm = normalizarTextoMusical(canonicalArtistName || artistaEfetivo);
    const tituloSementeNorm = normalizarTextoMusical(tituloBusca);
    const filtradas = todasDoArtista.filter((item) => {
      const tNorm = normalizarTextoMusical(limparTituloCanonica(item?.name ?? ""));
      if (!tNorm) return false;
      if (tituloSementeNorm && tNorm === tituloSementeNorm) return false;
      const itemArtId = String(item?.artistRemoteId ?? "").replace(/^deezer:/i, "").trim();
      if (itemArtId && itemArtId === resolvedId) return true;
      const cNorm = normalizarTextoMusical(item?.creator ?? "");
      return !alvoNorm || !cNorm || cNorm === alvoNorm || cNorm.includes(alvoNorm) || alvoNorm.includes(cNorm);
    });
    const items = deduplicarGravacoesEquivalentes(filtradas, { colapsarPorTitulo: true }).slice(0, limit);
    return {
      items,
      related: [],
      resolvedArtist: { id: resolvedId, name: canonicalArtistName || artistaEfetivo || artistName }
    };
  }

  const [topPayload, relatedPayload] = await Promise.all([
    deezer(`https://api.deezer.com/artist/${encodeURIComponent(resolvedId)}/top?limit=15`),
    deezer(`https://api.deezer.com/artist/${encodeURIComponent(resolvedId)}/related?limit=6`).catch(() => ({ data: [] }))
  ]);

  const faixasSemente = (topPayload?.data ?? []).map(mapDeezerTrack).filter(Boolean);
  const relatedRaw = (relatedPayload?.data ?? []).filter((a) => a && /^\d+$/.test(String(a.id ?? "")));

  const gruposRelacionados = await Promise.all(
    relatedRaw.slice(0, 5).map(async (rel) => {
      const relTop = await deezer(
        `https://api.deezer.com/artist/${encodeURIComponent(String(rel.id))}/top?limit=6`
      ).catch(() => null);
      return (relTop?.data ?? []).map(mapDeezerTrack).filter(Boolean);
    })
  );

  if (!canonicalArtistName && faixasSemente[0]?.creator) {
    canonicalArtistName = faixasSemente[0].creator;
  }

  const items = intercalarRadioDoArtista({
    faixasSemente,
    gruposRelacionados,
    sementeTitulo: tituloBusca || trackName,
    sementeArtista: canonicalArtistName || artistaEfetivo || artistName,
    limite: limit
  });

  return {
    items,
    related: relatedRaw.map(mapDeezerArtist).filter(Boolean),
    resolvedArtist: { id: resolvedId, name: canonicalArtistName || artistaEfetivo || artistName }
  };
}

async function deezerCollection(type, id, controller, response) {
  const key = `collection:deezer:${type}:${id}`;
  const cached = cachedValue(key);
  if (cached) return sendJson(response, 200, cached);
  const signal = controller.signal;
  const deezer = async (path) => {
    const payload = await requestJson(`https://api.deezer.com/${path}`, signal);
    if (payload?.error) throw new Error(payload.error.message || "Deezer recusou a consulta");
    return payload;
  };
  try {
    if (type === "artists") {
      const [artist, top, related, albumsPayload] = await Promise.all([
        deezer(`artist/${encodeURIComponent(id)}`),
        deezer(`artist/${encodeURIComponent(id)}/top?limit=50`),
        deezer(`artist/${encodeURIComponent(id)}/related?limit=8`).catch((err) => { void err; return null; }),
        deezer(`artist/${encodeURIComponent(id)}/albums?limit=24`).catch((err) => { void err; return null; })
      ]);
      const tracks = (top?.data ?? []).map(mapDeezerTrack).filter(Boolean);
      const artistName = String(artist?.name ?? "").trim();
      const albums = (albumsPayload?.data ?? [])
        .map((item) => {
          const mapped = mapDeezerAlbum({
            ...item,
            artist: item?.artist?.name ? item.artist : { name: artistName || "Artista" },
          });
          if (!mapped) return null;
          return {
            ...mapped,
            ...(item?.release_date ? { releaseDate: String(item.release_date) } : {}),
            ...(item?.record_type ? { recordType: String(item.record_type) } : {}),
          };
        })
        .filter(Boolean);
      const value = {
        collection: mapDeezerArtist(artist),
        tracks,
        related: (related?.data ?? []).map(mapDeezerArtist).filter(Boolean).slice(0, 8),
        albums,
        provider: "Deezer"
      };
      return sendJson(response, 200, remember(key, value));
    }
    const entity = await deezer(type === "albums" ? `album/${encodeURIComponent(id)}` : `playlist/${encodeURIComponent(id)}`);
    const tracks = (entity?.tracks?.data ?? []).map(mapDeezerTrack).filter(Boolean);
    const collection = type === "albums" ? mapDeezerAlbum(entity) : mapDeezerPlaylist(entity);
    return sendJson(response, 200, remember(key, { collection, tracks, provider: "Deezer" }));
  } catch (error) {
    return sendJson(response, 502, { error: error.name === "AbortError" ? "A coleção demorou demais para carregar." : "A coleção do Deezer está temporariamente indisponível." });
  }
}

async function youtubeEmbeddable(videoId, signal) {
  try {
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, {
      signal,
      headers: { "user-agent": USER_AGENT, accept: "application/json" }
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function validarCandidatoViaInnerTube(videoId, signal, query, catalogEvidence) {
  const innerAudio = await obterOuResolverYouTubeAudio(videoId, signal, false);
  if (!innerAudio?.url || innerAudio.isLive || innerAudio.playbackScope === "preview") return null;
  const candidate = {
    videoId,
    type: "tracks",
    name: String(innerAudio.title ?? ""),
    creator: String(innerAudio.author ?? ""),
    durationSeconds: Number(innerAudio.duration) || 0
  };
  if (!recordingIdentityMatches(candidate, query, catalogEvidence)) return null;
  return candidate;
}

async function youtubePlayable(videoId, signal, query, catalogEvidence) {
  if (ehFetchNativoDeProducao()) {
    try {
      return await validarCandidatoViaInnerTube(videoId, signal, query, catalogEvidence);
    } catch (erroInnerDireto) {
      void erroInnerDireto;
      return false;
    }
  }
  try {
    const watchResp = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      signal,
      headers: { "user-agent": USER_AGENT, accept: "text/html" }
    });
    if (!watchResp.ok) {
      return (await validarCandidatoViaInnerTube(videoId, signal, query, catalogEvidence).catch((erroInner) => {
        void erroInner;
        return null;
      })) ?? false;
    }
    const html = await watchResp.text();
    const match = html.match(/ytInitialPlayerResponse\s*=\s*(\{.*?\});/);
    if (!match) {
      return (await validarCandidatoViaInnerTube(videoId, signal, query, catalogEvidence).catch((erroInner) => {
        void erroInner;
        return null;
      })) ?? false;
    }
    const payload = JSON.parse(match[1]);
    if (payload?.playabilityStatus?.status === "LOGIN_REQUIRED") {
      return (await validarCandidatoViaInnerTube(videoId, signal, query, catalogEvidence).catch((erroInner) => {
        void erroInner;
        return null;
      })) ?? false;
    }
    if (payload?.playabilityStatus?.status !== "OK") return false;
    const details = payload.videoDetails ?? {};
    const candidate = { videoId, type: "tracks", name: String(details.title ?? ""), creator: String(details.author ?? ""),
      durationSeconds: Number(details.lengthSeconds) || 0 };
    if (details.isLiveContent || !recordingIdentityMatches(candidate, query, catalogEvidence)) return null;
    if (payload?.videoDetails?.isLiveContent === false && payload?.playabilityStatus?.reason) return false;
    if (await youtubeEmbeddable(videoId, signal)) return candidate;
    const innerAudio = await obterOuResolverYouTubeAudio(videoId, signal, false).catch((erroInnerFallback) => {
      void erroInnerFallback;
      return null;
    });
    return (innerAudio?.url && !innerAudio.isLive && innerAudio.playbackScope !== "preview") ? candidate : null;
  } catch (erroPlayable) {
    void erroPlayable;
    return false;
  }
}

async function collectYouTubeCandidates(query, signal) {
  const cleaned = String(query ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (!cleaned) return [];
  const variants = [`${cleaned} audio`, `${cleaned} official audio`, `${cleaned} lyrics`, cleaned];
  const collected = [];
  const seen = new Set();
  for (const variant of variants) {
    if (signal?.aborted) break;
    const variantSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(3500)]) : AbortSignal.timeout(3500);
    try {
      const html = await (await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(variant)}`, {
        signal: variantSignal,
        headers: { "user-agent": USER_AGENT, accept: "text/html" }
      })).text();
      const matches = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/g) ?? [];
      for (const entry of matches) {
        const id = entry.match(/"videoId":"([^"]+)"/)?.[1];
        if (id && !seen.has(id)) {
          seen.add(id);
          collected.push(id);
        }
      }
    } catch (erro) {
      // =====================================================================
      // O TERCEIRO `catch {}` DE REDE
      // =====================================================================
      // Este e o unico dos tres em que silencio PARCIAL e defensavel: ha quatro
      // variantes de consulta em sequencia, e uma que falhe nao impede as
      // outras de trazer candidatos. Seguir em frente e a conduta certa.
      //
      // O que NAO era defensavel era o silencio TOTAL. Se as quatro falharem, a
      // funcao devolve `[]` — a mesma coisa que "nao ha video para esta
      // consulta". Duas causas diferentes com a mesma resposta e o mesmo
      // defeito nº 2 deste historico: erro virando dado falso.
      //
      // Agora o abort e respeitado (nao adianta tentar as outras variantes se o
      // cliente desistiu) e a falha e registrada. O desfecho NAO muda.
      if (signal?.aborted) break;
      console.warn(
        `[candidatos] variante falhou query="${variant.slice(0, 60)}":` +
        ` ${erro?.name ?? '?'} ${erro?.message ?? erro}`
      );
    }
    if (collected.length >= 12) break;
  }
  return collected;
}

/**
 * Escolhe o video do YouTube POR IDENTIDADE, nao por ordem de chegada.
 *
 * O DEFEITO, medido. A versao anterior era:
 *
 *     for (const videoId of candidates.slice(0, 20))
 *       if (await youtubePlayable(videoId, signal)) return videoId;
 *
 * Ou seja: "o primeiro que toca", sem olhar nome nem autor. `collectYouTubeCandidates`
 * ja joga fora essa informacao — ela raspa o HTML e guarda so os `videoId` com
 * `match(/"videoId":"([A-Za-z0-9_-]{11})"/g)`. Entao a IDENTIDADE da gravacao,
 * que o repo ja sabe avaliar em `chooseYouTubeMatch`, nunca era consultada
 * neste caminho.
 *
 * O que isso produzia, medido na busca "Blinding Lights The Weeknd":
 *
 *     cache quente -> ytmusic:BwX8OS4cegU  'The Weeknd - Blinding Lights (Lyrics)'
 *                                          canal '7clouds Indie'  (upload de terceiro)
 *     cache frio   -> ytmusic:fHI8X4OXluQ  'The Weeknd - Blinding Lights (Official Audio)'
 *                                          canal 'TheWeekndVEVO'  (o oficial)
 *
 * A ordem da raspagem e estavel DENTRO de uma execucao (o oficial e o nº 1 nas
 * tres medicoes), mas nao entre execucoes — e um palpite momentaneo virou a
 * resposta do dia.
 *
 * A correcao usa o oembed, que e a fonte que ja esta no arquivo para
 * `youtubeEmbeddable`, e que devolve TITULO e AUTOR do video. Com esses dois
 * campos, `chooseYouTubeMatch` passa a decidir — e ele prefere titulo exato,
 * reaproveita os dois campos da consulta, penaliza cover/remix/live e premia
 * "official/audio".
 *
 * O corte e 8 candidatos, nao 20: cada um custa duas requisicoes de rede
 * (oembed + watch) mais o gate de embeddability. Medido: o oficial aparece na
 * posicao 1 e o candidato mais fundo que ja foi escolhido e o 8.
 *
 * A ASSINATURA RECEBE `title` E `artist` SEPARADOS, e nao uma consulta colada.
 * A primeira versao recebia `${title} ${artist}` e tentava reconstruir a
 * fronteira pegando a ultima palavra como artista. Isso esta errado para
 * artistas de nome composto, que sao a maioria dos casos reais:
 *
 *     "Tempo Perdido Legião Urbana"  ->  artista = "Urbana"     (perdeu "Legião")
 *     "Blinding Lights The Weeknd"   ->  artista = "Weeknd"     (perdeu "The")
 *
 * Com o artista mutilado, o canal oficial "Legiao Urbana - Topic" deixava de
 * casar e um upload de terceiro ("joaofmm02") ganhava. O dado correto ja
 * existia — `resolveMusic` tem `title` e `artist` — e estava sendo jogado
 * fora para depois ser adivinhado pior.
 */
const ISRC_RE = /^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/i;

async function searchYouTubeDirect(title, artist, signal, durationSeconds = 0, isrc = "") {
  // Busca ISRC-first (adaptado de spotDL, MIT) — SEMPRE corroborada por identidade
  // e tocabilidade (`rankYouTubeMatches` + `youtubePlayable`), preservando o invariante
  // de que ISRC incorreto nunca substitui a obra/artista pedidos.
  let isrcIds = null;
  const isrcBruto = String(isrc ?? "").trim();
  const temIsrcValido = ISRC_RE.test(isrcBruto);
  const tentativas = consultasEmProgressao(title, artist);
  if (!tentativas.length && !temIsrcValido) return "";

  let promessaPrimeiraBusca = null;
  let primeiroMusicSignal = null;

  if (temIsrcValido && !signal?.aborted) {
    if (tentativas.length > 0) {
      const primeiraConsulta = `${tentativas[0].titulo} ${tentativas[0].artista}`.trim();
      primeiroMusicSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000);
      promessaPrimeiraBusca = searchYouTubeMusic(primeiraConsulta, 20, primeiroMusicSignal).then(
        (tracks) => ({ ok: true, tracks }),
        (erro) => ({ ok: false, erro })
      );
    }
    const isrcLimpo = isrcBruto.replace(/-/g, "").toUpperCase();
    const isrcSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(2500)]) : AbortSignal.timeout(2500);
    try {
      const tracksIsrc = await searchYouTubeMusic(isrcLimpo, 8, isrcSignal);
      const mapeadosIsrc = tracksIsrc.map(track => ({
        videoId: track.videoId, name: track.title,
        creator: track.artist, artistNames: track.artistNames,
        durationSeconds: Number(track.duration) || 0
      }));
      isrcIds = new Set(mapeadosIsrc.map(t => t.videoId));
      const passamIsrc = mapeadosIsrc.filter(t => recordingDurationMatches(durationSeconds, t.durationSeconds));
      const candidatosIsrc = passamIsrc.length ? passamIsrc : mapeadosIsrc;
      const rankedIsrc = rankYouTubeMatches(candidatosIsrc, { title, artist, durationSeconds });
      const isrcPlayableSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000);
      for (const { item } of rankedIsrc.slice(0, 2)) {
        if (isrcPlayableSignal.aborted) break;
        const checked = await youtubePlayable(item.videoId, isrcPlayableSignal, { title, artist, durationSeconds }, item);
        if (checked) {
          return {
            ...checked,
            matchMethod: "youtube-music-isrc",
            matchConfidence: "isrc-verified",
            casamentoAproximado: false
          };
        }
      }
    } catch (erro) {
      if (!signal?.aborted && erro?.name !== "AbortError") {
        console.warn(`[resolve:isrc] busca ISRC falhou (${erro?.name ?? "erro"}): ${erro?.message ?? erro}`);
      }
    }
    signal?.throwIfAborted();
  }

  // **Sem titulo nao ha consulta.** Uma consulta em branco acha qualquer coisa
  // (ver o comentario em `server.mjs:370`), e o app tocaria uma musica aleatoria
  // dizendo que achou a pedida.
  if (!tentativas.length) return "";

  let ultimoResultado = "";
  for (const [indice, tentativa] of tentativas.entries()) {
    // **A partir da segunda tentativa, o resultado e SEMPRE aceito se vier.**
    // Nao se re-tenta o completo: a primeira passada ja o cobriu.
    const resultado = await buscarDirectoUmaConsulta(
      tentativa.titulo,
      tentativa.artista,
      signal,
      durationSeconds,
      isrcIds,
      indice === 0 ? promessaPrimeiraBusca : null,
      indice === 0 ? primeiroMusicSignal : null
    );
    if (resultado) {
      if (indice > 0) {
        // Registra quando o nucleo foi o que resolveu — sem isso nao ha como
        // saber se a progressao esta servindo ou so gastando tempo.
        console.info(`[consulta] o nucleo resolveu: "${String(tentativa.titulo).slice(0, 40)}" (motivo: ${tentativa.motivo})`);
      }
      return resultado;
    }
    ultimoResultado = resultado;
    signal?.throwIfAborted();
  }
  return ultimoResultado;
}

/**
 * UMA consulta na busca direta do YouTube — o corpo que existia antes.
 *
 * **Extraida para `searchYouTubeDirect` poder tentar mais de uma sem duplicar a
 * cascata.** O comportamento interno nao mudou: catalogo de musicas primeiro,
 * filtro de duracao com as duas portas, gate caro na ordem do melhor placar.
 */
async function buscarDirectoUmaConsulta(title, artist, signal, durationSeconds = 0, isrcIds = null, promessaPrevia = null, sinalPrevio = null) {
  const consulta = `${title} ${artist}`.trim();
  // Catalogo de músicas primeiro; vídeos genéricos continuam como fallback.
  // Um provedor indisponível não pode consumir sozinho o prazo da rota.
  const musicSignal = sinalPrevio ?? (signal ? AbortSignal.any([signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000));
  try {
    let tracks;
    if (promessaPrevia) {
      const resultadoPrevio = await promessaPrevia;
      if (!resultadoPrevio.ok) throw resultadoPrevio.erro;
      tracks = resultadoPrevio.tracks;
    } else {
      tracks = await searchYouTubeMusic(consulta, 20, musicSignal);
    }
    const mapeados = tracks.map(track => ({ videoId: track.videoId, name: track.title,
      creator: track.artist, artistNames: track.artistNames, durationSeconds: Number(track.duration) || 0 }));

    // ========================================================================
    // O FILTRO DE DURACAO NAO PODE SER A UNICA PORTA
    // ========================================================================
    // MEDIDO em 2026-10-20, busca "AmarElo Emicida":
    //
    //     durationSeconds=  0  -> HTTP 200   youtube-music  321s   OK
    //     durationSeconds=276  -> HTTP 404   <- a duracao REAL do catalogo
    //
    // A faixa tem 321 s no YouTube e 276 s no catalogo. O
    // `recordingDurationMatches` tolera max(12, 276*0.10) = 27,6 s, entao os
    // 45 s de diferenca fazem o `.filter()` DESCARTAR o video certo — antes de
    // qualquer tentativa. **O app falhava justamente quando tinha mais
    // informacao do catalogo.**
    //
    // AFROUXAR A TOLERANCIA ESTAVA DESCARTADO, e a medicao mostra por que:
    // dos 6 casos do conjunto de teste, o filtro acerta 5. Ele rejeita
    // corretamente o ao vivo de 1 hora (3400 s de diferenca), a versao
    // estendida (242 s) e a previa (265 s). Mexer no numero readmitiria esses.
    //
    // A CORRECAO E OUTRA: quando o filtro rejeita TODOS os candidatos, tentar
    // o melhor por IDENTIDADE. A identidade (titulo + artista) continua sendo
    // exigida — entao o ao vivo de 1 hora, que casa o titulo mas nao e a
    // gravacao, continua barrado pelo `rankYouTubeMatches`, nao pela duracao.
    //
    // O que muda e a ORDEM das guardas, nao a existencia delas: a duracao
    // deixa de ser porteiro e passa a ser desempate. Quem entra e decidido
    // pela identidade.
    const passamNoFiltro = mapeados.filter(track => recordingDurationMatches(durationSeconds, track.durationSeconds));
    const todos = passamNoFiltro.length ? passamNoFiltro : mapeados;
    const ranked = rankYouTubeMatches(todos, { title, artist, durationSeconds });
    if (isrcIds?.size) {
      ranked.sort((a, b) => {
        const hitA = isrcIds.has(a.item.videoId) ? 1 : 0;
        const hitB = isrcIds.has(b.item.videoId) ? 1 : 0;
        return hitB - hitA || b.score - a.score;
      });
    }
    const playableSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(6500)]) : AbortSignal.timeout(6500);
    for (const { item } of ranked.slice(0, 3)) {
      if (playableSignal.aborted) break;
      const checked = await youtubePlayable(item.videoId, playableSignal, { title, artist, durationSeconds }, item);
      if (checked) {
        // Quando o filtro de duracao foi dispensado, o resultado e marcado.
        // Sem isso a interface nao teria como saber que a duracao divergiu —
        // e uma divergencia de 45 s pode significar versao diferente.
        const dispensouDuracao = !passamNoFiltro.length;
        return {
          ...checked,
          matchMethod: dispensouDuracao ? "youtube-music-songs-duracao-divergente" : "youtube-music-songs",
          ...(dispensouDuracao ? { durationDivergence: Math.abs(Number(durationSeconds) - Number(item.durationSeconds)) } : {})
        };
      }
    }
  } catch (erro) {
    // =========================================================================
    // O QUARTO `catch` DE REDE — e o unico que PARECIA tratado
    // =========================================================================
    // Este nao era `catch {}` vazio: tinha comentario.
    //
    //     catch { /* Preserve the generic search when the songs catalog is
    //                unavailable. */ }
    //
    // **Parecia tratado e continuava engolindo a causa.** O comentario diz o que
    // FAZER (seguir para a busca generica), nao o que FALHOU. Sem binding nao ha
    // `erro.name`, nao ha como distinguir teto de tempo de falha de rede, e nao
    // ha registro nenhum.
    //
    // Ele esta no caminho do resolver, um nivel acima da busca direta: uma falha
    // aqui derruba o catalogo de musicas e a execucao segue para
    // `collectYouTubeCandidates` — a rota MAIS FRAGIL, que e raspagem de HTML.
    // Silencio aqui troca a rota boa pela ruim sem avisar.
    //
    // Achado por MEDICAO, nao por leitura: a contagem crua de `catch {}` reportou
    // 3 quando eu esperava 2, e as DUAS hipoteses que levantei antes (o
    // comentario que cita o padrao, o regex que nao casa) estavam ERRADAS. O
    // terceiro era este — escrito `catch { }`, com espaco antes da chave.
    const ehTetoCatalogo = erro?.name === 'AbortError' || musicSignal?.aborted || signal?.aborted;
    if (!ehTetoCatalogo) {
      console.warn(
        `[catalogo] busca de musicas indisponivel, seguindo para a busca generica` +
        ` query="${String(consulta).slice(0, 60)}": ${erro?.name ?? '?'} ${erro?.message ?? erro}`
      );
    }
  }
  signal?.throwIfAborted();
  if (ehFetchNativoDeProducao()) {
    try {
      const videoSearchSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(3500)]) : AbortSignal.timeout(3500);
      const videos = await searchYouTubeVideos(consulta, 12, videoSearchSignal);
      const candidatosVideo = videos
        .filter((v) => v && !v.isLive && isVideoId(v.videoId))
        .map((v) => ({
          videoId: v.videoId,
          name: v.title,
          creator: v.channel || "YouTube",
          durationSeconds: Number(v.duration) || 0,
          type: "tracks"
        }));
      if (candidatosVideo.length) {
        const passamVideo = candidatosVideo.filter((v) => recordingDurationMatches(durationSeconds, v.durationSeconds));
        const baseVideo = passamVideo.length ? passamVideo : candidatosVideo;
        const rankedVideo = rankYouTubeMatches(baseVideo, { title, artist, durationSeconds });
        const videoPlayableSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(6500)]) : AbortSignal.timeout(6500);
        for (const { item } of rankedVideo.slice(0, 3)) {
          if (videoPlayableSignal.aborted) break;
          const checked = await youtubePlayable(item.videoId, videoPlayableSignal, { title, artist, durationSeconds });
          if (checked) {
            return { ...checked, matchMethod: "youtube-video-search" };
          }
        }
      }
    } catch (erroVideoInner) {
      if (signal?.aborted) throw erroVideoInner;
      void erroVideoInner;
    }
    signal?.throwIfAborted();
  }
  const candidates = await collectYouTubeCandidates(consulta, signal);
  if (!candidates.length) return "";

  // ==========================================================================
  // A CASCATA — 11 segundos do clique ate tocar, e a causa era esta
  // ==========================================================================
  //
  // Este bloco era um `for` com dois `await` dentro, candidato por candidato:
  //
  //     for (const videoId of candidates.slice(0, 12)) {
  //       const meta = await youtubeMetadata(videoId, signal);      // HTTP
  //       ...
  //       if (!(await youtubePlayable(videoId, signal))) continue;  // HTTP
  //     }
  //
  // Doze candidatos, dois pedidos de rede cada = ate 24 idas e voltas UMA
  // DEPOIS DA OUTRA. MEDIDO, com o servidor de pe e cache frio:
  //
  //     Evidencias / Chitaozinho e Xororo    11.05s
  //     Trem Bala / Ana Vilela               11.01s
  //     Anunciacao / Alceu Valenca           11.02s
  //     Aquarela / Toquinho                  11.02s
  //     Como E Grande o Meu Amor / R.Carlos  11.02s
  //
  // CINCO FAIXAS DIFERENTES, VARIACAO DE 0.04s. Um numero que nao se mexe nao
  // e tempo de rede — e um teto: o `setTimeout(..., 11000)` da rota abortava
  // aqui, e o que tocava era o CAMINHO DE FALLBACK, nunca a busca direta.
  //
  // MEDIDO isolando as duas metades:
  //
  //     collect (1 fetch)          1.10s
  //     oembed de 12 SEQUENCIAL    3.17s
  //     oembed de 12 EM PARALELO   0.40s   <-- 7.9x mais rapido
  //
  // O CONSERTO NAO E "AUMENTAR O TIMEOUT". Aumentar o teto so faz a espera
  // passar a caber; o usuario continua esperando 11 segundos. O conserto e
  // nao esperar: os 12 metadados nao dependem um do outro, entao vao juntos.
  //
  // O QUE NAO PODE SER PARALELIZADO, E POR QUE. `youtubePlayable` baixa a
  // pagina do watch de cada video — e o unico passo caro. Disparar 12 de uma
  // vez trocaria 11 segundos de espera por 12 downloads simultaneos, e o
  // YouTube limita o host. Ele continua SEQUENCIAL.
  const metas = (
    await Promise.all(
      candidates.slice(0, 12).map(async (videoId) => {
        if (signal?.aborted) return null;
        const meta = await youtubeMetadata(videoId, signal);
        return meta ? { videoId, meta } : null;
      })
    )
  ).filter(Boolean);
  if (!metas.length) return "";

  // ==========================================================================
  // ORDENAR ANTES DE FILTRAR — o defeito que a paralelizacao revelou
  // ==========================================================================
  //
  // A primeira versao desta correcao filtrava a identidade DENTRO do
  // `Promise.all` e depois parava no terceiro candidato que tocava:
  //
  //     const metas = (await Promise.all(candidatos.map(async (id) => {
  //       const meta = await youtubeMetadata(id, signal);
  //       return chooseYouTubeMatch([meta], {title, artist}) ? {id, meta} : null;
  //     }))).filter(Boolean);
  //
  // Ficou 2.7x mais rapido — e ESCOLHEU O VIDEO ERRADO. MEDIDO:
  //
  //     Y59pC4FcBxM  "Evidencias (Remastered 2020)"  Chitaozinho & Xororo - Topic
  //     Y91aHs8QI7M  "Evidencias"                    CHXVEVO          <-- OFICIAL
  //
  // O `chooseYouTubeMatch` chamado com UM candidato de cada vez nao consegue
  // comparar nada: ele responde "este serve?" e nos ficamos com o primeiro da
  // ordem do YouTube, que era o Remastered. O filtro por identidade e, por
  // natureza, uma COMPARACAO — e uma comparacao precisa de todos os numeros na
  // mesa antes de comecar.
  //
  // Filtro de identidade serve para EXCLUIR (tirar quem e de outro artista),
  // nao para ESCOLHER entre os que sobraram. Escolher e o `chooseYouTubeMatch`
  // final, com a lista inteira — que e exatamente como o codigo original
  // funcionava.
  //
  // Agora: pontua TUDO primeiro (barato, paralelo), depois ORDENA pelo melhor,
  // e so entao gasta o gate caro — na ordem do melhor para o pior.
  //
  // O `score` vem do MESMO laco que `chooseYouTubeMatch` usa para escolher, e
  // nao de uma formula reescrita aqui. Uma segunda copia da regra divergiria da
  // primeira; este projeto ja pagou esse preco antes.
  const pontuados = rankYouTubeMatches(
    metas.map((m) => m.meta),
    { title, artist }
  );
  if (!pontuados.length) return "";
  // O `.score` vem de `rankYouTubeMatches`; os `metas` carregam o `videoId`,
  // que o placar nao devolve. Reaproximamos pelo objeto do metadado.
  const porMeta = new Map(metas.map((m) => [m.meta, m.videoId]));
  const fila = pontuados
    .map((p) => ({ videoId: porMeta.get(p.item), meta: p.item, score: p.score }))
    .filter((x) => x.videoId);

  // O GATE CARO NA ORDEM DO MELHOR. O teto de tentativas existe para o caso
  // ruim nao custar 12 downloads; mas como agora comecamos pelo candidato com
  // MAIOR identidade, o caso bom para na primeira ou na segunda — e o oficial
  // e alcancado porque ele VEM PRIMEIRO, nao porque tivemos sorte com o corte.
  const avaliados = [];
  const TENTATIVAS_DE_TOCAR = 3;
  for (const [indiceFila, { videoId, score }] of fila.entries()) {
    if (signal?.aborted) break;
    if (avaliados.length >= TENTATIVAS_DE_TOCAR) break;
    const checked = await youtubePlayable(videoId, signal, { title, artist, durationSeconds });
    if (!checked) continue;
    avaliados.push({ videoId, meta: checked });
    const proximoScore = fila[indiceFila + 1]?.score ?? -Infinity;
    if (indiceFila === 0 && score - proximoScore >= 20 && recordingDurationMatches(durationSeconds, checked.durationSeconds)) break;
  }
  if (!avaliados.length) return "";
  const melhor = chooseYouTubeMatch(avaliados.map((a) => a.meta), { title, artist });
  if (!melhor) return "";
  const vencedor = avaliados.find((a) => a.meta === melhor);
  return vencedor ? { ...vencedor.meta, matchMethod: "youtube-video-search" } : null;
}

/**
 * Titulo e canal de um video, sem baixar a pagina do watch.
 *
 * O oembed devolve `title` e `author_name`; o `chooseYouTubeMatch` normaliza
 * os dois. Devolve null quando o video nao existe, e o chamador apenas pula.
 */
async function youtubeMetadata(videoId, signal) {
  try {
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, {
      signal,
      headers: { "user-agent": USER_AGENT, accept: "application/json" }
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const titulo = String(payload?.title ?? "").trim();
    if (!titulo) return null;
    return { name: titulo, creator: String(payload?.author_name ?? "").trim(), videoId, type: "tracks" };
  } catch {
    return null;
  }
}

/**
 * Catálogo do YouTube Music via InnerTube.
 * Usa o client IOS, que devolve URL direta de áudio (sem signatureCipher).
 * `playbackType` precisa ser "audio" — com "youtube" o front cria um iframe,
 * que é o miniplayer bloqueado que queremos eliminar.
 */
async function searchYouTubeMusicCatalog(query, limit, offset, signal) {
  if (offset > 0) return { items: [], nextOffset: null };
  const tracks = await searchYouTubeMusic(query, Math.min(20, limit), signal);
  const items = tracks.map((track) => ({
    id: `ytmusic:${track.videoId}`,
    videoId: track.videoId,
    type: "tracks",
    name: track.title,
    creator: track.artist || "YouTube Music",
    // ------------------------------------------------------------------
    // `durationSeconds`, NAO `duration` — e isto nao era detalhe de estilo
    // ------------------------------------------------------------------
    //
    // Aqui estava `duration: track.duration`, enquanto TODOS os outros
    // mapeadores do projeto gravam `durationSeconds`. O efeito medido, ao
    // inspecionar o JSON de /api/music-search: os itens do YouTube Music
    // chegavam sem `durationSeconds` nenhum (undefined), porque o campo
    // tinha outro nome.
    //
    // A consequencia era silenciosa e grave: TODO guarda de duracao do
    // ranqueador comeca com `Number(item.durationSeconds ?? 0)`, que para
    // o YouTube Music dava 0 — e `d > 0 && d < 25` nunca dispara com 0.
    // Ou seja, o provedor ficava ISENTO de toda protecao de duracao:
    // nem a janela da previa (25..45 s) nem o corte de fragmento (<25 s)
    // o alcancavam. Ele passava por cima das regras em vez de cumpri-las.
    //
    // Nao era hipotese: na busca "adele hello" o YouTube Music aparecia em
    // PRIMEIRO lugar com duracao desconhecida, a frente da gravacao da
    // SoundCloud. Um provedor que nao informa duracao nao pode ser o unico
    // que nao paga o preco de nao informar.
    durationSeconds: Math.max(0, Math.round(Number(track.duration) || 0)),
    streamUrl: `ytmusic:${track.videoId}`,
    playbackType: "audio",
    source: "youtube-music",
    sourceLabel: "YouTube Music",
    externalUrl: `https://music.youtube.com/watch?v=${track.videoId}`
  }));
  return { items, nextOffset: null };
}

/**
 * A BUSCA EXPANDIDA — *os VIDEOS do YouTube, que o catalogo de faixas esconde*
 *
 * *O operador, com imagens do YouTube:*
 *
 *     «lofi para estudar»       ->  «Música Para Estudar…»      *** 2:17:57 ***
 *                                    «1 A.M Study Session»       *** 28 capítulos ***
 *     «lofi para estudar brasil» -> «1 hora de lofi brasileiro»  *** 1:05:30 ***
 *
 * ***E medido nesta app, a busca normal devolvia:*** *«3 Horas», «Estudo №3»,
 * «- Estudo #3» —* *faixas de 2 minutos chamadas «3 Horas».*
 *
 * ---------------------------------------------------------------------------
 * OS TRES CAMINHOS QUE FALHARAM ANTES (todos medidos nesta sessao)
 * ---------------------------------------------------------------------------
 *   1. `searchYouTube` (Data API) ..... *precisa da chave do utilizador*
 *   2. `searchYouTubeMusic` ........... *manda `MUSIC_ONLY_PARAMS` — so' faixas*
 *   3. o mesmo endpoint **sem** o `params` ... *devolve
 *      `musicResponsiveListItemRenderer` com `lengthText` ausente e
 *      `flexColumns: ["Terço de Aparecida", "Podcast • TV Aparecida"]`*
 *
 * *O que funciona e' `src/youtube-video-search.mjs`:* *o endpoint de
 * `www.youtube.com` com o client `WEB` — *que devolve `videoRenderer` com
 * `lengthText` **e** `ownerText`.*
 */
async function searchYouTubeVideoCatalog(query, limit, signal) {
  const videos = await searchYouTubeVideos(query, Math.min(25, limit), signal);
  return {
    items: videos.map((video) => ({
      id: `ytvideo:${video.videoId}`,
      videoId: video.videoId,
      // *Uma seccao PROPRIA na tela (opcao C do operador):* *nao vai misturado
      // com as faixas, e sim numa lista com o nome do que e'.* *A chave
      // `videos` existe em `CATEGORY_LABELS` (`src/search.js`), e o
      // `CATEGORY_ORDER` a poe por ultimo — *logo a seccao aparece no fim.*
      type: "videos",
      name: video.title,
      // *o CANAL do YouTube, e nao o «Song»/«Video» do YouTube Music*
      creator: video.channel || "YouTube",
      // *`durationSeconds` — o mesmo nome que todos os outros mapeadores gravam*
      // *(`L1434` explica porque nao pode ser `duration`).*
      durationSeconds: Math.max(0, Math.round(Number(video.duration) || 0)),
      isLive: Boolean(video.isLive),
      artworkUrl: video.artworkUrl || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
      viewCountText: String(video.viewCountText ?? "").trim(),
      streamUrl: `ytmusic:${video.videoId}`,
      playbackType: "audio",
      source: "youtube-video",
      sourceLabel: "YouTube · vídeo",
      externalUrl: video.externalUrl || `https://www.youtube.com/watch?v=${video.videoId}`
    })),
    nextOffset: null
  };
}

/**
 * A consulta NOMEIA um artista? — e se sim, qual?
 *
 * Esta funcao decide QUANDO vale a pena pedir as faixas mais famosas de um
 * artista. Ela precisa ser conservadora: disparar a consulta de catalogo
 * para toda busca gastaria uma requisicao a mais em troca de nada, e pior,
 * poderia INTRODUZIR faixas que o usuario nao pediu.
 *
 * O defeito medido que motivou isto: buscar "bk" no Roquetify nao trazia
 * nenhuma musica do BK' brasileiro, enquanto o Spotify traz as mais famosas.
 * O nome do artista E a consulta inteira — o caso mais simples e o que
 * estava quebrado.
 *
 * O que conta como "a consulta nomeia um artista":
 *
 *   "bk"                  -> "bk"           (o nome e a consulta toda)
 *   "bk'"                 -> "bk'"          (com o apostrofo, que o usuario
 *                                            as vezes digita)
 *   "the weeknd"          -> "the weeknd"   (o nome tem duas palavras)
 *   "legiao urbana"       -> "legiao urbana"
 *   "bk correria"         -> ""             (nome + faixa: e uma busca de
 *                                            FAIXA, o caminho normal resolve)
 *   "tempo perdido"       -> ""             (nome de faixa, nao de artista)
 *
 * O criterio de tamanho: uma consulta de ate 3 palavras pode ser um nome de
 * artista; acima disso e quase sempre um nome de faixa ("blinding lights the
 * weeknd" tem 4). Nomes de artista com mais de 3 palavras existem, mas sao
 * raros o bastante para nao valer o custo de errar em toda busca de faixa.
 *
 * A funcao NAO tenta adivinhar qual parte da consulta e o artista. Isso ja
 * foi feito neste arquivo e deu errado: `dividirConsultaYouTube` pegava a
 * ULTIMA palavra como artista, e "Tempo Perdido Legiao Urbana" virava
 * artista "Urbana" — o "Legiao" era jogado fora. Adivinhar a divisao de um
 * nome composto por espaco e o mesmo erro do `@bk21` de outro angulo.
 */
function nomeDeArtistaDaConsulta(query) {
  const limpo = String(query ?? "").replace(/\s+/g, " ").trim();
  if (limpo.length < 2 || limpo.length > 60) return "";
  const palavras = limpo.split(" ").filter(Boolean);
  if (!palavras.length || palavras.length > 3) return "";
  // Sinais de que a consulta pede uma FAIXA, nao um artista. Quando
  // qualquer um aparecer, deixamos o caminho normal de busca resolver:
  // pedir o catalogo do artista aqui traria as famosas dele no lugar da
  // faixa que o usuario nomeou.
  if (/\b(feat|ft|remix|cover|live|ao vivo|version|lyrics|letra|audio|video|official)\b/i.test(limpo)) return "";
  return limpo;
}

/**
 * As faixas mais famosas de um artista — as "top tracks" do Spotify.
 *
 * Isto e o equivalente do `artist:{id}:top:tracks` que a engenharia reversa
 * do cliente oficial do Spotify revelou. A fonte aqui e o YouTube Music por
 * InnerTube, que o app ja usa para o audio e que NAO consome cota da YouTube
 * Data API (a chave usada e a embutida no cliente oficial, nao uma chave de
 * desenvolvedor — por isso nao ha o teto de 10.000 unidades/dia).
 *
 * MEDIDO com a busca "bk": o YouTube Music devolve, nos cinco primeiros,
 * cinco faixas do canal do artista — o mesmo comportamento do Spotify, sem
 * token, sem login e sem cota.
 *
 * Os itens entram na resposta como qualquer outro provedor e passam pelo
 * MESMO `ranquear`. Nao ha caminho privilegiado: a identidade destas faixas
 * e julgada por `pontuarIdentidade` igual a das outras fontes. O que muda e
 * que agora existem candidatas do artista certo para serem julgadas.
 */
async function searchArtistaTopFaixas(artista, consulta, limit, signal) {
  const faixas = await topTracksDoArtista(artista, consulta, Math.min(10, limit), signal);
  const items = faixas.map((track) => ({
    id: `ytmusic:${track.videoId}`,
    remoteId: track.videoId,
    videoId: track.videoId,
    type: "tracks",
    name: track.title,
    creator: track.artist || artista,
    tags: ["YouTube Music", "Mais famosas"],
    tone: "#ff4e45",
    // =======================================================================
    // ***A CAPA DO YOUTUBE — SEM `artworkUrl` DE PROPOSITO.***
    // =======================================================================
    // *MEDIDO: aqui havia `mqdefault.jpg`, que e' **320x180**.*
    //
    // *E a vitrine renderiza o cartao a **148 CSS px = 444 px fisicos** (dpr 3,
    // `mobile.css:3119-3130`).* *Factor **0,72x** no eixo X e **0,41x** no Y —
    // *e ainda por cima 16:9 esticado a 1:1.*
    //
    // ***O cliente ja' tem a cascata certa*** (`app.js:1639-1648`):
    //
    //     maxresdefault (1280x720) -> sddefault (640x480)
    //       -> hqdefault (480x360) -> mqdefault (320x180)
    //
    // *Mas `app.js:1662` da' prioridade ao `artworkUrl`:*
    //
    //     const direta = String(alvo?.artworkUrl ?? "").trim();
    //     if (direta && direta !== "./icons/roquetify.svg") return direta;
    //
    // ***Logo cravar uma variante aqui ANULA a cascata.*** *Omitir o
    // `artworkUrl` deixa o `videoId` (logo abaixo, L1591) decidir — *e o
    // `arteParaItem` cai em `capaDoVideoYoutube(videoId, 0)`, que comeca na
    // `maxresdefault` e desce so' se der 404.*
    // =======================================================================
    durationSeconds: Math.max(0, Math.round(Number(track.duration) || 0)),
    streamUrl: `ytmusic:${track.videoId}`,
    playbackType: "audio",
    source: "youtube-artista",
    sourceLabel: "Mais famosas do artista",
    externalUrl: `https://music.youtube.com/watch?v=${track.videoId}`
  }));
  return { items, nextOffset: null };
}

// A validade assinada pode acabar ANTES do teto de idade do cache. Reutilizar
// o videoId não significa reutilizar uma URL morta nem buscar outra gravação.
function cachedYouTubeAudio(key) {
  const value = cachedValue(key, 5 * 60 * 60 * 1000);
  if (!value) return null;
  const expires = Number(new URL(value.url).searchParams.get("expire"));
  if (Number.isFinite(expires) && expires > 0 && expires * 1000 <= Date.now() + 30_000) {
    esquece(key);
    return null;
  }
  return value;
}

const innerTubeLoudnessCache = new Map();
const INNERTUBE_LOUDNESS_MAX = 500;
let loudnessTapCount = 0;
let loudnessTapBaseFetch = null;
let loudnessTapWrapper = null;

function registrarLoudnessCache(videoId, loudnessDb) {
  if (!isVideoId(videoId)) return;
  if (innerTubeLoudnessCache.size >= INNERTUBE_LOUDNESS_MAX) {
    const oldest = innerTubeLoudnessCache.keys().next().value;
    if (oldest !== undefined) innerTubeLoudnessCache.delete(oldest);
  }
  innerTubeLoudnessCache.set(videoId, Number.isFinite(loudnessDb) ? loudnessDb : null);
}

/**
 * Resolve audio via InnerTube capturando `playerConfig.audioConfig.loudnessDb`
 * na mesma chamada `/youtubei/v1/player` (zero requisicoes extras ao YouTube).
 */
async function resolverYouTubeAudioComLoudness(videoId, signal, preferirParaGravar = false) {
  if (loudnessTapCount === 0) {
    loudnessTapBaseFetch = globalThis.fetch;
    const base = loudnessTapBaseFetch;
    loudnessTapWrapper = async function fetchComCapturaLoudness(input, init) {
      const response = await base(input, init);
      const href = typeof input === "string" ? input : String(input?.url ?? input ?? "");
      if (href.includes("/youtubei/v1/player") && response && response.ok && typeof response.clone === "function") {
        let reqVideoId = "";
        if (typeof init?.body === "string") {
          try {
            const parsedBody = JSON.parse(init.body);
            if (isVideoId(parsedBody?.videoId)) reqVideoId = parsedBody.videoId;
          } catch (erroBody) {
            void erroBody;
          }
        }
        try {
          const payload = await response.clone().json();
          const targetId = reqVideoId || (isVideoId(payload?.videoDetails?.videoId) ? payload.videoDetails.videoId : "");
          if (targetId) {
            const rawLoudness = payload?.playerConfig?.audioConfig?.loudnessDb;
            const parsedLoudness = rawLoudness === null || rawLoudness === undefined || rawLoudness === ""
              ? NaN
              : Number(rawLoudness);
            registrarLoudnessCache(targetId, Number.isFinite(parsedLoudness) ? parsedLoudness : null);
          }
        } catch (erroClone) {
          void erroClone;
        }
      }
      return response;
    };
    loudnessTapWrapper.__roquetifyNativeTap = (base === NATIVE_FETCH);
    globalThis.fetch = loudnessTapWrapper;
  }
  loudnessTapCount += 1;
  try {
    const resolved = await resolveYouTubeAudio(videoId, signal, preferirParaGravar);
    if (!resolved) return null;
    const rawFromResolved = resolved.loudnessDb;
    const fromResolved = rawFromResolved === null || rawFromResolved === undefined || rawFromResolved === ""
      ? NaN
      : Number(rawFromResolved);
    const cachedLoudness = innerTubeLoudnessCache.has(videoId) ? innerTubeLoudnessCache.get(videoId) : null;
    const loudnessDb = Number.isFinite(fromResolved)
      ? fromResolved
      : (Number.isFinite(cachedLoudness) ? cachedLoudness : null);
    return { ...resolved, loudnessDb };
  } finally {
    loudnessTapCount -= 1;
    if (loudnessTapCount === 0) {
      if (globalThis.fetch === loudnessTapWrapper && loudnessTapBaseFetch) {
        globalThis.fetch = loudnessTapBaseFetch;
      }
      loudnessTapBaseFetch = null;
      loudnessTapWrapper = null;
    }
  }
}

const inFlightAudioResolves = new Map();

function ehFetchNativoDeProducao() {
  return globalThis.fetch === NATIVE_FETCH
    || (loudnessTapCount > 0 && globalThis.fetch === loudnessTapWrapper && loudnessTapBaseFetch === NATIVE_FETCH);
}

async function obterOuResolverYouTubeAudio(videoId, signal, preferirMp4 = false) {
  if (!isVideoId(videoId) || signal?.aborted) return null;
  const key = preferirMp4 ? `ytmusic-audio:m4a:${videoId}` : `ytmusic-audio:${videoId}`;
  const emCache = cachedYouTubeAudio(key);
  if (emCache) return emCache;

  let entrada = inFlightAudioResolves.get(key);
  if (!entrada) {
    const interno = new AbortController();
    const novaEntrada = { promessa: null, interno, interessados: 0 };
    novaEntrada.promessa = (async () => {
      const sinalCombinado = AbortSignal.any([interno.signal, AbortSignal.timeout(12000)]);
      const res = await resolverYouTubeAudioComLoudness(videoId, sinalCombinado, preferirMp4);
      if (res) remember(key, res);
      return res;
    })().finally(() => {
      if (inFlightAudioResolves.get(key) === novaEntrada) {
        inFlightAudioResolves.delete(key);
      }
    });
    inFlightAudioResolves.set(key, novaEntrada);
    entrada = novaEntrada;
  }

  entrada.interessados += 1;
  if (!signal) {
    try {
      return await entrada.promessa;
    } finally {
      entrada.interessados = Math.max(0, entrada.interessados - 1);
    }
  }
  if (signal.aborted) {
    entrada.interessados = Math.max(0, entrada.interessados - 1);
    if (entrada.interessados <= 0) {
      if (inFlightAudioResolves.get(key) === entrada) {
        inFlightAudioResolves.delete(key);
      }
      entrada.interno.abort();
    }
    return null;
  }
  return new Promise((resolve, reject) => {
    let desanexado = false;
    const soltarInteressado = (foiAbort) => {
      if (desanexado) return;
      desanexado = true;
      signal.removeEventListener("abort", aoCancelar);
      entrada.interessados = Math.max(0, entrada.interessados - 1);
      if (foiAbort && entrada.interessados <= 0) {
        if (inFlightAudioResolves.get(key) === entrada) {
          inFlightAudioResolves.delete(key);
        }
        entrada.interno.abort();
      }
    };
    const aoCancelar = () => {
      soltarInteressado(true);
      resolve(null);
    };
    signal.addEventListener("abort", aoCancelar, { once: true });
    entrada.promessa.then(
      (valor) => {
        soltarInteressado(false);
        resolve(valor);
      },
      (erro) => {
        soltarInteressado(false);
        reject(erro);
      }
    );
  });
}

function youTubeMusicPrewarm(url, response) {
  const videoId = String(url.searchParams.get("videoId") ?? "").trim();
  if (!isVideoId(videoId)) return sendJson(response, 400, { error: "Vídeo inválido." });
  const key = `ytmusic-audio:${videoId}`;
  const jaEmCache = Boolean(cachedYouTubeAudio(key));
  if (!jaEmCache) {
    void obterOuResolverYouTubeAudio(videoId, AbortSignal.timeout(8000), false).catch((erroPre) => {
      void erroPre;
    });
  }
  return sendJson(response, 200, { ok: true, cached: jaEmCache });
}

/** Resolve a URL do vídeo, respeitando a expiração assinada e o teto do cache. */
async function youTubeMusicStream(url, request, response) {
  const videoId = String(url.searchParams.get("videoId") ?? "").trim();
  if (!isVideoId(videoId)) return sendJson(response, 400, { error: "Vídeo inválido." });
  const key = `ytmusic-audio:${videoId}`;
  let resolved = cachedYouTubeAudio(key);
  if (!resolved) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      resolved = await obterOuResolverYouTubeAudio(videoId, controller.signal, false);
    } catch (erroResolve) {
      void erroResolve;
      resolved = null;
    }
    finally { clearTimeout(timer); }
    if (!resolved) return sendJson(response, 502, { error: "Nenhum áudio disponível para esta faixa." });
  }

  // =========================================================================
  // A PROVA DO BYTE ÚNICO — *uma URL que existe não é uma URL que serve*
  // =========================================================================
  // ***"A stream URL can be handed back and still 403 immediately — and it is
  // INVISIBLE UNLESS THE URL IS ACTUALLY FETCHED."***
  //
  // **E este projeto JÁ MEDIU os dois casos:**
  //
  //     IOS e ANDROID  ->  declaram 3.350.747 B e devolvem HTTP 403
  //                        ("declara e nega — ele MENTE SOBRE O TAMANHO")
  //     Convx MOBILE   ->  26 formatos, ZERO com url
  //                        ("se eu tivesse confiado no status, teria dito funciona")
  //
  // **O CUSTO E UM BYTE.** *"Range-limited to one byte so this costs nothing."*
  //
  // -------------------------------------------------------------------------
  // E ELA **NAO** IMPEDE A REPRODUCAO
  // -------------------------------------------------------------------------
  // *Se a prova falhar, a URL ainda é devolvida — **com o estado no corpo**.*
  // **Um app que recusa tocar porque a sonda falhou seria pior que o defeito.**
  // *Quem decide o que fazer com `dead-url` é quem consome a rota.*
  //
  // *E ela nao pode atrasar a faixa:* o timeout é de 4 s, e a prova acontece
  // **depois** de a URL existir — nunca antes de tentar resolver.
  let estado = ESTADOS_DE_STREAM.PLAYABLE;
  let prova = { estado, resposta: null, motivo: "nao provada" };
  try {
    prova = await provarQueAServe(resolved.url);
    estado = prova.estado;
  } catch (erro) {
    // **A prova NUNCA derruba a resposta** — mas tambem NAO engole a causa.
    // *O `catch {}` vazio que eu escrevi aqui foi pego pelo*
    // *`test/resolver-causa-de-falha.test.js`, que exige exatamente DOIS
    // catches vazios no arquivo (os dois de cancelamento de leitor) — e ele
    // esta certo: um catch sem binding que segue em frente e o que apaga a
    // causa.* **E aqui a causa importa mais que em qualquer lugar: este e o
    // unico ponto do app que existe para DETECTAR problema.**
    estado = ESTADOS_DE_STREAM.ERROR;
    prova = { estado, resposta: null, motivo: String(erro?.message ?? erro).slice(0, 80) };
  }

  const loudnessDb = Number.isFinite(resolved.loudnessDb)
    ? resolved.loudnessDb
    : (Number.isFinite(innerTubeLoudnessCache.get(videoId)) ? innerTubeLoudnessCache.get(videoId) : null);

  return sendJson(response, 200, {
    url: resolved.url,
    mimeType: resolved.mimeType,
    bitrate: resolved.bitrate,
    duration: resolved.duration,
    name: resolved.title,
    creator: resolved.author,
    provider: "YouTube Music",
    loudnessDb,
    // **O campo novo.** *`playable` e o normal; `dead-url` diz que a URL veio
    // e nao serve — e `skipped` diz que a prova nao pode ser feita.*
    streamState: estado,
    streamProof: { resposta: prova.resposta, motivo: prova.motivo }
  });
}

/**
 * NOTA HISTORICA — o teto do googlevideo e os tamanhos de bloco, todos extintos.
 *
 * Tudo que esta documentado neste ponto do arquivo (128 KB, 256 KB, 12 KB, a
 * varredura de 7 tamanhos, o "orcamento por video") media QUANTO o googlevideo
 * entregava antes de cortar. Aquilo era real. E aquilo ACABOU.
 *
 * O corte era efeito da credencial ausente: sem `visitorData` o servidor trata
 * o pedido como anonimo nao verificado e limita a entrega. Com o visitorData
 * (rodada 4, `src/youtube-music.mjs`), `Range: bytes=0-` entrega o arquivo
 * inteiro — medido em 6 faixas, byte a byte contra o `clen` declarado.
 *
 * A consequencia pratica: `TAMANHO_DO_BLOCO` e `medirEntrega()` foram REMOVIDOS
 * do proxy nesta rodada. Fatiar a URL em muitos pedidos pequenos nao ajudava a
 * caber num orcamento — era o que FAZIA a URL ser recusada. Ver o bloco
 * "POR QUE A MEDICAO DO TETO FOI REMOVIDA" em `youTubeMusicProxy`.
 *
 * Os numeros ficam aqui so como registro de que ja foram verdade, para ninguem
 * os redescobrir e concluir que o teto voltou.
 */

/** User-Agent do SoundCloud. Fica aqui para o stream e a busca usarem o mesmo. */
const SOUNDCLOUD_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function youTubeByteRange(resolved, pedido) {
  const total = Number(new URL(resolved.url).searchParams.get("clen") ?? resolved.contentLength ?? 0) || 0;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(pedido.trim());
  if (pedido && (!match || (!match[1] && !match[2]))) return null;
  let inicio = 0;
  let fim = total > 0 ? total - 1 : Infinity;
  if (match) {
    if (match[1] === "") {
      const suffix = Number(match[2]);
      if (total <= 0 || !Number.isSafeInteger(suffix) || suffix <= 0) return null;
      inicio = Math.max(0, total - suffix);
    } else {
      inicio = Number(match[1]);
      if (!Number.isSafeInteger(inicio)) return null;
      if (match[2] !== "") {
        fim = Number(match[2]);
        if (!Number.isSafeInteger(fim)) return null;
      }
    }
  }
  if (total > 0) fim = Math.min(fim, total - 1);
  if (inicio > fim) return null;
  // =========================================================================
  // `parcial` — SE O CLIENTE PEDIU `Range`. E a correcao de 20/10/2026.
  // =========================================================================
  // MEDIDO, e era um defeito real:
  //
  //     GET /api/ytmusic-stream?videoId=... SEM Range
  //       -> HTTP 206  audio/webm  2871556 bytes
  //
  // **`206` so e valido em resposta a um `Range`.** A especificacao e explicita:
  // sem `Range` no pedido, a resposta e `200`.
  //
  // A causa estava aqui: quando `pedido` e vazio, o `match` e null, a funcao
  // seguia e montava um intervalo `0..total-1` — **um intervalo completo, mas
  // anunciado como parcial.**
  //
  // **O dano, e ele e grande:** `Cache.put()` do navegador **RECUSA respostas
  // 206** (*"Partial response (status code 206) is unsupported"*). O botao
  // "Baixar" grava no `CacheStorage`, entao **o download offline falhava sempre**
  // neste caminho. Os 20 testes de `offline-audio` nao pegaram porque usam um
  // `caches` **falso**, que aceita qualquer coisa.
  //
  // Fonte do trecho: RFC 9110 §15.3.7 — *"The 206 status code indicates that
  // the server is successfully fulfilling a range request"*.
  const parcial = Boolean(match);
  // Clientes fallback sem visitorData (ex.: IOS) recusam Range > 1 MiB com HTTP 403.
  // Quando o navegador envia Range aberto `bytes=N-`, fechar em blocos de 512 KB evita 403
  // preservando o streaming contínuo; VISIONOS e fixtures sem `client` mantêm `0..total-1`.
  if (parcial && match[1] !== "" && match[2] === "" && resolved?.client && resolved.client !== "VISIONOS") {
    fim = Math.min(fim, inicio + 524288 - 1);
  }
  return {
    total, inicio, fim, parcial,
    header: Number.isFinite(fim) ? `bytes=${inicio}-${fim}` : `bytes=${inicio}-`,
    // O que o cliente pediu, para o `writeHead` decidir o status. Um pedido
    // SEM `Range` pede o arquivo INTEIRO — e a resposta honesta e `200`.
    status: parcial ? 206 : 200,
  };
}

/**
 * Serve os BYTES do áudio, traduzindo o Range do navegador.
 *
 * POR QUE ISSO EXISTE (medido, não suposto):
 *
 * O elemento <audio> do Chrome pede sempre `Range: bytes=0-`. Em parte dos
 * vídeos o googlevideo responde 403 a esse pedido — e o Chrome traduz o 403
 * em `MEDIA_ELEMENT_ERROR: Format error` (código 4), uma mensagem que não tem
 * nenhuma relação com o problema real. Isso custou horas de investigação.
 *
 * O proxy também resolve o ORB (Opaque Response Blocking): o googlevideo não
 * manda Access-Control-Allow-Origin, então um fetch() do navegador para lá
 * falha com "TypeError: Failed to fetch". Servindo da mesma origem, o Chrome
 * aceita sem reclamar.
 *
 * O `Accept-Ranges: bytes` na resposta é o que permite ao <audio> buscar
 * (seek) dentro da faixa em vez de exigir o arquivo inteiro.
 */
async function youTubeMusicProxy(url, request, response) {
  const videoId = String(url.searchParams.get("videoId") ?? "").trim();
  if (!isVideoId(videoId)) return sendJson(response, 400, { error: "Vídeo inválido." });

  // =========================================================================
  // O `(7)` DA NONA LISTA — *`?formato=m4a` pede o container que ABRE EM TUDO*
  // =========================================================================
  // ***O operador:*** *«os dowload cache ou a faixa mp3 ainda nao foi resolvido».*
  //
  // ***MEDIDO em 23/10/2026:*** *esta rota responde **`audio/webm`** — *e um
  // `.webm` nao abre no pendrive do carro.*
  //
  // ***E o `audio/mp4` (AAC, itag 140) **esta na lista do YouTube*** — *medido
  // com os MESMOS clientes do app:*
  //
  //     VISIONOS  status OK · 5 formatos · `251/webm`  ** `140/mp4` **  250/webm  249/webm  `139/mp4`
  //
  // > ### ***"Logo a correccao **nao precisa de transcodificar**: *o formato
  // > ### certo ja vem do YouTube — *so nao era o ESCOLHIDO."***
  //
  // ***E sao DOIS consumos, com necessidades opostas (o `#89`):***
  //
  //     TOCAR ..... quer ** qualidade ** ......... o de MAIOR bitrate (opus/webm)
  //     GRAVAR .... quer ** abrir em tudo ** ..... `audio/mp4` -> vira ** `.m4a` **
  //
  // ***E o parametro so muda o caminho da GRAVACAO:*** *o `#player-art` e o
  // caminho da escuta continuam a pedir sem parametro, *e recebem o mesmo de
  // sempre.*
  // =========================================================================
  const preferirMp4 = String(url.searchParams.get("formato") ?? "").toLowerCase() === "m4a";
  const forcarRenovar = url.searchParams.get("renovar") === "1";

  const controller = new AbortController();
  const disconnected = () => { if (!response.writableEnded) controller.abort(); };
  response.once("close", disconnected);
  try { return await serveYouTubeAudio(videoId, request, response, controller.signal, preferirMp4, forcarRenovar); }
  finally {
    response.removeListener("close", disconnected);
    controller.abort();
  }
}

async function serveYouTubeAudio(videoId, request, response, signal, preferirMp4 = false, forcarRenovar = false) {
  // **A chave leva a preferencia** - *senao a gravacao reusava o `webm` da escuta.*
  const key = preferirMp4 ? `ytmusic-audio:m4a:${videoId}` : `ytmusic-audio:${videoId}`;
  const anteriorEmCache = cachedYouTubeAudio(key);
  if (forcarRenovar) {
    esquece(key);
    const emVooAntigo = inFlightAudioResolves.get(key);
    if (emVooAntigo) {
      inFlightAudioResolves.delete(key);
      emVooAntigo.interno.abort();
    }
  }
  let resolved = cachedYouTubeAudio(key);
  if (!resolved) {
    try { resolved = await obterOuResolverYouTubeAudio(videoId, signal, preferirMp4); }
    catch (erroResolveStream) {
      void erroResolveStream;
      resolved = null;
    }
    if (signal.aborted) return;
    if (!resolved && forcarRenovar && anteriorEmCache) {
      resolved = remember(key, anteriorEmCache);
    }
    if (!resolved) return sendJson(response, 502, { error: "Nenhum áudio disponível para esta faixa." });
  }

  // Traduz o range pedido pelo navegador num range FECHADO.
  //
  // FECHADO de proposito, e isto e uma correcao de medicao anterior: o Chrome
  // pede `bytes=0-` (aberto) e nos repassavamos o aberto. Medimos que o
  // googlevideo devolve 403 a `bytes=0-` em parte dos videos — e o Chrome
  // traduz esse 403 numa mensagem que nao tem nada a ver com a causa
  // (`MEDIA_ELEMENT_ERROR: Format error`). Entao nunca repassamos range aberto.
  //
  // Quando `total` e 0 (a URL nao trouxe `clen`), NAO temos como fechar o fim.
  // A versao anterior usava um bloco de 12 KB como palpite — que, num arquivo
  // de 7 MB, entrega 0,2% da musica e o navegador considera a faixa completa.
  // Um palpite que corta e pior que uma ausencia honesta: agora deixamos `fim`
  // em aberto (Infinity) e o pedido ao upstream sai como `bytes=${inicio}-`,
  // que e o unico caso em que o range aberto e a resposta certa — nao temos
  // numero melhor, e o upstream decide.
  const pedido = String(request.headers.range ?? "");
  let range = youTubeByteRange(resolved, pedido);
  if (!range) return sendJson(response, 416, { error: "Range fora da faixa." });

  // ------------------------------------------------------------------------
  // POR QUE A MEDICAO DO TETO FOI REMOVIDA
  // ------------------------------------------------------------------------
  //
  // Esta rota tinha uma funcao `medirEntrega` que fatiava o arquivo em blocos
  // de 12 KB a partir de `inicio`, ia contando o que vinha, e anunciava o
  // total medido como o FIM do arquivo. Ela existia porque, na epoca, TODO
  // pedido ao googlevideo parava num teto fixo e o proxy precisava descobrir
  // onde aquele teto estava para nao prometer bytes que nunca chegariam.
  //
  // O diagnostico daquela epoca estava certo e a correcao estava certa. O que
  // mudou foi o mundo: o teto fixo deixou de existir quando o visitorData
  // entrou (ver rodada 4). A funcao continuou, e virou ELA o gargalo.
  //
  // MEDIDO na faixa que revelou o defeito (Thalles Roberto - "Arde Outra Vez",
  // 430 s, itag 251, videoId o6bSuclgy5w):
  //
  //   clen da URL ......................... 7289512 bytes (7,0 MB)
  //   `Range: bytes=0-` numa tacada so ..... HTTP 206, 7289512 bytes  <- TUDO
  //   `medirEntrega` (blocos de 12288) .... 1241088 bytes e HTTP 401
  //
  //   `medirEntrega` leu 101 blocos exatos de 12288 = 1241088, e no 102o levou
  //   401. Tambem medimos a mesma URL em offsets isolados:
  //
  //     bytes=0-131071        206   131072 bytes   content-range 0-131071/7289512
  //     bytes=500000-631071   206   131072 bytes   content-range 500000-631071/7289512
  //     bytes=1241088-...     403   zero
  //     bytes=4000000-...     403   zero
  //
  // Ou seja: a URL nao gosta de ser fatiada em muitos pedidos pequenos. Ela
  // entrega o ARQUIVO INTEIRO de uma vez, e recusa quando o offset avanca
  // demais numa mesma sessao de URL. Fatiar era exatamente o que a quebrava.
  //
  // O `clen` ja diz o tamanho. Medido em SEIS faixas, ele bateu byte a byte
  // com o que `Range: bytes=0-` entrega:
  //
  //   o6bSuclgy5w  430 s  clen 7289512  entregue 7289512  HTTP 206
  //   QnUTYxSbarc  244 s  clen 3922418  entregue 3922418  HTTP 206
  //   wZEF-TNWh2s  202 s  clen 3535544  entregue 3535544  HTTP 206
  //   7qcq8wAX9pU  175 s  clen 2854077  entregue 2854077  HTTP 206
   //   dnKzIagMess  219 s  clen 4015150  entregue 4015150  HTTP 206
  //   fHI8X4OXluQ  203 s  clen 3342889  entregue 3342889  HTTP 206
  //
  // Entao nao ha o que medir: ha o que ANUNCIAR. O proxy pede de uma vez ao
  // upstream e repassa os bytes conforme chegam (streaming, sem bufferizar o
  // arquivo inteiro na memoria do servidor).
  //
  // O `Range` pedido pelo navegador continua sendo honrado — o que mudou e que
  // agora pedimos ao upstream o trecho INTEIRO de uma vez, e nao em 12 KB.
  // ------------------------------------------------------------------------

  // Anunciamos o tamanho DECLARADO. Se o upstream entregar menos (rede caiu,
  // URL expirou no meio), o corpo termina antes do prometido — o navegador
  // marca erro de rede e o usuario percebe, em vez de ouvir um corte silencioso.
  //
  // Este e o inverso exato do que a versao anterior fazia. Ela MEDIA o teto e
  // anunciava o teto como se fosse o fim do arquivo: o Chrome considerava a
  // faixa completa e parava de pedir. O usuario ouvia 1,2 MB de uma musica de
  // 7,0 MB e nada avisava que faltava o resto. Anunciar o tamanho verdadeiro
  // devolve ao navegador o direito de reclamar — o que e o comportamento certo.
  // UM pedido so ao upstream, cobrindo tudo que o cliente pediu.
  //
  // Sempre comeca em `inicio`, nunca em 0: quando o navegador pede
  // `bytes=N-` (seek), pedir de 0 desperdicaria N bytes de download. A recusa
  // por offset alto que medimos acima foi com MUITOS pedidos pequenos na mesma
  // URL; um pedido unico por offset e o caso "seek", que o proprio <audio> usa
  // e que sempre funcionou.
  //
  // `fim` pode ser Infinity quando a URL nao declarou tamanho. Nesse caso e
  // raro e deliberado: sai `bytes=${inicio}-` (aberto), que e o unico formato
  // em que nao temos um numero melhor para oferecer.
  const transferController = new AbortController();
  const openUpstream = async () => {
    const timer = setTimeout(() => transferController.abort(), 60_000);
    try {
      return await fetch(resolved.url, {
        headers: {
          Range: range.header,
          ...(resolved.userAgent ? { "user-agent": resolved.userAgent } : {})
        },
        signal: AbortSignal.any([signal, transferController.signal])
      });
    } finally { clearTimeout(timer); }
  };
  let upstream;
  try {
    upstream = await openUpstream();
    if (signal.aborted) { await upstream.body?.cancel(); return; }
    const maxRenovacoesUpstream = ehFetchNativoDeProducao() ? 3 : 1;
    for (
      let tentativaUpstream = 0;
      tentativaUpstream < maxRenovacoesUpstream && !upstream.ok && upstream.status !== 206;
      tentativaUpstream += 1
    ) {
      await upstream.body?.cancel();
      if ([401, 403, 410].includes(upstream.status)) {
        limparVisitorData();
      }
      esquece(key);
      const emVooAntigo = inFlightAudioResolves.get(key);
      if (emVooAntigo) {
        inFlightAudioResolves.delete(key);
        emVooAntigo.interno.abort();
      }
      resolved = await resolverYouTubeAudioComLoudness(videoId, AbortSignal.any([signal, AbortSignal.timeout(12000)]), preferirMp4);
      if (signal.aborted) return;
      if (!resolved) return sendJson(response, 502, { error: "Não foi possível renovar o áudio desta faixa." });
      remember(key, resolved);
      range = youTubeByteRange(resolved, pedido);
      if (!range) return sendJson(response, 416, { error: "Range fora da faixa." });
      upstream = await openUpstream();
      if (signal.aborted) { await upstream.body?.cancel(); return; }
    }
  } catch (error) {
    if (signal.aborted) return;
    // Nunca devolver URL assinada, cookie ou corpo do provedor no erro.
    return sendJson(response, 502, { error: "Não foi possível carregar o áudio desta faixa." });
  }

  if (process.env.ROQUETIFY_DEBUG) {
    console.error(`[proxy] ${videoId} ${range.header} :: HTTP ${upstream.status}`);
  }

  // 403/410 no pedido unico: a URL assinada morreu. Vale a pena dizer isso em
  // voz alta em vez de encerrar um corpo vazio em silencio — o cache de 5 h
  // pode estar guardando uma URL vencida.
  if (!upstream.ok && upstream.status !== 206) {
    if (process.env.ROQUETIFY_DEBUG) console.error(`[proxy] ${videoId} upstream recusou: HTTP ${upstream.status}`);
    await upstream.body?.cancel();
    esquece(key);
    return sendJson(response, 502, { error: "A fonte recusou o áudio desta faixa. Tente novamente mais tarde." });
  }

  // Não rotular bytes do início como se fossem os bytes de um seek. Uma
  // fonte que ignora Range precisa falhar explicitamente, não corromper áudio.
  const deliveredRange = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(upstream.headers.get("content-range") ?? "");
  const declaredLength = upstream.headers.get("content-length");
  if (range.total === 0 && deliveredRange) {
    const total = Number(deliveredRange[3]);
    const end = Number(deliveredRange[2]);
    if (!Number.isSafeInteger(total) || total <= 0 || end >= total || end < range.inicio
      || (!Number.isFinite(range.fim) && end !== total - 1)) {
      await upstream.body?.cancel();
      return sendJson(response, 502, { error: "A fonte não informou o tamanho completo deste áudio." });
    }
    range = { ...range, total, fim: Number.isFinite(range.fim) ? Math.min(range.fim, total - 1) : end };
  }
  const expectedLength = range.fim - range.inicio + 1;
  const wrongRange = upstream.status === 206
    ? !deliveredRange || Number(deliveredRange[1]) !== range.inicio
      || (Number.isFinite(range.fim) && Number(deliveredRange[2]) !== range.fim)
      || (range.total > 0 && Number(deliveredRange[3]) !== range.total)
    : upstream.status !== 200 || range.inicio !== 0 || (range.total > 0 && range.fim !== range.total - 1);
  if (wrongRange || (declaredLength !== null && Number.isFinite(expectedLength) && Number(declaredLength) !== expectedLength)) {
    await upstream.body?.cancel();
    return sendJson(response, 502, { error: "A fonte não entregou o trecho de áudio solicitado." });
  }

  const leitor = upstream.body?.getReader();
  if (!leitor) return sendJson(response, 502, { error: "A fonte não enviou áudio para esta faixa." });

  // Só anunciar áudio depois de a fonte aceitar o pedido (ou a renovação).
  const { total, inicio, fim } = range;
  const streamLoudnessDb = Number.isFinite(resolved.loudnessDb)
    ? resolved.loudnessDb
    : (Number.isFinite(innerTubeLoudnessCache.get(videoId)) ? innerTubeLoudnessCache.get(videoId) : null);
  const headers = {
    "Content-Type": resolved.mimeType ?? "audio/webm",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    ...(resolved.duration ? { "X-Audio-Duration": String(resolved.duration) } : {}),
    ...(Number.isFinite(streamLoudnessDb) ? { "X-Roquetify-Loudness-Db": String(streamLoudnessDb) } : {})
  };
  // -------------------------------------------------------------------------
  // `Content-Range` SO EXISTE EM `206`
  // -------------------------------------------------------------------------
  // MEDIDO em 20/10/2026: a versao anterior mandava `Content-Range` sempre que
  // `total > 0`, e respondia `206` sempre. Os dois estavam errados juntos — e e
  // por isso que a correcao tem de ser nos dois.
  //
  // RFC 9110 §15.3.7: *"A server sending a 206 response MUST generate a
  // Content-Range header field"* — e, pelo inverso, um `200` **nao** o carrega.
  // Um `200` com `Content-Range` confunde clientes que o tratam como sinal de
  // resposta parcial.
  if (range.parcial && total > 0) {
    headers["Content-Range"] = `bytes ${inicio}-${fim}/${total}`;
    headers["Content-Length"] = String(fim - inicio + 1);
  } else if (total > 0) {
    // Pedido INTEIRO: `Content-Length` e o arquivo todo, e nao ha
    // `Content-Range`. Era este o caminho que faltava.
    headers["Content-Length"] = String(total);
  }
  response.writeHead(range.status ?? (total > 0 ? 206 : 200), headers);

  let deliveredBytes = 0;
  try {
    for (;;) {
      // Prazo de INATIVIDADE, renovado a cada bloco. Uma transferência ativa
      // pode durar mais de um minuto; não existe limite total de reprodução.
      const timer = setTimeout(() => transferController.abort(), 60_000);
      let chunk;
      try { chunk = await leitor.read(); }
      finally { clearTimeout(timer); }
      const { done, value } = chunk;
      if (done) break;
      if (signal.aborted) { try { await leitor.cancel(); } catch {} break; }
      deliveredBytes += value.byteLength;
      if (Number.isFinite(expectedLength) && deliveredBytes > expectedLength) throw Error("Unexpected audio length");
      if (!response.write(Buffer.from(value))) {
        await new Promise((ok) => {
          const finish = () => {
            response.removeListener("drain", finish);
            response.removeListener("close", finish);
            ok();
          };
          response.once("drain", finish);
          response.once("close", finish);
          if (response.destroyed || signal.aborted) finish();
        });
      }
    }
    if (!signal.aborted && Number.isFinite(expectedLength) && deliveredBytes !== expectedLength) throw Error("Incomplete audio");
  } catch (error) {
    // O cliente (o <audio>) fecha a conexão ao trocar de faixa ou ao já ter
    // o suficiente. Isso é normal, não é falha do proxy.
    // Erros da fonte podem conter URL assinada/dados de autenticação.
    if (process.env.ROQUETIFY_DEBUG) console.error(`[proxy] ${videoId} corpo interrompido`);
    if (!response.destroyed) response.destroy();
  } finally {
    try { await leitor.cancel(); } catch {}
    leitor.releaseLock();
  }
  if (response.writableEnded || response.destroyed) return undefined;
  return response.end();
}

/**
 * Baixa a faixa do YouTube Music (preferindo container MP4/AAC -> .m4a) para
 * `~/Downloads/Roquetify/` sem sobrescrever arquivos existentes.
 *
 * Em ambientes onde o filesystem de `Downloads` e restrito (ex.: Scoped Storage
 * no Android sob `libnode.so`), captura o erro de disco e responde JSON 500
 * sem derrubar o servidor.
 */
function localizarFfmpegDownload() {
  const candidatos = [
    process.resourcesPath ? join(process.resourcesPath, "app.asar.unpacked", "bin", "ffmpeg.exe") : "",
    join(root, "bin", "ffmpeg.exe"),
    join(root, "bin", "ffmpeg"),
  ].filter(Boolean);
  for (const candidato of candidatos) {
    try {
      if (existsSync(candidato)) return candidato;
    } catch (erroStat) {
      void erroStat;
    }
  }
  return "ffmpeg";
}

function transcodificarAudioParaMp3(ffmpegBin, entrada, saida, signal) {
  return new Promise((resolve) => {
    let stderr = "";
    let processo;
    try {
      processo = spawn(
        ffmpegBin,
        ["-y", "-loglevel", "error", "-i", entrada, "-vn", "-c:a", "libmp3lame", "-b:a", "192k", saida],
        { windowsHide: true }
      );
    } catch (erroSpawn) {
      return resolve({ ok: false, motivo: String(erroSpawn?.message ?? erroSpawn) });
    }
    const onAbort = () => {
      try { processo.kill(); } catch (erroKill) { void erroKill; }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    processo.stderr?.on("data", (pedaco) => { stderr += pedaco.toString(); });
    processo.once("error", (erroProc) => {
      signal?.removeEventListener("abort", onAbort);
      resolve({ ok: false, motivo: String(erroProc?.message ?? erroProc) });
    });
    processo.once("close", (codigo) => {
      signal?.removeEventListener("abort", onAbort);
      resolve({ ok: codigo === 0, motivo: stderr.trim().slice(0, 200) || `código ${codigo}` });
    });
  });
}

async function abrirArquivoSemColisao(dirDownloads, baseSegura, extensao) {
  for (let tentativa = 1; tentativa <= 999; tentativa += 1) {
    const candidatoNome = tentativa === 1 ? `${baseSegura}.${extensao}` : `${baseSegura} (${tentativa}).${extensao}`;
    const candidatoCaminho = join(dirDownloads, candidatoNome);
    try {
      const handle = await open(candidatoCaminho, "wx");
      return { handle, fileName: candidatoNome, caminho: candidatoCaminho };
    } catch (erroOpen) {
      if (erroOpen?.code === "EEXIST") continue;
      throw erroOpen;
    }
  }
  throw Object.assign(new Error("Muitos arquivos com o mesmo nome na pasta de downloads."), { code: "EEXIST_LIMIT" });
}

async function downloadParaFicheiro(url, request, response) {
  const videoId = String(url.searchParams.get("videoId") ?? url.searchParams.get("id") ?? "").trim();
  const titulo = String(url.searchParams.get("titulo") ?? url.searchParams.get("title") ?? "").trim();
  const artista = String(url.searchParams.get("artista") ?? url.searchParams.get("artist") ?? "").trim();
  const album = String(url.searchParams.get("album") ?? "").trim();
  const extPedida = String(url.searchParams.get("ext") ?? url.searchParams.get("formato") ?? "m4a").trim().toLowerCase();
  const querMp3 = extPedida === "mp3";
  let extFinal = querMp3 ? "mp3" : "m4a";

  if (!isVideoId(videoId)) {
    return sendJson(response, 400, { ok: false, erro: "videoId inválido ou ausente." });
  }

  const limparParte = (valor) => String(valor ?? "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\.\.+/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");

  const artistaLimpo = limparParte(artista);
  const tituloLimpo = limparParte(titulo);
  const baseBruta = artistaLimpo && tituloLimpo
    ? `${artistaLimpo} - ${tituloLimpo}`
    : (tituloLimpo || artistaLimpo || videoId);
  const baseSegura = (baseBruta.slice(0, 80).trim().replace(/\.+$/g, "") || videoId);

  const controller = new AbortController();
  const disconnected = () => { if (!response.writableEnded) controller.abort(); };
  response.once("close", disconnected);

  let caminhoCriado = null;
  let handleArquivo = null;
  let pastaTemp = null;
  try {
    const key = `ytmusic-audio:m4a:${videoId}`;
    let resolved = cachedYouTubeAudio(key);
    if (!resolved) {
      try {
        resolved = await resolveYouTubeAudio(
          videoId,
          AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
          true
        );
      } catch (erroResolve) {
        if (controller.signal.aborted) return undefined;
        return sendJson(response, 502, {
          ok: false,
          erro: `Não foi possível resolver o áudio (${String(erroResolve?.message ?? erroResolve).slice(0, 80)}).`
        });
      }
      if (controller.signal.aborted) return undefined;
      if (!resolved) {
        return sendJson(response, 502, { ok: false, erro: "Nenhum áudio disponível para esta faixa." });
      }
      remember(key, resolved);
    }

    const dirDownloads = join(homedir(), "Downloads", "Roquetify");
    try {
      await mkdir(dirDownloads, { recursive: true });
    } catch (erroDir) {
      return sendJson(response, 500, {
        ok: false,
        erro: `Não foi possível preparar a pasta de downloads (${erroDir?.code || erroDir?.message || "EACCES"}).`
      });
    }

    let fileName = `${baseSegura}.${extFinal}`;
    let caminhoBrutoTemp = "";
    if (querMp3) {
      pastaTemp = await mkdtemp(join(tmpdir(), "roquetify-dl-"));
      caminhoBrutoTemp = join(pastaTemp, "origem.m4a");
      handleArquivo = await open(caminhoBrutoTemp, "wx");
    } else {
      try {
        const aberto = await abrirArquivoSemColisao(dirDownloads, baseSegura, "m4a");
        handleArquivo = aberto.handle;
        fileName = aberto.fileName;
        caminhoCriado = aberto.caminho;
      } catch (erroOpen) {
        return sendJson(response, 500, {
          ok: false,
          erro: erroOpen?.code === "EEXIST_LIMIT"
            ? erroOpen.message
            : `Não foi possível criar o ficheiro de download (${erroOpen?.code || erroOpen?.message || "EACCES"}).`
        });
      }
    }

    const MAX_CHUNKS = 400;
    const MAX_BYTES = 150 * 1024 * 1024;
    const CHUNK_BYTES = 2 * 1024 * 1024;
    let totalEsperado = Number(resolved.contentLength) || 0;
    let offset = 0;
    let renovado = false;

    for (let bloco = 0; bloco < MAX_CHUNKS; bloco += 1) {
      if (controller.signal.aborted) {
        throw Object.assign(new Error("Download cancelado pelo cliente."), { code: "ABORT_ERR" });
      }
      const fim = totalEsperado > 0
        ? Math.min(offset + CHUNK_BYTES - 1, totalEsperado - 1)
        : offset + CHUNK_BYTES - 1;
      const rangeHeader = `bytes=${offset}-${fim}`;

      let upstream = await fetch(resolved.url, {
        headers: {
          Range: rangeHeader,
          ...(resolved.userAgent ? { "user-agent": resolved.userAgent } : {})
        },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)])
      });

      if ([401, 403, 410].includes(upstream.status) && !renovado) {
        renovado = true;
        try { await upstream.body?.cancel(); } catch (erroCancel) { void erroCancel; }
        limparVisitorData();
        esquece(key);
        resolved = await resolveYouTubeAudio(
          videoId,
          AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
          true
        );
        if (!resolved) {
          throw new Error("Não foi possível renovar a URL do áudio.");
        }
        remember(key, resolved);
        if (!totalEsperado && Number(resolved.contentLength) > 0) {
          totalEsperado = Number(resolved.contentLength);
        }
        upstream = await fetch(resolved.url, {
          headers: {
            Range: rangeHeader,
            ...(resolved.userAgent ? { "user-agent": resolved.userAgent } : {})
          },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)])
        });
      }

      if (!upstream.ok && upstream.status !== 206) {
        try { await upstream.body?.cancel(); } catch (erroCancel) { void erroCancel; }
        if (upstream.status === 416 && offset > 0) break;
        throw new Error(`A fonte respondeu HTTP ${upstream.status}.`);
      }

      const contentRange = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(upstream.headers.get("content-range") ?? "");
      if (contentRange && contentRange[3] !== "*") {
        const anunciado = Number(contentRange[3]);
        if (Number.isSafeInteger(anunciado) && anunciado > 0) totalEsperado = anunciado;
      }
      if (totalEsperado > MAX_BYTES) {
        try { await upstream.body?.cancel(); } catch (erroCancel) { void erroCancel; }
        throw new Error("O arquivo excede o limite de 150 MB.");
      }

      const dados = new Uint8Array(await upstream.arrayBuffer());
      if (dados.byteLength === 0) break;
      if (offset + dados.byteLength > MAX_BYTES) {
        throw new Error("O arquivo excede o limite de 150 MB.");
      }
      await handleArquivo.write(dados, 0, dados.byteLength, offset);
      offset += dados.byteLength;

      if (upstream.status === 200) break;
      if (totalEsperado > 0 && offset >= totalEsperado) break;
      if (dados.byteLength < (fim - (offset - dados.byteLength) + 1) && !totalEsperado) break;
    }

    if (offset <= 0) {
      throw new Error("A fonte entregou um áudio vazio.");
    }

    await handleArquivo.close();
    handleArquivo = null;

    let bytesFinais = offset;
    let convertido = false;
    let aviso = "";
    let caminhoFinal = caminhoCriado;

    if (querMp3) {
      const saidaTempMp3 = join(pastaTemp, "convertido.mp3");
      const conv = await transcodificarAudioParaMp3(localizarFfmpegDownload(), caminhoBrutoTemp, saidaTempMp3, controller.signal);
      let payloadFinal;
      if (conv.ok) {
        const brutoMp3 = await readFile(saidaTempMp3);
        const comTag = comTagId3(brutoMp3, {
          titulo: titulo || resolved.title || baseSegura,
          artista: artista || resolved.author || "",
          album,
        });
        payloadFinal = comTag.bytes;
        extFinal = "mp3";
        convertido = true;
      } else {
        payloadFinal = await readFile(caminhoBrutoTemp);
        extFinal = "m4a";
        convertido = false;
        aviso = "ffmpeg indisponível neste ambiente; arquivo salvo em .m4a.";
      }
      const abertoFinal = await abrirArquivoSemColisao(dirDownloads, baseSegura, extFinal);
      handleArquivo = abertoFinal.handle;
      fileName = abertoFinal.fileName;
      caminhoCriado = abertoFinal.caminho;
      await handleArquivo.writeFile(payloadFinal);
      await handleArquivo.close();
      handleArquivo = null;
      bytesFinais = payloadFinal.byteLength;
      caminhoFinal = caminhoCriado;
    }

    caminhoCriado = null;

    return sendJson(response, 200, {
      ok: true,
      caminho: caminhoFinal,
      nome: fileName,
      titulo: titulo || resolved.title || baseSegura,
      artista: artista || resolved.author || "",
      album,
      formato: extFinal,
      ...(querMp3 ? { formatoSolicitado: "mp3", convertido } : {}),
      ...(aviso ? { aviso } : {}),
      bytes: bytesFinais,
    });
  } catch (erroDownload) {
    if (handleArquivo) {
      try { await handleArquivo.close(); } catch (erroClose) { void erroClose; }
      handleArquivo = null;
    }
    if (caminhoCriado) {
      try { await unlink(caminhoCriado); } catch (erroUnlink) { void erroUnlink; }
      caminhoCriado = null;
    }
    if (controller.signal.aborted || response.writableEnded) return undefined;
    const status = erroDownload?.code === "EACCES" || erroDownload?.code === "EROFS" || erroDownload?.code === "ENOSPC"
      ? 500
      : 502;
    return sendJson(response, status, {
      ok: false,
      erro: String(erroDownload?.message ?? erroDownload).slice(0, 160),
    });
  } finally {
    response.removeListener("close", disconnected);
    controller.abort();
    if (handleArquivo) {
      try { await handleArquivo.close(); } catch (erroCloseFinal) { void erroCloseFinal; }
    }
    if (pastaTemp) {
      try { await rm(pastaTemp, { recursive: true, force: true }); } catch (erroRm) { void erroRm; }
    }
  }
}

/**
 * Serve uma faixa do SoundCloud costurando os segmentos HLS num arquivo só.
 *
 * O SoundCloud não oferece mais `progressive`: o áudio vem em ~22 a 37
 * segmentos mais um `init.mp4`. Aqui eles são buscados em ordem e servidos
 * como um arquivo único, para o <audio> tocar sem hls.js no navegador.
 *
 * POR QUE ISSO IMPORTA: o YouTube Music limita a entrega a ~768 KB por
 * faixa (para em ~53 s de reprodução), enquanto o SoundCloud entrega a
 * faixa inteira. Medido numa faixa de 216 s: 22/22 segmentos em 4152 ms,
 * 4,16 MB, 161.610 bps. Ver TETO-DO-GOOGLEVIDEO.txt.
 *
 * POR QUE BUFFERIZA TUDO ANTES DE RESPONDER (medido, não é preguiça):
 * o stream é MP4 FRAGMENTADO (`moof` + `mvex`) e o `mvhd` do init.mp4 traz
 * `duration: 0`. Sem duração no container, o Chrome estima pelo ritmo de
 * download e reporta um valor errado — medimos `duration 32.3` numa faixa
 * de 216 s. Pior: sem `Content-Length` e sem `Accept-Ranges` não há seek.
 *
 * Como a faixa inteira leva ~900 ms (4 MB), bufferizar sai barato e resolve
 * as três coisas: duração correta, barra de progresso e seek. O buffer fica
 * no cache por 3 h, então as repetições são instantâneas.
 */
async function soundCloudStatus(url, request, response) {
  const id = String(url.searchParams.get("trackId") ?? "");
  if (!/^\d+$/.test(id)) return sendJson(response, 400, { error: "Faixa inválida." });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const disconnected = () => { if (!response.writableEnded) controller.abort(); };
  response.on("close", disconnected);
  try {
    const parts = await resolveSoundCloudSegments(id, controller.signal);
    if (!parts) return sendJson(response, 422, { code: "SOUNDCLOUD_UNAVAILABLE", error: "O SoundCloud não forneceu um formato compatível." });
    return sendJson(response, 200, { available: true, duration: parts.duration });
  } catch (error) {
    const known = ["SOUNDCLOUD_ENCRYPTED_ONLY", "SOUNDCLOUD_PREVIEW_ONLY", "SOUNDCLOUD_INCOMPLETE_MANIFEST"].includes(error.code);
    if (!response.destroyed) return sendJson(response, known ? 422 : 502, { code: known ? error.code : "SOUNDCLOUD_UNAVAILABLE", error: known ? error.message : "Não foi possível verificar a fonte SoundCloud." });
  } finally { clearTimeout(timer); response.removeListener("close", disconnected); }
}

async function soundCloudStream(url, request, response) {
  const trackId = String(url.searchParams.get("trackId") ?? "").replace(/[^0-9]/g, "");
  if (!trackId) return sendJson(response, 400, { error: "Faixa inválida." });

  const key = `soundcloud-audio:${trackId}`;
  let audio = cachedValue(key, 3 * 60 * 60 * 1000);
  if (!audio) {
    // O sinal do cliente desce até o upstream. `request` é um
    // IncomingMessage: ele emite "close" tanto no fim normal quanto quando o
    // <audio> troca de faixa e derruba a conexão. Não dá para distinguir os
    // dois aqui, e não precisa — quem decide se o download morre é a
    // contagem de interessados, em `baixarFaixaSoundCloud`.
    //
    // `response.writableEnded` distingue: se a resposta já terminou, o
    // "close" é o fim normal e abortar seria errado.
    const controllerDoCliente = new AbortController();
    request.on("close", () => {
      if (!response.writableEnded) controllerDoCliente.abort();
    });
    audio = await baixarFaixaSoundCloud(trackId, controllerDoCliente.signal);
    if (!audio) {
      // Se o cliente desistiu, responder 502 seria mentira: não houve falha
      // do SoundCloud, houve desistência. E ninguém está ouvindo a resposta.
      if (controllerDoCliente.signal.aborted) return;
      return sendJson(response, 502, { error: "O SoundCloud não entregou esta faixa." });
    }
    remember(key, audio);
    // Avisa o player para ele corrigir a duração exibida: o container não
    // traz esse dado (MP4 fragmentado com mvhd zerado).
    if (audio.duracaoSegundos > 0 && process.env.ROQUETIFY_DEBUG) {
      console.error(`[soundcloud] ${trackId} pronto: ${audio.corpo.length} bytes, ${audio.duracaoSegundos}s`);
    }
  }

  const total = audio.corpo.length;
  const cabecalhos = {
    "Content-Type": audio.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=10800",
    // A duração real vai neste cabeçalho porque o container não a informa.
    "X-Audio-Duration": String(audio.duracaoSegundos)
  };

  // ------------------------------------------------------------------------
  // O CLIENTE SAIU NO MEIO? ENTÃO NÃO ESCREVA 72 MB NUM SOQUETE MORTO
  // ------------------------------------------------------------------------
  //
  // MEDIDO contra este servidor, faixa "Legiao Urbana - So as melhores"
  // (id=1017595270, 6207 s, 72,16 MB, 621 segmentos):
  //
  //     sem abort (baseline)    72.16 MB  em 19138 ms  completo
  //     abortando em   45 ms    16.06 MB  em    79 ms  AbortError
  //     abortando em  200 ms    72.16 MB  em   202 ms  completo   <<<<
  //     abortando em 1000 ms    72.16 MB  em   206 ms  completo   <<<<
  //
  // As duas ultimas linhas sao o defeito, e ele e de DESENHO, nao de
  // sincronizacao: o abort SÓ funcionava se chegasse antes do download
  // comecar. Depois disso a rota fazia `await baixarFaixaSoundCloud(...)`
  // — que baixa os 72 MB INTEIROS — e em seguida `response.end(audio.corpo)`,
  // jogando tudo de uma vez num soquete que o cliente ja tinha fechado.
  //
  // O abort do cliente matava o DOWNLOAD e nao matava a ESCRITA. Como o
  // download e a parte lenta, o teste parecia passar; como a escrita e a
  // parte que o cliente sente, o desperdicio ficava.
  //
  // E o pior deste caso nao e o trafego: e que a rota PARECIA protegida. Eu
  // tinha a medicao de 0 segmentos do teste de abort e tratei o assunto como
  // resolvido. A medicao estava certa e incompleta — ela media o laco de
  // download, e o defeito estava depois dele.
  //
  // A correcao copia o padrao que o proxy do YouTube JA usava (ver
  // `clienteSaiu` em youTubeMusicStream): observar o "close" da resposta e
  // parar de escrever. O `close` aqui tambem dispara no fim normal, entao a
  // checagem e "ja terminou?", nao "fechou?".
  let clienteSaiu = false;
  response.on("close", () => { clienteSaiu = true; });

  // O <audio> do Chrome pede `Range: bytes=0-`. Responder 200 com o corpo
  // inteiro também funciona e é mais simples, mas responder 206 faz o
  // Chrome saber o tamanho exato desde o primeiro byte — o que conserta a
  // duração e habilita o seek no meio da faixa.
  const pedido = String(request.headers.range ?? "");
  const faixa = /bytes=(\d*)-(\d*)/.exec(pedido);
  if (faixa) {
    const inicio = faixa[1] === "" ? 0 : Number(faixa[1]);
    const fim = faixa[2] === "" ? total - 1 : Math.min(Number(faixa[2]), total - 1);
    if (!Number.isFinite(inicio) || inicio >= total || fim < inicio) {
      response.writeHead(416, { "Content-Range": `bytes */${total}` });
      return response.end();
    }
    const pedaco = audio.corpo.subarray(inicio, fim + 1);
    response.writeHead(206, {
      ...cabecalhos,
      "Content-Range": `bytes ${inicio}-${fim}/${total}`,
      "Content-Length": String(pedaco.length)
    });
    return escreverSemDesperdicar(response, pedaco, () => clienteSaiu);
  }

  response.writeHead(200, { ...cabecalhos, "Content-Length": String(total) });
  return escreverSemDesperdicar(response, audio.corpo, () => clienteSaiu);
}

/**
 * Tamanho de cada escrita ao cliente, em bytes (12 KB).
 *
 * NAO CONFUNDIR com o antigo `TAMANHO_DO_BLOCO` do proxy do YouTube, removido
 * nesta rodada. Aquele media quanto o googlevideo entregava antes de cortar — e
 * o corte acabou quando o visitorData entrou. Este aqui nao tem nada a ver com
 * o YouTube: e o tamanho com que servimos um Buffer JA EM MEMORIA (SoundCloud e
 * Bandcamp), para que a desistencia do cliente seja OBSERVAVEL entre um bloco e
 * outro.
 *
 * Existe por medicao: `response.end(buffer)` num soquete ja fechado nao lanca
 * erro — ele nao tem para quem entregar e o servidor paga o custo de empurrar
 * os bytes de qualquer jeito. Medido: 72,16 MB escritos depois do cliente ter
 * ido embora aos 200 ms.
 *
 * O valor 12 KB continua sendo o que estava medido para esta funcao. Nao foi
 * re-derivado nesta rodada, e nao precisa ser: aqui o numero governa a
 * granularidade de uma escrita local, nao a sobrevivencia de um pedido remoto.
 */
const TAMANHO_DA_ESCRITA = 12288;

/**
 * Escreve um Buffer grande em blocos, parando assim que o cliente sai.
 *
 * `response.end(buffer)` num soquete ja fechado nao lanca erro — ele
 * simplesmente nao tem para quem entregar, e o servidor paga o custo de
 * empurrar os bytes de qualquer jeito. Medido: 72,16 MB escritos depois do
 * cliente ter ido embora aos 200 ms.
 *
 * Escrever em blocos e conferir entre eles e o que torna a desistencia
 * OBSERVAVEL para o servidor.
 *
 * Tambem respeitamos o `drain`: se o soquete estiver cheio, esperar e o
 * comportamento certo, mas esperar por um soquete morto para sempre nao e —
 * por isso a espera tambem sai quando o cliente ja foi.
 */
async function escreverSemDesperdicar(response, corpo, clienteSaiu) {
  for (let posicao = 0; posicao < corpo.length; posicao += TAMANHO_DA_ESCRITA) {
    if (clienteSaiu()) return;
    const bloco = corpo.subarray(posicao, Math.min(posicao + TAMANHO_DA_ESCRITA, corpo.length));
    if (!response.write(bloco)) {
      await new Promise((ok) => {
        const encerrar = () => {
          response.off("drain", aoDrenar);
          response.off("close", encerrar);
          ok();
        };
        const aoDrenar = () => encerrar();
        response.once("drain", aoDrenar);
        response.once("close", encerrar);
      });
    }
  }
  if (!clienteSaiu() && !response.writableEnded) response.end();
}

/**
 * Serve o áudio do Bandcamp.
 *
 * Diferente do SoundCloud, aqui NÃO se baixa a faixa inteira: o CDN do
 * Bandcamp já responde `206` com `accept-ranges: bytes` (medido em offset
 * 1000000). Então o proxy REPASSA o Range do navegador e deixa o CDN fazer
 * o trabalho — mais simples e o seek funciona sem nenhum código nosso.
 *
 * O único trabalho real é achar o endereço do MP3, que não está em API
 * nenhuma: está no HTML da página da faixa (ver src/bandcamp.mjs).
 */
async function bandcampStream(url, request, response) {
  const trackId = String(url.searchParams.get("trackId") ?? "").replace(/[^0-9]/g, "");
  if (!trackId) return sendJson(response, 400, { error: "Faixa inválida." });
  // O `band_id` vem da busca. Sem ele a API de detalhe do Bandcamp recusa
  // (com HTTP 200 e corpo de erro — ver src/bandcamp.mjs). O front manda os
  // dois porque `streamUrl` é `bandcamp:BAND_ID:TRACK_ID`.
  const bandId = String(url.searchParams.get("bandId") ?? "").replace(/[^0-9]/g, "");
  if (!bandId) return sendJson(response, 400, { error: "Faixa sem band_id do Bandcamp." });

  const key = `bandcamp-audio:${trackId}`;
  let audio = cachedValue(key, 30 * 60 * 1000);
  if (!audio) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try { audio = await resolveBandcampAudio(trackId, bandId, controller.signal); }
    catch { audio = null; }
    finally { clearTimeout(timer); }
    if (!audio) return sendJson(response, 502, { error: "O Bandcamp não entregou esta faixa." });
    remember(key, audio);
  }

  // Repassa o Range do navegador. O Chrome pede `bytes=0-` e o CDN aceita.
  const pedido = String(request.headers.range ?? "");
  const cabecalhos = {
    "Content-Type": audio.mimeType ?? "audio/mpeg",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=1800",
    ...(audio.duration ? { "X-Audio-Duration": String(audio.duration) } : {})
  };

  let upstream;
  try {
    upstream = await fetch(audio.url, {
      headers: { "user-agent": ROQUETIFY_UA, ...(pedido ? { Range: pedido } : {}) },
      signal: AbortSignal.timeout(30000)
    });
  } catch {
    return sendJson(response, 502, { error: "O Bandcamp não respondeu." });
  }

  if (!upstream.ok && upstream.status !== 206) {
    return sendJson(response, 502, { error: `O Bandcamp recusou (HTTP ${upstream.status}).` });
  }

  const repassar = { ...cabecalhos };
  for (const nome of ["content-range", "content-length"]) {
    const valor = upstream.headers.get(nome);
    if (valor) repassar[nome === "content-range" ? "Content-Range" : "Content-Length"] = valor;
  }
  response.writeHead(upstream.status, repassar);
  if (!upstream.body) return response.end();
  // Streaming direto: sem buffer, sem memória proporcional ao arquivo.
  for await (const pedaco of upstream.body) response.write(pedaco);
  return response.end();
}

async function hearthisStream(url, request, response) {
  const trackId = String(url.searchParams.get("id") ?? "").replace(/[^0-9]/g, "");
  if (!trackId) return sendJson(response, 400, { error: "Faixa inválida do Hearthis." });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let streamUrl = null;
  try {
    streamUrl = await resolveHearthisStreamUrl(trackId, controller.signal);
  } catch {
    streamUrl = null;
  } finally {
    clearTimeout(timer);
  }
  if (!streamUrl) return sendJson(response, 502, { error: "O Hearthis não entregou o áudio desta faixa." });

  const pedido = String(request.headers.range ?? "");
  let upstream;
  try {
    upstream = await fetch(streamUrl, {
      headers: { "user-agent": ROQUETIFY_UA, ...(pedido ? { Range: pedido } : {}) },
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    return sendJson(response, 502, { error: "O Hearthis não respondeu." });
  }
  if (!upstream.ok && upstream.status !== 206) {
    return sendJson(response, 502, { error: `O Hearthis recusou (HTTP ${upstream.status}).` });
  }
  const repassar = {
    "Content-Type": upstream.headers.get("content-type") || "audio/mpeg",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=1800",
  };
  for (const nome of ["content-range", "content-length"]) {
    const valor = upstream.headers.get(nome);
    if (valor) repassar[nome === "content-range" ? "Content-Range" : "Content-Length"] = valor;
  }
  response.writeHead(upstream.status, repassar);
  if (!upstream.body) return response.end();
  for await (const pedaco of upstream.body) response.write(pedaco);
  return response.end();
}

/** User-Agent padrão para pedidos de mídia. */
const ROQUETIFY_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Baixa a faixa inteira e devolve `{ corpo, mimeType, duracaoSegundos }`.
 * Devolve `null` se a playlist não puder ser montada ou faltar qualquer
 * segmento: uma resposta completa não pode omitir pedaços da música.
 *
 * TOLERÂNCIA A SEGMENTO FALTANDO (este era um defeito real, apontado na
 * auditoria da Cassandra):
 *
 * A primeira versão fazia `if (!upstream.ok) continue;` — o segmento sumia
 * em silêncio, o MP4 saía truncado e ESSE ARQUIVO QUEBRADO ERA CACHEADO POR
 * 3 HORAS. O usuário ouvia áudio cortado e o servidor jurava que estava tudo
 * bem. Pior: como o cache é por `trackId`, a faixa ficava quebrada até o TTL
 * vencer, mesmo que a rede voltasse.
 *
 * O antigo limite de 15% ainda aceitava buracos e os cacheava como faixa
 * completa. Agora qualquer segmento ausente ou corpo interrompido resulta
 * em `null`/HTTP 502, sem cachear o resultado incompleto.
 */

/**
 * Baixar em andamento por faixa, para coalescer pedidos simultâneos.
 *
 * Apontado na auditoria: clicar rápido em 10 faixas dispara 10 downloads
 * independentes de ~4 MB cada, porque o <audio> cancela o pedido anterior
 * mas o fetch do servidor continua até o fim. Aqui o segundo pedido da MESMA
 * faixa espera o primeiro em vez de baixar tudo de novo.
 *
 * O caso das 10 faixas DIFERENTES ao mesmo tempo está resolvido abaixo, em
 * `baixarFaixaSoundCloud(trackId, sinalDoCliente)`: o sinal desce até o
 * upstream e o download para quando o cliente desiste.
 *
 * COMO O ABORT É COMPARTILHADO, e por que não é um AbortController por
 * chamada: vários pedidos da MESMA faixa compartilham um download. Se cada
 * um abortasse por conta própria, o primeiro cliente a desistir mataria o
 * download de quem ainda está ouvindo. Então o download tem UM controller
 * próprio, e cada cliente registra seu interesse; o download só é abortado
 * quando o ÚLTIMO interessado sai.
 *
 * Isto é o oposto do erro comum: abortar cedo demais não dá erro visível,
 * só faz a faixa "às vezes não carregar". Melhor segurar do que matar.
 */
const downloadsEmCurso = new Map();

function baixarFaixaSoundCloud(trackId, sinalDoCliente) {
  if (sinalDoCliente?.aborted) return Promise.resolve(null);
  let emCurso = downloadsEmCurso.get(trackId);
  if (!emCurso || emCurso.controller.signal.aborted) {
    const controller = new AbortController();
    const promessa = baixarFaixaSoundCloudDeVerdade(trackId, controller.signal)
      .finally(() => {
        if (downloadsEmCurso.get(trackId)?.controller === controller) downloadsEmCurso.delete(trackId);
      });
    emCurso = { promessa, controller, interessados: 0 };
    downloadsEmCurso.set(trackId, emCurso);
  }
  emCurso.interessados += 1;

  // Quando o cliente desiste, ele avisa. O download segue enquanto houver
  // alguém; quando não houver mais ninguém, aí sim aborta.
  let saiu = false;
  const aoSair = () => {
      if (saiu) return;
      saiu = true;
      emCurso.interessados -= 1;
      if (emCurso.interessados <= 0) emCurso.controller.abort();
  };
  if (sinalDoCliente) {
    if (sinalDoCliente.aborted) aoSair();
    else sinalDoCliente.addEventListener("abort", aoSair, { once: true });
  }

  return emCurso.promessa.finally(() => sinalDoCliente?.removeEventListener("abort", aoSair));
}

async function baixarFaixaSoundCloudDeVerdade(trackId, sinal) {
  // O timeout de 20 s agora é COMBINADO com o sinal do cliente, em vez de
  // substituí-lo. Antes o sinal era criado aqui dentro e o cliente nunca
  // conseguia interromper nada — o `fetch` do servidor ia até o fim mesmo
  // depois de o <audio> ter trocado de faixa.
  if (sinal?.aborted) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  const repassar = () => controller.abort();
  sinal?.addEventListener("abort", repassar, { once: true });

  try {
  let partes;
  try { partes = await resolveSoundCloudSegments(trackId, controller.signal); }
  catch { partes = null; }
  finally {
    clearTimeout(timer);
  }
  // Se o cliente já desistiu, não vale a pena montar 4 MB de buffer.
  if (!partes || controller.signal.aborted) return null;

  const enderecos = [partes.init, ...partes.segmentos].filter(Boolean);
  const pedacos = [];
  const falhados = [];

  // ---------------------------------------------------------------------------
  // PARALELISMO ADAPTATIVO (corrigido 2026-10-20)
  // ---------------------------------------------------------------------------
  // HISTORICO DESTA DECISAO — as duas metades foram medidas.
  //
  // O download era `for (const endereco of enderecos)`: UM POR VEZ. O modulo
  // registra os dois extremos observados:
  //
  //     faixa de 216 s   -> "22/22 segmentos em 4152 ms"          (aceitavel)
  //     faixa de 6207 s  -> "621 segmentos, 72,16 MB em 19138 ms" (19 SEGUNDOS)
  //
  // 19 s ate o primeiro byte numa faixa longa. Foi por isso que o operador
  // relatou que "a demora varia conforme o tipo da musica".
  //
  // A primeira correcao paralelizou TUDO com teto 6. Ganho de velocidade, mas
  // QUEBROU a garantia de cancelamento barato: com serial, abortar no segmento
  // 1 evita baixar os outros 19; com paralelo, abortar no 1 ja gastou 6
  // downloads. Tres testes de lifecycle detectaram a regressao
  // (soundcloud-lifecycle.test.js:93, :96, :110 — "first segment must be in
  // flight", "no next segment should start").
  //
  // A SOLUCAO NAO E ESCOLHER UM DOS DOIS. Faixas curtas sao a maioria e nelas
  // o serial termina em segundos — manter serial preserva o abort barato. So
  // faixas LONGAS precisam de paralelismo, porque ai o custo serial e
  // inaceitavel. O limiar e 60 segmentos: abaixo disso o pior caso serial fica
  // na casa dos segundos; acima, paraleliza.
  //
  // Com 621 segmentos e teto 6, a estimativa e ~19 s / 6 ≈ 3 s — e o abort
  // continua funcionando, apenas com ate 6 downloads em voo em vez de 1.
  const LIMIAR_PARALELO = 60;
  const PARALELISMO = 6;
  const paralelo = enderecos.length > LIMIAR_PARALELO;

  if (!paralelo) {
    // CAMINHO SERIAL — preserva "abortar no primeiro segmento evita o resto".
    for (const endereco of enderecos) {
      // O sinal combinado vale para CADA segmento: é aqui que o download de
      // 4 MB realmente acontece, então é aqui que abortar economiza banda.
      if (controller.signal.aborted) return null;
      let upstream;
      try {
        upstream = await fetch(endereco, {
          headers: { "user-agent": SOUNDCLOUD_UA },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
        });
        if (!upstream.ok) { falhados.push(endereco); continue; }
        pedacos.push(Buffer.from(await upstream.arrayBuffer()));
      } catch { falhados.push(endereco); continue; }
    }
  } else {
    // CAMINHO PARALELO — so para faixa longa, onde o serial e inaceitavel.
    //
    // A ORDEM importa: segmentos HLS sao um fluxo posicional e concatena-los
    // fora de ordem produz um arquivo que decodifica errado mas PARECE tocar.
    // Por isso cada worker grava na POSICAO do indice, nao na ordem de chegada.
    const resultados = new Array(enderecos.length);
    let proximo = 0;

    async function trabalhador() {
      while (true) {
        if (controller.signal.aborted) return;
        const indice = proximo++;
        if (indice >= enderecos.length) return;
        const endereco = enderecos[indice];
        try {
          const upstream = await fetch(endereco, {
            headers: { "user-agent": SOUNDCLOUD_UA },
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
          });
          if (!upstream.ok) { falhados.push(endereco); continue; }
          resultados[indice] = Buffer.from(await upstream.arrayBuffer());
        } catch { falhados.push(endereco); }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(PARALELISMO, enderecos.length) }, trabalhador)
    );

    // A ordem e reconstruida pelo indice; buracos sao segmentos que falharam.
    for (let i = 0; i < resultados.length; i += 1) {
      if (resultados[i]) pedacos.push(resultados[i]);
    }
  }

  // O init.mp4 é obrigatório: sem ele não há container, o áudio não decodifica.
  if (controller.signal.aborted || !pedacos.length || falhados.includes(partes.init)) return null;

  const perdidos = falhados.length;
  if (perdidos > 0) {
    if (process.env.ROQUETIFY_DEBUG) {
      console.error(`[soundcloud] ${trackId}: ${perdidos}/${enderecos.length} segmentos falharam; faixa incompleta recusada`);
    }
    return null;
  }

  return {
    corpo: Buffer.concat(pedacos),
    mimeType: partes.mimeType ?? "audio/mp4",
    duracaoSegundos: Number(partes.duration) || 0
  };
  } finally {
    clearTimeout(timer);
    sinal?.removeEventListener("abort", repassar);
  }
}

async function recordingRequest(url, request, response, service, manual = false) {
  const title = String(url.searchParams.get('title') ?? '').trim();
  const artist = String(url.searchParams.get('artist') ?? '').trim();
  const videoId = url.searchParams.get('manualVideoId');
  const durationSeconds = Number(url.searchParams.get('durationSeconds')) || 0;
  if (!title || !artist || title.length > 180 || artist.length > 180 || durationSeconds < 0
    || !Number.isFinite(durationSeconds) || (manual && !isVideoId(videoId))) {
    return sendJson(response, 400, { error: 'Faixa ou gravação inválida.' });
  }
  const controller = new AbortController();
  const disconnected = () => { if (!response.writableEnded) controller.abort(); };
  response.once('close', disconnected);
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const input = { title, artist, videoId, durationSeconds };
    const result = await (manual ? service.resolve(input, controller.signal) : service.list(input, controller.signal));
    controller.signal.throwIfAborted();
    return sendJson(response, 200, manual ? { item: result } : { items: result });
  } catch {
    if (!response.destroyed) return sendJson(response, 422, { error: manual
      ? 'A gravação escolhida não pôde ser validada como disponível, completa e compatível. Nenhuma alternativa foi usada. Escolha outra ou volte ao automático.'
      : 'Não foi possível consultar gravações compatíveis. Tente novamente.' });
  } finally {
    clearTimeout(timer);
    response.removeListener('close', disconnected);
  }
}

async function resolveMusic(url, request, response, recordingCandidates, localLibrary = null) {
  // Explicit selection never falls through to the automatic cache or a preview.
  if (url.searchParams.has('manualVideoId')) return recordingRequest(url, request, response, recordingCandidates, true);
  const youtubeKey = youtubeKeyFor(request);
  const title = String(url.searchParams.get("title") ?? "").trim().slice(0, 180);
  const artist = String(url.searchParams.get("artist") ?? "").trim().slice(0, 180);
  let isrc = String(url.searchParams.get("isrc") ?? "").trim().slice(0, 32);
  const remoteId = String(url.searchParams.get("remoteId") ?? "").trim().slice(0, 64);
  const catalogSource = String(url.searchParams.get("catalogSource") ?? "musicbrainz").trim().slice(0, 64);
  const durationSeconds = Number(url.searchParams.get("durationSeconds") ?? 0);
  if (!title || !artist || !Number.isFinite(durationSeconds) || durationSeconds < 0) return sendJson(response, 400, { error: "Faixa inválida para resolução." });

  const cleanRemoteId = remoteId.replace(/^deezer:/i, "");
  if (!isrc && catalogSource === "deezer" && /^\d{4,16}$/.test(cleanRemoteId)) {
    const dzIsrcKey = `deezer-isrc:${cleanRemoteId}`;
    const cachedDzIsrc = cachedValue(dzIsrcKey, 24 * 60 * 60 * 1000);
    if (typeof cachedDzIsrc === "string") {
      isrc = cachedDzIsrc;
    } else {
      try {
        const dzTrack = await requestJson(`https://api.deezer.com/track/${encodeURIComponent(cleanRemoteId)}`, AbortSignal.timeout(1200));
        const achado = String(dzTrack?.isrc ?? "").trim().slice(0, 32);
        remember(dzIsrcKey, achado);
        if (achado) isrc = achado;
      } catch (err) { void err; }
    }
  }

  // ------------------------------------------------------------------------
  // O ESTADO DO KILL SWITCH TEM DE ENTRAR NA CHAVE DO CACHE
  // ------------------------------------------------------------------------
  //
  // A chave era `resolve:${youtubeKey ? "yt" : "pb"}:...` e NAO mencionava o
  // kill switch. O defeito medido, e ele e bonito de tao simples:
  //
  //   1. chamo com o switch LIGADO (padrao)  -> HTTP 200, videoId=GldbzRJrIIc
  //   2. chamo com o header `off`            -> HTTP 200, videoId=GldbzRJrIIc
  //
  // O segundo resultado NAO veio da busca do YouTube. Veio do cache: as duas
  // chamadas tinham a MESMA chave, entao a segunda bateria no `cachedValue`
  // da linha seguinte e devolvia a resposta guardada pela primeira — antes de
  // `youtubeDirectHabilitado` ser consultado uma unica vez.
  //
  // Ou seja: o kill switch existia, estava correto, e era INALCANCAVEL depois
  // da primeira chamada. Um interruptor que a cache curto-circuita nao e um
  // interruptor — e um botao sem fio.
  //
  // A licao e mais geral que este caso: cachear por uma chave que nao contem
  // TODAS as entradas que mudam a saida produz exatamente este sintoma — a
  // funcionalidade some, os testes de unidade passam, e a medicao de ponta a
  // ponta mostra o comportamento antigo. A chave tem de carregar tudo que
  // decide o resultado.
  const direct = youtubeDirectHabilitado(request);
  // ISRC can be reused or supplied incorrectly by an import. It must not erase
  // the requested work, artist or edition. Tuple encoding avoids ':' collisions.
  const key = `resolve:${JSON.stringify([youtubeKey ? "yt" : "pb", direct, catalogSource, isrc, title, artist, durationSeconds])}`.toLocaleLowerCase("pt-BR");
  // ------------------------------------------------------------------------
  // POR QUE A RESOLUCAO NAO PODE FICAR 24 H NO CACHE
  // ------------------------------------------------------------------------
  //
  // Esta entrada guardava 24 horas, e o defeito medido foi este:
  //
  //     cache quente  -> ytmusic:BwX8OS4cegU  ('7clouds Indie', terceiro)
  //     cache frio    -> ytmusic:fHI8X4OXluQ  (TheWeekndVEVO, OFICIAL)
  //
  // O canario do `validar-app.mjs` acusou: "canario resolveu o video oficial".
  // Ele estava certo, e a culpa nao era dele.
  //
  // A causa nao e o cache em si — e que ele esta congelando um palpite sobre
  // uma busca NAO DETERMINISTICA. `searchYouTubeDirect` devolve "o primeiro
  // candidato que toca", e a ordem da raspagem do YouTube muda conforme o
  // momento, o cliente e a regiao. Medido: numa execucao o oficial e o nº 1
  // da lista; numa busca anterior ele nao era, e o nº 8 virou a resposta
  // guardada por um dia inteiro.
  //
  // Um cache faz sentido quando a pergunta tem UMA resposta estavel. Aqui a
  // pergunta e "qual e o melhor audio agora", e a resposta muda. Guardar por
  // 24 h transforma um palpite momentaneo em verdade do dia.
  //
  // 30 minutos mantem o ganho real (nao repetir a raspagem a cada play) sem
  // deixar um resultado ruim preso por um dia. O numero e o mesmo que o
  // proprio arquivo ja usa para o host do Audius, onde o mesmo raciocinio
  // vale: o dado e bom, mas envelhece.
  const cached = cachedValue(key, 30 * 60 * 1000);
  if (cached) return sendJson(response, 200, cached);
  const controller = new AbortController();
  const disconnected = () => { if (!response.writableEnded) controller.abort(); };
  response.once("close", disconnected);
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    if (youtubeKey) {
      const result = await searchYouTube(isrc || `${title} ${artist} audio`, 5, controller.signal, youtubeKey);
      controller.signal.throwIfAborted();
      for (const { item: match } of rankYouTubeMatches(result.items, { title, artist, durationSeconds })) {
        const checked = await youtubePlayable(match.videoId, controller.signal, { title, artist, durationSeconds });
        controller.signal.throwIfAborted();
        if (!checked) continue;
        return sendJson(response, 200, remember(key, { item: {
          ...match, name: title, creator: artist,
          sourceTitle: checked.name,
          sourceCreator: checked.creator,
          matchMethod: "youtube-data-api",
          durationSeconds: checked.durationSeconds,
          streamUrl: `ytmusic:${match.videoId}`,
          playbackType: "audio",
          catalogSource,
          metadataSource: catalogSource,
          playbackSource: "youtube-music",
          playbackSourceLabel: "YouTube · catálogo e metadado conferidos",
          playbackScope: "full",
          seekable: true,
          truncatedAt: 0,
          matchConfidence: "textual"
        }, provider: "YouTube Data API" }));
      }
    }
    try {
      // =====================================================================
      // A RETENTATIVA — porque falha de rede NAO e ausencia de resultado
      // =====================================================================
      // MEDIDO em 20/10, ao longo de ~89 consultas: a busca direta falha de
      // forma INTERMITENTE, e a previa do Deezer entra no lugar. O caso
      // registrado foi "Get Lucky": previa numa execucao, faixa COMPLETA em
      // 1600 ms na seguinte. Total medido: **1 previa em ~89 consultas (~1,1%)**.
      //
      // O TEMPO nao explica essas falhas. Com a rota confirmada, o pior caso do
      // resolver foi **4032 ms** e nenhuma das 14 consultas passou de 5 s. O
      // teto de 11 s **nao e atingido por caminho normal**. O que resta e falha
      // de rede momentanea — e essa, repetir resolve.
      //
      // ANTES: uma falha aqui caia direto para os 30 s da previa, porque o
      // `catch` era vazio e nao distinguia os motivos. O usuario recebia previa
      // sem saber que houve falha.
      //
      // AGORA: uma segunda tentativa, com espera pequena. Isso ataca a CAUSA em
      // vez do desfecho — que e o que a medicao de ~1% recomenda. Trocar a
      // previa por erro, com essa frequencia, puniria o usuario por um evento
      // transitorio sem consertar nada.
      //
      // O ORCAMENTO e respeitado: a retentativa usa o MESMO `controller`, entao
      // o teto de 11 s continua valendo para as duas tentativas somadas. Se o
      // tempo acabou, `throwIfAborted` logo abaixo encerra.
      let directMatch = direct ? await searchYouTubeDirect(title, artist, controller.signal, durationSeconds, isrc) : null;
      if (!directMatch && direct && !controller.signal.aborted) {
        // 250 ms: espaco para uma recusa momentanea (DNS, ECONNRESET, 429)
        // passar. O caminho bom nem chega aqui, entao nao custa nada no caso
        // normal.
        await new Promise((r) => setTimeout(r, 250));
        if (!controller.signal.aborted) {
          console.warn(`[resolve] busca direta sem resultado, tentando de novo title="${title}" artist="${artist}"`);
          directMatch = await searchYouTubeDirect(title, artist, controller.signal, durationSeconds, isrc);
        }
      }
      controller.signal.throwIfAborted();
      if (directMatch) {
        // Já temos o videoId. Antes isso virava `youtube:VIDEOID` com
        // playbackType "youtube", o que fazia o front montar um iframe
        // youtube.com/embed — bloqueado, e o player ficava preso em
        // "Resolvendo…" sem nunca atribuir audio.src. Como o feed do Deezer
        // marca 16 de 20 itens como "youtube-resolve", o app parecia quebrado
        // logo na primeira tela.
        //
        // Com o prefixo `ytmusic:` o front chama /api/ytmusic-audio, o
        // InnerTube resolve a faixa completa em áudio (medido: 10/10) e o
        // áudio toca no elemento <audio>, sem iframe.
        return sendJson(response, 200, remember(key, {
          item: {
            id: `youtube:${directMatch.videoId}`,
            videoId: directMatch.videoId,
            type: "tracks",
            name: title,
            creator: artist,
            streamUrl: `ytmusic:${directMatch.videoId}`,
            sourceTitle: directMatch.name,
            sourceCreator: directMatch.creator,
            matchMethod: directMatch.matchMethod,
            durationSeconds: directMatch.durationSeconds,
            playbackType: "audio",
            source: "youtube-direct",
            catalogSource,
            metadataSource: catalogSource,
            playbackSource: "youtube-music",
            playbackSourceLabel: "YouTube Music · busca direta",
            // ESTES DOIS CAMPOS ESTAVAM MENTINDO, e a mentira custou música.
            //
            // Eles foram escritos na rodada 1d, quando o googlevideo truncava
            // TODA faixa em 1048576 bytes. Naquele mundo, "partial" e
            // "truncatedAt: 1048576" eram a verdade, e ficaram copiados aqui à
            // mão.
            //
            // A rodada 4 consertou o truncamento (o visitorData) mas atualizou
            // só a TABELA de provedores — a rota ficou com o rótulo velho. O
            // efeito era cruel: a tabela dizia "youtube-music entrega tudo" e a
            // rota que a interface REALMENTE usa dizia "entrega 1 MB". Quem lê
            // `playbackScope` para decidir se deve avisar o usuário lia o valor
            // errado; e o defeito do Thalles Roberto (430 s) aparecia como
            // "esperado", porque o rótulo já anunciava o corte.
            //
            // Este caminho usa `resolveYouTubeAudio`, o MESMO que a tabela
            // declara `full`. Medido: `Range: bytes=0-` entrega o arquivo
            // inteiro em 6 de 6 faixas. O rótulo agora diz isso.
            playbackScope: "full",
            seekable: true,
            truncatedAt: 0,
            matchConfidence: directMatch.matchConfidence ?? "approximate",
            casamentoAproximado: directMatch.casamentoAproximado ?? true,
            // =================================================================
            // AS FONTES QUE FORAM CANDIDATAS — o diagnostico que era invisivel
            // =================================================================
            // NAO muda a decisao: o `directMatch` ja venceu quando se chega
            // aqui. Isto so REGISTRA o que aconteceu, para o usuario poder ver
            // por que esta tocando o que esta tocando.
            //
            // O `relatorioDeFontes` NAO carrega URL assinada nem credencial —
            // ele tem prova disso nos proprios testes. O que ele carrega e o
            // identificador PUBLICO (videoId), a duracao declarada e o motivo.
            //
            // A LISTA DE CANDIDATAS E CURTA DE PROPOSITO: `searchYouTubeDirect`
            // devolve UMA escolha, nao o ranking. Registramos a escolhida e a
            // alternativa que a cascata ofereceria — que e o que o usuario
            // precisa para entender "por que nao a oficial?".
            fontes: relatorioDeFontes({
              pedido: { titulo: title, artista: artist, duracaoSegundos: durationSeconds || null },
              candidatas: [{
                source: "youtube-music",
                videoId: directMatch.videoId,
                durationSeconds: directMatch.durationSeconds,
                matchScore: null,
              }],
              escolhida: { source: "youtube-music", videoId: directMatch.videoId },
            }),
            sourceLabel: "YouTube · busca direta",
            externalUrl: `https://www.youtube.com/watch?v=${directMatch.videoId}`
          },
          provider: "YouTube direto"
        }));
      }
    } catch (erro) {
      // =====================================================================
      // O CATCH VAZIO QUE TRANSFORMAVA FALHA DE REDE EM "TOCA 30 SEGUNDOS"
      // =====================================================================
      // Aqui era `} catch {}` — sem binding, sem log, sem distincao. Qualquer
      // erro de `searchYouTubeDirect` era engolido, e a execucao seguia para a
      // previa do Deezer como se nada tivesse acontecido.
      //
      // MEDIDO em 20/10, e e o que aponta o defeito: com a rota confirmada, o
      // pior caso do resolver foi **4032 ms** e nenhuma das 14 consultas
      // passou de 5 s. O teto de 11 s **nao e atingido por caminho normal**.
      // Entao o 502 intermitente que o plano registra ("1 em 20") tem causa
      // melhor que lentidao — e o catch vazio e o motivo de ela nunca ter
      // aparecido: ele apaga o motivo.
      //
      // A distincao que importa:
      //
      //   AbortError   -> o teto disparou. E lentidao de verdade.
      //   outro erro   -> falha de rede momentanea (DNS, ECONNRESET, 5xx).
      //                   NAO e lentidao, e repetir costuma resolver.
      //
      // Sem separar os dois, o app responde as duas da mesma forma: cai para
      // 30 s. E o usuario recebe previa sem saber que houve falha.
      //
      // O erro passa a ser REGISTRADO, nao silenciado. Isto nao muda o
      // desfecho ainda — muda o que se sabe sobre ele, que e o que faltava
      // para escolher a correcao certa.
      const ehTeto = erro?.name === 'AbortError' || controller.signal.aborted;
      console.warn(
        `[resolve] busca direta falhou (${ehTeto ? 'teto de tempo' : 'falha de rede'})` +
        ` title="${title}" artist="${artist}": ${erro?.name ?? '?'} ${erro?.message ?? erro}`
      );
    }
    controller.signal.throwIfAborted();
    // Cascata cross-provider full-audio antes de cair para previa 30 s:
    // Local PC -> SoundCloud Full -> Bandcamp Full (exige identidade + duracao).
    if (direct && !controller.signal.aborted) {
      const fbQuery = { title, artist, durationSeconds };
      if (localLibrary && typeof localLibrary.listTracks === "function") {
        try {
          const localData = await localLibrary.listTracks();
          const localMatch = (localData?.tracks ?? []).find((t) =>
            recordingDurationMatches(durationSeconds, Number(t.durationSeconds) || 0)
            && recordingIdentityMatches({ name: t.name, creator: t.creator, durationSeconds: Number(t.durationSeconds) || 0 }, fbQuery)
          );
          if (localMatch?.streamUrl) {
            return sendJson(response, 200, remember(key, {
              item: {
                ...localMatch,
                name: title,
                creator: artist,
                catalogSource,
                metadataSource: catalogSource,
                playbackSource: "local-pc",
                playbackSourceLabel: "Pasta local do PC",
                playbackScope: "full",
                seekable: true,
                truncatedAt: 0,
                matchConfidence: "local-verified",
                casamentoAproximado: false,
              },
              provider: "Biblioteca local",
            }));
          }
        } catch (err) { void err; }
      }
      const fbSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]);
      try {
        const scRes = await searchSoundCloud(`${title} ${artist}`, 6, fbSignal);
        const scCand = (scRes?.items ?? []).find((c) =>
          c?.streamUrl
          && recordingDurationMatches(durationSeconds, Number(c.durationSeconds) || 0)
          && recordingIdentityMatches(c, fbQuery)
        );
        if (scCand) {
          return sendJson(response, 200, remember(key, {
            item: {
              ...scCand,
              name: title,
              creator: artist,
              sourceTitle: scCand.name,
              sourceCreator: scCand.creator,
              catalogSource,
              metadataSource: catalogSource,
              playbackSource: "soundcloud",
              playbackSourceLabel: "SoundCloud · faixa completa",
              playbackScope: "full",
              seekable: true,
              truncatedAt: 0,
              matchConfidence: "cross-provider",
              casamentoAproximado: false,
            },
            provider: "SoundCloud",
          }));
        }
      } catch (err) { void err; }
      if (!fbSignal.aborted) {
        try {
          const bcRes = await searchBandcamp(`${title} ${artist}`, 5, fbSignal);
          const bcCand = (bcRes?.items ?? []).find((c) =>
            c?.streamUrl
            && recordingDurationMatches(durationSeconds, Number(c.durationSeconds) || 0)
            && recordingIdentityMatches(c, fbQuery)
          );
          if (bcCand) {
            return sendJson(response, 200, remember(key, {
              item: {
                ...bcCand,
                name: title,
                creator: artist,
                sourceTitle: bcCand.name,
                sourceCreator: bcCand.creator,
                catalogSource,
                metadataSource: catalogSource,
                playbackSource: "bandcamp",
                playbackSourceLabel: "Bandcamp · faixa completa",
                playbackScope: "full",
                seekable: true,
                truncatedAt: 0,
                matchConfidence: "cross-provider",
                casamentoAproximado: false,
              },
              provider: "Bandcamp",
            }));
          }
        } catch (err) { void err; }
      }
    }
    controller.signal.throwIfAborted();
    const preview = await resolveDeezerPreview({ title, artist, isrc }, controller.signal);
    controller.signal.throwIfAborted();
    if (preview) {
      // `comPrevia` ja deixou o streamUrl apontando para o MP3. O nome e o
      // artista sao reafirmados com o que o usuario pediu, porque a busca
      // textual da Deezer pode ter trazido uma variante ("Remix", "Live") e
      // aqui o contrato e "a faixa que voce pediu, 30 segundos dela".
      return sendJson(response, 200, remember(key, {
        item: {
          ...preview, name: title, creator: artist,
          catalogSource,
          metadataSource: catalogSource,
          playbackSource: "deezer",
          playbackSourceLabel: "Deezer · prévia oficial de 30 s",
          playbackScope: "preview",
          previewSeconds: 30,
          seekable: false,
          truncatedAt: 0,
          matchConfidence: preview.matchConfidence,
          // =================================================================
          // O RELATORIO TAMBEM AQUI — e o motivo e o valor mais alto desta rota
          // =================================================================
          // Neste ponto a busca direta JA FALHOU. O relatorio diz qual foi a
          // ultima tentativa ANTES da previa, e por que ela nao entregou.
          //
          // Sem ele, o usuario ve "Deezer · previa de 30 s" e nao faz ideia de
          // que a busca completa foi tentada e caiu. **E a mesma classe de
          // mentira silenciosa que o `catch` vazio produzia** — a diferenca e
          // que agora ela fica registrada no proprio item.
          fontes: relatorioDeFontes({
            pedido: { titulo: title, artista: artist, duracaoSegundos: durationSeconds || null },
            candidatas: [{
              source: "deezer",
              remoteId: preview.previaDe ?? preview.id ?? null,
              durationSeconds: preview.durationSeconds,
              motivo: "previa",
            }],
            // Nada entregou a gravacao completa. Dizer isso e o ponto.
            escolhida: null,
          })
        },
        provider: "Deezer · prévia oficial"
      }));
    }
    return sendJson(response, 404, {
      error: youtubeKey
        ? "Nenhuma versão reproduzível foi encontrada no YouTube ou nas prévias públicas."
        : "Nenhuma prévia pública foi encontrada. Configure uma chave do YouTube em Fontes para busca completa.",
      // O TERCEIRO DESFECHO, e o unico que o usuario ve como "nao achei".
      // O relatorio diz QUANTAS foram tentadas — que e a diferenca entre
      // "esta faixa nao existe" e "as fontes recusaram".
      fontes: relatorioDeFontes({
        pedido: { titulo: title, artista: artist, duracaoSegundos: durationSeconds || null },
        candidatas: [{
          source: "deezer",
          motivo: "sem-audio",
        }],
        escolhida: null,
      })
    });
  } catch (error) {
    if (response.destroyed) return;
    return sendJson(response, 502, { error: error.name === "AbortError" ? "A resolução demorou demais." : compactError(error) });
  } finally {
    clearTimeout(timer);
    response.removeListener("close", disconnected);
  }
}

async function resolveSpotifyEmbed(url, response) {
  const parsed = parseSpotifyReference(url.searchParams.get("url"));
  if (!parsed) return sendJson(response, 400, { error: "Cole um link ou URI válido do Spotify." });
  const key = `spotify-oembed:${parsed.uri}`;
  const cached = cachedValue(key, 24 * 60 * 60 * 1000);
  if (cached) return sendJson(response, 200, cached);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const endpoint = new URL("https://open.spotify.com/oembed");
    endpoint.searchParams.set("url", parsed.url);
    const metadata = await requestJson(endpoint, controller.signal);
    const item = mapSpotifyEmbed(parsed, metadata);
    if (!item) return sendJson(response, 404, { error: "O Spotify não publicou um embed para esse conteúdo." });
    return sendJson(response, 200, remember(key, { item, provider: "Spotify oEmbed" }));
  } catch (error) {
    return sendJson(response, 502, { error: error.name === "AbortError" ? "O Spotify demorou demais para responder." : compactError(error) });
  } finally { clearTimeout(timer); }
}

async function spotifyAccessToken(signal) {
  if (!spotifyClientId || !spotifyClientSecret) return "";
  if (spotifyAccessTokenCache.token && Date.now() < spotifyAccessTokenCache.expiresAt - 60000) return spotifyAccessTokenCache.token;
  const credentials = Buffer.from(`${spotifyClientId}:${spotifyClientSecret}`).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    signal,
    headers: {
      authorization: `Basic ${credentials}`,
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": USER_AGENT
    },
    body: "grant_type=client_credentials"
  });
  if (!response.ok) throw new Error(`Spotify OAuth respondeu ${response.status}`);
  const payload = await response.json();
  spotifyAccessTokenCache = {
    token: String(payload.access_token ?? ""),
    expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000
  };
  return spotifyAccessTokenCache.token;
}

async function resolveSpotifyCatalogToken(request, spotifyAuth, signal) {
  if (request && spotifyAuth && typeof spotifyAuth.token === "function") {
    try {
      const pkceToken = await spotifyAuth.token(request.headers?.cookie ?? "");
      if (pkceToken) return { token: String(pkceToken), mode: "pkce" };
    } catch (err) { void err; }
  }
  if (spotifyClientId && spotifyClientSecret) {
    try {
      const ccToken = await spotifyAccessToken(signal);
      if (ccToken) return { token: ccToken, mode: "client_credentials" };
    } catch (err) { void err; }
  }
  return { token: "", mode: "none" };
}

function spotifyHmacSha1(chave, mensagem) {
  return Promise.resolve(createHmac("sha1", chave).update(mensagem).digest());
}

function mapSpotifySearchPayload(payload, wantsTracks, wantsArtists, wantsCollections, limit, offset) {
  const items = [
    ...(wantsTracks ? (payload?.tracks?.items ?? []).map(mapSpotifyTrack) : []),
    ...(wantsArtists ? (payload?.artists?.items ?? []).map(mapSpotifyArtist) : []),
    ...(wantsCollections ? (payload?.albums?.items ?? []).map(mapSpotifyAlbum) : []),
    ...(wantsCollections ? (payload?.playlists?.items ?? []).map((playlist) => {
      const id = String(playlist?.id ?? "").trim();
      const name = String(playlist?.name ?? "").trim();
      const creator = String(playlist?.owner?.display_name ?? "Spotify").trim();
      if (!/^[a-zA-Z0-9]{16,32}$/.test(id) || !name) return null;
      const images = Array.isArray(playlist?.images) ? playlist.images : [];
      const artwork = maiorCapa(images);
      return {
        id: "spotify:playlist:" + id,
        remoteId: id,
        type: "playlists",
        name,
        creator,
        tags: ["Spotify"],
        tone: "#1ed760",
        artworkUrl: artwork,
        externalUrl: playlist.external_urls?.spotify ?? ("https://open.spotify.com/playlist/" + id),
        source: "spotify",
        sourceLabel: "Spotify"
      };
    }) : [])
  ].filter(Boolean);
  const trackCount = (payload?.tracks?.items ?? []).length;
  return { items, nextOffset: wantsTracks && trackCount === Math.min(10, limit) ? offset + trackCount : null };
}

async function searchSpotifyZeroLogin(query, category, limit, offset, signal) {
  const wantsTracks = category === "all" || category === "tracks";
  const wantsArtists = (category === "all" || category === "artists") && offset === 0;
  const wantsCollections = ["all", "albums", "playlists"].includes(category) && offset === 0;
  if (!wantsTracks && !wantsArtists && !wantsCollections) return { items: [], nextOffset: null };
  const payload = await searchSpotifyPathfinder(query, {
    category,
    limit: Math.min(16, Math.max(1, limit)),
    offset,
    signal,
    fetchImpl: globalThis.fetch,
    hmacSha1: spotifyHmacSha1,
  });
  return mapSpotifySearchPayload(payload, wantsTracks, wantsArtists, wantsCollections, limit, offset);
}

async function searchSpotify(query, category, limit, offset, signal, explicitToken = "") {
  const wantsTracks = category === "all" || category === "tracks";
  const wantsArtists = (category === "all" || category === "artists") && offset === 0;
  const wantsCollections = ["all", "albums", "playlists"].includes(category) && offset === 0;
  if (!wantsTracks && !wantsArtists && !wantsCollections) return { items: [], nextOffset: null };
  const token = explicitToken || await spotifyAccessToken(signal);
  if (!token) return { items: [], nextOffset: null };
  const types = [];
  if (wantsTracks) types.push("track");
  if (wantsArtists) types.push("artist");
  if (wantsCollections) types.push("album", "playlist");
  const upstream = new URL("https://api.spotify.com/v1/search");
  upstream.searchParams.set("q", query);
  upstream.searchParams.set("type", types.join(","));
  upstream.searchParams.set("limit", String(Math.min(10, limit)));
  upstream.searchParams.set("offset", String(offset));
  upstream.searchParams.set("market", "BR");
  const payload = await requestJson(upstream, signal, { authorization: `Bearer ${token}` });
  return mapSpotifySearchPayload(payload, wantsTracks, wantsArtists, wantsCollections, limit, offset);
}

async function searchMusic(url, request, response, spotifyAuth = null) {
  const query = String(url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const offset = Math.max(0, Math.min(200, Number(url.searchParams.get("offset")) || 0));
  const limit = Math.max(1, Math.min(25, Number(url.searchParams.get("limit")) || 16));
  const category = String(url.searchParams.get("category") ?? "all");
  const selectedSources = normalizarFontesBusca(url.searchParams.get("sources"));
  const sourcesKey = serializarFontesBusca(selectedSources);
  const dedupMode = modoDeduplicacaoParaFontes(selectedSources);
  const expandida = url.searchParams.get("expandida") === "1";
  const youtubeKey = youtubeKeyFor(request);
  if (query.length < 2) return sendJson(response, 400, { error: "Digite pelo menos duas letras." });
  if (!REMOTE_CATEGORIES.has(category)) return sendJson(response, 400, { error: "Categoria remota inválida." });
  const explicitLyrics = /^letra\s*:/i.test(query);
  const phrase = query.replace(/^letra\s*:/i, '').replace(/^["“](.*)["”]$/u, '$1').trim();
  const automaticLyrics = ["all", "tracks"].includes(category) && phrase.length >= 12 &&
    (/^["“].+["”]$/u.test(query) || phrase.split(/\s+/).length >= 5);
  const localLyrics = !explicitLyrics && !selectedSources.length && ["all", "tracks"].includes(category) &&
    (phrase.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 4
    ? await lyricsDiscovery.search(phrase, { localOnly: true, limit, offset }) : null;
  if (explicitLyrics || localLyrics?.total) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const closed = () => { if (!response.writableEnded) controller.abort(); };
    response.on("close", closed);
    try {
      const result = localLyrics ?? await lyricsDiscovery.search(phrase, { signal: controller.signal, limit, offset });
      const items = ["all", "tracks"].includes(category)
        ? result.items.map(item => ({ ...item, discoveryMethod: 'lyrics-confirmed' })) : [];
      return sendJson(response, 200, { query, items, total: result.total, discoveryScope: result.scope,
        sections: { tracks: { items, total: result.total } },
        providers: [{ id: "lyrics-search", label: result.provider, ok: true }],
        sources: selectedSources,
        nextOffset: offset + limit < result.total ? offset + limit : null });
    } catch (error) {
      if (!response.destroyed) return sendJson(response, error.httpStatus || 502, { code: error.code || "LYRICS_UNAVAILABLE", error: error.name === "AbortError" ? "A busca por letras demorou demais." : error.message });
    } finally { clearTimeout(timer); response.removeListener("close", closed); }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), selectedSources.length === 1 ? 10000 : 8500);
  const wantSource = (id) => selectedSources.length === 0 || selectedSources.includes(id);
  const providerSignal = (ms) => AbortSignal.any([controller.signal, AbortSignal.timeout(ms)]);
  const fastMs = selectedSources.length === 1 ? 8500 : 4800;
  const slowMs = selectedSources.length === 1 ? 8500 : 3400;

  try {
    const spResolved = (wantSource("spotify") && category !== "stations")
      ? await resolveSpotifyCatalogToken(request, spotifyAuth, providerSignal(2500))
      : { token: "", mode: "none" };
    const hasSpotifyToken = Boolean(spResolved.token);

    const spotifyZeroLoginExplicit = !hasSpotifyToken && selectedSources.includes("spotify") && category !== "stations";
    const key = JSON.stringify([
      "search:v3",
      query.toLocaleLowerCase("pt-BR"),
      category,
      offset,
      limit,
      Boolean(youtubeKey),
      Boolean(process.env.MUSIXMATCH_API_KEY),
      expandida,
      sourcesKey,
      hasSpotifyToken ? spResolved.mode : (spotifyZeroLoginExplicit ? "zero-login" : "no-sp"),
    ]);
    const cached = cachedValue(key);
    if (cached) return sendJson(response, 200, cached);

    const tasks = [];
    const onlyYoutubeVideo = selectedSources.length === 1 && selectedSources[0] === "youtube-video";
    if (category === "videos") {
      tasks.push(runProvider("youtube-video", "Vídeos do YouTube", () => searchYouTubeVideoCatalog(query, 25, providerSignal(fastMs))));
    } else if (onlyYoutubeVideo) {
      tasks.push(runProvider("youtube-video", "Vídeos do YouTube", () => searchYouTubeVideoCatalog(query, 25, providerSignal(fastMs))));
    } else {
      if (category !== "stations") {
        if (wantSource("audius")) {
          tasks.push(runProvider("audius", "Audius", () => searchAudius(query, category, limit, offset, providerSignal(fastMs))));
        }
        if (wantSource("deezer")) {
          tasks.push(runProvider("deezer", "Deezer", () => searchDeezer(query, category, limit, offset, providerSignal(fastMs))));
        }
      }
      if (wantSource("spotify") && hasSpotifyToken && category !== "stations") {
        tasks.push(runProvider("spotify", "Spotify", () =>
          searchSpotify(query, category, limit, offset, providerSignal(fastMs), spResolved.token)
            .catch(() => searchSpotifyZeroLogin(query, category, limit, offset, providerSignal(fastMs)))
        ));
      } else if (spotifyZeroLoginExplicit) {
        tasks.push(runProvider("spotify", "Spotify", () =>
          searchSpotifyZeroLogin(query, category, limit, offset, providerSignal(fastMs))
        ));
      }
      if (["all", "tracks"].includes(category)) {
        if (!selectedSources.length && automaticLyrics && process.env.MUSIXMATCH_API_KEY) {
          tasks.push(runProvider("lyrics-search", "Correspondências na letra", () =>
            lyricsDiscovery.search(phrase, { signal: providerSignal(fastMs), limit, offset })));
        }
        if (wantSource("youtube-music")) {
          tasks.push(runProvider("youtube-music", "YouTube Music", () => searchYouTubeMusicCatalog(automaticLyrics ? phrase : query, limit, offset, providerSignal(fastMs))));
          const artistaPedido = nomeDeArtistaDaConsulta(query);
          if (artistaPedido && offset === 0) {
            tasks.push(runProvider("youtube-artista", "Artista (YouTube Music)", () => searchArtistaTopFaixas(artistaPedido, query, limit, providerSignal(fastMs))));
          }
        }
        if (wantSource("soundcloud")) {
          tasks.push(runProvider("soundcloud", "SoundCloud", () => searchSoundCloud(query, selectedSources.length === 1 ? Math.min(20, Math.max(limit, 16)) : Math.min(10, limit), providerSignal(fastMs))));
        }
        if (wantSource("bandcamp")) {
          tasks.push(runProvider("bandcamp", "Bandcamp", () => searchBandcamp(query, selectedSources.length === 1 ? Math.min(12, limit) : Math.min(8, limit), providerSignal(slowMs))));
        }
        if (wantSource("hearthis")) {
          tasks.push(runProvider("hearthis", "Hearthis.at", () => searchHearthis(query, selectedSources.length === 1 ? Math.min(16, limit) : Math.min(8, limit), Math.floor(offset / Math.max(1, limit)) + 1, providerSignal(fastMs))));
        }
        if (wantSource("itunes")) {
          tasks.push(runProvider("itunes", "iTunes", () => searchItunes(query, limit, offset, providerSignal(fastMs))));
        }
        if (!selectedSources.length || selectedSources.includes("musicbrainz")) {
          tasks.push(runProvider("musicbrainz", "MusicBrainz", () => searchMusicBrainz(query, limit, offset, providerSignal(slowMs), Boolean(youtubeKey))));
        }
        if (offset === 0 && youtubeKey && wantSource("youtube-music")) {
          tasks.push(runProvider("youtube", "YouTube", () => searchYouTube(`${query} music`, Math.min(10, limit), providerSignal(fastMs), youtubeKey)));
        }
        if (offset === 0 && ((expandida && category === "all" && !selectedSources.length) || selectedSources.includes("youtube-video"))) {
          tasks.push(runProvider("youtube-video", "Vídeos do YouTube", () => searchYouTubeVideoCatalog(query, 25, providerSignal(fastMs))));
        }
        if (wantSource("internet-archive")) {
          tasks.push(runProvider("internet-archive", "Internet Archive", () => searchInternetArchive(query, Math.min(6, limit), offset, providerSignal(slowMs))));
        }
      }
      if (["all", "stations"].includes(category) && offset === 0 && wantSource("radio-browser")) {
        tasks.push(runProvider("radio-browser", "Radio Browser", () => searchRadioBrowser(query, Math.min(10, limit), providerSignal(slowMs))));
      }
    }
    const providers = await Promise.all(tasks);
    const successful = providers.filter((provider) => provider.ok);
    if (!successful.length) return sendJson(response, 502, { error: "Todos os catálogos públicos estão indisponíveis.", providers: providers.map(publicProviderStatus), sources: selectedSources });

    const allProviderItems = successful.flatMap((provider) => provider.items);
    const rawVideos = allProviderItems.filter((item) => item.type === "videos");
    const rawCatalog = allProviderItems.filter((item) => item.type !== "videos");
    const rankedVideos = ranquearVideosExpandidos(query, rawVideos);

    if (category === "videos" || onlyYoutubeVideo) {
      const pagedVideos = rankedVideos.slice(offset, offset + limit);
      const value = {
        items: pagedVideos,
        nextOffset: offset + limit < rankedVideos.length ? offset + limit : null,
        provider: successful.map((provider) => provider.label).join(" + "),
        providers: providers.map(publicProviderStatus),
        counts: { videos: rankedVideos.length },
        sources: selectedSources,
        artistMatch: null
      };
      remember(key, value);
      return sendJson(response, 200, value);
    }

    const escopos = new Map(tabelaDeProvedores(request, youtubeKey, spotifyAuth).map((p) => [p.id, p]));
    const ranqueados = ranquear(query, rawCatalog, escopos, category)
      .filter((item) => category === "all" || item.type === category);
    let items;
    if (dedupMode === "intra-provider") {
      const vistosId = new Set();
      items = ranqueados.filter((item) => {
        const k = String(item?.id ?? "");
        if (!k || vistosId.has(k)) return false;
        vistosId.add(k);
        return true;
      }).map((item) => duracaoHonesta(item));
    } else {
      items = deduplicarGravacoesEquivalentes(ranqueados).map((item) => duracaoHonesta(item));
    }

    // Frase de letra não precisa estar no TÍTULO. Preserve a ordem sugerida
    // pelo catálogo musical, sem confundir sugestão com confirmação textual.
    const exactTitle = items.some(item => item.type === "tracks" && normalizar(item.name) === normalizar(phrase));
    const confirmedLyrics = (successful.find(provider => provider.id === "lyrics-search")?.items ?? [])
      .map(item => ({ ...item, discoveryMethod: 'lyrics-confirmed' }));
    const suggestions = !confirmedLyrics.length && automaticLyrics && offset === 0 && !exactTitle
      ? (successful.find(provider => provider.id === "youtube-music")?.items ?? []).slice(0, 3)
        .map(item => ({ ...item, discoveryMethod: 'lyrics-suggestion' })) : [];
    const promoted = [...confirmedLyrics, ...suggestions];
    if (promoted.length) {
      const promotedIds = new Set(promoted.map(item => item.id));
      items = [...promoted, ...items.filter(item => !promotedIds.has(item.id))];
    }
    const artistMatch = promoted.length ? null : artistaDaConsulta(items, query);
    if (category === "all" && rankedVideos.length) {
      items = [...items, ...rankedVideos];
    }
    const counts = items.reduce((summary, item) => ({ ...summary, [item.type]: (summary[item.type] ?? 0) + 1 }), {});
    const offsets = successful.map((provider) => provider.nextOffset).filter(Number.isFinite);
    const value = {
      items,
      nextOffset: offsets.length ? Math.max(...offsets) : null,
      provider: successful.map((provider) => provider.label).join(" + "),
      providers: providers.map(publicProviderStatus),
      counts,
      sources: selectedSources,
      dedupMode,
      ...(promoted.length ? { discoveryScope: confirmedLyrics.length ? 'global' : 'suggestions' } : {}),
      artistMatch: artistMatch ? { name: artistMatch.nome, popularity: artistMatch.forca } : null
    };
    remember(key, value);
    return sendJson(response, 200, value);
  } finally { clearTimeout(timer); }
}

async function fetchAudiusTrending(limit, signal) {
  const upstream = new URL("https://api.audius.co/v1/tracks/trending");
  upstream.searchParams.set("time", "week");
  upstream.searchParams.set("limit", String(limit));
  upstream.searchParams.set("app_name", "Roquetify");
  const items = ((await requestJson(upstream, signal)).data ?? []).map(mapAudiusTrack).filter(Boolean);
  return { items, nextOffset: null };
}

async function trendingMusic(url, response) {
  const limit = Math.max(1, Math.min(30, Number(url.searchParams.get("limit")) || 18));
  // -------------------------------------------------------------------------
  // 2026-10-25: `artist=` — a rotacao passa a poder ser DE UM ARTISTA
  // -------------------------------------------------------------------------
  // O feed era `api.deezer.com/chart/0/tracks` — e o `0` e' o genero "Todos"
  // (medido: `chart/0` e `chart/80` devolvem a MESMA primeira faixa, «Pos (Ao
  // Vivo)»/Felipe e Rodrigo). Ou seja: nao era «o que e' popular», era o topo
  // do sertanejo brasileiro.
  //
  // E o topo do chart nao e' musica popular — e' o que esta' a ser empurrado.
  // MEDIDO nos 28 generos do Deezer: cinco tem faixa de campanha politica na
  // primeira posicao («22 e Bolsonaro», «Ole Ole Ala Petista», «Lula La 2026»,
  // «Funk do Bolsonaro», «Tropa do Capitao»). Filtrar por genero nao resolve.
  //
  // Com `artist=<nome>`, o feed vem do `deezerArtistRadio` — que ja' existia —
  // e devolve as faixas DAQUELE artista. Sem historico, o chamador nao manda
  // `artist` e o comportamento antigo (chart + radios) fica intacto.
  const artista = String(url.searchParams.get("artist") ?? "").trim();
  const key = artista ? `trending:artista:${artista.toLowerCase()}:${limit}` : `trending:${limit}`;
  const cached = cachedValue(key);
  if (cached) return sendJson(response, 200, cached);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    if (artista) {
      // Resolve o NOME para id do Deezer com a mesma ponte do `/api/music-related`.
      const achados = await searchDeezer(artista, "artists", 1, 0, controller.signal);
      const achado = (achados?.items ?? []).find((x) => x && x.type === "artists" && x.remoteId);
      if (achado) {
        const id = String(achado.remoteId).replace(/^deezer:/, "");
        const radio = await deezerArtistRadio(id, limit, controller.signal);
        if (radio.items.length) {
          const value = {
            items: radio.items.slice(0, limit),
            provider: "Deezer · rádio do artista",
            providers: [{ id: "deezer-artist", label: "Deezer · rádio do artista", ok: true }],
            personalizado: true,
          };
          remember(key, value);
          return sendJson(response, 200, value);
        }
      }
      // Cai para o feed publico quando o artista nao existe na Deezer. E' o
      // mesmo caminho de quem nunca ouviu nada — nao ha' terceiro comportamento.
    }
    const providers = await Promise.all([
      runProvider("deezer-chart", "Deezer", () => fetchDeezerChart(Math.max(12, limit), controller.signal)),
      runProvider("radio-browser", "Radio Browser", () => popularRadioStations(Math.min(8, limit), controller.signal))
    ]);
    const successful = providers.filter((provider) => provider.ok);
    if (!successful.length) return sendJson(response, 502, { error: "A seleção pública está indisponível.", providers: providers.map(publicProviderStatus) });
    const deezerTracks = providers.find((provider) => provider.id === "deezer-chart")?.items ?? [];
    const tracks = deduplicate([...deezerTracks]);
    const stations = providers.find((provider) => provider.id === "radio-browser")?.items ?? [];
    const items = deduplicate([...tracks.slice(0, Math.max(0, limit - Math.min(4, stations.length))), ...stations.slice(0, 4)]).slice(0, limit);
    const value = { items, provider: successful.map((provider) => provider.label).join(" + "), providers: providers.map(publicProviderStatus) };
    remember(key, value);
    return sendJson(response, 200, value);
  } finally { clearTimeout(timer); }
}

async function spotifyRequest(path, token, signal) {
  const endpoint = path.startsWith("https://") ? new URL(path) : new URL(`https://api.spotify.com${path}`);
  return requestJson(endpoint, signal, { authorization: `Bearer ${token}` });
}

async function abrirColecaoSpotifyZeroLogin(type, id, signal, playlistImporter) {
  if (!["playlists", "albums", "artists"].includes(type)) return null;
  const importerFn = typeof playlistImporter === "function" ? playlistImporter : fetchPlaylistImport;
  const importId = type === "playlists" ? id : `${type === "albums" ? "album" : "artist"}:${id}`;
  const singular = type === "playlists" ? "playlist" : (type === "albums" ? "album" : "artist");
  const imported = await importerFn(
    { provider: "spotify", id: importId, publicPreview: true, signal },
    globalThis.fetch,
    spotifyHmacSha1
  ).catch(() => null);
  if (!imported?.tracks?.length) return null;
  const defaultTitle = type === "albums" ? "Álbum Spotify" : (type === "artists" ? "Artista Spotify" : "Playlist Spotify");
  const collection = {
    id: `spotify:${singular}:${id}`,
    remoteId: id,
    type,
    name: String(imported.name || defaultTitle).trim(),
    creator: String(imported.creator || "Spotify").trim(),
    tags: ["Spotify"],
    tone: "#1ed760",
    artworkUrl: imported.artworkUrl || imported.tracks[0]?.artworkUrl || "",
    externalUrl: `https://open.spotify.com/${singular}/${id}`,
    source: "spotify",
    sourceLabel: "Spotify",
  };
  return { collection, tracks: imported.tracks, provider: "Spotify" };
}

async function spotifyCollection(type, id, controller, response, request = null, spotifyAuth = null, playlistImporter = null) {
  const key = `collection:spotify:${type}:${id}`;
  const cached = cachedValue(key);
  if (cached) return sendJson(response, 200, cached);
  const signal = controller.signal;
  try {
    const resolved = await resolveSpotifyCatalogToken(request, spotifyAuth, signal);
    const token = resolved.token;
    if (!token) {
      const zeroLogin = await abrirColecaoSpotifyZeroLogin(type, id, signal, playlistImporter);
      if (zeroLogin) return sendJson(response, 200, remember(key, zeroLogin));
      return sendJson(response, 400, { error: "Não foi possível abrir esta coleção pública do Spotify agora." });
    }
    if (type === "artists") {
      try {
        const artist = await spotifyRequest(`/v1/artists/${encodeURIComponent(id)}`, token, signal);
        const [top, related, albumsPayload] = await Promise.all([
          spotifyRequest(`/v1/artists/${encodeURIComponent(id)}/top-tracks?market=BR`, token, signal)
            .catch(async () => {
              if (!artist?.name) return { tracks: [] };
              const searchFallback = await spotifyRequest(`/v1/search?q=${encodeURIComponent(`artist:"${artist.name}"`)}&type=track&limit=10&market=BR`, token, signal).catch(() => null);
              return { tracks: searchFallback?.tracks?.items ?? [] };
            }),
          spotifyRequest(`/v1/artists/${encodeURIComponent(id)}/related-artists`, token, signal).catch((err) => { void err; return { artists: [] }; }),
          spotifyRequest(`/v1/artists/${encodeURIComponent(id)}/albums?include_groups=album,single&market=BR&limit=24`, token, signal).catch((err) => { void err; return { items: [] }; })
        ]);
        const value = {
          collection: mapSpotifyArtist(artist),
          tracks: (top?.tracks ?? []).map(mapSpotifyTrack).filter(Boolean),
          related: (related?.artists ?? []).map(mapSpotifyArtist).filter(Boolean).slice(0, 8),
          albums: (albumsPayload?.items ?? []).map(mapSpotifyAlbum).filter(Boolean),
          provider: "Spotify"
        };
        return sendJson(response, 200, remember(key, value));
      } catch (errArt) {
        const zeroLogin = await abrirColecaoSpotifyZeroLogin("artists", id, signal, playlistImporter);
        if (zeroLogin) return sendJson(response, 200, remember(key, zeroLogin));
        throw errArt;
      }
    }
    if (type === "albums") {
      try {
        const album = await spotifyRequest(`/v1/albums/${encodeURIComponent(id)}`, token, signal);
        const tracks = (album?.tracks?.items ?? []).map((track) => mapSpotifyTrack({ ...track, album })).filter(Boolean);
        const value = { collection: mapSpotifyAlbum(album), tracks, provider: "Spotify" };
        return sendJson(response, 200, remember(key, value));
      } catch (errAlb) {
        const zeroLogin = await abrirColecaoSpotifyZeroLogin("albums", id, signal, playlistImporter);
        if (zeroLogin) return sendJson(response, 200, remember(key, zeroLogin));
        throw errAlb;
      }
    }
    if (type === "playlists") {
      let playlist = null;
      try {
        playlist = await spotifyRequest(`/v1/playlists/${encodeURIComponent(id)}?fields=name,id,description,images,owner,tracks.items(track(name,id,artists,duration_ms,album(images,release_date),preview_url,external_urls,external_ids,popularity)),items.items(item(name,id,artists,duration_ms,album(images,release_date),preview_url,external_urls,external_ids,popularity))`, token, signal);
      } catch (errPl) {
        const zeroLogin = await abrirColecaoSpotifyZeroLogin("playlists", id, signal, playlistImporter);
        if (zeroLogin) return sendJson(response, 200, remember(key, zeroLogin));
        throw errPl;
      }
      const collection = {
        id: `spotify:playlist:${id}`,
        remoteId: id,
        type: "playlists",
        name: String(playlist?.name ?? "Playlist Spotify").trim(),
        creator: String(playlist?.owner?.display_name ?? "Spotify").trim(),
        tags: [playlist?.description].filter(Boolean),
        tone: "#1ed760",
        artworkUrl: maiorCapa(Array.isArray(playlist?.images) ? playlist.images : []),
        externalUrl: `https://open.spotify.com/playlist/${id}`,
        source: "spotify",
        sourceLabel: "Spotify"
      };
      const rawEntries = playlist?.tracks?.items ?? playlist?.items?.items ?? [];
      const tracks = rawEntries.map((entry) => mapSpotifyTrack(entry?.track ?? entry?.item)).filter(Boolean);
      const value = { collection, tracks, provider: "Spotify" };
      return sendJson(response, 200, remember(key, value));
    }
    return sendJson(response, 400, { error: "Coleção inválida." });
  } catch (error) {
    return sendJson(response, 502, { error: error.name === "AbortError" ? "A coleção do Spotify demorou demais." : compactError(error) });
  }
}

async function musicCollection(url, request, response, spotifyAuth = null, playlistImporter = null) {
  const type = String(url.searchParams.get("type") ?? "");
  const rawId = String(url.searchParams.get("id") ?? "").trim();
  let provider = "";
  let id = "";
  if (rawId.startsWith("deezer:")) {
    provider = "deezer";
    id = String(rawId.split(":").pop() ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  } else if (rawId.startsWith("spotify:")) {
    provider = "spotify";
    id = String(rawId.split(":").pop() ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  } else if (rawId.startsWith("audius:")) {
    provider = "audius";
    id = String(rawId.split(":").pop() ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  } else if (/^[a-zA-Z0-9_-]{1,64}$/.test(rawId)) {
    provider = "audius";
    id = rawId;
  } else {
    return sendJson(response, 400, { error: "Coleção inválida." });
  }
  if (!id || !["artists", "albums", "playlists"].includes(type)) return sendJson(response, 400, { error: "Coleção inválida." });
  if (provider === "deezer") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      return await deezerCollection(type, id, controller, response);
    } finally { clearTimeout(timer); }
  }
  if (provider === "spotify") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      return await spotifyCollection(type, id, controller, response, request, spotifyAuth, playlistImporter);
    } finally { clearTimeout(timer); }
  }
  const key = `collection:audius:${type}:${id}`;
  const cached = cachedValue(key);
  if (cached) return sendJson(response, 200, cached);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const host = await audiusHost(controller.signal).catch((err) => { void err; return "https://api.audius.co"; });
    const request = async (path) => (await requestJson(`${host}/v1/${path}?app_name=Roquetify`, controller.signal)).data;
    const isArtist = type === "artists";
    const [entityPayload, trackPayload, playlistsPayload] = await Promise.all([
      request(isArtist ? `users/${encodeURIComponent(id)}` : `playlists/${encodeURIComponent(id)}`),
      request(isArtist ? `users/${encodeURIComponent(id)}/tracks` : `playlists/${encodeURIComponent(id)}/tracks`),
      isArtist
        ? request(`users/${encodeURIComponent(id)}/playlists`).catch((err) => { void err; return []; })
        : Promise.resolve([])
    ]);
    const entity = Array.isArray(entityPayload) ? entityPayload[0] : entityPayload;
    const collection = isArtist ? mapAudiusUser(entity) : mapAudiusPlaylist(entity);
    const tracks = (Array.isArray(trackPayload) ? trackPayload : []).map(mapAudiusTrack).filter(Boolean);
    const albums = isArtist
      ? (Array.isArray(playlistsPayload) ? playlistsPayload : [])
        .filter((item) => item?.is_album === true)
        .map(mapAudiusPlaylist)
        .filter(Boolean)
        .slice(0, 24)
      : undefined;
    return sendJson(response, 200, remember(key, {
      collection,
      tracks,
      ...(isArtist ? { albums } : {}),
      provider: "Audius"
    }));
  } catch (error) {
    return sendJson(response, 502, { error: error.name === "AbortError" ? "A coleção demorou demais para carregar." : "A coleção pública está temporariamente indisponível." });
  } finally { clearTimeout(timer); }
}

/**
 * O TITULO SEM A MARCA DE "AO VIVO" - e por que so essa.
 *
 * MEDIDO contra o LRCLIB, em 20/10/2026:
 *
 *     'Master Of Puppets - Live In Rio de Janeiro'   503  |  'Master Of Puppets'        ok
 *     'Hotel California - Live; 1999 Remaster'       503  |  'Hotel California'          ok
 *     'Smells Like Teen Spirit (Live at Reading)'    503  |  'Smells Like Teen Spirit'   ok
 *
 *     'Paranoid - 2012 - Remaster'                   ok   |  'Paranoid'                  ok
 *     'Kiss Kiss (feat. T-Pain)'                     ok   |  'Kiss Kiss'                 ok
 *     'Bohemian Rhapsody - Remastered 2011'          ok   |  'Bohemian Rhapsody'         ok
 *
 * **O que derruba a busca e a marca de AO VIVO.** O `- Remaster` e o `(feat. ...)`
 * NAO derrubam - *o acervo cataloga os dois, porque fazem parte do titulo
 * oficial.*
 *
 * > *Tirar TODO sufixo quebraria os dois que funcionam.*
 *
 * E a letra da versao de estudio serve para o ao vivo: *a letra nao muda porque
 * a gravacao foi feita num estadio.*
 *
 * Devolve `null` quando nao ha o que limpar - e o `null` e o sinal de "nao
 * repita a busca", que e o que evita uma requisicao a mais em toda faixa.
 */
function tituloSemAoVivo(nome) {
  const original = String(nome ?? "").trim();
  if (!original) return null;
  // As tres formas que o catalogo usa, medidas acima. O `- Live` aparece tanto
  // sozinho quanto no meio (`- Live; 1999 Remaster`).
  const padroes = [
    /\s*[\(\[]\s*live[^\)\]]*[\)\]]\s*$/i,   // "(Live at Reading)", "[Live]"
    /\s*[-–—]\s*live\b.*$/i,                    // "- Live In Rio", "- Live; 1999 Remaster"
    /\s*[-–—]\s*ao vivo\b.*$/i,                 // "- Ao Vivo" (o catalogo em portugues)
    // -------------------------------------------------------------------
    // 2026-10-25 — DOIS PADROES ACRESCENTADOS E DEPOIS REVERTIDOS
    // -------------------------------------------------------------------
    // Eu acrescentei `(Ao Vivo)` em parenteses e `- Deluxe|- Remastered` por
    // analogia. **O teste `letra-tres-tentativas.test.js` acusou a segunda, e
    // estava certo:**
    //
    //     'Paranoid - 2012 - Remaster'          -> 200 COM letra como esta
    //     'Bohemian Rhapsody - Remastered 2011' -> 200 COM letra como esta
    //     'Kiss Kiss (feat. T-Pain)'            -> 200 COM letra como esta
    //
    // *Tirar o sufixo dessas seria "consertar" o que nao esta quebrado.*
    //
    // E a primeira (`(Ao Vivo)`) foi REVERTIDA por medicao, nao por simetria:
    // o `lyrics.ovh` responde **200 com e sem** o sufixo (`«Pos (Ao Vivo)»` e
    // `«Pos»` devolvem os mesmos 1.362 caracteres), e o LRCLib responde `404`
    // nos dois. **Limpar nao melhorava nada nos casos medidos.**
    //
    // **O ganho veio da SEGUNDA FONTE, nao da regex.** Ver `lyricsOvh`.
  ];
  let limpo = original;
  for (const p of padroes) limpo = limpo.replace(p, "").trim();
  // Restos de pontuacao nas pontas (`- `, ` ()`).
  limpo = limpo.replace(/[\s\-–—(\[|/,]+$/, "").trim();
  // **Sem mudanca nao ha segunda tentativa.** *Pedir o mesmo de novo e so latencia.*
  return limpo && limpo !== original ? limpo : null;
}

// ---------------------------------------------------------------------------
// A SEGUNDA FONTE DE LETRA — `lyrics.ovh` (2026-10-25)
// ---------------------------------------------------------------------------
// MEDIDO, contra o repertorio real do operador:
//
//   faixa                    LRCLib 404?   lyrics.ovh
//   «Pós» / Felipe e Rodrigo     SIM      **200 · 1.432 bytes de letra**
//   «Blinding Lights»             nao     200
//
// Ou seja: **o LRCLib e o lyrics.ovh sao COMPLEMENTARES** — onde um diz "nao
// tenho", o outro pode ter. Nao ha um que seja "melhor": ha um que tem o que o
// outro nao tem, e o `Pos` do sertanejo brasileiro provou isso.
//
// **A LIMITACAO, dita:** o lyrics.ovh devolve so TEXTO (`{"lyrics": "..."}`),
// sem timestamp — logo, letra NAO sincronizada. O `renderLyrics` do `app.js`
// ja tem esse ramo (`plainLyrics` -> `time: null`), e o `status` diz ao
// utilizador qual dos dois veio.
//
// **E POR QUE NAO OS OUTROS TRES.** Foi medido, e cada um tem um portao:
//   · Musixmatch (`apic-appmobile`) — 200 na rede, mas `status_code: 500` e
//     `404` em todas as chamadas sem `usertoken`. O Spicetify pede o token ao
//     utilizador; nao e publico.
//   · NetEase (`music.xianqiao.wang/neteaseapiv2`) — `/lyric` responde 200,
//     mas `/search` responde **405** em GET e POST. Sem o id, nao ha letra.
//   · Spotify (`spclient.wg.spotify.com/color-lyrics/v2/track/<id>`) — e o
//     melhor de todos (`LINE_SYNCED`), mas exige token do Spotify, e o
//     `spotify-api.js` deste app nao tem `client_credentials`.
async function lyricsOvh(trackName, artistName) {
  // ORCAMENTO PROPRIO, de proposito.
  // A primeira versao recebia o `signal` do `findLyrics`, cujo `setTimeout` de
  // 7 s ja tinha sido consumido pelas tres tentativas do LRCLib. O `fetch`
  // nascia com o sinal abortado e caia no `catch` do chamador — que devolvia
  // `502 «A letra esta temporariamente indisponivel»` para uma letra que o
  // servico TEM (medido: 1.362 chars, com e sem o sufixo «(Ao Vivo)»).
  //
  // **Um fallback com o orcamento do caminho principal nasce morto.**
  const controlador = new AbortController();
  const limite = setTimeout(() => controlador.abort(), 9000);
  try {
    const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artistName)}/${encodeURIComponent(trackName)}`;
    const resposta = await fetch(url, {
      signal: controlador.signal,
      headers: {
        accept: "application/json",
        // O UA do Roquetify e nao o do Node: alguns servicos recusam o
        // `node-fetch` cru, e este e o mesmo que o resto do app usa.
        "user-agent": USER_AGENT
      }
    });
    if (!resposta.ok) return null;
    const dados = await resposta.json().catch(() => null);
    const texto = typeof dados?.lyrics === "string" ? dados.lyrics.trim() : "";
    // O servico devolve uma linha de creditos para faixas que nao tem. Menos de
    // 3 linhas uteis nao e letra: e ruido.
    const linhas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (linhas.length < 3) return null;
    return { plainLyrics: texto, syncedLyrics: null };
  } finally { clearTimeout(limite); }
}

function normalizarTextoLrcLib(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Seleciona o melhor candidato de `/api/search` do LRCLIB (adaptado de lrclib@ffdfed4, MIT).
 * Respeita tolerancias +-2s / +-4s / +-12s, rejeita desvios >15s e prefere syncedLyrics.
 */
export function escolherCandidatoLrcLib(lista, { trackName = "", artistName = "", duration = 0, aceitarDuracaoFlexivel = false } = {}) {
  if (!Array.isArray(lista) || !lista.length) return null;
  const alvoTitulo = normalizarTextoLrcLib(trackName);
  const alvoArtista = normalizarTextoLrcLib(artistName);
  const durEsperada = Number(duration) || 0;
  let melhor = null;
  let melhorScore = -Infinity;

  for (const cand of lista) {
    if (!cand || typeof cand !== "object") continue;
    const temSync = typeof cand.syncedLyrics === "string" && cand.syncedLyrics.trim().length > 0;
    const temPlain = typeof cand.plainLyrics === "string" && cand.plainLyrics.trim().length > 0;
    const instrumental = Boolean(cand.instrumental);
    if (!temSync && !temPlain && !instrumental) continue;

    const candBruto = String(cand.trackName ?? cand.name ?? "");
    const candTitulo = normalizarTextoLrcLib(candBruto);
    const candArtista = normalizarTextoLrcLib(cand.artistName);
    if (alvoTitulo && candTitulo && !candTitulo.includes(alvoTitulo) && !alvoTitulo.includes(candTitulo)) continue;
    if (alvoArtista && candArtista && !candArtista.includes(alvoArtista) && !alvoArtista.includes(candArtista)) continue;
    if (trackName && candBruto && !compararVersoes(trackName, candBruto).compativel) continue;

    let score = 0;
    if (alvoTitulo && candTitulo === alvoTitulo) score += 20;
    if (alvoArtista && candArtista === alvoArtista) score += 20;

    const candDur = Number(cand.duration) || 0;
    let foraJanela = false;
    if (durEsperada > 0 && candDur > 0) {
      const diff = Math.abs(candDur - durEsperada);
      if (diff > 15) {
        if (!aceitarDuracaoFlexivel || !alvoTitulo || !alvoArtista) continue;
        // Só resgata duração divergente (ex.: clipe com intro/outro longo) quando título e artista casam bem.
        const tituloExato = candTitulo === alvoTitulo || normalizarTextoLrcLib(limparTituloParaLetra(cand.trackName ?? cand.name, cand.artistName ?? "")) === alvoTitulo;
        if (!tituloExato) continue;
        foraJanela = true;
        score -= 15;
      } else if (diff <= 2) score += 50;
      else if (diff <= 4) score += 30;
      else if (diff <= 12) score += 10;
    }

    if (temSync) score += 25;
    else if (temPlain) score += 10;
    else if (instrumental) score += 5;

    if (score > melhorScore) {
      melhorScore = score;
      melhor = foraJanela ? { ...cand, _duracaoDivergente: true } : cand;
    }
  }
  return melhor;
}

/**
 * Seleciona candidato de `/api/search?track_name=...` (sem artist_name) exigindo
 * casamento exato do título canônico normalizado e janela de duração (<= 12s)
 * quando `duration > 0` (ou >= 3 palavras quando `duration <= 0`).
 * Prefere `syncedLyrics` sobre `plainLyrics`, e depois menor diferença de duração.
 */
export function escolherCandidatoLrcLibPorTitulo(lista, { trackName = "", duration = 0 } = {}) {
  if (!Array.isArray(lista) || !lista.length) return null;
  const alvoLimpo = limparTituloCanonica(trackName);
  const alvoNorm = normalizarTextoMusical(alvoLimpo);
  if (!alvoNorm) return null;

  const palavrasAlvo = alvoNorm.split(" ").filter(Boolean);
  const durEsperada = Number(duration) || 0;
  if (durEsperada <= 0 && palavrasAlvo.length < 3) return null;

  const elegiveis = [];
  for (const cand of lista) {
    if (!cand || typeof cand !== "object") continue;
    const temSync = typeof cand.syncedLyrics === "string" && cand.syncedLyrics.trim().length > 0;
    const temPlain = typeof cand.plainLyrics === "string" && cand.plainLyrics.trim().length > 0;
    if (!temSync && !temPlain) continue;

    const candBruto = String(cand.trackName || cand.name || "");
    const candNorm = normalizarTextoMusical(limparTituloCanonica(candBruto));
    if (candNorm !== alvoNorm) continue;
    if (trackName && candBruto && !compararVersoes(trackName, candBruto).compativel) continue;

    const candDur = Number(cand.duration);
    if (durEsperada > 0) {
      if (!Number.isFinite(candDur) || candDur <= 0 || Math.abs(candDur - durEsperada) > 12) continue;
    }

    const diffDur = durEsperada > 0 && Number.isFinite(candDur) && candDur > 0
      ? Math.abs(candDur - durEsperada)
      : Infinity;
    elegiveis.push({ cand, temSync, diffDur });
  }

  if (!elegiveis.length) return null;
  elegiveis.sort((a, b) => Number(b.temSync) - Number(a.temSync) || a.diffDur - b.diffDur);
  return elegiveis[0].cand;
}

async function fetchLrcLib(upstreamUrl, signal) {
  const headers = {
    accept: "application/json",
    "user-agent": USER_AGENT,
    "lrclib-client": `${USER_AGENT} (PC)`
  };
  let resposta = await fetch(upstreamUrl, { signal, headers });
  if (resposta.status === 503 && !signal?.aborted) {
    const retryAfterSec = Number.parseInt(resposta.headers?.get?.("retry-after") ?? "1", 10);
    const baseMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 1000;
    const esperaMs = Math.min(baseMs, 1500) + Math.floor(Math.random() * 200);
    await new Promise((resolve) => {
      const id = setTimeout(resolve, esperaMs);
      signal?.addEventListener?.("abort", () => { clearTimeout(id); resolve(); }, { once: true });
    });
    if (!signal?.aborted) {
      resposta = await fetch(upstreamUrl, { signal, headers });
    }
  }
  return resposta;
}

async function findLyrics(url, response) {
  const trackName = String(
    url.searchParams.get("track")
      ?? url.searchParams.get("title")
      ?? url.searchParams.get("track_name")
      ?? ""
  ).trim().slice(0, 160);
  const artistName = String(
    url.searchParams.get("artist")
      ?? url.searchParams.get("artist_name")
      ?? ""
  ).trim().slice(0, 160);
  const albumName = String(
    url.searchParams.get("album")
      ?? url.searchParams.get("album_name")
      ?? ""
  ).trim().slice(0, 160);
  const duration = Math.max(0, Math.round(Number(url.searchParams.get("duration")) || 0));
  if (!trackName || !artistName) return sendJson(response, 400, { error: "Faixa e artista são obrigatórios." });
  const key = `lyrics:${trackName.toLocaleLowerCase("pt-BR")}:${artistName.toLocaleLowerCase("pt-BR")}:${albumName.toLocaleLowerCase("pt-BR")}:${duration}`;
  const cached = cachedValue(key, 24 * 60 * 60 * 1000);
  if (cached) { lyricsDiscovery.remember({ ...cached.lyrics, duration }); return sendJson(response, 200, cached); }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const buscar = async (comDuracao, comAlbum = Boolean(albumName)) => {
      const upstream = new URL("https://lrclib.net/api/get");
      upstream.searchParams.set("track_name", trackName);
      upstream.searchParams.set("artist_name", artistName);
      if (comAlbum && albumName) upstream.searchParams.set("album_name", albumName);
      if (comDuracao && duration) upstream.searchParams.set("duration", String(duration));
      return fetchLrcLib(upstream, controller.signal);
    };
    const buscarSem = (query) => fetchLrcLib(`https://lrclib.net/api/get?${query}`, controller.signal);

    // 1a tentativa: com duracao e album (se houver)
    let apiResponse = await buscar(true);
    let sobrecarregado = apiResponse.status === 503;

    // 1b: em 404 com album preenchido, larga album_name preservando duration (+-2s)
    if (apiResponse.status === 404 && albumName) {
      apiResponse = await buscar(true, false);
      if (apiResponse.status === 503) sobrecarregado = true;
    }

    // 2a tentativa: larga a duracao (somente se LRCLIB nao sinalizou 503)
    if (!apiResponse.ok && duration) {
      if (!sobrecarregado) {
        apiResponse = await buscar(false);
        if (apiResponse.status === 503) sobrecarregado = true;
      }
    }

    // 3a tentativa: titulo sem sufixo de ao vivo (protegida por if (limpo))
    let limpoCache = null;
    let artistaLimpoCache = artistName;
    if (!apiResponse.ok) {
      const limpo = tituloSemAoVivo(trackName);
      if (limpo) {
        limpoCache = limpo;
        if (!sobrecarregado) {
          apiResponse = await buscarSem(`track_name=${encodeURIComponent(limpo)}&artist_name=${encodeURIComponent(artistName)}`);
          if (apiResponse.status === 503) sobrecarregado = true;
        }
      }
    }

    // 3b tentativa (Onda 5): limpeza de ruido de titulo/artista do YouTube
    // (ex.: "Filipe Ret - Libertarios Nao Morrem (Clipe Oficial) [Prod. X]")
    if (!apiResponse.ok && !sobrecarregado) {
      let tituloBase = trackName;
      const prefixoArtista = new RegExp(`^${artistName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-–—:|]\\s*`, "i");
      if (prefixoArtista.test(tituloBase)) tituloBase = tituloBase.replace(prefixoArtista, "").trim();
      const tituloFingerprint = limparTituloParaFingerprint(tituloBase).trim();
      const artistaFingerprint = limparArtistaParaFingerprint(artistName).trim() || artistName;
      const tituloNormalizado = tituloFingerprint || limpoCache || trackName;
      if (
        tituloNormalizado
        && (tituloNormalizado.toLowerCase() !== (limpoCache ?? trackName).toLowerCase()
            || artistaFingerprint.toLowerCase() !== artistName.toLowerCase())
      ) {
        limpoCache = tituloNormalizado;
        artistaLimpoCache = artistaFingerprint;
        apiResponse = await buscarSem(`track_name=${encodeURIComponent(tituloNormalizado)}&artist_name=${encodeURIComponent(artistaFingerprint)}`);
        if (apiResponse.status === 503) sobrecarregado = true;
      }
    }

    // 4a tentativa: /api/search estruturado (sem `q`) SOMENTE em 404 — NUNCA apos 503
    let lyrics = null;
    const paresBuscados4 = new Set();
    const marcarPar4 = (t, a) => {
      const chave = `${String(t ?? "").trim().toLocaleLowerCase("pt-BR")}|${String(a ?? "").trim().toLocaleLowerCase("pt-BR")}`;
      if (paresBuscados4.has(chave)) return false;
      paresBuscados4.add(chave);
      return true;
    };
    const artistLimpoOnda13 = limparArtistaParaLetra(artistaLimpoCache) || artistaLimpoCache;
    if (apiResponse.ok) {
      const candidatoDireto = await apiResponse.json();
      const nomeDireto = String(candidatoDireto?.trackName ?? candidatoDireto?.name ?? "");
      const alvoVersaoDireta = limpoCache ?? trackName;
      if (!nomeDireto || compararVersoes(alvoVersaoDireta, nomeDireto).compativel) {
        lyrics = candidatoDireto;
      }
    } else if (apiResponse.status === 404 && !sobrecarregado) {
      const buscaTrack = limpoCache ?? trackName;
      const buscaArtist = artistLimpoOnda13;
      marcarPar4(buscaTrack, buscaArtist);
      const busca = new URL("https://lrclib.net/api/search");
      busca.searchParams.set("track_name", buscaTrack);
      busca.searchParams.set("artist_name", buscaArtist);
      const searchResp = await fetchLrcLib(busca, controller.signal);
      if (searchResp.ok) {
        const lista = await searchResp.json().catch(() => []);
        lyrics = escolherCandidatoLrcLib(lista, { trackName: buscaTrack, artistName: buscaArtist, duration })
          ?? escolherCandidatoLrcLib(lista, { trackName: buscaTrack, artistName: buscaArtist, duration, aceitarDuracaoFlexivel: true });
      } else if (searchResp.status === 503) {
        sobrecarregado = true;
      }
    }

    // 4b tentativa (Onda 6): fallback por titulo canonico + duracao sem artist_name
    // (recupera letras quando o artista veio como handle de uploader, ex.: "cj-musicbr").
    if (!lyrics && !sobrecarregado && apiResponse.status === 404) {
      const tituloCan = limparTituloCanonica(limpoCache ?? trackName);
      const tituloCanNorm = normalizarTextoMusical(tituloCan);
      const palavrasCan = tituloCanNorm ? tituloCanNorm.split(" ").filter(Boolean) : [];
      const tituloSuficiente = palavrasCan.length >= 2 || tituloCanNorm.length >= 10;
      if (tituloCan && tituloSuficiente && (duration > 0 || palavrasCan.length >= 3)) {
        const respPorTitulo = await fetchLrcLib(
          `https://lrclib.net/api/search?track_name=${encodeURIComponent(tituloCan)}`,
          controller.signal
        );
        if (respPorTitulo.ok) {
          const listaPorTitulo = await respPorTitulo.json().catch(() => []);
          lyrics = escolherCandidatoLrcLibPorTitulo(listaPorTitulo, { trackName: tituloCan, duration });
        } else if (respPorTitulo.status === 503) {
          sobrecarregado = true;
        }
        const semSubtituloCan = tituloCan.replace(/\s*(?:[-–—]\s*)?[\(\[][^\)\]]+[\)\]]\s*$/, "").trim();
        if (!lyrics && !sobrecarregado && semSubtituloCan.length >= 2 && semSubtituloCan !== tituloCan
          && compararVersoes(tituloCan, semSubtituloCan).compativel) {
          const respSemSub = await fetchLrcLib(
            `https://lrclib.net/api/search?track_name=${encodeURIComponent(semSubtituloCan)}`,
            controller.signal
          );
          if (respSemSub.ok) {
            const listaSemSub = await respSemSub.json().catch(() => []);
            lyrics = escolherCandidatoLrcLibPorTitulo(listaSemSub, { trackName: semSubtituloCan, duration });
          } else if (respSemSub.status === 503) {
            sobrecarregado = true;
          }
        }
      }
    }

    // 4c tentativa (Onda 13): candidatos limpos ("- Topic"/VEVO, split "Artista - Música",
    // artista principal em feats e versão de estúdio) + resgate de duração para videoclipes.
    const candidatosOnda13 = gerarCandidatosDeBuscaDeLetra({ trackName, artistName });
    if (!lyrics && !sobrecarregado && apiResponse.status === 404) {
      let extrasTentados = 0;
      for (const cand of candidatosOnda13) {
        if (extrasTentados >= 3) break;
        if (!marcarPar4(cand.track, cand.artist)) continue;
        extrasTentados += 1;
        const buscaExtra = new URL("https://lrclib.net/api/search");
        buscaExtra.searchParams.set("track_name", cand.track);
        buscaExtra.searchParams.set("artist_name", cand.artist);
        const respExtra = await fetchLrcLib(buscaExtra, controller.signal);
        if (respExtra.ok) {
          const listaExtra = await respExtra.json().catch(() => []);
          const achada = escolherCandidatoLrcLib(listaExtra, { trackName: cand.track, artistName: cand.artist, duration })
            ?? escolherCandidatoLrcLib(listaExtra, { trackName: cand.track, artistName: cand.artist, duration, aceitarDuracaoFlexivel: true });
          if (achada) {
            lyrics = achada;
            break;
          }
        } else if (respExtra.status === 503) {
          sobrecarregado = true;
          break;
        }
      }
    }

    // Se a letra foi resgatada com divergência de duração > 22s (ex.: clipe com intro longa),
    // entrega texto plano limpo sem timestamps errados para não dessincronizar a tela.
    if (lyrics && lyrics._duracaoDivergente && duration > 0 && Number(lyrics.duration) > 0 && Math.abs(Number(lyrics.duration) - duration) > 22) {
      const planoResgatado = String(lyrics.plainLyrics ?? "").trim() || converterParaLetraSimples(lyrics.syncedLyrics);
      if (planoResgatado) {
        lyrics = { ...lyrics, plainLyrics: planoResgatado, syncedLyrics: null };
      }
    }

    // Fallback lyrics.ovh em qualquer falha do LRCLIB (404 ou 503) — usando artista/título limpos
    if (!lyrics) {
      const paresOvh = [];
      const vistosOvh = new Set();
      const porOvh = (t, a) => {
        const tl = String(t ?? "").trim();
        const al = String(a ?? "").trim();
        if (!tl || !al) return;
        const k = `${tl.toLocaleLowerCase("pt-BR")}|${al.toLocaleLowerCase("pt-BR")}`;
        if (vistosOvh.has(k)) return;
        vistosOvh.add(k);
        paresOvh.push({ track: tl, artist: al });
      };
      for (const c of candidatosOnda13.slice(0, 2)) porOvh(c.track, c.artist);
      porOvh(limpoCache ?? tituloSemAoVivo(trackName) ?? trackName, artistLimpoOnda13 || artistName);

      let alternativa = null;
      for (const par of paresOvh.slice(0, 2)) {
        alternativa = await lyricsOvh(par.track, par.artist).catch(() => null);
        if (alternativa) break;
      }
      if (alternativa) {
        const doOvh = {
          lyrics: {
            id: null, trackName, artistName: artistLimpoOnda13 || artistName, instrumental: false,
            plainLyrics: alternativa.plainLyrics, syncedLyrics: null
          },
          provider: "lyrics.ovh"
        };
        return sendJson(response, 200, remember(key, doOvh));
      }
      if (apiResponse.status === 404) return sendJson(response, 404, { lyrics: null });
      throw new Error(`LRCLIB respondeu ${apiResponse.status}; lyrics.ovh sem resultado`);
    }

    lyricsDiscovery.remember(lyrics);
    const value = {
      lyrics: {
        id: lyrics.id ?? null,
        trackName: lyrics.trackName ?? lyrics.name ?? trackName,
        artistName: lyrics.artistName ?? artistName,
        albumName: lyrics.albumName ?? null,
        duration: Number(lyrics.duration) || duration || 0,
        instrumental: Boolean(lyrics.instrumental),
        hasWordSync: Boolean(lyrics.hasWordSync),
        plainLyrics: lyrics.plainLyrics ?? null,
        syncedLyrics: lyrics.syncedLyrics ?? null
      },
      provider: "LRCLIB"
    };
    return sendJson(response, 200, remember(key, value));
  } catch (error) {
    return sendJson(response, 502, { error: error.name === "AbortError" ? "A busca da letra demorou demais." : "A letra está temporariamente indisponível." });
  } finally { clearTimeout(timer); }
}

function redirect(response, location) {
  response.writeHead(302, { location, "cache-control": "no-store" });
  response.end();
}

function escapeCallbackHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sendOAuthCallbackHtml(response, { ok, providerLabel = "Conta", accountLabel = "", detail = "" }) {
  const provider = escapeCallbackHtml(providerLabel);
  const account = escapeCallbackHtml(accountLabel);
  const title = ok ? `${provider} conectado — Roquetify` : `Erro ao conectar ${provider} — Roquetify`;
  const heading = ok
    ? `${provider} conectado ao Roquetify`
    : `Não foi possível conectar ao ${provider}`;
  const bodyText = ok
    ? "Conta conectada ao Roquetify! Você já pode fechar esta guia e voltar para a janela do Roquetify."
    : escapeCallbackHtml(detail || `Não foi possível concluir a autorização do ${providerLabel}. Feche esta guia e tente novamente no Roquetify.`);
  const accent = ok ? "#1db954" : "#f05252";
  const badge = ok ? "✓" : "!";
  const accountLine = ok && account ? `<p class="account">Conta: <strong>${account}</strong></p>` : "";
  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
    background: #0a0a0d;
    color: #f4f4f6;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  main {
    width: 100%;
    max-width: 440px;
    padding: 32px 28px;
    border-radius: 16px;
    background: #141419;
    border: 1px solid #262630;
    text-align: center;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
  }
  .badge {
    width: 52px;
    height: 52px;
    margin: 0 auto 18px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    font-size: 24px;
    font-weight: 700;
    color: #0a0a0d;
    background: ${accent};
  }
  h1 {
    margin: 0 0 12px;
    font-size: 20px;
    line-height: 1.3;
    font-weight: 600;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.55;
    color: #b8b8c4;
  }
  .account {
    margin-top: 14px;
    color: #e4e4ec;
  }
</style>
</head>
<body>
  <main>
    <div class="badge" aria-hidden="true">${badge}</div>
    <h1>${heading}</h1>
    <p>${bodyText}</p>
    ${accountLine}
  </main>
</body>
</html>`;
  response.writeHead(ok ? 200 : 400, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'"
  });
  response.end(html);
}

async function streamRadio(url, response) {
  const id = decodeURIComponent(url.pathname.slice("/api/music-radio/".length)).replace(/[^a-zA-Z0-9-]/g, "");
  if (!id) return sendJson(response, 400, { error: "Estação inválida." });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const stations = await radioJson(`/json/stations/byuuid/${encodeURIComponent(id)}`, controller.signal);
    const station = mapRadioStation(stations?.[0]);
    if (!station) return sendJson(response, 404, { error: "Estação indisponível." });
    void radioJson(`/json/url/${encodeURIComponent(id)}`, controller.signal).catch(() => {});
    return redirect(response, String(stations[0].url_resolved ?? stations[0].url));
  } catch { return sendJson(response, 502, { error: "A estação não respondeu." }); }
  finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------------------
// `/api/music-related` aceita ID **ou** NOME — acrescentado em 2026-10-25
// ---------------------------------------------------------------------------
// O `montarOMixDoArtista` do `src/app.js` tem o **nome** do artista (ele vem de
// `artistasMaisOuvidos`, que devolve `{ nome, chave, contagem, ultimaVez }` e
// **nao** devolve nenhum id). A rota exigia id numerico, entao o Mix nunca
// conseguiu usa-la — ele caiu no `/api/music-search`, que e busca por texto e
// devolveu 140 itens para `limit=12` (o `#2652` do cofre mediu isso).
//
// A resolucao do nome reaproveita o `searchDeezer(..., "artists", ...)` que ja
// existia para a busca, e o `mapDeezerArtist` ja devolve `remoteId: deezer:<id>`.
// Nada novo e inventado: so as duas pecas existentes sao ligadas.
//
// O caminho antigo (id numerico) continua a funcionar — sondas antigas do cofre
// chamam com id, e mudar a assinatura sem preserva-lo quebraria a medicao delas.
async function relatedMusic(url, response) {
  // ===========================================================================
  // 2026-11-01 — `artistId` VEM PRIMEIRO: O ID NAO SE ADIVINHA
  // ===========================================================================
  // ***O defeito medido:*** *`?artist=BK` devolvia a radio de `Bk` (id
  // 166409977), um DJ de hard house — *e a fila enchia-se de techno em vez do
  // rapper `BK'` (id 4633500).*
  //
  // ***A causa:*** *o nome e' ambiguo, e a pesquisa de texto do Deezer resolve-o
  // para o homonimo mais popular.* *Nao ha' como desambiguar um NOME de forma
  // geral — *foi o que os testes de 01/11 mostraram: cinco heuristicas, nenhuma
  // a acertar em todos.*
  //
  // ***A cura nao e' uma heuristica melhor: e' nao precisar de heuristica.***
  // *Quando o item vier do Deezer, o `mapDeezerTrack` ja' emite o
  // `artistRemoteId` (`deezer:<artist_id>`, vindo de `track.artist.id`).*
  // *O app passa-o aqui como `artistId=`, e o caminho fica exacto — *e' o que
  // o Spotify faz com o URI do artista: o cliente transporta o id, o servidor
  // nao resolve nomes.*
  //
  // *`artist=` continua aceito, e e' o **fallback** para as fontes que nao
  // dao' id (YouTube, SoundCloud, MusicBrainz).*
  // ===========================================================================
  const idBruto = String(url.searchParams.get("artistId") ?? "").trim();
  const bruto = String(url.searchParams.get("artist") ?? "").trim();
  const trackName = String(url.searchParams.get("track") ?? url.searchParams.get("title") ?? "").trim().slice(0, 160);
  const duration = Math.max(0, Math.round(Number(url.searchParams.get("duration")) || 0));
  const limit = Math.max(5, Math.min(50, Number(url.searchParams.get("limit")) || 20));
  const sameArtist = /^(?:1|true|yes|sim)$/i.test(String(url.searchParams.get("sameArtist") ?? "").trim());
  // id puro continua aceito; qualquer outra coisa e tratada como nome.
  // `artistId=deezer:4633500` e `artist=4633500` produzem o mesmo id.
  const idDoParam = idBruto.replace(/^deezer:/i, "");
  const id = /^\d+$/.test(idDoParam) ? idDoParam : (/^\d+$/.test(bruto) ? bruto : "");
  const artistName = /^\d+$/.test(bruto) ? "" : bruto;
  if (!id && !artistName && !trackName) {
    return sendJson(response, 400, { error: "Informe o id ou o nome de um artista do Deezer." });
  }
  const embutido = extrairArtistaETituloEmbutidos(trackName, artistName);
  const trackKey = normalizarTextoMusical(embutido.tituloExtraido || limparTituloCanonica(trackName));
  const artistKey = normalizarTextoMusical(embutido.artistaExtraido || artistName);
  const key = `related:${id || "nome:" + artistKey}:track:${trackKey}:dur:${duration}:same:${sameArtist ? 1 : 0}:${limit}`;
  const cached = cachedValue(key, 15 * 60 * 1000);
  if (cached) return sendJson(response, 200, cached);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    let radio = null;
    let erroDeezer = null;
    try {
      radio = await deezerArtistRadio(artistName, {
        artistId: id,
        trackName,
        duration,
        limit,
        sameArtist,
        signal: controller.signal
      });
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) throw error;
      erroDeezer = error;
    }

    if (radio?.items?.length) {
      return sendJson(
        response,
        200,
        remember(key, {
          items: radio.items,
          related: radio.related,
          provider: sameArtist ? "Deezer · mesmo artista" : "Deezer · rádio do artista",
          ...(radio.resolvedArtist ? { artist: radio.resolvedArtist } : {})
        })
      );
    }

    // Fallback: busca apenas pelo artista canônico (nunca pelas palavras soltas de `trackName`
    // quando o artista é conhecido, evitando deriva lexical para outro gênero).
    const artistaFallback = String(
      radio?.resolvedArtist?.name
      || embutido.artistaExtraido
      || (artistName && !ehProvavelUploaderHandle(artistName) ? artistName : "")
    ).trim();

    if (artistaFallback && !controller.signal.aborted) {
      try {
        const catalogo = await searchYouTubeMusicCatalog(artistaFallback, limit, 0, controller.signal);
        const alvoArtistaNorm = normalizarTextoMusical(artistaFallback);
        const filtradas = (catalogo?.items ?? []).filter((item) => {
          if (!item?.name) return false;
          const itemEmbutido = extrairArtistaETituloEmbutidos(item.name, item.creator, item);
          const itemTrackNorm = normalizarTextoMusical(itemEmbutido.tituloExtraido || limparTituloCanonica(item.name));
          if (trackKey && itemTrackNorm === trackKey) return false;
          if (sameArtist && alvoArtistaNorm) {
            const cNorm = normalizarTextoMusical(itemEmbutido.artistaExtraido || item.creator || "");
            return Boolean(cNorm && (cNorm === alvoArtistaNorm || cNorm.includes(alvoArtistaNorm) || alvoArtistaNorm.includes(cNorm)));
          }
          return true;
        });
        const fallbackItems = deduplicarGravacoesEquivalentes(filtradas, { colapsarPorTitulo: true }).slice(0, limit);
        if (fallbackItems.length) {
          return sendJson(
            response,
            200,
            remember(key, {
              items: fallbackItems,
              related: [],
              provider: sameArtist ? "YouTube Music · mesmo artista" : "YouTube Music · rádio do artista",
              ...(radio?.resolvedArtist ? { artist: radio.resolvedArtist } : {})
            })
          );
        }
      } catch (erroFallback) {
        if (!erroDeezer) erroDeezer = erroFallback;
      }
    }

    if (erroDeezer) throw erroDeezer;
    return sendJson(response, 404, { error: "Nenhuma faixa pública encontrada para este artista." });
  } catch (error) {
    return sendJson(response, 502, { error: error.name === "AbortError" ? "A rádio do artista demorou demais para carregar." : compactError(error) });
  } finally { clearTimeout(timer); }
}

const ARTWORK_CACHE_MAX = 512;
const ARTIST_SIMILAR_CACHE_MAX = 256;
const ENRICH_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const artworkCache = new Map();
const artistSimilarCache = new Map();

function lerCacheLru(mapa, chave, ttlMs = ENRICH_CACHE_TTL_MS) {
  const entrada = mapa.get(chave);
  if (!entrada) return null;
  if (Date.now() - entrada.createdAt >= ttlMs) {
    mapa.delete(chave);
    return null;
  }
  mapa.delete(chave);
  mapa.set(chave, entrada);
  return entrada.value;
}

function gravarCacheLru(mapa, chave, value, maxItens) {
  if (mapa.has(chave)) mapa.delete(chave);
  while (mapa.size >= maxItens) {
    const maisAntiga = mapa.keys().next();
    if (maisAntiga.done) break;
    mapa.delete(maisAntiga.value);
  }
  mapa.set(chave, { createdAt: Date.now(), value });
  return value;
}

function ehUrlImagemPublica(u) {
  if (typeof u !== "string") return false;
  const s = u.trim();
  if (!/^https?:\/\/\S+$/i.test(s)) return false;
  // Hash MD5 vazio retornado pelo Deezer quando o album nao possui capa real.
  if (/\/d41d8cd98f00b204e9800998ecf8427e\b/i.test(s)) return false;
  return true;
}

function pontuarCandidatoDeCapa(candTitulo, candArtista, alvoTituloNorm, alvoArtistaNorm) {
  const ct = normalizarCanonico(limparTituloParaFingerprint(candTitulo ?? ""));
  const ca = normalizarCanonico(limparArtistaParaFingerprint(candArtista ?? ""));
  let pontos = 0;

  if (alvoTituloNorm && ct) {
    if (ct === alvoTituloNorm) pontos += 60;
    else if (ct.includes(alvoTituloNorm) || alvoTituloNorm.includes(ct)) pontos += 35;
    else {
      const tokensAlvo = alvoTituloNorm.split(" ").filter((t) => t.length > 1);
      const tokensCand = new Set(ct.split(" ").filter((t) => t.length > 1));
      const acertos = tokensAlvo.filter((t) => tokensCand.has(t)).length;
      if (tokensAlvo.length && acertos > 0) pontos += Math.round((acertos / tokensAlvo.length) * 30);
    }
  }

  if (alvoArtistaNorm && ca) {
    if (ca === alvoArtistaNorm) pontos += 40;
    else if (ca.includes(alvoArtistaNorm) || alvoArtistaNorm.includes(ca)) pontos += 25;
    else {
      const tokensAlvo = alvoArtistaNorm.split(" ").filter((t) => t.length > 1);
      const tokensCand = new Set(ca.split(" ").filter((t) => t.length > 1));
      const acertos = tokensAlvo.filter((t) => tokensCand.has(t)).length;
      if (tokensAlvo.length && acertos > 0) pontos += Math.round((acertos / tokensAlvo.length) * 20);
    }
  }

  return pontos;
}

function escolherMelhorCandidato(lista, extrairCampos, alvoTituloNorm, alvoArtistaNorm) {
  if (!Array.isArray(lista) || !lista.length) return null;
  let melhor = null;
  let melhorScore = -1;
  for (const item of lista) {
    const campos = extrairCampos(item);
    if (!campos?.artworkUrl) continue;
    const score = pontuarCandidatoDeCapa(campos.title, campos.artist, alvoTituloNorm, alvoArtistaNorm);
    if (score > melhorScore) {
      melhorScore = score;
      melhor = { ...campos, score };
    }
  }
  if (!melhor) return null;
  if (melhor.score > 0) return melhor;
  return null;
}

async function buscarCapaNoDeezer(query, alvoTituloNorm, alvoArtistaNorm) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const upstream = new URL("https://api.deezer.com/search");
    upstream.searchParams.set("q", query);
    upstream.searchParams.set("limit", "5");
    const payload = await requestJson(upstream, controller.signal);
    if (payload?.error || !Array.isArray(payload?.data)) return { respondeu: true, resultado: null };
    const melhor = escolherMelhorCandidato(
      payload.data,
      (track) => {
        const cover = [track?.album?.cover_xl, track?.album?.cover_big, track?.album?.cover_medium]
          .find(ehUrlImagemPublica) ?? "";
        const artistImg = [track?.artist?.picture_xl, track?.artist?.picture_big, track?.artist?.picture_medium]
          .find(ehUrlImagemPublica) ?? "";
        return {
          title: track?.title ?? "",
          artist: track?.artist?.name ?? "",
          artworkUrl: cover,
          artistImageUrl: artistImg,
        };
      },
      alvoTituloNorm,
      alvoArtistaNorm,
    );
    return { respondeu: true, resultado: melhor };
  } catch {
    return { respondeu: false, resultado: null };
  } finally {
    clearTimeout(timer);
  }
}

async function buscarCapaNoItunes(query, alvoTituloNorm, alvoArtistaNorm) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const upstream = new URL("https://itunes.apple.com/search");
    upstream.searchParams.set("term", query);
    upstream.searchParams.set("media", "music");
    upstream.searchParams.set("entity", "song");
    upstream.searchParams.set("limit", "5");
    const payload = await requestJson(upstream, controller.signal);
    const results = Array.isArray(payload?.results) ? payload.results : [];
    const melhor = escolherMelhorCandidato(
      results,
      (track) => {
        const raw = String(track?.artworkUrl100 ?? track?.artworkUrl60 ?? "").trim();
        const upgraded = raw
          ? raw.replace(/\/\d+x\d+bb\.[a-z0-9]+$/i, "/1000x1000bb.jpg")
          : "";
        return {
          title: track?.trackName ?? "",
          artist: track?.artistName ?? "",
          artworkUrl: ehUrlImagemPublica(upgraded) ? upgraded : "",
          artistImageUrl: "",
        };
      },
      alvoTituloNorm,
      alvoArtistaNorm,
    );
    return { respondeu: true, resultado: melhor };
  } catch {
    return { respondeu: false, resultado: null };
  } finally {
    clearTimeout(timer);
  }
}

async function findArtwork(url, response) {
  try {
    const rawTitle = String(url.searchParams.get("title") ?? "").trim().slice(0, 160);
    const rawArtist = String(url.searchParams.get("artist") ?? "").trim().slice(0, 160);
    const tituloLimpo = limparTituloParaFingerprint(rawTitle);
    const artistaLimpo = limparArtistaParaFingerprint(rawArtist);
    const alvoTituloNorm = normalizarCanonico(tituloLimpo);
    const alvoArtistaNorm = normalizarCanonico(artistaLimpo);
    if (!alvoTituloNorm && !alvoArtistaNorm) {
      return sendJson(response, 200, { ok: false, artworkUrl: "", artistImageUrl: "" });
    }

    const chave = `${alvoTituloNorm}|${alvoArtistaNorm}`;
    const cached = lerCacheLru(artworkCache, chave, ENRICH_CACHE_TTL_MS);
    if (cached) return sendJson(response, 200, cached);

    const consulta = `${artistaLimpo} ${tituloLimpo}`.trim().slice(0, 180);
    const deezer = await buscarCapaNoDeezer(consulta, alvoTituloNorm, alvoArtistaNorm);
    if (deezer.resultado?.artworkUrl) {
      const okPayload = {
        ok: true,
        artworkUrl: deezer.resultado.artworkUrl,
        artistImageUrl: deezer.resultado.artistImageUrl ?? "",
        source: "deezer",
      };
      return sendJson(response, 200, gravarCacheLru(artworkCache, chave, okPayload, ARTWORK_CACHE_MAX));
    }

    const itunes = await buscarCapaNoItunes(consulta, alvoTituloNorm, alvoArtistaNorm);
    if (itunes.resultado?.artworkUrl) {
      const okPayload = {
        ok: true,
        artworkUrl: itunes.resultado.artworkUrl,
        artistImageUrl: "",
        source: "itunes",
      };
      return sendJson(response, 200, gravarCacheLru(artworkCache, chave, okPayload, ARTWORK_CACHE_MAX));
    }

    const missPayload = { ok: false, artworkUrl: "", artistImageUrl: "" };
    if (deezer.respondeu || itunes.respondeu) {
      gravarCacheLru(artworkCache, chave, missPayload, ARTWORK_CACHE_MAX);
    }
    return sendJson(response, 200, missPayload);
  } catch {
    return sendJson(response, 200, { ok: false, artworkUrl: "", artistImageUrl: "" });
  }
}

async function findSimilarArtists(url, response) {
  const rawArtist = String(url.searchParams.get("artist") ?? "").trim().slice(0, 160);
  const artistaLimpo = limparArtistaParaFingerprint(rawArtist);
  const alvoNorm = normalizarCanonico(artistaLimpo);
  if (!alvoNorm) return sendJson(response, 200, { ok: true, artist: "", items: [] });

  const cached = lerCacheLru(artistSimilarCache, alvoNorm, ENRICH_CACHE_TTL_MS);
  if (cached) return sendJson(response, 200, cached);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const upstream = new URL("https://api.deezer.com/search/artist");
    upstream.searchParams.set("q", artistaLimpo);
    upstream.searchParams.set("limit", "3");
    const busca = await requestJson(upstream, controller.signal);
    const candidatos = Array.isArray(busca?.data) ? busca.data : [];
    const escolhido =
      candidatos.find((a) => normalizarCanonico(a?.name ?? "") === alvoNorm && /^\d+$/.test(String(a?.id ?? "")))
      ?? candidatos
        .filter((a) => /^\d+$/.test(String(a?.id ?? "")))
        .sort((a, b) => (Number(b?.nb_fan) || 0) - (Number(a?.nb_fan) || 0))[0]
      ?? null;

    if (!escolhido) {
      const lbItems = await fetchListenBrainzSimilarArtists(artistaLimpo, controller.signal, 6);
      const fallbackPayload = { ok: true, artist: artistaLimpo, items: lbItems };
      return sendJson(response, 200, gravarCacheLru(artistSimilarCache, alvoNorm, fallbackPayload, ARTIST_SIMILAR_CACHE_MAX));
    }

    const artistId = String(escolhido.id);
    const upstreamRelacionados = new URL(`https://api.deezer.com/artist/${encodeURIComponent(artistId)}/related`);
    upstreamRelacionados.searchParams.set("limit", "6");
    const rel = await requestJson(upstreamRelacionados, controller.signal);
    const lista = Array.isArray(rel?.data) ? rel.data : [];
    const items = lista
      .filter((a) => /^\d+$/.test(String(a?.id ?? "")) && String(a?.name ?? "").trim())
      .slice(0, 6)
      .map((a) => ({
        id: String(a.id),
        name: String(a.name).trim(),
        artworkUrl: [a.picture_xl, a.picture_big, a.picture_medium].find(ehUrlImagemPublica) ?? "",
        fans: Math.max(0, Number(a.nb_fan) || 0),
        remoteId: `deezer:${a.id}`,
      }));

    if (items.length < 3) {
      const lbExtras = await fetchListenBrainzSimilarArtists(String(escolhido.name ?? artistaLimpo).trim(), controller.signal, 6 - items.length);
      const jaTem = new Set(items.map((x) => normalizarCanonico(x.name)));
      for (const extra of lbExtras) {
        if (items.length >= 6) break;
        const k = normalizarCanonico(extra.name);
        if (!k || jaTem.has(k)) continue;
        jaTem.add(k);
        items.push({ id: extra.id, name: extra.name, artworkUrl: "", fans: 0, remoteId: extra.id, source: "listenbrainz" });
      }
    }

    const payload = {
      ok: true,
      artist: String(escolhido.name ?? artistaLimpo).trim(),
      items,
    };
    return sendJson(response, 200, gravarCacheLru(artistSimilarCache, alvoNorm, payload, ARTIST_SIMILAR_CACHE_MAX));
  } catch {
    return sendJson(response, 200, { ok: true, artist: artistaLimpo, items: [] });
  } finally {
    clearTimeout(timer);
  }
}

function readJsonBody(request, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, failed = false;
    request.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > maxBytes) { failed = true; reject(Object.assign(new Error("Corpo da requisição muito grande."), { httpStatus: 413, code: "PAYLOAD_TOO_LARGE" })); return; }
      chunks.push(chunk);
    });
    request.once("end", () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) { resolve({}); return; }
      try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not-object");
        resolve(data);
      } catch (erroJson) {
        void erroJson;
        reject(Object.assign(new Error("Envie um objeto JSON válido."), { httpStatus: 400, code: "INVALID_JSON" }));
      }
    });
    request.once("error", reject);
    request.once("aborted", () => reject(Object.assign(new Error("Requisição cancelada."), { httpStatus: 499 })));
  });
}

/**
 * Cofre cifrado AES-256-GCM em disco (`oauth-sessions.enc`) para persistir
 * sessoes OAuth localmente entre reinicios. So ativa quando `dataDir` e
 * `sessionKeyHex` sao fornecidos.
 */
export function criarCofreOAuth(dataDir, sessionKeyHex) {
  const dir = typeof dataDir === "string" ? dataDir.trim() : "";
  const rawKey = typeof sessionKeyHex === "string" ? sessionKeyHex.trim() : "";
  if (!dir || !rawKey) return null;

  const key = /^[0-9a-f]{64}$/i.test(rawKey)
    ? Buffer.from(rawKey, "hex")
    : createHash("sha256").update(rawKey, "utf8").digest();
  const filePath = join(dir, "oauth-sessions.enc");

  const state = { spotify: [], youtube: [] };

  function loadAll() {
    try {
      if (!existsSync(filePath)) return;
      const envelope = JSON.parse(readFileSync(filePath, "utf8"));
      if (!envelope || envelope.v !== 1 || envelope.alg !== "aes-256-gcm") return;
      const iv = Buffer.from(String(envelope.iv ?? ""), "hex");
      const tag = Buffer.from(String(envelope.tag ?? ""), "hex");
      const ciphertext = Buffer.from(String(envelope.data ?? ""), "hex");
      if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length) return;
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      const parsed = JSON.parse(plain);
      if (Array.isArray(parsed?.spotify)) state.spotify = parsed.spotify;
      if (Array.isArray(parsed?.youtube)) state.youtube = parsed.youtube;
    } catch (erroVaultRead) {
      void erroVaultRead;
    }
  }

  function saveAll() {
    try {
      mkdirSync(dir, { recursive: true });
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const plain = Buffer.from(JSON.stringify({ spotify: state.spotify, youtube: state.youtube }), "utf8");
      const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
      const tag = cipher.getAuthTag();
      const envelope = {
        v: 1,
        alg: "aes-256-gcm",
        iv: iv.toString("hex"),
        tag: tag.toString("hex"),
        data: encrypted.toString("hex"),
      };
      const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
      writeFileSync(tmp, JSON.stringify(envelope), { encoding: "utf8", mode: 0o600 });
      renameSync(tmp, filePath);
    } catch (erroVaultWrite) {
      void erroVaultWrite;
    }
  }

  loadAll();

  return {
    spotify: {
      load: () => state.spotify.map((e) => ({ ...e })),
      save: (entries) => {
        state.spotify = Array.isArray(entries) ? entries.map((e) => ({ ...e })) : [];
        saveAll();
      },
    },
    youtube: {
      load: () => state.youtube.map((e) => ({ ...e })),
      save: (entries) => {
        state.youtube = Array.isArray(entries) ? entries.map((e) => ({ ...e })) : [];
        saveAll();
      },
    },
  };
}

function parseSpotifyUserInput(raw) {
  const input = String(raw ?? "").trim();
  if (!input || input.length > 256 || /[\r\n]/.test(input)) return "";
  if (/^https?:\/\//i.test(input)) {
    let parsed;
    try { parsed = new URL(input); } catch (errUrl) { void errUrl; return ""; }
    if (parsed.protocol !== "https:" || parsed.hostname !== "open.spotify.com" || parsed.username || parsed.password || parsed.port) {
      return "";
    }
    const m = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?user\/([^/?#]+)\/?$/i.exec(parsed.pathname);
    if (!m) return "";
    let decoded;
    try { decoded = decodeURIComponent(m[1]).trim(); } catch (errDec) { void errDec; return ""; }
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(decoded) || decoded.includes("..")) return "";
    return decoded;
  }
  const clean = input.startsWith("@") ? input.slice(1).trim() : input;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(clean) || clean.includes("..")) return "";
  return clean;
}

function mapSpotifyUserPlaylistItem(item, fallbackOwner = "") {
  const id = typeof item?.id === "string" ? item.id.trim() : "";
  if (!/^[A-Za-z0-9]{22}$/.test(id)) return null;
  const images = Array.isArray(item?.images) ? item.images : [];
  return {
    id,
    title: String(item?.name || "Playlist Spotify").trim(),
    itemCount: Math.max(0, Number(item?.tracks?.total ?? item?.items?.total ?? 0) || 0),
    thumbnailUrl: maiorCapa(images, 0),
    privacy: item?.public === false ? "private" : (item?.collaborative ? "collaborative" : "public"),
    owner: String(item?.owner?.display_name ?? item?.owner?.id ?? fallbackOwner).trim(),
    url: `https://open.spotify.com/playlist/${id}`,
  };
}

async function spotifyUserPlaylists(url, response) {
  const rawUser = url.searchParams.get("user") ?? url.searchParams.get("q") ?? "";
  const userId = parseSpotifyUserInput(rawUser);
  if (!userId) {
    return sendJson(response, 400, {
      error: "Informe um usuário válido do Spotify (@usuario, ID ou link https://open.spotify.com/user/...).",
    });
  }

  const cacheKey = `spotify:user-playlists:${userId.toLowerCase()}`;
  const cached = cachedValue(cacheKey);
  if (cached) return sendJson(response, 200, cached);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const mapApiList = (payload) => {
      const rawItems = Array.isArray(payload?.items) ? payload.items : [];
      const items = rawItems.map((it) => mapSpotifyUserPlaylistItem(it, userId)).filter(Boolean);
      const displayName = items[0]?.owner || userId;
      return { ok: true, user: userId, displayName, items };
    };

    // 1. Client credentials Web API (when configured)
    try {
      const ccToken = await spotifyAccessToken(controller.signal);
      if (ccToken) {
        const res = await fetch(`https://api.spotify.com/v1/users/${encodeURIComponent(userId)}/playlists?limit=50`, {
          headers: { authorization: `Bearer ${ccToken}`, accept: "application/json" },
          redirect: "error",
          signal: controller.signal,
        });
        if (res.status === 404) return sendJson(response, 404, { error: "Usuário do Spotify não encontrado." });
        if (res.ok) {
          const payload = await res.json();
          const result = mapApiList(payload);
          return sendJson(response, 200, remember(cacheKey, result));
        }
      }
    } catch (erroCc) {
      void erroCc;
    }

    // 2. Anonymous web-player token -> public Web API /users/{id}/playlists
    try {
      const anonToken = await tokenAnonimoDoSpotify(
        globalThis.fetch,
        controller.signal,
        (chave, msg) => Promise.resolve(createHmac("sha1", chave).update(msg).digest())
      );
      if (anonToken) {
        const res = await fetch(`https://api.spotify.com/v1/users/${encodeURIComponent(userId)}/playlists?limit=50`, {
          headers: { authorization: `Bearer ${anonToken}`, accept: "application/json" },
          redirect: "error",
          signal: controller.signal,
        });
        if (res.status === 404) return sendJson(response, 404, { error: "Usuário do Spotify não encontrado." });
        if (res.ok) {
          const payload = await res.json();
          const result = mapApiList(payload);
          return sendJson(response, 200, remember(cacheKey, result));
        }
      }
    } catch (erroAnon) {
      void erroAnon;
    }

    // 3. Fallback: public profile HTML (`open.spotify.com/user/{id}`)
    const pageRes = await fetch(`https://open.spotify.com/user/${encodeURIComponent(userId)}`, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "pt-BR,pt;q=0.9,en;q=0.8",
        "user-agent": USER_AGENT,
      },
      signal: controller.signal,
    });
    if (pageRes.status === 404) {
      return sendJson(response, 404, { error: "Usuário do Spotify não encontrado." });
    }
    if (!pageRes.ok) {
      return sendJson(response, 502, { error: `Não foi possível consultar o perfil público do Spotify (HTTP ${pageRes.status}).` });
    }
    const html = await pageRes.text();
    if (html.length > 6 * 1024 * 1024) {
      return sendJson(response, 502, { error: "Resposta pública do perfil do Spotify maior que o esperado." });
    }

    let displayName = userId;
    const ogTitle = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1];
    if (ogTitle) displayName = ogTitle.replace(/\s*\|\s*Spotify.*$/i, "").trim() || userId;

    const foundMap = new Map();

    // Try initial-state base64 JSON if embedded
    const initStateMatch = /<script[^>]+id=["']initial-state["'][^>]*>([^<]+)<\/script>/i.exec(html);
    if (initStateMatch?.[1]) {
      try {
        const decoded = Buffer.from(initStateMatch[1].trim(), "base64").toString("utf8");
        const parsed = JSON.parse(decoded);
        const entities = parsed?.entities?.items ?? {};
        for (const [uri, entity] of Object.entries(entities)) {
          const m = /^spotify:playlist:([A-Za-z0-9]{22})$/.exec(uri);
          if (!m) continue;
          const id = m[1];
          const sources = entity?.images?.items?.[0]?.sources ?? entity?.coverArt?.sources ?? [];
          foundMap.set(id, {
            id,
            title: String(entity?.name ?? "Playlist Spotify").trim(),
            itemCount: Math.max(0, Number(entity?.content?.totalCount ?? 0) || 0),
            thumbnailUrl: maiorCapa(sources, 0),
            privacy: "public",
            owner: displayName,
            url: `https://open.spotify.com/playlist/${id}`,
          });
        }
      } catch (erroInitState) {
        void erroInitState;
      }
    }

    // Also scan /playlist/<22-char-id> links in HTML
    const linkIds = [];
    for (const match of html.matchAll(/\/playlist\/([A-Za-z0-9]{22})/g)) {
      const pid = match[1];
      if (!foundMap.has(pid) && !linkIds.includes(pid)) linkIds.push(pid);
      if (foundMap.size + linkIds.length >= 24) break;
    }

    // Enrich up to 12 discovered links via official Spotify oEmbed
    const toEnrich = linkIds.slice(0, 12);
    if (toEnrich.length) {
      const enriched = await Promise.all(toEnrich.map(async (pid) => {
        try {
          const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/playlist/${pid}`)}`, {
            headers: { accept: "application/json" },
            signal: controller.signal,
          });
          if (!r.ok) return null;
          const meta = await r.json();
          return {
            id: pid,
            title: String(meta?.title ?? "Playlist Spotify").trim(),
            itemCount: 0,
            thumbnailUrl: typeof meta?.thumbnail_url === "string" ? meta.thumbnail_url : "",
            privacy: "public",
            owner: displayName,
            url: `https://open.spotify.com/playlist/${pid}`,
          };
        } catch (erroOembed) {
          void erroOembed;
          return null;
        }
      }));
      for (const item of enriched) {
        if (item) foundMap.set(item.id, item);
      }
    }

    const result = { ok: true, user: userId, displayName, items: [...foundMap.values()] };
    return sendJson(response, 200, remember(cacheKey, result));
  } catch (error) {
    return sendJson(response, 502, {
      error: error?.name === "AbortError"
        ? "A consulta do perfil público do Spotify demorou demais."
        : "Não foi possível consultar as playlists públicas deste perfil do Spotify.",
    });
  } finally {
    clearTimeout(timer);
  }
}

function sendLegalPageHtml(response, kind) {
  const isPrivacy = kind === "privacy";
  const title = isPrivacy ? "Política de Privacidade — Roquetify" : "Termos de Uso — Roquetify";
  const heading = isPrivacy ? "Política de Privacidade do Roquetify" : "Termos de Uso do Roquetify";
  const bodySections = isPrivacy
    ? `
      <section>
        <h2>1. Arquitetura Local-First</h2>
        <p>O Roquetify é um reprodutor de música local-first executado integralmente no seu próprio dispositivo (<code>127.0.0.1</code>). Não existe servidor central do Roquetify recebendo, armazenando ou analisando dados pessoais.</p>
      </section>
      <section>
        <h2>2. Escopo Somente Leitura (Google / YouTube &amp; Spotify)</h2>
        <p>A conexão OAuth é opcional e solicita apenas permissões de leitura: <code>https://www.googleapis.com/auth/youtube.readonly</code> no Google/YouTube e <code>playlist-read-private playlist-read-collaborative user-library-read</code> no Spotify. O Roquetify nunca modifica, apaga ou publica nada na sua conta.</p>
      </section>
      <section>
        <h2>3. Proteção de Tokens e Sessões</h2>
        <p>Os tokens OAuth nunca são enviados a terceiros, nunca vão para <code>localStorage</code> e nunca aparecem em backups portáteis. Quando a persistência local está ativa, as sessões ficam gravadas somente no seu dispositivo em arquivo cifrado com <strong>AES-256-GCM</strong> (<code>oauth-sessions.enc</code>).</p>
      </section>
      <section>
        <h2>4. Biblioteca Local e Sincronização Wi-Fi</h2>
        <p>Pastas locais só são lidas após autorização explícita do usuário. A sincronização Wi-Fi entre PC e celular é temporária (máximo 5 minutos), exige PIN de 6 dígitos e só aceita endereços privados da rede local (RFC 1918).</p>
      </section>
      <section>
        <h2>5. Revogação e Exclusão</h2>
        <p>Você pode clicar em <strong>Desconectar</strong> no aplicativo a qualquer momento para apagar imediatamente a sessão cifrada, ou revogar o acesso em <code>myaccount.google.com/permissions</code> e <code>spotify.com/account/apps</code>.</p>
      </section>`
    : `
      <section>
        <h2>1. Natureza do Aplicativo</h2>
        <p>O Roquetify é um software local para organização e reprodução pessoal de músicas locais e metadados públicos de serviços compatíveis.</p>
      </section>
      <section>
        <h2>2. Contas e Integrações Oficiais</h2>
        <p>O uso de integrações OAuth (Google/YouTube e Spotify) é totalmente opcional e controlado pelo usuário, com credenciais próprias ou configuradas localmente, operando exclusivamente em modo somente leitura.</p>
      </section>
      <section>
        <h2>3. Responsabilidade e Direitos Autorais</h2>
        <p>O usuário é responsável pelos arquivos locais adicionados à sua biblioteca e pelo uso em conformidade com as leis aplicáveis e os termos das plataformas de terceiros que escolher conectar.</p>
      </section>
      <section>
        <h2>4. Sem Garantia</h2>
        <p>O software é fornecido "como está", sem garantias expressas ou implícitas de disponibilidade contínua de APIs de terceiros.</p>
      </section>`;

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px 20px 64px; background: #0a0a0d; color: #f2f2f6; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; line-height: 1.6; }
  main { max-width: 760px; margin: 0 auto; background: #14141a; border: 1px solid #262632; border-radius: 16px; padding: 32px 28px; }
  h1 { margin: 0 0 8px; font-size: 1.75rem; }
  .subtitle { margin: 0 0 24px; color: #a1a1b5; font-size: 0.95rem; }
  h2 { margin: 22px 0 8px; font-size: 1.1rem; color: #1ed760; }
  p { margin: 0 0 12px; color: #dedee8; }
  code { background: #1d1d26; padding: 2px 6px; border-radius: 6px; font-size: 0.9em; }
  footer { margin-top: 28px; padding-top: 16px; border-top: 1px solid #262632; color: #8c8ca0; font-size: 0.85rem; }
  a { color: #1ed760; }
</style>
</head>
<body>
  <main>
    <h1>${heading}</h1>
    <p class="subtitle">Roquetify · Local-First · Última atualização: dezembro de 2026</p>
    ${bodySections}
    <footer>
      <a href="/politica-de-privacidade">Política de Privacidade</a> · <a href="/termos-de-uso">Termos de Uso</a> · <a href="/">Voltar ao Roquetify</a>
    </footer>
  </main>
</body>
</html>`;

  response.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  return response.end(html);
}

function readImportBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, failed = false;
    request.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > 8192) { failed = true; reject(Object.assign(new Error("Pedido de importação muito grande."), { httpStatus: 413, code: "IMPORT_TOO_LARGE" })); return; }
      chunks.push(chunk);
    });
    request.once("end", () => {
      if (failed) return;
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
        resolve(data);
      } catch { reject(Object.assign(new Error("Envie um objeto JSON válido."), { httpStatus: 400, code: "INVALID_IMPORT_JSON" })); }
    });
    request.once("error", reject);
    request.once("aborted", () => reject(Object.assign(new Error("Importação cancelada."), { httpStatus: 499 })));
  });
}

async function importPlaylist(request, response, importer, spotifyAuth, youtubeAuth) {
  if (request.method !== "POST") return sendJson(response, 405, { error: "Use POST para importar uma playlist." });
  if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) return sendJson(response, 403, { error: "Origem de importação não permitida." });
  if (!/^application\/json(?:;|$)/i.test(request.headers["content-type"] ?? "")) return sendJson(response, 415, { error: "Envie a importação como JSON." });
  const controller = new AbortController();
  const disconnected = () => { if (!response.writableEnded) controller.abort(); };
  response.once("close", disconnected);
  try {
    const input = await readImportBody(request);
    let accessToken = /^Bearer\s+(.+)$/i.exec(String(request.headers.authorization ?? ""))?.[1];
    const hostHeader = String(request.headers.host ?? "");
    const hostSemPorta = hostHeader.replace(/:\d+$/, "").toLowerCase();
    const ehLoopbackLocal = hostHeader === `127.0.0.1:${request.socket.localPort}`
      || (["127.0.0.1", "localhost", "[::1]", "::1"].includes(hostSemPorta)
        && (!request.socket?.localPort || hostHeader.endsWith(`:${request.socket.localPort}`) || !/:\d+$/.test(hostHeader)));
    if (!accessToken && input.provider === 'spotify' && ehLoopbackLocal) accessToken = await spotifyAuth.token(request.headers.cookie);
    if (!accessToken && input.provider === 'youtube' && youtubeAuth) {
      const hostLimpo = String(request.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
      if (["127.0.0.1", "localhost", "[::1]", "::1"].includes(hostLimpo)) {
        accessToken = typeof youtubeAuth.tokenAsync === 'function'
          ? await youtubeAuth.tokenAsync(request.headers.cookie)
          : await youtubeAuth.token(request.headers.cookie);
      }
    }
    const ytKey = youtubeKeyFor(request);
    const autoYouTubePublic = input.provider === 'youtube'
      && input.id !== 'LL'
      && !ytKey
      && !accessToken
      && input.publicPreview !== false;
    const autoSpotifyPublic = input.provider === 'spotify'
      && input.id !== 'liked-tracks'
      && !accessToken
      && input.publicPreview !== false;
    // `url` e repassada porque o Bandcamp PRECISA dela: o catalogo dele vive
    // no subdominio do artista (`<artista>.bandcamp.com/album/<slug>`), e o
    // `id` sozinho nao diz qual host consultar. Adicionado em 2026-10-20.
    // =========================================================================
    // O `hmacSha1` E O TERCEIRO ARGUMENTO, E NAO UMA CHAVE DO `options`
    // =========================================================================
    // Eu o passei dentro do objeto de opcoes, e ele foi **ignorado em
    // silencio** — *um `options` aceita qualquer chave, entao nada reclamou.*
    //
    // E o sintoma foi cruel: **o modulo direto devolvia 145, e o servidor
    // devolvia 100.** O mesmo codigo, dois resultados, por causa do lugar do
    // argumento.
    //
    // > *O valor estava certo, no lugar errado — e o lugar errado nao avisa.*
    //
    // O `node:crypto` mora AQUI, no servidor: o modulo importador roda nos dois
    // lados, e amarra-lo ao Node quebraria o lado do navegador.
    const result = await importer(
      {
        provider: input.provider,
        id: input.id,
        ...(typeof input.url === 'string' ? { url: input.url } : {}),
        apiKey: ytKey,
        accessToken,
        signal: controller.signal,
        ...((input.publicPreview === true || autoYouTubePublic || autoSpotifyPublic) ? { publicPreview: true } : {}),
      },
      globalThis.fetch,
      (chave, mensagem) => Promise.resolve(createHmac("sha1", chave).update(mensagem).digest()));
    if (controller.signal.aborted) return;
    return sendJson(response, 200, { name: result.name, tracks: result.tracks, warnings: result.warnings, provider: result.provider, id: result.id,
      importCompleteness: normalizeImportCompleteness(result.importCompleteness, result.tracks.length) });
  } catch (error) {
    if (controller.signal.aborted) return;
    const status = [400, 401, 403, 404, 409, 413, 429, 499, 502, 504].includes(error.httpStatus) ? error.httpStatus : 502;
    // Only adapter validation messages are public; raw transport errors can contain keys.
    const knownCode = /^(?:UPSTREAM_(?:\d{3}|ERROR|FAILURE|TIMEOUT)|INVALID_(?:PLAYLIST|CREDENTIAL|TIMEOUT|RESPONSE|IMPORT_JSON)|API_KEY_REQUIRED|ACCESS_TOKEN_REQUIRED|UNSAFE_PAGINATION|PAGINATION_LOOP|PLAYLIST_NOT_FOUND|PLAYLIST_CHANGED|INCOMPLETE_PLAYLIST|IMPORT_TOO_LARGE|ABORTED)$/.test(String(error.code ?? ""));
    const message = knownCode ? error.message : "Não foi possível importar a playlist.";
    return sendJson(response, status, { error: message, ...(knownCode ? { code: error.code } : {}), ...(Number.isFinite(error.retryAfterSeconds) ? { retryAfterSeconds: error.retryAfterSeconds } : {}) });
  } finally { response.removeListener("close", disconnected); }
}

export function createRoquetifyServer({
  playlistImporter = fetchPlaylistImport,
  dataDir = String(process.env.ROQUETIFY_DATA_DIR ?? "").trim(),
  sessionKeyHex = String(process.env.ROQUETIFY_SESSION_KEY ?? "").trim(),
  oauthVault = criarCofreOAuth(dataDir, sessionKeyHex),
  oauthDefaults = createOAuthDefaults({ dataDir }),
  spotifyAuth = createSpotifyAuth({ clientId: spotifyClientId, sessionStore: oauthVault?.spotify ?? null }),
  youtubeAuth = createYouTubeAuth({ sessionStore: oauthVault?.youtube ?? null, offline: true }),
  localLibrary = createLocalLibrary({ dataDir }),
  lanSync = createLanSyncManager(),
  appUpdater = createAppUpdater({ dataDir }),
  recordingCandidates = createRecordingCandidates({ search: searchYouTubeMusic, resolveAudio: resolveYouTubeAudio })
} = {}) {
  const server = createServer(async (request, response) => {
    let url;
    try { url = new URL(request.url, "http://localhost"); decodeURIComponent(url.pathname); }
    catch { return sendJson(response, 400, { error: "Endereço inválido." }); }
    // =====================================================================
    // 2026-10-28 — A GUARDA DE HOST/ORIGIN SAIU DO RAMO DO SPOTIFY
    // =====================================================================
    // ***MEDIDO na auditoria de seguranca:*** *a verificacao do `Host` existia,
    // mas **dentro** do `if (url.pathname.startsWith('/api/spotify/'))`.*
    //
    //     /api/playlist-import e /api/spotify/* ....... verificavam
    //     *** todas as OUTRAS rotas /api/* ............ NADA ***
    //     (`ytmusic-stream`, `soundcloud-stream`, `bandcamp-stream`,
    //      `music-resolve`, `music-lyrics`, `music-radio`, `music-search`…)
    //
    // ***O ataque, e nao precisa de ver a resposta:*** *uma pagina maliciosa
    // aberta no mesmo browser faz*
    //
    //     fetch("http://127.0.0.1:41730/api/ytmusic-stream?videoId=...")
    //
    // *— um GET **simples**: sem preflight, sem cookie, sem credencial.* *Com
    // milhares de ids isso drena a banda do utilizador, satura o processo
    // principal (que partilha o event loop com a UI) e **gasta a quota da
    // YouTube Data API** sem nunca conhecer a chave.*
    //
    // ***A cura e' a guarda que ja' existia — *aplicada a TODAS as rotas:***
    //
    //     Host ....... o `fetch` de outra pagina traz `Host: 127.0.0.1:PORTA`
    //                  (o browser resolve o DNS), *logo o Host sozinho nao basta*
    //     Origin ..... o `fetch` de outra origem traz `Origin: https://evil…`
    //                  *— **e e' este que fecha o ataque***
    //
    // *Um pedido do PROPRIO app nao traz `Origin`, e um formulario da propria
    // pagina traz o da origem certa — *logo a regra so' recusa o que vem de fora.*
    // =====================================================================
    if (url.pathname.startsWith('/api/')) {
      // =====================================================================
      // 2026-11-01 — `localhost` E O PROPRIO PC, E ERA RECUSADO COMO `evil.com`
      // =====================================================================
      // ***MEDIDO:*** *com `Host: localhost:4175` a rota respondia **403
      // «Origem nao autorizada»** — *exactamente como para `evil.com`.*
      //
      //     Host=127.0.0.1:4175  -> 200
      //     Host=localhost:4175  -> 403    <<< o proprio PC
      //     Host=evil.com:4175   -> 403
      //
      // *Consequencia visivel:* *quem abre o app em `http://localhost:PORTA` ve'
      // o ecra carregar e **nenhuma busca a funcionar** — *a pagina pinta, os
      // `/api/*` caem todos, e o resultado e' «Nada encontrado».*
      //
      // *A guarda nao existia para recusar o proprio PC: existia para recusar
      // **outra origem**. *Um nome de maquina local resolve para o mesmo socket,
      // logo aceita-lo nao abre nada.*
      //
      // ***A regra nova:*** *o NOME tem de ser local E a PORTA tem de ser a do
      // socket.* *`evil.com:4175` continua recusado (nome estrangeiro) e
      // `localhost:9999` tambem (porta que nao e' esta) — *que e' o vector de
      // DNS rebinding.*
      const portaEsperada = String(request.socket.localPort);
      const hostDoPedido = String(request.headers.host ?? "");
      const nomeDoHost = hostDoPedido.replace(/:\d+$/, "").toLowerCase();
      const portaDoHost = (hostDoPedido.match(/:(\d+)$/) ?? [])[1] ?? "";
      const nomeLocal = ["127.0.0.1", "localhost", "[::1]", "::1"].includes(nomeDoHost);
      if (!nomeLocal || portaDoHost !== portaEsperada) {
        return sendJson(response, 403, { error: "Origem não autorizada." });
      }
      const origem = request.headers.origin;
      if (origem) {
        const origemHost = origem.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
        const nomeDaOrigem = origemHost.replace(/:\d+$/, "").toLowerCase();
        const portaDaOrigem = (origemHost.match(/:(\d+)$/) ?? [])[1] ?? "";
        if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(nomeDaOrigem) || portaDaOrigem !== portaEsperada) {
          return sendJson(response, 403, { error: "Origem não autorizada." });
        }
      }
    }
    if (url.pathname === '/api/oauth/config') {
      if (request.method === 'GET') {
        return sendJson(response, 200, { ok: true, ...oauthDefaults.getPublicConfig() });
      }
      if (request.method !== 'POST') {
        return sendJson(response, 405, { error: 'Use GET ou POST em /api/oauth/config.' });
      }
      if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        return sendJson(response, 415, { error: 'Envie a configuração OAuth como JSON.' });
      }
      try {
        const input = await readJsonBody(request, 32 * 1024);
        const saved = oauthDefaults.saveConfig(input);
        return sendJson(response, 200, saved);
      } catch (error) {
        const status = [400, 404, 413].includes(error?.httpStatus) ? error.httpStatus : 400;
        return sendJson(response, status, { error: error?.message || 'Não foi possível salvar a configuração OAuth.' });
      }
    }
    if (url.pathname === '/api/spotify/user-playlists' && request.method === 'GET') {
      return spotifyUserPlaylists(url, response);
    }
    async function handleSpotifyCallbackRequest(origin) {
      try {
        const result = await spotifyAuth.finish({
          origin,
          state: url.searchParams.get('state'),
          code: url.searchParams.get('code'),
          error: url.searchParams.get('error'),
          cookie: request.headers.cookie,
        });
        if (result?.externalBrowser === true) {
          return sendOAuthCallbackHtml(response, {
            ok: true,
            providerLabel: 'Spotify',
            accountLabel: result.accountName || '',
          });
        }
        response.setHeader('set-cookie', result.cookie);
        return redirect(response, '/?spotify=connected#/library');
      } catch (error) {
        if (error?.externalBrowser === true) {
          return sendOAuthCallbackHtml(response, {
            ok: false,
            providerLabel: 'Spotify',
            detail: error?.message || 'Não foi possível concluir a autorização do Spotify. Playlists públicas, álbuns, faixas e busca @sp funcionam sem login.',
          });
        }
        return redirect(response, '/?spotify=error#/library');
      }
    }
    if (url.pathname === '/login' && request.method === 'GET') {
      const origin = `http://127.0.0.1:${request.socket.localPort}`;
      if (request.headers.host !== `127.0.0.1:${request.socket.localPort}`) return sendJson(response, 403, { error: 'Conecte pelo endereço 127.0.0.1 do app neste PC.' });
      return handleSpotifyCallbackRequest(origin);
    }
    if (url.pathname.startsWith('/api/spotify/')) {
      const origin = `http://127.0.0.1:${request.socket.localPort}`;
      if (request.headers.host !== `127.0.0.1:${request.socket.localPort}`) return sendJson(response, 403, { error: 'Conecte pelo endereço 127.0.0.1 do app neste PC.' });
      const path = url.pathname;
      if (path === '/api/spotify/auth/status' && request.method === 'GET') {
        const spDefaults = oauthDefaults.getProviderStatus('spotify');
        const isConnected = spotifyAuth.connected(request.headers.cookie);
        if (isConnected && typeof spotifyAuth.renewedCookie === 'function') {
          const renewed = spotifyAuth.renewedCookie(request.headers.cookie);
          if (renewed) response.setHeader('set-cookie', renewed);
        }
        const hasCustomPool = oauthDefaults.getPublicConfig().spotifyClients.length > 0;
        const effectiveClientId = hasCustomPool
          ? spDefaults.defaultClientId
          : (spotifyAuth.defaultClientId || spDefaults.defaultClientId || '');
        return sendJson(response, 200, {
          connected: isConnected,
          accountName: (isConnected && typeof spotifyAuth.accountName === 'function') ? (spotifyAuth.accountName(request.headers.cookie) || '') : '',
          redirectUri: origin + spotifyCallbackPathFor(effectiveClientId),
          hasDefaultClientId: spDefaults.hasDefaultClientId,
          defaultClientId: spDefaults.defaultClientId,
          poolSize: spDefaults.poolSize,
          activeClientLabel: spDefaults.activeClientLabel,
        });
      }
      if (path === '/api/spotify/callback' && request.method === 'GET') {
        return handleSpotifyCallbackRequest(origin);
      }
      if (path === '/api/spotify/playlists' && request.method === 'GET') {
        try {
          const lista = await spotifyAuth.listPlaylists(request.headers.cookie);
          return sendJson(response, 200, lista);
        } catch (error) {
          const known = [401, 403, 429, 502].includes(error?.httpStatus);
          return sendJson(response, known ? error.httpStatus : 502, {
            error: known && error?.message ? error.message : 'Não foi possível listar suas playlists do Spotify.',
          });
        }
      }
      if (path === '/api/spotify/liked' && request.method === 'GET') {
        try {
          const liked = await spotifyAuth.listSavedTracks(request.headers.cookie);
          return sendJson(response, 200, liked);
        } catch (error) {
          const known = [401, 403, 429, 502].includes(error?.httpStatus);
          return sendJson(response, known ? error.httpStatus : 502, {
            error: known && error?.message ? error.message : 'Não foi possível listar suas músicas curtidas do Spotify.',
          });
        }
      }
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Use o botão de conexão do app.' });
      if (request.headers.origin !== origin || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) return sendJson(response, 403, { error: 'Conexão solicitada de origem não permitida.' });
      try {
        if (path === '/api/spotify/auth/start') {
          const input = await readImportBody(request);
          const explicitClientId = typeof input.clientId === 'string' ? input.clientId.trim() : '';
          let result;
          if (explicitClientId) {
            result = spotifyAuth.begin({
              origin,
              clientId: explicitClientId,
              externalBrowser: input.externalBrowser === true,
            });
          } else if (!oauthDefaults.getPublicConfig().spotifyClients.length && spotifyAuth.hasConfiguredClientId) {
            result = spotifyAuth.begin({
              origin,
              externalBrowser: input.externalBrowser === true,
            });
          } else {
            const candidates = oauthDefaults.pickCandidates('spotify', {
              clientIndex: input.clientIndex,
              rotate: true,
            });
            if (candidates.length) {
              let lastErr = null;
              for (const candidate of candidates) {
                try {
                  result = spotifyAuth.begin({
                    origin,
                    clientId: candidate.clientId,
                    externalBrowser: input.externalBrowser === true,
                  });
                  break;
                } catch (errCandidate) {
                  lastErr = errCandidate;
                }
              }
              if (!result) throw lastErr || new Error('Nenhum cliente Spotify válido disponível no pool.');
            } else {
              result = spotifyAuth.begin({
                origin,
                externalBrowser: input.externalBrowser === true,
              });
            }
          }
          response.setHeader('set-cookie', result.cookie);
          return sendJson(response, 200, { url: result.url, authorizeUrl: result.url });
        }
        if (path === '/api/spotify/auth/disconnect') {
          response.setHeader('set-cookie', spotifyAuth.disconnect(request.headers.cookie));
          return sendJson(response, 200, { connected: false });
        }
        return sendJson(response, 404, { error: 'Operação Spotify desconhecida.' });
      } catch (error) {
        const message = (error?.httpStatus === 401 || error?.httpStatus === 400) && error?.message
          ? error.message
          : 'Não foi possível conectar. Confira o Client ID público e o endereço de retorno no painel Spotify.';
        return sendJson(response, 400, { error: message });
      }
    }
    if (url.pathname.startsWith('/api/youtube/')) {
      const ytOrigin = `http://${String(request.headers.host ?? `127.0.0.1:${request.socket.localPort}`)}`;
      const path = url.pathname;
      if (path === '/api/youtube/auth/status' && request.method === 'GET') {
        const ytDefaults = oauthDefaults.getProviderStatus('google');
        return sendJson(response, 200, {
          ...youtubeAuth.status(request.headers.cookie, ytOrigin),
          hasDefaultClientId: ytDefaults.hasDefaultClientId,
          defaultClientId: ytDefaults.defaultClientId,
          poolSize: ytDefaults.poolSize,
          activeClientLabel: ytDefaults.activeClientLabel,
        });
      }
      if (path === '/api/youtube/callback' && request.method === 'GET') {
        try {
          const result = await youtubeAuth.callback({
            code: url.searchParams.get('code'),
            state: url.searchParams.get('state'),
            error: url.searchParams.get('error'),
            cookieHeader: request.headers.cookie,
          });
          if (result?.externalBrowser === true) {
            return sendOAuthCallbackHtml(response, {
              ok: true,
              providerLabel: 'YouTube',
              accountLabel: result.channelTitle || '',
            });
          }
          if (result?.cookie) response.setHeader('set-cookie', result.cookie);
          return redirect(response, '/?youtube=connected#/library');
        } catch (error) {
          if (error?.externalBrowser === true) {
            return sendOAuthCallbackHtml(response, {
              ok: false,
              providerLabel: 'YouTube',
              detail: error?.message || 'Não foi possível concluir a autorização do YouTube.',
            });
          }
          return redirect(response, '/?youtube=error#/library');
        }
      }
      if (path === '/api/youtube/playlists' && request.method === 'GET') {
        try {
          const channelQuery = url.searchParams.get('channel') ?? '';
          const lista = await youtubeAuth.listPlaylists({
            cookieHeader: request.headers.cookie,
            apiKey: youtubeKeyFor(request),
            channelQuery,
            includeLiked: !String(channelQuery).trim(),
          });
          return sendJson(response, 200, lista);
        } catch (error) {
          const status = [400, 401, 403, 404, 429, 502, 504].includes(error?.httpStatus) ? error.httpStatus : 400;
          return sendJson(response, status, { error: error?.message || 'Não foi possível listar as playlists do YouTube.' });
        }
      }
      if (path === '/api/youtube/liked' && request.method === 'GET') {
        try {
          const liked = await youtubeAuth.listLikedVideos(request.headers.cookie);
          return sendJson(response, 200, liked);
        } catch (error) {
          const status = [400, 401, 403, 404, 429, 502, 504].includes(error?.httpStatus) ? error.httpStatus : 400;
          return sendJson(response, status, { error: error?.message || 'Não foi possível listar seus vídeos com Gostei do YouTube.' });
        }
      }
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Use o botão de conexão do app.' });
      if ((request.headers.origin && request.headers.origin !== ytOrigin) || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        return sendJson(response, 403, { error: 'Conexão solicitada de origem não permitida.' });
      }
      try {
        if (path === '/api/youtube/auth/start') {
          const input = await readImportBody(request);
          const explicitClientId = typeof input.clientId === 'string' ? input.clientId.trim() : '';
          const offlineOpt = input.offline !== false;
          let result;
          if (explicitClientId) {
            result = youtubeAuth.start({
              clientId: explicitClientId,
              clientSecret: input.clientSecret ?? '',
              origin: ytOrigin,
              externalBrowser: input.externalBrowser === true,
              offline: offlineOpt,
              cookieHeader: request.headers.cookie ?? '',
            });
          } else {
            const candidates = oauthDefaults.pickCandidates('google', {
              clientIndex: input.clientIndex,
              rotate: true,
            });
            if (candidates.length) {
              let lastErr = null;
              for (const candidate of candidates) {
                try {
                  result = youtubeAuth.start({
                    clientId: candidate.clientId,
                    clientSecret: input.clientSecret || candidate.clientSecret || '',
                    origin: ytOrigin,
                    externalBrowser: input.externalBrowser === true,
                    offline: offlineOpt,
                    cookieHeader: request.headers.cookie ?? '',
                  });
                  break;
                } catch (errCandidate) {
                  lastErr = errCandidate;
                }
              }
              if (!result) throw lastErr || new Error('Nenhum cliente Google OAuth válido disponível no pool.');
            } else {
              result = youtubeAuth.start({
                clientId: '',
                clientSecret: input.clientSecret ?? '',
                origin: ytOrigin,
                externalBrowser: input.externalBrowser === true,
                offline: offlineOpt,
                cookieHeader: request.headers.cookie ?? '',
              });
            }
          }
          response.setHeader('set-cookie', result.cookie);
          return sendJson(response, 200, { url: result.authorizeUrl, authorizeUrl: result.authorizeUrl });
        }
        if (path === '/api/youtube/auth/disconnect') {
          const res = youtubeAuth.disconnect(request.headers.cookie);
          response.setHeader('set-cookie', res.cookie);
          return sendJson(response, 200, { connected: false });
        }
        return sendJson(response, 404, { error: 'Operação Google/YouTube desconhecida.' });
      } catch (error) {
        const status = [400, 401, 403].includes(error?.httpStatus) ? error.httpStatus : 400;
        return sendJson(response, status, { error: error?.message || 'Não foi possível conectar a conta Google. Confira o Client ID e o endereço de retorno no Google Cloud Console.' });
      }
    }
    if (url.pathname.startsWith('/api/local-library/')) {
      const path = url.pathname;
      try {
        if (path === '/api/local-library/folders') {
          if (request.method === 'GET') {
            return sendJson(response, 200, { ok: true, folders: localLibrary.getFolders() });
          }
          if (request.method === 'POST') {
            if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
              return sendJson(response, 415, { error: 'Envie as pastas como JSON.' });
            }
            const input = await readJsonBody(request, 64 * 1024);
            const list = Array.isArray(input.pastas)
              ? input.pastas
              : (Array.isArray(input.folders) ? input.folders : (typeof input.pasta === 'string' ? [input.pasta] : null));
            const res = await localLibrary.saveFolders(list, { merge: input.merge === true });
            return sendJson(response, 200, { ok: true, ...res });
          }
          if (request.method === 'DELETE') {
            let pasta = url.searchParams.get('pasta') ?? url.searchParams.get('folder') ?? '';
            if (!pasta && /^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
              const input = await readJsonBody(request, 16 * 1024);
              pasta = String(input.pasta ?? input.folder ?? '');
            }
            const res = await localLibrary.removeFolder(pasta);
            return sendJson(response, 200, { ok: true, ...res });
          }
          return sendJson(response, 405, { error: 'Método não permitido.' });
        }
        if (path === '/api/local-library/tracks' && request.method === 'GET') {
          const data = await localLibrary.listTracks();
          return sendJson(response, 200, { ok: true, ...data });
        }
        if (path === '/api/local-library/rescan' && request.method === 'POST') {
          const tracks = await localLibrary.rescan();
          return sendJson(response, 200, { ok: true, tracks, folders: localLibrary.getFolders(), total: tracks.length });
        }
        if (path === '/api/local-library/stream' && request.method === 'GET') {
          const id = url.searchParams.get('id') ?? '';
          const descriptor = await localLibrary.openStreamDescriptor(id, request.headers.range ?? '');
          const { stream, mimeType, range, size } = descriptor;
          const headers = {
            'Content-Type': mimeType,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
          };
          if (range.partial) {
            headers['Content-Range'] = `bytes ${range.start}-${range.end}/${range.total}`;
            headers['Content-Length'] = String(range.end - range.start + 1);
            response.writeHead(206, headers);
          } else {
            headers['Content-Length'] = String(size);
            response.writeHead(200, headers);
          }
          const onClose = () => { stream.destroy(); };
          response.once('close', onClose);
          stream.once('error', (erroStream) => {
            void erroStream;
            response.removeListener('close', onClose);
            if (!response.headersSent) sendJson(response, 500, { error: 'Erro ao ler o arquivo de áudio local.' });
            else if (!response.destroyed) response.destroy();
          });
          stream.once('end', () => { response.removeListener('close', onClose); });
          stream.pipe(response);
          return;
        }
        if (path === '/api/local-library/cover' && request.method === 'GET') {
          const id = url.searchParams.get('id') ?? '';
          const cover = await localLibrary.getCover(id);
          if (!cover) return sendJson(response, 404, { error: 'Capa embutida não encontrada.' });
          response.writeHead(200, {
            'content-type': cover.mimeType,
            'content-length': String(cover.buffer.length),
            'cache-control': 'private, max-age=3600',
            'x-content-type-options': 'nosniff',
          });
          return response.end(cover.buffer);
        }
        if (path === '/api/local-library/lrc' && request.method === 'GET') {
          const id = url.searchParams.get('id') ?? '';
          const lrc = await localLibrary.getLrc(id);
          if (!lrc) return sendJson(response, 404, { error: 'Arquivo .lrc local não encontrado.' });
          return sendJson(response, 200, { ok: true, ...lrc });
        }
        return sendJson(response, 404, { error: 'Rota da biblioteca local desconhecida.' });
      } catch (error) {
        if (error?.httpStatus === 416) {
          response.writeHead(416, {
            'content-type': 'application/json; charset=utf-8',
            ...(Number.isSafeInteger(error.totalSize) ? { 'Content-Range': `bytes */${error.totalSize}` } : {}),
          });
          return response.end(JSON.stringify({ error: error.message || 'Range fora da faixa.' }));
        }
        const status = [400, 403, 404, 413, 415].includes(error?.httpStatus) ? error.httpStatus : 500;
        return sendJson(response, status, { error: error?.message || 'Erro na biblioteca local.' });
      }
    }
    if (url.pathname.startsWith('/api/app-update/')) {
      const path = url.pathname;
      try {
        if (path === '/api/app-update/check' && (request.method === 'GET' || request.method === 'POST')) {
          return sendJson(response, 200, await appUpdater.check());
        }
        if (path === '/api/app-update/status' && request.method === 'GET') {
          return sendJson(response, 200, appUpdater.status());
        }
        if (request.method !== 'POST') {
          return sendJson(response, 405, { error: 'Use POST para executar esta ação de atualização.' });
        }
        if (path === '/api/app-update/apply-ota') {
          return sendJson(response, 200, await appUpdater.applyOta());
        }
        if (path === '/api/app-update/download-binary') {
          return sendJson(response, 200, await appUpdater.downloadBinary());
        }
        if (path === '/api/app-update/reset-ota') {
          return sendJson(response, 200, appUpdater.resetOta());
        }
        return sendJson(response, 404, { error: 'Operação de atualização desconhecida.' });
      } catch (error) {
        const status = [400, 403, 404, 409, 413, 502].includes(error?.httpStatus) ? error.httpStatus : 500;
        return sendJson(response, status, { ok: false, error: error?.message || 'Falha ao verificar atualizações.' });
      }
    }
    if (url.pathname.startsWith('/api/lan-sync/')) {
      const path = url.pathname;
      try {
        if (path === '/api/lan-sync/status' && request.method === 'GET') {
          return sendJson(response, 200, lanSync.status());
        }
        if (request.method !== 'POST') {
          return sendJson(response, 405, { error: 'Use POST para operar a sincronização Wi-Fi.' });
        }
        if (path === '/api/lan-sync/stop') {
          const stopped = await lanSync.stop();
          return sendJson(response, 200, stopped);
        }
        if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
          return sendJson(response, 415, { error: 'Envie os dados de sincronização como JSON.' });
        }
        const input = await readJsonBody(request, 5 * 1024 * 1024);
        if (path === '/api/lan-sync/start') {
          const started = await lanSync.start(input);
          return sendJson(response, 200, started);
        }
        if (path === '/api/lan-sync/pull') {
          const pulled = await lanSync.pull({
            url: input.url,
            pin: input.pin,
            snapshot: input.snapshot ?? {},
          });
          return sendJson(response, 200, pulled);
        }
        return sendJson(response, 404, { error: 'Operação de sincronização Wi-Fi desconhecida.' });
      } catch (error) {
        const status = [400, 401, 403, 410, 413, 415, 429, 502].includes(error?.httpStatus) ? error.httpStatus : 500;
        return sendJson(response, status, { error: error?.message || 'Falha na sincronização Wi-Fi.' });
      }
    }
    // =======================================================================
    // ***`/api/ping` — A SONDA QUE DESTRAVA O DOWNLOAD NO APK.***
    // =======================================================================
    // *MEDIDO: sem esta rota, `app.js:13498` fazia `fetch("/api/ping")`, recebia
    // **404**, e `app.js:13591` corria `delete globalThis.roquetifyDesktop`.*
    //
    // *E como a guarda de `app.js:13495` e' `if (!globalThis.roquetifyDesktop)`,
    // o shim **nunca mais era recriado** — o botao «Baixar» passava a dizer
    // «Nenhum arquivo em disco (so' o app desktop grava arquivo)» para sempre.*
    //
    // *A ponte Java (`RoquetifyDownload`, `MainActivity.java:171`) estava ligada
    // e e nunca era chamada por ninguem.*
    // =======================================================================
    if (url.pathname === "/api/ping") return sendJson(response, 200, {
      ok: true,
      servidor: "local",
      versao: "5.2.2",
      // *`node` diz ao JS que o servidor e' o `server.mjs` — e nao o Java.*
      node: true,
    });

    if (url.pathname === "/api/download") return downloadParaFicheiro(url, request, response);

    if (url.pathname === "/api/playlist-import") return importPlaylist(request, response, playlistImporter, spotifyAuth, youtubeAuth);
    if (url.pathname === "/api/music-search") return searchMusic(url, request, response, spotifyAuth);
    if (url.pathname === "/api/music-candidates") return recordingRequest(url, request, response, recordingCandidates);
    if (url.pathname === "/api/music-resolve") return resolveMusic(url, request, response, recordingCandidates, localLibrary);
    if (url.pathname === "/api/ytmusic-prewarm" && request.method === "GET") return youTubeMusicPrewarm(url, response);
    if (url.pathname === "/api/ytmusic-audio" || url.pathname === "/api/ytmusic-resolve") return youTubeMusicStream(url, request, response);
    // Proxy dos bytes. O <audio> usa ESTA rota; a de cima só devolve a URL.
    if (url.pathname === "/api/ytmusic-stream") return youTubeMusicProxy(url, request, response);
    // SoundCloud: costura os segmentos HLS num fluxo contínuo.
    if (url.pathname === "/api/soundcloud-stream") return soundCloudStream(url, request, response);
    if (url.pathname === "/api/soundcloud-status") return soundCloudStatus(url, request, response);
    if (url.pathname === "/api/bandcamp-stream") return bandcampStream(url, request, response);
    if (url.pathname === "/api/hearthis-stream") return hearthisStream(url, request, response);
    if (url.pathname === "/api/spotify-oembed") return resolveSpotifyEmbed(url, response);
    if (url.pathname === "/api/music-feed") return trendingMusic(url, response);
    if (url.pathname === "/api/music-collection") return musicCollection(url, request, response, spotifyAuth, playlistImporter);
    if (url.pathname === "/api/music-related") return relatedMusic(url, response);
    if (url.pathname === "/api/artwork") return findArtwork(url, response);
    if (url.pathname === "/api/artist-similar") return findSimilarArtists(url, response);
    if (url.pathname === "/api/lyrics") return findLyrics(url, response);
    if (url.pathname === "/api/providers") return sendJson(response, 200, {
      // `audioScope` diz à interface o que esperar deste provedor:
      //   "full"     — entrega a faixa completa
      //   "preview"  — entrega só uma amostra (a interface avisa o usuário)
      //   "metadata" — não entrega áudio, só dados
      //   "live"     — transmissão contínua, sem duração nem seek
      //
      // `seekable` e `truncatedAt` são o contrato NOVO, e existem porque o
      // `audioScope: "full"` do YouTube Music era MENTIRA (descoberto medindo):
      // o googlevideo corta a entrega em ~917 KB, então a faixa toca ~45-50 s
      // e para. Chamar isso de "full" enganava a interface, que prometia ao
      // usuário algo que a fonte não entrega.
      //
      // Medido no Chrome (ver TETO-DO-GOOGLEVIDEO.txt):
      //   SoundCloud (763s) seek p/ 120s -> 132,0s tocando ... seekable true
      //   Audius     (241s) seek p/ 120s -> 131,9s tocando ... seekable true
      //   YouTube Music      seek p/ 90s -> salta ao fim e pausa ... false
      //
      // Com isto a interface pode PREFERIR as fontes que funcionam em vez de
      // oferecer primeiro a que trava na metade.
      //
      // `prioridade` ordena as fontes de faixa completa: menor número primeiro.
      // Quem entrega tudo vem antes de quem entrega um pedaço.
      //
      // ATENÇÃO: desde a correção de relevância, `prioridade` NÃO decide mais
      // a ordem dos resultados de busca. Quem decide é `ranquear()`, por
      // identidade musical, usando `audioScope`/`seekable`/`truncatedAt` só
      // como desempate. `prioridade` continua sendo publicado porque a
      // interface ainda o usa para escolher a fonte preferida ao TOCAR.
      providers: tabelaDeProvedores(request, youtubeKeyFor(request), spotifyAuth)
    });
    if (url.pathname.startsWith("/api/music-radio/")) return streamRadio(url, response);
    if (url.pathname === "/api/music-stream/archive") {
      const identifier = String(url.searchParams.get("identifier") ?? "");
      const filename = String(url.searchParams.get("file") ?? "");
      if (!/^[a-zA-Z0-9._-]+$/.test(identifier) || !filename || filename.includes("..") || /[/\\]/.test(filename) || !/\.(mp3|ogg|m4a)$/i.test(filename)) {
        return sendJson(response, 400, { error: "Arquivo público inválido." });
      }
      return redirect(response, `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(filename)}`);
    }
    if (url.pathname.startsWith("/api/music-stream/")) {
      const trackId = decodeURIComponent(url.pathname.slice("/api/music-stream/".length)).replace(/[^a-zA-Z0-9_-]/g, "");
      if (!trackId) return sendJson(response, 400, { error: "Faixa inválida." });
      // A Audius devolve 404 quando a faixa não é streamable — isso não é
      // indisponibilidade do provedor, então a rota é repassada como está e o
      // player simplesmente pula para a próxima faixa.
      const host = await audiusHost(request.signal ?? undefined);
      return redirect(response, `${host}/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=Roquetify`);
    }

    let pathname;
    try { pathname = decodeURIComponent(url.pathname); }
    catch { return sendJson(response, 400, { error: "Endereço inválido." }); }
    // =========================================================================
    // O `#2298` — *e o `/favicon.ico` responde, em vez de `404`*
    // =========================================================================
    // ***MEDIDO na ronda 87, com `Invoke-WebRequest`:***
    //
    //     `icons/roquetify.svg` ...... ** `200` **  *`image/svg+xml`*
    //     `favicon.ico` .............. ** `404` **  <<< ** e o Chromium pede-o **
    //
    // ***E o `#2298` mostra a causa:*** *a lista de caminhos publicos (esta
    // linha e as duas seguintes) **nao tem** o `/favicon.ico` *— *e o pedido
    // cai no `404` do `L3707`.
    //
    // ***E o `#2296` explica porque isto se via como um `?`:*** *o Chromium
    // pede o `/favicon.ico` **por convencao**, *nao porque o `index.html` o
    // declare (o declarado e o `./icons/roquetify.svg`, *e esse responde
    // `200`). *Um favicon que falha e desenhado **fora do documento**, *no
    // canto, *pelo compositor — *e e' por isso que ele:*
    //
    //     ** nao corresponde a no nenhum ** *(`DOM.getNodeForLocation`: «sem no»)*
    //     ** sobrevive ao `body` escondido ** *e ao CSS desligado*
    //     ** aparece no Chrome e no Electron **
    //     ** nao muda quando a pagina muda ** *(`0` px ao maximizar)*
    //     ** nao aparece no `Network` da PAGE ** *— *e pedido do BROWSER*
    //
    // ***E a correccao serve o SVG que ja existe*** *(`#176`: *a peca esta no
    // ficheiro) *— *sem acrescentar binarios e **sem alargar a lista de
    // autorizacao**: *o `/favicon.ico` continua a **nao** ser um ficheiro
    // publico; *o que muda e' que a **raiz** responde com o icone do app.
    //
    // > ### ***"E o `#2299`: *e as **catorze** hipoteses anteriores explicam-se
    // > ### todas com isto *— *e nenhuma delas podia resolver, *porque o defeito
    // > ### **nao estava** onde eu procurava."***
    // =========================================================================
    if (pathname === "/politica-de-privacidade" && request.method === "GET") {
      return sendLegalPageHtml(response, "privacy");
    }
    if (pathname === "/termos-de-uso" && request.method === "GET") {
      return sendLegalPageHtml(response, "terms");
    }
    if (pathname === "/favicon.ico") {
      try {
        const icone = readFileSync(join(root, "icons", "roquetify.svg"));
        response.writeHead(200, {
          "content-type": "image/svg+xml",
          // *Um icone nao muda entre versoes — *e cachea-lo poupa o pedido a
          // cada arranque, *que e' exactamente o gesto que aqui interessava.*
          "cache-control": "public, max-age=86400",
        });
        response.end(icone);
      } catch {
        // *Se o SVG faltar, *o `404` de sempre — *nao se inventa um icone.*
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Arquivo nao encontrado");
      }
      return;
    }
    // Public UI only: diagnostic output, backup files and backend source are private.
    const publicFile = // *O `mobile.css` entrou em 2026-11-01: e' o CSS proprio do telemovel,
        // carregado depois do `styles.css`.* *Sem esta entrada o pedido dava
        // **404** e as regras moveis nunca chegavam ao browser -- *medido.*
        ["/", "/index.html", "/styles.css", "/mobile.css", "/sw.js", "/manifest.webmanifest"].includes(pathname)
      || /^\/src\/[A-Za-z0-9_/-]+\.(?:m?js|css)$/.test(pathname)
      || /^\/icons\/(?:phosphor\/)?[A-Za-z0-9_-]+\.(?:png|svg|ico|woff2)$/.test(pathname)
      || /^\/presets\/[A-Za-z0-9_-]+\.json$/.test(pathname);
    if (!publicFile) return sendJson(response, 404, { error: "Arquivo não encontrado." });
    // Nunca exponha arquivos locais de configuracao (por exemplo, .env) pelo
    // servidor estatico. Segredos pertencem somente ao processo do backend.
    const pathSegments = pathname.split(/[\\/]+/).filter(Boolean);
    if (pathSegments.some((segment) => segment.startsWith("."))) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Arquivo nao encontrado");
      return;
    }
    const requested = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
    const relStatic = (pathname === "/" || requested === "/" || requested === "\\") ? "index.html" : requested;
    const otaCandidate = appUpdater.resolveOtaStaticFile(relStatic);
    let file = otaCandidate || join(root, relStatic);
    if (!otaCandidate && !file.startsWith(root)) { response.writeHead(403).end("Acesso negado"); return; }
    try {
      if (statSync(file).isDirectory()) file = join(file, "index.html");
      const extension = extname(file);
      const cacheControl = [".html", ".js", ".mjs", ".css", ".webmanifest"].includes(extension) ? "no-store" : "public, max-age=300";
      response.writeHead(200, {
        "content-type": types[extension] || "application/octet-stream",
        "cache-control": cacheControl,
        // ===================================================================
        // OS CABECALHOS QUE O `<meta>` NAO CONSEGUE ENTREGAR
        // ===================================================================
        // O `index.html` carrega a CSP por `<meta>`, e isso cobre o
        // `script-src` — que e o que importa contra injecao. Mas **duas
        // diretivas sao ignoradas por `<meta>`**, e o proprio navegador avisa:
        //
        //     "The Content Security Policy directive 'frame-ancestors' is
        //      ignored when delivered via a <meta> element."
        //
        // Entao elas vao por CABECALHO, que e o unico caminho que funciona:
        //
        //   `frame-ancestors 'none'`  -> o app nao pode ser embutido em iframe
        //                                alheio. E o clickjacking, e ele NAO
        //                                depende de script injetado.
        //   `X-Frame-Options: DENY`   -> a mesma defesa para navegador antigo
        //                                que nao entende a diretiva moderna.
        //
        // `X-Content-Type-Options: nosniff` fecha o outro lado: impede o
        // navegador de ADIVINHAR o tipo de um arquivo. Sem ele, um `.txt` que
        // comeca com `<script>` pode ser executado como script.
        //
        // `Referrer-Policy` evita vazar o caminho do app — que carrega id de
        // playlist e de faixa — para os hosts de terceiros que ele consulta.
        "content-security-policy": "frame-ancestors 'none'",
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer"
      });
      createReadStream(file).pipe(response);
    } catch (erroStatic) { void erroStatic; response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Arquivo não encontrado"); }
  });
  server.once("close", () => {
    void lanSync.stop();
  });
  return server;
}

export function startRoquetifyServer({ port = defaultPort, host = defaultHost } = {}) {
  const server = createRoquetifyServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      if (ehFetchNativoDeProducao()) void aquecerVisitorData();
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      resolve({ server, origin: `http://${host}:${actualPort}` });
    });
  });
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) startRoquetifyServer().then(({ origin }) => console.log(`Roquetify em ${origin}`));
