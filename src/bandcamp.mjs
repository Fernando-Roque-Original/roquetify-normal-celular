/**
 * Bandcamp — faixa completa, com seek, sem conta e sem teto.
 *
 * POR QUE ESTE PROVEDOR ENTROU (achado na varredura do GitHub):
 *
 * Eu estava parado em SoundCloud + Audius. Varrendo os repositórios do
 * assunto achei o `spotDL` (26 mil estrelas) — e a lista REAL de provedores
 * de áudio dele, lida no código (`spotdl/providers/audio/__init__.py`):
 *
 *     YouTube, YouTubeMusic, SoundCloud, BandCamp, Piped
 *
 * Bandcamp estava lá e eu não tinha. Fui medir antes de acreditar.
 *
 * O QUE EU MEDI (faixa "Blinding Lights" de 202 s):
 *     HTTP 206, content-range: bytes 0-131071/3238346
 *     accept-ranges: bytes
 *     faixa inteira: 3.238.346 bytes = 202 s exatos da duração declarada
 *
 * Ou seja: faixa completa, seek funcionando (206 em offset arbitrário),
 * e nenhum teto de tempo. É a TERCEIRA fonte que entrega tudo.
 *
 * COMO FUNCIONA (a cadeia, verificada ponta a ponta):
 *
 *   1. busca   -> bandcamp.com/api/fuzzysearch/2/app_autocomplete
 *                 (a versão /1/ responde `error` — a /2/ é a viva)
 *   2. detalhe -> bandcamp.com/api/mobile/25/tralbum_details
 *                 daqui sai o título, o artista, a duração e a URL pública
 *   3. página  -> a URL pública, procurando o atributo `data-tralbum`
 *                 É AQUI que está o `file.mp3-128`. A API de detalhes NÃO
 *                 expõe o arquivo (tem `streaming_url`, mas o mp3 direto
 *                 só aparece no HTML embutido).
 *   4. áudio   -> o link `mp3-128` do CDN, que aceita Range
 *
 * O passo 3 é o que dá trabalho, e é por isso que eu documentei: quem olhar
 * só a API vai concluir que não dá. O arquivo está no HTML.
 *
 * O link tem `ts` (timestamp) e `token`, então trata-se como efêmero: não
 * se guarda para sempre.
 */

