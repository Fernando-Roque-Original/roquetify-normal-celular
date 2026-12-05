// A TRANSICAO do crossfade — o passo 4 e o 5 do desenho.
//
// ===========================================================================
// O QUE ESTE MODULO FAZ, E O QUE ELE DELIBERADAMENTE NAO FAZ
// ===========================================================================
// Ele e a ORQUESTRACAO: recebe as pecas prontas (o motor de audio ja provado,
// a antecipacao ja provada, o player do app) e decide a ORDEM das operacoes.
//
// **Ele nao toca em Web Audio e nao faz rede.** Isso e o que permite testar a
// ordem inteira sem navegador — e a ordem e justamente onde estao os defeitos.
//
// ===========================================================================
// O DEFEITO PRINCIPAL: A ORDEM DO pause()
// ===========================================================================
// Fonte: Gapless-5 (`gapless5.js:303-316`) — **`pause()` DEPOIS de `start()`**.
//
//     if (this.getPosition() > 0) this.pause();   // o que SAI
//     this.currentSource = other;
//     other.play();                                // o que ENTRA, PRIMEIRO
//
// **Inverter abre um SILENCIO audivel:** pausar quem sai antes de quem entra
// estar tocando deixa um intervalo sem nenhuma das duas faixas.
//
// ===========================================================================
// O SEGUNDO DEFEITO: O `ended` QUE DISPARA A TROCA DUAS VEZES
// ===========================================================================
// O `audio` (o elemento do app) **continua tocando a faixa A** durante o fade.
// Quando A termina, o `ended` dispara — e o `handleTrackEnded` de hoje
// **avancaria a fila de novo**, sobre uma transicao que o crossfade JA
// consumiu.
//
// Resultado: a faixa B toca, e o app **pula para a C**.
//
// Por isso o modulo tem `deveIgnorarEnded()`: enquanto a transicao esta viva,
// o `ended` do elemento principal **nao pode** avancar a fila.

import { MOTIVOS } from './crossfade-controle.mjs?v=73';

/** Os estados de uma transicao. Cada um trata o `ended` de forma diferente. */
export const ESTADOS = Object.freeze({
  // Nenhuma transicao. O `ended` do elemento principal avanca a fila — hoje.
  OCIOSO: 'ocioso',
  // O fade esta rodando. O `ended` NAO pode avancar nada.
  EM_FADE: 'em-fade',
  // O fade terminou e a fonte foi trocada. Falta deixar o `audio` tocar a B.
  TROCANDO: 'trocando',
  // A troca falhou: a fonte nao pode ser aplicada. O caminho de hoje assume.
  FALHOU: 'falhou',
});

/**
 * A transicao entre duas faixas.
 *
 * Recebe as dependencias prontas — **nada e criado aqui.** Isso permite testar
 * a ordem com dublês, e e o que separa "a ordem esta certa" de "o audio soa".
 */
