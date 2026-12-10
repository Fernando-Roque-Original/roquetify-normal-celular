// JavaScript ES2022 — Nucleo Studio Pedraotify: paletas com contraste WCAG,
// geracao deterministica de waveform, parser LRC avancado, mosaico 2x2,
// estantes de gosto personalizadas e temporizador de sono.
//
// Proveniencia MIT verificada:
//   - Clean-room ESM adaptation of pdaugusto/pedraotify@cc9ef725 (MIT License,
//     Copyright (c) 2026 Pedro pdaugusto: ColorMath.java, ThemeTokens.java,
//     LrcParser.java, TasteEngine.java, StudioPage.java)

import {
  fingerprintDeFaixa,
  limparArtistaParaFingerprint,
  normalizarCanonico,
} from './track-fingerprint.mjs';

const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;
const METADATA_LRC_RE = /^\[(ar|ti|al|by|re|ve|length|au|author|id|la|tool|offset)\s*:[^\]]*\]$/i;
const TIMESTAMP_LRC_RE = /\[(\d{1,3}):(\d{2})(?:[.,:](\d{1,3}))?\]/g;
const WORD_TAG_LRC_RE = /<\d{1,3}:[0-5]\d(?:[.,:]\d{1,3})?>/g;

function clampCanal(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(255, Math.max(0, Math.round(n)));
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n >= 1 ? 1 : n;
}

/**
 * Converte `#rgb`, `#rrggbb`, `#rrggbbaa` ou `rgb(r, g, b)` em `{ r, g, b }`.
 * Devolve `null` para entradas invalidas.
 */
export function hexParaRgb(hex) {
  if (typeof hex !== 'string') return null;
  const s = hex.trim();
  if (!s) return null;

  const mHex = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (mHex) {
    let d = mHex[1];
    if (d.length === 3) d = d[0] + d[0] + d[1] + d[1] + d[2] + d[2];
    return {
      r: parseInt(d.slice(0, 2), 16),
      g: parseInt(d.slice(2, 4), 16),
      b: parseInt(d.slice(4, 6), 16),
    };
  }

  const mRgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (mRgb) {
    return {
      r: clampCanal(mRgb[1]),
      g: clampCanal(mRgb[2]),
      b: clampCanal(mRgb[3]),
    };
  }

  return null;
}

