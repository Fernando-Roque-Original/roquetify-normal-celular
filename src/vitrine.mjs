// JavaScript ES2022/browser — a vitrine: tela cheia por cima, e nada mais.
//
// ===========================================================================
// O QUE ESTE MODULO E, E O QUE ELE NAO E
// ===========================================================================
// **Ele nao busca nada.** A capa, o titulo, a letra sincronizada e a fila
// **ja existem no app** — a vitrine e um segundo LUGAR para mostrar o que ja
// chegou.
//
// > *Escrever um segundo buscador de letra seria o defeito que o cofre ja
// > avisou: "nao criar segundo buscador paralelo".*
//
// Por isso ele recebe TUDO por parametro: os elementos, a letra, a fila e as
// acoes. **Sem isso ele nao seria testavel sem navegador** — e o modulo que
// manipula o DOM inteiro seria o unico sem testemunha.
//
// ===========================================================================
// A DECISAO DE ARQUITETURA: POR CIMA, E NAO UMA ROTA
// ===========================================================================
// A vitrine abre como um `dialog` modal por cima — **o `#/` continua o mesmo.**
//
// A alternativa era uma rota `#/now`, e ela foi descartada com motivo: **mexer
// no roteador custaria refazer os testes de navegacao**, que ja custaram tres
// defeitos (o skip-link, o `hashchange` tirando o foco, e o botao voltar saindo
// do app).
//
// > *Uma tela bonita nao vale tres defeitos de navegacao de volta.*
//
// ===========================================================================
// O FOCO, QUE E O PONTO DELICADO
// ===========================================================================
// Abrir uma tela cheia **esconde o resto da pagina de quem usa leitor de tela.**
// Entao:
//
//   1. `aria-modal="true"` no container;
//   2. o FOCO VAI para o botao de fechar ao abrir;
//   3. o foco FICA PRESO dentro (Tab e Shift+Tab circulam);
//   4. ao fechar, o foco VOLTA para o botao que abriu.
//
// **O item 4 e o que o app ja errou duas vezes** — o skip-link e o `hashchange`
// perderam o foco, e as duas custaram uma correcao.

/** O que pode receber foco dentro da vitrine. */
const FOCAVEIS = [
  'button:not([disabled]):not([hidden]):not([tabindex="-1"])',
  '[href]:not([tabindex="-1"])',
  'input:not([disabled]):not([hidden]):not([tabindex="-1"])',
  'select:not([disabled]):not([hidden]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([hidden]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"]):not([disabled]):not([hidden])',
].join(', ');
const ICONE_PADRAO = "./icons/roquetify.svg";
const DURACAO_BROWSING_MS = 2500;
const JANELA_SCROLL_PROGRAMATICO_MS = 600;

/**
 * Monta a vitrine.
 *
 * @param {object} opcoes
 * @param {HTMLElement} opcoes.raiz          o `#vitrine`
 * @param {HTMLElement} opcoes.botao         o botao que abre e fecha
 * @param {HTMLElement} opcoes.fechar        o botao de fechar de dentro
 * @param {HTMLElement} opcoes.capa          o `<img>` da capa grande
 * @param {HTMLElement} opcoes.fundo         o `<img>` do fundo
 * @param {HTMLElement} opcoes.titulo        o `<h2>`
 * @param {HTMLElement} opcoes.artista       o `<p>`
 * @param {HTMLElement} opcoes.fonte         a linha da fonte
 * @param {HTMLElement} opcoes.letra         o container da letra
 * @param {HTMLElement} opcoes.fila          o container da fila
 * @param {() => object|null} opcoes.faixaAtual
 * @param {() => object[]} opcoes.proximas
 * @param {(item: object) => void} opcoes.tocar
 * @param {() => HTMLElement|null} opcoes.fonteDaLetra  o `#lyrics-content`
 * @param {() => string} [opcoes.nomeDaFonte]
 * @param {() => void} [opcoes.garantirLetra]
 * @param {(imgEl: HTMLElement, item: object, opcoes?: object) => void} [opcoes.aplicarArte]
 * @param {(item: object) => string} [opcoes.obterCapa]
 */
