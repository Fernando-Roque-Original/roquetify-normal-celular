// JavaScript ES2022 — Resolucao, cache LRU, recuperacao assincrona e vinculo
// resiliente de capas de album (zero capa quebrada / zero resposta atrasada).

import {
  fingerprintDeFaixa,
  limparArtistaParaFingerprint,
  limparTituloParaFingerprint,
  normalizarCanonico,
} from './track-fingerprint.mjs';
import { gerarGradienteVinil, iniciaisDaFaixa } from './pedraotify-core.mjs';

const AUDIUS_MIRROR_HOSTS = Object.freeze([
  'discoveryprovider.audius.co',
  'creatornode2.audius.co',
  'creatornode.audius.co',
]);

const MAX_CACHE_CAPAS = 512;
const TTL_POSITIVO_MS = 6 * 60 * 60 * 1000;
const TTL_NEGATIVO_MS = 10 * 60 * 1000;

/** Cache LRU de resolucoes assincronas (inclui misses negativos). */
const cacheCapas = new Map();
/** Deduplicacao de requisicoes concorrentes por chave canonica. */
const requisicoesEmVoo = new Map();

/**
 * Valida se uma URL e uma capa exibivel real (http/https/data:image/blob),
 * rejeitando strings vazias e o icone generico `./icons/roquetify.svg`.
 */
