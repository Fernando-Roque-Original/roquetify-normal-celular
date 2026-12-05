// Crossfade e gapless — a MATEMATICA, pura, sem DOM e sem audio.
//
// ===========================================================================
// POR QUE ESTE MODULO NAO TOCA EM AUDIO NENHUM
// ===========================================================================
// O defeito que este projeto mais comete e "medir uma coisa e concluir sobre
// outra". Uma funcao que calcula ganho E mexe no grafo ao mesmo tempo nao pode
// ser testada sem um navegador — e o que nao se testa em Node vira defeito
// silencioso (o `offlineStreamUrl` sem import passou por 693 testes).
//
// Entao: **aqui so entra numero.** Quem aplica no grafo e `crossfade-audio.mjs`.
//
// ===========================================================================
// AS DECISOES, e de onde vieram
// ===========================================================================
//
// 1. GANHO EM dB, convertido com `Math.pow(10, dB/20)`.
//    Fonte: Spotify Web Player, `vendor~web-player.4212c269.js` — o
//    `AudioProcessor` deles faz exatamente
//        `setAudioGain(t=0){ this._gainNode.gain.value = Math.pow(10, t/20) }`
//    Trabalhar em dB e o que permite somar ganhos sem multiplicar fatores.
//
// 2. CURVA EQUAL-POWER, nao linear.
//    MEDIDO no Gapless-5 (MIT). **E AQUI EU ERREI NA PRIMEIRA VERSAO**, e o
//    teste pegou antes de o app tocar nada.
//
//    O Gapless-5 tem duas pecas, e eu confundi uma com a outra:
//
//      calcFadeAmount(x)  ->  devolve `1 - Math.sqrt(x)`   // o FATOR DE ATENUACAO
//      getVolume()        ->  faz `volume = 1 - calcFadeAmount(x)`   // a CURVA FINAL
//
//    Eu implementei o `calcFadeAmount` como se fosse a curva final. A curva
//    final e:
//
//      saindo = 1 - (1 - sqrt(x)) = sqrt(x)
//
//    E a prova de que ESTA e a certa esta na energia:
//
//      sqrt(x)^2 + sqrt(1-x)^2 = x + 1 - x = 1        constante
//      (1-sqrt(x))^2 + (1-sqrt(1-x))^2 = 0,17 em x=0,5   afundava
//
//    O teste "equal-power mantem a potencia combinada em 1" reprovou com
//    `0.9292926930933495` — e esse numero e o que provou o erro. Sem ele, o
//    defeito so apareceria como um "buraco" de volume no ouvido do usuario.
//
//    `Linear` e a comparacao: `1 - x` como CURVA FINAL (o Gapless-5 tambem faz
//    `volume - calcFadeAmount` com `calcFadeAmount = 1 - x`, dando `x`).
//    Linear afunda para raiz(0,5) no meio — o defeito que a equal-power corrige.
//
// 3. A RAMPA NAO E AGENDADA INTEIRA.
//    O Gapless-5 comenta, textualmente:
//      "Not ramping for the whole fade because user can pause, set master
//       volume, etc."
//    Se o usuario pausar ou mexer no volume no meio, uma rampa agendada ate o
//    fim vence e sobrescreve a acao dele. **Rampa so ate o proximo tick.**
//
// 4. CLAMP DE SEGURANCA NO CROSSFADE.
//    O Gapless-5 avisa e corrige: se `crossfadeIn + crossfadeOut > duracao`,
//    ele limita a metade da duracao de cada lado. Sem isso, um crossfade de
//    12 s numa faixa de 15 s quebra a reproducao.
//
// 5. CROSSFADE NAO SE APLICA AO INICIAR A REPRODUCAO.
//    O README do Gapless-5: "crossfades happen only when transitioning between
//    tracks, not when you start playback". A primeira faixa entra sem fade in.
//
// ===========================================================================
// GAPLESS — o que este modulo faz e o que NAO faz
// ===========================================================================
// **Medido em 20/10/2026:** o formato que o app recebe e **Opus/WebM**
// (itag 251), e o container DECLARA o pre-skip:
//
//     OpusHead presente   preSkip: 312 amostras
//     CodecDelay: 6500000 ns   (= 6,5 ms; 312/48000 = 6,5 ms — os dois batem)
//
// Ou seja: **NAO ha o problema de padding de encoder do MP3** que a pesquisa
// levantou como possivel bloqueio. O decodificador respeita o pre-skip.
//
// **O que o gapless exige e a EMENDA SEM SILENCIO**, e isso e responsabilidade
// de quem toca (trocar de buffer na amostra exata), nao deste modulo. Aqui
// ficam so os numeros de apoio: quanto falta, e se ja e hora de preparar.
//
// Sonda da medicao: `sondas/medir-padding-de-encoder.mjs`.

