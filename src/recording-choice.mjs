export const RECORDING_CHOICES_KEY = 'roquetify:recording-choices-v1';
const videoPattern = /^[A-Za-z0-9_-]{11}$/;
const text = value => String(value ?? '').trim();

export function recordingIdentity(track) {
  return JSON.stringify([text(track?.id), text(track?.catalogSource ?? track?.source),
    text(track?.name), text(track?.creator), text(track?.isrc),
    Number(track?.catalogDurationSeconds ?? track?.durationSeconds) || 0]);
}

export function withRecordingChoice(track, choice) {
  if (!choice && !track.manualRecording) return track;
  const duration = Number(track.catalogDurationSeconds ?? track.durationSeconds) || 0;
  return { ...track, catalogSource: track.catalogSource ?? track.source,
    catalogDurationSeconds: duration, durationSeconds: duration,
    manualRecording: Boolean(choice), videoId: choice ? safeChoice(choice).videoId : '',
    streamUrl: `resolve:${track.id}`, playbackType: 'youtube-resolve', fullOnly: true,
    offlinePlayback: false };
}

function safeChoice(candidate) {
  if (!videoPattern.test(candidate?.videoId ?? '')) throw new Error('Escolha uma gravação válida.');
  return { videoId: candidate.videoId, name: text(candidate.name).slice(0, 300),
    creator: text(candidate.creator).slice(0, 300), durationSeconds: Number(candidate.durationSeconds) || 0 };
}

export function normalizeRecordingChoices(entries) {
  if (!Array.isArray(entries)) throw new Error('Escolhas de gravação inválidas.');
  const seen = new Set();
  return entries.map(entry => {
    const identity = JSON.parse(entry?.identity);
    if (!Array.isArray(identity) || identity.length !== 6 || !identity.slice(0, 5).every(value => typeof value === 'string')
      || !identity[0] || !identity[2] || !identity[3] || !Number.isFinite(identity[5]) || identity[5] < 0
      || seen.has(entry.identity)) throw new Error('Identidade de gravação inválida ou duplicada.');
    seen.add(entry.identity);
    return { identity: entry.identity, choice: safeChoice(entry.choice) };
  });
}

export function createRecordingChoiceStore(storage) {
  const read = () => {
    const raw = storage.getItem(RECORDING_CHOICES_KEY);
    return raw === null ? [] : normalizeRecordingChoices(JSON.parse(raw));
  };
  return {
    get(track) {
      try { return read().find(entry => entry.identity === recordingIdentity(track))?.choice ?? null; }
      catch { return null; }
    },
    save(track, candidate) {
      const identity = recordingIdentity(track), choice = safeChoice(candidate);
      const entries = read().filter(entry => entry?.identity !== identity);
      entries.push({ identity, choice });
      storage.setItem(RECORDING_CHOICES_KEY, JSON.stringify(entries));
    },
    remove(track) {
      storage.setItem(RECORDING_CHOICES_KEY, JSON.stringify(read().filter(entry => entry?.identity !== recordingIdentity(track))));
    }
  };
}
