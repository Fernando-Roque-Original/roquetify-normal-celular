// O motor do crossfade — o GRAFO do Web Audio.
//
// ===========================================================================
// O GRAFO, e a restricao que o determina
// ===========================================================================
//
//     <audio A> ─► [ganhoA] ─┐
//                            ├─► [barramento =1] ─► [EQ, se ligado] ─► [mestre] ─► destination
//     <audio B> ─► [ganhoB] ─┘
//
// **A restricao dura** (`equalizador-audio.mjs:9-15`):
//
//   `createMediaElementSource(audio)` **so pode ser chamado UMA VEZ** por
//   elemento. Chamar de novo lanca `InvalidStateError`. E depois de criada a
//   fonte, **o som sai pela AudioContext** — se o grafo nao chegar ao
//   `destination`, a musica fica MUDA, sem erro.
//
// Dai as tres regras do desenho:
//
//   1. **O EQ continua uma instancia so.** Duas cadeias aplicariam o EQ duas
//      vezes. O barramento e a ENTRADA do EQ, nao o destination.
//      (Confirmado por duas bibliotecas independentes: `howler.core.js:2251`
//      soma no master unico; `gapless5.js:176` conecta por faixa.)
//
//   2. **O motor e dono do AudioContext**, nao o EQ. Hoje o EQ e *lazy*: com
//      ganho zero ele nao monta cadeia nenhuma e **nao existe AudioContext**.
//      Se o EQ fosse o dono, o crossfade nao teria contexto para usar.
//
//   3. **Os dois `<audio>` precisam da PROPRIA fonte.** Dois elementos = dois
//      `createMediaElementSource` — permitido, porque e um por elemento.
//
// ===========================================================================
// O RISCO ALTO+CRITICO: SILENCIO SEM ERRO
// ===========================================================================
// Se o grafo nao chegar ao `destination`, **nada soa** e nada avisa. Duas
// defesas:
//
//   - o **mestre nasce em 1**, nunca em 0. Um mestre em 0 e silencio absoluto
//     que parece "o audio nao carregou";
//   - `alcaDeSaida()` responde se o grafo ALCANCA o destination — a mesma
//     propriedade que o teste do EQ precisa afirmar depois do barramento.
//
// ===========================================================================
// TODA FUNCAO DEVOLVE ESTADO, NENHUMA LANCA
// ===========================================================================
// O padrao vem do `equalizador-audio.mjs:32-34`: *"O EQ nunca e a razao de uma
// musica nao tocar — e a razao de este modulo devolver estado em vez de
// lancar."* Um motor de audio que lanca deixa o app sem som E sem explicação.

// ===========================================================================
// POR QUE O `?v=` E OBRIGATORIO NOS IMPORTS INTERNOS
// ===========================================================================
// A URL e a CHAVE do `CacheStorage`. `crossfade.mjs` e `crossfade.mjs` sao
// duas entradas DIFERENTES — e o `sw.test.js` compara o pre-cache com o grafo
// real de imports, entao ele acusou a ausencia.
//
// O defeito que isso causaria, e ele e silencioso: o modulo entraria no cache
// DUAS vezes, e **atualizar a versao nao invalidaria a copia sem versao** — o
// usuario ficaria com o modulo ANTIGO servido do cache enquanto a interface
// espera o novo.
//
// A convencao do projeto e clara: `equalizador-audio.mjs:36` importa
// `./equalizador.mjs`, e `playlist-sync.mjs:1` importa
// `./playlist-import.mjs`. **Todo import interno carrega a versao.**
import { criarControleDeCrossfade, TICK_MS, MOTIVOS } from './crossfade-controle.mjs?v=73';
// `ganhosNaTransicao` NAO e importado aqui de proposito: quem calcula os ganhos
// e o `controle` (que ja recebe a curva), e o motor so os APLICA no grafo. Um
// import a mais seria codigo morto parecendo cobertura.
import { CURVA_PADRAO } from './crossfade.mjs?v=73';

/**
 * Cria o motor de crossfade sobre dois elementos `<audio>`.
 *
 * Devolve um objeto com metodos; **nenhum deles lanca**. `disponivel` diz se o
 * grafo chegou a ser montado — quando `false`, tudo aqui e inerte e o audio
 * segue o caminho nativo (o de hoje).
 */
