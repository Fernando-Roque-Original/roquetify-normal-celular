// Recording IDs identify audio/favorites; entry IDs identify an occurrence in a list.
export const validEntryId = value => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(value);
export const occurrenceKey = track => JSON.stringify([track?.id ?? '', track?.entryId ?? '']);
export const sameOccurrence = (left, right) => Boolean(left && right && occurrenceKey(left) === occurrenceKey(right));

export function withOccurrences(tracks) {
  const used = new Set();
  return tracks.map((track, index) => {
    let entryId = validEntryId(track.entryId) ? track.entryId : `occ:${index}`;
    let suffix = 0;
    while (used.has(entryId)) entryId = `occ:${index}:${++suffix}`;
    used.add(entryId);
    return { ...track, entryId };
  });
}

export function selectQueueOccurrence(source, item) {
  const playable = (source ?? []).filter(track => track?.streamUrl);
  let index = item.entryId ? playable.findIndex(track => sameOccurrence(track, item)) : playable.indexOf(item);
  if (index < 0 && !item.entryId) index = playable.findIndex(track => track.id === item.id);
  if (index < 0) index = playable.findIndex(track => track.id === item.id && !track.entryId);
  const tracks = withOccurrences(index < 0 ? [item, ...playable] : playable);
  index = index < 0 ? 0 : index;
  const selected = { ...item, entryId: tracks[index].entryId };
  tracks[index] = selected;
  return { tracks, item: selected };
}
