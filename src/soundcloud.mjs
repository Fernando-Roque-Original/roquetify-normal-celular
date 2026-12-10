/**
 * SoundCloud — áudio de faixa completa via segmentos HLS.
 *
 * POR QUE ESTE PROVEDOR EXISTE (medido, não suposto):
 *
 * O InnerTube do YouTube resolve a faixa e devolve URL direta, mas o
 * googlevideo limita a entrega a ~768 KB por faixa. Medido em 14 vídeos,
 * 13 pararam no teto; o YouTube Music para em ~53 segundos de reprodução.
 * Ver TETO-DO-GOOGLEVIDEO.txt para as medições completas.
 *
 * O SoundCloud NÃO tem esse teto: baixa a faixa inteira. O preço é que o
 * áudio só existe como HLS — não há mais `progressive` — então a faixa vem
 * em ~22-37 segmentos mais um `init.mp4`. Medido numa faixa de 216 s:
 *
 *     22/22 segmentos em 4152 ms, 4,16 MB, 161.610 bps, MP4 válido (ftyp)
 *
 * Ou seja: os 37 pedidos que parecem caros são exatamente a defesa contra o
 * throttle. Segmentar é o mecanismo, não o problema.
 *
 * O `client_id` é dinâmico: sai dos scripts da home, de trás para frente.
 * Ele expira, então em 401/403 derivamos de novo e repetimos UMA vez.
 */

const HOME = "https://soundcloud.com/";
const API = "https://api-v2.soundcloud.com";

/** Stable, credential-free failures that callers can distinguish from outages. */
export class SoundCloudPlaybackError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SoundCloudPlaybackError";
    this.code = code;
  }
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** O client_id é caro de obter (baixa vários scripts). Vale guardar. */
let clientCache = { valor: null, expira: 0 };

/**
 * Esquece o client_id guardado.
 *
 * Existe para os testes: o cache é de módulo, então um teste que aquece o
 * valor faz o seguinte pular a busca nos scripts — e aí o teste que verifica
 * a ORDEM dos scripts passa por acidente. Também serve para forçar renovação
 * quando o SoundCloud invalidar o id antes do prazo.
 */
export function esquecerClientId() {
  clientCache = { valor: null, expira: 0 };
}

async function obterClientId(signal, forcar = false) {
  if (!forcar && clientCache.valor && Date.now() < clientCache.expira) return clientCache.valor;

  const home = await fetch(HOME, { headers: { "user-agent": UA }, signal });
  const html = await home.text();
  // Os scripts com o client_id ficam no FIM da página, por isso invertemos.
  const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)]
    .map((m) => m[1])
    .reverse();

  for (const src of scripts) {
    try {
      const js = await (await fetch(src, { headers: { "user-agent": UA }, signal })).text();
      const achado = js.match(/[{,]client_id:"([a-zA-Z0-9]{32})"/);
      if (achado) {
        // 50 minutos: o valor vive bem mais, mas renovar cedo é barato.
        clientCache = { valor: achado[1], expira: Date.now() + 50 * 60 * 1000 };
        return achado[1];
      }
    } catch {
      // script indisponível: tenta o próximo
    }
  }
  return null;
}

/** Chama a API v2 repetindo uma vez se o client_id tiver expirado. */
async function chamarApi(caminho, signal) {
  for (const tentativa of [0, 1]) {
    const clientId = await obterClientId(signal, tentativa === 1);
    if (!clientId) return null;
    const separador = caminho.includes("?") ? "&" : "?";
    const resposta = await fetch(`${API}${caminho}${separador}client_id=${clientId}`, {
      headers: { "user-agent": UA },
      signal
    });
    // 401/403 aqui significa client_id vencido, não falta de permissão.
    if (resposta.status === 401 || resposta.status === 403) continue;
    if (!resposta.ok) return null;
    return resposta.json();
  }
  return null;
}

export function isSoundCloudConfigured() {
  return true;
}

function maiorArte(track) {
  const url = track?.artwork_url ?? track?.user?.avatar_url ?? "";
  return String(url).replace("-large", "-t500x500");
}