export function ehUrlDeCapaValida(url) {
  if (typeof url !== 'string') return false;
  const limpa = url.trim();
  if (!limpa) return false;
  if (/roquetify\.svg(?:$|[?#])/i.test(limpa)) return false;
  if (/^https?:\/\/\S+$/i.test(limpa)) return true;
  if (/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(limpa)) return true;
  if (/^blob:\S+$/i.test(limpa)) return true;
  return false;
}

function extrairUrlDireta(item) {
  if (!item || typeof item !== 'object') return '';
  const diretas = [item.artworkUrl, item.artwork, item.cover, item.thumbnail];
  for (const cand of diretas) {
    if (typeof cand === 'string' && ehUrlDeCapaValida(cand)) return cand.trim();
    if (cand && typeof cand === 'object') {
      for (const chave of ['1000x1000', '480x480', '150x150', 'url']) {
        if (ehUrlDeCapaValida(cand[chave])) return cand[chave].trim();
      }
    }
  }
  return '';
}

function extrairVideoId(item) {
  if (!item || typeof item !== 'object') return '';
  const candidatos = [
    item.videoId,
    typeof item.id === 'string' && item.id.startsWith('ytmusic:') ? item.id.slice('ytmusic:'.length) : '',
    typeof item.streamUrl === 'string' && item.streamUrl.startsWith('ytmusic:')
      ? item.streamUrl.slice('ytmusic:'.length)
      : '',
  ];
  for (const c of candidatos) {
    const s = String(c ?? '').trim();
    if (/^[\w-]{6,}$/.test(s)) return s;
  }
  return '';
}

function ehCapaYoutube(url) {
  return /^https?:\/\/(?:i|img)\.ytimg\.com\/vi\/([\w-]{6,})\//i.test(String(url ?? '').trim())
    || /^https?:\/\/img\.youtube\.com\/vi\/([\w-]{6,})\//i.test(String(url ?? '').trim());
}

function videoIdDaUrlYoutube(url) {
  const s = String(url ?? '').trim();
  const m = /^https?:\/\/(?:(?:i|img)\.ytimg\.com|img\.youtube\.com)\/vi\/([\w-]{6,})\//i.exec(s);
  return m ? m[1] : '';
}

function extrairPartesDeArtista(artista) {
  const limpo = limparArtistaParaFingerprint(artista);
  if (!limpo) return { primario: '', partes: new Set(), completo: '' };
  const brutoPartes = limpo
    .split(/\s*(?:,|;|&|\bx\b|\bcom\b|\band\b|\bwith\b)\s*/i)
    .map((p) => normalizarCanonico(p))
    .filter(Boolean);
  const completo = normalizarCanonico(limpo);
  const primario = brutoPartes[0] || completo;
  return { primario, partes: new Set(brutoPartes), completo };
}

function artistasCombinam(artistaA, artistaB) {
  const a = extrairPartesDeArtista(artistaA);
  const b = extrairPartesDeArtista(artistaB);
  if (!a.primario || !b.primario) return false;
  if (a.completo === b.completo) return true;
  if (a.primario === b.primario) return true;
  if (a.partes.has(b.primario) || b.partes.has(a.primario)) return true;
  return false;
}

function achatarColecoes(colecoesConhecidas) {
  if (!Array.isArray(colecoesConhecidas)) return [];
  const saida = [];
  for (const entrada of colecoesConhecidas) {
    if (Array.isArray(entrada)) {
      for (const sub of entrada) {
        if (sub && typeof sub === 'object') saida.push(sub);
      }
    } else if (entrada && typeof entrada === 'object') {
      saida.push(entrada);
    }
  }
  return saida;
}

/**
 * Gera um disco de vinil glassmorfico deterministico em SVG inline (`data:image/svg+xml`).
 * Zero requisicoes externas, contraste WCAG garantido e `naturalWidth > 0` sempre.
 */
export function gerarCapaVinilSvg(item = {}) {
  const obj = item && typeof item === 'object' ? item : {};
  const semente = `${obj.name ?? obj.title ?? ''}|${obj.creator ?? obj.artist ?? ''}`;
  const paleta = gerarGradienteVinil(semente);
  const monograma = iniciaisDaFaixa(obj).replace(/[^A-Z0-9]/g, '').slice(0, 2) || 'RQ';

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="300" height="300">` +
    `<defs>` +
    `<radialGradient id="bg" cx="30%" cy="25%" r="80%">` +
    `<stop offset="0%" stop-color="${paleta.fundoInterno}"/>` +
    `<stop offset="100%" stop-color="${paleta.fundoExterno}"/>` +
    `</radialGradient>` +
    `<radialGradient id="glow" cx="50%" cy="50%" r="55%">` +
    `<stop offset="0%" stop-color="${paleta.acento}" stop-opacity="0.32"/>` +
    `<stop offset="100%" stop-color="${paleta.acento}" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<linearGradient id="sheen" x1="0%" y1="0%" x2="100%" y2="100%">` +
    `<stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.16"/>` +
    `<stop offset="45%" stop-color="#FFFFFF" stop-opacity="0"/>` +
    `<stop offset="100%" stop-color="${paleta.acento}" stop-opacity="0.14"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<rect width="300" height="300" fill="url(#bg)"/>` +
    `<rect width="300" height="300" fill="url(#glow)"/>` +
    `<circle cx="150" cy="150" r="118" fill="#090B0F" fill-opacity="0.92" stroke="${paleta.acento}" stroke-opacity="0.35" stroke-width="2"/>` +
    `<circle cx="150" cy="150" r="102" fill="none" stroke="${paleta.sulco}" stroke-opacity="0.55" stroke-width="1"/>` +
    `<circle cx="150" cy="150" r="88" fill="none" stroke="${paleta.sulco}" stroke-opacity="0.45" stroke-width="1"/>` +
    `<circle cx="150" cy="150" r="74" fill="none" stroke="${paleta.sulco}" stroke-opacity="0.4" stroke-width="1"/>` +
    `<circle cx="150" cy="150" r="60" fill="none" stroke="${paleta.sulco}" stroke-opacity="0.35" stroke-width="1"/>` +
    `<circle cx="150" cy="150" r="118" fill="url(#sheen)"/>` +
    `<circle cx="150" cy="150" r="46" fill="${paleta.acento}" fill-opacity="0.94"/>` +
    `<circle cx="150" cy="150" r="42" fill="none" stroke="${paleta.sobreAcento}" stroke-opacity="0.22" stroke-width="1.5"/>` +
    `<text x="150" y="159" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="30" font-weight="800" letter-spacing="2" fill="${paleta.sobreAcento}">${monograma}</text>` +
    `<circle cx="150" cy="150" r="5" fill="${paleta.fundoExterno}" fill-opacity="0.55"/>` +
    `</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Resolve a melhor capa disponivel de forma sincrona:
 *   1. URL direta valida no proprio item;
 *   2. Heranca por fingerprint canonico ou titulo+artista primario nas colecoes;
 *   3. Miniatura do YouTube (`hqdefault.jpg`) quando houver `videoId`;
 *   4. `""` se nada existir sincronamente.
 */
export function resolverCapaSincrona(item, colecoesConhecidas = []) {
  if (!item || typeof item !== 'object') return '';

  const direta = extrairUrlDireta(item);
  if (direta) return direta;

  const alvoFp = fingerprintDeFaixa(item);
  const alvoTitulo = normalizarCanonico(limparTituloParaFingerprint(item.name ?? item.title ?? ''));
  const alvoArtista = item.creator ?? item.artist ?? '';
  const conhecidos = achatarColecoes(colecoesConhecidas);

  let melhorCapa = '';
  let melhorEhEstudio = false;

  for (const cand of conhecidos) {
    if (cand === item) continue;
    const capaCand = extrairUrlDireta(cand);
    if (!capaCand) continue;

    const candFp = fingerprintDeFaixa(cand);
    let casou = candFp === alvoFp && Boolean(alvoTitulo);
    if (!casou && alvoTitulo) {
      const candTitulo = normalizarCanonico(limparTituloParaFingerprint(cand.name ?? cand.title ?? ''));
      if (candTitulo === alvoTitulo && artistasCombinam(alvoArtista, cand.creator ?? cand.artist ?? '')) {
        casou = true;
      }
    }
    if (!casou) continue;

    const ehEstudio = !ehCapaYoutube(capaCand);
    if (!melhorCapa || (ehEstudio && !melhorEhEstudio)) {
      melhorCapa = capaCand;
      melhorEhEstudio = ehEstudio;
      if (melhorEhEstudio) break;
    }
  }

  if (melhorCapa) return melhorCapa;

  const videoId = extrairVideoId(item);
  if (videoId) return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return '';
}

function lerCacheCapa(chave) {
  const entrada = cacheCapas.get(chave);
  if (!entrada) return { hit: false, valor: null };
  if (Date.now() >= entrada.expiraEm) {
    cacheCapas.delete(chave);
    return { hit: false, valor: null };
  }
  cacheCapas.delete(chave);
  cacheCapas.set(chave, entrada);
  return { hit: true, valor: entrada.valor };
}

function gravarCacheCapa(chave, valor, ttlMs) {
  if (cacheCapas.has(chave)) cacheCapas.delete(chave);
  while (cacheCapas.size >= MAX_CACHE_CAPAS) {
    const maisAntiga = cacheCapas.keys().next();
    if (maisAntiga.done) break;
    cacheCapas.delete(maisAntiga.value);
  }
  cacheCapas.set(chave, { valor, expiraEm: Date.now() + ttlMs });
}

/** Limpa o cache em memoria (util em testes isolados). */
export function limparCacheDeCapas() {
  cacheCapas.clear();
  requisicoesEmVoo.clear();
}

/**
 * Consulta `/api/artwork?title=...&artist=...` com deduplicacao concorrente e
 * cache LRU (512 entradas, incluindo misses negativos).
 */
export async function enriquecerCapaAssincrona(
  item,
  { fetchImpl = globalThis.fetch, baseUrl = '', timeoutMs = 4500 } = {},
) {
  if (!item || typeof item !== 'object' || typeof fetchImpl !== 'function') return null;

  const tituloLimpo = limparTituloParaFingerprint(item.name ?? item.title ?? '');
  const artistaLimpo = limparArtistaParaFingerprint(item.creator ?? item.artist ?? '');
  if (!tituloLimpo && !artistaLimpo) return null;

  const chave = `${normalizarCanonico(tituloLimpo)}|${normalizarCanonico(artistaLimpo)}`;
  if (chave === '|') return null;

  const emCache = lerCacheCapa(chave);
  if (emCache.hit) {
    if (emCache.valor?.artworkUrl && !Object.isFrozen(item)) {
      item.artworkUrl = emCache.valor.artworkUrl;
    }
    return emCache.valor;
  }

  let promessa = requisicoesEmVoo.get(chave);
  if (!promessa) {
    promessa = (async () => {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        const prefixo = String(baseUrl ?? '').replace(/\/+$/, '');
        const endpoint =
          `${prefixo}/api/artwork?title=${encodeURIComponent(tituloLimpo)}` +
          `&artist=${encodeURIComponent(artistaLimpo)}`;
        const resposta = await fetchImpl(endpoint, {
          ...(controller ? { signal: controller.signal } : {}),
          headers: { accept: 'application/json' },
        });
        if (!resposta?.ok) {
          gravarCacheCapa(chave, null, TTL_NEGATIVO_MS);
          return null;
        }
        const dados = await resposta.json().catch(() => null);
        const artworkUrl = ehUrlDeCapaValida(dados?.artworkUrl) ? dados.artworkUrl.trim() : '';
        const artistImageUrl = ehUrlDeCapaValida(dados?.artistImageUrl) ? dados.artistImageUrl.trim() : '';
        if (!artworkUrl) {
          gravarCacheCapa(chave, null, TTL_NEGATIVO_MS);
          return null;
        }
        const resultado = { artworkUrl, artistImageUrl };
        gravarCacheCapa(chave, resultado, TTL_POSITIVO_MS);
        return resultado;
      } catch {
        gravarCacheCapa(chave, null, TTL_NEGATIVO_MS);
        return null;
      } finally {
        if (timer !== null) clearTimeout(timer);
        requisicoesEmVoo.delete(chave);
      }
    })();
    requisicoesEmVoo.set(chave, promessa);
  }

  const resolvido = await promessa;
  if (resolvido?.artworkUrl && !Object.isFrozen(item)) {
    item.artworkUrl = resolvido.artworkUrl;
  }
  return resolvido;
}

function construirCandidatosSincronos(syncUrl) {
  if (!ehUrlDeCapaValida(syncUrl)) return [];
  const lista = [syncUrl];
  const vistos = new Set(lista);
  const adicionar = (u) => {
    if (ehUrlDeCapaValida(u) && !vistos.has(u)) {
      vistos.add(u);
      lista.push(u);
    }
  };

  try {
    const parsed = new URL(syncUrl);
    if (/coverartarchive\.org$/i.test(parsed.hostname)) {
      return lista;
    }
    if (/^\/content\/[A-Za-z0-9_-]+\//.test(parsed.pathname)) {
      for (const host of AUDIUS_MIRROR_HOSTS) {
        if (host.toLowerCase() === parsed.hostname.toLowerCase()) continue;
        adicionar(`https://${host}${parsed.pathname}${parsed.search}`);
      }
      return lista;
    }
    const ytId = videoIdDaUrlYoutube(syncUrl);
    if (ytId) {
      adicionar(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`);
      adicionar(`https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`);
    }
  } catch {
    // URLs data: ou blob: nao precisam de espelhos.
  }

  return lista;
}

/**
 * Vincula uma `<img>` a melhor capa da faixa com cascata segura, protecao contra
 * corrida (`dataset.capaGen`), upgrade silencioso de miniaturas 16:9 do YouTube
 * para capas quadradas 1000x1000 e fallback garantido para vinil SVG.
 */
export function vincularImagemDeCapa(
  imgEl,
  item,
  {
    colecoes = [],
    fetchImpl = globalThis.fetch,
    baseUrl = '',
    onResolvida = null,
  } = {},
) {
  if (!imgEl) return { geracao: '0', candidatos: [], cancelar() {} };

  const gen = String((Number(imgEl.dataset?.capaGen) || 0) + 1);
  if (imgEl.dataset) imgEl.dataset.capaGen = gen;
  const ehAtual = () => !imgEl.dataset || imgEl.dataset.capaGen === gen;

  const aplicarVinil = () => {
    if (!ehAtual()) return;
    imgEl.onerror = null;
    imgEl.onload = null;
    imgEl.src = gerarCapaVinilSvg(item);
  };

  const tentarAssincrono = async ({ silenciosa = false, fallbackAtual = '' } = {}) => {
    const resolvido = await enriquecerCapaAssincrona(item, { fetchImpl, baseUrl });
    if (!ehAtual()) return;

    if (resolvido?.artworkUrl && ehUrlDeCapaValida(resolvido.artworkUrl)) {
      if (imgEl.src === resolvido.artworkUrl) {
        onResolvida?.(resolvido.artworkUrl, resolvido);
        return;
      }
      imgEl.onload = () => {
        if (!ehAtual()) return;
        onResolvida?.(resolvido.artworkUrl, resolvido);
      };
      imgEl.onerror = () => {
        if (!ehAtual()) return;
        if (silenciosa && ehUrlDeCapaValida(fallbackAtual) && fallbackAtual !== resolvido.artworkUrl) {
          imgEl.onerror = () => aplicarVinil();
          imgEl.src = fallbackAtual;
        } else {
          aplicarVinil();
        }
      };
      imgEl.src = resolvido.artworkUrl;
      return;
    }

    if (!silenciosa) {
      aplicarVinil();
    }
  };

  const syncUrl = resolverCapaSincrona(item, colecoes);
  const candidatos = construirCandidatosSincronos(syncUrl);

  if (!candidatos.length) {
    aplicarVinil();
    void tentarAssincrono({ silenciosa: false });
    return {
      geracao: gen,
      candidatos,
      cancelar() {
        if (ehAtual() && imgEl.dataset) imgEl.dataset.capaGen = String(Number(gen) + 1);
      },
    };
  }

  let indice = 0;
  imgEl.onload = () => {
    if (!ehAtual()) return;
    const ativa = imgEl.currentSrc || imgEl.src;
    if (ehUrlDeCapaValida(ativa)) {
      onResolvida?.(ativa, { artworkUrl: ativa });
    }
  };
  imgEl.onerror = () => {
    if (!ehAtual()) return;
    indice += 1;
    if (indice < candidatos.length) {
      imgEl.src = candidatos[indice];
      return;
    }
    imgEl.onerror = null;
    void tentarAssincrono({ silenciosa: false });
  };

  imgEl.src = candidatos[0];

  if (ehCapaYoutube(candidatos[0])) {
    void tentarAssincrono({ silenciosa: true, fallbackAtual: candidatos[0] });
  }

  return {
    geracao: gen,
    candidatos,
    cancelar() {
      if (ehAtual() && imgEl.dataset) imgEl.dataset.capaGen = String(Number(gen) + 1);
    },
  };
}
