// language: JavaScript, file: fila-reordenavel.mjs
//
// FILA REORDENAVEL — o que o Spotify Premium tem e o Roquetify nao
// ===========================================================================
// AUDITORIA DE PARIDADE PREMIUM (medida, nao suposta):
//
//   recurso                      estado no app
//   ---------------------------  ---------------------------------------------
//   prefetch da proxima faixa    FEITO (JANELA_PREFETCH = 15)
//   mediaSession metadata        FEITO (app.js:2401)
//   mediaSession action handlers FEITO (play/pause/prev/next/seekto, app.js:2952)
//   sleep timer                  FEITO (index.html:246, app.js:2937)
//   velocidade de reproducao     FEITO (0,75x a 2x)
//   DOWNLOAD EM ARQUIVO          FEITO (ADR-004, provado em runtime)
//   historico (HISTORY_KEY)      FEITO
//   EXPORTAR/IMPORTAR playlist   FEITO
//   --------------------------------------------- FALTA:
//   FILA REORDENAVEL             AUSENTE  <- este arquivo
//   crossfade / gapless          AUSENTE
//   equalizador                  AUSENTE
//   letras sincronizadas por linha AUSENTE (parseSyncedLyrics existe; a UI nao usa)
//
// ===========================================================================
// POR QUE A REORDENACAO E A PROXIMA, E NAO O EQUALIZADOR
// ===========================================================================
// Reordenar a fila e a unica das ausentes que muda o uso DIARIO: o usuario
// monta uma fila e quer arrastar uma musica para cima. Equalizador e crossfade
// sao ajustes que se fazem uma vez.
//
// ===========================================================================
// O QUE ESTE MODULO FAZ, E O QUE ELE *NAO* FAZ
// ===========================================================================
// Ele e APENAS a matematica da reordenacao — pura, sem DOM, sem audio.
// Mover o item 5 para a posicao 2 e uma operacao que erra facil: e comum
// escrever `splice(de); splice(para, 0, item)` e descobrir que o indice de
// destino mudou de significado quando `de < para`.
//
// Nao toca em `queueTracks`, nem em `localStorage`, nem em `audio.src`.
// Quem faz isso e o `app.js`, que ja tem as regras de sessao e de previa.

/**
 * Move um item de uma posicao para outra, devolvendo uma lista NOVA.
 *
 * A ARMADILHA, e por que ela esta documentada aqui:
 *
 *     const [item] = lista.splice(de, 1);   // a lista encolhe
 *     lista.splice(para, 0, item);          // `para` foi calculado na lista ANTIGA
 *
 * Se `de < para`, remover o item desloca tudo depois dele uma posicao para a
 * esquerda — entao `para` aponta para um lugar que mudou. Mover o item 0 para
 * "posicao 2" com esse codigo o deixa na 1.
 *
 * A CORRECAO e reinterpretar `para` como "indice FINAL desejado" e ajustar
 * quando a remocao aconteceu antes dele. A convencao escolhida aqui e a que o
 * usuario espera ao arrastar: **o item termina na posicao `para`**.
 *
 * Devolve `{ lista, mudou, de, para }`. `mudou: false` quando o movimento e
 * no-op (mesmo indice, fora do intervalo, lista de 0 ou 1 item) — quem chama
 * decide se avisa o usuario.
 */
export function moverNaFila(lista, de, para) {
  const origem = Array.isArray(lista) ? lista : [];
  const n = origem.length;

  // Fora do intervalo: devolve copia, nao a mesma referencia. Assim quem chama
  // nao corre o risco de mutar o estado por engano.
  if (!Number.isInteger(de) || !Number.isInteger(para) || de < 0 || de >= n) {
    return { lista: origem.slice(), mudou: false, de, para };
  }

  // `para` e o indice FINAL. O maior indice valido e `n - 1`.
  const destino = Math.min(Math.max(para, 0), n - 1);
  if (de === destino) return { lista: origem.slice(), mudou: false, de, para };

  const copia = origem.slice();
  const [item] = copia.splice(de, 1);
  copia.splice(destino, 0, item);

  return { lista: copia, mudou: true, de, para: destino };
}

