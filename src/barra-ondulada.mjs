/**
 * Motor clean-room de barra de progresso senoidal (Canvas 2D) para Roquetify.
 * Compatível com navegador (DOM Canvas) e Node.js (ESM puro sem dependências externas).
 */

function limitar(valor, min, max) {
  if (!Number.isFinite(valor)) return min;
  if (valor < min) return min;
  if (valor > max) return max;
  return valor;
}

function smoothstepCubico(t) {
  const u = limitar(t, 0, 1);
  return u * u * (3 - 2 * u);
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

function tracarRetanguloArredondado(ctx, x, y, largura, altura, raio) {
  const r = Math.max(0, Math.min(raio, largura / 2, altura / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + largura - r, y);
  ctx.quadraticCurveTo(x + largura, y, x + largura, y + r);
  ctx.lineTo(x + largura, y + altura - r);
  ctx.quadraticCurveTo(x + largura, y + altura, x + largura - r, y + altura);
  ctx.lineTo(x + r, y + altura);
  ctx.quadraticCurveTo(x, y + altura, x, y + altura - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function desenharColcheteLoop(ctx, x, centroY, altura, lado, cor) {
  const meia = altura / 2;
  const serifa = lado === "A" ? 2.5 : -2.5;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = cor;
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.moveTo(x + serifa, centroY - meia);
  ctx.lineTo(x, centroY - meia);
  ctx.lineTo(x, centroY + meia);
  ctx.lineTo(x + serifa, centroY + meia);
  ctx.stroke();
  ctx.restore();
}

/**
 * Calcula a coordenada Y senoidal suavizada nas extremidades com smoothstep cúbico.
 * O envelope reduz suavemente em 10px na borda esquerda e 10px antes do ponto final;
 * quando o trecho é menor que 20px, escala proporcionalmente sem gerar NaN.
 */
export function calcularPontoDaOnda({
  x = 0,
  inicioX = 0,
  fimX = 0,
  centroY = 0,
  amplitudePx = 0,
  comprimentoOndaPx = 24,
  faseRad = 0
} = {}) {
  const cy = Number.isFinite(centroY) ? centroY : 0;
  const ini = Number.isFinite(inicioX) ? inicioX : 0;
  const fim = Number.isFinite(fimX) ? fimX : ini;
  const xAtual = Number.isFinite(x) ? x : ini;
  const amp = Number.isFinite(amplitudePx) ? amplitudePx : 0;
  const comp = Number.isFinite(comprimentoOndaPx) && comprimentoOndaPx > 0 ? comprimentoOndaPx : 24;
  const fase = Number.isFinite(faseRad) ? faseRad : 0;

  const largura = fim - ini;
  if (largura <= 0 || amp === 0) return cy;

  const margem = Math.min(10, largura / 2);
  const envInicio = smoothstepCubico((xAtual - ini) / margem);
  const envFim = smoothstepCubico((fim - xAtual) / margem);
  const escalaCurta = largura < 20 ? smoothstepCubico(largura / 20) : 1;
  const envelope = envInicio * envFim * escalaCurta;

  if (envelope <= 0) return cy;

  const angulo = ((xAtual - ini) / comp) * Math.PI * 2 - fase;
  return cy + Math.sin(angulo) * amp * envelope;
}

/**
 * Renderiza a barra de progresso senoidal em Canvas 2D com camadas ordenadas:
 * trilha não reproduzida, prévia de hover, marcadores de loop A-B, trecho reproduzido
 * (ondulado ou reto quando pausado/reduzido) e indicador de posição (thumb).
 */
export function desenharBarraOndulada(canvas, opcoes = {}) {
  if (!canvas || typeof canvas.getContext !== "function") {
    return { progressoX: 0, ampEfetiva: 0, largura: 0, altura: 0 };
  }

  const w = resolverDimensaoCanvas(canvas, "clientWidth", "width", 300);
  const h = resolverDimensaoCanvas(canvas, "clientHeight", "height", 26);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { progressoX: 0, ampEfetiva: 0, largura: 0, altura: 0 };
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { progressoX: 0, ampEfetiva: 0, largura: 0, altura: 0 };
  }

  const {
    progresso = 0,
    fase = 0,
    amplitude = 0,
    corMarca = "#ff4d9d",
    temaClaro = false,
    hoverRatio = null,
    loopA = null,
    loopB = null,
    variante = "dock"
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

  const padX = 6;
  const inicioX = padX;
  const fimTotalX = Math.max(inicioX + 1, w - padX);
  const extensao = fimTotalX - inicioX;
  const centroY = h / 2;
  const p = limitar(Number(progresso), 0, 1);
  const progressoX = inicioX + extensao * p;
  const corAtiva = typeof corMarca === "string" && corMarca.trim() ? corMarca.trim() : "#ff4d9d";

  const ampMax = variante === "vitrine" ? 4.2 : variante === "mini" ? 2.6 : 3.4;
  const ampEfetiva = ampMax * limitar(Number(amplitude), 0, 1);
  const compOnda = variante === "vitrine" ? 30 : variante === "mini" ? 20 : 24;
  const espessura = variante === "vitrine" ? 2.8 : 2.4;
  const faseAtual = Number.isFinite(fase) ? fase : 0;

  // 1. Trilha não reproduzida (progressoX .. fimTotalX)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(progressoX, centroY);
  ctx.lineTo(fimTotalX, centroY);
  ctx.lineCap = "round";
  ctx.lineWidth = 2;
  ctx.strokeStyle = temaClaro ? "rgba(18, 22, 32, 0.22)" : "rgba(255, 255, 255, 0.22)";
  ctx.stroke();
  ctx.restore();

  // 2. Prévia de hover
  const temHover = typeof hoverRatio === "number" && Number.isFinite(hoverRatio) && hoverRatio >= 0 && hoverRatio <= 1;
  if (temHover) {
    const hoverX = inicioX + extensao * hoverRatio;
    const minX = Math.min(progressoX, hoverX);
    const maxX = Math.max(progressoX, hoverX);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(minX, centroY);
    ctx.lineTo(maxX, centroY);
    ctx.lineCap = "round";
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = temaClaro ? "rgba(18, 22, 32, 0.32)" : "rgba(255, 255, 255, 0.34)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(hoverX, centroY, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = temaClaro ? "rgba(18, 22, 32, 0.48)" : "rgba(255, 255, 255, 0.58)";
    ctx.fill();
    ctx.restore();
  }

  // 3. Marcadores de Loop A-B
  const temLoopA = typeof loopA === "number" && Number.isFinite(loopA) && loopA >= 0 && loopA <= 1;
  const temLoopB = typeof loopB === "number" && Number.isFinite(loopB) && loopB >= 0 && loopB <= 1;
  if (temLoopA || temLoopB) {
    const loopAX = temLoopA ? inicioX + extensao * loopA : null;
    const loopBX = temLoopB ? inicioX + extensao * loopB : null;
    const alturaColchete = Math.min(Math.max(8, h - 6), variante === "vitrine" ? 14 : 12);

    if (temLoopA && temLoopB) {
      const faixaInicio = Math.min(loopAX, loopBX);
      const faixaLargura = Math.max(1, Math.abs(loopBX - loopAX));
      ctx.save();
      ctx.fillStyle = corComAlpha(corAtiva, temaClaro ? 0.16 : 0.22);
      ctx.fillRect(faixaInicio, centroY - alturaColchete / 2, faixaLargura, alturaColchete);
      ctx.restore();
    }

    const corColchete = temaClaro ? corComAlpha(corAtiva, 0.92) : "rgba(255, 255, 255, 0.88)";
    if (temLoopA) desenharColcheteLoop(ctx, loopAX, centroY, alturaColchete, "A", corColchete);
    if (temLoopB) desenharColcheteLoop(ctx, loopBX, centroY, alturaColchete, "B", corColchete);
  }

  // 4. Segmento reproduzido (inicioX .. progressoX)
  if (progressoX > inicioX) {
    ctx.save();
    ctx.beginPath();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = espessura;
    ctx.strokeStyle = corAtiva;

    if (ampEfetiva < 0.12) {
      ctx.moveTo(inicioX, centroY);
      ctx.lineTo(progressoX, centroY);
    } else {
      const passo = (progressoX - inicioX) > 360 ? 3 : 2;
      ctx.moveTo(inicioX, centroY);
      for (let x = inicioX + passo; x < progressoX; x += passo) {
        const y = calcularPontoDaOnda({
          x,
          inicioX,
          fimX: progressoX,
          centroY,
          amplitudePx: ampEfetiva,
          comprimentoOndaPx: compOnda,
          faseRad: faseAtual
        });
        ctx.lineTo(x, y);
      }
      ctx.lineTo(progressoX, centroY);
    }

    ctx.stroke();
    ctx.restore();
  }

  // 5. Indicador de posição (thumb em pílula vertical limpa)
  const thumbW = 4;
  const thumbH = variante === "vitrine" ? 16 : 14;
  const thumbX = progressoX - thumbW / 2;
  const thumbY = centroY - thumbH / 2;

  ctx.save();
  ctx.shadowColor = temaClaro ? "rgba(18, 22, 32, 0.18)" : "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
  tracarRetanguloArredondado(ctx, thumbX, thumbY, thumbW, thumbH, 2);
  ctx.fillStyle = temaClaro ? corAtiva : "#ffffff";
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = temaClaro ? "rgba(255, 255, 255, 0.65)" : "rgba(0, 0, 0, 0.25)";
  ctx.stroke();
  ctx.restore();

  return {
    progressoX,
    ampEfetiva,
    largura: w,
    altura: h
  };
}
