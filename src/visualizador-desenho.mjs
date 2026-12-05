/**
 * O VISUALIZADOR â€” o DESENHO. O anel (`squiggle`) e as barras, no `<canvas>`.
 *
 * ===========================================================================
 * O QUE ESTE MODULO FAZ, E O QUE ELE NAO FAZ
 * ===========================================================================
 * **FAZ:** *recebe as alturas de `visualizador.mjs` e desenha.*
 * **NAO FAZ:** *nao le audio, nao monta grafo, nao decide quando desenhar.*
 *
 * ***Assim ele e testavel sem navegador*** *- o `desenhar` recebe um contexto 2D
 * de mentira, e o teste conta as chamadas.*
 *
 * ===========================================================================
 * AS DUAS FORMAS E OS DOIS ESTILOS - os nomes sao os DA TELA DELES
 * ===========================================================================
 *     Style:  Normal | **Circular**      <- o anel em volta da capa
 *     Shape:  **Bars** | Wave            <- as barras, ou a onda
 *
 * **E o `squiggle`** *- a linha ondulada que contorna a capa redonda - *tem as
 * formulas medidas no `ArtworkImage.qml` deles, e elas vivem no
 * `visualizador.mjs`.*
 *
 * > ***O comentario deles explica o numero que importa:*** *"a fixed wavelength
 * > packed a big cover's edge so tight that **the sine bunched into loops**".*
 * > *Por isso as ondas sao calculadas pelo RAIO, e nao fixas.*
 */

import { medidasDoSquiggle, faseDoGiro, caminhoDaCapa } from './visualizador.mjs?v=11';
import {
  pesoPerceptualHz,
  interpolarParabolico,
  criarRastreadorDePicos,
} from './espectro-perceptual.mjs';

// Estado pre-alocado de peak-hold 60Hz e interpolacao parabolica (zero alocacao por quadro).
let rastreadorDePicos = null;
let bandasDosPicos = 0;
let bufferPerceptual = null;
let bufferAlturasPicos = null;
let ultimoInstantePicos = 0;

function garantirRastreadorDePicos(n) {
  const total = Math.max(1, Math.floor(Number(n) || 48));
  if (!rastreadorDePicos || bandasDosPicos !== total) {
    bandasDosPicos = total;
    rastreadorDePicos = criarRastreadorDePicos(total, { holdPassos: 12 });
    bufferPerceptual = new Float32Array(total);
    bufferAlturasPicos = new Float32Array(total);
  }
  return rastreadorDePicos;
}

/** Zera o estado de peak-hold entre trocas de faixa ou pausas. */
export function resetarPicosDoVisualizador() {
  rastreadorDePicos?.resetar();
  ultimoInstantePicos = 0;
}

/** **As duas formas.** *Os nomes sao os da tela da referencia.* */
export const FORMAS = Object.freeze(['barras', 'onda']);

/** **Os tres estilos.** *
 *
 * ===========================================================================
 * ===========================================================================
 * ***O operador escreveu, com as palavras dele:***
 *
 * > ### ***"(2) equalizador quebrado nao era isso era pra ser algo premium,
 * > ### refs do switifty tambem tinha algo parecido com foto 2 e 3"***
 * > ### ***"(3) botao de escolher ver o equalizador aindao nao tem"***
 *
 * ***E ele anexou DUAS imagens:***
 *
 *     IMAGEM 3 ... ** a BARRA DE SEGMENTOS ** - *10 colunas de quadradinhos,
 *                  verde em baixo, amarelo no meio, vermelho no topo.
 *                  E o equalizador classico, tipo Winamp.*   ** <<< O QUE ELE QUER **
 *     IMAGEM 4 ... ** o ANEL radial ** - *o que EU tinha feito.*   <<< O QUE ELE RECUSA
 *
 * > ### *e o botao do `estilo` passa a ter **tres** opcoes."***
 *
 * ***Antes eram `['normal', 'circular']`** â€” *e o `circular` e o anel da
 * imagem 4, *que ele recusou.*
 * ======================================================================== */
export const ESTILOS = Object.freeze(['normal', 'circular', 'curva']);

// ===========================================================================
// ===========================================================================
// ***O operador pediu-o com estas palavras (a nona lista):***
//
// > ### ***"(2) equalizador quebrado nao era isso era pra ser algo premium,
// > ### refs do switifty tambem tinha algo parecido com foto 2 e 3"***
// > ### ***"(3) botao de escolher ver o equalizador aindao nao tem"***
//
// ***E anexou DUAS imagens:***
//
//     IMAGEM 3 ... a BARRA DE SEGMENTOS — 10 colunas de quadradinhos,
//                  verde em baixo, amarelo no meio, vermelho no topo.
//                  E o equalizador classico, tipo Winamp.   <<< O QUE ELE QUER
//     IMAGEM 4 ... o ANEL radial — o que EU tinha feito.      <<< ELE RECUSOU
//
// *A funcao `desenharSegmentos` existiu, foi REMOVIDA, e os comentarios
// ficaram no sitio — *a documentar um desenho que ja' nao existia.*
//
// > ### ***"Um comentario a descrever um desenho que nao esta' no codigo e'
// > ### o mesmo defeito do `#301` ao contrario: *o texto e o desenho dizem
// > ### coisas diferentes, e ninguem sabe qual esta' certo."***
//
// ---------------------------------------------------------------------------
// O QUE ELE DESENHA — e o que os comentarios ja' diziam
// ---------------------------------------------------------------------------
//     tres zonas de cor, DISCRETAS (nao um gradiente):
//         VERDE ..... a base, ate' ~62 % da altura
//         AMARELO ... o meio, de ~62 % a ~82 %
//         VERMELHO .. o topo, acima de ~82 %
//
//     quadradinhos SEPARADOS — *um por degrau de volume, e nao uma linha*
//
//     *forca'-la dentro do ramo das barras seria o `--card` outra vez.*
//
// ---------------------------------------------------------------------------
// PORQUE OS DEGRAUS E NAO UMA BARRA CONTINUA
// ---------------------------------------------------------------------------
// altura; uma coluna de quadradinhos da' a altura E o numero de degraus —
// *e e' essa a leitura do Winamp que o operador pediu.*
// ===========================================================================


// ===========================================================================
// 2026-10-27 — O ALFA DO GRADIENTE, no ESCOPO DO MODULO
// ===========================================================================
// ***MEDIDO com `dois_limiares.py`, que conta a tinta com `alfa > 8` (o
// desenho aconteceu) e com `alfa > 32` (o desenho SE VE'):***
//
//     combinacao              alfa>8   alfa>32   invisivel
//     normal|onda|continuo     85067     34988     58,9%
//     curva|barras|continuo    81805     35136     57,0%
//     normal|barras|espelhado  24792     23237     6,3%
//
// > ### ***"Metade da tinta do `curva` esta' entre `8` e `32` — *existe e
// > ### nao se ve'.* Nao e' um desenho: e' uma sombra."***
//
// *A causa e' o fim do gradiente:* `0.02` dava **`alfa 5` de `255`** — *quase
// o fundo de `#0b0b0f`.* *E o manual V3 diz duas coisas que se juntam:*
//
//     «nao masque bugs com opacidade ou blur excessivo»
//     «a curva nao pode parecer um simples risco solto»
//
// **Um gradiente que chega a `2 %` nao disfarca': some.**
//
// ---------------------------------------------------------------------------
// PORQUE AQUI, E NAO DENTRO DO `desenhar`
// ---------------------------------------------------------------------------
// ***O `desenharCurvaAgora` — a curva HORIZONTAL do `curva|barras` — e' uma
// FUNCAO DE MODULO.*** *Nao esta' dentro do `desenhar`, e logo nao ve' o que
// o `desenhar` declara por dentro.*
//
// *A primeira tentativa pos-las la' dentro, e o resultado foi:*
//
//     curva|barras|espelhado   ERRO: ALFA_DO_CUME is not defined
//     curva|barras|continuo    ERRO: ALFA_DO_CUME is not defined
//
// > ### ***"Duas funcoes a desenhar a mesma rampa precisam da mesma
// > ### constante — *e uma constante que so' uma delas ve' nao e' uma
// > ### constante: e' um numero local com nome de global."***
//
// *O `0,34` do cume fica:* *ele ja' esta' bem acima do limiar, e mexer nele
// mudaria a COR do desenho, nao a sua visibilidade.*
// ===========================================================================
const ALFA_DO_CUME = 0.34;
const ALFA_DO_PISO = 0.08;

// ===========================================================================
// 2026-10-27 — O `comAlfa`, no ESCOPO DO MODULO
// ===========================================================================
// ***Ele existia DUAS vezes, dentro de duas funcoes:***
//
//     `desenharCurvaAgora` .... L~900   (a curva horizontal)
//     o `desenhar` ............ L~2248  (o preenchimento da onda)
//
// **E eu precisei dele num TERCEIRO sitio** — *a linha de base do anel da
// curva, dentro do `desenharCurvaEmAnel`.*
//
// ***A primeira tentativa pos o uso, e nao a declaracao:***
//
//     `desenharCurvaEmAnel` comeca em L404
//     `comAlfa` e' declarado em L924     <- ** fora do alcance **
//
// > ### ***"Um `const` num escopo de funcao so' existe a partir da linha em
// > ### que e' declarado — *e so' naquela funcao.*"***
//
// *Trazer uma terceira copia seria o `#301` pela setima vez nesta base.*
// **A funcao sobe para o modulo, e as duas copias saem.**
//
// ---------------------------------------------------------------------------
// O QUE ELA FAZ — e a guarda importa
// ---------------------------------------------------------------------------
//     `#abc` / `#aabbcc` ...... hex, curto ou longo
//     `rgb(...)` / `rgba(...)`   canais, ignorando o alfa antigo
//     *qualquer outra coisa* .... **branco** — *o fallback declarado*
//
// *O fallback e' branco de proposito:* *se a cor nao for legivel, um desenho
// branco ainda se ve' num fundo escuro; *um gradiente invalido nao se ve'.*
// ===========================================================================
/**
 * **Escurece uma cor de CSS** — *para o perfil da barra.*
 *
 * *Recebe o que o `corDaBarraDoAnel` devolve (`hsl(...)`, `rgb(...)` ou hex) e
 * devolve a mesma cor com a luz reduzida ao factor pedido.*
 *
 * ***Se nao conseguir ler a cor, devolve-a intacta*** — *um gradiente com uma
 * paragem invalida pinta o quadro inteiro de nada.*
 *
 * @param {string} cor
 * @param {number} factor  *`0,55` = 55 % da luz original*
 * @returns {string}
 */
export function escurecer(cor, factor = 0.55) {
  if (typeof cor !== 'string' || !cor) return cor;
  const f = Math.max(0, Math.min(1, Number(factor)));

  // *`hsl(h s% l%)` — o que o `corDaBarraDoAnel` devolve*
  const hsl = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/i.exec(cor.trim());
  if (hsl) {
    const luz = Math.max(0, Math.min(100, Number(hsl[3]) * f));
    return `hsl(${hsl[1]} ${hsl[2]}% ${luz.toFixed(1)}%)`;
  }

  // *`#rrggbb` — multiplica os canais*
  const hex = /^#([0-9a-f]{6})$/i.exec(cor.trim());
  if (hex) {
    const d = hex[1];
    const r = Math.round(parseInt(d.slice(0, 2), 16) * f);
    const g = Math.round(parseInt(d.slice(2, 4), 16) * f);
    const b = Math.round(parseInt(d.slice(4, 6), 16) * f);
    return `rgb(${r} ${g} ${b})`;
  }

  // *`rgb(r g b)` ou `rgb(r, g, b)`*
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(cor.trim());
  if (rgb) {
    return `rgb(${Math.round(Number(rgb[1]) * f)} ${Math.round(Number(rgb[2]) * f)} ${Math.round(Number(rgb[3]) * f)})`;
  }

  // *Nao legivel: fica como esta'.*
  return cor;
}

/**
 * ***O REPOUSO DA BARRA DO ANEL — o `resting` do `swiftify`.***
 *
 * *`SpectrumItem.cpp`, `buildRadial()`, L684:*
 *
 *     `resting = max(minimumHeight, max(barWidth, maximumLength * 0.18))`
 *
 * ***A barra nunca fica mais curta que isto.*** *E o nosso piso era o
 * `m.amplitude` — *a amplitude da **onda do `squiggle`**, `2,28 px`, que e' uma
 * constante de OUTRO desenho.*
 *
 *     o nosso ... `2,28 px`  (*2,4 % do curso*)
 *     o deles ... `17,3 px`  (*18 % do curso*)
 *
 * ***E' uma funcao pura, e nao um calculo no laco:*** *o `m` so' existe no
 * `circular`, e uma linha que os dois ramos percorrem nao pode le^-lo.*
 *
 * @param {{amplitude: number}} m  *as medidas do `squiggle`*
 * @param {number} larguraDaBarra  *a largura da barra*
 * @param {number} comprimentoMaximo * o curso*
 * @returns {number}
 */
export function repousoDoAnel(m, larguraDaBarra, comprimentoMaximo) {
  if (!m) return 0;
  return Math.max(
    m.amplitude,
    larguraDaBarra,
    comprimentoMaximo * REPOUSO_DA_BARRA,
  );
}

/**
 * Amostragem radial com simetria bilateral (eixo 12h-6h) e suavizacao Hann de 3 pontos.
 * Elimina o degrau abrupto entre graves (banda 0) e agudos silenciosos (banda n-1)
 * no fechamento de 360 graus, preservando silencio exato (0 -> 0).
 * Geometria bilateral pura e ponderacao perceptual (IEC 61672-1), alinhada com
 * Geoxor/Amethyst@73bb10f (MIT) e crmne/spotifast@1b4b5dd (MIT).
 *
 * @param {ArrayLike<number>} alturas
 * @param {number} i
 * @param {number} n
 * @returns {number}
 */
export function amostrarBandaRadialSimetrica(alturas, i, n) {
  if (!alturas || !n || n <= 0) return 0;
  const total = alturas.length;
  if (!total) return 0;
  const idx = ((i % n) + n) % n;
  const metade = Math.max(1, n / 2);
  const t = idx < metade
    ? idx / Math.max(1, metade - 1)
    : (n - 1 - idx) / Math.max(1, metade - 1);
  // 86% da banda util evita a zona morta acima de ~14 kHz em codecs comuns.
  const tetoBanda = Math.max(1, Math.round((total - 1) * 0.86));
  const pos = Math.max(0, Math.min(tetoBanda, t * tetoBanda));
  const k0 = Math.floor(pos);
  const k1 = Math.min(total - 1, k0 + 1);
  const frac = pos - k0;
  const ler = (k) => {
    const c = Math.max(0, Math.min(total - 1, k));
    const v = Number(alturas[c]);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  };
  const lerSuave = (k) => ler(k - 1) * 0.22 + ler(k) * 0.56 + ler(k + 1) * 0.22;
  const valor = lerSuave(k0) * (1 - frac) + lerSuave(k1) * frac;
  if (valor <= 1e-6) return 0;
  // Ponderacao perceptual IEC 61672-1 suave (40 Hz..16 kHz) + leve brilho nos medios/agudos,
  // dependente apenas do parametro simetrico `t` para preservar simetria bilateral exata.
  const hz = 40 * Math.pow(400, t);
  const pesoA = pesoPerceptualHz(hz, 0.22);
  return Math.max(0, Math.min(1, valor * pesoA * (1 + 0.16 * t)));
}

function comAlfa(c, a) {
  const s = String(c ?? '').trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1];
    const n6 = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    const r = parseInt(n6.slice(0, 2), 16);
    const g2 = parseInt(n6.slice(2, 4), 16);
    const b = parseInt(n6.slice(4, 6), 16);
    return `rgba(${r},${g2},${b},${a})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (rgb) {
    const partes = rgb[1].split(',').map((x) => x.trim());
    if (partes.length >= 3) return `rgba(${partes[0]},${partes[1]},${partes[2]},${a})`;
  }
  return `rgba(255,255,255,${a})`;
}

// ===========================================================================
// O ESTILO `curva` â€” *a resposta dele, no `EqualizerCurve` do `swiftify`*
// ===========================================================================
// ***Ele escreveu, na decima lista:***
//
// > ### ***"(6) equalizador feio em comparaÃ§ao aos premiums do repositorio
// > ### switifity **use rea la para entender como Ã© feito o de la**"***
//
// ***E ele repetiu:*** *Â«fotos 9 referencias visual dos themas e das vitrine
// ludicas 3d do github.com/swiftify-org/swiftifyÂ».*
//
// ---------------------------------------------------------------------------
// E A REFERENCIA, `qml/immersive/EqualizerCurve.qml`, diz isto
// ---------------------------------------------------------------------------
//     // "each band as a GAUSSIAN BUMP, summed, so the line reads as what the
//     //  ear gets rather than as ten points.
//     //  a SOFT FILL under it, a GLOW while the equalizer is on, a DOT per band."
//
//     function level(values, position) {
//         const distance = (position - band * spacing) / width
//         total += values[band] * ** Math.exp(-distance * distance) **
//     }
//
// > ### ***"A curva nao e uma linha entre dez pontos: *e a **soma de dez
// > ### gaussianas** â€” *e por isso se le como o **ouvido**, *e nao como dez
// > ### pontos."***
//
// > ### ***"E eu construi **colunas** onde a referencia e uma **curva**."***
//
// ---------------------------------------------------------------------------
// E OS DETALHES QUE FAZEM O Â«PREMIUMÂ» â€” *todos medidos no ficheiro deles*
// ---------------------------------------------------------------------------
//     a LINHA .......... `lineWidth: 2.5`, `lineCap/lineJoin: round`
//     o PREENCHIMENTO .. gradiente vertical: `.34` no topo -> `.02` em baixo
//     o BRILHO ......... ** DUAS passadas largas e fracas: `11px` a `.12`,
//                         `5px` a `.3` ** â€” *"em vez de uma sombra de canvas,
//                         que desfocava a tela INTEIRA na cpu"*
//     a LINHA DO MEIO .. `setLineDash([3, 4])`, a `.3`
//     a ANIMACAO ....... `250ms`, `Easing.OutCubic`
//
// > ### ***"E o `#123`: *o premium esta em **quatro ou cinco detalhes** que
// > ### ninguem nomeia â€” *e o brilho e dois, *e nao um."***
// ========================================================================
// ===========================================================================
// 2026-10-25 - O HALO DE 5 ANEIS (o SpectrumItem.cpp:718-720, sem traducao)
// ===========================================================================
// ***Os coverage nao sao alfas a escolha: sao a GAUSSIANA amostrada em
// +-1 sigma e +-2 sigma.*** *E o sigma deles e' a espessura da linha.*
// **Exportados para a guarda os LER** *em vez de os repetir no teste.*
// ===========================================================================
// ===========================================================================
// 2026-10-25 — O `meio` EFETIVO lembrado entre o `desenhar` e o `desenharOHalo`
// ===========================================================================
// ***O halo e' desenhado ANTES do `desenhar` no mesmo quadro*** *(`umQuadro`), e
// o `meioEfetivo` nasce **dentro** do `desenhar`.*
//
// **Logo o valor tem de ser lembrado neste modulo**, com uma guarda: *enquanto o
// `desenhar` nao correr uma vez, o halo usa o `m.meio` — o comportamento antigo,
// e o que os testes com so' o halo esperam.*
// ===========================================================================
let meioEfetivoGuardado = 0;
let usarOMeioEfetivo = false;
// ===========================================================================
// 2026-10-27 — ***OS ANEIS DO RIPPLE — o estado entre quadros***
// ===========================================================================
// *A referencia que o operador mandou:*
//
// > ### ***«o efeito classico onde os aneis concentricos sao gerados a partir
// > ### do centro (atras do disco) e se propagam para fora a cada batida de
// > ### grave, expandindo em sincronia com o som»***
//
// *E o `desenharCurvaEmAnel` e' uma funcao PURA — *nao tem memoria de um
// quadro para o outro.* *Mas um anel que viaja PRECISA de memoria: ele nasce
// num instante e morre `1,1 s` depois.*
//
// *O padrao e' o do `meioEfetivoGuardado` acima: uma variavel de modulo.*
//
//     cada entrada ..... `{ nascido: ms }`
//     a idade .......... `agora - nascido`, de `0` a `VIDA_DO_RIPPLE`
//     o raio ........... `raioCapa + idade * VELOCIDADE`
//     o alfa ........... `1 - idade / VIDA`  (desvanece a sair)
// ===========================================================================
let aneisDoRipple = [];
let ultimoGolpeDoRipple = 0;
/** **O ripple** — *quanto tempo um anel vive, e a que velocidade viaja.* */
export const RIPPLE = Object.freeze({
  VIDA_MS: 1100,
  // =======================================================================
  // ***A VELOCIDADE TEM DE CABER NO ESPACO.***
  // =======================================================================
  // *MEDIDO (`o-ripple-viaja.mjs`): o anel nascia a `194,5` e no segundo
  // quadro ja' estava a `221,8` — *e no terceiro sumia, porque o `raioCanvas`
  // e' `237,5` e o `continue` corta o que passa dele.*
  //
  //     `260 px/s x 1,1 s = 286 px` de viagem
  //     mas so' ha' `237,5 - 194,5 = ** 43 px ** ` de coroa
  //
  // ***O anel vivia `0,17 s` dos `1,1 s` — um flash, e nao uma onda.***
  //
  // *`40 px/s` atravessa os `43 px` em `1,1 s`: o anel le^ o percurso INTEIRO,
  // e desvanece exactamente quando chega a' borda.*
  // =======================================================================
  VELOCIDADE: 40,    // px/s — a coroa tem `~43 px`
  MAXIMO: 5,         // aneis ao mesmo tempo
  LIMIAR: 0.55,      // o `batida` que cria um anel
});
/**
 * **O `meio` EFETIVO do anel** - *o que cabe no canvas, e nao o `meio` do squiggle.*
 *
 * ***O `m.meio` deixa so' `0,75 px` ate' a borda.*** *E **quatro** desenhos
 * precisam de mais: as barras, o halo por dentro, o halo por fora, e o halo
 * inteiro.*
 *
 * **Esta funcao e' a UNICA definicao do numero** - *o `desenhar` e o
 * `desenharOHalo` leem daqui, e os testes tambem.*
 *
 * > ### ***"Quatro desenhos, um numero. Se ele mora em quatro sitios, tres deles
 * > ### vao discordar."***
 *
 * @param {number} largura
 * @param {number} altura
 * @returns {number} o `meio` que cabe no canvas
 */
export function meioEfetivoDoAnel(largura, altura, n = 48) {
  const m = medidasDoSquiggle(largura, altura);
  const raioDoCanvas = Math.min(largura, altura) / 2;
  // =========================================================================
  // 2026-10-26 — O COMPRIMENTO MAXIMO SOMAVA MENOS DO QUE A BARRA MEDE
  // =========================================================================
  // ***A barra e' um traco com `lineCap: 'round'`.*** *A ponta arredondada sai
  // `larguraBarra / 2` para alem do fim da linha — e o tecto `raioDoCanvas - 3`
  // nao a contava.*
  //
  // MEDIDO num disco de `464`, com som a tocar (canvas lido pixel a pixel):
  //
  //     a tinta do anel chega ate' ....... ** `217 px` **
  //     o raio do canvas ................. ** `232 px` **
  //     a folga que sobra ................ ** `15 px` **
  //
  // ***E `15 px` e' folga suficiente — o defeito NAO se manifesta neste
  // tamanho.*** *Mas a conta nao contava tudo, e a conta tem de estar certa
  // mesmo quando o defeito nao aparece.*
  //
  // > ### ***"Nao ha' corte medido hoje. Ha' uma conta que nao conta tudo —
  // > ### e e' isso que eu corrijo, sem dizer que vi um defeito que nao vi."***
  //
  // **A largura da barra, derivada — e nao um numero solto:** *o `passo` e' o
  // que sobra da circunferencia dividido por `n`, e a barra ocupa 70% dele*
  // *(`barSpace 0.30`, `SpectrumStyle.h`).*
  //
  // ***E o `n` importa:*** *com `n = 48` a barra tem `21.3 px`; com `n = 96`,
  // `10.6`. Um valor fixo estaria errado num dos dois.*
  // =========================================================================
  const passo = (2 * Math.PI * m.meio) / Math.max(1, n);
  // ===========================================================================
    // 2026-10-27 — ***A RAZAO QUE MANDA NO ANEL: `0,70` -> `0,28`***
    // ===========================================================================
    // *O print `ANEL-todas-a-0-5.png` mostrou **um disco magenta cheio** —
    // *sem barras, sem anel, sem nada separado.*
    //
    // ***E a sonda das larguras provou que nao e' a contagem:***
    //
    //     n = 48 ... `21,58 px` de largura, passo `30,83`, tinta `49.086`
    //     n = 224 .. ` 4,62 px` de largura, passo ` 6,61`, tinta `49.294`
    //
    // **A razao `largura/passo` fica `0,70` em todas** — *o `passo` encolhe
    // junto com a largura. **E' ela que manda no desenho.***
    //
    // ---------------------------------------------------------------------
    // AS REFERENCIAS
    // ---------------------------------------------------------------------
    //     a imagem do operador ..... `3` a `5 px` num passo de `~15 px` -> **0,25**
    //     o `radial` deles ......... `unit/150` num 480 = `3,2 px`        -> **0,20**
    //     nos ...................... `21,58 / 30,83`                     -> **0,70**
    //
    // ***As duas apontam para `0,20` a `0,25`. Temos `0,70`.***
    //
    // ---------------------------------------------------------------------
    // PORQUE `0,70` FAZIA SENTIDO E DEIXOU DE FAZER
    // ---------------------------------------------------------------------
    // *O `0,70` vem do `barSpace 0.30` do swiftify — **num PAINEL
    // HORIZONTAL**.* *Numa fila de barras verticais, `70 %` deixa `30 %` de ar
    // entre elas.*
    //
    // ***Num ANEL, os halos das vizinhas tocam-se:***
    //
    //     `larguraFita` = `passo * 0,70`
    //     o halo ....... `larguraFita * 1,43` = **`passo`**
    //
    // *E o circulo inteiro fica preenchido.*
    //
    // > ### ***"Uma razao herdada de um painel nao serve num anel: *no painel
    // > ### o ar esta' ao lado, no anel o ar esta' ao lado E em volta."***
    //
    // *`0,28` fica entre as duas referencias:* com o halo a `1,43x` o brilho
    // chega a `0,40` do passo — **deixa ver o fundo entre as barras.**
    // =========================================================================
    const larguraBarra = Math.max(1.5, passo * 0.28);
  const comprimentoMaximo = m.amplitude * 9;
  const raioDaPonta = larguraBarra / 2;
  // =========================================================================
  // 2026-10-26 — ***O `meioEfetivo` MEDIA A BARRA A PARTIR DO SITIO ERRADO***
  // =========================================================================
  // ***Era:***
  //
  //     `raioDoCanvas - 3 - m.amplitude - m.espessura/2 - comprimentoMaximo - raioDaPonta`
  //
  // *Essa conta desconta o `comprimentoMaximo` **inteiro** do raio — e supõe,
  // portanto, que a barra nasce **no `meioEfetivo`** e cresce so' para fora.*
  //
  // ***Mas ela nasce no `pisoDoRaio`.*** *O `r0` do anel e'
  // `meioEfetivo + onda + espessura/2` (`:2330`), e o `pisoDoRaio` continua a
  // nao entrar nele — *e' o defeito que o proprio ficheiro ja' documenta em
  // `:1711`: «o `pisoDoRaio = 0,35` nao deslocava nada».*
  //
  // -------------------------------------------------------------------------
  // MEDIDO — *sonda `sondas/_o-comprimento-das-barras-ao-longo-do-tempo.mjs`*
  // -------------------------------------------------------------------------
  // *Num canvas de `410x410`, com o disco em `redondo` e som a tocar:*
  //
  //     `m.meio` ............... ** `201,05` **
  //     `m.amplitude` .......... ** `1,97` **
  //     `m.espessura` .......... ** `2,46` **
  //     `meioEfetivo` (antes) .. ** `182,2` **
  //     `comprimentoMaximo` .... ** `13,5` **
  //     *a barra mais alta parava em* ** `196,9` **  (de um raio de `205`)
  //
  // ***E a tinta, lida pixel a pixel, vivia entre `173,5` e `189,3`.***
  // *Confirmado: **o anel inteiro comprimido num colar de `15,8 px`.** A barra
  // percorria `13,5 px` de um curso de `130` — **`10%`**.*
  //
  // > ### ***"A conta media a barra do sitio onde ela NAO nasce. O tecto ficava
  // > ### `13 px` a' frente do `r0` — *e e' por isso que nenhuma mexida na
  // > ### `curva()` se via: o comprimento nunca podia crescer."***
  //
  // -------------------------------------------------------------------------
  // A CONTA CERTA: *o tecto mede do `r0`, e o `r0` sai do `pisoDoRaio`*
  // -------------------------------------------------------------------------
  // *O `desenhar` ja' calcula o tecto assim (`:1853`):*
  //
  //     `comprimentoMaximo = raioDoCanvas - 3 - raioDaPonta - meioEfetivo`
  //
  // *…e essa e' a formula simetrica: se a barra nasce no `pisoDoRaio *
  // meioEfetivo`, o `meioEfetivo` tem de ser tal que o `r0` **mais o tecto**
  // caiba na borda. Resolvendo para o `meioEfetivo`:*
  //
  //     `piso·M + amplitude + espessura/2 + (raio - 3 - raioDaPonta - piso·M) = raio - 3 - raioDaPonta`
  //
  // *O `piso·M` **cancela dos dois lados** — logo o `meioEfetivo` nao depende
  // dele, e o teto e' o mesmo que o `desenhar` ja' calcula.* **O que muda e' o
  // `r0`: ele passa a sair do piso, e o tecto passa a ser `raio - 3 - raioDaPonta
  // - piso·M` em vez de `raio - 3 - raioDaPonta - M`.**
  //
  // ***O que esta funcao tem de deixar de fazer e' descontar o
  // `comprimentoMaximo`*** — *porque quem o desconta agora e' o `desenhar`, e
  // desconta-o do `r0`. Descontá-lo aqui **duas vezes** e' que espremia o anel.*
  //
  //     `meioEfetivo` (agora) .. ** `199,0` **   ← *o meio do squiggle, menos a onda*
  //     `r0` da barra ......... ** `60,2` **     ← *o piso: `0,35 × 199 - 9,5`*
  //     `comprimentoMaximo` ... ** `135,3` **    ← *o curso inteiro, ate' a borda*
  //
  // > ### ***"E o halo continua a nascer fora das barras: o `r0` do halo e' a
  // > ### linha do squiggle, e o das barras comeca `139 px` por dentro dela."***
  //
  // -------------------------------------------------------------------------
  // *O `min(m.meio, ...)` fica: e' ele que mantem o anel dentro do canvas em
  // discos pequenos, onde `raioDoCanvas - 3 - raioDaPonta` aperta.*
  // =========================================================================
  //
  // ***E a conta mudou-se para o `geometriaDoAnel`, onde o `desenhar` e o
  // `desenharOHalo` tambem a leem.*** *Esta funcao fica — os testes citam-na
  // pelo nome, e ela continua a ser «o meio que cabe no canvas».*
  return geometriaDoAnel(largura, altura, n).meioEfetivo;
}
export const HALO = Object.freeze({
  offsets: Object.freeze([-2, -1, 0, 1, 2]),
  cobertura: Object.freeze([0.977, 0.841, 0.5, 0.159, 0.023]),
  // *O sigma numa unidade da espessura — *a linha tem 2*halfWidth no original.*
  sigmaDaEspessura: 1,
});

const CURVA = Object.freeze({
  /** *A largura da gaussiana, em fraccao do espaco entre bandas.* */
  // ===========================================================================
  // 2026-10-27 — de `0,85` para `1,05`: o meio do caminho entre o dente e o liso
  // ===========================================================================
  // ***MEDIDO com `o-anel-alternado-em-png.mjs`, que desenha o anel com um
  // sinal de pico em todas as bandas pares — *o pior caso para a suavizacao,
  // porque cada banda tem uma vizinha de sinal OPOSTO.***
  //
  //     `larguraDaBanda`   desvio   o que se ve'
  //     ** `0,85` **        `11,01`  uma **ENGRENAGEM** de 36 dentes
  //     ** `1,35` **         `1,09`  um **CIRCULO LISO** (*a ondulacao sumiu*)
  //
  // > ### ***"Exagerar na suavizacao nao resolve o dente — *apaga o sinal.***
  // > ### *As duas pontas estao erradas, e o meio e' onde as gaussianas ainda
  // > ### separam duas bandas vizinhas."***
  //
  // ---------------------------------------------------------------------
  // A CONTA DO VAZAMENTO, que e' o que decide
  // ---------------------------------------------------------------------
  // *Quanto de uma banda chega ao CENTRO da vizinha:* `exp(−(1/larg)²)`
  //
  //     larg=0,85 ..... 25,1 %   <- cada banda ainda se distingue
  //     larg=1,00 ..... 36,8 %
  //     ** larg=1,05 ..... 40,4 % **   <- ** o escolhido **
  //     larg=1,20 ..... 49,9 %   <- ja' e' meio caminho do empate
  //     larg=1,35 ..... 57,8 %   <- ** mais de metade: a vizinha GANHA**
  //
  // *A `1,35` a banda vizinha contribui mais do que a propria no seu centro —
  // *e com sinais opostos elas cancelam-se.* **Por isso o circulo ficou liso.**
  //
  // *A `1,05` o vazamento e' `40 %`:* ***a banda ainda manda no seu centro
  // (`60 %` contra `40 %`), e a transicao entre duas deixa de ser uma quina.***
  // ===========================================================================
  larguraDaBanda: 1.05,
  /** *A espessura da linha principal.* */
  espessura: 2.5,
  /** *As duas passadas do brilho: `[espessura, alfa]`.* */
  brilho: Object.freeze([[11, 0.12], [5, 0.3]]),
  /** *O raio do ponto de cada banda â€” *aceso e apagado.* */
  pontoAceso: 4.5,
  pontoApagado: 3,
  /** *Acima disto o ponto conta como aceso.* */
  limiarDoPonto: 0.05,
});

/**
 * **A soma de gaussianas** â€” *o nivel da curva numa posicao `0..1`.*
 *
 * ===========================================================================
 * E ELE E O CORACAO DA REFERENCIA â€” *`EqualizerCurve.qml`, a `level()`
 * ===========================================================================
 *     const distance = (position - band * spacing) / width
 *     total += values[band] * Math.exp(-distance * distance)
 *
 * ***Cada banda contribui com uma gaussiana centrada nela*** â€” *e a curva e a
 * **soma**.*
 *
 * > ### ***"E a largura `0.85` e o que faz as bandas **fundirem-se**: *com
 * > ### `1.0` elas tocavam-se, *e a curva ficava com bicos."***
 * ========================================================================
 *
 * @param {ArrayLike<number>} valores  `0..1` por banda
 * @param {number} posicao             `0..1` ao longo da largura
 */
export function nivelDaCurva(valores, posicao) {
  const n = valores.length;
  if (n < 2) return 0;
  const espaco = 1 / (n - 1);
  const largura = espaco * CURVA.larguraDaBanda;
  let total = 0;
  for (let b = 0; b < n; b++) {
    const distancia = (posicao - b * espaco) / largura;
    total += valores[b] * Math.exp(-distancia * distancia);
  }
  return total;
}

