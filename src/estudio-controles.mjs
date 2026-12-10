// Controles de Estúdio: Loop A–B, Fade Acústico do Sleep Timer e Skip de Silêncio Final.

const INTERVALO_MINIMO_LOOP_SEG = 0.25;
const ANTECIPACAO_RETORNO_LOOP_SEG = 0.08;
const PASSO_FADE_MS = 100;
const DURACAO_MINIMA_SKIP_SEG = 30;
const MARGEM_FIM_SKIP_SEG = 0.35;
const DURACAO_MINIMA_SILENCIO_CONTINUO_MS = 450;

/**
 * Formata segundos como `m:ss` (ex.: `1:05`). Valores inválidos retornam `--:--`.
 * @param {number} segundos
 * @returns {string}
 */
export function formatarTempoMarcador(segundos) {
  if (!Number.isFinite(segundos) || segundos < 0) return "--:--";
  const total = Math.floor(segundos);
  const minutos = Math.floor(total / 60);
  const resto = total % 60;
  return `${minutos}:${String(resto).padStart(2, "0")}`;
}

/**
 * Controlador puro de Loop A–B para repetição de seção de áudio.
 */
export function criarLoopAB() {
  let a = null;
  let b = null;

  function ativo() {
    return a !== null && b !== null && b > a + INTERVALO_MINIMO_LOOP_SEG;
  }

  function estado() {
    const estaAtivo = ativo();
    let rotulo = "Loop A–B inativo";
    if (estaAtivo) {
      rotulo = `Loop ${formatarTempoMarcador(a)} → ${formatarTempoMarcador(b)}`;
    } else if (a !== null) {
      rotulo = `Ponto A: ${formatarTempoMarcador(a)}`;
    }
    return { a, b, ativo: estaAtivo, rotulo };
  }

  function definirA(tempoSec, duracaoSec) {
    if (!Number.isFinite(tempoSec) || tempoSec < 0) return estado();
    if (Number.isFinite(duracaoSec) && duracaoSec > 0 && tempoSec >= duracaoSec) {
      return estado();
    }
    a = tempoSec;
    if (b !== null && b <= a + INTERVALO_MINIMO_LOOP_SEG) {
      b = null;
    }
    return estado();
  }

  function definirB(tempoSec, duracaoSec) {
    if (!Number.isFinite(tempoSec) || tempoSec < 0) return estado();
    if (Number.isFinite(duracaoSec) && duracaoSec > 0 && tempoSec > duracaoSec) {
      return estado();
    }
    if (a === null) {
      if (tempoSec > INTERVALO_MINIMO_LOOP_SEG) {
        a = 0;
        b = tempoSec;
      }
      return estado();
    }
    if (tempoSec > a + INTERVALO_MINIMO_LOOP_SEG) {
      b = tempoSec;
    }
    return estado();
  }

  function limpar() {
    a = null;
    b = null;
    return estado();
  }

  function deveVoltarParaA(tempoAtualSec) {
    if (!ativo()) return false;
    if (!Number.isFinite(tempoAtualSec)) return false;
    return tempoAtualSec >= b - ANTECIPACAO_RETORNO_LOOP_SEG;
  }

  return {
    definirA,
    definirB,
    limpar,
    ativo,
    deveVoltarParaA,
    estado,
  };
}

/**
 * Rampa acústica cosseno de atenuação gradual de volume para o Sleep Timer.
 * Ao terminar: pausa a reprodução, restaura o volume original e invoca `onConcluir`.
 * @param {{ obterVolume: () => number, definirVolume: (v: number) => void, pausar: () => void, agendar?: typeof setInterval, cancelar?: typeof clearInterval, agora?: () => number }} deps
 */
