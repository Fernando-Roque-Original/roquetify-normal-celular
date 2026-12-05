// language: JavaScript, file: lista-bloqueio.mjs
//
// Bloqueio persistente de faixas e artistas ("Nao tocar novamente") com
// normalizacao canonica baseada em `track-fingerprint.mjs` e separacao de
// creditos/colaboracoes (`feat.`, `ft.`, `&`, `,`, `x`).

import {
  fingerprintDeFaixa,
  limparArtistaParaFingerprint,
  limparTituloParaFingerprint,
  normalizarCanonico,
} from "./track-fingerprint.mjs";

export const CHAVE_BLOQUEIO = "roquetify_bloqueios_v1";

const SEP_CREDITOS_SEM_E = /(?:\s*[,;]\s*|\s+(?:feat\.?|ft\.?|featuring|[x\u00d7])\s+)/i;
const SEP_CREDITOS_TODOS = /(?:\s*[,;&]\s*|\s+(?:feat\.?|ft\.?|featuring|[x\u00d7])\s+)/i;
const FEAT_NO_TITULO_RE = /(?:^|[\s(\[-])(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)/i;

function timestampSeguro(valor) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : Date.now();
}

function extrairIdFaixa(faixa) {
  if (!faixa || typeof faixa !== "object") return null;
  if (faixa.id !== undefined && faixa.id !== null) {
    const id = String(faixa.id).trim();
    if (id) return id;
  }
  if (faixa.videoId !== undefined && faixa.videoId !== null) {
    const vid = String(faixa.videoId).trim();
    if (vid) return vid;
  }
  return null;
}

function extrairTituloFaixa(faixa) {
  if (!faixa || typeof faixa !== "object") return "";
  return String(faixa.title ?? faixa.name ?? "").trim();
}

function extrairArtistaBrutoFaixa(faixa) {
  if (!faixa || typeof faixa !== "object") return "";
  const direto = String(faixa.artist ?? faixa.creator ?? "").trim();
  if (direto) return direto;
  if (Array.isArray(faixa.artistNames)) {
    return faixa.artistNames
      .map((a) => String(a ?? "").trim())
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

function chaveFingerprintDaFaixa(faixa) {
  if (!faixa || typeof faixa !== "object") return "";

  const titulo = extrairTituloFaixa(faixa);
  const artista = extrairArtistaBrutoFaixa(faixa);
  const tituloNorm = normalizarCanonico(limparTituloParaFingerprint(titulo));

  if (tituloNorm) {
    // Passa duracao 0 para obter fingerprint independente de variacoes de duracao
    // entre catalogo, historico e resultados de busca.
    return fingerprintDeFaixa({
      type: faixa.type ?? "tracks",
      name: titulo,
      creator: artista,
      durationSeconds: 0,
      durationMs: 0,
    });
  }

  const id = extrairIdFaixa(faixa);
  return id ? `id:${id}` : "";
}

function sanearEstado(estado) {
  const bruto = estado && typeof estado === "object" && !Array.isArray(estado) ? estado : {};

  const faixas = [];
  const chavesFaixa = new Set();
  if (Array.isArray(bruto.faixas)) {
    for (const item of bruto.faixas) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const chave = typeof item.chave === "string" && item.chave.trim()
        ? item.chave.trim()
        : chaveFingerprintDaFaixa(item);
      if (!chave || chavesFaixa.has(chave)) continue;
      chavesFaixa.add(chave);
      faixas.push({
        chave,
        id: extrairIdFaixa(item),
        title: extrairTituloFaixa(item),
        artist: extrairArtistaBrutoFaixa(item),
        bloqueadaEm: Number.isFinite(Number(item.bloqueadaEm)) && Number(item.bloqueadaEm) > 0
          ? Math.trunc(Number(item.bloqueadaEm))
          : 0,
      });
    }
  }

  const artistas = [];
  const chavesArtista = new Set();
  if (Array.isArray(bruto.artistas)) {
    for (const item of bruto.artistas) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const nome = String(item.nome ?? item.name ?? item.chave ?? "").trim();
      const chave = normalizarArtistaBloqueio(item.chave || nome);
      if (!chave || chavesArtista.has(chave)) continue;
      chavesArtista.add(chave);
      artistas.push({
        chave,
        nome: nome || chave,
        bloqueadoEm: Number.isFinite(Number(item.bloqueadoEm)) && Number(item.bloqueadoEm) > 0
          ? Math.trunc(Number(item.bloqueadoEm))
          : 0,
      });
    }
  }

  return { faixas, artistas };
}

function extrairCandidatosArtista(faixa) {
  const candidatos = new Set();
  if (!faixa || typeof faixa !== "object") return candidatos;

  const adicionarTexto = (textoBruto) => {
    const s = String(textoBruto ?? "").trim();
    if (!s) return;

    const limpoParens = s.replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
    const completo = normalizarArtistaBloqueio(limpoParens);
    if (completo) candidatos.add(completo);

    const primario = normalizarArtistaBloqueio(limparArtistaParaFingerprint(s));
    if (primario) candidatos.add(primario);

    for (const bloco of limpoParens.split(SEP_CREDITOS_SEM_E)) {
      const bNorm = normalizarArtistaBloqueio(bloco);
      if (bNorm) candidatos.add(bNorm);
      for (const parte of bloco.split(SEP_CREDITOS_TODOS)) {
        const pNorm = normalizarArtistaBloqueio(parte);
        if (pNorm) candidatos.add(pNorm);
      }
    }
  };

  if (faixa.artist) adicionarTexto(faixa.artist);
  if (faixa.creator && faixa.creator !== faixa.artist) adicionarTexto(faixa.creator);
  if (Array.isArray(faixa.artistNames)) {
    for (const nome of faixa.artistNames) {
      adicionarTexto(nome);
    }
  }

  const titulo = extrairTituloFaixa(faixa);
  const mFeat = FEAT_NO_TITULO_RE.exec(titulo);
  if (mFeat && mFeat[1]) {
    adicionarTexto(mFeat[1]);
  }

  return candidatos;
}

/**
 * Normaliza o nome de um artista para comparacao de bloqueio:
 * minusculas (`pt-BR`), sem acentos (NFD), espacos colapsados e trim.
 */
export function normalizarArtistaBloqueio(artista) {
  if (artista === null || artista === undefined) return "";
  return String(artista)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Carrega a lista de bloqueios de `storage` de forma resiliente a ausencia de
 * storage ou JSON corrompido.
 */
export function carregarBloqueios(storage) {
  if (!storage || typeof storage.getItem !== "function") {
    return { faixas: [], artistas: [] };
  }

  try {
    const bruto = storage.getItem(CHAVE_BLOQUEIO);
    if (typeof bruto !== "string" || !bruto.trim()) {
      return { faixas: [], artistas: [] };
    }
    const parsed = JSON.parse(bruto);
    return sanearEstado(parsed);
  } catch {
    return { faixas: [], artistas: [] };
  }
}

/**
 * Persiste o estado de bloqueios em `storage`. Retorna `true` se salvou com
 * sucesso e `false` se o storage estiver indisponivel ou falhar.
 */
export function salvarBloqueios(storage, estado) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    const saneado = sanearEstado(estado);
    storage.setItem(CHAVE_BLOQUEIO, JSON.stringify(saneado));
    return true;
  } catch {
    return false;
  }
}

