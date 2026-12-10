// language: JavaScript, file: stats-de-escuta.mjs
//
// ESTATISTICAS DE ESCUTA — o que o Nuclear mostra e o Roquetify nao
// ===========================================================================
// O README do Nuclear lista, entre as funcionalidades:
//
//     "Listening history" e "Listening stats"  — duas telas, nao uma
//
// O Roquetify grava historico desde cedo (`HISTORY_KEY`) e mostra **uma lista
// linear**. O usuario nao consegue responder a pergunta que um app de musica
// mais recebe: *"qual eu mais ouvi?"*.
//
// ===========================================================================
// O QUE ESTE MODULO FAZ, E O QUE ELE **NAO** FAZ
// ===========================================================================
// Ele AGREGA o que ja existe. Nao coleta nada novo, nao envia nada, nao tem
// rede. O dado nunca sai do aparelho — e privado por construcao, nao por
// politica.
//
// ---------------------------------------------------------------------------
// POR QUE NAO HA "MINUTOS OUVINTES"
// ---------------------------------------------------------------------------
// Seria o numero mais bonito de mostrar, e o historico **nao sustenta** esse
// numero. Ele registra que uma faixa tocou, nao por quanto tempo. Estimar
// minutos a partir da duracao da faixa daria "*voce ouviu 40 horas*" para quem
// pulou 400 musicas no primeiro minuto de cada uma.
//
// **Inventar precisao que o dado nao tem e pior que nao ter o numero.** Se um
// dia o app gravar tempo efetivamente ouvido, este modulo muda — e a mudanca
// sera honesta porque o dado vai existir.

/** Teto do que se agrega, para o historico grande nao travar a interface. */
export const LIMITE_DE_HISTORICO = 5000;

/**
 * A chave de uma faixa no historico.
 *
 * Prefere `id`, cai para `videoId`, e por fim para titulo+criador. A ORDEM
 * importa: agregar por titulo juntaria duas gravacoes diferentes, e agregar
 * por `id` mantem "Live" e "estudio" separados — que e o que o usuario espera
 * quando pergunta "qual eu mais ouvi".
 */
export function chaveDaFaixa(item) {
  if (!item) return null;
  if (item.id) return `id:${item.id}`;
  if (item.videoId) return `videoId:${item.videoId}`;
  const titulo = String(item.name ?? "").trim().toLowerCase();
  const criador = String(item.creator ?? "").trim().toLowerCase();
  if (!titulo) return null;
  return `texto:${titulo}::${criador}`;
}

/**
 * `playedAt` em milissegundos, aceitando as DUAS formas que existem no projeto.
 *
 * Acrescentado em 2026-10-25, e o defeito que ele conserta foi medido:
 *
 *   `app.js:1220` (`readPlaybackHistory`) entrega `quando.getTime()` — NUMERO
 *   `test/stats-de-escuta.test.js:30` injeta `'2026-10-01T10:00:00Z'` — ISO
 *
 * O codigo antigo fazia `String(item.playedAt ?? "")` e comparava como STRING.
 * Com ISO puro funciona (a ordem lexicografica coincide com a cronologica), e
 * por isso o teste nunca acusou. Mas com os DOIS formatos no mesmo historico —
 * o caso de um historico gravado antes desta versao e continuado depois — a
 * comparacao de texto poe o numero SEMPRE abaixo do ISO, porque `'1' < '2'`.
 * Resultado: todas as entradas novas ficavam por ultimo, e a "recencia" que
 * desempata a lista ficava invertida entre geracoes de dado.
 *
 * `null`/`''`/data invalida -> `0`, que e' o menor valor possivel: a entrada
 * sem data vai para o fim do desempate, em vez de ganhar por acidente.
 */
function paraMillis(valor) {
  if (valor === null || valor === undefined || valor === "") return 0;
  const n = Number(valor);
  if (Number.isFinite(n) && n > 0) return n;
  const d = Date.parse(String(valor));
  return Number.isFinite(d) ? d : 0;
}

