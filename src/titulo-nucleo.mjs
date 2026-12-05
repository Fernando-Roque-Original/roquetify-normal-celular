// O NUCLEO DO TITULO — a consulta que acha o que o titulo completo nao acha.
//
// ===========================================================================
// O DEFEITO, medido em 20/10/2026
// ===========================================================================
// A playlist real do operador (100 faixas do Spotify) resolvia **98** `full` e
// **2** nao. Investigadas as duas, com 8 variantes de consulta cada:
//
//   "DEIXA OS GAROTOS BRIGAR BEAT SÉRIE GOLD" / "Dj Cabide"
//       titulo completo  -> NENHUM  3.749 ms
//       "DEIXA OS GAROTOS" / "Dj Cabide"  -> **full  1.648 ms**  ✅
//
//   "Dick do Gramacho (Briga de Rua) - Remasterizado | 2020" / "DJ LEO KGUEY"
//       titulo completo  -> NENHUM  11.020 ms
//       "Dick do Gramacho" / "DJ LEO KGUEY"  -> **full  1.499 ms**  ✅
//
// **As duas EXISTEM na fonte.** O que falha e a consulta longa demais.
//
// ===========================================================================
// POR QUE A CONSULTA LONGA FALHA — e o numero que confirma
// ===========================================================================
// O Spotify carrega o nome com o que o YouTube NAO tem:
//
//     Spotify:  "Dick do Gramacho (Briga de Rua) - Remasterizado | 2020"
//     YouTube:  "Dick do Gramacho"
//
// **E o tempo denuncia o mecanismo:**
//
//     as que FALHAM : 3.749 ms   11.020 ms
//     as que ACHAM  : 1.499 ms    1.648 ms
//
// A busca **acha** candidatos com a consulta longa; o **ranker rejeita todos**
// (o titulo do candidato e curto e nao casa com o pedido longo), e o resolver
// **cai pela cascata** ate desistir. **E o mesmo mecanismo do defeito da
// virgula no artista** — informacao a mais na consulta derruba o matching.
//
// ===========================================================================
// O QUE ESTE MODULO NAO E
// ===========================================================================
// Ele **nao** e o `marcadores-de-versao.mjs`. Aquele classifica **TIPO DE
// VERSAO** (karaoke, ao vivo, remix) para **ranquear** — e la o sufixo e
// INFORMACAO. Aqui o sufixo e **RUIDO** que se remove para ACHAR.
//
// **Sao perguntas diferentes:** "esta e a versao certa?" e "existe alguma?".
//
// ===========================================================================
// A REGRA DE OURO — a ordem importa
// ===========================================================================
// **O titulo COMPLETO tem de ser tentado PRIMEIRO.** Encurtar sempre faria o
// app achar a versao errada quando a certa existe com o nome longo:
//
//     pedido: "Song (Live at Coachella)"     existe com esse nome exato
//     se encurtar primeiro -> "Song"  -> acha o estudio, e a errada
//
// **Encurtar e o SEGUNDO passo, para quando o primeiro nao achou nada.**

/**
 * Os sufixos de CATALOGO que o Spotify carrega e o YouTube frequentemente nao.
 *
 * ===========================================================================
 * A REGRA CENTRAL: O SEPARADOR E OBRIGATORIO
 * ===========================================================================
 * **Um sufixo de catalogo vem DEPOIS de um separador** (` - ` ou `(`).
 * `"Song Remastered"` sem separador **nao e sufixo — e o nome.**
 *
 * **E isto nao e estilo: e a diferenca entre funcionar e comer o titulo.**
 * MEDIDO, na primeira versao deste modulo:
 *
 *     /\s*[([-–]\s*(?:re)?master(?:ed|izado|izad[ao])?\s*...\s*$/i
 *
 *     "Big Poppa - 2005 Remaster".match(...)  ->  **"emaster"**
 *
 * **O `\s*` ANTES do separador aceita ZERO caracteres.** Entao o motor nao
 * precisava do hifen: ancorado no `$`, ele andava para tras ate achar algo que
 * o regex aceitasse — e `"emaster"` servia, porque `(?:re)?` era opcional e
 * `master` casava a partir do `m`. **O titulo saia como `"Big Poppa - 2005 R"`.**
 *
 * **Duas licoes, e a segunda vale mais:**
 *   1. `\s*` antes de um separador **torna o separador opcional**. Se ele e
 *      obrigatorio, escreva `\s+` (hifen) ou `\(` (parentese).
 *   2. Uma regex que aceita quatro formas deve **listar as quatro**, nao montar
 *      uma que aceita qualquer coisa parecida.
 */
