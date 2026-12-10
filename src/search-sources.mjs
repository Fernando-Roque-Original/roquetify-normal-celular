// Módulo puro ES (compatível com navegador, Service Worker e Node).
// Filtro por plataforma na busca, atalhos @plataforma e modo de deduplicação.

export const PLATFORM_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "Todas", aliases: Object.freeze(["all", "todas", "tudo"]), shortcut: null, scope: "all" }),
  Object.freeze({ id: "local", label: "Local", aliases: Object.freeze(["local", "pc", "offline", "biblioteca"]), shortcut: "@local", scope: "local" }),
  Object.freeze({ id: "youtube-music", label: "YouTube Music", aliases: Object.freeze(["yt", "ytm", "youtubemusic", "youtube-music"]), shortcut: "@yt", scope: "direct" }),
  Object.freeze({ id: "youtube-video", label: "Vídeos YT", aliases: Object.freeze(["ytv", "video", "videos", "youtube-video"]), shortcut: "@ytv", scope: "direct" }),
  Object.freeze({ id: "spotify", label: "Spotify", aliases: Object.freeze(["sp", "spotify"]), shortcut: "@sp", scope: "catalog-resolve" }),
  Object.freeze({ id: "deezer", label: "Deezer", aliases: Object.freeze(["dz", "deezer"]), shortcut: "@dz", scope: "catalog-resolve" }),
  Object.freeze({ id: "soundcloud", label: "SoundCloud", aliases: Object.freeze(["sc", "soundcloud"]), shortcut: "@sc", scope: "direct" }),
  Object.freeze({ id: "bandcamp", label: "Bandcamp", aliases: Object.freeze(["bc", "bandcamp"]), shortcut: "@bc", scope: "direct" }),
  Object.freeze({ id: "audius", label: "Audius", aliases: Object.freeze(["au", "audius"]), shortcut: "@au", scope: "direct" }),
  Object.freeze({ id: "hearthis", label: "Hearthis", aliases: Object.freeze(["ht", "hearthis", "hearthis.at"]), shortcut: "@ht", scope: "direct" }),
  Object.freeze({ id: "internet-archive", label: "Archive", aliases: Object.freeze(["ia", "archive", "internet-archive"]), shortcut: "@ia", scope: "direct" }),
  Object.freeze({ id: "itunes", label: "iTunes", aliases: Object.freeze(["it", "itunes", "apple", "apple-music"]), shortcut: "@it", scope: "catalog-resolve" }),
  Object.freeze({ id: "radio-browser", label: "Rádios", aliases: Object.freeze(["radio", "rd", "radios", "radio-browser"]), shortcut: "@radio", scope: "live" }),
]);

const CANONICAL_ORDER = new Map(PLATFORM_FILTERS.map((entry, idx) => [entry.id, idx]));
const ALIAS_TO_ID = new Map();
for (const entry of PLATFORM_FILTERS) {
  ALIAS_TO_ID.set(entry.id, entry.id);
  for (const alias of entry.aliases) {
    ALIAS_TO_ID.set(alias.toLowerCase(), entry.id);
  }
}

export function resolverIdFonteBusca(token) {
  const clean = String(token ?? "").trim().toLowerCase().replace(/^@+/, "");
  if (!clean) return null;
  return ALIAS_TO_ID.get(clean) ?? null;
}

export function normalizarFontesBusca(input) {
  if (!input) return [];
  const rawList = Array.isArray(input)
    ? input
    : String(input).split(/[,\s]+/);
  const selected = new Set();
  for (const raw of rawList) {
    const id = resolverIdFonteBusca(raw);
    if (!id) continue;
    if (id === "all") return [];
    selected.add(id);
  }
  return [...selected].sort((a, b) => (CANONICAL_ORDER.get(a) ?? 999) - (CANONICAL_ORDER.get(b) ?? 999));
}

export function serializarFontesBusca(input) {
  return normalizarFontesBusca(input).join(",");
}

export function extrairAtalhoPlataformaDaBusca(rawQuery) {
  const original = String(rawQuery ?? "").trim();
  if (!original || /^https?:\/\//i.test(original) || /^letra\s*:/i.test(original)) {
    return { query: original, sources: [], hadShortcut: false };
  }
  const tokens = original.split(/\s+/);
  const matched = [];
  let cursor = 0;
  while (cursor < tokens.length) {
    const tk = tokens[cursor];
    if (!tk.startsWith("@") || tk.length < 2) break;
    const id = resolverIdFonteBusca(tk);
    if (!id || id === "all") break;
    matched.push(id);
    cursor += 1;
  }
  const rest = tokens.slice(cursor).join(" ").trim();
  if (!matched.length || !rest) {
    return { query: original, sources: [], hadShortcut: false };
  }
  return {
    query: rest,
    sources: normalizarFontesBusca(matched),
    hadShortcut: true,
  };
}

export function modoDeduplicacaoParaFontes(sources) {
  const list = normalizarFontesBusca(sources);
  return list.length === 1 ? "intra-provider" : "cross-provider";
}

export function alternarFonteNaBarra(currentSources, clickedId, { multi = false } = {}) {
  const target = resolverIdFonteBusca(clickedId);
  if (!target || target === "all") return [];
  const current = normalizarFontesBusca(currentSources);
  if (!multi) {
    if (current.length === 1 && current[0] === target) return [];
    return [target];
  }
  const set = new Set(current);
  if (set.has(target)) set.delete(target);
  else set.add(target);
  return normalizarFontesBusca([...set]);
}

export function rotuloPlataformaBusca(id) {
  const found = PLATFORM_FILTERS.find((item) => item.id === id);
  return found ? found.label : String(id || "");
}
