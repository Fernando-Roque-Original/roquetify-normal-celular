/**
 * YouTube Music via InnerTube.
 *
 * Resolve áudio de faixa completa sem usar iframe, sem yt-dlp e sem
 * decodificar `signatureCipher`.
 *
 * Por que o client IOS: medido em 10 hits mainstream, o IOS devolveu áudio
 * em 10/10 e sempre com `url` direta (zero `signatureCipher`). O client
 * WEB_REMIX, que o player web usa, devolve UNPLAYABLE. O ANDROID_VR só
 * resolveu 1/10 — cai no LOGIN_REQUIRED em faixas populares.
 *
 * Se um dia o IOS parar de funcionar, o ANDROID assume. Se os dois caírem,
 * o ANDROID_VR ainda serve para parte do acervo.
 */

import https from "node:https";

const INNERTUBE_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
const PLAYER_URL = "https://www.youtube.com/youtubei/v1/player";
const SEARCH_URL = "https://music.youtube.com/youtubei/v1/search";
const NATIVE_FETCH_YT = globalThis.fetch;
const ehFetchNativoYt = () =>
  globalThis.fetch === NATIVE_FETCH_YT || globalThis.fetch?.__roquetifyNativeTap === true;

/**
 * Clients em ordem de confiabilidade medida. Não reordenar sem medir de novo.
 *
 * EXPORTADO de proposito: `canario-innertube.mjs` importa esta lista para
 * testar as MESMAS versoes que o app usa. Um canario que testasse versoes
 * proprias nao protegeria nada — foi exatamente esse descasamento que deixou
 * a cascata apoiada no ANDROID_VR sem ninguem perceber.
 *
 * As versoes abaixo foram MEDIDAS (`varrer-clientes.mjs`). O YouTube
 * aposentou toda a linha 19.x: com 19.45.4 (IOS) e 19.44.38 (ANDROID) o
 * servidor responde HTTP 400 "Precondition check failed". As 20.x respondem.
 */
/**
 * O VISITOR DATA — a peça que faltava para o teto.
 *
 * ATENÇÃO — ESTE VALOR JÁ ESTEVE AUSENTE, E ERA A CAUSA DO CORTE.
 *
 * O googlevideo entregava exatamente 1048576 bytes (8 x 131072) e devolvia
 * HTTP 403 no bloco seguinte, em toda faixa, sempre no mesmo ponto. A sonda
 * que fechou o caso:
 *
 *   VISIONOS SEM visitorData -> status LOGIN_REQUIRED, 0 formatos de áudio
 *   VISIONOS COM visitorData -> status OK, 5 formatos, itag 251
 *                            -> baixou 4031503 de 4031503 bytes, HTTP 206
 *
 * Medido em três faixas, byte a byte contra o `contentLength` declarado:
 *
 *   BK' - Planos             4031503 / 4031503
 *   Planos (feat. Luccas)    4015150 / 4015150
 *   canário (validar-app)    3342889 / 3342889
 *
 * Sem visitorData o servidor trata o pedido como anônimo não verificado e
 * corta a entrega; com ele, entrega o arquivo inteiro. Não é o `n` da
 * assinatura: medimos a mesma URL com quatro jogos de cabeçalho diferentes
 * e ela parou nos mesmos 1048576 bytes. O que muda é a CREDENCIAL do pedido,
 * não o transporte.
 *
 * O valor é um identificador opaco e público, obtido da própria página do
 * YouTube Music — não é conta, não é cookie de sessão e não identifica
 * pessoa. Mesmo assim ele EXPIRA, então `pegarVisitorData` o renova.
 */
let visitorDataCache = "";
let visitorDataObtidoEm = 0;
let visitorDataEmVoo = null;
let visitorDataGeracao = 0;
let visitorDataValidadoGeracao = -1;

const UA_NAVEGADOR =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/26.0 Safari/605.1.15";

/**
 * Quanto tempo um visitorData vale antes de ser renovado.
 *
 * 4 h é o lado CONSERVADOR de uma faixa medida de 4 a 5,5 h. O número vem de
 * fora: o Liner (mesma pilha que a nossa, concorrente direto) usa
 * `SESSION_TTL_MS = 5.5 * 60 * 60 * 1000`. Escolhemos o piso da faixa dele, não
 * o teto, porque o custo dos dois erros é assimétrico:
 *
 *   renovar cedo demais -> uma requisição HTTP extra a cada 4 h (barato)
 *   renovar tarde demais -> o app volta a cortar música (o defeito que passamos
 *                          a rodada inteira consertando)
 *
 * Não existe medição NOSSA de quando este valor expira. Enquanto não houver,
 * declarar o extremo seguro e dizer por quê é mais honesto que chutar o meio.
 */
const TTL_DO_VISITOR_DATA_MS = 4 * 60 * 60 * 1000;
// Limita somente uma requisição travada, nunca o tempo de uso do app.
const PRAZO_DE_REQUISICAO_MS = 10_000;
const PRAZO_PRODUCAO_RAPIDO_MS = 6_500;

function decodificarVisitorData(bruto) {
  let valor = String(bruto ?? "").trim();
  if (valor.includes("%")) {
    try { valor = decodeURIComponent(valor); } catch (erroDecode) { void erroDecode; }
  }
  return valor;
}

