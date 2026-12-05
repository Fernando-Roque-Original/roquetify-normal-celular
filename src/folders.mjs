/**
 * folders.mjs — o modelo das PASTAS de playlists.
 *
 * PORQUE ESTE FICHEIRO EXISTE.
 * O Roquetify e' JavaScript puro: *um componente React nao corre aqui.*
 * Toda a regra vive desta lado, sem DOM e sem React — *o desenho vem depois.*
 *
 * O MODELO, e ele e' o de UMA so' lista.
 * Nao ha' «playlists em cima, pastas em baixo». Ha' **UMA ordem**, onde
 * playlists e pastas se misturam — *como no Discord:* *uma pasta ocupa o lugar
 * da primeira playlist que levou para dentro.*
 *
 *     playlists = [{ id, nome, capa_url }]            *nao mudou*
 *     pastas    = [{ id, nome, playlists_internas[] }]
 *     ordem     = [{ tipo: 'playlist'|'pasta', id }]  **a fila**
 *
 * ***A raiz deixa de ser derivavel de «nao estar em pasta».***
 * Com a ordem explicita, **raiz = os itens da `ordem`**, e as playlists
 * agrupadas saem dela — *mas continuam em `playlists`.*
 *
 * AS REGRAS DO OPERADOR, e sao tres:
 *
 *   1. ***uma playlist PODE estar em DUAS pastas.***  *Mas nao duas vezes na
 *      MESMA — *e e' isso que a confirmacao guarda.*
 *   2. ***«Musicas curtidas» e' fixa no topo*** — *ela NAO entra na `ordem`,
 *      e por isso nada a pode passar.
 *   3. ***arrastar reordena*** — *playlists e pastas, na mesma fila.*
 *
 * A INVARIANTE, e e' a unica:
 *   *cada id aparece **no maximo uma vez** na `ordem`;* *e todo o id dela
 *   existe em `playlists` ou `pastas`.*
 */

/** **A lista de exemplo.** *E' o que o `app.js` sanea na primeira arrancada.* */
export const PASTAS_INICIAIS = Object.freeze({
  pastas: [],
  // *a ordem vive ao lado das playlists; *nasce vazia e o app preenche-a*
  // *com as playlists que ja' tem, na ordem em que ja' as mostra*
  ordem: [],
});

const limpar = (v) => String(v ?? '').trim();

// ---------------------------------------------------------------------------
// A ORDEM
// ---------------------------------------------------------------------------

/**
 * ***A ordem normalizada contra o que existe.***
 *
 * *Trata tres doencas:*
 *   1. *itens da `ordem` cujo id ja' nao existe (playlist apagada)*
 *   2. *playlists que existem e NAO estao na fila nem em pasta (ficaram orfas
 *      num estado antigo) — entram no fim*
 *   3. *ids repetidos na `ordem` — fica o primeiro*
 *
 * *O que fica de fora, e e' de proposito:* *as playlists que estao **em alguma
 * pasta** nao entram «por orfa» — *elas vivem dentro dela.*
 */
export function normalizarOrdem(estado) {
  const idsDePlaylist = new Set((estado.playlists ?? []).map((p) => p.id));
  const idsDePasta = new Set((estado.pastas ?? []).map((p) => p.id));
  const dentro = new Set((estado.pastas ?? []).flatMap((p) => p.playlists_internas ?? []));

  const vistos = new Set();
  const ordem = [];
  for (const item of estado.ordem ?? []) {
    const tipo = item?.tipo === 'pasta' ? 'pasta' : 'playlist';
    const id = limpar(item?.id);
    if (!id || vistos.has(id)) continue;                 // *regra: um id, uma vez*
    if (tipo === 'playlist' && !idsDePlaylist.has(id)) continue;
    if (tipo === 'pasta' && !idsDePasta.has(id)) continue;
    vistos.add(id);
    ordem.push({ tipo, id });
  }

  // *as playlists que nao estao em pasta nem na fila entram no fim — *na ordem
  // do array `playlists`, que e' a que o app ja' usava*
  for (const pl of estado.playlists ?? []) {
    if (vistos.has(pl.id) || dentro.has(pl.id)) continue;
    vistos.add(pl.id);
    ordem.push({ tipo: 'playlist', id: pl.id });
  }

  return { ...estado, ordem };
}

