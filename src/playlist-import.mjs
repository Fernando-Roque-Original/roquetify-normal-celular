/** Portable playlist data only: importing never fetches a provider or executes code. */
import { validEntryId, withOccurrences } from './track-occurrences.mjs?v=70';
const string = (value) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

// Completeness describes evidence from an import, not the number of unique songs.
// Missing/unknown evidence must survive portable exports without becoming complete.
export function normalizeImportCompleteness(value, receivedCount) {
  const evidence = ['public-embed', 'spotify-snapshot', 'provider-pagination', 'file', 'legacy'].includes(value?.evidence) ? value.evidence : 'legacy';
  const sourceCount = Number.isSafeInteger(value?.sourceCount) && value.sourceCount >= 0 ? value.sourceCount : null;
  let status = 'unknown';
  const consistentCount = value?.receivedCount === receivedCount;
  const paginated = ['spotify-snapshot', 'provider-pagination'].includes(evidence);
  if (consistentCount && ['complete', 'partial'].includes(value?.status) && sourceCount !== null && paginated) {
    if (sourceCount > receivedCount) status = 'partial';
    else if (sourceCount === receivedCount && value.status === 'complete') status = 'complete';
  }
  return { status, receivedCount, sourceCount, evidence };
}
const header = (value) => string(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const COLUMN_NAMES = {
  name: ['name', 'title', 'track', 'trackname', 'tracktitle', 'nome', 'titulo', 'faixa', 'musica', 'videotitle', 'videoname', 'songtitle'],
  creator: ['creator', 'artist', 'artists', 'artistname', 'artistnames', 'artista', 'artistas', 'criador', 'channel', 'channeltitle', 'channelname'],
  durationSeconds: ['duration', 'durationseconds', 'durationsec', 'length', 'lengthseconds', 'duracao', 'tempo'],
  durationMs: ['durationms', 'durationmilliseconds', 'lengthms'],
  isrc: ['isrc'], source: ['source', 'provider', 'fonte', 'provedor'],
  id: ['id'], entryId: ['entryid', 'occurrenceid'], remoteId: ['remoteid', 'trackid', 'sourceid'],
  videoId: ['videoid', 'youtubeid', 'iddovideo'], spotifyUri: ['spotifyuri', 'trackuri'],
  externalUrl: ['url', 'trackurl', 'externalurl', 'link'],
  artworkUrl: ['artworkurl', 'coverurl'], catalogSource: ['catalogsource'],
  playlistTitle: ['playlisttitle', 'nomedaplaylist']
};
const COLUMN_MAP = new Map(Object.entries(COLUMN_NAMES).flatMap(([field, names]) => names.map((name) => [name, field])));

function duration(raw) {
  const value = string(raw.durationSeconds ?? raw.duration);
  if (value.includes(':')) {
    const parts = value.split(':');
    if (parts.length < 2 || parts.length > 3 || !parts.every((part) => /^\d+$/.test(part)) || parts.slice(1).some((part) => Number(part) >= 60)) return 0;
    return parts.reduce((total, part) => total * 60 + Number(part), 0);
  }
  const milliseconds = raw.durationMs ?? raw.duration_ms;
  const seconds = milliseconds !== undefined ? Number(milliseconds) / 1000 : Number(value);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

function csvDelimiter(text) {
  let quoted = false;
  let commas = 0;
  let semicolons = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted) {
      if (char === '\r' || char === '\n') break;
      if (char === ',') commas += 1;
      if (char === ';') semicolons += 1;
    }
  }
  return semicolons > commas ? ';' : ',';
}

