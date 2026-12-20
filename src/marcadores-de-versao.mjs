/**
 * Marcadores de versão — a ÚNICA fonte de verdade sobre "esta é a gravação
 * que o usuário pediu, ou é outra coisa?".
 *
 * ---------------------------------------------------------------------------
 * POR QUE ESTE ARQUIVO EXISTE
 * ---------------------------------------------------------------------------
 *
 * Antes dele havia DUAS listas, em dois arquivos, e elas discordavam.
 *
 * `rank.mjs` conhecia 10 classes de variante e escrevia cada uma num campo
 * (`variantType`) que chega na interface. `providers.js` conhecia 7 — e as 7
 * estavam escritas à mão dentro de uma linha só, num `if`:
 *
 *     rank.mjs      cover, tribute, karaoke, instrumental, remix, live,
 *                   acapella, acoustic, demo, rerecording, orchestral
 *     providers.js  live, remix, cover, karaoke, instrumental, slowed, sped up
 *
 * O buraco medido: "Arde Outra Vez (Playback)" — `playback` é marcador de
 * karaokê/base instrumental no Brasil, e o `rank.mjs` o classificava como
 * `karaoke`. O `providers.js` NÃO o conhecia, então o mesmo texto era
 * "original" para quem escolhia o vídeo no YouTube. Um item podia ser
 * simultaneamente "karaokê" para a ordenação e "a faixa original" para a
 * escolha da fonte. Duas opiniões sobre o mesmo fato é um defeito, não uma
 * configuração.
 *
 * ---------------------------------------------------------------------------
 * A REGRA QUE IMPORTA: EXTRAIR ANTES DE NORMALIZAR
 * ---------------------------------------------------------------------------
 *
 * As duas listas antigas testavam o marcador DEPOIS de normalizar. Normalizar
 * remove acentos (NFD + strip de diacríticos) e troca tudo que não é
 * `[a-z0-9]` por espaço. Isso apaga justamente o que distingue um marcador de
 * uma coincidência:
 *
 *     "Ao Vivo"     -> "ao vivo"     (ok, sobrevive)
 *     "Acústico"    -> "acustico"    (sobrevive, mas perde a grafia)
 *     "Ao Vivo)"    -> "ao vivo"     (o parêntese sumiu — era a fronteira!)
 *     "Ao Vivo in"  -> "ao vivo in"  (fronteira perdida, casa por engano)
 *
 * O caso perigoso é o último: sem o parêntese, `\bao vivo\b` casa dentro de
 * "Ao Vivo in Tokyo" tanto quanto em "(Ao Vivo)" — e não há como distinguir
 * "marcador de versão" de "parte do título". Pior: `re-recording` normaliza
 * para `re recording`, e o hífen que ligava as duas metades se foi.
 *
 * Então aqui a extração roda no texto BRUTO, com pontuação intacta, e devolve
 * os marcadores encontrados. Só depois o texto normalizado é usado para
 * comparar títulos.
 *
 * ---------------------------------------------------------------------------
 * INCOMPATIBILIDADE FORTE
 * ---------------------------------------------------------------------------
 *
 * `VERSION_MISMATCH_CAP = 0.40` (limiar adotado do Antra, ver a pesquisa da
 * rodada 1c): quando o candidato tem uma classe de versão DIFERENTE da pedida,
 * a identidade cai para no máximo 40% — não some, porque ainda é a mesma obra,
 * mas deixa de poder vencer a original. Antes o castigo era subtrair 35 pontos
 * de um score que varia em milhares, o que não mudava ordem nenhuma.
 */

/**
 * As 10 classes. A ordem aqui é a ordem de especificidade: quando um texto
 * casa em mais de uma, a PRIMEIRA vence. "Acoustic Live" é acústico, não ao
 * vivo, porque o acústico é a informação mais rara.
 */
export const CLASSES_DE_VERSAO = [
  "karaoke",
  "instrumental",
  "acapella",
  "orchestral",
  "tribute",
  "cover",
  "remix",
  "live",
  "acoustic",
  "demo",
  "rerecording",
  "altered"
];

/**
 * Cada marcador carrega:
 *   `termo`  — regex sobre o texto BRUTO, já normalizado só de caixa.
 *   `tipo`   — uma das classes acima.
 *   `peso`   — quanto penaliza quando o usuário NÃO pediu essa versão.
 *              Escala de 0 a 130, calibrada pelo dado real das buscas-canario.
 *   `forte`  — `true` quando o marcador quase nunca aparece por acaso num
 *              título original. Marcador forte basta sozinho para rebaixar;
 *              fraco (ex.: "version") só conta acompanhado de contexto.
 */
