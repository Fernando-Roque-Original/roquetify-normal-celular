// JavaScript ES2022 — a GALERIA de visuais: os presets que ficam guardados.
//
// ===========================================================================
// O MODELO, E DE ONDE ELE VEM
// ===========================================================================
// O `spicetify/marketplace` monta a galeria assim:
//
//     1. busca repositorios no GitHub
//     2. baixa o `manifest.json` de cada um
//     3. valida com o `manifestSchema` (zod)
//     4. o card mostra `preview` (capa), `name`, `authors`, `tags`
//
// **O cofre ja decidiu o que NAO trazer:** *"Nao importar marketplace de JS
// remoto. Para nós, começar com presets declarativos locais."*
//
// Entao o modelo e o mesmo, e a origem e outra:
//
//     o catalogo deles .... busca no GitHub
//     o nosso ............ **os visuais que voce guardou**
//
// > *Roubar o modelo, e nao o catalogo.*
//
// ===========================================================================
// E O QUE ESTA GALERIA **NAO** FAZ
// ===========================================================================
// **Nao ha rede aqui.** Sem `fetch`, sem `http`, sem imagem remota. A capa e
// desenhada com as cores do tema, e o catalogo e o `localStorage`.
//
// *Uma galeria que busca na internet e uma galeria que conta para quem a
// hospeda o que voce escolheu.*

import { lerPreset, serializarPreset } from "./preset-de-tema.mjs?v=78";

/** Onde os visuais ficam. Versao no nome, como o resto do app. */
export const CHAVE_DOS_VISUAIS = "roquetify:visuais:v1";

/** Quantos visuais cabem. **Um teto existe para a galeria nao virar um arquivo.** */
const LIMITE = 60;

/**
 * Le os visuais guardados.
 *
 * **Sempre devolve uma lista.** Um `localStorage` corrompido vira lista vazia, e
 * nao uma excecao — *a galeria vazia e um estado valido; o app quebrado nao.*
 *
 * @param {Storage} armazem
 * @returns {object[]}
 */
export function lerVisuais(armazem) {
  try {
    const bruto = JSON.parse(armazem.getItem(CHAVE_DOS_VISUAIS) ?? "[]");
    if (!Array.isArray(bruto)) return [];
    // =======================================================================
    // A FORMA GUARDADA E O PRESET, E NAO `{ preset }`
    // =======================================================================
    // A primeira versao lia `v?.preset` — e o `gravarVisuais` salvava o preset
    // DIRETO. **Dois lados da mesma chave, e cada um com uma ideia da forma.**
    //
    // O sintoma foi direto: gravar um visual e ler de volta dava **lista
    // vazia**, e os testes de substituir, ordenar e remover cairam junto.
    //
    // > *Duas funcoes, uma chave, e nenhuma delas conferiu a forma da outra.*
    //
    // **A forma certa e o PRESET direto**, porque e o mesmo formato do arquivo
    // exportado — *e a galeria guarda e exporta pelo mesmo caminho.*
    return bruto
      .map((v) => (v && typeof v === "object" && typeof v.nome === "string" ? v : null))
      .filter(Boolean)
      .slice(0, LIMITE);
  } catch {
    return [];
  }
}

/**
 * Guarda a lista inteira.
 *
 * @returns {boolean} `false` quando o armazenamento recusou — **e nao uma
 * excecao:** quem chama avisa o usuario e segue.
 */
export function gravarVisuais(armazem, visuais) {
  try {
    armazem.setItem(CHAVE_DOS_VISUAIS, JSON.stringify(visuais.slice(0, LIMITE)));
    return true;
  } catch {
    return false;
  }
}

/**
 * Acrescenta um visual, **substituindo um de mesmo nome.**
 *
 * **O nome e a identidade.** Guardar dois "Meu visual" deixaria o usuario sem
 * saber qual esta aplicando — *e a galeria e uma lista de escolhas, nao um
 * historico.*
 *
 * @returns {{visuais: object[], substituiu: boolean, ok: boolean}}
 */
export function guardarVisual(armazem, preset) {
  const atuais = lerVisuais(armazem);
  const nome = String(preset?.nome ?? "").trim().toLowerCase();
  const jaTinha = atuais.some((v) => String(v?.nome ?? "").trim().toLowerCase() === nome);
  const semEle = atuais.filter((v) => String(v?.nome ?? "").trim().toLowerCase() !== nome);
  // **O mais novo entra na FRENTE.** *A galeria mostra primeiro o que acabou de
  // ser guardado.*
  const visuais = [preset, ...semEle].slice(0, LIMITE);
  return { visuais, substituiu: jaTinha, ok: gravarVisuais(armazem, visuais) };
}

/** Tira um visual pelo nome. */
export function removerVisual(armazem, nome) {
  const alvo = String(nome ?? "").trim().toLowerCase();
  const visuais = lerVisuais(armazem).filter((v) => String(v?.nome ?? "").trim().toLowerCase() !== alvo);
  return { visuais, ok: gravarVisuais(armazem, visuais) };
}

/**
 * Os visuais PRONTOS do app — os quatro temas, como presets nomeados.
 *
 * **Eles nao ficam guardados:** sao derivados do que o app ja tem. *Guardar uma
 * copia criaria duas verdades sobre o mesmo tema.*
 *
 * @param {(input: object) => object} normalizar
 * @param {string} [acentoAtual] a cor de destaque em uso, para os prontos seguirem
 */
export function visuaisProntos(normalizar) {
  const TEMAS = [
    { theme: "dark", nome: "Escuro", descricao: "O padrão do app: fundo quase preto, sem distração." },
    { theme: "black", nome: "Preto puro", descricao: "Fundo em #000, para telas OLED." },
    { theme: "midnight", nome: "Azul noturno", descricao: "Fundo azulado, mais frio que o padrão." },
    { theme: "soft", nome: "Painel suave", descricao: "O único de fundo claro — para ambiente iluminado." },
  ];
  return TEMAS.map(({ theme, nome, descricao }) => ({
    formato: 1,
    nome,
    autor: "Roquetify",
    descricao,
    aparencia: normalizar({ theme, accent: "green", density: "comfortable" }),
    // As tags saem do visual, pelo mesmo caminho do preset exportado.
    tags: [],
    origem: "pronto",
  }));
}

/**
 * O visual como texto de arquivo — o mesmo formato do preset exportado.
 *
 * **A galeria guarda e exporta pelo MESMO caminho.** *Dois formatos para a
 * mesma coisa divergiriam na primeira mudanca.*
 */
export function exportarDaGaleria(preset) {
  const r = lerPreset(preset, (x) => x);
  return r.ok ? serializarPreset(r.preset) : serializarPreset(preset);
}
