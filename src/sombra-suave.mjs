/**
 * A SOMBRA SUAVE — o SDF do retangulo arredondado, e a queda ao quadrado.
 *
 * ===========================================================================
 * ***ESTADO: CONECTADO EM PRODUCAO — *medido em 05/12/2026.***
 * ===========================================================================
 * *Consumido transitivamente por `src/app.js` via `src/brilho-e-onda.mjs`
 * (`suave` usado na barra de brilho `#player-gleam` durante carregamento) e
 * incluido no pre-cache `SHELL` de `sw.js`.*
 *
 * *Decisao de 05/12/2026:* **ligado em producao** *junto com `brilho-e-onda.mjs`
 * na frente Wave 3 de motion e glassmorphism, com verificacao automatizada.*
 *
 * ===========================================================================
 * DE ONDE VEM: `shaders/soft_shadow.frag`, do repo `swiftify`
 * ===========================================================================
 * **O ficheiro deles e curto, e diz tudo:**
 *
 *     // a sombra suave de um retangulo arredondado, como o `RectangularShadow`
 *     // do Qt desenha: **solida sobre um nucleo um pouco DENTRO do retangulo**,
 *     // e desvanecendo **como o QUADRADO de um smoothstep** a partir da borda
 *     // do nucleo.
 *
 *     float radius = vBox.z;
 *     float outside = length(max(abs(vFromCentre) - vBox.xy + vec2(radius), vec2(0.0))) - radius;
 *     float a = 1.0 - smoothstep(0.0, max(vBox.w, 0.0001), outside);
 *     fragColor = vColor * (qt_Opacity * a * a);
 *
 * ---------------------------------------------------------------------------
 * E TRES DETALHES FAZEM ESTA SOMBRA SER "SUAVE" DE VERDADE
 * ---------------------------------------------------------------------------
 * ***1. A DISTANCIA A UM RETANGULO ARREDONDADO.***
 *     *`length(max(|p| - meiaCaixa + raio, 0)) - raio`*
 *     *E a formula do **SDF** (signed distance field), e ela trata o raio
 *     **sem um `if`** — *o `max(..., 0)` e o que separa o dentro do fora.*
 *
 * ***2. `a * a` — o QUADRADO do smoothstep.***
 *     *E o que faz a queda ser **macia** em vez de linear.*
 *     *Uma queda linear tem um vinco visivel onde comeca; a quadratica nao.*
 *
 * ***3. UM "NUCLEO" SOLIDO.***
 *     *A sombra e **opaca por dentro** e so desvanece **fora** —*
 *     *e nao um borrao desde o centro.*
 *
 * > ***E e isto que da o "premium" das bordas:** uma sombra que **assenta**,
 * > em vez de um borrao cinzento em volta.*
 *
 * ===========================================================================
 * E ELE E PURO — e e por isso que ele vive aqui, e nao no desenho
 * ===========================================================================
 * *O `frag` deles recebe a posicao e devolve uma **opacidade**.*
 * ***Nao ha canvas, nao ha estado, nao ha tempo.***
 *
 * > ***Uma funcao pura e testavel sem browser** — *e e isso que permite dizer,
 * > com numeros, que a sombra e solida no nucleo e que a queda e quadratica.*
 */

/** *A largura do desvanecimento, em `px`, a partir da borda do nucleo.* */
export const DESVANECIMENTO_PADRAO = 18;

/**
 * **A distancia de um ponto a um retangulo arredondado.**
 *
 * *Negativa dentro, `0` na borda, positiva fora* — *o SDF.*
 *
 * ***E o `max(..., 0)` e o que faz isso sem um `if`:***
 * *subtrair a meia-caixa e somar o raio da um valor negativo dentro do nucleo,*
 * *e o `max` o achata a zero - *e aí o `length` mede so a parte de fora.*
 *
 * @param {number} px       *a distancia ao centro, no eixo x*
 * @param {number} py       *a distancia ao centro, no eixo y*
 * @param {number} meiaLargura
 * @param {number} meiaAltura
 * @param {number} raio     *o raio dos cantos*
 * @returns {number} *negativo dentro, `0` na borda, positivo fora*
 */
