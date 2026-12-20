package com.roquetify.desktop;

// ===========================================================================
// /api/music-collection — A PAGINA DE ALBUM, ARTISTA E PLAYLIST
// ===========================================================================
//
// ***A auditoria encontrou esta rota em falta (501) e o impacto e' grande:***
//
//     app.js L6371  async function renderCollection(route) {
//     app.js L6378    sourceStatus.textContent = "Carregando colecao publica…";
//     app.js L6380    const response = await fetch(`/api/music-collection?type=…&id=…`);
//     app.js L6385    if (!response.ok) throw new Error(data.error ?? "Colecao indisponivel");
//
// *Ou seja: **tocar num album ou num artista da' erro**.*
//
// ---------------------------------------------------------------------------
// O CONTRATO (lido do `server.mjs` L3462)
// ---------------------------------------------------------------------------
//     GET /api/music-collection?type=artists|albums|playlists&id=deezer:123
//
//     -> { collection: {...}, tracks: [...], related?: [...], provider: "Deezer" }
//
// *O `type` decide o caminho; o `id` traz o prefixo do provedor.*
//
// ---------------------------------------------------------------------------
// O QUE O DEEZER DEVOLVE (medido em `server.mjs` L974)
// ---------------------------------------------------------------------------
//     artistas : artist/ID  +  artist/ID/top?limit=50  +  artist/ID/related?limit=8
//     albuns   : album/ID      -> `.tracks.data[]`
//     playlists: playlist/ID   -> `.tracks.data[]`
//
// ---------------------------------------------------------------------------
// OS MAPEADORES (copiados de `src/providers.js` L667-L790)
// ---------------------------------------------------------------------------
//   *mapDeezerTrack*
//     id -> "deezer:<id>", type "tracks", name, creator,
//     tags [album.title, "Explicita"], tone "#a238ff",
//     artworkUrl (maior capa), streamUrl "resolve:<isrc|id>",
//     previewUrl, externalUrl, durationSeconds, popularity,
//     source "deezer", sourceLabel "Deezer · resolver ao tocar"
//
//   *mapDeezerArtist* -> id "deezer:artist:<id>", type "artists", ...
//   *mapDeezerAlbum*  -> id "deezer:album:<id>",  type "albums", ...
//   *mapDeezerPlaylist* -> id "deezer:playlist:<id>", type "playlists", ...
// ===========================================================================

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class ColecaoMusical {

    private static final String UA = "Roquetify/5.1.0 (Android)";
    static volatile String apiBaseUrl = "https://api.deezer.com";

    private static final Pattern PAT_CREDITOS_PAREN =
            Pattern.compile("(?iu)[\\(\\[]\\s*(?:feat\\.?|ft\\.?|featuring|participa[c\\u00e7][a\\u00e3]o|prod\\.?|produced\\s+by)\\b[^\\)\\]]*[\\)\\]]");
    private static final Pattern PAT_CREDITOS_SUFIXO =
            Pattern.compile("(?iu)\\b(?:feat\\.?|ft\\.?|featuring|participa[c\\u00e7][a\\u00e3]o|prod\\.?|produced\\s+by)\\s+.+$");
    private static final Pattern PAT_TIMESTAMPS =
            Pattern.compile("\\b\\d{1,2}:\\d{2}\\b");

    private static final Pattern PAT_SEQ_V =
            Pattern.compile("(?iu)(?:^|[\\s(\\[\\-\\u2013\\u2014/:|])v\\.?\\s*([1-9]\\d*)(?:\\.0)?(?=$|[\\s)\\]\\-\\u2013\\u2014/:|,.!?])");
    private static final Pattern PAT_SEQ_VERSAO =
            Pattern.compile("(?iu)\\b(?:ver(?:s[a\\u00e3]o|sion|\\.)?)\\s*([1-9]\\d?)(?:\\.0)?\\b");
    private static final Pattern PAT_SEQ_PONTO_ZERO =
            Pattern.compile("(?iu)(?:^|[\\s(\\[\\-\\u2013\\u2014/:|])([2-9])\\.0(?=$|[\\s)\\]\\-\\u2013\\u2014/:|,.!?])");
    private static final Pattern PAT_SEQ_PARTE =
            Pattern.compile("(?iu)\\b(?:pt\\.?|part(?:e)?)\\s*([1-9]\\d?|x|ix|viii|vii|vi|v|iv|iii|ii|i)\\b");
    private static final Pattern PAT_DIGITO_SEQUENCIA =
            Pattern.compile("\\b[2-9]\\b");
    private static final Pattern PAT_SUFIXO_NUMERICO_PROPRIO =
            Pattern.compile("^(.+?[a-z]{2,}[a-z0-9\\s'\\u2019\\u00b4`-]*)\\s+([2-9])(?=\\s*(?:[-\\u2013\\u2014|/:(\\[\\]].*)?$)(?!\\s*-?\\s*bits?\\b)");
    private static final Pattern PAT_PREFIXO_NUMERO_CATALOGO =
            Pattern.compile("\\b(?:no|num|numero|number|track|faixa)\\.?$");

    static final Pattern PAT_VERSAO_ESTILO_ALTERADA = Pattern.compile(
            "(?iu)\\b(?:vers[a\\u00e3]o\\s+(metal|rock|ac[u\\u00fa]stic[ao]|forr[o\\u00f3]|piseiro|brega|funk|pagode|sertanej[oa]|trap|drill|phonk|lofi|lo-fi|piano|estendida|alternativa)"
            + "|(radio|extended|alternate|metal|rock|lofi|lo-fi)\\s+version)\\b"
    );

    private static String limparCreditosParaSequencia(String textoBruto) {
        if (textoBruto == null || textoBruto.isEmpty()) return "";
        String t = PAT_CREDITOS_PAREN.matcher(textoBruto).replaceAll(" ");
        t = PAT_CREDITOS_SUFIXO.matcher(t).replaceAll(" ");
        t = PAT_TIMESTAMPS.matcher(t).replaceAll(" ");
        return t;
    }

    private static String dobrarAcentosECaixa(String textoBruto) {
        String limpo = limparCreditosParaSequencia(textoBruto);
        if (limpo.isEmpty()) return "";
        String nfd = java.text.Normalizer.normalize(limpo, java.text.Normalizer.Form.NFD);
        return nfd.replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .toLowerCase(java.util.Locale.ROOT)
                .trim();
    }

    private static String normalizarPalavrasBase(String textoBruto) {
        String d = dobrarAcentosECaixa(textoBruto);
        if (d.isEmpty()) return "";
        return d.replaceAll("[^a-z0-9]+", " ").trim();
    }

    private static int romanoOuInteiroParaSequencia(String token) {
        if (token == null || token.isEmpty()) return 0;
        String t = token.trim().toLowerCase(java.util.Locale.ROOT);
        if (t.matches("\\d+")) {
            try { return Integer.parseInt(t); } catch (NumberFormatException e) { return 0; }
        }
        if ("i".equals(t)) return 1;
        if ("ii".equals(t)) return 2;
        if ("iii".equals(t)) return 3;
        if ("iv".equals(t)) return 4;
        if ("v".equals(t)) return 5;
        if ("vi".equals(t)) return 6;
        if ("vii".equals(t)) return 7;
        if ("viii".equals(t)) return 8;
        if ("ix".equals(t)) return 9;
        if ("x".equals(t)) return 10;
        return 0;
    }

    /**
     * Extrai marcador explicito de sequencia/edicao numerada no titulo bruto
     * (`V2..V9`, `Ver. 2`, `Versao 2`, `Version 2`, `2.0`, `Pt. 2`, `Part 2`, `Parte 2`, `Part II`).
     * `V1` / `Pt. 1` normaliza para `""` (compativel com o original sem numero, mas incompativel com `V2+`).
     */
    public static String extrairMarcadorDeSequencia(String textoBruto) {
        String texto = limparCreditosParaSequencia(textoBruto);
        if (texto.trim().isEmpty()) return "";
        Matcher mv = PAT_SEQ_V.matcher(texto);
        if (mv.find()) {
            int n = romanoOuInteiroParaSequencia(mv.group(1));
            return n >= 2 ? ("v" + n) : "";
        }
        Matcher mver = PAT_SEQ_VERSAO.matcher(texto);
        if (mver.find()) {
            int n = romanoOuInteiroParaSequencia(mver.group(1));
            return n >= 2 ? ("v" + n) : "";
        }
        Matcher mpz = PAT_SEQ_PONTO_ZERO.matcher(texto);
        if (mpz.find()) {
            int n = romanoOuInteiroParaSequencia(mpz.group(1));
            return n >= 2 ? ("v" + n) : "";
        }
        Matcher mpt = PAT_SEQ_PARTE.matcher(texto);
        if (mpt.find()) {
            int n = romanoOuInteiroParaSequencia(mpt.group(1));
            return n >= 2 ? ("pt" + n) : "";
        }
        return "";
    }

    /**
     * Detecta sequencia por sufixo numerico simples (`"<TituloBase> 2".."<TituloBase> 9"`),
     * espelhando `detectarSequenciaSufixoNumerico` em `src/marcadores-de-versao.mjs`.
     */
    public static String detectarSequenciaSufixoNumerico(String consultaBruta, String candidatoBruto) {
        String baseConsulta = normalizarPalavrasBase(consultaBruta);
        String candidatoDobrado = dobrarAcentosECaixa(candidatoBruto);
        if (baseConsulta.isEmpty() || candidatoDobrado.isEmpty()) return "";
        if (PAT_DIGITO_SEQUENCIA.matcher(baseConsulta).find()) return "";

        String[] partes = baseConsulta.split("\\s+");
        StringBuilder padraoBase = new StringBuilder();
        int count = 0;
        for (String p : partes) {
            if (p.isEmpty()) continue;
            if (count > 0) padraoBase.append("[\\s'\\u2019\\u00b4`-]+");
            padraoBase.append(Pattern.quote(p));
            count++;
        }
        if (count == 0) return "";

        Pattern re = Pattern.compile(
                "(?:^|[^a-z0-9])" + padraoBase
                + "\\s+([2-9])(?=\\s*(?:[-\\u2013\\u2014|/:(\\[\\]]|$))(?!\\s*-?\\s*bits?\\b)"
        );
        Matcher m = re.matcher(candidatoDobrado);
        if (!m.find()) return "";
        return "v" + m.group(1);
    }

    /** Extrai a classe normalizada de versao de estilo/edicao alterada (ex.: `VERSAO METAL` -> `metal`), ou `""`. */
    public static String extrairEdicaoEstiloAlterada(String textoBruto) {
        if (textoBruto == null || textoBruto.isEmpty()) return "";
        Matcher m = PAT_VERSAO_ESTILO_ALTERADA.matcher(textoBruto);
        if (!m.find()) return "";
        String qual = m.group(1) != null ? m.group(1) : m.group(2);
        if (qual == null || qual.isEmpty()) return "";
        String norm = dobrarAcentosECaixa(qual).replace("-", "");
        if (norm.startsWith("acustic")) return "acustica";
        if (norm.startsWith("sertanej")) return "sertanejo";
        if ("estendida".equals(norm)) return "extended";
        if ("alternativa".equals(norm)) return "alternate";
        return norm;
    }

    public static boolean temVersaoEstiloAlterada(String textoBruto) {
        return !extrairEdicaoEstiloAlterada(textoBruto).isEmpty();
    }

    public static boolean edicoesEstiloCompativeis(String consultaBruta, String candidatoBruto) {
        return extrairEdicaoEstiloAlterada(consultaBruta)
                .equals(extrairEdicaoEstiloAlterada(candidatoBruto));
    }

    /**
     * Verifica se o titulo pedido e o candidato pertencem a mesma sequencia numerada,
     * incluindo tanto marcadores explicitos (`V2`, `Pt. 2`, `Versao 2`, `2.0`) quanto
     * sufixos numericos diretos (`"Tipo Tobi"` vs `"Tipo Tobi 2"`).
     */
    public static boolean sequenciasCompativeis(String consultaBruta, String candidatoBruto) {
        String seqPedida = extrairMarcadorDeSequencia(consultaBruta);
        String seqObtida = extrairMarcadorDeSequencia(candidatoBruto);

        if (seqPedida.isEmpty()) {
            String consultaDobrada = dobrarAcentosECaixa(consultaBruta);
            Matcher mProp = PAT_SUFIXO_NUMERICO_PROPRIO.matcher(consultaDobrada);
            if (mProp.find()) {
                String prefixo = mProp.group(1).trim();
                if (!PAT_PREFIXO_NUMERO_CATALOGO.matcher(prefixo).find()
                        && !PAT_DIGITO_SEQUENCIA.matcher(normalizarPalavrasBase(prefixo)).find()) {
                    String seqSufixoPedido = "v" + mProp.group(2);
                    if (!seqObtida.isEmpty()) {
                        String basePrefixo = normalizarPalavrasBase(prefixo);
                        String baseCand = normalizarPalavrasBase(candidatoBruto);
                        if (!basePrefixo.isEmpty() && (" " + baseCand + " ").contains(" " + basePrefixo + " ")) {
                            seqPedida = seqSufixoPedido;
                        }
                    } else {
                        seqPedida = seqSufixoPedido;
                        seqObtida = detectarSequenciaSufixoNumerico(prefixo, candidatoBruto);
                    }
                }
            }
        }

        if (seqPedida.isEmpty() && seqObtida.isEmpty()) {
            String sufCand = detectarSequenciaSufixoNumerico(consultaBruta, candidatoBruto);
            if (!sufCand.isEmpty()) return false;
            String sufCons = detectarSequenciaSufixoNumerico(candidatoBruto, consultaBruta);
            if (!sufCons.isEmpty()) return false;
            return true;
        }
        return seqPedida.equals(seqObtida);
    }

    /** Verifica compatibilidade conjunta de sequencia numerada (`V2`, `2`, `Pt. 2`) e edicao de estilo (`VERSAO METAL`, etc.). */
    public static boolean versoesCompativeis(String consultaBruta, String candidatoBruto) {
        return sequenciasCompativeis(consultaBruta, candidatoBruto)
                && edicoesEstiloCompativeis(consultaBruta, candidatoBruto);
    }

    /**
     * *Monta a resposta JSON de uma colecao do Deezer.*
     *
     * @param tipo  `artists`, `albums` ou `playlists`
     * @param idPuro *o id **sem** o prefixo `deezer:`*
     * @return o JSON, ou `null` se falhou
     */
    public static String doDeezer(String tipo, String idPuro) {
        if (idPuro == null || !idPuro.matches("\\d+")) return null;
        if (!tipo.equals("artists") && !tipo.equals("albums") && !tipo.equals("playlists")) {
            return null;
        }

        String base = apiBaseUrl;
        if (tipo.equals("artists")) {
            String artista = pedir(base + "/artist/" + idPuro);
            if (artista == null || artista.contains("\"error\"")) return null;
            String nomeArtista = texto(artista, "name");
            String topo = pedir(base + "/artist/" + idPuro + "/top?limit=50");
            String albuns = pedir(base + "/artist/" + idPuro + "/albums?limit=24");
            String relacionados = pedir(base + "/artist/" + idPuro + "/related?limit=8");

            StringBuilder sb = new StringBuilder();
            sb.append("{\"provider\":\"Deezer\",\"collection\":")
                    .append(artista(artista))
                    .append(",\"tracks\":").append(listaDeFaixas(topo))
                    .append(",\"albums\":").append(listaDeAlbuns(albuns, nomeArtista));
            if (relacionados != null) {
                sb.append(",\"related\":").append(listaDeArtistas(relacionados));
            }
            sb.append('}');
            return sb.toString();
        }

        String entidade = pedir(base + "/"
                + (tipo.equals("albums") ? "album/" : "playlist/") + idPuro);
        if (entidade == null || entidade.contains("\"error\"")) return null;

        String colecao = tipo.equals("albums") ? album(entidade) : playlist(entidade);
        return "{\"provider\":\"Deezer\",\"collection\":" + colecao
                + ",\"tracks\":" + listaDeFaixas(entidade) + "}";
    }

    // -----------------------------------------------------------------------
    // as listas
    // -----------------------------------------------------------------------

    /** *Le' `{"data":[…],…}` e mapeia cada elemento como faixa.* */
    private static String listaDeFaixas(String json) {
        if (json == null) return "[]";
        String dados = blocoDeDados(json);
        StringBuilder sb = new StringBuilder("[");
        int n = 0;
        for (String obj : objectosDe(dados)) {
            String t = faixa(obj);
            if (t == null) continue;
            if (n++ > 0) sb.append(',');
            sb.append(t);
        }
        return sb.append(']').toString();
    }

    /** *Le' `{"data":[…],…}` e mapeia cada elemento como artista.* */
    private static String listaDeArtistas(String json) {
        if (json == null) return "[]";
        String dados = blocoDeDados(json);
        StringBuilder sb = new StringBuilder("[");
        int n = 0;
        for (String obj : objectosDe(dados)) {
            String a = artista(obj);
            if (a == null) continue;
            if (n++ >= 8) break;
            if (n > 1) sb.append(',');
            sb.append(a);
        }
        return sb.append(']').toString();
    }

    /** *Le' `{"data":[…],…}` de `/artist/<id>/albums?limit=24` e mapeia cada album.* */
    private static String listaDeAlbuns(String json, String artistaFallback) {
        if (json == null) return "[]";
        String dados = blocoDeDados(json);
        StringBuilder sb = new StringBuilder("[");
        int n = 0;
        for (String obj : objectosDe(dados)) {
            String al = album(obj, artistaFallback);
            if (al == null) continue;
            if (n++ >= 24) break;
            if (n > 1) sb.append(',');
            sb.append(al);
        }
        return sb.append(']').toString();
    }

    // -----------------------------------------------------------------------
    // os mapeadores — `src/providers.js` L667-L790
    // -----------------------------------------------------------------------

    private static String faixa(String o) {
        String id = texto(o, "id");
        String nome = texto(o, "title");
        String criador = textoAninhado(o, "artist", "name");
        if (id == null || !id.matches("\\d+")) return null;
        if (nome == null || nome.isEmpty()) return null;
        if (criador == null || criador.isEmpty()) return null;

        String previa = campoString(o, "preview");
        String isrc = texto(o, "isrc");
        String artistaId = textoAninhadoNum(o, "artist", "id");
        String albumTitulo = textoAninhado(o, "album", "title");
        String capa = maiorCapa(o);
        String link = campoString(o, "link");
        int dur = (int) numero(o, "duration");
        int rank = (int) numero(o, "rank");

        StringBuilder sb = new StringBuilder();
        sb.append("{\"id\":\"deezer:").append(id).append('"')
                .append(",\"remoteId\":\"deezer:").append(id).append('"');
        if (artistaId != null && artistaId.matches("\\d+")) {
            sb.append(",\"artistRemoteId\":\"deezer:").append(artistaId).append('"');
        }
        sb.append(",\"type\":\"tracks\"")
                .append(",\"name\":\"").append(esc(nome)).append('"')
                .append(",\"creator\":\"").append(esc(criador)).append('"')
                .append(",\"tags\":[")
                .append(albumTitulo != null && !albumTitulo.isEmpty()
                        ? "\"" + esc(albumTitulo) + "\"" : "")
                .append("]")
                .append(",\"tone\":\"#a238ff\"")
                .append(",\"artworkUrl\":\"").append(esc(capa)).append('"')
                .append(",\"streamUrl\":\"resolve:")
                .append(esc(isrc != null && !isrc.isEmpty() ? isrc : id)).append('"')
                .append(",\"playbackType\":\"youtube-resolve\"")
                .append(",\"fullOnly\":true");
        if (previa != null && previa.startsWith("https://")) {
            sb.append(",\"previewUrl\":\"").append(esc(previa)).append('"');
        }
        sb.append(",\"externalUrl\":\"")
                .append(esc(link != null ? link : "https://www.deezer.com/track/" + id)).append('"')
                .append(",\"durationSeconds\":").append(dur)
                .append(",\"source\":\"deezer\"")
                .append(",\"sourceLabel\":\"Deezer · resolver ao tocar\"")
                .append(",\"popularity\":").append(rank);
        if (isrc != null && !isrc.isEmpty()) {
            sb.append(",\"isrc\":\"").append(esc(isrc)).append('"');
        }
        return sb.append('}').toString();
    }

    private static String artista(String o) {
        String id = texto(o, "id");
        String nome = texto(o, "name");
        if (id == null || !id.matches("\\d+")) return null;
        if (nome == null || nome.isEmpty()) return null;
        int fas = (int) numero(o, "nb_fan");
        String capa = maiorFoto(o);
        return "{\"id\":\"deezer:artist:" + id + "\",\"remoteId\":\"deezer:" + id + "\""
                + ",\"type\":\"artists\",\"name\":\"" + esc(nome) + "\""
                + ",\"creator\":\"" + (fas > 0 ? esc(String.format("%,d", fas) + " seguidores") : "Deezer") + "\""
                + ",\"tags\":[\"Deezer\"],\"tone\":\"#a238ff\""
                + ",\"artworkUrl\":\"" + esc(capa) + "\""
                + ",\"externalUrl\":\"https://www.deezer.com/artist/" + id + "\""
                + ",\"source\":\"deezer\",\"sourceLabel\":\"Deezer\""
                + ",\"popularity\":" + fas + "}";
    }

    private static String album(String o) {
        return album(o, null);
    }

    private static String album(String o, String artistaFallback) {
        String id = texto(o, "id");
        String nome = texto(o, "title");
        String criador = textoAninhado(o, "artist", "name");
        if (criador == null || criador.isEmpty()) criador = artistaFallback;
        if (id == null || !id.matches("\\d+")) return null;
        if (nome == null || nome.isEmpty()) return null;
        if (criador == null || criador.isEmpty()) criador = "Deezer";
        String data = campoString(o, "release_date");
        String tipoReg = campoString(o, "record_type");
        String link = campoString(o, "link");
        StringBuilder tags = new StringBuilder();
        if (data != null && !data.isEmpty()) tags.append('"').append(esc(data)).append('"');
        if (tipoReg != null && !tipoReg.isEmpty()) {
            if (tags.length() > 0) tags.append(',');
            tags.append('"').append(esc(tipoReg)).append('"');
        }
        return "{\"id\":\"deezer:album:" + id + "\",\"remoteId\":\"deezer:" + id + "\""
                + ",\"type\":\"albums\",\"name\":\"" + esc(nome) + "\""
                + ",\"creator\":\"" + esc(criador) + "\""
                + ",\"tags\":[" + tags + "]"
                + ",\"tone\":\"#a238ff\""
                + ",\"artworkUrl\":\"" + esc(maiorCapa(o)) + "\""
                + ",\"externalUrl\":\"" + esc(link != null ? link : "https://www.deezer.com/album/" + id) + "\""
                + ",\"durationSeconds\":0"
                + ",\"source\":\"deezer\",\"sourceLabel\":\"Deezer\"}";
    }

    private static String playlist(String o) {
        String id = texto(o, "id");
        String nome = texto(o, "title");
        if (id == null || !id.matches("\\d+")) return null;
        if (nome == null || nome.isEmpty()) return null;
        String criador = textoAninhado(o, "user", "name");
        if (criador == null || criador.isEmpty()) criador = "Deezer";
        String link = campoString(o, "link");
        String capa = maiorFoto(o);
        int dur = (int) numero(o, "duration");
        int nFaixas = (int) numero(o, "nb_tracks");
        return "{\"id\":\"deezer:playlist:" + id + "\",\"remoteId\":\"deezer:" + id + "\""
                + ",\"type\":\"playlists\",\"name\":\"" + esc(nome) + "\""
                + ",\"creator\":\"" + esc(criador) + "\""
                + ",\"tags\":[],\"tone\":\"#a238ff\""
                + ",\"artworkUrl\":\"" + esc(capa) + "\""
                + ",\"externalUrl\":\"" + esc(link != null ? link : "https://www.deezer.com/playlist/" + id) + "\""
                + ",\"durationSeconds\":" + dur + ",\"trackCount\":" + nFaixas
                + ",\"source\":\"deezer\",\"sourceLabel\":\"Deezer\"}";
    }

    /** *A maior foto disponivel de artista ou playlist (`picture_xl` > `picture_big` > ...).* */
    private static String maiorFoto(String o) {
        for (String campo : new String[]{"picture_xl", "picture_big", "picture_medium", "picture"}) {
            String v = campoString(o, campo);
            if (v != null && v.startsWith("http")) return v;
        }
        return "";
    }

    /** *A maior capa disponivel do album (`cover_xl` > `cover_big` > ...).* */
    private static String maiorCapa(String o) {
        int iAlbum = o.indexOf("\"album\":");
        String alvo = o;
        if (iAlbum >= 0) {
            int fim = o.indexOf("\"artist\":", iAlbum);
            alvo = fim > iAlbum ? o.substring(iAlbum, fim) : o.substring(iAlbum);
        }
        for (String campo : new String[]{"cover_xl", "cover_big", "cover_medium", "cover", "picture_xl", "picture_big", "picture_medium", "picture"}) {
            String v = campoString(alvo, campo);
            if (v != null && v.startsWith("http")) return v;
        }
        return "";
    }

    // -----------------------------------------------------------------------
    // leitura de JSON
    // -----------------------------------------------------------------------

    /**
     * O conteudo do array `"tracks":{"data":[ … ]}` — equilibrando os `[]`.
     *
     * MEDIDO (a causa de o ALBUM sair com 0 faixas):
     *
     *     o primeiro `"data"` do JSON em cru esta' na posicao **854**, e e'
     *     o dos GENEROS:
     *
     *         "genres":{"data":[{"id":106,"name":"Electro", …}]}
     *
     *     O `tracks.data` (14 faixas) vem muito depois.
     *
     *     A versao anterior procurava o PRIMEIRO `"data"` — e por isso
     *     o album, o artista e a playlist passavam a ler a lista errada
     *     (o artista e a playlist davam 50 porque os seus `data` sao o
     *     primeiro — mas o album dava **0**).
     *
     * Cura: ancorar no `"tracks"` e so' depois procurar o `"data"` dele.
     */
    private static String blocoDeDados(String json) {
        int i = json.indexOf("\"tracks\":");
        if (i < 0) i = 0;   // sem `tracks` -> procura o primeiro `data`
        int d = json.indexOf("\"data\":", i);
        if (d < 0) d = json.indexOf("\"data\":");
        if (d < 0) return "";
        int abre = json.indexOf('[', d);
        if (abre < 0) return "";
        int nivel = 0;
        for (int k = abre; k < json.length(); k++) {
            char c = json.charAt(k);
            if (c == '[') nivel++;
            else if (c == ']') {
                nivel--;
                if (nivel == 0) return json.substring(abre, k + 1);
            }
        }
        return "";
    }

    /** *Parte um array JSON nos seus objectos de topo.* */
    private static java.util.List<String> objectosDe(String array) {
        java.util.List<String> r = new java.util.ArrayList<>();
        int nivel = 0, ini = -1;
        for (int k = 0; k < array.length(); k++) {
            char c = array.charAt(k);
            if (c == '{') {
                if (nivel == 0) ini = k;
                nivel++;
            } else if (c == '}') {
                nivel--;
                if (nivel == 0 && ini >= 0) {
                    r.add(array.substring(ini, k + 1));
                    ini = -1;
                }
            }
        }
        return r;
    }

    /**
     * Le um campo que pode ser STRING OU NUMERO.
     *
     * MEDIDO (a causa de a colecao sair vazia):
     *     o Deezer manda o `id` SEM ASPAS:
     *
     *         {"id":302127,"title":"Discovery", ... "artist":{"id":27, ...}}
     *
     *     O `campoString` procura `"id":"..."` e NAO ENCONTRA NADA — logo
     *     todos os mapeadores devolviam `null` e a resposta era
     *
     *         {"provider":"Deezer","collection":null,"tracks":[]}
     *
     *     (O mesmo defeito da `duration` no importador do Spotify.)
     */
    private static String texto(String o, String campo) {
        String v = campoString(o, campo);
        if (v != null) return v;
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*(-?\\d+)")
                .matcher(o);
        return m.find() ? m.group(1) : null;
    }

    /** *`"campo":"valor"` (so' valores string).* */
    private static String campoString(String o, String campo) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
                .matcher(o);
        if (!m.find()) return null;
        return desescapar(m.group(1));
    }

    /** *`"pai":{"…","campo":"valor"}` — *procura o campo dentro do objecto pai.* */
    private static String textoAninhado(String o, String pai, String campo) {
        int i = o.indexOf("\"" + pai + "\":");
        if (i < 0) return null;
        int p = o.indexOf('{', i);
        if (p < 0) return null;
        int nivel = 0, fim = -1;
        for (int k = p; k < o.length(); k++) {
            char c = o.charAt(k);
            if (c == '{') nivel++;
            else if (c == '}') {
                nivel--;
                if (nivel == 0) { fim = k; break; }
            }
        }
        if (fim < 0) return null;
        return texto(o.substring(p, fim), campo);
    }

    private static String textoAninhadoNum(String o, String pai, String campo) {
        String v = textoAninhado(o, pai, campo);
        if (v != null) return v;
        // *o `id` do artista pode vir como NUMERO*
        int i = o.indexOf("\"" + pai + "\":");
        if (i < 0) return null;
        int p = o.indexOf('{', i);
        if (p < 0) return null;
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*(\\d+)")
                .matcher(o.substring(p, Math.min(o.length(), p + 400)));
        return m.find() ? m.group(1) : null;
    }

    private static long numero(String o, String campo) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)")
                .matcher(o);
        if (!m.find()) return 0;
        try { return Math.round(Double.parseDouble(m.group(1))); } catch (Throwable t) { return 0; }
    }

    private static String desescapar(String s) {
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != '\\' || i + 1 >= s.length()) { b.append(c); continue; }
            char p = s.charAt(++i);
            switch (p) {
                case 'n': b.append('\n'); break;
                case 't': b.append('\t'); break;
                case 'r': b.append('\r'); break;
                case '"': b.append('"'); break;
                case '\\': b.append('\\'); break;
                case '/': b.append('/'); break;
                case 'u':
                    if (i + 4 < s.length()) {
                        try {
                            b.append((char) Integer.parseInt(s.substring(i + 1, i + 5), 16));
                            i += 4;
                        } catch (NumberFormatException e) { b.append(p); }
                    } else b.append(p);
                    break;
                default: b.append(p);
            }
        }
        return b.toString().replace('\u00a0', ' ');
    }

    private static String esc(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        return b.toString();
    }

    private static String pedir(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(12000);
            c.setReadTimeout(15000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", UA);
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
                return new String(b.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "colecao pedir falhou: " + t);
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
