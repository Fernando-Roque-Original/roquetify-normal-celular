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

/**
 * Cria (uma vez) e mantem a cadeia do equalizador ligada a um elemento <audio>.
 *
 * Devolve um objeto com metodos; nenhum deles lanca. `disponivel` diz se a
 * cadeia chegou a ser montada — quando `false`, tudo aqui e inerte e o audio
 * segue o caminho normal.
 */
export function criarCadeiaEQ(audio, criarContexto = () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)()) {
  let contexto = null;
  let fonte = null;
  let filtros = [];
  let preampGain = null;
  let limiter = null;
  let lowpassFiltro = null;
  let panner8d = null;
  let lfo8d = null;
  let lfoGain8d = null;
  let ultimoNo = null;
  let ligado = false;
  let efeitoAtivo = 'desligado';
  let falha = null;

  function desligarLfo8d() {
    if (lfo8d) {
      try { lfo8d.stop(); } catch { /* ja parado */ }
      try { lfo8d.disconnect(); } catch { /* segue */ }
      lfo8d = null;
    }
    if (lfoGain8d) {
      try { lfoGain8d.disconnect(); } catch { /* segue */ }
      lfoGain8d = null;
    }
    if (panner8d?.pan) panner8d.pan.value = 0;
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
    if (contexto && fonte) return true;
    if (falha) return false;
    try {
      contexto = criarContexto();
      if (!contexto || typeof contexto.createMediaElementSource !== 'function') {
        falha = 'Web Audio API não disponível.';
        contexto = null;
        return false;
      }

      fonte = contexto.createMediaElementSource(audio);

      // A cadeia: fonte -> filtro[0] -> ... -> filtro[9] -> [preamp] -> [limiter] -> [panner] -> destino.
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

      let anterior = fonte;
      for (const f of filtros) { anterior.connect(f); anterior = f; }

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
      // A RECONEXAO AO DESTINO E O PASSO QUE, SE FALTAR, SILENCIA O PLAYER.
      anterior.connect(contexto.destination);
      return true;
    } catch (erro) {
      falha = erro?.message ?? 'Não foi possível iniciar o equalizador.';
      // Estado limpo: se a fonte foi criada mas a cadeia falhou no meio, o
      // audio JA sai pela AudioContext — entao tentamos ao menos ligar direto
      // no destino, para nao deixar silencio.
      try { fonte?.connect(contexto.destination); } catch { /* sem saida */ }
      fonte = null;
      filtros = [];
      preampGain = null;
      limiter = null;
      lowpassFiltro = null;
      panner8d = null;
      ultimoNo = null;
      return false;
    }
  }

  function aplicarLowpass(ativoLowpass, valores) {
    if (!ativoLowpass) {
      if (lowpassFiltro && contexto) {
        lowpassFiltro.frequency.value = 20000;
        if (lowpassFiltro.Q) lowpassFiltro.Q.value = 0.707;
      }
      return;
    }
    if (!garantirCadeia()) return;
    if (!lowpassFiltro && ultimoNo && contexto) {
      lowpassFiltro = contexto.createBiquadFilter();
      lowpassFiltro.type = 'lowpass';
      try { ultimoNo.disconnect(contexto.destination); } catch { /* segue */ }
      ultimoNo.connect(lowpassFiltro);
      lowpassFiltro.connect(contexto.destination);
    }
    if (lowpassFiltro) {
      lowpassFiltro.frequency.value = valores?.frequency ?? 900;
      if (lowpassFiltro.Q) lowpassFiltro.Q.value = valores?.Q ?? 0.9;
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

  function aplicarTimescale(speed, preservesPitch) {
    if (!audio) return;
    try {
      if ('preservesPitch' in audio) audio.preservesPitch = preservesPitch;
      if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = preservesPitch;
      if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = preservesPitch;
      audio.defaultPlaybackRate = speed;
      audio.playbackRate = speed;
    } catch { /* elemento sintetico em teste */ }
  }

  return {
    get disponivel() { return Boolean(contexto && fonte && filtros.length); },
    get motivo() { return falha; },
    get ligado() { return ligado; },
    get contexto() { return contexto; },
    get efeitoAtivo() { return efeitoAtivo; },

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

    /** Aplica um efeito de estudio validado (nightcore, vaporwave, oito_d, lowpass ou desligado). */
    aplicarEfeitoDSP(nome = 'desligado', entrada = {}) {
      const alvo = String(nome || 'desligado');
      if (alvo === 'desligado' || alvo === 'off' || alvo === 'nenhum') {
        efeitoAtivo = 'desligado';
        desligarLfo8d();
        aplicarLowpass(false);
        aplicarTimescale(1, true);
        return { ok: true, efeito: 'desligado', valores: {} };
      }
      const res = validarEfeitoDSP(alvo, entrada);
      if (!res.ok && !res.tag) return { ok: false, efeito: efeitoAtivo, erros: res.erros };
      efeitoAtivo = alvo;
      desligarLfo8d();
      aplicarLowpass(false);
      if (res.tipo === 'timescale') {
        aplicarTimescale(res.valores.speed, Boolean(res.valores.preservesPitch));
      } else {
        aplicarTimescale(1, true);
        if (res.tipo === 'rotation') aplicarRotacao8d(true, res.valores);
        else if (res.tipo === 'lowpass') aplicarLowpass(true, res.valores);
      }
      return { ok: res.ok, efeito: alvo, tag: res.tag, valores: res.valores };
    },

    /** Reaplica velocidade de timescale (nightcore/vaporwave) apos troca de faixa. */
    reaplicarTimescaleSeAtivo() {
      if (efeitoAtivo === 'nightcore' || efeitoAtivo === 'vaporwave') {
        const res = validarEfeitoDSP(efeitoAtivo);
        if (res.valores) aplicarTimescale(res.valores.speed, Boolean(res.valores.preservesPitch));
      }
    },

    /** Ganho efetivo de uma banda, para teste e para leitura. */
    ganhoDe(indice) {
      return filtros[indice]?.gain.value ?? 0;
    },

    /** Desliga sem desmontar: os filtros vao a zero. */
    desligar() {
      ligado = false;
      for (const f of filtros) f.gain.value = 0;
      if (preampGain?.gain) preampGain.gain.value = 1;
      desligarLfo8d();
      aplicarLowpass(false);
      if (efeitoAtivo === 'nightcore' || efeitoAtivo === 'vaporwave') {
        aplicarTimescale(1, true);
      }
      efeitoAtivo = 'desligado';
    },
  };
}

/** Os ganhos de um preset, prontos para aplicar. Reexportado por conveniencia. */
export { ganhosDoPreset, PRESETS };
