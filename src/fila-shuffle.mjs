// language: JavaScript, file: fila-shuffle.mjs
//
// Embaralhamento Fisher-Yates imparcial para a fila de reproducao, com
// snapshot imutavel da ordem original, preservacao da faixa atual no topo e
// sincronizacao incremental de adicoes/remocoes durante o modo shuffle.

function normalizarParteChave(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Retorna uma chave textual estavel identificando uma faixa na fila.
 * Prefere `track.id`; na ausencia, usa `title|artist` (ou `name|creator`)
 * normalizado e, em ultimo caso, `track.videoId`.
 */
export function chaveItemFila(track) {
  if (!track || typeof track !== "object") return "";

  const entryId =
    typeof track.entryId === "string" && track.entryId.trim()
      ? track.entryId.trim()
      : "";

  if (track.id !== undefined && track.id !== null) {
    const id = String(track.id).trim();
    if (id) return entryId ? `${id}\0${entryId}` : id;
  }

  const titulo = normalizarParteChave(track.title ?? track.name ?? "");
  const artista = normalizarParteChave(
    track.artist ??
      track.creator ??
      (Array.isArray(track.artistNames) ? track.artistNames.join(", ") : "")
  );

  if (titulo || artista) {
    const base = `${titulo}|${artista}`;
    return entryId ? `${base}\0${entryId}` : base;
  }

  if (track.videoId !== undefined && track.videoId !== null) {
    const vid = String(track.videoId).trim();
    if (vid) return entryId ? `${vid}\0${entryId}` : vid;
  }

  return entryId;
}

function embaralharFisherYates(lista, rng) {
  const copia = lista.slice();
  const gerador = typeof rng === "function" ? rng : Math.random;

  for (let i = copia.length - 1; i > 0; i--) {
    const bruto = Number(gerador());
    const fracao = Number.isFinite(bruto)
      ? Math.min(0.9999999999999999, Math.max(0, bruto))
      : 0;
    const j = Math.floor(fracao * (i + 1));
    const tmp = copia[i];
    copia[i] = copia[j];
    copia[j] = tmp;
  }

  return copia;
}

/**
 * Embaralha `fila` com Fisher-Yates imparcial preservando a faixa em
 * `indiceAtual` na posicao 0 (quando valido) e devolvendo o snapshot imutavel
 * `filaOriginal` para restauracao posterior.
 */
export function embaralharFilaPreservandoAtual(fila, indiceAtual, rng = Math.random) {
  const filaOriginal = Array.isArray(fila) ? fila.slice() : [];
  const len = filaOriginal.length;
  const idxValido = Number.isInteger(indiceAtual) && indiceAtual >= 0 && indiceAtual < len;

  if (len <= 1) {
    return {
      filaOriginal,
      filaEmbaralhada: filaOriginal.slice(),
      novoIndice: idxValido ? indiceAtual : -1,
    };
  }

  if (idxValido) {
    const atual = filaOriginal[indiceAtual];
    const restantes = [
      ...filaOriginal.slice(0, indiceAtual),
      ...filaOriginal.slice(indiceAtual + 1),
    ];
    const restantesEmbaralhadas = embaralharFisherYates(restantes, rng);
    return {
      filaOriginal,
      filaEmbaralhada: [atual, ...restantesEmbaralhadas],
      novoIndice: 0,
    };
  }

  return {
    filaOriginal,
    filaEmbaralhada: embaralharFisherYates(filaOriginal, rng),
    novoIndice: -1,
  };
}

/**
 * Restaura uma copia da `filaOriginal` e localiza o indice de `faixaAtual`
 * comparando por referencia primeiro e depois por `chaveItemFila`.
 */
export function desembaralharFila(filaOriginal, faixaAtual) {
  const fila = Array.isArray(filaOriginal) ? filaOriginal.slice() : [];
  if (!faixaAtual || fila.length === 0) {
    return { fila, novoIndice: -1 };
  }

  const idxRef = fila.indexOf(faixaAtual);
  if (idxRef !== -1) {
    return { fila, novoIndice: idxRef };
  }

  const chaveAlvo = chaveItemFila(faixaAtual);
  if (!chaveAlvo) {
    return { fila, novoIndice: -1 };
  }

  const idxChave = fila.findIndex((item) => chaveItemFila(item) === chaveAlvo);
  return { fila, novoIndice: idxChave };
}

/**
 * Mantem o snapshot `filaOriginal` sincronizado quando uma faixa e adicionada
 * enquanto o shuffle esta ativo. Evita duplicatas por referencia ou chave.
 */
export function sincronizarAdicaoNoShuffle(
  filaOriginal,
  faixa,
  posicao = "fim",
  indiceReferencia = -1
) {
  const copia = Array.isArray(filaOriginal) ? filaOriginal.slice() : [];
  if (!faixa || typeof faixa !== "object") return copia;

  const chaveNova = chaveItemFila(faixa);
  const jaExiste = copia.some(
    (item) => item === faixa || (chaveNova !== "" && chaveItemFila(item) === chaveNova)
  );
  if (jaExiste) return copia;

  if (typeof posicao === "number" && Number.isFinite(posicao)) {
    const destino = Math.max(0, Math.min(copia.length, Math.trunc(posicao)));
    copia.splice(destino, 0, faixa);
    return copia;
  }

  if (posicao === "proxima") {
    if (
      Number.isInteger(indiceReferencia) &&
      indiceReferencia >= 0 &&
      indiceReferencia < copia.length
    ) {
      copia.splice(indiceReferencia + 1, 0, faixa);
    } else {
      copia.unshift(faixa);
    }
    return copia;
  }

  copia.push(faixa);
  return copia;
}

/**
 * Remove `faixaRemovida` (por referencia ou `chaveItemFila`) do snapshot
 * `filaOriginal`, retornando um novo array imutavel.
 */
export function sincronizarRemocaoNoShuffle(filaOriginal, faixaRemovida) {
  const copia = Array.isArray(filaOriginal) ? filaOriginal.slice() : [];
  if (!faixaRemovida || copia.length === 0) return copia;

  if (typeof faixaRemovida === "string") {
    const alvo = faixaRemovida.trim();
    if (!alvo) return copia;
    const idxStr = copia.findIndex((item) => chaveItemFila(item) === alvo);
    if (idxStr === -1) return copia;
    copia.splice(idxStr, 1);
    return copia;
  }

  const idxRef = copia.indexOf(faixaRemovida);
  if (idxRef !== -1) {
    copia.splice(idxRef, 1);
    return copia;
  }

  const chaveAlvo = chaveItemFila(faixaRemovida);
  if (!chaveAlvo) return copia;

  const idxChave = copia.findIndex((item) => chaveItemFila(item) === chaveAlvo);
  if (idxChave === -1) return copia;

  copia.splice(idxChave, 1);
  return copia;
}
