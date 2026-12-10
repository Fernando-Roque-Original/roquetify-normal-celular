// JavaScript ES2022 — a cadeia de filtros do equalizador no <audio>.
//
// ===========================================================================
// O RISCO QUE MANDA NO DESENHO DESTE MODULO
// ===========================================================================
// `createMediaElementSource(audio)` tem duas propriedades que tornam um EQ mal
// ligado pior que nenhum EQ:
//
//   1. SO PODE SER CHAMADO UMA VEZ por elemento. Chamar de novo LANCA
//      `InvalidStateError`. Nao ha como "tentar de novo" depois.
//
//   2. DEPOIS DE CRIADA A FONTE, O AUDIO SAI PELA AudioContext — nao mais
//      direto pelo elemento. Se o grafo nao estiver conectado ao `destination`,
//      **a musica fica MUDA**. Sem erro, sem aviso: o player simplesmente
//      para de soar.
//
// A prova disso esta no proprio teste: existe um caso que liga o EQ e verifica
// que o destino continua conectado. Se alguem algum dia "otimizar" a cadeia e
// esquecer a reconexao, o teste acusa antes de o usuario ouvir silencio.
//
// ===========================================================================
// AS DECISOES
// ===========================================================================
// - A cadeia e montada UMA VEZ, na primeira vez que o EQ e realmente usado.
//   Quem nunca liga o EQ nunca cria AudioContext — nao gasta recurso nem
//   arrisca o grafo.
//
// - Com o EQ DESLIGADO, os filtros ficam com ganho 0, e nao desconectados.
//   Desconectar e reconectar a cada alternancia multiplica as chances de um
//   estado intermediario silencioso. Ganho 0 e transparente e atomico.
//
// - Se QUALQUER passo falhar, a funcao devolve `{ ok: false }` e o audio
//   continua no caminho original. **O EQ nunca e a razao de uma musica nao
//   tocar** — e a razao de este modulo devolver estado em vez de lancar.

import {
  BANDAS, PRESETS, FATORES_Q_BANDAS, calcularHeadroomEQ, validarEfeitoDSP,
  normalizarGanhos, ganhosDoPreset, Q_PADRAO
} from './equalizador.mjs?v=70';

function desconectarSeguro(no, destino) {
  if (!no || typeof no.disconnect !== 'function') return;
  try {
    if (destino !== undefined) no.disconnect(destino);
    else no.disconnect();
  } catch {
    try { no.disconnect(); } catch { /* segue */ }
  }
}

/**
 * Cria (uma vez) e mantem a cadeia do equalizador ligada a um elemento <audio>,
 * ou plugada no `barramento` Web Audio unico compartilhado (sem chamar
 * `createMediaElementSource` uma segunda vez).
 *
 * Aceita tanto a assinatura classica `criarCadeiaEQ(audio, criarContextoFn)`
 * quanto `criarCadeiaEQ(audio, { barramento, audioB, aoMudarTimescale, criarContexto, AudioContextCtor })`.
 *
 * Devolve um objeto com metodos; nenhum deles lanca. `disponivel` diz se a
 * cadeia chegou a ser montada — quando `false`, tudo aqui e inerte e o audio
 * segue o caminho normal.
 */