export function mapSoundCloudTrack(track) {
  if (!track?.id || !track?.title) return null;
  const policy = String(track.policy ?? "").toUpperCase();
  const durMs = Number(track.duration) || 0;
  const fullDurMs = Number(track.full_duration) || 0;
  if (policy === "SNIP" || policy === "BLOCK") return null;
  if (fullDurMs > 45_000 && durMs > 0 && durMs <= 35_000 && fullDurMs - durMs > 15_000) return null;
  const isrc = String(track.publisher_metadata?.isrc ?? "").trim();
  return {
    id: `soundcloud:${track.id}`,
    remoteId: String(track.id),
    type: "tracks",
    name: String(track.title),
    creator: String(track.user?.username ?? "SoundCloud"),
    tone: "#ff8a5c",
    artworkUrl: maiorArte(track),
    // O prefixo `soundcloud:` faz o player usar a rota que monta o HLS.
    streamUrl: `soundcloud:${track.id}`,
    playbackType: "audio",
    externalUrl: String(track.permalink_url ?? `https://soundcloud.com/tracks/${track.id}`),
    durationSeconds: Math.max(0, Math.round(durMs / 1000)),
    source: "soundcloud",
    sourceLabel: "SoundCloud",
    genre: track.genre ?? "",
    tags: [track.genre, track.tag_list].filter(Boolean),
    ...(isrc ? { isrc } : {})
  };
}

export async function searchSoundCloud(query, limit, signal) {
  const termo = String(query ?? "").trim();
  if (!termo) return { items: [], nextOffset: null };
  const dados = await chamarApi(
    `/search/tracks?q=${encodeURIComponent(termo)}&limit=${Math.min(Math.max(limit, 1), 30)}`,
    signal
  );
  const itens = (dados?.collection ?? []).map(mapSoundCloudTrack).filter(Boolean);
  return { items: itens, nextOffset: null };
}

/**
 * Le uma PLAYLIST (set) do SoundCloud — adicionado 2026-10-20.
 *
 * ---------------------------------------------------------------------------
 * POR QUE ESTA FUNCAO EXISTE
 * ---------------------------------------------------------------------------
 * O app JA tocava faixas de SoundCloud (ver `mapSoundCloudTrack` acima), mas
 * NAO importava playlist. Quem colava um link de set recebia
 * "Use um link de playlist do YouTube, Spotify ou Deezer" — e concluia, com
 * razao, que faltava poder adicionar playlist.
 *
 * ---------------------------------------------------------------------------
 * POR QUE AQUI, E NAO EM playlist-import-providers.mjs
 * ---------------------------------------------------------------------------
 * O `client_id` do SoundCloud e DINAMICO (sai dos scripts da home, expira, e
 * precisa ser derivado de novo em 401/403). Toda essa logica vive neste
 * modulo, em `obterClientId` e `chamarApi`. Reescrever do lado do importador
 * seria duplicar a parte mais fragil do provedor — e a que quebra sozinha
 * quando o SoundCloud muda.
 *
 * ---------------------------------------------------------------------------
 * O FORMATO DO ID
 * ---------------------------------------------------------------------------
 * `parsePlaylistReference` devolve `id` como `<usuario>/sets/<slug>`, que e o
 * caminho da URL. A API v2 aceita `resolve` por URL completa, e e o caminho
 * mais estavel: nao depende de saber o id numerico do set de antemao.
 *
 * Devolve `{ name, tracks, total }` ou `null`. Nunca lanca por playlist
 * ausente — quem chama decide a mensagem.
 */
export async function fetchSoundCloudPlaylist(userSetPath, signal) {
  const caminho = String(userSetPath ?? "").trim();
  // A guarda repete o formato que `parsePlaylistReference` garante. Cinto e
  // suspensorio de proposito: esta funcao tambem e chamavel direto.
  if (!/^[A-Za-z0-9_-]+\/sets\/[A-Za-z0-9_.-]+$/.test(caminho)) return null;

  const url = `https://soundcloud.com/${caminho}`;
  // `resolve` e o endpoint que aceita a URL publica e devolve o set completo,
  // incluindo `tracks` e `track_count`. E mais direto que paginar
  // `/playlists/{id}/tracks` e nao exige descobrir o id numerico antes.
  const dados = await chamarApi(
    `/resolve?url=${encodeURIComponent(url)}`,
    signal
  );
  if (!dados || dados.kind !== "playlist") return null;

  const faixas = Array.isArray(dados.tracks) ? dados.tracks : [];
  const tracks = faixas.map(mapSoundCloudTrack).filter(Boolean);
  if (!tracks.length) return null;

  return {
    name: String(dados.title ?? "Playlist do SoundCloud"),
    tracks,
    // `track_count` e o que o PROPRIO SoundCloud declara. Serve para o
    // importador comparar com o que recebeu — e avisar se faltou faixa, em vez
    // de tratar uma leitura parcial como lista completa.
    total: Number.isSafeInteger(dados.track_count) ? dados.track_count : null
  };
}

/**
 * Devolve a lista de URLs a baixar, na ordem: `init.mp4` e os segmentos.
 * O player busca cada uma pelo nosso servidor, que as serve em sequência.
 */
