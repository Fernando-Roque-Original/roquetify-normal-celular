// Módulo puro ES (sem imports Node, compatível com navegador, Service Worker e Node).
// Normalização musical, detecção de uploaders/reuploads, autoridade de gravação,
// deduplicação de gravações equivalentes e intercalação de rádio de artista.

const CARACTERES_INVISIVEIS_RE = /[\u200b\u2060-\u2064\ufeff]/g;

const PRESERVAR_VERSAO_RE =
  /\b(?:ao\s+vivo|live|acustic[oa]|acoustic|unplugged|remix|slowed|reverb|sped\s*up|speed\s*up|nightcore|instrumental|versao|version|karaoke|mashup|medley|cover|8d|bass\s*boost(?:ed)?|flip|bootleg|edit|vip|rework|dub|extended|club\s+mix|demo|session)\b/i;

const RUIDO_SEGMENTO_RE = new RegExp(
  [
    "\\bofficial\\s+(?:music\\s+)?video\\b",
    "\\bofficial\\s+audio\\b",
    "\\bofficial\\s+lyric(?:s)?\\s+video\\b",
    "\\bofficial\\s+visuali[sz]er\\b",
    "\\bofficial\\s+mv\\b",
    "\\bofficial\\s+hd\\b",
    "\\bclipe\\s+oficial\\b",
    "\\bvideo\\s*clipe(?:\\s+oficial)?\\b",
    "\\bvideo\\s+oficial\\b",
    "\\baudio\\s+oficial\\b",
    "\\bletra\\s+oficial\\b",
    "\\blyric(?:s)?\\s+video\\b",
    "\\bvisuali[sz]er\\b",
    "^\\s*(?:audio|video|clipe|lyrics?|com\\s+letra|letra|explicit|clean|hd|4k|hq|mv|m\\/v|oficial|official)\\s*$",
    "^\\s*(?:prod\\.?|produzido\\s+por|produced\\s+by)\\b",
    "^\\s*(?:feat\\.?|featuring|ft\\.?|participacao)\\b",
    "^\\s*part\\.?(?=\\s+(?!(?:\\d+|[ivx]+)\\s*$)\\S)"
  ].join("|"),
  "i"
);

const PALAVRAS_CANAL_EXATAS = new Set([
  "oficial",
  "clipe",
  "clipes",
  "lyrics",
  "lyric",
  "topic",
  "records",
  "gravadora",
  "musicbr",
  "uploads",
  "upload",
  "canal",
  "channel",
  "vevo",
  "reupload",
  "reuploads",
  "divulgacao",
  "divulgacoes",
  "playlists",
  "legendado",
  "ost"
]);

const FRASES_CANAL_COMPILACAO_RE =
  /^(?:ex[eé]rcito|central|canal|mundo|portal|acervo|arquivos?|divulga[çc][aã]o|divulga[çc][oõ]es|lan[çc]amentos?|playlist|playlists|conex[aã]o|fam[ií]lia|tropa|casa|point|ba[uú]|rel[ií]quias?)\s+(?:d[aoe]s?\s+)?(?:rap|funk|trap|hip\s*hop|sertanejo|pagode|samba|forr[oó]|piseiro|arrocha|rock|pop|mpb|gospel|reggae|eletr[oô]nica|m[uú]sica|musicas|hits|ost|brasil|br)\b/i;

const SUFIXOS_CANAL_COLADOS = [
  "musicbr",
  "reupload",
  "reuploads",
  "uploads",
  "gravadora",
  "clipe",
  "clipes",
  "lyrics",
  "oficial"
];

const PESO_FONTE = Object.freeze({
  "local-pc": 55,
  deezer: 50,
  spotify: 50,
  itunes: 48,
  "youtube-music": 48,
  ytmusic: 48,
  "youtube-artista": 48,
  musicbrainz: 35,
  bandcamp: 25,
  hearthis: 20,
  audius: 15,
  youtube: 10,
  "youtube-video": 10,
  soundcloud: 5,
  "internet-archive": 5
});

