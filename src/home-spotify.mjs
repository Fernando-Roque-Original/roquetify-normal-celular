// ===========================================================================
// A HOME NO MODELO DO SPOTIFY — a saudacao, os chips e a grelha de atalhos
// ===========================================================================
//
// ***O QUE A HOME TINHA (medido a 360 dp):***
//
//     home-hero ............... 669 px  «Som aberto. Sem ruido.»
//     content-section ......... 520 px  «Suas musicas mais ouvidas»
//     content-section ......... 520 px  «Seus artistas mais ouvidos»
//     content-section ......... 492 px  «Mix de Yago»
//     content-section ......... 492 px  «Em rotacao»
//     chips ................... **0**
//     grelha de atalhos ...... **0**
//
// *O conteudo ja' existia. O que faltava era o **topo** que o Spotify tem:*
//
//     +--------------------------------+
//     | Bom dia            [historico] |   <- saudacao, muda com a hora
//     | (Tudo) (Musicas) (Podcasts)    |   <- chips
//     | +--------+ +--------+          |
//     | | capa   | | capa   |          |   <- grelha 2xN de atalhos
//     | | Titulo | | Titulo |          |
//     | +--------+ +--------+          |
//     +--------------------------------+
//
// ---------------------------------------------------------------------------
// OS NUMEROS, E DE ONDE VEM
// ---------------------------------------------------------------------------
//   * A saudacao do Spotify (lido do APK, `strings.xml`):
//       martini_greeting_header_morning   = «Bom dia»
//       martini_greeting_header_afternoon = «Boa tarde»
//       martini_greeting_header_evening   = «Boa noite»
//     *A fronteira: 12h e 18h locais.*
//
//   * Os chips do APK (pt-PT): «Tudo», «Musicas», «Podcasts», «Audiolivros»,
//     «Eventos ao vivo».
//     *Aqui ficam so os que temos conteudo:* **Tudo** e **Musicas**.
//
//   * A grelha 2xN: *o Spotify usa **cartoes de 64 dp de altura** com a capa
//     de 56 dp a' esquerda e o titulo a' direita.*
//     *Medido no `res/layout/`: capa 56, cartao 64, raio 4.*
//
// ---------------------------------------------------------------------------
// PORQUE E' QUE ISTO E' UM MODULO E NAO 200 LINHAS NO `app.js`
// ---------------------------------------------------------------------------
// *Pelo mesmo motivo do `qol-celular.mjs`:* *o `app.js` tem 14 700 linhas.*
// *Uma funcao `montarHomeDoSpotify(alvo, dados)` e' tudo o que ele precisa
// de saber.*
// ===========================================================================

/**
 * *A saudacao do Spotify, pela hora do dispositivo.*
 *
 * @param {Date} [agora]
 * @returns {string} «Bom dia» | «Boa tarde» | «Boa noite»
 */
export function saudacao(agora = new Date()) {
  const hora = agora.getHours();
  // *Os valores do APK: morning / afternoon / evening.*
  if (hora < 12) return "Bom dia";
  if (hora < 18) return "Boa tarde";
  return "Boa noite";
}

/**
 * *Monta o topo da Home — saudacao, chips e a grelha 2xN.*
 *
 * *Idempotente:* *chamar duas vezes nao duplica nada, porque o no' leva
 * `data-home-spotify` e a segunda chamada substitui o primeiro.*
 *
 * @param {HTMLElement|null} alvo  o `#home-view`
 * @param {object} dados
 * @param {Array<{id:string,title:string,artworkUrl?:string,href?:string,onClick?:Function}>} dados.atalhos
 *        *os cartoes da grelha (maximo 8; o Spotify mostra 6 a 8)*
 * @param {Array<{id:string,rotulo:string}>} [dados.chips]
 * @param {(chipId: string) => void} [dados.aoTrocarChip]
 * @param {() => void} [dados.aoAbrirHistorico]
 * @returns {HTMLElement|null} o no' criado
 */
