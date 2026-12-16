import { parsePlaylistImport, parsePlaylistReference, parseImportReference, normalizeImportCompleteness } from './playlist-import.mjs?v=70';

const verifiedImports = new WeakMap();
const verifiedPlans = new WeakMap();
const importBinding = (origin, tracks, completeness) => JSON.stringify([origin, tracks, completeness]);

export function revokePlaylistSyncImport(verification) {
  verifiedImports.delete(verification);
}

// Only this transport path issues operation identities; portable JSON cannot.
export async function fetchPlaylistSyncImport(origin, { headers, signal, publicPreview = false, fetchImpl = globalThis.fetch } = {}) {
  const reference = parseImportReference(origin?.url);
  if (!reference) throw Error('Origem de playlist inválida.');
  signal?.throwIfAborted();

  // `url` so viaja quando o provedor PRECISA dela.
  //
  // O Bandcamp e o unico caso: o catalogo dele vive no subdominio do artista
  // (`<artista>.bandcamp.com/album/<slug>`) e o `id` sozinho nao diz qual host
  // consultar. Para Spotify, YouTube, Deezer e SoundCloud o `id` basta.
  //
  // A condicional NAO e estilo. Um teste de contrato
  // (test/playlist-provenance.test.js:24) exige que o corpo do Spotify seja
  // exatamente `{ provider, id }`. Mandar `url` sempre quebrou esse contrato —
  // e o teste estava certo: o corpo do POST e uma fronteira observavel.
  const corpo = { provider: reference.provider, id: reference.id };
  if (reference.provider === 'bandcamp') corpo.url = reference.url;
  if (publicPreview) corpo.publicPreview = true;

  const response = await fetchImpl('/api/playlist-import', { method: 'POST', headers, signal, cache: 'no-store',
    body: JSON.stringify(corpo) });
  const data = await response.json().catch(() => ({}));
  signal?.throwIfAborted();
  if (!response.ok) throw Error(data.error || `Não foi possível importar (HTTP ${response.status}).`);
  if ((data.provider !== undefined && data.provider !== reference.provider) || (data.id !== undefined && data.id !== reference.id)) {
    throw Error('A origem da resposta não corresponde à playlist consultada.');
  }
  const result = parsePlaylistImport(JSON.stringify({ name: data.name, tracks: data.tracks, origin: reference, importCompleteness: data.importCompleteness }));
  const warnings = Array.isArray(data.warnings) ? data.warnings : [];
  result.sourceIncomplete = warnings.some(warning => ['PUBLIC_VIEW_NOT_COMPLETE', 'SOURCE_COUNT_MISMATCH'].includes(warning?.code));
  result.warnings.push(...warnings.map(warning => typeof warning === 'string' ? warning : String(warning?.message || 'Aviso da origem.')));
  result.verification = null;
  if (result.importCompleteness.status === 'complete' && !result.sourceIncomplete) {
    result.verification = Object.freeze({});
    verifiedImports.set(result.verification, importBinding(result.origin, result.tracks, result.importCompleteness));
  }
  return result;
}

function extraOccurrences(left, right) {
  const remaining = new Map();
  for (const track of right) remaining.set(track.id, (remaining.get(track.id) ?? 0) + 1);
  let extra = 0;
  for (const track of left) {
    const count = remaining.get(track.id) ?? 0;
    if (count) remaining.set(track.id, count - 1);
    else extra++;
  }
  return extra;
}

export function preparePlaylistUpdate(library, origin, tracks, preferredId, importCompleteness, verification) {
  const reference = parsePlaylistReference(origin?.url);
  if (!reference) return null;
  const matches = library.filter(p => p.origin?.url === reference.url && (!preferredId || p.id === preferredId));
  if (matches.length > 1) throw Error('Há mais de uma playlist desta origem. Abra a desejada e clique Sincronizar pelo link.');
  const target = matches[0];
  if (!target) return null;
  const completeness = normalizeImportCompleteness(importCompleteness, tracks.length);
  if (completeness.status !== 'complete') throw Error('A completude da origem não foi confirmada. Uma lista parcial ou de quantidade desconhecida não pode substituir a playlist existente.');
  if (verifiedImports.get(verification) !== importBinding(reference, tracks, completeness)) throw Error('Uma consulta atual verificada da origem é necessária para sincronizar. Arquivos podem ser importados como novas playlists.');
  const plan = { targetId: target.id, before: JSON.stringify(target), tracks: structuredClone(tracks), origin: reference, importCompleteness: completeness,
    added: extraOccurrences(tracks, target.faixas), removed: extraOccurrences(target.faixas, tracks) };
  verifiedPlans.set(plan, { snapshot: JSON.stringify(plan), verification });
  return plan;
}
export function applyPlaylistUpdate(library, plan, { confirmed = false, name } = {}) {
  if (!confirmed) throw Error('Confirme a substituição das faixas antes de sincronizar.');
  const issued = verifiedPlans.get(plan);
  if (!issued || issued.snapshot !== JSON.stringify(plan)
    || verifiedImports.get(issued.verification) !== importBinding(plan.origin, plan.tracks, plan.importCompleteness)) {
    throw Error('A prévia verificada não está válida. Consulte a origem e confira novamente.');
  }
  const current = library.find(p => p.id === plan?.targetId);
  if (!current || JSON.stringify(current) !== plan.before) throw Error('A playlist mudou desde a prévia. Confira novamente antes de sincronizar.');
  const completeness = normalizeImportCompleteness(plan.importCompleteness, plan.tracks.length);
  if (completeness.status !== 'complete') throw Error('A completude da origem não foi confirmada. Confira uma importação completa antes de sincronizar.');
  const updated = library.map(p => p.id === plan.targetId ? { ...p, nome: name?.trim() || p.nome, faixas: structuredClone(plan.tracks), origin: plan.origin, importCompleteness: completeness } : p);
  verifiedImports.delete(issued.verification);
  verifiedPlans.delete(plan);
  return updated;
}