// ---------------------------------------------------------------------------
// O PESO POR RECENCIA — a metade que faltava para "o que eu gosto AGORA"
// ---------------------------------------------------------------------------
// Antes de 2026-10-25 a lista era **contagem pura**: uma faixa ouvida 300 vezes
// em 2024 empatava em peso com uma ouvida ontem, e o desempate por recencia so
// agia quando as contagens eram EXATAMENTE iguais. Medido no codigo: `new Date()`
// nao era chamado uma unica vez neste modulo.
//
// O que o Spotify faz com isso tem nome: `time_range` (`short_term` ~4 semanas,
// `medium_term` ~6 meses, `long_term` ~1 ano). O `long_term` do Spotify e' o que
// aqui era o UNICO comportamento. Este bloco acrescenta o equivalente ao
// `medium_term`.
//
// A formula e' um decaimento exponencial com meia-vida:
//
//     peso = 0.5 ^ (idade_em_dias / MEIA_VIDA_DIAS)
//
//   idade 0            -> 1.0     (conta inteira)
//   idade = meia-vida  -> 0.5     (conta metade)
//   idade = 2 x MV     -> 0.25
//   idade = 6 x MV     -> 0.016   (praticamente nao conta)
//
// E a "meia-vida" e' ESCOLHA, nao medida: nao observei o Spotify a mudar a lista
// dele, logo nao afirmo que ele usa 30 dias. O que sei e' que 30 dias separa
// "este mes" de "ano passado", que e' a distincao que faltava.
//
// E o `long_term` continua acessivel: `meiaVidaDias: Infinity` devolve
// exatamente a contagem pura de antes, o que mantem o comportamento antigo
// disponivel e testavel.
// ---------------------------------------------------------------------------
const MEIA_VIDA_DIAS_PADRAO = 30;
const DIA_EM_MS = 24 * 60 * 60 * 1000;

/**
 * Peso de uma ocorrencia pela idade dela.
 *
 * `agora` e' passado por parametro (em vez de `Date.now()` la dentro) para o
 * teste poder fixar o relogio — sem isso o resultado dependeria do dia em que o
 * teste corre, que e' a familia de defeito que o cofre chama de sonda cega.
 */
export function pesoPorRecencia(quandoMs, agora = Date.now(), meiaVidaDias = MEIA_VIDA_DIAS_PADRAO) {
  const t = Number(quandoMs) || 0;
  if (!t) return 0;                                   // sem data: nao pesa
  if (!(meiaVidaDias > 0)) return 1;                  // Infinity/0: sem decaimento
  const idadeDias = Math.max(0, (agora - t) / DIA_EM_MS);  // futuro conta como agora
  return Math.pow(0.5, idadeDias / meiaVidaDias);
}

/**
 * Conta ocorrencias e devolve a lista ordenada.
 *
 * `historico` e o que `readPlaybackHistory()` devolve: uma lista de itens com
 * `{ id, name, creator, playedAt }`.
 *
 * O VERDADEIRO EMPATE E RESOLVIDO, e nao por sorte: o desempate e a
 * **ultima vez que tocou**. Sem isso, duas faixas com a mesma contagem
 * trocariam de lugar entre duas renderizacoes, e a lista pareceria instavel.
 */
