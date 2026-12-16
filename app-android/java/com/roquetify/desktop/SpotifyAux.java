package com.roquetify.desktop;

// Os auxiliares do pathfinder: token anonimo, TOTP, HTTP e JSON.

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

final class SpotifyAux {

    private SpotifyAux() { }

    // ---- o token anonimo (cache 20 min em RAM) ----------------------------
    private static volatile String cachedAnonToken = null;
    private static volatile long cachedAnonExpMs = 0L;

    static void invalidarTokenAnonimo() {
        cachedAnonToken = null;
        cachedAnonExpMs = 0L;
    }

    static String tokenAnonimo() {
        long agora = System.currentTimeMillis();
        String cached = cachedAnonToken;
        if (cached != null && !cached.isEmpty() && agora < cachedAnonExpMs - 60_000L) {
            return cached;
        }
        Long srv = null;
        String rs = get("https://open.spotify.com/api/server-time");
        if (rs != null) {
            String t = numero(rs, "serverTime");
            if (t != null) {
                try { srv = (long) Double.parseDouble(t); } catch (Exception ignored) { }
            }
        }
        try {
            String p = "?reason=init&productType=web-player"
                    + "&totp=" + totp(System.currentTimeMillis())
                    + "&totpServer=" + (srv == null ? "unavailable" : totp(srv * 1000L))
                    + "&totpVer=" + SpotifyPlaylistInteira.VERSAO_TOTP;
            String r = get("https://open.spotify.com/api/token" + p);
            if (r == null) return null;
            String tok = campo(r, "accessToken");
            if (tok != null && !tok.isEmpty()) {
                cachedAnonToken = tok;
                cachedAnonExpMs = System.currentTimeMillis() + 20L * 60L * 1000L;
            }
            return tok;
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "token falhou: " + t);
            return null;
        }
    }

    // A chave: o XOR da numeros, e eles viram TEXTO antes de virar hex —
    // NAO String.fromCharCode. (Foi o que custou uma sessao inteira.)
    private static byte[] chave() {
        String seg = SpotifyPlaylistInteira.SEGREDO;
        StringBuilder texto = new StringBuilder();
        for (int i = 0; i < seg.length(); i++) {
            texto.append((seg.charAt(i) ^ ((i % 33) + 9)) & 0xFF);
        }
        StringBuilder hex = new StringBuilder();
        for (int i = 0; i < texto.length(); i++) {
            hex.append(String.format("%02x", (int) texto.charAt(i)));
        }
        byte[] out = new byte[hex.length() / 2];
        for (int i = 0; i < out.length; i++) {
            out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    static String totp(long quando) throws Exception {
        long c = quando / 1000L / 30L;
        byte[] msg = new byte[8];
        for (int i = 7; i >= 0; i--) {
            msg[i] = (byte) (c & 0xFF);
            c >>= 8;
        }
        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(chave(), "HmacSHA1"));
        byte[] h = mac.doFinal(msg);
        int d = h[h.length - 1] & 0x0F;
        int b = ((h[d] & 0x7F) << 24) | ((h[d + 1] & 0xFF) << 16)
                | ((h[d + 2] & 0xFF) << 8) | (h[d + 3] & 0xFF);
        return String.format("%06d", b % 1000000);
    }

    // ---- HTTP: SO' `accept`, como o server.mjs ---------------------------

    static String get(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(12000);
            c.setReadTimeout(18000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("accept", "application/json");
            c.setRequestProperty("accept-language", "pt-BR,pt;q=0.9,en;q=0.8");
            c.setRequestProperty("origin", "https://open.spotify.com");
            c.setRequestProperty("referer", "https://open.spotify.com/");
            c.setRequestProperty("user-agent",
                    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 "
                            + "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");
            if (c.getResponseCode() != 200) return null;
            return ler(c.getInputStream());
        } catch (Throwable t) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    static String post(String url, String corpo, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setConnectTimeout(12000);
            c.setReadTimeout(25000);
            c.setRequestProperty("content-type", "application/json");
            c.setRequestProperty("authorization", "Bearer " + token);
            // =================================================================
            // ***O 403 VEM DO CLOUDFLARE, NAO DO TOKEN.***
            // =================================================================
            // *MEDIDO: o PC, com o **mesmo token de 140 chars**, recebe
            // **HTTP 200** e ~292 faixas.*
            // *O APK, com o mesmo token, recebe **HTTP 403**.*
            //
            // *A diferenca e' o **cliente**: o `HttpURLConnection` do Android
            // nao se parece com um browser.* *O Cloudflare do Spotify recusa.*
            //
            // *Cura: os cabecalhos que o web-player envia.*
            // =================================================================
            c.setRequestProperty("accept", "application/json");
            c.setRequestProperty("accept-language", "pt-BR,pt;q=0.9,en;q=0.8");
            c.setRequestProperty("origin", "https://open.spotify.com");
            c.setRequestProperty("referer", "https://open.spotify.com/");
            c.setRequestProperty("app-platform", "WebPlayer");
            c.setRequestProperty("spotify-app-version", "1.2.46.130");
            c.setRequestProperty("user-agent",
                    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 "
                            + "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");
            c.getOutputStream().write(corpo.getBytes(StandardCharsets.UTF_8));
            int cod = c.getResponseCode();
            if (cod != 200) {
                // *O corpo do erro diz o motivo — *e sem ele so' se adivinha.*
                String erro = "";
                try {
                    InputStream es = c.getErrorStream();
                    if (es != null) erro = ler(es);
                } catch (Throwable ignored) { }
                erro = erro.replace('\n', ' ').replace('\r', ' ');
                if (erro.length() > 220) erro = erro.substring(0, 220);
                android.util.Log.w("Roquetify", "pathfinder HTTP " + cod + " :: " + erro);
                return null;
            }
            return ler(c.getInputStream());
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "post falhou: " + t);
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String ler(InputStream in) throws java.io.IOException {
        try (InputStream i = in) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = i.read(buf)) > 0) b.write(buf, 0, n);
            return new String(b.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    // ---- JSON -------------------------------------------------------------

    static String artistasDe(String bloco) {
        int i = bloco.indexOf("\"artists\"");
        if (i < 0) return "";
        List<String> nomes = new ArrayList<>();
        Matcher m = Pattern.compile(
                "\"profile\"\\s*:\\s*\\{[^}]*\"name\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
                .matcher(bloco.substring(i));
        while (m.find() && nomes.size() < 6) nomes.add(desescapar(m.group(1)));
        return String.join(", ", nomes);
    }

    static String capaDe(String bloco) {
        String melhor = "";
        Matcher m = Pattern.compile("\"url\"\\s*:\\s*\"(https://i\\.scdn\\.co/image/[^\"]+)\"")
                .matcher(bloco);
        while (m.find()) {
            String u = m.group(1).replace("\\/", "/");
            if (u.length() > melhor.length()) melhor = u;
        }
        return aumentarCapa(melhor);
    }

    /**
     * ***O SPOTIFY SERVE 300x300 — E NAO HA' COMO SUBIR PELO URL.***
     *
     * *MEDIDO a 2026-11-11, dois testes:* 
     *
     * 1. *Os URLs **reais** que o import devolve:*
     *
     *        https://i.scdn.co/image/ab67616d00001e027302...   -> 200  (300x300)
     *
     * 2. *Trocar o prefixo `00001e02` (300x300) por `0000b273` (640x640):*
     *
     *        https://i.scdn.co/image/ab67616d0000b2737302...   -> 404
     *
     * *Ou seja: **o Spotify valida o par prefixo+hash**. Nao se pode subir a
     * resolucao so' mudando o prefixo — a primeira versao desta funcao fazia
     * isso e **partia todas as capas** (404 na vitrine).*
     *
     * *Conclusao: a capa do Spotify fica em **300x300** e o cliente tem de a
     * apresentar sem a esticar. Quem quiser mais resolucao usa o Deezer
     * (`cover_xl` 1000x1000) ou o iTunes (1000x1000) — que e' o que a cascata
     * do `app.js` ja' faz.*
     *
     * *Esta funcao mantem-se como **ponto unico** onde a decisao se toma, e
     * devolve o URL intacto.*
     */
    static String aumentarCapa(String url) {
        // *Intencionalmente sem alteracao — ver o comentario acima.*
        return url;
    }

    static List<String> objectos(String json, String campo) {
        List<String> r = new ArrayList<>();
        int i = json.indexOf(campo);
        if (i < 0) return r;
        int abre = json.indexOf('[', i);
        if (abre < 0) return r;
        // =====================================================================
        // ***A CURA DO BUG QUE CORTOU AS 146.***
        // =====================================================================
        // *MEDIDO: o `item0` cortava em `"width"` — *a meio do avatar do
        // `addedBy`.* *Porque o `}` de uma **string** fechava o objecto.*
        //
        // *Um `}` ou `]` dentro de aspas nao conta.* *E preciso saltar as
        // strings — *e os escapes `\"` dentro delas.*
        // =====================================================================
        int nivel = 0, ini = -1, colch = 0;
        boolean dentroDeString = false;
        for (int k = abre; k < json.length(); k++) {
            char ch = json.charAt(k);
            if (dentroDeString) {
                if (ch == '\\') { k++; continue; }   // *salta o escape*
                if (ch == '"') dentroDeString = false;
                continue;
            }
            if (ch == '"') { dentroDeString = true; continue; }
            if (ch == '[') colch++;
            else if (ch == ']') { colch--; if (colch == 0) break; }
            else if (ch == '{') { if (nivel == 0 && colch == 1) ini = k; nivel++; }
            else if (ch == '}') {
                nivel--;
                if (nivel == 0 && ini >= 0) { r.add(json.substring(ini, k + 1)); ini = -1; }
            }
        }
        return r;
    }

    static String campo(String json, String nome) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(nome)
                + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(json);
        return m.find() ? desescapar(m.group(1)) : null;
    }

    static String numero(String json, String nome) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(nome)
                + "\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)").matcher(json);
        return m.find() ? m.group(1) : null;
    }

    static String desescapar(String s) {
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
                default: b.append(p);
            }
        }
        return b.toString().replace('\u00a0', ' ').trim();
    }

    static String esc(String s) {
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
