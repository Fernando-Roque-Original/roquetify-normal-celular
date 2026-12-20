// ===========================================================================
// QoL DO CELULAR — gestos, teclado virtual, voltar nativo, long-press e «...»
// ===========================================================================
//
// Modulo dedicado de ergonomia mobile chamado uma unica vez por `src/app.js`:
//   1. Tocar no `.player-dock` abre a `#vitrine`; swipe horizontal troca faixa.
//   2. Long-press (500 ms, `ViewConfiguration.getLongPressTimeout()`) e botao
//      «...» (`.qol-mais`) abrem `#track-context-menu` sem botoes aninhados,
//      sem duplicar `.track-more`, sem cliques fantasmas e sem menu fora da tela.
//   3. Pull-down suave no topo / capa da `#vitrine` fecha a tela cheia sem
//      conflitar com scroll de `#vitrine-letra`, `#vitrine-fila`, sliders ou EQ.
//   4. Deteccao de teclado virtual via `window.visualViewport` (`<= 760px`),
//      alternando `document.body.dataset.tecladoAberto = "1"` enquanto digita.
//   5. Hook global `window.__roquetifyVoltarCelular = () => boolean` para o
//      botao/gesto Voltar do Android fechar camadas em ordem de prioridade sem
//      matar o audio em segundo plano.
// ===========================================================================

const ESPERA_DO_LONGO = 500;                // `getLongPressTimeout()` do Android
const TOLERANCIA_DE_MOVIMENTO = 10;         // px — abaixo disto e' toque, acima e' scroll
const LARGURA_MAXIMA_MOBILE = 760;          // px — retrato mobile `@media (max-width: 760px)`
const ALTURA_MAXIMA_PAISAGEM_MOBILE = 500;  // px — paisagem mobile (ex.: S20 FE 771x321, 844x390)
const LARGURA_MAXIMA_PAISAGEM_MOBILE = 960; // px — limite superior de largura em paisagem mobile
const JANELA_BLOQUEIO_FANTASMA_MS = 400;

const SELETOR_DE_ITEM =
  ".track-row, .album-card, .result-card, .home-atalho, .home-chip, [data-item-id]";

const SELETOR_IGNORAR_PULL_VITRINE = [
  "#vitrine-letra",
  ".vitrine-letra",
  ".vitrine-letra-coluna",
  "#vitrine-fila",
  ".vitrine-fila",
  "#vitrine-fila-wrap",
  "#vtr-estudio-card",
  ".vtr-estudio-card",
  "#vtr-visual-ajustes",
  ".vitrine-ajustes",
  "#vtr-guias",
  ".vtr-guias-bar",
  "#vtr-transporte",
  ".vitrine-transporte",
  ".vitrine-tempo",
  ".vitrine-volume-linha",
  "input",
  "select",
  "textarea",
  "button",
  "a",
  "[role='button']",
  "[role='tab']",
  "[role='slider']",
].join(", ");

const TIPOS_INPUT_SEM_TECLADO = new Set([
  "range",
  "checkbox",
  "radio",
  "file",
  "button",
  "submit",
  "reset",
  "color",
  "image",
  "hidden",
]);

function larguraViewport() {
  const w = Number(globalThis.window?.innerWidth ?? globalThis.innerWidth ?? 0);
  if (Number.isFinite(w) && w > 0) return w;
  const docW = Number(globalThis.document?.documentElement?.clientWidth ?? 0);
  return Number.isFinite(docW) && docW > 0 ? docW : 0;
}

function alturaViewport() {
  const h = Number(globalThis.window?.innerHeight ?? globalThis.innerHeight ?? 0);
  if (Number.isFinite(h) && h > 0) return h;
  const docH = Number(globalThis.document?.documentElement?.clientHeight ?? 0);
  return Number.isFinite(docH) && docH > 0 ? docH : 0;
}

function ehPaisagemMobileCompacta(w, h) {
  return h > 0 && h <= ALTURA_MAXIMA_PAISAGEM_MOBILE && w > 0 && w <= LARGURA_MAXIMA_PAISAGEM_MOBILE;
}

function ehViewportMobile() {
  const w = larguraViewport();
  if (w <= 0) return true;
  if (w <= LARGURA_MAXIMA_MOBILE) return true;
  return ehPaisagemMobileCompacta(w, alturaViewport());
}

function ehViewportMobileEstrito() {
  const w = larguraViewport();
  if (w <= 0) return false;
  if (w <= LARGURA_MAXIMA_MOBILE) return true;
  return ehPaisagemMobileCompacta(w, alturaViewport());
}

