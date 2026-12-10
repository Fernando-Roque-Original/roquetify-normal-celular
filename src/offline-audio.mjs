// Downloads explícitos. O cache do shell nunca deve remover este cache.
export const OFFLINE_AUDIO_CACHE = 'roquetify-audio-v1';
export const OFFLINE_LYRICS_CACHE = 'roquetify-lyrics-v1';
const META = 'x-roquetify-track';
const explicitVideo = (track) => Boolean(track?.videoId || /^ytmusic:[\w-]{11}$/.test(String(track?.streamUrl ?? '')));

export function matchesOfflineAudio(saved, track) {
  if (!track?.id && !explicitVideo(track)) return false;
  try {
    if (explicitVideo(track)) return saved.offlineKey === offlineAudioKey(track);
    return saved.id === track.id || saved.offlineKey === offlineAudioKey(track);
  } catch { return false; }
}

export function offlineAudioKey(track = {}) {
  if (track.videoId && !/^[\w-]{11}$/.test(String(track.videoId))) throw new Error('videoId inválido para identidade do áudio.');
  const videoId = String(track.videoId || String(track.streamUrl ?? '').match(/^ytmusic:([\w-]{11})$/)?.[1] || '');
  if (videoId) return `youtube:${videoId}`;
  if (!track.id) throw new Error('Faixa sem identidade para download.');
  return `${track.playbackSource || track.source || 'audio'}:${track.id}`;
}

