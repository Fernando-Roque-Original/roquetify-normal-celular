import { exportPlaylistData, parsePlaylistImport, parsePlaylistReference, normalizeImportCompleteness } from './playlist-import.mjs?v=70';
import { THEME_STORAGE_KEY, normalizeThemePreferences } from './theme.mjs?v=70';
import { RECORDING_CHOICES_KEY, normalizeRecordingChoices } from './recording-choice.mjs?v=70';
import { withOccurrences } from './track-occurrences.mjs?v=70';

const PLAYLISTS_KEY = 'roquetify:playlists';
const FAVORITES_KEY = 'roquetify:favorites';
const FORMAT = 'roquetify-library';
const VERSION = 1;
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function freezeSnapshot(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}

function normalizeData(payload) {
  if (!record(payload) || !Array.isArray(payload.playlists) || !Array.isArray(payload.favorites)) throw new Error('Backup inválido: playlists e curtidas devem ser listas.');
  const seen = new Set();
  const playlists = payload.playlists.map((playlist) => {
    if (!record(playlist) || typeof playlist.id !== 'string' || !playlist.id.trim() ||
        playlist.id === 'local-curtidas' || seen.has(playlist.id)) throw new Error('Backup inválido: identidade de playlist ausente, reservada ou duplicada.');
    seen.add(playlist.id);
    return normalizePlaylist(playlist);
  });
  if (Object.hasOwn(payload, 'appearance') && !record(payload.appearance)) throw new Error('Backup inválido: aparência deve ser um objeto.');
  return { playlists, favorites: portableTracks(payload.favorites),
    ...(Object.hasOwn(payload, 'appearance') ? { appearance: normalizeThemePreferences(payload.appearance) } : {}),
    ...(Object.hasOwn(payload, 'recordingChoices') ? { recordingChoices: normalizeRecordingChoices(payload.recordingChoices) } : {}) };
}

function normalizePlaylist(playlist) {
  if (!record(playlist) || typeof playlist.name !== 'string' || !playlist.name.trim() || !Array.isArray(playlist.tracks)) throw new Error('Backup inválido: nome ou faixas da playlist.');
  if (playlist.createdAt != null && (typeof playlist.createdAt !== 'string' || !Number.isFinite(Date.parse(playlist.createdAt)))) throw new Error('Backup inválido: data da playlist.');
  const origin = parsePlaylistReference(typeof playlist.origin === 'string' ? playlist.origin : playlist.origin?.url);
  if (playlist.origin != null && !origin) throw new Error('Backup inválido: origem de playlist.');
  const tracks = portableTracks(playlist.tracks);
  return { id: playlist.id, name: playlist.name,
    createdAt: playlist.createdAt ?? null, tracks,
    ...(playlist.importCompleteness !== undefined ? { importCompleteness: normalizeImportCompleteness(playlist.importCompleteness, tracks.length) } : {}),
    ...(origin ? { origin } : {}) };
}

function portableUrl(raw, normalized, field) {
  if (!normalized) return '';
  try {
    const url = new URL(raw);
    const youtubeWatch = ['youtube.com', 'www.youtube.com'].includes(url.hostname) && url.pathname === '/watch' &&
      [...url.searchParams.keys()].every((key) => key === 'v') && url.searchParams.getAll('v').length === 1;
    if (url.search && !youtubeWatch) return '';
    if (/\.(?:mp3|m4a|mp4|aac|flac|opus|ogg|oga|wav|webm|m3u8)(?:$|\/)|\/(?:videoplayback|audio|stream)(?:\/|$)/i.test(url.pathname)) return '';
    if (field === 'externalUrl' && !['youtube.com', 'www.youtube.com', 'music.youtube.com', 'open.spotify.com', 'deezer.com', 'www.deezer.com', 'audius.co', 'archive.org', 'commons.wikimedia.org', 'musicbrainz.org'].includes(url.hostname)) return '';
    return normalized;
  } catch { return ''; }
}

function portableTracks(tracks) {
  // Normalize each occurrence: whole-playlist import intentionally deduplicates,
  // while a backup must not silently drop an occurrence or change its order.
  return withOccurrences(tracks.map((track) => {
    if (!record(track)) throw new Error('Backup inválido: estrutura de faixa.');
    if (track.isrc != null && track.isrc !== '' && (typeof track.isrc !== 'string' || !/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(track.isrc.toUpperCase().replace(/[-\s]/g, '')))) throw new Error('Backup inválido: ISRC da faixa.');
    if (track.videoId != null && track.videoId !== '' && (typeof track.videoId !== 'string' || !/^[\w-]{11}$/.test(track.videoId))) throw new Error('Backup inválido: videoId da faixa.');
    if (track.unavailable != null && typeof track.unavailable !== 'boolean') throw new Error('Backup inválido: faixa indisponível.');
    if (track.position != null && (!Number.isInteger(track.position) || track.position < 0)) throw new Error('Backup inválido: posição da faixa.');
    const normalized = JSON.parse(exportPlaylistData({ name: 'Backup', tracks: [track] })).tracks[0];
    for (const field of ['externalUrl', 'artworkUrl', 'licenseUrl']) normalized[field] = portableUrl(track[field], normalized[field], field);
    return normalized;
  }));
}