/** **Desenha a CURVA do equalizador** â€” *o estilo da imagem 9 do operador.* */
function desenharCurvaEmAnel(ctx, { alturas, largura, altura, cor, tocando, continuo, fase, batida = 0, forma = 'onda', ladoDoAro = null }) {
  // A capa (z-index 1) cobre o canvas por dentro: a curva horizontal ficava escondida.
  // Aqui a mesma soma de gaussianas (EqualizerCurve.qml) corre ao longo do anel, FORA da capa,
  // com distancia circular para o anel fechar sem emenda.
  const n = alturas.length;
  if (n < 2) return 0;
  const cx = largura / 2;
  const cy = altura / 2;
  const menor = Math.min(largura, altura);
  const raioCanvas = menor / 2;
  const raioCapa = ladoDoAro && ladoDoAro > 0
    ? Math.min(menor * 0.44, ladoDoAro / 2)
    : menor * 0.34;
  // 2026-10-27: o `meioEfetivo` agora sobe ate' perto da borda (as barras ganharam
  // o curso inteiro). A curva precisa de folga dos DOIS lados: fica no maximo a
  // meio caminho entre a capa e o `topo`, onde sempre teve espaco para a amplitude.
  let meio = Math.min(meioEfetivoDoAnel(largura, altura, n), (raioCapa + (raioCanvas - 8)) / 2);

  // =====================================================================
  // 2026-10-26 — *OS AROS BATEM (o `#1560`, a 3a peca)*
  // =====================================================================
  // ***O pedido literal do operador:***
  //
  // > ### ***"uma forma de melhorar (...) seria ao ter as batidas da musica
  // > ### os aros externos do modo onda circular batessem tambem, atualmente
  // > ### eles sao estaticos"***
  //
  // **E ele descreve o efeito com precisao:** *o aro nao deve RODAR mais
  // depressa — *deve INCHAR no instante da batida, e voltar.* *Um aro que
  // respira com o baixo.*
  //
  // ***E' a leitura do `SpectrumItem.cpp` deles:*** *no Swiftify nao ha'
  // deteccao de batida (o agente confirmou: so' existe em codigo de teste),
  // mas ha' um `loadingPulse` — *uma gaussiana que INCHA a faixa.* *A ideia
  // de «encher no ataque» e' deles; *o gatilho, agora, e' nosso.*
  //
  // `BATIDA_INCHA` = 6%: *o anel abre 6% do proprio raio e fecha.* *Mais do
  // que isto e o aro sai do canvas; *menos, e nao se ve' — *a mesma licao dos
  // `0,385 px` do halo, que se movia abaixo do limiar do olho.*
  // =====================================================================
  const BATIDA_INCHA = 0.06;
  // ***`oPico` e nao `pico`*** — *porque `pico` JA' EXISTE nesta funcao, e e'
  // outra coisa: e' o pico da CURVA (mais abaixo, `let pico = 0`), a escala
  // que normaliza as bandas. *Dois dados com o mesmo nome e' o `#301` ao
  // contrario — *e o `SyntaxError` apanhou-o antes de eu o medir.*
  const oPico = Math.max(0, Math.min(1, batida)) * (tocando ? 1 : 0);
  meio *= 1 + BATIDA_INCHA * oPico;

  const topo = raioCanvas - 8;
  const fora = Math.max(2, topo - meio);
  const dentro = Math.max(2, meio - raioCapa - 2);
  // =======================================================================
  // 2026-10-27 — ***A AMPLITUDE DO ANEL: era 9x a da referencia***
  // =======================================================================
  // ***MEDIDO com `o-anel-com-tres-sinais.mjs` e `o-anel-alternado-em-png.mjs`,
  // que desenham o MESMO anel com TRES sinais diferentes:***
  //
  //     sinal        picos   ondas   desvio
  //     graves          11       8     6,63
  //     alternado       18      36    11,01
  //     ruido           18      16     7,60
  //
  // **O desenho RESPONDE ao sinal** — *36 ondas com o alternado e' exactamente
  // 18 bandas alternadas × 2.* *A protuberancia que eu via no PNG do `graves`
  // nao era defeito: era um espectro de 11 picos.*
  //
  // ***Mas o PNG do `alternado` mostrou o outro lado:*** *uma **engrenagem**
  // de 36 dentes regulares.* *Funcionalmente certo, visualmente nao e' uma
  // curva.*
  //
  // ---------------------------------------------------------------------
  // A COMPARACAO COM O `SquiggleRing.qml` DELES — lida, nao suposta
  // ---------------------------------------------------------------------
  //     `amplitude: 2`       <- ** ±2 px **
  //     `thickness: 2.5`
  //     `wavelength: 16`
  //     `radius: min(w,h)/2 − amplitude − thickness/2 − 0.5`
  //     `waves: round(2π·radius / 16)` -> ** 93 ondas ** num anel de `480`
  //
  //         referencia .... ±2 px   ·  93 ondas
  //         nos ........... ±18 px  ·  36 bandas
  //
  // > ### ***"A amplitude e' NOVE vezes maior e as ondas sao metade.***
  // > ### *Um fio que ondula `±2 px` num raio de `236` e' elegante; um que
  // > ### ondula `±18` e' um dente de engrenagem."***
  //
  // ---------------------------------------------------------------------
  // A CURA — e ela NAO e' copiar os `2 px`
  // ---------------------------------------------------------------------
  // *A amplitude deles e' pequena porque o fio deles e' **decorativo**: ondula
  // so' para se ver que mexe.* **O nosso anel e' a CURVA DO EQUALIZADOR —
  // *tem de mostrar o nivel das bandas.*** *A `±2 px` o sinal nao se le'.*
  //
  // **O que se copia e' a PROPORCAO, e nao o numero:** *a amplitude passa a ser
  // uma fraccao do curso disponivel, com um TECTO — *para o anel ser uma curva
  // e nao uma engrenagem.*
  //
  //     `ampBruta` .... o `min(fora, dentro)` (= `17,7 px` aqui)
  //     `amp` ......... `min(ampBruta, meio * 0,045)`  -> ** `9,7 px` **
  //
  // *`4,5 %` do raio:* *um anel de `216` ondula `±9,7` — *cinco vezes mais que
  // a referencia (que nao mostra sinal) e metade do que tinhamos (que mostrava
  // dentes).*
  //
  // ***E a suavizacao entre bandas sobe junto:*** *`larguraDaBanda` de `0,85`
  // para `1,35` — *as gaussianas passam a sobrepor-se a serio, e a silhueta
  // deixa de ter quinas.* *A `1,35` cada gaussiana cobre `±(1,35/36)·0,833 =
  // ±3,1 %` da volta, *contra os `±2,4 %` de antes — *e o vale entre duas
  // bandas vizinhas deixa de ser um dente.*
  // =======================================================================
  const ampBruta = Math.min(fora, dentro);
  const TECTO_DA_AMPLITUDE = 0.045;
  const amp = Math.min(ampBruta, meio * TECTO_DA_AMPLITUDE);

  const valores = [];
  for (let i = 0; i < n; i++) {
    const g = amostrarBandaRadialSimetrica(alturas, i, n) * (tocando ? 1 : 0.35);
    valores.push((g - 0.5) * 2);
  }
  const espaco = 1 / n;
  const larg = espaco * CURVA.larguraDaBanda;
  const nivel = (p) => {
    let total = 0;
    for (let b = 0; b < n; b++) {
      let d = p - b * espaco;
      d -= Math.round(d);
      total += valores[b] * Math.exp(-((d / larg) ** 2));
    }
    return total;
  };
  let pico = 0;
  for (let p = 0; p <= 1.0001; p += 0.01) pico = Math.max(pico, Math.abs(nivel(p)));
  const escala = Math.max(0.35, pico);
  const raio = (p) => {
    const t = nivel(p) / escala;
    return continuo
      ? (meio - amp) + ((t + 1) / 2) * (topo - (meio - amp))
      : meio + t * amp;
  };
  const ang = (p) => p * 2 * Math.PI + (fase || 0) - Math.PI / 2;

  const passos = Math.max(180, Math.min(720, Math.round(2 * Math.PI * meio)));
  const tracar = () => {
    ctx.beginPath();
    for (let s = 0; s <= passos; s++) {
      const p = s / passos;
      const r = raio(p);
      const x = cx + r * Math.cos(ang(p));
      const y = cy + r * Math.sin(ang(p));
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  // 1. a linha de referencia, tracejada (o meio do EqualizerCurve), agora um circulo
  // =======================================================================
  // 2026-10-27 — ***A LINHA DE BASE DEIXA DE SER BRANCA***
  // =======================================================================
  // ***MEDIDO com a sonda `quanto-branco-ainda-resta.mjs`, que desenha com o
  // `--brand` em MAGENTA PURO (`#ff00ff`) e conta os pixels brancos:***
  //
  //     combinacao              tinta   branco
  //     curva|onda|espelhado    15743      396
  //     curva|onda|continuo     15810      372
  //     curva|barras|espelhado  30999      182
  //     *(todas as outras) ............      0*
  //
  // **Os `396` sao esta linha** — *um tracejado de `1 px` a `rgba(255,255,255,.3)`
  // ao longo de todo o anel.*
  //
  // *O manual V3 §2.4:*
  //
  //     «o visualizador deve herdar as cores do tema»
  //     «nada de cores fixas desconectadas do tema»
  //
  // **E o defeito e' menor do que parece, mas e' real:** *branco a `30 %`
  // num tema de cor quente le'-se como um eixo CINZENTO por cima de um desenho
  // colorido — *dois desenhos que nao combinam.*
  //
  // ***A guarda e' o `comAlfa` desta funcao*** *— *ele ja' converte hex e rgb,
  // e ja' cai no branco quando nao consegue.* *Trazer a cor para ca' reusa a
  // mesma regra em vez de escrever uma segunda.*
  //
  // > ### ***"Uma linha de eixo e' do EIXO, e nao do desenho: *ela e' neutra
  // > ### porque nao esta' a dizer nada — *e nao porque o branco estava a mao."***
  // =======================================================================
  // =======================================================================
  // 2026-10-27 — ***O RIPPLE DO `curva|onda`***
  // =======================================================================
  // *Os aneis nascem no disco, viajam para fora e desvanecem — *um por batida.*
  //
  //     *a batida ......... cria um anel quando o `batida` passa do `LIMIAR`*
  //     *o raio ........... `raioCapa + idade * VELOCIDADE`*
  //     *o alfa ........... `1 - idade / VIDA`*
  //
  // ***E ficam ATRAS do anel do espectro*** — *desenhados antes, para o
  // `curva` continuar a ser o desenho principal e o ripple o acompanhamento.*
  // =======================================================================
  if (tocando) {
    const agora = (typeof performance !== 'undefined' && performance.now)
      ? performance.now()
      : Date.now();
    // *o golpe: um anel por subida acima do limiar, e nao um por quadro*
    const golpe = Math.max(0, Math.min(1, batida));
    if (golpe > RIPPLE.LIMIAR && ultimoGolpeDoRipple <= RIPPLE.LIMIAR) {
      aneisDoRipple.push({ nascido: agora });
      while (aneisDoRipple.length > RIPPLE.MAXIMO) aneisDoRipple.shift();
    }
    ultimoGolpeDoRipple = golpe;
    // *e os que ja' morreram saem*
    aneisDoRipple = aneisDoRipple.filter((anel) => agora - anel.nascido < RIPPLE.VIDA_MS);
    if (aneisDoRipple.length) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const anel of aneisDoRipple) {
        const idade = (agora - anel.nascido) / RIPPLE.VIDA_MS;
        // =================================================================
        // ***NASCE DENTRO DO ESPECTRO, E ATRAVESSA-O.***
        // =================================================================
        // *MEDIDO no print (`RIPPLE-curva-onda.png`): os aneis ficavam **por
        // fora** da faixa do espectro — *`203..235` contra o anel a `~176`.*
        //
        // *A causa: o `curva|onda` poe o `meio` a `(raioCapa + topo) / 2`, e o
        // `raioCapa` (`194,5`) e' o INICIO do espectro, nao o centro.*
        //
        // *Na referencia, os aneis **nascem na capa e atravessam o desenho**.*
        // *Logo o ponto de partida e' mais perto — `0,82 x raioCapa` —, e o
        // anel atravessa a faixa do espectro em vez de ficar por fora.*
        // =================================================================
        const r = raioCapa * 0.82 + 6 + (idade * RIPPLE.VELOCIDADE * RIPPLE.VIDA_MS) / 1000;
        // *só enquanto cabe no canvas*
        if (r > raioCanvas - 2) continue;
        const alfa = Math.max(0, 1 - idade);
        ctx.globalAlpha = alfa * 0.42;
        ctx.strokeStyle = cor;
        ctx.lineWidth = Math.max(1.2, 2.6 * (1 - idade * 0.5));
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.save();
  ctx.strokeStyle = comAlfa(cor, 0.3);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let s = 0; s <= 96; s++) {
    const a = (s / 96) * 2 * Math.PI;
    const x = cx + meio * Math.cos(a);
    const y = cy + meio * Math.sin(a);
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // 2. o preenchimento suave
  // =======================================================================
  // 2026-10-27 — ***O PREENCHIMENTO DO ANEL SAI: era 81 % do desenho***
  // =======================================================================
  // ***MEDIDO com a sonda `quanto-cada-peca-do-anel-pinta.mjs`, que le' o
  // canvas entre cada operacao e mede o que AQUELA peca acrescentou:***
  //
  //     etapa                          delta     % do total
  //     linha de base tracejada        +  542        2 %
  //     ***preenchimento alpha=0.30    +21355       81 %***
  //     brilho 11 px @ 0.12            +  721        3 %
  //     brilho  5 px @ 0.30            + 3337       13 %
  //     linha principal 2.5 px         +    0        0 %   <- cai sobre o brilho
  //     os 36 pontos                   +  389      1,5 %
  //
  // > ### ***"O `curva|onda` nao e' uma curva: e' uma AREA preenchida entre
  // > ### dois circulos. *O preenchimento pinta a faixa inteira de `35 px`
  // > ### a 30 % de opacidade."***
  //
  // *E o manual V3 diz duas coisas que se juntam:*
  //
  //     «a curva nao pode parecer um simples risco solto»   <- a favor da massa
  //     «No maximo: 1 contorno · 1 camada de efeito · 1 halo»  <- contra a massa AQUI
  //
  // **A distincao e' o que o desenho E':**
  //
  //     `curva|barras`   uma MONTANHA num painel retangular
  //                      -> *o preenchimento sob a linha E' o volume do som*
  //     `curva|onda`     um FIO ao longo de um anel
  //                      -> *o preenchimento entre dois circulos nao e' volume:
  //                         e' a diferenca entre raio interno e externo*
  //
  // -----------------------------------------------------------------------
  // E O `SquiggleRing.qml` DELES CONFIRMA — *lido, nao suposto*
  // -----------------------------------------------------------------------
  //     `property real thickness: 2.5`
  //     `property real amplitude: 2`        <- ** 2 px, nao 35 **
  //     `property real wavelength: 16`
  //     `property real radius: min(w,h)/2 - amplitude - thickness/2 - 0.5`
  //                                         <- *o fio esta' NA BORDA*
  //
  // ***O anel deles e' um FIO de `2,5 px` que ondula `±2 px` — *nao uma faixa
  // preenchida.*** *«with no shapes it is a plain ring»: um aro, e nao um
  // sector.*
  //
  // **Logo o preenchimento sai do `curva|onda` e fica no `curva|barras`** —
  // *onde ele pinta a montanha, que e' o que o manual pede.*
  //
  // *O `curva|onda` passa a ser: base tracejada (fina, marca o eixo) + os dois
  // brihos + o fio + os pontos.* *Sem a faixa.*
  // =======================================================================
  // =======================================================================
  // 2026-10-27 — ***A MEMBRANA JA' ESTAVA ESCRITA, E NUNCA CORREU***
  // =======================================================================
  // *O operador pediu uma melhoria para o `curva|barras`:*
  //
  // > ### ***«agora uma melhoria pra forma de barras, eu nao consigo pensar,
  // > ### vc pode pensar ai e achar algo legal»***
  //
  // *E a resposta estava AQUI, desligada por uma constante:*
  //
  //     `const preencheAFaixa = false;`     <- *linha 936*
  //
  // ***O preenchimento entre a curva e a base ja' existe (L938-951) — *um
  // `fill('evenodd')` entre o contorno do espectro e o círculo da base.***
  //
  // *A referencia e' o `Graph` do `audioMotion` com o `mirror` do
  // `AudioVisualKit`: **a curva com area** — *e nao as duas montanhas
  // horizontais, que a capa corta a meio (`31,3 %` de tinta escondida).*
  //
  // *Logo o `curva|barras` passa a ser **o mesmo anel do `onda`, com a
  // membrana preenchida** — *uma forma, circular, onde a capa fica no centro e
  // nada e' tapado.*
  // =======================================================================
  const preencheAFaixa = false;
  const base = continuo ? meio - amp : meio;
  if (preencheAFaixa) {
    tracar();
    for (let s = 0; s <= 96; s++) {
      const a = (s / 96) * 2 * Math.PI;
      const x = cx + base * Math.cos(a);
      const y = cy + base * Math.sin(a);
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = cor;
    ctx.fill('evenodd');
  }

  // 3. o brilho: duas passadas largas e fracas, so com som (nao uma sombra)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // =====================================================================
  // 2026-10-27 - ***O ANEL DO `curva` GANHA PERFIL***
  // =====================================================================
  // *O `curva|onda` e' o SEXTO e ultimo modo, e nao passa nem pelo `desenhar`
  // nem pelo `desenharCurvaAgora`:* **vai pelo `desenharCurvaEmAnel`.**
  //
  //     L2132  `strokeStyle = cor`  .. *o `squiggle`*        — corrigido
  //     L2590  `strokeStyle = cor`  .. *a onda do painel*    — corrigido
  //     L1188  `strokeStyle = cor`  .. *a linha do `curva`*  — corrigido
  //     L825   `strokeStyle = cor`  .. *o anel do `curva`*   — **este**
  //
  // > ### ***"Tres `strokeStyle` no mesmo ficheiro, em tres funcoes
  // > ### diferentes, e eu a corrigi-los um a um — *quando o certo era
  // > ### procurar todos de uma vez."***
  // > ### *Decima primeira variante do `#301`.*
  //
  // ***E' um RADIAL, e nao um vertical:*** *o `curva|onda` e' um anel, logo o
  // perfil corre do centro para fora — *a mesma ideia do perfil das barras,
  // que corre ao longo do raio.*
  //
  // *A base (por dentro) escura, a borda (por fora) cheia.*
  //
  // *E este `strokeStyle` serve **o brilho e a linha principal*** (L830 e
  // L837) — *um perfil aqui pinta os dois.*
  // =====================================================================
  let pincelDoAnelDaCurva = cor;
  if (typeof ctx.createRadialGradient === 'function') {
    const porDentro = Math.max(0, meio - amp);
    const porFora = Math.max(porDentro + 1, meio + amp);
    const perfilDoAnel = ctx.createRadialGradient(cx, cy, porDentro, cx, cy, porFora);
    perfilDoAnel.addColorStop(0, escurecer(cor, 0.55));
    perfilDoAnel.addColorStop(1, cor);
    pincelDoAnelDaCurva = perfilDoAnel;
  }
  ctx.strokeStyle = pincelDoAnelDaCurva;
  if (tocando) {
    for (const [espessura, alfa] of CURVA.brilho) {
      ctx.globalAlpha = alfa;
      ctx.lineWidth = espessura;
      tracar();
      ctx.stroke();
    }
  }
  // 4. a linha principal
  ctx.globalAlpha = 1;
  ctx.lineWidth = CURVA.espessura;
  tracar();
  ctx.stroke();

  // 5. um ponto por banda
  ctx.fillStyle = cor;
  for (let b = 0; b < n; b++) {
    const p = b * espaco;
    const r = raio(p);
    const rr = Math.abs(valores[b]) > CURVA.limiarDoPonto ? CURVA.pontoAceso : CURVA.pontoApagado;
    ctx.beginPath();
    ctx.arc(cx + r * Math.cos(ang(p)), cy + r * Math.sin(ang(p)), rr, 0, 2 * Math.PI);
    ctx.fill();
  }
  return passos;
}

// ===========================================================================
// 2026-10-27 — ***O `curva|barras` VIRA UM ARCO COM REFLEXO***
// ===========================================================================
// *O operador: «agora uma melhoria pra forma de barras, eu nao consigo pensar,
// vc pode pensar ai e achar algo legal na internet».*
//
// *E o problema do desenho actual, medido:*
//
//     `curva|barras` ... **`9.234 px`**, e **`2.892` (31,3 %) debaixo da capa**
//
// *Sao **DUAS montanhas** com um vale no meio — *e a capa tapa exactamente o vale,
// que e' onde as bandas medias vivem.*
//
// ---------------------------------------------------------------------------
// A REFERENCIA
// ---------------------------------------------------------------------------
// *O `Bars` do `audioMotion` com desvio RADIAL — *as barras crescem para FORA
// de um centro, em arco* — e o `mirror`/`reflection` do `AudioVisualKit`, que
// repete o desenho espelhado por baixo.*
//
//     *a capa fica DENTRO do arco, e nada e' tapado*
//     *a forma le^-se como UMA coisa, e nao como duas montanhas*
//
// ---------------------------------------------------------------------------
// O DESENHO
// ---------------------------------------------------------------------------
//     o arco de cima ... de `-180deg` a `0deg`, com as barras a crescer PARA FORA
//     o reflexo ........ o mesmo arco espelhado em baixo, a `35 %` de opacidade
// ===========================================================================
function desenharCurvaEmArco(ctx, { alturas, largura, altura, cor, tocando, batida = 0, fase = 0, ladoDoAro = null }) {
  const n = alturas.length;
  if (n < 2) return 0;
  const cx = largura / 2;
  const cy = altura / 2;
  const menor = Math.min(largura, altura);
  const raioDoCanvas = menor / 2;
  // *o raio onde as barras NASCEM: a' volta da capa*
  const raioDaCapa = (ladoDoAro && ladoDoAro > 0
    ? Math.min(menor * 0.44, ladoDoAro / 2)
    : menor * 0.34) + 4;
  const curso = Math.max(8, raioDoCanvas - 6 - raioDaCapa);
  const espaco = Math.PI / Math.max(1, n - 1);
  // =========================================================================
  // ***A LARGURA DA BARRA — E O BRILHO QUE NAO CABE.***
  // =========================================================================
  // *MEDIDO (`o-arco-em-png.mjs`): o primeiro arco saiu como **um anel com
  // serrilha**, e nao como barras — `288` traços em `34408 px`, com as barras
  // todas a tocar-se.*
  //
  // *A causa: `larguraDaBarra x 3,6` (o maior fator do `BRILHO_DAS_BARRAS`)
  // dava `25 px` num passo de `13`.* ***O brilho de uma barra cobria a vizinha.***
  //
  // *Num ANEL de `48` barras isso e' propositado — elas tocam-se e o brilho
  // soma. **Num ARCO com espaco entre barras, o brilho tem de caber.***
  //
  //     o passo ......... `espaco x raioDaCapa` = `13,0 px`
  //     a barra ......... `55 %` disso = `7,1 px`
  //     o brilho ........ `7,1 x 1,45` = `10,3 px`  <- *cabe nos `13`*
  //
  // *Logo o arco usa o **segundo** fator (`1,45`), e nao o `3,6`.*
  // =========================================================================
  const larguraDaBarra = Math.max(2, (espaco * raioDaCapa) * 0.55);
  const BRILHO_DO_ARCO = Object.freeze([[1.45, 0.55]]);
  // *o golpe: as barras crescem `18 %` e o arco abre com a batida*
  const golpe = Math.max(0, Math.min(1, batida));
  const cursoComGolpe = curso * (1 + 0.18 * golpe);

  let tracos = 0;
  for (const [lado, opacidade] of [[1, 1], [-1, 0.35]]) {
    ctx.save();
    for (let i = 0; i < n; i++) {
      // *o angulo: `0` a esquerda, `PI` a direita — *o semicirculo de cima*
      const a = Math.PI + i * espaco + (fase || 0);
      const nivel = Math.max(0, Math.min(1, alturas[i])) * (tocando ? 1 : 0.3);
      const comprimento = Math.max(larguraDaBarra, nivel * cursoComGolpe);
      const interno = raioDaCapa;
      const externo = raioDaCapa + comprimento;
      const cos = Math.cos(a);
      const sen = Math.sin(a) * lado;
      const x1 = cx + interno * cos;
      const y1 = cy + interno * sen;
      const x2 = cx + externo * cos;
      const y2 = cy + externo * sen;
      // *o gradiente ao longo da barra: a base a `55 %` de luz, a ponta cheia*
      let pincel = cor;
      if (typeof ctx.createLinearGradient === 'function') {
        const g = ctx.createLinearGradient(x1, y1, x2, y2);
        g.addColorStop(0, escurecer(cor, 0.55));
        g.addColorStop(1, cor);
        pincel = g;
      }
      ctx.globalAlpha = opacidade * (0.65 + 0.35 * golpe);
      ctx.strokeStyle = pincel;
      ctx.lineCap = 'round';
      ctx.lineWidth = larguraDaBarra;
      // *o brilho na volta — *UMA passada, e nao as duas do anel:*
      // *num arco com espaco entre barras, o `3,6x` cobre a vizinha.*
      for (const [fator, alfa] of BRILHO_DO_ARCO) {
        ctx.globalAlpha = opacidade * alfa * (0.85 + 0.15 * golpe);
        ctx.lineWidth = larguraDaBarra * fator;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        tracos++;
      }
      ctx.globalAlpha = opacidade * (0.75 + 0.25 * golpe);
      ctx.lineWidth = larguraDaBarra;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      tracos++;
    }
    ctx.restore();
  }
  return tracos;
}

function desenharCurva(ctx, alturas, largura, altura, cor, tocando, continuo = false) {  const n = alturas.length;
  if (n < 2) return 0;

  // =========================================================================
  // 2026-10-25 — A CURVA ATRAVESSAVA O DISCO. AGORA E' CORTADA POR ELE.
  // =========================================================================
  // ***O operador:*** *«e tambem se atentar ao titulo da musica que as vezes esta
  // sendo coberta pelo efeito e isso nao pode».*
  //
  // ***E o print mostrou a linha do `curva` a atravessar a capa na diagonal.***
  // *O `desenharCurva` desenha de `x: 0` a `x: largura`, no canvas **inteiro** —
  // e na vitrine o canvas e' o **anel em volta do disco**, nao um painel.*
  //
  // > ### ***"O `EqualizerCurve.qml` deles vive num PAINEL RECTANGULAR. Eu o pus
  // > ### num ANEL — e uma curva horizontal num anel atravessa o disco."***
  //
  // **Agora, quando a capa e' um disco, a curva e' **cortada** pelo mesmo
  // `caminhoDaCapa` que o `clip-path` do CSS usa** — *o `ArtworkImage.qml:88`
  // deles: «a ring visualizer is **cut along it**».*
  //
  // *E a guarda `typeof Path2D` mantem os testes a funcionar, porque o `ctx`
  // falso nao tem `clip`.*
  // =========================================================================
  const cortado = typeof Path2D === 'function' && typeof ctx?.clip === 'function';
  if (cortado) {
    const { path } = caminhoDaCapa(largura, altura, 0);
    ctx.save();
    ctx.clip(new Path2D(path));
  }
  try {
    const desenhado = desenharCurvaAgora(ctx, alturas, largura, altura, cor, tocando, n, continuo);
    return desenhado;
  } finally {
    if (cortado) ctx.restore();
  }
}

/** **O corpo da curva** — *separado para o `clip` ter um `finally` que o fecha.* */
function desenharCurvaAgora(ctx, alturas, largura, altura, cor, tocando, n, continuo = false) {
  // **O ganho de cada banda, centrado no zero** - *como no `VerticalFader`.*
  const valores = [];
  for (let i = 0; i < n; i++) {
    const g = amostrarBandaRadialSimetrica(alturas, i, n) * (tocando ? 1 : 0.35);
    valores.push((g - 0.5) * 2);
  }

  const meioY = altura / 2;
  const alcance = altura / 2 - 8;
  // **E o pico manda na escala** - *senao a curva sairia sempre colada ao meio.*
  let pico = 0;
  for (let p = 0; p <= 1.0001; p += 0.02) {
    pico = Math.max(pico, Math.abs(nivelDaCurva(valores, p)));
  }
  const escala = Math.max(0.35, pico);
  // =======================================================================
  // 2026-10-26 — ***`CONTINUO` E `ESPELHADO` — *e a diferenca e' ONDE CAI A BASE***
  // =======================================================================
  // ***O defeito, medido nesta funcao:*** *ela **nao aceitava `continuo`** —
  // *o parametro nao existia na assinatura.*
  //
  // *Logo, com a preferencia em `continuo` e o estilo em `curva` + `barras`, a
  // pessoa pedia **montanhas** e recebia **montanhas espelhadas** — *sempre, sem
  // maneira de escolher.*
  //
  // *A prova de que era involuntario:* *o `desenharCurvaEmAnel` — a curva do
  // **mesmo estilo**, na `forma` `onda` — aceita `continuo` desde que nasceu.*
  // ***O painel e' que ficou para tras.***
  //
  // -----------------------------------------------------------------------
  // AS DUAS FORMAS, no eixo vertical
  // -----------------------------------------------------------------------
  // *O `t` e' o nivel da banda, ja' normalizado em `-1..+1`.*
  //
  //     `espelhado` .... `meioY - t * alcance`
  //         *a curva sobe ACIMA e desce ABAIXO da linha do meio, simetrica.
  //         O preenchimento ESTREITA nas cristas e ALARGA nos vales — *e por
  //         isso as duas copias parecem uma so.'*
  //
  //     `continuo` ..... `baseY - ((t + 1) / 2) * (baseY - topoY)`
  //         *a curva nasce do PISO e sobe. E' a montanha «de verdade»: uma
  //         silhueta, e nao um reflexo — *e olha-se para ela como se olha para
  //         um relevo.*
  //
  // **E a `base` do preenchimento segue a mesma escolha:** *no `espelhado` ela
  // e' a linha do meio; no `continuo`, o piso.* *Se ficasse sempre no meio, o
  // `continuo` deixaria uma faixa vazia entre a curva e o chao.*
  //
  // ***E' a mesma leitura do `base = continuo ? meio - amp : meio` do anel***
  // *(linha 338) — *e foi de proposito que ficou escrita da mesma maneira nos
  // dois sitios: um so' significado para a palavra.*
  // =======================================================================
  // =======================================================================
  // 2026-10-27 — A FOLGA DO TOPO: MEDIDA, E NAO MUDADA
  // =======================================================================
  // *Suspeitei que o cume encostasse na borda: a sonda
  // `de-onde-vem-a-tinta-no-chao.mjs` da' `y = 9,4` num canvas de `480`.*
  //
  // **Medido, e o `8` esta' certo:**
  //
  //     `topoY` ................... `8`
  //     o cume .................... `9,4`   (*o `1,4` e' antialiasing*)
  //     o brilho (`11 px`) estende .. `5,5` acima da linha
  //     -> o brilho chega a ........ `3,9`  ** dentro do canvas **
  //
  // > ### ***"Um cume a `9,4 px` da borda parecia cortado. *Nao esta': o que
  // > ### sobe acima dele e' o brilho, e o brilho cabe."***
  //
  // *Tentei trocar o `8` por uma folga derivada da espessura do brilho
  // (`max(8, 11/2 + 2) = 8`) — *e o resultado foi **o mesmo numero**.*
  //
  // > ### ***"Quando a «correcao» da' o mesmo valor que ja' estava la', o
  // > ### defeito nao era o valor."***
  //
  // *Fica `8`, e fica escrito que foi medido.*
  // =======================================================================
  const topoY = 8;
  const baseY = altura - 8;
  const y = (posicao) => {
    const t = nivelDaCurva(valores, posicao) / escala;
    if (continuo) {
      // *`t >= -1` sempre, logo isto vive em `topoY..baseY`, sem guarda extra.*
      const bruto = (t + 1) / 2;
      return baseY - Math.max(0, Math.min(1, bruto)) * (baseY - topoY);
    }
    return meioY - t * alcance;
  };
  const yDaBase = continuo ? baseY : meioY;

  // =======================================================================
  // 2026-10-27 — ***A LINHA DE BASE TRACEJADA ERA O SERRILHADO***
  // =======================================================================
  // ***MEDIDO em `curva|barras|continuo`, com a sonda
  // `de-onde-vem-a-tinta-no-chao.mjs` — que separa as operacoes por `fill` e
  // `stroke` e mede a caixa de cada uma:***
  //
  //     stroke  x 0..480  y 472..472  lw=1   <- A LINHA DE BASE, no chao
  //     fill    x 0..480  y 9.4..472         <- o preenchimento (certo)
  //     stroke  x 0..480  y 9.4..422         <- a curva
  //
  // *E lido no PNG, coluna a coluna:*
  //
  //     a base da tinta e' `y = 384` ... e salta para `472`
  //     em `x = 210, 240, 260, 280`
  //
  // > ### ***"Achei que o serrilhado era a CURVA. Era o `setLineDash([3,4])`
  // > ### DA LINHA DE BASE — *os `4 px` de vao sao os dentes."***
  //
  // *`lw = 1` num canvas de `480` faz um tracejado de `3 px` de tinta e `4 px`
  // de nada — *e isso, repetido ao longo de `480 px`, le'-se como uma serra.*
  //
  // -----------------------------------------------------------------------
  // E O SEGUNDO DEFEITO: A LINHA NAO E' DECORATIVA
  // -----------------------------------------------------------------------
  // *Ela marca o EIXO — *e num desenho preenchido ate' a base o eixo e' a
  // **aresta** do preenchimento.* ***Desenhar um tracejado por cima duma aresta
  // e' desenhar dois desenhos a competir.***
  //
  //     `espelhado` ... o eixo e' o MEIO, e a curva o atravessa
  //                     -> *a linha AINDA tem funcao: mostra onde e' o zero*
  //     `continuo` .... o eixo e' a BASE do preenchimento
  //                     -> *a linha e' a propria aresta: nao acrescenta nada*
  //
  // **Logo: continua tracejada no `espelhado`, e desaparece no `continuo`.**
  // *E' o «menos elementos, mais intencao» do manual V3 §4.2:*
  //
  //     «No maximo: 1 contorno principal · 1 camada de efeito · 1 halo opcional»
  //
  // *Uma linha tracejada por cima da aresta do preenchimento e' um quarto
  // elemento — *e o que ela desenha e' ruido.*
  // =======================================================================
  if (!continuo) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    // 2026-10-27 — *a cor do TEMA, e nao o branco fixo* (o mesmo que a linha
    // de base do anel: `comAlfa(cor, 0.3)`). *Medido: estes eram os `182 px`
    // brancos do `curva|barras|espelhado`.*
    ctx.strokeStyle = comAlfa(cor, 0.3);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, yDaBase);
    ctx.lineTo(largura, yDaBase);
    ctx.stroke();
    ctx.restore();
  }

  // =======================================================================
  // 2026-10-27 — ***A CURVA DEIXA DE SER UMA POLIGONAL: Catmull-Rom***
  // =======================================================================
  // ***MEDIDO na imagem: `curva|barras|continuo` tem a silhueta em
  // ESCADINHA.*** *As bordas sao `lineTo` entre pontos distantes, e o olho le'
  // os vertices.*
  //
  // *Era:*
  //
  //     `for (s = 0; s <= passos; s++) lineTo(p*largura, y(p))`
  //
  // *Com `passos = largura/2`, sao `240` pontos num canvas de `480` — *um a
  // cada `2 px`.* **A densidade nao era o problema: o problema era a RETA.**
  // *Um segmento de `2 px` entre dois niveis diferentes da' um degrau, e `240`
  // degraus seguidos dao uma escada.*
  //
  // ---------------------------------------------------------------------
  // A CURA — Catmull-Rom, que e' o que as referencias usam
  // ---------------------------------------------------------------------
  // ***O `swiftify` (`SpectrumItem.cpp`) e o `audioMotion` desenham a curva
  //
  // *Catmull-Rom passa EXACTAMENTE pelos pontos dados* (*ao contrario de uma
  // Bezier comum, que so' os aproxima*) — *e e' isso que aqui se quer: a curva
  // tem de continuar a passar por cada nivel medido, so' que sem os vertices.*
  //
  // *A conversao de Catmull-Rom para Bezier cubica e' uma formula fechada:*
  //
  //     `c1 = p1 + (p2 − p0) / 6`
  //     `c2 = p2 − (p3 − p1) / 6`
  //
  // *Traduzida para o canvas: `bezierCurveTo(c1x, c1y, c2x, c2y, p2x, p2y)`.*
  //
  // **E o `n` da amostragem desce:** *com a curva suavizada, `1 ponto a cada
  // 8 px` ja' da' uma silhueta lisa — *e um quarto dos `bezierCurveTo`.*
  // =======================================================================
  const passosDaCurva = Math.max(Math.floor(largura / 8), 16);
  // *Os pontos medidos, UMA vez — a curva e o preenchimento usam os mesmos.*
  const pontosDaCurva = [];
  for (let s = 0; s <= passosDaCurva; s++) {
    const p = s / passosDaCurva;
    pontosDaCurva.push({ x: p * largura, y: y(p) });
  }
  const tracar = () => {
    ctx.beginPath();
    const pt = pontosDaCurva;
    ctx.moveTo(pt[0].x, pt[0].y);
    // *O `addPath`/`bezierCurveTo` so' existe num ctx real; o falso dos testes
    // tem `lineTo`. A guarda mantem os testes a correr.*
    if (typeof ctx.bezierCurveTo !== 'function') {
      for (let s = 1; s < pt.length; s++) ctx.lineTo(pt[s].x, pt[s].y);
      return;
    }
    for (let s = 0; s < pt.length - 1; s++) {
      // *Os vizinhos, com as pontas a repetirem-se (Catmull-Rom pede `p0..p3`).*
      const p0 = pt[s === 0 ? 0 : s - 1];
      const p1 = pt[s];
      const p2 = pt[s + 1];
      const p3 = pt[s + 2 < pt.length ? s + 2 : pt.length - 1];
      ctx.bezierCurveTo(
        p1.x + (p2.x - p0.x) / 6,
        p1.y + (p2.y - p0.y) / 6,
        p2.x - (p3.x - p1.x) / 6,
        p2.y - (p3.y - p1.y) / 6,
        p2.x, p2.y,
      );
    }
  };

  // **O preenchimento suave, do `.34` ao `.02`** - *e ele fecha na BASE.*
  // *A base e' o `yDaBase`: a linha do meio no `espelhado`, o piso no
  // `continuo`.* *Era `meioY` escrito a mao nos dois `lineTo` — *e no
  // `continuo` isso deixava uma faixa morta entre a montanha e o chao.*
  tracar();
  ctx.lineTo(largura, yDaBase);
  ctx.lineTo(0, yDaBase);
  ctx.closePath();
  if (typeof ctx.createLinearGradient === 'function') {
    // =====================================================================
    // 2026-10-25 — O BRANCO FIXO TROCADO PELA COR DO TEMA
    // =====================================================================
    // ***O print `quadrado-curva-barras.png` mostrou o `curva` **escuro e
    // quase invisivel**.*** *E a causa estava aqui: **tres quartos do desenho
    // eram `rgba(255,255,255,…)`** — branco translucido — **sobre a vitrine
    // escura** (`#0b0b0f`).*
    //
    //     a linha de base ....... `rgba(255,255,255,.3)`
    //     o preenchimento ....... `rgba(255,255,255,.34 -> .02)`
    //     o realce .............. `rgba(255,255,255,.12)`
    //
    // > ### ***"O `curva` nao estava invisivel por falta de tamanho: estava
    // > ### invisivel por ser BRANCO A 30% num fundo preto."***
    //
    // **A cor passa a ser a do TEMA** (`cor`, *que vem da capa ou do `--brand`*),
    // com os mesmos alfas — *e so' no `curva`, porque e' o unico que tinha hex
    // fixo. O `normal` e o `circular` ja' usavam `cor`.*
    //
    // *Se a `cor` nao for um hex/rgb legivel, cai para o branco de antes — a
    // guarda evita um gradiente invalido.*
    // =====================================================================
    // =====================================================================
    // 2026-10-26 — ***O GRADIENTE SEGUE A FORMA, E NAO O CANVAS***
    // =====================================================================
    // ***MEDIDO na sonda `as-duas-formas-da-curva.mjs`:***
    //
    //     espelhado: tinta 118548 | y de   4 a 510 | altura 506
    //     continuo : tinta 205461 | y de   4 a 592 | altura 588
    //
    // *O gradiente corria de `y=0` a `y=altura` — *o CANVAS inteiro* — com o
    // alfa a cair de `.34` a `.02` ao longo dele.*
    //
    // *No `espelhado` isso passava:* *a curva vive em `300 ± 292`, perto do
    // meio, onde o gradiente ainda tem `~.18`.* ***No `continuo` a montanha
    // vive de `32` a `592` — *e o cume calha no alto do gradiente, onde a cor
    // e' mais forte, e o piso no fim, onde ja' e' `.02`.***
    //
    // > ### ***"A cor mais forte do `continuo` estava no CUME — *e ela devia
    // > ### estar onde a pessoa olha, que e' a silhueta toda."***
    //
    // **Agora o gradiente corre de `topoDaTinta` a `yDaBase`** — *do ponto
    // mais alto da curva ate' a base dela.* *Assim o `.34` cai sempre no cume e
    // o `.02` sempre na base, nos DOIS modos — *e o que muda entre eles passa a
    // ser so' onde a base fica.* *E' a mesma ideia do `EqualizerCurve` deles.*
    //
    // ---------------------------------------------------------------------
    // ***E O QUE ISTO NAO CONSERTOU, porque nao havia nada para consertar***
    // ---------------------------------------------------------------------
    // *A sonda dizia `39` faixas mortas no `continuo` e `0` no `espelhado`, e
    // eu li aquilo como um buraco no desenho.* ***Nao era.*** *A sonda contava
    // tinta so' com `alfa >= 12`, e o fim do gradiente fica em `11`.*
    //
    // > ### ***"As `39` faixas mortas estavam no meu LIMIAR, e nao no
    // > ### desenho.*** *O numero `11` foi medido depois, linha a linha."***
    //
    // *Fica escrito porque a licao e' essa:* *um limiar escolhido a mao decide
    // a resposta antes de o desenho abrir a boca.*
    // =====================================================================
    let topoDaTinta = yDaBase;
    for (let p = 0; p <= 1.0001; p += 0.02) topoDaTinta = Math.min(topoDaTinta, y(p));
    const g = ctx.createLinearGradient(0, topoDaTinta, 0, yDaBase);
    g.addColorStop(0, comAlfa(cor, ALFA_DO_CUME));
    g.addColorStop(1, comAlfa(cor, ALFA_DO_PISO));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = 'rgba(255,255,255,.12)';
  }
  ctx.fill();

  // **O BRILHO: DUAS passadas largas e fracas** - *e nao uma sombra.*
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // =====================================================================
  // 2026-10-27 - ***A LINHA DO `curva` GANHA PERFIL***
  // =====================================================================
  // *O `circular|barras` tem `49` gradientes (um por barra).*
  // ***A linha do `curva` era de cor CHAPADA.***
  //
  // *E isso NAO e' o mesmo defeito do painel:* *o `curva` nao sao `48`
  // barras — **e' uma linha**, e os `3-4` tracos dele sao a linha, o eixo e o
  // brilho.*
  //
  // > ### ***"Um desenho de linha nao fica bom com 48 tracos — fica bom com
  // > ### UMA linha bem feita."***
  //
  // *O que lhe faltava era o PERFIL:* *escura onde nasce, clara onde chega ao
  // cume — *a mesma ideia do anel, na vertical.*
  // =====================================================================
  let pincelDaCurva = cor;
  if (typeof ctx.createLinearGradient === 'function') {
    // *O 	opoDaTinta nasce so na L1114 (o preenchimento) — *aqui usa-se o
    // 	opoY, que existe desde o inicio da funcao.*
    // ***Um nome antes de existir e um ReferenceError, e o teste apanhou-o.***
    const perfilDaCurva = ctx.createLinearGradient(0, topoY, 0, yDaBase);
    // *Base a `55 %` de luz, cume cheio — *o `45 %` do anel.*
    perfilDaCurva.addColorStop(0, cor);
    perfilDaCurva.addColorStop(1, escurecer(cor, 0.55));
    pincelDaCurva = perfilDaCurva;
  }
  ctx.strokeStyle = pincelDaCurva;
  // =====================================================================
  // 2026-10-25 — O BRILHO SO' COM SOM — *e' o `if (active)` deles*
  // =====================================================================
  // ***O `EqualizerCurve.qml:118`:***
  //
  //     `if (active) {`   *— os dois `stroke` do brilho (`11 @ 0.12`, `5 @ 0.3`)*
  //     `}`               *e a linha principal corre sempre (`active ? 1 : 0.6`).*
  //
  // **Eu desenhava o brilho tambem parado** — *e o desenho ficava «ligado» com a
  // musica em pausa, a prometer um sinal que nao existe.*
  // =====================================================================
  if (tocando) {
    for (const [espessura, alfa] of CURVA.brilho) {
      ctx.globalAlpha = alfa;
      ctx.lineWidth = espessura;
      tracar();
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // **E a linha principal, a `2.5`.** 
  ctx.lineWidth = CURVA.espessura;
  tracar();
  ctx.stroke();

  // **E um PONTO por banda** - *e ele encolhe quando a banda esta apagada.*
  ctx.fillStyle = cor;
  const espaco = 1 / (n - 1);
  for (let b = 0; b < n; b++) {
    const p = b * espaco;
    const r = Math.abs(valores[b]) > CURVA.limiarDoPonto ? CURVA.pontoAceso : CURVA.pontoApagado;
    ctx.beginPath();
    ctx.arc(p * largura, y(p), r, 0, 2 * Math.PI);
    ctx.fill();
  }
  // *Devolve a contagem de pontos da curva* (era `passos`, que ja' nao existe
  // como nome — *a amostragem passou a `passosDaCurva`, e o `n` dos pontos
  // desenhados e' o que se reporta*).
  return pontosDaCurva.length;
}

// ===========================================================================
// ===========================================================================
// ***A referencia dele (a imagem 3) tem tres zonas de cor, de baixo para cima:***
//
//     VERDE ....... a base  - *ate ~62% da altura*
//     AMARELO ..... o meio  - *de ~62% a ~82%*
//     VERMELHO .... o topo  - *acima de ~82%*
//
// > ### ***"E o desenho NAO e um gradiente: *sao **faixas discretas**, *e por
// > ### isso se le como um medidor e nao como uma barra decorativa."***
//
// *e nao uma linha continua.*
// ===========================================================================
// AS PASSADAS DO BRILHO DAS BARRAS â€” *e elas sao EXPORTADAS de proposito*
// ===========================================================================
// ***O `#1293`:*** *a guarda `48 bandas viram 48 tracos` conta chamadas ao
// `stroke` â€” *e com o brilho cada barra passou a fazer **trÃªs**.*
//
// > ### ***"E o `#1290`: *Ã© o `#243`: *o critÃ©rio **Â«tantos traÃ§os como bandasÂ»**
// > ### deixou de distinguir â€” *e o critÃ©rio **certo** Ã© *Â«tantas **barras**
// > ### como bandasÂ»*** â€” *e o `stroke` virou **detalhe de implementaÃ§Ã£o**."***
//
// ***E o `#1293` resolve-o:*** *a guarda **lÃª** este nÃºmero em vez de o escrever
// Ã  mÃ£o â€” *e assim, se eu mudar as passadas, *a guarda **acompanha** em vez de
// mentir.*
//
// ===========================================================================
// O `#1494` â€” *e as OPACIDADES sobem, porque o `swiftify` as tem a `0.50`*
// ===========================================================================
// ***MEDIDO na ronda 124, com o print do anel na mao:*** *as barras nasciam
// **na linha** (o `#1485` feito) â€” *e **quase nao se viam**, *porque o brilho
// estava a `0.10` / `0.26`.*
//
//     ** o `swiftify` (`SpectrumStyle.h`, `ring()`)** ... `glowOpacity ** 0.50 **` Â· `glowRadius 4`
//     ** e o nosso** ................................... `0.10` / `0.26`
//
// > ### ***"E o `#1495`: *a diferenca **nao** e o raio â€” *e a **opacidade**:
// > ### *`0.50` contra `0.10` â€” *e sao **cinco vezes**."***
//
// ***E a cura e nesta linha*** *â€” *e a guarda **le-a** (`#1293`), *e continua
// a contar as barras em vez dos tracos (`#1290`).*
// ===========================================================================
// 2026-10-27 (premium): 4 passadas com alfa em sino (larga e fraca por fora, estreita e forte
// por dentro) aproximam o falloff gaussiano continuo do shader do Swiftify; com 2 passadas o
// brilho lia-se como duas bordas duras. O `tetoDoHalo`/`tetoLocal` continuam a limitar a largura.
// 2026-10-27 (premium, v2): o perfil deixa de ser escolhido a olho. Cada camada cobre uma faixa
// de distancia a borda da barra; o alfa de cada uma e' RESOLVIDO para que o alfa composto na
// faixa bata com a gaussiana `pico * exp(-d^2 / 2 sigma^2)` — a curva que o shader deles integra.
// Distancias em unidades da largura da barra (o desenho multiplica por `larguraFita`).
export function perfilGaussianoDoBrilho(camadas = 6, sigma = 0.12, pico = 0.6) {
  const alcance = 3 * sigma;
  const alfas = [];
  let compostoAnterior = 0;
  const fatores = [];
  for (let k = 1; k <= camadas; k++) {
    // a camada k vai ate' `e_k` da borda (decrescente: a 1a e' a mais larga)
    const eK = alcance * (1 - (k - 1) / camadas);
    const eProx = alcance * (1 - k / camadas);
    const meio = (eK + eProx) / 2;
    const alvo = pico * Math.exp(-(meio * meio) / (2 * sigma * sigma));
    const composto = Math.max(compostoAnterior, Math.min(0.95, alvo));
    const alfa = 1 - (1 - composto) / (1 - compostoAnterior);
    fatores.push(1 + 2 * eK);
    alfas.push(alfa);
    compostoAnterior = composto;
  }
  return fatores.map((f, i) => [f, alfas[i]]);
}
// ===========================================================================
// 2026-10-27 — ***O BRILHO PASSA A SER DOIS TRACOS, E NAO SEIS CAMADAS***
// ===========================================================================
// *A receita foi LIDA do `AudioVisualKit/Painters/FlowPainters.swift` deles
// (MIT, `neonRibbon()`), que faz por trilha:*
//
//     context.stroke(path, lineWidth: 11,  opacity: 0.11)   // bloom largo, fraco
//     context.stroke(path, lineWidth: 2.3, opacity: 0.87)   // nucleo fino, forte
//
// > ### ***"O brilho nao e' uma gaussiana integrada: *sao DOIS tracos
// > ### sobrepostos — *um largo e fraco por fora, um fino e forte por dentro."***
//
// ---------------------------------------------------------------------------
// PORQUE AS SEIS CAMADAS NAO FUNCIONAVAM
// ---------------------------------------------------------------------------
// *O `perfilGaussianoDoBrilho(6, 0.12, 0.6)` resolvia 6 alfas para compor uma
// gaussiana — matematicamente correto, e visualmente **opaco**.*
//
//     nossa ... 6 camadas de alfa baixo   -> *massa cinzenta*
//     deles ... 1 bloom a 11% + 1 nucleo  -> ** luz **
//
// **A diferenca e' a PROPORCAO entre a largura e o alfa:** *seis camadas
// estreitas somam-se ate' a barra virar um bloco. Dois tracos de larguras
// muito diferentes deixam o fundo ver-se no meio.*
//
// ---------------------------------------------------------------------------
// OS FACTORES, ajustados a` nossa `larguraFita`
// ---------------------------------------------------------------------------
// *Os `11` e `2.3` deles sao pixels absolutos num canvas de tamanho livre.*
// *Aqui a barra tem `larguraFita` conhecida, e o brilho e' um MULTIPLO dela:*
//
//     `[3.6, 0.11]`   bloom .... 3,6x a largura, 11 %   (*o `11` deles*)
//     `[1.45, 0.55]`  halo ..... 1,45x a largura, 55 %  (*o `2.3` deles*)
//
// *E o nucleo (100 %, alfa 1) continua a ser desenhado depois — *e' esse que
// faz a barra ler-se.*
//
// ***O `tetoDoHalo`/`tetoLocal` continuam a limitar a largura:*** *um brilho
// mais largo que o passo nao e' brilho — *e' a barra do vizinho.*
// ===========================================================================
export const BRILHO_DAS_BARRAS = Object.freeze([[3.6, 0.11], [1.45, 0.55]]);

/**
 * ***O BRILHO DO PAINEL — menor que o do anel, e por uma razão medida.***
 *
 * *A auditoria (`a-auditoria-dos-outros-modos.mjs`) mediu `1.966 px` de tinta
 * a tocar o limite do canvas no `normal|barras`:* ***o bloom de `3,6x` sai do
 * canvas.***
 *
 * *E o anel precisa dos `3,6x` porque as `48` barras se tocam e o brilho soma;*
 * ***num painel as barras estão separadas, e o bloom grande só vaza.***
 *
 *     `anel` .... `[[3.6, 0.11], [1.45, 0.55]]`   (o `neonRibbon` deles)
 *     `painel` ... `[[2.4, 0.11], [1.45, 0.55]]`   (cabe no canvas)
 *
 * *Com `2,4x` o bloom mede `20,5 px` em vez de `30,7` — *e a barra volta a
 * assentar no chão, como o teste exige.*
 */
export const BRILHO_DO_PAINEL = Object.freeze([[2.4, 0.11], [1.45, 0.55]]);

/**
 * ***A FOLGA ENTRE O BLOOM E O VIZINHO.***
 *
 * *O `tetoDoHalo` a `passo / larguraFita` (`3,57` num anel de `475`) deixa
 * o bloom tocar EXACTAMENTE o vizinho — *e o anel vira uma mancha.*
 *
 * ***Com `0,85` sobram `4,6 px` de fundo, e as barras voltam a ler-se.***
 *
 *     `3,57 * 0,85 = 3,03`  ->  o bloom a `25,9 px`
 */
export const FOLGA_DO_HALO = 0.72;

/**
 * ***O REPOUSO DA BARRA — o `resting` do `swiftify`.***
 *
 * *`SpectrumItem.cpp`, `buildRadial()`, L684:*
 *
 *     `resting = max(minimumHeight, max(barWidth, maximumLength * 0.18))`
 *
 * ***A barra nunca fica mais curta que isto.***
 *
 * *E o nosso piso era o `m.amplitude` — *a amplitude da **onda do `squiggle`**,
 * `2,28 px`, que e' uma constante de OUTRO desenho.*
 *
 *     o nosso ....... `2,28 px`   (*2,4 % do curso*)
 *     o deles ....... `17,3 px`   (*18 % do curso*)
 *
 * *MEDIDO:* a silhueta variava `94 px`; com o repouso passa a `79 px` — **−16 %**.
 *
 * > ### ***"Reduz a cunha mas nao a elimina."***
 * > ### *E ganha o que faltava: com sinal fraco as barras nao DESAPARECEM.*
 */
export const REPOUSO_DA_BARRA = 0.11;

/** **Quantos traÃ§os custa UMA barra** â€” *as duas do brilho mais a solida.* */
export const TRACOS_POR_BARRA = BRILHO_DAS_BARRAS.length + 1;

// ===========================================================================
// ===========================================================================
// ***A referencia do operador (a imagem 3) tem tres zonas de cor, de baixo
// para cima:***
//
//     VERDE ....... a base  — *ate' ~62 % da altura*
//     AMARELO ..... o meio  — *de ~62 % a ~82 %*
//     VERMELHO .... o topo  — *acima de ~82 %*
//
// > ### ***"E o desenho NAO e' um gradiente: *sao **faixas discretas**, *e por
// > ### isso se le' como um medidor e nao como uma barra decorativa."***
//
// *e nao uma linha continua.* *Um bloco continuo da' a altura; uma coluna de
// quadradinhos da' a altura E o numero de degraus — *e e' essa a leitura do
// Winamp.*
//
// ---------------------------------------------------------------------------
// PORQUE AS CORES NAO VEM DO TEMA, e e' a UNICA excepcao do projecto
// ---------------------------------------------------------------------------
// *Todo o resto deste modulo herda o `--brand`. Aqui nao.*
//
// ***Um medidor de audio tem codigo de cor universal*** *— verde/amarelo/
// vermelho le'-se como «seguro/atencao/estourado» em qualquer lingua, e e' a
// razao de o operador o ter pedido:*
//
// > ### ***"E o equalizador classico, tipo Winamp."***
//
// **Se as tres zonas ficassem da cor do tema, o desenho perdia o significado**
// *— seria uma barra bonita de uma cor sol.*
//
// *Logo: as tres cores sao FIXAS, e estao declaradas aqui em cima, a vista,
// com o porque' escrito ao lado (`SEGMENTOS.corDoVerde` etc.).* *Um hardcode
// declarado e' uma decisao; um hardcode escondido e' o `#301`.*
// ===========================================================================


/**
 *
 * *Nao obedece a `forma`, e nao partilha nada com os outros estilos.*
 *
 * @returns {number} *quantas colunas desenhou*
 */




/** **A cor de cada barra, do grave ao agudo.** *Um gradiente pronto, e nao por quadro.* */
// ===========================================================================
// 2026-10-27 — ***ELIMINADO: `criarGradiente` era CODIGO MORTO***
// ===========================================================================
// *E continha o ultimo branco fixo que nao era fallback:*
//
//     `g.addColorStop(1, 'rgba(255,255,255,.35)')`
//
// ***MEDIDO com `grep` em `src/`: uma ocorrencia em codigo — a propria
// definicao — e uma em COMENTARIO.*** *Nenhuma chamada.*
//
// *A historia, e ela esta' contada no comentario da L~2360:* **este gradiente
// vertical foi SUBSTITUIDO pela cor por angulo** *(`corDaBarraDoAnel`, o
// `SpectrumItem.cpp:823-833` deles) — *porque no anel as barras sao radiais e
// um gradiente vertical pinta-as todas da mesma cor.*
//
// > ### ***"A funcao que o substituiu ficou. *A substituida tambem — com o
// > ### branco dentro."***
//
// *Sai inteira. O comentario que a explica (L~2360) fica, porque conta PORQUE
// a cor por angulo existe — *e essa historia ainda serve a quem vier a seguir.*
// ===========================================================================

// ===========================================================================
// O `#1544` — *a cor do anel SAI do `--brand`, e nao de um rosa escrito à mao*
// ===========================================================================
//
// ***Ate' 2026-10-26 o `circular` pintava as barras com um rosa FIXO:***
//
//     const hue = 340 - 20 * progress;      // <- 340Â° nao vem do tema
//     return `hsl(${hue} 85% ...)`;
//
// *O comentario ao lado dizia «aqui apertamos para a **familia do tema**».*
// ***Nao apertava nada: `340Â°` e' rosa em QUALQUER tema.*** *Num tema `mint`
// (verde) ou `ocean` (azul), o anel pintava rosas.*
//
// ---------------------------------------------------------------------------
// E O DEFEITO ESTAVA MASCARADO — *e foi preciso MEDIR para o ver*
// ---------------------------------------------------------------------------
// *A matriz de 18 celulas (`sondas/as-combinacoes-medidas.mjs`) deu, para todas
// as 6 combinacoes e as 3 cores de destaque, uma distancia ao `--brand` de*
// ***1 a 3, numa escala de 765.*** *Ou seja: a tinta medida **e'** a cor do tema.*
//
// > ### ***"Mas os 48 tracos rosa estao la' — *so' que por baixo de um halo
// > ### pintado com o `cor` do tema, que e' a maior parte dos pixels medidos."***
//
// ---------------------------------------------------------------------------
// A CURA — *a mesma tecnica do `swiftify`, mas a semente e' o tema*
// ---------------------------------------------------------------------------
// ***O `swiftify` colore o anel pelo angulo*** *(`SpectrumItem.cpp:823-833`), e
// a receita R1 do audioMotion pede **duas paragens** com o **matiz a variar**:*
//
//     hsl(200 85% 62%)  ->  hsl(320 85% 62%)      *(+120Â° de matiz)*
//
// ***O que se guarda da receita e' a ESTRUTURA*** *— dois matizes, um `+120Â°`
// do outro, `sL` fixos. **O que se descarta e' o 200Â° e o 320Â° deles:** eles
// escolheram-no para o app DELES. A nossa semente e' o `--brand`, que o operador
// muda em `Preferencias > Aparencia`.*
//
//     matizA = matiz(cor)          *o tema, tal e qual*
//     matizB = matizA + 120Â°       *o analogo — *a mesma familia de cor*
//
// **E o `progress` (`1 âˆ’ |2t âˆ’ 1|`) poe as PONTAS no acento** *e o MEIO na
// variante — *por isso **as duas pontas do anel sao a cor do tema**.*
//
// > ### ***"O operador disse: «o app e' altamente modificavel em temas, entao
// > ### *essas coisas tem de acompanhar». *Esta funcao e' o «acompanhar»."***
// ===========================================================================

/** *Os dois matizes do anel: `+120Â°` um do outro, `sL` da receita R1.* */
// ===========================================================================
// 2026-10-27 — ***O `SALTO` PASSA DE `120` PARA `34`: O ANEL RESPEITA O TEMA***
// ===========================================================================
// ***O defeito que o operador apontou, com as palavras dele:***
//
// > ### ***«nossas cores tem que respeitar aos temas — *esse ja' e' um erro do
// > ### `circular` com barras que nao estao seguindo a cor do tema»***
//
// *Ele tinha razao, e o numero e' pior do que parece.*
//
// ---------------------------------------------------------------------------
// MEDIDO com `sondas/a-cor-do-anel-contra-o-tema.mjs`, com OITO temas
// ---------------------------------------------------------------------------
//     tema         matiz   dist.max   dist.media
//     magenta        300        117           59    <<< FORA DO TEMA
//     azul           210        117           59    <<< FORA DO TEMA
//     verde          152        117           59    <<< FORA DO TEMA
//     laranja         29        117           59    <<< FORA DO TEMA
//     vermelho       348        117           59    <<< FORA DO TEMA
//     ciano          186        117           59    <<< FORA DO TEMA
//     roxo           269        117           59    <<< FORA DO TEMA
//     amarelo         49        117           59    <<< FORA DO TEMA
//
// ***A distancia e' a MESMA nos oito*** — *porque o `SALTO` nao depende da
// semente:* *`120°` e' **um terco da roda de cor**, e um terco e' um terco em
// qualquer ponto de partida.*
//
// ---------------------------------------------------------------------------
// A CONTA, a mao
// ---------------------------------------------------------------------------
//     tema magenta (300) .. `300 -> 0 -> 60`      *magenta, VERMELHO, AMARELO*
//     tema azul    (210) .. `210 -> 270 -> 330`   *azul, PUPURA, rosa*
//
// > ### ***«Nao e' "nao segue o tema": segue, e trai. *Um tema magenta pinta
// > ### um terco do arco-iris.»***
//
// ---------------------------------------------------------------------------
// A CURA — `34`, um terco do salto
// ---------------------------------------------------------------------------
// *`34°` de variacao fica DENTRO da familia cromatica.*
//
//     `34°` ... magenta -> magenta-rosado -> magenta-arroxeado   *a mesma cor*
//     `120°` .. magenta -> vermelho      -> amarelo             *tres cores*
//
// ***E a referencia confirma-o:*** *o `audioMotion-analyzer` tem o gradiente
// `prism` (o arco-iris) como **OPCAO**, e o `classic` — o PADRAO — vai de
// `red` a `yellow` a `lime`, *todos quentes, vizinhos na roda.*
//
// > ### ***«Nenhuma das referencias forca o arco-iris: *ela oferece-o.»***
// ===========================================================================
const MATIZES_DO_ANEL = Object.freeze({ SALTO: 34, SATURACAO: 85, LUZ: 52, LUZ_ATE: 12 });

/**
 * ***Le' a matiz de uma cor de CSS — `#rgb`, `#rrggbb`, `rgb()` ou `hsl()`.***
 *
 * *Devolve `null` quando nao consegue ler* — *e quem chama decide o que fazer.
 * **Um `null` aqui nao pode virar `NaN` num `hsl()`, que e' uma cor invalida e
 * pinta o quadro inteiro de... nada.***
 */
export function matizDe(cor) {
  if (typeof cor !== 'string' || !cor) return null;
  const s = cor.trim();

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (hex) {
    let d = hex[1];
    // *`#abc` -> `aabbcc`; o `#rrggbbaa` perde o alfa, que aqui nao interessa.*
    if (d.length === 3) d = d[0] + d[0] + d[1] + d[1] + d[2] + d[2];
    const r = parseInt(d.slice(0, 2), 16);
    const g = parseInt(d.slice(2, 4), 16);
    const b = parseInt(d.slice(4, 6), 16);
    return matizDeRgb(r, g, b);
  }

  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (rgb) return matizDeRgb(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]));

  const hsl = /^hsla?\(\s*([\d.]+)/i.exec(s);
  if (hsl) return ((Number(hsl[1]) % 360) + 360) % 360;

  // ***As cores NOMEADAS e as funcionais (`color(...)`) nao se leem aqui.***
  // *Quem chama ja' tem o `#rrggbb` do tema — *nao vale a pena uma tabela de
  // 148 nomes para um caso que o app nunca produz.*
  return null;
}

/** *O `h` do `HSL` de um `rgb()` — *a roda de matizes, em graus `0..360`.* */
function matizDeRgb(r, g, b) {
  if (![r, g, b].every(Number.isFinite)) return null;
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  // *Um cinzento nao tem matiz.* *Devolvo `null` para quem chama poder usar a
  // cor do tema tal e qual, em vez de inventar um vermelho (`h = 0`).*
  if (d === 0) return null;
  let h;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  h *= 60;
  return (h + 360) % 360;
}

/**
 * ***A cor de cada barra do anel, do grave ao agudo — derivada de `cor`.***
 *
 * @param {number} indice  *de `0` a `n-1`*
 * @param {number} n       *quantas barras*
 * @param {string} cor     *o `--brand` do tema — a SEMENTE*
 * @returns {string}       *um `hsl()` valido, **sempre***
 */
export function corDaBarraDoAnel(indice, n, cor) {
  const { SALTO, SATURACAO, LUZ, LUZ_ATE } = MATIZES_DO_ANEL;
  // *As PONTAS no acento, o MEIO na variante (`swiftify` `:364`).*
  const linear = n <= 1 ? 0 : indice / (n - 1);
  const progress = 1 - Math.abs(linear * 2 - 1);
  const semente = matizDe(cor);
  // ***A SEMENTE ILEGIVEL NAO MUDA A FORMA DA BARRA*** *— *so' a cor. Um tema
  // cinzento (o `soft`, o `paper`) nao tem matiz; as barras ficam neutras, e o
  // desenho continua a desenhar-se.*
  if (semente === null) {
    const luz = LUZ + LUZ_ATE * progress;
    return `hsl(0 0% ${luz.toFixed(0)}%)`;
  }
  // *A variante vai `+120Â°` — *e o `%360` fecha a volta (um `340Â°` -> `100Â°`).*
  const matiz = semente + SALTO * progress;
  const luz = LUZ + LUZ_ATE * progress;
  return `hsl(${(matiz % 360).toFixed(1)} ${SATURACAO}% ${luz.toFixed(0)}%)`;
}

/**
 * Desenha o visualizador.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opcoes
 * @param {Float32Array|number[]} opcoes.alturas  `0..1` por banda
 * @param {number} opcoes.largura
 * @param {number} opcoes.altura
 * @param {'barras'|'onda'} [opcoes.forma='barras']
 * @param {'normal'|'circular'|'curva'} [opcoes.estilo='circular']
 * @param {number} [opcoes.fase=0]  *em radianos - so no `circular`*
 * @param {string} [opcoes.cor='rgba(255,255,255,.85)']
 * @param {number} [opcoes.tocando=1]  *`0` deixa as barras pararem no meio*
 * @param {boolean} [opcoes.continuo=true]  *o `modo` do equalizador:*
 *   - `false` — **espelhado** — *a barra cresce do **meio** para os dois lados*
 *   - `true` — **continuo** — *a barra cresce de **baixo para cima**
 *     (o `normal`/`barras`) ou de uma base solida ate' a altura (o `curva`)*
 *   *Os nomes sao os do `swiftify`: *«Mirrored»* e *«Continuous»*
 *   (`SettingsPages.qml` L112-118).*
 *   *No `circular` + `onda` o `continuo` nao e' lido — *ali quem desenha o
 *   modo e' o `curva`, que tem o seu proprio caminho.*
 */

export function desenhar(ctx, {
  alturas, largura, altura,
  forma = 'barras', estilo = 'circular', fase = 0,
  cor = 'rgba(255,255,255,.85)', tocando = 1, continuo = true,
  // =======================================================================
  // 2026-10-26 — *A BATIDA CHEGA AQUI (o `#1560`, a 2a peca)*
  // =======================================================================
  // ***E ele e' o `#192` outra vez:*** *o `bater` existia no runtime desde
  // o inicio, e o `desenhar` **nao tinha por onde o receber** — *logo nao
  // havia correccao possivel do lado de dentro.*
  //
  // > ### ***"Uma funcao que nao aceita o dado nao pode reagir a ele — *e a***
  // > ### ***correccao que nao chega ao ponto de chamada nao e' correccao."***
  //
  // **Sao dois, e nao e' redundancia:** *`batida` e' o FLUXO espectral (o
  // QUANDO), `bater` sao os GRAVES (o QUANTO).* *O primeiro da' o salto; o
  // segundo da' o inchaco.*
  // =======================================================================
  batida = 0, bater = 0,
  limpar = true,
  // =======================================================================
  // 2026-10-27 — ***O LADO DO ARO: O BURACO DO CLIP E' A CAPA, NAO O CANVAS***
  // =======================================================================
  // *MEDIDO na vitrine (`o-recorte-contra-a-capa-real.mjs`):*
  //
  //     canvas ....... `475x475`
  //     capa ......... `389x389`      -> `43 px` de margem em cada lado
  //
  //     tinta FORA do disco .... `    0 px`   *nada se ve'*
  //     tinta DENTRO do disco .. `45.792 px`  *tudo debaixo da capa*
  //
  // ***E a conta explica as duas riscas amarelas do print:***
  //
  //     o disco do recorte .. `475 * 0,985` -> raio `234`
  //     a capa real ......... `389`         -> raio `194,5`
  //
  // *A tinta que cai entre `194,5` e `234` esta' **debaixo da capa** e
  // **fora do buraco** — *nao se ve'.* *E a que passa de `234` so' tem
  // `3,5 px` ate' a borda do canvas.*
  //
  // **Logo o `caminhoDaCapa` tem de usar o lado do ARO, e nao o do canvas.**
  // *E' o mesmo que o `app.js` ja' faz para o `clip-path` do CSS:*
  //
  //     `caminhoDaCapa(ladoDoRecorte, ladoDoRecorte, 0)`
  //
  // *O parametro entra **opcional**, com o valor de hoje por omissao —
  // *para os testes e as sondas continuarem a funcionar sem o passar.*
  // =======================================================================
  ladoDoAro = null,
  // ***O CORTE DA CAPA*** - *`serra` (a onda) ou `liso` (um circulo).*
  // *Muda a GEOMETRIA: o `r0` das barras nasce na onda ou no circulo.*
  corte = 'serra',
  dtMs = null,
} = {}) {
  if (!ctx || !alturas?.length || !largura || !altura) return 0;

  // ---------------------------------------------------------------------
  // 2026-10-25 — `limpar` existe porque o HALO e' desenhado ANTES
  // ---------------------------------------------------------------------
  // O `visualizador-runtime.mjs` desenha o halo (5 aneis gaussianos) e **logo
  // depois** chama este `desenhar`. *Com o `clearRect` incondicional que aqui
  // estava, o halo era apagado dentro do MESMO quadro — e nunca apareceu uma
  // vez.*
  //
  // **Quem chama limpa primeiro e passa `limpar: false`.** *Chamado sozinho
  // (arranque, testes), continua a limpar como sempre.*
  // ---------------------------------------------------------------------
  if (limpar) ctx.clearRect(0, 0, largura, altura);
  const n = alturas.length;
  let desenhadas = 0;

  // =======================================================================
  // =======================================================================
  // ***Ele nao partilha nada com os outros dois:*** *nao tem linha de base, nao
  // tem anel, nao tem gradiente, e nao obedece a `forma`.*
  //
  // > ### dentro do ramo das barras seria o mesmo erro do `--card`."***
  //
  // -----------------------------------------------------------------------
  // E O `#1178` â€” *o MODO tem de chegar ao ponto de chamada*
  // -----------------------------------------------------------------------
  // ***MEDIDO na ronda 23:*** *o `desenharSegmentos` passou a aceitar
  // `continuo` â€” *e **ninguem o pedia**.*
  //
  // > ### ***"E o `#1178`: *Ã© o `#192`: *uma correcÃ§Ã£o que nÃ£o chega ao
  // > ### **ponto de chamada** nÃ£o Ã© correcÃ§Ã£o."***
  //
  // ***E o `swiftify` da o nome aos dois:*** *Â«MirroredÂ»* e *Â«ContinuousÂ»*
  // (`SettingsPages.qml` L112-118). *O `mirrored` **fica** â€” *e o `continuo`
  // **acrescenta-se** (`#1175`).*
  // =======================================================================

  // =======================================================================
  // E a `curva` â€” *a resposta ao `EqualizerCurve` do `swiftify`*
  // =======================================================================
  // ***Ela tambem nao partilha nada:*** *nao tem anel, nao tem barras, nao
  // obedece a `forma` â€” *e uma linha so, com um ponto por banda.*
  //
  // =======================================================================
  // 2026-10-26 — O `curva` RASGAVA O ESTILO ESCOLHIDO (o `#1521`)
  // =======================================================================
  // ***O operador:***
  //
  // > ### ***"e a onda estilo curva nao faz nada"***
  //
  // -----------------------------------------------------------------------
  // MEDIDO — *e o defeito nao era o desenho, era o DESPACHO*
  // -----------------------------------------------------------------------
  // *Rasterizei o `desenhar` com o `ctx` que grava, nos dois estilos:*
  //
  //     estilo `normal` + `curva` ..... ** o MESMO desenho do `circular` **
  //     *o `desenharCurva` (L352) e o `desenharCurvaAgora` (L391) — *
  //         ** nunca eram chamados por ninguem. **  *Codigo morto.
  //
  // > ### ***"O estilo `curva` nao ignorava a preferencia: *ele **sobrepunha-se**
  // > ### a ela. *O operador escolhia «curva» no `normal` e recebia um **anel
  // > ### em volta de um quadrado** — *que nao e' uma curva, e' um circulo."***
  //
  // ***E o `desenharCurva` ja' estava escrito, medido e comentado:*** *o
  // preenchimento do `.34` ao `.02`, a linha tracejada a `.3`, o `comclip` do
  // `caminhoDaCapa`, a cor do tema em vez do branco fixo. *Tudo feito — *e
  // **inalcancavel**, porque a L658 o desviava antes.*
  //
  // -----------------------------------------------------------------------
  // A REGRA, e ela e' a do `#192`
  // -----------------------------------------------------------------------
  //     `circular` + `curva`  ->  *a curva **EM ANEL*** (o que ja' existia)
  //     `normal`   + `curva`  ->  *a curva **HORIZONTAL*** (o `EqualizerCurve`)
  //
  // > ### ***"Quem escolhe o eixo e' o ESTILO. *A `forma` escolhe o que se
  // > ### desenha DENTRO do eixo — *e a curva nao tem dentro."***
  //
  // ***E a `curva` horizontal vive num painel rectangular, como o deles:***
  // *o `EqualizerCurve.qml` diz «o `EqualizerCurve` deles vive num PAINEL
  // RECTANGULAR» — *logo no `normal` ela esta' no seu sitio natural.*
  // =======================================================================
  if (estilo === 'curva') {
    // =====================================================================
    // QUEM DECIDE O EIXO E' A `forma` — *e a `onda` e' o caso do ANEL*
    // =====================================================================
    // ***MEDIDO, e a primeira versao desta correccao estava INVERTIDA:***
    //
    //     *eu escrevi `forma === 'onda' ? anel : horizontal` — *e isso
    //     **partiu** o `curva`+`onda`, que funcionava:* *os `stroke` cairam
    //     de `9` para `4`.*
    //
    // > ### ***"Quem manda no eixo e' o ESTILO, e nao a forma.*** *O `circular`
    // > ### pede um anel; *o `normal` pede um painel rectangular. *A `forma`
    // > ### so' escolhe **dentro** do eixo — *e a curva, nos dois casos, nao
    // > ### tem «dentro»."***
    //
    // ***Mas o despacho chega aqui sem o `circular`:*** *o `estilo` ja' e'
    // *`'curva'`, e o `circular` e' um valor **diferente** do mesmo campo.*
    // *Logo a forma e' o unico sinal que resta — e a leitura certa e':*
    //
    //     `onda` ..... *o utilizador esta' na linguagem do ANEL* -> anel
    //     *qualquer outra* ... *a linguagem do PAINEL* -> curva horizontal
    //
    // *E' o que o `#1521` queria, e a versao anterior ja' o fazia — *eu e' que
    // a inverti ao «corrigir» um problema que nao existia.*
    // =====================================================================
    return forma === 'onda'
      ? desenharCurvaEmAnel(ctx, { alturas, largura, altura, cor, tocando, continuo, fase, batida, forma, ladoDoAro })
      // =====================================================================
      // 2026-10-27 — ***AS DUAS FORMAS DO `curva` SAO O MESMO ANEL***
      // =====================================================================
      // *Antes, o `barras` ia para o `desenharCurva` — a curva HORIZONTAL, que
      // atravessa o canvas e cuja parte do meio fica debaixo da capa:*
      // **`31,3 %` da tinta escondida, no vale onde vivem as bandas medias.**
      //
      // *Agora as duas formas usam o **anel**:*
      //
      //     `onda` ..... *o contorno, com o ripple*
      //     `barras` ... *o mesmo contorno, com a MEMBRANA preenchida*
      //                  (`preencheAFaixa = forma === 'barras'`)
      //
      // *A capa fica no centro do anel e **nada e' tapado.***
      // =====================================================================
      : desenharCurva(ctx, alturas, largura, altura, cor, tocando, continuo,
        Boolean(ladoDoAro && ladoDoAro > 0));
  }

  // =======================================================================
  // =======================================================================
  // ***Ele nao partilha nada com os outros:*** *nao tem linha de base, nao tem
  // anel, nao tem gradiente, e nao obedece a `forma`.*
  //
  // > ### dentro do ramo das barras seria o mesmo erro do `--card`."***
  //
  // *E' o despacho do `#192`:* **o estilo escolhe o desenho, e o desenho nao
  // volta atras.**
  // =======================================================================
  

  // =======================================================================
  // POR ONDE COMECAR: no `circular`, o anel; no `normal`, a base
  // =======================================================================
  const circular = estilo === 'circular';
  // =======================================================================
  // 2026-10-27 — ***O `squiggle` DO `circular|onda` ESTAVA NA BORDA DO CANVAS***
  // =======================================================================
  // *O print `2-circular-onda.png` mostrou um **anel fino na borda do canvas**,
  // com `105 px` de vazio entre ele e a capa.*
  //
  // *A conta do `medidasDoSquiggle`:*
  //
  //     `meio = menor/2 - amplitude - espessura/2 - 0,75`
  //          `= 237,5 - 2,28 - 1,43 - 0,75 = ** 233 **`
  //
  // ***O `meio` e' o raio do CANVAS menos `4,5 px` — e nao o raio da CAPA.***
  // *A funcao foi escrita para o `squiggle` que envolve a capa, e o anel ficou
  // a `101 px` dela.*
  //
  // > ### ***"E' por isso que o `circular|onda` desenha `7.757 px` e o
  // > ### `normal|onda` `57.065`: o anel esta' sozinho na borda."***
  //
  // *A referencia e' o `gapRatio (0,032)` do `swiftify`: o anel nasce a'
  // **volta da capa**, com uma folga.*
  //
  // ***E so' no `onda`*** — *no `barras` o `squiggle` fica onde estava, porque
  // ali sao as barras que definem a borda e o `squiggle` e' invisivel.*
  // =======================================================================
  const m = circular ? medidasDoSquiggle(largura, altura) : null;
  const squiggleNaCapa = circular && forma === 'onda'
    && ladoDoAro && ladoDoAro > 0;
  if (m && squiggleNaCapa) {
    // *A folga deles: `gapRatio * menor/2 = 0,032 * 237,5 = 7,6 px`.*
    m.meio = ladoDoAro / 2 + m.amplitude + m.espessura / 2 + 7.6;
  }
  const cx = largura / 2;
  const cy = altura / 2;
  // **O raio onde as barras NASCEM** - *no anel, e a linha do meio dele.*
  const raioBase = circular ? m.meio : altura;

  // =======================================================================
  // 2026-10-26 — *O `piso` ERA UMA VARIAVEL COM DOIS SIGNIFICADOS*
  // =======================================================================
  // ***Era `const piso = circular ? 0.35 : 0.02;` — e o numero queria dizer
  // duas coisas diferentes nos dois lados:***
  //
  //     no `circular` ... ** a FRACCAO DO RAIO de onde as barras NASCEM **
  //         *— *e como o `v` se soma ao `meioEfetivo`, o `piso` e' um
  //         **deslocamento radial**, com os dois sentidos disponiveis.*
  //
  //     no `normal` ..... ** a POSICAO DA BASE ** *— *e a barra cresce so'
  //         **para cima**, a partir de `altura - piso * altura`.*
  //
  // > ### ***"Um numero, dois eixos: no anel o `piso` anda no RAIO; na base
  // > ### ele ancora em Y. Os dois deram `0.35`/`0.02` porque os dois
  // > ### *«pareciam razoaveis»* — *e nao porque alguem os mediu."***
  //
  // -----------------------------------------------------------------------
  // MEDIDO, e o numero esta' na nota desta data
  // -----------------------------------------------------------------------
  // *A sonda `medir-a-forma-da-tinta-a-335.py`, com som a tocar:*
  //
  //     `normal` + `barras`  ->  grade 5x5:  `0 0 0 0 0 / 0 0 0 0 0 / 0 0 0 0 0
  //                                           / 0 0 0 0 0 / 19 17 7 17 19`
  //     linhas com tinta ..... ** 2 de ~59 **
  //         `y=464`  x de 0 a 474   376 px   4 faixa(s)
  //         `y=472`  x de 0 a 474   475 px   1 faixa(s)
  //
  // ***Duas linhas. O canvas inteiro — quatro quintos dele — vazio, e a tinta
  // toda esmagada nos dois ultimos pixels da base.***
  //
  // ***E a causa e' a frase acima:*** *a base esta' em `0,98 * altura`, e o
  // tecto em `altura - piso*altura - 2` — *logo o alcance util da barra e'
  // `0,98 * altura - 2`, e o que sobra **por baixo** e' o canvas todo.*
  //
  // > ### ***"E' o mesmo defeito que o `swiftify` resolveu no
  // > ### `VerticalFader`: «uma banda de equalizador: um traco fino
  // > ### *PREENCHIDO A PARTIR DO MEIO*». *E o `#1147` diz que o nome deles
  // > ### para isto e' «Mirrored». ***O `normal` do Roquetify nao tinha meio:
  // > ### tinha chao."***
  //
  // -----------------------------------------------------------------------
  // O `piso` PARTE-SE EM DOIS NOMES, um por eixo
  // -----------------------------------------------------------------------
  //     `pisoDoRaio` .... ** no `circular` ** *— *a fracao do raio onde nascem
  //         as barras. *Fica `0,35` — *o valor que ja' estava medido.*
  //
  //     `fracaoDaBase` .. ** no `normal` ** *— *onde fica o EIXO. *Deixa de ser
  //         `0,02` (o chao) e passa a `0,5` (o MEIO), *como o deles.*
  //
  // **E o que isto muda no desenho, dito por numeros:**
  //
  //     ANTES ... base `0,98h` · tecto `0,98h - 2` .... alcance ** 2 px **
  //     AGORA ... eixo `0,50h` · tecto `0,50h` ........ alcance ** 237 px **
  //
  // *E os dois sentidos ficam disponiveis (o `espelhado`), que e'
  // **o que o `modo` pede e o `normal` ignorava**.*
  //
  // ***E elas vivem AQUI, e nao la' em baixo:*** *a linha do eixo e' desenhada
  // no ramo `!circular`, **antes** do bloco das barras — *e declarar depois
  // dava `ReferenceError: Cannot access 'fracaoDaBase' before initialization`,
  // que e' o mesmo defeito de ordem que este ficheiro ja' documenta duas vezes.*
  // =======================================================================
  // =======================================================================
  // 2026-10-26 — *O `pisoDoRaio` NAO E' ONDE A BARRA NASCE, E A MEDIDA DI-LO*
  // =======================================================================
  // ***O comentario deste numero sempre disse «a fraccao do raio onde nascem
  // as barras». E' FALSO — *e a sonda `_o-piso-que-nao-desloca.mjs` mediu-o:***
  //
  //     `pisoDoRaio` .......... `0,35`  ->  `0,35 * 252,9` = ** `88,5 px` **
  //     a tinta do anel vive .. ** `251,2` a `286,5` **  (*uma coroa de `35 px`*)
  //
  // *A barra do anel nasce no `r0`, que e' `meioEfetivo + onda + espessura/2`
  // — *a **linha do squiggle** — *e nao a `88 px` do centro.*
  //
  // **E isso esta' CERTO:** *e' o que o `SpectrumItem.h` deles descreve —
  // **«a barra nasce NA LINHA do squiggle e cresce para FORA»** — *e foi o
  // `#1486` que o corrigiu, com o `r0` fixo a passar a `r0` por angulo.*
  //
  // **O `pisoDoRaio` faz outra coisa, e uma so':** *e' a **base** do `v` do
  // anel (`pisoDoRaio + bruto`), *e como o `v` alimenta o comprimento
  // (`m.amplitude * 9 * v`), ele garante que **a barra nunca desaparece** —
  // *com `bruto = 0` o comprimento ainda e' `m.amplitude * 9 * 0,35 = 7,2 px`.*
  //
  //     `bruto = 0` ... comprimento `7,2 px`   -> *a barra le-se*
  //     `bruto = 1` ... comprimento `20,5 px`  -> *a barra enche*
  //
  // > ### ***"O nome mente e a funcao esta' certa. *Nao troco o desenho por
  // > ### causa do nome — troco o nome."***
  //
  // *Tentei-o usar como deslocamento radial (`r0 = pisoDoRaio * meioEfetivo`)
  // e o anel **partiu-se**: a tinta caiu de `2869` para `1802`, e o
  // `circular|barras` passou a ter tinta na BORDA (`95 px`) — *porque as
  // barras deixaram de alcancar a linha do squiggle e o desenho perdeu a
  // referencia.* **Revertido, e medido: `2869` de novo.***
  // =======================================================================
  const pisoDoRaio = PISO_DO_RAIO;
  const fracaoDaBase = 0.5;

  // =======================================================================
  // 2026-10-27 — O PISO DO GRADIENTE, e ele era INVISIVEL
  // =======================================================================
  // ***MEDIDO com `dois_limiares.py`, que conta a tinta com `alfa > 8` (o
  // desenho aconteceu) e com `alfa > 32` (o desenho SE VE'):***
  //
  //     combinacao              alfa>8   alfa>32   invisivel
  //     normal|onda|continuo     85067     34988     58,9%
  //     curva|barras|continuo    81805     35136     57,0%
  //     normal|barras|espelhado  24792     23237      6,3%
  //
  // > ### ***"Metade da tinta do `curva` esta' entre `8` e `32` — *existe e
  // > ### nao se ve'.* Nao e' um desenho: e' uma sombra."***
  //
  // *A causa e' o fim do gradiente:* `comAlfa(cor, 0.02)` dava **`alfa 5` de
  // `255`** — *quase o fundo.* *E o manual V3 diz duas coisas que se juntam:*
  //
  //     «nao masque bugs com opacidade ou blur excessivo»
  //     «a curva nao pode parecer um simples risco solto»
  //
  // **Um gradiente que chega a `2%` nao disfarca': some.** *O que sobra e' o
  // cume, e o volume — *que e' o que o desenho tem de mostrar — nao se le'.*
  //
  // -----------------------------------------------------------------------
  // O NUMERO NOVO — `0.08`, e nao `0.02`
  // -----------------------------------------------------------------------
  //     `alfa` ..... `0,02 × 255` = ** `5` **   -> nao se ve' num fundo `#0b0b0f`
  //     `alfa` ..... `0,08 × 255` = ** `20` **  -> *o dobro do limiar de ruido*
  //
  // *O que importa nao e' o fim: e' onde a rampa CRUZA o `32`.* **Com o piso a
  // `0,08`, a rampa cruza muito mais cedo — *e a massa le'-se.***
  //
  // ***E o `0,34` do cume fica:*** *ele ja' esta' bem acima do limiar, e mexer
  // nele mudaria a cor do desenho, nao a sua visibilidade.*
  //
  // *As constantes vivem no ESCOPO DO MODULO* (L~1239 mudou para o topo) —
  // *o `desenharCurvaAgora` e' uma funcao de modulo e nao as via:*
  // `ReferenceError: ALFA_DO_CUME is not defined`. *O `desenhar` ve'-as por
  // closure; a curva horizontal, nao.*
  // =======================================================================

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (circular) {
    // ---------------------------------------------------------------------
    // 2026-10-25 — O SQUIGGLE AGORA DEPENDE DA FORMA
    // ---------------------------------------------------------------------
    // ***O operador:*** *«essas barras rosas finas tao estranhas parece que elas
    // nao foram feitas para combinar com as barras grandes que tao sendo
    // criadas».*
    //
    // ***E eram tres desenhos sobrepostos:*** *o halo (`6.27 px`), **o squiggle
    // (`2.85 px` a `alpha 0.55`)** e as capsulas (`27.9 px` a `alpha 1`).*
    // *Tres espessuras, tres opacidades, na mesma figura.*
    //
    // **Agora o squiggle so' existe na forma `onda`** — *que e' onde ele **e'** o
    // desenho.* **Na forma `barras` fica so' o anel de capsulas**, que e' o que o
    // `ring()` do `swiftify` faz (`SpectrumItem.cpp:673-696`: *nao ha' squiggle
    // nenhum por fora, ha' **um** sistema de barras*).
    //
    // **E o `roundBars` do `audioMotion-analyzer` confirma-o:** *«can be barely
    // noticeable with a band count greater than 20»* — *com `48` bandas, o
    // arredondamento nem se ve', e o traco fino que sobra e' exactamente o que
    // se le' como «nao combina».*
    // ---------------------------------------------------------------------
    const querOSquiggle = forma === 'onda';
    if (!querOSquiggle) {
      // **O `lineCap` volta a `round`** — *e' das capsulas, e o `butt` de baixo
      // era do squiggle.*
      ctx.lineCap = 'round';
    }
    // ---------------------------------------------------------------------
    // O ANEL ONDULADO - o `squiggle`, com as formulas do `ArtworkImage.qml`
    // ---------------------------------------------------------------------
    // **O giro: uma volta por minuto** - *"a turn a minute and a bit, whatever
    // the cover's size".* *Por isso a fase NAO depende do tamanho.*
    //
    // =====================================================================
    // E O `#131` â€” *o MESMO defeito do `#129`, e num SEGUNDO sitio*
    // =====================================================================
    // ***MEDIDO em 23/10/2026, com o `grep` na mao:***
    //
    //     L471  `ctx.lineCap = 'round'`   <<< ** herdado la de cima **
    //     L480  `passos = m.ondas * 4`     <<< ** 4 pontos por onda **
    //     L491  `ctx.closePath()`          <<< ** e o caminho FECHA **
    //
    // > ### ***"Logo o `round` arredonda as duas pontas de um caminho que
    // > ### **fecha sobre si mesmo** â€” *e onde se encontram, criam um **no**."***
    //
    // > ### ***"E sao **76** pontos numa volta de `440px` â€” *um a cada `36px`,
    // > ### *e o olho le isso como **poligono**."***
    //
    // ***E e o `#101` pela **sexta** vez:*** *o `grep` mostrou-me as **duas**
    // ocorrencias â€” *e eu corrigi **uma**.*
    //
    // > ### ***"Quando o defeito e um **padrao**, *corrigi-lo num sitio nao e
    // > ### corrigi-lo."***
    //
    // ***A correccao e a mesma do `#129`:*** *`lineCap: 'butt'`, *e **um ponto
    // por pixel** de circunferencia â€” *e nao quatro por onda.*
    // =====================================================================
    const circunferencia = 2 * Math.PI * m.meio;
    const passos = Math.max(180, Math.min(1440, Math.round(circunferencia)));
    const passo = (2 * Math.PI) / passos;
    ctx.lineCap = 'butt';
    // **E so' agora o caminho e' aberto** — *na forma `barras` ele nao existe.*
    if (querOSquiggle) ctx.beginPath();
    for (let i = 0; i <= passos; i++) {
      if (!querOSquiggle) break;
      const a = i * passo;
      // =====================================================================
      // 2026-10-26 — ***A LEI DO `/ 2` SAIU: ERA ELA QUE FAZIA A SERRA***
      // =====================================================================
      // ***A queixa do operador, desde o inicio — «ela vira uma serra e nao um
      // disco» — era esta divisao, nos tres sitios onde ela vivia.***
      //
      // *O `ondas` do `medidasDoSquiggle` JA' e a contagem de periodos. O
      // `SquiggleRing.qml` da referencia nao tem divisao nenhuma:*
      //
      //     `waves = Math.max(5, Math.round(2 * PI * radius / wavelength))`
      //     `sin(angle * waves)`      <- as ondas INTEIRAS
      //
      // ***E o que a divisao fazia, medido num aro de `433,39`:***
      //
      //     `ondas` .................. ** 83 **   (a lei do `wavelength: 16`)
      //     com `/ 2` ................ ** 41,5 periodos **
      //     o comprimento de onda .... ** 32,18 px **
      //
      //     o `Swiftify`, na MESMA caixa ... `waves` ** 84 **
      //     ... e o comprimento de onda dele ... ** 15,93 px **
      //
      // > ### ***"A contagem batia — `83` contra `84` — e o comprimento era o***
      // > ### ***DOBRO. Cada dente nosso era duas vezes mais longo que o deles,***
      // > ### ***com a mesma profundidade: e' isso que o olho le' como serra."***
      //
      // *E a espessura e a amplitude estavam CERTAS:* *`0,006 x 433` da'
      // `2,60` contra os `2,5` deles, e `0,8 x 2,60` da' `2,08` contra os `2,0`
      // deles.* ***Só a frequencia estava a metade — e era a divisao.***
      //
      // ---------------------------------------------------------------------
      // PORQUE E' QUE A DIVISAO EXISTIA
      // ---------------------------------------------------------------------
      // *Ela veio de uma leitura do `SpectrumItem.h` citada em `:2174`:*
      // «`sin(cutWaves * angle)` com `cutWaves` ja' a meia-contagem».*
      //
      // ***Mas o `ondas` deste modulo NUNCA foi a contagem completa:*** *ele
      // nasce de `2*PI*meio/16`, e o `16` e' o `wavelength` deles — a contagem
      // de periodos, ponto.* *Dividir outra vez era aplicar a meia-contagem a
      // um numero que ja' era a contagem.*
      //
      // *Foi o par `caminhoDaCapa` + anel que o manteve invisivel: os dois
      // usavam `/2`, logo CONCORDavam entre si — e um teste foi escrito para
      // travar essa concordancia (`o-recorte-cabe-no-aro.test.js:290`).*
      //
      // > ### ***"Duas regras a concordar no erro nao sao uma regra certa. E o***
      // > ### ***teste que as travou media a concordancia, nao o desenho."***
      // =====================================================================
      // =================================================================
      // 2026-10-27 — ***DEGRAUS NAO SAO UMA ONDA***
      // =================================================================
      // *A primeira versao pegava a banda mais proxima:*
      //
      //     `bandaDoPonto = floor((a / 2π) * n)`
      //
      // ***E o print mostrou BARRAS dentro do modo `onda`:*** *os `900` pontos
      // saltavam de nivel em nivel, e cada salto desenhava um degrau — *e os
      // degraus parecem barras.*
      //
      // > ### ***"Um modo que se chama `onda` nao pode desenhar degraus."***
      //
      // *O `Line` do `audioMotion` **interpola** entre os pontos vizinhos — *e e'
      // isso que faz a linha ser uma curva e nao uma escada.*
      // =================================================================
      const posNaVolta = (a / (2 * Math.PI)) * n;
      const bandaDeBaixo = Math.min(n - 1, Math.floor(posNaVolta));
      const fracaoDaBanda = posNaVolta - bandaDeBaixo;
      const bandaDeCima = (bandaDeBaixo + 1) % n;
      // ***O ALISAMENTO — o `smoothing` do `audioMotion`, aplicado no DESENHO.***
      // *Uma linha que salta de `0,2` para `0,9` em `7,5°` desenha um BICO —
      // *e o print mostrava-o.* *A media de tres bandas corta o pico sem tirar
      // a forma:*
      //
      //     `suave[b] = (alturas[b-1] + alturas[b] + alturas[b+1]) / 3`
      //
      // *Fica **so' na linha** e nao no analisador — *as barras continuam com o
      // valor cru, e a referencia (`smoothing`) e' do desenho, nao do sinal.*
      const suaveDaBanda = (indice) => {
        if (circular) return amostrarBandaRadialSimetrica(alturas, indice, n);
        const k = ((indice % n) + n) % n;
        const antes = alturas[(k - 1 + n) % n] ?? 0;
        const este = alturas[k] ?? 0;
        const depois = alturas[(k + 1) % n] ?? 0;
        return Math.max(0, Math.min(1, (antes + este + depois) / 3));
      };
      const nivelDaBanda =
        suaveDaBanda(bandaDeBaixo) * (1 - fracaoDaBanda)
        + suaveDaBanda(bandaDeCima) * fracaoDaBanda;
      // =================================================================
      // 2026-10-27 — ***O REPOUSO, OUTRA VEZ — a onda nao colapsa***
      // =================================================================
      // *O print mostrava uma CUNHA onde as bandas fortes empurram a linha.
      // *E' o mesmo defeito da cunha do `circular|barras`, e a cura e' a mesma:*
      // **o `resting` do `swiftify`** — *a onda nunca fica abaixo de `18 %` do
      // curso, e a silhueta deixa de colapsar.*
      //
      //     `resting = 52 * 0,18 = 9,4 px`
      //
      // *Com o sinal a zero a onda fica um anel liso a `m.meio + 9,4` — *e nao
      // colada na capa.*
      // =================================================================
      const cursoDaOnda = 52;
      const repousoDaOnda = cursoDaOnda * 0.18;
      const r = m.meio
        + (repousoDaOnda + nivelDaBanda * tocando * (cursoDaOnda - repousoDaOnda))
        + m.amplitude * 0.2 * Math.sin(a * m.ondas + fase);
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (querOSquiggle) ctx.closePath();
    // =====================================================================
    // 2026-10-27 — ***A ONDA DO ANEL: AREA, GLOW, HALO E BAIXO***
    // =====================================================================
    // *O operador pediu cinco coisas, e a referencia de cada uma ja' foi lida:*
    //
    //     1. a AREA abaixo da curva ..... o `waveform()` do `AudioVisualKit`
    //                                     e o `manual V3`: «pode haver
    //                                     preenchimento/gradiente abaixo
    //                                     da curva»
    //     2. o GLOW .................... o `neonRibbon` do `AudioVisualKit`:
    //                                     dois tracos, `3,6x @ 0,11` e
    //                                     `1,45x @ 0,55`
    //     3. o HALO .................... o `haloOpacity` do `swiftify` — o
    //                                     anel deles nunca chega a `1.0`
    //     4. o BASS PUMP .............. o `bass` do `audioMotion` e o
    //                                     `bater` que este ficheiro ja'
    //                                     recebe (`bater = tocando * graves`)
    //     5. a AREA abre e fecha com a batida
    //
    // ---------------------------------------------------------------------
    // A AREA — o que se pinta, e entre o que
    // ---------------------------------------------------------------------
    // *O caminho da onda ja' esta' construido. Fecha-se pela CAPA — *e nao
    // pelo centro* — e a area fica entre as duas, com gradiente RADIAL:*
    //
    //     a capa .... `raioDaCapa` (o `r0` das barras)
    //     a onda .... `m.meio` ate' `m.meio + 52`
    //
    // *Com o `evenodd` nao e' preciso inverter o caminho: o `fill` de dois
    // aneis concentricos pinta a coroa — *e o que `evenodd` faz.*
    // =====================================================================
    if (querOSquiggle) {
      // =================================================================
      // 2026-10-27 — ***O GOLPE, E NAO A MEDIA***
      // =================================================================
      // *O `bater` e' a MEDIA das bandas 0-3, e o operador ve^-la em acao:*
      //
      //     os `graves` reais ... `0,196` a `0,484`  (medido, `o-bater-real.mjs`)
      //
      // ***Logo `bater: 1` NUNCA acontece*** — *e o `+18 %` do curso dava
      // `2,7 px` de oscilacao no ecra, um efeito que existe no codigo e nao se
      // ve^.*
      //
      // *O `batida` (o detetor de ataque, `AVANCO_DA_BATIDA`) e' o que faz o
      // desenho **dar uma batida**: vai a `1` no golpe e a `0` entre eles.*
      // *E o `audioMotion` (`bass`) normaliza exactamente assim: o ataque manda.*
      //
      //     `gravidade = max(bater, batida)`
      // =================================================================
      const gravidadeDaBatida = Math.max(0, Math.min(1, Math.max(bater, batida)));
      // *O Bass Pump: a coroa abre com a batida — *`+18 %` no pico.*
      const cursoComBaixo = 52 * (1 + 0.18 * gravidadeDaBatida);
      // *O raio da CAPA — *e nao o `meioEfetivo`, que nasce na L2494, **depois**
      // desta linha. `Cannot access 'meioEfetivo' before initialization`.*
      // ***Com o aro, o `m.meio` ja' e' o raio da capa mais a folga*** — *logo
      // a capa e' `m.meio` menos a onda e meia espessura.*
      const raioDaCapa = Math.max(1, m.meio - m.amplitude - m.espessura / 2);

      // *O raio da onda em cada angulo — uma so' conta, usada tres vezes.*
      const raioNaVolta = (angulo) => {
        const pos = (angulo / (2 * Math.PI)) * n;
        const baixo = Math.min(n - 1, Math.floor(pos));
        const frac = pos - baixo;
        const cima = (baixo + 1) % n;
        const suave = (indice) => {
          const k = ((indice % n) + n) % n;
          const antes = alturas[(k - 1 + n) % n] ?? 0;
          const este = alturas[k] ?? 0;
          const depois = alturas[(k + 1) % n] ?? 0;
          return Math.max(0, Math.min(1, (antes + este + depois) / 3));
        };
        const suaveDe = (indice) => suave(indice);
        const nivel = suaveDe(baixo) * (1 - frac) + suaveDe(cima) * frac;
        const repouso = cursoComBaixo * 0.18;
        return m.meio
          + repouso + nivel * tocando * (cursoComBaixo - repouso)
          + m.amplitude * 0.2 * Math.sin(angulo * m.ondas + fase);
      };

      // ---- 1. A AREA ------------------------------------------------------
      ctx.beginPath();
      for (let i = 0; i <= passos; i++) {
        const a = i * passo;
        const r = raioNaVolta(a);
        const x = cx + r * Math.cos(a);
        const y = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      // *e volta pela capa, no sentido inverso*
      for (let i = passos; i >= 0; i--) {
        const a = i * passo;
        ctx.lineTo(cx + raioDaCapa * Math.cos(a), cy + raioDaCapa * Math.sin(a));
      }
      ctx.closePath();
      if (typeof ctx.createRadialGradient === 'function') {
        const g = ctx.createRadialGradient(
          cx, cy, raioDaCapa, cx, cy, m.meio + cursoComBaixo,
        );
        g.addColorStop(0, comAlfa(cor, 0.05));
        g.addColorStop(0.6, comAlfa(cor, 0.22));
        g.addColorStop(1, comAlfa(cor, 0.52));
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
      }

      // ---- 2. O GLOW e o HALO (dois tracos, como o `neonRibbon`) ----------
      ctx.beginPath();
      for (let i = 0; i <= passos; i++) {
        const a = i * passo;
        const r = raioNaVolta(a);
        const x = cx + r * Math.cos(a);
        const y = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = cor;
      const pincelDoGlow = typeof ctx.createConicGradient === 'function'
        ? (() => {
            const volta = ctx.createConicGradient(fase, cx, cy);
            volta.addColorStop(0, cor);
            volta.addColorStop(0.25, escurecer(cor, 0.55));
            volta.addColorStop(0.5, cor);
            volta.addColorStop(0.75, escurecer(cor, 0.55));
            volta.addColorStop(1, cor);
            return volta;
          })()
        : cor;
      const espessuraBase = Math.max(1.5, m.espessura);
      for (const [fator, alfa] of BRILHO_DAS_BARRAS) {
        ctx.globalAlpha = Math.min(1, alfa * (0.85 + 0.15 * gravidadeDaBatida));
        ctx.strokeStyle = pincelDoGlow;
        ctx.lineWidth = espessuraBase * fator;
        ctx.stroke();
      }
      // ---- 3. a LINHA principal ------------------------------------------
      ctx.globalAlpha = 0.55 + 0.25 * gravidadeDaBatida;
      ctx.strokeStyle = pincelDoGlow;
      ctx.lineWidth = espessuraBase;
      ctx.stroke();
      ctx.globalAlpha = 1;
      // *E o desenho CONTA-SE:* *o `desenhar` devolve o numero de tracos, e o
      // teste `a-matriz-das-combinacoes` falha com `0` quando ele nao sobe.*
      // ***O `desenhadas++` do squiggle vivia no bloco que eu apaguei.***
      // *Sao `2` do brilho mais `1` da linha — *o `fill` nao e' traco.*
      desenhadas += BRILHO_DAS_BARRAS.length + 1;
    }
  } else {
    // =======================================================================
    // 2026-10-26 — *A LINHA DE BASE DO `normal` SAI DO CHAO E VAI PARA O EIXO*
    // =======================================================================
    // ***Era `moveTo(0, altura)` -> `lineTo(largura, altura)`*** — *a borda de
    // baixo do canvas, que e' onde as barras **nasciam**.*
    //
    // **Com o eixo em `0,50h`, a linha tem de o acompanhar** — *caso contrario
    // fica uma linha no chao a apontar para barras que comecam no meio, e o
    // desenho le-se como dois sistemas.* ***E' exactamente o defeito que o
    // diagnostico com visao descreveu: «não leem como o mesmo sistema».***
    //
    // **E no `continuo` ela NAO se desenha:** *ali a barra preenche desde a
    // borda de baixo, e a linha do eixo cortaria o preenchimento a meio.*
    //
    // =======================================================================
    // 2026-10-27 — ***E COM O DISCO, O EIXO NAO SE DESENHA TAMBEM***
    // =======================================================================
    // *O print `5-curva-barras.png` mostrou uma **linha escura a atravessar o
    // disco e a sair dos dois lados** —* ***um eixo PARTIDO ao meio pela capa.***
    //
    // *O eixo vai de `x = 0` a `x = largura`, e a capa opaca tapa o meio:*
    // *o que sobra sao **duas pontas soltas**, e um eixo partido nao e' um eixo.*
    //
    // ***E O `ladoDoAro` JA' ESTA' AQUI*** — *o `desenhar` recebe-o, e a capa
    // existe quando ele e' maior que zero. **Nao e' preciso passar nada por
    // nivel nenhum:*** *eu e' que fui procura-lo no sitio errado.*
    //
    // *A referencia e' o `AudioMotion`, que tem `showScaleX: false` —* ***o eixo
    // e' opcional*** — *e o `swiftify`, que no `radial` nao desenha eixo nenhum.*
    // =======================================================================
    const haCapaNoMeio = Boolean(ladoDoAro && ladoDoAro > 0);
    if (!continuo && !haCapaNoMeio) {
      const yDoEixo = altura - fracaoDaBase * altura;
      ctx.beginPath();
      ctx.moveTo(0, yDoEixo);
      ctx.lineTo(largura, yDoEixo);
      ctx.strokeStyle = cor;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = Math.max(1, altura * 0.006);
      ctx.stroke();
      ctx.globalAlpha = 1;
      desenhadas++;
    }
  }

  // =======================================================================
  // AS BARRAS, ou a ONDA
  // =======================================================================
  // **O `tocando` em `0` nao apaga nada: ele deixa as barras no meio.**
  // *Um visualizador que some ao pausar parece um defeito; um que "assenta"
  // parece um estado.*
  //
  // ***O `piso` que aqui vivia partiu-se em `pisoDoRaio` e `fracaoDaBase`,
  // e os dois sobem para junto do `raioBase`*** *— *porque a linha do eixo e'
  // desenhada antes deste ponto, e uma declaracao tardia da'
  // `ReferenceError: Cannot access before initialization`.*
  // =====================================================================
  // =====================================================================
  // 2026-10-25 — O `meio` EFETIVO, calculado UMA vez (fora do laco)
  // =====================================================================
  // O `comprimento` e' por barra, mas o `raioDoCanvas` e o `meioEfetivo`
  // sao do DESENHO. Declarados dentro do laco davam SyntaxError:
  //   Identifier 'raioDoCanvas' has already been declared
  const raioDoCanvas = Math.min(largura, altura) / 2;
  // ===================================================================
  // 2026-10-25 — O `meio` RECUA O QUE A BARRA **MAXIMA** PRECISA
  // ===================================================================
  // ***A primeira versao desta correcao recuava so' a barra MINIMA — e
  // anulou-se a si propria:***
  //
  //     `meioEfetivo = raio - 3 - amplitude - espessura/2`   -> 230,79
  //     `r0max       = meioEfetivo + amplitude + espessura/2` -> 234,50
  //     `tecto       = raio - 3 - r0max`                      -> ** 0,00 **
  //
  // > ### ***"Recuei o `meio` exactamente o que o tecto ia dar. O tecto ficou
  // > ### zero — e as barras do anel passaram a ser PONTOS."***
  //
  // **E o print mostrou-o:** *o `redondo-circular-barras-espelhado.png` com
  // pontinhos rosas onde antes havia capsulas.*
  //
  // **A conta certa: o `meio` recua o COMPRIMENTO MAXIMO**, *para a barra mais
  // alta caber inteira, com `3 px` de folga.*
  // ===================================================================
  // ===================================================================
  // 2026-10-25 — E O HALO USA ESTE MESMO `meioEfetivo`
  // ===================================================================
  // ***O `desenharOHalo` calculava o `bordaLinha` com o `m.meio` CRU*** — *e o
  // `m.meio` deixa so' `0,75 px` ate' a borda do canvas.*
  //
  // MEDIDO, `L=475`:
  //     `bordaLinha = 236.75`  e o `meiaLargura` = **237.5**
  //     o `sigmaQueCabe` = **-1.364**   <<< **negativo: nao ha' espaco nenhum**
  //     e o halo cortava **20,42 px** com `bater=1`
  //
  // > ### ***"O halo por fora de um anel que ja' toca a borda nao tem espaco — a
  // > ### menos que o anel seja mais pequeno. E' a QUARTA vez que o mesmo numero
  // > ### (`meio`) precisa de recuar para o desenho caber."***
  //
  // **O `meioEfetivo` e' o `meio` que as barras ja' usam** — *e passa a ser o do
  // halo tambem, exportado para o `desenharOHalo` o receber.*
  // ===================================================================
  // ===================================================================
  // 2026-10-26 — **O `meioEfetivo` PASSA A VIR DA FONTE UNICA**
  // ===================================================================
  // ***Aqui estava a SEGUNDA copia da conta.*** *O `desenhar` recalculava o
  // `meioEfetivo` inline, em vez de chamar o `meioEfetivoDoAnel` — e as duas
  // formulas iam divergir no dia em que uma fosse corrigida.*
  //
  // **E foi o que aconteceu hoje:** *a fonte unica ganhou o raio da ponta
  // redonda (`larguraBarra / 2`), e esta copia nao o tinha.*
  //
  // > ### ***"Quando o defeito e' um padrao, corrigi-lo num sitio nao e'
  // > ### corrigi-lo. — a nota de 25/10 ja' o tinha escrito."***
  //
  // **Agora as duas leem do mesmo sitio**, e o `n` vai com elas.
  // ===================================================================
  // 2026-10-27 — a geometria do anel e' lida UMA vez por quadro (fonte unica).
  const geo = circular ? geometriaDoAnel(largura, altura, n, ladoDoAro, corte, forma) : null;
  // ***O `geo` E' `null` FORA DO `circular`.*** *Duas vezes nesta sessao um
  // sitio leu-o sem guarda e rebentou o `normal`. *Em vez de uma guarda por
  // cada leitura, fica aqui o valor SEGURO, calculado uma vez.*
  // =======================================================================
        // 2026-10-27 - ***O `normal` NUNCA TEVE LARGURA PROPRIA***
        // =======================================================================
        // *MEDIDO (`os-outros-modos-de-agora.mjs`):*
        //
        //     `curva` .. `normal|barras` .. `["5.4","2.2","1.5"]`
        //
        // ***As tres sao o HALO a multiplicar uma barra de `1,5`:***
        //
        //     `1,5 * 3,6 = 5,4`   (*o bloom*)
        //     `1,5 * 1,45 = 2,2`  (*o halo*)
        //     `1,5`               (*a barra*)
        //
        // > ### ***"O `normal` nunca teve largura propria: ficou com o `1,5` que
        // > ### eu pus como valor de emergencia quando corrigi o anel.***
        // > ### *A correccao da ronda 10 foi so' para o `circular`."***
        //
        // ***A cura: o `normal` deriva a largura do PASSO EM PIXELS*** — *como
        // o anel, mas com outra razao:*
        //
        //     `passo` do painel .. `largura / n`   (*475 / 48 = 9,9 px*)
        //     `larguraBarra` ..... `passo * 0,55`  (*5,4 px*)
        //
        // *O `0,55` e' o `barSpace` deles para o modo horizontal — *nao o `0,28`
        // do anel, porque num painel as barras nao sao 48 num circulo: tem de
        // ter presenca.*
        // =======================================================================
        const larguraBarraSegura = circular
          ? geo.larguraBarra
          : Math.max(1.5, (largura / Math.max(1, n)) * 0.55);
  // ***O `passo` EM PIXELS*** - *e nao em radianos.*
  // *O `tetoDoHalo` dividia pelo `passo` da L2439, que esta' em
  // RADIANOS (`0,13`), e o `larguraFita` em PIXELS (`8,54`):
  // `0,13 / 8,54 = 0,015`, e o `Math.max(1, ...)` fazia o tecto
  // valer **`1`** — *o halo ficava cortado a' largura da barra.*
  // *E' o mesmo `#301` da ronda 10: corrigi o consumidor e deixei o
  // divisor.*
  const passoEmPixelsSeguro = circular && geo ? geo.passo : 0;

  const meioEfetivo = circular ? geo.meioEfetivo : 0;
  meioEfetivoGuardado = meioEfetivo;
  usarOMeioEfetivo = true;

  // =======================================================================
  // 2026-10-27 — ***DOIS DESENHOS DA MESMA ONDA, E OS DOIS CORRIAM***
  // =======================================================================
  // *O `circular|onda` desenhava **duas** ondas:*
  //
  //     o `squiggle` (L2141-2239) .... `r = m.meio + m.amplitude * sin(...)`
  //                                   *com o perfil, o halo e o `closePath`*
  //     este ramo (L2498) ............ `r = meioEfetivo + v`
  //                                   *com o `v` a somar ao primeiro*
  //
  // *E o print do operador mostrou o resultado:* **uma senoide fina e, por cima,
  // um bico** onde o `v` e a senoide coincidiam.*
  //
  // > ### ***"O `Circle 2` do `signal()` e o `Line` do `audioMotion` nao se
  // > ### somam: ou e' uma senoide, ou e' o espectro."***
  // > ### *Eu somei os dois.*
  //
  // *A decisao:* **o `circular` usa o `squiggle`** (tem perfil, halo e fecha o
  // caminho), e **o painel usa esta ramo** (tem o preenchimento e o eixo).
  // =======================================================================
  if (forma === 'onda' && !circular) {
    // -------------------------------------------------------------------
    // A ONDA - uma linha so, que sobe e desce
    // -------------------------------------------------------------------
    ctx.beginPath();
    // =====================================================================
    // 2026-10-27 — OS PONTOS DA ONDA FICAM GUARDADOS
    // =====================================================================
    // *O preenchimento precisa dos MESMOS pontos, e o `folgaDaOnda`/`passoX`
    // sao `const` DENTRO do laco* — *tentar le-los depois deu
    // `ReferenceError: folgaDaOnda is not defined`.*
    //
    // **Por isso o laco guarda os pontos, e quem desenha o preenchimento e' o
    // que os recebe.** *Uma lista, uma verdade — e nao duas contas iguais em
    // sitios diferentes (`#301`).*
    // =====================================================================
    const pontosDaOnda = [];
    for (let i = 0; i < n; i++) {
      const a = circular
        ? (i / n) * 2 * Math.PI + fase
        : (i / (n - 1)) * Math.PI * 2;
      // ===============================================================
      // 2026-10-26 — *a ONDA tambem passa a ter EIXO*
      // ===============================================================
      // ***Era `altura - v * altura`, com `v` a subir de `piso = 0,02`.***
      // *Logo a onda vivia entre `0,98h` e `0,56h` — *a metade de baixo do
      // canvas ficava vazia, e a linha parecia flutuar no ar.*
      //
      // **Agora a onda centra no MESMO eixo das barras** (`fracaoDaBase`), e
      // o `v` vira um **desvio com sinal** — *sobe e desce, como o nome diz.*
      // *E' a mesma ideia do `EqualizerCurve.qml` deles: «`(g − 0.5) * 2`, de
      // −1 a +1» — *e nao um `0..1` que so' cresce.*
      // ===============================================================
      // ===============================================================
      // 2026-10-26 — *E AGORA O `modo` CHEGA TAMBEM A' ONDA DO `normal`*
      // ===============================================================
      // ***O `desvioDaOnda` nao consultava o `continuo`.*** *Logo a onda era
      // **espelhada nos dois modos** — *e a sonda `as-combinacoes-medidas.mjs`
      // mediu-o: com `normal|onda`, o `caixa` era `[0,97,599,427]` no
      // `espelhado` e `[0,97,599,427]` no `continuo`.*
      //
      //     ***"Duas linhas IDENTICAS em modos diferentes."***
      //
      // *E' o mesmo defeito que o painel da `curva` tinha:* **a preferencia
      // chegava ao desenho e o desenho nao a lia.**
      //
      // **A leitura e' a mesma do `desenharCurvaAgora`**, *para os dois modos
      // quererem dizer a mesma coisa nos tres estilos:*
      //
      //     `espelhado` ... o desvio COM SINAL — sobe e desce do eixo
      //     `continuo` .... a leitura `0..1` — *a onda assenta na base e sobe*
      //
      // > ### ***"O `modo` e' uma preferencia do utilizador, e nao um detalhe
      // > ### de um so' estilo."***
      // ===============================================================
      const bruto = Math.max(0, Math.min(1, alturas[i]));
      const desvioDaOnda = continuo ? bruto - 0.5 : (bruto - 0.5) * 2;
      // ===============================================================
      // 2026-10-26 — *E A ONDA TAMBEM DEIXA DE DESENHAR EM SILENCIO*
      // ===============================================================
      // ***A medida do `cruzado.mjs` vale para os TRES estilos:*** *com as 48
      // bandas a zero o desenho pinta `15503 px` de tinta — *a mesma coroa.*
      //
      // *Aqui o defeito tem a mesma forma do `circular` das barras:* *o
      // `Math.max(pisoDoRaio, bruto)` forca um minimo (`0,35`) que existe
      // **independentemente do sinal** — *e como e' constante, as 48 bandas
      // da onda colapsam no mesmo valor.*
      //
      // **Com o `bruto` a zero a onda assenta no `r0`** *— e nao a `0,35` de
      // raio acima dele.*
      // ===============================================================
      // 2026-10-27 — ***A ONDA DO ANEL ERA UM FIO DE 6,8 px***
      // ===============================================================
      // *Do print do operador (`circular|onda` na vitrine, capa de `263 px`):*
      //
      //     «um fio fino cor-de-rosa ondulado a' volta da capa, e nada mais»
      //
      // *A conta era:*
      //
      //     `v = pisoDoRaio + bruto * tocando * m.amplitude * 3`
      //       `= 0,14 + bruto * 2,28 * 3 = ** ate' 6,84 px **`
      //
      // ***`6,8 px` num raio de `143` e' `4,8 %` — e por isso e' um fio.***
      // *O `SquiggleRing.qml` do `swiftify` tem `amplitude 2.0` porque **e' um
      // anel decorativo, e nao um visualizador** — *e nos copiamos o decoro e
      // chamamos-lhe visualizador.*
      //
      // -----------------------------------------------------------------
      // A REFERENCIA QUE REAGE AO SOM
      // -----------------------------------------------------------------
      //     o `Line` do `audioMotion` ...... a linha sobe e desce com o ESPECTRO
      //     o `waveform()` do AudioVisualKit  a onda preenche a area, com gradiente
      //
      // ***E o espaco existe:*** *a coroa entre a capa (`132`) e o canvas
      // (`237`) tem `105 px`, e a onda usava `6,8`.*
      //
      // -----------------------------------------------------------------
      // O QUE ESTE `52` E'
      // -----------------------------------------------------------------
      // *Metade da coroa.* *Assim a onda ocupa de `132` a `184` px, e a outra
      // metade fica livre para o halo respirar.*
      // *E ja' nao ha' `pisoDoRaio` somado: **com o `bruto` a zero a onda
      // assenta no raio da capa**, e nao `0,14` acima.*
      // ===============================================================
      const v = circular
        ? (bruto > 0 ? Math.min(1, bruto) * tocando * 52 : 0)
        : desvioDaOnda * tocando * (altura * 0.42) * (bruto > 0 ? 1 : 0);
      // =================================================================
      // 2026-10-27 — ***E A ONDA TINHA O MESMO DEFEITO DO EIXO***
      // =================================================================
      // ***MEDIDO: `normal|onda|continuo` = `2.108 px` — o PIOR dos doze.***
      //
      // *E a causa e' a mesma das barras do `espelhado`, no mesmo dia:*
      //
      //     o disco ocupa ....... `y 4 .. 476` num canvas de `480`
      //     a onda vivia em ...... `y 137 .. 324`   ** DENTRO do disco **
      //
      // **O `normal` recorta o disco.** *A onda inteira caia no recorte, e o
      // que sobrava eram `2.108 px` nas pontas.*
      //
      // -----------------------------------------------------------------
      // A CONTA, com `altura = 480` e `bruto = 0,5`:
      // -----------------------------------------------------------------
      //     `desvioDaOnda` ... `bruto − 0,5` = `0`      -> `v = 0`
      //     `y` ............. `240 − 0`    = ** `240` **  <- o centro
      //     *e a oscilacao e' `±0,5 × 0,42 × 480 = ±100 px`*  -> `140 .. 340`
      //
      // *Logo a onda vivia numa faixa de `200 px` em volta do MEIO — *e o
      // meio e' o centro do disco.*
      //
      // > ### ***"A onda oscilava em volta de um eixo que o disco apaga.***
      // > ### *O `continuo` devia assentar no chao e subir — *e estava a
      // > ### assentar no centro e a subir para dentro da capa."***
      //
      // -----------------------------------------------------------------
      // A CURA — a mesma do eixo das barras, e a mesma do `swiftify`
      // -----------------------------------------------------------------
      // *Com disco, o `continuo` **assenta no chao** e sobe:*
      //
      //     `espelhado` ... o desvio COM sinal, em volta do MEIO (como sempre)
      //     `continuo` .... `0..1` a partir do CHAO                ** novo **
      //
      // *E o `espelhado` fica como esta'* — *ele oscila em volta do meio de
      // proposito, e o preco de o disco lhe cortar o miolo e' o mesmo que a
      // barra do `espelhado` ja' paga: o desenho le-se pelo que sai.*
      // (*E o `espelhado` da onda mede `4.530 px` contra os `2.108` do
      // `continuo` — *logo o espelhado, com o eixo no meio, ja' vive melhor
      // nele do que o continuo vivia.*)
      // =================================================================
      const haDiscoNaOnda = !circular
        && typeof Path2D === 'function' && typeof ctx?.clip === 'function';
      // *A espessura do traco da onda* — a MESMA que o `ctx.lineWidth` usa
      // duas linhas abaixo (`Math.max(1.5, largura * 0.006)`). A ponta redonda
      // estende metade dela para la' do ponto, e e' o que o chao desconta.
      const espessuraDaOnda = Math.max(1.5, largura * 0.006);
      // *O `y` da onda, com o chao como referencia quando ha' disco.*
      const yDaOnda = (altura - fracaoDaBase * altura) - v;
      const yFinal = (haDiscoNaOnda && continuo)
        // *A leitura `0..1` a partir do chao: `bruto = 0` assenta, `1` enche.*
        ? (altura - espessuraDaOnda / 2) - bruto * tocando * (altura * 0.82)
        : yDaOnda;
      // =================================================================
      // 2026-10-26 — *A ONDA NAO PODE NASCER NA BORDA DO CANVAS*
      // =================================================================
      // ***Era `x = i * passoX`, com `passoX = largura / (n - 1)`*** — *e
      // isso poe o primeiro ponto em `x = 0` e o ultimo em `x = largura`,
      // **exactamente nas bordas**.*
      //
      // *Com `lineCap: 'round'` e `lineWidth = largura * 0,006` (** `3,6 px` **
      // num canvas de `600`), o traco estende `lineWidth / 2 = 1,8 px` para
      // la' de cada ponta* — *logo o desenho sai do canvas pela esquerda e
      // pela direita.*
      //
      // -----------------------------------------------------------------
      // MEDIDO — *e o criterio que o apanhou e' o da FORMA do alfa*
      // -----------------------------------------------------------------
      //     `normal|onda` ... borda `78`  `[esq 51 · dir 27]`
      //     alfa nas colunas `0, 1` .... ** `255 -> 255` **
      //
      // > ### ***"Um corte NAO cresce para dentro: *a coluna `0` fica
      // > ### **saturada**, e a coluna `1` tem o mesmo — *porque o desenho
      // > ### foi decapitado ali, e nao afinado."***
      //
      // *E compare-se com o irmao `normal|barras`, que no mesmo canvas da'
      // `160 -> 202`:* **esse cresce, logo encosta; este nao cresce, logo corta.**
      //
      // -----------------------------------------------------------------
      // A CORRECCAO — *a mesma que a barra do `continuo` ja' levou*
      // -----------------------------------------------------------------
      // *O primeiro e o ultimo ponto recuam `raioDaPontaOnda` = `lineWidth / 2`,
      // e o `passoX` distribui os `n` pontos pelo espaco que sobra:*
      //
      //     `x = folga + i * passoX`, com `passoX = (largura − 2*folga) / (n − 1)`
      //
      // *Assim o traco — ponta redonda incluida — fica **dentro** do canvas,
      // e a onda continua a ocupar a largura toda que lhe pertence.*
      // =================================================================
      const folgaDaOnda = Math.max(1.5, largura * 0.006) / 2 + 1;
      const passoX = (largura - 2 * folgaDaOnda) / Math.max(1, n - 1);
      const x = circular ? cx + (meioEfetivo + v) * Math.cos(a) : folgaDaOnda + i * passoX;
      const y = circular
        ? cy + (meioEfetivo + v) * Math.sin(a)
        : yFinal;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      // *O ponto fica guardado para o preenchimento — que vive FORA do laco.*
      if (!circular) pontosDaOnda.push({ x, y });
    }
    if (circular) ctx.closePath();
    // =====================================================================
    // 2026-10-27 — ***A ONDA GANHA CORPO: o preenchimento sob a linha***
    // =====================================================================
    // ***MEDIDO, depois de o eixo descer ao chao:*** *a onda passou a cobrir
    // `y 83..444` (antes `137..324`), *mas a tinta por coluna ficou em
    // **3 a 9 px** — *a espessura do traco.*
    //
    // > ### ***"O manual V3 chama-lhe «um simples risco solto atras do disco».***
    // > ### *E um traco de `2,9 px` numa area de `360` e' exactamente isso."***
    //
    // *O manual pede tres coisas, e esta' e' a primeira:*
    //
    //     «deve haver montanhas/volume **tambem abaixo da linha**»
    //     «pode haver **preenchimento/gradiente** abaixo da curva»
    //     «a curva nao pode parecer um simples risco solto»
    //
    // ---------------------------------------------------------------------
    // O QUE SE PREENCHE — e so' no `normal`, e so' no `continuo`
    // ---------------------------------------------------------------------
    //     `circular` .... nao: ali o anel e' um traco fechado por definicao
    //     `espelhado` ... nao: ele oscila em volta do MEIO, *e um preenchimento
    //                     ate' o meio pintaria metade do canvas de cor chapada*
    //     `continuo` .... **sim**: *a onda assenta no chao e sobe — *e o que
    //                     esta' entre a linha e o chao E' o volume do som.*
    //
    // *E' a mesma leitura do `curva|barras|continuo`, que e' o desenho que
    // presta dos doze (`81.805 px`):* **base no chao, preenchimento, gradiente.**
    // =====================================================================
    // O `haDiscoNaOnda` e' `const` DENTRO do laco — aqui fora nao existe.
    // *A condicao e' refeita, e nao capturada:* e' a mesma expressao, e o
    // `circular`/`continuo` ja' sao do escopo de fora.
    const haDiscoAqui = !circular
      && typeof Path2D === 'function' && typeof ctx?.clip === 'function';
    const preencheAOnda = !circular && continuo && haDiscoAqui
      && pontosDaOnda.length >= 2;
    if (preencheAOnda && typeof ctx.createLinearGradient === 'function') {
      // *O caminho do preenchimento fecha no CHAO, e usa os PONTOS DO LACO.*
      ctx.beginPath();
      ctx.moveTo(pontosDaOnda[0].x, pontosDaOnda[0].y);
      for (let k = 1; k < pontosDaOnda.length; k++) {
        ctx.lineTo(pontosDaOnda[k].x, pontosDaOnda[k].y);
      }
      const ultimo = pontosDaOnda[pontosDaOnda.length - 1];
      ctx.lineTo(ultimo.x, altura);
      ctx.lineTo(pontosDaOnda[0].x, altura);
      ctx.closePath();

      // *O gradiente corre do CUME ate' o CHAO* — a mesma correcao que o
      // `desenharCurvaAgora` levou em 26/10: *a cor mais forte no ponto mais
      // alto da tinta, e a mais fraca na base.*
      const cume = Math.min(...pontosDaOnda.map((pt) => pt.y));
      const grad = ctx.createLinearGradient(0, cume, 0, altura);
      // *O `0,34` e' o mesmo alfa do `curva`.* `cor` pode vir como hex ou rgba;
      // *se nao for nenhum dos dois, o branco translucido assume* — *a mesma
      // guarda do `comAlfa`, e nao uma segunda.*
      grad.addColorStop(0, comAlfa(cor, ALFA_DO_CUME));
      grad.addColorStop(1, comAlfa(cor, ALFA_DO_PISO));
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      // *E a linha volta por cima do preenchimento* — *sem isto o `stroke`
      // anterior ficaria por baixo e o cume perderia o contorno.*
      // *Os pontos sao OS MESMOS do laco — nao uma segunda conta.*
      ctx.beginPath();
      ctx.moveTo(pontosDaOnda[0].x, pontosDaOnda[0].y);
      for (let k = 1; k < pontosDaOnda.length; k++) {
        ctx.lineTo(pontosDaOnda[k].x, pontosDaOnda[k].y);
      }
    }
    // =====================================================================
    // 2026-10-27 - ***A ONDA DO PAINEL GANHA PERFIL***
    // =====================================================================
    // *O `squiggle` (o anel) ganhou o conico na ronda anterior.*
    //
    // ***E o `normal|onda` ficou igual:*** *`1 -> 1` gradientes.*
    //
    //     L2132  `ctx.strokeStyle = cor;`   <- *o `squiggle` — **corrigido***
    //     L2590  `ctx.strokeStyle = cor;`   <- *a onda do PAINEL — **ficou***
    //
    // > ### ***"Dois `strokeStyle` no mesmo ficheiro, e eu a corrigir um."***
    // > ### *Decima variante do `#301`.*
    //
    // *A cura e' a do `curva`:* **o cume cheio, a base a `55 %` de luz.**
    // *E o `cume` ja' esta' calculado acima (L2569) — *nenhum nome novo.*
    // =====================================================================
    let pincelDaOndaDoPainel = cor;
    if (typeof ctx.createLinearGradient === 'function' && pontosDaOnda.length >= 2) {
      const cumeDoPincel = Math.min(...pontosDaOnda.map((pt) => pt.y));
      const perfilDaOnda = ctx.createLinearGradient(0, cumeDoPincel, 0, altura);
      perfilDaOnda.addColorStop(0, cor);
      perfilDaOnda.addColorStop(1, escurecer(cor, 0.55));
      pincelDaOndaDoPainel = perfilDaOnda;
    }
    ctx.strokeStyle = pincelDaOndaDoPainel;
    ctx.lineWidth = Math.max(1.5, largura * 0.006);
    ctx.stroke();
    desenhadas++;
  } else if (forma === 'barras') {
    // -------------------------------------------------------------------
    // AS BARRAS
    // -------------------------------------------------------------------
    // =====================================================================
    // 2026-10-27 — ***E O `else` PRECISA DA `forma` TAMBÉM***
    // =====================================================================
    // *Era `} else {` — *o `else` de `if (forma === 'onda' && !circular)`.*
    //
    // ***E o `circular|onda` caía aqui:*** *a condição era falsa (o `!circular`),
    // logo o `else` corria — *e desenhava as `144` barras do anel por cima da
    // onda.*
    //
    // *MEDIDO (`o-stack-da-onda-na-sonda.mjs`): **`145` traços** — *`1` de `901`
    // pontos (a onda) e **`144`** de `2` pontos, a `L4316` e a `L4358`.*
    //
    // > ### ***"Acrescentei uma condição e criei um `else` que não devia
    // > ### existir. *A cunha que eu via era o ramo das barras."***
    //
    // *Com a `forma` explícita, o `circular|onda` desenha **só** o squiggle —
    // *e o `else` deixa de apanhar quem não lhe pertence.*
    // =====================================================================
    const passo = circular ? (2 * Math.PI) / n : largura / n;
    // =====================================================================
    // 2026-10-25 — A LARGURA DA BARRA VEM DO ESPACO, E NAO DA ESPESSURA DO ANEL
    // =====================================================================
    // ***Era `Math.max(1, m.espessura * 0.8)`.*** *Com a espessura antiga
    // (`9.28`) dava `7.4 px`; **com a espessura nova (`2.4`) da' `1.92 px`** —
    // *abaixo do minimo que o proprio codigo se proibia duas linhas acima.*
    //
    // MEDIDO num anel de `meio = 233`:
    //
    //     circunferencia ..... ** 1464 px **
    //     48 barras × 1.92 ... ** 92 px de tinta **   ->  ** 6.3% ** do anel
    //
    // > ### ***"E o `#1283`: *as barras nao eram «finas»: eram 6% do anel.
    // > ### Nao se viam porque nao havia o que ver."***
    //
    // ***E a formula deles nao depende do anel nenhum*** *— `SpectrumItem.cpp:647`:*
    //
    //     `barWidth = (W − spacing × (N−1)) / N`
    //
    // *O **espaco disponivel** e' que decide, menos o espaco entre barras.*
    // **O `2.6` e' o `spacing` deles (`SpectrumStyle.h:18`), e nao um numero
    // inventado aqui.**
    //
    // Com `meio = 233`, `n = 48`: `(2π·233)/48 − 2.6 = ** 27.9 px **` — *e as
    // 48 barras passam a ocupar **91%** do anel.*
    // =====================================================================
    // =====================================================================
    // 2026-10-25 — `barSpace 0.30`, PORQUE 91% DE TINTA NAO TEM TEXTURA
    // =====================================================================
    // ***O `− 2.6` deu `27.9 px` num passo de `30.5`*** — *91% de ocupacao.*
    // **E o resultado le-se como uma parede de barras, nao como um anel.**
    //
    // ***A pesquisa (audioMotion-analyzer v4.5.4) diz o contrario:***
    //
    //     `barSpace` default ** `0.1` ** (*fraccao da banda*) — *e a receita
    //     R1 pede ** `0.30` **: «barSpace 0.3 + gradiente por posicao resolve
    //     os dois [falta de textura e cor chapada]».*
    //
    // *E a formula fica a deles, sem px absolutos:*
    //
    //     `largura = passo × (1 − barSpace)`   *— 30% de ar entre barras*
    //
    // Com `meio = 233`, `n = 48`: `passo = 30.5`, **`largura = 21.3`** — *e as
    // barras passam a **70%** do anel, com **30% de vao**.*
    // =====================================================================
    const larguraBarra = circular
      ? geo.larguraBarra
      : Math.max(1, passo * 0.62);
    // =====================================================================
    // 2026-10-25 — A COR POR ANGULO, E NAO UM GRADIENTE VERTICAL FIXO
    // =====================================================================
    // ***O `criarGradiente(ctx, 0, altura, 0, 0, cor)` faz um gradiente
    // **vertical**, e no anel as barras sao **radiais** — *logo a cor nao varia
    // ao longo da volta.* **Toda a volta fica da mesma cor, e isso e' «uma cor
    // so», que e' o que o operador chama «caido».**
    //
    // ***O `swiftify` colore o anel PELO ANGULO*** *(`SpectrumItem.cpp:823-833`:
    // `position = point/points*colorCount`), e o `progress` deles e'*
    // *`1 − |2t − 1|` (`:362-370`).*
    //
    // **E a receita R1 do audioMotion:** *«cor **POR POSICAO (angulo), NUNCA por
    // nivel** — gradiente `hsl(200 85% 62%)` -> `hsl(320 85% 62%)`».*
    //
    // > ### ***"O `hsl` com saturacao `85%` (e nao `100%`) e' o tecto pratico:**
    // > ### *acima disso o croma satura e a cor «grita».»***
    // =====================================================================
    const corDaBarra = (indice) => {
      if (!circular) return cor;
      // ***O `#1544`: a cor SAI do `cor` — *que e' o `--brand` do tema.***
      // *Ate' 26/10 isto era `hsl(340Â° â€¦)` escrito à mao — *rosa em qualquer
      // tema. *Ver `corDaBarraDoAnel` para a medicao que o mostrou.*
      return corDaBarraDoAnel(indice, n, cor);
    };
    ctx.lineWidth = larguraBarra;

    // =====================================================================
    // O `#1283` â€” *e as BARRAS ganham o brilho que a `curva` ja tinha*
    // =====================================================================
    // ***E foi ele que o pediu, com estas palavras:***
    //
    // > ### ***"queria que fosse similar ao do switify â€” *os nossos tÃ£o **bem
    // > ### feios** *os das **barras** e os das **linhas**â€¦"***
    //
    // ---------------------------------------------------------------------
    // MEDIDO â€” *e o defeito tem numero*
    // ---------------------------------------------------------------------
    //     ** no `swiftify` (`SpectrumStyle.h`):** *`immersive()`
    //         ** `glowOpacity = 0.48` ** Â· ** `glowRadius = 5` **
    //         *`ring()`: `0.50` / `4`   Â·   *`equalizer()`: `0.85` / `9`*
    //
    //     ** e no Roquetify:** *as barras tinham ** `shadowBlur`: ZERO ** *
    //         *â€” *enquanto a `curva` ja tinha **`[[11, 0.12], [5, 0.3]]`***
    //
    // > ### ***"E o `#1272`: *as bandas estÃ£o **certas** (`48`, e o `swiftify`
    // > ### usa `48` no `continuous`) â€” *e o defeito **nÃ£o** Ã© a quantidade â€”
    // > ### *Ã© que **nas barras nÃ£o havia brilho**."***
    //
    // > ### ***"E o `#1280`: *as barras **jÃ¡ sÃ£o traÃ§os** com `lineCap`
    // > ### redondo (`L564`) â€” *e logo sÃ³ falta o **brilho**."***
    //
    // ---------------------------------------------------------------------
    // E O BRILHO E **PROPORCIONAL** â€” *e nao um `11` fixo*
    // ---------------------------------------------------------------------
    // ***O `#1284`:*** *as barras do **anel** sÃ£o finas (`m.espessura * 0.8`)
    // *â€” *e um `11` fixo taparia o desenho inteiro.*
    //
    //     ** 1a passada ** ... `larguraBarra * 2.6`, *alfa `0.10`*
    //     ** 2a passada ** ... `larguraBarra * 1.7`, *alfa `0.26`*
    //
    // *E Ã© a **mesma** ideia da `curva` (`L210`) â€” *duas passadas largas e
    // fracas â€” *e **nÃ£o** `shadowBlur`, que o `#1160` jÃ¡ proibiu.*
    //
    // ***E as passadas vivem **fora** da funÃ§Ã£o*** *â€” *exportadas â€” *para a
    // guarda as **ler** em vez de as repetir (`#1293`).*
    // =====================================================================
    // =====================================================================
    // 2026-10-25 — NO DISCO, AS BARRAS FICAM **FORA** DO RECORTE DA CAPA
    // =====================================================================
    // ***O print `redondo-normal-barras-espelhado.png` mostrou-o:*** *as barras
    // do `normal` sobem de `x:0` a `x:largura`, **por tras da capa** — e o que se
    // ve sao **duas colunas** de cada lado do disco, com a metade de dentro
    // escondida pela imagem.*
    //
    // **O `z-index` esta' certo (`canvas 0`, `capa 1`)** — *o efeito nao passa por
    // cima; ele e' **cortado ao meio** pelo disco, e o que sobra nao se le.*
    //
    // ***E o `SpectrumItem.cpp:678-681` deles diz o contrario:***
    //
    //     *«the feet stand **under** the cover, so its wavy cut is where the bars
    //     appear, and they rise through the gap and past the line; the cover
    //     hides the rest»*
    //
    // > ### ***"No Swiftify as barras vivem **fora** do recorte — nascem debaixo
    // > ### dele e crescem para o exterior. O que esta' dentro, a capa esconde; e
    // > ### o desenho le-se porque o lado de fora esta' inteiro."***
    //
    // **Agora, quando a capa e' um disco, o `normal` desenha so' FORA do
    // `caminhoDaCapa`** — *com a regra `evenodd`: o rect do canvas **menos** o
    // recorte da capa.*
    //
    // *E a guarda `typeof Path2D` mantem os testes a funcionar, porque o `ctx`
    // falso nao tem `clip`.*
    // =====================================================================
    const cortaForaDoDisco =
      circular && forma === 'barras' && typeof Path2D === 'function' && typeof ctx?.clip === 'function';
    if (!circular && typeof Path2D === 'function' && typeof ctx?.clip === 'function') {
      // *O buraco e' a CAPA, e nao o canvas* — *ver o `ladoDoAro` acima.*
      const ladoDaCapa = ladoDoAro ?? Math.min(largura, altura);
      const { path } = caminhoDaCapa(ladoDaCapa, ladoDaCapa, 0);
      const fora = new Path2D();
      fora.rect(0, 0, largura, altura);       // o canvas inteiro
      fora.addPath(new Path2D(path));         // MENOS o recorte da capa (evenodd)
      ctx.save();
      ctx.clip(fora, 'evenodd');
    }
    const pontasDoAnel = [];
    const pontasLinha = [];
    const rastreador = garantirRastreadorDePicos(n);
    interpolarParabolico(alturas, bufferPerceptual);
    const agoraPicos = (typeof performance !== 'undefined' && performance.now)
      ? performance.now()
      : Date.now();
    const dtPicos = Number.isFinite(dtMs) && dtMs > 0
      ? dtMs
      : (ultimoInstantePicos > 0
          ? Math.max(4, Math.min(60, agoraPicos - ultimoInstantePicos))
          : 1000 / 60);
    ultimoInstantePicos = agoraPicos;
    for (let i = 0; i < n; i++) {
      const nivelBanda = circular
        ? amostrarBandaRadialSimetrica(bufferPerceptual, i, n)
        : bufferPerceptual[i];
      bufferAlturasPicos[i] = nivelBanda * (tocando ? 1 : 0);
    }
    const picosDasBarras = rastreador.atualizar(bufferAlturasPicos, dtPicos);
    try {
      for (let i = 0; i < n; i++) {
        // ===============================================================
        // 2026-10-26 — O `v` PASSA A SER UM DESVIO COM SINAL, no `normal`
        // ===============================================================
        // ***Era `piso + max(0, alturas[i]) * tocando`*** — *um `0..1` que
        // **so' cresce**, e que a barra convertia em comprimento para cima.*
        //
        // **Agora, no `normal`, o `v` e' `(g − 0.5) * 2`** — *de `−1` a `+1`,
        // com o ZERO no meio do eixo.*
        //
        // > ### ***"E o SINAL passa a decidir o LADO — *que e' exactamente o
        // > ### que o `desenharSegmentos` ja' faz desde o `#122`: `desvio =
        // > ### (ganho − 0.5) * 2`, e `paraCima = desvio >= 0`."***
        //
        // ***E o `modo`, finalmente, chega ao `normal`:***
        //
        //     `espelhado` ... *cresce do EIXO para os dois lados (o `#1147`)*
        //     `continuo` .... *cresce da borda de baixo ate' a altura — *a
        //         barra inteira, como o `VerticalFader` no `Continuous`.*
        //
        // *E no `circular` o `v` fica o que era: um deslocamento radial sem
        // sinal, porque ali o `modo` ja' e' tratado pelo `curva`.*
        // ===============================================================
        const bruto = circular
          ? amostrarBandaRadialSimetrica(alturas, i, n)
          : Math.max(0, Math.min(1, alturas[i]));
        const desvio = (bruto - 0.5) * 2;
        // ===============================================================
        // 2026-10-26 — *O `v` DO `continuo` PASSA A SER O DESVIO, E NAO O BRUTO*
        // ===============================================================
        // ***Era `(continuo ? bruto : desvio)`*** — *o bruto vive em `0..1`,
        // logo com `bruto = 0` a barra ainda media `larguraBarra`, *e a barra
        // «assentada» nao era um ponto: era um bloco.*
        //
        // **Pior: o `continuo` e o `espelhado` davam o MESMO comprimento**, *por
        // caminhos diferentes — *e o desenho ficava igual nos dois modos.*
        //
        //     `bruto` .... `0 .. 1`  ->  `|v|` ... `0 .. 1`
        //     `desvio` ... `-1 .. 1` ->  `|v|` ... `0 .. 1`   ** o mesmo **
        //
        // ***Agora o `v` do `continuo` e' `(bruto + 1) / 2`*** *— *a leitura
        // `0..1` que RESPEITA o genero: com silencio assenta no chao
        // (`comprimento = larguraBarra`), e com sinal cheio enche o canvas.*
        //
        // > ### ***"E' a mesma leitura do `desenharCurvaAgora`: *o `espelhado`
        // > ### usa o desvio COM SINAL e o `continuo` usa o `0..1`."***
        // ===============================================================
        // ===============================================================
        // 2026-10-26 — *O `pisoDoRaio` SOMAVA-SE DUAS VEZES, E NAO DESLOCAVA*
        // ===============================================================
        // ***Era `pisoDoRaio + Math.max(pisoDoRaio, bruto) * tocando * m.amplitude * 3`***
        // — *e o `pisoDoRaio` aparece **duas vezes** na mesma expressao.*
        //
        // ***E o `v` tinha outro problema, maior:*** *ele so' alimentava o
        // `comprimento` (o `Math.min(m.amplitude * 9 * v, ...)`) — *e **nunca**
        // o `r0`.* *Logo o `pisoDoRaio = 0,35` **nao deslocava nada**: a barra
        // nascia onde o `r0` mandasse e crescia a partir dali.*
        //
        // ---------------------------------------------------------------------
        // MEDIDO — *sonda `_o-piso-que-nao-desloca.mjs`, e o numero e' estreito*
        // ---------------------------------------------------------------------
        //     `r0` ............... `meioEfetivo + onda + espessura/2`
        //     `pisoDoRaio` ....... `0,35`  ->  `0,35 * 252,9` = ** `88,5 px` **
        //     a tinta vive entre .. ** `251,2` e `286,5` **  (uma coroa de `35 px`)
        //
        // > ### ***"A tinta nunca desce a `88 px` — *porque o `pisoDoRaio` nao
        // > ### entra no `r0`. E' um parametro com dois consumidores, e so' um
        // > ### o le'."***
        //
        // ***E o irmao disto, na onda, sempre esteve certo:***
        //
        //     onda .. `meioEfetivo + v`, com `v = pisoDoRaio + max(piso, bruto)*…`
        //     barra . `r0` = `meioEfetivo + onda + espessura/2`   ** o piso nao entra **
        //
        // **Agora o `v` do anel e' o que o nome diz** — *a leitura `0..1` do
        // nivel, sem piso nenhum somado — *e quem decide ONDE a barra nasce e'
        // o `r0`, que passa a somar o `pisoDoRaio` **uma so' vez**, nos dois
        // caminhos (o da onda e o do silencio).*
        //
        // *Assim o `pisoDoRaio` volta a querer dizer o que o comentario dele
        // diz — *«a fraccao do raio onde as barras NASCEM»* — e nao «um numero
        // que entra no comprimento».*
        // ===============================================================
        const v = circular
          ? pisoDoRaio + bruto * tocando
          : (continuo ? (bruto + 1) / 2 : desvio) * tocando;
      const a = i * passo + (circular ? fase - Math.PI / 2 : 0);
      // =====================================================================
      // O `#1506` â€” *e no anel a barra era **curta**, *e a medida di-lo*
      // =====================================================================
      // **A altura da barra: no anel ela sai PARA FORA do `squiggle`; na base,
      // ela sobe.**
      //
      // ***MEDIDO na ronda 127, com o canvas lido pixel a pixel:***
      //
      //     o canvas ........ ** `464x464` ** = `215296` amostras
      //     a TINTA ........ ** `14503` ** amostras  â€”  ** `6.7%` **
      //
      // ***E `6.7%` e pouco.*** *E a conta explica-o:*
      //
      //     `m.amplitude â‰ˆ 6.5`  ->  `6.5 * 4 = ** 26 **`  â€”  *o comprimento MAXIMO*
      //     *e com `v` tipico de `0.1..0.4` ..... ** `2.6` a `10` px **
      //     *e a `larguraBarra` do anel â‰ˆ ** `7.4` **
      //
      // > ### ***"E o `#1498`: *as opacidades subiram (`0.10`->`0.34`) *e o
      // > ### print **nao mostrou diferenca** â€” *e logo o brilho **nao era**
      // > ### o que faltava."***
      //
      // > ### ***"E o `#1504`: *o `6.7%` e o **antes** desta medida â€” *e
      // > ### qualquer mexida tem de o **subir**."***
      //
      // ***E o `swiftify` diz quanto:*** *`SpectrumStyle.h`, `ring()` â€”
      // `levelScale` e `minHeight` *â€” *e as barras deles **saem muito**,
      // *porque o `v` deles escala antes de virar comprimento.*
      //
      //     ** ANTES ** ... `m.amplitude * 4 * v`   -> *26 Â· v*
      //     ** AGORA ** ... `m.amplitude * 9 * v`   -> *58 Â· v*  *â€” *e com um
      //         **minimo de `m.amplitude`** (6.5 px), *para a barra **nunca**
      //         desaparecer quando o `v` e baixo â€” *e e o `minHeight` deles.
      //
      // > ### ***"E o `#1507`: *o minimo **nao e um truque**: *o `swiftify`
      // > ### tem `minHeight: 3` no `immersive()` *e o `equalizer()` tem
      // > ### tambem â€” *para as barras se **lerem** mesmo em silencio."***
      // =====================================================================
      // =====================================================================
      // 2026-10-25 — O ENQUADRAMENTO: NADA PODE SAIR DO CANVAS
      // =====================================================================
      // ***O operador, pela TERCEIRA vez:*** *«tambem lembre de medir os limites
      // ja reclamei 3 vezes que os efeitos estao sendo cortados nas margens».*
      //
      // ***A conta que ele nao podia ver, e que eu medi:***
      //
      //     o canvas ..................... ** 475 x 475 **
      //     o raio do canvas ............. ** 237,5 **
      //     `m.meio` (a linha do anel) ... ** 233 **
      //     `m.amplitude` ................ ** 2,28 **
      //     o comprimento maximo ......... `m.amplitude * 9 * v` -> ** 20,5 **
      //     e o r0 (a ponta da barra) .... `233 + 2.28 + 20.5` = ** 255.8 **
      //
      // > ### ***"255,8 > 237,5 — as barras do anel saiam DEZOITO pixels para
      // > ### fora do canvas, e eram cortadas pela borda."***
      //
      // **`overflow: visible` nao salva isto:** *o canvas tem um limite fisico,
      // e o que se desenha fora dele **nao existe**.* **O corte e' do proprio
      // `<canvas>`, e nao do CSS** *— por isso e' que nenhuma regra de layout
      // resolvia.*
      //
      // **Agora o comprimento tem um TECTO GEOMETRICO:** *o raio maximo menos
      // o `r0`, menos 1 px de folga.* *O ceu do anel passa a ser a borda do
      // canvas, e nao um factor arbitrario.*
      //
      // ***E no `normal` a conta e' a mesma, no eixo Y:*** *a barra mais alta
      // tem de caber entre a base e o topo, com a ponta redonda dentro.*
      // =====================================================================
      const raioDoCanvas = Math.min(largura, altura) / 2;
      // =====================================================================
      // 2026-10-26 — O TECTO DA BARRA AGORA DESCONTA A PONTA REDONDA
      // =====================================================================
      // ***A barra e' um traco com `lineCap: 'round'`.*** *O tecto antigo era
      // `raioDoCanvas - 3`, e o `- 3` era a folga — mas a ponta arredondada sai
      // `larguraBarra / 2` para alem do fim da linha, e com `larguraBarra ≈ 21`
      // isso sao `10.6 px`.*
      //
      // ***A folga real tem de ser `larguraBarra / 2 + 2`, e nao `2`.***
      //
      // MEDIDO num disco de `464`, com som a tocar: a tinta chega a `217 px` de
      // um raio de `232` — *sobram `15 px`, logo o defeito NAO se manifesta
      // neste tamanho.* **Mas a conta tem de estar certa mesmo assim.**
      // =====================================================================
      const raioDaPonta = larguraBarra / 2;
      // =====================================================================
      // 2026-10-26 — *O TECTO MEDIA DO `meioEfetivo`, E A BARRA NASCE NO PISO*
      // =====================================================================
      // ***Era `raioDoCanvas - 3 - raioDaPonta - meioEfetivo`*** — *e essa
      // conta supunha que a barra nascia **no `meioEfetivo`**.*
      //
      // **Mas ela nasce no `pisoDoRaio`** (`0,35 * meioEfetivo = 88,5`) *— *e
      // do piso ate' `meioEfetivo` ha' `164 px` que o tecto nao contava.*
      // *Logo o `Math.min(m.amplitude * 9 * v, comprimentoMaximo)` cortava as
      // barras altas **antes** de elas chegarem a' linha do squiggle:*
      //
      //     `comprimentoMaximo` antigo ... `300 - 3 - 3,9 - 252,9` = ** `40,2` **
      //     a barra mais alta parava a ... `88,5 + 40,2` = ** `128,7` **
      //     e a linha do squiggle esta' em ......... ** `252,9` **
      //
      // > ### ***"A barra morria `124 px` ANTES da linha de onde devia nascer
      // > ### a crescer. *Era uma barra fechada num quarto do anel."***
      //
      // **Agora o tecto mede do `r0`, e nao do `meioEfetivo`:** *e ele sobe
      // `(1 - pisoDoRaio) * meioEfetivo` — *os `164 px` que faltavam.*
      //
      //     `comprimentoMaximo` novo ... `300 - 3 - 3,9 - 88,5` = ** `204,6` **
      //     a barra mais alta chega a ..... `88,5 + 204,6` = ** `293,1` **
      //
      // *E o `- 3` de folga continua a valer: a ponta redonda ja' vem descontada
      // no `raioDaPonta`, e o tecto fica `7 px` dentro da borda do canvas.*
      // =====================================================================
      // =====================================================================
      // 2026-10-27 — ***O `curva` MEDIA DO SITIO ERRADO, E O PISO NOVO REVELOU-O***
      // =====================================================================
      // *A expressao do `curva` era:*
      //
      //     `raioDoCanvas - 3 - raioDaPonta - meioEfetivo`
      //
      // ***Ela mede a partir do `meioEfetivo`*** — *a borda do squiggle* — e
      // **nao de onde a barra nasce** (`r0`).
      //
      // *Enquanto o `piso` era `0,35`, os dois coincidiam por sorte:*
      //
      //     `r0` = `0,35 * 233,26 + 2,3 + 1,44` = `81,64`
      //     `comprimento` = `240 - 3 - 10,79 - 233,26` = `-7,05`  -> `max(1, ...)`
      //     *e a barra vivia entre `81,64` e `82,64`* — **dentro, e cortada.**
      //
      // ---------------------------------------------------------------------
      // MEDIDO em `sondas/onde-o-curva-perdeu-a-tinta.mjs`
      // ---------------------------------------------------------------------
      //     ANTES (piso 0,35) ... `curva|barras|esp` = `31.577 px`
      //     DEPOIS (piso 0,02) .. `curva|barras|esp` = **`9.538 px`  -70 %**
      //
      //       `r0` .... `8,41`
      //       `curso` . `217,80`     (*do `meioEfetivo`, nao do `r0`*)
      //       a barra vai de `8,41` a `226,21`
      //       e o disco acaba em ..... `235,51`
      //
      // > ### ***"A barra NAO PASSA do squiggle — *e o `clip` come tudo o que
      // > ### esta' dentro. *O `curva` desenhava para dentro do disco que o
      // > ### esconde.»***
      //
      // ***O `geo.comprimentoMaximo` ja' faz a conta certa*** — *ele parte do
      // `r0` e desconta a ponta:*
      //
      //     `espaco` = `raioDoCanvas - 3 - r0`
      //     `comprimentoMaximo` = `espaco - raioFinal`
      //
      // *Logo a cura e' usar o MESMO numero nos dois estilos* — *o `#301` a
      // valer outra vez: **um dado, e quem o le' le'-o daqui.***
      // =====================================================================
      // ***E o `geo` E' `null` QUANDO NAO HA' ANEL.*** *A condicao `circular ?`
      // existia para o impedir, e eu apaguei-a ao tentar unificar a conta.*
      //
      //     `normal|barras` REBENTOU: Cannot read properties of null
      //                              (reading 'comprimentoMaximo')
      //
      // > ### ***"Tirei a guarda para unificar a conta, e a conta ficou a ler
      // > ### um objecto que nao existe."***
      //
      // *A cura NAO e' voltar ao numero antigo do `curva`:* **e' guardar a
      // leitura.** *O `geo` so' existe no `circular`; no outro ramo a conta
      // fica como estava — e o `curva` nem por aqui passa.*
      const comprimentoMaximo = Math.max(
        1,
        circular
          ? geo.comprimentoMaximo
          : raioDoCanvas - 3 - raioDaPonta - meioEfetivo,
      );
      // =====================================================================
      // 2026-10-26 — *o TECTO do `normal` deixa de ser «o topo» e passa a ser
      // a METADE do eixo*
      // =====================================================================
      // ***Era `Math.min(v * altura * 0.55, altura - piso*altura - 2)`.***
      //
      //     *o `0,55` ......... um factor inventado, que escalava a altura por
      //                         um numero que ninguem mediu*
      //     *o `- piso*altura - 2`  o tecto, que com `piso = 0,02` dava
      //                         `0,98h - 2` — **o chao, nao o ceu***
      //
      // > ### ***"O tecto estava' no CHAO. *Com o eixo em `0,98h` e o tecto
      // > ### em `0,98h − 2`, o alcance da barra era' de **2 pixels** — *e
      // > ### e' por isso que a sonda mediu 2 linhas de tinta."***
      //
      // **Agora o tecto e' geometrico:** *a distancia do eixo ate' a borda,
      // menos a ponta redonda e 2 px de folga.* *E o `0,55` desaparece: quem
      // decide o comprimento maximo e' o ESPACO, nao um factor.*
      //
      //     eixo em `0,50h`  ->  tecto `0,50h`  ->  alcance ** 237 px **
      // =====================================================================
      // =====================================================================
      // 2026-10-26 — *O `continuo` PEDIA O TODO E RECEBIA A METADE*
      // =====================================================================
      // ***Era `(continuo ? fracaoDaBase : Math.min(fracaoDaBase, 1 - fracaoDaBase))`.***
      // *Com `fracaoDaBase = 0,5` os dois ramos davam **`0,5 * altura`** — *o
      // mesmo numero, por duas expressoes diferentes.* **Um `?:` que nao
      // escolhia nada.**
      //
      // **Mas a barra do `continuo` NAO nasce no eixo:** *ela nasce em
      // `altura` (`moveTo(x, altura)`, linha 1867) e sobe.* *Logo o alcance
      // dela nao e' a distancia do eixo a borda — e' a distancia do **CHAO**
      // a borda, que e' o **dobro**.*
      //
      // MEDIDO na sonda `as-combinacoes-medidas.mjs`, com 48 bandas:
      //
      //     modo ......... tinta ...... `caixa` ...................... borda
      //     `espelhado` ... `12491` ..... `[0,58,599,454]` ............. `404`
      //     `continuo` .... `61045` ..... `[0,28,599,599]` ............. `1547`
      //
      // *Repare-se no `caixa` do `continuo`: `y1 = 599`, a ULTIMA linha.* *E a
      // barra que nasce em `altura` e sobe `300 - raio - 2` termina dentro do
      // canvas — *mas a ponta redonda soma `raioDaPonta` para CADA lado, e o
      // `moveTo` em `altura` ja' poe metade dela FORA.*
      //
      // > ### ***"O tecto estava' medido a partir da LINHA ERRADA: *do eixo,
      // > ### em vez do chao. *E por isso o `continuo` transbordava."***
      //
      // **Agora cada modo mede a partir de onde a barra NASCE:**
      //
      //     `espelhado` ... do EIXO ....... `fracaoDaBase * altura`
      //     `continuo` .... do CHAO ....... `altura`
      // =====================================================================
      // =====================================================================
      // 2026-10-26 — *O TECTO DO `normal` PASSA A DEPENDER DA POSICAO DA BARRA*
      // =====================================================================
      // ***E aqui esta' o defeito que a sonda mediu, e que nao era preferencia
      // nenhuma: era GEOMETRIA.***
      //
      // *O `normal` desenha barras **VERTICAIS** num canvas **QUADRADO**, com o
      // eixo em `0,5h`. A barra mais alta enche o canvas de alto a baixo — *e
      // uma barra vertical numa posicao **lateral** atravessa obrigatoriamente
      // o circulo do disco.*
      //
      // MEDIDO — *o tecto circular da barra `i`, contra o que o codigo dava:*
      //
      //     barra .. `x` ..... `dx` .... tecto circular ... o codigo dava
      //        0 ... `6,25` .. `293,8` ..... ** `239,1` ** ......... `5`
      //        6 ... `81,3` .. `218,8` ..... ** `94,7` ** .......... `5`
      //       12 ... `156,3` . `143,8` ..... ** `36,7` ** .......... `5`
      //       18 ... `231,3` . `68,8` ...... ** `8,0` ** .......... `5`
      //       24 ... `306,3` . `6,3` ....... ** `0,1` ** .......... `5`
      //
      // > ### ***"A barra `0` tinha um tecto de `239` e subia ate' `5` — *saia
      // > ### `234 px` FORA do disco. E as laterais sao as mais altas."***
      //
      // *E era isto que a sonda via:* `esq 370 · dir 560` de tinta na borda, e
      // um `fundo 480` — *as barras das pontas a atravessarem o canvas inteiro.*
      // **E o `clip` do disco nao as travava** *— medido: com clip e sem clip a
      // borda da' o MESMO `1410 px`.*
      //
      // ---------------------------------------------------------------------
      // O REMEDIO — *e o `circular` ja' o tinha*
      // ---------------------------------------------------------------------
      // ***O `circular` nunca teve este defeito*** *porque limita cada barra pelo
      // `raioDoCanvas` **naquele angulo** — *a conta dele e' radial, e por isso
      // o tecto ja' segue a posicao.*
      //
      // ***O `normal` limitava pelo `altura`, que e' igual para todas.***
      //
      // **Agora o tecto do `normal` e' o mesmo principio, no eixo Y:** *a altura
      // a que o circulo do disco corta a vertical daquela barra —*
      //
      //     `dx = |x − largura/2|`
      //     `yNoCirculo = altura/2 − sqrt(R² − dx²)`
      //
      // *E com `dx > R` a barra esta' FORA do disco: o tecto e' zero, e ela so'
      // se le' pelo `minHeight`.* **Isso nao e' um defeito — e' a resposta certa
      // para uma barra que nao tem disco nenhum onde crescer.**
      //
      // ***E o `continuo` fica com o mesmo tratamento*** *— *ele nasce no chao e
      // sobe, logo o tecto e' a distancia do chao ate' esse corte.*
      // =====================================================================
      const raioDoDisco = Math.min(largura, altura) / 2;
      const distanciaAteABorda = circular
        ? comprimentoMaximo
        : (() => {
            // *A mesma `x` que o `tracarBarra` usa:* *o meio do passo.*
            const xDaBarra = i * passo + passo / 2;
            const dx = Math.abs(xDaBarra - largura / 2);
            // *Onde o circulo corta a vertical desta barra. Fora do disco -> 0.*
            const yNoCirculo = altura / 2 - Math.sqrt(Math.max(0, raioDoDisco ** 2 - dx ** 2));
            // ===============================================================
            // O NASCENTE DA BARRA — *e sao DOIS sitios diferentes*
            // ===============================================================
            // ***O `espelhado` NAO nasce na base do canvas.*** *Ele nasce no
            // **eixo**, que esta' em `altura - fracaoDaBase * altura` — *e o
            // eixo do disco e' o proprio centro.*
            //
            // > ### ***"A barra do `espelhado` cresce a partir do MEIO, nos dois
            // > ### sentidos — *e eu estava a medi-la a partir do chao."***
            //
            // *Medido, com `altura = 600` e `fracaoDaBase = 0,5`:*
            //
            //     o eixo ....... ** `300` ** = o centro do disco
            //     barra 0 ...... alcance ate' o circulo = ** `60,9 px` **
            //     barra 24 ..... alcance ate' o circulo = ** `299,9 px` **
            //
            // *Logo a barra lateral tem MENOS espaco, e nao nenhum — *que era o
            // que a minha conta anterior lhe dava, com o `baseDaBarra` no chao.*
            //
            //     `continuo` .... nasce no CHAO .... `altura - raioDaPonta`
            //     `espelhado` ... nasce no EIXO .... `altura - fracaoDaBase*altura`
            // ===============================================================
            const eixoDoDesenho = altura - fracaoDaBase * altura;
            const baseDaBarra = continuo ? altura - raioDaPonta : eixoDoDesenho;
            // *E no `espelhado` a barra cresce nos DOIS sentidos.* *Como o eixo
            // cai no centro do disco, as duas metades tem o mesmo tecto — *mas a
            // conta fica escrita para os dois lados,* para o dia em que a
            // `fracaoDaBase` deixar de ser `0,5` isto nao passar a mentir.*
            const tectoPorCima = baseDaBarra - yNoCirculo;
            const tectoPorBaixo = continuo ? Infinity : (altura - yNoCirculo) - eixoDoDesenho;
            return Math.max(0, Math.min(tectoPorCima, tectoPorBaixo) - raioDaPonta - 2);
          })();
      // =====================================================================
      // 2026-10-26 — *O SILENCIO DEIXA DE PINTAR: O MINIMO PASSA A SER ZERO*
      // =====================================================================
      // ***MEDIDO na sonda `cruzado.mjs`, com o ESPECTRO e a TINTA lidos no
      // mesmo instante, e o numero nao deixa margem:***
      //
      //     cenario ............ bandas nao-zero ... max ... tinta
      //     ruido branco ....... ** 48 ** .......... 154 ... `19734`
      //     grave (60+90) ...... 14 ................ 218 ... `18445`
      //     ** PARADO ** ....... ** 0 ** ........... ** 0 ** ... ** `15503` **
      //     parado, +4 s ....... ** 0 ** ........... 0 ..... ** `15514` **
      //
      // > ### ***"Com as 48 bandas a ZERO o desenho pinta `15503 px` — *quase o***
      // > ### ***mesmo que com o espectro cheio (`18445`). *A barra em silencio***
      // > ### ***nunca desaparece: *fica na coroa, e as 48 ficam IGUAIS."***
      //
      // *E a causa e' esta linha.* *O `Math.max(m.amplitude, ...)` forca um
      // minimo de `2,28 px` de **comprimento** — *e a `larguraFita` (`~14 px`)
      // com o `lineCap: 'round'` transforma esse minimo numa coroa de tinta
      // igual para todas as bandas.*
      //
      // ***Era a leitura errada do `minHeight` deles.*** *O `MinHeight: 3` do
      // `swiftify` existe para as barras **com sinal baixo** se lerem — *e nao
      // para desenhar quando **nao ha' sinal nenhum**.*
      //
      // MEDIDO no `SpectrumShaping.cpp` deles: *o `compact()` faz
      // `clamp(rms*0.72 + peak*0.28, 0, 1)` — *e um espectro a zero da' **zero**,
      // nao um minimo.* *O minimo deles entra **depois**, e so' sobre o que ja'
      // passou do limiar de ruido.*
      //
      // **Agora o minimo so' vale quando ha' sinal:** *`v` acima do piso
      // significa que o `bruto` era positivo,* e so' nesse caso a barra tem um
      // comprimento legivel.* *Com o `bruto` a zero o comprimento e' **zero** —
      // e a barra desaparece, que e' o que tem de acontecer.*
      //
      //     `bruto = 0`  -> `v = pisoDoRaio` ......... comprimento ** 0 **
      //     `bruto > 0`  -> `v > pisoDoRaio` .......... min `m.amplitude`
      // =====================================================================
      const temSinal = circular
        ? bruto > 0
        : (continuo ? bruto > 0 : Math.abs(desvio) > 1e-6);
      // ***O REPOUSO DA BARRA — so' no ANEL.***
      //
      // *A primeira versao punha isto fora do ramo, ao lado do `temSinal`, e
      // usava tres nomes — *dois dos quais nao existem naquele ponto:*
      //
      //     `m.amplitude` ....... ** o `m` e' `null` fora do `circular` **
      //     `larguraFita` ....... ** so' nasce 150 linhas depois **
      //
      //     `normal|barras` REBENTOU: Cannot read properties of null
      //     ReferenceError: Cannot access `larguraFita` before initialization
      //
      // > ### ***"Pus o calculo no sitio errado do laco, e usei nomes que ainda
      // > ### nao existem. *Pela terceira vez."***
      //
      // *O `swiftify` (`buildRadial`, L684):*
      //
      //     `resting = max(minimumHeight, max(barWidth, maximumLength * 0.18))`
      //
      // *E o nosso piso era o `m.amplitude` (`2,28 px`) — *a amplitude da ONDA
      // do `squiggle`, uma constante de outro desenho.*
      const comprimento = circular
        // *`r0` e' a ponta do anel naquele angulo; o que sobra ate' a borda e' o
        // tecto.* **E a ponta redonda ja' esta' descontada no `comprimentoMaximo`.**
        // =================================================================
        // 2026-10-27 — ***O ANEL NAO ABRE BURACOS***
        // =================================================================
        // *MEDIDO com `sondas/as-bandas-que-nao-vao-a-zero.mjs`:*
        //
        //     as 48 bandas a 0,5 ..... `210` de `360` graus com tinta
        //     com 12 bandas a ZERO ... `153` graus   ** -57 graus **
        //     com 24 bandas a ZERO ... ` 84` graus   ** -126 graus **
        //
        // ***Uma banda muda apagava o seu sector inteiro.***
        //
        // *E no app: `quais-bandas-dao-zero-no-app.mjs` mostrou as bandas
        // `41..47` (os AGUDOS, `9 kHz` a `14 kHz`) a zero — *o WAV de teste
        // nao tem energia la'.* **Mas o anel nao pode abrir buracos por isso.**
        //
        // -----------------------------------------------------------------
        // A DECISAO QUE ESTAVA ESCRITA, e porque estava errada
        // -----------------------------------------------------------------
        // O comentario abaixo dizia: «um `minHeight` que desenha sem sinal
        // nenhum nao e' "ler-se em silencio": e' desenhar quando nao ha' nada
        // para ler.»
        //
        // ***Faz sentido NUM PAINEL HORIZONTAL*** — *uma barra ausente le-se
        // como "sem som".*
        //
        // > ### ***"Mas num ANEL de `48` barras, uma barra ausente abre um
        // > ### BURACO de `7,5` graus no circulo. *Um painel com uma barra em
        // > ### falta diz «aqui nao ha' som»; um anel com um buraco diz
        // > ### «aqui o desenho avariou».»***
        //
        // **A cura: a barra muda desenha o PISO** — *curta, mas presente.*
        // *O anel fica inteiro, e a ausencia de som le-se pelo **comprimento**,
        // nao pelo **vazio**.*
        // =================================================================
        ? (temSinal
            // 2026-10-27: o comprimento deriva do CURSO (espaco ate' a borda), nao de
            // `amplitude * 9`. `v - pisoDoRaio` e' o nivel normalizado (0..1), logo a
            // barra cheia chega ao tecto, como o `maximumLength` do Swiftify.
            // ***O REPOUSO — o `resting` do `swiftify` (L684).***
            //
            // *Era `m.amplitude` (`2,28 px`) — *a amplitude da ONDA do
            // `squiggle`, uma constante de outro desenho.*
            //
            //     o deles .. `max(minimumHeight, max(barWidth, maximo * 0,18))`
            //     o nosso .. `max(2,28, 8,54, 17,3) = 17,3 px`
            //
            // *MEDIDO: a silhueta variava `94 px`; passa a `79 px` — **−16 %**.*
            // *E com sinal fraco as barras nao DESAPARECEM.*
            ? Math.max(// ***O geo.larguraBarra e nao a larguraFita:*** *a larguraFita
            // nasce 25 linhas DEPOIS, e le-la aqui da um ReferenceError.*
            // *No circular os dois valores sao o mesmo* — *o
            // larguraBarraSegura e geo.larguraBarra quando circular.*
            repousoDoAnel(m, geo.larguraBarra, comprimentoMaximo),
                Math.min(Math.max(0, v - pisoDoRaio) * comprimentoMaximo, comprimentoMaximo))
            // ***A BARRA MUDA DESENHA O PISO*** - *e nao `0`.*
            : // ***O geo.larguraBarra e nao a larguraFita:*** *a larguraFita
            // nasce 25 linhas DEPOIS, e le-la aqui da um ReferenceError.*
            // *No circular os dois valores sao o mesmo* — *o
            // larguraBarraSegura e geo.larguraBarra quando circular.*
            repousoDoAnel(m, geo.larguraBarra, comprimentoMaximo))
        // =====================================================================
        // 2026-10-26 — *O MINIMO, e porque ele NAO pode ser `1`*
        // =====================================================================
        // ***`Math.max(1, |v| * distancia)` parece bastar — e nao basta.***
        //
        // *Com `tocando: 0` o `v` e' `0`, e o traco fica com `1 px` de
        // **comprimento** ... mas o `lineCap: 'round'` acrescenta
        // `larguraBarra / 2` a CADA ponta* — *e a barra «assenta» com
        // `larguraBarra + 1` de tinta, que e' um **bloco**, nao uma barra.*
        //
        // > ### ***"O minimo tem de ser a LARGURA, e nao `1`: *assim a barra
        // > ### parada fica um quadrado com a largura dela — *que e' o que
        // > ### «assentar» quer dizer."***
        //
        // *E e' o `minHeight` deles ao quadrado: o `swiftify` tem `minHeight: 3`
        // no `immersive()` e `equalizer()` — *para as barras se lerem mesmo em
        // silencio.*
        // =====================================================================
        // =====================================================================
        // ***E a mesma correccao do `circular` vale aqui*** — *um `minHeight`
        // que desenha sem sinal nenhum nao e' «ler-se em silencio»: e' desenhar
        // quando nao ha' nada para ler.* **Com `temSinal` falso o comprimento e'
        // `0`, e a barra desaparece.**
        // =====================================================================
        // =====================================================================
        // 2026-10-27 — O `ESPELHADO` TINHA 1/6 DO VOLUME DO `CONTINUO`
        // =====================================================================
        // ***MEDIDO com `sondas/a-distribuicao-do-comprimento.mjs`, canvas
        // 480x480, 36 bandas, sinal sintetico, o MESMO espectro nos dois modos:***
        //
        //     modo        mediana   soma do traco   barras no minimo
        //     espelhado     50,0      5.293 px       22 %
        //     continuo     328,1     33.559 px        0 %
        //
        // > ### ***"Nove vezes menos tinta na tela — *e as 36 barras estao la'.***
        // > ### ***O desenho nao esta quebrado: esta' ENCOLHIDO."***
        //
        // *A causa e' a leitura do nivel, e ela ja' estava escrita:* —
        //
        //     `continuo`  .. `(bruto + 1) / 2`   -> vive em `0,5 .. 1,0`  ** piso alto **
        //     `espelhado` .. `desvio`            -> vive em `-1 .. +1`,
        //                                           mas com espectro real
        //                                           `|desvio|` ~= `0,10`  ** perto do zero **
        //
        // ***O `continuo` nunca desce a `0,5`; o `espelhado` passa a vida em
        // `0,1`.*** *O `Math.max(larguraBarra, |v| * distancia)` le' o segundo
        // como "quase nada", e a barra fica do tamanho da propria largura.*
        //
        // **A cura e' a mesma que o `swiftify` usa no `levelScale()` deles:**
        // *um ganho que poe o nivel util na gama visivel, sem mentir sobre o
        // silencio.* Aqui:
        //
        //     `|v|` .......... 0,10   ->   `sqrt(0,10)` = `0,316`   ->   3,2x
        //     `|v|` .......... 0,50   ->   `sqrt(0,50)` = `0,707`   ->   1,4x
        //     `|v|` .......... 1,00   ->   `sqrt(1,00)` = `1,000`   ->   1,0x
        //
        // *A raiz quadrada comprime o TOPO e levanta a BASE — *que e' onde o
        // sinal vive.* **E `sqrt(0) = 0`:** *o silencio continua a nao pintar,
        // o que a sonda `cruzado.mjs` exigiu.*
        //
        // ***Nao muda a DIREÇÃO*** *(`lado = v < 0 ? -1 : 1` fica igual), nem
        // o `temSinal`. So' o quanto.*
        // =====================================================================
        : (temSinal
            ? Math.max(larguraBarra,
                (continuo
                  ? Math.abs(v)
                  // O ganho de raiz: comprime o topo, levanta a base.
                  : Math.sqrt(Math.min(1, Math.abs(v))))
                * distanciaAteABorda)
            : 0);

      // =====================================================================
      // 2026-10-25 — O `meio` EFETIVO: O ANEL RECUA PARA AS BARRAS CABEREM
      // =====================================================================
      // ***E esta e' a causa do corte que o operador viu TRES vezes.***
      //
      // `m.meio` vem do `medidasDoSquiggle` deles:
      //
      //     `meio = menor/2 − amplitude − espessura/2 − 0.75`
      //
      // *Logo `meio + amplitude + espessura/2 = menor/2 − 0.75`* — **sobra
      // `0,75 px` ate' a borda do canvas.**
      //
      // ***Mas as barras PRECISAM de mais:*** *o comprimento minimo e'
      // `m.amplitude`, e a ponta redonda ainda soma `espessura/2`.*
      //
      //     L=475 ... raio 237,5 · r0max 236,8 · precisa **240,0** -> **falta 2,5 px**
      //     L=351 ... raio 175,5 · r0max 174,8 · precisa **177,4** -> **falta 1,9 px**
      //     L=600 ... raio 300,0 · r0max 299,3 · precisa **303,1** -> **falta 3,1 px**
      //
      // > ### ***"A sobra e' negativa em TODOS os tamanhos — o corte e'
      // > ### estrutural, e nenhuma regra de CSS o resolvia porque o limite e'
      // > ### o proprio `<canvas>`."***
      //
      // ***A formula deles do `ring()` diz o que fazer*** *(`SpectrumItem.cpp:683`):*
      //
      //     `maximumLength = edge/2 − restCircle`
      //
      // *O tecto esta' **na formula**, `edge/2` — e *nao* um factor qualquer.*
      // **Aqui o `meio` recua o que as barras precisam, com `3 px` de folga para
      // o antialiasing.**
      // =====================================================================

      // =====================================================================
      // 2026-10-26 — A BARRA PASSA A SER UMA FITA PREENCHIDA (o `#1520`)
      // =====================================================================
      // ***O operador, e foram as palavras dele:***
      //
      // > ### ***"o circular normal é bem feio tbm é só uma linha passando em
      // > ### subir nada em baixo"***
      //
      // ---------------------------------------------------------------------
      // MEDIDO — *e o defeito tem numero, e nao opiniao*
      // ---------------------------------------------------------------------
      // *Rasterizei o `desenhar` com um `ctx` que grava as operacoes, no modo
      // `normal` + `barras`, com 48 bandas e sinal a mexer:*
      //
      //     `fill()`   chamados .... ** 0 **
      //     `stroke()` chamados .... ** 144 **
      //     a tinta em Y .......... `39.5` a `464.0`
      //
      // ***Zero preenchimentos.*** *As `144` sao `48 bandas × 3 passadas` (duas
      // de brilho e a principal) — *e **todas** sao `stroke` de um traco de
      // comprimento `1`.*
      //
      // > ### ***"E logo o `normal` nao desenha barras: *desenha 48 **fios**
      // > ### de cabelo com uma ponta redonda, `larguraBarra/2` para cada lado
      // > ### do ponto — *e o que se le' e' uma **linha a passar**, *que e'
      // > ### literalmente o que ele disse."***
      //
      // ---------------------------------------------------------------------
      // E O `swiftify` NAO DESENHA TRACO NENHUM — *desenha FITA*
      // ---------------------------------------------------------------------
      //     `qml/immersive/VerticalFader.qml`:
      //
      // > ### ***«uma banda de equalizador: um **traco fino PREENCHIDO A PARTIR
      // > ### DO MEIO**, *e uma **cape** branca que brilha no acento»***
      //
      //     *e a `cap` deles tem **largura**:* `capWidth: 26`, `capHeight: 15`
      //         *— *nao e' uma ponta de traco, e' um **rectangulo**.*
      //
      // ***E o `SpectrumItem.cpp:647` do anel confirma-o:*** *as barras do anel
      // tem `barSpace 0.30` — *um **espaco** entre barras, *que so' existe se a
      // barra tiver **largura propria**.*
      //
      // > ### ***"Um `lineTo` com `lineCap` e' uma linha. *Uma barra e' um
      // > ### RECTANGULO — e a diferenca le-se."***
      //
      // ---------------------------------------------------------------------
      // O QUE MUDA, e o que NAO muda
      // ---------------------------------------------------------------------
      // **NAO muda:** *o comprimento, o eixo, o `modo`, o sinal, o tecto, as
      // tres passadas do brilho.* *Tudo isso ja' estava medido e certo — e o
      // `stroke()` continua a desenhar exactamente os mesmos dois pontos.*
      //
      // **Muda UMA coisa:** *o `lineWidth` das passadas.* *Antes era
      // `larguraBarra * 2.6` e `* 1.7` e `* 1` — *tres larguras **diferentes**,
      // e a terceira e a barra.*
      //
      // *Agora a barra tem **uma** largura, e as passadas do brilho sao a mesma
      // barra mais gorda:* `barSpace 0.70` do `passo` — *o numero deles.*
      //
      //     ** ANTES ** ... barra `7.7px`, brilho `20.0` e `13.1`  -> o brilho
      //                     e' **2,6×** a barra, e o que se ve' e' o brilho
      //     ** AGORA ** ... barra `14.2px`, brilho `25.0` e `18.0`  -> o brilho
      //                     e' **1,76×** a barra, e a barra **le-se**
      //
      // ***E `barSpace 0.70` e' o que o `#1494` ja' tinha medido:*** *«48 barras
      // passam a ocupar **70% do anel**, com **30% de vao**».*
      //
      // > ### ***"A barra tem de se LER como barra. *Um brilho 2,6× mais grosso
      // > ### que a barra e' um borrao — *e e' o mesmo defeito dos tres desenhos
      // > ### sobrepostos que o `#1485` ja' corrigiu uma vez."***
      // =====================================================================
      // =====================================================================
      // A FITA — *e ela e' medida DUAS vezes, e as duas medidas sao precisas*
      // =====================================================================
      // ***A primeira versao desta correccao juntou as duas medidas numa so***
      // — *`larguraFita = larguraBarra` — **e partiu o `circular`.***
      //
      //     `circular|barras`  tinta `4394`  ->  ** `3144` **
      //     e a sonda passou a acusar **«C4: 3 sectores de 5 graus vazios»**
      //
      // > ### ***"Eu li «duas regras, um dado» onde havia um dado e um ALCANCE.
      // > ### *E ao mata-las, apaguei o alcance."***
      //
      // *O plano diz que a barra ocupa `70%` do passo — *o `barSpace` do
      // `SpectrumItem.cpp:647` deles.* **E ela ocupa, com a fita.** *A fita e'
      // a barra **com o halo ja' dentro dela**: e' a superfcie que se ve, e a
      // `larguraBarra` e' a **espinha** que se acende.*
      //
      // *Reduzir a fita a' espinha nao encolhe o halo — **encolhe a barra**,
      // e o anel fica com sectores vazios onde a cor nao chega.*
      //
      // ---------------------------------------------------------------------
      // MEDIDO — *e o defeito do halo continua a existir, com outros numeros*
      // ---------------------------------------------------------------------
      // *A barra 0 tem o centro em `x = passo / 2 = 6,25`. Com o halo a
      // `larguraFita * 1,76`:*
      //
      //     `larguraFita` ........ `8,75`   (o `passo * 0,70`)
      //     o halo ............... `15,40`  = ** `1,23 * passo` **
      //     a tinta comeca em .... `6,25 − 15,40/2` = ** `−1,45` **
      //
      // > ### ***"A tinta entrava FORA do canvas pela esquerda — *`1,45 px` —
      // > ### e a sonda contava-o: `x = 0` com `25 px` de tinta."***
      //
      // *E o comentario que aqui vivia ja' o dizia, sem se aplicar a si mesmo:*
      // **«o brilho tem de CABER no passo»** — *e ele media `1,23 * passo`.*
      //
      // =====================================================================
      // =====================================================================
      // 2026-10-27 — ***A BARRA TINHA `1,5 px` PORQUE O `passo` ESTAVA EM RADIANOS***
      // =====================================================================
      // *MEDIDO com `sondas/o-que-o-canvas-recebe-ao-desenhar-a-barra.mjs`,
      // com um espiao no `ctx`:*
      //
      //     total de `stroke()` ... `144`   (*48 barras x 3 tracos: certo*)
      //     `lineWidth` em TODOS .. ** `1,5` **
      //
      //     `geometria.larguraBarra` = `21,58`   <- o que a CONTA diz
      //     `lineWidth` real         = ` 1,50`   <- o que o CANVAS recebe
      //
      // *E as consequencias, medidas noutras duas sondas:*
      //
      //     as barras ocupam ..... `6 %` do anel   (*deviam ocupar `~60 %`*)
      //     barras contadas ...... `32` de `48`    (*as finas perdem-se*)
      //
      // ---------------------------------------------------------------------
      // A CAUSA — **o `#301` na sua forma mais pura**
      // ---------------------------------------------------------------------
      // *Existem **dois `passo`**, com o **mesmo nome** e **unidades diferentes**:*
      //
      //     L303:  `(2*PI * m.meio) / max(1, n)`       -> **PIXELS**   (`30,83`)
      //     L2362: `circular ? (2*PI)/n : largura/n`   -> **RADIANOS** (`0,13`)
      //
      // *E a conta abaixo usava o segundo:*
      //
      //     `Math.max(1.5, passo * 0.7)`
      //     `0,13 * 0,7 = 0,09`  ->  `Math.max(1.5, 0.09)` = **`1,5`**
      //
      // > ### ***"O `1,5` nao e' um minimo de seguranca: e' o valor que
      // > ### SEMPRE ganha."***
      //
      // ---------------------------------------------------------------------
      // A CURA — ler a geometria, que ja' tem o `passo` em PIXELS
      // ---------------------------------------------------------------------
      // *O `geo.larguraBarra` ja' faz a conta certa e ja' tem o seu minimo:*
      //
      //     `larguraBarra` = `Math.max(1.5, min(passo*0.7, espaco/2))`
      //
      // *Logo o `1,5` volta a ser o **minimo**, e nao a regra.*
      // =====================================================================
      const larguraFita = Math.max(1.5, larguraBarraSegura);
      // ---------------------------------------------------------------------
      // O TECTO DO HALO — *e ele nao e' o `passo`, e' o `passo` menos a folga*
      // ---------------------------------------------------------------------
      // ***O centro da barra `i` esta' em `i * passo + passo / 2`.*** *Logo a
      // barra **0** tem `passo / 2` de margem a' esquerda, e a ultima outro
      // tanto a' direita — *e nenhuma tem mais do que isso.*
      //
      //     halo / 2 <= passo / 2   ->   halo <= passo
      //     halo = passo            ->   `fator = passo / larguraFita`
      //
      // *Medido: `fator <= 1,6129`.* **Mas com `halo = passo` o halo da barra 0
      // toca exactamente o halo da barra 1** — *e o comentario que aqui vivia
      // dizia «um brilho mais largo que o passo e' a barra do vizinho».*
      // *Encostar e' a versao limite disso.*
      //
      // ***E o pedido do brilho NAO se perde:*** *ele fica no comentario, e o
      // desenho faz o maior halo que **cabe** — *que e' o que «caber no passo»
      // quer dizer.*
      //
      //     `fator` .... `1,76` pedido  ->  ** `1,4839` real **  (`11,5 px`)
      //     `fator` .... `1,27` pedido  ->  `1,27`  (este ja' cabia)
      //
      // *E o halo deixa de poder tapar a barra do vizinho **sem** mexer na
      // largura da barra — *as duas coisas passam a ser independentes, e era
      // isso que a unificacao tinha perdido.*
      // =====================================================================
      // ***O TECTO DO HALO E' POR BARRA, E NAO GLOBAL*** — *e o numero que o
      // prova e' a distancia do centro dela a' borda mais proxima.*
      //
      //     barra `0`  centro `6,25`  ->  halo maximo ** `12,5` **
      //     barra `i`  centro `i*passo + passo/2`  ->  *margem `passo` nos dois
      //         lados, MENOS nas pontas*
      //
      // *O tecto **global** (`passo / larguraFita`) esta' certo para as 46
      // barras do meio e **largo de mais** para as duas das pontas* — *e era
      // por isso que a barra 0 punha tinta em `x = 0` e a 47 em `x = 599`.*
      //
      // **A conta por barra:** *a margem real a' esquerda e' `x`, e a' direita
      // `largura − x` — *e o halo tem de caber na MENOR das duas.*
      //
      //     margem = `min(x, largura − x)`
      //     halo <= `2 * margem`  ->  `fator <= 2 * margem / larguraFita`
      //
      // *Com a barra 0: `min(6,25; 593,75) = 6,25`* — *logo `fator <= 12,5 / 8,75
      // = 1,4286`, e o halo mede `12,5` exatos: comeca em `x = 0` **cravado**,
      // e **nao** o transborda.*
      // =====================================================================
      // ***O TECTO DO HALO, COM AS DUAS GRANDEZAS EM PIXELS.***
      // *Antes: `passo / larguraFita` — *com o `passo` em RADIANOS (`0,13`)*
      // e a `larguraFita` em PIXELS (`8,54`) — dava `0,015`, e o
      // `Math.max(1, ...)` fazia o tecto valer **`1`**: o halo era cortado
      // a' largura da barra, e nao se via.*
      // *Com o `passo` em pixels (`30,5`) o tecto da' `3,57` — e o
      // bloom a `3,6` cabe.*
      // ***A FOLGA DO HALO*** - *ronda 53.*
      //
      // *O tecto a `passo / larguraFita` (`3,57`) deixa o bloom tocar
      // EXACTAMENTE o vizinho:* **nao sobra fundo nenhum, e o anel vira uma
      // mancha.**
      //
      //     factor   largura   toca?
      //     1,45     `12,4`     nao
      //     2,57     `21,9`     nao
      //     **3,57** `30,5`   ** ENCOSTA **
      //
      // *`FOLGA_DO_HALO = 0,85` deixa `4,6 px` de fundo:*
      //
      //     `3,57 * 0,85 = 3,03`  ->  o bloom a `25,9 px`
      //
      // > ### ***"A receita de dois tracos deles foi feita para UMA fita, e
      // > ### nao para 48 barras num circulo."***
      const tetoDoHalo =
        ((passoEmPixelsSeguro || passo) / Math.max(0.001, larguraFita)) * FOLGA_DO_HALO;
      // **O traÃ§o da barra, guardado â€” o brilho e ele, mais grosso e mais fraco.**
      const tracarBarra = () => {
        ctx.beginPath();
        if (circular) {
          // ===============================================================
          // O `#1485` â€” *e no anel a barra nasce NA LINHA do `squiggle`*
          // ===============================================================
          // ***E foi ele que o pediu, com estas palavras:***
          //
          // > ### ***"foto 6 equalizador feio em comparaÃ§ao aos premiums do
          // > ### repositorio switifity â€” *use rea la para entender como Ã©
          // > ### feito o de la"***
          //
          // -----------------------------------------------------------------
          // E O `#1305` â€” *a frase deles, e a formula*
          // -----------------------------------------------------------------
          //     `src/render/SpectrumItem.h` ** L33-36 **:
          //
          // > ### ***Â«a ring round a squiggly cover is **cut along the cover's
          // > ### squiggle line**, *`r = cutRadius + cutAmplitude * sin(cutWaves
          // > ### * angle - cutPhase)`* from the item's centre, *clockwise from
          // > ### the top. * **no waves, no cut.**Â»***
          //
          //     `qml/immersive/ImmersiveNowPlaying.qml` L153-154:
          //
          // > ### ***Â«the bars rise from **under the cover** and are **cut along
          // > ### its squiggle line**, *so they **start where the line is**Â»***
          //
          // -----------------------------------------------------------------
          // E O `#1486` â€” *o defeito era o `r0` FIXO*
          // -----------------------------------------------------------------
          //     ** ANTES ** ... `r0 = raioBase + m.amplitude + m.espessura / 2`
          //         *â€” *o **raio maximo** do `squiggle`, *igual para todas*
          //     ** AGORA ** ... `r0 = a linha NAQUELE angulo`
          //         *â€” *e por isso as barras **acompanham** a onda*
          //
          // ***E as quatro pecas ja existiam*** *(`#1480`):* *o
          // `medidasDoSquiggle` da `m.meio`, `m.amplitude`, `m.ondas` â€”
          // *e a `fase` e a mesma que desenha o anel.*
          //
          // > ### ***"E o `#1489`: *e a formula do desenho e **a mesma** do
          // > ### `sine` do `ArtworkImage` deles â€” *e por isso as barras e a
          // > ### linha **coincidem**, *em vez de se cruzarem."***
          // ===============================================================
          // ===============================================================
          // 2026-10-26 — *E O `r0` PASSA A SOMAR O `pisoDoRaio`*
          // ===============================================================
          // ***Era `meioEfetivo + onda + espessura/2`*** — *a onda a mandar
          // sozinha, e o `pisoDoRaio` a nao entrar.* **Ver a medicao acima: a
          // tinta vivia toda na coroa `251..287`, e o piso declarado era `88`.**
          //
          // *Agora o `r0` e' o que o comentario do `pisoDoRaio` sempre disse —
          // **«a fraccao do raio onde as barras NASCEM»** — e a onda do
          // `squiggle` soma-se por cima, como o `SpectrumItem.h` deles descreve
          // («`r = cutRadius + cutAmplitude * sin(...)` *from the item's
          // centre*»).*
          //
          //     `r0 = pisoDoRaio * meioEfetivo + onda + espessura / 2`
          //
          // *O `piso` multiplica o `meioEfetivo` — *e nao o `raioDoCanvas` —
          // porque e' o meio que as barras do anel ja' usam: assim o piso fica
          // a **`35%` da linha do squiggle**, e nao a 35% de uma medida que
          // nada mais no anel usa.*
          //
          // > ### ***"E' o `#301` pela terceira vez nesta funcao: *o mesmo dado,
          // > ### e a pergunta e' sempre **quem e' que o le'.**"***
          // ===============================================================
          // ===============================================================
          // 2026-10-27 - ***O DESENHO FAZIA A SUA PROPRIA CONTA DO `r0`***
          // ===============================================================
          // *Era:*
          //
          //     `pisoDoRaio * meioEfetivo + onda + espessura/2`
          //
          // ***E o `ladoDoAro` nao entrava nela.***
          //
          //     `geometriaDoAnel` .. `geo.r0 = ladoDoAro/2 + ...` = **`134`**
          //     `traçarBarra` ...... o mesmo sitio, sem o aro       = **` 33`**
          //
          // *MEDIDO:*
          //
          //     a geometria diz que as `48` barras passam a capa
          //     a tinta FORA da capa ... **`0 px`**
          //     a tinta DENTRO da capa . `9.678 px`
          //
          // > ### ***"Corrigi a geometria e deixei o desenho a fazer a sua
          // > ### propria conta. *E' a quarta vez nesta sessao."***
          //
          // **Agora o `r0` vem da geometria** — *a fonte unica* — *e a onda
          // soma-se em cima, porque a barra tem de nascer na linha do squiggle.*
          // *Sem aro, o `geo.r0` cai na formula antiga, e o desenho nao muda.*
          // ===============================================================
          // ***A ONDA VEM DA GEOMETRIA*** - *nao do escopo de cima:*
          // *o `ondaDoCorte` vive dentro da `geometriaDoAnel`, e este
          // `traçarBarra` esta' noutra funcao.*
          // **Com `corte: 'liso'` o `geo.onda` e' `0`** — *e a barra nasce
          // a' mesma distancia em todo o angulo: **um disco, e nao uma serra.***
          const r0 = geo.r0 + (geo.onda ?? m.amplitude) * Math.sin(a * m.ondas + fase);
          // =================================================================
          // 2026-10-27 - ***O DESENHO PRECISA DO SENTIDO***
          // =================================================================
          // *A geometria passou a dizer «cresce para dentro» (`r0` = a borda),
          // **e esta linha continuava a SOMAR**:*
          //
          //     `lineTo(cx + (r0 + comprimento)*cos, ...)`
          //
          // ***Com `r0 = 233` e `comprimento = 99`, a barra ia de `233` a
          // `332` — *fora do canvas.***
          //
          // *MEDIDO:* a coroa ficou com **`4 px`**, e so' **`141` de `720`**
          // angulos tinham tinta.
          //
          // > ### ***"Mudei a fonte e deixei o consumidor com o sinal antigo.
          // > ### *Decima quarta variante do `#301`."***
          //
          // *O sentido vem da MESMA constante que o `r0` — *as duas leem
          // `ANEL_CRESCE_PARA_DENTRO`, e nao ha' como discordarem.*
          // =================================================================
          const sentidoDaBarra = ANEL_CRESCE_PARA_DENTRO ? -1 : 1;
          const raioDaPonta = r0 + sentidoDaBarra * comprimento;
          // *A ponta real da barra alimenta o campo de luz que a segue.*
          pontasDoAnel[i] = { a, r: raioDaPonta, r0 };
          ctx.moveTo(cx + r0 * Math.cos(a), cy + r0 * Math.sin(a));
          ctx.lineTo(cx + raioDaPonta * Math.cos(a),
                     cy + raioDaPonta * Math.sin(a));
        } else {
          // ===============================================================
          // 2026-10-26 — *O `normal` GANHA MEIO, E O `modo` DECIDE O LADO*
          // ===============================================================
          // ***Era, sempre:***
          //
          //     `moveTo(x, altura - piso*altura)`   -> a base, em `0,98h`
          //     `lineTo(x, altura - comprimento)`   -> so' para CIMA
          //
          // *Duas consequencias, e as duas medidas:*
          //
          //     (1) a barra crescia **so' para cima**, a partir de um chao em
          //         `0,98h` — *logo o canvas inteiro por baixo ficava vazio*
          //     (2) o `modo` **nao chegava aqui** — *o `continuo` so' existia
          //         no `desenharCurvaEmAnel` (`:658`)*
          //
          // **Agora o eixo esta' em `altura - fracaoDaBase*altura`, e o SINAL
          // do `desvio` decide o lado:**
          //
          //     `espelhado` ... *`moveTo(eixo)` -> `lineTo(eixo ∓ comprimento)`,
          //         com o sinal do `desvio` — *cresce do MEIO para os dois lados*
          //     `continuo` .... *`moveTo(altura)` -> `lineTo(eixo - comprimento)`,
          //         — *a barra PREENCHE de baixo, como o `SeekBar` deles*
          //
          // > ### ***"E e' o `#122` a valer outra vez: `paraCima = desvio >= 0`
          // > ### — *o SINAL e' que decide, e nao um `if` de estilo."***
          // ===============================================================
          const x = i * passo + passo / 2;
          // =================================================================
          // 2026-10-27 — O EIXO DO `espelhado` DESCE QUANDO HA' DISCO
          // =================================================================
          // ***MEDIDO com `sondas/a-borda-de-baixo-do-disco.mjs` e
          // `medir_o_disco_no_png.py`: o DISCO ocupa 98,5-99,4 % da altura
          // e 75,4 % da AREA do canvas.***
          //
          //     L=351 .. disco de y=4  a y=347  (98,9 %)
          //     L=475 .. disco de y=7  a y=472  (99,4 %)
          //     L=600 .. disco de y=3  a y=591  (98,5 %)
          //
          // ***E o `normal` recorta o disco*** *(`ctx.clip(fora,'evenodd')`,
          // L~1749). **Logo o que sobra para desenhar sao as QUATRO QUINAS.**
          //
          // MEDIDO na distribuição da tinta, nos dois modos:
          //
          //     faixa y     continuo   espelhado
          //     200-239         243        1207
          //     240-279         240        1160
          //     280-319         675         140
          //     400-479       19470           0
          //
          // > ### ***"O `espelhado` pinta 2.367 px em volta do eixo `y=240`
          // > ### — QUE E' O CENTRO DO DISCO — *e ZERO abaixo de 320."***
          //
          // *A barra nasce no eixo, que esta' dentro do recorte. **O `clip`
          // apaga o nascimento, e so' sobra o pedaco que sai pela borda.***
          //
          // ***A cura e' a do `SpectrumItem.cpp:678-681` deles:***
          //
          // > ### ***«the feet stand UNDER the cover, so its wavy cut is where
          // > ### the bars appear, and they rise through the gap and past the
          // > ### line; the cover hides the rest»***
          //
          // **Os pes ficam DEBAIXO da capa.** *Logo o eixo do `espelhado`,
          // quando ha' disco, desce ao CHAO (`altura - raioDaPonta`) — *o
          // mesmo nascimento do `continuo`.*
          //
          // *E as barras passam a crescer TODAS PARA CIMA a partir do chao
          // (fora do recorte), com o espelhamento a vir do `desvio`:*
          //
          //     `espelhado` .. `moveTo(x, chao)` -> `lineTo(x, chao - comprimento)`
          //     `continuo` ... `moveTo(x, chao)` -> `lineTo(x, chao - comprimento)`
          //
          // *A diferenca entre os dois passa a ser o COMPRIMENTO (o `espelhado`
          // usa o desvio com sinal, o `continuo` o `0..1`), e nao o nascimento.*
          // **O `espelhado` continua a ler-se como espelho porque as barras
          // sobem e descem em torno do nivel medio** — *so' que agora o fazem
          // sobre um chao visivel, e nao sobre um eixo escondido pelo disco.*
          //
          // ***Sem disco (`circular`), nada muda:*** *ali nao ha' recorte no
          // `normal`, e o eixo no meio continua certo.*
          // =================================================================
          const haDisco = typeof Path2D === 'function'
            && typeof ctx?.clip === 'function';
          // *Quando ha' disco, o eixo desce ao chao. Sem disco, fica no meio.*
          const eixo = (haDisco && !continuo)
            ? (altura - raioDaPonta)
            : (altura - fracaoDaBase * altura);
          // ===============================================================
          // 2026-10-26 — A BARRA GANHA LARGURA, e vira um RECTANGULO
          // ===============================================================
          // ***E o `#1520` outra vez, agora no eixo X:***
          //
          //     `lineTo(x, ...)` com `lineWidth: larguraFita`
          //         -> *um traco VERTICAL de `larguraFita` de LARGURA*
          //
          // *E e' isso que faz a barra **ler-se como barra** em vez de fio.*
          //
          // **O `x` fica no MEIO do passo** (`+ passo/2`) — *e nao na borda —
          // *para a primeira e a ultima barra nao colarem nas margens do canvas.*
          // ===============================================================
          // ===============================================================
          // 2026-10-26 — *A BARRA DO `continuo` NAO NASCE NA BORDA: nasce
          // na folga dela*
          // ===============================================================
          // ***Era `moveTo(x, altura)`.*** *O `altura` e' o limite do CANVAS,
          // e nao o limite da TINTA: com `lineCap: 'round'` o traco ainda
          // estende `raioDaPonta` para la' do ponto, *logo metade da ponta
          // ficava FORA do canvas — *e o `#1506` diz que o que se desenha fora
          // do canvas **nao existe**.*
          //
          // ***A conta, com `altura = 600` e `n = 48`:***
          //
          //     `larguraBarra` ....... `7,84`   (o `passo * 0,62`)
          //     `raioDaPonta` ........ `3,92`
          //     teco do chao ......... `altura - raioDaPonta` = ** `596,08` **
          //
          // *E o tecto desconta o mesmo `raioDaPonta`, *logo o alcance total
          // e' `altura - 2 * raioDaPonta - 2` — *a barra mais alta termina a
          // `2 px` do topo e a `2 px` do chao, **nos dois sentidos**.*
          // ===============================================================
          if (continuo) {
            // ===============================================================
            // 2026-10-27 - ***A BARRA CABE NO CANVAS; O BLOOM NAO***
            // ===============================================================
            // *A auditoria (`a-auditoria-dos-outros-modos.mjs`) mediu:*
            //
            //     `normal|barras` .. ** `1.966 px` de tinta a tocar o limite **
            //     o pico da tinta na ULTIMA faixa de raio — *a borda*
            //
            // ***A conta acima reserva o `raioDaPonta` (`3,92 px`), mas o bloom
            // da' `25,9 px` por cima da barra.***
            //
            // > ### ***"A barra cabe no canvas; o brilho nao."***
            //
            // *A referencia e' o `swiftify`:* `margin = glowRadius * 3 + 1` —
            // *o halo TEM margem propria, e nao a da barra.*
            //
            // *A margem passa a cobrir o MAIOR dos dois — *a ponta redonda ou
            // metade do bloom.*
            // ===============================================================
            const metadeDoBloom = (larguraBarraSegura * 2.4 * FOLGA_DO_HALO) / 2;
            const margemDoChao = Math.max(raioDaPonta, metadeDoBloom);
            const chao = altura - margemDoChao;
            pontasLinha[i] = { x, y: chao - comprimento, base: chao, lado: 1, alcance: distanciaAteABorda };
            ctx.moveTo(x, chao);
            ctx.lineTo(x, chao - comprimento);
          } else {
            // ===============================================================
            // O SINAL, e o caso do ZERO
            // ===============================================================
            // ***`Math.sign(0)` devolve `0`*** — *e um `lineTo` no proprio
            // `moveTo` e' um traco DEGENERADO: com o `lineCap: 'round'` ele
            // colapsa num ponto, e a barra **desaparece**.*
            //
            // *E o `tocando: 0` poe o `v` exactamente em `0`* — *logo o caso
            // nao e' raro: e' a pausa.*
            //
            // **Por isso o zero escolhe um lado** (`+`), *e a barra parada
            // fica um quadrado do tamanho da largura, **para cima do eixo** —
            // que e' o `minHeight` deles a valer.*
            // ===============================================================
            // ===============================================================
            // 2026-10-27 — ***E COM DISCO, O LADO NUNCA E' PARA BAIXO***
            // ===============================================================
            // ***MEDIDO: com o eixo no chao e o `lado` a valer `-1`, o `lineTo`
            // ia para `chao + comprimento`*** — *para FORA do canvas.*
            //
            //     coluna a coluna, o `normal|espelhado` depois do eixo descer:
            //         x=300 .. x=470   y 238..479   ** 8 a 14 px **
            //     *isto e' so' a linha de base e alguns pontos no chao:*
            //     ** as barras do lado direito NAO existiam.**
            //
            // *O `lado` existe para o `espelhado` crescer para os DOIS lados
            // do eixo — e isso so' faz sentido quando o eixo esta' no MEIO.*
            //
            // **Com o eixo no chao, so' ha' um lado: para cima.**
            // *A simetria do `espelhado` vem entao do `v` COM SINAL no
            // comprimento (que ja' vem) — e nao do `lineTo` a atravessar o
            // chao.*
            //
            //     eixo no meio (sem disco) ... `lado` decide  .. sobe OU desce
            //     eixo no chao (com disco) ... sempre `+1`     .. sobe SEMPRE
            //
            // > ### ***"Um eixo no chao nao tem lado de baixo. *Mandar metade
            // > ### das barras para baixo dele e' desenha'-las fora do canvas."***
            // ===============================================================
            const eixoNoChao = haDisco;
            const lado = eixoNoChao ? 1 : (v < 0 ? -1 : 1);
            pontasLinha[i] = { x, y: eixo - lado * comprimento, base: eixo, lado, alcance: distanciaAteABorda };
            ctx.moveTo(x, eixo);
            ctx.lineTo(x, eixo - lado * comprimento);
          }
        }
      };

      // =====================================================================
      // 2026-10-25 — A COR SAI DO `strokeStyle` GLOBAL E PASSA A SER DA BARRA
      // =====================================================================
      // ***Antes o `strokeStyle` era um gradiente **vertical** unico*** — *e no
      // anel todas as barras ficavam da **mesma** cor, porque o gradiente varia
      // em `y` e as barras sao **radiais**.*
      //
      // **Agora cada barra tem a sua**, *pelo angulo (`corDaBarra(i)`), como o
      // `SpectrumItem.cpp:823-833` deles e a receita R1 do audioMotion.*
      //
      // **E o brilho acompanha** — *um barra com halo de outra cor seria o mesmo
      // erro de «dois desenhos que nao combinam».*
      // =====================================================================
      const corDaBarrinha = corDaBarra(i);
      // ***E as duas passadas do BRILHO — *antes* do traco principal.***
      // *A barra agora tem largura propria (`larguraFita`), e o brilho e'
      // ela mais gorda — *e nao um multiplicador de um traco de `1px`.*
      //
      // ***E os factores recuaram de `2.6`/`1.7` para `1.76`/`1.27`:*** *com um
      // traco de `1px` o brilho tinha de ser **muito** mais grosso para se ver
      // — *mas agora a barra ja' tem `14.2px` de fita, e um brilho a `2.6×`
      // (`37px`) tapava as barras vizinhas.*
      //
      //     barra `14.2px`  ->  brilho1 `25.0`  ·  brilho2 `18.0`
      //     e o `passo` e' `20.3` — *logo `37px` de brilho invadia a barra do lado.*
      //
      // > ### ***"O brilho tem de CABER no passo. *Um brilho mais largo que o
      // > ### passo nao e' brilho — e' a barra do vizinho."***
      // ***E O TECTO E' POR BARRA — *o `tetoDoHalo` sozinho nao chega.***
      //
      // *O `tetoDoHalo` garante `halo <= passo` — *mas isso e' a margem que
      // uma barra do MEIO tem, `passo / 2` para cada lado.*
      //
      // **As duas barras das pontas nao tem essa margem:** *a barra `0` tem
      // `passo / 2` a' esquerda e `largura − passo/2` a' direita.* *A margem
      // dela e' `min(x, largura − x)`, e e' essa que manda.*
      //
      //     `x = i * passo + passo / 2`  (calculado dentro do `tracarBarra`)
      //     `margem = min(x, largura − x)`
      //     `tetoLocal = 2 * margem / larguraFita`
      //
      // *Com a barra 0 num canvas de `600`: `min(6,25; 593,75) = 6,25`* —
      // *logo `tetoLocal = 12,5 / 8,75 = 1,4286`, e o halo mede `12,5`
      // **exactos**: comeca em `x = 0` cravado.*
      //
      // > ### ***"O `tetoDoHalo` global diz «cabe no passo». O `tetoLocal` diz
      // > ### «cabe no CANVAS». *Os dois sao precisos, e o segundo e' o que
      // > ### faltava."***
      //
      // *Na `curva` a barra nao usa `x` — *ela desenha no `i * passoX` da
      // onda, e o `min` do tecto local nao se aplica: fica so' o global.*
      // =====================================================================
      const xDaBarra = i * passo + passo / 2;
      const margemDaBarra = circular ? Infinity : Math.min(xDaBarra, largura - xDaBarra);
      const tetoLocal = Math.max(1, (2 * margemDaBarra) / Math.max(0.001, larguraFita));
      // 2026-10-27 (premium): o brilho ACENDE com o nivel — a ~45% com sinal baixo (o
      // `inactiveOpacity` do Swiftify) e a 100% com sinal cheio. A barra solida fica a 1.
      const nivelDaBarra = Math.max(0, Math.min(1, bruto));
      const acendeDoBrilho = 0.45 + 0.55 * nivelDaBarra;
      // ===================================================================
      // 2026-10-27 - ***O BLOOM APAGAVA O PERFIL***
      // ===================================================================
      // *MEDIDO (`as-formas-do-perfil-do-painel.mjs`):*
      //
      //     o `escurecer(0,55)` num amarelo de `203` da' **`112`** — *o perfil existe*
      //     mas o desenho real do `normal|barras` media **`190 -> 209`**, so' `19`
      //
      // ***Porque o halo desenhava a barra INTEIRA com a cor CHEIA:***
      //
      //     `ctx.strokeStyle = corDaBarrinha;`   <- *sem gradiente*
      //     `0,11` de alfa, em tracos de `2,4x` — *e a base ficava clara*
      //
      // > ### ***"O perfil existe na barra solida — e o bloom apaga-o."***
      //
      // *A cura: o gradiente calcula-se ANTES do halo, e o halo usa-o.*
      // *O brilho escurece na base como a barra, e o perfil sobrevive.*
      //
      // ***E O `traçarBarra` VEM PRIMEIRO, PORQUE E ELE QUE ENCHE O ARRAY.***
      // *MEDIDO depois da primeira tentativa: **o perfil desapareceu de todos os
      // modos** (`circular|barras` `50 -> 2`, `normal|barras` `48 -> 0`).*
      // *Porque o `pontasDoAnel[i]` / `pontasLinha[i]` so' sao escritos DENTRO
      // do `tracarBarra` — e eu fui busca-los antes de ele correr.*
      // ***Chamar o `tracarBarra` aqui e' barato:*** *ele faz `beginPath()` e
      // constroi o caminho — **sem `stroke`, nao pinta nada.***
      // ===================================================================
      tracarBarra();
      let pincelDaBarra = corDaBarrinha;
      const pontaDoPainel = circular ? pontasDoAnel[i] : pontasLinha[i];
      const temPerfil = pontaDoPainel
        && typeof ctx.createLinearGradient === 'function';
      if (temPerfil) {
        const x0 = circular
          ? cx + Math.cos(pontaDoPainel.a) * pontaDoPainel.r0
          : pontaDoPainel.x;
        const y0 = circular
          ? cy + Math.sin(pontaDoPainel.a) * pontaDoPainel.r0
          : pontaDoPainel.base;
        const x1 = circular
          ? cx + Math.cos(pontaDoPainel.a) * Math.max(pontaDoPainel.r0 + 1, pontaDoPainel.r)
          : pontaDoPainel.x;
        const y1 = circular
          ? cy + Math.sin(pontaDoPainel.a) * Math.max(pontaDoPainel.r0 + 1, pontaDoPainel.r)
          : pontaDoPainel.y;
        const grad = ctx.createLinearGradient(x0, y0, x1, y1);
        // *A base a `55 %` de luz, a ponta cheia.*
        grad.addColorStop(0, escurecer(corDaBarrinha, 0.55));
        grad.addColorStop(1, corDaBarrinha);
        pincelDaBarra = grad;
      }
      for (const [fator, alfa] of (circular ? BRILHO_DAS_BARRAS : BRILHO_DO_PAINEL)) {
        ctx.globalAlpha = Math.min(1, alfa * acendeDoBrilho);
        // ***O HALO LEVA O MESMO PERFIL*** — *e nao a cor cheia.*
        ctx.strokeStyle = pincelDaBarra;
        // *O `Math.min` e' o «cabe no passo» a valer:* *um halo mais largo que
        // o passo nao e' brilho — e' a barra do vizinho, e nas pontas e' tinta
        // fora do canvas.*
        ctx.lineWidth = larguraFita * Math.min(fator, tetoDoHalo, tetoLocal);
        tracarBarra();
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // =====================================================================
      // 2026-10-27 — ***A BARRA GANHA PERFIL: a base escura, a ponta clara***
      // =====================================================================
      // *E' a unica coisa das imagens do operador que NENHUM dos dois
      // repositorios faz.*
      //
      // ***O `applyPalette()` deles (`SpectrumItem.cpp:362-370`) da' UMA cor
      // por barra*** — *e o nosso `corDaBarraDoAnel` ja' faz o mesmo, com a
      // mesma formula.*
      //
      // *Mas a imagem do operador tem MAIS:* **cada barra vai do escuro na
      // base ao claro na ponta.**
      //
      //     `addColorStop(0, <a cor, mais escura>)`   <- *onde a barra nasce*
      //     `addColorStop(1, <a cor, mais clara>)`    <- *a ponta*
      //
      // *O gradiente corre ao LONGO do raio, na direcao da barra — *por isso
      // se calculam os dois pontos a partir do angulo e do `r0`/`r0+comprimento`.*
      //
      // ***E so' no NUCLEO:*** *o halo fica com a cor unica — *um brilho com
      // gradiente lê-se como duas cores, e nao como luz.*
      //
      // **AUDITORIA (2026-10-27) — *essa decisao estava ERRADA, e a medicao
      // mostrou-o:*** *o halo com cor unica apagava o perfil da barra*
      // (`190 -> 209`, so' `19` de variacao, quando o gradiente da' `203 -> 112`).
      // ***O gradiente e o halo passaram para ANTES deste ponto, e o halo leva o
      // mesmo pincel.*** *Ver o bloco acima.*
      // =====================================================================
      // ***A FONTE CERTA PARA CADA MODO — ja' resolvida ACIMA.***
      //
      // *O `pincelDaBarra`, o `pontaDoPainel` e o `temPerfil` calculam-se antes
      // do halo, porque **o halo leva o mesmo perfil** (a auditoria de
      // 2026-10-27 mostrou que com a cor cheia ele apagava o gradiente).*
      //
      // *Aqui so' se usa o `pincelDaBarra`, que ja' esta' pronto.*
      // =====================================================================
      ctx.strokeStyle = pincelDaBarra;
      ctx.lineWidth = larguraFita;
      tracarBarra();
      ctx.stroke();
      desenhadas++;
      }
      // Peak-hold 60Hz (espectro-perceptual.mjs): pontos luminosos discretos com
      // gravidade acelerada; usa apenas `arc` + `fill` (nunca altera `stroke` nem `lineTo`).
      if (tocando > 0 && typeof ctx.arc === 'function' && typeof ctx.fill === 'function') {
        const raioPonto = Math.max(1.2, Math.min(2.6, larguraBarraSegura * 0.42));
        ctx.save();
        for (let i = 0; i < n; i++) {
          const picoNivel = picosDasBarras[i];
          if (!(picoNivel > 0.03)) continue;
          if (circular) {
            const p = pontasDoAnel[i];
            if (!p) continue;
            const repouso = repousoDoAnel(m, larguraBarraSegura, geo.comprimentoMaximo);
            const compPico = Math.min(
              geo.comprimentoMaximo,
              Math.max(repouso, picoNivel * geo.comprimentoMaximo),
            );
            const sentido = ANEL_CRESCE_PARA_DENTRO ? -1 : 1;
            const rPico = Math.max(
              0,
              Math.min(raioDoCanvas - raioPonto - 2, p.r0 + sentido * Math.min(geo.comprimentoMaximo, compPico + 2)),
            );
            const px = cx + rPico * Math.cos(p.a);
            const py = cy + rPico * Math.sin(p.a);
            ctx.fillStyle = corDaBarra(i);
            ctx.globalAlpha = Math.min(0.32, 0.24 * picoNivel);
            ctx.beginPath();
            ctx.arc(px, py, raioPonto * 1.9, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = Math.min(0.95, 0.5 + 0.45 * picoNivel);
            ctx.beginPath();
            ctx.arc(px, py, raioPonto, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const p = pontasLinha[i];
            if (!p || !(p.alcance > 0)) continue;
            const compPico = Math.min(p.alcance, Math.max(larguraBarraSegura, picoNivel * p.alcance));
            const yPico = Math.max(
              raioPonto + 2,
              Math.min(altura - raioPonto - 2, p.base - (p.lado || 1) * (compPico + 2)),
            );
            ctx.fillStyle = cor;
            ctx.globalAlpha = Math.min(0.3, 0.22 * picoNivel);
            ctx.beginPath();
            ctx.arc(p.x, yPico, raioPonto * 1.85, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = Math.min(0.92, 0.48 + 0.42 * picoNivel);
            ctx.beginPath();
            ctx.arc(p.x, yPico, raioPonto, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      // 2026-10-27 (premium): no `normal`, um campo de luz suave segue as pontas das barras
      // (o `appendRowHalo` deles). `fill` e nao `stroke`: a contagem de tracos nao muda.
      const ptsL = pontasLinha.filter(Boolean);
      if (!circular && ptsL.length >= 8 && typeof ctx.fill === 'function' && typeof ctx.closePath === 'function') {
        ctx.save();
        ctx.fillStyle = cor;
        const esp = Math.max(1.5, passo * 0.7);
        for (const [fator, alfa] of [[2.4, 0.04], [1.6, 0.07], [0.9, 0.1]]) {
          const d = esp * fator;
          ctx.globalAlpha = alfa;
          ctx.beginPath();
          ctx.moveTo(ptsL[0].x, ptsL[0].y - d);
          for (let k = 1; k < ptsL.length; k++) ctx.lineTo(ptsL[k].x, ptsL[k].y - d);
          for (let k = ptsL.length - 1; k >= 0; k--) ctx.lineTo(ptsL[k].x, ptsL[k].y + d * 0.4);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    } finally {
      // **E o `restore` fecha o clip do disco** — *com a mesma condicao do `save`,
      // para o `ctx` falso dos testes (sem `clip`) nao chegar aqui.*
      if (!circular && typeof Path2D === 'function' && typeof ctx?.clip === 'function') {
        ctx.restore();
      }
    }
    // 2026-10-27 (premium, v2): campo de luz que SEGUE as pontas reais das barras (o
    // `appendRingHalo` deles). Faixa fechada preenchida, em camadas com alfa gaussiano;
    // `fill` e nao `stroke`, para nao mexer na contagem de tracos das barras.
    const pontas = pontasDoAnel.filter(Boolean);
    if (circular && pontas.length >= 8 && typeof ctx.fill === 'function' && typeof ctx.closePath === 'function') {
      ctx.save();
      let estilo = cor;
      if (typeof ctx.createConicGradient === 'function') {
        try {
          const gc = ctx.createConicGradient(fase, cx, cy);
          for (let k = 0; k <= 12; k++) {
            gc.addColorStop(k / 12, corDaBarraDoAnel(Math.round((k / 12) * (n - 1)), n, cor));
          }
          estilo = gc;
        } catch { estilo = cor; }
      }
      ctx.fillStyle = estilo;
      const espalha = Math.max(2, larguraBarraDoCampo(pontas, passo));
      // do mais largo e fraco ao mais estreito: o composto aproxima a gaussiana
      const camadas = [[2.2, 0.05], [1.5, 0.08], [0.9, 0.12]];
      for (const [fator, alfa] of camadas) {
        const d = espalha * fator;
        ctx.globalAlpha = alfa;
        ctx.beginPath();
        for (let k = 0; k <= pontas.length; k++) {
          const p = pontas[k % pontas.length];
          const x = cx + (p.r + d) * Math.cos(p.a);
          const y = cy + (p.r + d) * Math.sin(p.a);
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        for (let k = pontas.length; k >= 0; k--) {
          const p = pontas[k % pontas.length];
          const x = cx + (p.r - d * 0.4) * Math.cos(p.a);
          const y = cy + (p.r - d * 0.4) * Math.sin(p.a);
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  return desenhadas;
}

// espessura de referencia do campo de luz: o raio da ponta redonda da barra do anel
function larguraBarraDoCampo(pontas, passo) {
  return Math.max(1.5, passo * 0.7) / 2 + 2;
}

/**
 * **Quanto o desenho custa, por segundo** â€” *e a resposta deles: **pouco**.*
 *
 * > *"the bars are drawn from a frequency analysis of the stream that runs
 * > **once a second** while a song is playing, which costs CPU and battery."*
 *
 * ***E o `core animation` deles INTERPOLA esses alvos.*** *Eles analisam a
 * `~43 Hz` e desenham em `60 Hz`, com a animacao preenchendo o meio.*
 *
 * **A nossa regra, e ela e a mesma:** *o `AnalyserNode` roda a `~30 Hz` (nao a
 * `60`), e o desenho tambem.* *O olho nao distingue, e o custo cai a metade.*
 */
// ===========================================================================
// ***O `PISO_DO_RAIO` E' A FRACAO DO RAIO ONDE AS BARRAS DO ANEL NASCEM.***
// ===========================================================================
// ***Ele era um `const` dentro do `desenhar`*** — *e por isso o
// `meioEfetivoDoAnel` e o `desenharOHalo` nao o podiam ler.*
//
// *Passou a morar aqui quando o `r0` da barra deixou de ser o `meioEfetivo` e
// passou a ser o piso: **o halo tem de limpar as barras, e para isso precisa de
// saber onde elas comecam**.*
//
//     `r0` = `PISO_DO_RAIO * meioEfetivo + onda + espessura/2`
//
// > ### ***"Um numero, tres desenhos. Se ele mora dentro de um deles, os outros
// > ### dois adivinham."***
// ===========================================================================
// ===========================================================================
// 2026-10-27 — ***O PISO DESCE DE `0,35` PARA `0,02`, COMO O `baseLevel` DELES***
// ===========================================================================
// *O `SpectrumStyle.h` do swiftify, no `ring()`:*
//
//     float baseLevel = 0.02f;     // a barra em REPOUSO
//     float levelScale = 1.12f;    // quanto cresce com o sinal
//
// ***O nosso era `0.35`** — *dezassete vezes maior.*
//
// ---------------------------------------------------------------------------
// MEDIDO com `sondas/a-casca-do-anel-com-sinal-vario.mjs`
// ---------------------------------------------------------------------------
//     sinal              raio min   raio max   amplitude
//     silencio              34 %       37 %        3 %    *nunca desaparece*
//     um pico               35 %       94 %       59 %
//     montanha              43 %       94 %       51 %
//     tudo 0.5              64 %       66 %        3 %    *casca uniforme*
//     tudo 1.0              93 %       96 %        3 %    *casca uniforme*
//
//     swiftify ......... `2 %` a `114 %` do raio  -> **112 pontos de percurso**
//     nos .............. `34 %` a `96 %`         ->  ** 62 pontos **
//
// > ### ***«Em silencio o anel ja' esta' a `37 %` do raio: *nunca respira —
// > ### ha' sempre uma casca de tinta.»***
//
// ***E com `tudo 1.0` a amplitude e' `3 %`:*** *o tecto do `meio * 0.045`
// comprime tudo, e o anel fica uma casca uniforme — *a "orla" que o operador
// descreveu.*
//
// ---------------------------------------------------------------------------
// PORQUE A MUDANCA E' SEGURA
// ---------------------------------------------------------------------------
// *O piso le-se num sitio so', e a formula **compensa**:*
//
//     `r0`     = `PISO_DO_RAIO * meioEfetivo + m.amplitude + m.espessura / 2`
//     `espaco` = `raioDoCanvas - 3 - r0`
//     `comprimentoMaximo` = `espaco - raioFinal`
//
// ***Baixar o piso AUMENTA o `espaco`*** — *e o `comprimentoMaximo` cresce com
// ele. **Nao e' um numero que encolhe o anel: e' um numero que lhe da' curso.***
// ===========================================================================
// ===========================================================================
// 2026-10-27 — ***O PISO DESCE DE `0,35` PARA `0,02`, COMO O `baseLevel` DELES***
// ===========================================================================
// *O `SpectrumStyle.h` do swiftify, no `ring()`:*
//
//     float baseLevel = 0.02f;     // a barra em REPOUSO
//     float levelScale = 1.12f;    // quanto cresce com o sinal
//
// ***O nosso era `0.35`** — *dezassete vezes maior.*
//
// ---------------------------------------------------------------------------
// MEDIDO com `sondas/a-casca-do-anel-com-sinal-vario.mjs`
// ---------------------------------------------------------------------------
//     sinal              raio min   raio max   amplitude
//     silencio              34 %       37 %        3 %    *nunca desaparece*
//     um pico               35 %       94 %       59 %
//     montanha              43 %       94 %       51 %
//     tudo 0.5              64 %       66 %        3 %    *casca uniforme*
//     tudo 1.0              93 %       96 %        3 %    *casca uniforme*
//
//     swiftify ......... `2 %` a `114 %` do raio  -> **112 pontos de percurso**
//     nos .............. `34 %` a `96 %`         ->  ** 62 pontos **
//
// > ### ***«Em silencio o anel ja' esta' a `37 %` do raio: *nunca respira —
// > ### ha' sempre uma casca de tinta.»***
//
// ***E com `tudo 1.0` a amplitude e' `3 %`:*** *o tecto do `meio * 0.045`
// comprime tudo, e o anel fica uma casca uniforme — *a "orla" que o operador
// descreveu.*
//
// ---------------------------------------------------------------------------
// PORQUE A MUDANCA E' SEGURA
// ---------------------------------------------------------------------------
// *O piso le-se num sitio so', e a formula **compensa**:*
//
//     `r0`     = `PISO_DO_RAIO * meioEfetivo + m.amplitude + m.espessura / 2`
//     `espaco` = `raioDoCanvas - 3 - r0`
//     `comprimentoMaximo` = `espaco - raioFinal`
//
// ***Baixar o piso AUMENTA o `espaco`*** — *e o `comprimentoMaximo` cresce com
// ele. **Nao e' um numero que encolhe o anel: e' um numero que lhe da' curso.***
// ===========================================================================
export const PISO_DO_RAIO = 0.14;

/**
 * ***O ANEL CRESCE DE FORA PARA DENTRO.***
 *
 * *A opcao B da cunha, escolhida com os numeros na mao:*
 *
 *                              irregularidade   comprimento max visto
 *     `false` (o que era) ...       `7,7 %`         `60,5 px`
 *     `true`  (esta opcao) ..     ** `0,0 %` **     `56,8 px`
 *
 * ***A borda externa deixa de depender do sinal: e' sempre o raio do canvas.***
 * *E a base de cada barra e' calculada para que a mais comprida chegue
 * exactamente a' capa — *nada se perde debaixo dela.*
 *
 * *O custo: com sinal fraco a barra mal sai da capa, e o comprimento medio cai
 * `13 %`.* ***Para voltar atras, e' esta constante.***
 */
export const ANEL_CRESCE_PARA_DENTRO = false;

// ===========================================================================
// ***A GEOMETRIA DO ANEL, NUMA FUNCAO SO'.***
// ===========================================================================
// ***Ela existia em TRES sitios*** — *no `meioEfetivoDoAnel`, no `desenhar`
// (dentro do laco das barras) e no `desenharOHalo`* — *e os tres discordavam
// sempre que eu mexia num deles.*
//
// ***E' o `#301` a valer: «o mesmo dado, e a pergunta e' sempre quem e' que o
// le'».*** *A resposta passa a ser: **todos, e todos daqui.***
//
//     `meioEfetivo` ...... o meio do squiggle, apertado pelo que cabe
//     `curso` ............ `comprimentoMaximo`: do `r0` ate' a borda do canvas
//     `r0` ............... `PISO_DO_RAIO * meioEfetivo + onda + espessura/2`
//
// *Tres desenhos leem isto: as barras do anel, o halo, e os testes.*
// =========================================================================
export function geometriaDoAnel(largura, altura, n = 48, ladoDoAro = null, corte = 'serra', forma = 'barras') {
  const m = medidasDoSquiggle(largura, altura);
  // =======================================================================
  // 2026-10-27 — ***A MESMA CONTA DO `desenhar`, E O MESMO `m`.***
  // =======================================================================
  // *O `desenhar` corrige o `m.meio` para nascer à volta da capa (L1969), mas
  // **esta função faz o seu PRÓPRIO `medidasDoSquiggle`** — e ignorava a
  // correcção.*
  //
  // *MEDIDO (`o-stack-do-anel-234.mjs`): um segundo anel, **48 pontos a `234`**,
  // desenhado pela L2771 — *a onda do ramo `circular`, com o `meioEfetivo`
  // calculado aqui a partir do `m.meio` antigo (`233`).*
  //
  // > ### ***"Dois `m`, e eu corrigi um. Vigesima segunda variante do `#301`."***
  // =======================================================================
  if (forma === 'onda' && ladoDoAro && ladoDoAro > 0) {
    m.meio = ladoDoAro / 2 + m.amplitude + m.espessura / 2 + 7.6;
  }
  const raioDoCanvas = Math.min(largura, altura) / 2;
  const raioPasso = ladoDoAro && ladoDoAro > 0
    ? Math.max(ladoDoAro / 2, m.meio * 0.65)
    : m.meio;
  const passo = (2 * Math.PI * raioPasso) / Math.max(1, n);
  // Proporcao radial de precisao (~0,22 do passo na borda do aro, teto 6.2px):
  // impede os blooms de se fundirem na base da capa ("efeito tampinha") e
  // preserva ar visivel entre as 48 agulhas radiais.
  const larguraBarra = Math.max(1.5, Math.min(6.2, passo * 0.22));
  const raioDaPonta = larguraBarra / 2;
  // =========================================================================
  // ***A CONTA, COM OS SINAIS CERTOS — E ELA JA' ESTEVE ERRADA DUAS VEZES.***
  // =========================================================================
  // *A barra e' um traco com `lineCap: 'round'`, e a ponta arredondada sai
  // `raioDaPonta` **para alem** do fim da linha.* *Logo:*
  //
  //     a LINHA ...... `r0` ate' `r0 + curso`
  //     a TINTA ...... `r0 - raioDaPonta` ate' `r0 + curso + raioDaPonta`
  //
  // ***O `meioEfetivo` reserva a LINHA do squiggle*** — *a onda mais a espessura
  // do traco.* *A ponta da barra nao entra nesta reserva: ela e' absorvida pelo
  // `curso`, que encolhe para a acomodar.*
  //
  //     `meioEfetivo` = `min(m.meio, raioDoCanvas - amplitude - espessura/2)`
  //     `curso`       = `max(1, raioDoCanvas - 3 - r0 - raioDaPonta)`  (2026-10-27: medido do `r0`; os exemplos abaixo, com `-5,34`, sao da formula antiga)
  //
  // *Com o canvas de `410`:*
  //
  //     `meioEfetivo` = `min(201,05; 205 - 1,97 - 1,23)` = ** `201,05` **  ← o `m.meio` manda
  //     `curso`       = `205 - 3 - 6,29 - 201,05` = ** `-5,34` **
  //
  // > ### ***"O `curso` NEGATIVO nao e' um erro de sinal — *e' a MEDIDA a dizer
  // > ### que a barra nao cabe.*"`
  //
  // ***A causa esta' a montante, e nao nesta linha:*** *o `m.meio` deixa apenas
  // `3,95 px` ate' a borda do canvas (`205 - 201,05`), e a ponta da barra sozinha
  // quer `6,29`.* **A barra e' mais grossa do que o espaco que existe para ela.**
  //
  // *Nao se corrige isto com um numero maior aqui — corrige-se tornando a barra
  // mais FINA.* *E' o que este modulo faz agora, e por isso o tecto geometrico
  // (`- 3`) passou a ser medido contra a `larguraBarra` reduzida.*
  //
  // -------------------------------------------------------------------------
  // *A largura da barra, apertada pelo que o anel pode gastar.*
  // -------------------------------------------------------------------------
  // *O `passo` (e logo a largura) nasce do `m.meio`, e nao do `meioEfetivo` —
  // *as barras dividem a circunferencia do squiggle que ja' existe.*
  // =========================================================================
  // 2026-10-27 — REESCRITO DE RAIZ (plano de correcao, Ataques 1 e 2):
  // o `meioEfetivo` reserva so' a LINHA do squiggle (onda + espessura); a ponta
  // da barra pertence ao CURSO, que se mede do `r0` (onde a barra nasce) e nao
  // do `meioEfetivo`. Antes a ponta era descontada nos dois lados e cancelava-se,
  // deixando o curso em `amplitude + espessura/2` (3,2 px).
  const meioEfetivo = Math.min(m.meio, raioDoCanvas - 3 - m.amplitude - m.espessura / 2);
  // `r0` de referencia: o maximo da onda, sem o angulo (a fonte unica do tecto).
  // =====================================================================
  // 2026-10-27 — ***o r0 nasce na capa, e nao no centro***
  // =====================================================================
  // *MEDIDO (`a-varredura-do-piso-com-a-capa.mjs`), com o raio da CAPA a
  // `197 px`:*
  //
  //     `r0` = `36`  ->  sinal `0,5` vai ate' `134`  ->  ** `0 px` visivel **
  //     `r0` = `36`  ->  sinal `0,9` vai ate' `213`  ->  *`14 %` visivel*
  //
  // ***A barra nascia `161 px` por dentro da capa.***
  //
  // *E a referencia faz o contrario:*
  //
  //     o `radial` deles .. `r1 = radius + 1`   <- *a barra comeca NA borda*
  //     o nosso .......... `r0 = piso * 233`    <- *a barra comeca a `36`*
  //
  // **A cura: quando ha' aro, o `r0` e' o RAIO DA CAPA.**
  // *A barra passa a nascer na borda e a crescer para fora, como a
  // referencia — *e tudo o que ela desenha passa a ver-se.*
  // =====================================================================
  // *O `ladoDoAro` chega do `desenhar` (que o recebe do `tela()` do
  // runtime, que o mede no `.vitrine-capa-aro` do DOM).*
  // *Sem aro, fica a formula antiga — os testes e as sondas nao mudam.*
  // =======================================================================
  // 2026-10-27 - ***O `r0` SEGUE O CORTE***
  // =======================================================================
  //     `serra` .. `ladoDoAro/2 + m.amplitude + espessura/2`   (*a onda*)
  //     `liso` ... `ladoDoAro/2 + espessura/2`                 (*sem onda*)
  //
  // *A `m.amplitude` e' a altura da onda do `squiggle` — *se a capa nao ondula,
  // a barra nasce a' mesma distancia em todo o angulo, **e o anel fica um
  // CIRCULO em vez de uma serra.***
  //
  // ***E' a opcao que o operador pediu nos ajustes:*** «as vezes o usuario pode
  // querer um disco ou uma serra» — *e a mesma escolha governa o recorte da capa
  // e a base das barras, porque **as duas saem da mesma onda**.*
  // =======================================================================
  const ondaDoCorte = corte === 'liso' ? 0 : m.amplitude;

  // =======================================================================
  // 2026-10-27 - ***O ANEL CRESCE DE FORA PARA DENTRO (a opcao B)***
  // =======================================================================
  // *MEDIDO antes de aplicar (`a-previsao-da-opcao-b.mjs`), com o sinal real:*
  //
  //                           irregularidade   comprimento max visto
  //     a barra para FORA ..      `7,7 %`          `60,5 px`
  //     a barra para DENTRO .   ** `0,0 %` **        `56,8 px`
  //
  // ***A borda externa deixa de depender do sinal:*** *e' sempre o raio do
  // canvas.* *E a base e' calculada para que a barra mais comprida chegue
  // exactamente a' capa — *nada se perde debaixo dela.*
  //
  // *O custo, dito:* *com sinal fraco a barra mal sai da capa, e o comprimento
  // medio cai `13 %`.* ***Para voltar atras: `ANEL_CRESCE_PARA_DENTRO = false`.***
  // =======================================================================
  const baseDoCorte = ladoDoAro > 0
    ? ladoDoAro / 2 + ondaDoCorte + m.espessura / 2
    : PISO_DO_RAIO * meioEfetivo + ondaDoCorte + m.espessura / 2;

  // *A base de cada barra, quando ela cresce para dentro.*
  // *`borda` e' o sitio de onde ela nasce; `baseDoCorte` e' onde a mais
  // comprida tem de chegar.*
  const bordaDoAnel = raioDoCanvas - 3 - m.espessura / 2;
  const cursoParaDentro = Math.max(1, bordaDoAnel - baseDoCorte);

  const r0 = ANEL_CRESCE_PARA_DENTRO && ladoDoAro > 0 ? bordaDoAnel : baseDoCorte;
  const espaco = Math.max(1, raioDoCanvas - 3 - r0);
  // A barra cede, o tecto manda: nunca mais larga do que metade do espaco.
  const larguraFinal = Math.max(1.5, Math.min(larguraBarra, espaco / 2));
  const raioFinal = larguraFinal / 2;
  // *Com a barra a crescer para dentro, o curso e' a distancia da borda a'
  // capa — *e nao o `espaco` ate' o canvas, que agora esta' do lado de la'.*
  const comprimentoMaximo = ANEL_CRESCE_PARA_DENTRO && ladoDoAro > 0
    ? cursoParaDentro
    : Math.max(1, espaco - raioFinal);
  // (o `meioEfetivo` e' calculado acima, sem a ponta da barra)
  const curso = comprimentoMaximo;
  return Object.freeze({
    m, raioDoCanvas, passo, larguraBarra: larguraFinal, raioDaPonta: raioFinal, meioEfetivo, curso, r0, comprimentoMaximo, onda: ondaDoCorte,
    /** *Onde a barra NASCE, sem a onda* — *o mesmo numero que o halo le'.* */
    piso: PISO_DO_RAIO * meioEfetivo,
  });
}

// ===========================================================================
// ***A GEOMETRIA DO HALO — *e ela reserva o CURSO DAS BARRAS.***
// ===========================================================================
// ***O halo e' a mesma onda das barras, DESLOCADA para fora.*** *Ate' hoje ele
// so' reservava a borda do squiggle, porque o `meioEfetivo` ja' descontava o
// curso inteiro — *o halo nascia onde as barras terminavam.*
//
// ***Agora o curso corre por DENTRO do `meioEfetivo`*** *(do `piso` ate' a
// borda), *e o halo tem de o reservar por inteiro:*
//
//     `sigmaQueCabe` = `(borda do canvas − 3 − borda do squiggle − curso − 1.5
//                       − espessura/2 − amplitude) / (2 · |offset[0]|)`
//
// *O `2 · |offset[0]|` e' o `±2 sigma` dos 5 aneis — o de dentro desce dois
// sigmas, e e' ele que tem de caber.*
//
// > ### ***"O `assert` que me derrubou tres vezes dizia exactamente isto:
// > ### «a faixa invade o anel». *Ele tinha razao nas tres."***
//
// *Exportada para o teste poder LER a formula em vez de a repetir — *foi a
// repeticao que fez os tres testes discordarem do codigo.*
// =========================================================================
export function haloDoAnel(largura, altura, n = 48, faixa = 0) {
  const g = geometriaDoAnel(largura, altura, n);
  const bordaDoSquiggle = g.meioEfetivo + g.m.espessura / 2 + g.m.amplitude;
  const sigmaQueCabe =
    // 2026-10-27 (Ataque 3, opcao a): o halo vive ancorado na linha do squiggle e
    // por DENTRO do curso das barras; o curso ja' nao e' reservado por fora dele.
    // o halo cabe na METADE do curso (centrado em r0 + curso/2); o anel de dentro
    // desce `2 sigma` + onda + meia espessura e tem de ficar acima do r0.
    (g.curso / 2 - 1.5 - g.m.espessura / 2 - g.m.amplitude) /
    Math.abs(HALO.offsets[0]);
  const sigma = Math.max(0.4, Math.min(faixa / 2.2, sigmaQueCabe));
  const recuo = Math.abs(HALO.offsets[0]) * sigma + g.m.espessura / 2;
  return Object.freeze({
    ...g, bordaDoSquiggle, sigmaQueCabe, sigma, recuo,
    raio: g.r0 + g.curso / 2,
  });
}

export const QUADROS_POR_SEGUNDO = 30;
/**
 * O intervalo entre quadros, em ms — *`1000 / 30 = 33.3`.*
 *
 * ===========================================================================
 * 2026-10-26 — ***ELE JA' NAO E' O RELOGIO DO DESENHO.*** *E' o TETO.*
 * ===========================================================================
 * ***O laco passou a ser um `requestAnimationFrame`*** *(`visualizador-runtime.mjs`,
 * `criarOLaco`) — *e um `rAF` bate a `60 Hz`, o relogio da COMPOSICAO.*
 *
 * ***Este numero deixou de ser «de quanto em quanto tempo se desenha» e passou
 * a ser «de quanto em quanto tempo o desenho podera' mudar».***
 *
 * ---------------------------------------------------------------------------
 * PORQUE E' QUE SE CONTINUA A DESENHAR A 30, E NAO A 60
 * ---------------------------------------------------------------------------
 * *O `core animation` do `swiftify` analisa a `~43 Hz` e deixa a animacao
 * preencher o meio.* *A nossa analise e' a `~30 Hz` — *e **desenhar mais vezes
 * do que se analisa nao acrescenta informacao nenhuma:*** *seriam dois quadros
 * a mostrar os mesmos bytes, e o custo a dobrar.*
 *
 * > ### ***"Desenhar a 60 o que se analisa a 30 e' pagar duas vezes pelo mesmo
 * > ### dado — *e a segunda vez nao mostra nada de novo."***
 *
 * *Quem respeita o teto e' o `app.js`* (`campoUltimoQuadro`, `L10155`).
 * **Aqui o numero e' so' a regra, escrita uma vez.**
 */
export const INTERVALO_MS = Math.round(1000 / QUADROS_POR_SEGUNDO);

// ===========================================================================
// O HALO â€” e ele e a MESMA linha do `squiggle`, com o dentro preenchido
// ===========================================================================
// **Portado do `shaders/spectrum_halo.frag` do repo `swiftify`:**
//
//     // o halo ou onda, com as cores ja premultiplicadas, cortadas ao longo da
//     // linha do squiggle de uma capa redonda, **como as barras sao**
//
//     float outsideTheLine(vec2 point) {
//         vec2 p = point - cut.xy;
//         float angle = wave.x * atan(p.x, -p.y) - wave.y;
//         float curve = cut.z + cut.w * sin(angle);      <<< **O SQUIGGLE**
//         float slope = cut.w * wave.x * cos(angle) / max(curve, 1.0);
//         return clamp((length(p) - curve) / sqrt(1.0 + slope*slope) + 0.5, 0.0, 1.0);
//     }
//
// ***E o `cut.z + cut.w Â· sin(angle)` e a formula que EU JA TENHO*** - *a do
// `medidasDoSquiggle`: `meio` e `amplitude`, e `ondas` e o `wave.x`.*
//
// > ***"O halo e as barras partilham a mesma funcao de corte."** - *diz o
// > comentario deles, e a medicao confirma.*
//
// ---------------------------------------------------------------------------
// E O QUE ELE ACRESCENTA, e que as barras nao dao
// ---------------------------------------------------------------------------
// ***As barras sao TRACOS que saem do anel.***
// ***O halo e uma FAIXA em volta dele** - *o contorno preenchido, que faz o
// disco parecer **iluminado** em vez de so ter riscos.*
//
// ***E o `frag` deles desenha o LADO DE FORA da linha:***
// *o `outsideTheLine` devolve `1` fora, e `0` dentro - *e o `clamp` com
// `sqrt(1+slopeÂ²)` e o que **normaliza pela inclinacao da curva**, para a
// espessura nao engordar onde a onda sobe.*
//
// > ***Esse `sqrt(1+slopeÂ²)` e o detalhe que eu nao teria imaginado:***
// > *sem ele, a faixa fica **mais grossa nas encostas** e mais fina no topo.*
// ===========================================================================

/**
 * **Desenha o halo â€” a faixa em volta do anel, seguindo o `squiggle`.**
 *
 * *Devolve o numero de pontos desenhados, como o `desenhar` faz* â€” *e `0`
 * quando nao ha o que desenhar.*
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opcoes
 * @param {number} opcoes.largura
 * @param {number} opcoes.altura
 * @param {number} [opcoes.fase=0]      *o giro, em radianos*
 * @param {number} [opcoes.espessura]   *a grossura da faixa; o padrao e a do squiggle `x 2.2`*
 * @param {number} [opcoes.opacidade=.5] *e ele e **discreto de proposito***
 * @param {string} [opcoes.cor='rgba(255,255,255,1)']
 * @param {number} [opcoes.bater=0]     *`0..1`: quanto o halo incha com o grave*
 */
export function desenharOHalo(ctx, {
  largura, altura, fase = 0, espessura, opacidade = 0.5,
  cor = 'rgba(255,255,255,1)', bater = 0, n = 48,
  // ***A CAPA*** — *sem ela, este halo desenha um SEGUNDO anel na borda do
  // canvas, em vez de à volta da capa. MEDIDO: com o `desenhar` corrigido, a
  // tinta mais perto ficou a `139..145 px` (o anel novo) e a mais longe em
  // **`234..237`** — *o anel ANTIGO, este.*
  ladoDoAro = null, forma = 'barras',
} = {}) {
  if (!ctx || !largura || !altura) return 0;

  const m = medidasDoSquiggle(largura, altura);
  // ***E O MESMO SITIO QUE O `desenhar`:*** *o `meio` nasce à volta da CAPA
  // quando há aro e a forma é `onda`.* *Nos outros casos fica no canvas, como
  // sempre esteve.*
  if (forma === 'onda' && ladoDoAro && ladoDoAro > 0) {
    m.meio = ladoDoAro / 2 + m.amplitude + m.espessura / 2 + 7.6;
  }
  const cx = largura / 2;
  const cy = altura / 2;

  // =========================================================================
  // E A FAIXA TEM DE NASCER **FORA** DA LINHA â€” medido em 22/10/2026
  // =========================================================================
  // ***A primeira versao centrava a faixa `1.5px` fora da linha, e ERRAVA:***
  //
  //     medidasDoSquiggle(464,464):
  //         espessura =  9.280     amplitude = 6.496
  //         meio      = 220.114    ondas     = 19
  //
  //     o raio interno do MEU halo ..... 232.750
  //     a faixa ....................... **20.416**   <<< grossa
  //     a borda de DENTRO ............. **222.542**
  //     e as barras nascem em ......... 224.754
  //
  // > ***A metade de dentro da faixa descia `2.2px` para dentro da linha, e
  // > cobria o comeco das barras.***
  //
  // ***A correccao: o que tem de ficar fora e a BORDA, e nao o centro.***
  // *O raio da linha e o **centro** da faixa, e a borda de dentro e
  // `raioLinha + faixa/2`.*
  // =========================================================================
  // **A BORDA de dentro** - *e ela que tem de limpar as barras.*
  const bordaLinha = m.meio + m.espessura / 2 + m.amplitude;
  const faixa = (espessura ?? m.espessura * 2.2) * (1 + 0.4 * Math.max(0, Math.min(1, bater)));
  // =========================================================================
  // 2026-10-25 — O `1.5` FICA. EU TENTEI TIRA-LO, E TRES TESTES VIRARAM-ME
  // =========================================================================
  // ***A tentativa:*** *«o `bordaLinha` ja' inclui `+ m.amplitude`, logo o
  // `1.5` e' um segundo afastamento sem dono»* — *e medi no papel:*
  //
  //     bordaLinha ............... 236.70
  //     sem `1.5`: raio .......... 239.84
  //     borda de dentro .......... 236.70  >  234.43   ✅ «passa»
  //
  // ***E os testes derrubaram-no, os tres:***
  //
  //     ✖ a linha do halo e a MESMA curva das barras, DESLOCADA para fora
  //     ✖ e a FASE gira a curva, sem mudar a forma
  //     ✖ a faixa do halo fica FORA da linha do anel
  //
  // **E o erro da minha conta:** *o caminho do halo tem **`m.amplitude` para
  // dentro** tambem — o raio **minimo** dos pontos e' `raio − amplitude`, e nao
  // `raio`:*
  //
  //     sem `1.5`: 239.84 − 2.28 = 237.56   (o minimo do caminho)
  //                − 3.14 (meia faixa) = **234.42**
  //     ondeAsBarrasNascem .......................... = **234.43**
  //
  // > ### ***"234.42 > 234.43 — falha por UM CENTESIMO."***
  //
  // > ### ***"O `1.5` nao era um numero sem dono: era a folga. E eu a vi como
  // > ### ruido porque olhei para o `bordaLinha` e nao para a ONDA."***
  //
  // **Segunda vez nesta sessao que uma conta de cabeca caiu perante um `assert`.
  // *O `assert` ganha as duas.***
  // =========================================================================
  // =========================================================================
  // 2026-10-25 — O RAIO DO HALO, AGORA QUE ELE SAO 5 ANEIS
  // =========================================================================
  // ***O `raio` era `bordaLinha + 1.5 + faixa/2`*** — *a metade da faixa, porque
  // havia **uma** faixa centrada nele.*
  //
  // ***Com 5 aneis o de DENTRO desce `2 sigma`*** *(`offsets[0] = -2`), e a
  // borda dele fica em `raio - 2 sigma - espessura/2`.*
  //
  // MEDIDO, com o `raio` antigo:
  //     `a faixa invade o anel: borda 226.63 contra 229.02`
  //
  // > ### ***"O halo de 5 aneis precisa de MAIS margem por dentro — *o `raio`
  // > ### tem de reservar o anel de dentro, e nao a metade da faixa."***
  //
  // **Agora o `raio` reserva `2 sigma + espessura/2`**, e o anel de dentro
  // **tangencia** o nascimento das barras em vez de o invadir.
  // =========================================================================
  // ===================================================================
  // 2026-10-25 — O `meio` DO HALO, e o `meioEfetivo` do `desenhar`
  // ===================================================================
  // ***O `desenharOHalo` nao tem acesso ao `meioEfetivo` do `desenhar`.*** *O
  // `desenhar` corre **depois** dele no `umQuadro` — *logo o valor tem de ser
  // lembrado entre os dois, neste modulo.*
  //
  // **A guarda:** *enquanto o `desenhar` nao correr uma vez, `usarOMeioEfetivo`
  // e' `false` e o halo usa o `m.meio` (o comportamento antigo).*
  //
  // *E o `desenhar` corre no mesmo quadro, **antes** do proximo halo — logo na
  // pratica o valor esta' sempre fresco.*
  // ===================================================================
  const g = haloDoAnel(largura, altura, n, faixa);
  const sigmaDoAnel = g.sigma;
  const raio = g.raio;

  ctx.save();
  ctx.strokeStyle = cor;
  // 2026-10-27 (premium): o halo ganha a cor POR ANGULO, a mesma das barras
  // (`corDaBarraDoAnel`) — como o `SpectrumItem.cpp` deles, que colore cada ponto do
  // halo pela paleta. Gradiente conico quando o canvas o suporta; senao fica a cor unica.
  if (typeof ctx.createConicGradient === 'function') {
    try {
      const g = ctx.createConicGradient(fase, cx, cy);
      const paragens = 12;
      for (let k = 0; k <= paragens; k++) {
        const t = k / paragens;
        // posicao em volta da roda -> indice de barra equivalente (simetrico: fecha a volta)
        const indice = Math.round(t * (Math.max(2, n) - 1));
        g.addColorStop(t, corDaBarraDoAnel(indice, Math.max(2, n), cor));
      }
      ctx.strokeStyle = g;
    } catch {
      ctx.strokeStyle = cor;
    }
  }
  // =========================================================================
  // 2026-10-25 — O HALO DE 5 ANEIS, COM A COBERTURA GAUSSIANA DELES
  // =========================================================================
  // ***O `SpectrumItem.cpp:718-720`, sem traducao:***
  //
  //     `static constexpr float offsets[]  = {-2, -1, 0, 1, 2};`
  //     `static constexpr float coverage[] = {0.977f, 0.841f, 0.5f, 0.159f, 0.023f};`
  //     `constexpr int rings = 5;`
  //
  // **E o laco (`:722-731`):**
  //
  //     `position = curve[point] - inward[point] * (offsets[ring] * sigma)`
  //     `alpha    = clamp(color[3] * coverage[ring] * opacity, 0, 1)`
  //
  // ***Os `coverage` nao sao alfas a escolha: sao a GAUSSIANA amostrada em
  // `±1σ` e `±2σ`.*** *E a cor vem do PONTO — logo o brilho **acompanha a cor por
  // angulo**.*
  //
  // > ### ***"O brilho deles nao e' «uma faixa larga e fraca»: e' a cobertura
  // > ### gaussiana, em 5 aneis. Eu tinha UMA faixa a `2.2x` e um alfa unico — e
  // > ### por isso o anel tinha um contorno uniforme onde o deles respira."***
  // =========================================================================
  ctx.globalAlpha = 1;
  ctx.lineWidth = m.espessura;
  // =========================================================================
  // O `#129` â€” *o `lineCap: round` num caminho que FECHA sobre si mesmo*
  // =========================================================================
  // ***MEDIDO em 23/10/2026, com o `SquiggleRing.qml` deles na mao:***
  //
  // > ### ***"(6) equalizador feio em comparaÃ§ao aos premiums do repositorio
  // > ### switifity"***
  //
  // ***E o defeito NAO era a formula** â€” *a `medidasDoSquiggle` ja e a deles.*
  // ***Era o **traco**:***
  //
  //     `lineCap: 'round'`  ...... ** arredonda as DUAS pontas **
  //     `closePath()` ............ ** e o caminho FECHA sobre si mesmo **
  //
  // > ### ***"Logo onde o traco encontra o seu proprio inicio, *as duas pontas
  // > ### redondas **sobrepoem-se** â€” *e criam um **no**."***
  //
  // ***E o `lineJoin: round` numa onda de 19 ciclos** faz cada crista parecer um
  // **tracinho** â€” *porque o dobradico fica redondo.*
  //
  // -------------------------------------------------------------------------
  // E A REFERENCIA DELES NAO DESENHA CAMINHO NENHUM
  // -------------------------------------------------------------------------
  //     `SquiggleRing.qml` ..... ** e um `ShaderEffect` **
  //                              *a onda e calculada **por pixel**, no fragment shader*
  //
  // > ### ***"E e o `#130`, e e o mais importante: *o deles e uma **funcao
  // > ### continua**; *o meu e um **caminho de N pontos**."***
  //
  // > ### ***"E e por isso que o deles e **fluido** e o meu e **serrilhado**."***
  //
  // -------------------------------------------------------------------------
  // E NAO POSSO USAR SHADER NO `<canvas>` 2D â€” *mas posso chegar perto*
  // -------------------------------------------------------------------------
  //     O `lineCap` vai a **`'butt'`** ... *as pontas cortam a pique, e nao se sobrepoem*
  //     O `lineJoin` vai a **`'round'`** .. *as cristas continuam suaves*
  //     E os PONTOS passam a ser **um por pixel de circunferencia**,
  //       *e nao `max(72, ondas * 4)`* â€” *que davam **76** para uma volta de `440px`*
  //
  // > ### ***"76 pontos numa volta e **um ponto a cada 36px** â€” *e e isso que
  // > ### o olho le como **poligono**."***
  // ========================================================================
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  // **Os 5 aneis** — *cada um com o SEU raio e a SUA cobertura.*
  const circunferencia = 2 * Math.PI * raio;
  const passos = Math.max(180, Math.min(1440, Math.round(circunferencia)));
  for (let anel = 0; anel < HALO.offsets.length; anel++) {
    // =====================================================================
    // 2026-10-25 — O `sigma` E' A FAIXA, NAO A ESPESSURA
    // =====================================================================
    // ***O `bater` existia para INCHAR o halo com o grave*** *(`faixa = base x
    // (1 + 0.4 * bater)`).* **Com o `sigma = m.espessura` o `bater` deixou de ter
    // efeito nenhum** — *`m.espessura` nao sabe do `bater`.*
    //
    // ***E o `3` testes falharam por isso:*** *o `o bater INCHA o halo` mediu
    // `razao = 1.000`, e estava certo a exigir `1.4`.*
    //
    // **O `sigma` passa a ser `faixa / 2.2`** — *a mesma relacao que a faixa
    // antiga tinha com a espessura (`espessura x 2.2`).* **Logo os 5 aneis
    // espalham-se com o `bater` e continuam a caber: `+-2 sigma = +-faixa/1.1`,
    // e a faixa e' o que o desenho prometia.**
    // =====================================================================
    // 2026-10-27: o sigma vem da geometria (fonte unica), limitado pelo que cabe.
    const sigma = sigmaDoAnel;
    const raioDoAnel = raio + HALO.offsets[anel] * HALO.sigmaDaEspessura * sigma;
    // **A cobertura gaussiana** — *o alfa do anel, e a razao de o brilho «respirar».*
    ctx.globalAlpha = Math.max(0, Math.min(1, opacidade * HALO.cobertura[anel]));
    ctx.beginPath();
    for (let i = 0; i <= passos; i++) {
      const t = (i / passos) * Math.PI * 2;
      // **A MESMA curva das barras** - *`meio + amplitude Â· sin(ondas Â· t)`,
      // *deslocada para fora pela borda do anel.*
      const r = raioDoAnel + m.amplitude * Math.sin(m.ondas * t + fase);
      const x = cx + Math.cos(t) * r;
      const y = cy + Math.sin(t) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
  return passos + 1;
}

export { faseDoGiro };