const HOME = "https://bandcamp.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** O `data-tralbum` vem com entidades HTML; o JSON real está escapado. */
function lerTralbum(html) {
  const bruto = html.match(/data-tralbum="([^"]+)"/);
  if (!bruto) return null;
  try {
    return JSON.parse(bruto[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  } catch {
    return null;
  }
}

function arteDe(artId) {
  const id = Number(artId);
  return id > 0 ? `https://f4.bcbits.com/img/a${id}_10.jpg` : "";
}

/**
 * Converte um resultado da busca no formato que o app usa.
 *
 * `streamUrl` sai como `bandcamp:BAND_ID:TRACK_ID` — não dá para usar a URL
 * da faixa como chave porque o `mp3-128` só existe depois de ler a página,
 * e o app resolve a URL no momento de tocar, não na busca.
 */
export function mapBandcampTrack(track) {
  if (!track?.id || !track?.name) return null;
  const banda = track.band_id;
  if (!banda) return null;
  return {
    id: `bandcamp:${track.id}`,
    remoteId: String(track.id),
    // O `band_id` PRECISA viajar junto: a API de detalhe recusa `band_id=0`,
    // e sem ele não há como chegar ao `mp3-128`. Vai no item para o servidor
    // não ter de refazer a busca.
    bandId: String(banda),
    type: "tracks",
    name: String(track.name),
    creator: String(track.band_name ?? track.album_name ?? "Bandcamp"),
    tone: "#6cc4d8",
    artworkUrl: arteDe(track.art_id),
    // O player reconhece o prefixo `bandcamp:` e chama a rota de áudio.
    streamUrl: `bandcamp:${banda}:${track.id}`,
    playbackType: "audio",
    externalUrl: `https://bandcamp.com/track/${track.id}`,
    // A LISTAGEM nao devolve duracao; o DETALHE devolve. **O zero aqui e o
    // valor INICIAL** — o `searchBandcamp` busca o detalhe das primeiras 8 e
    // preenche (`if (detalhe?.durationSeconds) item.durationSeconds = ...`).
    // MEDIDO em 20/10/2026: 7 itens do Bandcamp, e 6 com duracao — a que ficou
    // em zero e uma falha do detalhe (corpo nao-JSON), e nao do corte.
    durationSeconds: 0,
    source: "bandcamp",
    sourceLabel: "Bandcamp",
    genre: "",
    tags: []
  };
}

export function isBandcampConfigured() {
  return true;
}

/**
 * Le um ALBUM do Bandcamp — adicionado 2026-10-20.
 *
 * ---------------------------------------------------------------------------
 * POR QUE ESTA FUNCAO EXISTE
 * ---------------------------------------------------------------------------
 * Mesmo caso do SoundCloud: o app JA tocava faixas de Bandcamp, mas nao
 * importava playlist. Um link de album recebia "Use um link de playlist do
 * YouTube, Spotify ou Deezer".
 *
 * ---------------------------------------------------------------------------
 * POR QUE E SIMPLES AQUI
 * ---------------------------------------------------------------------------
 * O Bandcamp nao tem API de playlist. Mas a PAGINA do album ja carrega tudo:
 * o atributo `data-tralbum` contem `trackinfo` com a lista completa, e cada
 * entrada tem `id`, `title`, `duration` e o proprio `file["mp3-128"]`.
 *
 * O `resolveBandcampAudio` ja le exatamente esse atributo (linha ~198) — aqui
 * so aproveitamos a MESMA estrutura em vez de buscar faixa por faixa.
 *
 * ---------------------------------------------------------------------------
 * O FORMATO DO ID
 * ---------------------------------------------------------------------------
 * `parsePlaylistReference` devolve `id` como `<slug>` e `url` com o hostname
 * do artista (`<artista>.bandcamp.com/album/<slug>`). Precisamos da URL
 * completa porque o subdominio e do artista.
 *
 * Devolve `{ name, tracks, total }` ou `null`.
 */
export async function fetchBandcampAlbum(albumUrl, slug, signal) {
  const alvo = String(albumUrl ?? "").trim();
  const ident = String(slug ?? "").trim();
  if (!/^https:\/\/(?:[a-z0-9-]+\.)?bandcamp\.com\/album\/[A-Za-z0-9_.-]+\/?$/i.test(alvo)) return null;
  if (!/^[A-Za-z0-9_.-]+$/.test(ident)) return null;

  const resposta = await fetch(alvo, {
    headers: { "user-agent": UA, accept: "text/html" },
    signal
  });
  if (!resposta.ok) return null;
  const html = await resposta.text();

  const tralbum = lerTralbum(html);
  const info = Array.isArray(tralbum?.trackinfo) ? tralbum.trackinfo : [];
  if (!info.length) return null;

  // O `band_id` e obrigatorio para resolver o audio depois — a API de detalhe
  // recusa `band_id=0`, e o mesmo cuidado esta documentado em
  // `mapBandcampTrack`. Sem ele a faixa importada nao tocaria.
  const banda = tralbum?.current?.band_id ?? tralbum?.band_id;
  if (!banda) return null;

  const artista = String(tralbum?.current?.band_name ?? tralbum?.band_name ?? "Bandcamp");
  const tituloAlbum = String(tralbum?.current?.title ?? tralbum?.album_title ?? "Álbum do Bandcamp");

  const tracks = [];
  for (const faixa of info) {
    if (!faixa?.id || !faixa?.title) continue;
    // Faixa sem `mp3-128` nao e tocavel neste app. Incluir assim mesmo daria
    // uma entrada que falha ao tocar — o usuario veria "playlist importada"
    // e metade das faixas nao funcionaria.
    const temAudio = Boolean(faixa.file?.["mp3-128"]);
    if (!temAudio) continue;
    tracks.push({
      id: `bandcamp:${faixa.id}`,
      remoteId: String(faixa.id),
      bandId: String(banda),
      type: "tracks",
      name: String(faixa.title),
      creator: String(faixa.artist ?? artista),
      tone: "#6cc4d8",
      artworkUrl: arteDe(faixa.art_id ?? tralbum?.art_id),
      // O prefixo `bandcamp:` faz o player chamar a rota de audio, que resolve
      // o `mp3-128` no momento de tocar (o link e efemero, tem `ts` e token).
      streamUrl: `bandcamp:${banda}:${faixa.id}`,
      playbackType: "audio",
      externalUrl: String(faixa.title_link ?? alvo),
      durationSeconds: Math.max(0, Math.round(Number(faixa.duration) || 0)),
      source: "bandcamp",
      sourceLabel: "Bandcamp",
      genre: "",
      tags: []
    });
  }
  if (!tracks.length) return null;

  return {
    name: tituloAlbum,
    tracks,
    // `trackinfo` pode conter faixas nao-tocaveis que pulamos. O total serve
    // para o importador avisar da diferenca em vez de silenciar.
    total: info.length
  };
}

/**
 * Busca faixas.
 *
 * A rota `/2/app_autocomplete` é a que responde. A `/1/autocomplete` e a
 * `/1/search` devolvem `{error, error_message}` com HTTP 200 — falha
 * silenciosa, do tipo que parece sucesso. Fica registrado para não se
 * perder tempo com elas.
 */
export async function searchBandcamp(query, limit, signal) {
  const termo = String(query ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (termo.length < 2) return { items: [], nextOffset: null };

  const endereco =
    `${HOME}/api/fuzzysearch/2/app_autocomplete` +
    `?q=${encodeURIComponent(termo)}&param_with_locations=true`;

  const resposta = await fetch(endereco, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal
  });
  if (!resposta.ok) return { items: [], nextOffset: null };

  const dados = await resposta.json();
  const resultados = Array.isArray(dados?.results) ? dados.results : [];
  // `type === "t"` é faixa; `"a"` é artista e `"l"` é selo.
  const faixas = resultados.filter((item) => item?.type === "t");
  const itens = faixas
    .map(mapBandcampTrack)
    .filter(Boolean)
    .slice(0, Math.min(Math.max(limit || 10, 1), 30));

  // A duração só existe no detalhe. Buscar de todo mundo seria uma rajada de
  // pedidos por busca; faço só nas primeiras, que são as que aparecem.
  await Promise.all(
    itens.slice(0, 8).map(async (item) => {
      const detalhe = await detalheDaFaixa(item.remoteId, item.bandId, signal).catch(() => null);
      if (detalhe?.durationSeconds) item.durationSeconds = detalhe.durationSeconds;
    })
  );

  return { items: itens, nextOffset: null };
}

/** Detalhes de uma faixa: título, artista, duração e URL pública. */
export async function detalheDaFaixa(trackId, bandId, signal) {
  const id = String(trackId ?? "").replace(/[^0-9]/g, "");
  const banda = String(bandId ?? "").replace(/[^0-9]/g, "");
  if (!id) return null;
  // ATENÇÃO: o `band_id` é OBRIGATÓRIO. Com `band_id=0` a API responde
  // HTTP 200 com corpo de ERRO (`{"error":true,"error_message":"bad
  // band_id: '0'"}`) — sucesso no status e falha no conteúdo. Foi assim que
  // este provedor voltou 502 na primeira tentativa: eu tinha assumido que o
  // parâmetro era opcional e o erro não aparecia no status.
  if (!banda) return null;
  const endereco = `${HOME}/api/mobile/25/tralbum_details?band_id=${banda}&tralbum_id=${id}&tralbum_type=t`;
  const resposta = await fetch(endereco, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal
  });
  if (!resposta.ok) return null;
  const dados = await resposta.json();
  // O erro vem em 200, então checar o status não basta.
  if (dados?.error) return null;
  const faixa = dados?.tracks?.[0];
  if (!faixa?.title) return null;
  return {
    trackId: id,
    bandId: banda,
    name: String(faixa.title),
    artist: String(dados?.band?.name ?? faixa.band_name ?? "Bandcamp"),
    album: String(dados?.album_title ?? ""),
    durationSeconds: Math.max(0, Math.round(Number(faixa.duration) || 0)),
    pageUrl: String(dados?.bandcamp_url ?? faixa.track_url ?? ""),
    artworkUrl: arteDe(dados?.art_id),
    streamable: faixa.is_streamable !== false
  };
}

