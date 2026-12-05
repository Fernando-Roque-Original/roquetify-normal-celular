export const CATEGORY_LABELS = {
  all: "Tudo",
  tracks: "Músicas",
  artists: "Artistas",
  albums: "Álbuns",
  playlists: "Playlists",
  stations: "Rádios",
  podcasts: "Podcasts",
  episodes: "Episódios",
  audiobooks: "Audiolivros",
  profiles: "Perfis",
  // =========================================================================
  // 2026-10-29 — A SECCAO DA BUSCA EXPANDIDA
  // =========================================================================
  // *O operador escolheu a opcao **C**:* *os videos do YouTube numa seccao
  // PROPRIA, no fim — *e nao misturados com as faixas.*
  //
  // *A chave entra **por ultimo** de proposito:* *o `CATEGORY_ORDER` e'
  // `Object.keys` desta tabela (`L19`), logo a ordem das chaves **e'** a ordem
  // das seccoes na tela.*
  //
  // > ### ***«"Vídeos do YouTube" e' o que o botao acrescenta. *Uma seccao com
  // > ### nome proprio diz ao utilizador o que mudou.»***
  //
  // *E o `CATEGORY_ORDER` alimenta os chips da barra (`app.js` `renderCategories`),
  // *logo esta chave vira um chip quando houver resultados — *o que explica o
  // desenho do operador, com os filtros por baixo da busca.*
  videos: "Vídeos do YouTube"
};

export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS).filter((key) => key !== "all");

/**
 * A ORDEM DAS SECOES MUDA QUANDO A CONSULTA E UM ARTISTA
 *
 * DIAGNOSTICO, medido no Chrome. Buscar "bk" mostrava o cartao grande com
 * "Amanhecer" (uma gravacao) e a secao "Musicas" ANTES de "Artistas".
 *
 * A secao de artistas estava certa e ja existia — `BK'` era o primeiro dela.
 * O que estava errado era a ORDEM e o cartao grande. No Spotify, digitar o
 * nome de um artista abre com o artista.
 *
 * O sinal vem do servidor (`artistMatch`), que o calcula com a mesma funcao
 * que o ranqueador usa — `artistaDaConsulta` em `src/rank.mjs`. Nao ha uma
 * segunda implementacao aqui: seria a segunda fonte de verdade sobre a mesma
 * pergunta, livre para divergir em silencio.
 *
 * MEDIDO: "bk" -> `BK'` (427.011 seguidores). "adele hello" -> null, e nesse
 * caso a ordem padrao fica, porque ali o usuario pediu uma gravacao.
 */
export function ordemDasSecoes(artistMatch) {
  if (!artistMatch?.name) return CATEGORY_ORDER;
  // So a troca de artistas com faixas. As demais categorias nao tem relacao
  // com a pergunta "isto e um artista?", e reordenar todas seria inventar uma
  // preferencia que nenhuma medicao sustenta.
  const semArtistas = CATEGORY_ORDER.filter((tipo) => tipo !== "artists");
  return ["artists", ...semArtistas];
}

/**
 * Normaliza texto para comparacao: sem acento, sem caixa, sem pontuacao.
 *
 * APOSTROFO E REMOVIDO, NAO TROCADO POR ESPACO (corrigido 2026-10-20).
 * Mesma correcao aplicada em `rank.mjs`; as duas copias precisam concordar,
 * senao a deduplicacao (linha 210) e a chave de cache (linha 128) divergem do
 * ranking e o mesmo item entra duas vezes ou nunca casa.
 *
 *     "Fran's Cafe"  ->  "frans cafe"   (antes: "fran s cafe")
 *     "Frans Cafe"   ->  "frans cafe"   <- agora os dois batem
 *
 * Cobre apostrofo reto (U+0027), curvo (U+2019) e agudo usado como apostrofo
 * em digitacao portuguesa (U+00B4).
 */