/**
 * Move um item identificado por uma CHAVE para uma posicao.
 *
 * ===========================================================================
 * POR QUE A CHAVE E UMA FUNCAO, E NAO `item.id`
 * ===========================================================================
 * A primeira versao deste modulo procurava por `item.id`. Estava ERRADO, e o
 * erro so apareceu ao ligar na interface.
 *
 * A fila do Roquetify trabalha com OCORRENCIAS, nao com faixas. `occurrenceKey`
 * (src/track-occurrences.mjs:3) e:
 *
 *     JSON.stringify([track.id, track.entryId])   ->  '["youtube:abc","occ:2"]'
 *
 * A mesma musica pode estar DUAS VEZES na fila, e cada aparicao e uma entrada
 * distinta — e o `entryId` que as separa. Procurar por `item.id` encontraria a
 * primeira e moveria a errada; ou nao encontraria nada, e a reordenacao
 * falharia em silencio.
 *
 * Aceitar a funcao de chave resolve os dois casos:
 *   - a interface passa `occurrenceKey` (respeita ocorrencias duplicadas)
 *   - um teste passa `(item) => item.id` (lista simples)
 *
 * O padrao e `(item) => item?.id`, para o modulo continuar utilizavel sem
 * argumento extra.
 */
export function moverIdNaFila(lista, chave, para, seletor = (item) => item?.id) {
  const origem = Array.isArray(lista) ? lista : [];
  const indice = origem.findIndex((item) => seletor(item) === chave);
  if (indice < 0) return { lista: origem.slice(), mudou: false, de: -1, para, indice: -1 };
  const r = moverNaFila(origem, indice, para);
  return { ...r, indice };
}

/**
 * Reordena movendo um item para ANTES de outro, por chave.
 *
 * E assim que o arrastar funciona na pratica: o usuario solta o item sobre
 * outro, e o resultado esperado e "fica antes deste". Traduzir "antes de X"
 * para um indice e onde a ordem de remocao morde de novo.
 */
export function moverAntesDe(lista, chaveArrastada, chaveAlvo, seletor = (item) => item?.id) {
  const origem = Array.isArray(lista) ? lista : [];
  const de = origem.findIndex((item) => seletor(item) === chaveArrastada);
  const alvo = origem.findIndex((item) => seletor(item) === chaveAlvo);
  if (de < 0 || alvo < 0 || de === alvo) {
    return { lista: origem.slice(), mudou: false, de, para: alvo };
  }

  // O indice FINAL: se o item estava antes do alvo, remover encurta a lista em
  // uma posicao, entao a posicao visual do alvo desce uma. Sem este ajuste, o
  // item cai DEPOIS do alvo quando o usuario soltou sobre ele esperando antes.
  const destino = de < alvo ? alvo - 1 : alvo;
  return moverNaFila(origem, de, destino);
}

/**
 * Decide se um movimento e valido ANTES de aplicar.
 *
 * O `app.js` precisa saber se deve pedir confirmacao: mover a faixa que esta
 * TOCANDO nao pode interromper a reproducao, mas mover as outras pode.
 * Aqui so a regra pura; a politica fica com quem chama.
 */
export function podeMover(lista, de, para) {
  const n = Array.isArray(lista) ? lista.length : 0;
  if (n < 2) return false;
  if (!Number.isInteger(de) || !Number.isInteger(para)) return false;
  if (de < 0 || de >= n) return false;
  const destino = Math.min(Math.max(para, 0), n - 1);
  return de !== destino;
}

/**
 * REORDENACAO POR TECLADO — acessibilidade da fila.
 *
 * ===========================================================================
 * POR QUE ISTO EXISTE
 * ===========================================================================
 * O arrastar resolve o mouse e nada mais. Quem usa teclado — por preferencia,
 * por lesao, ou porque um leitor de tela nao emite eventos de arrastar — nao
 * tinha como reordenar a fila. E arrastar com leitor de tela simplesmente nao
 * funciona: o `dragstart` nao existe nesse contexto.
 *
 * ===========================================================================
 * OS DOIS SENTIDOS, e por que nao sao "cima/baixo"
 * ===========================================================================
 * O arrastar usa "soltar ANTES de X". Para o teclado, o modelo que as pessoas
 * conhecem e "mover para cima / mover para baixo" — mas implementar isso como
 * `indice +- 1` seria errado num caso: quando o item esta sendo movido, a
 * posicao visual das outras linhas muda.
 *
 * O que o usuario quer ao apertar "seta para cima" e: **a faixa sobe uma
 * posicao na tela**. Se ela esta no indice 3, vai para o 2. Isso e o que
 * `moverNaFila(lista, 3, 2)` faz, e o modulo ja cuida do ajuste de indice.
 *
 * Devolve o mesmo formato de `moverNaFila`, mais `destino` — a posicao final,
 * que o chamador usa para mover o foco do teclado junto com a faixa. Sem isso
 * o foco ficaria na posicao antiga e o usuario apertaria a seta duas vezes
 * para o mesmo lugar.
 */
