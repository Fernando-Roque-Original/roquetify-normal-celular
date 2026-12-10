// O nome do cache deriva da lista abaixo. A ativação remove somente shells
// antigos do Roquetify, preservando downloads de áudio e caches de outros usos.
//
// MEDIDO: os itens estavam todos em ?v=51 e ?v=52 enquanto o index.html ja
// pedia ?v=70. Como a URL e a CHAVE do cache, nenhum desses itens servia para
// nada: o app so abria offline porque o `fetch` do proprio handler gravava as
// URLs certas na primeira visita. A lista era peso morto que PARECIA cache.
//
// `playlists.mjs` NAO estava na lista. O `app.js` importa esse modulo; sem ele
// no shell, uma primeira visita offline derruba o boot inteiro por causa de um
// import que falta.
const SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=275",
  "./mobile.css?v=420",
  "./manifest.webmanifest",
  "./icons/roquetify.svg",
  "./icons/roquetify-180.png",
  "./icons/roquetify-192.png",
  "./icons/roquetify-512.png",
  "./src/app.js?v=200",
  "./src/data.js?v=70",
  "./src/search-sources.mjs?v=1",
  "./src/search.js?v=71",
  "./src/youtube-video-search.mjs?v=1",
  "./src/session.js?v=70",
  // AS STATS DO HISTORICO. Sem este modulo no shell, a tela de historico
  // quebra offline — o `sw.test.js` compara a lista com os imports reais.
  "./src/stats-de-escuta.mjs?v=75",
  // O RELATORIO DE FONTES. O `app.js` o usa no menu de contexto; sem ele
  // no shell, abrir uma faixa offline quebraria o menu.
  "./src/fontes-candidatas.mjs?v=76",
  // A BUSCA TOLERANTE. O `app.js` a importa pelo `sugerirCorrecao` — *e o
  // `sw.test.js:57` compara esta lista com os imports reais.*
  //
  // > ***"Um modulo que entra por um import novo tem de entrar na lista do
  // > shell — senao o app abre offline e rebenta."***
  //
  // ***E foram DOIS testes a dizê-lo*** — *o `sw.test.js` e o
  // *`service-worker-nos-dois-alvos.test.js`, com o nome do modulo no erro.*
  "./src/rank.mjs?v=2",
  // =========================================================================
  // AS PASTAS DAS PLAYLISTS — *2026-10-27*
  // =========================================================================
  // *O `app.js` importa o `folders.mjs` (o modelo das pastas e o saneador).*
  // ***Sem ele no shell, uma primeira visita offline derruba o boot*** — *e' a
  // mesma licao do `playlists.mjs`, que ja' estava na L9.*
  //
  // *O `folders.mjs` nao importa mais nada: entra sozinho.*
  "./src/folders.mjs?v=1",
  // ***E ele nao entra sozinho:*** *o `rank.mjs` importa o
  // *`marcadores-de-versao.mjs` — *e **sem `?v=`**, que e como o import o escreve.*
  //
  // > ***"Um modulo novo nao entra sozinho: entra com tudo o que ele importa."***
  //
  // ***E o URL tem de ser o MESMO do import*** — *o `sw.test.js` compara os dois,
  // *e este nao leva versao nenhuma.*
  "./src/marcadores-de-versao.mjs",
  "./src/spicetify-compat.js?v=70",
  "./src/playback-contract.mjs?v=71",
  // `playlists.mjs` subiu para ?v=73: ganhou `fundirPlaylists`,
  // `fundirVarias`, `playlistDeImport` e `chavesDeEntrada`. O `?v=` precisa ser
  // o MESMO nos dois consumidores (`app.js` e `qol-ui.mjs`) e aqui — `sw.js:9`
  // registra o defeito de ter duas URLs para o mesmo modulo.
  "./src/playlists.mjs?v=77",
  "./src/offline-audio.mjs?v=70",
  "./src/lyrics.mjs?v=70",
  "./src/qol-ui.mjs?v=87",
  "./src/mini-player-motion.mjs?v=1",
  "./src/playlist-import.mjs?v=70",
  "./src/playlist-sync.mjs?v=72",
  "./src/theme.mjs?v=70",
  "./src/theme-bootstrap.js?v=75",
  "./src/theme.css?v=76",
  "./src/lyrics-preferences.mjs?v=70",
  "./src/playback-control.mjs?v=70",
  "./src/queue-continuation.mjs?v=70",
  // AS RELACIONADAS DO FIM DA FILA (2026-10-28). *O `app.js` importa-o para a
  // caixa do autoplay desligada encher a fila com o que a `/api/music-related`
  // devolve.* ***Sem ele no shell, abrir o app offline rebenta no import*** — *e
  // o modulo nao importa mais nada, entra sozinho, tal como o `folders.mjs`.*
  "./src/relacionadas.mjs?v=1",
  // OS MODOS DE DOWNLOAD (2026-10-28). *O `app.js` importa-o para decidir se um
  // download grava o **cache**, o **arquivo em disco**, ou os dois.*
  // ***Sem ele no shell, abrir o app offline rebenta no import*** — *e o modulo
  // nao importa mais nada, entra sozinho.*
  "./src/modo-de-download.mjs?v=2",
  // O FORMATO DO AUDIO GRAVADO (2026-10-28). *O `app.js` importa-o para saber se
  // o ficheiro sai em mp3 ou m4a.* ***Sem ele no shell, abrir o app offline
  // rebenta no import*** — *e a regra mora em `src/` justamente para isto: o
  // renderer nao pode importar o modulo do `electron/`, que arrasta `node:fs`.
  "./src/formato-de-audio.mjs?v=1",
  "./src/recording-choice.mjs?v=70",
  "./src/recording-choice-ui.mjs?v=70",
  "./src/track-occurrences.mjs?v=70",
  // A MATEMATICA DA REORDENACAO DA FILA. O `?v=` precisa ser o MESMO do
  // import em src/app.js:18 — o teste `sw.test.js:57` compara o pre-cache com
  // as URLs que a pagina realmente carrega, e uma divergencia de versao ali
  // faria o modulo nao existir offline: arrastar funcionaria online e
  // falharia em silencio sem rede. Foi este teste que pegou a ausencia.
  "./src/fila-reordenavel.mjs?v=70",
  // A INSERCAO NA FILA — "tocar a seguir" e "tocar agora".
  //
  // Sem ele no pre-cache, o menu de contexto apareceria offline e as duas acoes
  // novas **nao fariam nada** — sem erro, porque o modulo que sabe INSERIR nao
  // existiria. As duas antigas continuariam, o que torna a falha assimetrica e
  // mais dificil de notar.
  "./src/fila-insercao.mjs?v=74",
  // O EQUALIZADOR tem dois modulos: a matematica (ganhos, presets, limites) e
  // a cadeia de filtros da Web Audio API. O `?v=` precisa ser o MESMO dos
  // imports em src/app.js:19 e :22 — o teste `sw.test.js` compara o pre-cache
  // com as URLs que a pagina realmente carrega.
  //
  // Sem eles, o EQ funcionaria online e ficaria INERTE sem rede: a interface
  // desenharia os sliders (o HTML esta no shell) e nenhum ajuste teria efeito.
  "./src/equalizador.mjs?v=70",
  "./src/equalizador-audio.mjs?v=70",
  // O ESPECTRO — o agrupamento logaritmico das 48 bandas, importado por
  // `app.js:126`. Sem ele no shell, o visualizador desenharia ONLINE e ficaria
  // MORTO sem rede: o `fonte()` devolveria `null` a cada quadro, e o anel
  // apareceria parado em vez de avariado — que e' pior, porque nao se nota.
  "./src/espectro-agrupado.mjs?v=3",
  "./src/download-queue.mjs?v=70",
  "./src/library-backup.mjs?v=70",
  "./src/library-backup-ui.mjs?v=70",
  // O VOLUME tem dois modulos: o dono (valor, curva em dB, destinos) e o
  // adaptador que aplica no `<audio>` e no player do YouTube. O `?v=` precisa
  // ser o MESMO dos imports em src/app.js — o teste `sw.test.js` compara o
  // pre-cache com as URLs que a pagina realmente carrega.
  //
  // Sem eles, o volume funcionaria online e ficaria INERTE sem rede: o slider
  // desenharia (o HTML esta no shell), o usuario arrastaria, e nada mudaria —
  // porque o modulo que sabe APLICAR o volume nao existiria.
  "./src/volume.mjs?v=73",
  "./src/volume-audio.mjs?v=73",
  // O CROSSFADE tem SEIS modulos agora: a matematica da curva, a maquina de
  // estados do fade, o grafo do Web Audio, a preferencia do usuario, a
  // antecipacao da proxima faixa, e a ordem das operacoes.
  //
  // Sem eles no pre-cache, a falha seria mais sutil que a do volume: o app
  // abriria offline, tocaria a faixa, e o crossfade simplesmente NAO
  // ACONTECERIA — sem erro, porque o modulo que decide "e hora de fazer o fade"
  // nao existiria. O sintoma seria "o crossfade nao funciona sem internet".
  //
  // MEDIDO em 20/10/2026: o `sw.test.js` acusou a ausencia dos dois ultimos
  // **na primeira execucao** depois de eu ligar a antecipacao no `app.js`. E a
  // segunda vez que este teste pega o mesmo tipo de esquecimento.
  "./src/crossfade.mjs?v=73",
  "./src/crossfade-controle.mjs?v=73",
  "./src/crossfade-audio.mjs?v=73",
  "./src/crossfade-preferencia.mjs?v=73",
  "./src/crossfade-antecipacao.mjs?v=73",
  "./src/crossfade-transicao.mjs?v=73",
  // A VITRINE. **Ela e importada pelo `app.js`, entao sem ela no shell a
  // PRIMEIRA visita offline derruba o boot inteiro** — o mesmo defeito que o
  // `playlists.mjs` ja causou, e que esta anotado aqui em cima.
  //
  // O `sw.test.js` compara esta lista com os imports reais: e ele que avisa
  // quando um modulo novo entra no app e nao entra aqui. Foi ele que avisou.
  "./src/vitrine.mjs?v=81",
  "./src/qol-celular.mjs?v=1",
  "./src/home-spotify.mjs?v=1",
  "./src/media-session.mjs?v=1",
  // **A galeria de temas** — os oito, com a previa e o credito.
  "./src/galeria-de-temas.mjs?v=2",
  "./src/campo-fluido.mjs?v=1",
  // =========================================================================
  // O VISUALIZADOR — os QUATRO modulos, e o teste foi quem avisou
  // =========================================================================
  // **MEDIDO em 22/10/2026:** *eu acrescentei os quatro `import` no `app.js` e
  // **esqueci desta lista**.* ***E o `sw.test.js` reprovou na hora:***
  //
  //     ✖ o `SHELL` cobre os modulos que o app importa
  //     ✖ pre-cache acompanha as URLs reais do HTML e todos os imports
  //
  // > ***"O `sw.test.js` compara esta lista com os imports reais: e ele que
  // > avisa quando um modulo novo entra no app e nao entra aqui."***
  //
  // ***E sem eles no shell, a PRIMEIRA visita offline derruba o boot inteiro***
  // — *o mesmo defeito que o `playlists.mjs` ja causou, e que esta anotado aqui
  // em cima.*
  //
  // *Os quatro: a ANALISE, o DESENHO, a PREFERENCIA e a LIGACAO com o audio.*
  //
  // *E sao QUATRO agora, de novo* *(2026-10-26):* **o `visualizador-quadrado.mjs`
  // foi REMOVIDO** — *o operador cancelou o modo `quadrado` por inteiro*
  // *(«cancela tudo desse quadrado, ficou muito ruim»).* *Ele tinha entrado
  // nesta lista ha' horas e sai dela agora, com o modo que ele servia.*
  //
  // > ### ***"Um modulo que entra por um import novo tem de entrar na lista do
  // > ### shell — e um que sai tem de sair, senao o `sw.test.js` acusa."***
  "./src/visualizador.mjs?v=11",
  "./src/visualizador-desenho.mjs?v=50",
  "./src/visualizador-preferencia.mjs?v=7",
  "./src/visualizador-runtime.mjs?v=9",
  // O PRESET DE TEMA. Importado pelo `qol-ui.mjs`, que o `app.js` importa —
  // **sem ele no shell, a primeira visita offline derruba o boot inteiro.**
  // O `sw.test.js` compara esta lista com os imports reais: foi ele que avisou.
  "./src/preset-de-tema.mjs?v=78",
  // A CAPA e a GALERIA. Importados pelo `qol-ui.mjs` — **sem eles no shell, a
  // primeira visita offline derruba o boot.** O `sw.test.js` avisa.
  "./src/preset-capa.mjs?v=79",
  "./src/galeria-de-visuais.mjs?v=79",
  // Onda 2 & 3 (MIT): capas com recovery automatico, Pedraotify core, DSP,
  // espectro perceptual, fingerprint canonico e brilho/onda em cadeia real.
  "./src/track-fingerprint.mjs",
  "./src/pedraotify-core.mjs",
  "./src/capa-resolver.mjs",
  "./src/espectro-perceptual.mjs",
  "./src/equalizador-dsp.mjs",
  "./src/sombra-suave.mjs",
  "./src/brilho-e-onda.mjs",
  // Onda 4 (MIT + clean-room): Fisher-Yates shuffle, bloqueio, playlists inteligentes,
  // paleta de comandos Ctrl+K, loop A-B + fade de sono e aura dinamica da capa.
  "./src/fila-shuffle.mjs",
  "./src/lista-bloqueio.mjs",
  "./src/playlists-inteligentes.mjs",
  "./src/paleta-de-comandos.mjs",
  "./src/estudio-controles.mjs",
  "./src/ambiente-da-capa.mjs",
  // Onda 5 (clean-room): barra de progresso senoidal e estudio glass na vitrine.
  "./src/barra-ondulada.mjs",
  "./src/vitrine-estudio.mjs",
  // Onda 6 (clean-room): deduplicacao de reuploads e radio inteligente por genero.
  "./src/fila-inteligente.mjs",
  // Onda 8: barramento Web Audio unico (EQ + Crossfade + Normalizacao LUFS + Analisadores).
  "./src/barramento-audio.mjs"
];