export function normalizeText(value = "") {
  // `null` precisa virar string vazia, nao a palavra "null" (ver rank.mjs).
  if (value === null || value === undefined) return "";
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019\u00b4`]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function bigrams(value) {
  const normalized = ` ${normalizeText(value)} `;
  if (normalized.length < 2) return new Set([normalized]);
  return new Set(Array.from({ length: normalized.length - 1 }, (_, index) => normalized.slice(index, index + 2)));
}

export function similarityScore(left, right) {
  const a = bigrams(left);
  const b = bigrams(right);
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const pair of a) if (b.has(pair)) common += 1;
  return (2 * common) / (a.size + b.size);
}

export function scoreItem(query, item) {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return 0;
  const name = normalizeText(item.name);
  const creator = normalizeText(item.creator);
  const tags = normalizeText((item.tags ?? []).join(" "));
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  let score = 0;

  if (name === normalizedQuery) score += 240;
  else if (name.startsWith(normalizedQuery)) score += 150;
  else if (name.includes(normalizedQuery)) score += 105;
  if (creator === normalizedQuery) score += 120;
  else if (creator.startsWith(normalizedQuery)) score += 85;
  else if (creator.includes(normalizedQuery)) score += 55;
  if (tags.includes(normalizedQuery)) score += 42;

  for (const token of tokens) {
    if (name.split(" ").some((word) => word.startsWith(token))) score += 24;
    if (creator.split(" ").some((word) => word.startsWith(token))) score += 15;
    if (tags.split(" ").some((word) => word.startsWith(token))) score += 9;
  }
  if (normalizedQuery.length >= 3) {
    const nameSimilarity = similarityScore(normalizedQuery, name);
    const creatorSimilarity = similarityScore(normalizedQuery, creator);
    if (nameSimilarity >= 0.34) score += Math.round(nameSimilarity * 130);
    if (creatorSimilarity >= 0.34) score += Math.round(creatorSimilarity * 72);
  }
  return score;
}

export function searchCatalog(catalog, query, { category = "all", offset = 0, limit = 8 } = {}) {
  const ranked = catalog
    .map((item, sourceIndex) => ({ item, score: scoreItem(query, item), sourceIndex }))
    .filter(({ item, score }) => score > 0 && (category === "all" || item.type === category))
    .sort((a, b) => b.score - a.score || a.sourceIndex - b.sourceIndex)
    .map(({ item, score }) => ({ ...item, score }));
  const sections = Object.fromEntries(CATEGORY_ORDER.map((type) => {
    const items = ranked.filter((item) => item.type === type);
    return [type, { items: items.slice(0, 4), total: items.length }];
  }));
  return {
    query, category, total: ranked.length, topResult: ranked[0] ?? null,
    items: ranked.slice(offset, offset + limit), allItems: ranked,
    nextOffset: offset + limit < ranked.length ? offset + limit : null, sections
  };
}

export class SearchCache {
  constructor(ttlMs = 15 * 60 * 1000) { this.ttlMs = ttlMs; this.entries = new Map(); }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry || Date.now() - entry.createdAt > this.ttlMs) { this.entries.delete(key); return null; }
    return entry.value;
  }
  set(key, value) { this.entries.set(key, { value, createdAt: Date.now() }); return value; }
}

export class SearchService {
  constructor(catalog, { latencyMs = 60, cache = new SearchCache() } = {}) { this.catalog = catalog; this.latencyMs = latencyMs; this.cache = cache; }
  async search(query, options = {}, signal) {
    const key = JSON.stringify([normalizeText(query), options.category ?? "all", options.offset ?? 0, options.limit ?? 8]);
    const cached = this.cache.get(key);
    if (cached) return cached;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, this.latencyMs);
      signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Busca cancelada", "AbortError")); }, { once: true });
    });
    if (signal?.aborted) throw new DOMException("Busca cancelada", "AbortError");
    return this.cache.set(key, searchCatalog(this.catalog, query, options));
  }
}

export class RemoteMusicService {
  constructor({ cache = new SearchCache(5 * 60 * 1000), youtubeKey = () => "" } = {}) {
    this.cache = cache;
    this.youtubeKey = youtubeKey;
  }
  headers() {
    const key = String(this.youtubeKey() ?? "").trim();
    return { accept: "application/json", ...(key ? { "x-roquetify-youtube-key": key } : {}) };
  }
  clear() { this.cache.entries.clear(); }
  async search(query, { offset = 0, limit = 16, category = "all", expandida = false } = {}, signal) {
    signal?.throwIfAborted();
    // *`expandida` ENTRA na chave de cache* — *sem isso, ligar o botao devolvia
    // a resposta guardada da busca normal, e o botao parecia nao fazer nada.*
    const key = JSON.stringify([String(query).trim().toLocaleLowerCase('pt-BR'), category, offset, limit, Boolean(this.youtubeKey()), Boolean(expandida)]);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const params = new URLSearchParams({ q: query, category, offset: String(offset), limit: String(limit) });
    // *O server so' usa `expandida` quando ela vem a "1" — *o nome e' explicito
    // de proposito: um leitor tem de saber o que muda sem abrir o servidor.*
    if (expandida) params.set("expandida", "1");
    const response = await fetch(`/api/music-search?${params}`, { signal, headers: this.headers() });
    signal?.throwIfAborted();
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      signal?.throwIfAborted();
      throw new Error(payload.error || `Catálogo público indisponível (${response.status})`);
    }
    const result = await response.json();
    signal?.throwIfAborted();
    return this.cache.set(key, result);
  }
  async resolve(item, signal) {
    const params = new URLSearchParams({
      title: item.name,
      artist: item.creator,
      isrc: item.isrc ?? "",
      catalogSource: item.catalogSource ?? item.metadataSource ?? item.source ?? "",
      durationSeconds: String(item.catalogDurationSeconds ?? item.durationSeconds ?? 0)
    });
      if (item.manualRecording) {
        params.set('manualVideoId', item.videoId ?? '');
      }
    const response = await fetch(`/api/music-resolve?${params}`, { signal, headers: this.headers() });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Não foi possível resolver a faixa (${response.status})`);
    return payload.item;
  }
}

