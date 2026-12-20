/**
 * O VISUALIZADOR — a LIGACAO. O `AnalyserNode`, o laco, e o desenho.
 *
 * ===========================================================================
 * ONDE ELE ENTRA NO GRAFO DE AUDIO - e o risco que isso tem
 * ===========================================================================
 * **MEDIDO no `crossfade-audio.mjs:13`, e o comentario e deles:**
 *
 *     "`createMediaElementSource(audio)` **so pode ser chamado UMA VEZ** por
 *     fonte. **o som sai pela AudioContext** -- se o grafo nao chegar ao
 *     destino, nao ha som."
 *
 * ***E o `L152` do mesmo arquivo tem o ponto de extensao:***
 *
 * ```js
 * const saida = noDoEQ ?? barramento;
 * if (noDoEQ) barramento.connect(noDoEQ);
 * saida.connect(mestre);
 * mestre.connect(contexto.destination);
 * ```
 *
 * > ***"O EQ se pendura aqui quando (e so quando) tiver ganho a aplicar. O motor
 * > nao sabe o que ele faz - so onde ele entra."***
 *
 * ---------------------------------------------------------------------------
 * E O `AnalyserNode` TEM UMA PROPRIEDADE QUE RESOLVE O RISCO
 * ---------------------------------------------------------------------------
 * ***Ele e PASS-THROUGH:*** *`entrada -> AnalyserNode -> saida`, **sem alterar o
 * som**.* *Ao contrario de um `GainNode`, ele nao muda nada do que passa.*
 *
 * **E o custo quando ninguem olha e ZERO:** *o `AnalyserNode` so calcula o FFT
 * quando alguem chama `getByteFrequencyData`.*
 *
 * ===========================================================================
 * A REGRA DESTE MODULO, e ela e a mesma do `montar()` deles
 * ===========================================================================
 * > ***"O `try` envolve TUDO (…) todos terminam em `falha` preenchida e o audio
 * > intacto no caminho nativo."***
 *
 * ***Este modulo NAO MONTA GRAFO.*** *Ele **recebe** um contexto e uma fonte, e
 * devolve um analisador — *ou `null`, com o motivo.*
 *
 * > ***Quem decide montar e o motor de audio, que ja sabe fazer isso.***
 * > ***Esta separacao e o que impede o visualizador de quebrar o som.***
 */

import { criarAnalisador, criarDetetorDeBatida, BANDAS, faseDoGiro } from './visualizador.mjs?v=11';
// ===========================================================================
// O `#77` — *este `` fazia o browser carregar DUAS copias do modulo*
// ===========================================================================
// ***MEDIDO em 23/10/2026:*** *o `app.js` pedia `visualizador-desenho.mjs`
// e **este** ficheiro pedia ``.*
//
//     `src/app.js` ................... `visualizador-desenho.mjs?` ** `v=3` **
//     `src/visualizador-preferencia` . `visualizador-desenho.mjs?` ** `v=1` **
//     `src/visualizador-runtime.mjs` . `visualizador-desenho.mjs?` ** `v=1` **
//
// > ### ***"O browser trata `` e `` como **URLs diferentes** — *logo
// > ### carrega o modulo **duas vezes**, e o `ESTILOS` que a tela le e o
// > ### **antigo**, com duas entradas."***
//
// ***E o sintoma foi exactamente esse:*** *o botao do estilo dizia «Circular»
// *e nunca chegava ao `segmentos`.*
//
// > ### ***"E o `subir-a-versao.py` NAO apanhava isto:* *ele sobe o `?v=` nos
// > ### ficheiros que **conhece**, *e estes dois `import` internos ficavam de
// > ### fora — *em silencio."***
//
// ***A regra: o MESMO modulo tem UMA versao, em TODOS os sitios que o citam.***
// ===========================================================================
import { desenhar, desenharOHalo, resetarPicosDoVisualizador, INTERVALO_MS } from './visualizador-desenho.mjs?v=50';


/**
 * **Pendura um `AnalyserNode` numa fonte que JA existe.**
 *
 * ***Nao chama `createMediaElementSource`:*** *quem faz isso e o motor de audio,
 * uma vez por elemento.* **Aqui so se INSERE um no no caminho.**
 *
 * ===========================================================================
 * 2026-10-26 — ***ESTA FUNCAO FOI APAGADA, E O MOTIVO E' O `#301`***
 * ===========================================================================
 * *Ela existia, tinha testes a passar, e **nunca era chamada por ninguem** —
 * *o `app.js` reimplementava-a inline.*
 *
 * ***E ela era o TERCEIRO construtor do no' de audio, com a regra antiga:***
 *
 *     visualizador-runtime.mjs  `fftSize = 256`   <<< este, morto
 *     app.js (motor)            `fftSize = 256`
 *     app.js (YouTube)          `fftSize = 256`
 *
 * > ### ***"Tres copias de uma regra nao sao tres regras: sao uma regra e***
 * > ### ***duas dividas. E esta era a divida que ninguem pagava porque***
 * > ### ***ninguem a chamava."***
 *
 * *Com o `fftSize` a subir para `4096` e as bandas a passarem a ser
 * agrupadas, deixa-la aqui seria deixar uma armadilha:* *no dia em que alguem
 * a ligasse, o visualizador voltava ao defeito de origem — *e os testes dela,
 * a passar, diriam que estava tudo bem.*
 *
 * ***A regra passa a viver num sitio so':*** *o `montarNoDeAudio`, em `app.js`,
 * que constroi o no' **e o mapa das bandas juntos*** (ver o comentario dele).
 * *Quem precisar de inserir um analisador no caminho usa-o a ele.*
 * ===========================================================================
 */

/**
 * **O laco do visualizador.** *Ele le, analisa e desenha — a 30 quadros por segundo.*
 *
 * ***E ele so roda quando ha o que desenhar:***
 *
 *     - o visualizador esta LIGADO
 *     - a vitrine esta ABERTA
 *     - **e a musica esta TOCANDO**  <<< a regra do `is-tocando`
 *
 * > ***"the bars are drawn (…) once a second while a song is playing, which
 * > costs CPU and battery."***
 *
 * *Pausado, ele PARA — e e isso que impede uma animacao perpetua, que e
 * exatamente o que o `motion-performance.test.js` proibe.*
 *
 * @param {object} opcoes
 * @param {() => boolean} opcoes.deveRodar  *`true` quando ha o que desenhar*
 * @param {() => object}  opcoes.medir      *devolve `{bytes, largura, altura}`*
 * @param {(quadro) => void} opcoes.pintar  *recebe o que desenhar*
 */
