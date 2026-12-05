// language: JavaScript, file: fontes-candidatas.mjs
//
// AS FONTES QUE FORAM CANDIDATAS PARA A FAIXA QUE ESTA TOCANDO
// ===========================================================================
// O Nuclear tem uma tela "Stream sources for a queued track": para a faixa na
// fila, **quais fontes foram oferecidas** e qual foi escolhida.
//
// O Roquetify faz essa decisao a cada faixa — `ranquear`, `chooseYouTubeMatch`,
// as oito fontes, os gates de identidade, o filtro de duracao. E ela e
// **invisivel**: quando uma faixa resolve errado, o usuario nao tem como saber
// por que, e o relatorio de bug chega sem dado.
//
// ===========================================================================
// O QUE ESTE MODULO FAZ, E O QUE ELE **NAO** FAZ
// ===========================================================================
// Ele MONTA O RELATORIO do que ja aconteceu. Nao resolve nada, nao escolhe
// nada, nao muda o resultado.
//
// ---------------------------------------------------------------------------
// O QUE ELE **NAO** PODE MOSTRAR — e a lista e curta de proposito
// ---------------------------------------------------------------------------
// **URL assinada NAO entra.** O cofre registra a proibicao, e ela existe por
// um motivo pratico: uma URL assinada vaza credencial e expira em minutos —
// mostra-la produziria um relatorio que nao serve nem para reproduzir o
// problema.
//
// **Credencial NAO entra.** Nem token, nem cookie, nem chave.
//
// O que entra e o que serve para DIAGNOSTICAR: a fonte, o identificador
// publico da gravacao, a duracao declarada, a pontuacao e o motivo pelo qual
// cada candidata foi aceita ou recusada.

/**
 * Os motivos pelos quais uma candidata pode ter sido recusada.
 *
 * Lista FECHADA, e nao texto livre: motivo livre vira "outro" em 90% dos casos,
 * e "outro" nao diagnostica nada.
 */
export const MOTIVO = Object.freeze({
  ESCOLHIDA: 'escolhida',
  PONTUACAO_MENOR: 'pontuacao-menor',
  DURACAO_DIVERGENTE: 'duracao-divergente',
  PREVIA: 'previa',
  TRUNCADA: 'truncada',
  SEM_AUDIO: 'sem-audio',
  ENCRIPTADA: 'encriptada',
  INDISPONIVEL: 'indisponivel',
});

/** Texto legivel para cada motivo. */
export const EXPLICACAO = Object.freeze({
  [MOTIVO.ESCOLHIDA]: 'foi a escolhida',
  [MOTIVO.PONTUACAO_MENOR]: 'pontuou menos que a escolhida',
  [MOTIVO.DURACAO_DIVERGENTE]: 'a duracao nao bate com a pedida',
  [MOTIVO.PREVIA]: 'so entrega previa, nao a gravacao',
  [MOTIVO.TRUNCADA]: 'entrega truncada',
  [MOTIVO.SEM_AUDIO]: 'nao tem audio tocavel',
  [MOTIVO.ENCRIPTADA]: 'so entrega cifrado',
  [MOTIVO.INDISPONIVEL]: 'nao respondeu',
});

/**
 * Um identificador PUBLICO e seguro para exibir.
 *
 * `videoId` do YouTube, `id` de catalogo, `isrc` — todos sao publicos e
 * identificam a gravacao. O que NAO passa: qualquer coisa que pareca URL com
 * assinatura, token ou chave.
 */
export function idPublico(item) {
  if (!item) return null;
  if (item.isrc) return `isrc:${item.isrc}`;
  if (item.videoId) return `youtube:${item.videoId}`;
  if (item.remoteId) return `remoto:${item.remoteId}`;
  if (item.id != null && !temSegredo(String(item.id))) return `id:${item.id}`;
  return null;
}

/**
 * Detecta o que NAO pode ser exibido.
 *
 * A lista de gatilhos e conservadora de proposito: um falso positivo aqui
 * esconde um identificador util, mas um falso NEGATIVO vaza credencial.
 */
function temSegredo(texto) {
  return /(?:token|key|sig|signature|expires|hdnea|license)=/i.test(texto)
    || /^https?:\/\//i.test(texto)
    || texto.length > 200;
}

/**
 * Duas entradas falam da MESMA fonte?
 *
 * ===========================================================================
 * A ARMADILHA, e ela produziu um relatorio que AFIRMAVA O CONTRARIO
 * ===========================================================================
 * A primeira versao comparava por IDENTIDADE de objeto (`c === escolhida`).
 * Medido no servidor real: o `escolhida` e o item da lista eram objetos
 * DIFERENTES com os mesmos dados — construidos em dois lugares do codigo.
 *
 * O resultado era este:
 *
 *     "escolhida": null
 *     "candidatas": [{ "motivo": "pontuacao-menor",
 *                      "explicacao": "pontuou menos que a escolhida" }]
 *
 * **O relatorio dizia que a faixa que esta TOCANDO foi recusada.**
 *
 * Um relatorio de diagnostico que afirma o contrario do que aconteceu e pior
 * que nao ter relatorio: ele manda o usuario procurar o problema no lugar
 * errado. A comparacao tem de ser por CONTEUDO.
 *
 * Duas entradas sao a mesma fonte quando a `source` bate E ha um identificador
 * publico comum. Sem identificador, so a `source` NAO basta — duas candidatas
 * do YouTube Music sao coisas diferentes.
 */
