/**
 * O VISUALIZADOR — *a AGRUPACAO PERCEPTUAL das bandas.*
 *
 * ===========================================================================
 * O DEFEITO QUE ISTO CONSERTA — *e ele tem numeros*
 * ===========================================================================
 * ***O `AnalyserNode` devolve bins LINEARES em Hz, todos do mesmo tamanho.***
 *
 * *E o `app.js` pegava nos 128 bins e usava **os 48 primeiros, cortados** — sem
 * agrupar nada.*
 *
 * MEDIDO, com `fftSize = 256` a 44,1 kHz:
 *
 *     bins ............... 128
 *     Hz por bin ......... ** 172,3 **
 *     as 48 bandas usadas cobrem ... 0 a ** 8.269 Hz **
 *
 * > ### ***"E o `bin 0` sozinho cobre 0 a 172 Hz — *ou seja: o SUB-GRAVE***
 * > ### ***(20-60 Hz) e o GRAVE (60-160 Hz) cabem os dois no MESMO bin.***
 * > ### ***Toda a base ritmica da musica vira UM numero."***
 *
 * ---------------------------------------------------------------------------
 * E O ERRO E O INVERSO DO QUE A PERCEPCAO PEDE
 * ---------------------------------------------------------------------------
 *     faixa do ouvido         bins que a app lhes dava
 *     ------------------      ------------------------
 *     sub-grave  20-60 Hz .......... **  1 **
 *     grave      60-160 Hz ......... **  1 **
 *     medio-grave 160-500 .......... **  3 **
 *     medios     500-2000 .......... ** 10 **
 *     agudos     2000-12000 ........ ** 59 **   <<< 59 bandas para o que
 *                                                   o ouvido quase nao
 *                                                   distingue
 *
 * > ### ***"O espectro estava gasto onde NAO se ouve, e comprimido onde esta'***
 * > ### ***a batida. E' por isso que o equalizador parecia uma parede morna***
 * > ### ***em vez de reagir."***
 *
 * ---------------------------------------------------------------------------
 * A CORRECCAO — *as bandas passam a ser LOGARITMICAS, como o ouvido*
 * ===========================================================================
 * ***Cada banda recebe a MEDIA dos bins que caem dentro dela*** — *e as bandas
 * sao distribuidas em oitavas, nao em Hz iguais.*
 *
 * **A media, e nao o maximo:** *o maximo daria a cada banda o pico de um unico
 * bin, e a banda ficaria a saltar — *a media e' o que o ouvido integra.*
 *
 * ===========================================================================
 * E POR QUE ESTE MODULO NAO TOCA NO DOM NEM NA WEB AUDIO
 * ===========================================================================
 * *Ele recebe os bytes e a taxa de amostragem, e devolve os indices.*
 *
 * ***Assim ele e testavel sem navegador*** — *e a decisao de "quantos bins por
 * banda" fica num sitio so', com teste, em vez de espalhada por dois `fftSize`
 * escritos a mao no `app.js`.*
 */

// ===========================================================================
// AS FAIXAS — *a divisao que a referencia do plano nomeia*
// ===========================================================================

/**
 * **As cinco faixas do ouvido**, em Hz — *as do plano (§7.3).*
 *
 * *Elas NAO definem as bandas: definem os **limites** entre as cinco zonas.*
 * *As bandas distribuem-se por oitavas dentro de cada zona.*
 */
export const FAIXAS = Object.freeze([
  Object.freeze({ nome: 'sub-grave',   de: 40,    ate: 100 }),
  Object.freeze({ nome: 'grave',       de: 100,   ate: 250 }),
  Object.freeze({ nome: 'medio-grave', de: 250,   ate: 1000 }),
  Object.freeze({ nome: 'medios',      de: 1000,  ate: 4000 }),
  Object.freeze({ nome: 'agudos',      de: 4000,  ate: 16000 }),
]);