/** As duas fontes conhecidas de visitorData, em ordem de preferência. */
const FONTES_DE_VISITOR_DATA = [
  {
    nome: "music.youtube.com",
    url: "https://music.youtube.com/",
    // A home do YT Music traz o valor dentro do JSON de bootstrap (muitas vezes com `%3D%3D`).
    extrair: (texto) => decodificarVisitorData((texto.match(/"visitorData":"([^"]+)"/) ?? [])[1] ?? "")
  },
  {
    // Fonte alternativa, usada pelo Liner e YouTube.js quando a primeira falha.
    // `sw.js_data` responde com prefixo XSSI `)]}'` e JSON estruturado contendo
    // `visitorData` em `data[0][2][0][0][13]`, com fallback por regex `Cgt...`.
    nome: "youtube.com/sw.js_data",
    url: "https://www.youtube.com/sw.js_data",
    headers: { referer: "https://www.youtube.com/sw.js" },
    extrair: (texto) => {
      const limpo = String(texto ?? "").replace(/^\)\]\}'\s*/, "");
      try {
        const dados = JSON.parse(limpo);
        const estruturado = dados?.[0]?.[2]?.[0]?.[0]?.[13];
        if (typeof estruturado === "string" && estruturado.length >= 16) return decodificarVisitorData(estruturado);
      } catch { /* cai no regex */ }
      return decodificarVisitorData(
        (String(texto ?? "").match(/Cgt[a-zA-Z0-9_-]{20,}(?:%[0-9A-Fa-f]{2}|=){0,4}/) ?? [])[0] ?? ""
      );
    }
  }
];

async function pegarVisitorDataViaWebRemix(signal) {
  for (let tentativa = 0; tentativa < 2; tentativa += 1) {
    if (signal?.aborted) return "";
    try {
      const response = await fetch(`${SEARCH_URL}?key=${INNERTUBE_KEY}&prettyPrint=false&alt=json`, {
        method: "POST",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(PRAZO_PRODUCAO_RAPIDO_MS)])
          : AbortSignal.timeout(PRAZO_PRODUCAO_RAPIDO_MS),
        headers: {
          "content-type": "application/json",
          "user-agent": UA_NAVEGADOR,
          origin: "https://music.youtube.com",
          "x-goog-api-format-version": "2",
          "x-youtube-client-name": "67",
          "x-youtube-client-version": SEARCH_CLIENT.clientVersion
        },
        body: JSON.stringify({
          context: { client: SEARCH_CLIENT },
          query: "music",
          params: MUSIC_ONLY_PARAMS
        })
      });
      if (response.ok) {
        const payload = await response.json();
        const valor = decodificarVisitorData(payload?.responseContext?.visitorData ?? "");
        if (valor.length >= 16 && valor.length <= 600) return valor;
      }
    } catch (erroWebRemixVd) {
      if (signal?.aborted) return "";
      void erroWebRemixVd;
    }
    if (tentativa === 0 && !signal?.aborted) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }
  return "";
}

/**
 * Busca um visitorData novo, tentando cada fonte até uma devolver valor.
 *
 * Em produção (`ehFetchNativoYt() === true`), obtém primeiro o `visitorData`
 * curto (~44 chars) de `responseContext.visitorData` do `WEB_REMIX` JSON, evitando
 * o token HTML de ~448 chars de `music.youtube.com/` que aciona `LOGIN_REQUIRED` e `302 /sorry`.
 */
export async function pegarVisitorData(signal) {
  if (signal?.aborted) return "";
  const emProducao = ehFetchNativoYt();
  if (emProducao) {
    const viaWebRemix = await pegarVisitorDataViaWebRemix(signal);
    if (viaWebRemix) return viaWebRemix;
  }
  const fontes = emProducao ? FONTES_DE_VISITOR_DATA.slice(1) : FONTES_DE_VISITOR_DATA;
  for (const fonte of fontes) {
    if (signal?.aborted) return "";
    try {
      const resposta = await fetch(fonte.url, {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(PRAZO_DE_REQUISICAO_MS)])
          : AbortSignal.timeout(PRAZO_DE_REQUISICAO_MS),
        headers: {
          "user-agent": UA_NAVEGADOR,
          "accept-language": "en-US,en;q=0.9",
          ...(fonte.headers ?? {})
        }
      });
      if (!resposta.ok) continue;
      let valor = fonte.extrair(await resposta.text());
      if (valor.includes("%")) {
        try { valor = decodeURIComponent(valor); } catch (erroDecode) { void erroDecode; }
      }
      if (valor) return valor;
    } catch {
      // Tenta a próxima fonte. Uma fonte fora do ar não é motivo para
      // devolver vazio enquanto houver outra.
    }
  }
  return "";
}

/**
 * Devolve o visitorData, renovando quando o valor em cache envelheceu.
 *
 * A PROMISE COMPARTILHADA é o ponto sutil. Sem ela, N buscas simultâneas
 * (o app dispara várias ao abrir a tela) veriam o cache vazio ao mesmo tempo
 * e fariam N requisições idênticas ao YouTube — gastando a credencial que mais
 * importa e podendo ser tratadas como tráfego automatizado. Com ela, a
 * primeira cria a promessa e as outras esperam a MESMA promessa.
 */
