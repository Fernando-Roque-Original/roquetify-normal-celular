/**
 * language: JavaScript (ESM) — QUE formato de audio, e sem tocar no Node
 * file: src/formato-de-audio.mjs
 *
 * ===========================================================================
 * PORQUE ESTE MODULO ESTA' EM `src/` E NAO EM `electron/`
 * ===========================================================================
 * *A 1a versao punha o `normalizarFormato` no `electron/converter-audio.mjs`* —
 * *e o `app.js` (o RENDERER) importava-o dali.*
 *
 * ***O `sw.test.js` apanhou o sintoma:***
 *
 *     AssertionError: o pre-cache precisa conter exatamente as URLs usadas
 *       - 'https://roquetify.test/electron/converter-audio.mjs'
 *
 * ***E o sintoma era a ponta de um defeito maior:*** *o `converter-audio.mjs`
 * importa `node:fs`, `node:child_process`, `node:os` e `node:path`* — *o
 * **renderer nao pode** importar nada disso.* *No browser isto rebentava com
 * «Cannot resolve module node:fs», *e so' nao rebentou porque o teste do `SHELL`
 * falhou primeiro.*
 *
 * ---------------------------------------------------------------------------
 * A DIVISAO, e ela e' a mesma da casa
 * ---------------------------------------------------------------------------
 *     src/formato-de-audio.mjs ....... a REGRA (puro, 0 imports)
 *     electron/converter-audio.mjs ... a REGRA + a linha de comando do ffmpeg
 *
 * *O `app.js` importa **este**; o `main.mjs` importa **o outro** —* *e o outro
 * reexporta este, logo a regra continua num sitio so'.*
 *
 * ===========================================================================
 */

/** *Os dois formatos. *O **MP3** e' a omissao — *o operador nao conseguia ouvir o m4a.* */
export const FORMATOS_DE_AUDIO = Object.freeze(["mp3", "m4a"]);

/**
 * ***Normaliza o formato pedido.***
 *
 * *Aceita o nome antigo `aac` (que e' o codec, nao o container) e cai em `mp3`
 * para qualquer valor estranho* — *porque o utilizador **ja'** demonstrou que o
 * m4a nao lhe serve, e nao o vamos privar do mp3 por causa de um typo.*
 */
export function normalizarFormato(valor) {
  const v = String(valor ?? "").trim().toLowerCase();
  if (v === "m4a" || v === "mp4" || v === "aac") return "m4a";
  return "mp3";
}

/** *A extensao que o ficheiro gravado vai levar.* */
export function extensaoDoFormato(valor) {
  return normalizarFormato(valor);
}

/**
 * ***A frase que explica o custo de cada formato.***
 *
 * *O MP3 e' uma SEGUNDA geracao de compressao* — *medido: 3,25 MB de m4a viram
 * 4,82 MB de mp3, e o audio ja' tinha perdido uma vez.* *Dizer isto e' o minimo:
 * quem escolhe MP3 tem de saber que paga em qualidade.*
 */
export function fraseDoFormato(valor) {
  if (normalizarFormato(valor) === "m4a") {
    return "M4A: melhor qualidade e sem recompressão, mas alguns leitores antigos não abrem.";
  }
  return "MP3: abre em qualquer leitor. O áudio é recomprimido — o arquivo fica maior e perde um pouco.";
}
