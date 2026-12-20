/**
 * O CAMPO FLUIDO — o `liquid_backdrop` do repo `swiftify`, portado para canvas.
 *
 * ===========================================================================
 * O SHADER DELES, e o que ele diz de si mesmo
 * ===========================================================================
 *     // o campo fluido do player imersivo (`LiquidBackdrop.metal`): ruido em
 *     // camadas, deformado duas vezes, e colorido a partir da paleta da capa.
 *     // **o campo depende do TAMANHO DO ITEM, e nao do da textura** - *por isso
 *     // e desenhado **pequeno e desfocado**, e fica igual em qualquer resolucao.*
 *
 *     layout(std140, binding = 0) uniform buf {
 *         vec2 itemSize;
 *         float time;
 *         vec4 energy;   // <<< **sub-bass, bass, upper bass, vocal**
 *         float lead;
 *         vec4 c0; vec4 c1; vec4 c2; vec4 c3; vec4 c4;   // <<< 5 cores da capa
 *     };
 *
 * ---------------------------------------------------------------------------
 * E TRES DETALHES FAZEM ISTO SER TRABALHO A SERIO
 * ---------------------------------------------------------------------------
 * ***1. QUATRO BANDAS COM PAPEIS DIFERENTES.***
 *     *`energy` separa **sub-bass, bass, upper-bass** e **vocal** — *e cada uma
 *     mexe numa coisa: o sub-grave no `warpQ`, o vocal no `flowD`.*
 *
 * ***2. AS CORES EM CAMADAS, E NAO NUM GRADIENTE.***
 *     *"em camadas contra **tres** campos diferentes, para cada cor ter a sua
 *     regiao em vez das ultimas lavarem as primeiras"* — *palavras deles.*
 *
 * ***3. UM "FILAMENTO" ONDE O CAMPO SE DOBRA.***
 *     *`seam = smoothstep(0.86, 1.0, |r.x - r.y| * 2.4)`* — *o que le como a
 *     borda de uma faixa derramada.*
 *
 * ***E uma vinheta, para o campo assentar no escuro nas bordas.***
 *
 * ===========================================================================
 * E O QUE NAO SE TRADUZ: O `fBm` DE `5` OITAVAS POR PIXEL
 * ===========================================================================
 * *O shader deles avalia `liquidFbm` **cinco vezes** por pixel, e cada uma tem
 * `5` oitavas.* ***Isso sao `25` amostras de ruido por pixel.***
 *
 * > ***Em GPU e nada. Em JavaScript, num canvas 2D, e caro demais.***
 *
 * ---------------------------------------------------------------------------
 * A DECISAO, e ela VEM DO PROPRIO COMENTARIO DELES
 * ---------------------------------------------------------------------------
 * *"**o campo depende do tamanho do item, e nao do da textura** — por isso e
 * desenhado **pequeno e desfocado**".*
 *
 * ***Ou seja: eles JA desenham pequeno.*** *A `25` amostras por pixel de um
 * campo de `64x64` sao `102.400` amostras — *e a `30 Hz` sao `3` milhoes por
 * segundo.*
 *
 * > ***"O que a GPU faz por pixel, o JavaScript faz por bloco."** **E o
 * > resultado e o mesmo, porque o campo e depois ampliado e desfocado.***
 * ===========================================================================
 */

/** *As `5` oitavas do `liquidFbm` deles.* */
export const OITAVAS = 5;
/** *A resolucao do campo: **pequena de proposito** — *como o `metal` deles.* */
export const LADO_DO_CAMPO = 64;
/** *O `p *= 2.03` do `liquidFbm`.* */
export const LACUNARIDADE = 2.03;
/** *O `amplitude *= 0.5` do `liquidFbm`.* */
export const GANHO = 0.5;

/**
 * **O `liquidHash` do shader** — *um ruido barato, e deterministico.*
 *
 *     p = fract(p * vec2(123.34, 456.21));
 *     p += dot(p, p + 45.32);
 *     return fract(p.x * p.y);
 */
export function hash(x, y) {
  let px = x * 123.34;
  px -= Math.floor(px);
  let py = y * 456.21;
  py -= Math.floor(py);
  const d = px * px + py * py + px * 45.32 + py * 45.32;
  px += d;
  py += d;
  const prod = px * py;
  return prod - Math.floor(prod);
}