export async function resolveSoundCloudSegments(trackId, signal) {
  const id = String(trackId ?? "").replace(/[^0-9]/g, "");
  if (!id) return null;

  const track = await chamarApi(`/tracks/${id}`, signal);
  const transcodings = track?.media?.transcodings ?? [];
  if (!transcodings.length) return null;

  if (!transcodings.some((t) => t.format?.protocol === "hls") &&
      transcodings.some((t) => /encrypted-hls$/.test(t.format?.protocol ?? ""))) {
    throw new SoundCloudPlaybackError("SOUNDCLOUD_ENCRYPTED_ONLY",
      "O SoundCloud oferece esta faixa somente em transmissão protegida, não compatível com este player. Nenhuma proteção foi contornada.");
  }

  // O `progressive` não existe mais no SoundCloud: só HLS.
  //
  // A escolha NÃO é "o primeiro que aparecer". O SoundCloud oferece a mesma
  // faixa em presets diferentes (`aac_160k`, `aac_96k`, ...), e pegar o
  // primeiro daria uma qualidade arbitrária. Ordenamos pelo bitrate que o
  // PRÓPRIO preset declara — não por um número que nós afirmamos.
  //
  // A auditoria da Cassandra pegou isto: a versão anterior devolvia
  // `bitrate: 160000` fixo, um valor AFIRMADO. Se o SoundCloud servisse 96k,
  // o número mentiria e nada detectaria.
  const presets = transcodings
    .filter((t) => t.format?.protocol === "hls" && t.snipped !== true)
    .map((t) => ({ ...t, kbps: kbpsDoPreset(t.preset) }));

  // Preferimos mp4/AAC (melhor suporte no Chrome). Se não houver, aceitamos
  // qualquer HLS — o que importa é ter áudio.
  const comMp4 = presets.filter((t) => String(t.format?.mime_type ?? "").includes("mp4"));
  const candidatos = (comMp4.length ? comMp4 : presets)
    .filter((t) => t.url)
    .sort((a, b) => b.kbps - a.kbps);
  const hls = candidatos[0];
  if (!hls && transcodings.some((t) => t.snipped === true)) {
    throw new SoundCloudPlaybackError("SOUNDCLOUD_PREVIEW_ONLY",
      "O SoundCloud oferece apenas uma prévia desta faixa. Nenhum trecho foi tratado como áudio completo.");
  }
  if (!hls?.url) return null;

  const hlsRel = hls.url.replace(API, "");
  const trackAuth = String(track?.track_authorization ?? "").trim();
  const hlsPath = trackAuth && !hlsRel.includes("track_authorization=")
    ? `${hlsRel}${hlsRel.includes("?") ? "&" : "?"}track_authorization=${encodeURIComponent(trackAuth)}`
    : hlsRel;
  const playlist = await chamarApi(
    hlsPath,
    signal
  );
  if (!playlist?.url) return null;

  const resposta = await fetch(playlist.url, { headers: { "user-agent": UA }, signal });
  if (!resposta.ok) return null;
  const m3u8 = await resposta.text();

  const init = (m3u8.match(/#EXT-X-MAP:URI="([^"]+)"/) ?? [])[1] ?? null;
  const segmentos = [...m3u8.matchAll(/^(https:\/\/[^\s#]+)$/gm)]
    .map((m) => m[1])
    .filter((u) => !u.includes("#"));

  if (!segmentos.length) return null;
  return {
    init,
    segmentos,
    mimeType: String(hls.format?.mime_type ?? "audio/mp4").split(";")[0],
    // ATENÇÃO: esta duração vem do METADADO da API, não do áudio decodificado.
    // Se o SoundCloud servir um corte diferente do metadado (remaster, versão
    // regional), este número estará errado e o app não tem como saber. Fica
    // registrado para não passar por medição.
    duration: Math.round((Number(track.duration) || 0) / 1000),
    durationFonte: "metadado da API, nao do audio decodificado",
    title: String(track.title ?? ""),
    creator: String(track.user?.username ?? ""),
    // Lido do preset, não afirmado. Zero quando o preset não traz o número.
    bitrate: hls.kbps * 1000,
    preset: String(hls.preset ?? "")
  };
}

/**
 * Extrai o bitrate do nome do preset ("aac_160k" -> 160).
 * Devolve 0 quando não há número no nome — e zero é honesto: significa
 * "não sei", em vez de um valor inventado.
 */
function kbpsDoPreset(preset) {
  const achado = String(preset ?? "").match(/(\d+)\s*k/i);
  return achado ? Number(achado[1]) : 0;
}
