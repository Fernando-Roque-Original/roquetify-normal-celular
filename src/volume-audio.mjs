// O adaptador que liga o dono de volume ao `<audio>` e ao player do YouTube.
//
// ===========================================================================
// POR QUE UM ADAPTADOR, E NAO MUDAR OS OITO PONTOS DIRETO
// ===========================================================================
// `src/app.js` escreve em `audio.volume` em oito lugares. Trocar os oito de uma
// vez, sem poder ouvir, e o tipo de mudanca que produz defeito silencioso.
//
// Este modulo faz o contrario: **encapsula o que "aplicar volume" significa
// hoje**, e o app passa a chamar um lugar so. Duas consequencias:
//
//   1. HOJE o comportamento e identico — o adaptador escreve em `audio.volume`
//      exatamente como o app ja fazia;
//   2. AMANHA, para ligar o Web Audio, basta **registrar mais um destino** aqui.
//      Os oito pontos do app nao precisam ser tocados de novo.
//
// ===========================================================================
// O QUE ELE SABE QUE OS OITO PONTOS NAO SABIAM
// ===========================================================================
// O app hoje faz `youtubePlayer?.setVolume?.(Math.round(audio.volume * 100))`
// em QUATRO lugares diferentes. Se alguem esquecer um deles, o player do
// YouTube fica com volume dessincronizado do `<audio>` — **e o usuario ouve
// dois volumes diferentes conforme a faixa** (uma do YT, outra de fora).
//
// Aqui os dois sao um destino unico e indivisivel.
//
// E ha um detalhe medido: o `youtubePlayer.setVolume` recebe **0..100**, nao
// 0..1. A conversao fica em um lugar so, em vez de espalhada.

/**
 * Cria os destinos do volume para o `<audio>` e para o player do YouTube.
 *
 * Devolve um array de funcoes prontas para `dono.registrar(...)`.
 *
 * NUNCA lanca: cada destino e envolvido, porque o sintoma de falhar aqui e
 * SILENCIO. Um player do YouTube ausente (faixa que nao e do YT) nao pode
 * impedir o `<audio>` de receber o volume.
 */
export function destinosDeVolume({ audio, getYoutubePlayer } = {}) {
  const destinos = [];

  if (audio && typeof audio === 'object') {
    destinos.push((valor) => {
      // Escreve na escala 0..1 — a escala nativa do elemento.
      audio.volume = valor;
    });
  }

  if (typeof getYoutubePlayer === 'function') {
    destinos.push((valor) => {
      const player = getYoutubePlayer();
      // O player pode nao existir (faixa de outra fonte) ou ainda nao ter
      // subido. Os dois casos sao normais — nao sao erro.
      if (!player || typeof player.setVolume !== 'function') return;
      // O `setVolume` do YouTube IFrame API usa 0..100.
      player.setVolume(Math.round(valor * 100));
    });
  }

  return destinos;
}

/**
 * Onde aplicar o valor para LEITURA — o que o app chama de "volume atual".
 *
 * Existe porque depois do Web Audio `audio.volume` deixa de refletir a
 * realidade. Enquanto o dono e a fonte de verdade, a leitura vem DELE.
 */
export function lerVolumeDe(audio, dono) {
  if (dono && Number.isFinite(dono.valor)) return dono.valor;
  if (audio && Number.isFinite(audio.volume)) return audio.volume;
  return 0;
}
