// O volume do Roquetify — uma fonte de verdade, e a curva perceptual.

// ===========================================================================
// POR QUE ESTE MODULO EXISTE
// ===========================================================================
// Hoje o app escreve em `audio.volume` em **OITO** lugares:
//
//   L774    volume: audio.volume             (persiste na sessao)
//   L802    audio.volume = restored.volume   (restaura)
//   L2966   audio.volume = ...localStorage   (carrega)
//   L3080   audio.volume = Number(slider)    (o slider)
//   L3147   audio.volume = value             (API interna)
//   L3488   audio.volume = Math.min(1, +.05) (tecla +)
//   L3495   audio.volume = Math.max(0, -.05) (tecla -)
//   + 4 pontos que espelham em youtubePlayer.setVolume(volume * 100)
//
// **Enquanto o audio toca pelo caminho nativo, isso funciona.** Mas no dia em
// que o Web Audio entrar (crossfade, gapless, normalizacao), `audio.volume`
// **para de ter efeito** — o som passa a sair pela AudioContext, e o volume
// vira o ganho de um `GainNode`.
//
// **O defeito seria silencioso:** o usuario arrasta o slider, o valor e salvo,
// o slider se move — e o som nao muda. Nenhum erro, nenhum aviso.
//
// Este modulo e a camada que torna essa migracao segura: um lugar que sabe
// QUAL e o volume, e que sabe aplica-lo no que estiver ativo.

// ===========================================================================
// A CURVA PERCEPTUAL — e por que nao usar o valor do slider direto
// ===========================================================================
// O ouvido nao percebe volume linearmente. Um slider linear parece "morto" no
// topo: metade do curso soa quase igual ao maximo, e as mudancas audiveis se
// amontoam no comeco.
//
// O Spotify resolve isso com curva logaritmica. Confirmado no librespot (MIT),
// `playback/src/config.rs`:
//
//     impl Default for VolumeCtrl { VolumeCtrl::Log(Self::DEFAULT_DB_RANGE) }
//     const DEFAULT_DB_RANGE: f64 = 60.0;
//
// E o comentario de origem deles aponta
// `https://www.dr-lex.be/info-stuff/volumecontrols.html` — a referencia
// classica de que **60 dB cobre de "quase inaudivel" a "cheio"**.
//
// A conversao e a mesma do Spotify Web Player (`vendor~web-player`, no
// `AudioProcessor.setAudioGain`):
//
//     ganho = Math.pow(10, dB / 20)

/** Quantos dB separam o silencio do volume maximo. Do librespot. */
export const FAIXA_DB = 60;

/** O volume padrao quando nao ha nada salvo. O app ja usava .8. */
export const VOLUME_PADRAO = 0.8;

/**
 * O valor do slider (0..1) -> ganho linear (0..1) que vai para o GainNode.
 *
 * Em `0` devolve **exatamente 0**, e nao um exponencial minusculo. Isto e
 * deliberado: `10^(-60/20)` = 0,001, que ainda e audivel em fone com o volume
 * do sistema alto. **"Zero" no slider tem de ser silencio**, nao "quase".
 */
export function ganhoDoSlider(valor) {
  const v = Number(valor);
  if (!Number.isFinite(v) || v <= 0) return 0;
  const x = Math.min(1, v);
  // A conversao: dB = -FAIXA_DB * (1 - x). Em x=1, dB=0 e ganho=1 (o maximo
  // nao precisa de caso especial — a formula ja chega nele).
  const db = -FAIXA_DB * (1 - x);
  return Math.pow(10, db / 20);
}

/**
 * O caminho inverso: ganho linear -> valor de slider.
 *
 * Usado quando o ganho foi alterado por outro caminho (o fade do crossfade,
 * por exemplo) e a interface precisa refletir onde o slider deveria estar.
 */
export function sliderDoGanho(ganho) {
  const g = Number(ganho);
  if (!Number.isFinite(g) || g <= 0) return 0;
  const db = 20 * Math.log10(Math.min(1, g));
  return Math.max(0, Math.min(1, 1 + db / FAIXA_DB));
}

