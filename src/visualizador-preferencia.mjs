/**
 * O VISUALIZADOR — a PREFERENCIA. Os quatro controles da tela da referencia.
 *
 * ===========================================================================
 * A TELA DELES, e os quatro controles - medidos no `SettingsPages.qml`
 * ===========================================================================
 * ```qml
 * ConfigSwitch     "Show audio visualizers"           -> Settings.visualizersEnabled
 * ConfigSelection  "Style"    Normal | Circular       -> Settings.circularVisualizer
 * ConfigSelection  "Shape"    Bars | Wave             -> Settings.visualizerShape
 * (e a Sensitivity, num slider)
 * ```
 *
 * ***E os comentarios deles dizem o que cada um faz:***
 *
 *     L111  // the ring stays mirrored
 *     L132  // with visualizers on, the circular style rounds the cover inside its ring
 *
 * > ***O `Circular` IMPLICA a capa redonda:*** *e o anel que arredonda a arte por
 * > dentro — *e por isso, com o visualizador circular ligado, o controle manual
 * > de "capa redonda" sai de cena.*
 *
 * ===========================================================================
 * E A REGRA QUE DECIDE TUDO AQUI: O ESTILO `circular` EXIGE UM DISCO
 * ===========================================================================
 * **O anel so faz sentido em volta de uma capa REDONDA.** *Numa capa quadrada,
 * um anel circular em volta dela fica torto.*
 *
 * ***Entao o visualizador faz DUAS coisas quando ligado no estilo `circular`:***
 *
 *     1. desenha o anel e as barras
 *     2. **forca o disco a ser `redondo`** - e guarda o modo anterior
 *
 * *E ao desligar (ou trocar para o `normal`), o disco **volta** ao que era.*
 *
 * > ***Isso e o que o comentario `L132` deles descreve, e e o comportamento
 * > certo: ligar o visualizador nao pode OBRIGAR o usuario a tambem trocar o
 * > disco a mao.***
 *
 * ===========================================================================
 * POR QUE ESTE MODULO NAO TOCA NO DOM
 * ===========================================================================
 * *Ele le e escreve o `localStorage` e devolve um objeto.*
 * ***Quem aplica no DOM e o `app.js`*** — *e e por isso que ele tem teste.*
 */

import { prenderSensibilidade, SENSIBILIDADE_MIN, SENSIBILIDADE_MAX } from './visualizador.mjs?v=11';
import { FORMAS, ESTILOS } from './visualizador-desenho.mjs?v=50';

/** A chave, no mesmo padrao das outras preferencias do app. */
export const CHAVE = 'roquetify:visualizador:v1';

/** **Os dois estilos** — *os nomes da tela deles, traduzidos.* */
export const ESTILO_PADRAO = 'circular';

/** **A forma padrao: barras.** *A tela deles mostra `Bars` selecionado.* */
export const FORMA_PADRAO = 'barras';

/** **A sensibilidade padrao: `1.2`** — *o `120%` do print do operador.* */
export const SENSIBILIDADE_PADRAO = 1.2;

// ===========================================================================
// O `#1190` — *o MODO das barras, *e ele NAO e um estilo*
// ===========================================================================
// ***E foi ele que pediu, com a imagem 10:***
//
// > ### ***"esse equalizador quadrados tem que ser **de baixo pra cima** e nao
// > ### da esquerda pra direita"***
//
// ***E o `swiftify` da os DOIS nomes*** (`qml/settings/SettingsPages.qml`
// L112-118): *«Mirrored»* e *«Continuous»*.
//
// > ### ***"E o `#1166`: *é o `#101`: *«duas, e eu vi uma» — *e eu li **um**
// > ### `Segment` e presumi."***
//
// ---------------------------------------------------------------------------
// PORQUE ISTO E UM **MODO** E NAO UM **ESTILO DE NOVO**
// ---------------------------------------------------------------------------
//     ** um modo ** ...... troca o **eixo** do MESMO desenho
//
// ***E o `seg` continua a ser `seg`:*** *só muda de onde a barra nasce — *do
// **meio** (*mirrored*) ou da **base** (*continuo*).*
//
// ***E a `ESTILOS` NAO o recebe:*** *o botão do `Estilo` cicla `ESTILOS` — *e
// um quinto item ali obrigaria o `desenhar` a tratá-lo **duas** vezes.*
// ===========================================================================
/** **Os dois modos** — *os nomes do `swiftify`, traduzidos.* */
export const MODOS = Object.freeze(['espelhado', 'continuo']);

