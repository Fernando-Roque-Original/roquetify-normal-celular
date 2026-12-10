// Paleta de Comandos (Ctrl+K) — busca fuzzy pura + modal acessível construído via DOM seguro.

/**
 * Normaliza texto para busca tolerante a acentos, caixa e espaços extras.
 * @param {string} texto
 * @returns {string}
 */
export function normalizarBuscaComando(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function ehInicioDePalavra(texto, indice) {
  if (indice <= 0) return true;
  return /[\s\-_/.,:|()[\]]/.test(texto[indice - 1]);
}

function pontuarSubsequencia(agulha, palheiro) {
  if (!agulha || !palheiro || agulha.length > palheiro.length) return 0;
  let qi = 0;
  let ultimo = -1;
  let pontos = 0;

  for (let i = 0; i < palheiro.length && qi < agulha.length; i += 1) {
    if (palheiro[i] !== agulha[qi]) continue;
    pontos += 10;
    if (ehInicioDePalavra(palheiro, i)) pontos += 15;
    if (ultimo === i - 1) {
      pontos += 8;
    } else if (ultimo >= 0) {
      pontos -= Math.min(i - ultimo - 1, 5);
    }
    ultimo = i;
    qi += 1;
  }

  if (qi < agulha.length) return 0;
  return Math.max(1, pontos);
}

function normalizarPalavrasChave(palavrasChave) {
  if (Array.isArray(palavrasChave)) {
    return normalizarBuscaComando(palavrasChave.filter(Boolean).join(" "));
  }
  return normalizarBuscaComando(palavrasChave);
}

/**
 * Pontua a aderência de um item de comando à consulta informada.
 * Retorna 1 para consulta vazia, 0 quando não há correspondência, e pontuação
 * crescente conforme a qualidade do casamento (exato > prefixo > substring > fuzzy).
 * @param {string} consulta
 * @param {{ titulo?: string, subtitulo?: string, categoria?: string, palavrasChave?: string|string[] }} item
 * @returns {number}
 */
export function pontuarComandoFuzzy(consulta, item) {
  if (!item || typeof item !== "object") return 0;
  const q = normalizarBuscaComando(consulta);
  if (!q) return 1;

  const titulo = normalizarBuscaComando(item.titulo);
  const categoria = normalizarBuscaComando(item.categoria);
  const subtitulo = normalizarBuscaComando(item.subtitulo);
  const chaves = normalizarPalavrasChave(item.palavrasChave);

  if (titulo) {
    if (titulo === q) return 1000;
    if (titulo.startsWith(q)) {
      return 800 + Math.round((q.length / titulo.length) * 100);
    }
    const idxTitulo = titulo.indexOf(q);
    if (idxTitulo > 0) {
      const base = ehInicioDePalavra(titulo, idxTitulo) ? 650 : 500;
      return base - Math.min(idxTitulo, 90);
    }
  }

  // Substring contígua nos campos secundários (categoria, palavras-chave, subtítulo).
  let melhorSecundario = 0;
  const camposSecundarios = [
    { texto: chaves, peso: 340 },
    { texto: categoria, peso: 320 },
    { texto: subtitulo, peso: 300 },
  ];
  for (const campo of camposSecundarios) {
    if (!campo.texto) continue;
    const idx = campo.texto.indexOf(q);
    if (idx === -1) continue;
    const bonusFronteira = ehInicioDePalavra(campo.texto, idx) ? 20 : 0;
    const bonusExato = campo.texto === q ? 20 : 0;
    const pontos = campo.peso + bonusFronteira + bonusExato - Math.min(idx, 40);
    if (pontos > melhorSecundario) melhorSecundario = pontos;
  }
  if (melhorSecundario > 0) return melhorSecundario;

  const combinado = [titulo, categoria, subtitulo, chaves].filter(Boolean).join(" ");

  // Consulta com múltiplos termos: todos os tokens precisam casar no conjunto.
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && combinado) {
    const todosBatem = tokens.every((tok) => combinado.includes(tok));
    if (todosBatem) {
      const noTitulo = tokens.filter((tok) => titulo.includes(tok)).length;
      return 250 + noTitulo * 12;
    }
  }

  // Subsequência ordenada fuzzy (bônus por início de palavra e proximidade).
  const qCompacta = q.replace(/\s+/g, "");
  if (titulo) {
    const subTitulo = pontuarSubsequencia(qCompacta, titulo);
    if (subTitulo > 0) return Math.min(240, subTitulo);
  }
  if (combinado) {
    const subCombinado = pontuarSubsequencia(qCompacta, combinado);
    if (subCombinado > 0) return Math.max(1, Math.min(140, Math.round(subCombinado * 0.6)));
  }

  return 0;
}