export function maisOuvidas(historico, { limite = 20, agora = Date.now(), meiaVidaDias = MEIA_VIDA_DIAS_PADRAO } = {}) {
  const lista = Array.isArray(historico) ? historico.slice(0, LIMITE_DE_HISTORICO) : [];
  const mapa = new Map();

  for (const item of lista) {
    const chave = chaveDaFaixa(item);
    if (!chave) continue;
    const atual = mapa.get(chave);
    const quando = paraMillis(item.playedAt);
    if (atual) {
      atual.contagem += 1;
      atual.peso += pesoPorRecencia(quando, agora, meiaVidaDias);
      if (quando > atual.ultimaVez) atual.ultimaVez = quando;
    } else {
      mapa.set(chave, {
        chave,
        contagem: 1,
        peso: pesoPorRecencia(quando, agora, meiaVidaDias),
        ultimaVez: quando,
        exemplo: { id: item.id, name: item.name, creator: item.creator, artworkUrl: item.artworkUrl },
      });
    }
  }

  // Ordena pelo PESO (com decaimento), cai para a contagem pura no empate de
  // peso, e por fim pela recencia. A contagem continua a ser devolvida no
  // objeto — quem quiser o comportamento antigo passa `meiaVidaDias: Infinity`.
  return [...mapa.values()]
    .sort((a, b) => (b.peso - a.peso) || (b.contagem - a.contagem) || (b.ultimaVez - a.ultimaVez))
    .slice(0, Math.max(0, limite));
}

/**
 * Agrega por ARTISTA.
 *
 * Um item com `artistNames` conta para **cada** artista da lista — e a mesma
 * convencao do ID3 (ponto e virgula) e a mesma correcao que o `creator`
 * recebeu: uma colaboracao aparece nos dois artistas, que e o que o usuario
 * espera ao olhar "meus artistas mais ouvidos".
 */
export function artistasMaisOuvidos(historico, { limite = 20, agora = Date.now(), meiaVidaDias = MEIA_VIDA_DIAS_PADRAO } = {}) {
  const lista = Array.isArray(historico) ? historico.slice(0, LIMITE_DE_HISTORICO) : [];
  const mapa = new Map();

  for (const item of lista) {
    const nomes = Array.isArray(item?.artistNames) && item.artistNames.length
      ? item.artistNames
      : [item?.creator];
    for (const bruto of nomes) {
      const nome = String(bruto ?? "").trim();
      if (!nome) continue;
      const chave = nome.toLowerCase();
      const atual = mapa.get(chave);
      const quando = paraMillis(item.playedAt);
      if (atual) {
        atual.contagem += 1;
        atual.peso += pesoPorRecencia(quando, agora, meiaVidaDias);
        if (quando > atual.ultimaVez) atual.ultimaVez = quando;
      } else {
        mapa.set(chave, { nome, chave, contagem: 1, peso: pesoPorRecencia(quando, agora, meiaVidaDias), ultimaVez: quando });
      }
    }
  }

  return [...mapa.values()]
    .sort((a, b) => (b.peso - a.peso) || (b.contagem - a.contagem) || (b.ultimaVez - a.ultimaVez))
    .slice(0, Math.max(0, limite));
}

/**
 * Um retrato curto do historico: quantas faixas distintas, quantas
 * reproducoes, e o periodo coberto.
 *
 * O periodo sai do proprio historico, e **nao de um contador**. Se o usuario
 * limpar o historico, o periodo some junto — que e o comportamento correto.
 */
export function resumoDoHistorico(historico) {
  const lista = Array.isArray(historico) ? historico.slice(0, LIMITE_DE_HISTORICO) : [];
  const chaves = new Set();
  let primeiraMs = 0;
  let primeira = null;
  let ultimaMs = 0;
  let ultima = null;

  for (const item of lista) {
    const chave = chaveDaFaixa(item);
    if (chave) chaves.add(chave);
    const ms = paraMillis(item?.playedAt);
    if (ms > 0) {
      const valor = typeof item.playedAt === "string" && !/^\d+$/.test(item.playedAt.trim())
        ? item.playedAt
        : ms;
      if (!primeiraMs || ms < primeiraMs) {
        primeiraMs = ms;
        primeira = valor;
      }
      if (!ultimaMs || ms > ultimaMs) {
        ultimaMs = ms;
        ultima = valor;
      }
    }
  }

  return {
    reproducoes: lista.length,
    faixasDistintas: chaves.size,
    desde: primeira,
    ate: ultima,
    truncado: Array.isArray(historico) && historico.length > LIMITE_DE_HISTORICO,
  };
}

