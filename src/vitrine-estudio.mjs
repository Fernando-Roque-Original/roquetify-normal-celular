/**
 * Motor clean-room de Estúdio Visual & Áudio (Vitrine) para Roquetify:
 * curva de resposta EQ 10 bandas, espectro em 48 barras, controle de velocidade/tom,
 * exportação de letras LRC (padrão e palavra-a-palavra) e paleta determinística de 5 cores.
 * ESM puro compatível com navegador e Node.js, sem dependências externas.
 */

export const FREQUENCIAS_EQ_10 = Object.freeze([
  32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000
]);

export const ROTULOS_EQ_10 = Object.freeze([
  "32", "64", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"
]);

const LOG2_FREQ_MIN = Math.log2(20);
const LOG2_FREQ_MAX = Math.log2(20000);
const LOG2_BANDAS_EQ = Object.freeze(FREQUENCIAS_EQ_10.map((f) => Math.log2(f)));
const TAXA_AMOSTRAGEM_EQ = 48000;
const FATORES_Q_EQ_10 = Object.freeze(
  FREQUENCIAS_EQ_10.map((hz, i) => {
    const oct = Math.log2(hz);
    const abaixo = i > 0 ? Math.log2(FREQUENCIAS_EQ_10[i - 1]) : oct - 1.0;
    const acima = i + 1 < FREQUENCIAS_EQ_10.length ? Math.log2(FREQUENCIAS_EQ_10[i + 1]) : oct + 1.0;
    const bw = (oct - abaixo) / 2 + (acima - oct) / 2;
    const doisBw = Math.pow(2, bw);
    return Math.round((Math.sqrt(doisBw) / Math.max(1e-6, doisBw - 1)) * 1000) / 1000;
  })
);
const LIMITE_DB_EQ = 14;
const NUM_BARRAS_ESPECTRO = 48;

function limitar(valor, min, max) {
  if (!Number.isFinite(valor)) return min;
  if (valor < min) return min;
  if (valor > max) return max;
  return valor;
}