async function visitorDataAtual(signal) {
  if (signal?.aborted) return "";
  const idade = Date.now() - visitorDataObtidoEm;
  if (visitorDataCache && idade < TTL_DO_VISITOR_DATA_MS) {
    return visitorDataCache;
  }

  if (!visitorDataEmVoo) {
    visitorDataEmVoo = (async () => {
      // Renovação pertence ao cache do processo, não à primeira faixa que
      // pediu. Cancelar aquela faixa não pode derrubar as demais.
      const valor = await pegarVisitorData();
      if (valor) {
        visitorDataCache = valor;
        visitorDataObtidoEm = Date.now();
        visitorDataGeracao += 1;
      }
      return valor;
    })().finally(() => { visitorDataEmVoo = null; });
  }
  if (!signal) return visitorDataEmVoo;
  return new Promise((resolve, reject) => {
    const aoCancelar = () => { limpar(); resolve(""); };
    const limpar = () => signal.removeEventListener("abort", aoCancelar);
    signal.addEventListener("abort", aoCancelar, { once: true });
    visitorDataEmVoo.then(
      (valor) => { limpar(); resolve(valor); },
      (erro) => { limpar(); reject(erro); }
    );
  });
}

/**
 * Pré-aquece o visitorData em background no arranque para tirar ~500 ms do primeiro play.
 * Compartilha `visitorDataEmVoo` via `visitorDataAtual()`, usando `WEB_REMIX` JSON em produção.
 */
export async function aquecerVisitorData() {
  try {
    const vd = await visitorDataAtual();
    if (vd && ehFetchNativoYt() && visitorDataValidadoGeracao !== visitorDataGeracao) {
      await resolveYouTubeAudio("SYj3rhFex48", AbortSignal.timeout(10000)).catch((erroWarm) => {
        void erroWarm;
      });
    }
    return visitorDataCache || vd;
  } catch (erro) {
    void erro;
    return "";
  }
}

/**
 * Esquece o visitorData em cache, forçando uma nova busca.
 *
 * Existe para os testes — o cache é por processo, então sem isto um caso
 * contaminaria o seguinte. Em produção a recusa de credencial invalida
 * somente o valor usado naquele pedido, preservando renovações concorrentes.
 */
export function limparVisitorData() {
  visitorDataCache = "";
  visitorDataObtidoEm = 0;
  visitorDataEmVoo = null;
  visitorDataValidadoGeracao = -1;
}

/** Só para os testes: diz se há valor em cache e quantos segundos ele tem. */
export function idadeDoVisitorData() {
  if (!visitorDataCache) return null;
  return Math.round((Date.now() - visitorDataObtidoEm) / 1000);
}

export const CLIENTS = [
  {
    // O VISIONOS vem primeiro por MEDIÇÃO, não por preferência: é o único
    // que entrega o arquivo inteiro. O IOS, que era o primeiro, para em
    // 1048576 bytes. Não reordenar sem medir de novo.
    name: "VISIONOS",
    clientVersion: "1.02",
    clientNameNum: 101,
    userAgent: UA_NAVEGADOR,
    contextoEstatico: {
      deviceMake: "Apple",
      deviceModel: "RealityDevice17,1",
      osName: "visionOS",
      osVersion: "26.5.23O471"
    },
    // Sem isto o VISIONOS devolve LOGIN_REQUIRED.
    exigirVisitorData: true
  },
  {
    name: "IOS",
    clientVersion: "20.11.6",
    userAgent: "com.google.ios.youtube/20.11.6 (iPhone10,4; U; CPU iOS 16_7_7 like Mac OS X)",
    context: { deviceMake: "Apple", deviceModel: "iPhone10,4", osName: "iOS", osVersion: "16.7.7.20H330", platform: "MOBILE" }
  },
  {
    name: "ANDROID",
    clientVersion: "21.03.36",
    userAgent: "com.google.android.youtube/21.03.36(Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip",
    context: { androidSdkVersion: 36, osName: "Android", osVersion: "16", platform: "MOBILE", clientFormFactor: "SMALL_FORM_FACTOR" }
  },
  {
    name: "ANDROID_VR",
    clientVersion: "1.65.10",
    userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    context: { androidSdkVersion: 32, deviceMake: "Oculus", deviceModel: "Quest 3", osName: "Android", osVersion: "12L", platform: "MOBILE", clientFormFactor: "SMALL_FORM_FACTOR" }
  }
];

const HOSTS_DE_RESGATE = ["music.youtube.com", "www.youtube.com"];

/**
 * POST ao /player numa conexao TLS nova, sem keep-alive e sem retomada de
 * sessao TLS. Devolve o primeiro payload com status OK, ou null.
 */
export async function resgatarPorConexaoNova(
  cabecalhos,
  corpoJson,
  signal,
  prazoMs,
  postImpl = postConexaoNova,
  rodadas = (postImpl === postConexaoNova ? 2 : 1)
) {
  for (let rodada = 0; rodada < rodadas; rodada += 1) {
    for (const host of HOSTS_DE_RESGATE) {
      if (signal?.aborted) return null;
      const payload = await postImpl(host, cabecalhos, corpoJson, signal, prazoMs).catch((erroResgate) => {
        void erroResgate;
        return null;
      });
      if (payload?.playabilityStatus?.status === "OK") return payload;
    }
  }
  return null;
}

/**
 * Confirma uma unica vez por geracao de visitorData que o googlevideo aceita
 * o intervalo completo (`bytes=0-(clen-1)`, acima de 1 MiB) em vez de devolver
 * HTTP 403 num token anonimo limitado a 1 MiB.
 */
export async function validarEntregaCompletaVisionos(url, contentLength, userAgent, signal, fetchImpl = fetch) {
  const total = Number(contentLength) || 0;
  const rangeHeader = total > 0 ? `bytes=0-${total - 1}` : "bytes=0-";
  try {
    const resp = await fetchImpl(url, {
      headers: {
        Range: rangeHeader,
        ...(userAgent ? { "user-agent": userAgent } : {})
      },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(4500)])
        : AbortSignal.timeout(4500)
    });
    await resp.body?.cancel?.().catch((erroCancel) => { void erroCancel; });
    if (resp.status === 401 || resp.status === 403 || resp.status === 410) return false;
    return true;
  } catch (erroProbe) {
    void erroProbe;
    return true;
  }
}