/** As formas de curva. Os valores sao estaveis e vao para a preferencia salva. */
export const CURVAS = Object.freeze({
  // Overlap sem atenuacao: os dois tocam a volume cheio. Serve para TESTAR se
  // a emenda funciona, nao como recurso de usuario. (Gapless-5: CrossfadeShape.None)
  NENHUMA: 'nenhuma',
  // `1 - x`. Simples, e a que abre o "buraco" no meio.
  LINEAR: 'linear',
  // `1 - sqrt(x)`. A recomendada para musica. (Gapless-5: CrossfadeShape.EqualPower)
  EQUAL_POWER: 'equal-power',
});

export const CURVA_PADRAO = CURVAS.EQUAL_POWER;

// Limites do que o usuario pode pedir, em segundos.
// O teto de 12 s vem do Gapless-5 (a faixa de crossfade musical que ele expoe
// vai ate 12 s). O piso de 0 e o desligado.
export const SEGUNDOS_MIN = 0;
export const SEGUNDOS_MAX = 12;

// A 0 dB o ganho linear e 1. Este e o valor "sem atenuacao".
const SEM_ATENUACAO = 1;

/**
 * Converte decibeis para fator linear.
 *
 * Fonte da formula: Spotify Web Player, `AudioProcessor.setAudioGain`:
 *     `this._gainNode.gain.value = Math.pow(10, t/20)`
 *
 * POR QUE EM dB E NAO EM FATOR: dois ganhos aplicados em serie se SOMAM em dB
 * e se MULTIPLICAM em fator. Somar e mais estavel e e o que o Spotify usa.
 */
export function deDbParaFator(db) {
  if (!Number.isFinite(db)) return SEM_ATENUACAO;
  return Math.pow(10, db / 20);
}

/** O caminho inverso, para exibir o valor atual ao usuario. */
export function deFatorParaDb(fator) {
  if (!Number.isFinite(fator) || fator <= 0) return -Infinity;
  return 20 * Math.log10(fator);
}

/**
 * A curva de atenuacao: recebe a fracao percorrida (0..1) e devolve o ganho
 * que AINDA resta (1 = cheio, 0 = silencio).
 *
 * ===========================================================================
 * A FORMULA, e por que ela e `sqrt(x)` e nao `1 - sqrt(x)`
 * ===========================================================================
 * O Gapless-5 (MIT) separa duas coisas que eu tinha juntado:
 *
 *     calcFadeAmount(x)  =  1 - Math.sqrt(x)          <- o FATOR DE ATENUACAO
 *     getVolume()        =  volume - calcFadeAmount(x) <- a CURVA FINAL
 *
 *     com `volume` comecando em 1:
 *         1 - (1 - sqrt(x))  =  sqrt(x)
 *
 * **A curva final e `sqrt(x)`.** Ela e chamada de "equal power" porque
 *
 *     sqrt(x)^2 + sqrt(1-x)^2 = x + 1 - x = 1
 *
 * — a ENERGIA fica constante durante toda a transicao. Era essa propriedade
 * que a minha primeira versao violava (dava 0,17 no meio), e o teste pegou
 * com o numero `0.9292926930933495` antes de qualquer audio tocar.
 *
 * `0` significa "no inicio da transicao" para o fade in, e "no fim" para o
 * fade out — quem chama inverte conforme o lado. Manter uma so funcao evita
 * que as duas metades fiquem com curvas diferentes por descuido.
 */
export function atenuacao(fracao, curva = CURVA_PADRAO) {
  // Clamp antes de tudo: uma fracao fora de 0..1 (por posicao negativa num
  // seek, ou maior que a duracao) produziria ganho negativo ou maior que 1.
  const x = Math.max(0, Math.min(1, Number.isFinite(fracao) ? fracao : 0));

  if (curva === CURVAS.NENHUMA) return SEM_ATENUACAO;
  if (curva === CURVAS.LINEAR) return x;
  // EQUAL_POWER — `sqrt(x)`, que e `1 - calcFadeAmount(x)` do Gapless-5.
  return Math.sqrt(x);
}