function corComAlpha(cor, alpha) {
  const a = limitar(alpha, 0, 1);
  if (typeof cor !== "string") {
    return `rgba(255, 77, 157, ${a})`;
  }
  const limpo = cor.trim();
  const hexCurto = /^#([0-9a-f]{3})$/i.exec(limpo);
  if (hexCurto) {
    const h = hexCurto[1];
    const r = parseInt(h[0] + h[0], 16);
    const g = parseInt(h[1] + h[1], 16);
    const b = parseInt(h[2] + h[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const hexLongo = /^#([0-9a-f]{6})$/i.exec(limpo);
  if (hexLongo) {
    const h = hexLongo[1];
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(limpo);
  if (rgbMatch) {
    const r = Math.round(limitar(Number(rgbMatch[1]), 0, 255));
    const g = Math.round(limitar(Number(rgbMatch[2]), 0, 255));
    const b = Math.round(limitar(Number(rgbMatch[3]), 0, 255));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return `rgba(255, 77, 157, ${a})`;
}

function resolverDimensaoCanvas(canvas, propClient, propAttr, padrao) {
  const temClient = typeof canvas[propClient] === "number";
  const temAttr = typeof canvas[propAttr] === "number";
  if (temClient && canvas[propClient] > 0) return canvas[propClient];
  if (temAttr && canvas[propAttr] > 0) return canvas[propAttr];
  if ((temClient && canvas[propClient] <= 0) || (temAttr && canvas[propAttr] <= 0)) {
    return 0;
  }
  return padrao;
}

function obterDprSeguro() {
  const win = typeof globalThis !== "undefined" ? globalThis.window : undefined;
  const dprBruto = win && Number.isFinite(win.devicePixelRatio) ? win.devicePixelRatio : 1;
  return Math.min(Math.max(dprBruto, 1), 2);
}

function normalizarGanhosEQ(ganhosDb) {
  const ganhos = new Float64Array(FREQUENCIAS_EQ_10.length);
  let maxAbs = 0;
  for (let k = 0; k < FREQUENCIAS_EQ_10.length; k += 1) {
    const bruto = ganhosDb && k < ganhosDb.length ? Number(ganhosDb[k]) : 0;
    const g = Number.isFinite(bruto) ? limitar(bruto, -LIMITE_DB_EQ, LIMITE_DB_EQ) : 0;
    ganhos[k] = g;
    const absG = Math.abs(g);
    if (absG > maxAbs) maxAbs = absG;
  }
  return { ganhos, maxAbs };
}

/**
 * Calcula a magnitude analítica exata em dB de um filtro Biquad RBJ/Web Audio
 * (`lowshelf`, `peaking`, `highshelf`) na frequência `freqHz`, utilizando a forma
 * numericamente estável em `phi = sin^2(w / 2)`.
 */
export function magnitudeBiquadDb(
  tipo,
  freqHz,
  freqCentroHz,
  ganhoDb,
  q = 1.414,
  taxaAmostragem = TAXA_AMOSTRAGEM_EQ
) {
  if (!Number.isFinite(ganhoDb) || Math.abs(ganhoDb) < 1e-6) return 0;
  if (!Number.isFinite(freqHz) || freqHz <= 0 || !Number.isFinite(freqCentroHz) || freqCentroHz <= 0) {
    return 0;
  }
  const fs = Number.isFinite(taxaAmostragem) && taxaAmostragem > 0 ? taxaAmostragem : TAXA_AMOSTRAGEM_EQ;
  const f0 = Math.min(freqCentroHz, fs * 0.495);
  const w0 = (2 * Math.PI * f0) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const A = Math.pow(10, ganhoDb / 40);

  let b0;
  let b1;
  let b2;
  let a0;
  let a1;
  let a2;

  if (tipo === "lowshelf") {
    const beta = Math.sqrt(2 * A) * sinW0;
    b0 = A * ((A + 1) - (A - 1) * cosW0 + beta);
    b1 = 2 * A * ((A - 1) - (A + 1) * cosW0);
    b2 = A * ((A + 1) - (A - 1) * cosW0 - beta);
    a0 = (A + 1) + (A - 1) * cosW0 + beta;
    a1 = -2 * ((A - 1) + (A + 1) * cosW0);
    a2 = (A + 1) + (A - 1) * cosW0 - beta;
  } else if (tipo === "highshelf") {
    const beta = Math.sqrt(2 * A) * sinW0;
    b0 = A * ((A + 1) + (A - 1) * cosW0 + beta);
    b1 = -2 * A * ((A - 1) + (A + 1) * cosW0);
    b2 = A * ((A + 1) + (A - 1) * cosW0 - beta);
    a0 = (A + 1) - (A - 1) * cosW0 + beta;
    a1 = 2 * ((A - 1) - (A + 1) * cosW0);
    a2 = (A + 1) - (A - 1) * cosW0 - beta;
  } else {
    const qSeguro = Number.isFinite(q) && q > 0.05 ? q : 1.414;
    const alpha = sinW0 / (2 * qSeguro);
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  }

  if (!Number.isFinite(a0) || Math.abs(a0) < 1e-12) return 0;
  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  const halfW = (Math.PI * Math.min(freqHz, fs * 0.499)) / fs;
  const sinHalf = Math.sin(halfW);
  const phi = sinHalf * sinHalf;

  const sumB = nb0 + nb1 + nb2;
  const sumA = 1 + na1 + na2;
  const num = sumB * sumB - 4 * (nb0 * nb1 + 4 * nb0 * nb2 + nb1 * nb2) * phi + 16 * nb0 * nb2 * phi * phi;
  const den = sumA * sumA - 4 * (na1 + 4 * na2 + na1 * na2) * phi + 16 * na2 * phi * phi;

  if (!(num > 0) || !(den > 0)) return 0;
  return 10 * Math.log10(num / den);
}

/**
 * Avalia o ganho analítico em dB da cascata dos 10 filtros Biquad ISO
 * (`lowshelf` 32 Hz, 8× `peaking` com Q real, `highshelf` 16 kHz) em `logFreq = log2(Hz)`,
 * preservando monotonicidade, ausência de overshoot e limites `[-14, +14] dB`.
 */
export function avaliarGanhoNaLogFreq(logFreq, ganhosDb, maxAbsOpcional) {
  let ganhos = ganhosDb;
  let maxAbs = maxAbsOpcional;
  if (maxAbs === undefined) {
    const norm = normalizarGanhosEQ(ganhosDb);
    ganhos = norm.ganhos;
    maxAbs = norm.maxAbs;
  }
  if (!Number.isFinite(logFreq) || !(maxAbs > 0)) return 0;

  const freqHz = Math.pow(2, logFreq);
  let somaDb = 0;
  let pesoAtivo = 0;
  const ultimaBanda = FREQUENCIAS_EQ_10.length - 1;

  for (let k = 0; k <= ultimaBanda; k += 1) {
    const g = ganhos[k];
    if (g === 0) continue;
    const tipo = k === 0 ? "lowshelf" : k === ultimaBanda ? "highshelf" : "peaking";
    const dbK = magnitudeBiquadDb(tipo, freqHz, FREQUENCIAS_EQ_10[k], g, FATORES_Q_EQ_10[k], TAXA_AMOSTRAGEM_EQ);
    somaDb += dbK;
    pesoAtivo += Math.abs(dbK) / maxAbs;
  }

  const denominador = pesoAtivo > 1 ? pesoAtivo : 1;
  return limitar(somaDb / denominador, -LIMITE_DB_EQ, LIMITE_DB_EQ);
}

/**
 * Calcula a curva composta de resposta do equalizador em escala logarítmica
 * de 20 Hz a 20.000 Hz a partir da cascata analítica real dos 10 filtros Biquad ISO.
 */
export function calcularCurvaDeRespostaEQ(ganhosDb = [], numPontos = 96) {
  const n = Math.max(1, Math.floor(Number.isFinite(numPontos) ? numPontos : 96));
  const resultado = new Float32Array(n);
  const { ganhos, maxAbs } = normalizarGanhosEQ(ganhosDb);

  if (maxAbs <= 0) return resultado;

  for (let i = 0; i < n; i += 1) {
    const t = n > 1 ? i / (n - 1) : 0.5;
    const logF = LOG2_FREQ_MIN + (LOG2_FREQ_MAX - LOG2_FREQ_MIN) * t;
    resultado[i] = avaliarGanhoNaLogFreq(logF, ganhos, maxAbs);
  }
  return resultado;
}

/**
 * Atualiza pontos de peak-hold (60 Hz / independente de taxa de quadros) para as 48 barras do espectro.
 */
export function atualizarPicosHold(bandas = [], picosAnteriores = null, dtMs = 1000 / 60, decaimentoPorSeg = 0.72) {
  const atuais = reamostrarBandasEspectro(bandas, NUM_BARRAS_ESPECTRO) ?? new Float32Array(NUM_BARRAS_ESPECTRO);
  const saida = new Float32Array(NUM_BARRAS_ESPECTRO);
  const dtSeg = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(0.25, dtMs / 1000) : 1 / 60;
  const queda = Math.max(0, Number.isFinite(decaimentoPorSeg) ? decaimentoPorSeg : 0.72) * dtSeg;

  for (let i = 0; i < NUM_BARRAS_ESPECTRO; i += 1) {
    const prevBruto = picosAnteriores && i < picosAnteriores.length ? Number(picosAnteriores[i]) : 0;
    const prev = Number.isFinite(prevBruto) ? limitar(prevBruto, 0, 1) : 0;
    const decaido = Math.max(0, prev - queda);
    saida[i] = Math.max(atuais[i], decaido);
  }
  return saida;
}

function reamostrarBandasEspectro(bandas, totalSaida = NUM_BARRAS_ESPECTRO) {
  if (!bandas || typeof bandas.length !== "number" || bandas.length === 0) {
    return null;
  }

  const origemLen = bandas.length;
  let pareceEscala255 = false;
  for (let i = 0; i < origemLen; i += 1) {
    const v = Number(bandas[i]);
    if (Number.isFinite(v) && v > 1.5) {
      pareceEscala255 = true;
      break;
    }
  }
  const divisor = pareceEscala255 ? 255 : 1;

  const saida = new Float32Array(totalSaida);
  if (origemLen === 1) {
    const v = limitar(Number(bandas[0]) / divisor, 0, 1);
    saida.fill(v);
    return saida;
  }

  if (origemLen >= totalSaida) {
    for (let i = 0; i < totalSaida; i += 1) {
      const inicio = Math.floor((i * origemLen) / totalSaida);
      const fim = Math.max(inicio + 1, Math.floor(((i + 1) * origemLen) / totalSaida));
      let soma = 0;
      let cont = 0;
      for (let j = inicio; j < fim && j < origemLen; j += 1) {
        const v = Number(bandas[j]);
        soma += Number.isFinite(v) ? limitar(v / divisor, 0, 1) : 0;
        cont += 1;
      }
      saida[i] = cont > 0 ? soma / cont : 0;
    }
  } else {
    for (let i = 0; i < totalSaida; i += 1) {
      const pos = (i / (totalSaida - 1)) * (origemLen - 1);
      const idx0 = Math.floor(pos);
      const idx1 = Math.min(origemLen - 1, idx0 + 1);
      const frac = pos - idx0;
      const v0 = limitar(Number(bandas[idx0]) / divisor, 0, 1);
      const v1 = limitar(Number(bandas[idx1]) / divisor, 0, 1);
      saida[i] = v0 + (v1 - v0) * frac;
    }
  }

  return saida;
}

function tracarBarraTopoArredondado(ctx, x, y, largura, altura, raio) {
  const r = Math.max(0, Math.min(raio, largura / 2, altura));
  const baseY = y + altura;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.lineTo(x + largura - r, y);
  ctx.quadraticCurveTo(x + largura, y, x + largura, y + r);
  ctx.lineTo(x + largura, baseY);
  ctx.closePath();
}

function definirTracejadoSeguro(ctx, padrao) {
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash(padrao);
  }
}

/**
 * Desenha o gráfico de Estúdio com linhas de referência (+6/0/-6 dB),
 * 48 barras de espectro ao vivo com gradiente vertical e curva de resposta EQ com pontos de banda.
 */
export function desenharCurvaEEspectroEQ(canvas, opcoes = {}) {
  if (!canvas || typeof canvas.getContext !== "function") {
    return { barrasDesenhadas: 0, pontosCurva: 0 };
  }

  const w = resolverDimensaoCanvas(canvas, "clientWidth", "width", 320);
  const h = resolverDimensaoCanvas(canvas, "clientHeight", "height", 140);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { barrasDesenhadas: 0, pontosCurva: 0 };
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { barrasDesenhadas: 0, pontosCurva: 0 };
  }

  const {
    bandas = [],
    ganhosDb = [],
    eqAtivo = true,
    corMarca = "#ff4d9d",
    temaClaro = false,
    picos = null
  } = opcoes || {};

  const dpr = obterDprSeguro();
  const larguraReal = Math.round(w * dpr);
  const alturaReal = Math.round(h * dpr);
  if (canvas.width !== larguraReal) canvas.width = larguraReal;
  if (canvas.height !== alturaReal) canvas.height = alturaReal;

  if (typeof ctx.setTransform === "function") {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  } else if (typeof ctx.scale === "function") {
    ctx.scale(dpr, dpr);
  }
  ctx.clearRect(0, 0, w, h);

  const padX = Math.min(10, w * 0.05);
  const padY = Math.min(12, h * 0.12);
  const areaW = Math.max(1, w - padX * 2);
  const areaH = Math.max(1, h - padY * 2);
  const baseY = h - padY;
  const corAtiva = typeof corMarca === "string" && corMarca.trim() ? corMarca.trim() : "#ff4d9d";

  const dbParaY = (db) => {
    const norm = limitar(db, -LIMITE_DB_EQ, LIMITE_DB_EQ) / LIMITE_DB_EQ;
    return padY + (0.5 - norm * 0.5) * areaH;
  };
  const yZero = dbParaY(0);

  // 1. Linhas de referência (+6 dB, 0 dB tracejada mais forte, -6 dB)
  const referencias = [
    { db: 6, tracejada: false },
    { db: 0, tracejada: true },
    { db: -6, tracejada: false }
  ];
  for (const ref of referencias) {
    const y = dbParaY(ref.db);
    ctx.save();
    ctx.beginPath();
    definirTracejadoSeguro(ctx, ref.tracejada ? [4, 4] : []);
    ctx.lineWidth = ref.tracejada ? 1.15 : 0.9;
    ctx.strokeStyle = ref.tracejada
      ? temaClaro ? "rgba(18, 22, 32, 0.22)" : "rgba(255, 255, 255, 0.20)"
      : temaClaro ? "rgba(18, 22, 32, 0.10)" : "rgba(255, 255, 255, 0.08)";
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + areaW, y);
    ctx.stroke();
    definirTracejadoSeguro(ctx, []);
    ctx.restore();
  }

  // 2. 48 barras verticais de espectro ao vivo (+ pontos opcionais de peak-hold 60 Hz)
  let barrasDesenhadas = 0;
  const espectro = reamostrarBandasEspectro(bandas, NUM_BARRAS_ESPECTRO);
  const picosReamostrados = reamostrarBandasEspectro(picos, NUM_BARRAS_ESPECTRO);
  if (espectro) {
    const gap = Math.min(2, areaW / (NUM_BARRAS_ESPECTRO * 3));
    const larguraBarra = Math.max(1, (areaW - gap * (NUM_BARRAS_ESPECTRO - 1)) / NUM_BARRAS_ESPECTRO);
    const raioTopo = Math.min(larguraBarra / 2, 3);

    ctx.save();
    for (let i = 0; i < NUM_BARRAS_ESPECTRO; i += 1) {
      const mag = espectro[i];
      const alturaBarra = Math.max(1.5, mag * areaH);
      const x = padX + i * (larguraBarra + gap);
      const y = baseY - alturaBarra;

      if (typeof ctx.createLinearGradient === "function") {
        const grad = ctx.createLinearGradient(0, y, 0, baseY);
        grad.addColorStop(0, corComAlpha(corAtiva, 0.88));
        grad.addColorStop(1, corComAlpha(corAtiva, 0.14));
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = corComAlpha(corAtiva, 0.56);
      }

      tracarBarraTopoArredondado(ctx, x, y, larguraBarra, alturaBarra, raioTopo);
      ctx.fill();

      if (picosReamostrados) {
        const magPico = Math.max(mag, picosReamostrados[i]);
        if (magPico > 0.01) {
          const alturaPico = Math.max(2, magPico * areaH);
          const yPico = Math.max(padY, Math.min(baseY - 2, baseY - alturaPico - 1.5));
          ctx.fillStyle = temaClaro
            ? corComAlpha(corAtiva, 0.92)
            : "rgba(255, 255, 255, 0.88)";
          if (typeof ctx.fillRect === "function") {
            ctx.fillRect(x, yPico, larguraBarra, 2);
          }
        }
      }

      barrasDesenhadas += 1;
    }
    ctx.restore();
  }

  // 3. Curva suave de resposta EQ (96 pontos)
  const curva = calcularCurvaDeRespostaEQ(ganhosDb, 96);
  const pontosCurva = curva.length;
  const xs = new Float64Array(pontosCurva);
  const ys = new Float64Array(pontosCurva);

  for (let i = 0; i < pontosCurva; i += 1) {
    const t = pontosCurva > 1 ? i / (pontosCurva - 1) : 0.5;
    xs[i] = padX + t * areaW;
    ys[i] = dbParaY(curva[i]);
  }

  // Preenchimento translúcido em direção à linha central de 0 dB
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(xs[0], yZero);
  for (let i = 0; i < pontosCurva; i += 1) {
    ctx.lineTo(xs[i], ys[i]);
  }
  ctx.lineTo(xs[pontosCurva - 1], yZero);
  ctx.closePath();

  const corBasePreenchimento = eqAtivo
    ? corAtiva
    : temaClaro ? "rgb(30, 36, 48)" : "rgb(210, 220, 235)";
  if (typeof ctx.createLinearGradient === "function") {
    const gradArea = ctx.createLinearGradient(0, padY, 0, baseY);
    gradArea.addColorStop(0, corComAlpha(corBasePreenchimento, eqAtivo ? 0.30 : 0.12));
    gradArea.addColorStop(0.5, corComAlpha(corBasePreenchimento, eqAtivo ? 0.05 : 0.02));
    gradArea.addColorStop(1, corComAlpha(corBasePreenchimento, eqAtivo ? 0.24 : 0.10));
    ctx.fillStyle = gradArea;
  } else {
    ctx.fillStyle = corComAlpha(corBasePreenchimento, eqAtivo ? 0.18 : 0.08);
  }
  ctx.fill();
  ctx.restore();

  // Traço principal de 2px da curva
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < pontosCurva; i += 1) {
    if (i === 0) ctx.moveTo(xs[i], ys[i]);
    else ctx.lineTo(xs[i], ys[i]);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (eqAtivo) {
    definirTracejadoSeguro(ctx, []);
    ctx.lineWidth = 2;
    ctx.strokeStyle = temaClaro ? corAtiva : "#ffffff";
    ctx.shadowColor = corComAlpha(corAtiva, temaClaro ? 0.25 : 0.55);
    ctx.shadowBlur = 5;
  } else {
    definirTracejadoSeguro(ctx, [5, 4]);
    ctx.lineWidth = 1.75;
    ctx.strokeStyle = temaClaro ? "rgba(18, 22, 32, 0.38)" : "rgba(255, 255, 255, 0.40)";
  }
  ctx.stroke();
  definirTracejadoSeguro(ctx, []);
  ctx.restore();

  // Pontos sutis nas 10 frequências centrais do EQ
  const { ganhos, maxAbs } = normalizarGanhosEQ(ganhosDb);
  ctx.save();
  for (let k = 0; k < LOG2_BANDAS_EQ.length; k += 1) {
    const logF = LOG2_BANDAS_EQ[k];
    const t = (logF - LOG2_FREQ_MIN) / (LOG2_FREQ_MAX - LOG2_FREQ_MIN);
    const x = padX + t * areaW;
    const ganhoPonto = avaliarGanhoNaLogFreq(logF, ganhos, maxAbs);
    const y = dbParaY(ganhoPonto);

    ctx.beginPath();
    ctx.arc(x, y, eqAtivo ? 3 : 2.2, 0, Math.PI * 2);
    ctx.fillStyle = eqAtivo
      ? corAtiva
      : temaClaro ? "rgba(18, 22, 32, 0.35)" : "rgba(255, 255, 255, 0.35)";
    ctx.fill();

    if (eqAtivo) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = temaClaro ? "rgba(255, 255, 255, 0.90)" : "rgba(255, 255, 255, 0.85)";
      ctx.stroke();
    }
  }
  ctx.restore();

  return { barrasDesenhadas, pontosCurva };
}

/** Alias de estúdio para `desenharCurvaEEspectroEQ` com suporte a peak-hold 60 Hz. */
export const desenharEstudioEQ = desenharCurvaEEspectroEQ;

/**
 * Normaliza parâmetros de velocidade [0.5, 2.0] (2 casas decimais) e preservação de tom.
 */
export function normalizarTempoETom(opcoes = {}) {
  const cfg = opcoes && typeof opcoes === "object" ? opcoes : {};
  const bruto = cfg.velocidade;
  const numero =
    bruto === null || bruto === undefined || bruto === "" || typeof bruto === "boolean"
      ? 1
      : Number(bruto);
  const valido = Number.isFinite(numero) ? numero : 1;
  const velocidade = Math.round(limitar(valido, 0.5, 2.0) * 100) / 100;
  const manterTomOriginal = cfg.manterTomOriginal !== false;

  return { velocidade, manterTomOriginal };
}

/**
 * Aplica velocidade e preservação de tom (com prefixos de compatibilidade) em HTMLMediaElement.
 */
export function aplicarVelocidadeETomNoAudio(audioEl, opcoes = {}) {
  const estado = normalizarTempoETom(opcoes);
  if (!audioEl || typeof audioEl !== "object") {
    return estado;
  }

  try {
    audioEl.playbackRate = estado.velocidade;
  } catch {
    // Elemento de mídia em estado não gravável
  }
  try {
    audioEl.defaultPlaybackRate = estado.velocidade;
  } catch {
    // Propriedade indisponível no alvo
  }
  try {
    audioEl.preservesPitch = estado.manterTomOriginal;
  } catch {
    // Propriedade padrão não suportada
  }
  try {
    audioEl.mozPreservesPitch = estado.manterTomOriginal;
  } catch {
    // Prefixo Gecko indisponível
  }
  try {
    audioEl.webkitPreservesPitch = estado.manterTomOriginal;
  } catch {
    // Prefixo WebKit indisponível
  }

  return estado;
}

/**
 * Formata o rótulo de velocidade em pt-BR (ex.: "1,00×", "0,85× · Slowed", "1,25× · Nightcore").
 */
export function formatarRotuloVelocidade(velocidade = 1, manterTomOriginal = true) {
  const { velocidade: v, manterTomOriginal: manter } = normalizarTempoETom({
    velocidade,
    manterTomOriginal
  });
  const base =
    Number(v).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }) + "×";

  if (!manter && v < 0.98) return `${base} · Slowed`;
  if (!manter && v > 1.02) return `${base} · Nightcore`;
  return base;
}