export const SUFIXOS_DE_CATALOGO = [
  // ---- hifen: " - Remasterizado", " - 2005 Remaster", " - Remastered 2010"
  // O `\s+` e OBRIGATORIO — sem espaco antes do hifen, nao e sufixo.
  { termo: /\s+[-–]\s*(?:\d{4}\s+)?(?:re)?master(?:ed|izado|izada)?\s*(?:\d{4})?\s*$/i },

  // ---- parentese: " (Remastered)", " (Remasterizado 2010)"
  { termo: /\s*\(\s*(?:\d{4}\s+)?(?:re)?master(?:ed|izado|izada)?\s*(?:\d{4})?\s*\)\s*$/i },

  // ---- o pipe com ano, que o Spotify usa em serie: "| 2020"
  { termo: /\s*[|]\s*\d{4}\s*$/ },

  // ---- "|" com qualquer cauda curta — o Spotify poe serie aqui
  { termo: /\s*[|]\s*[^|]{1,40}$/ },

  // ---- " - 2020 - Remaster" (ano ANTES do remaster)
  { termo: /\s+[-–]\s*\d{4}\s*[-–]\s*(?:re)?master(?:ed|izado|izada)?\s*$/i },

  // ---- "SÉRIE X" / "SERIE X" no fim: "BEAT SÉRIE GOLD"
  { termo: /\s+(?:s[eé]rie|serie)\s+\w+\s*$/i },

  // ---- edicoes de catalogo, sempre depois de separador
  { termo: /\s+[-–]\s*(?:deluxe|expanded|special|bonus|collector'?s?)\s*(?:edition|version)?\s*$/i },
  { termo: /\s*\(\s*(?:deluxe|expanded|special|bonus|collector'?s?)\s*(?:edition|version)?\s*\)\s*$/i },
  { termo: /\s+[-–]\s*\d{4}\s+remaster(?:ed)?\s*$/i },
];

/**
 * O NUCLEO do titulo — sem os sufixos de catalogo.
 *
 * **Aplica os sufixos em sequencia**, porque uma faixa pode ter mais de um
 * (`"Song - Remasterizado | 2020"`). E **repara a sujeira que sobra** — hifens
 * soltos, parenteses vazios, espacos duplos.
 *
 * @param {string} titulo
 * @returns {string} o nucleo, ou o titulo original se nada foi removido
 */
export function nucleoDoTitulo(titulo) {
  let texto = String(titulo ?? '');

  // Aplica ate estabilizar: cada passada pode expor outro sufixo.
  // **Com teto de passadas** — um regex mal comportado nao pode virar laco.
  for (let i = 0; i < 6; i += 1) {
    const antes = texto;
    for (const { termo } of SUFIXOS_DE_CATALOGO) texto = texto.replace(termo, '');
    texto = limparSujeira(texto);
    if (texto === antes) break;
  }

  const limpo = limparSujeira(texto);
  // **Se o nucleo ficou vazio, devolve o original.** Remover tudo seria pior
  // que nao remover nada: uma consulta vazia acha qualquer coisa.
  return limpo || String(titulo ?? '').trim();
}

/** Tira a sujeira que sobra depois de remover um sufixo. */
function limparSujeira(texto) {
  return String(texto)
    // Parenteses/colchetes que ficaram vazios ou so com espaco.
    .replace(/[([{]\s*[)\]}]\s*$/g, '')
    // Hifens, pipes e virgulas soltos no fim.
    .replace(/\s*[-–|,;]\s*$/g, '')
    // Espaco antes de pontuacao de fechamento.
    .replace(/\s+([)\]}])/g, '$1')
    // Espacos duplicados.
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * As consultas a tentar, **na ordem certa**: a completa primeiro.
 *
 * @param {string} titulo
 * @param {string} artista
 * @returns {Array<{titulo: string, artista: string, motivo: string}>}
 */
export function consultasEmProgressao(titulo, artista) {
  const completo = String(titulo ?? '').trim();
  const nucleo = nucleoDoTitulo(titulo).trim();
  const quem = String(artista ?? '').trim();

  // =========================================================================
  // A PRIMEIRA TENTATIVA TAMBEM E FILTRADA — achado pelo teste
  // =========================================================================
  // A versao anterior punha o titulo completo na lista SEM conferir se ele tinha
  // conteudo. Com `titulo = '   '`, a lista saia com uma tentativa de titulo em
  // branco — e **uma consulta em branco acha qualquer coisa**:
  //
  //   `server.mjs:370` documenta que o YouTube direto "aceita o primeiro video
  //   que responder `youtubePlayable` — e algum video sempre responde".
  //
  // **O app tocaria uma musica aleatoria dizendo que achou a pedida.** E a
  // "mentira silenciosa" que o proprio codigo ja descreve.
  //
  // **Sem titulo nao ha consulta.** Devolver lista vazia e a resposta honesta:
  // quem chama decide o que dizer ao usuario.
  const lista = [];
  if (completo) lista.push({ titulo: completo, artista: quem, motivo: 'titulo completo' });

  // **So acrescenta o nucleo se ele for DIFERENTE e NAO VAZIO.**
  // Tentar duas vezes a mesma consulta gastaria o dobro do tempo por nada.
  if (nucleo && nucleo !== completo) {
    lista.push({ titulo: nucleo, artista: quem, motivo: 'nucleo sem sufixo de catalogo' });
  }

  // **O terceiro passo e para o caso extremo:** se nem o nucleo achar, as
  // primeiras palavras. Medido: "DEIXA OS GAROTOS BRIGAR BEAT SÉRIE GOLD" so
  // acha com "DEIXA OS GAROTOS".
  const palavras = nucleo.split(/\s+/).filter(Boolean);
  if (palavras.length > 4) {
    const curto = palavras.slice(0, 3).join(' ');
    if (curto !== nucleo && curto !== completo) {
      lista.push({ titulo: curto, artista: quem, motivo: 'primeiras palavras' });
    }
  }

  return lista;
}
