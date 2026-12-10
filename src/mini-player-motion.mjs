// JavaScript ES2022/browser — Onda 17: Mini-Player 3.0 (View-Transition spring morph,
// disco vinil giratorio e indicador de 5 barras EQ via Web Animations API).

const SVG_NS = 'http://www.w3.org/2000/svg';
export const CHAVE_MINI_LAYOUT = 'roquetify:mini-layout:v1';
export const LAYOUTS_MINI = Object.freeze(['card', 'pilula', 'vertical']);

/** Curva spring aproximada para visualDuration: 0.45s, bounce: 0.2 (motion.dev). */
export const CURVA_MOLA_VIEW_TRANSITION =
  'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)';

const DURACOES_EQ_MS = [920, 1080, 860, 1140, 980];
const ATRASOS_EQ_MS = [180, 460, 580, 0, 360];

export function normalizarLayoutMini(valor) {
  const limpo = String(valor ?? '').trim().toLowerCase();
  return LAYOUTS_MINI.includes(limpo) ? limpo : 'card';
}

export function proximoLayoutMini(atual) {
  const norm = normalizarLayoutMini(atual);
  const idx = LAYOUTS_MINI.indexOf(norm);
  return LAYOUTS_MINI[(idx + 1) % LAYOUTS_MINI.length];
}

export function rotuloLayoutMini(layout) {
  const norm = normalizarLayoutMini(layout);
  if (norm === 'pilula') return 'Pílula compacta';
  if (norm === 'vertical') return 'Card expandido';
  return 'Card padrão';
}

function prefereMovimentoReduzido(win = globalThis.window) {
  try {
    return win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  } catch {
    return false;
  }
}

export function transicionarComMola(mutacao, { doc = globalThis.document, win = globalThis.window } = {}) {
  if (typeof mutacao !== 'function') return Promise.resolve();
  if (!doc || typeof doc.startViewTransition !== 'function' || prefereMovimentoReduzido(win)) {
    mutacao();
    return Promise.resolve();
  }
  try {
    const transicao = doc.startViewTransition(() => {
      mutacao();
    });
    if (transicao && typeof transicao.finished?.then === 'function') {
      return transicao.finished.catch(() => {});
    }
    return Promise.resolve();
  } catch {
    mutacao();
    return Promise.resolve();
  }
}

function criarElemento(doc, tag) {
  try {
    const el = doc?.createElement?.(tag);
    return el && el.dataset && typeof el.setAttribute === 'function' ? el : null;
  } catch {
    return null;
  }
}

function criarSvgIcone(doc, caminhos, { viewBox = '0 0 24 24', width = 18, height = 18, stroke = false } = {}) {
  try {
    if (typeof doc?.createElementNS !== 'function') return null;
    const svg = doc.createElementNS(SVG_NS, 'svg');
    if (!svg || typeof svg.setAttribute !== 'function') return null;
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    if (stroke) {
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
    } else {
      svg.setAttribute('fill', 'currentColor');
    }
    for (const d of caminhos) {
      const p = doc.createElementNS(SVG_NS, 'path');
      if (p) {
        p.setAttribute('d', d);
        svg.appendChild?.(p);
      }
    }
    return svg;
  } catch {
    return null;
  }
}

function lerLayoutSalvo(storage = globalThis.localStorage) {
  try {
    return normalizarLayoutMini(storage?.getItem?.(CHAVE_MINI_LAYOUT));
  } catch {
    return 'card';
  }
}

function salvarLayoutMini(layout, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(CHAVE_MINI_LAYOUT, normalizarLayoutMini(layout));
  } catch {
    // armazenamento indisponivel
  }
}