/**
 * ***O que se VE^ na sidebar, na ordem.*** *E o unico sitio que a desenha.*
 *
 * *Devolve pares `{ tipo, ... }`:* *ora `{ tipo:'playlist', playlist }`,
 * ora `{ tipo:'pasta', pasta, playlists[] }` — *com as playlists ja' resolvidas.*
 *
 * ***«Musicas curtidas» NAO aparece aqui*** *— *ela e' fixa no topo e vive fora
 * da `ordem`.* *E' isso que garante que nada a passa.*
 */
export function itensDoDock(estado) {
  const normal = normalizarOrdem(estado);
  const porId = new Map((normal.playlists ?? []).map((p) => [p.id, p]));
  const pastas = new Map((normal.pastas ?? []).map((p) => [p.id, p]));

  return normal.ordem.map((item) => {
    if (item.tipo === 'pasta') {
      const pasta = pastas.get(item.id);
      const internas = (pasta.playlists_internas ?? []).map((id) => porId.get(id)).filter(Boolean);
      return { tipo: 'pasta', pasta, playlists: internas };
    }
    const playlist = porId.get(item.id);
    return { tipo: 'playlist', playlist };
  }).filter((x) => (x.tipo === 'pasta' ? x.pasta : x.playlist));
}

// ---------------------------------------------------------------------------
// MOVER UMA PLAYLIST PARA UMA PASTA — e a confirmacao
// ---------------------------------------------------------------------------

/** *As pastas onde esta' uma playlist.* */
export function pastasOndeEsta(estado, playlistId) {
  return (estado.pastas ?? []).filter((p) => (p.playlists_internas ?? []).includes(playlistId));
}

/**
 * ***Pode entrar nesta pasta?*** — *e o que a confirmacao pergunta.*
 *
 * *O operador:* ***«uma playlist pode estar em duas pastas SIM, porem deve ter
 * a confirmacao caso tente colocar ela na mesma pasta».***
 *
 * *Logo:*
 *
 *     ja' esta' NESTA pasta ......... NAO (e o caso que ele quer avisar)
 *     esta' nOUTRA pasta, entra aqui . SIM — *ela pode estar em duas*
 *
 * *Devolve `{ pode, motivo, jaEstaEm }` — *o `motivo` e' o texto do aviso.*
 */
export function podeEntrarNaPasta(estado, playlistId, pastaId) {
  const pasta = (estado.pastas ?? []).find((p) => p.id === pastaId);
  if (!pasta) return { pode: false, motivo: 'Esta pasta já não existe.' };
  if (!(estado.playlists ?? []).some((p) => p.id === playlistId)) {
    return { pode: false, motivo: 'Esta playlist já não existe.' };
  }
  if ((pasta.playlists_internas ?? []).includes(playlistId)) {
    return { pode: false, motivo: `Esta playlist já está na pasta «${pasta.nome}».`, jaEstaEm: pastaId };
  }
  return { pode: true, motivo: '', jaEstaEm: null };
}

/**
 * **Poe a playlist dentro da pasta.**
 *
 * ***Nao a retira de outras pastas*** *— *e' o requisito: pode estar em duas.*
 *
 * *E tira-a da `ordem`:* *uma playlist agrupada deixa de ser uma linha solta.*
 * (Se a pasta em que entra for **nova**, *a linha da pasta ocupa o lugar dela
 * — ver `criarPastaCom`.*)
 */
export function moverParaPasta(estado, playlistId, pastaId) {
  const ja = podeEntrarNaPasta(estado, playlistId, pastaId);
  if (!ja.pode) return estado;   // *a confirmacao ja' falou; nada muda*

  return {
    ...estado,
    pastas: (estado.pastas ?? []).map((p) => (
      p.id === pastaId
        ? { ...p, playlists_internas: [...(p.playlists_internas ?? []), playlistId] }
        : p
    )),
    ordem: (estado.ordem ?? []).filter((i) => !(i.tipo === 'playlist' && i.id === playlistId)),
  };
}