function postConexaoNova(host, cabecalhos, corpoJson, signal, prazoMs) {
  return new Promise((resolve, reject) => {
    const agente = new https.Agent({ keepAlive: false, maxCachedSessions: 0 });
    const req = https.request(`https://${host}/youtubei/v1/player?key=${INNERTUBE_KEY}&prettyPrint=false&alt=json`, {
      method: "POST",
      agent: agente,
      timeout: prazoMs,
      signal,
      headers: { ...cabecalhos, connection: "close", "content-length": Buffer.byteLength(corpoJson) }
    }, (res) => {
      const partes = [];
      let tamanho = 0;
      res.on("data", (c) => {
        tamanho += c.length;
        if (tamanho > 8 * 1024 * 1024) { req.destroy(new Error("resposta grande demais")); return; }
        partes.push(c);
      });
      res.on("end", () => {
        agente.destroy();
        if (res.statusCode !== 200) return resolve(null);
        try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8"))); }
        catch (erroJson) { void erroJson; resolve(null); }
      });
      res.on("error", (e) => { agente.destroy(); reject(e); });
    });
    req.on("timeout", () => req.destroy(new Error("tempo esgotado")));
    req.on("error", (e) => { agente.destroy(); reject(e); });
    req.end(corpoJson);
  });
}

const SEARCH_CLIENT = { clientName: "WEB_REMIX", clientVersion: "1.20250219.01.00", hl: "en", gl: "US" };

/** Filtro "somente músicas" do YouTube Music. */
const MUSIC_ONLY_PARAMS = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";

export function isVideoId(value) {
  return /^[A-Za-z0-9_-]{11}$/.test(String(value ?? ""));
}

/**
 * Resolve o áudio de um vídeo, tentando cada client até um devolver faixa.
 * Devolve `null` quando nenhum client consegue.
 */
export async function resolveYouTubeAudio(videoId, signal, preferirParaGravar = false) {
  if (!isVideoId(videoId)) return null;

  // Uma segunda passada depois de renovar a credencial. Duas tentativas no
  // máximo: a primeira com o valor que já temos, a segunda com um recém-buscado.
  // Sem este laço, um visitorData que expirou no meio da sessão deixaria o app
  // cortando música até alguém reiniciar o processo.
  const maxTentativas = ehFetchNativoYt() ? 7 : 2;
  for (let tentativa = 0; tentativa < maxTentativas; tentativa += 1) {
    let credencialRejeitada = null;
    const resultado = await tentarClientes(videoId, signal, (credencial) => {
      credencialRejeitada = credencial;
      // A primeira recusa renova antes dos fallbacks potencialmente parciais.
      // Se a credencial nova também for recusada, a cascata pode prosseguir.
      return tentativa + 1 < maxTentativas;
    }, preferirParaGravar);
    if (resultado) return resultado;
    if (tentativa + 1 >= maxTentativas || signal?.aborted || !credencialRejeitada) break;
    // Uma resposta atrasada não invalida a geração que outra faixa renovou,
    // mesmo se a fonte repetir o identificador. Preserva o pedido em voo.
    if (visitorDataCache === credencialRejeitada.valor && visitorDataGeracao === credencialRejeitada.geracao) {
      visitorDataCache = "";
      visitorDataObtidoEm = 0;
      visitorDataValidadoGeracao = -1;
    }
  }
  return null;
}

/**
 * Percorre a cascata de clientes uma vez.
 *
 * A credencial recusada volta ao chamador para invalidar somente aquele
 * valor. Faixa indisponível ou erro de rede não prova expiração de sessão.
 */