// ===========================================================================
// 2026-10-26 — ***OS LIMITES SAO OS DELES, E EU TINHA-OS INVENTADO***
// ===========================================================================
// ***A primeira versao deste modulo usava `20` e `12000`.*** *Nao vinham de
// lado nenhum: fui eu que os escolhi, a achar que eram "o que o ouvido ouve".*
//
// ---------------------------------------------------------------------------
// E ENTAO LI O `spotify-core/src/spectrum.rs` DO SWIFTIFY — *o plano dava o link*
// ---------------------------------------------------------------------------
//     const MIN_FREQUENCY_HZ: f32 = 40.0;
//     const MAX_FREQUENCY_HZ: f32 = 16_000.0;
//     const BASS_CUTOFF_HZ:   f32 = 100.0;
//     pub(crate) const BAND_COUNT: usize = 48;
//
// ***E o `app.js` do Roquetify JA' TINHA estas constantes escritas*** — *num
// comentario que a auditoria classificou como "documentacao que nada usa":*
//
//     // ***Do mesmo `analise` do anel:*** *as `48` bandas de `40` a `16000 Hz`.*
//
// > ### ***"As constantes nao estavam mortas: estavam a' espera. Eu e' que***
// > ### ***passei ao lado delas e inventei outras — *e a auditoria, que***
// > ### ***so' perguntou 'quem as usa', deu-me razao a' minha revelia."***
//
// *E a prova independente de que `16000` e' o topo certo ja' estava no
// projecto:* *`equalizador.mjs:34` tem a ultima banda do EQ a **16000**.*
// ===========================================================================

/** **O fundo e o topo do que se mostra** — *`40` e `16000`, como o swiftify.* */
export const HZ_MIN = 40;
export const HZ_MAX = 16000;

/** **Abaixo disto, a analise usa a janela LONGA** — *o `BASS_CUTOFF_HZ` deles.* */
export const HZ_DO_GRAVE = 100;

/**
 * **As `48` bandas** — *o `BAND_COUNT` do swiftify, declarado e nao derivado.*
 *
 * ===========================================================================
 * ***A VERDADE, DEPOIS DE ELA ME ESCAPAR DUAS VEZES***
 * ===========================================================================
 * *A primeira versao deste modulo nao tinha esta constante: tinha*
 *
 *     OITAVAS = log2(16000/40) = 8,6439
 *     BANDAS_POR_OITAVA = 5
 *
 * *e a contagem saia de `floor(8,6439 * 5) = **43**`.*
 *
 * ***E eu escrevi, ao lado do numero, que ele era "o MESMO 48 por outro
 * caminho"*** — *o que era falso: `43` nao e' `48`, e chamar-lhe o mesmo numero
 * foi uma frase de vaidade a tapar uma conta que eu nao tinha feito.*
 *
 * *A segunda vez foi pior, porque foi em codigo:* *troquei `bandas: 48` por
 * `bandas: BANDAS` — importando o `BANDAS` do **equalizador**, que e' um array
 * de `10` FREQUENCIAS e nao uma contagem.* *`Number([31,62,...])` e' `NaN`, o
 * `||` caiu no ombro, e o espectro passou a desenhar `43` bandas **enquanto o
 * comentario, o teste e o diagnostico diziam 48**.*
 *
 * > ### ***"Um numero que se deriva por acidente e se justifica por escrito***
 * > ### ***nao esta' medido: esta' defendido."***
 *
 * ***O `48` e' do swiftify e nao se deriva:*** *esta' escrito no
 * `spectrum.rs` deles como `BAND_COUNT: usize = 48`, ao lado do
 * `MIN_FREQUENCY_HZ = 40` e do `MAX_FREQUENCY_HZ = 16_000`* — *tres constantes
 * soltas, e nao uma formula.*
 * ===========================================================================
 */
export const BANDAS = 48;

