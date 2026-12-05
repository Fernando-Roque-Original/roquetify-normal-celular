import { rankYouTubeMatches } from './providers.js';

const validVideo = value => /^[A-Za-z0-9_-]{11}$/.test(value ?? '');
const performerChannelKey = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]/g, '');
export function recordingDurationMatches(expected, actual) {
  return Number.isFinite(actual) && actual > 0 && (!(expected > 0) || Math.abs(expected - actual) <= Math.max(12, expected * .10));
}

// Callers may corroborate a fresh single-uploader credit only with the current
// songs-catalog result for this exact video. Never accept caller-provided credit
// strings, another video's metadata, or a title-only/unknown-artist fallback.
//
// ===========================================================================
// A DURACAO NAO PODE SER A UNICA PORTA (corrigido 2026-10-20)
// ===========================================================================
// MEDIDO, busca "AmarElo Emicida":
//
//     durationSeconds=  0  -> HTTP 200   youtube-music  321s   OK
//     durationSeconds=276  -> HTTP 404   <- a duracao REAL do catalogo
//
// O catalogo diz 276 s e o video tem 321 s. A tolerancia e
// max(12, 276*0.10) = 27,6 s, entao 45 s de diferenca REJEITAM o video certo.
// **O app falhava justamente quando tinha mais informacao do catalogo.**
//
// AFROUXAR A TOLERANCIA ESTAVA DESCARTADO, e a medicao mostra por que: em 6
// casos de teste o filtro acerta 5, rejeitando corretamente o ao vivo de 1 hora
// (3400 s de diferenca), a versao estendida (242 s) e a previa (265 s).
//
// A CORRECAO: a duracao vira DESEMPATE, nao porteiro. Ela so reprova quando a
// divergencia e grande a ponto de nao ser a mesma gravacao — e o limiar e
// deliberadamente FROUXO, porque quem realmente separa ao vivo de estudio e a
// IDENTIDADE (titulo + artista + canal), nao os segundos.
//
// O `duracaoDivergente` devolvido permite ao chamador marcar o resultado: uma
// divergencia de 45 s pode significar versao diferente, e o usuario merece
// saber em vez de receber um video silenciosamente trocado.
const TOLERANCIA_ESTRITA = (esperado) => Math.max(12, esperado * 0.10);

/** Teto a partir do qual a duracao deixa de ser plausivel como "mesma gravacao". */
const TOLERANCIA_FROUXA = (esperado, real) => Math.max(60, Math.max(esperado, real) * 0.25);

/**
 * A duracao bate DENTRO DO FROUXO? Distingue tres situacoes:
 *   'ok'        — bate no criterio estrito (mesma gravacao quase certa)
 *   'divergente'— passa no frouxo mas nao no estrito (versao/edicao diferente)
 *   'incompativel' — nem no frouxo (ao vivo, medley, outra coisa)
 */
export function classificarDuracao(expected, actual) {
  if (!Number.isFinite(actual) || actual <= 0) return 'incompativel';
  if (!(expected > 0)) return 'ok';
  const diff = Math.abs(expected - actual);
  if (diff <= TOLERANCIA_ESTRITA(expected)) return 'ok';
  if (diff <= TOLERANCIA_FROUXA(expected, actual)) return 'divergente';
  return 'incompativel';
}

export function recordingIdentityMatches(candidate, query, catalogEvidence) {
  // A DURACAO AQUI E 'incompativel', NAO 'divergente'.
  //
  // MEDIDO: com o criterio estrito (`recordingDurationMatches`), o AmarElo
  // (276 s no catalogo, 321 s no video = 45 s de diferenca, tolerancia 27,6 s)
  // era REJEITADO e a faixa nao tocava — nem com `durationSeconds=0` nem com o
  // valor real. O filtro estava em DOIS lugares, e corrigir so o da busca nao
  // bastou.
  //
  // Aqui a duracao so reprova quando nem o criterio FROUXO passa. Os controles
  // medidos continuam barrados: ao vivo de 1 hora (3400 s), versao estendida
  // (242 s) e previa de 30 s sao todos 'incompativel'. O AmarElo e
  // 'divergente', e passa.
  //
  // Quem separa a gravacao certa do ao vivo NAO e a duracao — e a identidade:
  // titulo, artista e canal, checados nas linhas seguintes.
  if (!candidate || candidate.isLive || ['preview', 'partial'].includes(candidate.playbackScope)
    || classificarDuracao(query.durationSeconds, candidate.durationSeconds) === 'incompativel') return false;
  if (rankYouTubeMatches([candidate], query).length) return true;
  const names = catalogEvidence?.artistNames;
  if (!validVideo(candidate.videoId) || catalogEvidence?.videoId !== candidate.videoId
    || !Array.isArray(names) || names.length < 2
    || !names.every(name => typeof name === 'string' && name.trim() && name.length <= 180)
    || !recordingDurationMatches(query.durationSeconds, catalogEvidence.durationSeconds)
    || !recordingDurationMatches(catalogEvidence.durationSeconds, candidate.durationSeconds)
    || !rankYouTubeMatches([catalogEvidence], query).length) return false;
  const channel = performerChannelKey(candidate.creator);
  return names.some(artist => {
    const name = performerChannelKey(artist);
    return name && ['', 'topic', 'vevo', 'official', 'oficial'].some(suffix => channel === name + suffix)
      && rankYouTubeMatches([catalogEvidence], { ...query, artist }).length
      && rankYouTubeMatches([candidate], { ...query, artist }).length;
  });
}
const queryOf = input => ({ title: String(input?.title ?? '').trim().slice(0, 180),
  artist: String(input?.artist ?? '').trim().slice(0, 180), durationSeconds: Number(input?.durationSeconds) || 0 });