function prefereMovimentoReduzido() {
  try {
    return Boolean(globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

function vibrarCurto(ms = 10) {
  try {
    globalThis.navigator?.vibrate?.(ms);
  } catch {
    /* opcional */
  }
}

function prenderNumero(valor, minimo, maximo) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return minimo;
  return Math.max(minimo, Math.min(maximo, n));
}

function ehElemento(valor) {
  return Boolean(
    valor
    && typeof valor === "object"
    && (typeof Element === "undefined" ? valor.nodeType === 1 : valor instanceof Element)
  );
}

function ehCampoDeTexto(el) {
  if (!ehElemento(el)) return false;
  if (el.disabled) return false;
  if (el.getAttribute?.("aria-hidden") === "true") return false;
  const tag = String(el.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA") {
    return !el.readOnly || el.dataset?.desbloquearAoTocar === "true";
  }
  if (tag === "INPUT") {
    const tipo = String(el.getAttribute?.("type") || el.type || "text").toLowerCase();
    if (TIPOS_INPUT_SEM_TECLADO.has(tipo)) return false;
    if (el.readOnly && el.dataset?.desbloquearAoTocar !== "true") return false;
    return true;
  }
  if (el.isContentEditable === true) return true;
  const attr = el.getAttribute?.("contenteditable");
  return attr === "" || attr === "true";
}

function ehRotaHome(hash) {
  const base = String(hash ?? "")
    .trim()
    .split("?")[0]
    .replace(/\/+$/, "")
    .toLowerCase();
  return base === "" || base === "#" || base === "#/home";
}

/**
 * Liga as QoL de toque, teclado virtual e navegacao mobile do celular.
 *
 * @param {object} [opcoes]
 * @param {HTMLElement|null} [opcoes.playerDock]
 * @param {() => void} [opcoes.abrirVitrine]
 * @param {() => void} [opcoes.fecharVitrine]
 * @param {(item: {elemento: Element, id: string|null}, x: number, y: number) => void} [opcoes.abrirMenu]
 * @param {() => void} [opcoes.proximaFaixa]
 * @param {() => void} [opcoes.faixaAnterior]
 * @param {(alvo: {elemento: Element, id: string}) => void} [opcoes.adicionarAFila]
 * @returns {() => void} funcao para desligar tudo
 */
export function ligarQoLDoCelular({
  playerDock,
  abrirVitrine,
  fecharVitrine,
  abrirMenu,
  proximaFaixa,
  faixaAnterior,
  adicionarAFila,
} = {}) {
  const doc = globalThis.document;
  const win = globalThis.window;
  if (!doc) return () => {};

  const limpezas = [];
  let ultimoSwipeMs = 0;
  let elementoUltimoSwipe = null;
  let cliqueFantasmaLongo = null;

  function marcarSwipeRecente(elemento = null) {
    ultimoSwipeMs = Date.now();
    elementoUltimoSwipe = elemento;
  }

  function marcarCliqueFantasmaLongo(elemento) {
    cliqueFantasmaLongo = {
      elemento: elemento ?? null,
      ate: Date.now() + JANELA_BLOQUEIO_FANTASMA_MS,
    };
  }

  function fecharMenuDeContextoSeAberto() {
    const menu = doc.getElementById?.("track-context-menu");
    if (!menu || menu.hidden) return false;
    menu.hidden = true;
    menu.replaceChildren?.();
    return true;
  }

  function ajustarMenuDeContextoNoViewport() {
    const menu = doc.getElementById?.("track-context-menu");
    if (!menu || menu.hidden) return;
    const vw = larguraViewport();
    const vh = alturaViewport();

    if (menu.style) {
      const topInline = Number.parseFloat(menu.style.top);
      if (Number.isFinite(topInline) && topInline < 8) {
        menu.style.top = "8px";
      }
      const leftInline = Number.parseFloat(menu.style.left);
      if (Number.isFinite(leftInline) && leftInline < 8) {
        menu.style.left = "8px";
      }
    }

    if (vw <= 0 || vh <= 0 || typeof menu.getBoundingClientRect !== "function") return;
    const rect = menu.getBoundingClientRect();
    if (!rect || (rect.width <= 0 && rect.height <= 0)) return;

    // Se `mobile.css` estiliza o menu como bottom-sheet largo, preserva a folha.
    const ehBottomSheet = ehViewportMobileEstrito() && rect.width >= vw - 24;
    if (ehBottomSheet) {
      if ((rect.top < 8 || rect.height > vh - 16) && menu.style) {
        menu.style.maxHeight = `${Math.max(140, vh - 16)}px`;
        menu.style.overflowY = "auto";
      }
      return;
    }

    if (!menu.style) return;
    let novoLeft = rect.left;
    let novoTop = rect.top;

    if (novoLeft + rect.width > vw - 8) novoLeft = vw - rect.width - 8;
    if (novoLeft < 8) novoLeft = 8;

    if (rect.height > vh - 16) {
      novoTop = 8;
      menu.style.maxHeight = `${Math.max(140, vh - 16)}px`;
      menu.style.overflowY = "auto";
    } else {
      if (novoTop + rect.height > vh - 12) novoTop = vh - rect.height - 12;
      if (novoTop < 8) novoTop = 8;
    }

    menu.style.left = `${Math.round(novoLeft)}px`;
    menu.style.top = `${Math.round(novoTop)}px`;
  }

  // =========================================================================
  // 1. TOCAR NO MINI-PLAYER ABRE A VITRINE + SWIPE HORIZONTAL TROCA FAIXA
  // =========================================================================
  if (playerDock) {
    const cursorAnterior = playerDock.style?.cursor ?? "";
    const aoTocar = (evento) => {
      if (playerDock.hidden) return;
      if (Date.now() - ultimoSwipeMs < JANELA_BLOQUEIO_FANTASMA_MS) return;
      if (evento.target?.closest?.("button, a, input, select, textarea, [role='button'], .tools-panel")) {
        return;
      }
      if (typeof abrirVitrine === "function") abrirVitrine();
    };
    playerDock.addEventListener("click", aoTocar);
    limpezas.push(() => playerDock.removeEventListener("click", aoTocar));

    let dockSwipeInicio = null;
    const aoDockTouchStart = (evento) => {
      if (evento.touches?.length !== 1) {
        dockSwipeInicio = null;
        return;
      }
      if (evento.target?.closest?.('input[type="range"], .tools-panel')) {
        dockSwipeInicio = null;
        return;
      }
      const t = evento.touches[0];
      dockSwipeInicio = { x: t.clientX, y: t.clientY, hora: Date.now() };
    };

    const aoDockTouchEnd = (evento) => {
      if (!dockSwipeInicio || !evento.changedTouches?.length) {
        dockSwipeInicio = null;
        return;
      }
      const t = evento.changedTouches[0];
      const dx = t.clientX - dockSwipeInicio.x;
      const dy = t.clientY - dockSwipeInicio.y;
      const dt = Date.now() - dockSwipeInicio.hora;
      dockSwipeInicio = null;
      if (dt > 800) return;
      if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        marcarSwipeRecente(playerDock);
        if (dx < 0) {
          if (typeof proximaFaixa === "function") proximaFaixa();
          else doc.getElementById?.("player-next")?.click?.();
        } else if (typeof faixaAnterior === "function") {
          faixaAnterior();
        } else {
          doc.getElementById?.("player-previous")?.click?.();
        }
        vibrarCurto(10);
      }
    };

    const aoDockTouchCancel = () => { dockSwipeInicio = null; };
    playerDock.addEventListener("touchstart", aoDockTouchStart, { passive: true });
    playerDock.addEventListener("touchend", aoDockTouchEnd, { passive: true });
    playerDock.addEventListener("touchcancel", aoDockTouchCancel, { passive: true });
    limpezas.push(() => {
      playerDock.removeEventListener("touchstart", aoDockTouchStart);
      playerDock.removeEventListener("touchend", aoDockTouchEnd);
      playerDock.removeEventListener("touchcancel", aoDockTouchCancel);
      if (playerDock.style) playerDock.style.cursor = cursorAnterior;
    });

    if (playerDock.style) playerDock.style.cursor = "pointer";
  }

  // =========================================================================
  // 2. LONG-PRESS (500 ms) E MENU DE CONTEXTO SEM FANTASMAS NEM CORTE DE TELA
  // =========================================================================
  function itemDe(elemento) {
    if (!elemento || typeof elemento.closest !== "function") return null;
    if (elemento.closest(".home-chip, .player-dock, .vitrine, #track-context-menu")) return null;
    const alvo = elemento.closest(SELETOR_DE_ITEM);
    if (!alvo || alvo.matches?.(".home-chip")) return null;
    if (alvo.closest?.(".player-dock, .vitrine, #track-context-menu")) return null;
    return { elemento: alvo, id: alvo.dataset?.itemId ?? null };
  }

  function tocouEmControleFilho(alvoEvento, elementoItem) {
    if (!alvoEvento || typeof alvoEvento.closest !== "function") return false;
    if (alvoEvento.closest("input, select, textarea")) return true;
    const controle = alvoEvento.closest("button, a, [role='button']");
    return Boolean(controle && controle !== elementoItem);
  }

  let rafMenuId = 0;
  function agendarAjusteMenu() {
    ajustarMenuDeContextoNoViewport();
    if (typeof globalThis.requestAnimationFrame === "function") {
      if (rafMenuId && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(rafMenuId);
      }
      rafMenuId = globalThis.requestAnimationFrame(() => {
        rafMenuId = 0;
        ajustarMenuDeContextoNoViewport();
      });
    }
  }

  function mostrarMenu(alvo, x, y) {
    const vw = larguraViewport();
    const vh = alturaViewport();
    const xSeg = vw > 0 ? prenderNumero(x, 8, Math.max(8, vw - 16)) : (Number(x) || 0);
    const ySeg = vh > 0 ? prenderNumero(y, 8, Math.max(8, vh - 16)) : (Number(y) || 0);

    if (typeof abrirMenu === "function") {
      abrirMenu(alvo, xSeg, ySeg);
      agendarAjusteMenu();
      return;
    }

    alvo.elemento.dispatchEvent?.(new CustomEvent("roquetify:menu-de-contexto", {
      bubbles: true,
      detail: { id: alvo.id, x: xSeg, y: ySeg },
    }));
    agendarAjusteMenu();
  }

  let temporizador = null;
  let origem = null;
  let alvoAtivoLongo = null;
  let disparou = false;

  const aoComecar = (evento) => {
    if (evento.pointerType === "mouse" && evento.button !== 0) return;
    const alvo = itemDe(evento.target);
    if (!alvo || tocouEmControleFilho(evento.target, alvo.elemento)) return;
    const x = evento.clientX;
    const y = evento.clientY;
    origem = { x, y };
    alvoAtivoLongo = alvo;
    disparou = false;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      disparou = true;
      marcarCliqueFantasmaLongo(alvo.elemento);
      mostrarMenu(alvo, x, y);
      vibrarCurto(10);
    }, ESPERA_DO_LONGO);
  };

  const aoMover = (evento) => {
    if (!origem) return;
    const dx = Math.abs(evento.clientX - origem.x);
    const dy = Math.abs(evento.clientY - origem.y);
    if (dx > TOLERANCIA_DE_MOVIMENTO || dy > TOLERANCIA_DE_MOVIMENTO) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  };

  const aoTerminar = (evento) => {
    clearTimeout(temporizador);
    temporizador = null;
    // Em WebView Android, pointerup dispara ANTES de touchend: nao zerar `disparou`
    // em pointerType === "touch" para que `aoTerminarToque` bloqueie o clique sintetico.
    if (disparou && evento.pointerType !== "touch") {
      marcarCliqueFantasmaLongo(alvoAtivoLongo?.elemento ?? null);
      evento.preventDefault?.();
      evento.stopPropagation?.();
      disparou = false;
      alvoAtivoLongo = null;
    }
    if (!disparou) {
      origem = null;
      alvoAtivoLongo = null;
    }
  };

  const aoCancelar = () => {
    clearTimeout(temporizador);
    temporizador = null;
    origem = null;
    alvoAtivoLongo = null;
    disparou = false;
  };

  const aoComecarToque = (evento) => {
    if (evento.touches?.length !== 1) {
      aoCancelar();
      return;
    }
    const alvo = itemDe(evento.target);
    if (!alvo || tocouEmControleFilho(evento.target, alvo.elemento)) return;
    const t = evento.touches[0];
    const x = t.clientX;
    const y = t.clientY;
    origem = { x, y };
    alvoAtivoLongo = alvo;
    disparou = false;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      disparou = true;
      marcarCliqueFantasmaLongo(alvo.elemento);
      mostrarMenu(alvo, x, y);
      vibrarCurto(10);
    }, ESPERA_DO_LONGO);
  };

  const aoMoverToque = (evento) => {
    if (!origem || !evento.touches?.length) return;
    const t = evento.touches[0];
    const dx = Math.abs(t.clientX - origem.x);
    const dy = Math.abs(t.clientY - origem.y);
    if (dx > TOLERANCIA_DE_MOVIMENTO || dy > TOLERANCIA_DE_MOVIMENTO) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  };

  const aoTerminarToque = (evento) => {
    clearTimeout(temporizador);
    temporizador = null;
    if (disparou) {
      marcarCliqueFantasmaLongo(alvoAtivoLongo?.elemento ?? null);
      evento.preventDefault?.();
      evento.stopPropagation?.();
    }
    origem = null;
    alvoAtivoLongo = null;
    disparou = false;
  };

  doc.addEventListener("pointerdown", aoComecar, { passive: true });
  doc.addEventListener("pointermove", aoMover, { passive: true });
  doc.addEventListener("pointerup", aoTerminar, { passive: false });
  doc.addEventListener("pointercancel", aoCancelar, { passive: true });

  doc.addEventListener("touchstart", aoComecarToque, { passive: false });
  doc.addEventListener("touchmove", aoMoverToque, { passive: true });
  doc.addEventListener("touchend", aoTerminarToque, { passive: false });
  doc.addEventListener("touchcancel", aoCancelar, { passive: true });

  limpezas.push(() => {
    doc.removeEventListener("pointerdown", aoComecar);
    doc.removeEventListener("pointermove", aoMover);
    doc.removeEventListener("pointerup", aoTerminar);
    doc.removeEventListener("pointercancel", aoCancelar);
    doc.removeEventListener("touchstart", aoComecarToque);
    doc.removeEventListener("touchmove", aoMoverToque);
    doc.removeEventListener("touchend", aoTerminarToque);
    doc.removeEventListener("touchcancel", aoCancelar);
  });

  // Garante clamping tambem quando `.track-more` nativo do `app.js` abre o menu.
  const aoAbrirMenuNativo = (evento) => {
    if (evento.type === "contextmenu" || evento.target?.closest?.(".track-more, .qol-mais")) {
      agendarAjusteMenu();
    }
  };
  doc.addEventListener("click", aoAbrirMenuNativo);
  doc.addEventListener("contextmenu", aoAbrirMenuNativo);
  limpezas.push(() => {
    doc.removeEventListener("click", aoAbrirMenuNativo);
    doc.removeEventListener("contextmenu", aoAbrirMenuNativo);
    if (rafMenuId && typeof globalThis.cancelAnimationFrame === "function") {
      globalThis.cancelAnimationFrame(rafMenuId);
      rafMenuId = 0;
    }
  });

  // =========================================================================
  // 3. GESTOS MOBILE: PULL-DOWN NA VITRINE, SWIPE -> FILA E BOTTOM-SHEET MENU
  // =========================================================================
  let vitrinePullInicio = null;
  let trackSwipeInicio = null;
  let menuSheetPullInicio = null;
  let timerSnapVitrine = 0;

  function limparEstiloArrastoVitrine(raizVtr, { animarRetorno = false } = {}) {
    if (!raizVtr?.style) return;
    clearTimeout(timerSnapVitrine);
    timerSnapVitrine = 0;
    if (animarRetorno && !prefereMovimentoReduzido() && raizVtr.style.transform) {
      raizVtr.style.transition = "transform 180ms cubic-bezier(0.2, 0, 0, 1), opacity 180ms ease-out";
      raizVtr.style.transform = "";
      raizVtr.style.opacity = "";
      timerSnapVitrine = setTimeout(() => {
        timerSnapVitrine = 0;
        if (raizVtr.style) raizVtr.style.transition = "";
      }, 200);
      return;
    }
    raizVtr.style.transition = "";
    raizVtr.style.transform = "";
    raizVtr.style.opacity = "";
  }

  function executarFechoDaVitrine(raizVtr) {
    if (typeof fecharVitrine === "function") {
      fecharVitrine();
    } else {
      doc.getElementById?.("vitrine-close")?.click?.();
    }
    if (raizVtr && !raizVtr.hidden) {
      doc.getElementById?.("vitrine-close")?.click?.();
    }
  }

  const aoGestoTouchStart = (evento) => {
    if (evento.touches?.length !== 1) {
      if (vitrinePullInicio?.raiz) limparEstiloArrastoVitrine(vitrinePullInicio.raiz);
      vitrinePullInicio = null;
      trackSwipeInicio = null;
      menuSheetPullInicio = null;
      return;
    }
    const t = evento.touches[0];
    // Um novo toque real do utilizador invalida qualquer bloqueio fantasma de gesto anterior,
    // garantindo resposta imediata no 1.o toque apos fechar a Vitrine ou o menu.
    ultimoSwipeMs = 0;
    elementoUltimoSwipe = null;
    if (!disparou) cliqueFantasmaLongo = null;

    const alvoEl = ehElemento(evento.target) ? evento.target : null;
    if (!alvoEl) return;

    // 3.1 Pull-down no bottom-sheet `#track-context-menu`
    const menuAberto = alvoEl.closest?.("#track-context-menu");
    if (menuAberto && !menuAberto.hidden && !(menuAberto.scrollTop > 2)) {
      menuSheetPullInicio = { x: t.clientX, y: t.clientY, hora: Date.now(), menu: menuAberto };
    } else {
      menuSheetPullInicio = null;
    }

    // 3.2 Pull-down na `#vitrine` somente a partir de `.vitrine-topo` ou `.vitrine-capa-area`,
    // ignorando estritamente letras, fila, estudio/EQ, ajustes, abas e sliders.
    const zonaVitrine = alvoEl.closest?.(".vitrine-topo, .vitrine-capa-area");
    if (zonaVitrine && !alvoEl.closest?.(SELETOR_IGNORAR_PULL_VITRINE)) {
      const raizVtr = zonaVitrine.closest?.("#vitrine, .vitrine");
      const corpoVtr = raizVtr?.querySelector?.(".vitrine-corpo");
      const noTopoDoCorpo = zonaVitrine.matches?.(".vitrine-topo") || !(corpoVtr && corpoVtr.scrollTop > 4);
      if (raizVtr && !raizVtr.hidden && noTopoDoCorpo) {
        clearTimeout(timerSnapVitrine);
        vitrinePullInicio = {
          x: t.clientX,
          y: t.clientY,
          hora: Date.now(),
          raiz: raizVtr,
          arrastou: false,
        };
      } else {
        vitrinePullInicio = null;
      }
    } else {
      vitrinePullInicio = null;
    }

    // 3.3 Swipe horizontal para a direita em `.track-row` -> adicionar a fila
    const linhaFaixa = alvoEl.closest?.(".track-row");
    if (
      linhaFaixa
      && !linhaFaixa.closest?.(".player-dock, .vitrine, #track-context-menu")
      && !alvoEl.closest?.("button, a, input, select, textarea")
    ) {
      const id = linhaFaixa.dataset?.itemId ?? null;
      if (id) {
        trackSwipeInicio = {
          x: t.clientX,
          y: t.clientY,
          hora: Date.now(),
          elemento: linhaFaixa,
          id,
        };
      } else {
        trackSwipeInicio = null;
      }
    } else {
      trackSwipeInicio = null;
    }
  };

  const aoGestoTouchMove = (evento) => {
    if (!vitrinePullInicio || !evento.touches?.length) return;
    const t = evento.touches[0];
    const dx = t.clientX - vitrinePullInicio.x;
    const dy = t.clientY - vitrinePullInicio.y;

    if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy)) {
      limparEstiloArrastoVitrine(vitrinePullInicio.raiz, { animarRetorno: true });
      vitrinePullInicio = null;
      return;
    }
    if (dy < -16) {
      limparEstiloArrastoVitrine(vitrinePullInicio.raiz);
      vitrinePullInicio = null;
      return;
    }
    if (dy > 14 && dy > Math.abs(dx) * 1.4) {
      vitrinePullInicio.arrastou = true;
      const { raiz } = vitrinePullInicio;
      if (raiz?.style && !prefereMovimentoReduzido()) {
        const deslocamento = Math.min(220, Math.round((dy - 14) * 0.72));
        const opacidade = Math.max(0.74, 1 - deslocamento / 680).toFixed(3);
        raiz.style.transition = "none";
        raiz.style.transform = `translate3d(0, ${deslocamento}px, 0)`;
        raiz.style.opacity = opacidade;
      }
    }
  };

  const aoGestoTouchEnd = (evento) => {
    const t = evento.changedTouches?.[0];
    if (!t) {
      if (vitrinePullInicio?.raiz) limparEstiloArrastoVitrine(vitrinePullInicio.raiz);
      vitrinePullInicio = null;
      trackSwipeInicio = null;
      menuSheetPullInicio = null;
      return;
    }

    if (menuSheetPullInicio) {
      const dx = t.clientX - menuSheetPullInicio.x;
      const dy = t.clientY - menuSheetPullInicio.y;
      const dt = Date.now() - menuSheetPullInicio.hora;
      const { menu } = menuSheetPullInicio;
      menuSheetPullInicio = null;
      if (dt < 850 && dy > 64 && dy > Math.abs(dx) * 1.6) {
        marcarSwipeRecente(menu);
        fecharMenuDeContextoSeAberto();
        vibrarCurto(10);
      }
    }

    if (vitrinePullInicio) {
      const dx = t.clientX - vitrinePullInicio.x;
      const dy = t.clientY - vitrinePullInicio.y;
      const dt = Date.now() - vitrinePullInicio.hora;
      const { raiz, arrastou } = vitrinePullInicio;
      vitrinePullInicio = null;

      const fechouPorDistancia = dt < 900 && dy > 68 && dy > Math.abs(dx) * 1.5;
      const fechouPorFlick = dt < 300 && dy > 44 && dy > Math.abs(dx) * 1.6;
      if (fechouPorDistancia || fechouPorFlick) {
        limparEstiloArrastoVitrine(raiz);
        marcarSwipeRecente(raiz);
        executarFechoDaVitrine(raiz);
        vibrarCurto(10);
      } else if (arrastou) {
        limparEstiloArrastoVitrine(raiz, { animarRetorno: true });
      } else {
        limparEstiloArrastoVitrine(raiz);
      }
    }

    if (trackSwipeInicio) {
      const dx = t.clientX - trackSwipeInicio.x;
      const dy = t.clientY - trackSwipeInicio.y;
      const dt = Date.now() - trackSwipeInicio.hora;
      const { elemento, id } = trackSwipeInicio;
      trackSwipeInicio = null;
      if (dt < 850 && dx > 68 && dx > Math.abs(dy) * 1.8) {
        marcarSwipeRecente(elemento);
        elemento.classList?.add?.("is-swipe-enfileirada");
        setTimeout(() => elemento.classList?.remove?.("is-swipe-enfileirada"), 320);
        if (typeof adicionarAFila === "function") {
          adicionarAFila({ elemento, id });
        } else {
          elemento.dispatchEvent?.(new CustomEvent("roquetify:adicionar-fila", {
            bubbles: true,
            detail: { id },
          }));
        }
        vibrarCurto(12);
      }
    }
  };

  const aoGestoTouchCancel = () => {
    if (vitrinePullInicio?.raiz) {
      limparEstiloArrastoVitrine(vitrinePullInicio.raiz, { animarRetorno: true });
    }
    vitrinePullInicio = null;
    trackSwipeInicio = null;
    menuSheetPullInicio = null;
  };

  // Captura de clique: elimina cliques fantasmas apos long-press / swipe e
  // fecha o bottom-sheet de contexto ao tocar fora sem acionar a faixa por tras.
  const aoCliqueEmCaptura = (evento) => {
    const agora = Date.now();
    const alvo = ehElemento(evento.target) ? evento.target : null;

    if (cliqueFantasmaLongo) {
      if (agora < cliqueFantasmaLongo.ate) {
        const dentroDoMenu = Boolean(alvo?.closest?.("#track-context-menu"));
        const noAlvoDoLongo = !cliqueFantasmaLongo.elemento
          || Boolean(alvo && cliqueFantasmaLongo.elemento.contains?.(alvo));
        if (!dentroDoMenu && noAlvoDoLongo) {
          cliqueFantasmaLongo = null;
          evento.preventDefault?.();
          evento.stopPropagation?.();
          evento.stopImmediatePropagation?.();
          return;
        }
      } else {
        cliqueFantasmaLongo = null;
      }
    }

    if (agora - ultimoSwipeMs < JANELA_BLOQUEIO_FANTASMA_MS) {
      const bateuNoSwipe = Boolean(elementoUltimoSwipe && alvo && elementoUltimoSwipe.contains?.(alvo));
      if (bateuNoSwipe) {
        ultimoSwipeMs = 0;
        elementoUltimoSwipe = null;
        evento.preventDefault?.();
        evento.stopPropagation?.();
        evento.stopImmediatePropagation?.();
        return;
      }
    }

    if (ehViewportMobileEstrito() && alvo) {
      const menu = doc.getElementById?.("track-context-menu");
      if (menu && !menu.hidden && !menu.contains?.(alvo) && !alvo.closest?.(".track-more, .qol-mais")) {
        fecharMenuDeContextoSeAberto();
        evento.preventDefault?.();
        evento.stopPropagation?.();
        evento.stopImmediatePropagation?.();
      }
    }
  };

  doc.addEventListener("touchstart", aoGestoTouchStart, { passive: true });
  doc.addEventListener("touchmove", aoGestoTouchMove, { passive: true });
  doc.addEventListener("touchend", aoGestoTouchEnd, { passive: true });
  doc.addEventListener("touchcancel", aoGestoTouchCancel, { passive: true });
  doc.addEventListener("click", aoCliqueEmCaptura, true);

  limpezas.push(() => {
    clearTimeout(timerSnapVitrine);
    doc.removeEventListener("touchstart", aoGestoTouchStart);
    doc.removeEventListener("touchmove", aoGestoTouchMove);
    doc.removeEventListener("touchend", aoGestoTouchEnd);
    doc.removeEventListener("touchcancel", aoGestoTouchCancel);
    doc.removeEventListener("click", aoCliqueEmCaptura, true);
  });

  // =========================================================================
  // 4. O BOTAO «...» (`.qol-mais`) — SEM BOTOES ANINHADOS NEM DUPLICADOS
  // =========================================================================
  const jaTem = new WeakSet();
  const botoesInjetados = new Set();

  function criarIconeTresPontos() {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("fill", "currentColor");
    for (const cx of ["3", "8", "13"]) {
      const c = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", cx);
      c.setAttribute("cy", "8");
      c.setAttribute("r", "1.4");
      svg.append(c);
    }
    return svg;
  }

  function ehHostProibidoParaBotaoMais(item) {
    if (!ehElemento(item)) return true;
    const tag = String(item.tagName ?? "").toUpperCase();
    if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      return true;
    }
    if (item.matches?.(".home-chip, .home-atalho, button, a")) return true;
    if (item.closest?.(".player-dock, .vitrine, #track-context-menu, .home-chip, .home-atalho, button, a")) {
      return true;
    }
    return false;
  }

  function temTrackMoreVisivel(item) {
    const more = item?.querySelector?.(".track-more");
    if (!more || more.hidden) return false;
    if (typeof globalThis.getComputedStyle === "function") {
      try {
        let cursor = more;
        while (cursor && ehElemento(cursor) && cursor !== item) {
          if (cursor.hidden) return false;
          const est = globalThis.getComputedStyle(cursor);
          if (
            est.display === "none"
            || est.visibility === "hidden"
            || est.pointerEvents === "none"
            || est.opacity === "0"
          ) {
            return false;
          }
          cursor = cursor.parentElement;
        }
      } catch {
        /* ambiente sem suporte completo a getComputedStyle */
      }
    }
    return true;
  }

  function encontrarBotaoMaisDireto(item) {
    if (!item?.children) return null;
    for (const filho of item.children) {
      if (filho?.classList?.contains?.("qol-mais")) return filho;
    }
    return null;
  }

  function injetarBotoes() {
    if (typeof doc.querySelectorAll !== "function") return;
    const itens = doc.querySelectorAll(SELETOR_DE_ITEM);
    for (const item of itens) {
      const botaoExistente = encontrarBotaoMaisDireto(item);
      if (ehHostProibidoParaBotaoMais(item)) {
        if (botaoExistente) {
          botaoExistente.remove?.();
          botoesInjetados.delete(botaoExistente);
        }
        jaTem.delete(item);
        continue;
      }

      if (temTrackMoreVisivel(item)) {
        if (botaoExistente) {
          botaoExistente.remove?.();
          botoesInjetados.delete(botaoExistente);
        }
        jaTem.delete(item);
        continue;
      }

      if (botaoExistente || jaTem.has(item)) {
        jaTem.add(item);
        continue;
      }
      jaTem.add(item);

      const botao = doc.createElement("button");
      botao.type = "button";
      botao.className = "qol-mais";
      botao.setAttribute("aria-label", "Mais opções");
      botao.setAttribute("aria-haspopup", "menu");
      botao.appendChild(criarIconeTresPontos());
      botao.addEventListener("click", (evento) => {
        evento.preventDefault();
        evento.stopPropagation();
        const alvo = itemDe(item);
        if (alvo) {
          const caixa = typeof botao.getBoundingClientRect === "function"
            ? botao.getBoundingClientRect()
            : { left: 0, bottom: 0 };
          mostrarMenu(alvo, caixa.left, caixa.bottom);
        }
      });
      item.appendChild(botao);
      botoesInjetados.add(botao);
    }
  }

  let agendado = null;
  function agendarInjecaoBotoes() {
    if (agendado) return;
    agendado = setTimeout(() => {
      agendado = null;
      injetarBotoes();
    }, 120);
  }

  if (doc.body && typeof globalThis.MutationObserver === "function") {
    const observador = new globalThis.MutationObserver((mutacoes) => {
      const relevante = !Array.isArray(mutacoes) || mutacoes.some((m) => {
        for (const no of m.addedNodes ?? []) {
          if (ehElemento(no) && !no.classList?.contains?.("qol-mais")) return true;
        }
        return false;
      });
      if (!relevante) return;
      agendarInjecaoBotoes();
    });
    observador.observe(doc.body, { childList: true, subtree: true });
    limpezas.push(() => observador.disconnect());
  }

  injetarBotoes();
  limpezas.push(() => {
    for (const botao of botoesInjetados) {
      try { botao.remove?.(); } catch { /* opcional */ }
    }
    botoesInjetados.clear();
  });

  // =========================================================================
  // 5. TECLADO VIRTUAL (`window.visualViewport` -> `data-teclado-aberto="1"`)
  // =========================================================================
  const vv = win?.visualViewport ?? null;
  let larguraReferenciaTeclado = larguraViewport();
  let alturaBaseViewport = Math.max(alturaViewport(), Number(vv?.height) || 0);
  let timerTeclado = 0;

  function definirTecladoAberto(aberto) {
    const corpo = doc.body;
    if (!corpo?.dataset) return;
    if (aberto) {
      corpo.dataset.tecladoAberto = "1";
    } else {
      delete corpo.dataset.tecladoAberto;
    }
  }

  function atualizarEstadoTeclado() {
    const larguraAtual = larguraViewport();
    const alturaAtual = Number(vv?.height) > 0 ? Number(vv.height) : alturaViewport();

    if (larguraAtual > 0 && Math.abs(larguraAtual - larguraReferenciaTeclado) > 60) {
      larguraReferenciaTeclado = larguraAtual;
      alturaBaseViewport = alturaAtual;
    }

    if (!ehViewportMobile()) {
      alturaBaseViewport = Math.max(alturaBaseViewport, alturaAtual);
      definirTecladoAberto(false);
      return;
    }

    const campoFocado = ehCampoDeTexto(doc.activeElement);
    if (!campoFocado) {
      if (alturaAtual > alturaBaseViewport) alturaBaseViewport = alturaAtual;
      definirTecladoAberto(false);
      return;
    }

    const referencia = Math.max(alturaBaseViewport, alturaViewport());
    const encolheu = referencia > 0
      && alturaAtual > 0
      && (referencia - alturaAtual >= 100 || alturaAtual < referencia * 0.82);

    if (!encolheu && alturaAtual > alturaBaseViewport) {
      alturaBaseViewport = alturaAtual;
    }
    definirTecladoAberto(encolheu);
  }

  const aoFocusInTeclado = () => {
    atualizarEstadoTeclado();
    clearTimeout(timerTeclado);
    timerTeclado = setTimeout(atualizarEstadoTeclado, 120);
  };

  const aoFocusOutTeclado = (evento) => {
    clearTimeout(timerTeclado);
    if (!ehCampoDeTexto(evento?.relatedTarget)) {
      definirTecladoAberto(false);
    }
    timerTeclado = setTimeout(atualizarEstadoTeclado, 60);
  };

  const aoResizeViewport = () => {
    atualizarEstadoTeclado();
    agendarInjecaoBotoes();
  };

  doc.addEventListener("focusin", aoFocusInTeclado);
  doc.addEventListener("focusout", aoFocusOutTeclado);
  if (win && typeof win.addEventListener === "function") {
    win.addEventListener("resize", aoResizeViewport);
    win.addEventListener("orientationchange", aoResizeViewport);
  }
  if (vv && typeof vv.addEventListener === "function") {
    vv.addEventListener("resize", atualizarEstadoTeclado);
  }

  limpezas.push(() => {
    clearTimeout(timerTeclado);
    doc.removeEventListener("focusin", aoFocusInTeclado);
    doc.removeEventListener("focusout", aoFocusOutTeclado);
    win?.removeEventListener?.("resize", aoResizeViewport);
    win?.removeEventListener?.("orientationchange", aoResizeViewport);
    vv?.removeEventListener?.("resize", atualizarEstadoTeclado);
    definirTecladoAberto(false);
  });

  // =========================================================================
  // 6. VOLTAR NATIVO DO ANDROID (`window.__roquetifyVoltarCelular`)
  // =========================================================================
  function fecharPainelLateralAberto() {
    const gavetas = [
      { painelId: "queue-panel", fecharId: "queue-close", toggleId: "queue-toggle", attr: "aria-pressed" },
      { painelId: "lyrics-panel", fecharId: "lyrics-close", toggleId: "lyrics-toggle", attr: "aria-pressed" },
      { painelId: "eq-panel", fecharId: "eq-close", toggleId: "eq-toggle", attr: "aria-pressed" },
      { painelId: "tools-panel", fecharId: null, toggleId: "tools-toggle", attr: "aria-expanded" },
      { painelId: "mais-ouvidos", fecharId: "mais-ouvidos-close", toggleId: "mais-ouvidos-open", attr: "aria-expanded" },
      { painelId: "menu-do-topo", fecharId: null, toggleId: "menu-3-pontos", attr: "aria-expanded" },
    ];
    for (const { painelId, fecharId, toggleId, attr } of gavetas) {
      const painel = doc.getElementById?.(painelId);
      if (painel && !painel.hidden) {
        const btnFechar = fecharId ? doc.getElementById?.(fecharId) : null;
        if (typeof btnFechar?.click === "function") {
          btnFechar.click();
        }
        if (!painel.hidden) {
          painel.hidden = true;
          doc.getElementById?.(toggleId)?.setAttribute?.(attr, "false");
        }
        return true;
      }
    }
    return false;
  }

  const voltarCelular = () => {
    // 1. Menu de contexto ou popover de pasta
    if (fecharMenuDeContextoSeAberto()) return true;

    const balaoPasta = doc.querySelector?.(".balao-da-pasta");
    if (balaoPasta) {
      const btnFecharBalao = balaoPasta.querySelector?.("button");
      if (typeof btnFecharBalao?.click === "function") btnFecharBalao.click();
      else balaoPasta.remove?.();
      return true;
    }

    // 2. Qualquer `<dialog open>` aberto (fecha o do topo)
    const dialogosAbertos = [...(doc.querySelectorAll?.("dialog[open]") ?? [])];
    if (dialogosAbertos.length > 0) {
      const topo = dialogosAbertos[dialogosAbertos.length - 1];
      try {
        if (typeof topo.close === "function") topo.close();
        else topo.removeAttribute?.("open");
      } catch {
        topo.removeAttribute?.("open");
      }
      return true;
    }

    // 3. Painel de ajuda (z-index acima da vitrine)
    const ajudaEl = doc.getElementById?.("ajuda-panel");
    if (ajudaEl && !ajudaEl.hidden) {
      const btnAjuda = doc.getElementById?.("ajuda-fechar");
      if (typeof btnAjuda?.click === "function") btnAjuda.click();
      if (!ajudaEl.hidden) ajudaEl.hidden = true;
      return true;
    }

    // 4. Vitrine aberta (fecha subpainel Ajustar primeiro, depois a Vitrine)
    const vitrineEl = doc.getElementById?.("vitrine");
    const vitrineAberta = (vitrineEl && !vitrineEl.hidden) || doc.body?.dataset?.vitrine === "aberta";
    if (vitrineAberta) {
      const ajustesEl = doc.getElementById?.("vtr-visual-ajustes");
      if (ajustesEl && !ajustesEl.hidden) {
        const btnPainel = doc.getElementById?.("vtr-visual-painel");
        if (typeof btnPainel?.click === "function") btnPainel.click();
        if (!ajustesEl.hidden) {
          ajustesEl.hidden = true;
          btnPainel?.setAttribute?.("aria-expanded", "false");
          btnPainel?.setAttribute?.("aria-pressed", "false");
        }
        return true;
      }
      executarFechoDaVitrine(vitrineEl);
      if (vitrineEl && !vitrineEl.hidden) vitrineEl.hidden = true;
      if (doc.body?.dataset) doc.body.dataset.vitrine = "fechada";
      return true;
    }

    // 5. Gavetas laterais / menus auxiliares / modo mini-player
    if (fecharPainelLateralAberto()) return true;

    if (doc.body?.classList?.contains?.("is-mini-player")) {
      const btnMini = doc.getElementById?.("mini-player-toggle");
      if (typeof btnMini?.click === "function") {
        btnMini.click();
        return true;
      }
    }

    // 6. Rota fora de `#/home` -> volta pelo historico da SPA ou direto para `#/home`
    const loc = win?.location ?? globalThis.location;
    if (loc && !ehRotaHome(loc.hash)) {
      const consumiuHistorico = typeof win?.__roquetifyConsumirVoltar === "function"
        && win.__roquetifyConsumirVoltar() === true;
      if (!consumiuHistorico) {
        loc.hash = "#/home";
      }
      return true;
    }

    // 7. Ja' esta' na raiz `#/home` sem overlays: `MainActivity` pode fazer `moveTaskToBack(true)`
    return false;
  };

  if (win) {
    const anteriorVoltar = win.__roquetifyVoltarCelular;
    win.__roquetifyVoltarCelular = voltarCelular;
    limpezas.push(() => {
      if (win.__roquetifyVoltarCelular === voltarCelular) {
        if (typeof anteriorVoltar === "function") {
          win.__roquetifyVoltarCelular = anteriorVoltar;
        } else {
          delete win.__roquetifyVoltarCelular;
        }
      }
    });
  }

  // =========================================================================
  // 7. DEVOLVER A FUNCAO DE LIMPEZA
  // =========================================================================
  return () => {
    clearTimeout(temporizador);
    clearTimeout(agendado);
    for (let i = limpezas.length - 1; i >= 0; i -= 1) {
      limpezas[i]();
    }
  };
}
