// JavaScript ES2022 — Barramento Web Audio Único do Roquetify.
//
// ===========================================================================
// POR QUE EXISTE UM ÚNICO BARRAMENTO DE ÁUDIO
// ===========================================================================
// `ctx.createMediaElementSource(el)` só pode ser chamado UMA ÚNICA VEZ na vida
// de um elemento `<audio>`. Quando EQ, Crossfade e Visualizador criavam cada um
// seu próprio `AudioContext` e sua própria fonte sobre o mesmo `<audio>`, o
// segundo consumidor lançava `InvalidStateError` e o grafo se fragmentava.
//
// Este módulo centraliza UM único `AudioContext` compartilhado, protegido por
// `WeakMap` por elemento `<audio>`, com o grafo unificado:
//
//   [sourceA -> fadeGainA] ─┐
//                           ├─> mixBus -> normGain (LUFS) -> entradaEQ
//   [sourceB -> fadeGainB] ─┘                                   │
//                                                   (slot EQ + DSP + Limiter)
//                                                               │
//                                                               v
//                                                       masterVolumeGain
//                                                               │
//                                        analisadorAgudo(4096) -> analisadorGrave(8192)
//                                                               │
//                                                        ctx.destination
//
// Regras de segurança acústica:
// - Nenhum método lança exceção; toda falha cai em estado observável (`motivo`)
//   e tenta preservar saída audível.
// - `inserirProcessador` conecta a saída do processador antes de alternar a
//   entrada e restaura o bypass direto em caso de erro, nunca silenciando o som.
// - Os dois analisadores ficam em SÉRIE (pass-through) para nunca dobrar o
//   volume na soma do `destination`.

export const ALVO_LUFS_PADRAO = -14;
export const CLAMP_NORMALIZACAO_DB_MIN = -9;
export const CLAMP_NORMALIZACAO_DB_MAX = 6;
export const RAMPA_NORMALIZACAO_SEG = 0.08;
export const RAMPA_VOLUME_SEG = 0.015;
export const FFT_PRINCIPAL = 4096;
export const FFT_DO_GRAVE = 8192;

/**
 * Registro por elemento `<audio>` garantindo que `createMediaElementSource`
 * seja chamado no máximo UMA vez na vida do elemento, nunca lançando
 * `InvalidStateError`.
 * @type {WeakMap<object, { contexto: object, fonte: object }>}
 */
const FONTES_POR_AUDIO = new WeakMap();

/**
 * Cache de barramento por elemento principal `audioA`, evitando criar
 * múltiplos `AudioContext` para o mesmo player.
 * @type {WeakMap<object, object>}
 */
const BARRAMENTOS_POR_AUDIO = new WeakMap();

function limitar(valor, min, max) {
  if (!Number.isFinite(valor)) return min;
  if (valor < min) return min;
  if (valor > max) return max;
  return valor;
}

function instanciarAudioContext(AudioContextImpl) {
  const impl = AudioContextImpl ?? globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (typeof impl !== 'function') return null;
  try {
    return new impl();
  } catch {
    try {
      return impl();
    } catch {
      return null;
    }
  }
}

function obterOuCriarFonte(contexto, elemento) {
  if (!contexto || !elemento || typeof elemento !== 'object') return null;
  const existente = FONTES_POR_AUDIO.get(elemento);
  if (existente) {
    // Mesmo AudioContext: reutiliza exatamente a mesma MediaElementAudioSourceNode.
    if (existente.contexto === contexto) return existente.fonte;
    // Elemento já vinculado a outro AudioContext: nunca chamar createMediaElementSource
    // uma segunda vez (evita InvalidStateError).
    return null;
  }
  if (typeof contexto.createMediaElementSource !== 'function') return null;
  const fonte = contexto.createMediaElementSource(elemento);
  if (!fonte) return null;
  FONTES_POR_AUDIO.set(elemento, { contexto, fonte });
  return fonte;
}