async function tentarClientes(videoId, signal, aoRejeitarCredencial, preferirParaGravar = false) {
  for (const client of CLIENTS) {
    if (signal?.aborted) return null;
    const maxPassos = (ehFetchNativoYt() && client.name === "VISIONOS") ? 2 : 1;
    for (let passoCliente = 0; passoCliente < maxPassos; passoCliente += 1) {
      if (signal?.aborted) return null;
      try {
        // O visitorData vai DENTRO do contexto do cliente, ao lado das outras
        // marcas dele. O Liner confirma, de forma independente, que ele também
        // vai no cabeçalho `x-goog-visitor-id` — ver abaixo.
        const contexto = client.exigirVisitorData
          ? { ...(client.contextoEstatico ?? {}), visitorData: await visitorDataAtual(signal) }
          : { ...(client.context ?? {}) };
        const credencialDoPedido = { valor: contexto.visitorData, geracao: visitorDataGeracao };
        if (signal?.aborted) return null;

        // Cliente que exige visitorData e não conseguiu nenhum não tem como
        // funcionar: cai fora agora em vez de gastar um pedido para receber
        // LOGIN_REQUIRED.
        if (client.exigirVisitorData && !contexto.visitorData) break;

        const cabecalhos = {
          "content-type": "application/json",
          "user-agent": client.userAgent,
          "x-goog-api-format-version": "2",
          "accept-language": "en-US,en;q=0.9"
        };
        // O número do cliente no cabeçalho tem de bater com o nome no corpo.
        // `origin` fica restrito ao VISIONOS (medido em runtime).
        if (client.clientNameNum) {
          cabecalhos["x-youtube-client-name"] = String(client.clientNameNum);
          cabecalhos["x-youtube-client-version"] = client.clientVersion;
          if (client.name === "VISIONOS") cabecalhos.origin = "https://music.youtube.com";
        }
        // O MESMO valor, agora também no cabeçalho.
        //
        // Medido não é suposição: o Liner manda nos dois lugares
        // (`headers["x-goog-visitor-id"] = localVisitorData` E
        // `body.context.client.visitorData = localVisitorData`). Aqui o teste
        // mostrou que só o corpo já basta — mas mandar nos dois é o que o
        // cliente de referência faz, e um pedido que declara a mesma identidade
        // duas vezes é menos ambíguo para o servidor que um que declara uma.
        if (contexto.visitorData) cabecalhos["x-goog-visitor-id"] = contexto.visitorData;

        const corpo = {
          context: {
            client: {
              clientName: client.name,
              clientVersion: client.clientVersion,
              hl: "en",
              gl: "US",
              ...contexto
            }
          },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true
        };
        // Defensivo, e hoje é no-op: este corpo é montado do zero e NUNCA teve
        // `serviceIntegrityDimensions`. O Liner apaga o campo antes de mandar
        // porque o PO token dele é de datacenter e quebra o BotGuard quando o IP
        // é residencial. A linha fica como guarda: se algum dia passarmos a
        // reutilizar um corpo vindo de outro backend (proxy, cache, plano
        // gravado), o campo indesejado não vaza para o YouTube.
        if (corpo.context.serviceIntegrityDimensions) delete corpo.context.serviceIntegrityDimensions;

        const prazoPlayerMs = ehFetchNativoYt() ? PRAZO_PRODUCAO_RAPIDO_MS : PRAZO_DE_REQUISICAO_MS;
        const response = await fetch(`${PLAYER_URL}?key=${INNERTUBE_KEY}&prettyPrint=false&alt=json`, {
          method: "POST",
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(prazoPlayerMs)])
            : AbortSignal.timeout(prazoPlayerMs),
          headers: cabecalhos,
          body: JSON.stringify(corpo)
        });

        if (!response.ok) {
          if (contexto.visitorData && (response.status === 401 || response.status === 403)) {
            if (aoRejeitarCredencial(credencialDoPedido)) return null;
          }
          break;
        }
        let payload = await response.json();
        // Conexao keep-alive marcada pelo BotGuard devolve LOGIN_REQUIRED em toda
        // chamada (medido: 26/26 resgatadas por TLS novo em music.youtube.com).
        if (ehFetchNativoYt() && client.name === "VISIONOS" && payload?.playabilityStatus?.status === "LOGIN_REQUIRED") {
          const resgatado = await resgatarPorConexaoNova(cabecalhos, JSON.stringify(corpo), signal, prazoPlayerMs);
          if (resgatado) payload = resgatado;
          if (signal?.aborted) return null;
        }
        if (contexto.visitorData && payload?.playabilityStatus?.status === "LOGIN_REQUIRED") {
          if (aoRejeitarCredencial(credencialDoPedido)) return null;
        }
        if (payload?.playabilityStatus?.status !== "OK") break;

        const formats = payload?.streamingData?.adaptiveFormats ?? [];
        const todosAudio = formats
          .filter((format) => String(format.mimeType ?? "").startsWith("audio/"))
          .filter((format) => format.url);
        // Preferir trilha original/padrao (anti-dublagem automatica, adaptado de YouTube.js FormatUtils).
        const originais = todosAudio.filter((format) => !format.audioTrack
          || format.audioTrack.audioIsDefault === true
          || /original/i.test(String(format.audioTrack.displayName ?? "")));
        const audio = (originais.length ? originais : todosAudio)
          .sort((left, right) => Number(right.bitrate ?? 0) - Number(left.bitrate ?? 0));
        if (!audio.length) break;

        // ***O `(7)`:*** *para GRAVAR, o criterio nao e o bitrate — *e sim um
        // container que abra em qualquer lado.* *Para TOCAR, continua a ser o de
        // maior bitrate, *que e o que a qualidade quer.*
        const best = preferirParaGravar ? (escolherParaGravar(audio) ?? audio[0]) : audio[0];
        const details = payload?.videoDetails ?? {};
        const resolvedContentLength =
          Number(best.contentLength ?? 0) ||
          (() => {
            try { return Number(new URL(best.url).searchParams.get("clen") ?? 0); }
            catch { return 0; }
          })() ||
          0;
        if (
          ehFetchNativoYt()
          && client.name === "VISIONOS"
          && contexto.visitorData
          && visitorDataValidadoGeracao !== credencialDoPedido.geracao
        ) {
          const aceitouCompleto = await validarEntregaCompletaVisionos(
            best.url,
            resolvedContentLength,
            client.userAgent,
            signal
          );
          if (signal?.aborted) return null;
          if (!aceitouCompleto) {
            if (aoRejeitarCredencial(credencialDoPedido)) return null;
            break;
          }
          visitorDataValidadoGeracao = credencialDoPedido.geracao;
        }
        return {
          url: best.url,
          mimeType: String(best.mimeType).split(";")[0],
          bitrate: Number(best.bitrate ?? 0),
          itag: best.itag,
          client: client.name,
          // O User-Agent que ASSINOU esta URL.
          //
          // Precisa sair daqui junto com a URL, e nao ficar só no pedido ao
          // Innertube: o googlevideo assina o link para o cliente que o pediu,
          // e quem for buscar os bytes tem de se identificar igual. Sem isso o
          // proxy busca com o UA padrão do Node — que não é o do iOS nem o do
          // Android — e o servidor pode recusar.
          //
          // (Achei isso escrevendo um teste meu, onde mandei UA de iPhone para
          // todos os clientes e levei 403 em zero bytes. O erro era meu; a
          // lição é que URL e UA são um par e não podem se separar.)
          userAgent: client.userAgent,
          videoId,
          title: String(details.title ?? ""),
          author: String(details.author ?? ""),
          isLive: Boolean(details.isLiveContent),
          duration: Number(details.lengthSeconds ?? 0) || readDuration(payload),
          // O TAMANHO REAL DO ARQUIVO, declarado pelo próprio YouTube.
          //
          // Este campo é o que dispensa o proxy de MEDIR o teto. Medido em seis
          // faixas (incluindo uma de 430 s): `clen` bateu byte a byte com o que
          // `Range: bytes=0-` entrega em 6 de 6 casos.
          //
          //   o6bSuclgy5w  430 s  clen 7289512  entregue 7289512  HTTP 206
          //   QnUTYxSbarc  244 s  clen 3922418  entregue 3922418  HTTP 206
          //   fHI8X4OXluQ  203 s  clen 3342889  entregue 3342889  HTTP 206
          //
          // O `contentLength` do próprio Innertube é a fonte preferida; o `clen`
          // da URL é o mesmo número por outro caminho, e fica como reserva.
          contentLength: resolvedContentLength
        };
      } catch (error) {
        if (error?.name === "AbortError" || signal?.aborted) return null;
        if (passoCliente + 1 < maxPassos) continue;
      }
    }
  }
  return null;
}

