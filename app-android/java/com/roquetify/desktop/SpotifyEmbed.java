package com.roquetify.desktop;

// ===========================================================================
// O EMBED PUBLICO DO SPOTIFY — /api/spotify-oembed
// ===========================================================================
//
// ***A auditoria de 2026-11-03 encontrou esta rota em **501**.***
//
// *Usada em `app.js` L14748:*
//
//     const response = await fetch(`/api/spotify-oembed?url=${encodeURIComponent(reference)}`);
//     if (!response.ok || !payload.item) throw …
//     await playTrack(payload.item, [payload.item]);       // L14753
//     notify("Spotify Embed aberto no player.");
//
// *Ou seja: colar um link do Spotify em «Abrir link do Spotify» **nao abria
// nada**.*
//
// ---------------------------------------------------------------------------
// O CONTRATO (lido do `server.mjs` L2920 `resolveSpotifyEmbed`)
// ---------------------------------------------------------------------------
//     GET /api/spotify-oembed?url=<link ou URI>
//     -> open.spotify.com/oembed?url=<link>
//     -> { item: <mapSpotifyEmbed>, provider: "Spotify oEmbed" }
//
// *`mapSpotifyEmbed` (de `src/providers.js` L521):*
//     id ........ "spotify:<tipo>:<id>"
//     remoteId .. <id>
//     spotifyUri  "spotify:<tipo>:<id>"
//     type ...... "tracks"
//     name ...... metadata.title
//     creator ... metadata.provider_name
//     tags ...... ["Spotify", <tipo>]
//     tone ...... "#1ed760"
//     artworkUrl  metadata.thumbnail_url
//     streamUrl . a URI (o embed toca por iframe no front)
//     playbackType "spotify-embed"
//     source .... "spotify-embed"
//
// *O `oEmbed` do Spotify e' **publico**: sem login, sem Client ID.*
// *Medido: `GET open.spotify.com/oembed?url=…` -> HTTP 200 com `title`,
// `thumbnail_url`, `provider_name`.*
// ===========================================================================

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class SpotifyEmbed {

    /**
     * *Le' o oEmbed do Spotify e devolve `{"item":…,"provider":"Spotify oEmbed"}`.*
     *
     * @param link *o link ou URI colado pelo utilizador*
     * @return o JSON, ou `null`
     */
    public static String resolver(String link) {
        if (link == null || link.trim().isEmpty()) return null;
        String limpo = link.trim();

        // *A referencia: tipo + id.*
        String tipo, id;
        Matcher m = Pattern.compile(
                "(?:open\\.spotify\\.com/(?:intl-[a-z-]+/)?|spotify:)(track|album|playlist|artist|episode|show)[/:]([A-Za-z0-9]{22})",
                Pattern.CASE_INSENSITIVE).matcher(limpo);
        if (m.find()) {
            tipo = m.group(1).toLowerCase();
            id = m.group(2);
        } else {
            return null;
        }

        String urlPublico = "https://open.spotify.com/" + tipo + "/" + id;
        String uri = "spotify:" + tipo + ":" + id;

        // ***`URLEncoder.encode(String, Charset)` SO' EXISTE NO ANDROID 33+.***
        // *MEDIDO no S8+ (Android 9 / API 28), 2026-11-11:*
        //
        //     NoSuchMethodError: No static method encode(String;Charset)String
        //       in class Ljava/net/URLEncoder;
        //       at com.roquetify.desktop.SpotifyEmbed.resolver(SpotifyEmbed.java:81)
        //
        // *A thread `roquetify-req` morria e o cliente via "conexao fechada" —
        // era isto que partia `/api/spotify-oembed`, `/api/lyrics` e
        // `/api/music-feed`.*
        //
        // *Cura: a sobrecarga `(String, String)` existe desde o API 1 — mas
        // lanca `UnsupportedEncodingException`, que aqui nao acontece.*
        String urlCodificado;
        try {
            urlCodificado = java.net.URLEncoder.encode(urlPublico, "UTF-8");
        } catch (java.io.UnsupportedEncodingException e) {
            urlCodificado = urlPublico;
        }
        String meta = pedir("https://open.spotify.com/oembed?url=" + urlCodificado);
        if (meta == null) return null;

        String titulo = campo(meta, "title");
        String autor = campo(meta, "provider_name");
        String capa = campo(meta, "thumbnail_url");

        if (titulo == null || titulo.isEmpty()) {
            titulo = "Conteudo Spotify · " + tipo;
        }
        if (autor == null || autor.isEmpty()) autor = "Spotify";

        StringBuilder sb = new StringBuilder();
        sb.append("{\"provider\":\"Spotify oEmbed\",\"item\":{")
                .append("\"id\":\"spotify:").append(tipo).append(':').append(id).append('"')
                .append(",\"remoteId\":\"").append(id).append('"')
                .append(",\"spotifyUri\":\"").append(uri).append('"')
                .append(",\"type\":\"tracks\"")
                .append(",\"name\":\"").append(esc(titulo)).append('"')
                .append(",\"creator\":\"").append(esc(autor)).append('"')
                .append(",\"tags\":[\"Spotify\",\"").append(tipo).append("\"]")
                .append(",\"tone\":\"#1ed760\"")
                .append(",\"artworkUrl\":\"")
                .append(esc(capa != null && capa.startsWith("https://") ? capa : ""))
                .append('"')
                .append(",\"streamUrl\":\"").append(uri).append('"')
                .append(",\"playbackType\":\"spotify-embed\"")
                .append(",\"externalUrl\":\"").append(urlPublico).append('"')
                .append(",\"durationSeconds\":0")
                .append(",\"source\":\"spotify-embed\"")
                .append(",\"sourceLabel\":\"Spotify Embed oficial\"")
                .append("}}");
        return sb.toString();
    }

    // -----------------------------------------------------------------------

    private static String pedir(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(12000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", "Roquetify/5.1.0 (Android)");
            c.setRequestProperty("Accept", "application/json");
            int codigo = c.getResponseCode();
            if (codigo != 200) {
                android.util.Log.w("Roquetify", "oembed HTTP " + codigo);
                return null;
            }
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
                return new String(b.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "oembed falhou: " + t);
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String campo(String json, String nome) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(nome) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
                .matcher(json);
        if (!m.find()) return null;
        return desescapar(m.group(1));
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
        return b.toString();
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
