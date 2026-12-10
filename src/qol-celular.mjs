// ===========================================================================
// QoL DO CELULAR — long-press, menu de contexto e abrir a vitrine
// ===========================================================================
//
// ***PORQUE UM MODULO A PARTE.*** *O `app.js` tem 14 600 linhas, e
// acrescentar-lhe mais um bloco de 300 no meio e' como os 42 KB de CSS que
// acabei de apagar: *ninguem volta a saber o que ganha.*
//
// *Aqui e' um modulo proprio, com uma funcao `ligarQoLDoCelular(...)` que o
// `app.js` chama **uma vez** e nao precisa de saber mais nada.*
//
// ---------------------------------------------------------------------------
// O QUE ISTO FAZ (e o que o Spotify faz igual)
// ---------------------------------------------------------------------------
//   1. **Tocar no mini-player abre a vitrine** (o ecra completo).
//      *No Spotify: tocar na barra de baixo abre o «Now Playing».*
//
//   2. **Apertar e segurar (500 ms) numa faixa / album / artista** abre o
//      menu de contexto — *o equivalente ao botao direito do rato no PC.*
//      *No Spotify: long-press na capa ou no «...» abre o mesmo menu.*
//
//   3. **O botao «...»** ao lado de cada item — *a descoberta visivel.*
//      *Um gesto escondido que ninguem descobre nao e' QoL.*
//
//   4. **Menu de contexto igual ao do PC**, com as mesmas accoes.
//
// ---------------------------------------------------------------------------
// PORQUE 500 ms, E NAO 200
// ---------------------------------------------------------------------------
// *MEDIDO na especificacao do Android: `ViewConfiguration
// .getLongPressTimeout()` = **500 ms**.* *E' o mesmo valor que o Spotify usa
// (Android nativo).* *Menos que isso dispara em scroll; mais parece avariado.*
// ===========================================================================

const ESPERA_DO_LONGO = 500;      // `getLongPressTimeout()` do Android
const TOLERANCIA_DE_MOVIMENTO = 10; // px — abaixo disto e' toque, acima e' scroll

/**
 * *Liga as QoL do celular.*
 *
 * @param {object} opcoes
 * @param {HTMLElement|null} opcoes.playerDock  a barra de baixo
 * @param {() => void} opcoes.abrirVitrine       o que o botao da vitrine faz
 * @param {(item: object, x: number, y: number) => void} [opcoes.abrirMenu]
 *        *Se o `app.js` souber montar o menu de contexto, passa-o aqui.*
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
  const limpezas = [];
  let ultimoSwipeMs = 0;

  // =========================================================================
  // 1. TOCAR NO MINI-PLAYER ABRE A VITRINE + SWIPE HORIZONTAL TROCA FAIXA
  // =========================================================================
  // *So' quando o toque NAO foi num botao: *tocar no play nao pode abrir a
  // vitrine, senao o utilizador nunca consegue pausar.*
  if (playerDock) {
    const aoTocar = (evento) => {
      if (Date.now() - ultimoSwipeMs < 380) return;
      if (evento.target.closest("button, a, input, [role='button']")) return;
      if (typeof abrirVitrine === "function") abrirVitrine();
    };
    playerDock.addEventListener("click", aoTocar);
    limpezas.push(() => playerDock.removeEventListener("click", aoTocar));

    let dockSwipeInicio = null;
    const aoDockTouchStart = (evento) => {
      if (evento.touches.length !== 1) { dockSwipeInicio = null; return; }
      if (evento.target?.closest?.('input[type="range"]')) { dockSwipeInicio = null; return; }
      const t = evento.touches[0];
      dockSwipeInicio = { x: t.clientX, y: t.clientY, hora: Date.now() };
    };
    const aoDockTouchEnd = (evento) => {
      if (!dockSwipeInicio || !evento.changedTouches?.length) { dockSwipeInicio = null; return; }
      const t = evento.changedTouches[0];
      const dx = t.clientX - dockSwipeInicio.x;
      const dy = t.clientY - dockSwipeInicio.y;
      const dt = Date.now() - dockSwipeInicio.hora;
      dockSwipeInicio = null;
      if (dt > 800) return;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.8) {
        ultimoSwipeMs = Date.now();
        if (dx < 0) {
          if (typeof proximaFaixa === "function") proximaFaixa();
          else document.getElementById("player-next")?.click();
        } else {
          if (typeof faixaAnterior === "function") faixaAnterior();
          else document.getElementById("player-previous")?.click();
        }
        try { navigator.vibrate?.(10); } catch { /* opcional */ }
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
    });

    // *cursor de mao no que e' tocavel*
    playerDock.style.cursor = "pointer";
  }

  // =========================================================================
  // 2 e 3. LONG-PRESS E O BOTAO «...»
  // =========================================================================
  // ***`.home-atalho` E `.home-chip` ENTRAM AQUI.***
