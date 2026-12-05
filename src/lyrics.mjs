/**
 * Converte LRC em linhas { time, text } (segundos). O último offset válido
 * desloca todos os tempos em milissegundos, inclusive linhas anteriores a ele.
 * Na convenção LRC, offset positivo antecipa a exibição e negativo a atrasa.
 */
export function parseSyncedLyrics(value) {
  const linhas = String(value ?? "").split(/\r?\n/);
  let offset = 0;
  for (const linha of linhas) {
    const match = linha.trim().match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (match && Number.isFinite(Number(match[1]))) offset = Number(match[1]) / 1000;
  }

  const resultado = [];
  for (const linha of linhas) {
    const conteudo = linha.trim();
    const prefixo = conteudo.match(/^(?:\[\d{1,3}:\d{2}(?:[.,]\d+|:\d{2})?\])+/);
    if (!prefixo) continue;
    // Enhanced LRC tem marcas por palavra. A interface atual sincroniza linhas;
    // removemos apenas as marcas reconhecidas, mantendo o texto e os tempos da linha.
    const text = conteudo.slice(prefixo[0].length)
      .replace(/<\d{1,3}:[0-5]\d(?:[.,]\d+|:\d{2})?>/g, "").trim() || "♪";
    for (const match of prefixo[0].matchAll(/\[(\d{1,3}):(\d{2})(?:[.,](\d+)|:(\d{2}))?\]/g)) {
      const segundos = Number(match[2]) + (match[3] ? Number(`0.${match[3]}`) : match[4] ? Number(match[4]) / 100 : 0);
      if (segundos >= 60) continue;
      resultado.push({ time: Math.max(0, Number(match[1]) * 60 + segundos - offset), text });
    }
  }
  return resultado.sort((left, right) => left.time - right.time);
}

const PADRAO_CARIMBO_PALAVRA = /<(\d{1,3}):([0-5]\d)(?:[.,](\d+)|:(\d{2}))?>/g;
const PADRAO_APENAS_SIMBOLOS_INSTRUMENTAIS = /^[♪♫♬♩•·….\-—–\s]+$/u;
const DURACAO_ULTIMA_LINHA_PADRAO_SEG = 4.5;

function extrairOffsetSegundos(linhas) {
  let offset = 0;
  for (const linha of linhas) {
    const match = linha.trim().match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (match && Number.isFinite(Number(match[1]))) {
      offset = Number(match[1]) / 1000;
    }
  }
  return offset;
}

function segundosDoMatch(minStr, segStr, fracStr, centStr) {
  const segundos = Number(segStr) + (fracStr ? Number(`0.${fracStr}`) : centStr ? Number(centStr) / 100 : 0);
  if (!Number.isFinite(segundos) || segundos >= 60) return null;
  return Number(minStr) * 60 + segundos;
}

/**
 * Indica se a linha representa um interlúdio instrumental (vazia ou apenas símbolos musicais).
 * @param {{ instrumental?: boolean, text?: string }|string|null|undefined} linha
 * @returns {boolean}
 */
export function ehLinhaInstrumental(linha) {
  if (!linha) return true;
  if (typeof linha === "object" && linha.instrumental === true) return true;
  const texto = typeof linha === "string" ? linha : String(linha.text ?? "");
  const limpo = texto.trim();
  if (!limpo) return true;
  return PADRAO_APENAS_SIMBOLOS_INSTRUMENTAIS.test(limpo);
}

/**
 * Faz parse de Enhanced LRC com carimbos por palavra (`<mm:ss.xx>` / `<mm:ss.xxx>`)
 * e também aceita LRC padrão (com `palavras: []`).
 * @param {string} lrcText
 * @returns {Array<{ time: number, fim: number, text: string, palavras: Array<{ time: number, text: string }>, instrumental: boolean }>}
 */
