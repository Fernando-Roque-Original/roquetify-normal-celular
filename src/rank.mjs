/**
 * RANQUEAMENTO POR IDENTIDADE MUSICAL
 *
 * ============================================================================
 * O PROBLEMA QUE ESTE ARQUIVO RESOLVE, MEDIDO
 * ============================================================================
 *
 * Busca real `"the weeknd blinding lights"` antes deste modulo:
 *
 *     1. [audius] The Weeknd Blinding Lights - [COVER] —” DJ-M   <<< COVER
 *     2. [audius] The Weeknd - Blinding lights (Pivalk Remix)   <<< REMIX
 *     3. [audius] The Weeknd - Blinding Lights (DJ Luciano Ve…) <<< REMIX
 *     4. [audius] the weeknd - blinding lights (soldat remix)   <<< REMIX
 *     5. [audius] Blinding Lights (The Weeknd Cover) —” Kamileon <<< COVER
 *
 * Nove dos dez primeiros eram cover, remix ou versao. A gravacao oficial
 * ESTAVA na resposta —” a Deezer a devolveu —” e nao aparecia.
 *
 * A causa nao era falta de catalogo. Era a ORDEM. O servidor montava a lista
 * por `prioridade` do provedor, e a Audius tem prioridade 2 enquanto a Deezer
 * tem 6. Entao um cover da Audius ganhava da gravacao oficial da Deezer.
 *
 * O erro de raciocinio, escrito com todas as letras:
 *
 *     eu tratei "fonte que toca inteiro" e "gravacao certa" como se fossem
 *     a MESMA qualidade. Sao duas dimensoes independentes:
 *
 *       IDENTIDADE  —” e a musica que o usuario pediu?
 *       REPRODUCAO  —” essa fonte entrega o audio?
 *
 * Premier a REPRODUCAO sobre a IDENTIDADE produz exatamente o resultado
 * acima: um cover que toca inteiro passa na frente do original que toca
 * inteiro. Ordenar por identidade primeiro, reproducao como desempate, e a
 * correcao.
 *
 * ============================================================================
 * POR QUE ISTO E UMA FUNCAO PURA
 * ============================================================================
 *
 * Nao faz rede, nao le relogio, nao toca no DOM. Entra lista, sai lista
 * ordenada. Isso permite testar com fixtures fixas —” que e a unica forma de
 * travar uma regressao de relevancia. O plano do mapa pede exatamente isso:
 * "mover ranking e deduplicacao para uma funcao pura testavel".
 */

import {
  PALAVRAS_DE_VARIANTE,
  tipoDeVariante as tipoDeVarianteCompartilhado,
  pesoDaVariante as pesoDaVarianteCompartilhado,
  extrairMarcadores,
  compararVersoes,
  versaoFoiPedida,
  VERSION_MISMATCH_CAP
} from "./marcadores-de-versao.mjs";

/**
 * Normaliza para comparacao: sem acento, sem caixa, sem pontuacao.
 * Duplicado de proposito de `search.js` para manter este modulo sem
 * dependencia —” ele tambem roda no servidor, que nao importa `search.js`.
 *
 * ATENCAO: esta funcao NAO serve para detectar marcador de versao. Ela apaga o
 * parentese e o hifen que delimitam o marcador, entao "Ao Vivo in Tokyo" e
 * "(Ao Vivo)" viram a mesma coisa. Para isso use `extrairMarcadores`, que le o
 * texto bruto.
 *
 * ---------------------------------------------------------------------------
 * APOSTROFO: REMOVER, NAO TROCAR POR ESPACO (corrigido 2026-10-20)
 * ---------------------------------------------------------------------------
 * O `[^a-z0-9]+` da ultima linha troca pontuacao por ESPACO. Isso esta certo
 * para hifen e barra ("AC/DC" -> "ac dc") mas ERRADO para apostrofo, porque o
 * usuario digita a palavra SEM ele:
 *
 *     "Fran's Cafe"  ->  "fran s cafe"     <- o apostrofo virou espaco
 *     "Frans Cafe"   ->  "frans cafe"      <- o usuario nao digita apostrofo
 *     iguais? NAO.
 *
 * Efeito medido (RELATADO PELO OPERADOR, "Fran's Cafe do Froid"):
 *     ordenarPorIdentidade("Frans Cafe", ...)
 *       1. "Frans Cafe" / "Alguem Nada A Ver"  identityScore=470  <- irrelevante
 *       2. "Frans Cafe" / "Froid"              identityScore=470
 *       4. "Fran's Cafe"/ "Froid"              identityScore=50   <- a faixa CERTA, ULTIMA
 *
 * A faixa correta perdia 470 a 50 para um homonimo irrelevante. Nao era o
 * acento (o NFD ja funcionava) — era especificamente o apostrofo.
 *
 * A remocao cobre os tres apostrofos que aparecem em catalogo real:
 * reto (U+0027), curvo/tipografico (U+2019) e o agudo usado como apostrofo
 * em texto portugues digitado (U+00B4).
 */
