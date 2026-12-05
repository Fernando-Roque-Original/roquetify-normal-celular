// INSERIR na fila — em vez de "so adicionar ao fim".
//
// ===========================================================================
// DE ONDE VEIO ESTE MODULO
// ===========================================================================
// O operador pediu para analisar o **Jockie Music Bot**: *"ao por a playlist ele
// automaticamente comeca a tocar todas as musicas"*. A analise (por agente,
// com medicao sobre os 90 comandos publicados) achou o que interessa:
//
// **`--insert` ("right after the current song") e `--now` ("play right now")
// aparecem como o MESMO PAR em SEIS comandos diferentes** — `play`,
// `playlist search`, `collection load`, `search`, `insert`, `playsingle`,
// `playselect`.
//
// **Sao contrato central da fila, nao um detalhe de um comando.** Uma fila que
// so sabe "adicionar ao fim" obriga o usuario a reordenar depois — e o proprio
// Roquetify ja tem `moverNaFila` justamente para consertar isso a mao.
//
// MEDIDO em 20/10/2026: `src/fila-reordenavel.mjs` tinha apenas MOVIMENTACAO —
// `moverNaFila`, `moverIdNaFila`, `moverAntesDe`, `podeMover`, `moverComTeclado`.
// **Nenhuma operacao de insercao posicionada existia.**
//
// ===========================================================================
// ESTE MODULO NAO TRUNCA — e o alerta do Jockie
// ===========================================================================
// O Jockie oferece `play --start` e `--end` (*"make the track start/end at the
// specified time"*), ou seja: **ele trunca por comando**.
//
// **Isso conflita com o ADR-003 por construcao.** Este modulo mexe em POSICAO
// na fila — nunca em duracao, nunca em offset, nunca em inicio ou fim de faixa.
// Nao ha caminho por onde um truncamento entre por aqui.
//
// ===========================================================================
// A CONVENCAO DO PROJETO: lista NOVA, nunca mutacao
// ===========================================================================
// `moverNaFila` devolve `{ lista, mudou, de, para }` e **sempre** devolve uma
// copia — *"assim quem chama nao corre o risco de mutar o estado por engano"*
// (`fila-reordenavel.mjs:65-67`). Este modulo segue a mesma regra.

/** Onde inserir. Um vocabulario fechado evita string solta virando posicao. */
export const POSICOES = Object.freeze({
  INICIO: 'inicio',
  // Logo DEPOIS da faixa que esta tocando — o `--insert` do Jockie.
  A_SEGUIR: 'a-seguir',
  FIM: 'fim',
});

/**
 * Insere um item na fila, numa posicao escolhida.
 *
 * Devolve `{ lista, mudou, posicao, indice }` — o mesmo formato de
 * `moverNaFila`, para quem chama tratar os dois do mesmo jeito.
 *
 * **Nunca lanca.** Uma posicao invalida cai no fim, que e o comportamento
 * seguro: o item entra na fila, e o pior caso e ele tocar mais tarde do que o
 * usuario queria — em vez de sumir.
 */
export function inserirNaFila(lista, item, { posicao = POSICOES.FIM, indiceAtual = 0 } = {}) {
  const origem = Array.isArray(lista) ? lista : [];
  if (item === undefined || item === null) {
    return { lista: origem.slice(), mudou: false, posicao, indice: -1 };
  }

  let destino;
  if (posicao === POSICOES.INICIO) {
    destino = 0;
  } else if (posicao === POSICOES.A_SEGUIR) {
    // DEPOIS da faixa atual. `indiceAtual` e a posicao de quem esta tocando.
    // O `+1` e o que faz "a seguir" significar a seguir — sem ele, o item
    // entraria NO LUGAR da faixa que esta tocando.
    //
    // O clamp existe porque `indiceAtual` pode ser -1 (nada tocando) ou estar
    // fora do intervalo (fila mudou entre a leitura e a insercao).
    const base = Number.isInteger(indiceAtual) && indiceAtual >= 0 ? indiceAtual : -1;
    destino = Math.min(base + 1, origem.length);
  } else {
    // `FIM` e qualquer valor desconhecido. Ver o comentario do topo: o pior
    // caso tem de ser "toca mais tarde", nunca "nao entra".
    destino = origem.length;
  }

  const lista_nova = origem.slice();
  lista_nova.splice(destino, 0, item);
  return { lista: lista_nova, mudou: true, posicao, indice: destino };
}