/** **Tira a playlist de uma pasta.** *Se ficar fora de todas, volta para o fim da fila.* */
export function tirarDaPasta(estado, playlistId, pastaId) {
  const pastas = (estado.pastas ?? []).map((p) => (
    p.id === pastaId
      ? { ...p, playlists_internas: (p.playlists_internas ?? []).filter((id) => id !== playlistId) }
      : p
  ));
  const aindaEmAlguma = pastas.some((p) => (p.playlists_internas ?? []).includes(playlistId));
  const ordem = aindaEmAlguma || (estado.ordem ?? []).some((i) => i.id === playlistId)
    ? (estado.ordem ?? [])
    : [...(estado.ordem ?? []), { tipo: 'playlist', id: playlistId }];
  return { ...estado, pastas, ordem };
}

/**
 * ***Sai de TODAS as pastas, e volta para a raiz.***
 *
 * *O operador:* ***«adicionar mecanica tanto de arrastar pra fora»*** *— *arrastar
 * uma playlist do balao para a lista da sidebar e' dizer «quero-a solta».*
 *
 * ***E' diferente do `tirarDaPasta`:*** *aquele tira de **uma** pasta (porque a
 * playlist pode estar em duas); *este tira de **todas** — *o gesto nao tem
 * ambiguidade: «para fora» e' para fora de tudo.*
 *
 * *Ela entra no **fim** da fila, que e' onde uma playlist solta nasce.*
 */
export function soltarNaRaiz(estado, playlistId) {
  const id = limpar(playlistId);
  if (!id) return estado;
  const pastas = (estado.pastas ?? []).map((p) => (
    (p.playlists_internas ?? []).includes(id)
      ? { ...p, playlists_internas: (p.playlists_internas ?? []).filter((x) => x !== id) }
      : p
  ));
  const jaNaFila = (estado.ordem ?? []).some((i) => i.tipo === 'playlist' && i.id === id);
  const ordem = jaNaFila
    ? (estado.ordem ?? [])
    : [...(estado.ordem ?? []), { tipo: 'playlist', id }];
  return { ...estado, pastas, ordem };
}

/**
 * ***MOVE de uma pasta para outra*** — *sai de todas, entra na que se escolheu.*
 *
 * *E' o gesto do arrastar entre pastas:* *«esta aqui, quero-a ali»* — *ao
 * contrario do `moverParaPasta`, que **acrescenta** (porque uma playlist pode
 * estar em duas).*
 *
 * *Nunca falha em silencio:* *devolve `{ estado, movida }`, e `movida: false`
 * quando ja' la' estava.*
 */
export function moverEntrePastas(estado, playlistId, pastaId) {
  const id = limpar(playlistId);
  const destino = limpar(pastaId);
  if (!id || !destino) return { estado, movida: false };
  const pasta = (estado.pastas ?? []).find((p) => p.id === destino);
  if (!pasta) return { estado, movida: false };
  // *ja' esta' nesta pasta e em mais nenhuma? entao nao ha' nada a fazer*
  const emTodas = (estado.pastas ?? []).filter((p) => (p.playlists_internas ?? []).includes(id));
  if (emTodas.length === 1 && emTodas[0].id === destino) return { estado, movida: false };

  const semEmLugarNenhum = (estado.pastas ?? []).map((p) => (
    (p.playlists_internas ?? []).includes(id)
      ? { ...p, playlists_internas: (p.playlists_internas ?? []).filter((x) => x !== id) }
      : p
  ));
  const comNova = semEmLugarNenhum.map((p) => (
    p.id === destino
      ? { ...p, playlists_internas: [...(p.playlists_internas ?? []), id] }
      : p
  ));
  // *e sai da fila: agrupada nao e' uma linha solta*
  const ordem = (estado.ordem ?? []).filter((i) => !(i.tipo === 'playlist' && i.id === id));
  return { estado: { ...estado, pastas: comNova, ordem }, movida: true };
}

// ---------------------------------------------------------------------------
// PASTAS
// ---------------------------------------------------------------------------

/**
 * ***Cria uma pasta e poe-na NO LUGAR da primeira playlist que leva.***
 *
 * *E' o gesto do Discord:* *seleccionas playlists, «criar pasta», e a pasta
 * nasce onde a primeira estava — *as outras descem da fila e entram nela.*
 *
 * *Sem playlists, a pasta nasce no fim.*
 */