function sanitizarValorCabecalhoLrc(valor) {
  if (typeof valor !== "string") return "";
  return valor.replace(/[\r\n]+/g, " ").replace(/[[\]]/g, "").trim();
}

function sanitizarTextoLinhaLrc(valor) {
  if (typeof valor !== "string") return "";
  return valor.replace(/[\r\n]+/g, " ").trim();
}

function formatarCarimboLrc(ms) {
  const totalCentisegundos = Math.max(0, Math.round(ms / 10));
  const minutos = Math.floor(totalCentisegundos / 6000);
  const segundos = Math.floor((totalCentisegundos % 6000) / 100);
  const centisegundos = totalCentisegundos % 100;
  return (
    String(minutos).padStart(2, "0") +
    ":" +
    String(segundos).padStart(2, "0") +
    "." +
    String(centisegundos).padStart(2, "0")
  );
}

/**
 * Exporta linhas temporizadas para formato padrão .lrc, com suporte a metadados
 * ([ti], [ar], [al]) e marcações aprimoradas palavra-a-palavra (<mm:ss.xx> palavra).
 */
export function exportarLinhasParaLrc(linhas = [], meta = {}) {
  if (!Array.isArray(linhas) || linhas.length === 0) return "";

  const entradasValidas = [];
  for (let idx = 0; idx < linhas.length; idx += 1) {
    const item = linhas[idx];
    if (!item || typeof item !== "object") continue;
    const ms = Number(item.ms);
    if (!Number.isFinite(ms) || ms < 0) continue;

    const palavrasValidas = [];
    if (Array.isArray(item.words) && item.words.length > 0) {
      for (let wIdx = 0; wIdx < item.words.length; wIdx += 1) {
        const w = item.words[wIdx];
        if (!w || typeof w !== "object") continue;
        const wMs = Number(w.ms);
        const wTexto = sanitizarTextoLinhaLrc(w.text ?? w.texto ?? "");
        if (!Number.isFinite(wMs) || wMs < 0 || !wTexto) continue;
        palavrasValidas.push({ ms: wMs, text: wTexto, ordem: wIdx });
      }
      palavrasValidas.sort((a, b) => a.ms - b.ms || a.ordem - b.ordem);
    }

    const textoLinha = sanitizarTextoLinhaLrc(item.text ?? item.texto ?? "");
    if (palavrasValidas.length === 0 && !textoLinha) continue;

    entradasValidas.push({
      ms,
      ordem: idx,
      textoLinha,
      palavras: palavrasValidas
    });
  }

  if (entradasValidas.length === 0) return "";

  entradasValidas.sort((a, b) => a.ms - b.ms || a.ordem - b.ordem);

  const saida = [];
  const metaSeguro = meta && typeof meta === "object" ? meta : {};
  const titulo = sanitizarValorCabecalhoLrc(metaSeguro.ti ?? metaSeguro.titulo ?? metaSeguro.title ?? "");
  const artista = sanitizarValorCabecalhoLrc(metaSeguro.ar ?? metaSeguro.artista ?? metaSeguro.artist ?? "");
  const album = sanitizarValorCabecalhoLrc(metaSeguro.al ?? metaSeguro.album ?? "");

  if (titulo) saida.push(`[ti:${titulo}]`);
  if (artista) saida.push(`[ar:${artista}]`);
  if (album) saida.push(`[al:${album}]`);

  for (const entrada of entradasValidas) {
    const carimbo = formatarCarimboLrc(entrada.ms);
    if (entrada.palavras.length > 0) {
      const corpo = entrada.palavras
        .map((w) => `<${formatarCarimboLrc(w.ms)}> ${w.text}`)
        .join(" ");
      saida.push(`[${carimbo}] ${corpo}`);
    } else {
      saida.push(`[${carimbo}] ${entrada.textoLinha}`);
    }
  }

  return saida.join("\n");
}

