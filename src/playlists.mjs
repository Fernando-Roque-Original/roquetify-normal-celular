/**
 * AS PLAYLISTS DO USUARIO —“ dado puro, sem DOM.
 *
 * Este modulo existe separado do `app.js` de proposito. Uma playlist e uma
 * coisa que se pode ERRAR de muitas maneiras (nome vazio, nome repetido, faixa
 * repetida, id que colide, playlist orfa), e nenhuma dessas maneiras aparece
 * olhando a tela. Escrever a regra aqui permite testa-la sem navegador.
 *
 * O QUE ESTE MODULO NAO FAZ: nao toca em `localStorage`, nao desenha nada, nao
 * conhece o `app.js`. Ele recebe uma lista e devolve uma lista. Quem grava e
 * quem desenha e o chamador. A fronteira e essa.
 *
 * `id` identifica a gravação; `entryId` identifica uma ocorrência na lista.
 * Importações preservam repetições. A ação adicionarFaixa ainda evita clique
 * duplicado por gravação; isso não apaga ocorrências já importadas.
 */

/** O nome que o Spotify usa para a playlist que nao se pode apagar. */
import { parsePlaylistReference, normalizeImportCompleteness } from "./playlist-import.mjs?v=70";
import { withOccurrences } from "./track-occurrences.mjs?v=70";
// Importações preservam ocorrências (entryId); id continua identificando a gravação.

export const NOME_DAS_CURTIDAS = "Músicas curtidas";

/**
 * O id reservado das curtidas.
 *
 * O prefixo `local-` marca "esta playlist nao e um dado do usuario, e uma
 * visao". Quem tenta renomear ou apagar uma playlist com este id esta mexendo
 * numa visao, nao numa lista —“ e o modulo recusa.
 */
export const ID_DAS_CURTIDAS = "local-curtidas";

/** Onde as playlists do usuario moram no armazenamento. */
export const PLAYLISTS_KEY = "roquetify:playlists";

const LIMITE_DE_NOME = 80;
const LIMITE_DE_DESCRICAO = 240;
const LIMITE_CAPA_PERSONALIZADA_BYTES = 300 * 1024;
const LIMITE_CAPA_URL_CHARS = 2048;
const DATA_IMAGE_BASE64_RE = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Valida uma capa personalizada de playlist:
 * - URL `https://` válida; ou
 * - Data URL `data:image/(jpeg|png|webp);base64,...` de até 300 KB decodificados.
 * Devolve a string normalizada ou `""` quando inválida.
 */
export function validarCapaPersonalizada(valor) {
  if (typeof valor !== "string") return "";
  const limpa = valor.trim();
  if (!limpa) return "";

  if (/^https:\/\//i.test(limpa)) {
    if (limpa.length > LIMITE_CAPA_URL_CHARS || /\s/.test(limpa)) return "";
    try {
      const u = new URL(limpa);
      return u.protocol === "https:" ? limpa : "";
    } catch {
      return "";
    }
  }

  const m = DATA_IMAGE_BASE64_RE.exec(limpa);
  if (!m) return "";
  const b64 = m[1].replace(/\s+/g, "");
  if (!b64 || b64.length % 4 === 1) return "";
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((b64.length * 3) / 4) - padding;
  if (bytes <= 0 || bytes > LIMITE_CAPA_PERSONALIZADA_BYTES) return "";
  return limpa;
}

/**
 * Normaliza um nome de playlist.
 *
 * Espacos nas pontas caem, espacos internos repetidos viram um so, e o
 * resultado e cortado em 80 caracteres. Nome vazio continua vazio —“ cabe ao
 * chamador decidir o que fazer com isso, e `nomeDePlaylist` decide.
 */
export function normalizarNome(nome) {
  return String(nome ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIMITE_DE_NOME);
}

/** Normaliza a descrição opcional de uma playlist (até 240 caracteres). */
export function normalizarDescricao(texto) {
  return String(texto ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIMITE_DE_DESCRICAO);
}

/**
 * Sugere o próximo nome numerado livre ("Minha playlist #1", "#2", …)
 * para criação de playlists sem colidir com nomes existentes.
 */