// ===========================================================================
// A ESCOLHA DO FORMATO PARA **GRAVAR** — *e o `(7)` da nona lista*
// ===========================================================================
// ***O operador escreveu:*** *«os dowload cache ou a faixa mp3 ainda nao foi
// resolvido».*
//
// ---------------------------------------------------------------------------
// E A CAUSA E UMA LINHA, medida em 23/10/2026
// ---------------------------------------------------------------------------
// ***O `sort` acima ordena **por bitrate**, *e o opus (webm) tem bitrate maior
// que o AAC (mp4).* *Logo o `itag 251` ganha **sempre** — *e o arquivo sai
// **`.webm`**.*
//
//     MEDIDO em tres videos: ** `251` ** nos tres — *145, 148 e 154 kbps.
//
// ***E o `140` (`audio/mp4`, AAC) **esta na lista** — *medido com os MESMOS
// clientes do app:*
//
//     VISIONOS  status ** OK ** · 5 formatos · `251/webm`  ** `140/mp4` **  250/webm  249/webm  `139/mp4`
//
// > ### ***"Logo ele existe, esta ordenado em SEGUNDO, *e nunca ganha."***
//
// ---------------------------------------------------------------------------
// O `#89`: *uma escolha para DOIS consumos que querem o CONTRARIO*
// ---------------------------------------------------------------------------
//     tocar no app ..... quer ** qualidade ** ....... `opus/webm` (o de maior bitrate)
//     gravar o arquivo . quer ** abrir em tudo ** .... `mp4/AAC`  -> vira ** `.m4a` **
//
// > ### ***"E e por isso que esta funcao existe SEPARADA: *o `resolveYouTubeAudio`
// > ### responde «o que tocar», *e esta responde «o que gravar»."***
//
// ***E ela NAO muda o que toca:*** *o caminho do player continua a pegar o de
// maior bitrate, *porque e isso que a qualidade quer.*
// ===========================================================================
/**
 * **Escolhe, de uma lista de formatos, o melhor para GRAVAR um arquivo.**
 *
 * *Prefere um container que abra em qualquer lado (`audio/mp4` -> `.m4a`),
 * e so cai no de maior bitrate quando nao ha nenhum.*
 *
 * @param {Array<{mimeType?: string, bitrate?: number|string, url?: string}>} formatos
 * @returns {object|null}  *o escolhido, ou `null` se a lista estiver vazia*
 */
export function escolherParaGravar(formatos = []) {
  // ***Ordem de preferencia, e o motivo de cada uma:***
  //
  //   `audio/mp4` ..... ** AAC ** — *vira `.m4a`, e abre em quase tudo*
  //   `audio/mpeg` .... ** MP3 ** — *se um dia vier, e o que ele pediu*
  //   o resto ......... *o de maior bitrate* — *melhor um arquivo que so toca
  //                     no app do que nenhum*
  const PREFERIDOS = ["audio/mp4", "audio/mpeg", "audio/mp3"];
  const uteis = (Array.isArray(formatos) ? formatos : [])
    .filter((f) => f && f.url)
    .map((f) => ({ ...f, tipo: String(f.mimeType ?? "").split(";")[0].trim().toLowerCase() }));

  if (!uteis.length) return null;

  for (const tipo of PREFERIDOS) {
    const doTipo = uteis
      .filter((f) => f.tipo === tipo)
      .sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0));
    if (doTipo.length) return doTipo[0];
  }

  // **Nenhum dos preferidos: o de maior bitrate** - *e sem mentir sobre o formato.*
  return uteis.sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0))[0];
}

/**
 * Busca faixas no catálogo do YouTube Music.
 * A busca do WEB_REMIX continua funcionando — só o player dele morreu.
 */