/**
 * Adiciona uma faixa ao estado de bloqueios sem duplicar por chave/fingerprint
 * ou id, retornando um novo estado imutavel.
 */
export function bloquearFaixa(estado, faixa, agora = Date.now()) {
  const atual = sanearEstado(estado);
  if (!faixa || typeof faixa !== "object" || Array.isArray(faixa)) return atual;

  const chave = chaveFingerprintDaFaixa(faixa);
  const id = extrairIdFaixa(faixa);
  if (!chave && !id) return atual;

  const jaExiste = atual.faixas.some(
    (item) => (chave && item.chave === chave) || (id && item.id === id)
  );
  if (jaExiste) return atual;

  const entrada = {
    chave: chave || `id:${id}`,
    id,
    title: extrairTituloFaixa(faixa),
    artist: extrairArtistaBrutoFaixa(faixa),
    bloqueadaEm: timestampSeguro(agora),
  };

  return {
    faixas: [...atual.faixas, entrada],
    artistas: atual.artistas,
  };
}

/**
 * Remove uma faixa bloqueada por chave, id ou objeto de faixa (fingerprint),
 * retornando um novo estado imutavel.
 */
export function desbloquearFaixa(estado, chaveOuFaixa) {
  const atual = sanearEstado(estado);
  if (!chaveOuFaixa) return atual;

  if (typeof chaveOuFaixa === "string") {
    const alvo = chaveOuFaixa.trim();
    if (!alvo) return atual;
    return {
      faixas: atual.faixas.filter((item) => item.chave !== alvo && item.id !== alvo),
      artistas: atual.artistas,
    };
  }

  if (typeof chaveOuFaixa === "object" && !Array.isArray(chaveOuFaixa)) {
    const chaveDireta = typeof chaveOuFaixa.chave === "string" ? chaveOuFaixa.chave.trim() : "";
    const chaveFp = chaveFingerprintDaFaixa(chaveOuFaixa);
    const id = extrairIdFaixa(chaveOuFaixa);
    return {
      faixas: atual.faixas.filter((item) => {
        if (chaveDireta && item.chave === chaveDireta) return false;
        if (chaveFp && item.chave === chaveFp) return false;
        if (id && item.id === id) return false;
        return true;
      }),
      artistas: atual.artistas,
    };
  }

  return atual;
}

