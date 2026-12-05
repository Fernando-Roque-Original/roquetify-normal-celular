// JavaScript ES2022 — EQ de 10 bandas: normalizacao, presets e ganhos.
//
// ===========================================================================
// POR QUE A MATEMATICA FICA SEPARADA DA WEB AUDIO API
// ===========================================================================
// O equalizador tem duas metades:
//
//   1. QUAIS ganhos, para QUAIS bandas, com QUE limites  <- este arquivo
//   2. criar os filtros e liga-los ao <audio>            <- app.js
//
// A metade 1 e a que tem regra e a que erra: valor fora do intervalo, preset
// desconhecido, `localStorage` corrompido, banda faltando. Ela e testavel sem
// navegador, e por isso vive aqui — mesmo padrao de `fila-reordenavel.mjs` e
// `download-nome.mjs`.
//
// A metade 2 e chata e sem regra: se a API existe, cria os nos; se nao existe,
// o EQ simplesmente nao liga e o audio continua funcionando. **O EQ nunca pode
// ser a razao de uma musica nao tocar.**
//
// ===========================================================================
// AS 10 BANDAS
// ===========================================================================
// Sao as do equalizador grafico classico de 10 faixas — o mesmo conjunto que
// aparelhos de som usam ha decadas, e o que as pessoas reconhecem. Frequencias
// em Hz, tipo `peaking` (sino) exceto as pontas:
//
//   31   62   125   250   500   1k   2k   4k   8k   16k
//
// A primeira e a ultima sao `lowshelf` e `highshelf`: um sino em 31 Hz
// atenuaria tambem tudo abaixo dele, que nao esta sendo processado. Com
// prateleira, o extremo age sobre toda a faixa que sobra.

import {
  PRESETS_ESTUDIO,
  EFEITOS_DSP,
  calcularFatoresQ,
  calcularHeadroomEQ,
  validarEfeitoDSP,
} from './equalizador-dsp.mjs';