export function setupMiniPlayerMotion({
  doc = globalThis.document,
  win = globalThis.window,
  storage = globalThis.localStorage,
  notify,
} = {}) {
  if (!doc) return null;
  const byId = (id) => doc.getElementById?.(id) ?? null;
  const playerDock = byId('player-dock') ?? doc.querySelector?.('.player-dock') ?? null;
  if (!playerDock) return null;

  const nowPlaying = playerDock.querySelector?.('.now-playing') ?? null;
  const playerArt = byId('player-art');
  const playerCopy = playerDock.querySelector?.('.player-copy') ?? null;
  const playerTitle = byId('player-title');
  const extraTools = byId('mini-extra-tools') ?? playerDock.querySelector?.('.player-tools') ?? null;
  const audioEl = byId('audio-player');

  // 1. Disco vinil espiando atras da capa (inspiracao Uiverse.io)
  let vinylEl = playerDock.querySelector?.('.mini-vinyl-disc') ?? null;
  if (!vinylEl && nowPlaying && playerArt) {
    vinylEl = criarElemento(doc, 'div');
    if (vinylEl) {
      vinylEl.className = 'mini-vinyl-disc';
      vinylEl.setAttribute('aria-hidden', 'true');
      const labelEl = criarElemento(doc, 'span');
      if (labelEl) {
        labelEl.className = 'mini-vinyl-label';
        const spindleEl = criarElemento(doc, 'span');
        if (spindleEl) {
          spindleEl.className = 'mini-vinyl-spindle';
          labelEl.appendChild?.(spindleEl);
        }
        vinylEl.appendChild?.(labelEl);
      }
      if (typeof playerArt.before === 'function') playerArt.before(vinylEl);
      else nowPlaying.prepend?.(vinylEl);
    }
  }

  // 2. Equalizador animado de 5 barras ao vivo (inspiracao Uiverse.io LightAndy1/csozi)
  let eqBarsWrap = playerDock.querySelector?.('.mini-eq-bars') ?? null;
  const eqBars = [];
  if (!eqBarsWrap && playerCopy) {
    eqBarsWrap = criarElemento(doc, 'span');
    if (eqBarsWrap) {
      eqBarsWrap.className = 'mini-eq-bars';
      eqBarsWrap.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 5; i += 1) {
        const bar = criarElemento(doc, 'i');
        if (bar) {
          bar.className = `mini-eq-bar mini-eq-bar--${i + 1}`;
          eqBarsWrap.appendChild?.(bar);
          eqBars.push(bar);
        }
      }
      if (playerTitle && typeof playerTitle.after === 'function') playerTitle.after(eqBarsWrap);
      else playerCopy.appendChild?.(eqBarsWrap);
    }
  } else if (eqBarsWrap?.children) {
    for (const c of eqBarsWrap.children) eqBars.push(c);
  }

  // 3. Botao chevron superior para recolher o card vertical (inspiracao motion.dev)
  let collapseBtn = byId('mini-vertical-collapse');
  if (!collapseBtn) {
    collapseBtn = criarElemento(doc, 'button');
    if (collapseBtn) {
      collapseBtn.id = 'mini-vertical-collapse';
      collapseBtn.className = 'mini-vertical-close';
      collapseBtn.type = 'button';
      collapseBtn.setAttribute('aria-label', 'Recolher card do miniplayer');
      collapseBtn.title = 'Recolher card (Esc)';
      const svg = criarSvgIcone(doc, ['M6 9l6 6 6-6'], { width: 22, height: 22, stroke: true });
      if (svg) collapseBtn.appendChild?.(svg);
      if (typeof playerDock.prepend === 'function') playerDock.prepend(collapseBtn);
      else playerDock.appendChild?.(collapseBtn);
    }
  }

  // 4. Botao rapido de expandir na pilula compacta
  let pillExpandBtn = byId('mini-pill-expand');
  if (!pillExpandBtn && nowPlaying) {
    pillExpandBtn = criarElemento(doc, 'button');
    if (pillExpandBtn) {
      pillExpandBtn.id = 'mini-pill-expand';
      pillExpandBtn.className = 'icon-button mini-pill-expand';
      pillExpandBtn.type = 'button';
      pillExpandBtn.setAttribute('aria-label', 'Expandir card do miniplayer');
      pillExpandBtn.title = 'Expandir miniplayer';
      const svg = criarSvgIcone(doc, ['M18 15l-6-6-6 6'], { width: 18, height: 18, stroke: true });
      if (svg) pillExpandBtn.appendChild?.(svg);
      nowPlaying.appendChild?.(pillExpandBtn);
    }
  }

  // 5. Botao de alternar formato (Card <-> Pilula <-> Card Expandido) nas ferramentas do mini
  let cycleBtn = byId('mini-layout-cycle');
  if (!cycleBtn && extraTools) {
    cycleBtn = criarElemento(doc, 'button');
    if (cycleBtn) {
      cycleBtn.id = 'mini-layout-cycle';
      cycleBtn.className = 'icon-button mini-tool-btn';
      cycleBtn.type = 'button';
      cycleBtn.setAttribute('aria-label', 'Alternar formato do miniplayer');
      cycleBtn.title = 'Formato do miniplayer: Card padrão · Pílula · Expandido';
      const svg = criarSvgIcone(doc, [
        'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v4A1.5 1.5 0 0 1 18.5 11h-13A1.5 1.5 0 0 1 4 9.5v-4Z',
        'M4 15.5A1.5 1.5 0 0 1 5.5 14h6a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 4 18.5v-3Z',
        'M15.5 14.5l4 4m0-4l-4 4',
      ], { width: 15, height: 15, stroke: true });
      if (svg) cycleBtn.appendChild?.(svg);
      extraTools.appendChild?.(cycleBtn);
    }
  }

  // 6. Animacoes compositor-only via Web Animations API (zero `animation: ... infinite` no CSS)
  let eqAnimations = [];
  let vinylAnimation = null;

  function garantirAnimacoesWaapi() {
    if (eqAnimations.length === 0 && eqBars.length > 0) {
      eqAnimations = eqBars.map((bar, idx) => {
        if (typeof bar?.animate !== 'function') return null;
        try {
          const anim = bar.animate(
            [
              { transform: 'scaleY(0.16)' },
              { transform: 'scaleY(0.68)' },
              { transform: 'scaleY(0.96)' },
              { transform: 'scaleY(0.28)' },
              { transform: 'scaleY(0.16)' },
            ],
            {
              duration: DURACOES_EQ_MS[idx % DURACOES_EQ_MS.length],
              delay: ATRASOS_EQ_MS[idx % ATRASOS_EQ_MS.length],
              iterations: Infinity,
              easing: 'ease-in-out',
            }
          );
          anim?.pause?.();
          return anim;
        } catch {
          return null;
        }
      }).filter(Boolean);
    }
    if (!vinylAnimation && vinylEl && typeof vinylEl.animate === 'function') {
      try {
        vinylAnimation = vinylEl.animate(
          [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
          { duration: 7200, iterations: Infinity, easing: 'linear' }
        );
        vinylAnimation?.pause?.();
      } catch {
        vinylAnimation = null;
      }
    }
  }

  function estaTocandoAgora() {
    if (audioEl && typeof audioEl.paused === 'boolean') {
      return !audioEl.paused && !audioEl.ended;
    }
    return playerDock.dataset?.tocando === 'true';
  }

  function sincronizarAnimacoesReproducao() {
    const ativo = estaTocandoAgora() && !prefereMovimentoReduzido(win);
    if (playerDock.dataset) playerDock.dataset.miniAnimando = ativo ? 'true' : 'false';
    if (ativo) {
      garantirAnimacoesWaapi();
      for (const a of eqAnimations) {
        try { a.play?.(); } catch { /* segue */ }
      }
      try { vinylAnimation?.play?.(); } catch { /* segue */ }
    } else {
      for (const a of eqAnimations) {
        try { a.pause?.(); } catch { /* segue */ }
      }
      try { vinylAnimation?.pause?.(); } catch { /* segue */ }
    }
  }

  for (const ev of ['play', 'playing', 'pause', 'ended', 'emptied']) {
    audioEl?.addEventListener?.(ev, sincronizarAnimacoesReproducao);
  }

  // 7. Estado de layout e morph spring com View Transitions API
  let layoutAtual = lerLayoutSalvo(storage);

  function atualizarAtributosLayout() {
    if (doc.body?.dataset) {
      doc.body.dataset.miniLayout = layoutAtual;
    }
    if (cycleBtn) {
      const proximo = proximoLayoutMini(layoutAtual);
      if (cycleBtn.dataset) cycleBtn.dataset.layout = layoutAtual;
      cycleBtn.setAttribute(
        'aria-label',
        `Formato do miniplayer: ${rotuloLayoutMini(layoutAtual)}. Clique para mudar para ${rotuloLayoutMini(proximo)}`
      );
      cycleBtn.title = `Formato: ${rotuloLayoutMini(layoutAtual)} → ${rotuloLayoutMini(proximo)}`;
    }
  }

  function sincronizarDimensaoElectron(layout) {
    const emMini = doc.body?.classList?.contains?.('is-mini-player') === true;
    if (!emMini) return;
    const ponte = win?.roquetifyDesktop ?? globalThis.roquetifyDesktop;
    if (typeof ponte?.janelaAcao === 'function') {
      Promise.resolve(ponte.janelaAcao('mini-dimensao', layout)).catch(() => {});
    }
  }

  function aplicarLayoutMini(novoLayout, { animar = true, redimensionarJanela = true, anunciar = false } = {}) {
    const proximo = normalizarLayoutMini(novoLayout);
    layoutAtual = proximo;
    salvarLayoutMini(proximo, storage);
    const mutar = () => {
      atualizarAtributosLayout();
    };
    const promessa = animar ? transicionarComMola(mutar, { doc, win }) : (mutar(), Promise.resolve());
    if (redimensionarJanela) sincronizarDimensaoElectron(proximo);
    if (anunciar && typeof notify === 'function') {
      notify(`Miniplayer: ${rotuloLayoutMini(proximo)}`);
    }
    return promessa;
  }

  atualizarAtributosLayout();
  sincronizarAnimacoesReproducao();

  cycleBtn?.addEventListener?.('click', () => {
    void aplicarLayoutMini(proximoLayoutMini(layoutAtual), { animar: true, redimensionarJanela: true, anunciar: true });
  });

  collapseBtn?.addEventListener?.('click', () => {
    void aplicarLayoutMini('pilula', { animar: true, redimensionarJanela: true });
  });

  pillExpandBtn?.addEventListener?.('click', (ev) => {
    ev?.stopPropagation?.();
    void aplicarLayoutMini('vertical', { animar: true, redimensionarJanela: true });
  });

  nowPlaying?.addEventListener?.('click', (ev) => {
    const emMini = doc.body?.classList?.contains?.('is-mini-player') === true;
    if (!emMini || layoutAtual !== 'pilula') return;
    const alvo = ev?.target;
    if (alvo?.closest?.('button, input, a, label')) return;
    void aplicarLayoutMini('vertical', { animar: true, redimensionarJanela: true });
  });

  doc.addEventListener?.('keydown', (ev) => {
    if (ev?.key !== 'Escape') return;
    const emMini = doc.body?.classList?.contains?.('is-mini-player') === true;
    if (!emMini || layoutAtual !== 'vertical') return;
    ev.preventDefault?.();
    ev.stopImmediatePropagation?.();
    void aplicarLayoutMini('pilula', { animar: true, redimensionarJanela: true });
  }, true);

  globalThis.__roquetifyTransicionarComMola = (fn) => transicionarComMola(fn, { doc, win });
  globalThis.__roquetifyAplicarLayoutMini = aplicarLayoutMini;

  return {
    obterLayout: () => layoutAtual,
    aplicarLayoutMini,
    sincronizarAnimacoesReproducao,
    sincronizarDimensaoElectron: () => sincronizarDimensaoElectron(layoutAtual),
  };
}
