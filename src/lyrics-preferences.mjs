const STORAGE_KEY = "roquetify:lyrics-offsets:v1";
const validSeconds = (seconds) => typeof seconds === "number" && Number.isFinite(seconds) && Math.abs(seconds) <= Number.MAX_SAFE_INTEGER;
const validId = (trackId) => typeof trackId === "string" && trackId.trim().length > 0;

function readOffsets(storage) {
  // Falha de acesso deve chegar a save para não substituir ajustes sem lê-los.
  const raw = storage.getItem(STORAGE_KEY);
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return new Map(); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return new Map();
  return new Map(Object.entries(parsed).filter(([id, seconds]) => validId(id) && validSeconds(seconds)));
}

/** Segundos de correção manual por faixa; ausência ou erro de storage = zero. */
export function loadLyricsOffset(storage, trackId) {
  if (!validId(trackId)) return 0;
  try { return readOffsets(storage).get(trackId) ?? 0; }
  catch { return 0; }
}

/** Não impõe teto de produto: só rejeita números fora da precisão segura do JS. */
export function saveLyricsOffset(storage, trackId, seconds) {
  if (!validId(trackId) || !validSeconds(seconds)) return false;
  try {
    const offsets = readOffsets(storage);
    if (seconds === 0) offsets.delete(trackId);
    else offsets.set(trackId, seconds);
    // fromEntries cria propriedades próprias; __proto__ não altera protótipos.
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(offsets)));
    return true;
  } catch { return false; }
}