function hashFnv1a32(texto) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function rgbParaHsl(r, g, b) {
  const rn = limitar(r, 0, 255) / 255;
  const gn = limitar(g, 0, 255) / 255;
  const bn = limitar(b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return { h: 0, s: 0, l };
  }

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === rn) {
    h = ((gn - bn) / delta) % 6;
  } else if (max === gn) {
    h = (bn - rn) / delta + 2;
  } else {
    h = (rn - gn) / delta + 4;
  }
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

function hslParaRgb(h, s, l) {
  const hNorm = ((h % 360) + 360) % 360;
  const sNorm = limitar(s, 0, 1);
  const lNorm = limitar(l, 0, 1);

  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((hNorm / 60) % 2) - 1));
  const m = lNorm - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hNorm < 60) {
    r1 = c; g1 = x; b1 = 0;
  } else if (hNorm < 120) {
    r1 = x; g1 = c; b1 = 0;
  } else if (hNorm < 180) {
    r1 = 0; g1 = c; b1 = x;
  } else if (hNorm < 240) {
    r1 = 0; g1 = x; b1 = c;
  } else if (hNorm < 300) {
    r1 = x; g1 = 0; b1 = c;
  } else {
    r1 = c; g1 = 0; b1 = x;
  }

  return [
    Math.round(limitar((r1 + m) * 255, 0, 255)),
    Math.round(limitar((g1 + m) * 255, 0, 255)),
    Math.round(limitar((b1 + m) * 255, 0, 255))
  ];
}