export function criarPastaCom(estado, nome, playlistIds = []) {
  const existentes = new Set((estado.pastas ?? []).map((p) => p.id));
  let n = existentes.size + 1;
  let id = `pa-${n}`;
  while (existentes.has(id)) id = `pa-${++n}`;

  const nova = {
    id,
    nome: limpar(nome) || 'Nova pasta',
    playlists_internas: [...new Set(playlistIds.map(limpar).filter(Boolean))],
  };

  const ordem = [...(estado.ordem ?? [])];
  const primeiro = ordem.findIndex((i) => i.tipo === 'playlist' && nova.playlists_internas.includes(i.id));

  // *as playlists que entram saem da fila*
  const restante = ordem.filter((i) => !(i.tipo === 'playlist' && nova.playlists_internas.includes(i.id)));
  const referencia = primeiro >= 0 ? ordem[primeiro] : null;

  // *a pasta entra no indice onde estava a primeira — *ou no fim*
  let indice = restante.length;
  if (referencia) {
    // *conta quantos dos que ficaram estavam antes da primeira*
    let antes = 0;
    for (let k = 0; k < primeiro; k++) {
      if (restante.includes(ordem[k])) antes++;
    }
    indice = antes;
  }
  restante.splice(indice, 0, { tipo: 'pasta', id });

  return { ...estado, pastas: [...(estado.pastas ?? []), nova], ordem: restante };
}

/**
 * ***Soltar uma playlist SOBRE outra cria a pasta com as duas.***
 *
 * *O operador:* ***«automaticamente ao por uma playlist em cima de outra ja
 * criar a pasta».*** *E' o gesto do Discord — *arrastar um sobre o outro e os
 * dois ficam num grupo.*
 *
 * O NOME, e o porque^ deste. *Uma pasta chamada «Nova pasta» nao diz nada, e o
 * operador teria de a renomear logo a seguir.* *O nome nasce do que esta' la'
 * dentro:* ***«A e B»*** *— *e se for longo, **«A e mais 1»**.* *Sempre um nome
 * verdadeiro, e sempre editavel no menu.*
 *
 * *Se as duas **ja'** estiverem na mesma pasta, nao ha' pasta nova:* *devolve o
 * estado **tal e qual**, e `criarPastaComDuas` diz `null` — *quem chama avisa.*
 *
 * @returns {{ estado, idPasta: string|null, motivo: string }}
 */
export function criarPastaComDuas(estado, idA, idB) {
  const a = limpar(idA);
  const b = limpar(idB);
  if (!a || !b || a === b) {
    return { estado, idPasta: null, motivo: 'Precisa de duas playlists.' };
  }
  const existe = (id) => (estado.playlists ?? []).some((p) => p.id === id);
  if (!existe(a) || !existe(b)) {
    return { estado, idPasta: null, motivo: 'Uma das playlists já não existe.' };
  }

  // *ja' estao juntas? entao nao ha' nada a criar*
  const juntas = (estado.pastas ?? []).find(
    (p) => (p.playlists_internas ?? []).includes(a) && (p.playlists_internas ?? []).includes(b),
  );
  if (juntas) {
    return { estado, idPasta: null, motivo: `Estas duas já estão na pasta «${juntas.nome}».` };
  }

  // *o nome nasce do que esta' la' dentro*
  const porId = new Map((estado.playlists ?? []).map((p) => [p.id, p]));
  const nomeA = limpar(porId.get(a)?.nome) || 'Playlist';
  const nomeB = limpar(porId.get(b)?.nome) || 'Playlist';
  let nome = `${nomeA} e ${nomeB}`;
  // ***O LIMITE E' DO RESULTADO, nao das partes.*** *MEDIDO: com o `nomeA`
  // longo, `${nomeA} e mais 1` ficava com **68 caracteres** — *porque so' o
  // `nomeB` era trocado.* *Agora corta-se o que sobra, e o sufixo tambem conta.*
  if (nome.length > 44) {
    const sufixo = ' e mais 1';
    const espaco = Math.max(8, 44 - sufixo.length);
    nome = `${nomeA.slice(0, espaco).trimEnd()}${sufixo}`;
  }

  const proximo = criarPastaCom(estado, nome, [a, b]);
  const criada = proximo.pastas[proximo.pastas.length - 1];
  return { estado: proximo, idPasta: criada?.id ?? null, motivo: '' };
}