export const MARCADORES = [
  // ---- karaokê / base gravada -------------------------------------------
  // "Playback" no Brasil é a base instrumental usada em culto/apresentação.
  // É o caso que expôs a divergência entre os dois arquivos.
  { termo: /\bkaraok[eê]\b/i, tipo: "karaoke", peso: 130, forte: true },
  { termo: /\bplayback\b/i, tipo: "karaoke", peso: 130, forte: true },
  { termo: /\boriginally performed\b/i, tipo: "karaoke", peso: 130, forte: true },
  { termo: /\bbacking (?:business|track|vocals?)\b/i, tipo: "karaoke", peso: 130, forte: true },
  { termo: /\bmade famous by\b/i, tipo: "karaoke", peso: 120, forte: true },
  { termo: /\bin the style of\b/i, tipo: "karaoke", peso: 120, forte: true },

  // ---- instrumental ------------------------------------------------------
  { termo: /\binstrumental\b/i, tipo: "instrumental", peso: 78, forte: true },
  { termo: /\bemulation\b/i, tipo: "instrumental", peso: 70, forte: false },
  { termo: /\b8 ?bit\b/i, tipo: "instrumental", peso: 88, forte: true },
  { termo: /\bmidi\b/i, tipo: "instrumental", peso: 70, forte: false },
  { termo: /\bno vocals?\b/i, tipo: "instrumental", peso: 76, forte: true },

  // ---- a capella ---------------------------------------------------------
  { termo: /\ba ?capp?ella\b/i, tipo: "acapella", peso: 84, forte: true },
  { termo: /\bvocals? only\b/i, tipo: "acapella", peso: 84, forte: true },

  // ---- orquestral --------------------------------------------------------
  { termo: /\borchestr(a|al|ated)\b/i, tipo: "orchestral", peso: 62, forte: true },
  { termo: /\bsymphonic\b/i, tipo: "orchestral", peso: 62, forte: true },
  { termo: /\bphilharmonic\b/i, tipo: "orchestral", peso: 62, forte: true },

  // ---- tributo -----------------------------------------------------------
  // "tribute" sozinho é fraco: "Tribute" é o NOME de uma música famosa
  // (Tenacious D). Só conta quando ligado a um artista ou a "to".
  { termo: /\btribute (?:to|band|album)\b/i, tipo: "tribute", peso: 110, forte: true },
  { termo: /\btributo a\b/i, tipo: "tribute", peso: 110, forte: true },
  { termo: /\bem homenagem a\b/i, tipo: "tribute", peso: 110, forte: true },

  // ---- cover -------------------------------------------------------------
  { termo: /\bcovers?\b/i, tipo: "cover", peso: 92, forte: true },
  { termo: /\bcover ?(?:by|de)\b/i, tipo: "cover", peso: 92, forte: true },
  { termo: /\breinterpreta(?:tion|cao|ção)\b/i, tipo: "cover", peso: 80, forte: false },

  // ---- remix / edição ----------------------------------------------------
  { termo: /\bremix(?:es|ed)?\b/i, tipo: "remix", peso: 70, forte: true },
  { termo: /\bbootleg\b/i, tipo: "remix", peso: 76, forte: true },
  { termo: /\bmashup\b/i, tipo: "remix", peso: 80, forte: true },
  { termo: /\bnightcore\b/i, tipo: "remix", peso: 74, forte: true },
  { termo: /\b(?:slowed|sped ?up|reverb)\b/i, tipo: "remix", peso: 74, forte: true },
  { termo: /\bfreestyle\b/i, tipo: "remix", peso: 58, forte: false },
  { termo: /\bedit\b/i, tipo: "remix", peso: 52, forte: false },
  { termo: /\bmix\b(?!\s*(?:tape|down))/i, tipo: "remix", peso: 44, forte: false },

  // ---- ao vivo -----------------------------------------------------------
  { termo: /\blive\b/i, tipo: "live", peso: 46, forte: true },
  { termo: /\bao vivo\b/i, tipo: "live", peso: 46, forte: true },
  { termo: /\bconcert\b/i, tipo: "live", peso: 40, forte: false },
  // "Tour" NAO esta mais aqui, e a remocao foi um defeito medido.
  //
  // A regex era `/\btour\b/i`, e em JavaScript `\b` e uma fronteira ASCII: o
  // `é` de "Touré" NAO e caractere de palavra, entao "Tour" terminava ali e o
  // marcador casava. Resultado medido num teste de consenso de artista:
  //
  //     "Sidi Touré"  ->  classificado como `live` (peso 34)
  //
  // O artista legitimo passou a ser uma "versao ao vivo" e levou o teto de
  // 40% — perdendo para `BK'` numa comparacao onde ele era a resposta certa.
  //
  // A licao e maior que o caso: um marcador CURTO e uma PALAVRA COMUM e uma
  // armadilha, porque a fronteira que deveria protege-lo nao funciona em
  // texto acentuado. "Tour" e palavra de nome proprio (Touré, Tournier) e
  // sozinha quase nunca e o que distingue uma versao ao vivo — quem distingue
  // e "Live" e "Ao Vivo", que ja estao acima.
  //
  // Se algum dia for preciso reconhecer "Tour" de novo, tem de ser em
  // contexto: `\b(?:world )?tour \d{4}\b` ou "Tour Edition", nunca a palavra
  // solta.
  { termo: /\btour (?:edition|20\d\d)\b/i, tipo: "live", peso: 34, forte: false },

  // ---- acústico ----------------------------------------------------------
  { termo: /\bacoustic\b/i, tipo: "acoustic", peso: 30, forte: true },
  { termo: /\bac[uú]stico\b/i, tipo: "acoustic", peso: 30, forte: true },
  { termo: /\bunplugged\b/i, tipo: "acoustic", peso: 30, forte: true },
  { termo: /\bviolao e voz\b/i, tipo: "acoustic", peso: 30, forte: true },

  // ---- demo / gravação alternativa ---------------------------------------
  { termo: /\bdemo\b/i, tipo: "demo", peso: 72, forte: true },
  { termo: /\bwork ?tape\b/i, tipo: "demo", peso: 72, forte: true },
  { termo: /\brough mix\b/i, tipo: "demo", peso: 72, forte: true },

  // ---- regravação --------------------------------------------------------
  { termo: /\bre-?record(?:ed|ing)?\b/i, tipo: "rerecording", peso: 66, forte: true },
  { termo: /\bnew version\b/i, tipo: "rerecording", peso: 60, forte: true },
  { termo: /\bregravac[aã]o\b/i, tipo: "rerecording", peso: 66, forte: true },

  // ---- alterada (velocidade, tom, idioma) --------------------------------
  { termo: /\b8d(?: ?audio)?\b/i, tipo: "altered", peso: 76, forte: true },
  { termo: /\bbass ?boost(?:ed)?\b/i, tipo: "altered", peso: 76, forte: true },
  { termo: /\b(?:taylor'?s version)\b/i, tipo: "altered", peso: 64, forte: true },
  { termo: /\b(?:e|em) (?:portugues|ingl[eê]s|espanhol)\b/i, tipo: "altered", peso: 58, forte: false },
  { termo: /\b(?:lower|higher) key\b/i, tipo: "altered", peso: 58, forte: true },
  { termo: /\bpitch(?:ed)?\b/i, tipo: "altered", peso: 54, forte: false },
  // "Version" é o marcador mais fraco que existe: "version" aparece em nome
  // de artista. Só vale acompanhado de um qualificador.
  { termo: /\b(?:radio|extended|alternate|metal|rock|lofi|lo-fi) version\b/i, tipo: "altered", peso: 44, forte: true },
  { termo: /\bvers[aã]o (?:metal|rock|forr[oó]|piseiro|brega|funk|pagode|sertanej[oa]|trap|drill|phonk|lofi|lo-fi|piano|estendida|alternativa)\b/i, tipo: "altered", peso: 68, forte: true }
];

/** Compatibilidade com o nome antigo usado em `rank.mjs`. */
export const PALAVRAS_DE_VARIANTE = MARCADORES;

/** Teto de identidade quando o candidato é de outra versão. Adotado do Antra. */
export const VERSION_MISMATCH_CAP = 0.40;

/**
 * Extrai os marcadores de versão de um texto BRUTO.
 *
 * Não normaliza antes: a pontuação é parte da evidência. O `i` das regexes
 * cuida da caixa; nada mais é alterado.
 *
 * Devolve `{ tipos, tipo, peso, forte }`:
 *   `tipos` — todas as classes encontradas, na ordem de especificidade.
 *   `tipo`  — a vencedora (a mais específica), ou "original".
 *   `peso`  — o maior peso entre os marcadores fortes encontrados.
 *   `forte` — houve ao menos um marcador forte.
 */
export function extrairMarcadores(textoBruto) {
  const texto = String(textoBruto ?? "");
  const tipos = [];
  let peso = 0;
  let forte = false;
  for (const { termo, tipo, peso: p, forte: f } of MARCADORES) {
    if (!termo.test(texto)) continue;
    if (!tipos.includes(tipo)) tipos.push(tipo);
    if (p > peso) peso = p;
    if (f) forte = true;
  }
  return { tipos, tipo: tipos[0] ?? "original", peso, forte };
}

/**
 * A classe de versão de um item de catálogo, lendo título E crédito.
 *
 * `rank.mjs` já fazia isso; agora delega para cá, então não há mais como os
 * dois arquivos discordarem.
 */
export function tipoDeVariante(textoOuItem) {
  const texto = typeof textoOuItem === "object" && textoOuItem !== null
    ? `${textoOuItem.name ?? ""} ${textoOuItem.creator ?? ""}`
    : String(textoOuItem ?? "");
  return extrairMarcadores(texto).tipo;
}

/** O peso da penalidade da variante. Zero para "original". */
export function pesoDaVariante(tipo) {
  const achado = MARCADORES.find((m) => m.tipo === tipo);
  return achado ? achado.peso : 0;
}

/**
 * O usuário PEDIU uma versão? Compara os marcadores da consulta com os do
 * candidato, em vez de procurar um punhado de palavras fixas.
 *
 * A diferença importa: a versão antiga em `providers.js` testava
 * `/\b(live|ao vivo|remix|cover|karaoke|instrumental)\b/` no título PEDIDO —
 * então pedir "Arde Outra Vez (Playback)" não contava como pedir a versão
 * playback, e o candidato certo era penalizado por entregar o que foi pedido.
 */
const ROMANOS_SEQUENCIA = Object.freeze({
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
});

function limparCreditosParaSequencia(textoBruto) {
  return String(textoBruto ?? "")
    .replace(/[\(\[]\s*(?:feat\.?|ft\.?|featuring|participa[cç][aã]o|prod\.?|produced\s+by)\b[^\)\]]*[\)\]]/gi, " ")
    .replace(/\b(?:feat\.?|ft\.?|featuring|participa[cç][aã]o|prod\.?|produced\s+by)\s+.+$/i, " ")
    .replace(/\b\d{1,2}:\d{2}\b/g, " ");
}