export function criarCadeiaEQ(audio, criarContextoOuOpcoes, opcoesExtras = {}) {
  const ehOpcoes =
    criarContextoOuOpcoes !== null &&
    typeof criarContextoOuOpcoes === 'object';
  const opcoes = ehOpcoes
    ? criarContextoOuOpcoes
    : (opcoesExtras && typeof opcoesExtras === 'object' ? opcoesExtras : {});

  const barramento = opcoes.barramento ?? null;
  const audioBConfig = opcoes.audioB ?? null;
  const aoMudarTimescaleConfig =
    typeof opcoes.aoMudarTimescale === 'function' ? opcoes.aoMudarTimescale : null;

  const criarContexto = typeof criarContextoOuOpcoes === 'function'
    ? criarContextoOuOpcoes
    : typeof opcoes.criarContexto === 'function'
      ? opcoes.criarContexto
      : 'AudioContextCtor' in opcoes
        ? () => (typeof opcoes.AudioContextCtor === 'function' ? new opcoes.AudioContextCtor() : null)
        : () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();

  let contexto = null;
  let fonte = null;
  let filtros = [];
  let preampGain = null;
  let limiter = null;
  let panner8d = null;
  let saidaCadeia = null;
  let lowpassFiltro = null;
  let karaokeNos = null;
  let lfo8d = null;
  let lfoGain8d = null;
  let ultimoNo = null;
  let modoBarramento = false;
  let estagioFinal = 'direto'; // 'direto' | 'lowpass' | 'karaoke'
  let ligado = false;
  let efeitoAtivo = 'desligado';
  let falha = null;

  function resolverAudioB(override) {
    const ref = override !== undefined ? override : audioBConfig;
    if (typeof ref === 'function') {
      try { return ref(); } catch { return null; }
    }
    return ref ?? null;
  }

  function destinoFinal() {
    return modoBarramento ? saidaCadeia : contexto?.destination ?? null;
  }

  function desligarLfo8d() {
    if (lfo8d) {
      try { lfo8d.stop(); } catch { /* ja parado */ }
      desconectarSeguro(lfo8d);
      lfo8d = null;
    }
    if (lfoGain8d) {
      desconectarSeguro(lfoGain8d);
      lfoGain8d = null;
    }
    if (panner8d?.pan) panner8d.pan.value = 0;
  }

  function desmontarEstagioKaraoke() {
    if (!karaokeNos) return;
    const {
      splitter, invertR, sideSum, sideHighpass,
      bassSum, bassLowpass, karaokeOut,
    } = karaokeNos;
    desconectarSeguro(splitter);
    desconectarSeguro(invertR);
    desconectarSeguro(sideSum);
    desconectarSeguro(sideHighpass);
    desconectarSeguro(bassSum);
    desconectarSeguro(bassLowpass);
    desconectarSeguro(karaokeOut);
    karaokeNos = null;
  }

  function restaurarBypassDireto() {
    const dest = destinoFinal();
    if (!ultimoNo || !dest) {
      estagioFinal = 'direto';
      return;
    }
    if (estagioFinal === 'lowpass') {
      desconectarSeguro(ultimoNo, lowpassFiltro);
      desconectarSeguro(lowpassFiltro, dest);
      ultimoNo.connect(dest);
    } else if (estagioFinal === 'karaoke') {
      desconectarSeguro(ultimoNo, karaokeNos?.splitter);
      desmontarEstagioKaraoke();
      ultimoNo.connect(dest);
    }
    estagioFinal = 'direto';
  }

  /**
   * Monta a cadeia, se ainda nao existir.
   *
   * O `try` envolve TUDO: um navegador sem `AudioContext`, uma politica que
   * bloqueia a criacao, um `createMediaElementSource` que lanca porque alguem
   * ja chamou — todos os casos terminam em `falha` preenchida e o audio
   * intacto.
   */
  function garantirCadeia() {
    if (contexto && filtros.length && (modoBarramento || fonte)) return true;
    if (falha) return false;
    try {
      if (barramento && typeof barramento.garantirMontado === 'function') {
        if (!barramento.garantirMontado()) {
          falha = barramento.motivo ?? 'Barramento de áudio indisponível.';
          return false;
        }
        const info = barramento.obterAnalisadores?.();
        contexto = info?.contexto ?? barramento.contexto ?? null;
        if (!contexto || typeof contexto.createBiquadFilter !== 'function') {
          falha = 'Web Audio API não disponível no barramento.';
          contexto = null;
          return false;
        }
        modoBarramento = true;
      } else {
        contexto = criarContexto();
        if (!contexto || typeof contexto.createMediaElementSource !== 'function') {
          falha = 'Web Audio API não disponível.';
          contexto = null;
          return false;
        }
        fonte = contexto.createMediaElementSource(audio);
        modoBarramento = false;
      }

      // A cadeia: [fonte|entradaEQ] -> filtro[0] -> ... -> filtro[9] -> [preamp] -> [limiter] -> [panner] -> [destino|saidaCadeia].
      // Em ambientes/mocks minimos (sem createGain/createDynamicsCompressor), liga direto
      // filtro[9] -> contexto.destination preservando compatibilidade total.
      filtros = BANDAS.map((hz, i) => {
        const f = contexto.createBiquadFilter();
        f.type = i === 0 ? 'lowshelf' : i === BANDAS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = hz;
        if (f.type === 'peaking') f.Q.value = FATORES_Q_BANDAS?.[i] ?? Q_PADRAO;
        f.gain.value = 0;
        return f;
      });

      let anterior = modoBarramento ? filtros[0] : fonte;
      if (modoBarramento) {
        for (let i = 1; i < filtros.length; i += 1) {
          anterior.connect(filtros[i]);
          anterior = filtros[i];
        }
      } else {
        for (const f of filtros) { anterior.connect(f); anterior = f; }
      }

      if (typeof contexto.createGain === 'function') {
        preampGain = contexto.createGain();
        if (preampGain?.gain) preampGain.gain.value = 1;
        anterior.connect(preampGain);
        anterior = preampGain;
      }

      if (typeof contexto.createDynamicsCompressor === 'function') {
        limiter = contexto.createDynamicsCompressor();
        const cfg = calcularHeadroomEQ([]).limiter;
        if (limiter.threshold) limiter.threshold.value = cfg.threshold;
        if (limiter.knee) limiter.knee.value = cfg.knee;
        if (limiter.ratio) limiter.ratio.value = cfg.ratio;
        if (limiter.attack) limiter.attack.value = cfg.attack;
        if (limiter.release) limiter.release.value = cfg.release;
        anterior.connect(limiter);
        anterior = limiter;
      }

      if (typeof contexto.createStereoPanner === 'function') {
        panner8d = contexto.createStereoPanner();
        if (panner8d?.pan) panner8d.pan.value = 0;
        anterior.connect(panner8d);
        anterior = panner8d;
      }

      ultimoNo = anterior;

      if (modoBarramento) {
        if (typeof contexto.createGain === 'function') {
          saidaCadeia = contexto.createGain();
          if (saidaCadeia?.gain) saidaCadeia.gain.value = 1;
          ultimoNo.connect(saidaCadeia);
        } else {
          saidaCadeia = ultimoNo;
        }
        const inseriu = barramento.inserirProcessador(filtros[0], saidaCadeia);
        if (!inseriu) {
          throw new Error('Não foi possível inserir a cadeia EQ no barramento.');
        }
      } else {
        // A RECONEXAO AO DESTINO E O PASSO QUE, SE FALTAR, SILENCIA O PLAYER.
        anterior.connect(contexto.destination);
      }

      estagioFinal = 'direto';
      return true;
    } catch (erro) {
      falha = erro?.message ?? 'Não foi possível iniciar o equalizador.';
      // Estado limpo: se a fonte foi criada no modo standalone mas a cadeia falhou
      // no meio, o audio JA sai pela AudioContext — entao tentamos ao menos ligar
      // direto no destino, para nao deixar silencio.
      if (!modoBarramento) {
        try { fonte?.connect(contexto.destination); } catch { /* sem saida */ }
      }
      contexto = null;
      fonte = null;
      filtros = [];
      preampGain = null;
      limiter = null;
      lowpassFiltro = null;
      karaokeNos = null;
      panner8d = null;
      saidaCadeia = null;
      ultimoNo = null;
      modoBarramento = false;
      estagioFinal = 'direto';
      return false;
    }
  }

  function aplicarLowpass(ativoLowpass, valores) {
    if (!ativoLowpass) {
      if (estagioFinal === 'lowpass') {
        restaurarBypassDireto();
      }
      return;
    }
    if (!garantirCadeia()) return;
    const dest = destinoFinal();
    if (!ultimoNo || !contexto || !dest) return;

    if (estagioFinal === 'karaoke') {
      restaurarBypassDireto();
    }

    if (!lowpassFiltro) {
      lowpassFiltro = contexto.createBiquadFilter();
      lowpassFiltro.type = 'lowpass';
    }
    lowpassFiltro.frequency.value = valores?.frequency ?? 900;
    if (lowpassFiltro.Q) lowpassFiltro.Q.value = valores?.Q ?? 0.9;

    if (estagioFinal !== 'lowpass') {
      try {
        desconectarSeguro(ultimoNo, dest);
        desconectarSeguro(lowpassFiltro);
        ultimoNo.connect(lowpassFiltro);
        lowpassFiltro.connect(dest);
        estagioFinal = 'lowpass';
      } catch {
        try {
          desconectarSeguro(ultimoNo);
          ultimoNo.connect(dest);
        } catch { /* segue */ }
        estagioFinal = 'direto';
      }
    }
  }

  function aplicarKaraoke(ativoKaraoke, valores) {
    if (!ativoKaraoke) {
      if (estagioFinal === 'karaoke') {
        restaurarBypassDireto();
      }
      return;
    }
    if (!garantirCadeia()) return;
    const dest = destinoFinal();
    if (
      !ultimoNo ||
      !contexto ||
      !dest ||
      typeof contexto.createChannelSplitter !== 'function' ||
      typeof contexto.createGain !== 'function' ||
      typeof contexto.createBiquadFilter !== 'function'
    ) {
      return;
    }

    const cutoffHz = valores?.bassCutoffHz ?? 160;
    const vocalReduction = valores?.vocalReduction ?? 1;

    if (estagioFinal === 'lowpass') {
      restaurarBypassDireto();
    }

    if (estagioFinal === 'karaoke' && karaokeNos) {
      if (karaokeNos.invertR?.gain) karaokeNos.invertR.gain.value = -vocalReduction;
      if (karaokeNos.sideHighpass?.frequency) karaokeNos.sideHighpass.frequency.value = cutoffHz;
      if (karaokeNos.bassLowpass?.frequency) karaokeNos.bassLowpass.frequency.value = cutoffHz;
      return;
    }

    try {
      // Mid-Side OOPS real com preservação de bumbo e sub-grave mono (<= 160 Hz):
      //   Ramo Side (voz central cancelada): ChannelSplitter(2) -> L + (-1 * R) -> highpass(160 Hz)
      //   Ramo Mono Bass (graves preservados): ChannelSplitter(2) -> 0.5 * (L + R) -> lowpass(160 Hz)
      const splitter = contexto.createChannelSplitter(2);
      const invertR = contexto.createGain();
      const sideSum = contexto.createGain();
      const sideHighpass = contexto.createBiquadFilter();
      const bassSum = contexto.createGain();
      const bassLowpass = contexto.createBiquadFilter();
      const karaokeOut = contexto.createGain();

      invertR.gain.value = -vocalReduction;
      sideSum.gain.value = 0.7071;
      sideHighpass.type = 'highpass';
      sideHighpass.frequency.value = cutoffHz;
      if (sideHighpass.Q) sideHighpass.Q.value = 0.707;

      bassSum.gain.value = 0.5;
      bassLowpass.type = 'lowpass';
      bassLowpass.frequency.value = cutoffHz;
      if (bassLowpass.Q) bassLowpass.Q.value = 0.707;

      karaokeOut.gain.value = 1;

      splitter.connect(sideSum, 0);
      splitter.connect(invertR, 1);
      invertR.connect(sideSum);
      sideSum.connect(sideHighpass);
      sideHighpass.connect(karaokeOut);

      splitter.connect(bassSum, 0);
      splitter.connect(bassSum, 1);
      bassSum.connect(bassLowpass);
      bassLowpass.connect(karaokeOut);

      karaokeOut.connect(dest);
      desconectarSeguro(ultimoNo, dest);
      ultimoNo.connect(splitter);

      karaokeNos = {
        splitter, invertR, sideSum, sideHighpass,
        bassSum, bassLowpass, karaokeOut,
      };
      estagioFinal = 'karaoke';
    } catch {
      desmontarEstagioKaraoke();
      try {
        desconectarSeguro(ultimoNo);
        ultimoNo.connect(dest);
      } catch { /* segue */ }
      estagioFinal = 'direto';
    }
  }

  function aplicarRotacao8d(ativo8d, valores) {
    desligarLfo8d();
    if (!ativo8d) return;
    if (!garantirCadeia() || !panner8d || typeof contexto.createOscillator !== 'function' || typeof contexto.createGain !== 'function') return;
    try {
      lfo8d = contexto.createOscillator();
      lfoGain8d = contexto.createGain();
      lfo8d.type = 'sine';
      lfo8d.frequency.value = valores?.rotationHz ?? 0.2;
      lfoGain8d.gain.value = valores?.depth ?? 0.85;
      lfo8d.connect(lfoGain8d);
      lfoGain8d.connect(panner8d.pan);
      lfo8d.start();
    } catch {
      desligarLfo8d();
    }
  }

  function aplicarTimescaleEmElemento(el, speed, preservesPitch) {
    if (!el || typeof el !== 'object') return;
    try {
      if ('preservesPitch' in el) el.preservesPitch = preservesPitch;
      if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = preservesPitch;
      if ('mozPreservesPitch' in el) el.mozPreservesPitch = preservesPitch;
      el.defaultPlaybackRate = speed;
      el.playbackRate = speed;
    } catch { /* elemento sintetico em teste */ }
  }

  function aplicarTimescale(speed, preservesPitch, opcoesChamada = {}) {
    const manterTomOriginal = Boolean(preservesPitch);
    aplicarTimescaleEmElemento(audio, speed, manterTomOriginal);
    const elB = resolverAudioB(opcoesChamada?.audioB);
    if (elB && elB !== audio) {
      aplicarTimescaleEmElemento(elB, speed, manterTomOriginal);
    }
    const cb = typeof opcoesChamada?.aoMudarTimescale === 'function'
      ? opcoesChamada.aoMudarTimescale
      : aoMudarTimescaleConfig;
    if (typeof cb === 'function') {
      try {
        cb({ velocidade: speed, manterTomOriginal });
      } catch { /* callback opcional nao pode derrubar o DSP */ }
    }
  }

  return {
    get disponivel() { return Boolean(contexto && filtros.length && (modoBarramento || fonte)); },
    get motivo() { return falha; },
    get ligado() { return ligado; },
    get contexto() { return contexto; },
    get efeitoAtivo() { return efeitoAtivo; },
    get lowpassAtivo() { return estagioFinal === 'lowpass'; },
    get karaokeAtivo() { return estagioFinal === 'karaoke'; },
    get estagioFinal() { return estagioFinal; },

    /** Aplica ganhos e estado. Devolve `true` quando a cadeia esta ativa. */
    aplicar(estado) {
      const ativo = estado?.ativo === true;
      const ganhos = normalizarGanhos(estado?.ganhos);
      const temGanho = ganhos.some((g) => g !== 0);
      if (!ativo || !temGanho) {
        ligado = false;
        if (this.disponivel) {
          for (const f of filtros) f.gain.value = 0;
          if (preampGain?.gain) preampGain.gain.value = 1;
        }
        return false;
      }

      if (!garantirCadeia()) { ligado = false; return false; }

      filtros.forEach((f, i) => {
        f.gain.value = ganhos[i] ?? 0;
      });
      if (preampGain?.gain) {
        const hr = calcularHeadroomEQ(ganhos);
        preampGain.gain.value = hr.preampLinear;
      }
      ligado = true;
      return true;
    },

    /** Aplica um efeito de estudio validado (nightcore, vaporwave, oito_d, lowpass, karaoke ou desligado). */
    aplicarEfeitoDSP(nome = 'desligado', entrada = {}, opcoesChamada = {}) {
      const alvo = String(nome || 'desligado');
      const eraTimescale = efeitoAtivo === 'nightcore' || efeitoAtivo === 'vaporwave';
      const opts = {
        audioB: opcoesChamada?.audioB ?? entrada?.audioB,
        aoMudarTimescale: opcoesChamada?.aoMudarTimescale ?? entrada?.aoMudarTimescale,
      };

      if (alvo === 'desligado' || alvo === 'off' || alvo === 'nenhum') {
        efeitoAtivo = 'desligado';
        desligarLfo8d();
        aplicarLowpass(false);
        aplicarKaraoke(false);
        aplicarTimescale(1, true, opts);
        return { ok: true, efeito: 'desligado', valores: {} };
      }
      const res = validarEfeitoDSP(alvo, entrada);
      if (!res.ok && !res.tag) return { ok: false, efeito: efeitoAtivo, erros: res.erros };
      efeitoAtivo = alvo;
      desligarLfo8d();
      aplicarLowpass(false);
      aplicarKaraoke(false);
      if (res.tipo === 'timescale') {
        aplicarTimescale(res.valores.speed, Boolean(res.valores.preservesPitch), opts);
      } else {
        if (eraTimescale) {
          aplicarTimescale(1, true, opts);
        }
        if (res.tipo === 'rotation') aplicarRotacao8d(true, res.valores);
        else if (res.tipo === 'lowpass') aplicarLowpass(true, res.valores);
        else if (res.tipo === 'karaoke') aplicarKaraoke(true, res.valores);
      }
      return { ok: res.ok, efeito: alvo, tag: res.tag, valores: res.valores };
    },

    /** Reaplica velocidade de timescale (nightcore/vaporwave) apos troca de faixa em ambos os decks. */
    reaplicarTimescaleSeAtivo(opcoesChamada = {}) {
      if (efeitoAtivo === 'nightcore' || efeitoAtivo === 'vaporwave') {
        const res = validarEfeitoDSP(efeitoAtivo);
        if (res.valores) {
          aplicarTimescale(res.valores.speed, Boolean(res.valores.preservesPitch), opcoesChamada);
        }
      }
    },

    /** Ganho efetivo de uma banda, para teste e para leitura. */
    ganhoDe(indice) {
      return filtros[indice]?.gain.value ?? 0;
    },

    /** Desliga sem desmontar: os filtros vao a zero e efeitos de estagio fazem bypass fisico. */
    desligar() {
      ligado = false;
      for (const f of filtros) f.gain.value = 0;
      if (preampGain?.gain) preampGain.gain.value = 1;
      desligarLfo8d();
      aplicarLowpass(false);
      aplicarKaraoke(false);
      if (efeitoAtivo === 'nightcore' || efeitoAtivo === 'vaporwave') {
        aplicarTimescale(1, true);
      }
      efeitoAtivo = 'desligado';
    },
  };
}

/** Alias explicito da API de estúdio para `criarCadeiaEQ`. */
export const criarCadeiaDeEqualizador = criarCadeiaEQ;

/** Os ganhos de um preset, prontos para aplicar. Reexportado por conveniencia. */
export { ganhosDoPreset, PRESETS };
