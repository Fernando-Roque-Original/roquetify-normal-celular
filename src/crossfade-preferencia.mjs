// A PREFERENCIA de crossfade — quantos segundos, e se esta ligado.
//
// ===========================================================================
// O QUE ESTE MODULO DECIDE, e o que ele NAO decide
// ===========================================================================
// Ele guarda UM numero (segundos) e responde duas perguntas:
//   1. o crossfade esta ligado?
//   2. quantos segundos, JA limitados ao que a faixa suporta?
//
// **Ele nao toca em audio.** Quem faz o fade e o `crossfade-audio.mjs`; quem
// decide a hora e o `crossfade-controle.mjs`. Aqui so mora a escolha do
// usuario, com a mesma disciplina do `carregarEQ`: entrada corrompida vira o
// padrao, nunca um erro.
//
// ===========================================================================
// O PADRAO E DESLIGADO — e isso e deliberado
// ===========================================================================
// Fonte: `nukeop/nuclear` (AGPL-3.0, lido como referencia de UX) —
// `DEFAULT_CROSSFADE_MS = 0`. E o Gapless-5 (MIT) confirma o mesmo principio:
// o crossfade so acontece em TRANSICAO, nunca ao iniciar a reproducao.
//
// E ha uma razao mais forte, que e deste projeto: ligar o Web Audio **muda o
// caminho do audio**. `createMediaElementSource` faz o som sair pela
// AudioContext, e a partir dai `audio.volume` para de ter efeito. Ligar isso
// por padrao, para todo mundo, seria mexer no som de quem nao pediu.
//
// **Quem quiser crossfade, liga.**
import { SEGUNDOS_MAX, normalizarSegundos } from './crossfade.mjs?v=73';

/** A chave no localStorage. O prefixo segue o padrao do projeto. */
export const CHAVE_CROSSFADE = 'roquetify:crossfade';

/** O padrao: desligado. Ver o comentario do topo. */
export const PADRAO = Object.freeze({ segundos: 0 });

/**
 * Le a preferencia salva.
 *
 * Nunca lanca e nunca devolve `NaN` — o mesmo contrato do `carregarEQ`. Um
 * `localStorage` corrompido faz o crossfade voltar ao padrao, que e DESLIGADO:
 * o pior caso e nao ter crossfade, nunca ter um fade com duracao invalida.
 *
 * ===========================================================================
 * POR QUE A VALIDACAO DE TIPO FICA AQUI, e nao no `normalizarSegundos`
 * ===========================================================================
 * MEDIDO: `{"segundos": true}` virava **1**. `Number(true) === 1`, e o
 * `normalizarSegundos` do `crossfade.mjs` aceita qualquer coisa conversivel —
 * o contrato DELE e achatar um numero, e 30 testes o definem assim.
 *
 * **Mas um `true` no storage nao e um numero.** Escrito por uma versao futura,
 * ou por corrupcao, ele viraria **1 segundo de crossfade que o usuario nunca
 * pediu** — e o sintoma seria um fade curto, quase inaudivel, sem causa
 * aparente.
 *
 * **A validacao de tipo pertence a quem le dado EXTERNO**, e nao a quem achata
 * numero. Por isso ela esta aqui: `segundos` so passa se for `typeof number`.
 */
export function carregarCrossfade(storage) {
  if (!storage) return { ...PADRAO };
  let bruto;
  try { bruto = storage.getItem(CHAVE_CROSSFADE); } catch { return { ...PADRAO }; }
  if (!bruto) return { ...PADRAO };

  let dados;
  try { dados = JSON.parse(bruto); } catch { return { ...PADRAO }; }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return { ...PADRAO };

  // O TIPO. Sem esta guarda, `true` vira 1 e `"6"` vira 6 — dois valores que
  // nunca foram escolhidos pelo usuario.
  if (typeof dados.segundos !== 'number') return { ...PADRAO };

  return { segundos: normalizarSegundos(dados.segundos) };
}

/** Salva a preferencia. Devolve o que foi gravado, ja normalizado. */
export function salvarCrossfade(storage, estado) {
  const limpo = { segundos: normalizarSegundos(estado?.segundos) };
  try { storage?.setItem(CHAVE_CROSSFADE, JSON.stringify(limpo)); } catch { /* cota cheia */ }
  return limpo;
}

/**
 * O crossfade esta LIGADO?
 *
 * Um numero so: `0` (ou invalido) significa desligado. Nao ha um booleano
 * separado de proposito — dois campos podem divergir ("ligado" com 0 segundo),
 * e a divergencia nao teria sintoma claro.
 */
export function estaLigado(estado) {
  return normalizarSegundos(estado?.segundos) > 0;
}

/**
 * Os segundos EFETIVOS para uma faixa, ja limitados.
 *
 * MOTIVO MEDIDO: o Gapless-5 (`setCrossfade`) avisa e corrige quando
 * `crossfadeIn + crossfadeOut > duracao` — 12 s de fade numa faixa de 15 s
 * fariam entrada e saida se sobreporem, e a faixa **nunca** tocaria em volume
 * cheio.
 *
 * Devolve `0` quando a faixa e ao vivo ou a duracao e desconhecida: **nao ha
 * "faltando N segundos" num stream que nao termina.**
 */
export function segundosEfetivos(estado, { duracaoSegundos, isLive } = {}) {
  if (!estaLigado(estado)) return 0;
  if (isLive) return 0;
  const pedido = normalizarSegundos(estado.segundos);
  const d = Number(duracaoSegundos);
  // Duracao desconhecida: nao da para limitar contra um numero que nao existe,
  // e inventar um seria pior. O crossfade simplesmente nao acontece.
  if (!Number.isFinite(d) || d <= 0) return 0;
  // O teto e metade da faixa — o mesmo clamp do Gapless-5.
  return Math.min(pedido, d / 2);
}