/**
 * Resolve o endereço do MP3.
 *
 * É aqui que o Bandcamp é diferente do SoundCloud: não há API que devolva o
 * áudio. O link `mp3-128` vive dentro do HTML da página da faixa, no
 * atributo `data-tralbum`.
 */
export async function resolveBandcampAudio(trackId, bandId, signal) {
  const detalhe = await detalheDaFaixa(trackId, bandId, signal);
  if (!detalhe?.pageUrl) return null;
  if (detalhe.streamable === false) return null;

  const resposta = await fetch(detalhe.pageUrl, {
    headers: { "user-agent": UA, accept: "text/html" },
    signal
  });
  if (!resposta.ok) return null;
  const html = await resposta.text();

  const tralbum = lerTralbum(html);
  const faixas = tralbum?.trackinfo ?? [];
  // A página pode ser de um álbum. Escolhe a faixa pelo id, com recuo para a
  // primeira quando o id não bate (faixa única ou página de álbum).
  const faixa =
    faixas.find((f) => String(f?.id) === String(trackId)) ?? faixas[0];
  const relativo = faixa?.file?.["mp3-128"];
  if (!relativo) return null;

  const url = relativo.startsWith("http") ? relativo : `${HOME}${relativo}`;
  return {
    url,
    mimeType: "audio/mpeg",
    bitrate: 128000,
    trackId: detalhe.trackId,
    title: String(faixa.title ?? detalhe.name),
    author: detalhe.artist,
    duration: Number(faixa.duration ?? detalhe.durationSeconds) || 0,
    // O link tem `ts` e `token`: é efêmero, então não se guarda por muito.
    expiresAt: Number(new URL(url).searchParams.get("ts") ?? 0) * 1000 || 0
  };
}
