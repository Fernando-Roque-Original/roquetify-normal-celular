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

/** *O texto de um `{simpleText}` ou de `{runs[]}`.* */
function lerTexto(no) {
  if (!no) return "";
  if (typeof no === "string") return no;
  if (typeof no.simpleText === "string") return no.simpleText;
  if (Array.isArray(no.runs)) return no.runs.map((run) => run?.text ?? "").join("");
  return "";
}

/**
 * *«1:05:30» -> `3817` segundos.*
 *
 * *Devolve `0` para o que nao for uma duracao:*
 *     «AO VIVO» / «LIVE» ... *uma transmissao nao tem duracao conhecida*
 *     «24:01» ............ *`24 min 1 s` = `1441`* (**nao** 24 horas)
 */
function durationSeconds(texto) {
  const limpo = String(texto ?? "").trim();
  const match = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(limpo);
  if (!match) return 0;
  const [, a, b, c] = match;
  return c ? Number(a) * 3600 + Number(b) * 60 + Number(c)
           : Number(a) * 60 + Number(b);
}

/** *Todos os `videoRenderer` do payload, sem ciclos.* */
function collectVideos(payload, limite) {
  const vistos = new Set();
  const achados = [];
  const pilha = [payload];
  while (pilha.length && achados.length < limite * 3) {
    const no = pilha.pop();
    if (!no || typeof no !== "object" || vistos.has(no)) continue;
    vistos.add(no);
    if (no.videoRenderer) achados.push(no.videoRenderer);
    for (const valor of Object.values(no)) if (valor && typeof valor === "object") pilha.push(valor);
  }
  return achados;
}

/**
 * *A duracao de um `videoRenderer`.*
 *
 * *O `lengthText` e' o sitio normal; *o overlay e' a rede de seguranca —
 * medi que alguns renderers trazem a duracao so' na miniatura.*
 */
function duracaoDo(renderer) {
  const direto = lerTexto(renderer?.lengthText);
  if (direto) return durationSeconds(direto);
  const overlay = renderer?.thumbnailOverlays
    ?.find((o) => o?.thumbnailOverlayTimeStatusRenderer)
    ?.thumbnailOverlayTimeStatusRenderer?.text;
  return durationSeconds(lerTexto(overlay));
}

/**
 * Procura VIDEOS no YouTube — *nao so' faixas.*
 *
 * @param {string} query  o que o utilizador escreveu, **sem** sufixo
 * @param {number} limit  quantos vídeos (o YouTube devolve ~20 por pagina)
 * @param {AbortSignal} [signal]
 * @returns {Promise<Array<{videoId: string, title: string, channel: string, duration: number, externalUrl: string}>>}
 */
export async function searchYouTubeVideos(query, limit = 20, signal) {
  const limpo = String(query ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (limpo.length < 2) return [];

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

  if (!response.ok) return [];
  const payload = await response.json();

  const vistos = new Set();
  const videos = [];
  for (const renderer of collectVideos(payload, limit)) {
    const videoId = renderer.videoId;
    if (!videoId || vistos.has(videoId)) continue;
    vistos.add(videoId);
    const titulo = lerTexto(renderer.title);
    if (!titulo) continue;
    videos.push({
      videoId,
      title: titulo,
      // *o CANAL — *no YouTube normal vem em `ownerText`, e nao como o
      // «Song»/«Video» do YouTube Music (medido: era um badge, nao o autor).*
      channel: lerTexto(renderer.ownerText ?? renderer.longBylineText ?? renderer.shortBylineText),
      duration: duracaoDo(renderer),
      externalUrl: `https://www.youtube.com/watch?v=${videoId}`
    });
    if (videos.length >= Math.max(1, limit)) break;
  }
  return videos;
}
