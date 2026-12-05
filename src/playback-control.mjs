// Platform-neutral controls: no DOM, storage, Electron or provider dependencies.
export function createPlaybackRequestGate() {
  let current;
  return {
    begin() {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      return { signal: controller.signal, isCurrent: () => current === controller && !controller.signal.aborted };
    },
    cancel() { current?.abort(); current = undefined; }
  };
}

export function clampSeekTarget(seconds, duration) {
  if (!Number.isFinite(seconds) || !Number.isFinite(duration) || duration <= 0) return null;
  return Math.min(duration, Math.max(0, seconds));
}

// Lines are ordered by the LRC parser. Repeated timestamps select the last line.
export function activeTimedLineIndex(lines, position) {
  if (!Number.isFinite(position)) return -1;
  let low = 0, high = lines.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (lines[middle].time <= position) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export function createSeekController({ duration, seek, preview = () => {}, commit = () => {}, schedule = globalThis.requestAnimationFrame, cancel = globalThis.cancelAnimationFrame }) {
  let target = null;
  let frame = null;
  let dragging = false;
  function flush() {
    if (frame !== null) cancel(frame);
    frame = null;
    if (target === null) return;
    const value = target;
    target = null;
    seek(value);
    commit(value);
  }
  return {
    get pending() { return target !== null; },
    request(seconds) {
      const value = clampSeekTarget(seconds, duration());
      if (value === null) return false;
      target = value;
      preview(target);
      if (!dragging && frame === null) frame = schedule(flush);
      return true;
    },
    flush,
    begin() { dragging = true; if (frame !== null) cancel(frame); frame = null; },
    end() { dragging = false; flush(); },
    cancel() { if (frame !== null) cancel(frame); frame = null; target = null; dragging = false; }
  };
}
