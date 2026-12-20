import { compararVersoes, MARCADORES } from "./marcadores-de-versao.mjs";

/**
 * A DURACAO DE UMA AMOSTRA NAO E A DURACAO DA GRAVACAO
 *
 * "Arde Outra Vez", do Thalles Roberto, tem 430 s. O Deezer devolve a faixa
 * com `duration: 430` — a duracao da GRAVACAO — e um `previewUrl` que entrega
 * 30 s. Medido no navegador, o cartao mostrava `7:10` e tocava 30 s.
 *
 * O estrago nao era so visual, e e por isso que a correcao nao e so visual:
 *
 *   1) A duracao CHEIA dava a essa amostra uma vantagem de IDENTIDADE. O
 *      teste de duracao compara a duracao esperada com a do item; uma amostra
 *      que se declara com 430 s "acerta" a duracao e uma gravacao integral que
 *      se declara com 431 s tambem. As duas empatam num criterio em que a
 *      amostra nao deveria nem competir.
 *
 *   2) O TOLERANCIA ADAPTATIVA da rodada 4 dimensiona a janela pela maior
 *      duracao do conjunto. Uma amostra mentindo 430 s inflava a janela e
 *      afrouxava a comparacao para os itens HONESTOS — um item que mente
 *      contaminava o julgamento dos outros.
 *
 *   3) O cartao prometia 7:10 e entregava 30 s. O usuario nao tinha como
 *      saber antes de clicar.
 *
 * A CORRECAO NAO E INVENTAR UM NUMERO. Nao sabemos quantos segundos tem a
 * amostra (o Deezer nao diz, e o cabecalho so vem ao tocar). Entao marcamos a
 * duracao como DESCONHECIDA — `0` — e deixamos o campo `previewUrl` dizer o
 * que o item e. Zero ja significa "nao sei" em todo este modulo, e um item
 * sem duracao nao ganha nem perde no criterio de duracao.
 *
 * QUEM NAO E AMOSTRA NAO E TOCADO: um item com `playbackType` de resolucao
 * integral mantem a duracao verdadeira, mesmo tendo `previewUrl` de reserva.
 * A URL de reserva existe para o caso de a resolucao falhar; ela nao
 * rebaixa o item.
 */
export function duracaoHonesta(item) {
  if (!item) return item;
  // Quem sabe tocar integral NAO e rebaixado: mantem a duracao verdadeira,
  // mesmo carregando uma `previewUrl` de reserva. A URL de reserva existe
  // para o caso de a resolucao falhar; ela nao transforma o item em amostra.
  //
  // `youtube-resolve` e o caminho integral (o servidor resolve para o audio
  // do YouTube Music). ITEM DE AUDIO DIRETO (`audio`) tambem toca inteiro,
  // porque o `streamUrl` e a propria faixa.
  const RESOLVE_INTEGRAL = new Set(["youtube-resolve", "audio"]);
  if (RESOLVE_INTEGRAL.has(item.playbackType)) return item;
  // Sobra a AMOSTRA: tem previa e nao tem caminho para o audio integral. A
  // duracao que ela carrega e a da GRAVACAO, nao a da amostra.
  if (!item.previewUrl) return item;
  return { ...item, durationSeconds: 0 };
}

export function mapAudiusTrack(track) {
  if (!track?.id || !track?.title || !track?.user?.name || track.is_stream_gated) return null;
  if (track.access && track.access.stream === false) return null;
  const tags = [track.genre, track.mood, ...String(track.tags ?? "").split(",")].map((tag) => tag?.trim()).filter(Boolean);
  const permalink = String(track.permalink ?? "");
  return {
    id: `audius:${track.id}`,
    remoteId: track.id,
    type: "tracks",
    name: track.title,
    creator: track.user.name,
    tags,
    tone: "#dedede",
    // Pela `audiusArtwork`, NAO pelo campo direto. Aqui estava
    // `track.artwork?.["480x480"]`, e era este ponto de uso que a prova de
    // navegador pegou: a funcao que redireciona a capa para um no vivo
    // existia, mas este mapeador lia a URL crua do Audius e mandava a pagina
    // buscar a imagem no no que o Audius escolheu — que estava em 503.
    artworkUrl: audiusArtwork(track, "artwork"),
    streamUrl: `/api/music-stream/${encodeURIComponent(track.id)}`,
    externalUrl: permalink.startsWith("http") ? permalink : `https://audius.co${permalink}`,
    durationSeconds: Number(track.duration) || 0,
    source: "audius",
    sourceLabel: "Audius"
  };
}

function list(value) {
  if (Array.isArray(value)) return value.flatMap((entry) => list(entry));
  return String(value ?? "").split(/[;,]/).map((entry) => entry.trim()).filter(Boolean);
}

function first(value, fallback = "") {
  return Array.isArray(value) ? String(value[0] ?? fallback) : String(value ?? fallback);
}