export function criarOLaco({ deveRodar, medir, pintar, agendar, cancelar } = {}) {
  // =========================================================================
  // 2026-10-26 — ***O LACO PASSOU A PEDIR O QUADRO SEGUINTE A SI PROPRIO***
  // =========================================================================
  // ***Antes era um `setInterval(passo, 33)`.*** *E um `setInterval` tem uma
  // propriedade que o torna errado para desenhar: **ele nao sabe se a janela
  // desenhou.***
  //
  // -------------------------------------------------------------------------
  // O QUE ISSO FAZIA, EM NUMEROS
  // -------------------------------------------------------------------------
  // *O `setInterval` de 33 ms pede 30 quadros por segundo **ao calendario**.*
  // *Num ecra de 60 Hz isso da':
  //
  //     30 pedidos .. contra 60 oportunidades de desenhar
  //     -> cada pedido cai' num quadro de composicao DIFERENTE
  //     -> o desenho e' visto 30 vezes por segundo, em 30 quadros de 60
  //     -> **os outros 30 quadros de composicao mostram o mesmo desenho,
  //        ou nenhum** — *e o olho le' isso como tremor.*
  //
  // ***E o pior nao e' a taxa:*** *e' o DESALINHAMENTO.* *O `setInterval` e' um
  // relogio de parede; o `requestAnimationFrame` e' um relogio de COMPOSICAO.*
  // *Pedir o quadro pelo relogio de parede e' pedi-lo no momento errado — *o
  // desenho chega depois de a composicao ja' ter sido decidida, e espera um
  // quadro inteiro para aparecer.*
  //
  // > ### ***"Um `setInterval` a 30 Hz num ecra de 60 Hz nao da' metade dos
  // > ### quadros: da' 30 quadros, cada um a chegar meio quadro tarde."***
  //
  // -------------------------------------------------------------------------
  // A CURA, E ELA E' DE UMA LINHA
  // -------------------------------------------------------------------------
  // *O `passo` **reagenda-se a si proprio no fim** — *e o pedido do quadro
  // seguinte passa a ser feito **depois** de o anterior ter sido pintado.*
  //
  //     setInterval ..... pede 30/seg, para sempre, mesmo se ninguem desenhou
  //     rAF ............. pede o SEGUINTE so' depois deste — *encadeado*
  //
  // ***E ha' uma segunda virtude, que e' a que interessa ao plano:*** *um
  // `requestAnimationFrame` **para sozinho quando a janela nao esta' visivel**,
  // e o navegador **nao o chama a 60 Hz se nao houver o que compor.** *O
  // `setInterval` continuava a bater com o separador escondido.*
  //
  // -------------------------------------------------------------------------
  // ***E O AGENDADOR CONTINUA A ENTRAR POR PARAMETRO***
  // -------------------------------------------------------------------------
  // *O teste do `22/10` travou porque o `setInterval` era real.* *A regra fica:
  // quem chama pode injectar.* *O que muda e' so' o que se injecta quando
  // ninguem injecta nada.*
  // =========================================================================
  const usandoRafNativo = !agendar && typeof globalThis.requestAnimationFrame === 'function';
  const usandoSetInterval = !agendar && !globalThis.requestAnimationFrame;
  const pedirQuadro = agendar
    ?? globalThis.requestAnimationFrame?.bind(globalThis)
    ?? ((f) => setInterval(f, INTERVALO_MS));
  const largarQuadro = cancelar
    ?? (agendar
      ? clearInterval // *um agendador injectado cancela-se pelo irmao dele*
      : globalThis.cancelAnimationFrame?.bind(globalThis)
        ?? clearInterval);

  let id = null;
  let ultimo = 0;
  let rodando = false;

  function passo() {
    // **A guarda a cada quadro:** *a vitrine pode ter fechado, ou a musica pausado.*
    if (!deveRodar?.()) {
      parar();
      return;
    }
    const agora = Date.now();
    if (usandoRafNativo && ultimo && (agora - ultimo) < (INTERVALO_MS - 1)) {
      if (rodando) id = pedirQuadro(passo);
      return;
    }
    const dt = ultimo ? Math.min(1, (agora - ultimo) / 1000) : 1 / 30;
    ultimo = agora;
    try {
      pintar?.(medir?.(dt));
    } catch {
      // **Um erro no desenho nao pode derrubar o app.** *Para, e o som continua.*
      parar();
      return;
    }
    // ***E so' AQUI ele pede o proximo.*** *Parado, nao pede — e quando o fallback
    // e' `setInterval`, ele ja' e' periodico e nao deve multiplicar timers a cada tick.*
    if (rodando && !usandoSetInterval) id = pedirQuadro(passo);
  }

  function comecar() {
    if (rodando) return;
    rodando = true;
    ultimo = 0;
    id = pedirQuadro(passo);
  }

  function parar() {
    rodando = false;
    if (id !== null) largarQuadro(id);
    id = null;
  }

  return { comecar, parar, estaRodando: () => rodando, umPasso: passo };
}

/**
 * **O visualizador inteiro, montado a partir das pecas.**
 *
 * ***Ele nao sabe de DOM, de audio, nem de `localStorage`.*** *Recebe tudo.*
 * *E por isso que ele tem teste.*
 *
 * @param {object} opcoes
 * @param {() => object} opcoes.preferencia   *devolve `{ligado, estilo, forma, sensibilidade}`*
 * @param {() => boolean} opcoes.estaTocando
 * @param {() => boolean} opcoes.estaVisivel  *a vitrine esta aberta?*
 * @param {() => {ctx, largura, altura}|null} opcoes.tela  *o `canvas` e o tamanho*
 * @param {() => {analisador, bytes}|null} opcoes.fonte    *o no pendurado*
 * @param {() => string|null} [opcoes.corDaCapa]  *a cor **da capa**, quando ha —
 *   *e `null` quando nao ha (capa de outro dominio, ou nenhuma a tocar).*
 */
let corTemaCacheRuntime = '';
let docObservadoCorRuntime = null;
let observadorCorRuntime = null;

function lerCorDoTemaCacheadaRuntime() {
  const docEl = globalThis.document?.documentElement ?? null;
  if (!docEl) return 'rgba(255,255,255,1)';
  if (docObservadoCorRuntime !== docEl) {
    corTemaCacheRuntime = '';
    observadorCorRuntime?.disconnect?.();
    observadorCorRuntime = null;
    docObservadoCorRuntime = docEl;
    if (typeof globalThis.MutationObserver === 'function') {
      observadorCorRuntime = new globalThis.MutationObserver(() => {
        corTemaCacheRuntime = '';
      });
      observadorCorRuntime.observe(docEl, {
        attributes: true,
        attributeFilter: ['style', 'data-theme', 'class'],
      });
    }
  }
  if (!corTemaCacheRuntime) {
    corTemaCacheRuntime = globalThis.getComputedStyle?.(docEl)
      ?.getPropertyValue?.('--brand')?.trim() || 'rgba(255,255,255,1)';
  }
  return corTemaCacheRuntime;
}

