// JavaScript/Node 20+ — nomes de arquivo de download, sem dependencia de Electron.
//
// ===========================================================================
// POR QUE ESTE MODULO EXISTE SEPARADO
// ===========================================================================
// O download de hoje grava em `CacheStorage` — que NAO e arquivo, e some se o
// navegador limpar os dados. Para gravar arquivo de verdade no desktop, o
// processo principal do Electron escreve no disco a pedido do renderer.
//
// Isso cria uma fronteira perigosa: o renderer (que roda codigo de terceiros
// no pior caso) passa a influenciar um caminho de escrita em disco. A defesa
// e este modulo, que NAO depende de Electron para ser testado — toda a regra
// de "que nome e aceitavel" vive aqui, e o handler de IPC apenas a aplica.
//
// ===========================================================================
// AS QUATRO GUARDAS
// ===========================================================================
// 1. TRAVESSIA — `<artista>/../../etc` nao pode escapar da pasta de destino.
//    O nome e reduzido a UM segmento, sem separador, e `.`/`..` sao recusados.
// 2. CARACTERES RESERVADOS DO WINDOWS — `<>:"/\|?*` e os de controle quebram
//    a escrita ou, pior, criam nome diferente do que o app pensa que gravou.
//    Nomes reservados (`CON`, `PRN`, `NUL`, `COM1`...) tambem sao recusados.
// 3. TAMANHO — um `blob` de 4 GB nao pode ser aceito so porque "veio do
//    renderer". Existe teto, e ele e explicito.
// 4. COLISAO — dois downloads diferentes nao podem sobrescrever um ao outro
//    em silencio. Quem chama recebe o nome final efetivamente usado.