/**
 * Sanitiza um volume vindo de fora (localStorage, sessao salva, API).
 *
 * MOTIVO MEDIDO: `L2966` faz `localStorage.getItem(VOLUME_KEY) ?? .8` e passa
 * por `normalizePlaybackSession`. Um `localStorage` corrompido com `"abc"`
 * viraria `NaN`, e `audio.volume = NaN` **lanca** em alguns navegadores ou
 * silencia o audio em outros. Este e o mesmo contrato, testavel isoladamente.
 */
export function normalizarVolume(valor, padrao = VOLUME_PADRAO) {
  if (valor === null || valor === undefined || valor === '') return padrao;
  const n = Number(valor);
  if (!Number.isFinite(n)) return padrao;
  // O intervalo util e 0..1. Acima de 1 nao amplifica: saturar seria distorcao.
  return Math.max(0, Math.min(1, n));
}

/**
 * Um dono de volume: sabe o valor, sabe onde aplicar, e avisa quem depende.
 *
 * ===========================================================================
 * A IDEIA QUE TORNA A MIGRACAO SEGURA
 * ===========================================================================
 * Em vez de os oito pontos escreverem em `audio.volume`, eles escrevem AQUI.
 * O dono aplica no **destino ativo**, que pode ser:
 *
 *   - o elemento `<audio>` (caminho nativo, o de hoje); e/ou
 *   - um `GainNode` mestre (quando o Web Audio assumir).
 *
 * **Os dois podem estar ativos ao mesmo tempo durante a transicao** — e e isso
 * que permite ligar o motor de audio sem um interruptor de tudo-ou-nada.
 *
 * `aplicar` nunca lanca: se um destino falhar, os outros ainda recebem. Um
 * erro ao aplicar volume nao pode deixar a musica muda.
 */
export function criarDonoDeVolume({ iniciais = VOLUME_PADRAO, aoMudar } = {}) {
  let valor = normalizarVolume(iniciais);
  const destinos = new Set();

  /** Registra um destino. Devolve a funcao para remove-lo. */
  function registrar(fn) {
    if (typeof fn !== 'function') return () => {};
    destinos.add(fn);
    // Aplica o valor atual imediatamente: um destino que entra depois nao pode
    // ficar com o volume de antes.
    try { fn(valor, valor > 0 ? ganhoDoSlider(valor) : 0); } catch { /* destino opcional */ }
    return () => destinos.delete(fn);
  }

  function aplicar() {
    const ganho = valor > 0 ? ganhoDoSlider(valor) : 0;
    for (const fn of destinos) {
      // Cada destino em seu proprio try: um que falhe nao pode impedir os
      // outros de receber o volume. O sintoma de falhar aqui e SILENCIO.
      try { fn(valor, ganho); } catch { /* o proximo ainda recebe */ }
    }
    if (typeof aoMudar === 'function') {
      try { aoMudar(valor, ganho); } catch { /* aviso nao e critico */ }
    }
  }

  return {
    get valor() { return valor; },
    get ganho() { return valor > 0 ? ganhoDoSlider(valor) : 0; },

    /** Define o volume em escala de slider (0..1). */
    definir(novo) {
      const limpo = normalizarVolume(novo, valor);
      // Nao reaplica se nada mudou: cada aplicacao escreve no GainNode, e
      // rampa desnecessaria e custo e risco de clique.
      if (limpo === valor) return valor;
      valor = limpo;
      aplicar();
      return valor;
    },

    /** Ajusta por passo (as teclas + e -). Nunca sai de 0..1. */
    ajustar(delta) {
      return this.definir(valor + Number(delta || 0));
    },

    /** Desliga sem perder o valor — para o fade do crossfade assumir. */
    silenciar() {
      for (const fn of destinos) {
        try { fn(valor, 0); } catch { /* segue */ }
      }
    },

    /** Reaplica o valor guardado, depois de um silenciar(). */
    restaurar() { aplicar(); },

    registrar,
    /** Exposto para teste e para diagnostico. */
    get destinos() { return destinos.size; },
  };
}
