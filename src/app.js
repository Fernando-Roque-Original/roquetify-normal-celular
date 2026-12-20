// JavaScript ES2022/browser + Electron renderer —” interface, busca, biblioteca e player.
import { catalog } from "./data.js?v=70";
import {
  CATEGORY_LABELS, CATEGORY_ORDER, RemoteMusicService, SearchService,
  mergeSearchResults, normalizeText, ordemDasSecoes, scoreItem
} from "./search.js?v=71";
import {
  PLATFORM_FILTERS, normalizarFontesBusca, serializarFontesBusca,
  extrairAtalhoPlataformaDaBusca, alternarFonteNaBarra, rotuloPlataformaBusca
} from "./search-sources.mjs?v=1";
import { consultaSugereBuscaExpandida, interpretarLinkDiretoNaBusca } from "./youtube-video-search.mjs?v=1";
import { createSpicetifyCompatibility } from "./spicetify-compat.js?v=70";
import { mergePlaybackHistory, normalizePlaybackSession } from "./session.js?v=70";
import { maisOuvidas, artistasMaisOuvidos, resumoDoHistorico, perfilDeEscuta } from "./stats-de-escuta.mjs?v=75";
import { linhaDeTexto, EXPLICACAO, MOTIVO } from "./fontes-candidatas.mjs?v=76";
// ===========================================================================
// O «QUISESTE DIZER» — e por que ele vem do `rank.mjs`
// ===========================================================================
// ***A tolerancia NAO esta na pontuacao.*** *A `pontuarIdentidade` fica como
// esta — e tem `1764` testes a defendê-la.*
//
// ***O `rank.mjs` ganhou tres funcoes puras:***
//
//     distanciaDeEdicao(a, b)                    Levenshtein, sem dependencias
//     palavrasDesconhecidas(consulta, catalogo)  o que o catalogo nao conhece
//     sugerirCorrecao(consulta, catalogo)        «quiseste dizer ...» ou `null`
//
// > ### ***"Nao se adivinha a grafia: pergunta-se ao catalogo."***
//
// ***E elas vivem no `rank.mjs` porque e la que a comparacao de texto mora***
// *— e porque `test/a-busca-tolerante.test.js` as pode testar sem browser.*
// ===========================================================================
import { sugerirCorrecao } from "./rank.mjs?v=2";
import {
  assessPlaybackCompletion, isPartialPlayback, isPreviewPlayback, playbackScopeFor
} from "./playback-contract.mjs?v=71";
import {
  ID_DAS_CURTIDAS, PLAYLISTS_KEY, adicionarFaixa, adicionarFaixasEmLote, apagarPlaylist,
  bibliotecaCompleta, capaDaPlaylist, criarPlaylist, curtidasComoPlaylist,
  definirCapaPlaylist, definirDescricaoPlaylist, eCurtidas, normalizarDescricao,
  normalizarNome, playlistsQueContemFaixa, removerFaixa, renomearPlaylist,
  sanearPlaylists, sugerirNomeDePlaylist
} from "./playlists.mjs?v=77";
// ===========================================================================
// AS PASTAS — *JS puro, sem React, com teste proprio (`test/folders.test.js`)*
// ===========================================================================
// *O modelo e o saneador vivem no `folders.mjs`:* *aqui usa-se, nao se reescreve.*
import {
  PASTAS_KEY, PASTAS_VAZIAS, PASTAS_INICIAIS,
  sanearPastas, normalizarOrdem, itensDoDock, playlistsNaRaiz,
  podeEntrarNaPasta, moverParaPasta, tirarDaPasta, soltarNaRaiz, moverEntrePastas,
  criarPastaCom, criarPastaComDuas, renomearPasta, apagarPasta, moverNaFilaDasPastas, capasDaPasta,
} from "./folders.mjs?v=1";
import { createOfflineAudioStore, matchesOfflineAudio, offlineStreamUrl } from "./offline-audio.mjs?v=70";
import {
  moverAntesDe, moverComTeclado, ESCOPO_FILA, aplicarComEscopo, ordenarFila, restaurarOrdemDeEntrada,
} from "./fila-reordenavel.mjs?v=70";
import { criarVitrine } from "./vitrine.mjs?v=81";
import { ligarQoLDoCelular } from "./qol-celular.mjs?v=1";
import { montarHomeDoSpotify } from "./home-spotify.mjs?v=1";
import { ligarMediaSession } from "./media-session.mjs?v=1";

// ===========================================================================
// A GALERIA DE TEMAS — os oito, com a previa e o credito
// ===========================================================================
// **MEDIDO em 22/10/2026:** *o seletor mostrava **quatro**, e o `theme.css`
// tinha **oito** — *os quatro portados do Spicetify estavam fora.*
//
// ***E o operador perguntou:*** *"cade a galeria de temas? igual do spicify?"*
//
// *A lista vem daqui, e a **unica fonte** dela continua a ser o `TEMAS` do
// `theme-bootstrap.js`* — *que este modulo recebe por parametro.*
import { temasValidos, acharOTema } from "./galeria-de-temas.mjs?v=2";
// ===========================================================================
// AS QUATRO PECAS DO VISUALIZADOR - o "equalizador em volta do disco"
// ===========================================================================
// **MEDIDO no repo `swiftify-org/swiftify`, que o operador mandou:**
//
//     `spotify-core/src/spectrum.rs` .... as constantes do espectro
//     `components/ArtworkImage.qml` ..... as formulas do anel (`squiggle`)
//     `settings/SettingsPages.qml` ...... os QUATRO controles da tela
//
// ***E os quatro modulos sao testaveis SEM NAVEGADOR*** - *por isso eles tem
// *`57` testes, e nenhum precisa de `canvas` ou de `AudioContext`.*
// ===========================================================================
import {
  ler as lerVisualizador, gravar as gravarVisualizador,
  discoEfetivo, proximo, passoDaSensibilidade,
  ROTULO_DO_ESTILO, ROTULO_DA_FORMA,
  // **E os CURTOS** - *o que cabe no botao de 30px.*
  ROTULO_CURTO_DO_ESTILO, ROTULO_CURTO_DA_FORMA,
  // ==========================================================================
  // E O `MODO` — *as duas camadas, e a lista dele*
  // ==========================================================================
  // ***O `#1226`:*** *são **quatro** mapas — *e o `modo` traz o **par** dele.*
  // *E a `MODOS` é a lista que o botão **cicla**, como o `ESTILOS`.
  // ==========================================================================
  MODOS, ROTULO_DO_MODO, ROTULO_CURTO_DO_MODO,
  // ***E o `#1561`: *o PASSO — *o painel precisava dele para desenhar o slider.***
  PASSO_DA_SENSIBILIDADE,
  // ==========================================================================
  // ***E o `§12.6`: *os PRESETS.***
  // ==========================================================================
  // *O `presetDe` e' a funcao que **deriva** o nome a partir dos cinco campos;
  // os outros quatro sao o que o painel precisa para desenhar os botoes.*
  // ***O `PRESETS` traz os VALORES, e e' ele que o clique escreve*** — *para o
  // painel nao repetir os numeros e voltar a haver duas fontes (`#301`).*
  // ==========================================================================
  PRESETS_DO_VISUALIZADOR, NOMES_DE_PRESET_DO_VISUALIZADOR,
  ROTULO_DO_PRESET_DO_VISUALIZADOR, PRESET_DO_VISUALIZADOR_PADRAO, presetDe,
} from "./visualizador-preferencia.mjs?v=7";
import { pintarOCampo } from "./campo-fluido.mjs?v=1";
// ===========================================================================
// **UM IMPORT POR MODULO, E COM O `?v=`** - *e o `sw.test.js` foi quem exigiu*
// ===========================================================================
// **MEDIDO em 22/10/2026:** *eu tinha escrito **dois** imports do mesmo arquivo*
// (`ESTILOS` e `FORMAS`, ambos de `visualizador-desenho.mjs`), e o teste
// reprovou:*
//
//     AssertionError: o pre-cache precisa conter exatamente as URLs usadas
//     pelo HTML e seus imports
//     - 'https://roquetify.test/src/visualizador-desenho.mjs'      <<< SEM ?v=
//     + 'https://roquetify.test/src/visualizador-desenho.mjs'
//
// > ***Duas URLs do mesmo modulo sao DUAS entradas no cache — *e, no navegador,
// > **duas instancias do modulo**.*
// >
// > ***E isso importa aqui:*** *o `visualizador.mjs` guarda ESTADO (a referencia
// > de ganho). Duas instancias seriam duas referencias, e a barra piscaria.*
//
// ***O `visualizador-desenho.mjs` ja exporta os dois*** - *entao uma linha basta.*
// ===========================================================================
import { ESTILOS, FORMAS, INTERVALO_MS } from "./visualizador-desenho.mjs?v=50";
import { criarVisualizador } from "./visualizador-runtime.mjs?v=9";
// **2026-10-25** — *o RECORTE ONDULADO da capa, com as formulas do
// `ArtworkImage.qml:77-82` deles. Ver o comentario da funcao.*
import { caminhoDaCapa, SENSIBILIDADE_MIN, SENSIBILIDADE_MAX } from "./visualizador.mjs?v=11";
// ===========================================================================
// 2026-10-26 — ***A AGRUPACAO PERCEPTUAL DAS BANDAS***
// ===========================================================================
// ***O defeito, MEDIDO:*** *com `fftSize = 256` a 44,1 kHz cada bin tem
// **172,3 Hz** — e por isso o sub-grave (20-60 Hz) e o grave (60-160 Hz) cabiam
// **os dois no mesmo bin**, enquanto os agudos levavam 59 das 48 bandas usadas.*
//
// > ### ***"A batida da musica inteira era UM numero, e o espectro estava gasto***
// > ### ***onde nao se ouve."***
//
// *Este modulo agrupa os bins em 48 bandas LOGARITMICAS — *e e' ele que agora
// alimenta o `criarAnalisador`, em vez da fatia linear de antes.*
// *Ver `test/espectro-agrupado.test.js`, que mede a resolucao por faixa.*
//
// ***O `48` VEM DO PROPRIO MODULO, E NAO DO EQUALIZADOR.***
// *Cheguei a importa-lo do `BANDAS` do `equalizador.mjs` — *e era um engano que
// valia um defeito: la' o `BANDAS` e' uma lista de `10` FREQUENCIAS, e nao uma
// contagem.* *`Number(array)` e' `NaN`, o modulo caia no ombro dele, e o
// espectro desenhava `43` bandas enquanto o comentario dizia `48`.*
// *Foi MEDIDO no browser: `bandasDoAnalisador: 43`.*
//
// > ### ***"Duas coisas com o mesmo nome nao sao a mesma coisa — *e um `import`***
// > ### ***que so' olha para o nome nao as distingue."***
import {
  mapearBandas,
  agrupar,
  BANDAS as BANDAS_DO_ESPECTRO,
  FFT_PRINCIPAL,
  FFT_DO_GRAVE,
} from "./espectro-agrupado.mjs?v=3";
import {
  BANDAS, NOMES_DE_PRESET, NOMES_PRESETS_ESTUDIO, EFEITOS_DSP, GANHO_MINIMO, GANHO_MAXIMO,
  carregarEQ, salvarEQ, ganhosDoPreset, normalizarGanhos, descreverEQ, eqTemEfeito
} from "./equalizador.mjs?v=70";
import { obterOuCriarBarramentoAudio } from "./barramento-audio.mjs";
import { criarCadeiaEQ } from "./equalizador-audio.mjs?v=70";
import { criarDonoDeVolume, VOLUME_PADRAO } from "./volume.mjs?v=73";
import { destinosDeVolume } from "./volume-audio.mjs?v=73";
import { criarMotorDeCrossfade } from "./crossfade-audio.mjs?v=73";
import { MOTIVOS } from "./crossfade-controle.mjs?v=73";
import { criarAntecipacao } from "./crossfade-antecipacao.mjs?v=73";
import { criarTransicao } from "./crossfade-transicao.mjs?v=73";
import { POSICOES, inserirNaFila, tocarAgora } from "./fila-insercao.mjs?v=74";
import { carregarCrossfade, salvarCrossfade, segundosEfetivos } from "./crossfade-preferencia.mjs?v=73";
import {
  parseSyncedLyrics, parseWordSyncedLyrics, progressoDaLinha, ehLinhaInstrumental,
  limparArtistaParaLetra, limparTituloParaLetra
} from "./lyrics.mjs?v=70";
import { setupQoL } from "./qol-ui.mjs?v=87";
import { loadLyricsOffset, saveLyricsOffset } from "./lyrics-preferences.mjs?v=70";
import { createPlaybackRequestGate, createSeekController, clampSeekTarget, activeTimedLineIndex } from "./playback-control.mjs?v=70";
import { createDownloadQueue } from "./download-queue.mjs?v=70";
import { createQueueContinuation } from "./queue-continuation.mjs?v=70";
import { MODOS_DE_DOWNLOAD, ROTULOS_DE_MODO, fraseDoModo, normalizarModoDeDownload, oQueGravar } from "./modo-de-download.mjs?v=2";
// A decisao do FORMATO do audio gravado (mp3 ou m4a) e' PURA e vive em `src/`.
// ***Ela NAO pode vir do `electron/converter-audio.mjs`*** — *aquele ficheiro
// importa `node:fs` e `node:child_process`, e o renderer nao pode importar nada
// disso.* *O `sw.test.js` apanhou isto:* *o `app.js` citava o modulo do Electron
// e o `SHELL` nao o tinha (nem podia ter).*
import { normalizarFormato, fraseDoFormato } from "./formato-de-audio.mjs?v=1";
import { escolherRelacionadas } from "./relacionadas.mjs?v=1";
import { createRecordingChoiceStore, withRecordingChoice } from "./recording-choice.mjs?v=70";
import { setupRecordingChoice } from "./recording-choice-ui.mjs?v=70";
import { occurrenceKey, sameOccurrence, selectQueueOccurrence, withOccurrences } from "./track-occurrences.mjs?v=70";
import { vincularImagemDeCapa, resolverCapaSincrona, ehUrlDeCapaValida } from "./capa-resolver.mjs";
import {
  PALETAS_PEDRAO, gerarWaveformDaFaixa, selecionarCapasMosaico, gerarEstantesDeGosto, criarTemporizadorDeSono,
} from "./pedraotify-core.mjs";
import { fingerprintDeFaixa, registrarBuscaCoalescida, SEARCH_DEBOUNCE_MS } from "./track-fingerprint.mjs";
import { brilhoEm, posicaoDoBrilho } from "./brilho-e-onda.mjs";
import {
  embaralharFilaPreservandoAtual, desembaralharFila,
  sincronizarAdicaoNoShuffle, sincronizarRemocaoNoShuffle,
} from "./fila-shuffle.mjs";
import {
  carregarBloqueios, salvarBloqueios, bloquearFaixa, desbloquearFaixa,
  bloquearArtista, desbloquearArtista, estaBloqueado, filtrarNaoBloqueados,
} from "./lista-bloqueio.mjs";
import { gerarPlaylistsInteligentes } from "./playlists-inteligentes.mjs";
import { criarPaletaDeComandos, criarComandosRapidosOnda8 } from "./paleta-de-comandos.mjs";
import {
  criarLoopAB, criarFadeDeSono, calcularRmsPcm, devePularSilencioFinal,
} from "./estudio-controles.mjs";
import {
  carregarPreferenciaAura, salvarPreferenciaAura,
  lerCenaVitrine, salvarCenaVitrine, proximaCenaVitrine, ROTULOS_CENA_VITRINE,
  extrairPaletaDaImagem, paletaDeterministicaDaFaixa, aplicarAuraNoDocumento,
  descreverSeloDeAudio,
} from "./ambiente-da-capa.mjs";
import { desenharBarraOndulada } from "./barra-ondulada.mjs";
import {
  ROTULOS_EQ_10, atualizarPicosHold, desenharCurvaEEspectroEQ, normalizarTempoETom,
  aplicarVelocidadeETomNoAudio, formatarRotuloVelocidade,
  exportarLinhasParaLrc, gerarPaletaCincoCoresDeterministica,
} from "./vitrine-estudio.mjs";
import {
  deduplicarGravacoesEquivalentes,
  ehProvavelUploaderHandle,
  extrairArtistaETituloEmbutidos,
} from "./fila-inteligente.mjs";

const PAGE_SIZE = 16;
const RECENT_KEY = "roquetify:recent-searches";
const FAVORITES_KEY = "roquetify:favorites";
const VOLUME_KEY = "roquetify:volume";
const HISTORY_KEY = "roquetify:playback-history";
const SESSION_KEY = "roquetify:playback-session";
const YOUTUBE_KEY = "roquetify:youtube-api-key";
const localService = new SearchService(catalog);
const remoteService = new RemoteMusicService({ youtubeKey: () => localStorage.getItem(YOUTUBE_KEY) ?? "" });
const offlineAudio = createOfflineAudioStore();
const recordingChoices = createRecordingChoiceStore(localStorage);
let recordingTarget = null;
let recordingUI;
let downloadedTracks = [];
/* ===========================================================================
   O FILTRO DA BIBLIOTECA — TRES estados, e nao um liga/desliga
   ===========================================================================
   **O QUE O OPERADOR VIU, e o pedido dele e literal:**

       "atualmente a biblioteca junta musicas curtidas com musicas baixadas"

   **MEDIDO: a linha do `renderLibrary` era esta —**

       const favorites = offlineOnly
         ? downloadedTracks
         : [...savedFavorites, ...downloadedTracks.filter(...)];

   > ***Literalmente `curtidas` CONCATENADO com `baixadas`, numa lista so.***
   > *E o `filter` so evita **duplicata por `id`** — *nao diz **de onde** a faixa veio.*

   ---------------------------------------------------------------------------
   E O BOTAO JA EXISTIA, com DOIS estados
   ---------------------------------------------------------------------------
   *`index.html:186` tem `<button id="offline-filter">Baixadas</button>`, e o
   clique fazia `offlineOnly = !offlineOnly`.*

   > ***Havia "Baixadas" e NAO havia "Curtidas".*** *Por isso o operador nao
   > achou o filtro: ele cobria metade do problema.*

   ---------------------------------------------------------------------------
   A CORRECAO: o estado do meio
   ---------------------------------------------------------------------------
       "todas"          o padrao — tudo o que esta salvo
       "curtidas"       so as curtidas
       "baixadasLocal"  so o que esta em **arquivo**, na pasta Downloads
       "baixadasNuvem"  so o que esta em **cache**, para ouvir sem conexao

   **E o filtro continua sendo UM — nao nasceu um segundo lugar para consertar.**
   *E `renderLibrary` e o unico lugar que le este valor, como antes.*

   ===========================================================================
   O `#955`/`#958` — *«baixadas» VIROU DUAS, e a antiga SAIU*
   ===========================================================================
   ***E foi ele que decidiu:*** ***«Baixadas» vira duas — e dois botoes no ciclo.***

   **MEDIDO antes de escrever, *porque as duas coisas JA existiam:***

       «baixadas em nuvem» ... `downloadedTracks`  (*a cache `roquetify-audio-v1`*)
       «baixadas local» ...... `listarDownloads()` (*a pasta `userData/Downloads`*)

   > ### ***"E o `#950`: *a familia A é a que decide — *e o `L3088` mostrava que
   > ### `baixadas = downloadedTracks` *— *ou seja, *o «baixadas» antigo **era** a
   > ### nuvem *— *e o que **faltava** era o **local**."***

   > ### ***"E o `#946`: *a peca 2 NAO era acrescentar dois nomes a lista — *era
   > ### substituir **DOZE** comparacoes literais por **predicados**."***
   */
const FILTROS_DA_BIBLIOTECA = ["todas", "curtidas", "baixadasLocal", "baixadasNuvem"];
const ROTULO_DO_FILTRO = {
  todas: "Todas",
  curtidas: "Curtidas",
  baixadasLocal: "Baixadas local",
  baixadasNuvem: "Baixadas em nuvem",
};
/* ===========================================================================
   O NOME — e a colisao que o `node --check` pegou
   ===========================================================================
   **Eu escrevi `let libraryFilter = "todas"` — e o arquivo JA tinha, na
   linha 134:**

       const libraryFilter = byId("library-filter");     // <<< o BOTAO

   > ***`SyntaxError: Identifier 'libraryFilter' has already been declared`***
   >
   > *E ele nao colidiu com outra variavel de ESTADO: colidiu com um **elemento
   > do DOM**. Sao coisas diferentes com o mesmo nome — *e o nome dizia "filtro"
   > para as duas, o que e metade da confusao.*

   **O nome novo diz o que ele E:** um **modo** da biblioteca, e nao o botao que
   o troca. *E `modoDaBiblioteca` nao colide com nada.*

   > ***Foi o mesmo erro do `let appServer` duplicado no `main.mjs`, e o mesmo
   > instrumento pegou: o `node --check`.*** *A suite nao ve — ela nao carrega o
   > `app.js`, que e codigo de navegador.*
   */
let modoDaBiblioteca = "todas";
/* ===========================================================================
   OS PREDICADOS — *e o `#947`: o padrao certo JA EXISTIA, para UM dos casos*
   ===========================================================================
   ***Antes havia **tres** nomes, e **doze** leitores a comparar com `"baixadas"`.***

       const estaNoModoBaixadas = () => modoDaBiblioteca === "baixadas";

   > ### ***"E o `#949`: *os doze leitores sao **tres familias** — *a A quer o
   > ### **conjunto**, *a B quer o **texto**, *a C quer o **ciclo**."***

   > ### ***"E o `#967`: *e dos doze, **sete** mencionam `"baixadas"`."***

   ***Agora sao **tres** predicados, e cada um diz o que E — *nao com que string
   se parece.*** *E o nome antigo mantem-se, porque ha pontos que perguntam
   «estou em algum modo de baixadas?», e essa pergunta continua a fazer sentido.*
   =========================================================================== */
const estaNoModoBaixadasLocal = () => modoDaBiblioteca === "baixadasLocal";
const estaNoModoBaixadasNuvem = () => modoDaBiblioteca === "baixadasNuvem";
/* «Estou a ver baixadas?» — *os dois modos, com uma pergunta so.* */
const estaNoModoBaixadas = () => estaNoModoBaixadasLocal() || estaNoModoBaixadasNuvem();
let playingBlobUrl = null;
const playbackGate = createPlaybackRequestGate();
let pendingTrack = null;
let audioRequest = null;
let restoredPlayback = null;
let restorePositionListener = null;
const pendingDownloads = new Set();
const downloadQueue = createDownloadQueue();

const byId = (id) => document.querySelector(`#${id}`);
const views = {
  home: byId("home-view"),
  search: byId("search-view"),
  library: byId("library-view"),
  playlist: byId("playlist-view"),
  history: byId("history-view"),
  collection: byId("collection-view")
};
const input = byId("search-input");
const searchClearBtn = byId("search-clear");
const form = byId("search-form");
const categoryNav = byId("category-nav");
const platformNav = byId("platform-nav");
const catalogLinks = byId("catalog-links");
const resultsContent = byId("results-content");
const resultsRegion = byId("results");
const frequencyRail = byId("frequency-rail");
const recentSection = byId("recent-section");
const recentList = byId("recent-list");
const clearRecent = byId("clear-recent");
const sourceStatus = byId("source-status");
function sincronizarTituloSourceStatus() {
  if (!sourceStatus) return;
  const texto = String(sourceStatus.textContent ?? "").trim();
  if (sourceStatus.title !== texto) {
    sourceStatus.title = texto;
  }
}
sincronizarTituloSourceStatus();
if (sourceStatus && typeof MutationObserver === "function") {
  const observadorSourceStatus = new MutationObserver(() => {
    sincronizarTituloSourceStatus();
  });
  observadorSourceStatus.observe(sourceStatus, {
    childList: true,
    characterData: true,
    subtree: true,
  });
}
const installButton = byId("install-app");
const favoriteCount = byId("favorite-count");
// ===========================================================================
// O `#1760` — *e o `sidebarLikedCount` SAIU: *o no que ele apanhava ja nao existe*
// ===========================================================================
// ***Era `byId("sidebar-liked-count")`*** *— *o `<b>` **dentro** do `<small>`.*
// *E o `#1753` fez o `<small>` inteiro ser escrito pelo JS — *e o
// `textContent` do pai **apaga os filhos** *— *e aquele `<b>` deixou de existir.*
//
// > ### ***"E o `#1758`: *o `byId` passou a devolver `null` — *e o escritor
// > ### ficou agarrado a um no **destacado**."***
//
// > ### ***"E o `#1759`: *escrever num no destacado **nao estoura** — *e
// > ### **nao faz nada** — *e e o `#107`: *um no solto nao faz barulho."***
//
// ***E o `#176`: *o `id` fica num sitio so*** *— *no `<small>`, *que e quem o
// JS escreve.*
// ===========================================================================
// ***E o `#1753`: *o `<small>` inteiro — *para o **par** «N faixa(s)» ser escrito
// pelo JS, *e nao ficar a palavra fixa no HTML.***
const sidebarLikedMeta = byId("sidebar-liked-meta");
const sidebarFavorites = byId("sidebar-favorites");
// ===========================================================================
// 2026-10-27 — A ZONA DE «SOLTAR FORA» E' A SECCAO INTEIRA, NAO A LISTA
// ===========================================================================
// ***MEDIDO: a lista tem `h=112` e os itens ocupam `112` — *vazio: ZERO.***
// *E ha' **337px** abaixo da lista que nao aceitavam nada.*
//
// *O operador:* ***«vai que o usuario quer puxar e por mais pra baixo e acabar
// nao vendo a aba de selecao tracejada».***
//
// *A cura: a zona passa a ser a `.sidebar-library` — *o cabecalho, a lista e o
// vazio abaixo.* *A moldura desenha-se nela inteira, por isso ve-se sempre,
// mesmo a puxar para baixo.*
// ===========================================================================
const sidebarLibrary = document.querySelector(".sidebar-library");
const libraryContent = byId("library-content");
const librarySummary = byId("library-summary");
const libraryFilter = byId("library-filter");
const librarySort = byId("library-sort");
const libraryListView = byId("library-list-view");
const libraryGridView = byId("library-grid-view");
const offlineFilter = byId("offline-filter");
const offlineSummary = byId("offline-summary");
const playerDownload = byId("player-download");
const playlistList = byId("playlist-list");
const playlistCreate = byId("playlist-create");
const playlistTracks = byId("playlist-tracks");
const playlistArt = byId("playlist-art");
const playlistKind = byId("playlist-kind");
const playlistTitle = byId("playlist-title");
const playlistSummary = byId("playlist-summary");
const playlistPlay = byId("playlist-play");
const playlistRename = byId("playlist-rename");
// O DIALOGO PROPRIO de renomear. **O `window.prompt` saiu** — ele nao existe em
// PWA no celular e o Electron o bloqueia, e o `null` que ele devolve nesse caso
// e indistinguivel de "o usuario cancelou".
const playlistRenameDialog = byId("playlist-rename-dialog");
const playlistRenameDialogTitle = byId("playlist-rename-dialog-title");
const playlistRenameForm = byId("playlist-rename-form");
const playlistRenameInput = byId("playlist-rename-input");
const playlistRenameStatus = byId("playlist-rename-status");
const playlistRenameClose = byId("playlist-rename-close");
const playlistDelete = byId("playlist-delete");
const historyContent = byId("history-content");
const historySummary = byId("history-summary");
const historyStats = byId("history-stats");
const clearHistory = byId("clear-history");
const collectionContent = byId("collection-content");
const weeklyGrid = byId("weekly-grid");
const featuredArt = byId("featured-art");
const playFeatured = byId("play-featured");
const desktopVersion = byId("desktop-version");
const playerDock = byId("player-dock");

// ***O MAPA `id -> item`.***
// *O `qol-celular.mjs` devolve so' o `data-item-id` do elemento. Para chamar
// o `openTrackMenu(event, item)` e' preciso o **item inteiro** (o objecto com
// `videoId`, `streamUrl`, ...). Este mapa preenche-se onde as listas sao
// desenhadas — *ver `registarItens()` abaixo.*
const itensPorId = new Map();

function registarItens(itens) {
  for (const item of itens ?? []) {
    const chave = item?.id ?? item?.videoId ?? item?.externalId ?? null;
    if (chave) itensPorId.set(String(chave), item);
  }
}
const playerArt = byId("player-art");
const playerTitle = byId("player-title");
const playerArtist = byId("player-artist");
const playerToggle = byId("player-toggle");
const playerPrevious = byId("player-previous");
const playerNext = byId("player-next");
const playerShuffle = byId("player-shuffle");
const playerRepeat = byId("player-repeat");
const playerFavorite = byId("player-favorite");
const playerProgress = byId("player-progress");
const playerCurrent = byId("player-current");
const playerDuration = byId("player-duration");

// ===========================================================================
// O `#108` — *o preenchimento da barra, num sitio SO*
// ===========================================================================
// ***O operador, na decima lista, com a imagem 7:***
//
// > ### ***"cade a barra de quanto am usica ja foi so tem o ponto aquela cor
// > ### de carregamento que tinha antes nao ta aqui"***
//
// ---------------------------------------------------------------------------
// E A CAUSA: *uma correccao que so existia num motor*
// ---------------------------------------------------------------------------
//     FIREFOX .... `::-moz-range-progress { background: var(--brand) }`  ** tem **
//     WEBKIT ..... `::-webkit-slider-progress` ** NAO EXISTE **
//
// > ### ***"Logo no Chrome e no Electron a faixa era `var(--soft)` **uniforme**,
// > ### *e so o polegar marcava a posicao."***
//
// ***E a resposta esta no `swiftify`, no `qml/components/SeekBar.qml`: la o
// preenchimento nao e uma pseudo-classe, *e uma **fraccao pintada**.***
//
// ---------------------------------------------------------------------------
// E SAO **SETE** SITIOS QUE ESCREVEM O `value` — *e por isso esta funcao existe*
// ---------------------------------------------------------------------------
// ***MEDIDO em 23/10/2026, com o `grep`:***
//
//     `playerProgress.value = ` ....... ** 7 ocorrencias **
//
// > ### ***"Logo escrever o `--progresso` ao lado de **cada uma** seria a
// > ### sexta vez que eu corrijo uma e esqueço as outras."***
//
// > ### ***"E e a regra do cofre: *«ha N ocorrencias» — *conta-las, *e dar-lhes
// > ### **um** sitio."***
// ===========================================================================
const playerWaveform = byId("player-waveform");
const vtrWaveform = byId("vtr-waveform");
const playerGleam = byId("player-gleam");
const sleepTimerStatus = byId("sleep-timer-status");
const eqDspEfeitos = byId("eq-dsp-efeitos");

const playerHoverTime = byId("player-hover-time");
const vtrHoverTime = byId("vtr-hover-time");
const playerAudioBadge = byId("player-audio-badge");
const abLoopBtnA = byId("ab-loop-a");
const abLoopBtnB = byId("ab-loop-b");
const abLoopBtnClear = byId("ab-loop-clear");
const abLoopStatus = byId("ab-loop-status");
const skipSilenceToggle = byId("skip-silence-toggle");
const lyricsCopyButton = byId("lyrics-copy");
const smartPlaylistsHost = byId("smart-playlists-host");
const bloqueadosHost = byId("bloqueados-host");
const prefAuraCapa = byId("pref-aura-capa");
const vtrCenaToggle = byId("vtr-cena-toggle");
const commandPaletteToggle = byId("command-palette-toggle");
const commandPaletteDialog = byId("command-palette");

const loopAB = criarLoopAB();
const SKIP_SILENCE_KEY = "roquetify:skip-silence";
let skipSilenceEnabled = readStored(SKIP_SILENCE_KEY, false) === true;
let jaPulouSilencioNaFaixa = false;
let bloqueiosEstado = carregarBloqueios(localStorage);
let queueBeforeShuffle = null;
let auraCapaAtiva = carregarPreferenciaAura(localStorage);
let cenaVitrineAtual = lerCenaVitrine(localStorage);
let fadeDeSono = null;
let paletaDeComandos = null;
let waveformHoverFracao = null;
let silencioPcmBuffer = null;

// Onda 5 — refs e estado declarados no topo para evitar TDZ em funcoes hoistadas
const TEMPO_PITCH_KEY = "roquetify:tempo-pitch";
const vtrEstudioToggle = byId("vtr-estudio-toggle");
const vtrEstudioCard = byId("vtr-estudio-card");
const vtrEqCanvas = byId("vtr-eq-canvas");
const vtrEqPreset = byId("vtr-eq-preset");
const vtrEqPower = byId("vtr-eq-power");
const vtrEqBands = byId("vtr-eq-bands");
const vtrTempoSlider = byId("vtr-tempo-slider");
const vtrTempoValor = byId("vtr-tempo-valor");
const vtrTempoReset = byId("vtr-tempo-reset");
const vtrPreservesPitch = byId("vtr-preserves-pitch");
const toolsPreservesPitch = byId("tools-preserves-pitch");
const vtrVolume = byId("vtr-volume");
const lyricsExportLrc = byId("lyrics-export-lrc");
const eqSinkWrap = byId("eq-sink-wrap");
const eqOutputDevice = byId("eq-output-device");

let tempoPitchEstado = normalizarTempoETom(readStored(TEMPO_PITCH_KEY, { velocidade: 1, manterTomOriginal: true }));
let vtrEstudioRafId = 0;
let vtrEstudioUltimoMs = 0;
let tokenFilaContextual = 0;
let ordemDeEntradaDaFila = [];

const ONDA_INTERVALO_DESENHO_MS = 32;
let waveformBarrasAtual = gerarWaveformDaFaixa("roquetify", 48);
let waveformFracaoAtual = 0;
let ondaFaseAtual = 0;
let ondaAmplitudeAtual = 0;
let ondaRafId = 0;
let ondaUltimoMs = 0;
let ondaUltimoDesenhoMs = 0;
let corMarcaCache = "";
const dimensoesWaveformCache = new WeakMap();

function lerCorMarcaCacheada() {
  if (!corMarcaCache) {
    corMarcaCache = (getComputedStyle?.(document.documentElement)?.getPropertyValue("--brand") || "").trim() || "#1ed760";
  }
  return corMarcaCache;
}

function invalidarDimensoesWaveform() {
  if (playerWaveform) dimensoesWaveformCache.delete(playerWaveform);
  if (vtrWaveform) dimensoesWaveformCache.delete(vtrWaveform);
}

let duracaoDoGiroCacheS = 0;

if (document.documentElement && typeof MutationObserver === "function") {
  const observadorCorMarca = new MutationObserver(() => {
    corMarcaCache = "";
    duracaoDoGiroCacheS = 0;
    if (!ondaRafId) pintarWaveforms();
  });
  observadorCorMarca.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style", "data-theme", "class"],
  });
}

if (typeof globalThis.ResizeObserver === "function") {
  const observadorWaveforms = new globalThis.ResizeObserver((entradas) => {
    for (const entrada of entradas) {
      const cr = entrada.contentRect;
      const largura = Math.round(cr?.width ?? entrada.target?.clientWidth ?? 0);
      const altura = Math.round(cr?.height ?? entrada.target?.clientHeight ?? 0);
      dimensoesWaveformCache.set(entrada.target, { largura, altura });
    }
    sincronizarAnimacaoDaBarraOndulada();
  });
  if (playerWaveform) observadorWaveforms.observe(playerWaveform);
  if (vtrWaveform) observadorWaveforms.observe(vtrWaveform);
}

function vitrineAbertaSemTdz() {
  try {
    if (typeof vitrineEstaAbertaAgora === "function") return vitrineEstaAbertaAgora();
  } catch { /* antes da inicializacao da vitrine */ }
  const vtrNodo = byId("vitrine");
  return Boolean(vtrNodo && !vtrNodo.hidden);
}

function seekPendenteSemTdz() {
  try {
    return Boolean(seekController?.pending);
  } catch {
    return false;
  }
}

function obterCanvasWaveformAtivo() {
  return vitrineAbertaSemTdz() ? vtrWaveform : playerWaveform;
}

function canvasWaveformTemAreaVisivel(canvas) {
  if (!canvas) return false;
  const cache = dimensoesWaveformCache.get(canvas);
  if (cache) return cache.largura > 0 && cache.altura > 0;
  const largura = Number(canvas.clientWidth ?? canvas.width) || 0;
  const altura = Number(canvas.clientHeight ?? canvas.height) || 0;
  dimensoesWaveformCache.set(canvas, { largura, altura });
  return largura > 0 && altura > 0;
}

function pintarWaveformNoCanvas(canvas, _barras, fracao) {
  if (!canvas || typeof canvas.getContext !== "function") return;
  if (!canvasWaveformTemAreaVisivel(canvas)) return;
  const tema = document.documentElement?.dataset?.theme ?? "";
  const temaClaro = tema === "hazy" || tema === "paper" || tema === "mint";
  const corMarca = lerCorMarcaCacheada();
  const f = Math.max(0, Math.min(1, Number(fracao) || 0));

  const estLoop = loopAB.estado();
  const durAtual = typeof activeDuration === "function" ? Number(activeDuration()) : 0;
  const temLoopNaBarra = estLoop.a !== null && Number.isFinite(durAtual) && durAtual > 0;
  const fA = temLoopNaBarra ? Math.max(0, Math.min(1, estLoop.a / durAtual)) : null;
  const fB = temLoopNaBarra && estLoop.b !== null ? Math.max(0, Math.min(1, estLoop.b / durAtual)) : null;
  const fHover = typeof waveformHoverFracao === "number" ? Math.max(0, Math.min(1, waveformHoverFracao)) : null;
  const variante = canvas === vtrWaveform
    ? "vitrine"
    : (document.body?.classList?.contains("is-mini-player") ? "mini" : "dock");

  desenharBarraOndulada(canvas, {
    progresso: f,
    fase: ondaFaseAtual,
    amplitude: ondaAmplitudeAtual,
    corMarca,
    temaClaro,
    hoverRatio: fHover,
    loopA: fA,
    loopB: fB,
    variante,
  });
}

function sincronizarAnimacaoDaBarraOndulada() {
  const alvoCanvas = obterCanvasWaveformAtivo();
  if (!alvoCanvas || !canvasWaveformTemAreaVisivel(alvoCanvas)) {
    if (ondaRafId) {
      cancelAnimationFrame(ondaRafId);
      ondaRafId = 0;
    }
    return;
  }
  const reduzido = typeof movimentoReduzido === "function" && movimentoReduzido();
  const tocando = document.body?.classList?.contains("is-tocando") === true && !document.hidden && !reduzido;
  if (reduzido) {
    if (ondaRafId) {
      cancelAnimationFrame(ondaRafId);
      ondaRafId = 0;
    }
    ondaAmplitudeAtual = 0;
    pintarWaveforms();
    return;
  }
  if (!tocando && ondaAmplitudeAtual <= 0.015) {
    if (ondaRafId) {
      cancelAnimationFrame(ondaRafId);
      ondaRafId = 0;
    }
    ondaAmplitudeAtual = 0;
    pintarWaveforms();
    return;
  }
  if (ondaRafId || typeof requestAnimationFrame !== "function") return;
  ondaUltimoMs = performance.now();
  ondaUltimoDesenhoMs = 0;
  const passoOnda = (agora) => {
    const canvasVisivel = obterCanvasWaveformAtivo();
    if (!canvasVisivel || !canvasWaveformTemAreaVisivel(canvasVisivel)) {
      ondaRafId = 0;
      return;
    }
    if (ondaUltimoDesenhoMs && (agora - ondaUltimoDesenhoMs) < ONDA_INTERVALO_DESENHO_MS) {
      ondaRafId = requestAnimationFrame(passoOnda);
      return;
    }
    const dt = Math.min(0.08, Math.max(0.004, (agora - ondaUltimoMs) / 1000));
    ondaUltimoMs = agora;
    ondaUltimoDesenhoMs = agora;
    const alvo = (document.body?.classList?.contains("is-tocando") === true && !document.hidden && !(typeof movimentoReduzido === "function" && movimentoReduzido())) ? 1 : 0;
    ondaAmplitudeAtual += (alvo - ondaAmplitudeAtual) * Math.min(1, dt * 8.5);
    if (ondaAmplitudeAtual > 0.015) {
      ondaFaseAtual = (ondaFaseAtual + dt * 3.1) % (Math.PI * 200);
    }
    pintarWaveforms();
    if (alvo === 0 && ondaAmplitudeAtual <= 0.015) {
      ondaAmplitudeAtual = 0;
      ondaRafId = 0;
      pintarWaveforms();
      return;
    }
    ondaRafId = requestAnimationFrame(passoOnda);
  };
  ondaRafId = requestAnimationFrame(passoOnda);
}

function pintarWaveforms(fracao = waveformFracaoAtual) {
  waveformFracaoAtual = Math.max(0, Math.min(1, Number(fracao) || 0));
  const alvo = obterCanvasWaveformAtivo();
  if (!alvo || !canvasWaveformTemAreaVisivel(alvo)) return;
  pintarWaveformNoCanvas(alvo, waveformBarrasAtual, waveformFracaoAtual);
}

function atualizarWaveformDaFaixa(item) {
  const semente = `${item?.id ?? ""}|${item?.name ?? item?.title ?? "roquetify"}|${item?.creator ?? ""}`;
  waveformBarrasAtual = gerarWaveformDaFaixa(semente, 48);
  pintarWaveforms(waveformFracaoAtual);
}

let gleamRafId = 0;
let gleamInicioMs = 0;
function atualizarGleamDoDock(carregando) {
  if (!playerGleam) return;
  if (!carregando) {
    if (gleamRafId) {
      cancelAnimationFrame(gleamRafId);
      gleamRafId = 0;
    }
    playerGleam.hidden = true;
    return;
  }
  playerGleam.hidden = false;
  if (movimentoReduzido() || typeof requestAnimationFrame !== "function") {
    playerGleam.style.setProperty("--gleam-x", "0.5");
    playerGleam.style.setProperty("--gleam-opacidade", "0.75");
    return;
  }
  if (gleamRafId) return;
  gleamInicioMs = performance.now();
  const passo = (agora) => {
    if (playerGleam.hidden) {
      gleamRafId = 0;
      return;
    }
    const t = (agora - gleamInicioMs) / 1000;
    const pos = posicaoDoBrilho(t);
    const opacidade = 0.35 + 0.65 * brilhoEm(0.5, pos);
    playerGleam.style.setProperty("--gleam-x", pos.toFixed(4));
    playerGleam.style.setProperty("--gleam-opacidade", opacidade.toFixed(3));
    gleamRafId = requestAnimationFrame(passo);
  };
  gleamRafId = requestAnimationFrame(passo);
}

function definirProgresso(valor) {
  if (!playerProgress) return;
  const v = String(valor);
  playerProgress.value = v;
  // **E a fracao, limitada a `0..100`** - *porque `value` fora do intervalo
  // faz o `range` recusar o valor, *e o gradiente ficaria com a paragem errada.*
  const n = Number(v);
  const fracao = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
  playerProgress.style.setProperty("--progresso", `${fracao}%`);
  const novaFracao = fracao / 100;
  waveformFracaoAtual = novaFracao;
  if (ondaRafId !== 0 && !seekPendenteSemTdz()) return;
  pintarWaveforms(novaFracao);
}

const playerVolume = byId("player-volume");
const playerSource = byId("player-source");
const lyricsToggle = byId("lyrics-toggle");
const playbackSpeed = byId("playback-speed");
const sleepTimer = byId("sleep-timer");
const miniPlayerToggle = byId("mini-player-toggle");
const queueToggle = byId("queue-toggle");
const queuePanel = byId("queue-panel");
const queueClose = byId("queue-close");
const queueClear = byId("queue-clear");
const queueSortBy = byId("queue-sort-by");
const queueSortUpcoming = byId("queue-sort-upcoming");
const eqToggle = byId("eq-toggle");
const eqPanel = byId("eq-panel");
const eqClose = byId("eq-close");
const eqAtivo = byId("eq-ativo");
const eqPreset = byId("eq-preset");
const eqBandas = byId("eq-bandas");
const eqStatus = byId("eq-status");
const eqReset = byId("eq-reset");
const queueList = byId("queue-list");
const lyricsPanel = byId("lyrics-panel");
const lyricsClose = byId("lyrics-close");
const lyricsStatus = byId("lyrics-status");
// A VITRINE. Os elementos existem sempre; o container nasce `hidden`.
const vitrineEl = byId("vitrine");
const vitrineToggle = byId("vitrine-toggle");
const vitrineClose = byId("vitrine-close");
const vitrineCapa = byId("vitrine-capa");
// ===========================================================================
// 2026-10-26 — O ARO: *o elemento que tem o recorte, e que NAO gira*
// ===========================================================================
// ***Ele existe porque o `clip-path` e a `animation` nao podem viver no mesmo
// elemento*** — *um `clip-path` roda com o elemento, e o recorte da capa tem de
// coincidir com o anel, que nao roda.*
//
//     `.vitrine-capa-aro`  ... o `clip-path`.   **Fica.**
//     `.vitrine-capa` ...... a arte.            **Gira.**
//
// **E e' ele que o `ResizeObserver` vigia**, *e nao a `<img>`: um elemento a
// rodar tem um `rect` novo a cada quadro, e observá-lo daria um ciclo.*
const aroDaCapa = vitrineCapa?.closest(".vitrine-capa-aro") ?? null;
// **E o `.vitrine-disco`** — *o pai comum, e' ele que o canvas mede.*
// ***E' dele que sai o `menor` das duas ondas*** *(ver `aplicarORecorteDaCapa`):
// *uma so' medida para o recorte e para o anel, senao eles discordam.*
const discoDoAro = aroDaCapa?.parentElement ?? null;
const vitrineFundoCapa = byId("vitrine-fundo-capa");
const vitrineTitle = byId("vitrine-title");
const vitrineArtista = byId("vitrine-artista");
const vitrineFonte = byId("vitrine-fonte");
const vitrineLetra = byId("vitrine-letra");
const vitrineFila = byId("vitrine-fila");
// ===========================================================================
// O TRANSPORTE DA VITRINE - o pedido que o operador fez DUAS vezes
// ===========================================================================
// **Ele disse, literalmente:**
//
//     "tbm nao ta tendo como pausar a musica se tiver na vitrine
//      nem a barra de tempo da musica para poder mudar pelo tempo ne"
//
// **MEDIDO, com a sonda: SETE controles NAO EXISTIAM na vitrine.** *Nao era
// "escondido" - nao existia.* A vitrine tomava a tela inteira e nao tinha como
// pausar.
//
// ---------------------------------------------------------------------------
// E SAO CONTROLES PROPRIOS, e nao os do dock reaproveitados
// ---------------------------------------------------------------------------
// *O `#player-dock` esta FORA da vitrine, e a vitrine cobre a tela. Entao os
// dois conjuntos precisam existir - **`id` e unico por documento.***
//
// > ***A ligacao e pelo ESTADO, e nao pelo elemento:*** *quem pinta o play de um
// > pinta o do outro. **Um estado, dois desenhos.***
const vtrPlay = byId("vtr-play");
const vtrAnterior = byId("vtr-anterior");
const vtrProximo = byId("vtr-proximo");
const vtrDecorrido = byId("vtr-decorrido");
const vtrDuracao = byId("vtr-duracao");
const vtrProgresso = byId("vtr-progresso");
// *2026-10-28 — o `vtrTransporte` saiu: o `#vtr-transporte` existe no HTML mas
// nenhum codigo o lia.* *Capturado e nunca usado — *o `ponytail`, degrau 1.*

/**
 * Pinta o botao de play do par (dock e vitrine) a partir de UM estado.
 *
 * ***E a razao de existir:*** *o `mostrarIcone` pinta um botao so. Com dois
 * botoes para o mesmo estado, pintar um e esquecer o outro produziria **dois
 * desenhos discordando** - *o defeito mais recorrente deste projeto.*
 */
function pintarOPlayDeTodos(nomeDoIcone, rotulo) {
  for (const botao of [playerToggle, vtrPlay]) {
    if (!botao) continue;
    mostrarIcone(botao, nomeDoIcone);
    botao.setAttribute("aria-label", rotulo);
  }
}
const lyricsContent = byId("lyrics-content");
const lyricsOffsetDisplay = byId("lyrics-offset");
const lyricsFollowButton = byId("lyrics-follow");
const trackContextMenu = byId("track-context-menu");
const toast = byId("toast");
const historyBack = byId("history-back");
const historyForward = byId("history-forward");
const audio = byId("audio-player");
const sourceSettings = byId("source-settings");
// ===========================================================================
// 2026-10-29 — A BUSCA EXPANDIDA: o botao, o estado, e o que ele muda
// ===========================================================================
// *O operador:* ***«um botao que ativa a busca expandida — possibilita achar
// aquelas musicas muito longas e outras aleatorias, exemplo «LOFI 3 HORAS
// ESTUDO BRASIL»».***
//
// ***E a correccao que ele fez ao meu plano:***
//
// > ### ***«essa regra nao e obrigatoria, pois posso estar a procurar um lofi
// > ### curto mas que nao seja especificamente uma faixa musical normal»***
//
// *Logo **nao ha filtro de duracao**.* *O que muda e' **uma coisa so'**:*
//
//     desligada ... o server pede ao YouTube `${query} music`  (so' faixas)
//     ligada ...... o server pede ao YouTube `${query}`        (videos: 3h, loop, gravacao)
//
// *O estado vive no `localStorage`, como o formato de audio e o modo de
// download — *e `aria-pressed` e' a fonte da verdade do desenho.*
const buscaExpandida = byId("busca-expandida");
const BUSCA_EXPANDIDA_KEY = "roquetify:busca-expandida";

/** *Le^ o estado guardado. `true` = ligada.* */
function buscaExpandidaLigada() {
  return readStored(BUSCA_EXPANDIDA_KEY, false) === true;
}

/** *Desenha o botao a partir do estado. *O CSS nao tem um `.ligado` paralelo.* */
function pintarBuscaExpandida() {
  if (!buscaExpandida) return;
  const ligada = buscaExpandidaLigada();
  buscaExpandida.setAttribute("aria-pressed", ligada ? "true" : "false");
}

buscaExpandida?.addEventListener("click", () => {
  const proximo = !buscaExpandidaLigada();
  writeStored(BUSCA_EXPANDIDA_KEY, proximo);
  pintarBuscaExpandida();
  // *Ligar/desligar muda o que a busca devolve — *limpa cache e refaz a busca sem cortar a musica.*
  remoteService.clear();
  ultimaBuscaCoalescida = null;
  buscaRunId += 1;
  notify(
    proximo
      ? "Busca expandida ativada: incluindo vídeos longos e mixes do YouTube."
      : "Busca expandida desativada."
  );
  const rota = String(location.hash || "");
  const escrito = String(input?.value ?? "").trim();
  if (!proximo && activeState.view === "search" && activeState.category === "videos") {
    const q = activeState.query || escrito;
    if (q) navigateSearch(q, "all");
    return;
  }
  if (rota.startsWith("#/search/")) {
    void runRoute();
  } else if (escrito.length >= 2) {
    clearTimeout(debounceTimer);
    navigateSearch(escrito, "all");
  }
});
globalThis.__roquetifyAlternarBuscaExpandida = () => buscaExpandida?.click();
pintarBuscaExpandida();

function sincronizarBotaoLimparBusca() {
  if (!searchClearBtn || !input) return;
  searchClearBtn.hidden = input.value.length === 0;
}

searchClearBtn?.addEventListener("click", () => {
  if (!input) return;
  clearTimeout(debounceTimer);
  input.value = "";
  delete document.body.dataset.busca;
  buscaRunId += 1;
  ultimaBuscaCoalescida = null;
  sincronizarBotaoLimparBusca();
  input.focus();
  if (activeState.view === "search") navigateSearch("", "all");
});
sincronizarBotaoLimparBusca();
// ===========================================================================
// 2026-10-28 — A PREFERENCIA DOS DOWNLOADS, e o botao da pasta
// ===========================================================================
// *O operador pediu as duas coisas juntas:* ***«escolher se quer baixar no local
// ou no cache»*** *e* ***«opcao de abrir a pasta dos downloads locais».***
//
// *O `<select>` das Preferencias define a **omissao**; *o menu de cada faixa pode
// escolher outro modo so' para aquela.*
// *O botao da pasta so' aparece **quando ha' ponte** — *no navegador nao existe
// pasta para abrir.*
// ===========================================================================
const downloadModo = byId("download-modo");
const downloadModoStatus = byId("download-modo-status");
const downloadFormato = byId("download-formato");
const downloadsAbrirPasta = byId("downloads-abrir-pasta");
const downloadsPastaNota = byId("downloads-pasta-nota");
const sourceAlternative = byId("source-alternative");
let alternativeTrack = null;
const sourceDialog = byId("source-dialog");
const sourceForm = byId("source-form");
const sourceDialogClose = byId("source-dialog-close");
const youtubeApiKey = byId("youtube-api-key");
const youtubeKeyRemove = byId("youtube-key-remove");
const youtubeKeyStatus = byId("youtube-key-status");
const youtubeStage = byId("youtube-stage");
const youtubeStageClose = byId("youtube-stage-close");
const spotifyStage = byId("spotify-stage");
const spotifyStageClose = byId("spotify-stage-close");
const spotifyLink = byId("spotify-link");
const spotifyLinkOpen = byId("spotify-link-open");
const spotifyLinkStatus = byId("spotify-link-status");

let activeController;
let debounceTimer;
let deferredInstall;
let currentTrack;
let featuredTrack;
let homeTracks = [];
let queueTracks = [];
// Guarda o id da faixa sendo ARRASTADA na fila. O `dragstart` grava, o `drop`
// le e limpa. Fica fora do `dataset` de proposito: o mesmo id precisa ser
// visivel no `dragover` de OUTRA linha, e o evento nao carrega o estado da
// origem de forma confiavel em todos os navegadores.
let filaArrastada = null;
let visiblePlayableTracks = [];
let accumulatedItems = [];
let shuffleEnabled = false;
let repeatMode = 0;
let lastEndedTrack = null;
let libraryView = "list";
let libraryQuery = "";
let librarySortMode = "recent";
let lyricsLines = [];
let lyricsTrackId = null;
let lyricsRequest;
let lyricsOffset = 0;
let lyricsFollow = true;
/* ===========================================================================
   A LETRA — uma PREFERENCIA, e nao um estado que se perde
   ===========================================================================
   **O OPERADOR DISSE, literalmente:**

       "nem sempre a pessoa vai querer as letras as vezes pode querer
        as vezes nao"

   **O que existia:** *o `#lyrics-toggle` **ja** abria e fechava o painel* —
   *mas **cada abertura do app** comecava com o painel fechado, e quem nao quer
   letra nenhuma tinha de fechar de novo, toda vez.*

   **E ha um segundo lado, que o pedido cobre e o codigo nao tinha:** *a
   **vitrine** tambem mostra letra — *e ela mostra **sempre**, sem botao.*

   > ***"Nem sempre a pessoa vai querer" vale para as DUAS telas.***

   ---------------------------------------------------------------------------
   OS TRES VALORES, e o mesmo padrao do filtro da biblioteca
   ---------------------------------------------------------------------------
       "auto"    o painel abre quando voce manda, e a vitrine mostra
       "sempre"  o painel abre SOZINHO ao tocar, e a vitrine mostra
       "nunca"   o painel nao abre, e a vitrine ESCONDE a letra

   **E o botao cicla pelos tres, com o rotulo dizendo em qual esta** — *o
   defeito que eu corrigi hoje no `#offline-filter` foi exatamente este: o
   rotulo que nao acompanhava o estado.*
   */
const CHAVE_DA_LETRA = "roquetify:letra:v1";
const MODOS_DA_LETRA = ["auto", "sempre", "nunca"];
const ROTULO_DA_LETRA = {
  auto: "Letra: sob demanda",
  sempre: "Letra: sempre",
  nunca: "Letra: desligada",
};
/* ===========================================================================
   O DISCO — a escolha do operador, e ela foi pedida DUAS vezes
   ===========================================================================
   **Pedido literal:** *"permitir a escolha do usuario se ele quer deixar o
   disco quadrado ou o disco redondo ou somente a capa"*

   **Os dois modos, e o `data-disco` no `body` governa os dois** — *seguindo o
   `document.body.dataset.mini` (`L4816`), que e o padrao que ja funciona.*

       redondo    a arte em circulo, girando — o vinil, com o furo no centro
       capa       parada, como e hoje                 (o padrao)

   ===========================================================================
   2026-10-26 — ***E O `quadrado` SAIU (o operador, com as palavras dele)***
   ===========================================================================

   > ### ***"cancela tudo desse quadrado, ficou muito ruim, deixa o quadrado
   > ### sem animaçoes quando decidir por somente a capa da musica na vitrine
   > ### ela nao tera efeitos somente havera efeitos se for disco"***

   ***E a regra que ele da' e' mais simples do que a que estava aqui:***

       `capa` ...... **sem efeitos nenhuns.** *A capa da musica, e mais nada.*
       `redondo` ... **o disco, e so' ele tem efeitos** — *o anel do espectro.*

   ---------------------------------------------------------------------------
   ***Porque e' que o `quadrado` nao podia funcionar***
   ---------------------------------------------------------------------------
   *Ele foi tentado tres vezes, e as tres falharam pela mesma razao de fundo:*
   **um quadrado dentro de um aro circular sobra sempre nos quatro cantos.**
   *Nao era um defeito de formula — era a figura.*

   *E o desenho que se tentou fazer (o espectro das quatro arestas) precisava
   de uma capa quadrada no meio para se ler; **e essa capa era ela propria o
   problema**, porque a arte do Spotify e' quadrada e o aro e' redondo.*

   > ### ***"Quando o desenho precisa de uma correccao para caber, e a***
   > ### ***correccao tem de desfazer outra coisa, o desenho esta' errado."***

   ***Removido por inteiro:*** *o modo, o modulo `visualizador-quadrado.mjs`,
   o `eixo` do `desenhar`, e o tecto medido.* **O `redondo` fica como estava.**
   */
const CHAVE_DO_DISCO = "roquetify:disco:v1";
const MODOS_DO_DISCO = ["capa", "redondo"];
const ROTULO_DO_DISCO = {
  capa: "Disco: só a capa",
  redondo: "Disco: redondo",
};
let modoDoDisco = (() => {
  try {
    const salvo = localStorage.getItem(CHAVE_DO_DISCO);
    return MODOS_DO_DISCO.includes(salvo) ? salvo : "capa";
  } catch {
    return "capa";
  }
})();
let modoDaLetra = (() => {
  try {
    const salvo = localStorage.getItem(CHAVE_DA_LETRA);
    return MODOS_DA_LETRA.includes(salvo) ? salvo : "auto";
  } catch {
    // **Um `localStorage` bloqueado nao pode derrubar o app** — *mesmo padrao
    // do `lerMiniPlayerSalvo`.*
    return "auto";
  }
})();
const letraQuerida = () => modoDaLetra !== "nunca";
let sleepTimeout;
let temporizadorDeSono = null;
let saveSessionTimer;
let lastSessionSecond = -1;
// ===========================================================================
// O MINI PLAYER — e o estado que nao sobrevivia ao fechar o app
// ===========================================================================
// O DEFEITO, relatado: *"o miniplayer esta quebrado"*. Medido:
//
//     let miniPlayerEnabled = false;      <- nasce FALSO, SEMPRE
//     miniPlayerEnabled = ...             <- so muda se alguem clicar
//
// **E ele nao era guardado em lugar nenhum** — nem na sessao, nem no
// `localStorage`. A cadeia da quebra:
//
//   1. o usuario liga o mini player -> janela 480x190, `alwaysOnTop`, e o
//      `body.is-mini-player` ligado;
//   2. **fecha o app.** O `main.mjs` guardava as medidas na memoria, e a
//      memoria morre com o processo;
//   3. reabre -> a janela nasce no tamanho padrao, **e o `miniPlayerEnabled`
//      volta a `false`** — entao o CSS nao aplica o layout de mini;
//   4. **a tela fica no meio do caminho:** ou janela pequena com layout de
//      desktop (se o tamanho foi restaurado pelo sistema), ou grande com
//      layout de mini.
//
// > *Um estado que so vive na memoria e um estado que o app esquece toda vez
// > que fecha — e o usuario nao pediu para esquecer.*
//
// **E e o MESMO defeito do EXE que abria duas janelas:** estado de sessao que
// ninguem guarda.
//
// A chave e propria, e nao a do canal IPC: `roquetify:mini-player`. *Reusar o
// nome de um canal para uma chave de armazenamento seria confundir duas coisas
// com vidas diferentes.*
const CHAVE_MINI_PLAYER = "roquetify:mini-player";

/** Le o que estava ligado da ultima vez. Qualquer coisa estranha vira `false`. */
function lerMiniPlayerSalvo() {
  try {
    return localStorage.getItem(CHAVE_MINI_PLAYER) === "1";
  } catch {
    // `localStorage` pode lancar em modo restrito. **O mini player e conforto,
    // e nao requisito** — entao falhar aqui nao pode derrubar o boot.
    return false;
  }
}

function salvarMiniPlayer(ligado) {
  try {
    localStorage.setItem(CHAVE_MINI_PLAYER, ligado ? "1" : "0");
  } catch { /* ver acima */ }
}

let miniPlayerEnabled = lerMiniPlayerSalvo();

const CHAVE_ORIGEM_MINI_VITRINE = "roquetify:mini-origem-vitrine:v1";

function normalizarOrigemMiniVitrine(bruto) {
  if (!bruto || typeof bruto !== "object") return null;
  const cenaBruta = typeof bruto.cena === "string" ? bruto.cena.trim() : "";
  return {
    aberta: Boolean(bruto.aberta),
    cena: ROTULOS_CENA_VITRINE[cenaBruta] ? cenaBruta : "padrao",
    estudio: Boolean(bruto.estudio),
  };
}

function lerOrigemMiniVitrine() {
  for (const armazem of [globalThis.sessionStorage, globalThis.localStorage]) {
    try {
      const texto = armazem?.getItem?.(CHAVE_ORIGEM_MINI_VITRINE);
      if (!texto) continue;
      const lido = normalizarOrigemMiniVitrine(JSON.parse(texto));
      if (lido) return lido;
    } catch { /* armazenamento indisponivel */ }
  }
  return null;
}

function salvarOrigemMiniVitrine(origem) {
  const norm = normalizarOrigemMiniVitrine(origem);
  miniPlayerOrigemVitrine = norm;
  const serializado = norm ? JSON.stringify(norm) : null;
  for (const armazem of [globalThis.sessionStorage, globalThis.localStorage]) {
    try {
      if (serializado) armazem?.setItem?.(CHAVE_ORIGEM_MINI_VITRINE, serializado);
      else armazem?.removeItem?.(CHAVE_ORIGEM_MINI_VITRINE);
    } catch { /* armazenamento indisponivel */ }
  }
}

let miniPlayerOrigemVitrine = lerOrigemMiniVitrine();
let idFaixaSelecionada = "";
let linhaFaixaSelecionada = null;
let audioAguardandoStream = false;
const animacoesMiniaturaPorLinha = new WeakMap();
const linhasComAnimacaoAtiva = new Set();
const SVG_NS_MINIATURA = "http://www.w3.org/2000/svg";
const DURACOES_EQ_MINIATURA_MS = [760, 920, 680, 840];
const ATRASOS_EQ_MINIATURA_MS = [0, 220, 410, 130];
let collectionRequest;
const collectionMemory = new Map();
// ===========================================================================
// O `#2636` — *e o feed da home passa a ter HORA, *nao um booleano eterno*
// ===========================================================================
// ***O defeito, *medido:*** *o `homeLoaded` nascia `false`, *virava `true` na
// primeira carga (`L3132`)* *e **nunca** voltava atras. *Logo o `renderHome`
// saia em `if (homeLoaded) return` *(`L3096`)* *para sempre* — *e a home ficava
// congelada no que veio no arranque. *E' o que o operador reportou:*
// *«nosso app atual nao atualiza as musicas em rotacao».*
//
// ***E eu tinha dito que o cache do SERVIDOR tambem nao expirava. *E' FALSO***
// *(`#2635`):* *o `API_TTL` e' `5 min` (`server.mjs` `L89`) *e o `cachedValue`
// (`L321`) usa-o por omissao. *O servidor **nao precisa de ser tocado**.
//
// > ### ***"E a JANELA tem de ser MAIOR que os `5 min` do servidor** — *senao o
// > ### cliente pede, *o servidor devolve o mesmo, *e o pedido foi **em vao**."***
//
// ***E os `30 min` sao ESCOLHA MINHA, *nao medida:*** *eu **nao** medi o Spotify
// a mudar de seccoes *— *logo **nao** afirmo que ele roda a cada `30 min`.
// *O que eu **sei** e' que `30 > 5`, *que e' a unica condicao que eu posso provar.
// ===========================================================================
const JANELA_DO_FEED = 30 * 60 * 1000;
/** Quando o feed foi carregado pela ultima vez. `0` = nunca. */
let homeCarregadoEm = 0;
/** O feed esta' velho o bastante para valer um pedido novo? */
function oFeedVenceu() {
  if (!homeCarregadoEm) return true;
  return Date.now() - homeCarregadoEm >= JANELA_DO_FEED;
}

// ===========================================================================
// O `#2640` — *e a fatia do feed DESLOCA-SE com a janela*
// ===========================================================================
// ***O defeito:*** *o `weeklyGrid` recebia `homeTracks.slice(0, 12)` *e o
// destaque era `homeTracks[0]` *— *ou seja, *sempre os **mesmos 12** e sempre o
// **mesmo** destaque. *MEDIDO (`#2629`):* *o `homeTracks[0]` do chart do Deezer
// e' **«Pós (Ao Vivo)»/Felipe e Rodrigo**.
//
// *Logo, *mesmo com o feed a actualizar (`#2636`), *«Em rotacao» **nao rodava**
// *— *porque eu lia sempre o **comeco** dele.
//
// > ### ***"E o `#2640`: *o deslocamento muda com a **janela** — *e o
// > ### `% total` e' o que o faz **caber** no feed: *sem ele, *com um feed de
// > ### `20`, *passadas algumas janelas o `slice` devolveria **vazio**."***
// ===========================================================================
/** O deslocamento da fatia nesta janela. Muda a cada `JANELA_DO_FEED`. */
function deslocamentoDaRotacao(total) {
  if (!total || total <= 0) return 0;
  return Math.floor(Date.now() / JANELA_DO_FEED) % total;
}

/**
 * Uma fatia **circular** — *e nao um `slice` que pode vir vazio.
 *
 * `slice` simples devolveria menos itens (ou nenhum) quando o deslocamento se
 * aproxima do fim. A volta ao inicio mantem a fatia **sempre cheia**, e e' o
 * que faz a rotacao continuar apos muitas janelas.
 */
function fatiaCircular(lista, inicio, quantos) {
  const total = Array.isArray(lista) ? lista.length : 0;
  if (!total) return [];
  const n = Math.min(quantos, total);
  const saida = [];
  for (let i = 0; i < n; i++) saida.push(lista[(inicio + i) % total]);
  return saida;
}
// Verdadeiro enquanto o feed está em voo. Impede que o segundo renderHome
// do boot (disparado pela resposta de /api/providers) refaça a busca externa.
let homeLoading = false;
let activeState = { view: "home", query: "", category: "all", sources: [], offset: 0 };
let localLibraryTracksCache = [];
let multiPlataformaAtivo = false;
let compatController;
let toastTimer;
let youtubePlayer;
let youtubePlayerReady;
let youtubeControllerReady;
let youtubeProgressTimer;
let spotifyController;
let spotifyPlayerReady;
let spotifyIframeApi;
let spotifyControllerReady;
let spotifyPlayback = { paused: true, position: 0, duration: 0 };

function readStored(key, fallback = []) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return value ?? fallback;
  } catch { return fallback; }
}

function writeStored(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function readRecent() { return readStored(RECENT_KEY); }
function readFavorites() { return readStored(FAVORITES_KEY); }
function isDownloaded(item) {
  if (!item?.id) return false;
  item = withRecordingChoice(item, recordingChoices.get(item));
  return downloadedTracks.some((saved) => matchesOfflineAudio(saved, item));
}

function updateDownloadUI() {
  const bytes = downloadedTracks.reduce((total, item) => total + item.offlineBytes, 0);
  offlineSummary.textContent = `${downloadedTracks.length} baixadas · ${(bytes / 1048576).toFixed(1)} MB`;
  if (pendingDownloads.size) offlineSummary.textContent += ` · ${pendingDownloads.size} na fila/baixando`;

  // =========================================================================
  // A PROVA NA PROPRIA TELA — *as duas contagens, *lado a lado*
  // =========================================================================
  // ***E foi ele que perguntou:*** *«os download ainda nao tive o veredito se
  // estao sendo baixados localmente ou no cache **e como vou saber** qual esta
  // sendo baixado local ou com cache».*
  //
  // ***E a resposta e esta linha:*** *o resumo passa a dizer **as duas
  // contagens** *— *quantas estao na **cache** e quantos **arquivos** estao na
  // pasta.*
  //
  //     ** `2 na cache · 1 em arquivo (Downloads)` **
  //
  // > ### ***"E o `#1058`: *e isto é a prova **na tela** *— *ele grava uma
  // > ### musica, *e o numero de arquivos **sobe** *— *e nao ha sonda nenhuma
  // > ### no meio."***
  //
  // > ### ***"E o `#1059`: *e no browser a ponte nao existe: *a parte dos
  // > ### arquivos **nao aparece** *— *e o silencio diz, *com verdade, *que
  // > ### ali nao ha pasta."***
  // =========================================================================
  if (offlineSummary) {
    const naCache = `${downloadedTracks.length} ${downloadedTracks.length === 1 ? "na cache" : "na cache"}`;
    offlineSummary.textContent = `${naCache} · ${(bytes / 1048576).toFixed(1)} MB`;
    if (pendingDownloads.size) offlineSummary.textContent += ` · ${pendingDownloads.size} na fila/baixando`;
    // ***E os arquivos — *so quando ha ponte.***
    if (globalThis.roquetifyDesktop?.listarDownloads) {
      const quantos = nomesNaPasta.length;
      offlineSummary.textContent +=
        ` · ${quantos} em arquivo ${quantos === 1 ? "em Downloads" : "em Downloads"}`;
    }
  }

  // -------------------------------------------------------------------------
  // POR QUE O BOTAO ESTA DESABILITADO (corrigido 2026-10-20)
  // -------------------------------------------------------------------------
  // ANTES: o botao era desabilitado para Spotify, YouTube, live e amostra, mas
  // o `title` dizia invariavelmente "Baixar faixa para ouvir offline". O
  // usuario clicava, nada acontecia, e nao havia explicacao em lugar nenhum.
  //
  // Pior: o resumo ao lado dizia "0 baixadas · 0.0 MB", como se o download
  // fosse possivel e simplesmente nao tivesse sido feito.
  //
  // AGORA: cada motivo de bloqueio tem a sua frase, e o resumo tambem diz que
  // a faixa atual nao e baixavel. Um botao desabilitado que explica o motivo
  // e melhor que um botao que mente sobre estar disponivel.
  //
  // O motivo e escolhido em ordem de especificidade: primeiro o que e
  // propriedade da faixa (live, amostra, fonte), depois o que e estado
  // transitorio (ja baixando).
  const motivo = (() => {
    if (!currentTrack) return null;
    if (currentTrack.isLive) return "Rádio ao vivo não pode ser baixada — não tem começo nem fim.";
    if (isPreviewOnly(currentTrack)) {
      return `Esta fonte entrega só ${previewSecondsFor(currentTrack)}s de amostra. `
        + "Baixar guardaria a amostra, não a música.";
    }
    if (isSpotifyTrack(currentTrack)) {
      return "O Spotify só libera amostra de 30s para este app — não há faixa inteira para baixar.";
    }
    if (isYouTubeTrack(currentTrack)) {
      return "A fonte do YouTube não entrega o arquivo, só a transmissão.";
    }
    if (pendingDownloads.has(currentTrack.id)) return "Esta faixa já está na fila de download.";
    return null;
  })();

  playerDownload.disabled = Boolean(motivo);
  // =====================================================================
    // O `textContent` VIRou `mostrarIcone` — porque agora sao SVG
    // =====================================================================
    // **Era:**
    //
    //     playerDownload.textContent = isDownloaded(...) ? "✓" : "⇩";
    //
    // > ***Dois caracteres que dependiam da FONTE ter o glifo.*** *E o
    // > operador viu o resultado: **"icones mal feitos"**.*
    //
    // **Agora o botao tem os DOIS `svg`, e o `mostrarIcone` escolhe qual
    // aparece** — *o mesmo caminho do play/pause, e pelo mesmo motivo:*
    // ***um `svg` nao depende de fonte.***
    const baixada = isDownloaded(currentTrack ?? {});
    mostrarIcone(playerDownload, baixada ? "baixada" : "baixar");

  if (motivo) {
    playerDownload.title = motivo;
    // O resumo muda junto: sem isso o "0 baixadas · 0.0 MB" ao lado continuava
    // sugerindo que era so questao de clicar.
    offlineSummary.textContent = `${downloadedTracks.length} baixadas · ${(bytes / 1048576).toFixed(1)} MB`;
    offlineSummary.title = motivo;
  } else {
    playerDownload.title = isDownloaded(currentTrack ?? {}) ? "Remover download desta faixa" : "Baixar faixa para ouvir offline";
    offlineSummary.title = "";
  }
  playerDownload.setAttribute("aria-label", playerDownload.title);
}

// ===========================================================================
// O `#976` — *e o «local» NAO vinha de lado nenhum: *agora vem da PASTA*
// ===========================================================================
// ***MEDIDO na ronda 364:*** *o modo «Baixadas local» mostrava **o conjunto das
// tres** *— *porque o `favorites` so conhecia a **nuvem** (`downloadedTracks`).*
//
// > ### ***"E o `#982`: *as duas vias sao **duas leituras** — *a cache
// > ### (`offlineAudio.list`) e a **pasta** (`listarDownloads`). *E as duas
// > ### tem de ser lidas **juntas**, *e nao uma de cada vez."***
//
// ***E `nomesNaPasta` guarda so os NOMES** *— *que e o que o `listarDownloads`
// devolve *— *e o cruzamento com a faixa e por nome de arquivo, *que o
// `salvarDownload` **ja devolveu** quando gravou.
//
// ***E no browser a ponte nao existe:*** *`nomesNaPasta` fica `[]`, *e o modo
// «local» diz — *com verdade — *que nao ha arquivos. *Nao ha aqui nenhum `0`
// que venha de `0x0`: *a pasta **nao existe** num browser, *e e isso que a
// lista vazia diz.*
// ===========================================================================
let nomesNaPasta = [];

// ===========================================================================
// E O `#991` — *o mapa `id -> nome do ficheiro`, *e a origem e o MAIN*
// ===========================================================================
// ***O `salvarDownload` devolve `{ ok, caminho, nome, pasta, bytes }` — *e o
// `nome` e **o unico nome que existe no disco**, *porque tem a extensao que o
// main decidiu a partir do `mimeType` real.*
//
// > ### ***"E o `#989`: *derivar o nome aqui era **adivinhar a extensao** —
// > ### *e o `#985`: *o renderer **nao guardava** o nome devolvido."***
//
// ***E este mapa e a ponte:*** *escreve-se quando o ficheiro e gravado, *le-se
// quando a biblioteca desenha.* *E a **pasta** continua a mandar: *se o nome
// guardado ja nao estiver la, *a marca cai (ver `localDaFaixa`).*
// ===========================================================================
const CHAVE_DOS_NOMES = "roquetify:downloads-locais";
function lerNomesLocais() {
  try {
    const bruto = JSON.parse(readStored(CHAVE_DOS_NOMES, "{}"));
    return bruto && typeof bruto === "object" && !Array.isArray(bruto) ? bruto : {};
  } catch { return {}; }
}
let nomesLocais = lerNomesLocais();
function guardarNomeLocal(id, nome) {
  if (!id || !nome) return;
  nomesLocais = { ...nomesLocais, [String(id)]: String(nome) };
  try { writeStored(CHAVE_DOS_NOMES, JSON.stringify(nomesLocais)); } catch { /* sem quota: fica em memoria */ }
}

async function refreshDownloads() {
  try { downloadedTracks = await offlineAudio.list(); }
  catch { downloadedTracks = []; }

  // ***E a pasta — *so quando ha ponte.***
  nomesNaPasta = [];
  try {
    const ponte = globalThis.roquetifyDesktop;
    if (ponte?.listarDownloads) {
      const resposta = await ponte.listarDownloads();
      if (resposta?.ok && Array.isArray(resposta.nomes)) nomesNaPasta = resposta.nomes;
    }
  } catch { nomesNaPasta = []; }

  updateDownloadUI();
  if (activeState.view === "library") renderLibrary();
}

/**
 * Grava a faixa como ARQUIVO em disco — so no desktop (Electron).
 *
 * ===========================================================================
 * POR QUE ISTO EXISTE SEPARADO DO CACHE
 * ===========================================================================
 * O `offlineAudio.save` grava em `CacheStorage` (offline-audio.mjs:113), numa
 * URL sintetica `/__roquetify_offline_audio__/...`. Isso faz a faixa tocar
 * offline, mas NAO e arquivo: vive na quota do navegador e some quando o
 * usuario limpa os dados. Para o sistema operacional, o arquivo nao existe.
 *
 * Esta funcao grava o MESMO audio como arquivo de verdade, na pasta de
 * downloads do app, via IPC. As duas coisas coexistem de proposito:
 *   - o cache e o que faz o PLAYER tocar offline;
 *   - o arquivo e o que o USUARIO pode copiar, ouvir fora do app ou guardar.
 *
 * Trocar um pelo outro quebraria a reproducao offline no navegador, onde o
 * IPC nao existe.
 *
 * ===========================================================================
 * FALHA AQUI NAO E FALHA DO DOWNLOAD
 * ===========================================================================
 * No navegador a funcao e inerte e devolve `null`. No desktop, se a gravacao
 * falhar (disco cheio, permissao, nome), o cache ja esta gravado — a faixa
 * continua disponivel offline. Por isso o erro e DEVOLVIDO, nao lancado, e
 * quem chama decide se vira aviso ou nao.
 */
// ===========================================================================
// A PERSISTENCIA DO DOWNLOAD — pedida, e o resultado DITO ao usuario
// ===========================================================================
// MEDIDO em 20/10/2026, numa sessao real do Chrome:
//
//     API de persistencia existe : true
//     persist() concedido        : false
//
// **O app nao pode forcar a concessao** — e decisao do navegador, tomada a
// partir de uso e espaco em disco. O que ele pode e **nao mentir**: com a
// persistencia negada, o `CacheStorage` e cache comum, e o navegador **pode
// apaga-lo sob pressao, sem avisar**.
//
// O sintoma, se o app calar: *"as musicas baixadas sumiram depois de um tempo"*,
// sem erro e sem causa aparente.
let persistenciaConcedida = null;

/** Onde o aviso aparece quando a persistencia foi negada. */
function atualizarAvisoDePersistencia() {
  // A MENSAGEM E O PRODUTO AQUI. "Baixado" promete algo que o app nao controla;
  // "no cache, e o navegador pode limpar" e a verdade, e o usuario pode agir
  // (liberar espaco, fixar o app).
  if (persistenciaConcedida === true) return;
  const alvo = document.getElementById("source-status");
  if (!alvo) return;
  alvo.textContent = "As faixas baixadas ficam no cache do navegador. O sistema "
    + "ainda não reservou esse espaço — se o disco encher, elas podem ser removidas. "
    + "Instale o app ou libere espaço para garantir.";
}

async function salvarLetraOfflineDaFaixa(item) {
  if (!item?.name || item.isLive || navigator.onLine === false) return;
  try {
    const query = new URLSearchParams({
      track: item.name,
      artist: item.creator ?? "",
      album: typeof item.albumName === "string" ? item.albumName : typeof item.album === "string" ? item.album : "",
      duration: String(Math.round(item.durationSeconds ?? 0)),
    });
    const resp = await fetch(`/api/lyrics?${query}`, { headers: { accept: "application/json" } });
    if (!resp.ok) return;
    const data = await resp.json().catch(() => null);
    if (data?.lyrics && (data.lyrics.syncedLyrics || data.lyrics.plainLyrics || data.lyrics.instrumental)) {
      await offlineAudio.saveLyrics(item, { ...data.lyrics, provider: data.provider || "LRCLIB" });
    }
  } catch { /* letra offline e melhoria opcional */ }
}

async function gravarArquivoDeDownload(item, { cached = null } = {}) {
  const ponte = globalThis.roquetifyDesktop;
  if (!ponte?.salvarDownload) return null;
  try {
    const formatoPedido = normalizarFormato(readStored("roquetify:formato-de-audio", "mp3"));
    const url = offlineStreamUrl(item);
    const comFormato = `${url}${url.includes("?") ? "&" : "?"}formato=m4a`;
    let mimeType = "audio/mp4";
    let bytes = null;
    if (cached?.blob && cached.blob.size > 0) {
      mimeType = cached.blob.type || "audio/mp4";
      bytes = new Uint8Array(await cached.blob.arrayBuffer());
    } else {
      const resposta = await fetch(comFormato, { cache: "no-store" });
      if (!resposta.ok) return { ok: false, erro: `A fonte respondeu HTTP ${resposta.status}.` };
      mimeType = resposta.headers.get("content-type") || "audio/mp4";
      bytes = new Uint8Array(await resposta.arrayBuffer());
    }
    if (!bytes.length) return { ok: false, erro: "A fonte entregou um arquivo vazio." };
    return await ponte.salvarDownload({
      artista: item.creator ?? "",
      titulo: item.name ?? "",
      id: item.offlineKey ?? item.id ?? item.videoId ?? "",
      formato: formatoPedido,
      artistNames: Array.isArray(item.artistNames) ? item.artistNames : undefined,
      album: item.album ?? item.albumName,
      faixa: item.trackNumber ?? item.faixa,
      ano: item.releaseDate ?? item.ano,
      genero: item.genero,
      comentario: item.playbackSource ?? item.source,
      // No APK o Java busca este URL do servidor local e grava no MediaStore.
      url: comFormato,
      mimeType,
      bytes
    });
  } catch (erro) {
    return { ok: false, erro: erro?.message ?? String(erro) };
  }
}

/**
 * ***Os três modos de download, e o que cada um promete.***
 *
 * *O operador:* ***«escolher se quer baixar no local ou no cache».***
 *
 * *MEDIDO antes: o `downloadTrack` gravava **sempre os dois**.*
 *
 * | modo | cache (toca offline) | arquivo em disco |
 * |---|---|---|
 * | `cache` | **sim** | não |
 * | `local` | **não** | sim |
 * | `ambos` | **sim** | sim — *o comportamento antigo, e a omissão* |
 *
 * *Qualquer valor estranho cai em `ambos`* *— *o modo que não perde nada.*
 */
// ***A REGRA MUDOU DE SÍTIO, E NÃO FOI COPIADA.***
//
// *Ela nasceu aqui — *ao lado do DOM, do `<audio>` e da rede* — *e por isso três
// sondas seguidas pararam em «sem faixa por baixar», sem nunca a pôr à prova.*
//
// ***Agora vive em `modo-de-download.mjs`, com 10 testes, e este ficheiro
// importa-a.*** *Uma regra, um sítio* *— *o `#301` que este projecto já nomeia.*

async function downloadTrack(item, modo = null) {
  // =====================================================================
  // 2026-10-28 — «BAIXAR NO CACHE» OU «BAIXAR NO LOCAL»: a escolha
  // =====================================================================
  // *O operador:* ***«nao tem como selecionar se eu quero baixar a musica
  // exclusivamente no cache ou no local… adicionar essa opção».***
  //
  // *MEDIDO antes: o `downloadTrack` **gravava sempre os dois** — *o cache (o
  // `offlineAudio.save`) e o arquivo (o `gravarArquivoDeDownload`), sem escolha
  // nenhuma.*
  //
  // ***A consequencia que tem de ser dita, e e' medida:*** *o `offlineAudio` e' o
  // que faz a faixa **tocar sem rede**.* *Logo:*
  //
  //     «cache» ....... toca offline ......... nao ha' ficheiro em disco
  //     «local» ....... NAO toca offline ..... ha' ficheiro em %APPDATA%\Roquetify\Downloads
  //     «ambos» ....... toca offline ......... e ha' ficheiro     <<< o de hoje
  //
  // *O `modo` entra por argumento (o menu da faixa) e cai na **preferencia
  // guardada** quando nao vem — *lida **aqui dentro**, e nao capturada no menu,
  // senao mudar a preferencia global nao teria efeito no menu seguinte.*
  // =====================================================================
  const escolhido = normalizarModoDeDownload(modo ?? readStored("roquetify:download-modo", "arquivo"));
  // *a decisao vem do modulo testado — *nao de uma copia local*
  const { cache: querCache, arquivo: querArquivo } = oQueGravar(escolhido);
  item = withRecordingChoice(item, recordingChoices.get(item));
  if (pendingDownloads.has(item.id)) return;
  pendingDownloads.add(item.id);
  updateDownloadUI();
  try {
    if (isDownloaded(item)) {
      await offlineAudio.remove(item);
      notify(`Download de ${item.name} removido. A biblioteca foi preservada.`);
    } else {
      notify(`Na fila para baixar: ${item.name}.`);
      await downloadQueue.add(item.id, async () => {
        notify(`Baixando ${item.name}…`);
        if (item.playbackType === "youtube-resolve") {
          const resolved = await remoteService.resolve(item);
          item = { ...item, ...resolved, id: item.id, name: item.name, creator: item.creator, playbackSource: resolved.playbackSource ?? resolved.source };
        }
        // =====================================================================
        // A ESCOLHA, aplicada — *e cada metade e' opcional agora*
        // =====================================================================
        // *O cache continua a ser o que faz a faixa tocar sem rede; o arquivo e'
        // o que se leva para outro sitio.* *Cada um so' corre se o modo o pedir,
        // e a mensagem final **nomeia so' o que aconteceu** — *dizer «baixado»
        // quando so' um dos dois foi gravado foi o defeito do `(7)`.*
        const querArquivoComPonte = Boolean(querArquivo && globalThis.roquetifyDesktop?.salvarDownload);
        if (querCache) {
          await offlineAudio.save(storeableTrack(item), { preferM4a: querArquivoComPonte });
          void salvarLetraOfflineDaFaixa(item);
        } else {
          notify(`${item.name}: sem cache — não vai tocar sem rede.`);
        }

        const persistido = await navigator.storage?.persist?.().catch(() => false) ?? false;
        persistenciaConcedida = Boolean(persistido);
        atualizarAvisoDePersistencia();

        // Reusa os bytes ja salvos no CacheStorage quando `querCache` rodou,
        // eliminando o download duplo da mesma faixa.
        const cacheReutilizado = (querCache && querArquivoComPonte)
          ? await offlineAudio.read(item).catch(() => null)
          : null;
        const arquivo = querArquivo
          ? await gravarArquivoDeDownload(storeableTrack(item), { cached: cacheReutilizado })
          : null;

        // =====================================================================
        // A MENSAGEM FINAL — *diz **so'** o que aconteceu, e porque*
        // =====================================================================
        // *O `(7)` do operador — «nao tive o veredito: local ou cache?» — *so'
        // se responde a dizer os **dois** quando os dois acontecem, e **um** quando
        // e' um.* *E com o modo escolhido, ha' um terceiro caso: *o modo mandou
        // **nao** gravar um deles — *e isso nao e' falha.*
        // =====================================================================
        const noCache = "no cache do app (toca offline)";
        if (!querCache) {
          // *o modo foi «so' local» — o aviso ja disse a consequencia*
          if (arquivo?.ok) {
            guardarNomeLocal(item.offlineKey ?? item.id ?? item.videoId ?? "", arquivo.nome);
            notify(`${item.name}: arquivo em Downloads: ${arquivo.nome} · sem cache (não toca sem rede).`);
          } else if (arquivo && !arquivo.ok) {
            notify(`${item.name}: o arquivo não foi gravado (${arquivo.erro}) e o modo é «só local» — nada ficou.`, true);
          } else {
            notify(`${item.name}: o modo é «só local» e não há app desktop — nada foi gravado.`, true);
          }
        } else if (arquivo?.ok) {
          // ***E o `#991`: *o nome que o main devolveu — *a unica verdade do disco.***
          guardarNomeLocal(item.offlineKey ?? item.id ?? item.videoId ?? "", arquivo.nome);
          const garantia = persistenciaConcedida ? "" : " (o cache pode ser apagado pelo sistema)";
          notify(`${item.name}: arquivo em Downloads: ${arquivo.nome} · e ${noCache}${garantia}`);
        } else if (arquivo && !arquivo.ok) {
          // O cache ja foi gravado: a faixa toca offline. O aviso explica que
          // so a copia em arquivo falhou.
          notify(`${item.name}: ${noCache}, mas o arquivo NÃO foi gravado: ${arquivo.erro}`, true);
        } else if (!querArquivo) {
          // *o modo foi «so' cache» — *e e' exactamente o que ele pediu*
          const garantia = persistenciaConcedida ? "" : " (o cache pode ser apagado pelo sistema)";
          notify(`${item.name}: ${noCache}${garantia}. Nenhum arquivo em disco (modo «só cache»).`);
        } else {
          // Sem a ponte do desktop nao ha arquivo — e isso tem de ser DITO.
          notify(`${item.name}: ${noCache}. Nenhum arquivo em disco (só o app desktop grava arquivo).`);
        }
      });
    }
  } catch (error) { notify(error.message || "Não foi possível concluir o download.", true); }
  finally {
    pendingDownloads.delete(item.id);
    await refreshDownloads();
  }
}
/**
 * O historico, SANEADO na leitura.
 *
 * ---------------------------------------------------------------------------
 * POR QUE SANEAR AQUI, E NAO SO NA TELA
 * ---------------------------------------------------------------------------
 * A `entradaComDataValida` dentro do `renderHistory` resolve o SINTOMA — a
 * tela parava de quebrar. Isto resolve a CAUSA.
 *
 * `recordPlayback` grava `playedAt: Date.now()`, um numero. Mas o app tambem
 * LE historico que ele nao escreveu: restaurado de versao anterior com outro
 * formato de campo, de backup de outro dispositivo, ou de uma gravacao
 * interrompida pelo `beforeunload` no meio da escrita.
 *
 * O defeito medido no navegador — `RangeError: Invalid time value` — nao veio
 * do que o app grava hoje. Veio de algo que ele LEU e nao conferiu.
 *
 * **E o mesmo padrao que as playlists ja resolvem:** o `sanearPlaylists`
 * existe porque ler sem conferir transforma dado estranho em defeito de tela.
 * O historico nao tinha o equivalente.
 *
 * O que o saneamento faz, e so isso:
 *   - descarta entrada que nao e objeto, ou que nao tem `id`;
 *   - exige `playedAt` UTILIZAVEL — numero finito ou string que vira data;
 *     o que nao for nenhum dos dois vira `null`, e a tela diz que e desconhecida;
 *   - mantem `null` como `null`, sem inventar uma data plausivel.
 */
/**
 * Uma data utilizavel a partir do que o historico guardou, ou `null`.
 *
 * Existe porque **`new Date(x).toISOString()` e `Intl.format(x)` LANÇAM com
 * data invalida** — nao devolvem string vazia nem `Invalid Date` formatado.
 * Uma entrada ruim no meio do `.map()` derrubava a tela de Historico inteira.
 *
 * Aceita o que o historico grava hoje (epoch em numero) e o que versoes
 * anteriores gravaram (ISO em texto). Qualquer outro tipo devolve `null`,
 * e quem chama decide o que mostrar.
 *
 * MORA AQUI, ANTES DE `readPlaybackHistory`, e nao la embaixo perto do
 * `renderHistory`: a funcao que SANEIA precisa vir antes da que LE. Depender
 * do icamento de declaracao funciona hoje e quebra no dia em que alguem
 * trocar `function` por `const` — e sem o `node --check` reclamar.
 */
function entradaComDataValida(valor) {
  if (valor == null) return null;
  // Numero: epoch em milissegundos. `Date.now()` grava assim.
  if (typeof valor === "number") {
    const d = new Date(valor);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  // Texto: so ISO serve. `new Date("ontem")` devolve Invalid Date, e
  // `new Date("")` tambem — os dois caem no teste de finitude abaixo.
  if (typeof valor === "string") {
    const texto = valor.trim();
    if (!texto) return null;
    const d = new Date(texto);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  // Qualquer outro tipo (objeto, boolean, array) nao e data.
  return null;
}

function readPlaybackHistory() {
  const bruto = readStored(HISTORY_KEY);
  if (!Array.isArray(bruto)) return [];
  return bruto
    .filter((entrada) => entrada && typeof entrada === "object" && !Array.isArray(entrada))
    .filter((entrada) => entrada.id)
    .map((entrada) => {
      const quando = entradaComDataValida(entrada.playedAt);
      return quando ? { ...entrada, playedAt: quando.getTime() } : { ...entrada, playedAt: null };
    });
}

/**
 * As playlists GRAVADAS do usuario —“ sem as curtidas.
 *
 * Passa pelo `sanearPlaylists` em toda leitura, e nao so na escrita. Este dado
 * sobrevive a versoes do app: uma gravacao antiga pode nao ter `faixas`, ou ter
 * `faixas` que nao e lista. Ler direto faria o defeito aparecer como tela em
 * branco, longe da causa.
 */
function readPlaylists() { return sanearPlaylists(readStored(PLAYLISTS_KEY)); }
function writePlaylists(list) {
  writeStored(PLAYLISTS_KEY, list);
  if (typeof sincronizarBotoesAdicionarPlaylist === "function") {
    try { sincronizarBotoesAdicionarPlaylist(); } catch {}
  }
}

// ===========================================================================
// 2026-10-27 - AS PASTAS — *a persistencia*
// ===========================================================================
// ***O modelo vive no `folders.mjs`, que e' JavaScript puro.*** *Aqui so' se
// le^ e se grava — *a mesma regra das playlists: **saneia ao ler**.*
//
// *O estado das pastas junta-se as playlists para formar o `estado` do
// `folders.mjs`:*
//
//     { playlists, pastas, ordem }
//
// *E o que se grava e' so' `{ pastas, ordem }` — *as playlists continuam com o
// seu proprio dono (`playlists.mjs`), e **uma so' verdade por dado**.*
// ===========================================================================
function readPastas() { return sanearPastas(readStored(PASTAS_KEY)); }
function writePastas(valor) {
  // *grava sempre o que o saneador aceita — *nunca o que veio*
  writeStored(PASTAS_KEY, sanearPastas(valor));
}

/**
 * ***O estado completo do `folders.mjs`, montado na hora.***
 *
 * *As playlists vêm do `playlists.mjs`; as pastas do seu proprio sitio.*
 * *E a `ordem` leva o `normalizarOrdem`, que e' o unico que sabe quais os ids
 * que ainda existem.*
 */
function estadoDasPastas() {
  const { pastas, ordem } = readPastas();
  return normalizarOrdem({ playlists: readPlaylists(), pastas, ordem });
}

/** *Grava so' a parte que e' das pastas — *nunca toca nas playlists.* */
function gravarOEstadoDasPastas(estado) {
  writePastas({ pastas: estado.pastas ?? [], ordem: estado.ordem ?? [] });
  renderSidebarPlaylists();
}

/**
 * TODA a biblioteca: as curtidas na frente, depois as playlists.
 *
 * Esta e a lista que a tela desenha. Ela existe para que as curtidas NAO
 * tenham um componente proprio: elas entram como a primeira playlist, com o
 * mesmo card, o mesmo clique e a mesma contagem. Um segundo componente para
 * "musicas curtidas" seria um segundo lugar para consertar quando a lista
 * mudar —“ e o item 6 do pedido e exatamente nao ter esse segundo lugar.
 */
function readLibraryLists() { return bibliotecaCompleta(readPlaylists(), readFavorites()); }

/** Uma lista pelo id, seja ela a das curtidas ou uma gravada. */
function acharLista(id) {
  return readLibraryLists().find((p) => p.id === id) ?? null;
}

function writeRecent(items) {
  writeStored(RECENT_KEY, items.slice(0, 8));
  renderRecent();
}

let buscaRunId = 1;
let ultimaBuscaCoalescida = null;
function addRecentSearch(query, { digitando = true } = {}) {
  const cleanQuery = String(query ?? "").trim();
  if (cleanQuery.length < 2) return;
  const resultado = registrarBuscaCoalescida(readRecent(), cleanQuery, {
    runId: buscaRunId,
    digitando,
    ultimoRegistrado: ultimaBuscaCoalescida,
    limite: 8,
  });
  ultimaBuscaCoalescida = resultado.ultimoRegistrado;
  writeRecent(resultado.historico);
}

function itemInitials(item) {
  return item.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("pt-BR");
}

// ===========================================================================
// 2026-10-28 — `arteParaItem`: UMA REGRA, e ELA TEM DE VIR PRIMEIRO
// ===========================================================================
// *O pedido do operador, com print:* ***«problemas nas capas dnv».*** *Dois de
// quatro cartoes mostravam o **inicio do nome** em letras grandes — *o
// `.art-fallback`.*
//
// ***MEDIDO:*** *as 4 faixas sem arte das 50 eram todas do `youtube-music`, e
// tinham o **`videoId`** guardado* *(«6uoV84tbZPs», «6I0GXY_zAJw»)*. *A capa do
// video existe, num URL fixo, e **ninguem a usava**:
// `https://i.ytimg.com/vi/<videoId>/mqdefault.jpg` — *HTTP 200, 9 a 13 KB.*
//
// A ORDEM DESTA FUNCAO, e porque esta' **aqui** e nao la' em baixo
// =====================================================================
// *Ela estava declarada **depois** do `artworkFor()` e do `aplicarCapa()`, e o
// `artworkFor()` corre **durante a avaliacao do modulo.*** *Resultado medido:*
//
//     a Home ficou com 0 cartoes · «A rotacao nao carregou» · nenhuma excepcao
//
// ***O `ReferenceError` era engolido pelo `catch` do `renderHome`.*** *Uma
// declaracao de funcao sobe dentro do **seu** escopo — *mas se o modulo ainda
// nao a avaliou, chamar por ela rebenta.*
//
// ***Move-la para ANTES do primeiro uso resolve pela raiz*** *— *e sem guardas
// `typeof`, que escondem o erro e fazem o fallback parecer que funciona.*
// ===========================================================================
// ===========================================================================
// 2026-11-01 — AS CAPAS DO `youtube-music`: A VARIANTE MAIOR, E DEPOIS AS MENORES
// ===========================================================================
// *O operador, com print:* *a capa grande do destaque pixelizada, e a mini-capa
// do player **sem imagem nenhuma** (ficou nas iniciais).*
//
// ***MEDIDO (neste dia, contra o servidor a correr em 127.0.0.1:4173):***
//
//     GET /api/music-search?q=lofi&expandida=1
//         itens youtube-music .... 16
//         sem `artworkUrl` ....... 16   <<< TODOS
//         com `videoId` .......... 16
//
// ***O `youtube-music` nunca devolve `artworkUrl`.*** *Logo, a arte de metade da
// busca vem do `videoId` — e o `videoId` estava a ser usado com a **pior**
// variante que o YouTube tem.*
//
// ***As cinco variantes, medidas no mesmo dia (`System.Drawing.Image`):***
//
//     default ......... 120 x  90 ....  2 914 bytes
//     mqdefault ....... 320 x 180 .... 10 894 bytes   <<< era esta, fixa
//     hqdefault ....... 480 x 360 .... 23 274 bytes
//     sddefault ....... 640 x 480 .... 36 638 bytes
//     maxresdefault .. 1280 x 720 ... 103 407 bytes
//
// *O destaque mostra a capa a **~700 px de largura** — a esticar 320 px, a
// pixelizacao nao e um defeito de CSS: e a fonte a ser pequena de mais.*
//
// ***E nao e "nao ha melhor":*** *para o `videoId` `hnxqcnedi_g` as QUATRO
// variantes responderam **200** — incluindo `maxresdefault` com 106 883 bytes.*
//
// ---------------------------------------------------------------------------
// A ORDEM, E PORQUE E' UMA CASCATA E NAO UM VALOR FIXO
// ---------------------------------------------------------------------------
// *Nem todos os videos tem `maxresdefault`* (depende do upload original, e o
// YouTube responde **404** quando nao tem). *Escolher `maxresdefault` cravado
// faria a maioria cair nas iniciais — que e' o defeito que estamos a consertar,
// com outra cara.*
//
// ***Entao pede-se a maior e desce-se um degrau a cada 404.*** *O ultimo degrau
// e' o `mqdefault`, que existe **sempre** — `hqdefault` e `mqdefault` sao
// geradas por fiabilidade, nao por upload.*
// ---------------------------------------------------------------------------
const VARIANTES_DA_CAPA_DO_YOUTUBE = ["maxresdefault", "sddefault", "hqdefault", "mqdefault"];

/** A URL de uma variante da capa do video. `indice` fora da lista devolve "". */
function capaDoVideoYoutube(videoId, indice = 0) {
  const id = String(videoId ?? "").trim();
  if (!id || !/^[\w-]{6,}$/.test(id)) return "";
  const variante = VARIANTES_DA_CAPA_DO_YOUTUBE[indice];
  if (!variante) return "";
  return `https://i.ytimg.com/vi/${id}/${variante}.jpg`;
}

/**
 * O `videoId` deste item, se ele tiver um e se ele for um id plausivel.
 *
 * Existe porque o `aplicarCapa` precisa de saber se a URL que esta a tentar e'
 * do YouTube antes de decidir entre "desce um degrau" e "as iniciais".
 */
function videoIdDoItem(item) {
  const id = String(item?.videoId ?? "").trim();
  return id && /^[\w-]{6,}$/.test(id) ? id : "";
}

function arteParaItem(alvo) {
  const resolvida = resolverCapaSincrona(alvo, [knownTracks()]);
  if (ehUrlDeCapaValida(resolvida)) return resolvida;
  const videoId = videoIdDoItem(alvo);
  if (videoId) return capaDoVideoYoutube(videoId, 0);
  return "";
}

function artworkFor(item, className = "cover") {
  const container = document.createElement("div");
  container.className = className;
  const arte = arteParaItem(item);
  const image = document.createElement("img");
  image.alt = `Capa de ${item?.name ?? "faixa"}`;
  image.loading = "lazy";
  aplicarCapa(image, arte, item);
  container.append(image);
  return container;
}

/**
 * Aplica uma capa a um `<img>` que JÁ EXISTE, com rede de segurança.
 *
 * Por que isto existe: havia seis lugares escrevendo `image.src = ...`
 * direto, e só o `artworkFor` tratava a falha. Os outros deixavam a imagem
 * quebrada aparecendo para o usuário. Agora todos passam por aqui e caem no
 * ícone padrão ou nas iniciais.
 *
 * O QUE ISTO **NÃO** RESOLVE —” e eu tentei, e não resolveu:
 * As capas do Audius e do Internet Archive vêm de nós de CDN de terceiros
 * que devolvem 503/500 com frequência. O navegador registra a falha no
 * console ANTES de qualquer JavaScript rodar, então nenhum tratamento meu
 * apaga essa linha. Medi: adicionar `referrerPolicy` e `decoding` não mudou
 * nada —” as mesmas duas linhas de erro continuaram.
 *
 * Conclusão: essas mensagens de console são ruído de terceiro, não defeito
 * do app. O áudio não é afetado. Está escrito aqui para que ninguém
 * (inclusive eu) volte a caçar isso achando que é bug de reprodução.
 */
function aplicarCapa(image, url, item = {}) {
  if (!image) return;
  const base = item && typeof item === "object" ? item : {};
  const alvo = ehUrlDeCapaValida(url) ? { ...base, artworkUrl: url } : base;
  vincularImagemDeCapa(image, alvo, {
    colecoes: [knownTracks()],
    onResolvida: (urlResolvida) => {
      if (ehUrlDeCapaValida(urlResolvida) && item && typeof item === "object" && !Object.isFrozen(item) && !ehUrlDeCapaValida(item.artworkUrl)) {
        item.artworkUrl = urlResolvida;
      }
    },
  });
}

function arteComHeranca(item, irmas = []) {
  if (!item) return "./icons/roquetify.svg";
  const resolvida = resolverCapaSincrona(item, [irmas, knownTracks()]);
  return ehUrlDeCapaValida(resolvida) ? resolvida : "./icons/roquetify.svg";
}

function isFavorite(id) {
  return readFavorites().some((item) => item.id === id);
}

/**
 * Escopo de áudio por provedor, vindo de GET /api/providers.
 *
 * Deezer, iTunes, Spotify e o embed oficial entregam apenas uma amostra de
 * 30 segundos. Sem isso a interface tratava todas as fontes como se
 * entregassem a faixa inteira, o áudio parava no meio e parecia defeito.
 *
 * `seekable` e `truncatedAt` entraram depois, medindo: o YouTube Music
 * declarava `audioScope: "full"` mas o googlevideo corta em ~917 KB, então a
 * faixa para em ~45-50 s. Sem esses campos a interface prometia ao usuário
 * algo que a fonte não entrega.
 */
const audioScopes = new Map();

function rememberProviderScopes(providers) {
  for (const provider of providers ?? []) {
    if (!provider?.id) continue;
    audioScopes.set(String(provider.id), {
      scope: String(provider.audioScope ?? "full"),
      seconds: Number(provider.previewSeconds) || 30,
      label: String(provider.label ?? provider.id),
      seekable: provider.seekable !== false,
      truncatedAt: Number(provider.truncatedAt) || 0,
      prioridade: Number(provider.prioridade) || 50
    });
  }
}

function providerScope(item) {
  return playbackScopeFor(item, audioScopes);
}

function isPreviewOnly(item) {
  return isPreviewPlayback(item, audioScopes);
}

function previewSecondsFor(item) {
  return providerScope(item)?.seconds ?? 30;
}

/**
 * A fonte entrega a faixa inteira, ou só o começo?
 *
 * O YouTube Music responde `audioScope: "full"` mas o googlevideo corta a
 * entrega (medido: ~917 KB, ~45-50 s de áudio). O campo `truncatedAt` é o
 * que denuncia isso —” sem ele, a interface não teria como saber.
 */
function isTruncated(item) {
  return isPartialPlayback(item, audioScopes);
}

/**
 * A lista que o servidor mandou JA ESTA ORDENADA POR RELEVANCIA.
 *
 * ---------------------------------------------------------------------------
 * A SEGUNDA COPIA DO MESMO DEFEITO —” e foi o navegador real que achou
 * ---------------------------------------------------------------------------
 *
 * Aqui existia `ordenarPorQualidadeDaFonte(result.allItems)`, que reordenava
 * tudo por `providerScope(item).prioridade`. O comentario dela dizia ser
 * "ordenacao ESTAVEL: dentro da mesma prioridade a ordem original e mantida,
 * entao a relevancia da busca nao e destruida".
 *
 * O comentario estava errado, e o erro e sutil: uma ordenacao estavel
 * preserva a ordem de entrada SOMENTE entre itens de peso IGUAL. Como
 * `prioridade` e diferente para CADA provedor (SoundCloud 1, Audius 2,
 * Deezer 6...), praticamente todo par tinha pesos diferentes —” entao o sort
 * reordenava a lista INTEIRA e a relevancia era destruida por completo.
 *
 * A prova esta na tela, medida em Chrome de verdade. A API respondia com a
 * gravacao oficial em PRIMEIRO lugar ("Envolver —” Anitta", tracks), e o
 * navegador mostrava:
 *
 *     1. Abir           Artistas —” @Adutta
 *     2. Anita          Artistas —” @anita
 *     3. A Aditya       Artistas —” @aditshah
 *     4. Alma Adicta    Artistas —” @Alma_Adicta
 *     5. Versions of Me Albuns   —” Anitta
 *
 * Os quatro primeiros sao PERFIS de pessoas, e nenhum deles toca musica. O
 * motivo de subirem: vem da Audius, que tem prioridade 2, enquanto as
 * faixas do Deezer tem 6. O criterio "quem toca melhor" colocou no topo
 * exatamente os itens que NAO TOCAM NADA.
 *
 * Eu tinha corrigido esta inversao no servidor e deixado a copia no cliente.
 * Corrigir um lugar e nao o outro nao e meio conserto: e o mesmo defeito,
 * com o mesmo sintoma, esperando a proxima medicao.
 *
 * ---------------------------------------------------------------------------
 * POR QUE A FUNCAO CONTINUA EXISTINDO
 * ---------------------------------------------------------------------------
 *
 * Ela nao some porque tem uma responsabilidade legitima: SINALIZAR. O
 * `isTruncated` avisa na interface que o YouTube Music para em ~45 s, e o
 * `isPreviewOnly` marca a amostra de 30 s. Isso e informacao util e nao
 * muda a ordem.
 *
 * Entao a funcao passa a apenas COPIAR a lista, preservando a ordem do
 * servidor. Mantenho o nome e a chamada para o diff ficar legivel, e
 * devolvo uma copia para quem chamar nao alterar o array original achando
 * que pode.
 */
function ordenarPorQualidadeDaFonte(items) {
  if (!Array.isArray(items)) return [];
  // A ordem E a relevancia. Nada mais decide aqui.
  return items.slice();
}

/**
 * Rótulo da fonte com o aviso certo para cada caso.
 *
 * Ex.: "Deezer · amostra 30s" quando a fonte só manda uma prévia.
 *      "YouTube Music · toca ~57s" quando a fonte entrega só o começo da
 *      faixa por causa do teto do googlevideo.
 *
 * POR QUE ~57s, E NÃO "~917 KB":
 * O teto parecia um limite de bytes (393216 numa itag, 1048576 em outra).
 * Medi 35 combinações de faixa × itag e os BYTES variam 42,9%, mas os
 * SEGUNDOS variam só 10,5% (43,7s a 64,3s). A itag 139 corta em 393216
 * bytes e a 140 em 1048576 —” e as duas param em ~63 s.
 *
 * Ou seja: não é um teto de bytes, é uma janela de TEMPO disfarçada de
 * bytes. O número certo para mostrar ao usuário é em segundos, e vale
 * para qualquer itag. (Dúvida levantada pela Cassandra.)
 */
const SEGUNDOS_DO_TETO = 57;

/**
 * Nome curto da licença, a partir da URL.
 *
 * O `licenseUrl` já era capturado pelo mapeador e DESCARTAVA-SE: o Internet
 * Archive exige Creative Commons para entrar no catálogo, mas a interface
 * nunca dizia QUAL licença era. Mostrar "CC BY-SA 4.0" em vez de
 * "creativecommons.org/licenses/by-sa/4.0/" é a diferença entre uma
 * atribuição legível e um link cru.
 *
 * Devolve "" quando não há licença —” nunca inventa um rótulo.
 */
function licenseLabel(item) {
  const bruto = String(item?.licenseUrl ?? "").trim();
  if (!bruto) return "";
  // Alguns itens do Internet Archive trazem a licença como texto ("CC BY"),
  // não como URL. Nesse caso já é legível.
  if (!/^https?:/i.test(bruto)) return bruto;
  const m = bruto.match(/creativecommons\.org\/(?:licenses|publicdomain)\/([a-z-]+)(?:\/([0-9.]+))?/i);
  if (!m) return "Creative Commons";
  // "CC " já é prefixo do rótulo, então o tipo não repete o "CC" da URL.
  // O selo final fica "Internet Archive · CC BY-NC-ND 3.0".
  const tipo = m[1].toUpperCase();
  return m[2] ? `CC ${tipo} ${m[2]}` : `CC ${tipo}`;
}

// O NOME DE CADA FONTE, para quando a faixa chega SEM `sourceLabel`.
//
// Isto existia como `item?.sourceLabel ?? "Audius"`, e o padrao MENTIA: uma
// faixa cujo `source` e `youtube` era rotulada "Audius · toca ~57s". O defeito
// e invisivel porque "Audius" e um nome plausivel — nao parece um erro, parece
// uma resposta.
//
// O PADRAO AGORA E O PROPRIO `source`, e nao um dos nomes. Assim, uma fonte
// nova que ninguem mapeou aparece com o proprio id ("soundcloud") em vez de
// aparecer com o nome de OUTRA fonte. Errar para o lado do id feio e melhor
// que errar para o lado do nome errado: o id feio denuncia a falta de mapa.
const NOME_DA_FONTE = {
  audius: "Audius",
  hearthis: "Hearthis.at",
  youtube: "YouTube",
  "youtube-music": "YouTube Music",
  "youtube-video": "Vídeos do YouTube",
  "youtube-artista": "YouTube Music",
  ytmusic: "YouTube Music",
  soundcloud: "SoundCloud",
  bandcamp: "Bandcamp",
  "internet-archive": "Internet Archive",
  deezer: "Deezer",
  itunes: "Apple Music",
  spotify: "Spotify",
  "spotify-embed": "Spotify",
  musicbrainz: "MusicBrainz",
  "radio-browser": "Rádio",
  "local-pc": "Pasta local"
};

function nomeDaFonte(item) {
  const declarado = typeof item?.sourceLabel === "string" ? item.sourceLabel.trim() : "";
  if (declarado) return declarado;
  const chave = String(item?.source ?? "").trim().toLowerCase();
  if (!chave) return "Fonte desconhecida";
  // A faixa pode trazer a fonte de REPRODUCAO diferente da de METADADOS. O
  // selo descreve o audio, entao a de reproducao vem primeiro.
  const reproducao = String(item?.playbackSource ?? "").trim().toLowerCase();
  return NOME_DA_FONTE[reproducao] ?? NOME_DA_FONTE[chave] ?? chave;
}

// ===========================================================================
// O `(19)` DO OPERADOR — «os dois tipos, com informacao por faixa»
// ===========================================================================
// ***As palavras dele:***
//
//     "duas formas de descarregar - uma que fica em cache e outra que fica
//      guardada como MP3 - e um sinal na Biblioteca para cada uma"
//     "isso somente informaçao claro que nos nao ligamos para lgpd nesse caso"
//
// ---------------------------------------------------------------------------
// MEDIDO em 22/10/2026, com `sondas/o-filtro-certo-e-a-linha.py`
// ---------------------------------------------------------------------------
//
//     a linha da Biblioteca (`.library-row`, h=68) dizia:
//       "01 Postinho de Gasolina · Joao Gustavo e Murilo · YouTube · busca direta · Ouvir · Remover download"
//       icones ....... ** [] **        <<< nenhum `data-icon` a marcar o estado
//       temTamanho ... ** False **     <<< e o tamanho NAO aparecia
//
// ***E tudo o que a etiqueta precisa JA EXISTE:***
//     `isDownloaded(item)` ......... esta no disco?  (a `L560`)
//     `downloadedTracks[].offlineBytes` ... e o tamanho, por faixa
//
// > ### ***"Logo o `(19)` nao e guardar mais: *e MOSTRAR o que ja se guarda."***
//
// ---------------------------------------------------------------------------
// E O SITIO E UM SO — a etiqueta que TODAS as linhas usam
// ---------------------------------------------------------------------------
// ***O `sourceBadge(item)` escreve a etiqueta da fonte.*** *Acrescentar-lhe o
// estado do ficheiro chega a todas as linhas de uma vez - *e e o mesmo par
// «fonte + estado» que o resto da app ja usa.*
// ===========================================================================
/** **O tamanho em disco de uma faixa guardada** — *e `null` se nao estiver.* */
function bytesDaFaixa(item) {
  if (!item?.id) return null;
  const alvo = withRecordingChoice(item, recordingChoices.get(item));
  const guardada = downloadedTracks.find((saved) => matchesOfflineAudio(saved, alvo));
  return guardada && Number.isSafeInteger(guardada.offlineBytes) ? guardada.offlineBytes : null;
}

/** **O estado do ficheiro, em palavras** — *«guardada · 2,3 MB» ou vazio.* */
function estadoDoFicheiro(item) {
  const bytes = bytesDaFaixa(item);
  if (bytes === null) return "";
  const mb = (bytes / 1048576).toFixed(1).replace(".", ",");
  return ` · guardada ${mb} MB`;
}

function sourceBadge(item) {
  const discoveryHint = item?.discoveryMethod === 'lyrics-confirmed' ? ' · encontrada pela letra'
    : item?.discoveryMethod === 'lyrics-suggestion' ? ' · sugestão pelo trecho' : '';
  // =========================================================================
  // O `(19)` — e a etiqueta do ficheiro entra AQUI, para todas as linhas
  // =========================================================================
  // ***E entra no FIM, depois de todos os avisos*** - *porque primeiro vem o
  // que a faixa E, e no fim o que ela CUSTA em disco.*
  //
  // > ### ***"Uma etiqueta: *a fonte, os avisos, e o estado do ficheiro."***
  // =========================================================================
  const ficheiro = estadoDoFicheiro(item);
  // Rótulos antigos também podem dizer "prévia"; o catálogo ainda vai resolver
  // uma fonte. Não reutilize esse aviso nem prometa faixa completa nesta fase.
  if (providerScope(item).scope === "unresolved") {
    const catalog = String(item?.catalogSource ?? item?.source ?? "").toLowerCase();
    return `${NOME_DA_FONTE[catalog] ?? "Catálogo"} · resolver ao tocar${discoveryHint}${ficheiro}`;
  }
  const base = nomeDaFonte(item);
  const incerteza = (item?.casamentoAproximado ? " · casamento aproximado" : "") + discoveryHint;
  if (isPreviewOnly(item)) return `${base} · amostra ${previewSecondsFor(item)}s${incerteza}${ficheiro}`;
  if (isTruncated(item)) return `${base} · toca ~${SEGUNDOS_DO_TETO}s${incerteza}${ficheiro}`;
  // A licença entra no selo: o Internet Archive só aceita Creative Commons,
  // então dizer qual é faz parte de usar o acervo, não é enfeite.
  const licenca = licenseLabel(item);
  // **E o estado do ficheiro no fim** - *o `(19)`: «esta guardada, e ocupa X MB».*
  return licenca ? `${base} · ${licenca}${incerteza}${ficheiro}` : `${base}${incerteza}${ficheiro}`;
}

function storeableTrack(item) {
  return {
    id: item.id, remoteId: item.remoteId, type: item.type, name: item.name,
    ...(item.entryId ? { entryId: item.entryId } : {}),
    creator: item.creator, artworkUrl: item.artworkUrl ?? "", streamUrl: item.streamUrl,
    albumName: typeof item.albumName === "string" ? item.albumName : typeof item.album === "string" ? item.album : "",
    externalUrl: item.externalUrl ?? "", durationSeconds: item.durationSeconds ?? 0,
    source: item.source ?? "", sourceLabel: item.sourceLabel ?? nomeDaFonte(item),
    tags: item.tags ?? [], playbackType: item.playbackType ?? "audio",
    videoId: item.videoId ?? "", spotifyUri: item.spotifyUri ?? "", isrc: item.isrc ?? "",
    // A licenca era capturada e DESCARTADA.
    //
    // `mapInternetArchiveTrack` (providers.js:37) ja REJEITA faixa sem licenca
    // Creative Commons valida —” o filtro existe e funciona. Mas o `licenseUrl`
    // que passou pelo filtro nao era lido por ninguem: nem a interface, nem
    // esta funcao. Resultado: o app exigia a licenca para tocar e nao mostrava
    // QUAL licenca era. Cumprir a regra pela metade e o pior dos dois mundos —”
    // da o trabalho de checar e nao entrega a atribuicao.
    //
    // Isto importa para a sessao salva: se a faixa for restaurada do
    // armazenamento, o dado tem de sobreviver junto.
    licenseUrl: item.licenseUrl ?? "",
    catalogSource: item.catalogSource ?? item.source ?? "",
    metadataSource: item.metadataSource ?? item.catalogSource ?? item.source ?? "",
    playbackSource: item.playbackSource ?? item.source ?? "",
    playbackSourceLabel: item.playbackSourceLabel ?? item.sourceLabel ?? nomeDaFonte(item),
    playbackScope: item.playbackScope ?? providerScope(item)?.scope ?? "full",
    previewSeconds: Number(item.previewSeconds) || 0,
    seekable: item.seekable ?? providerScope(item)?.seekable ?? true,
    truncatedAt: Number(item.truncatedAt) || 0,
    matchConfidence: item.matchConfidence ?? "",
    casamentoAproximado: Boolean(item.casamentoAproximado),
    ...(item.isLive === true ? { isLive: true } : {}),
    ...(item.catalogDurationSeconds != null ? { catalogDurationSeconds: item.catalogDurationSeconds } : {}),
    ...(item.manualRecording ? { manualRecording: true } : {}),
    ...(item.fullOnly ? { fullOnly: true } : {})
  };
}

function flushPlaybackSession() {
  clearTimeout(saveSessionTimer);
  writeStored(SESSION_KEY, {
    version: 1,
    currentTrack: currentTrack ? storeableTrack(currentTrack) : null,
    queueTracks: queueTracks.map(storeableTrack),
    position: restoredPlayback?.position ?? activePosition(),
    // O VOLUME VEM DO DONO. MEDIDO em 20/10/2026: aqui lia `audio.volume`
    // direto — e a partir de `createMediaElementSource` esse valor PARA de
    // refletir o que o usuario ouve. A sessao salva gravaria um volume que nao
    // e o que esta soando, e o restauro traria o valor errado.
    volume: donoDoVolume.valor,
    playbackRate: audio.playbackRate,
    shuffleEnabled,
    repeatMode,
    savedAt: Date.now()
  });
}

function savePlaybackSession() {
  clearTimeout(saveSessionTimer);
  saveSessionTimer = setTimeout(flushPlaybackSession, 180);
}

function recordPlayback(item) {
  if (!item?.id) return;
  writeStored(HISTORY_KEY, mergePlaybackHistory(readPlaybackHistory(), {
    ...storeableTrack(item), playedAt: Date.now()
  }));
  if (activeState.view === "history") renderHistory();
}

function restorePlaybackSession() {
  const restored = normalizePlaybackSession(readStored(SESSION_KEY, null));
  // SEM SESSAO, SEM PLAYER.
  // O mobile.css L226 tem display:grid !important no .player-dock,
  // que vence o display:none do atributo [hidden]. O JS tem de ser explicito.
  if (!restored.currentTrack) {
    playerDock.hidden = true;
    return;
  }
  currentTrack = restored.currentTrack;
  queueTracks = restored.queueTracks.length ? restored.queueTracks : [restored.currentTrack];
  shuffleEnabled = restored.shuffleEnabled;
  repeatMode = restored.repeatMode;
  // A restauracao de sessao passa pelo dono: sem isto, a sessao restauraria o
  // `<audio>` e deixaria o player do YouTube e o localStorage no volume antigo.
  donoDoVolume.definir(restored.volume);
  audio.playbackRate = restored.playbackRate;
  // A mídia só é carregada ao retomar, pelo mesmo fluxo que consulta o cache.
  restoredPlayback = { key: occurrenceKey(restored.currentTrack), position: restored.position };
  pintarOPlayDeTodos("play", "Continuar");
  playerDock.hidden = false;
  playerArt.alt = `Capa de ${restored.currentTrack.name}`;
  aplicarCapa(playerArt, restored.currentTrack.artworkUrl, restored.currentTrack);
  atualizarWaveformDaFaixa(restored.currentTrack);
  playerTitle.textContent = restored.currentTrack.name;
  playerArtist.textContent = `${restored.currentTrack.creator} · ${nomeDaFonte(restored.currentTrack)}`;
  playerSource.href = restored.currentTrack.externalUrl || "https://audius.co";
  // O `playerVolume.value` NAO e escrito aqui. O `donoDoVolume.definir(...)`
  // acima ja o escreve pelo `aoMudar`, com o valor NORMALIZADO. Escrever de
  // novo aqui criava um caminho paralelo: se o dono um dia normalizar ou
  // limitar o valor, o slider mostraria o valor cru e a interface mentiria
  // sobre o volume que esta tocando.
  playbackSpeed.value = String(restored.playbackRate);
  playerVolume.disabled = restored.currentTrack.playbackType === "spotify-embed";
  playbackSpeed.disabled = Boolean(restored.currentTrack.isLive || restored.currentTrack.playbackType === "spotify-embed");
  lyricsToggle.disabled = Boolean(restored.currentTrack.isLive || restored.currentTrack.playbackType === "spotify-embed");
  playerShuffle.setAttribute("aria-pressed", String(restored.shuffleEnabled));
  playerRepeat.setAttribute("aria-pressed", String(restored.repeatMode > 0));
  mostrarIcone(playerRepeat, restored.repeatMode === 2 ? "one" : restored.repeatMode === 1 ? "all" : "off");
  updateMediaSession(restored.currentTrack);
  renderQueue();
  // =========================================================================
  // 2026-10-25 — O BOTAO ACENDIA PELA DECISAO SALVA, E NINGUEM BUSCAVA A LETRA
  // =========================================================================
  // ***O operador descreveu o ciclo exato:*** *«ao desligar o app porem ter
  // deixado a letra tocando com o botao aceso e religar, entao a decisao esta
  // permanecendo mas sem a funcao ativada».*
  //
  // ***E foi MEDIDO, reabrindo com `modoDaLetra = 'sempre'` e uma faixa salva:***
  //
  //     aria-label  : "Letra: sempre"      <<< a DECISAO voltou
  //     painel      : oculto
  //     status      : "Abra a letra para sincronizar com a faixa."
  //     linhas      : 0
  //     /api/lyrics chamado depois de reabrir?  ** False **
  //
  // *Ou seja: o `pintarOBotaoDaLetra` acendia o botao pelo MODO salvo, e o
  // `loadLyrics` — que e' o que CUMPRE a promessa — nunca era chamado no
  // arranque. A promessa e o cumprimento ficaram em funcoes diferentes, e so'
  // uma delas estava aqui.*
  //
  // **Agora a busca roda no arranque, pela MESMA funcao do resto do app.**
  // E o botao NAO acende antes de saber: `marcarBotaoDeLetra` e' quem decide,
  // e ele so' acende quando `renderLyrics` confirma que ha' letra.
  if (letraQuerida() && !restored.currentTrack.isLive) loadLyrics(restored.currentTrack);
}

// ===========================================================================
// A FUNCAO ANTIGA SAIU DAQUI — e o motivo fica registrado
// ===========================================================================
// `renderSidebarFavorites(favorites)` listava as 8 primeiras FAIXAS curtidas na
// barra lateral, cada uma com `playTrack(item, favorites)` no clique.
//
// **Foi ela que produziu o defeito relatado pelo operador:** *"musicas curtidas
// deveria ir para dentro de musicas curtidas e nao virar um album ali em baixo"*.
// Ele clicava na faixa achando que abria a lista, e o app mostrava o album dela.
//
// A substituta e `renderSidebarPlaylists()` (logo abaixo), que lista **colecoes**
// e cujo clique **ABRE a playlist**.


/**
 * Troca qual dos filhos do botao aparece, pelo `data-icon`.
 *
 * Antes isto era `botao.textContent = "▶"`, e o mesmo botao recebia "‡" para
 * pausar. Funcionava, mas cada estado era um GLIFO de uma fonte diferente:
 * "▶" (U+25B6) e "‡" (U+2161, numeral romano dois!), "♡", "✨", "▱", "≡"
 * vem de blocos Unicode distintos, com pesos, alturas e alinhamentos
 * opticos que nao combinam entre si. Era essa a razao de a barra de
 * controles parecer "bem estranha": os icones nao formavam um conjunto.
 *
 * Agora cada estado e um <svg> irmao dentro do botao, e alternar e ligar ou
 * desligar `hidden`. O CSS cuida do `display: none`.
 *
 * Se o botao nao tiver nenhum filho com `data-icon`, nao faz nada —” botoes
 * antigos ou sem SVG seguem com o texto que ja tinham.
 */
function mostrarIcone(botao, nome) {
  if (!botao) return;
  const filhos = botao.querySelectorAll("[data-icon]");
  if (!filhos.length) return;
  // SVGElement does not implement HTMLElement.hidden: assigning that property
  // leaves the actual attribute unchanged, so the play/repeat icons get stuck.
  for (const filho of filhos) filho.toggleAttribute("hidden", filho.dataset.icon !== nome);
}

/**
 * A BIBLIOTECA DA BARRA LATERAL — **as PLAYLISTS, nao as faixas curtidas**.
 *
 * ===========================================================================
 * O DEFEITO, relatado pelo operador com uma captura
 * ===========================================================================
 * *"musicas curtidas deveria ir para dentro de musicas curtidas e nao virar um
 * album ali em baixo de musicas curtidas"*
 *
 * MEDIDO em `app.js:897-920`: a sidebar listava **as primeiras 8 FAIXAS
 * curtidas** (`favorites.slice(0, 8)`), e cada uma tinha
 * `playTrack(item, favorites)` no clique.
 *
 * **O resultado visual:** "Musicas curtidas · N faixas" (o link, que ABRE a
 * lista) e **logo abaixo uma faixa solta** — que ao ser clicada TOCA e faz o app
 * mostrar o card de album dela. O usuario clica na faixa achando que abre a
 * lista, e ve um album.
 *
 * **E o proprio CSS ja sabia:** `styles.css:479` esconde `.sidebar-favorites`
 * quando a barra encolhe — sinal de que aquelas linhas **nao eram essenciais**.
 *
 * ===========================================================================
 * O QUE UMA BIBLIOTECA MOSTRA
 * ===========================================================================
 * **Colecoes, nao faixas.** "Musicas curtidas" e uma; as playlists sao as
 * outras. Uma faixa avulsa nao e uma biblioteca — e por isso que o Spotify
 * mostra "Musicas curtidas", "Albuns" e "Artistas" ali, nunca musicas soltas.
 *
 * **Clicar numa playlist ABRE a playlist** — que e exatamente o comportamento
 * que o operador descreveu como certo: *"deveria ir para dentro"*.
 */
function renderSidebarPlaylists() {
  if (!sidebarFavorites) return;
  // =====================================================================
  // 2026-10-27 - A SIDEBAR PASSA A DESENHAR A *FILA* — playlists E pastas
  // =====================================================================
  // *O operador, e o modelo dele e' o do Discord:*
  //
  // > ### ***«as pastas nao necessariamente ficam abaixo das playlists; podem
  // > ### ficar em qualquer lugar, ja que ela vai ficar no lugar da playlist
  // > ### onde estava antes de ser criada — igual quando criamos pasta de
  // > ### grupos no Discord»***
  //
  // *Logo: **uma so' lista**, e o `itensDoDock()` (do `folders.mjs`) e' o
  // unico sitio que sabe a ordem.*
  //
  // *E «Musicas curtidas» nao entra aqui:* *ela tem a entrada propria no topo
  // (`index.html`), e e' por isso que **nada a pode passar**.*
  // =====================================================================
  const estado = estadoDasPastas();
  const itens = itensDoDock(estado);

  // ---------------------------------------------------------------------
  // *A FILA — a posicao ANTES de desenhar** (e' o `First` do FLIP)
  // ---------------------------------------------------------------------
  const posicoesAntes = new Map();
  for (const el of sidebarFavorites.children) {
    if (!el.dataset?.id) continue;
    posicoesAntes.set(el.dataset.id, el.getBoundingClientRect().top);
  }

  if (!itens.length) {
    // Sem playlist nenhuma, a area fica vazia — e a dica ensina como criar.
    // **Nao um "nenhuma playlist" que ocupa espaco sem dizer o que fazer.**
    const dica = document.createElement("p");
    dica.className = "sidebar-vazio";
    dica.textContent = "Crie uma playlist no + acima.";
    sidebarFavorites.replaceChildren(dica);
    return;
  }

  sidebarFavorites.replaceChildren(...itens.slice(0, 12).map((item) => (
    item.tipo === "pasta"
      ? linhaDePasta(item.pasta, item.playlists)
      : linhaDePlaylist(item.playlist)
  )));

  animarAFilaDaSidebar(posicoesAntes);
  ligarOAlvoDeRaiz();
}

// ===========================================================================
// 2026-10-27 — A LISTA E' O ALVO DE «RAIZ» — *arrastar para fora de uma pasta*
// ===========================================================================
// *O operador:* ***«adicionar mecanica tanto de arrastar pra fora».***
//
// *MEDIDO antes:* *`a lista tem data-drop-raiz? false`* — *nao havia alvo.*
//
// *Agora a propria `.sidebar-favorites` aceita o `drop`:* *largar aqui uma
// playlist que estava numa pasta **solta-a** (`soltarNaRaiz`).* *O aviso e' a
// moldura `.is-drop-raiz` na lista — *um destino diferente das linhas, porque a
// acao tambem e' diferente.*
//
// *Nao ha' conflito com as linhas:* *o `drop` de uma linha chama
// `stopPropagation()` — *logo uma linha dentro da lista ganha sempre a' lista.*
// ===========================================================================
function ligarOAlvoDeRaiz() {
  // =====================================================================
  // 2026-10-27 — A ZONA PASSOU DA LISTA PARA A SECCAO INTEIRA
  // =====================================================================
  // ***`sidebarFavorites` -> `sidebarLibrary`.***
  //
  // *MEDIDO: a lista tem `h=112` e os itens ocupam `112` — **vazio: zero**.*
  // *E **337px** abaixo da lista nao aceitavam nada.*
  //
  // *O operador:* ***«vai que o usuario quer puxar e por mais pra baixo e
  // acabar nao vendo a aba de selecao tracejada».***
  //
  // *Agora a zona e' o cabecalho + a lista + o vazio abaixo — *e a moldura
  // desenha-se nela inteira, por isso esta' sempre a' vista.*
  // =====================================================================
  const zona = sidebarLibrary ?? sidebarFavorites;
  if (!zona || zona.dataset.raizLigada === "true") return;
  zona.dataset.raizLigada = "true";

  /**
   * *A playlist pode ser solta aqui?* — *e ela esta' numa pasta?*
   *
   * *Uma funcao so', porque **tres** eventos precisam da mesma resposta:*
   * `dragenter`, `dragover` e `drop`. *Tres copias da mesma condicao seriam
   * tres sitios para divergirem.*
   */
  const vale = (evento) => {
    const arrastado = oQueEstaArrastado(evento);
    if (!arrastado || arrastado.tipo !== "playlist") return null;
    // *so' faz sentido se ela estiver numa pasta — *na raiz, largar na raiz nao e' nada*
    const emAlguma = (estadoDasPastas().pastas ?? []).some(
      (p) => (p.playlists_internas ?? []).includes(arrastado.id),
    );
    return emAlguma ? arrastado : null;
  };

  // =====================================================================
  // 2026-10-27 — `dragenter` TAMBEM MARCA, e o `dragleave` nao se engana
  // =====================================================================
  // ***O `dragenter` existe e eu nao o tratava.*** *Um arrasto a serio dispara
  // `dragenter` ao entrar num elemento, e **o `dragleave` da zona dispara
  // sempre que o rato passa de uma linha para outra** — *porque a linha e' filha,
  // e a partir do momento em que o rato entra nela, a zona *"perde"* o alvo.*
  //
  // *Com `dragenter` a marcar, o aviso reaparece logo a seguir.* *E o
  // `dragleave` passou a olhar para o `relatedTarget`:* *sair para dentro da
  // propria zona nao e' sair.*
  // =====================================================================
  // =====================================================================
  // 2026-10-27 — ***AS DUAS MOLDURAS NUNCA COMPETEM***
  // =====================================================================
  // *O operador:* ***«pode acabar caindo dentro de outra pasta».***
  //
  // *Saiao as duas acesas ao mesmo tempo:* *a moldura da raiz (na seccao, que
  // **contem** as pastas) e a da pasta.* *E uma moldura a' volta de uma pasta
  // que faz outra coisa e' uma pergunta — *«afinal onde vou cair?»*
  //
  // ***A regra: quem esta' debaixo do RATO manda.***
  //
  // ***E o primeiro desenho desta regra estava errado:*** *eu lia
  // `evento.target`, — *mas o `dragover` e' despachado na ZONA, logo o `target`
  // e' a zona e nao a pasta.* ***MEDIDO: `sobreAPasta -> raiz=true pasta=true`,
  // os dois acesos.*** *A pergunta certa e' «o que esta' no PONTO do rato?» —
  // *e isso e' o `elementFromPoint` com o `clientX/clientY`.*
  // =====================================================================
  const pastaAoPonteiro = (evento) => {
    if (!Number.isFinite(evento.clientX)) return null;
    const el = document.elementFromPoint(evento.clientX, evento.clientY);
    return el instanceof Element ? el.closest(".sidebar-pasta") : null;
  };

  /** *Acende so' uma das duas: a pasta debaixo do rato, ou a raiz.* */
  const acender = (evento) => {
    const pasta = pastaAoPonteiro(evento);
    zona.classList.toggle("is-drop-raiz", !pasta);
    // *as pastas que NAO estao debaixo do rato apagam-se*
    for (const p of sidebarFavorites?.querySelectorAll(".sidebar-pasta") ?? []) {
      if (p !== pasta) p.classList.remove("is-drop-into", "is-drop-target");
    }
    return pasta;
  };

  zona.addEventListener("dragenter", (evento) => {
    if (!vale(evento)) return;
    evento.preventDefault();
    acender(evento);
  });

  zona.addEventListener("dragover", (evento) => {
    if (!vale(evento)) return;
    evento.preventDefault();
    if (evento.dataTransfer) evento.dataTransfer.dropEffect = "move";
    acender(evento);
  });

  zona.addEventListener("dragleave", (evento) => {
    // *sair para dentro da zona (para uma linha, ou para o vazio) nao e' sair*
    const para = evento.relatedTarget;
    if (para && zona.contains(para)) return;
    zona.classList.remove("is-drop-raiz");
    for (const p of sidebarFavorites?.querySelectorAll(".sidebar-pasta") ?? []) {
      p.classList.remove("is-drop-into", "is-drop-target");
    }
  });

  zona.addEventListener("drop", (evento) => {
    zona.classList.remove("is-drop-raiz");
    // *uma linha que ja' tratou o drop chama `stopPropagation` — *nao chegamos aqui*
    const arrastado = vale(evento);
    if (!arrastado) return;
    evento.preventDefault();
    const estado = estadoDasPastas();
    const nome = readPlaylists().find((p) => p.id === arrastado.id)?.nome ?? "A playlist";
    gravarOEstadoDasPastas(soltarNaRaiz(estado, arrastado.id));
    notify(`«${nome}» está de volta na sua biblioteca.`);
  });
}

/**
 * **A «fila»** — *quem mudou de posicao desliza ate' a nova.*
 *
 * ***O operador:*** *«adicionar uma animacao de "fila" ali caso eu queira subir
 * uma playlist ou uma pasta pra cima, so' arrastar».*
 *
 * *E o FLIP:* *tenho o `First` (a posicao antes), o `Last` e' a posicao agora,
 * e o `Invert` e' desenhar o item **onde estava** e animar ate' ao sitio novo.*
 * *O `Play` e' o `transform: translate → 0`.*
 *
 * *Sem isto, a lista **salta** — *e o olho perde de vista o que mudou.*
 */
function animarAFilaDaSidebar(posicoesAntes) {
  if (!sidebarFavorites || !posicoesAntes.size) return;
  // *quem pediu menos movimento nao desliza*
  if (movimentoReduzido()) return;   // *a funcao do app, nao um matchMedia novo*
  if (!Element.prototype.animate) return;

  for (const el of sidebarFavorites.children) {
    const id = el.dataset?.id;
    if (!id) continue;
    const antes = posicoesAntes.get(id);
    if (antes === undefined) continue;          // *item novo: nao desliza*
    const depois = el.getBoundingClientRect().top;
    const delta = antes - depois;
    if (!delta) continue;                        // *nao se mexeu*
    el.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
      { duration: 180, easing: "cubic-bezier(.2, .8, .3, 1)" },
    );
  }
}

/** **A linha de uma PLAYLIST** — *o que ja' existia, agora numa funcao.* */
function linhaDePlaylist(lista) {
  const linha = document.createElement("a");
  linha.className = "sidebar-favorite";
  // UM LINK com `href` de rota — e nao um `div` com `click`.
  // **A diferenca importa:** um link tem o comportamento de navegacao do
  // navegador (abrir em nova aba, copiar endereco, voltar) de graca.
  linha.href = `#/playlist/${encodeURIComponent(lista.id)}`;
  linha.setAttribute("aria-label", `Abrir a playlist ${lista.nome}`);

  let midia;
  const capasMini = !lista.capaPersonalizada ? selecionarCapasMosaico(lista.faixas ?? []) : [];
  if (capasMini.length >= 2) {
    midia = document.createElement("span");
    midia.className = "sidebar-pasta-mosaico capa-mosaico-2x2";
    midia.setAttribute("aria-hidden", "true");
    midia.dataset.n = String(Math.min(4, capasMini.length));
    for (let i = 0; i < Math.min(4, capasMini.length); i += 1) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      aplicarCapa(img, capasMini[i], lista.faixas?.[i] ?? { name: lista.nome });
      midia.append(img);
    }
  } else {
    midia = document.createElement("img");
    const capaUrl = capaDaPlaylist(lista);
    const capaItem = lista.faixas?.[0];
    aplicarCapa(midia, capaUrl || capaItem?.artworkUrl, capaItem ?? { name: lista.nome });
    midia.alt = "";
  }

  const texto = document.createElement("span");
  const nome = document.createElement("strong");
  nome.textContent = lista.nome;
  const contagem = document.createElement("small");
  const n = (lista.faixas ?? []).length;
  contagem.textContent = n === 1 ? "1 faixa" : `${n} faixas`;
  texto.append(nome, contagem);

  linha.append(midia, texto);
  linha.draggable = true;
  linha.dataset.tipo = "playlist";
  linha.dataset.id = lista.id;
  linha.addEventListener("contextmenu", (evento) => openPlaylistMenu(evento, lista));
  ligarOArrastarDaLinha(linha);
  return linha;
}

/**
 * **A linha de uma PASTA** — *o mosaico das capas, e o clique que abre o balao.*
 *
 * *A miniatura e' um mosaico de 1 a 4 capas:* *a pasta mostra **o que tem
 * dentro**, em vez de um icone de pasta generico.*
 *
 * *E a linha e' `draggable` — *ela tambem se arrasta, como qualquer item da
 * fila.*
 */
function linhaDePasta(pasta, playlistsInternas) {
  const linha = document.createElement("button");
  linha.type = "button";
  linha.className = "sidebar-favorite sidebar-pasta";
  linha.setAttribute("aria-label", `Abrir a pasta ${pasta.nome}`);
  linha.setAttribute("aria-haspopup", "dialog");
  linha.setAttribute("aria-expanded", "false");

  const mosaico = document.createElement("span");
  mosaico.className = "sidebar-pasta-mosaico";
  mosaico.setAttribute("aria-hidden", "true");
  const capas = playlistsInternas
    .map((p) => p?.faixas?.[0]?.artworkUrl)
    .filter(Boolean)
    .slice(0, 4);
  if (capas.length) {
    for (const url of capas) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      aplicarCapa(img, url, { name: pasta.nome });
      mosaico.append(img);
    }
    mosaico.dataset.n = String(capas.length);
  } else {
    // *pasta vazia: nada de imagens quebradas*
    const vazio = document.createElement("span");
    vazio.className = "sidebar-pasta-vazia";
    mosaico.append(vazio);
  }

  const texto = document.createElement("span");
  const nome = document.createElement("strong");
  nome.textContent = pasta.nome;
  const contagem = document.createElement("small");
  const n = playlistsInternas.length;
  contagem.textContent = n === 0 ? "Vazia" : (n === 1 ? "1 playlist" : `${n} playlists`);
  texto.append(nome, contagem);

  linha.append(mosaico, texto);
  linha.draggable = true;
  linha.dataset.tipo = "pasta";
  linha.dataset.id = pasta.id;
  linha.addEventListener("click", () => abrirOBalaoDaPasta(pasta));
  linha.addEventListener("contextmenu", (evento) => openPlaylistMenu(evento, null, pasta));
  ligarOArrastarDaLinha(linha);
  return linha;
}

// ===========================================================================
// 2026-10-27 - ARRASTAR NA SIDEBAR — *a «fila»*
// ===========================================================================
// ***O operador:***
//
// > ### ***«adicionar uma animacao de "fila" ali caso eu queira subir uma
// > ### playlist ou uma pasta pra cima, so' arrastar»***
//
// *E o mecanismo e' o **mesmo** que o app ja' usa na fila de reproducao*
// (`app.js`, o `dragstart`/`dragover`/`drop` das linhas da fila):* *gravar o id
// arrastado, `preventDefault` no `dragover` para autorizar o drop, e aplicar no
// `drop`.* ***Um segundo mecanismo de arrastar seria o `#301` outra vez.***
//
// A POLITICA, e ela resolve uma ambiguidade:
//   *soltar sobre uma **playlist** ............ reordena (fica no lugar dela)*
//   *soltar sobre a metade de CIMA de uma pasta . reordena*
//   *soltar sobre a metade de BAIXO de uma pasta  ***entra na pasta***
//
// *Sem isso, «soltar numa pasta» significaria duas coisas ao mesmo tempo.*
// ===========================================================================
let itemArrastadoDaSidebar = null;

/** *Onde o rato esta', em fraccao da altura da linha: 0 no topo, 1 no fim.* */
function fraccaoNaLinha(evento, elemento) {
  const r = elemento.getBoundingClientRect();
  if (!r.height) return 0.5;
  return Math.min(1, Math.max(0, (evento.clientY - r.top) / r.height));
}

/**
 * **Que item está a ser arrastado, segundo o EVENTO.**
 *
 * ***MEDIDO: a primeira versão só lia a variável do módulo*** *— *que só o
 * `dragstart` preenche.* *Se por qualquer motivo o `dragstart` não correr (ou o
 * arrastar vier de fora do app), **o `drop` ficava morto em silêncio.**
 *
 * *O padrão da fila de reprodução (`app.js`, o `drop` das linhas) faz o certo:*
 * ***«`filaArrastada ?? getData('text/plain')`»** — *a variável **ou** o dado do
 * `dataTransfer`.* *Isto é o mesmo.*
 */
function itemArrastado(evento) {
  if (itemArrastadoDaSidebar) return itemArrastadoDaSidebar;
  try {
    const texto = evento.dataTransfer?.getData("text/plain") ?? "";
    const [tipo, ...resto] = texto.split(":");
    const id = resto.join(":");
    if ((tipo === "playlist" || tipo === "pasta") && id) return { tipo, id };
  } catch { /* sem `dataTransfer` */ }
  return null;
}

// ===========================================================================
// 2026-10-27 — ***O `getData` ESTA' VAZIO NO `dragover`, E ISSO PARAVA O DROP***
// ===========================================================================
// *O operador:* ***«ainda bloqueia a acao de retirar a playlist arrastando».***
//
// ***MEDIDO na especificacao, e explica tudo:*** *durante o `dragover` e o
// `dragenter`, o `dataTransfer.getData()` devolve **string vazia** — o dado so'
// fica legivel no `drop`, e depois do `dragstart` por seguranca.*
//
// *O `itemArrastadoDaSidebar` era preenchido **so' pelo `dragstart` das linhas
// da sidebar** — *e os itens do **balao** nao o preenchiam.* *Logo, ao arrastar
// do balao:*
//
//     dragenter/dragover -> itemArrastado() -> null -> SEM `preventDefault`
//     drop               -> o browser RECUSA o drop
//     e o item e' um `<a href="#/playlist/...">` -> **o link ABRE**
//
// ***Que e' exactamente «bloqueia a acao»:*** *a playlist abria em vez de sair
// da pasta.*
//
// *A cura: uma variavel de modulo, preenchida no `dragstart` **de qualquer
// origem** (sidebar ou balao), e limpa no `dragend`.* *E' o que o `getData` nao
// pode fazer no `dragover`.*
// ===========================================================================
let itemArrastadoDoBalao = null;

/** *O que esta' a ser arrastado, venha ele da sidebar ou do balao.* */
function oQueEstaArrastado(evento) {
  if (itemArrastadoDaSidebar) return itemArrastadoDaSidebar;
  if (itemArrastadoDoBalao) return itemArrastadoDoBalao;
  return itemArrastado(evento);   // *no `drop` o `getData` ja' funciona*
}

/** **Liga o arrastar a uma linha da sidebar** — *playlist ou pasta.* */
function ligarOArrastarDaLinha(linha) {
  const tipo = linha.dataset.tipo;
  const id = linha.dataset.id;
  if (!tipo || !id) return;

  linha.addEventListener("dragstart", (evento) => {
    itemArrastadoDaSidebar = { tipo, id };
    linha.classList.add("is-dragging");
    // *o Firefox exige `setData` para o arrastar comecar*
    try { evento.dataTransfer.setData("text/plain", `${tipo}:${id}`); } catch { /* opcional */ }
    if (evento.dataTransfer) evento.dataTransfer.effectAllowed = "move";
  });

  linha.addEventListener("dragend", () => {
    itemArrastadoDaSidebar = null;
    linha.classList.remove("is-dragging");
    sidebarFavorites?.querySelectorAll(".is-drop-target, .is-drop-into, .is-drop-juntar")
      .forEach((el) => el.classList.remove("is-drop-target", "is-drop-into", "is-drop-juntar"));
  });

  linha.addEventListener("dragover", (evento) => {
    const arrastado = oQueEstaArrastado(evento);
    if (!arrastado || arrastado.id === id) return;
    // *`preventDefault` e' o que autoriza o drop — sem ele o browser recusa*
    evento.preventDefault();
    if (evento.dataTransfer) evento.dataTransfer.dropEffect = "move";
    const emBaixo = fraccaoNaLinha(evento, linha) > 0.5;
    // =====================================================================
    // 2026-10-27 — QUATRO ZONAS, quatro respostas
    // =====================================================================
    // *O operador:* ***«automaticamente ao por uma playlist em cima de outra ja
    // criar a pasta».***
    //
    //     sobre uma PLAYLIST, em baixo ... ***cria a pasta com as duas***
    //     sobre uma PASTA, em baixo ........ entra na pasta
    //     em cima (os dois casos) .......... reordena
    //
    // *E as tres tem de se distinguir a' vista:* *uma linha (reordenar), o item
    // aceso (entrar) e o item aceso **com o sinal de mais** (juntar).*
    // =====================================================================
    const juntar = tipo === "playlist" && arrastado.tipo === "playlist" && emBaixo;
    const dentro = tipo === "pasta" && arrastado.tipo === "playlist" && emBaixo;
    linha.classList.toggle("is-drop-juntar", juntar);
    linha.classList.toggle("is-drop-into", dentro);
    linha.classList.toggle("is-drop-target", !juntar && !dentro);
  });

  linha.addEventListener("dragleave", () => {
    linha.classList.remove("is-drop-target", "is-drop-into", "is-drop-juntar");
  });

  linha.addEventListener("drop", (evento) => {
    evento.preventDefault();
    evento.stopPropagation();
    linha.classList.remove("is-drop-target", "is-drop-into", "is-drop-juntar");
    const arrastado = oQueEstaArrastado(evento);
    itemArrastadoDaSidebar = null;
    if (!arrastado || arrastado.id === id) return;

    const estado = estadoDasPastas();
    const emBaixo = fraccaoNaLinha(evento, linha) > 0.5;

    // ---- JUNTAR: uma playlist sobre outra, em baixo -> pasta nova ----
    if (tipo === "playlist" && arrastado.tipo === "playlist" && emBaixo) {
      const { estado: proximo, idPasta, motivo } = criarPastaComDuas(estado, arrastado.id, id);
      if (!idPasta) { if (motivo) notify(motivo); return; }
      gravarOEstadoDasPastas(proximo);
      notify("Pasta criada. Dê-lhe um nome no botão direito.");
      return;
    }

    // ---- ENTRAR NA PASTA (a metade de baixo de uma pasta) ----
    if (tipo === "pasta" && arrastado.tipo === "playlist" && emBaixo) {
      // =================================================================
      // 2026-10-27 — DUAS INTENCOES, e a origem decide
      // =================================================================
      // *O operador:* ***«arrastar pra dentro de outra pasta».***
      //
      //     a playlist vinha de OUTRA pasta -> **MOVE** (sai de la', entra aqui)
      //     a playlist vinha da raiz ....... **ENTRA** (fica nos dois? nao — ela
      //                                       so' pode estar aqui, entao tambem move)
      //
      // *Na pratica o arrastar **move sempre**:* *a intencao de arrastar nao e'
      // «acrescentar a mais uma pasta» — *para isso existe o `->`.*
      // *E o `moverEntrePastas` ja' sabe recusar quando nao ha' nada a fazer.*
      // =================================================================
      const vinhaDeOutra = (estado.pastas ?? []).some(
        (p) => p.id !== id && (p.playlists_internas ?? []).includes(arrastado.id),
      );
      if (vinhaDeOutra) {
        const { estado: proximo, movida } = moverEntrePastas(estado, arrastado.id, id);
        if (!movida) { notify("Não há nada a mover."); return; }
        const nomePasta = (estado.pastas ?? []).find((p) => p.id === id)?.nome ?? "a pasta";
        gravarOEstadoDasPastas(proximo);
        notify(`Mudou para a pasta «${nomePasta}».`);
        return;
      }
      const pode = podeEntrarNaPasta(estado, arrastado.id, id);
      if (!pode.pode) {
        // *a confirmacao do operador: «deve ter a confirmacao caso tente
        // colocar ela na mesma pasta»*
        notify(pode.motivo);
        return;
      }
      gravarOEstadoDasPastas(moverParaPasta(estado, arrastado.id, id));
      return;
    }

    // ---- REORDENAR ----
    const de = (estado.ordem ?? []).findIndex((i) => i.id === arrastado.id);
    let para = (estado.ordem ?? []).findIndex((i) => i.id === id);
    if (de < 0 || para < 0) return;
    // *se vem de cima, ao cair «antes» o indice ja' conta com a remocao*
    if (de < para) para -= 1;
    if (de === para) return;
    gravarOEstadoDasPastas(moverNaFilaDasPastas(estado, de, para));
  });
}

function updateFavoriteUI() {
  const favorites = readFavorites();
  const ids = new Set(favorites.map((item) => item.id));
  favoriteCount.textContent = String(favorites.length);
  // A sidebar mostra as PLAYLISTS — ver `renderSidebarPlaylists`. As curtidas
  // aparecem so na contagem (`sidebar-liked-meta`, logo acima), porque a
  // entrada "Musicas curtidas" ja e o caminho para elas.
  //
  // O `#1753` — *e a palavra «faixas» estava FIXA no `index.html`*
  // =========================================================================
  // ***MEDIDO na ronda 14, no print:*** *com **uma** faixa guardada, *o cartao
  // dizia **«1 faixas»** — *porque o **numero** era escrito aqui *e a
  // **palavra** estava no HTML.*
  //
  // > ### ***"E o `#1150`: *um texto que devia ser **um so** estava
  // > ### **partido em dois** — *e os dois nao podem concordar."***
  //
  // ***E o molde do singular ja existe em SEIS sitios deste ficheiro***
  // (`L2878`, `L2967`, `L3010`, `L3057`, `L3440`, `L6356`).
  //
  // > ### ***"E o `#176` pela **vigesima-quarta** vez: *o molde esta no
  // > ### ficheiro — *e faltava usa-lo **aqui**."***
  // =========================================================================
  if (sidebarLikedMeta) {
    sidebarLikedMeta.textContent =
      `${favorites.length} ${favorites.length === 1 ? "faixa" : "faixas"}`;
  }
  renderSidebarPlaylists();
  document.querySelectorAll("[data-favorite-id]").forEach((button) => {
    const pressed = ids.has(button.dataset.favoriteId);
    button.setAttribute("aria-pressed", String(pressed));
    mostrarIcone(button, pressed ? "heart-filled" : "heart");
    // ***O `#1952` — *e o rotulo diz o que o CORACAO quer dizer.***
    // *Um `+` diz «**biblioteca**»; *um **coracao** diz «**gostei**».
    // *E com o coracao de volta ao botao (`#1952`), *o rotulo acompanha-o —
    // *e o `#1934` (o desenho e a palavra a falarem de coisas diferentes) fica
    // resolvido pelo lado do **desenho**.*
    button.setAttribute("aria-label", pressed ? "Remover dos que gostei" : "Gostei");
  });
  const vtrFav = byId("vtr-favorite");
  if (currentTrack) {
    const pressed = ids.has(currentTrack.id);
    for (const botao of [playerFavorite, vtrFav].filter(Boolean)) {
      botao.setAttribute("aria-pressed", String(pressed));
      botao.classList.toggle("is-favorito", pressed);
      mostrarIcone(botao, pressed ? "heart-filled" : "heart");
      const rotulo = pressed ? "Remover dos que gostei" : "Gostei";
      botao.setAttribute("aria-label", rotulo);
      botao.title = rotulo;
    }
  } else if (vtrFav) {
    vtrFav.setAttribute("aria-pressed", "false");
    vtrFav.classList.remove("is-favorito");
    mostrarIcone(vtrFav, "heart");
  }
  if (typeof sincronizarBotoesAdicionarPlaylist === "function") {
    sincronizarBotoesAdicionarPlaylist(currentTrack);
  }
}

function sincronizarBotoesAdicionarPlaylist(faixa = currentTrack) {
  const botoes = [byId("player-add-playlist"), byId("vtr-add-playlist")].filter(Boolean);
  if (!botoes.length) return;
  const ids = faixa?.id ? playlistsQueContemFaixa(readPlaylists(), faixa.id) : [];
  const emPlaylist = ids.length > 0;
  const rotulo = emPlaylist
    ? `Salva em ${ids.length} ${ids.length === 1 ? "playlist" : "playlists"} — clique para gerenciar`
    : "Adicionar a uma playlist";
  for (const btn of botoes) {
    btn.setAttribute("aria-pressed", String(emPlaylist));
    btn.setAttribute("aria-label", rotulo);
    btn.title = rotulo;
    mostrarIcone(btn, emPlaylist ? "check-circle" : "plus-circle");
  }
}

function pulsarCoracoesFavorito() {
  for (const botao of [playerFavorite, byId("vtr-favorite")].filter(Boolean)) {
    botao.classList.remove("coracao-pulso");
    void botao.offsetWidth;
    botao.classList.add("coracao-pulso");
    setTimeout(() => botao.classList.remove("coracao-pulso"), 520);
  }
}

function toggleFavorite(item) {
  const favorites = readFavorites();
  const exists = favorites.some((entry) => entry.id === item.id);
  const next = exists ? favorites.filter((entry) => entry.id !== item.id) : [storeableTrack(item), ...favorites];
  writeStored(FAVORITES_KEY, next);
  updateFavoriteUI();
  if (!exists && currentTrack && currentTrack.id === item.id) pulsarCoracoesFavorito();
  notify(exists ? "Removida das Músicas curtidas." : "Adicionada às Músicas curtidas.");
  // O CARD DAS CURTIDAS PRECISA ATUALIZAR DE QUALQUER TELA.
  //
  // Antes: `if (activeState.view === "library") renderLibrary()`. Curtindo pela
  // busca, pela home ou pelo player, a sidebar atualizava (updateFavoriteUI) mas
  // a grade da biblioteca ficava velha — o usuário curtia e não via nada mudar,
  // e concluía que a curtida não tinha funcionado.
  //
  // renderPlaylistSection() é barato e mexe só na seção de listas; chamá-lo
  // sempre não custa nada e elimina a inconsistência.
  renderPlaylistSection();
  if (activeState.view === "library") renderLibrary();
}

function notify(message, isError = false) {
  clearTimeout(toastTimer);
  toast.textContent = String(message).replace(/<[^>]+>/g, "");
  toast.style.background = isError ? "#a32626" : "#27793f";
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
}

function createFavoriteButton(item, className = "favorite-button") {
  const button = document.createElement("button");
  button.className = className;
  button.type = "button";
  button.dataset.favoriteId = item.id;
  button.addEventListener("click", () => toggleFavorite(item));
  // =========================================================================
  // O `#2547` — *e o botao diz o que faz*
  // =========================================================================
  // ***MEDIDO na ronda 3:*** *o botao era criado **vazio** — *`innerHTML: ""` —
  // *e o CSS da'-lhe fundo `rgb(245, 107, 168)` e `border-radius: 50%` *— *e o
  // resultado era uma **bolha rosa sem sinal nenhum**.
  //
  // > ### ***"E o operador: *«esse botao faz o que nao tem nada sinalizando,
  // > ### coloque algo para sinalizar o que ele faz»."***
  //
  // ***E o mecanismo ja' existia*** *— *o `mostrarIcone` **ja'** era chamado
  // sobre **todos** os `[data-favorite-id]` (`L1820`), *e o CSS do estado
  // `[aria-pressed="true"]` **ja'** estava (`styles.css` `L1303`).
  // ***Faltava o desenho.***
  //
  // ***E o coracao vem do `#player-favorite`*** *(`index.html` `L538`) —
  // *as **mesmas** duas marcas (`#176`: *a peca ja' esta' no ficheiro), *e o
  // `mostrarIcone` troca-as pelo `data-icon`.
  // =========================================================================
  button.title = "Gostei";
  button.innerHTML =
    '<svg viewBox="0 0 512 512" aria-hidden="true" focusable="false" fill="currentColor">'
    + '<path data-icon="heart" d="M225.8 468.2l-2.5-2.3L48.1 303.2C17.4 274.7 0 234.7 0 192.8v-3.3c0-70.4 50-130.8 119.2-144C158.6 37.9 198.9 47 231 69.6c9 6.4 17.4 13.8 25 22.3c4.2-4.8 8.7-9.2 13.5-13.3c3.7-3.2 7.5-6.2 11.5-9c0 0 0 0 0 0C313.1 47 353.4 37.9 392.8 45.4C462 58.6 512 119.1 512 189.5v3.3c0 41.9-17.4 81.9-48.1 110.4L288.7 465.9l-2.5 2.3c-8.2 7.6-19 11.9-30.2 11.9s-22-4.2-30.2-11.9zM239.1 145c-.4-.3-.7-.7-1-1.1l-17.8-20c0 0-.1-.1-.1-.1c0 0 0 0 0 0c-23.1-25.9-58-37.7-92-31.2C81.6 101.5 48 142.1 48 189.5v3.3c0 28.5 11.9 55.8 32.8 75.2L256 430.7 431.2 268c20.9-19.4 32.8-46.7 32.8-75.2v-3.3c0-47.3-33.6-88-80.1-96.9c-34-6.5-69 5.4-92 31.2c0 0 0 0-.1 .1s0 0-.1 .1l-17.8 20c-.3 .4-.7 .7-1 1.1c-4.5 4.5-10.6 7-16.9 7s-12.4-2.5-16.9-7z"/>'
    + '<path data-icon="heart-filled" hidden d="M47.6 300.4L228.3 469.1c7.5 7 17.4 10.9 27.7 10.9s20.2-3.9 27.7-10.9L464.4 300.4c30.4-28.3 47.6-68 47.6-109.5v-5.8c0-69.9-50.5-129.5-119.4-141C347 36.5 300.6 51.4 268 84L256 96 244 84c-32.6-32.6-79-47.5-124.6-39.9C50.5 55.6 0 115.2 0 185.1v5.8c0 41.5 17.2 81.2 47.6 109.5z"/>'
    + "</svg>";
  return button;
}

// ===========================================================================
// O `(5)` DO OPERADOR — «o circulo amarelo... ainda nao sei oq e e nao tem emoji»
// ===========================================================================
// **MEDIDO em 22/10/2026, com `sondas/o-circulo-amarelo.py`, na pesquisa:**
//
//     ** 12 vezes ** play-button  58x44  fundo ** rgb(245,189,79) **  raio ** 999px **
//                                      ^^^ o `--brand` (o ambar)   ^^^ é isto que faz o CIRCULO
//                                     e o texto de todos eles = ** "Abrir" **
//
// ***E o comando `grep` deu-me os quatro botoes, e nenhum tem icone:***
//
//     L1515  createPlayButton(item, label = ** "Ouvir" **)      textContent, e mais nada
//     L1839  open.textContent = ** "Abrir" **                   textContent, e mais nada
//     L1849  connect.textContent = ** "Conectar YouTube" **     textContent, e mais nada
//     L1633  link.textContent = `Abrir na ${...}`               textContent, e mais nada
//
// > ### ***"Nao e um botao misterioso: *e o botao CERTO sem sinal nenhum.***
// >
// > ### ***"E o operador disse-o com precisao: *«nao sei o que e» e «nao tem emoji»
// > ### — *as duas sao a MESMA falta: *o botao nao diz o que faz antes de se ler."***
//
// ---------------------------------------------------------------------------
// E O ROTULO SOZINHO NAO CHEGA
// ---------------------------------------------------------------------------
// ***«Abrir» o que?*** *A fonte, o YouTube, a coleccao, ou o site?*
// *A palavra esta certa e nao responde — *e o icone responde **antes** da leitura.*
//
// ---------------------------------------------------------------------------
// E O ICONE VAI NO MESMO PADRAO DOS OUTROS 59
// ---------------------------------------------------------------------------
// ***O `index.html` tem 59 `<svg data-icon>` — *e o formato e este, copiado de la:***
//
//     <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"
//          data-icon="play" fill="currentColor"><path d="..."/></svg>
//
// ***E o `mostrarIcone` (L1353) alterna pelo `data-icon` — *e aceita `<path>` e `<svg>`.*
//
// > ### ***"Uma funcao para os QUATRO, e nao quatro copias — *e o mesmo gesto que o
// > ### `pintarOPlayDeTodos` e o `espelharOsControlesNaVitrine` ja fazem."***
// ===========================================================================
const ICONE_DO_BOTAO = {
  // **Os desenhos**, no `viewBox 0 0 16 16` do projecto.
  play: "M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288V1.713z",
  abrir: "M6.5 2a.75.75 0 0 1 0 1.5H3.75a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25V9.5a.75.75 0 0 1 1.5 0v2.75A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2H6.5zm7.25-.5a.75.75 0 0 1 .75.75v4a.75.75 0 0 1-1.5 0V4.56L9.28 8.28a.75.75 0 0 1-1.06-1.06L11.94 3.5H10.25a.75.75 0 0 1 0-1.5h3.5z",
  link: "M7.775 1.5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0V3.56L4.28 6.28a.75.75 0 0 1-1.06-1.06L5.94 2.5H4.25a.75.75 0 0 1 0-1.5h3.525zM2.5 5.25a.75.75 0 0 1 .75.75v6.25c0 .138.112.25.25.25h6.25a.75.75 0 0 1 0 1.5H3.5A1.75 1.75 0 0 1 1.75 12.25V6a.75.75 0 0 1 .75-.75z",
};

/**
 * **Pinta um botao de accao com um icone a esquerda do texto.**
 *
 * *Existe por causa do `(5)`:* *os quatro botoes de accao eram so texto, e o
 * `--brand` pintava-os de ambar sem dizer nada.*
 *
 * ***E o texto continua a ser `textContent` no `<span>`*** - *para os testes e o
 * leitor de ecra o lerem como sempre leram.*
 */
function comIcone(botao, nomeDoIcone, texto) {
  if (!botao) return botao;
  const desenho = ICONE_DO_BOTAO[nomeDoIcone];
  if (!desenho) {
    botao.textContent = texto;
    return botao;
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("data-icon", nomeDoIcone);
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", desenho);
  svg.append(path);
  const rotulo = document.createElement("span");
  rotulo.textContent = texto;
  botao.replaceChildren(svg, rotulo);
  return botao;
}

function criarSetaDeCarrossel(direcao, rotulo, pathD) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `carrossel-nav carrossel-nav--${direcao}`;
  btn.setAttribute("aria-label", rotulo);
  btn.title = rotulo;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  btn.append(svg);
  return btn;
}

function criarIconeSvg(viewBox, segmentos, { tamanho = 14, contorno = true } = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("width", String(tamanho));
  svg.setAttribute("height", String(tamanho));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (contorno) {
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
  } else {
    svg.setAttribute("fill", "currentColor");
  }
  for (const d of segmentos) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function artistaETituloCanonicosDaFaixa(faixa) {
  const artistaBruto = String(faixa?.creator ?? "").trim();
  const tituloBruto = String(faixa?.name ?? "").trim();
  const ehUploader = Boolean(artistaBruto && ehProvavelUploaderHandle(artistaBruto, faixa));
  const embutido = extrairArtistaETituloEmbutidos(tituloBruto, artistaBruto, faixa);
  const artista = embutido.artistaExtraido || (ehUploader ? "" : artistaBruto) || artistaBruto;
  const titulo = embutido.tituloExtraido || tituloBruto;
  return { artista, titulo, ehUploader, extraiuDoTitulo: Boolean(embutido.artistaExtraido) };
}

function montarParamsRadioParaFaixa(faixa, { sameArtist = false, limit = 32 } = {}) {
  const params = new URLSearchParams();
  const canon = artistaETituloCanonicosDaFaixa(faixa);
  const idDoArtista = String(faixa?.artistRemoteId ?? "").trim();
  const duracao = Math.round(Number(faixa?.durationSeconds ?? faixa?.duration) || 0);
  if (idDoArtista && !canon.ehUploader && !canon.extraiuDoTitulo) params.set("artistId", idDoArtista);
  if (canon.artista) params.set("artist", canon.artista);
  if (canon.titulo) params.set("track", canon.titulo);
  if (duracao > 0) params.set("duration", String(duracao));
  if (sameArtist) params.set("sameArtist", "1");
  params.set("limit", String(limit));
  return { params, canon };
}

function tocarFaixaDeLista(item, fallbackQueue = visiblePlayableTracks) {
  if (!item) return;
  const visao = parseRoute()?.view ?? "";
  if (visao === "search" || visao === "home") {
    return iniciarFilaContextualParaFaixa(item);
  }
  return playTrack(item, fallbackQueue);
}

function iniciarFilaContextualParaFaixa(item) {
  const meuToken = ++tokenFilaContextual;
  const promessaTocar = playTrack(item, [item]);
  if (!item) return promessaTocar;
  const mesmoArtista = Boolean(autoplayToggle?.checked);
  const { params, canon } = montarParamsRadioParaFaixa(item, { sameArtist: mesmoArtista, limit: 32 });
  const idDoArtista = String(item.artistRemoteId ?? "").trim();
  if (idDoArtista || canon.artista || canon.titulo) {
    void (async () => {
      try {
        const resp = await fetch(`/api/music-related?${params.toString()}`, {
          headers: { accept: "application/json" },
        });
        if (!resp.ok || meuToken !== tokenFilaContextual) return;
        const dados = await resp.json();
        if (meuToken !== tokenFilaContextual) return;
        const faixaEmFoco = currentTrack ?? pendingTrack;
        if (!faixaEmFoco || faixaEmFoco.id !== item.id) return;
        // Respeita se o usuario ja montou outra fila manualmente neste meio tempo.
        if (queueTracks.length > 2) return;
        const recebidas = Array.isArray(dados?.items) ? dados.items : [];
        const filtradas = deduplicarGravacoesEquivalentes(
          filtrarNaoBloqueados(recebidas, bloqueiosEstado),
          { colapsarPorTitulo: true }
        );
        const { acrescentar } = escolherRelacionadas({
          itens: filtradas,
          fila: queueTracks,
          historico: [],
          limite: 24,
        });
        if (!acrescentar.length || meuToken !== tokenFilaContextual) return;
        const marcadas = acrescentar.map((faixaRel) => ({ ...faixaRel, _autoContextual: true }));
        const antesLen = queueTracks.length;
        queueTracks = withOccurrences([...queueTracks, ...marcadas]);
        const novas = queueTracks.slice(antesLen);
        if (shuffleEnabled && Array.isArray(queueBeforeShuffle)) {
          queueBeforeShuffle = [...queueBeforeShuffle, ...novas];
        }
        renderQueue();
        savePlaybackSession();
        vitrine?.atualizarFila?.();
      } catch {
        // Silencioso: a faixa escolhida ja esta tocando; sem rede fica apenas ela.
      }
    })();
  }
  return promessaTocar;
}

function atualizarFilaContextualAoAlternarModo() {
  if (!currentTrack || currentTrack.isLive || navigator.onLine === false) return;
  const idxAtual = queueTracks.findIndex((t) => sameOccurrence(t, currentTrack));
  if (idxAtual < 0) return;
  const seguintes = queueTracks.slice(idxAtual + 1);
  const temAutoContextual = seguintes.some((t) => Boolean(t?._autoContextual));
  if (!temAutoContextual) return;

  const meuToken = ++tokenFilaContextual;
  const basePreservada = [
    ...queueTracks.slice(0, idxAtual + 1),
    ...seguintes.filter((t) => !t?._autoContextual),
  ];
  queueTracks = withOccurrences(basePreservada);
  if (shuffleEnabled && Array.isArray(queueBeforeShuffle)) {
    queueBeforeShuffle = queueBeforeShuffle.filter((t) => !t?._autoContextual);
  }
  renderQueue();
  vitrine?.atualizarFila?.();

  const mesmoArtista = Boolean(autoplayToggle?.checked);
  const semente = currentTrack;
  const { params } = montarParamsRadioParaFaixa(semente, { sameArtist: mesmoArtista, limit: 32 });
  void (async () => {
    try {
      const resp = await fetch(`/api/music-related?${params.toString()}`, {
        headers: { accept: "application/json" },
      });
      if (!resp.ok || meuToken !== tokenFilaContextual) return;
      const dados = await resp.json();
      if (meuToken !== tokenFilaContextual || !currentTrack || currentTrack.id !== semente.id) return;
      const recebidas = Array.isArray(dados?.items) ? dados.items : [];
      const filtradas = deduplicarGravacoesEquivalentes(
        filtrarNaoBloqueados(recebidas, bloqueiosEstado),
        { colapsarPorTitulo: true }
      );
      const { acrescentar } = escolherRelacionadas({
        itens: filtradas,
        fila: queueTracks,
        historico: [],
        limite: 24,
      });
      if (!acrescentar.length || meuToken !== tokenFilaContextual) return;
      const marcadas = acrescentar.map((faixaRel) => ({ ...faixaRel, _autoContextual: true }));
      const antesLen = queueTracks.length;
      queueTracks = withOccurrences([...queueTracks, ...marcadas]);
      const novas = queueTracks.slice(antesLen);
      if (shuffleEnabled && Array.isArray(queueBeforeShuffle)) {
        queueBeforeShuffle = [...queueBeforeShuffle, ...novas];
      }
      renderQueue();
      savePlaybackSession();
      vitrine?.atualizarFila?.();
    } catch {
      // Silencioso: mantem a fila atual sem interromper a faixa tocando.
    }
  })();
}

function createPlayButton(item, label = "Ouvir") {
  const button = document.createElement("button");
  button.className = "play-button";
  button.type = "button";
  // **O `play` desenhado** - *era so a palavra «Ouvir».*
  comIcone(button, "play", label);
  button.addEventListener("click", () => tocarFaixaDeLista(item, visiblePlayableTracks));
  return button;
}

// ===========================================================================
// OS DOIS DESENHOS QUE FALTAVAM — o `⌕` e o `＋`
// ===========================================================================
// **MEDIDO em 22/10/2026, com `sondas/varredura-premium.py`:**
//
//     CARACTERE SOZINHO ....  SPAN "⌕"
//
// ***E o `grep` no `index.html` voltava VAZIO*** — *os dois sao criados AQUI,
// em tempo de execucao:*
//
//     app.js:2873   symbol.textContent = "⌕"                  <<< estado vazio da busca
//     app.js:1493   button.textContent = "**＋ Fila**"          <<< o botao de enfileirar
//     app.js:1629   "**＋ Nova playlist com esta musica**"      <<< o menu de contexto
//     app.js:1632   "**＋ Adicionar a uma playlist nova**"      <<< o menu de contexto
//
// > ***"Buscar por TEXTO no `index.html` nao acha o que o JavaScript escreve."***
// > *E eu procurei no HTML duas vezes antes de olhar o JS.*
//
// ***E o operador ja tinha pedido isto, no item (7):***
// *"os 5 caracteres (`⇩ ☷ ▦ ⌫ ✓`) viraram `svg`" — *e estes **quatro** ficaram.*
//
// **O desenho:** *o `path` do Phosphor (MIT), como o `x` do fechar.*
// *O `fill` vem do CSS, por `currentColor`.*
// ===========================================================================
// ===========================================================================
// O `(5)` DO OPERADOR — e o MARCADOR que faltava a todos estes icones
// ===========================================================================
// ***MEDIDO em 22/10/2026, com `sondas/os-botoes-tem-icone.py`:***
//
//     secondary-button  51x30   icone = ** (sem data-icon) **   texto = "Fila"
//
// ***E o `Fila` TEM desenho*** - *o `comMaisDesenhado` poe-no la.*
// *O que ele nao tem e o **marcador**.*
//
// ---------------------------------------------------------------------------
// E A CAUSA ESTA AQUI, NESTA FUNCAO
// ---------------------------------------------------------------------------
// ***O `criarSvg` escreve o `viewBox`, o `aria-hidden`, o `focusable` e a
// `class`*** - *e **nao escreve o `data-icon`**.*
//
// > ### ***"E o `mostrarIcone` procura `[data-icon]`: *ele passa ao lado de
// > ### TODOS os icones feitos aqui — *o `＋` da Fila, o `⌕` da busca, o `⋮`."***
//
// ***E e o MESMO defeito que o `#vtr-repeat` tinha:*** *um desenho sem marcador,
// e o mecanismo cego para ele.*
//
// ***O nome passa a ser um parametro OPCIONAL*** - *para nenhuma chamada antiga
// quebrar, e as novas entrarem no mecanismo.*
// ===========================================================================
function criarSvg(caminho, caixa = "0 0 256 256", classe = "icone-em-linha", nome = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", caixa);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", classe);
  // **O MARCADOR que faltava** - *e e por ele que o `mostrarIcone` encontra o icone.*
  if (nome) svg.setAttribute("data-icon", nome);
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", caminho);
  svg.append(p);
  return svg;
}
/** O `magnifying-glass` do Phosphor — *o `⌕` do estado vazio da busca.* */
function iconeDeBusca() {
  return criarSvg("M229.66,218.34l-50.07-50.06a88.11,88.11,0,1,0-11.31,11.31l50.06,50.07a8,8,0,0,0,11.32-11.32ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z");
}
/** O `plus` do Phosphor — *o `＋` do "Fila" e das duas entradas do menu.* */
function iconeDeMais() {
  // **E o `mais` e o nome dele** - *para o `mostrarIcone` o encontrar.*
  return criarSvg("M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z", "0 0 256 256", "icone-em-linha", "mais");
}
// ===========================================================================
// O `⋮` DESENHADO — o defeito `(10)` do operador
// ===========================================================================
// ***As palavras dele:***
//
// > ***"botao sem informaçao ao passar o mouse em cima da capa de alguma musica
// > nao sei oq faz e sem icone"***
//
// ---------------------------------------------------------------------------
// E A MEDICAO, com `sondas/o-dock-e-a-capa.py`:
// ---------------------------------------------------------------------------
//
//     <button class="track-more">
//       title ....... ** SEM TITLE **
//       aria-label .. "Mais opções para Shine ON You Crazy Diamond"
//       tem svg? .... ** NAO **                 <<< E ESTE E O DEFEITO
//
// ---------------------------------------------------------------------------
// E A CASA JA SABIA DESENHAR ICONES
// ---------------------------------------------------------------------------
// ***O `iconeDeBusca` (L1557) e o `iconeDeMais` (L1561) usam o `criarSvg` com um
// `path` do Phosphor.*** *E o `comMaisDesenhado` escreve "＋ Texto".*
//
// ***O `•••` ficou como **texto** — *o unico sobrevivente da conversao.*
//
// > ### ***"A casa ja tinha o padrao: *faltava aplica-lo ao ultimo botao que ainda
// > ### escrevia o icone com caracteres."***
//
// ***E o `title` vai com o `aria-label`:*** *o `aria-label` responde ao leitor de
// ecra, e o `title` responde ao **rato** — *e foi o rato que o operador usou.*
// ===========================================================================
/** Os tres pontos, desenhados — *o `dots-three` do Phosphor.* */
function iconeDeTresPontos() {
  return criarSvg(
    "M140,128a12,12,0,1,1-12-12A12,12,0,0,1,140,128Zm-56-12a12,12,0,1,0,12,12A12,12,0,0,0,84,116Zm88,0a12,12,0,1,0,12,12A12,12,0,0,0,172,116Z"
  );
}
/**
 * **Escreve "＋ Texto" com o `＋` DESENHADO** — *e nao como caractere.*
 *
 * *Um texto com o desenho no meio: o `svg` entra como filho, e o texto como
 * no de texto — *que e o que mantem o `textContent` legivel para os testes e
 * para o leitor de tela.*
 */
function comMaisDesenhado(alvo, texto) {
  alvo.replaceChildren(iconeDeMais(), document.createTextNode(" " + texto));
  return alvo;
}

function createQueueButton(item) {
  const button = document.createElement("button");
  button.className = "secondary-button";
  button.type = "button";
  // **O `＋` vira desenho** - *e o texto continua legivel para o leitor de tela.*
  comMaisDesenhado(button, "Fila");
  button.addEventListener("click", () => {
    addTrackToQueue(item);
    notify(`${item.name} foi adicionada à fila.`);
  });
  return button;
}

function createExternalLink(item) {
  const link = document.createElement("a");
  link.className = "secondary-button";
  link.href = item.externalUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  // **O `(5)`: este sai para FORA** - *e a seta diz isso antes de se ler o rotulo.*
  comIcone(link, "abrir", `Abrir na ${item.sourceLabel ?? "fonte"}`);
  return link;
}

function navigateCollection(item) {
  if (!item?.remoteId || !["artists", "albums", "playlists"].includes(item.type)) return;
  collectionMemory.set(`${item.type}:${item.remoteId}`, item);
  location.hash = `#/collection/${item.type}/${encodeURIComponent(item.remoteId)}`;
}

function abrirArtistaDaFaixa(item) {
  const nomeArtista = String(item?.creator ?? "").trim();
  const remoteId = String(item?.artistRemoteId ?? "").trim();
  if (vitrine?.estaAberta?.()) alternarAVitrine();
  if (remoteId) {
    navigateCollection({
      type: "artists",
      remoteId,
      name: nomeArtista || "Artista",
      creator: nomeArtista || "Artista",
      artworkUrl: item?.artworkUrl ?? "",
    });
    return;
  }
  if (nomeArtista) navigateSearch(nomeArtista, "artists");
}

if (playerArtist) {
  playerArtist.classList.add("artista-clicavel");
  playerArtist.addEventListener("click", () => {
    if (ehViewportCelular()) return;
    if (currentTrack) abrirArtistaDaFaixa(currentTrack);
  });
}
if (vitrineArtista) {
  vitrineArtista.classList.add("artista-clicavel");
  vitrineArtista.addEventListener("click", () => {
    if (currentTrack) abrirArtistaDaFaixa(currentTrack);
  });
}

function closeTrackMenu() {
  trackContextMenu.hidden = true;
  trackContextMenu.replaceChildren();
}

// ===========================================================================
// 2026-10-27 - O MENU DA PLAYLIST — *um cliente do mesmo caminho*
// ===========================================================================
// ***Duas accoes, e as duas que o operador pediu:*** *Renomear e Excluir.*
//
// *As pecas ja' existiam:*
//
//     `abrirOMenuDeContexto(actions, event)` ... *posiciona, mede e da' o foco*
//     `closeTrackMenu()` ...................... *fecha e limpa*
//     `excluirListaComConfirmacao(lista)` ..... *a confirmacao com nome e contagem*
//
// ***E o RENOMEAR precisa de estar na playlist:*** *o `playlistRename` le^ o
// `activeState.id`.* *Logo navega-se para ela e clica-se no botao — *mesmo
// caminho do dialogo que ja' existe, sem um segundo.*
// ===========================================================================
function openPlaylistMenu(evento, lista, pasta = null) {
  // =====================================================================
  // 2026-10-27 - O MESMO MENU, agora com TRES clientes
  // =====================================================================
  // *O cliente (a) sao as PLAYLISTS — *Renomear e Excluir, como antes.*
  // *O cliente (b) sao as PASTAS — *Renomear pasta, Apagar pasta (e ejeta), e
  //   Criar pasta a partir de…*
  // *E o `abrirOMenuDeContexto(actions, event)` continua a ser **um caminho
  // so'** — *nao ha' um segundo menu.*
  // =====================================================================
  if ((!lista && !pasta) || !trackContextMenu) return;
  evento.preventDefault();
  evento.stopPropagation();

  const acao = (rotulo, aoClicar) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = rotulo;
    b.setAttribute("role", "menuitem");
    b.addEventListener("click", () => { closeTrackMenu(); aoClicar(); });
    return b;
  };

  // ---------------------------------------------------------- as PASTAS
  if (pasta) {
    abrirOMenuDeContexto([
      acao("Renomear pasta", () => {
        pedirTextoSimples("Renomear pasta", pasta.nome, (novo) => {
          gravarOEstadoDasPastas(renomearPasta(estadoDasPastas(), pasta.id, novo));
        });
      }),
      acao("Apagar pasta (as playlists voltam)", () => {
        const estado = estadoDasPastas();
        const quantas = (estado.pastas.find((p) => p.id === pasta.id)?.playlists_internas ?? []).length;
        pedirConfirmacao({
          titulo: "Apagar pasta",
          mensagem: `«${pasta.nome}»?`,
          detalhe: quantas
            ? `As ${quantas} ${quantas === 1 ? "playlist volta" : "playlists voltam"} para a raiz — ${quantas === 1 ? "ela não é apagada" : "nenhuma é apagada"}.`
            : "",
          rotulo: "Apagar",
          aoConfirmar: () => gravarOEstadoDasPastas(apagarPasta(estadoDasPastas(), pasta.id)),
        });
      }),
    ], evento);
    return;
  }

  // -------------------------------------------------------- as PLAYLISTS
  abrirOMenuDeContexto([
    acao("Renomear playlist", () => {
      location.hash = `#/playlist/${encodeURIComponent(lista.id)}`;
      // *o `setTimeout` deixa a rota desenhar antes de o botao existir*
      setTimeout(() => playlistRename?.click(), 200);
    }),
    acao("Criar pasta com esta playlist", () => {
      gravarOEstadoDasPastas(criarPastaCom(estadoDasPastas(), "Nova pasta", [lista.id]));
      // *e pede o nome logo a seguir — *uma pasta chamada «Nova pasta» nao diz nada*
      const estado = estadoDasPastas();
      const nova = estado.pastas[estado.pastas.length - 1];
      if (nova) {
        pedirTextoSimples("Nome da pasta", "Nova pasta", (novo) => {
          gravarOEstadoDasPastas(renomearPasta(estadoDasPastas(), nova.id, novo));
        });
      }
    }),
    // =====================================================================
    // ⚠️ 2026-10-27 — AQUI ESTAVA «MOVER PARA OUTRA PASTA…», E SAIU
    // =====================================================================
    // ***Era uma accao morta, e o erro era de desenho:***
    //
    // *Pus «Mover para outra pasta…» no menu da playlist **na sidebar** — *mas
    // uma playlist **dentro de uma pasta nao esta' na sidebar**, so' aparece
    // dentro do balao.*
    //
    // > ### ***Logo a accao nunca aparecia quando era precisa, e quando aparecia
    // > ### nao havia para onde mover.***
    //
    // *Os dois verbos — **mover** para outra pasta e **tirar** para a raiz —
    // passaram para o **balao**, ao lado da playlist:* *e' onde ela esta', e e'
    // de la' que sai.* *Ver o `abrirOBalaoDaPasta`.*
    // =====================================================================
    acao("Excluir playlist", () => {
      if (excluirListaComConfirmacao(lista)) {
        // *se a playlist apagada era a que estava aberta, sai da pagina*
        if (String(location.hash).includes(encodeURIComponent(lista.id))) {
          location.hash = "#/library";
        }
      }
    }),
  ], evento);
}

/**
 * **Pergunta um texto com o dialogo do app** — *nunca com `window.prompt`.*
 *
 * *O `app.js` ja' tem o dialogo do renomear (`#playlist-rename-dialog`), e o
 * comentario dele explica:* ***«o `prompt` nao existe em PWA instalado no
 * celular, e o Electron o bloqueia»***.
 *
 * *Empresta-se esse dialogo:* *muda-se o titulo e o rotulo, e o `submit`
 * devolve o texto a `aoConfirmar`.* *Um dialogo, um comportamento.*
 */
function configurarCamposExtrasDialogoPlaylist({ mostrarDescricao = false, descricao = "", mostrarPasta = false, pastaAtualId = "" } = {}) {
  const descInput = byId("playlist-rename-desc");
  const descLabel = byId("playlist-rename-desc-label");
  const folderSelect = byId("playlist-rename-folder");
  const folderLabel = byId("playlist-rename-folder-label");
  if (descInput) {
    descInput.hidden = !mostrarDescricao;
    descInput.value = mostrarDescricao ? String(descricao ?? "") : "";
  }
  if (descLabel) descLabel.hidden = !mostrarDescricao;
  const pastas = mostrarPasta && typeof estadoDasPastas === "function" ? (estadoDasPastas()?.pastas ?? []) : [];
  const exibirPasta = mostrarPasta && pastas.length > 0;
  if (folderLabel) folderLabel.hidden = !exibirPasta;
  if (folderSelect) {
    folderSelect.hidden = !exibirPasta;
    if (exibirPasta) {
      folderSelect.replaceChildren();
      const optNenhuma = document.createElement("option");
      optNenhuma.value = "";
      optNenhuma.textContent = "Sem pasta (raiz da biblioteca)";
      folderSelect.append(optNenhuma);
      for (const pasta of pastas) {
        const opt = document.createElement("option");
        opt.value = pasta.id;
        opt.textContent = pasta.nome;
        folderSelect.append(opt);
      }
      folderSelect.value = pastaAtualId || "";
    }
  }
}

function pedirTextoSimples(titulo, valorInicial, aoConfirmar) {
  const dialogo = document.getElementById("playlist-rename-dialog");
  if (!dialogo) return;
  const tituloEl = document.getElementById("playlist-rename-dialog-title");
  const campo = document.getElementById("playlist-rename-input");
  const erro = document.getElementById("playlist-rename-status");
  if (!campo) return;

  configurarCamposExtrasDialogoPlaylist({ mostrarDescricao: false, mostrarPasta: false });
  if (tituloEl) tituloEl.textContent = titulo;
  if (erro) erro.textContent = "";
  campo.value = valorInicial ?? "";
  dialogo.dataset.modo = "texto-simples";

  const aoSubmeter = (evento) => {
    if (evento.submitter?.value === "cancelar") return;
    evento.preventDefault();
    const texto = campo.value.trim();
    if (!texto) { if (erro) erro.textContent = "Escreva um nome."; return; }
    dialogo.close();
    aoConfirmar(texto);
  };
  dialogo.addEventListener("submit", aoSubmeter);
  dialogo.addEventListener("close", () => {
    dialogo.removeEventListener("submit", aoSubmeter);
    delete dialogo.dataset.modo;
  }, { once: true });

  dialogo.showModal();
  campo.focus();
  campo.select();
}

// ===========================================================================
// 2026-10-27 - O BALAO DA PASTA — *o painel que brota PARA O LADO*
// ===========================================================================
// ***O operador:***
//
// > ### ***«ao clicar na pasta, ela NAO deve expandir para baixo. Em vez disso,
// > ### deve abrir um painel flutuante para o LADO, imitando o efeito de um
// > ### "balao de imaginacao" ou popover que brota da propria pasta»***
//
// *E o modelo do Discord, nas palavras dele:* *«igual quando criamos pasta de
// grupos».*
//
// O QUE ESTE PAINEL FAZ
//   1. nasce ao lado da pasta clicada — *a' DIREITA, porque a sidebar esta' a'
//      esquerda*
//   2. anima com `scale` + `opacity` e uma curva de **mola** *(o «pop»)*
//   3. fecha com `Esc`, com o `X`, e com o clique fora
//   4. *devolve o foco a' pasta que o abriu*
//
// *Sem React e sem Framer:* *a Web Animations API faz o mesmo com um
// `cubic-bezier` com overshoot.*
// ===========================================================================
let balaoDaPasta = null;
let pastaDoBalao = null;
let limparEscutaDoBalao = null;

/** **Fecha o balao** — *e o foco volta para a pasta.* */
function fecharOBalaoDaPasta() {
  if (!balaoDaPasta) return;
  const el = balaoDaPasta;
  const quemAbriu = pastaDoBalao;
  balaoDaPasta = null;
  pastaDoBalao = null;
  if (limparEscutaDoBalao) { limparEscutaDoBalao(); limparEscutaDoBalao = null; }

  if (quemAbriu) quemAbriu.setAttribute("aria-expanded", "false");

  // *a saida e' mais curta que a entrada — *sai depressa*
  if (el.animate) {
    el.animate(
      [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.96)" }],
      { duration: 130, easing: "ease-in", fill: "forwards" },
    ).finished.then(() => el.remove()).catch(() => el.remove());
  } else {
    el.remove();
  }
  quemAbriu?.focus?.();
}

/**
 * **Abre o balao de uma pasta**, ao lado dela.
 *
 * *Se o balao ja' estiver aberto noutra pasta, fecha primeiro — **um so'.***
 */
function abrirOBalaoDaPasta(pasta) {
  if (!pasta) return;
  // *a mesma pasta outra vez: fecha (o toggle)*
  if (pastaDoBalao && pastaDoBalao.dataset?.id === pasta.id) { fecharOBalaoDaPasta(); return; }
  fecharOBalaoDaPasta();

  const estado = estadoDasPastas();
  const modelo = (estado.pastas ?? []).find((p) => p.id === pasta.id);
  if (!modelo) return;
  const porId = new Map(readPlaylists().map((p) => [p.id, p]));
  const internas = (modelo.playlists_internas ?? []).map((id) => porId.get(id)).filter(Boolean);

  const balao = document.createElement("div");
  balao.className = "balao-da-pasta";
  balao.setAttribute("role", "dialog");
  balao.setAttribute("aria-modal", "false");
  balao.setAttribute("aria-label", `Pasta ${modelo.nome}`);

  const topo = document.createElement("div");
  topo.className = "balao-da-pasta-topo";
  const titulo = document.createElement("h2");
  titulo.textContent = modelo.nome;
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "icon-button small";
  fechar.setAttribute("aria-label", "Fechar pasta");
  fechar.replaceChildren(criarIconeSvg("0 0 16 16", ["M4 4l8 8", "M12 4l-8 8"], { tamanho: 12 }));
  fechar.addEventListener("click", fecharOBalaoDaPasta);
  topo.append(titulo, fechar);

  const lista = document.createElement("div");
  lista.className = "balao-da-pasta-lista";
  if (!internas.length) {
    const vazio = document.createElement("p");
    vazio.className = "balao-da-pasta-vazio";
    vazio.textContent = "Esta pasta está vazia.";
    lista.append(vazio);
  } else {
    for (const pl of internas) {
      const item = document.createElement("a");
      item.className = "balao-da-pasta-item";
      item.href = `#/playlist/${encodeURIComponent(pl.id)}`;
      item.setAttribute("aria-label", `Abrir a playlist ${pl.nome}`);
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      aplicarCapa(img, pl.faixas?.[0]?.artworkUrl, pl.faixas?.[0] ?? { name: pl.nome });
      const nome = document.createElement("span");
      nome.textContent = pl.nome;
      item.append(img, nome);
      item.addEventListener("click", () => fecharOBalaoDaPasta());

      // =================================================================
      // 2026-10-27 — ARRASTAR A PLAYLIST PARA FORA, ou PARA OUTRA PASTA
      // =================================================================
      // *O operador:* ***«adicionar mecanica tanto de arrastar pra fora ou pra
      // dentro de outra pasta».***
      //
      // *MEDIDO antes disto:* *`os itens do balao sao arrastaveis? [null]`* —
      // *nao eram.* *E a lista `.sidebar-favorites` nao tinha alvo de raiz.*
      //
      // *Agora:* *o item do balao e' `draggable`, e o `dataTransfer` leva
      // `playlist:<id>` — *o mesmo formato que a sidebar ja' usa, para o
      // `itemArrastado()` dos dois lados nao precisar de saber de onde veio.*
      // =================================================================
      item.draggable = true;
      // *um <a draggable> segue o link se o drop for recusado — *o que fazia
      // a playlist ABRIR em vez de sair da pasta*
      item.addEventListener("dragstart", () => { item.dataset.arrastando = "true"; });
      item.addEventListener("dragend", () => { delete item.dataset.arrastando; });
      item.addEventListener("click", (e) => { if (e.detail === 0 || item.dataset.arrastando) e.preventDefault(); }, true);
      item.dataset.playlist = pl.id;
      item.addEventListener("dragstart", (evento) => {
        // ***a variavel que o `dragover` consegue ler — *o `getData` devolve vazio ali***
        itemArrastadoDoBalao = { tipo: "playlist", id: pl.id };
        try { evento.dataTransfer.setData("text/plain", `playlist:${pl.id}`); } catch { /* opcional */ }
        if (evento.dataTransfer) evento.dataTransfer.effectAllowed = "move";
        item.classList.add("is-dragging");
      });
      item.addEventListener("dragend", () => {
        itemArrastadoDoBalao = null;
        item.classList.remove("is-dragging");
        sidebarLibrary?.classList.remove("is-drop-raiz");
        sidebarFavorites?.querySelectorAll(".is-drop-into")
          .forEach((el) => el.classList.remove("is-drop-into"));
      });

      // =================================================================
      // 2026-10-27 — TIRAR DA PASTA, e MANDAR PARA OUTRA
      // =================================================================
      // ***O `tirarDaPasta()` do modelo ja' existia e estava testado — *faltava
      // o gesto.*** *E o balao e' o sitio certo:* *e' onde a playlist **esta'**.
      //
      // *E aqui esta' a correcao de um erro meu de desenho:* *a accao «Mover
      // para outra pasta...» foi posta no menu da playlist **na sidebar** — *mas
      // uma playlist dentro de uma pasta **nao esta' na sidebar**.*
      // ***Logo a accao nunca aparecia quando era precisa.***
      //
      // *Os dois verbos ficam aqui, ao lado:* *o `->` manda para outra pasta, o
      // `x` traz para a raiz.* *Ambos so' aparecem no `:hover` e no foco.*
      // =================================================================
      const outras = (estado.pastas ?? []).filter(
        (p) => p.id !== modelo.id && !(p.playlists_internas ?? []).includes(pl.id),
      );
      if (outras.length) {
        const mover = document.createElement("button");
        mover.type = "button";
        mover.className = "balao-da-pasta-tirar balao-da-pasta-mover";
        mover.setAttribute("aria-label", `Mover «${pl.nome}» para outra pasta`);
        mover.title = "Mover para outra pasta";
        mover.replaceChildren(criarIconeSvg("0 0 16 16", ["M3 8h10", "M9.5 4.5 13 8l-3.5 3.5"], { tamanho: 13 }));
        mover.addEventListener("click", (evento) => {
          evento.preventDefault();
          evento.stopPropagation();
          // *o caminho UNICO de abrir o menu — *posiciona e da' o foco*
          abrirOMenuDeContexto(
            outras.map((p) => {
              const b = document.createElement("button");
              b.type = "button";
              b.setAttribute("role", "menuitem");
              b.textContent = `→ ${p.nome}`;
              b.addEventListener("click", () => {
                closeTrackMenu();
                const agora = estadoDasPastas();
                const pode = podeEntrarNaPasta(agora, pl.id, p.id);
                if (!pode.pode) { notify(pode.motivo); return; }
                gravarOEstadoDasPastas(moverParaPasta(agora, pl.id, p.id));
                notify(`«${pl.nome}» foi para a pasta «${p.nome}».`);
                fecharOBalaoDaPasta();
              });
              return b;
            }),
            // =================================================================
            // 2026-10-27 — A GUIA NASCE AO LADO DO `->`, *nao no cursor*
            // =================================================================
            // ***MEDIDO: o menu abria em `x=0, y=0` — o canto superior.***
            //
            // *O `abrirOMenuDeContexto` posiciona pelo `event.clientX/clientY`.*
            // *E o `evento` daqui e' o **clique** — *e um clique programatico
            // (ou o do teclado, com `Enter`) tem `clientX = 0`.*
            //
            // *Mesmo com um rato a serio, o menu nasceria **debaixo do dedo**,
            // dentro do balao, e nao ao lado do botao.*
            //
            // ***A cura: passar as coordenadas do PROPRIO BOTAO*** *— *o menu
            // nasce a' direita do `->`, com a altura dele.*
            // =================================================================
            (() => {
              const r = mover.getBoundingClientRect();
              return { clientX: Math.round(r.right + 6), clientY: Math.round(r.top - 6) };
            })(),
          );
        });
        item.append(mover);
      }

      const tirar = document.createElement("button");
      tirar.type = "button";
      tirar.className = "balao-da-pasta-tirar";
      tirar.setAttribute("aria-label", `Tirar «${pl.nome}» da pasta`);
      tirar.title = "Tirar da pasta";
      tirar.replaceChildren(criarIconeSvg("0 0 16 16", ["M4 4l8 8", "M12 4l-8 8"], { tamanho: 12 }));
      tirar.addEventListener("click", (evento) => {
        evento.preventDefault();
        evento.stopPropagation();
        gravarOEstadoDasPastas(tirarDaPasta(estadoDasPastas(), pl.id, modelo.id));
        notify(`«${pl.nome}» voltou para a sua biblioteca.`);
        fecharOBalaoDaPasta();
      });
      item.append(tirar);

      lista.append(item);
    }
  }

  balao.append(topo, lista);
  document.body.append(balao);

  // ---- a posicao: ao lado da pasta, alinhado com o topo dela
  const ancora = document.querySelector(`.sidebar-pasta[data-id="${CSS.escape(pasta.id)}"]`);
  const r = ancora?.getBoundingClientRect();
  if (r) {
    const margem = 8;
    const altura = Math.min(balao.offsetHeight || 240, window.innerHeight - 2 * margem);
    const top = Math.max(margem, Math.min(r.top, window.innerHeight - altura - margem));
    balao.style.top = `${top}px`;
    // *a sidebar esta' a' esquerda: o balao abre a' DIREITA dela*
    balao.style.left = `${Math.min(r.right + 10, window.innerWidth - 300)}px`;
  }

  // ---- a animacao de «brotar» — *scale + opacity + mola*
  // *a origem da transformacao e' o canto que toca a pasta — *sem isto cresce
  // do centro, e o «brotar da pasta» perde-se*
  balao.style.transformOrigin = "left center";
  if (balao.animate) {
    balao.animate(
      [
        { opacity: 0, transform: "scale(.86) translateY(-6px)" },
        { opacity: 1, transform: "scale(1.02) translateY(0)", offset: 0.72 },
        { opacity: 1, transform: "scale(1) translateY(0)" },
      ],
      // *o `cubic-bezier` com overshoot e' o "spring" da plataforma*
      { duration: 340, easing: "cubic-bezier(.2, 1.5, .35, 1)" },
    );
  }

  balaoDaPasta = balao;
  pastaDoBalao = ancora;
  ancora?.setAttribute("aria-expanded", "true");
  balao.tabIndex = -1;
  balao.focus({ preventScroll: true });

  // ---- fechar com Esc e com clique fora
  const aoTeclar = (e) => { if (e.key === "Escape") { e.stopPropagation(); fecharOBalaoDaPasta(); } };
  const aoApontar = (e) => {
    if (balao.contains(e.target)) return;
    if (ancora && ancora.contains(e.target)) return;  // *a pasta trata do toggle*
    fecharOBalaoDaPasta();
  };
  document.addEventListener("keydown", aoTeclar, true);
  document.addEventListener("pointerdown", aoApontar, true);
  limparEscutaDoBalao = () => {
    document.removeEventListener("keydown", aoTeclar, true);
    document.removeEventListener("pointerdown", aoApontar, true);
  };
}

// ===========================================================================
// O `#2570` — *O SELETOR DE PLAYLISTS*
// ===========================================================================
// ***A `#176`: *as pecas ja' existem.*** *O painel **nao** sabe de playlists:
// *ele pede ao `readPlaylists`, *desenha com o `capaDaPlaylist`, *e grava com o
// `adicionarFaixa`/`writePlaylists`. *Quem manda e' o modulo `playlists.mjs`.
//
// ***E o crescimento PARA aqui*** *— *a `max-height` esta' no CSS
// (`min(52vh, 420px)`), *e o JS **nao** calcula altura nenhuma. *E' por isso que
// ele nao pode voltar a crescer com N.
// ===========================================================================
const seletorDePlaylists = byId("seletor-de-playlists");
const seletorLista = byId("seletor-lista");
const seletorBusca = byId("seletor-busca");
const seletorFechar = byId("seletor-fechar");
const seletorCriar = byId("seletor-criar");
const seletorCriarTexto = byId("seletor-criar-texto");
const seletorFaixaResumo = byId("seletor-faixa-resumo");

// Busca sempre visível assim que houver >= 1 playlist (permite filtrar e criar digitando o nome).
const BUSCA_A_PARTIR_DE = 1;
let itemDoSeletor = null;
let itensEmLoteDoSeletor = null;
let quemAbriuOSeletor = null;
/** Onde o rato estava quando o menu abriu — *a ancora do painel (`#2575`).* */
let pontoDoRato = null;

function atualizarRotuloCriarNoSeletor(filtro = "") {
  if (!seletorCriarTexto) return;
  const termo = normalizarNome(filtro);
  const jaExisteExata = termo
    && readPlaylists().some((p) => normalizarNome(p.nome).toLocaleLowerCase("pt-BR") === termo.toLocaleLowerCase("pt-BR"));
  seletorCriarTexto.textContent = termo && !jaExisteExata
    ? `Criar «${termo}» e adicionar`
    : "Nova playlist";
}

function pintarResumoDoSeletor() {
  if (!seletorFaixaResumo) return;
  const lote = Array.isArray(itensEmLoteDoSeletor) && itensEmLoteDoSeletor.length ? itensEmLoteDoSeletor : null;
  if (lote) {
    seletorFaixaResumo.hidden = false;
    seletorFaixaResumo.replaceChildren();
    const copia = document.createElement("div");
    copia.className = "seletor-resumo-copy";
    const strong = document.createElement("strong");
    strong.textContent = `${lote.length} ${lote.length === 1 ? "faixa da fila" : "faixas da fila"}`;
    const sub = document.createElement("span");
    sub.textContent = "Escolha uma ou mais playlists para salvar este lote";
    copia.append(strong, sub);
    seletorFaixaResumo.append(copia);
    return;
  }
  if (!itemDoSeletor) {
    seletorFaixaResumo.hidden = true;
    seletorFaixaResumo.replaceChildren();
    return;
  }
  seletorFaixaResumo.hidden = false;
  seletorFaixaResumo.replaceChildren();
  const img = document.createElement("img");
  img.className = "seletor-resumo-capa";
  img.alt = "";
  aplicarCapa(img, itemDoSeletor.artworkUrl, itemDoSeletor);
  const copia = document.createElement("div");
  copia.className = "seletor-resumo-copy";
  const strong = document.createElement("strong");
  strong.textContent = itemDoSeletor.name || "Faixa";
  const sub = document.createElement("span");
  sub.textContent = itemDoSeletor.creator || "";
  copia.append(strong, sub);
  seletorFaixaResumo.append(img, copia);
}

/** Desenha as linhas do seletor, *filtradas pelo que esta' na busca.*/
// ***O `#2620` — *e o `idQueMudou` limita a animacao a UMA linha.***
//
// ***MEDIDO (`#2618`):** *clicar numa linha reconstroi a lista inteira, *e a
// marca de **outra** linha *— *que nada tem a ver com o clique — *e' destruida
// e recriada, *e o `marca-entra` **volta a correr**. *O instrumento: *um
// `dataset` na marca; *se o no' sobrevivesse, *o `jaVisto` continuaria `true`.
// *Deu `false`.*
//
// > ### ***"E a cura e' o **alcance** de uma regra, *nao a estrutura:*** *a
// > ### lista continua a ser reconstruida *(*ja' provado que funciona*)* *e so'
// > ### a marca da linha que mudou leva a classe que anima."***
function desenharOSeletorDePlaylists(filtro = "", idQueMudou = null) {
  if (!seletorLista) return;
  const item = itemDoSeletor;
  const lote = Array.isArray(itensEmLoteDoSeletor) && itensEmLoteDoSeletor.length ? itensEmLoteDoSeletor : null;
  atualizarRotuloCriarNoSeletor(filtro);

  const todas = readPlaylists();
  const termo = filtro.trim().toLowerCase();
  const visiveis = termo
    ? todas.filter((p) => String(p.nome ?? "").toLowerCase().includes(termo))
    : todas;

  seletorLista.replaceChildren();

  if (item && !lote && (!termo || "musicas curtidas curtidas favoritas".includes(termo))) {
    const jaCurtida = isFavorite(item.id);
    const btnCurtidas = document.createElement("button");
    btnCurtidas.type = "button";
    btnCurtidas.className = "seletor-item seletor-item--curtidas";
    btnCurtidas.setAttribute("role", "option");
    btnCurtidas.setAttribute("aria-selected", jaCurtida ? "true" : "false");
    btnCurtidas.dataset.jaTem = jaCurtida ? "sim" : "nao";
    btnCurtidas.dataset.playlistId = ID_DAS_CURTIDAS;
    btnCurtidas.title = jaCurtida ? "Remover de Músicas curtidas" : "Adicionar a Músicas curtidas";
    btnCurtidas.setAttribute("aria-label", btnCurtidas.title);

    const badge = document.createElement("span");
    badge.className = "seletor-capa-vazia seletor-capa-curtidas";
    badge.setAttribute("aria-hidden", "true");
    badge.replaceChildren(criarIconeSvg("0 0 512 512", ["M47.6 300.4L228.3 469.1c7.5 7 17.4 10.9 27.7 10.9s20.2-3.9 27.7-10.9L464.4 300.4c30.4-28.3 47.6-68 47.6-109.5v-5.8c0-69.9-50.5-129.5-119.4-141C347 36.5 300.6 51.4 268 84L256 96 244 84c-32.6-32.6-79-47.5-124.6-39.9C50.5 55.6 0 115.2 0 185.1v5.8c0 41.5 17.2 81.2 47.6 109.5z"], { tamanho: 15, contorno: false }));
    btnCurtidas.append(badge);

    const nomeC = document.createElement("span");
    nomeC.className = "seletor-nome";
    nomeC.textContent = "Músicas curtidas";
    btnCurtidas.append(nomeC);

    const contaC = document.createElement("span");
    contaC.className = "seletor-conta";
    contaC.textContent = String(readFavorites().length);
    btnCurtidas.append(contaC);

    if (jaCurtida) {
      const marcaC = document.createElement("span");
      marcaC.className = ID_DAS_CURTIDAS === idQueMudou ? "seletor-marca seletor-marca--nova" : "seletor-marca";
      marcaC.setAttribute("aria-hidden", "true");
      marcaC.replaceChildren(criarIconeSvg("0 0 16 16", ["M3.2 8.4 6.5 11.7 13 4.6"], { tamanho: 14 }));
      btnCurtidas.append(marcaC);
    }

    btnCurtidas.addEventListener("click", () => {
      toggleFavorite(item);
      desenharOSeletorDePlaylists(seletorBusca ? seletorBusca.value : "", ID_DAS_CURTIDAS);
      seletorLista.querySelector(`[data-playlist-id="${ID_DAS_CURTIDAS}"]`)?.focus?.();
    });
    seletorLista.append(btnCurtidas);
  }

  if (!visiveis.length) {
    const vazio = document.createElement("div");
    vazio.className = "seletor-vazio";
    vazio.textContent = termo
      ? `Nenhuma playlist com «${filtro.trim()}». Clique em "Criar «${normalizarNome(filtro)}» e adicionar" acima.`
      : "Nenhuma playlist criada ainda. Clique em \"Nova playlist\" acima.";
    seletorLista.append(vazio);
    return;
  }

  for (const lista of visiveis) {
    const faixasLista = lista.faixas ?? [];
    const jaTem = lote
      ? lote.every((f) => faixasLista.some((x) => x?.id === f?.id))
      : Boolean(item) && faixasLista.some((f) => f?.id === item.id);

    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "seletor-item";
    botao.setAttribute("role", "option");
    botao.setAttribute("aria-selected", jaTem ? "true" : "false");
    botao.dataset.jaTem = jaTem ? "sim" : "nao";
    botao.dataset.playlistId = lista.id;
    botao.title = lote
      ? `Salvar ${lote.length} faixas em ${lista.nome}`
      : (jaTem ? `Remover de ${lista.nome}` : `Adicionar a ${lista.nome}`);
    botao.setAttribute("aria-label", botao.title);

    const capa = typeof capaDaPlaylist === "function" ? capaDaPlaylist(lista) : null;
    if (capa) {
      const img = document.createElement("img");
      img.className = "seletor-capa";
      img.src = capa;
      img.alt = "";
      botao.append(img);
    } else {
      const vazia = document.createElement("span");
      vazia.className = "seletor-capa-vazia";
      vazia.setAttribute("aria-hidden", "true");
      vazia.replaceChildren(criarIconeSvg("0 0 16 16", ["M6 12.2a1.8 1.8 0 1 1-1.2-1.7V4.2l7-1.4v6.7a1.8 1.8 0 1 1-1.2-1.7V4.6l-4.6.9v6.7Z"], { tamanho: 16, contorno: false }));
      botao.append(vazia);
    }

    const nome = document.createElement("span");
    nome.className = "seletor-nome";
    nome.textContent = lista.nome;
    botao.append(nome);

    const conta = document.createElement("span");
    conta.className = "seletor-conta";
    conta.textContent = `${faixasLista.length}`;
    botao.append(conta);

    if (jaTem) {
      const marca = document.createElement("span");
      marca.className = lista.id === idQueMudou
        ? "seletor-marca seletor-marca--nova"
        : "seletor-marca";
      marca.setAttribute("aria-hidden", "true");
      marca.replaceChildren(criarIconeSvg("0 0 16 16", ["M3.2 8.4 6.5 11.7 13 4.6"], { tamanho: 14 }));
      botao.append(marca);
    }

    botao.addEventListener("click", () => {
      if (lote) {
        const res = adicionarFaixasEmLote(readPlaylists(), lista.id, lote.map(storeableTrack));
        writePlaylists(res.playlists);
        renderPlaylistSection();
        renderSidebarPlaylists();
        if (activeState.view === "playlist" && activeState.id === lista.id) renderPlaylist(lista.id, { manterFiltro: true });
        notify(
          res.adicionadas > 0
            ? `${res.adicionadas} ${res.adicionadas === 1 ? "faixa adicionada" : "faixas adicionadas"} a "${lista.nome}"${res.repetidas ? ` (${res.repetidas} já estavam)` : ""}.`
            : `Todas as faixas da fila já estão em "${lista.nome}".`
        );
        desenharOSeletorDePlaylists(seletorBusca ? seletorBusca.value : "", lista.id);
        return;
      }
      if (!item) return;
      const dentro = (readPlaylists().find((p) => p.id === lista.id)?.faixas ?? [])
        .find((f) => f?.id === item.id);
      if (dentro) {
        writePlaylists(removerFaixa(readPlaylists(), lista.id, item.id, dentro.entryId));
        notify(`${item.name} foi removida de ${lista.nome}.`);
      } else {
        writePlaylists(adicionarFaixa(readPlaylists(), lista.id, storeableTrack(item)));
        notify(`${item.name} foi adicionada a ${lista.nome}.`);
      }
      renderPlaylistSection();
      renderSidebarPlaylists();
      if (activeState.view === "playlist" && activeState.id === lista.id) renderPlaylist(lista.id, { manterFiltro: true });
      const posicao = Array.prototype.indexOf.call(seletorLista.children, botao);
      desenharOSeletorDePlaylists(seletorBusca ? seletorBusca.value : "", lista.id);
      const volta = seletorLista.children[posicao] ?? seletorLista.querySelector(".seletor-item");
      volta?.focus?.();
    });

    seletorLista.append(botao);
  }
}

let miniRedimensionadoPeloSeletor = false;

function restaurarMiniAposSeletor() {
  if (!miniRedimensionadoPeloSeletor) return;
  miniRedimensionadoPeloSeletor = false;
  if (miniPlayerEnabled) {
    const layoutAtual = document.body.dataset.miniLayout || "card";
    void window.roquetifyDesktop?.janelaAcao?.("mini-dimensao", layoutAtual);
  }
}

/** Abre o seletor, *ancorado ao menu, *e nunca fora do ecra.*/
function abrirOSeletorDePlaylists(itemOuLista) {
  if (!seletorDePlaylists) return;
  if (miniPlayerEnabled) {
    const layoutAtual = document.body.dataset.miniLayout || "card";
    if (layoutAtual !== "vertical" || (typeof window !== "undefined" && window.innerHeight < 420)) {
      miniRedimensionadoPeloSeletor = true;
      void window.roquetifyDesktop?.janelaAcao?.("mini-dimensao", "seletor");
    }
  }
  if (Array.isArray(itemOuLista)) {
    const validas = itemOuLista.filter((f) => f?.id);
    if (!validas.length) {
      notify("Não há faixas na fila para salvar em playlist.");
      return;
    }
    itensEmLoteDoSeletor = validas;
    itemDoSeletor = null;
  } else {
    if (!itemOuLista) return;
    itemDoSeletor = itemOuLista;
    itensEmLoteDoSeletor = null;
  }
  quemAbriuOSeletor = document.activeElement;

  const tituloEl = byId("seletor-titulo");
  if (tituloEl) {
    tituloEl.textContent = itensEmLoteDoSeletor ? "Salvar fila em uma playlist" : "Adicionar a uma playlist";
  }
  pintarResumoDoSeletor();

  const quantas = readPlaylists().length;
  if (seletorBusca) {
    seletorBusca.value = "";
    // ***Com poucas playlists a busca nao aparece*** *— *seria ruido.
    //
    // ***O `#2586` — *e aqui estava o `0x0`: *** *esta linha era
    // `seletorBusca.parentElement.hidden = …` *— *e o `parentElement` **mudou de
    // significado** quando o `<input>` passou a ser filho **directo** do
    // `<dialog>` (`#2583`, *para a busca ficar no **topo**, *como o Spotify).*
    //
    // *Antes o pai era a `<div class="seletor-busca">`; *depois, *e' o **proprio
    // dialogo** *— *e com `3` playlists o codigo escondia ***o dialogo inteiro***,
    // *com `open: true` e `display: none`. *Medido no `#2585`.*
    //
    // > ### ***"E quem ganhava era o `[hidden] { display: none !important }`
    // > ### (`styles.css` `L396`) *— *contra o `display: block` que o
    // > ### `showModal()` poe."***
    //
    // ***Agora esconde-se a BUSCA, *nao o pai.***
    seletorBusca.hidden = quantas < BUSCA_A_PARTIR_DE;
  }
  desenharOSeletorDePlaylists();
  // ***O `#2583`: *`showModal()` em vez de `hidden`*** *— *e' o que da' o
  // `Escape`, *o focus trap e o `::backdrop` **de graca'**, *pelo navegador.
  // *E o **posicionamento sai**: *quem centra o dialogo e' o browser.
  // ***O `#2587`: *e o `hidden` SAI antes de abrir.*** *Ele era um resto do
  // popover *— *e o `fechar` punha-o a `true` sem ninguem o tirar. *E com
  // `[hidden] { display: none !important }` (`styles.css` `L396`) *o
  // `!important` **ganhava** ao `display` do `[open]` do user-agent.
  // *Medido no `#2585`: *`open: true` com `display: none` e caixa `0x0`.
  seletorDePlaylists.hidden = false;
  if (typeof seletorDePlaylists.showModal === "function") {
    if (!seletorDePlaylists.open) seletorDePlaylists.showModal();
  } else {
    seletorDePlaylists.setAttribute("open", "");
  }
  if (seletorBusca && !seletorBusca.hidden) seletorBusca.focus();
  else seletorCriar?.focus?.();
}

function fecharOSeletorDePlaylists() {
  if (!seletorDePlaylists) return;
  // ***O `#2587` — *e este `hidden` era o SEGUNDO culpado.***
  // *Ele poe `hidden = true` a fechar *— *e com a regra `[hidden] { display: none
  // !important }` (`styles.css` `L396`) *o `showModal()` seguinte **nao o tirava**:
  // *o `!important` ganha ao `display: block` do `[open]` do user-agent.*
  //
  // > ### ***"E logo o dialogo abria com `open: true` e `display: none` — *o `0x0`
  // > ### medido no `#2585`. *O `hidden` era um resto do tempo do popover, *em que
  // > ### ele era o **unico** mecanismo."***
  //
  // ***Agora quem manda e' o `open` do `<dialog>`*** *— *o `hidden` sai daqui e o
  // `abrir` tira-o. *E o `close()` **nao** precisa dele: `dialog:not([open])` ja'
  // e' `display: none` pelo user-agent.
  if (seletorDePlaylists.open) seletorDePlaylists.close();
  restaurarMiniAposSeletor();
  itemDoSeletor = null;
  itensEmLoteDoSeletor = null;
  quemAbriuOSeletor?.focus?.();
  quemAbriuOSeletor = null;
}

seletorDePlaylists?.addEventListener("close", restaurarMiniAposSeletor);
seletorFechar?.addEventListener("click", fecharOSeletorDePlaylists);
seletorCriar?.addEventListener("click", () => {
  const item = itemDoSeletor;
  const lote = Array.isArray(itensEmLoteDoSeletor) ? itensEmLoteDoSeletor.slice() : null;
  const nomeDigitado = normalizarNome(seletorBusca?.value ?? "");
  const faixasIniciais = lote
    ? lote.map(storeableTrack)
    : item
      ? [storeableTrack(item)]
      : [];

  if (nomeDigitado) {
    const gravadas = readPlaylists();
    const nova = criarPlaylist(nomeDigitado, gravadas, { faixas: faixasIniciais });
    writePlaylists([...gravadas, nova]);
    renderPlaylistSection();
    renderSidebarPlaylists();
    if (seletorBusca) {
      seletorBusca.value = "";
      seletorBusca.hidden = false;
    }
    desenharOSeletorDePlaylists("", nova.id);
    notify(
      lote
        ? `Playlist "${nova.nome}" criada com ${nova.faixas.length} faixas.`
        : item
          ? `Playlist "${nova.nome}" criada com "${item.name}".`
          : `Playlist "${nova.nome}" criada.`
    );
    return;
  }

  fecharOSeletorDePlaylists();
  abrirDialogoCriarPlaylist({
    faixaInicial: item,
    faixasIniciais: lote,
    navegar: false,
    aoCriar: (nova) => {
      if (activeState.view === "library") renderLibrary();
      notify(
        lote
          ? `Playlist "${nova.nome}" criada com ${nova.faixas.length} faixas.`
          : item
            ? `Playlist "${nova.nome}" criada com "${item.name}".`
            : `Playlist "${nova.nome}" criada.`
      );
    },
  });
});
seletorBusca?.addEventListener("input", (e) => desenharOSeletorDePlaylists(e.target.value));
seletorBusca?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && normalizarNome(seletorBusca.value)) {
    const primeiro = seletorLista?.querySelector(".seletor-item:not(.seletor-item--curtidas)");
    if (!primeiro) {
      e.preventDefault();
      seletorCriar?.click();
    }
  }
});
seletorDePlaylists?.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.stopPropagation(); fecharOSeletorDePlaylists(); }
});

function openTrackMenu(event, item, sourceQueue = visiblePlayableTracks) {
  event.preventDefault();
  event.stopPropagation();
  // =========================================================================
  // O `#2575` — *o ponto do RATO, guardado*
  // =========================================================================
  // ***O painel do `#2570` ancorava no **menu** — *e o menu tem
  // `top = Math.min(event.clientY, innerHeight - height - 10)`, *que com um
  // `height` grande devolve **negativo**. *E o painel fazia `Math.max(8, …)`,
  // *logo colava-se ao **topo** e o titulo cortava (visto na `#2572`).*
  //
  // ***O gesto comeca no RATO*** *— *e' onde o operador clicou, *e e' a unica
  // ancora que **nao depende da altura do menu**. *E' tambem o que o Spotify faz:
  // *o menu nasce no cursor, *e o que se abre a seguir nasce ali'.
  // =========================================================================
  pontoDoRato = { x: event.clientX, y: event.clientY };
  const action = (label, handler, comMais = false) => {
    const button = document.createElement("button");
    button.type = "button";
    button.role = "menuitem";
    // **O `comMais` DESENHA o `＋`** - *em vez de escrever o caractere.*
    // *O texto continua no `textContent`, que e o que os testes leem.*
    if (comMais) comMaisDesenhado(button, label);
    else button.textContent = label;
    button.addEventListener("click", () => { closeTrackMenu(); handler(); });
    return button;
  };
  /** Uma linha divisória entre grupos de ação. Não é clicável e não recebe foco. */
  /**
   * O relatorio de fontes como item de menu — informativo, nao clicavel.
   *
   * Mostra a escolhida e, quando houver, as recusadas com o motivo. O motivo
   * e o que responde "por que nao a oficial?": sem ele o usuario so ve um nome
   * de fonte e nao aprende nada.
   *
   * NAO usa `action()` de proposito: aquele helper fecha o menu ao clique e
   * poe `role="menuitem"`. Um leitor de tela anunciaria "item de menu" para
   * algo que nao tem acao — e o usuario tentaria ativar.
   */
  const infoDeFontes = (fontes) => {
    const box = document.createElement("div");
    box.className = "context-menu-info";

    const titulo = document.createElement("strong");
    titulo.textContent = linhaDeTexto(fontes);
    box.append(titulo);

    // A escolhida primeiro, depois as recusadas com o motivo. Limite de 3 para
    // o menu nao crescer mais que a lista de acoes.
    const linhas = fontes.candidatas.slice(0, 3);
    for (const linha of linhas) {
      const item = document.createElement("span");
      const ehEscolhida = linha.motivo === MOTIVO.ESCOLHIDA;
      item.className = ehEscolhida ? "fontes-linha is-escolhida" : "fontes-linha";
      item.textContent = ehEscolhida
        ? `${linha.fonte} · ${linha.explicacao}`
        : `${linha.fonte}: ${linha.explicacao}`;
      box.append(item);
    }
    return box;
  };

  const separator = () => {
    const line = document.createElement("div");
    line.className = "context-menu-separator";
    line.setAttribute("role", "separator");
    line.setAttribute("aria-hidden", "true");
    return line;
  };
  // CURTIR E CRIAR PLAYLIST SÃO COISAS DIFERENTES — e o menu dizia o contrário.
  //
  // Antes: "Salvar na biblioteca" (que na verdade CURTE) ficava na linha de cima
  // e "＋ Nova playlist com esta música" na de baixo, sem separação. Um clique
  // errado criava "Minha playlist #N" e o usuário via um card de playlist novo
  // onde esperava ver a faixa nas Curtidas.
  //
  // Agora o rótulo nomeia o destino real (Curtidas) e as ações de playlist
  // ganham um separador visual, para não competirem com o like.
  const actions = [
    action("Ouvir agora", () => tocarFaixaDeLista(item, sourceQueue)),
    // =======================================================================
    // AS TRES POSICOES NA FILA — em vez de so "adicionar ao fim"
    // =======================================================================
    // ANTES havia UMA acao: "Adicionar à fila", que sempre ia para o fim. Quem
    // quisesse a faixa a seguir tinha de adicionar e depois ARRASTAR ate o topo
    // — exatamente o trabalho que a fila reordenavel existe para permitir, e
    // nao para exigir.
    //
    // O par "inserir a seguir" + "tocar agora" e o mesmo que o Jockie Music
    // expoe em SEIS comandos diferentes (medido em 20/10/2026 sobre os 90
    // comandos publicados). Nao e detalhe de um comando: e contrato de fila.
    action("Tocar a seguir", () => {
      addTrackToQueue(item, POSICOES.A_SEGUIR);
      notify(`${item.name} toca a seguir.`);
    }),
    action("Adicionar à fila", () => { addTrackToQueue(item); notify(`${item.name} foi adicionada à fila.`); }),
    action("Tocar agora", () => { void tocarItemAgora(item); }),
    action(isFavorite(item.id) ? "Remover das Músicas curtidas" : "Curtir (Músicas curtidas)", () => toggleFavorite(item))
  ];
  if (!item.isLive && !isPreviewOnly(item) && !isSpotifyTrack(item) && (!isYouTubeTrack(item) || item.playbackType === "youtube-resolve")) {
    // =====================================================================
    // 2026-10-28 — A ESCOLHA, NO SÍTIO ONDE O UTILIZADOR JÁ ESTÁ
    // =====================================================================
    // *O operador:* ***«adicionar essa opção de pode escolher se quer baixar no
    // local ou no cache».***
    //
    // *Não vira um submenu.* *O comentário do menu das playlists já fixou a
    // regra: «um submenu para dois ou três nomes é uma viagem de ida e volta».*
    // *Aqui são três verbos — *e o que se ganha em os ter à vista é saber **o que
    // cada um faz** antes de carregar.*
    //
    // ***O que já foi baixado continua a ter «Remover download»*** *— *uma faixa
    // não pode ter dois downloads ao mesmo tempo.*
    // =====================================================================
    const modoAtual = normalizarModoDeDownload(readStored("roquetify:download-modo", "arquivo"));
    if (isDownloaded(item)) {
      actions.push(action("Remover download", () => downloadTrack(item)));
    } else {
      for (const modo of MODOS_DE_DOWNLOAD) {
        const marca = modo === modoAtual ? "✓ " : "";
        actions.push(action(`${marca}${ROTULOS_DE_MODO[modo]}`, () => {
          // *escolher no menu também **grava a preferência** — *a proxima faixa
          // usa a mesma, e o menu seguinte mostra o ✓ no sítio certo*
          writeStored("roquetify:download-modo", modo);
          void downloadTrack(item, modo);
        }));
      }
    }
  }
  // =====================================================================
  // 2026-10-28 — «ABRIR A PASTA DE DOWNLOADS», o item que o ADR-004 deixou pendente
  // =====================================================================
  // *O ADR-004, na seccao «Pendente», escreve:*
  //
  //   » ***«Botao "Abrir pasta de downloads" na interface (o canal de IPC
  //   » existe, a UI ainda nao)».***
  //
  // *E o operador voltou a pedi-lo:* ***«junto com isso por opcao de abrir a pasta
  // dos downloads locais dos mp3 das musicas».***
  //
  // *O canal esta' construido e provado desde 20/10:*
  //
  //     electron/preload.cjs ... abrirPastaDownloads: () => ipcRenderer.invoke("roquetify:abrir-pasta-downloads")
  //     electron/main.mjs ...... shell.openPath(app.getPath("userData")/Downloads)
  //
  // *E o `app.js` **nunca o chamava** — *0 referencias, medido.*
  //
  // ***So' aparece quando ha' ponte.*** *No navegador nao existe pasta para
  // abrir, e um item que nao faz nada e' pior do que um item ausente.*
  // =====================================================================
  if (globalThis.roquetifyDesktop?.abrirPastaDownloads) {
    actions.push(action("Abrir a pasta de downloads", () => {
      void globalThis.roquetifyDesktop.abrirPastaDownloads()
        .then((r) => {
          // *o `main` devolve `{ ok, erro }` — *e um erro silencioso seria outra
          // vez o defeito que nao se ve.*
          if (r && r.ok === false) notify(`Não foi possível abrir a pasta: ${r.erro ?? "motivo desconhecido"}.`, true);
        })
        .catch(() => notify("Não foi possível abrir a pasta de downloads.", true));
    }));
  }
  // AS PLAYLISTS ENTRAM NO MESMO MENU, uma linha cada —“ e nao um submenu.
  // Um submenu para uma lista que costuma ter duas ou tres entradas e uma
  // viagem de ida e volta para escolher entre dois nomes. Com uma linha por
  // playlist o usuario escolhe no mesmo gesto em que abriu o menu.
  //
  // Quando nao ha nenhuma, a opcao cria —“ e ja poe a faixa dentro. Ver
  // `criarListaCom`.
  // =======================================================================
    // O `#2571` — *UMA accao, e o painel*
    // =======================================================================
    // ***O operador:*** *«era para aparecer adicionar a uma playlist existentes e
    // ai sim abri um gui com as playlists que ela pode entrar ... caso o usuario
    // tivesse inumeras playlist essa guia ia aumentar pra baixo infinitas vezes»*.
    //
    // ***Antes eram N linhas*** *— *uma por playlist — *e o `abrirOMenuDeContexto`
    // calcula `height = clicaveis * 42 + separadores * 9 + 12`, *linear em N.*
    // *MEDIDO (`#2569`):* *`N=30` dava **`1619`** px com o topo a **`-595`** *—
    // fora do ecra; *`N=100` dava **`4559`** px.*
    //
    // ***E havia um segundo defeito:*** *`if (jaTem) continue` fazia a playlist
    // que **ja' tem** a faixa **desaparecer** *— *em vez de aparecer marcada.
    // *O sinal de que a accao funcionou era o mesmo de que a playlist nao existe.*
    //
    // > ### ***"E o painel **para** de crescer: *`max-height: min(52vh, 420px)`
    // > ### com scroll interno, *busca a partir de `8` playlists, *e o «ja' tem»
    // > ### como **estado**."***
    // =======================================================================
    actions.push(separator());
    actions.push(action("Adicionar a uma playlist", () => abrirOSeletorDePlaylists(item)));
    actions.push(action("Nova playlist com esta música", () => abrirDialogoCriarPlaylist({ faixaInicial: item }), true));
  // =======================================================================
  // DE ONDE VEO O AUDIO — o relatorio de fontes, no menu
  // =======================================================================
  // O `item.fontes` chega em TODAS as rotas de resolucao desde 20/10. O que
  // faltava era a tela.
  //
  // ESTE ITEM NAO E ACAO, e isso e deliberado: ele nao faz nada, ele DIZ. Um
  // botao que parece clicavel e nao responde e pior que texto puro — o usuario
  // clica duas vezes antes de entender que ali nao ha o que clicar.
  //
  // POR QUE NO MENU, e nao numa tela propria: a pergunta "por que esta tocando
  // isto?" nasce aqui, no momento em que a faixa toca. Uma tela separada
  // exigiria que o usuario soubesse que ela existe.
  if (item.fontes?.total) {
    actions.push(separator());
    actions.push(infoDeFontes(item.fontes));
  }

  actions.push(separator());
  actions.push(action("Não tocar esta faixa", () => {
    persistirBloqueios(bloquearFaixa(bloqueiosEstado, item));
    notify(`"${item.name}" adicionada aos bloqueados.`);
    if (currentTrack && sameOccurrence(currentTrack, item)) playAdjacent(1);
  }));
  if (item.creator) {
    actions.push(action(`Ir para o artista (${item.creator})`, () => abrirArtistaDaFaixa(item)));
    actions.push(action(`Bloquear artista (${item.creator})`, () => {
      persistirBloqueios(bloquearArtista(bloqueiosEstado, item.creator));
      notify(`Artista "${item.creator}" bloqueado.`);
      if (currentTrack && estaBloqueado(bloqueiosEstado, currentTrack)) playAdjacent(1);
    }));
  }
  if (item.externalUrl) actions.push(action(`Abrir na ${item.sourceLabel ?? "fonte"}`, () => window.open(item.externalUrl, "_blank", "noopener")));
  abrirOMenuDeContexto(actions, event);
}

// ===========================================================================
// O `#135` — *o caminho JA ESTAVA ESCRITO, e eu escrevi um segundo, pior*
// ===========================================================================
// ***MEDIDO em 23/10/2026, DEPOIS de eu escrever uma `posicionarMenu`:***
//
//     `openTrackMenu` ja fazia tudo:
//        L2065  `trackContextMenu.replaceChildren(...actions)`
//        L2066  `trackContextMenu.hidden = false`
//        L2072  `const height = clicaveis * 42 + separadores * 9 + 12`  <<< ** a altura CALCULADA **
//        L2073  `style.left = Math.min(event.clientX, innerWidth - width - 10)`
//        L2075  `actions[0]?.focus()`                                  <<< ** e o FOCO **
//
// ***E a minha versao fazia o mesmo **pior**:***
//
//     `menu.style.left = Math.min(evento.clientX, window.innerWidth - ** 240 **)`
//     `menu.style.top  = Math.min(evento.clientY, window.innerHeight - ** 120 **)`
//     ** e sem `focus()` ** — *logo o menu do teclado nao funcionava*
//
// > ### ***"Logo `240` e `120` eram numeros **inventados**, *onde o deles mede a
// > ### altura **a partir do conteudo**."***
//
// > ### ***"E e o `#134` outra vez, *na mesma ronda: *inventei `fecharMenuDeContexto`
// > ### (existe `closeTrackMenu`), *e inventei `posicionarMenu` (existe desde o
// > ### menu das faixas)."***
//
// > ### ***"E e a QUINTA vez hoje de «nao procurei antes de escrever»."***
//
// ---------------------------------------------------------------------------
// A CORRECCAO: o que era comum vira UM caminho, e os DOIS menus passam por ele
// ---------------------------------------------------------------------------
// ***Esta funcao recebe as **accoes** e o **evento** — *e faz o resto:*
// *poe os filhos, mostra, mede a altura pelo conteudo, e da o foco.*
//
// > ### ***"E o menu da playlist passa a ser **um cliente** deste caminho,
// > ### *e nao um **gemeo** dele."***
// ===========================================================================
function abrirOMenuDeContexto(actions, event) {
  if (!trackContextMenu) return;
  trackContextMenu.replaceChildren(...actions);
  trackContextMenu.hidden = false;
  const width = 230;
  // O separador é mais baixo que um botão; contar só os clicáveis mantém a
  // altura do menu correta e não deixa o último item fora da tela.
  const clicaveis = actions.filter((node) => !node.classList.contains("context-menu-separator")).length;
  const separadores = actions.length - clicaveis;
  const height = clicaveis * 42 + separadores * 9 + 12;
  trackContextMenu.style.left = `${Math.min(event.clientX, innerWidth - width - 10)}px`;
  trackContextMenu.style.top = `${Math.min(event.clientY, innerHeight - height - 10)}px`;
  actions[0]?.focus();
}

function ehViewportCelular() {
  const w = Number(globalThis.innerWidth);
  const h = Number(globalThis.innerHeight);
  if (w > 0 && w <= 760) return true;
  if (h > 0 && h <= 500 && globalThis.matchMedia?.("(pointer: coarse)")?.matches === true) return true;
  return false;
}

function faixaPodeTocarOuResolver(item) {
  if (!item || typeof item !== "object") return false;
  if (item.streamUrl) return true;
  const temIdentidade = Boolean(
    item.remoteId ||
    item.videoId ||
    item.spotifyUri ||
    (String(item.name ?? "").trim() && String(item.creator ?? "").trim())
  );
  if (!temIdentidade) return false;
  const fonteNorm = String(item.source ?? "").trim().toLowerCase();
  if (!fonteNorm) return true;
  return [
    "spotify", "spotify-public", "spotify-embed", "deezer", "youtube", "youtube-music",
    "soundcloud", "bandcamp", "audius", "imported", "playlist-import", "itunes",
    "musicbrainz", "biblioteca-usuario",
  ].includes(fonteNorm) || Boolean(item.remoteId || item.videoId || item.spotifyUri || (item.name && item.creator));
}

const PREWARM_VIDEO_IDS_MAX = 120;
const HOVER_PREWARM_DELAY_MS = 120;
const HOVER_RESOLVE_DELAY_MS = 160;
const HOVER_RESOLVE_CACHE_MAX = 50;
const HOVER_RESOLVE_TTL_MS = 10 * 60 * 1000;
const prewarmVideoIdsSent = new Set();
const hoverResolveCache = new Map();
const alvoHoverPreAquecimento = new WeakMap();

function extrairVideoIdYtMusic(valor) {
  if (typeof valor !== "string") return "";
  const bruto = valor.startsWith("ytmusic:") ? valor.slice("ytmusic:".length).trim() : valor.trim();
  return bruto.length === 11 && /^[A-Za-z0-9_-]+$/.test(bruto) ? bruto : "";
}

function aquecerVideoYtMusic(videoIdOuStream) {
  const videoId = extrairVideoIdYtMusic(videoIdOuStream);
  if (!videoId || prewarmVideoIdsSent.has(videoId)) return false;
  while (prewarmVideoIdsSent.size >= PREWARM_VIDEO_IDS_MAX) {
    const maisAntigo = prewarmVideoIdsSent.values().next().value;
    if (maisAntigo === undefined) break;
    prewarmVideoIdsSent.delete(maisAntigo);
  }
  prewarmVideoIdsSent.add(videoId);
  try {
    Promise.resolve(fetch(`/api/ytmusic-prewarm?videoId=${encodeURIComponent(videoId)}`)).catch(() => {});
  } catch {
    // Pre-aquecimento e opcional.
  }
  return true;
}

function chavePreResolucaoDeHover(item) {
  if (!item || typeof item !== "object") return "";
  const nome = String(item.name ?? "").trim();
  const criador = String(item.creator ?? item.artist ?? item.sourceCreator ?? "").trim();
  const idEstavel = String(
    item.id || item.remoteId || item.videoId || item.spotifyUri || (nome || criador ? `${nome}-${criador}` : "")
  ).trim();
  if (!idEstavel && !nome) return "";
  const duracao = Math.round(Number(item.catalogDurationSeconds ?? item.durationSeconds) || 0);
  const sufixoManual = item.manualRecording && item.videoId ? `|manual:${item.videoId}` : "";
  return `${idEstavel}|${nome}|${criador}|${duracao}${sufixoManual}`;
}

function normalizarItemParaPreResolucao(itemBruto) {
  if (!itemBruto || typeof itemBruto !== "object" || itemBruto.isLive || itemBruto.offlinePlayback) return null;
  let item = itemBruto;
  if (!item.streamUrl) {
    if (!faixaPodeTocarOuResolver(item)) return null;
    const idResolvivel = item.id || item.remoteId || item.videoId || item.spotifyUri || `${item.name ?? ""}-${item.creator ?? ""}`;
    item = {
      ...item,
      id: item.id || idResolvivel,
      streamUrl: `resolve:${idResolvivel}`,
      playbackType: "youtube-resolve",
      fullOnly: true,
    };
  }
  const escolha = typeof recordingChoices?.get === "function" ? recordingChoices.get(item) : null;
  if (escolha && typeof withRecordingChoice === "function") {
    try { item = withRecordingChoice(item, escolha); } catch { /* escolha invalida */ }
  }
  if (item.playbackType !== "youtube-resolve") return null;
  return item;
}

function iniciarPreResolucaoDeHover(itemBruto) {
  const item = normalizarItemParaPreResolucao(itemBruto);
  if (!item) return null;
  const chave = chavePreResolucaoDeHover(item);
  if (!chave) return null;
  const agora = Date.now();
  const existente = hoverResolveCache.get(chave);
  if (existente && (agora - existente.at) < HOVER_RESOLVE_TTL_MS) {
    existente.promise.then((res) => {
      if (typeof res?.streamUrl === "string" && res.streamUrl.startsWith("ytmusic:")) {
        aquecerVideoYtMusic(res.streamUrl);
      }
    }).catch(() => {});
    return existente.promise;
  }
  if (existente) hoverResolveCache.delete(chave);
  while (hoverResolveCache.size >= HOVER_RESOLVE_CACHE_MAX) {
    const maisAntiga = hoverResolveCache.keys().next().value;
    if (maisAntiga === undefined) break;
    hoverResolveCache.delete(maisAntiga);
  }
  let promessaBase;
  try {
    promessaBase = Promise.resolve(remoteService.resolve(item));
  } catch (erro) {
    promessaBase = Promise.reject(erro);
  }
  const promise = promessaBase
    .then((resolvido) => {
      if (!resolvido || typeof resolvido !== "object" || (!resolvido.streamUrl && !resolvido.videoId)) {
        hoverResolveCache.delete(chave);
        return null;
      }
      if (typeof resolvido.streamUrl === "string" && resolvido.streamUrl.startsWith("ytmusic:")) {
        aquecerVideoYtMusic(resolvido.streamUrl);
      }
      return resolvido;
    })
    .catch(() => {
      hoverResolveCache.delete(chave);
      return null;
    });
  hoverResolveCache.set(chave, { at: agora, promise });
  return promise;
}

function invalidarPreResolucaoDeHover(item) {
  const chave = chavePreResolucaoDeHover(item);
  if (chave) hoverResolveCache.delete(chave);
}

async function consumirPreResolucaoDeHover(item, signal) {
  if (!item || item._tentouFallbackPublico) return null;
  const chave = chavePreResolucaoDeHover(item);
  if (!chave) return null;
  const entrada = hoverResolveCache.get(chave);
  if (!entrada) return null;
  if ((Date.now() - entrada.at) >= HOVER_RESOLVE_TTL_MS) {
    hoverResolveCache.delete(chave);
    return null;
  }
  if (signal?.aborted) return null;
  try {
    let aguardar = entrada.promise;
    if (signal && typeof signal.addEventListener === "function") {
      aguardar = new Promise((resolve, reject) => {
        const aoAbortar = () => resolve(null);
        signal.addEventListener("abort", aoAbortar, { once: true });
        entrada.promise.then(
          (val) => {
            signal.removeEventListener?.("abort", aoAbortar);
            resolve(val);
          },
          (err) => {
            signal.removeEventListener?.("abort", aoAbortar);
            reject(err);
          }
        );
      });
    }
    const resolvido = await aguardar;
    if (signal?.aborted) return null;
    if (!resolvido || typeof resolvido !== "object" || (!resolvido.streamUrl && !resolvido.videoId)) {
      hoverResolveCache.delete(chave);
      return null;
    }
    return resolvido;
  } catch {
    hoverResolveCache.delete(chave);
    return null;
  }
}

function vincularPreAquecimentoDeHover(elemento, itemOuGetter) {
  if (!elemento || typeof elemento.addEventListener !== "function") return elemento;
  const jaVinculado = alvoHoverPreAquecimento.has(elemento);
  alvoHoverPreAquecimento.set(elemento, itemOuGetter);
  if (jaVinculado) return elemento;
  let timerHover = null;
  const cancelarTimerHover = () => {
    if (timerHover !== null) {
      clearTimeout(timerHover);
      timerHover = null;
    }
  };
  elemento.addEventListener("pointerenter", (evento) => {
    cancelarTimerHover();
    if (evento?.pointerType !== "mouse" || ehViewportCelular()) return;
    const fonteItem = alvoHoverPreAquecimento.get(elemento);
    const item = typeof fonteItem === "function" ? fonteItem() : fonteItem;
    if (!item || typeof item !== "object" || item.isLive || item.offlinePlayback) return;
    const escolha = typeof recordingChoices?.get === "function" ? recordingChoices.get(item) : null;
    const alvo = (escolha && typeof withRecordingChoice === "function")
      ? (() => { try { return withRecordingChoice(item, escolha); } catch { return item; } })()
      : item;
    const stream = typeof alvo.streamUrl === "string" ? alvo.streamUrl : "";
    if (stream.startsWith("ytmusic:")) {
      const videoId = extrairVideoIdYtMusic(stream);
      if (!videoId || prewarmVideoIdsSent.has(videoId)) return;
      timerHover = setTimeout(() => {
        timerHover = null;
        if (ehViewportCelular()) return;
        aquecerVideoYtMusic(videoId);
      }, HOVER_PREWARM_DELAY_MS);
      return;
    }
    const precisaResolver = alvo.playbackType === "youtube-resolve"
      || (!stream && faixaPodeTocarOuResolver(alvo));
    if (precisaResolver) {
      timerHover = setTimeout(() => {
        timerHover = null;
        if (ehViewportCelular()) return;
        iniciarPreResolucaoDeHover(alvo);
      }, HOVER_RESOLVE_DELAY_MS);
    }
  });
  elemento.addEventListener("pointerleave", cancelarTimerHover);
  elemento.addEventListener("pointercancel", cancelarTimerHover);
  return elemento;
}

function makeAlbumCard(item) {
  const card = document.createElement("article");
  card.className = "album-card";
  // ***`data-item-id` E O REGISTO — que FALTAVAM AQUI.***
  // =========================================================================
  // *MEDIDO no browser, com 24 cartoes na home:*
  //
  //     cards[0].dataset.itemId .... **"(SEM ID)"**
  //     cards[1].dataset.itemId .... **"(SEM ID)"**
  //     e os 24 idem
  //
  // ***O `makeCard` (dos resultados) escreve o `data-item-id`; o
  // `makeAlbumCard` (dos cartoes da home) NAO escrevia.***
  // *Consequencias reais:*
  //   * o long-press nao sabia que item era, e o menu nao abria;
  //   * o «...» injetado tambem nao;
  //   * e o chip «Musicas» nao tinha por onde filtrar.
  // =========================================================================
  card.dataset.itemId = item.id ?? "";
  registarItens([item]);   // *para o long-press saber o item*
  card.append(artworkFor(item));
  // =========================================================================
  // O `#2551` — *a bola sai, o MENU entra*
  // =========================================================================
  // ***O operador:*** *«retirar essa bola ao passar o dedo no card de musica e
  // adicionar funcoes com o clique do botao direito do mouse»*.
  //
  // ***A bola era o `createFavoriteButton`*** *— *um circulo `44x44` de fundo
  // `rgb(245, 107, 168)` que aparecia no `:hover` (`styles.css` `L1302`).
  // *Sai daqui.*
  //
  // ***E o menu ja' existia*** *— *o `openTrackMenu` (`L2141`) monta **dez**
  // accoes: *Ouvir agora, *Tocar a seguir, *Adicionar à fila, *Curtir, *Remover
  // das curtidas, *Adicionar a uma playlist, *Nova playlist com esta música,
  // *Baixar para ouvir offline, *e as playlists do submenu.
  //
  // > ### ***"Faltava **liga-lo ao cartao** — *o `makeAlbumCard` nao tinha
  // > ### `contextmenu` nenhum. *Medido em 23/10/2026."***
  // =========================================================================
  card.addEventListener("contextmenu", (evento) => openTrackMenu(evento, item));
  const copy = document.createElement("div");
  copy.className = "album-copy";
  const title = document.createElement("strong");
  title.textContent = item.name;
  const artist = document.createElement("span");
  artist.textContent = item.creator;
  if (item.creator) {
    artist.className = "artista-clicavel";
    artist.title = `Ver artista ${item.creator}`;
    artist.addEventListener("click", (ev) => {
      if (ehViewportCelular()) return;
      ev.stopPropagation();
      abrirArtistaDaFaixa(item);
    });
  }
  copy.append(title, artist);
  card.append(copy);
  if (item.streamUrl || item.type === "artists") {
    const actions = document.createElement("div");
    actions.className = "card-actions";
    if (item.streamUrl) {
      actions.append(createPlayButton(item, "Ouvir"), createQueueButton(item));
    }
    if (item.type === "artists" && item.name) {
      const btnParecidos = document.createElement("button");
      btnParecidos.type = "button";
      btnParecidos.className = "artista-parecidos-btn";
      btnParecidos.textContent = "Parecidos";
      btnParecidos.setAttribute("aria-expanded", "false");
      btnParecidos.setAttribute("aria-label", `Ver artistas parecidos com ${item.name}`);
      btnParecidos.addEventListener("click", (ev) => {
        ev.stopPropagation();
        void alternarArtistasSimilares(card, item, btnParecidos);
      });
      actions.append(btnParecidos);
    }
    card.append(actions);
  }
  const ehColecaoSemStream = !item.streamUrl && ["artists", "albums", "playlists"].includes(String(item.type ?? ""));
  const podeTocarCartao = Boolean(item.streamUrl || (!ehColecaoSemStream && faixaPodeTocarOuResolver(item)));
  if (podeTocarCartao) {
    vincularPreAquecimentoDeHover(card, item);
  }
  if (podeTocarCartao || ehColecaoSemStream) {
    card.classList.add("album-card--clicavel");
    card.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a, input, select, textarea")) return;
      if (!ehViewportCelular() && evento.target.closest(".artista-clicavel")) return;
      if (podeTocarCartao) {
        tocarFaixaDeLista(item, visiblePlayableTracks);
      } else if (item.localPlaylistId) {
        window.location.hash = `#/playlist/${encodeURIComponent(item.localPlaylistId)}`;
      } else if (item.remoteId) {
        navigateCollection(item);
      } else if (item.name) {
        navigateSearch(item.name, "all");
      }
    });
  }
  return card;
}

async function alternarArtistasSimilares(card, artistaItem, botao) {
  const secao = card?.closest(".content-section");
  if (!secao || !artistaItem?.name) return;
  const nome = String(artistaItem.name).trim();
  const existente = secao.querySelector(".artistas-similares-bloco");
  if (existente && existente.dataset.artista === nome) {
    existente.remove();
    botao?.setAttribute("aria-expanded", "false");
    return;
  }
  if (existente) existente.remove();
  for (const b of secao.querySelectorAll(".artista-parecidos-btn[aria-expanded='true']")) {
    b.setAttribute("aria-expanded", "false");
  }
  botao?.setAttribute("aria-expanded", "true");

  const bloco = document.createElement("div");
  bloco.className = "artistas-similares-bloco";
  bloco.dataset.artista = nome;

  const topo = document.createElement("div");
  topo.className = "artistas-similares-topo";
  const titulo = document.createElement("strong");
  titulo.textContent = `Artistas parecidos com ${nome}`;
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "artistas-similares-fechar";
  fechar.textContent = "Fechar";
  fechar.setAttribute("aria-label", `Fechar artistas parecidos com ${nome}`);
  fechar.addEventListener("click", () => {
    bloco.remove();
    botao?.setAttribute("aria-expanded", "false");
  });
  topo.append(titulo, fechar);

  const estado = document.createElement("p");
  estado.className = "artistas-similares-estado";
  estado.textContent = "Procurando artistas relacionados…";
  bloco.append(topo, estado);
  secao.append(bloco);

  try {
    const resp = await fetch(`/api/artist-similar?artist=${encodeURIComponent(nome)}`, {
      headers: { accept: "application/json" },
    });
    if (!resp.ok) throw new Error("falha");
    const dados = await resp.json();
    if (!bloco.isConnected) return;
    const lista = Array.isArray(dados?.items) ? dados.items.filter((x) => x?.name && !estaBloqueado(bloqueiosEstado, { name: x.name, creator: x.name })) : [];
    if (!lista.length) {
      estado.textContent = "Nenhum artista relacionado encontrado agora.";
      return;
    }
    estado.remove();
    const wrapSimilares = document.createElement("div");
    wrapSimilares.className = "carrossel-wrap artistas-similares-wrap";
    const faixa = document.createElement("div");
    faixa.className = "artistas-similares-faixa";
    faixa.setAttribute("role", "list");
    for (const rel of lista.slice(0, 12)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "artista-similar-card";
      btn.setAttribute("role", "listitem");
      btn.setAttribute("aria-label", `Buscar músicas de ${rel.name}`);
      const img = document.createElement("img");
      img.alt = `Foto de ${rel.name}`;
      img.loading = "lazy";
      aplicarCapa(img, rel.artworkUrl, { name: rel.name, creator: rel.name });
      const rotulo = document.createElement("strong");
      rotulo.textContent = rel.name;
      btn.append(img, rotulo);
      if (Number(rel.fans) > 0) {
        const sub = document.createElement("small");
        sub.textContent = `${Number(rel.fans).toLocaleString("pt-BR")} fãs`;
        btn.append(sub);
      }
      btn.addEventListener("click", () => {
        if (rel.remoteId) {
          navigateCollection({
            type: "artists",
            remoteId: rel.remoteId,
            name: rel.name,
            creator: rel.name,
            artworkUrl: rel.artworkUrl ?? "",
          });
        } else {
          navigateSearch(rel.name, "all");
        }
      });
      faixa.append(btn);
    }
    const btnPrevSim = criarSetaDeCarrossel("prev", `Rolar artistas parecidos com ${nome} para a esquerda`, "M10 3.25 5.25 8 10 12.75");
    const btnNextSim = criarSetaDeCarrossel("next", `Rolar artistas parecidos com ${nome} para a direita`, "M6 3.25 10.75 8 6 12.75");
    ligarNavegacaoDoCarrossel(faixa, btnPrevSim, btnNextSim);
    wrapSimilares.append(btnPrevSim, faixa, btnNextSim);
    bloco.append(wrapSimilares);
  } catch {
    if (bloco.isConnected) {
      estado.textContent = "Não foi possível carregar artistas parecidos agora.";
    }
  }
}

function makeCard(item) {
  const card = document.createElement("article");
  card.className = "result-card";
  card.dataset.itemId = item.id;
  card.dataset.itemType = item.type || "";
  registarItens([item]);   // *para o long-press saber o item*
  const capaEl = artworkFor(item);
  const duracao = Number(item.durationSeconds) || 0;
  if (item.type === "videos" && (item.isLive || duracao > 0)) {
    const pill = document.createElement("span");
    pill.className = item.isLive ? "video-duration-pill video-duration-pill--live" : "video-duration-pill";
    pill.textContent = item.isLive ? "AO VIVO" : formatTime(duracao);
    capaEl.append(pill);
  }
  card.append(capaEl);
  // ***O `#2551` — *o mesmo tratamento do `makeAlbumCard`: *sem bola, com menu.***
  card.addEventListener("contextmenu", (evento) => openTrackMenu(evento, item));

  const copy = document.createElement("div");
  copy.className = "card-copy";
  const title = document.createElement("strong");
  title.textContent = item.name;
  const meta = document.createElement("span");
  const partesMeta = [`${CATEGORY_LABELS[item.type] ?? "Item"} — ${item.creator || "Desconhecido"}`];
  if (item.isLive) partesMeta.push("AO VIVO");
  else if (duracao > 0) partesMeta.push(formatTime(duracao));
  if (item.viewCountText) partesMeta.push(item.viewCountText);
  meta.textContent = partesMeta.join(" · ");
  copy.append(title, meta);
  card.append(copy);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  if (item.streamUrl) {
    actions.append(createPlayButton(item));
    actions.append(createQueueButton(item));
    if (item.type === "videos") {
      const more = document.createElement("button");
      more.className = "track-more";
      more.type = "button";
      more.replaceChildren(iconeDeTresPontos());
      more.title = `Mais opções para ${item.name}`;
      more.setAttribute("aria-label", `Mais opções para ${item.name}`);
      more.addEventListener("click", (event) => openTrackMenu(event, item));
      actions.append(createFavoriteButton(item, "track-like"), more);
    }
    card.classList.add("result-card--clicavel");
    vincularPreAquecimentoDeHover(card, item);
    card.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a, input, select, textarea")) return;
      tocarFaixaDeLista(item, visiblePlayableTracks);
    });
  }
  if (!item.streamUrl && ["artists", "albums", "playlists"].includes(item.type)) {
    const abrirColecao = () => {
      if (item.localPlaylistId) {
        window.location.hash = `#/playlist/${encodeURIComponent(item.localPlaylistId)}`;
      } else {
        navigateCollection(item);
      }
    };
    const open = document.createElement("button");
    open.className = "play-button";
    open.type = "button";
    // **O `(5)`: o `Abrir` ganha uma seta a sair da caixa** - *entra na coleccao.*
    comIcone(open, "abrir", "Abrir");
    open.setAttribute("aria-label", `Abrir ${item.name ?? "a coleccao"}`);
    open.addEventListener("click", abrirColecao);
    actions.append(open);
    card.classList.add("is-openable");
    card.addEventListener("dblclick", abrirColecao);
  }
  if (!item.streamUrl && item.source === "musicbrainz") {
    const connect = document.createElement("button");
    connect.className = "play-button";
    connect.type = "button";
    // **E o `Conectar YouTube` ganha o desenho de ligacao** - *liga uma conta.*
    comIcone(connect, "link", "Conectar YouTube");
    connect.setAttribute("aria-label", "Conectar a chave da YouTube Data API");
    connect.addEventListener("click", () => sourceSettings.click());
    actions.append(connect);
  }
  if (item.externalUrl) actions.append(createExternalLink(item));
  card.append(actions);
  return card;
}

function selecionarLinhaDeFaixa(row, itemId = "") {
  const selecionadas = document.querySelectorAll(".track-row.is-selected, .library-row.is-selected");
  for (const anterior of selecionadas) {
    if (anterior !== row) {
      anterior.classList.remove("is-selected");
      anterior.setAttribute("aria-selected", "false");
    }
  }
  if (linhaFaixaSelecionada && linhaFaixaSelecionada !== row) {
    linhaFaixaSelecionada.classList.remove("is-selected");
    linhaFaixaSelecionada.setAttribute("aria-selected", "false");
  }
  linhaFaixaSelecionada = row || null;
  idFaixaSelecionada = String(itemId || row?.dataset?.itemId || "");
  if (row) {
    row.classList.add("is-selected");
    row.setAttribute("aria-selected", "true");
  }
}

function acionarToqueOuPausaDaLinha(item, aoTocarNova) {
  if (!item) return;
  if (pendingTrack && pendingTrack.id && pendingTrack.id === item.id) {
    pauseActive();
    return;
  }
  if (currentTrack && currentTrack.id && currentTrack.id === item.id) {
    if (activePaused()) playActive();
    else pauseActive();
    return;
  }
  aoTocarNova?.();
}

function criarOverlayMiniaturaDeFaixa() {
  const overlay = document.createElement("span");
  overlay.className = "track-thumb-overlay";
  overlay.setAttribute("aria-hidden", "true");

  const svgPlay = document.createElementNS(SVG_NS_MINIATURA, "svg");
  svgPlay.setAttribute("class", "track-thumb-icon track-thumb-icon--play");
  svgPlay.setAttribute("viewBox", "0 0 24 24");
  svgPlay.setAttribute("width", "18");
  svgPlay.setAttribute("height", "18");
  svgPlay.setAttribute("aria-hidden", "true");
  svgPlay.setAttribute("focusable", "false");
  const pathPlay = document.createElementNS(SVG_NS_MINIATURA, "path");
  pathPlay.setAttribute("fill", "currentColor");
  pathPlay.setAttribute("d", "M8 5.5v13l11-6.5-11-6.5z");
  svgPlay.append(pathPlay);

  const svgPause = document.createElementNS(SVG_NS_MINIATURA, "svg");
  svgPause.setAttribute("class", "track-thumb-icon track-thumb-icon--pause");
  svgPause.setAttribute("viewBox", "0 0 24 24");
  svgPause.setAttribute("width", "18");
  svgPause.setAttribute("height", "18");
  svgPause.setAttribute("aria-hidden", "true");
  svgPause.setAttribute("focusable", "false");
  const pathPause = document.createElementNS(SVG_NS_MINIATURA, "path");
  pathPause.setAttribute("fill", "currentColor");
  pathPause.setAttribute("d", "M6.5 5h3.5v14H6.5V5zm7.5 0h3.5v14H14V5z");
  svgPause.append(pathPause);

  const svgSpinner = document.createElementNS(SVG_NS_MINIATURA, "svg");
  svgSpinner.setAttribute("class", "track-thumb-icon track-thumb-icon--spinner");
  svgSpinner.setAttribute("viewBox", "0 0 24 24");
  svgSpinner.setAttribute("width", "20");
  svgSpinner.setAttribute("height", "20");
  svgSpinner.setAttribute("aria-hidden", "true");
  svgSpinner.setAttribute("focusable", "false");
  const trilhaSpinner = document.createElementNS(SVG_NS_MINIATURA, "circle");
  trilhaSpinner.setAttribute("cx", "12");
  trilhaSpinner.setAttribute("cy", "12");
  trilhaSpinner.setAttribute("r", "8.5");
  trilhaSpinner.setAttribute("fill", "none");
  trilhaSpinner.setAttribute("stroke", "currentColor");
  trilhaSpinner.setAttribute("stroke-opacity", "0.28");
  trilhaSpinner.setAttribute("stroke-width", "2.5");
  const arcoSpinner = document.createElementNS(SVG_NS_MINIATURA, "path");
  arcoSpinner.setAttribute("fill", "none");
  arcoSpinner.setAttribute("stroke", "currentColor");
  arcoSpinner.setAttribute("stroke-width", "2.5");
  arcoSpinner.setAttribute("stroke-linecap", "round");
  arcoSpinner.setAttribute("d", "M12 3.5a8.5 8.5 0 0 1 8.5 8.5");
  svgSpinner.append(trilhaSpinner, arcoSpinner);

  const eqWrap = document.createElement("span");
  eqWrap.className = "track-thumb-eq";
  eqWrap.setAttribute("aria-hidden", "true");
  for (let i = 1; i <= 4; i += 1) {
    const barra = document.createElement("i");
    barra.className = `track-thumb-eq-bar track-thumb-eq-bar--${i}`;
    eqWrap.append(barra);
  }

  overlay.append(svgPlay, svgPause, svgSpinner, eqWrap);
  return overlay;
}

function montarMiniaturaDeFaixa(image, item, row, { aoTocar, habilitado = true } = {}) {
  const wrap = document.createElement("span");
  wrap.className = "track-thumb-wrap";
  wrap.append(image, criarOverlayMiniaturaDeFaixa());
  if (habilitado) {
    wrap.addEventListener("click", (evento) => {
      evento.stopPropagation();
      selecionarLinhaDeFaixa(row, item?.id);
      acionarToqueOuPausaDaLinha(item, aoTocar);
    });
  }
  return wrap;
}

function vincularSelecaoETecladoNaLinha(row, item, { aoTocar, habilitado = true } = {}) {
  if (!row.hasAttribute("tabindex")) row.tabIndex = 0;
  row.setAttribute("aria-selected", row.classList.contains("is-selected") ? "true" : "false");
  row.addEventListener("click", () => {
    selecionarLinhaDeFaixa(row, item?.id);
  });
  row.addEventListener("focusin", (evento) => {
    if (evento.target === row) {
      selecionarLinhaDeFaixa(row, item?.id);
    }
  });
  row.addEventListener("keydown", (evento) => {
    if (evento.target !== row) return;
    if ((evento.key === "Enter" || evento.key === " ") && habilitado) {
      evento.preventDefault();
      evento.stopPropagation();
      selecionarLinhaDeFaixa(row, item?.id);
      acionarToqueOuPausaDaLinha(item, aoTocar);
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      const pai = row.parentElement;
      if (!pai) return;
      const irmaos = [...pai.querySelectorAll(":scope > .track-row, :scope > .library-row")];
      const idx = irmaos.indexOf(row);
      const prox = irmaos[idx + (evento.key === "ArrowDown" ? 1 : -1)];
      if (prox) {
        evento.preventDefault();
        prox.focus();
        selecionarLinhaDeFaixa(prox, prox.dataset?.itemId);
      }
    }
  });
}

function obterEstadoAtualDaFaixa(itemId) {
  if (!itemId) return "inativa";
  const idPendente = pendingTrack?.id ?? "";
  if (idPendente && itemId === idPendente) return "carregando";
  const idAtual = currentTrack?.id || audio?.dataset?.faixaId || "";
  if (idAtual && itemId === idAtual) {
    if (audioAguardandoStream) return "carregando";
    return activePaused() ? "pausada" : "tocando";
  }
  return "inativa";
}

function pausarAnimacoesMiniaturaDaLinha(row) {
  const reg = animacoesMiniaturaPorLinha.get(row);
  if (!reg) return;
  try { reg.spinner?.pause?.(); } catch { /* segue */ }
  for (const anim of reg.eq ?? []) {
    try { anim?.pause?.(); } catch { /* segue */ }
  }
  linhasComAnimacaoAtiva.delete(row);
}

function sincronizarWaapiMiniaturaDaLinha(row, estado) {
  const reduzido = typeof movimentoReduzido === "function" && movimentoReduzido();
  const podeAnimar = !reduzido && !document.hidden;
  const animarSpinner = podeAnimar && estado === "carregando";
  const animarEq = podeAnimar && estado === "tocando";

  if (!animarSpinner && !animarEq) {
    pausarAnimacoesMiniaturaDaLinha(row);
    return;
  }

  let reg = animacoesMiniaturaPorLinha.get(row);
  if (!reg) {
    reg = { spinner: null, eq: null };
    animacoesMiniaturaPorLinha.set(row, reg);
  }

  if (animarSpinner) {
    if (!reg.spinner) {
      const spinnerEl = row.querySelector?.(".track-thumb-icon--spinner");
      if (spinnerEl && typeof spinnerEl.animate === "function") {
        try {
          reg.spinner = spinnerEl.animate(
            [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
            { duration: 850, iterations: Infinity, easing: "linear" }
          );
        } catch { reg.spinner = null; }
      }
    }
    try { reg.spinner?.play?.(); } catch { /* segue */ }
    for (const anim of reg.eq ?? []) {
      try { anim?.pause?.(); } catch { /* segue */ }
    }
    linhasComAnimacaoAtiva.add(row);
    return;
  }

  try { reg.spinner?.pause?.(); } catch { /* segue */ }
  if (!reg.eq) {
    const barras = [...(row.querySelectorAll?.(".track-thumb-eq-bar") ?? [])];
    if (barras.length > 0) {
      reg.eq = barras.map((barra, idx) => {
        if (typeof barra?.animate !== "function") return null;
        try {
          return barra.animate(
            [
              { transform: "scaleY(0.22)" },
              { transform: "scaleY(0.94)" },
              { transform: "scaleY(0.38)" },
              { transform: "scaleY(1)" },
              { transform: "scaleY(0.22)" },
            ],
            {
              duration: DURACOES_EQ_MINIATURA_MS[idx % DURACOES_EQ_MINIATURA_MS.length],
              delay: ATRASOS_EQ_MINIATURA_MS[idx % ATRASOS_EQ_MINIATURA_MS.length],
              iterations: Infinity,
              easing: "ease-in-out",
            }
          );
        } catch { return null; }
      }).filter(Boolean);
    }
  }
  for (const anim of reg.eq ?? []) {
    try { anim?.play?.(); } catch { /* segue */ }
  }
  linhasComAnimacaoAtiva.add(row);
}

function aplicarEstadoVisualNaLinha(row) {
  if (!row) return;
  const itemId = row.dataset?.itemId ?? "";
  const estado = obterEstadoAtualDaFaixa(itemId);
  const ehCarregando = estado === "carregando";
  const ehTocando = estado === "tocando";
  const ehPausada = estado === "pausada";
  row.classList.toggle("is-loading", ehCarregando);
  row.classList.toggle("is-playing", ehTocando);
  row.classList.toggle("is-paused", ehPausada);
  if (estado === "inativa") {
    delete row.dataset.estadoFaixa;
  } else {
    row.dataset.estadoFaixa = estado;
  }
  if ((!linhaFaixaSelecionada || !linhaFaixaSelecionada.isConnected) && idFaixaSelecionada && itemId === idFaixaSelecionada) {
    linhaFaixaSelecionada = row;
    row.classList.add("is-selected");
    row.setAttribute("aria-selected", "true");
  }
  sincronizarWaapiMiniaturaDaLinha(row, estado);
}

function makeTrackRow(item, index, listaContexto = null) {
  const row = document.createElement("article");
  row.className = "track-row";
  // `data-item-id` aqui também, e não só em makeCard.
  //
  // Faltava: as faixas eram o ÚNICO tipo sem identificador no DOM. Sem isso
  // não se consegue mirar uma faixa específica —” nem para testar, nem para
  // depurar. Descobri ao tentar provar no navegador que o Bandcamp tocava e
  // não achar nenhum card de faixa, embora a seção dissesse "91".
  row.dataset.itemId = item.id;
  registarItens([item]);   // *para o long-press saber o item*
  const obterFilaAlvo = () => Array.isArray(listaContexto) ? listaContexto : visiblePlayableTracks;
  const aoTocarLinha = () => tocarFaixaDeLista(item, obterFilaAlvo());
  const number = document.createElement("button");
  number.className = "track-index";
  number.type = "button";
  number.setAttribute("aria-label", `Ouvir ${item.name}`);
  number.dataset.index = String(index + 1);
  number.textContent = String(index + 1);
  number.disabled = !item.streamUrl;
  number.addEventListener("click", () => {
    selecionarLinhaDeFaixa(row, item.id);
    acionarToqueOuPausaDaLinha(item, aoTocarLinha);
  });
  const image = document.createElement("img");
  aplicarCapa(image, item.artworkUrl, item);
  image.alt = "";
  const thumbWrap = montarMiniaturaDeFaixa(image, item, row, {
    aoTocar: aoTocarLinha,
    habilitado: Boolean(item.streamUrl),
  });
  const copy = document.createElement("div");
  copy.className = "track-copy";
  const title = document.createElement("strong");
  title.textContent = item.name;
  const artist = document.createElement("span");
  artist.textContent = item.creator;
  if (item.creator) {
    artist.className = "artista-clicavel";
    artist.title = `Ver artista ${item.creator}`;
    artist.addEventListener("click", (ev) => {
      if (ehViewportCelular()) return;
      ev.stopPropagation();
      abrirArtistaDaFaixa(item);
    });
  }
  copy.append(title, artist);
  const source = document.createElement("span");
  source.className = "track-source";
  source.textContent = sourceBadge(item);
  if (isPreviewOnly(item)) {
    // Sem este aviso o usuário ouve 30s, o áudio para e ele conclui que o
    // app quebrou. O dado vem de /api/providers (audioScope/previewSeconds).
    source.classList.add("track-source--preview");
    source.title = `Amostra de ${previewSecondsFor(item)}s — esta fonte não libera a faixa completa`;
  }
  const duration = document.createElement("span");
  duration.className = "track-duration";
  duration.textContent = item.isLive ? "AO VIVO" : formatTime(item.durationSeconds);
  const actions = document.createElement("div");
  actions.className = "track-actions";
  if (item.streamUrl) {
    const more = document.createElement("button");
    more.className = "track-more";
    more.type = "button";

    more.replaceChildren(iconeDeTresPontos());
    // **E o `title` responde ao RATO** - *o `aria-label` so ao leitor de ecra.*
    more.title = `Mais opções para ${item.name}`;
    more.setAttribute("aria-label", `Mais opções para ${item.name}`);
    more.addEventListener("click", (event) => openTrackMenu(event, item));
    actions.append(createFavoriteButton(item, "track-like"), createQueueButton(item), more);
  } else if (item.source === "musicbrainz") {
    const connect = document.createElement("button");
    connect.className = "secondary-button";
    connect.type = "button";
    connect.textContent = "Conectar YouTube";
    connect.addEventListener("click", () => sourceSettings.click());
    actions.append(connect);
  }
  row.append(number, thumbWrap, copy, source, duration, actions);
  vincularSelecaoETecladoNaLinha(row, item, {
    aoTocar: aoTocarLinha,
    habilitado: Boolean(item.streamUrl),
  });
  if (item.streamUrl) {
    // =====================================================================
    // ***O CARD INTEIRO TOCA -- NAO SO O CANTINHO DO NUMERO.***
    // =====================================================================
    // *MEDIDO no S8+ a 2026-11-13, na lista de resultados:*
    //
    //     "so toca a musica se clicar no cantinho onde marquei como verde no
    //      numero ali, mas o certo seria tocar independente do lugar no card"
    //
    // *O unico ouvinte era `dblclick` (L4397) -- e **num telemovel nao ha
    // duplo clique**: o browser espera 300 ms e desiste. O unico caminho real
    // era o `<button class="track-index">`, um alvo de 28x28 px no canto.*
    //
    // *`ui-ux-pro-max` §2 `touch-target-size`: 44x44 minimo -- e §5
    // `card-clickability`: **o cartao inteiro e o alvo.*
    //
    // *Cura: `click` no `row`, com guarda para nao disparar quando o toque
    // caiu num botao (os tres pontos, o coracao, a fila).*
    // =====================================================================
    row.classList.add("track-row--clicavel");
    row.addEventListener("click", (evento) => {
      // *Se o toque foi num controlo, ele trata de si.*
      if (evento.target.closest("button, a, input, select, textarea")) return;
      aoTocarLinha();
    });
    // *O duplo clique continua -- no desktop nao faz mal.*
    row.addEventListener("dblclick", () => aoTocarLinha());
    row.addEventListener("contextmenu", (event) => openTrackMenu(event, item));
  }
  vincularPreAquecimentoDeHover(row, item);
  aplicarEstadoVisualNaLinha(row);
  return row;
}

function makeHeading(title, count, action) {
  const heading = document.createElement("div");
  heading.className = "section-heading";
  const h2 = document.createElement("h2");
  h2.textContent = title;
  heading.append(h2);
  if (action) heading.append(action);
  else if (Number.isFinite(count)) {
    const total = document.createElement("span");
    total.className = "result-count";
    total.textContent = `${count} ${count === 1 ? "resultado" : "resultados"}`;
    heading.append(total);
  }
  return heading;
}

function parseRoute() {
  const rawHash = location.hash.replace(/^#\/?/, "");
  const qIdx = rawHash.indexOf("?");
  const hashPath = qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash;
  const hashQuery = qIdx >= 0 ? rawHash.slice(qIdx + 1) : "";
  const parts = hashPath.split("/").filter(Boolean);
  if (parts[0] === "library") return { view: "library", query: "", category: "all", sources: [] };
  if (parts[0] === "playlist" && parts[1]) {
    // O id vem da URL, entao pode ser qualquer coisa — inclusive a das
    // curtidas. `renderPlaylist` resolve o id contra a biblioteca real e
    // volta para a biblioteca se nao achar; nao ha lista "virtual" aqui.
    return { view: "playlist", id: decodeURIComponent(parts.slice(1).join("/")), query: "", category: "all", sources: [] };
  }
  if (parts[0] === "history") return { view: "history", query: "", category: "all", sources: [] };
  if (parts[0] === "collection" && ["artists", "albums", "playlists"].includes(parts[1]) && parts[2]) {
    return { view: "collection", type: parts[1], id: decodeURIComponent(parts.slice(2).join("/")), query: "", category: "all", sources: [] };
  }
  if (parts[0] === "search") {
    const hashParams = new URLSearchParams(hashQuery);
    const sources = normalizarFontesBusca(hashParams.get("sources"));
    return {
      view: "search",
      query: decodeURIComponent(parts[1] ?? ""),
      category: CATEGORY_LABELS[parts[2]] ? parts[2] : "all",
      sources
    };
  }
  return { view: "home", query: "", category: "all", sources: [] };
}

function navigateSearch(query, category = "all", explicitSources = null) {
  const parsedShortcut = extrairAtalhoPlataformaDaBusca(query);
  const cleanQuery = parsedShortcut.query.trim();
  const sources = parsedShortcut.hadShortcut
    ? parsedShortcut.sources
    : normalizarFontesBusca(explicitSources !== null ? explicitSources : (activeState.sources ?? []));
  const sourcesCsv = serializarFontesBusca(sources);
  const qs = sourcesCsv ? `?sources=${encodeURIComponent(sourcesCsv)}` : "";
  const hash = cleanQuery
    ? `#/search/${encodeURIComponent(cleanQuery)}${category !== "all" ? `/${category}` : ""}${qs}`
    : `#/search${qs}`;
  if (location.hash === hash) runRoute();
  else location.hash = hash;
}

/** Falso ate a primeira troca de tela: a primeira nao anima. */
let jaTrocouDeTela = false;

function showView(view) {
  // =======================================================================
  // A ENTRADA DA TELA - e por que so a ENTRADA
  // =======================================================================
  // MEDIDO antes desta funcao mudar: a troca de menu era um CORTE SECO.
  //
  //     home -> busca        antes: ['home-view']  durante: ['search-view']  animando=0
  //     busca -> biblioteca  antes: ['search-view'] durante: ['library-view'] animando=0
  //
  // **A tela velha sumia, a nova aparecia, e nada transicionava.**
  //
  // -----------------------------------------------------------------------
  // E POR QUE NAO HA ANIMACAO DE SAIDA
  // -----------------------------------------------------------------------
  // O `hidden` tira o elemento do fluxo NO MESMO QUADRO. *Um elemento que sai
  // assim nao tem tempo de animar* - para animar a saida seria preciso mantê-lo
  // visivel durante uma transicao, e isso significa um estado intermediario com
  // DUAS telas montadas.
  //
  // **Duas telas ao mesmo tempo sao dois `id` iguais no documento**, e o app
  // inteiro busca por `id`. *A animacao de saida custaria mais do que vale.*
  //
  // -----------------------------------------------------------------------
  // E A MEDICAO QUE EU FIZ ANTES DE ESCREVER A GUARDA
  // -----------------------------------------------------------------------
  // Eu ia prevenir o caso "o `showView` e chamado duas vezes na MESMA view"
  // (o que faria a tela piscar). Medi antes de escrever a guarda:
  //
  //     trocar de menu .......... [esconde uma, mostra outra]
  //     abrir um dialogo ........ []   <- ZERO trocas
  //
  // **A funcao so e chamada quando a view MUDA de verdade.** Entao a guarda
  // nao e necessaria - e uma guarda sem caso e codigo que ninguem testa.
  //
  // -----------------------------------------------------------------------
  // E A PRIMEIRA TELA NAO ANIMA
  // -----------------------------------------------------------------------
  // *O app abrir "piscando" seria pior que o corte seco.* A primeira chamada
  // marca a tela, e a partir da segunda a entrada transiciona.
  const primeira = !jaTrocouDeTela;
  jaTrocouDeTela = true;
  Object.entries(views).forEach(([name, element]) => {
    const entra = name === view;
    element.hidden = !entra;
    // A classe e reaplicada a cada troca: sem o `remove`, uma animacao que ja
    // rodou nao roda de novo.
    element.classList.remove("view-entrando");
    if (entra && !primeira) {
      // O `void` forca o navegador a calcular o layout entre remover e
      // adicionar a classe. *Sem ele, as duas mudancas caem no mesmo quadro e
      // a animacao nao reinicia.*
      void element.offsetWidth;
      element.classList.add("view-entrando");
    }
  });
  document.querySelectorAll("[data-route-link]").forEach((link) => {
    if (link.dataset.routeLink === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function renderRecent() {
  const items = readRecent();
  recentSection.hidden = items.length === 0 || Boolean(activeState.query);
  recentList.replaceChildren(...items.map((query) => {
    const wrap = document.createElement("span");
    wrap.className = "recent-chip-item";
    const button = document.createElement("button");
    button.className = "recent-chip";
    button.type = "button";
    button.textContent = query;
    button.addEventListener("click", () => navigateSearch(query, "all"));

    const remove = document.createElement("button");
    remove.className = "recent-chip-remove";
    remove.type = "button";
    remove.setAttribute("aria-label", `Remover busca recente ${query}`);
    remove.title = `Remover "${query}"`;
    remove.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
    remove.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const atual = readRecent().filter((q) => q !== query);
      writeRecent(atual);
    });
    wrap.append(button, remove);
    return wrap;
  }));
}

function renderCatalogLinks(query) {
  catalogLinks.hidden = !query;
  if (!query) return;
  const encoded = encodeURIComponent(query);
  catalogLinks.querySelector('[data-provider="spotify"]').href = `https://open.spotify.com/search/${encoded}`;
  catalogLinks.querySelector('[data-provider="youtube"]').href = `https://music.youtube.com/search?q=${encoded}`;
  catalogLinks.querySelector('[data-provider="soundcloud"]').href = `https://soundcloud.com/search/sounds?q=${encoded}`;
}

function renderPlatformNav(selectedSources = [], providers = null) {
  if (!platformNav) return;
  const atuais = normalizarFontesBusca(selectedSources);
  const contagens = new Map();
  if (Array.isArray(providers)) {
    for (const p of providers) {
      if (p?.id && Number.isFinite(Number(p.count))) {
        contagens.set(p.id, (contagens.get(p.id) || 0) + Number(p.count));
      }
    }
  }
  const chips = PLATFORM_FILTERS.map((entry) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "platform-chip";
    btn.dataset.platform = entry.id;
    const ativo = entry.id === "all" ? atuais.length === 0 : atuais.includes(entry.id);
    btn.setAttribute("aria-pressed", String(ativo));
    btn.title = entry.shortcut
      ? `Filtrar por ${entry.label} (atalho ${entry.shortcut} · Ctrl+clique para combinar)`
      : "Buscar em todas as plataformas";
    const lbl = document.createElement("span");
    lbl.textContent = entry.label;
    btn.append(lbl);
    if (entry.shortcut && atuais.length === 0 && !providers) {
      const sc = document.createElement("span");
      sc.className = "platform-chip-shortcut";
      sc.textContent = entry.shortcut;
      btn.append(sc);
    }
    const qtd = contagens.get(entry.id);
    if (qtd > 0) {
      const badge = document.createElement("span");
      badge.className = "platform-chip-count";
      badge.textContent = String(qtd);
      btn.append(badge);
    }
    btn.addEventListener("click", (ev) => {
      const multi = Boolean(ev.ctrlKey || ev.metaKey || ev.shiftKey || multiPlataformaAtivo);
      const proximas = alternarFonteNaBarra(activeState.sources ?? [], entry.id, { multi });
      activeState = { ...activeState, sources: proximas };
      const qAtual = (input?.value || activeState.query || "").trim();
      navigateSearch(qAtual, activeState.category || "all", proximas);
    });
    return btn;
  });

  const btnCombinar = document.createElement("button");
  btnCombinar.type = "button";
  btnCombinar.className = "platform-chip platform-chip--combine";
  btnCombinar.setAttribute("aria-pressed", String(multiPlataformaAtivo));
  btnCombinar.title = "Combinar múltiplas plataformas sem precisar segurar Ctrl";
  btnCombinar.textContent = multiPlataformaAtivo ? "Combinando fontes" : "+ Combinar";
  btnCombinar.addEventListener("click", () => {
    multiPlataformaAtivo = !multiPlataformaAtivo;
    renderPlatformNav(activeState.sources ?? [], providers);
  });
  chips.push(btnCombinar);
  platformNav.replaceChildren(...chips);
}

function renderCategories(query, selected, sections) {
  categoryNav.hidden = !query;
  const available = CATEGORY_ORDER.filter((category) => sections[category]?.total > 0);
  categoryNav.replaceChildren(...["all", ...available].map((category) => {
    const button = document.createElement("button");
    button.className = "category-chip";
    button.type = "button";
    button.textContent = CATEGORY_LABELS[category];
    if (category === selected) button.setAttribute("aria-current", "page");
    button.addEventListener("click", () => navigateSearch(query, category));
    return button;
  }));
}

function renderFrequency(sections) {
  const entries = CATEGORY_ORDER.map((type) => [type, sections[type]?.total ?? 0]).filter(([, count]) => count > 0);
  frequencyRail.hidden = entries.length === 0;
  const max = Math.max(1, ...entries.map(([, count]) => count));
  frequencyRail.replaceChildren(...entries.map(([type, count]) => {
    const row = document.createElement("div");
    row.className = "frequency-bar";
    row.title = `${CATEGORY_LABELS[type]}: ${count}`;
    const bar = document.createElement("span");
    bar.style.height = `${Math.max(5, Math.round((count / max) * 42))}px`;
    const label = document.createElement("small");
    label.textContent = CATEGORY_LABELS[type].slice(0, 3);
    row.append(bar, label);
    return row;
  }));
}

function renderEmpty(query, category) {
  const box = document.createElement("div");
  box.className = "empty-state";
  const title = document.createElement("h2");
  title.textContent = category === "all"
    ? `Nada encontrado para “${query}”`
    : `Nada em ${CATEGORY_LABELS[category].toLocaleLowerCase("pt-BR")} para “${query}”`;
  const hint = document.createElement("p");
  hint.textContent = "Tente o nome do artista, uma parte do título ou uma grafia parecida.";
  box.append(title, hint);
  resultsContent.replaceChildren(box);
  frequencyRail.hidden = true;
  visiblePlayableTracks = [];
}

function renderAllResults(result) {
  // A ordem que o servidor manda é por relevância, e é boa —” mas ele não sabe
  // quais fontes entregam a faixa inteira. Como o seek falha no YouTube Music
  // (teto do googlevideo) e funciona no SoundCloud e no Audius, reordenamos
  // para que a lista abra pelas fontes que não travam no meio.
  const ordenados = ordenarPorQualidadeDaFonte(result.allItems);
  visiblePlayableTracks = ordenados.filter((item) => item.streamUrl);
  const fragment = document.createDocumentFragment();
  const heroSection = document.createElement("section");
  heroSection.className = "hero-result";
  heroSection.append(artworkFor(result.topResult, "hero-art"));

  const heroCopy = document.createElement("div");
  heroCopy.className = "hero-copy-result";
  const badge = document.createElement("strong");
  badge.className = "source-badge";
  badge.textContent = result.topResult.discoveryMethod === 'lyrics-confirmed'
    ? "Encontrada pela letra"
    : result.topResult.discoveryMethod === 'lyrics-suggestion'
    ? "Sugestão pelo trecho"
    : result.topResult.isLive
    ? "Rádio ao vivo"
    : result.topResult.source === "internet-archive"
      ? "Música Creative Commons"
      : result.topResult.source === "audius"
        ? "Melhor faixa pública"
        : "Melhor correspondência";
  const title = document.createElement("h3");
  title.textContent = result.topResult.name;
  const meta = document.createElement("span");
  meta.textContent = `${result.topResult.creator} · ${CATEGORY_LABELS[result.topResult.type]}`;
  const actions = document.createElement("div");
  actions.className = "hero-actions";
  if (result.topResult.streamUrl) {
    vincularPreAquecimentoDeHover(heroSection, result.topResult);
    actions.append(
      createPlayButton(result.topResult, "Ouvir agora"),
      createQueueButton(result.topResult),
      createFavoriteButton(result.topResult, "secondary-button")
    );
  } else if (result.topResult.remoteId && ["artists", "albums", "playlists"].includes(result.topResult.type)) {
    const abrirHero = document.createElement("button");
    abrirHero.className = "play-button";
    abrirHero.type = "button";
    comIcone(abrirHero, "abrir", "Abrir");
    abrirHero.addEventListener("click", () => navigateCollection(result.topResult));
    actions.append(abrirHero);
  }
  if (result.topResult.externalUrl) actions.append(createExternalLink(result.topResult));
  heroCopy.append(badge, title, meta, actions);
  heroSection.append(heroCopy);
  fragment.append(heroSection);

  // A ordem muda quando a consulta e um artista: "bk" abre com Artistas, nao
  // com Musicas. O sinal vem do servidor —” ver `ordemDasSecoes` em search.js.
  for (const type of ordemDasSecoes(result.artistMatch)) {
    const sectionData = result.sections[type];
    if (!sectionData?.items.length) continue;
    const section = document.createElement("section");
    section.className = "result-section";
    const seeAll = document.createElement("button");
    seeAll.className = "text-button";
    seeAll.type = "button";
    seeAll.textContent = `Ver tudo (${sectionData.total})`;
    seeAll.addEventListener("click", () => navigateSearch(result.query, type));
    section.append(makeHeading(CATEGORY_LABELS[type], null, seeAll));
    const list = document.createElement("div");
    list.className = type === "tracks" ? "track-list" : "result-grid";
    list.append(...sectionData.items.map((item, index) => type === "tracks" ? makeTrackRow(item, index) : makeCard(item)));
    section.append(list);
    fragment.append(section);
  }
  resultsContent.replaceChildren(fragment);
  updateFavoriteUI();
  atualizarSpotlightTocando();
}

function renderCategoryResults(result, append = false) {
  if (!append) accumulatedItems = [];
  const known = new Set(accumulatedItems.map((item) => item.id));
  accumulatedItems = [...accumulatedItems, ...result.items.filter((item) => !known.has(item.id))];
  // Mesmo motivo do renderAllResults: abrir a categoria de faixas pelas fontes
  // que entregam a música inteira evita que o usuário caia logo na que trava.
  accumulatedItems = ordenarPorQualidadeDaFonte(accumulatedItems);
  visiblePlayableTracks = accumulatedItems.filter((item) => item.streamUrl);
  const section = document.createElement("section");
  section.className = "result-section";
  section.append(makeHeading(CATEGORY_LABELS[result.category], result.total));
  const list = document.createElement("div");
  list.className = result.category === "tracks" ? "track-list" : "result-grid";
  list.append(...accumulatedItems.map((item, index) => result.category === "tracks" ? makeTrackRow(item, index) : makeCard(item)));
  section.append(list);
  if (result.nextOffset !== null) {
    const more = document.createElement("button");
    more.className = "load-more";
    more.type = "button";
    more.textContent = "Carregar mais";
    more.addEventListener("click", () => loadCategoryPage(result.nextOffset));
    section.append(more);
  }
  resultsContent.replaceChildren(section);
  updateFavoriteUI();
  atualizarSpotlightTocando();
}

function renderLoading() {
  resultsRegion.setAttribute("aria-busy", "true");
  const grid = document.createElement("div");
  grid.className = "result-grid";
  for (let index = 0; index < 4; index += 1) {
    const item = document.createElement("div");
    item.className = "skeleton";
    grid.append(item);
  }
  resultsContent.replaceChildren(grid);
}

function buscarItensDaBibliotecaDoUsuario(query, category = "all", { limit = 6 } = {}) {
  const consulta = String(query ?? "").trim();
  if (consulta.length < 2 || /^letra\s*:/i.test(consulta) || interpretarLinkDiretoNaBusca(consulta)) return [];
  const candidatos = [];
  const vistos = new Set();

  if (category === "all" || category === "playlists") {
    for (const pl of readPlaylists()) {
      if (!pl?.id || !pl?.nome) continue;
      const item = {
        id: `user-playlist:${pl.id}`,
        localPlaylistId: pl.id,
        type: "playlists",
        name: pl.nome,
        creator: pl.descricao ? `Sua playlist · ${pl.descricao}` : `Sua playlist · ${(pl.faixas ?? []).length} faixas`,
        artworkUrl: capaDaPlaylist(pl),
        tags: ["playlist", "sua biblioteca", pl.descricao ?? ""].filter(Boolean),
        source: "biblioteca-usuario",
        sourceLabel: "Sua playlist"
      };
      const pts = scoreItem(consulta, item);
      if (pts >= 90) candidatos.push({ item, pts: pts + 15 });
    }
  }

  if (category === "all" || category === "tracks") {
    const fontesFaixas = [
      ...(Array.isArray(localLibraryTracksCache) ? localLibraryTracksCache : []),
      ...(Array.isArray(downloadedTracks) ? downloadedTracks : []),
      ...(typeof readFavorites === "function" ? readFavorites() : []),
      ...readPlaylists().flatMap((pl) => Array.isArray(pl?.faixas) ? pl.faixas : [])
    ];
    for (const faixa of fontesFaixas) {
      if (!faixa?.name || !faixa?.streamUrl) continue;
      const chave = `${normalizeText(faixa.name)}|${normalizeText(faixa.creator)}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      const ehLocalPc = String(faixa.source || "") === "local-pc" || String(faixa.streamUrl || "").startsWith("/api/local-library/");
      const item = {
        ...faixa,
        type: "tracks",
        source: ehLocalPc ? "local-pc" : (faixa.source || "biblioteca-usuario"),
        sourceLabel: ehLocalPc
          ? "Local · Pasta do PC"
          : (faixa.sourceLabel && !String(faixa.sourceLabel).includes("Na biblioteca")
            ? `${faixa.sourceLabel} · Na biblioteca`
            : (faixa.sourceLabel || "Na sua biblioteca"))
      };
      const pts = scoreItem(consulta, item);
      if (pts >= 80) candidatos.push({ item, pts: ehLocalPc ? pts + 10 : pts });
    }
  }

  candidatos.sort((a, b) => b.pts - a.pts);
  return candidatos.slice(0, limit).map((c) => c.item);
}

async function getCombinedResult(query, category, offset, signal, sources = activeState.sources ?? []) {
  const fontes = normalizarFontesBusca(sources);
  const somenteLocal = fontes.length === 1 && fontes[0] === "local";
  const incluirLocal = fontes.length === 0 || fontes.includes("local");
  const local = await localService.search(query, {
    category, offset: category === "tracks" ? 0 : offset, limit: PAGE_SIZE
  }, signal);
  const userItems = (offset === 0 && incluirLocal)
    ? buscarItensDaBibliotecaDoUsuario(query, category, { limit: somenteLocal ? 50 : 6 })
    : [];
  if (somenteLocal) {
    const mergedLocal = mergeSearchResults(local, null, { category, offset, limit: 50, userItems });
    sourceStatus.textContent = mergedLocal.allItems.length
      ? `${mergedLocal.allItems.length} resultados na sua biblioteca local e pastas do PC (0 ms).`
      : `Nenhum arquivo local encontrado para "${query}".`;
    return { ...mergedLocal, remoteProviders: [{ id: "local", label: "Local", ok: true, count: mergedLocal.allItems.length }] };
  }
  const remoteCategories = new Set(["all", "tracks", "artists", "albums", "playlists", "stations", "videos"]);
  if (!remoteCategories.has(category)) {
    return userItems.length ? mergeSearchResults(local, null, { category, offset, limit: PAGE_SIZE, userItems }) : local;
  }
  try {
    const fontesRemotas = fontes.filter((f) => f !== "local");
    const usarExpandida = buscaExpandidaLigada() || category === "videos" || fontesRemotas.includes("youtube-video");
    const remote = await remoteService.search(query, {
      offset, limit: PAGE_SIZE, category, expandida: usarExpandida, sources: fontesRemotas
    }, signal);
    const available = (remote.providers ?? []).filter((provider) => provider.ok).map((provider) => provider.label);
    const unavailable = (remote.providers ?? []).filter((provider) => !provider.ok);
    const filtroTag = fontesRemotas.length
      ? `Filtro: ${fontesRemotas.map(rotuloPlataformaBusca).join(" + ")} · `
      : "";
    const erroUnico = unavailable.length === 1 && !available.length && unavailable[0]?.error
      ? unavailable[0].error
      : "";
    sourceStatus.textContent = erroUnico
      ? erroUnico
      : remote.discoveryScope === 'suggestions'
      ? "Sugestões pelo trecho no YouTube Music. Confira a música; a letra ainda não foi confirmada."
      : ['session', 'global'].includes(remote.discoveryScope)
      ? `Músicas encontradas pela letra · ${available.join(", ")}.`
      : available.length
      ? `${filtroTag}${remote.items.length} resultados em ${available.join(", ")}${unavailable.length ? ` · ${unavailable.map((p) => p.label).join(", ")} indisponível` : ""}.`
      : `${filtroTag}Catálogos públicos consultados.`;
    const merged = mergeSearchResults(local, remote, { category, offset, limit: PAGE_SIZE, userItems });
    return { ...merged, remoteProviders: remote.providers ?? [] };
  } catch (error) {
    if (error.name === "AbortError") throw error;
    if (/^letra\s*:/i.test(query)) throw error;
    sourceStatus.textContent = "Catálogo online indisponível. Exibindo correspondências locais.";
    return userItems.length ? mergeSearchResults(local, null, { category, offset, limit: PAGE_SIZE, userItems }) : local;
  }
}

async function loadCategoryPage(offset) {
  activeController?.abort();
  const meuController = new AbortController();
  activeController = meuController;
  try {
    const result = await getCombinedResult(activeState.query, activeState.category, offset, meuController.signal);
    if (meuController.signal.aborted || activeController !== meuController) return;
    renderCategoryResults(result, true);
  } catch (error) {
    if (error.name !== "AbortError" && activeController === meuController) {
      sourceStatus.textContent = "A próxima página não foi carregada.";
    }
  }
}

// ===========================================================================
// O `#2646` — *as seccoes PERSONALIZADAS da home*
// ===========================================================================
// ***O operador:*** *«como as musicas do inicio podem se misturar com os gostos
// do usuario»*.
//
// ***E o modelo vem do Spotify, *medido (`#2631`/`#2633`):*** *a home dele tem
// **`36` seccoes**, *e a personalizacao esta' nos **titulos**, *em quatro
// familias:*
//
//     **(1) GENERICA** .... «Recentes», *«Episodios sugeridos»
//     **(2) POSSESSIVA** .. «**Suas** musicas…», *«**Seus** artistas…»
//     **(3) POR ARTISTA** . «Podpah», *«BK»* *— *o titulo e' o **nome**
//     **(4) MIX/RADIO** ... «**Mix de** X», *«**Radio de** X»
//
// ***E a `#176`: *NAO ha' nada de novo para inventar* *— *o `maisOuvidas`,
// o `artistasMaisOuvidos`, o `readFavorites`, o `readPlaylists`, o
// `bibliotecaCompleta` e o `makeAlbumCard` **ja' existem** *e ja' estao
// importados. *O que faltava era **ligar**.
// ===========================================================================

// ===========================================================================
// A SAUDACAO — *escrita, *MEDIDA, *e **nao usada** (de proposito)
// ===========================================================================
// ***O que eu tinha planeado:*** *«Bom dia / Boa tarde / Boa noite» no topo da
// home *— *a imitar o Spotify.
//
// ***E o que eu **medi** (`#2631` e `#2661`), *com duas leituras:***
//
//     ** `23:xx` ** *— *li «**Boa noite**» num `<h2>`, *como 1.a seccao
//     ** `00:xx` ** *— *procurei em `h1`, `h2`, `h3`, `span` e `div`,
//                     *e **nao esta' la'**: *`saudacoes: []`,
//                     *e o 1.o `h2` do `main` era «Episodios sugeridos»
//
// > ### ***"E com **duas** observacoes **contraditorias**, *eu **nao** tenho
// > ### uma medida estavel da saudacao.*** *Ou ela aparece so' em certas
// > ### condicoes, *ou depende de algo que eu nao medi."***
//
// > ### ***"E o operador pediu para **entender** a home do Spotify — *e uma
// > ### saudacao que aparece numa leitura e nao na outra **nao esta'
// > ### entendida**. *Pô-la seria **imitar sem compreender**."***
//
// ***Logo a funcao fica*** *— *escrita, *e **nao chamada** — *porque ela
// **documenta a medicao**. *Apaga-la apagaria a prova de que isto foi testado.
// *E se um dia se perceber **quando** a saudacao aparece, *ela esta' pronta.
// ===========================================================================
function saudacaoDaHora() {
  const h = new Date().getHours();
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}

/**
 * Uma seccao da home — *a MESMA forma do «Em rotacao»*.
 *
 * Reusa `.content-section` / `.section-heading` / `.album-grid`, que ja'
 * existem no `styles.css`. Nao invento forma nova: se a forma fosse outra, a
 * home ficaria com dois desenhos diferentes na mesma pagina.
 *
 * E **nao desenha seccao vazia** — *uma seccao sem cartoes e' pior que nenhuma:
 * promete conteudo e nao entrega.
 */
function montarSecaoDaHome(titulo, subtitulo, itens) {
  if (!Array.isArray(itens) || !itens.length) return null;
  const secao = document.createElement("section");
  // ***O `#2658` — *e a seccao ENTRA com a animacao que a casa ja' usa.***
  //
  // ***MEDIDO (`#2657`), *e o teste foi o modo de falha:*** *com a animacao
  // **desligada**, *o `animation-fill-mode` computado passa a **`none`** *e o
  // `opacity` fica **`1`**. *Logo o `both` do `.view-entrando` **nao** retem
  // nada quando nao ha' animacao a correr *— *e a seccao **nao** pode ficar
  // invisivel.
  //
  // > ### ***"E isto **corrige** o que eu tinha generalizado:*** *o relatorio
  // > ### avisou-me do `both` no `marca-entra`, *e eu conclui «o `both` e'
  // > ### perigoso». *O perigo e' **condicional** *— *so' quando a animacao
  // > ### existe e **nao chega a correr** (pagina `hidden`, como no `dock-enter`)."***
  //
  // ***E uso a classe que **ja' existe*** *— *nao invento uma segunda animacao
  // *(`#176`), *e ela ja' respeita o `prefers-reduced-motion` (`styles.css` `L7564`).
  secao.className = "content-section home-section view-entrando";
  const cabeca = document.createElement("div");
  cabeca.className = "section-heading";
  const h = document.createElement("h2");
  h.textContent = titulo;
  cabeca.append(h);
  if (subtitulo) {
    const s = document.createElement("span");
    s.textContent = subtitulo;
    cabeca.append(s);
  }
  // ***CARROSSEL HORIZONTAL, E NAO GRELHA VERTICAL.***
  // =========================================================================
  // ***MEDIDO a 360x640, antes desta mudanca:***
  //
  //     altura do conteudo da home ... **3031 px**
  //     ecras para rolar ............. **4.7**       <<< cinco ecras
  //     .album-grid .................. display: grid, **1 coluna**, 446 px
  //
  // *Cada seccao empilhava os 12 cartoes na vertical: *520 + 520 + 492 + 492
  // = **2024 px so' nas quatro seccoes.**
  //
  // ***O Spotify nao faz isto.*** *Ele usa um **carrossel horizontal**: um
  // `overflow-x: auto` com cartoes de largura fixa. A seccao fica com
  // ~230 px em vez de 520, *e o scroll passa a ser para o LADO dentro da
  // seccao — *e nao para baixo na pagina toda.*
  //
  // *E' tambem o que a skill `ui-ux-pro-max` recomenda:*
  // *«`scroll-behavior` — avoid nested scroll regions that interfere with the
  // main scroll»* *e* *«content-priority — show core content first».*
  // =========================================================================
  const wrap = document.createElement("div");
  wrap.className = "carrossel-wrap";

  const carrossel = document.createElement("div");
  carrossel.className = "carrossel-horizontal";
  // *`role="list"`: *um leitor de tela anuncia «lista, 12 itens».*
  carrossel.setAttribute("role", "list");
  carrossel.append(...itens.map((item) => {
    const cartao = makeAlbumCard(item);
    cartao.setAttribute("role", "listitem");
    return cartao;
  }));

  const btnPrev = criarSetaDeCarrossel("prev", `Rolar ${titulo} para a esquerda`, "M10 3.25 5.25 8 10 12.75");
  const btnNext = criarSetaDeCarrossel("next", `Rolar ${titulo} para a direita`, "M6 3.25 10.75 8 6 12.75");

  ligarNavegacaoDoCarrossel(carrossel, btnPrev, btnNext);
  wrap.append(btnPrev, carrossel, btnNext);
  secao.append(cabeca, wrap);
  return secao;
}

function ligarNavegacaoDoCarrossel(carrossel, btnPrev, btnNext) {
  if (!carrossel) return;
  const atualizarLimites = () => {
    const maxScroll = Math.max(0, carrossel.scrollWidth - carrossel.clientWidth);
    const semRolagem = maxScroll <= 4;
    carrossel.parentElement?.classList?.toggle("sem-rolagem", semRolagem);
    const noInicio = semRolagem || carrossel.scrollLeft <= 6;
    const noFim = semRolagem || carrossel.scrollLeft >= maxScroll - 6;
    if (btnPrev) {
      btnPrev.disabled = noInicio;
      btnPrev.classList.toggle("is-limite", noInicio);
    }
    if (btnNext) {
      btnNext.disabled = noFim;
      btnNext.classList.toggle("is-limite", noFim);
    }
  };

  const rolarPor = (sinal) => {
    const passo = Math.max(240, Math.round((carrossel.clientWidth || 480) * 0.60));
    const comportamento = movimentoReduzido() ? "auto" : "smooth";
    carrossel.scrollBy?.({ left: sinal * passo, behavior: comportamento });
  };

  btnPrev?.addEventListener("click", () => rolarPor(-1));
  btnNext?.addEventListener("click", () => rolarPor(1));
  carrossel.addEventListener("scroll", atualizarLimites, { passive: true });

  let arrasteAtivo = false;
  let arrasteInicioX = 0;
  let arrasteScrollInicio = 0;
  let arrastou = false;
  carrossel.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType !== "mouse" || ev.button !== 0) return;
    if (ev.target?.closest?.("button, a, input, select")) return;
    arrasteAtivo = true;
    arrastou = false;
    arrasteInicioX = ev.clientX;
    arrasteScrollInicio = carrossel.scrollLeft;
  });
  carrossel.addEventListener("pointermove", (ev) => {
    if (!arrasteAtivo) return;
    const dx = ev.clientX - arrasteInicioX;
    if (!arrastou && Math.abs(dx) > 6) {
      arrastou = true;
      carrossel.classList.add("is-arrastando");
    }
    if (arrastou) {
      carrossel.scrollLeft = arrasteScrollInicio - dx;
    }
  });
  let ultimoArrasteCarrosselMs = 0;
  const encerrarArraste = () => {
    if (!arrasteAtivo) return;
    if (arrastou) ultimoArrasteCarrosselMs = performance.now();
    arrasteAtivo = false;
    arrastou = false;
    carrossel.classList.remove("is-arrastando");
  };
  carrossel.addEventListener("click", (ev) => {
    if (ultimoArrasteCarrosselMs > 0 && performance.now() - ultimoArrasteCarrosselMs < 140) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
  carrossel.addEventListener("pointerup", encerrarArraste);
  carrossel.addEventListener("pointercancel", encerrarArraste);
  carrossel.addEventListener("pointerleave", encerrarArraste);

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => atualizarLimites());
    ro.observe(carrossel);
  }
  requestAnimationFrame(atualizarLimites);
}

/**
 * As seccoes que dependem do UTILIZADOR.
 *
 * ***Cada uma responde a uma pergunta diferente, *e por isso sao quatro e nao
 * uma:***
 *
 *     «Suas musicas mais ouvidas» ... *o que ele **ouve** (historico)
 *     «Seus artistas mais ouvidos» . *quem ele **ouve** (historico)
 *     «Feito para voce» ............ *o que ele **guardou** (curtidas)
 *     «Nas suas playlists» ......... *o que ele **organizou** (playlists)
 *
 * *Se fossem uma so', *a home perderia a informacao de **porque'** cada faixa
 * esta' ali' — *e e' isso que o Spotify faz com os **titulos**.
 */
/**
 * O `#2651` — *«Mix de <artista>»: *a familia **(4)** do modelo do Spotify.*
 *
 * ***E' ASSINCRONA E NAO BLOQUEIA A HOME:*** *a pagina desenha primeiro o que
 * ja' tem *(*a rotacao, *as seccoes do historico*)* *e esta seccao **entra
 * depois**, *quando a busca responder. *Se a busca falhar, *nada acontece *— *a
 * home nao fica esperando por uma seccao a mais.
 *
 * ***E o titulo diz o que ela E':*** *faixas **daquele** artista. *Nao promete
 * recomendacao nenhuma *— *porque eu **nao** observei o algoritmo do Spotify
 * (`#2634`) *e nao vou inventar um.
 */
async function montarOMixDoArtista(alvo, artistas) {
  // Aceita um nome OU uma lista de nomes — 2026-10-25.
  //
  // Passou a receber lista porque o artista nº 1 pode nao existir na Deezer:
  // MEDIDO com o app real na 4173, `artist=Sonda` devolveu 404 e a seccao
  // simplesmente nao apareceu. Com lista, o proximo nome e' tentado quando o
  // anterior nao desenhou nada.
  const nomes = (Array.isArray(artistas) ? artistas : [artistas])
    .map((n) => String(n ?? "").trim())
    .filter(Boolean);
  if (!alvo || !nomes.length) return;

  for (const nomeDoArtista of nomes) {
    try {
      // ----------------------------------------------------------------
      // 2026-10-25: era `/api/music-search?q=<artista>` — busca por TEXTO.
      // ----------------------------------------------------------------
      // O titulo da seccao e «Mix de X» e o subtitulo «Mais deste artista», mas
      // a busca devolve o que a Deezer achar relevante para o texto, sem noçao
      // de «deste artista» nem de «parecido com». Medido no proprio codigo:
      // pedir `limit=12` recebeu **140** itens (`#2652`).
      //
      // A rota `/api/music-related` existia desde antes e faz exatamente o que o
      // titulo promete: `deezerArtistRadio` = top do artista + top dos 3
      // relacionados, deduplicado (`server.mjs:947-963`). Ninguem a chamava.
      // Agora a rota tambem aceita NOME (o Mix so tem o nome, nao o id).
      const resposta = await fetch(
        `/api/music-related?artist=${encodeURIComponent(nomeDoArtista)}&limit=12`,
        { headers: { accept: "application/json" } },
      );
      if (!resposta.ok) continue;
      const dados = await resposta.json();
      // ***O #2653: *e o limit=12 do PEDIDO nao e' respeitado pela resposta.***
      // *MEDIDO (#2652):* *pedi 12 *e a seccao saiu com **140** cartoes.
      // *O limit e' um pedido, *nao uma garantia *— *logo corto **aqui**, *onde
      // eu controlo o desenho. *E' a #243: *assumi a forma da resposta em vez
      // de a medir. (A rota nova respeita: devolveu 12.)
      const itens = (dados.items ?? []).filter((x) => x && x.name).slice(0, 12);
      if (!itens.length) continue;
      const secao = montarSecaoDaHome(`Mix de ${nomeDoArtista}`, "Mais deste artista", itens);
      if (secao) { alvo.append(secao); return; }
    } catch {
      // ***Silencio de proposito:*** *uma seccao a mais que nao carrega nao pode
      // estragar a home inteira. *E o operador nao precisa de saber que uma busca
      // opcional falhou. Mas o laco CONTINUA — e' o proximo nome que interessa.
    }
  }
}

function renderHomeSections() {
  const alvo = byId("home-sections");
  if (!alvo) return;

  const historico = readPlaybackHistory();
  const secoes = [];

  // ***1. Suas musicas mais ouvidas*** *— *o historico, *com o desempate por
  // ultima vez *(`stats-de-escuta.mjs` `L63`).
  // =========================================================================
  // 2026-10-25 — A SECCAO QUE MOSTRAVA A MUSICA E NAO DEIXAVA TOCA-LA
  // =========================================================================
  // Era `.map((x) => x.exemplo)`, e o `exemplo` do `stats-de-escuta.mjs` tem
  // **quatro campos**: `{ id, name, creator, artworkUrl }` (`L81`).
  //
  // ***E o `makeAlbumCard` exige `streamUrl` para desenhar o botao «Ouvir»
  // (`app.js:2729`).*** *Sem `streamUrl` nao ha' botao.*
  //
  // **MEDIDO ao vivo na 4173, cartao a cartao:**
  //
  //     Suas musicas mais ouvidas   1 cartao   0 com botao   <<< o defeito
  //     Seus artistas mais ouvidos  1 cartao   1 com botao
  //     Mix de <artista>           12 cartoes  12 com botao
  //     Em rotacao (#weekly-grid)  12 cartoes  12 com botao
  //
  // *A unica seccao sem botao era a que usava o `exemplo` cru.* **E o autor ja'
  // tinha resolvido isto para os ARTISTAS** — a seccao 2 abaixo procura a faixa
  // completa no historico. *A seccao 1 nao fazia o mesmo.*
  //
  // **A correcao NAO mexe no `stats-de-escuta.mjs`**: ele e' um modulo de
  // CONTAGEM, e alargar o que devolve por causa de um botao seria misturar as
  // responsabilidades. A ponte com o dado completo fica aqui, onde ja' existe
  // para os artistas.
  //
  // O casamento e' pelo `id` — que o `exemplo` traz e o historico tambem — e cai
  // para o primeiro registo do historico quando o id nao aparece (historico
  // truncado em 5000, ou item apagado). *Sem invencao: usa o que esta' la'.*
  const porId = new Map();
  for (const registo of historico) {
    if (registo?.id && !porId.has(registo.id)) porId.set(registo.id, registo);
  }
  const ouvidas = maisOuvidas(historico, { limite: 12 })
    .map((x) => {
      const exemplo = x.exemplo;
      if (!exemplo?.name) return null;
      const completo = porId.get(exemplo.id);
      // O `exemplo` manda no nome; o historico acrescenta o que falta
      // (`streamUrl`, `playbackType`, `durationSeconds`, …).
      return completo ? { ...completo, ...exemplo } : exemplo;
    })
    .filter((x) => x && x.name);
  secoes.push(montarSecaoDaHome("Suas músicas mais ouvidas", "Do seu histórico", ouvidas));

  // ***2. Seus artistas mais ouvidos*** *— *o `#2651`: *e o `#2650` corrigiu-me.*
  //
  // ***O que o `artistasMaisOuvidos` devolve:*** *`{ nome, chave, contagem,
  // ultimaVez }`* *— *e **nao** tem `exemplo`, *nem **capa**. *O meu codigo
  // fazia `.map((a) => a.exemplo)` *e o filtro rejeitava **tudo** *— *e a seccao
  // dava `null`. *O `null` esteve **certo** *(*seccao vazia nao se desenha*)*
  // *mas por um motivo que eu **nao tinha lido**.
  //
  // ***E a capa esta' no HISTORICO*** *— *que e' a **mesma** fonte. *Nao invento
  // imagem: *procuro, *para cada artista, *a faixa mais recente dele *— *e uso-a
  // como o **exemplo**, *com `artworkUrl`, *`creator` e o **nome do artista**.
  const artistas = artistasMaisOuvidos(historico, { limite: 8 }).map((a) => {
    // ***a faixa que representa este artista*** *— *a **primeira** do historico,
    // *que ja' vem ordenado do mais recente para o mais antigo.
    const alvo = a.chave;
    const faixa = historico.find((f) => {
      const nomes = Array.isArray(f?.artistNames) && f.artistNames.length
        ? f.artistNames : [f?.creator];
      return nomes.some((n) => String(n ?? "").trim().toLowerCase() === alvo);
    });
    if (!faixa) return null;
    return {
      ...faixa,
      id: `artista:${a.chave}`,
      type: "artists",
      name: a.nome,
      creator: `${a.contagem} ${a.contagem === 1 ? "faixa" : "faixas"}`,
    };
  }).filter(Boolean);
  secoes.push(montarSecaoDaHome("Seus artistas mais ouvidos", "Do seu histórico", artistas));

  // ***5. Mix de <artista>*** *— *a familia **(4)** do modelo do Spotify
  // (`#2631`/`#2633`): *«**Mix de** Damian Marley», *«**Rádio de** Filipe Ret».
  //
  // ***E o `#2649` mediu a fonte:*** *o `/api/music-search` aceita `q` *— *logo
  // peco **mais faixas daquele artista**. *E o titulo diz **exactamente** o que
  // a seccao e': *faixas **daquele** artista.
  //
  // > ### ***"E **nao** faco «Radio de X»: *o `radio-browser` so' tem
  // > ### `/json/stations/topclick/`, *que da' as radios **mais clicadas do
  // > ### mundo**, *sem filtro por artista — *chamar-lhe «Radio de BK» a uma
  // > ### radio que nao e' do BK seria **mentir no titulo**."***
  // ---------------------------------------------------------------------
  // 2026-10-25: o Mix tentava SO o artista nº 1 e sumia em silencio
  // ---------------------------------------------------------------------
  // Era `artistasMaisOuvidos(historico, { limite: 1 })[0]`. SEQUENCIA MEDIDA
  // contra o app real na porta 4173, com dois historicos diferentes:
  //
  //   top-1 = "Sonda"              -> /api/music-related devolveu 404
  //                                   ("Nenhuma faixa publica encontrada"),
  //                                   e o Home ficou com 2 seccoes em vez de 3
  //   top-1 = "Felipe e Rodrigo"   -> 200, 12 itens, seccao «Mix de Felipe e
  //                                   Rodrigo» desenhada com 12 cartoes
  //
  // O `catch` do `montarOMixDoArtista` e' silencioso DE PROPOSITO (uma seccao a
  // mais que nao carrega nao pode estragar a home), mas isso fazia um artista
  // que o Deezer nao conhece — nome digitado a mao, artista local, gravacao
  // caseira — apagar a seccao sem deixar rasto. Agora tenta os 3 primeiros: o
  // segundo e o terceiro so sao tentados se o anterior nao desenhou nada.
  //
  // E a escolha dos 3 NAO e' um numero redondo: `montarOMixDoArtista` tenta o
  // seguinte so quando o anterior devolveu 0 itens, entao o custo e' ZERO no
  // caso normal (o primeiro responde) e no maximo 2 pedidos extra no caso raro.
  const artistasCandidatos = artistasMaisOuvidos(historico, { limite: 3 })
    .map((a) => a?.nome)
    .filter(Boolean);
  if (artistasCandidatos.length) void montarOMixDoArtista(alvo, artistasCandidatos);

  // ***3. Feito para voce*** *— *as curtidas. *E' a familia **possessiva** que
  // o Spotify usa em «Álbuns com as músicas **que você adora**».
  const curtidas = readFavorites().filter((x) => x && x.name);
  secoes.push(montarSecaoDaHome("Feito para você", "As músicas que você curtiu", curtidas.slice(0, 12)));

  // ***4. Nas suas playlists*** *— *o que ele **organizou**. *Aqui uso o
  // `bibliotecaCompleta` *(`#2583`)* *— *e as Curtidas ja' vem la' como a
  // primeira lista, *logo **nao** duplico com o `(3)`: *tiro-as.
  const listas = bibliotecaCompleta(readPlaylists(), readFavorites()).filter((l) => !eCurtidas(l));
  const nasPlaylists = [];
  for (const lista of listas) {
    for (const f of (lista.faixas ?? []).slice(0, 4)) {
      if (f && f.name && !nasPlaylists.some((x) => x.id === f.id)) nasPlaylists.push(f);
    }
  }
  secoes.push(montarSecaoDaHome("Nas suas playlists", "O que você organizou", nasPlaylists.slice(0, 12)));

  // =========================================================================
  // ***A SECCAO «FEITO PARA TI» — o que faltava da home do Spotify.***
  // =========================================================================
  // *O Spotify chama-lhe `made_for_you_hub_title` (lido do APK:*
  // *«Feita para ti» pt-PT / «Feito para você» pt-BR).*
  //
  // ***O que ela e':*** *sugestoes que **nao** sao do historico — *sao do
  // feed publico + dos artistas do operador.* *As outras quatro seccoes
  // respondem «o que eu ja' ouvi»; *esta responde «o que eu ainda nao ouvi».*
  //
  // *A fonte e' o `homeTracks` (o feed), filtrado para tirar o que ja' esta'
  // no historico — *o operador nao quer ver na sugestao a musica que acabou
  // de tocar.*
  const idsOuvidos = new Set(
    maisOuvidas(historico, { limite: 50 }).map((x) => x.exemplo?.id).filter(Boolean),
  );
  const sugestoes = filtrarNaoBloqueados(
    homeTracks.filter((item) => item?.streamUrl && item?.name && !idsOuvidos.has(item.id)),
    bloqueiosEstado,
  ).slice(0, 12);
  if (sugestoes.length >= 3) {
    secoes.push(montarSecaoDaHome("Feito para você", "Sugestões novas", sugestoes));
  }

  // Estantes personalizadas TasteEngine (pedraotify MIT), deduplicadas via fingerprint
  if (historico.length || curtidas.length) {
    const estantesGosto = gerarEstantesDeGosto(historico, curtidas, homeTracks);
    const titulosUsados = new Set(["Suas músicas mais ouvidas", "Seus artistas mais ouvidos", "Feito para você", "Nas suas playlists"]);
    for (const estante of estantesGosto.slice(0, 2)) {
      if (!estante?.itens?.length || titulosUsados.has(estante.titulo)) continue;
      const vistosFp = new Set();
      const limpos = [];
      for (const faixa of estante.itens) {
        if (!faixa?.name || estaBloqueado(bloqueiosEstado, faixa)) continue;
        const fp = fingerprintDeFaixa(faixa);
        if (vistosFp.has(fp)) continue;
        vistosFp.add(fp);
        limpos.push(faixa);
      }
      if (limpos.length >= 2) {
        titulosUsados.add(estante.titulo);
        secoes.push(montarSecaoDaHome(estante.titulo, estante.motivo || "Personalizado para o seu gosto", limpos));
      }
    }
  }

  const prontas = secoes.filter(Boolean);
  alvo.replaceChildren(...prontas);
}

// ***A HOME DO SPOTIFY — chamada dos DOIS ramos do `renderHome`.***
//
// *O `renderHome` tem um caminho rapido (L5029) que faz `return` antes de
// chegar ao fim:* *«se o feed nao venceu, usa o que ja' tem».*
// *A primeira versao desta funcao ficou **depois** desse `return` — e por isso
// nunca montava o topo quando o feed estava em cache.*
//
// *Agora e' uma funcao, chamada nos dois sitios.*
function montarOTopoDaHome() {
  // ***`views.home`, E NAO `homeView`.***
  // *O `homeView` nunca existiu — *as vistas vivem no mapa `views` (`L315`).*
  // *Passar `undefined` nao dava erro: o `montarHomeDoSpotify` devolvia `null`
  // em silencio, e a home ficava sem o topo.*
  const alvoDaHome = views.home ?? byId("home-view");
  if (!alvoDaHome) return;

  const topoHome = montarHomeDoSpotify(alvoDaHome, {
      chips: [
        { id: "tudo", rotulo: "Tudo" },
        { id: "musicas", rotulo: "Músicas" },
      ],
      // ***O CHIP QUE FILTRA DE VERDADE.***
      // ===================================================================
      // *Antes gravava `body.dataset.chipDaHome` e **nada lia esse valor** —
      // *o chip mudava de cor e a pagina ficava igual. *Isso e' um botao
      // que mente.*
      //
      // ***O que faz agora:*** *filtra os cartoes das seccoes da home pelo
      // `type` do item.*
      //   `tudo` ....... mostra tudo
      //   `musicas` .... so' `type === "tracks"`
      //
      // *Esconde-se o CARTAO, e nao a seccao:* *uma seccao que fique sem
      // cartoes esconde-se tambem (senao fica um titulo com o vazio por
      // baixo).* *E o `hidden` respeita o leitor de tela — *nao e' so'
      // `display: none`.*
      aoTrocarChip: (chipId) => {
        document.body.dataset.chipDaHome = chipId;
        const alvo = views.home ?? byId("home-view");
        if (!alvo) return;

        const soMusicas = chipId === "musicas";
        // *Os cartoes sabem o seu tipo pelo `data-item-id` → item no mapa.*
        for (const cartao of alvo.querySelectorAll(".carrossel-horizontal > *")) {
          const id = cartao.dataset.itemId ?? "";
          const item = itensPorId.get(id);
          const tipo = item?.type ?? "";
          const mostrar = !soMusicas || tipo === "tracks" || tipo === "";
          cartao.hidden = !mostrar;
        }

        // *Uma seccao sem cartoes visiveis esconde-se inteira.*
        for (const secao of alvo.querySelectorAll(".content-section")) {
          const carrossel = secao.querySelector(".carrossel-horizontal");
          if (!carrossel) continue;
          const visiveis = [...carrossel.children].filter((c) => !c.hidden).length;
          secao.hidden = visiveis === 0;
        }
      },
      aoAbrirHistorico: () => {
        if (typeof navegar === "function") navegar("#/history");
        else location.hash = "#/history";
      },
      aplicarArte: (img, item) => aplicarCapa(img, item?.artworkUrl, item),
      atalhos: homeTracks.slice(0, 8).map((item, i) => ({
        // *O `itensPorId` tem de saber estes tambem — *e' de la' que o
        // long-press tira o item inteiro para o `openTrackMenu`.*
        ...(registarItens([item]) ?? {}),
        id: item.id ?? `atalho-${i}`,
        title: item.name ?? item.title ?? "",
        artworkUrl: item.artworkUrl ?? "",
        item,
        onClick: () => {
          tocarFaixaDeLista(item, visiblePlayableTracks);
        },
      })),
  });
  for (const btnAtalho of topoHome?.querySelectorAll?.(".home-atalho[data-item-id]") ?? []) {
    const itemAtalho = itensPorId.get(btnAtalho.dataset.itemId ?? "");
    if (itemAtalho) vincularPreAquecimentoDeHover(btnAtalho, itemAtalho);
  }
}

async function renderHome() {
  showView("home");
  input.value = "";
  sourceStatus.textContent = "Carregando música pública e rádios ao vivo…";
  // ***O `#2636`: *e aqui estava o defeito.***
  // *Antes era `if (homeLoaded) { … return; }` *— *e o `homeLoaded` nunca voltava
  // a `false`. *Agora a pergunta e' **«o feed venceu?»** *— *e enquanto nao
  // vencer, *a home usa o que ja' tem (instantaneo, *sem piscar); *quando vencer,
  // *busca de novo.
  if (!oFeedVenceu()) {
    visiblePlayableTracks = homeTracks;
    updateFavoriteUI();
    montarOTopoDaHome();
    return;
  }
  // O boot dispara renderHome duas vezes: uma pelo hash inicial e outra
  // quando /api/providers responde (para regravar o selo de amostra). Sem
  // esta guarda, as duas passariam por aqui antes de homeLoaded virar true
  // e o feed externo (816 ms) seria buscado duas vezes.
  if (homeLoading) return;
  homeLoading = true;
  weeklyGrid.replaceChildren(...Array.from({ length: 8 }, () => {
    const item = document.createElement("div");
    item.className = "skeleton";
    return item;
  }));
  try {
    // ---------------------------------------------------------------------
    // 2026-10-25: o feed da rotacao passa a pedir o ARTISTA mais ouvido
    // ---------------------------------------------------------------------
    // Sem isto, o feed era `chart/0/tracks` — o genero «Todos» do Deezer, que
    // MEDIDO devolve a mesma primeira faixa do genero `80` (Sertanejo). Nao era
    // «o que e popular»: era o topo do sertanejo brasileiro. E o topo do chart
    // de 5 dos 28 generos tinha faixa de campanha politica na primeira posicao.
    //
    // Com `artist=`, o servidor usa o `deezerArtistRadio` (top do artista + top
    // dos relacionados) e devolve as faixas DAQUELE artista. Se o historico
    // estiver vazio, o parametro nao e' enviado e o comportamento antigo fica
    // EXACTAMENTE igual — e' o fallback, e nao um segundo caminho.
    const artistaDoFeed = artistasMaisOuvidos(readPlaybackHistory(), { limite: 1 })[0]?.nome;
    const urlDoFeed = "/api/music-feed?limit=20"
      + (artistaDoFeed ? `&artist=${encodeURIComponent(artistaDoFeed)}` : "");
    const response = await fetch(urlDoFeed, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("Feed indisponível");
    const data = await response.json();
    homeTracks = data.items ?? [];
    visiblePlayableTracks = homeTracks;
    // ***O `#2640`: *e o destaque e' o **1.o da fatia da vez*** *— *nao o
    // `homeTracks[0]`, *que era sempre «Pós (Ao Vivo)» *(`#2629`).
    // *A fatia e' calculada logo abaixo, *e o destaque passa a vir dela.
    const inicioParaODestaque = deslocamentoDaRotacao(homeTracks.length);
    featuredTrack = fatiaCircular(homeTracks, inicioParaODestaque, 1)[0] ?? null;
    if (!featuredTrack) throw new Error("Feed vazio");
    featuredArt.replaceChildren(artworkFor(featuredTrack, "featured-art-inner"));
    const image = featuredArt.querySelector("img");
    if (image) {
      image.removeAttribute("loading");
      featuredArt.replaceChildren(image);
    }
    playFeatured.disabled = false;
    vincularPreAquecimentoDeHover(playFeatured, () => featuredTrack);
    // ***O `#2640`: *a fatia DESLOCA-SE* *— *e nao e' sempre o comeco do feed.
    const inicioDaRotacao = deslocamentoDaRotacao(homeTracks.length);
    const daVez = fatiaCircular(homeTracks, inicioDaRotacao, 12);
    weeklyGrid.replaceChildren(...daVez.map(makeAlbumCard));
    // ***O `#2646`: *e as seccoes do UTILIZADOR entram depois da rotacao.***
    // *A ordem e' deliberada: *primeiro o **publico** («Em rotacao» — *o que
    // esta' a acontecer), *depois o **teu** (as quatro seccoes pessoais).
    // *Assim a pagina diz «isto e' o mundo» **e** «isto e' o teu».
    renderHomeSections();
    montarOTopoDaHome();
    const onlineProviders = (data.providers ?? []).filter((provider) => provider.ok).map((provider) => provider.label);
    sourceStatus.textContent = onlineProviders.length
      ? `Seleção carregada de ${onlineProviders.join(" e ")}.`
      : "Seleção pública carregada.";
    homeCarregadoEm = Date.now();   // ***O `#2636`: *a HORA da carga***
    updateFavoriteUI();
  } catch {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "A rotação não carregou.";
    const hint = document.createElement("p");
    hint.textContent = "Use a busca para acessar o catálogo ou tente novamente quando houver conexão.";
    empty.append(title, hint);
    weeklyGrid.replaceChildren(empty);
    sourceStatus.textContent = "A seleção pública está offline.";
  } finally {
    // Sempre libera, inclusive no erro: se ficasse preso em true após uma
    // falha, o botão de tentar de novo nunca mais buscaria o feed.
    homeLoading = false;
  }
}

// ============================================================================
// PLAYLISTS —“ a biblioteca como o Spotify a mostra
// ============================================================================

/**
 * O desenho de um card de lista. E o coracao do item 6 do pedido.
 *
 * O CARD E UM BOTAO DE VERDADE (`<button>`), e nao um `<div>` com `onclick`.
 * Isto da de graca o foco pelo teclado, o Enter/Espaco e o papel de acessibilidade
 * —“ os tres que um div clicavel teria de reimplementar, e que se esquecem.
 *
 * O ARTISTA DO CARD E O CONTEUDO, nao o tipo. Uma playlist sem faixas mostra a
 * primeira capa que tiver; se nao tiver nenhuma, mostra o glifo. O Spotify faz
 * o mesmo: uma playlist nova nasce cinza, e ganha a cara da primeira musica.
 */
function cardDeLista(lista) {
  const curtidas = eCurtidas(lista);
  const faixas = lista.faixas ?? [];
  const card = document.createElement("button");
  card.type = "button";
  card.className = `playlist-card${curtidas ? " playlist-card--curtidas" : ""}`;
  card.dataset.playlistId = lista.id;
  card.setAttribute("aria-label", `${curtidas ? "Abrir" : "Abrir playlist"} ${lista.nome}`);

  const art = document.createElement("span");
  art.className = "playlist-card-art";
  // =========================================================================
  // A CAPA — o campo gravado PRIMEIRO, e as faixas como reserva
  // =========================================================================
  // **Antes desta correção, só existia a derivação:**
  //
  //     const capa = faixas.find((f) => f?.artworkUrl)?.artworkUrl;
  //
  // *Isso funciona — e foi por isso que a "Piratas Ninjas" sempre teve capa.*
  // **Mas ele deriva a cada desenho, e não sobrevive a nada:** *se as faixas
  // mudarem, a capa muda junto; e o backup não leva nada, porque a playlist
  // nunca **guardou** qual é a capa dela.*
  //
  // **MEDIDO em 21/10/2026** (`sondas/medir-se-a-playlist-tem-capa.py`):
  // *o provedor manda a capa das **faixas** (145 de 145) e **não** a da lista —
  // o nível de cima tem só `id`, `name`, `provider`, `tracks`, `warnings`.*
  //
  // **Então a playlist passa a GUARDAR a capa** (`playlists.mjs:440`, no
  // `playlistDeImport`), e a tela a consulta **antes** de derivar.
  // *A derivação continua, para as playlists que já existiam sem o campo.*
  const primeiraCapaDasFaixas = faixas.find((f) => f?.artworkUrl)?.artworkUrl;
  const mosaico = !curtidas && !lista.capaPersonalizada ? selecionarCapasMosaico(faixas) : [];
  const usarMosaico = mosaico.length === 4 && (!lista.artworkUrl || lista.artworkUrl === primeiraCapaDasFaixas);
  const capa = lista.artworkUrl || primeiraCapaDasFaixas;
  if (usarMosaico) {
    const grade = document.createElement("span");
    grade.className = "playlist-card-mosaic capa-mosaico-2x2";
    for (let i = 0; i < 4; i += 1) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      aplicarCapa(img, mosaico[i], faixas[i] ?? lista);
      grade.append(img);
    }
    art.append(grade);
  } else if (capa && !curtidas) {
    const img = document.createElement("img");
    img.alt = "";
    aplicarCapa(img, capa, faixas[0] ?? lista);
    art.append(img);
  } else {
    // =======================================================================
    // O CORACAO DAS CURTIDAS — *e o `#1725` mostrou que havia TRES desenhos*
    // =======================================================================
    // ***O comentario de cima dizia «no caminho que o Spotify usa» — *e o
    // `path` que estava aqui **nao era** o do Spotify.***
    //
    // ***MEDIDO na ronda 6, com os `d=` lidos do DOM no home:***
    //
    //     o DOCK (`index.html` L355) ..... `M1.69 2A4.582 4.582 0 0 1 8 2.023 …`   ** contorno **
    //                                      `M15.724 4.22A4.313 4.313 0 0 0 12.192.814 …` ** cheio **
    //     e o CARTAO (aqui) ............. `M12 21.35 10.55 20.03C5.4 15.36 2 12.28 2 8.5 …`  <<< ** um TERCEIRO **
    //
    // > ### ***"E o `#1725`: *o defeito **nao** era «um emoji» — *era haver
    // > ### **tres** desenhos *onde o resto do app usa **um**."***
    //
    // > ### ***"E o `#1727`: *este `path` **nao** e o do Spotify *— *e o
    // > ### comentario afirmava que era."***
    //
    // ---------------------------------------------------------------------
    // E O OPERADOR ESCOLHEU — *«o do Spotify, *que ja esta no ficheiro»*
    // ---------------------------------------------------------------------
    // ***Logo: o cartao passa a usar o **par do dock** — *o mesmo `path`, *e o
    // mesmo `viewBox="0 0 16 16"` (que e para onde ele foi desenhado).***
    //
    // > ### ***"E o `#1730`: *o `viewBox` muda de `0 0 24 24` para
    // > ### `0 0 16 16` — *porque o `path` do Spotify foi desenhado para `16`."***
    //
    // ***E o segundo ramo deixa de ser uma nota musical*** *— *e passa a ser o
    // **coração vazado** do mesmo par, *como no dock.*
    // =======================================================================
    // =======================================================================
    // O `#1992` — *e aqui ainda estava o coracao ASSIMETRICO*
    // =======================================================================
    // ***MEDIDO na ronda 14, com a sonda `a-simetria-dos-coracoes.py`:***
    //
    //     `M1.69 2A4.582…` / `M15.724 4.22…` ..... ** `4.53` px ** de desalinhamento medio
    //                                               *e o pior ponto a ** `35` px **
    //     e o do Font Awesome (`512x512`) ........ ** `0.21` px ** / *pior `2` px
    //
    // ***E a causa, por dentro do `path`:*** *os dois lobulos com raios
    // **diferentes** *(`4.582` a esquerda, *`4.618` a direita) *e alturas
    // **diferentes** *(`2` a esquerda, *`.817` a direita).* *Um coracao
    // simetrico tem os dois **iguais**.
    //
    // > ### ***"E o `#1003`: *«corrigir um lugar e nao o outro nao e meio
    // > ### conserto: *e o mesmo defeito a espera da proxima medicao»."***
    //
    // ***Logo o cartao passa a usar O MESMO par do dock*** *— *o do Font
    // Awesome, *`0 0 512 512` *— *e os **tres** sitios do app ficam com um
    // desenho so.
    //
    // ***E o segundo ramo continua a ser um coracao vazado*** *— *e **nao** a
    // nota musical que aqui esteve (`#1711`).
    // =======================================================================
    art.innerHTML = curtidas
      ? '<svg viewBox="0 0 512 512" aria-hidden="true" focusable="false" fill="currentColor"><path d="M225.8 468.2l-2.5-2.3L48.1 303.2C17.4 274.7 0 234.7 0 192.8v-3.3c0-70.4 50-130.8 119.2-144C158.6 37.9 198.9 47 231 69.6c9 6.4 17.4 13.8 25 22.3c4.2-4.8 8.7-9.2 13.5-13.3c3.7-3.2 7.5-6.2 11.5-9c0 0 0 0 0 0C313.1 47 353.4 37.9 392.8 45.4C462 58.6 512 119.1 512 189.5v3.3c0 41.9-17.4 81.9-48.1 110.4L288.7 465.9l-2.5 2.3c-8.2 7.6-19 11.9-30.2 11.9s-22-4.2-30.2-11.9zM239.1 145c-.4-.3-.7-.7-1-1.1l-17.8-20c0 0-.1-.1-.1-.1c0 0 0 0 0 0c-23.1-25.9-58-37.7-92-31.2C81.6 101.5 48 142.1 48 189.5v3.3c0 28.5 11.9 55.8 32.8 75.2L256 430.7 431.2 268c20.9-19.4 32.8-46.7 32.8-75.2v-3.3c0-47.3-33.6-88-80.1-96.9c-34-6.5-69 5.4-92 31.2c0 0 0 0-.1 .1s0 0-.1 .1l-17.8 20c-.3 .4-.7 .7-1 1.1c-4.5 4.5-10.6 7-16.9 7s-12.4-2.5-16.9-7z"/></svg>'
      : '<svg viewBox="0 0 512 512" aria-hidden="true" focusable="false" fill="currentColor"><path d="M47.6 300.4L228.3 469.1c7.5 7 17.4 10.9 27.7 10.9s20.2-3.9 27.7-10.9L464.4 300.4c30.4-28.3 47.6-68 47.6-109.5v-5.8c0-69.9-50.5-129.5-119.4-141C347 36.5 300.6 51.4 268 84L256 96 244 84c-32.6-32.6-79-47.5-124.6-39.9C50.5 55.6 0 115.2 0 185.1v5.8c0 41.5 17.2 81.2 47.6 109.5z"/></svg>';
  }

  const nome = document.createElement("span");
  nome.className = "playlist-card-name";
  nome.textContent = lista.nome;
  const meta = document.createElement("span");
  meta.className = "playlist-card-meta";
  const tipo = document.createElement("b");
  tipo.textContent = curtidas ? "Playlist" : "Playlist";
  meta.append(tipo, document.createTextNode(` · ${faixas.length} ${faixas.length === 1 ? "faixa" : "faixas"}`));

  card.append(art, nome, meta);
  card.addEventListener("click", () => { window.location.hash = `#/playlist/${encodeURIComponent(lista.id)}`; });

  // =========================================================================
  // O `#132`/`#133` — *o BOTAO DIREITO no cartao da playlist*
  // =========================================================================
  // ***O operador, na decima lista, com a imagem 1:***
  //
  // > ### ***"açoes do botao direito ao clicar em cima da playlist ainda nao
  // > ### abre o menuzinho igual quando abrimos na biblioteca, mas por exemplo
  // > ### se clicarmos ali com o botao direito seria interessante tipo **mudar
  // > ### nome, apagar** ao clicar com o direito"***
  //
  // -------------------------------------------------------------------------
  // E O DEFEITO NAO ERA «FALTA O MENU» — *era «ha DOIS caminhos, e um so foi feito»*
  // -------------------------------------------------------------------------
  // ***MEDIDO em 23/10/2026, com `sondas/o-botao-direito-na-playlist.py`:***
  //
  //     os DOIS sitios de CODIGO que ouvem `contextmenu`:
  //        `app.js:2212`  ->  `openTrackMenu(event, item)`   <<< ** o menu das FAIXAS **
  //        `app.js:3053`  ->  `openTrackMenu(event, item, …)` <<< ** o mesmo **
  //
  //     e o cartao da playlist (`cardDeLista`) ..... ** nenhum **
  //
  // > ### ***"Logo o `playlist-card` nao tinha menu nenhum — *e as duas accoes
  // > ### que ele pede **ja existem**, *no cabecalho da playlist aberta."***
  //
  //     `#playlist-rename` ... `aplicarNomeDaPlaylist(id, novoNome)`
  //     `#playlist-delete` ... `writePlaylists(apagarPlaylist(…))`
  //
  // -------------------------------------------------------------------------
  // E ISTO E O MESMO PADRAO DO `#115`, DO `#124` E DO `#127`
  // -------------------------------------------------------------------------
  // > ### ***"A guarda **ja existia** (`#115`), *o nome **ja existia** no
  // > ### repositorio (`#124`), *o rotulo **ja existia** (`#127`) — *e aqui as
  // > ### duas accoes **ja existem**."***
  //
  // > ### ***"E o que falta, nas quatro, *e **liga-las ao sitio onde ele as
  // > ### procura**."***
  //
  // ***E as curtidas ficam FORA** — *pela mesma razao do cabecalho: ninguem
  // renomeia «Musicas curtidas».*
  // ========================================================================
  if (!curtidas) {
    card.addEventListener("contextmenu", (evento) => {
      evento.preventDefault();
      abrirMenuDaPlaylist(evento, lista);
    });
  }
  return card;
}

// ===========================================================================
// O MENU DE CONTEXTO DE UMA PLAYLIST — *e ele NAO e o menu das faixas*
// ===========================================================================
// ***O `openTrackMenu` fala de **faixa**: *toca, enfileira, curte.*
// *E este fala de **lista**: *renomeia, apaga.* *Sao duas coisas diferentes, e
// por isso sao dois menus.*
//
// > ### ***"Reusar o das faixas aqui seria o `#89` outra vez: *uma coisa
// > ### servindo dois consumos com necessidades opostas."***
//
// ---------------------------------------------------------------------------
// O `#134` — *o nome `closeTrackMenu` JA EXISTIA, e eu inventei outro*
// ---------------------------------------------------------------------------
// ***MEDIDO em 23/10/2026, DEPOIS de eu escrever `fecharMenuDeContexto`:**
//
//     `app.js:1926`  `function closeTrackMenu() { … }`   <<< ** o nome que existe **
//     `app.js:399`   `const trackContextMenu = byId("track-context-menu")`
//
// > ### ***"E eu escrevi um nome novo porque **nao procurei** — *e o ficheiro
// > ### ja tinha os dois, *desde o menu das faixas."***
//
// > ### ***"E e a **QUARTA** vez hoje: *`resolveYouTubeStream`, *`vitrine-shuffle`,
// > ### *`ROTULO_CURTO`, *e agora este."***
//
// ***E o `byId("track-context-menu")` seria uma **segunda** leitura do mesmo
// id — *o `trackContextMenu` da `L399` ja o tem.***
//
// ***Logo este menu **reusa** as duas coisas: *o elemento e o fecho.*
// ===========================================================================
function abrirMenuDaPlaylist(evento, lista) {
  if (!trackContextMenu) return;
  const quantas = (lista.faixas ?? []).length;
  abrirOMenuDeContexto([
    itemDeMenu(`Renomear "${lista.nome}"`, () => abrirDialogoDeRenomear(lista)),
    itemDeMenu(
      `Apagar a playlist (${quantas} ${quantas === 1 ? "faixa" : "faixas"})`,
      () => apagarComConfirmacao(lista),
      true,
    ),
  ], evento);
}

/** **Uma linha do menu** — *e o `danger` pinta a de apagar.* */
function itemDeMenu(rotulo, aoClicar, perigo = false) {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.setAttribute("role", "menuitem");
  botao.className = perigo ? "context-menu-item context-menu-perigo" : "context-menu-item";
  botao.textContent = rotulo;
  botao.addEventListener("click", () => {
    closeTrackMenu();
    aoClicar();
  });
  return botao;
}

function pastaDaPlaylistAtual(playlistId) {
  if (!playlistId || typeof estadoDasPastas !== "function") return "";
  const pastas = estadoDasPastas()?.pastas ?? [];
  const encontrada = pastas.find((p) => Array.isArray(p.playlists_internas) && p.playlists_internas.includes(playlistId));
  return encontrada?.id || "";
}

let contextoCriacaoPlaylist = null;

/** Abre o diálogo unificado de criação de playlist (sem gravar nada até confirmar). */
function abrirDialogoCriarPlaylist({ faixaInicial = null, faixasIniciais = null, nomeSugerido = "", navegar = true, aoCriar = null } = {}) {
  if (!playlistRenameDialog) {
    const nova = criarPlaylist(nomeSugerido || sugerirNomeDePlaylist(readPlaylists(), faixaInicial), readPlaylists());
    writePlaylists([...readPlaylists(), nova]);
    renderPlaylistSection();
    renderSidebarPlaylists();
    if (navegar) window.location.hash = `#/playlist/${encodeURIComponent(nova.id)}`;
    aoCriar?.(nova);
    return;
  }
  contextoCriacaoPlaylist = { faixaInicial, faixasIniciais, navegar, aoCriar };
  playlistRenameDialog.dataset.modo = "criar-playlist";
  if (playlistRenameDialogTitle) playlistRenameDialogTitle.textContent = "Nova playlist";
  const btnSalvar = byId("playlist-rename-save");
  if (btnSalvar) btnSalvar.textContent = "Criar playlist";
  if (playlistRenameStatus) playlistRenameStatus.textContent = "";
  configurarCamposExtrasDialogoPlaylist({ mostrarDescricao: true, descricao: "", mostrarPasta: true, pastaAtualId: "" });
  if (playlistRenameInput) {
    playlistRenameInput.value = nomeSugerido || sugerirNomeDePlaylist(readPlaylists(), faixaInicial);
  }
  if (!playlistRenameDialog.open) playlistRenameDialog.showModal();
  playlistRenameInput?.focus?.();
  playlistRenameInput?.select?.();
}

/** **Abre o dialogo de renomear que JA existe** — *e nao um `window.prompt`.* */
function abrirDialogoDeRenomear(lista) {
  if (!playlistRenameDialog || !lista || eCurtidas(lista)) return;
  contextoCriacaoPlaylist = null;
  playlistRenameDialog.dataset.modo = "renomear-playlist";
  const btnSalvar = byId("playlist-rename-save");
  if (btnSalvar) btnSalvar.textContent = "Salvar";
  if (playlistRenameStatus) playlistRenameStatus.textContent = "";
  configurarCamposExtrasDialogoPlaylist({
    mostrarDescricao: true,
    descricao: lista.descricao ?? "",
    mostrarPasta: true,
    pastaAtualId: pastaDaPlaylistAtual(lista.id),
  });
  activeState = { ...activeState, id: lista.id, view: activeState.view };
  if (playlistRenameDialogTitle) {
    playlistRenameDialogTitle.textContent = `Editar "${lista.nome}"`;
  }
  if (!playlistRenameDialog.open) playlistRenameDialog.showModal();
  if (playlistRenameInput) {
    playlistRenameInput.value = lista.nome;
    playlistRenameInput.select?.();
    playlistRenameInput.focus();
  }
}

/** **Apaga, com a confirmacao que JA existe** — *a que diz o que se perde.* */
function apagarComConfirmacao(lista) {
  if (eCurtidas(lista)) return;
  const quantas = (lista.faixas ?? []).length;
  pedirConfirmacao({
    titulo: "Excluir playlist",
    mensagem: `«${lista.nome}»${quantas ? ` e as suas ${quantas} ${quantas === 1 ? "faixa" : "faixas"}` : ""}?`,
    detalhe: quantas ? "As músicas continuam na biblioteca." : "",
    rotulo: "Excluir",
    aoConfirmar: () => {
      writePlaylists(apagarPlaylist(readPlaylists(), lista.id));
      // **E a tela volta a biblioteca** - *e o `renderSidebarPlaylists` corre, *que
      // e quem redesenha a lista lateral.*
      renderPlaylistSection();
      renderSidebarPlaylists();
      if (activeState.id === lista.id) window.location.hash = "#/library";
    },
  });
}

/** Redesenha a secao de playlists da biblioteca. Chamada por `renderLibrary`. */
function renderPlaylistSection() {
  if (!playlistList) return;
  const listas = readLibraryLists();
  playlistList.replaceChildren(...listas.map((lista) => {
    const li = document.createElement("li");
    li.append(cardDeLista(lista));
    return li;
  }));
}

/**
 * A TELA DE UMA LISTA. Serve tanto para uma playlist gravada quanto para as
 * curtidas —“ e o ponto: elas sao a mesma tela com dados diferentes.
 *
 * Quando a lista e a das curtidas, os botoes de renomear e excluir somem. Nao
 * porque nao funcionariam, mas porque no Spotify eles nao existem: ninguem
 * renomeia "Musicas curtidas". Um botao que a regra recusa e pior que um botao
 * ausente —“ o usuario clica, nao acontece nada, e ele nao sabe por que.
 */
let playlistFiltroTexto = "";
let playlistAbertaIdAnterior = "";
let loteDownloadAtivo = null;

function reordenarFaixaNaPlaylist(listaId, deIndice, paraIndice) {
  const todas = readPlaylists();
  const alvo = todas.find((p) => p.id === listaId);
  if (!alvo || eCurtidas(alvo)) return false;
  const itens = (alvo.faixas ?? []).slice();
  if (deIndice < 0 || deIndice >= itens.length || paraIndice < 0 || paraIndice >= itens.length || deIndice === paraIndice) {
    return false;
  }
  const [movido] = itens.splice(deIndice, 1);
  itens.splice(paraIndice, 0, movido);
  const proximas = todas.map((p) => (p.id === listaId ? { ...p, faixas: itens } : p));
  writePlaylists(proximas);
  renderPlaylist(listaId);
  return true;
}

async function baixarFaixaIndividualSemDuplicar(item, modo = null) {
  const escolhido = normalizarModoDeDownload(modo ?? readStored("roquetify:download-modo", "arquivo"));
  const { cache: querCache, arquivo: querArquivo } = oQueGravar(escolhido);
  let alvo = withRecordingChoice(item, recordingChoices.get(item));
  if (alvo.playbackType === "youtube-resolve") {
    const resolved = await remoteService.resolve(alvo);
    alvo = {
      ...alvo,
      ...resolved,
      id: alvo.id,
      name: alvo.name,
      creator: alvo.creator,
      playbackSource: resolved.playbackSource ?? resolved.source,
    };
  }
  const querArquivoComPonte = Boolean(querArquivo && globalThis.roquetifyDesktop?.salvarDownload);
  if (querCache) {
    await offlineAudio.save(storeableTrack(alvo), { preferM4a: querArquivoComPonte });
    void salvarLetraOfflineDaFaixa(alvo);
  }
  if (querArquivoComPonte) {
    const cacheReutilizado = querCache ? await offlineAudio.read(alvo).catch(() => null) : null;
    const arquivo = await gravarArquivoDeDownload(storeableTrack(alvo), { cached: cacheReutilizado });
    if (arquivo?.ok) {
      guardarNomeLocal(alvo.offlineKey ?? alvo.id ?? alvo.videoId ?? "", arquivo.nome);
    }
  }
}

async function iniciarOuCancelarDownloadEmLote(faixas, { statusEl, botaoEl, rotuloPadrao = "Baixar playlist", nomeLista = "coleção" } = {}) {
  if (loteDownloadAtivo) {
    loteDownloadAtivo.cancelado = true;
    if (statusEl) statusEl.textContent = "Cancelando downloads em lote…";
    return;
  }
  const elegiveis = (faixas ?? []).filter((f) => (
    f?.streamUrl && !f.isLive && !isPreviewOnly(f) && !isSpotifyTrack(f)
    && (!isYouTubeTrack(f) || f.playbackType === "youtube-resolve")
    && !isDownloaded(f)
  ));
  if (!elegiveis.length) {
    notify(`Todas as faixas disponíveis de "${nomeLista}" já estão baixadas.`);
    return;
  }
  const estado = { cancelado: false, concluidas: 0, falhas: 0, total: elegiveis.length };
  loteDownloadAtivo = estado;
  if (botaoEl) botaoEl.textContent = "Cancelar download";
  if (statusEl) statusEl.textContent = `Baixando 0/${estado.total}…`;
  if (typeof enviarEstadoPlayerElectron === "function") enviarEstadoPlayerElectron(true, 0.01);

  let cursor = 0;
  const concorrencia = Math.min(2, elegiveis.length);
  const trabalhador = async () => {
    while (!estado.cancelado) {
      const idx = cursor;
      cursor += 1;
      if (idx >= elegiveis.length) break;
      const faixa = elegiveis[idx];
      try {
        await baixarFaixaIndividualSemDuplicar(faixa);
      } catch {
        estado.falhas += 1;
      } finally {
        estado.concluidas += 1;
        if (statusEl) {
          statusEl.textContent = estado.cancelado
            ? `Download em lote cancelado (${estado.concluidas}/${estado.total}).`
            : `Baixando ${estado.concluidas}/${estado.total}…`;
        }
        if (typeof enviarEstadoPlayerElectron === "function") {
          enviarEstadoPlayerElectron(true, estado.concluidas / estado.total);
        }
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: concorrencia }, () => trabalhador()));
  } finally {
    loteDownloadAtivo = null;
    if (botaoEl) botaoEl.textContent = rotuloPadrao;
    if (typeof enviarEstadoPlayerElectron === "function") enviarEstadoPlayerElectron(true, -1);
    await refreshDownloads();
    const ok = Math.max(0, estado.concluidas - estado.falhas);
    const resumo = estado.cancelado
      ? `Download cancelado: ${ok} de ${estado.total} faixas baixadas.`
      : estado.falhas
        ? `Concluído: ${ok}/${estado.total} baixadas (${estado.falhas} falharam).`
        : `${ok} faixas de "${nomeLista}" baixadas para ouvir offline!`;
    if (statusEl) statusEl.textContent = resumo;
    notify(resumo, estado.falhas > 0 && ok === 0);
  }
}

async function redimensionarImagemCapaPlaylist(arquivo) {
  if (!arquivo) throw new Error("Nenhum arquivo de imagem selecionado.");
  const urlObj = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Não foi possível ler essa imagem."));
      el.src = urlObj;
    });
    const lado = 256;
    const canvas = document.createElement("canvas");
    canvas.width = lado;
    canvas.height = lado;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D indisponível.");
    const minLado = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, ((img.naturalWidth || img.width) - minLado) / 2);
    const sy = Math.max(0, ((img.naturalHeight || img.height) - minLado) / 2);
    ctx.drawImage(img, sx, sy, minLado, minLado, 0, 0, lado, lado);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(urlObj);
  }
}

byId("playlist-cover-btn")?.addEventListener("click", () => {
  byId("playlist-cover-file")?.click();
});
byId("playlist-cover-file")?.addEventListener("change", async (ev) => {
  const arq = ev.target?.files?.[0];
  if (ev.target) ev.target.value = "";
  const lista = acharLista(activeState.id);
  if (!arq || !lista || eCurtidas(lista)) return;
  try {
    const dataUrl = await redimensionarImagemCapaPlaylist(arq);
    writePlaylists(definirCapaPlaylist(readPlaylists(), lista.id, dataUrl));
    renderPlaylist(lista.id);
    renderSidebarPlaylists();
    renderPlaylistSection();
    notify(`Capa de "${lista.nome}" atualizada.`);
  } catch (erro) {
    notify(erro?.message || "Não foi possível salvar a capa personalizada.", true);
  }
});

byId("playlist-filter-input")?.addEventListener("input", (ev) => {
  playlistFiltroTexto = String(ev.target?.value ?? "");
  if (activeState.view === "playlist" && activeState.id) {
    renderPlaylist(activeState.id, { manterFiltro: true });
  }
});

byId("playlist-download-all")?.addEventListener("click", () => {
  const lista = acharLista(activeState.id);
  if (!lista) return;
  void iniciarOuCancelarDownloadEmLote(lista.faixas ?? [], {
    statusEl: byId("playlist-download-status"),
    botaoEl: byId("playlist-download-all"),
    rotuloPadrao: "Baixar playlist",
    nomeLista: lista.nome,
  });
});

function renderPlaylist(id, { manterFiltro = false } = {}) {
  byId('playlist-sync').hidden = !acharLista(id)?.origin?.url;
  const lista = acharLista(id);
  if (!lista) {
    window.location.hash = "#/library";
    return;
  }
  showView("playlist");
  input.value = "";
  const filtroEl = byId("playlist-filter-input");
  if (!manterFiltro && playlistAbertaIdAnterior !== lista.id) {
    playlistFiltroTexto = "";
    if (filtroEl) filtroEl.value = "";
  }
  playlistAbertaIdAnterior = lista.id;

  const curtidas = eCurtidas(lista);
  const todasFaixas = (lista.faixas ?? []).filter(Boolean);
  const termo = normalizeText(playlistFiltroTexto);
  const faixas = termo
    ? todasFaixas.filter((f) => normalizeText(`${f.name ?? ""} ${f.creator ?? ""} ${f.albumName ?? f.album ?? ""}`).includes(termo))
    : todasFaixas;
  visiblePlayableTracks = faixas.filter(faixaPodeTocarOuResolver);

  const duracaoTotalSeg = todasFaixas.reduce((acc, f) => acc + (Number(f?.durationSeconds) > 0 ? Number(f.durationSeconds) : 0), 0);
  playlistKind.textContent = curtidas ? "Coleção" : "Playlist";
  playlistTitle.textContent = lista.nome;
  const textoDuracao = duracaoTotalSeg > 0 ? ` · ${formatTime(duracaoTotalSeg)}` : "";
  const textoFiltro = termo ? ` · mostrando ${faixas.length}` : "";
  const textoDescricao = !curtidas && lista.descricao ? `${lista.descricao} · ` : "";
  playlistSummary.textContent = todasFaixas.length
    ? `${textoDescricao}${todasFaixas.length} ${todasFaixas.length === 1 ? "faixa" : "faixas"}${textoDuracao}${textoFiltro}${curtidas ? " · salvas neste dispositivo" : ""}`
    : `${textoDescricao}Ainda sem faixas. Adicione músicas abaixo ou pela busca.`;

  const mosaicEl = byId("playlist-art-mosaic");
  const curtidasBadge = byId("playlist-art-curtidas");
  const coverBtn = byId("playlist-cover-btn");
  const dlAllBtn = byId("playlist-download-all");
  const dlStatus = byId("playlist-download-status");

  const capaPersonal = !curtidas ? lista.capaPersonalizada : "";
  const capasMosaico = !curtidas && !capaPersonal ? selecionarCapasMosaico(todasFaixas) : [];
  const mostrarMosaico = Boolean(mosaicEl && !curtidas && !capaPersonal && capasMosaico.length >= 2);
  const capaUnica = !curtidas ? (capaPersonal || capaDaPlaylist(lista) || todasFaixas.find((f) => f?.artworkUrl)?.artworkUrl || "") : "";

  if (curtidasBadge) curtidasBadge.hidden = !curtidas;
  if (mosaicEl) {
    if (mostrarMosaico) {
      mosaicEl.hidden = false;
      mosaicEl.replaceChildren(...capasMosaico.slice(0, 4).map((url, idx) => {
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        aplicarCapa(img, url, todasFaixas[idx] ?? lista);
        return img;
      }));
    } else {
      mosaicEl.hidden = true;
      mosaicEl.replaceChildren();
    }
  }
  if (capaUnica && !curtidas && !mostrarMosaico) aplicarCapa(playlistArt, capaUnica, todasFaixas[0] ?? lista);
  else playlistArt.removeAttribute("src");
  playlistArt.hidden = curtidas || mostrarMosaico || !capaUnica;

  if (coverBtn) coverBtn.hidden = curtidas;
  if (dlAllBtn) dlAllBtn.hidden = !visiblePlayableTracks.length;
  if (dlStatus && !loteDownloadAtivo) dlStatus.textContent = "";

  playlistPlay.disabled = !visiblePlayableTracks.length;
  playlistRename.hidden = curtidas;
  playlistDelete.hidden = curtidas;

  if (!todasFaixas.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state playlist-empty-state";
    const title = document.createElement("h2");
    title.textContent = curtidas ? "Você ainda não curtiu nenhuma música." : "Esta playlist está vazia.";
    const hint = document.createElement("p");
    hint.textContent = curtidas
      ? "Toque no coração de qualquer faixa para guardá-la aqui."
      : "Comece adicionando músicas pela busca, pela faixa tocando agora ou importando uma lista.";
    empty.append(title, hint);

    if (!curtidas) {
      const acoesVazia = document.createElement("div");
      acoesVazia.className = "playlist-empty-actions";

      const btnBuscar = document.createElement("button");
      btnBuscar.type = "button";
      btnBuscar.className = "primary-button";
      btnBuscar.textContent = "Buscar músicas";
      btnBuscar.addEventListener("click", () => {
        window.location.hash = "#/search";
        setTimeout(() => input?.focus?.(), 60);
      });
      acoesVazia.append(btnBuscar);

      if (currentTrack?.id) {
        const btnAtual = document.createElement("button");
        btnAtual.type = "button";
        btnAtual.className = "secondary-button";
        btnAtual.textContent = `Adicionar "${currentTrack.name}"`;
        btnAtual.addEventListener("click", () => {
          writePlaylists(adicionarFaixa(readPlaylists(), lista.id, storeableTrack(currentTrack)));
          renderPlaylist(lista.id);
          renderSidebarPlaylists();
          notify(`"${currentTrack.name}" adicionada a ${lista.nome}.`);
        });
        acoesVazia.append(btnAtual);
      }

      const btnImp = document.createElement("button");
      btnImp.type = "button";
      btnImp.className = "text-button";
      btnImp.textContent = "Importar playlist";
      btnImp.addEventListener("click", () => byId("playlist-import-open")?.click?.());
      acoesVazia.append(btnImp);

      empty.append(acoesVazia);
    }

    playlistTracks.replaceChildren(empty);
    return;
  }
  if (!faixas.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "Nenhuma faixa corresponde ao filtro.";
    const hint = document.createElement("p");
    hint.textContent = "Limpe o filtro para ver todas as faixas da playlist.";
    empty.append(title, hint);
    playlistTracks.replaceChildren(empty);
    return;
  }
  playlistTracks.replaceChildren(listaDeFaixas(faixas, lista, {
    remover: !curtidas,
    reordenavel: !curtidas && !termo && todasFaixas.length > 1,
  }));
  atualizarSpotlightTocando();
}

// ===========================================================================
// A PECA 3 — *a MARCA do download, *num sitio so, *para as DUAS linhas*
// ===========================================================================
// ***E foi ele que decidiu, com estas palavras:***
//
// > ### ***"os download ainda nao tive o veredito se estao sendo baixados
// > ### localmente ou no cache e como vou saber qual esta sendo baixado local
// > ### ou com cache"***
//
// ***E a resposta dele veio depois:*** ***«local em nuvem nao existe, é so **em
// nuvem (cache)** e **local** para que o mp3 ou mp4 da musica esteja baixado no
// proprio desktop ou celular do usuario».***
//
// ---------------------------------------------------------------------------
// AS DUAS MARCAS, e porque sao DUAS
// ---------------------------------------------------------------------------
//     ** local ** ..... o **arquivo** esta na pasta `userData/Downloads`
//     ** cache ** ..... a faixa **toca offline** (`roquetify-audio-v1`)
//
// *E o `baixar` grava **as duas** — *entao uma faixa pode levar as duas marcas.
//
// > ### ***"E uma faixa sem marca nenhuma e informacao: *«esta so na fonte» —
// > ### *e o silencio diz isso sem precisar de um terceiro rotulo."***
//
// ---------------------------------------------------------------------------
// E O `localDaFaixa` — *ele NAO vive aqui, e isso e de proposito*
// ---------------------------------------------------------------------------
// *Ele le `nomesLocais` e `nomesNaPasta`, que sao **estado do render** — *e por
// isso e definido **dentro** do `renderLibrary`, *onde esse estado existe.*
//
// *Logo esta funcao **recebe** o veredito do local, *em vez de o calcular: *e o
// `#447` — *um sitio so a saber, *e os dois desenhos a **perguntar**.
// ===========================================================================
function marcaDeDownload(item, estaLocal) {
  const marcas = document.createElement("span");
  marcas.className = "library-row-marcas";
  if (estaLocal) {
    const m = document.createElement("span");
    m.className = "marca-do-download marca-do-download--local";
    m.textContent = "local";
    m.title = "Arquivo gravado na pasta Downloads, com os metadados dentro.";
    marcas.append(m);
  }
  if (isDownloaded(item)) {
    const m = document.createElement("span");
    m.className = "marca-do-download marca-do-download--nuvem";
    m.textContent = "cache";
    m.title = "Guardada no cache do app — toca sem conexão, e o sistema pode apagá-la.";
    marcas.append(m);
  }
  return marcas;
}

/**
 * A lista de faixas dentro de uma playlist, com o botao de tirar.
 *
 * REAPROVEITA a forma das linhas da biblioteca de proposito: a mesma linha
 * aparece na biblioteca, na playlist e (sem o botao) nas curtidas. Uma terceira
 * forma de desenhar "uma faixa com numero, capa, nome e um botao" seria uma
 * terceira para manter em dia.
 */
function listaDeFaixas(faixas, lista, { remover = false, eLocal = null, reordenavel = false } = {}) {
  const list = document.createElement("div");
  list.className = "library-list";
  let dragIndiceOrigem = -1;
  list.append(...faixas.map((item, index) => {
    const row = document.createElement("article");
    row.className = "library-row";
    row.dataset.itemId = item.id ?? "";
    registarItens([item]);
    const aoTocarLinha = () => playTrack(item, faixas);
    const number = document.createElement("span");
    number.textContent = String(index + 1).padStart(2, "0");
    number.addEventListener("click", (ev) => {
      ev.stopPropagation();
      selecionarLinhaDeFaixa(row, item.id);
      acionarToqueOuPausaDaLinha(item, aoTocarLinha);
    });
    const image = document.createElement("img");
    aplicarCapa(image, item.artworkUrl, item);
    image.alt = "";
    const thumbWrap = montarMiniaturaDeFaixa(image, item, row, {
      aoTocar: aoTocarLinha,
      habilitado: true,
    });
    const copy = document.createElement("div");
    copy.className = "library-row-copy";
    const title = document.createElement("strong");
    title.textContent = item.name;
    const artist = document.createElement("span");
    artist.textContent = item.creator;
    if (item.creator) {
      artist.className = "artista-clicavel";
      artist.title = `Ver artista ${item.creator}`;
      artist.addEventListener("click", (ev) => {
        if (ehViewportCelular()) return;
        ev.stopPropagation();
        abrirArtistaDaFaixa(item);
      });
    }
    copy.append(title, artist);
    const source = document.createElement("span");
    source.className = "library-row-source";
    const durTexto = Number(item?.durationSeconds) > 0 ? ` · ${formatTime(item.durationSeconds)}` : "";
    source.textContent = `${sourceBadge(item)}${durTexto}`;
    if (isPreviewOnly(item)) {
      source.classList.add("library-row-source--preview");
      source.title = `Amostra de ${previewSecondsFor(item)}s — esta fonte não libera a faixa completa`;
    }
    // ***A PECA 3 — a MARCA.*** *Aqui o «local» e o veredito do `localDaFaixa`,
    // calculado no `renderLibrary` *— *e o `#447`: *um sitio so a saber.*
    // =======================================================================
    // O `#1681` — *o comentario PROMETIA isto, e a linha fazia outra coisa*
    // =======================================================================
    // ***MEDIDO nas rondas 175-178, com o filtro ciclado na tela:***
    //
    //     no modo «** Baixadas local **» .. `resumo: "1 faixa neste dispositivo."`  <<< ** o FILTRO passa **
    //     e a marca ...................... `["** cache **"]`                        <<< ** e a ETIQUETA mente **
    //
    // ***E a causa era esta linha:*** *o `estaLocal` recebia o **`jaBaixada`**
    // *— *que e `baixadas.some(...)` *— *ou seja, o **cache**.
    //
    // > ### ***"E o `#1681`: *o comentario la em cima diz «o veredito do
    // > ### `localDaFaixa`» — *e o codigo passava o **`jaBaixada`**."***
    //
    // > ### ***"E o `#1682`: *e por isso a etiqueta dizia sempre «cache» e
    // > ### **nunca** «local»."***
    //
    // ***E a cura e a que o `#447` ja pedia*** *— *um sitio so a **saber**
    // (`localDaFaixa`), *e os dois desenhos a **perguntar**.*
    //
    // ***O `jaBaixada` fica como RECURSO*** *— *porque o cache tambem e uma
    // verdade: *uma faixa pode levar **as duas** marcas (`L3072`).*
    // =======================================================================
    // ***O `#1688` — *e o veredito viaja como o `remover` viaja.***
    // *O `listaDeFaixas` **nao sabe** o que e «local» — *quem sabe e o
    // `renderLibrary`, *que tem o `nomesLocais` e o `nomesNaPasta`.*
    //
    // > ### ***"E o `#1685`: *a primeira versao deste `edit` chamava o
    // > ### `localDaFaixa` **aqui** — *e ele vive **dentro** do
    // > ### `renderLibrary` (`L3329`) — *e era um `ReferenceError` que o
    // > ### `node --check` **nao ve**."***
    //
    // ***E o recurso e o `jaBaixada`*** *— *porque o cache tambem e uma
    // verdade: *uma faixa pode levar **as duas** marcas (`L3072`).*
    //
    // =======================================================================
    // ***2026-10-27 — O `jaBaixada` NAO EXISTIA AQUI, e isto estava a partir a
    // pagina das PLAYLISTS inteira.***
    // =======================================================================
    // *O `jaBaixada` e' declarado **dentro** do `renderLibrary` (`L4901`), e o
    // `listaDeFaixas` o chamava **fora** daquele ambito.*
    //
    // ***MEDIDO no app, com o `Runtime.exceptionThrown` do CDP — *que ouve o
    // que a app engole:* ***
    //
    //     ReferenceError: jaBaixada is not defined
    //         at listaDeFaixas (app.js:4754)
    //         at renderPlaylist (app.js:4628)
    //         at aplicarNomeDaPlaylist (app.js:8098)
    //
    // ***E o sintoma que o operador viu foi «renomear nao salva»:*** *o
    // `aplicarNomeDaPlaylist` grava, chama o `renderPlaylist` — que **rebenta**
    // — *e nunca chega ao `renderSidebarPlaylists()` da linha seguinte.*
    // *A sidebar ficava com o nome velho e o armazem com o novo.*
    //
    // *A cura e' o `isDownloaded` (`L835`), que **existe no modulo*** *e faz a
    // mesma pergunta pelo `matchesOfflineAudio` — *a funcao que o proprio
    // `jaBaixada` usava.* ***Nao ha' uma terceira forma de perguntar.***
    // =======================================================================
    const estaLocal = typeof eLocal === "function" ? eLocal(item, index) : false;
    // =====================================================================
    // 2026-10-28 — A MARCA «local» DIZIA «cache», E APAGAVA A ESCOLHA
    // =====================================================================
    // *Era `estaLocal || isDownloaded(item)`.*
    //
    // *O `marcaDeDownload` ja' desenha **as duas** marcas:*
    //
    //     o 2.o argumento ....... a marca «local»   (arquivo em Downloads)
    //     o `isDownloaded(item)`  a marca «cache»   (dentro da propria funcao)
    //
    // ***Logo passar `isDownloaded(item)` como 2.o argumento fazia a marca «local»
    // significar «esta' no cache»*** *— *e toda faixa baixada aparecia com as duas,
    // mesmo quando o arquivo nunca foi gravado.*
    //
    // *MEDIDO:* *um download «só no cache» mostrou `cache=true local=true`, e a
    // pasta **nao** ganhou ficheiro nenhum.*
    //
    // > ***E' exactamente a informacao que o operador pediu para ver:*** *«qual
    // > esta sendo baixado local ou com cache».* *A expressao apagava-a.*
    // =====================================================================
    source.append(marcaDeDownload(item, estaLocal));
    const actions = document.createElement("div");
    actions.className = "library-row-actions";
    const play = document.createElement("button");
    play.type = "button";
    play.textContent = "Ouvir";
    play.addEventListener("click", () => playTrack(item, faixas));
    actions.append(play);

    // =======================================================================
    // O MENU DE CONTEXTO TAMBEM AQUI — o SEGUNDO caminho nao o tinha
    // =======================================================================
    // MEDIDO em 20/10, abrindo uma playlist no navegador: a linha renderizava
    // `Ouvir` e `Tirar`, e `.track-more` existia em contagem **ZERO**.
    //
    // A `makeTrackRow` (busca, historico) monta o `...` e o `contextmenu`.
    // A `listaDeFaixas` (playlist, biblioteca, curtidas) monta so os botoes
    // diretos. **Duas formas de desenhar "uma faixa com acoes", e so uma tinha
    // o menu.**
    //
    // E o MESMO padrao que este cofre ja registra tres vezes: o `fullOnly` nos
    // quatro provedores, o `206` nos dois caminhos de download, a virgula no
    // artista nos dois caminhos de import. *Corrigir um lugar e nao o outro nao
    // e meio conserto: e o mesmo defeito esperando a proxima medicao.*
    //
    // O relatorio de fontes e as acoes de fila ficam atras deste menu. Sem ele
    // aqui, o usuario que abre uma playlist — o caminho MAIS comum para ouvir —
    // nao alcanca nenhum dos dois.
    if (item.streamUrl) {
      const more = document.createElement("button");
      more.className = "track-more";
      more.type = "button";

      more.replaceChildren(iconeDeTresPontos());
      // **E o `title` responde ao RATO** - *o `aria-label` so ao leitor de ecra.*
      more.title = `Mais opções para ${item.name}`;
      more.setAttribute("aria-label", `Mais opções para ${item.name}`);
      more.addEventListener("click", (event) => openTrackMenu(event, item, faixas));
      actions.append(more);
    }
    if (reordenavel && lista?.id) {
      row.draggable = true;
      row.addEventListener("dragstart", (ev) => {
        dragIndiceOrigem = index;
        row.classList.add("is-dragging");
        try { ev.dataTransfer?.setData("text/plain", String(index)); } catch {}
      });
      row.addEventListener("dragend", () => {
        dragIndiceOrigem = -1;
        row.classList.remove("is-dragging");
        for (const r of list.querySelectorAll(".is-drop-target")) r.classList.remove("is-drop-target");
      });
      row.addEventListener("dragover", (ev) => {
        if (dragIndiceOrigem < 0 || dragIndiceOrigem === index) return;
        ev.preventDefault();
        row.classList.add("is-drop-target");
      });
      row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
      row.addEventListener("drop", (ev) => {
        ev.preventDefault();
        row.classList.remove("is-drop-target");
        const de = dragIndiceOrigem >= 0 ? dragIndiceOrigem : Number(ev.dataTransfer?.getData("text/plain"));
        dragIndiceOrigem = -1;
        if (Number.isInteger(de) && de !== index) {
          reordenarFaixaNaPlaylist(lista.id, de, index);
        }
      });

      const subirBtn = document.createElement("button");
      subirBtn.type = "button";
      subirBtn.className = "icon-button small playlist-move-btn";
      subirBtn.disabled = index === 0;
      subirBtn.setAttribute("aria-label", `Mover ${item.name} para cima`);
      subirBtn.title = "Mover para cima";
      subirBtn.replaceChildren(criarIconeSvg("0 0 16 16", ["M8 12V4", "M4.5 7.5 8 4l3.5 3.5"], { tamanho: 12 }));
      subirBtn.addEventListener("click", () => reordenarFaixaNaPlaylist(lista.id, index, index - 1));

      const descerBtn = document.createElement("button");
      descerBtn.type = "button";
      descerBtn.className = "icon-button small playlist-move-btn";
      descerBtn.disabled = index === faixas.length - 1;
      descerBtn.setAttribute("aria-label", `Mover ${item.name} para baixo`);
      descerBtn.title = "Mover para baixo";
      descerBtn.replaceChildren(criarIconeSvg("0 0 16 16", ["M8 4v8", "M4.5 8.5 8 12l3.5-3.5"], { tamanho: 12 }));
      descerBtn.addEventListener("click", () => reordenarFaixaNaPlaylist(lista.id, index, index + 1));

      actions.append(subirBtn, descerBtn);
    }
    if (remover) {
      const tirar = document.createElement("button");
      tirar.type = "button";
      tirar.textContent = "Tirar";
      tirar.addEventListener("click", () => {
        writePlaylists(removerFaixa(readPlaylists(), lista.id, item.id, item.entryId));
        renderPlaylist(lista.id);
      });
      actions.append(tirar);
    } else {
      // NAS CURTIDAS, TIRAR E DESCURTIR —“ o mesmo dado, o mesmo botao.
      const descurtir = document.createElement("button");
      descurtir.type = "button";
      descurtir.textContent = "Remover";
      descurtir.addEventListener("click", () => {
        toggleFavorite(item);
        renderPlaylist(ID_DAS_CURTIDAS);
      });
      actions.append(descurtir);
    }
    row.addEventListener("contextmenu", (event) => openTrackMenu(event, item, faixas));
    row.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a, input, select, textarea")) return;
      if (!ehViewportCelular() && evento.target.closest(".artista-clicavel")) return;
      aoTocarLinha();
    });
    row.append(number, thumbWrap, copy, source, actions);
    vincularSelecaoETecladoNaLinha(row, item, { aoTocar: aoTocarLinha, habilitado: true });
    vincularPreAquecimentoDeHover(row, item);
    aplicarEstadoVisualNaLinha(row);
    return row;
  }));
  return list;
}

/**
 * Cria uma playlist ja com esta faixa dentro, e abre.
 *
 * NAO PERGUNTA O NOME. O gesto que o usuario fez foi "guardar esta musica", e
 * nao "nomear uma lista" —“ abrir um campo de texto no meio interrompe a
 * intencao e o nome costuma vir depois, quando ele ja sabe o que a lista e.
 * O Spotify faz igual: cria "Minha playlist #1" e deixa renomear.
 *
 * O NOME PADRAO E NUMERADO porque duas listas chamadas "Nova playlist" na
 * biblioteca sao indistinguiveis —“ e o usuario tem de abrir as duas para
 * descobrir qual e qual.
 */
function criarListaCom(item) {
  const gravadas = readPlaylists();
  const quantas = gravadas.filter((p) => /^Minha playlist/.test(p.nome)).length;
  const nova = criarPlaylist(quantas ? `Minha playlist #${quantas + 1}` : "Minha playlist", gravadas);
  const comFaixa = adicionarFaixa([nova], nova.id, storeableTrack(item))[0];
  writePlaylists([...gravadas, comFaixa]);
  window.location.hash = `#/playlist/${encodeURIComponent(nova.id)}`;
  notify(`${item.name} foi para ${nova.nome}.`);
}

function renderLibrary() {
  showView("library");
  input.value = "";
  renderizarPlaylistsInteligentes();
  renderPlaylistSection();
  if (typeof carregarBibliotecaLocalPC === "function") void carregarBibliotecaLocalPC();
  // =========================================================================
  // O ROTULO DO FILTRO — escrito A CADA DESENHO, e nao so no clique
  // =========================================================================
  // **MEDIDO na tela, e o defeito era este:**
  //
  //     inicial: rotulo="Baixadas"  pressed=false
  //
  // > ***O modo era `todas`, e o botao dizia "Baixadas".***
  //
  // **A causa:** *o `textContent` so era escrito **no clique**. No primeiro
  // desenho, o botao mostrava o texto **estatico do `index.html`** — que diz
  // "Baixadas".*
  //
  // > ***E este e o TERCEIRO defeito do mesmo tipo hoje:*** *o
  // > `miniPlayerEnabled` que nasce `false`, o `?v=` que nao sobe, e agora o
  // > rotulo do filtro. **Em todos, o estado mudou e o que o usuario ve, nao.***
  //
  // **Agora o rotulo e derivado do estado, no mesmo lugar onde o estado e lido**
  // — *entao nao ha como os dois discordarem.*
  offlineFilter.textContent = ROTULO_DO_FILTRO[modoDaBiblioteca];
  offlineFilter.setAttribute("aria-pressed", String(modoDaBiblioteca !== "todas"));
  // ===========================================================================
  // O `(7)` — *o `title` diz ONDE as faixas baixadas estao*
  // ===========================================================================
  // ***O operador perguntou «como vou saber qual esta sendo baixado local ou
  // com cache» — *e a resposta mais util e no proprio botao, *porque e ele que
  // filtra.***
  //
  //     ** cache ** ....... o `CacheStorage`, e o que faz tocar sem rede
  //     ** arquivo ** ..... a pasta Downloads, e so o app desktop grava
  //
  // > ### ***"E a ponte do desktop diz se o arquivo existe: *`roquetifyDesktop`."***
  // ===========================================================================
  const temPonteDesktop = Boolean(globalThis.roquetifyDesktop?.salvarDownload);
  offlineFilter.title = temPonteDesktop
    ? `${ROTULO_DO_FILTRO[modoDaBiblioteca]} — clique para alternar. `
      + "As baixadas ficam no cache do app (tocam offline) E em arquivo na pasta Downloads."
    : `${ROTULO_DO_FILTRO[modoDaBiblioteca]} — clique para alternar. `
      + "Aqui elas ficam só no cache do app (tocam offline). "
      + "Arquivo em disco: só no app desktop.";
  // **E o aviso permanente de persistencia ja existe e ja diz a verdade** -
  // *negada a persistencia, o cache e provavel e nao garantido.*
  const savedFavorites = readFavorites();
  // =========================================================================
  // AS TRES LISTAS — e a razao de cada uma
  // =========================================================================
  // **Antes era um ternario** — *`curtidas` OU `baixadas`* — *e o padrao
  // concatenava as duas coisas.*
  //
  // > ***Agora sao tres listas distintas, e o filtro escolhe UMA.***
  //
  // **E o `filter` do padrao continua:** *uma musica curtida **e** baixada
  // aparecia **duas vezes** na lista antes desta correcao — *porque o `id` das
  // duas nao bate quando a curtida veio do YouTube e o download tem `offlineKey`.*
  const baixadas = downloadedTracks;
  const jaBaixada = (item) => baixadas.some((saved) => saved.id === item.id);
  const curtidas = savedFavorites;
  // =========================================================================
  // O `#988` — *o cruzamento e por NOME, e o nome NAO e derivavel aqui*
  // =========================================================================
  // ***MEDIDO:*** *o `nomeDeArquivo` do main **termina na extensao**, e a
  // extensao vem do **`mimeType`** — *que o renderer **nao** tem. *Logo derivar
  // o nome aqui era **adivinhar**.
  //
  // > ### ***"E o `#989`: *o nome termina em `${extensaoDe(mimeType)}` — *e o
  // > ### renderer **nao** conhece o `mimeType`."***
  //
  // > ### ***"E o `#991`: *a solucao honesta e **guardar o nome que o main
  // > ### devolveu** — *porque esse e o **unico** nome que existe no disco."***
  //
  // ***E o nome fica no `localStorage`, *ligado ao `id` da faixa:*** *e um
  // mapa `id -> nome` *— *nao uma lista paralela que pode divergir.
  // =========================================================================
  const localDaFaixa = (item, i, todos) => {
    if (todos.findIndex((outro) => outro.id === item.id) !== i) return false;
    // =======================================================================
    // O `#1659` — *a ESCRITA e a LEITURA usavam chaves DIFERENTES*
    // =======================================================================
    // ***MEDIDO nas rondas 170-172, com o mapa lido do `localStorage`:***
    //
    //     o mapa tinha ..... `{ "** deezer:3268059091 **": "Djonga - MELHOR-QUE-ONTEM [3268059091].m4a" }`
    //     a pasta tinha .... `Djonga - MELHOR-QUE-ONTEM [3268059091].m4a`   <<< ** o nome bate **
    //
    // ***E a leitura era `nomesLocais[item.id]` — *e dava `undefined`.*
    //
    // ---------------------------------------------------------------------
    // E O `#1659` — *o desencontro, numa linha*
    // ---------------------------------------------------------------------
    //     a ESCRITA (`L1049`) ... `guardarNomeLocal(** item.offlineKey ?? item.id ?? item.videoId **, …)`
    //     a LEITURA (aqui) ...... `nomesLocais[** item.id **]`
    //
    // ***E o `offlineKey` e `${playbackSource}:${id}`*** *(`offline-audio.mjs` L19)
    // — *e e por isso que o mapa tem `deezer:3268059091` *e a faixa tem `id`
    // `3268059091`.*
    //
    // > ### ***"E o `#1659`: *quando o `offlineKey` existe, *as duas chaves
    // > ### **divergem** — *e a marca **nunca** acende."***
    //
    // ---------------------------------------------------------------------
    // E A CURA E AQUI, E NAO NA ESCRITA — *e a razao e medida*
    // ---------------------------------------------------------------------
    // ***O mapa JA TEM entradas gravadas com o `offlineKey`.*** *Mudar a
    // **escrita** perdia-as; *mudar a **leitura** *— *que e esta linha* *— *
    // passa a conhecer **as duas** chaves.*
    //
    // > ### ***"E o `#1661`: *a cura **nao perde** o mapa que ja esta gravado."***
    //
    // ***E a **pasta** continua a mandar** *(a linha de baixo)*: *de nada vale
    // a chave casar se o ficheiro ja nao estiver la.*
    // =======================================================================
    const nome = nomesLocais[item.id] ?? nomesLocais[item.offlineKey ?? ""];
    if (!nome) return false;
    // ***E a pasta e a verdade final:*** *se o ficheiro ja nao esta la, *a
    // marca cai *— *mesmo que o nome esteja guardado.
    if (nomesNaPasta.length && !nomesNaPasta.includes(nome)) return false;
    return true;
  };
  const favorites = estaNoModoBaixadasLocal()
    ? [...curtidas, ...baixadas].filter(localDaFaixa)
    : estaNoModoBaixadasNuvem()
      ? baixadas
      : modoDaBiblioteca === "curtidas"
        ? curtidas
        : [...curtidas, ...baixadas.filter((saved) => !curtidas.some((item) => item.id === saved.id))];
  const normalizedQuery = normalizeText(libraryQuery);
  const visibleFavorites = favorites
    .filter((item) => !normalizedQuery || normalizeText(`${item.name} ${item.creator} ${item.sourceLabel ?? ""}`).includes(normalizedQuery))
    .sort((left, right) => {
      if (librarySortMode === "title") return left.name.localeCompare(right.name, "pt-BR", { sensitivity: "base" });
      if (librarySortMode === "artist") return left.creator.localeCompare(right.creator, "pt-BR", { sensitivity: "base" });
      return 0;
    });
  visiblePlayableTracks = visibleFavorites.filter((item) => item.streamUrl);
  favoriteCount.textContent = String(savedFavorites.length);
  // =========================================================================
  // O RESUMO DIZ A COMPOSICAO — e nao so o total
  // =========================================================================
  // **Antes:** *"N faixas salvas neste dispositivo."* — *um numero so, e ele
  // **nao dizia** quantas dessas estao no disco.*
  //
  // > ***Medir a composicao e o que responde "o que junta o que" sem abrir a
  // > lista.***
  const quantasBaixadas = baixadas.length;
  librarySummary.textContent = favorites.length
    ? `${favorites.length} ${favorites.length === 1 ? "faixa" : "faixas"}` +
      (modoDaBiblioteca === "todas" && quantasBaixadas
        ? `, ${quantasBaixadas} ${quantasBaixadas === 1 ? "baixada" : "baixadas"}`
        : "") +
      ` neste dispositivo.`
    : "Nenhuma faixa salva.";
  // =========================================================================
  // A FAMILIA B — *os QUATRO textos, *e o `#975`: eram quatro literais*
  // =========================================================================
  // ***E cada um diz agora **coisa diferente**, porque os dois modos novos sao
  // coisas diferentes:*** *«local» e o **arquivo** na pasta; *«em nuvem» e o
  // **cache**, *para ouvir sem conexao.*
  //
  // > ### ***"E o `#979`: *antes, os dois textos diziam «Downloads disponiveis
  // > ### sem conexao» *— *o que e verdade para a **nuvem** e **meia-verdade**
  // > ### para o local: *o arquivo esta no disco, *e toca **mesmo** sem o app."***
  // =========================================================================
  sourceStatus.textContent = estaNoModoBaixadasLocal()
    ? "Arquivos gravados na pasta Downloads."
    : estaNoModoBaixadasNuvem()
      ? "Downloads disponíveis sem conexão."
      : modoDaBiblioteca === "curtidas"
        ? "Somente as músicas curtidas."
        : "Biblioteca armazenada somente neste dispositivo.";
  if (!favorites.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = estaNoModoBaixadasLocal()
      ? "Nenhum arquivo na pasta ainda."
      : estaNoModoBaixadasNuvem()
        ? "Nenhum download ainda."
        : modoDaBiblioteca === "curtidas"
          ? "Nenhuma música curtida ainda."
          : "Sua biblioteca está vazia.";
    const hint = document.createElement("p");
    hint.textContent = estaNoModoBaixadasLocal()
      ? "No menu de uma faixa, use Salvar arquivo para gravar o mp3 na pasta Downloads."
      : estaNoModoBaixadasNuvem()
        ? "No menu de uma faixa, escolha Baixar para ouvir offline."
        : modoDaBiblioteca === "curtidas"
          ? "Toque no coração de uma faixa para ela aparecer aqui."
          : "Salve uma faixa na busca ou na rotação semanal. Ela aparecerá aqui.";
    empty.append(title, hint);
    libraryContent.replaceChildren(empty);
    return;
  }
  if (!visibleFavorites.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "Nenhuma faixa encontrada.";
    const hint = document.createElement("p");
    hint.textContent = "Tente outro título, artista ou fonte.";
    empty.append(title, hint);
    libraryContent.replaceChildren(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = `library-list${libraryView === "grid" ? " is-grid" : ""}`;
  list.append(...visibleFavorites.map((item, index) => {
    const row = document.createElement("article");
    row.className = "library-row";
    row.dataset.itemId = item.id ?? "";
    registarItens([item]);
    const aoTocarLinha = () => playTrack(item, visibleFavorites);
    const number = document.createElement("span");
    number.textContent = String(index + 1).padStart(2, "0");
    number.addEventListener("click", (ev) => {
      ev.stopPropagation();
      selecionarLinhaDeFaixa(row, item.id);
      acionarToqueOuPausaDaLinha(item, aoTocarLinha);
    });
    const image = document.createElement("img");
    aplicarCapa(image, item.artworkUrl, item);
    image.alt = "";
    const thumbWrap = montarMiniaturaDeFaixa(image, item, row, {
      aoTocar: aoTocarLinha,
      habilitado: true,
    });
    const copy = document.createElement("div");
    copy.className = "library-row-copy";
    const title = document.createElement("strong");
    title.textContent = item.name;
    const artist = document.createElement("span");
    artist.textContent = item.creator;
    copy.append(title, artist);
    const source = document.createElement("span");
    source.className = "library-row-source";
    source.textContent = sourceBadge(item);
    if (isPreviewOnly(item)) {
      source.classList.add("library-row-source--preview");
      source.title = `Amostra de ${previewSecondsFor(item)}s — esta fonte não libera a faixa completa`;
    }
    // =======================================================================
    // O `#1697` — *e o comentario dizia que o `localDaFaixa` NAO ALCANCA*
    // =======================================================================
    // ***O comentario anterior, aqui mesmo:***
    //
    // > ***«E aqui o `localDaFaixa` **nao alcanca**: *ele vive no
    // > `renderLibrary`. *Logo esta linha — *a da busca e do historico —
    // > *mostra so a **cache**, *e **diz isso**: *nao inventa um «local» que
    // > nao pode saber.»***
    //
    // ***E o comentario estava ERRADO.*** *MEDIDO na ronda 181:*
    //
    //     o `localDaFaixa` e definido no ** `L3341` ** *— *dentro do `renderLibrary` (`L3264`)
    //     e esta linha e a ** `L3501` ** *— *na **MESMA** funcao, *cento e sessenta linhas abaixo
    //
    // > ### ***"E o `#1698`: *ele **alcanca** — *e o comentario afirmava que
    // > ### nao. *E o `#176` pela **vigesima-terceira** vez: *a peca esta ao
    // > ### alcance, *e a nota diz o contrario."***
    //
    // > ### ***"E o `#1699`: *e e a **terceira** vez nesta frente que um
    // > ### comentario me enganou: *o `L3139` prometia o veredito e passava o
    // > ### `jaBaixada`; *e este dizia que nao alcancava — *e alcanca."***
    //
    // ***E a cura e a que o `#447` sempre pediu:*** *um sitio so a **saber**
    // (`localDaFaixa`), *e os desenhos a **perguntar**.
    //
    // ***O `jaBaixada` entrava como RECURSO*** *— e o comentário estava
    // convencido de que era o certo:*
    //
    //     «porque o cache também é verdade, *e uma faixa pode levar as duas marcas»*
    //
    // ***A intenção está certa; o resultado é o oposto.*** *Ao juntar os dois num
    // só argumento, as **duas** marcas passam a significar a mesma coisa — *e a
    // faixa «só no cache» aparece marcada «local».*
    //
    // *MEDIDO em 2026-10-28:* *um download «só no cache» deu `cache=true
    // local=true`, e a pasta **não** ganhou ficheiro nenhum.*
    //
    // ***A marca «cache» já é desenhada dentro do `marcaDeDownload`*** *— *pelo
    // `isDownloaded(item)`. O segundo argumento é **só** o «local».*
    // =======================================================================
    source.append(marcaDeDownload(item,
      localDaFaixa(item, index, visibleFavorites)));
    const actions = document.createElement("div");
    actions.className = "library-row-actions";
    const play = document.createElement("button");
    play.type = "button";
    play.textContent = "Ouvir";
    play.addEventListener("click", () => playTrack(item, visibleFavorites));
    const remove = document.createElement("button");
    remove.type = "button";
    const removeDownload = estaNoModoBaixadas() || !isFavorite(item.id);
    remove.textContent = removeDownload ? "Remover download" : "Remover";
    remove.addEventListener("click", () => removeDownload ? downloadTrack(item) : toggleFavorite(item));
    actions.append(play, remove);

    // =======================================================================
    // O TERCEIRO CAMINHO — e este so abria por CLIQUE-DIREITO
    // =======================================================================
    // MEDIDO com o app no navegador:
    //
    //     biblioteca  linhas=2  botoes .track-more=0
    //     playlist    linhas=4  botoes .track-more=2   -> abre
    //     historico   linhas=6  botoes .track-more=4
    //
    // Esta linha tinha `contextmenu` no `row` e **nenhum botao**. E
    // **clique-direito nao existe em celular nem em toque.**
    //
    // No desktop a linha funcionava com mouse. **No Android o menu seria
    // inalcancavel** — e com ele o relatorio de fontes, "tocar a seguir",
    // "tocar agora" e "baixar".
    //
    // E o TERCEIRO caminho com o mesmo defeito, depois da busca e da playlist.
    // **Tres funcoes desenham "uma faixa com acoes", e cada uma faz de um
    // jeito** — que e exatamente como o defeito sobrevive a tres rodadas de
    // correcao.
    //
    // O `contextmenu` CONTINUA: no desktop, clique-direito e o gesto esperado,
    // e tirar seria trocar um atalho por uma obrigacao de mirar no botao.
    if (item.streamUrl) {
      const more = document.createElement("button");
      more.className = "track-more";
      more.type = "button";

      more.replaceChildren(iconeDeTresPontos());
      // **E o `title` responde ao RATO** - *o `aria-label` so ao leitor de ecra.*
      more.title = `Mais opções para ${item.name}`;
      more.setAttribute("aria-label", `Mais opções para ${item.name}`);
      more.addEventListener("click", (event) => openTrackMenu(event, item, visibleFavorites));
      actions.append(more);
    }
    row.addEventListener("contextmenu", (event) => openTrackMenu(event, item, visibleFavorites));
    row.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a, input, select, textarea")) return;
      if (!ehViewportCelular() && evento.target.closest(".artista-clicavel")) return;
      aoTocarLinha();
    });
    row.append(number, thumbWrap, copy, source, actions);
    vincularSelecaoETecladoNaLinha(row, item, { aoTocar: aoTocarLinha, habilitado: true });
    vincularPreAquecimentoDeHover(row, item);
    aplicarEstadoVisualNaLinha(row);
    return row;
  }));
  libraryContent.replaceChildren(list);
  atualizarSpotlightTocando();
}

/**
 * O painel de stats do historico.
 *
 * Deliberadamente SOBRE a lista, e nao numa tela propria: a pergunta "qual eu
 * mais ouvi" nasce de olhar o historico. Separar em outra rota obrigaria o
 * usuario a saber que ela existe.
 *
 * O QUE ESTE PAINEL NAO MOSTRA, e nao e esquecimento: **minutos ouvidos**.
 * O historico registra que a faixa TOCOU, nao por quanto tempo. Estimar pela
 * duracao daria "40 horas" para quem pulou 400 musicas no primeiro minuto de
 * cada uma — e um numero inventado e pior que numero nenhum.
 */
function montarStatsDoHistorico(resumo, top, artistas, itensBrutos = []) {
  const bloco = document.createElement("section");
  bloco.className = "history-stats";

  const titulo = document.createElement("h2");
  titulo.textContent = "O que voce mais ouviu";
  bloco.append(titulo);

  // O periodo vem do PROPRIO historico, nao de um contador paralelo. Se o
  // usuario limpar o historico, o periodo some junto.
  const periodo = document.createElement("p");
  periodo.className = "history-stats-resumo";
  const fmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
  // =========================================================================
  // O `#115` — *o `RangeError: Invalid time value` que ainda acontecia*
  // =========================================================================
  // ***MEDIDO em 23/10/2026, com `sondas/a-pagina-carrega-sem-excecao.py`:***
  //
  //     ** 2 EXCECAO(OES) ao carregar: RangeError: Invalid time value **
  //
  // ***E a causa e o `&&` da linha de baixo.*** *Ele testa se os campos
  // **existem** — *e nao se sao **datas validas**.*
  //
  //     resumo.desde && resumo.ate      <<< existe? SIM
  //     fmt.format(new Date(resumo.desde))   <<< ** e LANCA **
  //
  // > ### ***"E o `app.js` **ja tinha** a resposta — *a `entradaComDataValida`
  // > ### existe exactamente para isto, *e o comentario dela diz por que:"***
  // >
  // > ### ***"«`new Date(x).toISOString()` e `Intl.format(x)` **LANÇAM** com
  // > ### data invalida.»***
  //
  // ***Logo a correccao **nao** inventa guarda nova: *usa a que ja existe.***
  //
  // **E o `resumo.desde` vem do historico** — *que pode ter sido escrito por
  // outra versao, *restaurado de backup, *ou gravado a meio de um `beforeunload`.*
  // *E o mesmo padrao do `sanearPlaylists`: **ler sem conferir transforma dado
  // estranho em defeito de tela.***
  // =========================================================================
  const desde = entradaComDataValida(resumo.desde);
  const ate = entradaComDataValida(resumo.ate);
  periodo.textContent = desde && ate
    ? `${resumo.reproducoes} reproducoes de ${resumo.faixasDistintas} faixas`
      + ` distintas, entre ${fmt.format(desde)} e ${fmt.format(ate)}.`
    : `${resumo.reproducoes} reproducoes de ${resumo.faixasDistintas} faixas distintas.`;
  if (resumo.truncado) {
    periodo.textContent += " A contagem considera as ultimas 5000 reproducoes.";
  }
  bloco.append(periodo);

  const perfil = perfilDeEscuta(Array.isArray(itensBrutos) ? itensBrutos : []);
  if (perfil.totalReproducoes > 0) {
    const gradeResumo = document.createElement("div");
    gradeResumo.className = "stats-resumo-grid";
    const cartoes = [
      { label: "Reproduções", valor: String(perfil.totalReproducoes), sub: `${perfil.faixasUnicas} faixas únicas` },
      { label: "Diversidade", valor: `${perfil.diversidadePct}%`, sub: `${perfil.artistasUnicos} artistas distintos` },
      {
        label: "Turno favorito",
        valor: perfil.turnoDominante?.rotulo ?? "Em formação",
        sub: perfil.turnoDominante?.faixaHorario ?? "Continue ouvindo",
      },
      {
        label: "Fonte líder",
        valor: perfil.topFontes[0]?.fonte ?? "Local",
        sub: perfil.topFontes[0] ? `${perfil.topFontes[0].percentual}% das reproduções` : "Neste dispositivo",
      },
    ];
    for (const c of cartoes) {
      const card = document.createElement("article");
      card.className = "stats-cartao";
      const lbl = document.createElement("span");
      lbl.className = "stats-cartao-label";
      lbl.textContent = c.label;
      const val = document.createElement("strong");
      val.className = "stats-cartao-valor";
      val.textContent = c.valor;
      const sub = document.createElement("small");
      sub.className = "stats-cartao-sub";
      sub.textContent = c.sub;
      card.append(lbl, val, sub);
      gradeResumo.append(card);
    }
    bloco.append(gradeResumo);

    if (perfil.topArtistas.length > 0) {
      const barrasBloco = document.createElement("div");
      barrasBloco.className = "stats-barras-bloco";
      for (const a of perfil.topArtistas) {
        const linha = document.createElement("div");
        linha.className = "stats-barra-item";
        const topo = document.createElement("div");
        topo.className = "stats-barra-topo";
        const nome = document.createElement("span");
        nome.textContent = a.artista;
        const cont = document.createElement("strong");
        cont.textContent = a.contagem === 1 ? "1 vez" : `${a.contagem} vezes`;
        topo.append(nome, cont);
        const trilha = document.createElement("div");
        trilha.className = "stats-barra-trilha";
        const fill = document.createElement("div");
        fill.className = "stats-barra-preenchimento";
        fill.style.setProperty("--pct", `${Math.max(4, Math.min(100, a.percentualRelativo))}%`);
        trilha.append(fill);
        linha.append(topo, trilha);
        barrasBloco.append(linha);
      }
      bloco.append(barrasBloco);
    }
  }

  const colunas = document.createElement("div");
  colunas.className = "history-stats-colunas";
  colunas.append(
    listaDeStats("Faixas mais ouvidas", top.map((t) => ({ nome: t.exemplo?.name ?? "sem titulo", contagem: t.contagem }))),
    listaDeStats("Artistas mais ouvidos", artistas.map((a) => ({ nome: a.nome, contagem: a.contagem }))),
  );
  bloco.append(colunas);
  return bloco;
}

/** Uma coluna do painel: nome + contagem, com numeros tabulares. */
function listaDeStats(tituloTexto, linhas) {
  const coluna = document.createElement("div");
  const titulo = document.createElement("h3");
  titulo.textContent = tituloTexto;
  coluna.append(titulo);

  const lista = document.createElement("ol");
  lista.className = "history-stats-lista";
  for (const linha of linhas) {
    const item = document.createElement("li");
    const nome = document.createElement("span");
    nome.textContent = linha.nome;
    const contagem = document.createElement("b");
    contagem.textContent = String(linha.contagem);
    // *2026-10-27 - o numero ganha NOME:* *«Eu — 1» lia-se como uma
    // posicao; passa a dizer o que e — *vezes que tocou.*
    const vezes = linha.contagem === 1 ? "1 vez" : linha.contagem + " vezes";
    contagem.title = vezes;
    contagem.setAttribute("aria-label", vezes);
    item.append(nome, contagem);
    lista.append(item);
  }
  coluna.append(lista);
  return coluna;
}


function renderHistory() {
  showView("history");
  input.value = "";
  const items = readPlaybackHistory();
  const tracks = items.map(({ playedAt, ...track }) => track).filter((item) => item.streamUrl);
  visiblePlayableTracks = tracks;
  // =========================================================================
  // ***A MENSAGEM DE «VAZIO» APARECIA TRES VEZES NO MESMO ECRÃ.***
  // =========================================================================
  // *MEDIDO no S8+ a 2026-11-11, ecrã «Recentes» com histórico limpo:*
  //
  //     REPRODUÇÃO NESTE COMPUTADOR
  //     Recentes
  //     Nenhuma faixa reproduzida.            <<< 1ª (este `historySummary`)
  //
  //     Você ainda não ouviu nenhuma faixa.   <<< 2ª (o `h2` do empty-state)
  //     A reprodução recente aparecerá aqui…  <<< 3ª (o `p` do empty-state)
  //
  // *Tres frases a dizer a mesma coisa. `ui-ux-pro-max` §8 `empty-states`:
  // «helpful message AND action» — **uma** de cada, nao tres repeticoes.*
  //
  // *Cura: com o historico vazio o `historySummary` **cala-se** e o card fala.
  // Com historico, ele conta o numero e o card nao existe.*
  // =========================================================================
  historySummary.textContent = items.length
    ? `${items.length} ${items.length === 1 ? "reprodução registrada" : "reproduções registradas"} neste dispositivo.`
    : "";
  historySummary.hidden = items.length === 0;

  // =========================================================================
  // AS STATS — agregacao sobre o historico que ja existe
  // =========================================================================
  // A pergunta "qual eu mais ouvi?" nao tem resposta numa lista linear. O
  // modulo agrega o que JA esta gravado: nao coleta nada novo, nao envia nada.
  //
  // O BLOCO SO APARECE COM VOLUME. Com duas ou tres reproducoes, "mais
  // ouvidas" e um numero sem significado — e um painel de estatisticas sobre
  // tres cliques passa a impressao de que o app mede mais do que mede.
  const resumo = resumoDoHistorico(items);
  const top = maisOuvidas(items, { limite: 5 });
  const artistas = artistasMaisOuvidos(items, { limite: 5 });
  historyStats.replaceChildren(
    ...(resumo.reproducoes >= 1 && top.length
      ? [montarStatsDoHistorico(resumo, top, artistas, items)]
      : []),
  );

  clearHistory.hidden = items.length === 0;
  sourceStatus.textContent = "Histórico armazenado somente neste dispositivo.";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "Você ainda não ouviu nenhuma faixa.";
    const hint = document.createElement("p");
    hint.textContent = "A reprodução recente aparecerá aqui e poderá ser retomada com um clique.";
    empty.append(title, hint);
    historyContent.replaceChildren(empty);
    return;
  }
  const list = document.createElement("div");
  list.className = "track-list history-list";
  list.append(...items.map((entry, index) => {
    const row = makeTrackRow(entry, index);
    const played = document.createElement("time");
    played.className = "played-at";

    // =====================================================================
    // A GUARDA DE DATA — dentro do map, por entrada
    // =====================================================================
    // MEDIDO em 20/10, com o historico semeado e a tela aberta:
    //
    //     RangeError: Invalid time value
    //     at renderHistory
    //
    // Duas linhas lancavam: `new Date(x).toISOString()` e `Intl.format(x)`.
    // As duas ESTOURAM com data invalida — elas nao devolvem string vazia.
    //
    // POR QUE ISTO NAO E CASO FORCADO: `playedAt` invalido ou ausente chega
    // por caminhos reais — historico restaurado de versao anterior com outro
    // formato de campo, backup de outro dispositivo, gravacao interrompida
    // pelo `beforeunload`.
    //
    // E O EFEITO NAO E UMA LINHA FEIA: o `.map()` lança no meio, e a tela de
    // Historico **nao renderiza nada** — nem as entradas boas, nem os botoes.
    // **Uma entrada ruim apagava a tela inteira.**
    //
    // A GUARDA E POR ENTRADA, e nao uma vez antes do map: com a validacao
    // fora, uma unica entrada ruim bastaria para descartar as outras.
    const dataValida = entradaComDataValida(entry.playedAt);
    if (dataValida) {
      played.dateTime = dataValida.toISOString();
      played.textContent = new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
      }).format(dataValida);
    } else {
      // Deixar a celula vazia faria a linha parecer truncada. Dizer que a data
      // e desconhecida e honesto — e diagnostica a origem do problema.
      played.textContent = "data desconhecida";
    }
    row.querySelector(".track-source")?.replaceWith(played);
    return row;
  }));
  historyContent.replaceChildren(list);
  updateFavoriteUI();
  atualizarSpotlightTocando();
}

function collectionSkeleton() {
  const wrapper = document.createElement("div");
  wrapper.className = "collection-skeleton";
  wrapper.innerHTML = '<div class="skeleton collection-skeleton-art"></div><div class="skeleton collection-skeleton-copy"></div><div class="skeleton collection-skeleton-list"></div>';
  return wrapper;
}

async function renderCollection(route) {
  showView("collection");
  input.value = "";
  visiblePlayableTracks = [];
  collectionRequest?.abort();
  collectionRequest = new AbortController();
  collectionContent.replaceChildren(collectionSkeleton());
  sourceStatus.textContent = "Carregando coleção pública…";
  try {
    const response = await fetch(`/api/music-collection?type=${encodeURIComponent(route.type)}&id=${encodeURIComponent(route.id)}`, {
      signal: collectionRequest.signal,
      headers: { accept: "application/json" }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Coleção indisponível");
    const remembered = collectionMemory.get(`${route.type}:${route.id}`);
    const collection = data.collection ?? remembered;
    const tracks = (data.tracks ?? []).filter((item) => item.streamUrl);
    const provedorReal = String(
      data.provider
      || collection?.sourceLabel
      || (collection?.source ? NOME_DA_FONTE[String(collection.source).toLowerCase()] : "")
      || tracks[0]?.sourceLabel
      || "Catálogo público"
    );
    visiblePlayableTracks = tracks;
    const fragment = document.createDocumentFragment();
    const hero = document.createElement("header");
    hero.className = "collection-hero";
    hero.append(artworkFor(collection ?? { name: "Coleção", artworkUrl: "" }, "collection-art"));
    const copy = document.createElement("div");
    copy.className = "collection-hero-copy";
    const type = document.createElement("span");
    type.textContent = `${CATEGORY_LABELS[route.type] ?? "Coleção"} · ${provedorReal}`;
    const title = document.createElement("h1");
    title.id = "collection-title";
    title.textContent = collection?.name ?? "Coleção";
    const creator = document.createElement("p");
    const criadorTexto = collection?.creator && collection.creator !== collection?.name
      ? collection.creator
      : provedorReal;
    creator.textContent = `${criadorTexto} · ${tracks.length} ${tracks.length === 1 ? "faixa" : "faixas"}`;
    copy.append(type, title, creator);
    hero.append(copy);
    fragment.append(hero);
    const toolbar = document.createElement("div");
    toolbar.className = "collection-toolbar";
    const play = document.createElement("button");
    play.className = "collection-play";
    play.type = "button";
    play.replaceChildren(criarIconeSvg("0 0 24 24", ["m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"], { tamanho: 22, contorno: false }));
    play.setAttribute("aria-label", "Reproduzir coleção");
    play.disabled = !tracks.length;
    play.addEventListener("click", () => tracks[0] && playTrack(tracks[0], tracks));
    toolbar.append(play);

    if (tracks.length) {
      const btnAleatorio = document.createElement("button");
      btnAleatorio.className = "secondary-button";
      btnAleatorio.type = "button";
      btnAleatorio.textContent = "Aleatório";
      btnAleatorio.addEventListener("click", () => {
        const res = embaralharFilaPreservandoAtual(tracks, -1);
        const listaEmb = res.filaEmbaralhada.length ? res.filaEmbaralhada : tracks;
        if (listaEmb[0]) playTrack(listaEmb[0], listaEmb);
      });

      const btnSalvarPlaylist = document.createElement("button");
      btnSalvarPlaylist.className = "secondary-button";
      btnSalvarPlaylist.type = "button";
      btnSalvarPlaylist.textContent = "Salvar como playlist";
      btnSalvarPlaylist.addEventListener("click", () => {
        let atuais = readPlaylists();
        const nova = criarPlaylist(collection?.name || "Coleção salva", atuais);
        atuais = [...atuais, nova];
        for (const t of tracks) {
          atuais = adicionarFaixa(atuais, nova.id, storeableTrack(t));
        }
        writePlaylists(atuais);
        renderPlaylistSection();
        renderSidebarPlaylists();
        notify(`Playlist "${nova.nome}" criada com ${tracks.length} faixas.`);
      });

      const btnBaixarCol = document.createElement("button");
      btnBaixarCol.className = "secondary-button";
      btnBaixarCol.type = "button";
      btnBaixarCol.textContent = "Baixar coleção";
      const statusCol = document.createElement("span");
      statusCol.className = "collection-download-status";
      statusCol.setAttribute("role", "status");
      statusCol.setAttribute("aria-live", "polite");
      btnBaixarCol.addEventListener("click", () => {
        void iniciarOuCancelarDownloadEmLote(tracks, {
          statusEl: statusCol,
          botaoEl: btnBaixarCol,
          rotuloPadrao: "Baixar coleção",
          nomeLista: collection?.name || "coleção",
        });
      });

      toolbar.append(btnAleatorio, btnSalvarPlaylist, btnBaixarCol, statusCol);
    }
    if (collection?.externalUrl) toolbar.append(createExternalLink(collection));
    fragment.append(toolbar);
    const section = document.createElement("section");
    section.className = "collection-tracks";
    section.append(makeHeading("Faixas", tracks.length));
    const list = document.createElement("div");
    list.className = "track-list";
    if (tracks.length) list.append(...tracks.map(makeTrackRow));
    else {
      const empty = document.createElement("div");
      empty.className = "empty-state compact-empty";
      const h2v = document.createElement("h2");
      h2v.textContent = "Nenhuma faixa pública disponível.";
      const pv = document.createElement("p");
      pv.textContent = "Esta coleção não informou faixas reproduzíveis.";
      empty.append(h2v, pv);
      list.append(empty);
    }
    section.append(list);
    fragment.append(section);

    const albums = Array.isArray(data.albums) ? data.albums.filter((a) => a?.name) : [];
    if (albums.length) {
      const secAlb = document.createElement("section");
      secAlb.className = "collection-albums result-section";
      secAlb.append(makeHeading("Álbuns & Singles", albums.length));
      const gridAlb = document.createElement("div");
      gridAlb.className = "result-grid";
      for (const alb of albums.slice(0, 16)) {
        const albItem = {
          ...alb,
          type: "albums",
          remoteId: alb.remoteId || alb.id,
          creator: alb.creator || collection?.name || provedorReal,
        };
        const card = document.createElement("article");
        card.className = "result-card";
        card.append(artworkFor(albItem));
        const cp = document.createElement("div");
        cp.className = "card-copy";
        const st = document.createElement("strong");
        st.textContent = albItem.name;
        const sp = document.createElement("span");
        const ano = alb.releaseDate ? String(alb.releaseDate).slice(0, 4) : "";
        const tipoAlb = alb.recordType === "single" ? "Single" : "Álbum";
        sp.textContent = [tipoAlb, ano].filter(Boolean).join(" · ");
        cp.append(st, sp);
        card.append(cp);
        card.addEventListener("click", () => {
          if (albItem.remoteId) navigateCollection(albItem);
          else navigateSearch(`${albItem.name} ${albItem.creator}`, "albums");
        });
        gridAlb.append(card);
      }
      secAlb.append(gridAlb);
      fragment.append(secAlb);
    }

    const related = Array.isArray(data.related) ? data.related.filter((r) => r?.name) : [];
    if (related.length) {
      const secRel = document.createElement("section");
      secRel.className = "collection-related result-section";
      secRel.append(makeHeading("Artistas Parecidos", related.length));
      const gridRel = document.createElement("div");
      gridRel.className = "result-grid";
      for (const rel of related.slice(0, 12)) {
        const relItem = {
          ...rel,
          type: "artists",
          remoteId: rel.remoteId || rel.id,
          creator: rel.name,
        };
        const card = document.createElement("article");
        card.className = "result-card";
        card.append(artworkFor(relItem));
        const cp = document.createElement("div");
        cp.className = "card-copy";
        const st = document.createElement("strong");
        st.textContent = relItem.name;
        const sp = document.createElement("span");
        sp.textContent = Number(rel.fans) > 0
          ? `${Number(rel.fans).toLocaleString("pt-BR")} fãs`
          : "Artista parecido";
        cp.append(st, sp);
        card.append(cp);
        card.addEventListener("click", () => {
          if (relItem.remoteId) navigateCollection(relItem);
          else navigateSearch(relItem.name, "artists");
        });
        gridRel.append(card);
      }
      secRel.append(gridRel);
      fragment.append(secRel);
    }

    collectionContent.replaceChildren(fragment);
    sourceStatus.textContent = `Coleção pública carregada por ${provedorReal}.`;
    // O `#116` — *o `”` era um `"` mal codificado, colado ao travessao.*
    document.title = `${collection?.name ?? "Coleção"} — Roquetify`;
    updateFavoriteUI();
    atualizarSpotlightTocando();
  } catch (error) {
    if (error.name === "AbortError") return;
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "A coleção não carregou.";
    const message = document.createElement("p");
    message.textContent = String(error.message || "Tente novamente.");
    empty.append(title, message);
    collectionContent.replaceChildren(empty);
    sourceStatus.textContent = "A coleção pública está indisponível.";
  }
}

// ===========================================================================
// O «QUISESTE DIZER?» — e por que a tolerancia NAO esta na pontuacao
// ===========================================================================
// ***O defeito, com as palavras do operador:***
//
// > ***"ALGUMAS MUSICAS FAMOSAS TAMBEM POR TEREM ALGUM ERRO DE SEARCH NO NOME
// > NAO APARECEM exemplo crazy diamond do pink floyd se colocar alguma parte do
// > titulo da musica errada aparecem outras"***
//
// ---------------------------------------------------------------------------
// E A PRIMEIRA VIA FOI MEDIDA E RECUSADA
// ---------------------------------------------------------------------------
// ***Tolerar erros por DISTANCIA DE EDICAO, dentro da pontuacao.***
//
// ***MEDIDO em 22/10/2026, com vinte pares reais (`sondas/a-tolerancia-e-o-limiar.mjs`):***
//
//     o MENOR dos que DEVEM casar ....... "floid"/"floyd" ... **0.800**
//     o MAIOR dos que NAO devem casar ... "beatles"/"beetles"  **0.857**
//
// > ### ***"Uma tolerancia por distancia aceita o INSETO e recusa o erro do
// > ### OPERADOR — exactamente ao contrario."***
//
// ***E o `beatles`/`beetles` e o caso que o `rank.mjs` ja documenta e ja tem
// teste: nao se pode estragar.***
//
// ---------------------------------------------------------------------------
// E A VIA QUE FICOU USA UMA COISA QUE SO O CATALOGO TEM
// ---------------------------------------------------------------------------
// ***Se o utilizador escreveu `floid` e o catalogo tem `floyd`, a palavra
// `floid` NAO EXISTE EM LADO NENHUM — e isso e um SINAL, e nao um erro a adivinhar.***
//
// > ### ***"Nao se adivinha a grafia: pergunta-se ao catalogo."***
//
// ***E o catalogo vem do `result`, que esta aqui. Por isso a sugestao vive
// aqui, e nao no `rank.mjs`.***
//
// ---------------------------------------------------------------------------
// E QUANDO ELA APARECE — os tres degraus
// ---------------------------------------------------------------------------
//     1. a busca foi FRACA      - *com resultado bom, sugerir seria ruido*
//     2. ha uma palavra que nao existe no catalogo
//     3. e o candidato esta a distancia 1
//
// > ***"A correccao e CONFIRMADA pelo utilizador, e nao aplicada em silencio."***
// ===========================================================================
function oferecerCorrecaoDeGrafia(route, result) {
  // **So na busca, e so com uma consulta.**
  if (route?.view !== "search" || !route.query) return;

  // -------------------------------------------------------------------------
  // 1. O CATALOGO — e ele ja esta no `result`
  // -------------------------------------------------------------------------
  // ***O `mergeSearchResults` devolve `allItems`:*** *tudo o que voltou, antes
  // do corte por pagina. E e esse o dicionario.*
  //
  // ***Nada foi inventado para isto.***
  const catalogo = result?.allItems ?? result?.items ?? [];
  if (!catalogo.length) return;

  // -------------------------------------------------------------------------
  // 2. E A SUGESTAO — *que so existe se uma palavra da consulta NAO existir no catalogo*
  // -------------------------------------------------------------------------
  // ***Nao preciso de julgar se a busca foi «boa».*** *O sinal e o proprio
  // defeito: uma palavra que o catalogo nao conhece.*
  //
  // > ***"Nao se adivinha a grafia: pergunta-se ao catalogo."***
  //
  // ***E por isso o `total === 0` NAO e o gatilho:*** *o operador disse que
  // «aparecem OUTRAS» — *ou seja, voltam resultados, e sao os errados.*
  const sugestao = sugerirCorrecao(route.query, catalogo);
  if (!sugestao) return;

  // **E ela entra no TOPO dos resultados**, antes de tudo.
  const caixa = document.createElement("div");
  caixa.className = "sugestao-de-grafia";

  const frase = document.createElement("span");
  frase.textContent = `Quiseste dizer `;

  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "text-button";
  botao.textContent = `“${sugestao.corrigida}”`;
  botao.title = `Buscar por “${sugestao.corrigida}”`;
  botao.addEventListener("click", () => {
    // =========================================================================
    // 2026-10-30 — ***A ROTA ESTAVA MAL FORMADA. *Era isto que mandava para a Home.***
    // =========================================================================
    // ***O operador:*** ***«quando escrevemos um nome de cantor famoso errado o
    // app diz "quiseste dizer", e ai aparece a correção; *quando clicamos para
    // corrigir o nome ele volta pro home sem pesquisar».***
    //
    // ***A linha era esta:***
    //
    //     location.hash = `#/search?q=${…}`;
    //                       ^ ***`?q=`*** — *e o router NAO le^ assim*
    //
    // *E o `parseRoute` (`L4277`) diz tudo:*
    //
    //     const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    //     if (parts[0] === "search") { query: decodeURIComponent(parts[1] ?? ""), … }
    //     return { view: "home", … }        <- ***o que acontecia***
    //
    // ***`"search?q=Nirvana".split("/")` da `["search?q=Nirvana"]`** *— *um
    // elemento so'.* *Logo `parts[0]` **nao e'** `"search"`, cai no `return` do
    // fim, e o `view` fica **`"home"`**.
    //
    // > ### ***«A rota desta app e' `#/search/<texto>`, e nao `#/search?q=<texto>`.
    // > ### *O `?q=` e' o formato de uma **query string de URL**, que este router
    // > ### nunca leu.»***
    //
    // *E o `encodeURIComponent` e' o par certo do `decodeURIComponent(parts[1])`
    // que o router usa.* *Uma `/` no nome vira `%2F`, e o `split("/")` ja' nao a
    // parte — *logo nao ha' um segundo defeito escondido atras deste.*
    location.hash = `#/search/${encodeURIComponent(sugestao.corrigida)}`;
  });

  const fim = document.createElement("span");
  fim.textContent = "?";

  caixa.append(frase, botao, fim);
  resultsContent.prepend(caixa);
}

// ***E O `async` QUE EU TIREI SEM VER*** — *o `edit` usou este cabecalho como
// *ancora, e a ancora levava o `async` dentro.*
//
// > ***"Medir a RELACAO entre o backup e o actual"*** — *o backup dizia
// > `async function renderSearch`, e o actual dizia `function`. Foi o backup
// > que o apanhou.*
async function renderSearch(route) {
  showView("search");
  // =========================================================================
  // 2026-10-30 — O ESPACO QUE DESAPARECIA ENQUANTO SE ESCREVIA
  // =========================================================================
  // ***O operador:*** *«ao testar o search de musica ele nao ta deixando eu
  // procurar por musicas que tem espaco — *exemplo «yago o proprio»; *quando eu
  // dou o espaco ele ja' puxa a letra de volta para colar, apagando o espaco».***
  //
  // ***MEDIDO com um setter espiao no `value` (`sondas/quem-reescreve-o-campo.mjs`):***
  //
  //     de: ***«yago »***   para: ***«yago»***
  //     quem: HTMLInputElement.set  <-  renderSearch (app.js:6285)  <-  runRoute
  //
  // ***Era ESTA linha.*** *A rota `#/search/<texto>` e' escrita com o texto
  // aparado, o `runRoute` corre a cada tecla, e o `renderSearch` **repos o
  // `value`** com o que veio da rota — *sem o espaco.*
  //
  // > ### ***«O campo e' do utilizador enquanto ele la' esta'. *Um render nao
  // > ### pode escrever por cima do que alguem esta' a digitar.»***
  //
  // *A cura: so' se escreve no campo quando **ele nao tem o foco**.*
  // *Se tem, o utilizador manda — e o texto que ele escreveu fica.*
  //
  // *Duas consequencias, as duas desejadas:*
  //   - o espaco sobrevive, e o cursor nao volta
  //   - e ao NAVEGAR (historico, «Ver tudo», link) o campo nao tem foco, logo
  //     actualiza-se como sempre fez
  if (document.activeElement !== input) input.value = route.query;
  sincronizarBotaoLimparBusca();
  renderPlatformNav(route.sources ?? []);
  renderRecent();
  renderCatalogLinks(route.query);
  activeController?.abort();
  if (!route.query) {
    categoryNav.hidden = true;
    frequencyRail.hidden = true;
    resultsRegion.setAttribute("aria-busy", "false");
    // =======================================================================
    // ***«Digite para começar» COM O CAMPO JA' CHEIO E' CONTRADITORIO.***
    // =======================================================================
    // *MEDIDO no S8+ a 2026-11-11:*

    //     ┌──────────────────────────────┐
    //     │ 🔍 Shape of You              │   <<< o campo TEM texto
    //     └──────────────────────────────┘
    //     ...
    //      🔍  Digite para começar.          <<< o card diz que nao

    // *A causa: a guarda e' `if (!route.query)` — a **rota**, nao o campo. Ao
    // escrever sem submeter (ou ao voltar ao ecra), o `input.value` fica e a
    // rota nao. As duas coisas contam historias diferentes.*

    // *`ui-ux-pro-max` §8 `empty-states`: «helpful message and action». Um card
    // que pede para digitar quando ja' se digitou **nao e' ajuda, e' ruido**.*

    // *Cura: tres estados distintos, e a mensagem segue o CAMPO:*
    //   - campo vazio        -> «Digite para começar.»
    //   - campo com texto    -> «Pressione Enter para buscar.» (a acao que falta)
    //   - rota com consulta  -> nao chega aqui (o render dos resultados corre antes)
    // =======================================================================
    const escrito = (input.value ?? "").trim();
    sourceStatus.textContent = escrito
      ? "Pressione Enter para buscar — ou toque no resultado sugerido."
      : "Digite pelo menos duas letras para pesquisar.";
    const welcome = document.createElement("div");
    welcome.className = "welcome-state";
    const symbol = document.createElement("span");
    symbol.setAttribute("aria-hidden", "true");
    // =======================================================================
    // O `⌕` VIROU DESENHO — e a varredura premium foi quem o achou
    // =======================================================================
    // **MEDIDO em 22/10/2026, com `sondas/varredura-premium.py`:**
    //
    //     CARACTERE SOZINHO ....  SPAN "⌕"
    //
    // ***E ele NAO estava no `index.html`*** — *o `grep` no HTML voltava vazio.*
    // *O simbolo e criado AQUI, em tempo de execucao.*
    //
    // > ***"Buscar por TEXTO no HTML nao acha o que o JavaScript escreve."***
    //
    // ***E e o item (7) do operador, que ele ja tinha pedido:***
    // *"os 5 caracteres (`⇩ ☷ ▦ ⌫ ✓`) viraram `svg`".*
    // =======================================================================
    symbol.append(iconeDeBusca());
    const title = document.createElement("h2");
    // *A mensagem segue o CAMPO — ver o bloco acima.*
    title.textContent = escrito
      ? "A sua busca ainda não foi enviada."
      : "Digite para começar.";
    const hint = document.createElement("p");
    hint.textContent = escrito
      ? `Você escreveu «${escrito}». Pressione Enter (ou a lupa) para procurar — a busca por catálogo e por letra é feita ao enviar.`
      : "Busque músicas, artistas ou digite uma frase da letra. Aspas ajudam em trechos curtos. Sugestões do catálogo são identificadas; letra: mantém a busca estrita por letras disponíveis.";
    welcome.append(symbol, title, hint);
    resultsContent.replaceChildren(welcome);
    visiblePlayableTracks = [];
    return;
  }

  const meuController = new AbortController();
  activeController = meuController;
  const linkDireto = interpretarLinkDiretoNaBusca(route.query);
  if (linkDireto) {
    categoryNav.hidden = true;
    frequencyRail.hidden = true;
    resultsContent.replaceChildren();
    renderizarAtalhoDeLinkDireto(route, null);
    sourceStatus.textContent = "Link direto reconhecido — pronto para abrir ou importar.";
    resultsRegion.setAttribute("aria-busy", "false");
    return;
  }
  addRecentSearch(route.query);
  renderLoading();
  sourceStatus.textContent = buscaExpandidaLigada() || route.category === "videos"
    ? "Buscando no catálogo público e nos vídeos do YouTube…"
    : "Buscando no catálogo público e comparando grafias…";
  try {
    const result = await getCombinedResult(route.query, route.category, 0, meuController.signal, route.sources ?? []);
    if (meuController.signal.aborted || activeController !== meuController) return;
    renderPlatformNav(route.sources ?? [], result.remoteProviders ?? null);
    renderCategories(route.query, route.category, result.sections);
    renderFrequency(result.sections);
    if (!result.total || !result.topResult) renderEmpty(route.query, route.category);
    else if (route.category === "all") renderAllResults(result);
    else renderCategoryResults(result);
    renderizarAtalhoDeLinkDireto(route, result);
    renderizarSugestaoBuscaExpandida(route, result);
    oferecerCorrecaoDeGrafia(route, result);
  } catch (error) {
    if (error.name !== "AbortError" && activeController === meuController) {
      renderEmpty(route.query, route.category);
      renderizarAtalhoDeLinkDireto(route, null);
      renderizarSugestaoBuscaExpandida(route, null);
      sourceStatus.textContent = error.message || "Não foi possível concluir a busca.";
    }
  } finally {
    if (activeController === meuController) {
      resultsRegion.setAttribute("aria-busy", "false");
    }
  }
}

function renderizarSugestaoBuscaExpandida(route, result) {
  if (route?.view !== "search" || !route.query) return;
  if (buscaExpandidaLigada() || route.category === "videos") return;
  if (interpretarLinkDiretoNaBusca(route.query)) return;
  const sugerida = consultaSugereBuscaExpandida(route.query) || !result?.total;
  if (!sugerida) return;

  const box = document.createElement("div");
  box.id = "busca-expandida-sugestao";
  box.className = "busca-expandida-callout";

  const copy = document.createElement("div");
  copy.className = "busca-expandida-callout-copy";
  const strong = document.createElement("strong");
  strong.textContent = !result?.total
    ? "Não achou no catálogo tradicional?"
    : "Procurando vídeos longos, mixes ou sets completos?";
  const span = document.createElement("span");
  span.textContent = "A Busca expandida inclui vídeos do YouTube (1h, 3h, lofi, estudos e gravações fora do catálogo).";
  copy.append(strong, span);

  const acoes = document.createElement("div");
  acoes.className = "busca-expandida-callout-acoes";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "primary-button";
  btn.textContent = "Ativar Busca expandida";
  btn.addEventListener("click", () => {
    if (!buscaExpandidaLigada()) buscaExpandida?.click();
    else void runRoute();
  });
  acoes.append(btn);
  box.append(copy, acoes);
  resultsContent.prepend(box);
}

function renderizarAtalhoDeLinkDireto(route, result) {
  if (route?.view !== "search" || !route.query) return;
  const link = interpretarLinkDiretoNaBusca(route.query);
  if (!link) return;

  const box = document.createElement("div");
  box.id = "busca-link-direto";
  box.className = "busca-link-direto";

  const copy = document.createElement("div");
  copy.className = "busca-link-direto-copy";
  const strong = document.createElement("strong");
  const span = document.createElement("span");
  const acoes = document.createElement("div");
  acoes.className = "busca-link-direto-acoes";

  if (link.kind === "youtube-video") {
    const achado = (result?.allItems ?? []).find((i) => i.videoId === link.videoId);
    const itemDireto = achado ?? {
      id: `ytvideo:${link.videoId}`,
      videoId: link.videoId,
      type: "videos",
      name: `Vídeo do YouTube (${link.videoId})`,
      creator: "YouTube · link direto",
      durationSeconds: 0,
      artworkUrl: `https://i.ytimg.com/vi/${link.videoId}/hqdefault.jpg`,
      streamUrl: `ytmusic:${link.videoId}`,
      playbackType: "audio",
      source: "youtube-video",
      sourceLabel: "YouTube · vídeo",
      externalUrl: link.url
    };
    strong.textContent = achado ? `Link do YouTube: ${achado.name}` : "Link direto do YouTube detectado";
    span.textContent = achado ? `${achado.creator} · pronto para tocar ou salvar` : `ID ${link.videoId} · toque direto no player ou salve numa playlist`;

    const ouvir = document.createElement("button");
    ouvir.type = "button";
    ouvir.className = "primary-button";
    ouvir.textContent = "Ouvir agora";
    ouvir.addEventListener("click", () => tocarFaixaDeLista(itemDireto, [itemDireto]));

    const addPl = document.createElement("button");
    addPl.type = "button";
    addPl.className = "secondary-button";
    addPl.textContent = "Adicionar à playlist";
    addPl.addEventListener("click", () => abrirOSeletorDePlaylists(itemDireto));

    acoes.append(ouvir, addPl);
  } else if (link.kind === "youtube-playlist" || link.kind === "spotify-playlist") {
    strong.textContent = link.kind === "spotify-playlist"
      ? "Link de playlist do Spotify detectado"
      : "Link de playlist do YouTube detectado";
    span.textContent = "Abra o importador já preenchido para trazer todas as faixas para sua biblioteca.";

    const importar = document.createElement("button");
    importar.type = "button";
    importar.className = "primary-button";
    importar.textContent = "Importar playlist";
    importar.addEventListener("click", () => {
      const dlg = byId("playlist-import-dialog");
      const campo = byId("playlist-import-input");
      if (campo) campo.value = link.url;
      const pub = byId("playlist-import-public");
      if (pub) pub.checked = true;
      if (dlg && !dlg.open) dlg.showModal?.();
      byId("playlist-import-inspect")?.click();
    });
    acoes.append(importar);
  } else if (link.kind === "spotify-track" || link.kind === "spotify-album") {
    strong.textContent = "Link direto do Spotify detectado";
    span.textContent = "Abra no player ou importe o conteúdo oficial pelo Spotify oEmbed.";

    const abrirSp = document.createElement("button");
    abrirSp.type = "button";
    abrirSp.className = "primary-button";
    abrirSp.textContent = "Abrir link do Spotify";
    abrirSp.addEventListener("click", () => {
      const campo = byId("spotify-link");
      if (campo) campo.value = link.url;
      byId("spotify-link-open")?.click();
    });
    acoes.append(abrirSp);
  }

  copy.append(strong, span);
  box.append(copy, acoes);
  resultsContent.prepend(box);
}

async function runRoute() {
  const route = parseRoute();
  activeState = { ...route, offset: 0 };
  // =========================================================================
  // O `#116` — *o `”` era um `"` mal codificado, colado ao travessao*
  // =========================================================================
  // ***MEDIDO em 23/10/2026:*** *o `document.title` no ecra dizia*
  // *`Biblioteca —” Roquetify` — *e o certo e `Biblioteca — Roquetify`.*
  //
  // > ### ***"O `—”` parece **um caracter a mais**, *e nao um separador —
  // > ### *e e o primeiro texto que o operador ve, *na barra da janela."***
  //
  // ***E o `—` sozinho, com ESPACO dos dois lados, e o separador certo.***
  // =========================================================================
  document.title = route.view === "library" ? "Biblioteca — Roquetify"
    : route.view === "playlist" ? `${acharLista(route.id)?.nome ?? "Playlist"} — Roquetify`
    : route.view === "history" ? "Recentes — Roquetify"
    : route.view === "search" && route.query ? `${route.query} — Roquetify`
      : "Roquetify — música pública, do seu jeito";
  if (route.view === "home") await renderHome();
  else if (route.view === "library") renderLibrary();
  else if (route.view === "playlist") renderPlaylist(route.id);
  else if (route.view === "history") renderHistory();
  else if (route.view === "collection") await renderCollection(route);
  else await renderSearch(route);
  updateFavoriteUI();
  atualizarSpotlightTocando();
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";
  // =========================================================================
  // 2026-10-29 — O `formatTime` nao sabia dizer «3:00:04»
  // =========================================================================
  // *O operador viu «1:05:30» nas imagens do YouTube — *e um video de 3 h aqui
  // aparecia como **«180:04»**, que nao e' o que ninguem escreve.*
  //
  // *A conta antiga era `Math.floor(seconds / 60)` e mais nada:* *logo os minutos
  // passavam de 60 sem parar.*
  //
  // ***Abaixo de uma hora o resultado e' IDENTICO ao de antes*** *(`3:10`,
  // `0:45`) — *logo o player e a fila nao mudam.*
  const total = Math.floor(seconds);
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const seg = String(total % 60).padStart(2, "0");
  return horas ? `${horas}:${String(minutos).padStart(2, "0")}:${seg}` : `${minutos}:${seg}`;
}

function setQueue(sourceQueue, item) {
  const mesmaFila = sourceQueue === queueTracks;
  const selected = selectQueueOccurrence(sourceQueue, item);
  if (shuffleEnabled && !mesmaFila && selected.tracks.length > 1) {
    const idxSel = selected.tracks.findIndex((t) => sameOccurrence(t, selected.item));
    const emb = embaralharFilaPreservandoAtual(selected.tracks, idxSel);
    queueBeforeShuffle = emb.filaOriginal;
    queueTracks = emb.filaEmbaralhada;
  } else {
    queueTracks = selected.tracks;
    if (!shuffleEnabled) queueBeforeShuffle = null;
  }
  renderQueue();
  compatController?.emit("queue_update", queueSnapshot());
  savePlaybackSession();
  return selected.item;
}

function addTrackToQueue(item, posicao = POSICOES.FIM) {
  if (!item?.streamUrl) return;
  queueContinuation.cancel();
  // =========================================================================
  // A POSICAO — o par `insert`/`now` que faltava
  // =========================================================================
  // ANTES: `[...queueTracks, {...item}]` — **sempre ao fim**. O usuario que
  // quisesse uma faixa a seguir tinha de adicionar e depois ARRASTAR ate o
  // topo, que e exatamente o trabalho que a fila reordenavel existe para
  // permitir — e nao para exigir.
  //
  // O indice atual e o da faixa que esta TOCANDO: e depois dela que "a seguir"
  // significa a seguir. `indexOf` por ocorrencia porque a mesma musica pode
  // estar duas vezes na fila, e a ocorrencia e o que distingue as duas.
  const indiceAtual = currentTrack
    ? queueTracks.findIndex((t) => occurrenceKey(t) === occurrenceKey(currentTrack))
    : -1;
  const r = inserirNaFila(queueTracks, { ...item, entryId: undefined }, { posicao, indiceAtual });
  queueTracks = withOccurrences(r.lista);
  if (shuffleEnabled && Array.isArray(queueBeforeShuffle)) {
    const modoSync = posicao === POSICOES.A_SEGUIR ? "proxima" : "fim";
    queueBeforeShuffle = sincronizarAdicaoNoShuffle(queueBeforeShuffle, { ...item }, modoSync);
  }
  renderQueue();
  compatController?.emit("queue_update", queueSnapshot());
  savePlaybackSession();
  return r;
}

/**
 * TOCAR AGORA — sem perder a faixa atual.
 *
 * MOTIVO, e a diferenca em relacao ao "avancar": avancar DESCARTA a faixa atual
 * (quem escolheu sair dela aceita perde-la). Tocar agora **preserva** — e a
 * diferenca importa para quem esta no meio de uma musica e quer ouvir uma
 * coisa antes de voltar.
 *
 * `inserirNaFila`/`tocarAgora` vivem em `fila-insercao.mjs`, com 21 testes.
 */
function tocarItemAgora(item) {
  if (!item?.streamUrl) return;
  queueContinuation.cancel();
  const indiceAtual = currentTrack
    ? queueTracks.findIndex((t) => occurrenceKey(t) === occurrenceKey(currentTrack))
    : -1;
  const r = tocarAgora(queueTracks, { ...item, entryId: undefined }, { indiceAtual });
  queueTracks = withOccurrences(r.lista);
  // A nova esta no indice 0 da fila recomposta: reproduzir e avancar para ela.
  return playTrack(r.item, queueTracks);
}

function removeTrackFromQueue(id) {
  const target = queueTracks.find(item => occurrenceKey(item) === id)
    ?? queueTracks.find(item => item.id === id && !sameOccurrence(item, currentTrack));
  if (!target || sameOccurrence(target, currentTrack)) return;
  const key = occurrenceKey(target);
  queueContinuation.cancel();
  queueTracks = queueTracks.filter((item) => occurrenceKey(item) !== key);
  if (shuffleEnabled && Array.isArray(queueBeforeShuffle)) {
    queueBeforeShuffle = sincronizarRemocaoNoShuffle(queueBeforeShuffle, target);
  }
  renderQueue();
  compatController?.emit("queue_update", queueSnapshot());
  savePlaybackSession();
}

function trackSnapshot(item) {
  if (!item) return null;
  return {
    uri: item.id,
    name: item.name,
    metadata: {
      title: item.name,
      artist_name: item.creator,
      image_url: item.artworkUrl ?? "",
      duration: String(Math.round((item.durationSeconds ?? 0) * 1000))
    }
  };
}

function queueSnapshot() {
  const currentIndex = currentTrack ? queueTracks.findIndex((item) => sameOccurrence(item, currentTrack)) : -1;
  return {
    prevTracks: queueTracks.slice(0, Math.max(0, currentIndex)).map((item) => ({ contextTrack: trackSnapshot(item) })),
    current: trackSnapshot(currentTrack),
    nextTracks: queueTracks.slice(currentIndex + 1).map((item) => ({ contextTrack: trackSnapshot(item) }))
  };
}

function renderQueue() {
  if (!queueTracks.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "A fila está vazia.";
    const hint = document.createElement("p");
    hint.textContent = "Adicione faixas pelos resultados ou pela rotação.";
    empty.append(title, hint);
    queueList.replaceChildren(empty);
    return;
  }
  queueList.replaceChildren(...queueTracks.map((item, indice) => {
    const row = document.createElement("div");
    row.className = `queue-item${sameOccurrence(item, currentTrack) ? " is-current" : ""}`;
    // `draggable` e o atributo que habilita o arrastar nativo. A alca visual
    // fica separada para nao tornar a linha inteira arrastavel — clique na
    // linha continua tocando a faixa.
    row.draggable = true;
    row.dataset.id = occurrenceKey(item);
    row.dataset.indice = String(indice);

    const handle = document.createElement("span");
    handle.className = "queue-handle";
    const iconeAlca = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    iconeAlca.setAttribute("viewBox", "0 0 16 16");
    iconeAlca.setAttribute("width", "14");
    iconeAlca.setAttribute("height", "14");
    iconeAlca.setAttribute("aria-hidden", "true");
    iconeAlca.setAttribute("focusable", "false");
    iconeAlca.setAttribute("fill", "currentColor");
    for (const [cx, cy] of [[5.5, 3.5], [10.5, 3.5], [5.5, 8], [10.5, 8], [5.5, 12.5], [10.5, 12.5]]) {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(cx));
      dot.setAttribute("cy", String(cy));
      dot.setAttribute("r", "1.25");
      iconeAlca.append(dot);
    }
    handle.append(iconeAlca);
    // A ALCA E FOCAVEL E OPERAVEL POR TECLADO.
    //
    // O arrastar resolve o mouse e nada mais: quem usa leitor de tela nao
    // emite `dragstart`, entao a fila era impossivel de reordenar sem mouse.
    //
    // `role="button"` + `tabindex="0"` + `aria-label` com as instrucoes
    // tornam a alca o ponto de entrada do teclado. As setas movem a faixa;
    // o foco VAI JUNTO com ela (o `destino` devolvido pelo modulo), senao o
    // usuario apertaria a seta duas vezes para o mesmo lugar.
    handle.setAttribute("role", "button");
    handle.tabIndex = 0;
    handle.title = "Arraste para reordenar, ou use as setas para cima e para baixo";
    handle.setAttribute("aria-label",
      `Reordenar ${item.name}, posição ${indice + 1} de ${queueTracks.length}. `
      + "Use as setas para cima e para baixo para mover.");
    handle.addEventListener("keydown", (event) => {
      const direcao = event.key === "ArrowUp" ? "cima"
        : event.key === "ArrowDown" ? "baixo"
          : null;
      if (!direcao) return;
      // `preventDefault` impede a rolagem da lista enquanto o usuario move a
      // faixa — sem isso a seta move a faixa E rola, e a posicao visual se
      // perde no meio do movimento.
      event.preventDefault();
      // A chave e `occurrenceKey`, nao `item.id`: a fila pode ter a mesma
      // musica duas vezes, e cada aparicao e uma entrada distinta.
      reordenarFilaPorIndice(occurrenceKey(item), direcao);
    });

    const image = document.createElement("img");
    aplicarCapa(image, item.artworkUrl, item);
    image.alt = "";
    const copy = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = item.name;
    const artist = document.createElement("small");
    artist.textContent = item.creator;
    copy.append(title, artist);
    const remove = document.createElement("button");
    remove.type = "button";
    // =======================================================================
    // O `×` ERA UM CARACTERE DA FONTE - e agora e um SVG
    // =======================================================================
    // **MEDIDO em 22/10/2026, com `sondas/auditar-os-icones.py`:**
    //
    //     --- A fila ---
    //       CARACTERE SOZINHO .... ** 88 **
    //         #queue-close  "×" (U+D7)  fonte="Segoe UI Variable"  16px   caixa=27x27
    //         button        "×" (U+D7)  fonte="Segoe UI Variable"  17.6px caixa=24x25
    //         ... (mais 86)
    //
    // > ***Oitenta e oito botoes desenhados por TEXTO DA FONTE, nao por `svg`.***
    //
    // **E nao sao 88 defeitos: e UM.** *O `×` era escrito aqui, de uma variavel
    // so - e a auditoria o encontra `88` vezes porque ha 88 faixas na fila.*
    //
    // ***E o defeito de verdade nao e estetico:*** *este botao DEPENDE de a fonte
    // "Segoe UI Variable" ter o glifo U+D7. Se a fonte cair, **o botao fica
    // vazio** - e um botao vazio e um botao que a pessoa nao sabe para que serve.*
    //
    // **MEDIDO, e a caixa tambem estava errada:** *`24x25` e `27x27` - abaixo do
    // alvo de toque de `44px` que o proprio projeto usa em todo o resto.*
    //
    // ***O conserto usa o padrao que JA funciona no app*** - *o mesmo do
    // `#player-download`, que tem `baixar` e `baixada` e alterna os dois.*
    // =======================================================================
    const iconeFechar = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    iconeFechar.setAttribute("viewBox", "0 0 256 256");
    iconeFechar.setAttribute("width", "15");
    iconeFechar.setAttribute("height", "15");
    iconeFechar.setAttribute("fill", "currentColor");
    iconeFechar.setAttribute("aria-hidden", "true");
    iconeFechar.setAttribute("focusable", "false");
    iconeFechar.dataset.icon = "fechar";
    const caminhoFechar = document.createElementNS("http://www.w3.org/2000/svg", "path");
    // *O `path` do `x` do Phosphor (MIT). O `M` e o traco; o `fill` vem do CSS.*
    caminhoFechar.setAttribute("d", "M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z");
    iconeFechar.append(caminhoFechar);
    remove.append(iconeFechar);
    remove.setAttribute("aria-label", `Remover ${item.name} da fila`);
    remove.title = `Remover da fila`;
    remove.disabled = sameOccurrence(item, currentTrack);
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      removeTrackFromQueue(occurrenceKey(item));
    });

    // -----------------------------------------------------------------------
    // REORDENAR POR ARRASTAR (adicionado 2026-10-20)
    // -----------------------------------------------------------------------
    // A MATEMATICA vive em `src/fila-reordenavel.mjs` (21 testes). Aqui so o
    // evento: qual item foi arrastado e sobre qual foi solto.
    //
    // A POLITICA e do app, e por isso fica aqui: arrastar NAO pode interromper
    // a reproducao. `queueTracks` e o array que o prefetch e o
    // `queueContinuation` leem — trocar a ordem no meio de uma transicao
    // mudaria a proxima faixa por baixo do player. Entao a reordenacao e
    // aplicada na fila e a sessao e regravada, sem tocar no audio.
    row.addEventListener("dragstart", (event) => {
      filaArrastada = row.dataset.id;
      row.classList.add("is-dragging");
      // Firefox exige `setData` para o arrastar iniciar.
      try { event.dataTransfer.setData("text/plain", row.dataset.id); } catch { /* opcional */ }
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    });
    row.addEventListener("dragend", () => {
      filaArrastada = null;
      row.classList.remove("is-dragging");
      queueList.querySelectorAll(".queue-item.is-drop-target").forEach((el) => el.classList.remove("is-drop-target"));
    });
    row.addEventListener("dragover", (event) => {
      if (!filaArrastada || filaArrastada === row.dataset.id) return;
      // `preventDefault` e o que autoriza o drop. Sem ele o navegador recusa.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      row.classList.add("is-drop-target");
    });
    row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      row.classList.remove("is-drop-target");
      const arrastado = filaArrastada ?? (() => { try { return event.dataTransfer.getData("text/plain"); } catch { return null; } })();
      filaArrastada = null;
      if (!arrastado || arrastado === row.dataset.id) return;
      reordenarFila(arrastado, row.dataset.id);
    });

    row.append(handle, image, copy, remove);
    vincularPreAquecimentoDeHover(row, item);
    row.addEventListener("click", () => playTrack(item, queueTracks));
    return row;
  }));
  if (vitrine?.estaAberta?.()) vitrine.atualizarFila?.();
}

/**
 * Aplica a reordenacao decidida pelo usuario.
 *
 * A politica: a ordem da fila muda, a REPRODUCAO nao. Se a faixa que toca for
 * movida, o audio continua exatamente onde estava — `currentTrack` e uma
 * referencia ao item, nao um indice, entao ele sobrevive a reordenacao.
 *
 * A sessao e regravada para a nova ordem sobreviver a um recarregamento.
 */
function reordenarFila(idArrastado, idAlvo) {
  // A CHAVE E `occurrenceKey`, NAO `item.id`.
  //
  // A fila trabalha com ocorrencias: a mesma musica pode estar duas vezes, e
  // `occurrenceKey` = `JSON.stringify([id, entryId])` e o que distingue cada
  // aparicao. Passar `item.id` moveria a ocorrencia errada — ou nenhuma.
  //
  // Achado ao ligar o modulo na interface, depois de 21 testes passarem: os
  // testes usavam listas com `id` unico, entao a incompatibilidade nao
  // aparecia. **O teste estava certo e incompleto.**
  const resultado = moverAntesDe(queueTracks, idArrastado, idAlvo, occurrenceKey);
  if (!resultado.mudou) return;
  queueTracks = resultado.lista;
  savePlaybackSession();
  renderQueue();
  const movida = queueTracks.findIndex((i) => occurrenceKey(i) === idArrastado);
  notify(`Faixa movida para a posição ${movida + 1}.`);
}

/**
 * Reordena pelo TECLADO e leva o foco junto com a faixa.
 *
 * Existe porque `reordenarFila` trabalha com "soltar antes de X", e o teclado
 * trabalha com "sobe uma posicao". O foco tem de acompanhar: sem isso o
 * usuario move a faixa uma vez e o foco fica para tras, fazendo o segundo
 * aperto mover OUTRA faixa.
 */
function reordenarFilaPorIndice(chave, direcao) {
  const indice = queueTracks.findIndex((i) => occurrenceKey(i) === chave);
  if (indice < 0) return;
  const resultado = moverComTeclado(queueTracks, indice, direcao, occurrenceKey);
  if (!resultado.mudou) {
    // Borda: nao ha para onde ir. Avisa em vez de silenciar, porque uma seta
    // que nao faz nada parece defeito.
    notify(direcao === "cima" ? "Esta faixa já é a primeira da fila." : "Esta faixa já é a última da fila.");
    return;
  }
  queueTracks = resultado.lista;
  savePlaybackSession();
  renderQueue();
  // O foco vai para a alca da faixa na posicao nova.
  const alvo = queueList.querySelector(`.queue-item[data-indice="${resultado.destino}"] .queue-handle`);
  alvo?.focus();
  notify(`Faixa movida para a posição ${resultado.destino + 1}.`);
}

/**
 * ORDENAR A FILA POR CRITERIO — o `sort` do Jockie, aplicado a fila ja montada.
 *
 * ---------------------------------------------------------------------------
 * A DISTINCAO QUE O JOCKIE EXPOS, E QUE ESTA FUNCAO RESPEITA
 * ---------------------------------------------------------------------------
 * O Jockie declara `--sort`: *"Sort the playlist BEFORE ADDING it: title,
 * author, length"*. Ele ordena a lista **enquanto ela entra** — outro caso.
 *
 * O que esta funcao faz e o caso COMPLEMENTAR: ordenar a fila que **ja esta
 * montada**. Os dois sao uteis, e o segundo e o que o usuario pede quando olha
 * para a fila e quer arruma-la.
 *
 * ---------------------------------------------------------------------------
 * O ESCOPO, E POR QUE O PADRAO E "SO AS PROXIMAS"
 * ---------------------------------------------------------------------------
 * A fila do app guarda o HISTORICO: ha o que ja tocou e o que falta. Ordenar a
 * fila inteira **reescreveria o passado** — e a faixa tocando sairia do lugar.
 *
 * Por isso o padrao da caixa e marcado: ordenar so o que ainda vai tocar. Quem
 * quiser a fila toda desmarca, e o aviso diz o que aconteceu.
 *
 * `aplicarComEscopo` faz a fronteira, e poe a faixa ATUAL no "antes" —
 * reordenar o que ja tocou nao deve mexer na que esta tocando.
 */
function ordenarFilaPorCriterio() {
  const criterio = queueSortBy.value;
  if (!criterio) {
    // "Ordem atual" selecionado: e o caminho de volta, nao um no-op silencioso.
    restaurarOrdemDaFila();
    return;
  }

  const indiceAtual = currentTrack
    ? queueTracks.findIndex((t) => occurrenceKey(t) === occurrenceKey(currentTrack))
    : -1;
  const escopo = queueSortUpcoming.checked ? ESCOPO_FILA.PROXIMAS : ESCOPO_FILA.TODA;

  // A ordem de entrada e guardada ANTES de qualquer ordenacao, para o
  // "Ordem atual" poder voltar. Guardar depois seria guardar a ordem ja
  // mexida — e o caminho de volta levaria a lugar nenhum.
  if (!ordemDeEntradaDaFila.length) {
    ordemDeEntradaDaFila = queueTracks.map((t) => occurrenceKey(t));
  }

  const r = aplicarComEscopo(queueTracks, indiceAtual, escopo, (lista) =>
    ordenarFila(lista, criterio, { seletor: occurrenceKey }).lista);

  if (!r.mudou) {
    notify("A fila ja estava nesta ordem.");
    return;
  }

  const antes = queueTracks;
  queueTracks = r.lista;
  savePlaybackSession();
  renderQueue();
  compatController?.emit("queue_update", queueSnapshot());

  const quantas = escopo === ESCOPO_FILA.PROXIMAS
    ? Math.max(0, r.lista.length - (indiceAtual + 1))
    : r.lista.length;
  const rotulo = criterio === "title" ? "titulo" : criterio === "author" ? "artista" : "duracao";
  notify(`Fila ordenada por ${rotulo} (${quantas} ${escopo === ESCOPO_FILA.PROXIMAS ? "proximas" : "faixas"}). Toque em "Ordem atual" para voltar.`);
}

/** Volta a fila a ordem em que as faixas entraram. */
function restaurarOrdemDaFila() {
  if (!ordemDeEntradaDaFila.length) {
    notify("A ordem de entrada ainda nao foi registrada nesta sessao.");
    return;
  }
  const r = restaurarOrdemDeEntrada(queueTracks, ordemDeEntradaDaFila, { seletor: occurrenceKey });
  if (!r.mudou) {
    notify("A fila ja esta na ordem de entrada.");
    return;
  }
  queueTracks = r.lista;
  savePlaybackSession();
  renderQueue();
  compatController?.emit("queue_update", queueSnapshot());
  notify("Fila de volta a ordem de entrada.");
}


// ---------------------------------------------------------------------------
// 2026-10-25 — o botao de letra passa a dizer a VERDADE sobre o estado
// ---------------------------------------------------------------------------
// O operador reportou: «o botao de letras esta aceso mas a letra nao aparece».
// A causa: `aria-pressed` so era escrito em UM lugar (`app.js:6194`), e apenas
// no ramo de faixa ao vivo / Spotify. Quando o LRCLIB devolvia `404` — a letra
// NAO existe — o `renderLyrics` escrevia a mensagem e saia, sem tocar no botao.
// O botao ficava aceso, o painel ficava aberto e vazio, e o utilizador via um
// botao ligado sem nada dentro.
//
// A regra, agora escrita num lugar so: **aceso significa «ha letra aqui»**.
// Quem muda o estado chama esta funcao, em vez de escrever o atributo a mao —
// eram dois sitios com criterios diferentes, e essa e' a familia de defeito que
// o cofre chama de «um lado segue a regra e o outro esta escrito a mao».
function marcarBotaoDeLetra(temLetra, motivo = "", causa = "") {
  // =========================================================================
  // ***HA' DOIS BOTOES DE LETRA: O DO DOCK E O DA VITRINE.***
  // =========================================================================
  // *No telemovel o `#lyrics-toggle` do dock tem `display: none`
  // (`mobile.css:383`) — **quem o utilizador ve e toca e' o `#vtr-letra` da
  // vitrine**. Este `marcarBotaoDeLetra` so' pintava o do dock, entao o da
  // vitrine ficava eternamente como o `__roquetifyAbrirLetra` o deixou — aceso.*
  //
  // *MEDIDO no S8+ a 2026-11-11: `#lyrics-toggle` com `w:0 h:0` (invisivel) e
  // `#vtr-letra` aceso numa faixa sem letra.*
  //
  // *Cura: os **dois** recebem o mesmo estado e o mesmo motivo. Um so' lugar
  // decide, os dois mostram — a regra de `L7124` mas aplicada ao par inteiro.*
  const alvos = [lyricsToggle, byId("vtr-letra")].filter(Boolean);
  if (!alvos.length) return;
  for (const botao of alvos) {
    botao.setAttribute("aria-pressed", temLetra ? "true" : "false");
    if (temLetra) {
      botao.setAttribute("aria-label", "Abrir letras");
      botao.title = motivo || "Há letra para esta faixa";
      botao.removeAttribute("data-sem-letra");
    } else {
      botao.setAttribute("aria-label", "Sem letra disponível");
      botao.title = motivo || "Não há letra para esta faixa";
      botao.setAttribute("data-sem-letra", causa || "nao-existe");
    }
  }
}


function renderLyrics(lyrics, fonteDaLetra = "LRCLIB") {
  lyricsContent.replaceChildren();
  delete lyricsContent.dataset.activeIndex;
  lyricsLines = [];
  if (lyrics?.instrumental) {
    lyricsStatus.textContent = "Esta faixa é instrumental.";
    if (typeof sincronizarBotaoExportarLrc === "function") sincronizarBotaoExportarLrc();
    if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
    return;
  }
  const syncedWord = parseWordSyncedLyrics(lyrics?.syncedLyrics);
  const synced = syncedWord.length ? syncedWord : parseSyncedLyrics(lyrics?.syncedLyrics);
  const lines = synced.length
    ? synced
    : String(lyrics?.plainLyrics ?? "").split(/\r?\n/).filter(Boolean).map((text) => ({ time: null, text, palavras: [], instrumental: false }));
  if (!lines.length) {
    // =======================================================================
    // O `(6)` DA NONA LISTA — *«nenhuma letra encontrada», e mais nada*
    // =======================================================================
    // ***O operador escreveu: «nenhuma letra encontrada», com o print da
    // vitrine na faixa «Pós (Ao Vivo)».***
    //
    // -----------------------------------------------------------------------
    // MEDIDO em 23/10/2026, com `sondas/quais-faixas-tem-letra.py`
    // -----------------------------------------------------------------------
    // ***A fila dele, faixa a faixa, contra o `/api/lyrics`: ***
    //
    //     ** SEM **  «Pós (Ao Vivo)» ............... `status: ** 404 **`   <<< a letra NAO existe
    //     OK         «Postinho de Gasolina» ........ `200` · sincronizada
    //     OK         «Flash (Ao Vivo)» ............. `200` · ** sem sincronia **
    //     OK         «Um Peão Desse» ............... `200` · sincronizada
    //     OK         «Eu Não Sou Terapia» .......... `200` · sincronizada
    //     OK         «Cadeira Cativa» .............. `200` · sincronizada
    //     OK         «Não Mexe nas Minhas Gavetas» . `200` · sincronizada
    //     OK         «Eu Te Seguro Ao Vivo» ........ `200` · sincronizada
    //     OK         «P do Pecado» ................. `200` · sincronizada
    //     OK         «Plano C» ..................... `200` · sincronizada
    //
    //     ** com letra: 9 **  ·  ** sem letra: 1 **
    //
    // > ### ***"Logo o defeito NAO e a busca: *o LRCLIB responde `404` para
    // > ### aquela faixa — *a letra nao existe la."***
    //
    // -----------------------------------------------------------------------
    // E O DEFEITO E A MENSAGEM — *porque ela nao distingue os dois casos*
    // -----------------------------------------------------------------------
    // ***«Nenhuma letra encontrada» serve para DUAS coisas diferentes:***
    //
    //     a) ** a letra NAO EXISTE na base   <<< `404`
    //     b) ** a busca FALHOU               <<< rede, tempo, etc.
    //
    // > ### ***"E quem le nao sabe qual foi — *e por isso nao sabe o que fazer."***
    //
    // ***A mensagem passa a dizer qual dos dois, e o que fazer em cada um.***
    // *E e a terceira vez neste ciclo que o defeito e uma mensagem que nao
    // distingue: *o `--card`, o `class` inventado, e agora esta.*
    // =======================================================================
    lyricsStatus.textContent = lyrics?.naoEncontrada
      ? "Esta faixa ainda não teve letra localizada automaticamente. Você pode buscar com outro título/artista, colar a letra ou importar um .lrc abaixo."
      : "Não foi possível procurar a letra agora. Tente de novo ou busque/cole manualmente abaixo.";
    marcarBotaoDeLetra(false, lyrics?.naoEncontrada
      ? "Sem letra automática — clique para buscar ou colar"
      : "A busca da letra falhou — clique para tentar ou colar",
      lyrics?.naoEncontrada ? "nao-existe" : "falhou");
    if (typeof sincronizarResgateDeLetra === "function") {
      sincronizarResgateDeLetra({ abrir: Boolean(lyricsPanel && !lyricsPanel.hidden && currentTrack && !currentTrack.isLive), letraSalvaManual: false });
    }
    if (typeof sincronizarBotaoExportarLrc === "function") sincronizarBotaoExportarLrc();
    if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
    return;
  }
  lyricsStatus.textContent = synced.length
    ? `Letra sincronizada por ${fonteDaLetra}`
    : `Letra por ${fonteDaLetra} (sem sincronia)`;
  if (typeof sincronizarResgateDeLetra === "function") {
    const salvaManual = Boolean(lyrics?.manualSaved || /manual|salva na faixa|arquivo local|\.lrc/i.test(String(fonteDaLetra)));
    sincronizarResgateDeLetra({ abrir: false, letraSalvaManual: salvaManual });
  }
  // Ha letra: o botao passa a dizer a verdade, mesmo que tenha sido desligado
  // pelo item anterior (sem letra) ou pela preferencia de letra desligada.
  marcarBotaoDeLetra(true, synced.length ? "Letra sincronizada disponível" : "Letra disponível (sem sincronia)");
  lyricsLines = lines.map((line) => {
    const element = document.createElement("p");
    const ehInterludio = ehLinhaInstrumental(line);
    element.className = ehInterludio ? "lyrics-line lyrics-interludio" : "lyrics-line";
    let wordEls = null;
    if (ehInterludio) {
      element.textContent = "• • •";
      element.setAttribute("aria-label", "Interlúdio instrumental");
    } else if (Array.isArray(line.palavras) && line.palavras.length > 0) {
      wordEls = line.palavras.map((palavra, idxP) => {
        const span = document.createElement("span");
        span.className = "lyrics-word";
        span.textContent = idxP < line.palavras.length - 1 ? `${palavra.text} ` : palavra.text;
        element.append(span);
        return span;
      });
    } else {
      element.textContent = line.text;
    }
    if (line.time !== null) {
      element.dataset.sincronizada = "true";
      element.dataset.tempoFmt = formatTime(line.time);
      element.addEventListener("click", () => {
        seekActive(line.time);
        playActive();
      });
    }
    lyricsContent.append(element);
    return { ...line, element, wordEls };
  });
  if (lyricsCopyButton) lyricsCopyButton.disabled = lyricsLines.length === 0;
  if (typeof sincronizarBotaoExportarLrc === "function") sincronizarBotaoExportarLrc();
  if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
}

async function loadLyrics(item = currentTrack) {
  if (!item) return;
  // =========================================================================
  // **E COM A LETRA DESLIGADA, ELE NEM BUSCA**
  // =========================================================================
  // *O operador disse: "nem sempre a pessoa vai querer as letras".*
  //
  // > ***Quem escolheu "nunca" nao precisa que o app pergunte ao servidor.***
  // > *Uma requisicao a menos, e a preferencia respeitada de verdade — *e nao
  // > so escondida na tela.*
  //
  // **E o vazio fica EXPLICADO**, e nao em branco: *uma tela muda sem motivo
  // parece defeito.*
  if (!letraQuerida()) {
    lyricsRequest?.abort();
    lyricsTrackId = item.id;
    lyricsLines = [];
    lyricsContent.replaceChildren();
    lyricsStatus.textContent = "A letra está desligada. Clique em “Letra: desligada” para ligar.";
    // A letra nao foi procurada porque a PREFERENCIA manda nao procurar — e
    // nao porque a faixa nao tenha letra. Sem isto, o botao dizia «Esta faixa
    // nao tem letra no LRCLIB» para uma faixa que TEM (medido em 2026-10-25 com
    // `Blinding Lights`, 40 linhas disponiveis). Uma mensagem, tres causas.
    marcarBotaoDeLetra(false, "A letra está desligada — clique para ligar", "desligada");
    if (typeof sincronizarBotaoExportarLrc === "function") sincronizarBotaoExportarLrc();
    if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
    return;
  }
  if (item.isLive) {
    lyricsRequest?.abort();
    lyricsTrackId = item.id;
    lyricsLines = [];
    lyricsContent.replaceChildren();
    lyricsStatus.textContent = "Letras sincronizadas não estão disponíveis para rádios ao vivo.";
    marcarBotaoDeLetra(false, "Rádio ao vivo não tem letra sincronizada", "ao-vivo");
    if (typeof sincronizarBotaoExportarLrc === "function") sincronizarBotaoExportarLrc();
    if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
    return;
  }
  if (lyricsTrackId === item.id && lyricsLines.length) return;
  lyricsRequest?.abort();
  lyricsRequest = new AbortController();
  lyricsTrackId = item.id;
  lyricsLines = [];
  lyricsContent.replaceChildren();
  lyricsStatus.textContent = "Procurando letra…";
  if (typeof sincronizarBotaoExportarLrc === "function") sincronizarBotaoExportarLrc();
  if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
  const query = new URLSearchParams({
    track: item.name,
    artist: item.creator,
    album: typeof item.albumName === "string" ? item.albumName : typeof item.album === "string" ? item.album : "",
    duration: String(Math.round(item.durationSeconds ?? 0))
  });
  let letraOfflineCache = null;
  try {
    // 1. Letra irma local (.lrc ao lado do MP3/FLAC em pasta do PC)
    if (item.lrcUrl) {
      const respLrc = await fetch(item.lrcUrl, { signal: lyricsRequest.signal });
      if (respLrc.ok) {
        const lrcData = await respLrc.json().catch(() => null);
        if (lyricsTrackId !== item.id) return;
        if (lrcData && (lrcData.syncedLyrics || lrcData.plainLyrics)) {
          renderLyrics(lrcData, "Arquivo local (.lrc)");
          return;
        }
      }
    }
    // 2. Cache offline de letras (inclui letra manual, busca salva na faixa ou .lrc importado)
    letraOfflineCache = await offlineAudio.readLyrics(item).catch(() => null);
    if (lyricsTrackId !== item.id) return;
    const ehLrcImportado = Boolean(
      letraOfflineCache
      && (letraOfflineCache.manualSaved === true
        || /local|\.lrc|manual|salva na faixa/i.test(String(letraOfflineCache.provider ?? "")))
    );
    if (letraOfflineCache && (ehLrcImportado || navigator.onLine === false)) {
      renderLyrics(letraOfflineCache, letraOfflineCache.provider || "Cache offline");
      return;
    }
    const response = await fetch(`/api/lyrics?${query}`, { signal: lyricsRequest.signal });
    const data = await response.json().catch(() => ({}));
    if (lyricsTrackId !== item.id) return;
    if (!response.ok && response.status !== 404) throw new Error(data.error ?? "Falha ao procurar letra");
    if (data.lyrics) remoteService.clear(); // A letra recém-indexada pode mudar a descoberta de consultas anteriores.
    const semLetra = response.status === 404
      || data?.lyrics == null
      || (typeof data.lyrics === "object"
          && !data.lyrics.plainLyrics && !data.lyrics.syncedLyrics);
    if (semLetra && letraOfflineCache) {
      renderLyrics(letraOfflineCache, letraOfflineCache.provider || "Cache offline");
      return;
    }
    if (!semLetra && isDownloaded(item)) {
      void offlineAudio.saveLyrics(item, { ...data.lyrics, provider: data?.provider || "LRCLIB" });
    }
    renderLyrics(semLetra
      ? { ...(data?.lyrics ?? {}), naoEncontrada: true }
      : data.lyrics,
      data?.provider ?? "");
  } catch (error) {
    if (lyricsTrackId === item.id && error.name !== "AbortError") {
      if (letraOfflineCache) {
        renderLyrics(letraOfflineCache, letraOfflineCache.provider || "Cache offline");
        return;
      }
      lyricsStatus.textContent = error.message || "A letra está indisponível.";
      if (typeof vitrine !== "undefined" && vitrine?.estaAberta()) vitrine.atualizar();
    }
  }
}

// ===========================================================================
// ***A DISTANCIA FOCAL DAS LETRAS — o `--d` que o CSS transforma em
// escala + inclinacao + desfoque.***
// ===========================================================================
// *Fonte: `research-vitrine-ui.md` §4.1 (lido do `namidaco/namida`,
// `lib/packages/lyrics_lrc_parsed_view.dart`):*
//
//     static const listAlignment = 0.4;      // o lugar de descanso: 40%
//     static const _falloffFraction = 0.5;
//     static const _minScale = 0.92;
//     static const _maxBlurSigma = 1.2;
//
//     double _focalDistance() {
//       final halfHeight = size.height * 0.5;
//       final centerY = localToGlobal(...) .dy + halfHeight;
//       final focalY = (viewportHeight - size.height) * listAlignment + halfHeight;
//       return ((centerY - focalY) / (viewportHeight * _falloffFraction))
//                .clampDouble(-1.0, 1.0);
//     }
//
// *A grandeza e' **uma so'** e o CSS deriva dela tres efeitos — `@property --d`
// e a regra `.lyrics-line` no `styles.css`. Uma animacao, nao tres.*
//
// ***MEDIDO no S8+ a 2026-11-11, antes disto:*** *a letra so' mudava de
// `color` e somava `translateX(5px)` na linha activa — **todas as outras
// ficavam com a mesma cara**, sem qualquer sensacao de profundidade. A quem
// olha, parecia que so' uma linha existia.*
// ===========================================================================
let focoLetraAgendado = false;

/** *Pede um unico `rAF` para recalcular a distancia focal (coalesce).* */
function agendarDistanciaFocal() {
  if (focoLetraAgendado) return;
  focoLetraAgendado = true;
  const correr = () => {
    focoLetraAgendado = false;
    try {
      aplicarDistanciaFocal();
    } catch (erro) {
      // *Um efeito visual nunca derruba a sincronizacao da letra.*
      console.warn("distancia focal:", erro);
    }
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(correr);
  else setTimeout(correr, 16);
}

/** *Escreve `--d` (−1…1) em cada `.lyrics-line`, conforme a distancia ao foco.* */
function aplicarDistanciaFocal() {
  const painel = lyricsContent;
  const vtrLetra = byId("vitrine-letra");
  if (!painel || !lyricsLines || !lyricsLines.length) return;
  const ALINHAMENTO = 0.4;      // o `listAlignment` do namida
  const DESVANECIMENTO = 0.5;   // o `_falloffFraction` do namida
  const caixaPainel = painel.getBoundingClientRect();
  const usarVitrine = !caixaPainel.height && Boolean(vtrLetra);
  const contentor = usarVitrine ? vtrLetra : painel;
  const caixa = usarVitrine ? contentor.getBoundingClientRect() : caixaPainel;
  const altura = caixa.height;
  if (!altura) return;
  const indice = Number(painel.dataset.activeIndex);
  if (!Number.isInteger(indice) || indice < 0) return;
  const focoY = caixa.top + altura * ALINHAMENTO;
  const elementos = usarVitrine
    ? [...contentor.querySelectorAll(".lyrics-line")]
    : lyricsLines.map((l) => l.element).filter(Boolean);
  for (const el of elementos) {
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const centro = r.top + r.height / 2;
    const d = Math.max(-1, Math.min(1, (centro - focoY) / (altura * DESVANECIMENTO)));
    el.style.setProperty("--d", d.toFixed(3));
  }
}

/**
 * *Recalcula quando o utilizador rola a mao ou o ecra muda de tamanho —
 * a distancia focal depende da posicao, nao so' do tempo.*
 */
// ===========================================================================
// ***OUVIR O SCROLL — MAS SEM TOCAR NO `vitrine` AQUI.***
// ===========================================================================
// *MEDIDO no S8+ a 2026-11-11, no primeiro build com esta funcao:*
//
//     RoquetifyJS: Uncaught ReferenceError:
//                  Cannot access 'vitrine' before initialization
//
// ***A app ficou com o ecra VAZIO*** *— `vitrine` e' um `const` declarado
// **depois** desta linha, e o `vitrine?.` dentro do array dispara a TDZ
// (temporal dead zone) **antes** do `?.` poder devolver `undefined`.*
//
// *O `?.` protege contra `null`, **nao** contra «ainda nao inicializado».*
//
// *Cura: so' `lyricsContent` (que ja' existe acima). A vitrine tem o seu
// proprio ciclo — ela chama `syncLyrics`, que por sua vez chama
// `agendarDistanciaFocal`; e o `resize` cobre o resto.*
// ===========================================================================
if (lyricsContent && typeof lyricsContent.addEventListener === "function") {
  lyricsContent.addEventListener("scroll", agendarDistanciaFocal, { passive: true });
}
if (typeof window !== "undefined") {
  window.addEventListener("resize", agendarDistanciaFocal, { passive: true });
}

function syncLyrics() {
  // =========================================================================
  // A LETRA SINCRONIZA PARA O PAINEL **OU** PARA A VITRINE
  // =========================================================================
  // Antes eram so o painel: `if (lyricsPanel.hidden) return;`.
  //
  // **Com a vitrine, isso virou um defeito silencioso:** a vitrine mostra a
  // letra e NAO abre o painel — entao a primeira linha saia, e a letra ficava
  // parada, sem acompanhar a musica.
  //
  // > *Uma guarda que protegia contra trabalho inutil passou a proteger contra
  // > o trabalho necessario.*
  //
  // A condicao certa: **sincronizar se ALGUM dos dois lugares estiver
  // visivel** — e so entao trocar a classe, que e o que os dois leem.
  const painelVisivel = !lyricsPanel.hidden;
  const vitrineVisivel = typeof vitrine !== "undefined" && vitrine?.estaAberta();
  if (!painelVisivel && !vitrineVisivel) return;
  if (!lyricsLines.length || lyricsLines[0].time === null) return;
  const tempoLetra = activePosition() + lyricsOffset + .08;
  const activeIndex = activeTimedLineIndex(lyricsLines, tempoLetra);
  if (lyricsContent.dataset.activeIndex !== String(activeIndex)) {
    const previous = Number(lyricsContent.dataset.activeIndex);
    if (Number.isInteger(previous)) lyricsLines[previous]?.element.classList.remove("is-active");
    if (activeIndex >= 0) lyricsLines[activeIndex].element.classList.add("is-active");
    lyricsContent.dataset.activeIndex = String(activeIndex);
    // =======================================================================
    // ***A DISTANCIA FOCAL — o `--d` de cada linha.***
    // =======================================================================
    // *Fonte: `research-vitrine-ui.md` §4.1, do `namidaco/namida`:*
    //
    //     static const listAlignment = 0.4;      // 40% do ecra, nao 50%
    //     static const _falloffFraction = 0.5;
    //     double _focalDistance() {
    //       final focalY = (viewportHeight - size.height)
    //                       * listAlignment + halfHeight;
    //       return ((centerY - focalY)
    //               / (viewportHeight * _falloffFraction)).clampDouble(-1, 1);
    //     }
    //
    // *E o CSS deriva escala, inclinacao e desfoque — `styles.css`, no
    // `@property --d` e na regra `.lyrics-line`.*
    //
    // ***MEDIDO no S8+ a 2026-11-11***, antes disto: a letra so' tinha
    // `color` e `translateX(5px)` na linha activa — **todas as outras
    // ficavam identicas**, sem profundidade.*
    //
    // *`requestAnimationFrame` porque cada `getBoundingClientRect()` forca
    // reflow — fazer um por linha num handler de scroll e' o classico jank.*
    // =======================================================================
    agendarDistanciaFocal();
    // =======================================================================
    // =======================================================================
    // ***O KARAOKE POR CARACTERES - TENTADO E REVERTIDO.***
    // =======================================================================
    // *Fonte: research-vitrine-ui.md 4.4, do namidaco/namida
    // (lib/ui/widgets/lyrics_karaoke_text.dart) - um duplicado da linha
    // revelado por clip-path, com o fill medido em CARACTERES:*
    //
    //     _sungChars.value = startChar + (micros - startMicros)
    //       / (endMicros - startMicros) * (endChar - startChar);
    //
    // ***MEDIDO no S8+ a 2026-11-11, no build com a implementacao:***
    //
    //     Eu troco meu ranchinho amarradinho de
    //     cipoEu troco meu ranchinho amarradinho de cipo
    //
    // *As duas camadas ficaram LADO A LADO em vez de sobrepostas - o
    // position: absolute do span nao conseguiu sobrepor-se ao irmao
    // dentro do p.lyrics-line, mesmo com !important e position: relative
    // no pai (o WebView 74 do Android 9 nao honra clip-path em span inline
    // como o Chromium moderno).*
    //
    // *Texto ilegivel no meio de uma letra e PIOR que nao ter karaoke -
    // foi revertido. A regra .lyrics-karaoke no styles.css tambem saiu.*
    //
    // *Para tentar de novo: usar div (nao span) nos dois filhos e
    // display: grid com os dois na mesma celula (grid-area: 1 / 1) -
    // que e o que funciona no WebView antigo.*
    // =======================================================================
    // =======================================================================
    // O `(15)` DO OPERADOR — «nao consigo scrollar para baixo na pesquisa»
    // =======================================================================
    // ***Aqui estava, e era o defeito:***
    //
    //     if (lyricsFollow && activeIndex >= 0)
    //       lyricsLines[activeIndex].element.scrollIntoView({ block: "center", … });
    //
    // ***A guarda da `L3701` e boa — sai cedo se NENHUM dos dois esta visivel.***
    // *Mas esta linha rolava **a linha do painel** mesmo quando quem estava
    // visivel era a VITRINE.*
    //
    // -----------------------------------------------------------------------
    // E O PAINEL ESTA `display: none`
    // -----------------------------------------------------------------------
    // **MEDIDO em 22/10/2026:**
    //
    //     .lyrics-panel ... rect=**0x0**  display=**none**  hidden=**sim**
    //     #lyrics-content . rect=0x0     display=block   overflowY=auto
    //
    // > ### ***"Um elemento dentro de um `display: none` NAO e um antepassado
    // > ### rolavel: *o `scrollIntoView` procura o proximo que possa rolar — e o
    // > ### proximo e o `html`."***
    //
    // -----------------------------------------------------------------------
    // E O SINTOMA EXACTO QUE O OPERADOR DESCREVEU
    // -----------------------------------------------------------------------
    // **MEDIDO, na pesquisa `djonga`, com `2641px` de conteudo numa janela de `1009`:**
    //
    //     o documento: scrollHeight=**2641**  clientHeight=1009
    //     ** a pagina TEM scroll? SIM **
    //     e o `scrollTo(0,500)`: antes=0 -> depois=**0**   ** NAO ROLA **
    //
    // > ### ***"A pagina tem 1632 pixels para rolar, e o `scrollTo` nao move nada —
    // > ### porque a cada verso o `scrollIntoView` repoe o documento onde a letra esta."***
    //
    // -----------------------------------------------------------------------
    // A CORRECCAO: a linha SO rola se o PAINEL estiver a vista
    // -----------------------------------------------------------------------
    // ***Quando a vitrine e que esta aberta, quem tem de acompanhar e ELA*** —
    // *e o `vitrine.espelharLinhaAtiva()` da linha seguinte ja faz isso.*
    //
    // > ### ***"Um `scrollIntoView` dentro de uma caixa fechada nao rola a caixa:
    // > ### *rola o mundo."***
    // =======================================================================
    if (lyricsFollow && activeIndex >= 0 && painelVisivel) {
      lyricsLines[activeIndex].element.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
    // **A vitrine espelha a linha ativa.** Ela nao tem estado proprio: copia a
    // classe do painel, que e a unica fonte da verdade. *Duas fontes
    // divergiriam no primeiro seek.*
    vitrine?.espelharLinhaAtiva();
  }
  if (activeIndex >= 0 && lyricsLines[activeIndex]) {
    const prog = progressoDaLinha(lyricsLines, activeIndex, tempoLetra);
    const pct = `${Math.round(prog.progresso * 100)}%`;
    const linhaAtiva = lyricsLines[activeIndex];
    linhaAtiva.element.style.setProperty("--progresso-verso", pct);
    if (Array.isArray(linhaAtiva.wordEls)) {
      linhaAtiva.wordEls.forEach((wEl, idxW) => {
        wEl.classList.toggle("is-cantada", idxW <= prog.indicePalavraAtiva);
        wEl.classList.toggle("is-atual", idxW === prog.indicePalavraAtiva);
      });
    }
    if (vitrineVisivel) {
      vitrine?.espelharPalavrasAtivas?.();
    }
  }
}

function isYouTubeTrack(item = currentTrack) {
  return String(item?.playbackType ?? "").startsWith("youtube");
}

function isSpotifyTrack(item = currentTrack) {
  return item?.playbackType === "spotify-embed";
}

function loadSpotifyIframeApi() {
  if (spotifyIframeApi) return Promise.resolve(spotifyIframeApi);
  if (spotifyPlayerReady) return spotifyPlayerReady;
  spotifyPlayerReady = new Promise((resolve, reject) => {
    let script;
    const previous = window.onSpotifyIframeApiReady;
    const cleanup = () => {
      clearTimeout(timeout);
      if (window.onSpotifyIframeApiReady === ready) window.onSpotifyIframeApiReady = previous;
    };
    const fail = (message) => { cleanup(); script?.remove(); reject(new Error(message)); };
    const timeout = setTimeout(() => fail("O player oficial do Spotify não carregou."), 12000);
    const ready = (IFrameAPI) => {
      cleanup();
      spotifyIframeApi = IFrameAPI;
      resolve(IFrameAPI);
      previous?.(IFrameAPI);
    };
    window.onSpotifyIframeApiReady = ready;
    script = document.querySelector('script[src="https://open.spotify.com/embed/iframe-api/v1"]');
    if (!script) {
      script = document.createElement("script");
      script.src = "https://open.spotify.com/embed/iframe-api/v1";
      script.async = true;
      script.onerror = () => fail("A API de Embed do Spotify não respondeu.");
      document.head.append(script);
    }
  }).catch((error) => { spotifyPlayerReady = null; throw error; });
  return spotifyPlayerReady;
}

function syncSpotifyPlayback(event) {
  if (!isSpotifyTrack()) return;
  const data = event?.data ?? {};
  const position = Math.max(0, (Number(data.position) || 0) / 1000);
  const duration = Math.max(0, (Number(data.duration) || 0) / 1000);
  const ended = duration > 0 && position >= duration - .25;
  const advancedToEnd = ended && !spotifyPlayback.paused && spotifyPlayback.position < duration - .25;
  if (!ended && !data.isPaused) lastEndedTrack = null;
  spotifyPlayback = {
    paused: Boolean(data.isPaused) || ended,
    position,
    duration
  };
  if (!isSpotifyTrack()) return;
  if (seekController.pending) return;
  playerCurrent.textContent = formatTime(spotifyPlayback.position);
  playerDuration.textContent = formatTime(spotifyPlayback.duration);
  definirProgresso(spotifyPlayback.duration > 0 ? String((spotifyPlayback.position / spotifyPlayback.duration) * 100) : "0");
  // A BARRA DA TELA DE BLOQUEIO. Este e o TERCEIRO caminho: o Spotify usa o
  // Web Playback SDK e nao tem `timeupdate` nem laco proprio — a posicao chega
  // por este evento do SDK, que e o unico ponto em que ela e conhecida.
  //
  // Vem DEPOIS da guarda `if (!isSpotifyTrack()) return;` de proposito: ali a
  // guarda esta certa, porque o evento so interessa quando o Spotify e o player
  // ativo. (No `timeupdate` do <audio> foi o contrario — ver o comentario la.)
  atualizarPosicaoNaTelaDeBloqueio();
  // ***E A TERCEIRA FONTE PASSA A ESCREVER O ESTADO TAMBEM.*** *E' aqui, e nao
  // no `playback_started`, porque **e' este evento que sabe da pausa E do
  // fim** — *o `playback_started` so' sabe do principio.*
  //
  // *Ver o comentario longo no `onStateChange` do YouTube: duas fontes, a mesma
  // verdade, e so' uma a escreve-la (`#301`). Aqui fica simetrico.*
  marcarQueEstaTocando(!spotifyPlayback.paused);
  mostrarIcone(playerToggle, spotifyPlayback.paused ? "play" : "pause");
  playerToggle.setAttribute("aria-label", ended ? "Recomeçar" : spotifyPlayback.paused ? "Continuar" : "Pausar");
  if (advancedToEnd) handleTrackEnded();
}

async function playSpotifyEmbed(item, request) {
  const IFrameAPI = await loadSpotifyIframeApi();
  if (!request.isCurrent()) return;
  spotifyPlayback = { paused: true, position: 0, duration: 0 };
  pintarOPlayDeTodos("play", "Continuar");
  // Trocando para uma faixa do SPOTIFY: o fade em curso pertence a outra
  // faixa, e mante-lo faria o volume seguir uma transicao que ja nao existe.
  // O motivo e TROCA_DE_FAIXA (descartar tudo), nao PAUSA (preservar posicao).
  motorDeCrossfade?.cancelarFade?.(MOTIVOS_DE_CANCELAMENTO.TROCA_DE_FAIXA);
  audio.pause();
  youtubePlayer?.pauseVideo?.();
  youtubeStage.hidden = true;
  clearInterval(youtubeProgressTimer);
  spotifyStage.hidden = false;
  if (!spotifyController) {
    spotifyControllerReady ??= new Promise((resolve) => {
      IFrameAPI.createController(byId("spotify-player"), {
        uri: item.spotifyUri,
        width: "100%",
        height: 352
      }, (controller) => {
        spotifyController = controller;
        controller.addListener("playback_update", syncSpotifyPlayback);
        controller.addListener("playback_started", () => {
          spotifyPlayback.paused = false;
          if (isSpotifyTrack()) {
            pintarOPlayDeTodos("pause", "Pausar");
            // ***A MESMA LINHA QUE FALTAVA NO YOUTUBE.*** *Ver o comentario
            // longo no `onStateChange` — *sao duas fontes a saber a mesma
            // verdade, e so' uma a escreve-la (`#301`).*
            marcarQueEstaTocando(true);
          }
        });
        resolve();
      });
    });
  }
  await spotifyControllerReady;
  if (!request.isCurrent()) return;
  spotifyController.loadEntity(item.spotifyUri);
  spotifyController.play();
}

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubePlayerReady) return youtubePlayerReady;
  youtubePlayerReady = new Promise((resolve, reject) => {
    let script;
    const previous = window.onYouTubeIframeAPIReady;
    const cleanup = () => {
      clearTimeout(timeout);
      if (window.onYouTubeIframeAPIReady === ready) window.onYouTubeIframeAPIReady = previous;
    };
    const fail = (message) => { cleanup(); script?.remove(); reject(new Error(message)); };
    const timeout = setTimeout(() => fail("O player do YouTube não carregou."), 12000);
    const ready = () => {
      cleanup();
      resolve(window.YT);
      previous?.();
    };
    window.onYouTubeIframeAPIReady = ready;
    script = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!script) {
      script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => fail("A API do YouTube não respondeu.");
      document.head.append(script);
    }
  }).catch((error) => { youtubePlayerReady = null; throw error; });
  return youtubePlayerReady;
}

function updateYouTubeProgress() {
  if (!youtubePlayer || !isYouTubeTrack()) return;
  const current = Number(youtubePlayer.getCurrentTime?.()) || 0;
  const duration = Number(youtubePlayer.getDuration?.()) || currentTrack?.durationSeconds || 0;
  if (seekController.pending) return;
  playerCurrent.textContent = formatTime(current);
  playerDuration.textContent = formatTime(duration);
  definirProgresso(duration > 0 ? String((current / duration) * 100) : "0");
  // A BARRA DA TELA DE BLOQUEIO. O `timeupdate` do <audio> NAO roda para o
  // YouTube (a guarda dele sai antes), entao este e o unico ponto em que a
  // barra recebe tempo enquanto um video toca — e o YouTube e o caminho MAIS
  // usado do app.
  //
  // A funcao usa `activePosition()`, que ja devolve o tempo do YouTube quando
  // e a vez dele. Nao ha valor a passar.
  atualizarPosicaoNaTelaDeBloqueio();
  syncLyrics();
}

async function playYouTubeVideo(item, request) {
  const YT = await loadYouTubeApi();
  if (!request.isCurrent()) return;
  youtubeStage.hidden = false;
  spotifyController?.pause?.();
  spotifyStage.hidden = true;
  // Trocando para uma faixa do YOUTUBE: mesma regra do caminho do Spotify.
  motorDeCrossfade?.cancelarFade?.(MOTIVOS_DE_CANCELAMENTO.TROCA_DE_FAIXA);
  audio.pause();
  if (!youtubePlayer) {
    youtubeControllerReady ??= new Promise((resolve) => {
      youtubePlayer = new YT.Player("youtube-player", {
        width: "480", height: "270",
        // Load only after readiness AND latest-intent validation. Otherwise an
        // old constructor can autoplay after another provider was selected.
        playerVars: { autoplay: 0, controls: 1, playsinline: 1, rel: 0 },
        events: {
          // O VOLUME VEM DO DONO, nao de `audio.volume`.
          //
          // MEDIDO em 20/10/2026: esta linha lia `audio.volume` direto. Como a
          // escrita inicial em `audio.volume` foi removida (o dono passou a ser
          // a fonte de verdade), o valor aqui podia estar DESSINCRONIZADO —
          // e o usuario ouviria um volume no YouTube e outro nas demais fontes.
          //
          // E quando o Web Audio montar (crossfade), `audio.volume` PARA DE TER
          // EFEITO: esta linha mandaria 100% fixo, ignorando o slider.
          onReady: (event) => { event.target.setVolume(Math.round(donoDoVolume.valor * 100)); resolve(); },
          onStateChange: (event) => {
            if (!isYouTubeTrack() || pendingTrack || youtubePlayer?.getVideoData?.().video_id !== currentTrack?.videoId) return;
            // =================================================================
            // 2026-10-26 — ***O `is-tocando` SO' CONHECIA METADE DAS FONTES***
            // =================================================================
            // *MEDIDO, com uma faixa do YouTube a tocar (`t=169 s`):*
            //
            //     o `<body>` .......... ** sem `is-tocando` **
            //     o giro da capa ..... ** parado a `-145°` **, 6 amostras iguais
            //     o `--disco-voltas` .. congelado no `8` de uma sessao anterior
            //
            // ***A causa, e e' o `#301` na sua forma mais clara:*** *ha' DUAS
            // fontes de reproduccao, **e so' uma escrevia o estado.***
            //
            //     `audio.addEventListener("play")`   -> `marcarQueEstaTocando(true)`
            //     `audio.addEventListener("pause")`  -> `marcarQueEstaTocando(false)`
            //
            //     e o `onStateChange` do YouTube .... -> ** nada **
            //
            // *Os dois caminhos ja' faziam as MESMAS duas coisas — pintar o
            // botao e anunciar a `mediaSession`:*
            //
            //     pintarOPlayDeTodos("pause", "Pausar");
            //     navigator.mediaSession.playbackState = "playing";
            //
            // > ### ***"A terceira coisa era a que faltava — e era a unica que***
            // > ### ***nao se via no botao."***
            //
            // -----------------------------------------------------------------
            // E O DEFEITO PIOR ESTAVA ESCONDIDO ATRAS DESTE
            // -----------------------------------------------------------------
            // ***O `pause` do `<audio>` so' corre para o Deezer*** — *ele tem a
            // mesma guarda `isYouTubeTrack() || ... || return`.*
            //
            // **Logo, ao trocar de uma faixa Deezer para uma do YouTube, o
            // `--disco-voltas` ficava preso no valor que tinha** — e como a
            // animacao e' `animation-iteration-count: var(--disco-voltas)`, ela
            // **acabava e nao voltava a comecar.** *O numero so' sabia subir, e o
            // unico sitio que o reiniciava era um `pause` que nunca chegava.*
            //
            // *A cura e' a mesma funcao, chamada do sitio simetrico:* **o estado
            // passa a ser escrito por quem o conhece, seja qual for a fonte.**
            // =================================================================
            if (event.data === YT.PlayerState.PLAYING) {
              lastEndedTrack = null;
              pintarOPlayDeTodos("pause", "Pausar");
              marcarQueEstaTocando(true);
              if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
            } else if (event.data === YT.PlayerState.PAUSED) {
              pintarOPlayDeTodos("play", "Continuar");
              marcarQueEstaTocando(false);
            } else if (event.data === YT.PlayerState.ENDED) { marcarQueEstaTocando(false); handleTrackEnded(); }
          },
          onError: () => { if (isYouTubeTrack() && !pendingTrack) sourceStatus.textContent = "Este vídeo não pode ser reproduzido incorporado. Tente outro resultado."; }
        }
      });
    });
  }
  await youtubeControllerReady;
  if (!request.isCurrent()) return;
  if (youtubePlayer.getVideoData?.().video_id === item.videoId) youtubePlayer.playVideo?.();
  else youtubePlayer.loadVideoById(item.videoId);
  // Mesmo defeito da linha acima, e a mesma correcao: o dono e a fonte de
  // verdade. MEDIDO: `audio.volume` nao e mais escrito em nivel de modulo.
  youtubePlayer.setVolume?.(Math.round(donoDoVolume.valor * 100));
  clearInterval(youtubeProgressTimer);
  youtubeProgressTimer = setInterval(updateYouTubeProgress, 500);
}

function retomarContextoAudioNoGesto() {
  try { void barramentoAudio?.retomar?.(); } catch { /* barramento indisponivel */ }
  try {
    const ctxEq = eqCadeia?.contexto;
    if (ctxEq && (ctxEq.state === "suspended" || ctxEq.state === "interrupted")) {
      void ctxEq.resume?.();
    }
  } catch { /* eq indisponivel */ }
}

function restaurarRotuloDockDaFaixaAtual() {
  if (!currentTrack) return;
  if (playerTitle) playerTitle.textContent = currentTrack.name ?? "";
  if (playerArtist) playerArtist.textContent = `${currentTrack.creator ?? ""} · ${nomeDaFonte(currentTrack)}`;
  if (playerArt) {
    playerArt.alt = `Capa de ${currentTrack.name ?? ""}`;
    aplicarCapa(playerArt, currentTrack.artworkUrl, currentTrack);
  }
}

function playActive() {
  if (pendingTrack) return;
  retomarContextoAudioNoGesto();
  if (restoredPlayback && currentTrack) return playTrack(currentTrack, queueTracks);
  if (isSpotifyTrack()) {
    if (spotifyPlayback.duration > 0 && spotifyPlayback.position >= spotifyPlayback.duration - .25) return spotifyController?.restart?.();
    return spotifyController?.resume ? spotifyController.resume() : spotifyController?.play?.();
  }
  if (isYouTubeTrack()) return youtubePlayer?.playVideo?.();
  if (!audioRequest?.isCurrent()) return playTrack(currentTrack, queueTracks);
  return audio.play();
}

function pauseActive() {
  queueContinuation.cancel();
  // O FADE PARA AQUI. Sem isto, a rampa ja agendada no AudioContext VENCE o
  // `pause()` — o `linearRampToValueAtTime` congela o alvo no instante do
  // agendamento, nao no da execucao. O volume continuaria mudando depois de
  // pausado, e ao retomar o usuario ouviria outro volume sem entender por que.
  motorDeCrossfade?.cancelarFade?.(MOTIVOS_DE_CANCELAMENTO.PAUSA);
  if (pendingTrack) {
    playbackGate.cancel();
    pendingTrack = null;
    playerDock.setAttribute("aria-busy", "false");
    if (playerDock?.dataset) delete playerDock.dataset.carregando;
    restaurarRotuloDockDaFaixaAtual();
    atualizarGleamDoDock(false);
    sourceStatus.textContent = "Carregamento cancelado.";
  }
  audioAguardandoStream = false;
  seekController.cancel();
  pintarOPlayDeTodos("play", "Continuar");
  // =========================================================================
  // ***E A PAUSA PASSA A ESCREVER O ESTADO — *seja qual for a fonte.***
  // =========================================================================
  // *Esta funcao e' o **unico ponto por onde as tres fontes passam** — ela ja'
  // despacha para o controlador certo na linha de baixo.*
  //
  // **E era por isso que o `--disco-voltas` ficava preso:** *o unico sitio que
  // o reiniciava era o `pause` do `<audio>`, que tem a guarda
  // `isYouTubeTrack() || ... || return` — logo **nunca corria para o YouTube
  // nem para o Spotify.***
  //
  // > ### ***"O numero so' sabia subir, e o unico sitio que o reiniciava era***
  // > ### ***um `pause` que nunca chegava."***
  //
  // *Aqui o estado e' escrito **antes** do despacho, porque quem pausa e' quem
  // sabe que a partir daqui nao ha' musica a correr — *e nao o controlador, que
  // pode recusar.*
  marcarQueEstaTocando(false);
  if (isSpotifyTrack()) return spotifyController?.pause?.();
  if (isYouTubeTrack()) return youtubePlayer?.pauseVideo?.();
  return audio.pause();
}

function activePaused() {
  if (isSpotifyTrack()) return spotifyPlayback.paused;
  if (!isYouTubeTrack()) return audio.paused;
  return youtubePlayer?.getPlayerState?.() !== window.YT?.PlayerState?.PLAYING;
}

function activePosition() {
  if (isSpotifyTrack()) return spotifyPlayback.position;
  return isYouTubeTrack() ? Number(youtubePlayer?.getCurrentTime?.()) || 0 : Number(audio.currentTime) || 0;
}

function activeDuration() {
  if (isSpotifyTrack()) return spotifyPlayback.duration;
  if (isYouTubeTrack()) return Number(youtubePlayer?.getDuration?.()) || currentTrack?.durationSeconds || 0;
  // O SoundCloud entrega MP4 fragmentado com o `mvhd` zerado, então o Chrome
  // não consegue ler a duração do container e estima pelo ritmo de download
  // (medimos 32,3 s numa faixa de 216 s). O servidor manda a duração real em
  // /api/soundcloud-audio-info, e é ela que prevalece aqui.
  if (Number.isFinite(audio.duration) && Math.abs(audio.duration - (currentTrack?.durationSeconds ?? 0)) < 2) {
    return audio.duration;
  }
  return currentTrack?.durationSeconds || (Number.isFinite(audio.duration) ? audio.duration : 0);
}

function seekActive(seconds) {
  if (currentTrack?.isLive || pendingTrack) return;
  const target = clampSeekTarget(seconds, activeDuration());
  if (target === null) return;
  // O FADE PARA AQUI TAMBEM. Um seek no meio de uma transicao tem de
  // recomeçar: a rampa antiga aponta para um instante que deixou de existir,
  // e mante-la faria o volume seguir uma transicao que o usuario interrompeu.
  // O motivo e SEEK (nao PAUSA) porque a POSICAO vai mudar — o tratamento
  // difere: pausar preserva a posicao, buscar recalcula.
  motorDeCrossfade?.cancelarFade?.(MOTIVOS_DE_CANCELAMENTO.SEEK);
  try {
    if (isSpotifyTrack()) spotifyController?.seek?.(target);
    else if (isYouTubeTrack()) youtubePlayer?.seekTo?.(target, true);
    else audio.currentTime = target;
    previewSeek(target);
    syncLyrics();
  } catch { sourceStatus.textContent = "A fonte ainda não permite avançar. Aguarde o áudio carregar."; }
}

function previewSeek(seconds) {
  playerCurrent.textContent = formatTime(seconds);
  definirProgresso(String((seconds / activeDuration()) * 100));
  playerProgress.setAttribute("aria-valuetext", `${formatTime(seconds)} de ${formatTime(activeDuration())}`);
}

const seekController = createSeekController({
  duration: activeDuration, seek: seekActive, preview: previewSeek, commit: savePlaybackSession
});

/**
 * A BARRA DE PROGRESSO NA TELA DE BLOQUEIO.
 *
 * =======================================================================
 * ESTA FUNCAO EXISTE PORQUE A TELA DE BLOQUEIO NAO TINHA BARRA
 * =======================================================================
 * O app registrava CINCO handlers de Media Session (`play`, `pause`,
 * `previoustrack`, `nexttrack`, `seekto`) e **nunca chamava
 * `setPositionState`**.
 *
 * O efeito, medido no desenho da API: o `seekto` funcionava, mas **a tela de
 * bloqueio nao mostrava onde a musica estava** — e sem barra nao ha o que
 * arrastar. **E a diferenca entre "toca em segundo plano" e "parece um player
 * de verdade"** no celular.
 *
 * =======================================================================
 * POR QUE TUDO ESTA DENTRO DE `try`
 * =======================================================================
 * `setPositionState` **LANCA** `TypeError` quando:
 *   - `duration` nao e finito ou e <= 0;
 *   - `position` e negativo ou **maior que `duration`**;
 *   - `playbackRate` e <= 0.
 *
 * **E o SoundCloud cai no primeiro caso de proposito:** o container nao traz
 * duracao (MP4 fragmentado, `mvhd` zerado) e o Chrome reporta um valor
 * estimado. Se a chamada lancasse dentro do `timeupdate`, **o resto do handler
 * nao rodaria** — e com ele o crossfade e a antecipacao da proxima faixa.
 *
 * Uma barra de progresso nao vale derrubar a troca de faixa.
 */
/**
 * A BARRA DE PROGRESSO NA TELA DE BLOQUEIO — nos TRES caminhos do app.
 *
 * =======================================================================
 * DOIS ERROS ANTES DE CHEGAR AQUI
 * =======================================================================
 * **1) Ler o `<audio>` por conta propria.** A primeira versao usava
 * `audio.currentTime` e `activeDuration()`, chamada de dentro do
 * `timeupdate` — que tem esta guarda na primeira linha:
 *
 *     if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) return;
 *
 * O `<audio>` so e usado quando NAO e YouTube nem Spotify. **A barra
 * funcionaria em um dos TRES players** — e o YouTube, que ficaria de fora, e
 * o caminho MAIS usado. *Funciona no teste e nao funciona no uso.*
 *
 * **2) Escrever codigo novo antes de procurar o certo.** O app JA tinha
 * `activePosition()` e `activeDuration()`, que resolvem os tres caminhos:
 *
 *     activePosition()  -> spotifyPlayback.position | youtubePlayer.getCurrentTime() | audio.currentTime
 *     activeDuration()  -> spotifyPlayback.duration | youtubePlayer.getDuration()    | duracao do audio
 *
 * **Agora esta funcao usa as duas.** Nao ha uma quarta fonte para divergir
 * das outras tres.
 *
 * =======================================================================
 * POR QUE TUDO ESTA DENTRO DE `try`
 * =======================================================================
 * MEDIDO no Chrome: `setPositionState` **LANCA** quando `position` e negativa
 * ou maior que `duration`. Com `duration: 0` ele **nao** lanca.
 *
 * **E o SoundCloud cai no caso perigoso:** o container nao traz duracao (MP4
 * fragmentado, `mvhd` zerado) e o Chrome reporta um valor estimado. Se a
 * chamada lancasse dentro de um handler de evento, **o resto do handler nao
 * rodaria** — e com ele a antecipacao da proxima faixa.
 *
 * Uma barra de progresso nao vale derrubar a troca de faixa.
 */
function atualizarPosicaoNaTelaDeBloqueio() {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  try {
    const total = Number(activeDuration());
    const atual = Number(activePosition());
    // Sem duracao confiavel nao ha barra a desenhar — e o caso do SoundCloud.
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(atual)) {
      navigator.mediaSession.setPositionState(null);
      return;
    }
    navigator.mediaSession.setPositionState({
      duration: total,
      // O piso e o teto sao OBRIGATORIOS: `position` negativa ou maior que
      // `duration` faz a API LANCAR, e isso foi medido no Chrome.
      position: Math.min(Math.max(atual, 0), total),
      // A velocidade vem do proprio elemento: o app tem controle de velocidade,
      // e a barra tem de acompanhar. `playbackRate` <= 0 faria a API lancar.
      playbackRate: Number.isFinite(audio.playbackRate) && audio.playbackRate > 0
        ? audio.playbackRate : 1,
    });
  } catch {
    // Provider sem duracao, ou API ausente. A barra perde o progresso; o audio
    // NAO pode parar por causa disso.
  }
}

function updateMediaSession(item) {
  if (!("mediaSession" in navigator) || !("MediaMetadata" in window)) return;
  // =====================================================================
  // 2026-10-27 - A CAPA DA METADATA DO SISTEMA TAMBEM HERDA
  // =====================================================================
  // *Era `artwork: item.artworkUrl ? [...] : []`.* *Logo a faixa que existe em
  // DUAS entradas do catalogo — uma com arte e outra sem — ia para a bandeja do
  // Windows, para o widget de media e para a tela de bloqueio **sem capa**,
  // enquanto o app a mostrava corrigida em todo o lado.*
  //
  // *E o defeito era invisivel: nao esta no ecra da app.*
  // =====================================================================
  const arteDaMedia = item?.artworkUrl
    || (typeof arteComHeranca === "function" ? arteComHeranca(item, knownTracks()) : "");
  navigator.mediaSession.metadata = new MediaMetadata({
    title: item.name,
    artist: item.creator,
    album: `Roquetify · ${item.sourceLabel ?? "catálogo público"}`,
    artwork: (arteDaMedia && arteDaMedia !== "./icons/roquetify.svg")
      ? [{ src: arteDaMedia, sizes: "480x480" }]
      : []
  });
}

function streamUrlParaAudio(url) {
  if (typeof url !== "string" || !url) return "";
  if (url.startsWith("ytmusic:")) {
    return `/api/ytmusic-stream?videoId=${encodeURIComponent(url.slice("ytmusic:".length))}`;
  }
  if (url.startsWith("soundcloud:")) {
    return `/api/soundcloud-stream?trackId=${encodeURIComponent(url.slice("soundcloud:".length))}`;
  }
  if (url.startsWith("bandcamp:")) {
    const [bandId, trackId] = url.slice("bandcamp:".length).split(":");
    return `/api/bandcamp-stream?trackId=${encodeURIComponent(trackId)}&bandId=${encodeURIComponent(bandId)}`;
  }
  return url;
}

async function buscarCandidatoAlternativoDiferente(faixa, streamUrlQueFalhou, signal) {
  const titulo = String(faixa?.name ?? "").trim();
  const artista = String(faixa?.creator || faixa?.artist || faixa?.sourceCreator || titulo).trim();
  if (!titulo || !artista) return null;
  try {
    const params = new URLSearchParams({
      title: titulo,
      artist: artista,
      durationSeconds: String(faixa?.catalogDurationSeconds ?? faixa?.durationSeconds ?? 0),
    });
    const resp = await fetch(`/api/music-candidates?${params}`, {
      signal,
      headers: remoteService?.headers ? remoteService.headers() : { accept: "application/json" },
    });
    if (!resp.ok) return null;
    const payload = await resp.json().catch(() => ({}));
    const lista = Array.isArray(payload?.items) ? payload.items : [];
    const cand = lista.find((c) => /^[\w-]{11}$/.test(c?.videoId ?? "") && `ytmusic:${c.videoId}` !== streamUrlQueFalhou);
    if (!cand) return null;
    return {
      id: `youtube:${cand.videoId}`,
      videoId: cand.videoId,
      type: "tracks",
      name: titulo,
      creator: artista,
      streamUrl: `ytmusic:${cand.videoId}`,
      sourceTitle: cand.name ?? titulo,
      sourceCreator: cand.creator ?? artista,
      durationSeconds: Number(cand.durationSeconds) || Number(faixa?.durationSeconds) || 0,
      playbackType: "audio",
      source: "youtube-direct",
      playbackSource: "youtube-music",
      playbackSourceLabel: "YouTube Music · gravação alternativa",
      playbackScope: "full",
      seekable: true,
      truncatedAt: 0,
      sourceLabel: "YouTube · gravação alternativa",
      externalUrl: `https://www.youtube.com/watch?v=${cand.videoId}`,
    };
  } catch {
    return null;
  }
}

async function playTrack(item, sourceQueue = visiblePlayableTracks, { candidate, preResolved } = {}) {
  retomarContextoAudioNoGesto();
  const jaEraTentativaDeFallback = Boolean(item?._tentouFallbackPublico);
  const streamOriginalAntesDeResolver = (typeof item?.streamUrl === "string" && !item.streamUrl.startsWith("resolve:"))
    ? item.streamUrl
    : String(item?._streamUrlQueFalhou ?? "");
  let jaResolveuNestaTentativa = Boolean(preResolved);
  // =========================================================================
  // ***O `dataset` DO `<audio>` — o que a Media Session le'.***
  // =========================================================================
  // *O `media-session.mjs` pergunta «que faixa esta' a tocar?» e le' daqui.*
  // *Sem estas quatro linhas ele nao sabia o titulo, o artista nem a capa,*
  // *e o painel da barra de notificacoes sairia com «Roquetify» e nada mais.*
  //
  // *Escreve-se ANTES de tocar:* *se o `play()` falhar, o painel mostra o que
  // o utilizador pediu — *e nao a faixa anterior.*
  if (audio && item) {
    audio.dataset.faixaId = item.id ?? "";
    audio.dataset.titulo = item.name ?? "";
    audio.dataset.artista = item.creator ?? "";
    audio.dataset.capa = item.artworkUrl ?? "";
    // *E avisa a Media Session ja', *sem esperar um `timeupdate`.*
    try {
      const p = window.RoquetifyMedia;
      if (p) p.estado(item.name ?? "", item.creator ?? "", item.artworkUrl ?? "",
                       Math.round((item.durationSeconds || 0) * 1000), 0, true);
    } catch { /* a ponte pode nao existir */ }
  }

  // =========================================================================
  // A FAIXA SEM `streamUrl` — o defeito que deixava a playlist importada MUDA
  // =========================================================================
  // MEDIDO em 20/10/2026, na playlist real do operador (100 faixas importadas
  // do Spotify):
  //
  //     a playlist SALVA    100 faixas no storage, o saneador aceita   [ok]
  //     a tela DESENHA      100 linhas                                 [ok]
  //     a playlist REABRE   depois do reload                           [ok]
  //     o botao TOCAR       DESABILITADO  (streamUrl = 0 em todas)
  //
  //     clicar em "Ouvir"   ->  readyState 0, duracao 0, fontes 0
  //     **NADA TOCA — e sem erro nenhum.**
  //
  // **A causa era esta linha:** `if (!item?.streamUrl) return;`. A importacao
  // entrega METADADOS (nome, artista, remoteId) — o `streamUrl` so nasce da
  // RESOLUCAO, que acontece mais abaixo (`:2877`). **A porta so abria por
  // dentro.**
  //
  // **E o botao "Ouvir" ficava HABILITADO.** Um recurso que parece pronto e nao
  // funciona e pior que um recurso ausente: o usuario clica e nao entende.
  //
  // **A CORRECAO** usa o padrao que o proprio app ja tinha em `:3435` — o
  // caminho de "escolher outra gravacao" injeta uma sentinela para passar por
  // esta porta:
  //
  //     streamUrl: `resolve:${id}`      -> passa a guarda
  //     playbackType: "youtube-resolve" -> dispara o resolver em `:2877`
  //     fullOnly: true                  -> a regra do ADR-003
  //
  // **A condicao e restrita de proposito:** so entra aqui a faixa que TEM como
  // ser resolvida (`remoteId` ou `videoId` de uma fonte conhecida). **Uma faixa
  // sem nada continua recusada** — e agora DIZ isso, em vez de silencio.
  if (!item?.streamUrl) {
    const podeResolver = faixaPodeTocarOuResolver(item);
    if (!podeResolver) {
      notify(`${item?.name ?? "Esta faixa"} não tem uma fonte de áudio. Use "Buscar" para encontrá-la.`);
      return;
    }
    const idResolvivel = item.id || item.remoteId || item.videoId || item.spotifyUri || `${item.name ?? ""}-${item.creator ?? ""}`;
    item = {
      ...item,
      id: item.id || idResolvivel,
      streamUrl: `resolve:${idResolvivel}`,
      playbackType: "youtube-resolve",
      // **O ADR-003 nao e opcional.** Uma faixa importada de catalogo so toca se
      // a resolucao devolver a gravacao COMPLETA — e `:2882` recusa previa e
      // parcial quando este campo esta ligado.
      fullOnly: true,
    };
  }
  recordingUI?.cancel();
  const previousManual = item.manualRecording;
  const choice = candidate ?? recordingChoices.get(item);
  item = withRecordingChoice(item, choice);
  recordingTarget = item;
  recordingUI?.update();
  alternativeTrack = null;
  sourceAlternative.hidden = true;
  queueContinuation.cancel();
  lastEndedTrack = null;
  const request = playbackGate.begin();
  pendingTrack = item;
  seekController.cancel();
  item = setQueue(sourceQueue, item);
  pendingTrack = item;
  recordingTarget = item;
  const dockEstavaVisivelAntes = Boolean(playerDock && !playerDock.hidden);
  playerDock.setAttribute("aria-busy", "true");
  if (playerDock?.dataset) playerDock.dataset.carregando = "true";
  if (playerTitle) playerTitle.textContent = item.name ?? "";
  if (playerArtist) {
    const criadorCarregando = String(item.creator ?? "").trim();
    playerArtist.textContent = criadorCarregando ? `${criadorCarregando} · Carregando…` : "Carregando…";
  }
  if (playerArt) {
    playerArt.alt = `Capa de ${item.name ?? ""}`;
    aplicarCapa(playerArt, item.artworkUrl, item);
  }
  if (playerDock) {
    const estavaOculto = playerDock.hidden;
    playerDock.hidden = false;
    if (estavaOculto && typeof invalidarDimensoesWaveform === "function") invalidarDimensoesWaveform();
  }
  if (vitrine?.estaAberta?.()) vitrine.atualizar();
  atualizarGleamDoDock(true);
  atualizarSpotlightTocando();
  sourceStatus.textContent = `Preparando ${item.name}…`;
  try {
  const restoring = restoredPlayback?.key === occurrenceKey(item);
  const resumePosition = restoring ? restoredPlayback.position : 0;
  restoredPlayback = null;
  if (restorePositionListener) audio.removeEventListener("loadedmetadata", restorePositionListener);
  restorePositionListener = null;
  let offline = null;
  try { if (!item._tentouFallbackPublico && !(previousManual && !choice)) offline = await offlineAudio.read(item); } catch { /* Streaming remains available when storage is unavailable. */ }
  // Forgetting a choice must not revive it through the catalog-id cache fallback.
  if (offline?.track.manualRecording && !choice && !item.videoId) offline = null;
  if (!request.isCurrent()) return;
  if (offline) item = { ...item, ...offline.track, id: item.id, offlinePlayback: true };
  else if (navigator.onLine === false) { notify("Esta faixa ainda não foi baixada para ouvir offline.", true); return; }
  if (!offline && item.streamUrl.startsWith("soundcloud:")) {
    // -------------------------------------------------------------------------
    // CHECAGEM DE CAPACIDADE — PARALELA, NAO BLOQUEANTE (corrigido 2026-10-20)
    // -------------------------------------------------------------------------
    // ANTES: `await fetch('/api/soundcloud-status?...')` rodava AQUI, antes de
    // `audio.src` ser montado. O servidor dá timeout de 8 s nessa rota
    // (server.mjs), e o `await` significava que o usuario esperava a checagem
    // TERMINAR para o audio comecar a carregar.
    //
    // Somado ao `await offlineAudio.read(item)` acima, eram DUAS idas a rede em
    // serie antes do primeiro byte. Somado ainda ao download serial dos
    // segmentos do SoundCloud (corrigido nesta mesma rodada), e o quadro
    // completo de por que "a demora varia conforme o tipo da musica".
    //
    // AGORA: a checagem e DISPARADA mas nao bloqueia. O <audio> comeca a
    // carregar imediatamente; se a checagem falhar, ela corrige o estado
    // depois — o que e o contrato correto, porque o proprio
    // `/api/soundcloud-stream` ja falha quando a faixa nao e tocavel, e o
    // handler de `error` do <audio> trata isso.
    //
    // O `request.isCurrent()` continua sendo checado DENTRO do then: se o
    // usuario trocou de faixa enquanto a checagem corria, o resultado tardio
    // nao pode sobrescrever a faixa nova.
    const trackIdDaChecagem = item.streamUrl.slice(11);
    const checagem = fetch(
      `/api/soundcloud-status?trackId=${encodeURIComponent(trackIdDaChecagem)}`,
      { signal: request.signal }
    )
      .then(async (response) => {
        const capability = await response.json().catch(() => ({}));
        if (!request.isCurrent()) return;
        if (!response.ok) {
          sourceStatus.textContent = capability.error || "Esta fonte não está disponível.";
          alternativeTrack = { item, sourceQueue, request };
          sourceAlternative.hidden = false;
        }
      })
      .catch((error) => {
        if (request.isCurrent() && error.name !== "AbortError") {
          sourceStatus.textContent = "Não foi possível verificar o SoundCloud. Tentando mesmo assim…";
        }
      });
    // Referencia a promessa para o lint/leitor: ela e intencionalmente
    // "fire and forget". Erros ja sao tratados no catch acima.
    void checagem;
  }
  if (item.playbackType === "youtube-resolve") {
    jaResolveuNestaTentativa = true;
    sourceStatus.textContent = `Resolvendo ${item.name} em fontes públicas…`;
    try {
      let resolved = preResolved
        ?? (typeof consumirPreResolucaoDeHover === "function" ? await consumirPreResolucaoDeHover(item, request.signal) : null)
        ?? (request.isCurrent() ? await remoteService.resolve(item, request.signal) : null);
      if (!request.isCurrent()) return;
      if (jaEraTentativaDeFallback && item._streamUrlQueFalhou && resolved?.streamUrl === item._streamUrlQueFalhou) {
        const substituto = await buscarCandidatoAlternativoDiferente(item, item._streamUrlQueFalhou, request.signal);
        if (!request.isCurrent()) return;
        if (substituto) {
          resolved = substituto;
        } else if (typeof resolved?.streamUrl === "string" && resolved.streamUrl.startsWith("ytmusic:") && !item._tentouRenovarMesmoVideo) {
          resolved = { ...resolved, _forcarRenovarStream: true, _tentouRenovarMesmoVideo: true };
        } else {
          throw new Error("A fonte de áudio desta faixa falhou. Tente outra gravação.");
        }
      }
      if (item.fullOnly && (isPreviewPlayback(resolved, audioScopes) || isPartialPlayback(resolved, audioScopes))) {
        throw new Error("Só foi encontrada uma prévia ou fonte parcial. Ela não substituiu a faixa completa solicitada.");
      }
      item = {
        ...item, ...resolved, id: item.id, remoteId: item.remoteId,
        name: item.name, creator: item.creator,
        catalogSource: item.catalogSource ?? item.source,
        metadataSource: resolved.metadataSource ?? item.metadataSource ?? item.source,
        playbackSource: resolved.playbackSource ?? resolved.source,
        sourceLabel: resolved.sourceLabel ?? resolved.provider ?? "resolução pública",
        _tentouFallbackPublico: true,
        // Confia no playbackType que o servidor mandou. Antes forçávamos
        // "youtube" sempre que havia videoId, e o servidor devolvia
        // `youtube:VIDEOID` —” o front montava um iframe do YouTube que não
        // toca e o player travava em "Resolvendo…". Agora o servidor manda
        // `ytmusic:VIDEOID` + playbackType "audio", que toca no <audio>.
        // Só cai para "youtube" se o servidor não informar o tipo.
        playbackType: resolved.playbackType ?? (resolved.videoId ? "youtube" : "audio")
      };
    } catch (error) {
      if (!request.isCurrent() || error.name === "AbortError") return;
      if (item._tentouFallbackPublico) {
        const msgFalhaFonte = "A fonte de áudio desta faixa falhou. Tente outra gravação.";
        sourceStatus.textContent = msgFalhaFonte;
        if (!item.isLive) {
          alternativeTrack = { item, sourceQueue, request };
          if (sourceAlternative) sourceAlternative.hidden = false;
        }
        notify(msgFalhaFonte, true);
        return;
      }
      notify(error.message, true);
      sourceStatus.textContent = error.message;
      return;
    }
  }

  // ---------------------------------------------------------------------------
  // REGRA "SEMPRE FAIXA COMPLETA" — O QUE O APP FAZ HOJE, E O QUE FALTA
  // ---------------------------------------------------------------------------
  // O operador declarou: "nossas musicas nao podem tocar as previas tem que ser
  // sempre a musica completona". Registrado em
  // [[ADR-003 - Faixa completa e requisito]].
  //
  // ESTADO ATUAL (funciona e esta testado):
  //   1. A escolha de fonte JA prefere completa. A tabela de provedores
  //      (server.mjs:236-266) marca as quatro fontes de amostra — Spotify
  //      Embed, Deezer, Spotify, iTunes — com `audioScope: "preview"` e
  //      `prioridade` 80-83, ou seja, ELAS VEM POR ULTIMO. Cinco fontes
  //      entregam faixa inteira com prioridade 1-4.
  //   2. Quando a fonte escolhida e amostra, o app MOSTRA o selo
  //      ("Deezer · amostra 30s", ver ~linha 1024) e explica no title.
  //   3. Download de amostra e BLOQUEADO (isPreviewOnly no menu).
  //
  // O QUE FALTA — e eu tentei implementar aqui e REVERTI, com o motivo:
  //
  // Tentei uma "segunda chance": ao detectar amostra, chamar
  // `remoteService.resolve({...item, fullOnly: true})` para procurar a faixa
  // completa em outra fonte antes de recusar. A implementacao NAO FUNCIONA
  // como pretendido, por dois motivos medidos:
  //
  //   a) `RemoteMusicService.resolve` (search.js:184-199) monta a consulta por
  //      IDENTIDADE (`title`, `artist`, `isrc`, `durationSeconds`) e NAO
  //      repassa `fullOnly` ao servidor. A segunda tentativa resolveria pela
  //      MESMA identidade e receberia a MESMA fonte — falhando sempre.
  //   b) Mesmo que funcionasse, ela adicionaria uma espera de rede em TODA
  //      faixa de amostra, sem ganho garantido.
  //
  // Uma versao que nao funciona E que adiciona latencia e pior que a atual.
  // Para implementar a segunda chance de verdade e preciso:
  //   - uma rota que aceite preferencia de completude (`/api/music-resolve`
  //     com um parametro explicito), e
  //   - medicao de que outra fonte realmente tem a faixa, caso a caso.
  //
  // Ate la, o comportamento fica como esta: PREFERE completa, AVISA quando e
  // amostra, e nao baixa amostra. Nao finge que cumpre a regra.
  if (isPreviewOnly(item) && !item.allowPreview) {
    // Nao bloqueia o audio — decisao consciente e registrada. Bloquear sem
    // uma segunda fonte garantida deixaria o usuario sem nada.
    const segundos = previewSecondsFor(item);
    sourceStatus.textContent = `Amostra de ${segundos}s — esta fonte não libera a faixa inteira.`;
  }
  item = setQueue(sourceQueue, item);
  if (restoring || Boolean(item._forcarRenovarStream) || !sameOccurrence(currentTrack, item) || currentTrack?.streamUrl !== item.streamUrl || currentTrack?.videoId !== item.videoId || currentTrack?.spotifyUri !== item.spotifyUri || Boolean(currentTrack?.offlinePlayback) !== Boolean(item.offlinePlayback)) {
    currentTrack = item;
    if (!isYouTubeTrack(item)) {
      youtubePlayer?.pauseVideo?.();
      youtubeStage.hidden = true;
      clearInterval(youtubeProgressTimer);
    }
    if (!isSpotifyTrack(item)) {
      spotifyController?.pause?.();
      spotifyStage.hidden = true;
    }
    let source = item.streamUrl;
    if (typeof source === "string" && source.startsWith("ytmusic:")) {
      const videoId = source.slice("ytmusic:".length);
      // Usa a rota PROXY (/api/ytmusic-stream), não a URL direta do
      // googlevideo. Motivo medido: o <audio> do Chrome pede sempre
      // `Range: bytes=0-`, e o googlevideo responde 403 a esse range aberto
      // em boa parte dos vídeos —” o Chrome então reporta "Format error", que
      // não tem relação com o problema real. O proxy fecha o range e serve
      // os bytes da mesma origem, o que também evita o bloqueio ORB.
      //
      // A sessão visitorData permite a entrega completa; o proxy anuncia clen.
      source = `/api/ytmusic-stream?videoId=${encodeURIComponent(videoId)}${item._forcarRenovarStream ? "&renovar=1" : ""}`;
    }
    if (typeof source === "string" && source.startsWith("soundcloud:")) {
      const trackId = source.slice("soundcloud:".length);
      // O SoundCloud só tem HLS; o servidor costura os segmentos num fluxo
      // contínuo, então o <audio> toca a faixa inteira sem hls.js.
      source = `/api/soundcloud-stream?trackId=${encodeURIComponent(trackId)}`;
    }
    if (typeof source === "string" && source.startsWith("bandcamp:")) {
      // O formato é `bandcamp:BAND_ID:TRACK_ID`. Os DOIS ids são precisos:
      // a API de detalhe do Bandcamp recusa `band_id` vazio com um erro que
      // vem dentro de HTTP 200 (ver src/bandcamp.mjs).
      const [bandId, trackId] = source.slice("bandcamp:".length).split(":");
      // O CDN do Bandcamp já entende Range, então o proxy repassa o pedido
      // em vez de baixar tudo. Faixa completa e seek, sem teto.
      source = `/api/bandcamp-stream?trackId=${encodeURIComponent(trackId)}&bandId=${encodeURIComponent(bandId)}`;
    }
    if (!isYouTubeTrack(item) && !isSpotifyTrack(item)) {
      const previousBlob = playingBlobUrl;
      playingBlobUrl = offline ? URL.createObjectURL(offline.blob) : null;
      if (resumePosition > 0) {
        restorePositionListener = () => {
          if (request.isCurrent() && sameOccurrence(currentTrack, item) && Number.isFinite(audio.duration)) audio.currentTime = Math.min(resumePosition, Math.max(0, audio.duration - .25));
          restorePositionListener = null;
        };
        audio.addEventListener("loadedmetadata", restorePositionListener, { once: true });
      }
      // Loading a new resource restores playbackRate from defaultPlaybackRate.
      // Preserve the selected speed, but keep live streams at normal speed.
      audio.defaultPlaybackRate = item.isLive ? 1 : Number(playbackSpeed.value) || 1;
      audio.playbackRate = audio.defaultPlaybackRate;
      if (!item.isLive) eqCadeia.reaplicarTimescaleSeAtivo?.();
      // A TROCA DE FAIXA DO PROPRIO ELEMENTO. Trocar o `src` corta o audio no
      // meio — se um fade estiver em curso, a rampa agendada apontaria para
      // uma faixa que nao esta mais tocando, e o volume seguiria uma
      // transicao morta.
      motorDeCrossfade?.cancelarFade?.(MOTIVOS_DE_CANCELAMENTO.TROCA_DE_FAIXA);
      audio.src = playingBlobUrl || source;
      if (previousBlob) URL.revokeObjectURL(previousBlob);
    }
    if (isYouTubeTrack(item) || isSpotifyTrack(item)) {
      // Embeds no longer retain a full offline Blob from the previous audio.
      audio.removeAttribute("src");
      audio.load();
      if (playingBlobUrl) URL.revokeObjectURL(playingBlobUrl);
      playingBlobUrl = null;
    }
    playerTitle.textContent = item.name;
    playerArtist.textContent = `${item.creator} · ${nomeDaFonte(item)}`;
    playerArt.alt = `Capa de ${item.name}`;
    loopAB.limpar();
    atualizarUILoopAB();
    jaPulouSilencioNaFaixa = false;
    fadeDeSono?.cancelar?.(true);
    aplicarCapa(playerArt, item.artworkUrl, item);
    atualizarAuraDaFaixa(item, playerArt);
    atualizarWaveformDaFaixa(item);
    atualizarSeloDeAudio();
    atualizarSpotlightTocando();
    playerSource.href = item.externalUrl || "https://audius.co";
    // A atribuição da licença, no lugar onde ela é lida: o player.
    //
    // O selo da lista já mostra o nome curto da licença, mas ele fica para
    // trás quando o usuário aperta "Ouvir". A licença precisa estar visível
    // ENQUANTO a faixa toca —” é isso que "atribuição" quer dizer. Sem isto, o
    // app exigia Creative Commons para aceitar o item e não dizia qual era.
    const licenca = licenseLabel(item);
    if (licenca) {
      playerSource.textContent = `${nomeDaFonte(item)} · ${licenca}`;
      // O título do link ganha o endereço real da licença, para quem quiser
      // conferir os termos. O `licenseUrl` pode ser um URL ou já um texto.
      playerSource.title = /^https?:/i.test(String(item.licenseUrl ?? ""))
        ? `Licença: ${item.licenseUrl}`
        : `Licença: ${licenca}`;
    } else {
      playerSource.textContent = nomeDaFonte(item);
      playerSource.title = "";
    }
    playerProgress.disabled = Boolean(item.isLive);
    playbackSpeed.disabled = Boolean(item.isLive || isSpotifyTrack(item));
    playerVolume.disabled = Boolean(isSpotifyTrack(item));
    lyricsToggle.disabled = Boolean(item.isLive || isSpotifyTrack(item));
    definirProgresso("0");
    playerCurrent.textContent = item.isLive ? "AO VIVO" : "0:00";
    playerDuration.textContent = item.isLive ? "AO VIVO" : formatTime(item.durationSeconds);
    playerDock.hidden = false;
    updateMediaSession(item);
    updateFavoriteUI();
    updateDownloadUI();
    renderQueue();
    lyricsTrackId = null;
    lyricsOffset = loadLyricsOffset(localStorage, item.id);
    lyricsOffsetDisplay.textContent = `${lyricsOffset > 0 ? "+" : ""}${lyricsOffset.toFixed(1).replace(".", ",")} s`;
    lyricsFollow = true;
    lyricsFollowButton.setAttribute("aria-pressed", "true");
    lyricsFollowButton.textContent = "Seguindo letra";
    lyricsLines = [];
    lyricsContent.replaceChildren();
    const deveBuscarLetraAgora = !item.isLive && !isSpotifyTrack(item)
      && (!lyricsPanel.hidden || Boolean(vitrine?.estaAberta?.()) || modoDaLetra === "sempre");
    if (modoDaLetra === "sempre" && !item.isLive && !isSpotifyTrack(item) && !vitrine?.estaAberta?.()) {
      lyricsPanel.hidden = false;
    }
    const vtrOffsetEl = byId("vtr-lyric-offset-val");
    if (vtrOffsetEl) vtrOffsetEl.textContent = `${lyricsOffset > 0 ? "+" : ""}${lyricsOffset.toFixed(1).replace(".", ",")}s`;
    barramentoAudio?.aplicarNormalizacaoDb?.(item?.loudnessDb ?? null, prefNormalizarVolume);
    lyricsStatus.textContent = isSpotifyTrack(item)
      ? "O Embed oficial do Spotify controla os metadados e a reprodução desta faixa."
      : item.isLive
      ? "Letras sincronizadas não estão disponíveis para rádios ao vivo."
      : deveBuscarLetraAgora
      ? "Procurando letra…"
      : "Abra a letra para sincronizar com a faixa.";
    if (item.isLive || isSpotifyTrack(item)) {
      lyricsPanel.hidden = true;
      lyricsToggle.setAttribute("aria-pressed", "false");
    }
    if (vitrine?.estaAberta()) {
      vitrine.atualizar();
    }
    if (deveBuscarLetraAgora) {
      loadLyrics(item);
    }
    recordPlayback(item);
    compatController?.emit("songchange", {
      item: trackSnapshot(item),
      isPaused: activePaused(),
      duration: Math.round((item.durationSeconds ?? 0) * 1000)
    });
  }
  savePlaybackSession();
  if (!isYouTubeTrack(item) && !isSpotifyTrack(item)) audioRequest = request;
  try {
    if (isSpotifyTrack(item)) await playSpotifyEmbed(item, request);
    else if (isYouTubeTrack(item)) await playYouTubeVideo(item, request);
    else await audio.play();
    if (!request.isCurrent()) return;
    pendingTrack = null;
    if (request.isCurrent()) sourceStatus.textContent = `Reproduzindo ${item.name}${item.manualRecording ? ' · escolha manual' : ''}.`;
    if (candidate && request.isCurrent()) {
      try { recordingChoices.save(item, candidate); notify('Gravação lembrada neste navegador.'); }
      catch { notify('O áudio iniciou, mas não foi possível guardar a escolha. Verifique o armazenamento.', true); }
    }
    if (resumePosition > 0 && request.isCurrent() && (isYouTubeTrack(item) || isSpotifyTrack(item))) seekActive(resumePosition);
  }
  catch (playError) {
    if (!request.isCurrent()) return;
    audioAguardandoStream = false;
    if (request.signal?.aborted || playError?.name === "AbortError") return;
    if (playError?.name === "NotAllowedError") {
      sourceStatus.textContent = "A reprodução foi bloqueada. Pressione ouvir novamente.";
      if (!ehViewportCelular()) {
        notify("A reprodução foi bloqueada pelo navegador. Clique em Ouvir novamente.", true);
      }
      return;
    }
    const falhaDeFonteAudio = !isSpotifyTrack(item) && !isYouTubeTrack(item);
    if (falhaDeFonteAudio) {
      if (typeof invalidarPreResolucaoDeHover === "function") invalidarPreResolucaoDeHover(item);
      if (!jaEraTentativaDeFallback && !item.offlinePlayback && !item.isLive && Boolean(item.name)) {
        if (!jaResolveuNestaTentativa) {
          const idFallback = item.id || item.remoteId || item.videoId || item.name;
          const criadorFallback = String(item.creator || item.artist || item.sourceCreator || item.name).trim();
          sourceStatus.textContent = `Buscando fonte alternativa para ${item.name}…`;
          return await playTrack(
            {
              ...item,
              id: idFallback,
              creator: criadorFallback,
              streamUrl: `resolve:${idFallback}`,
              playbackType: "youtube-resolve",
              fullOnly: true,
              _tentouFallbackPublico: true,
              _streamUrlQueFalhou: streamOriginalAntesDeResolver,
            },
            sourceQueue,
            { candidate }
          );
        }
        if (typeof item.streamUrl === "string" && item.streamUrl.startsWith("ytmusic:") && !item._tentouRenovarMesmoVideo) {
          sourceStatus.textContent = `Renovando stream de ${item.name}…`;
          return await playTrack(
            {
              ...item,
              playbackType: "audio",
              _tentouFallbackPublico: true,
              _tentouRenovarMesmoVideo: true,
              _forcarRenovarStream: true,
            },
            sourceQueue,
            { candidate, preResolved: { ...item, _forcarRenovarStream: true, _tentouRenovarMesmoVideo: true } }
          );
        }
      }
      const msgFalhaFonte = item.isLive
        ? "A rádio não respondeu ou usa um formato incompatível. Tente outra estação."
        : "A fonte de áudio desta faixa falhou. Tente outra gravação.";
      sourceStatus.textContent = msgFalhaFonte;
      if (!item.isLive) {
        alternativeTrack = { item, sourceQueue, request };
        if (sourceAlternative) sourceAlternative.hidden = false;
      }
      notify(msgFalhaFonte, true);
      return;
    }
    const msgFalhaEmbed = String(playError?.message || "").trim()
      || "Não foi possível iniciar esta fonte incorporada. Tente outra gravação.";
    sourceStatus.textContent = msgFalhaEmbed;
    notify(msgFalhaEmbed, true);
  }
  } finally {
    if (request.isCurrent()) {
      pendingTrack = null;
      playerDock.setAttribute("aria-busy", "false");
      if (playerDock?.dataset) delete playerDock.dataset.carregando;
      if (currentTrack) {
        restaurarRotuloDockDaFaixaAtual();
      } else if (!dockEstavaVisivelAntes && playerDock) {
        playerDock.hidden = true;
      }
      if (typeof pintarOPlayDeTodos === "function" && activePaused()) {
        pintarOPlayDeTodos("play", currentTrack ? "Continuar" : "Reproduzir");
      }
      atualizarGleamDoDock(false);
      atualizarSpotlightTocando();
    }
  }
}

function adjacentTrack(direction) {
  const anchor = pendingTrack ?? currentTrack;
  if (!queueTracks.length || !anchor) return null;
  const total = queueTracks.length;
  const index = queueTracks.findIndex((item) => sameOccurrence(item, anchor));
  const passo = direction < 0 ? -1 : 1;
  for (let desloc = 1; desloc <= total; desloc += 1) {
    let alvo = index + passo * desloc;
    if (alvo < 0 || alvo >= total) {
      if (repeatMode === 1) alvo = ((alvo % total) + total) % total;
      else return null;
    }
    const cand = queueTracks[alvo];
    if (cand && (!estaBloqueado(bloqueiosEstado, cand) || sameOccurrence(cand, anchor))) {
      return cand;
    }
  }
  return null;
}

const autoplayToggle = byId("queue-autoplay");
autoplayToggle.checked = readStored("roquetify:autoplay", true) !== false;
const queueContinuation = createQueueContinuation({
  search: (...args) => remoteService.search(...args),
  fetchSameArtist: async (seed, signal) => {
    const { params } = montarParamsRadioParaFaixa(seed, { sameArtist: true, limit: 30 });
    const resp = await fetch(`/api/music-related?${params.toString()}`, {
      headers: { accept: "application/json" },
      signal,
    });
    if (!resp.ok) return { items: [] };
    return resp.json();
  },
  apply: (item) => playTrack({ ...item, _autoContextual: true }, [...queueTracks, { ...item, _autoContextual: true }]),
  status: (message) => { sourceStatus.textContent = message; }
});
autoplayToggle.addEventListener("change", () => {
  writeStored("roquetify:autoplay", autoplayToggle.checked);
  queueContinuation.cancel();
  prefetchDisparadoPara = null;
  atualizarFilaContextualAoAlternarModo();
});

/**
 * ANTECIPAÇÃO DA PRÓXIMA FAIXA (prefetch).
 *
 * O PROBLEMA MEDIDO: quando a faixa acabava, `playAdjacent` chamava
 * `queueContinuation.start()`, que fazia uma BUSCA DE REDE antes de tocar —
 * com timeout de 10 s. A próxima faixa só começava a ser procurada no instante
 * em que a anterior terminava, e o usuário via o silêncio. A demora variava
 * conforme a fonte porque a busca varia: a de Bandcamp responde rápido, a de
 * SoundCloud tem de baixar segmentos.
 *
 * A CORREÇÃO: disparar a resolução ANTECIPADAMENTE, quando faltam
 * JANELA_PREFETCH segundos para o fim. No `ended`, `consume()` aplica o
 * resultado que já está em memória — sem espera.
 *
 * CUIDADOS:
 *  - Só dispara se a fila não tem próxima (se tem, não há o que buscar).
 *  - Só dispara uma vez por faixa (`prefetchDisparadoPara`).
 *  - Só quando online e o autoplay está ligado (é o que decide continuar).
 *  - Previews/live não continuam — não são faixa completa.
 */
const JANELA_PREFETCH = 15;
let prefetchDisparadoPara = null;

function talvezPrepararProxima() {
  const faixa = currentTrack;
  if (!faixa || pendingTrack) return;
  if (prefetchDisparadoPara === faixa.id) return;
  if (navigator.onLine === false) return;
  if (faixa.isLive || isPreviewOnly(faixa)) return;

  const total = activeDuration();
  if (!Number.isFinite(total) || total <= 0) return;
  if (total - audio.currentTime > JANELA_PREFETCH) return;

  const proxima = adjacentTrack(1);
  if (!proxima && !autoplayToggle.checked) return;
  if (proxima) {
    const decisao = antecipacaoDaProxima.devePedir({
      proxima,
      posicaoSegundos: audio.currentTime,
      duracaoSegundos: total,
      isLive: Boolean(faixa.isLive),
      crossfadeSegundos: segundosEfetivos(preferenciaDeCrossfade, {
        duracaoSegundos: total, isLive: Boolean(faixa.isLive),
      }),
    });
    if (decisao.pedir) {
      const geracaoDoPedido = antecipacaoDaProxima.geracao;
      const promessa = proxima.playbackType === "youtube-resolve"
        ? Promise.resolve(remoteService.resolve(proxima))
        : Promise.resolve(proxima.streamUrl ? { ...proxima } : null);
      void promessa
        .then((resolvido) => {
          const streamHttp = streamUrlParaAudio(resolvido?.streamUrl ?? "");
          if (!streamHttp || streamHttp.startsWith("resolve:")) return;
          const itemPronto = resolvido && typeof resolvido === "object"
            ? { ...proxima, ...resolvido, id: proxima.id, name: proxima.name, creator: proxima.creator }
            : proxima;
          const guardou = antecipacaoDaProxima.guardar({
            geracaoDoPedido,
            item: itemPronto,
            url: streamHttp,
            resolved: resolvido,
          });
          if (guardou && !transicaoDeCrossfade?.emTransicao) {
            const b = byId("audio-player-b");
            if (b && b.getAttribute("src") !== streamHttp) {
              b.preload = "auto";
              b.src = streamHttp;
              b.load();
            }
          }
        })
        .catch(() => {});
      return;
    }
  }

  if (proxima) return;

  prefetchDisparadoPara = faixa.id;
  const excluidos = [...queueTracks, ...readPlaybackHistory().slice(0, 30)];
  void queueContinuation.prepare(faixa, excluidos).catch(() => {});
}

let handoffGaplessEmCurso = false;

function tentarHandoffGapless(total) {
  const proxima = adjacentTrack(1);
  if (!proxima) return false;
  const b = byId("audio-player-b");
  const prebufferPronto = Boolean(b && b.readyState >= 2);
  const decisao = antecipacaoDaProxima.deveHandoffGapless?.({
    proxima,
    posicaoSegundos: audio.currentTime,
    duracaoSegundos: total,
    crossfadeSegundos: 0,
    isLive: Boolean(currentTrack?.isLive),
    prebufferPronto,
  });
  if (!decisao?.trocar) return false;
  const pronta = antecipacaoDaProxima.consumir(currentTrack);
  if (!pronta?.item || !pronta?.url) return false;
  handoffGaplessEmCurso = true;
  try {
    aplicarTransicaoNoPrincipal(pronta.item, pronta.url, 0);
  } finally {
    handoffGaplessEmCurso = false;
  }
  return true;
}

function talvezFazerCrossfade() {
  if (transicaoDeCrossfade.emTransicao || handoffGaplessEmCurso) return;
  if (!currentTrack || pendingTrack) return;
  if (isYouTubeTrack() || isSpotifyTrack()) return;

  const total = activeDuration();
  const segundos = segundosEfetivos(preferenciaDeCrossfade, {
    duracaoSegundos: total,
    isLive: Boolean(currentTrack.isLive),
  });
  if (segundos <= 0) {
    tentarHandoffGapless(total);
    return;
  }

  const proxima = adjacentTrack(1);
  const decisao = antecipacaoDaProxima.deveFazerFade({
    proxima,
    posicaoSegundos: audio.currentTime,
    duracaoSegundos: total,
    crossfadeSegundos: segundos,
    isLive: Boolean(currentTrack.isLive),
  });
  if (!decisao.fazer) return;

  const pronta = antecipacaoDaProxima.consumir(currentTrack);
  if (!pronta) return;

  transicaoDeCrossfade.comecar({
    item: pronta.item,
    url: pronta.url,
    duracaoSegundos: segundos,
  });
}

function playAdjacent(direction) {
  // Uma troca manual invalida a antecipação: a próxima "natural" deixou de
  // ser a próxima real. `cancel()` já limpa o resultado guardado.
  if (direction !== 1) queueContinuation.cancel();

  const item = adjacentTrack(direction);
  if (item) {
    let preResolved = null;
    if (direction === 1) {
      const pronta = antecipacaoDaProxima.consumir(currentTrack);
      if (pronta?.item?.id === item.id && pronta.resolved) {
        preResolved = pronta.resolved;
      }
      antecipacaoDaProxima.invalidar("troca-de-faixa");
    }
    return playTrack(item, queueTracks, preResolved ? { preResolved } : {});
  }

  if (direction > 0 && autoplayToggle.checked && currentTrack && !currentTrack.isLive && !pendingTrack && navigator.onLine !== false) {
    // CAMINHO RÁPIDO: se a antecipação já resolveu a próxima, aplica agora.
    if (queueContinuation.isReady(currentTrack)) {
      return queueContinuation.consume(currentTrack);
    }
    // Lento (só acontece se a antecipação não deu tempo): busca e aplica.
    return queueContinuation.start(currentTrack, [...queueTracks, ...readPlaybackHistory().slice(0, 30)]);
  }
  // =========================================================================
  // O `(16)` E O `(7)` DO OPERADOR — e sao o MESMO defeito
  // =========================================================================
  // ***As palavras dele:***
  //
  //     `(7)`  "na fila nao sei oq significam aqueles botoes la em cima"
  //     `(16)` "quando a fila acabar, tocar uma musica relacionada por gosto
  //             e semelhanca"
  //
  // -------------------------------------------------------------------------
  // MEDIDO em 22/10/2026, com `sondas/o-fim-da-fila-em-execucao.py`
  // -------------------------------------------------------------------------
  //
  //     autoplayLigado ......... ** false **
  //     autoplayGuardado ....... ** "false" **   (gravado)
  //     e o unico escritor desse valor e o proprio interruptor (`L4670`)
  //
  // ***E o HTML nasce `checked`, e o `readStored` tem `true` por padrao*** -
  // *logo quem o desligou foi um **clique**, e nao um defeito de codigo.*
  //
  // -------------------------------------------------------------------------
  // E AQUI ESTAVA O SILENCIO
  // -------------------------------------------------------------------------
  // ***Com o interruptor desligado, a funcao saia sem fazer NADA.*** *A fila
  // acabava, a musica parava, e o operador nao recebia sinal nenhum - nem que
  // havia uma opcao, nem onde ela estava.*
  //
  // > ### ***"E e exactamente a queixa dele: *o botao existe, faz a fila seguir
  // > ### sozinha, e ele nao sabia o que era."***
  //
  // -------------------------------------------------------------------------
  // A CORRECCAO: dizer PORQUE parou, e ONDE se liga
  // -------------------------------------------------------------------------
  // ***Nao ligo nada por ele*** - *seria mudar uma preferencia sem o avisar.*
  // ***Digo-lhe o nome do controle, com as palavras dele (`L686` do HTML):***
  // *"Continuar com musicas do mesmo artista ao terminar a fila".*
  //
  // > ### ***"Um interruptor que ninguem entende e o mesmo que um interruptor
  // > ### que nao existe."***
  // =======================================================================
  //
  // =======================================================================
  // 2026-10-28 — A CAIXA DESLIGADA PASSA A SUGERIR, EM VEZ DE SO' AVISAR
  // =======================================================================
  // *O operador:*
  //
  //   » ***«se a opcao estiver desligada entao isso automaticamente faz com que
  //   » musicas similares a que esta sendo escutada atualmente aparecam na fila»***
  //
  //   » ***«esse e o mesmo sistema do Spotify quando uma musica acaba»***
  //
  // *MEDIDO antes desta mudanca:* *com a caixa desligada, este ramo fazia
  // **so' um aviso** — *a fila parava, e o operador ia procurar musica a mao.*
  //
  // *E o que se passa a fazer, e o **modelo do Spotify**:*
  //
  //     caixa LIGADA    -> top do MESMO artista      (o `queueContinuation`)
  //     caixa DESLIGADA -> o artista E os parecidos   (aqui, `/api/music-related`)
  //
  // ***A rota `/api/music-related` ja' existia desde antes e ate' 25/10 ninguem
  // a chamava*** *— *e' o `deezerArtistRadio`: top do artista **+ top dos 3
  // relacionados**, deduplicado (`server.mjs:947-963`).* *MEDIDA a correr:*
  // *`HTTP 200` com 12 itens.*
  //
  // *E o `escolherRelacionadas()` (em `relacionadas.mjs`, **14 testes**) filtra o
  // que nao serve — *previas, parciais, ao vivo, indisponiveis, o que ja' esta' na
  // fila e o que ja' se ouviu — *e devolve **o motivo** quando nao acrescenta
  // nada, para o silencio nunca mais ser a resposta.*
  //
  // *As 12 de uma vez, e **pela ordem do servidor**:* *o `deezerArtistRadio` poe
  // o mesmo artista a' frente **de proposito**, e reordenar seria eu a decidir
  // melhor do que a fonte sem medir. E' tambem o que o Spotify faz — *enche a
  // fila, nao deita uma faixa.*
  // =======================================================================
  if (direction > 0 && currentTrack && !autoplayToggle.checked) {
    return encherComRelacionadas(currentTrack);
  }
}

/**
 * ***Enche a fila com as relacionadas da faixa que acabou*** *— *o caminho da
 * caixa desligada.*
 *
 * *Devolve uma `Promise<boolean>` como o `playAdjacent`:* *`true` se tocou algo.*
 *
 * *E nao falha em silencio:* *cada motivo do `escolherRelacionadas` vira uma
 * frase para o utilizador — *a mesma licao que o `queue-continuation` nao
 * aprendeu.*
 */
async function encherComRelacionadas(faixa) {
  const canon = artistaETituloCanonicosDaFaixa(faixa);
  const nome = canon.artista;
  if (!nome) {
    notify('Fim da fila. Esta faixa não tem artista — não há como procurar parecidas.');
    return false;
  }
  if (navigator.onLine === false) {
    notify('Fim da fila. Sem rede, não há como procurar músicas parecidas.');
    return false;
  }

  sourceStatus.textContent = `Procurando músicas parecidas com ${nome}…`;
  let itens = [];
  try {
    const { params } = montarParamsRadioParaFaixa(faixa, { sameArtist: false, limit: 50 });
    const resposta = await fetch(
      `/api/music-related?${params.toString()}`,
      { headers: { accept: 'application/json' } },
    );
    if (!resposta.ok) {
      notify(`Fim da fila. A busca de parecidas respondeu ${resposta.status}.`, true);
      return false;
    }
    const dados = await resposta.json();
    itens = Array.isArray(dados?.items) ? dados.items : [];
  } catch {
    notify('Fim da fila. Não foi possível buscar parecidas agora.', true);
    return false;
  }

  const { acrescentar, motivo } = escolherRelacionadas({
    itens: filtrarNaoBloqueados(itens, bloqueiosEstado),
    fila: queueTracks,
    historico: readPlaybackHistory(),
    limite: 50,
  });

  if (!acrescentar.length) {
    // ***o motivo vem da funcao pura — *nao se inventa uma frase nova aqui***
    notify(`Fim da fila. ${motivo.charAt(0).toUpperCase()}${motivo.slice(1)}.`);
    return false;
  }

  // *toca a primeira e poem as restantes a' frente da fila, pela ordem do servidor*
  const [primeira, ...resto] = acrescentar;
  // *o `effectsOf` nao existe: a fila e' o `queueTracks`, e o `playTrack` recebe-a*
  playTrack(primeira, [...queueTracks, ...resto]);
  notify(`Fim da fila — ${acrescentar.length} parecidas com «${nome}».`);
  return true;
}

function handleTrackEnded() {
  if (!currentTrack || pendingTrack || lastEndedTrack === currentTrack) return;
  lastEndedTrack = currentTrack;
  prefetchDisparadoPara = null;
  pintarOPlayDeTodos("play", "Recomeçar");
  if (temporizadorDeSono?.notificarFimDeFaixa?.()) return;
  if (repeatMode === 2) {
    seekActive(0);
    Promise.resolve(playActive()).catch(() => { sourceStatus.textContent = "Pressione ouvir para repetir a faixa."; });
  } else playAdjacent(1);
}

// A carga inicial: le o valor salvo UMA vez, e o dono o aplica no `<audio>` e
// no player do YouTube ao registrar os destinos. O `playerVolume.value` quem
// escreve e o `aoMudar` do dono — nao ha caminho paralelo.
const volumeInicial = normalizePlaybackSession({ volume: localStorage.getItem(VOLUME_KEY) ?? .8 }).volume;

// ===========================================================================
// O DONO DO VOLUME — uma fonte de verdade em vez de oito pontos de escrita
// ===========================================================================
// MEDIDO em 20/10/2026: o app escrevia em `audio.volume` em OITO lugares, e em
// QUATRO deles espelhava a mao em `youtubePlayer.setVolume(volume * 100)`.
// Se um desses quatro fosse esquecido numa manutencao, o player do YouTube
// ficaria dessincronizado e o usuario ouviria DOIS volumes diferentes
// conforme a faixa viesse do YouTube ou de outra fonte.
//
// Aqui os dois passam a ser destinos do MESMO dono: separa-los fica impossivel.
//
// E ha um segundo motivo, que ainda nao esta ativo: no dia em que o Web Audio
// assumir a saida (crossfade, gapless), `audio.volume` PARA DE TER EFEITO — o
// som passa a sair pela AudioContext. Sem este dono, o slider, as teclas +/-
// e a restauracao de sessao ficariam inertes SEM ERRO NENHUM.
//
// Com ele, ligar o Web Audio passa a ser acrescentar UM destino aqui.
const NORMALIZAR_VOLUME_KEY = "roquetify:normalizar-volume";
let prefNormalizarVolume = readStored(NORMALIZAR_VOLUME_KEY, true) !== false;
const barramentoAudio = obterOuCriarBarramentoAudio({
  audioA: audio,
  audioB: byId("audio-player-b"),
});

const donoDoVolume = criarDonoDeVolume({
  iniciais: volumeInicial,
  aoMudar: (valor) => {
    // A interface e a persistencia acompanham qualquer mudanca de volume,
    // venha ela do slider, das teclas, da API ou de um fade futuro.
    playerVolume.value = String(valor);
    const vtrVol = byId("vtr-volume");
    if (vtrVol && Number(vtrVol.value) !== Number(valor)) vtrVol.value = String(valor);
    localStorage.setItem(VOLUME_KEY, String(valor));
  },
});
for (const destino of destinosDeVolume({
  audio,
  audioB: byId("audio-player-b"),
  barramento: barramentoAudio,
  getYoutubePlayer: () => youtubePlayer,
})) {
  donoDoVolume.registrar(destino);
}

audio.addEventListener("loadstart", () => {
  if (isYouTubeTrack() || isSpotifyTrack()) return;
  audioAguardandoStream = true;
  atualizarSpotlightTocando();
});
audio.addEventListener("playing", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
});
audio.addEventListener("emptied", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
});
audio.addEventListener("play", () => {
  if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) return;
  void barramentoAudio.retomar?.();
  lastEndedTrack = null;
  pintarOPlayDeTodos("pause", "Pausar");
  marcarQueEstaTocando(true);
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
  compatController?.emit("onplaypause", { isPaused: false, item: trackSnapshot(currentTrack) });
  if (typeof enviarEstadoPlayerElectron === "function") enviarEstadoPlayerElectron(true);
  if (typeof agendarIdleCinemaVitrine === "function") agendarIdleCinemaVitrine();
  savePlaybackSession();
});
audio.addEventListener("pause", () => {
  audioAguardandoStream = false;
  if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) {
    atualizarSpotlightTocando();
    return;
  }
  pintarOPlayDeTodos("play", "Continuar");
  marcarQueEstaTocando(false);
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
  compatController?.emit("onplaypause", { isPaused: true, item: trackSnapshot(currentTrack) });
  if (typeof enviarEstadoPlayerElectron === "function") enviarEstadoPlayerElectron(true);
  if (typeof cancelarIdleCinemaVitrine === "function") cancelarIdleCinemaVitrine();
  savePlaybackSession();
});
audio.addEventListener("timeupdate", () => {
  // A BARRA DA TELA DE BLOQUEIO VEM ANTES DA GUARDA.
  // A guarda abaixo diz "este evento so interessa quando o <audio> e o player
  // ativo" — verdade para o resto do handler, e FALSA para a barra, que
  // precisa do proprio tempo nos tres caminhos. `activePosition()` ja sabe de
  // quem e a vez.
  atualizarPosicaoNaTelaDeBloqueio();
  // ===========================================================================
  // O `(2)` DO OPERADOR — a barra de duracao DA VITRINE
  // ===========================================================================
  // ***MEDIDO em 22/10/2026, com `sondas/a-barra-em-cinco-instantes.py`, com som a andar:***
  //
  //     #player-current ....... ** 0:50 **    (o dock)
  //     #player-duration ...... ** 2:55 **    (o dock)
  //     #vtr-decorrido ........ ** 0:00 **    <<< ** A VITRINE, A ZERO **
  //     #vtr-duracao .......... ** 0:00 **    <<< ** A VITRINE, A ZERO **
  //
  // ---------------------------------------------------------------------------
  // E A CAUSA E A GUARDA DA LINHA SEGUINTE
  // ---------------------------------------------------------------------------
  //     L4907  if (** isYouTubeTrack() ** || isSpotifyTrack() || !audioRequest?.isCurrent()) ** return **;
  //     L4913  playerCurrent.textContent = …        <<< ** NUNCA CHEGA AQUI **
  //
  // ***O `timeupdate` sai cedo para uma faixa do YouTube — *e a faixa do YouTube
  // e o caso NORMAL, nao a excepcao.***
  //
  // > ### ***"As linhas que escrevem o tempo estao DEPOIS da guarda — *logo, para
  // > ### uma faixa do YouTube, nada e escrito: *nem no dock, nem na vitrine."***
  //
  // ---------------------------------------------------------------------------
  // E A CORRECCAO: o tempo decorrido nao depende de a fonte ser o YouTube
  // ---------------------------------------------------------------------------
  // ***O `audio.currentTime` e a `activeDuration()` existem para **qualquer**
  // faixa — *e sao exactamente o que a barra mostra.***
  //
  // ***Logo a escrita do tempo sobe para ANTES da guarda, e alimenta os DOIS
  // sitios: *os do dock, e os tres da vitrine.***
  //
  // > ### ***"E o `#vtr-progresso` passa a andar sozinho — *porque ate agora so
  // > ### respondia ao arrastar."***
  // ===========================================================================
  const totalDaBarra = activeDuration();
  if (!seekController.pending) {
    const vivo = currentTrack?.isLive === true;
    const decorrido = vivo ? "AO VIVO" : formatTime(audio.currentTime);
    const duracao = vivo ? "AO VIVO" : formatTime(totalDaBarra);
    const porcento = !vivo && Number.isFinite(totalDaBarra) && totalDaBarra > 0
      ? String((audio.currentTime / totalDaBarra) * 100) : "0";
    // **1. O dock.**
    playerCurrent.textContent = decorrido;
    playerDuration.textContent = duracao;
    definirProgresso(porcento);
    playerProgress.setAttribute("aria-valuetext", `${decorrido} de ${duracao}`);
    // **2. E A VITRINE** - *os tres que ninguem alimentava.*
    if (vtrDecorrido) vtrDecorrido.textContent = decorrido;
    if (vtrDuracao) vtrDuracao.textContent = duracao;
    if (vtrProgresso) {
      vtrProgresso.value = porcento;
      // **E so escrevo o `max` quando ele muda** - *o slider da vitrine e 0-100.*
      vtrProgresso.setAttribute("aria-valuetext", `${decorrido} de ${duracao}`);
    }
  }
  if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) return;
  // ===========================================================================
  // 2026-10-28 — AQUI ESTAVA UM BLOCO QUE REESCREVIA O QUE JA' TINHA SIDO ESCRITO
  // ===========================================================================
  // *O `ponytail`, «delete beats addition».* *Eram oito linhas:*
  //
  //     const total = activeDuration();
  //     if (!seekController.pending) {
  //       playerCurrent.textContent  = currentTrack?.isLive ? "AO VIVO" : formatTime(audio.currentTime);
  //       playerDuration.textContent = currentTrack?.isLive ? "AO VIVO" : formatTime(total);
  //       definirProgresso(...);
  //       playerProgress.setAttribute("aria-valuetext", ...);
  //     }
  //
  // ***Os quatro nos sao OS MESMOS que a barra escreve acima (`L8304-8307`),
  // com a MESMA condicao (`!seekController.pending`) e o MESMO valor*** —
  // *`decorrido`/`duracao`/`porcento` sao exactamente*
  // *`formatTime(audio.currentTime)`, `formatTime(total)` e a razao entre eles.*
  //
  // *E o bloco de cima faz **mais**:* *alimenta tambem a vitrine
  // (`vtrDecorrido`, `vtrDuracao`, `vtrProgresso`).*
  //
  // ***Logo o de baixo so' podia: republicar os mesmos quatro atributos a cada
  // `timeupdate` — ~4 vezes por segundo, para sempre.***
  // ===========================================================================
  compatController?.emit("onprogress", Math.round(audio.currentTime * 1000));
  // A BARRA DA TELA DE BLOQUEIO. Vai aqui, e nao num `setInterval` proprio:
  // o `timeupdate` ja roda e ja calculou a duracao (`totalDaBarra`, no topo
  // desta funcao — *antes do `return`, logo vale tambem para YouTube e
  // Spotify*). Um timer a mais seria uma segunda fonte para o mesmo numero —
  // e as duas divergiriam.
  if (loopAB.deveVoltarParaA(audio.currentTime)) {
    const est = loopAB.estado();
    if (est.a !== null) {
      seekActive(est.a);
      return;
    }
  }
  if (skipSilenceEnabled && !jaPulouSilencioNaFaixa && currentTrack && !currentTrack.isLive && !pendingTrack && !audio.paused) {
    const durTotal = activeDuration();
    let rmsAtual = NaN;
    const noAnalisador = visualizadorNo?.analisador ?? visualizadorNo;
    if (noAnalisador && typeof noAnalisador.getFloatTimeDomainData === "function") {
      if (!silencioPcmBuffer || silencioPcmBuffer.length !== noAnalisador.fftSize) {
        silencioPcmBuffer = new Float32Array(noAnalisador.fftSize || 256);
      }
      try {
        noAnalisador.getFloatTimeDomainData(silencioPcmBuffer);
        rmsAtual = calcularRmsPcm(silencioPcmBuffer);
      } catch { rmsAtual = NaN; }
    }
    if (devePularSilencioFinal({
      habilitado: skipSilenceEnabled,
      tempoAtual: audio.currentTime,
      duracao: durTotal,
      rmsAtual,
      jaPulouNestaFaixa: jaPulouSilencioNaFaixa,
    })) {
      jaPulouSilencioNaFaixa = true;
      notify("Silêncio final pulado");
      playAdjacent(1);
      return;
    }
  }
  syncLyrics();
  // Aproveita o timeupdate (que já roda continuamente) para antecipar a
  // próxima faixa. A função se protege com guarda própria e só faz trabalho
  // de rede uma vez por faixa, nos últimos segundos.
  talvezPrepararProxima();
  // E, se o crossfade estiver ligado, decide se é hora de começar o fade.
  // **Ordem deliberada: depois do `talvezPrepararProxima`.** O fade exige a URL
  // da próxima pronta; se esta chamada viesse antes, o primeiro tick veria a
  // URL ainda não resolvida e o fade esperaria mais um tick.
  talvezFazerCrossfade();
  const sessionSecond = Math.floor(audio.currentTime / 5);
  if (sessionSecond !== lastSessionSecond) {
    lastSessionSecond = sessionSecond;
    savePlaybackSession();
  }
  if (typeof enviarEstadoPlayerElectron === "function") enviarEstadoPlayerElectron(false);
});
// ===========================================================================
// A RECUPERACAO DE REDE — o que o celular precisa
// ===========================================================================
// MEDIDO: o app tratava UM caso de erro de audio (`error`) e **nao escutava
// `stalled`, `waiting`, `offline` nem `online`**.
//
// **No celular isso e o pior tipo de falha.** O aparelho troca de Wi-Fi para
// dados, entra em elevador, perde sinal — e:
//
//   - a troca de rede deixa o `<audio>` em `waiting`, **NAO em `error`**;
//   - o `stalled` dispara e o audio **congela sem erro nenhum**;
//   - e quando a rede VOLTA, **nada retoma**.
//
// *Um erro avisa. Um congelamento silencioso parece que o app travou.*
//
// ESTADO: `travadaPorRede` guarda se o congelamento foi por rede. E o que
// permite retomar sem retomar o que travou por outro motivo.
let travadaPorRede = false;

audio.addEventListener("waiting", () => {
  // SEM GUARDA DE PROVEDOR. O audio do YouTube passa por este mesmo `<audio>`
  // (o servidor faz proxy em `/api/ytmusic-stream`) — medido. A guarda do
  // `timeupdate` existe porque a POSICAO do YouTube vem do player proprio;
  // **na perda de rede a razao nao vale: o `<audio>` e o elemento que sofre.**
  // `waiting` = o navegador quer tocar e nao tem dados. Pode ser buffer normal
  // (a faixa continua sozinha) ou rede caida. Nao da para distinguir AQUI —
  // entao nao se avisa nada. O aviso vem do `stalled`, que e mais teimoso.
  travadaPorRede = true;
  audioAguardandoStream = true;
  atualizarSpotlightTocando();
});

audio.addEventListener("stalled", () => {
  // SEM GUARDA DE PROVEDOR, pelo mesmo motivo do `waiting`.
  // `stalled` = o navegador esta tentando baixar e nao chega nada. Isso nao e
  // buffer normal. Aqui sim vale dizer algo — e sem prometer retomada.
  travadaPorRede = true;
  sourceStatus.textContent = currentTrack?.isLive
    ? "A rádio parou de responder. Tentando reconectar."
    : "A rede caiu no meio da faixa. Ela retoma quando a conexão voltar.";
});

window.addEventListener("offline", () => {
  // Avisa UMA vez. O `offline` do navegador e a unica fonte honesta deste
  // sinal — `navigator.onLine === true` NAO prova que a rede funciona (um
  // captive portal devolve `true` e nada carrega).
  //
  // SEM GUARDA DE PROVEDOR: com uma faixa do YouTube tocando, o `<audio>` e o
  // elemento que sofre a perda de rede — medido. A guarda bloquearia o aviso
  // **justamente no caminho mais usado**.
  travadaPorRede = true;
  notify("Sem conexão. A faixa atual retoma quando a rede voltar.");
});

window.addEventListener("online", () => {
  // =======================================================================
  // A VOLTA DA REDE — e por que NAO se reinicia a faixa
  // =======================================================================
  // Retomar do zero perderia a posicao: quem estava no minuto 3 de 5 voltaria
  // ao comeco. O certo e so pedir para o elemento continuar — ele mantem o
  // `currentTime` e recarrega o que falta.
  //
  // E so se a faixa estava parada POR REDE: uma pausa do usuario nao pode ser
  // desfeita. `travadaPorRede` e o que separa as duas.
  if (!travadaPorRede) return;
  travadaPorRede = false;
  if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) return;
  if (audio.paused && currentTrack) {
    // `play()` recarrega e continua de onde parou. Se falhar, o usuario ainda
    // tem o botao — e a mensagem de erro acima explica o que houve.
    audio.play().catch(() => {});
    notify("Conexão de volta.");
  }
});

audio.addEventListener("error", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
  if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) return;
  if (pendingTrack) return;
  sourceStatus.textContent = currentTrack?.isLive
    ? "A rádio não respondeu ou usa um formato incompatível. Tente outra estação."
    : "A fonte de áudio não respondeu. Tente reproduzir novamente.";
  if (currentTrack && !currentTrack.isLive) {
    alternativeTrack = { item: currentTrack, sourceQueue: queueTracks, request: audioRequest };
    if (sourceAlternative) sourceAlternative.hidden = false;
  }
});
audio.addEventListener("ended", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
  if (isYouTubeTrack() || isSpotifyTrack() || !audioRequest?.isCurrent()) return;

  // =========================================================================
  // O PULO DUPLO — e este `return` e o que o impede
  // =========================================================================
  // O `audio` continua tocando a faixa A durante o crossfade. Quando A
  // termina, este `ended` dispara — e `handleTrackEnded` avancaria a fila
  // **sobre uma transicao que o crossfade JA consumiu**.
  //
  // Resultado sem esta guarda: a faixa B toca, e o app **pula para a C**.
  //
  // A guarda se desfaz sozinha quando a transicao termina (`deveIgnorarEnded`
  // passa a devolver `false`), entao a fila volta a avancar normalmente.
  if (transicaoDeCrossfade.deveIgnorarEnded()) return;

  const completion = assessPlaybackCompletion(
    currentTrack,
    audio.currentTime,
    currentTrack?.durationSeconds || audio.duration,
    audioScopes
  );
  if (completion.status === "unexpected-short") {
    const percentual = Math.max(0, Math.min(100, Math.round(completion.ratio * 100)));
    sourceStatus.textContent = `A fonte terminou antes do esperado (${percentual}% da faixa). Tente outra fonte.`;
    notify("A fonte de áudio terminou antes do esperado.", true);
  }
  if (completion.status === "unknown-position") {
    sourceStatus.textContent = "Não foi possível verificar a posição final do áudio. Tente novamente ou avance para a próxima faixa.";
    notify("Não foi possível verificar a posição final do áudio.", true);
  }
  // EOF may advance unknown-duration/live media without proving a full recording.
  // Invalid positions and truncated sources require an explicit recovery action.
  if (["complete", "expected-limit", "unknown-duration", "live-ended"].includes(completion.status)) handleTrackEnded();
});
function irParaFaixaAnteriorOuReiniciar() {
  if (currentTrack && !currentTrack.isLive && activePosition() > 3) {
    seekActive(0);
    return;
  }
  playAdjacent(-1);
}

playerToggle.addEventListener("click", () => { if (activePaused()) playActive(); else pauseActive(); });
playerPrevious.addEventListener("click", () => irParaFaixaAnteriorOuReiniciar());
playerNext.addEventListener("click", () => playAdjacent(1));
sourceAlternative.addEventListener("click", () => {
  const candidate = alternativeTrack;
  if (!candidate?.request.isCurrent()) return;
  const idAlt = candidate.item.id || candidate.item.remoteId || candidate.item.name;
  const urlFalha = (typeof candidate.item.streamUrl === "string" && !candidate.item.streamUrl.startsWith("resolve:"))
    ? candidate.item.streamUrl
    : String(candidate.item._streamUrlQueFalhou ?? "");
  playTrack(
    {
      ...candidate.item,
      id: idAlt,
      streamUrl: `resolve:${idAlt}`,
      playbackType: "youtube-resolve",
      fullOnly: true,
      _tentouFallbackPublico: true,
      _streamUrlQueFalhou: urlFalha,
    },
    candidate.sourceQueue
  );
});
recordingUI = setupRecordingChoice({
  getTrack: () => recordingTarget ?? currentTrack,
  getChoice: track => recordingChoices.get(track),
  choose: (track, candidate) => playTrack(track, queueTracks, { candidate }),
  reset: track => {
    try { recordingChoices.remove(track); }
    catch { notify('Não foi possível esquecer a gravação. Verifique o armazenamento.', true); return; }
    void playTrack({ ...track, manualRecording: true }, queueTracks);
  },
  notify
});
playerShuffle.addEventListener("click", () => {
  shuffleEnabled = !shuffleEnabled;
  playerShuffle.setAttribute("aria-pressed", String(shuffleEnabled));
  playerShuffle.setAttribute("aria-label", shuffleEnabled ? "Desativar ordem aleatória" : "Ativar ordem aleatória");
  if (shuffleEnabled) {
    if (queueTracks.length > 1) {
      const idxAtual = currentTrack ? queueTracks.findIndex((t) => sameOccurrence(t, currentTrack)) : -1;
      const res = embaralharFilaPreservandoAtual(queueTracks, idxAtual);
      queueBeforeShuffle = res.filaOriginal;
      queueTracks = res.filaEmbaralhada;
      renderQueue();
      if (vitrine?.estaAberta?.()) vitrine.atualizar();
    }
    notify("Ordem aleatória ativada (Fisher-Yates)");
  } else {
    if (Array.isArray(queueBeforeShuffle) && queueBeforeShuffle.length) {
      const res = desembaralharFila(queueBeforeShuffle, currentTrack);
      queueTracks = res.fila;
      queueBeforeShuffle = null;
      renderQueue();
      if (vitrine?.estaAberta?.()) vitrine.atualizar();
    }
    notify("Ordem original da fila restaurada");
  }
  compatController?.emit("queue_update", queueSnapshot());
  savePlaybackSession();
});
playerRepeat.addEventListener("click", () => {
  repeatMode = (repeatMode + 1) % 3;
  playerRepeat.setAttribute("aria-pressed", String(repeatMode > 0));
  mostrarIcone(playerRepeat, repeatMode === 2 ? "one" : repeatMode === 1 ? "all" : "off");
  playerRepeat.setAttribute("aria-label", repeatMode === 0 ? "Ativar repetição da fila" : repeatMode === 1 ? "Repetir uma faixa" : "Desativar repetição");
  notify(repeatMode === 0 ? "Repetição desativada" : repeatMode === 1 ? "Repetindo a fila" : "Repetindo esta faixa");
  savePlaybackSession();
});
playerFavorite.addEventListener("click", () => { if (currentTrack) toggleFavorite(currentTrack); });
// ===========================================================================
// O `(1)` DO OPERADOR — o `⊕` AO LADO DA CAPA
// ===========================================================================
// **As palavras dele:**
//
//     "ainda falta o botao de mais ao lado da capa da musica ali que teria a
//      funçao de adicionar as musica curtidas ou a outras playlist assim como
//      no spotify"
//
// ***E depois, quando eu perguntei se era uma coisa ou outra:***
//
//     "( as duas coisas como no spotify)"
//
// ---------------------------------------------------------------------------
// AS DUAS COISAS, E ONDE CADA UMA VIVE
// ---------------------------------------------------------------------------
//     o CORACAO (`#player-favorite`) .... curte NUM TOQUE      <<< ja existia
//     o `⊕` (`#player-add-playlist`) ... ESCOLHE a playlist    <<< e este
//
// > ***"Nao se estorvam: *o coracao diz SE guardei, e o `⊕` diz ONDE."***
//
// ---------------------------------------------------------------------------
// E NAO HA LOGICA NOVA AQUI
// ---------------------------------------------------------------------------
// ***O `openTrackMenu` ja monta a lista toda:*** *le as playlists gravadas,
// marca as que ja tem a faixa, e escreve com o `adicionarFaixa`.*
//
//     L1742  const gravadas = readPlaylists();
//     L1745  const jaTem = (lista.faixas ?? []).some((f) => f?.id === item.id);
//     L1748  writePlaylists(adicionarFaixa(readPlaylists(), lista.id, storeableTrack(item)));
//
// ***Logo o `⊕` so tem de ABRIR esse menu no sitio certo.***
//
// ---------------------------------------------------------------------------
// E A POSICAO: o menu quer um `event`

// ---------------------------------------------------------------------------
// ***O `openTrackMenu(event, …)` le o `event.clientX` e o `event.clientY`.***
// *Um botao nao traz evento com coordenadas — *logo passo-lhas do `rect`.*
//
// > ***"Nao se inventa um evento falso: *da-se-lhe o que ele pede."***
//
// ---------------------------------------------------------------------------
// E O `stopPropagation` QUE FALTAVA — a causa do menu nao abrir
// ---------------------------------------------------------------------------
// **MEDIDO em 22/10/2026, com `sondas/porque-o-mais-nao-abre.py`:**
//
//     A. o botao existe ................. true
//        o `#player-progress` ........... true    <<< o app.js correu bem depois daqui
//     B. o `currentTrack` ............... "Shine ON You Crazy Diamond"   <<< nao e nulo
//     C. e o clique ..................... menu ** false **, itens ** 0 **, sem excecao
//     D. e o coracao .................... false -> true   mudou
//     E. ** e o menu NAO abria nem pelo `⋮` do cartao **
//
// ---------------------------------------------------------------------------
// E A CAUSA ESTAVA NUMA LINHA SO
// ---------------------------------------------------------------------------
//     L6161  document.addEventListener("click", ** closeTrackMenu **);
//
// > ***"O `document` fecha o menu em QUALQUER clique — *e o meu `⊕` abria-o, e o
// > mesmo clique subia e fechava-o logo a seguir."***
//
// ***E o `openTrackMenu` faz `event.stopPropagation()` — *mas eu passava-lhe um
// objecto LITERAL, e um objecto literal nao trava o evento REAL de subir.***
//
// > ***"Objecto falso, evento falso: *o `stopPropagation` dele nao trava nada."***
//
// ***E e o mesmo defeito de sempre: **um abre e o outro fecha, no mesmo gesto** — *a
// terceira vez hoje (o play da vitrine, o `#vitrine-toggle`, e agora o menu).***
// ===========================================================================
byId("player-add-playlist")?.addEventListener("click", (evento) => {
  if (!currentTrack) return;
  evento.preventDefault();
  evento.stopPropagation();
  abrirOSeletorDePlaylists(currentTrack);
});
byId("queue-save-playlist")?.addEventListener("click", () => {
  const candidatas = (queueTracks.length ? queueTracks : (currentTrack ? [currentTrack] : [])).filter((f) => f?.id);
  if (!candidatas.length) {
    notify("A fila está vazia — toque ou adicione faixas primeiro.");
    return;
  }
  abrirOSeletorDePlaylists(candidatas);
});
playerProgress.addEventListener("input", () => {
  if (!currentTrack?.isLive && !pendingTrack) seekController.request((Number(playerProgress.value) / 100) * activeDuration());
});
playerProgress.addEventListener("pointerdown", () => seekController.begin());
playerProgress.addEventListener("change", () => seekController.end());
window.addEventListener("pointerup", () => seekController.end());
window.addEventListener("pointercancel", () => seekController.cancel());
playerProgress.addEventListener("blur", () => seekController.end());
playerVolume.addEventListener("input", () => {
  // Uma chamada. O dono aplica no `<audio>` E no player do YouTube, e o
  // `aoMudar` grava o slider e o localStorage — os tres efeitos que antes
  // eram escritos a mao aqui. Se qualquer um dos dois destinos faltasse, o
  // usuario ouviria volumes diferentes conforme a fonte da faixa.
  donoDoVolume.definir(Number(playerVolume.value));
  // `savePlaybackSession` continua separado: a sessao guarda mais que volume,
  // e o dono nao deve saber de sessao.
  savePlaybackSession();
});
playbackSpeed.addEventListener("change", () => {
  const vel = Number(playbackSpeed.value) || 1;
  if (typeof aplicarTempoETomGlobal === "function") {
    aplicarTempoETomGlobal({ velocidade: vel });
  } else {
    audio.playbackRate = vel;
    youtubePlayer?.setPlaybackRate?.(vel);
    notify(`Velocidade ${playbackSpeed.options[playbackSpeed.selectedIndex]?.text || `${vel}×`}`);
  }
  savePlaybackSession();
});
fadeDeSono = criarFadeDeSono({
  obterVolume: () => donoDoVolume.valor,
  definirVolume: (v) => donoDoVolume.definir(v),
  pausar: () => pauseActive(),
});

temporizadorDeSono = criarTemporizadorDeSono({
  aoDisparar: ({ motivo } = {}) => {
    if (motivo === "fim-da-faixa") {
      pauseActive();
      sleepTimer.value = "0";
      notify("Reprodução pausada ao fim da faixa");
      return;
    }
    notify("Suavizando volume antes de pausar…");
    fadeDeSono.iniciar(8000, () => {
      sleepTimer.value = "0";
      notify("Reprodução pausada suavemente pelo temporizador");
    });
  },
  aoAtualizar: (est) => {
    if (!sleepTimerStatus) return;
    if (!est?.ativo) {
      sleepTimerStatus.hidden = true;
      sleepTimerStatus.textContent = "";
      return;
    }
    sleepTimerStatus.hidden = false;
    if (est.modo === "fim-da-faixa") {
      sleepTimerStatus.textContent = "Pausa programada para o fim desta faixa.";
      return;
    }
    const seg = Math.ceil((est.restanteMs ?? 0) / 1000);
    const min = Math.floor(seg / 60);
    const rem = seg % 60;
    sleepTimerStatus.textContent = `Pausa em ${min}:${String(rem).padStart(2, "0")}`;
  },
});

sleepTimer.addEventListener("change", () => {
  clearTimeout(sleepTimeout);
  fadeDeSono?.cancelar?.(true);
  const valor = String(sleepTimer.value ?? "0");
  if (valor === "end-of-track") {
    temporizadorDeSono.definirFimDaFaixa();
    notify("A reprodução pausará ao fim desta faixa");
    return;
  }
  const minutes = Number(valor);
  if (!minutes) {
    temporizadorDeSono.cancelar();
    notify("Temporizador desativado");
    return;
  }
  temporizadorDeSono.definirMinutos(minutes);
  notify(`Reprodução será pausada em ${minutes} min`);
});
playFeatured.addEventListener("click", () => { if (featuredTrack) playTrack(featuredTrack, homeTracks); });

function seekByMediaOffset(deltaSeconds) {
  const delta = Number(deltaSeconds);
  if (!Number.isFinite(delta)) return;
  const dur = Number(activeDuration());
  const cur = Number(activePosition());
  const base = Number.isFinite(cur) ? cur : 0;
  let target = Math.max(0, base + delta);
  if (Number.isFinite(dur) && dur > 0) target = Math.min(dur, target);
  seekActive(target);
  atualizarPosicaoNaTelaDeBloqueio();
}

function stopMediaPlayback() {
  pauseActive();
  try { seekActive(0); } catch {}
  if ("mediaSession" in navigator) {
    try { navigator.mediaSession.playbackState = "none"; } catch {}
  }
  atualizarPosicaoNaTelaDeBloqueio();
  if (currentTrack) updateMediaSession(currentTrack);
}

if ("mediaSession" in navigator) {
  const actions = {
    play: () => playActive(),
    pause: () => pauseActive(),
    previoustrack: () => irParaFaixaAnteriorOuReiniciar(),
    nexttrack: () => playAdjacent(1),
    seekto: (details) => {
      if (Number.isFinite(details?.seekTime)) {
        seekActive(details.seekTime);
        atualizarPosicaoNaTelaDeBloqueio();
      }
    },
    seekbackward: (details) => seekByMediaOffset(-(Number(details?.seekOffset) || 10)),
    seekforward: (details) => seekByMediaOffset(Number(details?.seekOffset) || 10),
    stop: () => stopMediaPlayback()
  };
  for (const [action, handler] of Object.entries(actions)) {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch {}
  }
}

function knownTracks() {
  const items = [currentTrack, ...queueTracks, ...visiblePlayableTracks, ...homeTracks, ...readFavorites()].filter(Boolean);
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

function findTrackByUri(uri) {
  return knownTracks().find((item) => item.id === uri || item.remoteId === uri) ?? null;
}

function currentPlayerSnapshot() {
  return {
    item: trackSnapshot(currentTrack),
    isPaused: activePaused(),
    positionAsOfTimestamp: Math.round(activePosition() * 1000),
    duration: Math.round(activeDuration() * 1000)
  };
}

compatController = createSpicetifyCompatibility({
  next: () => playAdjacent(1),
  previous: () => irParaFaixaAnteriorOuReiniciar(),
  play: () => playActive(),
  pause: () => pauseActive(),
  togglePlay: () => { if (activePaused()) playActive(); else pauseActive(); },
  seek: (seconds) => seekActive(seconds),
  progress: () => activePosition(),
  duration: () => activeDuration(),
  isPlaying: () => !activePaused(),
  volume: () => donoDoVolume.valor,
  setVolume: (value) => {
    // Uma chamada so. O dono aplica no `<audio>` E no player do YouTube, e o
    // `aoMudar` cuida do slider e do localStorage — os quatro efeitos que
    // antes eram escritos a mao aqui.
    donoDoVolume.definir(value);
  },
  toggleFavorite: () => { if (currentTrack) toggleFavorite(currentTrack); },
  currentTrack: currentPlayerSnapshot,
  playUri: (uri) => {
    const item = findTrackByUri(uri);
    if (item) return playTrack(item, queueTracks.length ? queueTracks : knownTracks());
    return false;
  },
  navigate: (path, replace = false) => {
    const route = String(path).replace(/^spotify:/, "").replace(/:/g, "/");
    let hash = route.startsWith("#/") ? route : `#${route.startsWith("/") ? route : `/${route}`}`;
    if (!["#/home", "#/search", "#/library", "#/playlist", "#/history", "#/collection"].some((known) => hash.startsWith(known))) hash = "#/home";
    if (replace) location.replace(hash);
    else location.hash = hash;
  },
  isFavoriteUri: (uri) => isFavorite(uri),
  addFavorites: (uris) => {
    const favorites = readFavorites();
    const additions = uris.map(findTrackByUri).filter(Boolean).filter((item) => !favorites.some((saved) => saved.id === item.id));
    writeStored(FAVORITES_KEY, [...additions.map(storeableTrack), ...favorites]);
    updateFavoriteUI();
    return additions.length;
  },
  removeFavorites: (uris) => {
    const targets = new Set(uris);
    writeStored(FAVORITES_KEY, readFavorites().filter((item) => !targets.has(item.id)));
    updateFavoriteUI();
  },
  addToQueue: (uri) => {
    const item = findTrackByUri(uri);
    if (item) addTrackToQueue(item);
    return Boolean(item);
  },
  removeFromQueue: (uri) => removeTrackFromQueue(uri),
  queueSnapshot,
  notify
});

libraryFilter.addEventListener("input", () => {
  libraryQuery = libraryFilter.value;
  if (activeState.view === "library") renderLibrary();
});
librarySort.addEventListener("change", () => {
  librarySortMode = librarySort.value;
  if (activeState.view === "library") renderLibrary();
});
function setLibraryView(view) {
  libraryView = view;
  libraryListView.setAttribute("aria-pressed", String(view === "list"));
  libraryGridView.setAttribute("aria-pressed", String(view === "grid"));
  if (activeState.view === "library") renderLibrary();
}
libraryListView.addEventListener("click", () => setLibraryView("list"));
libraryGridView.addEventListener("click", () => setLibraryView("grid"));

// ---------------------------------------------------------------------------
// PLAYLISTS: criar, abrir, renomear, excluir, tocar
// ---------------------------------------------------------------------------

playlistCreate?.addEventListener("click", () => {
  abrirDialogoCriarPlaylist({ navegar: true });
});

// O botão `+` da barra lateral cria playlist de QUALQUER tela (Home, Busca, Recentes, Playlist ou Biblioteca).
byId("sidebar-nova-playlist")?.addEventListener("click", () => {
  abrirDialogoCriarPlaylist({ navegar: true });
});

playlistRename?.addEventListener("click", () => {
  const lista = acharLista(activeState.id);
  if (!lista || eCurtidas(lista)) return;
  abrirDialogoDeRenomear(lista);
});

playlistRenameClose?.addEventListener("click", () => {
  contextoCriacaoPlaylist = null;
  playlistRenameDialog.close();
});

playlistRenameDialog?.addEventListener("close", () => {
  if (playlistRenameDialog.dataset.modo !== "texto-simples") {
    contextoCriacaoPlaylist = null;
    delete playlistRenameDialog.dataset.modo;
  }
});

function lerExtrasDoDialogoDePlaylist() {
  const descRaw = normalizarDescricao(byId("playlist-rename-desc")?.value ?? "");
  const pastaSelect = byId("playlist-rename-folder");
  const pastaEscolhida = pastaSelect && !pastaSelect.hidden ? String(pastaSelect.value ?? "") : null;
  return { descRaw, pastaEscolhida };
}

function concluirCriacaoDePlaylistModal(limpo) {
  const { descRaw, pastaEscolhida } = lerExtrasDoDialogoDePlaylist();
  const ctx = contextoCriacaoPlaylist ?? {};
  contextoCriacaoPlaylist = null;
  const gravadas = readPlaylists();
  const faixasIniciais = Array.isArray(ctx.faixasIniciais) && ctx.faixasIniciais.length
    ? ctx.faixasIniciais.map(storeableTrack)
    : (ctx.faixaInicial ? [storeableTrack(ctx.faixaInicial)] : []);
  const nova = criarPlaylist(limpo, gravadas, { descricao: descRaw, faixas: faixasIniciais });
  writePlaylists([...gravadas, nova]);
  if (pastaEscolhida && typeof moverParaPasta === "function" && typeof gravarOEstadoDasPastas === "function") {
    gravarOEstadoDasPastas(moverParaPasta(estadoDasPastas(), nova.id, pastaEscolhida));
  }
  renderPlaylistSection();
  renderSidebarPlaylists();
  if (ctx.navegar !== false) {
    window.location.hash = `#/playlist/${encodeURIComponent(nova.id)}`;
  }
  if (typeof ctx.aoCriar === "function") {
    ctx.aoCriar(nova);
  } else {
    notify(
      nova.faixas.length
        ? `Playlist "${nova.nome}" criada com ${nova.faixas.length} ${nova.faixas.length === 1 ? "faixa" : "faixas"}.`
        : `Playlist "${nova.nome}" criada.`
    );
  }
}

function concluirEdicaoDePlaylistModal(limpo) {
  const { descRaw, pastaEscolhida } = lerExtrasDoDialogoDePlaylist();
  const lista = acharLista(activeState.id);
  if (!lista || eCurtidas(lista)) return;
  let listas = renomearPlaylist(readPlaylists(), lista.id, limpo);
  listas = definirDescricaoPlaylist(listas, lista.id, descRaw);
  writePlaylists(listas);
  if (pastaEscolhida !== null && typeof gravarOEstadoDasPastas === "function") {
    const atualPasta = pastaDaPlaylistAtual(lista.id);
    if (pastaEscolhida !== atualPasta) {
      let st = estadoDasPastas();
      if (atualPasta && typeof tirarDaPasta === "function") st = tirarDaPasta(st, lista.id, atualPasta);
      if (pastaEscolhida && typeof moverParaPasta === "function") st = moverParaPasta(st, lista.id, pastaEscolhida);
      gravarOEstadoDasPastas(st);
    }
  }
  renderPlaylist(lista.id);
  if (activeState.view === "library") renderLibrary();
  renderSidebarPlaylists();
  if (activeState.id === lista.id) runRoute();
  notify(`Playlist "${limpo}" atualizada.`);
}

playlistRenameForm?.addEventListener("submit", (evento) => {
  if (playlistRenameDialog?.dataset?.modo === "texto-simples") return;
  if (evento.submitter?.value === "cancelar") {
    contextoCriacaoPlaylist = null;
    return;
  }
  const limpo = normalizarNome(playlistRenameInput.value);
  if (!limpo) {
    evento.preventDefault();
    playlistRenameStatus.textContent = "O nome não pode ficar vazio.";
    playlistRenameInput.focus();
    return;
  }
  if (playlistRenameDialog?.dataset?.modo === "criar-playlist") {
    concluirCriacaoDePlaylistModal(limpo);
    return;
  }
  concluirEdicaoDePlaylistModal(limpo);
});

/**
 * Aplica o nome novo e **REDESENHA TODOS OS LUGARES QUE MOSTRAM ELE.**
 *
 * O defeito medido: a versao anterior chamava so `renderPlaylist(id)`, que
 * redesenha a TELA DA PLAYLIST. **A Biblioteca e a barra lateral continuavam
 * com o nome antigo** — e so um recarregamento as corrigia.
 *
 * > *O nome novo entrava no dado, e so a tela que estava aberta ficava sabendo.*
 *
 * A lista de quem mostra o nome, e ela e curta de proposito:
 *
 *   1. o TITULO da tela da playlist (`renderPlaylist`);
 *   2. os CARDS da Biblioteca (`renderLibrary`);
 *   3. a BARRA LATERAL (`renderSidebarPlaylists`);
 *   4. o `<title>` do documento e a MediaSession, se a lista estiver tocando.
 *
 * **Sao quatro leitores do mesmo dado.** Redesenhar um so e o defeito.
 *
 * @param {string} id
 * @param {string} novoNome
 */
function aplicarNomeDaPlaylist(id, novoNome) {
  writePlaylists(renomearPlaylist(readPlaylists(), id, novoNome));
  // 1. a tela da playlist
  renderPlaylist(id);
  // 2. os cards da biblioteca — so se ela estiver visivel, e o
  //    `renderLibrary` ja cuida de nao desenhar escondido.
  if (activeState.view === "library") renderLibrary();
  // 3. a barra lateral, que aparece em TODAS as rotas.
  renderSidebarPlaylists();
  // 4. e o titulo do DOCUMENTO, que tambem carrega o nome da tela aberta.
  //    **Eu quase escrevi `updateMediaSession` aqui, e ele nao usa o nome da
  //    playlist** — o `album` dele e a fonte da faixa. O que mente e o
  //    `<title>`, e quem o escreve e o roteador.
  if (activeState.id === id) runRoute();
  notify(`Playlist renomeada para "${novoNome}".`);
}

// ===========================================================================
// 2026-10-27 - A EXCLUSAO SAI DA PAGINA E PASSA A SER UMA FUNCAO
// ===========================================================================
// *O handler abaixo fazia `acharLista(activeState.id)` — *dependia da ROTA.*
//
// ***E a sidebar nao tem a rota: tem a lista.*** *Para a sidebar poder excluir,
// a logica tinha de ser chamavel com uma lista na mao.*
//
// *A mensagem do `confirm` e' a mesma, e continua a dizer o que se perde —
// *nome e contagem, porque «Tem certeza?» nao informa nada.*
//
// *Devolve `true` se apagou, para quem chama poder decidir para onde ir.*
// ===========================================================================
function excluirListaComConfirmacao(lista, aoConcluir) {
  if (!lista || eCurtidas(lista)) return false;
  const quantas = (lista.faixas ?? []).length;
  pedirConfirmacao({
    titulo: "Excluir playlist",
    mensagem: `«${lista.nome}»${quantas ? ` e as suas ${quantas} ${quantas === 1 ? "faixa" : "faixas"}` : ""}?`,
    detalhe: quantas ? "As músicas continuam na biblioteca." : "",
    rotulo: "Excluir",
    aoConfirmar: () => {
      writePlaylists(apagarPlaylist(readPlaylists(), lista.id));
      renderSidebarPlaylists();
      if (typeof renderPlaylistSection === "function") renderPlaylistSection();
      aoConcluir?.();
    },
  });
  return true;
}

// ===========================================================================
// 2026-10-27 — O DIALOGO DE CONFIRMACAO, NO LUGAR DO `window.confirm`
// ===========================================================================
// *O operador, com print do cromo do sistema:* ***«deixa mais bonito esse painel
// de confirmacao de Exclusao».***
//
// *E o argumento contra o `confirm` ja' estava escrito no proprio codigo:* *o
// comentario do dialogo do renomear diz que «o `prompt` do navegador nao existe
// em PWA instalado no celular, e o Electron o bloqueia»* — ***o `confirm` tem o
// mesmo problema, e a mesma cara alheia:*** *o titulo e' o nome do processo, em
// minusculas.*
//
// *E uma funcao so', para as tres confirmacoes:* *excluir playlist (dois sitios)
// e apagar pasta.* *Um dialogo, um comportamento.*
//
// *Assincrono por fora, sincrono por dentro:* *o `aoConfirmar` corre no `submit`
// — *e quem chama nao precisa de esperar por uma `Promise` para saber que o
// dialogo abriu.*
// ===========================================================================
function pedirConfirmacao({ titulo, mensagem, detalhe = "", rotulo = "Excluir", aoConfirmar }) {
  const dialogo = byId("confirmar-dialog");
  const form = byId("confirmar-form");
  const tituloEl = byId("confirmar-titulo");
  const msgEl = byId("confirmar-mensagem");
  const detEl = byId("confirmar-detalhe");
  const ok = byId("confirmar-ok");
  const cancelar = byId("confirmar-cancelar");
  const fechar = byId("confirmar-close");
  if (!dialogo || !form || !ok) return;

  if (tituloEl) tituloEl.textContent = titulo;
  if (msgEl) msgEl.textContent = mensagem;
  if (detEl) {
    detEl.textContent = detalhe;
    // *sem detalhe, o paragrafo nao ocupa espaco*
    detEl.hidden = !detalhe;
  }
  ok.textContent = rotulo;

  const aoSubmeter = (evento) => {
    evento.preventDefault();
    const confirmado = evento.submitter?.value === "confirmar";
    dialogo.close();
    if (confirmado) aoConfirmar?.();
  };
  const aoCancelar = () => dialogo.close();
  const limparOuvintes = () => {
    form.removeEventListener("submit", aoSubmeter);
    cancelar?.removeEventListener("click", aoCancelar);
    fechar?.removeEventListener("click", aoCancelar);
  };
  form.addEventListener("submit", aoSubmeter);
  cancelar?.addEventListener("click", aoCancelar);
  fechar?.addEventListener("click", aoCancelar);
  dialogo.addEventListener("close", limparOuvintes, { once: true });

  dialogo.showModal();
  // ***o foco vai para o CANCELAR, e nao para o destrutivo*** *— *um `Enter`
  // distraido nao apaga nada.*
  cancelar?.focus?.();
}

playlistDelete?.addEventListener("click", () => {
  excluirListaComConfirmacao(acharLista(activeState.id), () => {
    window.location.hash = "#/library";
  });
});

playlistPlay?.addEventListener("click", () => {
  const lista = acharLista(activeState.id);
  const faixas = (lista?.faixas ?? []).filter(faixaPodeTocarOuResolver);
  if (faixas.length) playTrack(faixas[0], faixas);
});

// ===========================================================================
// A VARIANTE DO MINI PLAYER - o `data-mini`, calculado a cada redimensionamento
// ===========================================================================
// **O mecanismo e o mesmo do Spotify, e eu o li no bundle deles:**
//
//     createContext({ horizontal: "DEFAULT", vertical: "DEFAULT" })
//     t?.addEventListener("resize", () => { const novo = calcular(t); ... })
//
// *Eles nao fazem CSS responsivo: **eles perguntam "em que faixa estou", e o
// componente escolhe o desenho.*** *O nosso e JS puro, entao o `data-mini` no
// `body` faz o papel do contexto deles.*
//
// E POR QUE ISTO EXISTE, e nao so um `@media`
// ===========================================================================
// **Porque a janela do mini player e REDIMENSIONAVEL.** *O operador pediu:
// "segurar a borda da janela e esticar". Com `@media` de largura da PAGINA, o CSS
// decide sozinho e nao ha onde a pessoa escolher.*
//
// *Com a variante no `body`, o CSS fica simples e a decisao fica no JS* - **que e
// onde ela pode virar preferencia do usuario depois.**
//
// AS TRES FAIXAS
// ===========================================================================
//     compacto   < 300px    so a arte, e uma fileira minima
//     medio     300-380px   arte + controles        <- **o Spotify esta aqui (328)**
//     largo      > 380px    arte + controles + a barra completa
//
// *E ele so escreve o atributo quando a FAIXA muda* - *igual ao deles, que compara
// `vertical` e `horizontal` antes de trocar o estado.* **Escrever a cada pixel
// custaria um redesenho por pixel, e nao ganha nada.**
const FAIXAS_DO_MINI = [
  { nome: "compacto", ate: 300 },
  { nome: "medio", ate: 380 },
  { nome: "largo", ate: Infinity },
];

function faixaDoMini(largura) {
  return FAIXAS_DO_MINI.find((f) => largura < f.ate)?.nome ?? "largo";
}

let faixaAtualDoMini = null;

function aplicarFaixaDoMini() {
  const alvo = document.body.classList.contains("is-mini-player")
    ? faixaDoMini(window.innerWidth)
    : null;
  if (alvo === faixaAtualDoMini) return;
  faixaAtualDoMini = alvo;
  if (alvo) document.body.dataset.mini = alvo;
  else delete document.body.dataset.mini;
}

window.addEventListener("resize", aplicarFaixaDoMini);
aplicarFaixaDoMini();

function vitrineEstaAbertaAgora() {
  return Boolean(vitrine?.estaAberta?.()) || Boolean(vitrineEl && !vitrineEl.hidden);
}

function estudioVitrineEstaAbertoAgora() {
  return Boolean((vtrEstudioCard && !vtrEstudioCard.hidden) || vitrineEl?.dataset?.estudio === "aberto");
}

function restaurarEstudioVitrineSalvo(deveAbrir) {
  if (!vtrEstudioCard) return;
  if (deveAbrir) {
    if (vtrEstudioCard.hidden) {
      if (typeof vtrEstudioToggle?.click === "function" && vtrEstudioToggle.getAttribute("aria-pressed") !== "true") {
        vtrEstudioToggle.click();
      } else {
        if (typeof montarEstudioDaVitrine === "function") montarEstudioDaVitrine();
        vtrEstudioCard.hidden = false;
        if (vitrineEl) vitrineEl.dataset.estudio = "aberto";
        vtrEstudioToggle?.setAttribute("aria-pressed", "true");
        if (typeof sincronizarEstudioDaVitrine === "function") sincronizarEstudioDaVitrine();
        if (typeof iniciarLoopEstudioVitrine === "function") iniciarLoopEstudioVitrine();
      }
    }
  } else if (typeof fecharEstudioDaVitrine === "function") {
    fecharEstudioDaVitrine();
  }
}

function sincronizarVitrineNaTrocaDoMini(estavaEmMini, ativoAgora, opcoes = {}) {
  if (typeof invalidarDimensoesWaveform === "function") invalidarDimensoesWaveform();
  if (typeof invalidarMedidasDoDisco === "function") invalidarMedidasDoDisco();
  if (ativoAgora) {
    if (!estavaEmMini || opcoes?.veioDaVitrine) {
      const veioDaVitrine = Boolean(opcoes?.veioDaVitrine) || vitrineEstaAbertaAgora();
      const cenaCapturada = typeof opcoes?.cena === "string" && ROTULOS_CENA_VITRINE[opcoes.cena]
        ? opcoes.cena
        : (ROTULOS_CENA_VITRINE[cenaVitrineAtual] ? cenaVitrineAtual : (vitrineEl?.dataset?.vitrineCena || "padrao"));
      const estudioCapturado = typeof opcoes?.estudio === "boolean"
        ? opcoes.estudio
        : estudioVitrineEstaAbertoAgora();
      salvarOrigemMiniVitrine(
        veioDaVitrine
          ? { aberta: true, cena: cenaCapturada, estudio: estudioCapturado }
          : { aberta: false, cena: cenaCapturada, estudio: false }
      );
    }
    if (vitrine?.estaAberta?.()) {
      alternarAVitrine();
    } else if (vitrineEl && !vitrineEl.hidden) {
      vitrineEl.hidden = true;
    }
    return;
  }

  const origem = miniPlayerOrigemVitrine ?? lerOrigemMiniVitrine();
  salvarOrigemMiniVitrine(null);
  const forcarAbrir = opcoes?.abrirVitrineAoSair;
  const deveAbrir = typeof forcarAbrir === "boolean" ? forcarAbrir : Boolean(origem?.aberta);
  if (deveAbrir) {
    if (origem?.aberta && origem.cena && typeof aplicarCenaVitrine === "function") {
      aplicarCenaVitrine(origem.cena);
    }
    if (!vitrine?.estaAberta?.()) {
      alternarAVitrine();
    } else if (vitrineEl && vitrineEl.hidden) {
      vitrineEl.hidden = false;
    }
    if (origem?.aberta) {
      restaurarEstudioVitrineSalvo(Boolean(origem.estudio));
    }
  } else {
    if (vitrine?.estaAberta?.()) {
      alternarAVitrine();
    } else if (vitrineEl && !vitrineEl.hidden) {
      vitrineEl.hidden = true;
    }
  }
}

async function toggleMiniPlayer(force, opcoes = {}) {
  const estavaEmMini = Boolean(miniPlayerEnabled);
  miniPlayerEnabled = typeof force === "boolean" ? force : !miniPlayerEnabled;
  // **GUARDAR ANTES DE APLICAR.** Se o `setMiniPlayer` do Electron falhar (por
  // exemplo, numa versao sem essa ponte), **o estado do RENDERER ja esta
  // decidido** — e e ele que aplica o CSS. *Guardar depois de um `await` que
  // pode lancar deixaria os dois lados em estados diferentes.*
  salvarMiniPlayer(miniPlayerEnabled);
  document.body.classList.toggle("is-mini-player", miniPlayerEnabled);
  // **A variante entra JUNTO com a classe.** *Sem esta linha, o mini player abriria
  // sem `data-mini` ate o primeiro `resize` - e as regras de variante nao casariam.*
  aplicarFaixaDoMini();
  miniPlayerToggle.setAttribute("aria-pressed", String(miniPlayerEnabled));
  mostrarIcone(miniPlayerToggle, miniPlayerEnabled ? "on" : "off");
  sincronizarVitrineNaTrocaDoMini(estavaEmMini, miniPlayerEnabled, opcoes);
  try {
    await window.roquetifyDesktop?.setMiniPlayer?.(miniPlayerEnabled);
    if (miniPlayerEnabled && document.body.dataset.miniLayout && document.body.dataset.miniLayout !== "card") {
      await window.roquetifyDesktop?.janelaAcao?.("mini-dimensao", document.body.dataset.miniLayout);
    }
  }
  catch { notify("Não foi possível redimensionar a janela."); }
}

miniPlayerToggle.addEventListener("click", () => toggleMiniPlayer());


// ===========================================================================
// E NA ABERTURA, O ESTADO SALVO E APLICADO
// ===========================================================================
// Ler a chave no `let` nao basta: **o `body.is-mini-player` e a JANELA tambem
// precisam voltar.** Sem este trecho, o app abriria com a variavel certa e a
// tela errada — *o dado restaurado e a interface nao.*
//
// **Ele roda DEPOIS do boot, e nao no meio:** o `setMiniPlayer` do Electron
// mexe no tamanho da janela, e fazer isso enquanto a pagina ainda carrega da
// um redimensionamento visivel.
//
// **E so quando havia algo para restaurar.** Chamar `toggleMiniPlayer(false)`
// numa abertura normal redimensionaria a janela do usuario sem motivo.
if (miniPlayerEnabled) {
  // `requestAnimationFrame` espera o primeiro quadro pintado — o mesmo motivo
  // do `setTimeout` que o `playlistCreate` usa para mover o foco.
  requestAnimationFrame(() => {
    document.body.classList.add("is-mini-player");
    aplicarFaixaDoMini();
    miniPlayerToggle.setAttribute("aria-pressed", "true");
    mostrarIcone(miniPlayerToggle, "on");
    window.roquetifyDesktop?.setMiniPlayer?.(true)
      .catch(() => notify("Não foi possível restaurar o mini player."));
  });
}

// ===========================================================================
// A VITRINE — a montagem
// ===========================================================================
// Tudo o que ela mostra ja existe: a capa, o titulo, a LETRA SINCRONIZADA do
// painel, e a fila. **Ela nao busca nada** — e por isso ela so recebe funcoes
// de leitura e uma acao (`tocar`).
//
// O `let vitrine` fica AQUI, e nao la em cima com os outros `let`: o
// `syncLyrics` le `vitrine?.estaAberta()`, e o `?.` cobre o momento em que ela
// ainda nao existe. **Um `let` declarado depois e lido antes lancaria
// `ReferenceError` de zona morta** — e o `?.` nao protege contra isso.
let vitrine = criarVitrine({
  raiz: vitrineEl,
  // =========================================================================
  // O `(2)` E O `(11)` DO OPERADOR — «o play da vitrine fecha e volta pro home»
  // =========================================================================
  // ***Aqui esteve `botao: vtrPlay`, e depois `botao: vitrineToggle`.***
  //
  // ***A primeira vez: o `#vtr-play` fazia TRES papeis num botao so***
  // *(mostrava o estado, abria a vitrine, e tocava).*
  //
  // ***A segunda vez, e pior:*** *o `#vitrine-toggle` passou a ter **DOIS**
  // handlers de clique — o do `criarVitrine` e o do `alternarAVitrine` (L6691).*
  //
  // **MEDIDO em 22/10/2026, depois da segunda tentativa:**
  //
  //     cliquei no `#vitrine-toggle`:
  //       hidden: true -> ** true **     <<< NAO ABRIU
  //       aria-expanded: **"false"**     <<< o `abrir()` correu, e o `fechar()` logo a seguir
  //       body[data-vitrine]: **(sem)**  <<< e o `marcarOVitrineAberto` nunca correu
  //
  // > ### ***"Abrir e fechar no mesmo clique: *o resultado e nada."***
  //
  // ---------------------------------------------------------------------------
  // E A REGRA ESTAVA ESCRITA AQUI MESMO, no `L6625`
  // ---------------------------------------------------------------------------
  // ***Eu escrevi, sobre o `alternarAVitrine`:***
  //
  // > ***"Uma funcao so, usada pelo atalho E pelo clique — *para os dois nao
  // > divergirem, que e o defeito classico de ter dois caminhos."***
  //
  // ***E deixei o `criarVitrine` a fazer o mesmo por baixo.***
  //
  // > ### ***"Eu escrevi a regra, apliquei-a ao atalho — *e deixei o `criarVitrine`
  // > a fazer o mesmo por baixo."***
  //
  // ---------------------------------------------------------------------------
  // A CORRECCAO: o `alternarAVitrine` e o UNICO dono do clique
  // ---------------------------------------------------------------------------
  // ***Ele e o dono natural, e e o unico que sabe do resto:***
  //
  //     L6630  if (vitrine.estaAberta()) vitrine.fechar(); else vitrine.abrir();
  //     L6633  vitrineToggle.setAttribute("aria-pressed", …)
  //     L6636  espelharOsControlesNaVitrine()      <<< alinha o embaralhar/repetir
  //     L6689  body.dataset.campo = …              <<< liga o CAMPO FLUIDO
  //
  // > ***"O `criarVitrine` abre e fecha; *o `alternarAVitrine` abre, fecha, alinha
  // > os controles, e liga o campo fluido.*"***
  //
  // ***E o `fechar` FICA*** — *o `#vitrine-close` e outro botao, e esse caminho
  // continua a precisar dele.*
  //
  // ---------------------------------------------------------------------------
  // E O `botao` VOLTA — *porque o modulo PRECISA dele para outras tres coisas*
  // ---------------------------------------------------------------------------
  // ***Ao tirar o `botao` daqui, o `vitrine.mjs` L121 lancou:***
  //
  //     ** Error: A vitrine precisa da raiz e do botao. **
  //
  // ***E o app inteiro parou — as rotas deixaram de navegar.***
  //
  // **MEDIDO em 22/10/2026, com `a-pagina-carrega-sem-excecao.py`:**
  //
  //     ** 2 EXCECAO(OES) ao carregar **
  //     Error: A vitrine precisa da raiz e do botao.
  //     e as rotas: #/library -> ** NAO NAVEGOU **
  //
  // > ### ***"Corrigi uma linha, e parti a inicializacao. *Terceira vez hoje."***
  //
  // ***O modulo usa o botao para o `aria-expanded`, o `aria-pressed`, e o FOCO
  // a voltar.*** *So o `addEventListener` saiu — *o que ele nao pode e ESCUTAR,
  // porque quem escuta e o `alternarAVitrine`.*
  // =========================================================================
  botao: vitrineToggle,
  fechar: vitrineClose,
  capa: vitrineCapa,
  capaPrev: byId("vitrine-capa-prev"),
  fundo: vitrineFundoCapa,
  titulo: vitrineTitle,
  artista: vitrineArtista,
  fonte: vitrineFonte,
  letra: vitrineLetra,
  fila: vitrineFila,
  faixaAtual: () => currentTrack ?? pendingTrack,
  // As proximas sao a fila inteira: a vitrine mostra tudo o que vem depois.
  proximas: () => queueTracks.slice(),
  tocar: (item) => {
    playTrack(item, queueTracks.length ? queueTracks : knownTracks());
    vitrine.atualizar();
  },
  fonteDaLetra: () => lyricsContent,
  // ===========================================================================
  // A LETRA PRECISA SER BUSCADA QUANDO A VITRINE ABRE
  // ===========================================================================
  // O DEFEITO, MEDIDO: com o painel fechado e a vitrine aberta, a letra ficava
  // em **0 linhas por 26 segundos** — e o painel tambem.
  //
  // **Motivo:** o `loadLyrics` so era chamado na TROCA de faixa. **Abrir a
  // vitrine numa faixa que ja toca nao busca nada** — e o CSS mostra a vitrine
  // com a letra vazia para sempre.
  //
  // > *A letra so era buscada quando a faixa mudava. A vitrine precisa dela
  // > quando ABRE, que e outro momento.*
  //
  // A condicao repete a da troca de faixa, e pelo mesmo motivo: radio ao vivo
  // nao tem letra, e o embed do Spotify manda nos metadados.
  garantirLetra: () => {
    const item = currentTrack ?? pendingTrack;
    if (!item || item.isLive || isSpotifyTrack(item)) return;
    loadLyrics(item);
  },
  tentarLetra: ({ reativar = false } = {}) => {
    if (reativar && !letraQuerida()) {
      modoDaLetra = "auto";
      aplicarOModoDaLetra();
    }
    lyricsTrackId = null;
    const item = currentTrack;
    if (item && !item.isLive && !isSpotifyTrack(item)) void loadLyrics(item);
  },
  nomeDaFonte,
  aplicarArte: (img, item, opts) => vincularImagemDeCapa(img, item, { colecoes: [knownTracks()], ...opts }),
  obterCapa: (item) => resolverCapaSincrona(item, [knownTracks()]),
});

queueToggle.addEventListener("click", () => {
  queuePanel.hidden = !queuePanel.hidden;
  if (!queuePanel.hidden) lyricsPanel.hidden = true;
  queueToggle.setAttribute("aria-pressed", String(!queuePanel.hidden));
  lyricsToggle.setAttribute("aria-pressed", "false");
  renderQueue();
});
queueClose.addEventListener("click", () => {
  queuePanel.hidden = true;
  queueToggle.setAttribute("aria-pressed", "false");
});

// ===========================================================================
// EQUALIZADOR — interface, estado e aplicacao
// ===========================================================================
// A matematica esta em `equalizador.mjs` (30 testes) e a cadeia de filtros em
// `equalizador-audio.mjs` (17 testes). Aqui e so a ligacao.
//
// O CUIDADO CENTRAL: `createMediaElementSource` so pode ser chamado uma vez, e
// depois dele o audio sai pela AudioContext. A cadeia cuida disso e nunca
// lanca — mas quem monta e ela, e so quando ha ganho a aplicar. **O EQ nunca
// pode ser a razao de uma musica nao tocar.**
const DSP_EFEITO_KEY = "roquetify:dsp-efeito";
let dspEfeitoPersistido = String(readStored(DSP_EFEITO_KEY, "desligado") || "desligado");

let eqEstado = carregarEQ(localStorage);
const eqCadeia = criarCadeiaEQ(audio, {
  barramento: barramentoAudio,
  audioB: byId("audio-player-b"),
  aoMudarTimescale: ({ velocidade, manterTomOriginal }) => {
    if (typeof aplicarTempoETomGlobal === "function") {
      aplicarTempoETomGlobal({ velocidade, manterTomOriginal }, { silencioso: true });
    } else {
      tempoPitchEstado = normalizarTempoETom({ velocidade, manterTomOriginal });
      writeStored(TEMPO_PITCH_KEY, tempoPitchEstado);
    }
  },
});

const motorDeCrossfade = criarMotorDeCrossfade({
  audioA: audio,
  audioB: byId("audio-player-b"),
  barramento: barramentoAudio,
});
// Os motivos ficam com nome, e nao como texto solto: o tratamento de cada um
// difere (pausa preserva a posicao; seek recalcula; troca de faixa descarta).
const MOTIVOS_DE_CANCELAMENTO = MOTIVOS;

const antecipacaoDaProxima = criarAntecipacao({
  aoInvalidar: () => {
    if (handoffGaplessEmCurso) return;
    if (typeof transicaoDeCrossfade !== "undefined" && transicaoDeCrossfade?.emTransicao) return;
    const b = byId("audio-player-b");
    if (b && b.hasAttribute("src")) {
      try { b.pause(); } catch { /* segue */ }
      b.removeAttribute("src");
      b.load();
    }
  },
});

function aplicarTransicaoNoPrincipal(item, url, posSegundos = 0) {
  const streamHttp = streamUrlParaAudio(url);
  if (item && typeof item === "object") {
    currentTrack = setQueue(queueTracks.length ? queueTracks : [item], item);
    lastEndedTrack = null;
    prefetchDisparadoPara = null;
    if (audio) {
      audio.dataset.faixaId = currentTrack.id ?? "";
      audio.dataset.titulo = currentTrack.name ?? "";
      audio.dataset.artista = currentTrack.creator ?? "";
      audio.dataset.capa = currentTrack.artworkUrl ?? "";
    }
  }
  audio.defaultPlaybackRate = currentTrack?.isLive ? 1 : (Number(tempoPitchEstado?.velocidade) || Number(playbackSpeed.value) || 1);
  audio.playbackRate = audio.defaultPlaybackRate;
  if (!currentTrack?.isLive) eqCadeia.reaplicarTimescaleSeAtivo?.();
  barramentoAudio?.aplicarNormalizacaoDb?.(currentTrack?.loudnessDb ?? null, prefNormalizarVolume);
  audio.src = streamHttp;
  if (Number.isFinite(posSegundos) && posSegundos > 0) {
    const retomarPosicao = () => {
      if (Number.isFinite(audio.duration) && posSegundos < audio.duration) {
        audio.currentTime = posSegundos;
      }
    };
    audio.addEventListener("loadedmetadata", retomarPosicao, { once: true });
  }
  audio.play().catch(() => {});

  if (currentTrack) {
    playerTitle.textContent = currentTrack.name;
    playerArtist.textContent = `${currentTrack.creator} · ${nomeDaFonte(currentTrack)}`;
    playerArt.alt = `Capa de ${currentTrack.name}`;
    loopAB.limpar();
    atualizarUILoopAB();
    jaPulouSilencioNaFaixa = false;
    aplicarCapa(playerArt, currentTrack.artworkUrl, currentTrack);
    atualizarAuraDaFaixa(currentTrack, playerArt);
    atualizarWaveformDaFaixa(currentTrack);
    atualizarSeloDeAudio();
    atualizarSpotlightTocando();
    playerSource.href = currentTrack.externalUrl || "https://audius.co";
    playerSource.textContent = nomeDaFonte(currentTrack);
    playerDuration.textContent = currentTrack.isLive ? "AO VIVO" : formatTime(currentTrack.durationSeconds);
    playerDock.hidden = false;
    updateMediaSession(currentTrack);
    updateFavoriteUI();
    updateDownloadUI();
    renderQueue();
    lyricsTrackId = null;
    lyricsOffset = loadLyricsOffset(localStorage, currentTrack.id);
    const offsetFmt = `${lyricsOffset > 0 ? "+" : ""}${lyricsOffset.toFixed(1).replace(".", ",")} s`;
    lyricsOffsetDisplay.textContent = offsetFmt;
    const vtrOffsetEl = byId("vtr-lyric-offset-val");
    if (vtrOffsetEl) vtrOffsetEl.textContent = offsetFmt.replace(" s", "s");
    if (!currentTrack.isLive && !isSpotifyTrack(currentTrack) && (!lyricsPanel.hidden || Boolean(vitrine?.estaAberta?.()) || modoDaLetra === "sempre")) {
      void loadLyrics(currentTrack);
    }
    if (vitrine?.estaAberta?.()) vitrine.atualizar();
    recordPlayback(currentTrack);
    compatController?.emit("songchange", {
      item: trackSnapshot(currentTrack),
      isPaused: false,
      duration: Math.round((currentTrack.durationSeconds ?? 0) * 1000),
    });
    savePlaybackSession();
    if (typeof enviarEstadoPlayerElectron === "function") enviarEstadoPlayerElectron(true);
  }
}

const transicaoDeCrossfade = criarTransicao({
  motor: motorDeCrossfade,
  antecipacao: antecipacaoDaProxima,
  audioPrincipal: audio,
  audioSecundario: byId("audio-player-b"),
  aplicarNoPrincipal: (item, url, posSegundos = 0) => {
    aplicarTransicaoNoPrincipal(item, url, posSegundos);
  },
});

/** A preferencia de crossfade, lida uma vez e mantida em dia pela interface. */
let preferenciaDeCrossfade = carregarCrossfade(localStorage);

// ===========================================================================
// O CONTROLE DO CROSSFADE — sem ele, tudo isto fica invisivel
// ===========================================================================
// MEDIDO em 20/10/2026: os SEIS modulos do crossfade tinham 136 testes, o motor
// estava ligado ao app, os 5 pontos de cancelamento no lugar — e **a interface
// nao tinha um unico controle.** Com `segundos` preso em 0, o grafo nunca monta
// e o recurso **nao existe para o usuario**.
//
// **Um recurso sem controle e um recurso que nao foi entregue.**
const seletorDeCrossfade = byId("crossfade-seconds");

if (seletorDeCrossfade) {
  // O valor SALVO manda. Sem isto, o usuario escolheria 8 s, recarregaria a
  // pagina, e o seletor mostraria "Sem crossfade" enquanto a preferencia
  // guardada dissesse 8 — a interface mentindo sobre o proprio estado.
  seletorDeCrossfade.value = String(preferenciaDeCrossfade.segundos);

  seletorDeCrossfade.addEventListener("change", () => {
    preferenciaDeCrossfade = salvarCrossfade(localStorage, {
      segundos: Number(seletorDeCrossfade.value),
    });
    // O seletor mostra o que foi GRAVADO, nao o que foi digitado: se o
    // `salvarCrossfade` normalizar (teto de 12 s), a interface tem de refletir
    // o valor real — senao ela promete um crossfade que o motor nao vai fazer.
    seletorDeCrossfade.value = String(preferenciaDeCrossfade.segundos);

    if (preferenciaDeCrossfade.segundos > 0) {
      // O aviso e obrigatorio, e nao e decoracao: a partir do primeiro fade o
      // som passa a sair pela AudioContext. O `donoDoVolume` continua dono do
      // volume, mas a mudanca e real e o usuario tem de saber que ela e dele.
      notify(`Crossfade de ${preferenciaDeCrossfade.segundos} s ligado — entre faixas, uma entra enquanto a outra sai.`);
    } else {
      // A transicao pode estar viva quando o usuario desliga. Cancela-la aqui
      // e o que impede um fade de continuar sobre uma preferencia que ja nao
      // existe.
      transicaoDeCrossfade?.cancelar?.(MOTIVOS_DE_CANCELAMENTO.GRAFO);
      notify("Crossfade desligado. As faixas voltam a trocar direto.");
    }
  });
}

/** Desenha os 10 sliders uma vez, e depois so atualiza os valores. */
const ROTULOS_PRESET_ESTUDIO = {
  loudness: "Loudness",
  noturno: "Noturno",
  podcast: "Podcast",
  suave: "Suave",
  menos_grave: "Menos grave",
  menos_agudo: "Menos agudo",
  boost: "Boost",
  metal: "Metal",
  piano: "Piano",
  jazz: "Jazz",
  hiphop: "Hip-Hop",
  rnb: "R&B",
  classico: "Clássico",
  clube: "Clube",
  deep: "Deep",
  grave_pesado: "Grave pesado",
  rap_hiphop: "Rap / Hip-Hop",
  voz_nitida: "Voz nítida",
};

const CHIPS_DSP_ESTUDIO = [
  { id: "desligado", rotulo: "Normal" },
  { id: "nightcore", rotulo: "Nightcore" },
  { id: "vaporwave", rotulo: "Vaporwave" },
  { id: "oito_d", rotulo: "8D Espacial" },
  { id: "lowpass", rotulo: "Lo-Fi" },
  { id: "karaoke", rotulo: "Karaokê" },
];

function aplicarChipDspGlobal(id, rotulo) {
  const entrada = EFEITOS_DSP[id]?.padrao ?? {};
  const res = eqCadeia.aplicarEfeitoDSP?.(id, entrada);
  const ativo = res?.efeito ?? id;
  dspEfeitoPersistido = ativo;
  writeStored(DSP_EFEITO_KEY, ativo);
  sincronizarChipsDsp(ativo);
  atualizarSeloDeAudio();
  if (ativo === "desligado") {
    aplicarTempoETomGlobal({ velocidade: 1, manterTomOriginal: true }, { silencioso: true });
  }
  const nomeRotulo = rotulo || CHIPS_DSP_ESTUDIO.find((c) => c.id === ativo)?.rotulo || ativo;
  notify(ativo === "desligado" ? "Efeito de estúdio desligado." : `Efeito ${nomeRotulo} ativo.`);
}

function montarChipsDspNoContainer(container) {
  if (!container) return;
  container.replaceChildren(...CHIPS_DSP_ESTUDIO.map(({ id, rotulo }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "studio-chip";
    btn.dataset.efeito = id;
    btn.textContent = rotulo;
    btn.setAttribute("aria-pressed", String((eqCadeia.efeitoAtivo ?? dspEfeitoPersistido ?? "desligado") === id));
    btn.addEventListener("click", () => aplicarChipDspGlobal(id, rotulo));
    return btn;
  }));
}

function sincronizarChipsDsp(ativoId = eqCadeia.efeitoAtivo ?? "desligado") {
  for (const host of [eqDspEfeitos, byId("vtr-dsp-chips")].filter(Boolean)) {
    for (const btn of host.querySelectorAll(".studio-chip")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.efeito === ativoId));
    }
  }
}

function montarControlesEQ() {
  const grupoClassicos = document.createElement("optgroup");
  grupoClassicos.label = "Clássicos";
  for (const nome of NOMES_DE_PRESET) {
    const opt = document.createElement("option");
    opt.value = nome;
    opt.textContent = nome.charAt(0).toUpperCase() + nome.slice(1);
    grupoClassicos.append(opt);
  }
  const grupoEstudio = document.createElement("optgroup");
  grupoEstudio.label = "Estúdio";
  for (const nome of NOMES_PRESETS_ESTUDIO) {
    const opt = document.createElement("option");
    opt.value = nome;
    opt.textContent = ROTULOS_PRESET_ESTUDIO[nome] ?? (nome.charAt(0).toUpperCase() + nome.slice(1).replace(/_/g, " "));
    grupoEstudio.append(opt);
  }
  eqPreset.replaceChildren(grupoClassicos, grupoEstudio);

  montarChipsDspNoContainer(eqDspEfeitos);
  montarChipsDspNoContainer(byId("vtr-dsp-chips"));

  eqBandas.replaceChildren(...BANDAS.map((hz, i) => {
    const caixa = document.createElement("div");
    caixa.className = "eq-banda";

    const id = `eq-banda-${i}`;
    const rotulo = document.createElement("label");
    rotulo.htmlFor = id;
    // `>= 1000` vira `k` — 16000 como "16k" cabe na coluna, "16000" nao.
    rotulo.textContent = hz >= 1000 ? `${hz / 1000}k` : String(hz);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.id = id;
    slider.min = String(GANHO_MINIMO);
    slider.max = String(GANHO_MAXIMO);
    slider.step = "0.5";
    slider.value = String(eqEstado.ganhos[i] ?? 0);
    slider.setAttribute("aria-label", `Ganho em ${rotulo.textContent} hertz`);
    slider.addEventListener("input", () => {
      // Mexer num slider implica querer ouvir o efeito: liga o EQ sozinho.
      // Pedir para o usuario ligar depois de ajustar seria um passo a mais
      // para o resultado obvio.
      const novosGanhos = normalizarGanhos(eqEstado.ganhos.with(i, Number(slider.value)));
      eqEstado = { ...eqEstado, preset: "personalizado", ganhos: novosGanhos, ativo: true };
      eqAtivo.checked = true;
      aplicarEQ();
    });
    slider.addEventListener("dblclick", () => {
      slider.value = "0";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const saida = document.createElement("output");
    saida.htmlFor = id;
    saida.textContent = formatarGanho(eqEstado.ganhos[i] ?? 0);

    caixa.append(slider, saida, rotulo);
    return caixa;
  }));

  eqPreset.value = eqEstado.preset;
  eqAtivo.checked = eqEstado.ativo;
}

function formatarGanho(valor) {
  const n = Number(valor) || 0;
  // Meio dB existe (o passo e 0,5), entao zero casas perderia informacao.
  return `${n > 0 ? "+" : ""}${n.toFixed(1).replace(".", ",")}`;
}

/**
 * Aplica o estado na cadeia e sincroniza a interface.
 *
 * A ORDEM IMPORTA: a cadeia e aplicada ANTES do texto de status. Se a cadeia
 * recusar (sem Web Audio, por exemplo), o status precisa dizer isso — e nao
 * afirmar um efeito que nao existe.
 */
function aplicarEQ() {
  const efeito = eqCadeia.aplicar(eqEstado);

  // Os sliders e o checkbox refletem o estado guardado, mesmo quando a cadeia
  // nao ligou: o usuario ve o que escolheu, e o status explica o resto.
  eqAtivo.checked = eqEstado.ativo;
  if (eqEstado.preset === "personalizado" && eqPreset && !eqPreset.querySelector('option[value="personalizado"]')) {
    const opt = document.createElement("option");
    opt.value = "personalizado";
    opt.textContent = "Personalizado";
    eqPreset.append(opt);
  }
  eqPreset.value = eqEstado.preset;
  eqBandas.querySelectorAll('input[type="range"]').forEach((slider, i) => {
    const valor = eqEstado.ganhos[i] ?? 0;
    if (Number(slider.value) !== valor) slider.value = String(valor);
    const saida = slider.parentElement?.querySelector("output");
    if (saida) saida.textContent = formatarGanho(valor);
  });

  salvarEQ(localStorage, eqEstado);

  if (eqEstado.ativo && !eqCadeia.disponivel && !efeito) {
    // Motivo concreto em vez de silencio: o usuario ligou e nada aconteceu.
    eqStatus.textContent = `Equalizador indisponível: ${eqCadeia.motivo ?? "o navegador não expõe a Web Audio API."}`;
  } else if (eqEstado.ativo && !eqTemEfeito(eqEstado)) {
    eqStatus.textContent = "Equalizador ligado, sem alteração — todas as bandas estão em zero.";
  } else {
    eqStatus.textContent = descreverEQ(eqEstado);
  }
  atualizarSeloDeAudio();
  if (typeof sincronizarEstudioDaVitrine === "function") sincronizarEstudioDaVitrine();
}

eqToggle.addEventListener("click", () => {
  eqPanel.hidden = !eqPanel.hidden;
  if (!eqPanel.hidden) {
    queuePanel.hidden = true;
    queueToggle.setAttribute("aria-pressed", "false");
    lyricsPanel.hidden = true;
    lyricsToggle.setAttribute("aria-pressed", "false");
  }
  eqToggle.setAttribute("aria-pressed", String(!eqPanel.hidden));
});
eqClose.addEventListener("click", () => {
  eqPanel.hidden = true;
  eqToggle.setAttribute("aria-pressed", "false");
});
eqAtivo.addEventListener("change", () => {
  eqEstado = { ...eqEstado, ativo: eqAtivo.checked };
  aplicarEQ();
  notify(eqAtivo.checked ? "Equalizador ligado." : "Equalizador desligado.");
});
eqPreset.addEventListener("change", () => {
  // Escolher um preset SUBSTITUI os ganhos — e o que o usuario espera ao
  // escolher "rock". O ajuste fino vem depois, banda a banda.
  const nome = eqPreset.value;
  eqEstado = { ...eqEstado, preset: nome, ganhos: ganhosDoPreset(nome), ativo: nome === "plano" ? eqEstado.ativo : true };
  aplicarEQ();
  notify(`Preset "${nome}" aplicado.`);
});
eqReset.addEventListener("click", () => {
  eqEstado = { ...eqEstado, preset: "plano", ganhos: ganhosDoPreset("plano") };
  eqCadeia.aplicarEfeitoDSP?.("desligado");
  dspEfeitoPersistido = "desligado";
  writeStored(DSP_EFEITO_KEY, "desligado");
  sincronizarChipsDsp("desligado");
  aplicarTempoETomGlobal({ velocidade: 1, manterTomOriginal: true }, { silencioso: true });
  aplicarEQ();
  notify("Equalizador voltou ao plano.");
});

// ORDENAR A FILA — o `sort` do Jockie aplicado a fila ja montada.
// `change` e nao `input`: ordenar a cada tecla digitada reordenaria a
// lista enquanto o usuario escolhe, e o alvo mudaria sob o dedo.
queueSortBy?.addEventListener("change", ordenarFilaPorCriterio);

queueClear.addEventListener("click", () => {
  queueContinuation.cancel();
  queueTracks = currentTrack ? [currentTrack] : [];
  queueBeforeShuffle = null;
  ordemDeEntradaDaFila = [];
  renderQueue();
  savePlaybackSession();
  compatController?.emit("queue_update", queueSnapshot());
  notify("Fila limpa.");
});
function changeLyricsOffset(delta) {
  if (!currentTrack) return;
  lyricsOffset = delta === null ? 0 : Math.round((lyricsOffset + delta) * 100) / 100;
  const texto = `${lyricsOffset > 0 ? "+" : ""}${lyricsOffset.toFixed(1).replace(".", ",")} s`;
  lyricsOffsetDisplay.textContent = texto;
  const vtrOffsetEl = byId("vtr-lyric-offset-val");
  if (vtrOffsetEl) vtrOffsetEl.textContent = texto.replace(" s", "s");
  if (!saveLyricsOffset(localStorage, currentTrack.id, lyricsOffset)) notify("O ajuste vale nesta janela; não foi possível salvá-lo.", true);
  syncLyrics();
}
byId("lyrics-delay").addEventListener("click", () => changeLyricsOffset(-.5));
byId("lyrics-advance").addEventListener("click", () => changeLyricsOffset(.5));
byId("lyrics-offset-reset").addEventListener("click", () => changeLyricsOffset(null));
byId("vtr-lyric-minus")?.addEventListener("click", () => changeLyricsOffset(-0.1));
byId("vtr-lyric-plus")?.addEventListener("click", () => changeLyricsOffset(0.1));
byId("vtr-lyric-copy")?.addEventListener("click", () => lyricsCopyButton?.click());
byId("vtr-lyric-lrc-import")?.addEventListener("click", () => byId("vtr-lyric-lrc-file")?.click());
byId("lyrics-import-lrc")?.addEventListener("click", () => byId("vtr-lyric-lrc-file")?.click());

const lyricsRescueEl = byId("lyrics-rescue");
const lyricsManualToggleBtn = byId("lyrics-manual-toggle");
const lyricsSearchTrackInput = byId("lyrics-search-track");
const lyricsSearchArtistInput = byId("lyrics-search-artist");
const lyricsSearchSubmitBtn = byId("lyrics-search-submit");
const lyricsPasteTextarea = byId("lyrics-paste-text");
const lyricsPasteSaveBtn = byId("lyrics-paste-save");
const lyricsManualClearBtn = byId("lyrics-manual-clear");

function preencherCamposResgateLetra(faixa = currentTrack) {
  if (!faixa) return;
  if (lyricsSearchTrackInput) {
    lyricsSearchTrackInput.value = limparTituloParaLetra(faixa.name || "", faixa.creator || "") || faixa.name || "";
  }
  if (lyricsSearchArtistInput) {
    lyricsSearchArtistInput.value = limparArtistaParaLetra(faixa.creator || "") || faixa.creator || "";
  }
}

function sincronizarResgateDeLetra({ abrir = null, letraSalvaManual = null } = {}) {
  if (lyricsManualClearBtn && typeof letraSalvaManual === "boolean") {
    lyricsManualClearBtn.hidden = !letraSalvaManual;
  }
  if (typeof abrir === "boolean" && lyricsRescueEl) {
    lyricsRescueEl.hidden = !abrir;
    lyricsManualToggleBtn?.setAttribute("aria-pressed", String(abrir));
    if (abrir) preencherCamposResgateLetra(currentTrack);
  }
}

function abrirBuscaManualDeLetra() {
  if (!currentTrack || currentTrack.isLive) {
    notify("Toque uma faixa primeiro para buscar ou colar a letra.");
    return;
  }
  if (typeof vitrine !== "undefined" && vitrine?.estaAberta?.()) {
    vitrine.fechar?.();
  }
  if (lyricsPanel) lyricsPanel.hidden = false;
  if (queuePanel) queuePanel.hidden = true;
  queueToggle?.setAttribute("aria-pressed", "false");
  sincronizarResgateDeLetra({ abrir: true });
  lyricsSearchTrackInput?.focus?.();
  lyricsSearchTrackInput?.select?.();
}

globalThis.__roquetifyAbrirBuscaManualLetra = abrirBuscaManualDeLetra;
globalThis.__roquetifyCriarPlaylist = () => abrirDialogoCriarPlaylist({ navegar: true });
globalThis.__roquetifyAdicionarFaixaAtualPlaylist = () => {
  if (!currentTrack) {
    notify("Nenhuma faixa tocando no momento.");
    return;
  }
  abrirOSeletorDePlaylists(currentTrack);
};

byId("vtr-lyric-manual")?.addEventListener("click", abrirBuscaManualDeLetra);
lyricsManualToggleBtn?.addEventListener("click", () => {
  if (!lyricsRescueEl) return;
  const abrir = lyricsRescueEl.hidden;
  sincronizarResgateDeLetra({ abrir });
  if (abrir) {
    lyricsSearchTrackInput?.focus?.();
    lyricsSearchTrackInput?.select?.();
  }
});

async function executarBuscaManualDeLetra() {
  if (!currentTrack || currentTrack.isLive) return;
  const trackQ = String(lyricsSearchTrackInput?.value ?? "").trim();
  const artistQ = String(lyricsSearchArtistInput?.value ?? "").trim();
  if (!trackQ || !artistQ) {
    notify("Informe o título da música e o artista para buscar.", true);
    return;
  }
  if (lyricsSearchSubmitBtn) lyricsSearchSubmitBtn.disabled = true;
  if (lyricsStatus) lyricsStatus.textContent = `Buscando letra de "${trackQ}" (${artistQ})…`;
  try {
    const q = new URLSearchParams({ track: trackQ, artist: artistQ, duration: "0" });
    const resp = await fetch(`/api/lyrics?${q}`);
    const data = await resp.json().catch(() => ({}));
    const achou = resp.ok && data?.lyrics && (data.lyrics.syncedLyrics || data.lyrics.plainLyrics);
    if (!achou) {
      if (lyricsStatus) lyricsStatus.textContent = `Nenhuma letra encontrada para "${trackQ}" — ${artistQ}. Tente ajustar o título ou cole a letra abaixo.`;
      notify("Nenhuma letra encontrada com esses termos.", true);
      return;
    }
    const provedor = `${data.provider || "LRCLIB"} · salva na faixa`;
    const payload = { ...data.lyrics, provider: provedor, manualSaved: true };
    renderLyrics(payload, provedor);
    await offlineAudio.saveLyrics(currentTrack, payload);
    syncLyrics();
    notify(`Letra de "${trackQ}" carregada e salva para esta faixa.`);
  } catch {
    if (lyricsStatus) lyricsStatus.textContent = "Falha ao consultar a letra manualmente. Verifique sua conexão ou cole a letra abaixo.";
    notify("Erro ao buscar a letra manualmente.", true);
  } finally {
    if (lyricsSearchSubmitBtn) lyricsSearchSubmitBtn.disabled = false;
  }
}

lyricsSearchSubmitBtn?.addEventListener("click", () => { void executarBuscaManualDeLetra(); });
for (const campoBuscaLetra of [lyricsSearchTrackInput, lyricsSearchArtistInput].filter(Boolean)) {
  campoBuscaLetra.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      void executarBuscaManualDeLetra();
    }
  });
}

lyricsPasteSaveBtn?.addEventListener("click", async () => {
  if (!currentTrack || currentTrack.isLive) {
    notify("Toque uma faixa primeiro para salvar a letra.", true);
    return;
  }
  const bruto = String(lyricsPasteTextarea?.value ?? "").trim();
  if (!bruto) {
    notify("Cole a letra no campo acima antes de salvar.", true);
    lyricsPasteTextarea?.focus?.();
    return;
  }
  const sincronizada = parseSyncedLyrics(bruto).length > 0;
  const payload = {
    syncedLyrics: sincronizada ? bruto : "",
    plainLyrics: bruto,
    provider: sincronizada ? "Letra manual (.lrc)" : "Letra manual",
    manualSaved: true,
  };
  renderLyrics(payload, payload.provider);
  await offlineAudio.saveLyrics(currentTrack, payload);
  if (lyricsPasteTextarea) lyricsPasteTextarea.value = "";
  syncLyrics();
  notify(sincronizada ? "Letra sincronizada salva nesta faixa." : "Letra manual salva nesta faixa.");
});

lyricsManualClearBtn?.addEventListener("click", async () => {
  if (!currentTrack) return;
  await offlineAudio.removeLyrics(currentTrack).catch(() => {});
  lyricsTrackId = null;
  if (lyricsManualClearBtn) lyricsManualClearBtn.hidden = true;
  notify("Letra manual removida; buscando novamente…");
  void loadLyrics(currentTrack);
});

byId("vtr-lyric-lrc-file")?.addEventListener("change", async (ev) => {
  const arq = ev.target?.files?.[0];
  if (ev.target) ev.target.value = "";
  if (!arq || !currentTrack) return;
  try {
    const conteudo = await arq.text();
    const limpo = String(conteudo ?? "").trim();
    if (!limpo) throw new Error("O arquivo .lrc selecionado está vazio.");
    const temTimestamps = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(limpo);
    const payload = temTimestamps
      ? { syncedLyrics: limpo, plainLyrics: "", provider: "Arquivo local (.lrc)", manualSaved: true }
      : { syncedLyrics: "", plainLyrics: limpo, provider: "Arquivo local (.lrc)", manualSaved: true };
    renderLyrics(payload, "Arquivo local (.lrc)");
    await offlineAudio.saveLyrics(currentTrack, payload);
    syncLyrics();
    notify(`Letra "${arq.name}" carregada e salva offline para esta faixa.`);
  } catch (erro) {
    notify(erro?.message || "Não foi possível importar o arquivo .lrc.", true);
  }
});
function setLyricsFollow(value) {
  lyricsFollow = value;
  lyricsFollowButton.setAttribute("aria-pressed", String(value));
  lyricsFollowButton.textContent = value ? "Seguindo letra" : "Retomar acompanhamento";
  if (value) { delete lyricsContent.dataset.activeIndex; syncLyrics(); }
}
lyricsFollowButton.addEventListener("click", () => setLyricsFollow(!lyricsFollow));
lyricsContent.addEventListener("wheel", () => setLyricsFollow(false), { passive: true });
lyricsContent.addEventListener("touchstart", () => setLyricsFollow(false), { passive: true });

/* ===========================================================================
   O BOTAO DA LETRA — tres estados, com o rotulo dizendo em qual esta
   ===========================================================================
   *Antes: `lyricsToggle.addEventListener("click", ...)` abria e fechava o
   painel — e **nada era lembrado**.*

   **Agora ele cicla:** `auto -> sempre -> nunca -> auto`.

   ---------------------------------------------------------------------------
   E O ROTULO VAI PARA O `title` — e NAO para dentro do botao
   ---------------------------------------------------------------------------
   **MEDIDO, com a sonda da barra, depois de eu pôr o texto DENTRO do botao:**

       #lyrics-toggle   44x44  em(1500,907)   altura-do-texto=** CORTADO **

   > ***Um botao de `44x44` e um ICONE. Ele nao comporta "Letra: sob demanda"
   > — dezenove caracteres.***
   >
   > *E o print mostrou o preco: **"Letra:" partido ao meio**, com a palavra
   > flutuando sobre os controles vizinhos.*

   **A informacao NAO se perde:** *ela vai para o `title` (o balao) e para o
   `aria-label` (o leitor de tela) — *que e onde os outros botoes do dock ja a
   tem.*

   ***Um botao de icone diz o que FAZ pelo desenho, e em que ESTADO esta pelo
   `title`.***
   */
function pintarOBotaoDaLetra() {
  // **O desenho continua sendo o icone do HTML** — *o texto nao entra aqui.*
  lyricsToggle.title = `${ROTULO_DA_LETRA[modoDaLetra]} — clique para alternar`;
  lyricsToggle.setAttribute("aria-label", ROTULO_DA_LETRA[modoDaLetra]);
  // =========================================================================
  // O `#2565` — *o botao acende quando a letra esta' A' VISTA*
  // =========================================================================
  // ***O operador:*** *«se as letras estao visiveis entao o botao deve estar
  // ativo»*.
  //
  // ***E antes era (`#2564`, medido ao vivo):***
  //
  //     `lyricsToggle.setAttribute("aria-pressed", String(modoDaLetra !== "auto"));`
  //
  // *— *logo em modo **`auto`** o botao ficava **apagado** *— *e o modo `auto` e'
  // exactamente aquele em que o painel **abre sozinho**. *Resultado medido:
  // *modo `auto`, *painel **aberto**, *e o `vtr-letra` com `pressed= false`.*
  //
  // > ### ***"E eram **dois** relogios diferentes: *o `aria-pressed` falava do
  // > ### **modo**, *e o olho le'-o como «esta' ligado?» — *e o painel podia
  // > ### estar aberto com o botao apagado."***
  //
  // ***Agora o `aria-pressed` responde a' unica pergunta que o olho faz:
  // *a letra esta' `a' vista`?*** *— *que e' `letraQuerida()` *(`L585`:
  // *`modoDaLetra !== "nunca"`).
  //
  // =========================================================================
  // 2026-10-25 — ESTA REGRA FOI REVERTIDA PELO OPERADOR
  // =========================================================================
  // ***O operador, ao vivo no app:*** *«o botao de letras esta aceso mas a
  // letra nao aparece — se nao tem letra nao pode ta ligado acesso o botao».*
  //
  // **E ele esta' certo, e o `#2565` media a coisa errada.** `letraQuerida()`
  // responde «o MODO permite letra?» — *nao* «esta faixa TEM letra?». Com o
  // modo em `auto`, o botao acendia para QUALQUER faixa, inclusive para as que
  // o LRCLIB devolve `404` (medido em 23/10: «Pós (Ao Vivo)» nao tem letra).
  // Resultado: botao aceso, painel aberto, e nada dentro.
  //
  // ***A pergunta certa e' a do operador: «ha letra AQUI?»*** *— e quem sabe
  // isso e' o `renderLyrics`, que acabou de falar com o servidor. Por isso o
  // `aria-pressed` sai daqui e passa a ser escrito por `marcarBotaoDeLetra`
  // (`L5260`), num lugar so'.
  //
  // **O MODO nao se perde:** continua no `title` e no `aria-label`, duas linhas
  // acima — «Letra: sob demanda» / «Letra: sempre» / «Letra: nunca».
  // =========================================================================
  // `lyricsToggle.setAttribute("aria-pressed", String(letraQuerida()));`
}

function aplicarOModoDaLetra() {
  try {
    localStorage.setItem(CHAVE_DA_LETRA, modoDaLetra);
  } catch { /* ver acima */ }
  pintarOBotaoDaLetra();
  // =========================================================================
  // 2026-10-25 — MUDAR O MODO TEM DE MEXER NO BOTAO, NOS DOIS SENTIDOS
  // =========================================================================
  // MEDIDO ao vivo, com `Blinding Lights` a tocar e 40 linhas ja carregadas:
  // mudei o modo para «desligada» pela interface e o botao FICOU ACESO, com
  // `aria-pressed='true'` e `data-sem-letra` ausente. A causa: este `if`
  // fecha o painel e nao diz nada ao botao — ele continuava a repetir o
  // estado da letra que ja' tinha sido carregada.
  //
  // E o outro sentido tambem faltava: ao RELIGAR, nada reavaliava a letra.
  // O `loadLyrics` sai cedo quando `lyricsTrackId === item.id && lyricsLines
  // .length` — logo, para uma faixa que ja' tinha letra carregada, religar
  // nao fazia nada e o painel reabria vazio.
  //
  // **Agora os dois sentidos sao explicito**: desligar apaga o estado e marca
  // o botao com o motivo certo (`desligada`, que e' DIFERENTE de `nao-existe`);
  // religar volta a perguntar ao LRCLIB.
  // **"nunca" fecha o painel** — *e a vitrine para de mostrar a letra.*
  if (!letraQuerida()) {
    lyricsPanel.hidden = true;
    vitrine?.mostrarLetra?.(false);
    lyricsRequest?.abort();
    lyricsLines = [];
    lyricsContent.replaceChildren();
    lyricsStatus.textContent = "A letra está desligada. Clique em “Letra: desligada” para ligar.";
    marcarBotaoDeLetra(false, "A letra está desligada — clique para ligar", "desligada");
  } else {
    vitrine?.mostrarLetra?.(true);
    // Reavalia: `loadLyrics` sabe sair cedo se a letra desta faixa ja' existe.
    if (currentTrack) void loadLyrics(currentTrack);
  }
}
// ===========================================================================
// OS HANDLERS DA VITRINE - as MESMAS acoes, por outro caminho
// ===========================================================================
// *Eles chamam as funcoes que o dock ja chama* - `playerToggle`, `skipTo` e o
// `playerProgress`. **Nenhuma logica nova: um segundo botao para a mesma
// acao.**
//
// > ***E o `seek` da vitrine alimenta o MESMO `playerProgress`*** - *para os
// > dois nao poderem divergir sobre onde a musica esta.*
vtrPlay?.addEventListener("click", () => playerToggle.click());
vtrAnterior?.addEventListener("click", () => playerPrevious.click());
vtrProximo?.addEventListener("click", () => playerNext.click());

// ===========================================================================
// OS QUATRO CONTROLES QUE A VITRINE NAO TINHA
// ===========================================================================
// **O operador, com estas palavras:**
//
//     "a vitrini esta sem as opçoes de ver as letras da musicas, a de trocar o
//      disco, a de ativar e desativar o giro, desativar e ativar o equalizador
//      em volta"
//
// ***E a medicao confirmou:***
//
//     #lyrics-toggle 44x44  na-vitrine=**NAO**
//     #disco-toggle  44x44  na-vitrine=**NAO**
//
// *Os dois existiam SO no dock.*
//
// ---------------------------------------------------------------------------
// E ELES **DELEGAM**, como os tres que ja existiam
// ---------------------------------------------------------------------------
// *O `L5486-5488` e o padrao provado:* *o botao da vitrine **clica** o do dock,
// e a logica vive num lugar so.*
//
// > ***E e isso que impede os dois de divergirem*** - *o defeito classico de
// > ter dois caminhos para a mesma acao.*
//
// ***O `#vtr-letra` cicla os TRES estados*** (`auto → sempre → nunca`), e o
// `#vtr-disco` cicla os **tres modos** (`capa → quadrado → redondo`) —
// *exatamente o que os botoes do dock fazem.*
//
// ***E o GIRO:*** *ele ja e governado pelo `body.is-tocando` no CSS* — *entao
// "ativar e desativar o giro" e o modo do disco (`capa` nao gira).*
// ===========================================================================
// ---------------------------------------------------------------------------
// E O `ReferenceError` QUE ISTO CAUSOU — e o `const` nao sobe
// ---------------------------------------------------------------------------
// **MEDIDO em 22/10/2026, com a pagina recarregada:**
//
//     ** EXCECAO: ReferenceError: Cannot access 'discoToggle' before
//                 initialization | at src/app.js:5560:61
//
// ***E os OITO elementos da vitrine mediram `0x0`:*** *o script morreu aqui, e
// nada depois rodou — nem o transporte, nem os controles, nem o canvas.*
//
// > ***O `discoToggle` e um `const` declarado na linha `5868`, e eu o usava na
// > `5530`.*** *E `const` **nao** sofre hoisting: da `ReferenceError`.*
//
// **A correcao: le o botao NA HORA DO CLIQUE**, e nao o captura antes.
// *Assim a ordem das declaracoes deixa de importar — *e e o padrao que o
// `byId` do projeto ja usa em todo lugar.*
// ---------------------------------------------------------------------------
const vtrShuffle = byId("vtr-shuffle");
const vtrRepeat = byId("vtr-repeat");
const vtrLetra = byId("vtr-letra");
const vtrDisco = byId("vtr-disco");

byId("vtr-favorite")?.addEventListener("click", () => {
  if (currentTrack) toggleFavorite(currentTrack);
});
byId("vtr-add-playlist")?.addEventListener("click", () => {
  if (currentTrack) abrirOSeletorDePlaylists(currentTrack);
});

let cinemaIdleTimer = 0;
function cancelarIdleCinemaVitrine() {
  if (cinemaIdleTimer) {
    clearTimeout(cinemaIdleTimer);
    cinemaIdleTimer = 0;
  }
  vitrineEl?.classList.remove("is-imersiva-idle");
}
function agendarIdleCinemaVitrine() {
  cancelarIdleCinemaVitrine();
  if (!vitrine?.estaAberta?.() || cenaVitrineAtual !== "cinema" || audio.paused) return;
  cinemaIdleTimer = setTimeout(() => {
    cinemaIdleTimer = 0;
    if (vitrine?.estaAberta?.() && cenaVitrineAtual === "cinema" && !audio.paused) {
      vitrineEl?.classList.add("is-imersiva-idle");
    }
  }, 3200);
}
vitrineEl?.addEventListener("pointermove", agendarIdleCinemaVitrine, { passive: true });
vitrineEl?.addEventListener("pointerdown", agendarIdleCinemaVitrine, { passive: true });
document.addEventListener("keydown", () => {
  if (vitrineEl?.classList.contains("is-imersiva-idle") || (vitrine?.estaAberta?.() && cenaVitrineAtual === "cinema")) {
    agendarIdleCinemaVitrine();
  }
}, { passive: true });

function atualizarUiTelaCheia(ativa) {
  const ligado = Boolean(ativa);
  document.body.dataset.telaCheia = ligado ? "true" : "false";
  const btnFs = byId("vtr-fullscreen-toggle");
  if (btnFs) {
    btnFs.setAttribute("aria-pressed", String(ligado));
    btnFs.setAttribute("aria-label", ligado ? "Sair da tela cheia (F11)" : "Tela cheia (F11)");
    btnFs.title = ligado ? "Sair da tela cheia (F11)" : "Tela cheia (F11)";
    mostrarIcone(btnFs, ligado ? "retrair" : "expandir");
  }
}

async function alternarTelaCheiaReal() {
  try {
    const ponte = globalThis.roquetifyDesktop;
    const jaEsta = document.body.dataset.telaCheia === "true";
    if (ponte?.janelaAcao) {
      const resp = await ponte.janelaAcao("tela-cheia", !jaEsta);
      if (resp && typeof resp === "object" && "telaCheia" in resp) {
        atualizarUiTelaCheia(resp.telaCheia);
        if ("maximizada" in resp) pintarOEstadoDaJanela(resp);
      } else {
        const est = await (ponte.janelaEstado?.() ?? ponte.estadoJanela?.());
        atualizarUiTelaCheia(Boolean(est?.telaCheia));
        if (est && typeof est === "object") pintarOEstadoDaJanela(est);
      }
      return;
    }
    const fsAtual = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsAtual) {
      await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
      atualizarUiTelaCheia(false);
    } else if (document.documentElement?.requestFullscreen || document.documentElement?.webkitRequestFullscreen) {
      await (document.documentElement.requestFullscreen?.() ?? document.documentElement.webkitRequestFullscreen?.());
      atualizarUiTelaCheia(true);
    }
  } catch {
    notify("Não foi possível alternar a tela cheia neste ambiente.", true);
  }
}

byId("vtr-fullscreen-toggle")?.addEventListener("click", () => {
  void alternarTelaCheiaReal();
});
byId("vtr-miniplayer-toggle")?.addEventListener("click", async () => {
  const cenaAntes = cenaVitrineAtual;
  const estudioAntes = estudioVitrineEstaAbertoAgora();
  try {
    if (document.body.dataset.telaCheia === "true") {
      const ponte = globalThis.roquetifyDesktop;
      if (ponte?.janelaAcao) {
        const resp = await ponte.janelaAcao("tela-cheia", false);
        atualizarUiTelaCheia(Boolean(resp?.telaCheia));
      } else if (document.fullscreenElement || document.webkitFullscreenElement) {
        await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
        atualizarUiTelaCheia(false);
      }
    }
  } catch { /* segue */ }
  await toggleMiniPlayer(true, {
    veioDaVitrine: true,
    cena: cenaAntes,
    estudio: estudioAntes,
  });
});
document.addEventListener("fullscreenchange", () => {
  invalidarMedidasDoDisco();
  invalidarDimensoesWaveform();
  if (!globalThis.roquetifyDesktop?.janelaAcao) {
    atualizarUiTelaCheia(Boolean(document.fullscreenElement));
  }
});

vtrShuffle?.addEventListener("click", () => byId("player-shuffle")?.click());
vtrRepeat?.addEventListener("click", () => byId("player-repeat")?.click());
// ***O CLIQUE DA LETRA NAO PODE DEPENDER DE UM BOTAO ESCONDIDO.***
// =========================================================================
// *MEDIDO a 2026-11-02, no emulador:* *toquei no `#vtr-letra` e **nada
// aconteceu** — *nem um pedido a `/api/lyrics` no logcat.*
//
// *A causa era a linha que aqui estava:*
//
//     vtrLetra.addEventListener("click", () => byId("lyrics-toggle").click());
//
// ***O `#lyrics-toggle` esta' `display: none` no mini-player*** — *foi o meu
// CSS que o escondeu, quando limpei a barra.*
// *E um botao com `display: none` **nao responde ao `.click()`**.*
//
// *A cura: o `#vtr-letra` **chama a funcao de verdade**, e nao simula um
// clique noutro botao.* *O `#lyrics-toggle` do dock continua a existir para
// quem o veja; aqui usa-se a mesma funcao que ele usa.*
vtrLetra?.addEventListener("click", () => {
  // *A funcao e' a mesma que o botao do dock chama. Procura-se pelo nome,
  // para o dia em que ela mude ficar claro onde.*
  const abrir = globalThis.__roquetifyAbrirLetra;
  if (typeof abrir === "function") abrir();
});
vtrDisco?.addEventListener("click", () => byId("disco-toggle")?.click());

/**
 * **Espelha o estado dos controles do dock nos da vitrine.**
 *
 * *Sem isto, o `#vtr-shuffle` ficaria sempre com `aria-pressed="false"` enquanto
 * o do dock estivesse ligado* - *e os dois diriam coisas diferentes sobre o
 * mesmo estado.*
 *
 * ***E ele le os quatro do DOM a cada chamada*** - *pelo mesmo motivo do
 * `ReferenceError` acima: a ordem das declaracoes nao pode governar isto.*
 */
function espelharOsControlesNaVitrine() {
  const par = [
    [vtrShuffle, "player-shuffle"],
    [vtrRepeat, "player-repeat"],
    [vtrLetra, "lyrics-toggle"],
    [vtrDisco, "disco-toggle"],
  ];
  for (const [naVitrine, idNoDock] of par) {
    const noDock = byId(idNoDock);
    if (!naVitrine || !noDock) continue;
    const press = noDock.getAttribute("aria-pressed");
    if (press !== null) naVitrine.setAttribute("aria-pressed", press);
    // **E o `title` e o `aria-label` tambem** - *e o que diz o estado atual.*
    if (noDock.title) naVitrine.title = noDock.title;
    if (noDock.getAttribute("aria-label")) {
      naVitrine.setAttribute("aria-label", noDock.getAttribute("aria-label"));
    }
    // **E o `disabled`** - *o `#lyrics-toggle` fica inerte em faixa ao vivo.*
    naVitrine.disabled = noDock.disabled;
    // =======================================================================
    // O `(6)` DO OPERADOR — e a linha que FALTAVA aqui
    // =======================================================================
    // ***As quatro linhas acima copiam o `aria-pressed`, o `title`, o
    // `aria-label` e o `disabled`.*** *E o ICONE ficava por copiar.*
    //
    // **MEDIDO em 22/10/2026, com `sondas/os-tres-estados-do-repeat.py`:**
    //
    //     estado 0:  dock=off    vitrine=off     rotulo "Ativar repetição"
    //     clique 1:  dock=**all** vitrine=**off** rotulo "Repetir uma faixa"
    //     clique 2:  dock=**one** vitrine=**off** rotulo "Desativar repetição"
    //     clique 3:  dock=off    vitrine=off     rotulo "Ativar repetição da fila"
    //
    // > ### ***"O rotulo acompanha e o icone nao — *porque o rotulo e um
    // > ### ATRIBUTO, e o icone visivel e estado interno do `<svg>`."***
    //
    // ***O `#vtr-repeat` tem os tres `<svg>` (`data-icon="off|all|one"`), e o
    // `mostrarIcone` sabe pinta-los.*** *Faltava chama-lo.*
    //
    // ***E nao se inventa o nome do icone:*** *le-se o `data-icon` do `<svg>`
    // que o dock esta a mostrar — *seja ele qual for.*
    // =======================================================================
    const iconeDoDock = noDock.querySelector("[data-icon]:not([hidden])")?.dataset.icon;
    if (iconeDoDock) mostrarIcone(naVitrine, iconeDoDock);
  }
}
// **E ele roda sempre que um dos quatro muda** - *pelo caminho que for.*
// ===========================================================================
// O `(10)` — O `title` DO RATO, copiado do `aria-label` do LEITOR DE ECRA
// ===========================================================================
// ***As palavras do operador:***
//
// > ***"botao sem informaçao ao passar o mouse em cima"***
//
// **MEDIDO, com `sondas/o-dock-e-a-capa.py`:**
//
//     player-favorite ... ** SEM TITLE **   aria="Salvar na biblioteca"
//     player-shuffle .... ** SEM TITLE **   aria="Ativar ordem aleatória"
//     player-previous ... ** SEM TITLE **   aria="Faixa anterior"
//     player-toggle ..... ** SEM TITLE **   aria="Continuar"
//     player-next ....... ** SEM TITLE **   aria="Próxima faixa"
//     player-repeat ..... ** SEM TITLE **   aria="Ativar repetição"
//     eq-toggle ......... ** SEM TITLE **   aria="Abrir equalizador"
//
// ***Setes botoes, e todos tinham `aria-label`.***
//
// > ### ***"O `aria-label` responde ao leitor de ecra, e o `title` responde ao
// > ### RATO — *e foi o rato que o operador usou."***
//
// ---------------------------------------------------------------------------
// E NAO SE ESCREVEM SETE TOOLTIPS QUANDO OITO JA EXISTEM
// ---------------------------------------------------------------------------
// ***O `title` COPIA o `aria-label`.*** *Assim nunca divergem — o defeito
// classico de ter o mesmo texto escrito em dois sitios.*
//
// > ***"Nao se escrevem sete tooltips quando oito ja existem: *copia-se o que o
// > leitor de ecra ja le."***
//
// ***E so onde o `title` FALTA*** - *os que ja o tem (`#player-download`,
// `#mini-player-toggle`, `#tools-toggle`, `#queue-toggle`, `#vitrine-toggle`)
// ficam como estao, porque os deles sao mais ricos que o `aria-label`.*
// ===========================================================================
function darTitleAosBotoesDoDock() {
  const barra = byId("player-dock") ?? document.querySelector(".player-dock");
  if (!barra) return 0;
  let dados = 0;
  for (const botao of barra.querySelectorAll("button")) {
    if (botao.title) continue;                       // ja tem: nao se toca
    const rotulo = botao.getAttribute("aria-label");
    if (!rotulo) continue;                           // sem rotulo: nao se inventa
    botao.title = rotulo;
    dados += 1;
  }
  return dados;
}
darTitleAosBotoesDoDock();

for (const id of ["player-shuffle", "player-repeat", "lyrics-toggle", "disco-toggle"]) {
  byId(id)?.addEventListener("click", () => queueMicrotask(espelharOsControlesNaVitrine));
}
// *E no boot, e quando a vitrine abre.*
espelharOsControlesNaVitrine();

vtrProgresso?.addEventListener("input", () => {
  if (!playerProgress) return;
  definirProgresso(vtrProgresso.value);
  playerProgress.dispatchEvent(new Event("input", { bubbles: true }));
});

lyricsToggle.addEventListener("click", () => {
  const i = MODOS_DA_LETRA.indexOf(modoDaLetra);
  modoDaLetra = MODOS_DA_LETRA[(i + 1) % MODOS_DA_LETRA.length];
  // **No `auto` o clique abre o painel** — *e e o comportamento de sempre.*
  if (modoDaLetra === "auto") {
    lyricsPanel.hidden = false;
    queuePanel.hidden = true;
    queueToggle.setAttribute("aria-pressed", "false");
    loadLyrics();
  }
  aplicarOModoDaLetra();
});

// ***A FUNCAO QUE A VITRINE CHAMA.***
// *O `#vtr-letra` da vitrine nao pode simular um clique no `#lyrics-toggle`
// — *esse botao esta' `display: none` no mini-player, e um elemento com
// `display: none` **nao responde ao `.click()`**.*
//
// *Aqui expoe-se o que a vitrine precisa: abrir o painel e carregar.*
//
// *E' deliberadamente pequena e nao mexe no `modoDaLetra`:* *a vitrine pede
// «mostra a letra», nao «cicla a preferencia».*
globalThis.__roquetifyAbrirLetra = function () {
  try {
    if (!letraQuerida()) {
      modoDaLetra = "auto";
      aplicarOModoDaLetra();
    }
    const naVitrine = typeof vitrine !== "undefined" && vitrine?.estaAberta?.();
    if (naVitrine) {
      vitrine.mostrarLetra?.(true);
      if (cenaVitrineAtual === "vinil") aplicarCenaVitrine("padrao");
      if (typeof fecharEstudioDaVitrine === "function") fecharEstudioDaVitrine();
    } else {
      if (lyricsPanel) lyricsPanel.hidden = false;
      if (queuePanel) queuePanel.hidden = true;
      queueToggle?.setAttribute("aria-pressed", "false");
    }
    if (typeof loadLyrics === "function") loadLyrics();
    if (naVitrine) vitrine.atualizar();
  } catch (e) {
    console.warn("abrir letra:", e);
  }
};

lyricsClose.addEventListener("click", () => {
  lyricsPanel.hidden = true;
  // **Fechar a mao nao muda a preferencia** — *so o ciclo do botao muda.*
  lyricsToggle.setAttribute("aria-pressed", "false");
});
// ===========================================================================
// O VOLTAR NAO PODE TIRAR O USUARIO DO APP
// ===========================================================================
// MEDIDO: `history.back()` no PRIMEIRO estado da sessao **volta para a pagina
// anterior do navegador** — que pode ser outro site, ou vazio.
//
//     antes:  hash = "#/home"       history.length = 2
//     depois: hash = ""             <- o app SUMIU, e o `history-forward` junto
//
// **Nao e um defeito do `history.back()`: e o comportamento do navegador.**
// O defeito e o app chamar `back()` **sem saber se ha para onde voltar**.
//
// A regra que o proprio app ja usa noutro lugar:
//
//     "uma seta que nao faz nada parece defeito"   -> avisar em vez de silenciar
//
// E aqui a seta faz PIOR que nada: ela sai do app.
//
// A correcao: contar as rotas que o APP empilhou. Se o contador esta em zero,
// avisa; se nao, volta. **O contador e do app, e nao do navegador** — e por
// isso ele sabe a diferenca entre "voltar uma tela" e "sair do app".
// `atras` = quantas rotas o app empilhou ALEM da atual.
// `frente` = quantas foram desempilhadas e podem ser refeitas.
//
// **O navegador nao expoe nenhum dos dois** — e por isso o app conta.
// ===========================================================================
// A CONTAGEM COMECA ERRADA SE SO CONTA EVENTOS
// ===========================================================================
// MEDIDO: com 2 rotas empilhadas, o "voltar" deixou voltar TRES vezes — e a
// terceira **saiu do app** (`hash` vazio, `#main-content` sumiu).
//
// **A causa era a minha contagem:** eu contava `hashchange`, e **a rota
// inicial nao dispara `hashchange`** — ela ja existia antes do primeiro
// listener.
//
// > *Contar eventos perde o estado que ja existia antes do primeiro evento.*
//
// O ponto de partida certo: **a rota de entrada ja e UMA tela.** O usuario
// veio de fora, e nao ha para onde voltar dentro do app.
// ===========================================================================
// O CONTADOR DE TELAS — e as TRES medicoes que ele exigiu
// ===========================================================================
// **1. Contar so `hashchange` nao funciona:** o estado inicial nao dispara
//    evento, entao a conta comeca errada.
//
// **2. Contar o `hashchange` do proprio botao tambem nao:** `history.back()`
//    dispara `hashchange`, e o listener incrementa — **e o contador nunca
//    chega a zero.**
//
// **3. Guardar a profundidade no `history.state` durante o `hashchange`
//    tambem nao:** MEDIDO —
//
//        apos ir para #/library     profundidade=1
//        apos ir para #/history     profundidade=1    <- NAO subiu
//        depois de voltar 1         profundidade=2    <- SUBIU ao voltar
//
//    **O `hashchange` chega DEPOIS de o navegador mudar de entrada** — e o
//    `replaceState` grava na entrada nova a profundidade da anterior.
//
// > *Quando o evento chega, o mundo ja mudou. Quem conta por evento conta o
// > passado no lugar errado.*
//
// ---------------------------------------------------------------------------
// A SOLUCAO QUE FICOU: um contador do APP, com a origem marcada
// ---------------------------------------------------------------------------
// O botao de voltar **avisa antes de pedir o `back()`**. Assim o listener sabe
// se a mudanca de hash veio do usuario ou do proprio botao.
let telasAtras = 0;
let voltandoAgora = false;

window.addEventListener("hashchange", () => {
  // So rotas contam. **A ancora do skip-link nao e navegacao.**
  if (!location.hash.startsWith("#/")) return;

  if (voltandoAgora) {
    // A mudanca veio do proprio botao: o contador ja foi ajustado por ele.
    voltandoAgora = false;
    return;
  }
  telasAtras += 1;
});

historyBack.addEventListener("click", () => {
  if (telasAtras <= 0) {
    notify("Esta e a primeira tela da sessao.");
    return;
  }
  telasAtras -= 1;
  voltandoAgora = true;
  history.back();
});

historyForward.addEventListener("click", () => {
  // `history.forward()` sem frente **nao sai do app** — ele fica parado.
  // Nao ha o que guardar: o proprio navegador ja limita.
  telasAtras += 1;
  voltandoAgora = true;
  history.forward();
  // Se nao havia frente, o hash nao muda — e o contador precisa voltar.
  setTimeout(() => {
    if (voltandoAgora) {
      voltandoAgora = false;
      telasAtras = Math.max(0, telasAtras - 1);
      notify("Nao ha tela a frente.");
    }
  }, 120);
});

clearHistory.addEventListener("click", () => {
  writeStored(HISTORY_KEY, []);
  renderHistory();
  notify("Histórico limpo.");
});

document.addEventListener("click", closeTrackMenu);
document.addEventListener("scroll", closeTrackMenu, true);
window.addEventListener("resize", closeTrackMenu);

// ===========================================================================
// 2026-10-28 — O MENU QUE SE FECHAVA A SI PROPRIO, e o teclado que o abria
// ===========================================================================
// ***MEDIDO na auditoria de acessibilidade, e e' o defeito mais grave de todos
// os que ela achou:***
//
//     `abrirOMenuDeContexto` mostra o menu e faz `actions[0].focus()`  (L4017)
//     mas o `click` que o ABRIU continua a borbulhar ate' ao `document`
//     e o handler acima (`closeTrackMenu`, L9900) ve um alvo FORA do menu
//     *** e fecha tudo, devolvendo o foco ao botao ***
//
// > ### ***"Para teclado, o `Enter` no botao `⋯` abre-e-fecha no MESMO gesto."***
//
// *Com o rato ninguem notou durante meses:* *o `click` do rato chega **antes** de
// o menu existir (o `contextmenu` abriu-o noutro evento), e o clique seguinte ja'
// e' intencional.*
//
// ***K teclado muda tudo:*** *o `Enter` dispara `click`, *e e' **esse** clique que
// abre o menu e depois o mata.*
//
// A cura tem duas metades, e as duas sao necessarias:
//   1. o handler de fechar **ignora** os cliques que vem do que abriu o menu
//      (dentro de `#track-context-menu` ou de um `.track-more`)
//   2. o menu ganha o teclado que o `role="menu"` promete — *setas, Home, End*
// ===========================================================================
document.removeEventListener("click", closeTrackMenu);
document.addEventListener("click", (evento) => {
  if (!trackContextMenu || trackContextMenu.hidden) return;
  const alvo = evento.target;
  if (alvo instanceof Element
    && (trackContextMenu.contains(alvo) || alvo.closest(".track-more, #track-context-menu"))) {
    return;   // *foi o proprio menu, ou o botao que o abriu — *nao e' um clique «fora»*
  }
  closeTrackMenu();
});

// ***O TECLADO QUE O `role="menu"` PROMETE.*** *Sem isto, ou se punha o papel, ou
// se cumpria o contrato — *o WAI-ARIA nao aceita o papel sem o comportamento.*
//
// ***E A PRIMEIRA VERSAO NAO FUNCIONOU, e esta' medido:***
//
//     o espia viu .... { key: "ArrowDown", menuAberto: true,
//                        focoAntes: "Ouvir agora", *** defaultPrevented: false ***,
//                        depois: "Ouvir agora" }
//
// *`defaultPrevented: false` prova que o handler **nao correu** — *logo alguem
// chama `stopPropagation` entre o botao e o `document`.*
//
// ***A cura: `capture`.*** *Em captura o handler corre **antes** de qualquer
// paragem no caminho, tal como o espião que o apanhou.*
// ===========================================================================
document.addEventListener("keydown", (evento) => {
  if (!trackContextMenu || trackContextMenu.hidden) return;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(evento.key)) return;
  // *um campo de texto dentro do menu tem as setas para si*
  if (evento.target instanceof HTMLInputElement || evento.target instanceof HTMLTextAreaElement) return;
  const itens = [...trackContextMenu.querySelectorAll('[role="menuitem"]')];
  if (!itens.length) return;
  evento.preventDefault();
  const actual = itens.indexOf(document.activeElement);
  const proximo = evento.key === "Home" ? 0
    : evento.key === "End" ? itens.length - 1
      : evento.key === "ArrowDown" ? (actual + 1) % itens.length
        : (actual <= 0 ? itens.length - 1 : actual - 1);
  itens[proximo].focus();
}, true);

document.addEventListener("keydown", (event) => {
  const dialogoAberto = Boolean(document.querySelector("dialog[open]"));
  const typing = event.target instanceof HTMLInputElement
    || event.target instanceof HTMLTextAreaElement
    || event.target instanceof HTMLSelectElement
    || Boolean(event.target?.isContentEditable)
    || dialogoAberto;
  if (event.key === "Escape") {
    if (dialogoAberto) return;
    if (trackContextMenu && !trackContextMenu.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeTrackMenu();
    } else if (toolsPanel && !toolsPanel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      fecharOPainelDeFerramentas();
    } else if (queuePanel && !queuePanel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      queuePanel.hidden = true;
      queueToggle?.setAttribute("aria-pressed", "false");
    } else if (lyricsPanel && !lyricsPanel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      lyricsPanel.hidden = true;
      lyricsToggle?.setAttribute("aria-pressed", "false");
    } else if (eqPanel && !eqPanel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      eqPanel.hidden = true;
      eqToggle?.setAttribute("aria-pressed", "false");
    } else if (fecharOPainelDeAjustes()) {
      event.preventDefault();
      event.stopPropagation();
    } else if (miniPlayerEnabled) {
      event.preventDefault();
      event.stopPropagation();
      toggleMiniPlayer();
    } else {
      closeTrackMenu();
    }
  } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
    event.preventDefault();
    paletaDeComandos?.alternar();
  } else if (event.key === "[" && !typing && !event.ctrlKey && !event.altKey && currentTrack && !currentTrack.isLive) {
    event.preventDefault();
    marcarPontoLoopA();
  } else if (event.key === "]" && !typing && !event.ctrlKey && !event.altKey && currentTrack && !currentTrack.isLive) {
    event.preventDefault();
    marcarPontoLoopB();
  } else if (event.key === "\\" && !typing && !event.ctrlKey && !event.altKey && (loopAB.estado().a !== null || loopAB.estado().b !== null)) {
    event.preventDefault();
    limparLoopAB();
  } else if (event.key.toLowerCase() === "c" && !typing && !event.ctrlKey && !event.altKey && vitrine?.estaAberta?.()) {
    event.preventDefault();
    alternarCenaDaVitrine();
  } else if (event.key.toLowerCase() === "e" && !typing && !event.ctrlKey && !event.altKey && vitrine?.estaAberta?.()) {
    event.preventDefault();
    byId("vtr-estudio-toggle")?.click();
  } else if (event.ctrlKey && event.key.toLowerCase() === "m" && !typing) {
    event.preventDefault();
    toggleMiniPlayer();
  } else if (event.key === "/" && !typing) {
    event.preventDefault();
    input.focus();
    input.select();
  // =========================================================================
  // O `V` ABRE A VITRINE — e o defeito era de DESCOBERTA
  // =========================================================================
  // **O operador disse, literalmente:** *"ainda nao achei as vitrinis de
  // musica"* — *e a vitrine EXISTE: ele mesmo mandou print dela.*
  //
  // **MEDIDO:** *o botao `#vitrine-toggle` tinha **so** `aria-label`. Servia ao
  // leitor de tela, e a quem enxerga mostrava **um retangulo com um triangulo
  // de play dentro** — *ao lado de cinco outros icones pequenos e sem rotulo.*
  //
  // > ***O operador olhou para ele e viu "mais um icone de play".***
  //
  // **E o `V` e o atalho que faltava, na mesma familia dos que ja existem:**
  //
  //     Ctrl+M ... o mini player
  //     / ........ a busca
  //     M ........ curtir
  //     V ........ **a vitrine**
  //
  // *E ele fecha se ja estiver aberta — um atalho que so abre obriga a procurar
  // o `Esc`.*
  } else if (event.key.toLowerCase() === "v" && !typing && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    if (miniPlayerEnabled) {
      void toggleMiniPlayer(false, { abrirVitrineAoSair: true });
    } else {
      alternarAVitrine();
    }
  // =========================================================================
  // 2026-10-25 — O `A` ABRE O PAINEL «AJUSTAR» — e SO' dentro da vitrine
  // =========================================================================
  // ***O operador:*** *«aquela guia aberta ali em baixo deveria abrir somente se
  // apertassemos algum botao (ou atalho) — preferencia de poder apertar botao e
  // atalho tambem».*
  //
  // **O botao ja' fazia; faltava o atalho.** *O `A` e' a inicial de «Ajustar», e
  // fica ao lado do `V` no teclado — a mesma familia:*
  //
  //     V ... a vitrine
  //     A ... o painel de ajustes DA vitrine
  //
  // **E ele delega ao BOTAO** (`#vtr-visual-painel`, `.click()`) em vez de
  // mexer no `hidden` por conta propria. *Dois caminhos com regras diferentes e'
  // o defeito do `#2565`, que ja' custou um ciclo nesta sessao: o `aria-pressed`
  // escrito em dois sitios com criterios diferentes.*
  //
  // **A guarda `vitrineEstaAberta`:** *fora da vitrine o `A` nao faz nada — o
  // painel nao existe na tela, e um atalho que muda estado invisivel e' pior que
  // nenhum.*
  } else if (event.key.toLowerCase() === "a" && !typing && !event.ctrlKey && !event.altKey
             && vitrine?.estaAberta?.()) {
    event.preventDefault();
    byId("vtr-visual-painel")?.click();
  } else if (event.key === "F11") {
    event.preventDefault();
    void alternarTelaCheiaReal();
  } else if ((event.key.toLowerCase() === "m" || event.key.toLowerCase() === "l") && !typing && !event.ctrlKey && !event.altKey && currentTrack) {
    event.preventDefault();
    toggleFavorite(currentTrack);
  } else if (event.code === "Space" && !typing && currentTrack) {
    event.preventDefault();
    if (activePaused()) playActive(); else pauseActive();
  } else if (event.ctrlKey && event.key === "ArrowRight") {
    event.preventDefault();
    playAdjacent(1);
  } else if (event.ctrlKey && event.key === "ArrowLeft") {
    event.preventDefault();
    irParaFaixaAnteriorOuReiniciar();
  } else if (event.ctrlKey && event.key === "ArrowUp") {
    event.preventDefault();
    // `ajustar` ja limita a 0..1 e aplica nos dois destinos. Antes eram QUATRO
    // linhas escritas a mao, e a mesma sequencia se repetia no ArrowDown —
    // duas copias que podiam divergir numa manutencao.
    donoDoVolume.ajustar(0.05);
    savePlaybackSession();
  } else if (event.ctrlKey && event.key === "ArrowDown") {
    event.preventDefault();
    donoDoVolume.ajustar(-0.05);
    savePlaybackSession();
  }
  // =========================================================================
  // 2026-10-30 — OS CONTROLES DA JANELA POR ATALHO
  // =========================================================================
  // ***O operador:*** ***«se o app tiver minimizado com a aba Preferencias aberta
  // voce nao consegue maximizar; tem de fechar a aba Preferencias».***
  //
  // -------------------------------------------------------------------------
  // PORQUE UM ATALHO, e nao um clique
  // -------------------------------------------------------------------------
  // ***MEDIDO, sete vezes, com sete tecnicas diferentes:***
  //
  //     o `<dialog>` a cobrir .......... rect `y=50` (abaixo dos 34)         ❌
  //     o `::backdrop` ................. `inset: 34px` · `pointer-events:none` ❌
  //     o `::backdrop` (4 variantes) ... *incluindo `display: none`*         ❌
  //     o `inert` ...................... `false`                             ❌
  //     o markup ....................... 6/6 fieldset equilibrados           ❌
  //     o `show()` nao-modal ........... *estragou o dialogo*                ❌
  //     a barra em `popover` ........... `["html"]` outra vez                ❌
  //     `-webkit-app-region: no-drag` .. `["html"]` outra vez                ❌
  //
  // *E a medicao final prova que **a barra esta' la'**:*
  //
  //     SEM dialogo ... `display: flex` · `visibility: visible` · `rect 0,0,980,34`
  //     COM dialogo ... ***exactamente os mesmos valores***
  //     *— *so' o `elementsFromPoint` deixa de a ver (`div` -> `html`).*
  //
  // > ### ***«Nao ha elemento a cobrir: *o motor **exclui do hit-test** tudo o que
  // > ### esta' fora da top layer enquanto um `:modal` esta' aberto.*
  // > ### *Logo nenhum CSS resolve isto — *e um atalho de teclado nao passa pelo
  // > ### hit-test.»***
  //
  // *O operador escolheu este caminho depois de eu lhe mostrar as alternativas.*
  //
  //     Ctrl+Alt+M .......... maximizar / restaurar   (a tecla «M» de Maximizar)
  //     Ctrl+Alt+N .......... minimizar                («N» de miNimizar)
  //     Ctrl+Alt+W .......... fechar                   («W» de Windown, como o Windows)
  //
  // *E **nao** levam `preventDefault` de nada que o app use: *os atalhos actuais
  // sao `Ctrl+setas`, `Ctrl+1..9` e as letras soltas — *nenhum e' `Ctrl+Alt`.
});

// Handler dedicado em captura apenas para os atalhos globais de janela Ctrl+Alt+M/N/W.
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.altKey && !event.shiftKey) {
    const tecla = event.key.toLowerCase();
    if (tecla === "m" || tecla === "n" || tecla === "w") {
      event.preventDefault();
      if (tecla === "m") janelaMaximizar?.click();
      else if (tecla === "n") janelaMinimizar?.click();
      else janelaFechar?.click();
      return;
    }
  }
}, true);

playerDownload.addEventListener("click", () => { if (currentTrack) downloadTrack(currentTrack); });
// ===========================================================================
// O FILTRO DA BIBLIOTECA — ele CICLA pelos tres estados
// ===========================================================================
// **Antes:** *`offlineOnly = !offlineOnly` — *dois estados, e o botao se chamava
// "Baixadas".* ***Nao havia como ver so as curtidas.***
//
// **Agora ele cicla:** *todas -> curtidas -> baixadas -> todas.*
//
// **E o ROTULO muda com o estado** — *um botao que so diz "Baixadas" nao conta
// em que modo voce esta.* *O `aria-pressed` continua: ele e **verdadeiro** nos
// dois modos filtrados, e **falso** em "todas".*
offlineFilter.addEventListener("click", () => {
  const i = FILTROS_DA_BIBLIOTECA.indexOf(modoDaBiblioteca);
  modoDaBiblioteca = FILTROS_DA_BIBLIOTECA[(i + 1) % FILTROS_DA_BIBLIOTECA.length];
  // **O rotulo NAO e escrito aqui** — *o `renderLibrary` cuida dele, para o
  // estado e o que a tela mostra saírem sempre do mesmo lugar.*
  renderLibrary();
});

// ===========================================================================
// E A INICIALIZACAO DA LETRA — o rotulo que nascia VAZIO
// ===========================================================================
// **MEDIDO, com a sonda dos tres estados:**
//
//     O BOTAO: rotulo=""   title=null   pressed=false     <<< ** SEM ROTULO **
//     O STORAGE: roquetify:letra:v1 = null
//
// > ***O botao da letra nascia sem texto nenhum.*** *Eu escrevi o
// > `pintarOBotaoDaLetra` e **nao o chamei na inicializacao** — e o
// > `mostrarLetra` da vitrine tambem nunca rodava no boot.*
//
// ***E o mesmo defeito que eu corrigi hoje no `#offline-filter`, que nascia
// com o texto estatico do HTML — e eu repeti.***
//
// **Agora os dois saem do mesmo lugar que o estado**, e o `nunca` salvo vale
// desde a primeira tela.
pintarOBotaoDaLetra();
if (!letraQuerida()) {
  lyricsPanel.hidden = true;
  vitrine?.mostrarLetra?.(false);
}

// ===========================================================================
// O DISCO — o ciclo dos tres modos, e o `data-disco` no `body`
// ===========================================================================
// **O pedido foi feito DUAS vezes, e o desenho e o mesmo do filtro da
// biblioteca e da letra** — *porque esse desenho **ja funciona**:*
//
//     1. um botao que CICLA pelos modos
//     2. o ROTULO derivado do estado, escrito no mesmo lugar onde o estado e lido
//     3. o estado no `localStorage`
//     4. e o `data-*` no `body`, que e o que o CSS le
//
// > ***E o passo 4 e o que faltou na letra, na primeira vez.*** *A preferencia
// > estava guardada e o CSS nao a via.*
//
// ---------------------------------------------------------------------------
// E O `is-tocando` — o estado que o CSS precisa para o giro ser FINITO
// ---------------------------------------------------------------------------
// **O disco gira ENQUANTO a musica toca, e para quando ela pausa.**
//
// *E isso nao e enfeite: e o que tira a animacao da categoria "perpetua".*
// *O teste `motion-performance` proibe `animation` sem fim num app que fica
// aberto o dia inteiro — e ele esta certo:* **um disco de verdade tambem para
// quando a musica para.**
//
// > ***E eu tinha escrito essa promessa num comentario, ligada a um
// > `body.is-pausado` que NAO EXISTIA.*** *Agora o estado existe de verdade,
// > com o nome do que ele afirma.*
function marcarQueEstaTocando(tocando) {
  document.body.classList.toggle("is-tocando", tocando === true);
  playerDock?.setAttribute("data-tocando", String(tocando === true));
  embalarOGiro(tocando === true);
  atualizarSpotlightTocando();
  sincronizarAnimacaoDaBarraOndulada();
}

// ===========================================================================
// 2026-10-26 — `embalarOGiro`: *a repeticao do giro, e ela vem daqui*
// ===========================================================================
// ***O `animation: girar-o-disco 20s linear` da' **uma** volta — e para.***
//
//     `animationIterationCount` ... ** 1 **
//     `transform`, 3 s depois .... `matrix(1, 0, 0, 1, 0, 0)`   <<< parado
//
// > ### ***"`rotate(360deg)` e' `rotate(0deg)`.*** *Uma animacao que acaba
// > ### onde comecou nao se nota a acabar — *parece que nunca girou."***
//
// ---------------------------------------------------------------------------
// E O `infinite` ESTA' PROIBIDO, com razao
// ---------------------------------------------------------------------------
//     `motion-performance.test.js` .. `/animation\s*:[^;}]*\binfinite\b/` -> false
//     `sessao-longa.test.js` ....... no maximo 4 animacoes infinitas
//
// ***"Um app que fica aberto o dia inteiro nao pode ter giro sem fim."***
//
// ---------------------------------------------------------------------------
// A SAIDA — *um numero que cresce, e nao uma palavra que nunca acaba*
// ---------------------------------------------------------------------------
// **O CSS le `--disco-voltas`**, *e o valor por omissao e' `1`.*
//
//     `animation-iteration-count: var(--disco-voltas, 1)`
//
// ***Este relogio sobe-o enquanto ha musica, e para quando ela pausa.***
//
//     *cada volta dura `DURACAO_DO_GIRO_S`; a cada uma, soma-se mais uma*
//
// **O ganho, e nao e' so' cumprir o teste:**
//
//     com o `infinite`  ... *a animacao nunca tem fim marcado — *o browser nao
//                           tem um ponto onde a possa largar*
//     com o contador .... *em cada instante ha **uma volta a acabar**, e se a
//                           musica parar o numero congela e ela acaba mesmo*
//
// > ### ***"Uma animacao com fim marcado que se afasta nao e' uma animacao sem
// > ### fim: e' uma fila de animacoes finitas."***
//
// ***E o `is-tocando` continua a ser o unico ponto que liga e desliga** — *nao
// ha um segundo sitio com a mesma verdade.*
// ===========================================================================
const DURACAO_DO_GIRO_S = 20; // *o mesmo numero do `--disco-giro`, e por isso
                              // ele e' lido de la' quando o CSS estiver carregado*
let voltasDoDisco = 1;
let relogioDoGiro = null;

/**
 * ***QUANTAS VOLTAS A FILA TEM DE TER A' FRENTE — e o 4 e' o defeito medido.***
 *
 * *O relogio que estende a fila bate de `duracao / FOLGA` em `duracao / FOLGA`
 * segundos, e soma uma volta de cada vez.* **Logo o numero de voltas que faltam
 * nunca desce abaixo da folga** — *e a animacao nunca chega ao fim.*
 *
 *     folga = 1 ... o relogio bate no fim exato da volta
 *                  -> **reinicia sempre** (era o defeito)
 *     folga = 2 ... bate a meio, e o numero oscila entre 2 e 3
 *     folga = 4 ... bate a cada 5 s, e o numero oscila entre 4 e 5
 *
 * *Medido com `folga = 1`: `currentTime` preso em `0` e `transform` identidade.*
 * **Com folga, a animacao tem sempre voltas de sobra e nunca e' tocada no
 * instante critico.**
 *
 * > ### ***"Nao se estende uma fila quando ela acaba.***
 * > ### ***Estende-se enquanto ela ainda tem gente a' espera."***
 */
const FOLGA_DA_FILA_DE_VOLTAS = 4;

/** **Le a duracao do giro do CSS** — *para os dois numeros nao divergirem.* */
function duracaoDoGiroEmSegundos() {
  if (duracaoDoGiroCacheS > 0) return duracaoDoGiroCacheS;
  const doCss = getComputedStyle(document.documentElement)
    .getPropertyValue("--disco-giro").trim();
  const seg = Number.parseFloat(doCss);
  duracaoDoGiroCacheS = Number.isFinite(seg) && seg > 0 ? seg : DURACAO_DO_GIRO_S;
  return duracaoDoGiroCacheS;
}

/** **Estende a fila de voltas enquanto houver musica.** */
function embalarOGiro(tocando) {
  if (relogioDoGiro) {
    globalThis.clearInterval?.(relogioDoGiro);
    relogioDoGiro = null;
  }
  // ---------------------------------------------------------------------------
  // ***AO PARAR, O CONTADOR VOLTA AO PRINCIPIO — e esta linha e' a correcao.***
  // ---------------------------------------------------------------------------
  // *Sem ela o numero so' sabia subir. **Aos 20 s por volta, uma sessao de 8
  // horas dava 1440** — e o numero nunca descia.*
  //
  // > ### ***"Um contador sem tecto num app que fica aberto o dia inteiro nao
  // > ### e' um contador: e' uma fuga lenta."***
  //
  // *E havia um defeito pior que o tamanho do numero, e era **visivel**:*
  //
  //     pausa aos 7 s de uma volta ... o disco para **a 126°**
  //     volta a tocar ................ retoma — *mas de onde?*
  //
  // ***Do sitio onde parou, e nao do principio*** — *porque a animacao nao
  // recomecou: ela so' ficou sem voltas a seguir.*
  //
  // *Com o contador a voltar a `1`, a pausa **fecha a volta em curso** e a
  // musica seguinte comeca o disco do zero.* *E' o que um disco de verdade faz:
  // para, e quando volta a andar, volta a andar — *nao fica meio torto a
  // espera de retomar o angulo exacto.*
  if (!tocando) {
    voltasDoDisco = 1;
    // *Apagar a propriedade — e nao escrever `1`.* *Escrever `1` seria deixar
    // no `style` do `<html>` uma regra que nao faz nada, e ao lado dele ficaria
    // a ideia falsa de que alguem a pos.*
    document.documentElement.style.removeProperty("--disco-voltas");
    return;
  }
  // ***Somar uma volta de cada vez, e nao `Infinity`.***
  // *O `Infinity` seria o `infinite` escrito de outra maneira: o browser
  // ficaria com a animacao agarrada para sempre, e o teste — que existe para
  // proteger uma sessao de horas — estaria a ser contornado, e nao cumprido.*
  // ---------------------------------------------------------------------------
  // ***O PASSO NAO PODE SER A DURACAO DA VOLTA — e este era o defeito.***
  // ---------------------------------------------------------------------------
  // *A primeira versao punha o relogio a bater de `20 em 20 s`, e a volta a
  // durar `20 s`. **Os dois numeros eram o mesmo.*** *E o que acontece e' isto:*
  //
  //     t=19,9s ... a animacao esta' quase a fechar a volta
  //     t=20,0s ... o JS escreve `--disco-voltas` -> o browser ve'
  //                 `animation-iteration-count` MUDAR
  //                 -> **e mudar a propriedade REINICIA a animacao**
  //     t=20,0s ... a animacao volta a `currentTime = 0`, angulo `0deg`
  //
  // ***MEDIDO, com a musica a tocar (`t=683 s`):***
  //
  //     `animationName` .......... girar-o-disco
  //     `animationPlayState` ..... ** running **      <<< ela diz que corre
  //     `currentTime` ............ ** 0 **  (3 amostras em 2 s, todas a zero)
  //     `transform` .............. ** matrix(1, 0, 0, 1, 0, 0) **  = `0deg`
  //     `animationIterationCount`  ** 4, depois 5 **  <<< o JS a somar
  //
  // > ### ***"A animacao dizia `running` e estava sempre no principio.***
  // > ### ***Nao e' uma animacao parada: e' uma animacao PRESA — alguem***
  // > ### ***a reinicia sempre que ela vai dar a volta."***
  //
  // *E as duas provas juntas fecham-no:* **o contador a SUBIR (4 -> 5)** prova
  // que o relogio bate; **o `currentTime` a zero** prova que cada batida a
  // reinicia.* *Um so' dos dois nao bastava para saber qual das pecas estava
  // errada.*
  //
  // ---------------------------------------------------------------------------
  // A SAIDA: *a fila estende-se ANTES do fim, e nao no fim*
  // ---------------------------------------------------------------------------
  // *O CSS ja' descrevia a ideia certa — «uma fila de animacoes finitas».*
  // *O que faltava era **nao deixar a fila acabar para a estender**: quem chega
  // no ultimo instante encontra a porta fechada, e o que faz e' arromba-la
  // (reiniciar).*
  //
  //     a volta .............. 20 s
  //     o relogio ............. ** de 5 em 5 s **   <- uma folga de 4x
  //     soma-se 1 volta de cada vez -> `iter` esta' sempre ~4 a' frente
  //
  // *Assim a animacao **nunca chega ao fim**, e como nunca chega ao fim tambem
  // nunca e' reiniciada.* **A folga e' o que a mantem continua** — e nao um
  // `infinite` disfarcado: o numero continua a ser finito em cada instante, que
  // e' exactamente o que o `sessao-longa.test.js` exige.
  const duracao = Math.max(1, duracaoDoGiroEmSegundos());
  const passo = Math.max(250, (duracao * 1000) / FOLGA_DA_FILA_DE_VOLTAS);
  relogioDoGiro = globalThis.setInterval?.(() => {
    voltasDoDisco += 1;
    document.documentElement.style.setProperty("--disco-voltas", String(voltasDoDisco));
  }, passo);
  // **E o valor de arranque, ja' com folga.** *Escrever `voltasDoDisco` (=1)
  // deixaria a fila com UMA volta — e ao fim dela o defeito voltava.*
  voltasDoDisco = Math.max(voltasDoDisco, FOLGA_DA_FILA_DE_VOLTAS);
  document.documentElement.style.setProperty("--disco-voltas", String(voltasDoDisco));
}
marcarQueEstaTocando(false);
const discoToggle = byId("disco-toggle");
function pintarOBotaoDoDisco() {
  if (!discoToggle) return;
  discoToggle.title = `${ROTULO_DO_DISCO[modoDoDisco]} — clique para alternar`;
  discoToggle.setAttribute("aria-pressed", String(modoDoDisco !== "capa"));
  discoToggle.setAttribute("aria-label", `Como desenhar o disco — agora: ${ROTULO_DO_DISCO[modoDoDisco]}`);
}
function aplicarOModoDoDisco() {
  try {
    localStorage.setItem(CHAVE_DO_DISCO, modoDoDisco);
  } catch { /* ver `lerMiniPlayerSalvo` */ }
  // **O CSS le daqui.** *E o unico ponto que muda o desenho.*
  document.body.dataset.disco = modoDoDisco;
  pintarOBotaoDoDisco();
  aplicarORecorteDaCapa();
  if (typeof espelharOsControlesNaVitrine === "function") espelharOsControlesNaVitrine();
}

// ===========================================================================
// 2026-10-25 — O RECORTE ONDULADO DA CAPA, ADAPTATIVO AO DISCO
// ===========================================================================
// ***O operador, com tres imagens de referencia:*** *«esse arco inicial ia ter que
// calcular de acordo com o formato do disco para cortar a imagem e ai modificar
// porque tem que ser adaptivo se for disco ou capa quadrada».*
//
// **Nas tres imagens a capa tem uma BORDA ONDULADA.** *E o `ArtworkImage.qml:88`
// deles diz o que ela e':*
//
//     «the circle the squiggle line runs along, from the cover's centre, as
//      `rounded_image.frag` works it out; **a ring visualizer is cut along it**»
//
// ***E o `showsSquiggle` (`:61`) diz QUANDO:***
//
//     `showsSquiggle: circular && squiggly && !Settings.noShapes && min(w,h) …`
//
// > ### ***"O recorte so' existe num disco REDONDO — *e nao numa capa quadrada.*
// > ### Por isso e' que ele e' adaptativo: o `modoDoDisco` decide."***
//
// ===========================================================================
// 2026-10-26 — **AS TRES FORMULAS VIVEM NUM SITIO SO'**
// ===========================================================================
// ***Ate' hoje este comentario dizia que elas eram «as do `ArtworkImage.qml:77-82`
// sem traducao».*** *E mentia: o `caminhoDaCapa` calculava-as de novo — com as
// constantes **abandonadas** — logo a seguir a chamar o `medidasDoSquiggle`.*
//
// MEDIDO no app a correr, num disco de `475`:
//
//     espessura  capa ** 9.50 **  vs  anel ** 2.85 **   ->  3.33x
//     amplitude  capa ** 6.65 **  vs  anel ** 2.28 **   ->  2.92x
//     ondas      capa **   19 **  vs  anel **   92 **   ->  4.84x
//     raio (meio) capa **225.35** vs anel **233.04**    -> -7.69 px
//
// > ### ***"A capa nao era um squiggle: era um BLOB de 19 ondas grossas,
// > ### desenhado 7.7 px por dentro de um anel de 92 ondas finas."***
//
// **Corrigido:** *o `caminhoDaCapa` consome o `medidasDoSquiggle`, e a capa e o
// anel sao agora o MESMO sistema. Provado em `475`, `300` e `800` — os quatro
// numeros batem casa decimal a casa decimal.*
// ===========================================================================
function aplicarORecorteDaCapa() {
  const alvo = aroDaCapa || vitrineCapa;
  if (!alvo) return;
  // =========================================================================
  // 2026-10-25 — O EFETIVO, E NAO A VARIAVEL
  // =========================================================================
  // ***`modoDoDisco` e o `body.dataset.disco` podem discordar.*** *O
  // `aplicarOVisualizador` sobrepoe o `dataset` com o **efetivo***
  // (`discoEfetivo(...)`, `L8592`) — *e o CSS desenha o que o `dataset` diz.*
  //
  // MEDIDO: `document.body.dataset.disco = "redondo"` e
  // `getComputedStyle(capa).clipPath = "none"` — *porque esta funcao testava a
  // **variavel**, que era outra.*
  //
  // > ### ***"E' o mesmo defeito do `#2565`: o estado em dois sitios, e um deles
  // > ### a mentir quando o outro muda. Quem desenha e' o `dataset`."***
  // =========================================================================
  const efetivo = document.body.dataset.disco || modoDoDisco;
  // **No `capa` o `border-radius` do CSS e' que manda** — *e agora e' o unico
  // modo sem recorte, porque o `quadrado` saiu (ver `MODOS_DO_DISCO`).*
  if (efetivo !== "redondo") {
    alvo.style.clipPath = "";
    vitrineCapa.style.clipPath = "";
    return;
  }
  // =========================================================================
  // 2026-10-26 — O RECORTE SAI DA `<img>` E PASSA PARA O ARO
  // =========================================================================
  // ***E ele TEM de sair, porque a `<img>` agora GIRA.***
  //
  // *Um `clip-path` e' **geometrico**: ele roda com o elemento.* *Com o recorte
  // na arte, a arte a rodar rodava a onda — *e a onda da capa deixava de
  // coincidir com a do anel.*
  //
  // > ### ***"Era por isso que o disco nao girava: o `animation: none` estava a
  // > ### proteger o recorte, e nao a arte."***
  //
  // **E o alvo do `getBoundingClientRect` tem de ser o ARO, e nao a capa.**
  // *Uma `<img>` a rodar tem um `rect` que muda a cada quadro* — *e o
  // `ResizeObserver` desta funcao voltaria a disparar num ciclo.*
  //
  // ***O aro nunca roda***, *logo o `rect` dele e' estavel, e o `path()` e'
  // calculado uma vez por tamanho — *como tem de ser.*
  // =========================================================================
  const r = alvo.getBoundingClientRect();
  const ladoDoAro = Math.round(Math.max(r.width, r.height));
  // *Antes de a vitrine estar medida, `0` — e nao um `path` de `0x0`.*
  if (ladoDoAro < 40) return;
  // =========================================================================
  // 2026-10-26 — E O RECORTE PASSA A SER CALCULADO NO DIAMETRO DO **ANEL**
  // =========================================================================
  // ***O `caminhoDaCapa` afirma, num comentario que ja' la' estava:***
  //
  //     *"Agora ha' UMA fonte: `medidasDoSquiggle`.* *A capa consome-a, e nao
  //     a repete.* **Logo `recorte(capa) === anel` por construcao**"*
  //
  // ***E a MEDICAO dizia que nao era verdade.***
  //
  //     o disco (o canvas) ..... 474,7      -> o anel desenha-se com este
  //     a capa ................. 388,8      -> o recorte calculava-se com ESTE
  //
  // *E o `medidasDoSquiggle` normaliza tudo por `menor`, logo os dois numeros
  // davam medidas diferentes — e as duas ondas ficavam em raios diferentes:*
  //
  //     espessura   2,33 (capa)  vs  2,85 (anel)
  //     amplitude   1,87         vs  2,28
  //     meio      191,3          vs  233,0
  //
  // > ### ***"A capa e o anel nao estavam a discordar por um erro de formula:
  // > ### estavam a discordar porque um media 389 e o outro 475. *Duas
  // > ### medidas diferentes do mesmo disco nunca dao a mesma onda."***
  //
  // **O `medidasDoSquiggle` recebe `menor`, e nos dois casos `menor` e' o lado
  // do disco — *nao o da capa.***
  //
  // ***Uma fonte para o numero, e nao duas.*** *O lado vem do `.vitrine-disco`
  // (o pai comum, que e' quem o canvas mede), e a capa fica com o recorte que
  // lhe corresponde — *o `81.9%` faz o resto, e a onda encaixa.*
  //
  // =========================================================================
  // 2026-10-26 (a correcao desta vez) — ***E A ULTIMA FRASE ESTAVA ERRADA.***
  // =========================================================================
  // ***O `#192`, terceira vez no mesmo sitio.*** *O raciocinio acima termina em:*
  //
  //     «o `81.9%` faz o resto, e a onda encaixa»
  //
  // ***E ele NAO faz o resto — e a MEDICAO prova-o:***
  //
  //     o `.vitrine-capa-aro` ...... 389 px   <- quem RECEBE o recorte
  //     o `.vitrine-disco` ......... 475 px   <- quem DEFINE as coordenadas
  //     o `clip-path` aplicado ..... path("M 470.54 237.5 ...")
  //     o maior numero do `path` ... ** 472,79 **
  //     o `scale()` no `path` ...... ** nao existe **
  //
  // ---------------------------------------------------------------------------
  // A EXPERIENCIA DECISIVA — *e ela e' de duas linhas*
  // ---------------------------------------------------------------------------
  // *Um `<div>` de `200x200` com `clip-path: path("M 300 300 L 400 300 L 400
  // 400 Z")` — **coordenadas todas fora do elemento:***
  //
  //     `getComputedStyle(d).clipPath` ... `path("M 300 300 L 400 300 L 400 400 Z")`  OK
  //     o que se VE' no ecra ............. ** NADA. O elemento desaparece. **
  //
  // > ### ***"O `clip-path: path()` usa coordenadas ABSOLUTAS em px.***
  // > ### ***Nao normaliza, nao encolhe, nao escala. Um caminho maior que***
  // > ### ***o elemento nao e' um caminho encaixado — e' um elemento cortado***
  // > ### ***inteiro."***
  //
  // **E a intuicao do autor era razoavel** — *com `border-radius: 50%` o
  // elemento encolhe, e o desenho acompanha.* **Mas `border-radius` e
  // `clip-path` sao familias diferentes:** *o primeiro descreve a CAIXA (e a
  // caixa e' do elemento), o segundo descreve PONTOS (e os pontos sao do
  // sistema de coordenadas local, sem escala nenhuma).*
  //
  // ---------------------------------------------------------------------------
  // A CORRECCAO
  // ---------------------------------------------------------------------------
  // *O `caminhoDaCapa` recebe o lado do elemento que VAI RECEBER o `path`
  // — o aro.*
  //
  // ***E a preocupacao que isto levanta — «entao a onda do aro deixa de ser a
  // do anel» — e' falsa, e o proprio `medidasDoSquiggle` explica por que:***
  // *ele normaliza tudo por `menor`, logo a onda e' **proporcional** ao lado.*
  // *Um aro de `389` desenha a MESMA onda de um de `475`, so' que `81.9%`
  // maior — **e e' isso que faz as duas encaixarem**, porque o anel do canvas
  // ja' e' desenhado nessa proporcao.*
  //
  // ***O que NAO encaixava era o recorte em px absolutos do disco dentro de um
  // aro mais pequeno*** — *e era isso que o operador via como serrilhado.*
  // =========================================================================
  const ladoDoDisco = Math.round(
    Math.max(discoDoAro?.clientWidth ?? 0, discoDoAro?.clientHeight ?? 0),
  ) || ladoDoAro;
  if (ladoDoDisco < 40) return;
  // ***E o lado que MANDA e' o do aro*** — *que e' quem recebe o `path()`.*
  // *O `ladoDoDisco` fica so' como rede: se o aro ainda nao mediu, ele serve.*
  const ladoDoRecorte = ladoDoAro >= 40 ? ladoDoAro : ladoDoDisco;
  // =========================================================================
  // 2026-10-26 — E O `scale()` NAO EXISTE NO `clip-path`. MEDIDO.
  // =========================================================================
  // ***A primeira versao desta cura escrevia:***
  //
  //     alvo.style.clipPath = `path("${path}") scale(${escala})`
  //
  // ***E ela NAO FUNCIONAVA — e nao dava erro nenhum.***
  //
  // *O sintoma foi este, e a sonda apanhou-o por ter um marcador no fim da
  // funcao:*
  //
  //     o marcador dizia:   alvo: "vitrine-capa-aro"   escala: 0.8189
  //                         escreveu: ** 0 **        <<< o `clipPath` NAO ficou
  //
  // ***A funcao chegava ao fim, atribuia o valor, e o valor nao ficava.***
  //
  // **MEDIDO, linha a linha, no elemento real:**
  //
  //     `path("M470.54 237.50L…")` .................. ** 10797 caracteres **  OK
  //     `path("…") scale(0.81895)` .................. ** 0 **   <<< descartado
  //     `scale(0.81895) path("…")` .................. ** 0 **   <<< descartado
  //     `path("…")scale(0.82)` ...................... ** 0 **   <<< descartado
  //
  // > ### ***"O `clip-path` nao tem `scale()`.*** *O `scale` e' da familia do
  // > ### `transform` — e eu escrevi-o numa propriedade onde ele nao existe.*
  // > ### ***Nao deu erro: foi descartado em silencio.***"
  //
  // ***E e' a pior especie de defeito:*** *o CSS invalido nao lanca excecao —
  // *o browser le a declaracao, nao a entende, e segue.* **Nenhum `catch` a
  // apanha, nenhum log a mostra.** *A unica razao por que esta sonda a viu foi
  // o marcador `escreveu` — *que existe so' para isto.*
  //
  // ---------------------------------------------------------------------------
  // A CORRECCAO: *nao se encolhe o desenho DEPOIS. Desenha-se no tamanho certo.*
  // ---------------------------------------------------------------------------
  // **O `caminhoDaCapa` recebe o lado, logo passa-se-lhe o lado do ARO** — *e
  // ele da' um `path()` que ja' cabe.*
  //
  // ***Mas entao a onda deixa de ser a do anel, que era o defeito que eu vim
  // corrigir.*** *Um disco de `475` com um recorte calculado em `389` da'
  // espessura `2.33` contra a do anel `2.85` — *e as duas ondas afastam-se.*
  //
  // **A saida e' o `path()` ser gerado no tamanho do DISCO** (a fonte unica, os
  // numeros do anel) **e o ELEMENTO que o recebe ser escalado** — *nao o
  // `clip-path`, mas a caixa.*
  //
  // ***E e' isso que o CSS ja' faz:*** *o `.vitrine-capa-aro` mede `81.9%` do
  // disco, e um `path()` de `475` px **e' cortado ao tamanho da caixa que o
  // recebe** — *o CSS resolve a escala por nos, porque o recorte e' aplicado no
  // sistema de coordenadas **local** do elemento.*
  //
  // *Logo a chamada e' com o lado do disco, e SEM `scale()` — e o encaixe vem
  // de o aro medir o que mede.*
  // =========================================================================
  // =========================================================================
  // 2026-10-26 — ***E O QUARTO ARGUMENTO E' O QUE FECHA O DEFEITO DA SERRA***
  // =========================================================================
  // ***O `ladoDoRecorte` faz o `path` CABER. O `ladoDoDisco` faz a onda ser a
  // do ANEL.*** *E sem os dois, um defeito troca-se pelo outro:*
  //
  //     so' `ladoDoRecorte` ... o `path` cabe, mas desenha OUTRA onda
  //                             (meio 190,61 · 75 ondas) — *a serra que se ve'*
  //     so' `ladoDoDisco` ..... a onda e' a do anel, mas o `path` (472,79)
  //                             NAO cabe num aro de 388,78 — *a arte desaparece*
  //
  // **Com os dois:** *as medidas vem do disco (a onda do anel), e sao
  // multiplicadas por `ladoDoRecorte/ladoDoDisco` — logo cabem na caixa.*
  //
  // > ### ***"A onda e' proporcional ao lado por construcao. Escalar os px pela***
  // > ### ***razao dos dois lados da' a MESMA onda numa caixa mais pequena."***
  // =========================================================================
  // =========================================================================
  // 2026-10-26 — ***A SERRA: O LADO DE REFERENCIA ERA O DO DISCO, E NAO O DO ARO***
  // =========================================================================
  // ***A queixa do operador, desde o inicio — «ela vira uma serra e nao um
  // disco».*** *E ela era esta linha.*
  //
  // *O `ondas` do `medidasDoSquiggle` NAO e' uma propriedade da onda:* **e' uma
  // propriedade do RAIO onde ela e' desenhada.** *E' o que o `SquiggleRing.qml`
  // deles diz, com todas as letras:*
  //
  //     property real wavelength: 16   /// one wave's length along the ring
  //     waves = Math.max(5, Math.round(2 * Math.PI * radius / wavelength))
  //
  // ***`wavelength` e' FIXO; o que muda com o raio e' a CONTAGEM.*** *Logo medir
  // as ondas num lado de `529` para as desenhar num de `433` da' dentes mais
  // curtos do que a propria lei pede.*
  //
  // ---------------------------------------------------------------------------
  // O QUE ESTA' MEDIDO
  // ---------------------------------------------------------------------------
  //
  //     a caixa que recebe (o aro) ..... ** 433,390625 **
  //     a fonte da onda (o disco) ...... ** 529,1875  **
  //
  //     `medidasDoSquiggle(aro)` ....... meio 212,56 -> ondas ** 83 **
  //     `medidasDoSquiggle(disco)` ..... meio 259,72 -> ondas ** 102 **
  //
  //     o `Swiftify`, na MESMA caixa de 433,39 ... `waves` ** 84 **
  //
  // > ### ***"`83` contra `84`. A conta do ARO e' a certa — e era o DISCO que***
  // > ### ***estava a ser usado. O `102` nao e' uma onda mais rica: e' a mesma***
  // > ### ***onda medida na escala errada."***
  //
  // *E o comprimento do dente, nos dois casos:*
  //
  //     com `102` ondas no aro ..... `26,20 px` por dente
  //     com  `83` ondas no aro ..... `32,18 px` por dente
  //     -> os dentes estavam **`0,814x` mais curtos** do que a lei pede
  //
  // ***Dentes `23%` mais apertados do que a geometria: e' isso que o olho le'
  // como serra.*** *Nao era a amplitude (`2,08 px`), nao era a fase, nao era a
  // escala, e nao era a amostragem — todas as minhas hipoteses anteriores.*
  //
  // ---------------------------------------------------------------------------
  // PORQUE E' QUE O QUARTO ARGUMENTO ESTAVA AQUI
  // ---------------------------------------------------------------------------
  // *O comentario grande acima (`:8967`) argumenta que as medidas devem vir do
  // disco **e** que o `path` deve caber — e conclui que o CSS resolve a escala
  // por nos, «porque o recorte e' aplicado no sistema de coordenadas local do
  // elemento».*
  //
  // ***MEDIDO no browser, as tres variantes, com o disco em `redondo`:***
  //
  //     `caminhoDaCapa(ARO, ARO, 0, DISCO)` .. comeca em `429,40` .. 102 ondas
  //     `caminhoDaCapa(DISCO, DISCO)` ........ comeca em `524,31` .. 102 ondas
  //     `caminhoDaCapa(ARO, ARO)` ............ comeca em `429,26` ..  83 ondas
  //
  // > ### ***"Os `524,31` da segunda variante estao DENTRO de uma caixa de***
  // > ### ***`433,39`. O CSS nao encolhe o `clip-path` — ele aplica-o em px***
  // > ### ***absolutos. A premissa do comentario era falsa, e a variante que***
  // > ### ***ele defende punha a arte toda fora da caixa."***
  //
  // **Logo o `ladoDeReferencia` sai.** *As medidas veem do lado que RECEBE, e o
  // `path` cabe por construcao — sem escala, que era o outro defeito ja'
  // documentado aqui acima.*
  // =========================================================================
  const { path } = caminhoDaCapa(ladoDoRecorte, ladoDoRecorte, 0);
  // **`path()` de CSS** *— o mesmo desenho, no recorte.*
  // ***E so' `path()`.*** *Nada depois dele: ver acima.*
  // =========================================================================
  // 2026-10-27 — ***O (B) DO PEDIDO: O FIO VERDE SAI QUANDO O ANEL ESTA' LIGADO***
  // =========================================================================
  // *MEDIDO (`sondas/o-fio-do-css.mjs`), no app:*
  //
  //     `.vitrine-capa-aro`
  //       `clip-path` ... `path("M 262.65 133 L 262.86 133.74 …")`
  //                        ** `16.254` caracteres **
  //       `border` ...... `0px none`
  //       `box-shadow` .. `none`
  //
  // ***O fio verde nao e' `border` nem `box-shadow`: e' o `clip-path`.***
  //
  // ---------------------------------------------------------------------
  // E EU TINHA DITO AS DUAS COISAS
  // ---------------------------------------------------------------------
  // *«e' o `squiggle`, e tem de sair»* — *e depois* — *«o `squiggle` nao
  // desenha em `barras`».*
  //
  // ***As duas eram verdade, sobre sitios diferentes:***
  //
  //     o `querOSquiggle` (`visualizador-desenho.mjs:1973`) governa o CANVAS
  //     este `clip-path` governa o CSS — *e nao tinha governo nenhum*
  //
  // > ### ***"Um `if` no canvas nao desliga um `clip-path` no CSS."***
  //
  // ---------------------------------------------------------------------
  // A CURA
  // ---------------------------------------------------------------------
  // *Quando o anel esta' ligado, **o anel E' a borda** — *a capa nao precisa de
  // ondular:*
  //
  //     `circular` + `barras` ligado .. `clip-path: circle(50%)`   (*`0` chars*)
  //     qualquer outro caso ........... o `path()` de sempre
  //
  // *E o `circle(50%)` e' melhor que o `border-radius: 50%` so':* *o
  // `clip-path` recorta a ARTE, e o `border-radius` so' arredonda a caixa.*
  // =====================================================================
  // ***A CAPA FICA LISA EM DOIS CASOS:***
  //
  //   1. o anel esta' ligado (`circular` + `barras`) — *o anel E' a borda*
  //   2. o `corte` escolhido e' `liso` — *o utilizador quer um disco perfeito*
  //
  // *O caso (2) e' a opcao nova dos ajustes: **a mesma escolha governa o
  // recorte da capa e o `r0` das barras**, porque as duas coisas saem da
  // mesma onda.*
  const wantLiso = visualizadorEstado?.corte === 'liso';
  const oAnelEDABorda = (efetivo === "redondo")
    && (wantLiso || (
      visualizadorEstado?.ligado === true
      && visualizadorEstado?.estilo === 'circular'
      && visualizadorEstado?.forma === 'barras'
    ));

  // ***Dois ramos explicitos, e o do `path` FICA IGUAL ao que era.***
  // *O `o-recorte-cabe-no-aro.test.js` vigia a escrita do `path` — *e vigia
  // bem: «um `path` sem o tamanho dele e um `path` que ninguem consegue saber
  // se ficou velho».* *Trocar a escrita por um ternario partiu o vigia, e o
  // vigia tinha razao.*
  if (oAnelEDABorda) {
    // *O anel E' a borda: a capa fica um circulo LISO, sem onda.*
    // ***`0` caracteres em vez de `16.254`, e o browser resolve-o sem geometria.***
    alvo.style.clipPath = 'circle(50%)';
  } else {
    ladoQueOPathTem = ladoDoRecorte;
    alvo.style.clipPath = `path("${path}")`;
  }
  // ===========================================================================
  // 2026-10-26 — ***O TAMANHO VAI ESCRITO AO LADO DO `path`, E E' ISSO QUE***
  // ***FECHA A PORTA DO ARRANQUE A FRIO***
  // ===========================================================================
  // *A regra antiga — so' esta funcao escreve o recorte — estava certa e nao
  // chegava. **O recorte continuava congelado**, e a medicao do arranque a frio
  // diz por que':*
  //
  //     o aro mede ................ 458,63 px
  //     o `path` aplicado ......... ** o de 388,78 **   (3600 pontos = 75 x 48)
  //     os dentes ................. ** 42 **  — contra as 88 ondas do anel
  //     cabe no aro ............... ** false **
  //
  // ***E o vigia de tamanho — que existia exactamente para isto — nao disparou.***
  //
  // ---------------------------------------------------------------------------
  // PORQUE E' QUE O VIGIA NAO DISPAROU
  // ---------------------------------------------------------------------------
  // *O vigia compara `Math.round(clientWidth)` com o ultimo numero que ELE
  // viu. E na primeira vez que ele olha, o aro **ja'** mede `459` — enquanto o
  // `path` que la' esta' foi escrito para `388,78`.*
  //
  // > ### ***"O vigia guardava o que ele tinha visto, e nao o que o `path`***
  // > ### ***foi escrito para. Sao dois numeros diferentes — e o segundo e'***
  // > ### ***o unico que interessa a quem quer saber se o `path` ficou velho."***
  //
  // ---------------------------------------------------------------------------
  // A CURA: O `path` PASSA A LEVAR O TAMANHO DELE
  // ---------------------------------------------------------------------------
  // *Uma linha aqui — **na porta unica** — e o vigia passa a comparar contra o
  // tamanho que o `path` REALMENTE tem. Nao ha' segundo sitio a saber disto, e
  // por isso nao ha' segundo sitio a esquecer-se (o `#301`).*
  //
  // ***E esta linha tambem serve a MUDANCA DE GATILHO:*** *se um dia o `path`
  // for escrito por outro caminho, o numero vai com ele — e o vigia continua a
  // saber se esta' velho.*
  // =========================================================================
  ladoQueOPathTem = ladoDoRecorte;
  invalidarMedidasDoDisco();
}
discoToggle?.addEventListener("click", () => {
  const i = MODOS_DO_DISCO.indexOf(modoDoDisco);
  modoDoDisco = MODOS_DO_DISCO[(i + 1) % MODOS_DO_DISCO.length];
  aplicarOModoDoDisco();
});
// **E no boot**, para o modo salvo valer desde a primeira tela — *foi o passo
// que faltou na letra.*
aplicarOModoDoDisco();
// **E o observador do ARO** — *o `clip-path` e' geometrico, e o aro muda de
// tamanho por motivos que nao passam pelo `resize` da janela.*
//
// ***Ele vigia o ARO, e nao a capa*** *(2026-10-26): a `<img>` deixou de ser o
// alvo do recorte quando passou a girar — *e um elemento a rodar tem um `rect`
// que muda a cada quadro, o que faria um observador dele disparar sem parar.*
if (aroDaCapa && !observadorDaCapa && typeof globalThis.ResizeObserver === "function") {
  observadorDaCapa = new globalThis.ResizeObserver(aplicarORecorteDaCapa);
  observadorDaCapa.observe(aroDaCapa);
}
// ===========================================================================
// 2026-10-26 — E O GATILHO QUE **NAO** PASSA PELO `ResizeObserver`
// ===========================================================================
// ***MEDIDO na app a correr, e nao deduzido:***
//
//     janela 1920 ..... a caixa do canvas mede ** 475 ** px
//     janela 1180 ..... a caixa do canvas mede ** 414 ** px   <- mudou mesmo
//     janela  900 ..... a caixa do canvas mede ** 322 ** px   <- mudou mesmo
//     limpo   1920 .... a caixa do canvas mede ** 475 ** px   <- voltou
//
//     disparos do `ResizeObserver` ..... ** 0 ** em todos os quatro.
//
// ***E nao e' um observador avariado — sao DOIS.*** *Um no canvas, e uma
// testemunha independente no `<html>`: **nem a testemunha disparou.***
//
// *A hipotese do compositor — *«a `WebContentsView` nao gera frames»* — **foi
// testada e caiu**:* *com o `Emulation.setDeviceMetricsOverride` a forcar
// metricas diferentes, o observador continuou a zero.*
//
// ---------------------------------------------------------------------------
// O QUE ISTO CUSTAVA, no ecra do operador
// ---------------------------------------------------------------------------
// ***O `clip-path` da capa e' geometrico e so' tinha este gatilho*** — *logo
// ficou congelado no primeiro tamanho medido:*
//
//     o aro mede ..... 389 px  ->  o `path` desenha ate' ** 472,79 **
//     o aro mede ..... 264 px  ->  o `path` desenha ate' ** 472,79 **  (igual)
//
// > ### ***"O recorte esta' desenhado para um circulo de 475 px e aplicado a
// > ### um elemento de 264. A onda deixa de ser uma onda."***
//
// ***E o buffer do canvas ficava no tamanho de fabrica — `300x150` — com a
// caixa a medir `475x475`.*** *A onda era desenhada a `300 px` e esticada a
// `475`: **e' isto que o operador chama "pixelado".***
//
// ---------------------------------------------------------------------------
// A REGRA
// ---------------------------------------------------------------------------
// > ### ***"Nesta app o `ResizeObserver` esta' inerte. Logo, para reagir a uma
// > ### mudanca de tamanho, e' preciso um gatilho que NAO dependa dele."***
//
// *O `resize` da janela e' entregue pelo **evento**, e nao pelos frames do
// compositor — *e ele funciona, esta' medido: e' o que faz o `.mini` mudar de
// faixa.*
//
// **E o gatilho tem de CHEGAR aos consumidores** — *o `#192`: uma correcao que
// nao chega ao ponto de chamada nao e' correcao.*
//
// *Nao e' um gatilho perfeito: ele perde o que muda a capa por dentro de um
// estilo (o painel a abrir, a letra a ligar).* ***Mas e' um gatilho a mais, e
// um deles funcionava e o outro nao. Uso os dois.***
// ===========================================================================
function refazerOQueDependeDoTamanho() {
  invalidarMedidasDoDisco();
  invalidarDimensoesWaveform();
  // ***O `#301`/`#2565`:*** *uma so' porta para os dois consumidores — assim
  // nao ha' dois sitios a saber da mesma regra, e um deles a esquecer-se.
  try {
    aplicarORecorteDaCapa();
  } catch (e) {
    // *O `#107`:* *um `null` nao faz barulho — *e o recorte nao pode derrubar
    // o `resize` da janela, que tambem serve o `.mini`.*
    motivoDoRecorte = String(e);
  }
  try {
    aplicarAsMedidasDoDisco(medidasDoDisco());
  } catch (e) {
    motivoDoRecorte = String(e);
  }
}
window.addEventListener("resize", refazerOQueDependeDoTamanho);
// ===========================================================================
// 2026-10-26 — ***E O TERCEIRO GATILHO, PORQUE OS DOIS PRIMEIROS NAO CHEGAM***
// ===========================================================================
// ***MEDIDO no app a correr, e este era o defeito que sobrava:***
//
//     o aro mede ....... 458,63 px
//     o `clip-path` .... escrito para um aro de ** 388,78 **  (congelado)
//     os pontos do path  ** 720 **  — a constante ANTIGA
//
// *Ou seja: o recorte estava calculado para uma caixa e aplicado a outra. **E
// a onda, entre as duas medidas, deixa de ser uma onda.*** *E' o mesmo defeito
// que a nota acima ja' nomeia — «o `clip-path` ficou congelado no primeiro
// tamanho medido» — e ele **continuava vivo**, porque nenhum dos dois gatilhos
// dispara quando a vitrine passa de escondida a visivel.*
//
// ---------------------------------------------------------------------------
// PORQUE E' QUE O `resize` DA JANELA NAO BASTA
// ---------------------------------------------------------------------------
// *Abrir o painel do visualizador, trocar de faixa, ou a vitrine aparecer —*
// ***nada disso muda o tamanho da JANELA.*** *Muda o tamanho do ARO, e o evento
// `resize` nao sabe disso.*
//
// *E o `ResizeObserver` — que era o instrumento certo — **depende dos frames do
// compositor** para entregar. Numa janela que ainda esta' a montar, o primeiro
// quadro chega depois de a vitrine ja' ter tamanho — e o observador entrega a
// medida **uma vez**, com o valor errado, e nunca mais.*
//
// ---------------------------------------------------------------------------
// A CURA: UM VIGIA QUE NAO DEPENDE DE FRAMES
// ---------------------------------------------------------------------------
// > ### ***"Se o instrumento certo depende de um recurso que nao chega,***
// > ### ***o certo e' um instrumento que nao dependa dele."***
//
// *Um relogio lento (4x por segundo) que **le o tamanho e so' recalcula quando
// ele MUDA**.* *O custo e' uma leitura de `getBoundingClientRect` — que nao
// forca layout se nada mudou — e o trabalho pesado (`caminhoDaCapa`) so' corre
// quando o numero muda mesmo.*
//
// **E o tecto e' explicito:** *uma vez por tamanho. Nao ha' aqui animacao
// nenhuma — e' um vigia, e um vigia que trabalha e' um vigia avariado.*
// ===========================================================================
// ---------------------------------------------------------------------------
// 2026-10-26 — ***E O VIGIA COMPARA CONTRA O `path`, NAO CONTRA SI PROPRIO***
// ---------------------------------------------------------------------------
// *A primeira versao comparava `Math.round(clientWidth)` com o ultimo numero
// que **o proprio vigia** tinha visto. E falhava sempre no arranque a frio, por
// aritmetica simples:*
//
//     no 1.o tique, o aro JA' mede ......... 459
//     o `path` que la' esta' e' de ......... 388,78
//     o vigia guarda ....................... 459
//     no 2.o tique, 459 === 459 ............ ** return. Nunca mais. **
//
// > ### ***"O vigia media a coisa certa e comparava-a com a coisa errada.***
// > ### ***Ele guardava o que tinha VISTO, quando o que interessa e' aquilo***
// > ### ***para que o `path` foi ESCRITO."***
//
// **Agora o numero vem de `ladoQueOPathTem`** — escrito pela unica funcao que
// escreve o `path` (`aplicarORecorteDaCapa`), ao lado do proprio `path`. *Um
// dado, um dono: e' o `#301` a fechar o mesmo buraco que ele ja' tinha nomeado.*
//
// ***E o piso dos `40` continua a ser o que era:*** *a rede contra um aro ainda
// por medir. Um `path` de um aro de `0` apagava a arte — e um vigia que dispara
// sobre um aro colapsado e' pior do que um vigia calado.*
// ===========================================================================
relogioDoTamanho = globalThis.setInterval?.(() => {
  if (!vitrineEstaAbertaAgora()) return;
  const quadrado = aroDaCapa;
  if (!quadrado) return;
  const medida = Math.round(Math.max(quadrado.clientWidth, quadrado.clientHeight));
  // *`0` e' «ainda nao mediu» — e nao um tamanho.* *Escrever o `path` de um
  // aro de `0` daria um recorte invisivel, e o operador veria a arte sumir.*
  if (medida < 40 || medida === Math.round(ladoQueOPathTem)) return;
  refazerOQueDependeDoTamanho();
}, 250);

// ===========================================================================
// O VISUALIZADOR — o anel em volta do disco, e as barras
// ===========================================================================
// **O pedido do operador, duas vezes:** *"os sonsinhoz em volta do disco"* e
// *"tem os equalizadores em volta do disco na vitrine foto referencia".*
//
// ***E NAO e o painel de sliders:*** *e um VISUALIZADOR DE AUDIO, e a tela de
// configuracao da referencia nomeia tudo:*
//
//     "Show audio visualizers" [LIGA/DESLIGA]
//     Style:  Normal | **Circular**
//     Shape:  **Bars** | Wave
//     Sensitivity 120%
//
// ---------------------------------------------------------------------------
// E ELE **NAO MONTA GRAFO DE AUDIO** — e a razao esta no `crossfade-audio.mjs`
// ---------------------------------------------------------------------------
// MEDIDO, e o comentario e deles:
//
//     "`createMediaElementSource(audio)` **so pode ser chamado UMA VEZ** por
//     fonte. **o som sai pela AudioContext** -- se o grafo nao chegar ao
//     destino, nao ha som."
//
// ***Entao o visualizador e um CONSUMIDOR, e nunca um dono:*** *ele **usa** o
// grafo se o crossfade ou o EQ ja o tiverem montado, e **fica oculto** se nao.*
//
// > ***A escolha segura:*** *quem nao quer o visualizador nao tem o caminho do
// > seu audio alterado por causa dele.*
//
// **E o `AnalyserNode` e pass-through:** *`entrada -> analisador -> saida`, sem
// alterar o som.* *Ao contrario de um `GainNode`, ele nao muda nada do que passa.*
// ===========================================================================
const visualizadorCanvas = byId("vitrine-visualizador");
const vtrVisualLigar = byId("vtr-visual-ligar");
// ===========================================================================
// 2026-10-28 — CINCO CAPTURAS MORTAS, e o `ponytail` apanhou-as
// ===========================================================================
// *Aqui estavam:*
//
//     const vtrVisualEstilo ........ byId("vtr-visual-estilo")
//     const vtrVisualForma ......... byId("vtr-visual-forma")
//     const vtrVisualModo .......... byId("vtr-visual-modo")
//     const vtrVisualSensibilidade . byId("vtr-visual-sensibilidade")
//
// ***Os quatro ids foram removidos do `index.html`*** *(documentado em
// `index.html:929-943`) *— *e o codigo que os procurava ficou.*
//
// *MEDIDO em todo o projecto:*
//     o `index.html` ................. 0 ocorrencias de cada um
//     qualquer `.js`/`.mjs`/`.mjs` ... 0 a cria-los por `innerHTML`/template
//     o `server.mjs` ................. 0
//     e ha' **um so'** `index.html` (o outro `.html` e' uma sonda de WebCrypto)
//
// ***O `ponytail`, degrau 1: «isto precisa de existir?» — *nao.*** *As variaveis
// eram `null` para sempre, e os guards (`if (vtrVisualEstilo)`, `?.`, o laco do
// `disabled`) existiam so' para **esconder** isso: *nunca corriam e ninguem dava
// por nada.*
//
// ***O que FICA, e nao foi cortado:*** *as constantes `ROTULO_CURTO_DO_*` e as
// funcoes `ROTULO_DO_*` — *o `os-rotulos-do-estilo.test.js` depende delas, e a
// regra que esse teste guarda (rotulos curtos, para caber nos `30px`) continua
// valida mesmo sem o botao.*
// ===========================================================================
// ***E o `#1231`:*** *o botao do MODO era o da foto 10 — *o mesmo destino.*
// ===========================================================================
// O `#1450` — *e o botao «Ajustar», que ABRE o painel do equalizador*
// ===========================================================================
// ***MEDIDO na ronda 107:*** *pus este nome na lista dos `disabled` (`L7529`)
// *e **não o declarei** — *e o `node --check` **passou** *— *porque uma
// variável que não existe é erro de **execução**, *e não de **sintaxe** (`#988`).
//
// > ### ***"E é a **segunda** promessa do método a valer: *depois de cada
// > ### `edit`, a sonda da página — *e é ela que apanha isto."***
// ===========================================================================
const vtrVisualPainel = byId("vtr-visual-painel");
let visualizadorCtx = visualizadorCanvas?.getContext?.("2d") ?? null;
/**
 * **O `ResizeObserver` do disco** — *um so', para a vida do documento.*
 *
 * **2026-10-25:** *sem ele, o buffer do canvas ficava no tamanho que o `rect`
 * tinha no arranque. **Redimensionar a janela — ou passar de desktop para
 * `360px` — deixava o anel desenhado num tamanho que ja' nao era o do disco.**
 */
let observadorDoDisco = null;
// ===========================================================================
// 2026-10-26 — E O TAMANHO DO DISCO PASSA A TER **UMA** FONTE
// ===========================================================================
// ***MEDIDO no app a correr, com `sondas/medir-o-canvas-que-muda-de-tamanho.py`,
// que leu os TRES numeros 12 vezes durante 4 s em cada estilo:***
//
//     circular+barras ... bitmap ** 475x475 **   css 474.72   pai `.vitrine-disco` 474.72
//     normal+barras ..... bitmap ** 475x475 **   css 474.72   pai `.vitrine-disco` 474.72
//     curva+barras ...... bitmap ** 464x464 **   css ** 0x0 **   pai `.vitrine-disco` 474.72
//
// > ### ***"O mesmo `#vitrine-visualizador` mede `475` num estilo e `464` no
// > ### seguinte. Nao tem um tamanho: tem um historico."***
//
// **E os dois numeros vinham de DOIS sitios a fazer a MESMA conta de maneiras
// diferentes:**
//
//     `aplicarOVisualizador` ... `Math.round(rect.width) || ** 464 ** `  <-- o `464` FABRICADO
//     o `ResizeObserver` ...... `if (!l) return;`                      <-- e aqui, certo
//
// ***Com a vitrine FECHADA o `rect.width` e' `0`, o `|| 464` entra, e o canvas
// e' redimensionado para `464` — *um valor inventado a passar por um tamanho
// medido.* Ao reabrir, o `rect` da' `474.72` e o canvas vai para `475`.
// **O buffer oscila entre `464` e `475` a cada abrir e fechar da vitrine.***
//
// > ### ***"`0 || 464` nao e' uma medida com um valor por omissao. E' um valor
// > ### inventado com a mesma cara de um medido — *e nenhum teste o apanha,
// > ### porque o desenho dos dois e' plausivel."***
//
// ---------------------------------------------------------------------------
// E A SEGUNDA METADE DO DEFEITO — *a que o `dpr` escondia nesta maquina*
// ---------------------------------------------------------------------------
// **O desenho corre com `largura = canvas.width` — *o BITMAP.*** *Com
// `dpr = 1` o bitmap e' `475` e o CSS mostra `474,72`: **0,28 px**, invisivel.*
//
// ***Mas numa tela `dpr = 2` o bitmap vai a `950` e o CSS continua a mostrar
// `474,72`*** — *o navegador **encolhe** `950 -> 474,72`, e* **toda a geometria
// (o squiggle, o raio do anel, as barras) sai a METADE do tamanho aparente.**
//
// ***E' o mesmo defeito que o proprio comentario deste bloco cita do
// `ArtworkImage.qml` deles:*** *«uma tela retina decodificava cada capa com o
// dobro da largura».* **O `dpr` desta maquina e' `1`, e por isso o defeito esta'
// aqui adormecido — *nao ausente.***
//
// **A cura tem de ser estrutural, e sao tres partes:**
//
//     1. **uma fonte** — `medidasDoDisco()`, *e os dois sitios deixam de
//        recalcular*
//     2. **sem valor fabricado** — *um `rect` de `0` **nao** redimensiona:*
//        *nao ha' disco para medir, e um buffer parado e' melhor que um errado*
//     3. **`setTransform`** — *o desenho passa a correr em **unidades logicas**,
//        e o bitmap e' so' a resolucao.* **E' isto que faz o anel ter o mesmo
//        tamanho em qualquer `dpr`.**
//
// ***E a `largura` que o runtime consome passa a ser a **logica** — *porque e'
// a unica que bate com o que se ve.*
// ===========================================================================

/**
 * **A fonte unica do tamanho do disco** — *o `rect` de hoje, a escala, o bitmap
 * que lhe corresponde, e a razao entre eles.*
 *
 * *Devolve `null` quando nao ha' disco para medir* (a vitrine fechada, o
 * elemento fora do layout) — **e quem chama NAO redimensiona.** *Um buffer com
 * o tamanho de ontem e' um defeito de um quadro; um buffer com `464` porque o
 * `rect` deu `0` e' um defeito para sempre.*
 *
 * @returns {{logico: number, escala: number, bitmap: number, bitmapPorLogico: number}|null}
 */
var cacheMedidasDoDisco = null;
var medidasDoDiscoSujas = true;
var dprMedidasDoDisco = 0;

function invalidarMedidasDoDisco() {
  medidasDoDiscoSujas = true;
  cacheMedidasDoDisco = null;
}

function medidasDoDisco() {
  const c = visualizadorCanvas;
  if (!c) return null;
  if (!vitrineEstaAbertaAgora()) {
    cacheMedidasDoDisco = null;
    medidasDoDiscoSujas = true;
    return null;
  }
  const dprBruto = globalThis.devicePixelRatio || 1;
  const tetoEscala = (typeof ehViewportCelular === "function" && ehViewportCelular()) ? 2 : 2;
  const escalaAtual = Math.min(tetoEscala, dprBruto);
  if (
    !medidasDoDiscoSujas
    && cacheMedidasDoDisco
    && cacheMedidasDoDisco.logico > 0
    && dprMedidasDoDisco === escalaAtual
    && (!cacheMedidasDoDisco.dom || cacheMedidasDoDisco.dom.isConnected)
  ) {
    return cacheMedidasDoDisco;
  }
  const r = c.getBoundingClientRect();
  const logico = Math.round(r.width);
  // **Zero nao e' um tamanho pequeno: e' a ausencia de medida.**
  if (!logico) {
    cacheMedidasDoDisco = null;
    medidasDoDiscoSujas = true;
    return null;
  }
  const escala = escalaAtual;
  const bitmap = Math.round(logico * escala);
  if (!bitmap) {
    cacheMedidasDoDisco = null;
    medidasDoDiscoSujas = true;
    return null;
  }
  const aro = c.closest('.vitrine-disco')?.querySelector('.vitrine-capa-aro');
  const ladoDoAro = aro ? Math.round(aro.getBoundingClientRect().width) : null;
  dprMedidasDoDisco = escala;
  cacheMedidasDoDisco = { logico, escala, bitmap, bitmapPorLogico: bitmap / logico, ladoDoAro, dom: aro ?? null };
  medidasDoDiscoSujas = false;
  return cacheMedidasDoDisco;
}

/**
 * **O ultimo tamanho que a `tela()` viu** — *para ela detectar a mudanca.*
 *
 * *`null` no arranque de proposito:* *a primeira chamada tem de contar como
 * uma mudanca, senao o primeiro recorte nunca era aplicado.*
 */
let ultimoBitmapDoDisco = null;
let ultimaLogicaDoDisco = null;

/**
 * **Aplica as medidas ao canvas — e reconcilia o bitmap com o espaco logico.**
 *
 * *Atribuir `width` LIMPA o canvas* — **e por isso que so' se toca quando o
 * alvo mudou mesmo.** *O `setTransform` e' o que faz o desenho correr em
 * unidades logicas: sem ele o runtime desenharia em pixels do bitmap, e numa
 * tela `dpr 2` o anel sairia com metade do tamanho.*
 *
 * @param {{logico: number, escala: number, bitmap: number}|null} m
 * @returns {boolean} *se mexeu no canvas*
 */
function aplicarAsMedidasDoDisco(m) {
  const c = visualizadorCanvas;
  if (!c || !m) return false;
  let mexeu = false;
  if (c.width !== m.bitmap || c.height !== m.bitmap) {
    c.width = m.bitmap;
    c.height = m.bitmap;
    visualizadorCtx = c.getContext("2d");
    mexeu = true;
  }
  if (!visualizadorCtx) visualizadorCtx = c.getContext("2d");
  // =======================================================================
  // E A RECONCILIACAO — *o que faltava, e o que o `dpr` escondia*
  // =======================================================================
  // ***O desenho passa a correr em UNIDADES LOGICAS.*** *Toda a geometria
  // (o `largura` que o runtime recebe, o centro, o raio) fica na mesma escala
  // do que o CSS mostra — *e o bitmap e' so' a resolucao por baixo.*
  //
  // *E o `clearRect` do runtime, que corre nestas mesmas unidades, passa a
  // limpar o canvas INTEIRO — e nao so' um canto dele.*
  // =======================================================================
  if (visualizadorCtx) {
    visualizadorCtx.setTransform(m.escala, 0, 0, m.escala, 0, 0);
  }
  return mexeu;
}
// ===========================================================================
// 2026-10-25 — E O OBSERVADOR DA **CAPA**, porque o recorte dela e' geometrico
// ===========================================================================
// ***O `clip-path: path()` da capa e' calculado a partir do TAMANHO dela.***
// *E o tamanho muda por muitos motivos que **nao** disparam `resize` da janela:*
//
//     o painel de ajustes a abrir/fechar
//     a letra a ligar e a desligar (o `.sem-letra` faz a capa crescer)
//     o dock a aparecer
//     o `Emulation.setDeviceMetricsOverride`
//
// **MEDIDO nos sete tamanhos, sem este observador:**
//
//     janela         capa    clipPath
//     390x844 ....... 220 ... ** 10799 **   <<< o mesmo de quando a capa era 389
//     2560x1440 ..... 459 ... ** 10799 **   <<< o mesmo
//
// > ### ***"O `path` estava congelado no primeiro tamanho medido — em `220` o
// > ### recorte era maior que a capa, em `459` era menor."***
//
// **O `ResizeObserver` na capa fecha isto:** *dispara com QUALQUER mudanca de
// tamanho, de qualquer causa.*
// ===========================================================================
// ***`var`, e nao `let`, e de proposito.***
// *Este observador e' ligado no `aplicarOModoDoDisco()`, que corre no arranque do
// modulo — **antes** desta linha.*
//
// MEDIDO: com `let`, o browser deu
//     `ReferenceError: Cannot access 'observadorDaCapa' before initialization`
//     em `app.js:8491`
// **E o `aplicarOModoDoDisco()` faz parte do arranque: a excecao **para tudo o
// que vem depois dele** — incluindo o `alternarAVitrine`.** *O botao da vitrine
// ficava `0x0` e nao abria nada.*
//
// > ### ***"Um `let` no sitio errado nao da' um erro de JavaScript: da' um app
// > ### que nao responde, e nenhum sinal de por que."***
//
// *O `var` tem hoisting e nasce `undefined`, logo o `!observadorDaCapa` da
// primeira chamada e' verdadeiro e o observador e' criado ali.*
var observadorDaCapa = null;
// ***E o vigia do tamanho, pela MESMA razao do `var` acima*** — *ele e' armado
// no arranque do modulo, e um `let` aqui daria `ReferenceError` no primeiro
// tique do relogio (aos 250 ms), muito depois de o modulo ter arrancado. O erro
// cairia dentro do `setInterval` — *onde nao ha' ninguem a olhar.*
var relogioDoTamanho = null;
// ***E o tamanho COM QUE O `path` FOI ESCRITO.*** *Nasce a `0` — «nao ha' path
// nenhum» — e quem o escreve e' `aplicarORecorteDaCapa`, uma linha depois de
// escrever o `clip-path`.*
//
// **Porque e' que este numero existe e nao chega comparar tamanhos:** *o vigia
// compara o aro de AGORA com o aro para que o `path` foi CALCULADO. E sao dois
// numeros diferentes — foi essa a confusao que deixou o recorte congelado no
// arranque a frio.*
var ladoQueOPathTem = 0;
let visualizadorEstado = lerVisualizador(localStorage);
/** **Onde o `AnalyserNode` foi pendurado** — *e `null` enquanto nao ha grafo.* */
let visualizadorNo = null;

// ===========================================================================
// 2026-10-26 — ***UM SO SITIO CONSTROI O NO DE AUDIO***
// ===========================================================================
// ***Havia DOIS, e diziam coisas diferentes:***
//
//     app.js:9605  `fftSize = 256;  // -> 128 bandas; usamos as 48 primeiras`
//     app.js:9666  `fftSize = 256;`                    <<< sem comentario
//
// *Era o `#301` — duas regras para um dado.* *As duas copias nasceram iguais e
// so' se mantinham iguais por disciplina; a primeira correccao que tocasse numa
// so' deixava a outra a mentir, *e a mentira so' apareceria nas faixas do
// YouTube, que sao o caminho menos testado.*
//
// > ### ***"Duas copias de uma regra nao sao duas regras: sao uma regra e uma***
// > ### ***divida."***
//
// ---------------------------------------------------------------------------
// E O `fftSize` SOBE DE `256` PARA `4096` — *e a resolucao diz porque'
// ---------------------------------------------------------------------------
// *MEDIDO, bandas com resolucao propria em 48 (`test/espectro-agrupado.test.js`):*
//
//     faixa        | 256    | 1024   | **4096** | 8192
//     -------------+--------+--------+----------+-------
//     sub-grave    | 0/8    | 0/8    |   1/8    | 1/8
//     grave        | 0/8    | 0/8    |   0/8    | 7/8
//     medio-grave  | 0/8    | 0/8    | **7/8**  | 8/8
//     medios       | 0/11   | 4/11   | **11/11**| 11/11
//     agudos       | 4/13   | 13/13  | **13/13**| 13/13
//
// ***O `4096` cura as tres faixas do meio*** — *e o `8192` compra resolucao no
// grave (7/8) exactamente ao preco do sub-grave, porque a janela de 186 ms funde
// os primeiros bins.*
//
// ***E o limite, declarado:*** *abaixo dos ~160 Hz NENHUMA FFT resolve — dar um
// bin distinto a cada uma das 8 bandas do sub-grave exigiria uma janela de mais
// de 140 ms, que funde os transientes e destroi a batida que se quer ver.*
//
// ---------------------------------------------------------------------------
// O QUE VIAJA NO NO — *o mapa, e nao so' os bytes*
// ---------------------------------------------------------------------------
// ***O `bytes` cru tem `frequencyBinCount` posicoes (2048 com `4096`), e o mapa
// diz como as reduzir a 48 bandas.*** *Os dois viajam JUNTOS, no mesmo objeto:*
// *um buffer de 2048 sem o mapa nao e' um espectro, e um mapa sem o buffer nao
// serve de nada.* *Quem os separar volta a ter o defeito.*
// ===========================================================================
function montarNoDeAudio(contexto) {
  if (!contexto || typeof contexto.createAnalyser !== "function") {
    throw new TypeError("O no' de audio precisa de um AudioContext.");
  }
  // ***DOIS ANALISADORES, e nao um.*** *Ver a tabela acima: a janela de `4096`
  // cura as tres faixas do meio, e a de `8192` compra a resolucao do grave.*
  // *Nenhuma janela so' faz as duas coisas — *e por isso o no' carrega as duas.*
  //
  // > ### ***"Nao ha' um `fftSize` certo: ha' dois, e cada um responde por metade***
  // > ### ***do espectro."***
  const analisador = contexto.createAnalyser();
  const analisadorDoGrave = contexto.createAnalyser();
  for (const a of [analisador, analisadorDoGrave]) {
    // **O suavizado e o NOSSO** (ataque/release em `visualizador.mjs`) — *e nao
    // o do navegador: dois suavizados em serie atrasam a barra duas vezes.*
    a.smoothingTimeConstant = 0;
    a.minDecibels = -90;
    a.maxDecibels = -10;
  }
  // ***A taxa REAL, e nao `44100` por omissao.*** *O `AudioContext` de um
  // telemovel pode correr a `48000`, e um mapa feito para `44100` poria todas as
  // bandas no sitio errado — *em silencio, porque os numeros continuam a
  // parecer numeros.*
  const taxa = contexto.sampleRate;
  const bins = FFT_PRINCIPAL / 2;
  const binsDoGrave = FFT_DO_GRAVE / 2;
  // =========================================================================
  // ***A ORDEM DO `mapearBandas` E' O QUE DECIDE O `fftSize`***
  // =========================================================================
  // *O mapa e' feito a' mao ANTES de pedir os `fftSize`, porque e' ele que diz
  // quantos bins o `agrupar` vai pedir a cada janela.* *Pedir o `fftSize` primeiro
  // obrigava a adivinhar — *e a adivinhacao erra quando a taxa nao e' `44100`.*
  const mapa = mapearBandas({ bins, taxa, bandas: BANDAS_DO_ESPECTRO });
  analisador.fftSize = FFT_PRINCIPAL;
  // ***E o `8192` SO' SE PEDE SE O MAPA O USAR.*** *Numa taxa tao baixa que o
  // ganho de resolucao nao exista, o `mapa.binsDaJanela[1]` fica a `0`, a
  // `janelaDoGrave` desliga, e nao ha' razao nenhuma para construir um
  // analisador que ninguem le' — *nem para gastar a memoria dele.*
  analisadorDoGrave.fftSize = mapa.janelaDoGrave ? FFT_DO_GRAVE : FFT_PRINCIPAL;
  // =========================================================================
  // ***OS DOIS EM SERIE, DENTRO DO PROPRIO NO'***
  // =========================================================================
  // *O `pendurarEQ` do motor pendura **um** no' no grafo, e o encadeia ao
  // mestre.* *O segundo analisador tem de entrar NESSA corrente — *e o sitio
  // certo para o fazer e' aqui, onde os dois sao construidos.*
  //
  // ***Em SERIE, e nao em paralelo:*** *o `AnalyserNode` e' `pass-through`.*
  // *Em serie, o segundo recebe o mesmo sinal que o primeiro.* *Em paralelo
  // seriam duas somas no destino, e o som sairia ao DOBRO.*
  //
  // > ### ***"O analisador do grave nao e' um segundo caminho do som: e' uma***
  // > ### ***segunda janela para o mesmo caminho."***
  const emSerie = (destino) => {
    analisador.disconnect();
    analisador.connect(analisadorDoGrave);
    analisadorDoGrave.disconnect();
    if (destino) analisadorDoGrave.connect(destino);
    return analisadorDoGrave;
  };
  return {
    analisador,
    // *Os bytes do `8192` — *e o `agrupar` le' daqui as bandas do grave.*
    analisadorDoGrave,
    bytes: new Uint8Array(bins),
    bytesDoGrave: mapa.janelaDoGrave ? new Uint8Array(binsDoGrave) : null,
    // *As bandas uteis — *e o `agrupar` escreve aqui, sem alocar por quadro.*
    // **O tamanho vem do MAPA, e nao de um `48` escrito outra vez.** *Era o
    // `#301` a nascer de novo: o dia em que o mapa passasse a 64 bandas, este
    // `Uint8Array(48)` ficava curto e o `agrupar` escrevia fora dele.*
    bandas: new Uint8Array(mapa.bandas),
    mapa,
    // *Quem mete este no' no grafo chama isto, e recebe a CAUDA da corrente.*
    emSerie,
  };
}

/**
 * Lê um quadro do `AnalyserNode` e devolve-o **ja' agrupado nas 48 bandas**.
 *
 * ***E' O UNICO SITIO QUE LE' OS BYTES.*** *O anel, a batida e o campo fluido
 * consomem todos este resultado* — *e por isso os tres estao no MESMO instante
 * da musica.*
 *
 * > ### ***"Dois leitores do mesmo `AnalyserNode` nao veem o mesmo quadro:***
 * > ### ***um deles ve o futuro."***
 *
 * *Devolve `null` se ainda nao ha no'* — *e quem chama trata disso.*
 *
 * @param {object} no  *o que o `montarNoDeAudio` construiu*
 * @returns {Uint8Array|null} *as 48 bandas, `0..255` — e o MESMO array a cada
 *          quadro, para nao alocar. **Quem o guardar tem de o copiar.***
 */
function lerAsBandas(no) {
  if (!no?.analisador || !no?.mapa) return null;
  no.analisador.getByteFrequencyData(no.bytes);
  // ***E o segundo analisador SO' e' lido se o mapa o usar.*** *O `?? null` nao
  // e' preguica: quando o grave nao tem ganho de resolucao, o `agrupar` le' tudo
  // da janela principal, e ler o segundo seria trabalho para deitar fora.*
  if (no.bytesDoGrave) no.analisadorDoGrave.getByteFrequencyData(no.bytesDoGrave);
  // *O `agrupar` escreve no `no.bandas` — *e o `no.bandas` fica com o ultimo
  // quadro lido, que e' o que o campo fluido consome no mesmo instante.*
  return agrupar(no.bytes, no.mapa, no.bandas, no.bytesDoGrave ?? null);
}
// ===========================================================================
// O `(10)` DO OPERADOR — o contexto PROPRIO do visualizador
// ===========================================================================
// ***MEDIDO em 22/10/2026, e a propria app disse a causa:***
//
//     Roquetify.audio().disponivel .. ** false **
//     Roquetify.audio().motivo ...... ** null **        <<< nunca TENTOU
//     Roquetify.audio().saida ....... { alcanca: false, motivo: ** "sem contexto" ** }
//
// > ### ***"O motor de crossfade nunca montou — *e o visualizador lia o som por
// > ### ele, logo nao tinha som nenhum."***
//
// ***E o caso e o normal, e nao a excepcao:*** *uma faixa do YouTube toca por um
// `<audio>` directo, e o motor do crossfade exige os DOIS elementos dele.*
//
// ***Este contexto existe para o caminho proprio:*** *o analisador pendura-se no
// elemento que TOCA, sem depender do motor.*
//
// > ### ***"Um contexto criado UMA vez, e reusado — *criar um por faixa estouraria
// > ### os limites do navegador."***
// ===========================================================================
let contextoProprio = null;
/** **Porque o analisador nao foi pendurado** — *e `null` enquanto nao falhou.* */
let motivoDoVisualizador = null;

/** **Aplica a preferencia no DOM** — *e o unico ponto que muda o desenho.* */
function aplicarOVisualizador() {
  visualizadorEstado = gravarVisualizador(visualizadorEstado, localStorage);
  // **O `data-` no `body`:** *e o CSS que decide se o canvas aparece.*
  document.body.dataset.visualizador = visualizadorEstado.ligado ? "ligado" : "desligado";
  // =======================================================================
  // E O `data-estilo-visual` — *o `(2)`/`(3)` da nona lista*
  // =======================================================================
  // ***O CSS escondia o canvas INTEIRO quando o disco era `capa`:***
  //
  //     body[data-disco="capa"] .vitrine-visualizador { display: none; }
  //
  // ***E o motivo escrito era sobre o ANEL:*** *«com o disco `capa`, o anel nao
  // faz sentido — *ele e do disco redondo.»*
  //
  // > ### ***"Mas o `normal` e o `segmentos` NAO sao aneis — *sao barras.*
  // > ### *E eles ficavam invisiveis pelo motivo de outro."***
  //
  // ***MEDIDO:*** *com o disco em `capa` e o visualizador ligado, o canvas
  // media **`display: none`** e **`0x0`** — *e o `body.dataset.visualizador`
  // dizia **`ligado`**.*
  //
  // > ### ***"O estado e o ecra a contarem historias diferentes."***
  //
  // ***Logo o `body` passa a dizer QUAL e o estilo*** — *e o CSS esconde so o
  // `circular`, que e o unico que precisa do disco redondo.*
  // =======================================================================
  document.body.dataset.estiloVisual = visualizadorEstado.estilo;
  // ***E o `circular` exige um disco redondo*** - *o comentario `L132` deles:*
  // *"with visualizers on, the circular style rounds the cover inside its ring".*
  const efetivo = discoEfetivo(visualizadorEstado, modoDoDisco);
  if (document.body.dataset.disco !== efetivo) {
    document.body.dataset.disco = efetivo;
  }
  // =======================================================================
  // O CANVAS TEM DE TER OS PIXELS DO TAMANHO **RENDERIZADO**
  // =======================================================================
  // **MEDIDO em 22/10/2026, com o `getBoundingClientRect` e o `getImageData`:**
  //
  //     o buffer do canvas ... ** 380x380 **     <<< o que o `getContext` desenha
  //     o rect na tela ....... ** 464x464 **     <<< o que o CSS mostra
  //
  // > ***O CSS aplica `scale(1.22)` no canvas — *para o anel passar da capa.*
  // >
  // > ***Entao o navegador AMPLIA o desenho de `380` para `464`, e tudo sai
  // > borrado*** — *as bordas das barras e a linha do `squiggle`.*
  //
  // ***E e o mesmo defeito que o `ArtworkImage.qml` deles descreve:***
  //
  //     "qt multiplica um `sourceSize` pelo pixel ratio da tela… e uma tela
  //      retina decodificava cada capa com o dobro da largura"
  //
  // **A regra:** *o `width`/`height` do canvas e o **rect medido**, vezes o
  // `devicePixelRatio` — *e o desenho usa esse tamanho, nao o da capa.*
  // =======================================================================
  if (visualizadorCanvas) {
    // =======================================================================
    // 2026-10-26 — *o `|| 464` SAIU, e o `setTransform` ENTROU*
    // =======================================================================
    // ***Aqui estava:*** `const lado = Math.round(rect.width) || 464;`
    //
    // > ### ***"Com a vitrine fechada o `rect.width` e' `0`, o `|| 464` entra,
    // > ### e o buffer vai para `464` — *um valor inventado a passar por um
    // > ### medido. Ao reabrir vai para `475`. Oscila."***
    //
    // *Agora as duas metades do defeito estao tratadas de uma vez, na fonte
    // unica `medidasDoDisco()` — *e se a vitrine estiver fechada, o canvas
    // **nao e' tocado**: nao ha' disco para medir, e um buffer com o tamanho
    // de ontem e' um defeito de um quadro, enquanto um `464` inventado e' um
    // defeito para sempre.*
    // =======================================================================
    invalidarMedidasDoDisco();
    aplicarAsMedidasDoDisco(medidasDoDisco());
    if (!observadorDoDisco && typeof globalThis.ResizeObserver === "function") {
      observadorDoDisco = new globalThis.ResizeObserver(() => {
        invalidarMedidasDoDisco();
        aplicarAsMedidasDoDisco(medidasDoDisco());
      });
      observadorDoDisco.observe(visualizadorCanvas);
      const aroObservado = visualizadorCanvas.closest(".vitrine-disco")?.querySelector(".vitrine-capa-aro");
      if (aroObservado) observadorDoDisco.observe(aroObservado);
    }
  }
  pintarOsBotoesDoVisualizador();
  visualizador?.sincronizar();
}

/** **O texto de cada botao**, com o estado atual no `title` e no `aria-label`. */
function pintarOsBotoesDoVisualizador() {
  const e = visualizadorEstado;
  vtrVisualLigar?.setAttribute("aria-pressed", e.ligado ? "true" : "false");
  vtrVisualLigar?.setAttribute("aria-label",
    e.ligado ? "Desligar o visualizador" : "Ligar o visualizador");
  if (vtrVisualLigar) vtrVisualLigar.title = e.ligado ? "Visualizador ligado — clique para desligar" : "Ligar o visualizador";

  // =========================================================================
  // E OS TRES MOSTRAVAM O ROTULO, E NAO O VALOR
  // =========================================================================
  // **MEDIDO em 22/10/2026, com a vitrine aberta e o visualizador ligado:**
  //
  //     #vtr-visual-estilo ......... texto="**Estilo**"   title="Estilo: Circular (o anel…)"
  //     #vtr-visual-forma .......... texto="**Forma**"    title="Forma: Barras"
  //     #vtr-visual-sensibilidade .. texto="**120%**"     title="Sensibilidade: 120%"
  //
  // ***E os dois primeiros mostravam o NOME DO CAMPO**, e nao o que estava
  // escolhido.*
  //
  // > ***E a referencia deles diz o contrario:***
  // >     "Style: Normal | **Circular**"   ·   "Shape: **Bars** | Wave"
  // >     "Sensitivity **120%**"
  // >
  // > ***O botao mostra o VALOR ATUAL** — *o rotulo do campo fica no `title`.*
  //
  // ***E o `#vtr-visual-sensibilidade` ja fazia isso** (`120%`) - *entao o
  // *app estava a meio caminho: um dos tres certo, e dois errados.*
  //
  // **A correccao: os tres mostram o valor**, e o nome do campo vai para o
  // `title`, onde nao ocupa o espaco do botao.
  // =========================================================================
  // *Os controles so fazem sentido com ele ligado.*
  // *E o `modo` entra na lista — *senão ele fica sempre clicável* (`#1224`).*
  // =========================================================================
  // O `#1446` — *e o botao «Ajustar» TAMBEM: *o `disabled` copiado sem ver*
  // =========================================================================
  // ***MEDIDO na ronda 106, com o CDP a ler o proprio elemento:***
  //
  //     `#vtr-visual-painel` ... `{vitrineAberta: true, botaoVisivel: true,
  //                               botaoDisabled: ** true ** }`
  //     e o `getEventListeners` ...... `{click: ** 1 **}`   <<< ** o ouvinte existe **
  //
  // > ### ***"E o `#1446`: *um `<button disabled>` **não dispara** `click` —
  // > ### *e por isso o ouvinte **existia** e o painel **nunca abria**."***
  //
  // > ### ***"E o `#1447`: *a causa é **meu código**: *pus o `disabled` no HTML
  // > ### a copiar os irmãos — *sem ver **quem os reabilita**."***
  //
  // > ### ***"E é o `#107`: *um `null` não faz barulho — *e um `disabled`
  // > ### também não."***
  // =========================================================================
  // =========================================================================
  // 2026-10-25 — E A CURA DO `#1447` ESTAVA A LIGAR O BOTAO AO ESTADO ERRADO
  // =========================================================================
  // A cura documentada acima foi **acrescentar `vtrVisualPainel` a esta lista**,
  // ligando-o a `e.ligado`. *Isso tira o botao do `disabled` inicial — e cria
  // DOIS defeitos:*
  //
  //   1. **O painel so' abre se o visualizador ja' estiver LIGADO.** Mas o painel
  //      **contem** o `#pref-eq-ligado`, que e' o controlo que o liga. *Um painel
  //      cuja finalidade e' ligar o equalizador nao pode depender de estar ligado.*
  //      E como `LIGADO_PADRAO = false` (`visualizador-preferencia.mjs:95`), o
  //      botao nasce apagado e o painel **nunca abre** para quem quer liga-lo.
  //
  //   2. **Armadilha de UX, medida por leitura:** o utilizador abre o painel,
  //      desliga o `#pref-eq-ligado` la' dentro, e o `aplicarOVisualizador()` corre
  //      -> esta funcao -> `vtrVisualPainel.disabled = true` -> **o botao «Ajustar»
  //      fica desabilitado com o painel ABERTO**, e ja' nao ha' como o fechar
  //      (o `hidden` so' alterna no `click`, que um `disabled` nao dispara).
  //
  // > ### ***"O `#1446` ensinou que um `disabled` sem dono mata o clique. A cura
  // > ### deu-lhe um dono — *e o dono era o estado errado."***
  //
  // **A «Ajustar» nao depende de nada:** ela abre um painel, e um painel abre
  // sempre. *Os QUATRO controlos de estilo continuam a depender do `ligado`* —
  // *esses sim nao tem sentido com o visualizador desligado.*
  // =========================================================================
  // =========================================================================
  // 2026-10-28 — OS QUATRO RAMOS SAIRAM, e o `ponytail` foi quem os viu
  // =========================================================================
  // *Aqui estavam os quatro `if` que pintavam os botoes de estilo, forma, modo
  // e sensibilidade, e o laco que lhes dava `disabled`.*
  //
  // ***Os quatro elementos nao existem no `index.html`*** *— *os `byId` davam
  // `null` e os `if` nunca corriam.* *E o `#1446`/`#1447`, documentado acima,
  // **mediu** o `vtrVisualPainel` a ser desabilitado por esta lista: *uma lista
  // de quatro `null` a decidir o estado de um botao que ja' nao estava nela.*
  //
  // ***A funcao continua a fazer o resto*** *(o painel, os mapas de rotulos) —
  // *so' perdeu **21 linhas** de codigo que nao podia correr.*
  // =========================================================================
}

/** **Pendura o `AnalyserNode` quando o grafo aparecer** — *e so entao.* */
function pendurarOVisualizadorNoGrafo() {
  if (visualizadorNo) return true;
  try {
    if (!barramentoAudio?.garantirMontado?.()) {
      motivoDoVisualizador =
        barramentoAudio?.motivo || "Não foi possível montar o barramento Web Audio único.";
      return false;
    }
    const { contexto, analisador, analisadorDoGrave } = barramentoAudio.obterAnalisadores();
    if (!contexto || !analisador) {
      motivoDoVisualizador = "O barramento Web Audio não expôs o AnalyserNode.";
      return false;
    }
    const taxa = contexto.sampleRate || 48000;
    const bins = FFT_PRINCIPAL / 2;
    const binsDoGrave = FFT_DO_GRAVE / 2;
    const mapa = mapearBandas({ bins, taxa, bandas: BANDAS_DO_ESPECTRO });
    try { analisador.fftSize = FFT_PRINCIPAL; } catch { /* segue */ }
    if (analisadorDoGrave) {
      try {
        analisadorDoGrave.fftSize = mapa.janelaDoGrave ? FFT_DO_GRAVE : FFT_PRINCIPAL;
      } catch { /* segue */ }
    }
    contextoProprio = contexto;
    visualizadorNo = {
      analisador,
      analisadorDoGrave: analisadorDoGrave || analisador,
      bytes: new Uint8Array(bins),
      bytesDoGrave: mapa.janelaDoGrave && analisadorDoGrave ? new Uint8Array(binsDoGrave) : null,
      bandas: new Uint8Array(mapa.bandas),
      mapa,
      emSerie: () => analisadorDoGrave || analisador,
    };
    void barramentoAudio.retomar?.();
    motivoDoVisualizador = null;
    visualizador?.sincronizar();
    return true;
  } catch (erro) {
    motivoDoVisualizador =
      (erro && (erro.name ? erro.name + ": " : "") + (erro.message || String(erro)))
      || "falha sem mensagem";
    return false;
  }
}

// ===========================================================================
// O CAMPO FLUIDO — o fundo que respira
// ===========================================================================
// ***Portado do `shaders/liquid_backdrop.frag` do repo `swiftify`.***
//
//     // o campo fluido do player imersivo (`LiquidBackdrop.metal`): ruido em
//     // camadas, deformado duas vezes, e colorido a partir da paleta da capa.
//
// ---------------------------------------------------------------------------
// E ELE E UM SEGUNDO CONSUMIDOR DO MESMO NO DE AUDIO
// ---------------------------------------------------------------------------
// ***O `AnalyserNode` e `pass-through`** — *ele observa e nao muda o som.*
// *E o `visualizadorNo` ja o tem, com os bytes lidos a `30 Hz`.*
//
// > ***O campo NAO cria um segundo analisador.*** *Ele le os **mesmos bytes** —
// > *e por isso os dois desenhos — o anel e o fundo — ficam **em fase**.*
//
// ***Se cada um tivesse o seu, o anel e o fundo reagiriam em momentos
// diferentes** — *e isso ve-se, e parece avariado.*
// ===========================================================================
const campoCanvas = byId("vitrine-campo");
let campoCtx = campoCanvas?.getContext?.("2d") ?? null;
let campoImagem = null;
/** **As `5` cores da capa** — *lidas do fundo desfocado, uma vez por faixa.* */
let campoCores = null;
let campoCoresSemente = "";
let campoUltimoQuadro = 0;
let campoTempo = 0;
let campoPulsoSuave = 0;

/** **Le as `5` cores da paleta** — *dos cantos e do centro da capa.* */
function lerAsCoresDaCapa() {
  const img = byId("vitrine-fundo-capa");
  if (!img?.complete || !img.naturalWidth) return null;
  // **Um canvas de `5x5` e o bastante** - *nao precisamos da capa, so da cor.*
  const amostra = document.createElement("canvas");
  amostra.width = 5;
  amostra.height = 5;
  const c = amostra.getContext("2d");
  if (!c) return null;
  try {
    c.drawImage(img, 0, 0, 5, 5);
    const d = c.getImageData(0, 0, 5, 5).data;
    const cores = [];
    // **Cinco pontos espalhados** - *canto, canto, centro, canto, canto.*
    for (const [x, y] of [[0, 0], [4, 0], [2, 2], [0, 4], [4, 4]]) {
      const k = (y * 5 + x) * 4;
      cores.push([d[k], d[k + 1], d[k + 2]]);
    }
    return cores;
  } catch {
    // ***Capa de outro dominio: nao ha pixels para ler.*** *O `drawImage` nao
    // *estoura, mas o `getImageData` sim — *e sem cores o campo fica cinzento.*
    return null;
  }
}

/** **Pinta um quadro do campo** — *os `64x64` que o CSS amplia.* */
function pintarOCampoFluido(agoraMs) {
  if (!campoCtx || !campoCanvas) return false;
  // ***No desktop: `30 Hz` (`INTERVALO_MS`). No celular (`<= 760px` ou paisagem touch):
  // `~15 Hz` (`INTERVALO_MS * 2`), cortando pela metade os uploads `putImageData` e a
  // recomposicao do blur de fundo na GPU mobile sem alterar o contrato do `ligarOCampoFluido`.***
  const intervaloCampo = (typeof ehViewportCelular === "function" && ehViewportCelular())
    ? INTERVALO_MS * 2
    : INTERVALO_MS;
  if (campoUltimoQuadro && (agoraMs - campoUltimoQuadro) < intervaloCampo) return false;
  const dt = campoUltimoQuadro ? (agoraMs - campoUltimoQuadro) / 1000 : 1 / 30;
  campoUltimoQuadro = agoraMs;

  const lado = campoCanvas.width;
  if (!campoImagem || campoImagem.width !== lado) {
    campoImagem = campoCtx.createImageData(lado, lado);
  }

  // **As cores, uma vez por faixa** - *e sem capa lida (CORS), paleta harmonica de 5 cores.*
  const sementeCampo = `${currentTrack?.name ?? ""}|${currentTrack?.creator ?? ""}|${currentTrack?.id ?? "roquetify"}`;
  if (!campoCores || campoCoresSemente !== sementeCampo) {
    campoCoresSemente = sementeCampo;
    campoCores = lerAsCoresDaCapa() ?? gerarPaletaCincoCoresDeterministica(sementeCampo);
  }

  // =========================================================================
  // AS QUATRO FAIXAS — e cada uma vai para um sitio diferente
  // =========================================================================
  // 2026-10-26 — ***OS CORTES DEIXARAM DE SER NUMEROS DE BIN***
  // =========================================================================
  // ***Antes, os cortes eram `0..3`, `4..9`, `10..17`, `18..31` — *posicoes
  // fixas no array de bytes.***
  //
  // *E a rotulagem dizia o que eles QUERIAM dizer:*
  //
  //     as bandas `0..3`   -> sub-bass     (dizia: 40 a ~120 Hz)
  //     as bandas `4..9`   -> bass
  //     as bandas `10..17` -> upper bass
  //     as bandas `18..31` -> **vocal**    <<< *"a regiao da voz"*
  //
  // ---------------------------------------------------------------------
  // ***E A ROTULAGEM ERA FALSA — MEDIDO***
  // ---------------------------------------------------------------------
  // *Com `fftSize = 256` (172,3 Hz por bin), as bandas `18..31` nao eram a
  // voz:* *eram **3102 a 5513 Hz**.*
  //
  // > ### ***"O campo fluido estava a reagir a SIBILANTES a chama-las de***
  // > ### ***voz. O `s` e o `t` mexiam no fundo mais que o cantor."***
  //
  // *E o `brilho` (`32..47`) eram 5513 a 8269 Hz — *tambem nao era o brilho.*
  //
  // ---------------------------------------------------------------------
  // A CORRECAO — *os cortes passam a ser as FAIXAS DO OUVIDO*
  // ---------------------------------------------------------------------
  // *Agora as posicoes sao **bandas logaritmicas** (`espectro-agrupado.mjs`),
  // distribuidas por oitavas entre `20` e `12000 Hz`.* *E os cortes vem das
  // cinco faixas que o modulo nomeia — *e nao de numeros escolhidos a' mao:*
  //
  //     bandas  0..15  -> **   20-160 Hz**  sub-grave + grave
  //     bandas 16..34  -> **  160-2000 Hz** medio-grave + medios
  //     bandas 35..47  -> **   2000-12000** agudos
  //
  // ***E os quatro `energia` que o campo consome sao:*** *o sub-grave sozinho,
  // o grave, o medio-grave, e os medios* — *e o `lead` fica com os agudos.*
  // *E' a mesma divisao de antes em espirito; o que muda e' que agora cada
  // fatia calha ONDE O NOME DIZ.*
  //
  // > *E e esta separacao que faz o campo "dancar" em vez de "pulsar".*
  // > *Se as quatro fossem a mesma coisa, ele so reagiria ao volume.*
  //
  // ---------------------------------------------------------------------
  // ***O `bandas` VEM DO NO', E JA' FOI LIDO NESTE QUADRO***
  // ---------------------------------------------------------------------
  // *O `fonte()` do `criarVisualizador` le' os bytes **uma vez** e agrupa-os.*
  // *O campo consome esse resultado* — *e nao faz uma segunda leitura, que
  // devolveria o quadro seguinte.* *Ver o comentario do `fonte`, abaixo.*
  // =======================================================================
  let energia = [0, 0, 0, 0];
  let lead = 0;
  if (!audio.paused && !visualizadorNo && !motivoDoVisualizador) {
    pendurarOVisualizadorNoGrafo();
  }
  if (visualizadorNo && !audio.paused && !visualizadorEstado?.ligado) {
    lerAsBandas(visualizadorNo);
  }
  const bandasDoQuadro = visualizadorNo?.bandas;
  if (bandasDoQuadro?.length && !audio.paused) {
    const b = bandasDoQuadro;
    const media = (de, ate) => {
      let soma = 0;
      let n = 0;
      for (let i = de; i <= ate && i < b.length; i++) { soma += b[i]; n++; }
      return n ? soma / n / 255 : 0;
    };
    // *Os quatro, pelas faixas do ouvido — *e nao por posicoes de bin.*
    energia = [media(0, 7), media(8, 15), media(16, 24), media(25, 34)];
    lead = media(35, 47);
  }

  // Aceleração suave do campo líquido guiada pela energia das batidas (graves + agudos).
  const pulsoAlvo = audio.paused
    ? 0
    : Math.min(1.6, energia[0] * 1.15 + energia[1] * 0.75 + lead * 0.45);
  campoPulsoSuave += (pulsoAlvo - campoPulsoSuave) * 0.28;
  campoTempo += dt * (1 + campoPulsoSuave * 1.85);
  pintarOCampo(campoImagem.data, lado, campoTempo, campoCores, energia, lead);
  campoCtx.putImageData(campoImagem, 0, 0);
  return true;
}

// ===========================================================================
// 2026-10-26 — ***O MOVIMENTO REDUZIDO, NUMA FONTE SO' (`#301`)***
// ===========================================================================
// *Esta linha vivia **dentro** do `criarVisualizador`, como um `() =>` anonimo
// na propriedade `movimentoReduzido`.*
//
// *Ao dar ao campo fluido o mesmo contrato do anel (§8), ele passou a precisar
// **da mesma resposta** — e a alternativa era copiar a expressao, que e' a
// segunda fonte para o mesmo dado.*
//
// > ### ***"Quando o segundo consumidor aparece, a expressao muda de casa:***
// > ### ***deixa de ser um argumento e passa a ser uma funcao com nome."***
//
// *E ha' uma razao pratica, e nao so' estetica:* **o `app.js` nao pode importar
// do `runtime` a resposta, porque e' ele que a produz.** *O runtime recebe-a
// como dependencia (para os testes poderem injecta-la); o `app.js` e' quem
// pergunta ao sistema.*
// ===========================================================================
function consultaMovimentoReduzido() {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
}
function movimentoReduzido() {
  return consultaMovimentoReduzido()?.matches === true;
}

// **E ele so corre quando a vitrine esta aberta** - *nao ha razao para gastar
// *ciclos com ela fechada, porque nao se ve nada.*
let campoLaco = 0;
function ligarOCampoFluido() {
  if (campoLaco) return;
  // =========================================================================
  // 2026-10-26 — ***E O CAMPO PASSA A TER O MESMO CONTRATO QUE O ANEL***
  // =========================================================================
  // ***MEDIDO, com musica a tocar e o anel a desenhar, em 2 s:***
  //
  //     rAF ...................... ** 618 **   <<< o DOBRO do que um ecra mostra
  //     clearRect ................ ** 309 **
  //     stroke ................... ** 46 041 **
  //
  // *`618` pedidos de quadro em `2 s` sao `309/s`.* *Um monitor de `60 Hz` mostra
  // `120` num `2 s`.* **Logo havia DOIS relogios a correr em paralelo** — *o do
  // anel e o deste laco, cada um a pedir `60 Hz` por sua conta.*
  //
  // > ### ***"O §9 diz «a app tem um relogio para os dois lacos». Nao tinha:***
  // > ### ***tinha dois, e a somar."***
  //
  // -------------------------------------------------------------------------
  // ***E OS OUTROS DOIS DEFEITOS QUE O MESMO NUMERO REVELOU***
  // -------------------------------------------------------------------------
  // *Com `prefers-reduced-motion: reduce` ligado, o anel parou — `stroke: 0`,
  //  `clearRect: 0` — e o `rAF` continuou a subir (`354`).* ***O que sobrou era
  //  este laco.*** *Ele nao consultava a guarda do §8, nem o `estaTocando`:*
  //  *animava para ninguem, com a musica em pausa e o sistema a pedir menos
  //  movimento — os dois defeitos que o §9 curou no anel, intactos aqui.*
  //
  // *O `pintarOCampoFluido` JA' respeitava o tecto de `30 Hz` (`INTERVALO_MS`)
  //  — mas **no desenho, e nao no relogio**:* *metade dos quadros era pedida a
  //  `60 Hz` so' para ser deitada fora a' entrada.*
  //
  //     "*Desenhar a 60 o que se analisa a 30 e' pagar duas vezes pelo mesmo
  //      dado.*" *— e' o que o `INTERVALO_MS` diz, e era o que faltava aqui.*
  //
  // ***A cura e' a mesma do anel, e e' uma so':*** *o laco pede o proximo quadro
  //  **depois** de decidir se trabalha.* *Nao trabalhando, para' — e volta a
  //  arrancar no `play`/`sincronizar`, pelo caminho que ja' existe.*
  // =========================================================================
  let ultimo = 0;
  const passo = (agoraMs) => {
    campoLaco = 0;
    // *Sem vitrine aberta nao se ve nada; com o sistema a pedir menos
    // movimento, este efeito e' exactamente o que ele pede para nao fazer.*
    if (!vitrine?.estaAberta?.()) return;
    if (movimentoReduzido()) return;
    if (document.hidden) return;
    if (audio.paused) {
      if (!ultimo) pintarOCampoFluido(agoraMs + INTERVALO_MS);
      return;
    }
    const decorrido = agoraMs - ultimo;
    if (ultimo && decorrido < INTERVALO_MS) {
      campoLaco = requestAnimationFrame(passo);
      return;
    }
    ultimo = agoraMs;
    pintarOCampoFluido(agoraMs);
    if (campoLaco === 0) campoLaco = requestAnimationFrame(passo);
  };
  campoLaco = requestAnimationFrame(passo);
}
function desligarOCampoFluido() {
  if (!campoLaco) return;
  cancelAnimationFrame(campoLaco);
  campoLaco = 0;
}

/** **O visualizador montado**, com as quatro pecas ligadas. */
const visualizador = criarVisualizador({
  // =========================================================================
  // 2026-10-26 — ***E O `disco` VAI JUNTO (o `#301` evitado)***
  // =========================================================================
  // ***A regra do operador, e ela e' a que manda aqui:***
  //
  // > ### ***"quando decidir por somente a capa da musica na vitrine ela nao***
  // > ### ***tera efeitos somente havera efeitos se for disco"***
  //
  // *Logo o runtime precisa de saber QUAL dos dois esta' escolhido* — *e ele
  // nao pode adivinha-lo, porque a preferencia vive no `body.dataset.disco`,
  // que e' do `app.js`.*
  //
  // *Antes isto era so' `visualizadorEstado`, e o runtime nao tinha como saber
  // o modo* — *e o defeito era o `quadrado` a ficar com um anel a' volta.*
  //
  // > ### ***"Quem desenha le' da MESMA fonte que o CSS — *e a fonte do disco***
  // > ### ***e' o `discoEfetivo`, e nao uma copia dele."***
  //
  // *Por isso ele e' derivado aqui, com a mesma funcao que o
  // `aplicarOVisualizador` usa para escrever o `dataset`* — *e nao lido do
  // `dataset`, que podia estar um passo atras.*
  // =========================================================================
  preferencia: () => ({
    ...visualizadorEstado,
    disco: discoEfetivo(visualizadorEstado, modoDoDisco),
  }),
  // ***As TRES condicoes:*** *ligado + vitrine aberta + musica TOCANDO.*
  estaTocando: () => !audio.paused && !audio.ended,
  estaVisivel: () => Boolean(vitrine?.estaAberta?.()),
  corDoTema: () => lerCorMarcaCacheada(),
  // =========================================================================
  // 2026-10-26 — ***E O MOVIMENTO REDUZIDO PARA O LACO (`§8`)***
  // =========================================================================
  // ***O CSS ja' esconde tudo.*** *O `styles.css` `L7455` poe o canvas a
  // `display: none` e o `L7870` para' o giro do disco.*
  //
  // ***E o laco continuava a correr por baixo*** — *a ler o `AnalyserNode`, a
  // agrupar as 48 bandas e a desenhar num canvas que ninguem ve.*
  //
  // *Esta porta e' quem o desliga, e ela le' o pedido **do sistema** — *e nao
  // a nossa ideia do que ele quer dizer.*
  //
  // > ### ***"O `prefers-reduced-motion` e' um pedido do operador ao sistema***
  // > ### ***operativo, e nao uma preferencia nossa.*** *Quem responde por ele
  // > ### e' o `matchMedia`, e mais ninguem."***
  //
  // *O `matchMedia` pode nao existir (o `node --test`, um ambiente antigo) —*
  // *e por isso o `?.` com o `=== true`: **sem resposta, desenha.***
  // =======================================================================
  movimentoReduzido,
  // =========================================================================
  // 2026-10-26 — E O RUNTIME PASSA A RECEBER O TAMANHO **LOGICO**
  // =========================================================================
  // ***Aqui estava `largura: visualizadorCanvas.width`*** — *o BITMAP.*
  //
  // **Com `dpr = 1` os dois numeros sao `475`: o defeito nao aparece.** *Mas
  // numa tela `dpr = 2` o bitmap e' `950` e o CSS mostra `474,72` —* ***e o
  // runtime, a receber `950`, desenharia um anel com o DOBRO do raio daquele
  // que o disco tem.***
  //
  // *Agora o runtime recebe as **unidades logicas** — que sao as mesmas em que
  // o `setTransform` faz o desenho correr, **e as mesmas que o CSS mostra.**
  // Logo a geometria bate com o disco em qualquer `dpr`, e o bitmap fica a ser
  // so' a resolucao por baixo.*
  // =======================================================================
  tela: () => {
    if (!visualizadorCtx) return null;
    const m = medidasDoDisco();
    // *Sem medida nao ha' desenho:* *um quadro a menos e' melhor que um anel
    // com o tamanho de uma vitrine que ja' fechou.*
    if (!m) return null;
    // =====================================================================
    // 2026-10-26 — *E A PORTA DE ENTRADA PASSA A REPARAR NO TAMANHO (o `#1561`)*
    // =====================================================================
    // ***O `ResizeObserver` NAO OBSERVA nesta app*** — *e isso nao e' mais uma
    // hipotese: sao **cinco testemunhas independentes**.*
    //
    // MEDIDO com a sonda `_qual-elemento-muda-de-tamanho.py` — *um observador
    // em CADA elo da cadeia, ao mesmo tempo, e o pai a mudar de tamanho:*
    //
    //     .vitrine-disco ... 300x300  ->  378x378    <- MUDOU (26%)
    //     .vitrine-capa-aro   246x246  ->  310x310    <- MUDOU
    //     o canvas .......... 300x300  ->  378x378    <- MUDOU
    //
    //     e os cinco observadores .......... ** 0 disparos **
    //
    // > ### ***"Cinco alvos diferentes, todos a mudar, todos observados, e***
    // > ### ***nenhum acorda. Logo nao e' o ALVO que esta' errado — e' o***
    // > ### ***INSTRUMENTO."***
    //
    // ---------------------------------------------------------------------
    // A CURA — *e ela nao depende de observador nenhum*
    // ---------------------------------------------------------------------
    // ***Esta funcao JA' E' CHAMADA A CADA QUADRO*** pelo laco do visualizador
    // (`visualizador-runtime.mjs`, `umQuadro` -> `alvo = tela?.()`).
    //
    // **Entao a comparacao certa mora aqui:** *se o tamanho que eu vou devolver
    // e' diferente do que o buffer tem, entao ele mudou — *e quem repara nisso
    // e' quem ja' esta' a olhar, a 30 quadros por segundo.*
    //
    // ***E' o `#192` ao contrario:*** *em vez de um gatilho que nao chega, um
    // consumidor que ja' corre e que passa a decidir.*
    //
    // *Custo: uma multiplicacao por quadro. Nada.*
    // =====================================================================
    if (m.bitmap !== ultimoBitmapDoDisco) {
      ultimoBitmapDoDisco = m.bitmap;
      ultimaLogicaDoDisco = m.logico;
      // ===================================================================
      // 2026-10-26 — ***O `#192`, DENTRO DA PROPRIA CURA. E era o defeito.***
      // ===================================================================
      // *A primeira versao desta porta comparava o tamanho, reclamava da CAPA,
      // e **nao tocava no CANVAS**.*
      //
      //     if (m.bitmap !== ultimoBitmapDoDisco) {
      //       aplicarORecorteDaCapa();       // <- a capa
      //       visualizadorCtx = c.getContext("2d");   // <- o ctx, mas nao o tamanho
      //     }
      //
      // ***Uma correccao que nao chega ao ponto de chamada nao e correccao.***
      // *A unica funcao que escreve `c.width` / `c.height` e'
      // `aplicarAsMedidasDoDisco` — e ela nao era chamada aqui.*
      //
      // -------------------------------------------------------------------
      // A MEDICAO QUE O PROVA, e ela e' limpa
      // -------------------------------------------------------------------
      // *Com a musica A TOCAR (o laco a correr, a `tela()` a ser chamada 30
      // vezes por segundo) e a caixa a ir de `300` a `378 px`:*
      //
      //     o disco ......... 300 -> 378 px
      //     a CAIXA do canvas 300 -> 378 px
      //     o BUFFER ........ ** 475x475 em TODOS **   <- nao mexeu
      //     o clip ......... ** 10797 car. em TODOS **  <- nao mexeu
      //
      // > ### ***"O `10797` e' o mesmo numero da sonda anterior. Se o recorte***
      // > ### ***estivesse a ser refeito com um tamanho novo, os caracteres***
      // > ### ***do `path` mudavam. Nao mudaram: *nao estava a ser refeito."***
      //
      // *E o `getContext` sem `width` nenhum era a pista: ele devolve o MESMO
      // contexto, porque o bitmap nao mudou.*
      // ===================================================================
      // *A ordem importa:* **o bitmap PRIMEIRO**, senao o recorte e' calculado
      // sobre um canvas que ainda tem o tamanho de ontem.
      aplicarAsMedidasDoDisco(m);
      try {
        // *O recorte e' geometrico e tem de acompanhar o mesmo tamanho.*
        aplicarORecorteDaCapa();
      } catch (e) {
        // *O `#107`: um `null` nao faz barulho — e isto corre a 30 fps.*
        motivoDoRecorte = String(e);
      }
      // *E o ctx PODE TER SIDO TROCADO por uma das linhas acima (o `getContext`
      // devolve um novo quando o bitmap muda de tamanho). **Devolvo o NOVO**,
      // senao o quadro desenhava no contexto morto.*
      if (visualizadorCanvas) {
        visualizadorCtx = visualizadorCanvas.getContext("2d") || visualizadorCtx;
      }
    }
    // =====================================================================
    // 2026-10-27 - ***A MEDIDA VINHA E O `tela()` DEITAVA-A FORA***
    // =====================================================================
    // *O `medidasDoDisco` mede o aro e devolve tudo:*
    //
    //     `{ logico, escala, bitmap, bitmapPorLogico, ladoDoAro, dom: aro }`
    //
    // ***E esta linha reconstruia o objecto com o que conhecia:***
    //
    //     `{ ctx, largura, altura }`
    //
    // *MEDIDO (`o-pulso-chega-ao-dom.mjs`): o `--pulso` nunca chegou ao DOM,
    // porque o `alvo.dom` era `undefined` — *o runtime testa `alvo.dom &&
    // alvo.dom.style`, e o primeiro era falso.*
    //
    // > ### ***"O `medidasDoDisco` mede o aro, e o `tela()` deita a medida
    // > ### fora ao reconstruir o alvo."***
    //
    // *E' a **quinta** vez nesta sessao: a `larguraFita`, o `tetoDoHalo`, o
    // `comprimentoMaximo`, o `r0` — *e agora o transporte do alvo.*
    // **Um dado, dois sitios, e eu a corrigir um.**
    // =====================================================================
    return {
      ctx: visualizadorCtx,
      largura: m.logico,
      altura: m.logico,
      // ***O lado do ARO*** - *o `desenhar` precisa dele para o `r0` e o `clip`.*
      ladoDoAro: m.ladoDoAro ?? null,
      // ***O ELEMENTO*** - *o runtime escreve `--pulso` no `style`.*
      dom: m.dom ?? null,
    };
  },
  // *Sem o no pendurado, o `umQuadro` devolve `null` e nada e desenhado.*
  //
  // =========================================================================
  // 2026-10-26 — ***A FONTE ENTREGA AS BANDAS, E LE' UMA VEZ SO'***
  // =========================================================================
  // ***O `umQuadro` pede `bandas()` a cada quadro*** — *e e' AQUI que os bytes
  // sao lidos do `AnalyserNode` e agrupados nas 48 bandas logaritmicas.*
  //
  // ***Uma leitura por quadro, e nao duas.*** *Se o `umQuadro` lesse as bandas
  // e o campo fluido lesse os bytes, haveria dois `getByteFrequencyData` por
  // quadro — e o segundo devolveria o quadro SEGUINTE, com o anel e o fundo
  // desenhados de dois instantes diferentes.*
  //
  // > ### ***"Dois leitores do mesmo `AnalyserNode` nao veem o mesmo quadro:***
  // > ### ***um deles ve o futuro."***
  //
  // *E `bandas()` guarda o ultimo quadro lido* — *e' o que o campo fluido
  // consome, sem uma segunda leitura.*
  // =========================================================================
  fonte: () => {
    if (!pendurarOVisualizadorNoGrafo()) return null;
    const no = visualizadorNo;
    if (!no) return null;
    // *Uma so' leitura por quadro — e o resultado fica no no', para o campo.*
    const bandas = lerAsBandas(no);
    return { analisador: no.analisador, bytes: no.bytes, bandas };
  },
  // O `#1322` — *a COR do desenho vem da CAPA, e nao de um branco fixo*
  // =========================================================================
  // ***E o pedido dele, com as palavras dele, na foto 6:***
  //
  // > ### ***"os nossos tão **bem feios**… *os do switify era **bem mais lindos**"***
  //
  // ***E o `swiftify` diz de onde vem a cor:***
  //
  //     `ImmersiveNowPlaying.qml` L170 ... `squiggleColor: ** PlayerStyle.primary **`
  //     `SpectrumStyle.h` L96-98 ......... «the cover's extracted colours, ** or the
  //                                        selected theme when no cover palette is
  //                                        available **»
  //
  // > ### ***"E o `#1318`: *o recurso **já existe** aqui — *o `campoCores`
  // > ### (`L7743`): *`lerAsCoresDaCapa() ?? [paleta neutra]`, *com o
  // > ### `try/catch` para a **capa de outro domínio**."***
  //
  // ***E a cor e a PRIMEIRA das cinco*** *— *os cantos e o centro (`L7715`).*
  // *As cinco vivem no `campoCores`, *lidas **uma vez por faixa** (`L7741`) —
  // *e por isso nao pestanejam com a capa a rodar.*
  //
  // ***E `null` quando nao ha nada:*** *o `runtime` cai no branco de antes —
  // *e a prova negativa e a dele (`L7721`): *«capa de outro dominio: nao ha
  // pixels para ler».*
  //
  // -------------------------------------------------------------------------
  // 2026-10-25 — MAS NAO DEVOLVIA `null`: DEVOLVIA CINZENTO
  // -------------------------------------------------------------------------
  // ***O operador:*** *«tem uma onda cinza em volta que esta atrapalhando o que
  // estamos tentando copiar do swiftify»* — *e depois:* *«algumas cores de capas
  // nao vao funcionar com o thema que esta aplicado no app entao as vezes nao da
  // pra ver».*
  //
  // ***E a causa estava aqui, em 6 linhas:*** *quando o `getImageData` falha (capa
  // de outro dominio, sem CORS), o `campoCores` recebe a **paleta neutra**
  // (`L8928`) — `[30, 30, 40]` — e esta funcao a devolvia como `rgb(30, 30, 40)`,
  // que e' uma cor **valida e cinzenta**. *O `runtime` faz
  // `corDaCapa?.() ?? 'rgba(255,255,255,1)'` — **e como nunca era `null`, o
  // branco de recurso nunca chegava a entrar.***
  //
  // > ### ***"O comentario dizia «`null` quando nao ha nada». O codigo devolvia
  // > ### uma cor — e por isso o anel era cinzento e nao o `--brand` do tema."***
  //
  // **E o `SpectrumStyle.h` deles diz o que fazer** (`L96-98`): «*the cover's
  // extracted colours, **or the selected theme when no cover palette is
  // available***». *A paleta neutra **e'** «no cover palette available» — logo
  // devolve `null`, e o `runtime` usa o tema.*
  // =========================================================================
  corDaCapa: () => {
    const c = campoCores?.[0];
    if (!Array.isArray(c) || c.length < 3) return null;
    const [r, g, b] = c;
    if (![r, g, b].every((v) => Number.isFinite(v))) return null;
    // ***A MARCA DA FALHA:*** *`[30, 30, 40]` e' a paleta neutra de `L8928`,
    // e nao uma cor que alguma capa tenha dado.* **Nao e' uma cor: e' um aviso.**
    if (Math.round(r) === 30 && Math.round(g) === 30 && Math.round(b) === 40) return null;
    return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
  },
});

// ===========================================================================
// O `(10)` DO OPERADOR — e a ORDEM que faltava
// ===========================================================================
// ***MEDIDO em 22/10/2026, com um CONTADOR nas operacoes de desenho:***
//
//     o som .............. a tocar (currentTime 166 -> 170, readyState 4)
//     o visualizador ..... ligado
//     a vitrine .......... aberta
//     o canvas ........... 464x464, `display: block`
//     as tres condicoes .. ** as tres verdadeiras **
//     e os quadros ....... ** 0 ** em ** 6 segundos **
//
// ***E o `temNo` e o `motivo` estavam os dois vazios*** - *logo o `fonte()`
// nunca foi chamado, logo o `umQuadro` nunca correu, logo **o laco nunca arrancou**.*
//
// ---------------------------------------------------------------------------
// E A CAUSA ESTA NUMA LINHA, com o `?.` a esconder
// ---------------------------------------------------------------------------
//     L6605  function aplicarOVisualizador() { ... ** visualizador?.sincronizar() **; }
//     L6934  const visualizador = criarVisualizador({ ... });
//
// > ### ***"O `sincronizar()` — *quem faz o `laco.comecar()` — vive no
// > ### `aplicarOVisualizador`… *e o `visualizador` nasce 300 linhas DEPOIS."***
//
// ***E o `?.` faz a chamada **não acontecer** em vez de rebentar:***
// *no arranque, e em qualquer clique antes de a variavel existir, o `sincronizar`
// e simplesmente saltado.*
//
// > ### ***"E o `aplicarOVisualizador()` e o **unico** sinal do ligar/desligar.***
// > ### *Logo o laco nunca arranca — *e o anel fica vazio para sempre.*"***
//
// ---------------------------------------------------------------------------
// E E O MESMO `const` USADO ANTES DE NASCER que o `discoToggle` de hoje
// ---------------------------------------------------------------------------
// ***Duas vezes no mesmo dia, e as duas escondidas pelo `?.`:***
// *uma deu `ReferenceError`; *esta deu silencio.*
//
// > ### ***"O `?.` transforma um erro de ordem numa funcionalidade ausente —
// > ### *e uma funcionalidade ausente nao faz barulho."***
//
// ***A correcao: o arranque do laco passa a ser explicito, AQUI, depois de o
// `visualizador` existir.*** *E o `aplicarOVisualizador` continua a chama-lo
// quando ele ja existe — *para o ligar/desligar continuar a funcionar.*
// =======================================================================
visualizador.sincronizar();

// ===========================================================================
// O QUE O PAINEL DAS PREFERENCIAS PRECISA — e por que sao QUATRO funcoes
// ===========================================================================
// ***O operador procurou o disco e o equalizador NAS PREFERENCIAS, e nao os
// achou.*** *E ele disse:*
//
// > ***"NAO ESTOU VENDO A OPCAO DE ESCOLHER GIRAR OU DESGIRAR O DISCO E O
// > EQUALIZADOR TBM NAO TA LA"***
//
// ***E a regra que isto me deu:***
//
// > ### ***"Se o utilizador procura no sitio logico e nao encontra, nao existe."***
//
// ---------------------------------------------------------------------------
// E POR QUE **QUATRO FUNCOES**, e nao um `localStorage.setItem` no painel
// ---------------------------------------------------------------------------
// ***O `modoDoDisco` e o `visualizadorEstado` sao variaveis DE MODULO.***
// *Escrever o `localStorage` por fora deixaria a variavel em memoria com o
// valor antigo — *e o proximo clique no dock saltaria para o modo errado.*
//
// > ***"Dois escritores para o mesmo estado e uma divergencia a espera de
// > acontecer."*** *Foi o que o `--sobre-marca` me mostrou hoje, e nao repito.*
//
// ***Entao o painel NAO escreve: ele PEDE.*** *E quem muda o estado e quem já
// mudava — *`aplicarOModoDoDisco` e `aplicarOVisualizador`.*
//
// ---------------------------------------------------------------------------
// E O **EFECTIVO** E DIFERENTE DO **ESCOLHIDO**
// ---------------------------------------------------------------------------
// ***O estilo `circular` obriga o disco a ser `redondo`*** *(o `discoEfetivo`).*
//
// > ***E o painel tem de DIZER isso:*** *mostrar «quadrado» enquanto a tela
// > mostra redondo seria o painel a mentir.*
// ===========================================================================
/** **Le o disco**: o que a pessoa escolheu, e o que esta mesmo na tela. */
globalThis.lerODisco = () => ({
  escolhido: modoDoDisco,
  // **O efectivo sai do `body`** - *e a unica coisa que o CSS le.*
  efetivo: document.body.dataset.disco || modoDoDisco,
  // ***E `forcado` diz se o equalizador esta a mandar no disco.***
  forcado: (document.body.dataset.disco || modoDoDisco) !== modoDoDisco,
});

/** **Muda o disco** — *valida, muda a variavel de modulo, e aplica.* */
globalThis.definirODisco = (modo) => {
  if (!MODOS_DO_DISCO.includes(modo)) return false;
  modoDoDisco = modo;
  aplicarOModoDoDisco();
  return true;
};

/** **Le o equalizador** — *os quatro campos, e os rotulos para a tela.* */
globalThis.lerOEqualizador = () => ({
  ...visualizadorEstado,
  // **E o efectivo**, para o painel poder dizer que o disco foi forçado.
  discoForcado: (document.body.dataset.disco || modoDoDisco) !== modoDoDisco,
  // =========================================================================
  // 2026-10-26 — ***E A GAMA VAI JUNTO, porque o painel estava a inventa-la***
  // =========================================================================
  // ***O defeito, MEDIDO nas duas pontas:***
  //
  //     index.html `L1126` .... `<input type="range" min="0.4" max="2.4">`
  //     visualizador.mjs ...... `SENSIBILIDADE_MIN = 0.5`, `MAX = 2.0`
  //
  // ***O slider deixava arrastar ate' `240%`. E o `prenderSensibilidade`
  // cortava-o para `200%` EM SILENCIO.*** *Nos ultimos `20%` do curso o polegar
  // mexia-se e **nada mudava** — *e o `0,4` do inicio era cortado para `0,5`,
  // pelo que o primeiro passo tambem nao fazia nada.*
  //
  // > ### ***"Um controle que se move e nao muda nada ensina o utilizador a nao
  // > ### confiar nos controles."***
  //
  // *E o comentario do proprio modulo ja' dizia a coisa certa —* *foi so' a
  // `L401` do `visualizador.mjs`:*
  //
  //     /** Prende a sensibilidade entre `0.5x` e `2x` — *o slider nao tem como
  //      * sair daqui.* */
  //
  // ***Verdadeiro sobre a funcao. Falso sobre a app.*** *O `min`/`max` do
  // `<input>` nunca passou por ela.* *Duas fontes para o mesmo dado (`#301`), e
  // a que mandava no desenho nao era a que desenhava o controle.*
  //
  // -------------------------------------------------------------------------
  // A CURA — o painel passa a LER a gama, em vez de a ter escrita
  // -------------------------------------------------------------------------
  // *Uma fonte, e e' a que aplica a matematica.* *O `qol-ui` escreve estes tres
  // atributos no `<input>`, e o HTML deixa de os declarar.*
  // =========================================================================
  gamaDaSensibilidade: {
    min: SENSIBILIDADE_MIN,
    max: SENSIBILIDADE_MAX,
    step: PASSO_DA_SENSIBILIDADE,
  },
  // =========================================================================
  // 2026-10-26 — ***§12.6: E O PRESET VAI JUNTO — DERIVADO, E NAO GUARDADO***
  // =========================================================================
  // ***A pergunta que isto responde e' do painel:*** *«que preset esta'
  // escolhido?»* — *e a resposta **nao esta' em sitio nenhum**, porque o preset
  // nao e' um campo do estado.
  //
  // > ### ***"O preset e' um ATALHO que escreve os cinco, e nunca um sexto***
  // > ### ***que possa contradizer os outros cinco (`#301`)."***
  //
  // *O objeto `{ preset: 'Suave', sensibilidade: 1.9 }` era possivel enquanto o
  // preset fosse guardado:* *o painel escrevia **«Suave»**, o anel desenhava
  // **190%**, e nenhum dos dois estava errado.*
  //
  // *Agora o painel **pergunta** em vez de se lembrar:* *o `presetDe()` compara
  // os numeros com os quatro conjuntos e devolve o nome — *ou `null`, que o
  // painel mostra como «Personalizado».*
  //
  // ***E e' por isso que este campo nao se grava:*** *ele e' calculado no
  // momento da leitura, a partir do que esta' mesmo no estado.* *Se o
  // `localStorage` tiver um `preset` antigo, ele **nao passa** — *e o teste
  // `os-quatro-presets.test.js` prova-o.*
  // =======================================================================
  presetAtual: presetDe(visualizadorEstado),
});

/** **Muda um campo do equalizador** — *e o resto fica como esta.* */
globalThis.definirOEqualizador = (mudanca) => {
  if (!mudanca || typeof mudanca !== "object") return false;
  visualizadorEstado = { ...visualizadorEstado, ...mudanca };
  aplicarOVisualizador();
  return true;
};

// ===========================================================================
// ***§12.6 — E O PRESET E' UM CLIQUE QUE ESCREVE OS QUATRO CAMPOS***
// ===========================================================================
// ***O painel nao sabe o que e' «Suave»*** *— *ele sabe o **nome**, e pede ao
// app para o aplicar.* *E' o molde do `definirODisco`: **um dono do estado**, e
// os outros **delegam** (`index.html` L683).
//
// > ### ***"Se o `qol-ui` tivesse a tabela dos presets, os numeros estariam***
// > ### ***escritos em dois sitios — *e o dia em que um mudasse, o painel***
// > ### ***chamava-lhe «Suave» e o anel desenhava outra coisa."***
//
// *Por isso o painel manda o **nome**, e o `PRESETS` — *que vive no modulo que
// aplica a matematica* — *e' quem diz os valores.*
//
// ***E a sensibilidade tem um cuidado proprio:*** *o `PRESETS` guarda `0.7`
// como **numero**, e o `prenderSensibilidade` prende-o entre `0.5` e `2.0`.* *O
// preset passa pela **mesma** porta que o slider — *nao ha' caminho de fuga.*
// ===========================================================================
globalThis.definirOPreset = (nome) => {
  const alvo = PRESETS_DO_VISUALIZADOR?.[nome];
  // *Um nome que nao existe nao muda nada.* *E nao cai no padrao em silencio:*
  // *um clique que nao faz nada **e' visivel**, *um clique que faz outra coisa
  // **nao e'**.*
  if (!alvo) return false;
  return globalThis.definirOEqualizador({ ...alvo });
};

/** **Le o preset atual** — *derivado dos numeros, e nunca guardado.* */
globalThis.lerOPreset = () => presetDe(visualizadorEstado);

// ===========================================================================
// ***§12.6 — E A LISTA, PARA O PAINEL PODER DESENHAR OS BOTOES***
// ===========================================================================
// *O `qol-ui` nao importa este modulo* — *ele fala com o app pelo `globalThis`,
// como faz com o `lerODisco` e o `lerOEqualizador`.*
//
// ***E e' por isso que a lista tem de sair daqui:*** *o painel precisa de saber
// *quais* sao os presets e *como se chamam por extenso* — *e nenhuma das duas
// coisas pode viver escrita a mao no HTML, senao volta a haver duas fontes
// (`#301`) no dia em que um preset mudar de nome.*
//
// *A lista publica-se **uma vez**, no arranque: ela e' congelada no modulo e
// nao muda em execucao.*
// ===========================================================================
globalThis.NOMES_DE_PRESET_DO_VISUALIZADOR = NOMES_DE_PRESET_DO_VISUALIZADOR;
globalThis.ROTULO_DO_PRESET_DO_VISUALIZADOR = ROTULO_DO_PRESET_DO_VISUALIZADOR;
globalThis.PRESET_DO_VISUALIZADOR_PADRAO = PRESET_DO_VISUALIZADOR_PADRAO;
// ***E os VALORES tambem*** *— *e isto nao e' simetria decorativa.*
//
// > ### ***"Quem so' tem a lista dos nomes tem uma lista de botoes que nao***
// > ### ***sabe o que fazem — *e para os verificar teria de escrever os***
// > ### ***numeros a mao, *que e' exactamente a segunda fonte a evitar."***
//
// *E' o caso da sonda: ela clica nos botoes e confere o **resultado**. Sem os
// valores publicados, a unica forma de conferir era repetir `0.7`, `1.2`, `1.8`
// e `1.4` na sonda — *e no dia em que um mudasse, a sonda passava a medir os
// numeros dela propria.*
globalThis.PRESETS_DO_VISUALIZADOR = PRESETS_DO_VISUALIZADOR;

// ===========================================================================
// 2026-10-28 — SO' O BOTAO QUE EXISTE, e os quatro que nao existiam
// ===========================================================================
// *Aqui estavam os `click` de `vtrVisualEstilo`, `vtrVisualForma`,
// `vtrVisualModo` e `vtrVisualSensibilidade`.*
//
// ***As declaracoes ja' tinham saido — e estes cinco blocos passavam a dar
// `ReferenceError` no arranque do modulo.*** *A suite passou porque nenhum teste
// os corre: *o defeito apareceria ao abrir a app, não antes.*
//
// ***E' a regra do `ponytail` no seu ponto mais pratico:*** *«finish every part
// the task needs, including the callers your change breaks».*
//
// ***O que muda para o utilizador: nada.*** *Os quatro botoes nao existem no
// `index.html` desde que a vitrine foi refeita (`index.html:929-943`), logo
// estes `click` nunca dispararam. O `vtrVisualLigar` — *esse existe e fica.*
// ===========================================================================
// **O botao que existe.** *Liga e desliga, e persiste.*
vtrVisualLigar?.addEventListener("click", () => {
  visualizadorEstado = { ...visualizadorEstado, ligado: !visualizadorEstado.ligado };
  aplicarOVisualizador();
});

// **E quando a musica toca ou pausa, o laco liga ou para.**
// ===========================================================================
// 2026-10-25 — O GRAFO TEM DE SER PENDURADO **AQUI**, E NAO DENTRO DO DESENHO
// ===========================================================================
// ***O defeito, e ele era um CICLO FECHADO:*** *o `fonte:` do runtime
// (`L9044`) chama `pendurarOVisualizadorNoGrafo()` — *mas o `fonte` so' e'
// pedido **dentro** do `umQuadro`, e o `umQuadro` so' corre se
// `deveRodar()` for verdadeiro.* **E o `deveRodar` exige:**
//
//     `pref.ligado && estaVisivel && estaTocando`
//     e o `estaTocando` e' `!audio.paused && !audio.ended`
//
// > ### ***"Sem `play` nao ha' `AnalyserNode`; sem `AnalyserNode` nao ha'
// > ### desenho; e o desenho era o que pedia o `AnalyserNode`."***
//
// ***E a app ja' nos dizia, por diagnostico proprio:***
//
//     `R.visualizador()` ... `{ temNo: false, temContextoProprio: false, motivo: null }`
//
// ***`motivo: null` e' a prova de que nao houve FALHA — houve **ausencia de
// tentativa**.*** *Se o `createMediaElementSource` tivesse rebentado, o
// `L8894` teria gravado a razao.*
//
// **Agora o grafo e' pendurado no `play`, ANTES de o laco pedir a fonte.**
// *E o `pause` nao o desliga: o `AnalyserNode` fica, e os bytes e' que ficam a
// zero — que e' o que faz as barras assentarem em vez de desaparecerem.*
// ===========================================================================
audio.addEventListener("loadstart", () => {
  if (isYouTubeTrack() || isSpotifyTrack()) return;
  audioAguardandoStream = true;
  atualizarSpotlightTocando();
});
audio.addEventListener("playing", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
});
audio.addEventListener("emptied", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
});
audio.addEventListener("play", () => {
  pendurarOVisualizadorNoGrafo();
  visualizador.sincronizar();
  if (vitrine?.estaAberta?.() && !document.hidden) {
    ligarOCampoFluido();
    if (vtrEstudioCard && !vtrEstudioCard.hidden) iniciarLoopEstudioVitrine();
  }
});
audio.addEventListener("pause", () => {
  visualizador.sincronizar();
  desligarOCampoFluido();
  pararLoopEstudioVitrine();
});
audio.addEventListener("ended", () => {
  visualizador.sincronizar();
  desligarOCampoFluido();
  pararLoopEstudioVitrine();
});
// **E quando a janela volta**, ele recalcula o tamanho do canvas.
globalThis.addEventListener?.("resize", () => {
  if (visualizadorEstado.ligado) aplicarOVisualizador();
  // **E o recorte da capa — o `path()` depende do tamanho** *(`caminhoDaCapa`).*
  aplicarORecorteDaCapa();
});
// **E no boot**, para a preferencia salva valer desde a primeira tela.
aplicarOVisualizador();

// ===========================================================================
// O BOTAO DA VITRINE NO DOCK — e ele NAO TINHA CLIQUE
// ===========================================================================
// **MEDIDO em 22/10/2026, com o CDP, e foi o `0x0` do visualizador que levou ate
// aqui:**
//
//     #vitrine-toggle       rect=**44x44**   disabled=false
//                           aria-label="Abrir a vitrine"
//
//     o clique:  hidden: true -> **true**      <<< NAO MUDOU
//
// > ***O botao esta NA TELA, mede `44x44`, tem `aria-label` certo — e clicar
// > nele NAO FAZ NADA.***
//
// **A causa:** *o `#vitrine-toggle` so era alcancado pelo **atalho `V`**
// (`L5614`, no `keydown`).* ***Nao havia `addEventListener("click")` em lugar
// nenhum.***
//
// ***E o comentario do atalho dizia, sem perceber o problema:*** *"o botao tinha
// **so** `aria-label`. **Servia ao leitor de tela**"* — *e a `V` era "o atalho
// que faltava".*
//
// > ***Mas o botao **esta na tela** — e um botao visivel que nao responde e PIOR
// > que um botao ausente:*** *a pessoa clica, nada acontece, e ela conclui que o
// > app esta quebrado.*
//
// **A correcao: uma funcao so, usada pelo atalho E pelo clique** — *para os dois
// nao divergirem, que e o defeito classico de ter dois caminhos.*
// ===========================================================================
// ===========================================================================
// 2026-10-25 — FECHAR O PAINEL «AJUSTAR», por uma porta so'
// ===========================================================================
// ***O operador pediu botao E atalho.*** *O botao e o `A` (dentro da vitrine)
// delegam ambos ao `#vtr-visual-painel`, que e' o dono do `hidden` e do
// `aria-expanded` (`qol-ui.mjs:540-553`).*
//
// **Esta funcao e' para o `Esc`:** *ele nao pode "clicar" o botao sem mais — so'
// deve consumir a tecla se houver mesmo um painel aberto, senao o `Esc` deixaria
// de fazer o que fazia.*
//
// Devolve `true` quando fechou alguma coisa. **E fecha pelo botao**, para o
// `aria-expanded` ficar certo sem uma segunda regra.
function fecharOPainelDeAjustes() {
  if (typeof fecharEstudioDaVitrine === "function" && fecharEstudioDaVitrine()) return true;
  const painel = byId("vtr-visual-ajustes");
  if (!painel || painel.hidden) return false;
  byId("vtr-visual-painel")?.click();
  return true;
}

function alternarAVitrine() {  if (!vitrine) return;
  if (vitrine.estaAberta()) {
    if (typeof fecharEstudioDaVitrine === "function") fecharEstudioDaVitrine();
    vitrine.fechar();
  } else vitrine.abrir();
  invalidarMedidasDoDisco();
  invalidarDimensoesWaveform();
  // **E o `aria-pressed` reflete o estado**, para o leitor de tela saber.
  vitrineToggle?.setAttribute("aria-pressed", vitrine.estaAberta() ? "true" : "false");
  // **E os controles da vitrine se alinham com os do dock** - *senao ela abriria
  // com o `shuffle` dizendo "desligado" enquanto ele esta ligado.*
  espelharOsControlesNaVitrine();
  // =========================================================================
  // 2026-10-25 — E O RECORTE DA CAPA, **DEPOIS** DE TUDO O RESTO
  // =========================================================================
  // ***A guarda `lado < 40` do `aplicarORecorteDaCapa` recusa um `path` de `0x0`***
  // *— e no arranque a vitrine esta' `hidden`, logo a capa mede `0` e o recorte
  // nunca era aplicado.*
  //
  // ***Mas havia uma CORRIDA, e ela apareceu intermitente:***
  //
  //     1.a medicao ... `clipPath_len: 10799`  (o recorte aplicado)
  //     2.a medicao ... `clipPath_len: 4`      ("none")
  //
  // **A causa:** *o `aplicarOVisualizador()` — que sobrepoe o `dataset.disco` com
  // o EFETIVO — corre **no fim** deste handler, no `sincronizar()`.* **O `rAF`
  // do recorte chegava antes, lia `dataset.disco` ainda por decidir, e saia
  // pelo `return`.**
  //
  // > ### ***"Ordem de execucao nao e' detalhe: o recorte le o `dataset`, e o
  // > ### `dataset` so' fica certo depois do `sincronizar`."***
  //
  // **Agora o recorte corre no `rAF` **e** num `setTimeout` de `120 ms`** —
  // *o `rAF` para o caso normal, e o `setTimeout` como rede para quando o
  // `sincronizar` ainda nao correu.* **Os dois sao idempotentes.**
  // =========================================================================
  const reporORecorte = () => aplicarORecorteDaCapa();
  globalThis.requestAnimationFrame?.(reporORecorte);
  globalThis.setTimeout?.(reporORecorte, 120);
  // =========================================================================
  // O `(10)` DO OPERADOR — e a UNICA das tres condicoes que nao avisava ninguem
  // =========================================================================
  // ***A sentenca, do proprio `visualizador-runtime.mjs` L255:***
  //
  //     "**Chame quando a preferencia, a visibilidade ou a reproducao mudarem.**"
  //
  // -------------------------------------------------------------------------
  // E EU MEDI AS TRES, e a visibilidade nao avisava
  // -------------------------------------------------------------------------
  //
  //     o `<audio>` da `play` ..... ** avisa ** (L7082)
  //     o `<audio>` da `pause` .... ** avisa ** (L7083)
  //     o `<audio>` da `ended` .... ** avisa ** (L7084)
  //     o `#vtr-visual-ligar` .... ** avisa ** (aplicarOVisualizador, L6605)
  //     e a VITRINE abrir/fechar . ** NAO AVISAVA **     <<< esta linha
  //
  // -------------------------------------------------------------------------
  // E A PROVA, com um CONTADOR de operacoes de desenho (`sondas/chamo-o-sincronizar-a-mao.py`)
  // -------------------------------------------------------------------------
  //
  //     com a musica a tocar, a vitrine aberta e o visualizador ligado:
  //       os quadros ................. ** 0 **  em 6 segundos
  //       a coroa (tinta no canvas) .. ** 0 **
  //
  //     e depois de chamar o `sincronizar()` A MAO:
  //       os quadros ................. ** 27181 **
  //       a coroa .................... ** 5566 ** pixels com tinta
  //
  // > ### ***"O ANEL DESENHA. *O defeito era o GATILHO: *o laco ficava parado a
  // > ### espera de alguem que nunca o chamava — *e a vitrine e quem abre a
  // > ### ultima condicao."***
  //
  // ***E e por isso que o operador disse «na vitrine ainda nao vejo as opçoes de
  // aparecer o equalizador em volta do disco»:*** *ele abre a vitrine com a musica
  // ja a tocar, e o unico sinal que faltava era este.*
  // =======================================================================
  visualizador.sincronizar();
  // =========================================================================
  // E O CAMPO FLUIDO SO CORRE COM ELA ABERTA
  // =========================================================================
  // ***Abrir a vitrine liga o laco; fechar, desliga.***
  //
  // > ***Nao ha razao para gastar ciclos a desenhar um fundo que ninguem ve** —
  // > *e o `fBm` de `5` oitavas nao e barato.*
  //
  // ***E ele NAO depende do visualizador estar ligado:*** *o campo e o **fundo**,
  // *e o anel e o **desenho da capa** — *sao duas coisas, e o utilizador pode
  // *querer uma sem a outra.*
  //
  // > ***O que ele partilha e o `AnalyserNode`, e nao a preferencia.***
  // =========================================================================
  if (vitrine.estaAberta()) {
    // **A temperatura do campo arranca do relogio** - *para ele nao comecar
    // *sempre no mesmo desenho, o que se notaria ao abrir e fechar.*
    campoTempo = (performance.now() / 1000) % 3600;
    campoUltimoQuadro = 0;
    ligarOCampoFluido();
    pintarWaveforms();
    sincronizarAnimacaoDaBarraOndulada();
    agendarIdleCinemaVitrine();
  } else {
    desligarOCampoFluido();
    cancelarIdleCinemaVitrine();
    if (typeof fecharEstudioDaVitrine === "function") fecharEstudioDaVitrine();
    pintarWaveforms();
    sincronizarAnimacaoDaBarraOndulada();
  }
  // =========================================================================
  // E O \data-campo\ — que eu escrevi no CSS E ESQUECI DE POR AQUI
  // =========================================================================
  // **MEDIDO em 22/10/2026, com a vitrine aberta e o campo a pintar:**
  //
  //     o canvas: 64x64  (o buffer)
  //     pixels com cor .. **4096** de 4096       <<< esta a pintar!
  //     cores DISTINTAS . **1388**
  //
  //     MAS:
  //     o canvas: display=**none**               <<< e invisivel
  //     body.dataset.campo = **(vazio)**
  //
  // ***E o CSS dizia:***
  //
  //     body:not([data-campo="ligado"]) .vitrine-campo { display: none; }
  //
  // > ***Eu escrevi a fechadura, e nao fiz a chave.***
  // >
  // > ***A regra estava no styles.css, e o gatilho nunca acontecia** — *e o
  // > campo pintava 4096 pixels para um canvas \display: none\.*
  //
  // ***E a familia disto ja e conhecida:*** *o \fill: rgb(0,0,0)\ que ninguem
  // *sobrepunha; o \?v=\ que ninguem subia; e agora a guarda sem o \data-\.*
  //
  // > ### ***"Uma regra escrita num sitio, e o gatilho noutro que nunca acontece."***
  //
  // **E o \data-\ fica ao lado dos outros dois** — *o \data-visualizador\ e o
  // *\data-disco\, que ja vivem no \body\ e ja seguem a vitrine.*
  // =========================================================================
  document.body.dataset.campo = vitrine.estaAberta() ? "ligado" : "desligado";
}
vitrineToggle?.addEventListener("click", () => {
  if (miniPlayerEnabled) {
    void toggleMiniPlayer(false, { abrirVitrineAoSair: true });
    return;
  }
  alternarAVitrine();
});

// ===========================================================================
// AS QoL DO CELULAR — long-press, «...» e tocar no mini-player
// ===========================================================================
// ***O modulo `qol-celular.mjs` faz tres coisas, e este ponto e' o unico
// sitio onde ele e' ligado.***
//
//   1. **tocar no mini-player abre a vitrine** — *como o Spotify*
//   2. **apertar e segurar (500 ms) numa faixa/album abre o menu** —
//      *o equivalente ao botao direito do rato*
//   3. **um botao «...» em cada item** — *a descoberta visivel do gesto*
//
// *`abrirMenu` fica `undefined` de proposito:* *o modulo dispara um evento
// `roquetify:menu-de-contexto` que sobe pelo DOM, e quem souber montar o menu
// escuta-o.* *Se ninguem escutar, nada acontece — *e nao um menu vazio.*
const desligarQoL = ligarQoLDoCelular({
  playerDock,
  abrirVitrine: alternarAVitrine,
  fecharVitrine: () => {
    if (vitrine?.estaAberta?.()) alternarAVitrine();
  },
  proximaFaixa: () => playAdjacent(1),
  faixaAnterior: () => irParaFaixaAnteriorOuReiniciar(),
  adicionarAFila: ({ id }) => {
    const item = itensPorId.get(id) ?? null;
    if (!item) return;
    addTrackToQueue(item);
    notify(`${item.name} foi adicionada à fila.`);
  },
  // ***O MENU JA' EXISTE.*** *O `openTrackMenu(event, item)` monta dez accoes
  // e e' o mesmo que o botao direito abre no PC (`L4212`, `L4358`).*
  //
  // *Aqui embala-se um `event` com o `clientX/clientY` do dedo, para o menu
  // nascer onde o operador tocou — *o `openTrackMenu` le os dois.*
  abrirMenu: ({ id }, x, y) => {
    const item = itensPorId.get(id) ?? null;
    if (!item) return;
    const evento = { clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} };
    openTrackMenu(evento, item);
  },
});
// *Para testes e para o HMR: pendura-se no `window` sem poluir o global.*
if (typeof window !== "undefined") window.__roquetifyDesligarQoL = desligarQoL;

// ===========================================================================
// ***A FUNCAO DE BAIXAR AS MUSICAS -- no APK.***
// ===========================================================================
// *MEDIDO: no APK o botao «baixar» dizia «baixado» e **nao gravava ficheiro**.*
//
//     const ponte = globalThis.roquetifyDesktop;
//     if (!ponte?.salvarDownload) return null;   // <<< saia aqui
//
// *O `roquetifyDesktop` e' a ponte do **Electron** (preload.cjs, que grava em
// `~/Downloads` do PC).* *No APK ela nao existe.*
//
// ---------------------------------------------------------------------------
// COMO FUNCIONA AGORA
// ---------------------------------------------------------------------------
// ***O `app.js` nao fala com o Java — fala com uma ROTA do servidor local:***
//
//     GET /api/download?videoId=XYZ&titulo=...&artista=...
//     ->  {"ok":true,"caminho":"content://media/external/downloads/114"}
//
// *E o Java (dentro do APK) que faz o trabalho:*
//   1. pede o audio ao proprio proxy, **bloco a bloco** (o `proxyAudio` fecha
//      o `Range` em 512 KB — *um `GET` simples recebia so' o primeiro bloco e
//      o `.m4a` saia cortado*);
//   2. escreve em `Downloads/Roquetify/` pelo `MediaStore` — *sem permissao
//      nenhuma no Android 10+*.
//
// ***Porque nao se passam os bytes pelo `JavascriptInterface`:*** *ele nao
// passa binario; base64 inflaria 33% e faria uma copia de 4 MB em memoria —
// *e o WebView morria por memoria.*
//
// ---------------------------------------------------------------------------
// O QUE ISTO SUBSTITUI
// ---------------------------------------------------------------------------
// *O shim anterior chamava `window.RoquetifyDownload.salvar(...)` (a ponte
// Java).* *A rota HTTP faz o mesmo **e pode ser testada por `curl`**, sem
// depender do WebView.*
//
// *So' se cria o `roquetifyDesktop` **quando a rota responde** — *no browser
// normal ela nao existe, e o download continua a nao aparecer.*
if (typeof window !== "undefined" && !globalThis.roquetifyDesktop) {
  const temPonteNativaDownload = () =>
    typeof window.RoquetifyDownload?.iniciarDownload === "function"
    && typeof window.RoquetifyDownload?.estadoDownload === "function";
  const temPonteNativaGeral = () =>
    typeof window.RoquetifyNativo === "object" && window.RoquetifyNativo !== null;

  const podeBaixarNoApk = async () => {
    if (temPonteNativaDownload() || temPonteNativaGeral()) return true;
    try {
      const r = await fetch("/api/ping", { cache: "no-store" });
      if (!r.ok) return false;
      const j = await r.json();
      return Boolean(j && j.servidor === "local");
    } catch {
      return false;
    }
  };

  globalThis.roquetifyDesktop = {
    /**
     * *Grava a faixa em `Downloads/Roquetify/`.*
     *
     * *A assinatura e' a **mesma** da ponte do Electron:*
     * `{ titulo, artista, formato, ... } -> { ok, nome | erro }`.*
     * *No APK usa a ponte assincrona nativa (`RoquetifyDownload.iniciarDownload` +
     * `estadoDownload` com MediaStore + LAME MP3 + ID3v2.4), com fallback em
     * `/api/download` quando a ponte nativa nao esta presente.*
     */
    salvarDownload: async (pedido = {}) => {
      // *O `videoId` sai do `id` (`ytmusic:XYZ`) ou do `url` da faixa.*
      let videoId = String(pedido.videoId ?? "");
      if (!videoId && typeof pedido.url === "string") {
        const m = /[?&]videoId=([\w-]{6,})/.exec(pedido.url);
        if (m) videoId = m[1];
      }
      if (!videoId) {
        const m = /^ytmusic:([\w-]{6,})$/.exec(String(pedido.id ?? ""));
        if (m) videoId = m[1];
      }
      if (!videoId) {
        return { ok: false, erro: "Sem videoId — esta faixa nao vem do YouTube Music." };
      }

      const titulo = String(pedido.titulo ?? "");
      const artista = String(pedido.artista ?? "");
      const album = String(pedido.album ?? "");
      const ano = String(pedido.ano ?? "");
      const formato = String(pedido.formato ?? "m4a").toLowerCase();

      if (temPonteNativaDownload()) {
        try {
          const jobId = window.RoquetifyDownload.iniciarDownload(
            window.location.origin,
            videoId,
            titulo,
            artista,
            album,
            ano,
            formato
          );
          if (!jobId) {
            return { ok: false, erro: "Não foi possível iniciar o download nativo." };
          }
          const inicio = Date.now();
          const limiteMs = 180_000;
          while (Date.now() - inicio < limiteMs) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            const bruto = window.RoquetifyDownload.estadoDownload(jobId);
            if (!bruto) continue;
            let j = null;
            try { j = typeof bruto === "string" ? JSON.parse(bruto) : bruto; } catch { j = null; }
            if (!j || j.pendente === true) continue;
            if (!j.ok) {
              return { ok: false, erro: j.erro ?? "Falha ao gravar o áudio no dispositivo." };
            }
            const formatoFinal = String(j.formato ?? formato ?? "m4a").toLowerCase();
            const artistaTxt = artista.trim();
            const tituloTxt = titulo.trim() || "faixa";
            const nomeVisivel = String(j.nome || ((artistaTxt ? artistaTxt + " - " + tituloTxt : tituloTxt) + "." + formatoFinal));
            return {
              ok: true,
              nome: nomeVisivel,
              caminho: j.caminho ?? null,
              formato: formatoFinal,
              bytes: Number(j.bytes) || 0,
              pasta: "Downloads/Roquetify/",
            };
          }
          return { ok: false, erro: "Tempo limite excedido ao aguardar o download nativo." };
        } catch (e) {
          return { ok: false, erro: String(e?.message ?? e) };
        }
      }

      const params = new URLSearchParams({
        videoId,
        titulo,
        artista,
        album,
        ext: formato,
      });
      try {
        const r = await fetch(`/api/download?${params}`, { cache: "no-store" });
        const j = await r.json().catch(() => null);
        if (!j || !j.ok) {
          return { ok: false, erro: j?.erro ?? `o servidor respondeu HTTP ${r.status}` };
        }
        const formatoFinal = String(j.formato ?? params.get("ext") ?? "m4a").toLowerCase();
        const artistaTxt = artista.trim();
        const tituloTxt = titulo.trim() || "faixa";
        const nomeVisivel = String(j.nome || ((artistaTxt ? artistaTxt + " - " + tituloTxt : tituloTxt) + "." + formatoFinal));
        return {
          ok: true,
          nome: nomeVisivel,
          formato: formatoFinal,
          pasta: "Downloads/Roquetify/",
          caminho: j.caminho ?? null,
          bytes: Number(j.bytes) || 0,
        };
      } catch (e) {
        return { ok: false, erro: String(e?.message ?? e) };
      }
    },

    /** *A pasta dos downloads — *no APK nao ha' gestor de ficheiros garantido.* */
    abrirPastaDownloads: async () => {
      try {
        window.RoquetifyDownload?.abrirPasta?.();
        return true;
      } catch {
        return false;
      }
    },

    abrirUrlExterna: async (url) => {
      try {
        if (typeof window.RoquetifyNativo?.abrirUrlExterna === "function") {
          return Boolean(window.RoquetifyNativo.abrirUrlExterna(String(url ?? "")));
        }
        window.open(String(url ?? ""), "_blank", "noopener,noreferrer");
        return true;
      } catch {
        return false;
      }
    },

    focarJanela: async () => {
      try {
        if (typeof window.RoquetifyNativo?.focarJanela === "function") {
          window.RoquetifyNativo.focarJanela();
          return true;
        }
        window.focus?.();
        return true;
      } catch {
        return false;
      }
    },

    salvarArquivoTexto: async (nome, conteudo) => {
      try {
        if (typeof window.RoquetifyNativo?.salvarArquivoTexto === "function") {
          const bruto = window.RoquetifyNativo.salvarArquivoTexto(String(nome ?? ""), String(conteudo ?? ""));
          try {
            return typeof bruto === "string" ? JSON.parse(bruto) : (bruto ?? { ok: true });
          } catch {
            return { ok: Boolean(bruto) };
          }
        }
        return { ok: false, erro: "Ponte nativa indisponível para gravar arquivo." };
      } catch (e) {
        return { ok: false, erro: String(e?.message ?? e) };
      }
    },
  };

  // *Se a rota nao responder (browser com outro servidor), tira-se a ponte —
  // *para nao mentir ao utilizador.*
  podeBaixarNoApk().then((sim) => {
    if (!sim) delete globalThis.roquetifyDesktop;
  });
}


// ===========================================================================
// A MEDIA SESSION — o painel na barra de notificacoes
// ===========================================================================
// ***Isto so' faz alguma coisa DENTRO DO APK.*** *No browser
// `window.RoquetifyMedia` nao existe, e o `ligarMediaSession` devolve uma
// funcao vazia — *por isso e' seguro chamar sempre.*
//
// *Dentro do APK, o `ServicoDeMedia` (Java) cria a `MediaSession`, e este
// modulo conta-lhe o que esta' a tocar.* *Os botoes da notificacao voltam
// como eventos `roquetify:media`.*
{
  ligarMediaSession(audio, {
    agora: () => {
      // *A faixa actual: o `visiblePlayableTracks` nao serve — *e' a fila, nao
      // a que toca.* *O `audio.dataset` e' escrito pelo `playTrack`.*
      const item = audio?.dataset?.faixaId
        ? itensPorId.get(audio.dataset.faixaId)
        : null;
      const titulo = item?.name ?? audio?.dataset?.titulo ?? currentTrack?.name ?? "";
      const artista = item?.creator ?? audio?.dataset?.artista ?? currentTrack?.creator ?? "";
      const capaUrl = item?.artworkUrl ?? audio?.dataset?.capa ?? currentTrack?.artworkUrl ?? "";
      return { titulo, artista, capaUrl };
    },
    aoTocar: () => playActive(),
    aoPausar: () => pauseActive(),
    aoSeguinte: () => playAdjacent(1),
    aoAnterior: () => irParaFaixaAnteriorOuReiniciar(),
  });

  // Trata as acoes `roquetify:media` vindas do Android de forma unificada
  // (incluindo recuar -10s, avancar10 +10s, parar, tocar/pausar/alternar,
  // seguinte, anterior com limiar de 3s e procurar:* via seekActive).
  window.addEventListener("roquetify:media", (ev) => {
    const accao = String(ev?.detail?.accao ?? "");
    if (!accao) return;
    if (accao === "recuar") {
      seekByMediaOffset(-10);
      return;
    }
    if (accao === "avancar10") {
      seekByMediaOffset(10);
      return;
    }
    if (accao === "parar") {
      stopMediaPlayback();
      return;
    }
    if (accao === "tocar") playActive();
    else if (accao === "pausar") pauseActive();
    else if (accao === "alternar") {
      if (activePaused()) playActive(); else pauseActive();
    }
    else if (accao === "seguinte") playAdjacent(1);
    else if (accao === "anterior") irParaFaixaAnteriorOuReiniciar();
    else if (accao.startsWith("procurar:")) {
      const seg = Number(accao.slice("procurar:".length)) / 1000;
      if (Number.isFinite(seg)) seekActive(seg);
    }
  });

  // Pausa/retoma o campo fluido quando a Activity Android vai para segundo plano
  // (`roquetify:visibilidade` de MainActivity.onStop/onStart), mantendo 0 FPS
  // em segundo plano enquanto o <audio> continua tocando.
  window.addEventListener("roquetify:visibilidade", (ev) => {
    const oculta = Boolean(ev?.detail?.oculta);
    if (oculta) {
      desligarOCampoFluido();
    } else if (vitrine?.estaAberta?.() && !movimentoReduzido()) {
      ligarOCampoFluido();
    }
  });
}

// ===========================================================================
// O PAINEL DO (⋯) — as ferramentas raras, e a conta que encolhe a barra
// ===========================================================================
// **O operador, duas vezes:** *"a barra inferior mt ruim"* e *"botoes que n sei
// pra quer servem".*
//
// **A CONTA, medida com `sondas/medir-quem-ocupa-a-barra.py`:**
//
//     a soma dos 13 filhos do `.player-tools` ... 796px
//     a largura da caixa ....................... 549px
//     -> DUAS linhas: 44 + 4 + 44 = **92**  ->  +20 de padding = **113px**
//
// ***E o que sai da linha:*** *velocidade, timer, crossfade, volume e o `VOL` —
// **~396px**.* **Tirando-os, o `.player-tools` cai para UMA linha de `44`, e o
// dock vai de `113` para `~64`** — *mais baixo que os `72` do Spotify.*
//
// ---------------------------------------------------------------------------
// **O `Esc` e o clique fora fecham** - *o mesmo padrao dos outros paineis.*
// ---------------------------------------------------------------------------
// *Um painel que so fecha no proprio botao obriga a pessoa a acerta-lo de novo.*
// ===========================================================================
const toolsToggle = byId("tools-toggle");
const toolsPanel = byId("tools-panel");

function pintarOPainelDeFerramentas() {
  const aberto = Boolean(toolsPanel && !toolsPanel.hidden);
  toolsToggle?.setAttribute("aria-expanded", aberto ? "true" : "false");
}
function fecharOPainelDeFerramentas() {
  if (!toolsPanel) return;
  toolsPanel.hidden = true;
  pintarOPainelDeFerramentas();
}
function alternarOPainelDeFerramentas() {
  if (!toolsPanel) return;
  toolsPanel.hidden = !toolsPanel.hidden;
  pintarOPainelDeFerramentas();

  if (!toolsPanel.hidden) {
    // **E o foco vai para o primeiro controle** — *o painel existe para ser usado.*
    toolsPanel.querySelector("select, input")?.focus?.();
  }
}
toolsToggle?.addEventListener("click", (evento) => {
  // *Sem isto, o clique chega ao `document` e fecha o painel que acabou de abrir.*
  evento.stopPropagation();
  alternarOPainelDeFerramentas();
});
// **O clique FORA fecha** — *e o `Esc` tambem.*
document.addEventListener("click", (evento) => {
  if (!toolsPanel || toolsPanel.hidden) return;
  const alvo = evento.target;
  if (toolsPanel.contains(alvo) || toolsToggle?.contains(alvo)) return;
  fecharOPainelDeFerramentas();
});
document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && toolsPanel && !toolsPanel.hidden) {
    evento.stopPropagation();
    fecharOPainelDeFerramentas();
    toolsToggle?.focus?.();
  }
}, true);
pintarOPainelDeFerramentas();

// ===========================================================================
// 2026-10-27 - O PAINEL «MAIS OUVIDOS» - *o mesmo molde do 	ools-panel*
// ===========================================================================
// *O operador: «em recentes eu nao gostei dessa parte pretona mostrando os que
// eu mais ouvi; eu prefiro que tenha um botao no mesmo molde de Preferencias
// e ai abra mostrando artistas mais ouvidos».*
//
// ***O conteudo NAO foi reescrito:*** *o #history-stats mudou de sitio, e a
// montarStatsDoHistorico() continua a escrever no mesmo id. Uma so verdade.*
const maisOuvidosBotao = byId("mais-ouvidos-open");
const maisOuvidosPainel = byId("mais-ouvidos");
const maisOuvidosFechar = byId("mais-ouvidos-close");

function pintarOMaisOuvidos() {
  const aberto = Boolean(maisOuvidosPainel && !maisOuvidosPainel.hidden);
  maisOuvidosBotao?.setAttribute("aria-expanded", aberto ? "true" : "false");
}
function fecharOMaisOuvidos() {
  if (!maisOuvidosPainel) return;
  maisOuvidosPainel.hidden = true;
  pintarOMaisOuvidos();
}
function alternarOMaisOuvidos() {
  if (!maisOuvidosPainel) return;
  maisOuvidosPainel.hidden = !maisOuvidosPainel.hidden;
  pintarOMaisOuvidos();
  if (!maisOuvidosPainel.hidden) {
    const itensRecentes = readPlaybackHistory();
    if (itensRecentes.length && historyStats) {
      const resHist = resumoDoHistorico(itensRecentes);
      const topHist = maisOuvidas(itensRecentes, { limite: 5 });
      const artHist = artistasMaisOuvidos(itensRecentes, { limite: 5 });
      if (topHist.length) {
        historyStats.replaceChildren(montarStatsDoHistorico(resHist, topHist, artHist, itensRecentes));
      }
    }
    // =====================================================================
    // 2026-10-27 — O PAINEL NASCE AO LADO DO BOTAO, *nao no fundo da pagina*
    // =====================================================================
    // *O operador, com print:* ***«ao clicar no botao mais ouvidos a caixa de
    // mais ouvida nasce la embaixo».***
    //
    // *MEDIDO no CSS:* *o painel era `position: fixed` com
    // `bottom: calc(var(--dock-height) + 8px)` — *o molde do `.tools-panel`, que
    // vive no FUNDO porque o botao dele tambem esta' la'.* *O botao «Mais
    // ouvidos» esta' no **topo** da lista — *logo o painel nascia a centenas de
    // pixels do botao que o abriu.*
    //
    // ***A cura e' a mesma do menu de contexto: medir o botao e pousar o painel
    // ao lado dele.*** *Abaixo do botao, alinhado a' direita (e' onde ha' espaco
    // e e' de onde ele vem).*
    // =====================================================================
    const r = maisOuvidosBotao?.getBoundingClientRect();
    if (r) {
      const margem = 10;
      const largura = Math.min(460, window.innerWidth - 2 * margem);
      maisOuvidosPainel.style.width = `${largura}px`;
      // *a direita do botao, sem sair da janela*
      const esquerda = Math.max(margem, Math.min(r.right - largura, window.innerWidth - largura - margem));
      maisOuvidosPainel.style.left = `${esquerda}px`;
      maisOuvidosPainel.style.right = "auto";
      // *logo abaixo do botao; se nao couber, sobe para cima dele*
      const altura = Math.min(maisOuvidosPainel.offsetHeight || 260, window.innerHeight - 2 * margem);
      const porBaixo = r.bottom + 8;
      const cabeAbaixo = porBaixo + altura <= window.innerHeight - margem;
      // =====================================================================
      // 2026-10-28 — O PAINEL NAO PODE NASCER SOB O HEADER
      // =====================================================================
      // *MEDIDO:* *o painel nasceu a* ***`y=8`*** *— *enquanto a barra da janela
      // vai de `0` a `34` e o header de `34` a `106`.*
      //
      // *A causa:* *o minimo era `margem` (10), e o botao «Mais ouvidos» esta'
      // **por baixo** do header — *logo `r.bottom + 8` tambem da' acima dos 106.*
      //
      // ***E' o mesmo `top: 8px` que o equalizador tinha*** *— *e a mesma cura:*
      // *um minimo que ja' conta as duas camadas.*
      //
      // *O `--topo-dos-paineis` do CSS (barra 34 + folga 8 + header 72 + folga 8
      // = 122) e' a fonte; aqui le^-se do estilo computado para nao haver uma
      // segunda conta escrita a' mao.*
      // =====================================================================
      const topoDosPaineis = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--topo-dos-paineis"),
      ) || 122;
      const topo = Math.max(topoDosPaineis, cabeAbaixo ? porBaixo : r.top - altura - 8);
      maisOuvidosPainel.style.top = `${topo}px`;
      maisOuvidosPainel.style.bottom = "auto";
    }
    // *o foco vai para o FECHAR - *o painel e de leitura, nao tem campos*
    maisOuvidosFechar?.focus?.();
  }
}
maisOuvidosBotao?.addEventListener("click", (evento) => {
  evento.stopPropagation();
  alternarOMaisOuvidos();
});
maisOuvidosFechar?.addEventListener("click", () => {
  fecharOMaisOuvidos();
  maisOuvidosBotao?.focus?.();
});
document.addEventListener("click", (evento) => {
  if (!maisOuvidosPainel || maisOuvidosPainel.hidden) return;
  const alvo = evento.target;
  if (maisOuvidosPainel.contains(alvo) || maisOuvidosBotao?.contains(alvo)) return;
  fecharOMaisOuvidos();
});
document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && maisOuvidosPainel && !maisOuvidosPainel.hidden) {
    evento.stopPropagation();
    fecharOMaisOuvidos();
    maisOuvidosBotao?.focus?.();
  }
}, true);
pintarOMaisOuvidos();

// ===========================================================================
// O `#2035` — O PAINEL DE AJUDA — *e o `?` deixou de ser o do Electron*
// ===========================================================================
// ***O operador, com o `?` circulado:*** *«o que seria esse ponto de
// navegaçao»* *— *e depois: *«vamos deixar ele mais bonito ... que ele seja
// uma ajuda aos controles e funcionalidades do app *tal como os 3 pontinhos
// superior do spotify»*.
//
// ***E o `#2016` mediu de onde ele vinha:*** *o `main.mjs` L517 tem
// `autoHideMenuBar: true` *e **nenhum** `Menu.buildFromTemplate` — *logo o
// `?` era o menu **por omissao do Electron**, *vazio.
//
// > ### ***"E o `#2023`: *este painel **copia o molde** do `tools-panel` —
// > ### `role="dialog"`, *`hidden`, *`.tools-titulo`, *`.tools-linha` — *e nao
// > ### inventa uma sexta forma de fazer paineis."***
//
// ***E o comportamento e o mesmo dos outros*** *— *e um painel que so fecha
// no proprio botao obriga a pessoa a acerta-lo de novo (`L8368`).*
// ===========================================================================
const ajudaToggle = byId("ajuda-abrir");

// ===========================================================================
// O #2204 — *e os TRES PONTINHOS do TOPO abrem o menu*
// ===========================================================================
// ***O operador:*** *«eu queria no topo superior e nao nos 3 pontos que temos
// inferiores ali o menu de ajuda»* *— *e circulou, na imagem, os tres pontos
// do **Spotify**: *os da barra de **topo**, *ao lado das setas.*
//
// ***E o #2202:*** *eu tinha ido buscar os da **barra do player** (#2197)
// *— *que sao outros, *e ficam em baixo.*
//
// ***Logo:*** *o #menu-3-pontos abre o #menu-do-topo, *e fecha no Esc
// e no clique fora *— *o **mesmo** comportamento do #toolsPanel (L8367).*
// ===========================================================================
const menu3Pontos = byId("menu-3-pontos");
const menuDoTopo = byId("menu-do-topo");

function pintarOMenuDoTopo() {
  const aberto = Boolean(menuDoTopo && !menuDoTopo.hidden);
  menu3Pontos?.setAttribute("aria-expanded", aberto ? "true" : "false");
}
function fecharOMenuDoTopo() {
  if (!menuDoTopo) return;
  menuDoTopo.hidden = true;
  pintarOMenuDoTopo();
}
menu3Pontos?.addEventListener("click", (evento) => {
  evento.stopPropagation();
  if (!menuDoTopo) return;
  menuDoTopo.hidden = !menuDoTopo.hidden;
  pintarOMenuDoTopo();
  if (!menuDoTopo.hidden) menuDoTopo.querySelector("button")?.focus?.();
});
document.addEventListener("click", (evento) => {
  if (!menuDoTopo || menuDoTopo.hidden) return;
  if (menuDoTopo.contains(evento.target) || menu3Pontos?.contains(evento.target)) return;
  fecharOMenuDoTopo();
});
document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && menuDoTopo && !menuDoTopo.hidden) {
    evento.stopPropagation();
    fecharOMenuDoTopo();
    menu3Pontos?.focus?.();
  }
}, true);

// ***E os itens que ainda nao tinham dono.***
byId("menu-sobre")?.addEventListener("click", () => {
  fecharOMenuDoTopo();
  notify("Roquetify — player desktop de música pública e biblioteca pessoal.");
});
byId("menu-recarregar")?.addEventListener("click", () => {
  fecharOMenuDoTopo();
  globalThis.location.reload();
});

// ===========================================================================
// 2026-10-27 - O F5 DO PROPRIO MENU NAO ESTAVA LIGADO
// ===========================================================================
// *O operador: «ao apertar o botao F5 ele nao fez nada».*
//
// ***E nao fazia mesmo:*** *o menu do topo anuncia <kbd>F5</kbd> no
// rotulo, e a tecla **nao tinha handler nenhum** — *o unico caminho era o
// clique no item do menu.*
//
// ***Uma tecla anunciada e que nao funciona e pior do que uma tecla que
// nao existe:*** *a pessoa aperta, nada acontece, e conclui que a app
// travou.*
//
// *O handler reusa o caminho do menu — o mesmo `location.reload()`.*
//
// ***E cuidado com o que aconteceu aqui:*** *a primeira versao entrou com
// `keydown` e `F5` **sem aspas** — *identificadores validos para o
// `node --check`, e um `ReferenceError` em execucao.* *A tecla continuava a
// nao fazer nada, e todos os testes passavam.*
// ===========================================================================
document.addEventListener("keydown", (evento) => {
  if (evento.key !== "F5") return;
  evento.preventDefault();
  globalThis.location.reload();
});
const ajudaPanel = byId("ajuda-panel");

function pintarOPainelDeAjuda() {
  const aberto = Boolean(ajudaPanel && !ajudaPanel.hidden);
  ajudaToggle?.setAttribute("aria-expanded", aberto ? "true" : "false");
}
function fecharOPainelDeAjuda() {
  if (!ajudaPanel) return;
  ajudaPanel.hidden = true;
  pintarOPainelDeAjuda();
}
function alternarOPainelDeAjuda() {
  if (!ajudaPanel) return;
  ajudaPanel.hidden = !ajudaPanel.hidden;
  pintarOPainelDeAjuda();
  // ***E o foco vai para o painel** *— *ele existe para ser **lido**, *e quem
  // navega por teclado tem de poder chegar la sem rato.*
  if (!ajudaPanel.hidden) ajudaPanel.focus?.();
}
ajudaToggle?.addEventListener("click", (evento) => {
  // *Sem isto, o clique chega ao `document` e fecha o painel que acabou de abrir.*
  evento.stopPropagation();
  alternarOPainelDeAjuda();
});
document.addEventListener("click", (evento) => {
  if (!ajudaPanel || ajudaPanel.hidden) return;
  const alvo = evento.target;
  if (ajudaPanel.contains(alvo) || ajudaToggle?.contains(alvo)) return;
  fecharOPainelDeAjuda();
});
document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && ajudaPanel && !ajudaPanel.hidden) {
    evento.stopPropagation();
    fecharOPainelDeAjuda();
    ajudaToggle?.focus?.();
  } else if (evento.key === "F1") {
    // ***E o `F1` e o atalho que o Spotify usa*** *(`#2013`: *«Spotify Help `F1`»)
    // *— *e um menu de ajuda sem atalho obriga a procura-lo.*
    evento.preventDefault();
    alternarOPainelDeAjuda();
  }
}, true);
pintarOPainelDeAjuda();

// ===========================================================================
// O `#2044` — *e o MENU do topo chega a pagina por esta ponte*
// ===========================================================================
// ***O menu vive no `main.mjs`*** *(`criarOMenuDoApp`) *— *e o painel de ajuda
// vive **aqui**. *O main manda a **acao**, *e este ouvinte faz.*
//
// > ### ***"E o `#2045`: *sem isto, o item «Ajuda e atalhos» do menu nao teria
// > ### como abrir o painel — *e seria mais um item **vazio**, *como o `?`
// > ### que ele mandou arrancar."***
//
// ***E as tres acoes sao as tres que o menu oferece*** *— *nem mais uma:*
//
//     `"ajuda"` ........ abre/fecha o painel  (o mesmo do `?` e do `F1`)
//     `"sobre"` ........ a versao, pelo `notify` que o app ja usa
//     `"mini-player"` .. alterna — *o **mesmo** caminho do `Ctrl+M`
//
// *E a ponte pode nao existir* *— *no browser (`npm run dev`) nao ha Electron
// *— *e por isso o `?.` e a guarda.*
// ===========================================================================
globalThis.roquetifyDesktop?.aoEscolherNoMenu?.((acao) => {
  if (acao === "ajuda") {
    alternarOPainelDeAjuda();
  } else if (acao === "sobre") {
    const versao = globalThis.roquetifyDesktop?.versao;
    notify("Roquetify — player desktop de música pública e biblioteca pessoal.");
    Promise.resolve(versao).then((v) => {
      if (v) notify(`Roquetify ${v} · Desktop ${globalThis.roquetifyDesktop?.platform ?? ""}`.trim());
    }).catch(() => {});
  } else if (acao === "mini-player") {
    toggleMiniPlayer();
  } else if (acao === "media-toggle") {
    if (activePaused()) playActive();
    else pauseActive();
  } else if (acao === "media-next") {
    playAdjacent(1);
  } else if (acao === "media-prev") {
    irParaFaixaAnteriorOuReiniciar();
  }
});

// ===========================================================================
// O `#2101` — A BARRA DA JANELA — *e o app passa a ter os seus controlos*
// ===========================================================================
// ***O operador escolheu:*** *«frame: false — barra própria, como o Spotify»*
// *— *e a janela perde a barra do Windows, *e com ela o `?` (`#2098`).*
//
// ***E o que ela perde, esta barra devolve:*** *arrastar (pelo CSS), *e os
// tres botoes: *`−` minimizar, *`□` maximizar/restaurar, *`✕` fechar.*
//
// ---------------------------------------------------------------------------
// AS TRES DECISOES QUE ESTAO ESCRITAS AQUI — *e porque*
// ---------------------------------------------------------------------------
// ***1. A barra nasce ESCONDIDA*** *(`hidden`, no HTML) *— *e so aparece se o
// `roquetify:janela:estado` disser `semMoldura: true`. *No browser
// (`npm run dev`) nao ha Electron *— *e tres botoes que nao fazem nada seriam
// um defeito novo.*
//
// ***2. O `aria-pressed` do `□` e VERDADE*** *— *vem do `estado.maximizada`,
// *que o `main` le da janela. *A guarda `os-botoes-que-ligam` apanhou-o: *um
// botao que liga sem mudar o ecra **mente** (`#2104`). *E por isso o `□`
// alterna entre maximizar e **restaurar**, *com o rotulo e o `title` a
// acompanhar — *um botao com dois significados tem de dizer qual esta activo.*
//
// ***3. O `−` e o `✕` NAO levam `aria-pressed`*** *— *nao sao estados, *sao
// acoes. *E o `#221`: *um `aria-pressed` que nunca muda mente tanto como um
// que muda sem se ver.*
// ===========================================================================
const janelaBarra = byId("janela-barra");
const janelaMinimizar = byId("janela-minimizar");
const janelaMaximizar = byId("janela-maximizar");
const janelaFechar = byId("janela-fechar");
const ponteDaJanela = globalThis.roquetifyDesktop;

function pedirAJanela(acao) {
  // *Sem ponte nao ha janela do Electron para mexer* *— *e o `undefined`
  // devolvido e a resposta honesta: *nao aconteceu nada.*
  return ponteDaJanela?.janelaAcao?.(acao);
}

function pintarOEstadoDaJanela(estado) {
  const maximizada = estado?.maximizada === true;
  janelaMaximizar?.setAttribute("aria-pressed", maximizada ? "true" : "false");
  janelaMaximizar?.setAttribute("aria-label", maximizada ? "Restaurar (Ctrl+Alt+M)" : "Maximizar (Ctrl+Alt+M)");
  janelaMaximizar?.setAttribute("title", maximizada ? "Restaurar (Ctrl+Alt+M)" : "Maximizar (Ctrl+Alt+M)");
  // =========================================================================
  // O `#2208` — *e o DESENHO muda com o estado, *nao so o rotulo*
  // =========================================================================
  // ***O operador, com duas imagens:***
  //
  // > ### ***"atualmente o emoji de minimizar e maximar é igual nao tem como
  // > ### saber qual aba é procure icons melhores para por la algo do tipo
  // > ### foto 1 maxim, foto 2 mini"***
  //
  // ***E ele tem razao:*** *eu trocava o `aria-label` e o `title` (`#2104`),
  // *mas o **desenho era o mesmo** *— *e quem olha nao sabe se o clique
  // maximiza ou restaura.*
  //
  // ***E a peca ja existe*** *(`#176`):* *a `mostrarIcone` (`L1691`) troca os
  // `[data-icon]` por nome *— *e e a **mesma** que serve o `heart` /
  // `heart-filled` do botao de gostei.*
  //
  //     maximizada ...... `restaurar` *(*os **dois** quadrados sobrepostos)*
  //     normal .......... `maximizar` *(*um quadrado so)*
  // =========================================================================
  mostrarIcone(janelaMaximizar, maximizada ? "restaurar" : "maximizar");
  document.body.dataset.janelaMaximizada = maximizada ? "true" : "false";
  if (typeof estado?.telaCheia === "boolean") {
    atualizarUiTelaCheia(estado.telaCheia);
  }
  const chkBandeja = byId("pref-minimizar-bandeja");
  const chkDiscord = byId("pref-discord-rpc");
  const chkAtalhos = byId("pref-atalhos-globais");
  if (chkBandeja && typeof estado?.minimizarParaBandeja === "boolean") {
    chkBandeja.checked = estado.minimizarParaBandeja;
  }
  if (chkDiscord && typeof estado?.discordRpc === "boolean") {
    chkDiscord.checked = estado.discordRpc;
  }
  if (chkAtalhos && typeof estado?.atalhosGlobais === "boolean") {
    chkAtalhos.checked = estado.atalhosGlobais;
  }
}

janelaMinimizar?.addEventListener("click", () => { pedirAJanela("minimizar"); });
janelaFechar?.addEventListener("click", () => { pedirAJanela("fechar"); });
janelaMaximizar?.addEventListener("click", async () => {
  // ***A resposta e a VERDADE da janela*** *— *nao o que se pediu: *quem decide
  // se uma janela maximiza e o sistema, *e pintar um `true` inventado seria o
  // `#2104` outra vez.*
  const resposta = await pedirAJanela("maximizar");
  if (resposta && typeof resposta === "object" && "maximizada" in resposta) {
    pintarOEstadoDaJanela(resposta);
  } else {
    const estado = await ponteDaJanela?.janelaEstado?.();
    pintarOEstadoDaJanela(estado);
  }
});

// ***E o arranque:*** *perguntar ao `main` se a janela nasceu sem moldura,
// *mostrar a barra se sim, *e pintar o `□` com o estado real.*
ponteDaJanela?.janelaEstado?.().then((estado) => {
  if (estado?.semMoldura !== true) return;
  if (janelaBarra) janelaBarra.hidden = false;
  document.body.classList.add("tem-barra-da-janela");
  pintarOEstadoDaJanela(estado);
}).catch(() => {
  // *Se a pergunta falhar, a barra **nao** aparece* *— *e a janela fica sem
  // controlos proprios, *que e o mesmo de sempre antes desta frente.*
});

// ===========================================================================
// 2026-10-30 — O MODAL FECHA QUANDO A JANELA SAI. *E volta quando ela entra.*
// ===========================================================================
// ***O operador:*** ***«se o app tiver minimizado com a aba Preferencias aberta
// voce nao consegue maximizar; tem de fechar a aba Preferencias».***
//
// ---------------------------------------------------------------------------
// O QUE ESTA' MEDIDO, e custou seis sondas
// ---------------------------------------------------------------------------
// *A pilha de elementos no centro do botao maximizar, em `(1851, 17)`:*
//
//     A · dialogo FECHADO .... `0. svg` · `1. #janela-maximizar` · `2. .janela-botoes`
//                              · `3. #janela-barra` · `4. .is-desktop` · `5. html`
//     B · dialogo ABERTO ..... `0. ***html***`        <- ***UM elemento. So.***
//
// ***A `#janela-barra` inteira sai do hit-test quando o modal abre.***
//
// *E foram descartados, um a um, com medicao:*
//     o `<dialog>` a cobrir ..... rect `y=50` -> `1016` (a barra e' `0` -> `34`)
//     o `max-height` ........... `966px` = `calc(1032 - 34 - 32)`, exacto
//     o `::backdrop` ........... `pointer-events: none` · `inset: 34px`
//     o `::backdrop` 4 variantes  *incluindo `display: none !important`* — *igual*
//     o `inert` ................ `false`, e remove-lo nao muda nada
//
// > ### ***«Nao e' um elemento a cobrir o outro: *e' a barra a deixar de existir
// > ### para o ponteiro. *E como nao ha elemento culpado, nao ha CSS que o
// > ### resolva.»***
//
// ---------------------------------------------------------------------------
// A CURA: o modal nao sobrevive a saida da janela
// ---------------------------------------------------------------------------
// *O operador escolheu, entre as duas vias:* ***«fechar em qualquer perda de
// foco».*** *E' o que o Spotify faz.*
//
//     `blur` .. guarda **qual** dialogo estava aberto, e fecha-o
//                -> a barra fica livre, e o maximizar volta a funcionar
//     `focus` . reabre o **mesmo** dialogo, no mesmo sitio
//
// *E como se reabre com `showModal()`, o `Esc`, o `<form method="dialog">`, o
// foco preso e o `::backdrop` voltam todos com ele — *nao ha um segundo caminho
// com regras proprias.*
//
// ***O `aoMudarAJanela` do `preload.cjs` fica como rede:*** *o `main.mjs` emite-o
// no `restore` e no `focus`, e se o `focus` da `window` falhar por algum motivo,
// este tambem reabre.*
let dialogoParaReabrir = null;

function fecharODialogoAoPerderAFoco() {
  const aberto = document.querySelector("dialog[open]");
  if (!aberto) return;
  dialogoParaReabrir = aberto.id;
  aberto.dataset.fechadoPorBlur = "1";
  aberto.close();
}

function reabrirODialogoAoVoltar() {
  if (!dialogoParaReabrir) return;
  const alvo = document.getElementById(dialogoParaReabrir);
  dialogoParaReabrir = null;
  // =========================================================================
  // ***2026-10-30 — e o REABRIR volta a `showModal()`***
  // =========================================================================
  // *A regra ficou simples outra vez:* ***todos os dialogos deste app sao modais.***
  // *Quem foi aberto com `showModal()` volta com `showModal()` — *e o
  // `#source-dialog` tambem, porque o `show()` que aqui esteve deixou a pagina
  // sem escurecido, com o conteudo de tras a passar por fora.*
  if (!alvo) return;
  try {
    if (!alvo.open) alvo.showModal();
  } finally {
    delete alvo.dataset.fechadoPorBlur;
  }
}

window.addEventListener("blur", fecharODialogoAoPerderAFoco);
window.addEventListener("focus", reabrirODialogoAoVoltar);
// *a rede: o `main` avisa no `restore` e no `focus` — *e isto cobre o caso de o
// `focus` da `window` nao chegar.*
ponteDaJanela?.aoMudarAJanela?.(() => {
  if (document.hasFocus()) reabrirODialogoAoVoltar();
});

// ===========================================================================
// O `#2211` — *e a janela AVISA quando muda — *e o icone acompanha*
// ===========================================================================
// ***MEDIDO na ronda 58:*** *a janela estava **maximizada** *e o botao dizia
// **«Maximizar»**, *com o `□` simples* *— *e o operador apanhou-o:*
//
// > ### ***"atualmente o emoji de minimizar e maximar é igual nao tem como
// > ### saber qual aba é"***
//
// ***E a causa era o `#247`:*** *o estado era lido **uma** vez, *no arranque
// *— *e a janela **muda depois** (o Electron maximiza-a a seguir ao
// `ready-to-show`).* *Logo o `□` ficava no desenho do **arranque** para sempre.
//
// ***E o `main` passou a emitir nos eventos*** *(`maximize`, `unmaximize`,
// `restore`, `focus`…) *— *e este ouvinte repinta.*
//
// *E a **mesma** mensagem serve para reafirmar a barra de menu, *que e o que a
// dica do operador descreve: *«ao restaurar, o Chromium forca o redesenho dos
// componentes nativos»* *— *e a cura e reagir ao evento, *nao confiar no
// estado inicial.*
// ===========================================================================
ponteDaJanela?.aoMudarAJanela?.((estado) => {
  if (estado?.semMoldura !== true) return;
  // ***A barra pode ter de reaparecer*** *— *se a janela mudou de modo e o
  // `body` perdeu a classe, *o painel de ajuda ficava sem sítio onde ancorar.*
  if (janelaBarra && janelaBarra.hidden) {
    janelaBarra.hidden = false;
    document.body.classList.add("tem-barra-da-janela");
  }
  pintarOEstadoDaJanela(estado);
});


// ===========================================================================
// A PAGINA FICOU OCULTA — o evento que o CELULAR usa
// ===========================================================================
// MEDIDO: o app tratava `pagehide` e `beforeunload` e **nao tratava
// `visibilitychange`**.
//
// **A diferenca e o que cada um significa:**
//
//     pagehide / beforeunload  -> a pagina esta INDO EMBORA (navegacao)
//     visibilitychange         -> a pagina FICOU OCULTA (tela bloqueada,
//                                 chamada recebida, troca de app)
//
// **O celular faz a segunda sem fazer a primeira.** Quando o usuario tranca a
// tela, o navegador pode CONGELAR a pagina — e o `savePlaybackSession` agenda a
// escrita num `setTimeout(flush, 180)`. **Se o sistema matar a aba antes do
// timer rodar, a posicao se perde** e o app reabre no comeco da faixa.
//
// Por isso aqui a escrita e SINCRONA, e nao agendada.
//
// O QUE ESTE LISTENER NAO FAZ, de proposito:
//   - nao pausa o audio — o celular toca em segundo plano, e pausar seria o
//     defeito, nao a correcao;
//   - nao busca nada — o sistema pode cortar a pagina no meio, e rede aqui e
//     bateria gasta por nada;
//   - nao mexe em nada visual — a pagina esta invisivel.
// ===========================================================================
// NO `document`, E NAO NO `window` — e isto foi MEDIDO
// ===========================================================================
// A primeira versao registrava em `window`. No navegador real o evento borbulha
// ate la, **mas um `document.dispatchEvent(new Event("visibilitychange"))`
// NAO sobe** — medido:
//
//     listeners que receberam: {'noWindow': 0, 'noDocument': 1}
//
// **Isso importa por causa da verificacao, nao do navegador.** Um listener em
// `window` pode estar certo e ser **impossivel de medir sem um celular**.
//
// `document` e onde o evento NASCE, e ali ele e observavel nos dois casos.
// Registrar no lugar de onde o evento vem e o que torna a correcao testavel.
// ===========================================================================
// ONDA 8 — WINDOWS NATIVO / DISCORD RPC, NORMALIZAÇÃO LUFS, BIBLIOTECA LOCAL
//          DO PC E TROCA DE BIBLIOTECA VIA WI-FI (LAN + QR CODE)
// ===========================================================================
let ultimoEnvioEstadoElectronMs = 0;

function enviarEstadoPlayerElectron(forcar = false, progressoDownload = undefined) {
  const fn = globalThis.roquetifyDesktop?.atualizarEstadoPlayer;
  if (typeof fn !== "function") return;
  const agora = Date.now();
  if (!forcar && progressoDownload === undefined && agora - ultimoEnvioEstadoElectronMs < 1000) {
    return;
  }
  ultimoEnvioEstadoElectronMs = agora;
  const payload = {
    tocando: !activePaused(),
    titulo: currentTrack?.name ?? "",
    artista: currentTrack?.creator ?? "",
    album: currentTrack?.albumName ?? currentTrack?.album ?? "",
    posicaoSeg: Number.isFinite(activePosition()) ? activePosition() : 0,
    duracaoSeg: Number.isFinite(activeDuration()) ? activeDuration() : 0,
  };
  if (progressoDownload !== undefined) {
    payload.progressoDownload = progressoDownload;
  }
  try {
    void fn(payload);
  } catch { /* ponte indisponível */ }
}

function inicializarPreferenciasAudioEWindows() {
  const chkNorm = byId("pref-normalizar-volume");
  if (chkNorm) {
    chkNorm.checked = prefNormalizarVolume;
    chkNorm.addEventListener("change", () => {
      prefNormalizarVolume = Boolean(chkNorm.checked);
      writeStored(NORMALIZAR_VOLUME_KEY, prefNormalizarVolume);
      barramentoAudio?.aplicarNormalizacaoDb?.(currentTrack?.loudnessDb ?? null, prefNormalizarVolume);
      notify(prefNormalizarVolume ? "Normalização de volume (LUFS) ativada." : "Normalização de volume (LUFS) desativada.");
    });
  }

  const ponte = globalThis.roquetifyDesktop;
  const temNativo = typeof ponte?.configurarNativo === "function";
  const statusEl = byId("pref-desktop-status");
  const controlesNativos = [
    { id: "pref-minimizar-bandeja", acao: "minimizar-bandeja", campo: "minimizarParaBandeja", rotulo: "Minimizar para a bandeja" },
    { id: "pref-discord-rpc", acao: "discord-rpc", campo: "discordRpc", rotulo: "Discord Rich Presence" },
    { id: "pref-atalhos-globais", acao: "atalhos-globais", campo: "atalhosGlobais", rotulo: "Atalhos globais de mídia" },
  ];

  for (const cfg of controlesNativos) {
    const el = byId(cfg.id);
    if (!el) continue;
    const lbl = el.closest("label");
    if (lbl) lbl.hidden = !temNativo;
    if (!temNativo) continue;
    el.addEventListener("change", async () => {
      const desejado = Boolean(el.checked);
      try {
        const res = await ponte.configurarNativo(cfg.acao, desejado);
        if (res && typeof res === "object" && cfg.campo in res) {
          el.checked = Boolean(res[cfg.campo]);
        }
        const ok = res?.ok !== false;
        if (statusEl) {
          statusEl.textContent = ok
            ? `${cfg.rotulo}: ${el.checked ? "ativado" : "desativado"}.`
            : (res?.erro || `Não foi possível alterar ${cfg.rotulo.toLowerCase()}.`);
        }
      } catch {
        el.checked = !desejado;
        if (statusEl) statusEl.textContent = `Não foi possível alterar ${cfg.rotulo.toLowerCase()}.`;
      }
    });
  }

  if (temNativo) {
    const lerEstado = ponte.janelaEstado ?? ponte.estadoJanela;
    if (typeof lerEstado === "function") {
      Promise.resolve(lerEstado()).then((estado) => {
        if (estado && typeof estado === "object") pintarOEstadoDaJanela(estado);
      }).catch(() => {});
    }
  } else if (statusEl) {
    statusEl.hidden = true;
  }
}

let bibliotecaLocalCarregando = false;

async function carregarBibliotecaLocalPC() {
  const painel = byId("local-music-panel");
  const btnAdd = byId("local-folders-add");
  const summaryEl = byId("local-folders-summary");
  const chipsEl = byId("local-folders-chips");
  const listEl = byId("local-tracks-list");
  if (!painel) return;
  if (btnAdd) {
    btnAdd.hidden = typeof globalThis.roquetifyDesktop?.escolherPastaMusicas !== "function";
  }
  if (bibliotecaLocalCarregando) return;
  bibliotecaLocalCarregando = true;
  try {
    const resp = await fetch("/api/local-library/tracks", { headers: { accept: "application/json" }, cache: "no-store" });
    if (!resp.ok) {
      painel.hidden = true;
      return;
    }
    const data = await resp.json().catch(() => null);
    if (!data || !data.ok) {
      painel.hidden = true;
      return;
    }
    painel.hidden = false;
    const pastas = Array.isArray(data.folders) ? data.folders : [];
    const faixas = Array.isArray(data.tracks) ? data.tracks : [];
    localLibraryTracksCache = faixas;

    if (summaryEl) {
      if (!pastas.length) {
        summaryEl.textContent = "Adicione pastas com arquivos MP3, FLAC, M4A, WAV ou OGG para tocar direto do seu computador.";
      } else {
        const pTxt = pastas.length === 1 ? "1 pasta" : `${pastas.length} pastas`;
        const fTxt = faixas.length === 1 ? "1 faixa local" : `${faixas.length} faixas locais`;
        summaryEl.textContent = `${pTxt} monitorada${pastas.length === 1 ? "" : "s"} · ${fTxt}.`;
      }
    }

    if (chipsEl) {
      chipsEl.replaceChildren(...pastas.map((dir) => {
        const chip = document.createElement("span");
        chip.className = "bloqueado-chip local-folder-chip";
        const partes = String(dir).split(/[\\/]+/).filter(Boolean);
        const nomePasta = partes[partes.length - 1] || String(dir);
        const label = document.createElement("span");
        label.className = "bloqueado-chip-texto";
        label.textContent = nomePasta;
        label.title = String(dir);
        const btnRem = document.createElement("button");
        btnRem.type = "button";
        btnRem.className = "bloqueado-chip-remover";
        btnRem.setAttribute("aria-label", `Remover pasta ${nomePasta}`);
        btnRem.title = `Remover pasta ${nomePasta}`;
        btnRem.replaceChildren(criarIconeSvg("0 0 16 16", ["M4 4l8 8", "M12 4l-8 8"], { tamanho: 11 }));
        btnRem.addEventListener("click", async () => {
          btnRem.disabled = true;
          try {
            const del = await fetch(`/api/local-library/folders?pasta=${encodeURIComponent(String(dir))}`, { method: "DELETE" });
            if (del.ok) {
              notify(`Pasta "${nomePasta}" removida da biblioteca local.`);
              bibliotecaLocalCarregando = false;
              await carregarBibliotecaLocalPC();
            } else {
              notify("Não foi possível remover a pasta.", true);
            }
          } catch {
            notify("Não foi possível remover a pasta.", true);
          } finally {
            btnRem.disabled = false;
          }
        });
        chip.append(label, btnRem);
        return chip;
      }));
    }

    if (listEl) {
      if (!faixas.length) {
        listEl.replaceChildren();
        return;
      }
      registarItens(faixas);
      listEl.replaceChildren(...faixas.map((faixa, idx) => makeTrackRow(faixa, idx, faixas)));
      atualizarSpotlightTocando();
    }
  } catch {
    // Em ambiente sem servidor local, oculta silenciosamente o painel local.
    painel.hidden = true;
  } finally {
    bibliotecaLocalCarregando = false;
  }
}

async function acionarAdicionarPastaLocalPC() {
  const escolher = globalThis.roquetifyDesktop?.escolherPastaMusicas;
  if (typeof escolher !== "function") {
    notify("A seleção de pastas locais está disponível no aplicativo Roquetify para PC.", true);
    return;
  }
  try {
    const res = await escolher();
    if (!res?.ok || !Array.isArray(res.pastas) || !res.pastas.length) return;
    const bodyPastas = JSON.stringify({ pastas: res.pastas, merge: true });
    const post = await fetch("/api/local-library/folders", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: bodyPastas,
    });
    const data = await post.json().catch(() => null);
    if (!post.ok || !data?.ok) {
      throw new Error(data?.error || "Não foi possível salvar a pasta selecionada.");
    }
    notify(`Pasta adicionada (${data.tracksCount ?? 0} faixas locais encontradas).`);
    await carregarBibliotecaLocalPC();
  } catch (erro) {
    notify(erro?.message || "Não foi possível adicionar a pasta de músicas.", true);
  }
}

byId("local-folders-add")?.addEventListener("click", () => {
  void acionarAdicionarPastaLocalPC();
});

byId("local-folders-rescan")?.addEventListener("click", async () => {
  const btn = byId("local-folders-rescan");
  if (btn) btn.disabled = true;
  try {
    const resp = await fetch("/api/local-library/rescan", { method: "POST", headers: { accept: "application/json" } });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) throw new Error(data?.error || "Falha ao reescanear pastas.");
    notify(`Biblioteca local atualizada: ${data.total ?? 0} faixas.`);
    await carregarBibliotecaLocalPC();
  } catch (erro) {
    notify(erro?.message || "Não foi possível reescanear as pastas locais.", true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

function montarSnapshotParaLanSync() {
  const estPastas = estadoDasPastas();
  const pastasExport = (estPastas.pastas ?? []).map((p) => ({
    id: p.id,
    nome: p.nome,
    playlistIds: Array.isArray(p.playlists_internas) ? [...p.playlists_internas] : [],
    playlists_internas: Array.isArray(p.playlists_internas) ? [...p.playlists_internas] : [],
  }));
  const bloqueiosExport = [
    ...(bloqueiosEstado?.faixas ?? []).map((f) => ({ ...f, _tipoBloqueio: "faixa" })),
    ...(bloqueiosEstado?.artistas ?? []).map((a) => ({ ...a, _tipoBloqueio: "artista" })),
  ];
  return {
    playlists: readPlaylists(),
    favorites: readFavorites(),
    folders: pastasExport,
    history: readPlaybackHistory(),
    blocked: bloqueiosExport,
    appearance: readStored("roquetify:appearance", {}),
    recordingChoices: readStored("roquetify:recording-choices", {}),
  };
}

function aplicarSnapshotLanSync(merged) {
  if (!merged || typeof merged !== "object") return;
  if (Array.isArray(merged.playlists)) {
    writePlaylists(sanearPlaylists(merged.playlists));
  }
  if (Array.isArray(merged.favorites)) {
    writeStored(FAVORITES_KEY, merged.favorites);
  }
  if (Array.isArray(merged.folders)) {
    const pastasNovas = merged.folders
      .filter((p) => p && typeof p === "object")
      .map((p) => ({
        id: String(p.id || ""),
        nome: String(p.nome || p.name || "Pasta"),
        playlists_internas: Array.isArray(p.playlistIds)
          ? p.playlistIds
          : (Array.isArray(p.playlists_internas) ? p.playlists_internas : []),
      }))
      .filter((p) => p.id);
    const estAtual = estadoDasPastas();
    gravarOEstadoDasPastas(normalizarOrdem({
      playlists: readPlaylists(),
      pastas: pastasNovas,
      ordem: estAtual.ordem ?? [],
    }));
  }
  if (Array.isArray(merged.history)) {
    writeStored(HISTORY_KEY, merged.history.slice(0, 200));
  }
  if (Array.isArray(merged.blocked)) {
    const faixas = [];
    const artistas = [];
    for (const entry of merged.blocked) {
      if (!entry || typeof entry !== "object") continue;
      if (entry._tipoBloqueio === "artista" || (entry.nome && !entry.title && !entry.name)) {
        const { _tipoBloqueio, ...limpo } = entry;
        void _tipoBloqueio;
        artistas.push(limpo);
      } else {
        const { _tipoBloqueio, ...limpo } = entry;
        void _tipoBloqueio;
        faixas.push(limpo);
      }
    }
    if (faixas.length || artistas.length) {
      persistirBloqueios({
        faixas: faixas.length ? faixas : (bloqueiosEstado.faixas ?? []),
        artistas: artistas.length ? artistas : (bloqueiosEstado.artistas ?? []),
      });
    }
  }
  if (merged.appearance && typeof merged.appearance === "object" && Object.keys(merged.appearance).length) {
    writeStored("roquetify:appearance", merged.appearance);
    try { globalThis.RoquetifyAppearance?.apply?.(merged.appearance); } catch { /* segue */ }
    try { globalThis.repintarAGaleriaDeTemas?.(); } catch { /* segue */ }
  }
  if (merged.recordingChoices && typeof merged.recordingChoices === "object" && Object.keys(merged.recordingChoices).length) {
    writeStored("roquetify:recording-choices", merged.recordingChoices);
  }
  renderSidebarPlaylists();
  renderPlaylistSection();
  updateFavoriteUI();
  if (activeState.view === "library" || activeState.view === "playlist" || activeState.view === "history") {
    void runRoute();
  }
}

function renderizarQrSvgSeguro(hostEl, svgTexto) {
  if (!hostEl) return;
  hostEl.replaceChildren();
  if (typeof svgTexto !== "string" || !svgTexto.trim()) return;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgTexto, "image/svg+xml");
    const raiz = doc?.documentElement;
    if (raiz && String(raiz.tagName || "").toLowerCase() === "svg") {
      hostEl.replaceChildren(document.importNode(raiz, true));
    }
  } catch { /* SVG inválido ignorado */ }
}

let lanHostPollTimer = null;
let ultimoSyncCountAplicado = 0;
let ultimoSyncUrlHost = "";

function extrairPinDeTextoLan(valorBruto) {
  const txt = String(valorBruto ?? "").trim();
  if (!txt) return "";
  const mQuery = /[?&](?:pin|code)=(\d{6})(?:[&#\s]|$)/i.exec(txt);
  if (mQuery) return mQuery[1];
  const mSpace = /\s(\d{6})$/.exec(txt);
  return mSpace ? mSpace[1] : "";
}

function pararPollHostLan() {
  if (lanHostPollTimer) {
    clearInterval(lanHostPollTimer);
    lanHostPollTimer = null;
  }
}

function abrirDialogoLanSync() {
  const dlg = byId("lan-sync-dialog");
  if (!dlg) return;
  if (sourceDialog?.open) sourceDialog.close();
  if (!dlg.open) {
    try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
  }
  void sincronizarEstadoHostLan({ aplicarMergeSeNovo: true, iniciarPollSeAtivo: true });
}

async function sincronizarEstadoHostLan({ aplicarMergeSeNovo = true, iniciarPollSeAtivo = false } = {}) {
  const lanHostBox = byId("lan-sync-host-box");
  const lanStopBtn = byId("lan-sync-stop-host");
  const lanQrBox = byId("lan-sync-qr");
  const lanUrlEl = byId("lan-sync-url");
  const lanPinEl = byId("lan-sync-pin");
  const lanStatus = byId("lan-sync-status");
  try {
    const resp = await fetch("/api/lan-sync/status", { headers: { accept: "application/json" } });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) return null;
    if (!data.active) {
      const estavaAtivo = Boolean(lanHostPollTimer);
      pararPollHostLan();
      if (lanHostBox) lanHostBox.hidden = true;
      if (lanStopBtn) lanStopBtn.hidden = true;
      if (lanQrBox) lanQrBox.replaceChildren();
      ultimoSyncUrlHost = "";
      if (estavaAtivo && lanStatus) lanStatus.textContent = "Sessão Wi-Fi encerrada ou expirada.";
      return data;
    }
    if (data.qrSvg && lanQrBox && !lanQrBox.childElementCount) renderizarQrSvgSeguro(lanQrBox, data.qrSvg);
    if (lanUrlEl && data.url) lanUrlEl.textContent = data.url;
    if (lanPinEl && data.pin) lanPinEl.textContent = data.pin;
    ultimoSyncUrlHost = data.syncUrl || (data.url && data.pin ? `${data.url}/sync?pin=${data.pin}` : (data.url || ""));
    if (lanHostBox) lanHostBox.hidden = false;
    if (lanStopBtn) lanStopBtn.hidden = false;
    const syncCount = Number(data.syncCount) || 0;
    if (aplicarMergeSeNovo && syncCount > ultimoSyncCountAplicado && data.merged) {
      ultimoSyncCountAplicado = syncCount;
      aplicarSnapshotLanSync(data.merged);
      if (lanStatus) {
        lanStatus.textContent = "Aparelho conectado! Bibliotecas mescladas nos dois dispositivos.";
      }
      notify("Biblioteca sincronizada nos dois aparelhos via Wi-Fi.");
    }
    if (iniciarPollSeAtivo && !lanHostPollTimer) {
      lanHostPollTimer = setInterval(() => {
        void sincronizarEstadoHostLan({ aplicarMergeSeNovo: true, iniciarPollSeAtivo: false });
      }, 2000);
    }
    return data;
  } catch {
    return null;
  }
}

{
  const lanDlg = byId("lan-sync-dialog");
  const lanClose = byId("lan-sync-close");
  const lanStartBtn = byId("lan-sync-start-host");
  const lanStopBtn = byId("lan-sync-stop-host");
  const lanCopyBtn = byId("lan-sync-copy-btn");
  const lanHostBox = byId("lan-sync-host-box");
  const lanQrBox = byId("lan-sync-qr");
  const lanUrlEl = byId("lan-sync-url");
  const lanPinEl = byId("lan-sync-pin");
  const lanPeerUrl = byId("lan-sync-peer-url");
  const lanPeerPin = byId("lan-sync-peer-pin");
  const lanPullBtn = byId("lan-sync-pull-btn");
  const lanStatus = byId("lan-sync-status");

  byId("config-sincronizar-celular")?.addEventListener("click", abrirDialogoLanSync);
  lanClose?.addEventListener("click", () => {
    try { lanDlg?.close(); } catch { lanDlg?.removeAttribute("open"); }
  });

  const preencherPinSeColouQr = () => {
    if (!lanPeerUrl || !lanPeerPin) return;
    const pinDetectado = extrairPinDeTextoLan(lanPeerUrl.value);
    if (pinDetectado) {
      lanPeerPin.value = pinDetectado;
    }
  };
  lanPeerUrl?.addEventListener("input", preencherPinSeColouQr);
  lanPeerUrl?.addEventListener("paste", () => { setTimeout(preencherPinSeColouQr, 0); });

  lanCopyBtn?.addEventListener("click", async () => {
    const texto = ultimoSyncUrlHost || String(lanUrlEl?.textContent ?? "").trim();
    if (!texto) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
      } else {
        const ta = document.createElement("textarea");
        ta.value = texto;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      if (lanStatus) lanStatus.textContent = "Link e PIN copiados! Cole no outro aparelho para sincronizar.";
      notify("Link e PIN de pareamento copiados.");
    } catch {
      if (lanStatus) lanStatus.textContent = "Copie o endereço e o PIN exibidos acima.";
    }
  });

  lanStartBtn?.addEventListener("click", async () => {
    lanStartBtn.disabled = true;
    if (lanStatus) lanStatus.textContent = "Iniciando sessão temporária na rede Wi-Fi…";
    const corpoJson = JSON.stringify({ snapshot: montarSnapshotParaLanSync() });
    try {
      const resp = await fetch("/api/lan-sync/start", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: corpoJson,
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível iniciar a sessão Wi-Fi.");
      }
      ultimoSyncCountAplicado = 0;
      ultimoSyncUrlHost = data.syncUrl || (data.url && data.pin ? `${data.url}/sync?pin=${data.pin}` : (data.url || ""));
      renderizarQrSvgSeguro(lanQrBox, data.qrSvg);
      if (lanUrlEl) lanUrlEl.textContent = data.url || "";
      if (lanPinEl) lanPinEl.textContent = data.pin || "";
      if (lanHostBox) lanHostBox.hidden = false;
      if (lanStopBtn) lanStopBtn.hidden = false;
      pararPollHostLan();
      lanHostPollTimer = setInterval(() => {
        void sincronizarEstadoHostLan({ aplicarMergeSeNovo: true, iniciarPollSeAtivo: false });
      }, 2000);
      if (lanStatus) {
        lanStatus.textContent = `Sessão ativa por ${Math.round((Number(data.remainingSeconds) || 300) / 60)} min. Escaneie o QR ou informe o endereço e PIN no outro aparelho.`;
      }
    } catch (erro) {
      if (lanStatus) lanStatus.textContent = erro?.message || "Falha ao abrir sessão Wi-Fi.";
    } finally {
      lanStartBtn.disabled = false;
    }
  });

  lanStopBtn?.addEventListener("click", async () => {
    lanStopBtn.disabled = true;
    try {
      pararPollHostLan();
      await fetch("/api/lan-sync/stop", { method: "POST" });
      if (lanHostBox) lanHostBox.hidden = true;
      if (lanQrBox) lanQrBox.replaceChildren();
      ultimoSyncUrlHost = "";
      lanStopBtn.hidden = true;
      if (lanStatus) lanStatus.textContent = "Sessão Wi-Fi encerrada.";
    } catch {
      if (lanStatus) lanStatus.textContent = "Não foi possível encerrar a sessão Wi-Fi.";
    } finally {
      lanStopBtn.disabled = false;
    }
  });

  lanPullBtn?.addEventListener("click", async () => {
    const rawUrl = String(lanPeerUrl?.value ?? "").trim();
    const url = rawUrl.replace(/\s+\d{6}$/, "").trim();
    const pin = String(lanPeerPin?.value ?? "").trim() || extrairPinDeTextoLan(rawUrl);
    if (pin && lanPeerPin && !lanPeerPin.value.trim()) lanPeerPin.value = pin;
    if (!url) {
      if (lanStatus) lanStatus.textContent = "Informe o endereço exibido no outro aparelho.";
      lanPeerUrl?.focus?.();
      return;
    }
    lanPullBtn.disabled = true;
    if (lanStatus) lanStatus.textContent = "Conectando ao outro aparelho na rede Wi-Fi…";
    const corpoPull = JSON.stringify({ url, pin, snapshot: montarSnapshotParaLanSync() });
    try {
      const resp = await fetch("/api/lan-sync/pull", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: corpoPull,
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok || !data?.merged) {
        throw new Error(data?.error || "Não foi possível mesclar a biblioteca.");
      }
      aplicarSnapshotLanSync(data.merged);
      if (lanStatus) lanStatus.textContent = "Biblioteca mesclada com sucesso pela rede Wi-Fi local.";
      notify("Biblioteca mesclada via Wi-Fi com sucesso.");
    } catch (erro) {
      if (lanStatus) lanStatus.textContent = erro?.message || "Falha ao receber dados pela rede Wi-Fi.";
    } finally {
      lanPullBtn.disabled = false;
    }
  });
}

function rotuloEdicaoAtualizacao(ed) {
  if (ed === "android-lite") return "Android Lite";
  if (ed === "android-normal") return "Android Normal";
  return "PC Windows";
}

function formatarMbAtualizacao(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "0 MB";
  return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

let verificarAtualizacoesDoApp = async () => {};

{
  const updCheckBtn = byId("config-verificar-atualizacoes");
  const updOtaBtn = byId("app-update-apply-ota");
  const updBinBtn = byId("app-update-download-binary");
  const updResetBtn = byId("app-update-reset-ota");
  const updStatus = byId("app-update-status");
  let updPollTimer = null;

  const pararPollAtualizacao = () => {
    if (updPollTimer) {
      clearInterval(updPollTimer);
      updPollTimer = null;
    }
  };

  const iniciarPollProgressoAtualizacao = (rotuloBase) => {
    pararPollAtualizacao();
    updPollTimer = setInterval(async () => {
      try {
        const r = await fetch("/api/app-update/status", { headers: { accept: "application/json" } });
        const st = await r.json().catch(() => null);
        if (!st?.ok || !st.downloading) return;
        const pct = Number(st.percent) || 0;
        const det = st.totalBytes > 0
          ? `${formatarMbAtualizacao(st.receivedBytes)} / ${formatarMbAtualizacao(st.totalBytes)}`
          : formatarMbAtualizacao(st.receivedBytes);
        if (updStatus) updStatus.textContent = `${rotuloBase} ${pct}% (${det})…`;
      } catch { /* segue */ }
    }, 700);
  };

  verificarAtualizacoesDoApp = async ({ abrirDialogo = false } = {}) => {
    if (abrirDialogo && sourceDialog && !sourceDialog.open) {
      try { sourceDialog.showModal(); } catch { sourceDialog.setAttribute("open", ""); }
      try { byId("config-verificar-atualizacoes")?.scrollIntoView?.({ block: "center" }); } catch { /* segue */ }
    }
    if (!updCheckBtn) return;
    updCheckBtn.disabled = true;
    if (updStatus) updStatus.textContent = "Verificando atualizações no GitHub…";
    try {
      const resp = await fetch("/api/app-update/check", { headers: { accept: "application/json" } });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível verificar atualizações agora.");
      }
      const ed = rotuloEdicaoAtualizacao(data.edition);
      if (updOtaBtn) updOtaBtn.hidden = !data.hasOtaUpdate;
      if (updBinBtn) {
        updBinBtn.hidden = !data.hasBinaryUpdate;
        if (data.hasBinaryUpdate && data.release?.version) {
          updBinBtn.textContent = data.edition?.startsWith("android")
            ? `Baixar e instalar APK v${data.release.version}`
            : `Baixar e abrir instalador v${data.release.version}`;
        }
      }
      if (updResetBtn) updResetBtn.hidden = !data.otaApplied;

      if (data.hasBinaryUpdate && data.release) {
        const tam = data.release.assetSize ? ` (${formatarMbAtualizacao(data.release.assetSize)})` : "";
        const msg = `Nova versão v${data.release.version} disponível para ${ed}${tam}! Você pode baixar e instalar direto por aqui.`;
        if (updStatus) updStatus.textContent = msg;
        notify(`Nova versão v${data.release.version} disponível!`);
      } else if (data.hasOtaUpdate && data.latestCommit) {
        const resumo = data.latestCommit.message ? ` — "${data.latestCommit.message}"` : "";
        const msg = `Nova atualização disponível para ${ed} (commit ${data.latestCommit.shortSha}${resumo}). Toque em "Atualizar agora pelo app" para aplicar sem baixar pelo navegador.`;
        if (updStatus) updStatus.textContent = msg;
        notify(`Atualização disponível (${data.latestCommit.shortSha}).`);
      } else {
        const sufixoOta = data.otaApplied && data.activeCommit ? ` · atualização ${data.activeCommit} ativa` : "";
        const msg = `Seu Roquetify já está atualizado (v${data.currentVersion} · ${ed}${sufixoOta}).`;
        if (updStatus) updStatus.textContent = msg;
        notify("Roquetify já está atualizado.");
      }
    } catch (erro) {
      if (updStatus) updStatus.textContent = erro?.message || "Erro ao verificar atualizações.";
    } finally {
      updCheckBtn.disabled = false;
    }
  };

  updCheckBtn?.addEventListener("click", () => { void verificarAtualizacoesDoApp(); });

  updOtaBtn?.addEventListener("click", async () => {
    updOtaBtn.disabled = true;
    if (updCheckBtn) updCheckBtn.disabled = true;
    if (updStatus) updStatus.textContent = "Baixando e aplicando atualização pelo app…";
    iniciarPollProgressoAtualizacao("Aplicando atualização");
    try {
      const resp = await fetch("/api/app-update/apply-ota", {
        method: "POST",
        headers: { accept: "application/json" },
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível aplicar a atualização.");
      }
      pararPollAtualizacao();
      await limparCacheShellParaAtualizacao();
      if (updStatus) updStatus.textContent = `Atualização ${data.appliedCommit || ""} aplicada (${data.filesUpdated || 0} arquivos)! Recarregando…`;
      notify("Atualização aplicada! Recarregando o Roquetify…");
      setTimeout(() => { location.reload(); }, 900);
    } catch (erro) {
      pararPollAtualizacao();
      if (updStatus) updStatus.textContent = erro?.message || "Falha ao aplicar atualização.";
      updOtaBtn.disabled = false;
      if (updCheckBtn) updCheckBtn.disabled = false;
    }
  });

  updBinBtn?.addEventListener("click", async () => {
    updBinBtn.disabled = true;
    if (updCheckBtn) updCheckBtn.disabled = true;
    if (updStatus) updStatus.textContent = "Baixando pacote de instalação do GitHub…";
    iniciarPollProgressoAtualizacao("Baixando nova versão");
    try {
      const resp = await fetch("/api/app-update/download-binary", {
        method: "POST",
        headers: { accept: "application/json" },
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || "Falha ao baixar a nova versão.");
      }
      pararPollAtualizacao();
      if (typeof globalThis.RoquetifyNativo?.instalarAtualizacaoApk === "function") {
        if (updStatus) updStatus.textContent = `APK baixado (${formatarMbAtualizacao(data.bytes)}). Abrindo instalador do Android…`;
        const instRaw = globalThis.RoquetifyNativo.instalarAtualizacaoApk();
        const inst = typeof instRaw === "string" ? JSON.parse(instRaw) : instRaw;
        if (!inst?.ok) {
          if (updStatus) updStatus.textContent = inst?.erro || "Autorize a instalação de apps desconhecidos e toque novamente.";
        } else {
          notify("Instalador do Android aberto para atualizar o Roquetify.");
        }
      } else if (typeof globalThis.roquetifyDesktop?.janelaAcao === "function") {
        if (updStatus) updStatus.textContent = `Nova versão baixada (${formatarMbAtualizacao(data.bytes)}). Abrindo executável…`;
        const abriu = await globalThis.roquetifyDesktop.janelaAcao("executar-atualizacao");
        if (!abriu?.ok) {
          if (updStatus) updStatus.textContent = abriu?.erro || `Salvo em: ${data.savedPath || data.fileName}`;
        } else {
          notify("Nova versão iniciada!");
        }
      } else {
        if (updStatus) updStatus.textContent = `Pacote baixado em ${data.savedPath || data.fileName}.`;
      }
    } catch (erro) {
      pararPollAtualizacao();
      if (updStatus) updStatus.textContent = erro?.message || "Falha ao baixar o pacote de atualização.";
    } finally {
      updBinBtn.disabled = false;
      if (updCheckBtn) updCheckBtn.disabled = false;
    }
  });

  updResetBtn?.addEventListener("click", async () => {
    updResetBtn.disabled = true;
    try {
      const resp = await fetch("/api/app-update/reset-ota", { method: "POST" });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || "Não foi possível restaurar.");
      await limparCacheShellParaAtualizacao();
      if (updStatus) updStatus.textContent = "Versão base restaurada. Recarregando…";
      notify("Versão base restaurada.");
      setTimeout(() => { location.reload(); }, 700);
    } catch (erro) {
      if (updStatus) updStatus.textContent = erro?.message || "Erro ao restaurar versão base.";
      updResetBtn.disabled = false;
    }
  });
}

inicializarPreferenciasAudioEWindows();

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  // Escrita SINCRONA: o timer de 180 ms pode nunca rodar a partir daqui.
  try { flushPlaybackSession(); } catch {}
});

window.addEventListener("pagehide", () => { if (playingBlobUrl) URL.revokeObjectURL(playingBlobUrl); });

// ===========================================================================
// A GALERIA DE TEMAS — e o seletor que mostrava SO QUATRO
// ===========================================================================
// **MEDIDO em 22/10/2026:**
//
//     o seletor `#appearance-theme` .... dark · black · midnight · soft
//     o `theme.css` .................... + **fluent · galaxy · hazy · retroblur**
//
// ***Os quatro portados do Spicetify estavam escritos no CSS e FORA do
// seletor*** — *porque o `<select>` estava A MAO no HTML, com quatro opcoes, e
// o `app.js` nunca o preenchia.*
//
// ---------------------------------------------------------------------------
// E O OPERADOR PEDIU, com estas palavras
// ---------------------------------------------------------------------------
//     "cade a galeria de temas? **igual do spicify e do shredos67**?"
//
// ***E o modelo que ele nomeou e o `spicetify/marketplace`:*** *uma grade de
// pecas, cada uma com a **previa das cores**, o **nome**, e a **origem**.*
//
// ***E o CREDITO do autor*** — *que ele pediu no item (9): "COM CREDITO DO
// AUTOR".*
//
// ---------------------------------------------------------------------------
// E POR QUE ISTO NAO VOLTA A DIVERGIR
// ---------------------------------------------------------------------------
// *A lista de temas validos vem do `theme-bootstrap.js`* — *que ja era a fonte
// unica, e que o `TEMAS` dele expoe.*
//
// > ***Antes havia DUAS listas: a do CSS e a do `<select>`.***
// > ***E duas listas sempre divergem** — *porque ninguem lembra de mexer nas
// > duas.* ***Agora ha uma so, e a galeria a LE.***
// ===========================================================================
function montarAGaleriaDeTemas() {
  const grade = byId("tema-grade");
  const seletor = byId("appearance-theme");
  const rotulo = byId("tema-atual");
  if (!grade) return;

  // **A fonte unica:** *a lista que o `theme-bootstrap.js` aceita.*
  const conhecidos = globalThis.RoquetifyAppearance?.TEMAS;
  const temas = temasValidos(conhecidos);
  if (!temas.length) return;

  // **O seletor nativo e preenchido tambem** - *ele guarda o valor, e quem usa
  // leitor de tela ou teclado continua tendo o caminho de sempre.*
  if (seletor && seletor.options.length !== temas.length) {
    seletor.replaceChildren(
      ...temas.map((tema) => {
        const o = document.createElement("option");
        o.value = tema.id;
        o.textContent = tema.nome;
        return o;
      })
    );
  }

  // =========================================================================
  // A SEGUNDA METADE DO `(4)` — *e esta e a CAUSA, e nao o sintoma*
  // =========================================================================
  // ***O `<select>` lia o **primeiro valor** (`dark`) e nunca o tema guardado:***
  //
  //     MEDIDO em 23/10/2026, com o tema em `paper`:
  //       o `<select>` ...... ** `dark` **      <<< e o tema real era `paper`
  //       o `data-theme` .... ** `paper` **
  //
  // > ### ***"E a galeria **confiava no `<select>`** (`seletor?.value`) — *logo
  // > ### dizia «Em uso: Escuro» com o tema em `paper`."***
  // > ### ***"E foi por isso que o operador disse: *«a **seleçao da cor** nao
  // > ### volta a oirignal»."***
  //
  // ***A fonte de verdade do que esta APLICADO e o `html`*** — *e nao um
  // `<select>` que pode estar dessincronizado.*
  //
  // **E o `<select>` tambem passa a ser sincronizado**, para quem o usa por
  // teclado ou leitor de tela.
  // =======================================================================
  const temaAplicado = () =>
    document.documentElement.getAttribute("data-theme") || "dark";

  const atual = temaAplicado();

  /** **E o `<select>` acompanha o que esta aplicado** - *seja qual for o caminho.* */
  if (seletor) {
    seletor.value = atual;
    seletor.addEventListener("change", () => pintar(seletor.value));
  }

  /** *Pinta o estado: quem esta aceso, e o nome em cima.* */
  function pintar(escolhido) {
    for (const peca of grade.querySelectorAll(".tema-peca")) {
      peca.setAttribute("aria-pressed", String(peca.dataset.tema === escolhido));
    }
    const tema = acharOTema(escolhido);
    if (rotulo) rotulo.textContent = tema ? `Em uso: ${tema.nome}` : "";
  }

  grade.replaceChildren(
    ...temas.map((tema) => {
      const li = document.createElement("li");
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "tema-peca";
      botao.dataset.tema = tema.id;
      botao.setAttribute("aria-pressed", String(tema.id === atual));
      botao.setAttribute("aria-label", `${tema.nome} — ${tema.origem}`);

      // **A PREVIA: as tres cores do tema, lidas do CSS pelo modulo.**
      const previa = document.createElement("span");
      previa.className = "tema-previa";
      previa.setAttribute("aria-hidden", "true");
      for (const cor of tema.amostras) {
        const amostra = document.createElement("span");
        amostra.style.background = cor;
        previa.append(amostra);
      }

      const nome = document.createElement("span");
      nome.className = "tema-nome";
      nome.textContent = tema.nome;

      const origem = document.createElement("span");
      origem.className = "tema-origem";
      origem.textContent = tema.origem;

      const credito = document.createElement("span");
      credito.className = "tema-credito";
      credito.textContent = tema.credito;

      botao.append(previa, nome, origem, credito);
      botao.addEventListener("click", () => {
        // **O seletor e quem manda** - *e o `theme-bootstrap` reage a ele.*
        if (seletor) {
          seletor.value = tema.id;
          seletor.dispatchEvent(new Event("change", { bubbles: true }));
        }
        pintar(tema.id);
      });
      li.append(botao);
      return li;
    })
  );

  // =========================================================================
  // E O `pintar` PRECISA DE SAIR DAQUI — *o `(4)` da nona lista*
  // =========================================================================
  // ***O operador escreveu:***
  //
  // > ### ***"ao clicar em restaurar para forma original o app ainda salva o
  // > ### ultima alteraçao e nao atualiza o nomezinho ali por exemplo preto
  // > ### nao volta para o padrao continua preto e a seleçao da cor tbm nao
  // > ### volta a oirignal"***
  //
  // -------------------------------------------------------------------------
  // MEDIDO em 23/10/2026, com `sondas/o-reset-e-a-galeria.py`
  // -------------------------------------------------------------------------
  // **Com o tema em `paper`, e depois de clicar no `#appearance-reset`:**
  //
  //     o `<select>` do tema ....... ** `dark` **      <<< ** e o tema real era `paper` **
  //     o `#tema-atual` ............ «**Em uso: Escuro**»
  //     a peca acesa ............... ** `dark` **
  //     o `data-theme` ............. ** `paper` -> `dark` **   OK, o reset FUNCIONA
  //     o `localStorage` ........... ** `null` **             OK, o reset LIMPA
  //
  // > ### ***"Logo o reset repoe o tema e limpa a chave — *o que ele NAO faz e
  // > ### **repintar a galeria**."***
  // > ### ***"E o `pintar()` esta **preso dentro** do `montarAGaleriaDeTemas()`:
  // > ### *ninguem de fora o pode chamar."***
  //
  // -------------------------------------------------------------------------
  // E O MEU ERRO `#75` — *medi o estado, e nao o ecra*
  // -------------------------------------------------------------------------
  // ***A minha sonda media `data-theme` e `localStorage` — *as duas coisas que
  // **funcionam** — *e por isso disse «o reset esta bem».***
  //
  // ***Mas o que ele VE sao o **rotulo** e a **peca acesa** — *e essas duas
  // ficaram no sitio.*
  //
  // > ### ***"Medir o estado nao e medir o ecra. *O operador ve pixels, nao
  // > ### variaveis."***
  //
  // ***E o `atual` tambem estava errado:*** *ele lia `seletor.value`, *e o
  // `<select>` pode estar dessincronizado do `data-theme`.* *A fonte de verdade
  // e o **DOM**, que e quem pinta.*
  // =======================================================================
  /** *O tema que esta APLICADO - *lido do `html`, e nao de um `<select>`.* */
  /** *Repinta a galeria a partir do DOM.* *E esta funcao que o reset chama.* */
  globalThis.repintarAGaleriaDeTemas = () => {
    // **E o `<select>` tambem volta ao que esta aplicado** - *para nao ficar a mentir.*
    if (seletor) seletor.value = temaAplicado();
    pintar(temaAplicado());
  };

  pintar(atual);
  // **E ele acompanha** - *se o tema mudar por outro caminho, a galeria sabe.*
  seletor?.addEventListener("change", () => pintar(seletor.value));
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  buscaRunId += 1;
  ultimaBuscaCoalescida = null;
  const categoriaAtiva = activeState.view === "search" && activeState.category ? activeState.category : "all";
  navigateSearch(input.value, categoriaAtiva);
});
input.addEventListener("input", () => {
  const jaEscrito = input.value.trim().length > 0;
  if (jaEscrito) document.body.dataset.busca = "escrita";
  else delete document.body.dataset.busca;
  sincronizarBotaoLimparBusca();
  clearTimeout(debounceTimer);
  if (!jaEscrito) {
    buscaRunId += 1;
    ultimaBuscaCoalescida = null;
  }
  debounceTimer = setTimeout(() => {
    const value = input.value.trim();
    const categoriaAtiva = activeState.view === "search" && activeState.category ? activeState.category : "all";
    if (value.length >= 2) {
      navigateSearch(value, categoriaAtiva);
    } else if (!value && activeState.view === "search") {
      navigateSearch("", "all");
    }
  }, SEARCH_DEBOUNCE_MS);
});

function refreshSourceSettings() {
  const configured = Boolean(localStorage.getItem(YOUTUBE_KEY));
  // =======================================================================
  // ***`textContent` APAGAVA O SVG — SO' SE ESCREVE NO `sr-only`.***
  // =======================================================================
  // *MEDIDO no S8+ a 2026-11-11 (sonda do `MainActivity`):*
  //
  //     #source-settings ......... w:44 h:44  ✅
  //     #source-settings > svg ... **NAO ENCONTRADO**
  //     #source-settings > .sr-only  **NAO ENCONTRADO**
  //
  // *O `index.html` tinha os dois filhos (`<svg data-icon="menu">` e
  // `<span class="sr-only">`), mas **em runtime desapareciam**. A causa era
  // esta linha:*
  //
  //     sourceSettings.textContent = configured ? "Preferências · YouTube" : "Preferências";
  //
  // *`textContent` **substitui todos os filhos** por um no' de texto. O SVG e
  // o `sr-only` eram eliminados no arranque — e sobrava texto solto, que o
  // CSS com `font-size` a 0 escondia mal, transbordando sobre o balao.*
  //
  // *`ui-ux-pro-max` §4 `no-emoji-icons`: «Use SVG icons, not characters» — e
  // tambem: **nao se escreve texto por cima de um icone**. O nome acessivel
  // vive no `aria-label`; o estado vive na classe.*
  //
  // *Cura: escreve-se no `<span class="sr-only">`, que existe para isso. O
  // `<svg>` nunca e' tocado.*
  // =======================================================================
  const rotulo = sourceSettings.querySelector(".sr-only");
  if (rotulo) {
    rotulo.textContent = configured
      ? "Preferências · YouTube configurado"
      : "Preferências";
  } else {
    // *Fallback para o caso de o HTML nao ter o `sr-only` (build antigo).*
    sourceSettings.setAttribute(
      "aria-label",
      configured ? "Fontes e aparência · YouTube configurado" : "Fontes e aparência",
    );
  }
  sourceSettings.classList.toggle("is-connected", configured);
  youtubeKeyStatus.textContent = configured
    ? "Chave configurada neste computador. Novas buscas incluem vídeos reproduzíveis do YouTube."
    : "A chave fica somente neste computador e é enviada ao servidor local durante as consultas.";
}

sourceSettings.addEventListener("click", () => {
  youtubeApiKey.value = localStorage.getItem(YOUTUBE_KEY) ?? "";
  refreshSourceSettings();
  // =========================================================================
  // 2026-10-28 — OS DOWNLOADS: a omissao e o botao da pasta
  // =========================================================================
  // *O `<select>` mostra a omissao guardada; o botao da pasta so' existe quando
  // ha' ponte* — *no navegador nao ha' pasta, e um botao que nao faz nada e'
  // pior do que um botao ausente.*
  // =====================================================================
  if (downloadModo) downloadModo.value = normalizarModoDeDownload(readStored("roquetify:download-modo", "arquivo"));
  // O FORMATO — a omissao e MP3 porque foi ele que o operador nao conseguia ouvir
  if (downloadFormato) downloadFormato.value = normalizarFormato(readStored("roquetify:formato-de-audio", "mp3"));
  if (downloadModoStatus) downloadModoStatus.textContent = "";
  const haPonte = Boolean(globalThis.roquetifyDesktop?.abrirPastaDownloads);
  if (downloadsAbrirPasta) downloadsAbrirPasta.hidden = !haPonte;
  if (downloadsPastaNota) downloadsPastaNota.hidden = !haPonte;
  // =========================================================================
  // 2026-10-30 — ***O `show()` FOI UM ERRO MEU. VOLTA O `showModal()`.***
  // =========================================================================
  // *O operador, com duas imagens, depois de eu trocar `showModal()` por `show()`:*
  //
  // > ### ***«arrume, ficou muito ruim agora; *faz uma animacao e aparece. *Eu so'
  // > ### queria que fosse uma guia que nem estava, mas arrumasse o problema.»***
  //
  // ***E ele tem razao:*** *sem o `:modal`, o `<dialog>` deixa de entrar na
  // **top layer** — *e passa a ser so' uma caixa no meio da pagina:*
  //
  //     o conteudo de tras NAO escurece
  //     a Home aparece por fora do dialogo
  //     o `Esc` e o foco preso deixam de existir
  //
  // ***Ou seja: eu troquei um defeito (a barra tapada) por tres.***
  //
  // ---
  //
  // *O `showModal()` estava **certo**; *o que estava mal era **a barra da janela
  // ficar por baixo da top layer**.*
  //
  // *E essa parte continua resolvida — *de outra maneira, e mais pequena:
  // **os tres botoes da janela ganham um caminho que nao depende do clique.***
  // *(ver `pedirAJanela` e os atalhos, mais abaixo)*
  //
  // *Volta o `showModal()`: o escurecido, o `Esc`, o foco preso e a animacao
  // voltam todos com ele.*
  sourceDialog.showModal();
  // =========================================================================
  // ***FECHAR O TECLADO QUE O `showModal()` ABRE SOZINHO.***
  // =========================================================================
  // *MEDIDO no S8+ a 2026-11-11 (dumpsys input_method):*
  //
  //     mShowRequested=true  mShowExplicitlyRequested=**true**
  //     mInputShown=**true**
  //
  // *O teclado abria ao tocar no ⚙ do topo, a tapar ~350 px de 846 — e o
  // utilizador so' queria VER as configuracoes.*
  //
  // *A causa nao e' um `focus()` no JS: procurei os 12 `.focus()` do
  // `app.js` e nenhum aponta para este dialogo. **O `showModal()` do
  // `<dialog>` foca o primeiro elemento focavel do documento** — e num
  // WebView do Android 9 isso inclui campos com `tabindex="-1"` e
  // `aria-hidden`.*
  //
  // *Ja' se corrigiu o campo-armadilha (`ui-fixes-part2.css` §12b: o
  // `!important` do `mobile.css` L4135 anulava o `style` inline e deixava-o
  // com 28x44 px). Mesmo com ele a 1x1, o WebView ainda pede o teclado.*
  //
  // *Cura: tirar o foco do campo e devolve-lo ao proprio dialogo. Um
  // `<dialog>` com `tabindex="-1"` aceita foco sem IME — a accao seguinte do
  // utilizador e' tocar num botao, nao escrever.*
  //
  // *`requestAnimationFrame` porque o `showModal()` faz o seu proprio foco
  // **depois** de devolver o controlo; um `blur()` sincrono seria desfeito.*
  // =========================================================================
  try {
    sourceDialog.setAttribute("tabindex", "-1");
    requestAnimationFrame(() => {
      const activo = document.activeElement;
      // *Se o foco caiu num campo de texto, tira-se — e o `inputmode="none"`
      // temporario impede o WebView de voltar a pedir o IME.*
      if (activo && sourceDialog.contains(activo)
          && /^(INPUT|TEXTAREA|SELECT)$/.test(activo.tagName)) {
        const anterior = activo.getAttribute("inputmode");
        activo.setAttribute("inputmode", "none");
        activo.blur();
        // *Devolve o `inputmode` original — o campo tem de voltar a escrever
        // quando o utilizador lhe tocar.*
        setTimeout(() => {
          if (anterior === null) activo.removeAttribute("inputmode");
          else activo.setAttribute("inputmode", anterior);
        }, 400);
      }
      sourceDialog.focus({ preventScroll: true });
      // =====================================================================
      // ***FECHAR O TECLADO PELA PONTE NATIVA.***
      // =====================================================================
      // *O `blur()` do lado do JS tira o foco, mas **nao fecha o IME** — o
      // pedido ja' foi feito ao sistema (`mShowExplicitlyRequested=true`,
      // medido com `dumpsys input_method`).*
      //
      // *O browser nao tem API para fechar o teclado. O `MainActivity` expoe
      // `window.RoquetifyTeclado.fecharTeclado()` — `InputMethodManager
      // .hideSoftInputFromWindow` — e e' a unica via que funciona depois de o
      // teclado estar aberto.*
      //
      // *Nao existe no browser de secretaria: o `?.` deixa passar.*
      // =====================================================================
      try {
        globalThis.RoquetifyTeclado?.fecharTeclado?.();
      } catch { /* sem ponte: segue */ }
    });
  } catch { /* foco e' melhoria, nao requisito */ }
  // =========================================================================
  // A GALERIA DE TEMAS — e o seletor que mostrava SO QUATRO
  // =========================================================================
  // **MEDIDO em 22/10/2026:**
  //
  //     o seletor `#appearance-theme` ... dark · black · midnight · soft
  //     o `theme.css` .................. + **fluent · galaxy · hazy · retroblur**
  //
  // ***Os quatro portados do Spicetify estavam no CSS e FORA do seletor*** -
  // *porque o `<select>` estava escrito A MAO, e o `app.js` nunca o preenchia.*
  //
  // > ***Agora a galeria e PREENCHIDA daqui**, e a lista vem do
  // > `theme-bootstrap.js` — *que ja era a fonte unica dela.*
  //
  // ***E e isto que impede o defeito de voltar:*** *nao ha mais uma segunda
  // lista para divergir.*
  montarAGaleriaDeTemas();
  // =========================================================================
  // O `(4)` E O `(3)` DO OPERADOR — e a linha que os causava
  // =========================================================================
  // ***Aqui esteve, e era o defeito:***
  //
  //     byId("appearance-theme").focus();
  //
  // ***A intencao era boa:*** *por o foco na galeria nova, para quem anda de
  // teclado. *E o efeito foi este:*
  //
  // **MEDIDO em 22/10/2026, com `sondas/quem-rola-o-dialogo.py`:**
  //
  //     1. ANTES de abrir ......... ativo = BODY           scrollTop = ** 0 **
  //     2. LOGO depois de abrir ... ativo = ** #appearance-theme **  scrollTop = ** 643 **
  //     4. fecho e reabro ......... ** o 643 VOLTA **
  //
  // ***E o `dialog-heading` — o `^` de fechar — mediram a `y = -594`:***
  // *fora do ecra, por cima.*
  //
  // > ### ***"O `focus()` faz o navegador ROLAR ate ao elemento — *e o
  // > ### `#appearance-theme` esta a 643 do topo, porque a galeria mede 1779px."***
  //
  // > ### ***"Nao era o botao que estava cortado: *era o dialogo que nascia
  // > ### A MEIO."***
  //
  // -------------------------------------------------------------------------
  // E ISSO EXPLICA O `(3)` TAMBEM
  // -------------------------------------------------------------------------
  // ***O operador disse «sem respiro», e o respiro EXISTE:***
  //
  //     #source-form ... display: grid · ** gap: 16px ** · ** padding: 24px **
  //
  // *O que ele via era um sitio ARBITRARIO do formulario* — *e a meio, tudo
  // parece colado.*
  //
  // -------------------------------------------------------------------------
  // A CORRECCAO: o foco vai para o `^`, que e o primeiro do dialogo
  // -------------------------------------------------------------------------
  // ***E ha um `autofocus` no `#source-dialog-close` que trata disto — *mas ele
  // corria no `showModal()`, e esta linha roubava-lhe o foco logo a seguir.*
  //
  // > ### ***"Duas linhas a querer o mesmo foco, e a segunda ganha. *E o defeito
  // > ### de sempre, pela quarta vez hoje: **dois caminhos para a mesma accao**."***
  // =========================================================================
  // ***E A ABA ABRE AQUI*** — *no fim, depois de o `showModal()` correr, e
  // consumindo a intencao em vez de a deixar para tras.*
  // *`abrirNasConfiguracoes` e' posto pela engrenagem (`L13850`); sem ela, abre
  // nas Preferencias.*
  mostrarAbaDasPreferencias(abrirNasConfiguracoes ? "configuracoes" : "preferencias");
  // *o foco vai para a primeira chave quando se abre nas Configuracoes — *e o
  // `autofocus` do `^` ja' cuidou do resto quando se abre nas Preferencias.*
  // =========================================================================
  // ***NAO SE FOCO O CAMPO DA CHAVE — ISSO ABRE O TECLADO.***
  // =========================================================================
  // *MEDIDO no S8+ a 2026-11-12, com a sonda `foco` (acrescentada ao
  // `ServidorLocal.java` para este diagnostico):*
  //
  //     {"activo":"INPUT#youtube-api-key.","activoTipo":"password",
  //      "dialogo":"source-dialog"}
  //     dumpsys input_method -> mShowExplicitlyRequested=true  mInputShown=true
  //
  // ***Era esta linha.*** *Cinco tentativas anteriores falharam porque procurei
  // um `focus()` solto e este esta dentro de uma arrow de `requestAnimationFrame`
  // — o `grep` por `.focus()` via-o, mas eu li o `L14994` (ramo de erro) e
  // passei por este.*
  //
  // *O comentario acima dizia «o foco vai para a primeira chave» — **certo no
  // desktop** (teclado fisico, o foco e' util) e **errado no telemovel**: o
  // utilizador toca no ⚙ para VER o que ha, e o teclado come ~350 px de 846.*
  //
  // *`ui-ux-pro-max` §8 `progressive-disclosure`: nao se mostra a coisa mais
  // pesada (o teclado) antes de o utilizador a pedir.*
  //
  // *Cura: nao se foca nada. A aba abre, o conteudo aparece, e o teclado so'
  // vem quando se toca no campo.*
  // *O `autofocus` do `^` (quando se abre nas Preferencias) tambem sai — ver
  // o `index.html`.*
  //
  // *Se um dia se quiser o foco de volta no desktop, a condicao deve ser
  // `matchMedia("(pointer: fine)").matches` — rato, nao dedo.*
  // =========================================================================
  abrirNasConfiguracoes = false;
});

// Desbloqueio CSP-safe de campos `readonly` em gestos do usuario (impede IME
// automatico do Android 9 ao abrir o dialogo, preservando `type="password"`).
for (const campoProtegido of document.querySelectorAll('[data-desbloquear-ao-tocar="true"]')) {
  const desbloquear = () => { campoProtegido.removeAttribute("readonly"); };
  campoProtegido.addEventListener("pointerdown", desbloquear);
  campoProtegido.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" && event.key !== "Escape") desbloquear();
  });
}
for (const dlgId of ["source-dialog", "playlist-import-dialog"]) {
  const dlg = byId(dlgId);
  dlg?.addEventListener("close", () => {
    for (const campo of dlg.querySelectorAll('[data-desbloquear-ao-tocar="true"]')) {
      campo.setAttribute("readonly", "");
    }
  });
}

// ===========================================================================
// 2026-10-30 — A ENGRENAGEM: *as Configuracoes, e a mesma `abrir()`
// ===========================================================================
// *O operador:* ***«adicione uma engrenagem ao lado de preferencias — *isso vai
// ser o configurações; *la' vamos tirar o conteudo que esta em preferencias
// relacionado a chaves api do youtube ou do spotify».***
//
// ***E:*** ***«o backup da biblioteca tbm vai pra la».***
//
// ---------------------------------------------------------------------------
// UM DIALOGO, DUAS ABAS — e uma funcao que as abre
// ---------------------------------------------------------------------------
// *O markup tem dois `<div class="pref-aba">` dentro do mesmo `<form>`:*
//     `data-aba="preferencias"` ... Aparência · Disco/EQ · Downloads · Visual
//     `data-aba="configuracoes"` .. Chaves · Backup · Spotify
//
// ***O mesmo `showModal()`, o mesmo `montarAGaleriaDeTemas()`, os mesmos `id`.**
// *So' muda **qual aba esta' visivel** — *logo nao ha um segundo caminho que
// possa divergir do primeiro (o `#2565`, que ja' custou um ciclo esta sessao).
//
// ***E e por isso que a engrenagem **chama o mesmo handler do botao**:*
// *ela poe a aba e clica; *o resto e' o codigo que ja' existia.*
function mostrarAbaDasPreferencias(nome) {
  const abas = sourceDialog ? [...sourceDialog.querySelectorAll(".pref-aba")] : [];
  if (!abas.length) return;
  const querida = abas.find((el) => el.dataset.aba === nome) ? nome : "preferencias";
  for (const el of abas) el.hidden = el.dataset.aba !== querida;
  // *o titulo do dialogo diz em que aba se esta' — *um `<h2>` que nao muda deixa
  // o utilizador sem saber onde esta'.*
  const titulo = sourceDialog.querySelector(".dialog-heading h2");
  const sobretitulo = sourceDialog.querySelector(".dialog-heading small");
  if (titulo) titulo.textContent = querida === "configuracoes" ? "Configurações" : "Fontes e aparência";
  if (sobretitulo) sobretitulo.textContent = querida === "configuracoes" ? "Chaves e backup" : "Preferências";
  // =========================================================================
  // 2026-10-30 — O RODAPE SO' EXISTE NAS CONFIGURACOES
  // =========================================================================
  // *O operador, com o print das Preferencias:* ***«tem que retirar esse botao
  // abrir no player spotify da aba preferencias ne».***
  //
  // ***E tem razao:*** *o «Abrir no player Spotify» age sobre o campo
  // `#spotify-link`, que vive nas **Configurações**.* *Nas Preferências ele e'
  // um botao sem assunto — *e era o unico elemento do rodape.*
  //
  // *Porque ele nao pode simplesmente **mudar de aba** no markup:* *ele tem de
  // continuar a ser o **ultimo filho do `<form>`**, *porque o `sticky` das
  // Configurações depende do `:last-of-type` (`styles.css`).* *Se fosse para
  // dentro do `<div class="pref-aba">`, deixava de casar com esse selector.*
  //
  // > ### ***«Uma linha de `hidden` resolve o que mover o markup estragaria.»***
  const rodapeDoSpotify = sourceDialog.querySelector("form > .dialog-actions");
  if (rodapeDoSpotify) rodapeDoSpotify.hidden = querida !== "configuracoes";
  if (sourceDialog) sourceDialog.dataset.aba = querida;
}

// ===========================================================================
// A ABA QUE SE ABRE — *decidida NUM SO' SITIO*
// ===========================================================================
// ***MEDIDO depois da primeira versao, e ela estava errada:***
//
//     cliquei na engrenagem -> titulo «Fontes e aparência», aba `preferencias`
//
// *Porque eu tinha **dois** listeners no `click`:* *a engrenagem punha
// `configuracoes` e chamava `sourceSettings.click()`, *e o listener do
// `sourceSettings` punha `preferencias` logo a seguir — *e o segundo ganhava.*
//
// > ### ***«Dois caminhos para a mesma accao — *o `#2565`, pela quinta vez
// > ### nesta sessao.»***
//
// *A cura: **uma** variavel de intencao, consumida **dentro** do handler que ja'
// existe.* *A engrenagem so' a marca; *o `sourceSettings` e' quem abre, e quem
// escolhe a aba.
//
// ***E a declaracao tem de vir ANTES do handler que a le^.*** *A primeira versao
// tinha o `let` **depois**, e um `let` fica na **temporal dead zone** ate' a sua
// linha — *logo o clique dava `ReferenceError`.* *O `node --check` **nao apanhava
// isto**: e' erro de execucao, nao de sintaxe.*
var abrirNasConfiguracoes = false;
const sourceConfiguracoes = byId("source-configuracoes");
sourceConfiguracoes?.addEventListener("click", () => {
  abrirNasConfiguracoes = true;
  sourceSettings?.click();
});
sourceDialogClose.addEventListener("click", () => sourceDialog.close());
// ===========================================================================
// 2026-10-30 — ***O `Esc` E O «CLIQUE FORA» SAIRAM DAQUI***
// ===========================================================================
// *Enquanto eu tinha o `#source-dialog` com `show()`, estas duas coisas tinham
// de ser escritas 'a mao* — *porque um dialogo nao-modal nao tem `:modal`.*
//
// ***Mas o `show()` foi um erro, e ja' voltou o `showModal()`.*** *Logo o `Esc`
// e o `::backdrop` **voltam a ser do navegador**, e este bloco seria um
// **segundo caminho** para a mesma accao — *o `#2565` que ja' custou cinco
// rondas nesta sessao.*
//
// > ### ***«Fica escrito para nao voltar: *se um dia se trocar o `showModal()`
// > ### por `show()`, e' AQUI que se repoe o `Esc` e o clique fora.»***
// ===========================================================================
// ===========================================================================
// 2026-10-28 — OS DOIS CONTROLES DOS DOWNLOADS
// ===========================================================================
// *O `<select>` guarda a **omissao**; *o botao abre a pasta.*
//
// ***As frases do `<select>` sao as mesmas do menu da faixa*** *(o
// `ROTULOS_DE_MODO`) *— *duas frases diferentes para o mesmo modo fariam o
// utilizador perguntar qual e' a certa.*
//
// *E o botao da pasta chama o **mesmo** canal que o item do menu:*
// `roquetifyDesktop.abrirPastaDownloads()`, que devolve `{ ok, pasta }`.*
// ===========================================================================
downloadModo?.addEventListener("change", () => {
  const escolhido = normalizarModoDeDownload(downloadModo.value);
  writeStored("roquetify:download-modo", escolhido);
  // *2026-10-28 — o aviso vem do MODULO, e nao de mais uma copia das frases aqui.*
  // *Nao ha' modo que deixe a faixa sem rede: *gravar o arquivo grava tambem o
  // cache.* *(O operador: «local era para poder escutar offline e em cache tbm».)*
  if (downloadModoStatus) downloadModoStatus.textContent = fraseDoModo(escolhido);
});

// ===========================================================================
// 2026-10-28 — O FORMATO DO ARQUIVO, e porque o aviso nao e' decorativo
// ===========================================================================
// O operador nao conseguia ouvir os `.m4a`. A cura e' o MP3 — mas o MP3 e'
// uma SEGUNDA geracao de compressao: medido, 3,25 MB de m4a viram 4,82 MB de
// mp3, e o audio ja' perdeu uma vez. Dizer isso e' o minimo.
// ===========================================================================
downloadFormato?.addEventListener("change", () => {
  const escolhido = normalizarFormato(downloadFormato.value);
  writeStored("roquetify:formato-de-audio", escolhido);
  // *a frase vem do modulo — *sem uma segunda copia aqui*
  if (downloadModoStatus) downloadModoStatus.textContent = fraseDoFormato(escolhido);
});

downloadsAbrirPasta?.addEventListener("click", () => {
  const ponte = globalThis.roquetifyDesktop;
  if (!ponte?.abrirPastaDownloads) return;
  void ponte.abrirPastaDownloads()
    .then((r) => {
      if (r && r.ok === false) notify(`Não foi possível abrir a pasta: ${r.erro ?? "motivo desconhecido"}.`, true);
      else if (r?.pasta && downloadModoStatus) downloadModoStatus.textContent = `Pasta: ${r.pasta}`;
    })
    .catch(() => notify("Não foi possível abrir a pasta de downloads.", true));
});
sourceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const key = youtubeApiKey.value.trim();
  if (key && !/^[a-zA-Z0-9_-]{20,200}$/.test(key)) {
    youtubeKeyStatus.textContent = "A chave parece inválida. Cole a chave completa da YouTube Data API v3.";
    youtubeApiKey.focus();
    return;
  }
  if (key) localStorage.setItem(YOUTUBE_KEY, key);
  else localStorage.removeItem(YOUTUBE_KEY);
  remoteService.clear();
  refreshSourceSettings();
  sourceDialog.close();
  notify(key ? "YouTube conectado ao catálogo." : "Chave do YouTube removida.");
  if (activeState.view === "search" && activeState.query) runRoute();
});
youtubeKeyRemove.addEventListener("click", () => {
  youtubeApiKey.value = "";
  localStorage.removeItem(YOUTUBE_KEY);
  remoteService.clear();
  refreshSourceSettings();
  notify("Chave do YouTube removida.");
});
spotifyLinkOpen.addEventListener("click", async () => {
  const reference = spotifyLink.value.trim();
  if (!reference) {
    spotifyLinkStatus.textContent = "Cole primeiro um link ou URI do Spotify.";
    spotifyLink.focus();
    return;
  }
  spotifyLinkOpen.disabled = true;
  spotifyLinkStatus.textContent = "Consultando o Spotify oEmbed…";
  try {
    const response = await fetch(`/api/spotify-oembed?url=${encodeURIComponent(reference)}`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.item) throw new Error(payload.error || `O Spotify respondeu ${response.status}.`);
    spotifyLinkStatus.textContent = "Conteúdo oficial carregado.";
    sourceDialog.close();
    await playTrack(payload.item, [payload.item]);
    notify("Spotify Embed aberto no player.");
  } catch (error) {
    spotifyLinkStatus.textContent = error.message || "Não foi possível abrir esse link no Spotify.";
  } finally {
    spotifyLinkOpen.disabled = false;
  }
});
spotifyLink.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  spotifyLinkOpen.click();
});
youtubeStageClose.addEventListener("click", () => {
  youtubePlayer?.pauseVideo?.();
  youtubeStage.hidden = true;
  clearInterval(youtubeProgressTimer);
});
spotifyStageClose.addEventListener("click", () => {
  spotifyController?.pause?.();
  spotifyStage.hidden = true;
});
clearRecent.addEventListener("click", () => writeRecent([]));
// ===========================================================================
// O ROUTER NAO E DONO DE TODOS OS HASHES
// ===========================================================================
// MEDIDO: o skip-link "Pular para o conteudo" aponta para `#results`. O
// navegador focaliza o alvo — e **29 ms depois o foco se perde**.
//
// A causa: `hashchange` dispara, `runRoute()` roda, `parseRoute()` nao
// reconhece `results` como rota, cai no padrao, e **a tela inteira e
// re-renderizada** — levando o foco junto.
//
// **O app usa `#/` para rotas, sempre** — e `#results` nao tem barra.
// Rotas: `#/home`, `#/library`, `#/search/x`, `#/playlist/id`.
// Ancoras: `#results`, `#qualquer-coisa`.
//
// A regra: **se o hash nao comeca com `#/`, nao e uma rota** — e o router
// nao deve mexer na tela.
//
// > *Um link de acessibilidade nao pode ser interpretado como navegacao.*
window.addEventListener("hashchange", () => {
  if (!location.hash.startsWith("#/")) return;   // ancora, e nao rota
  runRoute();
});
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstall = event;
  if (!window.roquetifyDesktop) installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  installButton.hidden = true;
  sourceStatus.textContent = "Roquetify instalado neste dispositivo.";
});
window.addEventListener("beforeunload", flushPlaybackSession);

if (window.roquetifyDesktop) {
  document.body.classList.add("is-desktop");
  // =========================================================================
  // A VERSAO E UMA PROMISE — e a tela mostra o que der
  // =========================================================================
  // **Antes desta correção, o `preload.cjs` lia o `package.json` com `require`
  // de arquivo — e sob `sandbox: true` isso derrubava o preload INTEIRO.**
  //
  //     window.roquetifyDesktop ..... `undefined`      <- a ponte morta
  //
  // *Consequência medida: `"Desktop undefined · win32"` na tela, e o
  // `setMiniPlayer` — o mini player — sem existir.*
  //
  // **Agora a versão vem por IPC** (`roquetify:versao`), e chega como Promise.
  // *Enquanto ela não resolve, a tela mostra `"Desktop · win32"` — **e não
  // `"Desktop undefined"`** — porque um `undefined` no meio de uma frase é pior
  // que a frase sem o número.*
  const ponte = window.roquetifyDesktop;
  const plataforma = ponte.platform || "";
  desktopVersion.textContent = `Desktop · ${plataforma}`;
  Promise.resolve(ponte.versao).then((v) => {
    if (v) desktopVersion.textContent = `Desktop ${v} · ${plataforma}`;
  }).catch(() => { /* a tela já mostra o que dá */ });
}
if ("serviceWorker" in navigator && !window.roquetifyDesktop) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}
async function limparCacheShellParaAtualizacao() {
  try {
    if ("caches" in globalThis && typeof caches.keys === "function") {
      const nomes = await caches.keys();
      await Promise.all(
        nomes
          .filter((n) => !/audio|offline|track/i.test(String(n)))
          .map((n) => caches.delete(n).catch(() => false))
      );
    }
  } catch { /* segue */ }
  try {
    if (navigator.serviceWorker?.getRegistrations) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch { /* segue */ }
}
montarAGaleriaDeTemas();
setupQoL({
  getLibrary: readPlaylists, saveLibrary: writePlaylists, newPlaylist: criarPlaylist,
  navigatePlaylist: (id) => {
    const hash = `#/playlist/${encodeURIComponent(id)}`;
    if (location.hash === hash) void runRoute();
    else location.hash = hash;
  },
  currentPlaylist: () => acharLista(activeState.id),
  youtubeKey: () => localStorage.getItem(YOUTUBE_KEY) ?? "", notify
});
refreshDownloads();
restorePlaybackSession();
// ===========================================================================
// EQUALIZADOR NO BOOT
// ===========================================================================
// Montar os controles e aplicar o estado guardado AQUI, e nao na primeira
// abertura do painel: o usuario pode ter deixado o EQ ligado, e o ajuste
// precisa valer desde a primeira faixa — sem ele ter de reabrir o painel.
//
// `aplicarEQ` e seguro quando o EQ esta desligado com tudo em zero: a cadeia
// nem e montada, entao o caminho do audio nao muda e nenhuma AudioContext e
// criada a toa.
montarControlesEQ();
aplicarEQ();
refreshSourceSettings();
// Carrega o escopo de áudio de cada provedor AQUI, no boot, e não dentro de
// renderHome: o app pode abrir direto em #/search, #/library ou uma playlist,
// e nesses casos renderHome não roda. Pendurado lá, o aviso de amostra de
// 30s nunca apareceria —” código vivo, mas inalcançável.
// Não é aguardado de propósito: se /api/providers falhar, o app abre igual e
// os itens saem sem o selo. Quando a resposta chega, a rota atual é
// redesenhada uma vez para o selo aparecer —” renderHome tem a guarda
// `homeLoading`, então esse redesenho não refaz a busca do feed.
// Guarda explícita em vez de `audioScopes.size === 0`.
//
// A Cassandra apontou que a versão anterior era frágil: se por qualquer
// motivo o mapa já tivesse uma entrada (outro caminho que chame
// rememberProviderScopes antes, ou uma segunda chamada), `primeiraCarga`
// daria `false` e o redesenho nunca aconteceria —” o selo ficaria invisível
// na primeira abertura, que é exatamente quando o usuário repara. Uma flag
// dedicada diz o que queremos dizer: "ainda não redesenhamos por causa
// desta resposta".
let providersReRendered = false;
fetch("/api/providers", { headers: { accept: "application/json" } })
  .then((response) => (response.ok ? response.json() : null))
  .then((data) => {
    if (!data) return;
    const precisaRedesenhar = !providersReRendered;
    providersReRendered = true;
    rememberProviderScopes(data.providers);
    // Se os cards já foram desenhados antes desta resposta chegar, eles
    // nasceram sem o selo de amostra. Redesenha a rota atual uma única vez
    // para que o selo apareça —” sem isso a correção seria invisível na
    // primeira abertura, que é justamente quando o usuário repara.
    if (precisaRedesenhar) runRoute();
  })
  .catch(() => {});
if (!location.hash) { voltandoAgora = true; location.replace("#/home"); }
// O `runRoute()` daqui não é aguardado de propósito (queremos a tela
// pintando rápido), mas antes ele ficava sem tratamento: um erro dentro
// dele virava "unhandled rejection" no console e o app parecia abrir
// vazio, sem nenhuma pista. Agora a rejeição é capturada e reportada.
else Promise.resolve(runRoute()).catch((erro) => {
  console.error("Falha ao abrir a rota inicial:", erro);
  const status = document.getElementById("source-status");
  if (status) status.textContent = "Não foi possível carregar esta tela. Tente recarregar a página.";
});
updateFavoriteUI();

// ===========================================================================
// O PONTO DE DIAGNOSTICO — so LEITURA, e de proposito
// ===========================================================================
// `window.Roquetify` ja existia, congelado, com `normalizeText` e `version`.
// Aqui ele ganha o que a sonda precisa para MEDIR o motor de audio.
//
// ===========================================================================
// POR QUE SO LEITURA, E NAO O MOTOR INTEIRO
// ===========================================================================
// O motor tem `iniciarFade` e `cancelarFade` — **metodos que mudam o grafo de
// audio**. Expor isso a qualquer script da pagina seria dar controle de som a
// terceiros. O que a sonda precisa e **VER** o estado, nao MUTA-LO:
//
//   - `ganhoMestre`  -> prova que o mestre nasceu em 1 (e nao em 0, que seria
//                       silencio absoluto sem erro)
//   - `ganhoDeA/B`   -> prova que o fade esta mesmo acontecendo, com os dois
//                       ganhos seguindo a curva
//   - `disponivel`   -> prova se o grafo chegou a montar
//   - `alcaDeSaida`  -> prova que o caminho ATE o destination existe
//   - `estadoDoFade` -> prova que o cancelamento parou o fade
//
// **Um objeto novo e congelado a cada leitura**, e nao uma referencia viva ao
// motor: assim ninguem guarda `window.Roquetify.audio` e chama um metodo por
// ele depois. A leitura e um retrato, nao uma alca.
window.Roquetify = Object.freeze({
  normalizeText,
  catalogSize: catalog.length,
  version: "5.1.0",
  // =========================================================================
  // O `(10)` — e o diagnostico que faltava
  // =========================================================================
  // ***O motor tinha `disponivel` e `motivo`; *o visualizador nao tinha nada.***
  //
  // *E foi por isso que eu andei a deduzir a causa do anel vazio em vez de a ler.*
  //
  // > ### ***"Uma peca que falha em silencio obriga a adivinhar — *e adivinhar
  // > ### custou-me seis rondas."***
  //
  // ***Este retrato diz: se ha no, se ha contexto, e PORQUE nao ha.***
  // =========================================================================
  visualizador: () => Object.freeze({
    ligado: visualizadorEstado.ligado,
    estilo: visualizadorEstado.estilo,
    forma: visualizadorEstado.forma,
    sensibilidade: visualizadorEstado.sensibilidade,
    // **O no do `AnalyserNode`** - *e `null` enquanto o anel nao tiver som.*
    temNo: Boolean(visualizadorNo),
    temContextoProprio: Boolean(contextoProprio),
    estadoDoContexto: contextoProprio ? contextoProprio.state : null,
    // **E A RAZAO, quando falha** - *para nao obrigar a adivinhar.*
    motivo: motivoDoVisualizador,
    // =====================================================================
    // 2026-10-26 — ***A AMOSTRA PASSOU A SER AS BANDAS, E NAO OS BINS***
    // =====================================================================
    // *Aqui estava `visualizadorNo.bytes.slice(0, 8)`.*
    //
    // ***Com `fftSize = 256` isso eram as 8 bandas mais graves*** *(0 a
    // 1378 Hz)* — *e era isso que a sonda queria ver: se as oito primeiras
    // fossem todas `0`, nao havia som a entrar.*
    //
    // ***Com `fftSize = 4096` os mesmos `slice(0, 8)` seriam 8 bins de
    // `10,8 Hz`*** *— **0 a 86 Hz**, e na pratica os 4 primeiros seriam todos o
    // mesmo valor.* *A sonda passaria a dizer "ha' som" ou "nao ha' som" com
    // um oitavo da informacao — e a mostrar um diagnostico que parece bom.*
    //
    // > ### ***"Um `slice(0, 8)` nao quer dizer 'as oito primeiras bandas':***
    // > ### ***quer dizer 'as oito primeiras posicoes do que la' estiver'."***
    //
    // *Agora le' as **bandas agrupadas** — *que e' o que o campo fluido, o anel
    // e a batida tambem leem.* *Um diagnostico que mede outra coisa que nao a
    // que a app usa nao diagnostica a app.*
    // =====================================================================
    amostrasDoPrimeiroQuadro: visualizadorNo?.bandas
      ? Array.from(visualizadorNo.bandas.slice(0, 8))
      : null,
    // *E o tamanho REAL do quadro, para a sonda saber o que esta' a ler.*
    binsDoAnalisador: visualizadorNo?.bytes?.length ?? null,
    bandasDoAnalisador: visualizadorNo?.bandas?.length ?? null,
    // =====================================================================
    // 2026-10-26 — ***A SEGUNDA JANELA, QUE O DIAGNOSTICO NAO VIA***
    // =====================================================================
    // ***O `fftSize` subiu para `4096` e nasceu um segundo analisador de
    // `8192`.*** *Sem nada aqui, uma sonda leria `binsDoAnalisador: 2048` e
    // concluiria "esta' tudo certo" — *e o grave podia estar a ler zeros para
    // sempre, porque um analisador fora do grafo nao se queixa.*
    //
    // > ### ***"Um diagnostico que so' conhece metade das pecas nao diagnostica:***
    // > ### ***tranquiliza."***
    //
    // *O par mais importante e' `binsDoGrave` contra `janelaDoGrave`: se o mapa
    // PEDE a segunda janela e o no' nao a tem, o grave esta' a ler a principal
    // com indices da outra — *o defeito exato que esta nota existe para travar.*
    fftPrincipal: visualizadorNo?.analisador?.fftSize ?? null,
    fftDoGrave: visualizadorNo?.analisadorDoGrave?.fftSize ?? null,
    binsDoGrave: visualizadorNo?.bytesDoGrave?.length ?? null,
    // **O que o MAPA decidiu** — *e nao o que o no' construiu.*
    janelaDoGrave: visualizadorNo?.mapa?.janelaDoGrave ?? null,
    binsQueOMapaPede: visualizadorNo?.mapa?.binsDaJanela
      ? Array.from(visualizadorNo.mapa.binsDaJanela)
      : null,
    // ***E o DESACORDO, calculado aqui em vez de deixado ao olho.*** *Verdadeiro
    // quando o mapa pede duas janelas e o no' so' sabe ler uma.*
    desacordoDeJanelas: Boolean(
      visualizadorNo?.mapa?.janelaDoGrave && !visualizadorNo?.bytesDoGrave,
    ),
    canvas: visualizadorCanvas
      ? visualizadorCanvas.width + "x" + visualizadorCanvas.height
      : null,
    // =======================================================================
    // A ACCAO — e a experiencia que faltava para decidir
    // =======================================================================
    // ***MEDIDO em 22/10/2026, com `sondas/chamo-o-sincronizar-a-mao.py`:***
    //
    //     o `visualizador` NAO esta no window: ** undefined **
    //
    // > ### ***"O objeto e um `const` de modulo, e o retrato nao tem accao — logo
    // > ### eu nao conseguia ACCIONAR o laco para ver se ele responde."***
    //
    // ***E a experiencia e esta:*** *chamar o `sincronizar()` a mao.*
    // *Se o contador subir, o defeito e o **gatilho**; *se nao subir, e o **laco**.*
    //
    // > ### ***"Erro de metodo `#21`, e o mais caro: *eu media os **inputs** do
    // > ### laco em vez de o **accionar**."***
    //
    // ***E o `audio()` faz o mesmo desde o inicio*** - *so que ele expoe o
    // `alcaDeSaida`; *o visualizador passa a expor o `sincronizar`.*
    // =======================================================================
    sincronizar: () => {
      visualizador.sincronizar();
      return true;
    },
  }),
  /** Retrato do motor de crossfade. Congelado — nao da para mutar o audio por aqui. */
  audio: () => Object.freeze({
    disponivel: motorDeCrossfade.disponivel,
    motivo: motorDeCrossfade.motivo,
    ganhoMestre: motorDeCrossfade.ganhoMestre,
    ganhoDeA: motorDeCrossfade.ganhoDeA,
    ganhoDeB: motorDeCrossfade.ganhoDeB,
    emFade: motorDeCrossfade.emFade,
    fadeConcluido: motorDeCrossfade.fadeConcluido,
    saida: motorDeCrossfade.alcaDeSaida(),
    volume: donoDoVolume.valor,
    ganhoDoVolume: donoDoVolume.ganho,
  }),
  // =========================================================================
  // 2026-10-26 — ***O NO' CRU, PARA AS SONDAS PODEREM INJETAR SINAL***
  // =========================================================================
  // ***O `visualizador()` acima diz o que o no' TEM; este entrega o no'
  // mesmo.*** *E a diferenca importa para medir: com so' o retrato, uma sonda
  // consegue ver `fftSize: 8192` e **nao** consegue provar que aquele
  // analisador recebe sinal.*
  //
  // *Um `AnalyserNode` fora do grafo tem `fftSize`, tem `frequencyBinCount`, e
  // devolve zeros para sempre — *e zeros sao indistinguiveis de silencio.*
  // *So' injetando um tom conhecido no mesmo `AudioContext` e' que se separa
  // "esta' ligado e ouve" de "esta' ligado e nao ouve".*
  //
  // > ### ***"Uma peca que existe nao e' uma peca que funciona — *e so' o sinal***
  // > ### ***a atravessar prova a diferenca."***
  //
  // *Nao e' API: e' instrumento.* *O nome tem `__` a' frente para nao convidar
  // ninguem a usa-lo como contrato.*
  __noDoVisualizador: () => visualizadorNo,
});

// ===========================================================================

// ===========================================================================
// ONDA 4 — INTEGRACAO FUNCIONAL & VISUAL (PALETA, LOOP A-B, BLOQUEIOS,
//          SMART PLAYLISTS, AURA DA CAPA, CENAS DA VITRINE, HUD DE AUDIO)
// ===========================================================================
function persistirBloqueios(novoEstado) {
  bloqueiosEstado = novoEstado;
  salvarBloqueios(localStorage, bloqueiosEstado);
  renderizarBloqueados();
  if (!views.library?.hidden) renderizarPlaylistsInteligentes();
  if (!views.home?.hidden) renderHomeSections();
}

function renderizarBloqueados() {
  if (!bloqueadosHost) return;
  const legenda = bloqueadosHost.querySelector("legend") || (() => {
    const lg = document.createElement("legend");
    lg.textContent = "Itens bloqueados";
    return lg;
  })();
  const nos = [legenda];
  const total = (bloqueiosEstado.faixas?.length ?? 0) + (bloqueiosEstado.artistas?.length ?? 0);
  if (!total) {
    const vazio = document.createElement("p");
    vazio.className = "bloqueados-vazio";
    vazio.textContent = "Nenhuma faixa ou artista bloqueado. Use o menu de contexto de qualquer música para ocultar itens das sugestões.";
    nos.push(vazio);
    bloqueadosHost.replaceChildren(...nos);
    return;
  }
  const lista = document.createElement("div");
  lista.className = "bloqueados-lista";
  for (const f of bloqueiosEstado.faixas ?? []) {
    const chip = document.createElement("span");
    chip.className = "bloqueado-chip";
    const tipo = document.createElement("span");
    tipo.className = "bloqueado-chip-tipo";
    tipo.textContent = "Faixa";
    const txt = document.createElement("span");
    txt.className = "bloqueado-chip-texto";
    txt.textContent = f.artist ? `${f.title} — ${f.artist}` : (f.title || f.id || f.chave);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bloqueado-chip-remover";
    btn.replaceChildren(criarIconeSvg("0 0 16 16", ["M4 4l8 8", "M12 4l-8 8"], { tamanho: 11 }));
    btn.setAttribute("aria-label", `Desbloquear faixa ${txt.textContent}`);
    btn.addEventListener("click", () => {
      persistirBloqueios(desbloquearFaixa(bloqueiosEstado, f.chave || f.id));
      notify("Faixa desbloqueada.");
    });
    chip.append(tipo, txt, btn);
    lista.append(chip);
  }
  for (const a of bloqueiosEstado.artistas ?? []) {
    const chip = document.createElement("span");
    chip.className = "bloqueado-chip";
    const tipo = document.createElement("span");
    tipo.className = "bloqueado-chip-tipo";
    tipo.textContent = "Artista";
    const txt = document.createElement("span");
    txt.className = "bloqueado-chip-texto";
    txt.textContent = a.nome || a.chave;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bloqueado-chip-remover";
    btn.replaceChildren(criarIconeSvg("0 0 16 16", ["M4 4l8 8", "M12 4l-8 8"], { tamanho: 11 }));
    btn.setAttribute("aria-label", `Desbloquear artista ${txt.textContent}`);
    btn.addEventListener("click", () => {
      persistirBloqueios(desbloquearArtista(bloqueiosEstado, a.chave || a.nome));
      notify(`Artista "${txt.textContent}" desbloqueado.`);
    });
    chip.append(tipo, txt, btn);
    lista.append(chip);
  }
  nos.push(lista);
  bloqueadosHost.replaceChildren(...nos);
}

function renderizarPlaylistsInteligentes() {
  if (!smartPlaylistsHost) return;
  const listas = gerarPlaylistsInteligentes({
    historico: readPlaybackHistory(),
    favoritos: readFavorites(),
    baixadas: downloadedTracks,
    bloqueios: bloqueiosEstado,
  });
  if (!listas.length) {
    smartPlaylistsHost.hidden = true;
    smartPlaylistsHost.replaceChildren();
    return;
  }
  smartPlaylistsHost.hidden = false;
  const cabecalho = document.createElement("div");
  cabecalho.className = "smart-playlists-cabecalho";
  const h2 = document.createElement("h2");
  h2.textContent = "Playlists inteligentes";
  const tag = document.createElement("span");
  tag.textContent = "Geradas neste dispositivo";
  cabecalho.append(h2, tag);

  const grid = document.createElement("div");
  grid.className = "smart-playlists-grid";
  for (const pl of listas) {
    const card = document.createElement("article");
    card.className = "smart-playlist-card";
    card.style.setProperty("--smart-acento", pl.acento || "var(--brand)");

    const topo = document.createElement("div");
    topo.className = "smart-card-topo";
    const arte = document.createElement("div");
    arte.className = "smart-card-arte";
    const capas = selecionarCapasMosaico(pl.tracks);
    if (capas.length >= 2) {
      const mos = document.createElement("div");
      mos.className = "capa-mosaico-2x2";
      for (const url of capas.slice(0, 4)) {
        const img = document.createElement("img");
        img.alt = `Capa de ${pl.nome}`;
        img.loading = "lazy";
        aplicarCapa(img, url, { name: pl.nome, creator: "Roquetify" });
        mos.append(img);
      }
      arte.append(mos);
    } else if (capas.length === 1) {
      const img = document.createElement("img");
      img.alt = `Capa de ${pl.nome}`;
      img.loading = "lazy";
      aplicarCapa(img, capas[0], { name: pl.nome, creator: "Roquetify" });
      arte.append(img);
    } else {
      const mono = document.createElement("span");
      mono.textContent = pl.nome.slice(0, 2).toUpperCase();
      mono.setAttribute("aria-hidden", "true");
      arte.append(mono);
    }

    const cabeca = document.createElement("div");
    cabeca.className = "smart-card-cabeca";
    const titulo = document.createElement("h3");
    titulo.className = "smart-card-titulo";
    titulo.textContent = pl.nome;
    const sub = document.createElement("p");
    sub.className = "smart-card-sub";
    sub.textContent = pl.subtitulo;
    cabeca.append(titulo, sub);
    topo.append(arte, cabeca);

    const meta = document.createElement("div");
    meta.className = "smart-card-meta";
    const fxTxt = pl.totalFaixas === 1 ? "1 faixa" : `${pl.totalFaixas} faixas`;
    meta.textContent = pl.duracaoTotalSeg > 0 ? `${fxTxt} · ${formatTime(pl.duracaoTotalSeg)}` : fxTxt;

    const acoes = document.createElement("div");
    acoes.className = "smart-card-acoes";
    const btnTocar = document.createElement("button");
    btnTocar.type = "button";
    btnTocar.className = "smart-btn-tocar";
    btnTocar.textContent = "Ouvir";
    btnTocar.setAttribute("aria-label", `Ouvir playlist inteligente ${pl.nome}`);
    btnTocar.addEventListener("click", () => {
      if (pl.tracks[0]) playTrack(pl.tracks[0], pl.tracks);
    });
    const btnSalvar = document.createElement("button");
    btnSalvar.type = "button";
    btnSalvar.className = "smart-btn-salvar";
    btnSalvar.textContent = "Salvar";
    btnSalvar.setAttribute("aria-label", `Salvar ${pl.nome} como playlist`);
    btnSalvar.addEventListener("click", () => {
      let listasAtuais = readPlaylists();
      let criada = criarPlaylist(pl.nome, listasAtuais);
      listasAtuais = [...listasAtuais, criada];
      for (const faixa of pl.tracks) {
        listasAtuais = adicionarFaixa(listasAtuais, criada.id, storeableTrack(faixa));
      }
      writePlaylists(listasAtuais);
      renderPlaylistSection();
      renderSidebarPlaylists();
      notify(`Playlist "${criada.nome}" salva na sua biblioteca.`);
    });
    acoes.append(btnTocar, btnSalvar);
    card.append(topo, meta, acoes);
    grid.append(card);
  }
  smartPlaylistsHost.replaceChildren(cabecalho, grid);
}

function atualizarUILoopAB() {
  const est = loopAB.estado();
  if (abLoopBtnA) {
    abLoopBtnA.classList.toggle("ativo", est.a !== null);
    abLoopBtnA.setAttribute("aria-pressed", String(est.a !== null));
  }
  if (abLoopBtnB) {
    abLoopBtnB.classList.toggle("ativo", est.b !== null);
    abLoopBtnB.setAttribute("aria-pressed", String(est.b !== null));
  }
  if (abLoopStatus) {
    abLoopStatus.textContent = est.ativo ? est.rotulo : (est.a !== null ? est.rotulo : "Inativo");
    abLoopStatus.classList.toggle("ativo", est.ativo);
  }
  pintarWaveforms();
}

function marcarPontoLoopA() {
  if (!currentTrack || currentTrack.isLive) {
    notify("Escolha uma faixa para marcar o ponto A.");
    return;
  }
  const est = loopAB.definirA(activePosition(), activeDuration());
  atualizarUILoopAB();
  notify(est.rotulo);
}

function marcarPontoLoopB() {
  if (!currentTrack || currentTrack.isLive) {
    notify("Escolha uma faixa para marcar o ponto B.");
    return;
  }
  const est = loopAB.definirB(activePosition(), activeDuration());
  atualizarUILoopAB();
  notify(est.ativo ? est.rotulo : "Avance um pouco depois do ponto A para definir B.");
}

function limparLoopAB() {
  loopAB.limpar();
  atualizarUILoopAB();
  notify("Loop A–B limpo.");
}

abLoopBtnA?.addEventListener("click", marcarPontoLoopA);
abLoopBtnB?.addEventListener("click", marcarPontoLoopB);
abLoopBtnClear?.addEventListener("click", limparLoopAB);

if (skipSilenceToggle) {
  skipSilenceToggle.checked = skipSilenceEnabled;
  skipSilenceToggle.addEventListener("change", () => {
    skipSilenceEnabled = Boolean(skipSilenceToggle.checked);
    writeStored(SKIP_SILENCE_KEY, skipSilenceEnabled);
    notify(skipSilenceEnabled ? "Pular silêncio final ativado." : "Pular silêncio final desativado.");
  });
}

lyricsCopyButton?.addEventListener("click", async () => {
  const textoLimpo = lyricsLines
    .filter((l) => l && !ehLinhaInstrumental(l) && l.text)
    .map((l) => l.text)
    .join("\n");
  if (!textoLimpo) {
    notify("Nenhuma letra carregada para copiar.");
    return;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(textoLimpo);
    } else {
      const ta = document.createElement("textarea");
      ta.value = textoLimpo;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    lyricsCopyButton.classList.add("is-copiado");
    lyricsCopyButton.textContent = "Copiada";
    setTimeout(() => {
      lyricsCopyButton.classList.remove("is-copiado");
      lyricsCopyButton.textContent = "Copiar letra";
    }, 1600);
    notify("Letra copiada para a área de transferência.");
  } catch {
    notify("Não foi possível copiar a letra neste ambiente.", true);
  }
});

function atualizarAuraDaFaixa(item, imgEl = playerArt) {
  const fallback = paletaDeterministicaDaFaixa(item);
  const paleta = extrairPaletaDaImagem(imgEl, item) || fallback;
  aplicarAuraNoDocumento(document, paleta, auraCapaAtiva);
}

playerArt?.addEventListener("load", () => {
  if (currentTrack) atualizarAuraDaFaixa(currentTrack, playerArt);
});

if (prefAuraCapa) {
  prefAuraCapa.checked = auraCapaAtiva;
  prefAuraCapa.addEventListener("change", () => {
    auraCapaAtiva = Boolean(prefAuraCapa.checked);
    salvarPreferenciaAura(localStorage, auraCapaAtiva);
    atualizarAuraDaFaixa(currentTrack || featuredTrack || { name: "Roquetify" }, playerArt);
    notify(auraCapaAtiva ? "Aura dinâmica da capa ativada." : "Aura dinâmica da capa desativada.");
  });
}

function aplicarCenaVitrine(cena) {
  cenaVitrineAtual = ROTULOS_CENA_VITRINE[cena] ? cena : "padrao";
  const vtrEl = byId("vitrine");
  if (vtrEl) vtrEl.dataset.vitrineCena = cenaVitrineAtual;
  if (vtrCenaToggle) vtrCenaToggle.textContent = ROTULOS_CENA_VITRINE[cenaVitrineAtual];
  salvarCenaVitrine(localStorage, cenaVitrineAtual);
  invalidarMedidasDoDisco();
  invalidarDimensoesWaveform();
  if (cenaVitrineAtual === "cinema") agendarIdleCinemaVitrine();
  else cancelarIdleCinemaVitrine();
}

function alternarCenaDaVitrine() {
  const prox = proximaCenaVitrine(cenaVitrineAtual);
  aplicarCenaVitrine(prox);
  notify(ROTULOS_CENA_VITRINE[prox]);
}

vtrCenaToggle?.addEventListener("click", alternarCenaDaVitrine);
aplicarCenaVitrine(cenaVitrineAtual);
atualizarAuraDaFaixa({ name: "Roquetify" }, null);

function atualizarSeloDeAudio() {
  if (!playerAudioBadge) return;
  const selo = descreverSeloDeAudio({
    eqAtivo: Boolean(eqEstado?.ativo),
    eqPreset: eqEstado?.preset ?? "plano",
    efeitoDsp: eqCadeia?.efeitoAtivo ?? "desligado",
    isOffline: Boolean(currentTrack?.offlinePlayback),
    sourceLabel: currentTrack ? nomeDaFonte(currentTrack) : "",
  });
  if (!selo.texto) {
    playerAudioBadge.hidden = true;
    playerAudioBadge.textContent = "";
    playerAudioBadge.classList.remove("is-destaque");
    return;
  }
  playerAudioBadge.hidden = false;
  playerAudioBadge.textContent = selo.texto;
  playerAudioBadge.title = selo.titulo;
  playerAudioBadge.classList.toggle("is-destaque", Boolean(selo.destaque));
}

playerAudioBadge?.addEventListener("click", () => {
  eqToggle?.click();
});

function atualizarSpotlightTocando() {
  const idAtual = currentTrack?.id ?? "";
  for (const el of document.querySelectorAll(".album-card[data-item-id], .home-cartao[data-item-id]")) {
    el.classList.toggle("is-playing", Boolean(idAtual) && el.dataset.itemId === idAtual);
  }
  for (const antiga of [...linhasComAnimacaoAtiva]) {
    if (!antiga.isConnected) pausarAnimacoesMiniaturaDaLinha(antiga);
  }
  for (const linha of document.querySelectorAll(".track-row[data-item-id], .library-row[data-item-id]")) {
    aplicarEstadoVisualNaLinha(linha);
  }
}

try {
  consultaMovimentoReduzido()?.addEventListener?.("change", () => {
    atualizarSpotlightTocando();
  });
} catch { /* matchMedia indisponivel */ }

function vincularHoverWaveform(trilhaEl, tooltipEl) {
  if (!trilhaEl || !tooltipEl) return;
  trilhaEl.addEventListener("pointermove", (ev) => {
    const dur = activeDuration();
    if (!currentTrack || currentTrack.isLive || !Number.isFinite(dur) || dur <= 0) {
      tooltipEl.hidden = true;
      return;
    }
    const rect = trilhaEl.getBoundingClientRect();
    if (!rect.width) return;
    const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    waveformHoverFracao = frac;
    tooltipEl.hidden = false;
    tooltipEl.textContent = formatTime(frac * dur);
    tooltipEl.style.setProperty("--hover-x", `${Math.round(frac * 100)}%`);
    pintarWaveforms();
  });
  trilhaEl.addEventListener("pointerleave", () => {
    waveformHoverFracao = null;
    tooltipEl.hidden = true;
    pintarWaveforms();
  });
}

vincularHoverWaveform(playerProgress?.closest(".timeline-trilha"), playerHoverTime);
vincularHoverWaveform(byId("vtr-progresso")?.closest(".timeline-trilha"), vtrHoverTime);

function aplicarTemaPeloComando(idTema, nomeTema) {
  const seletor = byId("appearance-theme");
  if (seletor && !seletor.options.length) montarAGaleriaDeTemas();
  if (seletor) {
    seletor.value = idTema;
    seletor.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    document.documentElement.setAttribute("data-theme", idTema);
  }
  notify(`Tema aplicado: ${nomeTema}`);
}

function aplicarPaletaPedraoPeloComando(paleta) {
  const selAcento = byId("appearance-accent");
  const inpCustom = byId("appearance-custom-accent");
  if (selAcento && inpCustom) {
    selAcento.value = "custom";
    selAcento.dispatchEvent(new Event("change", { bubbles: true }));
    inpCustom.value = paleta.cor;
    inpCustom.dispatchEvent(new Event("change", { bubbles: true }));
  }
  notify(`Paleta aplicada: ${paleta.nome}`);
}

function construirCatalogoDeComandos() {
  const itens = [
    { id: "acao:play-pause", categoria: "Reprodução", titulo: activePaused() ? "Tocar faixa atual" : "Pausar reprodução", atalho: "Espaço", executar: () => { if (activePaused()) playActive(); else pauseActive(); } },
    { id: "acao:next", categoria: "Reprodução", titulo: "Próxima faixa", atalho: "Ctrl+→", executar: () => playAdjacent(1) },
    { id: "acao:prev", categoria: "Reprodução", titulo: "Faixa anterior", atalho: "Ctrl+←", executar: () => irParaFaixaAnteriorOuReiniciar() },
    ...criarComandosRapidosOnda8({
      alternarTelaCheiaVitrine: () => {
        if (!vitrine?.estaAberta?.()) alternarAVitrine();
        void alternarTelaCheiaReal();
      },
      abrirSyncWifiLan: () => abrirDialogoLanSync(),
      verificarAtualizacoesApp: () => { void verificarAtualizacoesDoApp({ abrirDialogo: true }); },
      adicionarPastaMusicasPc: () => {
        if (activeState.view !== "library") location.hash = "#/library";
        void acionarAdicionarPastaLocalPC();
      },
      alternarModoKaraoke: () => {
        const proximoId = (eqCadeia.efeitoAtivo ?? dspEfeitoPersistido) === "karaoke" ? "desligado" : "karaoke";
        aplicarChipDspGlobal(proximoId, proximoId === "karaoke" ? "Karaokê" : "Normal");
      },
      conectarGoogleESpotify: () => {
        byId("playlist-import-open")?.click();
        setTimeout(() => byId("conectar-ambas-contas")?.click(), 80);
      },
    }),
    { id: "acao:shuffle", categoria: "Reprodução", titulo: shuffleEnabled ? "Desativar ordem aleatória (restaurar fila)" : "Ativar ordem aleatória (Fisher-Yates)", executar: () => playerShuffle?.click() },
    { id: "acao:vitrine", categoria: "Visual", titulo: "Abrir ou fechar Vitrine em tela cheia", atalho: "V", executar: () => { if (miniPlayerEnabled) void toggleMiniPlayer(false, { abrirVitrineAoSair: true }); else alternarAVitrine(); } },
    { id: "acao:cena-vitrine", categoria: "Visual", titulo: `Alternar cena da Vitrine (${ROTULOS_CENA_VITRINE[cenaVitrineAtual]})`, atalho: "C", executar: () => alternarCenaDaVitrine() },
    { id: "acao:estudio-vitrine", categoria: "Estúdio", titulo: "Estúdio Glass na Vitrine (EQ + Espectro + Velocidade/Tom)", atalho: "E", executar: () => { if (!vitrine?.estaAberta?.()) alternarAVitrine(); byId("vtr-estudio-toggle")?.click(); } },
    { id: "acao:exportar-lrc", categoria: "Estúdio", titulo: "Baixar letra sincronizada (.lrc)", executar: () => byId("lyrics-export-lrc")?.click() },
    {
      id: "acao:aura-capa",
      categoria: "Visual",
      titulo: auraCapaAtiva ? "Desativar Aura Dinâmica da Capa" : "Ativar Aura Dinâmica da Capa",
      executar: () => {
        auraCapaAtiva = !auraCapaAtiva;
        salvarPreferenciaAura(localStorage, auraCapaAtiva);
        if (prefAuraCapa) prefAuraCapa.checked = auraCapaAtiva;
        atualizarAuraDaFaixa(currentTrack || featuredTrack || { name: "Roquetify" }, playerArt);
        notify(auraCapaAtiva ? "Aura dinâmica ativada." : "Aura dinâmica desativada.");
      },
    },
    { id: "acao:loop-a", categoria: "Estúdio", titulo: "Loop A–B: Marcar ponto A", atalho: "[", executar: () => marcarPontoLoopA() },
    { id: "acao:loop-b", categoria: "Estúdio", titulo: "Loop A–B: Marcar ponto B", atalho: "]", executar: () => marcarPontoLoopB() },
    { id: "acao:loop-clear", categoria: "Estúdio", titulo: "Loop A–B: Limpar marcação", atalho: "\\", executar: () => limparLoopAB() },
    { id: "acao:eq", categoria: "Estúdio", titulo: "Abrir ou fechar Equalizador & DSP", executar: () => eqToggle?.click() },
    { id: "acao:letra", categoria: "Painel", titulo: "Abrir ou fechar Letra sincronizada", executar: () => lyricsToggle?.click() },
    { id: "acao:copiar-letra", categoria: "Painel", titulo: "Copiar letra atual", executar: () => lyricsCopyButton?.click() },
    { id: "acao:fila", categoria: "Painel", titulo: "Abrir ou fechar Fila", executar: () => queueToggle?.click() },
    { id: "acao:mais-ouvidos", categoria: "Painel", titulo: "Abrir Retrospectiva / Mais ouvidos", executar: () => alternarOMaisOuvidos() },
    { id: "acao:preferencias", categoria: "Painel", titulo: "Abrir Preferências e Aparência", executar: () => byId("source-settings")?.click() },
    {
      id: "acao:conta-google",
      categoria: "Contas",
      titulo: "Entrar com Google / Playlists do YouTube",
      palavrasChave: ["google", "youtube", "login", "conta", "oauth", "playlist", "importar"],
      executar: () => {
        const atalho = byId("config-abrir-google");
        if (atalho) {
          atalho.click();
          return;
        }
        byId("playlist-import-open")?.click();
        const alvo = byId("youtube-connect");
        alvo?.scrollIntoView?.({ block: "center" });
        alvo?.focus?.();
      },
    },
    {
      id: "acao:conta-spotify",
      categoria: "Contas",
      titulo: "Conectar Spotify / Importar playlist do Spotify",
      palavrasChave: ["spotify", "login", "conta", "oauth", "playlist", "importar"],
      executar: () => {
        const atalho = byId("config-abrir-spotify");
        if (atalho) {
          atalho.click();
          return;
        }
        byId("playlist-import-open")?.click();
        const alvo = byId("spotify-connect");
        alvo?.scrollIntoView?.({ block: "center" });
        alvo?.focus?.();
      },
    },
    {
      id: "acao:importar-playlist",
      categoria: "Biblioteca",
      titulo: "Importar playlist (link ou arquivo JSON/CSV)",
      palavrasChave: ["importar", "playlist", "csv", "json", "deezer", "link"],
      executar: () => byId("playlist-import-open")?.click(),
    },
    { id: "nav:home", categoria: "Navegação", titulo: "Ir para Início", executar: () => { window.location.hash = "#/home"; } },
    { id: "nav:search", categoria: "Navegação", titulo: "Ir para Buscar", atalho: "/", executar: () => { window.location.hash = "#/search"; input?.focus(); } },
    { id: "nav:library", categoria: "Navegação", titulo: "Ir para Biblioteca e Playlists Inteligentes", executar: () => { window.location.hash = "#/library"; } },
    { id: "nav:history", categoria: "Navegação", titulo: "Ir para Recentes", executar: () => { window.location.hash = "#/history"; } },
    { id: "nav:curtidas", categoria: "Navegação", titulo: "Ir para Músicas curtidas", executar: () => { window.location.hash = "#/playlist/local-curtidas"; } },
  ];

  const listaTemas = temasValidos(globalThis.RoquetifyAppearance?.TEMAS);
  for (const tema of listaTemas) {
    itens.push({
      id: `tema:${tema.id}`,
      categoria: "Tema",
      titulo: `Tema: ${tema.nome}`,
      subtitulo: `${tema.origem} · ${tema.credito}`,
      palavrasChave: [tema.id, tema.nome, tema.origem],
      executar: () => aplicarTemaPeloComando(tema.id, tema.nome),
    });
  }

  for (const pal of PALETAS_PEDRAO) {
    itens.push({
      id: `paleta:${pal.id}`,
      categoria: "Paleta",
      titulo: `Destaque: ${pal.nome}`,
      subtitulo: pal.cor,
      palavrasChave: [pal.id, pal.nome, pal.cor],
      executar: () => aplicarPaletaPedraoPeloComando(pal),
    });
  }

  for (const nome of [...NOMES_DE_PRESET, ...NOMES_PRESETS_ESTUDIO]) {
    const rot = ROTULOS_PRESET_ESTUDIO[nome] ?? (nome.charAt(0).toUpperCase() + nome.slice(1));
    itens.push({
      id: `eq:${nome}`,
      categoria: "Equalizador",
      titulo: `EQ Preset: ${rot}`,
      palavrasChave: [nome, rot, "equalizador", "audio"],
      executar: () => {
        if (eqPreset) {
          eqPreset.value = nome;
          eqPreset.dispatchEvent(new Event("change", { bubbles: true }));
        }
      },
    });
  }

  for (const fx of CHIPS_DSP_ESTUDIO) {
    itens.push({
      id: `dsp:${fx.id}`,
      categoria: "DSP",
      titulo: `Efeito DSP: ${fx.rotulo}`,
      palavrasChave: [fx.id, fx.rotulo, "efeito", "audio"],
      executar: () => {
        const btn = eqDspEfeitos?.querySelector(`[data-efeito="${fx.id}"]`);
        if (btn) btn.click();
      },
    });
  }

  for (const [valor, rot] of [["15", "15 min"], ["30", "30 min"], ["45", "45 min"], ["60", "60 min"], ["end-of-track", "Fim da faixa"], ["0", "Desativar"]]) {
    itens.push({
      id: `sleep:${valor}`,
      categoria: "Temporizador",
      titulo: `Temporizador de sono: ${rot}`,
      palavrasChave: ["sleep", "sono", "timer", rot],
      executar: () => {
        if (sleepTimer) {
          sleepTimer.value = valor;
          sleepTimer.dispatchEvent(new Event("change", { bubbles: true }));
        }
      },
    });
  }

  for (const pl of readPlaylists().slice(0, 20)) {
    itens.push({
      id: `playlist:${pl.id}`,
      categoria: "Playlist",
      titulo: pl.nome,
      subtitulo: `${pl.faixas?.length ?? 0} faixas`,
      executar: () => { window.location.hash = `#/playlist/${encodeURIComponent(pl.id)}`; },
    });
  }

  for (const faixa of queueTracks.slice(0, 15)) {
    if (!faixa?.name) continue;
    itens.push({
      id: `fila:${occurrenceKey(faixa)}`,
      categoria: "Fila",
      titulo: faixa.name,
      subtitulo: faixa.creator || "",
      executar: () => playTrack(faixa, queueTracks),
    });
  }

  return itens;
}

if (commandPaletteDialog) {
  paletaDeComandos = criarPaletaDeComandos({
    dialogEl: commandPaletteDialog,
    obterComandos: construirCatalogoDeComandos,
  });
}

commandPaletteToggle?.addEventListener("click", () => {
  paletaDeComandos?.abrir();
});

renderizarBloqueados();
atualizarUILoopAB();
atualizarSeloDeAudio();

// ===========================================================================
// ONDA 5 — ESTUDIO GLASS NA VITRINE, TEMPO & PITCH (preservesPitch),
//          VOLUME NA VITRINE, EXPORTACAO .LRC E SAIDA DE AUDIO (setSinkId)
// ===========================================================================
// (Refs e estado declarados no bloco superior para evitar TDZ em boot.)

function aplicarTempoETomGlobal(parcial = {}, { silencioso = false } = {}) {
  tempoPitchEstado = normalizarTempoETom({ ...tempoPitchEstado, ...parcial });
  writeStored(TEMPO_PITCH_KEY, tempoPitchEstado);
  aplicarVelocidadeETomNoAudio(audio, tempoPitchEstado);
  aplicarVelocidadeETomNoAudio(byId("audio-player-b"), tempoPitchEstado);
  youtubePlayer?.setPlaybackRate?.(tempoPitchEstado.velocidade);

  if (vtrTempoSlider) vtrTempoSlider.value = String(tempoPitchEstado.velocidade);
  if (vtrTempoValor) vtrTempoValor.textContent = formatarRotuloVelocidade(tempoPitchEstado.velocidade, tempoPitchEstado.manterTomOriginal);
  if (vtrPreservesPitch) vtrPreservesPitch.checked = tempoPitchEstado.manterTomOriginal;
  if (toolsPreservesPitch) toolsPreservesPitch.checked = tempoPitchEstado.manterTomOriginal;
  if (playbackSpeed) {
    const optExata = [...playbackSpeed.options].find((o) => Math.abs(Number(o.value) - tempoPitchEstado.velocidade) < 0.01);
    if (optExata) playbackSpeed.value = optExata.value;
  }
  atualizarPosicaoNaTelaDeBloqueio();
  if (!silencioso) {
    notify(`Velocidade ${formatarRotuloVelocidade(tempoPitchEstado.velocidade, tempoPitchEstado.manterTomOriginal)}`);
  }
}

vtrTempoSlider?.addEventListener("input", () => {
  aplicarTempoETomGlobal({ velocidade: Number(vtrTempoSlider.value) }, { silencioso: true });
});
vtrTempoSlider?.addEventListener("change", () => {
  aplicarTempoETomGlobal({ velocidade: Number(vtrTempoSlider.value) });
  savePlaybackSession();
});
vtrTempoReset?.addEventListener("click", () => {
  aplicarTempoETomGlobal({ velocidade: 1, manterTomOriginal: true });
  savePlaybackSession();
});
vtrPreservesPitch?.addEventListener("change", () => {
  aplicarTempoETomGlobal({ manterTomOriginal: Boolean(vtrPreservesPitch.checked) });
});
toolsPreservesPitch?.addEventListener("change", () => {
  aplicarTempoETomGlobal({ manterTomOriginal: Boolean(toolsPreservesPitch.checked) });
});
audio.addEventListener("loadedmetadata", () => {
  aplicarVelocidadeETomNoAudio(audio, tempoPitchEstado);
});
audio.addEventListener("loadstart", () => {
  if (isYouTubeTrack() || isSpotifyTrack()) return;
  audioAguardandoStream = true;
  atualizarSpotlightTocando();
});
audio.addEventListener("playing", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
});
audio.addEventListener("emptied", () => {
  audioAguardandoStream = false;
  atualizarSpotlightTocando();
});
audio.addEventListener("play", () => {
  aplicarVelocidadeETomNoAudio(audio, tempoPitchEstado);
});
aplicarTempoETomGlobal(tempoPitchEstado, { silencioso: true });
if (dspEfeitoPersistido && dspEfeitoPersistido !== "desligado" && EFEITOS_DSP[dspEfeitoPersistido]) {
  try {
    eqCadeia.aplicarEfeitoDSP?.(dspEfeitoPersistido, EFEITOS_DSP[dspEfeitoPersistido]?.padrao ?? {});
    sincronizarChipsDsp(dspEfeitoPersistido);
    atualizarSeloDeAudio();
  } catch { /* segue */ }
}

if (vtrVolume) {
  vtrVolume.value = String(donoDoVolume.valor);
  vtrVolume.addEventListener("input", () => {
    donoDoVolume.definir(Number(vtrVolume.value));
    savePlaybackSession();
  });
}

let vtrEstudioPicos = new Float32Array(48);

function desenharCanvasDoEstudio(dtMs = INTERVALO_MS) {
  if (!vtrEqCanvas || !vtrEstudioCard || vtrEstudioCard.hidden) return;
  if (!audio.paused && !visualizadorNo && !motivoDoVisualizador) {
    pendurarOVisualizadorNoGrafo();
  }
  if (visualizadorNo && !audio.paused && !visualizadorEstado?.ligado) {
    lerAsBandas(visualizadorNo);
  }
  const bandasAtuais = audio.paused ? [] : (visualizadorNo?.bandas ?? []);
  vtrEstudioPicos = atualizarPicosHold(bandasAtuais, vtrEstudioPicos, dtMs);
  const tema = document.documentElement?.dataset?.theme ?? "";
  const temaClaro = tema === "hazy" || tema === "paper" || tema === "mint";
  const corMarca = lerCorMarcaCacheada();
  desenharCurvaEEspectroEQ(vtrEqCanvas, {
    bandas: bandasAtuais,
    picos: vtrEstudioPicos,
    ganhosDb: eqEstado?.ganhos ?? [],
    eqAtivo: Boolean(eqEstado?.ativo),
    corMarca,
    temaClaro,
  });
}

function pararLoopEstudioVitrine() {
  if (vtrEstudioRafId) {
    cancelAnimationFrame(vtrEstudioRafId);
    vtrEstudioRafId = 0;
  }
}

function iniciarLoopEstudioVitrine() {
  desenharCanvasDoEstudio(INTERVALO_MS);
  if (audio.paused || document.hidden) return;
  if (vtrEstudioRafId || typeof requestAnimationFrame !== "function") return;
  vtrEstudioUltimoMs = 0;
  const passoEstudio = (agora) => {
    if (!vtrEstudioCard || vtrEstudioCard.hidden || !vitrine?.estaAberta?.() || audio.paused || document.hidden) {
      vtrEstudioRafId = 0;
      return;
    }
    const dtMs = vtrEstudioUltimoMs ? (agora - vtrEstudioUltimoMs) : INTERVALO_MS;
    if (!vtrEstudioUltimoMs || dtMs >= INTERVALO_MS) {
      vtrEstudioUltimoMs = agora;
      desenharCanvasDoEstudio(dtMs);
    }
    vtrEstudioRafId = requestAnimationFrame(passoEstudio);
  };
  vtrEstudioRafId = requestAnimationFrame(passoEstudio);
}

function montarEstudioDaVitrine() {
  if (vtrEqPreset && eqPreset && !vtrEqPreset.options.length) {
    for (const child of eqPreset.children) {
      vtrEqPreset.append(child.cloneNode(true));
    }
    vtrEqPreset.value = eqEstado.preset;
    vtrEqPreset.addEventListener("change", () => {
      eqPreset.value = vtrEqPreset.value;
      eqPreset.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  if (vtrEqBands && !vtrEqBands.children.length) {
    vtrEqBands.replaceChildren(...BANDAS.map((hz, i) => {
      const col = document.createElement("div");
      col.className = "vtr-eq-col";
      const out = document.createElement("output");
      out.className = "vtr-eq-db";
      out.textContent = formatarGanho(eqEstado.ganhos[i] ?? 0);
      const slider = document.createElement("input");
      slider.type = "range";
      slider.className = "vtr-eq-slider";
      slider.dataset.vtrBanda = String(i);
      slider.min = String(GANHO_MINIMO);
      slider.max = String(GANHO_MAXIMO);
      slider.step = "0.5";
      slider.value = String(eqEstado.ganhos[i] ?? 0);
      const rotuloTxt = ROTULOS_EQ_10[i] ?? (hz >= 1000 ? `${hz / 1000}k` : String(hz));
      slider.setAttribute("aria-label", `Equalizador ${rotuloTxt} Hz`);
      slider.addEventListener("input", () => {
        const novosGanhos = normalizarGanhos(eqEstado.ganhos.with(i, Number(slider.value)));
        eqEstado = { ...eqEstado, preset: "personalizado", ganhos: novosGanhos, ativo: true };
        eqAtivo.checked = true;
        aplicarEQ();
      });
      slider.addEventListener("dblclick", () => {
        slider.value = "0";
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const lbl = document.createElement("span");
      lbl.className = "vtr-eq-hz";
      lbl.textContent = rotuloTxt;
      col.append(out, slider, lbl);
      return col;
    }));
  }
}

function sincronizarEstudioDaVitrine() {
  if (vtrEqPreset) {
    if (eqEstado.preset === "personalizado" && !vtrEqPreset.querySelector('option[value="personalizado"]')) {
      const opt = document.createElement("option");
      opt.value = "personalizado";
      opt.textContent = "Personalizado";
      vtrEqPreset.append(opt);
    }
    vtrEqPreset.value = eqEstado.preset;
  }
  if (vtrEqPower) {
    vtrEqPower.setAttribute("aria-pressed", String(Boolean(eqEstado.ativo)));
    vtrEqPower.textContent = eqEstado.ativo ? "Ativo" : "Desligado";
  }
  if (vtrEqBands) {
    vtrEqBands.querySelectorAll(".vtr-eq-col").forEach((col, i) => {
      const val = eqEstado.ganhos[i] ?? 0;
      const s = col.querySelector('input[type="range"]');
      if (s && Number(s.value) !== val) s.value = String(val);
      const o = col.querySelector("output");
      if (o) o.textContent = formatarGanho(val);
    });
  }
  desenharCanvasDoEstudio();
}

function fecharEstudioDaVitrine() {
  if (!vtrEstudioCard || vtrEstudioCard.hidden) return false;
  vtrEstudioCard.hidden = true;
  if (vitrineEl) vitrineEl.dataset.estudio = "fechado";
  vtrEstudioToggle?.setAttribute("aria-pressed", "false");
  pararLoopEstudioVitrine();
  return true;
}

vtrEqPower?.addEventListener("click", () => {
  eqEstado = { ...eqEstado, ativo: !eqEstado.ativo };
  aplicarEQ();
  notify(eqEstado.ativo ? "Equalizador ligado." : "Equalizador desligado.");
});

vtrEstudioToggle?.addEventListener("click", () => {
  if (!vtrEstudioCard) return;
  const abrirAgora = vtrEstudioCard.hidden;
  if (abrirAgora) {
    const painelAjustes = byId("vtr-visual-ajustes");
    if (painelAjustes && !painelAjustes.hidden) {
      byId("vtr-visual-painel")?.click();
    }
    montarEstudioDaVitrine();
    vtrEstudioCard.hidden = false;
    if (vitrineEl) vitrineEl.dataset.estudio = "aberto";
    vtrEstudioToggle.setAttribute("aria-pressed", "true");
    sincronizarEstudioDaVitrine();
    iniciarLoopEstudioVitrine();
  } else {
    fecharEstudioDaVitrine();
  }
});

byId("playlist-import-token-form")?.addEventListener("submit", (e) => e.preventDefault());

vtrVisualPainel?.addEventListener("click", () => {
  if (vtrEstudioCard && !vtrEstudioCard.hidden) {
    fecharEstudioDaVitrine();
  }
});

function sincronizarBotaoExportarLrc() {
  if (!lyricsExportLrc) return;
  const temSincronizada = lyricsLines.some((l) => l && l.time !== null && !ehLinhaInstrumental(l) && l.text);
  lyricsExportLrc.hidden = !temSincronizada;
}

lyricsExportLrc?.addEventListener("click", () => {
  const deslocSeg = Number.isFinite(lyricsOffset) ? lyricsOffset : 0;
  const linhasParaLrc = lyricsLines
    .filter((l) => l && l.time !== null && !ehLinhaInstrumental(l) && l.text)
    .map((l) => ({
      ms: Math.max(0, Math.round((Number(l.time) + deslocSeg) * 1000)),
      text: l.text,
      ...(Array.isArray(l.palavras) && l.palavras.length
        ? { words: l.palavras.map((w) => ({ ms: Math.max(0, Math.round((Number(w.time ?? l.time) + deslocSeg) * 1000)), text: w.text })) }
        : {}),
    }));
  const conteudoLrc = exportarLinhasParaLrc(linhasParaLrc, {
    title: currentTrack?.name ?? "",
    artist: currentTrack?.creator ?? "",
    album: currentTrack?.albumName ?? currentTrack?.album ?? "",
  });
  if (!conteudoLrc) {
    notify("Não há letra sincronizada carregada para exportar.", true);
    return;
  }
  const baseNome = `${currentTrack?.creator || "Roquetify"} - ${currentTrack?.name || "letra"}`
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .trim()
    .slice(0, 90) || "letra";
  const blob = new Blob([conteudoLrc], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${baseNome}.lrc`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`Letra exportada como "${baseNome}.lrc".`);
});

async function atualizarDispositivosDeSaida() {
  if (!eqSinkWrap || !eqOutputDevice) return;
  const suportaSink = typeof HTMLMediaElement !== "undefined"
    && "setSinkId" in HTMLMediaElement.prototype
    && typeof navigator?.mediaDevices?.enumerateDevices === "function";
  if (!suportaSink) {
    eqSinkWrap.hidden = true;
    return;
  }
  try {
    const lista = await navigator.mediaDevices.enumerateDevices();
    const saidas = lista.filter((d) => d.kind === "audiooutput" && d.deviceId);
    if (!saidas.length) {
      eqSinkWrap.hidden = true;
      return;
    }
    const atual = audio.sinkId || "default";
    eqOutputDevice.replaceChildren(...saidas.map((d, idx) => {
      const opt = document.createElement("option");
      opt.value = d.deviceId;
      opt.textContent = d.label || (d.deviceId === "default" ? "Saída padrão do sistema" : `Saída de áudio ${idx + 1}`);
      return opt;
    }));
    eqOutputDevice.value = saidas.some((d) => d.deviceId === atual) ? atual : saidas[0].deviceId;
    eqSinkWrap.hidden = false;
  } catch {
    eqSinkWrap.hidden = true;
  }
}

eqOutputDevice?.addEventListener("change", async () => {
  const sinkId = eqOutputDevice.value;
  try {
    if (typeof audio.setSinkId === "function") await audio.setSinkId(sinkId);
    const audioB = byId("audio-player-b");
    if (audioB && typeof audioB.setSinkId === "function") await audioB.setSinkId(sinkId);
    await barramentoAudio?.definirDispositivoSaida?.(sinkId);
    const rotulo = eqOutputDevice.options[eqOutputDevice.selectedIndex]?.textContent || "selecionada";
    notify(`Saída de áudio: ${rotulo}`);
  } catch {
    notify("Não foi possível trocar a saída de áudio neste dispositivo.", true);
  }
});
eqToggle?.addEventListener("click", () => {
  if (!eqPanel.hidden) void atualizarDispositivosDeSaida();
});

sincronizarBotaoExportarLrc();
montarEstudioDaVitrine();
sincronizarEstudioDaVitrine();
document.addEventListener("visibilitychange", () => {
  sincronizarAnimacaoDaBarraOndulada();
  atualizarSpotlightTocando();
  if (document.hidden) {
    desligarOCampoFluido();
    pararLoopEstudioVitrine();
  } else if (!audio.paused && vitrine?.estaAberta?.()) {
    ligarOCampoFluido();
    if (vtrEstudioCard && !vtrEstudioCard.hidden) iniciarLoopEstudioVitrine();
  }
});

// BOTAO VOLTAR DO ANDROID — fecha dialogos, vitrine, gavetas ou historico SPA
// ===========================================================================
// Retornar `true` consome o gesto no WebView; retornar `false` permite ao
// `MainActivity.onBackPressed` chamar `moveTaskToBack(true)` sem encerrar o
// audio em segundo plano.
if (typeof window !== "undefined") {
  window.__roquetifyConsumirVoltar = () => {
    // 1. Qualquer <dialog[open]> aberto (fecha o mais ao topo)
    const dialogosAbertos = [...document.querySelectorAll("dialog[open]")];
    if (dialogosAbertos.length > 0) {
      const topo = dialogosAbertos[dialogosAbertos.length - 1];
      try { topo.close(); } catch { topo.removeAttribute("open"); }
      return true;
    }

    // 2. Vitrine aberta (fecha ajustes internos primeiro, depois a vitrine)
    const vitrineEl = byId("vitrine");
    if (vitrine?.estaAberta?.() || (vitrineEl && !vitrineEl.hidden)) {
      if (fecharOPainelDeAjustes()) return true;
      if (vitrine?.estaAberta?.()) alternarAVitrine();
      else vitrineEl.hidden = true;
      return true;
    }

    // 3. Gavetas, menus e overlays abertos (fila, letra, EQ, ferramentas, ajuda, mini-player)
    if (trackContextMenu && !trackContextMenu.hidden) {
      closeTrackMenu();
      return true;
    }
    if (queuePanel && !queuePanel.hidden) {
      queuePanel.hidden = true;
      queueToggle?.setAttribute("aria-pressed", "false");
      return true;
    }
    if (lyricsPanel && !lyricsPanel.hidden) {
      lyricsPanel.hidden = true;
      lyricsToggle?.setAttribute("aria-pressed", "false");
      return true;
    }
    if (eqPanel && !eqPanel.hidden) {
      eqPanel.hidden = true;
      eqToggle?.setAttribute("aria-pressed", "false");
      return true;
    }
    if (toolsPanel && !toolsPanel.hidden) {
      fecharOPainelDeFerramentas();
      return true;
    }
    if (maisOuvidosPainel && !maisOuvidosPainel.hidden) {
      fecharOMaisOuvidos();
      return true;
    }
    const ajudaEl = byId("ajuda-panel");
    if (ajudaEl && !ajudaEl.hidden) {
      const fecharAjudaBtn = byId("ajuda-fechar");
      if (fecharAjudaBtn) fecharAjudaBtn.click();
      else ajudaEl.hidden = true;
      return true;
    }
    if (miniPlayerEnabled) {
      toggleMiniPlayer();
      return true;
    }

    // 4. Historico interno da SPA (com o mesmo guard de `historyBack`)
    if (telasAtras > 0) {
      telasAtras -= 1;
      voltandoAgora = true;
      history.back();
      return true;
    }

    // 5. Nada para consumir: deixa o Android enviar a Activity para segundo plano
    return false;
  };
}

const BOOT_SPLASH_STORAGE_KEY = "roquetify:abertura-inicial:v1";

function mostrarSplashAberturaRoquetify(opcoes = {}) {
  const { duracaoMs = 520, forcar = false, texto } = opcoes || {};
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const ua = String(nav?.userAgent ?? "");
  if (!forcar && (Boolean(nav?.webdriver) || /RoquetifyAndroid/i.test(ua))) {
    return null;
  }
  if (!document?.body || typeof document.createElement !== "function") {
    return null;
  }

  const anterior = document.getElementById("roquetify-boot-splash");
  if (anterior) anterior.remove();

  let primeiraAbertura = false;
  try {
    primeiraAbertura = !localStorage?.getItem?.(BOOT_SPLASH_STORAGE_KEY);
    localStorage?.setItem?.(BOOT_SPLASH_STORAGE_KEY, "1");
  } catch { /* armazenamento opcional */ }

  const legenda = typeof texto === "string" && texto.trim()
    ? texto.trim()
    : (primeiraAbertura ? "Preparando seu palco musical…" : "Sintonizando seu palco musical…");

  const raiz = document.createElement("div");
  raiz.id = "roquetify-boot-splash";
  raiz.className = "roquetify-boot-splash";
  raiz.setAttribute("aria-hidden", "true");
  raiz.style.pointerEvents = "none";

  const card = document.createElement("div");
  card.className = "roquetify-boot-card";

  const emblema = document.createElement("div");
  emblema.className = "roquetify-boot-emblema";

  const barras = [];
  for (let i = 0; i < 5; i += 1) {
    const barra = document.createElement("span");
    barra.className = "roquetify-boot-barra";
    emblema.append(barra);
    barras.push(barra);
  }

  const titulo = document.createElement("p");
  titulo.className = "roquetify-boot-titulo";
  titulo.textContent = "Roquetify";

  const subtitulo = document.createElement("p");
  subtitulo.className = "roquetify-boot-subtitulo";
  subtitulo.textContent = legenda;

  const trilha = document.createElement("div");
  trilha.className = "roquetify-boot-trilha";
  const capsula = document.createElement("span");
  capsula.className = "roquetify-boot-capsula";
  trilha.append(capsula);

  card.append(emblema, titulo, subtitulo, trilha);
  raiz.append(card);
  document.body.append(raiz);

  const reduzido = typeof movimentoReduzido === "function" && movimentoReduzido();
  const animacoes = [];

  if (!reduzido) {
    if (typeof emblema.animate === "function") {
      try {
        const animEmblema = emblema.animate(
          [
            { opacity: 0, transform: "scale(0.78)" },
            { opacity: 1, transform: "scale(1.04)", offset: 0.72 },
            { opacity: 1, transform: "scale(1)" },
          ],
          {
            duration: 440,
            iterations: 1,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "both",
          }
        );
        if (animEmblema) animacoes.push(animEmblema);
      } catch { /* WAAPI indisponivel */ }
    }

    const perfisOnda = [
      ["scaleY(0.48)", "scaleY(1.16)", "scaleY(0.62)", "scaleY(1)"],
      ["scaleY(0.62)", "scaleY(1.22)", "scaleY(0.46)", "scaleY(1)"],
      ["scaleY(0.44)", "scaleY(1.18)", "scaleY(0.68)", "scaleY(1)"],
      ["scaleY(0.66)", "scaleY(1.20)", "scaleY(0.50)", "scaleY(1)"],
      ["scaleY(0.52)", "scaleY(1.15)", "scaleY(0.60)", "scaleY(1)"],
    ];
    barras.forEach((barra, idx) => {
      if (typeof barra.animate !== "function") return;
      try {
        const animBarra = barra.animate(
          [
            { transform: perfisOnda[idx][0], opacity: 0.76 },
            { transform: perfisOnda[idx][1], opacity: 1 },
            { transform: perfisOnda[idx][2], opacity: 0.82 },
            { transform: perfisOnda[idx][3], opacity: 0.96 },
          ],
          {
            duration: 440,
            delay: idx * 70,
            iterations: 3,
            easing: "ease-in-out",
          }
        );
        if (animBarra) animacoes.push(animBarra);
      } catch { /* WAAPI indisponivel */ }
    });

    if (typeof capsula.animate === "function") {
      try {
        const animCapsula = capsula.animate(
          [
            { transform: "translateX(-62px)", opacity: 0.55 },
            { transform: "translateX(150px)", opacity: 1 },
          ],
          {
            duration: 560,
            iterations: 2,
            easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          }
        );
        if (animCapsula) animacoes.push(animCapsula);
      } catch { /* WAAPI indisponivel */ }
    }
  }

  let encerrado = false;
  let timerAuto = null;
  let promessaSaida = null;

  const limparNoFinal = () => {
    for (const a of animacoes) {
      try { a?.cancel?.(); } catch { /* segue */ }
    }
    animacoes.length = 0;
    try { raiz.remove(); } catch { /* segue */ }
  };

  const encerrar = () => {
    if (encerrado) return promessaSaida;
    encerrado = true;
    if (timerAuto !== null) {
      clearTimeout(timerAuto);
      timerAuto = null;
    }
    if (!reduzido && typeof raiz.animate === "function") {
      try {
        const saida = raiz.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(1.04)" },
          ],
          {
            duration: 340,
            iterations: 1,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "forwards",
          }
        );
        if (saida?.finished && typeof saida.finished.then === "function") {
          promessaSaida = saida.finished.then(limparNoFinal, limparNoFinal);
          return promessaSaida;
        }
        promessaSaida = new Promise((resolve) => {
          setTimeout(() => {
            limparNoFinal();
            resolve();
          }, 345);
        });
        return promessaSaida;
      } catch {
        limparNoFinal();
        promessaSaida = Promise.resolve();
        return promessaSaida;
      }
    }
    limparNoFinal();
    promessaSaida = Promise.resolve();
    return promessaSaida;
  };

  const espera = Math.max(0, Number(duracaoMs) || 520);
  timerAuto = setTimeout(() => {
    void encerrar();
  }, espera);

  return {
    elemento: raiz,
    barras,
    animacoes,
    reduzido,
    legenda,
    encerrar,
  };
}

if (typeof window !== "undefined") {
  window.__roquetifyMostrarSplashAbertura = mostrarSplashAberturaRoquetify;
}
mostrarSplashAberturaRoquetify();