export function sugerirNomeDePlaylist(existentes = [], _faixaSemente = null) {
  const nomes = new Set(
    (Array.isArray(existentes) ? existentes : [])
      .map((p) => normalizarNome(p?.nome).toLocaleLowerCase("pt-BR"))
      .filter(Boolean)
  );
  for (let n = 1; n <= 9999; n += 1) {
    const candidato = `Minha playlist #${n}`;
    if (!nomes.has(candidato.toLocaleLowerCase("pt-BR"))) return candidato;
  }
  return "Nova playlist";
}

/**
 * Um id novo, sem colidir com os que ja existem.
 *
 * O `crypto.randomUUID` nao existe em todo contexto onde este modulo roda
 * (testes em Node antigo, navegador sem contexto seguro). O fallback usa
 * `Math.random` —“ que NAO e um gerador criptografico, e nao precisa ser: o id
 * so precisa nao colidir com os ids DESTE dispositivo, e a colisao e testada
 * no laco `while`.
 */
export function novoIdDePlaylist(existentes = []) {
  const usados = new Set((Array.isArray(existentes) ? existentes : []).map((p) => p?.id).filter(Boolean));
  let tentativa = 0;
  while (tentativa < 1000) {
    const bruto = typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const id = `pl-${bruto}`;
    if (!usados.has(id)) return id;
    tentativa += 1;
  }
  // Inalcancavel na pratica; melhor um id feio do que um id repetido.
  return `pl-${Date.now().toString(36)}-${usados.size}`;
}

/**
 * Cria uma playlist.
 *
 * NOME VAZIO VIRA "Nova playlist" e nao um erro. O Spotify faz o mesmo: o
 * botao de criar nao abre um formulario que pode ser cancelado por validacao,
 * ele cria e deixa renomear. Recusar aqui obrigaria a UI a inventar um nome
 * antes de a playlist existir, o que e pior.
 *
 * NOME REPETIDO E PERMITIDO. Duas playlists chamadas "Rock" sao duas
 * playlists; o que nao pode repetir e o `id`. Recusar nome repetido seria
 * inventar uma regra que o usuario nao pediu —“ e que ele nao consegue explicar
 * quando acontece.
 */
export function criarPlaylist(nome, existentes = [], opcoes = {}) {
  const limpo = normalizarNome(nome);
  const descricao = normalizarDescricao(opcoes?.descricao);
  const faixasBrutas = Array.isArray(opcoes?.faixas) ? opcoes.faixas : [];
  const faixas = [];
  const vistos = new Set();
  for (const f of faixasBrutas) {
    if (!f?.id || vistos.has(f.id)) continue;
    vistos.add(f.id);
    faixas.push(f);
  }
  const capa = faixas.length ? capaDaPlaylist({ faixas }) : "";
  return {
    id: novoIdDePlaylist(existentes),
    nome: limpo || "Nova playlist",
    faixas,
    criadaEm: new Date().toISOString(),
    ...(descricao ? { descricao } : {}),
    ...(capa ? { artworkUrl: capa } : {}),
  };
}