/** **O modo padrao: espelhado.** *E o que o app sempre fez.* */
export const MODO_PADRAO = 'espelhado';

// ===========================================================================
// 2026-10-27 — ***O CORTE DA CAPA: «disco liso» ou «serra»***
// ===========================================================================
// *O pedido do operador:*
//
// > ### ***"adicionar uma opcao la em ajustes do usuario escolher qual o corte
// > ### da capa do disco, porque atualmente nosso disco meio que e' uma serra
// > ### pontiaguda por conta do corte, e nao um disco perfeito, as vezes o
// > ### usuario pode querer um disco ou uma serra entao deixar essa escolha e'
// > ### uma opcao interessante"***
//
// ***E ele tem razao nos dois sentidos:***
//
//     a capa e' recortada pela ONDA do squiggle (`caminhoDaCapa`) — *16.254
//     caracteres de `path()`, e o resultado e' uma serra pontiaguda*
//
//     **as vezes o que se quer e' um disco perfeito** — *um circulo, sem onda*
//
// *E o mesmo dado governa DUAS coisas:* **o recorte da capa e o `r0` das
// barras** — *por isso o `corte` nao e' so' uma cor: muda a geometria.*
//
//     `serra` .. a onda do squiggle (*o que existe hoje — **e o padrao***)
//     `liso` ... um circulo perfeito
//
// *O padrao e' `serra` porque e' o que existe hoje: quem ja' usava a app nao
// ve' o desenho mudar sozinho.*
// ===========================================================================
export const CORTES_DA_CAPA = Object.freeze(['serra', 'liso']);

/** ***O padrao: a serra*** — *o que existia antes desta opcao.* */
export const CORTE_PADRAO = 'serra';

/** **Os rotulos, e nao os nomes** — *o painel mostra estes.* */
export const ROTULO_DO_CORTE = Object.freeze({
  // *`serra` e' a onda; `liso` e' o circulo. Os nomes sao os do operador.*
  serra: 'Serra — a capa ondula',
  liso: 'Disco liso — a capa e um circulo',
});

/** **O padrao e DESLIGADO.** *"Show audio visualizers" nasce off na tela deles.* */
export const LIGADO_PADRAO = false;