export function offlineStreamUrl(track) {
  const source = String(track?.streamUrl ?? '');
  if (source.startsWith('ytmusic:')) {
    if (!/^ytmusic:[\w-]{11}$/.test(source)) throw new Error('Identidade YouTube inválida.');
    return `/api/ytmusic-stream?videoId=${encodeURIComponent(source.slice(8))}`;
  }
  if (source.startsWith('soundcloud:')) {
    if (!/^soundcloud:\d+$/.test(source)) throw new Error('Identidade SoundCloud inválida.');
    return `/api/soundcloud-stream?trackId=${encodeURIComponent(source.slice(11))}`;
  }
  if (source.startsWith('bandcamp:')) {
    if (!/^bandcamp:\d+:\d+$/.test(source)) throw new Error('Identidade Bandcamp incompleta.');
    const [bandId, trackId] = source.slice(9).split(':');
    if (!/^\d+$/.test(bandId ?? '') || !/^\d+$/.test(trackId ?? '')) throw new Error('Identidade Bandcamp incompleta.');
    return `/api/bandcamp-stream?trackId=${encodeURIComponent(trackId)}&bandId=${encodeURIComponent(bandId)}`;
  }
  if (/^https?:\/\//.test(source) || source.startsWith('/')) return source;
  throw new Error('Esta faixa ainda não tem áudio direto para baixar.');
}

export function createOfflineAudioStore({ caches = globalThis.caches, fetch = globalThis.fetch, origin = globalThis.location?.origin ?? 'http://localhost' } = {}) {
  const pending = new Map();
  const open = async () => {
    if (!caches) throw new Error('Downloads exigem contexto seguro (localhost ou HTTPS).');
    return caches.open(OFFLINE_AUDIO_CACHE);
  };
  const openLyrics = async () => {
    if (!caches) return null;
    return caches.open(OFFLINE_LYRICS_CACHE);
  };
  const urlFor = (key) => `${origin}/__roquetify_offline_audio__/${encodeURIComponent(key)}`;
  const lyricsUrlFor = (key) => `${origin}/__roquetify_offline_lyrics__/${encodeURIComponent(key)}`;
  function lyricsKeysFor(track) {
    if (!track || typeof track !== 'object') return [];
    const keys = [];
    try {
      const k = offlineAudioKey(track);
      if (k) keys.push(k);
    } catch { /* fallback por id */ }
    if (track.id) {
      const idKey = `id:${String(track.id)}`;
      if (!keys.includes(idKey)) keys.push(idKey);
    }
    return keys;
  }
  function metadata(response, url) {
    try {
      if (!response || response.status !== 200) return null;
      const saved = JSON.parse(decodeURIComponent(response.headers.get(META)));
      if (!saved || Array.isArray(saved) || typeof saved !== 'object' ||
          !Number.isSafeInteger(saved.offlineBytes) || saved.offlineBytes <= 0 ||
          saved.playbackType !== 'audio' || saved.playbackScope !== 'full' ||
          saved.offlineKey !== offlineAudioKey(saved) ||
          (url && urlFor(saved.offlineKey) !== url)) return null;
      return saved;
    }
    catch { return null; }
  }
  async function find(track) {
    if (!track || typeof track !== 'object') return null;
    const cache = await open();
    if (track.id || track.videoId || String(track.streamUrl).startsWith('ytmusic:')) {
      const url = urlFor(offlineAudioKey(track));
      const response = await cache.match(url);
      if (response && metadata(response, url)) return { url, response };
    }
    // Um vídeo já escolhido é identidade mais forte que a entrada de catálogo.
    if (track.id && !explicitVideo(track)) {
      for (const request of await cache.keys()) {
        const response = await cache.match(request.url);
        if (metadata(response, request.url)?.id === track.id) return { url: request.url, response };
      }
    }
    return null;
  }
  async function list() {
    const cache = await open();
    const tracks = [];
    // Do not fan out a Response/body handle for the entire offline library.
    for (const request of await cache.keys()) {
      const saved = metadata(await cache.match(request.url), request.url);
      if (saved) tracks.push(saved);
    }
    return tracks;
  }
  async function save(track, { preferM4a = false } = {}) {
    track = { ...track };
    if (track.isLive || ['preview', 'partial'].includes(track.playbackScope) || Number(track.previewSeconds) > 0 || Number(track.truncatedAt) > 0 || String(track.playbackType).startsWith('youtube') || track.playbackType === 'spotify-embed') {
      throw new Error('Download disponível apenas para faixa completa com áudio direto.');
    }
    const key = offlineAudioKey(track);
    if (pending.has(key)) return pending.get(key);
    const operation = (async () => {
      let fetchUrl = offlineStreamUrl(track);
      if (preferM4a && fetchUrl.startsWith('/api/ytmusic-stream') && !/[?&]formato=/.test(fetchUrl)) {
        fetchUrl = `${fetchUrl}${fetchUrl.includes('?') ? '&' : '?'}formato=m4a`;
      }
      const response = await fetch(fetchUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Não foi possível baixar o áudio (HTTP ${response.status}).`);
      const type = response.headers.get('content-type') || '';
      if (!/^(audio\/|video\/webm|application\/ogg)/i.test(type)) throw new Error('A fonte não entregou um arquivo de áudio.');
      const range = response.headers.get('content-range');
      const match = range?.match(/^bytes 0-(\d+)\/(\d+)$/);
      if ((response.status === 206 || range) && (!match || Number(match[1]) + 1 !== Number(match[2]))) {
        throw new Error('Download incompleto: a fonte entregou somente parte da faixa.');
      }
      const blob = await response.blob();
      const declared = Number(match?.[2] || response.headers.get('content-length'));
      if (!blob.size || (declared > 0 && blob.size !== declared)) throw new Error('Download incompleto; tente novamente com conexão estável.');
      // Whitelist: nenhum token, header ou URL assinada integra os metadados.
      const saved = Object.fromEntries(['id', 'remoteId', 'name', 'creator', 'type', 'artworkUrl', 'source', 'sourceLabel', 'playbackSource', 'catalogSource', 'durationSeconds', 'catalogDurationSeconds', 'manualRecording', 'videoId', 'licenseUrl', 'externalUrl'].map((field) => [field, track[field]]));
      const stableSource = /^(ytmusic|soundcloud|bandcamp):/.test(String(track.streamUrl)) || /^\/(?!\/)/.test(String(track.streamUrl));
      Object.assign(saved, { streamUrl: stableSource ? track.streamUrl : `offline:${key}`, playbackType: 'audio', playbackScope: 'full', offlineKey: key, offlineBytes: blob.size, downloadedAt: new Date().toISOString() });
      const headers = { 'content-type': type, 'content-length': String(blob.size), [META]: encodeURIComponent(JSON.stringify(saved)) };
      try { await (await open()).put(urlFor(key), new Response(blob, { status: 200, headers })); }
      catch (error) {
        if (error.name === 'QuotaExceededError') throw new Error('Sem espaço para este download. Remova uma faixa baixada e tente novamente.');
        throw error;
      }
      return saved;
    })();
    pending.set(key, operation);
    try { return await operation; }
    finally { pending.delete(key); }
  }
  async function saveLyrics(track, lyrics) {
    if (!track || typeof track !== 'object' || !lyrics || typeof lyrics !== 'object') return null;
    const syncedLyrics = typeof lyrics.syncedLyrics === 'string' ? lyrics.syncedLyrics : '';
    const plainLyrics = typeof lyrics.plainLyrics === 'string' ? lyrics.plainLyrics : '';
    const instrumental = Boolean(lyrics.instrumental);
    if (!syncedLyrics.trim() && !plainLyrics.trim() && !instrumental) return null;
    const keys = lyricsKeysFor(track);
    if (!keys.length) return null;
    const cache = await openLyrics();
    if (!cache) return null;
    const payload = {
      syncedLyrics,
      plainLyrics,
      instrumental,
      ...(lyrics.manualSaved === true ? { manualSaved: true } : {}),
      provider: typeof lyrics.provider === 'string' && lyrics.provider.trim() ? lyrics.provider.trim() : 'Offline',
      savedAt: new Date().toISOString(),
    };
    const body = JSON.stringify(payload);
    for (const k of keys) {
      try {
        await cache.put(
          lyricsUrlFor(k),
          new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } })
        );
      } catch { /* nao falha o fluxo principal se cota de letra estourar */ }
    }
    return payload;
  }
  async function readLyrics(track) {
    const keys = lyricsKeysFor(track);
    if (!keys.length) return null;
    const cache = await openLyrics();
    if (!cache) return null;
    for (const k of keys) {
      try {
        const res = await cache.match(lyricsUrlFor(k));
        if (!res || res.status !== 200) continue;
        const parsed = await res.json();
        if (parsed && typeof parsed === 'object' && (parsed.syncedLyrics || parsed.plainLyrics || parsed.instrumental)) {
          return parsed;
        }
      } catch { /* segue para a proxima chave */ }
    }
    return null;
  }
  async function removeLyrics(track) {
    const keys = lyricsKeysFor(track);
    if (!keys.length) return false;
    const cache = await openLyrics();
    if (!cache) return false;
    let removed = false;
    for (const k of keys) {
      try {
        if (await cache.delete(lyricsUrlFor(k))) removed = true;
      } catch { /* segue */ }
    }
    return removed;
  }
  return {
    save, list,
    saveLyrics, readLyrics, removeLyrics,
    read: async (track) => {
      const found = await find(track);
      if (!found) return null;
      const saved = metadata(found.response, found.url);
      const blob = await found.response.blob();
      return blob.size === saved.offlineBytes ? { track: saved, blob } : null;
    },
    remove: async (track) => {
      if (!track || typeof track !== 'object') return false;
      // Serialize with an already running save: a late network response must not
      // silently resurrect a download the user just removed.
      let key = '';
      try { key = offlineAudioKey(track); } catch { return false; }
      const saving = pending.get(key);
      if (saving) { try { await saving; } catch { /* Existing cached data may still be removable. */ } }
      const found = await find(track);
      return found ? (await open()).delete(found.url) : false;
    },
    usage: async () => { const tracks = await list(); return { count: tracks.length, bytes: tracks.reduce((n, track) => n + track.offlineBytes, 0) }; }
  };
}