export function exportLibraryBackup(storage) {
  const playlists = JSON.parse(storage.getItem(PLAYLISTS_KEY) ?? '[]');
  const favorites = JSON.parse(storage.getItem(FAVORITES_KEY) ?? '[]');
  const appearance = storage.getItem(THEME_STORAGE_KEY);
  const recordingChoices = storage.getItem(RECORDING_CHOICES_KEY);
  if (!Array.isArray(playlists)) throw new Error('Backup inválido: playlists armazenadas não são uma lista.');
  const data = normalizeData({
    playlists: playlists.map((playlist) => ({ ...playlist, name: playlist?.nome,
      createdAt: playlist?.criadaEm, tracks: playlist?.faixas })),
    favorites, ...(appearance !== null ? { appearance: JSON.parse(appearance) } : {}),
    ...(recordingChoices !== null ? { recordingChoices: JSON.parse(recordingChoices) } : {})
  });
  return JSON.stringify({
    format: FORMAT, version: VERSION, ...data
  }, null, 2);
}

export function prepareLibraryRestore(text) {
  const payload = JSON.parse(text);
  if (!record(payload) || payload.format !== FORMAT) throw new Error('Formato de backup desconhecido.');
  if (payload.version !== VERSION) throw new Error('Versão de backup não suportada.');
  const data = normalizeData(payload);
  return freezeSnapshot({ format: FORMAT, version: VERSION,
    summary: { playlists: data.playlists.length, favorites: data.favorites.length,
      tracks: data.playlists.reduce((sum, playlist) => sum + playlist.tracks.length, data.favorites.length),
      ...(data.recordingChoices ? { recordingChoices: data.recordingChoices.length } : {}) },
    data });
}

export function restoreLibraryBackup(storage, plan) {
  const previous = new Map();
  const attempted = [];
  try {
    if (!record(plan) || !record(plan.data) || !record(plan.summary)) throw new Error('Plano de backup inválido.');
    const checked = prepareLibraryRestore(JSON.stringify({ ...plan.data, format: plan.format, version: plan.version }));
    if (Object.entries(checked.summary).some(([key, value]) => plan.summary[key] !== value)) throw new Error('Resumo do backup não corresponde ao conteúdo.');
    const internalTracks = (tracks) => tracks.map((track) => parsePlaylistImport(JSON.stringify([track])).tracks[0]);
    const playlists = checked.data.playlists.map((playlist) => ({ id: playlist.id, nome: playlist.name,
      criadaEm: playlist.createdAt, faixas: internalTracks(playlist.tracks),
      ...(playlist.importCompleteness ? { importCompleteness: playlist.importCompleteness } : {}),
      ...(playlist.origin ? { origin: playlist.origin } : {}) }));
    const writes = [[PLAYLISTS_KEY, JSON.stringify(playlists)], [FAVORITES_KEY, JSON.stringify(internalTracks(checked.data.favorites))]];
    if (Object.hasOwn(checked.data, 'appearance')) writes.push([THEME_STORAGE_KEY, JSON.stringify(checked.data.appearance)]);
    if (Object.hasOwn(checked.data, 'recordingChoices')) writes.push([RECORDING_CHOICES_KEY, JSON.stringify(checked.data.recordingChoices)]);
    // Compensation, not a cross-tab transaction: callers must ask the user to
    // close other app tabs. Read all previous bytes before the first write.
    for (const [key] of writes) previous.set(key, storage.getItem(key));
    for (const [key, value] of writes) {
      attempted.push(key);
      storage.setItem(key, value);
    }
  } catch {
    let rollbackComplete = true;
    for (const key of attempted.reverse()) {
      try {
        if (previous.get(key) === null) storage.removeItem(key);
        else storage.setItem(key, previous.get(key));
      } catch { rollbackComplete = false; }
    }
    const error = new Error(rollbackComplete ? 'Restauração falhou; valores anteriores recuperados.' : 'Restauração falhou e a recuperação não foi completa. Preserve o arquivo de backup.');
    error.rollbackComplete = rollbackComplete;
    throw error;
  }
  return { ok: true };
}