/** **Renomeia uma pasta.** *Nome vazio nao passa.* */
export function renomearPasta(estado, id, nome) {
  const novo = limpar(nome);
  if (!novo) return estado;
  return {
    ...estado,
    pastas: (estado.pastas ?? []).map((p) => (p.id === id ? { ...p, nome: novo } : p)),
  };
}

/**
 * ***Apaga a pasta — e EJETA todas as suas playlists para a raiz.***
 *
 * *As playlists que ficam **so'** nela voltam para a `ordem`, no **lugar da
 * pasta*** *(nao no fim — *e' o inverso do que a criou*).* *As que estao tambem
 * noutra pasta ficam la' — *e nao voltam para a fila.*
 *
 * ***Nunca toca em `estado.playlists`.***
 */
export function apagarPasta(estado, id) {
  const pasta = (estado.pastas ?? []).find((p) => p.id === id);
  const ejetadas = pasta ? [...(pasta.playlists_internas ?? [])] : [];
  const restantes = (estado.pastas ?? []).filter((p) => p.id !== id);

  const aindaEmAlguma = new Set(restantes.flatMap((p) => p.playlists_internas ?? []));
  const voltam = ejetadas.filter((pl) => !aindaEmAlguma.has(pl));

  const ordem = [...(estado.ordem ?? [])];
  const indice = ordem.findIndex((i) => i.tipo === 'pasta' && i.id === id);
  if (indice >= 0) {
    ordem.splice(indice, 1, ...voltam.map((pl) => ({ tipo: 'playlist', id: pl })));
  } else {
    ordem.push(...voltam.map((pl) => ({ tipo: 'playlist', id: pl })));
  }

  return { ...estado, pastas: restantes, ordem };
}

// ---------------------------------------------------------------------------
// REORDENAR — o arrastar
// ---------------------------------------------------------------------------

/**
 * ***Move um item da fila para outra posicao.***
 *
 * *`de` e `para` sao indices da `ordem`.* *O operador:* ***«adicionar uma
 * animacao de "fila" ali caso eu queira subir uma playlist ou uma pasta pra
 * cima, so' arrastar».***
 *
 * *Nao ha' restricao de chegar acima de «Musicas curtidas»:* *ela **nao esta'
 * na fila**, por isso e' impossivel.*
 *
 * ***Remove-se primeiro, e insere-se depois*** *— *sem aritmetica de indices
 * espalhada por quem chama.*
 */
export function moverNaFilaDasPastas(estado, de, para) {
  const ordem = [...(estado.ordem ?? [])];
  if (de < 0 || de >= ordem.length || para < 0 || para >= ordem.length) return estado;
  if (de === para) return estado;
  const [item] = ordem.splice(de, 1);
  ordem.splice(para, 0, item);
  return { ...estado, ordem };
}

/**
 * ***O item arrastado passa a estar NO LUGAR do alvo*** — *e e' isto que o
 * `drop` da sidebar usa.*
 *
 * ***Substitui a aritmetica que estava no `app.js`, e que tinha um defeito:***
 *
 *     const de = ordem.findIndex(a); let para = ordem.findIndex(b);
 *     if (de < para) para -= 1;          // <- so' quando o alvo esta' DEPOIS
 *     if (de === para) return;           // <- e este apagava movimentos legitimos
 *
 * ***MEDIDO no app:*** *arrastar a 2.a playlist para cima da 1.a dava
 * `de=1`, `para=0`; *arrastar a 1.a para cima da 2.a dava `de=0`, `para=1`
 * -> `para` ficava `0` -> **`de === para`** -> *a accao saia **sem gravar**, e
 * o ecra ainda assim mudava.*
 *
 * *Aqui a ordem e' explicita:* *tira-se o arrastado, acha-se o alvo na lista
 * **sem ele**, e insere-se **antes** do alvo.* *Nenhum indice e' ajustado a mao.*
 *
 * *Devolve `estado` tal e qual quando nao ha' nada a fazer — *quem chama compara
 * por referencia e sabe se mexeu.*
 */
