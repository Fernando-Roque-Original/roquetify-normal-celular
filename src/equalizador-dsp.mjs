// JavaScript ES2022 — Banco estendido de presets Studio EQ (10 bandas ISO),
// fatores Q por largura em oitavas, limiter anti-clipping e descritores DSP validados.
// Proveniencia MIT verificada (2026-12-04):
//   - Sandakan/Nora@e8ef8ae (MIT): src/renderer/src/other/equalizerData.ts:3-456
//   - ChocoMeow/Vocard@9447b0a (MIT): voicelink/filters.py:44-224,307-308,380-390
//   - crmne/spotifast@1b4b5dd (MIT): src/eq.rs:104-118,335-341 e src/limiter.rs:20-57

export const PRESETS_ESTUDIO = Object.freeze({
  loudness:    Object.freeze([5.2, 3.5, -0.6, -0.6, -2.6, -0.4, -1.6, -5.5, 4.5, 0.4]),
  noturno:     Object.freeze([-4.8, -3.2, -1.6, 0.8, 2.4, 3.2, 2.4, 0.8, -1.6, -3.2]),
  podcast:     Object.freeze([-4.3, -1.1, -0.4, 0.1, 3.0, 4.3, 4.8, 3.8, 1.8, -0.6]),
  suave:       Object.freeze([3.0, 0.9, -0.9, -1.8, -1.1, 2.8, 5.2, 6.0, 6.5, 7.2]),
  menos_grave: Object.freeze([-6.2, -4.5, -3.8, -3.0, -1.6, -0.4, -0.4, -0.4, -0.4, -0.4]),
  menos_agudo: Object.freeze([-0.4, -0.4, -0.4, -0.4, -0.4, -1.6, -3.0, -4.0, -4.8, -5.5]),
  boost:       Object.freeze([-1.5, 3.0, 3.0, 2.4, 2.4, 1.2, 1.8, 0.0, 3.0, 3.6]),
  metal:       Object.freeze([-0.3, 2.9, 2.7, -0.7, -2.7, -3.1, 0.0, 3.1, 5.7, 2.9]),
  piano:       Object.freeze([2.6, 1.6, -0.6, 2.1, 2.6, 0.6, 3.3, 4.0, 2.3, 3.0]),
  jazz:        Object.freeze([3.8, 2.3, 0.9, 1.8, -1.8, -1.8, -0.6, 1.1, 2.6, 3.5]),
  hiphop:      Object.freeze([4.5, 3.8, 0.9, 2.3, -1.3, -1.3, 1.1, -1.3, 1.8, 2.3]),
  rnb:         Object.freeze([2.1, 6.2, 5.5, 1.1, -2.8, -1.8, 2.1, 2.6, 2.3, 3.5]),
  classico:    Object.freeze([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.5, -3.7, -5.3]),
  clube:       Object.freeze([0.1, 0.1, 2.3, 3.5, 3.5, 3.5, 2.6, 0.1, 0.1, 0.2]),
  deep:        Object.freeze([4.5, 3.0, 1.3, 0.4, 2.3, 1.8, 1.1, -2.8, -4.0, -5.0]),
});

export const EFEITOS_DSP = Object.freeze({
  nightcore: Object.freeze({
    tag: 'nightcore',
    tipo: 'timescale',
    escopo: Object.freeze({ speed: [0.5, 2.0], preservesPitch: [0, 1] }),
    padrao: Object.freeze({ speed: 1.25, preservesPitch: 0 }),
  }),
  vaporwave: Object.freeze({
    tag: 'vaporwave',
    tipo: 'timescale',
    escopo: Object.freeze({ speed: [0.5, 2.0], preservesPitch: [0, 1] }),
    padrao: Object.freeze({ speed: 0.8, preservesPitch: 0 }),
  }),
  oito_d: Object.freeze({
    tag: '8d',
    tipo: 'rotation',
    escopo: Object.freeze({ rotationHz: [0.05, 2.0], depth: [0, 1] }),
    padrao: Object.freeze({ rotationHz: 0.2, depth: 0.85 }),
  }),
  lowpass: Object.freeze({
    tag: 'lowpass',
    tipo: 'lowpass',
    escopo: Object.freeze({ frequency: [200, 16000], Q: [0.5, 6.0] }),
    padrao: Object.freeze({ frequency: 900, Q: 0.9 }),
  }),
  karaoke: Object.freeze({
    tag: 'karaoke',
    rotulo: 'Karaokê',
    tipo: 'karaoke',
    escopo: Object.freeze({ bassCutoffHz: [60, 300], vocalReduction: [0, 1] }),
    padrao: Object.freeze({ bassCutoffHz: 160, vocalReduction: 1 }),
  }),
});

/**
 * Calcula fatores Q a partir das larguras de banda em oitavas (spotifast src/eq.rs:104-118).
 * @param {number[]} bandasHz
 * @returns {number[]}
 */
export function calcularFatoresQ(bandasHz) {
  if (!Array.isArray(bandasHz) || !bandasHz.length) return [];
  const oitavas = bandasHz.map((hz) => Math.log2(Math.max(1, Number(hz) || 1)));
  return oitavas.map((oct, i) => {
    const abaixo = i > 0 ? oitavas[i - 1] : oct - 1.0;
    const acima = i + 1 < oitavas.length ? oitavas[i + 1] : oct + 1.0;
    const bw = (oct - abaixo) / 2 + (acima - oct) / 2;
    const doisBw = Math.pow(2, bw);
    const q = Math.sqrt(doisBw) / Math.max(1e-6, doisBw - 1);
    return Math.round(q * 1000) / 1000;
  });
}

/**
 * Calcula pre-atenuacao proporcional de headroom e parametros de limiter soft-knee
 * anti-clipping (spotifast src/limiter.rs:20-27).
 * @param {number[]} ganhosDb
 */
export function calcularHeadroomEQ(ganhosDb) {
  const lista = Array.isArray(ganhosDb) ? ganhosDb : [];
  let maxBoost = 0;
  for (const g of lista) {
    const n = Number(g);
    if (Number.isFinite(n) && n > maxBoost) maxBoost = n;
  }
  const preampDb = maxBoost > 0 ? -Math.min(9, Math.round(maxBoost * 0.65 * 10) / 10) : 0;
  return {
    preampDb,
    preampLinear: Math.pow(10, preampDb / 20),
    limiter: Object.freeze({
      threshold: -1.0,
      knee: 2.0,
      ratio: 12.0,
      attack: 0.0015,
      release: 0.1,
    }),
  };
}

/**
 * Valida parametros DSP contra o escopo declarado (Vocard _init_with_scope).
 * Nunca lanca excecao; retorna `{ ok, tag, tipo, valores, erros }`.
 */
export function validarEfeitoDSP(nome, entrada = {}) {
  const def = EFEITOS_DSP[nome];
  if (!def) return { ok: false, tag: null, tipo: null, valores: null, erros: [`efeito desconhecido: ${String(nome)}`] };
  const dados = entrada && typeof entrada === 'object' ? entrada : {};
  const valores = {};
  const erros = [];
  for (const [prop, [min, max]] of Object.entries(def.escopo)) {
    const bruto = dados[prop] ?? def.padrao[prop];
    const num = Number(bruto);
    if (!Number.isFinite(num) || num < min || num > max) {
      erros.push(`${prop} fora do intervalo [${min}, ${max}]`);
      valores[prop] = Math.min(max, Math.max(min, Number.isFinite(num) ? num : def.padrao[prop]));
    } else {
      valores[prop] = num;
    }
  }
  return { ok: erros.length === 0, tag: def.tag, tipo: def.tipo, valores, erros };
}