/**
 * **O `liquidNoise` do shader** — *a interpolacao `smoothstep` entre quatro
 * celulas.*
 *
 * *"smoothstep the cell interpolation, so octaves stack without visible grid"*
 * — *e e isso que impede a grelha de aparecer.*
 */
export function ruido(x, y) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  let fx = x - cellX;
  let fy = y - cellY;
  // **A curva `f*f*(3-2f)`** - *a mesma do `smoothstep`.*
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);

  const a = hash(cellX, cellY);
  const b = hash(cellX + 1, cellY);
  const c = hash(cellX, cellY + 1);
  const d = hash(cellX + 1, cellY + 1);

  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
}

/**
 * **O `liquidFbm`** — *`5` oitavas, com a lacunaridade e o ganho deles.*
 */
export function fbm(x, y, oitavas = OITAVAS) {
  let total = 0;
  let amplitude = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < oitavas; i++) {
    total += amplitude * ruido(px, py);
    px *= LACUNARIDADE;
    py *= LACUNARIDADE;
    amplitude *= GANHO;
  }
  return total;
}

/** *O `liquidRotate` do shader.* */
export function girar(x, y, angulo) {
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  return { x: c * x - s * y, y: s * x + c * y };
}

/**
 * **O `smoothstep` do GLSL** — *`0` antes, `1` depois, e a curva macia no meio.*
 */