export function parseWordSyncedLyrics(lrcText) {
  const linhas = String(lrcText ?? "").split(/\r?\n/);
  const offset = extrairOffsetSegundos(linhas);
  const resultado = [];

  for (const linha of linhas) {
    const conteudo = linha.trim();
    const prefixo = conteudo.match(/^(?:\[\d{1,3}:\d{2}(?:[.,]\d+|:\d{2})?\])+/);
    if (!prefixo) continue;

    const temposLinha = [];
    for (const match of prefixo[0].matchAll(/\[(\d{1,3}):(\d{2})(?:[.,](\d+)|:(\d{2}))?\]/g)) {
      const tempoBruto = segundosDoMatch(match[1], match[2], match[3], match[4]);
      if (tempoBruto === null) continue;
      temposLinha.push(Math.max(0, tempoBruto - offset));
    }
    if (temposLinha.length === 0) continue;

    const corpo = conteudo.slice(prefixo[0].length);
    const marcasPalavra = [];
    for (const m of corpo.matchAll(PADRAO_CARIMBO_PALAVRA)) {
      const tempoBruto = segundosDoMatch(m[1], m[2], m[3], m[4]);
      if (tempoBruto === null) continue;
      marcasPalavra.push({
        time: Math.max(0, tempoBruto - offset),
        inicio: m.index,
        fim: m.index + m[0].length,
      });
    }

    const textoLimpo = corpo.replace(PADRAO_CARIMBO_PALAVRA, "").trim();
    const text = textoLimpo || "♪";
    const instrumental = ehLinhaInstrumental(textoLimpo);
    const baseTempo = temposLinha[0];

    for (const tempoLinha of temposLinha) {
      const deslocamento = tempoLinha - baseTempo;
      const palavras = [];
      let fimExplicito = null;

      if (marcasPalavra.length > 0 && !instrumental) {
        const antesPrimeira = corpo.slice(0, marcasPalavra[0].inicio).trim();
        if (antesPrimeira) {
          palavras.push({ time: tempoLinha, text: antesPrimeira });
        }

        for (let i = 0; i < marcasPalavra.length; i += 1) {
          const atual = marcasPalavra[i];
          const proximaMarca = marcasPalavra[i + 1];
          const trecho = corpo.slice(atual.fim, proximaMarca ? proximaMarca.inicio : corpo.length).trim();
          const tempoPalavra = Math.max(0, atual.time + deslocamento);
          if (trecho) {
            palavras.push({ time: tempoPalavra, text: trecho });
          } else if (i === marcasPalavra.length - 1) {
            fimExplicito = tempoPalavra;
          }
        }
      }

      resultado.push({
        time: tempoLinha,
        fim: fimExplicito,
        text,
        palavras,
        instrumental,
      });
    }
  }

  resultado.sort((left, right) => left.time - right.time);

  for (let i = 0; i < resultado.length; i += 1) {
    const atual = resultado[i];
    const proxima = resultado[i + 1];
    if (proxima && Number.isFinite(proxima.time)) {
      atual.fim = Math.max(atual.time, proxima.time);
    } else if (!Number.isFinite(atual.fim) || atual.fim <= atual.time) {
      const ultimaPalavra = atual.palavras[atual.palavras.length - 1];
      const baseFim = atual.time + DURACAO_ULTIMA_LINHA_PADRAO_SEG;
      atual.fim = ultimaPalavra ? Math.max(baseFim, ultimaPalavra.time + 1) : baseFim;
    }
  }

  return resultado;
}

/**
 * Calcula progresso [0..1] da linha ativa e índice da palavra ativa (-1 quando não há palavras).
 * @param {Array<{ time: number, fim?: number, palavras?: Array<{ time: number, text: string }> }>} linhas
 * @param {number} indiceAtivo
 * @param {number} tempoAtualSec
 * @returns {{ progresso: number, indicePalavraAtiva: number }}
 */
export function progressoDaLinha(linhas, indiceAtivo, tempoAtualSec) {
  if (
    !Array.isArray(linhas) ||
    !Number.isInteger(indiceAtivo) ||
    indiceAtivo < 0 ||
    indiceAtivo >= linhas.length ||
    !Number.isFinite(tempoAtualSec)
  ) {
    return { progresso: 0, indicePalavraAtiva: -1 };
  }

  const linha = linhas[indiceAtivo];
  const proxima = linhas[indiceAtivo + 1] ?? null;
  const palavras = Array.isArray(linha?.palavras) ? linha.palavras : [];

  if (palavras.length > 0) {
    let indicePalavraAtiva = -1;
    for (let i = 0; i < palavras.length; i += 1) {
      if (Number.isFinite(palavras[i]?.time) && palavras[i].time <= tempoAtualSec) {
        indicePalavraAtiva = i;
      }
    }

    const inicio = Number.isFinite(palavras[0]?.time)
      ? palavras[0].time
      : (Number.isFinite(linha?.time) ? linha.time : 0);
    const ultimaPalavraTime = Number.isFinite(palavras[palavras.length - 1]?.time)
      ? palavras[palavras.length - 1].time
      : inicio;

    let fim;
    if (proxima && Number.isFinite(proxima.time) && proxima.time > inicio) {
      fim = Math.max(proxima.time, ultimaPalavraTime);
    } else if (Number.isFinite(linha?.fim) && linha.fim > inicio) {
      fim = Math.max(linha.fim, ultimaPalavraTime);
    } else {
      fim = Math.max(inicio + DURACAO_ULTIMA_LINHA_PADRAO_SEG, ultimaPalavraTime + 1);
    }

    const duracao = fim - inicio;
    const progresso = duracao > 0
      ? Math.max(0, Math.min(1, (tempoAtualSec - inicio) / duracao))
      : (tempoAtualSec >= inicio ? 1 : 0);

    return { progresso, indicePalavraAtiva };
  }

  const inicio = Number.isFinite(linha?.time) ? linha.time : 0;
  let fim;
  if (proxima && Number.isFinite(proxima.time) && proxima.time > inicio) {
    fim = proxima.time;
  } else if (Number.isFinite(linha?.fim) && linha.fim > inicio) {
    fim = linha.fim;
  } else {
    fim = inicio + DURACAO_ULTIMA_LINHA_PADRAO_SEG;
  }

  const duracao = fim - inicio;
  const progresso = duracao > 0
    ? Math.max(0, Math.min(1, (tempoAtualSec - inicio) / duracao))
    : (tempoAtualSec >= inicio ? 1 : 0);

  return { progresso, indicePalavraAtiva: -1 };
}
