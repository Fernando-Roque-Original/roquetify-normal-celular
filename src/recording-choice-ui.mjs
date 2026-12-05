export function setupRecordingChoice({ getTrack, getChoice, choose, reset, notify }) {
  const byId = id => document.getElementById(id);
  const dialog = byId('recording-dialog'), buttons = [byId('recording-choose'), byId('recording-choose-mobile')];
  const results = byId('recording-results'), status = byId('recording-status');
  const resetButton = byId('recording-reset');
  let controller;
  function cancel() { controller?.abort(); controller = null; if (dialog.open) dialog.close(); }
  function update() { const track = getTrack(); for (const button of buttons) button.disabled = !track?.name || !track?.creator || track.isLive || track.playbackType === 'spotify-embed'; }
  const open = async () => {
    cancel(); const track = getTrack(); if (!track) return;
    byId('source-dialog').close();
    const request = new AbortController(); controller = request;
    results.replaceChildren(); status.textContent = 'Buscando gravações compatíveis…';
    byId('recording-track').textContent = `${track.name} — ${track.creator}`;
    resetButton.disabled = !getChoice(track);
    resetButton.onclick = () => { cancel(); reset(track); };
    dialog.showModal();
    try {
      const params = new URLSearchParams({ title: track.name, artist: track.creator,
        durationSeconds: String(track.catalogDurationSeconds ?? track.durationSeconds ?? 0) });
      const response = await fetch(`/api/music-candidates?${params}`, { signal: request.signal });
      const payload = await response.json();
      if (request.signal.aborted || controller !== request) return;
      if (!response.ok) throw new Error(payload.error || 'Não foi possível buscar gravações.');
      const items = payload.items ?? [];
      status.textContent = items.length ? 'Escolha depois de conferir os dados. A disponibilidade será validada ao tocar.' : 'Nenhuma gravação compatível foi encontrada. A faixa atual não foi alterada.';
      for (const candidate of items) {
        if (!/^[\w-]{11}$/.test(candidate.videoId ?? '')) continue;
        const row = document.createElement('li'), title = document.createElement('strong');
        title.textContent = candidate.name;
        const detail = document.createElement('span');
        const duration = Math.round(Number(candidate.durationSeconds) || 0);
        detail.textContent = `${candidate.creator} · ${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')} · YouTube`;
        const link = document.createElement('a');
        link.href = `https://www.youtube.com/watch?v=${candidate.videoId}`;
        link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Conferir fonte';
        const use = document.createElement('button'); use.type = 'button'; use.className = 'secondary-button';
        use.dataset.recordingVideo = candidate.videoId; use.textContent = 'Usar e lembrar';
        use.addEventListener('click', () => {
          if (request.signal.aborted || controller !== request) return;
          cancel(); void choose(track, candidate);
        });
        row.append(title, detail, link, use); results.append(row);
      }
    } catch (error) { if (!request.signal.aborted) { status.textContent = error.message; notify(error.message, true); } }
  };
  for (const button of buttons) button.addEventListener('click', open);
  byId('recording-close').addEventListener('click', cancel);
  dialog.addEventListener('close', () => { controller?.abort(); controller = null; });
  update();
  return { cancel, update };
}
