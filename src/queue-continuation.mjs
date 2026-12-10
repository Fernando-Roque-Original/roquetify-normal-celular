const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019\u00b4`]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Uma continuação do mesmo artista, limitada e cancelável — não um modelo de
 * recomendação opaco.
 *
 * ---------------------------------------------------------------------------
 * PREPARAR SEPARADO DE APLICAR (adicionado 2026-10-20)
 * ---------------------------------------------------------------------------
 * Antes existia apenas `start(seed)`, que BUSCAVA e já APLICAVA (tocava). Quem
 * chamava só descobria o resultado depois que a rede respondesse — e o único
 * momento em que alguém chamava era quando a faixa atual JÁ tinha terminado.
 *
 * Custo medido: a próxima faixa só começava a ser procurada no instante em que
 * a anterior acabava, com `timeoutMs = 10000`. O usuário via
 * "Procurando outra faixa deste artista…" e o silêncio. Era essa a demora que
 * variava conforme a fonte.
 *
 * Agora existem duas fases:
 *   `prepare(item)`  — resolve a rede e guarda o resultado. NÃO toca nada.
 *   `consume(item)`  — se houver resultado PRONTO, aplica e devolve true.
 *   `start(item)`    — prepare + consume acoplados (compatibilidade).
 *
 * Quem chama pode disparar `prepare` quando faltarem alguns segundos para o
 * fim (ver `talvezPrepararProxima` em app.js) e no `ended` apenas `consume`.
 */
export function createQueueContinuation({ search, fetchSameArtist = null, apply, status = () => {}, timeoutMs = 10000 }) {
  let active = null;
  /** Resultado já resolvido e pronto para tocar, guardado por id do seed. */
  let pronto = null;

  function cancel() {
    active?.controller.abort();
    active = null;
    pronto = null;
  }

  /**
   * Resolve a próxima faixa SEM tocar. Devolve o item ou null.
   * Idempotente por seed: chamar duas vezes para a mesma faixa reaproveita a
   * requisição em andamento em vez de disparar outra busca.
   */
  function prepare(seed, excluded = []) {
    if (!seed?.id || !normalize(seed.creator)) return Promise.resolve(null);
    if (pronto?.seedId === seed.id) return Promise.resolve(pronto.item);
    if (active?.id === seed.id) return active.promise;

    cancel();
    const request = { id: seed.id, controller: new AbortController() };
    active = request;
    const signal = request.controller.signal;
    const timer = setTimeout(() => request.controller.abort(), timeoutMs);
    const blocked = new Set([seed.id, ...excluded.map((item) => item.id)]);

    request.promise = (async () => {
      try {
        const isEligible = (cand, requireExactCreator) => {
          if (!cand?.streamUrl || blocked.has(cand.id) || cand.unavailable || cand.isLive) return false;
          if (cand.type && cand.type !== 'tracks') return false;
          if (['preview', 'partial', 'live'].includes(cand.playbackScope)) return false;
          if (Number(cand.previewSeconds) > 0 || Number(cand.truncatedAt) > 0) return false;
          if (!requireExactCreator) return true;
          return normalize(cand.creator) === normalize(seed.creator);
        };

        let item = null;
        if (typeof fetchSameArtist === 'function') {
          try {
            const sameRes = await fetchSameArtist(seed, signal);
            if (signal.aborted) return null;
            item = sameRes?.items?.find((cand) => isEligible(cand, false)) ?? null;
          } catch {
            item = null;
          }
        }
        if (!item && !signal.aborted) {
          const result = await search(seed.creator, { category: 'tracks', limit: 20 }, signal);
          if (signal.aborted) return null;
          item = result?.items?.find((cand) => isEligible(cand, true)) ?? null;
        }
        // Só guarda se ainda for a requisição vigente — uma troca de faixa
        // no meio do caminho não pode entregar a continuação da faixa antiga.
        if (active === request && item) pronto = { seedId: seed.id, item };
        return item ?? null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        if (active === request) active = null;
      }
    })();
    return request.promise;
  }

  /**
   * Aplica o resultado já preparado. NÃO espera rede.
   * Devolve true se tocou algo.
   */
  async function consume(seed) {
    if (!pronto || pronto.seedId !== seed?.id) return false;
    const item = pronto.item;
    pronto = null;
    await apply(item);
    return true;
  }

  /** Há uma próxima faixa já resolvida para este seed? */
  function isReady(seed) {
    return Boolean(pronto && pronto.seedId === seed?.id);
  }

  /** Compatibilidade: prepara e consome na mesma chamada. */
  async function start(seed, excluded = []) {
    if (!seed?.id || !normalize(seed.creator)) return false;
    status('Procurando outra faixa deste artista…');
    const item = await prepare(seed, excluded);
    if (!item) {
      status(active ? 'Continuação indisponível neste momento.' : 'Fim da fila. Nenhuma nova faixa deste artista foi encontrada.');
      return false;
    }
    if (!isReady(seed)) return false;
    return consume(seed);
  }

  return { start, prepare, consume, isReady, cancel };
}
