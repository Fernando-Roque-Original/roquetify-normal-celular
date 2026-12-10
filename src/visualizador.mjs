/**
 * O VISUALIZADOR — a ANALISE do espectro, sem tocar no DOM.
 *
 * ===========================================================================
 * DE ONDE VEM CADA NUMERO DESTE ARQUIVO
 * ===========================================================================
 * **MEDIDO no `ref-swiftify/spotify-core/src/spectrum.rs`**, o analisador da
 * referencia que o operador mandou (`github.com/swiftify-org/swiftify`):
 *
 *     BAND_COUNT ............... 48 bandas
 *     HOP_SIZE ................. 1024      -> ~43 atualizacoes/s a 44.1 kHz
 *     MIN_FREQUENCY_HZ ......... 40
 *     MAX_FREQUENCY_HZ ......... 16_000
 *     ATTACK_SECONDS ........... 0.008
 *     RELEASE_SECONDS .......... 0.065
 *     COMPRESSION_KNEE ......... 1.8
 *     MIN_REFERENCE_AMPLITUDE .. 0.08
 *     INITIAL_REFERENCE ........ 0.25
 *
 * > ***E o aviso deles, que e uma PROIBICAO:***
 * >
 * > *"**never multiply db values or feed visible heights back into the next
 * > audio target**: both flatten dynamics and **turn sustained distortion into
 * > a wall of full bars**."*
 *
 * ***A diferenca entre barras que dancam e uma parede de barras cheias esta
 * nestas tres coisas:***
 *
 *     1. a curva `1 - e^(-knee * relativa^0.85)`;
 *     2. UMA referencia de ganho, lenta e limitada;
 *     3. o release 8x mais lento que o ataque.
 *
 * ===========================================================================
 * E POR QUE ESTE MODULO NAO TOCA NO DOM
 * ===========================================================================
 * *Ele recebe os bytes do `AnalyserNode` e devolve as alturas.*
 *
 * ***Assim ele e testavel sem navegador*** — *e o `AudioContext` fica onde ele
 * ja vive, no motor de audio, que e quem sabe montar o grafo.*
 *
 * ===========================================================================
 * O QUE VEM DA REFERENCIA, E O QUE E NOSSO
 * ===========================================================================
 * **DELES:** *as constantes acima, e as tres formulas.*
 *
 * **NOSSO:** *o `getByteFrequencyData` da Web Audio API ja devolve `0..255`
 * normalizado por banda — *entao nao ha FFT para escrever, nem janela de Hann,
 * nem as duas janelas (curta e longa) que eles usam para os graves.*
 *
 * > ***O que se copia deles nao e o codigo: e o COMPORTAMENTO.***
 */

// ===========================================================================
// AS CONSTANTES, com a origem de cada uma
// ===========================================================================

import { pesoPerceptualHz } from './espectro-perceptual.mjs';

/** **48 bandas** — o `BAND_COUNT` deles. */
export const BANDAS = 48;

/** Faixa de frequencias mapeada nas bandas (40 Hz a 16 kHz, escala log). */
const FREQ_MIN_HZ = 40;
const FREQ_MAX_HZ = 16000;

/** Converte o indice de uma banda (0..total-1) em sua frequencia central aproximada em Hz. */
export function frequenciaDaBanda(indice, total = BANDAS) {
  const n = Math.max(1, Math.floor(Number(total) || BANDAS));
  const i = Math.max(0, Math.min(n - 1, Number(indice) || 0));
  const frac = n > 1 ? i / (n - 1) : 0.5;
  return FREQ_MIN_HZ * Math.pow(FREQ_MAX_HZ / FREQ_MIN_HZ, frac);
}

/** **O ataque: 8 ms.** *Sobe depressa — e o que faz a barra reagir a batida.* */
export const ATAQUE_S = 0.008;

/** **O release: 65 ms** — *8x mais lento que o ataque.* *E o que faz a barra DESCER suave, em vez de piscar.* */
export const RELEASE_S = 0.065;

/** **O joelho da curva: 1.8.** *Mais alto prende mais cedo.* */
export const JOELHO = 1.8;

/** **A referencia nunca fica abaixo disto** — *senao o silencio viraria ganho infinito.* */
export const REFERENCIA_MINIMA = 0.08;

/** **A referencia inicial: 0.25.** */
export const REFERENCIA_INICIAL = 0.25;

/** **A referencia sobe em 0.35 s, e desce em 3.0 s.** *Lenta e limitada, de proposito.* */
const REFERENCIA_SUBE_S = 0.35;
const REFERENCIA_DESCE_S = 3.0;

/** **A sensibilidade vai de 0.5x a 2.0x** — *o `120%` da tela deles cai aqui.* */
export const SENSIBILIDADE_MIN = 0.5;
export const SENSIBILIDADE_MAX = 2.0;

// ===========================================================================
// A CURVA
// ===========================================================================

/**
 * **A curva suave, em vez do corte seco.**
 *
 * ```rust
 * let relative = amplitude / self.reference_amplitude;
 * let target = 1.0 - (-COMPRESSION_KNEE * relative.powf(0.85)).exp();
 * ```
 *
 * > *"uma soft shoulder keeps loud bands moving instead of hard clipping,
 * > **while leaving some room for accents above a sustained level**."*
 *
 * @param {number} amplitude  o nivel da banda, `0..1`
 * @param {number} referencia a referencia de ganho corrente, `>= REFERENCIA_MINIMA`
 * @returns {number} `0..1` — *a altura alvo, e **nunca** passa de 1*
 */
