// language: JavaScript, file: tags-de-audio.mjs
//
// TAGS ID3 E VORBIS — o que o Spotube tem e o Roquetify nao
// ===========================================================================
// O README do Spotube declara como funcionalidade:
//
//     "Freely downloadable tracks with **tagged metadata**"
//
// O Roquetify baixa o arquivo (ADR-004, provado em runtime) e **nao escreve
// nada dentro dele**. O arquivo sai com o nome certo e sem metadado — quem
// abrir num player de terceiro ve "faixa sem artista".
//
// Isto nao e licenca de terceiro: **ID3v2 e um formato publico** (informal de
// facto, documentado em id3.org) e o tag Vorbis esta na especificacao do
// container Ogg. Escrever o cabecalho e engenharia, nao copia.
//
// ===========================================================================
// O QUE ESTE MODULO FAZ, E O QUE ELE *NAO* FAZ
// ===========================================================================
// Ele MONTA OS BYTES do bloco de tag. Nao conhece DOM, nao escreve arquivo,
// nao le audio. Quem grava e quem decide e o `app.js`.
//
// Duas familias, e a escolha e pelo CONTEUDO, nao pelo pedido:
//
//   ID3v2.4  -> MP3. Vai no INICIO do arquivo, antes do primeiro frame.
//   Vorbis   -> OGG/Opus/FLAC. Vai DENTRO do container, no segundo pacote.
//
// O QUE ELE NAO FAZ: nao reescreve o arquivo inteiro. ID3 vai na frente
// (prepend, barato); Vorbis exigiria reescrever o container, e por isso este
// modulo **avisa que nao suporta** em vez de produzir um arquivo corrompido.
// Corromper o audio do usuario para "ter tag" seria trocar o certo pelo bonito.

/** Um campo de texto do tag, ja normalizado. */
function texto(valor, limite = 255) {
  if (valor == null) return "";
  return String(valor).replace(/\0/g, "").trim().slice(0, limite);
}

/** O ano, quando o `releaseDate` existe em algum dos formatos conhecidos. */
function ano(valor) {
  const m = String(valor ?? "").match(/(19|20)\d{2}/);
  return m ? m[0] : "";
}

// ===========================================================================
// ID3v2.4
// ===========================================================================

/**
 * Codifica um frame de texto do ID3v2.4.
 *
 * O formato, e ele tem uma armadilha:
 *
 *     "TIT2" | tamanho(4, syncsafe) | 0x00 0x03 | UTF-8
 *                                       ^     ^
 *                                       |     encoding 3 = UTF-8
 *                                       flags
 *
 * **`syncsafe`** e o detalhe que estraga tudo se ignorado: cada byte carrega
 * 7 bits, e o bit mais alto e sempre zero. Escrever o tamanho normal coloca
 * bytes >= 0x80 no cabecalho, que o player interpreta como outra coisa. O
 * arquivo fica "com tag" e o titulo sai errado.
 */
export function frameDeTexto(id, valor) {
  const txt = texto(valor);
  if (!txt || !/^T[A-Z0-9]{3}$/.test(id)) return null;

  const corpo = Buffer.from(txt, "utf8");
  // 0x03 = UTF-8 (ID3v2.4). 0x00 = sem flags.
  const dados = Buffer.concat([Buffer.from([0x03]), Buffer.from([0x00, 0x00]), corpo]);

  const cabecalho = Buffer.alloc(10);
  cabecalho.write(id, 0, "ascii");
  cabecalho.writeUInt32BE(syncsafe(dados.length), 4);
  // bytes 8 e 9: flags do frame, zeradas quando nao ha compressao nem grupo.
  return Buffer.concat([cabecalho, dados]);
}

/**
 * O inteiro "syncsafe" do ID3v2.4: **28 bits uteis, 7 por byte**.
 *
 * A ARMADILHA, e eu caí nela na primeira escrita:
 *
 *     ERRADO:  ((v & 0x7F000000) >> 3) | ((v & 0x007F0000) >> 2) | ...
 *
 * Aquilo parece "tirar o bit alto de cada byte", mas os deslocamentos 3/2/1
 * nao sao os certos. O correto e **reempacotar**: cada grupo de 7 bits do
 * valor vai para um byte, da esquerda para a direita.
 *
 * Com a formula errada, `syncsafe(128)` devolvia **0** — o tamanho do corpo
 * virava zero e o leitor nao acharia frame nenhum. Um arquivo que "tem tag" e
 * nao mostra tag nenhuma.
 *
 * O teste pegou antes de qualquer arquivo ser escrito.
 *
 * O teto e `0x0FFFFFFF` = 28 bits. Acima disso satura, porque o formato nao
 * comporta — nao estoura nem devolve lixo.
 */
export function syncsafe(n) {
  const v = Math.max(0, Math.min(0x0FFFFFFF, Math.floor(Number(n) || 0)));
  return (
    (((v >>> 21) & 0x7F) << 24) |
    (((v >>> 14) & 0x7F) << 16) |
    (((v >>> 7) & 0x7F) << 8) |
    ((v & 0x7F))
  ) >>> 0;
}

