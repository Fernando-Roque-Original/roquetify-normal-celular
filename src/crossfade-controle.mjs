// O motor do crossfade — o CONTROLE do fade, sem Web Audio.
//
// ===========================================================================
// POR QUE O CONTROLE FICA SEPARADO DO GRAFO
// ===========================================================================
// O defeito que este modulo existe para impedir e o **fade que nao fecha**:
// o usuario pausa no meio de uma transicao, e o fade continua rodando no
// relogio do `AudioContext` — ao retomar, o volume ja saltou para outro valor.
//
// O Gapless-5 (MIT) resolve isso com um tick de 27 ms recalculando o alvo **do
// zero** a cada passo, e comenta o motivo (`gapless5.js:407-408`):
//
//     "Not ramping for the whole fade because user can pause, set master
//      volume, etc."
//
// **Mas o Gapless-5 nao tem cancelamento explicito.** Quem tem e o howler.js
// (`howler.core.js:1419`): `cancelScheduledValues(now)` antes de cada rampa.
// Sem isso, as rampas **encadeiam** a partir do evento anterior e a fila de
// eventos agendados cresce sem limite.
//
// Aqui fica a **maquina de estados** do fade: quem comeca, quem avanca, quem
// cancela e por que. Ela e pura — recebe o tempo e devolve o que fazer. O
// motor de audio (`crossfade-audio.mjs`) aplica.

import { ganhosNaTransicao, CURVA_PADRAO } from './crossfade.mjs?v=73';

/** O intervalo do tick. Do Gapless-5 (`gapless5.js:919`): `this.tickMS = 27`. */
export const TICK_MS = 27;

/** Por que um fade foi cancelado. Cada motivo tem um tratamento diferente. */
export const MOTIVOS = Object.freeze({
  // O usuario pausou. O fade para, mas a POSICAO nao muda.
  PAUSA: 'pausa',
  // O usuario buscou outra posicao. O fade para e a posicao e recalculada.
  SEEK: 'seek',
  // Outra faixa comecou. O fade antigo e descartado por inteiro.
  TROCA_DE_FAIXA: 'troca-de-faixa',
  // O usuario mexeu no volume. O alvo do fade mudou.
  VOLUME: 'volume',
  // O equalizador foi ligado ou desligado: o grafo mudou de forma.
  GRAFO: 'grafo',
});

/**
 * A maquina de estados do crossfade.
 *
 * Ela NAO toca em audio: recebe o tempo (em ms) e devolve o estado do fade.
 * Toda a decisao e testavel sem navegador — e o que permite provar o
 * cancelamento antes de existir um `AudioContext`.
 *
 * ===========================================================================
 * A GERACAO — por que ela existe
 * ===========================================================================
 * Cada fade recebe um numero de geracao. Quando algo cancela, a geracao sobe,
 * e **todo callback da geracao antiga e descartado**.
 *
 * Sem isso, um `setInterval` que ainda nao foi limpo aplicaria um passo de
 * ganho de um fade que ja morreu — e o volume daria um salto visivel. E o
 * mesmo padrao que o `queue-continuation.mjs:64-65` usa.
 */