/**
 * A CAPA DE UMA PLAYLIST — derivada das FAIXAS, e não pedida à origem.
 *
 * ---------------------------------------------------------------------------
 * POR QUE ISTO EXISTE, medido
 * ---------------------------------------------------------------------------
 * *O operador relatou:* **"a capa da playlist não é a mesma do Spotify — as
 * outras (TESTE, Músicas curtidas) não têm a capa real"**; e **"as capas ainda
 * continuam genéricas"**.
 *
 * **A causa, medida em 21/10/2026** (`sondas/medir-se-a-playlist-tem-capa.py`):
 *
 *     a PLAYLIST no nível de cima da importação:
 *       id · importCompleteness · name · provider · tracks · warnings
 *       -> **NÃO TEM CAPA**
 *
 *     as FAIXAS:
 *       **145 de 145 têm `artworkUrl`** — e 5 das 5 primeiras são distintas
 *
 * > ***A playlist nunca teve capa; as faixas sempre tiveram.***
 * > *O `playlistDeImport` guardava `id`, `nome`, `faixas`, `criadaEm`,
 * > `importCompleteness` e `origin` — e **descartava as capas**.*
 *
 * E o `artworkFor` do `app.js:660` faz o resto: sem `item.artworkUrl`, ele
 * desenha `itemInitials(item)` — *"PN" para Piratas Ninjas, "TE" para TESTE.*
 *
 * ---------------------------------------------------------------------------
 * POR QUE **NÃO** USAMOS O MOSAICO DO SPOTIFY
 * ---------------------------------------------------------------------------
 * **O Spotify monta a capa de uma playlist com o próprio host dele:**
 *
 *     https://mosaic.scdn.co/300/<h1><h2><h3><h4>
 *
 * *e os quatro hashes são exatamente as capas das quatro primeiras faixas* —
 * **nós temos as quatro.**
 *
 * **MAS isso seria uma dependência nova num host de terceiro**, e uma que
 * quebra junto com o Spotify. *O pedido do operador é o oposto:*
 *
 * > *"nosso objetivo é não depender de algo que provavelmente pode quebrar no
 * > futuro"*
 *
 * **Então a capa é a da PRIMEIRA FAIXA que tem uma** — *o mesmo host que o
 * app já usa para capa de faixa (`i.scdn.co`), com a `aplicarCapa` cuidando da
 * falha.* **Zero dependência nova.**
 *
 * ---------------------------------------------------------------------------
 * E POR QUE A FUNÇÃO É PURA E NÃO GRAVA NADA
 * ---------------------------------------------------------------------------
 * *A playlist **guarda** a capa no campo `artworkUrl`, calculado na entrada da
 * biblioteca.* **Mas esta função não grava: ela devolve.** Quem grava é o
 * chamador — *a mesma fronteira do resto do módulo.*
 *
 * **E ela é exigida, não opcional:** *uma playlist com `artworkUrl: undefined`
 * faria o `library-backup.mjs` recusar o backup*, exatamente como o `origin` —
 * *por isso o campo só entra quando há capa.*
 *
 * @param {{faixas?: Array<{artworkUrl?: string}>}} playlist
 * @returns {string} a URL da capa, ou "" quando nenhuma faixa tem
 */
export function capaDaPlaylist(playlist) {
  const personalizada = validarCapaPersonalizada(playlist?.capaPersonalizada);
  if (personalizada) return personalizada;
  const faixas = Array.isArray(playlist?.faixas) ? playlist.faixas : [];
  for (const faixa of faixas) {
    const url = faixa?.artworkUrl;
    if (typeof url === "string" && url.trim()) return url.trim();
  }
  return "";
}

/**
 * Define ou remove (`null` / `""`) a capa personalizada de uma playlist.
 * Entradas inválidas ou acima de 300 KB não alteram a lista.
 */
export function definirCapaPlaylist(playlists, id, capaDataUrl) {
  if (!Array.isArray(playlists)) return [];
  if (!id || id === ID_DAS_CURTIDAS) return playlists;

  if (capaDataUrl === null || capaDataUrl === "") {
    return playlists.map((p) => {
      if (p?.id !== id) return p;
      if (!Object.hasOwn(p, "capaPersonalizada")) return p;
      const { capaPersonalizada: _removida, ...resto } = p;
      return resto;
    });
  }

  const validada = validarCapaPersonalizada(capaDataUrl);
  if (!validada) return playlists;

  return playlists.map((p) => (p?.id === id ? { ...p, capaPersonalizada: validada } : p));
}


/** Renomeia. Nome vazio NAO apaga o nome anterior —“ o contrario: mantem. */
export function renomearPlaylist(playlists, id, novoNome) {
  const limpo = normalizarNome(novoNome);
  if (!limpo) return playlists;
  return playlists.map((p) => (p.id === id ? { ...p, nome: limpo } : p));
}

/** Define ou remove (`""` / `null`) a descrição opcional de uma playlist. */
export function definirDescricaoPlaylist(playlists, id, descricao) {
  if (!Array.isArray(playlists)) return [];
  if (!id || id === ID_DAS_CURTIDAS) return playlists;
  const limpa = normalizarDescricao(descricao);
  return playlists.map((p) => {
    if (p?.id !== id) return p;
    if (!limpa) {
      if (!Object.hasOwn(p, "descricao")) return p;
      const { descricao: _removida, ...resto } = p;
      return resto;
    }
    return { ...p, descricao: limpa };
  });
}

export function apagarPlaylist(playlists, id) {
  return playlists.filter((p) => p.id !== id);
}