/**
 * Limita o crossfade pedido ao que a faixa suporta.
 *
 * Fonte do problema: Gapless-5, `setCrossfade`:
 *     "Crossfade total exceeds duration (${totalFade} > ${endpos}), clamping..."
 *     crossfadeIn  = Math.min(amountIn,  endpos / 2)
 *     crossfadeOut = Math.min(amountOut, endpos / 2)
 *
 * Sem isto, 12 s de crossfade numa faixa de 15 s fariam o fade in e o fade out
 * se sobreporem, e a faixa nunca tocaria em volume cheio.
 *
 * Devolve `{ entrada, saida }` ja limitados, e `limitado: true` quando mexeu —
 * para a interface poder avisar em vez de silenciosamente fazer outra coisa.
 */
export function limitarCrossfade(segundos, duracaoSegundos) {
  const pedido = normalizarSegundos(segundos);

  // Sem duracao conhecida, nao ha o que limitar. Acontece em radio ao vivo e
  // em faixa cuja duracao ainda nao chegou.
  if (!Number.isFinite(duracaoSegundos) || duracaoSegundos <= 0) {
    return { entrada: pedido, saida: pedido, limitado: false };
  }

  // O crossfade consome as duas pontas. Metade da duracao para cada lado e o
  // maximo que ainda deixa a faixa tocar em volume cheio por um instante.
  const teto = duracaoSegundos / 2;
  if (pedido <= teto) return { entrada: pedido, saida: pedido, limitado: false };

  return { entrada: teto, saida: teto, limitado: true };
}

/** Achata o valor pedido para um numero de segundos valido. */
export function normalizarSegundos(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return SEGUNDOS_MIN;
  return Math.min(n, SEGUNDOS_MAX);
}

/**
 * O ganho das duas faixas numa posicao da transicao.
 *
 * `posicao` e o tempo JA decorrido desde o inicio do crossfade, em segundos,
 * e `duracao` e o crossfade inteiro. A saida separa o que a faixa QUE SAI
 * ainda tem de ganho e o que a faixa QUE ENTRA ja tem.
 *
 * A INVARIANTE QUE IMPORTA, e que os testes travam:
 *
 *     atenuacao(entra)² + atenuacao(sai)²  ~=  1
 *
 * Isto e o que "equal power" significa, e e o que evita o buraco de volume no
 * meio da transicao. Ver `potenciaCombinada()`.
 */
export function ganhosNaTransicao(posicao, duracao, curva = CURVA_PADRAO) {
  const d = Number(duracao);
  // Sem duracao de crossfade valida nao ha transicao: a que sai fica em 1 e a
  // que entra em 0. Devolver outra coisa faria as duas tocarem juntas.
  if (!Number.isFinite(d) || d <= 0) {
    return { saindo: SEM_ATENUACAO, entrando: 0, fracao: 0, terminou: true };
  }

  const p = Number.isFinite(posicao) ? posicao : 0;
  const fracao = Math.max(0, Math.min(1, p / d));

  if (curva === CURVAS.NENHUMA) {
    // Overlap puro: as duas a volume cheio. So faz sentido em teste.
    return { saindo: SEM_ATENUACAO, entrando: SEM_ATENUACAO, fracao, terminou: fracao >= 1 };
  }

  // A que SAI percorre a curva do fim para o inicio (comeca em 1, termina em
  // 0), entao usa `1 - fracao`. A que ENTRA percorre do inicio (comeca em 0,
  // termina em 1), entao usa `fracao`.
  //
  // COM EQUAL_POWER ISTO DA A INVARIANTE:
  //     sqrt(1-x)^2 + sqrt(x)^2 = 1 - x + x = 1
  return {
    saindo: atenuacao(1 - fracao, curva),
    entrando: atenuacao(fracao, curva),
    fracao,
    terminou: fracao >= 1,
  };
}

/**
 * A potencia combinada das duas faixas — a medida de que o crossfade NAO
 * afunda o volume no meio.
 *
 * Para equal-power o valor fica ~1 em toda a transicao. Para linear ele cai
 * ate ~0,5 no meio, que e o "buraco" audivel.
 */