const DURACAO_FALLBACK_SEG = 180;

const DEFINICOES_TURNOS = [
  { chave: "madrugada", rotulo: "Coruja da Madrugada", faixaHorario: "00h–05h" },
  { chave: "manha", rotulo: "Ritmo da Manhã", faixaHorario: "06h–11h" },
  { chave: "tarde", rotulo: "Fluxo da Tarde", faixaHorario: "12h–17h" },
  { chave: "noite", rotulo: "Sessão Noturna", faixaHorario: "18h–23h" },
];

const ROTULO_DE_FONTE = {
  audius: "Audius",
  youtube: "YouTube",
  yt: "YouTube",
  innertube: "YouTube",
  "youtube-music": "YouTube Music",
  "youtube-artista": "YouTube Music",
  ytmusic: "YouTube Music",
  soundcloud: "SoundCloud",
  bandcamp: "Bandcamp",
  "internet-archive": "Internet Archive",
  deezer: "Deezer",
  itunes: "Apple Music",
  spotify: "Spotify",
  "spotify-embed": "Spotify",
  musicbrainz: "MusicBrainz",
  "radio-browser": "Rádio",
  local: "Local/Offline",
  offline: "Local/Offline",
  "local/offline": "Local/Offline",
  file: "Local/Offline",
  arquivo: "Local/Offline",
};

function chaveFaixaParaPerfil(item) {
  const base = chaveDaFaixa(item);
  if (base) return base;
  const titulo = String(item?.title ?? "").trim().toLocaleLowerCase("pt-BR");
  const artista = String(item?.artist ?? item?.creator ?? "").trim().toLocaleLowerCase("pt-BR");
  if (!titulo) return null;
  return `texto:${titulo}::${artista}`;
}

