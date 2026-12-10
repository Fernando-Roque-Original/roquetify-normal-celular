/**
 * A BUSCA EXPANDIDA — o YouTube NORMAL, com duracao e canal.
 *
 * ===========================================================================
 * PORQUE ESTE MODULO EXISTE
 * ===========================================================================
 * *O operador pediu:* ***«um botao que ativa a busca expandida — *possibilita
 * achar aquelas musicas muito longas e outras aleatorias, exemplo «LOFI 3 HORAS
 * ESTUDO BRASIL»».***
 *
 * *E mostrou duas imagens do YouTube com o que quer:*
 *
 *     «lofi para estudar»        -> «Música Para Estudar…»        ***2:17:57***
 *     «lofi para estudar brasil» -> «1 hora de lofi brasileiro»   ***1:05:30***
 *
 * ***E a correccao que ele fez ao meu plano:***
 *
 * > ### ***«essa regra nao e obrigatoria, pois posso estar a procurar um lofi
 * > ### curto mas que nao seja especificamente uma faixa musical normal»***
 *
 * *Logo **nao ha filtro nem ordenacao por duracao**.* *O que este modulo faz e'
 * **acrescentar uma fonte**: *o YouTube, que tem os videos que o catalogo de
 * faixas nao tem.*
 *
 * ---------------------------------------------------------------------------
 * OS TRES CAMINHOS QUE FALHARAM, medidos nesta sessao
 * ---------------------------------------------------------------------------
 *     1. `searchYouTube` (Data API) ..... *precisa da chave do utilizador; sem
 *        ela o provedor nem entra na busca*
 *     2. `searchYouTubeMusic` ........... *manda `MUSIC_ONLY_PARAMS` e so' ve^
 *        catalogo de faixas — *o video de 3 h nao aparece*
 *     3. o mesmo endpoint **sem** o `params` ... *devolve
 *        `musicResponsiveListItemRenderer` com `lengthText` **ausente** e
 *        `flexColumns: ["Terço de Aparecida", "Podcast • TV Aparecida"]` —*
 *        *cartoes de musica, nao videos*
 *
 * ---------------------------------------------------------------------------
 * O QUE FUNCIONA: `www.youtube.com`, client `WEB`
 * ---------------------------------------------------------------------------
 * *MEDIDO (`sondas/o-youtube-normal.mjs`):*
 *
 *     «lofi 3 horas estudo»
 *        3-Hour Study with Me ............ ***3:01:01***  canal=Sean Study
 *        ESTUDE COMIGO POR 3 HORAS ....... ***3:09:10***  canal=The Brazilian MD
 *        3 Hours of Chill Lofi Music ..... ***3:03:37***  canal=Lumosound
 *
 *     «lofi para estudar brasil»
 *        Lofi Para Webchurrasco Vol. 1 ... ***1:03:37***  canal=LO-FI BRASIL
 *        Radio Lo-Fi Cristão ............. ***2:02:02***  canal=Radio Lo-Fi Cristão
 *        Summer in Rio ................... ***1:04:46***  canal=Lofi Girl
 *
 * *E' o endpoint que a propria pagina do YouTube usa.* *Sem chave do utilizador,
 * sem cota, e com o mesmo risco de bloqueio que o `resolveYouTubeAudio` deste
 * projeto ja' corre todos os dias.*
 */

const YT_SEARCH = "https://www.youtube.com/youtubei/v1/search";
// *A chave publica do client `WEB` — *a mesma que a pagina do YouTube serve a
// qualquer visitante.* *Nao e' um segredo do utilizador: e' do site.*
const WEB_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
const WEB_CLIENT = { clientName: "WEB", clientVersion: "2.20240101.00.00", hl: "pt", gl: "BR" };
const PIPED_SEARCH_HOSTS = [
  "https://pipedapi.kavin.rocks",
  "https://api.piped.private.coffee"
];
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

/** *O texto de um `{simpleText}` ou de `{runs[]}`.* */
function lerTexto(no) {
  if (!no) return "";
  if (typeof no === "string") return no;
  if (typeof no.simpleText === "string") return no.simpleText;
  if (Array.isArray(no.runs)) return no.runs.map((run) => run?.text ?? "").join("");
  return "";
}