// ===========================================================================
// O `(6)` DO OPERADOR — «esse botao era para aparecer SOMENTE dentro da vitrine»
// ===========================================================================
// ***As palavras dele:***
//
// > ***"ESSE BOTAO ERA PARA APARECER SOMENTE DENTRO DA VITRINE"***
//
// ***E depois, com a razao:***
//
// > ***"o botao de mudar o disco para quadrado ou redondo so era para aparecer
// > dentro da vitrine ate porque fora dela nao da pra ver o disco"***
//
// ---------------------------------------------------------------------------
// E A MEDICAO CONFIRMOU-O, e mostrou que o defeito e so de VISIBILIDADE
// ---------------------------------------------------------------------------
// **MEDIDO em 22/10/2026, com `sondas/o-dock-e-a-capa.py`:**
//
//     #disco-toggle ...... 44x44  em x=1732  ** visivel SIM **
//     title .............. "Disco: quadrado — clique para alternar"
//     e a vitrine esta aberta? ** NAO **
//
// ---------------------------------------------------------------------------
// E O BOTAO NAO PODE SER APAGADO — porque ele e a FONTE DA LOGICA
// ---------------------------------------------------------------------------
// ***O `#vtr-disco`, dentro da vitrine, DELEGA nele:***
//
//     #vtr-disco  --clique-->  #disco-toggle     (o padrao provado do L5661)
//
// > ### ***"Apagar o botao do dock partiria o da vitrine. *O que falta nao e
// > ### apagar: e dizer QUEM MANDA."***
//
// ***E um `<button hidden>` continua a responder ao `.click()`*** — *por isso
// esconder o do dock nao parte a delegacao.*
//
// ---------------------------------------------------------------------------
// A CORRECCAO: um atributo no `body`, e o CSS decide
// ---------------------------------------------------------------------------
// ***O `body` ganha `data-vitrine="aberta"` / `"fechada"`*** — *e o CSS esconde
// o `#disco-toggle` quando esta fechada.*
//
//     body[data-vitrine="fechada"] #disco-toggle { display: none; }
//
// > ### ***"O estado ja existia (`raiz.hidden`); faltava escreve-lo onde o CSS
// > ### o pudesse ler."***
// ===========================================================================
function marcarOVitrineAberto(aberta) {
  const corpo = globalThis.document?.body;
  if (corpo) corpo.dataset.vitrine = aberta ? "aberta" : "fechada";
}