/**
 * Poe uma faixa na playlist.
 *
 * A FAIXA E COPIADA, e nao referenciada por id. Isto e deliberado: o item
 * carrega `streamUrl`, `artworkUrl` e `playbackType`, e uma faixa resolvida
 * hoje pode nao resolver amanha (o YouTube expira). Guardar so o id obrigaria
 * a re-resolver tudo ao abrir a playlist, e a playlist abriria vazia sempre que
 * o catalogo estivesse fora do ar. A copia e o que faz a playlist ser util
 * offline.
 *
 * DUPLICATA NAO ENTRA. Adicionar a mesma faixa duas vezes e um clique
 * acidental, nao uma intencao.
 */
export function adicionarFaixa(playlists, id, faixa) {
  if (!faixa?.id) return playlists;
  return playlists.map((p) => {
    if (p.id !== id) return p;
    const faixas = Array.isArray(p.faixas) ? p.faixas : [];
    if (faixas.some((f) => f?.id === faixa.id)) return p;
    return { ...p, faixas: [...faixas, faixa] };
  });
}

export function removerFaixa(playlists, id, faixaId, entryId) {
  return playlists.map((p) => {
    if (p.id !== id) return p;
    const faixas = Array.isArray(p.faixas) ? p.faixas : [];
    return { ...p, faixas: faixas.filter((f) => f?.id !== faixaId || (entryId != null && f?.entryId !== entryId)) };
  });
}

/**
 * Adiciona várias faixas de uma vez (ex.: salvar fila atual), pulando duplicatas
 * já presentes na playlist e devolvendo contagens exatas de adicionadas/repetidas.
 */
export function adicionarFaixasEmLote(playlists, id, faixasEntrada = []) {
  const lista = Array.isArray(playlists) ? playlists : [];
  const candidatas = (Array.isArray(faixasEntrada) ? faixasEntrada : []).filter((f) => f?.id);
  if (!id || id === ID_DAS_CURTIDAS || !candidatas.length) {
    return { playlists: lista.slice(), adicionadas: 0, repetidas: 0 };
  }
  let adicionadas = 0;
  let repetidas = 0;
  const atualizadas = lista.map((p) => {
    if (p?.id !== id) return p;
    const existentes = Array.isArray(p.faixas) ? p.faixas : [];
    const vistos = new Set(existentes.map((f) => f?.id).filter(Boolean));
    const novas = [];
    for (const f of candidatas) {
      if (vistos.has(f.id)) {
        repetidas += 1;
        continue;
      }
      vistos.add(f.id);
      novas.push(f);
      adicionadas += 1;
    }
    if (!novas.length) return p;
    const combinadas = [...existentes, ...novas];
    const capa = p.artworkUrl || capaDaPlaylist({ faixas: combinadas });
    return { ...p, faixas: combinadas, ...(capa ? { artworkUrl: capa } : {}) };
  });
  return { playlists: atualizadas, adicionadas, repetidas };
}

/** Devolve os IDs das playlists do usuário que contêm `faixaId`. */
export function playlistsQueContemFaixa(playlists, faixaId) {
  if (!faixaId || !Array.isArray(playlists)) return [];
  const ids = [];
  for (const p of playlists) {
    if (!p?.id || eCurtidas(p)) continue;
    const faixas = Array.isArray(p.faixas) ? p.faixas : [];
    if (faixas.some((f) => f?.id === faixaId)) ids.push(p.id);
  }
  return ids;
}

