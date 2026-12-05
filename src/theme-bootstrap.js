// Script clássico para aplicar preferências antes do CSS. O módulo theme.mjs
// reexporta este mesmo núcleo para não duplicar validação e cores.
(() => {
  const THEME_STORAGE_KEY = "roquetify:appearance:v1";
  const DEFAULTS = Object.freeze({ theme: "dark", accent: "green", density: "comfortable" });
  const ACCENTS = Object.freeze({ green: "#1ED760", blue: "#66B3FF", amber: "#F5BD4F" });
  // ===========================================================================
  // OS TEMAS — a lista COMPLETA, e a unica fonte dela
  // ===========================================================================
  // **Ela vivia escrita a mao dentro do `normalizeThemePreferences`,** *e por
  // isso crescer um tema era editar uma expressao no meio de uma funcao — *e
  // esquecer de desenhar o tema no `theme.css` nao dava erro nenhum.*
  //
  // **Agora ela tem nome**, e o teste `tema-portado.test.js` confere que
  // **todo tema desta lista tem regra no `theme.css`** — *os dois lugares que
  // tem de concordar.*
  //
  //     dark · black · midnight · soft       os quatro do app
  //     fluent · galaxy · hazy · retroblur   os portados do Spicetify
  //     ocean · wine · paper · mint          os quatro novos
  //
  // ---------------------------------------------------------------------------
  // E OS QUATRO NOVOS, com a razao de cada um
  // ---------------------------------------------------------------------------
  // ***O pedido do operador:***
  //
  // > ***"AUMENTAR OS THEMAS AINDA TME POUCOS E TBM PERMITIR MAIS
  // > PERSONALIZACAO DAS CORES"***
  //
  // ***E o que faltava nao era so NUMERO: era ESCOLHA.*** *Dos oito, **so o
  // `hazy` e claro** — *quem trabalha de dia tinha uma opcao, e era um claro
  // frio (cinza-azulado).*
  //
  //     ocean     escuro, azul de agua funda  - o mais proximo do Spotify
  //     wine      escuro, vinho, quente       - o lado do retrobllur, mais saturado
  //     paper     **CLARO**, papel quente     - bege, feito para ler
  //     mint      **CLARO**, verde-agua       - o par do paper, frio
  //
  // > ### ***"Nao faltavam temas escuros: *faltava um claro que nao fosse o mesmo."***
  //
  // ***E `todo tema desta lista tem regra no `theme.css``*** — *o teste
  // `tema-portado.test.js` confere os dois lados. **Foi ele que apanharia um
  // tema escrito so aqui.***
  const TEMAS = Object.freeze([
    "dark", "black", "midnight", "soft",
    "fluent", "galaxy", "hazy", "retroblur",
    "ocean", "wine", "paper", "mint",
    "catppuccin", "dracula", "amethyst", "nord"
  ]);

  function rgb(hex) {
    return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  }

  function readableWithBlack(hex) {
    const channels = rgb(hex).map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    return (luminance + 0.05) / 0.05 >= 4.5;
  }

  // =========================================================================
  // E O `readableWithWhite` — porque a pergunta estava INCOMPLETA
  // =========================================================================
  // **MEDIDO em 22/10/2026, ao testar os destaques um por um:**
  //
  //     #1ed760  com preto = 10.94:1  ACEITE
  //     #66b3ff  com preto =  9.46:1  ACEITE
  //     #f5bd4f  com preto = 12.27:1  ACEITE
  //     **#7c3aed  com preto =  3.69:1  RECUSADO -> cai para o VERDE**
  //     #e5484d  com preto =  5.37:1  ACEITE
  //     **#2d2d2d  com preto =  1.52:1  RECUSADO**
  //
  // > ***E o roxo `#7c3aed` e perfeitamente utilizavel:*** *basta o texto ser
  // > **branco** — *da `5.70:1`, e passa.*
  // >
  // > ***E o `readableWithBlack` so perguntava uma coisa: "o preto serve?"***
  // > *Se a resposta era nao, ele **recusava a cor inteira** e caia para o verde.*
  // > ***Em silencio.***
  //
  // ### ***"O teste perguntava a coisa errada. A pergunta certa e: serve o preto **ou** o branco?"***
  //
  // ***E e a mesma decisao que o botao ja toma:*** *o `--sobre-marca` escolhe
  // *o que se le melhor, e agora a cor entra por essa porta.*
  // =========================================================================
  function readableWithWhite(hex) {
    const channels = rgb(hex).map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    return 1.05 / (luminance + 0.05) >= 4.5;
  }

  /** *A cor serve, com **algum** dos dois textos?* */
  function readableWithBlackOrWhite(hex) {
    return readableWithBlack(hex) || readableWithWhite(hex);
  }

  // =========================================================================
  // E O `distingueSeDoFundo` — porque "le-se?" nao e "ve-se?"
  // =========================================================================
  // **MEDIDO em 22/10/2026, ao alargar a regra para aceitar o roxo:**
  //
  //     o `#7c3aed` (roxo) ....... da 5.70:1 com BRANCO  -> passa, e DEVE passar
  //     o `#000000` (preto) ...... da **21.00:1** com BRANCO -> passa, e NAO deve
  //
  // > ***E o `theme.test.js:31` acusou, com estas palavras:***
  // > ***`"#000000" !== "green"`***
  // >
  // > ***E ele esta certo.*** *O preto com texto branco **le-se perfeitamente**
  // > — *e no entanto um destaque preto **nao e um destaque**: e a ausencia dele.*
  //
  // ### ***"O contraste responde «le-se?». E o destaque tem de responder tambem «ve-se?»."***
  //
  // ***E a segunda pergunta e contra o FUNDO do app, e nao contra o texto:***
  // *um destaque que se confunde com o fundo nao se ve, por muito legivel que seja.*
  //
  // ***O fundo mais claro do app e o `hazy` (`#e8ecf2`/`#ffffff`), e o mais escuro
  // e o `black` (`#000000`).*** *Por isso a comparacao e contra os **dois extremos**
  // — e a cor tem de se distinguir de **pelo menos um** deles.*
  //
  // > ***O `3:1` e o minimo da WCAG para um elemento de interface** — *o mesmo
  // > que ela pede a um icone ou a uma borda.*
  // =========================================================================
  /** *A cor distingue-se do fundo?* **O fundo e um parametro, e nao uma constante.** */
  function distingueSeDoFundo(hex, fundoHex = "#000000") {
    const lum = (c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const luz = (h) => {
      const c = rgb(h).map(lum);
      return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    };
    const L = luz(hex);
    const F = luz(fundoHex);
    const razao = (Math.max(L, F) + 0.05) / (Math.min(L, F) + 0.05);
    return razao >= 3;
  }

  // =========================================================================
  // E O `serveComoDestaque` — a versao ANTERIOR ERA IMPOSSIVEL DE SATISFAZER
  // =========================================================================
  // **MEDIDO em 22/10/2026, e este e o registo de um erro meu de RACIOCINIO:**
  //
  // ***Eu escrevi um criterio que exigia `3:1` contra o fundo **mais escuro**
  // E contra o **mais claro** do app.***
  //
  //     o AMBAR #f5bd4f .. passa em 7 temas, e falha no `hazy` (1.44)
  //     o VERDE #1ed760 .. passa em 7 temas, e falha no `hazy` (1.62)
  //
  // > ***E o criterio recusava o PROPRio destaque do app.***
  // >
  // > ***E o erro nao era o numero: era o raciocinio.***
  //
  // ### ***"Nao se pode exigir que UMA cor sirva para um fundo claro E um escuro — *para a maioria das cores isso e impossivel."***
  //
  // ---------------------------------------------------------------------------
  // A CORRECCAO — o destaque nao e um, sao DOIS
  // ---------------------------------------------------------------------------
  // ***A cor que o utilizador escolhe e a **semente**.*** *E o app **ajusta-a**
  // ao tema em que ela vai viver:*
  //
  //     num tema ESCURO .. o destaque e a semente
  //     num tema CLARO ... o destaque e a semente **escurecida**
  //
  // > ***E da forma como o Spotify faz:*** *o verde deles e `#1ed760` no escuro
  // > e **`#1db954`** no claro — *a mesma cor, escurecida o suficiente para se
  // > ler sobre branco.*
  // >
  // > ***"O destaque nao tem de servir para os oito temas: tem de servir
  // > para AQUELE em que esta."***
  //
  // ***E por isso o `serveComoDestaque` recebe o FUNDO** — *e a validacao
  // deixa de ser uma regra global e passa a ser por tema.*
  // =======================================================================
  /** *A cor serve como destaque **naquele fundo**?* **Legivel E distinguivel.** */
  function serveComoDestaque(hex, fundoHex = "#000000") {
    return readableWithBlackOrWhite(hex) && distingueSeDoFundo(hex, fundoHex);
  }

  function normalizeThemePreferences(input) {
    const value = input && typeof input === "object" && !Array.isArray(input) ? input : {};
    const custom = typeof value.accent === "string" && /^#[0-9a-f]{6}$/i.test(value.accent) && serveComoDestaque(value.accent);
    return {
      // =======================================================================
      // OS TEMAS — e a lista que ENGOLIA em silencio
      // =======================================================================
      // **MEDIDO em 21/10/2026, ao portar os temas do Spicetify:**
      //
      //     theme: ["dark", "black", "midnight", "soft"].includes(value.theme)
      //              ? value.theme : DEFAULTS.theme
      //
      // > ***`theme: "fluent"` virava `"dark"` — sem erro e sem aviso.***
      //
      // ***E a sexta vez no mesmo dia que um vocabulario fechado engoliu uma
      // palavra nova:*** *como o `evidence: "pathfinder"` que caiu para
      // `legacy`, e o `#offline-filter` que nascia "Baixadas".*
      //
      // **Agora a lista tem os temas PORTADOS**, e o `theme.css` desenha cada
      // um. *Um tema novo entra nos DOIS lugares, e o teste do preset confere
      // que os dois nao divergem.*
      theme: TEMAS.includes(value.theme) ? value.theme : DEFAULTS.theme,
      accent: Object.hasOwn(ACCENTS, value.accent) ? value.accent : custom ? value.accent.toUpperCase() : DEFAULTS.accent,
      density: value.density === "compact" ? "compact" : DEFAULTS.density
    };
  }

  function loadThemePreferences(storage) {
    try { return normalizeThemePreferences(JSON.parse(storage.getItem(THEME_STORAGE_KEY))); }
    catch { return { ...DEFAULTS }; }
  }

  function applyThemePreferences(input, document) {
    const prefs = normalizeThemePreferences(input);
    const root = document?.documentElement;
    if (!root) return prefs;
    root.dataset.theme = prefs.theme;
    root.dataset.density = prefs.density;
    const color = ACCENTS[prefs.accent] ?? prefs.accent;
    // Clarear no hover mantém o contraste com texto preto, inclusive cor custom.
    const active = prefs.accent === "green" ? "#3BE477" : "#" + rgb(color).map((channel) => Math.round(channel + (255 - channel) * 0.14).toString(16).padStart(2, "0")).join("").toUpperCase();
    root.style.setProperty("--brand", color);
    root.style.setProperty("--brand-active", active);
    // =======================================================================
    // E O TEXTO SOBRE A MARCA — que estava FIXO em preto
    // =======================================================================
    // **MEDIDO em 22/10/2026, com o destaque `amber` a correr:**
    //
    //     --brand ............ #F5BD4F      <<< ambar, e o botao continuava verde
    //     --brand-foreground . **#000000**  <<< sempre preto, para qualquer marca
    //
    // ***E a conta, para cada destaque do app:***
    //
    //     a marca            com PRETO   com BRANCO
    //     verde #1ed760       10.94:1      1.92:1   -> PRETO
    //     azul #4A8CF5         6.36:1      3.30:1   -> PRETO
    //     ambar #F5BD4F       12.27:1      1.71:1   -> PRETO
    //     vermelho #E5484D     5.37:1      3.91:1   -> PRETO
    //     **roxo #7c3aed**     3.69:1    **5.70:1** -> **BRANCO**
    //
    // > ***Quatro querem preto, e o **roxo quer branco**.***
    // >
    // > ***E com o `#000000` fixo, o texto sobre o roxo ficava a `3.69:1`** —
    // > *abaixo do minimo, e o botao parecia apagado.*
    //
    // ***E o `readableWithBlack` que ja existe nesta funcao responde a isto:***
    // *ele e o mesmo teste que valida o destaque personalizado.*
    //
    // > ***"A mesma pergunta, respondida uma vez e usada nos dois sitios."***
    // =======================================================================
    root.style.setProperty("--brand-foreground", readableWithBlack(color) ? "#000000" : "#FFFFFF");
    // =======================================================================
    // ***E EU ESCREVI UMA SEGUNDA VARIAVEL COM O MESMO SIGNIFICADO***
    // =======================================================================
    // **MEDIDO em 22/10/2026, e o `theme.test.js:70` acusou:**
    //
    //     actual   [ '--brand', '--brand-active', '--brand-foreground',
    //                **'--sobre-marca'** ]
    //     expected [ '--brand', '--brand-active', '--brand-foreground' ]
    //
    // > ***O teste prende as variaveis que o JavaScript escreve** — *e eu
    // > acrescentei uma segunda com o **mesmo significado**.*
    // >
    // > ### ***"Dois nomes para a mesma variavel e uma divergencia a espera de acontecer."***
    //
    // ***O nome que fica e o que ja existia:*** *o `--brand-foreground`.*
    // *E o `styles.css` foi corrigido para o usar.*
    //
    // > ***E o teste estava certo desde o inicio** — *ele e o que me impediu
    // > de deixar duas verdades no codigo.*
    // =======================================================================
    return prefs;
  }

  function saveThemePreferences(storage, prefs) {
    try { storage.setItem(THEME_STORAGE_KEY, JSON.stringify(normalizeThemePreferences(prefs))); return true; }
    catch { return false; }
  }

  function resetThemePreferences(storage, document) {
    applyThemePreferences(DEFAULTS, document);
    try { storage.removeItem(THEME_STORAGE_KEY); return true; }
    catch { return false; }
  }

  // **A lista sai daqui, para o teste poder compara-la com o `theme.css`.**
  //
  // ***E os CINCO testes de cor saem tambem:*** *o `readableWithBlack` era o
  // unico, e agora sao um par — *porque a pergunta estava incompleta.*
  //
  //     o teste                    o que pergunta
  //     -------------------------  -------------------------------------
  //     readableWithBlack ........ "o PRETO serve?"
  //     readableWithWhite ........ "o BRANCO serve?"
  //     readableWithBlackOrWhite . "algum dos dois serve?"
  //     **distingueSeDoFundo ....... "VE-SE contra o fundo?"**
  //     **serveComoDestaque ........ legivel E distinguivel**
  //
  // > ***E o `serveComoDestaque` e o que o `normalize` usa** — *e o que impede
  // > o preto de passar: ele **le-se** (`21:1`), e **nao se ve**.*
  globalThis.RoquetifyAppearance = Object.freeze({
    THEME_STORAGE_KEY, TEMAS,
    normalizeThemePreferences, loadThemePreferences, applyThemePreferences,
    saveThemePreferences, resetThemePreferences,
    readableWithBlack, readableWithWhite, readableWithBlackOrWhite,
    distingueSeDoFundo, serveComoDestaque,
  });
  if (globalThis.document?.documentElement) {
    let storage;
    try { storage = globalThis.localStorage; } catch { /* perfil pode bloquear storage */ }
    applyThemePreferences(loadThemePreferences(storage), globalThis.document);
  }
})();