export function potenciaCombinada(posicao, duracao, curva = CURVA_PADRAO) {
  const g = ganhosNaTransicao(posicao, duracao, curva);
  // Potencia (energia) e o quadrado da amplitude — e por isso que a soma dos
  // quadrados, e nao a soma simples, e a medida correta aqui.
  return Math.sqrt(g.saindo * g.saindo + g.entrando * g.entrando);
}

/**
 * Quanto falta para o fim da faixa, e se ja e hora de comecar a transicao.
 *
 * Fonte do "30 s antes": librespot (MIT), `playback/src/player.rs`:
 *     `const PRELOAD_NEXT_TRACK_BEFORE_END_DURATION_MS: u32 = 30000;`
 *
 * O Roquetify ja faz algo parecido — `queueContinuation` pre-resolve a proxima
 * faixa. O que este modulo acrescenta e o numero do CROSSFADE, que e muito
 * menor e nao substitui aquele.
 */
export function estadoDaTransicao({ posicao, duracao, crossfade, temProxima }) {
  const restante = Number.isFinite(duracao) && Number.isFinite(posicao)
    ? Math.max(0, duracao - posicao)
    : null;

  // Sem proxima faixa nao ha transicao. Sem crossfade ligado tambem nao.
  // Sem duracao conhecida (radio ao vivo) nao ha como saber quando comecar.
  if (!temProxima || restante === null) {
    return { restante, deveIniciar: false, decorrido: 0, ativo: false };
  }

  const { saida } = limitarCrossfade(crossfade, duracao);
  if (saida <= 0) return { restante, deveIniciar: false, decorrido: 0, ativo: false };

  const decorrido = saida - restante;
  return {
    restante,
    // `>= 0` significa que a janela de crossfade ja abriu.
    deveIniciar: decorrido >= 0,
    decorrido: Math.max(0, decorrido),
    ativo: decorrido >= 0 && restante > 0,
    duracaoDoCrossfade: saida,
  };
}

/**
 * A rampa ate o PROXIMO TICK — nunca a rampa inteira.
 *
 * Fonte: Gapless-5 (MIT), `tick()`:
 *     "Ramping to prevent clicks. Not ramping for the whole fade because user
 *      can pause, set master volume, etc."
 *     `gainNode.gain.linearRampToValueAtTime(this.getVolume(), currentTime + (player.tickMS/1000))`
 *
 * O defeito que isto evita, e ele e concreto: se voce agendar a rampa toda de
 * uma vez e o usuario pausar aos 3 s de um crossfade de 8 s, a rampa agendada
 * **vence** o `pause()` e o volume continua mudando depois de pausado.
 *
 * Devolve o intervalo a agendar, em segundos, partindo do alvo atual.
 */
export function intervaloDaRampa(tickMs) {
  const t = Number(tickMs);
  // Um tick invalido cairia em intervalo zero e a rampa viraria um salto
  // instantaneo — audivel como clique. 50 ms e o menor intervalo pratico
  // para uma rampa suave no Web Audio.
  if (!Number.isFinite(t) || t <= 0) return 0.05;
  // Teto de 1 s: acima disso a rampa fica grosseira e o fade "degrau".
  return Math.min(t / 1000, 1);
}

/**
 * Suaviza o ganho em direcao ao alvo, sem dar salto.
 *
 * Usada quando a fonte do ganho muda fora da transicao (o usuario mexeu no
 * slider de crossfade, ou o equalizador foi ligado). Devolve o valor que deve
 * ser escrito AGORA, dado quanto tempo passou.
 *
 * Por que nao ir direto ao alvo: um salto de ganho no Web Audio produz um
 * **clique** audivel, porque a onda e cortada no meio de um ciclo.
 */
export function aproximarGanho(atual, alvo, decorrido, tickMs = 50) {
  const a = Number.isFinite(atual) ? atual : 0;
  const b = Number.isFinite(alvo) ? alvo : 0;
  const dt = Number.isFinite(decorrido) ? Math.max(0, decorrido) : 0;
  const janela = intervaloDaRampa(tickMs);
  if (janela <= 0) return b;
  // Interpolacao linear limitada a 1 — chegando ao alvo, para.
  const passo = Math.min(1, dt / janela);
  return a + (b - a) * passo;
}