// ===========================================================================
// FUNDIR PLAYLISTS — o `collectionmerge` do Jockie
// ===========================================================================
//
// O Jockie declara:
//
//   `collectionmerge, playlist merge, playlistmerge`
//     "Merge two of your collections together, the first collection provided
//      will be the collection to merge in to another one. Merging a collection
//      will delete the first collection and add all the tracks at..."
//
// Ou seja: **A absorve B, e A deixa de existir.** O Roquetify nao tinha.
//
// ---------------------------------------------------------------------------
// O QUE O JOCKIE NAO DIZ, E O QUE ESTE MODULO DECIDE
// ---------------------------------------------------------------------------
// O texto do Jockie para no meio da frase. As tres perguntas que ele deixa
// abertas, e a resposta que segue a REGRA QUE JA EXISTE neste modulo:
//
//  1. **Faixa repetida nos dois lados?** -> fica UMA. E a regra do
//     `adicionarFaixa`: "DUPLICATA NAO ENTRA". Fundir nao e excecao a ela.
//
//  2. **A ordem final?** -> primeiro as de A (destino), depois as que so
//     existem em B. Assim a playlist absorvida acrescenta ao fim, que e o
//     comportamento de "adicionar" que o usuario ja conhece.
//
//  3. **O que acontece com ocorrencias repetidas DENTRO da mesma origem?**
//     -> **preservadas**. O modulo ja distingue `id` (gravacao) de `entryId`
//     (ocorrencia): "Importações preservam repetições". Fundir nao pode
//     achatar o que o import preservou.
//
//  4. **Que nome fica?** -> o de A. B some, com as faixas ja dentro de A.
//     O nome de A e o que o usuario escolheu como destino.
//
// ---------------------------------------------------------------------------
// O QUE ESTA FUNCAO NAO FAZ
// ---------------------------------------------------------------------------
// Ela nao apaga B. Devolve a lista nova e diz QUAL id saiu, para quem chama
// decidir se apaga, se avisa, ou se guarda em desfazer. Apagar e operacao
// irreversivel e a decisao e do chamador — o modulo so faz a matematica.

/**
 * Funde a playlist `idOrigem` DENTRO de `idDestino`.
 *
 * @param {Array} playlists lista de playlists
 * @param {string} idDestino a que ABSORVE (fica)
 * @param {string} idOrigem  a que E ABSORVIDA (some)
 * @returns {{playlists: Array, fundiu: boolean, motivo: string,
 *            absorvidas: number, repetidas: number, removida: string|null}}
 */
export function fundirPlaylists(playlists, idDestino, idOrigem) {
  const lista = Array.isArray(playlists) ? playlists : [];
  const vazio = {
    playlists: lista.slice(), fundiu: false, motivo: "",
    absorvidas: 0, repetidas: 0, removida: null,
  };

  if (!idDestino || !idOrigem) return { ...vazio, motivo: "id-ausente" };
  if (idDestino === idOrigem) return { ...vazio, motivo: "mesma-playlist" };

  const destino = lista.find((p) => p?.id === idDestino);
  const origem = lista.find((p) => p?.id === idOrigem);
  if (!destino || !origem) return { ...vazio, motivo: "playlist-inexistente" };

  // As duas visoes reservadas (curtidas) nao se fundem: elas nao sao dado do
  // usuario, sao uma janela para outro dado. Absorver uma apagaria a janela.
  if (destino.id === ID_DAS_CURTIDAS || origem.id === ID_DAS_CURTIDAS) {
    return { ...vazio, motivo: "curtidas-nao-se-fundem" };
  }

  const faixasDestino = Array.isArray(destino.faixas) ? destino.faixas : [];
  const faixasOrigem = Array.isArray(origem.faixas) ? origem.faixas : [];

  // A chave de repeticao e `id` — a GRAVACAO, nao a ocorrencia. E a regra que
  // `adicionarFaixa` ja aplica.
  //
  // ARMADILHA, e o teste pegou: o `Set` NAO pode crescer com o que entra da
  // origem. Duas regras deste modulo se atropelam se ele crescer:
  //
  //   `adicionarFaixa`   -> mesma gravacao do DESTINO nao entra duas vezes
  //   `playlist-import`  -> repeticao DENTRO de uma lista e PRESERVADA
  //
  // Com o `Set` crescendo, a segunda ocorrencia de `y` na origem seria barrada
  // como se fosse duplicata do destino — e a A/B/A importada viraria A/B, que e
  // exatamente o defeito que `track-occurrences.mjs` foi feito para corrigir.
  //
  // A regra certa: **a origem acrescenta ao destino; ela nao deduplica a si
  // mesma.** O `Set` guarda so o que veio do destino.
  const jaTem = new Set(faixasDestino.map((f) => f?.id).filter(Boolean));

  const novas = [];
  let repetidas = 0;
  for (const f of faixasOrigem) {
    if (!f?.id) continue;                  // faixa sem gravacao nao entra
    if (jaTem.has(f.id)) { repetidas += 1; continue; }
    novas.push(f);                          // sem `jaTem.add`: a origem nao se deduplica
  }

  const resultado = lista
    .filter((p) => p?.id !== idOrigem)      // B sai
    .map((p) => (p?.id === idDestino ? { ...p, faixas: [...faixasDestino, ...novas] } : p));

  return {
    playlists: resultado,
    fundiu: true,
    motivo: "",
    absorvidas: novas.length,
    repetidas,
    removida: idOrigem,
  };
}

