package com.roquetify.desktop;

// O PATHFINDER DO SPOTIFY â€” a playlist INTEIRA, e nao 100.
//
// MEDIDO: o /embed/ tem teto de 100 e NAO pagina:
//     page=2 / offset=100 / offset=1  -> todos 100, mesma primeira faixa
//
// O pathfinder pagina. MEDIDO no servidor do PC: a playlist tem 146.
//
//     POST https://api-partner.spotify.com/pathfinder/v2/query
//     { "variables": { "uri": "spotify:playlist:<id>", "offset": 0, "limit": 500 },
//       "operationName": "fetchPlaylist",
//       "extensions": { "persistedQuery": { "version": 1, "sha256Hash": "21eaâ€¦" } } }
//
// O token anonimo exige TOTP (sem ele: HTTP 400).

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public class SpotifyPlaylistInteira {

    static final String HASH = "21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf";
    static final String URL_QUERY = "https://api-partner.spotify.com/pathfinder/v2/query";
    static final String SEGREDO = ",7/*F(\"rLJ2oxaKL^f+E1xvP@N";
    static final String VERSAO_TOTP = "61";
    static final int LIMITE = 500;

    public static String ler(String id) {
        if (id == null || !id.matches("[A-Za-z0-9]{22}")) return null;
        String token = SpotifyAux.tokenAnonimo();
        if (token == null) return null;
        android.util.Log.i("Roquetify", "pathfinder token " + token.length() + " chars");

        String nomePl = "";
        Integer total = null;
        List<String> faixas = new ArrayList<>();
        List<String> vistos = new ArrayList<>();

        int offset = 0;
        for (int volta = 0; volta < 12; volta++) {
            String corpo = "{\"variables\":{\"uri\":\"spotify:playlist:" + id
                    + "\",\"offset\":" + offset + ",\"limit\":" + LIMITE
                    + ",\"enableWatchFeedEntrypoint\":false},"
                    + "\"operationName\":\"fetchPlaylist\","
                    + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\""
                    + HASH + "\"}}}";
            String resp = SpotifyAux.post(URL_QUERY, corpo, token);
            if (resp == null) break;
            int iPl = resp.indexOf("\"playlistV2\"");
            if (iPl < 0) break;
            String bloco = resp.substring(iPl);

            if (nomePl.isEmpty()) {
                // =============================================================
                // ***O `name` TEM DE VIR DE `playlistV2.name`, NAO DO DONO.***
                // =============================================================
                // *MEDIDO: o `campo(bloco, "name")` devolvia*
                //     Â«Fernando Roque CaldasÂ»     <- o DONO da playlist
                // *porque o primeiro `"name"` do bloco e' o do `owner`.*
                //
                // *E o `totalCount` idem â€” *tem de ser o do `content`.*
                // =============================================================
                int iV2 = bloco.indexOf("\"playlistV2\"");
                String dentro = iV2 >= 0 ? bloco.substring(iV2) : bloco;
                // *Ordem MEDIDA: ..., images(10), **members(11), name(12),
                // ownerV2(13)**, revisionId, ...*
                //
                // ***O `members` TEM `name` DENTRO** â€” dos membros.*
                // *Logo o `campo()` apanhava um deles, ou o do `owner`.*
                //
                // *Cura: o `name` da playlist e' o **PRIMEIRO depois do
                // `members`** â€” *nao o ultimo antes do owner.*
                int iMembers = dentro.indexOf("\"members\"");
                String apos = iMembers >= 0 ? dentro.substring(iMembers) : dentro;
                String n = SpotifyAux.campo(apos, "name");
                if (n != null && !n.isEmpty()) nomePl = n;
            }
            if (total == null) {
                int iCont = bloco.indexOf("\"content\"");
                String conteudo = iCont >= 0 ? bloco.substring(iCont) : bloco;
                String t = SpotifyAux.numero(conteudo, "totalCount");
                if (t != null) {
                    try { total = Integer.parseInt(t); } catch (Exception ignored) { }
                }
                // *Se o `content.totalCount` nao apareceu, procura-se no bloco.*
                if (total == null) {
                    String t2 = SpotifyAux.numero(bloco, "totalCount");
                    if (t2 != null) {
                        try { total = Integer.parseInt(t2); } catch (Exception ignored) { }
                    }
                }
            }
            int iC = bloco.indexOf("\"content\"");
            if (iC < 0) break;
            List<String> itens = SpotifyAux.objectos(bloco.substring(iC), "\"items\"");
            if (itens.isEmpty()) break;

            // *O diagnostico: a estrutura real do primeiro item.*
            if (volta == 0) {
                String i0 = itens.get(0);
                android.util.Log.w("Roquetify", "item0 = "
                        + i0.substring(0, Math.min(300, i0.length())));
            }

            int novos = 0;
            for (String item : itens) {
                int iV2 = item.indexOf("\"itemV2\"");
                String alvo = iV2 >= 0 ? item.substring(iV2) : item;
                String uri = SpotifyAux.campo(alvo, "uri");
                if (volta == 0 && novos == 0) {
                    android.util.Log.i("Roquetify", "DIAG uri=[" + uri + "]"
                            + " iV2=" + iV2 + " len=" + item.length()
                            + " temUri=" + alvo.contains("\"uri\"")
                            + " temTrack=" + alvo.contains("spotify:track:"));
                }
                if (uri == null || !uri.startsWith("spotify:track:")) {
                    Matcher m2 = Pattern.compile("(spotify:track:[A-Za-z0-9]{22})").matcher(alvo);
                    if (m2.find()) uri = m2.group(1);
                }
                if (uri == null) continue;
                Matcher m = Pattern.compile("^spotify:track:([A-Za-z0-9]{22})$").matcher(uri);
                if (!m.find()) continue;
                String idF = m.group(1);
                if (vistos.contains(idF)) continue;
                vistos.add(idF);
                novos++;
                faixas.add(faixa(alvo, idF));
            }
            android.util.Log.i("Roquetify", "pathfinder off=" + offset + " it=" + itens.size()
                    + " novos=" + novos + " acum=" + faixas.size() + " total=" + total);
            if (novos == 0) break;
            offset += itens.size();
            if (total != null && offset >= total) break;
            if (itens.size() < LIMITE) break;
        }

        if (faixas.isEmpty()) return null;
        if (nomePl.isEmpty()) nomePl = "Playlist do Spotify";
        return montar(id, nomePl, faixas, total);
    }

    static String faixa(String alvo, String idF) {
        // =====================================================================
        // ***O `name` DA FAIXA â€” E NAO O DO ALBUM NEM O DO ARTISTA.***
        // =====================================================================
        // *MEDIDO: o `campo(alvo, "name")` devolvia Â«Damian MarleyÂ» â€”* *o
        // artista, porque em `itemV2.data` a ordem e':*
        //
        //     albumOfTrack, artists, associationsV3, contentRating,
        //     discNumber, trackDuration, mediaType, **name**, ...
        //
        // *O primeiro `"name"` do bloco e' o do **artista**.*
        //
        // *Cura: ancorar no `uri` da faixa â€” *o `name` vem ANTES dele, mas
        // depois dos artistas; entao corta-se a partir do ultimo `artists`.*
        // =====================================================================
        String paraTitulo = alvo;
        int iArt = paraTitulo.indexOf("\"discNumber\"");
        if (iArt < 0) iArt = paraTitulo.indexOf("\"trackDuration\"");
        if (iArt >= 0) paraTitulo = paraTitulo.substring(iArt);
        String titulo = SpotifyAux.campo(paraTitulo, "name");
        if (titulo == null) titulo = "";
        String artistas = SpotifyAux.artistasDe(alvo);
        long dur = 0;
        String d = SpotifyAux.numero(alvo, "totalMilliseconds");
        if (d != null) {
            try { dur = (long) Double.parseDouble(d); } catch (Exception ignored) { }
        }
        String capa = SpotifyAux.capaDe(alvo);
        StringBuilder f = new StringBuilder();
        f.append("{\"name\":\"").append(SpotifyAux.esc(titulo)).append('"')
                .append(",\"creator\":\"").append(SpotifyAux.esc(artistas)).append('"')
                .append(",\"durationSeconds\":").append(dur / 1000L)
                .append(",\"spotifyUri\":\"spotify:track:").append(idF).append('"')
                .append(",\"id\":\"spotify:").append(idF).append('"');
        if (!capa.isEmpty()) f.append(",\"artworkUrl\":\"").append(SpotifyAux.esc(SpotifyAux.aumentarCapa(capa))).append('"');
        f.append('}');
        return f.toString();
    }

    static String montar(String id, String nome, List<String> faixas, Integer total) {
        int n = faixas.size();
        if (total == null || total <= 0) total = n;
        String estado = (n >= total) ? "complete" : "partial";
        StringBuilder sb = new StringBuilder();
        sb.append("{\"provider\":\"spotify\",\"id\":\"").append(SpotifyAux.esc(id)).append('"')
                .append(",\"name\":\"").append(SpotifyAux.esc(nome)).append('"')
                .append(",\"tracks\":[").append(String.join(",", faixas)).append(']')
                .append(",\"importCompleteness\":{\"status\":\"").append(estado).append('"')
                .append(",\"receivedCount\":").append(n)
                .append(",\"sourceCount\":").append(total == null ? "null" : String.valueOf(total))
                .append(",\"evidence\":\"provider-pagination\"}");
        if ("partial".equals(estado)) {
            sb.append(",\"warnings\":[\"PARTIAL_IMPORT: vieram ").append(n)
                    .append(" de ").append(total).append("\"]");
        } else {
            sb.append(",\"warnings\":[]");
        }
        return sb.append('}').toString();
    }
}
