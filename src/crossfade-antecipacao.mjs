// A ANTECIPACAO da proxima faixa — o que o crossfade exige, e o que ja existia
// pela metade.
//
// ===========================================================================
// O QUE ESTE MODULO RESOLVE
// ===========================================================================
// O crossfade precisa da URL da proxima faixa **8 segundos antes do fim** da
// atual. Sem isso, o `audioB` nao tem o que tocar durante o overlap.
//
// **O app JA TEM uma janela de antecipacao** (`JANELA_PREFETCH = 15`,
// `app.js:2960`), e ela esta no lugar certo. O que ela tem e um portao que a
// desliga exatamente no caso que interessa:
//
//     app.js:2974
//     // So antecipa quando a fila acabou — se ha proxima, ela ja esta resolvida.
//     if (adjacentTrack(1)) return;
//
// **O comentario esta ERRADO.** "Se ha proxima" significa que o ITEM existe na
// fila — nao que a URL esteja resolvida. Quem resolve a URL e o `playTrack`, e
// ele so roda **quando a faixa atual termina**.
//
// Medido: `playTrack` monta os parametros e chama `search.resolve(item)`
// (`search.js:184`) — uma chamada de rede que levou **1424 a 2020 ms** nas 14
// consultas do corpus. Esse e o atraso que a janela existe para evitar.
//
// ===========================================================================
// A GERACAO — por que ela e obrigatoria
// ===========================================================================
// A URL resolvida para "a proxima faixa" **envelhece**. Se o usuario:
//   - reordenar a fila,
//   - pular para outra faixa,
//   - ou apagar a proxima,
//
// ...a URL guardada aponta para uma faixa que **nao e mais a proxima**.
//
// Se o crossfade usasse essa URL, ele tocaria a faixa ERRADA — com som, sem
// erro, e sem forma de o usuario saber que foi o app.
//
// Cada mudanca na fila sobe a geracao, e o resultado guardado carrega a
// geracao de quando foi pedido. **Resultado de geracao antiga e descartado.**
// E o mesmo padrao do `queue-continuation.mjs:64-65` e do `crossfade-controle.mjs`.

import { deveIniciarCrossfade } from './crossfade-controle.mjs?v=73';

/**
 * Quanto antes do fim pedir a proxima. **15 s**, o mesmo do `JANELA_PREFETCH`.
 *
 * MOTIVO MEDIDO: a resolucao levou **1424 a 2020 ms** (14 consultas, 20/10). O
 * pior caso do projeto e **4,0 s** (medido). 15 s cobre o pior caso com folga
 * de ~11 s, e e curto o bastante para a janela nao ficar aberta a faixa inteira.
 */
export const ANTECEDENCIA_PADRAO = 15;

/**
 * O estado da antecipacao da proxima faixa.
 *
 * Puro: nao toca em audio, nao faz rede. Recebe as condicoes e devolve o que
 * fazer — o que permite testar a ordem e o cancelamento sem navegador.
 */