/**
 * **Quantas oitavas tem a faixa mostrada** — *`40` a `16000`.*
 *
 * *Serve para o MAPA do grave (que fraccao do espectro fica abaixo do corte) e
 * para o teste conferir a escada.* ***Nao serve para contar bandas*** — *essa
 * conta e' a `BANDAS`, acima, e a historia esta' la'.*
 */
export const OITAVAS = Math.log2(HZ_MAX / HZ_MIN); // ~8.64 oitavas, de 40 a 16000

/**
 * **Quantas bandas cabem numa oitava** — *e' uma CONSEQUENCIA, nao uma escolha.*
 *
 * *`BANDAS / OITAVAS = 48 / 8,6439 = 5,55`.* *O antigo `5` era um numero que eu
 * tinha escolhido, e era ele que fazia a contagem cair a `43`.* *Agora ele sai
 * da divisao — *e no dia em que a faixa mudar, ele acompanha sozinho.*
 */
export const BANDAS_POR_OITAVA = BANDAS / OITAVAS;

// ===========================================================================
// 2026-10-26 — ***DUAS JANELAS, E NAO UMA — *a maior correccao deste modulo***
// ===========================================================================
// ***O primeiro desenho deste modulo escolhia UM tamanho de FFT, e o teste
// media o compromisso:***
//
//     faixa        | 4096   | 8192
//     -------------+--------+-------
//     sub-grave    | 1/8    | 1/8
//     grave        | 0/8    | 7/8     <<< o `8192` ganha aqui
//     medio-grave  | 7/8    | 8/8
//     medios       | 11/11  | 11/11
//     agudos       | 13/13  | 13/13
//
// *E eu escrevi, no `app.js`, que "abaixo dos 160 Hz NENHUMA FFT resolve" e que
// o `8192` "compra resolucao no grave ao preco do sub-grave".*
//
// > ### ***"Isso era verdade para UMA janela. Nao era verdade para o problema.***
// > ### ***Eu tinha tomado o compromisso como uma lei da fisica, quando era***
// > ### ***so' uma consequencia de so' ter uma janela."***
//
// ---------------------------------------------------------------------------
// ***E O SWIFTIFY NAO TEM UMA JANELA: TEM DUAS***
// ---------------------------------------------------------------------------
//     const MAIN_FFT_SIZE: usize = 4_096;              ->   21,5 Hz/bin
//     const BASS_FFT_SIZE: usize = MAIN_FFT_SIZE * 2;  ->   10,8 Hz/bin
//     const BASS_CUTOFF_HZ: f32 = 100.0;
//
// *Os dois espectros correm em paralelo, e **o mapa das bandas decide de qual
// le' cada uma**:*
//
//     abaixo de 100 Hz  -> le' da janela LONGA (8192) — *a resolucao manda*
//     de 100 Hz para cima -> le' da janela CURTA (4096) — *o transiente manda*
//
// > ### ***"A janela longo e' mais lenta (186 ms) — *e por isso nao pode servir
// > ### os agudos, onde 186 ms borra o ataque.* E a janela curta nao distingue
// > ### 45 Hz de 55 Hz — *e por isso nao pode servir o grave.* Cada uma faz o***
// > ### ***que a outra nao consegue, e nenhuma faz as duas coisas."***
//
// ---------------------------------------------------------------------------
// E O CORTE AOS `100 Hz` NAO E' ARBITRARIO
// ---------------------------------------------------------------------------
// *E' onde a resolucao da janela curta deixa de chegar:* *a `21,5 Hz/bin`, os
// `100 Hz` sao o bin 4 — *abaixo disso as bandas comecam a partilhar bins, que
// e' exactamente o defeito que este modulo existe para consertar.*
// ===========================================================================

/** **A janela principal** — *as bandas de `100 Hz` para cima, e a `21,5 Hz`/bin.* */
export const FFT_PRINCIPAL = 4096;
/** **A janela do grave** — *as bandas abaixo de `100 Hz`, e a `10,8 Hz`/bin.* */
export const FFT_DO_GRAVE = FFT_PRINCIPAL * 2;