export function suave(borda0, borda1, v) {
  if (borda1 === borda0) return v < borda0 ? 0 : 1;
  let t = (v - borda0) / (borda1 - borda0);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

/**
 * **O campo fluido num ponto** — *a porta de entrada, e a conta do `main()`.*
 *
 * ***E ele segue o `main()` deles, linha por linha:***
 *
 *     domainA = rotate(centred, t*0.011) * 1.6
 *     domainB = rotate(centred, t*-0.008) * 1.6
 *     warpQ = 3.2 * (1 + 0.30*sin(t*0.037)) + (subBass + bass) * 0.14
 *     warpR = 3.2 * (1 + 0.30*cos(t*0.029)) + upperBass * 0.10
 *     ... os CINCO `flow`, um por banda
 *     q = fbm(domainA + flowA), fbm(domainA + (5.2,1.3) + flowB)
 *     r = fbm(domainB + warpQ*q + (1.7,9.2) + flowC), ...
 *     pattern = fbm(domainA + warpR*r + flowE)
 *
 * @param {number} cx  *a coordenada x centrada, ja normalizada*
 * @param {number} cy
 * @param {number} t   *o tempo, em segundos*
 * @param {number[]} energia  *`[subBass, bass, upperBass, vocal]`, cada `0..1`*
 * @param {number} lead       *o `lead`, `0..1`*
 * @returns {{pattern:number, qy:number, rx:number, ry:number}}
 */
export function oCampo(cx, cy, t, energia = [0, 0, 0, 0], lead = 0) {
  const [subBaixo, baixo, medioBaixo, vocal] = energia;

  const a = girar(cx, cy, t * 0.011);
  const domainA = { x: a.x * 1.6, y: a.y * 1.6 };
  const b = girar(cx, cy, t * -0.008);
  const domainB = { x: b.x * 1.6, y: b.y * 1.6 };

  const warpQ = 3.2 * (1 + 0.3 * Math.sin(t * 0.037)) + (subBaixo + baixo) * 0.14;
  const warpR = 3.2 * (1 + 0.3 * Math.cos(t * 0.029)) + medioBaixo * 0.1;

  // **Os cinco `flow` — um por banda, e cada um numa frequencia diferente.**
  const flowA = {
    x: Math.sin(t * 0.053) * (0.18 + subBaixo * 0.3),
    y: Math.cos(t * 0.041) * (0.18 + subBaixo * 0.3),
  };
  const flowB = {
    x: Math.cos(t * 0.037) * (0.18 + baixo * 0.3),
    y: Math.sin(t * 0.061) * (0.18 + baixo * 0.3),
  };
  const flowC = {
    x: Math.sin(t * 0.029) * (0.16 + medioBaixo * 0.28),
    y: Math.sin(t * 0.047) * (0.16 + medioBaixo * 0.28),
  };
  const flowD = {
    x: Math.cos(t * 0.043) * (0.16 + vocal * 0.38),
    y: Math.cos(t * 0.031) * (0.16 + vocal * 0.38),
  };
  const flowE = {
    x: Math.sin(t * 0.067) * (0.14 + lead * 0.42),
    y: Math.cos(t * 0.023) * (0.14 + lead * 0.42),
  };

  const qx = fbm(domainA.x + flowA.x, domainA.y + flowA.y);
  const qy = fbm(domainA.x + 5.2 + flowB.x, domainA.y + 1.3 + flowB.y);

  const rx = fbm(domainB.x + warpQ * qx + 1.7 + flowC.x, domainB.y + warpQ * qy + 9.2 + flowC.y);
  const ry = fbm(domainB.x + warpQ * qx + 8.3 + flowD.x, domainB.y + warpQ * qy + 2.8 + flowD.y);

  const pattern = fbm(domainA.x + warpR * rx + flowE.x, domainA.y + warpR * ry + flowE.y);

  return { pattern, qy, rx, ry };
}

/**
 * **As `5` cores em camadas** — e isto e o que separa um campo de um gradiente.
 *
 *     base = mix(c0, c1, smoothstep(0.22, 0.58, pattern))
 *     base = mix(base, c2, smoothstep(0.52, 0.86, pattern))
 *     base = mix(base, c3, smoothstep(0.46, 0.92, r.x))
 *     base = mix(base, c4, smoothstep(0.50, 0.94, q.y))
 *     seam = smoothstep(0.86, 1.0, |r.x - r.y| * 2.4)
 *     base += seam * 0.5
 *
 * > ***"Em camadas contra TRES campos diferentes, para cada cor ter a sua
 * > regiao em vez das ultimas lavarem as primeiras"** — *palavras deles.*
 *
 * @param {object} c  *o campo, vindo do `oCampo`*
 * @param {number[][]} cores  *as `5` cores, em `[r,g,b]` de `0..255`*
 * @returns {{r:number, g:number, b:number}} a cor final
 */
export function asCores(c, cores) {
  const mistura = (a, b, t) => a + (b - a) * t;
  const misturar = (a, b, t) => [mistura(a[0], b[0], t), mistura(a[1], b[1], t), mistura(a[2], b[2], t)];

  let base = misturar(cores[0], cores[1], suave(0.22, 0.58, c.pattern));
  base = misturar(base, cores[2], suave(0.52, 0.86, c.pattern));
  base = misturar(base, cores[3], suave(0.46, 0.92, c.rx));
  base = misturar(base, cores[4], suave(0.5, 0.94, c.qy));

  // **O filamento:** *"uma linha brilhante onde o campo se dobra sobre si, que
  // le como a borda de uma faixa derramada".*
  const seam = suave(0.86, 1.0, Math.abs(c.rx - c.ry) * 2.4);
  const brilho = seam * 0.5 * 255;

  return {
    r: Math.min(255, base[0] + brilho),
    g: Math.min(255, base[1] + brilho),
    b: Math.min(255, base[2] + brilho),
  };
}

/**
 * **A vinheta** — *"para o campo assentar no escuro nas bordas".*
 *
 *     falloff = 1 - smoothstep(0.35, 0.95, length(uv - 0.5))
 *     fragColor = mix(ground, base, 0.35 + 0.4 * falloff)
 */
export function comVinheta(cor, u, v, chao = [2, 2, 3]) {
  const dist = Math.hypot(u - 0.5, v - 0.5);
  const falloff = 1 - suave(0.35, 0.95, dist);
  const peso = 0.35 + 0.4 * falloff;
  return {
    r: chao[0] + (cor.r - chao[0]) * peso,
    g: chao[1] + (cor.g - chao[1]) * peso,
    b: chao[2] + (cor.b - chao[2]) * peso,
  };
}

/**
 * **Desenha o campo inteiro num `ImageData`** — *o caminho de `64x64`.*
 *
 * *Devolve quantos pixels escreveu* — *e nao desenha nada no canvas: quem chama
 * decide como ampliar.*
 *
 * > ***"O que a GPU faz por pixel, o JavaScript faz por bloco."** *O campo e
 * > desenhado **pequeno**, e depois ampliado e desfocado — *exactamente como o
 * > comentario do `metal` deles descreve.*
 *
 * @param {Uint8ClampedArray} dados  *os bytes do `ImageData`, em `RGBA`*
 * @param {number} lado              *o lado do campo*
 * @param {number} t                 *o tempo, em segundos*
 * @param {number[][]} cores         *as `5` cores*
 * @param {number[]} energia         *as `4` bandas*
 * @param {number} lead
 * @returns {number} *os pixels escritos*
 */
function fbm5Inline(x, y) {
  let total = 0;
  let amplitude = 0.5;
  let px = x;
  let py = y;
  for (let o = 0; o < 5; o++) {
    const cellX = Math.floor(px);
    const cellY = Math.floor(py);
    let fx = px - cellX;
    let fy = py - cellY;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);

    const cx0 = cellX * 123.34;
    const cx1 = (cellX + 1) * 123.34;
    const cy0 = cellY * 456.21;
    const cy1 = (cellY + 1) * 456.21;
    const hx0 = cx0 - Math.floor(cx0);
    const hx1 = cx1 - Math.floor(cx1);
    const hy0 = cy0 - Math.floor(cy0);
    const hy1 = cy1 - Math.floor(cy1);

    const da = hx0 * hx0 + hy0 * hy0 + (hx0 + hy0) * 45.32;
    const pa = (hx0 + da) * (hy0 + da);
    const a = pa - Math.floor(pa);

    const db = hx1 * hx1 + hy0 * hy0 + (hx1 + hy0) * 45.32;
    const pb = (hx1 + db) * (hy0 + db);
    const b = pb - Math.floor(pb);

    const dc = hx0 * hx0 + hy1 * hy1 + (hx0 + hy1) * 45.32;
    const pc = (hx0 + dc) * (hy1 + dc);
    const c = pc - Math.floor(pc);

    const dd = hx1 * hx1 + hy1 * hy1 + (hx1 + hy1) * 45.32;
    const pd = (hx1 + dd) * (hy1 + dd);
    const d = pd - Math.floor(pd);

    const ab = a + (b - a) * fx;
    const cd = c + (d - c) * fx;
    total += amplitude * (ab + (cd - ab) * fy);
    px *= LACUNARIDADE;
    py *= LACUNARIDADE;
    amplitude *= GANHO;
  }
  return total;
}