function parseCsv(text) {
  const delimiter = csvDelimiter(text);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let closed = false;
  function finishCell() { row.push(cell); cell = ''; closed = false; }
  function finishRow() {
    finishCell();
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
  }
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') { quoted = false; closed = true; }
      else cell += char;
    } else if (char === delimiter) finishCell();
    else if (char === '\n' || char === '\r') {
      finishRow();
      if (char === '\r' && text[index + 1] === '\n') index += 1;
    } else if (closed) {
      if (!/[ \t]/.test(char)) throw new Error('CSV inválido: conteúdo após fechamento de aspas.');
    } else if (char === '"') {
      if (cell.length) throw new Error('CSV inválido: aspas dentro de coluna sem escape.');
      quoted = true;
    } else cell += char;
  }
  if (quoted) throw new Error('CSV inválido: aspas não fechadas.');
  if (cell || row.length || closed) finishRow();
  if (!rows.length) throw new Error('CSV vazio.');
  let takeoutPlaylistTitle = '';
  const firstHeaders = rows[0].map((name) => header(name));
  const firstColumns = firstHeaders.map((h) => COLUMN_MAP.get(h));
  const looksLikeTakeoutMeta = !firstColumns.includes('videoId')
    && (firstHeaders.includes('playlistid') || firstHeaders.includes('iddaplaylist') || firstHeaders.includes('visibility') || firstHeaders.includes('visibilidade'));
  if (looksLikeTakeoutMeta) {
    const maxScan = Math.min(rows.length, 10);
    let videoHeaderIdx = -1;
    for (let i = 1; i < maxScan; i += 1) {
      const mapped = rows[i].map((value) => COLUMN_MAP.get(header(value)));
      if (mapped.includes('videoId')) {
        videoHeaderIdx = i;
        break;
      }
    }
    if (videoHeaderIdx > 0) {
      const titleCol = firstHeaders.findIndex((h) => h === 'title' || h === 'titulo' || h === 'playlisttitle');
      if (titleCol >= 0 && videoHeaderIdx >= 2 && rows[1]?.[titleCol]) {
        takeoutPlaylistTitle = string(rows[1][titleCol]);
      }
      rows.splice(0, videoHeaderIdx);
    } else {
      throw new Error('CSV parece ser o índice de playlists do Google Takeout, e não as faixas de uma playlist. Abra o CSV específico da playlist.');
    }
  }
  const columns = rows.shift().map((name) => COLUMN_MAP.get(header(name)));
  const onlyVideoIdTakeout = !columns.includes('name') && columns.includes('videoId');
  if (!columns.includes('name') && !onlyVideoIdTakeout) throw new Error('CSV sem cabeçalho de título reconhecido.');
  const recognized = columns.filter(Boolean);
  if (new Set(recognized).size !== recognized.length) throw new Error('CSV com cabeçalhos duplicados para a mesma coluna.');
  let rowPlaylistTitle = '';
  const tracks = rows.map((values, index) => {
    if (values.length !== columns.length) throw new Error(`CSV linha ${index + 2}: número de colunas diferente do cabeçalho.`);
    const entry = Object.fromEntries(values.flatMap((value, column) => columns[column] ? [[columns[column], value]] : []));
    if (!rowPlaylistTitle && entry.playlistTitle) rowPlaylistTitle = string(entry.playlistTitle);
    delete entry.playlistTitle;
    if (onlyVideoIdTakeout) {
      const vid = string(entry.videoId);
      if (!/^[\w-]{11}$/.test(vid)) throw new Error(`CSV do Takeout linha ${index + 2}: ID de vídeo inválido.`);
      entry.name = `YouTube (${vid})`;
      if (!entry.source) entry.source = 'youtube-music';
    }
    return entry;
  });
  const detectedName = takeoutPlaylistTitle || rowPlaylistTitle;
  return detectedName ? { name: detectedName, tracks } : tracks;
}

function extractYouTubeVideoIdFromM3uUrl(raw) {
  let url;
  try { url = new URL(string(raw)); } catch { return ''; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname) && url.pathname === '/watch') {
    const v = url.searchParams.get('v') ?? '';
    return /^[\w-]{11}$/.test(v) ? v : '';
  }
  if (url.hostname === 'youtu.be') {
    const v = url.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
    return /^[\w-]{11}$/.test(v) ? v : '';
  }
  return '';
}

function splitM3uArtistTitle(rawLabel) {
  const label = string(rawLabel);
  if (!label) return { name: '', creator: '' };
  const match = label.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (match && match[1].trim() && match[2].trim()) {
    return { creator: match[1].trim(), name: match[2].trim() };
  }
  return { name: label, creator: '' };
}