/**
 * Insere VARIOS itens mantendo a ordem entre eles.
 *
 * MOTIVO: importar uma playlist e o caso que o operador descreveu — *"ao por a
 * playlist ele automaticamente comeca a tocar todas"*. Inserir um a um com
 * `inserirNaFila` **inverteria a ordem** quando a posicao fosse `A_SEGUIR`: o
 * segundo item entraria antes do primeiro, porque o indice atual nao muda.
 *
 * Esta funcao insere o bloco inteiro de uma vez, na ordem recebida.
 */
export function inserirVariosNaFila(lista, itens, { posicao = POSICOES.FIM, indiceAtual = 0 } = {}) {
  const origem = Array.isArray(lista) ? lista : [];
  const bloco = Array.isArray(itens) ? itens.filter((i) => i !== undefined && i !== null) : [];
  if (bloco.length === 0) {
    return { lista: origem.slice(), mudou: false, posicao, indice: -1, inseridos: 0 };
  }

  let destino;
  if (posicao === POSICOES.INICIO) {
    destino = 0;
  } else if (posicao === POSICOES.A_SEGUIR) {
    const base = Number.isInteger(indiceAtual) && indiceAtual >= 0 ? indiceAtual : -1;
    destino = Math.min(base + 1, origem.length);
  } else {
    destino = origem.length;
  }

  const lista_nova = origem.slice();
  // `splice(destino, 0, ...bloco)` preserva a ordem do bloco — e e por isso que
  // o espalhamento importa. Inserir um a um NAO preservaria.
  lista_nova.splice(destino, 0, ...bloco);
  return { lista: lista_nova, mudou: true, posicao, indice: destino, inseridos: bloco.length };
}

/**
 * A operacao que o Jockie chama de `--now`: **tocar agora**, sem perder a atual.
 *
 * Devolve o item e a fila recomposta. A faixa que esta tocando **volta para
 * logo depois da nova** — ela nao e descartada.
 *
 * **Isto e o que separa "tocar agora" de "pular para".** Pular descarta a atual
 * (ela ja tocou o que tinha de tocar, e o usuario escolheu sair). Tocar agora
 * **preserva** — e a diferenca importa para quem esta no meio de uma musica.
 */
export function tocarAgora(lista, item, { indiceAtual = 0 } = {}) {
  const origem = Array.isArray(lista) ? lista : [];
  if (item === undefined || item === null) {
    return { lista: origem.slice(), mudou: false, item: null, indice: -1 };
  }

  const i = Number.isInteger(indiceAtual) && indiceAtual >= 0 && indiceAtual < origem.length
    ? indiceAtual
    : -1;

  const lista_nova = origem.slice();
  const atual = i >= 0 ? origem[i] : null;
  const resto = lista_nova.filter((_, k) => k !== i);

  // O item novo entra no INICIO do que ainda vai tocar; a atual entra logo
  // depois dele. Assim `advance()` pega a nova, e a atual fica guardada.
  const recomposta = atual ? [item, atual, ...resto] : [item, ...resto];
  return { lista: recomposta, mudou: true, item, indice: 0 };
}

/** A faixa que vai tocar depois da atual, sem tirar nada da fila. */
export function aSeguir(lista, { indiceAtual = 0 } = {}) {
  const origem = Array.isArray(lista) ? lista : [];
  const i = Number.isInteger(indiceAtual) && indiceAtual >= 0 ? indiceAtual : -1;
  return origem[i + 1] ?? null;
}
