/**
 * language: JavaScript (ESM) — as relacionadas que vao para a fila
 * file: src/relacionadas.mjs
 *
 * ===========================================================================
 * O PEDIDO DO OPERADOR
 * ===========================================================================
 * » ***«se a opção estiver desligada então isso automaticamente faz com que
 * músicas similares à que está sendo escutada atualmente apareçam na fila»***
 *
 * » ***«similares = músicas do mesmo género musical»***
 *
 * PROBLEMA: O APP NAO GUARDA GENERO
 * =================================
 * *MEDIDO:* *0 de 145 faixas tem campo de género; as `tags` sao o **album**;
 * e o `search` nao devolve género nenhum.*
 *
 * *Logo «mesmo género» nao e' calculavel com o que existe.*
 *
 * A PECA QUE EXISTE, e que ninguem chamava
 * ========================================
 * *`/api/music-related?artist=<nome>&limit=12` — *o `deezerArtistRadio`:*
 * ***top do artista + top dos 3 relacionados, deduplicado*** *(server.mjs:947-963).*
 *
 * *Ate' 25/10 **ninguem a chamava**; hoje so' a seccao «Mix de X» da home a usa.
 * *E ela **responde 200 com 12 itens** (medido).*
 *
 * ***E' o mais proximo do «autoplay do Spotify» que os dados permitem — *e nao
 * precisou de ser construido.***
 *
 * O QUE ESTE MODULO FAZ, E SO' ISSO
 * =================================
 * *Recebe **o que a rota devolveu** e **o que ja' esta' na fila e no historico**,
 * e decide o que acrescentar.*
 *
 * ***Nao toca em rede, nem no DOM, nem na fila.*** *E' a parte que se pode testar
 * sem browser — *e por isso e' a que se escreveu **primeiro**.*
 *
 * A LICAO DO `queue-continuation`
 * ===============================
 * *Ele falha **em silencio**: o `prepare` devolve `null` e ninguem sabe porquê.
 * ***Aqui o motivo e' sempre dito*** *(`MOTIVOS`), *para o chamador poder
 * mostrar alguma coisa em vez de um ecra parado.*
 */

/**
 * *Porque nao se acrescentou nada — ou que se acrescentou tudo bem.*
 *
 * *Sao valores estaveis: o chamador compara-os, e o teste exige que sejam
 * distintos e legiveis.*
 */
export const MOTIVOS = Object.freeze({
  ok: 'acrescentadas',
  soConhecidas: 'so\' conhecidas — a fila repete o que ja se ouviu',
  semItens: 'a rota nao devolveu nada',
  nadaElegivel: 'nada elegivel (previas, parciais, ao vivo ou indisponiveis)',
  jaEstavam: 'ja estavam na fila',
});

/**
 * *O limite por omissao.*
 *
 * ***12 -> 50, e a razao esta' medida.*** *Com `limit=12`, a
 * `/api/music-related` devolveu **12 itens — e os 12 ja' estavam no historico**:
 * *o filtro recusava-os todos e a fila ficava vazia.*
 *
 * *Com `limit=50`:* ***«Djonga» 38 itens · 10 novos**, **«BK'» 39 itens · 21
 * novos**.* *O servidor esgota em 38-39, logo pedir 100 e' o mesmo que 50.*
 */
const LIMITE_POR_OMISSAO = 50;

/**
 * *Esta faixa pode ir para a fila?*
 *
 * ***As mesmas recusas do `queue-continuation`*** *— *e por uma razao medida:* *o
 * cofre diz que «uma faixa que nao seja completa **nao e' usada para tocar**».*
 *
 * *Duas regras que o teste fixa:*
 *   - sem `streamUrl` ou sem `name`, nao da' para tocar nem para mostrar;
 *   - previa, parcial, ao vivo, truncada e indisponivel ficam de fora.
 */