// *MEDIDO: os atalhos da Home nao eram apanhados — *o selector nao os
// tinha, e o `home-spotify.mjs` so' escrevia `data-atalho`.*
const SELETOR_DE_ITEM =
  ".track-row, .album-card, .result-card, .home-atalho, .home-chip, [data-item-id]";

  /** *Acha o item a que um elemento pertence, e o `id` dele.* */
  function itemDe(elemento) {
    const alvo = elemento?.closest(SELETOR_DE_ITEM);
    if (!alvo) return null;
    return { elemento: alvo, id: alvo.dataset?.itemId ?? null };
  }

  function mostrarMenu(alvo, x, y) {
    if (typeof abrirMenu === "function") {
      abrirMenu(alvo, x, y);
      return;
    }
    // *Fallback honesto: o `app.js` nao passou um construtor de menu.*
    // *Dispara um evento que ele pode ouvir — *e se ninguem ouvir, nao
    // acontece nada em vez de aparecer um menu vazio.*
    alvo.elemento.dispatchEvent(new CustomEvent("roquetify:menu-de-contexto", {
      bubbles: true,
      detail: { id: alvo.id, x, y },
    }));
  }

  // *Um so' conjunto de handlers no `document` — *e nao um por item.*
  // *Um `addEventListener` por faixa, com 100 faixas, e' 100 listeners a
  // viver enquanto a lista existir.*
  let temporizador = null;
  let origem = null;
  let disparou = false;

  const aoComecar = (evento) => {
    if (evento.pointerType === "mouse" && evento.button !== 0) return;
    const alvo = itemDe(evento.target);
    if (!alvo) return;
    origem = { x: evento.clientX, y: evento.clientY };
    disparou = false;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      disparou = true;
      mostrarMenu(alvo, evento.clientX, evento.clientY);
      // *Vibrar confirma o gesto sem precisar de olhar — *API do Android.*
      if (navigator.vibrate) navigator.vibrate(10);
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
    // Em WebView Android, pointerup dispara ANTES de touchend: não zerar `disparou`
    // em pointerType === "touch" para que `aoTerminarToque` bloqueie o clique sintético.
    if (disparou && evento.pointerType !== "touch") {
      evento.preventDefault();
      evento.stopPropagation();
      disparou = false;
    }
    if (!disparou) origem = null;
  };

  const aoCancelar = () => {
    clearTimeout(temporizador);
    temporizador = null;
    origem = null;
    disparou = false;
  };

  // *`passive: true` no `pointermove`: *nao precisamos de cancelar o scroll,
  // so' de saber se ele aconteceu.*
  // ***E OS EVENTOS DE TOQUE, EM PARALELO.***
  // *MEDIDO no emulador: o `adb shell input swipe x y x y 800` — *que e' como
  // o Android manda um toque longo — **nao gerou `pointerdown` no WebView**.*
  // *O `input swipe` manda eventos de **toque**, e o Chrome so' sintetiza
  // `pointer*` a partir deles quando o `touch-action` permite.*
  //
  // *Logo escuta-se **os dois** — *`pointer` e `touch` — e o de-duplicacao e'
  // feita pelo `temporizador`: *se um ja' esta' a contar, o outro nao comeca
  // outro.*
  let origemDeToque = null;

  const aoComecarToque = (evento) => {
    // *Um so' dedo: *multi-touch e' zoom, nao long-press.*
    if (evento.touches.length !== 1) { aoCancelar(); return; }
    const alvo = itemDe(evento.target);
    if (!alvo) return;
    const t = evento.touches[0];
    const x = t.clientX;
    const y = t.clientY;
    origem = { x, y };
    origemDeToque = alvo;
    disparou = false;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      disparou = true;
      mostrarMenu(alvo, x, y);
      if (navigator.vibrate) navigator.vibrate(10);
    }, ESPERA_DO_LONGO);
  };

  const aoMoverToque = (evento) => {
    if (!origem || !evento.touches.length) return;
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
      evento.preventDefault();
      evento.stopPropagation();
    }
    origem = null;
    origemDeToque = null;
    disparou = false;
  };

  document.addEventListener("pointerdown", aoComecar, { passive: true });
  document.addEventListener("pointermove", aoMover, { passive: true });
  document.addEventListener("pointerup", aoTerminar, { passive: false });
  document.addEventListener("pointercancel", aoCancelar, { passive: true });

  // *`passive: false` no `touchstart`: *so' assim o `preventDefault` do
  // `touchend` consegue parar o clique que vinha a seguir ao long-press.*
  document.addEventListener("touchstart", aoComecarToque, { passive: false });
  document.addEventListener("touchmove", aoMoverToque, { passive: true });
  document.addEventListener("touchend", aoTerminarToque, { passive: false });
  document.addEventListener("touchcancel", aoCancelar, { passive: true });

  limpezas.push(() => {
    document.removeEventListener("pointerdown", aoComecar);
    document.removeEventListener("pointermove", aoMover);
    document.removeEventListener("pointerup", aoTerminar);
    document.removeEventListener("pointercancel", aoCancelar);
    document.removeEventListener("touchstart", aoComecarToque);
    document.removeEventListener("touchmove", aoMoverToque);
    document.removeEventListener("touchend", aoTerminarToque);
    document.removeEventListener("touchcancel", aoCancelar);
  });

  // =========================================================================
  // 3B. GESTOS MOBILE NA VITRINE (PULL-DOWN) E NAS FAIXAS (SWIPE -> FILA)
  // =========================================================================
  let vitrinePullInicio = null;
  let trackSwipeInicio = null;

  const aoGestoTouchStart = (evento) => {
    if (evento.touches.length !== 1) {
      vitrinePullInicio = null;
      trackSwipeInicio = null;
      return;
    }
    const t = evento.touches[0];
    const alvoEl = evento.target instanceof Element ? evento.target : null;
    if (!alvoEl) return;

    const zonaVitrine = alvoEl.closest(".vitrine-topo, .vitrine-capa-area");
    if (zonaVitrine && !alvoEl.closest('input[type="range"], button, a')) {
      const raizVtr = zonaVitrine.closest("#vitrine, .vitrine");
      if (raizVtr && !raizVtr.hidden) {
        vitrinePullInicio = { x: t.clientX, y: t.clientY, hora: Date.now() };
      }
    } else {
      vitrinePullInicio = null;
    }

    const linhaFaixa = alvoEl.closest(".track-row");
    if (linhaFaixa && !linhaFaixa.closest(".player-dock, .vitrine") && !alvoEl.closest("button, a, input, select")) {
      const id = linhaFaixa.dataset?.itemId ?? null;
      if (id) {
        trackSwipeInicio = { x: t.clientX, y: t.clientY, hora: Date.now(), elemento: linhaFaixa, id };
      }
    } else {
      trackSwipeInicio = null;
    }
  };

  const aoGestoTouchEnd = (evento) => {
    const t = evento.changedTouches?.[0];
    if (!t) {
      vitrinePullInicio = null;
      trackSwipeInicio = null;
      return;
    }

    if (vitrinePullInicio) {
      const dx = t.clientX - vitrinePullInicio.x;
      const dy = t.clientY - vitrinePullInicio.y;
      const dt = Date.now() - vitrinePullInicio.hora;
      vitrinePullInicio = null;
      if (dt < 900 && dy > 78 && dy > Math.abs(dx) * 1.8) {
        ultimoSwipeMs = Date.now();
        if (typeof fecharVitrine === "function") fecharVitrine();
        else document.getElementById("vitrine-close")?.click();
        try { navigator.vibrate?.(10); } catch { /* opcional */ }
      }
    }

    if (trackSwipeInicio) {
      const dx = t.clientX - trackSwipeInicio.x;
      const dy = t.clientY - trackSwipeInicio.y;
      const dt = Date.now() - trackSwipeInicio.hora;
      const { elemento, id } = trackSwipeInicio;
      trackSwipeInicio = null;
      if (dt < 850 && dx > 68 && dx > Math.abs(dy) * 1.8) {
        ultimoSwipeMs = Date.now();
        elemento.classList.add("is-swipe-enfileirada");
        setTimeout(() => elemento.classList.remove("is-swipe-enfileirada"), 320);
        if (typeof adicionarAFila === "function") {
          adicionarAFila({ elemento, id });
        } else {
          elemento.dispatchEvent(new CustomEvent("roquetify:adicionar-fila", {
            bubbles: true,
            detail: { id },
          }));
        }
        try { navigator.vibrate?.(12); } catch { /* opcional */ }
      }
    }
  };

  const aoGestoTouchCancel = () => {
    vitrinePullInicio = null;
    trackSwipeInicio = null;
  };

  const aoCliqueAposSwipe = (evento) => {
    if (Date.now() - ultimoSwipeMs < 380 && evento.target?.closest?.(".track-row")) {
      evento.preventDefault();
      evento.stopPropagation();
    }
  };

  document.addEventListener("touchstart", aoGestoTouchStart, { passive: true });
  document.addEventListener("touchend", aoGestoTouchEnd, { passive: true });
  document.addEventListener("touchcancel", aoGestoTouchCancel, { passive: true });
  document.addEventListener("click", aoCliqueAposSwipe, true);

  limpezas.push(() => {
    document.removeEventListener("touchstart", aoGestoTouchStart);
    document.removeEventListener("touchend", aoGestoTouchEnd);
    document.removeEventListener("touchcancel", aoGestoTouchCancel);
    document.removeEventListener("click", aoCliqueAposSwipe, true);
  });

  // =========================================================================
  // 4. O BOTAO «...» — A DESCOBERTA VISIVEL
  // =========================================================================
  // *Um gesto escondido que ninguem descobre nao e' QoL.*
  // *O Spotify poe «...» em cada linha; aqui tambem.*
  //
  // *Injeta-se um `<button class="qol-mais">` em cada item que ainda nao o
  // tenha — *observando o DOM, porque as listas sao redesenhadas a cada
  // busca.*
  const jaTem = new WeakSet();

  function criarIconeTresPontos() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("fill", "currentColor");
    for (const cx of ["3", "8", "13"]) {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", cx);
      c.setAttribute("cy", "8");
      c.setAttribute("r", "1.4");
      svg.append(c);
    }
    return svg;
  }

  function injetarBotoes() {
    const itens = document.querySelectorAll(SELETOR_DE_ITEM);
    for (const item of itens) {
      if (jaTem.has(item)) continue;
      // *Nao injetar no proprio player.*
      if (item.closest(".player-dock, .vitrine")) continue;
      jaTem.add(item);

      const botao = document.createElement("button");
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
          const caixa = botao.getBoundingClientRect();
          mostrarMenu(alvo, caixa.left, caixa.bottom);
        }
      });
      item.appendChild(botao);
    }
  }

  // *O `MutationObserver` com `debounce`: *a lista e' redesenhada muitas vezes
  // durante uma busca, e injetar a cada mutacao seria centenas de varreduras.*
  let agendado = null;
  const observador = new MutationObserver(() => {
    if (agendado) return;
    agendado = setTimeout(() => {
      agendado = null;
      injetarBotoes();
    }, 120);
  });
  observador.observe(document.body, { childList: true, subtree: true });
  limpezas.push(() => observador.disconnect());

  injetarBotoes();

  // =========================================================================
  // 5. DEVOLVER A FUNCAO DE LIMPEZA
  // =========================================================================
  return () => {
    clearTimeout(temporizador);
    clearTimeout(agendado);
    for (const limpar of limpezas) limpar();
  };
}