// ===========================================================================
// A CONTA
// ===========================================================================

/**
 * **O mapeamento banda -> fatia de bins, para UMA janela.**
 *
 * *A funcao interna que constroi um mapa unico.* *Quem chama e' o
 * `mapearBandas`, que constroi os dois.*
 *
 * @param {number} n       *o `frequencyBinCount` desta janela*
 * @param {number} sr      *a taxa de amostragem*
 * @param {number} quantas *quantas bandas*
 * @param {number} fundo   *o fundo do mapa, em Hz*
 * @param {number} topo    *o topo do mapa, em Hz*
 */
function mapaDeUmaJanela(n, sr, quantas, fundo, topo) {
  const nyquist = sr / 2;
  const hzPorBin = nyquist / n;
  const de = new Int32Array(quantas);
  const ate = new Int32Array(quantas);
  const hzDe = new Float64Array(quantas);
  const hzAte = new Float64Array(quantas);

  // *A razao entre bandas vizinhas — **constante**, e e' isso que as torna
  // logaritmicas.*
  const razao = Math.pow(topo / fundo, 1 / quantas);

  // ***O CURSOR: cada banda comeca' ONDE A ANTERIOR ACABOU.***
  //
  // *A primeira tentativa calculava o fundo e o topo de cada banda de forma
  // independente, e depois forcava `ate >= de` para nao haver banda vazia.*
  // *MEDIDO: isso produzia **47 sobreposicoes em 48 bandas** — nos graves ha'
  // mais bandas do que bins, e o piso fazia varias bandas apontarem para o
  // MESMO bin.* *A mesma energia contava duas, tres, seis vezes.*
  //
  // > ### ***"Um piso que evita a banda vazia cria a banda repetida —***
  // > ### ***e uma barra que le o mesmo bin da vizinha nao e' uma barra."***
  //
  // *Com o cursor, a cobertura e' uma particao: sem buraco, sem repeticao, por
  // construcao.*
  let cursor = 0;
  let hz = fundo;
  for (let i = 0; i < quantas; i++) {
    const proximo = hz * razao;
    const b0 = Math.min(cursor, n - 1);
    // *O fim e' o ultimo bin cujo CENTRO ainda cai dentro da banda* — *e o `-1`
    // sobre o `ceil` faz a fronteira pertencer a' banda de baixo, e so' a ela.*
    let b1 = Math.ceil(proximo / hzPorBin) - 1;
    // **Mas nenhuma banda fica vazia** — *nem nenhuma invade a seguinte.*
    if (b1 < b0) b1 = b0;
    de[i] = b0;
    ate[i] = b1;
    hzDe[i] = hz;
    hzAte[i] = proximo;
    // *O cursor da banda seguinte e' o bin a seguir ao desta.*
    cursor = b1 + 1;
    hz = proximo;
  }
  // ***A ultima banda leva os bins que sobrarem — *mas so' quando ela e' a
  // ultima do ESPECTRO, e nao a ultima de um sub-mapa.***
  //
  // *MEDIDO, e era um defeito real:* *num mapa de duas janelas, a ultima banda
  // do mapa do grave terminava nos `100 Hz` — *que sao o bin 17 de 4096* — e
  // este `n - 1` cravava-lhe o bin **4095**, isto e' **22 kHz**.*
  //
  // > ### ***"Uma banda chamada `87.7-100 Hz` estava a ler ate' aos 22 kHz —***
  // > ### ***e a engolir, sozinha, o espectro que as outras 41 dividiam."***
  //
  // *A sobreposicao com a banda seguinte era o sintoma;* *o defeito era dar o
  // resto do binario a uma banda que nao e' a ultima de nada.*
  //
  // *A condicao e' `topo` chegar ao fim do que existe:* *so' a banda que
  // representa o topo do espectro e' que tem de apanhar a cauda.*
  const topoChegaAoFim = topo >= nyquist - 1e-6;
  if (quantas > 0 && topoChegaAoFim) ate[quantas - 1] = n - 1;

  return { de, ate, bandas: quantas, hzDe, hzAte };
}

