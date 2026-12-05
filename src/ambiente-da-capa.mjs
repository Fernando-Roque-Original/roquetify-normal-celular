// JavaScript ES2022 — Arquitetura Visual da Onda 4:
// Aura dinâmica da capa, cenas da vitrine e selo HUD de áudio.
// Módulo puro, sem innerHTML e sem imports com ?v=.

export const CHAVE_AURA_CAPA = "roquetify:aura-capa";
export const CHAVE_CENA_VITRINE = "roquetify:vitrine-cena";

export const MODOS_CENA_VITRINE = Object.freeze(["padrao", "cinema", "vinil"]);

export const ROTULOS_CENA_VITRINE = Object.freeze({
  padrao: "Cena: Padrão",
  cinema: "Cena: Cinema",
  vinil: "Cena: Vinil",
});

const ROTULOS_DSP = Object.freeze({
  "8d": "8D",
  oito_d: "8D",
  "oito-d": "8D",
  vaporwave: "Vaporwave",
  nightcore: "Nightcore",
  subgrave: "Sub-grave",
  sub_grave: "Sub-grave",
  "sub-grave": "Sub-grave",
  bassboost: "Sub-grave",
  noite: "Noite",
  noturno: "Noite",
  night: "Noite",
  lowpass: "Baixa fidelidade",
  lofi: "Baixa fidelidade",
  "lo-fi": "Baixa fidelidade",
  baixa_fidelidade: "Baixa fidelidade",
  "baixa-fidelidade": "Baixa fidelidade",
  reverb: "Reverb",
  slowed: "Slowed",
});

const ROTULOS_EQ = Object.freeze({
  rock: "Rock",
  pop: "Pop",
  baixo: "Baixo",
  vocal: "Vocal",
  agudo: "Agudo",
  eletronico: "Eletrônico",
  acustico: "Acústico",
  loudness: "Loudness",
  noturno: "Noturno",
  podcast: "Podcast",
  suave: "Suave",
  menos_grave: "Menos grave",
  menos_agudo: "Menos agudo",
  boost: "Boost",
  metal: "Metal",
  piano: "Piano",
  jazz: "Jazz",
  hiphop: "Hip-Hop",
  rnb: "R&B",
  classico: "Clássico",
  clube: "Clube",
  deep: "Deep",
  grave_pesado: "Grave pesado",
  rap_hiphop: "Rap/Hip-Hop",
  voz_nitida: "Voz nítida",
});

function limitar(valor, min, max) {
  return Math.min(max, Math.max(min, valor));
}

function canalHex(valor) {
  return limitar(Math.round(valor), 0, 255).toString(16).padStart(2, "0");
}

function rgbParaHex(r, g, b) {
  return `#${canalHex(r)}${canalHex(g)}${canalHex(b)}`;
}

function formatarRgb(r, g, b) {
  return `${limitar(Math.round(r), 0, 255)}, ${limitar(Math.round(g), 0, 255)}, ${limitar(Math.round(b), 0, 255)}`;
}

/**
 * Converte HSL (h em [0, 360), s e l em [0, 1]) para RGB [0..255].
 */
function hslParaRgb(h, s, l) {
  const matiz = ((h % 360) + 360) % 360;
  const sat = limitar(s, 0, 1);
  const lum = limitar(l, 0, 1);
  const c = (1 - Math.abs(2 * lum - 1)) * sat;
  const x = c * (1 - Math.abs(((matiz / 60) % 2) - 1));
  const m = lum - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (matiz < 60) {
    r1 = c; g1 = x;
  } else if (matiz < 120) {
    r1 = x; g1 = c;
  } else if (matiz < 180) {
    g1 = c; b1 = x;
  } else if (matiz < 240) {
    g1 = x; b1 = c;
  } else if (matiz < 300) {
    r1 = x; b1 = c;
  } else {
    r1 = c; b1 = x;
  }

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

/**
 * Converte RGB [0..255] para HSL (h em [0, 360), s e l em [0, 1]).
 */
function rgbParaHsl(r, g, b) {
  const rn = limitar(r, 0, 255) / 255;
  const gn = limitar(g, 0, 255) / 255;
  const bn = limitar(b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return [0, 0, l];
  }

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) {
    h = 60 * (((gn - bn) / delta) % 6);
  } else if (max === gn) {
    h = 60 * ((bn - rn) / delta + 2);
  } else {
    h = 60 * ((rn - gn) / delta + 4);
  }
  if (h < 0) h += 360;

  return [h, s, l];
}

function distanciaAngular(h1, h2) {
  const dif = Math.abs(h1 - h2) % 360;
  return dif > 180 ? 360 - dif : dif;
}

function hashFnv1a(texto) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function montarPaleta(rgb1, rgb2) {
  return {
    primaria: rgbParaHex(rgb1[0], rgb1[1], rgb1[2]),
    secundaria: rgbParaHex(rgb2[0], rgb2[1], rgb2[2]),
    rgbPrimaria: formatarRgb(rgb1[0], rgb1[1], rgb1[2]),
    rgbSecundaria: formatarRgb(rgb2[0], rgb2[1], rgb2[2]),
  };
}