export function moverComTeclado(lista, indice, direcao, seletor = (item) => item?.id) {
  const origem = Array.isArray(lista) ? lista : [];
  const n = origem.length;
  const passo = direcao === 'cima' || direcao === -1 ? -1 : direcao === 'baixo' || direcao === 1 ? 1 : 0;
  if (!passo) return { lista: origem.slice(), mudou: false, de: indice, para: indice, destino: indice };
  if (!Number.isInteger(indice) || indice < 0 || indice >= n) {
    return { lista: origem.slice(), mudou: false, de: indice, para: indice, destino: indice };
  }
  const para = indice + passo;
  // Borda: nao ha para onde ir. Devolve sem mudar — quem chama usa `mudou`
  // para decidir se avisa; o foco nao deve se mover.
  if (para < 0 || para >= n) {
    return { lista: origem.slice(), mudou: false, de: indice, para, destino: indice };
  }
  const chave = seletor(origem[indice]);
  const r = moverNaFila(origem, indice, para);
  const destino = r.lista.findIndex((item) => seletor(item) === chave);
  return { ...r, destino: destino < 0 ? para : destino };
}

// ===========================================================================
// TROCA, ORDENACAO E ESCOPO — tres capacidades que o Jockie expoe e o
// Roquetify nao tinha (medido em 20/10/2026, commands.json 135.194 B)
// ===========================================================================
//
// O que o Jockie declara, e o que faltava aqui:
//
//   `swap <track 1> <track 2>`      troca duas faixas de posicao
//   `sort <tipo> <start over>`      ordena por title / author / length
//   `order`                         added first / added last
//   `<start over>` e `--upcoming`   o ESCOPO da mudanca
//
// Os tres sao matematica pura sobre a lista, como o resto deste modulo. Nada
// aqui toca `queueTracks`, `localStorage` ou `audio.src` — isso e do `app.js`.
//
// ---------------------------------------------------------------------------
// POR QUE O ESCOPO E O MAIS IMPORTANTE DOS TRES
// ---------------------------------------------------------------------------
// O Jockie repete a mesma frase em quase todo comando de fila:
//
//   "the queue will start over by the default, if you want it to continue
//    from the current song you can specify it in the argument"
//
// Traduzido: **a mudanca atinge a fila inteira, ou so o que ainda vai tocar.**
//
// O Roquetify nao tinha essa distincao — reordenar afetava tudo, inclusive o
// que ja tocou. Isso importa porque a fila dele guarda o HISTORICO: ha um
// `queue` (tudo) e um `upcoming` (o que falta). Mudar a ordem sem escolher o
// escopo reescreve o passado junto com o futuro.

/** Os escopos que uma mudanca de fila pode ter. */
export const ESCOPO_FILA = Object.freeze({
  /** A fila inteira, incluindo o que ja foi tocado. */
  TODA: 'toda',
  /** So o que ainda vai tocar, a partir da posicao atual. */
  PROXIMAS: 'proximas',
});

/**
 * Corta a lista em duas: o que ja tocou/o que esta tocando, e o que vem depois.
 *
 * `indiceAtual` e a posicao da faixa tocando AGORA. Ela pertence ao "antes" —
 * reordenar o que ja tocou nao deve mexer na faixa em reproducao.
 *
 * Quando `indiceAtual` e invalido (fila vazia, -1, fora do intervalo), tudo e
 * tratado como "proximas" e a funcao diz isso em `temAtual: false`. Supor uma
 * faixa atual que nao existe seria pior que assumir que nao ha.
 */
