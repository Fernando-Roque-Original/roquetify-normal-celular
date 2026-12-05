// language: JavaScript, file: playlists-inteligentes.mjs
//
// Geracao dinamica de playlists inteligentes locais (Em Alta, Joias Esquecidas,
// Sessao Curta e Prontas Offline) com deduplicacao por fingerprint canonico e
// respeito a lista de bloqueios.

import { estaBloqueado } from "./lista-bloqueio.mjs";
import {
  fingerprintDeFaixa,
  limparTituloParaFingerprint,
  normalizarCanonico,
} from "./track-fingerprint.mjs";

const DIA_MS = 24 * 60 * 60 * 1000;
const JANELA_EM_ALTA_DIAS = 14;
const JANELA_REDESCOBERTA_DIAS = 21;
const RECENTES_SEM_TIMESTAMP = 15;
const DURACAO_CURTA_MIN_SEG = 45;
const DURACAO_CURTA_MAX_SEG = 210;

function ehFaixaValida(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const temTitulo = Boolean(String(item.title ?? item.name ?? "").trim());
  const temId =
    (item.id !== undefined && item.id !== null && String(item.id).trim() !== "") ||
    (item.videoId !== undefined && item.videoId !== null && String(item.videoId).trim() !== "");
  return temTitulo || temId;
}

function fpCanonico(item) {
  if (!ehFaixaValida(item)) return "";
  const titulo = String(item.title ?? item.name ?? "").trim();
  const artista = String(
    item.artist ??
      item.creator ??
      (Array.isArray(item.artistNames) ? item.artistNames.join(", ") : "")
  ).trim();

  if (normalizarCanonico(limparTituloParaFingerprint(titulo))) {
    return fingerprintDeFaixa({
      type: item.type ?? "tracks",
      name: titulo,
      creator: artista,
      durationSeconds: 0,
      durationMs: 0,
    });
  }

  const id = item.id ?? item.videoId;
  return id !== undefined && id !== null && String(id).trim() !== ""
    ? `id:${String(id).trim()}`
    : "";
}