/** Formata `{ r, g, b }` em `#RRGGBB` maiusculo. */
export function rgbParaHex(r, g, b) {
  const toHex = (c) => clampCanal(c).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function linearizarCanal(c8) {
  const c = clampCanal(c8) / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Luminancia relativa WCAG 2.1 (`0..1`). */
export function luminanciaRelativa(hex) {
  const rgb = hexParaRgb(hex);
  if (!rgb) return 0;
  return (
    0.2126 * linearizarCanal(rgb.r) +
    0.7152 * linearizarCanal(rgb.g) +
    0.0722 * linearizarCanal(rgb.b)
  );
}

/** Razao de contraste WCAG 2.1 (`1..21`). */
export function razaoDeContraste(hex1, hex2) {
  const l1 = luminanciaRelativa(hex1);
  const l2 = luminanciaRelativa(hex2);
  const clara = Math.max(l1, l2);
  const escura = Math.min(l1, l2);
  return (clara + 0.05) / (escura + 0.05);
}

function misturarRgb(a, b, t) {
  const f = clamp01(t);
  return {
    r: Math.round(a.r + (b.r - a.r) * f),
    g: Math.round(a.g + (b.g - a.g) * f),
    b: Math.round(a.b + (b.b - a.b) * f),
  };
}

/**
 * Ajusta a cor de acento para texto com contraste minimo >= 6.0:1 sobre `fundoHex`
 * (padrao OLED `#0A0C10`), preservando o matiz com o menor deslocamento possivel.
 */
export function ajustarTextoDeAcento(hex, fundoHex = '#0A0C10') {
  const baseRgb = hexParaRgb(hex);
  const fundoRgb = hexParaRgb(fundoHex) ?? { r: 10, g: 12, b: 16 };
  const fundoNormalizado = rgbParaHex(fundoRgb.r, fundoRgb.g, fundoRgb.b);
  const lumFundo = luminanciaRelativa(fundoNormalizado);
  const destino = lumFundo < 0.5 ? { r: 255, g: 255, b: 255 } : { r: 4, g: 5, b: 7 };
  const fallback = rgbParaHex(destino.r, destino.g, destino.b);
  if (!baseRgb) return fallback;

  const baseHex = rgbParaHex(baseRgb.r, baseRgb.g, baseRgb.b);
  const ALVO_CONTRASTE = 6.0;
  if (razaoDeContraste(baseHex, fundoNormalizado) >= ALVO_CONTRASTE) return baseHex;

  let lo = 0;
  let hi = 1;
  let melhor = fallback;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) * 0.5;
    const cand = misturarRgb(baseRgb, destino, mid);
    const candHex = rgbParaHex(cand.r, cand.g, cand.b);
    if (razaoDeContraste(candHex, fundoNormalizado) >= ALVO_CONTRASTE) {
      melhor = candHex;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return melhor;
}

/**
 * Escolhe `#040507` ou `#FFFFFF` para texto/icones sobre um fundo `hex`,
 * garantindo contraste WCAG >= 4.2:1 em qualquer cor.
 */
export function corSobreAcento(hex) {
  const rgb = hexParaRgb(hex);
  if (!rgb) return '#FFFFFF';
  const cor = rgbParaHex(rgb.r, rgb.g, rgb.b);
  const escuro = '#040507';
  const claro = '#FFFFFF';
  return razaoDeContraste(cor, escuro) >= razaoDeContraste(cor, claro) ? escuro : claro;
}

/** 8 paletas curadas de estudio adaptadas de ThemeTokens.java (MIT). */
export const PALETAS_PEDRAO = Object.freeze([
  Object.freeze({ id: 'verde-pedrao', nome: 'Verde Pedrão', cor: '#1ED760', destaqueSuave: '#6EE7A0' }),
  Object.freeze({ id: 'vermelho-brasa', nome: 'Vermelho Brasa', cor: '#FF2938', destaqueSuave: '#FF7A85' }),
  Object.freeze({ id: 'azul-eletrico', nome: 'Azul Elétrico', cor: '#38BDF8', destaqueSuave: '#7DD3FC' }),
  Object.freeze({ id: 'roxo-neon', nome: 'Roxo Neon', cor: '#A855F7', destaqueSuave: '#C084FC' }),
  Object.freeze({ id: 'rosa-choque', nome: 'Rosa Choque', cor: '#FF2E93', destaqueSuave: '#FF7ABF' }),
  Object.freeze({ id: 'laranja-sol', nome: 'Laranja Sol', cor: '#FF7A1A', destaqueSuave: '#FFA866' }),
  Object.freeze({ id: 'ouro-solar', nome: 'Ouro Solar', cor: '#FFBE0B', destaqueSuave: '#FFD866' }),
  Object.freeze({ id: 'ciano-glacial', nome: 'Ciano Glacial', cor: '#00E5CC', destaqueSuave: '#66F0E0' }),
]);

function hslParaHex(h, s, l) {
  const matiz = ((Number(h) % 360) + 360) % 360;
  const sat = clamp01(s / 100);
  const luz = clamp01(l / 100);
  const c = (1 - Math.abs(2 * luz - 1)) * sat;
  const x = c * (1 - Math.abs(((matiz / 60) % 2) - 1));
  const m = luz - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (matiz < 60) [r1, g1, b1] = [c, x, 0];
  else if (matiz < 120) [r1, g1, b1] = [x, c, 0];
  else if (matiz < 180) [r1, g1, b1] = [0, c, x];
  else if (matiz < 240) [r1, g1, b1] = [0, x, c];
  else if (matiz < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return rgbParaHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

function hashFnv1a64(texto) {
  const s = String(texto ?? 'roquetify');
  let hash = FNV_OFFSET_BASIS_64;
  for (let i = 0; i < s.length; i++) {
    hash ^= BigInt(s.charCodeAt(i));
    hash = (hash * FNV_PRIME_64) & MASK_64;
  }
  return hash === 0n ? 0x9e3779b97f4a7c15n : hash;
}

/**
 * Gera paleta deterministica de vinil escuro com contraste WCAG garantido
 * a partir da semente da faixa (titulo + artista).
 */
export function gerarGradienteVinil(seed = 'roquetify') {
  const h64 = hashFnv1a64(seed);
  const matiz = Number(h64 % 360n);
  const matizSecundario = (matiz + 38) % 360;
  const fundoExterno = hslParaHex(matiz, 24, 9);
  const fundoInterno = hslParaHex(matizSecundario, 32, 16);
  const acento = hslParaHex(matiz, 78, 56);
  const acentoTexto = ajustarTextoDeAcento(acento, fundoExterno);
  const sobreAcento = corSobreAcento(acento);
  return Object.freeze({
    matiz,
    fundoExterno,
    fundoInterno,
    acento,
    acentoTexto,
    sobreAcento,
    sulco: hslParaHex(matiz, 20, 24),
  });
}

/** Extrai monograma seguro de 1 a 2 caracteres do titulo ou artista da faixa. */
export function iniciaisDaFaixa(item = {}) {
  const obj = item && typeof item === 'object' ? item : {};
  const fonte = String(obj.name ?? obj.title ?? obj.creator ?? obj.artist ?? '').trim();
  if (!fonte) return 'RQ';
  const palavras = fonte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!palavras.length) return 'RQ';
  if (palavras.length === 1) return palavras[0].slice(0, 2).toUpperCase();
  return `${palavras[0][0]}${palavras[1][0]}`.toUpperCase();
}

/**
 * Gerador deterministico de waveform musical adaptado de ColorMath.buildTrackWaveform (MIT).
 * Usa FNV-1a 64-bit + xorshift64* (BigInt) identico em Node e browser, envelope
 * musical (intro/refrao/outro), acento ritmico e suavizacao [0.20, 0.60, 0.20],
 * estritamente em [0.18, 1.0].
 */
export function gerarWaveformDaFaixa(seedKey, barCount = 48) {
  const nBruto = Math.floor(Number(barCount));
  const count = Number.isFinite(nBruto) ? Math.min(128, Math.max(8, nBruto)) : 48;

  let state = hashFnv1a64(seedKey ?? 'roquetify');
  const nextFloat = () => {
    state ^= (state >> 12n) & MASK_64;
    state ^= (state << 25n) & MASK_64;
    state ^= (state >> 27n) & MASK_64;
    const out = (state * 0x2545f4914f6cdd1dn) & MASK_64;
    return Number((out >> 11n) & 0x1fffffffffffffn) / 9007199254740992;
  };

  const faseA = nextFloat() * Math.PI * 2;
  const faseB = nextFloat() * Math.PI * 2;
  const cruas = new Array(count);

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    let envelope = 1.0;
    if (t < 0.14) {
      envelope = 0.45 + 0.55 * (t / 0.14);
    } else if (t > 0.86) {
      envelope = 0.42 + 0.58 * ((1 - t) / 0.14);
    } else {
      const meio = (t - 0.14) / 0.72;
      envelope = 0.78 + 0.22 * Math.sin(meio * Math.PI);
    }

    const fraseado =
      0.5 +
      0.26 * Math.sin(t * Math.PI * 4 + faseA) +
      0.16 * Math.cos(t * Math.PI * 9 + faseB);
    const pulsoRitmico = i % 4 === 0 ? 0.14 : i % 2 === 0 ? 0.05 : -0.04;
    const ruido = (nextFloat() - 0.5) * 0.34;
    const nivel = (0.24 + 0.68 * fraseado + pulsoRitmico + ruido) * envelope;
    cruas[i] = Math.min(1.0, Math.max(0.18, nivel));
  }

  const suavizadas = new Array(count);
  for (let i = 0; i < count; i++) {
    const prev = cruas[Math.max(0, i - 1)];
    const curr = cruas[i];
    const next = cruas[Math.min(count - 1, i + 1)];
    const v = prev * 0.2 + curr * 0.6 + next * 0.2;
    suavizadas[i] = Math.round(Math.min(1.0, Math.max(0.18, v)) * 10000) / 10000;
  }
  return suavizadas;
}

/**
 * Parser LRC avancado adaptado de LrcParser.java (MIT).
 * Remove BOM UTF-8, suporta `#PLAIN`, `[offset:+-ms]`, multiplos timestamps por
 * linha, ignora tags de metadados e ordena cronologicamente.
 */
export function parseLrcAvancado(conteudo) {
  if (typeof conteudo !== 'string' || !conteudo.trim()) {
    return { lines: [], plainText: '', synced: false, offsetMs: 0 };
  }

  const semBom = conteudo.replace(/^\uFEFF/, '');
  const linhasBrutas = semBom.split(/\r?\n/);

  const primeiroNaoVazio = linhasBrutas.findIndex((l) => l.trim().length > 0);
  if (primeiroNaoVazio !== -1 && linhasBrutas[primeiroNaoVazio].trim().toUpperCase() === '#PLAIN') {
    const textoPlano = linhasBrutas.slice(primeiroNaoVazio + 1).join('\n').trim();
    return { lines: [], plainText: textoPlano, synced: false, offsetMs: 0 };
  }

  let offsetMs = 0;
  for (const linha of linhasBrutas) {
    const mOffset = /^\[offset\s*:\s*([+-]?\d+)\s*\]$/i.exec(linha.trim());
    if (mOffset) {
      const parsed = Number.parseInt(mOffset[1], 10);
      if (Number.isFinite(parsed)) offsetMs = parsed;
    }
  }

  const entradas = [];
  const linhasPlanas = [];
  let ordem = 0;

  for (const linha of linhasBrutas) {
    const aparada = linha.trim();
    if (!aparada) continue;
    if (METADATA_LRC_RE.test(aparada)) continue;

    TIMESTAMP_LRC_RE.lastIndex = 0;
    const marcadores = [...aparada.matchAll(TIMESTAMP_LRC_RE)];
    if (!marcadores.length) {
      linhasPlanas.push(aparada);
      continue;
    }

    const textoLimpo = aparada
      .replace(TIMESTAMP_LRC_RE, '')
      .replace(WORD_TAG_LRC_RE, '')
      .trim();

    for (const m of marcadores) {
      const minutos = Number.parseInt(m[1], 10);
      const segundos = Number.parseInt(m[2], 10);
      if (!Number.isFinite(minutos) || !Number.isFinite(segundos) || segundos >= 60) continue;
      let fracaoMs = 0;
      if (m[3]) {
        const f = m[3];
        if (f.length === 1) fracaoMs = Number.parseInt(f, 10) * 100;
        else if (f.length === 2) fracaoMs = Number.parseInt(f, 10) * 10;
        else fracaoMs = Number.parseInt(f.slice(0, 3), 10);
      }
      const brutoMs = (minutos * 60 + segundos) * 1000 + fracaoMs;
      const timeMs = Math.max(0, Math.round(brutoMs - offsetMs));
      entradas.push({ timeMs, text: textoLimpo, _ordem: ordem++ });
    }
  }

  if (!entradas.length) {
    return {
      lines: [],
      plainText: linhasPlanas.join('\n').trim(),
      synced: false,
      offsetMs,
    };
  }

  entradas.sort((a, b) => a.timeMs - b.timeMs || a._ordem - b._ordem);
  const lines = entradas.map(({ timeMs, text }) => ({ timeMs, text }));
  const plainText = lines
    .map((l) => l.text)
    .filter(Boolean)
    .join('\n');

  return { lines, plainText, synced: true, offsetMs };
}

/**
 * Busca binaria O(log n) para o indice da linha LRC ativa em `positionMs`.
 * Devolve `-1` antes da primeira marca ou quando a lista esta vazia.
 */
export function indiceDaLinhaAtiva(lines, positionMs) {
  if (!Array.isArray(lines) || !lines.length) return -1;
  const pos = Number(positionMs);
  if (!Number.isFinite(pos) || pos < lines[0].timeMs) return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let resposta = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].timeMs <= pos) {
      resposta = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return resposta;
}

function ehCapaValidaParaMosaico(url) {
  if (typeof url !== 'string') return false;
  const s = url.trim();
  if (!s) return false;
  if (/roquetify\.svg(?:$|[?#])/i.test(s)) return false;
  return /^(?:https?:\/\/|data:image\/|blob:)/i.test(s);
}

function extrairVideoIdValidoParaMosaico(faixa) {
  if (!faixa || typeof faixa !== 'object') return '';
  const candidatos = [
    faixa.videoId,
    typeof faixa.id === 'string' && /^(?:ytmusic|youtube):/.test(faixa.id)
      ? faixa.id.replace(/^(?:ytmusic|youtube):/, '')
      : '',
    typeof faixa.streamUrl === 'string' && /^(?:ytmusic|youtube):/.test(faixa.streamUrl)
      ? faixa.streamUrl.replace(/^(?:ytmusic|youtube):/, '')
      : '',
  ];
  for (const c of candidatos) {
    const s = String(c ?? '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  }
  return '';
}

/**
 * Seleciona ate 4 capas distintas e validas para montar mosaico 2x2 automatico.
 * Quando a faixa nao traz `artworkUrl`, deriva `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
 * se existir um `videoId` valido. Devolve `[]` quando existem menos de 4 capas unicas.
 */
export function selecionarCapasMosaico(faixas) {
  if (!Array.isArray(faixas) || faixas.length < 4) return [];
  const unicas = [];
  const vistas = new Set();

  for (const faixa of faixas) {
    let candidata =
      typeof faixa === 'string'
        ? faixa
        : faixa?.artworkUrl || faixa?.artwork || faixa?.cover || faixa?.thumbnail || '';
    if (!ehCapaValidaParaMosaico(candidata) && faixa && typeof faixa === 'object') {
      const videoId = extrairVideoIdValidoParaMosaico(faixa);
      if (videoId) {
        candidata = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      }
    }
    if (!ehCapaValidaParaMosaico(candidata)) continue;
    const limpa = candidata.trim();
    if (vistas.has(limpa)) continue;
    vistas.add(limpa);
    unicas.push(limpa);
    if (unicas.length === 4) return unicas;
  }

  return [];
}

function artistaPrimarioChave(item) {
  const bruto = limparArtistaParaFingerprint(item?.creator ?? item?.artist ?? '');
  const primeiro = bruto.split(/[,;&/]/)[0]?.trim() || bruto;
  return {
    chave: normalizarCanonico(primeiro),
    exibicao: primeiro || bruto,
  };
}

/**
 * Gera estantes personalizadas de gosto musical (adaptado de TasteEngine.java, MIT).
 * Pondera artistas por reproducoes + favoritos e deduplica faixas por fingerprint canonico.
 */
export function gerarEstantesDeGosto(historico = [], favoritos = [], catalogo = []) {
  const listaHistorico = Array.isArray(historico) ? historico : [];
  const listaFavoritos = Array.isArray(favoritos) ? favoritos : [];
  const listaCatalogo = Array.isArray(catalogo) ? catalogo : [];

  const afinidadePorArtista = new Map();
  const registrarAfinidade = (item, peso) => {
    if (!item || typeof item !== 'object') return;
    const { chave, exibicao } = artistaPrimarioChave(item);
    if (!chave) return;
    const atual = afinidadePorArtista.get(chave) ?? { chave, nome: exibicao, pontos: 0 };
    atual.pontos += peso;
    if (!atual.nome && exibicao) atual.nome = exibicao;
    afinidadePorArtista.set(chave, atual);
  };

  for (let i = 0; i < listaHistorico.length; i++) {
    const bonusRecencia = Math.max(0.1, 1 - i * 0.01);
    registrarAfinidade(listaHistorico[i], 1 + bonusRecencia * 0.25);
  }
  for (const fav of listaFavoritos) {
    registrarAfinidade(fav, 3);
  }

  const favoritosFp = new Set(listaFavoritos.filter(Boolean).map((f) => fingerprintDeFaixa(f)));
  const poolBruto = [...listaCatalogo, ...listaFavoritos, ...listaHistorico];
  const poolUnico = [];
  const vistosNoPool = new Set();
  for (const item of poolBruto) {
    if (!item || typeof item !== 'object' || !(item.name || item.title)) continue;
    const fp = fingerprintDeFaixa(item);
    if (vistosNoPool.has(fp)) continue;
    vistosNoPool.add(fp);
    poolUnico.push({ item, fp, artista: artistaPrimarioChave(item) });
  }

  if (!poolUnico.length) return [];

  const estantes = [];
  const pontuadas = poolUnico
    .map((entry) => {
      const af = afinidadePorArtista.get(entry.artista.chave)?.pontos ?? 0;
      const bonusFav = favoritosFp.has(entry.fp) ? 2 : 0;
      return { ...entry, score: af + bonusFav };
    })
    .sort((a, b) => b.score - a.score);

  const escolhidos = pontuadas.slice(0, 12).map((e) => e.item);
  if (escolhidos.length) {
    estantes.push({
      id: 'escolhidos-para-voce',
      titulo: 'Escolhidos para você',
      motivo: 'Baseado nos artistas que você mais ouve e curte',
      itens: escolhidos,
    });
  }

  const topArtistas = [...afinidadePorArtista.values()]
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, 2);

  for (const top of topArtistas) {
    const doArtista = poolUnico
      .filter((e) => e.artista.chave === top.chave)
      .slice(0, 12)
      .map((e) => e.item);
    if (!doArtista.length) continue;
    estantes.push({
      id: `porque-curte-${top.chave.replace(/\s+/g, '-')}`,
      titulo: `Porque você curte ${top.nome}`,
      artista: top.nome,
      motivo: `Faixas ligadas a ${top.nome}`,
      itens: doArtista,
    });
  }

  return estantes;
}

/**
 * Temporizador de sono (minutos 0|15|30|45|60 ou fim da faixa atual).
 * Permite injecao de relogio/agendadores para testes deterministicos.
 */
export function criarTemporizadorDeSono({
  aoDisparar = null,
  aoAtualizar = null,
  agora = () => Date.now(),
  agendarTimeout = globalThis.setTimeout?.bind(globalThis),
  cancelarTimeout = globalThis.clearTimeout?.bind(globalThis),
  agendarIntervalo = globalThis.setInterval?.bind(globalThis),
  cancelarIntervalo = globalThis.clearInterval?.bind(globalThis),
} = {}) {
  let ativo = false;
  let modo = 'desligado';
  let terminaEm = 0;
  let idTimeout = null;
  let idIntervalo = null;

  function limparAgendamentos() {
    if (idTimeout !== null) {
      cancelarTimeout?.(idTimeout);
      idTimeout = null;
    }
    if (idIntervalo !== null) {
      cancelarIntervalo?.(idIntervalo);
      idIntervalo = null;
    }
  }

  function estado() {
    if (!ativo) return { ativo: false, modo: 'desligado', restanteMs: 0 };
    if (modo === 'fim-da-faixa') {
      return { ativo: true, modo: 'fim-da-faixa', restanteMs: null };
    }
    return {
      ativo: true,
      modo: 'minutos',
      restanteMs: Math.max(0, terminaEm - agora()),
    };
  }

  function cancelar() {
    limparAgendamentos();
    ativo = false;
    modo = 'desligado';
    terminaEm = 0;
    const est = estado();
    aoAtualizar?.(est);
    return est;
  }

  function definirMinutos(min) {
    const n = Number(min);
    if (!Number.isFinite(n) || n <= 0) {
      return cancelar();
    }
    limparAgendamentos();
    const duracaoMs = Math.round(n * 60 * 1000);
    ativo = true;
    modo = 'minutos';
    terminaEm = agora() + duracaoMs;

    idTimeout = agendarTimeout?.(() => {
      if (!ativo || modo !== 'minutos') return;
      limparAgendamentos();
      ativo = false;
      modo = 'desligado';
      terminaEm = 0;
      const est = estado();
      aoAtualizar?.(est);
      aoDisparar?.({ motivo: 'minutos' });
    }, duracaoMs) ?? null;

    if (typeof aoAtualizar === 'function') {
      idIntervalo = agendarIntervalo?.(() => {
        if (!ativo || modo !== 'minutos') {
          limparAgendamentos();
          return;
        }
        aoAtualizar(estado());
      }, 1000) ?? null;
    }

    const est = estado();
    aoAtualizar?.(est);
    return est;
  }

  function definirFimDaFaixa() {
    limparAgendamentos();
    ativo = true;
    modo = 'fim-da-faixa';
    terminaEm = 0;
    const est = estado();
    aoAtualizar?.(est);
    return est;
  }

  function notificarFimDeFaixa() {
    if (!ativo || modo !== 'fim-da-faixa') return false;
    limparAgendamentos();
    ativo = false;
    modo = 'desligado';
    terminaEm = 0;
    const est = estado();
    aoAtualizar?.(est);
    aoDisparar?.({ motivo: 'fim-da-faixa' });
    return true;
  }

  return {
    definirMinutos,
    definirFimDaFaixa,
    notificarFimDeFaixa,
    cancelar,
    estado,
    destruir: cancelar,
  };
}