function mesmaFonte(a, b) {
  if (!a || !b) return false;
  const fonteA = String(a.source ?? a.playbackSource ?? '');
  const fonteB = String(b.source ?? b.playbackSource ?? '');
  if (!fonteA || fonteA !== fonteB) return false;
  const idA = idPublico(a);
  const idB = idPublico(b);
  if (idA && idB) return idA === idB;
  // Sem identificador dos dois lados: nao da para afirmar que sao a mesma.
  // Assumir que sao seria o erro oposto, e igualmente ruim.
  return false;
}

/**
 * Monta o relatorio de fontes para UMA faixa.
 *
 * @param {object} pedido  `{ titulo, artista, duracaoSegundos }` do que se pediu
 * @param {Array}  candidatas  o que cada fonte devolveu
 * @param {object} escolhida   a que venceu (ou `null`)
 */
export function relatorioDeFontes({ pedido = {}, candidatas = [], escolhida = null } = {}) {
  const lista = Array.isArray(candidatas) ? candidatas : [];

  const linhas = lista.map((c) => {
    // A ESCOLHIDA E RECONHECIDA POR CONTEUDO, e nao por referencia.
    const ehEscolhida = mesmaFonte(c, escolhida);
    const motivo = c?.motivo ?? (ehEscolhida ? MOTIVO.ESCOLHIDA : MOTIVO.PONTUACAO_MENOR);
    return {
      fonte: String(c?.source ?? c?.playbackSource ?? 'desconhecida'),
      id: idPublico(c),
      duracaoSegundos: Number.isFinite(Number(c?.durationSeconds)) ? Number(c.durationSeconds) : null,
      pontuacao: Number.isFinite(Number(c?.matchScore)) ? Number(c.matchScore) : null,
      motivo,
      explicacao: EXPLICACAO[motivo] ?? 'motivo nao catalogado',
    };
  });

  // Se a escolhida NAO estava na lista, ela entra — um relatorio em que a
  // vencedora nao aparece manda o usuario procurar no lugar errado.
  if (escolhida && !linhas.some((l) => l.motivo === MOTIVO.ESCOLHIDA)) {
    linhas.unshift({
      fonte: String(escolhida.source ?? escolhida.playbackSource ?? 'desconhecida'),
      id: idPublico(escolhida),
      duracaoSegundos: Number.isFinite(Number(escolhida.durationSeconds))
        ? Number(escolhida.durationSeconds) : null,
      pontuacao: Number.isFinite(Number(escolhida.matchScore))
        ? Number(escolhida.matchScore) : null,
      motivo: MOTIVO.ESCOLHIDA,
      explicacao: EXPLICACAO[MOTIVO.ESCOLHIDA],
    });
  }

  linhas.sort((a, b) => (a.motivo === MOTIVO.ESCOLHIDA ? -1 : b.motivo === MOTIVO.ESCOLHIDA ? 1 : 0));

  const recusadas = linhas.filter((l) => l.motivo !== MOTIVO.ESCOLHIDA).length;

  return {
    pedido: {
      titulo: pedido.titulo ?? null,
      artista: pedido.artista ?? null,
      duracaoSegundos: Number.isFinite(Number(pedido.duracaoSegundos))
        ? Number(pedido.duracaoSegundos) : null,
    },
    escolhida: linhas.find((l) => l.motivo === MOTIVO.ESCOLHIDA) ?? null,
    candidatas: linhas,
    total: linhas.length,
    recusadas,
    // O que o relatorio NAO carrega, dito no proprio relatorio. Quem for
    // guarda-lo para um bug report precisa saber que nao ha credencial ali —
    // e que tambem nao ha como reproduzir sem refazer a consulta.
    contemCredencial: false,
    contemUrlAssinada: false,
  };
}

/**
 * Uma linha de texto, para o usuario colar num relatorio de bug.
 *
 * Exportada porque a tela e o log precisam do MESMO texto — duas montagens
 * divergiriam, e o cofre ja registrou esse padrao como defeito.
 */
export function linhaDeTexto(relatorio) {
  if (!relatorio?.total) return 'Nenhuma fonte foi consultada para esta faixa.';
  const partes = [relatorio.escolhida
    ? `Tocando de ${relatorio.escolhida.fonte}`
    : 'Nenhuma fonte entregou a gravacao'];
  if (relatorio.recusadas) partes.push(`${relatorio.recusadas} recusada(s)`);
  if (relatorio.pedido.duracaoSegundos) partes.push(`pedida: ${relatorio.pedido.duracaoSegundos}s`);
  return partes.join(' · ');
}
