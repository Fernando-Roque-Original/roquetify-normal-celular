/**
 * A PROVA DO BYTE ÚNICO — uma URL que existe não é uma URL que serve.
 *
 * ===========================================================================
 * POR QUE ISTO EXISTE
 * ===========================================================================
 * **O operador autorizou, e o cofre explica o motivo com uma frase:**
 *
 *     "A stream URL can be handed back and still 403 IMMEDIATELY — that is
 *      what a rejected fingerprint usually looks like, and it is INVISIBLE
 *      UNLESS THE URL IS ACTUALLY FETCHED."
 *
 *      — Analise do Convx, 2026-10-20
 *
 * ***"Uma URL que existe não é uma URL que serve."***
 *
 * **E o app hoje tem DOIS estados:** *resolveu, ou não resolveu.*
 * *Ele não distingue "não resolvi" de "resolvi e a URL está morta".*
 *
 * ---------------------------------------------------------------------------
 * E ISTO NÃO É TEORIA — os dois casos já foram MEDIDOS neste projeto
 * ---------------------------------------------------------------------------
 * **1. O grupo "declara e nega":**
 *
 *     VISIONOS  -> 3.350.747 B entregues = 100%
 *     IOS       -> declara 3.350.747 B e devolve HTTP 403
 *     ANDROID   -> declara 3.350.747 B e devolve HTTP 403
 *
 *     "Declara e nega e o grupo mais perigoso — ele MENTE SOBRE O TAMANHO.
 *      Quem confia em contentLength conclui que a faixa e completa e so
 *      descobre o 403 ao tocar."
 *
 * **2. O cliente que devolve 26 formatos com ZERO url:**
 *
 *     nosso ANDROID 20.10.38   formatos=26  com url=26
 *     Convx MOBILE  21.03.38   formatos=26  com url= 0
 *
 *     "26 formatos, zero com url... **e eu VI isso acontecer: o Convx MOBILE
 *      devolveu OK com 26 formatos — e zero URLs. SE EU TIVESSE CONFIADO NO
 *      STATUS, TERIA DITO 'FUNCIONA'.**"
 *
 * ---------------------------------------------------------------------------
 * O CUSTO, E ELE É O PONTO
 * ---------------------------------------------------------------------------
 * **Uma requisição de UM byte, com `Range: bytes=0-0` e timeout curto.**
 *
 *     "Range-limited to one byte so this costs nothing."
 *
 * **E o valor não está no caminho que funciona — está no dia em que não
 * funcionar:**
 *
 *     MEDIDO em 20/10: 5 videos, 5 URLs, todas HTTP 206 com 1 byte. 5 de 5.
 *     "Nao ha defeito a corrigir hoje. O que falta e a capacidade de DETECTAR
 *      quando aparecer."
 *
 * ---------------------------------------------------------------------------
 * E ELA NÃO BLOQUEIA NADA
 * ---------------------------------------------------------------------------
 * **A checagem é ASSÍNCRONA e NÃO IMPEDE a reprodução.** *Se ela falhar, o
 * `estado` vira `DEAD_URL` e quem chamou decide o que fazer.* **Um app que
 * recusa tocar porque a sonda falhou seria pior que o defeito.**
 */

/** O estado de uma resolução. Os seis do Convx, com os nomes dele. */
export const ESTADOS_DE_STREAM = Object.freeze({
  /** Devolveu URL **e o byte confirmou**. */
  PLAYABLE: "playable",
  /** **Deu URL, e buscar falhou.** *O estado que faltava.* */
  DEAD_URL: "dead-url",
  /** A resposta veio, sem áudio usável. */
  NO_FORMAT: "no-format",
  /** Bot detection, login, idade, região. */
  REFUSED: "refused",
  /** A requisição falhou. */
  ERROR: "error",
  /** Não tentado — precisa de login. */
  SKIPPED: "skipped",
});

/** O timeout da prova. Curto de propósito: ela não pode atrasar a reprodução. */
export const TIMEOUT_DA_PROVA_MS = 4000;

/**
 * A URL serve? **Uma requisição de um byte.**
 *
 * @param {string} url
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, timeoutMs?: number }} [opcoes]
 * @returns {Promise<{ estado: string, resposta: number|null, motivo: string }>}
 */
