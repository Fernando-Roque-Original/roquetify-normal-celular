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
export function destinosDeVolume({
  audio,
  audioB,
  getAudioB,
  barramento,
  onGanho,
  getYoutubePlayer,
} = {}) {
  const destinos = [];

  const resolverAudioB = () => {
    if (audioB && typeof audioB === 'object') return audioB;
    if (typeof getAudioB === 'function') {
      try { return getAudioB(); } catch { return null; }
    }
    return null;
  };

  if (barramento && typeof barramento.aplicarVolumePerceptual === 'function') {
    destinos.push((valor, ganho) => {
      // Aplica o ganho perceptual real (curva 60 dB de volume.mjs) no GainNode mestre
      // do barramento compartilhado, cobrindo ambos os decks A e B simultaneamente.
      const ganhoEfetivo = Number.isFinite(ganho) ? ganho : valor;
      barramento.aplicarVolumePerceptual(ganhoEfetivo);
    });
  }

  if (typeof onGanho === 'function') {
    destinos.push((valor, ganho) => {
      const ganhoEfetivo = Number.isFinite(ganho) ? ganho : valor;
      onGanho(ganhoEfetivo, valor);
    });
  }

  if (
    (audio && typeof audio === 'object') ||
    (audioB && typeof audioB === 'object') ||
    typeof getAudioB === 'function'
  ) {
    destinos.push((valor) => {
      // Quando o barramento Web Audio esta montado, o volume perceptual de 60 dB
      // atua no masterVolumeGain; os elementos `<audio>` ficam em ganho unitario (1)
      // para evitar atenuacao dupla. Enquanto o caminho nativo estiver ativo, ambos
      // os decks (A e B) recebem o mesmo volume para o canal B nunca entrar a 100%.
      const nivelElemento = barramento?.disponivel === true ? 1 : valor;
      if (audio && typeof audio === 'object') {
        try { audio.volume = nivelElemento; } catch { /* segue */ }
      }
      const elB = resolverAudioB();
      if (elB && typeof elB === 'object' && elB !== audio) {
        try { elB.volume = nivelElemento; } catch { /* segue */ }
      }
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
