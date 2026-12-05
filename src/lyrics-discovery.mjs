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
    if (local.length || localOnly) return { items: local.slice(offset, offset + limit), scope: 'session', provider: 'Letras já consultadas nesta sessão', total: local.length };
    const key = String(apiKey() ?? '').trim();
    if (!key) throw failure('Nenhuma letra já consultada corresponde ao trecho. A busca global por letras requer MUSIXMATCH_API_KEY autorizada no servidor.', 'LYRICS_PROVIDER_REQUIRED');
    try {
      const url = new URL('https://api.musixmatch.com/ws/1.1/track.search');
      url.search = new URLSearchParams({ apikey: key, q_lyrics: phrase, f_has_lyrics: '1', s_track_rating: 'desc', page_size: String(limit), page: String(Math.floor(offset / limit) + 1) }).toString();
      const response = await fetchImpl(url, { signal, headers: { accept: 'application/json' }, redirect: 'error' });
      if (!response.ok) throw failure('O provedor de busca por letras não respondeu.', 'LYRICS_PROVIDER_UNAVAILABLE');
      const message = (await response.json())?.message;
      if (message?.header?.status_code !== 200) throw failure('O provedor recusou a busca por letras. Verifique autorização e quota.', 'LYRICS_PROVIDER_REJECTED');
      const tracks = Array.isArray(message?.body?.track_list) ? message.body.track_list : [];
      const items = tracks.map(entry => { const t = entry?.track; return item(t?.track_id, t?.track_name, t?.artist_name, t?.track_length, 'musixmatch'); }).filter(Boolean);
      return { items, scope: 'global', provider: 'Musixmatch · descoberta por letra', total: Number(message.header.available) || items.length };
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Busca cancelada.', 'AbortError');
      if (error.code?.startsWith('LYRICS_')) throw error;
      throw failure('A busca por letras está indisponível neste momento.', 'LYRICS_PROVIDER_UNAVAILABLE');
    }
  }
  return { remember, search };
}
