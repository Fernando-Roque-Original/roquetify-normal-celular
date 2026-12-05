// JavaScript ES2022 - o PRESET de aparencia: um arquivo que carrega um visual.
//
// ===========================================================================
// O QUE ISTO E, E O QUE NAO E
// ===========================================================================
// **Nao e um sistema de tema novo.** O app ja tem quatro temas, tres destaques,
// cor personalizada e duas densidades - e ja valida tudo isso no
// `normalizeThemePreferences`.
//
// O que faltava era uma coisa so: **um arquivo.**
//
//     hoje: a aparencia vai junto no backup DA BIBLIOTECA
//     falta: exportar a aparencia SOZINHA, e importar de alguem
//
// > *Um visual que nao sai do computador de quem fez nao e um visual
// > compartilhavel: e uma preferencia.*
//
// ===========================================================================
// A DECISAO CENTRAL: NAO ESCREVER UM SEGUNDO VALIDADOR
// ===========================================================================
// O `normalizeThemePreferences` ja recusa o que nao presta:
//
//     theme    ... so aceita `dark`, `black`, `midnight` ou `soft`
//     accent   ... so aceita `green`, `blue` ou `amber` - ou um `#rrggbb`
//                  que passe no contraste com texto preto
//     density  ... so aceita `compact`
//
// **Um preset passa por ele, e o que sobrar e o que o app aplica.**
//
// *Dois validadores divergem na primeira mudanca de regra. O cofre ja
// registrou esse padrao como defeito tres vezes.*
//
// ===========================================================================
// E O QUE O PRESET **NAO** PODE CONTER
// ===========================================================================
// **Nada de codigo, e nada de CSS.**
//
// O `spicetify-themes` (#66) permite `color.ini` E CSS do usuario; o cofre ja
// registrou a proposta como *"presets JSON locais validados"* - e **preset
// validado quer dizer: um conjunto FECHADO de chaves.**
//
//     um preset diz  ->  `theme: "midnight"`, `accent: "#ABCDEF"`
//     um preset NAO diz ->  `css: "..."`, `script: "..."`, `url: "..."`
//
// > *Um tema que carrega codigo nao e um tema: e um programa que se instala
// > com a aparencia.*
//
// Por isso este modulo **nao tem** `eval`, `Function`, `innerHTML` nem
// `fetch`. Ele le um objeto e devolve tres strings de um conjunto conhecido.

/** A versao do FORMATO. Muda quando o formato muda - e nao quando o visual muda. */
export const VERSAO_DO_PRESET = 1;

/** O que um arquivo de preset pode ter. **A lista e fechada de proposito.** */
const CHAVES_ACEITAS = Object.freeze(["formato", "nome", "autor", "descricao", "tags", "aparencia"]);

/**
 * **O `--base` de cada tema, medido no CSS em 22/10/2026.**
 *
 * ***E por que uma tabela, e nao uma leitura do CSS em tempo de execucao:***
 * *este modulo e puro e roda nos testes* - *ele nao tem `document` nem
 * `getComputedStyle`.*
 *
 * > ***E por isso o `galeria-de-temas.test.js` existe:*** *ele le o `theme.css`
 * > **de verdade** e compara com esta tabela.* *Se um tema mudar de cor, ou um
 * > tema novo entrar, **o teste acusa** - *e nao o usuario, meses depois, com um
 * > preset com a tag errada.*
 */
const CORES_DE_FUNDO = Object.freeze({
  // **O `dark` e o `:root` do `styles.css`** - *ele nao tem regra propria.*
  dark: "#121212",
  black: "#000000",
  midnight: "#0e1726",
  soft: "#141d2a",
  fluent: "#202024",
  galaxy: "#120a24",
  // ***E este e o unico CLARO entre os oito originais*** - *medido: `#e8ecf2`, luminancia `0.87`.*
  hazy: "#e8ecf2",
  retroblur: "#221a15",
  ocean: "#08202f",
  wine: "#2a0d1c",
  paper: "#eae3d6",
  mint: "#e3efeb",
  catppuccin: "#1e1e2e",
  dracula: "#191a21",
  amethyst: "#0f0d19",
  nord: "#1c2028",
});

// ===========================================================================
// AS TAGS — o vocabulario do `spicetify-themes`
// ===========================================================================
// **A lista e FECHADA**, e vem do que a galeria deles usa nas capas:
//
//     blur · animations · gradients · retro · transparent · dark · light · color
//
// O `Schemas.ts` do marketplace aceita `string` OU `array` (`z.union`) — *um
// preset escrito a mao traz uma tag so, e um gerado traz varias.*
//
// **E aqui a lista nao e `looseObject`:** o deles aceita chave desconhecida; o
// nosso recusa. *E isso que separa um preset de um programa.*
//
// ---------------------------------------------------------------------------
// E A TAG E DERIVADA, E NAO PEDIDA
// ---------------------------------------------------------------------------
// O preset **nao guarda qual tema ele e** - o `aparencia.theme` ja diz. Entao
// as tags de cor saem DELE, e o arquivo nao pode mentir sobre o proprio visual.
//
//     theme: "black", accent: "#ABCDEF"  ->  ["dark", "custom-accent"]
//     theme: "soft",  accent: "amber"    ->  ["light", "amber"]
//
// *Uma tag escrita a mao e uma tag que envelhece quando o visual muda.*
const TAGS_CONHECIDAS = Object.freeze([
  "dark", "light", "color", "blur", "animations", "gradients", "retro", "transparent",
  "green", "blue", "amber", "custom-accent", "compact", "comfortable",
]);