// ===========================================================================
// §12.6 — ***OS QUATRO PRESETS, e o que eles NAO sao***
// ===========================================================================
// ***O plano pede quatro nomes:*** `Suave`, `Equilibrado` (padrao),
// `Bass Boosted`, `Cinematografico`.
//
// ---------------------------------------------------------------------------
// ***E O PROJETO JA' TINHA TRES COISAS CHAMADAS «PRESET», nenhuma delas esta***
// ---------------------------------------------------------------------------
// *Antes de escrever uma linha, foi preciso saber **o que ja' existia** —* *e a
// resposta e' que existem tres «presets» e **nenhum e' o do visualizador**:*
//
//     `src/equalizador.mjs:56` .... presets de AUDIO (10 bandas de ganho dB)
//                                   `plano, rock, pop, baixo, vocal, ...`
//     `presets/*.json` ............ presets de TEMA (`dark`, `galaxy`, ...)
//     — nenhum — .................. *o equalizador do VISUALIZADOR*
//
// > ### ***"Um nome que ja' existe noutro sitio e' o comeco de uma confusao.***
// > ### *«Bass Boosted» aqui nao mexe em ganho nenhum: mexe em sensibilidade."***
//
// ***Por isso os presets do visualizador vivem aqui, e nao no `equalizador.mjs`***
// — *sao coisas diferentes que por acaso partilham a palavra.*
//
// ---------------------------------------------------------------------------
// ***E O PRESET NAO E UM SEXTO ESTADO — e' um ATALHO QUE ESCREVE OS CINCO***
// ---------------------------------------------------------------------------
// ***Esta e a decisao de desenho, e ela evita a `#301` na forma mais directa.***
//
// *A tentacao era guardar `preset: 'suave'` ao lado de `sensibilidade: 0.8`.* *E
// entao o objeto podia dizer **duas coisas contraditorias** —* *«sou o Suave» e
// `sensibilidade: 1.9`. *O painel escrevia «Suave», o anel desenhava 190%, e
// **nenhum dos dois estava errado** — *estavam a ler fontes diferentes.*
//
// > ### ***"Duas fontes para o mesmo dado (`#301`). E a segunda so' aparece***
// > ### ***depois de o utilizador mexer num slider — *o caso que ninguem testa."***
//
// ***A cura:*** *o preset **nao se guarda**; ele e' **derivado**.* *O que se
// guarda sao os cinco campos, e o nome do preset e' a pergunta «qual destes
// quatro descreve estes cinco numeros?».*
//
//     preset guardado ......... *pode contradizer os numeros*
//     preset DERIVADO ......... *e' a leitura deles — nunca discorda*
//
// *Mexer num slider nao «sai do preset» nem o apaga: **passa a descrever outro**
// — *ou nenhum, e e' isso que `null` quer dizer.*
// ===========================================================================

/**
 * **Os quatro presets** — *cada um e' um conjunto dos cinco campos.*
 *
 * ***Sao valores, e nao apontadores:*** *um preset que guardasse «aplica o
 * preset X» teria de ser resolvido por quem o le', e cada leitor resolveria a
 * sua maneira.* *Aqui o preset **ja' e'** o estado.
 *
 * *`Bass Boosted` mexe em duas coisas de uma vez:* **a sensibilidade sobe** (o
 * desenho responde mais a cada banda) **e a forma vai para `onda`** — *porque a
 * onda responde ao grave com um deslocamento visivel, e a barra so' com altura.*
 */
export const PRESETS_DO_VISUALIZADOR = Object.freeze({
  // *O mais discreto: pouco movimento, e o anel em volta sem barra nenhuma a
  // competir com ele.*
  suave: Object.freeze({
    estilo: 'circular', forma: 'barras', sensibilidade: 0.7, modo: 'espelhado',
  }),
  // ***O padrao e' o `Equilibrado`*** — *e ele tem de ser **exactamente** o
  // `padrao()`, ou o painel abria a dizer «personalizado» sem ninguem ter
  // mexido em nada.* *Ha' um teste para isto.*
  equilibrado: Object.freeze({
    estilo: 'circular', forma: 'barras',
    sensibilidade: SENSIBILIDADE_PADRAO, modo: MODO_PADRAO,
  }),
  // *A onda, e a sensibilidade alta. E' o unico que troca a FORMA.*
  'bass-boosted': Object.freeze({
    estilo: 'circular', forma: 'onda', sensibilidade: 1.8, modo: 'espelhado',
  }),
  // *A curva, continua (a barra nasce da base, e nao do meio) — *que e' como uma
  // curva de resposta de frequencia se le' num grafico.*
  cinematografico: Object.freeze({
    estilo: 'curva', forma: 'onda', sensibilidade: 1.4, modo: 'continuo',
  }),
});

/** **Os nomes, na ordem em que o painel os mostra** — *o `Equilibrado` primeiro.* */
export const NOMES_DE_PRESET_DO_VISUALIZADOR = Object.freeze([
  'equilibrado', 'suave', 'bass-boosted', 'cinematografico',
]);