export function criarAntecipacao({ antecedenciaSegundos = ANTECEDENCIA_PADRAO, aoInvalidar = null } = {}) {
  let geracao = 0;
  // `{ geracao, itemId, url, item, resolved }` da ultima resolucao bem-sucedida.
  let pronta = null;
  // O id do item para o qual JA pedimos — evita pedir duas vezes.
  let pedidoPara = null;
  let ultimoMotivo = null;

  /** Sobe a geracao e descarta o que estava pronto. */
  function invalidar(motivo) {
    geracao += 1;
    pronta = null;
    pedidoPara = null;
    ultimoMotivo = motivo;
    try { aoInvalidar?.(motivo); } catch { /* segue */ }
  }

  return {
    /**
     * Vale a pena pedir a proxima AGORA?
     *
     * Devolve `{ pedir: boolean, motivo: string, item }`.
     *
     * **`motivo` existe para o teste e para o diagnostico.** Um `false` sem
     * razao e indistinguivel de um `false` por defeito — e foi assim que uma
     * sonda minha mentiu hoje.
     */
    devePedir({ proxima, posicaoSegundos, duracaoSegundos, isLive, crossfadeSegundos }) {
      if (!proxima?.id) return { pedir: false, motivo: 'sem-proxima' };
      if (pedidoPara === proxima.id && pronta?.itemId === proxima.id) {
        return { pedir: false, motivo: 'ja-resolvida', item: proxima };
      }
      if (pedidoPara === proxima.id) return { pedir: false, motivo: 'ja-pedida', item: proxima };
      if (isLive) return { pedir: false, motivo: 'ao-vivo' };

      const d = Number(duracaoSegundos);
      const p = Number(posicaoSegundos);
      if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(p)) {
        return { pedir: false, motivo: 'sem-duracao' };
      }

      // =====================================================================
      // A JANELA — e ela e a do CROSSFADE quando ele esta ligado
      // =====================================================================
      // Com crossfade ligado, a URL tem de estar pronta quando a JANELA DO
      // FADE abrir — nao 15 s antes do fim. Se o fade comeca aos 8 s e a
      // resolucao leva ate 4 s, pedir aos 15 s da 7 s de folga.
      //
      // Sem crossfade, vale a antecedencia padrao (que e o que o
      // `JANELA_PREFETCH` ja faz hoje).
      const c = Number(crossfadeSegundos);
      const janela = Number.isFinite(c) && c > 0
        ? Math.max(c + 4, c * 1.5)
        : Number(antecedenciaSegundos);

      if (d - p > janela) return { pedir: false, motivo: 'longe-do-fim' };

      pedidoPara = proxima.id;
      return { pedir: true, motivo: 'na-janela', item: proxima };
    },

    /**
     * Guarda o resultado. **Só aceita se a geracao nao mudou** enquanto a
     * resolucao estava em curso — senao a URL aponta para a faixa errada.
     */
    guardar({ geracaoDoPedido, item, url, resolved = null }) {
      if (geracaoDoPedido !== geracao) return false;
      if (!url || !item?.id) return false;
      pronta = { geracao, itemId: item.id, url, item, resolved };
      return true;
    },

    /** A proxima esta pronta e ainda e a proxima? */
    estaPronta(itemAtual) {
      return Boolean(pronta) && pronta.itemId !== itemAtual?.id;
    },

    /**
     * Consome o que estava pronto. Devolve `null` se nao houver — e nesse caso
     * o caminho **lento** (o de hoje) tem de assumir.
     */
    consumir(itemAtual) {
      if (!this.estaPronta(itemAtual)) return null;
      return { item: pronta.item, url: pronta.url, resolved: pronta.resolved };
    },

    invalidar,
    /** Para o proximo pedido, o numero que tem de voltar em `guardar`. */
    get geracao() { return geracao; },
    get motivoDoUltimoCancelamento() { return ultimoMotivo; },
    get temPronta() { return pronta !== null; },

    /**
     * A decisao do CROSSFADE — separada da decisao da ANTECIPACAO.
     *
     * Sao duas perguntas diferentes, e junta-las faria uma mascarar a outra:
     *   - "vale pedir a proxima agora?"  -> `devePedir` (rede)
     *   - "vale COMECAR o fade agora?"   -> aqui (audio)
     */
    deveFazerFade({ proxima, posicaoSegundos, duracaoSegundos, crossfadeSegundos, isLive }) {
      // O fade exige a URL pronta: sem ela, o `audioB` nao tem o que tocar.
      if (!this.estaPronta({ id: null })) return { fazer: false, motivo: 'url-nao-pronta' };
      const fazer = deveIniciarCrossfade({
        temProxima: Boolean(proxima),
        duracaoSegundos,
        crossfadeSegundos,
        isLive,
        posicao: posicaoSegundos,
      });
      return { fazer, motivo: fazer ? 'na-janela-do-fade' : 'fora-da-janela' };
    },

    /**
     * Decide o handoff gapless (crossfade = 0) perto do fim da faixa atual.
     * Adaptado de Gapless-5 (MIT): janela de ~80 ms antes do `ended`.
     */
    deveHandoffGapless({ proxima, posicaoSegundos, duracaoSegundos, crossfadeSegundos, isLive, prebufferPronto = true, leadSegundos = 0.08 }) {
      if (Number(crossfadeSegundos) > 0) return { trocar: false, motivo: 'crossfade-ativo' };
      if (isLive) return { trocar: false, motivo: 'ao-vivo' };
      if (!proxima?.id || !this.estaPronta({ id: null }) || pronta?.itemId !== proxima.id) {
        return { trocar: false, motivo: 'url-nao-pronta' };
      }
      if (!prebufferPronto) return { trocar: false, motivo: 'prebuffer-carregando' };
      const d = Number(duracaoSegundos);
      const p = Number(posicaoSegundos);
      if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(p)) return { trocar: false, motivo: 'sem-duracao' };
      const trocar = (d - p) <= Number(leadSegundos);
      return { trocar, motivo: trocar ? 'na-janela-gapless' : 'fora-da-janela' };
    },
  };
}