function normalizarBusca(texto = "") {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019\u00b4`]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * *«1:05:30» -> `3930` segundos.*
 *
 * *Devolve `0` para o que nao for uma duracao:*
 *     «AO VIVO» / «LIVE» ... *uma transmissao nao tem duracao conhecida*
 *     «24:01» ............ *`24 min 1 s` = `1441`* (**nao** 24 horas)
 */
export function parseVideoDurationSeconds(texto) {
  const limpo = String(texto ?? "").trim();
  const match = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(limpo);
  if (match) {
    const [, a, b, c] = match;
    return c ? Number(a) * 3600 + Number(b) * 60 + Number(c)
             : Number(a) * 60 + Number(b);
  }
  const norm = normalizarBusca(limpo);
  if (!norm) return 0;
  let total = 0;
  const h = norm.match(/(\d+)\s*(?:hora|horas|hour|hours|hr|hrs)\b/);
  const m = norm.match(/(\d+)\s*(?:minuto|minutos|minute|minutes|min)\b/);
  const s = norm.match(/(\d+)\s*(?:segundo|segundos|second|seconds|sec|seg)\b/);
  if (h) total += Number(h[1]) * 3600;
  if (m) total += Number(m[1]) * 60;
  if (s) total += Number(s[1]);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

/** *Todos os renderers de video do payload (`videoRenderer`, `compactVideoRenderer`, `gridVideoRenderer`), sem ciclos.* */
function collectVideos(payload, limite) {
  const vistos = new Set();
  const achados = [];
  const pilha = [payload];
  while (pilha.length && achados.length < limite * 3) {
    const no = pilha.pop();
    if (!no || typeof no !== "object" || vistos.has(no)) continue;
    vistos.add(no);
    if (no.videoRenderer) achados.push(no.videoRenderer);
    else if (no.compactVideoRenderer) achados.push(no.compactVideoRenderer);
    else if (no.gridVideoRenderer) achados.push(no.gridVideoRenderer);
    const valores = Object.values(no);
    for (let i = valores.length - 1; i >= 0; i -= 1) {
      const valor = valores[i];
      if (valor && typeof valor === "object") pilha.push(valor);
    }
  }
  return achados;
}

function melhorThumbnail(renderer, videoId) {
  const lista = Array.isArray(renderer?.thumbnail?.thumbnails) ? renderer.thumbnail.thumbnails : [];
  let melhorUrl = "";
  let melhorArea = -1;
  for (const item of lista) {
    let url = String(item?.url ?? "").trim();
    if (!url) continue;
    if (url.startsWith("//")) url = `https:${url}`;
    if (!/^https?:\/\//i.test(url)) continue;
    const area = (Number(item?.width) || 0) * (Number(item?.height) || 0);
    if (area >= melhorArea) {
      melhorArea = area;
      melhorUrl = url;
    }
  }
  return melhorUrl || (VIDEO_ID_RE.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");
}

function ehTransmissaoAoVivo(renderer) {
  const overlayLive = renderer?.thumbnailOverlays?.some(
    (o) => String(o?.thumbnailOverlayTimeStatusRenderer?.style ?? "").toUpperCase() === "LIVE"
      || /^(?:ao vivo|live)$/i.test(lerTexto(o?.thumbnailOverlayTimeStatusRenderer?.text).trim())
  );
  if (overlayLive) return true;
  const badgeLive = Array.isArray(renderer?.badges) && renderer.badges.some((b) => {
    const style = String(b?.metadataBadgeRenderer?.style ?? "").toUpperCase();
    const label = lerTexto(b?.metadataBadgeRenderer?.label).trim();
    return style.includes("LIVE") || /^(?:ao vivo|live(?:\s+now)?)$/i.test(label);
  });
  if (badgeLive) return true;
  const lengthLabel = lerTexto(renderer?.lengthText).trim();
  return /^(?:ao vivo|live)$/i.test(lengthLabel);
}

/**
 * *A duracao de um `videoRenderer`.*
 *
 * *O `lengthText` e' o sitio normal; *o overlay e o label de acessibilidade sao a rede de seguranca.*
 */
function duracaoDo(renderer) {
  if (ehTransmissaoAoVivo(renderer)) return 0;
  const direto = lerTexto(renderer?.lengthText);
  const segDireto = parseVideoDurationSeconds(direto);
  if (segDireto > 0) return segDireto;
  const overlay = renderer?.thumbnailOverlays
    ?.find((o) => o?.thumbnailOverlayTimeStatusRenderer)
    ?.thumbnailOverlayTimeStatusRenderer?.text;
  const segOverlay = parseVideoDurationSeconds(lerTexto(overlay));
  if (segOverlay > 0) return segOverlay;
  const acessivel = renderer?.lengthText?.accessibility?.accessibilityData?.label;
  return parseVideoDurationSeconds(acessivel);
}

async function searchPipedVideosFallback(query, limit, signal) {
  for (const host of PIPED_SEARCH_HOSTS) {
    if (signal?.aborted) return [];
    const subController = new AbortController();
    const timer = setTimeout(() => subController.abort(), 4500);
    const onParentAbort = () => subController.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });
    try {
      const url = `${host}/search?q=${encodeURIComponent(query)}&filter=videos`;
      const response = await fetch(url, {
        signal: subController.signal,
        headers: { accept: "application/json", "user-agent": "Roquetify/5.1" }
      });
      if (!response.ok) continue;
      const payload = await response.json();
      const rawItems = Array.isArray(payload?.items) ? payload.items : [];
      const vistos = new Set();
      const videos = [];
      for (const item of rawItems) {
        const matchId = String(item?.url ?? "").match(/[?&]v=([a-zA-Z0-9_-]{11})/);
        const videoId = matchId?.[1] ?? "";
        if (!VIDEO_ID_RE.test(videoId) || vistos.has(videoId)) continue;
        vistos.add(videoId);
        const title = String(item?.title ?? "").trim();
        if (!title) continue;
        const dur = Number(item?.duration);
        const isLive = dur < 0 || item?.isShort === false && dur === 0 && Boolean(item?.uploadedDate === null);
        const views = Number(item?.views);
        videos.push({
          videoId,
          title,
          channel: String(item?.uploaderName ?? "YouTube").trim() || "YouTube",
          duration: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0,
          isLive: Boolean(isLive),
          artworkUrl: String(item?.thumbnail ?? "").trim() || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          viewCountText: Number.isFinite(views) && views > 0 ? `${views.toLocaleString("pt-BR")} visualizações` : "",
          externalUrl: `https://www.youtube.com/watch?v=${videoId}`
        });
        if (videos.length >= Math.max(1, limit)) break;
      }
      if (videos.length) return videos;
    } catch (error) {
      if (signal?.aborted) return [];
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);
    }
  }
  return [];
}