function elegivel(item) {
  if (!item || typeof item !== 'object') return false;
  if (!String(item.id ?? '').trim()) return false;
  if (!String(item.name ?? '').trim()) return false;
  if (!String(item.streamUrl ?? '').trim()) return false;
  if (item.unavailable) return false;
  if (item.isLive) return false;
  if (item.type && item.type !== 'tracks') return false;
  if (['preview', 'partial', 'live'].includes(item.playbackScope)) return false;
  if (Number(item.previewSeconds) > 0) return false;
  if (Number(item.truncatedAt) > 0) return false;
  return true;
}

/** *Os ids de uma lista de faixas, sem rebentar com nulos.* */
function idsDe(lista) {
  if (!Array.isArray(lista)) return new Set();
  const s = new Set();
  for (const x of lista) {
    const id = String(x?.id ?? '').trim();
    if (id) s.add(id);
  }
  return s;
}

/**
 * ***O que acrescentar a' fila, e porque.***
 *
 * @param {object} entrada
 * @param {Array}  entrada.itens      *o `dados.items` da `/api/music-related`*
 * @param {Array}  entrada.fila       *o que ja' esta' na fila (`queueTracks`)*
 * @param {Array}  entrada.historico  *o que ja' se ouviu (`readPlaybackHistory()`)*
 * @param {number} [entrada.limite]   *quantas no maximo (por omissao 50)*
 * @returns {{ acrescentar: Array, motivo: string }}
 *
 * ***A ordem do servidor e' respeitada.*** *O `deezerArtistRadio` poe o mesmo
 * artista a' frente **de proposito**; reordenar seria eu a decidir melhor do que
 * a fonte, sem medir.*
 *
 * ---------------------------------------------------------------------------
 * AS NOVAS PRIMEIRO, E AS CONHECIDAS DEPOIS (2026-10-28)
 * ---------------------------------------------------------------------------
 * *MEDIDO:* *a rota devolve o **top do artista** — *e com `limit=12` os 12 itens
 * eram **todos** do historico.* ***Recusar tudo deixava a fila vazia.***
 *
 * *Depois de pedir 50, ainda pode acontecer:* *o operador ouviu tudo o que o
 * artista tem.* *E nesse caso **repetir e' melhor do que parar** — *e' o que o
 * Spotify faz quando a rádio esgota.*
 *
 * ***A fila enche-se, e nao se enche de repetidas:***
 *   1. as **novas** (fora da fila e do historico) vao a' frente;
 *   2. as **conhecidas** (fora da fila) vao depois, ate' ao limite.
 *
 * ***O que esta' NA FILA nunca entra, nem como rede*** *— *senao a fila encheria
 * de duplicados a cada volta.*
 */
export function escolherRelacionadas({ itens, fila, historico, limite } = {}) {
  const lista = Array.isArray(itens) ? itens : [];
  const quantos = Number.isFinite(Number(limite)) && Number(limite) > 0
    ? Math.floor(Number(limite))
    : LIMITE_POR_OMISSAO;

  if (!lista.length) return { acrescentar: [], motivo: MOTIVOS.semItens };

  const jaNaFila = idsDe(fila);
  const jaOuvidas = idsDe(historico);

  // *1. o que serve para tocar*
  const validos = lista.filter(elegivel);
  if (!validos.length) return { acrescentar: [], motivo: MOTIVOS.nadaElegivel };

  // *2. o que nao esta' na fila (estas nunca entram, nem como rede)*
  const foraDaFila = validos.filter((x) => !jaNaFila.has(String(x.id)));
  if (!foraDaFila.length) return { acrescentar: [], motivo: MOTIVOS.jaEstavam };

  // *3. as novas primeiro, e depois as conhecidas*
  const novas = foraDaFila.filter((x) => !jaOuvidas.has(String(x.id)));
  const conhecidas = foraDaFila.filter((x) => jaOuvidas.has(String(x.id)));
  const juntas = [...novas, ...conhecidas].slice(0, quantos);

  // *4. o motivo diz a verdade:* *so' conhecidas, ou com novas a' frente*
  return {
    acrescentar: juntas,
    motivo: novas.length ? MOTIVOS.ok : MOTIVOS.soConhecidas,
  };
}