function parseM3u(text) {
  const lines = String(text).split(/\r?\n/);
  let playlistName = '';
  let pending = null;
  const tracks = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#EXTM3U\b/i.test(line)) continue;
    if (/^#PLAYLIST:/i.test(line)) {
      const candidate = line.slice(line.indexOf(':') + 1).trim();
      if (candidate && !playlistName) playlistName = candidate;
      continue;
    }
    if (/^#EXTINF:/i.test(line)) {
      if (pending) tracks.push(pending);
      const rest = line.slice(line.indexOf(':') + 1);
      const comma = rest.indexOf(',');
      const durRaw = comma >= 0 ? rest.slice(0, comma).trim() : rest.trim();
      const labelRaw = comma >= 0 ? rest.slice(comma + 1).trim() : '';
      const durNum = Number.parseFloat(durRaw.split(/\s+/)[0]);
      const durationSeconds = Number.isFinite(durNum) && durNum > 0 ? durNum : 0;
      const { name, creator } = splitM3uArtistTitle(labelRaw);
      pending = name ? { name, creator, durationSeconds } : null;
      continue;
    }
    if (line.startsWith('#')) continue;
    const videoId = extractYouTubeVideoIdFromM3uUrl(line);
    const ytFields = videoId
      ? { videoId, source: 'youtube-music', externalUrl: `https://www.youtube.com/watch?v=${videoId}` }
      : {};
    if (pending) {
      tracks.push({ ...pending, ...ytFields });
      pending = null;
      continue;
    }
    if (videoId) {
      tracks.push({ name: `YouTube (${videoId})`, creator: '', ...ytFields });
      continue;
    }
    // Caminho local ou URI não-YouTube: extrai apenas o nome do arquivo sem vazar o caminho em disco.
    const cleanLeaf = line.replace(/^file:\/\/\/?/i, '').split(/[?#]/)[0].split(/[\\/]/).pop() ?? '';
    let decodedLeaf = cleanLeaf;
    try { decodedLeaf = decodeURIComponent(cleanLeaf); } catch { decodedLeaf = cleanLeaf; }
    const withoutExt = decodedLeaf.replace(/\.(?:mp3|flac|wav|ogg|opus|m4a|aac|wma|webm|alac)$/i, '').trim();
    const { name, creator } = splitM3uArtistTitle(withoutExt);
    if (name) tracks.push({ name, creator });
  }
  if (pending) tracks.push(pending);
  if (!tracks.length) throw new Error('Arquivo M3U vazio ou sem faixas reconhecidas.');
  return playlistName ? { name: playlistName, tracks } : { tracks };
}

function metadataId(name, artist, isrc = '') {
  let hash = 14695981039346656037n;
  const identity = [name, artist, isrc].map((value) => value.normalize('NFC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ')).join('\0');
  for (const byte of new TextEncoder().encode(identity)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return `imported:${hash.toString(16).padStart(16, '0')}`;
}

function publicMetadataUrl(value) {
  try {
    const url = new URL(string(value));
    if (url.protocol !== 'https:' || url.username || url.password || /(^|\.)googlevideo\.com$/.test(url.hostname)) return '';
    // Portable metadata cannot retain bearer/signature tokens in a query.
    const video = ['youtube.com', 'www.youtube.com'].includes(url.hostname) && url.pathname === '/watch' && /^[\w-]{11}$/.test(url.searchParams.get('v') ?? '') ? url.searchParams.get('v') : '';
    url.search = '';
    if (video) url.searchParams.set('v', video);
    url.hash = '';
    return url.href;
  } catch { return ''; }
}

function normalizeTrack(raw, index, warnings) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`Faixa ${index + 1}: estrutura inválida.`);
  const name = string(raw.name ?? raw.title);
  const artists = raw.creator ?? raw.artist ?? raw.artists;
  // =========================================================================
  // O `creator` E O PRIMEIRO ARTISTA — a lista completa vai em `artistNames`
  // =========================================================================
  // O MESMO defeito corrigido em `playlist-import-providers.mjs`, no caminho
  // do arquivo exportado. MEDIDO na playlist real do operador (100 faixas, 42
  // com mais de um artista):
  //
  //   "Travis Scott, Playboi Carti"  ->  NAO RESOLVE   4.259 ms
  //   "Travis Scott"                 ->  full             4 ms
  //
  //   A) com `join(', ')`           2/12 resolviam   (17%)
  //   B) so o primeiro artista     12/12 resolviam  (100%)
  //
  // **E `artistNames` e ARRAY, nao string.** O consumidor e o
  // `recording-candidates.mjs:77-80`, que exige:
  //
  //     Array.isArray(names) && names.length >= 2
  //     && names.every(name => typeof name === 'string' && ...)
  //
  // **Uma string com virgulas falharia nas DUAS condicoes** — nao e array, e
  // nao tem `length >= 2` no sentido que ele quer. O `youtube-music.mjs:597`
  // ja produz array; este caminho passa a produzir igual.
  const listaDeArtistas = Array.isArray(artists)
    ? artists.map((artist) => string(artist?.name ?? artist)).filter(Boolean)
    : [string(artists?.name ?? artists)].filter(Boolean);
  const creator = listaDeArtistas[0] ?? '';
  const artistNames = listaDeArtistas.length > 1 ? listaDeArtistas : [];
  if (!name) throw new Error(`Faixa ${index + 1}: título ausente.`);
  const candidateIsrc = string(raw.isrc).toUpperCase().replace(/[-\s]/g, '');
  const isrc = /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(candidateIsrc) ? candidateIsrc : '';
  if (candidateIsrc && !isrc) warnings.push(`Faixa ${index + 1}: ISRC inválido ignorado.`);
  const candidateSpotifyUri = string(raw.spotifyUri ?? raw.uri);
  const spotifyUri = /^spotify:track:[A-Za-z0-9]{22}$/.test(candidateSpotifyUri) ? candidateSpotifyUri : '';
  const declaredSource = string(raw.source).toLowerCase();
  const source = /^[a-z][a-z0-9-]*$/.test(declaredSource) ? declaredSource : spotifyUri ? 'spotify' : 'imported';
  const remoteId = string(raw.remoteId) || spotifyUri.split(':')[2] || '';
  const candidateVideoId = string(raw.videoId) || string(raw.streamUrl).match(/^ytmusic:([\w-]{11})$/)?.[1] || string(raw.id).match(/^youtube:([\w-]{11})$/)?.[1] || '';
  const videoId = /^[\w-]{11}$/.test(candidateVideoId) ? candidateVideoId : '';
  // ISRC é evidência auxiliar: títulos e marcadores continuam na identidade,
  // pois catálogos podem reaproveitar o código para gravações diferentes.
  const id = string(raw.id) || (videoId ? `youtube:${videoId}` : remoteId ? `${source}:${remoteId}` : metadataId(name, creator, isrc));
  const unavailable = raw.unavailable === true;
  if (!creator) warnings.push(`Faixa ${index + 1} sem artista: confirme a correspondência antes de tocar.`);
  return {
    id, remoteId, type: 'tracks', name, creator, isrc, videoId, spotifyUri,
    // A lista completa, como ARRAY — o formato que o `recording-candidates`
    // exige (`:79-80`). So aparece quando ha mais de um artista, para o
    // formato das faixas de um artista so nao mudar.
    ...(artistNames.length ? { artistNames } : {}),
    ...(validEntryId(raw.entryId) ? { entryId: raw.entryId } : {}),
    durationSeconds: duration(raw),
    source,
    catalogSource: string(raw.catalogSource) || source,
    sourceLabel: string(raw.sourceLabel) || 'Playlist importada · resolver ao tocar',
    artworkUrl: publicMetadataUrl(raw.artworkUrl),
    externalUrl: publicMetadataUrl(raw.externalUrl),
    licenseUrl: publicMetadataUrl(raw.licenseUrl),
    ...(unavailable ? { unavailable: true } : {}),
    ...(Number.isInteger(raw.position) && raw.position >= 0 ? { position: raw.position } : {}),
    playbackSource: videoId ? 'youtube-music' : '',
    // Restrictions describe this pinned recording, not an unresolved catalog preview.
    ...(videoId && ['partial', 'preview', 'live'].includes(raw.playbackScope) ? { playbackScope: raw.playbackScope } : {}),
    ...(videoId && Number.isFinite(raw.truncatedAt) && raw.truncatedAt > 0 ? { truncatedAt: raw.truncatedAt } : {}),
    ...(videoId && Number.isFinite(raw.previewSeconds) && raw.previewSeconds > 0 ? { previewSeconds: raw.previewSeconds } : {}),
    ...(videoId && (raw.isLive === true || raw.playbackScope === 'live') ? { isLive: true } : {}),
    // =======================================================================
    // `fullOnly` — a regra do ADR-003, e ela NAO depende do provedor
    // =======================================================================
    // ANTES: `...(source === 'spotify' || raw.fullOnly === true ? { fullOnly: true } : {})`
    //
    // **O defeito:** uma faixa do **Deezer** (ou de qualquer fonte que nao o
    // Spotify) importada por ARQUIVO ficava **SEM `fullOnly`** — e por isso
    // **podia tocar previa**. O Spotify estava protegido; os outros nao.
    //
    // **E o ADR-003 nao e uma regra do Spotify.** E a regra inegociavel do
    // projeto: *"toda faixa toca COMPLETA — nunca previa, nunca truncada"*.
    //
    // Achado pelo teste `test/playlist-tocavel.test.js`, que compara os DOIS
    // caminhos de importacao. **O teste olhava so um deles; por isso o defeito
    // sobreviveu.**
    //
    // Agora: **toda faixa tocavel de catalogo exige a gravacao completa.** A
    // unica excecao e a faixa que o usuario fixou a mao (`manualRecording`),
    // porque ai ele ESCOLHEU — e a escolha dele esta registrada em outro campo.
    ...(unavailable ? {} : { fullOnly: true }),
    streamUrl: unavailable ? '' : videoId ? `ytmusic:${videoId}` : `resolve:${isrc || id}`,
    playbackType: unavailable ? 'metadata' : videoId ? 'audio' : 'youtube-resolve'
  };
}