export function distanciaAoRetangulo(px, py, meiaLargura, meiaAltura, raio = 0) {
  // **O raio nao pode passar de metade do menor lado** - *senao o retangulo
  // deixa de existir e a conta da um valor absurdo.*
  const r = Math.max(0, Math.min(raio, Math.min(meiaLargura, meiaAltura)));
  const dx = Math.abs(px) - meiaLargura + r;
  const dy = Math.abs(py) - meiaAltura + r;
  const foraX = Math.max(dx, 0);
  const foraY = Math.max(dy, 0);
  return Math.hypot(foraX, foraY) + Math.min(Math.max(dx, dy), 0) - r;
}

/**
 * **A opacidade da sombra num ponto** — *`0..1`.*
 *
 * ***E ela segue o `frag` deles, linha por linha:***
 *
 *     outside = distanciaAoRetangulo(...)   <<< o `outside` do shader
 *     a = 1 - smoothstep(0, desvanecimento, outside)
 *     opacidade = a * a                     <<< **o QUADRADO**
 *
 * @param {object} opcoes
 * @param {number} opcoes.px  *a distancia ao centro, em x*
 * @param {number} opcoes.py
 * @param {number} opcoes.meiaLargura
 * @param {number} opcoes.meiaAltura
 * @param {number} [opcoes.raio=0]
 * @param {number} [opcoes.desvanecimento=18]  *a largura da queda, em `px`*
 * @returns {number} *`1` dentro do nucleo, `0` longe dele*
 */
export function opacidadeDaSombra({
  px, py, meiaLargura, meiaAltura, raio = 0,
  desvanecimento = DESVANECIMENTO_PADRAO,
} = {}) {
  const fora = distanciaAoRetangulo(px, py, meiaLargura, meiaAltura, raio);
  // **O `max(..., 0.0001)` e o do shader** - *para nao dividir por zero.*
  const largura = Math.max(desvanecimento, 0.0001);
  const a = 1 - suave(0, largura, fora);
  return a * a;
}

/**
 * **O `smoothstep` do GLSL.**
 *
 * *`0` antes de `borda0`, `1` depois de `borda1`, e uma curva macia no meio.*
 *
 * ***E ele nao e o mesmo que uma interpolacao linear:*** *a `3t² - 2t³` tem
 * derivada zero nos dois extremos* — *e e isso que faz a transicao nao ter
 * vinco.*
 */
export function suave(borda0, borda1, x) {
  if (borda1 === borda0) return x < borda0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - borda0) / (borda1 - borda0)));
  return t * t * (3 - 2 * t);
}

/**
 * **A sombra de um cartao, em CSS** — *para o `box-shadow` do app.*
 *
 * ***E o `spread` e o NUCLEO:*** *a sombra nasce **dentro** do retangulo e
 * desvanece para fora* — *e um `box-shadow` comum ja faz isso, mas com uma
 * queda **linear**.*
 *
 * > ***A queda quadratica nao se traduz em CSS.*** *O que se traduz e a
 * > **relacao** entre o desfoque e o afastamento* — *e e isso que esta funcao
 * > calcula: um `blur` que corresponde ao `desvanecimento` do SDF.*
 *
 * @param {object} opcoes
 * @param {number} [opcoes.desvanecimento=18]  *a largura da queda*
 * @param {number} [opcoes.afastamento=0]      *o deslocamento vertical*
 * @param {number} [opcoes.opacidade=0.35]
 * @param {number} [opcoes.nucleo=0]           *o quanto a sombra encolhe - o `spread` negativo*
 * @returns {string} *o valor do `box-shadow`*
 */
export function sombraEmCss({
  desvanecimento = DESVANECIMENTO_PADRAO, afastamento = 0, opacidade = 0.35, nucleo = 0,
} = {}) {
  // **O `blur` do CSS e o DOBRO do desvio-padrao** - *e a queda do SDF vai de
  // `0` a `1` num espaco de `desvanecimento`.* *A metade e a relacao medida
  // entre os dois.*
  const blur = Math.round(desvanecimento / 2);
  const spread = Math.round(nucleo);
  const alfa = Math.max(0, Math.min(1, opacidade)).toFixed(2);
  return `0 ${Math.round(afastamento)}px ${blur}px ${spread}px rgb(0 0 0 / ${alfa})`;
}
