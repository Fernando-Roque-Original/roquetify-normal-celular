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
    static final String HASH_ALT = "9d10e82a075b6d371a5a8161fc8b1b802ca55971d52bb79d127a0251a432c57e";
    static final String HASH_ALBUM = "0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f";
    static final String HASH_TRACK = "e7b1bf4e95cb3d733d48b442f93006e9712fd504e8b88d7a82e6e3bac9306a6b";
    static final String HASH_SEARCH = "dd4baf2c2759133c5422531bda654eadd8363589991778e0496abb8b9d9a40bc";
    static final String HASH_LIBRARY_V3 = "83c39c86ce0bd2f045ba068154ef1bf7a75483951fa1c7f1bf28a77b9540f38c";
    static final String HASH_EDITABLE_PLAYLISTS = "d5c4b8096437dcc2ac9528c91dfcd299e35b747cda2f8f75d28f41f49c5092ba";
    static final String HASH_LIBRARY_TRACKS = "087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240";
    static final String HASH_PROFILE_ATTRS = "08ffb4730af3746e04a8301396f20875dbbce10c75243803091a9274eacc8ac0";
    static final String URL_QUERY = "https://api-partner.spotify.com/pathfinder/v2/query";
    static final String SEGREDO = ",7/*F(\"rLJ2oxaKL^f+E1xvP@N";
    static final String VERSAO_TOTP = "61";
    static final int LIMITE = 500;

    public static String ler(String id) {
        return lerComToken(id, null);
    }

    public static String lerComToken(String id, String tokenExplicito) {
        if (id == null || !id.matches("[A-Za-z0-9]{22}")) return null;
        String token = (tokenExplicito != null && !tokenExplicito.trim().isEmpty())
                ? tokenExplicito.trim()
                : SpotifyAux.tokenAnonimo();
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
            if (resp == null || resp.contains("PersistedQueryNotFound")) {
                String corpoAlt = "{\"variables\":{\"uri\":\"spotify:playlist:" + id
                        + "\",\"offset\":" + offset + ",\"limit\":" + LIMITE
                        + ",\"enableWatchFeedEntrypoint\":false},"
                        + "\"operationName\":\"fetchPlaylist\","
                        + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\""
                        + HASH_ALT + "\"}}}";
                resp = SpotifyAux.post(URL_QUERY, corpoAlt, token);
            }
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

    private static String maiorFonteCapa(org.json.JSONArray sources) {
        if (sources == null) return "";
        String melhor = "";
        int maiorLarg = -1;
        for (int i = 0; i < sources.length(); i++) {
            org.json.JSONObject s = sources.optJSONObject(i);
            if (s == null) continue;
            String u = s.optString("url", "").trim();
            if (u.isEmpty()) continue;
            int w = Math.max(s.optInt("width", 0), s.optInt("maxWidth", 0));
            if (w > maiorLarg) {
                maiorLarg = w;
                melhor = u;
            }
        }
        return melhor;
    }

    private static String idDeUriSpotify(String uri, String tipo) {
        if (uri == null) return "";
        String prefix = "spotify:" + tipo + ":";
        if (!uri.startsWith(prefix)) return "";
        String rest = uri.substring(prefix.length());
        return rest.matches("[A-Za-z0-9]{22}") ? rest : "";
    }

    public static String lerAlbum(String id) {
        if (id == null || !id.matches("[A-Za-z0-9]{22}")) return null;
        String token = SpotifyAux.tokenAnonimo();
        if (token == null) return null;
        try {
            org.json.JSONArray faixas = new org.json.JSONArray();
            String nomeAlbum = "";
            String artistaAlbum = "";
            String capaAlbum = "";
            Integer total = null;
            int offset = 0;
            for (int pg = 0; pg < 8; pg++) {
                String corpo = "{\"variables\":{\"uri\":\"spotify:album:" + id
                        + "\",\"locale\":\"\",\"offset\":" + offset + ",\"limit\":300},"
                        + "\"operationName\":\"getAlbum\","
                        + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\""
                        + HASH_ALBUM + "\"}}}";
                String resp = SpotifyAux.post(URL_QUERY, corpo, token);
                if (resp == null) break;
                org.json.JSONObject root = new org.json.JSONObject(resp);
                org.json.JSONObject data = root.optJSONObject("data");
                org.json.JSONObject alb = data != null ? data.optJSONObject("albumUnion") : null;
                if (alb == null) break;
                if (nomeAlbum.isEmpty()) nomeAlbum = alb.optString("name", "").trim();
                if (artistaAlbum.isEmpty()) {
                    org.json.JSONObject aObj = alb.optJSONObject("artists");
                    org.json.JSONArray aArr = aObj != null ? aObj.optJSONArray("items") : null;
                    if (aArr != null && aArr.length() > 0) {
                        org.json.JSONObject prof = aArr.optJSONObject(0) != null ? aArr.optJSONObject(0).optJSONObject("profile") : null;
                        if (prof != null) artistaAlbum = prof.optString("name", "").trim();
                    }
                }
                if (capaAlbum.isEmpty()) {
                    org.json.JSONObject cObj = alb.optJSONObject("coverArt");
                    if (cObj != null) capaAlbum = maiorFonteCapa(cObj.optJSONArray("sources"));
                }
                org.json.JSONObject tv2 = alb.optJSONObject("tracksV2");
                if (tv2 == null) tv2 = alb.optJSONObject("tracks");
                if (tv2 == null) break;
                if (total == null && tv2.has("totalCount")) total = tv2.optInt("totalCount", 0);
                org.json.JSONArray itens = tv2.optJSONArray("items");
                if (itens == null || itens.length() == 0) break;
                for (int i = 0; i < itens.length(); i++) {
                    org.json.JSONObject entry = itens.optJSONObject(i);
                    org.json.JSONObject t = entry != null ? entry.optJSONObject("track") : null;
                    if (t == null) t = entry;
                    if (t == null) continue;
                    String tid = idDeUriSpotify(t.optString("uri", ""), "track");
                    String tName = t.optString("name", "").trim();
                    if (tid.isEmpty() || tName.isEmpty()) continue;
                    org.json.JSONArray names = new org.json.JSONArray();
                    org.json.JSONObject tArts = t.optJSONObject("artists");
                    org.json.JSONArray tArtArr = tArts != null ? tArts.optJSONArray("items") : null;
                    if (tArtArr != null) {
                        for (int j = 0; j < tArtArr.length(); j++) {
                            org.json.JSONObject prof = tArtArr.optJSONObject(j) != null ? tArtArr.optJSONObject(j).optJSONObject("profile") : null;
                            String nm = prof != null ? prof.optString("name", "").trim() : "";
                            if (!nm.isEmpty()) names.put(nm);
                        }
                    }
                    String creator = names.length() > 0 ? names.optString(0, artistaAlbum) : artistaAlbum;
                    org.json.JSONObject durObj = t.optJSONObject("duration");
                    long durMs = durObj != null ? durObj.optLong("totalMilliseconds", 0L) : 0L;
                    org.json.JSONObject item = new org.json.JSONObject();
                    item.put("id", "spotify:" + tid);
                    item.put("remoteId", tid);
                    item.put("spotifyUri", "spotify:track:" + tid);
                    item.put("type", "tracks");
                    item.put("name", tName);
                    item.put("creator", creator);
                    if (names.length() > 1) item.put("artistNames", names);
                    item.put("durationSeconds", Math.max(0L, durMs / 1000L));
                    if (!capaAlbum.isEmpty()) item.put("artworkUrl", capaAlbum);
                    item.put("externalUrl", "https://open.spotify.com/track/" + tid);
                    item.put("streamUrl", "resolve:" + tid);
                    item.put("playbackType", "youtube-resolve");
                    item.put("fullOnly", true);
                    item.put("source", "spotify");
                    item.put("sourceLabel", "Spotify");
                    faixas.put(item);
                }
                offset += itens.length();
                if (total != null && offset >= total) break;
                if (itens.length() < 300) break;
            }
            if (faixas.length() == 0) return null;
            int n = faixas.length();
            int srcCount = (total != null && total > 0) ? total : n;
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("provider", "spotify");
            out.put("id", "album:" + id);
            out.put("name", nomeAlbum.isEmpty() ? "\u00c1lbum Spotify" : nomeAlbum);
            out.put("creator", artistaAlbum.isEmpty() ? "Spotify" : artistaAlbum);
            if (!capaAlbum.isEmpty()) out.put("artworkUrl", capaAlbum);
            out.put("tracks", faixas);
            out.put("warnings", new org.json.JSONArray());
            org.json.JSONObject comp = new org.json.JSONObject();
            comp.put("status", n >= srcCount ? "complete" : "partial");
            comp.put("receivedCount", n);
            comp.put("sourceCount", srcCount);
            comp.put("evidence", "provider-pagination");
            out.put("importCompleteness", comp);
            return out.toString();
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "lerAlbum falhou: " + t);
            return null;
        }
    }

    public static String lerFaixa(String id) {
        if (id == null || !id.matches("[A-Za-z0-9]{22}")) return null;
        String token = SpotifyAux.tokenAnonimo();
        if (token == null) return null;
        try {
            String corpo = "{\"variables\":{\"uri\":\"spotify:track:" + id + "\"},"
                    + "\"operationName\":\"getTrack\","
                    + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\""
                    + HASH_TRACK + "\"}}}";
            String resp = SpotifyAux.post(URL_QUERY, corpo, token);
            if (resp == null) return null;
            org.json.JSONObject data = new org.json.JSONObject(resp).optJSONObject("data");
            org.json.JSONObject trk = data != null ? data.optJSONObject("trackUnion") : null;
            if (trk == null) return null;
            String name = trk.optString("name", "").trim();
            org.json.JSONArray names = new org.json.JSONArray();
            for (String key : new String[] { "firstArtist", "otherArtists" }) {
                org.json.JSONObject group = trk.optJSONObject(key);
                org.json.JSONArray arr = group != null ? group.optJSONArray("items") : null;
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        org.json.JSONObject a = arr.optJSONObject(i);
                        org.json.JSONObject prof = a != null ? a.optJSONObject("profile") : null;
                        String nm = prof != null ? prof.optString("name", "").trim() : "";
                        if (!nm.isEmpty()) names.put(nm);
                    }
                }
            }
            if (name.isEmpty() || names.length() == 0) return null;
            String creator = names.optString(0, "");
            org.json.JSONObject durObj = trk.optJSONObject("duration");
            long durMs = durObj != null ? durObj.optLong("totalMilliseconds", 0L) : 0L;
            String capa = "";
            org.json.JSONObject alb = trk.optJSONObject("albumOfTrack");
            if (alb != null) {
                org.json.JSONObject cObj = alb.optJSONObject("coverArt");
                if (cObj != null) capa = maiorFonteCapa(cObj.optJSONArray("sources"));
            }
            org.json.JSONObject item = new org.json.JSONObject();
            item.put("id", "spotify:" + id);
            item.put("remoteId", id);
            item.put("spotifyUri", "spotify:track:" + id);
            item.put("type", "tracks");
            item.put("name", name);
            item.put("creator", creator);
            if (names.length() > 1) item.put("artistNames", names);
            item.put("durationSeconds", Math.max(0L, durMs / 1000L));
            if (!capa.isEmpty()) item.put("artworkUrl", capa);
            item.put("externalUrl", "https://open.spotify.com/track/" + id);
            item.put("streamUrl", "resolve:" + id);
            item.put("playbackType", "youtube-resolve");
            item.put("fullOnly", true);
            item.put("source", "spotify");
            item.put("sourceLabel", "Spotify");

            org.json.JSONArray faixas = new org.json.JSONArray();
            faixas.put(item);
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("provider", "spotify");
            out.put("id", "track:" + id);
            out.put("name", name + " \u2014 " + creator);
            out.put("creator", creator);
            if (!capa.isEmpty()) out.put("artworkUrl", capa);
            out.put("tracks", faixas);
            out.put("warnings", new org.json.JSONArray());
            org.json.JSONObject comp = new org.json.JSONObject();
            comp.put("status", "complete");
            comp.put("receivedCount", 1);
            comp.put("sourceCount", 1);
            comp.put("evidence", "provider-pagination");
            out.put("importCompleteness", comp);
            return out.toString();
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "lerFaixa falhou: " + t);
            return null;
        }
    }

    public static String buscarZeroLogin(String consulta, String categoria, int limite) {
        if (consulta == null || consulta.trim().length() < 2) return "[]";
        String token = SpotifyAux.tokenAnonimo();
        if (token == null) return "[]";
        int lim = Math.max(1, Math.min(20, limite));
        String cat = (categoria == null || categoria.isEmpty()) ? "all" : categoria;
        try {
            org.json.JSONObject vars = new org.json.JSONObject();
            vars.put("searchTerm", consulta.trim());
            vars.put("offset", 0);
            vars.put("limit", lim);
            vars.put("numberOfTopResults", 4);
            vars.put("includeAudiobooks", false);
            vars.put("includeArtistHasConcertsField", false);
            vars.put("includePreReleases", false);
            vars.put("includeLocalConcertsField", false);
            vars.put("includeAuthors", false);
            org.json.JSONObject pq = new org.json.JSONObject();
            pq.put("version", 1);
            pq.put("sha256Hash", HASH_SEARCH);
            org.json.JSONObject ext = new org.json.JSONObject();
            ext.put("persistedQuery", pq);
            org.json.JSONObject req = new org.json.JSONObject();
            req.put("variables", vars);
            req.put("operationName", "searchDesktop");
            req.put("extensions", ext);

            String resp = SpotifyAux.post(URL_QUERY, req.toString(), token);
            if (resp == null) return "[]";
            org.json.JSONObject data = new org.json.JSONObject(resp).optJSONObject("data");
            org.json.JSONObject sv2 = data != null ? data.optJSONObject("searchV2") : null;
            if (sv2 == null) return "[]";

            org.json.JSONArray out = new org.json.JSONArray();
            boolean wantTracks = "all".equals(cat) || "tracks".equals(cat);
            boolean wantArtists = "all".equals(cat) || "artists".equals(cat);
            boolean wantAlbums = "all".equals(cat) || "albums".equals(cat);
            boolean wantPlaylists = "all".equals(cat) || "playlists".equals(cat);

            if (wantTracks) {
                org.json.JSONObject tv2 = sv2.optJSONObject("tracksV2");
                org.json.JSONArray arr = tv2 != null ? tv2.optJSONArray("items") : null;
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        org.json.JSONObject wrap = arr.optJSONObject(i);
                        org.json.JSONObject inner = wrap != null ? wrap.optJSONObject("item") : null;
                        org.json.JSONObject d = inner != null ? inner.optJSONObject("data") : null;
                        if (d == null) continue;
                        String tid = idDeUriSpotify(d.optString("uri", ""), "track");
                        if (tid.isEmpty()) tid = d.optString("id", "").trim();
                        String title = d.optString("name", "").trim();
                        org.json.JSONObject arts = d.optJSONObject("artists");
                        org.json.JSONArray artItems = arts != null ? arts.optJSONArray("items") : null;
                        org.json.JSONArray names = new org.json.JSONArray();
                        if (artItems != null) {
                            for (int j = 0; j < artItems.length(); j++) {
                                org.json.JSONObject prof = artItems.optJSONObject(j) != null ? artItems.optJSONObject(j).optJSONObject("profile") : null;
                                String nm = prof != null ? prof.optString("name", "").trim() : "";
                                if (!nm.isEmpty()) names.put(nm);
                            }
                        }
                        if (tid.isEmpty() || title.isEmpty() || names.length() == 0) continue;
                        String capa = "";
                        org.json.JSONObject alb = d.optJSONObject("albumOfTrack");
                        if (alb != null) {
                            org.json.JSONObject cObj = alb.optJSONObject("coverArt");
                            if (cObj != null) capa = maiorFonteCapa(cObj.optJSONArray("sources"));
                        }
                        org.json.JSONObject durObj = d.optJSONObject("duration");
                        long durMs = durObj != null ? durObj.optLong("totalMilliseconds", 0L) : 0L;
                        org.json.JSONObject item = new org.json.JSONObject();
                        item.put("id", "spotify:" + tid);
                        item.put("remoteId", "spotify:track:" + tid);
                        item.put("type", "tracks");
                        item.put("name", title);
                        item.put("creator", names.optString(0, ""));
                        if (names.length() > 1) item.put("artistNames", names);
                        item.put("artworkUrl", capa);
                        item.put("streamUrl", "resolve:" + tid);
                        item.put("playbackType", "youtube-resolve");
                        item.put("fullOnly", true);
                        item.put("durationSeconds", Math.max(0, (int) Math.round(durMs / 1000.0)));
                        item.put("externalUrl", "https://open.spotify.com/track/" + tid);
                        item.put("source", "spotify");
                        item.put("sourceLabel", "Spotify \u00b7 resolver ao tocar");
                        item.put("tone", "#1ed760");
                        out.put(item);
                    }
                }
            }
            if (wantArtists) {
                org.json.JSONObject aWrap = sv2.optJSONObject("artists");
                org.json.JSONArray arr = aWrap != null ? aWrap.optJSONArray("items") : null;
                if (arr != null) {
                    for (int i = 0; i < arr.length() && i < 6; i++) {
                        org.json.JSONObject d = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("data") : null;
                        if (d == null) continue;
                        String aid = idDeUriSpotify(d.optString("uri", ""), "artist");
                        org.json.JSONObject prof = d.optJSONObject("profile");
                        String name = prof != null ? prof.optString("name", "").trim() : "";
                        if (aid.isEmpty() || name.isEmpty()) continue;
                        String capa = "";
                        org.json.JSONObject vis = d.optJSONObject("visuals");
                        org.json.JSONObject av = vis != null ? vis.optJSONObject("avatarImage") : null;
                        if (av != null) capa = maiorFonteCapa(av.optJSONArray("sources"));
                        org.json.JSONObject item = new org.json.JSONObject();
                        item.put("id", "spotify:artist:" + aid);
                        item.put("remoteId", "spotify:artist:" + aid);
                        item.put("type", "artists");
                        item.put("name", name);
                        item.put("creator", "Spotify");
                        item.put("artworkUrl", capa);
                        item.put("externalUrl", "https://open.spotify.com/artist/" + aid);
                        item.put("source", "spotify");
                        item.put("sourceLabel", "Spotify");
                        item.put("tone", "#1ed760");
                        out.put(item);
                    }
                }
            }
            if (wantAlbums) {
                org.json.JSONObject alWrap = sv2.optJSONObject("albumsV2");
                if (alWrap == null) alWrap = sv2.optJSONObject("albums");
                org.json.JSONArray arr = alWrap != null ? alWrap.optJSONArray("items") : null;
                if (arr != null) {
                    for (int i = 0; i < arr.length() && i < 6; i++) {
                        org.json.JSONObject d = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("data") : null;
                        if (d == null) continue;
                        String alid = idDeUriSpotify(d.optString("uri", ""), "album");
                        String name = d.optString("name", "").trim();
                        if (alid.isEmpty() || name.isEmpty()) continue;
                        String creator = "Spotify";
                        org.json.JSONObject arts = d.optJSONObject("artists");
                        org.json.JSONArray artItems = arts != null ? arts.optJSONArray("items") : null;
                        if (artItems != null && artItems.length() > 0) {
                            org.json.JSONObject prof = artItems.optJSONObject(0) != null ? artItems.optJSONObject(0).optJSONObject("profile") : null;
                            if (prof != null && !prof.optString("name", "").trim().isEmpty()) creator = prof.optString("name", "").trim();
                        }
                        String capa = "";
                        org.json.JSONObject cObj = d.optJSONObject("coverArt");
                        if (cObj != null) capa = maiorFonteCapa(cObj.optJSONArray("sources"));
                        org.json.JSONObject item = new org.json.JSONObject();
                        item.put("id", "spotify:album:" + alid);
                        item.put("remoteId", "spotify:album:" + alid);
                        item.put("type", "albums");
                        item.put("name", name);
                        item.put("creator", creator);
                        item.put("artworkUrl", capa);
                        item.put("externalUrl", "https://open.spotify.com/album/" + alid);
                        item.put("durationSeconds", 0);
                        item.put("source", "spotify");
                        item.put("sourceLabel", "Spotify");
                        item.put("tone", "#1ed760");
                        out.put(item);
                    }
                }
            }
            if (wantPlaylists) {
                org.json.JSONObject plWrap = sv2.optJSONObject("playlists");
                org.json.JSONArray arr = plWrap != null ? plWrap.optJSONArray("items") : null;
                if (arr != null) {
                    for (int i = 0; i < arr.length() && i < 6; i++) {
                        org.json.JSONObject d = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("data") : null;
                        if (d == null) continue;
                        String pid = idDeUriSpotify(d.optString("uri", ""), "playlist");
                        String name = d.optString("name", "").trim();
                        if (pid.isEmpty() || name.isEmpty()) continue;
                        String owner = "Spotify";
                        org.json.JSONObject ov2 = d.optJSONObject("ownerV2");
                        org.json.JSONObject od = ov2 != null ? ov2.optJSONObject("data") : null;
                        if (od != null && !od.optString("name", "").trim().isEmpty()) owner = od.optString("name", "").trim();
                        String capa = "";
                        org.json.JSONObject imgs = d.optJSONObject("images");
                        org.json.JSONArray imArr = imgs != null ? imgs.optJSONArray("items") : null;
                        if (imArr != null && imArr.length() > 0 && imArr.optJSONObject(0) != null) {
                            capa = maiorFonteCapa(imArr.optJSONObject(0).optJSONArray("sources"));
                        }
                        org.json.JSONObject item = new org.json.JSONObject();
                        item.put("id", "spotify:playlist:" + pid);
                        item.put("remoteId", pid);
                        item.put("type", "playlists");
                        item.put("name", name);
                        item.put("creator", owner);
                        item.put("artworkUrl", capa);
                        item.put("externalUrl", "https://open.spotify.com/playlist/" + pid);
                        item.put("source", "spotify");
                        item.put("sourceLabel", "Spotify");
                        item.put("tone", "#1ed760");
                        out.put(item);
                    }
                }
            }
            return out.toString();
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "buscarZeroLogin Spotify falhou: " + t);
            return "[]";
        }
    }

    public static String lerPerfilAutenticado(String token) {
        if (token == null || token.trim().isEmpty()) return "";
        try {
            String corpo = "{\"variables\":{},\"operationName\":\"profileAttributes\","
                    + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\"" + HASH_PROFILE_ATTRS + "\"}}}";
            String resp = SpotifyAux.post(URL_QUERY, corpo, token.trim());
            if (resp == null || resp.isEmpty()) return "";
            org.json.JSONObject root = new org.json.JSONObject(resp);
            org.json.JSONObject data = root.optJSONObject("data");
            org.json.JSONObject me = data != null ? data.optJSONObject("me") : null;
            org.json.JSONObject prof = me != null ? me.optJSONObject("profile") : null;
            if (prof == null) return "";
            String nome = prof.optString("name", "").trim();
            if (nome.isEmpty()) nome = prof.optString("username", "").trim();
            return nome.length() > 120 ? nome.substring(0, 120) : nome;
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static org.json.JSONArray mapearPlaylistsPathfinder(org.json.JSONArray rawItems) throws Exception {
        org.json.JSONArray out = new org.json.JSONArray();
        java.util.Set<String> vistos = new java.util.HashSet<>();
        for (int i = 0; i < rawItems.length() && out.length() < 200; i++) {
            org.json.JSONObject entry = rawItems.optJSONObject(i);
            if (entry == null) continue;
            org.json.JSONObject wrap = entry.optJSONObject("item");
            if (wrap == null) wrap = entry;
            org.json.JSONObject d = wrap.optJSONObject("data");
            if (d == null) d = wrap;
            String uri = d.optString("uri", "");
            if (uri.isEmpty()) uri = wrap.optString("_uri", wrap.optString("uri", ""));
            String pid = idDeUriSpotify(uri, "playlist");
            if (pid.isEmpty() || "37i9dQZF1FgnTBfUlzkeKt".equals(pid) || !vistos.add(pid)) continue;
            String title = d.optString("name", "").trim();
            if (title.isEmpty()) title = "Playlist Spotify";
            String capa = "";
            org.json.JSONObject imgs = d.optJSONObject("images");
            org.json.JSONArray imArr = imgs != null ? imgs.optJSONArray("items") : null;
            if (imArr != null && imArr.length() > 0 && imArr.optJSONObject(0) != null) {
                capa = maiorFonteCapa(imArr.optJSONObject(0).optJSONArray("sources"));
            }
            String owner = "";
            org.json.JSONObject ov2 = d.optJSONObject("ownerV2");
            org.json.JSONObject od = ov2 != null ? ov2.optJSONObject("data") : null;
            if (od != null) {
                owner = od.optString("name", "").trim();
                if (owner.isEmpty()) owner = od.optString("username", "").trim();
            }
            int itemCount = 0;
            org.json.JSONObject content = d.optJSONObject("content");
            if (content != null) itemCount = Math.max(0, content.optInt("totalCount", 0));
            org.json.JSONObject item = new org.json.JSONObject();
            item.put("id", pid);
            item.put("title", title);
            item.put("itemCount", itemCount);
            item.put("thumbnailUrl", capa);
            item.put("privacy", "public");
            item.put("owner", owner);
            item.put("url", "https://open.spotify.com/playlist/" + pid);
            out.put(item);
        }
        return out;
    }

    public static String listarPlaylistsAutenticado(String token) {
        if (token == null || token.trim().isEmpty()) return null;
        String tok = token.trim();
        try {
            String corpoLib = "{\"variables\":{\"filters\":[\"Playlists\"],\"order\":null,\"textFilter\":null,"
                    + "\"features\":[\"LIKED_SONGS\",\"YOUR_EPISODES_V2\"],\"limit\":200,\"offset\":0,"
                    + "\"flatten\":true,\"expandedFolders\":[],\"folderUri\":null,\"includeFoldersWhenFlattening\":false},"
                    + "\"operationName\":\"libraryV3\","
                    + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\"" + HASH_LIBRARY_V3 + "\"}}}";
            String resp = SpotifyAux.post(URL_QUERY, corpoLib, tok);
            if (resp != null && !resp.contains("PersistedQueryNotFound")) {
                org.json.JSONObject root = new org.json.JSONObject(resp);
                org.json.JSONObject data = root.optJSONObject("data");
                org.json.JSONObject me = data != null ? data.optJSONObject("me") : null;
                org.json.JSONObject lib = me != null ? me.optJSONObject("libraryV3") : null;
                org.json.JSONArray arr = lib != null ? lib.optJSONArray("items") : null;
                if (arr != null) {
                    org.json.JSONObject res = new org.json.JSONObject();
                    res.put("items", mapearPlaylistsPathfinder(arr));
                    return res.toString();
                }
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "libraryV3 falhou: " + t);
        }
        try {
            String corpoEd = "{\"variables\":{\"offset\":0,\"limit\":200,\"textFilter\":\"\",\"uris\":[]},"
                    + "\"operationName\":\"editablePlaylists\","
                    + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\"" + HASH_EDITABLE_PLAYLISTS + "\"}}}";
            String resp = SpotifyAux.post(URL_QUERY, corpoEd, tok);
            if (resp != null && !resp.contains("PersistedQueryNotFound")) {
                org.json.JSONObject root = new org.json.JSONObject(resp);
                org.json.JSONObject data = root.optJSONObject("data");
                org.json.JSONObject me = data != null ? data.optJSONObject("me") : null;
                org.json.JSONObject ed = me != null ? me.optJSONObject("editablePlaylists") : null;
                org.json.JSONArray arr = ed != null ? ed.optJSONArray("items") : null;
                if (arr != null) {
                    org.json.JSONObject res = new org.json.JSONObject();
                    res.put("items", mapearPlaylistsPathfinder(arr));
                    return res.toString();
                }
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "editablePlaylists falhou: " + t);
        }
        return null;
    }

    public static String listarCurtidasAutenticado(String token) {
        if (token == null || token.trim().isEmpty()) return null;
        String tok = token.trim();
        try {
            org.json.JSONArray tracks = new org.json.JSONArray();
            int total = -1;
            int limit = 50;
            for (int page = 0; page < 20; page++) {
                int offset = page * limit;
                String corpo = "{\"variables\":{\"offset\":" + offset + ",\"limit\":" + limit + "},"
                        + "\"operationName\":\"fetchLibraryTracks\","
                        + "\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\"" + HASH_LIBRARY_TRACKS + "\"}}}";
                String resp = SpotifyAux.post(URL_QUERY, corpo, tok);
                if (resp == null || resp.contains("PersistedQueryNotFound")) {
                    if (page == 0) return null;
                    break;
                }
                org.json.JSONObject root = new org.json.JSONObject(resp);
                org.json.JSONObject data = root.optJSONObject("data");
                org.json.JSONObject me = data != null ? data.optJSONObject("me") : null;
                org.json.JSONObject lib = me != null ? me.optJSONObject("library") : null;
                org.json.JSONObject trPage = lib != null ? lib.optJSONObject("tracks") : null;
                org.json.JSONArray arr = trPage != null ? trPage.optJSONArray("items") : null;
                if (trPage == null || arr == null) {
                    if (page == 0) return null;
                    break;
                }
                if (total < 0 && trPage.has("totalCount")) total = Math.max(0, trPage.optInt("totalCount", 0));
                if (arr.length() == 0) break;
                for (int i = 0; i < arr.length(); i++) {
                    org.json.JSONObject entry = arr.optJSONObject(i);
                    if (entry == null) continue;
                    org.json.JSONObject trWrap = entry.optJSONObject("track");
                    org.json.JSONObject d = trWrap != null ? trWrap.optJSONObject("data") : null;
                    if (trWrap == null || d == null) continue;
                    String uri = trWrap.optString("_uri", trWrap.optString("uri", d.optString("uri", "")));
                    String tid = idDeUriSpotify(uri, "track");
                    String name = d.optString("name", "").trim();
                    if (tid.isEmpty() || name.isEmpty()) continue;
                    List<String> artList = new ArrayList<>();
                    org.json.JSONObject arts = d.optJSONObject("artists");
                    org.json.JSONArray artItems = arts != null ? arts.optJSONArray("items") : null;
                    if (artItems != null) {
                        for (int a = 0; a < artItems.length(); a++) {
                            org.json.JSONObject ao = artItems.optJSONObject(a);
                            org.json.JSONObject ap = ao != null ? ao.optJSONObject("profile") : null;
                            String an = ap != null ? ap.optString("name", "").trim() : (ao != null ? ao.optString("name", "").trim() : "");
                            if (!an.isEmpty()) artList.add(an);
                        }
                    }
                    String creator = artList.isEmpty() ? "" : artList.get(0);
                    long durMs = 0;
                    org.json.JSONObject durObj = d.optJSONObject("duration");
                    if (durObj != null) durMs = durObj.optLong("totalMilliseconds", 0);
                    String capa = "";
                    org.json.JSONObject alb = d.optJSONObject("albumOfTrack");
                    org.json.JSONObject cov = alb != null ? alb.optJSONObject("coverArt") : null;
                    if (cov != null) capa = maiorFonteCapa(cov.optJSONArray("sources"));
                    org.json.JSONObject t = new org.json.JSONObject();
                    t.put("id", "spotify:" + tid);
                    t.put("remoteId", tid);
                    t.put("type", "tracks");
                    t.put("name", name);
                    t.put("creator", creator);
                    if (artList.size() > 1) t.put("artistNames", new org.json.JSONArray(artList));
                    t.put("durationSeconds", durMs > 0 ? (durMs / 1000.0) : 0);
                    t.put("source", "spotify");
                    t.put("catalogSource", "spotify");
                    t.put("sourceLabel", "Spotify · Músicas Curtidas");
                    t.put("artworkUrl", capa);
                    t.put("externalUrl", "https://open.spotify.com/track/" + tid);
                    t.put("position", tracks.length());
                    t.put("streamUrl", "resolve:" + tid);
                    t.put("playbackType", "youtube-resolve");
                    t.put("fullOnly", true);
                    tracks.put(t);
                }
                if (arr.length() < limit || (total >= 0 && offset + arr.length() >= total)) break;
            }
            if (total < 0) total = tracks.length();
            org.json.JSONObject res = new org.json.JSONObject();
            res.put("provider", "spotify");
            res.put("id", "liked-tracks");
            res.put("name", "Músicas Curtidas · Spotify");
            res.put("total", total);
            res.put("items", tracks);
            res.put("tracks", tracks);
            res.put("warnings", new org.json.JSONArray());
            org.json.JSONObject comp = new org.json.JSONObject();
            comp.put("status", tracks.length() >= total ? "complete" : "partial");
            comp.put("receivedCount", tracks.length());
            comp.put("sourceCount", total);
            comp.put("evidence", "provider-pagination");
            res.put("importCompleteness", comp);
            return res.toString();
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "fetchLibraryTracks falhou: " + t);
            return null;
        }
    }
}