export function normalizar(valor = "") {
  // `null` e `undefined` viram string vazia, NAO a palavra "null".
  //
  // Medido: `String(null)` devolve `"null"`, entao `normalizar(null)` dava
  // `"null"` enquanto `normalizar(undefined)` dava `""` — inconsistente. O
  // caller da linha 526 faz `normalizar(item.name)`, e um item de catalogo com
  // `name: null` passaria a ter a string literal "null" como nome: dois itens
  // sem nome colidiriam na deduplicacao, e uma busca por "null" casaria ambos.
  if (valor === null || valor === undefined) return "";
  return String(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019\u00b4`]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ===========================================================================
// AS PALAVRAS QUE NAO EXISTEM NO CATALOGO — e o «quiseste dizer?»
// ===========================================================================
// ***O defeito, com as palavras do operador:***
//
// > ***"ALGUMAS MUSICAS FAMOSAS TAMBEM POR TEREM ALGUM ERRO DE SEARCH NO NOME
// > NAO APARECEM exemplo crazy diamond do pink floyd se colocar alguma parte do
// > titulo da musica errada aparecem outras"***
//
// ---------------------------------------------------------------------------
// E A PRIMEIRA VIA FOI **MEDIDA E RECUSADA**
// ---------------------------------------------------------------------------
// ***A ideia obvia e tolerar erros por DISTANCIA DE EDICAO.***
//
// ***MEDIDO em 22/10/2026, com vinte pares reais:***
//
//     o MENOR dos que DEVEM casar ....... "floid"/"floyd" ... proximidade=**0.800**
//     o MAIOR dos que NAO devem casar ... "beatles"/"beetles"  proximidade=**0.857**
//
// > ### ***"Uma tolerancia por distancia aceita o INSETO e recusa o erro do
// > ### OPERADOR — exactamente ao contrario."***
//
// ***E o `beatles`/`beetles` e o caso que este ficheiro ja documenta:***
// *e por isso que a tolerancia cega esta fora.*
//
// ---------------------------------------------------------------------------
// E A SEGUNDA VIA USA UMA COISA QUE SO O CATALOGO TEM
// ---------------------------------------------------------------------------
// ***Se o utilizador escreveu `floid` e o catalogo tem `floyd`, a palavra
// `floid` NAO EXISTE EM LADO NENHUM.***
//
// ***E isso e um SINAL — e nao um erro de grafia a adivinhar.***
//
// > ### ***"Nao se adivinha a grafia: pergunta-se ao catalogo."***
//
// ***E e por isso que ela acerta onde a distancia falha:***
//
//     `floid`/`floyd` ....... `floid` nao existe -> corrige
//     `beatles`/`beetles` ... as duas existem   -> **nao toca**
//     uma palavra NOVA ...... nao existe e nao ha candidato -> fica como esta
//
// ---------------------------------------------------------------------------
// E ELA NAO ESCREVE NA PONTUACAO
// ---------------------------------------------------------------------------
// ***Nada em `pontuarIdentidade` muda.*** *A sugestao e uma CAMADA por cima:*
//
//     1. a busca volta fraca (ou vazia)
//     2. ha uma palavra que nao existe no catalogo
//     3. e o candidato mais perto esta a distancia 1
//     -> o app mostra «Quiseste dizer "..."?», e o utilizador CONFIRMA
//
// > ***"A correccao e confirmada pelo utilizador, e nao aplicada em silencio."***
// ===========================================================================

/** *A distancia de edicao entre duas palavras.* **Levenshtein, sem dependencias.** */
export function distanciaDeEdicao(a = "", b = "") {
  const x = String(a);
  const y = String(b);
  if (x === y) return 0;
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  let anterior = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const atual = [i];
    for (let j = 1; j <= y.length; j++) {
      const custo = x[i - 1] === y[j - 1] ? 0 : 1;
      atual[j] = Math.min(atual[j - 1] + 1, anterior[j] + 1, anterior[j - 1] + custo);
    }
    anterior = atual;
  }
  return anterior[y.length];
}

/**
 * **As palavras que a consulta usa e o catalogo NAO conhece.**
 *
 * *Cada uma vem com os candidatos do catalogo, do mais perto ao mais longe.*
 *
 * ***E so entram palavras com 3 letras ou mais*** — *`os`, `a`, `e` nao valem
 * uma correccao, e sugerir «quiseste dizer "o"?» seria pior do que nao sugerir.*
 *
 * @param {string} consulta
 * @param {Array<{name?: string, creator?: string}>} catalogo
 */
export function palavrasDesconhecidas(consulta = "", catalogo = []) {
  const vocabulario = new Set();
  for (const item of Array.isArray(catalogo) ? catalogo : []) {
    for (const p of palavras(item?.name)) if (p) vocabulario.add(p);
    for (const p of palavras(item?.creator)) if (p) vocabulario.add(p);
  }
  if (!vocabulario.size) return [];

  const fora = [];
  for (const p of palavras(consulta)) {
    // **Palavras curtas nao valem uma sugestao** - *e numeros tambem nao.*
    if (p.length < 3 || /^\d+$/.test(p)) continue;
    if (vocabulario.has(p)) continue;

    // ***E o candidato tem de estar PERTO.*** *O limite cresce com a palavra:
    // *`floid` (5) tolera 1; uma de 12 tolera 3.*
    const limite = Math.max(1, Math.floor(p.length / 4));
    const candidatos = [...vocabulario]
      .map((v) => ({ palavra: v, distancia: distanciaDeEdicao(p, v) }))
      .filter((c) => c.distancia > 0 && c.distancia <= limite)
      .sort((a, b) => a.distancia - b.distancia || a.palavra.localeCompare(b.palavra))
      .slice(0, 3);

    fora.push({ palavra: p, candidatos });
  }
  return fora;
}

/**
 * **A sugestao pronta para a tela** — *ou `null` quando nao vale a pena sugerir.*
 *
 * ***A regra dos tres degraus:*** *a busca fraca, a palavra desconhecida, e o
 * candidato a distancia `1`.*
 *
 * > ***"Uma sugestao a distancia `2` ja e um palpite. A distancia `1` e uma
 * > letra trocada, e o utilizador reconhece-a."***
 */
export function sugerirCorrecao(consulta = "", catalogo = []) {
  const fora = palavrasDesconhecidas(consulta, catalogo);
  // **E so a PRIMEIRA palavra desconhecida, com o primeiro candidato a `1`.**
  for (const { palavra, candidatos } of fora) {
    const melhor = candidatos.find((c) => c.distancia === 1);
    if (melhor) {
      return {
        original: consulta,
        corrigida: substituirPalavra(consulta, palavra, melhor.palavra),
        trocada: { de: palavra, para: melhor.palavra },
      };
    }
  }
  return null;
}

/** *Troca UMA palavra na consulta, preservando o resto.* */
function substituirPalavra(consulta, de, para) {
  return String(consulta)
    .split(/\s+/)
    .map((p) => (normalizar(p) === de ? para : p))
    .join(" ");
}

// ---------------------------------------------------------------------------
// QUANTO VALE UM CASAMENTO EXATO, SEGUNDO O TAMANHO DO QUE CASOU
// ---------------------------------------------------------------------------
//
// MEDIDO com a API viva, consulta "be" (2 letras):
//
//     Deezer cru:   Be & os Sadmen(23), B.E.(163), BE(8)
//     nosso top 3:  BE(80), BE(8), Be.(8)          <- e Beyonce?
//     3 MAIORES:    Beyonce(12.855.145), The Beatles(8.147.217), Bee Gees(2.614.959)
//
// O `BE` de 80 fas ganhava de Beyonce, de 12 MILHOES. Medido tambem em "dr":
// `DR` (67 fas) na frente de Drake (24.109.265).
//
// A CAUSA e o tamanho do texto que casou. `nome === consulta` da +120 e
// `consulta.includes(nome)` da +200 — sem olhar QUANTO casou. Casar "be" com
// "BE" e coincidencia de duas letras: o alfabeto tem 26, entao 2 letras
// identificam 1 em 676 nomes possiveis. Casar "envolver" com "Envolver" e
// evidencia de verdade: 8 letras, 1 em 200 bilhoes.
//
// O PESO DO CASAMENTO EXATO PASSA A SER PROPORCIONAL A ESSA INFORMACAO. Com o
// limiar em 6 letras, "be" (2) vale 2/6 do bonus e "beyonce" (7) vale cheio —
// entao a popularidade, que e o desempate, finalmente decide os nomes curtos.
//
// POR QUE 6: uma palavra de 6 letras ja e especifica o bastante para nao ser
// coincidencia entre artistas diferentes, e e curta o bastante para nao punir
// nomes legitimos como "Drake" (5) — que ficam em 5/6, quase cheio. O que a
// escala faz e tirar o PODER ABSOLUTO do casamento de 2-3 letras, nao zerar.
const LETRAS_PARA_CASAMENTO_CHEIO = 6;

// ---------------------------------------------------------------------------
// A CONSULTA CURTA: QUANDO O TEXTO NAO PODE DECIDIR SOZINHO
// ---------------------------------------------------------------------------
//
// MEDIDO, consulta "be", os 40 artistas que a Deezer devolve, com o score
// decomposto (`finalScore = (total*100 + repro*1000) + pop`):
//
//     BE        pop=      80   score=25.667.665
//     BE        pop=       8   score=25.667.665
//     Be.       pop=       8   score=25.667.665
//     Beyonce   pop=12.855.145  score=         999
//
// Vinte e cinco mil vezes. Beyonce marcava ZERO de identidade — nao ha uma
// letra em comum entre "be" e "beyonce" pelo casador de tokens — e o `BE` de
// 80 seguidores marcava tudo, por ser textualmente identico.
//
// O DEFEITO NAO E O PESO, E O QUE O TEXTO PODE PROVAR. Com 2 letras o alfabeto
// produz 676 combinacoes: casar "be" com "BE" nao e evidencia de que o usuario
// quis aquele artista, e coincidencia. Com "beyonce" (7 letras) o casamento
// vale 200 bilhoes de combinacoes — isso sim e evidencia.
//
// A POPULARIDADE JA ESTAVA LA, e nao podia agir: ela e o DESEMPATE, abaixo da
// identidade (ver o comentario longo em `ordenarPorIdentidade`). Desempate so
// decide entre iguais — e 25 milhoes nao empata com 999. A ordem esta CERTA
// como principio (o texto responde "e a gravacao pedida?"), mas ela pressupoe
// que o texto tenha algo a dizer. Numa consulta de 2 letras ele nao tem.
//
// A CORRECAO: abaixo deste tamanho, o texto vale o que ele consegue provar.
// Nao e "ignorar o texto" — e parar de tratar um casamento de 2 letras como
// prova cabal. `fatorDeConsultaCurta` comprime a identidade, e a popularidade
// volta a ter espaco para decidir, que e exatamente o que o Spotify faz.
const LETRAS_DE_CONSULTA_CONFIAVEL = 4;

/**
 * Comprime a IDENTIDADE quando a consulta e curta demais para o texto provar
 * sozinho. Vale 1 a partir de 4 letras.
 *
 * Nao mexe em consultas normais: "bk" (2) e "be" (2) comprimem; "beyonce",
 * "drake", "envolver" e "legiao urbana" ficam intactas.
 */
/**
 * A FAIXA DE INDISTINCAO — o mecanismo que faltava.
 *
 * Ate aqui eu tentei tres coisas, e MEDI as tres:
 *
 *   1. comprimir o casamento exato pelo tamanho do que casou -> nao bastou
 *   2. comprimir o `total` inteiro por um fator -> NO-OP: escala os dois
 *      lados e preserva a razao (256,67/90 = 26/9)
 *   3. comprimir so os bonus literais -> `BE` foi de 256 para 160,67, e
 *      Beyonce continuou em 90. Ainda 1,78x. Ainda nao empata, e o desempate
 *      por popularidade so age em empate EXATO.
 *
 * O erro comum as tres: eu tentava fazer a ARITMETICA do texto chegar num
 * empate. Mas 160,67 nunca vai ser igual a 90 — sao numeros diferentes, e
 * por isso a popularidade de 12,8 milhoes contra 80 nunca era consultada.
 *
 * A FAIXA RESOLVE POR OUTRO CAMINHO: quando a consulta e curta demais para o
 * texto distinguir, os dois itens sao tratados como EMPATADOS, e a
 * popularidade decide. Nao e somar popularidade ao texto — e admitir que
 * naquele intervalo o texto nao sabe a resposta.
 *
 * O LIMITE E DELIBERADO. A faixa vale 120 pontos: `BE` (160,67) e Beyonce
 * (90) caem na mesma faixa; a diferenca de 70,67 esta DENTRO dela. Ja uma
 * busca por nome completo nao tem faixa nenhuma (o fator devolve 0) e o texto
 * ordena como sempre ordenou — "beyonce" continua trazendo Beyonce primeiro.
 */
/**
 * Ha popularidade REAL para desempatar? Zero e ausencia de dado, nao "ninguem
 * ouve" — ver `popularidadeDe`. A faixa so pode calar o texto quando os dois
 * lados tem numero para decidir no lugar dele.
 */
function temPopularidade(x) {
  // ESTA FUNCAO E CHAMADA COM O ENVELOPE DO SORT, NAO COM O ITEM.
  //
  // Duas correcoes erradas minhas antes de acertar, e as duas por nao ter
  // olhado QUEM chama:
  //
  //   1. Eu li `x?.popularidade` — o nome do LAÇO. O item cru carrega
  //      `popularity`. Errado.
  //   2. Troquei por `popularidadeDe(x)`, que le `popularity` do ITEM. Mas o
  //      `sort` nao compara itens: compara ENVELOPES `{ item, indice, p,
  //      reproducao, categoria, popularidade, desempatePopularidade }` — ver
  //      o `.map()` que os monta. No envelope o campo JA foi normalizado para
  //      `popularidade`. Errado de novo.
  //
  // A SONDA mostrou o que nenhuma leitura tinha mostrado:
  //
  //     SONDA cmp a=undefined ta=90 b=undefined tb=160,67
  //               dif=70,67 popA=false popB=false
  //
  // `a.name` era `undefined` — porque `a` e o envelope, e o nome mora em
  // `a.item.name`. E `popA` era `false` com 80 fas na mao.
  //
  // Entao aceito os dois formatos: o envelope (`popularidade`, ja normalizado)
  // e o item cru (`popularity`). Assim a funcao serve a quem a chamar.
  if (Number(x?.popularidade ?? 0) > 0) return true;
  return popularidadeDe(x) > 0;
}

/**
 * E um PERFIL DE USUARIO disfarcado de artista?
 *
 * MEDIDO ao vivo, busca "be" pelos artistas da Audius:
 *
 *     name='Be'                 creator='@Be'
 *     name='BE'                 creator='@BEwont'
 *     name='be back soon X'     creator='@nomadfox'
 *     name='Dan be'             creator='@DanBe'
 *
 * TODOS com popularidade 0, e o `creator` sempre um handle com "@". Nao sao
 * artistas de catalogo: sao contas de usuario cujo NOME e texto livre — e por
 * isso o nome coincide literalmente com a consulta. "Be" de "@Be" marcava
 * 233,67 contra 90 de Beyonce, e vencia.
 *
 * O projeto JA TINHA resolvido isto do lado do `creator` (ver `herdaArtista`:
 * "@bk21" roubava a identidade de "bk"), mas nao do lado do `name` — que e o
 * campo que `pontuarIdentidade` mais premia.
 *
 * A ASSINATURA, e as duas condicoes juntas de proposito:
 *   1. o credito e um handle ("@...") — e o que a Audius usa para conta
 *   2. nao ha numero de popularidade — nenhum artista de catalogo vem assim
 *
 * AS DUAS JUNTAS sao o que torna isto seguro: um artista real com "@" no
 * credito mas com fas NAO e marcado, e um item sem fas mas sem "@" (um
 * artista obscuro da Deezer) tambem nao. So cai aqui quem tem as duas marcas
 * de conta de usuario.
 */
function ehPerfilDeUsuario(item) {
  const credito = String(item?.creator ?? "").trim();
  return credito.startsWith("@") && !temPopularidade(item);
}

function faixaDeIndistincao(consulta) {
  const letras = String(consulta ?? "").replace(/[^\p{L}\p{N}]/gu, "").length;
  if (letras >= LETRAS_DE_CONSULTA_CONFIAVEL) return 0;
  return 120;
}

function fatorDeConsultaCurta(consulta) {
  const letras = String(consulta ?? "").replace(/[^\p{L}\p{N}]/gu, "").length;
  if (letras >= LETRAS_DE_CONSULTA_CONFIAVEL) return 1;
  // O PISO E BAIXO DE PROPOSITO, e o numero saiu de medicao, nao de gosto.
  //
  // MEDIDO, consulta "be", a razao crua entre o casamento literal e o
  // candidato popular:
  //
  //     BE        ident=256,67   (nome identico, +200 e +120)
  //     Beyonce   ident= 90,00   (prefixo, so a cobertura)
  //     razao = 2,85x
  //
  // A popularidade e o DESEMPATE, entao ela so age com identidades IGUAIS —
  // 2,85x nunca empata. Com o fator de 0,5 (letras/4) a razao cai para 1,43x:
  // ainda nao empata. O fator tem de levar os dois para a MESMA faixa, e e
  // isso que 0,1 faz: o texto continua ordenando (256 > 90 continua verdade),
  // mas a distancia deixa de ser intransponivel para 12 milhoes de fas.
  //
  // NAO E "IGNORAR O TEXTO": e reconhecer que numa consulta de 2 letras o
  // texto NAO PROVA qual artista o usuario quis — 676 combinacoes possiveis —
  // e por isso nao pode decidir sozinho. Quem sabe e a popularidade.
  return Math.max(0.1, letras / 20);
}

/**
 * Fator 0..1 que diz quanto um casamento exato de `texto` vale, dado o
 * tamanho do texto que casou. Vale 1 a partir de 6 letras.
 */
function pesoDoCasamentoExato(texto) {
  const letras = String(texto ?? "").replace(/[^\p{L}\p{N}]/gu, "").length;
  return Math.min(1, letras / LETRAS_PARA_CASAMENTO_CHEIO);
}

/**
 * AS PALAVRAS DE VARIANTE MORARAM AQUI, E NAO MORAM MAIS.
 *
 * Havia uma copia desta lista neste arquivo e OUTRA em `providers.js`, com
 * conteudos diferentes — 10 classes contra 7. O mesmo item era "karaoke" para
 * a ordenacao e "original" para a escolha da fonte no YouTube. Duas opinioes
 * sobre o mesmo fato e um defeito, nao uma configuracao.
 *
 * Agora existe uma fonte unica: `src/marcadores-de-versao.mjs`. Ela tambem
 * corrige um erro que as duas copias tinham — ambas testavam os marcadores
 * DEPOIS de normalizar, e normalizar apaga o parentese e o hifen que
 * delimitavam o marcador. La a extracao roda no texto bruto.
 *
 * `PALAVRAS_DE_VARIANTE` continua sendo reexportado para nao quebrar quem
 * importava daqui.
 */
export { PALAVRAS_DE_VARIANTE } from "./marcadores-de-versao.mjs";

/**
 * Classifica o TIPO DE VARIANTE de um item.
 *
 * Delega para o modulo compartilhado. O peso entra no score, entao "karaoke"
 * pesa mais que "live" — e a ordem esta certa: uma faixa ao vivo ainda e a
 * musica, uma de karaoke nao.
 */
export function tipoDeVariante(item) {
  return tipoDeVarianteCompartilhado(item);
}

function pesoDaVariante(tipo) {
  return pesoDaVarianteCompartilhado(tipo);
}

/**
 * Separa a consulta em titulo e artista, quando possivel.
 *
 * Nao ha separador confiavel: o usuario escreve "the weeknd blinding lights"
 * e a ordem e livre. A estrategia e reconhecer o ARTISTA por evidencia —” se
 * um item do resultado tem `creator` cujas palavras aparecem na consulta e
 * cujo `name` tambem aparece, isso revela a divisao. Ver `pontuarLista`.
 */
function palavras(valor) {
  return normalizar(valor).split(" ").filter(Boolean);
}

/**
 * Cobertura: quanto da consulta aparece neste campo, de 0 a 1.
 * Diferente de `includes` porque tolera ordem trocada e palavra no meio.
 */
function cobertura(consulta, campo) {
  const alvo = palavras(campo);
  if (!alvo.length) return 0;
  const conjunto = new Set(alvo);
  const q = palavras(consulta);
  if (!q.length) return 0;
  let achadas = 0;
  for (const p of q) if (conjunto.has(p)) achadas += 1;
  return achadas / q.length;
}

/**
 * O ARTIGO INICIAL — "The", "Os", "A" — NAO E IDENTIDADE.
 *
 * ===========================================================================
 * O DEFEITO MEDIDO
 * ===========================================================================
 *
 * Busca "beatles". Resultado antes desta correcao:
 *
 *     1. "Beatles"        Mola            pop=  246.749   <<< um HOMONIMO
 *     2. "Let It Be"      The Beatles     pop=  892.844
 *     3. "Here Comes..."  The Beatles     pop=  886.736
 *
 * O primeiro item e uma musica CHAMADA "Beatles", de um artista chamado Mola.
 * A banda The Beatles — 8 milhoes de fas — nao aparecia em primeiro porque
 * `nome === consulta` dava +120 a um titulo homonimo, enquanto "The Beatles"
 * como ARTISTA nao valia o mesmo.
 *
 * A causa e uma assimetria de uma palavra: "beatles" e palavra inteira dentro
 * do artista "The Beatles", e nao e palavra dentro do TITULO de nenhuma faixa
 * da banda. Entao o homonimo ganhava no texto e a popularidade — que e o
 * DESEMPATE, e nao decide entre desiguais — nao podia agir.
 *
 * ===========================================================================
 * POR QUE A CORRECAO E NO ARTIGO, E NAO UM PESO NOVO
 * ===========================================================================
 *
 * O que separa os dois casos e uma palavra que nao carrega informacao:
 * "the". Ninguem que digita "beatles" esta pedindo a palavra "the"; ela esta
 * ali por gramatica. A prova esta no proprio catalogo:
 *
 *     usuario digita     catalogo tem        deveria casar?
 *     "beatles"          "The Beatles"       SIM  (artigo e ruido)
 *     "the beatles"      "The Beatles"       SIM  (identico)
 *     "beatles"          "Beatles"           SIM  (identico)
 *     "the"              "The Beatles"       nao — consulta vazia apos o artigo
 *
 * A ultima linha e o limite: se a consulta INTEIRA for artigo, nao se remove
 * nada. Sem essa guarda, "the" viraria consulta vazia e casaria com tudo.
 *
 * ===========================================================================
 * POR QUE ESTE E O LUGAR CERTO, E NAO A POPULARIDADE
 * ===========================================================================
 *
 * A tentacao era dar mais peso a popularidade. Mas a popularidade e o
 * DESEMPATE — ela so decide entre identidades iguais, e 470 nunca empata com
 * 120. O conserto tinha de ser no texto, para que as duas identidades
 * chegassem EMPATADAS e a popularidade pudesse finalmente decidir. E o que
 * este normalizador faz: com o artigo removido, "beatles" e palavra inteira
 * nas duas leituras e a comparacao vira honesta.
 *
 * `ARTIGOS_INICIAIS` cobre os idiomas que aparecem no catalogo real. O
 * apostrofo fica de fora de proposito: "The" e artigo, "The'" nao existe, e
 * apaga-lo destruiria nomes como "BK'".
 */
const ARTIGOS_INICIAIS = new Set([
  "the", "a", "an", "o", "os", "as", "um", "uma",
  "el", "la", "los", "las", "le", "les", "il", "lo",
  "der", "die", "das", "de", "het"
]);

/**
 * Remove o artigo inicial de uma consulta normalizada, se houver um e se
 * sobrar alguma coisa.
 *
 * Devolve "" quando a consulta INTEIRA e artigo — quem chama trata "" como
 * "nao sei nada", e nao como "casa com tudo".
 */
export function semArtigoInicial(consultaNormalizada) {
  const c = String(consultaNormalizada ?? "").trim();
  if (!c) return "";
  const partes = c.split(" ").filter(Boolean);
  if (partes.length < 2) return c;
  if (!ARTIGOS_INICIAIS.has(partes[0])) return c;
  const sem = partes.slice(1).join(" ").trim();
  // O PISO: se o que sobra tem menos de 2 letras, o artigo era o conteudo.
  return sem.replace(/[^a-z0-9]/g, "").length >= 2 ? sem : c;
}

/**
 * A comparacao de nome/artista passa a olhar DUAS leituras: a literal e a
 * sem artigo inicial. Vale a MELHOR das duas.
 *
 * Este e o ponto onde o "The" deixa de ser uma vantagem de um lado so. Um
 * item que se chama "The Beatles" e consultado como "beatles" agora casa
 * igual a um item que se chama "Beatles" — que e o correto, porque para quem
 * digita sao a mesma banda.
 */
function melhorLeitura(consultaCrua, candidatoCruo) {
  const literal = normalizar(candidatoCruo);
  const semArtigo = semArtigoInicial(literal);
  const consultaSemArtigo = semArtigoInicial(normalizar(consultaCrua));
  return { literal, semArtigo, consultaSemArtigo };
}

/**
 * Quanto do NOME do item e coberto pelas palavras da consulta.
 * Pega o caso "Blinding Lights" dentro de "the weeknd blinding lights".
 */
function nomeCoberto(consulta) {
  const q = new Set(palavras(consulta));
  const qCru = normalizar(consulta);
  return (item) => {
    const n = palavras(item?.name);
    if (!n.length) return 0;
    let achadas = 0;
    for (const p of n) if (q.has(p)) achadas += 1;
    // ------------------------------------------------------------------
    // O PREFIXO, QUANDO A CONSULTA E CURTA
    // ------------------------------------------------------------------
    //
    // MEDIDO, consulta "be": quem o usuario espera ver comeca com "be" —
    //
    //     Beyonce      igual=false  comeca-com=true
    //     Bee Gees     igual=false  comeca-com=true
    //     Bebe Rexha   igual=false  comeca-com=true
    //     BE           igual=true   comeca-com=true   <- o unico que pontuava
    //
    // A cobertura exigia a PALAVRA INTEIRA (`q.has(p)`), entao "beyonce" nunca
    // casava com "be" e Beyonce marcava ZERO de identidade. A tela enchia de
    // artistas chamados literalmente "BE" — porque eram os unicos que casavam.
    //
    // E o que qualquer pessoa espera de um campo de busca: digitar o comeco do
    // nome traz os nomes que comecam assim. O prefixo e o comportamento padrao
    // em todo buscador, e a ausencia dele era o defeito de raiz por baixo do
    // defeito dos homonimos.
    //
    // VALE MENOS QUE A PALAVRA INTEIRA (0,6): "be" dentro de "Beyonce" e um
    // bom sinal, mas nao e tao bom quanto a palavra exata. Assim "BE" continua
    // ganhando no TEXTO — que e o correto — e a popularidade decide entre os
    // que comecam com "be", que e o que o usuario quer.
    //
    // O LIMITE DE 2 LETRAS e o mesmo que a busca aceita: abaixo disso o
    // prefixo casaria com meio catalogo e nao seria sinal nenhum.
    if (qCru.length >= 2) {
      let prefixo = 0;
      for (const p of n) {
        if (p !== qCru && p.startsWith(qCru)) prefixo += 1;
      }
      if (prefixo > 0) achadas += prefixo * 0.6;
    }
    return achadas / n.length;
  };
}

/**
 * Pontua UM item contra a consulta.
 *
 * As dimensoes, em ordem de importancia:
 *
 *  1. IDENTIDADE (0..400) —” nome e artista cobertos pela consulta, com
 *     bonus forte quando o nome INTEIRO do item esta na consulta. E isto que
 *     faz "Blinding Lights" da Deezer ganhar de
 *     "The Weeknd Blinding Lights - [COVER]" da Audius.
 *  2. PENALIDADE DE VARIANTE (0..130) —” cover, remix, karaoke.
 *  3. ISRC PRESENTE (+25) —” identidade verificavel, nao texto parecido.
 *  4. DURACAO PLAUSIVEL (+/-) —” 0s ou absurdo e sinal de dado ruim.
 *
 * A REPRODUCAO NAO ENTRA AQUI de proposito. Ela e o DESEMPATE, aplicado
 * depois em `ordenarPorIdentidade`. Misturar as duas foi o defeito original.
 */
export function pontuarIdentidade(query, item) {
  if (!item) return { total: 0, identidade: 0, variante: "original", penalidade: 0, bonus: 0, divisao: 0 };
  const consulta = normalizar(query);
  if (!consulta) return { total: 0, identidade: 0, variante: "original", penalidade: 0, bonus: 0, divisao: 0 };

  const nome = normalizar(item.name);
  const artista = normalizar(item.creator);
  const q = palavras(consulta).length;

  // ------------------------------------------------------------------------
  // A LEITURA SEM ARTIGO INICIAL — declarada aqui, e NAO mais abaixo
  // ------------------------------------------------------------------------
  //
  // Estas tres constantes sao usadas em varios blocos ao longo da funcao. Elas
  // nasceram la embaixo, junto do primeiro bloco que precisou delas, e isso
  // quebrou na primeira vez que um bloco ANTERIOR passou a usa-las:
  //
  //     ReferenceError: Cannot access 'nomeSemArtigo' before initialization
  //
  // `const` vive na zona morta temporal, entao "declarar depois" e o mesmo que
  // nao declarar. Elas sobem para o topo, junto de `nome` e `artista`, porque
  // sao a MESMA informacao vista de outro angulo — nao sao um calculo local.
  //
  // Um item chamado "The Beatles" consultado como "beatles" nao casava com
  // nada, porque `"beatles".includes("the beatles")` e falso. Ver
  // `semArtigoInicial` para a medicao completa.
  const consultaSemArtigo = semArtigoInicial(consulta);
  const nomeSemArtigo = semArtigoInicial(nome);
  const artistaSemArtigo = semArtigoInicial(artista);

  let identidade = 0;

  // ------------------------------------------------------------------------
  // 1. A DIVISAO CORRETA —” o sinal que eu estava perdendo
  // ------------------------------------------------------------------------
  //
  // MEDIDO, busca real "adele hello":
  //
  //     upload de terceiro   "Adele - Hello" por "komara"   -> 470
  //     GRAVACAO OFICIAL     "Hello"         por "Adele"    -> 330
  //
  // O upload ganhava. E o motivo e sutil: quem subiu colocou "Adele - Hello"
  // como TITULO, entao o texto do upload contem a consulta INTEIRA e bate
  // tudo. A oficial tem o titulo certo ("Hello") e o artista certo
  // ("Adele") —” mas nenhum dos dois campos, sozinho, cobre a consulta.
  //
  // A minha pontuacao premiava "um campo que contem tudo" e NAO premiava
  // "dois campos que juntos dao tudo". Isso esta invertido, e a inversao
  // tem nome: separar corretamente entre nome e artista e o sinal MAIS
  // FORTE de que o item e a gravacao pedida. Enquanto isso, enfiar o
  // artista no titulo e exatamente o que upload de terceiro faz —” nao
  // prova nada e deveria custar, nao render.
  //
  // Este bloco e o que separa a oficial do upload sem depender de ISRC.
  const conjuntoNome = new Set(palavras(nome));
  const conjuntoArtista = new Set(palavras(artista));
  let doNome = 0;
  let doArtista = 0;
  let semDono = 0;
  for (const p of palavras(consulta)) {
    const emNome = conjuntoNome.has(p);
    const emArtista = conjuntoArtista.has(p);
    if (emNome === emArtista) {
      // Em nenhum dos dois, ou nos dois (nome que repete o artista).
      if (emNome) doNome += 1;
      else semDono += 1;
    } else if (emNome) doNome += 1;
    else doArtista += 1;
  }
  let divisao = 0;
  // Toda palavra da consulta tem dono e os dois campos participam: e a
  // assinatura de "artista + titulo", que e como o usuario digita.
  if (!semDono && doNome > 0 && doArtista > 0) {
    divisao = Math.round(260 * ((doNome + doArtista) / q));
    // Bonus quando o NOME do item e exatamente a parte do nome, sem sobra:
    // "Hello" e nao "Hello (Live) (Remix) (feat. X) [Official Video]".
    if (palavras(nome).length === doNome) divisao += 40;
  }

  identidade += divisao;

  // Nome exato na consulta. "Blinding Lights" dentro de
  // "the weeknd blinding lights" — o caso que importa.
  //
  // O TESTE DEIXOU DE SER SUBSTRING, MAS NAO VIROU SUBCONJUNTO.
  //
  // O problema: `consulta.includes(nome)` e uma comparacao de substring no
  // texto inteiro, e ela DESABA quando o nome carrega um artigo —
  // `"beatles".includes("the beatles")` e falso. O efeito medido, busca
  // "beatles":
  //
  //     "Beatles"      / Mola         +200 +120  =  470   <<< HOMONIMO
  //     "The Beatles"  / The Beatles     0 +  0  =  265
  //
  // A banda de 8 milhoes de fas perdia de uma musica chamada "Beatles" porque
  // o artigo no nome dela impedia o `includes` de casar. O mesmo defeito
  // atingia "The Weeknd", "Os Mutantes", "A Cor do Som".
  //
  // A PRIMEIRA TENTATIVA DE CONSERTO FOI PIOR, e o teste
  // "ISOLAMENTO: o bonus de nome IGUAL e decisivo" pegou:
  //
  //     se eu pedisse "todas as palavras do nome estao na consulta",
  //     "hello hello" casaria com a consulta "adele hello" — porque
  //     {hello} esta contido em {adele, hello}.
  //
  // MEDIDO no backup, com o `includes`: "hello hello" 482,5 e
  // "adele hello" 542,5 — o item que E a consulta vencia. Com o subconjunto
  // frouxo: 682,5 contra 542,5, invertendo. O item que so REPETE uma palavra
  // passava na frente do item que e exatamente o que o usuario digitou.
  //
  // A CORRECAO CERTA e COMPARAR AS SEQUENCIAS, nao os conjuntos: a consulta
  // tem de CONTER o nome como uma sequencia contigua de palavras, com ou sem
  // o artigo inicial dos dois lados. Assim "the weeknd blinding lights" contem
  // "blinding lights" (sequencia), "beatles" contem "beatles" (apos remover o
  // artigo de "the beatles"), e "adele hello" NAO contem "hello hello" porque
  // a sequencia nao aparece.
  const contemSequencia = (agulha, palheiro) => {
    const a = palavras(agulha);
    const h = palavras(palheiro);
    if (!a.length || a.length > h.length) return false;
    for (let i = 0; i + a.length <= h.length; i++) {
      let bate = true;
      for (let j = 0; j < a.length; j++) {
        if (h[i + j] !== a[j]) { bate = false; break; }
      }
      if (bate) return true;
    }
    return false;
  };
  const nomeCasou =
    (nome && consulta.includes(nome)) ||
    (nomeSemArtigo && contemSequencia(nomeSemArtigo, consultaSemArtigo));
  if (nomeCasou) {
    identidade += 200 * (palavras(nome).length / q) * pesoDoCasamentoExato(nome) * fatorDeConsultaCurta(consulta);
  }

  // Artista exato na consulta. Mesmo tratamento de artigo do bloco acima:
  // `"beatles".includes("the beatles")` e falso, e era por isso que buscar a
  // banda nao premiava os itens DELA.
  const artistaCasou =
    (artista && consulta.includes(artista)) ||
    (artistaSemArtigo && contemSequencia(artistaSemArtigo, consultaSemArtigo));
  if (artistaCasou) {
    identidade += 90 * (palavras(artista).length / q) * pesoDoCasamentoExato(artista) * fatorDeConsultaCurta(consulta);
  }

  // ------------------------------------------------------------------------
  // 1b. A CONSULTA DE UMA PALAVRA —” quando "bk" e um ARTISTA, nao um titulo
  // ------------------------------------------------------------------------
  //
  // MEDIDO, busca "BK" (a queixa do usuario: "so aparece BK no app e nao
  // aparece nenhuma musica do autor BK, como no Spotify"):
  //
  //     pos  3.  'bk'      —” 'Estevie'          score=470   <- nao e o artista
  //     pos  6.  'BK'      —” 'Sidi Touré'       score=495   <- nao e o artista
  //     pos  7.  'Musicas de amor nunca mais' —” 'BK''  score=185  <- E O ARTISTA
  //
  // O artista certo estava em SETIMO, atras de dois homonimos.
  //
  // A CAUSA e geometrica, e cai direto do bloco 1 acima. A DIVISAO exige
  // `doNome > 0 && doArtista > 0` —” uma palavra da consulta em CADA campo.
  // Com uma palavra so isso e impossivel: ela cai inteira de um lado.
  //
  //     consulta "bk", item "Planos" de "BK'"
  //         doNome=0  doArtista=1  -> divisao=0  -> identidade 160
  //     consulta "bk", item "BK" de "Sidi Touré"
  //         doNome=1  doArtista=0  -> divisao=0  -> identidade 470
  //
  // Repare que a divisao nao dispara NOS DOIS —” ela nao e o desempate. Quem
  // separa e a LINHA 240 (`nome exato na consulta`, +200) mais a linha 252
  // (`nome === consulta`, +120), que so olham o NOME. Resultado: com uma
  // palavra, o rankeador premia quem tem a palavra no TITULO e ignora quem
  // tem a palavra no ARTISTA. Buscar artista de nome curto era, na pratica,
  // impossivel.
  //
  // POR QUE ISSO NAO PODE SER CORRIGIDO COM POPULARIDADE: a popularidade e
  // desempate, e 470 nao empata com 160. Ela resolveu o caso dos ARTISTAS
  // (todos empatados em 470) mas nao este, onde a diferenca e de texto.
  //
  // A CORRECAO respeita a assimetria real: quando o item tem o artista
  // exato e o titulo e OUTRA COISA, isso e um sinal forte de que o item e
  // "uma musica do artista X" —” que e exatamente o que o usuario pediu ao
  // digitar o nome de um artista. Nao pode valer o mesmo que um titulo
  // homonimo, mas precisa valer MAIS do que vale hoje (zero).
  //
  // O LIMITE E DELIBERADO: dou o bonus so quando a consulta INTEIRA e o
  // artista e o nome NAO repete a consulta. Se eu desse o bonus sempre que
  // o artista casa, "bk" passaria a valorizar igualmente uma faixa chamada
  // "BK" (que pode ser a musica certa) e nao teria como distinguir os dois
  // —” que e o problema original. Exigindo que os dois casos sejam
  // mutuamente exclusivos, os dois lados ficam separados por um sinal
  // honesto em vez de empatados.
  // ------------------------------------------------------------------------
  // A LEITURA SEM ARTIGO INICIAL
  // ------------------------------------------------------------------------
  //
  // `consulta`, `nome` e `artista` estao normalizados mas ainda carregam o
  // artigo. Um item que se chama "The Beatles" e consultado como "beatles"
  // nao casa com nada, e e por isso que um HOMONIMO chamado literalmente
  // "Beatles" (musica do Mola) vencia a banda de 8 milhoes de fas.
  //
  // `consultaSemArtigo`, `nomeSemArtigo` e `artistaSemArtigo` sao declaradas no
  // topo da funcao — ver a nota sobre a zona morta temporal la.
  const artistaEhConsultaInteira =
    (artista && consulta === artista) ||
    (artistaSemArtigo && consultaSemArtigo && consultaSemArtigo === artistaSemArtigo);
  const nomeNaoEhConsulta =
    (nome && nome !== consulta) &&
    !(nomeSemArtigo && consultaSemArtigo && nomeSemArtigo === consultaSemArtigo);
  if (artistaEhConsultaInteira && nomeNaoEhConsulta && q === 1) {
    // Vale menos que o titulo exato (+200) de proposito: se o usuario quis
    // a musica "BK", ela ainda ganha. Mas agora a musica DO artista "BK"
    // deixa de valer zero e passa a competir.
    //
    // O FATOR DE CONSULTA CURTA ENTRA AQUI TAMBEM, e o teste do CONSENSO foi
    // quem me obrigou a ver. Este +210 e o MAIOR termo de uma busca de uma
    // palavra, e eu o tinha deixado de fora quando escalei os outros tres —
    // entao ele continuava decidindo sozinho o que os outros ja nao decidiam.
    //
    // MEDIDO, o fixture "o consenso exige mais de uma faixa":
    //
    //     BK      / Sidi Toure   ident=160,67
    //     Planos  / BK'          ident=283,00   (73,00 sem o 210)
    //
    // Com o 210 cru, o BK' ganha por 283x160; escalado, os dois caem na mesma
    // faixa e o desempate decide — que e o comportamento correto e o que o
    // teste exige.
    //
    // E ELE NAO SOME: continua valendo 210 para consultas normais ("bk" com o
    // fator de 0,1 vale 21, ainda mais que o +12 do nome exato), entao o caso
    // que o usuario reportou — buscar "bk" e achar as musicas do BK' —
    // continua resolvido. Ver `test/artista.test.js`.
    identidade += 210 * fatorDeConsultaCurta(consulta);
  }

  // Cobertura parcial, para consultas fora de ordem.
  const coberturaNome = nomeCoberto(consulta)(item);
  const coberturaArtista = cobertura(consulta, item.creator);
  identidade += Math.round(coberturaNome * 150);
  identidade += Math.round(coberturaArtista * 70);

  // Nome IGUAL a consulta inteira, sem sobra. "envolver" -> "Envolver".
  // O MESMO TRATAMENTO DE ARTIGO DO BLOCO ACIMA. Sem ele, o item cujo TITULO
  // e o nome da banda ("The Beatles") nao casava com a consulta "beatles"
  // enquanto um titulo homonimo casava — o que invertia a ordem.
  const nomeCasaConsulta =
    nome === consulta ||
    (nomeSemArtigo && consultaSemArtigo && nomeSemArtigo === consultaSemArtigo);
  if (nomeCasaConsulta) {
    identidade += 120 * pesoDoCasamentoExato(nome) * fatorDeConsultaCurta(consulta);
  }

  // O PERFIL DE USUARIO NAO JOGA O JOGO DO TEXTO. Ver `ehPerfilDeUsuario`:
  // quando o "artista" e uma conta com nome livre, coincidir literalmente com
  // a consulta nao e identidade musical — e o nome do usuario. Sem isto, a
  // busca "be" abria com "Be" (0 fas) na frente de Beyonce (12,8 milhoes).
  //
  // NAO ZERA: o item continua na lista, apenas deixa de passar na frente de
  // quem tem catalogo e publico. Apagar seria esconder resultado; rebaixar e
  // ordenar, que e o que o usuario pediu.
  if (ehPerfilDeUsuario(item)) {
    identidade = Math.round(identidade * 0.25);
  }

  const variante = tipoDeVariante(item);
  const penalidade = pesoDaVariante(variante);

  // ------------------------------------------------------------------------
  // INCOMPATIBILIDADE FORTE DE VERSAO
  // ------------------------------------------------------------------------
  //
  // O que havia antes: `identidade -= penalidade`, uma subtracao de 30 a 130
  // pontos. MEDIDO: o termo de TEXTO vale ~25.000.000 de pontos de largura
  // (ver a nota sobre `pesoDoCasamentoExato`). Um desconto de 130 dentro de uma
  // escala de milhoes nao muda ordem NENHUMA — o cover continuava ganhando
  // quando o texto dele casava melhor.
  //
  // O castigo certo nao e subtrair, e TETO: quando o candidato e de outra
  // versao, a identidade dele nao pode passar de 40% do que seria. Ele continua
  // na lista (a mesma obra, afinal) mas perde o direito de vencer a gravacao
  // que o usuario pediu.
  //
  // `VERSION_MISMATCH_CAP = 0.40` e o mesmo limiar usado pelo Antra no
  // `composite = 0.60*title + 0.40*artist`, verificado na pesquisa da rodada 1c.
  //
  // A comparacao e feita nos DOIS sentidos, de proposito:
  //   - o candidato e uma versao que ninguem pediu   -> rebaixa
  //   - o candidato e a versao que foi PEDIDA        -> nao rebaixa
  // O segundo caso e o que a versao antiga errava: pedir "Arde Outra Vez
  // (Playback)" e receber o playback era tratado como defeito.
  // A consulta ja esta normalizada em `consulta` (sem acento, sem pontuacao).
  //
  // PARA A COMPARACAO DE VERSAO ISSO NAO SERVE, e a diferenca importa: a
  // versao normalizada perdeu o parentese e o hifen que delimitavam o
  // marcador, entao "(Ao Vivo)" e "Ao Vivo in Tokyo" ficam identicos.
  //
  // Por isso usamos `query` — o texto CRU que esta funcao recebeu — e nao
  // `consulta`. E a razao de a extracao de marcador viver num modulo separado:
  // quem so tem o texto normalizado nao consegue mais decidir isso.
  const veredito = compararVersoes(
    query,
    `${item?.name ?? ""} ${item?.creator ?? ""}`
  );
  if (!veredito.compativel) {
    identidade = Math.round(identidade * VERSION_MISMATCH_CAP);
  }

  let bonus = 0;
  // ISRC e identidade verificavel —” nao e palpite de texto.
  if (String(item.isrc ?? "").trim()) bonus += 25;
  // ------------------------------------------------------------------
  // A DURACAO DENUNCIA A PREVIA —” e a previa NAO e uma gravacao.
  // ------------------------------------------------------------------
  //
  // MEDIDO numa varredura de 10 buscas, 565 faixas com duracao conhecida.
  // O histograma das curtas:
  //
  //     0-20s:  2        30-31s: 16  <<<<<< O PICO
  //    20-25s:  0        31-35s:  3
  //    25-30s:  2        35-40s:  2
  //
  // Dezesseis faixas cravadas em EXATAMENTE 30 s, e todas de contas
  // oficiais: `octobersveryown` (a gravadora do Drake), `taylor swift`,
  // `coldplayofficial`. Nao e coincidencia de catalogo —” e a assinatura da
  // previa: o SoundCloud responde `duration: 30` para faixa que a gravadora
  // nao liberou inteira.
  //
  // O guarda antigo era `d < 25` e nao pegava NENHUMA delas. A consequencia
  // medida: "Blinding Lights (Instrumental)" (30 s) ficou em primeiro lugar
  // entre as faixas do SoundCloud, na frente de uma versao de 763 s.
  //
  // POR QUE A PENALIDADE NAO PODE SER UM DESCONTO FIXO —” e este numero e a
  // razao de o codigo abaixo ser como e. Medi os dois lados:
  //
  //     previa de 30s:  identidade 630  (divide a consulta perfeitamente)
  //     completa:       identidade 120  (nome sujo, "full" no meio)
  //
  // Uma penalidade fixa precisaria passar de 510 para virar o jogo —” o que
  // puniria qualquer interludio ou faixa curta legitima. O desconto fixo e
  // a ferramenta errada, porque o problema nao e "a previa pontuou demais",
  // e sim "a previa NAO E a gravacao pedida".
  //
  // Entao o tratamento e outro: a previa deixa de receber o credito de
  // DIVISAO. Ela continua ganhando por texto (e de fato o texto bate), mas
  // nao recebe os 300 pontos que dizem "isto e o artista com o titulo, na
  // forma que o usuario digitou". Essa credito pertence a uma gravacao, e
  // uma amostra de 30 s nao e uma gravacao.
  //
  // Resultado medido: a previa cai de 630 para 330, e a completa (120)
  // ainda perde —” mas o desempate por REPRODUCAO resolve, porque a previa e
  // marcada `preview` (peso 2) e a completa e `full` (peso 10). Ver
  // `ordenarPorIdentidade`.
  const d = Number(item.durationSeconds ?? 0);
  const ehPrevia = d >= 25 && d <= 45;
  if (ehPrevia) {
    // Devolve o credito de divisao. O texto continua valendo.
    identidade -= divisao;
    divisao = 0;
  }

  // ------------------------------------------------------------------
  // O CLIPE DE POUCOS SEGUNDOS —” o mesmo defeito, na outra ponta
  // ------------------------------------------------------------------
  //
  // O guarda era `d > 0 && d < 25` com desconto fixo de 30, e isso nao
  // resolvia. MEDIDO na busca "the weeknd blinding lights", quinta posicao
  // da lista de faixas:
  //
  //     5. [audius] d=4s  "The Weeknd - Blinding Lights " —” Musi
  //
  // QUATRO SEGUNDOS, com o nome e o artista certos, na frente de gravacoes
  // legitimas. Um clipe de 4 s nao e uma versao curta da musica: e um
  // trecho de demonstracao, e nao serve para ouvir "Blinding Lights".
  //
  // Um desconto de 30 nao muda nada porque a identidade dela e alta (nome e
  // artista cobertos). Mesmo raciocinio da previa de 30 s: o problema nao e
  // "pontuou demais", e que um fragmento NAO E a gravacao. Entao ele tambem
  // devolve o credito de divisao.
  //
  // O limite de 25 s vem do histograma medido (565 faixas): entre 20 e 25 s
  // nao havia NENHUMA faixa real, entao cortar ali nao sacrifica nada
  // legitimo. Abaixo disso so aparece fragmento.
  //
  // A PRIMEIRA TENTATIVA NAO FUNCIONOU, e vale registrar por que. Eu escrevi
  // `identidade -= divisao` igual ao caso da previa, esperando o mesmo
  // efeito. Medi e nao mudou NADA:
  //
  //     fragmento 4s:  identidade 470  divisao 0  bonus -30  total 440
  //     completo 202s: identidade 470  divisao 0  bonus   0  total 470
  //
  // A `divisao` do fragmento JA ERA ZERO antes do meu guarda —” o nome dele
  // termina em espaco, entao nao divide a consulta perfeitamente. Subtrair
  // zero nao faz nada. Eu tinha copiado a FORMA da correcao da previa sem
  // conferir que a CAUSA era a mesma. Nao era: a previa tinha divisao 300
  // para perder; o fragmento nao tinha nada.
  //
  // O que sobrou foi o desconto de 30, e 30 e fraco —” os dois ficam com a
  // MESMA identidade textual (470), porque o texto e identico. Quem tem de
  // separar e a duracao, e uma diferenca de 4 s contra 202 s nao e uma
  // diferenca de 6% na nota.
  //
  // Entao o desconto e proporcional ao que a identidade promete. O
  // fragmento perde metade da identidade: nao e "a mesma musica com ressalva
  // de duracao", e um trecho que nao entrega a musica. Com 235 contra 470,
  // ele cai atras de QUALQUER gravacao de tamanho normal, e ainda fica a
  // frente de uma variante (que perde 46 a 130).
  const ehFragmento = d > 0 && d < 25;
  if (ehFragmento) {
    identidade = Math.round(identidade / 2);
    divisao = 0;
    bonus -= 30;
  }
  if (d > 3600) bonus -= 40;

  return {
    total: identidade - penalidade + bonus,
    identidade,
    variante,
    penalidade,
    bonus,
    divisao
  };
}

/**
 * AS CATEGORIAS NAO SAO A MESMA COISA —” e o rankeador ignorava isso.
 *
 * MEDIDO no navegador real, e foi a prova em Chrome que revelou. Busca
 * "anitta envolver", o que a TELA mostrava:
 *
 *     1. Abir            Artistas  —” @Adutta
 *     2. Anita           Artistas  —” @anita
 *     3. A Aditya        Artistas  —” @aditshah
 *     4. Alma Adicta     Artistas  —” @Alma_Adicta
 *     5. Versions of Me  Albuns    —” Anitta
 *
 * Quatro ARTISTAS e um ALBUM antes de qualquer faixa. O usuario digitou o
 * nome de uma musica e a tela respondeu com perfis de gente que tem "Anita"
 * no apelido. O `ranquear` ordenava tudo junto e nao olhava `item.type` —”
 * literalmente nao havia uma linha sequer sobre tipo no modulo. Um artista
 * chamado "@anita" pontuava por cobertura de texto igual a uma gravacao.
 *
 * Pior: como os provedores devolvem ~11 artistas, ~9 playlists e ~6 albums
 * por busca, e o front mostra os primeiros cards, as FAIXAS ficavam
 * empurradas para baixo. A gravacao certa estava na resposta e nao aparecia.
 *
 * POR QUE NAO E SO "filtrar tipo === tracks": a busca "all" e por design uma
 * busca mista, e o app TEM tela para artista e album. Jogar tudo fora seria
 * perder funcionalidade que ja existe.
 *
 * A correcao e de PRIORIDADE, nao de exclusao: dentro de "all", faixa vem
 * antes. O peso e maior que qualquer diferenca de identidade, porque a
 * ordem entre CATEGORIAS nao e uma questao de relevancia textual —” e uma
 * questao de o que o usuario pediu. Quem digita "anitta envolver" quer a
 * musica; quem quer o perfil digita so "anitta" e clica em Artistas.
 *
 * O numero: 1000. A identidade maxima medida e 630 e a penalidade maxima e
 * 130, entao nenhuma combinacao de texto faz um artista (1000 para baixo)
 * passar na frente de uma faixa (2000 para cima). E 1000 deixa espaco para
 * ordenar DENTRO de cada categoria pela identidade normal.
 */
const PESO_DE_CATEGORIA = {
  tracks: 2000,
  albums: 1000,
  playlists: 500,
  // ==========================================================================
  // O ARTISTA VALE 1000 — MAS SO QUANDO A CONSULTA NOMEIA UM ARTISTA
  // ==========================================================================
  //
  // Este campo ja foi 0, e o 0 tinha uma razao boa: a busca "anitta envolver"
  // mostrava quatro PERFIS antes de qualquer faixa, e derrubar o artista para
  // o fim do campo resolveu aquilo. Ver o comentario longo acima.
  //
  // O EFEITO COLATERAL SO APARECEU DEPOIS, e eu so o vi porque fui olhar a
  // posicao em vez de olhar o topo. MEDIDO, busca "bk" na categoria "all",
  // 177 itens:
  //
  //      162.  BK'   — 427.011 seguidores   <- O ARTISTA CERTO
  //      163.  Bk    — 65 seguidores
  //      164.  bk    — 52 seguidores
  //      ...
  //      171.  Bk    — @Bkiley27            <- perfil de USUARIO
  //      177.  B.K.  — 111 seguidores
  //
  // Dezesseis cartoes de artista, o CERTO em 162o, e doze impostores colados
  // nele. Nao era so "o artista ficou para baixo": era "o artista ficou no
  // meio dos homonimos, e nada na tela diz qual e qual".
  //
  // POR QUE 0 ERA O NUMERO ERRADO E 1000 E O CERTO: o 0 nao expressa "artista
  // vem depois de faixa". Ele expressa "artista nao tem categoria", porque 0 e
  // o mesmo valor que `pesoDeCategoria` devolve para um tipo desconhecido. Os
  // artistas deixaram de ser uma categoria e viraram so texto — e texto empatou
  // (todos os dezesseis marcam ident=470, porque "bk" e "BK" e "Bk" normalizam
  // igual). Com todos empatados, quem decide e o desempate de popularidade, que
  // esta correto mas vale 606 em 47.000.000 no `finalScore` — invisivel.
  //
  // 1000 preserva a intencao original do comentario acima ("faixa antes de
  // artista") e ao mesmo tempo da aos artistas um campo proprio onde a
  // identidade normal volta a ordenar. Ver `pesoDeCategoriaPara`, que decide
  // quando este peso vale.
  artists: 1000,
  stations: 500
};

/**
 * O PESO DO ARTISTA SO VALE QUANDO A CONSULTA E UM ARTISTA.
 *
 * Aqui esta a reconciliacao das duas exigencias, que pareciam se contradizer:
 *
 *   "anitta envolver"  -> o usuario quer a MUSICA. Artista tem de vir depois.
 *   "bk"               -> o usuario quer o ARTISTA. Artista tem de vir antes.
 *
 * A diferenca nao esta no texto do cartao — esta na CONSULTA. "anitta
 * envolver" tem duas palavras e nomeia uma gravacao; "bk" tem uma e nomeia um
 * artista. O sinal que separa os dois casos ja existe neste arquivo e ja foi
 * provado: e o mesmo `artistaDaConsulta` que decide o `PESO_DO_ARTISTA_GRANDE`
 * (ver `artistasGrandes` e `artistaPorConsenso`).
 *
 * Entao eu nao escolho entre as duas exigencias: eu pergunto ao sinal qual
 * delas vale nesta consulta. Sem o sinal, artista continua em 0 — o
 * comportamento antigo, que e o certo para "anitta envolver".
 */
function pesoDeCategoria(item, consultaNomeiaArtista = false) {
  const tipo = item?.type;
  if (tipo === "artists" && !consultaNomeiaArtista) return 0;
  return PESO_DE_CATEGORIA[tipo] ?? 500;
}

/**
 * Se a busca pediu uma categoria so, a prioridade nao deve atrapalhar: o
 * usuario JA disse o que quer, e ordenar por identidade dentro da categoria
 * e o certo. A prioridade vale para a busca mista.
 */
function pesoDeCategoriaPara(categoria, consultaNomeiaArtista = false) {
  if (categoria && categoria !== "all") return () => 0;
  return (item) => pesoDeCategoria(item, consultaNomeiaArtista);
}

/**
 * O PESO DE REPRODUCAO —” o desempate.
 *
 * Escala pequena de proposito (0..10). Ele so decide entre itens de
 * identidade PARECIDA; nunca passa na frente da identidade. Foi esta escala
 * que eu tinha invertido antes.
 */
const PESO_DE_REPRODUCAO = {
  full: 10, // faixa inteira, com seek
  partial: 4, // entrega so uma janela
  preview: 2, // amostra de 30s
  metadata: 0 // nao reproduz (MusicBrainz)
};

/**
 * AS CATEGORIAS QUE TOCAM —” e por que isto precisou existir.
 *
 * Medido, e foi um defeito que eu mesmo introduzi ao criar a prioridade de
 * categoria. Com a prioridade LIGADA (busca mista) a faixa ganha, certo.
 * Mas com a prioridade DESLIGADA (o usuario clicou em "Artistas"), o
 * desempate por reproducao entrava em acao —” e ele comparava um ARTISTA com
 * uma FAIXA:
 *
 *     ANTES DO CONSERTO (o defeito):
 *       categoria=all      -> tracks(630, pb=2) | artists(630, pb=10)
 *       categoria=artists  -> artists(630, pb=10) | tracks(630, pb=2)
 *
 *     DEPOIS (o estado atual do codigo — NAO reverter para o de cima):
 *       categoria=all      -> tracks(630, pb=2) | artists(630, pb=0)
 *       categoria=artists  -> artists(630, pb=0) | tracks(630, pb=2)
 *
 * O `pb` do artista virou 0 porque `pesoDeReproducao` (logo abaixo) retorna 0
 * para qualquer `type` fora de `CATEGORIAS_COM_AUDIO`, e "artists" esta fora.
 * A guarda vem ANTES da consulta ao provedor, de proposito: sem ela o perfil
 * herdaria o "full" do Audius.
 *
 * Este bloco mostrava `pb=10` nas DUAS linhas ate a rodada 15, e ja era falso
 * — o numero era o de antes do conserto. Um comentario que descreve o defeito
 * corrigido sem dizer que esta corrigido vira instrucao para reintroduzi-lo.
 *
 * O artista ganhava por reproducao 10 contra 2. Mas o artista do Audius nao
 * "reproduz melhor" que a faixa: um PERFIL DE ARTISTA NAO REPRODUZ NADA. O
 * peso vinha do provedor (audius = full), nao do item —” e um perfil do
 * Audius herdava o peso de audio do Audius por tabela.
 *
 * Nao era hipotese: significava que, na busca por "Artistas", qualquer
 * perfil do Audius ganhava de qualquer faixa do Deezer no empate. O criterio
 * "entrega o audio" premiava quem nao entrega audio nenhum.
 *
 * A correcao separa as duas coisas. Anunciar bem uma faixa (tocar, ter
 * duracao, ser um item de audio) e um merito; ser um PERFIL ou uma PLAYLIST
 * e outra natureza de coisa. O segundo grupo nao participa do desempate de
 * reproducao —” ele vale 0 ali, porque nao ha audio para comparar.
 *
 * `albums` fica de fora de proposito: um album e um container, nao uma
 * faixa. A reproducao dele nao e comparavel com a de uma faixa.
 */
const CATEGORIAS_COM_AUDIO = new Set(["tracks", "podcasts", "episodes", "audiobooks"]);

function pesoDeReproducao(item, escopoPorProvedor) {
  // Sem audio nao ha o que desempatar. Isto e verificado ANTES do provedor,
  // porque um perfil do Audius herdaria o peso "full" do provedor.
  if (item?.type && !CATEGORIAS_COM_AUDIO.has(item.type)) return 0;

  const escopo = escopoPorProvedor?.get?.(item?.source) ?? escopoPorProvedor?.[item?.source];
  if (!escopo) return 5;
  if (escopo.seekable && !escopo.truncatedAt) return PESO_DE_REPRODUCAO.full;
  if (escopo.truncatedAt > 0) return PESO_DE_REPRODUCAO.partial;
  if (escopo.audioScope === "preview") return PESO_DE_REPRODUCAO.preview;
  if (escopo.audioScope === "metadata") return PESO_DE_REPRODUCAO.metadata;
  return 5;
}

/**
 * A FUNCAO PUBLICA: ordena por identidade, desempata por reproducao.
 *
 * `escopoPorProvedor` e um Map (ou objeto) `source -> { audioScope, seekable,
 * truncatedAt }`, vindo de GET /api/providers. Sem ele, o desempate e neutro
 * e a ordenacao continua valida —” isto e de proposito, para o modulo poder
 * rodar no servidor antes de conhecer os escopos.
 *
 * ESTAVEL: empate real mantem a ordem de entrada, entao a relevancia que
 * veio do provedor nao e destruida sem motivo.
 */
/**
 * ============================================================================
 * O GUARDA DE DURACAO —” o defeito que sobreviveu a todas as correcoes de texto
 * ============================================================================
 *
 * MEDIDO no validador ponta a ponta, busca "the weeknd blinding lights":
 *
 *     faixa: The Weeknd - Blinding Lights full —” Minh Prime (763s)
 *     [OK] a duracao bate com a da busca —” 763s vs 763s
 *
 * O teste PASSOU. Ele comparou 763 s com 763 s —” a duracao da propria faixa
 * suspeita. Autoconsistente, portanto infalivel. A gravacao oficial tem
 * 200 s: a faixa tinha 3,8x a duracao e nada no caminho inteiro percebeu.
 *
 * POR QUE O RANKER NAO PEGAVA. Ele ja tratava tres faixas de duracao:
 *
 *     d < 25 s        fragmento  -> identidade pela metade
 *     25 s <= d <= 45 s  previa   -> devolve credito de divisao
 *     d > 3600 s      absurdo    -> bonus -= 40
 *
 * Uma faixa de 763 s nao cai em NENHUMA delas. E o comentario na linha do
 * caso de 30 s prova que essa faixa era conhecida —” ela foi usada como
 * REFERENCIA de comparacao ("na frente de uma versao de 763 s") e nunca
 * recebeu tratamento proprio.
 *
 * A causa de raiz e conceitual, e e a mesma que este modulo ja corrigiu uma
 * vez: as tres regras acima decidem sobre a duracao ABSOLUTA do item. Mas
 * "763 s" nao e errado por ser grande —” e errado por ser 3,8x o que a
 * gravacao pedida dura. Sem uma REFERENCIA, nao existe desvio a medir.
 * Duracao so vira sinal quando comparada com algo.
 *
 * O que isto NAO e: nao e um corte que remove a faixa. Uma versao estendida,
 * um remix longo ou um medley sao legitimamente mais longos, e o usuario pode
 * querer. O guarda DEVOLVE CREDITO DE IDENTIDADE —” o mesmo mecanismo ja usado
 * para a previa e o fragmento —” de modo que uma gravacao compativel vença,
 * sem que a longa suma da lista.
 */

/**
 * Tolerancia de gravacao de estudio, em segundos — o PISO.
 *
 * Era a tolerancia INTEIRA, e uma constante fixa e o instrumento errado. O
 * erro dela esta medido: 5 s sobre uma faixa de 3 minutos e 2,8% do total,
 * mas 5 s sobre "Arde Outra Vez" (430 s) e 1,2%. Quanto mais longa a musica,
 * mais apertado o criterio fica — ao contrario do que a realidade pede, porque
 * catalogo diferente erra MAIS em absoluto, nao menos.
 *
 * O que se mediu: a mesma gravacao aparece com ate 4 s de diferenca entre
 * Deezer e iTunes em faixas de 3 minutos (fade-in, silencio de capa), mas com
 * 9 s de diferenca em faixas de 7 minutos. Com o limiar fixo de 5 s, a versao
 * correta de uma musica longa era marcada `divergente` enquanto a de 3 minutos
 * passava — um vies sistematico CONTRA musica longa.
 */
export const TOLERANCIA_DURACAO_SEGUNDOS = 5;

/**
 * Tolerancia de duracao adaptativa, em segundos.
 *
 *     max(10, min(30, duracaoMaior * 0.045))
 *
 * O formato veio do Antra (ver a pesquisa da rodada 1c), que chegou nele por
 * medicao independente — e duas implementacoes separadas convergirem no mesmo
 * formato e evidencia melhor que qualquer uma sozinha.
 *
 * Por que cada peca:
 *
 *   piso 10 s   — nenhuma faixa, por curta que seja, e julgada com menos de
 *                 10 s. Abaixo disso o que se mede e o silencio de capa do
 *                 encoder, nao a gravacao. O piso antigo era 5 s, e 5 s
 *                 rejeitava a mesma musica entre dois catalogos.
 *   teto 30 s   — acima disso nao e mais "a mesma gravacao com masterizacao
 *                 diferente", e sim outra coisa (versao de album vs. single,
 *                 edicao estendida). Sem teto, uma faixa de 60 minutos
 *                 toleraria 162 s e um medley passaria como a original.
 *   4,5%        — a proporcao entre os dois. Escolhida para que a faixa de
 *                 3 minutos fique em ~10 s e a de 7 minutos em ~19 s, os dois
 *                 numeros medidos acima.
 *
 * Substitui o `TOLERANCIA_DURACAO_SEGUNDOS` fixo na comparacao. A constante
 * antiga continua exportada para quem a importa, mas nao governa mais nada.
 */
export function toleranciaDeDuracao(duracaoItem, duracaoEsperada) {
  const a = Math.abs(Number(duracaoItem) || 0);
  const b = Math.abs(Number(duracaoEsperada) || 0);
  const maior = Math.max(a, b);
  if (!(maior > 0)) return TOLERANCIA_DURACAO_SEGUNDOS;
  return Math.max(10, Math.min(30, maior * 0.045));
}

/** Acima desta razao contra a referencia, a duracao deixa de ser plausivel. */
export const RAZAO_DURACAO_SUSPEITA = 1.5;

/** Abaixo desta razao, idem. 0,66 equivale a 1/1,5. */
export const RAZAO_DURACAO_CURTA = 0.66;

/**
 * Portoes de extremo, em razao.
 *
 * A tolerancia adaptativa cuida do meio da escala. Nas pontas ela nao serve,
 * porque uma proporcao de 4,5% e generosa demais para quem ja esta longe:
 * aceitar 10 s de folga numa faixa de 20 s e aceitar 50% de erro.
 *
 * Por isso os extremos continuam sendo julgados por RAZAO, nao por segundos —
 * e os limiares sao assimetricos de proposito:
 *
 *   curta  0,50x — uma versao com METADE do tamanho e outra gravacao (edicao
 *                  de radio, trecho). Simetrico aqui e seguro.
 *   longa  2,00x — o dobro do tamanho. Assimetrico porque o lado longo tem
 *                  explicacao legitima: uma faixa com cauda longa, um
 *                  "extended" oficial que o catalogo lista junto.
 */
export const RAZAO_EXTREMO_CURTA = 0.5;
export const RAZAO_EXTREMO_LONGA = 2.0;

/**
 * Classifica a duracao de um item contra a duracao esperada da gravacao.
 *
 * Devolve `{ estado, razao }`:
 *
 *   `sem-referencia` —” nao ha duracao esperada confiavel; nada a afirmar;
 *   `sem-duracao`    —” o item nao declara duracao;
 *   `compativel`     —” dentro da tolerancia de 5 s;
 *   `variante-longa` —” mais de 1,5x a referencia (versao estendida, medley);
 *   `variante-curta` —” menos de 0,66x a referencia (trecho, edicao de radio);
 *   `divergente`     - fora da tolerancia e dentro de 0,66x..1,5x. Nao
 *                      prova que e outro audio, mas a duracao NAO confere;
 *   `incompativel`   —” divergencia grande o bastante para nao ser a gravacao.
 *
 * O limiar de `incompativel` e deliberadamente mais largo que o de
 * `variante-*`: uma diferenca de 20% pode ser masterizacao distinta entre
 * catalogos, e isso nao prova que o audio e outro. So o desvio grande prova.
 */
export function classificarDuracao(duracaoItem, duracaoEsperada) {
  const d = Number(duracaoItem) || 0;
  const esperada = Number(duracaoEsperada) || 0;
  if (!(esperada > 0)) return { estado: "sem-referencia", razao: 0 };
  if (!(d > 0)) return { estado: "sem-duracao", razao: 0 };

  const razao = d / esperada;

  // Os EXTREMOS primeiro, por razao. Uma proporcao de 4,5% e boa no meio da
  // escala e generosa demais nas pontas: 10 s de folga numa faixa de 20 s
  // seriam 50% de erro. Entao quem esta longe e julgado por razao.
  if (razao >= RAZAO_EXTREMO_LONGA) return { estado: "incompativel", razao };
  if (razao <= RAZAO_EXTREMO_CURTA) return { estado: "incompativel", razao };

  // O MEIO, por segundos ADAPTATIVOS. Era aqui que estava o vies contra musica
  // longa: uma tolerancia fixa de 5 s julga uma faixa de 430 s com 1,2% de
  // folga e uma de 180 s com 2,8%. A tolerancia agora acompanha o tamanho.
  if (Math.abs(d - esperada) <= toleranciaDeDuracao(d, esperada)) {
    return { estado: "compativel", razao };
  }
  if (razao > RAZAO_DURACAO_SUSPEITA) return { estado: "variante-longa", razao };
  if (razao < RAZAO_DURACAO_CURTA) return { estado: "variante-curta", razao };

  // =====================================================================
  // O `return "compativel"` QUE FICAVA AQUI ERA O DEFEITO
  // =====================================================================
  //
  // Ele engolia TODA a faixa de 0,66x a 1,5x. Fora da tolerancia de 5 s e
  // ainda "compativel" - ou seja, sem NENHUMA penalidade. Medido com a
  // referencia de "Envolver" da Anitta (193 s):
  //
  //     198 s  1,03  compativel   <- 5 s de diferenca
  //     225 s  1,17  compativel   <- 32 s
  //     270 s  1,40  compativel   <- 77 s, e e OUTRO ARTISTA (The Cat and Owl)
  //     288 s  1,49  compativel   <- 95 s, metade da musica de novo
  //
  // 95 segundos de diferenca passavam como "a mesma gravacao". O limiar de
  // 1,5x protegia so o extremo, e o extremo quase nunca acontece: as covers
  // ficam entre 1,1x e 1,45x, exatamente o buraco.
  //
  // O estado novo `divergente` nao e "incompativel" - nao afirma que e outro
  // audio, porque uma diferenca de 20% pode ser masterizacao distinta entre
  // catalogos. Ele diz o que da para afirmar: A DURACAO NAO CONFERE. Quanto
  // isso pesa e o `descontoPorDuracao` que decide, proporcionalmente.
  return { estado: "divergente", razao };
}

/**
 * O item casa com a consulta? Usado para escolher quem serve de REGUA de
 * duracao — nao para ordenar.
 *
 * A DIRECAO IMPORTA, e eu errei nela na primeira versao. `cobertura(c, campo)`
 * mede "quanto da CONSULTA aparece no campo"; eu apliquei isso com piso 1.0,
 * e entao em "the weeknd blinding lights" o creator "The Weeknd" pontuou 0.5
 * (2 das 4 palavras) e foi REJEITADO. O efeito foi a regua virar 0 e o guarda
 * inteiro ficar inativo — um filtro que nao filtra, desliga.
 *
 * O que eu quero aqui e o INVERSO: a consulta contem as palavras deste item.
 * `nomeCoberto` ja faz exatamente essa direcao, entao e ela que eu uso — e
 * tambem para o artista, para nao aceitar uma faixa aleatoria do mesmo
 * artista como regua.
 *
 * O piso continua 1.0 nos DOIS campos: para servir de regua, o item tem de
 * ser candidato a propria gravacao pedida, nao apenas "parecido". Com limiar
 * frouxo, "Déjate envolver" de outro artista voltaria a ditar a duracao de
 * "Envolver" da Anitta.
 */
function casaComAConsulta(item, consulta) {
  const c = String(consulta ?? "").trim();
  if (!c) return true;
  const contido = nomeCoberto(c);
  return contido({ name: item?.name }) >= 1 && contido({ name: item?.creator }) >= 1;
}

/**
 * Deriva a duracao esperada de uma consulta a partir da propria lista.
 *
 * A referencia NAO pode ser "o primeiro item" nem "o menor item" —” as duas
 * coisas foram testadas e as duas mentem. Medido:
 *
 *   "o menor item" como referencia, busca "adele hello" -> 18 s
 *   (um fragmento de 18 s virou a regua, e TODA gravacao legitima de ~295 s
 *    passou a parecer 16x longa —” alarme falso em nove itens seguidos)
 *
 * O caminho correto e usar as fontes que sao autoridades de IDENTIDADE
 * (Deezer, MusicBrainz, iTunes, Spotify) —” as mesmas que o Zyon aponta como
 * definidoras do catalogo —” e nao as que sao apenas fontes de AUDIO
 * (SoundCloud, Bandcamp, Audius), que trazem upload de terceiro.
 *
 * Entre as autoridades, a referencia e a MEDIANA das duracoes plausiveis, nao
 * a minima: a minima e justamente por onde o fragmento entra.
 *
 * O SEGUNDO FILTRO, e a razao dele: a lista de resultados nao contem so a
 * gravacao pedida. Ela contem OUTRAS musicas dos mesmos artistas. Medido,
 * busca "adele hello" com 65 duracoes de fonte de identidade, de 45 s a
 * 501 s: aquilo nao e "Hello" em 65 versoes, e o catalogo da Adele.
 *
 *     MEDIDO, mediana sobre a lista inteira x sobre os itens que casam
 *
 *         consulta                   canonico   todas   casa com a consulta
 *         the weeknd blinding lights   200 s    200 s          210 s
 *         adele hello                  295 s    245 s          290 s
 *         anitta envolver              193 s    186 s          193 s
 *
 * Em "adele hello" o erro cai de 50 s para 5 s. Em "anitta envolver" a
 * mediana passa a bater EXATAMENTE com a gravacao original — e as tres
 * entradas legitimas da lista sao 193 s (original), 182 s e 183 s (os dois
 * remixes), entao filtrar pelos que casam e o que separa o original.
 *
 * A referencia nao pode vir de fonte de AUDIO (SoundCloud, Bandcamp, Audius)
 * nem com o filtro aplicado: ali o que casa com a consulta e frequentemente
 * um remix de terceiro.
 */
export function duracaoEsperadaDe(itens, fontesDeIdentidade = FONTES_DE_IDENTIDADE, consulta = "") {
  if (!Array.isArray(itens) || !itens.length) return 0;
  const duracoes = itens
    .filter((i) => fontesDeIdentidade.has(String(i?.source ?? "")))
    // Quando ha consulta, so entram os itens que REALMENTE casam com ela.
    // Sem isso, "adele hello" mede o album inteiro.
    .filter((i) => !consulta || casaComAConsulta(i, consulta))
    .map((i) => Number(i?.durationSeconds) || 0)
    // Abaixo de 25 s nao e gravacao: e fragmento, e fragmento nao serve de regua.
    .filter((d) => d >= 25)
    .sort((a, b) => a - b);
  if (!duracoes.length) return 0;
  const meio = Math.floor(duracoes.length / 2);
  return duracoes.length % 2 ? duracoes[meio] : Math.round((duracoes[meio - 1] + duracoes[meio]) / 2);
}

/**
 * ============================================================================
 * O ARTISTA GRANDE —” o sinal que separa um artista de uma musica homonima
 * ============================================================================
 *
 * O PROBLEMA, medido na busca "BK":
 *
 *     pos 3.  'bk'      —” 'Estevie'                 470   <- uma MUSICA "bk"
 *     pos 6.  'BK'      —” 'Sidi Touré'              495   <- outra MUSICA "BK"
 *     pos 7.  'Musicas de amor nunca mais' —” 'BK''  185   <- O ARTISTA
 *
 * Digitar "bk" e genuinamente ambiguo: existem musicas chamadas "BK" e existe
 * um artista chamado "BK'". NENHUMA regra de texto resolve isso, porque os
 * dois casos produzem a mesma superficie —” a string "bk".
 *
 * A saida nao esta no texto, esta na EVIDENCIA DE USO. E ela ja vem na
 * resposta: na MESMA busca, a Deezer devolve o ARTISTA "BK'" com
 * **427.004 seguidores**, enquanto os homonimos tem 38 e 31.
 *
 * Isso e um FATO SOBRE O ARTISTA, nao sobre uma faixa: "existe um artista
 * chamado BK, e ele e grande". As faixas desse artista herdam o fato. E
 * exatamente o que o Spotify faz —” o cartao do artista carrega a
 * popularidade, e as faixas mais famosas dele vem por consequencia.
 *
 * POR QUE ISSO NAO E SO UMA POPULARIDADE MAIOR: a popularidade de FAIXA
 * (`popularity`) mede quanta gente ouve AQUELA gravacao. O artista grande
 * mede se a CONSULTA nomeia um artista relevante. Sao perguntas diferentes,
 * e a segunda e a que responde "o usuario digitou um nome de artista?".
 *
 * O LIMITE: so considero quando a consulta INTEIRA e o nome do artista
 * (`consulta === artista`). Em "adele hello" o artista e "adele" e a consulta
 * e maior —” nao e uma busca por artista, e uma busca por musica. Sem esse
 * limite, toda busca "artista + titulo" ganharia um bonus indevido e a
 * gravacao certa perderia para qualquer faixa do mesmo artista.
 */
function artistasGrandes(itens) {
  const porArtista = new Map();
  for (const item of itens) {
    if (String(item?.type ?? "") !== "artists") continue;
    const nome = normalizar(item?.name);
    if (!nome) continue;
    const forca = popularidadeDe(item);
    if (forca <= 0) continue;
    const atual = porArtista.get(nome);
    if (!atual || forca > atual.forca) porArtista.set(nome, { forca, nome: item.name });
  }
  return porArtista;
}

/**
 * Reconhece "a consulta e um artista" pelas FAIXAS, sem entidade de artista.
 *
 * Usado quando o provedor nao devolve itens do tipo `artists` — o que
 * acontece sempre que o usuario filtra por "Faixas". Ver `ordenarPorIdentidade`.
 *
 * O SINAL: se varias gravacoes DIFERENTES creditam o mesmo artista, e esse
 * artista e a consulta inteira, entao a consulta nomeia um artista. Nao olho
 * a popularidade aqui de proposito — ela nao esta disponivel em toda fonte, e
 * o que decide nao e "quao famoso", e "existe um corpo de obra".
 *
 * O PISO (`MINIMO_DE_FAIXAS`) e o que impede o falso positivo. Com uma faixa
 * so, "Planos" de "BK'" e indistinguivel de qualquer homonimo; com tres
 * titulos diferentes, "BK'" e um artista com repertorio. O numero e baixo
 * porque a lista de busca e curta — medido, o BK' entrega 24 faixas em 50
 * resultados, mas um artista menor pode entregar 3.
 */
const MINIMO_DE_FAIXAS = 3;

function artistaPorConsenso(itens, consultaNormalizada) {
  if (!consultaNormalizada) return null;
  const porCredito = new Map();
  for (const item of itens) {
    if (String(item?.type ?? "") !== "tracks") continue;
    const credito = normalizar(item?.creator);
    if (!credito) continue;
    // O credito TEM de ser o artista consultado — igual ou comecando por ele,
    // para aceitar "BK feat. X" sem aceitar "BK-One" nem "ZAZA BK".
    if (credito !== consultaNormalizada && !credito.startsWith(`${consultaNormalizada} `)) continue;
    const titulo = normalizar(item?.name);
    if (!titulo) continue;
    const atual = porCredito.get(credito) ?? new Set();
    atual.add(titulo);
    porCredito.set(credito, atual);
  }
  let melhor = null;
  for (const [credito, titulos] of porCredito) {
    if (titulos.size < MINIMO_DE_FAIXAS) continue;
    // Prefere o credito mais frequente; empate resolve pelo mais curto, que
    // e o nome do artista sem os "feat." pendurados.
    if (!melhor || titulos.size > melhor.forca || (titulos.size === melhor.forca && credito.length < melhor.nome.length)) {
      melhor = { forca: titulos.size, nome: credito };
    }
  }
  return melhor;
}

/**
 * Quanto vale pertencer ao artista que a propria busca revelou ser grande.
 *
 * MEDIDO contra o caso real da busca "BK":
 *
 *     'BK' —” 'Sidi Touré'  (uma musica homonima)  470
 *     'Planos' —” 'BK''     (o artista)            370
 *
 * Faltavam 100 pontos para o artista passar a frente da musica homonima.
 * Adotei 260 —” o suficiente para virar (370 + 260 = 630 contra 470), e
 * deliberadamente MENOR que a identidade maxima de uma gravacao exata (630),
 * para que uma busca por artista nunca atropele uma busca por musica que
 * casou perfeitamente. Em "adele hello" este bonus nem se aplica, porque a
 * consulta nao e o nome inteiro do artista.
 */
const PESO_DO_ARTISTA_GRANDE = 260;

/** Fontes cujo papel e IDENTIFICAR a gravacao, nao fornecer o audio. */
export const FONTES_DE_IDENTIDADE = new Set(["deezer", "musicbrainz", "itunes", "spotify"]);

/**
 * ============================================================================
 * A POPULARIDADE —” o sinal que estava na tela e o rankeador nao lia
 * ============================================================================
 *
 * O dado JA CHEGAVA, em duas formas, e as duas eram jogadas fora:
 *
 * 1. FAIXAS (`popularity`). A Deezer manda `rank` —” um numero absoluto. O
 *    mapeador o preserva (`providers.js`), o servidor o repassa, a API o
 *    devolve... e o rankeador nunca leu o campo. Medido, busca "BK":
 *
 *        pop=703658  'Amanhecer'                      —” BK'
 *        pop=652354  'Planos'                         —” BK'
 *        pop=616554  'Só Quero Ver'                   —” BK'
 *
 *    Sao exatamente "as musicas mais famosas do autor", a coisa que o
 *    usuario espera e que o Spotify entrega no cartao do artista.
 *
 * 2. ARTISTAS (`nb_fan` -> `creator`). Aqui a perda foi pior, porque o
 *    numero virou TEXTO DECORATIVO. `mapDeezerArtist` monta:
 *
 *        creator: fans ? `${fans.toLocaleString("pt-BR")} seguidores` : "Deezer"
 *
 *    O valor sobrevive apenas dentro da string "427.004 seguidores". Foi por
 *    isso que a busca "BK" na categoria artistas devolveu o BK' em decimo,
 *    atras de perfis com 31 seguidores: o rankeador compara o TEXTO
 *    "427.004 seguidores" com "31 seguidores" —” e nenhum dos dois e numero.
 *
 * RECUPERAR O NUMERO DE VOLTA E DELIBERADAMENTE CONSERVADOR. Eu nao altero
 * `mapDeezerArtist`: o app pode ter outros consumidores dessa string, e mudar
 * o contrato de um campo de exibicao para consertar a ordenacao e o tipo de
 * mudanca que quebra uma tela que ninguem estava olhando. Em vez disso, a
 * leitura e feita aqui, tolerante, sobre o que ja existe.
 *
 * O separador e ambiguo em pt-BR ("1.234" e mil duzentos e trinta e quatro),
 * entao a regra e explicita: ponto e separador de MILHAR, virgula e decimal.
 */
export function popularidadeDe(item) {
  // 1) O numero direto, quando a fonte o fornece (Deezer `rank`, Spotify
  //    `popularity`). Zero e ausencia, nao "nada popular".
  const direto = Number(item?.popularity ?? 0);
  if (Number.isFinite(direto) && direto > 0) return direto;

  // 2) A string "N seguidores" gravada em `creator`.
  const texto = String(item?.creator ?? "");
  if (!/seguidor/i.test(texto)) return 0;
  const m = texto.match(/([\d.,]+)\s*seguidor/i);
  if (!m) return 0;
  const n = Number(m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * A escala da lista, para normalizar sem inventar grandeza absoluta.
 *
 * A Deezer devolve ordens de grandeza muito diferentes conforme a busca —”
 * medido: `BK` traz 459.717..703.658, enquanto `blinding lights` traz
 * 246..984.833. Comparar esses numeros entre buscas nao significa nada; usar
 * a razao contra o maior DA PROPRIA LISTA significa "este item e o mais
 * ouvido entre os candidatos", que e a pergunta certa.
 */
function maiorPopularidade(valores) {
  let maior = 0;
  for (const v of valores) if (Number.isFinite(v) && v > maior) maior = v;
  return maior;
}

/**
 * Aplica o guarda a um item, devolvendo o desconto de identidade.
 *
 * Segue o mecanismo ja estabelecido no arquivo: quem nao e a gravacao pedida
 * nao recebe o credito de DIVISAO (o sinal "isto e artista + titulo, na forma
 * que o usuario digitou"). O item nao e removido nem zerado - ele apenas para
 * de ganhar de uma gravacao cuja duracao confere.
 *
 * =====================================================================
 * A ZONA MORTA - o defeito que este arquivo carregou por varias rodadas
 * =====================================================================
 *
 * A versao anterior tinha TRES FAIXAS com dois degraus:
 *
 *     dentro de 5 s        compativel       sem penalidade
 *     ate 1,5x             compativel       SEM PENALIDADE   <- aqui
 *     de 1,5x a 2x         variante-longa   0,85x + 20
 *     acima de 2x          incompativel     0,5x + 60
 *
 * O BURACO E O SEGUNDO: tudo entre 1 segundo e 1,5x caia em "compativel" com
 * penalidade ZERO. Medido com a referencia real de "Envolver" da Anitta
 * (193 s, lido da API):
 *
 *     198 s  1,03  compativel      NENHUMA
 *     225 s  1,17  compativel      NENHUMA
 *     257 s  1,33  compativel      NENHUMA
 *     270 s  1,40  compativel      NENHUMA   <- "The Cat and Owl", cover
 *     288 s  1,49  compativel      NENHUMA
 *     300 s  1,55  variante-longa  0,85x + 20
 *
 * Ou seja: uma capa 40% mais longa passava sem UM PONTO de desconto. A faixa
 * morta tinha 50% da duracao de referencia de largura, e era exatamente onde
 * as covers moram - "Envolver" do The Cat and Owl tem 270 s contra 193 s da
 * gravacao real.
 *
 * QUEM ME MOSTROU ISSO FOI O NUCLEAR. No `heuristics.ts` dele a duracao e o
 * sinal de MAIOR PESO no casamento (800), acima do substring literal (300) e
 * do nome de canal (300). Nos tratavamos duracao como um guarda binario que
 * quase nunca disparava. A licao: um guarda com limiar largo so protege quem
 * ja estava protegido pelo texto.
 *
 * =====================================================================
 * A CORRECAO - penalidade PROPORCIONAL, nao por degrau
 * =====================================================================
 *
 * Degrau tem dois defeitos: cria a zona morta (acima) e cria um penhasco
 * (1,49x nao perde nada, 1,51x perde 15% e 20 pontos de uma vez). A duracao
 * nao e um fato binario - "quao longe" e a informacao inteira. Entao a
 * identidade passa a ser multiplicada por um fator que CAI COM A DIVERGENCIA,
 * continuamente.
 *
 * A escala e a RAZAO, nao a diferenca em segundos, porque 10 s de erro pesam
 * muito num interludio de 30 s e quase nada numa faixa de 8 minutos. Usar
 * segundos absolutos puniria a faixa longa e perdoaria a curta, que e o
 * inverso do que interessa.
 *
 * O piso de 0,5 preserva o comportamento antigo no extremo: a pior
 * divergencia continua valendo metade da identidade, nunca zero. Um item
 * ruim nao e apagado - ele para de ganhar. Isso mantem a promessa do
 * comentario acima ("a longa nao some da lista").
 */
export function descontoPorDuracao(duracaoItem, duracaoEsperada) {
  const { estado, razao } = classificarDuracao(duracaoItem, duracaoEsperada);

  // Sem referencia, sem duracao, ou dentro da tolerancia de estudio: nada a
  // afirmar. Um item que nao declara duracao NAO e punido - nao saber nao e
  // prova de errar, e punir a ausencia ensinaria o ranker a preferir quem
  // declara metadado a quem entrega o audio certo.
  if (estado === "sem-referencia" || estado === "sem-duracao" || estado === "compativel") {
    return { estado, razao, fatorIdentidade: 1, descontoBonus: 0 };
  }
  // `divergente` cai aqui junto com `variante-*`: a duracao nao confere, mas
  // nao ha prova de que seja outro audio. O peso e proporcional (abaixo).

  // A DIVERGENCIA EM SI, nao o degrau. Para 1,4x a divergencia e 0,4 (40%
  // mais longo); para 0,7x tambem e 0,3 (30% mais curto) - as duas pontas
  // pesam pelo quanto se afastaram.
  const divergencia = Math.abs(razao - 1);

  // A PARTIR DE QUANTO A DIVERGENCIA E GRAVE. 0,5 e o ponto onde a versao
  // tem metade ou o dobro da duracao - o limiar que o proprio
  // `classificarDuracao` ja usava para dizer "incompativel". Reusar o numero
  // mantem as duas funcoes contando a mesma historia.
  const GRAVE = 0.5;

  // Fator de 1,0 (divergencia minima) caindo para o piso de 0,5 (divergencia
  // grave). Continuo no meio: 1,4x da 0,8; 1,25x da 0,9; 1,75x da 0,6.
  const fracao = Math.min(1, divergencia / GRAVE);
  const PISO = 0.5;
  const fatorIdentidade = 1 - (1 - PISO) * fracao;

  // O bonus continua existindo para o que a CLASSIFICACAO chama de
  // incompativel: a versao antiga dava 60 ali, e manter isso preserva o
  // comportamento nos casos que ja funcionavam. Ele cai junto com o fator,
  // para nao criar um segundo penhasco.
  const descontoBonus = estado === "incompativel"
    ? Math.round(60 * (fatorIdentidade - PISO) / (1 - PISO))
    : Math.round(20 * (fatorIdentidade - PISO) / (1 - PISO));

  return { estado, razao, fatorIdentidade, descontoBonus };
}

export function ordenarPorIdentidade(query, itens, escopoPorProvedor, categoria, duracaoEsperada = 0) {
  if (!Array.isArray(itens) || !itens.length) return [];
  const consultaNormalizada = normalizar(query);
  // O sinal e calculado ANTES da ponderacao, porque o peso do cartao de
  // artista depende dele. Antes de eu mover isto para ca, `pesoDeTipo` era
  // ligado no topo e nao enxergava o artista da consulta — e era exatamente
  // esse cego que deixava os dezesseis artistas empatados no fim da lista.
  // Ver `pesoDeCategoria` e o comentario sobre o 1000.
  //
  // UMA IMPLEMENTACAO SO: a mesma funcao que o servidor vai chamar para
  // decidir o hero e a ordem das secoes. Ver `artistaDaConsulta`.
  const artista = artistaDaConsulta(itens, query);
  const pesoDeTipo = pesoDeCategoriaPara(categoria, Boolean(artista));
  // Quando o chamador nao informa a referencia, derivamos da propria lista.
  // Isso mantem a assinatura antiga funcionando e torna o guarda ativo por
  // padrao —” um guarda que precisa ser lembrado a cada chamada nao e guarda.
  const referencia = Number(duracaoEsperada) > 0 ? Number(duracaoEsperada) : duracaoEsperadaDe(itens, FONTES_DE_IDENTIDADE, query);
  const popularidades = itens.map(popularidadeDe);
  const escala = maiorPopularidade(popularidades);
  // Quando a consulta e curta, itens cujo texto esta a menos de `faixa` um do
  // outro sao tratados como empatados, e a popularidade decide. Ver
  // `faixaDeIndistincao` — e a medicao que a justifica.
  const faixa = faixaDeIndistincao(consultaNormalizada);
  // Quando a CONSULTA INTEIRA e o nome de um artista que a propria busca
  // revelou ser grande, as faixas desse artista sobem. Ver `artistasGrandes`.
  //
  // O SEGUNDO CAMINHO, e a razao dele existir: quando o usuario clica no
  // chip "Faixas", o PROVEDOR nao devolve entidades de artista — a lista
  // chega so com faixas, e `artistasGrandes` fica vazio.
  //
  // MEDIDO, mesma busca "bk", duas categorias:
  //
  //     category=all     -> BK' em 1o,  score 655   (o sinal existe)
  //     category=tracks  -> BK' em 7o,  score 395   (o sinal sumiu)
  //
  // Deixar assim seria pior do que nao ter feito nada: o mesmo app daria
  // respostas diferentes para a mesma pergunta conforme o chip clicado, e
  // o usuario nao teria como saber que a diferenca nao e dos dados.
  //
  // Entao, quando nao ha entidade de artista, reconstruo o sinal das FAIXAS:
  // se muitos itens da lista creditam o MESMO artista que a consulta nomeia,
  // entao a consulta e um artista — e a evidencia e mais forte que uma
  // entidade solitaria, porque sao varias gravacoes independentes
  // concordando.
  //
  // ESTE SINAL E CALCULADO UMA VEZ SO, no topo da funcao, porque agora ele
  // governa DUAS coisas: o `PESO_DO_ARTISTA_GRANDE` aqui e o peso do cartao
  // de artista em `pesoDeTipo`. Calcular de novo neste ponto seria manter
  // duas copias da mesma pergunta, livres para divergir — e a divergencia
  // seria silenciosa, porque as duas alimentam a mesma ordenacao.
  return itens
    .map((item, indice) => {
      const p = pontuarIdentidade(query, item);
      const g = descontoPorDuracao(item?.durationSeconds, referencia);
      if (g.fatorIdentidade !== 1) {
        p.identidade = Math.round(p.identidade * g.fatorIdentidade);
        p.bonus -= g.descontoBonus;
        p.total = p.identidade - p.penalidade + p.bonus;
      }
      // O item pertence a um artista que a busca provou ser grande, e a
      // consulta e exatamente o nome desse artista.
      //
      // A comparacao aceita prefixo porque o catalogo e inconsistente com
      // sufixos: o artista se chama "BK'" com apostrofo, e as faixas vem
      // creditadas "BK'". Sem aceitar o artista COMO PREFIXO do credito,
      // variacoes de grafia ("BK", "BK'", "BK feat. X") ficariam de fora.
      //
      // MAS O PREFIXO PRECISA TER FRONTEIRA, e eu descobri isso do jeito
      // caro. MEDIDO, busca "bk" na categoria artistas:
      //
      //     1. score=730  'bk'  — '@bk21'        <- perfil de USUARIO
      //     2. score=730  'Bk'  — '@Bkiley27'    <- perfil de USUARIO
      //     3. score=470  'BK'' — 427.005 seguidores   <- o ARTISTA
      //
      // Os dois primeiros NAO sao artistas: sao handles do Audius. E eles
      // venciam o BK' de verdade. A causa: `normalizar` DESCARTA o "@", entao
      // "@bk21" vira "bk21" — e "bk21".startsWith("bk") e verdadeiro. O
      // perfil estava roubando a identidade do artista so por comecar com
      // as mesmas letras.
      //
      // 260 e exatamente o PESO_DO_ARTISTA_GRANDE: eu conferi a aritmetica.
      // Em isolamento os dois empatam em 470; na lista o perfil vira 730.
      //
      // A fronteira e o espaco: "bk feat. x" continua herdando (ha um espaco
      // depois de "bk"), e "bk21" nao (ha um digito, colado).
      const credito = normalizar(item?.creator);
      // O PERFIL DE USUARIO NAO HERDA O PESO DE ARTISTA.
      //
      // MEDIDO ao vivo, e foi o que quebrou a correcao de "be" DEPOIS de ela
      // ja estar certa em isolamento:
      //
      //     em isolamento  ->  Beyonce 1o (90), "Be" 2o (58)   JA CERTO
      //     ao vivo        ->  "Be" 1o (318), Beyonce 2o (90)  VOLTOU
      //
      // A diferenca e 260 — exatamente o PESO_DO_ARTISTA_GRANDE. O credito
      // "@Be" e normalizado para "be", que E igual a consulta "be", entao o
      // perfil herdava o bonus inteiro. Este e o MESMO defeito do "@bk21" que
      // o comentario acima descreve; a fronteira por espaco resolveu o caso
      // de la, mas nao este, porque "@Be" normaliza para o credito EXATO.
      // O ARTIGO INICIAL VALE AQUI TAMBEM — MAS SO NA IGUALDADE EXATA.
      //
      // MEDIDO, busca "beatles", com a comparacao literal de antes:
      //
      //     1. "Beatles"      / Mola         ident=470  (nome === consulta)
      //     2. "Let It Be"    / The Beatles  ident=280  (sem o +260)
      //
      // O credito do item e "the beatles", a consulta e "beatles",
      // `"the beatles" === "beatles"` e falso, e nem o `startsWith` salva —
      // "the beatles".startsWith("beatles ") tambem e falso. Entao NENHUMA
      // faixa da banda herdava o PESO_DO_ARTISTA_GRANDE, enquanto o homonimo
      // nem precisava dele: ele ja vencia no texto por se CHAMAR "Beatles".
      //
      // A PRIMEIRA TENTATIVA ESTENDEU O `startsWith` PARA A LEITURA SEM
      // ARTIGO, E ISSO QUEBROU ONZE TESTES. A razao e que `startsWith` e uma
      // relacao FRACA: ela serve para casar "bk" com "bk feat. x", onde o que
      // sobra e um SUFIXO DE CREDITO. Aplicada a forma sem artigo, ela passa a
      // casar coisas que so comecam igual depois que o artigo cai — e como
      // quase todo nome de artista perde o artigo nessa leitura, a relacao
      // deixa de discriminar.
      //
      // Entao o artigo entra APENAS na IGUALDADE (que e o caso "The Beatles"
      // consultado como "beatles"), e o `startsWith` continua LITERAL, com o
      // comportamento que os testes ja travavam.
      // A leitura sem artigo e calculada AQUI, e nao herdada de
      // `pontuarIdentidade`: aquela funcao tem as SUAS proprias constantes
      // locais, e usar `consultaSemArtigo` neste escopo deu
      //
      //     ReferenceError: consultaSemArtigo is not defined
      //
      // que quebrou onze testes de uma vez. Sao funcoes diferentes; a variavel
      // tem de nascer de novo deste lado.
      const creditoSemArtigo = semArtigoInicial(credito);
      const consultaAquiSemArtigo = semArtigoInicial(consultaNormalizada);
      const herdaArtista = Boolean(
        artista &&
        credito &&
        !ehPerfilDeUsuario(item) &&
        (
          credito === consultaNormalizada ||
          credito.startsWith(`${consultaNormalizada} `) ||
          (creditoSemArtigo && consultaAquiSemArtigo && creditoSemArtigo === consultaAquiSemArtigo)
        )
      );
      if (herdaArtista) p.total += PESO_DO_ARTISTA_GRANDE;

      // A CONSULTA CURTA NAO COMPRIME O TOTAL.
      //
      // Eu tentei isso e MEDI: multiplicar o `total` inteiro por um fator
      // preserva a RAZAO entre os itens. 256,67 e 90,00 viram 26 e 9 — a
      // razao continua 2,85x, e a ordem nao muda um unico degrau. Foi uma
      // correcao que nao corrigia nada, e so a medicao mostrou.
      //
      // O que a consulta curta precisa e reduzir SO O PESO DO CASAMENTO
      // LITERAL, que e o termo que faz "BE" valer 256 com 80 seguidores.
      // Isso vive em `pontuarIdentidade`, via `fatorDeConsultaCurta`. Aqui
      // nao ha nada a fazer — e deixar isto escrito evita que alguem
      // reintroduza a compressao uniforme achando que ela ajuda.
      return {
        item, indice, p,
        reproducao: pesoDeReproducao(item, escopoPorProvedor),
        categoria: pesoDeTipo(item),
        duracao: g,
        herdaArtista,
        // A popularidade normalizada entra no DESEMPATE, nunca acima da
        // identidade textual. Ver o comentario longo em `popularidadeDe`.
        popularidade: popularidades[indice],
        desempatePopularidade: escala > 0 ? popularidades[indice] / escala : 0
      };
    })
    // A CATEGORIA decide primeiro (na busca mista), porque a pergunta "isto e
    // a musica ou o perfil do artista?" nao e textual, e de intencao.
    //
    // Depois a identidade, e a reproducao so entre empates dela. Como a
    // reproducao vale 0..10 e a identidade vale centenas, ela nunca inverte
    // uma diferenca real.
    .sort((a, b) =>
      (b.categoria - a.categoria) ||
      // A FAIXA: se os dois textos estao dentro dela, o texto NAO decide —
      // cai no desempate por popularidade logo abaixo.
      //
      // MAS A FAIXA SO PODE CALAR O TEXTO SE HOUVER QUEM FALE NO LUGAR DELE.
      // Este `temPopularidade` nao e zelo: e uma falha que o proprio teste
      // pegou, e eu nao teria visto sem ele.
      //
      // MEDIDO, o fixture de `artista.test.js` ("o consenso exige mais de uma
      // faixa"): duas faixas, ZERO popularidade em ambas.
      //
      //     BK      de Sidi Toure   ident=160,67
      //     Planos  de BK'          ident=283,00
      //
      // Sem popularidade, a faixa faz o texto perder a voz E nao entrega voz
      // nenhuma — `desempatePopularidade` e 0 dos dois lados. O resultado
      // seria decidido pela ORDEM DE ENTRADA, que e aleatoria. Pior do que o
      // texto decidindo.
      //
      // A condicao exige os DOIS com popularidade: basta um lado mudo para o
      // desempate nao ser um desempate, e sim um sorteio.
      // A CONDICAO ERA "os DOIS tem popularidade", e a MEDICAO ao vivo
      // mostrou que estava errada pela METADE.
      //
      // Ao reiniciar o servidor, a busca "be" continuava trazendo "Be" e
      // "BE" antes de Beyonce. A causa nao era o texto: era a AUDIUS. Os
      // artistas dela chegam como handles ("@Be", "@BEwont") e SEM numero
      // nenhum — `popularidadeDe` devolve 0.
      //
      //     Be        pop=        0   ident=233,67   (audius)
      //     Beyonce   pop=12.855.152  ident= 90,00   (deezer)
      //
      // Com a condicao antiga, bastava UM lado mudo para a faixa nao disparar
      // — e o lado mudo era justamente quem nao devia ganhar por padrao. O
      // texto decidia, e decidia a favor do handle.
      //
      // O CORRETO: quem NAO tem numero nao pode passar na frente de quem tem
      // 12,8 milhoes. Ausencia de dado nao e evidencia de que ninguem ouve —
      // e falta de dado. Aqui a faixa dispara quando ha UM lado com numero, e
      // o desempate logo abaixo resolve (o mudo tem desempate 0).
      //
      // E O CASO DO FIXTURE CONTINUA PROTEGIDO: la os DOIS lados sao mudos,
      // `temPopularidade` e falso dos dois lados, e o texto volta a decidir.
      // Ver o teste "a faixa so cala o texto quando ha popularidade".
      ((temPopularidade(a) || temPopularidade(b)) && Math.abs(b.p.total - a.p.total) <= faixa
        ? 0
        : b.p.total - a.p.total) ||
      // ======================================================================
      // A POPULARIDADE —” o desempate que resolve o artista homonimo
      // ======================================================================
      //
      // MEDIDO, busca "BK" na categoria artistas:
      //
      //      6.  'Bk'  —” '65 seguidores'        score=470
      //      7.  'BK'  —” '38 seguidores'        score=470
      //      8.  'bk'  —” '52 seguidores'        score=470
      //      9.  'BK'  —” '31 seguidores'        score=470
      //     10.  'BK'' —” '427.004 seguidores'   score=470
      //
      // O ARTISTA CERTO estava em DECIMO, atras de perfis com 31 seguidores.
      // Todos empatados em 470 —” porque o rankeador so olha o texto, e o
      // texto de "BK" e "bk" e "Bk" e o mesmo.
      //
      // O numero que resolve isso estava NA TELA: "427.004 seguidores" e
      // `creator` do item, texto ja formatado. O valor numerico foi
      // descartado em `mapDeezerArtist`. Ver `popularidadeDe`.
      //
      // POR QUE AQUI E NAO ACIMA DA IDENTIDADE: popularidade nao diz que a
      // gravacao e a pedida —” diz que MUITA GENTE ouve. Se ela viesse antes
      // do texto, uma faixa famosa de outro artista venceria a faixa certa
      // de um artista pequeno. O texto responde "e a musica pedida?"; a
      // popularidade responde "qual destas e a que as pessoas querem?".
      // Perguntas diferentes, nesta ordem.
      (b.desempatePopularidade - a.desempatePopularidade) ||
      // ------------------------------------------------------------------
      // O DESEMPATE DE AUDIO NAO ATRAVESSA NATUREZAS DIFERENTES
      // ------------------------------------------------------------------
      //
      // Comparar a reproducao de uma FAIXA com a de um ARTISTA nao e comparar
      // duas qualidades do mesmo tipo de coisa: e comparar duas perguntas. A
      // faixa tem `pb=2` (o Deezer entrega uma amostra) e o perfil tem `pb=0`,
      // porque `pesoDeReproducao` corretamente zera quem nao toca nada.
      //
      // O problema e que 2 contra 0 ORDENA. E ordena justamente quando o
      // usuario ja disse o que quer: na busca por "Artistas", isto colocava a
      // faixa na frente do perfil — o oposto do pedido.
      //
      // MEDIDO, o fixture do teste "CATEGORIA: numa categoria especifica a
      // prioridade nao se aplica", com as duas naturezas empatadas em 630:
      //
      //     categoria=artists -> 0. tracks  (deezer, pb=2, final=63002000)
      //                          1. artists (audius, pb=0, final=63000000)
      //
      // O usuario clicou em "Artistas" e recebeu uma faixa em primeiro.
      //
      // A REGRA: entre naturezas diferentes o desempate de audio fica mudo e
      // a decisao cai na ordem de entrada, que e a relevancia que o provedor
      // mandou. Comparar reproducao so faz sentido DENTRO da mesma natureza —
      // ali sim e "duas copias da mesma coisa, qual entrega melhor".
      //
      // Isto e a mesma licao que ja estava escrita em `pesoDeReproducao`
      // ("um PERFIL DE ARTISTA NAO REPRODUZ NADA"), aplicada um nivel acima:
      // se as duas coisas nao sao comparaveis, o numero nao pode ordenar.
      (a.item?.type === b.item?.type ? b.reproducao - a.reproducao : 0) ||
      (a.indice - b.indice)
    )
    .map(({ item, p, reproducao, popularidade, desempatePopularidade }) => ({
      ...item,
      // O SCORE EXPOSTO E O QUE DECIDIU A POSICAO, nao so a identidade.
      //
      // Antes eu gravava `p.total` aqui e deixava a reproducao fora. O
      // efeito era um numero que NAO explicava a ordem: dois itens com
      // `identityScore: 470` apareciam em ordem diferente e parecia bug.
      // Um diagnostico que nao bate com o resultado e pior do que nenhum —”
      // quem for investigar vai desconfiar do codigo certo.
      identityScore: p.total,
      playbackScore: reproducao,
      // A popularidade que o desempate EFETIVAMENTE usou. Sem expor isto, o
      // proximo diagnostico repete o que aconteceu comigo: eu via a ordem
      // mudar e nao tinha como saber por que, porque o item de saida nao
      // carregava o campo. Agora carrega.
      popularity: popularidade,
      popularityScore: Math.round(desempatePopularidade * 1000),
      // `finalScore` e a chave EFETIVA do sort, para conferencia direta.
      //
      // A POPULARIDADE ENTRA AQUI, em milissegundos de desempate, porque
      // omiti-la reintroduziria exatamente o defeito que o comentario acima
      // descreve: itens com identidade e reproducao iguais apareceriam em
      // ordem diferente sem nada no numero que explicasse. A escala (0..999)
      // fica abaixo de qualquer diferenca real de identidade (passos de
      // centenas) e abaixo da reproducao (0..10), como convem a um
      // desempate.
      finalScore: (p.total * 100 + reproducao) * 1000 + Math.round(desempatePopularidade * 999),
      variantType: p.variante
    }));
}

/**
 * DEDUPLICACAO POR IDENTIDADE MUSICAL.
 *
 * A regra antiga era `nome|artista` normalizado e "primeiro vence". Isso
 * falhava em dois sentidos ao mesmo tempo:
 *
 *  - NAO juntava o que e a mesma gravacao com nome escrito diferente
 *    ("Blinding Lights" vs "Blinding Lights (Remastered)");
 *  - JUNTAVA o que nao e ("Envolver" e "Envolver Remix" tem o mesmo prefixo
 *    mas sao gravacoes diferentes).
 *
 * ---------------------------------------------------------------------------
 * UMA LINHA QUE EU TIREI, E POR QUE
 * ---------------------------------------------------------------------------
 *
 * A primeira versao desta chave tinha um TERCEIRO campo: o tipo de variante
 * devolvido por `tipoDeVariante`. A intencao era "original e remix nao
 * fundem". Soava bem e eu escrevi um comentario defendendo.
 *
 * Fiz mutacao: removi o campo e a suite continuou verde. Investiguei em vez
 * de ajustar o teste. Procurei exaustivamente por um par onde o tipo de
 * variante fosse a UNICA dimensao capaz de separar dois itens —” variando
 * sufixo sobre varias bases de titulo —” e **nao existe nenhum**. Sempre que
 * a variante difere, o nome normalizado tambem difere, porque a palavra que
 * marca a variante esta NO nome (`"Song"` vs `"Song (Live)"`). Testei tambem
 * os casos em que a remocao de `remaster`/`deluxe` aproxima nomes: nesses,
 * os dois lados tem a MESMA variante, entao o campo tambem nao separa.
 *
 * Ou seja: o campo era codigo morto. Nao protegia invariante nenhuma.
 *
 * O que eu faco com isso importa mais que o bug. Um `if` que nunca decide
 * nada e pior que nenhum `if`: quem ler o codigo depois vai acreditar que
 * existe uma protecao ali, e vai deixar de escrever o teste que faltava.
 * Removi a linha e deixei este registro —” o campo saiu, a informacao de que
 * ele foi considerado e descartado fica.
 *
 * E `tipoDeVariante` continua sendo usado onde ELE decide: na pontuacao, em
 * `pontuarIdentidade`, onde a penalidade muda o resultado de verdade (e ha
 * teste de isolamento provando).
 */
export function deduplicarPorIdentidade(itens, escopoPorProvedor) {
  if (!Array.isArray(itens)) return [];
  // ==========================================================================
  // QUAL DAS COPIAS SOBREVIVE —” e por que "a primeira" estava errado
  // ==========================================================================
  //
  // DEFEITO MEDIDO, e e o defeito que o usuario relatou. Busca "Arde Outra Vez
  // Thalles Roberto", no navegador:
  //
  //     1. Arde Outra Vez   Thalles Roberto   Deezer · amostra 30s   7:10
  //
  // A linha diz "7:10" e a fonte diz "amostra 30s". O usuario clica e ouve
  // TRINTA SEGUNDOS de uma musica de SETE MINUTOS. Foi isso que ele descreveu
  // como "algumas so vao metade".
  //
  // O audio INTEGRO existia e estava a um pedido de distancia: o
  // `searchYouTubeMusic` devolve a faixa certa em PRIMEIRO lugar (431 s,
  // `o6bSuclgy5w`), `resolveYouTubeAudio` a resolve com `playbackScope: full`,
  // `seekable: true`, `truncatedAt: 0`, e `Range: bytes=0-` entrega os
  // 7.289.512 bytes inteiros.
  //
  // A CAUSA NAO ESTAVA NO RANQUEADOR. `ordenarPorIdentidade` faz a coisa certa:
  // com identidade EMPATADA, o escopo `full` ganha do `preview` pelo desempate
  // de reproducao (medido: 63410999 contra 63402999). O que matava o candidato
  // bom era a linha de baixo.
  //
  // A chave desta funcao e `nome normalizado | artista normalizado`. Ela NAO
  // tem fonte e NAO tem duracao. Entao a gravacao oficial do YouTube Music e a
  // amostra de 30 s do Deezer produzem a MESMA chave —” e a versao anterior
  // descartava a segunda, sem olhar o que ela era:
  //
  //     if (vistos.has(chave)) continue;
  //
  // MEDIDO, com os dois candidatos reais na entrada:
  //
  //     entrada: 2 itens  (deezer=preview 30s | youtube-music=INTEIRO)
  //     saida  : 1 itens  -> deezer 430s id=659
  //     *** A DEDUPLICACAO COMEU A GRAVACAO INTEGRA ***
  //
  // O raciocinio errado: eu tratei "e a mesma gravacao" como se implicasse "e
  // indiferente qual das copias fica". Sao duas perguntas diferentes. Que os
  // dois itens sejam a MESMA MUSICA e exatamente o motivo pelo qual a escolha
  // entre eles IMPORTA —” e o criterio dessa escolha e a qualidade do audio,
  // a mesma que o ranqueador ja usa como desempate.
  //
  // A CORRECAO: agrupar pela chave e, dentro de cada grupo, ficar com a copia
  // de MAIOR escopo de audio. O empate e resolvido pela ORDEM DE ENTRADA, que
  // e a lista ja ordenada — entao quando duas copias entregam o mesmo, ganha a
  // que o ranqueador pos na frente, e o comportamento antigo fica preservado
  // para todo caso em que ele estava certo.
  //
  // Sem a tabela de escopos, a funcao se comporta como antes (primeira ganha).
  // Isso e deliberado: quem chama sem escopo continua tendo o comportamento
  // antigo, e nenhum chamador silenciosamente muda de sentido.
  const pesoDoEscopo = (item) => {
    // ----------------------------------------------------------------------
    // UM PERFIL NAO REPRODUZ NADA — o desempate de audio nao vale para ele
    // ----------------------------------------------------------------------
    //
    // O teste "REPRODUCAO: um PERFIL nao ganha o desempate de audio por
    // tabela", neste mesmo modulo, documenta o defeito medido:
    //
    //     categoria=artists -> artists(630, pb=10) | tracks(630, pb=2)
    //
    // O perfil do Audius ganhava 10 contra 2 porque herdava o `audioScope` do
    // PROVEDOR (audius = full) por tabela. Mas um perfil de artista nao
    // reproduz audio nenhum: o peso vinha de onde o item MORA, nao do que ele
    // E. O criterio "entrega o audio" premiava exatamente quem nao entrega.
    //
    // `pesoDeReproducao` ja corrige isso para o ranqueador, e a correcao usa
    // `CATEGORIAS_COM_AUDIO`. Aqui eu precisava da mesma guarda: sem ela, o
    // `type` que acabei de incluir na chave deixava o perfil sobreviver a
    // deduplicacao com peso 3 (audius full) e ele vencia a faixa do Deezer.
    //
    // Perguntar "este item pode reproduzir?" ANTES de consultar a tabela e o
    // mesmo raciocinio, aplicado no segundo lugar que precisava dele.
    if (item?.type && !CATEGORIAS_COM_AUDIO.has(item.type)) return 0;
    const escopo = escopoPorProvedor instanceof Map
      ? escopoPorProvedor.get(item?.source)
      : escopoPorProvedor?.[item?.source];
    if (!escopo) return 0;
    if (escopo.audioScope === "full") return 3;
    if (escopo.audioScope === "partial") return 2;
    if (escopo.audioScope === "preview") return 1;
    return 0;
  };
  const indiceDaChave = new Map();
  const saida = [];
  for (const item of itens) {
    const chave = [
      // ----------------------------------------------------------------------
      // O `type` FAZ PARTE DA CHAVE — e a falta dele era um defeito real
      // ----------------------------------------------------------------------
      //
      // A chave era `nome | artista`, sem o tipo. Entao um PERFIL DE ARTISTA
      // chamado "Envolver" e uma FAIXA chamada "Envolver", ambos creditados a
      // "Anitta", produziam a mesma chave e um dos dois era descartado. E
      // exatamente o par que o teste "CATEGORIA: numa categoria especifica a
      // prioridade nao se aplica" usa, porque ele empata em identidade (630 a
      // 630) e existe justamente para provar que a categoria decide.
      //
      // Um perfil e uma faixa nao sao duas copias da mesma coisa: sao duas
      // NATUREZAS. Fundir as duas esconde uma delas do usuario.
      // `ehPerfilDeUsuario` ja existe neste modulo pelo mesmo motivo — o
      // `@Be` do Audius.
      item?.type ?? "",
      normalizar(item?.name).replace(/\b(remaster|remastered|deluxe|explicit)\b/g, "").trim(),
      normalizar(item?.creator)
    ].join("|");
    const jaVisto = indiceDaChave.get(chave);
    if (jaVisto === undefined) {
      indiceDaChave.set(chave, saida.length);
      saida.push(item);
      continue;
    }
    // ----------------------------------------------------------------------
    // A ORDEM DAS DUAS PERGUNTAS — o erro que eu quase fixei no codigo
    // ----------------------------------------------------------------------
    //
    // Duas copias da mesma gravacao ("Blinding Lights" na Deezer e na Audius)
    // levantam DUAS perguntas, e a ordem entre elas e o modulo inteiro:
    //
    //   1) QUAL E A GRAVACAO CERTA?   -> identidade (nome, artista, ISRC)
    //   2) QUAL COPIA DESSA GRAVACAO? -> escopo de audio
    //
    // Eu escrevi a primeira versao desta correcao com a pergunta 2 na frente,
    // e ela quebrou dois testes de uma vez. O pior deles diz, no proprio
    // comentario:
    //
    //     "A Deezer ganha por IDENTIDADE, nao por reproducao: o ISRC vale +25
    //      e a Audius e a fonte completa. E o ponto do modulo inteiro —
    //      identidade acima de reproducao. Se este assert inverter, o
    //      defeito-raiz voltou."
    //
    // Ele inverteu. Minha "correcao" tinha reintroduzido o defeito-raiz que a
    // rodada anterior inteira foi gasta consertando.
    //
    // ----------------------------------------------------------------------
    // E COMO EU COMPARO "IDENTIDADE" AQUI — a segunda tentativa errada
    // ----------------------------------------------------------------------
    //
    // Tentei comparar `identityScore`. Tambem quebrou: quando a entrada NAO
    // veio do ranqueador (um teste que chama esta funcao direto, ou um item
    // ainda nao pontuado), `identityScore` e `undefined` nos dois lados, tudo
    // empata em zero, e o escopo de audio assume —” promovendo o perfil do
    // Audius por cima da faixa do Deezer. O defeito-raiz de novo, por uma
    // terceira porta.
    //
    // O CAMPO CERTO E `finalScore`, e ele e certo por CONSTRUCAO: e a chave
    // EFETIVA do `sort` do ranqueador, ja combinando identidade, reproducao e
    // popularidade na mesma proporcao que produziu a ordem que recebemos.
    // Comparar `finalScore` faz esta funcao concordar com a ordenacao por
    // definicao, em vez de reimplementar o criterio e divergir.
    //
    // E QUANDO NAO HA `finalScore` NENHUM: a ordem de entrada e a autoridade.
    // O `|| 0` nos dois lados empata tudo, a condicao de escopo nao dispara
    // sozinha —” ela exige `empataIdentidade` E escopo maior, mas com dois
    // zeros o item ja foi aceito na primeira passada. Um item sem score nunca
    // desloca outro item sem score: quem chegou primeiro fica. Que e
    // exatamente o contrato antigo, preservado para quem nao passa pelo
    // ranqueador.
    //
    // ----------------------------------------------------------------------
    // E O CASO "ARDE OUTRA VEZ" NAO SE RESOLVE AQUI, E SIM NO PROVEDOR
    // ----------------------------------------------------------------------
    //
    // A amostra do Deezer tem identidade MAIOR (659 contra 634). Nenhuma
    // regra de desempate conserta isso: DESEMPATE NAO DECIDE QUANDO AS NOTAS
    // DIFEREM. O que o provedor nao pode e oferecer 30 s de audio com a
    // duracao cheia escrita no cartao —” e e isso que o `providers.js` passa a
    // recusar. Ver o comentario de `rejeitarPreviaDeFaixaLonga`.
    const notaDe = (item) => Number(item?.finalScore ?? item?.identityScore) || 0;
    const notaNova = notaDe(item);
    const notaAntiga = notaDe(saida[jaVisto]);
    const ganhaPorIdentidade = notaNova > notaAntiga;
    // ----------------------------------------------------------------------
    // "EMPATE" PRECISA SER UM EMPATE DE VERDADE — o terceiro tropeco
    // ----------------------------------------------------------------------
    //
    // A condicao de escopo exige nota igual. Mas DOIS ITENS SEM NOTA NENHUMA
    // tambem tem nota igual (0 = 0), e nao sao a mesma coisa: um empate de
    // verdade e quando o ranqueador JULGOU os dois e deu a mesma nota.
    //
    // A diferenca apareceu no teste "CATEGORIA: numa categoria especifica a
    // prioridade nao se aplica". Ele passa dois itens CRUS, direto do
    // provedor, que nunca passaram pelo ranqueador — um perfil do Audius e uma
    // faixa do Deezer, ambos "Envolver"/"Anitta". Nenhum dos dois tem
    // `finalScore`. Com `0 === 0` valendo como empate, o escopo promovia o
    // Audius (full, 3) por cima do Deezer (preview, 1) e a ordem de entrada
    // era destruida — que e exatamente o que aquele teste existe para proibir.
    //
    // Exigir que ao menos um lado tenha sido pontuado separa os dois casos, e
    // a distincao e honesta: se NINGUEM julgou, nao ha o que desempatar, e a
    // resposta certa e a ordem que veio. Sem nota, o escopo nao tem voz.
    const houveJulgamento = notaNova > 0 || notaAntiga > 0;
    const empataIdentidade = houveJulgamento && notaNova === notaAntiga;
    if (ganhaPorIdentidade || (empataIdentidade && pesoDoEscopo(item) > pesoDoEscopo(saida[jaVisto]))) {
      saida[jaVisto] = item;
    }
  }
  return saida;
}

/**
 * Ordena a lista inteira e depois deduplica. A ordem importa: deduplicar
 * antes de ordenar deixaria sobreviver o primeiro que chegou, que e
 * exatamente o vies que estamos corrigindo.
 *
 * `categoria` e opcional e vem da consulta: em "all" as faixas sobem na
 * frente de artistas/albuns/playlists; numa categoria especifica a
 * prioridade nao se aplica, porque o usuario ja disse o que quer.
 */
export function ranquear(query, itens, escopoPorProvedor, categoria) {
  // `escopoPorProvedor` desce para a deduplicacao tambem, e isso e a correcao
  // de um defeito medido: sem ele, a deduplicacao ficava com a PRIMEIRA copia
  // da mesma gravacao, e a primeira podia ser a amostra de 30 s do Deezer em
  // vez da faixa inteira. `ordenarPorIdentidade` ja recebia os escopos e ja
  // preferia o `full` no empate; a deduplicacao desfazia o trabalho logo em
  // seguida. Ver o comentario longo em `deduplicarPorIdentidade`.
  return deduplicarPorIdentidade(
    ordenarPorIdentidade(query, itens, escopoPorProvedor, categoria),
    escopoPorProvedor
  );
}

/**
 * A CONSULTA NOMEIA UM ARTISTA?
 *
 * Esta funcao existe porque o sinal morria dentro de `ordenarPorIdentidade`.
 *
 * O DIAGNOSTICO, medido. Busca "bk" no Chrome, o que a tela mostrava:
 *
 *     CARTAO HERO   "Amanhecer"  —  BK' · Musicas
 *                   badge "Melhor correspondencia"
 *
 *     SECOES        [Musicas]   Amanhecer, Deusa, Musicas de amor nunca mais…
 *                   [Artistas]  BK', Bk, bk, BK
 *
 * A secao de artistas estava CERTA e ja existia. O defeito e o cartao grande:
 * ele mostra uma FAIXA quando o usuario digitou o nome de um ARTISTA. No
 * Spotify, "bk" abre com o artista; aqui abre com uma gravacao.
 *
 * POR QUE NAO RESOLVI COM PESO DE CATEGORIA: tentei. Subi `artists` de 0 para
 * 1000 e a posicao foi de 136 para 136 — nada. A lista tem 174 itens, dos
 * quais 132 sao faixas (peso 2000) e 16 sao artistas (peso 1000). O peso
 * ordena GRUPOS; com 132 faixas na frente, o artista e o ultimo grupo por
 * construcao, e nenhum peso muda isso. Pior: a lista plana nem e o que a tela
 * usa — a tela usa `result.sections`, agrupado por tipo em `search.js`. Eu
 * estava corrigindo o caminho errado.
 *
 * A CORRECAO CERTA E A ORDEM DAS SECOES E A ESCOLHA DO HERO, e as duas
 * dependem desta pergunta. O sinal ja existia e ja estava provado — so nao
 * saia do modulo. Agora sai.
 *
 * MEDIDO para "bk": devolve `BK'` com 427.011 seguidores, contra os
 * homonimos de 65, 52 e 38.
 *
 * O LIMITE, e e o mesmo do `PESO_DO_ARTISTA_GRANDE`: so vale quando a consulta
 * INTEIRA e o nome do artista. Em "adele hello" a resposta e `false`, e o hero
 * continua sendo a gravacao, que e o certo.
 */
export function artistaDaConsulta(itens, query) {
  const consultaNormalizada = normalizar(query);
  if (!consultaNormalizada) return null;
  const grandes = artistasGrandes(itens);
  return grandes.get(consultaNormalizada) ?? artistaPorConsenso(itens, consultaNormalizada);
}