export function pintarOCampo(dados, lado, t, cores, energia = [0, 0, 0, 0], lead = 0) {
  if (!dados || !lado || !cores?.length) return 0;

  const subBaixo = energia[0] || 0;
  const baixo = energia[1] || 0;
  const medioBaixo = energia[2] || 0;
  const vocal = energia[3] || 0;

  // Hoist all 16 frame-invariant trig evaluations outside the pixel loop
  const cosA = Math.cos(t * 0.011);
  const sinA = Math.sin(t * 0.011);
  const cosB = Math.cos(t * -0.008);
  const sinB = Math.sin(t * -0.008);

  const warpQ = 3.2 * (1 + 0.3 * Math.sin(t * 0.037)) + (subBaixo + baixo) * 0.14;
  const warpR = 3.2 * (1 + 0.3 * Math.cos(t * 0.029)) + medioBaixo * 0.1;

  const ampA = 0.18 + subBaixo * 0.3;
  const flowAx = Math.sin(t * 0.053) * ampA;
  const flowAy = Math.cos(t * 0.041) * ampA;

  const ampB = 0.18 + baixo * 0.3;
  const flowBx = Math.cos(t * 0.037) * ampB;
  const flowBy = Math.sin(t * 0.061) * ampB;

  const ampC = 0.16 + medioBaixo * 0.28;
  const flowCx = Math.sin(t * 0.029) * ampC;
  const flowCy = Math.sin(t * 0.047) * ampC;

  const ampD = 0.16 + vocal * 0.38;
  const flowDx = Math.cos(t * 0.043) * ampD;
  const flowDy = Math.cos(t * 0.031) * ampD;

  const ampE = 0.14 + lead * 0.42;
  const flowEx = Math.sin(t * 0.067) * ampE;
  const flowEy = Math.cos(t * 0.023) * ampE;

  const cor0 = cores[0];
  const cor1 = cores[1] ?? cor0;
  const cor2 = cores[2] ?? cor1;
  const cor3 = cores[3] ?? cor2;
  const cor4 = cores[4] ?? cor3;
  const c0r = cor0[0], c0g = cor0[1], c0b = cor0[2];
  const c1r = cor1[0], c1g = cor1[1], c1b = cor1[2];
  const c2r = cor2[0], c2g = cor2[1], c2b = cor2[2];
  const c3r = cor3[0], c3g = cor3[1], c3b = cor3[2];
  const c4r = cor4[0], c4g = cor4[1], c4b = cor4[2];

  const invLado = 1 / lado;
  const inv036 = 1 / (0.58 - 0.22);
  const inv034 = 1 / (0.86 - 0.52);
  const inv046 = 1 / (0.92 - 0.46);
  const inv044 = 1 / (0.94 - 0.5);
  const inv014 = 1 / (1.0 - 0.86);
  const inv060 = 1 / (0.95 - 0.35);

  let escritos = 0;
  let k = 0;
  for (let j = 0; j < lado; j++) {
    const v = (j + 0.5) * invLado;
    const cy = v - 0.5;
    for (let i = 0; i < lado; i++) {
      const u = (i + 0.5) * invLado;
      const cx = u - 0.5;

      const domainAx = (cosA * cx - sinA * cy) * 1.6;
      const domainAy = (sinA * cx + cosA * cy) * 1.6;
      const domainBx = (cosB * cx - sinB * cy) * 1.6;
      const domainBy = (sinB * cx + cosB * cy) * 1.6;

      const qx = fbm5Inline(domainAx + flowAx, domainAy + flowAy);
      const qy = fbm5Inline(domainAx + 5.2 + flowBx, domainAy + 1.3 + flowBy);
      const wQx = domainBx + warpQ * qx;
      const wQy = domainBy + warpQ * qy;
      const rx = fbm5Inline(wQx + 1.7 + flowCx, wQy + 9.2 + flowCy);
      const ry = fbm5Inline(wQx + 8.3 + flowDx, wQy + 2.8 + flowDy);
      const pattern = fbm5Inline(domainAx + warpR * rx + flowEx, domainAy + warpR * ry + flowEy);

      let s1 = (pattern - 0.22) * inv036;
      s1 = s1 < 0 ? 0 : s1 > 1 ? 1 : s1;
      s1 = s1 * s1 * (3 - 2 * s1);
      let r = c0r + (c1r - c0r) * s1;
      let g = c0g + (c1g - c0g) * s1;
      let b = c0b + (c1b - c0b) * s1;

      let s2 = (pattern - 0.52) * inv034;
      s2 = s2 < 0 ? 0 : s2 > 1 ? 1 : s2;
      s2 = s2 * s2 * (3 - 2 * s2);
      r += (c2r - r) * s2;
      g += (c2g - g) * s2;
      b += (c2b - b) * s2;

      let s3 = (rx - 0.46) * inv046;
      s3 = s3 < 0 ? 0 : s3 > 1 ? 1 : s3;
      s3 = s3 * s3 * (3 - 2 * s3);
      r += (c3r - r) * s3;
      g += (c3g - g) * s3;
      b += (c3b - b) * s3;

      let s4 = (qy - 0.5) * inv044;
      s4 = s4 < 0 ? 0 : s4 > 1 ? 1 : s4;
      s4 = s4 * s4 * (3 - 2 * s4);
      r += (c4r - r) * s4;
      g += (c4g - g) * s4;
      b += (c4b - b) * s4;

      let sSeam = (Math.abs(rx - ry) * 2.4 - 0.86) * inv014;
      sSeam = sSeam < 0 ? 0 : sSeam > 1 ? 1 : sSeam;
      const brilho = sSeam * sSeam * (3 - 2 * sSeam) * 127.5;
      r = r + brilho > 255 ? 255 : r + brilho;
      g = g + brilho > 255 ? 255 : g + brilho;
      b = b + brilho > 255 ? 255 : b + brilho;

      const dist = Math.sqrt(cx * cx + cy * cy);
      let sFall = (dist - 0.35) * inv060;
      sFall = sFall < 0 ? 0 : sFall > 1 ? 1 : sFall;
      const falloff = 1 - sFall * sFall * (3 - 2 * sFall);
      const peso = 0.35 + 0.4 * falloff;

      dados[k] = 2 + (r - 2) * peso;
      dados[k + 1] = 2 + (g - 2) * peso;
      dados[k + 2] = 3 + (b - 3) * peso;
      dados[k + 3] = 255;
      k += 4;
      escritos++;
    }
  }
  return escritos;
}