// A identidade acompanha as URLs do shell: alterar uma versão ou adicionar um
// módulo cria outro cache automaticamente. Alterações de conteúdo ainda devem
// atualizar ?v= nas referências, verificadas pelo teste de sincronismo.
const CACHE_PREFIX = "roquetify-shell-";
const assinaturaShell = [...SHELL.join("\n")].reduce(
  (hash, caractere) => Math.imul(hash ^ caractere.charCodeAt(0), 16777619) >>> 0,
  2166136261
).toString(16);
const CACHE = `${CACHE_PREFIX}${assinaturaShell}`;

// `addAll` e TUDO OU NADA: um 404 em um dos itens rejeita a instalacao
// inteira, e o app fica sem service worker nenhum —“ pior que ter um shell
// incompleto. Aqui cada item entra sozinho, e o que falhar fica de fora sem
// derrubar os outros.
//
// Falhar em silencio seria trocar um defeito por outro: o `<script>` do app
// esta na lista, e se ELE falhar o offline nao funciona. Por isso o resultado
// vai para o console —“ nao para o usuario, que nao tem o que fazer com isso,
// mas para quem for investigar depois.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) =>
        cache.add(url).catch((erro) => {
          console.warn("[sw] nao entrou no cache:", url, erro?.message ?? erro);
          return null;
        }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }).then((response) => {
    if (response && response.ok && response.status === 200 && response.type === "basic") {
      const copy = response.clone();
      const gravar = caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
      if (typeof event.waitUntil === "function") event.waitUntil(gravar);
    }
    return response;
  }).catch(() => caches.match(event.request).then((cached) => {
    if (cached) return cached;
    const aceita = String(event.request.headers?.get?.("accept") ?? "");
    const ehNavegacao = event.request.mode === "navigate" || aceita.includes("text/html");
    return ehNavegacao ? caches.match("./index.html") : Response.error();
  })));
});