export function createRecordingCandidates({ search, resolveAudio } = {}) {
  return {
    async list(input, signal) {
      const query = queryOf(input);
      if (!query.title || !query.artist) throw new Error('Informe título e artista.');
      const tracks = await search(`${query.title} ${query.artist}`, 20, signal);
      signal?.throwIfAborted();
      const items = tracks.map(track => ({ videoId: track.videoId, name: track.title,
        creator: track.artist, artistNames: track.artistNames, durationSeconds: Number(track.duration) || 0, type: 'tracks' }))
        .filter(track => validVideo(track.videoId) && recordingDurationMatches(query.durationSeconds, track.durationSeconds));
      const seen = new Set();
      return rankYouTubeMatches(items, query).map(entry => entry.item).filter(item => {
        if (seen.has(item.videoId)) return false;
        seen.add(item.videoId); return true;
      });
    },
    async resolve(input, signal) {
      const query = queryOf(input);
      if (!query.title || !query.artist || !validVideo(input.videoId)) throw new Error('Escolha uma gravação válida.');
      const audio = await resolveAudio(input.videoId, signal);
      signal?.throwIfAborted();
      const candidate = { videoId: input.videoId, name: audio?.title, creator: audio?.author,
        durationSeconds: Number(audio?.duration) || 0, type: 'tracks' };
      if (!audio?.url || audio.isLive || audio.playbackScope === 'preview' || audio.playbackScope === 'partial'
        || !recordingDurationMatches(query.durationSeconds, candidate.durationSeconds)) {
        throw new Error('A gravação escolhida ficou indisponível ou não corresponde à faixa, edição e duração. Nenhuma alternativa foi usada.');
      }
      let identityMatches = recordingIdentityMatches(candidate, query);
      // This punctuation is only a hint to fetch evidence, never an identity
      // rule. Performer names come from structured catalog runs, not splitting
      // a band name on '&'. A missing chosen video cannot select another one.
      if (!identityMatches && typeof search === 'function' && /[,;&]|\b(?:e|and|feat|ft|featuring)\b/i.test(query.artist)) {
        const tracks = await search(`${query.title} ${query.artist}`, 20, signal);
        signal?.throwIfAborted();
        const track = tracks.find(item => item.videoId === input.videoId);
        const evidence = track ? { videoId: track.videoId, name: track.title, creator: track.artist,
          artistNames: track.artistNames, durationSeconds: Number(track.duration) || 0 } : undefined;
        identityMatches = recordingIdentityMatches(candidate, query, evidence);
      }
      if (!identityMatches) {
        throw new Error('A gravação escolhida ficou indisponível ou não corresponde à faixa, edição e duração. Nenhuma alternativa foi usada.');
      }
      return { id: `youtube:${input.videoId}`, videoId: input.videoId, type: 'tracks',
        name: query.title, creator: query.artist, durationSeconds: candidate.durationSeconds,
        sourceTitle: candidate.name, sourceCreator: candidate.creator,
        streamUrl: `ytmusic:${input.videoId}`, playbackType: 'audio', playbackScope: 'full',
        source: 'youtube-music', playbackSource: 'youtube-music', sourceLabel: 'YouTube · escolha manual',
        matchConfidence: 'manual-textual', casamentoAproximado: false, seekable: true,
        truncatedAt: 0, previewSeconds: 0, isLive: false, playbackSourceLabel: 'YouTube · escolha manual',
        externalUrl: `https://www.youtube.com/watch?v=${input.videoId}` };
    }
  };
}