export function dividirPorEscopo(lista, indiceAtual) {
  const origem = Array.isArray(lista) ? lista : [];
  const valido = Number.isInteger(indiceAtual) && indiceAtual >= 0 && indiceAtual < origem.length;
  if (!valido) {
    return { antes: [], proximas: origem.slice(), temAtual: false, indiceAtual: -1 };
  }
  // `slice(0, i + 1)` inclui a faixa atual no "antes": ela e passado imediato.
  return {
    antes: origem.slice(0, indiceAtual + 1),
    proximas: origem.slice(indiceAtual + 1),
    temAtual: true,
    indiceAtual,
  };
}

/**
 * Aplica uma transformacao PURA respeitando o escopo.
 *
 * `transformar` recebe a lista do escopo escolhido e devolve a nova lista.
 * Se ela devolver algo de tamanho diferente, a operacao e RECUSADA — trocar ou
 * ordenar nunca muda a quantidade de faixas, e aceitar isso em silencio
 * esconderia um defeito de quem chamou.
 */
export function aplicarComEscopo(lista, indiceAtual, escopo, transformar) {
  const origem = Array.isArray(lista) ? lista : [];
  const alvo = escopo === ESCOPO_FILA.PROXIMAS ? ESCOPO_FILA.PROXIMAS : ESCOPO_FILA.TODA;

  if (alvo === ESCOPO_FILA.TODA) {
    const nova = transformar(origem.slice());
    if (!Array.isArray(nova) || nova.length !== origem.length) {
      return { lista: origem.slice(), mudou: false, escopo: alvo, motivo: 'tamanho-mudou' };
    }
    return { lista: nova, mudou: true, escopo: alvo, motivo: '' };
  }

  const { antes, proximas, temAtual } = dividirPorEscopo(origem, indiceAtual);
  const novaProximas = transformar(proximas.slice());
  if (!Array.isArray(novaProximas) || novaProximas.length !== proximas.length) {
    return { lista: origem.slice(), mudou: false, escopo: alvo, motivo: 'tamanho-mudou' };
  }
  return {
    lista: [...antes, ...novaProximas],
    mudou: true,
    escopo: alvo,
    motivo: temAtual ? '' : 'sem-faixa-atual',
  };
}

/**
 * Troca DUAS faixas de posicao — o `swap` do Jockie.
 *
 * O que ele acrescenta sobre `mover`: trocar A e B de uma vez e uma operacao
 * que `mover` nao expressa sem duas chamadas, e duas chamadas tem um estado
 * intermediario visivel na tela.
 */
export function trocarNaFila(lista, indiceA, indiceB) {
  const origem = Array.isArray(lista) ? lista : [];
  const n = origem.length;

  if (!Number.isInteger(indiceA) || !Number.isInteger(indiceB)) {
    return { lista: origem.slice(), mudou: false, a: indiceA, b: indiceB, motivo: 'indice-invalido' };
  }
  if (indiceA < 0 || indiceA >= n || indiceB < 0 || indiceB >= n) {
    return { lista: origem.slice(), mudou: false, a: indiceA, b: indiceB, motivo: 'fora-do-intervalo' };
  }
  if (indiceA === indiceB) {
    return { lista: origem.slice(), mudou: false, a: indiceA, b: indiceB, motivo: 'mesma-posicao' };
  }

  const copia = origem.slice();
  [copia[indiceA], copia[indiceB]] = [copia[indiceB], copia[indiceA]];
  return { lista: copia, mudou: true, a: indiceA, b: indiceB, motivo: '' };
}

/** Os criterios que o Jockie declara para `sort`, na ordem que ele declara. */
export const CRITERIOS_ORDENACAO = Object.freeze(['title', 'author', 'length']);

/**
 * Le um valor comparavel de um item da fila, para o criterio pedido.
 *
 * Os nomes dos campos sao os que o Roquetify ja usa na fila (`name`, `creator`)
 * e na duracao do contrato de playback. Devolver `null` para ausente e
 * deliberado: quem ordena precisa saber a diferenca entre "sem duracao" e
 * "duracao zero", e tratar as duas como 0 jogaria faixa desconhecida para o
 * topo da lista ascendente.
 */
function valorDoCriterio(item, criterio) {
  if (!item) return null;
  if (criterio === 'title') return typeof item.name === 'string' ? item.name : null;
  if (criterio === 'author') return typeof item.creator === 'string' ? item.creator : null;
  if (criterio === 'length') {
    const d = Number(item.durationSeconds ?? item.duration ?? item.duracao ?? NaN);
    return Number.isFinite(d) && d > 0 ? d : null;
  }
  return null;
}

