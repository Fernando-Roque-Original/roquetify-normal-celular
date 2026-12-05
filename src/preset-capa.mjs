// JavaScript ES2022/browser — a CAPA de um preset: um desenho, e nao uma imagem.
//
// ===========================================================================
// POR QUE UM DESENHO, E NAO UMA IMAGEM
// ===========================================================================
// O `spicetify/marketplace` usa `manifest.preview` — um caminho de imagem que o
// card carrega. **Tres caminhos foram considerados, e descartados:**
//
//     imagem remota ...... o card avisa o servidor de quem a hospeda que voce
//                          abriu a galeria. *Isso e rastreamento, e nao decoracao.*
//     base64 no arquivo .. bonito, e sem rede — e **um preset vira binario
//                          disfarcado de JSON** (~80 KB por capa).
//     captura de tela .... exige um navegador para gerar o que ja esta no dado.
//
// **A decisao do operador:** *"Desenho gerado pelo app, sem imagem."*
//
// ---------------------------------------------------------------------------
// E O DESENHO NAO E UM SIMBOLO: E O PROPRIO VISUAL
// ---------------------------------------------------------------------------
// A capa mostra as CORES DO TEMA, em camadas:
//
//     o fundo ............ `--base`
//     a barra lateral .... `--black`
//     um card ............ `--raised`
//     uma linha acesa .... `--highlight`
//     o destaque ......... a cor do `accent`, num ponto
//
// **Quem olha a capa ve o visual.** *Um quadrado com as cores do tema diz mais
// que uma captura de tela de 200x200.*
//
// ===========================================================================
// COMO ISTO E FEITO — e por que NAO com `<canvas>`
// ===========================================================================
// **Sao retangulos.** Um `<canvas>` traria contexto de desenho, `devicePixelRatio`
// e um momento para redesenhar num redimensionamento — **para desenhar cinco
// quadrados.**
//
// Aqui sao elementos com `background`, e o CSS cuida do resto: escala, tema e
// `prefers-reduced-motion` **nao precisam de codigo.**

/** As cores de cada tema, lidas do `theme.css`. **A capa nao inventa cor.** */
const CORES_DO_TEMA = Object.freeze({
  // Os valores sao os MESMOS do `src/theme.css`. Se um tema mudar la, muda aqui.
  dark: { fundo: "#121212", lateral: "#000000", card: "#181818", linha: "#242424" },
  black: { fundo: "#000000", lateral: "#000000", card: "#0c0c0c", linha: "#1b1b1b" },
  midnight: { fundo: "#0e1726", lateral: "#060b14", card: "#152136", linha: "#20304a" },
  soft: { fundo: "#141d2a", lateral: "#0b1018", card: "#1f2b3c", linha: "#2e3f55" },
});

/** E os tres destaques, tambem do `theme-bootstrap.js`. */
const CORES_DO_DESTAQUE = Object.freeze({ green: "#1ED760", blue: "#66B3FF", amber: "#F5BD4F" });

/**
 * Monta a capa de um preset.
 *
 * @param {{theme?: string, accent?: string}} aparencia
 * @param {Document} documento
 * @returns {HTMLElement}
 */
export function desenharCapa(aparencia, documento) {
  const tema = CORES_DO_TEMA[aparencia?.theme] ?? CORES_DO_TEMA.dark;
  const destaque = CORES_DO_DESTAQUE[aparencia?.accent]
    ?? (/^#[0-9a-f]{6}$/i.test(aparencia?.accent ?? "") ? aparencia.accent : CORES_DO_DESTAQUE.green);

  const capa = documento.createElement("div");
  capa.className = "preset-capa";
  capa.style.background = tema.fundo;
  // **A capa e decorativa, e o nome do preset ja diz o que ela e.** Um leitor de
  // tela nao ganha nada com "retangulo com cinco cores".
  capa.setAttribute("aria-hidden", "true");

  // A barra lateral: uma faixa vertical a esquerda.
  const lateral = documento.createElement("span");
  lateral.className = "preset-capa-lateral";
  lateral.style.background = tema.lateral;

  // O card: o retangulo do meio.
  const card = documento.createElement("span");
  card.className = "preset-capa-card";
  card.style.background = tema.card;

  // A linha acesa: onde o ponteiro estaria.
  const linha = documento.createElement("span");
  linha.className = "preset-capa-linha";
  linha.style.background = tema.linha;

  // O destaque: a cor que o tema escolhe.
  const ponto = documento.createElement("span");
  ponto.className = "preset-capa-ponto";
  ponto.style.background = destaque;

  capa.append(lateral, card, linha, ponto);
  return capa;
}

/** As tags de um preset, como etiquetas. */
export function desenharTags(tags, documento) {
  const lista = documento.createElement("ul");
  lista.className = "preset-tags";
  lista.setAttribute("aria-label", "Características do visual");
  for (const t of tags ?? []) {
    const item = documento.createElement("li");
    item.textContent = t;
    lista.append(item);
  }
  return lista;
}