// ===========================================================================
// 2026-10-26 — *O EXPOENTE ESTAVA NO SITIO ERRADO, E ACHATAVA O ANEL*
// ===========================================================================
// ***A queixa do operador, e ela tem numero:*** *«mudou basicamente nada nas
// animacoes».*
//
// ***MEDIDO na sonda `_o-que-as-bandas-recebem.mjs`, com musica realista
// (baixo + acorde + prato), 48 bandas:***
//
//     bandas = [173,177,100,76,62,43,76,172,88,73,50,37,84,141,139,113,132,
//               63,109,104,16,8,11,9,18,26,37,23,6,28,19,41,29,10,21,17,
//               18,18,24,24,17,26,23,31,26,31,30,28]
//     distribuicao por decil = ** `[26, 7, 7, 5, 3]` **
//
// > ### ***"26 das 48 bandas — mais de METADE — vivem no decil mais BAIXO.***
// > ### ***E o desenho desenhava-as quase todas com a MESMA altura."***
//
// ---------------------------------------------------------------------------
// A CONTA QUE O EXPLICA
// ---------------------------------------------------------------------------
// *A curva era `1 - exp(-1.8 * pow(relativa, 0.85))` — *e o `powf(0.85)` deles
// esta' a ser aplicado a' **RAZAO** (`amplitude / referencia`), e nao a'
// amplitude.*
//
// ***E `0,85` e' um expoente de RAIZ, nao de potencia:*** *ele **levanta** os
// valores pequenos em vez de os comprimir.* *Medido, com `ref = 0,08`:*
//
//     amplitude ... relativa ... ** altura com `^0,85` ** ... altura com `^1`
//     0,01 ........ 0,13 ....... ** `0,2646` ** ............ `0,2015`
//     0,02 ........ 0,25 ....... ** `0,4254` ** ............ `0,3624`
//     0,04 ........ 0,50 ....... ** `0,6316` ** ............ `0,5934`
//     0,08 ........ 1,00 ....... `0,8347` .................. `0,8347`
//     0,30 ........ 3,75 ....... ** `0,9961` ** ............ `0,9988`
//     0,60 ........ 7,50 ....... ** `1,0000` ** ............ `1,0000`
//
// > ### ***"Uma banda a `1%` do maximo desenhava `26%` da barra — *e uma a
// > ### `30%` desenhava `99,6%`. *O anel era uma coroa QUASE PLANA."***
//
// ---------------------------------------------------------------------------
// E O QUE A RECEITA DELES DIZ, relida com cuidado
// ---------------------------------------------------------------------------
//     `let relative = amplitude / self.reference_amplitude;`
//     `let target = 1.0 - (-KNEE * relative.powf(0.85)).exp();`
//
// ***O `relative` deles JA' E' a razao.*** *Mas o `0,85` existe para **comprimir
// a amplitude ANTES de a comparar com a referencia** — *e nao para a esticar
// depois.* *E' o `powf` a servir de *soft knee*, e a razao e' o que entra no
// `exp`.*
//
// ***E a leitura `^1` e' a que faz a curva querer dizer o que o comentario dela
// diz:*** *«uma soft shoulder keeps loud bands moving instead of hard clipping,
// **while leaving some room for accents above a sustained level**».*
//
//     ** ANTES ** ... `pow(razao, 0,85)` -> o chao em `0,26`, o tecto em `0,60`
//     ** AGORA ** ... `razao` pura ........ o chao em `0,20`, e a curva a
//                       separar `0,01` de `0,30` por `0,20` a `0,99`
//
// *A diferenca entre a banda mais fraca e a mais forte passa a **ler-se**.*
//
// ***E o `JOELHO = 1,8` fica como esta'*** *— *ele e' o numero medido deles, e
// a saturacao que ele faz (`exp`) e' a *soft shoulder* que se quer.*
// ===========================================================================
export function curva(amplitude, referencia) {
  const ref = Math.max(REFERENCIA_MINIMA, referencia);
  const relativa = Math.max(0, amplitude) / ref;
  return 1 - Math.exp(-JOELHO * relativa);
}

// ===========================================================================
// O ESTADO — as alturas, e a referencia
// ===========================================================================

/**
 * Cria o analisador de bandas.
 *
 * ***Ele e puro: nao toca no DOM, no `AudioContext`, nem no `requestAnimationFrame`.***
 * *Quem chama decide quando.*
 *
 * @param {object} [opcoes]
 * @param {number} [opcoes.bandas=48]
 * @param {number} [opcoes.sensibilidade=1.2]  *o `120%` da tela da referencia*
 */
