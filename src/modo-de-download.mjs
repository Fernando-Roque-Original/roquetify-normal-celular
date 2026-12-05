/**
 * language: JavaScript (ESM) — o que cada modo de download grava
 * file: src/modo-de-download.mjs
 *
 * ===========================================================================
 * DOIS MODOS, E A CORRECCAO DO OPERADOR
 * ===========================================================================
 * *O operador, depois de testar a app:*
 *
 * > ### ***«local era para poder escutar offline e em cache tbm entao nao faz
 * > ### sentido ai»***
 *
 * ***Ele tem razao, e o erro foi meu.*** *A 1a versao tinha **tres** modos, e o
 * do meio dizia:*
 *
 *     «local» ....... arquivo em Downloads, e ***NAO*** toca offline
 *
 * *Isso criou um estado que nao serve para nada:* *o utilizador quer o ficheiro
 * **e** quer que toque.* ***O offline e' o objetivo, nao um efeito colateral.***
 *
 * ---------------------------------------------------------------------------
 * AS DUAS OPCOES AGORA
 * ---------------------------------------------------------------------------
 *     «cache» ..... toca sem rede ....... nao ha' ficheiro em disco
 *                                           *(o modo leve)*
 *     «arquivo» ... toca sem rede ....... e ha' ficheiro em Downloads
 *                                           *(o completo — grava os DOIS)*
 *
 * ***A invariante que impede o defeito de voltar:*** *gravar o arquivo **implica**
 * gravar o cache.* *Nao existe download de ficheiro que deixe a faixa sem rede.*
 *
 * *Ela esta' fixada em `test/modo-de-download.test.js`, no teste
 * «gravar arquivo IMPLICA gravar cache, sempre».*
 */

/** *Os dois modos, e **nesta ordem** — *a do `<select>` e a do menu da faixa.* */
export const MODOS_DE_DOWNLOAD = Object.freeze(['cache', 'arquivo']);

/** *O modo que nao perde nada — *e o valor por omissao.* */
export const MODO_POR_OMISSAO = 'arquivo';

/**
 * ***Normaliza o que vier do armazenamento.***
 *
 * ***Os nomes antigos ainda existem em `localStorage`*** *— *quem tinha
 * `"ambos"` ou `"local"` guardado passa a `"arquivo"`, que grava os dois.*
 * *Nunca um ficheiro que nao toca.*
 */
export function normalizarModoDeDownload(valor) {
  const v = String(valor ?? '').trim().toLowerCase();
  if (v === 'cache') return 'cache';
  // *«arquivo» e' o novo nome; «ambos» e «local» sao os antigos — *os tres
  // querem dizer «grava tudo», e os dois ultimos com um significado diferente
  // do que tinham antes, para nao deixar ninguem sem offline.*
  return 'arquivo';
}

/**
 * ***O que este modo manda gravar.***
 *
 * *Devolve os dois booleanos que o `downloadTrack` usa.*
 * ***A invariante:*** *se `arquivo` for `true`, `cache` tambem e'.*
 */
export function oQueGravar(modo) {
  const escolhido = normalizarModoDeDownload(modo);
  const arquivo = escolhido === 'arquivo';
  return {
    // ***gravar o arquivo implica o cache*** — *e' o que o operador pediu*
    cache: true,
    arquivo,
  };
}

/**
 * ***A frase que diz o que fica gravado.***
 *
 * *Sao as mesmas no `<select>` das Preferencias e no menu da faixa* *— *duas
 * frases diferentes para o mesmo modo fariam o utilizador perguntar qual e' a
 * certa.*
 *
 * ***E nenhuma pode dizer «nao toca offline»*** *— *era o defeito do modo
 * «local» que o operador mandou embora.* *O teste verifica-o.*
 */
export function fraseDoModo(modo) {
  const escolhido = normalizarModoDeDownload(modo);
  if (escolhido === 'cache') {
    return 'Só no cache: a faixa toca sem rede, mas não há arquivo em disco.';
  }
  return 'Cache e arquivo: a faixa toca sem rede e o arquivo fica em Downloads.';
}

/**
 * ***O rotulo curto de cada modo*** *— *o que cabe no menu e no `<option>`.*
 */
export const ROTULOS_DE_MODO = Object.freeze({
  cache: 'Só no cache (toca offline, sem arquivo)',
  arquivo: 'Cache + arquivo (toca offline e fica em Downloads)',
});