/**
 * Extrai lista normalizada de vídeos a partir de um payload bruto do InnerTube WEB.
 * Exportado para testes unitários determinísticos sem rede.
 */
export function extrairVideosDoPayloadYouTube(payload, limit = 20) {
  const vistos = new Set();
  const videos = [];
  for (const renderer of collectVideos(payload, limit)) {
    const videoId = String(renderer?.videoId ?? "").trim();
    if (!VIDEO_ID_RE.test(videoId) || vistos.has(videoId)) continue;
    vistos.add(videoId);
    const titulo = lerTexto(renderer.title).trim();
    if (!titulo) continue;
    const isLive = ehTransmissaoAoVivo(renderer);
    videos.push({
      videoId,
      title: titulo,
      // *o CANAL — *no YouTube normal vem em `ownerText`, e nao como o
      // «Song»/«Video» do YouTube Music (medido: era um badge, nao o autor).*
      channel: lerTexto(renderer.ownerText ?? renderer.longBylineText ?? renderer.shortBylineText).trim() || "YouTube",
      duration: isLive ? 0 : duracaoDo(renderer),
      isLive,
      artworkUrl: melhorThumbnail(renderer, videoId),
      viewCountText: lerTexto(renderer.shortViewCountText ?? renderer.viewCountText).trim(),
      externalUrl: `https://www.youtube.com/watch?v=${videoId}`
    });
    if (videos.length >= Math.max(1, limit)) break;
  }
  return videos;
}

/**
 * Procura VIDEOS no YouTube — *nao so' faixas.*
 *
 * @param {string} query  o que o utilizador escreveu, **sem** sufixo
 * @param {number} limit  quantos vídeos (o YouTube devolve ~20 por pagina)
 * @param {AbortSignal} [signal]
 * @returns {Promise<Array<{videoId: string, title: string, channel: string, duration: number, isLive: boolean, artworkUrl: string, viewCountText: string, externalUrl: string}>>}
 */
export async function searchYouTubeVideos(query, limit = 20, signal) {
  const limpo = String(query ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (limpo.length < 2) return [];

  try {
    const response = await fetch(`${YT_SEARCH}?key=${WEB_KEY}`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-goog-api-format-version": "2",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
      },
      body: JSON.stringify({ context: { client: WEB_CLIENT }, query: limpo })
    });

    if (response.ok) {
      const payload = await response.json();
      const videos = extrairVideosDoPayloadYouTube(payload, limit);
      if (videos.length) return videos;
    }
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) throw error;
  }

  return searchPipedVideosFallback(limpo, limit, signal);
}

/**
 * Ordena vídeos da Busca Expandida preservando a relevância nativa do YouTube
 * e premiando cobertura dos termos da busca sem penalizar mixes, sets, lives ou vídeos longos.
 */