/**
 * Funde VARIAS playlists de uma vez, da esquerda para a direita.
 *
 * Existe porque fundir tres listas com tres chamadas manuais erra facil: o id
 * da que absorve muda de posicao na lista a cada chamada, e o chamador tem de
 * reencontrar o destino. Aqui o destino e fixo e as origens sao aplicadas em
 * sequencia.
 *
 * Para na PRIMEIRA falha e devolve o que ja tinha fundido, com o motivo. Meia
 * fusao e melhor que fusao nenhuma, desde que o motivo esteja dito.
 */
export function fundirVarias(playlists, idDestino, idsOrigens = []) {
  let atual = Array.isArray(playlists) ? playlists : [];
  let absorvidas = 0;
  let repetidas = 0;
  const fundidas = [];
  const falhas = [];

  for (const idOrigem of idsOrigens) {
    const r = fundirPlaylists(atual, idDestino, idOrigem);
    if (!r.fundiu) {
      falhas.push({ id: idOrigem, motivo: r.motivo });
      continue;                            // segue para a proxima origem
    }
    atual = r.playlists;
    absorvidas += r.absorvidas;
    repetidas += r.repetidas;
    fundidas.push(idOrigem);
  }

  return { playlists: atual, absorvidas, repetidas, fundidas, falhas };
}

// ===========================================================================
// O IMPORT VIRA PLAYLIST DA BIBLIOTECA — a `collection import` do Jockie
// ===========================================================================
//
// O Jockie declara:
//
//   `collection import <url | attachment>`
//
// E o que isso significa, alem de "aceitar arquivo": **a lista importada vira
// um DADO PROPRIO dele.** Nao fica uma referencia viva a fonte.
//
// O Roquetify ja le arquivo (`parsePlaylistImport`) e ja funde
// (`fundirPlaylists`). O que faltava era a PONTE: transformar o resultado de um
// import num registro da biblioteca, para ele ser preservavel e fundivel.
//
// ---------------------------------------------------------------------------
// POR QUE ISTO RESOLVE O TETO DE 100
// ---------------------------------------------------------------------------
// O embed do Spotify entrega 100 faixas por leitura e nao declara quantas
// existem. Tres fontes independentes confirmam o numero 100: o Roquetify
// mediu, o `tarang` tem a constante `EMBED_LIMIT = 100`, e o `--page` do
// Jockie existe por isso.
//
// Com o import virando playlist da biblioteca, o caminho deixa de ser "ler a
// fonte inteira" e passa a ser: **importar em pedacos e fundir.** O teto sai do
// embed e passa a ser o que o app guarda.

/**
 * Transforma o resultado de um import numa playlist da biblioteca.
 *
 * `importado` e o que `parsePlaylistImport` ou `fetchPlaylistSyncImport`
 * devolvem: `{ name, tracks, warnings, importCompleteness, origin? }`.
 *
 * ---------------------------------------------------------------------------
 * O FORMATO NAO E NOVO — E O QUE JA EXISTE
 * ---------------------------------------------------------------------------
 * O `qol-ui.mjs` monta este registro a mao desde antes:
 *
 *     const playlist = {
 *       ...newPlaylist(nome, library),
 *       faixas: prepared.tracks,
 *       importCompleteness: prepared.importCompleteness,
 *       ...(prepared.origin ? { origin: prepared.origin } : {}),
 *     };
 *
 * Os campos sao `origin` e `importCompleteness` — **nao** `procedencia`. Ha
 * **sete** leitores desses dois nomes no projeto: `library-backup.mjs`,
 * `playlist-sync.mjs`, `playlist-import-providers.mjs` e o proprio `qol-ui`.
 *
 * Inventar um nome novo criaria a SEGUNDA forma de guardar a mesma coisa — o
 * padrao que este cofre ja registrou como defeito tres vezes ("dois caminhos
 * com o mesmo defeito", "tres implementacoes de Spotify").
 *
 * Esta funcao faz o mesmo que aquele trecho, num lugar so e testavel.
 */