/**
 * Ordena a fila por criterio — o `sort <tipo>` do Jockie.
 *
 * ---------------------------------------------------------------------------
 * O QUE ESTA FUNCAO NAO FAZ: embaralhar
 * ---------------------------------------------------------------------------
 * O Jockie tem `--shuffle` e o Roquetify ja tem embaralhar na reprodução. Aqui
 * so ha ordenacao por criterio, que e DETERMINISTICA — e por isso testavel.
 *
 * ---------------------------------------------------------------------------
 * A REGRA DOS DESCONHECIDOS
 * ---------------------------------------------------------------------------
 * Item sem o campo pedido vai para o FIM, em qualquer direcao. Empurrar
 * desconhecido para o topo faria "ordenar por duracao" comecar por faixas de
 * tamanho ignorado, que e o oposto do que o usuario pediu.
 *
 * `reverse` inverte SO a parte conhecida; os desconhecidos continuam no fim.
 */
export function ordenarFila(lista, criterio, { reverse = false, seletor = (item) => item?.id } = {}) {
  const origem = Array.isArray(lista) ? lista : [];
  if (!CRITERIOS_ORDENACAO.includes(criterio)) {
    return { lista: origem.slice(), mudou: false, criterio, motivo: 'criterio-desconhecido' };
  }

  // Indice de desempate: dentro do mesmo valor, a ordem original e preservada.
  // Sem isto, ordenar por autor deixaria as faixas do mesmo autor em ordem
  // arbitraria, e reordenar duas vezes daria resultados diferentes.
  const comIndice = origem.map((item, i) => ({
    item,
    i,
    valor: valorDoCriterio(item, criterio),
  }));

  const conhecidos = comIndice.filter((x) => x.valor !== null);
  const desconhecidos = comIndice.filter((x) => x.valor === null);

  conhecidos.sort((a, b) => {
    let cmp;
    if (typeof a.valor === 'number' && typeof b.valor === 'number') {
      cmp = a.valor - b.valor;
    } else {
      // `localeCompare` com base sensitiva: "A" e "a" ficam juntos, como o
      // usuario de uma lista de musicas espera.
      cmp = String(a.valor).localeCompare(String(b.valor), 'pt-BR', { sensitivity: 'base', numeric: true });
    }
    if (cmp === 0) cmp = a.i - b.i;
    return reverse ? -cmp : cmp;
  });

  const nova = [...conhecidos, ...desconhecidos].map((x) => x.item);
  const mudou = nova.some((item, i) => seletor(item) !== seletor(origem[i]));
  return {
    lista: nova,
    mudou,
    criterio,
    motivo: '',
    desconhecidos: desconhecidos.length,
  };
}

/**
 * Ordena por ordem de ENTRADA — o `order added first` / `added last` do Jockie.
 *
 * Nao precisa do campo `addedAt`: a posicao na lista JA e a ordem de entrada
 * enquanto ninguem reordenou. O que esta funcao faz e devolver a lista a essa
 * ordem quando ela foi embaralhada ou reordenada, usando uma lista de chaves
 * guardada antes.
 *
 * `ordemOriginal` e a lista de chaves na ordem de entrada. Item que nao estiver
 * nela vai para o fim, preservando a ordem relativa entre eles.
 */
export function restaurarOrdemDeEntrada(lista, ordemOriginal, { seletor = (item) => item?.id } = {}) {
  const origem = Array.isArray(lista) ? lista : [];
  const chaves = Array.isArray(ordemOriginal) ? ordemOriginal : [];
  if (!chaves.length) {
    return { lista: origem.slice(), mudou: false, motivo: 'sem-ordem-original' };
  }

  const posicao = new Map(chaves.map((k, i) => [k, i]));
  const fora = chaves.length;
  const comIndice = origem.map((item, i) => {
    const k = seletor(item);
    return { item, i, pos: posicao.has(k) ? posicao.get(k) : fora };
  });

  comIndice.sort((a, b) => (a.pos === b.pos ? a.i - b.i : a.pos - b.pos));
  const nova = comIndice.map((x) => x.item);
  const mudou = nova.some((item, i) => seletor(item) !== seletor(origem[i]));
  return { lista: nova, mudou, motivo: '' };
}

