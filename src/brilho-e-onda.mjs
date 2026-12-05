/**
 * O BRILHO e a ONDA — os dois ultimos shaders do repo `swiftify`.
 *
 * ===========================================================================
 * ***ESTADO: CONECTADO EM PRODUCAO — *medido em 05/12/2026.***
 * ===========================================================================
 * *Consumido em `src/app.js` (`#player-gleam` no dock durante carregamento,
 * `posicaoDoBrilho` e `brilhoEm`, respeitando `prefers-reduced-motion`) e
 * incluido no pre-cache `SHELL` de `sw.js`.*
 *
 * *Decisao de 05/12/2026:* **ligado em producao** *na frente Wave 3 de motion
 * e glassmorphism, com verificacao automatizada e Playwright em 4 viewports.*
 *
 * *E ele depende do [[sombra-suave]]* (o `suave`), *que passa a correr junto.*
 *
 * ===========================================================================
 * `gleam.frag` — o brilho que atravessa uma linha
 * ===========================================================================
 *     // um brilho suave a correr ao longo de uma linha, como por baixo de um
 *     // titulo enquanto a musica carrega: **uma faixa brilhante que entra por
 *     // um lado e sai pelo outro**, desvanecendo-se nas pontas — para nunca
 *     // parar numa borda nem saltar de volta ao inicio a vista.
 *
 *     float x = qt_TexCoord0.x;
 *     float offset = (x - position) / halfWidth;
 *     float band = clamp(1.0 - offset * offset, 0.0, 1.0);
 *     band *= band;
 *     float ends = smoothstep(0.0, edge, x) * smoothstep(0.0, edge, 1.0 - x);
 *     fragColor = color * (band * ends * qt_Opacity);
 *
 * ***E as tres linhas fazem tres coisas que se notam:***
 *
 *     ***1.*** `1 - offset²` .... *uma parabola, a unica curva simetrica que
 *                                chega a zero dos dois lados com derivada finita*
 *     ***2.*** `band *= band` ... *a parabola ja e suave nas pontas; o quadrado
 *                                fa-la mais ESTREITA e mais BRILHANTE ao centro*
 *     ***3.*** o `ends` ......... *`smoothstep` nas DUAS pontas - *e o que
 *                                garante que o brilho **nunca toca na borda***
 *
 * > ***"Para nunca parar numa borda nem saltar de volta ao inicio."***
 * > ***E um brilho que ATRAVESSA — e nao um que PISCA nas pontas.***
 *
 * ---------------------------------------------------------------------------
 * `ripple.frag` — a onda do toque
 * ---------------------------------------------------------------------------
 *     float roundedBox(vec2 point, vec2 halfSize, float corner) {
 *         vec2 q = abs(point) - halfSize + corner;
 *         return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - corner;
 *     }
 *     float inside = clamp(0.5 - roundedBox(...), 0.0, 1.0);
 *     float disc = 1.0 - smoothstep(0.6 * radius, radius, distanceFromCenter);
 *
 * ***E o `roundedBox` deles e EXACTAMENTE o `distanciaAoRetangulo` do
 * `sombra-suave.mjs`*** - *a mesma formula, com os termos por outra ordem.*
 *
 * > ***Terceira vez hoje que um shader deles reusa a matematica de outro que eu
 * > ja portei:** o halo e as barras (o `squiggle`), a onda e a sombra (o SDF),
 * > e o campo fluido (o `fbm`).*
 *
 * ***E o comentario deles diz por que isto e UMA PASSAGEM:*** *"cortada na
 * forma arredondada do botao numa so passagem, para os botoes nunca precisarem
 * de uma camada fora da tela nem de uma mascara de opacidade."*
 */

import { suave } from "./sombra-suave.mjs";

/** *A metade da largura da faixa, como fraccao do comprimento.* */
export const MEIA_LARGURA_PADRAO = 0.14;
/** *Onde a linha se desvanece nas pontas, como fraccao.* */
export const BORDA_PADRAO = 0.12;

/**
 * **A opacidade do brilho num ponto da linha** — *`0..1`.*
 *
 * ***E ela segue o `main()` deles, linha por linha.***
 *
 * @param {number} x         *a posicao na linha, `0..1`*
 * @param {number} posicao   *o meio da faixa, **e ele vai de menos de `0` a mais de `1`***
 * @param {number} [meiaLargura=0.14]
 * @param {number} [borda=0.12]  *quanto se desvanece em cada ponta*
 * @returns {number} *`0` fora da faixa, `1` no pico*
 */
