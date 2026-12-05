package com.roquetify.desktop;

// ===========================================================================
// A IMPORTACAO DE PLAYLISTS DO SPOTIFY — SEM TOKEN, SEM LOGIN
// ===========================================================================
//
// ***O pedido:*** *«a feature de importar playlists precisa ser implementada
// tambem — https://open.spotify.com/playlist/2Bu09mvyrvbfTGmcc6qKbm».*
//
// ---------------------------------------------------------------------------
// AS VIAS QUE FALHARAM (medidas, nao supostas)
// ---------------------------------------------------------------------------
//
//     GET open.spotify.com/playlist/ID  (a pagina normal)
//         HTTP 200  166 900 bytes
//         spotify:track ........... **0 encontrados**
//         __NEXT_DATA__ ........... **nao**
//         <script> ................ recaptcha, gtm, retargeting
//         *-> o Spotify passou a renderizar do lado do cliente.*
//
//     GET api.spotify.com/v1/playlists/ID  (a API oficial)
//         HTTP **401**  {"error":{"status":401,"message":"Missing/invalid/
//                       expired access token"}}
//         *-> exige token; e no APK nao ha OAuth configurado.*
//
//     GET api.songwhip.com/... 
//         HTTP **404**  *-> morto.*
//
// ---------------------------------------------------------------------------
// A VIA QUE FUNCIONA: O EMBED
// ---------------------------------------------------------------------------
//
//     GET https://open.spotify.com/embed/playlist/ID
//     ->  HTTP 200   **164 258 bytes**
//         `<script id="__NEXT_DATA__">` com **44 594 chars**
//         **100 faixas**, todas com id valido
//
//     nome .....: Piratas Ninjas e Saiyadins Gangsters
//     owner ....: Fernando Roque Caldas
//      1. Welcome To Jamrock        | Damian Marley            | 213s
//      2. It Was A Good Day         | Ice Cube                 | 260s
//      3. FE!N (feat. Playboi Carti)| Travis Scott, Playboi C  | 192s
//      4. goosebumps                | Travis Scott             | 244s
//      5. Cnv Sound, Vol. 14        | Pure Negga, Skillz Beatz | 195s
//
// ***O embed e' publico: sem login, sem Client ID, sem token.***
//
// *Os dados estao em `props.pageProps.state.data.entity` — *com*
// `name`, `subtitle` (o dono) e `trackList[]` de `{uri, title, subtitle,
// duration}`.*
//
// ---------------------------------------------------------------------------
// O CONTRATO QUE O FRONT ESPERA
// ---------------------------------------------------------------------------
// *Lido de `src/playlist-sync.mjs` L31:*
//
//     POST /api/playlist-import
//     body: {provider:"spotify", id:"..."}
//     ->    {provider, id, name, tracks:[{name, creator,
//                                     durationSeconds, spotifyUri}],
//            warnings:[]}
// ===========================================================================

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class PlaylistImportador {

    private static final String UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    + "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    /**
     * *Le' uma playlist publica do Spotify e devolve o JSON no contrato do front.*
     *
     * @return o JSON, ou `null` se nao conseguiu
     */
    public static String doSpotify(String id) {
        if (id == null || !id.matches("[A-Za-z0-9]{22}")) return null;

        String html = pedir("https://open.spotify.com/embed/playlist/" + id);
        if (html == null) {
            android.util.Log.w("Roquetify", "embed do Spotify nao respondeu");
            return null;
        }
        android.util.Log.i("Roquetify", "embed: " + html.length() + " bytes");

        // *O `__NEXT_DATA__` traz tudo.*
        String dados = entre(html, "<script id=\"__NEXT_DATA__\"", "</script>");
        if (dados == null) {
            android.util.Log.w("Roquetify", "sem __NEXT_DATA__ no embed");
            return null;
        }
        int abre = dados.indexOf('>');
        if (abre < 0) return null;
        dados = dados.substring(abre + 1);

        // *O `entity` e' onde esta' a playlist.*
        int ent = dados.indexOf("\"entity\":");
        if (ent < 0) {
            android.util.Log.w("Roquetify", "sem entity no NEXT_DATA");
            return null;
        }
        String corpo = dados.substring(ent);

        String nome = texto(corpo, "name");
        if (nome == null) nome = "Playlist do Spotify";
        String dono = texto(corpo, "subtitle");

        // =====================================================================
        // ***AS FAIXAS -- e porque o primeiro padrao falhou.***
        // =====================================================================
        // *MEDIDO no PC (`TesteImport.java`), com o padrao antigo:*
        //
        //     nome .....: Piratas Ninjas e Saiyadins Gangsters   OK
        //     dono .....: Fernando Roque Caldas                  OK
        //     TOTAL: **0 faixas**                                MAL
        //
        // ***A causa:*** *o padrao `[^{}]*?` nao atravessa objectos aninhados,
        // e **cada faixa tem dois**:*
        //
        //     "contentRatings": { "labels": [] },
        //     "audioPreview": { "format": "MP3_96", "url": "..." }
        //
        // *Logo nenhuma faixa casava.*
        //
        // *Cura: ancorar no `"uri":"spotify:track:XXX"` e **varrer dali ate' ao
        // proximo `"uri":"spotify:track:`** (ou ao fim), em vez de exigir um
        // fecho `}`. *O bloco fica inteiro, com os aninhados dentro.*
        // =====================================================================
        StringBuilder tracks = new StringBuilder();
        Matcher m = Pattern.compile("\\{\"uri\":\"spotify:track:([A-Za-z0-9]{22})\"").matcher(corpo);
        java.util.List<Integer> inicios = new java.util.ArrayList<>();
        java.util.List<String> ids = new java.util.ArrayList<>();
        while (m.find()) { inicios.add(m.start()); ids.add(m.group(1)); }
        android.util.Log.i("Roquetify", "faixas encontradas no JSON: " + inicios.size());
        int conta = 0;
        for (int k = 0; k < inicios.size() && conta < 2000; k++) {
            int ini = inicios.get(k);
            int fim = (k + 1 < inicios.size()) ? inicios.get(k + 1) : Math.min(corpo.length(), ini + 1200);
            String idFaixa = ids.get(k);
            String resto = corpo.substring(ini, fim);

            String titulo = campoDe(resto, "title");
            String artista = campoDe(resto, "subtitle");
            // ***A `duration` E' UM NUMERO, NAO UMA STRING.***
            // *MEDIDO no PC: com o `campoDe` (que le' `"campo":"..."`) a
            // duracao saia **0 s** em todas as faixas — *porque o JSON traz*
            //     "duration": 213200      (sem aspas)
            // *Aqui le-se como numero e converte-se para segundos.*
            long segundos = numeroDe(resto, "duration") / 1000L;

            if (titulo == null || titulo.isEmpty()) continue;
            if (conta > 0) tracks.append(',');
            tracks.append("{\"name\":\"").append(esc(titulo)).append('"')
                    .append(",\"creator\":\"").append(esc(artista == null ? "" : artista)).append('"')
                    .append(",\"durationSeconds\":").append(segundos)
                    .append(",\"spotifyUri\":\"spotify:track:").append(idFaixa).append('"')
                    .append(",\"id\":\"spotify:").append(idFaixa).append('"')
                    .append('}');
            conta++;
        }

        if (conta == 0) {
            // *DIAGNOSTICO: porque 0 faixas no APK e 100 no PC?*
            int posEnt = corpo.indexOf("\"entity\":");
            int posTL = corpo.indexOf("\"trackList\"");
            int posUri = corpo.indexOf("spotify:track:");
            android.util.Log.w("Roquetify", "embed sem faixas"
                    + " | corpo=" + corpo.length()
                    + " | entity@" + posEnt
                    + " | trackList@" + posTL
                    + " | uri@" + posUri
                    + " | amostra=" + corpo.substring(Math.max(0, corpo.length() - 260)));
            return null;
        }
        android.util.Log.i("Roquetify", "playlist: " + conta + " faixas de '" + nome + "'");

        StringBuilder saida = new StringBuilder();
        saida.append("{\"provider\":\"spotify\",\"id\":\"").append(esc(id)).append('"')
                .append(",\"name\":\"").append(esc(nome)).append('"')
                .append(",\"owner\":\"").append(esc(dono == null ? "" : dono)).append('"')
                .append(",\"tracks\":[").append(tracks).append("]")
                .append(",\"warnings\":[]}");
        return saida.toString();
    }

    // -----------------------------------------------------------------------
    // os ajudantes
    // -----------------------------------------------------------------------

    private static String pedir(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(25000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", UA);
            c.setRequestProperty("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8");
            int codigo = c.getResponseCode();
            if (codigo != 200) {
                android.util.Log.w("Roquetify", "HTTP " + codigo + " em " + url);
                return null;
            }
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
                return new String(b.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "pedir falhou: " + t);
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** *O texto entre `de` e o proximo `ate`.* */
    private static String entre(String texto, String de, String ate) {
        int i = texto.indexOf(de);
        if (i < 0) return null;
        int j = texto.indexOf(ate, i);
        if (j < 0) return null;
        return texto.substring(i, j);
    }

    /** *O valor do primeiro `"campo":"..."` do texto.* */
    private static String texto(String texto, String campo) {
        return campoDe(texto, campo);
    }

    private static String campoDe(String texto, String campo) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
                .matcher(texto);
        if (!m.find()) return null;
        return desescapar(m.group(1));
    }

    /** *Le' um campo NUMERICO de um JSON (`"duration": 213200`).* */
    private static long numeroDe(String texto, String campo) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*(\\d+(?:\\.\\d+)?)")
                .matcher(texto);
        if (!m.find()) return 0L;
        try {
            return Math.round(Double.parseDouble(m.group(1)));
        } catch (Throwable t) {
            return 0L;
        }
    }

    private static String desescapar(String s) {
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != '\\' || i + 1 >= s.length()) {
                b.append(c);
                continue;
            }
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
                        } catch (NumberFormatException e) {
                            b.append(p);
                        }
                    } else {
                        b.append(p);
                    }
                    break;
                default: b.append(p);
            }
        }
        // ***OS ESPACOS EXOTICOS DO SPOTIFY.***
        // *MEDIDO: o artista saia como* `Scott,\u00a0Playboi` — *com um
        // **espaco nao separavel** (U+00A0) no meio da lista de artistas.*
        // *Nao e' corrupcao: e' o que o Spotify manda, e num campo de texto
        // do app ele aparece como um vazio estranho e quebra a linha onde nao
        // deve.* *Normaliza-se para um espaco simples.*
        return b.toString()
                .replace('\u00a0', ' ')
                .replace('\u2007', ' ')
                .replace('\u202f', ' ')
                .replace('\u2009', ' ')
                .replace('\u200b', '\u0000')
                .replace("\u0000", "")
                .trim();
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
}