function agendarRampaGanho(param, contexto, alvo, duracaoSeg) {
  if (!param) return false;
  const valorSeguro = Number.isFinite(alvo) ? Math.max(0, alvo) : 1;
  const agora = Number.isFinite(contexto?.currentTime) ? contexto.currentTime : 0;
  try {
    if (
      typeof param.cancelScheduledValues === 'function' &&
      typeof param.setValueAtTime === 'function' &&
      typeof param.linearRampToValueAtTime === 'function'
    ) {
      const atual = Number.isFinite(param.value) ? param.value : valorSeguro;
      param.cancelScheduledValues(agora);
      param.setValueAtTime(atual, agora);
      param.linearRampToValueAtTime(valorSeguro, agora + duracaoSeg);
      return true;
    }
    param.value = valorSeguro;
    return true;
  } catch {
    try {
      param.value = valorSeguro;
      return true;
    } catch {
      return false;
    }
  }
}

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
 * Calcula o ganho linear e em dB para normalização de loudness (alvo -14 LUFS,
 * clamp seguro em [-9 dB, +6 dB]). Retorna ganho 1.0 (0 dB) quando desativado
 * ou sem medição válida.
 */
export function calcularGanhoNormalizacaoDb(loudnessDb, ativo = true) {
  if (ativo === false || loudnessDb === null || loudnessDb === undefined || loudnessDb === '') {
    return { ativo: false, ganhoDb: 0, ganhoLinear: 1 };
  }
  const medido = Number(loudnessDb);
  if (!Number.isFinite(medido)) {
    return { ativo: false, ganhoDb: 0, ganhoLinear: 1 };
  }
  const deltaDb = ALVO_LUFS_PADRAO - medido;
  const ganhoDb = limitar(deltaDb, CLAMP_NORMALIZACAO_DB_MIN, CLAMP_NORMALIZACAO_DB_MAX);
  const ganhoLinear = Math.pow(10, ganhoDb / 20);
  return { ativo: true, ganhoDb, ganhoLinear };
}

/**
 * Obtém ou cria o barramento Web Audio único para o par `(audioA, audioB)`.
 *
 * Montagem é *lazy* (`garantirMontado()`), preservando o caminho nativo até
 * que EQ, Crossfade, Visualizador ou Normalização precisem do grafo.
 */