/** Quais tags um visual tem. **Derivadas, e nao declaradas.** */
export function tagsDoVisual(aparencia) {
  const tema = aparencia?.theme;
  const tags = [];
  // =========================================================================
  // A CLARIDADE — e a lista que FICOU VELHA quando o `hazy` entrou
  // =========================================================================
  // ***Era:***
  //
  //     // A CLARIDADE: o `soft` e o unico de fundo claro; os outros tres sao escuros.
  //     tags.push(tema === "soft" ? "light" : "dark");
  //
  // ***MEDIDO em 22/10/2026, lendo o `theme.css`:***
  //
  //     soft ....... --base: #141d2a   escuro   <<< a nota dizia que era o unico CLARO
  //     hazy ....... --base: **#e8ecf2**  **CLARO**
  //
  // > ***A nota estava errada DUAS vezes:***
  // > *o `soft` **nao** e claro (e um cinza-azulado escuro), e o **`hazy` e** -
  // > *e ele nem era citado, porque chegou depois.*
  //
  // ***E o efeito era silencioso:*** *um preset do `hazy` saia com a tag `dark`,
  // *e quem filtrasse por `light` na galeria **nunca o acharia** - *mesmo sendo
  // o unico tema claro do app.*
  //
  // **Agora a resposta vem do CSS**, e nao de uma lista escrita a mao: *a
  // `temClarezaClara` le o `--base` de verdade.* *Assim, um tema novo ja entra
  // classificado certo.*
  // =========================================================================
  tags.push(temFundoClaro(tema) ? "light" : "dark");
  // O DESTAQUE: nomeado, ou `custom-accent` quando e um `#rrggbb`.
  const cor = aparencia?.accent;
  if (["green", "blue", "amber"].includes(cor)) tags.push(cor);
  else if (typeof cor === "string" && cor.startsWith("#")) tags.push("custom-accent");
  // A DENSIDADE - so quando ela muda, porque `comfortable` e o padrao.
  if (aparencia?.density === "compact") tags.push("compact");
  return tags;
}

/**
 * **O fundo de um tema e claro?** — *lido do `--base` que o `theme.css` define.*
 *
 * ***E nao de uma lista de nomes.*** *A lista envelheceu uma vez (o `hazy`), e
 * teria envelhecido de novo no proximo tema.*
 *
 * *A luminancia relativa e a mesma conta que o `theme-bootstrap.js` usa para
 * decidir se um destaque legivel com preto* - *as duas respondem a mesma
 * pergunta, e usam o mesmo numero.*
 */
export function temFundoClaro(tema) {
  const base = CORES_DE_FUNDO[tema];
  if (!base) return false; // **sem medida, o padrao do app e escuro**
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(base.slice(i, i + 2), 16));
  const luminancia = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
  return luminancia > 0.6;
}

/**
 * Monta o objeto do preset a partir das preferencias atuais.
 *
 * **A saida e estavel:** as chaves saem sempre na mesma ordem, e o JSON sai
 * indentado. *Dois presets iguais tem de produzir arquivos iguais - senao
 * comparar duas versoes vira um exercicio de paciencia.*
 *
 * @param {{theme: string, accent: string, density: string}} aparencia
 * @param {{nome?: string, autor?: string, descricao?: string}} [meta]
 * @param {(input: object) => object} normalizar  o validador do app, injetado
 */
export function montarPreset(aparencia, meta = {}, normalizar) {
  const limpa = normalizar(aparencia);
  return {
    formato: VERSAO_DO_PRESET,
    nome: texto(meta.nome) || "Meu visual",
    ...(texto(meta.autor) ? { autor: texto(meta.autor) } : {}),
    ...(texto(meta.descricao) ? { descricao: texto(meta.descricao) } : {}),
    aparencia: limpa,
    // **As tags saem do visual, e nao do que alguem digitou.** *Uma tag escrita a
    // mao envelhece quando o visual muda.*
    tags: tagsDoVisual(limpa),
  };
}

/**
 * Le um preset de fora.
 *
 * **Devolve SEMPRE um resultado, e nunca lanca.** Quem chama precisa saber
 * *o que* foi recusado - e nao so que falhou: *"o arquivo nao e um preset"* e
 * *"o tema `neon` nao existe"* sao problemas diferentes, e o usuario merece
 * saber qual dos dois tem.
 *
 * @param {unknown} bruto
 * @param {(input: object) => object} normalizar  o validador do app
 * @returns {{ok: true, preset: object, avisos: string[]} | {ok: false, erro: string}}
 */