/**
 * Monta o bloco ID3v2.4 inteiro, pronto para ir NA FRENTE do MP3.
 *
 * Devolve `null` quando nao ha nenhum campo util — gravar um cabecalho vazio
 * seria pior que nao gravar nada: alguns players tratam cabecalho sem frame
 * como arquivo danificado.
 *
 * O cabecalho tem 10 bytes:
 *     "ID3" | versao 04 00 | flags 00 | tamanho(syncsafe, SEM contar os 10)
 */
export function blocoId3(metadados = {}) {
  const campos = [
    ["TIT2", metadados.titulo],
    ["TPE1", metadados.artista],
    ["TALB", metadados.album],
    ["TRCK", metadados.faixa],
    ["TDRC", ano(metadados.ano ?? metadados.releaseDate)],
    ["TCON", metadados.genero],
    ["TCOM", metadados.compositor],
    ["TENC", metadados.comentario],
  ];

  const frames = campos.map(([id, v]) => frameDeTexto(id, v)).filter(Boolean);
  if (!frames.length) return null;

  const corpo = Buffer.concat(frames);
  const cabecalho = Buffer.alloc(10);
  cabecalho.write("ID3", 0, "ascii");
  cabecalho[3] = 0x04;   // versao maior: 2.4
  cabecalho[4] = 0x00;   // versao menor
  cabecalho[5] = 0x00;   // flags: sem unsynchronisation, sem extended header
  cabecalho.writeUInt32BE(syncsafe(corpo.length), 6);
  return Buffer.concat([cabecalho, corpo]);
}

// ===========================================================================
// ESCOLHA DO FORMATO, PELO CONTEUDO
// ===========================================================================

/**
 * Qual familia de tag cabe neste arquivo?
 *
 * O criterio e o **conteudo**, nao a extensao: um `.mp3` que na verdade e Ogg
 * existe, e escrever ID3 nele produz um arquivo que nao toca.
 *
 * Devolve `{ familia, motivo }`. `familia: null` quando nao reconhece — e quem
 * chama NAO deve tentar adivinhar.
 */
export function familiaDeTag(bytes) {
  if (!bytes || bytes.length < 8) return { familia: null, motivo: "curto-demais" };

  // ID3 ja presente: NAO sobrepor. Reescrever apagaria o que ja esta la.
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return { familia: null, motivo: "ja-tem-id3" };
  }
  // MP3 sem tag: frame sync 0xFFE.
  if (bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0) {
    return { familia: "id3", motivo: "frame-sync-de-mpeg" };
  }
  // OggS -> o tag Vorbis mora DENTRO do container.
  if (bytes[0] === 0x4F && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { familia: "vorbis", motivo: "container-ogg" };
  }
  // fLaC -> idem, bloco VORBIS_COMMENT.
  if (bytes[0] === 0x66 && bytes[1] === 0x4C && bytes[2] === 0x61 && bytes[3] === 0x43) {
    return { familia: "vorbis", motivo: "container-flac" };
  }
  // MP4/M4A: o tag e `ilst` dentro de `moov`. Reescrever exige remontar atoms.
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return { familia: "mp4", motivo: "container-mp4" };
  }
  return { familia: null, motivo: "assinatura-desconhecida" };
}

/**
 * O veredito para um arquivo: da para escrever tag, e como?
 *
 * Existe para o `app.js` nao ter de repetir a tabela. As recusas sao EXPLICITAS
 * e com motivo — o mesmo contrato que o `SOUNDCLOUD_ENCRYPTED_ONLY` usa.
 */
export function podeEscreverTag(bytes) {
  const { familia, motivo } = familiaDeTag(bytes);
  if (familia === "id3") return { pode: true, familia, motivo };
  if (familia === "vorbis" || familia === "mp4") {
    return { pode: false, familia, motivo: "exigiria-reescrever-o-container" };
  }
  return { pode: false, familia: null, motivo };
}

/**
 * Monta o arquivo final: bloco de tag + audio original.
 *
 * So vale para ID3 — os outros formatos exigem reescrever o container, e esta
 * funcao se recusa a fingir que faz.
 */
export function comTagId3(bytes, metadados) {
  const veredito = podeEscreverTag(bytes);
  if (!veredito.pode) return { bytes, escreveu: false, motivo: veredito.motivo };

  const bloco = blocoId3(metadados);
  if (!bloco) return { bytes, escreveu: false, motivo: "sem-campo-util" };

  return { bytes: Buffer.concat([bloco, bytes]), escreveu: true, motivo: "" };
}

/** Os campos que o app sabe preencher, a partir de um item da biblioteca. */
export function metadadosDoItem(item = {}, extra = {}) {
  return {
    titulo: item.name,
    artista: item.artistNames?.length ? item.artistNames.join("; ") : item.creator,
    album: item.album ?? item.albumName,
    faixa: item.trackNumber ?? item.faixa,
    ano: item.releaseDate ?? item.ano,
    genero: item.genero,
    compositor: item.compositor,
    ...extra,
  };
}