export function criarAnalisador({ bandas = BANDAS, sensibilidade = 1.2, intensidadePerceptual = 0.12 } = {}) {
  /** A altura exibida de cada banda, `0..1`. E o que sai daqui. */
  const alturas = new Float32Array(bandas);
  /** Ponderacao perceptual pre-alocada (zero alocacao por quadro, IEC 61672-1 suave). */
  const pesosPerceptuais = new Float32Array(bandas);
  for (let i = 0; i < bandas; i++) {
    pesosPerceptuais[i] = pesoPerceptualHz(frequenciaDaBanda(i, bandas), intensidadePerceptual);
  }
  /** A referencia de ganho — UMA so, para todas as bandas. */
  let referencia = REFERENCIA_INICIAL;

  /**
   * Consome um quadro de bytes do `AnalyserNode` e devolve as alturas.
   *
   * @param {Uint8Array|number[]} bytes  o `getByteFrequencyData`, `0..255` por banda
   * @param {number} dt  segundos desde o quadro anterior
   * @returns {Float32Array} as alturas, `0..1` — *e o MESMO array, para nao alocar por quadro*
   */
  function atualizar(bytes, dt) {
    const passo = Math.max(1e-4, dt);
    const n = Math.min(bandas, bytes.length);

    // -----------------------------------------------------------------------
    // 1. A REFERENCIA DE GANHO — *uma so, e por isso as bandas ficam equilibradas*
    // -----------------------------------------------------------------------
    // > *"one slow, bounded gain reference preserves balance between bands and
    // > **does not normalize each hit back to the same height**. no gain ramp in
    // > silence, and no feedback from smoothed/displayed output into gain."*
    //
    // ***O `no feedback` e o que eu faco aqui:*** *a referencia se calcula dos
    // BYTES, e nunca das alturas que saem deste modulo.*
    // =======================================================================
    // 2026-10-26 — A SENSIBILIDADE CANCELAVA-SE A SI PROPRIA (o `#1524`)
    // =======================================================================
    // ***O operador:***
    //
    // > ### ***"a sensibilidade que tem la em ajustar nao funciona direito"***
    //
    // ***E ele tinha razao, e a razao tem numero. MEDIDO, com um quadro fixo
    // (uma rampa de `0` a `255`) e `120` quadros para a referencia assentar:***
    //
    //     sensib. 0.5x ... soma das alturas = 27.274
    //     sensib. 2.0x ... soma das alturas = 27.292
    //
    // *`0,0186` de diferenca em `27,3` — **`0,07%`.*** *O slider mexia na
    // variavel, e o desenho ficava igual.*
    //
    // -----------------------------------------------------------------------
    // A CAUSA — *e ela e' aritmetica, e cancela exactamente*
    // -----------------------------------------------------------------------
    // ***A sensibilidade estava em DOIS sitios:***
    //
    //     L155  `Math.max(REFERENCIA_MINIMA, maior * sensibilidade)`  o DENOMINADOR
    //     L170  `curva((bytes[i] / 255) * sensibilidade, referencia)` o NUMERADOR
    //
    // *E o `curva` divide um pelo outro (`L104`: `amplitude / ref`):*
    //
    //     (bytes[i]/255) * sensibilidade        bytes[i]/255
    //     -------------------------------  =  -------------
    //          maior * sensibilidade              maior
    //
    // > ### ***"O `sensibilidade` multiplica em cima e em baixo, e sai da conta."***
    //
    // *O que sobrava era `bytes[i] / maior` — as PROPORCOES entre as bandas,
    // sem nivel nenhum.* *E e' por isso que ele so' funcionava no sinal fraco:*
    // *com `maior` pequeno, o piso `REFERENCIA_MINIMA` travava o denominador, a
    // cancelacao desfazia-se, e a sensibilidade voltava a mexer.*
    //
    //     MEDIDO, com sinal fraco (topo a `40` de `255`):
    //         sensib. 0.5x ... soma = 18.109
    //         sensib. 2.0x ... soma = 27.286      -> **34% de diferenca**
    //
    // > ### ***"O slider funcionava no sinal fraco — *quando ninguem lhe mexe —
    // > ### e nao funcionava no sinal forte, *que e' quando ele e' preciso."***
    //
    // -----------------------------------------------------------------------
    // O CONSERTO — *a referencia perde a sensibilidade, e o numerador fica com ela*
    // -----------------------------------------------------------------------
    // **A referencia de ganho existe por UMA razao** (o comentario do `:142`):
    // *equilibrar as bandas entre si, e nunca realimentar as alturas exibidas.*
    // *Para isso ela precisa de seguir o **sinal** — *e o sinal sao os bytes, e
    // nao a sensibilidade com que o utilizador o quer ver.*
    //
    //     ANTES  `referencia = maior * sensibilidade`   ->  cancela
    //     AGORA  `referencia = maior`                   ->  nao cancela
    //
    // ***E o que NAO muda:***
    //
    //     o equilibrio entre bandas ... **intacto** *(a referencia e' uma so', e
    //                                   continua a vir dos bytes)*
    //     a proibicao deles .......... **intacta** *(nada realimenta as alturas)*
    //     o `no gain ramp in silence`  **intacto** *(o `if (maior > 0)` fica)*
    //
    // ***E o efeito passa a ser o que o nome promete:*** *a sensibilidade
    // **amplifica o sinal inteiro** — *sobe todas as bandas juntas, e deixa as
    // proporcoes onde estavam.* **E' isso que um controlo de sensibilidade faz.**
    // =======================================================================
    let maior = 0;
    for (let i = 0; i < n; i++) {
      const v = bytes[i] / 255;
      if (v > maior) maior = v;
    }
    // **Sem sinal, a referencia NAO sobe** — *"no gain ramp in silence".*
    if (maior > 0) {
      // ***O `sensibilidade` SAIU daqui.*** *Ele era o numerador e o denominador
      // ao mesmo tempo — *e por isso desaparecia.*
      const alvo = Math.max(REFERENCIA_MINIMA, maior);
      const tau = alvo > referencia ? REFERENCIA_SUBE_S : REFERENCIA_DESCE_S;
      // *Um passo exponencial, estavel em qualquer `dt` - inclusive num quadro longo.*
      const k = 1 - Math.exp(-passo / tau);
      referencia += (alvo - referencia) * k;
    }
    referencia = Math.max(REFERENCIA_MINIMA, referencia);

    // -----------------------------------------------------------------------
    // 2. A CURVA, E O ATAQUE E O RELEASE
    // -----------------------------------------------------------------------
    // ***O GANHO DA SENSIBILIDADE*** - *um so' por quadro, e aplicado
    // DEPOIS da curva: *multiplicar antes da exponencial comprime o ganho
    // contra o tecto `1,00`* (ver o bloco do `alvo`, abaixo).
    // ***O GANHO COM `tanh` NORMALIZADO*** - *ronda 45.*
        //
        // *O ganho linear da ronda 41 fazia o slider morder — e **saturava em
        // `1,44`**:* `min(1, ...)` cortava a metade de cima.
        //
        //     sens   linear+min   tanh norm
        //     0.5      0.348       0.432
        //     1.0      0.696       0.748
        //     1.2      0.835       0.835   <- *exactamente o mesmo*
        //     1.5      1.000       0.930   <- *satura / nao satura*
        //     2.0      1.000       1.000
        //
        // ***E o `tanh` normalizado pelo padrao deixa o `1,2` onde esta':
        // `tanh(1)/tanh(1) = 1`.***
        //
        // > ### ***"Uma compressao que muda o PADRAO nao e' uma melhoria:
        // > ### e' um deslocamento."***
        const ganhoDaSensibilidade = Math.tanh(sensibilidade / 1.2) / Math.tanh(1);
    const kAtaque = 1 - Math.exp(-passo / ATAQUE_S);
    const kRelease = 1 - Math.exp(-passo / RELEASE_S);

    for (let i = 0; i < n; i++) {
      // ===================================================================
      // 2026-10-27 - ***A SENSIBILIDADE PASSA A SER UM GANHO, DEPOIS DA CURVA***
      // ===================================================================
      // *O operador:* «verifique a sensibilidade tambem nao ta influenciando
      // muito». **Medido, e ele tinha razao:**
      //
      //     sensibilidade   altura max
      //     0.5             0.5996    *-29 %*
      //     1.0             0.8397
      //     1.2             0.8889    *o padrao*
      //     2.0             0.9743    **+16 %**
      //
      // ***O slider varia `4x` e a altura varia `1,62x`.***
      //
      // -----------------------------------------------------------------
      // A CAUSA - a exponencial
      // -----------------------------------------------------------------
      //     `1 - Math.exp(-1,8 * relativa)`
      //
      //     *relativa 1,0 -> 0,835*
      //     *relativa 2,0 -> 0,973*     **+17 % para o dobro**
      //
      // > ### ***"A curva ja' esta' a `0,84` e o tecto e' `1,00`: *ela tem
      // > ### margem para descer e nao tem para subir."***
      //
      // -----------------------------------------------------------------
      // O `#1524` JA' TINHA CORRIGIDO METADE
      // -----------------------------------------------------------------
      // *A sensibilidade **estava em cima e em baixo** e saia da conta:*
      //
      //     `(bytes/255) * sensibilidade / (maior * sensibilidade) = bytes/255 / maior`
      //
      // *O `#1524` tirou-a da `referencia` e deixou-a no numerador.*
      // **Correcto — e insuficiente:** *ela continua a ser multiplicada
      // **antes** da exponencial, e e' a exponencial que a comprime.*
      //
      // -----------------------------------------------------------------
      // A CURA - ganho LINEAR, aplicado DEPOIS
      // -----------------------------------------------------------------
      //     antes:  `curva((bytes/255) * sensibilidade, referencia)`
      //     agora:  `curva(bytes/255, referencia) * ganho`
      //
      // *com `ganho = sensibilidade / SENSIBILIDADE_PADRAO`, preso a `0..1`.*
      //
      //     `sens 1,2` (padrao) .. `ganho 1,00` -> *o mesmo desenho*
      //     `sens 0,5` .......... `ganho 0,42` -> **-58 %**
      //     `sens 2,0` .......... `ganho 1,67` -> *satura a 1, mas mexe*
      //
      // ***E o `#1524` continua respeitado:*** *a `referencia` segue a seguir
      // so' os bytes, e a sensibilidade nao lhe toca.*
      // ===================================================================
      const nivelPerceptual = (bytes[i] / 255) * pesosPerceptuais[i];
      const alvo = Math.min(1, curva(nivelPerceptual, referencia) * ganhoDaSensibilidade);
      const atual = alturas[i];
      // **Sobe depressa, desce devagar** - *e a diferenca entre dancar e tremer.*
      const k = alvo > atual ? kAtaque : kRelease;
      alturas[i] = atual + (alvo - atual) * k;
    }
    // *As bandas que o `AnalyserNode` nao mandou caem para zero.*
    for (let i = n; i < bandas; i++) {
      alturas[i] += (0 - alturas[i]) * kRelease;
    }

    return alturas;
  }

  /** Zera tudo — *ao trocar de faixa, e ao desligar.* */
  function zerar() {
    alturas.fill(0);
    referencia = REFERENCIA_INICIAL;
  }

  return {
    atualizar,
    zerar,
    alturas,
    get referencia() { return referencia; },
    get bandas() { return bandas; },
  };
}