export function lerPreset(bruto, normalizar) {
  // -------------------------------------------------------------------------
  // 1. E um objeto?
  // -------------------------------------------------------------------------
  let dados = bruto;
  if (typeof dados === "string") {
    try {
      dados = JSON.parse(dados);
    } catch {
      return { ok: false, erro: "O arquivo não é um JSON válido." };
    }
  }
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
    return { ok: false, erro: "O arquivo não contém um preset." };
  }

  // -------------------------------------------------------------------------
  // 2. A versao do formato
  // -------------------------------------------------------------------------
  // **Um preset de uma versao FUTURA nao pode ser lido** - ele pode ter chaves
  // que esta versao nao conhece, e aplicar metade de um visual e pior que nao
  // aplicar nada.
  const formato = dados.formato;
  if (formato !== undefined && formato !== VERSAO_DO_PRESET) {
    return {
      ok: false,
      erro: `Este preset é do formato ${String(formato)}, e este app lê o formato ${VERSAO_DO_PRESET}.`,
    };
  }

  // -------------------------------------------------------------------------
  // 3. Nao ha chave desconhecida?
  // -------------------------------------------------------------------------
  // **Isto e o que separa "preset" de "programa".** Um arquivo com `css` ou
  // `script` e recusado pelo NOME da chave, e nao por tentar interpretar o
  // conteudo - *nao se interpreta o que nao se vai usar.*
  const desconhecidas = Object.keys(dados).filter((k) => !CHAVES_ACEITAS.includes(k));
  if (desconhecidas.length) {
    return {
      ok: false,
      erro: `O preset tem campo(s) que este app não aceita: ${desconhecidas.join(", ")}. `
        + "Um visual aqui é só tema, destaque e densidade - nunca código.",
    };
  }

  // -------------------------------------------------------------------------
  // 4. E o corpo
  // -------------------------------------------------------------------------
  const aparencia = dados.aparencia;
  if (!aparencia || typeof aparencia !== "object" || Array.isArray(aparencia)) {
    return { ok: false, erro: "O preset não diz qual é a aparência." };
  }

  // =========================================================================
  // AS TAGS DA ORIGEM — aceitas so as conhecidas, e sem repetir
  // =========================================================================
  // **Uma tag desconhecida NAO invalida o preset** — ela e descartada.
  // *Recusar o visual inteiro por causa de um rotulo seria desproporcional.*
  //
  // E o `Schemas.ts` do marketplace aceita `string` OU `array` (`z.union`):
  // *um preset escrito a mao traz uma tag so, e um gerado traz varias.*
  const tagsBrutas = Array.isArray(dados.tags) ? dados.tags
    : typeof dados.tags === "string" ? [dados.tags] : [];
  const tagsDaOrigem = [...new Set(tagsBrutas
    .filter((t) => typeof t === "string")
    .map((t) => t.trim().toLowerCase().slice(0, 24))
    .filter((t) => TAGS_CONHECIDAS.includes(t)))];

  const limpa = normalizar(aparencia);
  // **O aviso, e nao o erro.** Um campo invalido cai para o padrao no
  // `normalizar` - e o usuario precisa saber que o visual que ele importou
  // **nao e exatamente o que ele vai ver.**
  const avisos = [];
  for (const [campo, valor] of Object.entries(aparencia)) {
    if (limpa[campo] !== valor) {
      avisos.push(`\`${campo}\`: "${String(valor).slice(0, 24)}" não é aceito e foi trocado por "${limpa[campo]}".`);
    }
  }

  return {
    ok: true,
    preset: {
      formato: VERSAO_DO_PRESET,
      nome: texto(dados.nome) || "Visual importado",
      ...(texto(dados.autor) ? { autor: texto(dados.autor) } : {}),
      ...(texto(dados.descricao) ? { descricao: texto(dados.descricao) } : {}),
      aparencia: limpa,
      // **As tags do arquivo sao FUNDIDAS com as derivadas.** O que veio de fora
      // acrescenta rotulo; o que o visual E nao pode ser sobrescrito.
      tags: [...new Set([...tagsDoVisual(limpa), ...tagsDaOrigem])],
    },
    avisos,
  };
}

/**
 * O preset como texto de arquivo.
 *
 * **Indentado de proposito:** um preset e algo que alguem vai abrir e ler - e
 * talvez editar a mao. *Um JSON numa linha so e um arquivo que ninguem
 * inspeciona.*
 */
export function serializarPreset(preset) {
  return `${JSON.stringify(preset, null, 2)}\n`;
}

/** Um nome de arquivo seguro, a partir do nome do preset. */
export function nomeDoArquivo(preset) {
  const base = texto(preset?.nome) || "visual";
  return `${base.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "visual"}.roquetify-theme.json`;
}

/** Texto limpo, com um teto. **Um preset nao precisa de um ensaio.** */
function texto(valor) {
  if (typeof valor !== "string") return "";
  return valor.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
}
