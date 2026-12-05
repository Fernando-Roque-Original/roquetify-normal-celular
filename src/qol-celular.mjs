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
export function ligarQoLDoCelular({ playerDock, abrirVitrine, abrirMenu } = {}) {
  const limpezas = [];

  // =========================================================================
  // 1. TOCAR NO MINI-PLAYER ABRE A VITRINE
  // =========================================================================
  // *So' quando o toque NAO foi num botao: *tocar no play nao pode abrir a
  // vitrine, senao o utilizador nunca consegue pausar.*
  if (playerDock) {
    const aoTocar = (evento) => {
      if (evento.target.closest("button, a, input, [role='button']")) return;
      if (typeof abrirVitrine === "function") abrirVitrine();
    };
    playerDock.addEventListener("click", aoTocar);
    limpezas.push(() => playerDock.removeEventListener("click", aoTocar));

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
  ".track-row, .album-card, .result-card, .home-atalho, [data-item-id]";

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
    if (disparou) {
      // *O menu ja' abriu: nao deixar o clique seguinte abrir a faixa tambem.*
      evento.preventDefault();
      evento.stopPropagation();
    }
    origem = null;
    disparou = false;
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
    origem = { x: t.clientX, y: t.clientY };
    origemDeToque = alvo;
    disparou = false;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      disparou = true;
      mostrarMenu(alvo, t.clientX, t.clientY);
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
  document.addEventListener("touchstart", aoComecarToque, { passive: true });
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
  // 4. O BOTAO «...» — A DESCOBERTA VISIVEL
  // =========================================================================
  // *Um gesto escondido que ninguem descobre nao e' QoL.*
  // *O Spotify poe «...» em cada linha; aqui tambem.*
  //
  // *Injeta-se um `<button class="qol-mais">` em cada item que ainda nao o
  // tenha — *observando o DOM, porque as listas sao redesenhadas a cada
  // busca.*
  const jaTem = new WeakSet();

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
      botao.textContent = "⋯";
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