/** **Os rotulos, e nao os nomes** — *o painel mostra estes.* */
export const ROTULO_DO_PRESET_DO_VISUALIZADOR = Object.freeze({
  equilibrado: 'Equilibrado',
  suave: 'Suave',
  'bass-boosted': 'Bass Boosted',
  cinematografico: 'Cinematográfico',
});

/** **O `Equilibrado` e' o preset de fabrica** — *o mesmo que o `padrao()`.* */
export const PRESET_DO_VISUALIZADOR_PADRAO = 'equilibrado';

/**
 * **Qual dos presets descreve estes cinco campos** — *ou `null` se nenhum.*
 *
 * ***E' uma PERGUNTA, e nao um estado.*** *Nao ha' nada guardado a contradizer
 * os numeros: cada chamada compara o estado actual com os quatro conjuntos e
 * devolve o nome do que bate certo.*
 *
 * *`null` nao e' um erro — e' o caso do utilizador que ajustou a sensibilidade
 * a' mao.* *O painel mostra «Personalizado», e nao um preset que ja' nao vale.*
 *
 * @param {{estilo:string, forma:string, sensibilidade:number, modo:string}} p
 * @returns {string|null} *o nome do preset, ou `null`*
 */
export function presetDe(p) {
  if (!p || typeof p !== 'object') return null;
  for (const nome of NOMES_DE_PRESET_DO_VISUALIZADOR) {
    const alvo = PRESETS_DO_VISUALIZADOR[nome];
    // ***A comparacao da sensibilidade e' por TOLERANCIA*** — *e nao por `===`.*
    // -----------------------------------------------------------------------
    // ***MEDIDO em 26/10/2026, no browser, e a medicao corrigiu o palpite.***
    // -----------------------------------------------------------------------
    // *Eu tinha escrito aqui que a tolerancia era para o **slider**, porque ele
    // entregaria `Number(value)` de uma string e um `0.1` a somar dez vezes nao
    // daria `1` em ponto flutuante.*
    //
    // ***A sonda `o-probe-presets` mediu os dois factos, e os dois contradizem-me:***
    //
    //     `prenderSensibilidade(1.37)` ... ** `1.37` **  *— ele nao arredonda nada*
    //     o slider, com `min 0.5 step 0.1` ... ** so' visita 16 valores **
    //
    // > ### ***"O slider nao erra um preset: *os quatro caem em `0,7` `1,2`
    // > ### `1,4` `1,8`, *e os quatro estao na lista dos alcancaveis."***
    // >
    // > ### ***"Quem arredonda e' o NAVEGADOR, ao `step` do input — *e por isso
    // > ### o `1.37` da sonda apareceu como `140%`: *o proprio `<input>` o
    // > ### levou a `1.4`, *que e' o Cinematografico. *O painel acertou."***
    //
    // -----------------------------------------------------------------------
    // ***ENTAO PARA QUE SERVE A TOLERANCIA?* PARA O `localStorage`.***
    // -----------------------------------------------------------------------
    // *Um estado que passou por `JSON.stringify` e voltou, ou que foi escrito
    // por uma versao antiga, ou cujo valor veio de uma soma em ponto flutuante —
    // *todos esses podem chegar a `0.7000000000000001`.*
    //
    // *E o custo de a ter e' nulo:* *`0.001` e' **cem vezes menor** que o passo
    // do slider (`0.1`), pelo que nenhum valor que o utilizador consiga escolher
    // a mao cai dentro da tolerancia de outro.*
    //
    // > ### ***"A tolerancia e' estreita de mais para desculpar um engano, e***
    // > ### ***larga de mais para o ponto flutuante a derrubar.***"***
    // =======================================================================
    const perto = Math.abs((p.sensibilidade ?? 0) - alvo.sensibilidade) < 0.001;
    if (p.estilo === alvo.estilo && p.forma === alvo.forma
        && p.modo === alvo.modo && perto) {
      return nome;
    }
  }
  return null;
}

/**
 * **O padrao, e ele e um objeto novo a cada chamada.**
 *
 * *Nao devolver uma constante compartilhada: quem chamar poderia altera-la, e a
 * proxima chamada receberia o valor alterado.*
 */