function formatarNomeLegivel(valor, tabela) {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return "";
  const chave = bruto.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(tabela, chave)) {
    return tabela[chave];
  }
  const limpo = bruto.replace(/[_-]+/g, " ").trim();
  if (!limpo) return "";
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
}

/**
 * Cicla entre os modos de cena da vitrine: padrao -> cinema -> vinil -> padrao.
 * Qualquer valor desconhecido retorna `"padrao"`.
 */
export function proximaCenaVitrine(atual) {
  const indice = MODOS_CENA_VITRINE.indexOf(atual);
  if (indice === -1) return "padrao";
  return MODOS_CENA_VITRINE[(indice + 1) % MODOS_CENA_VITRINE.length];
}

/**
 * Lê o modo de cena da vitrine salvo no storage, com fallback seguro `"padrao"`.
 */
export function lerCenaVitrine(storage) {
  if (!storage || typeof storage.getItem !== "function") return "padrao";
  try {
    const valor = storage.getItem(CHAVE_CENA_VITRINE);
    return MODOS_CENA_VITRINE.includes(valor) ? valor : "padrao";
  } catch {
    return "padrao";
  }
}

/**
 * Valida e persiste o modo de cena da vitrine no storage.
 */
export function salvarCenaVitrine(storage, cena) {
  if (!MODOS_CENA_VITRINE.includes(cena)) return false;
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    storage.setItem(CHAVE_CENA_VITRINE, cena);
    return true;
  } catch {
    return false;
  }
}

/**
 * Carrega a preferência de aura dinâmica da capa (padrão `true`).
 * `"false"` ou `"0"` desativa a aura.
 */
export function carregarPreferenciaAura(storage) {
  if (!storage || typeof storage.getItem !== "function") return true;
  try {
    const bruto = storage.getItem(CHAVE_AURA_CAPA);
    if (bruto === null || bruto === undefined) return true;
    const normalizado = String(bruto).trim().toLowerCase();
    if (normalizado === "false" || normalizado === "0") return false;
    return true;
  } catch {
    return true;
  }
}

/**
 * Salva a preferência de aura dinâmica como `"1"` ou `"0"`.
 */
export function salvarPreferenciaAura(storage, ativo) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    storage.setItem(CHAVE_AURA_CAPA, ativo ? "1" : "0");
    return true;
  } catch {
    return false;
  }
}

/**
 * Gera uma paleta determinística (hash FNV-1a) harmoniosa e vibrante para uma faixa.
 */
export function paletaDeterministicaDaFaixa(item) {
  const semente = `${item?.id ?? ""}|${item?.name ?? item?.title ?? ""}|${item?.creator ?? item?.artist ?? ""}`;
  const hash = hashFnv1a(semente);

  const h1 = hash % 360;
  const h2 = (h1 + 42) % 360;
  const s1 = (68 + ((hash >>> 8) % 11)) / 100;
  const l1 = (48 + ((hash >>> 16) % 11)) / 100;
  const s2 = (68 + ((hash >>> 12) % 11)) / 100;
  const l2 = (48 + ((hash >>> 20) % 11)) / 100;

  return montarPaleta(hslParaRgb(h1, s1, l1), hslParaRgb(h2, s2, l2));
}

/**
 * Quantizador leve sobre dados RGBA (4 bytes por pixel).
 * Agrupa pixels válidos em 12 setores de matiz (30° cada) e escolhe primária + secundária.
 */
export function extrairPaletaDePixels(dadosRgba, fallbackItem = null) {
  if (!dadosRgba || typeof dadosRgba.length !== "number" || dadosRgba.length < 4) {
    return paletaDeterministicaDaFaixa(fallbackItem);
  }

  const buckets = Array.from({ length: 12 }, () => ({
    peso: 0,
    r: 0,
    g: 0,
    b: 0,
    contagem: 0,
  }));

  let totalValidos = 0;

  for (let i = 0; i + 3 < dadosRgba.length; i += 4) {
    const r = Number(dadosRgba[i]);
    const g = Number(dadosRgba[i + 1]);
    const b = Number(dadosRgba[i + 2]);
    const a = Number(dadosRgba[i + 3]);

    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
      continue;
    }
    if (a < 128) continue;

    const [h, s, l] = rgbParaHsl(r, g, b);
    if (l < 0.14 || l > 0.88 || s < 0.16) continue;

    const setor = Math.floor(h / 30) % 12;
    const equilibrioLuz = 1 - Math.abs(l - 0.5) * 1.4;
    const peso = 0.25 + s * Math.max(0.2, equilibrioLuz);

    const bucket = buckets[setor];
    bucket.peso += peso;
    bucket.r += limitar(r, 0, 255) * peso;
    bucket.g += limitar(g, 0, 255) * peso;
    bucket.b += limitar(b, 0, 255) * peso;
    bucket.contagem += 1;
    totalValidos += 1;
  }

  if (totalValidos === 0) {
    return paletaDeterministicaDaFaixa(fallbackItem);
  }

  const candidatos = buckets
    .filter((bucket) => bucket.contagem > 0 && bucket.peso > 0)
    .map((bucket) => {
      const r = bucket.r / bucket.peso;
      const g = bucket.g / bucket.peso;
      const b = bucket.b / bucket.peso;
      const [h, s, l] = rgbParaHsl(r, g, b);
      return { peso: bucket.peso, r, g, b, h, s, l };
    })
    .sort((a, b) => b.peso - a.peso);

  const primario = candidatos[0];
  const secundarioCandidato = candidatos.slice(1).find((c) => distanciaAngular(primario.h, c.h) >= 60);

  const rgb1 = [primario.r, primario.g, primario.b];
  const rgb2 = secundarioCandidato
    ? [secundarioCandidato.r, secundarioCandidato.g, secundarioCandidato.b]
    : hslParaRgb((primario.h + 42) % 360, primario.s, primario.l);

  return montarPaleta(rgb1, rgb2);
}

