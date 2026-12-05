// JavaScript ES2022 — validação isolada para histórico e restauração do player.
import { sameOccurrence, withOccurrences } from './track-occurrences.mjs?v=70';

const DEFAULT_SESSION = Object.freeze({
  currentTrack: null,
  queueTracks: [],
  position: 0,
  volume: .8,
  playbackRate: 1,
  shuffleEnabled: false,
  repeatMode: 0
});

function finite(value, fallback, minimum, maximum) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
}

function validTrack(value) {
  if (!value || typeof value !== "object") return null;
  const id = String(value.id ?? "").trim();
  const name = String(value.name ?? "").trim();
  const creator = String(value.creator ?? "").trim();
  const streamUrl = String(value.streamUrl ?? "").trim();
  if (!id || !name || !creator || !streamUrl) return null;
  return { ...value, id, name, creator, streamUrl };
}

export function mergePlaybackHistory(history, item, limit = 50) {
  const next = validTrack(item);
  if (!next) return Array.isArray(history) ? history.slice(0, limit) : [];
  const existing = Array.isArray(history) ? history.filter((entry) => entry?.id !== next.id) : [];
  return [next, ...existing].slice(0, Math.max(1, limit));
}

export function normalizePlaybackSession(value) {
  if (!value || typeof value !== "object") return { ...DEFAULT_SESSION, queueTracks: [] };
  let currentTrack = validTrack(value.currentTrack);
  const rawQueue = Array.isArray(value.queueTracks)
    ? value.queueTracks.map(validTrack).filter(Boolean)
    : [];
  let currentIndex = currentTrack ? rawQueue.findIndex(track => currentTrack.entryId
    ? sameOccurrence(track, currentTrack) : track.id === currentTrack.id) : -1;
  if (currentTrack && currentIndex < 0) { rawQueue.unshift(currentTrack); currentIndex = 0; }
  const queueTracks = withOccurrences(rawQueue);
  if (currentTrack) currentTrack = { ...currentTrack, entryId: queueTracks[currentIndex].entryId };
  return {
    currentTrack,
    queueTracks,
    position: finite(value.position, 0, 0, 60 * 60 * 12),
    volume: finite(value.volume, .8, 0, 1),
    playbackRate: finite(value.playbackRate, 1, .5, 2),
    shuffleEnabled: value.shuffleEnabled === true,
    repeatMode: [0, 1, 2].includes(Number(value.repeatMode)) ? Number(value.repeatMode) : 0
  };
}