function numeroDeSequencia(bruto) {
  const limpo = String(bruto ?? "").trim().toLowerCase();
  if (!limpo) return 0;
  if ( Object.hasOwn(ROMANOS_SEQUENCIA, limpo) ) return ROMANOS_SEQUENCIA[limpo];
  const n = Number.parseInt(limpo, 10);
  return Number.isInteger(n) && n >= 1 ? n : 0;
}

/**
 * Extrai designador explícito de sequência/edição numerada (`V2`, `V.3`, `Versão 2`,
 * `Version 2`, `Ver. 2`, `Pt. 2`, `Part 2`, `Parte II`, `2.0`).
 *
 * Devolve `"v1"`, `"v2"`, ..., `"pt1"`, `"pt2"`, ... ou `null` quando ausente.
 * Não confunde anos de 4 dígitos (`2020`), `8 bit`, `8d`, `mp3`, `m4a` ou `U2`.
 */
export function extrairMarcadorDeSequencia(textoBruto) {
  const texto = limparCreditosParaSequencia(textoBruto);
  if (!texto.trim()) return null;

  const mVersaoPalavra = texto.match(/\b(?:ver(?:s[aã]o|sion|\.)?)\s*([1-9]\d*)(?:\.0)?\b/i);
  if (mVersaoPalavra) {
    const n = numeroDeSequencia(mVersaoPalavra[1]);
    if (n >= 1) return `v${n}`;
  }

  const mVCurto = texto.match(/\bv\.?\s*([1-9]\d*)(?:\.0)?\b/i);
  if (mVCurto) {
    const n = numeroDeSequencia(mVCurto[1]);
    if (n >= 1) return `v${n}`;
  }

  const mPontoZero = texto.match(/(?:^|[^.\d])([2-9])\.0\b/);
  if (mPontoZero) {
    const n = numeroDeSequencia(mPontoZero[1]);
    if (n >= 2) return `v${n}`;
  }

  const mParte =
    texto.match(/\b(?:pt\.?|parte)\s*([1-9]\d*|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/i)
    ?? texto.match(/\bpart\s+([1-9]\d*|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/i)
    ?? texto.match(/\bpart\.\s*([1-9]\d*|x|ix|viii|vii|vi|iv|iii|ii)\b/i);
  if (mParte) {
    const n = numeroDeSequencia(mParte[1]);
    if (n >= 1) return `pt${n}`;
  }

  return null;
}

function canonizarSequencia(marcador) {
  if (!marcador || marcador === "v1" || marcador === "pt1") return null;
  return marcador;
}

function dobrarAcentosECaixa(textoBruto) {
  return limparCreditosParaSequencia(textoBruto)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function normalizarPalavrasBase(textoBruto) {
  return dobrarAcentosECaixa(textoBruto)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function detectarSequenciaSufixoNumerico(consultaBruta, candidatoBruto) {
  const baseConsulta = normalizarPalavrasBase(consultaBruta);
  const candidatoDobrado = dobrarAcentosECaixa(candidatoBruto);
  if (!baseConsulta || !candidatoDobrado) return null;
  if (/\b[2-9]\b/.test(baseConsulta)) return null;

  const termos = baseConsulta
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!termos.length) return null;

  const padraoBase = termos.join("[\\s'\\u2019\\u00b4`-]+");
  const re = new RegExp(
    `(?:^|[^a-z0-9])${padraoBase}\\s+([2-9])(?=\\s*(?:[-\\u2013\\u2014|/:(\\[\\]]|$))(?!\\s*-?\\s*bits?\\b)`
  );
  const match = candidatoDobrado.match(re);
  if (!match) return null;
  return `v${match[1]}`;
}

export function versaoFoiPedida(consultaBruta) {
  const { tipos } = extrairMarcadores(consultaBruta);
  if (tipos.length > 0) return true;
  return canonizarSequencia(extrairMarcadorDeSequencia(consultaBruta)) !== null;
}

/**
 * A decisão de incompatibilidade, num só lugar.
 *
 * `compativel` é `false` quando o candidato traz uma classe de versão ou
 * sequência numerada (`V2`, `Pt. 2`, `Versão 2`, `2.0`, etc.) que a consulta
 * não pediu. Nesse caso quem chama deve aplicar o teto de identidade
 * (`VERSION_MISMATCH_CAP`) ou recusar a substituição silenciosa.
 */
export function compararVersoes(consultaBruta, candidatoBruto) {
  const pedida = extrairMarcadores(consultaBruta);
  const obtida = extrairMarcadores(candidatoBruto);

  const seqPedidaBruta = extrairMarcadorDeSequencia(consultaBruta);
  const seqObtidaBruta = extrairMarcadorDeSequencia(candidatoBruto);
  const seqPedida = canonizarSequencia(seqPedidaBruta);
  const seqObtida = canonizarSequencia(seqObtidaBruta)
    ?? (seqPedida === null ? detectarSequenciaSufixoNumerico(consultaBruta, candidatoBruto) : null);

  if (seqPedida !== seqObtida) {
    return {
      compativel: false,
      pedida: seqPedida ?? pedida.tipo,
      obtida: seqObtida ?? obtida.tipo,
      peso: Math.max(92, pedida.peso, obtida.peso),
    };
  }

  // Sem marcador dos dois lados: nenhuma divergencia de edicao declarada.
  if (obtida.tipos.length === 0 && pedida.tipos.length === 0) {
    return { compativel: true, pedida: seqPedida ?? pedida.tipo, obtida: seqObtida ?? "original", peso: 0 };
  }
  // Exigir o conjunto inteiro: sobreposicao nao autoriza adicionar ou omitir
  // uma caracteristica (acustico ao vivo nao e o acustico de estudio).
  const pediuEssa = obtida.tipos.length === pedida.tipos.length
    && obtida.tipos.every((t) => pedida.tipos.includes(t));
  if (pediuEssa) {
    return { compativel: true, pedida: seqPedida ?? pedida.tipo, obtida: seqObtida ?? obtida.tipo, peso: 0 };
  }
  return { compativel: false, pedida: pedida.tipo, obtida: obtida.tipo, peso: Math.max(pedida.peso, obtida.peso) };
}