function semAcentoMinusculo(valor) {
  return String(valor ?? "")
    .replace(CARACTERES_INVISIVEIS_RE, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

/**
 * Normaliza texto musical para comparação canônica:
 * remove diacríticos (NFD), converte para minúsculas (pt-BR),
 * troca `;`, `_`, `-`, `/` e demais pontuações/espaços por espaço único e apara.
 */
export function normalizarTextoMusical(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor)
    .replace(CARACTERES_INVISIVEIS_RE, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019\u00b4`]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[;_\-/]+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ehRuidoDeTitulo(segmento) {
  const norm = semAcentoMinusculo(segmento).trim();
  if (!norm) return false;
  if (PRESERVAR_VERSAO_RE.test(norm)) return false;
  return RUIDO_SEGMENTO_RE.test(norm);
}

function limparColchetesRuidosos(texto) {
  let resultado = "";
  let restante = texto;
  while (restante.length > 0) {
    const pOpen = restante.indexOf("(");
    const bOpen = restante.indexOf("[");
    let open = -1;
    let closeChar = ")";
    if (pOpen !== -1 && (bOpen === -1 || pOpen < bOpen)) {
      open = pOpen;
      closeChar = ")";
    } else if (bOpen !== -1) {
      open = bOpen;
      closeChar = "]";
    }
    if (open === -1) break;
    const close = restante.indexOf(closeChar, open + 1);
    if (close === -1) break;
    const inner = restante.slice(open + 1, close);
    if (ehRuidoDeTitulo(inner)) {
      resultado += restante.slice(0, open).trimEnd();
    } else {
      resultado += restante.slice(0, close + 1);
    }
    restante = restante.slice(close + 1);
  }
  return (resultado + restante).replace(/\s+/g, " ").trim();
}

function removerSufixosFeaturingSoltos(texto) {
  // Remove sufixos soltos `feat.`, `ft.`, `part.`, `featuring`, `participação`
  // parando antes de um parêntese/colchete preservado (ex.: `(Ao Vivo)`).
  return texto.replace(
    /\s*(?:[-–—|,]\s*|\s+)(?:feat\.?|featuring|ft\.?|participa[çc][aã]o|part\.?(?=\s+(?!(?:\d+|[ivx]+)(?:\s|$|\)|\]))\S))\s+[^(\[]*?(?=\s*[\(\[]|$)/gi,
    ""
  );
}

/**
 * Limpa ruídos de título (`(Official Video)`, `[Clipe Oficial]`, `(Visualizer)`,
 * `(Lyric Video)`, `(Audio)`, `(Prod. ...)`, `(Explicit)`, `[Explicit]`,
 * sufixos `feat./ft./part.`) preservando versões genuínas (`ao vivo`, `acústico`,
 * `remix`, `slowed`, `sped up`, `instrumental`, `versão`, `version`).
 */
export function limparTituloCanonica(titulo) {
  const original = String(titulo ?? "")
    .replace(CARACTERES_INVISIVEIS_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!original) return "";

  let limpo = limparColchetesRuidosos(original);

  // Remove sufixos finais separados por traço ou pipe que sejam apenas ruído
  for (let passo = 0; passo < 4; passo += 1) {
    const match = /^(.*?)[\s]*[-–—|][\s]*([^-\u2013\u2014|]+)$/.exec(limpo);
    if (!match) break;
    const base = match[1].trim();
    const cauda = match[2].trim();
    if (!base || !ehRuidoDeTitulo(cauda)) break;
    limpo = base;
  }

  limpo = removerSufixosFeaturingSoltos(limpo);
  // Segunda passada caso a remoção de feat. deixe ruído ou colchetes vazios no fim
  limpo = limparColchetesRuidosos(limpo);
  limpo = limpo
    .replace(/[\s\-–—|/,;:]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  return limpo || original;
}

/**
 * Detecta se o nome do artista parece um handle de uploader/canal de reupload
 * em vez de um artista canônico.
 */
export function ehProvavelUploaderHandle(artista, item = null) {
  const raw = String(artista ?? "").replace(CARACTERES_INVISIVEIS_RE, "").trim();
  if (!raw) return false;

  // Handle explícito de rede social (`@usuario`)
  if (/^@[^\s]+$/.test(raw)) return true;

  // Canais de compilação / divulgação de gênero (ex.: `Exército do RAP`, `Central do Funk`)
  if (FRASES_CANAL_COMPILACAO_RE.test(raw)) return true;

  const temMaiuscula = /\p{Lu}/u.test(raw);
  const temEspaco = /\s/.test(raw);

  // Handle minúsculo com hífen ou sublinhado (ex.: `cj-musicbr`, `trap_br`)
  if (!temMaiuscula && /[-_]/.test(raw)) return true;

  // Sublinhado em token único (handles/canais usam `_`, artistas canônicos quase nunca)
  if (!temEspaco && /_/.test(raw)) return true;

  // Handle minúsculo com 2+ dígitos no final (ex.: `joaofmm02`, `rapbr99`)
  if (!temMaiuscula && !temEspaco && /\d{2,}$/.test(raw)) return true;

  // Palavras típicas de canal / reupload / gravadora
  const norm = normalizarTextoMusical(raw);
  const tokens = norm ? norm.split(" ").filter(Boolean) : [];
  if (tokens.some((token) => PALAVRAS_CANAL_EXATAS.has(token))) return true;

  // Palavras de canal coladas ao fim de um handle composto (ex.: `cjmusicbr`, `rapoficial`)
  if (
    tokens.some((token) =>
      token.length > 6 &&
      SUFIXOS_CANAL_COLADOS.some((sufixo) => token.endsWith(sufixo) && token.length > sufixo.length)
    )
  ) {
    return true;
  }

  // SoundCloud sem artistRemoteId com handle minúsculo ou hifenizado
  const source = String(item?.source ?? "").toLocaleLowerCase("pt-BR").trim();
  if (source === "soundcloud" && !item?.artistRemoteId) {
    if (!temMaiuscula && (!temEspaco || /[-_]/.test(raw))) return true;
    if (
      !temEspaco &&
      /[-_]/.test(raw) &&
      /[a-z0-9][-_][a-z0-9]/i.test(raw) &&
      !/^(?:[A-Z][a-z]*-[A-Z][a-z]*)$/.test(raw)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Extrai artista e título reais quando o título traz prefixo numérico e/ou padrão
 * `"07 - Filipe Ret - Libertários Não Morrem"` (comum em reuploads/canais de compilação).
 */
export function extrairArtistaETituloEmbutidos(titulo, artista = "", item = null) {
  const bruto = String(titulo ?? "")
    .replace(CARACTERES_INVISIVEIS_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  const artistaBruto = String(artista ?? "")
    .replace(CARACTERES_INVISIVEIS_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!bruto) {
    return { artistaExtraido: "", tituloExtraido: "" };
  }

  const semNumero = bruto
    .replace(/^\s*(?:faixa\s*|track\s*)?\d{1,3}\s*(?:[-–—.)]\s+|\s+[-–—]\s*)/i, "")
    .trim();
  const base = semNumero || bruto;

  const match = /^([^-\u2013\u2014|]{2,60}?)\s+[-–—]\s+(.{2,160})$/.exec(base);
  if (match) {
    const esquerda = match[1].trim();
    const direita = match[2].trim();
    const direitaNorm = semAcentoMinusculo(direita).trim();
    const direitaSemRuido = limparColchetesRuidosos(direita);
    const direitaEhApenasVersaoOuRuido =
      !direitaSemRuido
      || /^(?:ao\s+vivo|live|acustic[oa]|acoustic|unplugged|remix|slowed|reverb|sped\s*up|speed\s*up|nightcore|instrumental|versao|version|karaoke|mashup|medley|cover|8d|bass\s*boost(?:ed)?)\b/i.test(direitaNorm)
      || ehRuidoDeTitulo(direitaSemRuido);

    if (!direitaEhApenasVersaoOuRuido && !/^\d+$/.test(esquerda)) {
      const artistaNorm = normalizarTextoMusical(artistaBruto);
      const esquerdaNorm = normalizarTextoMusical(esquerda);
      const podeExtrair =
        !artistaNorm
        || ehProvavelUploaderHandle(artistaBruto, item)
        || (Boolean(esquerdaNorm) && esquerdaNorm === artistaNorm);

      if (podeExtrair && esquerdaNorm) {
        return {
          artistaExtraido: esquerda,
          tituloExtraido: limparTituloCanonica(direita)
        };
      }
    }
  }

  return {
    artistaExtraido: "",
    tituloExtraido: limparTituloCanonica(base)
  };
}

function temCapaValida(item) {
  const url = String(item?.artworkUrl ?? item?.artwork ?? "").trim();
  if (url.startsWith("/api/local-library/cover")) return true;
  if (!/^https?:\/\/\S+$/i.test(url)) return false;
  if (/\/d41d8cd98f00b204e9800998ecf8427e\b/i.test(url)) return false;
  if (/roquetify\.svg|default_avatar/i.test(url)) return false;
  return true;
}

function duracaoSegundosDe(item) {
  const valor = Number(item?.durationSeconds ?? item?.duration ?? 0);
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}

/**
 * Pontua a autoridade editorial/canônica de uma gravação para desempatar duplicatas.
 * Gravações oficiais (Deezer, YouTube Music, com artistRemoteId, artista limpo e capa válida)
 * superam com folga reuploads de SoundCloud/YouTube.
 */
export function pontuarAutoridadeDaGravacao(item) {
  if (!item || typeof item !== "object") return -1000;

  const source = String(item.source ?? "").toLocaleLowerCase("pt-BR").trim();
  let pontos = PESO_FONTE[source] ?? 0;

  if (String(item.artistRemoteId ?? "").trim()) pontos += 30;
  if (String(item.isrc ?? "").trim()) pontos += 20;

  const artista = String(item.creator ?? item.artist ?? "").trim();
  if (artista) {
    pontos += ehProvavelUploaderHandle(artista, item) ? -75 : 35;
  } else {
    pontos -= 20;
  }

  if (item.official === true) pontos += 12;
  if (
    String(item.album ?? item.albumName ?? "").trim() ||
    (Array.isArray(item.tags) && item.tags.length > 0 && (source === "deezer" || source === "spotify" || source === "itunes"))
  ) {
    pontos += 10;
  }

  const tituloBruto = String(item.name ?? item.title ?? "").trim();
  if (tituloBruto && limparTituloCanonica(tituloBruto) === tituloBruto) {
    pontos += 8;
  }

  const popularidade = Number(item.popularity ?? item.rank ?? 0);
  if (Number.isFinite(popularidade) && popularidade > 0) {
    pontos += Math.min(15, Math.floor(Math.log10(popularidade + 1) * 2.5));
  }

  if (duracaoSegundosDe(item) > 0) pontos += 5;
  if (temCapaValida(item)) pontos += 12;

  return pontos;
}

function tituloEhDistintivo(tituloNorm) {
  if (!tituloNorm) return false;
  const palavras = tituloNorm.split(" ").filter(Boolean);
  return palavras.length >= 2 || tituloNorm.length >= 10;
}

function duracoesCompativeis(d1, d2) {
  return !d1 || !d2 || Math.abs(d1 - d2) <= 10;
}

/**
 * Colapsa gravações equivalentes mantendo o candidato de maior autoridade
 * na posição mais antiga da lista e preservando versões distintas (Ao Vivo, Remix, etc.).
 */
export function deduplicarGravacoesEquivalentes(lista, opcoes = {}) {
  if (!Array.isArray(lista) || !lista.length) return [];
  const colapsarPorTitulo = Boolean(opcoes?.colapsarPorTitulo);
  const saida = [];
  const gruposPorTitulo = new Map();

  for (const item of lista) {
    if (!item || typeof item !== "object") continue;

    // Preserva itens que não são faixas (artistas, álbuns, playlists, rádios, vídeos) sem colapsar.
    if ((item.type && item.type !== "tracks") || item.isLive === true) {
      saida.push(item);
      continue;
    }

    const tituloBruto = String(item.name ?? item.title ?? "").trim();
    const tituloLimpo = limparTituloCanonica(tituloBruto);
    const tituloNorm = normalizarTextoMusical(tituloLimpo);
    if (!tituloNorm) {
      saida.push(item);
      continue;
    }

    const artistaBruto = String(item.creator ?? item.artist ?? "").trim();
    const artistaNorm = normalizarTextoMusical(artistaBruto);
    const duracao = duracaoSegundosDe(item);
    const ehUploader = ehProvavelUploaderHandle(artistaBruto, item);
    const pontuacao = pontuarAutoridadeDaGravacao(item);
    const distintivo = tituloEhDistintivo(tituloNorm);

    let bucket = gruposPorTitulo.get(tituloNorm);
    if (!bucket) {
      bucket = [];
      gruposPorTitulo.set(tituloNorm, bucket);
    }

    let indiceEquivalente = -1;
    for (let i = 0; i < bucket.length; i += 1) {
      const existente = bucket[i];
      if (!duracoesCompativeis(existente.duracao, duracao)) continue;

      const mesmoArtista = Boolean(existente.artistaNorm && artistaNorm && existente.artistaNorm === artistaNorm);
      const colapsaSemArtista =
        distintivo && (existente.ehUploader || ehUploader || colapsarPorTitulo);

      if (mesmoArtista || colapsaSemArtista) {
        indiceEquivalente = i;
        break;
      }
    }

    if (indiceEquivalente === -1) {
      const posSaida = saida.length;
      saida.push(item);
      bucket.push({
        posSaida,
        artistaNorm,
        duracao,
        ehUploader,
        pontuacao
      });
    } else {
      const existente = bucket[indiceEquivalente];
      if (pontuacao > existente.pontuacao) {
        saida[existente.posSaida] = item;
        existente.artistaNorm = artistaNorm;
        existente.duracao = duracao;
        existente.ehUploader = ehUploader;
        existente.pontuacao = pontuacao;
      }
    }
  }

  return saida;
}

function chaveUrlFaixa(faixa) {
  return String(faixa?.externalUrl ?? faixa?.streamUrl ?? "").trim();
}

function chaveIdFaixa(faixa) {
  return String(faixa?.id ?? "").trim();
}

function tituloNormFaixa(faixa) {
  return normalizarTextoMusical(limparTituloCanonica(faixa?.name ?? faixa?.title ?? ""));
}

function artistaNormFaixa(faixa) {
  return normalizarTextoMusical(faixa?.creator ?? faixa?.artist ?? "");
}

/**
 * Monta uma fila de rádio coerente com o artista e artistas relacionados:
 * - exclui faixas cujo título limpo coincide com `sementeTitulo`;
 * - deduplica por título limpo normalizado, id e url (mantendo maior autoridade);
 * - intercala em round-robin pelos grupos relacionados, inserindo 1 faixa do artista
 *   semente a cada 2 faixas de artistas relacionados;
 * - evita duas faixas consecutivas do mesmo artista salvo quando só restar 1 artista.
 */
export function intercalarRadioDoArtista({
  faixasSemente = [],
  gruposRelacionados = [],
  sementeTitulo = "",
  sementeArtista = "",
  limite = 32
} = {}) {
  const maxItens = Math.max(0, Math.floor(Number(limite) || 0));
  if (maxItens === 0) return [];

  const sementeTituloNorm = normalizarTextoMusical(limparTituloCanonica(sementeTitulo));
  const sementeArtistaNorm = normalizarTextoMusical(sementeArtista);

  const limparGrupo = (lista) => {
    if (!Array.isArray(lista) || !lista.length) return [];
    const filtradas = lista.filter((faixa) => {
      if (!faixa || typeof faixa !== "object") return false;
      const tNorm = tituloNormFaixa(faixa);
      if (!tNorm) return false;
      if (sementeTituloNorm && tNorm === sementeTituloNorm) return false;
      return true;
    });
    return deduplicarGravacoesEquivalentes(filtradas, { colapsarPorTitulo: true });
  };

  const sementeBruta = limparGrupo(faixasSemente);
  const gruposBrutos = (Array.isArray(gruposRelacionados) ? gruposRelacionados : [])
    .map(limparGrupo)
    .filter((grupo) => grupo.length > 0);

  // Resolve conflito de autoridade quando a mesma faixa aparece em múltiplos grupos.
  const melhorPontuacaoPorTitulo = new Map();
  for (const lista of [sementeBruta, ...gruposBrutos]) {
    for (const faixa of lista) {
      const tNorm = tituloNormFaixa(faixa);
      const pts = pontuarAutoridadeDaGravacao(faixa);
      const atual = melhorPontuacaoPorTitulo.get(tNorm);
      if (atual === undefined || pts > atual) {
        melhorPontuacaoPorTitulo.set(tNorm, pts);
      }
    }
  }

  const manterSeMaiorAutoridade = (faixa) => {
    const tNorm = tituloNormFaixa(faixa);
    const melhor = melhorPontuacaoPorTitulo.get(tNorm);
    return melhor === undefined || pontuarAutoridadeDaGravacao(faixa) >= melhor;
  };

  const filaSemente = sementeBruta.filter(manterSeMaiorAutoridade);
  const filasRel = gruposBrutos
    .map((grupo) => grupo.filter(manterSeMaiorAutoridade))
    .filter((grupo) => grupo.length > 0);

  const vistosIds = new Set();
  const vistosUrls = new Set();
  const vistosTitulos = new Set();

  const jaVista = (faixa) => {
    const id = chaveIdFaixa(faixa);
    if (id && vistosIds.has(id)) return true;
    const url = chaveUrlFaixa(faixa);
    if (url && vistosUrls.has(url)) return true;
    const tNorm = tituloNormFaixa(faixa);
    if (tNorm && vistosTitulos.has(tNorm)) return true;
    return false;
  };

  const marcarVista = (faixa) => {
    const id = chaveIdFaixa(faixa);
    if (id) vistosIds.add(id);
    const url = chaveUrlFaixa(faixa);
    if (url) vistosUrls.add(url);
    const tNorm = tituloNormFaixa(faixa);
    if (tNorm) vistosTitulos.add(tNorm);
  };

  const purgarVistas = (fila) => {
    for (let i = fila.length - 1; i >= 0; i -= 1) {
      if (jaVista(fila[i])) fila.splice(i, 1);
    }
  };

  const artistaEfetivo = (faixa, ehSemente) =>
    artistaNormFaixa(faixa) || (ehSemente ? sementeArtistaNorm : "");

  const consumirDeFila = (fila, evitarArtista, ehSemente) => {
    purgarVistas(fila);
    for (let i = 0; i < fila.length; i += 1) {
      const art = artistaEfetivo(fila[i], ehSemente);
      if (!evitarArtista || !art || art !== evitarArtista) {
        return fila.splice(i, 1)[0];
      }
    }
    return null;
  };

  let cursorRel = 0;
  const consumirDeRelacionados = (evitarArtista) => {
    const total = filasRel.length;
    if (!total) return null;
    for (let passo = 0; passo < total; passo += 1) {
      const idx = (cursorRel + passo) % total;
      const faixa = consumirDeFila(filasRel[idx], evitarArtista, false);
      if (faixa) {
        cursorRel = (idx + 1) % total;
        return faixa;
      }
    }
    return null;
  };

  const saida = [];
  let ultimoArtista = "";
  let relacionadasDesdeSemente = 0;

  while (saida.length < maxItens) {
    purgarVistas(filaSemente);
    let temRel = false;
    for (const fila of filasRel) {
      purgarVistas(fila);
      if (fila.length > 0) temRel = true;
    }
    if (!temRel && filaSemente.length === 0) break;

    const querSemente = !temRel || (relacionadasDesdeSemente >= 2 && filaSemente.length > 0);
    let escolhida = null;
    let veioDaSemente = false;

    if (querSemente) {
      escolhida = consumirDeFila(filaSemente, ultimoArtista, true);
      if (escolhida) {
        veioDaSemente = true;
      } else {
        escolhida = consumirDeRelacionados(ultimoArtista);
      }
    } else {
      escolhida = consumirDeRelacionados(ultimoArtista);
      if (!escolhida) {
        escolhida = consumirDeFila(filaSemente, ultimoArtista, true);
        if (escolhida) veioDaSemente = true;
      }
    }

    // Só relaxa a trava de artista consecutivo quando resta apenas 1 artista disponível.
    if (!escolhida) {
      if (querSemente) {
        escolhida = consumirDeFila(filaSemente, "", true);
        if (escolhida) {
          veioDaSemente = true;
        } else {
          escolhida = consumirDeRelacionados("");
        }
      } else {
        escolhida = consumirDeRelacionados("");
        if (!escolhida) {
          escolhida = consumirDeFila(filaSemente, "", true);
          if (escolhida) veioDaSemente = true;
        }
      }
    }

    if (!escolhida) break;
    marcarVista(escolhida);
    saida.push(escolhida);
    ultimoArtista = artistaEfetivo(escolhida, veioDaSemente);
    relacionadasDesdeSemente = veioDaSemente ? 0 : relacionadasDesdeSemente + 1;
  }

  return saida;
}