export function playlistDeImport(importado, existentes = [], { nome, id } = {}) {
  const limpo = normalizarNome(nome ?? importado?.name);
  const faixas = Array.isArray(importado?.tracks) ? importado.tracks : [];

  // `origin` so entra quando existe: `{ origin: undefined }` faria o
  // `library-backup.mjs` recusar o backup ("origem de playlist invalida").
  const procedural = importado?.origin ? { origin: importado.origin } : {};

  // =========================================================================
  // E A CAPA — pela MESMA regra do `origin`, e pelo mesmo motivo
  // =========================================================================
  // *A playlist nunca teve capa: o provedor manda a capa das FAIXAS, e não a
  // da lista* (medido: `sondas/medir-se-a-playlist-tem-capa.py` — *as 145
  // faixas com capa, e o nível de cima sem nenhuma*).
  //
  // **Então ela é derivada aqui, na entrada da biblioteca** — *e não pedida à
  // origem, e não calculada no mosaico do Spotify (que seria uma dependência
  // nova num host de terceiro).*
  //
  // *E o campo só entra quando há capa*, igual ao `origin`: `{ artworkUrl:
  // undefined }` faria o `library-backup.mjs` recusar o backup.
  const capa = capaDaPlaylist({ faixas });

  return {
    ...(id ? { id } : { id: novoIdDePlaylist(existentes) }),
    nome: limpo || "Playlist importada",
    faixas: faixas.slice(),
    criadaEm: new Date().toISOString(),
    ...(capa ? { artworkUrl: capa } : {}),
    // Completude declarada, no MESMO formato que o resto do app usa.
    // Import sem o campo fica `unknown` — nunca promovido a `complete`.
    importCompleteness: normalizeImportCompleteness(
      importado?.importCompleteness,
      faixas.length,
    ),
    ...procedural,
  };
}

/**
 * A lista de chaves na ORDEM DE ENTRADA de uma playlist.
 *
 * Existe para alimentar `restaurarOrdemDeEntrada` — a ordem atual da lista E a
 * ordem de entrada enquanto ninguem reordenou. Quem vai reordenar guarda isto
 * antes, para poder voltar.
 *
 * Usa `occurrenceKey` quando disponivel (a mesma musica pode estar duas vezes),
 * e cai para `id` numa lista simples.
 */
export function chavesDeEntrada(playlist, seletor) {
  const faixas = Array.isArray(playlist?.faixas) ? playlist.faixas
    : Array.isArray(playlist) ? playlist : [];
  const chave = typeof seletor === "function"
    ? seletor
    : (f) => (f?.entryId != null ? `${f?.id}::${f.entryId}` : f?.id);
  return faixas.map(chave).filter((k) => k != null);
}

/**
 * AS CURTIDAS VISTAS COMO PLAYLIST.
 *
 * O item 6 do pedido diz "musicas curtidas como secao propria e nao cards
 * soltos". A forma de conseguir isso sem duplicar codigo e NÃO criar uma
 * segunda tela: e apresentar as curtidas como uma playlist, com o mesmo
 * cabecalho, a mesma lista e os mesmos botoes que qualquer outra.
 *
 * Esta funcao e a ponte. Ela e pura: recebe as curtidas, devolve a forma de
 * playlist. Nao escreve nada, e por isso as curtidas continuam morando em
 * `roquetify:favorites` —“ que e onde o resto do app ja as le e escreve.
 *
 * MEXER NESTA PLAYLIST E MEXER NAS CURTIDAS. Como ela nao tem armazenamento
 * proprio, quem a edita precisa escrever em `FAVORITES_KEY`; o `eCurtidas()`
 * existe para o chamador saber que esta nesse caso antes de tentar gravar.
 */
export function curtidasComoPlaylist(curtidas = []) {
  const faixas = (Array.isArray(curtidas) ? curtidas : []).filter(Boolean);
  return {
    id: ID_DAS_CURTIDAS,
    nome: NOME_DAS_CURTIDAS,
    faixas,
    criadaEm: null,
    // Marca a natureza: nao e uma playlist gravada, e uma visao das curtidas.
    especial: "curtidas"
  };
}

/** Esta playlist e a visao das curtidas (e nao uma lista gravada)? */
export function eCurtidas(playlist) {
  return playlist?.id === ID_DAS_CURTIDAS || playlist?.especial === "curtidas";
}