export function padrao() {
  return {
    ligado: LIGADO_PADRAO,
    estilo: ESTILO_PADRAO,
    forma: FORMA_PADRAO,
    sensibilidade: SENSIBILIDADE_PADRAO,
    modo: MODO_PADRAO,
    // ***O corte da capa*** — *`serra` (a onda) ou `liso` (um circulo).*
    corte: CORTE_PADRAO,
  };
}

/**
 * **Le a preferencia salva, e devolve SEMPRE um objeto valido.**
 *
 * ***Qualquer valor estranho cai no padrao daquele campo, e nao no padrao
 * inteiro*** — *assim um `forma: "cubos"` nao apaga a `sensibilidade` que a
 * pessoa ajustou.*
 *
 * @param {Storage} [armazenamento]  *o `localStorage`; nos testes, um falso*
 */
export function ler(armazenamento = globalThis.localStorage) {
  const p = padrao();
  let bruto = null;
  try {
    bruto = armazenamento?.getItem(CHAVE);
  } catch {
    // *Modo privado, cota cheia, politica: tudo cai no padrao, e nao lanca.*
    return p;
  }
  if (!bruto) return p;

  let salvo;
  try {
    salvo = JSON.parse(bruto);
  } catch {
    // **Um JSON quebrado nao pode derrubar o app.** *Volta ao padrao inteiro.*
    return p;
  }
  if (!salvo || typeof salvo !== 'object') return p;

  // **Campo a campo, e nao o objeto todo.** *Um campo invalido nao apaga os outros.*
  if (typeof salvo.ligado === 'boolean') p.ligado = salvo.ligado;
  if (ESTILOS.includes(salvo.estilo)) p.estilo = salvo.estilo;
  if (FORMAS.includes(salvo.forma)) p.forma = salvo.forma;
  // ***E o `#1192`: *o `modo` tem de passar por este portao TAMBEM.***
  // *Sem esta linha o `modo` salvo cai no padrao — *e o defeito seria **silencioso**
  // (`#1193`): *ele escolhia «continuo», *recarregava, *e voltava a «espelhado».*
  if (MODOS.includes(salvo.modo)) p.modo = salvo.modo;
  // *Um `corte` invalido no `localStorage` cai no padrao — *e nao rebenta o
  // desenho com um `clip-path` que ninguem sabe ler.*
  if (CORTES_DA_CAPA.includes(salvo.corte)) p.corte = salvo.corte;
  p.sensibilidade = prenderSensibilidade(salvo.sensibilidade ?? SENSIBILIDADE_PADRAO);

  return p;
}

/**
 * **Grava a preferencia, e devolve o que foi gravado.**
 *
 * ***Nunca lanca:*** *se o `localStorage` recusar, a preferencia vale nesta
 * sessao e se perde ao fechar — o que e melhor que um erro na cara do usuario.*
 *
 * ---------------------------------------------------------------------------
 * O DEFEITO QUE O TESTE PEGOU, e ele era REAL
 * ---------------------------------------------------------------------------
 * **A primeira versao fazia:**
 *
 * ```js
 * p.sensibilidade = prenderSensibilidade(preferencia.sensibilidade);
 * ```
 *
 * ***E medido: `gravar({ sensibilidade: NaN })` gravava **`1`**, e nao `1.2`.***
 *
 * > ***O `prenderSensibilidade(NaN)` devolve `1`** — *que e um valor VALIDO da
 * > faixa, e nao o padrao.*
 *
 * **E o `ler()` ja fazia a coisa certa:**
 *
 * ```js
 * p.sensibilidade = prenderSensibilidade(salvo.sensibilidade ?? SENSIBILIDADE_PADRAO);
 * ```
 *
 * ***Os dois caminhos tratavam o MESMO caso de formas diferentes.***
 *
 * ---------------------------------------------------------------------------
 * A DISTINCAO QUE IMPORTA — e o SEGUNDO defeito, que o teste tambem pegou
 * ---------------------------------------------------------------------------
 *     NaN / undefined / null / "abc"  ->  "SEM sensibilidade"  ->  o PADRAO
 *     99 / -5 / 0.01                  ->  "fora da faixa"      ->  PRESA na faixa
 *
 * ***E a primeira correcao deste defeito NAO bastou:***
 *
 * ```js
 * p.sensibilidade = (s === null || s === undefined)   // <<< NAO pega o `NaN`
 *   ? SENSIBILIDADE_PADRAO
 *   : prenderSensibilidade(s);
 * ```
 *
 * **MEDIDO: `gravar({ sensibilidade: NaN })` continuava dando `1`.**
 *
 * > ***`NaN !== null` e `NaN !== undefined`** - *e ele caia no
 * > `prenderSensibilidade(NaN)`, que devolve `1` — *um valor VALIDO da faixa, e
 * > nao o padrao.*
 *
 * **E o `prenderSensibilidade` esta CERTO:** *ele prende um numero na faixa, e
 * `1` e o meio dela.* ***A pergunta errada era a minha: eu usei uma funcao de
 * "prender" para responder "isto e um numero?".***
 *
 * ***A pergunta certa e o `Number.isFinite`** - *e ela responde os quatro casos
 * de uma vez.*
 * =========================================================================== */