/**
 * **O mapeamento bandas -> bins, para as DUAS janelas.**
 *
 * ***Cada banda sabe de que janela le'.*** *E' isso que faz o modulo usar a
 * resolucao da janela longa no grave e o tempo de resposta da curta no resto.*
 *
 * @param {object} opcoes
 * @param {number} opcoes.bins      *o `frequencyBinCount` da janela PRINCIPAL*
 * @param {number} opcoes.taxa      *a `sampleRate` real, em Hz*
 * @param {number} [opcoes.bandas]  *quantas bandas (por omissao, as derivadas)*
 * @param {number} [opcoes.hzMin]
 * @param {number} [opcoes.hzMax]
 * @param {number} [opcoes.hzGrave] *abaixo disto, le' da janela longa*
 * @returns {{de:Int32Array, ate:Int32Array, bandas:number, hzDe:Float64Array,
 *            hzAte:Float64Array, daJanela:Uint8Array, janelaDoGrave:boolean}}
 *          *`daJanela[i]` e' `0` para a janela principal e `1` para a do grave*
 */
export function mapearBandas({
  bins, taxa, bandas, hzMin = HZ_MIN, hzMax = HZ_MAX, hzGrave = HZ_DO_GRAVE,
} = {}) {
  const n = Math.max(1, Math.floor(Number(bins) || 0));
  const sr = Number(taxa);
  // ***A taxa TEM de ser real.*** *Sem ela nao ha Hz — *e inventar 44100 seria
  // um numero a passar por medido.*
  if (!Number.isFinite(sr) || sr <= 0) {
    throw new Error('a taxa de amostragem tem de ser um numero positivo');
  }
  // **E o topo nao pode passar Nyquist** — *acima dele nao ha nada, e pedir
  // bins que nao existem daria bandas vazias a fingir de banda.*
  const nyquist = sr / 2;
  const topo = Math.min(hzMax, nyquist);
  const fundo = Math.max(0, Math.min(hzMin, topo / 2));

  // =========================================================================
  // ***E AQUI ESTAVA O OMBRO QUE ESCONDIA A CONSTANTE.***
  // =========================================================================
  // *Antes:* `Number(bandas) || Math.round(OITAVAS * BANDAS_POR_OITAVA)`.
  //
  // *O `||` aceitava QUALQUER coisa que nao fosse `NaN` — *e por isso um valor
  // errado entrava calado.* *E o ombro era uma FORMULA (`43,2` arredondado), em
  // vez da constante do swiftify (`48`).*
  //
  // *Agora o numero tem nome, e um valor invalido e' um ERRO e nao um
  // silencio:* *quem chamar isto com um array — *como eu chamei* — *le' a
  // mensagem em vez de desenhar 43 bandas a achar que sao 48.*
  const quantas = bandas === undefined || bandas === null
    ? BANDAS
    : Math.floor(Number(bandas));
  if (!Number.isFinite(quantas) || quantas < 1) {
    throw new TypeError(
      `mapearBandas: 'bandas' tem de ser um numero >= 1, e recebi ${JSON.stringify(bandas)}`
      + ` (${typeof bandas}). *Se veio do equalizador, o 'BANDAS' de la' e' uma`
      + ` lista de FREQUENCIAS — o numero de bandas do espectro e' 'BANDAS', deste modulo.*`,
    );
  }

  // =========================================================================
  // ***AS DUAS JANELAS.***
  // =========================================================================
  // *A principal e' a que o chamador deu (`bins` = `fftSize / 2`).*
  // *A do grave tem **o DOBRO dos bins** — *e' o `BASS_FFT_SIZE` deles.*
  //
  // *Mas so' se o corte do grave fizer sentido:* *se `hzGrave` estiver acima do
  // topo, ou se a janela longa nao acrescentar resolucao (taxa baixa), nao ha'
  // razao para a ter — *e o mapa fica com uma janela so'.*
  const binsGrave = n * 2;
  const usaDuas = hzGrave > fundo && hzGrave < topo;
  // *A janela do grave so' serve se o bin dela for MAIS FINO que o da principal
  // — senao e' a mesma coisa com mais memoria.*
  const ganhoDeResolucao = usaDuas && (nyquist / binsGrave) < (nyquist / n);

  // *O mapa do grave cobre do fundo ATE' O CORTE; o principal, DO CORTE ao topo.*
  // *Cada um com as suas bandas — *e a soma das duas e' o numero pedido.*
  const fracaoDoGrave = ganhoDeResolucao
    ? Math.log(hzGrave / fundo) / Math.log(topo / fundo)
    : 0;
  const bandasDoGrave = Math.max(1, Math.round(quantas * fracaoDoGrave));
  const bandasDoPrincipal = Math.max(1, quantas - bandasDoGrave);
  // *E se uma delas ficar sem bandas, o corte nao se aplica.*
  const duas = ganhoDeResolucao && bandasDoGrave >= 1 && bandasDoPrincipal >= 1;

  const de = new Int32Array(quantas);
  const ate = new Int32Array(quantas);
  const hzDe = new Float64Array(quantas);
  const hzAte = new Float64Array(quantas);
  const daJanela = new Uint8Array(quantas);

  const gravezinhas = duas
    ? mapaDeUmaJanela(binsGrave, sr, bandasDoGrave, fundo, hzGrave)
    : null;
  const principais = mapaDeUmaJanela(
    n, sr,
    duas ? bandasDoPrincipal : quantas,
    duas ? hzGrave : fundo,
    topo,
  );

  for (let i = 0; i < quantas; i++) {
    if (duas && i < bandasDoGrave) {
      de[i] = gravezinhas.de[i];
      ate[i] = gravezinhas.ate[i];
      hzDe[i] = gravezinhas.hzDe[i];
      hzAte[i] = gravezinhas.hzAte[i];
      daJanela[i] = 1;
    } else {
      const j = duas ? i - bandasDoGrave : i;
      de[i] = principais.de[j];
      ate[i] = principais.ate[j];
      hzDe[i] = principais.hzDe[j];
      hzAte[i] = principais.hzAte[j];
      daJanela[i] = 0;
    }
  }

  return {
    de, ate, bandas: quantas, hzDe, hzAte, daJanela,
    janelaDoGrave: duas,
    /** *Quantos bins tem cada janela — *o `0` e' a principal, o `1` e' a do grave.* */
    binsDaJanela: duas ? [n, binsGrave] : [n, 0],
  };
}

