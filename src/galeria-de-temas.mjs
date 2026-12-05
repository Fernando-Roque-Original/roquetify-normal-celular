/**
 * A GALERIA DE TEMAS — os oito, com a previa e o credito do autor.
 *
 * ===========================================================================
 * O QUE O OPERADOR PEDIU, palavra por palavra
 * ===========================================================================
 *     "cade a galeria de temas? **igual do spicify e do shredos67**?"
 *
 * ***E o modelo que ele nomeou e o `spicetify/marketplace`:***
 * *uma grade de pecas, cada uma com a **previa das cores**, o **nome**, e a
 * **origem**.*
 *
 * ===========================================================================
 * E O DEFEITO QUE ISTO CONSERTA, medido em 22/10/2026
 * ===========================================================================
 *     o seletor `#appearance-theme` ....... dark · black · midnight · soft
 *     o `theme.css` ...................... black · **fluent** · **galaxy**
 *                                          · **hazy** · midnight ·
 *                                          **retroblur** · soft
 *
 * > ***Os QUATRO temas portados do Spicetify estavam no CSS e FORA do seletor.***
 * > *O `theme-bootstrap.js` os conhecia, e o `<select>` estava escrito A MAO.*
 *
 * ***E a licao:*** *uma lista em dois lugares **sempre** diverge - *porque
 * ninguem lembra de mexer nos dois. **Agora ha uma fonte so:*** *o `TEMAS` do
 * `theme-bootstrap.js`, e esta galeria o le.*
 *
 * ===========================================================================
 * O QUE CADA PECA LEVA
 * ===========================================================================
 *   `id` ......... o `data-theme` que o CSS usa
 *   `nome` ....... o rotulo em portugues
 *   `origem` ..... de onde ele veio — "do app" ou "do Spicetify"
 *   `credito` .... **o autor**, quando ha um — *e o operador pediu o credito*
 *   `amostras` ... as TRES cores da previa: fundo, superficie, destaque
 *
 * ***E elas sao as cores de verdade**, copiadas do `theme.css` - *e nao uma
 * invencao.*
 *
 * ===========================================================================
 * E EU INVENTEI SETE DAS OITO — medido depois de escrever
 * ===========================================================================
 *     tema          o que eu escrevi      o `theme.css` diz
 *     ---------------------------------------------------------------
 *     black ....... #000000              #000000        OK
 *     midnight .... #0a1220              **#0e1726**
 *     soft ........ #1a1a1c  (cinza)     **#141d2a**    azulado
 *     fluent ...... #1f1f1f              **#202024**
 *     galaxy ...... #0b0620              **#120a24**
 *     hazy ........ #161018  (escuro)    **#e8ecf2**    ***CLARO***
 *     retroblur ... #101418  (azul)      **#221a15**    ***MARROM***
 *
 * > ***Eu escrevi as cores de cabeca, e o `theme.css` estava ali ao lado.***
 * >
 * > ***E duas estavam erradas no OPOSTO:*** *o `hazy` e um tema **claro**
 * > (`#e8ecf2`), e o `retroblur` e **marrom** (`#221a15`).*
 *
 * > ***"Antes de dizer como e, ler como esta."** - *a licao `#3`.*
 *
 * **E os valores abaixo sao os medidos**, tres por tema: `base`, `raised` e o
 * `highlight` (a superficie mais clara, que e o que da a sensacao de tema).
 * ===========================================================================
 */

/** Os quatro que nasceram com o app. */
export const TEMAS_DO_APP = Object.freeze([
  {
    // **O `dark` nao tem regra propria** - *ele E o `:root` do `styles.css`,
    // medido: `--base: #121212`, `--raised: #181818`, `--highlight: #242424`.*
    id: "dark",
    nome: "Escuro",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#121212", "#181818", "#242424"],
  },
  {
    id: "black",
    nome: "Preto",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#000000", "#0c0c0c", "#1b1b1b"],
  },
  {
    id: "midnight",
    nome: "Azul noturno",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#0e1726", "#152136", "#20304a"],
  },
  {
    id: "soft",
    nome: "Painel suave",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#141d2a", "#1f2b3c", "#2e3f55"],
  },
]);

/**
 * **Os quatro portados do Spicetify.**
 *
 * ***E o credito e deles:*** *o Spicetify e o projeto que mantem estes temas, e
 * ele e **MIT** - *e o operador pediu, no item (9): **"COM CREDITO DO AUTOR"**.*
 *
 * > ***Um tema sem credito e um tema roubado.***
 */