export function criarControleDeCrossfade({ curva = CURVA_PADRAO, tickMs = TICK_MS } = {}) {
  let geracao = 0;
  let ativo = null;
  let ultimoMotivo = null;

  /** As duas faixas do fade, e quando ele comeca e termina. */
  function iniciar({ saindo, entrando, duracaoSegundos, agoraMs }) {
    const d = Number(duracaoSegundos);
    // Sem duracao valida nao ha fade. Devolver um controle ativo faria o motor
    // montar dois ganhos e as duas faixas tocarem juntas.
    if (!Number.isFinite(d) || d <= 0) return null;

    geracao += 1;
    ativo = {
      geracao,
      saindo,
      entrando,
      duracaoMs: d * 1000,
      inicioMs: Number.isFinite(agoraMs) ? agoraMs : 0,
      // O estado inicial e o ganho no instante zero — sem esperar o 1o tick.
      // Sem isto, haveria um quadro com os ganhos errados.
      ultimo: ganhosNaTransicao(0, d, curva),
    };
    ultimoMotivo = null;
    return ativo.geracao;
  }

  /**
   * Avanca o fade ate o instante pedido e devolve o que aplicar.
   *
   * Devolve `null` quando nao ha fade ativo — o motor entao nao escreve nada,
   * e o ganho continua onde esta.
   */
  function avancar(agoraMs) {
    if (!ativo) return null;

    const decorrido = Number(agoraMs) - ativo.inicioMs;
    // Tempo para tras (relogio ajustado, tick duplicado): nao ha o que fazer
    // alem de manter o ultimo valor. Extrapolar para tras daria ganho > 1.
    if (!Number.isFinite(decorrido) || decorrido < 0) return ativo.ultimo;

    const ganhos = ganhosNaTransicao(decorrido / 1000, ativo.duracaoMs / 1000, curva);
    ativo.ultimo = ganhos;

    if (ganhos.terminou) {
      // O fade acabou: guarda o estado final e marca como concluido para o
      // motor trocar as fontes. NAO limpa `ativo` aqui — o motor precisa saber
      // que terminou para fazer a troca antes de limpar.
      ativo.concluido = true;
    }
    return ganhos;
  }

  /**
   * Cancela o fade. Devolve `true` se havia algo para cancelar.
   *
   * **Este e o metodo que a analise apontou como faltante.** Os seis pontos que
   * precisam chama-lo estao em `app.js`:
   *   L2375 e L2452 `audio.pause()`, L2513 `pauseActive`,
   *   L2540 `seekActive`, L2573 `playTrack`, L2782 `audio.src = `
   *
   * Sem ele, pausar no meio de um fade deixaria a rampa agendada vencer o
   * `pause()` e o volume continuaria mudando depois de pausado.
   */
  function cancelar(motivo = MOTIVOS.TROCA_DE_FAIXA) {
    const havia = ativo !== null && !ativo.concluido;
    if (ativo) {
      geracao += 1;
      ativo = null;
      ultimoMotivo = motivo;
    }
    return havia;
  }

  /** Marca o fade como consumido — o motor ja fez a troca de fontes. */
  function concluir() {
    if (ativo) {
      ativo = null;
      ultimoMotivo = null;
    }
  }

  return {
    iniciar,
    avancar,
    cancelar,
    concluir,

    get ativo() { return ativo !== null; },
    get geracao() { return geracao; },
    get motivoDoUltimoCancelamento() { return ultimoMotivo; },
    get emTransicao() { return ativo !== null && !ativo.concluido; },
    get concluido() { return ativo?.concluido === true; },

    /** O estado atual do fade, ou `null`. Exposto para teste e diagnostico. */
    get estado() { return ativo; },

    /**
     * O intervalo de rampa — **ate o proximo tick**, nunca o fade inteiro.
     *
     * Fonte: Gapless-5 `gapless5.js:409`:
     *     gainNode.gain.linearRampToValueAtTime(alvo, currentTime + tickMS/1000)
     */
    intervaloDaRampa: tickMs / 1000,
  };
}

/**
 * Decide se uma faixa deve entrar em crossfade agora.
 *
 * Encapsula as quatro condicoes que a analise levantou, e cada uma evita um
 * defeito concreto:
 *
 *   1. **ha proxima faixa?** — sem ela, atenuar a atual e caminhar para o nada:
 *      a ultima faixa terminaria mais baixa que as outras;
 *   2. **a duracao e conhecida?** — radio ao vivo nao tem "faltando N segundos";
 *   3. **o crossfade esta ligado?** — `0` significa desligado, e o padrao tem
 *      de ser desligado: e o que o `nuclear` faz (`DEFAULT_CROSSFADE_MS = 0`);
 *   4. **a faixa atual nao e ao vivo?** — um stream de radio nao tem fim.
 */
export function deveIniciarCrossfade({ temProxima, duracaoSegundos, crossfadeSegundos, isLive, posicao }) {
  if (!temProxima) return false;
  if (isLive) return false;
  const c = Number(crossfadeSegundos);
  if (!Number.isFinite(c) || c <= 0) return false;
  const d = Number(duracaoSegundos);
  if (!Number.isFinite(d) || d <= 0) return false;
  const p = Number(posicao);
  if (!Number.isFinite(p)) return false;

  // A janela abre quando falta o crossfade EFETIVO — que pode ser menor que o
  // pedido, se a faixa for curta. Usar o valor pedido abriria a janela antes
  // de a faixa comecar.
  const efetivo = Math.min(c, d / 2);
  return d - p <= efetivo;
}
