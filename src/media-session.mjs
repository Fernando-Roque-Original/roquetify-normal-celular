// ===========================================================================
// A MEDIA SESSION — o painel na barra de notificacoes
// ===========================================================================
//
// ***O pedido:*** *«adicionar painel de musica igual do spotify quando desce a
// barra de notificacoes».*
//
// ---------------------------------------------------------------------------
// COMO ISTO FUNCIONA
// ---------------------------------------------------------------------------
// *O Android nao sabe que ha musica a tocar:* *o audio vive num `<audio>`
// dentro do WebView, e o WebView nao regista `MediaSession`.*
//
// *Do lado do APK ha' um `ServicoDeMedia` (Java) que:*
//   * cria a `MediaSession` (e' ela que faz o sistema desenhar o painel);
//   * fica em primeiro plano com uma notificacao `MediaStyle`;
//   * recebe os botoes e manda-os para a pagina por
//     `window.dispatchEvent(new CustomEvent('roquetify:media', {...}))`.
//
// *Este modulo faz o caminho contrario:* *le' o `<audio>` e conta ao servico
// o que esta' a tocar, por `window.RoquetifyMedia.estado(...)`.*
//
// ***No browser normal `window.RoquetifyMedia` nao existe*** *— e este modulo
// nao faz nada.* *E' por isso que ele pode ser importado sempre:*
// *`if (!ponte) return;` na primeira linha de cada funcao.*
//
// ---------------------------------------------------------------------------
// PORQUE `timeupdate` E NAO UM `setInterval`
// ---------------------------------------------------------------------------
// *O `timeupdate` do `<audio>` dispara ~4 vezes por segundo, e **so' quando
// ha' audio**.* *Um `setInterval(250)` corria para sempre, mesmo em silencio,
// a acordar a CPU num telemovel — *e o Android mata apps que fazem isso.*
// ===========================================================================

/** *A ponte para o lado Java. `undefined` no browser.* */
function ponte() {
  return typeof window !== "undefined" ? window.RoquetifyMedia : undefined;
}

/**
 * *Liga a Media Session.*
 *
 * @param {HTMLAudioElement|null} audio  o elemento que toca
 * @param {object} opcoes
 * @param {() => object} opcoes.agora   devolve `{ titulo, artista, capaUrl }`
 * @param {() => void} [opcoes.aoTocar]
 * @param {() => void} [opcoes.aoPausar]
 * @param {() => void} [opcoes.aoSeguinte]
 * @param {() => void} [opcoes.aoAnterior]
 * @returns {() => void} desligar
 */
export function ligarMediaSession(audio, opcoes = {}) {
  const p = ponte();
  if (!p || !audio) return () => {};

  const { agora = () => ({}), aoTocar, aoPausar, aoSeguinte, aoAnterior } = opcoes;

  /** *Conta ao servico o estado actual.* */
  const contar = () => {
    try {
      const dados = agora() || {};
      p.estado(
        String(dados.titulo ?? ""),
        String(dados.artista ?? ""),
        String(dados.capaUrl ?? ""),
        Math.round((audio.duration || 0) * 1000),
        Math.round((audio.currentTime || 0) * 1000),
        !audio.paused,
      );
    } catch {
      // *A ponte pode morrer se a Activity for recriada. *Nao e' fatal.*
    }
  };

  // =========================================================================
  // 1. O ESTADO DO AUDIO
  // =========================================================================
  const eventos = ["play", "pause", "ended", "loadedmetadata", "seeked", "timeupdate"];
  for (const nome of eventos) audio.addEventListener(nome, contar);

  // =========================================================================
  // 2. OS BOTOES DA NOTIFICACAO
  // =========================================================================
  const aoEvento = (evento) => {
    const accao = evento?.detail?.accao ?? "";
    if (accao === "tocar") { audio.play?.().catch(() => {}); aoTocar?.(); }
    else if (accao === "pausar") { audio.pause?.(); aoPausar?.(); }
    else if (accao === "alternar") {
      // *Um so' botao: *o fone de ouvido manda «alternar».*
      if (audio.paused) { audio.play?.().catch(() => {}); aoTocar?.(); }
      else { audio.pause?.(); aoPausar?.(); }
    }
    else if (accao === "seguinte") aoSeguinte?.();
    else if (accao === "anterior") aoAnterior?.();
    else if (accao.startsWith("procurar:")) {
      const seg = Number(accao.slice("procurar:".length)) / 1000;
      if (Number.isFinite(seg)) audio.currentTime = seg;
    }
    contar();
  };

  window.addEventListener("roquetify:media", aoEvento);

  // *E conta uma vez ja', *para o painel aparecer sem esperar um `play`.*
  contar();

  return () => {
    for (const nome of eventos) audio.removeEventListener(nome, contar);
    window.removeEventListener("roquetify:media", aoEvento);
  };
}

/**
 * *Para o servico e tira o painel.*
 */
export function pararMediaSession() {
  const p = ponte();
  if (p?.parar) {
    try { p.parar(); } catch { /* nada */ }
  }
}
