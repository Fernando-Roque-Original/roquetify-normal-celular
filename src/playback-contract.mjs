/**
 * Contrato entre a identidade encontrada no catálogo e a fonte que
 * efetivamente reproduz o áudio. Esses dados não podem ser confundidos:
 * MusicBrainz pode identificar a gravação enquanto Deezer/YouTube a tocam.
 */

export function playbackSourceId(item) {
  return String(item?.playbackSource ?? item?.source ?? "");
}

export function playbackScopeFor(item, providerScopes = new Map()) {
  const provider = providerScopes.get(playbackSourceId(item)) ?? {};
  // Um catálogo com amostra de reserva ainda não escolheu a fonte de áudio.
  // Inclusive sessões antigas podem ter persistido scope preview do catálogo.
  const unresolved = item?.playbackType === "youtube-resolve";
  // A DURACAO DA AMOSTRA USA `||`, e nao `??`.
  //
  // `storeableTrack` grava `previewSeconds: Number(item.previewSeconds) || 0`.
  // Uma faixa salva ANTES de a fonte declarar a duracao fica com 0 gravado — e
  // `0 ?? 30` devolve 0, porque `??` so troca null e undefined. O selo entao
  // dizia "amostra 0s": um numero que o usuario le como defeito do app.
  //
  // `truncatedAt` NAO muda: ali o 0 e uma resposta ("nao trunca"), e troca-lo
  // pelo padrao do provedor marcaria toda faixa boa como cortada.
  return {
    scope: unresolved ? "unresolved" : String(item?.playbackScope ?? provider.scope ?? provider.audioScope ?? "full"),
    seconds: unresolved ? 0 : Number(item?.previewSeconds || provider.seconds || provider.previewSeconds) || 0,
    label: String(item?.playbackSourceLabel ?? item?.sourceLabel ?? provider.label ?? playbackSourceId(item)),
    seekable: unresolved ? false : item?.seekable ?? provider.seekable ?? true,
    truncatedAt: unresolved ? 0 : Number(item?.truncatedAt ?? provider.truncatedAt) || 0,
    prioridade: Number(provider.prioridade) || 50
  };
}

export function isPreviewPlayback(item, providerScopes) {
  return playbackScopeFor(item, providerScopes).scope === "preview";
}

export function isPartialPlayback(item, providerScopes) {
  const contract = playbackScopeFor(item, providerScopes);
  return contract.scope === "partial" || contract.truncatedAt > 0;
}

/**
 * Detecta uma fonte que terminou cedo sem classificar previews e fontes
 * parciais conhecidas como falha. O limite de 90% tolera pequenas diferenças
 * de duração entre catálogos. Live e dados desconhecidos/invalidos nao
 * comprovam uma gravacao completa; a politica de fila pertence ao chamador.
 */
export function assessPlaybackCompletion(item, currentSeconds, expectedSeconds, providerScopes, threshold = 0.9) {
  const current = currentSeconds == null || (typeof currentSeconds === "string" && !currentSeconds.trim())
    ? NaN : Number(currentSeconds);
  const expected = Number(expectedSeconds) || 0;
  const validPosition = Number.isFinite(current) && current >= 0;
  const validDuration = Number.isFinite(expected) && expected > 0;
  if (isPreviewPlayback(item, providerScopes) || isPartialPlayback(item, providerScopes)) {
    return { status: "expected-limit", ratio: validPosition && validDuration ? current / expected : 0 };
  }
  if (item?.isLive || playbackScopeFor(item, providerScopes).scope === "live") {
    return { status: "live-ended", ratio: null };
  }
  if (!validPosition) return { status: "unknown-position", ratio: null };
  // EOF is not evidence of a complete recording when its duration is unknown.
  if (!validDuration) {
    return { status: "unknown-duration", ratio: null };
  }
  if (current + 2 < expected * threshold) {
    return { status: "unexpected-short", ratio: current / expected };
  }
  return { status: "complete", ratio: current / expected };
}
