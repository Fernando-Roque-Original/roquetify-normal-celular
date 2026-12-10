const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const failure = (message, code, httpStatus = 503) => Object.assign(new Error(message), { code, httpStatus });
function item(id, name, creator, duration, source) {
  if (id == null || !/^[\w:-]+$/.test(String(id)) || !String(name ?? '').trim() || !String(creator ?? '').trim()) return null;
  return { id: `${source}:${id}`, type: 'tracks', name: String(name).slice(0, 180), creator: String(creator).slice(0, 180),
    durationSeconds: Math.max(0, Number(duration) || 0), source, catalogSource: source, sourceLabel: source === 'musixmatch' ? 'Musixmatch · descoberta por letra' : 'Letra consultada nesta sessão',
    streamUrl: `resolve:${source}:${id}`, playbackType: 'youtube-resolve', artworkUrl: '' };
}

// Only previously requested lyrics are indexed locally. Global text search needs
// a licensed provider: LRCLIB's q searches metadata, NOT lyric contents.
export function createLyricsDiscovery({ apiKey = () => '', fetchImpl = (...args) => fetch(...args), maxEntries = 500 } = {}) {
  const index = new Map();
  function remember(lyrics) {
    const track = item(lyrics?.id, lyrics?.trackName, lyrics?.artistName, lyrics?.duration, 'lrclib');
    const text = normalize(lyrics?.plainLyrics || String(lyrics?.syncedLyrics ?? '').replace(/\[[^\]]*\]/g, ' '));
    if (!track || !text) return;
    index.delete(track.id); index.set(track.id, { track, text: text.slice(0, 64000) });
    while (index.size > maxEntries) index.delete(index.keys().next().value);
  }
  async function search(query, { signal, limit = 16, offset = 0, localOnly = false } = {}) {
    const phrase = String(query ?? '').trim().slice(0, 180), normalized = normalize(phrase);
    if (normalized.length < 4) throw failure('Digite um trecho com pelo menos quatro caracteres.', 'LYRICS_QUERY_TOO_SHORT', 400);
    signal?.throwIfAborted();
    const local = [...index.values()].filter(entry => entry.text.includes(normalized)).map(entry => entry.track);
    const key = String(apiKey() ?? '').trim();
    if (localOnly || (!key && local.length) || local.length >= offset + limit) {
      return { items: local.slice(offset, offset + limit), scope: 'session', provider: 'Letras já consultadas nesta sessão', total: local.length };
    }
    if (!key) throw failure('Nenhuma letra já consultada corresponde ao trecho. A busca global por letras requer MUSIXMATCH_API_KEY autorizada no servidor.', 'LYRICS_PROVIDER_REQUIRED');
    try {
      const safeLimit = Math.max(1, Number(limit) || 16);
      const safeOffset = Math.max(0, Number(offset) || 0);
      const page = Math.floor(safeOffset / safeLimit) + 1;
      const sliceStart = safeOffset % safeLimit;
      const fetchSize = sliceStart > 0 ? safeLimit + sliceStart : safeLimit;
      const url = new URL('https://api.musixmatch.com/ws/1.1/track.search');
      url.search = new URLSearchParams({ apikey: key, q_lyrics: phrase, f_has_lyrics: '1', s_track_rating: 'desc', page_size: String(fetchSize), page: String(page) }).toString();
      const response = await fetchImpl(url, { signal, headers: { accept: 'application/json' }, redirect: 'error' });
      if (!response.ok) throw failure('O provedor de busca por letras não respondeu.', 'LYRICS_PROVIDER_UNAVAILABLE');
      const message = (await response.json())?.message;
      if (message?.header?.status_code !== 200) throw failure('O provedor recusou a busca por letras. Verifique autorização e quota.', 'LYRICS_PROVIDER_REJECTED');
      const tracks = Array.isArray(message?.body?.track_list) ? message.body.track_list : [];
      const globalItems = tracks
        .slice(sliceStart, sliceStart + safeLimit)
        .map(entry => { const t = entry?.track; return item(t?.track_id, t?.track_name, t?.track_name ? t?.artist_name : '', t?.track_length, 'musixmatch'); })
        .filter(Boolean);
      const seen = new Set();
      const merged = [];
      for (const candidate of [...local.slice(safeOffset), ...globalItems]) {
        const sig = `${normalize(candidate.name)}|${normalize(candidate.creator)}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        merged.push(candidate);
        if (merged.length >= safeLimit) break;
      }
      return { items: merged, scope: 'global', provider: 'Musixmatch · descoberta por letra', total: Math.max(Number(message.header.available) || 0, merged.length) };
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Busca cancelada.', 'AbortError');
      if (error.code?.startsWith('LYRICS_')) throw error;
      throw failure('A busca por letras está indisponível neste momento.', 'LYRICS_PROVIDER_UNAVAILABLE');
    }
  }
  return { remember, search };
}
