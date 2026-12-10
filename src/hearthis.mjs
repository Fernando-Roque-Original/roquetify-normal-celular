// Hearthis.at Official Public API v2 — catálogo eletrônico, DJ sets, remixes e indie
// sem API key, entregando stream_url direto via proxy /api/hearthis-stream.

const HEARTHIS_API = "https://api-v2.hearthis.at";
const HEARTHIS_UA = "Roquetify/5.2.0 (+https://github.com/Fernando-Roque-Original/roquetify-pc)";
const ALLOWED_HEARTHIS_HOST_RE = /^(?:[a-z0-9-]+\.)*hearthis\.(?:at|cn)$/i;
const STREAM_CACHE_MAX = 400;
const STREAM_CACHE_TTL_MS = 30 * 60 * 1000;

const streamCache = new Map();

export function ehUrlStreamHearthisValida(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    return ALLOWED_HEARTHIS_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

function lembrarStreamHearthis(id, streamUrl, permalinkUrl = "") {
  if (!id || !ehUrlStreamHearthisValida(streamUrl)) return;
  if (streamCache.size >= STREAM_CACHE_MAX) {
    const oldest = streamCache.keys().next().value;
    if (oldest !== undefined) streamCache.delete(oldest);
  }
  streamCache.set(String(id), {
    streamUrl: streamUrl.trim(),
    permalinkUrl: String(permalinkUrl || "").trim(),
    expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
  });
}

export function limparCacheHearthis() {
  streamCache.clear();
}

export function mapHearthisTrack(track) {
  if (!track || typeof track !== "object") return null;
  const id = String(track.id ?? "").replace(/[^0-9]/g, "").trim();
  const name = String(track.title ?? "").trim();
  const streamUrl = String(track.stream_url ?? "").trim();
  if (!id || !name || !ehUrlStreamHearthisValida(streamUrl)) return null;
  if (track.private === "1" || track.private === 1 || track.private === true) return null;

  const durationSeconds = Math.max(0, Math.round(Number(track.duration) || 0));
  if ((track.preview === "1" || track.preview === 1 || track.preview === true) && durationSeconds > 0 && durationSeconds <= 45) {
    return null;
  }

  const creator = String(track.user?.username ?? track.user?.permalink ?? "Hearthis").trim() || "Hearthis";
  const artworkRaw = String(
    track.artwork_url_retina
    || track.artwork_url
    || track.thumb
    || track.user?.avatar_url
    || ""
  ).trim();
  const artworkUrl = /^https:\/\//i.test(artworkRaw) ? artworkRaw : "";
  const externalUrl = /^https:\/\//i.test(String(track.permalink_url ?? ""))
    ? String(track.permalink_url).trim()
    : `https://hearthis.at/track/${id}/`;

  lembrarStreamHearthis(id, streamUrl, externalUrl);

  return {
    id: `hearthis:${id}`,
    remoteId: id,
    type: "tracks",
    name,
    creator,
    tone: "#f05a28",
    artworkUrl,
    streamUrl: `/api/hearthis-stream?id=${encodeURIComponent(id)}`,
    playbackType: "audio",
    playbackScope: "full",
    seekable: true,
    externalUrl,
    durationSeconds,
    source: "hearthis",
    sourceLabel: "Hearthis.at",
    genre: String(track.genre ?? "").trim(),
    tags: [track.genre, track.taged_artists].map((v) => String(v ?? "").trim()).filter(Boolean),
    popularity: Number(track.playback_count) || 0,
  };
}

export async function searchHearthis(query, limit = 10, page = 1, signal) {
  const termo = String(query ?? "").trim();
  if (termo.length < 2) return { items: [], nextOffset: null };
  const count = Math.min(20, Math.max(1, Number(limit) || 10));
  const pg = Math.max(1, Math.min(20, Number(page) || 1));
  const url = `${HEARTHIS_API}/search?t=${encodeURIComponent(termo)}&page=${pg}&count=${count}`;
  const resp = await fetch(url, {
    signal,
    headers: { accept: "application/json", "user-agent": HEARTHIS_UA },
  });
  if (!resp.ok) throw new Error(`Hearthis respondeu HTTP ${resp.status}`);
  const payload = await resp.json();
  const list = Array.isArray(payload) ? payload : [];
  const items = list.map(mapHearthisTrack).filter(Boolean);
  return { items, nextOffset: items.length >= count ? pg * count : null };
}

export async function resolveHearthisStreamUrl(trackId, signal) {
  const id = String(trackId ?? "").replace(/[^0-9]/g, "").trim();
  if (!id) return null;
  const cached = streamCache.get(id);
  if (cached && cached.expiresAt > Date.now() && ehUrlStreamHearthisValida(cached.streamUrl)) {
    return cached.streamUrl;
  }
  const url = `${HEARTHIS_API}/${encodeURIComponent(id)}/`;
  const resp = await fetch(url, {
    signal,
    headers: { accept: "application/json", "user-agent": HEARTHIS_UA },
  });
  if (!resp.ok) return null;
  const track = await resp.json().catch(() => null);
  const streamUrl = String(track?.stream_url ?? "").trim();
  if (!ehUrlStreamHearthisValida(streamUrl)) return null;
  lembrarStreamHearthis(id, streamUrl, track?.permalink_url ?? "");
  return streamUrl;
}