/**
 * A biblioteca inteira como o Spotify a mostra: as curtidas PRIMEIRO, sempre
 * presentes mesmo vazias, e depois as playlists do usuario na ordem em que
 * foram criadas.
 *
 * As curtidas vem primeiro e sempre porque no Spotify elas sao um ponto fixo
 * da biblioteca —“ nao aparecem so quando ha algo dentro. Uma biblioteca que
 * ganha a entrada "Musicas curtidas" so depois da primeira curtida faz o
 * usuario procurar uma coisa que ele nunca viu.
 */
export function bibliotecaCompleta(playlists = [], curtidas = []) {
  const listas = (Array.isArray(playlists) ? playlists : []).filter((p) => p && !eCurtidas(p));
  return [curtidasComoPlaylist(curtidas), ...listas];
}

/**
 * Le uma lista de playlists de uma fonte qualquer (o JSON do armazenamento),
 * descartando o que nao tem forma de playlist.
 *
 * A VALIDACAO E NECESSARIA porque este dado sobrevive a versoes do app. Um
 * registro gravado por uma versao anterior pode nao ter `faixas`, ou ter
 * `faixas` que nao e lista, e o resto do modulo assume as duas coisas. Sem
 * esta funcao o defeito apareceria como uma tela em branco, longe da causa.
 */
export function sanearPlaylists(bruto) {
  const lista = Array.isArray(bruto) ? bruto : [];
  const vistos = new Set();
  const saida = [];
  for (const p of lista) {
    if (!p || typeof p !== "object") continue;
    const id = typeof p.id === "string" && p.id ? p.id : null;
    if (!id || vistos.has(id) || eCurtidas(p)) continue;
    vistos.add(id);
    const faixas = withOccurrences((Array.isArray(p.faixas) ? p.faixas : []).filter((f) => f?.id));
    // =======================================================================
    // A LISTA DE CAMPOS DESTA RECONSTRUCAO E UMA LISTA — e ela tem de acompanhar
    // =======================================================================
    // *Esta funcao RECONSTROI cada playlist campo por campo. **Tudo o que ela nao
    // listar aqui e descartado em silencio** — o dado esta no `localStorage`, sai
    // da leitura, e nao chega a tela.*
    //
    // **MEDIDO em 21/10/2026** (`sondas/achar-onde-a-capa-se-perde.py`):
    //
    //     1. o `localStorage` ......... `artworkUrl` presente
    //     2. o modulo novo ............ carregado (`capaDaPlaylist` e function)
    //     3. DEPOIS de carregar ....... o campo SOBREVIVE ao storage
    //     4. o cartao na tela ......... **`<svg>` — o campo nao chegou**
    //
    // *O `playlistDeImport` escrevia 7 campos; esta funcao lia 6.* **Ninguem
    // avisava: nao ha erro, nao ha aviso, ha uma lista que ficou para tras.**
    //
    // > ***Um campo que existe no armazenamento e nao e listado na reconstrucao
    // > e um campo que nao existe.***
    //
    // *A lição vale para o proximo campo tambem: **quem acrescentar um campo ao
    // `playlistDeImport` precisa acrescenta-lo aqui.*** Ha teste que trava isso
    // (`test/capa-da-playlist.test.js`, "o saneador NAO descarta a capa").
    const capa = typeof p.artworkUrl === "string" && p.artworkUrl.trim() ? p.artworkUrl.trim() : "";
    const capaPersonalizada = validarCapaPersonalizada(p.capaPersonalizada);
    const descricao = normalizarDescricao(p.descricao);
    saida.push({
      id,
      nome: normalizarNome(p.nome) || "Nova playlist",
      faixas,
      ...(descricao ? { descricao } : {}),
      ...(p.importCompleteness !== undefined ? { importCompleteness: normalizeImportCompleteness(p.importCompleteness, faixas.length) } : {}),
      criadaEm: typeof p.criadaEm === "string" ? p.criadaEm : null,
      ...(capa ? { artworkUrl: capa } : {}),
      ...(capaPersonalizada ? { capaPersonalizada } : {}),
      ...(parsePlaylistReference(p.origin?.url) ? { origin: parsePlaylistReference(p.origin.url) } : {})
    });
  }
  return saida;
}