export function criarFadeDeSono({
  obterVolume,
  definirVolume,
  pausar,
  agendar = setInterval,
  cancelar = clearInterval,
  agora = Date.now,
}) {
  let timerId = null;
  let volumeOriginal = null;
  let rodando = false;

  function emAndamento() {
    return rodando;
  }

  function cancelarFade(restaurar = true) {
    if (timerId !== null) {
      cancelar(timerId);
      timerId = null;
    }
    const estavaRodando = rodando;
    const volSalvo = volumeOriginal;
    rodando = false;
    volumeOriginal = null;

    if (estavaRodando && restaurar && volSalvo !== null) {
      definirVolume?.(volSalvo);
    }
  }

  function finalizarFade(volSalvo, onConcluir) {
    if (timerId !== null) {
      cancelar(timerId);
      timerId = null;
    }
    rodando = false;
    volumeOriginal = null;

    definirVolume?.(0);
    try {
      pausar?.();
    } finally {
      definirVolume?.(volSalvo);
    }
    onConcluir?.();
  }

  function iniciar(duracaoMs = 8000, onConcluir) {
    if (rodando) {
      cancelarFade(true);
    }

    const volLido = Number(obterVolume?.());
    const volInicial = Number.isFinite(volLido) ? Math.max(0, Math.min(1, volLido)) : 1;
    const duracao = Number.isFinite(duracaoMs) && duracaoMs > 0 ? duracaoMs : 0;

    if (duracao === 0 || volInicial === 0) {
      finalizarFade(volInicial, onConcluir);
      return;
    }

    volumeOriginal = volInicial;
    rodando = true;
    const inicioMs = agora();

    const passo = () => {
      if (!rodando) return;
      const decorrido = Math.max(0, agora() - inicioMs);
      const progresso = Math.min(1, decorrido / duracao);

      if (progresso >= 1) {
        finalizarFade(volumeOriginal, onConcluir);
        return;
      }

      // Curva cosseno suave: inicia em 1 e decresce suavemente até 0.
      const fator = 0.5 * (1 + Math.cos(Math.PI * progresso));
      const proximoVolume = Math.max(0, Math.min(1, volumeOriginal * fator));
      definirVolume?.(proximoVolume);
    };

    timerId = agendar(passo, PASSO_FADE_MS);
  }

  return {
    iniciar,
    cancelar: cancelarFade,
    emAndamento,
  };
}

/**
 * Calcula RMS normalizado [0..1] a partir de PCM Float32Array ([-1..1]) ou
 * Uint8Array ([0..255] centrado em 128).
 * @param {Float32Array|Uint8Array|ArrayLike<number>} amostras
 * @returns {number}
 */
export function calcularRmsPcm(amostras) {
  if (!amostras || typeof amostras.length !== "number" || amostras.length === 0) {
    return 0;
  }

  const ehUint8 = amostras instanceof Uint8Array;
  let somaQuadrados = 0;

  for (let i = 0; i < amostras.length; i += 1) {
    let amostra;
    if (ehUint8) {
      amostra = (amostras[i] - 128) / 128;
    } else {
      const bruto = amostras[i];
      amostra = Number.isFinite(bruto) ? bruto : 0;
    }
    somaQuadrados += amostra * amostra;
  }

  const rms = Math.sqrt(somaQuadrados / amostras.length);
  return Math.max(0, Math.min(1, rms));
}

/**
 * Determina se o silêncio prolongado no trecho final da faixa deve disparar o pulo.
 */
export function devePularSilencioFinal({
  habilitado,
  tempoAtual,
  duracao,
  rmsAtual,
  janelaFinalSeg = 6,
  limiarRms = 0.012,
  jaPulouNestaFaixa = false,
  silencioContinuoMs,
  minimoSilencioMs = DURACAO_MINIMA_SILENCIO_CONTINUO_MS,
} = {}) {
  if (habilitado !== true || jaPulouNestaFaixa) return false;
  if (!Number.isFinite(duracao) || duracao < DURACAO_MINIMA_SKIP_SEG) return false;
  if (!Number.isFinite(tempoAtual) || tempoAtual < 0) return false;
  if (!Number.isFinite(janelaFinalSeg) || janelaFinalSeg <= 0) return false;
  if (!Number.isFinite(limiarRms) || limiarRms < 0) return false;

  const restante = duracao - tempoAtual;
  if (restante > janelaFinalSeg || restante < MARGEM_FIM_SKIP_SEG) return false;

  if (!Number.isFinite(rmsAtual) || rmsAtual < 0 || rmsAtual > limiarRms) return false;

  if (silencioContinuoMs !== undefined) {
    const duracaoSilencio = Number(silencioContinuoMs);
    const pisoMs = Number.isFinite(minimoSilencioMs) && minimoSilencioMs >= 0
      ? minimoSilencioMs
      : DURACAO_MINIMA_SILENCIO_CONTINUO_MS;
    if (!Number.isFinite(duracaoSilencio) || duracaoSilencio < pisoMs) return false;
  }

  return true;
}