export const TEMAS_DO_SPICETIFY = Object.freeze([
  {
    id: "fluent",
    nome: "Fluent",
    origem: "do Spicetify",
    credito: "Spicetify (MIT)",
    amostras: ["#202024", "#2b2b30", "#35353b"],
  },
  {
    id: "galaxy",
    nome: "Galaxy",
    origem: "do Spicetify",
    credito: "Spicetify (MIT)",
    amostras: ["#120a24", "#1c1136", "#2a1a52"],
  },
  {
    // **Este e CLARO** - *e a previa tem de mostrar isso.*
    id: "hazy",
    nome: "Hazy",
    origem: "do Spicetify",
    credito: "Spicetify (MIT)",
    amostras: ["#e8ecf2", "#f2f4f8", "#ffffff"],
  },
  {
    // **E este e MARROM** - *nao azul.*
    id: "retroblur",
    nome: "Retroblur",
    origem: "do Spicetify",
    credito: "Spicetify (MIT)",
    amostras: ["#221a15", "#2e231c", "#3d2f25"],
  },
]);

// ===========================================================================
// OS QUATRO NOVOS — e DOIS deles sao CLAROS
// ===========================================================================
// ***O pedido do operador:***
//
// > ***"AUMENTAR OS THEMAS AINDA TME POUCOS E TBM PERMITIR MAIS PERSONALIZACAO
// > DAS CORES"***
//
// ***E o que faltava nao era so numero: era ESCOLHA.***
// *Dos oito, **so o `hazy` era claro** — *e um claro frio, cinza-azulado.*
//
//     ocean   escuro, azul de agua funda  - o mais proximo do Spotify
//     wine    escuro, vinho, quente       - o lado do retroblur, saturado
//     paper   **CLARO**, papel quente     - bege, feito para ler
//     mint    **CLARO**, verde-agua       - o par do paper, do outro lado
//
// > ### ***"Nao faltavam temas escuros: *faltava um claro que nao fosse o mesmo."***
//
// ***E o credito e `Roquetify`*** — *e nao Spicetify.*
// *Estes quatro sao meus, e a galeria diz isso. **Um credito errado e pior do que
// nenhum.***
// ===========================================================================
export const TEMAS_DO_ROQUETIFY = Object.freeze([
  {
    id: "ocean",
    nome: "Ocean",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#08202f", "#0d2b3d", "#143a52"],
  },
  {
    id: "wine",
    nome: "Wine",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#2a0d1c", "#3a1428", "#4d1c36"],
  },
  {
    // **Este e CLARO** - *e a previa tem de mostrar isso.*
    id: "paper",
    nome: "Paper",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#eae3d6", "#f6f1e6", "#fffdf8"],
  },
  {
    // **E este tambem e CLARO.**
    id: "mint",
    nome: "Mint",
    origem: "do app",
    credito: "Roquetify",
    amostras: ["#e3efeb", "#f1f8f6", "#ffffff"],
  },
]);

/** Os quatro temas icônicos MIT assimilados na Onda 4. */
export const TEMAS_ASSIMILADOS = Object.freeze([
  {
    id: "catppuccin",
    nome: "Catppuccin Mocha",
    origem: "do Catppuccin",
    credito: "Catppuccin / Spicetify (MIT)",
    amostras: ["#1e1e2e", "#181825", "#313244"],
  },
  {
    id: "dracula",
    nome: "Dracula",
    origem: "do Dracula",
    credito: "Dracula Theme / Spicetify (MIT)",
    amostras: ["#191a21", "#282a36", "#383a59"],
  },
  {
    id: "amethyst",
    nome: "Amethyst",
    origem: "do Amethyst",
    credito: "Geoxor Amethyst (MIT)",
    amostras: ["#0f0d19", "#171426", "#241f3b"],
  },
  {
    id: "nord",
    nome: "Nord Aurora",
    origem: "do Nord",
    credito: "Arctic Ice Studio / Spicetify (MIT)",
    amostras: ["#1c2028", "#242933", "#2e3440"],
  },
]);

/** **A galeria inteira, na ordem em que aparece.** */
export const GALERIA_DE_TEMAS = Object.freeze([
  ...TEMAS_DO_APP,
  ...TEMAS_DO_SPICETIFY,
  ...TEMAS_DO_ROQUETIFY,
  ...TEMAS_ASSIMILADOS,
]);

/**
 * **Acha um tema pelo `id`.**
 * *Devolve `null` quando nao existe* - *e quem chama decide o que fazer, em vez
 * de receber um tema errado em silencio.*
 */
export function acharOTema(id) {
  return GALERIA_DE_TEMAS.find((tema) => tema.id === id) ?? null;
}

/**
 * **Filtra a galeria pela lista de temas que o app aceita.**
 *
 * *O `theme-bootstrap.js` e quem sabe quais valem* - *e esta funcao impede que a
 * galeria ofereca um tema que o CSS nao desenha.*
 *
 * ***E e o outro lado da moeda:*** *antes o seletor escondia temas que existiam;
 * agora ele **so mostra os que existem de facto.***
 */
export function temasValidos(lista) {
  if (!Array.isArray(lista)) return [...GALERIA_DE_TEMAS];
  const permitidos = new Set(lista);
  return GALERIA_DE_TEMAS.filter((tema) => permitidos.has(tema.id));
}