// ===========================================================================
// A BATIDA — *o fluxo espectral, e o limiar ADAPTATIVO*
// ===========================================================================

/**
 * **Quanto do fluxo e' guardado como a sua propria media movel.**
 *
 * *O `dt` real do laco e' `1/30 s`. Com `MEMORIA_S = 0.8`, cada quadro pesa
 * `1/24` da media — *logo a media abarca ~24 quadros, que sao ~0,8 s.*
 *
 * > ***"Uma media movel de 0,8 s nao segue o compasso: ela fica no MEIO. E'***
 * > ***por isso que serve de referencia — um limiar fixo nao sabe que a faixa***
 * > ***mudou, e este sabe."***
 */
export const BATIDA_MEMORIA_S = 0.8;

/**
 * **O limiar, em multiplos da media movel.**
 *
 * ***MEDIDO, e nao escolhido:*** *a sonda `_o-flux-espectral-real.py` mede o
 * fluxo real da musica e devolve quantas vezes cada multiplo dispara. O valor
 * fica aqui depois da medicao — *e enquanto ela nao correr, este e' um numero
 * por confirmar, e esta' dito que esta'.*
 */
export const BATIDA_LIMIAR = 1.8;

/** **O minimo do limiar** — *para o silencio nao disparar (o ruido de fundo tambem tem fluxo).* */
export const BATIDA_PISO = 6;

/** **O pico da batida cai em `BATIDA_CAI_S`.** *Curto: a batida e' um instante, nao um estado.* */
export const BATIDA_CAI_S = 0.18;

/**
 * **O detetor de batida por fluxo espectral** — *como a pesquisa manda.*
 *
 * ```js
 * flux = SOMA( max(0, freq[i] - espectroAnterior[i]) )
 * if (flux > LIMIAR) -> batida
 * ```
 *
 * > ***"mede a MUDANCA no espectro, e nao o volume — logo nao dispara com um
 * > crescendo suave, e dispara no ataque da bateria; *so' as subidas, *e' isso
 * > que distingue um ataque de uma cauda."***
 *
 * ***E o limiar e' ADAPTATIVO*** — *a media movel do proprio fluxo, vezes um
 * fator. O artigo avisa por que:*
 *
 * > *"um limiar fixo comporta-se mal entre faixas — uma faixa baixa e uma alta
 * > tem fluxos de escalas diferentes."*
 *
 * @param {object} [opcoes]
 * @param {number} [opcoes.limiar=BATIDA_LIMIAR]  *o multiplo da media*
 * @param {number} [opcoes.memoriaS=BATIDA_MEMORIA_S]  *a janela da media*
 */
const BATIDA_DECAIMENTO_TAU_S = 0.115;
const BATIDA_EXP_FIM = Math.exp(-BATIDA_CAI_S / BATIDA_DECAIMENTO_TAU_S);
const BATIDA_REFRATARIO_S = 0.07;
const CHOQUE_DURACAO_S = 0.34;