/**
 * Tenta extrair a paleta de um elemento `<img>` desenhando em canvas offscreen 16×16.
 * Nunca lança erro (imagens cross-origin sem CORS ou incompletas caem no fallback determinístico).
 */
export function extrairPaletaDaImagem(imgEl, fallbackItem = null) {
  if (!imgEl || imgEl.complete === false || !(Number(imgEl.naturalWidth) > 0)) {
    return paletaDeterministicaDaFaixa(fallbackItem);
  }

  const doc = imgEl.ownerDocument ?? globalThis.document;
  if (!doc || typeof doc.createElement !== "function") {
    return paletaDeterministicaDaFaixa(fallbackItem);
  }

  try {
    const canvas = doc.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") {
      return paletaDeterministicaDaFaixa(fallbackItem);
    }
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) ?? canvas.getContext("2d");
    if (!ctx || typeof ctx.drawImage !== "function" || typeof ctx.getImageData !== "function") {
      return paletaDeterministicaDaFaixa(fallbackItem);
    }
    ctx.drawImage(imgEl, 0, 0, 16, 16);
    const dados = ctx.getImageData(0, 0, 16, 16)?.data;
    return extrairPaletaDePixels(dados, fallbackItem);
  } catch {
    return paletaDeterministicaDaFaixa(fallbackItem);
  }
}

/**
 * Aplica as variáveis CSS da aura dinâmica no documento.
 */
export function aplicarAuraNoDocumento(doc, paleta, habilitada = true) {
  const root = doc?.documentElement;
  if (!root || !root.style || typeof root.style.setProperty !== "function") {
    return null;
  }

  const resolvida = paleta && typeof paleta.rgbPrimaria === "string" && typeof paleta.rgbSecundaria === "string"
    ? paleta
    : paletaDeterministicaDaFaixa(null);
  const ativa = Boolean(habilitada);

  root.style.setProperty("--aura-primaria", resolvida.rgbPrimaria);
  root.style.setProperty("--aura-secundaria", resolvida.rgbSecundaria);
  root.style.setProperty("--aura-opacidade", ativa ? "1" : "0");

  if (root.dataset && typeof root.dataset === "object") {
    root.dataset.auraCapa = ativa ? "ativa" : "desligada";
  }

  return resolvida;
}

/**
 * Descreve o selo HUD de áudio conforme DSP, EQ, reprodução offline e fonte.
 */
export function descreverSeloDeAudio({
  eqAtivo = false,
  eqPreset = "plano",
  efeitoDsp = "desligado",
  isOffline = false,
  sourceLabel = "",
} = {}) {
  const partes = [];

  const dspBruto = typeof efeitoDsp === "string" ? efeitoDsp.trim() : "";
  const dspChave = dspBruto.toLowerCase();
  const dspAtivo = Boolean(dspBruto && dspChave !== "desligado" && dspChave !== "off" && dspChave !== "none");

  if (dspAtivo) {
    partes.push(formatarNomeLegivel(dspBruto, ROTULOS_DSP));
  }

  const presetBruto = typeof eqPreset === "string" ? eqPreset.trim() : "";
  const presetChave = presetBruto.toLowerCase();
  const eqComPreset = Boolean(eqAtivo && presetBruto && presetChave !== "plano");

  if (eqComPreset) {
    partes.push(`EQ · ${formatarNomeLegivel(presetBruto, ROTULOS_EQ)}`);
  }

  if (isOffline) {
    partes.push("Offline");
  }

  if (partes.length === 0) {
    return {
      texto: sourceLabel ? String(sourceLabel) : "",
      destaque: false,
      titulo: "Abrir equalizador e efeitos de estúdio",
    };
  }

  const texto = partes.join(" · ");
  return {
    texto,
    destaque: true,
    titulo: `Áudio ativo: ${texto} — abrir equalizador e efeitos de estúdio`,
  };
}