export function ranquearVideosExpandidos(query, videos = []) {
  if (!Array.isArray(videos) || !videos.length) return [];
  const consultaNorm = normalizarBusca(query);
  const tokens = consultaNorm.split(" ").filter((t) => t.length >= 2);
  const pediuHoras = /\b(\d+\s*(?:h|hr|hrs|hora|horas|hour|hours)|longo|completo|full\s*album|mix|set|estudar|estudo|study|pomodoro)\b/i.test(consultaNorm);

  const vistos = new Set();
  const dedup = [];
  for (const item of videos) {
    if (!item || typeof item !== "object") continue;
    const chave = String(item.videoId || item.id || "").trim();
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    dedup.push(item);
  }

  return dedup
    .map((item, idx) => {
      const titulo = normalizarBusca(item.name ?? item.title ?? "");
      const canal = normalizarBusca(item.creator ?? item.channel ?? "");
      const combinado = `${titulo} ${canal}`.trim();
      let score = Math.max(0, 80 - idx * 3);
      if (consultaNorm && titulo === consultaNorm) score += 160;
      else if (consultaNorm && titulo.includes(consultaNorm)) score += 90;

      let casados = 0;
      for (const token of tokens) {
        if (titulo.includes(token)) {
          score += 24;
          casados += 1;
        } else if (canal.includes(token)) {
          score += 12;
          casados += 1;
        }
      }
      if (tokens.length > 0 && casados === tokens.length) score += 35;
      const duracao = Number(item.durationSeconds ?? item.duration ?? 0) || 0;
      if (pediuHoras && (duracao >= 1200 || item.isLive)) score += 22;
      if (item.artworkUrl) score += 4;
      return { item, score, idx };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map(({ item }) => item);
}

const PADRAO_INTENCAO_EXPANDIDA = /\b(?:\d+\s*(?:h|hr|hrs|hora|horas|hour|hours|min|minutos)|lofi|lo\s*fi|estudar|estudo|study|pomodoro|relaxar|dormir|sleep|chuva|rain|ambient|mix|megamix|dj\s*set|setlist|live\s*set|full\s*album|album\s*completo|show\s*completo|disco\s*completo|podcast|aula|loop|extended|compilation|playlist\s+de)\b/i;

/**
 * Indica quando a consulta costuma ter resultados muito melhores com a Busca Expandida ligada.
 */
export function consultaSugereBuscaExpandida(query = "") {
  const norm = normalizarBusca(query);
  if (norm.length < 3) return false;
  return PADRAO_INTENCAO_EXPANDIDA.test(norm);
}

/**
 * Reconhece links/URIs diretos do YouTube, YouTube Music ou Spotify colados na barra de busca.
 */
export function interpretarLinkDiretoNaBusca(query = "") {
  const bruto = String(query ?? "").trim();
  if (!bruto || /\s/.test(bruto)) return null;

  const spotifyUri = bruto.match(/^spotify:(track|playlist|album):([a-zA-Z0-9]{16,32})$/i);
  if (spotifyUri) {
    const tipo = spotifyUri[1].toLowerCase();
    const id = spotifyUri[2];
    return {
      kind: `spotify-${tipo}`,
      id,
      url: `https://open.spotify.com/${tipo}/${id}`,
      uri: `spotify:${tipo}:${id}`
    };
  }

  let parsed;
  try {
    parsed = new URL(/^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") {
    const vid = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    if (VIDEO_ID_RE.test(vid)) {
      return { kind: "youtube-video", videoId: vid, url: `https://www.youtube.com/watch?v=${vid}` };
    }
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    const vidQuery = parsed.searchParams.get("v") ?? "";
    const listQuery = parsed.searchParams.get("list") ?? "";
    const shortsMatch = parsed.pathname.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})(?:\/|$)/);
    const vid = VIDEO_ID_RE.test(vidQuery) ? vidQuery : (shortsMatch?.[1] ?? "");
    if (parsed.pathname.startsWith("/playlist") && /^[a-zA-Z0-9_-]{8,}$/.test(listQuery)) {
      return {
        kind: "youtube-playlist",
        playlistId: listQuery,
        url: `https://${host}/playlist?list=${encodeURIComponent(listQuery)}`
      };
    }
    if (vid) {
      return {
        kind: "youtube-video",
        videoId: vid,
        playlistId: /^[a-zA-Z0-9_-]{8,}$/.test(listQuery) ? listQuery : "",
        url: `https://www.youtube.com/watch?v=${vid}`
      };
    }
    if (/^[a-zA-Z0-9_-]{8,}$/.test(listQuery)) {
      return {
        kind: "youtube-playlist",
        playlistId: listQuery,
        url: `https://${host}/playlist?list=${encodeURIComponent(listQuery)}`
      };
    }
  }
  if (host === "open.spotify.com") {
    const spMatch = parsed.pathname.match(/^\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([a-zA-Z0-9]{16,32})(?:\/|$)/i);
    if (spMatch) {
      const tipo = spMatch[1].toLowerCase();
      const id = spMatch[2];
      return {
        kind: `spotify-${tipo}`,
        id,
        url: `https://open.spotify.com/${tipo}/${id}`,
        uri: `spotify:${tipo}:${id}`
      };
    }
  }
  return null;
}