export function gravar(preferencia, armazenamento = globalThis.localStorage) {
  const p = padrao();
  if (preferencia && typeof preferencia === 'object') {
    if (typeof preferencia.ligado === 'boolean') p.ligado = preferencia.ligado;
    if (ESTILOS.includes(preferencia.estilo)) p.estilo = preferencia.estilo;
    if (FORMAS.includes(preferencia.forma)) p.forma = preferencia.forma;
    // ***E o `#1192`: *o SEGUNDO portao — *o da GRAVACAO.***
    // *O `#101` ao contrario: *são **dois** portoes, *e os dois levam a linha.*
    if (MODOS.includes(preferencia.modo)) p.modo = preferencia.modo;
    // =======================================================================
    // 2026-10-27 — ***E O `corte` VAI NO MESMO PORTAO***
    // =======================================================================
    // *MEDIDO (`os-dois-cortes-medidos.mjs`): a geometria mudava e a tinta
    // mudava (−19 %), **mas o `corte lido` dizia `serra` nos dois.**
    //
    // *Porque este `gravar` reconstroi de `padrao()` e copia campo a campo —
    // *e o `corte` nao estava na lista.*
    //
    // ***E o `aplicarOVisualizador` faz `visualizadorEstado = gravar(...)`
    // logo depois de cada `definirOEqualizador`*** — *logo o campo era apagado
    // no instante seguinte a chegar.*
    //
    // > ### ***"O `#301` pela setima vez: o campo vive em dois sitios — o
    // > ### estado e a lista de copia — e eu a corrigir um."***
    //
    // *E' o mesmo cuidado do `#1192`: **dois portoes, a leitura e a gravacao**,
    // e os dois levam a linha.*
    // =======================================================================
    if (CORTES_DA_CAPA.includes(preferencia.corte)) p.corte = preferencia.corte;
    // **`Number.isFinite` pega `NaN`, `undefined`, `null` e `"abc"` de uma vez.**
    // *So um numero de verdade passa daqui, e o que passar e preso na faixa.*
    p.sensibilidade = Number.isFinite(preferencia.sensibilidade)
      ? prenderSensibilidade(preferencia.sensibilidade)
      : SENSIBILIDADE_PADRAO;
  }
  try {
    armazenamento?.setItem(CHAVE, JSON.stringify(p));
  } catch { /* ver `ler` */ }
  return p;
}

/**
 * **O estilo `circular` exige um disco REDONDO** — *o anel nao faz sentido numa capa quadrada.*
 *
 * ***E e isto que o comentario `L132` deles descreve:*** *"with visualizers on,
 * the circular style rounds the cover inside its ring".*
 *
 * @param {{ligado:boolean, estilo:string}} p
 * @returns {boolean} *`true` quando o visualizador esta a exigir um disco*
 */