export function parsePlaylistImport(text, { filename = '', format, deduplicate = false } = {}) {
  const content = String(text).replace(/^\uFEFF/, '').trim();
  const explicit = string(format).toLowerCase();
  const detected = explicit || (/^[\[{]/.test(content)
    ? 'json'
    : (/\.(?:m3u8?)$/i.test(filename) || /^#(?:EXTM3U|EXTINF:)/i.test(content))
      ? 'm3u'
      : 'csv');
  const selected = detected === 'm3u8' ? 'm3u' : detected;
  if (!['json', 'csv', 'm3u'].includes(selected)) throw new Error('Formato de playlist não suportado. Use JSON, CSV ou M3U.');
  const payload = selected === 'm3u' ? parseM3u(content) : selected === 'csv' ? parseCsv(content) : JSON.parse(content);
  if (payload?.format !== undefined && payload.format !== 'roquetify-playlist') throw new Error('Formato de playlist JSON desconhecido.');
  if (payload?.version !== undefined && payload.version !== 1) throw new Error('Versão de playlist não suportada.');
  const tracks = Array.isArray(payload) ? payload : payload?.faixas ?? payload?.tracks;
  if (!Array.isArray(tracks)) throw new Error('O arquivo deve conter uma lista de faixas.');
  const warnings = [];
  const seen = new Set();
  const normalized = tracks.map((track, index) => normalizeTrack(track, index, warnings)).filter((track, index) => {
    if (deduplicate && seen.has(track.id)) {
      warnings.push(`Faixa ${index + 1} duplicada (${track.id}); preservada a primeira ocorrência.`);
      return false;
    }
    seen.add(track.id);
    return true;
  });
  const origin = parsePlaylistReference(typeof payload?.origin === 'string' ? payload.origin : payload?.origin?.url);
  return {
    name: string(payload?.nome ?? payload?.name) || filename.replace(/\.[^.]+$/, '') || 'Playlist importada',
    tracks: withOccurrences(normalized), warnings,
    importCompleteness: normalizeImportCompleteness(payload?.importCompleteness, normalized.length),
    ...(origin ? { origin } : {})
  };
}

export function parsePlaylistReference(input) {
  const value = string(input);
  const uri = value.match(/^spotify:playlist:([A-Za-z0-9]{22})$/);
  if (uri) return { provider: 'spotify', id: uri[1], url: `https://open.spotify.com/playlist/${uri[1]}` };
  const uriEntity = value.match(/^spotify:(album|artist):([A-Za-z0-9]{22})$/);
  if (uriEntity) {
    const [, kind, eid] = uriEntity;
    return { provider: 'spotify', id: `${kind}:${eid}`, url: `https://open.spotify.com/${kind}/${eid}` };
  }
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'open.spotify.com') {
    if (/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?collection\/tracks\/?$/i.test(url.pathname)) {
      return {
        provider: 'spotify',
        id: 'liked-tracks',
        url: 'https://open.spotify.com/collection/tracks',
        isLikedCollection: true,
      };
    }
    const id = url.pathname.match(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?playlist\/([A-Za-z0-9]{22})\/?$/i)?.[1];
    if (id) return { provider: 'spotify', id, url: `https://open.spotify.com/playlist/${id}` };
    const ent = url.pathname.match(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(album|artist)\/([A-Za-z0-9]{22})\/?$/i);
    if (ent) {
      const kind = ent[1].toLowerCase();
      return { provider: 'spotify', id: `${kind}:${ent[2]}`, url: `https://open.spotify.com/${kind}/${ent[2]}` };
    }
    return null;
  }
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
    const id = url.searchParams.get('list');
    if (!/^\/playlist\/?$/.test(url.pathname) || url.searchParams.getAll('list').length !== 1 || !/^[\w-]{2,128}$/.test(id ?? '')) return null;
    const host = url.hostname === 'music.youtube.com' ? 'music.youtube.com' : 'www.youtube.com';
    return { provider: 'youtube', id, url: `https://${host}/playlist?list=${id}` };
  }
  if (['deezer.com', 'www.deezer.com'].includes(url.hostname)) {
    const id = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?playlist\/([1-9][0-9]*)\/?$/i)?.[1];
    return id ? { provider: 'deezer', id, url: `https://www.deezer.com/playlist/${id}` } : null;
  }
  // -------------------------------------------------------------------------
  // SOUNDCLOUD — /sets/ e o caminho de playlist (adicionado 2026-10-20)
  // -------------------------------------------------------------------------
  // O app JA tocava faixas de SoundCloud (src/soundcloud.mjs, streamUrl
  // `soundcloud:ID`), mas NAO importava playlist. Quem colava um link de set
  // recebia "Use um link de playlist do YouTube, Spotify ou Deezer" — e
  // concluia, com razao, que faltava poder adicionar playlist.
  //
  // O formato de set e `soundcloud.com/<usuario>/sets/<slug>`. O slug e
  // texto livre do usuario (aceita hifen, underscore e ponto), entao a regex
  // e permissiva no slug e ESTRITA no resto: exige `https`, exige o segmento
  // `sets`, e recusa qualquer caminho extra.
  if (['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(url.hostname)) {
    const m = url.pathname.match(/^\/([A-Za-z0-9_-]+)\/sets\/([A-Za-z0-9_.-]+)\/?$/);
    if (!m) return null;
    // Guarda contra travessia: `..` e `.` passariam pela regex de caractere
    // permitidos mas nao sao nomes de set. Achado pelo teste de cadeia.
    if (/^\.{1,2}$/.test(m[1]) || /^\.{1,2}$/.test(m[2])) return null;
    return { provider: 'soundcloud', id: `${m[1]}/sets/${m[2]}`, url: `https://soundcloud.com/${m[1]}/sets/${m[2]}` };
  }
  // -------------------------------------------------------------------------
  // BANDCAMP — /album/<slug> e o caminho de playlist (adicionado 2026-10-20)
  // -------------------------------------------------------------------------
  // Nem toda URL de Bandcamp e importavel: `/track/<slug>` e UMA FAIXA, e
  // `/album/<slug>` e um conjunto. Aceitamos so o album — importar uma faixa
  // como "playlist de uma musica" seria enganar o usuario.
  //
  // O subdominio e do artista (`<artista>.bandcamp.com`), por isso a regex do
  // hostname e de SUFIXO e nao uma lista fixa.
  if (/^(?:[a-z0-9-]+\.)?bandcamp\.com$/i.test(url.hostname)) {
    const m = url.pathname.match(/^\/album\/([A-Za-z0-9_.-]+)\/?$/);
    if (!m) return null;
    // Mesma guarda do SoundCloud: `..` nao e slug de album, e o adaptador
    // monta a URL de consulta a partir dele.
    if (/^\.{1,2}$/.test(m[1])) return null;
    return { provider: 'bandcamp', id: m[1], url: `https://${url.hostname}/album/${m[1]}` };
  }
  return null;
}
export function parseImportReference(input) {
  const collectionRef = parsePlaylistReference(input);
  if (collectionRef) return collectionRef;
  const value = string(input);
  const trackUri = value.match(/^spotify:track:([A-Za-z0-9]{22})$/);
  if (trackUri) return { provider: 'spotify', id: `track:${trackUri[1]}`, url: `https://open.spotify.com/track/${trackUri[1]}` };
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'open.spotify.com') {
    const tid = url.pathname.match(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?track\/([A-Za-z0-9]{22})\/?$/i)?.[1];
    if (tid) return { provider: 'spotify', id: `track:${tid}`, url: `https://open.spotify.com/track/${tid}` };
  }
  return null;
}
export function exportPlaylistData(playlist) {
  const tracks = playlist?.faixas ?? playlist?.tracks;
  if (!Array.isArray(tracks)) throw new Error('A playlist deve conter uma lista de faixas.');
  const normalized = parsePlaylistImport(JSON.stringify({ name: playlist.nome ?? playlist.name, tracks, origin: playlist.origin, importCompleteness: playlist.importCompleteness }));
  const portable = normalized.tracks.map(({ streamUrl, playbackType, playbackSource, ...metadata }) => metadata);
  return JSON.stringify({
    format: 'roquetify-playlist', version: 1, name: normalized.name,
    tracks: portable, importCompleteness: normalized.importCompleteness, ...(normalized.origin ? { origin: normalized.origin } : {})
  }, null, 2);
}