/**
 * **Agrupa um PAR de quadros nas bandas — pelo RMS, com o pico a pesar.**
 *
 * ***Cada banda le' da janela que o mapa lhe disser*** — *e por isso esta funcao
 * recebe os dois quadros, e nao um.*
 *
 * ***Nao aloca:*** *escreve no `destino` que recebe.* *E' chamada 30 vezes por
 * segundo, e alocar um array por quadro seria lixo para o `GC` apanhar.*
 *
 * ===========================================================================
 * 2026-10-26 — ***A MEDIA FURA OUVIA UM TOM PURO E NAO O VIA***
 * ===========================================================================
 * *Esta funcao fazia a **media** dos bins, e havia um teste a trava-lo
 * («*a banda e a MEDIA dos bins*»).* ***A comparacao com a referencia do plano
 * mostrou que a media era o instrumento errado.***
 *
 * *O `swiftify` — a referencia que o proprio §12.5 do plano nomeia — faz, em
 * `SpectrumShaping.cpp` (`compact()`):*
 *
 *     `result[index] = clamp(rms * 0.72 + peak * 0.28, 0, 1)`
 *
 * *E o comentario deles diz **porque**:* *«point sampling would skip a narrow
 * vocal or synth peak entirely»* — *uma amostragem pontual deixaria passar um
 * pico estreito de voz ou de sintetizador.*
 *
 * ---------------------------------------------------------------------------
 * ***A MEDICAO — a mesma banda, dois sinais***
 * ---------------------------------------------------------------------------
 * *Sinal: um tom puro de 1 bin a `200` numa banda de 32 bins.*
 *
 *     media pura .............. `200 / 32` = **6,3**
 *     `rms*.72 + pico*.28` .... **81,5**        *-> **13x mais alto***
 *
 * *E no sinal espalhado (a banda toda a `120`), **os dois dao o mesmo**:*
 * *quando todos os bins valem o mesmo, `rms = media = pico`, e nao ha'
 * diferenca nenhuma a fazer.*
 *
 * > ### ***"A media trata todos os bins como iguais — *e o ouvido nao.***
 * > ### Um tom puro e' um pico estreito, e a media divide-o pela largura da
 * > ### banda inteira."***
 *
 * ***E o ganho na banda 30 (1760 Hz, 32 bins):*** **6,3 -> 81,5**, que e' o
 * que faz um solo de voz ou de sintetizador aparecer no anel em vez de
 * desaparecer.
 *
 * ***Foi o `RMS` que ficou com o peso maior (0,72)*** *— e nao o pico — *e e'
 * isso que mantem a razao do teste antigo: **o pico sozinho faria a barra
 * saltar; o RMS suaviza, e o pico so' levanta o que o RMS deixaria passar.***
 *
 * @param {Uint8Array|number[]} bytesPrincipal  *o `getByteFrequencyData` da principal*
 * @param {object} mapa                *o que o `mapearBandas` devolveu*
 * @param {Uint8Array|Float32Array} destino  *onde escrever — do tamanho `mapa.bandas`*
 * @param {Uint8Array|number[]|null} bytesGrave *o da janela do grave, ou `null`*
 * @returns {Uint8Array|Float32Array} *o proprio `destino`*
 */