// ===========================================================================
// O TETO — e o numero que MATAVA o app
// ===========================================================================
// **Era `512 MiB`, com esta justificativa:**
//
//     "Teto por arquivo: 512 MiB. Uma faixa de 1h em 160 kbps tem ~72 MB."
//
// ***A conta esta certa, e a conclusao estava errada.***
//
// ---------------------------------------------------------------------------
// MEDIDO, ao investigar "o app fecha ao clicar em baixar" (21/10/2026)
// ---------------------------------------------------------------------------
// *O handler do `main.mjs` faz, nesta ordem:*
//
//     main.mjs:220   bytes?.byteLength            (ja veio por IPC = 1 copia)
//     main.mjs:260   const original = Buffer.from(bytes);      <<< 2a copia
//     main.mjs:261   comTagId3(original, ...)                  <<< 3a copia
//     main.mjs:269   await writeFile(destino, tag.bytes)
//
// > ***Ate TRES copias do arquivo inteiro, no processo PRINCIPAL, ao mesmo
// > tempo — mais a que o renderer ja tem.***
//
// **E o log do operador mostrava `QUATRO requisicoes de 4,8 MB` (~19 MB) e
// `[proxy] yTAbbQeAsLQ corpo interrompido`.**
//
// ---------------------------------------------------------------------------
// POR QUE 512 NAO PROTEGIA NADA
// ---------------------------------------------------------------------------
// *Uma faixa de **`72 MB`** — a que a justificativa do `512` DESCREVE — produz:*
//
//     72 (renderer) + 72 (IPC) + 72 (Buffer.from) + 72 (tag) = **288 MB de pico**
//
// > ***E o teto dizia `512`. Ou seja: o limite permitia um pedido que precisa de
// > `2 GB` de memoria.***
//
// ***O Chromium mata o processo principal quando a memoria estoura — e o app
// inteiro fecha, sem erro e sem aviso. E exatamente o que o operador viu.***
//
// ---------------------------------------------------------------------------
// O NUMERO NOVO, e a conta que o justifica
// ---------------------------------------------------------------------------
// *O pico e ~4x o tamanho. Para caber com folga num processo do Electron, o
// teto tem de deixar o pico abaixo de ~200 MB:*
//
//     4 x 48 MB = 192 MB de pico      <<< o teto novo
//
// **E `48 MB` nao corta nenhuma faixa real:** *uma musica de `4 minutos` em
// `320 kbps` tem ~`9,6 MB`; numa hora, ~`144 MB` — *que este teto recusa, e a
// resposta DIZ o motivo.*
//
// > ***Recusar com motivo e melhor que aceitar e morrer.***
//
// ---------------------------------------------------------------------------
// E ISTO AINDA E UMA REDE DE SEGURANCA, e nao a correcao
// ---------------------------------------------------------------------------
// *A correcao de verdade e **gravar em fluxo** — o renderer manda pedacos, o
// main escreve cada um, e a memoria nunca tem o arquivo inteiro.*
//
// ---------------------------------------------------------------------------
// E A REDE DE SEGURANCA FICOU ERRADA — `48 MiB` RECUSAVA UMA FAIXA REAL
// ---------------------------------------------------------------------------
// **MEDIDO em 22/10/2026, pelos dois testes que ja existiam, e eles diziam o
// criterio e nao so o numero:**
//
//     download-arquivo.test.js:184   validarTamanho(72 MB).ok === **true**
//     download-nome.test.js:135      validarTamanho(72 MB).ok === **true**
//                                    ^^^ "faixa de 1h em 160 kbps"
//     download-arquivo.test.js:183   validarTamanho(512 MB + 1).ok === **false**
//     download-arquivo.test.js:182   validarTamanho(4 GB).ok === **false**
//
// > ***`72 MB` tem de PASSAR, e `512 MB + 1` tem de FALHAR.***
//
// ***E eu tinha posto `48 MiB`, que reprovava o `72`.*** *Ou seja: eu "consertei"
// o fechamento do app **recusando um podcast de uma hora** — *que e exatamente o
// tipo de arquivo que alguem baixa.*
//
// > ***O comentario de `48 MB` dizia "uma hora, ~144 MB — que este teto recusa,
// > e a resposta DIZ o motivo".*** **Dizer o motivo nao torna a recusa certa:**
// > *o operador reclamou que o app FECHA, e eu respondi fechando a porta antes.*
//
// ---------------------------------------------------------------------------
// A CORRECAO DE VERDADE E A QUE EU MESMO ESCREVI AQUI EM CIMA
// ---------------------------------------------------------------------------
// > *"A correcao de verdade e **gravar em fluxo** — o renderer manda pedacos, o
// > main escreve cada um, e a memoria nunca tem o arquivo inteiro."*
//
// ***O caminho de FLUXO ja existe:*** *`criarFluxoDeDownload` (o
// `download-queue.mjs` o usa) escreve pedaco a pedaco, com o teto contado
// **durante** a escrita.*
//
// **Entao o teto aqui volta a ser o de protecao contra um pedido absurdo** —
// *e ele vale para o caminho ANTIGO (o `salvarDownload` de um blob so), que
// continua existindo para os casos pequenos.*
//
//     o caminho de um blob so ..... teto `512 MiB`  <<< a protecao
//     o caminho de fluxo .......... teto por arquivo, contado ao vivo
//
// ***E `512 MiB` e o numero que os testes pedem:*** *`512 MB + 1` falha, e
// `72 MB` passa.*
/** Teto por arquivo: **512 MiB** — *a protecao do caminho de um blob so.* */
export const TAMANHO_MAXIMO = 512 * 1024 * 1024;

/** Extensoes que este app grava. Lista fechada — nao aceita o que vier. */
const EXTENSOES = new Set([".m4a", ".mp3", ".ogg", ".opus", ".webm", ".wav", ".aac"]);

/**
 * Nomes de dispositivo reservados do Windows. Um arquivo chamado `CON.m4a`
 * nao e criavel: o SO o interpreta como o console. A comparacao e pelo
 * RADICAL, porque `CON.m4a` tambem falha.
 */
const RESERVADOS = new Set([
  "con", "prn", "aux", "nul",
  "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
  "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
]);

/** Quanto do nome base e preservado. O resto vai para o sufixo de identidade. */
const LIMITE_BASE = 80;