function parseTimestampMs(valor) {
  if (valor === null || valor === undefined || valor === "") return 0;
  if (typeof valor === "number") {
    return Number.isFinite(valor) && valor > 0 ? valor : 0;
  }
  const numero = Number(valor);
  if (Number.isFinite(numero) && numero > 0) return numero;
  const parsed = Date.parse(String(valor));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function extrairTimestampMs(item) {
  if (!item || typeof item !== "object") return 0;
  return (
    parseTimestampMs(item.playedAt) ||
    parseTimestampMs(item.timestamp) ||
    parseTimestampMs(item.lastPlayedAt) ||
    parseTimestampMs(item.addedAt) ||
    0
  );
}

function extrairDuracaoSeg(item) {
  if (!item || typeof item !== "object") return 0;
  const candidatos = [item.durationSeconds, item.duration];
  for (const bruto of candidatos) {
    if (bruto === null || bruto === undefined || bruto === "") continue;
    if (typeof bruto === "string" && bruto.includes(":")) {
      const partes = bruto.trim().split(":").map((p) => Number(p));
      if (partes.every((n) => Number.isFinite(n) && n >= 0)) {
        const seg = partes.reduce((acc, val) => acc * 60 + val, 0);
        if (seg > 0) return seg;
      }
    }
    const n = Number(bruto);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (item.durationMs !== null && item.durationMs !== undefined && item.durationMs !== "") {
    const ms = Number(item.durationMs);
    if (Number.isFinite(ms) && ms > 0) return ms / 1000;
  }
  return 0;
}

function extrairCapaUrl(item) {
  if (!item || typeof item !== "object") return "";
  const campos = [item.artworkUrl, item.artwork, item.cover, item.thumbnail, item.albumArt, item.image];
  for (const valor of campos) {
    if (typeof valor === "string" && valor.trim()) return valor.trim();
  }
  return "";
}

function escolherMelhorRepresentante(atual, candidato) {
  if (!atual) return candidato;
  const atualTemCapa = Boolean(extrairCapaUrl(atual));
  const candTemCapa = Boolean(extrairCapaUrl(candidato));
  const atualTemDur = extrairDuracaoSeg(atual) > 0;
  const candTemDur = extrairDuracaoSeg(candidato) > 0;
  if ((!atualTemCapa && candTemCapa) || (!atualTemDur && candTemDur)) {
    return candidato;
  }
  return atual;
}

function montarPlaylist({ id, nome, subtitulo, icone, acento, candidatas, bloqueios, limite }) {
  const tracks = [];
  const vistos = new Set();

  for (const faixa of candidatas) {
    if (tracks.length >= limite) break;
    if (!ehFaixaValida(faixa)) continue;
    if (estaBloqueado(bloqueios, faixa)) continue;
    const fp = fpCanonico(faixa);
    if (!fp || vistos.has(fp)) continue;
    vistos.add(fp);
    tracks.push(faixa);
  }

  if (tracks.length === 0) return null;

  let duracaoTotal = 0;
  const capas = [];
  const capasVistas = new Set();

  for (const faixa of tracks) {
    duracaoTotal += extrairDuracaoSeg(faixa);
    if (capas.length < 4) {
      const capa = extrairCapaUrl(faixa);
      if (capa && !capasVistas.has(capa)) {
        capasVistas.add(capa);
        capas.push(capa);
      }
    }
  }

  return {
    id,
    nome,
    subtitulo,
    icone,
    acento,
    tracks,
    totalFaixas: tracks.length,
    duracaoTotalSeg: Math.round(duracaoTotal),
    capas,
  };
}

/**
 * Gera ate 4 playlists inteligentes dinamicas (`smart:em-alta`,
 * `smart:redescoberta`, `smart:sessao-curta` e `smart:offline`), omitindo
 * categorias vazias apos deduplicacao e filtragem da lista de bloqueios.
 */
export function gerarPlaylistsInteligentes(opcoes = {}) {
  const cfg = opcoes && typeof opcoes === "object" ? opcoes : {};
  const historico = Array.isArray(cfg.historico) ? cfg.historico : [];
  const favoritos = Array.isArray(cfg.favoritos) ? cfg.favoritos : [];
  const baixadas = Array.isArray(cfg.baixadas) ? cfg.baixadas : [];
  const bloqueios = cfg.bloqueios ?? null;

  const agoraBruto = Number(cfg.agora);
  const agora = Number.isFinite(agoraBruto) && agoraBruto > 0 ? agoraBruto : Date.now();
  const limiteBruto = Number(cfg.limitePorPlaylist ?? 30);
  const limite = Number.isFinite(limiteBruto) ? Math.max(0, Math.floor(limiteBruto)) : 30;
  if (limite === 0) return [];

  const janela14d = agora - JANELA_EM_ALTA_DIAS * DIA_MS;
  const janela21d = agora - JANELA_REDESCOBERTA_DIAS * DIA_MS;

  const historicoValido = [];
  let temAlgumTimestamp = false;
  for (let i = 0; i < historico.length; i++) {
    const item = historico[i];
    if (!ehFaixaValida(item) || estaBloqueado(bloqueios, item)) continue;
    const fp = fpCanonico(item);
    if (!fp) continue;
    const ts = extrairTimestampMs(item);
    if (ts > 0) temAlgumTimestamp = true;
    historicoValido.push({ item, fp, ts, ordem: i });
  }

  // Estatisticas agregadas do historico completo por fingerprint
  const histPorFp = new Map();
  for (const entry of historicoValido) {
    const reg = histPorFp.get(entry.fp);
    if (reg) {
      reg.contagem += 1;
      if (entry.ts > reg.ultimoTs) reg.ultimoTs = entry.ts;
      if (entry.ordem < reg.primeiraOrdem) reg.primeiraOrdem = entry.ordem;
      reg.track = escolherMelhorRepresentante(reg.track, entry.item);
    } else {
      histPorFp.set(entry.fp, {
        fp: entry.fp,
        contagem: 1,
        ultimoTs: entry.ts,
        primeiraOrdem: entry.ordem,
        track: entry.item,
      });
    }
  }

  // 1. Em Alta (ultimos 14 dias, ou fallback por frequencia se nao houver timestamps)
  const emAltaMapa = new Map();
  for (const entry of historicoValido) {
    if (temAlgumTimestamp && entry.ts < janela14d) continue;
    const reg = emAltaMapa.get(entry.fp);
    if (reg) {
      reg.contagem += 1;
      if (entry.ts > reg.ultimoTs) reg.ultimoTs = entry.ts;
      reg.track = escolherMelhorRepresentante(reg.track, entry.item);
    } else {
      emAltaMapa.set(entry.fp, {
        fp: entry.fp,
        contagem: 1,
        ultimoTs: entry.ts,
        primeiraOrdem: entry.ordem,
        track: entry.item,
      });
    }
  }

  const candidatasEmAlta = [...emAltaMapa.values()]
    .sort((a, b) => (b.contagem - a.contagem) || (b.ultimoTs - a.ultimoTs) || (a.primeiraOrdem - b.primeiraOrdem))
    .map((x) => x.track);

  // Conjunto de faixas no topo recente (para excluir de Joias Esquecidas)
  const recentesSet = new Set();
  if (temAlgumTimestamp) {
    for (const [fp, reg] of histPorFp.entries()) {
      if (reg.ultimoTs >= janela14d) recentesSet.add(fp);
    }
  } else {
    for (const entry of historicoValido.slice(0, RECENTES_SEM_TIMESTAMP)) {
      recentesSet.add(entry.fp);
    }
  }

  // 2. Joias Esquecidas (favoritas fora do topo recente ou ouvidas ha > 21 dias / fora das 15 recentes)
  const redescobertaMapa = new Map();
  for (let i = 0; i < favoritos.length; i++) {
    const fav = favoritos[i];
    if (!ehFaixaValida(fav) || estaBloqueado(bloqueios, fav)) continue;
    const fp = fpCanonico(fav);
    if (!fp || recentesSet.has(fp)) continue;
    const histReg = histPorFp.get(fp);
    if (!redescobertaMapa.has(fp)) {
      redescobertaMapa.set(fp, {
        track: histReg ? escolherMelhorRepresentante(fav, histReg.track) : fav,
        ehFavorito: 1,
        ultimoTs: histReg?.ultimoTs ?? 0,
        ordem: i,
      });
    }
  }

  for (const [fp, reg] of histPorFp.entries()) {
    if (recentesSet.has(fp) || redescobertaMapa.has(fp)) continue;
    const ehAntiga = temAlgumTimestamp
      ? reg.ultimoTs > 0 && reg.ultimoTs < janela21d
      : reg.primeiraOrdem >= RECENTES_SEM_TIMESTAMP;
    if (!ehAntiga) continue;
    redescobertaMapa.set(fp, {
      track: reg.track,
      ehFavorito: 0,
      ultimoTs: reg.ultimoTs,
      ordem: favoritos.length + reg.primeiraOrdem,
    });
  }

  const candidatasRedescoberta = [...redescobertaMapa.values()]
    .sort((a, b) => (b.ehFavorito - a.ehFavorito) || (a.ultimoTs - b.ultimoTs) || (a.ordem - b.ordem))
    .map((x) => x.track);

  // 3. Sessao Curta (pool favoritos + historico + baixadas com duracao entre 45s e 210s)
  const candidatasCurtas = [...favoritos, ...historico, ...baixadas].filter((faixa) => {
    const dur = extrairDuracaoSeg(faixa);
    return dur >= DURACAO_CURTA_MIN_SEG && dur <= DURACAO_CURTA_MAX_SEG;
  });

  // 4. Prontas Offline (baixadas)
  const playlists = [
    montarPlaylist({
      id: "smart:em-alta",
      nome: "Em Alta",
      subtitulo: "Suas faixas mais tocadas nos últimos 14 dias",
      icone: "flame",
      acento: "#ff6b6b",
      candidatas: candidatasEmAlta,
      bloqueios,
      limite,
    }),
    montarPlaylist({
      id: "smart:redescoberta",
      nome: "Joias Esquecidas",
      subtitulo: "Favoritas e antigas que você não ouve há tempo",
      icone: "sparkles",
      acento: "#a78bfa",
      candidatas: candidatasRedescoberta,
      bloqueios,
      limite,
    }),
    montarPlaylist({
      id: "smart:sessao-curta",
      nome: "Sessão Curta",
      subtitulo: "Músicas diretas até 3m30 para ritmo rápido",
      icone: "zap",
      acento: "#38bdf8",
      candidatas: candidatasCurtas,
      bloqueios,
      limite,
    }),
    montarPlaylist({
      id: "smart:offline",
      nome: "Prontas Offline",
      subtitulo: "Biblioteca salva no dispositivo sem depender da rede",
      icone: "download",
      acento: "#22c55e",
      candidatas: baixadas,
      bloqueios,
      limite,
    }),
  ].filter(Boolean);

  return playlists;
}