export function agrupar(bytesPrincipal, mapa, destino, bytesGrave = null) {
  const { de, ate, bandas, daJanela } = mapa;
  const saida = destino ?? new Uint8Array(bandas);
  const quadros = [bytesPrincipal, bytesGrave];
  for (let i = 0; i < bandas; i++) {
    const q = quadros[daJanela ? daJanela[i] : 0] || bytesPrincipal;
    const n = q ? q.length : 0;
    const a = de[i];
    const b = ate[i];
    // *Uma banda cujos bins nao existem neste quadro vale zero* — *e nao o
    // ultimo valor, que seria uma barra presa no pico.*
    if (a >= n) { saida[i] = 0; continue; }
    const fim = Math.min(b, n - 1);
    // ***O pico E o rms, na mesma passagem.*** *Duas leituras do mesmo bin:
    // *e o mesmo laco, para nao pagar duas vezes por quadro.*
    let pico = 0;
    let somaDosQuadrados = 0;
    for (let k = a; k <= fim; k++) {
      const v = q[k];
      if (v > pico) pico = v;
      somaDosQuadrados += v * v;
    }
    const rms = Math.sqrt(somaDosQuadrados / (fim - a + 1));
    // *Os pesos sao os do `compact()` deles — *`0.72` / `0.28`.* *O `min` com
    // `255` e' a salvaguarda do `Uint8Array`: *a soma nao pode passar o byte.*
    saida[i] = Math.min(255, rms * 0.72 + pico * 0.28);
  }
  return saida;
}

/**
 * **A que faixa do ouvido uma banda pertence** — *pelo centro dela.*
 *
 * *Serve para os testes e para as sondas nomearem as bandas.*
 *
 * @param {number} hz
 * @returns {string} o nome da faixa, ou `'fora'`
 */
export function faixaDe(hz) {
  for (const f of FAIXAS) {
    if (hz >= f.de && hz < f.ate) return f.nome;
  }
  return 'fora';
}