export function obterOuCriarBarramentoAudio({
  audioA = null,
  audioB = null,
  AudioContextImpl = null,
} = {}) {
  if (audioA && typeof audioA === 'object' && BARRAMENTOS_POR_AUDIO.has(audioA)) {
    const existente = BARRAMENTOS_POR_AUDIO.get(audioA);
    if (audioB) existente.registrarDeckB?.(audioB);
    return existente;
  }

  let contexto = null;
  let sourceA = null;
  let sourceB = null;
  let audioBRef = audioB ?? null;
  let audioBConectado = null;
  let fadeGainA = null;
  let fadeGainB = null;
  let mixBus = null;
  let normGain = null;
  let entradaEQ = null;
  let masterVolumeGain = null;
  let analisadorAgudo = null;
  let analisadorGrave = null;
  let procEntrada = null;
  let procSaida = null;
  let falha = null;

  let normGanhoAtual = 1;
  let normDbAtual = 0;
  let volumeLinearAtual = 1;
  let volumePerceptualDefinido = false;
  let sinkIdAtual = '';
  let promessaRetomar = null;

  function aplicarVolumeUnitarioNosElementosSeControlado() {
    if (!volumePerceptualDefinido) return;
    for (const el of [audioA, audioBRef]) {
      if (!el || typeof el !== 'object') continue;
      try {
        if ('volume' in el) el.volume = 1;
      } catch { /* segue */ }
    }
  }

  function configurarAnalisador(no, fftSize) {
    if (!no) return;
    try { no.fftSize = fftSize; } catch { /* segue */ }
    try { no.smoothingTimeConstant = 0; } catch { /* segue */ }
    try { no.minDecibels = -90; } catch { /* segue */ }
    try { no.maxDecibels = -10; } catch { /* segue */ }
  }

  function ligarDeckBInterno(elB) {
    if (!contexto || !fadeGainB || !elB || typeof elB !== 'object') return false;
    if (audioBConectado === elB && sourceB) return true;
    let novaFonteB = null;
    try {
      novaFonteB = obterOuCriarFonte(contexto, elB);
      if (!novaFonteB) return false;
      if (sourceB && sourceB !== novaFonteB) {
        desconectarSeguro(sourceB, fadeGainB);
      }
      novaFonteB.connect(fadeGainB);
      sourceB = novaFonteB;
      audioBConectado = elB;
      if (volumePerceptualDefinido) {
        try { if ('volume' in elB) elB.volume = 1; } catch { /* segue */ }
      }
      return true;
    } catch {
      if (novaFonteB) desconectarSeguro(novaFonteB, fadeGainB);
      sourceB = null;
      audioBConectado = null;
      return false;
    }
  }

  function garantirMontado() {
    if (contexto && mixBus && normGain && entradaEQ && masterVolumeGain) return true;
    if (falha) return false;
    if (!audioA || typeof audioA !== 'object') {
      falha = 'Elemento de áudio principal ausente.';
      return false;
    }

    try {
      contexto = instanciarAudioContext(AudioContextImpl);
      if (
        !contexto ||
        typeof contexto.createMediaElementSource !== 'function' ||
        typeof contexto.createGain !== 'function'
      ) {
        falha = 'Web Audio API não disponível.';
        contexto = null;
        return false;
      }

      sourceA = obterOuCriarFonte(contexto, audioA);
      if (!sourceA) {
        falha = 'Elemento de áudio já vinculado a outro AudioContext.';
        contexto = null;
        return false;
      }

      fadeGainA = contexto.createGain();
      fadeGainB = contexto.createGain();
      mixBus = contexto.createGain();
      normGain = contexto.createGain();
      entradaEQ = contexto.createGain();
      masterVolumeGain = contexto.createGain();

      // Estado inicial seguro: A cheio (1), B mudo (0), barramento e mestre em ganho unitário
      // (ou no volume perceptual já solicitado antes da montagem).
      fadeGainA.gain.value = 1;
      fadeGainB.gain.value = 0;
      mixBus.gain.value = 1;
      normGain.gain.value = normGanhoAtual;
      entradaEQ.gain.value = 1;
      masterVolumeGain.gain.value = volumeLinearAtual;

      sourceA.connect(fadeGainA);
      fadeGainA.connect(mixBus);
      fadeGainB.connect(mixBus);

      if (audioBRef && typeof audioBRef === 'object') {
        ligarDeckBInterno(audioBRef);
      }

      mixBus.connect(normGain);
      normGain.connect(entradaEQ);

      if (procEntrada && procSaida) {
        entradaEQ.connect(procEntrada);
        procSaida.connect(masterVolumeGain);
      } else {
        entradaEQ.connect(masterVolumeGain);
      }

      if (typeof contexto.createAnalyser === 'function') {
        analisadorAgudo = contexto.createAnalyser();
        analisadorGrave = contexto.createAnalyser();
        configurarAnalisador(analisadorAgudo, FFT_PRINCIPAL);
        configurarAnalisador(analisadorGrave, FFT_DO_GRAVE);

        // Em SÉRIE (pass-through): ambos enxergam o sinal pós-master sem dobrar o volume na saída.
        masterVolumeGain.connect(analisadorAgudo);
        analisadorAgudo.connect(analisadorGrave);
        analisadorGrave.connect(contexto.destination);
      } else {
        masterVolumeGain.connect(contexto.destination);
      }

      aplicarVolumeUnitarioNosElementosSeControlado();

      if (sinkIdAtual && typeof contexto.setSinkId === 'function') {
        try {
          Promise.resolve(contexto.setSinkId(sinkIdAtual)).catch(() => {});
        } catch { /* segue */ }
      }

      return true;
    } catch (erro) {
      falha = erro?.message ?? 'Não foi possível montar o barramento de áudio.';
      try { sourceA?.connect?.(contexto?.destination); } catch { /* sem saída */ }
      try { sourceB?.connect?.(contexto?.destination); } catch { /* sem saída */ }
      contexto = null;
      sourceA = null;
      sourceB = null;
      audioBConectado = null;
      fadeGainA = null;
      fadeGainB = null;
      mixBus = null;
      normGain = null;
      entradaEQ = null;
      masterVolumeGain = null;
      analisadorAgudo = null;
      analisadorGrave = null;
      return false;
    }
  }

  function retomar() {
    if (!contexto) return Promise.resolve(false);
    if (contexto.state === 'closed') return Promise.resolve(false);
    if (
      (contexto.state === 'suspended' || contexto.state === 'interrupted') &&
      typeof contexto.resume === 'function'
    ) {
      if (promessaRetomar) return promessaRetomar;
      try {
        promessaRetomar = Promise.resolve(contexto.resume())
          .then(() => contexto !== null && contexto.state !== 'closed', () => false)
          .finally(() => { promessaRetomar = null; });
        return promessaRetomar;
      } catch {
        promessaRetomar = null;
        return Promise.resolve(false);
      }
    }
    return Promise.resolve(true);
  }

  function conectarDeckB(novoAudioB = audioBRef) {
    if (novoAudioB && typeof novoAudioB === 'object') {
      audioBRef = novoAudioB;
    }
    if (!audioBRef) return false;
    if (!garantirMontado()) return false;
    return ligarDeckBInterno(audioBRef);
  }

  function inserirProcessador(entrada, saida = entrada) {
    if (!entrada) {
      const antigaEntrada = procEntrada;
      const antigaSaida = procSaida;
      procEntrada = null;
      procSaida = null;
      if (!entradaEQ || !masterVolumeGain) return true;
      try {
        desconectarSeguro(entradaEQ, antigaEntrada ?? undefined);
        entradaEQ.connect(masterVolumeGain);
        if (antigaSaida) desconectarSeguro(antigaSaida, masterVolumeGain);
        return true;
      } catch {
        try {
          desconectarSeguro(entradaEQ);
          entradaEQ.connect(masterVolumeGain);
        } catch { /* segue */ }
        return false;
      }
    }

    const noSaida = saida ?? entrada;
    if (typeof noSaida.connect !== 'function') return false;

    if (!contexto) {
      if (!garantirMontado()) return false;
    }

    const antigaEntrada = procEntrada;
    const antigaSaida = procSaida;

    // Idempotente: não duplica a conexão do mesmo processador no masterVolumeGain (evita +6 dB).
    if (antigaEntrada === entrada && antigaSaida === noSaida) {
      return true;
    }

    try {
      // 1. Garante que noSaida não fique duplamente conectado e liga a saída ao mestre.
      desconectarSeguro(noSaida, masterVolumeGain);
      noSaida.connect(masterVolumeGain);
      // 2. Redireciona entradaEQ -> entrada do processador.
      desconectarSeguro(entradaEQ);
      entradaEQ.connect(entrada);
      // 3. Limpa saída anterior se distinta.
      if (antigaSaida && antigaSaida !== noSaida) {
        desconectarSeguro(antigaSaida, masterVolumeGain);
      }
      procEntrada = entrada;
      procSaida = noSaida;
      return true;
    } catch {
      // Rollback garantido: restaura ligação direta entradaEQ -> masterVolumeGain sem cortar som.
      try {
        desconectarSeguro(entradaEQ);
        entradaEQ.connect(masterVolumeGain);
      } catch { /* segue */ }
      procEntrada = null;
      procSaida = null;
      return false;
    }
  }

  function aplicarNormalizacaoDb(loudnessDb, ativo = true) {
    const calc = calcularGanhoNormalizacaoDb(loudnessDb, ativo);
    normDbAtual = calc.ganhoDb;
    normGanhoAtual = calc.ganhoLinear;
    if (normGain?.gain) {
      agendarRampaGanho(normGain.gain, contexto, calc.ganhoLinear, RAMPA_NORMALIZACAO_SEG);
    }
    return { ok: true, ...calc };
  }

  function aplicarVolumePerceptual(ganhoLinear) {
    const n = Number(ganhoLinear);
    const limpo = Number.isFinite(n) ? limitar(n, 0, 1) : 1;
    volumeLinearAtual = limpo;
    volumePerceptualDefinido = true;
    if (masterVolumeGain?.gain) {
      agendarRampaGanho(masterVolumeGain.gain, contexto, limpo, RAMPA_VOLUME_SEG);
      aplicarVolumeUnitarioNosElementosSeControlado();
    }
    return limpo;
  }

  async function definirDispositivoSaida(sinkId) {
    const id = String(sinkId ?? '');
    sinkIdAtual = id;
    if (!contexto || typeof contexto.setSinkId !== 'function') {
      return { ok: false, sinkId: id, motivo: 'setSinkId indisponível no AudioContext.' };
    }
    try {
      await contexto.setSinkId(id);
      return { ok: true, sinkId: id };
    } catch (erro) {
      return { ok: false, sinkId: id, motivo: erro?.message ?? 'Falha ao definir dispositivo de saída.' };
    }
  }

  function obterAnalisadores() {
    return {
      contexto,
      analisador: analisadorAgudo,
      analisadorDoGrave: analisadorGrave,
      barramento: mixBus,
      normGain,
      entradaEQ,
      fadeGainA,
      fadeGainB,
      mestre: masterVolumeGain,
    };
  }

  function alcaDeSaida() {
    if (!contexto || !mixBus || !masterVolumeGain) {
      return { alcanca: false, motivo: 'sem contexto' };
    }
    return {
      alcanca: true,
      nos: procEntrada ? 3 : 2,
      haEQ: Boolean(procEntrada && procSaida),
    };
  }

  function encerrar() {
    try { contexto?.close?.(); } catch { /* já fechado */ }
    if (audioA && typeof audioA === 'object') {
      BARRAMENTOS_POR_AUDIO.delete(audioA);
    }
    contexto = null;
    sourceA = null;
    sourceB = null;
    audioBConectado = null;
    fadeGainA = null;
    fadeGainB = null;
    mixBus = null;
    normGain = null;
    entradaEQ = null;
    masterVolumeGain = null;
    analisadorAgudo = null;
    analisadorGrave = null;
    procEntrada = null;
    procSaida = null;
    return true;
  }

  const instancia = {
    get disponivel() { return Boolean(contexto && mixBus && masterVolumeGain); },
    get motivo() { return falha; },
    get contexto() { return contexto; },
    get temProcessador() { return Boolean(procEntrada && procSaida); },
    get ganhoNormalizacao() { return normGanhoAtual; },
    get ganhoNormalizacaoDb() { return normDbAtual; },
    get volumeLinear() { return volumeLinearAtual; },
    get deckBConectado() { return Boolean(sourceB && audioBConectado); },

    registrarDeckB(novoAudioB) {
      if (novoAudioB && typeof novoAudioB === 'object') {
        audioBRef = novoAudioB;
        if (contexto) ligarDeckBInterno(audioBRef);
      }
    },

    garantirMontado,
    retomar,
    conectarDeckB,
    inserirProcessador,
    aplicarNormalizacaoDb,
    aplicarVolumePerceptual,
    definirDispositivoSaida,
    obterAnalisadores,
    alcaDeSaida,
    encerrar,
  };

  if (audioA && typeof audioA === 'object') {
    BARRAMENTOS_POR_AUDIO.set(audioA, instancia);
  }

  return instancia;
}