/** As 10 bandas, em Hz. Indice 0 = grave, indice 9 = agudo. */
export const BANDAS = Object.freeze([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);

/** Fatores Q ideais por largura de banda em oitavas (10 bandas ISO). */
export const FATORES_Q_BANDAS = Object.freeze(calcularFatoresQ(BANDAS));

/** Limite de ganho por banda, em dB. Simetrico e igual para todas. */
export const GANHO_MINIMO = -12;
export const GANHO_MAXIMO = 12;

/** Fator Q dos filtros. 1.0 e o valor classico de EQ grafico de oitava. */
export const Q_PADRAO = 1.0;

export const CHAVE_EQ = "roquetify:equalizador:v1";

/**
 * Presets.
 *
 * Cada um e uma lista de 10 ganhos, na ordem de `BANDAS`. Os valores nao sao
 * inventados: seguem a forma que cada preset tem em equalizadores comerciais —
 * "rock" com V suave nos medios, "vocal" com presenca em 2-4 kHz, "baixo" com
 * realce progressivo nos graves.
 *
 * `plano` e o padrao: tudo em 0. E o estado que NAO altera o audio — e o unico
 * em que o EQ pode ser considerado "desligado" sem desligar nada.
 */
export const PRESETS = Object.freeze({
  plano:    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  rock:     [5, 4, 2, -1, -3, -2, 1, 3, 4, 4],
  pop:      [-1, 0, 2, 4, 4, 3, 1, -1, -1, -1],
  baixo:    [8, 7, 5, 2, 0, 0, 0, 0, 0, 0],
  vocal:    [-3, -2, 0, 2, 4, 4, 3, 2, 1, 0],
  agudo:    [0, 0, 0, 0, 0, 1, 3, 5, 6, 7],
  eletronico: [6, 5, 3, 0, -2, 0, 1, 3, 5, 6],
  acustico: [3, 2, 1, 0, 1, 2, 2, 2, 1, 1],
});

/** Os nomes, na ordem em que a interface deve mostrar. */
export const NOMES_DE_PRESET = Object.freeze(Object.keys(PRESETS));

/**
 * Curvas de estudio completas (15 curvas Nora/Vocard/spotifast + 3 curvas
 * Pedraotify: `grave_pesado`, `rap_hiphop`, `voz_nitida`).
 */
export const PRESETS_ESTUDIO_COMPLETOS = Object.freeze({
  ...PRESETS_ESTUDIO,
  grave_pesado: Object.freeze([7.5, 6.5, 4.5, 2.0, -0.5, -1.0, 0.5, 1.5, 2.5, 2.0]),
  rap_hiphop:   Object.freeze([6.0, 5.0, 2.5, 1.0, -1.5, -0.5, 1.5, 2.5, 3.5, 3.0]),
  voz_nitida:   Object.freeze([-3.5, -2.5, -1.0, 1.5, 3.5, 4.5, 4.0, 2.5, 1.5, 0.5]),
});

/** Nomes dos presets estendidos de estudio. */
export const NOMES_PRESETS_ESTUDIO = Object.freeze(Object.keys(PRESETS_ESTUDIO_COMPLETOS));

export { PRESETS_ESTUDIO, EFEITOS_DSP, calcularFatoresQ, calcularHeadroomEQ, validarEfeitoDSP };

function ehPresetConhecido(nome) {
  return (
    Object.prototype.hasOwnProperty.call(PRESETS, nome) ||
    Object.prototype.hasOwnProperty.call(PRESETS_ESTUDIO_COMPLETOS, nome)
  );
}

function curvaDoPreset(nome) {
  if (Object.prototype.hasOwnProperty.call(PRESETS, nome)) return PRESETS[nome];
  if (Object.prototype.hasOwnProperty.call(PRESETS_ESTUDIO_COMPLETOS, nome)) {
    return PRESETS_ESTUDIO_COMPLETOS[nome];
  }
  return PRESETS.plano;
}

/** Arredonda para 1 casa: 0,5 dB e o passo que a interface usa. */
function arredondar(valor) {
  return Math.round(valor * 10) / 10;
}

/**
 * Um ganho valido fica no intervalo e e finito. Senao, 0.
 *
 * O `typeof` antes do `Number` NAO e paranoia: `Number(true) === 1` e
 * `Number(false) === 0`, entao um booleano vindo de dado corrompido passaria
 * como ganho de 1 dB — um valor que o usuario nunca escolheu. O teste
 * `equalizador.test.js` pegou exatamente isso.
 *
 * String e aceita de proposito: um `<input type="range">` devolve string, e
 * recusa-la obrigaria cada chamador a converter.
 */
export function normalizarGanho(valor) {
  if (typeof valor === 'boolean' || valor === null || valor === undefined) return 0;
  const n = Number(valor);
  if (!Number.isFinite(n)) return 0;
  return arredondar(Math.min(GANHO_MAXIMO, Math.max(GANHO_MINIMO, n)));
}

/**
 * Normaliza a lista inteira.
 *
 * SEMPRE devolve 10 numeros, na ordem de `BANDAS`. Lista curta e completada
 * com 0; lista longa e cortada. Isso e proposital: um estado de EQ com menos
 * de 10 bandas faria a interface mostrar menos sliders que o audio processa —
 * e o usuario acharia que a banda sumiu.
 */
export function normalizarGanhos(lista) {
  const entrada = Array.isArray(lista) ? lista : [];
  return BANDAS.map((_, i) => normalizarGanho(entrada[i] ?? 0));
}

/**
 * Le o estado guardado, com tolerancia total a lixo.
 *
 * `localStorage` corrompido, versao antiga, JSON invalido, tipo errado — tudo
 * cai no estado padrao. Nunca lanca: um EQ quebrado nao pode impedir o app de
 * abrir.
 */
export function carregarEQ(storage) {
  const padrao = { preset: 'plano', ganhos: [...PRESETS.plano], ativo: false };
  if (!storage) return padrao;
  let bruto;
  try { bruto = storage.getItem(CHAVE_EQ); } catch { return padrao; }
  if (!bruto) return padrao;

  let dados;
  try { dados = JSON.parse(bruto); } catch { return padrao; }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return padrao;

  const preset = ehPresetConhecido(dados.preset) ? dados.preset : 'plano';
  // `ganhos` guardados vencem o preset: o usuario pode ter ajustado uma banda
  // depois de escolher "rock", e perder esse ajuste ao reabrir seria errado.
  const ganhos = Array.isArray(dados.ganhos) ? normalizarGanhos(dados.ganhos) : [...curvaDoPreset(preset)];
  return { preset, ganhos, ativo: dados.ativo === true };
}

/** Grava. Devolve `false` quando o storage recusa — quem chama decide avisar. */
export function salvarEQ(storage, estado) {
  if (!storage) return false;
  const limpo = {
    preset: ehPresetConhecido(estado?.preset) ? estado.preset : 'plano',
    ganhos: normalizarGanhos(estado?.ganhos),
    ativo: estado?.ativo === true,
  };
  try { storage.setItem(CHAVE_EQ, JSON.stringify(limpo)); return true; } catch { return false; }
}

/** Os ganhos de um preset nomeado (classico ou estudio), ou `plano` se nao existir. */
export function obterGanhosDoPreset(nome) {
  return [...curvaDoPreset(nome)];
}

/** Alias historico para `obterGanhosDoPreset`. */
export function ganhosDoPreset(nome) {
  return obterGanhosDoPreset(nome);
}

/**
 * O EQ esta fazendo algo?
 *
 * Existe porque "ligado" e "audivel" sao coisas diferentes: com todas as
 * bandas em 0, o EQ ligado nao altera nada. A interface usa isto para nao
 * prometer efeito onde nao ha.
 */
export function eqTemEfeito(estado) {
  if (!estado?.ativo) return false;
  return normalizarGanhos(estado.ganhos).some((g) => g !== 0);
}

/** Descreve o estado numa frase — para o leitor de tela e para o `notify`. */
export function descreverEQ(estado) {
  if (!estado?.ativo) return 'Equalizador desligado.';
  const ganhos = normalizarGanhos(estado.ganhos);
  if (!ganhos.some((g) => g !== 0)) return `Equalizador ligado, sem alteração (${estado.preset}).`;
  const ajustadas = ganhos
    .map((g, i) => ({ hz: BANDAS[i], g }))
    .filter(({ g }) => g !== 0)
    .map(({ hz, g }) => `${hz >= 1000 ? hz / 1000 + 'k' : hz}Hz ${g > 0 ? '+' : ''}${g}`)
    .join(', ');
  return `Equalizador ligado (${estado.preset}): ${ajustadas}.`;
}