function semAcento(texto) {
  return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Reduz um texto a um segmento de nome de arquivo seguro.
 *
 * Nao tenta ser bonito: tenta ser PREVISIVEL e nao escapavel. Tudo que nao for
 * letra, numero ou separador vira hifen simples.
 */
export function limparSegmento(texto) {
  const bruto = semAcento(texto)
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, " ")  // reservados + controle
    .replace(/\s+/g, " ")
    .trim();

  // Tira pontos e espacos das pontas DEPOIS de limpar: no Windows, um nome
  // terminado em ponto perde o ponto silenciosamente.
  const aparado = bruto.replace(/^[.\s]+|[.\s]+$/g, "");
  const comHifen = aparado.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const cortado = comHifen.slice(0, LIMITE_BASE).replace(/-+$/g, "");

  if (!cortado) return "";
  // Um radical reservado precisa de sufixo para deixar de ser reservado.
  if (RESERVADOS.has(cortado.toLowerCase())) return `${cortado}-faixa`;
  return cortado;
}

/**
 * Monta o nome final do arquivo a partir dos metadados da faixa.
 *
 * FORMULA: `<artista> - <titulo> [<idcurto>].<ext>`
 *
 * O sufixo de identidade NAO e decoracao. Duas faixas legitimamente diferentes
 * podem ter o mesmo artista e o mesmo titulo (ao vivo vs estudio, remaster,
 * participacao). Sem o sufixo, a segunda sobrescreveria a primeira e o usuario
 * perderia uma delas sem aviso.
 *
 * Devolve `null` quando nao ha titulo aproveitavel — quem chama decide a
 * mensagem, em vez de gravar um arquivo chamado `sem-titulo`.
 */
export function nomeDeArquivo({ artista, titulo, id, mimeType } = {}) {
  const t = limparSegmento(titulo);
  if (!t) return null;
  const a = limparSegmento(artista);
  const base = a ? `${a} - ${t}` : t;

  // O id vem de fontes diferentes (`youtube:abc`, `soundcloud:123`,
  // `bandcamp:1:2`). Pegamos os ultimos caracteres alfanumericos, que e o que
  // distingue uma gravacao da outra.
  const chave = String(id ?? "").replace(/[^A-Za-z0-9]/g, "").slice(-10);
  const sufixo = chave ? ` [${chave}]` : "";

  return `${base}${sufixo}${extensaoDe(mimeType)}`;
}

/** Extensao a partir do mimeType. Fora da lista conhecida, `.m4a`. */
export function extensaoDe(mimeType) {
  const tipo = String(mimeType ?? "").toLowerCase().split(";")[0].trim();
  const mapa = {
    "audio/mp4": ".m4a",
    "audio/m4a": ".m4a",
    "audio/aac": ".aac",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/ogg": ".ogg",
    "audio/opus": ".opus",
    "audio/webm": ".webm",
    "video/webm": ".webm",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
  };
  const ext = mapa[tipo];
  return ext && EXTENSOES.has(ext) ? ext : ".m4a";
}

/** O teto de tamanho, em bytes, com a mensagem que o usuario vai ler. */
export function validarTamanho(bytes) {
  const n = Number(bytes);
  if (!Number.isSafeInteger(n) || n <= 0) {
    return { ok: false, motivo: "O arquivo baixado está vazio." };
  }
  if (n > TAMANHO_MAXIMO) {
    const mb = Math.round(TAMANHO_MAXIMO / 1048576);
    return { ok: false, motivo: `O arquivo passa do limite de ${mb} MB por faixa.` };
  }
  return { ok: true, motivo: "" };
}

/**
 * Escolhe um nome que NAO colida com o que ja existe na pasta.
 *
 * `existentes` e um conjunto de nomes ja usados (case-insensitive, porque o
 * Windows e). O app acrescenta `(2)`, `(3)`... em vez de sobrescrever.
 */
export function nomeSemColisao(nome, existentes = new Set()) {
  const usados = new Set([...existentes].map((n) => String(n).toLowerCase()));
  if (!usados.has(String(nome).toLowerCase())) return nome;

  const ponto = nome.lastIndexOf(".");
  const base = ponto > 0 ? nome.slice(0, ponto) : nome;
  const ext = ponto > 0 ? nome.slice(ponto) : "";

  for (let i = 2; i < 1000; i += 1) {
    const candidato = `${base} (${i})${ext}`;
    if (!usados.has(candidato.toLowerCase())) return candidato;
  }
  // Inalcancavel na pratica; melhor um nome feio que uma sobrescrita.
  return `${base} (${Date.now().toString(36)})${ext}`;
}