export async function searchYouTubeMusic(query, limit = 20, signal) {
  const clean = String(query ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (clean.length < 2) return [];

  const response = await fetch(`${SEARCH_URL}?key=${INNERTUBE_KEY}&prettyPrint=false&alt=json`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      "x-goog-api-format-version": "2",
      "x-youtube-client-name": "67",
      "x-youtube-client-version": SEARCH_CLIENT.clientVersion
    },
    body: JSON.stringify({
      context: { client: SEARCH_CLIENT },
      query: clean,
      params: MUSIC_ONLY_PARAMS
    })
  });

  if (!response.ok) return [];
  const payload = await response.json();
  const vdBusca = decodificarVisitorData(payload?.responseContext?.visitorData ?? "");
  if (
    vdBusca.length >= 16
    && vdBusca.length <= 120
    && (!visitorDataCache || visitorDataCache.length > 120 || (Date.now() - visitorDataObtidoEm) >= TTL_DO_VISITOR_DATA_MS)
  ) {
    visitorDataCache = vdBusca;
    visitorDataObtidoEm = Date.now();
    visitorDataGeracao += 1;
  }

  const limiteSeguro = Number.isFinite(Number(limit)) ? Math.max(1, Number(limit)) : 20;
  const seen = new Set();
  return collectTracks(payload)
    .filter((track) => {
      if (seen.has(track.videoId)) return false;
      seen.add(track.videoId);
      return true;
    })
    .slice(0, limiteSeguro);
}

/**
 * Acha o canal OFICIAL do artista e devolve as faixas mais famosas dele.
 *
 * Isto e o equivalente do `artist:{id}:top:tracks` do Spotify — a string que
 * a engenharia reversa do cliente oficial revelou. O Spotify responde isso
 * por IDENTIDADE (um URI composto), e nao por texto: ele NAO busca "BK" e
 * torce para o artista certo aparecer no topo. Ele consulta o catalogo
 * daquele artista especifico.
 *
 * MEDIDO (InnerTube, `music.youtube.com/youtubei/v1/search`, sem cota):
 * buscar "BK" devolve, nos cinco primeiros:
 *
 *     1. znx929Md8h4  canal 'BK - Topic'   'Correria'
 *     2. fmHLotjtbbI  canal 'BK - Topic'   'Se eu nao lembrar'
 *     3. 7OzwHVwcfJE  canal 'BK - Topic'   'Nome nas ruas'
 *     4. DC0q-TbjPR0  canal 'Nectar Gang - Topic'  'Lugares (feat. BK)'
 *     5. kx9HMIMHmeE  canal 'BK - Topic'   'Sigo na Sombra'
 *
 * Ou seja: o proprio YouTube Music JA devolve o artista certo em primeiro, e
 * na ordem de popularidade. O canal e sempre `{Artista} - Topic`, que e como
 * o YouTube Music publica o catalogo de um artista — a mesma ideia do canal
 * "Topic" que `comecaComOArtista` ja reconhece.
 *
 * O ganho sobre a busca textual pura e a CONFIRMACAO DE CANAL: buscar "BK"
 * traz o artista certo no topo, mas tambem traz terceiros nas posicoes
 * seguintes. Filtrar por canal `{Artista} - Topic` deixa so o catalogo dele.
 *
 * `artista` e o nome que o usuario digitou; `titulo` e opcional e serve para
 * ordenar as faixas (quem procura "BK" quer as famosas; quem procura
 * "Tempo Perdido BK" quer aquela).
 */
export async function topTracksDoArtista(artista, titulo = "", limit = 10, signal) {
  const nome = String(artista ?? "").replace(/\s+/g, " ").trim();
  if (nome.length < 2) return [];

  const faixas = await searchYouTubeMusic(nome, Math.max(10, limit * 2), signal);
  if (!faixas.length) return [];

  // O canal oficial do artista no YouTube Music.
  //
  // A regra aqui e DIFERENTE do `comecaComOArtista` de `providers.js`, e a
  // diferenca foi medida, nao escolhida.
  //
  // `comecaComOArtista` compara o artista colado contra o inicio do canal,
  // com um piso de 4 caracteres para que "U2" nao case com qualquer coisa.
  // Aplicada AQUI, essa mesma regra devolvia ZERO para "BK":
  //
  //     canonico("BK") = "bk"  ->  length 2  ->  BLOQUEADO pelo piso
  //
  // e o artista brasileiro BK' ficava sem nenhuma faixa. O piso existe para
  // desambiguar texto raspado; aqui o texto JA VEM desambiguado. O
  // `searchYouTubeMusic("BK")` devolveu, medido:
  //
  //     1. 'BK, Nansy Silvvz & Gigantes'   'Amanhecer'
  //     4. 'BK'                            'Still missing you'
  //     8. 'BK'                            'Planos'
  //    10. 'BK & Vigoz'                    'Red Scarf'
  //    14. 'BK'                            'FENDI'
  //     3. 'Nectar Gang'                   'Lugares (feat. BK)'   <== terceiro
  //
  // Ou seja: o YouTube Music ja resolveu QUEM e o artista. O trabalho que
  // sobra nao e adivinhar a identidade, e sim separar o artista de quem
  // apenas o cita. E para isso a pergunta certa e "o nome do artista e um
  // dos creditos?", nao "o canal comeca com o artista colado?".
  //
  // ORDEM DAS OPERACOES — isto ja esteve errado aqui e custou uma rodada:
  // eu canonizava ANTES de dividir, e o `replace(/[^a-z0-9]+/g, " ")`
  // destruia exatamente os separadores de que a divisao precisava:
  //
  //     'BK, Nansy Silvvz & Gigantes'
  //        -> canonizado  'bk nansy silvvz gigantes'
  //        -> dividido    ['bk nansy silvvz gigantes']   <== um so credito
  //        -> includes('bk') = false                     <== DESCARTADO
  //
  // O artista estava no credito e era descartado porque eu apaguei a
  // virgula antes de perguntar onde ela estava. Dividir PRIMEIRO, canonizar
  // cada pedaco DEPOIS.
  const canonico = (valor) =>
    String(valor ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const alvo = canonico(nome);
  const ehDoArtista = (faixa) => {
    if (!alvo) return false;
    const bruto = String(faixa.artist ?? "")
      .replace(/\btopic\b/gi, " ") // rotulo de canal de catalogo, nao nome
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const creditos = bruto
      .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b|\+|;|\/)\s*/)
      .map(canonico)
      .filter(Boolean);
    return creditos.includes(alvo);
  };

  // A confirmacao de canal e o que separa "o artista" de "alguem citando o
  // artista". Quando NENHUMA faixa e do canal dele, devolvo lista vazia em
  // vez de devolver terceiros: uma lista vazia deixa o chamador cair na
  // busca normal, enquanto uma lista errada rouba a identidade do artista.
  const proprias = faixas.filter(ehDoArtista);
  if (!proprias.length) return [];

  // Se o usuario nomeou uma faixa, ela sobe; o resto mantem a ordem da fonte,
  // que ja e a ordem de popularidade do YouTube Music.
  const chave = canonico(titulo);
  const ordenadas = chave
    ? [...proprias].sort((a, b) => Number(canonico(b.title).includes(chave)) - Number(canonico(a.title).includes(chave)))
    : proprias;

  return ordenadas.slice(0, Math.max(1, limit));
}