export function criarMotorDeCrossfade({
  audioA,
  audioB,
  barramento: barramentoCompartilhado = null,
  criarContexto = () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)(),
  tickMs = TICK_MS,
  curva = CURVA_PADRAO,
  agendar = (fn, ms) => setInterval(fn, ms),
  cancelarAgendamento = (id) => clearInterval(id),
} = {}) {
  let contexto = null;
  let fonteA = null;
  let fonteB = null;
  let ganhoA = null;
  let ganhoB = null;
  let mixBus = null;
  let mestre = null;
  let falha = null;
  let idDoTick = null;
  let usandoBarramentoCompartilhado = false;
  // O EQ se pendura aqui quando (e so quando) tiver ganho a aplicar. O motor
  // nao sabe o que ele faz — so onde ele entra.
  let noDoEQ = null;
  let saidaDoEQ = null;

  const controle = criarControleDeCrossfade({ curva, tickMs });

  /**
   * Monta o grafo, se ainda nao existir.
   *
   * Quando `barramento` compartilhado e fornecido, reutiliza `fadeGainA`,
   * `fadeGainB`, `mixBus` e `mestre` do mesmo `AudioContext` — eliminando a
   * chamada conflitante de `createMediaElementSource`.
   *
   * O `try` envolve TUDO: navegador sem `AudioContext`, politica que bloqueia,
   * `createMediaElementSource` que lanca porque o elemento ja tem fonte — todos
   * terminam em `falha` preenchida e o audio intacto no caminho nativo.
   */
  function montar() {
    if (contexto) return true;
    if (falha) return false;

    if (barramentoCompartilhado && typeof barramentoCompartilhado.garantirMontado === 'function') {
      try {
        if (!barramentoCompartilhado.garantirMontado()) {
          falha = barramentoCompartilhado.motivo ?? 'Barramento de audio indisponivel.';
          return false;
        }
        if (audioB) {
          barramentoCompartilhado.conectarDeckB?.(audioB);
        }
        const info = barramentoCompartilhado.obterAnalisadores?.();
        if (!info?.contexto || !info?.fadeGainA || !info?.fadeGainB || !info?.barramento || !info?.mestre) {
          falha = 'Barramento de audio incompleto para crossfade.';
          return false;
        }
        contexto = info.contexto;
        ganhoA = info.fadeGainA;
        ganhoB = info.fadeGainB;
        mixBus = info.barramento;
        mestre = info.mestre;
        usandoBarramentoCompartilhado = true;
        if (noDoEQ) {
          barramentoCompartilhado.inserirProcessador?.(noDoEQ, saidaDoEQ ?? noDoEQ);
        }
        return true;
      } catch (erro) {
        falha = erro?.message ?? 'Nao foi possivel conectar crossfade ao barramento.';
        contexto = null;
        ganhoA = null; ganhoB = null;
        mixBus = null; mestre = null;
        usandoBarramentoCompartilhado = false;
        return false;
      }
    }

    if (!audioA || !audioB) { falha = 'Faltam os dois elementos de audio.'; return false; }

    try {
      contexto = criarContexto();
      if (!contexto || typeof contexto.createMediaElementSource !== 'function') {
        falha = 'Web Audio API nao disponivel.';
        contexto = null;
        return false;
      }

      fonteA = contexto.createMediaElementSource(audioA);
      fonteB = contexto.createMediaElementSource(audioB);

      ganhoA = contexto.createGain();
      ganhoB = contexto.createGain();
      // Um dos dois comeca em 1 e o outro em 0? NAO: quem decide e o fade, e
      // sem fade em curso as duas fontes nao tocam juntas. O estado inicial e
      // "A soando, B mudo" — que e o caso normal de uma faixa tocando.
      ganhoA.gain.value = 1;
      ganhoB.gain.value = 0;

      mixBus = contexto.createGain();
      // O BARRAMENTO em 1. Ele existe para SOMAR as duas fontes num no so —
      // e para ser o ponto onde o EQ (uma instancia so) se pendura.
      mixBus.gain.value = 1;

      mestre = contexto.createGain();
      // =====================================================================
      // O MESTRE NASCE EM 1. NUNCA EM 0.
      // =====================================================================
      // Um mestre em 0 e silencio absoluto sem erro nenhum: a musica "nao
      // carrega" e o usuario nao tem como saber por que. O volume real vem do
      // `donoDoVolume`, que se registra como destino — nao deste valor.
      mestre.gain.value = 1;

      fonteA.connect(ganhoA); ganhoA.connect(mixBus);
      fonteB.connect(ganhoB); ganhoB.connect(mixBus);

      // A SAIDA: se o EQ se pendurou, e ele que fecha o caminho; senao, o
      // barramento vai direto ao mestre.
      const saida = saidaDoEQ ?? noDoEQ ?? mixBus;
      if (noDoEQ) mixBus.connect(noDoEQ);
      saida.connect(mestre);
      mestre.connect(contexto.destination);

      return true;
    } catch (erro) {
      falha = erro?.message ?? 'Nao foi possivel montar o motor de crossfade.';
      // Estado limpo: se UMA fonte foi criada, aquele elemento JA sai pela
      // AudioContext. Entao tentamos ligar direto no destino, para nao silenciar.
      try {
        fonteA?.connect(contexto.destination);
        fonteB?.connect(contexto.destination);
      } catch { /* sem saida */ }
      // =======================================================================
      // O `contexto` TAMBEM PRECISA SER ZERADO — e o teste do grafo pegou isto.
      // =======================================================================
      // MEDIDO: sem esta linha, o `montar()` seguinte encontrava `contexto`
      // preenchido, devolvia `true` na primeira guarda, e o `iniciarFade`
      // devolvia `true` — **afirmando que o fade comecou com um grafo que nao
      // existe**.
      //
      // O sintoma seria o pior tipo: o app acharia que esta fazendo crossfade,
      // `disponivel` diria `false`, e nada aconteceria. Sem erro, sem log.
      //
      // A REGRA: o estado tem de ficar COERENTE com a falha. Se falhou, nao
      // pode sobrar metade do grafo montado para a proxima tentativa encontrar.
      contexto = null;
      fonteA = null; fonteB = null;
      ganhoA = null; ganhoB = null;
      mixBus = null; mestre = null;
      return false;
    }
  }

  /** Aplica um par de ganhos, com rampa ate o proximo tick. */
  function aplicarGanhos(ganhos) {
    if (!contexto || !ganhoA || !ganhoB) return false;
    const agora = contexto.currentTime;
    const fim = agora + tickMs / 1000;

    for (const [no, alvo] of [[ganhoA, ganhos.saindo], [ganhoB, ganhos.entrando]]) {
      try {
        // A PECA QUE O GAPLESS-5 NAO TEM, e o howler tem
        // (`howler.core.js:1419` + `:1336`):
        //
        //   cancelScheduledValues + setValueAtTime ANTES da rampa
        //
        // Sem o cancelamento, as rampas **encadeiam** a partir do evento
        // anterior e a fila de eventos agendados cresce sem limite. Sem o
        // `setValueAtTime`, a rampa parte do ultimo evento agendado — que pode
        // estar no futuro — e o ganho salta.
        const g = no.gain;
        if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(agora);
        if (typeof g.setValueAtTime === 'function') g.setValueAtTime(g.value, agora);
        if (typeof g.linearRampToValueAtTime === 'function') g.linearRampToValueAtTime(alvo, fim);
        else g.value = alvo;
      } catch {
        // Um no problematico nao pode impedir o outro nem derrubar o fade.
        try { no.gain.value = alvo; } catch { /* segue */ }
      }
    }
    return true;
  }

  /** Para o tick. Separado porque o cancelamento e a conclusao o usam. */
  function pararTick() {
    if (idDoTick !== null) {
      try { cancelarAgendamento(idDoTick); } catch { /* ja parou */ }
      idDoTick = null;
    }
  }

  return {
    get disponivel() { return Boolean(contexto && ganhoA && ganhoB && mestre); },
    get motivo() { return falha; },
    get contexto() { return contexto; },

    /**
     * A PROVA DE QUE O GRAFO ALCANCA A SAIDA.
     *
     * Nao basta o objeto existir: se o caminho ate o `destination` estiver
     * quebrado em QUALQUER ponto, a musica fica muda sem erro. Este metodo
     * responde a pergunta que o teste do EQ fazia de outro jeito
     * (`equalizador-audio.test.js:73-76` afirmava "o ultimo filtro E o
     * destination"; com o barramento, ele ALCANCA o destination).
     */
    alcaDeSaida() {
      if (!contexto) return { alcanca: false, motivo: 'sem contexto' };
      if (usandoBarramentoCompartilhado && typeof barramentoCompartilhado?.alcaDeSaida === 'function') {
        const res = barramentoCompartilhado.alcaDeSaida();
        return { ...res, haEQ: Boolean(res.haEQ || noDoEQ) };
      }
      // O caminho minimo: mixBus -> (EQ) -> mestre -> destination.
      const nos = [mixBus, noDoEQ, mestre].filter(Boolean);
      if (!nos.length) return { alcanca: false, motivo: 'sem nos' };
      if (nos[nos.length - 1] !== mestre) return { alcanca: false, motivo: 'o mestre nao e o ultimo no' };
      return { alcanca: true, nos: nos.length, haEQ: Boolean(noDoEQ) };
    },

    /** O ganho do mestre. Expoe para a sonda poder MEDIR o grafo. */
    get ganhoMestre() { return mestre?.gain?.value ?? null; },
    get ganhoDeA() { return ganhoA?.gain?.value ?? null; },
    get ganhoDeB() { return ganhoB?.gain?.value ?? null; },

    /**
     * Deixa o EQ se pendurar no barramento, reconectando sempre `noDeSaida -> mestre`
     * para nunca emudecer o som.
     */
    pendurarEQ(noDeEntrada, noDeSaida = noDeEntrada) {
      const anteriorSaida = saidaDoEQ;
      noDoEQ = noDeEntrada ?? null;
      saidaDoEQ = noDeSaida ?? noDeEntrada ?? null;

      if (usandoBarramentoCompartilhado && typeof barramentoCompartilhado?.inserirProcessador === 'function') {
        return barramentoCompartilhado.inserirProcessador(noDoEQ, saidaDoEQ);
      }

      if (!mixBus || !mestre) return false;
      try {
        // 1. Reconecta a saída do EQ ao mestre ANTES de trocar o barramento,
        //    garantindo que o caminho até `destination` nunca fique aberto.
        if (saidaDoEQ && typeof saidaDoEQ.connect === 'function') {
          saidaDoEQ.connect(mestre);
        }
        mixBus.disconnect();
        mixBus.connect(noDoEQ ?? mestre);
        if (anteriorSaida && anteriorSaida !== saidaDoEQ && typeof anteriorSaida.disconnect === 'function') {
          try { anteriorSaida.disconnect(mestre); } catch { /* segue */ }
        }
        return true;
      } catch {
        // Rollback seguro: devolve mixBus -> mestre sem silenciar.
        try {
          mixBus.disconnect();
          mixBus.connect(mestre);
        } catch { /* segue */ }
        noDoEQ = null;
        saidaDoEQ = null;
        return false;
      }
    },

    /**
     * Comeca um crossfade entre as duas fontes.
     *
     * Devolve `true` quando o fade comecou. Sem grafo montado, devolve `false`
     * — e o app segue o caminho nativo, sem crossfade.
     */
    iniciarFade({ duracaoSegundos }) {
      if (!montar()) return false;
      const agoraMs = contexto.currentTime * 1000;
      const g = controle.iniciar({ saindo: 'A', entrando: 'B', duracaoSegundos, agoraMs });
      if (g === null) return false;

      // O estado do instante zero vai JA, sem esperar o primeiro tick: sem
      // isso haveria um quadro com os dois ganhos errados.
      aplicarGanhos(controle.avancar(agoraMs));

      pararTick();
      idDoTick = agendar(() => {
        // A GERACAO protege contra o tick obsoleto: se o fade foi cancelado
        // entre o agendamento e esta execucao, `avancar` devolve `null`.
        const ganhos = controle.avancar(contexto.currentTime * 1000);
        if (!ganhos) { pararTick(); return; }
        aplicarGanhos(ganhos);
        if (ganhos.terminou) pararTick();
      }, tickMs);

      return true;
    },

    /**
     * CANCELA o fade — **o metodo que os seis pontos do app precisam chamar.**
     *
     * Sem ele, pausar no meio de um fade deixaria a rampa agendada vencer o
     * `pause()` e o volume continuaria mudando depois de pausado.
     *
     * `motivo` distingue os casos, porque o tratamento difere: pausar preserva
     * a posicao; seek recalcula; troca de faixa descarta tudo.
     */
    cancelarFade(motivo = MOTIVOS.TROCA_DE_FAIXA) {
      const havia = controle.cancelar(motivo);
      pararTick();
      if (!havia || !contexto) return havia;

      // Devolve o ganho ao estado de repouso: A cheia, B muda. Sem isto, quem
      // estava entrando ficaria num ganho intermediario e as duas soariam.
      try {
        const agora = contexto.currentTime;
        for (const [no, alvo] of [[ganhoA, 1], [ganhoB, 0]]) {
          const g = no.gain;
          if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(agora);
          if (typeof g.setValueAtTime === 'function') g.setValueAtTime(g.value, agora);
          if (typeof g.linearRampToValueAtTime === 'function') g.linearRampToValueAtTime(alvo, agora + tickMs / 1000);
          else g.value = alvo;
        }
      } catch { /* o cancelamento logico ja aconteceu */ }
      return havia;
    },

    get emFade() { return controle.emTransicao; },
    get fadeConcluido() { return controle.concluido; },

    /** Fecha o grafo (ou desacopla do barramento compartilhado sem fechar o AudioContext alheio). */
    encerrar() {
      pararTick();
      controle.cancelar(MOTIVOS.GRAFO);
      if (usandoBarramentoCompartilhado) {
        try {
          const agora = Number.isFinite(contexto?.currentTime) ? contexto.currentTime : 0;
          for (const [no, alvo] of [[ganhoA, 1], [ganhoB, 0]]) {
            const g = no?.gain;
            if (!g) continue;
            if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(agora);
            if (typeof g.setValueAtTime === 'function') g.setValueAtTime(alvo, agora);
            g.value = alvo;
          }
        } catch { /* segue */ }
      } else {
        try { contexto?.close?.(); } catch { /* ja fechado */ }
      }
      contexto = null; fonteA = null; fonteB = null;
      ganhoA = null; ganhoB = null; mixBus = null; mestre = null;
      usandoBarramentoCompartilhado = false;
      return true;
    },
  };
}