export function mapInternetArchiveTrack(document, file, metadata = {}) {
  const identifier = String(document?.identifier ?? metadata?.identifier ?? "").trim();
  const filename = String(file?.name ?? "").trim();
  const licenseUrl = first(metadata?.licenseurl ?? document?.licenseurl);
  if (!identifier || !filename || !/\.(mp3|ogg|m4a)$/i.test(filename)) return null;
  if (!/^https?:\/\/(?:www\.)?creativecommons\.org\//i.test(licenseUrl)) return null;
  const title = first(file.title, first(document?.title, filename.replace(/\.[^.]+$/, ""))).trim();
  const creator = first(file.creator, first(document?.creator, first(metadata?.creator, "Internet Archive"))).trim();
  if (!title || !creator) return null;
  return {
    id: `archive:${identifier}:${filename}`,
    remoteId: identifier,
    type: "tracks",
    name: title,
    creator,
    tags: [...list(document?.subject), ...list(metadata?.subject), "Creative Commons"],
    tone: "#d5d1ca",
    artworkUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/__ia_thumb.jpg`,
    streamUrl: `/api/music-stream/archive?identifier=${encodeURIComponent(identifier)}&file=${encodeURIComponent(filename)}`,
    externalUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    durationSeconds: Number(file.length) || 0,
    source: "internet-archive",
    // O sufixo "· CC" era o unico sinal de licenca que a interface recebia, e
    // ficou redundante quando o `licenseUrl` passou a ser exibido como
    // "Creative Commons BY-NC-ND 3.0". Aqui fica so o nome do acervo; quem
    // mostra os termos e o campo `licenseUrl`, que diz QUAL licenca e.
    sourceLabel: "Internet Archive",
    licenseUrl
  };
}

export function mapRadioStation(station) {
  const id = String(station?.stationuuid ?? "").trim();
  const name = String(station?.name ?? "").trim();
  const stream = String(station?.url_resolved ?? station?.url ?? "").trim();
  if (!id || !name || station?.lastcheckok === 0 || !/^https?:\/\//i.test(stream)) return null;
  const tags = list(station.tags);
  const country = String(station.country ?? station.countrycode ?? "Rádio online").trim();
  return {
    id: `radio:${id}`,
    remoteId: id,
    type: "stations",
    name,
    creator: country || "Rádio online",
    tags: [...tags, station.language, station.codec].filter(Boolean),
    tone: "#c9d8ff",
    artworkUrl: /^https?:\/\//i.test(String(station.favicon ?? "")) ? station.favicon : "",
    streamUrl: `/api/music-radio/${encodeURIComponent(id)}`,
    externalUrl: /^https?:\/\//i.test(String(station.homepage ?? "")) ? station.homepage : "https://www.radio-browser.info/",
    durationSeconds: 0,
    source: "radio-browser",
    sourceLabel: `Rádio ao vivo${station.codec ? ` · ${station.codec}` : ""}`,
    isLive: true,
    bitrate: Number(station.bitrate) || 0
  };
}

// mapJamendoTrack removido junto com o provedor: a API do Jamendo está
// suspensa e devolve `code: 11` em qualquer consulta. A função ficou órfã
// (nenhum ponto do código a chamava) e só mantinha vivo um provedor morto.

/**
 * O CONTRATO DE TOCABILIDADE DA BUSCA — `fullOnly` em toda faixa de catalogo.
 *
 * ===========================================================================
 * O DEFEITO QUE ISTO CORRIGE — medido em 20/10/2026
 * ===========================================================================
 * Buscando "funk brasileiro", a tela mostra 4 faixas. Uma delas:
 *
 *     nome         : "Funk Brasileiro"
 *     creator      : "Brazilian Trap"
 *     source       : deezer
 *     streamUrl    : resolve:USA2P2244778
 *     playbackType : youtube-resolve
 *     fullOnly     : **(VAZIO)**
 *
 * E o resolver devolveu:
 *
 *     escopo        : **preview**                    <- 30 SEGUNDOS
 *     streamUrl     : https://cdnt-preview.dzcdn.net/...mp3
 *     previewSeconds: 30
 *
 * **Uma previa tocou. Isto viola o ADR-003, a regra inegociavel do projeto:**
 * *"toda faixa toca COMPLETA — nunca previa, nunca truncada."*
 *
 * ===========================================================================
 * POR QUE A GUARDA NAO DISPAROU
 * ===========================================================================
 * `app.js:2931` recusa a previa — **mas so quando `fullOnly` esta ligado**:
 *
 *     if (item.fullOnly && (isPreviewPlayback(...) || isPartialPlayback(...))) {
 *       throw new Error("So foi encontrada uma previa...");
 *     }
 *
 * **Os quatro provedores de catalogo montavam `resolve:` SEM `fullOnly`.** A
 * condicao nunca era verdadeira, e a previa passava direto.
 *
 * ===========================================================================
 * E ESTE E O SEGUNDO CAMINHO COM O MESMO DEFEITO
 * ===========================================================================
 * MEDIDO hoje, mais cedo: o **import de playlist**
 * (`playlist-import-providers.mjs`) marcava `fullOnly` **so para o Spotify** — e
 * os outros provedores podiam tocar previa. Corrigido la.
 *
 * **O caminho da BUSCA tinha o mesmo buraco, e o meu teste do import nao olhou
 * para ele.**
 *
 * > **O mesmo defeito em dois caminhos: corrigir um nao corrige o outro.**
 *
 * ===========================================================================
 * O QUE ESTA CONSTANTE FAZ
 * ===========================================================================
 * **Um lugar so, para os quatro nao divergirem** — que foi exatamente o que
 * aconteceu quando cada um montava o objeto por conta propria.
 *
 * **Os quatro sao `audioScope=preview` no `/api/providers`:** musicbrainz
 * (na verdade `metadata`), deezer, itunes e spotify. **Nenhum entrega audio
 * proprio** — todos dependem do resolver.
 */
const SEM_AUDIO_PROPRIO = Object.freeze({ playbackType: "youtube-resolve", fullOnly: true });

export function mapMusicBrainzRecording(recording, { youtubeConfigured = false } = {}) {
  const id = String(recording?.id ?? "").trim();
  const name = String(recording?.title ?? "").trim();
  const creator = (recording?.["artist-credit"] ?? [])
    .map((credit) => String(credit?.name ?? credit?.artist?.name ?? "").trim())
    .filter(Boolean)
    .join(", ");
  if (!id || !name || !creator) return null;
  const release = recording.releases?.[0];
  const releaseId = String(release?.id ?? "").trim();
  const rawIsrc = recording.isrcs?.[0];
  const isrc = String(typeof rawIsrc === "string" ? rawIsrc : (rawIsrc?.id ?? "")).trim();
  return {
    id: `musicbrainz:${id}`,
    remoteId: id,
    type: "tracks",
    name,
    creator,
    tags: [release?.title, release?.date, isrc].filter(Boolean),
    tone: "#b8c7ff",
    // ***O `#1545`, quinta cara*** *— *e esta foi a ultima a aparecer.*
    //
    // *Aqui lia-se `front-250`.* **MEDIDO em 2026-10-26, no release
    // `fcff2527-…`, com o `curl` a contar bytes:**
    //
    //     front-250 .....  27.858 bytes
    //     front-500 .....  85.395 bytes
    //     front-1200 .... 120.305 bytes
    //     front ......... ** 145.800 bytes **   <- o MAIOR de todos
    //
    // > ### ***"O `front` sem sufixo nao e' «o tamanho por omissao»: *e' o
    // > ### ficheiro ORIGINAL, e por isso o maior que aquela CDN tem."***
    //
    // *E' a mesma pergunta errada das outras quatro: **«qual e' a primeira que
    // serve» em vez de «qual e' a maior que existe».*** *A vitrine mostra a
    // capa a `388,8 px`: o `250` era uma ampliacao de `1,56x`.*
    //
    // **A prova negativa, para nao repetir o erro de leitura:** *um id de
    // RELEASE-GROUP nesta mesma rota da' `404` em todos os sufixos.* *O
    // `front-250` que eu primeiro medi como morto era isso — id errado, e nao
    // CDN sem tamanhos.* *O `mapMusicBrainzRecording` usa `recording.releases[0].id`,
    // que e' um release — logo a rota e' a certa.*
    artworkUrl: releaseId
      ? `https://coverartarchive.org/release/${encodeURIComponent(releaseId)}/front`
      : "",
    streamUrl: `resolve:${isrc || id}`,
    // `fullOnly: true` — o MusicBrainz nao entrega audio (`audioScope=metadata`).
    // Sem isto, a previa do resolver passava e tocava. Ver `SEM_AUDIO_PROPRIO`.
    ...SEM_AUDIO_PROPRIO,
    externalUrl: `https://musicbrainz.org/recording/${encodeURIComponent(id)}`,
    durationSeconds: Math.max(0, Math.round((Number(recording.length) || 0) / 1000)),
    source: "musicbrainz",
    sourceLabel: youtubeConfigured ? "MusicBrainz · resolver ao tocar" : "MusicBrainz · prévia pública ao tocar",
    isrc
  };
}

function decodeYouTubeText(value) {
  return String(value ?? "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function comparable(value) {
  return decodeYouTubeText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * O nome do canal comeca com o nome do artista?
 *
 * Existe porque `campo.includes(token)` NAO distingue "Queen Official" (o canal
 * da banda) de "This Is Queen" (um canal de terceiro que apenas cita a banda),
 * nem "the weeknd" (o artista) de "bk21" (um perfil de usuario).
 *
 * A PRIMEIRA VERSAO COMPARAVA TOKEN POR TOKEN, E ISSO ESTAVA ERRADO. Ela
 * testava cada palavra do artista contra o canal, e por isso rejeitava o canal
 * de VEVO:
 *
 *     artista "the weeknd" -> tokens ["the", "weeknd"]
 *     canal   "TheWeekndVEVO" -> comparable "theweekndvevo"
 *     token 'the'    comeca o canal? NAO (o canal comeca com "theweeknd")
 *     token 'weeknd' comeca o canal? NAO
 *     -> nenhum token casa, e o canal oficial do artista perde o bonus
 *
 * O certo e comparar o ARTISTA INTEIRO contra o canal, porque e o nome
 * completo que identifica quem publica. Comparar pedacos so funciona quando o
 * artista tem uma palavra.
 *
 * As tres formas que um canal real usa, e todas passam:
 *
 *     "TheWeekndVEVO"    colado comeca com o artista colado   (VEVO)
 *     "The Weeknd"       igual ao artista                     (canal proprio)
 *     "Adele - Topic"    comeca com o artista + separador     (Topic)
 *
 * E as duas que precisam falhar:
 *
 *     "This Is Queen"    o artista esta no FIM, nao no comeco
 *     "Global Music"     o artista nao aparece
 */
function comecaComOArtista(canal, artista) {
  if (!canal || !artista) return false;
  if (canal === artista || canal.startsWith(`${artista} `)) return true;
  // "TheWeekndVEVO": o YouTube cola as palavras nos nomes de canal, entao a
  // comparacao tambem precisa ser feita sem espacos. O piso de 4 caracteres
  // evita que um artista de nome curto ("U2", "K") case com qualquer coisa.
  const artistaColado = artista.replace(/\s+/g, "");
  if (artistaColado.length < 4) return false;
  return canal.replace(/\s+/g, "").startsWith(artistaColado);
}

export function chooseYouTubeMatch(items, { title = "", artist = "" } = {}) {
  return pontuarYouTube(items, { title, artist })[0]?.item ?? null;
}

function creditText(value) {
  const text = comparable(value);
  return text.replace(/\b(?:e|and)\b/g, " ").replace(/\s+/g, " ").trim() || text;
}

// Structured performer boundaries let credits change order, not identity.
// Keep each band/name whole; never match a bag of individual artist words.
function structuredCreditEvidence(wanted, creator, rawNames) {
  if (!Array.isArray(rawNames) || rawNames.length < 2
    || !rawNames.every(name => typeof name === 'string' && name.trim() && name.length <= 180)) return null;
  const names = rawNames.map(comparable);
  if (names.some(name => !name) || new Set(names).size !== names.length) return null;
  names.sort((left, right) => right.length - left.length);
  function consume(field, all) {
    let remaining = decodeYouTubeText(field).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // Keep punctuation until names have been consumed: ', E,' can be an
    // actual performer, unlike ' e ' joining two already-known performers.
    if (remaining.includes('\u0000')) return 0;
    let matched = 0;
    for (const name of names) {
      const words = name.split(' ').filter((word, index, parts) => !['e', 'and'].includes(word) || index === 0 || index === parts.length - 1);
      const separator = '[^a-z0-9\\u0000]+(?:(?:e|and)[^a-z0-9\\u0000]+)?';
      const pattern = new RegExp('(^|[^a-z0-9])' + words.join(separator) + '(?=$|[^a-z0-9])');
      if (!pattern.test(remaining)) { if (all) return 0; continue; }
      remaining = remaining.replace(pattern, (_, prefix) => prefix + '\u0000');
      matched++;
    }
    // Only list separators may remain; unknown words and comma-delimited
    // conjunction-named performers cannot disappear during normalization.
    const list = /^\u0000(?:\s*(?:[,;]\s*(?:e|and)?|[&/]|e|and)?\s*\u0000)*$/;
    return matched && list.test(remaining.trim()) ? matched : 0;
  }
  return { requested: consume(wanted, false), completeSource: consume(creator, true) === names.length };
}

/**
 * Bonus continuo por proximidade de duracao (adaptado de spotDL, MIT).
 * Ausencia de duracao em qualquer lado retorna 0 (neutro — nunca pune).
 */
export function pontuarDuracao(expected, actual) {
  const e = Number(expected);
  const a = Number(actual);
  if (!(e > 0) || !(a > 0)) return 0;
  const diff = Math.abs(e - a);
  return Math.round(Math.exp(-0.1 * diff) * 30);
}

/**
 * O laco de placar do `chooseYouTubeMatch`, sem o descarte final.
 *
 * Existe para que `chooseYouTubeMatch` e `rankYouTubeMatches` compartilhem UMA
 * unica implementacao da regra de identidade. Duas copias da mesma regra
 * divergem — e este projeto ja pagou por isso.
 */
function pontuarYouTube(items, { title = "", artist = "", durationSeconds = 0 } = {}) {
  const wantedTitle = comparable(title);
  const wantedArtist = comparable(artist);
  if (!wantedTitle || !wantedArtist) return [];
  const titleTokens = wantedTitle.split(" ").filter((token) => token.length > 1);
  const artistTokens = wantedArtist.split(" ").filter((token) => token.length > 1);
  // Compare the work title independently from translated edition markers.
  // Keep qualifiers (e.g. a remixer's name), so two named remixes do not
  // become interchangeable just because both belong to the remix class.
  let workTitle = String(title);
  for (const { termo } of MARCADORES) workTitle = workTitle.replace(new RegExp(termo.source, `${termo.flags}g`), " ");
  workTitle = workTitle
    .replace(/\b(?:original|album|single|deluxe) version\b/gi, " ")
    .replace(/\b(?:ver(?:s[aã]o|sion|\.)?)\s*[1-9]\d*(?:\.0)?\b/gi, " ")
    .replace(/\bv\.?\s*[1-9]\d*(?:\.0)?\b/gi, " ")
    .replace(/(?:^|[^.\d])[2-9]\.0\b/g, " ")
    .replace(/\b(?:pt\.?|parte)\s*(?:[1-9]\d*|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/gi, " ")
    .replace(/\bpart\s+(?:[1-9]\d*|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/gi, " ")
    .replace(/\bpart\.\s*(?:[1-9]\d*|x|ix|viii|vii|vi|iv|iii|ii)\b/gi, " ");
  const requiredWords = (comparable(workTitle) || wantedTitle).split(" ").filter(Boolean);
  const scored = (Array.isArray(items) ? items : []).filter(Boolean).map((item, index) => {
    const candidateTitle = comparable(item.name);
    const candidateCreator = comparable(item.creator);
    // Do not assemble an artist identity from unrelated fragments in the
    // title and uploader. A whole bounded name must appear in one field.
    const wholeArtist = ` ${creditText(wantedArtist)} `;
    const artistInTitle = ` ${creditText(candidateTitle)} `.includes(wholeArtist);
    const artistInCreator = ` ${creditText(candidateCreator)} `.includes(wholeArtist);
    const compactArtist = wantedArtist.replace(/\s+/g, "");
    const compactCreator = candidateCreator.replace(/\s+/g, "");
    const knownChannelSuffix = compactArtist.length >= 4
      && ["vevo", "official", "oficial", "topic"].some((suffix) => compactCreator === `${compactArtist}${suffix}`);
    const structuredEvidence = structuredCreditEvidence(artist, item.creator, item.artistNames);
    if (structuredEvidence && !structuredEvidence.requested) return null;
    const structuredCredit = structuredEvidence?.requested >= 2 && structuredEvidence.completeSource;
    if (!artistInTitle && !artistInCreator && !knownChannelSuffix
      && !structuredCredit) return null;
    // A ranking score is not permission to play: even an unrelated singleton
    // receives arrival-order points. Require the requested title words and
    // recording version before spending a playback request on a candidate.
    const candidateWords = new Set(candidateTitle.split(" ").filter(Boolean));
    if (!requiredWords.length || !candidateTitle || !requiredWords.every((word) => candidateWords.has(word))) return null;
    // Uploader names are not edition labels (e.g. "Music Mashup").
    const veredito = compararVersoes(title, item.name ?? "");
    if (!veredito.compativel) return null;
    const text = `${candidateTitle} ${candidateCreator}`;
    let score = Math.max(0, 40 - index * 2);
    if (candidateTitle === wantedTitle) score += 90;
    else if (candidateTitle.includes(wantedTitle) || wantedTitle.includes(candidateTitle)) score += 45;
    score += titleTokens.filter((token) => candidateTitle.includes(token)).length * 12;
    score += artistTokens.filter((token) => text.includes(token)).length * 10;
    // O CANAL E UM SINAL MAIS FORTE QUE O TITULO, e nao estava sendo lido.
    //
    // O defeito medido, busca "Envolver Anitta":
    //
    //     1. 'Anitta - Envolver (Official Audio)'  canal 'Global Music'
    //     2. 'Anitta - Envolver [Official Music Video]'  canal 'Anitta'  <- o oficial
    //
    // O app escolhia a primeira. A causa: o credito NÃO era consultado em
    // separado. O bonus de artista vinha de `text` (titulo + canal juntos),
    // e o titulo "Anitta - Envolver (Official Audio)" ja contem "anitta" —
    // entao um canal de terceiro pontuava igual ao canal do proprio artista.
    // O empate era resolvido pelo indice de entrada, ou seja, pela ordem da
    // raspagem.
    //
    // Um canal que E o artista e a evidencia mais direta de que o audio e
    // dele: o uploader assina o que publica. Por isso o credito vale mais
    // aqui do que a mesma palavra no titulo, onde qualquer um pode escrever.
    //
    // MAS O CANAL PRECISA SER O ARTISTA, NAO CONTER A PALAVRA, e eu aprendi
    // isso duas vezes no mesmo dia. Medido, busca "Bohemian Rhapsody Queen":
    //
    //     1. 'Bohemian Rhapsody (Remastered 2011)'  canal 'This Is Queen'   159
    //     2. 'Queen – Bohemian Rhapsody (...)'      canal 'Queen Official'  157
    //
    // O app escolhia o primeiro, que e um canal de terceiro. 'This Is Queen'
    // CONTEM "queen" e levava os mesmos +40 do canal real — empatavam no
    // canal, e o titulo exato do impostor decidia. Sem o bonus, o oficial
    // ganhava. Ou seja: o bonus sem fronteira nao ajudou, ele PIOROU.
    //
    // E o mesmo defeito do `@bk21` que herda a identidade do BK' por comecar
    // com as mesmas letras. A licao e geral: casamento textual sem fronteira
    // confunde "parecido com" com "e".
    //
    // A fronteira certa para um canal: o ARTISTA INTEIRO tem de abrir o nome
    // do canal. Assim "Queen Official", "Adele - Topic", "TheWeekndVEVO" e
    // "Anitta" contam; "This Is Queen" (artista no fim) e "Global Music" (nem
    // aparece) nao contam.
    // A complete catalog collaboration keeps the same credit bonus when its
    // names are reordered. This textual evidence does not authenticate a channel.
    const artistaNoCanal = (structuredCredit || comecaComOArtista(candidateCreator, wantedArtist)) ? 1 : 0;
    if (artistaNoCanal) score += 25 + artistaNoCanal * 15;
    score += pontuarDuracao(durationSeconds, item.durationSeconds);

    return { item, score };
  });
  return scored.filter(Boolean).sort((left, right) => right.score - left.score);
}

/**
 * O MESMO JULGAMENTO, COM O PLACAR — para poder ORDENAR antes de gastar o
 * gate caro.
 *
 * `chooseYouTubeMatch` devolve so o VENCEDOR. Isso basta quando o chamador quer
 * saber em quem apostar, mas NAO basta quando ele precisa decidir a ORDEM das
 * apostas: em "teste cada um ate um tocar", a ordem E o resultado.
 *
 * MEDIDO — o defeito que obrigou a existir esta funcao. Busca "Evidencias
 * Chitaozinho e Xororo", dois candidatos:
 *
 *     Y59pC4FcBxM  "Evidencias (Remastered 2020)"  Chitaozinho & Xororo - Topic
 *     Y91aHs8QI7M  "Evidencias"                    CHXVEVO          <-- OFICIAL
 *
 * Testando na ordem do YouTube, o oficial so era alcancado DEPOIS do
 * Remastered. Como o gate de tocar e caro e tem teto, o Remastered vencia por
 * CHEGAR PRIMEIRO — nao por ser melhor. O placar ja sabia a resposta; so nao
 * estava sendo perguntado.
 *
 * ISTO NAO RECALCULA NADA. Delega ao mesmo laco de `chooseYouTubeMatch`, que
 * ja monta o placar de cada candidato e depois descarta todos menos o primeiro.
 * Reescrever a formula aqui criaria duas versoes da mesma regra, e a segunda
 * divergiria da primeira na primeira vez que alguem mexesse numa so.
 */
export function rankYouTubeMatches(items, { title = "", artist = "", durationSeconds = 0 } = {}) {
  return pontuarYouTube(items, { title, artist, durationSeconds });
}

const SPOTIFY_ENTITY_TYPES = new Set(["track", "album", "playlist", "artist", "episode", "show"]);

export function parseSpotifyReference(value) {
  const input = String(value ?? "").trim();
  let type = "";
  let id = "";
  const uriMatch = input.match(/^spotify:(track|album|playlist|artist|episode|show):([a-zA-Z0-9]{16,32})$/i);
  if (uriMatch) {
    [, type, id] = uriMatch;
  } else {
    try {
      const url = new URL(input);
      if (url.protocol !== "https:" || url.hostname !== "open.spotify.com") return null;
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0]?.startsWith("intl-")) parts.shift();
      [type, id] = parts;
    } catch { return null; }
  }
  type = String(type).toLocaleLowerCase("en-US");
  if (!SPOTIFY_ENTITY_TYPES.has(type) || !/^[a-zA-Z0-9]{16,32}$/.test(String(id))) return null;
  return {
    type,
    id,
    uri: `spotify:${type}:${id}`,
    url: `https://open.spotify.com/${type}/${id}`
  };
}

export function mapSpotifyEmbed(reference, metadata = {}) {
  const parsed = typeof reference === "string" ? parseSpotifyReference(reference) : reference;
  if (!parsed) return null;
  const name = String(metadata.title ?? `Conteúdo Spotify · ${parsed.type}`).trim();
  return {
    id: `spotify:${parsed.type}:${parsed.id}`,
    remoteId: parsed.id,
    spotifyUri: parsed.uri,
    type: "tracks",
    name,
    creator: String(metadata.provider_name ?? "Spotify").trim() || "Spotify",
    tags: ["Spotify", parsed.type],
    tone: "#1ed760",
    artworkUrl: /^https:\/\//i.test(String(metadata.thumbnail_url ?? "")) ? metadata.thumbnail_url : "",
    streamUrl: parsed.uri,
    playbackType: "spotify-embed",
    externalUrl: parsed.url,
    durationSeconds: 0,
    source: "spotify-embed",
    sourceLabel: "Spotify Embed oficial"
  };
}

export function mapYouTubeVideo(video) {
  const videoId = String(video?.id?.videoId ?? video?.videoId ?? "").trim();
  const snippet = video?.snippet ?? {};
  const name = decodeYouTubeText(snippet.title).trim();
  const creator = decodeYouTubeText(snippet.channelTitle || "YouTube").trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || !name) return null;
  return {
    id: `youtube:${videoId}`,
    remoteId: videoId,
    videoId,
    type: "tracks",
    name,
    creator,
    tags: ["YouTube", decodeYouTubeText(snippet.description)].filter(Boolean),
    tone: "#ff4e45",
    artworkUrl: snippet.thumbnails?.high?.url ?? snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url ?? "",
    streamUrl: `youtube:${videoId}`,
    playbackType: "youtube",
    externalUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    durationSeconds: 0,
    source: "youtube",
    sourceLabel: "YouTube oficial"
  };
}

/**
 * Os hosts de conteudo do Audius que MEDI estarem vivos.
 *
 * O Audius devolve as capas apontando para um NO ARBITRARIO e diferente a
 * cada resposta. Medido numa unica chamada a `tracks/trending`:
 *
 *     audius-content-10.figment.io   |  validator.stuffisup.com
 *     cn1.mainnet.audiusindex.org    |  creatornode.audius.co
 *
 * Quando um desses nos cai, TODAS as capas daquele no quebram e a pagina
 * mostra 503 — foi o que a prova de navegador registrou:
 *
 *     503  https://cn1.mainnet.audiusindex.org/content/QmWrJY.../480x480.jpg
 *
 * O caminho `/content/{cid}/...` e padronizado: o MESMO cid existe em
 * qualquer no. Medido, para o cid que falhou:
 *
 *     cn1.mainnet.audiusindex.org   503
 *     audius-content-10.figment.io  timeout
 *     validator.stuffisup.com       timeout
 *     creatornode2.audius.co        200  13828 bytes
 *     creatornode.audius.co         200  13828 bytes
 *     discoveryprovider.audius.co   200  13828 bytes
 *
 *     3 de 7 hosts servem o mesmo conteudo, byte a byte identico.
 *
 * Por isso a capa do Audius passa a ser servida pelo NOSSO host estavel, com
 * os vivos como alternativa em ordem. O primeiro e o `discoveryprovider`,
 * que e o mesmo host que o app ja usa para a API do Audius — se ele estiver
 * no ar o suficiente para a busca funcionar, esta no ar para servir a capa.
 *
 * Nao da para "descobrir" o no certo em tempo de execucao sem uma ida a rede
 * por capa, e a capa e justamente o que aparece antes de qualquer clique.
 * Uma lista medida e mais barata e mais honesta que uma suposicao.
 */
const AUDIUS_HOSTS_DE_CONTEUDO = [
  "discoveryprovider.audius.co",
  "creatornode2.audius.co",
  "creatornode.audius.co"
];

/**
 * A capa do Audius, apontada para um host que responde.
 *
 * O que NAO fazer aqui: devolver a URL do Audius como ela veio. Era o que
 * este modulo fazia, e o resultado foi a pagina pedindo a capa a um no morto.
 * A URL do Audius nao e um dado do item — e um endereco de um no especifico,
 * e um endereco de no nao deveria vazar para a interface.
 */
function audiusArtwork(entity, field) {
  const url = entity?.[field]?.["480x480"] ?? entity?.[field]?.["150x150"] ?? "";
  if (!url) return "";
  // Só reescrevo o que for conteudo do Audius; uma URL de outro provedor
  // (ou ja reescrita) passa intacta.
  const caminho = String(url).match(/^https?:\/\/[^/]+(\/content\/.+)$/);
  if (!caminho) return url;
  return `https://${AUDIUS_HOSTS_DE_CONTEUDO[0]}${caminho[1]}`;
}

function audiusUrl(permalink, fallbackPath) {
  if (String(permalink ?? "").startsWith("http")) return permalink;
  if (permalink) return `https://audius.co${permalink}`;
  return `https://audius.co/${fallbackPath}`;
}

export function mapAudiusUser(user) {
  if (!user?.id || !user?.name || !user?.handle || user.is_deactivated) return null;
  return {
    id: `audius:user:${user.id}`,
    remoteId: user.id,
    type: "artists",
    name: user.name,
    creator: `@${user.handle}`,
    tags: [user.handle, user.bio, user.location].filter(Boolean),
    tone: "#dedede",
    artworkUrl: audiusArtwork(user, "profile_picture"),
    externalUrl: audiusUrl(user.permalink, user.handle),
    source: "audius",
    sourceLabel: "Audius"
  };
}

export function mapAudiusPlaylist(playlist) {
  if (!playlist?.id || !playlist?.playlist_name || !playlist?.user?.name) return null;
  return {
    id: `audius:playlist:${playlist.id}`,
    remoteId: playlist.id,
    type: playlist.is_album ? "albums" : "playlists",
    name: playlist.playlist_name,
    creator: playlist.user.name,
    tags: [playlist.description].filter(Boolean),
    tone: "#dedede",
    artworkUrl: audiusArtwork(playlist, "artwork"),
    externalUrl: audiusUrl(playlist.permalink, `playlists/${playlist.id}`),
    source: "audius",
    sourceLabel: "Audius"
  };
}
export function mapDeezerTrack(track) {
  const id = String(track?.id ?? "").trim();
  const name = String(track?.title ?? "").trim();
  const creator = String(track?.artist?.name ?? "").trim();
  if (!/^\d+$/.test(id) || !name || !creator || track?.readable === false) return null;
  const preview = /^https:\/\//i.test(String(track?.preview ?? "")) ? track.preview : "";
  const isrc = String(track?.isrc ?? "").trim();
  const artistId = String(track?.artist?.id ?? "").trim();

  return {
    id: `deezer:${id}`,
    remoteId: `deezer:${id}`,
    ...(/^\d+$/.test(artistId) ? { artistRemoteId: `deezer:${artistId}` } : {}),
    type: "tracks",
    name,
    creator,
    tags: [track.album?.title, track.explicit_lyrics ? "Explícita" : ""].filter(Boolean),
    tone: "#a238ff",
    artworkUrl: maiorCapaDeezer(track.album),
    streamUrl: `resolve:${isrc || id}`,
    // `fullOnly: true` — o Deezer entrega 30 s (`audioScope=preview`). **Foi
    // ESTA faixa que tocou previa:** "Funk Brasileiro"/"Brazilian Trap", medido.
    ...SEM_AUDIO_PROPRIO,
    previewUrl: preview || undefined,
    externalUrl: track.link ?? `https://www.deezer.com/track/${id}`,
    durationSeconds: Number(track.duration) || 0,
    source: "deezer",
    sourceLabel: "Deezer · resolver ao tocar",
    popularity: Number(track.rank) || 0,
    ...(isrc ? { isrc } : {})
  };
}

export function mapDeezerArtist(artist) {
  const id = String(artist?.id ?? "").trim();
  const name = String(artist?.name ?? "").trim();
  if (!/^\d+$/.test(id) || !name) return null;
  const fans = Number(artist?.nb_fan) || 0;
  return {
    id: `deezer:artist:${id}`,
    remoteId: `deezer:${id}`,
    type: "artists",
    name,
    creator: fans ? `${fans.toLocaleString("pt-BR")} seguidores` : "Deezer",
    tags: ["Deezer"],
    tone: "#a238ff",
    artworkUrl: maiorCapaDeezer(artist),
    // ------------------------------------------------------------------
    // popularidade NUMERICA — a correcao do defeito "buscar BK nao acha o BK'"
    // ------------------------------------------------------------------
    //
    // Antes este campo NAO EXISTIA aqui. O numero de fas ia apenas para
    // `creator`, formatado para a tela: "427.010 seguidores". Um numero
    // virou rotulo, e um rotulo nao ordena.
    //
    // Medido, Deezer `search/artist?q=BK`, ordem devolvida pela fonte:
    //
    //     1. Bk      65 fas
    //     2. BK      38 fas
    //     3. bk      52 fas
    //     4. BK      31 fas
    //     5. BK' 427.010 fas   <== o artista pedido, em 5o
    //
    // A fonte NAO ordena por popularidade: ordena por semelhanca textual, e
    // "BK" casa melhor com "BK" do que com "BK'". Sao 6.570x de diferenca em
    // fas, e mesmo assim o homonimo de 65 fas vem primeiro.
    //
    // Sem este campo, `server.mjs` pegava os 8 primeiros artistas e os
    // mostrava NA ORDEM DA FONTE — que e a ordem errada. Com ele, a
    // popularidade passa a ser um sinal que o ranking pode usar.
    popularity: fans,
    externalUrl: artist.link ?? `https://www.deezer.com/artist/${id}`,
    source: "deezer",
    sourceLabel: "Deezer"
  };
}

export function mapDeezerAlbum(album) {
  const id = String(album?.id ?? "").trim();
  const name = String(album?.title ?? "").trim();
  const creator = String(album?.artist?.name ?? "").trim();
  if (!/^\d+$/.test(id) || !name || !creator) return null;
  return {
    id: `deezer:album:${id}`,
    remoteId: `deezer:${id}`,
    type: "albums",
    name,
    creator,
    tags: [album.release_date].filter(Boolean),
    tone: "#a238ff",
    artworkUrl: maiorCapaDeezer(album),
    externalUrl: album.link ?? `https://www.deezer.com/album/${id}`,
    durationSeconds: 0,
    source: "deezer",
    sourceLabel: "Deezer"
  };
}

export function mapDeezerPlaylist(playlist) {
  const id = String(playlist?.id ?? "").trim();
  const name = String(playlist?.title ?? "").trim();
  const creator = String(playlist?.user?.name ?? playlist?.creator?.name ?? "Deezer").trim();
  if (!/^\d+$/.test(id) || !name) return null;
  return {
    id: `deezer:playlist:${id}`,
    remoteId: `deezer:${id}`,
    type: "playlists",
    name,
    creator,
    tags: [playlist.description].filter(Boolean),
    tone: "#a238ff",
    artworkUrl: maiorCapaDeezer(playlist),
    externalUrl: playlist.link ?? `https://www.deezer.com/playlist/${id}`,
    source: "deezer",
    sourceLabel: "Deezer"
  };
}

// ===========================================================================
// O `#1545` — *a MAIOR capa que o provedor oferece, e nao a primeira decente*
// ===========================================================================
//
// ***A queixa do operador, palavra por palavra:***
//
//     > ### ***"tente melhorar a qualidade das capas as capas estao meio
//     > ### pixeladas na vitrine"***
//
// ---------------------------------------------------------------------------
// MEDIDO em 2026-10-26 — *`sondas/a-resolucao-das-capas.py`, no `<img>` real*
// ---------------------------------------------------------------------------
//
//     onde                    natural     css          razao    veredicto
//     ------------------------------------------------------------------
//     a capa da vitrine       250x250     388.8x388.8   0.64x   *** PIXELADA ***
//     o fundo da vitrine      250x250    2400.0x1290.0  0.10x   *** PIXELADA ***
//     as capas dos cartoes    250x250     192.2x192.2   1.30x   OK
//
// ***Os cartoes estao BEM.*** *E' isso que descarta a hipotese «a URL esta'
// errada»: a mesma URL, no mesmo ecra, serve um cartao e nao serve a vitrine.*
//
// **O defeito e' o TAMANHO PEDIDO.** *A vitrine mostra a capa a `388,8 px` e o
// app busca uma de `250` — *uma ampliacao de `1,56x`.* **E o fundo, esticado a
// `2400 px`, e' `9,6x`.** *Ampliacao nao inventa pixels: repete-os, e o olho le'
// isso como serrilhado — *mais visivel numa borda redonda, que e' o disco.*
//
// ---------------------------------------------------------------------------
// A CAUSA, e ela e' uma linha repetida em QUATRO sitios
// ---------------------------------------------------------------------------
//
//     const artwork = images.find((image) => Number(image?.width) >= 200)?.url
//                     ?? images[0]?.url ?? "";
//
// ***`find(>= 200)` nao pede a maior: pede A PRIMEIRA QUE CHEGUE.***
//
// *O Spotify devolve `[640, 300, 64]`* — *e `find` para na `300`, porque `640`
// vem primeiro mas a condicao e' «>= 200», nao «a maior».* **Se a ordem vier
// trocada (`[64, 300, 640]`), ele para na `300` de qualquer maneira: e' sempre
// a primeira que passa, nunca a melhor.**
//
// ***E o `?? images[0]` fecha o defeito:*** *se NENHUMA tiver `width`, ele cai
// na primeira da lista — *que pode ser a de `64`.*
//
// > ### ***"A pergunta certa nao e' «qual e' a primeira que serve»: e' «qual e'
// > ### a maior que existe». *A primeira que serve e' uma regra de suficiencia
// > ### numa decisao de qualidade."***
//
// ---------------------------------------------------------------------------
// E O `>= 200` NAO ESTA' ERRADO — *esta' a responder outra pergunta*
// ---------------------------------------------------------------------------
// *Um minimo de `200` faz sentido para um cartao de `192 px`: **qualquer uma
// serve.*** *O que nao faz sentido e' **descartar as maiores**: o `find` para
// assim que encontra uma, e o `640` nunca chega a ser olhado.*
//
// **A cura mantem o minimo e passa a ordenar:**

/**
 * ***A MAIOR capa da lista — com um minimo, e nunca uma pior do que o minimo.***
 *
 * *Regra unica, usada pelos quatro sitios que escolhiam capa* — *o `#301`:
 * duas regras para o mesmo dado acabam por divergir.*
 *
 * @param {Array<{url?: string, width?: number, height?: number}>} images
 * @param {number} [minimo=200]  *o piso: abaixo disto, preferimos a maior de todas*
 * @returns {string}  *a URL, ou `""` se nao houver nenhuma utilizavel*
 */
export function maiorCapa(images, minimo = 200) {
  const lista = (Array.isArray(images) ? images : [])
    .filter((i) => i && typeof i.url === "string" && i.url);
  if (!lista.length) return "";
  // ***A largura pode faltar*** *— o Deezer nem sempre a manda. *Nesse caso
  // vale `0`, e a ordenacao empurra-a para o fim* — *o que e' o que se quer:
  // **uma capa sem medida conhecida nao pode ganhar de uma que se declara.**
  const largura = (i) => Number(i.width) || Number(i.height) || 0;
  const ordenada = [...lista].sort((a, b) => largura(b) - largura(a));
  const maior = ordenada[0];
  // *Se ate' a maior fica abaixo do minimo, devolvemos a maior na mesma* —
  // *e' a melhor que existe, e recusar seria pior do que servir.*
  return maior.url;
}

/**
 * ***A MAIOR capa do Deezer*** *— *ele oferece QUATRO tamanhos e o app usava o
 * segundo menor.*
 *
 * ===========================================================================
 * O `#1545`, a mesma classe de defeito
 * ===========================================================================
 * ***A API do Deezer manda seis campos de capa:***
 *
 *     cover_small    56x56
 *     cover_medium  250x250    <- **o que o app pedia**
 *     cover_big     500x500
 *     cover_xl     1000x1000   <- **o que existe**
 *     cover         (o mesmo que `cover_big`, por omissao deles)
 *
 * *E o `mapDeezerTrack` dizia `cover_medium ?? cover` — *o segundo menor, com o
 * maior como rede.* **E' a mesma regra do `images.find(>= 200)`:** *aceitar o
 * primeiro que serve, quando existe um melhor.*
 *
 * **MEDIDO:** *a capa da vitrine era `250x250` esticada a `388,8 px` — *e o
 * `cover_xl` que existe nos mesmos dados daria `1000x1000`, folgado.*
 *
 * > ### ***"Nao era preciso nenhum pedido novo: o pixel ja' vinha na resposta,
 * > ### *e o app escolhia o tamanho que nao lhe servia."***
 */
export function maiorCapaDeezer(recurso) {
  if (!recurso || typeof recurso !== "object") return "";
  // *A ordem e' do maior para o menor — cobre albuns (`cover_*`) e artistas/playlists (`picture_*`).*
  return String(
    recurso.cover_xl || recurso.cover_big || recurso.cover_medium || recurso.cover ||
    recurso.picture_xl || recurso.picture_big || recurso.picture_medium || recurso.picture || ""
  );
}

/**
 * ***A maior capa do iTunes*** *— *e a URL dele deixa pedir o tamanho que se quer.*
 *
 * ===========================================================================
 * O `#1545`, terceira cara do mesmo defeito
 * ===========================================================================
 * *O iTunes manda `artworkUrl100` (`100x100`) e o app **reescrevia o sufixo**
 * para `300x300`.* **O `100` no fim do campo nao e' o tamanho real: e' so' um
 * nome.** *A URL deles e' um molde:*
 *
 *     https://.../100x100bb.jpg      <- o que vem no campo
 *     https://.../1000x1000bb.jpg    <- **o que se pode PEDIR**
 *
 * ***O iTunes serve `1000x1000` do mesmo ficheiro.*** *O app pedia `300` — *um
 * numero escolhido para um cartao, aplicado tambem a vitrine.*
 *
 * > ### ***"E' o mesmo erro do Deezer: *um tamanho de CARTAO' a decidir por um
 * > ### ecra que mostra a capa a `388 px`."***
 */
export function maiorCapaItunes(result) {
  const crua = String(result?.artworkUrl100 ?? result?.artworkUrl60 ?? "");
  if (!crua) return "";
  // *`1000x1000` e' o teto pratico deles — *acima disso devolvem o mesmo
  // ficheiro, com o mesmo peso.* **Nao vale a pena pedir mais.**
  return crua.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/i, "/1000x1000bb.$2");
}

/**
 * ***A maior capa do Spotify*** *— *a CDN dele tambem aceita qualquer tamanho.*
 *
 * ===========================================================================
 * O `#1545`, quarta cara
 * ===========================================================================
 * *O Spotify devolve `[640, 300, 64]` e o `maiorCapa` ja' escolhe a `640`.*
 * ***Mas a CDN deles aceita um pedido explicito por um tamanho maior*** *— *o
 * `ab67616d00001e02` no caminho tem o tamanho codificado.*
 *
 * **Honestidade:** *o formato do nome e' `ab67616d` + sufixo hexadecimal + o
 * id. **Nao ha' documentacao publica dos tamanhos**, e eu nao consegui medir um
 * tamanho maior do que o `640` que o proprio campo ja' traz.*
 *
 * ***Por isso esta funcao NAO inventa um pedido:*** *devolve o que veio.* *Se um
 * dia se medir que um sufixo maior existe, e' aqui que ele entra — *e o
 * comentario fica a dizer porque ainda nao entrou.*
 */
export function maiorCapaSpotify(images) {
  // *O `maiorCapa` ja' ordena por largura — *e o `640` e' o maior que a API
  // deles declara.* **Nada a acrescentar sem uma medida.**
  return maiorCapa(images);
}

export function mapItunesTrack(result) {
  const id = String(result?.trackId ?? "").trim();
  const name = String(result?.trackName ?? "").trim();
  const creator = String(result?.artistName ?? "").trim();
  const preview = String(result?.previewUrl ?? "").trim();
  if (!/^\d+$/.test(id) || !name || !creator || !/^https:\/\//i.test(preview)) return null;
  return {
    id: `itunes:${id}`,
    remoteId: String(id),
    type: "tracks",
    name,
    creator,
    tags: [result.collectionName, result.primaryGenreName].filter(Boolean),
    tone: "#fa57c1",
    artworkUrl: maiorCapaItunes(result),
    streamUrl: `resolve:${id}`,
    // `fullOnly: true` — o iTunes entrega 30 s (`audioScope=preview`).
    ...SEM_AUDIO_PROPRIO,
    previewUrl: preview || undefined,
    externalUrl: result.trackViewUrl ?? "",
    durationSeconds: Math.round((Number(result.trackTimeMillis) || 0) / 1000),
    source: "itunes",
    sourceLabel: "iTunes · resolver ao tocar"
  };
}

export function mapSpotifyTrack(track) {
  const id = String(track?.id ?? "").trim();
  const name = String(track?.name ?? "").trim();
  const artistNames = (track?.artists ?? []).map((artist) => String(artist?.name ?? "").trim()).filter(Boolean);
  const creator = artistNames.join(", ");
  if (!/^[a-zA-Z0-9]{16,32}$/.test(id) || !name || !creator) return null;
  const preview = /^https:\/\//i.test(String(track?.preview_url ?? "")) ? track.preview_url : "";
  const isrc = String(track?.external_ids?.isrc ?? "").trim();
  const images = Array.isArray(track?.album?.images) ? track.album.images : [];
  const artwork = maiorCapa(images);
  return {
    id: "spotify:" + id,
    remoteId: "spotify:track:" + id,
    type: "tracks",
    name,
    creator,
    ...(artistNames.length ? { artistNames } : {}),
    tags: [track.album?.name, track.album?.release_date, isrc].filter(Boolean),
    tone: "#1ed760",
    artworkUrl: artwork,
    streamUrl: "resolve:" + (isrc || id),
    // `fullOnly: true` — o Spotify entrega 30 s (`audioScope=preview`).
    ...SEM_AUDIO_PROPRIO,
    externalUrl: track.external_urls?.spotify ?? ("https://open.spotify.com/track/" + id),
    durationSeconds: Math.round((Number(track.duration_ms) || 0) / 1000),
    source: "spotify",
    sourceLabel: "Spotify · resolver ao tocar",
    popularity: Number(track.popularity) || 0,
    ...(isrc ? { isrc } : {}),
    ...(preview ? { previewUrl: preview } : {})
  };
}

export function mapSpotifyArtist(artist) {
  const id = String(artist?.id ?? "").trim();
  const name = String(artist?.name ?? "").trim();
  if (!/^[a-zA-Z0-9]{16,32}$/.test(id) || !name) return null;
  const images = Array.isArray(artist?.images) ? artist.images : [];
  const artwork = maiorCapa(images);
  return {
    id: "spotify:artist:" + id,
    remoteId: "spotify:artist:" + id,
    type: "artists",
    name,
    creator: Number(artist?.followers?.total) ? Number(artist.followers.total).toLocaleString('pt-BR') + " seguidores" : "Spotify",
    tags: (artist?.genres ?? []).slice(0, 6),
    tone: "#1ed760",
    artworkUrl: artwork,
    externalUrl: artist?.external_urls?.spotify ?? ("https://open.spotify.com/artist/" + id),
    source: "spotify",
    sourceLabel: "Spotify"
  };
}

export function mapSpotifyAlbum(album) {
  const id = String(album?.id ?? "").trim();
  const name = String(album?.name ?? "").trim();
  const creator = (album?.artists ?? []).map((artist) => String(artist?.name ?? "")).filter(Boolean).join(", ");
  if (!/^[a-zA-Z0-9]{16,32}$/.test(id) || !name || !creator) return null;
  const images = Array.isArray(album?.images) ? album.images : [];
  const artwork = maiorCapa(images);
  return {
    id: "spotify:album:" + id,
    remoteId: "spotify:album:" + id,
    type: "albums",
    name,
    creator,
    tags: [album.release_date, album.album_type].filter(Boolean),
    tone: "#1ed760",
    artworkUrl: artwork,
    externalUrl: album?.external_urls?.spotify ?? ("https://open.spotify.com/album/" + id),
    durationSeconds: 0,
    source: "spotify",
    sourceLabel: "Spotify"
  };
}