function extrairRgbValido(corBaseRgb) {
  if (!corBaseRgb || typeof corBaseRgb !== "object") return null;
  let r;
  let g;
  let b;
  if (typeof corBaseRgb.length === "number" && corBaseRgb.length >= 3) {
    r = Number(corBaseRgb[0]);
    g = Number(corBaseRgb[1]);
    b = Number(corBaseRgb[2]);
  } else if ("r" in corBaseRgb && "g" in corBaseRgb && "b" in corBaseRgb) {
    r = Number(corBaseRgb.r);
    g = Number(corBaseRgb.g);
    b = Number(corBaseRgb.b);
  } else {
    return null;
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return [limitar(r, 0, 255), limitar(g, 0, 255), limitar(b, 0, 255)];
}

/**
 * Gera uma paleta determinística de 5 cores [r, g, b] em atmosfera escura rica
 * (tom profundo principal, destaque luminoso, análogo elevado, complemento quente/frio
 * e âncora noturna), sempre com saturação >= 0.38 para evitar fallback acinzentado.
 */
export function gerarPaletaCincoCoresDeterministica(sementeTexto = "", corBaseRgb = null) {
  const sementeStr = typeof sementeTexto === "string" && sementeTexto.trim()
    ? sementeTexto.trim()
    : "roquetify-estudio";
  const hash = hashFnv1a32(sementeStr);
  const rgbBase = extrairRgbValido(corBaseRgb);

  let hBase;
  let sBase;
  let lAjuste;

  if (rgbBase) {
    const hsl = rgbParaHsl(rgbBase[0], rgbBase[1], rgbBase[2]);
    if (hsl.s < 0.14) {
      const hashRgb = hashFnv1a32(`${sementeStr}|${rgbBase[0]},${rgbBase[1]},${rgbBase[2]}`);
      hBase = hashRgb % 360;
      sBase = 0.62 + ((hashRgb >>> 8) % 20) / 100;
    } else {
      hBase = hsl.h;
      sBase = limitar(Math.max(hsl.s, 0.56), 0.54, 0.86);
    }
    lAjuste = limitar((hsl.l - 0.5) * 0.04, -0.02, 0.02);
  } else {
    hBase = hash % 360;
    sBase = 0.58 + ((hash >>> 9) % 26) / 100;
    lAjuste = (((hash >>> 17) % 9) - 4) * 0.004;
  }

  const deslocComplemento = (hash & 1) === 0 ? 156 : 204;

  const especificacoes = [
    // 1. Tom profundo principal
    { h: hBase, s: limitar(sBase * 0.96, 0.52, 0.86), l: limitar(0.24 + lAjuste, 0.18, 0.30) },
    // 2. Destaque luminoso (accent bloom)
    { h: hBase + 16, s: limitar(sBase * 1.08, 0.64, 0.92), l: limitar(0.46 + lAjuste, 0.40, 0.54) },
    // 3. Elevação análoga
    { h: hBase + 42, s: limitar(sBase * 0.98, 0.56, 0.88), l: limitar(0.34 + lAjuste, 0.28, 0.42) },
    // 4. Complemento quente/frio
    { h: hBase + deslocComplemento, s: limitar(sBase * 0.92, 0.52, 0.84), l: limitar(0.31 + lAjuste, 0.25, 0.38) },
    // 5. Âncora noturna (midnight anchor)
    { h: hBase + 332, s: limitar(sBase * 0.94, 0.54, 0.82), l: 0.14 }
  ];

  return especificacoes.map(({ h, s, l }) => hslParaRgb(h, s, l));
}

/**
 * Formata a compensação anti-clipping (headroom) em dB no padrão pt-BR
 * (ex.: "0,0 dB", "-3,9 dB"), evitando "-0,0 dB".
 */
export function formatarHeadroomDb(preampDb = 0) {
  const bruto = Number(preampDb);
  const limpo = !Number.isFinite(bruto) || Math.abs(bruto) < 0.05
    ? 0
    : Math.round(bruto * 10) / 10;
  return (
    limpo.toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    }) + " dB"
  );
}

