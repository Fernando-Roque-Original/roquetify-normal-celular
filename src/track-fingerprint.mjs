// JavaScript ES2022 — Normalizacao canonica de faixa, fingerprint para dedup de
// fila/catalogo, matcher fuzzy titulo+artista+duracao e coalescencia de busca.
// Proveniencia MIT verificada (2026-12-04):
//   - crmne/spotifast@1b4b5dd (MIT): src/lyrics.rs:27,139-143,381-646 e src/app.rs:48,8092-8155

const DISPOSABLE_RE = /[\u200b\u2060-\u2064\ufeff]/g;

export const BRACKET_NOISE = Object.freeze([
  'remaster', 'remastered', 'version', 'edit', 'mix', 'mono', 'stereo',
  'deluxe', 'bonus', 'expanded', 'explicit', 'anniversary',
  'feat', 'featuring', 'ft', 'with', 'official audio', 'official video',
]);

export const SUFFIX_NOISE = Object.freeze([
  'remaster', 'remastered', 'radio edit', 'single version', 'album version',
  'mono', 'stereo', 'rerecorded', 're-recorded',
]);

export const MAX_DRIFT_SECS = 30;
export const SEARCH_DEBOUNCE_MS = 280;

export function contemFrase(texto, frase) {
  const palavras = String(texto ?? '')
    .toLocaleLowerCase('pt-BR')
    .split(/[^a-z0-9\u00c0-\u024f-]+/i)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter(Boolean);
  const alvo = String(frase ?? '').toLocaleLowerCase('pt-BR').split(/\s+/).filter(Boolean);
  if (!alvo.length || palavras.length < alvo.length) return false;
  for (let i = 0; i <= palavras.length - alvo.length; i++) {
    let ok = true;
    for (let j = 0; j < alvo.length; j++) {
      if (palavras[i + j] !== alvo[j]) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

export function removerFeaturing(texto) {
  const s = String(texto ?? '');
  const lower = s.toLocaleLowerCase('en-US');
  let corte = null;
  for (const marcador of ['featuring', 'feat', 'ft']) {
    let from = 0;
    while (true) {
      const idx = lower.indexOf(marcador, from);
      if (idx === -1) break;
      const end = idx + marcador.length;
      const antes = lower.slice(0, idx).replace(/[\s(-]+$/, '');
      const precedido = antes.length < idx && antes.length > 0;
      const resto = lower.slice(end).replace(/^\./, '');
      const seguido = resto.startsWith(' ');
      if (precedido && seguido) {
        corte = corte === null ? antes.length : Math.min(corte, antes.length);
        break;
      }
      from = end;
    }
  }
  return (corte !== null ? s.slice(0, corte) : s).trim();
}

export function limparTituloParaFingerprint(titulo, { removerVariantes = false } = {}) {
  const original = String(titulo ?? '').replace(DISPOSABLE_RE, '');
  const ruidos = removerVariantes
    ? [...BRACKET_NOISE, 'live', 'ao vivo', 'acoustic', 'acustico', 'remix']
    : BRACKET_NOISE;
  let out = '';
  let rest = original;
  while (rest.length > 0) {
    const pOpen = rest.indexOf('(');
    const bOpen = rest.indexOf('[');
    let open = -1;
    let closer = ')';
    if (pOpen !== -1 && (bOpen === -1 || pOpen < bOpen)) { open = pOpen; closer = ')'; }
    else if (bOpen !== -1) { open = bOpen; closer = ']'; }
    if (open === -1) break;
    const close = rest.indexOf(closer, open + 1);
    if (close === -1) break;
    const inner = rest.slice(open + 1, close);
    const ruidoso = ruidos.some((w) => contemFrase(inner, w));
    if (ruidoso) {
      out += rest.slice(0, open).trimEnd();
    } else {
      out += rest.slice(0, close + 1);
    }
    rest = rest.slice(close + 1);
  }
  out = (out + rest).trim();

  const sufixos = removerVariantes ? [...SUFFIX_NOISE, 'live', 'ao vivo'] : SUFFIX_NOISE;
  let pos = 0;
  while (true) {
    const dash = out.indexOf(' - ', pos);
    if (dash === -1) break;
    const tail = out.slice(dash + 3);
    const primeira = tail.trim().split(/\s+/)[0] ?? '';
    const anoVersao = /^\d{4}$/.test(primeira) && contemFrase(tail, 'version');
    if (sufixos.some((p) => contemFrase(tail, p)) || anoVersao) {
      out = out.slice(0, dash).trim();
      break;
    }
    pos = dash + 3;
  }

  const limpo = removerFeaturing(out);
  return limpo || original.trim();
}

export function limparArtistaParaFingerprint(artista) {
  const original = String(artista ?? '').replace(DISPOSABLE_RE, '');
  const semFeat = removerFeaturing(original);
  const primeiro = semFeat.split(';')[0]?.trim() ?? '';
  return primeiro || original.trim();
}

export function normalizarCanonico(valor = '') {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .replace(DISPOSABLE_RE, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2019\u00b4`]/g, '')
    .replace(/&/g, ' and ')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function fingerprintDeFaixa(item = {}) {
  const obj = item && typeof item === 'object' ? item : {};
  const tipo = String(obj.type ?? 'tracks');
  const titulo = normalizarCanonico(limparTituloParaFingerprint(obj.name ?? obj.title ?? ''));
  const artista = normalizarCanonico(limparArtistaParaFingerprint(obj.creator ?? obj.artist ?? ''));
  const durRaw = obj.durationSeconds ?? (obj.durationMs != null ? Number(obj.durationMs) / 1000 : 0);
  const durSec = Number(durRaw);
  const bucketDur = Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec / 4) : 0;
  return `${tipo}|${titulo}|${artista}|${bucketDur}`;
}

export function casamentoFrouxo(a, b) {
  const x = normalizarCanonico(a);
  const y = normalizarCanonico(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

export function pontuarCandidatoRapido(candidato, alvo, { maxDriftSecs = MAX_DRIFT_SECS } = {}) {
  const tituloAlvo = limparTituloParaFingerprint(alvo?.title ?? alvo?.name ?? '', { removerVariantes: true });
  const tituloCand = limparTituloParaFingerprint(candidato?.title ?? candidato?.name ?? '', { removerVariantes: true });
  if (!casamentoFrouxo(tituloCand, tituloAlvo)) return null;

  let pontos = 0;
  const artistaAlvo = limparArtistaParaFingerprint(alvo?.artist ?? alvo?.creator ?? '');
  const artistaCand = limparArtistaParaFingerprint(candidato?.artist ?? candidato?.creator ?? '');
  if (casamentoFrouxo(artistaCand, artistaAlvo)) pontos += 1000;

  const dAlvo = Number(alvo?.durationSeconds ?? 0);
  const dCand = Number(candidato?.durationSeconds ?? 0);
  if (Number.isFinite(dAlvo) && dAlvo > 0 && Number.isFinite(dCand) && dCand > 0) {
    const deriva = Math.abs(dCand - dAlvo);
    if (deriva > maxDriftSecs) return null;
    pontos += Math.floor((maxDriftSecs - deriva) * 10);
  }
  if (candidato?.hasSyncedLyrics) pontos += 200;
  else if (candidato?.hasPlainLyrics) pontos += 50;
  return pontos;
}

export function registrarBuscaCoalescida(historico, query, {
  runId,
  digitando = true,
  ultimoRegistrado = null,
  limite = 12,
} = {}) {
  const q = String(query ?? '').trim();
  const lista = Array.isArray(historico) ? [...historico] : [];
  if (!q) return { historico: lista, ultimoRegistrado };

  if (
    ultimoRegistrado &&
    ultimoRegistrado.runId === runId &&
    ultimoRegistrado.query !== q &&
    lista[0] === ultimoRegistrado.query &&
    (q.startsWith(ultimoRegistrado.query) || ultimoRegistrado.query.startsWith(q))
  ) {
    lista.shift();
  }
  const idxExistente = lista.indexOf(q);
  if (idxExistente !== -1) lista.splice(idxExistente, 1);
  lista.unshift(q);
  if (lista.length > limite) lista.length = limite;

  const novoUltimo = digitando && idxExistente === -1 ? { runId, query: q } : null;
  return { historico: lista, ultimoRegistrado: novoUltimo };
}