export function exigeDiscoRedondo(p) {
  return Boolean(p?.ligado) && p?.estilo === 'circular';
}

/**
 * **Qual disco deve estar valendo, dado o visualizador e o disco escolhido.**
 *
 * ***E ele sao DOIS desde 2026-10-26*** — *o `quadrado` foi removido por
 * inteiro* (ver `MODOS_DO_DISCO`, em `app.js`).
 *
 * @param {object} p         a preferencia do visualizador
 * @param {string} disco     o modo de disco que o usuario escolheu (`capa`/`redondo`)
 * @returns {string} o modo a aplicar
 */
export function discoEfetivo(p, disco) {
  // **O visualizador circular VENCE** - *e o disco escolhido volta quando ele sai.*
  if (exigeDiscoRedondo(p)) return 'redondo';
  return disco;
}

/**
 * **O proximo valor de um controle de dois** — *o padrao dos nossos botoes.*
 *
 * *O `#disco-toggle` cicla entre tres; o `Style` e o `Shape` ciclam entre dois.*
 */
export function proximo(lista, atual) {
  const i = lista.indexOf(atual);
  return lista[(i + 1) % lista.length];
}

/** **Os rotulos, para o `title` e o `aria-label`** — *em portugues, e nao em ingles.* */
export const ROTULO_DO_ESTILO = Object.freeze({
  normal: 'Normal (a base da vitrine)',
  circular: 'Circular (o anel em volta da capa)',
  // **O `(2)` e o `(3)` da nona lista** - *o estilo da imagem 3 que ele deu.*
  // =======================================================================
  // E O `curva` — *a decima lista, e a referencia que ele mandou ler*
  // =======================================================================
  // ***Ele escreveu, e repetiu:***
  //
  // > ### ***"(6) equalizador feio em comparaçao aos premiums do repositorio
  // > ### switifity **use rea la para entender como é feito o de la**"***
  //
  // ***E a referencia e o `qml/immersive/EqualizerCurve.qml`, *que faz a curva
  // como a **soma de dez gaussianas** — *«so the line reads as what the ear
  // gets rather than as ten points».***
  //
  // > ### ***"E o botao do estilo passa a ter **QUATRO** opcoes — *e e o que ele
  // > ### pediu: *«tem que ter um botao ali para ativar ele e escolher se quer o
  // > ### em volta do disco ou se quer o quadradao»."***
  // =======================================================================
  curva: 'Curva (a soma de gaussianas, do swiftify)',
  // =======================================================================
  // =======================================================================
  // ***MEDIDO ao acrescentar o estilo:***
  //
  //       mostraria o valor cru*
  //
  // > ### ***"O teste dos rotulos ja' existia, e apanhou o esquecimento antes
  //
  // *O texto longo diz o que E' — *«o medidor do Winamp»* — porque e' assim que
  // o operador o reconhece: foi ele que o pediu com essas palavras.*
  // =======================================================================
});
export const ROTULO_DA_FORMA = Object.freeze({
  barras: 'Barras',
  onda: 'Onda',
});