export function brilhoEm(x, posicao, meiaLargura = MEIA_LARGURA_PADRAO, borda = BORDA_PADRAO) {
  const largura = Math.max(meiaLargura, 1e-6);
  const offset = (x - posicao) / largura;

  // **A parabola `1 - offset²`, presa entre `0` e `1`.**
  let faixa = 1 - offset * offset;
  faixa = faixa < 0 ? 0 : faixa > 1 ? 1 : faixa;
  // **E o quadrado** - *o que a estreita e a torna mais brilhante ao centro.*
  faixa *= faixa;

  // **O `ends`: `smoothstep` nas DUAS pontas** - *e o que faz o brilho nunca
  // *aparecer a tocar na borda.*
  const pontas = suave(0, Math.max(borda, 1e-6), x)
    * suave(0, Math.max(borda, 1e-6), 1 - x);

  return faixa * pontas;
}

/**
 * **Onde está o brilho, num dado instante** — *a posição que o shader recebe.*
 *
 * *O comentário deles: **"vai de menos de `0` a mais de `1`".***
 *
 * > ***E é isso que faz o brilho entrar e sair, em vez de aparecer e sumir.***
 * > *Se ele fosse de `0` a `1`, o pico nasceria colado à borda esquerda e
 * > morreria colado à direita.*
 *
 * @param {number} t          *o tempo, em segundos*
 * @param {number} [ciclo=2.6] *a duração de uma travessia*
 * @returns {number} *de `-meiaLargura` a `1 + meiaLargura`*
 */
export function posicaoDoBrilho(t, ciclo = 2.6) {
  const volta = ((t % ciclo) + ciclo) % ciclo / ciclo;
  // **A faixa anda uma largura e meia para cada lado** - *para entrar de fora
  // *e sair de fora, e nao encostar.*
  return -0.35 + volta * 1.7;
}

/**
 * **A onda do toque** — *a opacidade num ponto, dentro da forma do botao.*
 *
 * ***E ela faz as duas coisas de uma vez, como o shader deles:***
 *
 *     1. **corta na forma arredondada** do botao (o SDF)
 *     2. **e desenha o disco** que cresce do centro do toque
 *
 * > ***"Numa so passagem, para os botoes nunca precisarem de uma camada fora da
 * > tela nem de uma mascara de opacidade."***
 *
 * @param {object} o
 * @param {number} o.px  *a posicao do ponto, em `px`, dentro do botao*
 * @param {number} o.py
 * @param {number} o.largura   *o tamanho do botao*
 * @param {number} o.altura
 * @param {number} o.cx  *o centro da onda, em `px`*
 * @param {number} o.cy
 * @param {number} o.raio       *ate onde a onda chegou*
 * @param {number} [o.canto=0]  *o raio do canto do botao*
 * @param {(px:number, py:number, mw:number, mh:number, r:number) => number} o.distancia
 *   *o SDF do retangulo — **injectado**, para este modulo nao depender do outro*
 * @returns {number} *`0..1`*
 */
export function ondaEm({
  px, py, largura, altura, cx, cy, raio, canto = 0, distancia,
}) {
  if (typeof distancia !== "function") return 0;
  const meiaL = largura / 2;
  const meiaA = altura / 2;
  // **O canto nao pode passar de metade do menor lado** - *o mesmo limite do
  // *`min(cornerRadius, 0.5 * min(itemSize))` deles.*
  const r = Math.max(0, Math.min(canto, Math.min(meiaL, meiaA)));

  // **O `inside`:** *`0.5 - sdf`, preso entre `0` e `1`.*
  // *O `0.5` faz a borda do SDF virar uma transicao de meio pixel.*
  const d = distancia(px - meiaL, py - meiaA, meiaL, meiaA, r);
  let dentro = 0.5 - d;
  dentro = dentro < 0 ? 0 : dentro > 1 ? 1 : dentro;

  // **E o disco:** *"solido ate 60% do raio, e depois uma borda suave".*
  const doCentro = Math.hypot(px - cx, py - cy);
  const disco = 1 - suave(0.6 * Math.max(raio, 1e-6), Math.max(raio, 1e-6), doCentro);

  return dentro * disco;
}

/**
 * **A onda cresce do centro do toque ate ao canto mais distante** — *o raio
 * que a cobre inteira.*
 *
 * ***E e o `Math.hypot` do canto, e nao a largura:*** *se o utilizador tocar
 * numa ponta, o raio tem de chegar a outra.*
 */
export function raioParaCobrir(px, py, largura, altura) {
  // **O canto mais distante do ponto** - *e nao o centro, porque a onda nasce
  // *onde o dedo tocou.*
  const dx = Math.max(px, largura - px);
  const dy = Math.max(py, altura - py);
  return Math.hypot(dx, dy);
}