export function mergeSearchResults(localResult, remoteResult, { category = "all", offset = 0, limit = 8 } = {}) {
  const remoteItems = (remoteResult?.items ?? []).map((item, index) => ({ ...item, score: 10000 - offset - index }));
  const localItems = remoteResult ? [] : (localResult?.allItems ?? []);
  const seen = new Set();
  const merged = [...remoteItems, ...localItems].filter((item) => {
    // ----------------------------------------------------------------------
    // O `type` FAZ PARTE DA CHAVE — o mesmo defeito do servidor, no cliente
    // ----------------------------------------------------------------------
    //
    // Esta chave era `nome|artista`, sem o tipo. E o mesmo defeito que existia
    // em `deduplicarPorIdentidade` no `rank.mjs`, no mesmo par de itens:
    //
    //     [artists] "Envolver"  Anitta   (perfil)
    //     [tracks ] "Envolver"  Anitta   (faixa)
    //
    // Um perfil e uma faixa nao sao duas copias da mesma coisa: sao duas
    // NATUREZAS. Fundir as duas esconde uma delas — e a que sumia aqui era a
    // FAIXA, porque o filtro compara com o que ja entrou.
    //
    // Havia um agravante neste arquivo. O servidor JA manda a lista
    // deduplicada, entao em teoria esta segunda passada nao acharia nada para
    // fundir. So que `remoteItems` e `localItems` vem de fontes DIFERENTES —
    // o catalogo remoto e a biblioteca local do usuario. A mesma musica nos
    // dois lugares e exatamente o caso que esta funcao existe para resolver,
    // e ali a chave sem tipo fundia coisas que nao sao a mesma.
    const key = `${item.type ?? ""}|${normalizeText(item.name)}|${normalizeText(item.creator)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return category === "all" || item.type === category;
  });
  // ========================================================================
  // O CARTAO GRANDE — o defeito visivel que o usuario descreveu
  // ========================================================================
  //
  // Antes: `topResult: merged[0]`. Buscando "bk", isso dava "Amanhecer" — uma
  // gravacao — com o selo "Melhor correspondencia", porque no caminho remoto
  // `merged[0]` e simplesmente o primeiro item que o servidor mandou.
  //
  // Agora, quando a consulta nomeia um artista E esse artista esta na lista
  // que veio, o cartao grande e ELE. E a pergunta que o usuario fez.
  //
  // O `?? merged[0]` nao e decoracao: se o sinal apontar para um artista que
  // nao veio nesta pagina, mostrar o artista e impossivel, e cair para o
  // primeiro item e a unica saida honesta.
  const artistMatch = remoteResult?.artistMatch ?? null;
  const artistaNaLista = artistMatch?.name
    ? merged.find((item) => item.type === "artists" && normalizeText(item.name) === normalizeText(artistMatch.name))
    : null;

  // ========================================================================
  // OS HOMONIMOS QUE SE COLAM NO ARTISTA CERTO
  // ========================================================================
  //
  // A ordenacao por popularidade ja estava certa: `BK'` (427.015) vem antes de
  // `Bk` (65), `bk` (52) e `BK` (38). Isso e MELHOR que a Deezer crua, que
  // devolve `Bk` em primeiro e `BK'` em quinto. O problema nao e a ordem.
  //
  // O problema e o BLOCO. A secao mostra 4 artistas, e tres deles sao
  // homonimos de audiencia irrelevante: 65 e 52 e 38 contra 427.015 sao
  // 0,015%, 0,012% e 0,009%. No Spotify, buscar `bk` mostra o BK' e alguns
  // outros ARTISTAS DE VERDADE; nao mostra tres caixas-vazias de mesmo nome
  // ocupando 3 dos 4 lugares.
  //
  // O CRITERIO E RELATIVO, NAO ABSOLUTO. Um corte por numero fixo ("menos de
  // 1000 seguidores e lixo") estaria errado: um artista pequeno mas legitimo
  // seria apagado numa busca em que ele e o maior. O que qualifica o corte e a
  // DISTANCIA ate o lider — e so se aplica a quem tem o MESMO NOME do lider,
  // porque um artista diferente e menor tem todo o direito de aparecer.
  //
  // Piso de 1000 no lider: sem isso, `bk` com lider de 38 seguidores cortaria
  // todos os outros 38 e a secao viraria uma linha so. O filtro e para
  // separar um GIGANTE de um sussurro, nao para esvaziar a tela.
  const PISO_PARA_CORTAR = 1000;   // abaixo disso, o lider nao e grande o bastante
  const FUSAO_DE_HOMONIMO = 0.01;  // 1% do lider: abaixo disso e outro artista
  const artistaLider = artistMatch?.popularity ?? 0;
  const artistasVisiveis = (() => {
    const todos = merged.filter((item) => item.type === "artists");
    if (artistaLider < PISO_PARA_CORTAR || !artistaNaLista) return todos;
    const nomeDoLider = normalizeText(artistaNaLista.name);
    return todos.filter((item) => {
      if (normalizeText(item.name) !== nomeDoLider) return true;   // nome diferente: fica
      const forca = Number(item.popularity) || 0;
      return forca >= artistaLider * FUSAO_DE_HOMONIMO;
    });
  })();

  const sections = Object.fromEntries(CATEGORY_ORDER.map((type) => {
    const items = type === "artists" ? artistasVisiveis : merged.filter((item) => item.type === type);
    return [type, { items: items.slice(0, 4), total: items.length }];
  }));
  return {
    query: localResult.query, category,
    total: merged.length + (remoteResult?.nextOffset !== null && remoteResult?.nextOffset !== undefined ? 1 : 0),
    topResult: artistaNaLista ?? merged[0] ?? null,
    artistMatch,
    items: remoteResult ? merged : merged.slice(offset, offset + limit),
    allItems: merged,
    nextOffset: remoteResult ? (remoteResult.nextOffset ?? null) : localResult.nextOffset,
    sections, remoteAvailable: Boolean(remoteResult)
  };
}
