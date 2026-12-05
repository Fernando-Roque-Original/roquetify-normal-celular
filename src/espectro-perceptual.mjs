// JavaScript ES2022 — Helpers puros de interpolacao parabolica, peak-hold 60Hz,
// ponderacao perceptual (IEC 61672-1) e espelhamento bilateral para o visualizador.
// Proveniencia MIT verificada (2026-12-04):
//   - Geoxor/Amethyst@73bb10f (MIT): src/renderer/logic/math.ts:10-41
//   - crmne/spotifast@1b4b5dd (MIT): src/vis.rs:36-46
//   - Norma publica IEC 61672-1 (curva analitica A-weighting)
// Zero alocacao no hot path de renderizacao (escreve em TypedArrays pre-alocados).

export const PASSO_FIXO_MS = 1000 / 60;
export const MAX_PASSOS_CATCHUP = 2;
export const QUEDA_BARRA_PASSO = 0.05;
export const ACELERACAO_PICO = 1.1;
export const VELOCIDADE_INICIAL_PICO = 0.004;

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n >= 1 ? 1 : n;
}

/**
 * Ponderacao A (IEC 61672-1) normalizada para ganho 1.0 em 1000 Hz, com piso
 * suave para preservar sub-graves musicais (intensidade 0 = plano, 1 = curva A pura).
 * @param {number} hz
 * @param {number} [intensidade=0.35]
 * @returns {number}
 */
export function pesoPerceptualHz(hz, intensidade = 0.35) {
  const f = Number(hz);
  if (!Number.isFinite(f) || f <= 0) return 1;
  const f2 = f * f;
  const num = 12194 * 12194 * f2 * f2;
  const den =
    (f2 + 20.6 * 20.6) *
    Math.sqrt((f2 + 107.7 * 107.7) * (f2 + 737.9 * 737.9)) *
    (f2 + 12194 * 12194);
  if (!Number.isFinite(den) || den <= 0) return 1;
  const ra = num / den;
  const dbA = 20 * Math.log10(Math.max(ra, 1e-12)) + 2.0;
  const dbLimitado = Math.max(-12, Math.min(4, dbA));
  const ganhoA = Math.pow(10, dbLimitado / 20);
  const mix = Math.max(0, Math.min(1, Number(intensidade) || 0));
  return 1 + (ganhoA - 1) * mix;
}

/**
 * Reamostra espectro [0..1] para `destino.length` pontos usando interpolacao
 * parabolica de 3 pontos (adaptado de Geoxor/Amethyst@73bb10f math.ts:10-41).
 * @param {Float32Array|number[]} entrada
 * @param {Float32Array} destino
 * @param {{ logaritmico?: boolean }} [opcoes]
 * @returns {Float32Array}
 */
export function interpolarParabolico(entrada, destino, { logaritmico = false } = {}) {
  const nIn = entrada?.length ?? 0;
  const nOut = destino?.length ?? 0;
  if (!nOut) return destino;
  if (nIn <= 0) {
    destino.fill(0);
    return destino;
  }
  if (nIn === 1) {
    destino.fill(clamp01(entrada[0]));
    return destino;
  }
  const maxIdx = nIn - 1;
  const denom = Math.max(1, nOut - 1);
  for (let i = 0; i < nOut; i++) {
    const frac = i / denom;
    const pos = logaritmico ? Math.pow(maxIdx, frac) : frac * maxIdx;
    const base = Math.min(maxIdx, Math.max(0, Math.floor(pos)));
    const t = pos - base;
    const y0 = clamp01(entrada[Math.max(0, base - 1)]);
    const y1 = clamp01(entrada[base]);
    const y2 = clamp01(entrada[Math.min(maxIdx, base + 1)]);
    const a = (y0 - 2 * y1 + y2) * 0.5;
    const b = (y2 - y0) * 0.5;
    destino[i] = clamp01(a * t * t + b * t + y1);
  }
  return destino;
}

/**
 * Mapeia N bandas (grave -> agudo) em `destino` com simetria bilateral exata.
 * @param {Float32Array|number[]} bandas
 * @param {Float32Array} destino
 * @param {'centro'|'bordas'|'radial'} [modo='centro']
 * @returns {Float32Array}
 */
export function espelharBilateral(bandas, destino, modo = 'centro') {
  const nOut = destino?.length ?? 0;
  const nIn = bandas?.length ?? 0;
  if (!nOut || !nIn) {
    if (destino) destino.fill(0);
    return destino;
  }
  const metade = Math.ceil(nOut / 2);
  for (let j = 0; j < metade; j++) {
    const idxFonte = Math.min(nIn - 1, Math.floor((j * nIn) / metade));
    const v = clamp01(bandas[idxFonte]);
    if (modo === 'bordas' || modo === 'radial') {
      destino[j] = v;
      destino[nOut - 1 - j] = v;
    } else {
      const esq = metade - 1 - j;
      const dir = nOut - metade + j;
      if (esq >= 0) destino[esq] = v;
      if (dir < nOut) destino[dir] = v;
    }
  }
  return destino;
}

/**
 * Rastreador puro de peak-hold com acumulador de passo fixo (60 Hz) e gravidade
 * acelerada (adaptado de crmne/spotifast@1b4b5dd src/vis.rs:36-46).
 */
export function criarRastreadorDePicos(bandas = 48, {
  holdPassos = 10,
  velocidadeInicial = VELOCIDADE_INICIAL_PICO,
  aceleracao = ACELERACAO_PICO,
  passoMs = PASSO_FIXO_MS,
  maxCatchUp = MAX_PASSOS_CATCHUP,
} = {}) {
  const n = Math.max(1, Math.floor(Number(bandas) || 48));
  const picos = new Float32Array(n);
  const espera = new Uint16Array(n);
  const vel = new Float32Array(n);
  let acumuladorMs = 0;

  return {
    get picos() { return picos; },
    resetar() {
      picos.fill(0);
      espera.fill(0);
      vel.fill(0);
      acumuladorMs = 0;
    },
    atualizar(alturas, dtMs) {
      const dt = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 250) : passoMs;
      acumuladorMs += dt;
      let passos = Math.floor(acumuladorMs / passoMs);
      if (passos > maxCatchUp) {
        passos = maxCatchUp;
        acumuladorMs = 0;
      } else {
        acumuladorMs -= passos * passoMs;
      }
      const len = Math.min(n, alturas?.length ?? 0);
      for (let i = 0; i < len; i++) {
        const a = clamp01(alturas[i]);
        if (a >= picos[i]) {
          picos[i] = a;
          espera[i] = holdPassos;
          vel[i] = velocidadeInicial;
        }
      }
      for (let s = 0; s < passos; s++) {
        for (let i = 0; i < n; i++) {
          const alvo = i < len ? clamp01(alturas[i]) : 0;
          if (picos[i] <= alvo) {
            picos[i] = alvo;
            vel[i] = velocidadeInicial;
            continue;
          }
          if (espera[i] > 0) {
            espera[i] -= 1;
          } else {
            picos[i] = Math.max(alvo, picos[i] - vel[i]);
            vel[i] = Math.min(0.25, vel[i] * aceleracao);
          }
        }
      }
      return picos;
    },
  };
}