export function criarTransicao({
  motor,
  antecipacao,
  // O elemento do app. E ele que continua tocando a faixa A.
  audioPrincipal,
  // O segundo elemento, que toca a faixa B durante o overlap.
  audioSecundario,
  // `(item, url) => void` — aplica a fonte no elemento principal e toca.
  // Injetado porque no app isso passa por `playTrack`, com todo o resto.
  aplicarNoPrincipal,
  // `(ms) => void` — o agendador. Injetado para o teste nao deixar timer vivo.
  agendar = (fn, ms) => setTimeout(fn, ms),
  cancelarAgendamento = (id) => clearTimeout(id),
} = {}) {
  let estado = ESTADOS.OCIOSO;
  let atual = null;       // { item, url, geracao }
  let idDoAcompanhamento = null;
  let falha = null;

  /** Para o acompanhamento. Separado porque a troca e a falha o usam. */
  function pararAcompanhamento() {
    if (idDoAcompanhamento !== null) {
      try { cancelarAgendamento(idDoAcompanhamento); } catch { /* ja parou */ }
      idDoAcompanhamento = null;
    }
  }

  return {
    get estado() { return estado; },
    get motivo() { return falha; },
    get emTransicao() { return estado === ESTADOS.EM_FADE || estado === ESTADOS.TROCANDO; },
    get itemAtual() { return atual?.item ?? null; },
    get urlAtual() { return atual?.url ?? null; },

    /**
     * Comeca a transicao.
     *
     * **A ORDEM, e cada passo tem razao:**
     *
     *   1. o `audioB` recebe a fonte e toca — SEMPRE ANTES de silenciar o A
     *      (o `pause()` por ultimo, do Gapless-5);
     *   2. o motor comeca o fade (monta o grafo na primeira vez);
     *   3. o acompanhamento espera o fade terminar para trocar a fonte.
     *
     * Devolve `true` se comecou. **Devolve `false` — sem lancar — se qualquer
     * pre-requisito faltar**, e nesse caso o caminho de hoje assume.
     */
    comecar({ item, url, duracaoSegundos }) {
      if (this.emTransicao) return false;
      if (!item?.id || !url) { falha = 'sem item ou url'; return false; }
      if (!motor?.disponivel && !motor?.iniciarFade) { falha = 'sem motor'; return false; }
      if (!audioSecundario) { falha = 'sem segundo elemento'; return false; }

      falha = null;
      const geracaoDaAntecipacao = antecipacao?.geracao ?? null;

      try {
        // =====================================================================
        // 1. O SEGUNDO ELEMENTO TOCA PRIMEIRO
        // =====================================================================
        // Fonte: Gapless-5 `:303-316` — `pause()` DEPOIS de `start()`.
        // Inverter abriria um silencio entre as duas faixas.
        // Se o pre-buffer ja carregou exactamente esta URL no audioB, preserva o buffer.
        const srcAtual = audioSecundario.getAttribute?.('src') ?? audioSecundario.src;
        if (srcAtual !== url) audioSecundario.src = url;
        // `play()` pode devolver uma promessa rejeitada por politica de
        // autoplay. **Nao pode derrubar a transicao** — o `catch` esta aqui de
        // proposito, com o motivo.
        const p = audioSecundario.play?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});

        // =====================================================================
        // 2. O FADE
        // =====================================================================
        const comecou = motor.iniciarFade({ duracaoSegundos });
        if (!comecou) {
          // O motor recusou (sem grafo, ou duracao invalida). Devolve o
          // segundo elemento ao silencio e deixa o caminho de hoje seguir.
          try { audioSecundario.pause?.(); } catch { /* segue */ }
          falha = motor.motivo ?? 'o motor recusou o fade';
          return false;
        }

        atual = { item, url, geracao: geracaoDaAntecipacao };
        estado = ESTADOS.EM_FADE;

        // =====================================================================
        // 3. O ACOMPANHAMENTO — espera o fade acabar para trocar a fonte
        // =====================================================================
        // Ele consulta o motor em vez de contar o tempo sozinho: **o motor e
        // quem sabe** se o fade terminou, e um segundo relogio divergiria.
        const passoMs = 100;
        const limite = duracaoSegundos * 1000 + 3000;

        const verificar = (decorrido = 0) => {
          // A transicao pode ter sido cancelada entre dois passos.
          if (estado !== ESTADOS.EM_FADE) { pararAcompanhamento(); return; }

          if (motor.fadeConcluido) {
            pararAcompanhamento();
            this.concluir();
            return;
          }

          if (decorrido > limite) {
            // O fade nao terminou no tempo esperado. Nao e normal, mas nao pode
            // travar o app: cai para a troca direta.
            pararAcompanhamento();
            falha = 'o fade nao terminou no tempo esperado';
            this.cancelar(MOTIVOS.TROCA_DE_FAIXA);
            return;
          }

          idDoAcompanhamento = agendar(() => verificar(decorrido + passoMs), passoMs);
        };
        idDoAcompanhamento = agendar(() => verificar(passoMs), passoMs);
        return true;
      } catch (erro) {
        falha = erro?.message ?? 'falha ao comecar a transicao';
        try { audioSecundario?.pause?.(); } catch { /* segue */ }
        estado = ESTADOS.OCIOSO;
        return false;
      }
    },

    /**
     * O FADE TERMINOU — troca a fonte no elemento PRINCIPAL.
     *
     * **Este e o passo de risco do desenho.** O `audio` recebe o mesmo `src`
     * que o `audioB` tocou, e o `audioB` e silenciado. A partir daqui, o
     * elemento de sempre e o dono da reproducao — e as 47 referencias
     * continuam apontando para o lugar certo.
     */
    concluir() {
      if (estado !== ESTADOS.EM_FADE || !atual) return false;
      const { item, url } = atual;
      estado = ESTADOS.TROCANDO;

      try {
        // =====================================================================
        // O `audioB` PARA — DEPOIS do principal assumir
        // =====================================================================
        // A ordem inversa abriria silencio, pelo mesmo motivo do `comecar`.
        // `aplicarNoPrincipal` e quem poe a fonte e toca.
        const posSecundario = Number(audioSecundario?.currentTime) || 0;
        aplicarNoPrincipal?.(item, url, posSecundario);
        audioSecundario.pause?.();
        audioSecundario.removeAttribute?.('src');

        estado = ESTADOS.OCIOSO;
        const concluida = atual;
        atual = null;
        return concluida;
      } catch (erro) {
        falha = erro?.message ?? 'falha ao trocar a fonte';
        estado = ESTADOS.FALHOU;
        return false;
      }
    },

    /**
     * CANCELA a transicao.
     *
     * **O que o cancelamento tem de fazer, e a ordem importa:**
     *   1. parar o acompanhamento;
     *   2. cancelar o fade no motor (a rampa agendada vence o `pause()`);
     *   3. **so** entao parar o segundo elemento.
     *
     * O passo 3 depois do 2 e deliberado: se o motor for cancelado primeiro,
     * o ganho volta a "A cheio, B mudo" — e so entao o B pode parar, sem
     * risco de um quadro com as duas fontes muda.
     */
    cancelar(motivo = MOTIVOS.TROCA_DE_FAIXA) {
      pararAcompanhamento();
      const havia = estado === ESTADOS.EM_FADE || estado === ESTADOS.TROCANDO;
      try { motor?.cancelarFade?.(motivo); } catch { /* segue */ }
      try { audioSecundario?.pause?.(); } catch { /* segue */ }

      // =======================================================================
      // LIMPAR A FONTE — e o teste da transicao pegou a ausencia disto
      // =======================================================================
      // MEDIDO: o `cancelar` chamava `pause()` mas **nao limpava o `src`** — so
      // o `concluir` limpava. O `audioB` ficava com a faixa da proxima
      // carregada, num estado que ninguem ia usar.
      //
      // **O custo e memoria:** o navegador mantem o buffer decodificado de uma
      // faixa que talvez nunca toque. E o estado fica ambiguo — "tem `src`" e
      // "esta em transicao" deixam de ser a mesma coisa, e quem ler um sem o
      // outro conclui errado.
      //
      // **A REGRA: cancelar significa que a transicao MORREU.** Nada dela
      // sobrevive — nem o ganho (o motor ja voltou ao repouso), nem a fonte.
      try { audioSecundario?.removeAttribute?.('src'); } catch { /* segue */ }

      atual = null;
      estado = ESTADOS.OCIOSO;
      return havia;
    },

    /**
     * O `ended` do elemento PRINCIPAL pode avancar a fila?
     *
     * **Enquanto a transicao esta viva, NAO.** O `audio` continua tocando a
     * faixa A durante o fade; quando A termina, o `ended` dispara — e o
     * `handleTrackEnded` de hoje avancaria a fila **sobre uma transicao que o
     * crossfade ja consumiu**.
     *
     * O resultado seria: a faixa B toca, e o app **pula para a C**.
     */
    deveIgnorarEnded() {
      return estado === ESTADOS.EM_FADE || estado === ESTADOS.TROCANDO;
    },

    /** Volta ao repouso. Usado por teste e ao desmontar. */
    encerrar() {
      this.cancelar(MOTIVOS.GRAFO);
      estado = ESTADOS.OCIOSO;
      falha = null;
      return true;
    },
  };
}
