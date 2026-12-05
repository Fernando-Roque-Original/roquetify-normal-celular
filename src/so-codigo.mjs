// language: JavaScript
//
// LER CODIGO, E NAO O TEXTO QUE O DESCREVE
// ---------------------------------------------------------------------------
// **NOVE VEZES nesta sessao** um teste ou sonda minhas encontrou o COMENTARIO
// que explica o codigo, em vez do codigo:
//
//   1. uma regex que procurava a string antiga -> achava o comentario da correcao
//   2. `writeFileSync("src/...` -> achava o comentario do proprio teste
//   3. `audio.currentTime` -> achava o comentario que diz para NAO usa-lo
//   ... e seis outras, cada uma custando uma rodada
//
// O padrao e sempre o mesmo: **quem procura padrao de codigo tem de olhar
// codigo, nao documento.**
//
// ---------------------------------------------------------------------------
// POR QUE ISTO VIROU MODULO
// ---------------------------------------------------------------------------
// Eu escrevi esta funcao **tres vezes** em arquivos diferentes antes de
// perceber que era a mesma. **A quarta copia seria a que ficasse para tras** —
// e um teste que usa a versao antiga volta a acusar o comentario.
//
// ---------------------------------------------------------------------------
// O QUE ELE NAO FAZ
// ---------------------------------------------------------------------------
// Nao e um parser: ele nao entende template strings, regex literais nem
// strings que contem `//`. **Para procurar padroes de codigo em fonte propria
// isso basta** — e um parser de verdade seria mais uma coisa a manter certa.

/**
 * Tira comentarios de bloco e de linha de um texto.
 *
 * @param {string} texto Fonte JavaScript.
 * @returns {string} O mesmo texto, sem comentarios.
 */
export function soCodigo(texto) {
  return String(texto)
    // Comentario de bloco `/* ... *\/` — inclusive o docstring `/** ... *\/`.
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // Comentario de linha `// ...` ate o fim da linha.
    .replace(/\/\/[^\n]*/g, "");
}

/**
 * O corpo de uma funcao de topo, pelo nome, **sem comentarios**.
 *
 * Corta no proximo `function` de topo — suficiente para as funcoes deste
 * projeto, que nao aninham declaracoes de topo.
 *
 * @param {string} fonte O arquivo inteiro.
 * @param {string} nome O nome da funcao.
 * @returns {string|null} O corpo sem comentarios, ou `null` se nao existir.
 */
export function corpoDe(fonte, nome) {
  const texto = soCodigo(fonte);
  const pos = texto.indexOf(`function ${nome}(`);
  if (pos < 0) return null;
  const resto = texto.slice(pos);
  const fim = resto.indexOf("\nfunction ", 10);
  return fim > 0 ? resto.slice(0, fim) : resto;
}

/**
 * Uma linha do fonte, sem o comentario dela.
 *
 * @param {string} fonte O arquivo inteiro.
 * @param {RegExp} padrao O que procurar.
 * @returns {string|null} A primeira linha de codigo que casa.
 */
export function linhaDeCodigo(fonte, padrao) {
  for (const linha of soCodigo(fonte).split("\n")) {
    if (padrao.test(linha)) return linha.trim();
  }
  return null;
}