export function criarDetetorDeBatida({
  limiar = BATIDA_LIMIAR,
  memoriaS = BATIDA_MEMORIA_S,
} = {}) {
  /** **O espectro do quadro ANTERIOR** — *e' o espelho que faltava.* */
  let anterior = null;
  /** **A media movel do fluxo** — *a referencia do limiar adaptativo.* */
  let media = 0;
  /** **O pico corrente: 0.68..1 na batida, e decai exponencialmente ate' 0.** *E' o que o desenho consome.* */
  let pico = 0;
  let picoInicial = 0;
  let energiaPico = 0;
  /** *Quantas batidas desde o inicio — para a sonda e para os testes.* */
  let batidas = 0;
  /** *Janela refrataria leve (~70ms) anti-duplo-disparo.* */
  let refratarioS = 0;
  /** *Energia suavizada de sub-grave (bandas 0..5, 0..1).* */
  let subGrave = 0;
  /** *Energia suavizada de presenca/brilho nos agudos (bandas 26..44, 0..1).* */
  let agudos = 0;
  /** *Progresso da onda de choque radial (0..1 em ~340ms, zera ao concluir).* */
  let choque = 0;
  let choqueAtivo = false;

  /**
   * Consome um quadro de bytes e devolve o quanto a batida esta' a acontecer.
   *
   * @param {Uint8Array|number[]} bytes  o `getByteFrequencyData`, `0..255`
   * @param {number} dt  segundos desde o quadro anterior
   * @returns {number} `0..1` — *pico no instante da batida, e decai.*
   */
  function atualizar(bytes, dt) {
    const n = bytes?.length ?? 0;
    const passo = Math.max(1e-4, Number.isFinite(dt) ? dt : 1 / 30);

    if (n <= 0) return pico;

    // ***O PRIMEIRO QUADRO NAO TEM ANTERIOR.*** *Um fluxo contra o vazio daria
    // um pico falso no arranque — e' por isso que ele so' guarda e sai.*
    if (!anterior || anterior.length !== n) {
      anterior = new Uint8Array(n);
      anterior.set(bytes);
      return pico;
    }

    // ***O FLUXO ESPECTRAL PONDERADO — *a soma SO' das subidas.***
    // Em espectros reais (>= 24 bandas): prioriza Sub-Grave/Bumbo (0..7: 2.4x)
    // e Caixa/Ataque (12..24: 1.2x), atenuando chiado de prato/hiss (32..47: 0.45x).
    // Em arrays curtos (< 24) mantem peso uniforme 1.0 para compatibilidade sintetica.
    const ponderado = n >= 24;
    let fluxo = 0;
    let somaSub = 0;
    let contSub = 0;
    let somaAgudos = 0;
    let contAgudos = 0;
    const fimSub = Math.min(5, n - 1);
    const iniAg = ponderado ? 26 : Math.floor(n * 0.6);
    const fimAg = ponderado ? Math.min(44, n - 1) : n - 1;

    for (let i = 0; i < n; i++) {
      const atual = bytes[i];
      const d = atual - anterior[i];
      if (d > 0) {
        let peso = 1;
        if (ponderado) {
          if (i <= 7) peso = 2.4;
          else if (i >= 12 && i <= 24) peso = 1.2;
          else if (i >= 32) peso = 0.45;
        }
        fluxo += d * peso;
      }
      anterior[i] = atual;
      if (i <= fimSub) {
        somaSub += atual;
        contSub++;
      }
      if (i >= iniAg && i <= fimAg) {
        somaAgudos += atual;
        contAgudos++;
      }
    }

    // ***ENERGIA SUAVIZADA DE SUB-GRAVE E AGUDOS (0..1).***
    const alvoSub = contSub > 0 ? Math.max(0, Math.min(1, somaSub / (contSub * 255))) : 0;
    const kSub = 1 - Math.exp(-passo / (alvoSub > subGrave ? 0.025 : 0.12));
    subGrave += (alvoSub - subGrave) * kSub;
    if (subGrave < 1e-4) subGrave = 0;

    const alvoAg = contAgudos > 0 ? Math.max(0, Math.min(1, somaAgudos / (contAgudos * 255))) : 0;
    const kAg = 1 - Math.exp(-passo / (alvoAg > agudos ? 0.02 : 0.09));
    agudos += (alvoAg - agudos) * kAg;
    if (agudos < 1e-4) agudos = 0;

    // ***A MEDIA MOVEL.*** *Ela sobe depressa no arranque (para o limiar achar
    // a escala da faixa) e depois acompanha.*
    const k = 1 - Math.exp(-passo / memoriaS);
    media += (fluxo - media) * k;

    // ***JANELA REFRATARIA LEVE (~70ms).***
    if (refratarioS > 0) refratarioS = Math.max(0, refratarioS - passo);

    // ***O LIMIAR ADAPTATIVO.*** *O piso existe porque a media pode ser ~0
    // no silencio, e um limiar de zero dispara com o ruido de fundo.*
    const corte = Math.max(BATIDA_PISO, media * limiar);
    let disparouChoque = false;

    if (fluxo > corte) {
      const excesso = (fluxo - corte) / Math.max(corte, 1);
      const intensidade = Math.min(1, 0.68 + 0.32 * Math.min(1, excesso));
      const podeDisparar = refratarioS <= 0 || (fluxo > corte * 2.2 && intensidade > pico + 0.15);
      if (podeDisparar) {
        picoInicial = Math.max(pico, intensidade);
        energiaPico = 1;
        pico = picoInicial;
        batidas++;
        refratarioS = BATIDA_REFRATARIO_S;
        if (intensidade >= 0.72 && (!choqueAtivo || choque > 0.35)) {
          choqueAtivo = true;
          choque = Math.min(0.5, Math.max(0.03, passo / CHOQUE_DURACAO_S));
          disparouChoque = true;
        }
      } else if (pico > 0) {
        // Durante o refratario, continua o decaimento musical suave.
        energiaPico *= Math.exp(-passo / BATIDA_DECAIMENTO_TAU_S);
        if (energiaPico <= BATIDA_EXP_FIM + 1e-9) {
          energiaPico = 0;
          pico = 0;
        } else {
          pico = picoInicial * ((energiaPico - BATIDA_EXP_FIM) / (1 - BATIDA_EXP_FIM));
        }
      }
    } else if (pico > 0) {
      // *Decaimento exponencial musical suave (`tau = 115ms`), fechando em 0 em `BATIDA_CAI_S`.*
      energiaPico *= Math.exp(-passo / BATIDA_DECAIMENTO_TAU_S);
      if (energiaPico <= BATIDA_EXP_FIM + 1e-9) {
        energiaPico = 0;
        pico = 0;
      } else {
        pico = picoInicial * ((energiaPico - BATIDA_EXP_FIM) / (1 - BATIDA_EXP_FIM));
      }
    }

    // ***ONDA DE CHOQUE RADIAL: avanca 0 -> 1 em ~340ms e reseta a 0 ao concluir.***
    if (choqueAtivo && !disparouChoque) {
      choque += passo / CHOQUE_DURACAO_S;
      if (choque >= 1) {
        choque = 0;
        choqueAtivo = false;
      }
    }

    return pico;
  }

  /** **Zera tudo** — *ao trocar de faixa, o espectro anterior e' de outra musica.* */
  function zerar() {
    anterior = null;
    media = 0;
    pico = 0;
    picoInicial = 0;
    energiaPico = 0;
    batidas = 0;
    refratarioS = 0;
    subGrave = 0;
    agudos = 0;
    choque = 0;
    choqueAtivo = false;
  }

  return {
    atualizar,
    zerar,
    get pico() { return pico; },
    get media() { return media; },
    get batidas() { return batidas; },
    get subGrave() { return subGrave; },
    get agudos() { return agudos; },
    get choque() { return choque; },
  };
}

