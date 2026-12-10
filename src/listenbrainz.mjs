// ListenBrainz + MusicBrainz CC0 Open Discovery fallback (sem API key).
// Complementa artistas similares quando catálogos proprietários retornam vazio.

const LB_UA = "Roquetify/5.2.0 (https://github.com/Fernando-Roque-Original/roquetify-pc)";
const SIMILAR_CACHE = new Map();
const SIMILAR_TTL_MS = 6 * 60 * 60 * 1000;
const SIMILAR_CACHE_MAX = 200;

export function limparCacheListenBrainz() {
  SIMILAR_CACHE.clear();
}

export async function fetchListenBrainzSimilarArtists(artistName, signal, limit = 8) {
  const nome = String(artistName ?? "").trim();
  if (nome.length < 2) return [];
  const key = nome.toLocaleLowerCase("pt-BR");
  const hit = SIMILAR_CACHE.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.items.slice(0, limit);
  }

  const scopedSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(3500)])
    : AbortSignal.timeout(3500);

  try {
    const mbUrl = `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(`artist:"${nome}"`)}&fmt=json&limit=1`;
    const mbResp = await fetch(mbUrl, {
      signal: scopedSignal,
      headers: { accept: "application/json", "user-agent": LB_UA },
    });
    if (!mbResp.ok) return [];
    const mbData = await mbResp.json().catch(() => null);
    const mbid = String(mbData?.artists?.[0]?.id ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(mbid)) return [];

    const lbUrl = `https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${encodeURIComponent(mbid)}&algorithm=session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_true_skip_30`;
    const lbResp = await fetch(lbUrl, {
      signal: scopedSignal,
      headers: { accept: "application/json", "user-agent": LB_UA },
    });
    if (!lbResp.ok) return [];
    const rows = await lbResp.json().catch(() => null);
    const list = Array.isArray(rows) ? rows : [];
    const seen = new Set([key]);
    const items = [];
    for (const row of list) {
      const candidateName = String(row?.name ?? "").trim();
      const candKey = candidateName.toLocaleLowerCase("pt-BR");
      if (!candidateName || seen.has(candKey)) continue;
      seen.add(candKey);
      items.push({
        id: `listenbrainz:artist:${String(row.artist_mbid || candKey)}`,
        name: candidateName,
        creator: candidateName,
        type: "artists",
        source: "listenbrainz",
        sourceLabel: "ListenBrainz",
        score: Number(row?.score) || 0,
      });
      if (items.length >= 16) break;
    }

    if (SIMILAR_CACHE.size >= SIMILAR_CACHE_MAX) {
      const oldest = SIMILAR_CACHE.keys().next().value;
      if (oldest !== undefined) SIMILAR_CACHE.delete(oldest);
    }
    SIMILAR_CACHE.set(key, { items, expiresAt: Date.now() + SIMILAR_TTL_MS });
    return items.slice(0, limit);
  } catch {
    return [];
  }
}