export function moverParaCimaDe(estado, idArrastado, idAlvo) {
  const arrastado = limpar(idArrastado);
  const alvo = limpar(idAlvo);
  if (!arrastado || !alvo || arrastado === alvo) return estado;

  const ordem = [...(estado.ordem ?? [])];
  const de = ordem.findIndex((i) => i.id === arrastado);
  if (de < 0) return estado;
  const para = ordem.findIndex((i) => i.id === alvo);
  if (para < 0) return estado;
  if (de === para) return estado;

  // *1. o que estava antes do alvo, e o alvo*
  const [item] = ordem.splice(de, 1);
  // *2. agora procuro outra vez — *o indice do alvo pode ter mudado*
  const novoAlvo = ordem.findIndex((i) => i.id === alvo);
  if (novoAlvo < 0) return estado;
  // *3. insiro ANTES do alvo; se estava ja' imediatamente antes, nao muda nada*
  if (novoAlvo === de) {
    ordem.splice(de, 0, item);
    return estado;   // *mesma posicao: nada mudou*
  }
  ordem.splice(novoAlvo, 0, item);
  return { ...estado, ordem };
}

/** *E' a `ordem` derivada, so' com playlists — *para o app poder juntar as que nao estao em pasta.* */
export function playlistsNaRaiz(estado) {
  const normal = normalizarOrdem(estado);
  const dentro = new Set((normal.pastas ?? []).flatMap((p) => p.playlists_internas ?? []));
  const porId = new Map((normal.playlists ?? []).map((p) => [p.id, p]));
  return normal.ordem
    .filter((i) => i.tipo === 'playlist' && !dentro.has(i.id))
    .map((i) => porId.get(i.id))
    .filter(Boolean);
}

/** *As capas do mosaico da pasta — *no maximo `n`, e so' as que tem capa.* */
export function capasDaPasta(estado, pasta, n = 4) {
  const porId = new Map((estado.playlists ?? []).map((p) => [p.id, p]));
  return (pasta?.playlists_internas ?? [])
    .map((id) => porId.get(id)?.capa_url)
    .filter(Boolean)
    .slice(0, n);
}

// ---------------------------------------------------------------------------
// A PERSISTENCIA — *a mesma regra das playlists: saneia ao ler*
// ---------------------------------------------------------------------------

/** *A chave do armazenamento.* *Ao lado das playlists, nunca dentro delas.* */
export const PASTAS_KEY = 'roquetify:pastas';

/** **O estado vazio** — *o que se grava quando nao ha nada.* */
export const PASTAS_VAZIAS = Object.freeze({ pastas: [], ordem: [] });

/**
 * ***O saneador.*** *Nada entra no modelo sem passar por aqui.*
 *
 * *A regra do app e a mesma das playlists:* *o que vem do armazenamento pode
 * estar de qualquer maneira, e uma reconstrucao descuidada **descarta dados em
 * silencio**.*
 *
 * *O que este saneia:*
 *
 *     1. o que nao e' um objecto
 *     2. pastas sem id, ou com id repetido
 *     3. pastas cujo nome nao e' texto
 *     4. playlists_internas que nao e' array, ou tem ids repetidos
 *        *— a regra que o operador quer guardada: nunca duas vezes na MESMA*
 *     5. a `ordem`, item a item, com tipo e id validos
 *
 * *Nao pode validar os ids da `ordem` contra as playlists reais: nao as
 * conhece.* *Isso e' o `normalizarOrdem`, que recebe o estado completo.*
 */
export function sanearPastas(bruto) {
  const fonte = bruto && typeof bruto === 'object' ? bruto : {};
  const lista = Array.isArray(fonte.pastas) ? fonte.pastas : [];
  const vistos = new Set();
  const pastas = [];

  for (const p of lista) {
    if (!p || typeof p !== 'object') continue;
    const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : null;
    if (!id || vistos.has(id)) continue;
    vistos.add(id);

    const nome = typeof p.nome === 'string' && p.nome.trim() ? p.nome.trim() : 'Nova pasta';
    const internas = Array.isArray(p.playlists_internas) ? p.playlists_internas : [];
    const playlists_internas = [
      ...new Set(internas.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim())),
    ];

    pastas.push({ id, nome, playlists_internas });
  }

  const ordem = Array.isArray(fonte.ordem) ? fonte.ordem : [];

  return {
    pastas,
    ordem: ordem
      .filter((i) => i && typeof i === 'object')
      .map((i) => ({
        tipo: i.tipo === 'pasta' ? 'pasta' : 'playlist',
        id: typeof i.id === 'string' ? i.id.trim() : '',
      }))
      .filter((i) => i.id),
  };
}