export async function provarQueAServe(url, opcoes = {}) {
  // ===========================================================================
  // `fetchImpl` PRESENTE E `undefined` NAO E A MESMA COISA QUE AUSENTE
  // ===========================================================================
  // *O `??` do JavaScript cai para o lado direito quando o esquerdo e
  // `undefined` — **e por isso `{ fetchImpl: undefined }` virava o `fetch`
  // global**, e o teste "sem fetch" fazia uma requisicao de rede de verdade
  // para um host inventado.*
  //
  // **MEDIDO:** *o teste falhou com `103 ms` — o tempo de uma requisicao real.*
  // *O veredito foi `ERROR` em vez de `SKIPPED`, e o teste tinha razao.*
  //
  // > *E a mesma familia do `peso 74` inalcancavel e do `sanearPlaylists` que
  // > descarta: **um valor que o codigo preenche sozinho, quando o chamador
  // > quis dizer "nao tem".***
  //
  // **A distincao e `in`: a chave existe, ou nao existe.**
  const explicitamente = Object.hasOwn(opcoes, "fetchImpl");
  const buscar = explicitamente ? opcoes.fetchImpl : globalThis.fetch;
  const timeout = opcoes.timeoutMs ?? TIMEOUT_DA_PROVA_MS;

  if (typeof url !== "string" || !url.trim()) {
    return { estado: ESTADOS_DE_STREAM.NO_FORMAT, resposta: null, motivo: "sem url" };
  }
  if (typeof buscar !== "function") {
    // **Sem `fetch` eu NAO AFIRMO que a URL morreu.** *Nao saber e `skipped`,
    // e nao `dead-url` — confundir os dois faria o app recusar faixa boa.*
    return { estado: ESTADOS_DE_STREAM.SKIPPED, resposta: null, motivo: "sem fetch" };
  }

  // O sinal combinado: o do chamador E o timeout. Um nao substitui o outro.
  const sinais = [AbortSignal.timeout(timeout)];
  if (opcoes.signal) sinais.push(opcoes.signal);

  try {
    const resposta = await buscar(url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      signal: sinais.length > 1 ? AbortSignal.any(sinais) : sinais[0],
    });

    if (resposta.ok) {
      return { estado: ESTADOS_DE_STREAM.PLAYABLE, resposta: resposta.status, motivo: "o byte veio" };
    }
    // **403 e 404 sao o caso do "declara e nega":** *a URL veio, e nao serve.*
    if (resposta.status === 403 || resposta.status === 404) {
      return { estado: ESTADOS_DE_STREAM.DEAD_URL, resposta: resposta.status, motivo: `HTTP ${resposta.status}` };
    }
    // 401/402/451 = bot detection, login, idade, regiao. **Nao e a URL que morreu.**
    if ([401, 402, 451].includes(resposta.status)) {
      return { estado: ESTADOS_DE_STREAM.REFUSED, resposta: resposta.status, motivo: `HTTP ${resposta.status}` };
    }
    return { estado: ESTADOS_DE_STREAM.ERROR, resposta: resposta.status, motivo: `HTTP ${resposta.status}` };
  } catch (erro) {
    // **Timeout NAO e URL morta.** *Uma rede lenta faria o app recusar faixa boa.*
    if (erro?.name === "TimeoutError" || erro?.name === "AbortError") {
      return { estado: ESTADOS_DE_STREAM.SKIPPED, resposta: null, motivo: "tempo esgotado" };
    }
    return { estado: ESTADOS_DE_STREAM.ERROR, resposta: null, motivo: String(erro?.message ?? erro).slice(0, 80) };
  }
}

/**
 * A classificação quando **NENHUM** cliente da cascata serviu.
 *
 * *O Convx tem esta terceira prova, e ela distingue dois problemas com consertos
 * opostos:*
 *
 *     "None worked. That points at SOMETHING SHARED — network, region or
 *      account — rather than at any one client being stale."
 *
 * **"O nosso código envelheceu" e "o mundo mudou à nossa volta" pedem consertos
 * diferentes** — *um cliente novo, ou outra rede. Sem esta função, o app não
 * sabe qual dos dois é.*
 *
 * @param {Array<{estado: string}>} provas
 * @returns {{ causa: string, explicacao: string }}
 */
export function classificarFalhaDaCascata(provas = []) {
  const estados = provas.map((p) => p?.estado).filter(Boolean);
  if (!estados.length) return { causa: "desconhecida", explicacao: "nenhuma prova foi feita" };

  // **Se TODOS foram recusados por credencial, o problema e compartilhado.**
  const recusados = estados.filter((e) => e === ESTADOS_DE_STREAM.REFUSED).length;
  if (recusados === estados.length) {
    return {
      causa: "compartilhada",
      explicacao: "todos os clientes foram recusados por credencial — rede, região ou conta",
    };
  }
  // **Se TODOS deram URL e nenhuma serviu, o problema e do lado de fora.**
  const mortas = estados.filter((e) => e === ESTADOS_DE_STREAM.DEAD_URL).length;
  if (mortas === estados.length) {
    return {
      causa: "compartilhada",
      explicacao: "todos os clientes deram URL e nenhuma serve — o bloqueio é de rede, região ou conta",
    };
  }
  // **Se houve variacao, e um cliente especifico que envelheceu.**
  return {
    causa: "cliente",
    explicacao: "os clientes responderam de formas diferentes — um deles é o que envelheceu",
  };
}