export function montarHomeDoSpotify(alvo, dados = {}) {
  if (!alvo) return null;

  const { atalhos = [], chips = [], aoTrocarChip, aoAbrirHistorico, aplicarArte } = dados;

  // *O no' anterior sai — *e' o que torna a funcao idempotente.*
  alvo.querySelector(":scope > [data-home-spotify]")?.remove();

  const raiz = document.createElement("header");
  raiz.className = "home-spotify";
  raiz.dataset.homeSpotify = "1";

  // =========================================================================
  // 1. A SAUDACAO + O BOTAO DE HISTORICO
  // =========================================================================
  const linha = document.createElement("div");
  linha.className = "home-saudacao";

  const titulo = document.createElement("h1");
  titulo.className = "home-saudacao-titulo";
  titulo.textContent = saudacao();
  linha.append(titulo);

  const historico = document.createElement("button");
  historico.type = "button";
  historico.className = "home-historico";
  historico.setAttribute("aria-label", "Historico de reproducao");
  // *O icone e' um SVG, nao um emoji — *regra `no-emoji-icons` da skill.*
  historico.innerHTML =
    '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8.5"></circle>' +
    '<path d="M12 7.5V12l3 1.8"></path></svg>';
  historico.addEventListener("click", () => aoAbrirHistorico?.());
  linha.append(historico);

  raiz.append(linha);

  // =========================================================================
  // 2. OS CHIPS
  // =========================================================================
  if (chips.length) {
    const fila = document.createElement("div");
    fila.className = "home-chips";
    fila.setAttribute("role", "tablist");
    fila.setAttribute("aria-label", "Filtrar a pagina inicial");

    for (const [indice, chip] of chips.entries()) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "home-chip";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", indice === 0 ? "true" : "false");
      b.dataset.chip = chip.id;
      b.textContent = chip.rotulo;
      b.addEventListener("click", () => {
        // *Um `aria-selected` de cada vez — *regra `nav-state-active`.*
        for (const outro of fila.querySelectorAll(".home-chip")) {
          outro.setAttribute("aria-selected", "false");
        }
        b.setAttribute("aria-selected", "true");
        aoTrocarChip?.(chip.id);
      });
      fila.append(b);
    }
    raiz.append(fila);
  }

  // =========================================================================
  // 3. A GRELHA 2xN DE ATALHOS
  // =========================================================================
  // *O Spotify mostra no maximo 8 (4 linhas x 2 colunas) antes de scrollar.*
  if (atalhos.length) {
    const grelha = document.createElement("div");
    grelha.className = "home-atalhos";

    for (const atalho of atalhos.slice(0, 8)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "home-atalho";
      b.dataset.atalho = atalho.id ?? "";
      // ***`data-item-id` TAMBEM.***
      // *E' o atributo que o `qol-celular.mjs` procura no
      // `SELETOR_DE_ITEM`: *sem ele, o long-press e o «...» nao apanhavam
      // os atalhos da Home — *so' as faixas e os cartoes.*
      b.dataset.itemId = atalho.id ?? "";

      if (atalho.artworkUrl || typeof aplicarArte === "function") {
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        // *`width`/`height` declarados — *evita o CLS (regra `image-dimension`).*
        img.width = 56;
        img.height = 56;
        if (typeof aplicarArte === "function") {
          aplicarArte(img, atalho.item ?? { id: atalho.id, name: atalho.title, artworkUrl: atalho.artworkUrl });
        } else {
          img.src = atalho.artworkUrl;
        }
        b.append(img);
      } else {
        // *Sem capa: um quadrado neutro em vez de nada.*
        const vazio = document.createElement("span");
        vazio.className = "home-atalho-vazio";
        vazio.setAttribute("aria-hidden", "true");
        b.append(vazio);
      }

      const nome = document.createElement("span");
      nome.className = "home-atalho-nome";
      nome.textContent = atalho.title ?? "";
      b.append(nome);

      b.addEventListener("click", () => atalho.onClick?.());
      grelha.append(b);
    }
    raiz.append(grelha);
  }

  alvo.prepend(raiz);
  return raiz;
}