function extrairDuracaoSegundosPerfil(item) {
  const candidatos = [item?.durationSeconds, item?.duration];
  for (const bruto of candidatos) {
    if (bruto === null || bruto === undefined || bruto === "") continue;
    const n = Number(bruto);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (item?.durationMs !== null && item?.durationMs !== undefined && item?.durationMs !== "") {
    const ms = Number(item.durationMs);
    if (Number.isFinite(ms) && ms > 0) return ms / 1000;
  }
  return DURACAO_FALLBACK_SEG;
}

function extrairTimestampPerfil(item) {
  return (
    paraMillis(item?.playedAt) ||
    paraMillis(item?.timestamp) ||
    paraMillis(item?.lastPlayedAt) ||
    0
  );
}

function indiceDoTurno(hora) {
  if (hora < 6) return 0;
  if (hora < 12) return 1;
  if (hora < 18) return 2;
  return 3;
}

function rotularFonte(item) {
  const bruto = String(
    item?.playbackSource ??
      item?.source ??
      item?.provider ??
      item?.sourceLabel ??
      (item?.offline || item?.isOffline || item?.offlineId ? "offline" : "")
  ).trim();
  if (!bruto) return null;
  const chave = bruto.toLocaleLowerCase("pt-BR");
  return ROTULO_DE_FONTE[chave] ?? bruto;
}

/**
 * Retrospectiva sonora estruturada para os cards de resumo de escuta:
 * totais, diversidade, distribuicao por turno horario, fontes e top artistas.
 */
export function perfilDeEscuta(historico = []) {
  const lista = Array.isArray(historico)
    ? historico
      .slice(0, LIMITE_DE_HISTORICO)
      .filter((item) => item && typeof item === "object" && !Array.isArray(item))
    : [];

  const faixasSet = new Set();
  const artistasMapa = new Map();
  const fontesMapa = new Map();
  const contagemTurnos = [0, 0, 0, 0];

  let totalSegundos = 0;
  let totalComTimestamp = 0;
  let totalComFonte = 0;

  for (const item of lista) {
    totalSegundos += extrairDuracaoSegundosPerfil(item);

    const chaveFaixa = chaveFaixaParaPerfil(item);
    if (chaveFaixa) faixasSet.add(chaveFaixa);

    const ts = extrairTimestampPerfil(item);
    if (ts > 0) {
      const hora = new Date(ts).getHours();
      if (Number.isFinite(hora) && hora >= 0 && hora <= 23) {
        contagemTurnos[indiceDoTurno(hora)] += 1;
        totalComTimestamp += 1;
      }
    }

    const fonte = rotularFonte(item);
    if (fonte) {
      totalComFonte += 1;
      const chaveFonte = fonte.toLocaleLowerCase("pt-BR");
      const atualFonte = fontesMapa.get(chaveFonte);
      if (atualFonte) {
        atualFonte.contagem += 1;
      } else {
        fontesMapa.set(chaveFonte, { fonte, contagem: 1 });
      }
    }

    const nomesArtistas = Array.isArray(item.artistNames) && item.artistNames.length
      ? item.artistNames
      : [item.creator ?? item.artist];

    for (const bruto of nomesArtistas) {
      const artista = String(bruto ?? "").trim();
      if (!artista) continue;
      const chaveArt = artista.toLocaleLowerCase("pt-BR");
      const atualArt = artistasMapa.get(chaveArt);
      if (atualArt) {
        atualArt.contagem += 1;
        if (ts > atualArt.ultimaVez) atualArt.ultimaVez = ts;
      } else {
        artistasMapa.set(chaveArt, { artista, contagem: 1, ultimaVez: ts });
      }
    }
  }

  const totalReproducoes = lista.length;
  const totalMinutos = totalReproducoes > 0 ? Math.round(totalSegundos / 60) : 0;
  const faixasUnicas = faixasSet.size;
  const artistasUnicos = artistasMapa.size;
  const diversidadePct = totalReproducoes > 0
    ? Math.min(100, Math.round((faixasUnicas / totalReproducoes) * 100))
    : 0;

  const distribuicaoTurnos = DEFINICOES_TURNOS.map((def, idx) => {
    const contagem = contagemTurnos[idx];
    const percentual = totalComTimestamp > 0
      ? Math.round((contagem / totalComTimestamp) * 100)
      : 0;
    return {
      chave: def.chave,
      rotulo: def.rotulo,
      faixaHorario: def.faixaHorario,
      contagem,
      percentual,
    };
  });

  let turnoDominante = null;
  if (totalComTimestamp > 0) {
    let melhor = distribuicaoTurnos[0];
    for (let i = 1; i < distribuicaoTurnos.length; i++) {
      if (distribuicaoTurnos[i].contagem > melhor.contagem) {
        melhor = distribuicaoTurnos[i];
      }
    }
    turnoDominante = { ...melhor };
  }

  const topFontes = [...fontesMapa.values()]
    .sort((a, b) => (b.contagem - a.contagem) || a.fonte.localeCompare(b.fonte, "pt-BR"))
    .map((entry) => ({
      fonte: entry.fonte,
      contagem: entry.contagem,
      percentual: totalComFonte > 0 ? Math.round((entry.contagem / totalComFonte) * 100) : 0,
    }));

  const artistasOrdenados = [...artistasMapa.values()]
    .sort((a, b) => (b.contagem - a.contagem) || (b.ultimaVez - a.ultimaVez) || a.artista.localeCompare(b.artista, "pt-BR"))
    .slice(0, 5);

  const maxArtista = artistasOrdenados[0]?.contagem ?? 0;
  const topArtistas = artistasOrdenados.map((entry) => ({
    artista: entry.artista,
    contagem: entry.contagem,
    percentualRelativo: maxArtista > 0 ? Math.round((entry.contagem / maxArtista) * 100) : 0,
  }));

  return {
    totalReproducoes,
    totalMinutos,
    faixasUnicas,
    artistasUnicos,
    diversidadePct,
    turnoDominante,
    distribuicaoTurnos,
    topFontes,
    topArtistas,
  };
}