/**
 * Reseta um slider de banda do EQ para 0 dB e dispara os eventos `input` e
 * `change` (com `bubbles: true`) para sincronizar áudio, curva e persistência.
 */
export function zerarBandaSliderEQ(slider) {
  if (!slider || typeof slider !== "object") return false;
  slider.value = "0";
  if (typeof slider.dispatchEvent === "function") {
    const EventCtor = typeof globalThis.Event === "function" ? globalThis.Event : null;
    const criarEvento = (tipo) =>
      EventCtor ? new EventCtor(tipo, { bubbles: true }) : { type: tipo, bubbles: true };
    slider.dispatchEvent(criarEvento("input"));
    slider.dispatchEvent(criarEvento("change"));
  }
  return true;
}

/**
 * Vincula duplo clique (`dblclick`) via delegação em um container de bandas do EQ
 * (`#vtr-eq-bands` ou `#eq-bandas`), resetando qualquer slider para 0 dB mesmo
 * quando os sliders forem montados dinamicamente após o boot.
 */
export function vincularResetDuploCliqueEQ(container, aoResetar) {
  if (!container || typeof container.addEventListener !== "function") {
    return () => {};
  }
  const aoDuploClique = (evento) => {
    const alvo = evento?.target;
    if (!alvo || typeof alvo !== "object") return;
    const ehRange =
      typeof alvo.tagName === "string" &&
      alvo.tagName.toUpperCase() === "INPUT" &&
      alvo.type === "range";
    const slider = ehRange
      ? alvo
      : typeof alvo.closest === "function"
        ? alvo.closest('input[type="range"]')
        : null;
    if (!slider) return;
    zerarBandaSliderEQ(slider);
    if (typeof aoResetar === "function") {
      aoResetar(slider);
    }
  };
  container.addEventListener("dblclick", aoDuploClique);
  return () => {
    container.removeEventListener?.("dblclick", aoDuploClique);
  };
}