/**
 * Filtra e ordena comandos por pontuação decrescente, preservando a ordem
 * original em empates e limitando o total retornado.
 * @param {string} consulta
 * @param {Array<object>} itens
 * @param {number} [limite=28]
 * @returns {Array<object>}
 */
export function filtrarComandos(consulta, itens, limite = 28) {
  if (!Array.isArray(itens) || itens.length === 0) return [];
  const max = Number.isFinite(limite) ? Math.max(0, Math.floor(limite)) : 28;
  if (max === 0) return [];

  const avaliados = [];
  for (let indice = 0; indice < itens.length; indice += 1) {
    const item = itens[indice];
    const pontos = pontuarComandoFuzzy(consulta, item);
    if (pontos > 0) {
      avaliados.push({ item, indice, pontos });
    }
  }

  avaliados.sort((a, b) => (b.pontos - a.pontos) || (a.indice - b.indice));
  return avaliados.slice(0, max).map((entrada) => entrada.item);
}

function limparFilhos(el) {
  if (!el) return;
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

let acoesRegistradasOnda12 = {};

/**
 * Registra manipuladores da Onda 12 (mini-player, guias da vitrine, modos do disco
 * e reset do equalizador) para que `criarComandosRapidosOnda8` e
 * `criarComandosRapidosOnda12` os exponham automaticamente na Paleta de Comandos.
 * @param {object} [acoes]
 */
export function registrarAcoesPaletaOnda12(acoes = {}) {
  acoesRegistradasOnda12 = acoes && typeof acoes === "object" ? { ...acoes } : {};
}

/**
 * Gera os comandos rápidos da Onda 12 (mini-player, guias unificadas da vitrine,
 * chips rápidos do disco e reset do equalizador para plano 0 dB).
 * Somente inclui comandos cujas ações existam (diretamente ou registradas via `registrarAcoesPaletaOnda12`).
 * @param {object} [acoes]
 * @returns {Array<object>}
 */
export function criarComandosRapidosOnda12(acoes = {}) {
  const fonte = {
    ...acoesRegistradasOnda12,
    ...(acoes && typeof acoes === "object" ? acoes : {}),
  };

  const alternarMiniPlayer =
    typeof fonte.alternarMiniPlayer === "function"
      ? fonte.alternarMiniPlayer
      : typeof fonte.alternarModoMiniatura === "function"
        ? fonte.alternarModoMiniatura
        : null;

  const abrirGuia = typeof fonte.abrirGuiaVitrine === "function" ? fonte.abrirGuiaVitrine : null;
  const abrirGuiaLetra =
    typeof fonte.abrirGuiaLetra === "function"
      ? fonte.abrirGuiaLetra
      : abrirGuia
        ? () => abrirGuia("letra")
        : null;
  const abrirGuiaCinema =
    typeof fonte.abrirGuiaCinema === "function"
      ? fonte.abrirGuiaCinema
      : abrirGuia
        ? () => abrirGuia("cinema")
        : null;
  const abrirGuiaVinil =
    typeof fonte.abrirGuiaVinil === "function"
      ? fonte.abrirGuiaVinil
      : abrirGuia
        ? () => abrirGuia("vinil")
        : null;
  const abrirGuiaEstudio =
    typeof fonte.abrirGuiaEstudio === "function"
      ? fonte.abrirGuiaEstudio
      : abrirGuia
        ? () => abrirGuia("estudio")
        : null;

  const definirDisco = typeof fonte.definirModoDisco === "function" ? fonte.definirModoDisco : null;
  const definirDiscoCapa =
    typeof fonte.definirDiscoCapa === "function"
      ? fonte.definirDiscoCapa
      : definirDisco
        ? () => definirDisco("capa")
        : null;
  const definirDiscoLiso =
    typeof fonte.definirDiscoLiso === "function"
      ? fonte.definirDiscoLiso
      : definirDisco
        ? () => definirDisco("liso")
        : null;
  const definirDiscoSerra =
    typeof fonte.definirDiscoSerra === "function"
      ? fonte.definirDiscoSerra
      : definirDisco
        ? () => definirDisco("serra")
        : null;

  const resetarEqPlano =
    typeof fonte.resetarEqPlano === "function"
      ? fonte.resetarEqPlano
      : typeof fonte.resetarEqualizadorPlano === "function"
        ? fonte.resetarEqualizadorPlano
        : null;
  const criarNovaPlaylist = typeof fonte.criarNovaPlaylist === "function" ? fonte.criarNovaPlaylist : null;
  const adicionarFaixaAtualPlaylist =
    typeof fonte.adicionarFaixaAtualPlaylist === "function" ? fonte.adicionarFaixaAtualPlaylist : null;
  const buscarOuColarLetra =
    typeof fonte.buscarOuColarLetra === "function" ? fonte.buscarOuColarLetra : null;
  const alternarBuscaExpandida =
    typeof fonte.alternarBuscaExpandida === "function" ? fonte.alternarBuscaExpandida : null;

  const comandos = [];

  if (alternarMiniPlayer) {
    comandos.push({
      id: "acao:mini-player",
      categoria: "Visual",
      titulo: "Alternar Modo Miniatura",
      atalho: "Ctrl+M",
      palavrasChave: ["mini", "miniatura", "miniplayer", "mini-player", "compacto", "janela"],
      executar: alternarMiniPlayer,
    });
  }
  if (abrirGuiaLetra) {
    comandos.push({
      id: "acao:vitrine-guia-letra",
      categoria: "Vitrine",
      titulo: "Vitrine: Guia Letra",
      palavrasChave: ["vitrine", "guia", "letra", "lyrics", "padrao", "karaoke"],
      executar: abrirGuiaLetra,
    });
  }
  if (abrirGuiaCinema) {
    comandos.push({
      id: "acao:vitrine-guia-cinema",
      categoria: "Vitrine",
      titulo: "Vitrine: Guia Cinema",
      palavrasChave: ["vitrine", "guia", "cinema", "imersivo", "letra"],
      executar: abrirGuiaCinema,
    });
  }
  if (abrirGuiaVinil) {
    comandos.push({
      id: "acao:vitrine-guia-vinil",
      categoria: "Vitrine",
      titulo: "Vitrine: Guia Vinil",
      palavrasChave: ["vitrine", "guia", "vinil", "disco", "capa"],
      executar: abrirGuiaVinil,
    });
  }
  if (abrirGuiaEstudio) {
    comandos.push({
      id: "acao:vitrine-guia-estudio",
      categoria: "Estúdio",
      titulo: "Vitrine: Estúdio & Equalizador",
      atalho: "E",
      palavrasChave: ["vitrine", "guia", "estudio", "equalizador", "eq", "velocidade", "tom"],
      executar: abrirGuiaEstudio,
    });
  }
  if (definirDiscoCapa) {
    comandos.push({
      id: "acao:disco-capa",
      categoria: "Visual",
      titulo: "Disco: Capa Quadrada",
      palavrasChave: ["disco", "capa", "quadrada", "padrao", "arte"],
      executar: definirDiscoCapa,
    });
  }
  if (definirDiscoLiso) {
    comandos.push({
      id: "acao:disco-vinil-liso",
      categoria: "Visual",
      titulo: "Disco: Vinil Liso",
      palavrasChave: ["disco", "vinil", "liso", "redondo", "circulo"],
      executar: definirDiscoLiso,
    });
  }
  if (definirDiscoSerra) {
    comandos.push({
      id: "acao:disco-vinil-ondulado",
      categoria: "Visual",
      titulo: "Disco: Vinil Ondulado",
      palavrasChave: ["disco", "vinil", "ondulado", "serra", "squiggle", "redondo"],
      executar: definirDiscoSerra,
    });
  }
  if (resetarEqPlano) {
    comandos.push({
      id: "acao:eq-resetar-plano",
      categoria: "Equalizador",
      titulo: "Equalizador: Resetar para Plano (0 dB)",
      palavrasChave: ["equalizador", "eq", "resetar", "reset", "plano", "flat", "zerar", "0db"],
      executar: resetarEqPlano,
    });
  }
  if (criarNovaPlaylist) {
    comandos.push({
      id: "acao:playlist-criar-nova",
      categoria: "Biblioteca",
      titulo: "Criar nova playlist",
      palavrasChave: ["playlist", "criar", "nova", "lista", "colecao"],
      executar: criarNovaPlaylist,
    });
  }
  if (adicionarFaixaAtualPlaylist) {
    comandos.push({
      id: "acao:playlist-adicionar-faixa-atual",
      categoria: "Biblioteca",
      titulo: "Adicionar faixa atual a uma playlist",
      palavrasChave: ["playlist", "adicionar", "salvar", "faixa", "musica", "atual"],
      executar: adicionarFaixaAtualPlaylist,
    });
  }
  if (buscarOuColarLetra) {
    comandos.push({
      id: "acao:letra-buscar-ou-colar",
      categoria: "Painel",
      titulo: "Letra: Buscar manualmente ou colar .LRC",
      palavrasChave: ["letra", "lyrics", "lrc", "colar", "buscar", "manual"],
      executar: buscarOuColarLetra,
    });
  }
  if (alternarBuscaExpandida) {
    comandos.push({
      id: "acao:busca-expandida-alternar",
      categoria: "Busca",
      titulo: "Alternar Busca expandida (vídeos longos, lofi e mixes do YouTube)",
      palavrasChave: ["busca", "expandida", "youtube", "video", "videos", "lofi", "horas", "mix", "set"],
      executar: alternarBuscaExpandida,
    });
  }

  return comandos;
}

/**
 * Gera os comandos rápidos de produtividade e integração (tela cheia,
 * sincronização local Wi-Fi/QR, pastas do PC, modo Karaokê, contas e ações da Onda 12).
 * Somente inclui comandos cujas ações existam ou recebem fallback seguro.
 * @param {object} [acoes]
 * @returns {Array<object>}
 */
export function criarComandosRapidosOnda8(acoes = {}) {
  const {
    alternarTelaCheiaVitrine,
    abrirSyncWifiLan,
    verificarAtualizacoesApp,
    adicionarPastaMusicasPc,
    alternarModoKaraoke,
    conectarGoogleESpotify,
  } = acoes;
  const comandos = [];
  if (typeof alternarTelaCheiaVitrine === "function") {
    comandos.push({
      id: "acao:vitrine-tela-cheia",
      categoria: "Visual",
      titulo: "Tela cheia na Vitrine (F11)",
      atalho: "F11",
      palavrasChave: ["tela cheia", "fullscreen", "vitrine", "cinema", "f11"],
      executar: alternarTelaCheiaVitrine,
    });
  }
  if (typeof abrirSyncWifiLan === "function") {
    comandos.push({
      id: "acao:sync-wifi-lan",
      categoria: "Biblioteca",
      titulo: "Sincronizar PC ↔ Celular (Wi-Fi / QR)",
      palavrasChave: ["wifi", "lan", "qr", "celular", "pc", "sincronizar", "sync"],
      executar: abrirSyncWifiLan,
    });
  }
  if (typeof verificarAtualizacoesApp === "function") {
    comandos.push({
      id: "acao:verificar-atualizacoes",
      categoria: "Aplicativo",
      titulo: "Verificar se há atualizações do Roquetify",
      palavrasChave: ["atualizar", "atualizacao", "update", "versao", "github", "apk", "nova versao"],
      executar: verificarAtualizacoesApp,
    });
  }
  if (typeof adicionarPastaMusicasPc === "function") {
    comandos.push({
      id: "acao:adicionar-pasta-pc",
      categoria: "Biblioteca",
      titulo: "Adicionar pasta de músicas do PC",
      palavrasChave: ["pasta", "local", "pc", "mp3", "flac", "arquivos", "musicas"],
      executar: adicionarPastaMusicasPc,
    });
  }
  if (typeof alternarModoKaraoke === "function") {
    comandos.push({
      id: "acao:modo-karaoke",
      categoria: "Estúdio",
      titulo: "Alternar Modo Karaokê (Sem Voz)",
      palavrasChave: ["karaoke", "sem voz", "vocal", "instrumental", "dsp"],
      executar: alternarModoKaraoke,
    });
  }
  if (typeof conectarGoogleESpotify === "function") {
    comandos.push({
      id: "acao:conectar-google-spotify",
      categoria: "Contas",
      titulo: "Conectar Google + Spotify",
      palavrasChave: ["google", "spotify", "youtube", "oauth", "conectar", "login", "ambas"],
      executar: conectarGoogleESpotify,
    });
  }
  const comandosOnda12 = criarComandosRapidosOnda12(acoes);
  if (comandosOnda12.length) {
    comandos.push(...comandosOnda12);
  }
  return comandos;
}

/**
 * Monta e controla a Paleta de Comandos dentro de um elemento <dialog>.
 * Constrói 100% da árvore DOM via createElement + textContent + setAttribute.
 * @param {{ dialogEl: HTMLElement, obterComandos: () => Array<object>, onExecutar?: (item: object) => void, onFechar?: () => void }} config
 */
export function criarPaletaDeComandos({ dialogEl, obterComandos, onExecutar, onFechar }) {
  if (!dialogEl) {
    throw new TypeError("criarPaletaDeComandos exige um dialogEl válido.");
  }

  const doc = dialogEl.ownerDocument ?? globalThis.document;
  if (!doc || typeof doc.createElement !== "function") {
    throw new TypeError("Ambiente sem document.createElement para montar a paleta.");
  }

  limparFilhos(dialogEl);

  const caixaEl = doc.createElement("div");
  caixaEl.setAttribute("class", "paleta-caixa");

  // Cabeçalho
  const cabecalhoEl = doc.createElement("div");
  cabecalhoEl.setAttribute("class", "paleta-cabecalho");

  if (typeof doc.createElementNS === "function") {
    const svgNs = "http://www.w3.org/2000/svg";
    const lupaEl = doc.createElementNS(svgNs, "svg");
    lupaEl.setAttribute("class", "paleta-lupa");
    lupaEl.setAttribute("viewBox", "0 0 16 16");
    lupaEl.setAttribute("aria-hidden", "true");
    lupaEl.setAttribute("focusable", "false");
    lupaEl.setAttribute("width", "16");
    lupaEl.setAttribute("height", "16");
    lupaEl.setAttribute("fill", "none");
    lupaEl.setAttribute("stroke", "currentColor");
    lupaEl.setAttribute("stroke-width", "1.7");
    lupaEl.setAttribute("stroke-linecap", "round");
    lupaEl.setAttribute("stroke-linejoin", "round");

    const circuloEl = doc.createElementNS(svgNs, "circle");
    circuloEl.setAttribute("cx", "7");
    circuloEl.setAttribute("cy", "7");
    circuloEl.setAttribute("r", "4.5");
    lupaEl.appendChild(circuloEl);

    const caboEl = doc.createElementNS(svgNs, "path");
    caboEl.setAttribute("d", "m10.6 10.6 3.1 3.1");
    lupaEl.appendChild(caboEl);

    cabecalhoEl.appendChild(lupaEl);
  }

  const inputEl = doc.createElement("input");
  inputEl.setAttribute("type", "search");
  inputEl.setAttribute("class", "paleta-busca");
  inputEl.setAttribute("placeholder", "Buscar ação, tema, EQ, playlist ou faixa...");
  inputEl.setAttribute("autocomplete", "off");
  inputEl.setAttribute("aria-label", "Buscar comando");
  inputEl.setAttribute("aria-autocomplete", "list");

  const escEl = doc.createElement("kbd");
  escEl.setAttribute("class", "paleta-esc");
  escEl.textContent = "Esc";

  cabecalhoEl.appendChild(inputEl);
  cabecalhoEl.appendChild(escEl);

  // Lista de resultados
  const listaEl = doc.createElement("ul");
  listaEl.setAttribute("class", "paleta-lista");
  listaEl.setAttribute("role", "listbox");
  listaEl.setAttribute("aria-label", "Resultados de comandos");

  // Rodapé com dicas de teclado
  const rodapeEl = doc.createElement("div");
  rodapeEl.setAttribute("class", "paleta-rodape");
  for (const dica of ["↑↓ navegar", "Enter executar", "Esc fechar"]) {
    const spanDica = doc.createElement("span");
    spanDica.setAttribute("class", "paleta-dica");
    spanDica.textContent = dica;
    rodapeEl.appendChild(spanDica);
  }

  caixaEl.appendChild(cabecalhoEl);
  caixaEl.appendChild(listaEl);
  caixaEl.appendChild(rodapeEl);
  dialogEl.appendChild(caixaEl);

  let aberta = false;
  let resultados = [];
  let itensLi = [];
  let indiceAtivo = -1;
  const eventosTecladoTratados = new WeakSet();

  function atualizarSelecaoVisual() {
    for (let i = 0; i < itensLi.length; i += 1) {
      const li = itensLi[i];
      const selecionado = i === indiceAtivo;
      li.setAttribute("aria-selected", selecionado ? "true" : "false");
      if (li.classList) {
        if (selecionado) li.classList.add("ativa");
        else li.classList.remove("ativa");
      } else {
        li.setAttribute("class", selecionado ? "paleta-item ativa" : "paleta-item");
      }
    }

    const ativoLi = itensLi[indiceAtivo];
    if (ativoLi) {
      const idOpcao = ativoLi.getAttribute?.("id");
      if (idOpcao) inputEl.setAttribute("aria-activedescendant", idOpcao);
      ativoLi.scrollIntoView?.({ block: "nearest" });
    } else {
      inputEl.removeAttribute?.("aria-activedescendant");
    }
  }

  function executarIndice(indice) {
    const item = resultados[indice];
    if (!item) return;
    fechar();
    if (typeof onExecutar === "function") {
      onExecutar(item);
    } else if (typeof item.executar === "function") {
      item.executar(item);
    }
  }

  function atualizarLista() {
    const origem = typeof obterComandos === "function" ? obterComandos() : [];
    const consulta = typeof inputEl.value === "string" ? inputEl.value : "";
    resultados = filtrarComandos(consulta, Array.isArray(origem) ? origem : []);
    itensLi = [];
    limparFilhos(listaEl);

    if (resultados.length === 0) {
      indiceAtivo = -1;
      const vazioEl = doc.createElement("li");
      vazioEl.setAttribute("class", "paleta-vazio");
      vazioEl.setAttribute("role", "presentation");
      vazioEl.textContent = "Nenhum comando encontrado.";
      listaEl.appendChild(vazioEl);
      atualizarSelecaoVisual();
      return;
    }

    for (let i = 0; i < resultados.length; i += 1) {
      const item = resultados[i];
      const li = doc.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("class", "paleta-item");
      li.setAttribute("id", `paleta-opcao-${i}`);
      li.setAttribute("data-comando-id", String(item.id ?? i));
      li.setAttribute("aria-selected", i === 0 ? "true" : "false");

      const catEl = doc.createElement("span");
      catEl.setAttribute("class", "paleta-cat");
      catEl.textContent = String(item.categoria ?? "");
      li.appendChild(catEl);

      const corpoEl = doc.createElement("div");
      corpoEl.setAttribute("class", "paleta-corpo");

      const tituloEl = doc.createElement("span");
      tituloEl.setAttribute("class", "paleta-titulo");
      tituloEl.textContent = String(item.titulo ?? "");
      corpoEl.appendChild(tituloEl);

      if (item.subtitulo) {
        const subEl = doc.createElement("span");
        subEl.setAttribute("class", "paleta-sub");
        subEl.textContent = String(item.subtitulo);
        corpoEl.appendChild(subEl);
      }

      li.appendChild(corpoEl);

      if (item.atalho) {
        const atalhoEl = doc.createElement("kbd");
        atalhoEl.setAttribute("class", "paleta-atalho");
        atalhoEl.textContent = String(item.atalho);
        li.appendChild(atalhoEl);
      }

      const indiceFixo = i;
      li.addEventListener?.("click", () => executarIndice(indiceFixo));
      li.addEventListener?.("mouseenter", () => {
        if (indiceAtivo !== indiceFixo) {
          indiceAtivo = indiceFixo;
          atualizarSelecaoVisual();
        }
      });

      itensLi.push(li);
      listaEl.appendChild(li);
    }

    indiceAtivo = 0;
    atualizarSelecaoVisual();
  }

  function moverSelecao(delta) {
    if (resultados.length === 0) return;
    const base = indiceAtivo < 0 ? 0 : indiceAtivo;
    indiceAtivo = (base + delta + resultados.length) % resultados.length;
    atualizarSelecaoVisual();
  }

  function estaAberta() {
    if (aberta) return true;
    if (dialogEl.open === true) return true;
    if (dialogEl.hasAttribute?.("open")) return true;
    if (dialogEl.classList?.contains?.("aberta")) return true;
    return false;
  }

  function abrir() {
    aberta = true;
    inputEl.value = "";
    atualizarLista();

    if (typeof dialogEl.showModal === "function") {
      if (!dialogEl.open) {
        dialogEl.showModal();
      }
    } else {
      dialogEl.open = true;
      dialogEl.setAttribute?.("open", "");
    }
    dialogEl.classList?.add?.("aberta");
    inputEl.focus?.();
  }

  function fechar() {
    if (!estaAberta()) return;
    aberta = false;

    if (typeof dialogEl.close === "function") {
      try {
        dialogEl.close();
      } catch {
        // fallback caso o dialog já esteja fechado no runtime
      }
    }
    dialogEl.open = false;
    dialogEl.removeAttribute?.("open");
    dialogEl.classList?.remove?.("aberta");
    onFechar?.();
  }

  function alternar() {
    if (estaAberta()) fechar();
    else abrir();
  }

  const aoDigitar = () => {
    atualizarLista();
  };

  const aoTeclar = (evento) => {
    if (!evento || eventosTecladoTratados.has(evento)) return;
    eventosTecladoTratados.add(evento);

    const tecla = evento.key;
    if (tecla === "ArrowDown") {
      evento.preventDefault?.();
      moverSelecao(1);
    } else if (tecla === "ArrowUp") {
      evento.preventDefault?.();
      moverSelecao(-1);
    } else if (tecla === "Enter") {
      evento.preventDefault?.();
      executarIndice(indiceAtivo);
    } else if (tecla === "Escape") {
      evento.preventDefault?.();
      fechar();
    }
  };

  const aoClicarDialog = (evento) => {
    if (evento?.target === dialogEl) {
      fechar();
    }
  };

  const aoClicarEsc = () => {
    fechar();
  };

  const aoCancelarDialog = (evento) => {
    evento?.preventDefault?.();
    fechar();
  };

  const aoFecharNativo = () => {
    if (!aberta) return;
    aberta = false;
    dialogEl.open = false;
    dialogEl.removeAttribute?.("open");
    dialogEl.classList?.remove?.("aberta");
    onFechar?.();
  };

  inputEl.addEventListener?.("input", aoDigitar);
  inputEl.addEventListener?.("keydown", aoTeclar);
  dialogEl.addEventListener?.("keydown", aoTeclar);
  dialogEl.addEventListener?.("click", aoClicarDialog);
  dialogEl.addEventListener?.("cancel", aoCancelarDialog);
  dialogEl.addEventListener?.("close", aoFecharNativo);
  escEl.addEventListener?.("click", aoClicarEsc);

  function destruir() {
    fechar();
    inputEl.removeEventListener?.("input", aoDigitar);
    inputEl.removeEventListener?.("keydown", aoTeclar);
    dialogEl.removeEventListener?.("keydown", aoTeclar);
    dialogEl.removeEventListener?.("click", aoClicarDialog);
    dialogEl.removeEventListener?.("cancel", aoCancelarDialog);
    dialogEl.removeEventListener?.("close", aoFecharNativo);
    escEl.removeEventListener?.("click", aoClicarEsc);
    resultados = [];
    itensLi = [];
    indiceAtivo = -1;
    limparFilhos(dialogEl);
  }

  return {
    abrir,
    fechar,
    alternar,
    estaAberta,
    atualizarLista,
    destruir,
  };
}