export function criarVitrine(opcoes) {
  const {
    raiz, botao, fechar, capa, fundo, titulo, artista, fonte, letra, fila,
    faixaAtual, proximas, tocar, fonteDaLetra, nomeDaFonte, garantirLetra,
    tentarLetra, aplicarArte, obterCapa,
  } = opcoes;
  const capaPrev = opcoes.capaPrev ?? raiz?.querySelector?.("#vitrine-capa-prev") ?? null;

  if (!raiz || !botao) throw new Error("A vitrine precisa da raiz e do botao.");

  let aberta = false;
  /** Quem tinha o foco antes de abrir — para devolver a ele. */
  let focoAnterior = null;
  let navegandoLetra = false;
  let temporizadorNavegacao = 0;
  let ultimoScrollProgramatico = 0;
  let capaPrevTimer = 0;
  let ultimaFaixaIdCapa = "";

  function srcDe(imgEl) {
    return imgEl?.getAttribute?.("src") ?? imgEl?.src ?? "";
  }

  function resolverCapaDoItem(item, irmas = []) {
    if (!item) return "";
    if (typeof obterCapa === "function") {
      const viaCb = obterCapa(item);
      if (typeof viaCb === "string" && viaCb.trim() && !viaCb.endsWith("roquetify.svg")) {
        return viaCb;
      }
    }
    if (item.artworkUrl) return item.artworkUrl;
    const igual = (Array.isArray(irmas) ? irmas : []).find(
      (x) => x?.artworkUrl && x.name === item.name && x.creator === item.creator
    );
    return igual?.artworkUrl || "";
  }

  function criarGuardaDeErroDeImagem(imgEl, { esconder = false, diferido = false } = {}) {
    return () => {
      const aplicar = (srcAntes) => {
        const srcAtual = srcDe(imgEl);
        if (diferido && srcAtual && srcAtual !== srcAntes) return;
        if (esconder) {
          if (imgEl.style) imgEl.style.opacity = "0";
          imgEl.hidden = true;
          imgEl.removeAttribute?.("src");
          return;
        }
        if (!srcAtual || !srcAtual.endsWith("roquetify.svg")) {
          imgEl.src = ICONE_PADRAO;
        }
      };
      const srcAntes = srcDe(imgEl);
      if (diferido) {
        Promise.resolve().then(() => aplicar(srcAntes));
      } else {
        aplicar(srcAntes);
      }
    };
  }

  const agendarQuadro = (fn) => {
    if (typeof globalThis.requestAnimationFrame === "function") {
      globalThis.requestAnimationFrame(fn);
    } else {
      fn();
    }
  };

  function aoCarregarFundo() {
    if (!fundo) return;
    const srcAtual = srcDe(fundo);
    if (!srcAtual || srcAtual.endsWith("roquetify.svg") || srcAtual.startsWith("data:image/svg+xml")) {
      if (fundo.style) fundo.style.opacity = "0";
      fundo.hidden = true;
      return;
    }
    fundo.hidden = false;
    agendarQuadro(() => {
      if (fundo.style) fundo.style.opacity = "1";
    });
  }

  const aoErroNoFundo = fundo && typeof aplicarArte !== "function"
    ? criarGuardaDeErroDeImagem(fundo, { esconder: true, diferido: false })
    : null;
  const aoErroNaCapa = capa && typeof aplicarArte !== "function"
    ? criarGuardaDeErroDeImagem(capa, { esconder: false, diferido: false })
    : null;

  if (fundo && typeof fundo.addEventListener === "function") {
    fundo.addEventListener("load", aoCarregarFundo);
    if (aoErroNoFundo) fundo.addEventListener("error", aoErroNoFundo);
  }
  if (capa && aoErroNaCapa && typeof capa.addEventListener === "function") {
    capa.addEventListener("error", aoErroNaCapa);
  }

  // =========================================================================
  // O FUNDO — as duas camadas
  // =========================================================================
  // ***A CAPA DO FUNDO TROCA COM CROSSFADE — NAO A PIQUE.***
  // =========================================================================
  // *Fonte: `research-vitrine-ui.md` §2.4, lido do `mosesiscode/Bubble`
  // (`src/bubble/application.py`):*

  // > *"old/cur cover crossfade over **1800ms** + veil `rgba(0,0,0,150)`"*

  // ***MEDIDO no S8+ a 2026-11-11:*** *o `pintarFundo` fazia `fundo.src = …`
  // a seco. Entre duas faixas de capas de cores diferentes (o «Luxo No Baile»
  // roxo e o «Paredes WS» castanho), o ecra **piscava** — um salto de cor de
  // 100% num frame, quando o resto da vitrine anima em `180ms`.*

  // *A cura: `opacity: 0` no pico da troca, e volta a `1` com a transicao do
  // CSS (`styles.css` — `.vitrine-fundo img { transition: opacity 900ms }`).
  // O `1800` do Bubble e' o ciclo completo; aqui `900ms` em cada sentido da'
  // o mesmo tempo total e nunca deixa o fundo preto no meio.*

  // *Guarda contra troca dupla: se o utilizador salta rapidamente de faixa,
  // o `setTimeout` anterior e' cancelado — senao duas capas se cruzavam.*
  let trocaDeCapaAgendada = 0;
  /**
   * @param {object|null} item
   */
  function pintarFundo(item) {
    if (!fundo) return;
    const capa64 = resolverCapaDoItem(item, proximas?.() ?? []);
    // A cor da fonte entra como variavel — o CSS usa no gradiente.
    const cor = typeof item?.tone === "string" && /^#[0-9a-f]{3,8}$/i.test(item.tone)
      ? item.tone
      : "";
    if (cor) raiz.style.setProperty("--vitrine-tom", cor);
    else raiz.style.removeProperty("--vitrine-tom");

    if (!item || (!capa64 && typeof aplicarArte !== "function")) {
      if (trocaDeCapaAgendada) clearTimeout(trocaDeCapaAgendada);
      trocaDeCapaAgendada = 0;
      fundo.removeAttribute?.("src");
      fundo.hidden = true;
      return;
    }
    // *Ja' esta' esta capa: nao ha nada para cruzar.*
    const srcAtualFundo = srcDe(fundo);
    if (capa64 && srcAtualFundo === capa64 && !fundo.hidden) return;
    if (trocaDeCapaAgendada) clearTimeout(trocaDeCapaAgendada);
    const aplicarFundo = () => {
      trocaDeCapaAgendada = 0;
      fundo.alt = "";
      if (typeof aplicarArte === "function") {
        fundo.hidden = !capa64;
        aplicarArte(fundo, item, {
          papel: "fundo",
          urlInicial: capa64,
          manterElemento: true,
          esconderNoErro: true,
          fallback: "",
        });
        if (capa64) {
          fundo.hidden = false;
          agendarQuadro(() => { if (fundo.style) fundo.style.opacity = "1"; });
        }
        return;
      }
      fundo.src = capa64;
      fundo.hidden = false;
      // *`rAF` para garantir que o browser pinta o `opacity: 0` antes de subir.*
      agendarQuadro(() => { if (fundo.style) fundo.style.opacity = "1"; });
    };
    // *Primeira abertura (sem capa anterior): aplica de imediato sem <img> vazio.*
    if (!srcAtualFundo || fundo.hidden) {
      if (fundo.style) fundo.style.opacity = "0";
      aplicarFundo();
      return;
    }
    // *1. apaga (o CSS leva 900ms a chegar a `opacity: 0`)*
    if (fundo.style) fundo.style.opacity = "0";
    // *2. no fim do fade-out, troca a imagem e deixa o CSS acender de novo*
    trocaDeCapaAgendada = setTimeout(aplicarFundo, 900);
  }

  // =========================================================================
  // A LETRA — a MESMA que o painel ja renderizou (Cinema Flow Lyrics)
  // =========================================================================
  // **Nao buscamos de novo.** Copiamos os `<p class="lyrics-line">` do painel,
  // com os ouvintes de clique junto: clicar numa linha continua pulando para
  // aquele trecho, igual ao painel.
  //
  // A sincronia usa a classe `is-active`, que o `syncLyrics` do app ja troca
  // **no elemento do painel**. Entao a vitrine precisa espelhar a cada troca,
  // marcando tambem `data-distancia` (0..3) para a hierarquia optica.
  function aplicarDistanciasNaLetra(linhas) {
    if (!linhas || !linhas.length) return -1;
    let idxAtiva = -1;
    for (let i = 0; i < linhas.length; i += 1) {
      if (linhas[i].classList?.contains?.("is-active")) {
        idxAtiva = i;
        break;
      }
    }
    for (let i = 0; i < linhas.length; i += 1) {
      const el = linhas[i];
      if (!el?.dataset) continue;
      if (idxAtiva >= 0) {
        el.dataset.distancia = String(Math.min(3, Math.abs(i - idxAtiva)));
      } else {
        delete el.dataset.distancia;
      }
    }
    return idxAtiva;
  }

  function limparNavegacaoLetra() {
    if (temporizadorNavegacao) {
      clearTimeout(temporizadorNavegacao);
      temporizadorNavegacao = 0;
    }
    navegandoLetra = false;
    letra?.classList?.remove?.("is-browsing");
  }

  function marcarNavegandoLetra() {
    if (!letra) return;
    navegandoLetra = true;
    letra.classList?.add?.("is-browsing");
    if (temporizadorNavegacao) clearTimeout(temporizadorNavegacao);
    temporizadorNavegacao = setTimeout(limparNavegacaoLetra, DURACAO_BROWSING_MS);
  }

  function aoRolarLetra() {
    if (Date.now() - ultimoScrollProgramatico < JANELA_SCROLL_PROGRAMATICO_MS) return;
    marcarNavegandoLetra();
  }

  if (letra && typeof letra.addEventListener === "function") {
    letra.addEventListener("wheel", marcarNavegandoLetra, { passive: true });
    letra.addEventListener("touchstart", marcarNavegandoLetra, { passive: true });
    letra.addEventListener("scroll", aoRolarLetra, { passive: true });
  }

  function copiarLetra() {
    if (!letra) return;
    const origem = fonteDaLetra?.();
    if (!origem) return;

    // O status ("Procurando letra...", "Esta faixa e instrumental.") tambem
    // viaja — **senao a vitrine ficaria vazia sem dizer por que.**
    const status = origem.parentElement?.querySelector(".lyrics-status");
    const linhas = [...origem.querySelectorAll(".lyrics-line")];

    if (!linhas.length) {
      if (letra.dataset) letra.dataset.estado = "status";
      const textoStatus = (status?.textContent || "").trim() || "Escolha uma faixa para procurar a letra.";
      const cartao = document.createElement("div");
      cartao.className = "vitrine-letra-vazia";
      const vazio = document.createElement("p");
      vazio.className = "lyrics-status";
      vazio.textContent = textoStatus;
      cartao.append(vazio);

      const item = faixaAtual?.() ?? null;
      const procurando = /procurando/i.test(textoStatus);
      const desligada = /desligada/i.test(textoStatus);
      if (item && !item.isLive && !procurando && (typeof tentarLetra === "function" || typeof garantirLetra === "function")) {
        const grupoAcoes = document.createElement("div");
        grupoAcoes.className = "vitrine-letra-vazia-acoes";

        const acao = document.createElement("button");
        acao.type = "button";
        acao.className = "text-button vitrine-letra-acao";
        acao.textContent = desligada ? "Ativar e buscar letra" : "Tentar buscar letra";
        acao.addEventListener("click", () => {
          if (typeof tentarLetra === "function") tentarLetra({ reativar: desligada });
          else garantirLetra?.();
        });
        grupoAcoes.append(acao);

        if (!desligada) {
          const btnManual = document.createElement("button");
          btnManual.type = "button";
          btnManual.className = "text-button vitrine-letra-acao";
          btnManual.textContent = "Buscar / Colar letra";
          btnManual.addEventListener("click", () => {
            globalThis.__roquetifyAbrirBuscaManualLetra?.();
          });
          grupoAcoes.append(btnManual);

          const btnLrc = document.createElement("button");
          btnLrc.type = "button";
          btnLrc.className = "text-button vitrine-letra-acao";
          btnLrc.textContent = "Importar .LRC";
          btnLrc.addEventListener("click", () => {
            document.getElementById("vtr-lyric-lrc-file")?.click?.();
          });
          grupoAcoes.append(btnLrc);
        }

        cartao.append(grupoAcoes);
      }
      letra.replaceChildren(cartao);
      return;
    }

    if (letra.dataset) letra.dataset.estado = "sincronizada";
    const clones = linhas.map((linha) => {
      const p = document.createElement("p");
      p.className = linha.className; // preserva `is-active` e `lyrics-interludio`
      if (linha.dataset?.sincronizada) p.dataset.sincronizada = linha.dataset.sincronizada;
      if (linha.dataset?.tempoFmt) p.dataset.tempoFmt = linha.dataset.tempoFmt;
      const progVerso = linha.style?.getPropertyValue?.("--progresso-verso");
      if (progVerso) p.style?.setProperty?.("--progresso-verso", progVerso);
      const palavras = typeof linha.querySelectorAll === "function"
        ? [...linha.querySelectorAll(".lyrics-word")]
        : [];
      if (palavras.length > 0) {
        for (const w of palavras) {
          const span = document.createElement("span");
          span.className = w.className;
          span.textContent = w.textContent;
          p.append(span);
        }
      } else {
        p.textContent = linha.textContent;
      }
      // O clique pula para o trecho, como no painel.
      p.addEventListener("click", () => linha.click());
      return p;
    });
    aplicarDistanciasNaLetra(clones);
    letra.replaceChildren(...clones);
  }

  /** Espelha progresso karaoke e palavras ativas sem acionar rolagem extra. */
  function espelharPalavrasAtivas() {
    if (!aberta || !letra) return;
    const origem = fonteDaLetra?.();
    if (!origem) return;
    const origemAtiva = origem.querySelector?.(".lyrics-line.is-active");
    const linhaAtiva = letra.querySelector?.(".lyrics-line.is-active");
    if (!origemAtiva || !linhaAtiva) return;
    const progVerso = origemAtiva.style?.getPropertyValue?.("--progresso-verso");
    if (progVerso) linhaAtiva.style?.setProperty?.("--progresso-verso", progVerso);
    if (typeof origemAtiva.querySelectorAll === "function" && typeof linhaAtiva.querySelectorAll === "function") {
      const wOrig = origemAtiva.querySelectorAll(".lyrics-word");
      const wAlvo = linhaAtiva.querySelectorAll(".lyrics-word");
      const totalW = Math.min(wOrig.length, wAlvo.length);
      for (let j = 0; j < totalW; j += 1) {
        wAlvo[j].classList.toggle("is-cantada", wOrig[j].classList.contains("is-cantada"));
        wAlvo[j].classList.toggle("is-atual", wOrig[j].classList.contains("is-atual"));
      }
    }
  }

  /** Espelha a linha ativa do painel. Chamado a cada troca de linha. */
  function espelharLinhaAtiva() {
    if (!aberta || !letra) return;
    const origem = fonteDaLetra?.();
    if (!origem) return;
    const origemLinhas = [...origem.querySelectorAll(".lyrics-line")];
    const minhas = [...letra.querySelectorAll(".lyrics-line")];
    if (origemLinhas.length !== minhas.length) {
      // A letra mudou de tamanho: e outra faixa, ou outro provedor.
      copiarLetra();
      return;
    }
    let linhaAtiva = null;
    for (let i = 0; i < origemLinhas.length; i += 1) {
      const ativa = origemLinhas[i].classList.contains("is-active");
      minhas[i].classList.toggle("is-active", ativa);
      if (ativa) linhaAtiva = minhas[i];
    }
    espelharPalavrasAtivas();
    aplicarDistanciasNaLetra(minhas);
    if (linhaAtiva && !navegandoLetra) {
      // `scrollIntoView` com `smooth` e o que faz a letra ACOMPANHAR.
      const semMovimento = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      ultimoScrollProgramatico = Date.now();
      linhaAtiva.scrollIntoView?.({ block: "center", behavior: semMovimento ? "auto" : "smooth" });
    }
  }

  // =========================================================================
  // A FILA — navegacao somente pelas setas <> (sem sequestro da roda do mouse)
  // =========================================================================
  const filaWrap = raiz?.querySelector?.("#vitrine-fila-wrap") ?? fila?.parentElement ?? null;
  const btnFilaPrev = raiz?.querySelector?.("#vtr-fila-prev") ?? null;
  const btnFilaNext = raiz?.querySelector?.("#vtr-fila-next") ?? null;
  let observadorDaFila = null;

  function atualizarSetasDaFila() {
    if (!fila) return;
    const scrollW = Number(fila.scrollWidth) || 0;
    const clientW = Number(fila.clientWidth) || 0;
    const maxScroll = Math.max(0, scrollW - clientW);
    const semRolagem = maxScroll <= 4;
    filaWrap?.classList?.toggle?.("sem-rolagem", semRolagem);
    const left = Number(fila.scrollLeft) || 0;
    const noInicio = semRolagem || left <= 2;
    const noFim = semRolagem || left >= maxScroll - 2;
    if (btnFilaPrev) {
      btnFilaPrev.disabled = noInicio;
      btnFilaPrev.classList?.toggle?.("is-limite", noInicio);
    }
    if (btnFilaNext) {
      btnFilaNext.disabled = noFim;
      btnFilaNext.classList?.toggle?.("is-limite", noFim);
    }
  }

  function rolarFilaPor(sinal) {
    if (!fila) return;
    const passo = Math.max(240, Math.round((Number(fila.clientWidth) || 520) * 0.58));
    const semMovimento = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (typeof fila.scrollBy === "function") {
      fila.scrollBy({ left: sinal * passo, behavior: semMovimento ? "auto" : "smooth" });
    } else {
      fila.scrollLeft = Math.max(0, (Number(fila.scrollLeft) || 0) + sinal * passo);
    }
    atualizarSetasDaFila();
  }

  const aoClicarFilaPrev = () => rolarFilaPor(-1);
  const aoClicarFilaNext = () => rolarFilaPor(1);

  btnFilaPrev?.addEventListener?.("click", aoClicarFilaPrev);
  btnFilaNext?.addEventListener?.("click", aoClicarFilaNext);
  fila?.addEventListener?.("scroll", atualizarSetasDaFila, { passive: true });
  if (fila && typeof globalThis.ResizeObserver === "function") {
    observadorDaFila = new globalThis.ResizeObserver(() => atualizarSetasDaFila());
    observadorDaFila.observe(fila);
  }

  function mesmaFaixaNaFila(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.entryId && b.entryId) return a.entryId === b.entryId && a.id === b.id;
    if (a.id && b.id && a.id === b.id) return true;
    if (a.streamUrl && b.streamUrl && a.streamUrl === b.streamUrl) return true;
    return false;
  }

  function montarFila() {
    if (!fila) return;
    const itens = proximas?.() ?? [];
    const atual = faixaAtual?.() ?? null;
    if (!itens.length) {
      const vazio = document.createElement("p");
      vazio.className = "vitrine-faixa";
      vazio.textContent = "A fila está vazia.";
      vazio.style.cursor = "default";
      fila.replaceChildren(vazio);
      atualizarSetasDaFila();
      return;
    }
    let botaoAtivo = null;
    fila.replaceChildren(...itens.map((item) => {
      const b = document.createElement("button");
      b.type = "button";
      const ehAtual = mesmaFaixaNaFila(item, atual);
      b.className = ehAtual ? "vitrine-faixa is-atual" : "vitrine-faixa";
      if (ehAtual) {
        b.setAttribute("aria-current", "true");
        botaoAtivo = b;
      }
      b.setAttribute("aria-label", ehAtual
        ? `Tocando agora: ${item.name} de ${item.creator}`
        : `Tocar ${item.name} de ${item.creator}`);
      const img = document.createElement("img");
      img.alt = "";
      // 2026-10-27 - A MINIATURA DA FILA TAMBEM HERDA A ARTE.
      const urlCapa = resolverCapaDoItem(item, itens);
      if (typeof aplicarArte === "function") {
        aplicarArte(img, item, {
          papel: "fila",
          urlInicial: urlCapa,
          manterElemento: true,
        });
      } else {
        img.addEventListener?.(
          "error",
          criarGuardaDeErroDeImagem(img, { esconder: false, diferido: false })
        );
        img.src = urlCapa || ICONE_PADRAO;
      }
      const nome = document.createElement("strong");
      if (ehAtual) {
        const eqInd = document.createElement("span");
        eqInd.className = "indicador-tocando";
        eqInd.setAttribute("aria-hidden", "true");
        for (let k = 0; k < 4; k += 1) eqInd.append(document.createElement("i"));
        const txt = document.createElement("span");
        txt.textContent = item.name;
        nome.append(eqInd, txt);
      } else {
        nome.textContent = item.name;
      }
      const quem = document.createElement("span");
      quem.textContent = item.creator;
      b.append(img, nome, quem);
      b.addEventListener("click", () => tocar?.(item));
      return b;
    }));
    agendarQuadro(() => {
      if (botaoAtivo && typeof fila.scrollTo === "function" && typeof botaoAtivo.offsetLeft === "number") {
        const alvo = Math.max(0, botaoAtivo.offsetLeft - Math.max(0, ((fila.clientWidth || 0) - (botaoAtivo.offsetWidth || 0)) / 2));
        const semMovimento = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        fila.scrollTo({ left: alvo, behavior: semMovimento ? "auto" : "smooth" });
      }
      atualizarSetasDaFila();
    });
  }

  // =========================================================================
  // ABRIR E FECHAR
  // =========================================================================
  function atualizar() {
    const item = faixaAtual?.() ?? null;
    if (titulo) titulo.textContent = item?.name ?? "Nenhuma faixa";
    if (artista) artista.textContent = item ? `${item.creator}` : "";
    if (fonte) {
      const nome = nomeDaFonte?.(item) ?? "";
      fonte.textContent = item && nome ? nome : "";
    }
    if (capa) {
      // 2026-10-27 - A CAPA QUE FALTA HERDA A DE UMA FAIXA IGUAL ou usa obterCapa/aplicarArte.
      const irmas = proximas?.() ?? [];
      const urlCapa = resolverCapaDoItem(item, irmas);
      const idCapaAtual = item?.id ?? item?.name ?? "";
      const srcAnterior = srcDe(capa);
      const deveCruzarCapa = Boolean(
        aberta &&
        capaPrev &&
        srcAnterior &&
        !srcAnterior.endsWith("roquetify.svg") &&
        ultimaFaixaIdCapa &&
        idCapaAtual &&
        idCapaAtual !== ultimaFaixaIdCapa &&
        srcAnterior !== urlCapa
      );
      if (deveCruzarCapa) {
        if (capaPrevTimer) {
          clearTimeout(capaPrevTimer);
          capaPrevTimer = 0;
        }
        capaPrev.src = srcAnterior;
        capaPrev.hidden = false;
        if (capaPrev.style) {
          capaPrev.style.transition = "none";
          capaPrev.style.opacity = "1";
        }
      }
      capa.alt = item ? `Capa de ${item.name}` : "";
      if (typeof aplicarArte === "function" && item) {
        aplicarArte(capa, item, {
          papel: "capa",
          urlInicial: urlCapa,
          manterElemento: true,
          fallback: ICONE_PADRAO,
        });
      } else {
        capa.src = urlCapa || ICONE_PADRAO;
      }
      ultimaFaixaIdCapa = idCapaAtual;
      if (deveCruzarCapa && capaPrev) {
        agendarQuadro(() => {
          if (!capaPrev.style) return;
          capaPrev.style.transition = "opacity 360ms ease";
          capaPrev.style.opacity = "0";
        });
        capaPrevTimer = setTimeout(() => {
          capaPrevTimer = 0;
          capaPrev.hidden = true;
          capaPrev.removeAttribute?.("src");
        }, 360);
      }
    }
    pintarFundo(item);
    copiarLetra();
    montarFila();
  }

  function abrir() {
    if (aberta) return;
    aberta = true;
    // =======================================================================
    // QUEM TINHA O FOCO, PARA DEVOLVER DEPOIS
    // =======================================================================
    // **E o `body` NAO SERVE como "quem tinha o foco".** MEDIDO: ao fechar, o
    // foco voltava para `BODY` em vez do botao — porque o clique no botao ja
    // tinha movido o foco, e o `document.activeElement` no momento da abertura
    // pode ser o `body` (o Chrome nao foca todo `<button>` no clique por
    // mouse).
    //
    // > *Guardar "quem tinha o foco" e guardar o `body` quando ninguem tinha.*
    //
    // A regra certa: **guardar quem tinha o foco SE for um elemento de
    // verdade** — e cair no botao quando for `body` ou `null`.
    const ativo = globalThis.document?.activeElement ?? null;
    focoAnterior = ativo && ativo !== globalThis.document?.body ? ativo : null;
    atualizar();
    // =======================================================================
    // A ABERTURA E UM MOMENTO PROPRIO PARA BUSCAR A LETRA
    // =======================================================================
    // MEDIDO: abrir a vitrine numa faixa que ja toca deixava **0 linhas por 26
    // segundos** — porque o `loadLyrics` so rodava na troca de faixa.
    //
    // **A vitrine nao busca nada sozinha** (ela nao conhece a rota de letra);
    // ela PEDE, e o app decide se busca. *A guarda de "ja tenho esta letra"
    // fica no app, que e quem sabe.*
    garantirLetra?.();
    raiz.hidden = false;
    botao.setAttribute("aria-expanded", "true");
    botao.setAttribute("aria-pressed", "true");
    marcarOVitrineAberto(true);
    agendarQuadro(() => atualizarSetasDaFila());
    fechar?.focus?.();
  }

  function fecharVitrine() {
    if (!aberta) return;
    aberta = false;
    if (trocaDeCapaAgendada) {
      clearTimeout(trocaDeCapaAgendada);
      trocaDeCapaAgendada = 0;
    }
    if (capaPrevTimer) {
      clearTimeout(capaPrevTimer);
      capaPrevTimer = 0;
    }
    if (capaPrev) {
      capaPrev.hidden = true;
      if (capaPrev.style) capaPrev.style.opacity = "0";
      capaPrev.removeAttribute?.("src");
    }
    limparNavegacaoLetra();
    const estudio = raiz?.querySelector?.("#vtr-estudio-card");
    if (estudio && !estudio.hidden) {
      raiz.querySelector("#vtr-estudio-toggle")?.click?.();
    }
    raiz.hidden = true;
    botao.setAttribute("aria-expanded", "false");
    botao.setAttribute("aria-pressed", "false");
    // **O foco volta para quem abriu.** Se nao havia ninguem (ou era o
    // `body`), cai no BOTAO — que e o caminho de volta que faz sentido.
    const alvo = focoAnterior?.isConnected ? focoAnterior : botao;
    alvo?.focus?.();
    focoAnterior = null;
    marcarOVitrineAberto(false);
  }

  // =========================================================================
  // OS EVENTOS
  // =========================================================================
  // =========================================================================
  // O `(11)` DO OPERADOR — «ao apertar pause na vitrine ela sai automaticamente»
  // =========================================================================
  // ***Aqui esteve, e era o defeito:***
  //
  //     botao.addEventListener("click", () => (aberta ? fecharVitrine() : abrir()));
  //
  // ---------------------------------------------------------------------------
  // E O `app.js` TEM O MESMO LISTENER NO MESMO BOTAO
  // ---------------------------------------------------------------------------
  //     app.js L6691   vitrineToggle.addEventListener("click", alternarAVitrine);
  //
  // ***Dois handlers no mesmo clique, e os dois ALTERNAM:***
  //
  //     clique -> este:            aberta=false -> abre    (aberta = true)
  //            -> alternarAVitrine: ve aberta -> FECHA    (aberta = false)
  //
  // **MEDIDO em 22/10/2026, com os dois a correr:**
  //
  //     cliquei no `#vitrine-toggle`:
  //       hidden: true -> ** true **     <<< NAO ABRIU
  //       aria-expanded: **"false"**     <<< o `abrir()` correu, e o `fechar()` logo a seguir
  //
  // > ### ***"Abrir e fechar no mesmo clique: *o resultado e nada."***
  //
  // ---------------------------------------------------------------------------
  // E A REGRA ESTAVA ESCRITA NO `app.js`, sobre o `alternarAVitrine`
  // ---------------------------------------------------------------------------
  // > ***"Uma funcao so, usada pelo atalho E pelo clique — *para os dois nao
  // > divergirem, que e o defeito classico de ter dois caminhos."***
  //
  // ***O dono do clique e o `app.js`*** — *e ele e o unico que sabe do resto:*
  //
  //     `alternarAVitrine` ... abre/fecha, alinha os controles, e liga o CAMPO FLUIDO
  //
  // > ### ***"O `vitrine.mjs` nao sabe do campo fluido. *Quem abre a vitrine tem de
  // > saber — e por isso o clique nao e dele."***
  //
  // ---------------------------------------------------------------------------
  // E O QUE ESTE MODULO CONTINUA A FAZER COM O BOTAO
  // ---------------------------------------------------------------------------
  // ***Tres coisas legitimas, e todas ficam:***
  //
  //     o `aria-expanded` e o `aria-pressed`    <<< o leitor de ecra
  //     e o FOCO a voltar ao botao ao fechar    <<< quem abriu, volta
  //
  // ***So o clique sai.***
  // =========================================================================
  fechar?.addEventListener("click", fecharVitrine);

  // =========================================================================
  // `Esc` FECHA — e o `Tab` NAO ESCAPA
  // =========================================================================
  // O `keydown` entra no DOCUMENTO, e nao na raiz: **enquanto a vitrine esta
  // aberta o foco pode estar em qualquer lugar dela**, e um ouvinte preso na
  // raiz perderia as teclas quando o foco saisse dela.
  function aoTeclar(evento) {
    if (!aberta) return;

    if (evento.key === "Escape") {
      if (evento.defaultPrevented) return;
      if (globalThis.document?.querySelector?.("dialog[open], #queue-panel:not([hidden]), #lyrics-panel:not([hidden]), #eq-panel:not([hidden]), #track-context-menu:not([hidden])")) return;
      const estudio = raiz?.querySelector?.("#vtr-estudio-card");
      if (estudio && !estudio.hidden) {
        evento.preventDefault();
        evento.stopPropagation?.();
        raiz.querySelector("#vtr-estudio-toggle")?.click?.();
        return;
      }
      const painel = raiz?.querySelector("#vtr-visual-ajustes");
      if (painel && !painel.hidden) {
        evento.preventDefault();
        evento.stopPropagation?.();
        raiz.querySelector("#vtr-visual-painel")?.click();
        return;
      }
      evento.preventDefault();
      evento.stopPropagation?.();
      fecharVitrine();
      return;
    }

    if (evento.key !== "Tab") return;

    // **A armadilha do foco.** Sem ela, o `Tab` sai da vitrine e vai para a
    // pagina de tras — que esta visivelmente coberta. Quem usa leitor de tela
    // passa a navegar em algo que nao consegue ver.
    const focaveis = [...raiz.querySelectorAll(FOCAVEIS)]
      .filter((el) => !el.disabled && el.offsetParent !== null && el.getAttribute("aria-hidden") !== "true");
    if (!focaveis.length) return;

    const primeiro = focaveis[0];
    const ultimo = focaveis[focaveis.length - 1];
    const ativo = globalThis.document?.activeElement;

    if (evento.shiftKey && ativo === primeiro) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && ativo === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }
  globalThis.document?.addEventListener("keydown", aoTeclar);

  /* =========================================================================
   * `mostrarLetra` — a preferencia da letra chega na VITRINE
   * =========================================================================
   * **O DEFEITO, e ele e o mesmo de hoje:** *o `app.js` chamava*
   *
   *     vitrine?.mostrarLetra?.(false);
   *
   * ***com `?.` nos DOIS — e o metodo nao existia.*** *O `?.` impediu o crash
   * e **escondeu** que a preferencia nunca chegava aqui.*
   *
   * > ***E a mesma forma do `window.roquetifyDesktop?.setMiniPlayer?.()` que
   * > causou o "nem vira mini": a chamada opcional que nao faz nada e nao
   * > avisa.***
   *
   * **O operador disse:** *"nem sempre a pessoa vai querer as letras as vezes
   * pode querer as vezes nao"* — *e a vitrine mostra letra **sempre**, sem
   * botao nenhum.*
   *
   * **Agora ela obedece** — *e o `nunca` esconde a letra, deixando a capa e a
   * fila com o espaco.*
   */
  function mostrarLetra(quer) {
    // **`hidden` no elemento da letra** — *e nao `display: none` por CSS de
    // fora: quem manda aqui e a preferencia, e ela tem de vencer.*
    if (letra) letra.hidden = quer === false;
    // **E o corpo ganha um sinal**, para o CSS poder dar mais espaco a capa.
    raiz?.classList.toggle("sem-letra", quer === false);
  }

  return {
    abrir,
    fechar: fecharVitrine,
    atualizar,
    atualizarFila: montarFila,
    espelharLinhaAtiva,
    espelharPalavrasAtivas,
    mostrarLetra,
    estaAberta: () => aberta,
    /** Solta todos os ouvintes e temporizadores da vitrine. */
    desmontar: () => {
      if (trocaDeCapaAgendada) {
        clearTimeout(trocaDeCapaAgendada);
        trocaDeCapaAgendada = 0;
      }
      if (capaPrevTimer) {
        clearTimeout(capaPrevTimer);
        capaPrevTimer = 0;
      }
      limparNavegacaoLetra();
      globalThis.document?.removeEventListener("keydown", aoTeclar);
      letra?.removeEventListener?.("wheel", marcarNavegandoLetra);
      letra?.removeEventListener?.("touchstart", marcarNavegandoLetra);
      letra?.removeEventListener?.("scroll", aoRolarLetra);
      fila?.removeEventListener?.("scroll", atualizarSetasDaFila);
      btnFilaPrev?.removeEventListener?.("click", aoClicarFilaPrev);
      btnFilaNext?.removeEventListener?.("click", aoClicarFilaNext);
      observadorDaFila?.disconnect?.();
      observadorDaFila = null;
      if (fundo) {
        fundo.removeEventListener?.("load", aoCarregarFundo);
        if (aoErroNoFundo) fundo.removeEventListener?.("error", aoErroNoFundo);
      }
      if (capa && aoErroNaCapa) {
        capa.removeEventListener?.("error", aoErroNaCapa);
      }
    },
  };
}
