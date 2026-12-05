import { parsePlaylistImport, parsePlaylistReference, exportPlaylistData } from './playlist-import.mjs?v=70';
import { normalizeThemePreferences, loadThemePreferences, applyThemePreferences, saveThemePreferences, resetThemePreferences } from './theme.mjs?v=70';
import { setupLibraryBackup } from './library-backup-ui.mjs?v=70';
import { preparePlaylistUpdate, applyPlaylistUpdate, fetchPlaylistSyncImport, revokePlaylistSyncImport } from './playlist-sync.mjs?v=72';
import { playlistDeImport, fundirVarias, eCurtidas } from './playlists.mjs?v=77';
import { montarPreset, lerPreset, serializarPreset, nomeDoArquivo, tagsDoVisual } from './preset-de-tema.mjs?v=78';
import { desenharCapa, desenharTags } from './preset-capa.mjs?v=79';
import { lerVisuais, guardarVisual, removerVisual, visuaisProntos, CHAVE_DOS_VISUAIS } from './galeria-de-visuais.mjs?v=79';
import { PALETAS_PEDRAO, razaoDeContraste } from './pedraotify-core.mjs';

export function setupQoL({ getLibrary, saveLibrary, newPlaylist, navigatePlaylist, currentPlaylist, youtubeKey, notify }) {
  setupLibraryBackup({ notify });
  const byId = (id) => document.getElementById(id);
  const theme = byId('appearance-theme'), accent = byId('appearance-accent'), density = byId('appearance-density');
  const custom = byId('appearance-custom-accent'), customGroup = byId('appearance-custom-group'), customStatus = byId('appearance-custom-status');
  // =========================================================================
  // AS AMOSTRAS DO SELETOR DE COR
  // =========================================================================
  // **Ele substitui o `<input type="color">` nativo do Chromium** - *um controle
  // que o nosso CSS nao alcanca, porque o `appearance: auto` desenha a caixa do
  // sistema por cima de tudo.*
  //
  // **Mas as amostras nao sao decoracao: elas sao uma GUARDA.**
  // *Cada uma passa no contraste 4,5:1 da WCAG - a mesma regra que o
  // `normalizeThemePreferences` aplica.* **Uma amostra que o app recusaria seria
  // um defeito novo:** *a pessoa clica, e recebe "cor muito escura".*
  //
  // > *As doze saem de `sondas/verificar-a-paleta-das-amostras.py`, que confere
  // > cada uma contra a formula do proprio app - e ela mesma se testa contra as
  // > tres cores que o app ja usa, que eu sei que passam.*
  //
  // E o contrato com o resto do app NAO muda: **o `<input>` continua com o mesmo
  // `id` e o mesmo `change`** - *so o `type` deixou de ser `color`.*
  const AMOSTRAS = [
    // verdes
    '#1ED760', '#3CF08A', '#8CF7B8',
    // azuis
    '#66B3FF', '#8ECBFF', '#4D9AE8',
    // quentes
    '#F5BD4F', '#FFD98A', '#FF9E6B',
    // rosas
    '#FF8FC7', '#FFB3D9', '#F56BA8',
  ];
  const caixaDeAmostras = byId('appearance-custom-swatches');
  // **A GUARDA DO AMBIENTE DE TESTE.** *Os testes rodam num `document` FALSO, e
  // ele **nao tem** `createElement`.* **O navegador tem.**
  //
  // *Sem esta guarda, o modulo estoura no `setupQoL` e derruba seis testes - e a
  // mensagem e `document.createElement is not a function`, que aponta para o
  // mock e nao para o defeito real.*
  //
  // > *E o mesmo erro da `entradaComDataValida`: **o mock tem menos API que o
  // > navegador**, e o codigo que so roda num deles quebra no outro.*
  //
  // **Com a guarda, a ausencia de um DOM utilizavel nao desenha as amostras e
  // segue** - *que e o certo: sem DOM, nao ha o que desenhar.*
  //
  // ---------------------------------------------------------------------------
  // E A GUARDA PERGUNTA PELO OBJETO, E NAO PELA FUNCAO
  // ---------------------------------------------------------------------------
  // *A primeira versao perguntava `typeof document.createElement === 'function'`
  // - e no mock do teste **a funcao existe e devolve `undefined`**.*
  //
  // **Entao a guarda passava, e o `b.dataset` estourava na linha seguinte:**
  //
  //     TypeError: Cannot set properties of undefined (setting 'cor')
  //         em qol-ui.mjs, dentro do `AMOSTRAS.map`
  //
  // > *"A funcao existe?" nao e "ela devolve um elemento?".* **A pergunta certa
  // > e sobre o RESULTADO** - *e e a terceira vez nesta sessao que eu pergunto
  // > "existe?" quando a pergunta era "funciona?".*
  function criarElemento(tag) {
    try {
      const el = document?.createElement?.(tag);
      // **so devolve se der para USAR** - *e o `dataset` e o que as amostras
      // precisam de verdade.*
      return el && el.dataset && typeof el.setAttribute === 'function' ? el : null;
    } catch { return null; }
  }
  if (caixaDeAmostras && typeof caixaDeAmostras.replaceChildren === 'function') {
    const vistos = new Set();
    const listaAmostras = [
      ...PALETAS_PEDRAO.map((p) => ({ cor: p.cor, nome: p.nome })),
      ...AMOSTRAS.map((cor) => ({ cor, nome: cor })),
    ].filter(({ cor }) => {
      const k = cor.toUpperCase();
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
    const amostras = listaAmostras.map(({ cor, nome }) => {
      const b = criarElemento('button');
      if (!b) return null;
      b.type = 'button';
      b.className = 'cor-amostra paleta-swatch';
      b.dataset.cor = cor;
      const ratio = razaoDeContraste(cor, '#0A0C10');
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', `${nome} (${cor}, contraste ${ratio.toFixed(1)}:1)`);
      b.title = `${nome} · ${cor} · WCAG ${ratio.toFixed(1)}:1`;
      b.style?.setProperty('--cor', cor);
      b.style?.setProperty('--swatch-cor', cor);
      b.addEventListener?.('click', () => {
        if (accent) accent.value = 'custom';
        if (custom) {
          custom.value = cor;
          custom.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      return b;
    }).filter(Boolean);
    if (amostras.length) caixaDeAmostras.replaceChildren(...amostras);
  }
  // =========================================================================
  // **E o quadrado que mostra a cor que esta no campo** - *e que a ABRE*
  // =========================================================================
  // ***O operador apontou-o com o dedo, num print:***
  //
  // > ***"nao da para escolher cores personalizadas, uma boa seria se ao clicar
  // > dentro do quadradinho da cor que esta selecionada podesse abrir a guia e
  // > poder passar pelo espectro de cores para selecioar uma personalizada"***
  //
  // ***E ele esta certo — e o defeito era este:*** *o quadrado era um `<span
  // *aria-hidden="true">`, ou seja **um desenho sem papel nenhum**.*
  //
  // > ### ***"O quadrado PARECE um botao de cor. E um desenho que nao abre nada
  // > e uma promessa quebrada."***
  //
  // -------------------------------------------------------------------------
  // A CORRECCAO — o desenho fica, e ganha um `<input type="color">` atras
  // -------------------------------------------------------------------------
  // ***O `<input type="color">` do Chromium tem o ESPECTRO*** *(a roda de cores,
  // *o conta-gotas, e os tons recentes)*, **e eu tinha-o desligado:**
  //
  //     "Antes daqui havia `<input type="color">`. O controle NATIVO do
  //      Chromium: um retangulo chapado, com `appearance: auto`, que desenha a
  //      caixa do sistema por cima de qualquer CSS."
  //
  // ***E o problema nao era o `color` — era ele estar A VISTA.***
  // *O CSS nosso nao vencia o `appearance: auto` dele.*

  // **Entao agora sao DOIS elementos, e cada um faz o que sabe:**
  //
  //     o `<button class="cor-atual">`  ... e o DESENHO, e o alvo do clique
  //     o `<input type="color">`         ... esta escondido, e traz o ESPECTRO
  //
  // > ***"Nao se escolhe entre o desenho nosso e o espectro deles: *poe-se um
  // > por cima do outro, e cada um no seu papel."***
  let amostraAtual = criarElemento('button');
  if (amostraAtual) {
    amostraAtual.type = 'button';
    amostraAtual.className = 'cor-atual';
    // **E ele ABRE algo, logo e um controlo** - *e tem de ser anunciado.*
    // *O `aria-hidden` do `<span>` sai: ele escondia do leitor de ecra a unica
    // *forma de escolher uma cor que nao estivesse nas doze.*
    amostraAtual.setAttribute('aria-label', 'Abrir o espectro de cores');
    amostraAtual.title = 'Abrir o espectro de cores';
    if (typeof custom?.before === 'function') custom.before(amostraAtual);
    else amostraAtual = null;
  }

  /** **O `color` escondido** — *e ele que tem o espectro.* */
  let espectro = criarElemento('input');
  if (espectro && amostraAtual) {
    espectro.type = 'color';
    espectro.className = 'cor-espectro';
    espectro.setAttribute('aria-label', 'Escolher a cor no espectro');
    // **Escondido do olho, e nao do teclado** - *ver o `.cor-espectro` no CSS.*
    if (typeof amostraAtual.after === 'function') amostraAtual.after(espectro);
    else espectro = null;
  }

  // -------------------------------------------------------------------------
  // E O CAMINHO E **O MESMO QUE AS AMOSTRAS JA USAM**
  // -------------------------------------------------------------------------
  // ***O `L91` das doze bolas faz exactamente isto:***
  //
  //     custom.value = cor;
  //     custom.dispatchEvent(new Event('change', { bubbles: true }));
  //
  // ***E o espectro usa as MESMAS duas linhas.*** *Nao ha caminho novo, nao ha
  // *estado novo, e a validacao de contraste que ja existe continua a mandar.*
  //
  // > ***"Um controlo novo que escreve pelo caminho antigo nao e um risco:
  // > e a mesma escrita, com outro gesto."***
  // -------------------------------------------------------------------------
  if (espectro) {
    amostraAtual?.addEventListener?.('click', () => {
      // **O espectro nasce com a cor atual**, para o dialogo abrir no tom certo.
      espectro.value = /^#[0-9a-f]{6}$/i.test(customAccent) ? customAccent : '#abcdef';
      // =====================================================================
      // ***E AQUI ESTAVA O DEFEITO QUE FALTAVA***
      // =====================================================================
      // **MEDIDO em 22/10/2026, com o `showPicker` espiado:**
      //
      //     {"cliquesNoEspectro":1, "espectroAbriu":**false**}
      //     instrumentado: showPicker=**function**      <<< ELE EXISTE
      //
      // > ***O `click()` num `<input type="color">` **nao abre o dialogo**.***
      // > *So o `showPicker()` abre.*
      //
      // ### ***"O `showPicker()` existe, e eu usei o `click()`. *E a diferenca
      // ### entre a funcao existir e o dialogo abrir."***
      //
      // ***O `click()` fica como recurso:*** *navegadores sem `showPicker`
      // *(e o proprio Chromium antigo) ainda abrem, so que de forma menos
      // *previsivel.*
      //
      // > ***E o `showPicker` pode LANÇAR*** — *"NotAllowedError: must be
      // > handling a user gesture"*, se o clique nao contar como gesto.
      // > *Por isso o `try`, e nao um `if`.*
      // =====================================================================
      try {
        if (typeof espectro.showPicker === 'function') espectro.showPicker();
        else espectro.click();
      } catch {
        // **Se o gesto nao for aceite, o `click()` e a segunda via.**
        try { espectro.click(); } catch { /* e se nem isso, fica o campo de texto */ }
      }
    });
    espectro.addEventListener?.('input', () => {
      // **O `input` dispara a cada arrasto** - *e a cor acompanha, ao vivo.*
      custom.value = espectro.value.toUpperCase();
      custom.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function refletirAmostras() {
    for (const b of caixaDeAmostras?.children ?? []) {
      b.setAttribute?.('aria-pressed', String(b.dataset?.cor === customAccent));
    }
    amostraAtual?.style?.setProperty('--cor-atual',
      /^#[0-9a-f]{6}$/i.test(customAccent) ? customAccent : '#abcdef');
    // **E o espectro acompanha**, para o proximo clique abrir no tom certo.
    if (espectro && /^#[0-9a-f]{6}$/i.test(customAccent)) espectro.value = customAccent;
  }
  let preferences = loadThemePreferences(localStorage);
  let customAccent = preferences.accent.startsWith('#') ? preferences.accent : '#ABCDEF';
  function reflectPreferences() {
    theme.value = preferences.theme;
    accent.value = ['green', 'blue', 'amber'].includes(preferences.accent) ? preferences.accent : 'custom';
    density.value = preferences.density;
    customGroup.hidden = accent.value !== 'custom';
    custom.value = customAccent;
    custom.removeAttribute('aria-invalid');
    refletirAmostras();
    customStatus.textContent = `${customAccent} · Contraste adequado para os botões. Cores escuras não serão aplicadas.`;
  }
  reflectPreferences();
  function persistAppearance(nextAccent) {
    preferences = applyThemePreferences({ theme: theme.value, accent: nextAccent, density: density.value }, document);
    reflectPreferences();
    if (!saveThemePreferences(localStorage, preferences)) notify('A aparência foi aplicada, mas este navegador não permitiu salvar a preferência.', true);
  }
  for (const field of [theme, accent, density]) field.addEventListener('change', () => {
    persistAppearance(accent.value === 'custom' ? customAccent : accent.value);
  });
  custom.addEventListener('change', () => {
    const candidate = custom.value.toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(candidate) || normalizeThemePreferences({ accent: candidate }).accent !== candidate) {
      custom.setAttribute('aria-invalid', 'true');
      customStatus.textContent = 'Cor muito escura ou inválida. Escolha uma cor mais clara: contraste mínimo de 4,5:1 com texto preto. A cor anterior foi mantida.';
      return;
    }
    customAccent = candidate;
    persistAppearance(customAccent);
  });
  // =========================================================================
  // O `(9)` DO OPERADOR — «voltar as configuracoes padrao DE VISUAL»
  // =========================================================================
  // ***As palavras dele:***
  //
  //     "nas preferencias adicionar botao para voltar para configuraçoes padroes
  //      de visual"
  //
  // -------------------------------------------------------------------------
  // E ELE EXISTE, E FUNCIONA — e eu medi-o antes de mexer
  // -------------------------------------------------------------------------
  // **Com `sondas/o-botao-de-voltar-ao-padrao.py`, em 22/10/2026:***
  //
  //     ANTES ... tema wine · destaque custom · densidade compact
  //     CLIQUE no `#appearance-reset`
  //     DEPOIS .. tema ** dark ** · destaque ** green ** · densidade ** comfortable **
  //               e o guardado ficou ** {} **
  //
  // > ### ***"O botao repoe os TRES, e limpa a preferencia. *Logo o `(9)` nao e
  // > ### «falta um botao»."***
  //
  // -------------------------------------------------------------------------
  // MAS O DIALOGO TEM 23 CONTROLOS, E ELE TOCAVA EM 3
  // -------------------------------------------------------------------------
  // **Com `sondas/quanto-o-reset-cobre.py`:***
  //
  //     pref-disco ............... ** redondo **     <<< o modo do disco
  //     pref-eq-ligado ........... ** sim **         <<< o equalizador LIGADO
  //     pref-eq-estilo ........... ** normal **
  //     pref-eq-forma ............ ** barras **
  //     pref-eq-sensibilidade .... ** 1.2 **
  //
  //     e as chaves guardadas:
  //       roquetify:disco:v1 · roquetify:equalizador:v1
  //       roquetify:visualizador:v1 · roquetify:letra:v1     <<< ** quatro, e nenhuma limpa **
  //
  // > ### ***"E o operador disse «de visual» — *e o disco, o equalizador, o
  // > ### visualizador e a letra **sao** visual."***
  //
  // -------------------------------------------------------------------------
  // E A CORRECCAO E CURTA, PORQUE O TRABALHO JA ESTA FEITO
  // -------------------------------------------------------------------------
  // ***O `refletirDiscoEEqualizador()` (L309) le os dois pelo `globalThis` e
  // repinta os CINCO controlos.*** *Logo: limpar as chaves, e chama-lo.*
  //
  // ***E as chaves nao se escrevem de memoria — *procuram-se:***
  //
  //     app.js L429 ...................... CHAVE_DA_LETRA  = "roquetify:letra:v1"
  //     app.js L449 ...................... CHAVE_DO_DISCO  = "roquetify:disco:v1"
  //     equalizador.mjs L43 .............. CHAVE_EQ        = "roquetify:equalizador:v1"
  //     visualizador-preferencia.mjs L51 . CHAVE           = "roquetify:visualizador:v1"
  //
  // > ### ***"O `theme-bootstrap.js` fica como esta: *ele e do TEMA, e o nome e
  // > ### honesto. *Quem repoe o visual inteiro e o BOTAO."***
  // =========================================================================
  const CHAVES_VISUAIS = [
    "roquetify:letra:v1",
    "roquetify:disco:v1",
    "roquetify:equalizador:v1",
    "roquetify:visualizador:v1",
  ];
  byId('appearance-reset').addEventListener('click', () => {
    // **O tema, o destaque e a densidade** - *como sempre fez.*
    const saved = resetThemePreferences(localStorage, document);
    // **A limpeza das quatro chaves vem no FIM** - *porque o `definirODisco` grava.*
    let limpas = 0;
    preferences = loadThemePreferences();
    customAccent = '#ABCDEF';
    reflectPreferences();
    // =======================================================================
    // E O DISCO — que NAO se repoe so com a chave limpa
    // =======================================================================
    // **MEDIDO em 22/10/2026, com `sondas/o-reset-cobre-o-visual.py`:**
    //
    //     as quatro chaves ...... ** (limpa) · (limpa) · (limpa) · (limpa) **   OK
    //     eqForma ............... ** barras **   (voltou)                       OK
    //     eqSensibilidade ....... ** 2 **        (voltou)                       OK
    //     disco ................. ** quadrado **  <<< ** NAO voltou **
    //
    // -----------------------------------------------------------------------
    // E A CAUSA ESTA NUMA LINHA DO `app.js`
    // -----------------------------------------------------------------------
    //     L6848  globalThis.lerODisco = () => ({
    //     L6849    escolhido: ** modoDoDisco **,   <<< uma VARIAVEL DE MODULO
    //
    // > ### ***"O `lerODisco` le a variavel em MEMORIA, e nao o `localStorage`.
    // > ### *Logo limpar a chave nao muda o que ele devolve — *e o painel
    // > ### continua a mostrar o valor antigo."***
    //
    // ***E o padrao tem nome, no `app.js` L459:***
    //
    //     return MODOS_DO_DISCO.includes(salvo) ? salvo : ** "capa" **;
    //
    // -----------------------------------------------------------------------
    // E A CORRECCAO: `definirODisco`, que faz as tres coisas
    // -----------------------------------------------------------------------
    // ***O `globalThis.definirODisco` valida, muda a variavel, e APLICA.***
    // *E e o mesmo caminho que o botao do disco usa — *logo nao ha um segundo
    // caminho para divergir.*
    // =======================================================================
    try { globalThis.definirODisco?.('capa'); } catch { /* sem disco nesta tela. */ }
    // **E o disco e o equalizador voltam ao padrao** - *esta funcao le do
    // `globalThis` e repinta os CINCO controlos.*
    refletirDiscoEEqualizador();
    // =======================================================================
    // E A LIMPEZA VEM NO FIM — porque o `definirODisco` GRAVA
    // =======================================================================
    // **MEDIDO em 22/10/2026, e so apareceu porque eu medi as chaves DEPOIS de tudo:**
    //
    //     roquetify:equalizador:v1 .. ** (limpa) **
    //     roquetify:visualizador:v1 . ** (limpa) **
    //     roquetify:disco:v1 ........ ** presente **   <<< ** EU ESCREVI-O **
    //
    // > ### ***"A ordem estava errada: *eu limpava, e a seguir o `definirODisco`
    // > ### voltava a gravar a chave. *O `disco` ficava «presente» — e o reset
    // > ### devia deixa-lo LIMPO, como os outros."***
    //
    // ***E o caso so apareceu porque a medicao foi feita no FIM.*** *Se eu tivesse
    // medido a meio, nao o teria visto.*
    //
    // > ### ***"Uma ordem de operacoes errada nao da erro: *da um estado
    // > ### ligeiramente diferente — *e so se ve quando se mede o estado FINAL."***
    // =======================================================================
    for (const chave of CHAVES_VISUAIS) {
      try {
        if (localStorage.getItem(chave) !== null) limpas++;
        localStorage.removeItem(chave);
      } catch { /* storage bloqueado: o botao segue e diz o que conseguiu. */ }
    }
    // =======================================================================
    // E A GALERIA, QUE NAO SE REPINTAVA SOZINHA — *o `(4)` da nona lista*
    // =======================================================================
    // ***O operador escreveu:***
    //
    // > ### ***"ao clicar em restaurar para forma original … nao atualiza o
    // > ### nomezinho ali por exemplo preto *nao volta para o padrao continua
    // > ### preto* e a seleçao da cor tbm nao volta a oirignal"***
    //
    // **MEDIDO em 23/10/2026, com `sondas/o-reset-e-a-galeria.py`, com o tema
    // em `paper` e depois do clique:**
    //
    //     o `data-theme` ..... ** paper -> dark **   OK, o reset repoe
    //     o `localStorage` ... ** null **            OK, o reset limpa
    //     o `#tema-atual` .... «**Em uso: Escuro**»   <<< ** e o tema era `paper` **
    //     a peca acesa ....... ** `dark` **           <<< ** a peca errada **
    //
    // > ### ***"O reset repunha o TEMA e limpava a CHAVE — *e deixava a
    // > ### GALERIA a dizer outro nome."***
    // > ### ***"E o `pintar()` estava preso dentro do `montarAGaleriaDeTemas()`:
    // > ### *ninguem de fora o podia chamar."***
    //
    // ***E o meu erro `#75`:*** *a sonda media `data-theme` e `localStorage` —
    // *as duas coisas que funcionam* — *e por isso dizia «o reset esta bem».*
    // *Mas o que ele VE sao o **rotulo** e a **peca acesa**.*
    //
    // > ### ***"Medir o estado nao e medir o ecra. *O operador ve pixels, nao
    // > ### variaveis."***
    //
    // ***A correcao: chamar o repintar, no FIM, quando o tema ja esta posto.***
    // =======================================================================
    try { globalThis.repintarAGaleriaDeTemas?.(); } catch { /* sem galeria nesta tela. */ }
    notify(saved
      ? `Aparência padrão restaurada — e ${limpas} preferência(s) visual(is) também.`
      : 'Aparência restaurada somente nesta janela.');
  });

  // =========================================================================
  // O DISCO E O EQUALIZADOR — e a regra que me obrigou a escrever isto
  // =========================================================================
  // ***O operador procurou-os nas PREFERENCIAS, e nao os achou:***
  //
  // > ***"NAO ESTOU VENDO A OPCAO DE ESCOLHER GIRAR OU DESGIRAR O DISCO E O
  // > EQUALIZADOR TBM NAO TA LA"***
  //
  // ***E os dois JA EXISTIAM*** — *mas so na vitrine.*
  //
  // > ### ***"Se o utilizador procura no sitio logico e nao encontra, nao existe."***
  //
  // -------------------------------------------------------------------------
  // E ESTES CONTROLES NAO ESCREVEM NO `localStorage`
  // -------------------------------------------------------------------------
  // ***Eles PEDEM ao `app.js`, e o `app.js` escreve.***
  //
  //     lerODisco() / definirODisco(modo)
  //     lerOEqualizador() / definirOEqualizador(mudanca)
  //
  // > ***Porque o `modoDoDisco` e o `visualizadorEstado` sao variaveis DE
  // > MODULO.*** *Escrever o `localStorage` por fora deixaria a variavel em
  // > memoria com o valor antigo — *e o proximo clique no dock saltaria para o
  // > modo errado.*
  // >
  // > ***"Dois escritores para o mesmo estado e uma divergencia a espera de
  // > acontecer."***
  //
  // ***E se o `app.js` nao tiver as funcoes*** *(uma versao antiga, ou um
  // *teste isolado)*, **o painel esconde-se** — *em vez de mostrar controlos
  // *que nao fazem nada.*
  // =========================================================================
  const prefDisco = byId('pref-disco');
  const prefDiscoNota = byId('pref-disco-nota');
  const prefEqLigado = byId('pref-eq-ligado');
  const prefEqCampos = byId('pref-eq-campos');
  const prefEqEstilo = byId('pref-eq-estilo');
  const prefEqForma = byId('pref-eq-forma');
  // ***E o `#1386`: *o MODO — *a mesma leitura, *e o painel agora vive na vitrine.***
  const prefEqModo = byId('pref-eq-modo');
  const prefEqCorte = byId('pref-eq-corte');
  // 2026-10-27 — a nota que explica por que o modo fica inativo no anel.
  // O TEXTO vive no `index.html`; aqui so' se mostra ou esconde.
  const prefEqModoNota = byId('pref-eq-modo-nota');
  const prefEqSensibilidade = byId('pref-eq-sensibilidade');
  const prefEqValor = byId('pref-eq-sensibilidade-valor');
  const prefBloco = byId('pref-disco-e-eq');
  // ***E o `#1386`: *o painel da VITRINE, e o botao que o abre.***
  const vtrVisualPainel = byId('vtr-visual-painel');
  const vtrVisualAjustes = byId('vtr-visual-ajustes');

  const temODisco = typeof globalThis.lerODisco === 'function'
    && typeof globalThis.definirODisco === 'function';
  const temOEqualizador = typeof globalThis.lerOEqualizador === 'function'
    && typeof globalThis.definirOEqualizador === 'function';
  // ***E o `§12.6`: *os presets precisam das duas portas, e da lista.***
  const temOsPresets = typeof globalThis.definirOPreset === 'function'
    && typeof globalThis.lerOPreset === 'function';
  const prefEqPresets = byId('pref-eq-presets');

  // =========================================================================
  // ***§12.6 — OS BOTOES DOS PRESETS, CONSTRUIDOS UMA VEZ SO'***
  // =========================================================================
  // ***E eles nascem AQUI, e nao no `index.html`, por uma razao concreta:***
  // *a lista dos nomes e os rotulos vivem no `visualizador-preferencia.mjs`,
  // junto dos valores que eles escrevem.*
  //
  // > ### ***"Escrever os quatro `<button>` a mao no HTML era voltar a ter***
  // > ### ***a mesma lista em dois sitios — *e o dia em que um nome mudasse,***
  // > ### ***o painel chamava-lhe «Suave» e o modulo nao conhecia ninguem.***"***
  //
  // *E' o mesmo defeito que a gama do slider tinha (`L509`), e a cura e' a
  // mesma: **uma fonte, e e' a que aplica.**
  //
  // ***A construcao e' `replaceChildren` num `DocumentFragment`*** *— *quatro
  // nos' de uma vez, e nao quatro `appendChild` com quatro repinturas.*
  // =========================================================================
  const BOTOES_DE_PRESET = new Map();
  if (temOsPresets && prefEqPresets) {
    const fragmento = document.createDocumentFragment();
    for (const nome of (globalThis.NOMES_DE_PRESET_DO_VISUALIZADOR
                         ?? globalThis.lerOPreset?.nomes ?? [])) {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'pref-preset';
      botao.dataset.preset = nome;
      botao.setAttribute('role', 'radio');
      botao.setAttribute('aria-checked', 'false');
      // *O rotulo sai do mapa — *`bass-boosted` nao se mostra com hifen.*
      const rotulos = globalThis.ROTULO_DO_PRESET_DO_VISUALIZADOR || {};
      botao.textContent = rotulos[nome] ?? nome;
      fragmento.appendChild(botao);
      BOTOES_DE_PRESET.set(nome, botao);
    }
    // ***E o «Personalizado» fecha o grupo*** *— *e nao e' um preset: e' o que
    // se mostra quando **nenhum** bate certo.* *Ele nunca se clica, e por isso
    // nao tem manipulador — *so' o estado `aria-checked`.*
    const personalizado = document.createElement('span');
    personalizado.className = 'pref-preset pref-preset-personalizado';
    personalizado.id = 'pref-eq-preset-personalizado';
    personalizado.textContent = 'Personalizado';
    personalizado.setAttribute('role', 'radio');
    personalizado.setAttribute('aria-checked', 'false');
    personalizado.setAttribute('aria-disabled', 'true');
    fragmento.appendChild(personalizado);
    prefEqPresets.replaceChildren(fragmento);
  }

  /** **Pinta o preset marcado** — *e o «Personalizado» quando nenhum bate.* */
  function refletirOPreset(e) {
    if (!prefEqPresets) return;
    const atual = e?.presetAtual ?? null;
    for (const [nome, botao] of BOTOES_DE_PRESET) {
      const marcado = nome === atual;
      botao.setAttribute('aria-checked', marcado ? 'true' : 'false');
      // *E a classe, porque o `aria-checked` sozinho nao desenha nada.*
      botao.classList.toggle('pref-preset-ativo', marcado);
    }
    const personalizado = document.getElementById('pref-eq-preset-personalizado');
    const sozinho = atual === null;
    personalizado?.setAttribute('aria-checked', sozinho ? 'true' : 'false');
    personalizado?.classList.toggle('pref-preset-ativo', sozinho);
  }

  /** **Pinta o painel com o que o app diz** — *e nao com o que ele guardou.* */
  function refletirDiscoEEqualizador() {
    if (prefBloco && !temODisco && !temOEqualizador) {
      prefBloco.hidden = true;
      return;
    }
    if (temODisco) {
      const d = globalThis.lerODisco();
      if (prefDisco) prefDisco.value = d.escolhido;
      // =====================================================================
      // ***E A NOTA QUE DIZ A VERDADE***
      // =====================================================================
      // **MEDIDO em 22/10/2026, na pagina:**
      //
      //     lerODisco() -> {"escolhido":"quadrado","efetivo":"redondo","forcado":true}
      //
      // > ***O equalizador no estilo `circular` OBRIGA o disco a ser redondo.***
      // >
      // > ### ***"Mostrar «quadrado» enquanto a tela mostra redondo seria o
      // > painel a mentir."***
      // =====================================================================
      if (prefDiscoNota) {
        prefDiscoNota.textContent = d.forcado
          ? `O equalizador está no estilo Circular, que exige a capa redonda — `
            + `por isso o disco está «${d.efetivo}» agora. Ao desligar o `
            + `equalizador, ele volta a «${d.escolhido}».`
          : '';
      }
    }
    if (temOEqualizador) {
      const e = globalThis.lerOEqualizador();
      if (prefEqLigado) prefEqLigado.checked = e.ligado === true;
      if (prefEqEstilo) prefEqEstilo.value = e.estilo;
      if (prefEqForma) prefEqForma.value = e.forma;
      // ***E o `#1386`: *o `modo` — *e o `?? 'espelhado'` cobre o que ainda
      // *nao tem o campo (uma preferencia gravada antes desta ronda).***
      if (prefEqModo) prefEqModo.value = e.modo ?? 'espelhado';

      // ***O CORTE DA CAPA*** — *`serra` ou `liso`.*
      // *E' o sexto campo independente da preferencia (nao e derivado de
      // nenhum outro, como o `estilo`).*
      // *O `?? 'serra'` cobre a preferencia gravada antes desta opcao existir —
      // **quem ja' usava a app nao ve' o desenho mudar sozinho.***
      if (prefEqCorte) prefEqCorte.value = e.corte ?? 'serra';

      // =====================================================================
      // 2026-10-27 — ***O MODO NAO SE APLICA A NENHUM ANEL***
      // =====================================================================
      // *A primeira regra era `e.estilo === 'circular'`.* **MEDIDO depois, com
      // `sondas/porque-o-anel-ignora-o-modo.mjs`, que le' o raio de tinta em
      // cada um de 360 angulos:**
      //
      //     canvas 480 · meio ~220
      //
      //     `curva|onda|espelhado` ... raio 204,92 .. 234,79  (amplitude 29,87)
      //     `curva|onda|continuo` .... raio 205,23 .. 236,76  (amplitude 31,53)
      //     maior diferenca ponto a ponto ..................... ** 3,77 px **
      //
      // > ### ***"3,77 px num raio de 220: *a formula difere, o desenho nao."***
      //
      // *A causa e' a mesma do `circular`:* **num anel nao ha' «chao» nem
      // «tecto» — ha' um raio.** *O `topo` (`raioCanvas − 8` = `232`) fica a
      // `2 px` do `meio + amp` (`234`) — *logo as duas formulas percorrem a
      // mesma faixa, com `3,77 px` de desvio no maximo.*
      //
      // ***A regra passa a ser: o estilo e' `circular`, OU a forma e' `onda`
      // com o estilo `curva`.*** *Em ambos o modo nao tem onde acontecer.*
      //
      // *E o terceiro caso — `normal` + `onda` — **funciona** e fica de fora:*
      // *ali a onda vive num painel retangular, e o `continuo` desce ao chao.*
      // =====================================================================
      const anelNaoTemModo = e.estilo === 'circular'
        || (e.estilo === 'curva' && e.forma === 'onda');
      // =====================================================================
      // 2026-10-27 — ***O `curva` NAO TEM `barras`, E O CAMPO DIZ-O***
      // =====================================================================
      // *O operador:*
      //
      // > ### ***"como nao deu para fazer nada bom com as barras e curvas, tire
      // > ### essa opcao"***
      //
      // *E ele tem razao por uma razao MEDIDA: o `curva|barras` ficou como
      // estava (duas montanhas com o vale tapado pela capa — `31,3 %` de tinta
      // escondida), *e as duas tentativas de o melhorar foram revertidas: o arco
      // nao tinha espaco e a membrana ficava igual ao `onda`.*
      //
      // ***Logo o campo `Forma` fica INACTIVO no `curva`, e mostra `Onda`.***
      // *Nao se apaga a opcao do `<select>`, porque o `normal` precisa dela —
      // *mas no `curva` ela nao decide nada, e deixá-la clicavel seria mentir.*
      // =====================================================================
      const curvaSoTemOnda = e.estilo === 'curva';
      if (prefEqForma) {
        prefEqForma.disabled = curvaSoTemOnda;
        if (curvaSoTemOnda) {
          prefEqForma.value = 'onda';
          // *E a PREFERENCIA tambem — *nao basta o campo mostrar:*
          // *a medicao do app deu estilo=curva, forma=barras, e o desenho
          // era a curva horizontal, que nao cabe num canvas de 300x150.*
          if (e.forma !== 'onda') {
            globalThis.definirOEqualizador({ forma: 'onda' });
          }
        }
        // *diagnostico: fica no DOM o que esta funcao LEU, para a sonda poder
        // comparar com o que a preferencia diz. E' barato e nao muda nada.*
        prefEqForma.dataset.estiloLido = String(e.estilo);
        prefEqForma.dataset.inactivoLido = String(curvaSoTemOnda);
        const campoDaForma = prefEqForma.closest('label');
        if (campoDaForma) {
          campoDaForma.classList.toggle('pref-campo-inativo', curvaSoTemOnda);
        }
      }
      if (prefEqModo) {
        prefEqModo.disabled = anelNaoTemModo;
        // `aria-disabled` para quem le' a tela: o `<select disabled>` ja' e'
        // suficiente, mas o rotulo do campo continua visivel.
        const campoDoModo = prefEqModo.closest('.pref-eq-modo-campo');
        if (campoDoModo) {
          campoDoModo.classList.toggle('pref-campo-inativo', anelNaoTemModo);
        }
      }
      if (prefEqModoNota) {
        prefEqModoNota.hidden = !anelNaoTemModo;
      }

      // =====================================================================
      // 2026-10-26 — ***A GAMA DO SLIDER PASSA A VIR DO MODULO QUE A APLICA***
      // =====================================================================
      // ***O defeito, MEDIDO:*** *o `index.html` declarava `min="0.4"
      // max="2.4"`; o `prenderSensibilidade` prendia entre `0.5` e `2.0`.*
      //
      // *O slider andava, e nos extremos **nada mudava** — *e o `step="0.1"`
      // sobre uma base de `0.4` punha o polegar a mentir sobre o numero que
      // mostrava.*
      //
      // > ### ***"Dois sitios a saber a mesma coisa e' um deles a mentir.***
      // > ### *Aqui mentiam os dois: o HTML dizia `2,4` e o modulo aplicava `2`."***
      //
      // *Agora e' so' um.* *O `lerOEqualizador()` entrega a gama — *a mesma
      // constante que o `prenderSensibilidade` usa* — e o painel so' a escreve.
      // =====================================================================
      const gama = e.gamaDaSensibilidade;
      if (gama && prefEqSensibilidade) {
        prefEqSensibilidade.min = String(gama.min);
        prefEqSensibilidade.max = String(gama.max);
        prefEqSensibilidade.step = String(gama.step);
      }

      if (prefEqSensibilidade) prefEqSensibilidade.value = String(e.sensibilidade);
      if (prefEqValor) prefEqValor.textContent = `${Math.round(e.sensibilidade * 100)}%`;

      // =====================================================================
      // 2026-10-26 — ***O `modo` SO' VALE NA `curva` — *e o CSS JA' O ESCONDE***
      // =====================================================================
      // ***O §8 do plano pede:*** *«Modo `Continuo`/`Espelhado` so' e'
      // relevante quando `Estilo = Curva`; **ocultar ou desabilitar** nos
      // demais estilos.»*
      //
      // ***E eu escrevi aqui uma guarda de `disabled` — *e apaguei-a.***
      // *Porque ela era **redundante E contraditoria**:* *a regra ja' existe
      // no CSS, e e' uma so' —*
      //
      //     `styles.css:10878`
      //     body:not([data-estilo-visual="curva"]) .pref-eq-modo-campo {
      //       display: none; }
      //
      // *E o `data-estilo-visual` e' escrito pelo `app.js:9730`, *do MESMO
      // estado que eu estava a ler aqui.*
      //
      // > ### ***"Duas guardas para a mesma regra nao somam certeza:***
      // > ### ***somam um sitio onde elas podem discordar."***
      //
      // ***E o `display: none` e' a escolha CERTA, e nao a minha:*** *ele tira
      // o campo do fluxo de tabulacao — *que e' o comportamento correcto para
      // um controle que nao se aplica.* *Um `disabled` mantem-no focavel em
      // alguns leitores de ecra, *a anunciar uma coisa que nao existe.*
      //
      // ***E os valores NAO se perdem:*** *a preferencia continua gravada, *e
      // ao voltar a `curva` o campo reaparece com o que estava escolhido.*
      // =====================================================================

      // ***E os tres campos so fazem sentido com o equalizador LIGADO.***
      if (prefEqCampos) prefEqCampos.hidden = e.ligado !== true;
      // ***§12.6: *e o preset, que o modulo DERIVA dos cinco campos acima.***
      refletirOPreset(e);
    }
  }

  if (temODisco && prefDisco) {
    prefDisco.addEventListener('change', () => {
      globalThis.definirODisco(prefDisco.value);
      // **E rele**, porque o `efetivo` pode nao ser o que se escolheu.
      refletirDiscoEEqualizador();
    });
  }
  // =========================================================================
  // O `#1386` — *e o botao «Ajustar» abre o painel da vitrine*
  // =========================================================================
  // ***E foi ele que o pediu:*** *«essas configuraçoes de disco e equalizador
  // eu queria dentro de quando abrisse a vitrine e nao la em preferencias».*
  //
  // ***E o padrao e o que o ficheiro **ja tem** (`index.html` L683):***
  // *«todos delegam ao botao do dock» — *um dono do estado, *e os outros
  // **delegam**. *E aqui nao ha estado novo nenhum: *o painel **e** o mesmo
  // estado, *por outros `id`… *
  //
  // > ### ***"Nao: *pelos **mesmos** `id` — *o `#1388` mudou-os de **sitio**,
  // > ### e nao de **nome** — *e e por isso que estes manipuladores
  // > ### continuam a valer, *sem uma linha nova."***
  //
  // ***E o `aria-expanded` diz, em voz alta, se o painel esta aberto*** *— *e e
  // o `#1094` a valer: *um botao que abre algo tem de dizer o **estado**.*
  // =========================================================================
  if (vtrVisualPainel && vtrVisualAjustes) {
    const pintarOPainel = () => {
      const aberto = vtrVisualAjustes.hidden === false;
      vtrVisualPainel.setAttribute('aria-expanded', aberto ? 'true' : 'false');
      vtrVisualPainel.setAttribute('aria-pressed', aberto ? 'true' : 'false');
    };
    vtrVisualPainel.addEventListener('click', () => {
      vtrVisualAjustes.hidden = !vtrVisualAjustes.hidden;
      pintarOPainel();
      // ***E abre-se com o que o app diz** *— *e nao com o que ficou no DOM.*
      refletirDiscoEEqualizador();
    });
    pintarOPainel();
  }
  if (temOEqualizador) {
    prefEqLigado?.addEventListener('change', () => {
      globalThis.definirOEqualizador({ ligado: prefEqLigado.checked });
      refletirDiscoEEqualizador();
    });
    prefEqEstilo?.addEventListener('change', () => {
      globalThis.definirOEqualizador({ estilo: prefEqEstilo.value });
      refletirDiscoEEqualizador();
    });
    // =====================================================================
    // O `#1536` — *e este era o UNICO `change` sem o `refletir`*
    // =====================================================================
    // ***MEDIDO na ronda 132, com o botao da vitrine e o `select` lidos ao
    // mesmo tempo:***
    //
    //     `#vtr-visual-forma` (o botao) ..... ** `"Barras"` **
    //     `#pref-eq-forma`   (o `<select>`) . ** `"onda"` **   <<< ** divergem **
    //
    // > ### ***"E o `#1536`: *nao sao «dois escritores» — *e **um** `change`
    // > ### que ficou **sem o `refletir`**, *e o `prefEqForma` e o unico."***
    //
    // > ### ***"E o `#1537`: *e a consequencia e a medida: *o botao muda o
    // > ### estado *e o `select` **nao se repinta** — *e fica a **mentir**
    // > ### (`#203`)."***
    //
    // ***E os irmaos ja o faziam*** *— *o `estilo`, *o `modo` *e o `ligado`
    // chamam todos o `refletirDiscoEEqualizador()`.* *Este faltava.*
    // =====================================================================
    prefEqForma?.addEventListener('change', () => {
      globalThis.definirOEqualizador({ forma: prefEqForma.value });
      refletirDiscoEEqualizador();
    });
    // ***E o `#1386`: *o MODO, com o mesmo molde dos irmaos.***
    // *O `corte` avisa pela mesma porta que os outros campos.*
  prefEqCorte?.addEventListener('change', () => {
    globalThis.definirOEqualizador({ corte: prefEqCorte.value });
  });

  prefEqModo?.addEventListener('change', () => {
      globalThis.definirOEqualizador({ modo: prefEqModo.value });
      refletirDiscoEEqualizador();
    });
    // **A sensibilidade e um `range`** - *e o `input` dispara a cada arrasto.*
    prefEqSensibilidade?.addEventListener('input', () => {
      globalThis.definirOEqualizador({ sensibilidade: Number(prefEqSensibilidade.value) });
      if (prefEqValor) prefEqValor.textContent = `${Math.round(Number(prefEqSensibilidade.value) * 100)}%`;
      // =====================================================================
      // ***§12.6 — E AQUI E' QUE O «Personalizado» APARECE***
      // =====================================================================
      // ***O `input` do slider nao chamava o `refletir`, e isso era um defeito
      // `#1536` a espera de acontecer:*** *arrastar o polegar tirava o estado do
      // preset, e o botao do preset ficava **marcado** — *a dizer «Suave» a
      // quem ja' tinha mexido na sensibilidade.*
      //
      // > ### ***"O valor mostrado era o unico que se repintava. *Todos os***
      // > ### ***outros quatro controles ficavam a mentir."***
      //
      // *E a correccao e' a mesma dos cinco irmaos: **chamar o `refletir`.***
      // =====================================================================
      refletirDiscoEEqualizador();
    });
    // ***E os presets — *um ouvinte so', no pai, e nao quatro no filhos.***
    // *O `dataset.preset` diz qual foi; o `<span>` do «Personalizado» nao tem
    // `data-preset`, e por isso cai fora sozinho, sem precisar de guarda.*
    prefEqPresets?.addEventListener('click', (evento) => {
      const botao = evento.target.closest('[data-preset]');
      if (!botao) return;
      globalThis.definirOPreset(botao.dataset.preset);
      refletirDiscoEEqualizador();
    });
  }
  refletirDiscoEEqualizador();

  // =========================================================================
  // O PRESET DE VISUAL — exportar e importar
  // =========================================================================
  // O que ja existia: quatro temas, tres destaques, cor personalizada e duas
  // densidades, tudo validado no `normalizeThemePreferences`.
  //
  // **O que faltava era um ARQUIVO.**
  //
  // > *Um visual que nao sai do computador de quem fez nao e um visual
  // > compartilhavel: e uma preferencia.*
  //
  // ---------------------------------------------------------------------------
  // E A GUARDA QUE DEFINE O FORMATO
  // ---------------------------------------------------------------------------
  // **Um preset nao carrega codigo.** O `lerPreset` recusa por NOME DE CHAVE —
  // `css`, `script`, `url` — e nunca interpreta o conteudo.
  //
  // *Um tema que carrega codigo nao e um tema: e um programa que se instala com
  // a aparencia.*
  const presetNome = byId('appearance-preset-name');
  const presetStatus = byId('appearance-preset-status');
  const presetFile = byId('appearance-preset-file');

  function porStatus(mensagem) {
    if (presetStatus) presetStatus.textContent = mensagem;
  }

  byId('appearance-preset-export').addEventListener('click', () => {
    try {
      // **O nome sugerido e o do campo, e cai para "Meu visual".** O arquivo e
      // indentado de proposito: e algo que alguem vai abrir e ler.
      const preset = montarPreset(preferences, { nome: presetNome.value }, normalizeThemePreferences);
      const blob = new Blob([serializarPreset(preset)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nomeDoArquivo(preset);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      porStatus(`Visual "${preset.nome}" exportado. Ele leva só tema, destaque e densidade.`);
    } catch (error) {
      porStatus(error.message || 'Não foi possível exportar o visual.');
    }
  });

  byId('appearance-preset-import').addEventListener('click', () => presetFile.click());
  presetFile.addEventListener('change', async () => {
    const arquivo = presetFile.files[0];
    if (!arquivo) return;
    try {
      const r = lerPreset(await arquivo.text(), normalizeThemePreferences);
      if (!r.ok) {
        porStatus(r.erro);
        return;
      }
      // =====================================================================
      // APLICAR PASSA PELO CAMINHO QUE JA EXISTE
      // =====================================================================
      // **Nao ha um segundo caminho de aplicacao.** O preset vira os mesmos
      // tres valores que os seletores produzem, e o `persistAppearance` faz o
      // resto — inclusive salvar e refletir na tela.
      //
      // *Um segundo caminho divergiria do primeiro na primeira mudanca de regra.*
      theme.value = r.preset.aparencia.theme;
      density.value = r.preset.aparencia.density;
      const cor = r.preset.aparencia.accent;
      if (['green', 'blue', 'amber'].includes(cor)) {
        accent.value = cor;
      } else {
        accent.value = 'custom';
        customAccent = cor;
      }
      persistAppearance(cor);
      presetNome.value = r.preset.nome;
      // **O aviso, e nao o erro:** um campo invalido foi trocado pelo padrao —
      // e o usuario precisa saber que o que ele ve nao e exatamente o que veio
      // no arquivo.
      porStatus(r.avisos.length
        ? `Visual "${r.preset.nome}" aplicado, com ajustes: ${r.avisos.join(' ')}`
        : `Visual "${r.preset.nome}" aplicado${r.preset.autor ? ` (de ${r.preset.autor})` : ''}.`);
    } catch (error) {
      porStatus(error.message || 'Não foi possível ler o arquivo.');
    } finally {
      // **Limpar o campo deixa o MESMO arquivo ser escolhido de novo.** Sem
      // isto, reimportar depois de corrigir o arquivo nao dispara `change`.
      presetFile.value = '';
    }
  });

  // =========================================================================
  // A GALERIA DE VISUAIS — o modelo do `spicetify/marketplace`
  // =========================================================================
  // **O modelo, e nao o catalogo.** O deles busca repositorios no GitHub e baixa
  // cada `manifest.json`. O nosso catalogo sao os visuais que VOCE guardou.
  //
  // > *Uma galeria que busca na internet e uma galeria que conta para quem a
  // > hospeda o que voce escolheu.*
  //
  // E o card tem as mesmas quatro coisas: **capa, nome, autor e tags.**
  //
  // **A capa e um DESENHO** — as cores do proprio tema. *Nenhuma imagem, nenhum
  // pedido de rede.*
  const galeriaDialog = byId('galeria-dialog');
  const galeriaProntos = byId('galeria-prontos');
  const galeriaMeus = byId('galeria-meus');
  const galeriaStatus = byId('galeria-status');
  const galeriaVazio = byId('galeria-vazio');

  /** Aplica um visual — **pelo caminho que ja existe.** */
  function aplicarVisual(preset) {
    theme.value = preset.aparencia.theme;
    density.value = preset.aparencia.density;
    const cor = preset.aparencia.accent;
    if (['green', 'blue', 'amber'].includes(cor)) {
      accent.value = cor;
    } else {
      accent.value = 'custom';
      customAccent = cor;
    }
    persistAppearance(cor);
    presetNome.value = preset.nome;
    galeriaStatus.textContent = `Visual "${preset.nome}" aplicado${preset.autor ? ` (de ${preset.autor})` : ''}.`;
  }

  /** Um card da galeria. */
  function cardDeVisual(preset, { removivel }) {
    const item = document.createElement('li');
    item.className = 'galeria-card';

    // A CAPA — desenhada, com as cores do tema deste visual.
    item.append(desenharCapa(preset.aparencia, document));

    const nome = document.createElement('strong');
    nome.className = 'galeria-nome';
    nome.textContent = preset.nome;
    item.append(nome);

    const autor = document.createElement('span');
    autor.className = 'galeria-autor';
    autor.textContent = preset.autor ? `por ${preset.autor}` : '';
    item.append(autor);

    // As TAGS — derivadas do visual, pelo mesmo caminho do preset exportado.
    const tags = Array.isArray(preset.tags) && preset.tags.length ? preset.tags : tagsDoVisual(preset.aparencia);
    if (tags.length) item.append(desenharTags(tags, document));

    if (preset.descricao) {
      const desc = document.createElement('p');
      desc.className = 'galeria-descricao';
      desc.textContent = preset.descricao;
      item.append(desc);
    }

    const acoes = document.createElement('div');
    acoes.className = 'dialog-actions';
    const aplicar = document.createElement('button');
    aplicar.type = 'button';
    aplicar.className = 'secondary-button';
    aplicar.textContent = 'Aplicar';
    // **A acao nomeia o visual, e nao so "Aplicar":** com varios cards, um leitor
    // de tela precisa ouvir QUAL deles.
    aplicar.setAttribute('aria-label', `Aplicar o visual ${preset.nome}`);
    aplicar.addEventListener('click', () => aplicarVisual(preset));
    acoes.append(aplicar);

    if (removivel) {
      const tirar = document.createElement('button');
      tirar.type = 'button';
      tirar.className = 'text-button';
      tirar.textContent = 'Apagar';
      tirar.setAttribute('aria-label', `Apagar o visual ${preset.nome}`);
      tirar.addEventListener('click', () => {
        const r = removerVisual(localStorage, preset.nome);
        galeriaStatus.textContent = r.ok
          ? `Visual "${preset.nome}" apagado.`
          : 'Não foi possível apagar — o armazenamento recusou.';
        desenharGaleria();
      });
      acoes.append(tirar);
    }
    item.append(acoes);
    return item;
  }

  function desenharGaleria() {
    const prontos = visuaisProntos(normalizeThemePreferences)
      .map((p) => ({ ...p, tags: tagsDoVisual(p.aparencia) }));
    galeriaProntos.replaceChildren(...prontos.map((p) => cardDeVisual(p, { removivel: false })));

    const meus = lerVisuais(localStorage);
    galeriaMeus.replaceChildren(...meus.map((p) => cardDeVisual(p, { removivel: true })));
    galeriaVazio.hidden = meus.length > 0;
  }

  byId('galeria-abrir').addEventListener('click', () => {
    desenharGaleria();
    galeriaStatus.textContent = 'Os visuais prontos do app e os que você guardou.';
    galeriaDialog.showModal();
  });
  byId('galeria-close').addEventListener('click', () => galeriaDialog.close());
  byId('galeria-fechar').addEventListener('click', () => galeriaDialog.close());

  byId('appearance-preset-guardar').addEventListener('click', () => {
    // **Guarda o visual ATUAL, com o nome do campo.** O nome e a identidade: guardar
    // o mesmo nome substitui, e nao duplica.
    const preset = montarPreset(preferences, { autor: 'Roquetify', nome: presetNome.value }, normalizeThemePreferences);
    preset.tags = tagsDoVisual(preset.aparencia);
    const r = guardarVisual(localStorage, preset);
    if (!r.ok) {
      porStatus('Não foi possível guardar — o armazenamento do navegador recusou.');
      return;
    }
    porStatus(r.substituiu
      ? `O visual "${preset.nome}" foi atualizado na galeria.`
      : `Visual "${preset.nome}" guardado na galeria.`);
  });

  const dialog = byId('playlist-import-dialog'), input = byId('playlist-import-input'), file = byId('playlist-import-file');
  const status = byId('playlist-import-status'), preview = byId('playlist-import-preview');
  const inspect = byId('playlist-import-inspect'), confirm = byId('playlist-import-confirm'), name = byId('playlist-import-name');
  const token = byId('playlist-import-token');
  // =========================================================================
  // O NOME DO ARQUIVO ESCOLHIDO - o nosso, e nao o do navegador
  // =========================================================================
  // O `<input type=file>` ficou `hidden`, e o `<label>` virou o botao. **O
  // navegador nao escreve mais "Nenhum arquivo escolhido" na tela** - quem
  // escreve o nome agora e este pedaco.
  //
  // *E o nome e a UNICA confirmacao de que o arquivo certo foi escolhido: sem
  // ele, o usuario clica em "Escolher arquivo", nada muda na tela, e ele clica
  // de novo.*
  //
  // **E o enfeite nao pode derrubar a funcao.** No `library-backup-ui.mjs` o
  // teste pegou este defeito duas vezes: *guardar a EXISTENCIA do objeto nao
  // guarda o que eu faco com ele.* **Mostrar o nome e enfeite; ler o arquivo e
  // a funcao.**
  const fileLabel = byId('playlist-import-file-label');
  const fileName = byId('playlist-import-file-name');
  function mostrarArquivoEscolhido() {
    try {
      const escolhido = file.files?.[0];
      if (fileName) {
        fileName.textContent = escolhido ? escolhido.name : 'nenhum escolhido';
        // O nome inteiro vai no `title`: a tela corta, e o ponteiro mostra tudo.
        fileName.title = escolhido ? escolhido.name : '';
      }
      fileLabel?.classList?.toggle('tem-arquivo', Boolean(escolhido));
    } catch {
      // Sem o nome na tela o arquivo ainda e lido — o enfeite e opcional.
    }
  }
  file.addEventListener('change', mostrarArquivoEscolhido);
  const syncAck = byId('playlist-sync-ack'), syncGroup = byId('playlist-sync-ack-group');
  const connectStatus = byId('spotify-connect-status'), clientId = byId('spotify-client-id');
  let controller, generation = 0, prepared = null, updatePlan = null, preferredId = null;
  const pendingKey = 'roquetify:pending-playlist';
  try { clientId.value = localStorage.getItem('roquetify:spotify-client-id') || ''; } catch {}
  byId('spotify-redirect-uri').textContent = (globalThis.location?.origin || '') + '/api/spotify/callback';
  async function refreshConnection() {
    try {
      const response = await fetch('/api/spotify/auth/status', { cache: 'no-store' });
      const data = await response.json();
      const connected = response.ok && data.connected === true;
      byId('spotify-disconnect').hidden = !connected;
      byId('spotify-connect').hidden = connected;
      connectStatus.textContent = connected ? 'Spotify conectado. Cole o link e confira todas as páginas antes de salvar. O acesso é renovado automaticamente durante esta sessão.' : 'Conecte o Spotify para importar a lista completa pelo link, sem copiar tokens. A configuração inicial usa um Client ID público.';
      return connected;
    } catch { connectStatus.textContent = 'Não foi possível verificar a conexão Spotify.'; return false; }
  }
  byId('spotify-connect').addEventListener('click', async () => {
    cancel(); clearPreview();
    const button = byId('spotify-connect'); button.disabled = true;
    try {
      const reference = parsePlaylistReference(input.value.trim());
      if (reference?.provider === 'spotify') sessionStorage.setItem(pendingKey, reference.url);
      const id = clientId.value.trim();
      if (id) { if (!/^[a-f0-9]{32}$/i.test(id)) throw Error('Informe o Client ID público de 32 caracteres, não uma chave ou Client Secret.'); localStorage.setItem('roquetify:spotify-client-id', id); }
      const response = await fetch('/api/spotify/auth/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(id ? { clientId: id } : {}) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Não foi possível iniciar a conexão.');
      const destination = new URL(data.url);
      if (destination.origin !== 'https://accounts.spotify.com' || destination.pathname !== '/authorize') throw Error('Endereço de autorização inválido.');
      location.assign(destination.href);
    } catch (error) { connectStatus.textContent = error.message || 'Não foi possível conectar.'; button.disabled = false; }
  });
  byId('spotify-disconnect').addEventListener('click', async () => {
    cancel(); clearPreview();
    try { const response = await fetch('/api/spotify/auth/disconnect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); if (!response.ok) throw Error(); await refreshConnection(); }
    catch { connectStatus.textContent = 'Não foi possível desconectar. Tente novamente.'; }
  });

  // =========================================================================
  // ONDA 5 — CONEXAO GOOGLE / YOUTUBE OAUTH PKCE + PICKER VISUAL + @CANAL
  // =========================================================================
  const ytStatus = byId('youtube-connect-status');
  const ytConnectBtn = byId('youtube-connect');
  const ytDisconnectBtn = byId('youtube-disconnect');
  const ytLoadBtn = byId('youtube-playlists-load');
  const ytClientId = byId('youtube-client-id');
  const ytClientSecret = byId('youtube-client-secret');
  const ytRedirectUri = byId('youtube-redirect-uri');
  const ytChannelInput = byId('youtube-channel-handle');
  const ytChannelBtn = byId('youtube-channel-load');
  const ytPicker = byId('youtube-playlists-picker');
  if (ytClientId) {
    try { ytClientId.value = localStorage.getItem('roquetify:youtube-client-id') || ''; } catch {}
  }
  if (ytRedirectUri) {
    ytRedirectUri.textContent = (globalThis.location?.origin || '') + '/api/youtube/callback';
  }
  function renderYouTubePlaylistPicker(items, tituloCabecalho) {
    if (!ytPicker) return;
    if (!Array.isArray(items) || !items.length) {
      ytPicker.hidden = false;
      const vazio = document.createElement('p');
      vazio.className = 'youtube-picker-vazio';
      vazio.textContent = 'Nenhuma playlist encontrada.';
      ytPicker.replaceChildren(vazio);
      return;
    }
    const header = document.createElement('p');
    header.className = 'youtube-picker-titulo';
    header.textContent = `${tituloCabecalho} (${items.length})`;
    const lista = document.createElement('div');
    lista.className = 'youtube-picker-grid';
    for (const pl of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'youtube-picker-item';
      const thumb = document.createElement('img');
      thumb.alt = '';
      thumb.src = pl.thumbnailUrl || './icons/roquetify.svg';
      thumb.loading = 'lazy';
      const info = document.createElement('span');
      info.className = 'youtube-picker-info';
      const nomePl = document.createElement('strong');
      nomePl.textContent = pl.title || 'Playlist do YouTube';
      const metaPl = document.createElement('small');
      const qtd = Number.isFinite(pl.itemCount) && pl.itemCount > 0 ? `${pl.itemCount} faixas` : 'Playlist';
      const priv = pl.privacy === 'private' ? ' · Privada' : pl.privacy === 'unlisted' ? ' · Não listada' : '';
      metaPl.textContent = `${qtd}${priv}`;
      info.append(nomePl, metaPl);
      btn.append(thumb, info);
      btn.addEventListener('click', () => {
        input.value = pl.url || `https://www.youtube.com/playlist?list=${encodeURIComponent(pl.id)}`;
        file.value = '';
        inspect.click();
      });
      lista.append(btn);
    }
    ytPicker.hidden = false;
    ytPicker.replaceChildren(header, lista);
  }
  async function refreshYouTubeConnection() {
    if (!ytStatus || !ytConnectBtn) return false;
    try {
      const response = await fetch('/api/youtube/auth/status', { cache: 'no-store' });
      const data = await response.json();
      const connected = response.ok && data.connected === true;
      if (ytRedirectUri && data?.redirectUri) ytRedirectUri.textContent = data.redirectUri;
      if (ytDisconnectBtn) ytDisconnectBtn.hidden = !connected;
      if (ytLoadBtn) ytLoadBtn.hidden = !connected;
      ytConnectBtn.hidden = connected;
      ytStatus.textContent = connected
        ? `Conta Google conectada${data.channelTitle ? ` (${data.channelTitle})` : ''}. Clique em "Minhas playlists" para escolher ou cole qualquer link do YouTube.`
        : 'Conecte sua conta Google para importar suas playlists pessoais, não listadas e do YouTube Music — ou liste playlists públicas de qualquer @canal abaixo sem login.';
      return connected;
    } catch {
      ytStatus.textContent = 'Não foi possível verificar a conexão Google/YouTube.';
      return false;
    }
  }
  async function carregarPlaylistsYouTube({ channel = '' } = {}) {
    if (!ytStatus) return;
    if (ytLoadBtn) ytLoadBtn.disabled = true;
    if (ytChannelBtn) ytChannelBtn.disabled = true;
    ytStatus.textContent = channel ? `Buscando playlists públicas de ${channel}…` : 'Carregando suas playlists do YouTube…';
    try {
      const qs = channel ? `?channel=${encodeURIComponent(channel)}` : '';
      const headers = { accept: 'application/json' };
      const key = youtubeKey();
      if (key) headers['x-roquetify-youtube-key'] = key;
      const response = await fetch(`/api/youtube/playlists${qs}`, { headers, cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'Não foi possível listar as playlists do YouTube.');
      const items = Array.isArray(data.items) ? data.items : [];
      renderYouTubePlaylistPicker(items, channel ? `Playlists públicas de ${channel}` : 'Suas playlists do YouTube');
      ytStatus.textContent = items.length
        ? `${items.length} playlist(s) encontrada(s). Clique em uma para abrir a prévia e importar.`
        : 'Nenhuma playlist encontrada nesta conta ou canal.';
    } catch (error) {
      ytStatus.textContent = error.message || 'Não foi possível listar as playlists do YouTube.';
    } finally {
      if (ytLoadBtn) ytLoadBtn.disabled = false;
      if (ytChannelBtn) ytChannelBtn.disabled = false;
    }
  }
  ytConnectBtn?.addEventListener('click', async () => {
    cancel(); clearPreview();
    ytConnectBtn.disabled = true;
    try {
      const id = ytClientId?.value?.trim() || '';
      const secret = ytClientSecret?.value?.trim() || '';
      if (!id) throw Error('Abra "Configuração inicial da conta Google (YouTube)" abaixo e informe o Client ID OAuth.');
      try { localStorage.setItem('roquetify:youtube-client-id', id); } catch {}
      const response = await fetch('/api/youtube/auth/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: id, ...(secret ? { clientSecret: secret } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'Não foi possível iniciar o login com Google.');
      const destination = new URL(data.url);
      if (destination.origin !== 'https://accounts.google.com') throw Error('Endereço de autorização Google inválido.');
      if (ytClientSecret) ytClientSecret.value = '';
      location.assign(destination.href);
    } catch (error) {
      if (ytStatus) ytStatus.textContent = error.message || 'Não foi possível conectar a conta Google.';
      ytConnectBtn.disabled = false;
    }
  });
  ytDisconnectBtn?.addEventListener('click', async () => {
    cancel(); clearPreview();
    try {
      const response = await fetch('/api/youtube/auth/disconnect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!response.ok) throw Error();
      if (ytPicker) { ytPicker.hidden = true; ytPicker.replaceChildren(); }
      await refreshYouTubeConnection();
    } catch {
      if (ytStatus) ytStatus.textContent = 'Não foi possível desconectar a conta Google.';
    }
  });
  ytLoadBtn?.addEventListener('click', () => { void carregarPlaylistsYouTube(); });
  ytChannelBtn?.addEventListener('click', () => {
    const canal = ytChannelInput?.value?.trim() || '';
    if (!canal) {
      if (ytStatus) ytStatus.textContent = 'Digite um @canal ou URL de canal do YouTube (ex.: @pedraotify).';
      ytChannelInput?.focus();
      return;
    }
    void carregarPlaylistsYouTube({ channel: canal });
  });
  ytChannelInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); ytChannelBtn?.click(); }
  });
  function cancel(clearToken = true) { generation++; controller?.abort(); controller = null; revokePlaylistSyncImport(prepared?.verification); if (clearToken) token.value = ''; inspect.disabled = false; }
  function clearPreview() { revokePlaylistSyncImport(prepared?.verification); prepared = null; updatePlan = null; syncAck.checked = false; syncGroup.hidden = true; preview.replaceChildren(); confirm.disabled = true; confirm.textContent = 'Importar para biblioteca'; name.value = ''; }
  function openImport(reference = null, targetId = null) {
    cancel(); clearPreview(); preferredId = targetId; input.value = reference?.url || ''; file.value = '';
    status.textContent = 'Cole um link de playlist ou selecione um arquivo JSON/CSV.';
    if (!dialog.open) dialog.showModal(); input.focus(); void refreshConnection(); void refreshYouTubeConnection();
  }
  byId('playlist-import-open').addEventListener('click', () => openImport());
  byId('playlist-sync').addEventListener('click', () => {
    const playlist = currentPlaylist();
    if (playlist?.origin) openImport(playlist.origin, playlist.id);
  });
  syncAck.addEventListener('change', () => { confirm.disabled = !prepared || (updatePlan ? !syncAck.checked : !prepared.tracks.length); });
  const callback = globalThis.location?.href ? new URL(location.href).searchParams.get('spotify') : null;
  const ytCallback = globalThis.location?.href ? new URL(location.href).searchParams.get('youtube') : null;
  if (callback) {
    history.replaceState(null, '', location.pathname + location.hash);
    let pending = null;
    try { pending = parsePlaylistReference(sessionStorage.getItem(pendingKey)); sessionStorage.removeItem(pendingKey); } catch {}
    openImport(pending);
    if (callback !== 'connected') status.textContent = 'A autorização Spotify não foi concluída. Confira o Client ID e o endereço de retorno e tente novamente.';
  } else if (ytCallback) {
    history.replaceState(null, '', location.pathname + location.hash);
    openImport();
    if (ytCallback === 'connected') {
      notify('Conta Google conectada ao YouTube!');
      void carregarPlaylistsYouTube();
    } else if (ytStatus) {
      ytStatus.textContent = 'A autorização Google não foi concluída. Confira o Client ID e o endereço de retorno no Google Cloud Console.';
    }
  }
  byId('playlist-import-close').addEventListener('click', () => dialog.close());
  byId('playlist-import-cancel').addEventListener('click', () => {
    cancel(); clearPreview(); status.textContent = 'Importação cancelada. Nenhuma playlist foi gravada.';
  });
  dialog.addEventListener('close', () => { cancel(); clearPreview(); });
  input.addEventListener('input', () => { cancel(); file.value = ''; clearPreview(); });
  file.addEventListener('change', () => { cancel(); input.value = ''; clearPreview(); });
  byId('playlist-import-public').addEventListener('change', () => { cancel(); clearPreview(); });
  token.addEventListener('input', () => { cancel(false); clearPreview(); });
  inspect.addEventListener('click', async () => {
    const spotifyAccessToken = token.value.trim();
    cancel(); clearPreview();
    const current = generation;
    const requestController = new AbortController();
    controller = requestController;
    inspect.disabled = true;
    status.textContent = 'Lendo a playlist…';
    try {
      const selected = file.files[0];
      const text = selected ? await selected.text() : input.value.trim();
      if (current !== generation) return;
      if (!text) throw new Error('Cole um link ou selecione um arquivo.');
      const reference = selected ? null : parsePlaylistReference(text);
      let result;
      if (reference) {
        status.textContent = 'Consultando todas as páginas da playlist… Você pode cancelar.';
        const headers = { 'content-type': 'application/json' };
        const key = youtubeKey();
        if (reference.provider === 'youtube' && key) headers['x-roquetify-youtube-key'] = key;
        if (reference.provider === 'spotify') {
          // =================================================================
          // A MENSAGEM QUE MANDAVA PARA O CAMINHO DIFICIL
          // =================================================================
          // **MEDIDO** (`sondas/medir-a-importacao-por-link.py`, 21/10/2026):
          //
          //     Spotify SEM token e SEM a caixa publica:
          //       'Clique Conectar Spotify para ler a lista completa pelo link,
          //        sem copiar token.'
          //
          //     Spotify COM a caixa publica:
          //       '50 faixas. Confira antes de importar...'  -> 40 na previa ✅
          //
          // > *A caixa "Importar uma lista publica do Spotify" FUNCIONA sem login
          // > nenhum - e a mensagem de erro nao a mencionava.*
          //
          // **O app estava certo em recusar.** *O que faltava era dizer que existia
          // um caminho mais facil - e que ele resolve a maioria dos casos.*
          //
          // *E a mensagem antiga e a que o operador viu: "Necessario fazer login".*
          if (!spotifyAccessToken && !byId('playlist-import-public').checked && !await refreshConnection()) {
            throw new Error('Esta playlist precisa de acesso. Duas saídas: marque "Importar uma lista pública do Spotify" acima — funciona sem login, e basta para playlists públicas — ou clique "Conectar Spotify" para a lista completa e a sincronização.');
          }
          if (spotifyAccessToken) headers.authorization = `Bearer ${spotifyAccessToken}`;
        }
        const publicPreview = reference.provider === 'spotify' && !spotifyAccessToken && byId('playlist-import-public').checked;
        if (publicPreview) status.textContent = 'Lendo a visão pública do Spotify. Ela pode não conter toda a playlist.';
        if (current !== generation) return;
        result = await fetchPlaylistSyncImport(reference, { headers, signal: requestController.signal, publicPreview });
      } else {
        if (!selected && /^(?:https?:|spotify:)/i.test(text)) throw new Error('Use um link de playlist do YouTube, Spotify, Deezer, SoundCloud ou Bandcamp. Links de faixas e de perfis não são playlists.');
        result = parsePlaylistImport(text, { filename: selected?.name });
      }
      if (current !== generation) { revokePlaylistSyncImport(result.verification); return; }
      if (result.sourceIncomplete) {
        const existing = getLibrary().some(p => p.origin?.url === result.origin?.url);
        if (existing) throw Error('A completude desta visão da origem não foi comprovada. A playlist atual foi preservada; esta leitura não pode substituir suas faixas.');
      }
      updatePlan = reference ? preparePlaylistUpdate(getLibrary(), result.origin, result.tracks, preferredId, result.importCompleteness, result.verification) : null;
      prepared = result;
      name.value = result.name;
      const unavailable = result.tracks.filter((track) => track.unavailable).length;
      status.textContent = `${result.tracks.length} faixas${unavailable ? `, ${unavailable} indisponíveis` : ''}. Confira antes de importar.${result.tracks.length > 40 ? ' A prévia mostra as primeiras 40; todas serão importadas.' : ''}`;
      if (!reference) status.textContent += ' Completude declarada no arquivo ou conteúdo colado, não revalidada na origem. A importação cria uma nova playlist (cópia); não sincroniza nem substitui a playlist existente.';
      if (result.importCompleteness.status === 'complete') status.textContent += !reference
        ? ` O arquivo declara ${result.tracks.length} de ${result.importCompleteness.sourceCount} itens.`
        : result.verification ? ` Completude confirmada nesta consulta: ${result.tracks.length} de ${result.importCompleteness.sourceCount} itens da origem.`
        : ' Completude não comprovada nesta consulta: a origem informou uma limitação. Esta visão não pode substituir uma playlist existente.';
      else if (result.importCompleteness.status === 'partial') status.textContent += ` Importação parcial: ${result.tracks.length} de ${result.importCompleteness.sourceCount} itens da origem. Esta visão não pode substituir uma playlist existente.`;
      else status.textContent += ' Completude desconhecida: a quantidade total da origem não foi confirmada. Podem faltar faixas; esta visão não pode substituir uma playlist existente.';

      // =====================================================================
      // O CAMINHO, QUANDO A FONTE CORTOU
      // =====================================================================
      // O aviso acima diz o que NAO da para afirmar. Ele nao dizia o que FAZER.
      //
      // MEDIDO (doc: `P0 link sem chaves - o limite medido do embed do Spotify`):
      // o embed publico do Spotify serve **50 ou 100** faixas e **nao declara o
      // total**. `Rock Classics` tem mais de 400 e devolveu 100.
      //
      // A situacao "a playlist tem 100 e eu peguei as 100" e a situacao "a
      // playlist tem 400 e eu peguei 100" produzem **lista identica em forma**.
      // Sem contagem, o app nao distingue uma da outra.
      //
      // O que ele PODE fazer e oferecer a saida: importar em degraus e combinar.
      // E o que a `fundirVarias` habilita — mas o usuario so descobre se alguem
      // disser. Um aviso que so descreve o limite nao ajuda quem quer a lista
      // inteira.
      //
      // A ordem importa: a frase entra DEPOIS do veredito de completude, e so
      // quando ha de fato algo incompleto para resolver.
      if (result.importCompleteness.status !== 'complete' && result.tracks.length >= 40) {
        status.textContent += ' Para uma lista maior, importe as demais partes ou edições e use "Combinar com…" para juntá-las nesta.';
      }
      for (const [index, track] of result.tracks.slice(0, 40).entries()) {
        const row = document.createElement('li');
        const title = document.createElement('strong'); title.textContent = `${index + 1}. ${track.name}`;
        const artist = document.createElement('span'); artist.textContent = track.unavailable ? 'Indisponível na origem' : track.creator || 'Artista não informado';
        row.append(title, artist); preview.append(row);
      }
      if (result.warnings.length) {
        const warnings = document.createElement('li'); warnings.className = 'import-warnings';
        warnings.textContent = `${result.warnings.length} avisos: ${result.warnings.slice(0, 5).join(' ')}${result.warnings.length > 5 ? ' Consulte a origem para os demais itens.' : ''}`;
        preview.append(warnings);
      }
      if (updatePlan) {
        status.textContent += ` Sincronização: ${updatePlan.added} novas e ${updatePlan.removed} removidas. A ordem e os metadados serão atualizados; edições locais desta lista serão substituídas.`;
        syncGroup.hidden = false;
        confirm.textContent = 'Atualizar playlist existente';
      } else if (!reference) confirm.textContent = 'Importar como nova playlist';
      confirm.disabled = updatePlan ? !syncAck.checked : result.tracks.length === 0;
    } catch (error) {
      if (current === generation && error.name !== 'AbortError') status.textContent = error.message || 'Não foi possível ler a playlist.';
    } finally {
      if (current === generation) { inspect.disabled = false; token.value = ''; }
    }
  });
  confirm.addEventListener('click', () => {
    if (!prepared) return;
    try {
      const library = getLibrary();
      if (updatePlan) {
        saveLibrary(applyPlaylistUpdate(library, updatePlan, { confirmed: syncAck.checked, name: name.value }));
        const id = updatePlan.targetId;
        dialog.close(); navigatePlaylist(id); clearPreview(); notify('Playlist sincronizada com a origem.'); return;
      }
      // A MONTAGEM DO REGISTRO SAIU DAQUI.
      //
      // Este trecho montava a playlist a mao:
      //
      //     const playlist = { ...newPlaylist(nome, library),
      //                        faixas: prepared.tracks,
      //                        importCompleteness: prepared.importCompleteness,
      //                        ...(prepared.origin ? { origin: prepared.origin } : {}) };
      //
      // A regra agora vive em `playlistDeImport`, num lugar so e testada. Uma
      // segunda copia aqui divergiria da primeira na primeira mudanca — e o
      // cofre ja registrou esse padrao como defeito tres vezes.
      //
      // O que a funcao acrescenta: normaliza a completude pelo mesmo caminho
      // que o resto do app usa (completude declarada sem prova cai para
      // `unknown`) e so inclui `origin` quando ele existe — `{ origin:
      // undefined }` faria o `library-backup.mjs` recusar o backup.
      const playlist = playlistDeImport(
        { ...prepared, name: name.value || prepared.name },
        library,
      );
      saveLibrary([...library, playlist]);
      dialog.close(); navigatePlaylist(playlist.id);
      notify(`${playlist.nome} importada com ${playlist.faixas.length} faixas.`);
      clearPreview();
    } catch (error) {
      clearPreview();
      status.textContent = `${error.message || 'Não foi possível salvar. Verifique o espaço de armazenamento.'} Confira a prévia novamente antes de tentar salvar.`;
    }
  });
  byId('playlist-export').addEventListener('click', () => {
    const playlist = currentPlaylist();
    if (!playlist) return;
    try {
      const blob = new Blob([exportPlaylistData(playlist)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = `${(playlist.nome || 'playlist').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 80) || 'playlist'}.json`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Playlist exportada com metadados, sem credenciais.');
    } catch (error) { notify(error.message, true); }
  });

  // =========================================================================
  // COMBINAR PLAYLISTS — a interface do `fundirVarias`
  // =========================================================================
  //
  // A funcao existe e e testada desde a rodada das cinco capacidades do Jockie.
  // Faltava o gesto: sem ele, o usuario nao tem como juntar duas listas — que e
  // o caminho para passar do teto de 100 do embed do Spotify.
  //
  // ---------------------------------------------------------------------------
  // AS DECISOES QUE ESTA UI TOMA, E POR QUE
  // ---------------------------------------------------------------------------
  // 1. **Desfazer, nao confirmar.** O Jockie apaga a origem sem perguntar. Aqui
  //    a operacao e revertivel por alguns segundos: o aviso carrega um botao
  //    "Desfazer" que restaura a biblioteca ANTERIOR inteira. Apagar playlist e
  //    irreversivel, entao a protecao tem de existir.
  //
  // 2. **So o que pode ser combinado aparece na lista.** As curtidas ficam de
  //    fora: elas sao uma VISAO, nao uma lista. `fundirPlaylists` tambem as
  //    recusa, mas filtrar aqui evita oferecer o que vai falhar.
  //
  // 3. **A quantidade e dita ANTES.** O rodape diz quantas faixas entram e
  //    quantas sao repetidas — o usuario decide sabendo o resultado.
  const mergeDialog = byId('playlist-merge-dialog');
  const mergeList = byId('playlist-merge-list');
  const mergeStatus = byId('playlist-merge-status');
  const mergeTarget = byId('playlist-merge-target');
  const mergeConfirm = byId('playlist-merge-confirm');
  let ultimaBiblioteca = null, desfazerTimer = null;

  /** Quais playlists podem ser combinadas nesta. */
  function candidatasACombinar(alvo) {
    return getLibrary().filter((p) => p?.id && p.id !== alvo?.id && !eCurtidas(p));
  }

  function abrirCombinar() {
    const alvo = currentPlaylist();
    if (!alvo) { notify('Abra uma playlist antes de combinar.', true); return; }
    if (eCurtidas(alvo)) { notify('As músicas curtidas não podem ser combinadas.', true); return; }

    const candidatas = candidatasACombinar(alvo);
    if (!candidatas.length) {
      notify('Não há outra playlist para combinar. Importe ou crie mais uma.', true);
      return;
    }

    mergeTarget.textContent = `Combinar em: ${alvo.nome} (${(alvo.faixas ?? []).length} faixas)`;
    mergeList.replaceChildren(...candidatas.map((p) => {
      const label = document.createElement('label');
      label.className = 'merge-option';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = p.id;
      box.addEventListener('change', atualizarRodapeCombinar);
      const texto = document.createElement('span');
      texto.textContent = `${p.nome} · ${(p.faixas ?? []).length} faixas`;
      label.append(box, texto);
      return label;
    }));

    mergeStatus.textContent = 'Escolha uma ou mais playlists.';
    mergeConfirm.disabled = true;
    mergeDialog.showModal();
  }

  /** Diz o resultado ANTES de aplicar, contando as repetidas de verdade. */
  function atualizarRodapeCombinar() {
    const alvo = currentPlaylist();
    const escolhidas = [...mergeList.querySelectorAll('input:checked')].map((b) => b.value);
    if (!escolhidas.length) {
      mergeStatus.textContent = 'Escolha uma ou mais playlists.';
      mergeConfirm.disabled = true;
      return;
    }
    // A contagem usa a MESMA funcao que vai aplicar — nao uma estimativa
    // paralela, que divergiria na primeira mudanca de regra.
    const previa = fundirVarias(getLibrary(), alvo.id, escolhidas);
    const totalDepois = previa.playlists.find((p) => p.id === alvo.id)?.faixas?.length ?? 0;
    const antes = (alvo.faixas ?? []).length;
    mergeStatus.textContent =
      `${escolhidas.length} playlist(s): ${previa.absorvidas} faixas entram, `
      + `${previa.repetidas} já estavam nesta. `
      + `A lista vai de ${antes} para ${totalDepois} faixas.`
      + (previa.falhas.length ? ` ${previa.falhas.length} não puderam ser combinadas.` : '');
    mergeConfirm.disabled = previa.absorvidas === 0;
  }

  byId('playlist-merge').addEventListener('click', abrirCombinar);
  byId('playlist-merge-close').addEventListener('click', () => mergeDialog.close());
  byId('playlist-merge-cancel').addEventListener('click', () => mergeDialog.close());

  mergeConfirm.addEventListener('click', () => {
    const alvo = currentPlaylist();
    const escolhidas = [...mergeList.querySelectorAll('input:checked')].map((b) => b.value);
    if (!alvo || !escolhidas.length) return;

    try {
      const bibliotecaAntes = getLibrary();
      const r = fundirVarias(bibliotecaAntes, alvo.id, escolhidas);
      if (!r.absorvidas) { mergeStatus.textContent = 'Nada novo para combinar — todas já estavam nesta playlist.'; return; }

      // DESFAZER: guarda a biblioteca INTEIRA, nao um diff. Restaurar um diff
      // exigiria reconstruir o estado, e uma reconstrucao errada perderia
      // playlist. A copia e barata e a volta e exata.
      ultimaBiblioteca = bibliotecaAntes;
      saveLibrary(r.playlists);
      mergeDialog.close();

      // Sem `notify` aqui: o aviso com "Desfazer" JA diz o que aconteceu, e
      // duas mensagens para a mesma acao competem na tela. O `notify` ainda por
      // cima sobrescreveria o toast que carrega o botao.
      navegarAposCombinar(alvo.id, r);
    } catch (error) {
      mergeStatus.textContent = error.message || 'Não foi possível combinar. Nada foi alterado.';
    }
  });

  /**
   * Avisa com botao de desfazer, e navega para a playlist combinada.
   *
   * ---------------------------------------------------------------------------
   * POR QUE ESTE AVISO NAO USA O `notify`
   * ---------------------------------------------------------------------------
   * O `notify` do app faz duas coisas que nao servem aqui:
   *
   *     toast.textContent = String(message)...   // destroi qualquer filho
   *     toastTimer = setTimeout(() => { toast.hidden = true; }, 2600)
   *
   * Ele substitui o CONTEUDO (um botao dentro seria apagado) e some em 2,6 s
   * (tempo curto demais para perceber que se quer voltar atras). O toast do app
   * tambem controla visibilidade por `hidden`, nao por classe `show`.
   *
   * Aqui o toast e montado com um botao de verdade e fica 9 s — tempo de ler e
   * decidir. Um aviso que some sozinho nao serve para desfazer algo que apagou
   * playlist.
   */
  function navegarAposCombinar(id, resultado) {
    navigatePlaylist(id);
    const barra = byId('toast');
    if (!barra) return;
    clearTimeout(desfazerTimer);
    barra.replaceChildren();
    barra.style.background = '#27793f';

    const texto = document.createElement('span');
    texto.textContent = `${resultado.absorvidas} faixas combinadas. `;
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'text-button';
    botao.textContent = 'Desfazer';
    botao.addEventListener('click', () => {
      if (ultimaBiblioteca) {
        saveLibrary(ultimaBiblioteca);
        ultimaBiblioteca = null;
        navigatePlaylist(id);
        notify('Combinação desfeita. As playlists voltaram como estavam.');
      }
      barra.hidden = true;
    });
    barra.append(texto, botao);
    barra.hidden = false;

    // Nove segundos, e depois a copia de seguranca e descartada. Manter a
    // biblioteca anterior em memoria para sempre seria vazamento silencioso.
    desfazerTimer = setTimeout(() => {
      barra.hidden = true;
      ultimaBiblioteca = null;
    }, 9000);
  }
}