/**
 * Varre recursivamente a resposta do YouTube Music.
 * A estrutura aninha renderers em vários níveis e muda de forma entre
 * resultados de música, vídeo e playlist — por isso a varredura é genérica.
 */
function collectTracks(node, found = [], depth = 0) {
  if (!node || typeof node !== "object" || depth > 24) return found;

  const renderer =
    node.musicResponsiveListItemRenderer ??
    node.videoRenderer ??
    node.compactVideoRenderer;

  if (renderer) {
    const musicVideoType = renderer.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint
      ?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
    const videoId =
      renderer.videoId ??
      renderer.playlistItemData?.videoId ??
      findKey(renderer, "videoId");
    // A filtered search can still contain explicitly typed podcast episodes.
    // Unknown types and music videos remain compatible with existing fallbacks.
    if (isVideoId(videoId) && musicVideoType !== "MUSIC_VIDEO_TYPE_PODCAST_EPISODE"
      && renderer.musicItemRendererDisplayPolicy !== "MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT") {
      // Nos resultados de música, título e artista vêm em `flexColumns`:
      //   [0] = título, [1] = "Artista • Álbum • 5:55", [2] = plays
      const columns = (renderer.flexColumns ?? []).map((column) =>
        readText(column?.musicResponsiveListItemFlexColumnRenderer?.text)
      );
      // Preserve performer boundaries before flattening the display column.
      // A band containing '&' is one artist run; albums have a different type.
      const artistNames = [...new Set((renderer.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
        .filter(run => run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
          ?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST'
          && typeof run.navigationEndpoint.browseEndpoint.browseId === 'string')
        .map(run => String(run.text ?? '').trim()).filter(name => name && name.length <= 180))];
      found.push({
        videoId,
        title: readText(renderer.title) || columns[0] || "Sem título",
        artist: readText(renderer.ownerText ?? renderer.longBylineText ?? renderer.shortBylineText)
          || readArtistFromColumn(columns[1]),
        duration: readDuration(renderer) || readDurationFromColumn(columns[1]),
        ...(artistNames.length ? { artistNames } : {})
      });
    }
  }

  for (const value of Object.values(node)) {
    if (value && typeof value === "object") collectTracks(value, found, depth + 1);
  }
  return found;
}

function findKey(node, key, depth = 0) {
  if (!node || typeof node !== "object" || depth > 12) return null;
  if (typeof node[key] === "string") return node[key];
  for (const value of Object.values(node)) {
    const hit = findKey(value, key, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function readText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (typeof node.simpleText === "string") return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((run) => run?.text ?? "").join("");
  return "";
}

/**
 * A coluna do meio vem como "Queen • A Night At The Opera • 5:55".
 * O primeiro segmento é o artista; o resto é álbum e duração.
 */
function splitColumn(value) {
  return String(value ?? "").split("•").map((part) => part.trim()).filter(Boolean);
}

function readArtistFromColumn(value) {
  const parts = splitColumn(value);
  if (!parts.length) return "";
  // quando a coluna traz só álbum + duração, o primeiro item ainda é o
  // artista; se vier apenas a duração, não há artista a extrair.
  return /^\d+:\d{2}(?::\d{2})?$/.test(parts[0]) ? "" : parts[0];
}

function readDurationFromColumn(value) {
  for (const part of splitColumn(value)) {
    const match = part.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
    if (match) {
      const [, first, second, third] = match;
      return third ? Number(first) * 3600 + Number(second) * 60 + Number(third)
                   : Number(first) * 60 + Number(second);
    }
  }
  return 0;
}

function readDuration(renderer) {
  const candidates = [
    renderer?.lengthText,
    renderer?.lengthText?.simpleText,
    renderer?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text
  ];
  for (const candidate of candidates) {
    const raw = readText(candidate);
    const match = raw.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
    if (match) {
      const [, first, second, third] = match;
      return third ? Number(first) * 3600 + Number(second) * 60 + Number(third)
                   : Number(first) * 60 + Number(second);
    }
  }
  return 0;
}