/**
 * Adiciona um artista ao estado de bloqueios sem duplicar pela chave
 * normalizada, retornando um novo estado imutavel.
 */
export function bloquearArtista(estado, artista, agora = Date.now()) {
  const atual = sanearEstado(estado);
  const bruto = typeof artista === "object" && artista !== null
    ? String(artista.nome ?? artista.name ?? artista.artist ?? artista.creator ?? "").trim()
    : String(artista ?? "").trim();

  const chave = normalizarArtistaBloqueio(bruto);
  if (!chave) return atual;

  if (atual.artistas.some((item) => item.chave === chave)) {
    return atual;
  }

  return {
    faixas: atual.faixas,
    artistas: [
      ...atual.artistas,
      {
        chave,
        nome: bruto,
        bloqueadoEm: timestampSeguro(agora),
      },
    ],
  };
}

/**
 * Remove um artista bloqueado pela chave normalizada ou nome exibido,
 * retornando um novo estado imutavel.
 */
export function desbloquearArtista(estado, chaveOuNome) {
  const atual = sanearEstado(estado);
  if (!chaveOuNome) return atual;

  const texto = typeof chaveOuNome === "object" && chaveOuNome !== null
    ? String(chaveOuNome.chave ?? chaveOuNome.nome ?? chaveOuNome.name ?? "").trim()
    : String(chaveOuNome).trim();

  const chaveAlvo = normalizarArtistaBloqueio(texto);
  if (!chaveAlvo) return atual;

  return {
    faixas: atual.faixas,
    artistas: atual.artistas.filter(
      (item) => item.chave !== chaveAlvo && normalizarArtistaBloqueio(item.nome) !== chaveAlvo
    ),
  };
}

/**
 * Retorna `true` se `faixa` corresponder por `id` ou fingerprint em
 * `estado.faixas`, ou se qualquer artista principal/credito (separando `,`,
 * `&`, `feat.`, `ft.`, `x`) corresponder em `estado.artistas`.
 */
export function estaBloqueado(estado, faixa) {
  if (!estado || typeof estado !== "object" || !faixa || typeof faixa !== "object") {
    return false;
  }

  const faixasBloqueadas = Array.isArray(estado.faixas) ? estado.faixas : [];
  const artistasBloqueados = Array.isArray(estado.artistas) ? estado.artistas : [];
  if (faixasBloqueadas.length === 0 && artistasBloqueados.length === 0) {
    return false;
  }

  if (faixasBloqueadas.length > 0) {
    const id = extrairIdFaixa(faixa);
    const chaveFp = chaveFingerprintDaFaixa(faixa);
    for (const bloqueada of faixasBloqueadas) {
      if (!bloqueada || typeof bloqueada !== "object") continue;
      const idBloq = extrairIdFaixa(bloqueada);
      if (id && idBloq && id === idBloq) return true;
      const chaveBloq = typeof bloqueada.chave === "string" && bloqueada.chave.trim()
        ? bloqueada.chave.trim()
        : chaveFingerprintDaFaixa(bloqueada);
      if (chaveFp && chaveBloq && chaveFp === chaveBloq) return true;
    }
  }

  if (artistasBloqueados.length > 0) {
    const chavesArtistas = new Set();
    for (const bloqueado of artistasBloqueados) {
      if (typeof bloqueado === "string") {
        const k = normalizarArtistaBloqueio(bloqueado);
        if (k) chavesArtistas.add(k);
      } else if (bloqueado && typeof bloqueado === "object") {
        const k = normalizarArtistaBloqueio(bloqueado.chave || bloqueado.nome || bloqueado.name);
        if (k) chavesArtistas.add(k);
      }
    }

    if (chavesArtistas.size > 0) {
      const candidatos = extrairCandidatosArtista(faixa);
      for (const cand of candidatos) {
        if (chavesArtistas.has(cand)) return true;
      }
    }
  }

  return false;
}

/**
 * Retorna um novo array mantendo apenas os itens de `lista` que nao estao
 * bloqueados segundo `estado`.
 */
export function filtrarNaoBloqueados(lista, estado) {
  if (!Array.isArray(lista)) return [];
  if (!estado || typeof estado !== "object") return lista.slice();
  return lista.filter((item) => !estaBloqueado(estado, item));
}