export function criarVisualizador({
  preferencia, estaTocando, estaVisivel, tela, fonte,
  // =========================================================================
  // O `#1322` — *a cor do desenho vem da CAPA, e nao de um branco fixo*
  // =========================================================================
  // ***E foi ele que o pediu*** *— a foto `6`: «equalizador feio… *os do
  // switify era bem mais lindos».*
  //
  // ***E o `swiftify` diz de onde vem:*** *`ImmersiveNowPlaying.qml` L170:
  // ** `squiggleColor: PlayerStyle.primary` ** *— *a cor extraida **da capa**.
  // E o `SpectrumStyle.h` L96-98 acrescenta o recurso: *«the cover's extracted
  // colours, ** or the selected theme when no cover palette is available **».*
  //
  // > ### ***"E o `#1318`: *o recurso **ja existe** no app — *o `campoCores`
  // > ### (`app.js` L7743): *`lerAsCoresDaCapa() ?? [paleta neutra]`, *com
  // > ### `try/catch` para a **capa de outro dominio**."***
  //
  // ***E aqui e so a PORTA:*** *o `runtime` nao sabe de capas *— *recebe uma
  // funcao, *como recebe todas as outras.* *Sem funcao, fica o branco de antes.*
  // =========================================================================
  corDaCapa = () => null,
  corDoTema = null,
  agora = () => Date.now(),
  // =========================================================================
  // 2026-10-26 — ***O MOVIMENTO REDUZIDO TAMBEM PARA O LACO (`§8` do plano)***
  // =========================================================================
  // ***O defeito, MEDIDO nas duas pontas — e ele e' o `capa` outra vez:***
  //
  //     `styles.css` `L7455` .. `.vitrine-visualizador { display: none; }`
  //     `styles.css` `L7870` .. `body[data-disco="redondo"] .vitrine-capa
  //                              { animation: none; }`
  //
  // ***O CSS esconde o canvas e para o giro. E o laco continua a correr.***
  // *A ler o `AnalyserNode`, a agrupar `48` bandas logaritmicas, a correr o
  // detetor de batida e a desenhar num canvas que **ninguem ve** —* a `30`
  // *quadros por segundo.*
  //
  // > ### ***"Um efeito escondido por CSS nao esta' desligado: esta' a fazer
  // > ### tudo o que fazia, e a deitar o desenho fora no fim."***
  //
  // *Esta' escrito neste mesmo ficheiro, sobre a `capa`, trinta linhas acima.*
  // ***E o `prefers-reduced-motion` e' o mesmo caso com outro nome.***
  //
  // *E e' a coisa que o plano proibe na letra:*
  //
  //     «Nao basta esconder via CSS mantendo renderizacao e analise
  //     desnecessarias rodando.»
  //
  // -------------------------------------------------------------------------
  // ***E AQUI E' PERMISSAO, E NAO PROIBICAO — *que e' o que torna isto seguro***
  // -------------------------------------------------------------------------
  // ***`undefined` = deixa desenhar.*** *Um chamador que nao saiba do movimento
  // reduzido (os testes, uma versao antiga) nao pode ficar sem visualizador so'
  // porque a funcao nao existe.* *O `app.js` entrega sempre o booleano; quem
  // nao o entregar fica como estava.*
  //
  // *E' o molde do `efeitosPermitidos` do `disco`, e e' de proposito:* *as duas
  // regras sao a MESMA coisa — **um efeito que nao deve aparecer nao deve ser
  // calculado** — e por isso vivem juntas, no mesmo sitio de decisao.*
  // =======================================================================
  movimentoReduzido = () => false,
  // =======================================================================
  // O AGENDADOR ENTRA POR PARAMETRO — e o teste travado foi quem exigiu
  // =======================================================================
  // **MEDIDO em 22/10/2026:** *a primeira versao criava o laco com o
  // `setInterval` **de verdade**, e nao deixava ninguem troca-lo.*
  //
  // > ***`node --test test/visualizador-runtime.test.js` **NUNCA TERMINAVA**.***
  // > *O `sincronizar()` chamava `laco.comecar()`, que agendava um `setInterval`
  // > real — *e o processo do teste ficava pendurado para sempre.*
  //
  // ***E nao era so o teste:*** *em producao, **ninguem** poderia desligar o
  // laco de fora* — *e um laco que nao pode ser desligado e exatamente o que o
  // `motion-performance.test.js` proibe.*
  //
  // **A regra, e ela e a do resto do projeto:** *as dependencias de ambiente
  // entram por parametro.* *E por isso que os outros modulos tem teste.*
  // =======================================================================
  agendar, cancelar,
} = {}) {
  const p = () => preferencia?.() ?? { ligado: false, estilo: 'circular', forma: 'barras', sensibilidade: 1.2 };
  /** A analise das bandas. *Uma so, e ela guarda a referencia de ganho.* */
  let analise = null;
  /**
   * **O detetor de batida.** *Uma so, e ele guarda o espectro ANTERIOR.*
   *
   * > ***"Recriado por quadro, ele nao teria com que comparar — e o fluxo seria
   * > sempre zero. E' o espelho que faz a medida existir."***
   */
  let detetor = null;
  let nBanda = BANDAS;
  /** Cache dos ultimos valores de estilo escritos no DOM (evita style recalc redundante). */
  let ultimoDom = null;
  let ultimoDiscoDom = null;
  let ultimoPulso = -1;
  let ultimoBrilhoBatida = -1;
  let ultimoAgudos = -1;
  /** O inicio da contagem, para a fase do `squiggle`. *Uma volta por minuto.* */
  const nascimento = agora();
  /** Quando a pagina/Activity vai para segundo plano (Android onStop / document.hidden), o rAF pausa a 0 FPS. */
  let paginaOculta = Boolean(globalThis.document?.hidden);

  function deveRodar() {
    if (paginaOculta) return false;
    const pref = p();
    return Boolean(pref.ligado)
      && efeitosPermitidos(pref)
      && Boolean(estaVisivel?.())
      && Boolean(estaTocando?.());
  }

  // =========================================================================
  // 2026-10-26 — ***A CAPA NAO TEM EFEITOS — *e nao por CSS***
  // =========================================================================
  // ***A regra do operador, com as palavras dele:***
  //
  // > ### ***"deixa o quadrado sem animaçoes quando decidir por somente a capa
  // > ### da musica na vitrine ela nao tera efeitos somente havera efeitos se
  // > ### for disco"***
  //
  // *Ou seja: `capa` ⇒ **zero** efeitos; `redondo` ⇒ o anel e o que vier com ele.*
  //
  // -------------------------------------------------------------------------
  // E A REGRA NAO ESTAVA A CHEGAR AQUI
  // -------------------------------------------------------------------------
  // *O `preferencia()` do `app.js` ja' entregava `disco` — *com um comentario
  // a dizer «quem desenha le' da MESMA fonte que o CSS».*
  //
  // ***Mas este ficheiro nunca leu esse campo.*** *Um `grep` por `disco` aqui
  // dava tres resultados, e os tres eram a palavra em COMENTARIOS sobre a
  // velocidade da onda e do halo.*
  //
  // *Logo, com a capa escolhida e som a tocar, o `deveRodar` respondia `true`
  // na mesma:* *o visualizador **lia o analisador, analisava 48 bandas, corria
  // o detetor de batida e desenhava no canvas a cada quadro** — *enquanto o CSS
  // escondia o resultado.*
  //
  // > ### ***"Um efeito escondido por CSS nao esta' desligado: esta' a fazer
  // > ### tudo o que fazia, e a deitar o desenho fora no fim."***
  //
  // *E e' exactamente o que o plano proibe, na letra:*
  //
  //     «Nao basta esconder via CSS mantendo renderizacao e analise
  //     desnecessarias rodando.»
  //
  // *A folga tambem e' de bateria:* *o caso mais comum do dia-a-dia e' o da
  // pessoa que escolheu so' a capa — *e era esse o caso em que o trabalho todo
  // continuava a acontecer.*
  //
  // -------------------------------------------------------------------------
  // ***E' AQUI, E NAO NO `umQuadro`***
  // -------------------------------------------------------------------------
  // *A tentacao era po'r a guarda dentro do `umQuadro`, a' entrada.* *Mas o
  // `deveRodar` e' quem governa o **laco**:* *recusar no desenho deixava o
  // `requestAnimationFrame` a ser pedido a `60 Hz` para nao desenhar nada.*
  // *A guarda tem de estar onde a decisao de trabalhar e' tomada.*
  // =========================================================================
  function efeitosPermitidos(pref) {
    // ***O `undefined` e' PERMISSAO, e nao proibicao.*** *Um chamador que nao
    // saiba do disco (os testes antigos, por exemplo) nao pode passar a nao
    // desenhar nada so' porque o campo nao existe.* *O `app.js` entrega sempre
    // `capa` ou `redondo`; o que nao o entregar fica como estava.*
    if (pref?.disco === 'capa') return false;
    // =======================================================================
    // ***E O MOVIMENTO REDUZIDO PARA O LACO PELO MESMO CAMINHO***
    // =======================================================================
    // *O operador pediu ao sistema operativo para reduzir o movimento.* *O
    // contrato e' esse: **nao animar**.* *Desenhar `30` quadros por segundo num
    // canvas com `display: none` nao e' «animar menos» — e' animar para
    // ninguem, e gastar a bateria toda a faze-lo.*
    //
    // > ### ***"Reduzir o movimento nao e' desenhar o mesmo, mais devagar.***
    // > ### *E' nao desenhar o que so' existe por ser movimento."***
    //
    // *E o `undefined` continua a ser permissao, e o `false` do chamador
    // tambem:* *so' o `true` — o pedido explicito do sistema — para o laco.*
    // =======================================================================
    if (movimentoReduzido?.() === true) return false;
    return true;
  }

  function garantirAnalise() {
    const pref = p();
    if (!analise) analise = criarAnalisador({ bandas: nBanda, sensibilidade: pref.sensibilidade });
    return analise;
  }

  // ***O DETETOR — *criado uma vez, como o analisador.***
  // *Ele guarda o espectro anterior; recriado por quadro, nao teria com que
  // comparar, e o fluxo seria sempre zero.*
  function garantirBatida() {
    if (!detetor) detetor = criarDetetorDeBatida();
    return detetor;
  }

  /** **Um quadro** — *le os bytes, analisa, e desenha.* */
  function umQuadro(dt) {
    const alvo = tela?.();
    const f = fonte?.();
    if (!alvo?.ctx || !f?.analisador) return null;

    // =====================================================================
    // 2026-10-26 — ***OS DOIS ANALISADORES LEEM AS BANDAS, E NAO OS BINS***
    // =====================================================================
    // *Aqui estava `f.analisador.getByteFrequencyData(f.bytes)` — *e os BYTES
    // CRUS seguiam para os dois analisadores.*
    //
    // ***E havia um terceiro consumidor dos mesmos bytes*** *(o campo fluido,
    // em `app.js`), a ler posicoes fixas — *logo os tres tinham de concordar
    // sobre o que a posicao `n` significa.*
    //
    // ---------------------------------------------------------------------
    // E O `fftSize` SUBIU DE `256` PARA `4096` — *o que muda tudo*
    // ---------------------------------------------------------------------
    // *Com `256` havia 128 bytes, e `criarAnalisador` lia os 48 primeiros:*
    // ***bins lineares de 172,3 Hz*** — *e o sub-grave e o grave cabiam os dois
    // no bin 0.*
    //
    // *Com `4096` ha' 2048 bytes.* *Se os analisadores continuassem a ler os
    // bytes crus, o `criarAnalisador` leria os primeiros 2048/48 = **os
    // primeiros 43 bins, isto e' 0 a 460 Hz*** — *e o equalizador inteiro
    // passaria a mostrar so' o grave.*
    //
    // > ### ***"Subir a resolucao da FFT sem agrupar nao mostra mais espectro:***
    // > ### ***mostra um pedaco mais estreito dele."***
    //
    // ---------------------------------------------------------------------
    // A CORRECAO — *o `fonte()` entrega as 48 BANDAS ja' agrupadas*
    // ---------------------------------------------------------------------
    // ***Quem agrupa e' o `app.js`, e num sitio so'*** *(o `lerAsBandas`), para
    // que o anel, a batida e o campo fluido leiam a MESMA coisa.*
    //
    // *E o `fonte()` traz as bandas quando as tem, e os bytes crus quando nao
    // tem* — *e' o que mantem os testes do runtime a funcionar com uma fonte
    // falsa de 128 bytes, e o que faz a degradacao ser honesta em vez de um
    // erro.* *Ver `test/visualizador-runtime.test.js`.*
    // =====================================================================
    const bandas = typeof f.bandas === "function" ? f.bandas() : f.bandas;
    const quadro = bandas ?? (f.analisador.getByteFrequencyData(f.bytes), f.bytes);
    const pref = p();
    const a = garantirAnalise();
    const alturas = a.atualizar(quadro, dt ?? 1 / 30);

    // =====================================================================
    // 2026-10-26 — A BATIDA, E AS TRES PECAS QUE NAO SE FALAVAM (o `#1560`)
    // =====================================================================
    // ***O operador, com as palavras dele:***
    //
    // > ### ***"ao ter as batidas da musica os aros externos do modo onda
    // > ### circular batessem tambem, atualmente eles sao estaticos, e a
    // > ### sensibilidade nao atua muito bem contra eles"***
    //
    // ---------------------------------------------------------------------
    // MEDIDO por leitura do codigo — *e ele tinha razao nas duas metades*
    // ---------------------------------------------------------------------
    // *As tres pecas existiam, e nao se falavam:*
    //
    //     o `bater` ......... existia (`graves`, a media das bandas 0-3)
    //     e chegava .......... SO' ao halo  <- `desenhar()` nao o recebia
    //     a `fase` ........... so' sabia do TEMPO  <- `faseDoGiro(segundos, 0)`
    //     a `sensibilidade` .. ia so' a ALTURA das barras  <- nunca a fase
    //
    // > ### ***"A fase era uma funcao do relogio e de mais nada: ela rodava, e
    // > ### rodava sempre a mesma velocidade — *nao acelerava na batida, nao
    // > ### ondulava com o som."***
    //
    // **E e' isso que explica a queixa da sensibilidade:** *num `onda`+`circular`,
    // mexer no slider fazia as BARRAS crescerem e encolherem, e a ONDA em volta
    // ficava igual. *O controlo mexia numa coisa e o operador olhava para outra.*
    //
    // ---------------------------------------------------------------------
    // A CURA — *o fluxo espectral, e nao o volume*
    // ---------------------------------------------------------------------
    // ***Porque nao bastava usar o `graves`:*** *o `graves` e' a media das 4
    // bandas baixas — *ele sabe o QUANTO ha' de baixo, e nao QUANDO ele bate.*
    // *Um baixo sustentado da' `graves` alto durante 4 segundos; uma batida
    // dura 80 ms.*
    //
    // **O fluxo espectral mede a MUDANCA** — *e so' as subidas:* *e' isso que
    // distingue o ATAQUE da CAUDA.*
    // =====================================================================
    const passoDt = dt ?? 1 / 30;
    const det = garantirBatida();
    const batida = det.atualizar(quadro, passoDt);
    const choque = det.choque ?? 0;
    const agudos = det.agudos ?? 0;

    const fase = faseDoGiro((agora() - nascimento) / 1000, 0);
    // =====================================================================
    // 2026-10-26 — A FASE DO HALO E' PROPRIA, e mais rapida que a da capa
    // =====================================================================
    // ***A `faseDoGiro` e' do DISCO:*** *«uma volta por minuto e pouco» e'
    // a velocidade a que a **capa** roda — *e ela e' partilhada com o
    // `clip-path`, logo nao se lhe toca.*
    //
    // ***Mas o halo nao e' o disco:*** *e' o anel, e o anel tem de **respirar**
    // a outra escala. *MEDIDO: a `62s` a onda anda `0,385 px/quadro` contra uma
    // linha de `2,78 px` — *13,8%, e o olho nao o ve'.*
    //
    //     `VOLTA_DO_HALO_S = 12` ... *uma volta a cada `12s`*
    //         *-> `2 px` por quadro num anel de `227px` de raio*
    //         *-> **72% da espessura da linha** — *e ai' le-se.*
    //
    // ***E o `SquiggleRing.qml` deles confirma a escala:*** *`speed: 0.35`
    // sobre uma onda de `16px` — *uma velocidade de ONDA, nao de disco.*
    //
    // *E ele acelera com a musica:* *parado, a volta base; *a tocar, ate' `2x`.*
    // *E' o `#1522` a fechar as duas metades da queixa — *«estaticas» e «nao
    // tem reacao».*
    // =====================================================================
    const VOLTA_DO_HALO_S = 12;
    const segundoDecorrido = (agora() - nascimento) / 1000;
    const tocando = estaTocando?.() ? 1 : 0;
    // ---------------------------------------------------------------------
    // 2026-10-26 — E A FASE PASSA A SABER DA BATIDA (o `#1560`)
    // ---------------------------------------------------------------------
    // ***Era `faseDoHalo` e mais nada — *uma funcao do relogio.***
    //
    // > ### ***"A onda rodava, e rodava sempre a mesma velocidade — nao
    // > ### acelerava na batida, nao ondulava com o som."***
    //
    // **Agora a fase tem DUAS parcelas, e cada uma faz o seu trabalho:**
    //
    //     a do RELOGIO ... *o giro de base — *a onda anda sempre*
    //     a da BATIDA ..... *um AVANCO a cada batida — *a onda salta*
    //
    // ***Porque somar e nao multiplicar:*** *multiplicar mudaria a VELOCIDADE,
    // e a batida e' um instante. *Um avanco de `0..0.55 rad` a cada batida da'
    // o solavanco que se le' como «bateu» — *e ele nao se acumula para sempre,
    // porque a parcela do relogio continua a mandar.*
    //
    // ***E e' AQUI que a sensibilidade finalmente atua:*** *ela multiplica o
    // avanco da batida. *Agora o slider mexe no quanto a onda REAGE — *que e'
    // o que o nome dele promete, e o que o operador esperava dele.*
    const AVANCO_DA_BATIDA = 0.55;
    const faseDoHalo = (
      (segundoDecorrido / (VOLTA_DO_HALO_S / (tocando ? 2.2 : 1)))
      // *A parcela da batida: `0` quando nao bate, ate' `AVANCO * sensib` no pico.*
      + tocando * batida * AVANCO_DA_BATIDA * (pref.sensibilidade ?? 1.2)
    ) % 1 * 2 * Math.PI;

    // =======================================================================
    // O HALO — e ele e desenhado ANTES das barras
    // =======================================================================
    // **Portado do `shaders/spectrum_halo.frag`** — *e a curva e a MESMA do
    // anel, deslocada para fora.*
    //
    // ***E a ORDEM importa:*** *o halo e uma faixa em volta, e as barras saem
    // do anel - *se ele viesse depois, cobria o comeco delas.*
    //
    // > ***"O halo e as barras partilham a mesma funcao de corte"** - *diz o
    // > comentario deles.* **Aqui elas partilham o mesmo desenho.**
    //
    // ***E o `bater`:*** *a media das bandas graves* - *o halo incha com o
    // baixo, como o campo fluido deles usa o `sub-bass`.*
    //
    // -----------------------------------------------------------------------
    // 2026-10-25 — O `clearRect` ESTAVA A APAGAR ESTE DESENHO
    // -----------------------------------------------------------------------
    // ***MEDIDO E DOCUMENTADO por leitura do proprio codigo:*** *este bloco
    // desenhava o halo (5 aneis gaussianos, portados do Swiftify) e o
    // `desenhar()` — chamado logo depois, na linha `281` — comecava por
    // `ctx.clearRect(0, 0, largura, altura)` (`visualizador-desenho.mjs:549`).
    //
    // > ### ***"O halo era o desenho mais caro do visualizador — e o unico que
    // > ### dava a ILUMINACAO — e era apagado no quadro seguinte ao seu, dentro
    // > ### do MESMO quadro. Nunca apareceu uma vez."***
    //
    // **A cura NAO e' desenhar o halo depois das barras** (*cobriria o começo
    // delas, e o comentario acima explica por que a ordem importa*). **E' limpar
    // o canvas AQUI, antes do halo** — *e o `desenhar` deixa de limpar, porque
    // quem chama ja' limpou.*
    //
    // O `desenhar` continua a limpar quando for chamado SOZINHO (ha' chamadas
    // fora deste laco, nas testes e no arranque), e para isso recebe
    // `limpar: false` aqui e mantem o `clearRect` por omissao.
    // =======================================================================
    alvo.ctx.clearRect(0, 0, alvo.largura, alvo.altura);
    const graves = alturas.length
      ? (alturas[0] + alturas[1] + alturas[2] + alturas[3]) / 4
      : 0;

    // =====================================================================
    // 2026-10-27 - ***O DISCO PULSA NOS GRAVES***
    // =====================================================================
    // *O pedido: «disco pulsando levemente nos graves».*
    //
    // *O `graves` ja' existia — *e o unico sitio onde ele mexia no anel era o
    // `desenharOHalo`, **excluido do `circular|barras` na ronda 58.***
    //
    // **A capa esta' numa `<img>` por cima do canvas** — *logo o pulso e' um
    // `transform` no CSS, e nao um desenho.*
    //
    //     `--pulso` vai de `1` (parado) a `1.03` (grave no maximo)
    //
    // *`3 %` e' «levemente»: um disco que cresce `3 %` le^se como respiracao;`
    // *`10 %` parece um erro de escala.*
    //
    // *E escreve-se so' quando o valor muda o suficiente — *uma escrita de
    // estilo por quadro em `30 Hz` obriga o browser a recalcular estilo; a
    // `0.001` de diferenca ela nao custa nada e nao se ve'.*
    // =====================================================================
    // =====================================================================
    // 2026-10-27 — ***O DISCO DA UMA BATIDA, E NAO UMA RESPIRACAO***
    // =====================================================================
    // *O operador, depois de ver:*
    //
    // > ### ***"ta ficando bom so falta o efeito do bass ne no disco quando
    // > ### tem batida na musica o disco da uma batida"***
    //
    // ***MEDIDO, e o `3 %` era invisivel:*** *o `graves` real oscila `0,196`
    // a `0,484` (a media das bandas 0-3), e com a sensibilidade a `0,6`:*
    //
    //     `0,484 x 0,6 x 0,03 = ** 0,87 % **` ... *`2,3 px` num disco de `263`*
    //
    // ---------------------------------------------------------------------
    // DUAS CAUSAS, e as duas tem referencia
    // ---------------------------------------------------------------------
    //   1. a ESCALA .... *`0,03` para uma media que nunca chega a `0,5`* —
    //                     *o `bass` do `audioMotion` usa `1 + amplitude * valor`
    //                     com a amplitude do UTILIZADOR, e o pico e' `1`*
    //   2. o SINAL ..... *`graves` e' a MEDIA — respira.*
    //                     ***A «batida» e' o `batida`, o detetor de ataque***
    //                     *(`visualizador.mjs`, `AVANCO_DA_BATIDA`): vai a `1`
    //                     no golpe e a `0` entre eles.*
    //
    // *E o `batida` **ja' e' calculado aqui** (L513).*
    //
    //     `golpe = max(batida, graves)` ... *o ataque manda, a sustentacao piso*
    //     `pulso = 1 + 0,10 * golpe`   ... *`26 px` num disco de `263`*
    // =====================================================================
    // =====================================================================
    // ***BASS SHAKE*** — *o disco da uma batida quando a musica bate*
    // =====================================================================
    // *O nome e' do operador, e sao DOIS efeitos diferentes:*
    //
    //     **BASS PUMP** ... *a COROA bombeia*  (`visualizador-desenho.mjs`,
    //                       *o curso da onda abre `18 %` no golpe*)
    //     **BASS SHAKE** .. *o DISCO treme*    (esta linha, *`+10 %` no golpe*)
    //
    // *E os dois usam a MESMA fonte: o `batida`, o detetor de ataque.*
    // *O `graves` (a media) respira; o `batida` bate.*
    // =====================================================================
    if (alvo.dom && alvo.dom.style && typeof alvo.dom.style.setProperty === 'function') {
      const discoDom = alvo.dom.parentElement?.classList?.contains?.('vitrine-disco')
        && alvo.dom.parentElement.style
        && typeof alvo.dom.parentElement.style.setProperty === 'function'
        ? alvo.dom.parentElement
        : null;
      if (alvo.dom !== ultimoDom) {
        ultimoDom = alvo.dom;
        ultimoDiscoDom = discoDom;
        ultimoPulso = alvo.pulsoAnterior ?? -1;
        ultimoBrilhoBatida = -1;
        ultimoAgudos = -1;
      }
      // ***Separacao Respiracao de Grave vs Pancada do Kick***
      const gravesClamped = Math.max(0, Math.min(1, graves));
      const batidaClamped = Math.max(0, Math.min(1, batida));
      const escalaSens = Math.min(1.45, (pref.sensibilidade ?? 1.2) / 1.2);
      const pulso = 1 + Math.min(0.13, 0.026 * gravesClamped + 0.092 * batidaClamped * escalaSens);
      if (Math.abs(pulso - ultimoPulso) > 0.001) {
        alvo.dom.style.setProperty('--pulso', pulso.toFixed(4));
        ultimoPulso = pulso;
        alvo.pulsoAnterior = pulso;
      }

      const brilhoBatida = Math.max(0, Math.min(1, batidaClamped * 0.85 + gravesClamped * 0.15));
      if (Math.abs(brilhoBatida - ultimoBrilhoBatida) > 0.008) {
        const valorBrilho = brilhoBatida.toFixed(3);
        alvo.dom.style.setProperty('--brilho-batida', valorBrilho);
        if (discoDom) discoDom.style.setProperty('--brilho-batida', valorBrilho);
        ultimoBrilhoBatida = brilhoBatida;
      }

      const agudosClamped = Math.max(0, Math.min(1, agudos));
      if (Math.abs(agudosClamped - ultimoAgudos) > 0.008) {
        const valorAgudos = agudosClamped.toFixed(3);
        alvo.dom.style.setProperty('--agudos', valorAgudos);
        if (discoDom) discoDom.style.setProperty('--agudos', valorAgudos);
        ultimoAgudos = agudosClamped;
      }
    }
    // -----------------------------------------------------------------------
    // 2026-10-25 — O HALO SO' EXISTE NA FORMA «ONDA» — como no Swiftify
    // -----------------------------------------------------------------------
    // ***O operador, com print:*** *«tem uma onda cinza em volta que esta
    // atrapalhando o que estamos tentando copiar do swiftify».*
    //
    // **E ele estava a ver o halo — que nunca devia estar ali.**
    //
    // No `SpectrumStyle.h` deles o halo tem `haloOpacity = 0` em TODOS os
    // estilos, e so' o `asWave()` o liga (`:47-54`):
    //
    //     `haloOpacity = 1` · `haloBlur = 0.014` · **`drawsBars = false`**
    //
    // > ### ***"A «onda» deles NAO e' as barras com um halo: e' o halo SOZINHO."***
    // > ***Em todos os outros estilos o halo e' zero — nao e' «mais suave», e'
    // > ausente.***
    //
    // **Aqui ele era desenhado SEMPRE, com `opacidade` por omissao de `0.5` e
    // uma faixa de `20.4 px`** (ver `desenharOHalo`, `medidasDoSquiggle(464)`).
    // *Branco a meia opacidade, `20 px` de espessura, sobre fundo escuro =
    // **a onda cinzenta** que o operador viu.*
    //
    // A REGRA, agora igual a' deles:
    //
    //     **`forma === 'onda'`** ......... o halo e' o desenho (e' a onda)
    //     **qualquer outra forma** ....... nao ha' halo nenhum
    // -----------------------------------------------------------------------
    // -----------------------------------------------------------------------
    // 2026-10-25 — A COR NAO CAI MAIS NO BRANCO: cai no `--brand` do TEMA
    // -----------------------------------------------------------------------
    // ***MEDIDO no codigo:*** *o `corDaCapa?.()` devolvia `rgb(30, 30, 40)` — a
    // paleta NEUTRA — e por isso o `?? 'rgba(255,255,255,1)'` **nunca chegava a
    // correr.** *O anel era cinzento, e nao o rosa do tema.*
    //
    // **O `app.js` ja' devolve `null` quando a paleta e' a neutra** (ver o
    // comentario dele em `corDaCapa`). **Aqui o recurso passa a ser a COR DO
    // TEMA**, *que e' o que o `SpectrumStyle.h` deles manda (`L96-98`):*
    //
    //     «the cover's extracted colours, **or the selected theme when no
    //      cover palette is available**»
    //
    // **E o operador ja' tinha dito o porque:** *«algumas cores de capas nao vao
    // funcionar com o thema que esta aplicado no app entao as vezes nao da pra
    // ver».* *Uma cor de capa sem contraste **desaparece**; o `--brand` do tema
    // **e' escolhido para contrastar com o `--base`** — e' o unico valor que o
    // garante em todos os 11 temas.*
    // -----------------------------------------------------------------------
    const resolverCorDoTema = () => {
      const injetada = typeof corDoTema === 'function' ? String(corDoTema() ?? '').trim() : '';
      if (injetada) return injetada;
      return lerCorDoTemaCacheadaRuntime();
    };
    // ***E a cor escolhida e' UMA so' para o halo e para as barras:*** *dois
    // `corDaCapa?.()` seriam duas leituras do mesmo valor — e ja' houve nesta
    // sessao um par que se separou.*
    // 2026-10-27: a cor do desenho e' SEMPRE a do tema (`--brand`), a mesma dos botoes do app;
    // a cor extraida da capa deixou de a sobrepor (pedido do operador).
    const corDoDesenho = resolverCorDoTema();

    // =====================================================================
    // 2026-10-26 — O HALO DEIXA DE SER SO' DA `onda` (o `#1522`)
    // =====================================================================
    // ***O operador:***
    //
    // > ### ***"e tambem o circular mesmo tem varias linhas em volta que sao
    // > ### estaticas nao se movem e nao tem reaçao isso faz perder qualidade"***
    //
    // ---------------------------------------------------------------------
    // MEDIDO — *e o defeito tem numero*
    // ---------------------------------------------------------------------
    // *Ele ve' «varias linhas em volta» no `circular` + `barras`, que e' o
    // **padrao**. E nesse modo nao ha' halo **nenhum**:*
    //
    //     `circular` + `barras`  ->  `stroke = 144`, `fill = 0`
    //         *e os `144` sao `48 bandas × 3 passadas` — *so' as barras.*
    //
    // > ### ***"O `eOnda` existia porque o halo e' a **mesma curva** do
    // > ### `squiggle`, deslocada. *Mas o halo e' o que faz o anel «respirar» —
    // > ### e sem ele o `circular` so' tem as barras, que sao **radiais e
    // > ### curtas**, logo o contorno le-se como uma borda morta."***
    //
    // ---------------------------------------------------------------------
    // E O MOVIMENTO TAMBEM ERA INVISIVEL — *a segunda metade da queixa*
    // ---------------------------------------------------------------------
    // *Rasterizei o `desenharOHalo` em `t=0s` e `t=10s` e comparei ponto a ponto:*
    //
    //     operacoes diferentes ......... ** 99,7% ** *— ele MOVE-SE*
    //     deslocamento por quadro ....... `0,385 px`
    //     a espessura da linha .......... `2,784 px`
    //     logo o movimento por quadro ... ** 13,8% da espessura **
    //
    // > ### ***"Ele nao estava parado — *estava a mover-se **abaixo do limiar**
    // > ### em que um traco grosso se ve' a mover. *E' por isso que o olho o le'
    // > ### como estatico, e ele esta' certo."***
    //
    // ***A causa exacta:*** *os 5 aneis tem `sigma = faixa/2.2 = 2.78`, mas
    // deslocam-se `0.385px` por quadro. *O anel 1 desloca-se para onde o anel 0
    // estava* — *e o conjunto cobre **a mesma banda de 13.9px**. O contorno geral
    // **nao muda**; so' a distribuicao interna, que e' suave por construcao.*
    //
    // **A correccao: o halo passa a girar a `VOLTA_DO_HALO_S`, e nao a `62s`.**
    // *Uma volta em `62s` num anel de `227px` de raio sao `23 px/s`. *Uma volta
    // em `12s` sao `119 px/s` — *o que da' `2 px` por quadro, que ja' se le'.*
    //
    // ***E e' a mesma linguagem do `SquiggleRing.qml` deles:*** *`speed: 0.35`
    // *sobre uma onda de `16px` de lambda — *e nao «uma volta por minuto»,
    // que e' a velocidade do **disco**, nao do **anel**.*
    // =====================================================================
    // =====================================================================
    // 2026-10-27 - ***NO ANEL, A BORDA SAO AS BARRAS - o halo sai***
    // =====================================================================
    // *MEDIDO (`sondas/quem-desenha-o-contorno-da-capa.mjs`), numa faixa de
    // `8 px` em volta do `r0`:*
    //
    //     so' as barras ....... `   151 px`
    //     barras + halo ....... ` 8.901 px`   ** `59x` mais **
    //
    // ***E' o halo que desenha a linha continua a' volta da capa.***
    //
    // -----------------------------------------------------------------
    // PORQUE
    // -----------------------------------------------------------------
    // *O `desenharOHalo` desenha `5` aneis gaussianos que **seguem as pontas
    // das barras** — *o `appendRingHalo` do swiftify.*
    //
    //     num PAINEL HORIZONTAL .. as pontas formam uma silhueta -> *luz difusa*
    //     num ANEL ............... as pontas formam um CIRCULO    -> *a borda*
    //
    // > ### ***"O `desenharOHalo` foi portado para o modo de barras
    // > ### horizontais. *Num anel, ele desenha a borda que o anel JA'
    // > ### desenha."***
    //
    // *E a referencia do operador nao tem borda dupla: **o anel E' a borda.***
    //
    // *O `circular|onda` fica como estava: ali nao ha' barras a formar borda,
    // e o halo e' luz legitima.*
    // =====================================================================
    const querOHalo = pref.estilo !== 'curva'
      && !(pref.estilo === 'circular' && pref.forma === 'barras');
    if (querOHalo) {
      desenharOHalo(alvo.ctx, {
        largura: alvo.largura, altura: alvo.altura,
        fase: faseDoHalo,
        // **O numero de bandas** — *e' ele que da' a largura da barra, e e' a
        // largura da barra que decide quanto o anel tem de recuar para a ponta
        // redonda caber. Sem isto, o `meioEfetivoDoAnel` usava o default de 48.*
        n: alturas.length,
        // **A cor sai da CAPA agora** — *era branco fixo, e o comentario ao lado
        // dizia que acompanhava as barras. Nao acompanhava.*
        cor: corDoDesenho,
        // **`haloOpacity = 1`** — *o `asWave()` deles.*
        opacidade: 1,
        // **E ele so INCHA quando a musica toca** - *parado, fica na espessura base.*
        bater: tocando * graves,
        // ***A CAPA E A FORMA*** — *sem elas este halo desenha um SEGUNDO anel
        // na borda do canvas. MEDIDO (`o-raio-do-anel-da-onda.mjs`): a tinta
        // mais longe ficava em `234..237` quando o `desenhar` ja punha o seu
        // anel a `139..145`.*
        ladoDoAro: alvo.ladoDoAro ?? null,
        forma: pref.forma,
        choque,
        agudos,
      });
    }

    desenhar(alvo.ctx, {
      alturas, largura: alvo.largura, altura: alvo.altura,
      // ***O LADO DO ARO*** — *o buraco do `clip` e' a CAPA, e nao o canvas.*
      // *O `app.js` mede o `.vitrine-capa-aro` e o `tela()` entrega-o aqui.*
      // *Sem ele o `desenhar` cai no `Math.min(largura, altura)` = o canvas,*
      // *e o anel desenha-se debaixo da capa.*
      ladoDoAro: alvo.ladoDoAro ?? null,
      // ***O CORTE*** - *`serra` ou `liso`; *muda o `r0` e o `clip`.*
      corte: pref.corte ?? 'serra',
      forma: pref.forma, estilo: pref.estilo, fase,
      // ***E o `#1322`: *a cor sai da CAPA — *e o TEMA e' o recurso.***
      cor: corDoDesenho,
      // O laco JA limpou (antes do halo). Limpar outra vez apagaria o halo.
      limpar: false,
      // =====================================================================
      // O `#1190` — *e o MODO viaja ao lado do estilo, *porque nao e um estilo*
      // =====================================================================
      // ***O `swiftify` tem os dois com NOME proprio*** (`SettingsPages.qml`
      // L112-118): *«Mirrored»* e *«Continuous»* — *e sao **dois modos da
      // mesma barra**, *e nao dois desenhos diferentes.*
      //
      // > ### ***"E o `#1191`: *o botao do `Estilo` cicla `ESTILOS` — *e por
      // > ### isso o modo **nao** entra na lista: *entraria como um **quinto
      // > ### estilo**, *e o `desenhar` teria de o tratar duas vezes."***
      //
      // ***E assim o `pref.modo` e um campo proprio*** *— *e o `desenhar` ja o
      // aceita (`continuo`).*
      // =====================================================================
      continuo: pref.modo === 'continuo',
      tocando,
      // =====================================================================
      // 2026-10-26 — *E O `bater` CHEGA AO DESENHO (o `#1560`, a 2a peca)*
      // =====================================================================
      // ***Era a peca que faltava:*** *o `desenharOHalo` recebia `bater` e o
      // `desenhar` — chamado na linha seguinte — **nao recebia nada.**
      //
      // > ### ***"O `bater` foi escrito para isto e ficou pendurado no halo."***
      //
      // **Sao dois valores e eles nao sao a mesma coisa:**
      //
      //     `bater` .. *os GRAVES — o QUANTO ha' de baixo* (o halo incha com ele)
      //     `batida` . *o FLUXO — o QUANDO ele bate* (a onda salta com ele)
      //
      // ***E os dois vao, porque fazem coisas diferentes:*** *o halo e' uma
      // faixa — ele INCHA; *a onda e' um traco — ela SALTA.*
      // =====================================================================
      batida,
      bater: tocando * graves,
      choque,
      agudos,
      dtMs: passoDt * 1000,
    });
    return alturas;
  }

  const laco = criarOLaco({
    deveRodar,
    medir: (dt) => dt,
    pintar: (dt) => umQuadro(dt),
    // **Repassa o agendador de quem criou** - *e sem ele, o laco pede o quadro
    // pelo `requestAnimationFrame`.* *Se nem isso houver, cai no `setInterval`.*
    ...(agendar ? { agendar } : {}),
    ...(cancelar ? { cancelar } : {}),
  });

  function limparEstilosReativos() {
    if (ultimoDom?.style && typeof ultimoDom.style.setProperty === 'function') {
      ultimoDom.style.setProperty('--pulso', '1');
      ultimoDom.style.setProperty('--brilho-batida', '0');
      ultimoDom.style.setProperty('--agudos', '0');
    }
    if (ultimoDiscoDom?.style && typeof ultimoDiscoDom.style.setProperty === 'function') {
      ultimoDiscoDom.style.setProperty('--brilho-batida', '0');
      ultimoDiscoDom.style.setProperty('--agudos', '0');
    }
    ultimoPulso = -1;
    ultimoBrilhoBatida = -1;
    ultimoAgudos = -1;
  }

  function sincronizar() {
    if (deveRodar()) {
      const pref = p();
      if (analise && analise.bandas !== nBanda) analise = null;
      garantirAnalise();
      laco.comecar();
    } else {
      laco.parar();
      // **Ao parar, ele ZERA** — *para nao voltar com as barras do quadro antigo.*
      analise?.zerar();
      detetor?.zerar();
      resetarPicosDoVisualizador();
      limparEstilosReativos();
    }
  }

  function definirOculta(oculta) {
    const proximo = Boolean(oculta);
    if (proximo === paginaOculta) return;
    paginaOculta = proximo;
    sincronizar();
  }

  const aoVisibilidadeNativa = (ev) => {
    definirOculta(Boolean(ev?.detail?.oculta));
  };
  const aoVisibilidadeDocumento = () => {
    definirOculta(Boolean(globalThis.document?.hidden));
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("roquetify:visibilidade", aoVisibilidadeNativa);
  }
  if (typeof globalThis.document?.addEventListener === "function") {
    globalThis.document.addEventListener("visibilitychange", aoVisibilidadeDocumento);
  }

  function destruir() {
    laco.parar();
    analise?.zerar();
    detetor?.zerar();
    resetarPicosDoVisualizador();
    limparEstilosReativos();
    ultimoDom = null;
    ultimoDiscoDom = null;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("roquetify:visibilidade", aoVisibilidadeNativa);
    }
    if (typeof globalThis.document?.removeEventListener === "function") {
      globalThis.document.removeEventListener("visibilitychange", aoVisibilidadeDocumento);
    }
  }

  return {
    /** **Chame quando a preferencia, a visibilidade ou a reproducao mudarem.** */
    sincronizar,
    umQuadro,
    parar: () => laco.parar(),
    destruir,
    estaRodando: () => laco.estaRodando(),
    /** *Para o teste: troca o numero de bandas.* */
    comBandas(n) { nBanda = n; analise = null; return nBanda; },
  };
}