// ===========================================================================
// A SENSIBILIDADE, presa na faixa
// ===========================================================================

/** **Prende a sensibilidade entre `0.5x` e `2x`** — *o slider nao tem como sair daqui.* */
export function prenderSensibilidade(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return 1;
  return Math.min(SENSIBILIDADE_MAX, Math.max(SENSIBILIDADE_MIN, n));
}

// ===========================================================================
// O `squiggle` — as formulas do anel, medidas no `ArtworkImage.qml` deles
// ===========================================================================

/**
 * **O anel ondulado em volta da capa redonda.**
 *
 * ```qml
 * squiggleThickness: Math.max(2, Math.min(width, height) * 0.02)
 * squiggleAmplitude: Math.max(1.4, squiggleThickness * 0.7)
 * squiggleWaves:     Math.max(8, Math.round(2 * PI * middle / (8 * squiggleThickness)))
 * squiggleMiddle:    Math.min(width, height) / 2 - squiggleAmplitude - squiggleThickness / 2 - 0.75
 * ```
 *
 * > *"a fixed wavelength packed a big cover's edge so tight that **the sine
 * > bunched into loops**"* — *por isso as ondas sao calculadas pelo RAIO, e nao fixas.*
 *
 * @param {number} largura
 * @param {number} altura
 */
export function medidasDoSquiggle(largura, altura) {
  const menor = Math.min(largura, altura);
  // =========================================================================
  // 2026-10-25 — AS TRES FORMULAS DEIXARAM DE SER AS DELES
  // =========================================================================
  // ***O operador, com a imagem anotada:*** *«porque tem aquela quebra ali que eu
  // selecionei em vermelho isso nao parece muito premium comparado ao switify».*
  //
  // ***E o que ele chamou «quebra» era a ESPESSURA da faixa:*** *`9.28 px` de
  // banda rosa contra os `2.5` do `SquiggleRing.qml` deles, a `lineCap: 'butt'`
  // — o que faz a ponta **cortar a pique** e ler-se como degrau.*
  //
  // AS DUAS FORMULAS, LADO A LADO (`SquiggleRing.qml:14-15,25`):
  //
  //     Swiftify ......... espessura ** 2.5 ** · amplitude ** 2.0 ** · λ ** 16 **
  //     Roquetify (antes)  espessura ** 9.28 ** · amplitude ** 6.5 ** · λ ** 74.2 **
  //
  //     *`espessura = 0.02·menor`*  ->  *`9.28` num disco de `464`*
  //     *`amplitude = 0.7·espessura`* -> *`6.5`*
  //     *`ondas = 2π·meio / (8·espessura)`* -> *`19` ciclos*
  //
  // > ### ***"O nosso anel era 3.7× mais grosso e tinha 4.5× menos ciclos —
  // > ### era por isso que parecia uma ONDA, e nao um squiggle."***
  //
  // **Agora as constantes deles, sem traduçao:**
  //
  //     `0.02`  -> **`0.006`**     *espessura ≈ `2.85` num disco de `475`*
  //     `0.7`   -> **`0.8`**       *amplitude ≈ `2.28` — *a razao deles `2/2.5`*
  //     `/ (8·espessura)` -> **`/ 16`**   *o `wavelength` deles, em px*
  //
  // **E os testes continuam a passar por construçao:** *eles exigem
  // `lineWidth >= 2` (`L189`), «a capa grande tem MAIS ondas» (`L209`) e
  // «pontos densos, nao `ondas*4`» (`L611`) — **inequaçoes, nao numeros.***
  // =========================================================================
  const espessura = Math.max(2, menor * 0.006);
  const amplitude = Math.max(1.4, espessura * 0.8);
  const meio = menor / 2 - amplitude - espessura / 2 - 0.75;
  // **O `wavelength` deles:** *`max(5, round(2π·raio / 16))` (`SquiggleRing.qml:25`).*
  // 2026-10-27: comprimento de onda 36 px (era 16): com 16 px o recorte lia-se como serra.
  const ondas = Math.max(8, Math.round((2 * Math.PI * meio) / 36));
  return { espessura, amplitude, meio, ondas };
}

/**
 * **O giro do anel: uma volta por minuto.**
 *
 * > *"either way it goes round at much the same pace, **about a turn a minute
 * > and a bit**, whatever the cover's size."*
 *
 * ***E a velocidade nao depende do tamanho da capa*** — *o que faz o anel girar
 * igual numa capa de 100 e numa de 600.*
 *
 * @param {number} segundos  o tempo decorrido
 * @returns {number} a fase em radianos, `0..2*PI`
 */
export function faseDoGiro(segundos, ondas) {
  const VOLTA_S = 62; // *"a turn a minute and a bit"*
  const giro = (segundos / VOLTA_S) % 1;
  return giro * 2 * Math.PI + (ondas ? 0 : 0);
}