// ===========================================================================
// E OS ROTULOS CURTOS — o que CABE no botao
// ===========================================================================
// **MEDIDO em 22/10/2026, com a vitrine aberta:**
//
//     #vtr-visual-estilo ......... **30x44**   <<< a largura do botao
//     #vtr-visual-forma .......... **35x44**
//     #vtr-visual-sensibilidade .. **31x44**
//
// ***E os dois primeiros mostravam o NOME DO CAMPO*** — *"Estilo" e "Forma"* —
// **e nao o que estava escolhido.**
//
// > ***E a referencia deles diz o contrario:***
// >     "Style: Normal | **Circular**"   ·   "Shape: **Bars** | Wave"
//
// ***O botao mostra o VALOR*** - *mas o rotulo longo
// (`"Circular (o anel em volta da capa)"`, `33` caracteres) **nao cabe em
// `30px`**: *o botao estoura ou corta.*
//
// ***E a solucao e a das duas camadas:*** *o texto **curto** no botao, e o
// **longo** no `title` e no `aria-label` — *onde nao ha limite de espaco.*
//
// > ***E o leitor de tela le o longo** - *porque o `aria-label` ganha do texto.*
// ===========================================================================
export const ROTULO_CURTO_DO_ESTILO = Object.freeze({
  normal: 'Normal',
  circular: 'Circular',
  // =======================================================================
  // O `#127` — *o rotulo CURTO ficou com DOIS valores, e o LONGO com quatro*
  // =======================================================================
  // ***MEDIDO em 23/10/2026, ao acrescentar o `curva`:***
  //
  //
  // > ### **longo** e esqueci o **curto**."***
  //
  // > ### ***"E e o mesmo defeito do `#115` (a guarda que existia num sitio) e do
  // > ### `#124` (o nome que existia no repositorio): *acrescentar a **um** mapa,
  // > ### *e nao ao **irmao** dele."***
  //
  // ***E os curtos tem de caber nos `30px` do botao — *medidos em 22/10/2026:*
  // `Curva` tem 5 caracteres, *como `Normal`.*
  // =======================================================================
  curva: 'Curva',
  // =======================================================================
  // =======================================================================
  // acrescentado ao mapa LONGO e esquecido no CURTO, uma vez.*
  //
  // **Hoje ele estava fora dos dois** (*o estilo inteiro tinha sido removido*),
  // *e o teste dos rotulos apanhou-o assim que o estilo voltou.*
  //
  // *E o curto tem de caber nos `30 px` do botao:* `Segmentos` tem 9
  // caracteres contra os 5 de `Normal` **— nao cabe.**
  //
  // > ### ***"Um rotulo curto que nao cabe nao e' curto: e' cortado."***
  //
  // *Fica `Segmentos` no `title` (longo) e `Seg.` no botao* — *a abreviacao
  // que nao se confunde com as outras tres (`Normal`, `Circular`, `Curva`).*
  // =======================================================================
});
export const ROTULO_CURTO_DA_FORMA = Object.freeze({
  barras: 'Barras',
  onda: 'Onda',
});

// ===========================================================================
// E OS ROTULOS DO `MODO` — *as duas camadas, como os outros*
// ===========================================================================
// ***E os nomes vem do `swiftify`*** (`qml/settings/SettingsPages.qml`
// L112-118): *«Mirrored»* e *«Continuous»*.
//
// > ### ***"E o `#1226`: *são **quatro** mapas — *cada campo tem o seu **longo**
// > ### e o seu **curto** — *e é isso que faz o botão caber **e** o leitor de
// > ### tela ler inteiro."***
//
// ***E o longo DIZ DE ONDE CRESCE*** *— *porque «espelhado» sozinho não explica
// nada a quem nunca viu um equalizador.*
// ===========================================================================
export const ROTULO_DO_MODO = Object.freeze({
  espelhado: 'Espelhado (cresce do meio para os dois lados)',
  continuo: 'Contínuo (cresce de baixo para cima)',
});
export const ROTULO_CURTO_DO_MODO = Object.freeze({
  espelhado: 'Espelhado',
  continuo: 'Contínuo',
});

/** **A sensibilidade em passos de `10%`**, e a faixa inteira. */
export const PASSO_DA_SENSIBILIDADE = 0.1;

/**
 * **Aplica um passo na sensibilidade, preso na faixa.**
 *
 * @param {number} atual
 * @param {number} direcao  `+1` ou `-1`
 */
export function passoDaSensibilidade(atual, direcao) {
  const n = prenderSensibilidade(atual) + PASSO_DA_SENSIBILIDADE * (direcao >= 0 ? 1 : -1);
  return prenderSensibilidade(Math.round(n * 100) / 100);
}

export { SENSIBILIDADE_MIN, SENSIBILIDADE_MAX };