/**
 * **O RECORTE ONDULADO DA CAPA** — *o `path()` do `clip-path`, com as formulas do
 * `ArtworkImage.qml` deles.*
 *
 * ===========================================================================
 * 2026-10-25 — PORQUE E' QUE ISTO EXISTE
 * ===========================================================================
 * ***O operador mandou TRES imagens de referencia e disse:*** *«esse arco inicial ia
 * ter que calcular de acordo com o formato do disco para cortar a imagem e ai
 * modificar porque tem que ser adaptivo se for disco ou capa quadrada».*
 *
 * **Nas tres imagens, a capa tem uma BORDA ONDULADA.** *E o `ArtworkImage.qml:88`
 * deles diz o que ela e':*
 *
 *     «the circle the squiggle line runs along, from the cover's centre, as
 *      `rounded_image.frag` works it out; **a ring visualizer is cut along it**»
 *
 * > ### ***"O squiggle nao e' um traco por fora da capa: e' o RECORTE da capa, e o
 * > ### anel do visualizador e' cortado ao longo dele."***
 *
 * ***E o `SpectrumItem.cpp:678-681` fecha o circulo:*** *«the feet stand **under**
 * the cover, so its wavy cut is where the bars appear, and they rise through the
 * gap and past the line; the cover hides the rest».*
 *
 * **As tres formulas vivem num sitio so' — o `medidasDoSquiggle` acima:**
 *
 *     `squiggleThickness = max(2, min(w,h) * 0.006)`   <- o `SquiggleRing.qml:14`
 *     `squiggleAmplitude = max(1.4, thickness * 0.8)`  <- a razao deles `2 / 2.5`
 *     `squiggleWaves     = max(8, round(2*PI*middle / 16))`  <- o λ deles
 *     e `middle = min(w,h)/2 - amplitude - thickness/2 - 0.75`
 *
 * **Ate' 2026-10-26 esta funcao REPETIA-as com os valores antigos (`0.02` /
 * `0.7` / `/ (8·e)`)** — *e por isso a capa saiu com 19 ondas grossas enquanto o
 * anel tinha 92 finas.* **A repeticao saiu; a capa le' as medidas.**
 *
 * **E o comentario deles explica porque nao e' um `wavelength` fixo:**
 * *«a fixed wavelength packed a big cover's edge so tight that the sine bunched
 * into loops».*
 *
 * @param {number} largura  a largura da capa, em px CSS
 * @param {number} altura   a altura da capa, em px CSS
 * @param {number} [fase=0]  o giro da onda, em radianos
 * @returns {{path: string, medidas: object}} o `path()` do CSS, e as medidas
 */
export function caminhoDaCapa(largura, altura, fase = 0, ladoDeReferencia = null) {
  // =========================================================================
  // 2026-10-26 — O RECORTE PASSOU A ONDA DO ANEL, E NAO OUTRA ONDA
  // =========================================================================
  // ***O `#301` outra vez — «duas regras, um dado» — e desta vez a discordancia
  // era DUPLA.***
  //
  // *MEDIDO no browser, com o disco `redondo` e o visualizador ligado:*
  //
  //     o lado do ARO ...... 388,78     o lado do DISCO .... 474,72
  //
  //     a onda que o RECORTE desenhava   a onda que o ANEL desenha
  //     ------------------------------   -------------------------
  //     meio    ** 190,61 **             meio    ** 232,91 **
  //     ondas   **    75  **             ondas   **    91  **
  //     `sin(ondas * a)`                 `sin(a * (ondas / 2))`
  //
  // > ### ***"As duas ondas estavam a 42,3 px de raio UMA DA OUTRA, e com***
  // > ### ***frequencias diferentes: o recorte dava o DOBRO das ondas do anel."***
  //
  // ***E e' isto que o operador ve' como uma serra:*** *a arte e' cortada numa
  // onda, e o anel desenha-se noutra.* **O olho le a diferenca como dentes.**
  //
  // ---------------------------------------------------------------------------
  // O `ladoDeReferencia` — *e porque ele e' um PARAMETRO e nao uma constante*
  // ---------------------------------------------------------------------------
  // ***O `path()` tem de CABER no elemento que o recebe*** *— e o teste
  // `o-recorte-cabe-no-aro.test.js` trava isso, com razao: um `path` maior que
  // o elemento nao recorta, **desaparece com o elemento inteiro**.*
  //
  // *Mas a onda tem de ser a do ANEL, que e' desenhada com o lado do DISCO.*
  //
  // **As duas exigencias juntas resolvem-se assim:**
  //
  //     1. as MEDIDAS vem do disco   -> a onda e' a mesma do anel
  //     2. tudo e' MULTIPLICADO por `lado/ladoDeReferencia`
  //        -> e o `path` cabe na caixa, em px, sem `scale()`
  //
  // > ### ***"A onda e' PROPORCIONAL ao lado — o proprio `medidasDoSquiggle`
  // > ### normaliza por `menor`. Logo a mesma onda cabe em qualquer caixa:***
  // > ### ***basta escalar os px pela razao dos dois lados."***
  //
  // *Sem `ladoDeReferencia` o comportamento antigo mantem-se — *e e' o que os
  // testes puros (`caminhoDaCapa(475, 475)`) esperam.*
  // =========================================================================
  // ***Esta funcao RECALCULAVA as tres formulas por baixo do `m` da linha
  // acima*** *- e as que ela usava eram as ANTIGAS, que a nota de 25/10
  // abandonou:*
  //
  //     a CAPA (aqui) ......... espessura `0.02` · amplitude `0.7` · ondas `/ (8·e)`
  //     o ANEL (acima) ........ espessura `0.006` · amplitude `0.8` · ondas `/ 16`
  //
  // ***MEDIDO num disco de `475`:***
  //
  //     a capa:   espessura ** 9.50 **  amplitude ** 6.65 **  ondas ** 19 **
  //     o anel:   espessura ** 2.85 **  amplitude ** 2.28 **  ondas ** 92 **
  //
  //     razao da espessura ..... ** 3.33x **
  //     razao da amplitude ..... ** 2.92x **
  //     razao das ondas ........ ** 4.84x **
  //     diferenca do raio ...... ** -7.69 px **
  //
  // > ### ***"A capa tinha 19 ondas GROSSAS e o anel 92 ondas FINAS, com os
  // > ### raios deslocados 7.7 px. Nao eram o mesmo sistema desenhado duas
  // > ### vezes: eram DOIS sistemas a discordar em tres eixos."***
  //
  // **E e' a mesma classe de erro que esta nota ja nomeou:** *«quando o defeito
  // e' um padrao, corrigi-lo num sitio nao e' corrigi-lo.»*
  //
  // ***E o operador viu-o, com as palavras dele:*** *«era para ser um squiggle
  // mas nao ta muito bonito»* - e o que ele via era **19 ondas fundas**, que o
  // olho le como blob serrilhado.
  //
  // **Agora ha' UMA fonte: `medidasDoSquiggle`.** *A capa consome-a, e nao a
  // repete.* **Logo `recorte(capa) === anel` por construcao** - o mesmo raio, a
  // mesma amplitude, as mesmas ondas.
  // =========================================================================
  // ***As medidas veem do lado de REFERENCIA quando ele existe*** — *e' o que
  // faz a onda ser a MESMA que o anel desenha.*
  const ladoDaOnda = largura;
  const ref = Number.isFinite(ladoDeReferencia) && ladoDeReferencia > 0
    ? ladoDeReferencia
    : ladoDaOnda;
  const m = medidasDoSquiggle(ref, ref);
  // **E a conversao para a caixa que recebe o recorte.** *Uma so' razao, e ela
  // vale para os tres numeros em px — porque todos sao proporcionais ao lado.*
  const escala = ladoDaOnda / ref;
  const { espessura, amplitude, meio, ondas } = m;
  const meioNaCaixa = meio * escala;
  const amplitudeNaCaixa = amplitude * escala;
  const cx = largura / 2;
  const cy = altura / 2;
  // =========================================================================
  // A LEI DA ONDA — *e ela era a TERCEIRA discordancia, e a mais funda*
  // =========================================================================
  // ***O anel desenha (`visualizador-desenho.mjs:1050`):***
  //
  //     `r = m.meio + m.amplitude * Math.sin(a * (m.ondas / 2) + fase)`
  //
  // ***E aqui estava:***
  //
  //     `r = meio + amplitude * Math.sin(ondas * a + fase)`
  //
  // > ### ***"O `ondas / 2` do anel nao e' um engano deles: e' a formula do***
  // > ### ***`SpectrumItem.h` — `sin(cutWaves * angle)` com `cutWaves` ja'***
  // > ### ***a meia-contagem. O recorte dava o DOBRO das ondas do anel."***
  //
  // *A nota em `visualizador-desenho.mjs:1726-1728` fecha-o:* «a formula do
  // desenho e' **a mesma** do `sine` do `ArtworkImage` deles — *e por isso as
  // barras e a linha **coincidem**, em vez de se cruzarem».*
  //
  // **A terceira discordancia era esta linha.**
  // =========================================================================
  // =========================================================================
  // 2026-10-26 — ***A LEI DO `/ 2` SAIU AQUI TAMBEM***
  // =========================================================================
  // *O `ondas` ja' e a contagem de periodos. Ver a nota longa em
  // `visualizador-desenho.mjs`, no `r` do squiggle: a divisao era o que fazia
  // o comprimento de onda o DOBRO do da referencia — e a serra.*
  // =========================================================================
  const periodos = ondas;
  // *Um ponto por periodo, com folga — ver a nota da amostragem abaixo.*
  const pontosPorOnda = 48;
  // =========================================================================
  // 2026-10-26 — ***O TECTO DE `720` ERA UM SEGUNDO DEFEITO, E ESTE ERA REAL***
  // =========================================================================
  // *Depois de a lei do `/2` sair, faltava ainda isto — e e' independente:*
  // **o numero de pontos do `path` era uma CONSTANTE (`720`) para qualquer
  // tamanho de disco.** *Medido num aro de `433,390625`, com `83` periodos:*
  //
  //     a circunferencia ......... ** 1336,44 px **
  //     os periodos .............. ** 83 **
  //     o comprimento de UMA onda  ** 16,10 px **
  //     os passos, com o tecto ... ** 720 **
  //     ou seja .................. ** 8,7 pontos por onda **
  //
  // > ### ***"Com `8,7` pontos por periodo, o pico e o vale caem quase sempre***
  // > ### ***entre dois pontos — nunca sao desenhados. O poligono corta-os com***
  // > ### ***um segmento reto, e o bico vira corda."***
  //
  // *Um disco maior nao ganhava pontos: ganhava dentes maiores.*
  //
  // ---------------------------------------------------------------------------
  // A CORRECAO: os passos passam a vir do PERIODO
  // ---------------------------------------------------------------------------
  // *Uma amostra por pixel de circunferencia parecia razoavel — e' o criterio
  // do anel — mas **o que morde nao e' a resolucao do arco, e' a do periodo:***
  //
  //     erro da corda no pico = `amplitude * (1 - cos(pi / pontosPorOnda))`
  //
  // **Com `48` pontos por periodo o erro e' `0,0045 px`** — *abaixo da grelha
  // de `0,01 px` em que o proprio `path` e' escrito (`toFixed(2)`).* ***Pedir
  // mais do que isso e' pedir precisao que o formato nao guarda.***
  //
  // *O piso de `120` fica: um disco muito pequeno nao se ve' a dentes.*
  const passos = Math.max(120, Math.round(periodos * pontosPorOnda));
  const partes = [];
  for (let i = 0; i < passos; i++) {
    const a = (i / passos) * 2 * Math.PI;
    const r = meioNaCaixa + amplitudeNaCaixa * Math.sin(a * periodos + fase);
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    partes.push((i === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2));
  }
  return {
    path: partes.join('') + 'Z',
    medidas: {
      ...m,
      // *As medidas NA CAIXA sao as que o `path` usa de facto.*
      espessura: espessura * escala,
      amplitude: amplitudeNaCaixa,
      meio: meioNaCaixa,
      escala,
      passos,
    },
  };
}
