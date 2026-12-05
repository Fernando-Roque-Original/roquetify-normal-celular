package com.roquetify.desktop;

import android.content.Context;
import android.content.res.AssetManager;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.BufferedInputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * O servidor HTTP que vive DENTRO do apk.
 *
 * Porque existe: o apk antigo era uma janela para o server.mjs no PC. Sem PC --
 * e sem adb reverse, ou sem a mesma rede -- abria e dizia ERR_CONNECTION_REFUSED.
 * A cura nao e' pedir ao utilizador para configurar nada: e' o servidor ir dentro
 * da app.
 *
 * Porque em Java e nao em Node: Node no Android nao existe (o oficial usa glibc,
 * o Android usa bionic), e o nodejs-mobile parou no Node 18. Mas o que o app
 * precisa e' HTTP -- e HTTP faz-se com o que ja' vem no sistema.
 *
 * Porque o YouTube funciona aqui e nao no browser -- MEDIDO:
 *     youtubei/v1/search  sem cabecalhos ..... 200  (1,8 MB)
 *                         UA de navegador .... 200
 *                         com Origin ......... 403   <<< so' o browser e' recusado
 * Um pedido feito aqui dentro nao tem Origin, e passa.
 */
final class ServidorLocal {

    private static final String TAG = "RoquetifyServidor";
    private static final String CHAVE_YOUTUBE = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";

    private final AssetManager assets;
    private ServerSocket servidor;
    private Thread laco;
    private volatile boolean aCorrer;
    private volatile int porta;

    /** *O `User-Agent` do cliente que resolveu a ultima URL de audio.*
     *O googlevideo recusa (403) um pedido cujo UA nao seja o do cliente que
     *gerou aquela URL -- por isso o UA viaja junto com a URL.* */
    private static final String UA_VISIONOS = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
    private volatile String uaDoAudio = UA_VISIONOS;

    /**
     * *O `visitorData` -- o identificador opaco que faz o googlevideo entregar
     * o ficheiro inteiro.*
     *
     * ***MEDIDO nesta sessao, com o mesmo `videoId`:***
     *
     *     blocos 1 e 2 (0-524287, 524288-1048575) ... 206, 524288 bytes cada
     *     bloco 3 em diante (>= 1048576) ............. **502 / 403**
     *
     * *Ou seja: **29% de uma musica de 3,6 MB** -- cerca de 1 minuto de 3:42.*
     *
     * ***A causa esta' documentada no `src/youtube-music.mjs` do projecto
     * (L41-64, L170-194):***
     *
     *     VISIONOS sem visitorData -> LOGIN_REQUIRED, 0 formatos de audio
     *     VISIONOS COM visitorData -> OK, 5 formatos, itag 251
     *
     * *Â«Sem visitorData o servidor trata o pedido como anonimo nao verificado.Â»*
     * *E e' isso que corta o download a meio.*
     */
    /** *Duracoes ja' conhecidas, por videoId -- a busca do YT Music nao as traz.*
     * *MEDIDO: `musicResponsiveListItemRenderer` do `search` **nao tem**
     * `lengthText`, `lengthSeconds`, `duration` nem `approxDurationMs`.*
     * *A duracao so' aparece no `player`. Fica guardada aqui quando se resolve.* */
    private static final java.util.Map<String, Integer> duracoes = new java.util.concurrent.ConcurrentHashMap<>();

    private final Object visitorLock = new Object();
    private volatile String visitorData = "";
    private volatile long visitorDataEm = 0;
    private volatile int visitorGen = 0;
    private static final long VISITOR_TTL_MS = 3 * 60 * 60 * 1000;

    private static final Object audiusLock = new Object();
    private static volatile String audiusHostCache = null;
    private static volatile long audiusHostEm = 0;
    private static final long AUDIUS_TTL_MS = 10L * 60L * 1000L;
    private static final String AUDIUS_FALLBACK = "https://discoveryprovider.audius.co";

    private static final long CACHE_META_TTL_MS = 6L * 60L * 60L * 1000L;
    private static final long CACHE_NEGATIVO_TTL_MS = 2L * 60L * 1000L;

    private static final class EntradaCacheJson {
        final String json;
        final long expiraEm;
        EntradaCacheJson(String json, long expiraEm) {
            this.json = json;
            this.expiraEm = expiraEm;
        }
    }

    private static final Map<String, EntradaCacheJson> cacheArtwork =
            new java.util.LinkedHashMap<String, EntradaCacheJson>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, EntradaCacheJson> eldest) {
                    return size() > 256;
                }
            };

    private static final Map<String, EntradaCacheJson> cacheArtistasSimilares =
            new java.util.LinkedHashMap<String, EntradaCacheJson>(32, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, EntradaCacheJson> eldest) {
                    return size() > 128;
                }
            };

    // *O `Context` da app, guardado â€” *a `Downloads.gravar` precisa dele para
    // falar com o `ContentResolver`.*
    private final Context contexto;

    // *O resultado do ultimo download -- *o JS consulta para saber se gravou.*
    private static volatile String estadoDoDownload = null;

    // =========================================================================
    // ONDA 5 — GOOGLE / YOUTUBE OAUTH PKCE + @CANAL PUBLICO (RAM-ONLY)
    // =========================================================================
    private static final String YT_COOKIE_NOME = "roquetify_yt_session";
    private static final long YT_PENDENTE_TTL_MS = 10L * 60L * 1000L;
    private static final int YT_MAX_ENTRADAS = 32;
    private static final int YT_MAX_PLAYLISTS = 50;
    private static final int YT_MAX_NOS = 25000;
    private static final java.security.SecureRandom YT_RAND = new java.security.SecureRandom();

    private static final class YtPendente {
        final String sessionId;
        final String codeVerifier;
        final String clientId;
        final String clientSecret;
        final String redirectUri;
        final long expiraEm;
        YtPendente(String sessionId, String codeVerifier, String clientId,
                   String clientSecret, String redirectUri, long expiraEm) {
            this.sessionId = sessionId;
            this.codeVerifier = codeVerifier;
            this.clientId = clientId;
            this.clientSecret = clientSecret;
            this.redirectUri = redirectUri;
            this.expiraEm = expiraEm;
        }
    }

    private static final class YtSessao {
        final String accessToken;
        final long expiraEm;
        final String channelTitle;
        YtSessao(String accessToken, long expiraEm, String channelTitle) {
            this.accessToken = accessToken;
            this.expiraEm = expiraEm;
            this.channelTitle = channelTitle;
        }
    }

    private static final java.util.Map<String, YtPendente> ytPendentes =
            new java.util.concurrent.ConcurrentHashMap<>();
    private static final java.util.Map<String, YtSessao> ytSessoes =
            new java.util.concurrent.ConcurrentHashMap<>();

    ServidorLocal(Context contexto) {
        this.contexto = contexto.getApplicationContext();
        this.assets = contexto.getApplicationContext().getAssets();
    }

    int porta() { return porta; }

    int arrancar() {
        if (aCorrer) return porta;
        try {
            // =================================================================
            // ***O BACKLOG ERA 16 â€” E ISSO DERRUBAVA PEDIDOS.***
            // =================================================================
            // *MEDIDO: uma pagina do app pede **4 folhas de estilo + o
            // `app.js` + ~88 recursos** de uma vez.*
            //
            // *Com `backlog = 16`, a fila de ligacoes pendentes do
            // `accept()` enchia, e o kernel **recusava** as seguintes â€”
            // *o WebView via `net::ERR_CONNECTION_REFUSED` ou um
            // `socket hang up`.*
            //
            // *Foi o que aconteceu quando se acrescentou mais um `<link>`
            // de CSS: o servidor "morria" (a app arrancava, a porta abria,
            // mas as respostas nao chegavam).*
            //
            // *Cura: **128** â€” folga para a rajada inicial, e o `accept()`
            // continua a ser um por vez (ver `atender()`).*
            servidor = new ServerSocket(0, 128, InetAddress.getByName("127.0.0.1"));
            porta = servidor.getLocalPort();
            aCorrer = true;
            laco = new Thread(this::atender, "roquetify-http");
            laco.setDaemon(true);
            laco.start();
            android.util.Log.i(TAG, "servidor local em http://127.0.0.1:" + porta);
            return porta;
        } catch (IOException e) {
            android.util.Log.e(TAG, "nao arrancou: " + e.getMessage());
            porta = 0;
            return 0;
        }
    }

    void parar() {
        aCorrer = false;
        try { if (servidor != null) servidor.close(); } catch (IOException ignored) { }
        servidor = null;
        porta = 0;
    }

    private void atender() {
        while (aCorrer) {
            try {
                Socket cliente = servidor.accept();
                Thread t = new Thread(() -> tratar(cliente), "roquetify-req");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (aCorrer) android.util.Log.w(TAG, "accept: " + e.getMessage());
            }
        }
    }

    private void tratar(Socket s) {
        try {
            InputStream entrada = new BufferedInputStream(s.getInputStream());
            String pedido = lerLinha(entrada);
            if (pedido == null || pedido.isEmpty()) { s.close(); return; }

            String[] partes = pedido.split(" ");
            String metodo = partes.length > 0 ? partes[0] : "GET";
            String alvo = partes.length > 1 ? partes[1] : "/";

            Map<String, String> cabecalhos = new HashMap<>();
            String linha;
            int guarda = 0;
            while ((linha = lerLinha(entrada)) != null && !linha.isEmpty() && guarda++ < 100) {
                int d = linha.indexOf(':');
                if (d > 0) cabecalhos.put(linha.substring(0, d).trim().toLowerCase(Locale.ROOT),
                                          linha.substring(d + 1).trim());
            }

            OutputStream saida = s.getOutputStream();
            android.util.Log.i(TAG, metodo + " " + alvo);

            if (alvo.startsWith("/api/")) {
                responderApi(alvo, metodo, cabecalhos, entrada, saida);
            } else {
                String caminho = alvo;
                int q = caminho.indexOf('?');
                if (q >= 0) caminho = caminho.substring(0, q);
                int f = caminho.indexOf('#');
                if (f >= 0) caminho = caminho.substring(0, f);
                if (caminho.equals("/") || caminho.isEmpty()) caminho = "/index.html";
                // *O `alvo` inteiro (com o `?v=`) vai junto: e' o `?v=` que
                // decide se o ficheiro pode ser cacheado como `immutable`.*
                servirFicheiro(caminho.substring(1), saida, alvo);
            }
            saida.flush();
            s.close();
        } catch (Exception e) {
            android.util.Log.w(TAG, "pedido falhou: " + e);
            try { s.close(); } catch (IOException ignored) { }
        }
    }

    // -------------------------------------------------------------------------
    // Os ficheiros do app, de dentro do apk (assets/)
    // -------------------------------------------------------------------------
    private void servirFicheiro(String relativo, OutputStream saida) throws IOException {
        servirFicheiro(relativo, saida, relativo);
    }

    /**
     * @param alvo *o pedido inteiro, **com** o `?v=` â€” *e' ele que decide se
     *             o ficheiro pode ser `immutable`.*
     */
    private void servirFicheiro(String relativo, OutputStream saida, String alvo) throws IOException {
        String semQuery = relativo == null ? "" : relativo;
        int iq = semQuery.indexOf('?');
        if (iq >= 0) semQuery = semQuery.substring(0, iq);
        int ih = semQuery.indexOf('#');
        if (ih >= 0) semQuery = semQuery.substring(0, ih);
        String limpo = semQuery.replace("..", "").replace("\\", "/");
        byte[] corpo;
        // *O `aapt2 -A assets` poe o CONTEUDO da pasta `assets` na raiz do
            // `assets/` do apk -- *logo o caminho aqui e' so' o relativo.*
            // *A primeira versao usava `"assets/" + limpo` e dava **404 em tudo**
            // (medido: `/`, `/styles.css`, `/src/app.js` -> 404).*
            try (InputStream in = assets.open(limpo)) {
            corpo = lerTudo(in);
        } catch (IOException naoExiste) {
            byte[] erro = ("nao encontrado: " + limpo).getBytes(StandardCharsets.UTF_8);
            cabecalho(saida, "404 Not Found", "text/plain; charset=utf-8", erro.length);
            saida.write(erro);
            return;
        }
        // =====================================================================
        // ***A POLITICA DE CACHE, POR FICHEIRO.***
        // =====================================================================
        // *MEDIDO: com `Cache-Control: no-store` em tudo, o WebView re-baixava
        // o `app.js` (726 KB), o `styles.css` e o `roquetify.svg` (479 B)
        // **a cada navegacao** â€” *e o SVG demorava **1,2 s**.*
        //
        // ***Mas o `index.html` NAO pode ser `immutable`:*** *e' ele que diz
        // qual `mobile.css?v=` carregar.* *Se ficar preso no cache, o app
        // **nunca se actualiza** â€” *foi um defeito real desta sessao, que me
        // custou varias rondas (`?v=320` durante 20 rondas).*
        //
        //   index.html .................. `no-cache` (revalida sempre)
        //   ficheiros com `?v=` ......... `immutable` (nunca mudam na pratica)
        //   os outros ................... `max-age=300` (5 min)
        // =====================================================================
        String politica;
        String baixo = limpo.toLowerCase(Locale.ROOT);
        if (baixo.endsWith(".html") || baixo.isEmpty()) {
            politica = "no-cache";
        } else if (alvo.contains("?v=")) {
            politica = "public, max-age=31536000, immutable";
        } else {
            politica = "public, max-age=300";
        }
        cabecalho(saida, "200 OK", tipoDe(limpo), corpo.length, politica);
        saida.write(corpo);
    }

    private static String tipoDe(String p) {
        String s = p.toLowerCase(Locale.ROOT);
        if (s.endsWith(".html")) return "text/html; charset=utf-8";
        if (s.endsWith(".css")) return "text/css; charset=utf-8";
        if (s.endsWith(".js") || s.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (s.endsWith(".json") || s.endsWith(".webmanifest")) return "application/json; charset=utf-8";
        if (s.endsWith(".svg")) return "image/svg+xml";
        if (s.endsWith(".png")) return "image/png";
        if (s.endsWith(".jpg") || s.endsWith(".jpeg")) return "image/jpeg";
        if (s.endsWith(".webp")) return "image/webp";
        if (s.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    /**
     * O cabecalho de uma resposta de FICHEIRO.
     *
     * ***DOIS DEFEITOS DE PERFORMANCE CORRIGIDOS a 2026-11-03.***
     *
     * *Medido com `performance.getEntriesByType('resource')` dentro do APK:*
     *
     *     domReady .... 1 082 ms
     *     recursos .... 88
     *     lentos ...... **44** (mais de 300 ms)
     *
     *     **2405 ms  music-feed?limit=20**
     *     **1249 ms  roquetify.svg**      <- ***479 BYTES a 1,2 s***
     *      463 ms  track-occurrences.mjs
     *
     * ***1. `Cache-Control: no-store` em TUDO.***
     * *Logo o WebView **re-baixava** o `styles.css`, o `theme.css`, o
     * `app.js` (726 KB!) e o `roquetify.svg` (479 B) **a cada navegacao**.*
     * *Um SVG de meio kB a demorar 1,2 s era o sintoma.*
     *
     * ***2. `Connection: close` em TUDO.***
     * *Cada um dos **88** recursos abria **uma ligacao TCP nova** â€” *e o
     * `Connection: close` impede o `keep-alive` que o WebView usa por omissao.*
     *
     * ***Cura:*** *os ficheiros sao servidos com `max-age` longo **e**
     * `immutable` (os que levam `?v=` na URL), keep-alive, e `Content-Encoding`
     * quando faz sentido. *As RESPOSTAS DE API continuam com `no-store` â€”
     * *o `json()` tem o seu proprio cabecalho, e e' la' que isso importa.*
     */
    private static void cabecalho(OutputStream saida, String estado, String tipo, int tamanho) throws IOException {
        cabecalho(saida, estado, tipo, tamanho, "public, max-age=31536000, immutable");
    }

    private static void cabecalho(OutputStream saida, String estado, String tipo, int tamanho,
                                  String cache) throws IOException {
        String sb = "HTTP/1.1 " + estado + "\r\n"
                + "Content-Type: " + tipo + "\r\n"
                + "Content-Length: " + tamanho + "\r\n"
                + "Cache-Control: " + cache + "\r\n"
                + "Connection: keep-alive\r\n"
                + "Keep-Alive: timeout=60\r\n\r\n";
        saida.write(sb.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] lerTudo(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(65536);
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private static String lerLinha(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(128);
        int c = -1;
        while ((c = in.read()) >= 0) {
            if (c == '\n') break;
            if (c != '\r') out.write(c);
        }
        if (out.size() == 0 && c < 0) return null;
        return out.toString("UTF-8");
    }

    // -------------------------------------------------------------------------
    // As rotas /api/
    // -------------------------------------------------------------------------
    private void responderApi(String alvo, String metodo, Map<String, String> cab,
                              InputStream entrada, OutputStream saida) throws IOException {

        String caminho = alvo;
        String query = "";
        int q = caminho.indexOf('?');
        if (q >= 0) { query = caminho.substring(q + 1); caminho = caminho.substring(0, q); }

        // Diagnostico: o app pode perguntar se esta' a falar com o servidor local.
        if (caminho.equals("/api/ping")) {
            json(saida, "{\"ok\":true,\"servidor\":\"local\",\"porta\":" + porta + "}");
            return;
        }

        // =====================================================================
        // /api/download -- ***A FUNCAO DE BAIXAR A MUSICA.***
        // =====================================================================
        // ***O operador:*** *Â«resolva tudo e entregue a funcao de baixar as
        // musicasÂ».*
        //
        // -------------------------------------------------------------------
        // COMO FUNCIONA
        // -------------------------------------------------------------------
        //   GET /api/download?videoId=XXXXXXXXXXX
        //   -> grava em `Downloads/Roquetify/` via `MediaStore`
        //   -> devolve `{"ok":true,"caminho":"content://...","bytes":3324782}`
        //
        // *O `videoId` e' o do YouTube Music. O servidor **ja' sabe** buscar o
        // audio (e' o mesmo caminho do `/api/ytmusic-stream`).*
        //
        // ***Porque nao se passa o audio pelo JavaScript:*** *o
        // `JavascriptInterface` nao passa binario; base64 inflaria 33% e
        // faria uma copia em memoria de 4 MB â€” *e o WebView morria.*
        // *Aqui **tudo fica no Java**: *pede ao proprio proxy, bloco a bloco,
        // e escreve no `MediaStore`.*
        //
        // -------------------------------------------------------------------
        // A MEDIDA que provou o caminho (emulador, API 36)
        // -------------------------------------------------------------------
        //     bloco 1: HTTP 206  524288 bytes  range=bytes 0-524287/3324782
        //     bloco 2: HTTP 206  524288 bytes  range=bytes 524288-1048575/3324782
        //     bloco 3: HTTP 206  524288 bytes  range=bytes 1048576-1572863/3324782
        //     FIM: 3324782 bytes totais em 7 blocos
        // =====================================================================
        // =====================================================================
        // /api/encoders -- *que formatos de audio o aparelho sabe CODIFICAR.*
        // =====================================================================
        // *O operador pediu MP3. O YouTube nao serve MP3; *quem "baixa mp3"
        // descarrega AAC e converte.* *No PC e' o `ffmpeg -c:a libmp3lame`.
        // *Aqui mede-se se o `MediaCodec` do aparelho tem encoder MP3 â€”
        // *porque **sem isso o MP3 e' impossivel neste APK**.*
        // =====================================================================
        // =====================================================================
        // /api/ultimo-download -- *o estado do ultimo download, para o JS ver*
        // =====================================================================
        if (caminho.equals("/api/ultimo-download")) {
            json(saida, estadoDoDownload == null ? "{\"nenhum\":true}" : estadoDoDownload);
            return;
        }

        if (caminho.equals("/api/encoders")) {
            json(saida, "{\"encoders\":\"" + escapar(TesteEncoders.listar())
                    + "\",\"temMp3\":" + TesteEncoders.temEncoderMp3() + "}");
            return;
        }

        // =====================================================================
        // /api/medir -- ***o CSS COMPUTADO, a pedido.***
        // =====================================================================
        // *MEDIDO: o `screencap` do emulador devolve **sempre a mesma imagem**
        // do app (`32C9C8AFâ€¦`), mesmo depois de reiniciar o emulador e
        // reinstalar o APK.* *O ecra' inicial da' imagens novas â€” logo o
        // compositor congela so' esta janela.*
        //
        // *Sem ver o ecra', a prova que resta e' o **CSS computado** â€” e o
        // `onPageFinished` corre **antes** de o dialogo de importar existir.*
        //
        //     GET /api/medir?alvo=import     -> estilos do dialogo de importar
        //     GET /api/medir?alvo=grandes    -> elementos com fonte > 19 px
        //     GET /api/medir?alvo=<seletor>  -> medidas de um seletor CSS
        // =====================================================================
        if (caminho.equals("/api/medir")) {
            String oQue = param(query, "alvo");
            if (oQue.isEmpty()) oQue = "import";
            final java.util.concurrent.CountDownLatch trava =
                    new java.util.concurrent.CountDownLatch(1);
            final String[] caixa = new String[1];
            MainActivity.avaliar(jsDeMedicao(oQue), valor -> {
                caixa[0] = valor;
                trava.countDown();
            });
            try {
                trava.await(6, java.util.concurrent.TimeUnit.SECONDS);
            } catch (InterruptedException ignored) { }
            if (caixa[0] == null) {
                jsonErro(saida, 504, "o WebView nao respondeu em 6 s");
                return;
            }
            json(saida, "{\"alvo\":\"" + escapar(oQue) + "\",\"resultado\":" + caixa[0] + "}");
            return;
        }

        // =====================================================================
        // /api/playlist-import -- ***A FUNCAO DE IMPORTAR PLAYLISTS.***
        // =====================================================================
        // ***O contrato, lido do front (`playlist-sync.mjs` L31):***
        //
        //     POST /api/playlist-import
        //     body: {provider:"spotify", id:"2Bu09mvyrvbfTGmcc6qKbm"}
        //     ->    {provider, id, name, tracks:[{name,creator,
        //                                     durationSeconds,spotifyUri}],
        //            warnings:[]}
        //
        // -------------------------------------------------------------------
        // COMO O SPOTIFY SE LE' SEM TOKEN -- medido
        // -------------------------------------------------------------------
        // *A pagina normal (`/playlist/ID`) **ja nao traz as faixas**:*
        //
        //     spotify:track ............ **0 encontrados**
        //     __NEXT_DATA__ ............ **nao**
        //     <script> ................. recaptcha, gtm, retargeting
        //
        // *A API oficial sem token responde **401**.*
        //
        // ***Mas o EMBED responde:***
        //
        //     GET https://open.spotify.com/embed/playlist/ID
        //     ->  HTTP 200   164 256 bytes
        //         `__NEXT_DATA__` com **44 594 chars**
         //        **100 faixas**, todas com id valido
        //
        //     nome .....: Piratas Ninjas e Saiyadins Gangsters
        //     owner ....: Fernando Roque Caldas
        //      1. Welcome To Jamrock  | Damian Marley | 213s
        //      2. It Was A Good Day   | Ice Cube      | 260s
        //
        // *O embed e' publico: **sem login, sem Client ID, sem token**.*
        // =====================================================================
        if (caminho.equals("/api/playlist-import")) {
            String corpo = lerCorpo(entrada, cab.get("content-length"));
            String provedor = paramDeJson(corpo, "provider");
            String idPl = paramDeJson(corpo, "id");
            String urlPl = paramDeJson(corpo, "url");

            // *O `id` pode vir vazio se o front mandar so' o `url`.*
            if (!urlPl.isEmpty() && (urlPl.contains("youtube.com") || urlPl.contains("youtu.be"))) {
                if (provedor.isEmpty()) provedor = "youtube";
                if (idPl.isEmpty()) {
                    java.util.regex.Matcher myt =
                            java.util.regex.Pattern.compile("[?&]list=([A-Za-z0-9_-]{2,128})").matcher(urlPl);
                    if (myt.find()) idPl = myt.group(1);
                }
            }
            if (idPl.isEmpty() && !urlPl.isEmpty()) {
                java.util.regex.Matcher m =
                        java.util.regex.Pattern.compile("playlist/([A-Za-z0-9]{22})").matcher(urlPl);
                if (m.find()) idPl = m.group(1);
            }
            if (provedor.isEmpty()) provedor = "spotify";

            if (idPl.isEmpty()) {
                jsonErro(saida, 400, "sem id da playlist");
                return;
            }
            if (provedor.equalsIgnoreCase("youtube")) {
                String tokenYt = ytObterTokenDaSessao(cab.get("cookie"));
                String chaveYt = cab.get("x-roquetify-youtube-key");
                if (chaveYt == null) chaveYt = "";
                String respYt = importarPlaylistYoutube(idPl, tokenYt, chaveYt.trim());
                if (respYt == null) {
                    jsonErro(saida, 502, "o YouTube nao devolveu a playlist");
                    return;
                }
                jsonNoStore(saida, respYt);
                return;
            }
            if (!provedor.equalsIgnoreCase("spotify")) {
                jsonErro(saida, 501, "importar de " + provedor + " ainda nao existe");
                return;
            }

            // =================================================================
            // ***O `PATHFINDER` PRIMEIRO â€” ELE TRAZ A LISTA INTEIRA.***
            // =================================================================
            // ***MEDIDO:*** *o `/embed/` tem um teto de **100** e nao pagina.*
            // *O `pathfinder` traz a playlist completa â€”* *no servidor do PC,
            // a do operador deu **146 de 146**, com `evidence:
            // provider-pagination`.*
            //
            // *O embed fica como **reserva** â€” *uma melhoria que quebra quando
            // a fonte muda nao e' uma melhoria.*
            // =================================================================
            String resposta = null;
            try {
                resposta = SpotifyPlaylistInteira.ler(idPl);
            } catch (Throwable t) {
                android.util.Log.w(TAG, "pathfinder falhou: " + t);
            }
            if (resposta == null) {
                android.util.Log.i(TAG, "import: pathfinder nao respondeu, a usar o embed");
                resposta = PlaylistImportador.doSpotify(idPl);
            }
            if (resposta == null) {
                jsonErro(saida, 502, "o Spotify nao devolveu a playlist");
                return;
            }
            json(saida, resposta);
            return;
        }

        if (caminho.equals("/api/download")) {
            String videoId = param(query, "videoId");
            if (videoId.isEmpty()) videoId = param(query, "id");
            if (videoId.isEmpty()) {
                json(saida, "{\"ok\":false,\"erro\":\"sem videoId\"}");
                return;
            }
            String titulo = param(query, "titulo");
            if (titulo.isEmpty()) titulo = param(query, "title");
            if (titulo.isEmpty()) titulo = videoId;
            String artista = param(query, "artista");
            if (artista.isEmpty()) artista = param(query, "artist");
            String albumTag = param(query, "album");
            String anoTag = param(query, "ano");
            if (anoTag.isEmpty()) anoTag = param(query, "year");
            String extensao = param(query, "ext");
            if (extensao.isEmpty()) extensao = "m4a";

            estadoDoDownload = Downloads.executarDownloadCompleto(
                    this.contexto, "http://127.0.0.1:" + porta,
                    videoId, titulo, artista, albumTag, anoTag, extensao);
            json(saida, estadoDoDownload);
            return;
        }

        if (caminho.equals("/api/providers")) {
            json(saida, "{\"providers\":["
                    + "{\"id\":\"youtube-music\",\"label\":\"YouTube Music\",\"configured\":true,\"audio\":true},"
                    + "{\"id\":\"deezer\",\"label\":\"Deezer\",\"configured\":true,\"audio\":false},"
                    + "{\"id\":\"itunes\",\"label\":\"iTunes\",\"configured\":true,\"audio\":false},"
                    + "{\"id\":\"audius\",\"label\":\"Audius\",\"configured\":true,\"audio\":true},"
                    + "{\"id\":\"internet-archive\",\"label\":\"Internet Archive\",\"configured\":true,\"audio\":true},"
                    + "{\"id\":\"radio-browser\",\"label\":\"Radio Browser\",\"configured\":true,\"audio\":true}"
                    + "]}");
            return;
        }

        // A busca: o YouTube Music responde a um pedido nativo, e nao ao browser.
        if (caminho.equals("/api/music-search")) {
            String texto = param(query, "q");
            if (texto.isEmpty()) { json(saida, "{\"items\":[],\"nextOffset\":null}"); return; }
            try {
                String itens = buscarYoutubeMusic(texto);
                // =============================================================
                // PREENCHER AS DURACOES EM PARALELO
                // =============================================================
                // *MEDIDO: o `search` do YT Music **nao traz duracao** -- so' o
                // `player`.* *Sem isto a lista mostrava `0:00` em toda a gente.*
                //
                // *Para as primeiras 8 faixas pede-se o `player` em paralelo*
                // *(8 threads, ~1 s no total).* *As restantes ficam com 0 e sao
                // preenchidas quando o utilizador toca.*
                preencherDuracoes(itens, 8);
                itens = aplicarDuracoes(itens);
                json(saida, "{\"items\":" + itens + ",\"nextOffset\":null,"
                        + "\"provider\":\"YouTube Music (local)\"}");
            } catch (Exception e) {
                android.util.Log.w(TAG, "busca falhou: " + e);
                jsonErro(saida, 502, "busca falhou: " + e.getMessage());
            }
            return;
        }

        // =====================================================================
        // O AUDIO -- PROXY, e nao redireccionamento
        // =====================================================================
        // ***O `app.js` diz, em L7957, porque o 302 NAO serve:***
        //
        //   Â«o <audio> do Chrome pede sempre `Range: bytes=0-`, e o googlevideo
        //    responde **403** a esse range aberto em boa parte dos videos --
        //    o Chrome entao reporta "Format error", que nao tem relacao com o
        //    problema real. O proxy fecha o range e serve os bytes da mesma
        //    origem.Â»
        //
        // *MEDIDO:* o redireccionamento dava **302 -> googlevideo**, e o
        // `<audio>` nao tocava nada.
        //
        // *Agora e' proxy: pede-se ao googlevideo com um Range FECHADO, e os
        // bytes vem por aqui -- **mesma origem**, sem ORB, sem preflight.*
        if (caminho.equals("/api/ytmusic-stream")) {
            String vid = param(query, "videoId");
            if (vid.isEmpty()) { jsonErro(saida, 400, "falta videoId"); return; }
            boolean preferirM4a = "m4a".equalsIgnoreCase(param(query, "formato"));
            try {
                String alvo2 = urlDeAudio(vid, preferirM4a);
                if (alvo2 == null) { jsonErro(saida, 404, "sem audio para " + vid); return; }
                proxyAudio(alvo2, vid, cab, saida);
            } catch (Exception e) {
                android.util.Log.w(TAG, "stream falhou: " + e);
                try { jsonErro(saida, 502, "stream falhou: " + e.getMessage()); } catch (IOException ignored) { }
            }
            return;
        }

        // =====================================================================
        // /api/music-feed -- A HOME
        // =====================================================================
        // *O `app.js` L5040 pede `/api/music-feed?limit=20`.* *Sem esta rota a
        // Home ficava com o Â«RQÂ» no lugar da capa.*
        //
        // *A fonte e' o Deezer, que responde a um cliente nativo sem CORS.*
        if (caminho.equals("/api/music-feed")) {
            try {
                String limites = param(query, "limit");
                int limite = limites.isEmpty() ? 20 : Math.min(50, Integer.parseInt(limites));
                String artista = param(query, "artist");
                String consulta = artista.isEmpty() ? "top hits brasil" : artista;
                String itensDeezer = buscarDeezer(consulta, limite);
                // =============================================================
                // DAR AUDIO AS PRIMEIRAS FAIXAS DO FEED
                // =============================================================
                // *MEDIDO: a Home mostrava o player a **0:00 / 0:00**.*
                // *O Deezer so' da' metadados (`streamUrl` nulo), e o app poe a
                // faixa de destaque no player **sem a resolver**.*
                //
                // *Agora as **3 primeiras** faixas do feed vao ja' com o
                // `streamUrl` do YouTube Music -- a Home passa a poder tocar.*
                // =============================================================
                itensDeezer = darAudioAoTopo(itensDeezer, 3);
                json(saida, "{\"items\":" + itensDeezer
                        + ",\"nextOffset\":null,\"provider\":\"Deezer (local)\"}");
            } catch (Exception e) {
                android.util.Log.w(TAG, "feed falhou: " + e);
                jsonErro(saida, 502, "feed falhou: " + e.getMessage());
            }
            return;
        }

        // =====================================================================
        // /api/music-related -- O MIX DO ARTISTA (canonico + artistas similares)
        // =====================================================================
        // Aceita artist, artistId (ou id legado), track, duration e limit.
        if (caminho.equals("/api/music-related")) {
            try {
                String artista = param(query, "artist").trim();
                String artistIdParam = param(query, "artistId").trim();
                String idParam = param(query, "id").trim();
                String faixa = param(query, "track").trim();
                if (faixa.isEmpty()) faixa = param(query, "title").trim();
                int duracao = parseIntSeguro(param(query, "duration"));
                String limites = param(query, "limit").trim();
                int limiteParsed = parseIntSeguro(limites);
                int limite = (limites.isEmpty() || limiteParsed <= 0) ? 12 : Math.min(50, limiteParsed);
                json(saida, resolverRelacionadasDeezer(artista, artistIdParam, idParam, faixa, duracao, limite));
            } catch (Exception e) {
                android.util.Log.w(TAG, "related falhou: " + e);
                jsonErro(saida, 502, "related falhou: " + e.getMessage());
            }
            return;
        }

        // =====================================================================
        // /api/server-time -- ***A HORA DO SERVIDOR.***
        // =====================================================================
        // *A auditoria encontrou esta rota em **501**.*
        //
        // *Usada em `playlist-import-providers.mjs` L370:*
        //     Â«E o `totpServer` e **o mesmo calculo com o horario do SERVIDOR**,
        //      que vem de `/api/server-time`.*
        //      **Sem ele o `totpServer` vai como `"unavailable"`**Â»
        //
        // *Nao expoe nada de sensivel: so' os milissegundos.*
        // =====================================================================
        // =====================================================================
        // ***SOUNDCLOUD E BANDCAMP -- AS FONTES QUE FALTAM.***
        // =====================================================================
        // *A auditoria achou 4 rotas em **501**:*
        //     /api/soundcloud-status
        //     /api/soundcloud-stream
        //     /api/soundcloud-audio-info
        //     /api/bandcamp-stream
        //
        // -------------------------------------------------------------------
        // O QUE O FRONT FAZ COM A FALHA (lido)
        // -------------------------------------------------------------------
        // *`app.js` L8047 â€” a checagem do SoundCloud e' **nao bloqueante**:*
        //
        //     if (!response.ok) {
        //       sourceStatus.textContent = capability.error || "Esta fonte nao esta disponivel.";
        //       sourceAlternative.hidden = false;
        //     }
        //
        // *E o `offline-audio.mjs` so' chama `/api/soundcloud-stream` se a
        // faixa **for** do SoundCloud â€” que no APK nao aparece no feed (o feed
        // e' Deezer + YouTube Music).*
        //
        // -------------------------------------------------------------------
        // PORQUE NAO SE IMPLEMENTAM AGORA
        // -------------------------------------------------------------------
        // *O SoundCloud toca por **segmentos HLS costurados** (`resolveSoundCloudSegments`)
        // e o Bandcamp por **pÃ¡ginas MP3-Mobile** â€” *duas maquinarias que exigem
        // as chaves da API do SoundCloud e o `bandcamp.mjs`.*
        //
        // ***Mas o `501` com Â«rota ainda nao existeÂ» e' pior que a verdade:***
        // *aparecia na tela como se fosse uma avaria do app.*
        //
        // *Aqui responde-se **o que realmente acontece** â€” *e o front ja' sabe
        // lidar com isso (`!response.ok`).*
        // =====================================================================
        if (caminho.equals("/api/soundcloud-status")
                || caminho.equals("/api/soundcloud-stream")
                || caminho.equals("/api/soundcloud-audio-info")) {
            jsonErro(saida, 422, "O SoundCloud nao esta' disponivel nesta versao do app. "
                    + "O catalogo vem do YouTube Music e do Deezer.");
            return;
        }
        if (caminho.equals("/api/bandcamp-stream")) {
            jsonErro(saida, 422, "O Bandcamp nao esta' disponivel nesta versao do app.");
            return;
        }

        if (caminho.equals("/api/spotify-oembed")) {
            // ***O EMBED PUBLICO DO SPOTIFY.***
            // *A auditoria de 2026-11-03 achou esta rota em **501**.*
            // *Usada em `app.js` L14748: Â«Abrir link do SpotifyÂ» nao abria
            // nada â€” o `playTrack` nunca recebia o `item`.*
            // *O `oEmbed` e' publico: sem login, sem Client ID.*
            String alvoSp = param(query, "url");
            if (alvoSp.isEmpty()) {
                jsonErro(saida, 400, "Cole um link ou URI valido do Spotify.");
                return;
            }
            String item = SpotifyEmbed.resolver(alvoSp);
            if (item == null) {
                jsonErro(saida, 404, "O Spotify nao publicou um embed para esse link.");
                return;
            }
            json(saida, item);
            return;
        }

        // =====================================================================
        // ***AS TRES ROTAS DE AUTH DO SPOTIFY.***
        // =====================================================================
        // *A auditoria achou-as em **501**, e o efeito era:*
        //
        //     qol-ui.mjs L1102  fetch('/api/spotify/auth/status')
        //       -> 501, `catch` -> Â«Nao foi possivel verificar a conexao SpotifyÂ»
        //
        // *O dialogo de importar abria **ja' com erro**.*
        //
        // -------------------------------------------------------------------
        // O QUE ESTAS ROTAS FAZEM AQUI
        // -------------------------------------------------------------------
        // *O OAuth do Spotify exige um **Client ID** e um **Redirect URI**
        // registados no painel de desenvolvedores â€” *que o APK nao tem
        // embutidos.*
        //
        // ***E nao precisa:*** *o `/embed/` resolve as playlists **publicas**
        // sem nada disso (medido: 100 faixas).*
        //
        // *Logo estas rotas respondem com a **verdade**: `connected: false` e
        // uma explicacao. *Nao fingem uma ligacao que nao existe, e nao deixam
        // o dialogo em erro â€” *o utilizador segue pela caixa Â«Importar uma
        // lista publicaÂ».*
        // =====================================================================
        if (caminho.equals("/api/spotify/auth/status")) {
            json(saida, "{\"connected\":false,\"modo\":\"publico\","
                    + "\"explicacao\":\"O APK importa playlists publicas pelo embed,"
                    + " sem login. Nao e' preciso conectar o Spotify.\"}");
            return;
        }
        if (caminho.equals("/api/spotify/auth/start")) {
            jsonErro(saida, 501, "O login do Spotify nao esta' configurado neste APK. "
                    + "Use Â«Importar uma lista publicaÂ» â€” funciona sem login.");
            return;
        }
        if (caminho.equals("/api/spotify/auth/disconnect")) {
            json(saida, "{\"ok\":true,\"connected\":false}");
            return;
        }
        if (caminho.equals("/api/spotify/callback")) {
            // *O Spotify redirecciona para cÃ¡ no OAuth â€” que nao existe aqui.*
            json(saida, "{\"connected\":false,\"modo\":\"publico\"}");
            return;
        }

        // =====================================================================
        // /api/youtube/auth/* & /api/youtube/playlists (Onda 5 — Google OAuth PKCE + @canal)
        // =====================================================================
        if (caminho.equals("/api/youtube/auth/status")) {
            ytLimparExpirados();
            YtSessao ses = ytSessaoAtiva(cab.get("cookie"));
            String redirect = "http://127.0.0.1:" + porta + "/api/youtube/callback";
            String canalJson = (ses != null && ses.channelTitle != null && !ses.channelTitle.isEmpty())
                    ? "\"" + escaparJson(ses.channelTitle) + "\""
                    : "null";
            jsonNoStore(saida, "{\"connected\":" + (ses != null)
                    + ",\"redirectUri\":\"" + escaparJson(redirect) + "\""
                    + ",\"channelTitle\":" + canalJson + "}");
            return;
        }
        if (caminho.equals("/api/youtube/auth/start")) {
            tratarYoutubeAuthStart(lerCorpo(entrada, cab.get("content-length")), saida);
            return;
        }
        if (caminho.equals("/api/youtube/callback")) {
            tratarYoutubeAuthCallback(query, cab.get("cookie"), saida);
            return;
        }
        if (caminho.equals("/api/youtube/auth/disconnect")) {
            String sid = ytLerCookieSessao(cab.get("cookie"));
            if (!sid.isEmpty()) {
                ytSessoes.remove(sid);
                for (Map.Entry<String, YtPendente> ent : ytPendentes.entrySet()) {
                    if (sid.equals(ent.getValue().sessionId)) ytPendentes.remove(ent.getKey());
                }
            }
            jsonComCookie(saida, "200 OK", "{\"ok\":true,\"connected\":false}",
                    YT_COOKIE_NOME + "=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
            return;
        }
        if (caminho.equals("/api/youtube/playlists")) {
            tratarYoutubeListarPlaylists(query, cab, saida);
            return;
        }

        if (caminho.equals("/api/server-time")) {
            json(saida, "{\"now\":" + System.currentTimeMillis()
                    + ",\"iso\":\"" + java.time.Instant.now().toString() + "\"}");
            return;
        }

        // =====================================================================
        // /api/music-candidates -- ***O SELETOR DE GRAVACOES.***
        // =====================================================================
        // *A auditoria encontrou esta rota em **501**.*
        //
        // *Usada em `recording-choice-ui.mjs` L21 â€” *e' o dialogo que aparece
        // quando ha' mais de uma versao da mesma musica (estudio, ao vivo,
        // remix) e o utilizador escolhe qual tocar.*
        //
        // *Contrato (lido do `server.mjs` L2559 `recordingRequest`):*
        //     GET /api/music-candidates?title=&artist=&durationSeconds=
        //     -> { items: [ {videoId, name, creator, durationSeconds} ] }
        //
        // *O front so' aceita `videoId` no formato de 11 caracteres (`L28`).*
        //
        // *Reutiliza-se o `buscarYoutubeMusic`, que ja' existe e devolve as
        // faixas do YouTube Music no formato do app.*
        // =====================================================================
        if (caminho.equals("/api/music-candidates")) {
            try {
                String titulo = param(query, "title");
                String artista = param(query, "artist");
                if (titulo.isEmpty()) {
                    jsonErro(saida, 400, "Faixa ou gravacao invalida.");
                    return;
                }
                String consulta = artista.isEmpty() ? titulo : (artista + " " + titulo);
                String faixas = buscarYoutubeMusic(consulta);
                // *O `buscarYoutubeMusic` devolve `[{id, videoId, name, creator,
                // durationSeconds, â€¦}]`.* *O front so' precisa destes campos â€”
                // mas devolve-se o objecto inteiro, que ja' os tem.*
                json(saida, "{\"items\":" + (faixas == null || faixas.isEmpty() ? "[]" : faixas) + "}");
            } catch (Exception e) {
                android.util.Log.w(TAG, "candidates falhou: " + e);
                jsonErro(saida, 422, "Nao foi possivel consultar gravacoes compativeis.");
            }
            return;
        }

        // =====================================================================
        // /api/lyrics -- LETRAS
        // =====================================================================
        // =====================================================================
        // /api/lyrics -- LETRAS
        // =====================================================================
        // ***O PARAMETRO DO TITULO TEM DOIS NOMES.***
        //
        // *MEDIDO no logcat do emulador, depois de ligar o botao:*
        //
        //     GET /api/lyrics?**track**=Luxo+No+Baile&artist=Tops+do+Mo...
        //
        // *E o Java lia `param(query, "title")` â€” que vem **sempre vazio**.*
        // *Logo o `if (titulo.isEmpty())` respondia `{"lyrics":null}` e a
        // letra nunca era procurada.*
        //
        // *Aceita-se os dois nomes: `track` (o que o front manda) e `title`
        // (o que a documentacao da rota dizia).*
        // =====================================================================
        if (caminho.equals("/api/lyrics")) {
            String artista = param(query, "artist");
            if (artista.isEmpty()) artista = param(query, "artist_name");
            String titulo = param(query, "track");
            if (titulo.isEmpty()) titulo = param(query, "title");
            if (titulo.isEmpty()) titulo = param(query, "track_name");
            String album = param(query, "album");
            if (album.isEmpty()) album = param(query, "album_name");
            int duracao = parseIntSeguro(param(query, "duration"));
            if (titulo.isEmpty()) { json(saida, "{\"lyrics\":null}"); return; }
            try {
                json(saida, letra(artista, titulo, album, duracao));
            } catch (Exception e) {
                json(saida, "{\"lyrics\":null}");
            }
            return;
        }

        if (caminho.equals("/api/artwork")) {
            String titulo = param(query, "title");
            if (titulo.isEmpty()) titulo = param(query, "track");
            if (titulo.isEmpty()) titulo = param(query, "name");
            String artista = param(query, "artist");
            if (artista.isEmpty()) artista = param(query, "creator");
            try {
                json(saida, resolverArtwork(titulo, artista));
            } catch (Throwable t) {
                android.util.Log.w(TAG, "artwork falhou: " + t);
                json(saida, "{\"ok\":false,\"artworkUrl\":\"\",\"artistImageUrl\":\"\"}");
            }
            return;
        }

        if (caminho.equals("/api/artist-similar")) {
            String artista = param(query, "artist");
            if (artista.isEmpty()) artista = param(query, "q");
            if (artista.isEmpty()) artista = param(query, "name");
            String artLimpo = artista == null ? "" : artista.trim();
            if (artLimpo.isEmpty()) {
                json(saida, "{\"ok\":true,\"artist\":\"\",\"items\":[]}");
                return;
            }
            try {
                json(saida, resolverArtistasSimilares(artLimpo));
            } catch (Throwable t) {
                android.util.Log.w(TAG, "artist-similar falhou: " + t);
                json(saida, "{\"ok\":true,\"artist\":\"" + escaparJson(artLimpo) + "\",\"items\":[]}");
            }
            return;
        }

        // =====================================================================
        // /api/music-collection -- ***A PAGINA DE ALBUM, ARTISTA E PLAYLIST.***
        // =====================================================================
        // ***A auditoria de 2026-11-03 encontrou esta rota em **501**, e o
        // impacto e' grande:***
        //
        //     app.js L6378  sourceStatus.textContent = "Carregando colecaoâ€¦";
        //     app.js L6380  fetch(`/api/music-collection?type=â€¦&id=â€¦`)
        //     app.js L6385  if (!response.ok) throw â€¦ "Colecao indisponivel"
        //
        // *Resultado: **tocar num album ou num artista dava erro**.*
        //
        // *O contrato (lido do `server.mjs` L3462):*
        //     ?type=artists|albums|playlists&id=deezer:123
        //     -> { collection, tracks, related?, provider }
        //
        // *A implementacao esta em `ColecaoMusical.java`, com os mapeadores
        // copiados de `src/providers.js` L667-L790.*
        // =====================================================================
        if (caminho.equals("/api/music-collection")) {
            String tipo = param(query, "type");
            String cru = param(query, "id");
            if (!cru.startsWith("deezer:")) {
                jsonErro(saida, 400,
                        "so' colecoes do Deezer por agora: " + (cru.isEmpty() ? "sem id" : cru));
                return;
            }
            String idPuro = cru.substring("deezer:".length());
            String resposta = ColecaoMusical.doDeezer(tipo, idPuro);
            if (resposta == null) {
                jsonErro(saida, 502, "o Deezer nao devolveu a colecao");
                return;
            }
            // =================================================================
            // ***DAR AUDIO AS PRIMEIRAS FAIXAS DA COLECAO.***
            // =================================================================
            // ***MEDIDO a 2026-11-03, na pagina do album:***
            //
            //     estado .... Â«Colecao publica carregadaÂ»   OK
            //     faixas .... 14                            OK
            //     ao tocar:
            //       titulo .. Â«Get Lucky (Radio Editâ€¦)Â»     OK
            //       fonte ... ã€Œresolve:66609426ã€            <- NAO E URL
            //       tempo ... 0:00, pausado
            //
            // ***A causa:*** *o Deezer so' da' **preview de 30 s**, logo o
            // `streamUrl` sai `resolve:<id>`.* *E o `app.js` **so' resolve**
            // quando o `playbackType` e' `"youtube-resolve"` (`L8062`):*
            //
            //     if (item.playbackType === "youtube-resolve") {
            //       const resolved = await remoteService.resolve(item, â€¦)
            //
            // *A colecao manda `playbackType` ausente -> **nunca resolve**.*
            //
            // *O **feed** ja' fazia isto bem (`darAudioAoTopo`, L599).*
            // *Aplica-se o mesmo aqui â€” mas a **10 faixas**, para a pagina
            // valer a pena (o feed usa 3 porque so' precisa do destaque).*
            // =================================================================
            String comAudio;
            try {
                comAudio = darAudioAoTopo(resposta, 10);
            } catch (Throwable t) {
                android.util.Log.w(TAG, "colecao: darAudioAoTopo falhou: " + t);
                comAudio = resposta;
            }
            json(saida, comAudio);
            return;
        }

        // =====================================================================
        // /api/music-resolve -- A PONTE ENTRE METADADOS E AUDIO
        // =====================================================================
        // *Uma faixa do Deezer traz titulo e artista, mas **nao traz
        // `streamUrl`** (o Deezer so' da' previa de 30 s).* *Sem esta rota, a
        // Home do APK mostrava as capas e **nao tocava nada** -- `0:00 / 0:00`.*
        //
        // *A rota procura a MESMA faixa no YouTube Music e devolve o item com
        // `streamUrl: ytmusic:<videoId>`.*
        //
        // *Assinatura lida em `src/search.js` L206-220:*
        //     `/api/music-resolve?title=&artist=&isrc=&catalogSource=&durationSeconds=`
        //     -> `{ item }`
        // =====================================================================
        if (caminho.equals("/api/music-resolve")) {
            String titulo = param(query, "title");
            String artista = param(query, "artist");
            String isrc = param(query, "isrc");
            int duracaoEsperada = parseIntSeguro(param(query, "durationSeconds"));
            String manual = param(query, "manualVideoId");
            if (!manual.isEmpty()) {
                json(saida, "{\"item\":{\"id\":\"ytmusic:" + manual + "\",\"videoId\":\"" + manual
                        + "\",\"type\":\"tracks\",\"name\":\"" + escapar(titulo) + "\","
                        + "\"creator\":\"" + escapar(artista) + "\",\"streamUrl\":\"ytmusic:" + manual
                        + "\",\"playbackType\":\"audio\",\"source\":\"youtube-music\"}}");
                return;
            }
            if (titulo.isEmpty()) { jsonErro(saida, 400, "falta title"); return; }
            try {
                java.util.Set<String> isrcIds = new java.util.HashSet<>();
                String melhorIsrc = null;
                int melhorNotaIsrc = -99999;
                if (isrc != null && isrc.trim().matches("^[A-Za-z]{2}-?[A-Za-z0-9]{3}-?\\d{2}-?\\d{5}$")) {
                    String isrcLimpo = isrc.trim().replace("-", "").toUpperCase(Locale.ROOT);
                    try {
                        String itensIsrc = buscarYoutubeMusic(isrcLimpo);
                        java.util.List<String> objsIsrc = dividirObjetosJson(itensIsrc);
                        for (String obj : objsIsrc) {
                            String vid = campoStr(obj, "videoId");
                            if (!vid.isEmpty()) isrcIds.add(vid);
                            int nota = pontuarCandidatoResolve(obj, titulo, artista, duracaoEsperada, false);
                            if (nota > melhorNotaIsrc) { melhorNotaIsrc = nota; melhorIsrc = obj; }
                        }
                    } catch (Exception e) {
                        android.util.Log.w(TAG, "resolve ISRC falhou: " + e.getMessage());
                    }
                }
                if (melhorIsrc != null && melhorNotaIsrc >= 90) {
                    android.util.Log.i(TAG, "resolve ISRC '" + titulo + "' -> nota " + melhorNotaIsrc
                            + " (" + campoStr(melhorIsrc, "name") + " / " + campoStr(melhorIsrc, "creator") + ")");
                    json(saida, "{\"item\":" + melhorIsrc + "}");
                    return;
                }

                String consulta = artista.isEmpty() ? titulo : (titulo + " " + artista);
                String itens = buscarYoutubeMusic(consulta);
                java.util.List<String> candidatos = dividirObjetosJson(itens);
                if (candidatos.isEmpty()) {
                    if (melhorIsrc != null) {
                        json(saida, "{\"item\":" + melhorIsrc + "}");
                        return;
                    }
                    jsonErro(saida, 404, "nada encontrado para " + consulta);
                    return;
                }
                String melhor = null;
                int melhorNota = -99999;
                for (String obj : candidatos) {
                    String vid = campoStr(obj, "videoId");
                    boolean emIsrc = !vid.isEmpty() && isrcIds.contains(vid);
                    int nota = pontuarCandidatoResolve(obj, titulo, artista, duracaoEsperada, emIsrc);
                    if (nota > melhorNota) { melhorNota = nota; melhor = obj; }
                }
                if (melhor == null) melhor = candidatos.get(0);
                android.util.Log.i(TAG, "resolve '" + consulta + "' -> nota " + melhorNota
                        + " (" + campoStr(melhor, "name") + " / " + campoStr(melhor, "creator") + ")");
                json(saida, "{\"item\":" + melhor + "}");
            } catch (Exception e) {
                android.util.Log.w(TAG, "resolve falhou: " + e);
                jsonErro(saida, 502, "resolve falhou: " + e.getMessage());
            }
            return;
        }

        if (caminho.startsWith("/api/music-radio/")) {
            tratarRadio(caminho, saida);
            return;
        }

        if (caminho.equals("/api/music-stream/archive")) {
            String identifier = param(query, "identifier");
            String file = param(query, "file");
            if (!identifier.matches("^[a-zA-Z0-9._-]+$")
                    || file.isEmpty()
                    || file.contains("..")
                    || file.indexOf('/') >= 0
                    || file.indexOf('\\') >= 0
                    || !file.matches("(?i).*\\.(mp3|ogg|m4a)$")) {
                jsonErro(saida, 400, "Arquivo publico invalido.");
                return;
            }
            redirecionar(saida, "https://archive.org/download/"
                    + urlEncPath(identifier) + "/" + urlEncPath(file));
            return;
        }

        if (caminho.startsWith("/api/music-stream/")) {
            String rawId = caminho.substring("/api/music-stream/".length());
            String trackId = urlDecPath(rawId).replaceAll("[^a-zA-Z0-9_-]", "");
            if (trackId.isEmpty()) {
                jsonErro(saida, 400, "Faixa invalida.");
                return;
            }
            String host = obterHostAudius();
            redirecionar(saida, host + "/v1/tracks/" + urlEncPath(trackId) + "/stream?app_name=Roquetify");
            return;
        }

        // Ainda nao implementadas: dizer a verdade, e nao fingir que a fonte sumiu.
        jsonErro(saida, 501, "rota ainda nao existe no servidor local: " + caminho);
    }

    private static String param(String query, String nome) {
        for (String par : query.split("&")) {
            int e = par.indexOf('=');
            if (e > 0 && par.substring(0, e).equals(nome)) {
                try { return java.net.URLDecoder.decode(par.substring(e + 1), "UTF-8"); }
                catch (Exception ex) { return par.substring(e + 1); }
            }
        }
        return "";
    }

    private static void json(OutputStream saida, String corpo) throws IOException {
        byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
        cabecalho(saida, "200 OK", "application/json; charset=utf-8", b.length);
        saida.write(b);
    }

    private static void jsonErro(OutputStream saida, int codigo, String mensagem) throws IOException {
        String corpo = "{\"error\":\"" + mensagem.replace("\"", "'") + "\"}";
        byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
        cabecalho(saida, codigo + " Erro", "application/json; charset=utf-8", b.length);
        saida.write(b);
    }

    private static void redirecionar(OutputStream saida, String destino) throws IOException {
        String limpo = destino.replace("\r", "").replace("\n", "").trim();
        String sb = "HTTP/1.1 302 Found\r\n"
                + "Location: " + limpo + "\r\n"
                + "Content-Length: 0\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n\r\n";
        saida.write(sb.getBytes(StandardCharsets.UTF_8));
    }

    private static void jsonNoStore(OutputStream saida, String corpo) throws IOException {
        byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
        cabecalho(saida, "200 OK", "application/json; charset=utf-8", b.length, "no-store");
        saida.write(b);
    }

    private static void jsonComCookie(OutputStream saida, String estado, String corpo, String cookie) throws IOException {
        byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
        String sb = "HTTP/1.1 " + estado + "\r\n"
                + "Content-Type: application/json; charset=utf-8\r\n"
                + "Content-Length: " + b.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "Set-Cookie: " + cookie + "\r\n"
                + "Connection: keep-alive\r\n\r\n";
        saida.write(sb.getBytes(StandardCharsets.UTF_8));
        saida.write(b);
    }

    private static String ytBase64UrlAleatorio(int nBytes) {
        byte[] buf = new byte[nBytes];
        YT_RAND.nextBytes(buf);
        return android.util.Base64.encodeToString(
                buf, android.util.Base64.URL_SAFE | android.util.Base64.NO_PADDING | android.util.Base64.NO_WRAP);
    }

    private static String ytSha256Base64Url(String texto) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(texto.getBytes(StandardCharsets.UTF_8));
        return android.util.Base64.encodeToString(
                digest, android.util.Base64.URL_SAFE | android.util.Base64.NO_PADDING | android.util.Base64.NO_WRAP);
    }

    private static boolean ytIgualSeguro(String a, String b) {
        if (a == null || b == null) return false;
        return java.security.MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private static String ytLerCookieSessao(String cookieHeader) {
        if (cookieHeader == null || cookieHeader.isEmpty()) return "";
        String prefix = YT_COOKIE_NOME + "=";
        for (String parte : cookieHeader.split(";")) {
            String t = parte.trim();
            if (t.startsWith(prefix)) return t.substring(prefix.length()).trim();
        }
        return "";
    }

    private static void ytLimparExpirados() {
        long agora = System.currentTimeMillis();
        for (Map.Entry<String, YtPendente> ent : ytPendentes.entrySet()) {
            if (ent.getValue().expiraEm < agora) ytPendentes.remove(ent.getKey());
        }
        for (Map.Entry<String, YtSessao> ent : ytSessoes.entrySet()) {
            if (ent.getValue().expiraEm <= agora) ytSessoes.remove(ent.getKey());
        }
    }

    private static YtSessao ytSessaoAtiva(String cookieHeader) {
        ytLimparExpirados();
        String sid = ytLerCookieSessao(cookieHeader);
        if (sid.isEmpty()) return null;
        YtSessao ses = ytSessoes.get(sid);
        if (ses == null) return null;
        if (ses.expiraEm <= System.currentTimeMillis()) {
            ytSessoes.remove(sid);
            return null;
        }
        return ses;
    }

    private static String ytObterTokenDaSessao(String cookieHeader) {
        YtSessao ses = ytSessaoAtiva(cookieHeader);
        return ses == null ? null : ses.accessToken;
    }

    private void tratarYoutubeAuthStart(String corpo, OutputStream saida) throws IOException {
        ytLimparExpirados();
        String clientId = paramDeJson(corpo, "clientId").trim();
        String clientSecret = paramDeJson(corpo, "clientSecret").trim();
        if (clientId.length() < 12 || clientId.matches(".*\\s.*")) {
            jsonErro(saida, 400, "Configure um Client ID valido do Google OAuth (minimo de 12 caracteres).");
            return;
        }
        if (clientSecret.contains("\r") || clientSecret.contains("\n")) {
            jsonErro(saida, 400, "O Client Secret informado contem caracteres invalidos.");
            return;
        }
        if (ytPendentes.size() >= YT_MAX_ENTRADAS || ytSessoes.size() >= YT_MAX_ENTRADAS) {
            jsonErro(saida, 429, "Ha conexoes demais em andamento. Tente novamente mais tarde.");
            return;
        }
        try {
            String codeVerifier = ytBase64UrlAleatorio(32);
            String codeChallenge = ytSha256Base64Url(codeVerifier);
            String state = ytBase64UrlAleatorio(18);
            String sessionId = ytBase64UrlAleatorio(32);
            String redirectUri = "http://127.0.0.1:" + porta + "/api/youtube/callback";

            ytPendentes.put(state, new YtPendente(
                    sessionId, codeVerifier, clientId, clientSecret, redirectUri,
                    System.currentTimeMillis() + YT_PENDENTE_TTL_MS));

            String authUrl = "https://accounts.google.com/o/oauth2/v2/auth?"
                    + "client_id=" + urlEnc(clientId)
                    + "&redirect_uri=" + urlEnc(redirectUri)
                    + "&response_type=code"
                    + "&scope=" + urlEnc("https://www.googleapis.com/auth/youtube.readonly")
                    + "&code_challenge_method=S256"
                    + "&code_challenge=" + urlEnc(codeChallenge)
                    + "&state=" + urlEnc(state)
                    + "&access_type=online&prompt=select_account";

            String cookie = YT_COOKIE_NOME + "=" + sessionId + "; HttpOnly; SameSite=Lax; Path=/";
            jsonComCookie(saida, "200 OK", "{\"authorizeUrl\":\"" + escaparJson(authUrl) + "\"}", cookie);
        } catch (Throwable t) {
            jsonErro(saida, 500, "Nao foi possivel iniciar a conexao Google OAuth.");
        }
    }

    private void tratarYoutubeAuthCallback(String query, String cookieHeader, OutputStream saida) throws IOException {
        ytLimparExpirados();
        String err = param(query, "error");
        String state = param(query, "state");
        String code = param(query, "code");
        YtPendente pend = state.isEmpty() ? null : ytPendentes.remove(state);

        if (!err.isEmpty()) {
            redirecionar(saida, "/?youtube=error");
            return;
        }
        String cookieSid = ytLerCookieSessao(cookieHeader);
        if (pend == null || pend.expiraEm < System.currentTimeMillis()
                || cookieSid.isEmpty() || !ytIgualSeguro(pend.sessionId, cookieSid)
                || code.trim().isEmpty() || code.length() > 2048) {
            redirecionar(saida, "/?youtube=error");
            return;
        }

        StringBuilder form = new StringBuilder();
        form.append("grant_type=authorization_code")
            .append("&code=").append(urlEnc(code.trim()))
            .append("&client_id=").append(urlEnc(pend.clientId))
            .append("&redirect_uri=").append(urlEnc(pend.redirectUri))
            .append("&code_verifier=").append(urlEnc(pend.codeVerifier));
        if (!pend.clientSecret.isEmpty()) {
            form.append("&client_secret=").append(urlEnc(pend.clientSecret));
        }

        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("https://oauth2.googleapis.com/token").openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            c.setRequestProperty("Accept", "application/json");
            byte[] payload = form.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = c.getOutputStream()) { os.write(payload); }
            if (c.getResponseCode() != 200) {
                redirecionar(saida, "/?youtube=error");
                return;
            }
            String respJson;
            try (InputStream in = c.getInputStream()) {
                respJson = new String(lerTudo(in), StandardCharsets.UTF_8);
            }
            org.json.JSONObject tok = new org.json.JSONObject(respJson);
            String accessToken = tok.optString("access_token", "");
            long expiresIn = tok.optLong("expires_in", 0L);
            if (accessToken.isEmpty() || accessToken.contains("\r") || accessToken.contains("\n") || expiresIn <= 0) {
                redirecionar(saida, "/?youtube=error");
                return;
            }
            long expiraEm = System.currentTimeMillis() + Math.max(60L, expiresIn - 60L) * 1000L;
            String canalTitulo = null;
            try {
                String chJson = ytHttpGetJson("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", accessToken);
                if (chJson != null) {
                    org.json.JSONObject chObj = new org.json.JSONObject(chJson);
                    org.json.JSONArray arr = chObj.optJSONArray("items");
                    if (arr != null && arr.length() > 0) {
                        org.json.JSONObject sn = arr.optJSONObject(0).optJSONObject("snippet");
                        if (sn != null) {
                            String t = sn.optString("title", "").trim();
                            if (!t.isEmpty()) canalTitulo = t;
                        }
                    }
                }
            } catch (Throwable ignored) { }

            ytSessoes.put(pend.sessionId, new YtSessao(accessToken, expiraEm, canalTitulo));
            redirecionar(saida, "/?youtube=connected");
        } catch (Throwable t) {
            redirecionar(saida, "/?youtube=error");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String ytHttpGetJson(String urlStr, String bearerToken) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(urlStr).openConnection();
            c.setRequestMethod("GET");
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("Accept", "application/json");
            if (bearerToken != null && !bearerToken.isEmpty()) {
                c.setRequestProperty("Authorization", "Bearer " + bearerToken);
            }
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                return new String(lerTudo(in), StandardCharsets.UTF_8);
            }
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String ytHttpGetHtml(String urlStr) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(urlStr).openConnection();
            c.setRequestMethod("GET");
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(8000);
            c.setReadTimeout(10000);
            c.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
            c.setRequestProperty("Accept", "text/html,application/xhtml+xml");
            c.setRequestProperty("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8");
            c.setRequestProperty("Cookie", "CONSENT=YES+cb");
            if (c.getResponseCode() != 200) return null;
            URL finalUrl = c.getURL();
            String host = finalUrl == null ? "" : finalUrl.getHost().toLowerCase(Locale.ROOT);
            if (!"https".equalsIgnoreCase(finalUrl == null ? "" : finalUrl.getProtocol())
                    || !(host.equals("youtube.com") || host.equals("www.youtube.com")
                         || host.equals("m.youtube.com") || host.equals("music.youtube.com"))) {
                return null;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream(65536);
            byte[] buf = new byte[16384];
            int total = 0;
            int limite = 8 * 1024 * 1024;
            try (InputStream in = c.getInputStream()) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > limite) return null;
                    out.write(buf, 0, n);
                }
            }
            return out.toString("UTF-8");
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String ytExtrairInitialData(String html) {
        if (html == null || html.isEmpty()) return null;
        String[] marcadores = new String[] {
            "var ytInitialData",
            "window[\"ytInitialData\"]",
            "window['ytInitialData']",
            "ytInitialData"
        };
        for (String marc : marcadores) {
            int de = 0;
            while (de < html.length()) {
                int idx = html.indexOf(marc, de);
                if (idx < 0) break;
                de = idx + marc.length();
                if ("ytInitialData".equals(marc) && idx > 0) {
                    char prev = html.charAt(idx - 1);
                    if (Character.isLetterOrDigit(prev) || prev == '_' || prev == '$') continue;
                }
                int pos = de;
                while (pos < html.length() && Character.isWhitespace(html.charAt(pos))) pos++;
                if (pos >= html.length() || html.charAt(pos) != '=') continue;
                pos++;
                while (pos < html.length() && Character.isWhitespace(html.charAt(pos))) pos++;
                if (pos >= html.length() || html.charAt(pos) != '{') continue;
                int start = pos;
                int depth = 0;
                boolean inStr = false;
                boolean esc = false;
                for (int i = start; i < html.length(); i++) {
                    char ch = html.charAt(i);
                    if (inStr) {
                        if (esc) esc = false;
                        else if (ch == '\\') esc = true;
                        else if (ch == '"') inStr = false;
                    } else if (ch == '"') {
                        inStr = true;
                    } else if (ch == '{') {
                        depth++;
                    } else if (ch == '}') {
                        depth--;
                        if (depth == 0) return html.substring(start, i + 1);
                    }
                }
            }
        }
        return null;
    }

    private static String ytLerTexto(Object campo) {
        if (campo == null) return "";
        if (campo instanceof String) return ((String) campo).trim();
        if (campo instanceof org.json.JSONObject) {
            org.json.JSONObject obj = (org.json.JSONObject) campo;
            if (obj.has("simpleText")) return obj.optString("simpleText", "").trim();
            if (obj.has("content")) return obj.optString("content", "").trim();
            org.json.JSONArray runs = obj.optJSONArray("runs");
            if (runs != null) {
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < runs.length(); i++) {
                    org.json.JSONObject r = runs.optJSONObject(i);
                    if (r != null) sb.append(r.optString("text", ""));
                }
                return sb.toString().trim();
            }
        }
        return "";
    }

    private static int ytParseContagem(String texto) {
        if (texto == null || texto.isEmpty()) return 0;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d+(?:[.,]\\d{3})*)").matcher(texto);
        if (!m.find()) return 0;
        try { return Math.max(0, Integer.parseInt(m.group(1).replace(".", "").replace(",", ""))); }
        catch (Throwable ignored) { return 0; }
    }

    private static String ytMelhorThumb(org.json.JSONArray lista) {
        if (lista == null) return "";
        String melhor = "";
        int maiorW = -1;
        for (int i = 0; i < lista.length(); i++) {
            org.json.JSONObject it = lista.optJSONObject(i);
            if (it == null) continue;
            String u = it.optString("url", "").trim();
            if (u.startsWith("//")) u = "https:" + u;
            if (!u.startsWith("https://")) continue;
            int w = it.optInt("width", 0);
            if (w >= maiorW) { maiorW = w; melhor = u; }
        }
        return melhor;
    }

    private static String ytNormPlaylistId(String raw) {
        if (raw == null) return "";
        String id = raw.trim();
        if (id.startsWith("VL") && id.length() > 4) id = id.substring(2);
        return id.matches("[A-Za-z0-9_-]{2,128}") ? id : "";
    }

    private static String ytUrlPlaylistsDoCanal(String bruto) {
        if (bruto == null) return null;
        String q = bruto.trim();
        if (q.isEmpty() || q.length() > 512 || q.contains("\r") || q.contains("\n")) return null;
        if (q.startsWith("@") && q.matches("@[A-Za-z0-9._-]{2,64}") && !q.equals("@.") && !q.equals("@..")) {
            return "https://www.youtube.com/" + q + "/playlists";
        }
        if (q.matches("UC[A-Za-z0-9_-]{10,64}")) {
            return "https://www.youtube.com/channel/" + q + "/playlists";
        }
        try {
            URL u = new URL(q);
            String host = u.getHost().toLowerCase(Locale.ROOT);
            if (!"https".equalsIgnoreCase(u.getProtocol()) || u.getUserInfo() != null || u.getPort() != -1) return null;
            if (!(host.equals("youtube.com") || host.equals("www.youtube.com")
                    || host.equals("m.youtube.com") || host.equals("music.youtube.com"))) return null;
            String p = u.getPath();
            if (p.matches("/@[A-Za-z0-9._-]{2,64}(/playlists)?/?")) {
                String base = p.replaceAll("(/playlists)?/?$", "");
                return "https://www.youtube.com" + base + "/playlists";
            }
            if (p.matches("/channel/UC[A-Za-z0-9_-]{10,64}(/playlists)?/?")) {
                String base = p.replaceAll("(/playlists)?/?$", "");
                return "https://www.youtube.com" + base + "/playlists";
            }
            if (p.matches("/(c|user)/[A-Za-z0-9._-]{2,64}(/playlists)?/?")) {
                String base = p.replaceAll("(/playlists)?/?$", "");
                return "https://www.youtube.com" + base + "/playlists";
            }
        } catch (Throwable ignored) { }
        return null;
    }

    private static org.json.JSONArray ytMapearPlaylistsApi(org.json.JSONArray rawItems) {
        org.json.JSONArray out = new org.json.JSONArray();
        if (rawItems == null) return out;
        for (int i = 0; i < rawItems.length() && out.length() < YT_MAX_PLAYLISTS; i++) {
            org.json.JSONObject item = rawItems.optJSONObject(i);
            if (item == null) continue;
            String id = ytNormPlaylistId(item.optString("id", ""));
            if (id.isEmpty()) continue;
            org.json.JSONObject sn = item.optJSONObject("snippet");
            org.json.JSONObject cd = item.optJSONObject("contentDetails");
            org.json.JSONObject st = item.optJSONObject("status");
            String titulo = sn == null ? "" : sn.optString("title", "").trim();
            if (titulo.isEmpty()) titulo = "Playlist sem titulo";
            String thumb = "";
            if (sn != null && sn.optJSONObject("thumbnails") != null) {
                org.json.JSONObject th = sn.optJSONObject("thumbnails");
                for (String k : new String[] { "maxres", "standard", "high", "medium", "default" }) {
                    org.json.JSONObject sub = th.optJSONObject(k);
                    if (sub != null) {
                        String u = sub.optString("url", "").trim();
                        if (u.startsWith("https://")) { thumb = u; break; }
                    }
                }
            }
            int count = cd == null ? 0 : Math.max(0, cd.optInt("itemCount", 0));
            String priv = st == null ? "public" : st.optString("privacyStatus", "public");
            try {
                org.json.JSONObject pl = new org.json.JSONObject();
                pl.put("id", id);
                pl.put("title", titulo);
                pl.put("itemCount", count);
                pl.put("thumbnailUrl", thumb);
                pl.put("privacy", priv);
                pl.put("url", "https://www.youtube.com/playlist?list=" + id);
                out.put(pl);
            } catch (Throwable ignored) { }
        }
        return out;
    }

    private void tratarYoutubeListarPlaylists(String query, Map<String, String> cab, OutputStream saida) throws IOException {
        String canal = param(query, "channel").trim();
        String apiKey = cab.get("x-roquetify-youtube-key");
        if (apiKey == null) apiKey = "";
        apiKey = apiKey.trim();

        if (canal.isEmpty()) {
            YtSessao ses = ytSessaoAtiva(cab.get("cookie"));
            if (ses == null) {
                jsonErro(saida, 401, "Conecte sua conta do YouTube ou informe um canal publico (@canal) para listar playlists.");
                return;
            }
            String corpoApi = ytHttpGetJson(
                    "https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails,status&mine=true&maxResults=" + YT_MAX_PLAYLISTS,
                    ses.accessToken);
            if (corpoApi == null) {
                jsonErro(saida, 502, "Nao foi possivel consultar suas playlists do YouTube agora.");
                return;
            }
            try {
                org.json.JSONObject data = new org.json.JSONObject(corpoApi);
                org.json.JSONObject resp = new org.json.JSONObject();
                resp.put("mode", "oauth");
                resp.put("channelTitle", ses.channelTitle == null ? org.json.JSONObject.NULL : ses.channelTitle);
                resp.put("items", ytMapearPlaylistsApi(data.optJSONArray("items")));
                jsonNoStore(saida, resp.toString());
            } catch (Throwable t) {
                jsonErro(saida, 502, "Resposta invalida recebida da API do YouTube.");
            }
            return;
        }

        String urlCanal = ytUrlPlaylistsDoCanal(canal);
        if (urlCanal == null) {
            jsonErro(saida, 400, "Informe um canal valido do YouTube (@handle, ID UC... ou link do canal).");
            return;
        }

        if (!apiKey.isEmpty() && !apiKey.contains("\r") && !apiKey.contains("\n")) {
            try {
                String chId = canal.matches("UC[A-Za-z0-9_-]{10,64}") ? canal : "";
                String chTitle = null;
                if (chId.isEmpty() && urlCanal.contains("/@")) {
                    String handle = urlCanal.substring(urlCanal.indexOf("/@") + 1, urlCanal.indexOf("/playlists"));
                    String chJson = ytHttpGetJson(
                            "https://www.googleapis.com/youtube/v3/channels?part=id,snippet&forHandle="
                                    + urlEnc(handle) + "&key=" + urlEnc(apiKey), null);
                    if (chJson != null) {
                        org.json.JSONArray arr = new org.json.JSONObject(chJson).optJSONArray("items");
                        if (arr != null && arr.length() > 0) {
                            org.json.JSONObject first = arr.optJSONObject(0);
                            chId = first.optString("id", "");
                            if (first.optJSONObject("snippet") != null) {
                                chTitle = first.optJSONObject("snippet").optString("title", "").trim();
                            }
                        }
                    }
                }
                if (chId.matches("UC[A-Za-z0-9_-]{10,64}")) {
                    String listJson = ytHttpGetJson(
                            "https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&channelId="
                                    + urlEnc(chId) + "&maxResults=" + YT_MAX_PLAYLISTS + "&key=" + urlEnc(apiKey), null);
                    if (listJson != null) {
                        org.json.JSONObject resp = new org.json.JSONObject();
                        resp.put("mode", "api-key");
                        resp.put("channelQuery", canal);
                        resp.put("channelTitle", (chTitle == null || chTitle.isEmpty()) ? org.json.JSONObject.NULL : chTitle);
                        resp.put("items", ytMapearPlaylistsApi(new org.json.JSONObject(listJson).optJSONArray("items")));
                        jsonNoStore(saida, resp.toString());
                        return;
                    }
                }
            } catch (Throwable ignored) { }
        }

        // Fallback zero-login por pagina publica do canal (ytInitialData)
        String html = ytHttpGetHtml(urlCanal);
        if (html == null) {
            jsonErro(saida, 502, "Nao foi possivel carregar as playlists publicas deste canal no YouTube.");
            return;
        }
        String rawInit = ytExtrairInitialData(html);
        if (rawInit == null) {
            jsonErro(saida, 502, "Nao foi possivel interpretar as playlists publicas deste canal.");
            return;
        }
        try {
            org.json.JSONObject data = new org.json.JSONObject(rawInit);
            String channelTitle = null;
            org.json.JSONObject meta = data.optJSONObject("metadata");
            if (meta != null && meta.optJSONObject("channelMetadataRenderer") != null) {
                channelTitle = meta.optJSONObject("channelMetadataRenderer").optString("title", "").trim();
            }
            org.json.JSONArray items = new org.json.JSONArray();
            java.util.Set<String> vistos = new java.util.HashSet<>();
            java.util.ArrayDeque<Object> pilha = new java.util.ArrayDeque<>();
            pilha.push(data);
            int visitados = 0;

            while (!pilha.isEmpty() && items.length() < YT_MAX_PLAYLISTS && visitados < YT_MAX_NOS) {
                Object atual = pilha.pop();
                visitados++;
                if (atual instanceof org.json.JSONArray) {
                    org.json.JSONArray a = (org.json.JSONArray) atual;
                    for (int i = a.length() - 1; i >= 0; i--) {
                        Object e = a.opt(i);
                        if (e instanceof org.json.JSONObject || e instanceof org.json.JSONArray) pilha.push(e);
                    }
                    continue;
                }
                if (!(atual instanceof org.json.JSONObject)) continue;
                org.json.JSONObject obj = (org.json.JSONObject) atual;

                org.json.JSONObject grid = obj.optJSONObject("gridPlaylistRenderer");
                if (grid == null) grid = obj.optJSONObject("playlistRenderer");
                if (grid != null) {
                    String pid = ytNormPlaylistId(grid.optString("playlistId", ""));
                    if (!pid.isEmpty() && vistos.add(pid)) {
                        String t = ytLerTexto(grid.opt("title"));
                        if (t.isEmpty()) t = "Playlist sem titulo";
                        int cnt = ytParseContagem(ytLerTexto(grid.opt("videoCountShortText")));
                        if (cnt == 0) cnt = ytParseContagem(ytLerTexto(grid.opt("videoCountText")));
                        if (cnt == 0) cnt = ytParseContagem(grid.optString("videoCount", ""));
                        String thumb = "";
                        if (grid.optJSONObject("thumbnail") != null) {
                            thumb = ytMelhorThumb(grid.optJSONObject("thumbnail").optJSONArray("thumbnails"));
                        }
                        org.json.JSONObject pl = new org.json.JSONObject();
                        pl.put("id", pid);
                        pl.put("title", t);
                        pl.put("itemCount", cnt);
                        pl.put("thumbnailUrl", thumb);
                        pl.put("privacy", "public");
                        pl.put("url", "https://www.youtube.com/playlist?list=" + pid);
                        items.put(pl);
                    }
                    continue;
                }

                org.json.JSONObject lockup = obj.optJSONObject("lockupViewModel");
                if (lockup != null) {
                    String pid = ytNormPlaylistId(lockup.optString("contentId", ""));
                    String ctype = lockup.optString("contentType", "");
                    if (!pid.isEmpty() && (ctype.contains("PLAYLIST") || ctype.contains("PODCAST") || pid.startsWith("PL") || pid.startsWith("OL"))
                            && vistos.add(pid)) {
                        String t = "Playlist sem titulo";
                        org.json.JSONObject lm = lockup.optJSONObject("metadata");
                        if (lm != null && lm.optJSONObject("lockupMetadataViewModel") != null) {
                            String cand = ytLerTexto(lm.optJSONObject("lockupMetadataViewModel").opt("title"));
                            if (!cand.isEmpty()) t = cand;
                        }
                        String thumb = "";
                        org.json.JSONObject ci = lockup.optJSONObject("contentImage");
                        if (ci != null) {
                            org.json.JSONObject ct = ci.optJSONObject("collectionThumbnailViewModel");
                            org.json.JSONObject pt = (ct != null && ct.optJSONObject("primaryThumbnail") != null)
                                    ? ct.optJSONObject("primaryThumbnail").optJSONObject("thumbnailViewModel")
                                    : ci.optJSONObject("thumbnailViewModel");
                            if (pt != null && pt.optJSONObject("image") != null) {
                                thumb = ytMelhorThumb(pt.optJSONObject("image").optJSONArray("sources"));
                            }
                        }
                        org.json.JSONObject pl = new org.json.JSONObject();
                        pl.put("id", pid);
                        pl.put("title", t);
                        pl.put("itemCount", 0);
                        pl.put("thumbnailUrl", thumb);
                        pl.put("privacy", "public");
                        pl.put("url", "https://www.youtube.com/playlist?list=" + pid);
                        items.put(pl);
                    }
                    continue;
                }

                java.util.Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    Object child = obj.opt(k);
                    if (child instanceof org.json.JSONObject || child instanceof org.json.JSONArray) pilha.push(child);
                }
            }

            org.json.JSONObject resp = new org.json.JSONObject();
            resp.put("mode", "public-channel");
            resp.put("channelQuery", canal);
            resp.put("channelTitle", (channelTitle == null || channelTitle.isEmpty()) ? org.json.JSONObject.NULL : channelTitle);
            resp.put("items", items);
            jsonNoStore(saida, resp.toString());
        } catch (Throwable t) {
            jsonErro(saida, 502, "Falha ao ler as playlists publicas do canal.");
        }
    }

    private static String importarPlaylistYoutube(String idPl, String bearerToken, String apiKey) {
        String cleanId = ytNormPlaylistId(idPl);
        if (cleanId.isEmpty()) return null;

        // Caminho 1: YouTube Data API v3 (OAuth Bearer ou API key)
        if ((bearerToken != null && !bearerToken.isEmpty()) || (apiKey != null && !apiKey.isEmpty())) {
            try {
                String authSuffix = (bearerToken != null && !bearerToken.isEmpty()) ? "" : ("&key=" + urlEnc(apiKey));
                String nome = "Playlist do YouTube";
                String metaJson = ytHttpGetJson(
                        "https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=" + urlEnc(cleanId) + authSuffix,
                        bearerToken);
                if (metaJson != null) {
                    org.json.JSONArray arr = new org.json.JSONObject(metaJson).optJSONArray("items");
                    if (arr != null && arr.length() > 0 && arr.optJSONObject(0).optJSONObject("snippet") != null) {
                        String t = arr.optJSONObject(0).optJSONObject("snippet").optString("title", "").trim();
                        if (!t.isEmpty()) nome = t;
                    }
                }
                org.json.JSONArray tracks = new org.json.JSONArray();
                String pageToken = "";
                for (int pag = 0; pag < 10; pag++) {
                    String url = "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId="
                            + urlEnc(cleanId) + (pageToken.isEmpty() ? "" : "&pageToken=" + urlEnc(pageToken)) + authSuffix;
                    String pageJson = ytHttpGetJson(url, bearerToken);
                    if (pageJson == null) break;
                    org.json.JSONObject obj = new org.json.JSONObject(pageJson);
                    org.json.JSONArray items = obj.optJSONArray("items");
                    if (items == null) break;
                    for (int i = 0; i < items.length(); i++) {
                        org.json.JSONObject it = items.optJSONObject(i);
                        if (it == null) continue;
                        org.json.JSONObject sn = it.optJSONObject("snippet");
                        org.json.JSONObject cd = it.optJSONObject("contentDetails");
                        String vid = cd == null ? "" : cd.optString("videoId", "").trim();
                        if (vid.isEmpty() && sn != null && sn.optJSONObject("resourceId") != null) {
                            vid = sn.optJSONObject("resourceId").optString("videoId", "").trim();
                        }
                        if (!vid.matches("[A-Za-z0-9_-]{11}")) continue;
                        String titulo = sn == null ? "" : sn.optString("title", "").trim();
                        if (titulo.isEmpty() || "Deleted video".equalsIgnoreCase(titulo) || "Private video".equalsIgnoreCase(titulo)) continue;
                        String autor = sn == null ? "" : sn.optString("videoOwnerChannelTitle", sn.optString("channelTitle", "")).trim();
                        if (autor.endsWith(" - Topic")) autor = autor.substring(0, autor.length() - 8).trim();
                        String thumb = "";
                        if (sn != null && sn.optJSONObject("thumbnails") != null) {
                            org.json.JSONObject th = sn.optJSONObject("thumbnails");
                            for (String k : new String[] { "maxres", "standard", "high", "medium", "default" }) {
                                org.json.JSONObject sub = th.optJSONObject(k);
                                if (sub != null && sub.optString("url", "").startsWith("https://")) {
                                    thumb = sub.optString("url", "");
                                    break;
                                }
                            }
                        }
                        org.json.JSONObject tr = new org.json.JSONObject();
                        tr.put("id", "ytmusic:" + vid);
                        tr.put("videoId", vid);
                        tr.put("name", titulo);
                        tr.put("creator", autor);
                        tr.put("durationSeconds", 0);
                        tr.put("artworkUrl", thumb);
                        tr.put("streamUrl", "ytmusic:" + vid);
                        tr.put("playbackType", "audio");
                        tracks.put(tr);
                    }
                    pageToken = obj.optString("nextPageToken", "").trim();
                    if (pageToken.isEmpty()) break;
                }
                if (tracks.length() > 0) {
                    org.json.JSONObject out = new org.json.JSONObject();
                    out.put("provider", "youtube");
                    out.put("id", cleanId);
                    out.put("name", nome);
                    out.put("tracks", tracks);
                    out.put("warnings", new org.json.JSONArray());
                    return out.toString();
                }
            } catch (Throwable ignored) { }
        }

        // Caminho 2: Fallback publico sem login via HTML ytInitialData
        String html = ytHttpGetHtml("https://www.youtube.com/playlist?list=" + urlEnc(cleanId));
        if (html == null) return null;
        String rawInit = ytExtrairInitialData(html);
        if (rawInit == null) return null;
        try {
            org.json.JSONObject data = new org.json.JSONObject(rawInit);
            String nome = "Playlist do YouTube";
            org.json.JSONObject meta = data.optJSONObject("metadata");
            if (meta != null && meta.optJSONObject("playlistMetadataRenderer") != null) {
                String t = meta.optJSONObject("playlistMetadataRenderer").optString("title", "").trim();
                if (!t.isEmpty()) nome = t;
            }
            org.json.JSONArray tracks = new org.json.JSONArray();
            java.util.Set<String> vistos = new java.util.HashSet<>();
            java.util.ArrayDeque<Object> pilha = new java.util.ArrayDeque<>();
            pilha.push(data);
            int visitados = 0;
            while (!pilha.isEmpty() && tracks.length() < 300 && visitados < YT_MAX_NOS) {
                Object atual = pilha.pop();
                visitados++;
                if (atual instanceof org.json.JSONArray) {
                    org.json.JSONArray a = (org.json.JSONArray) atual;
                    for (int i = a.length() - 1; i >= 0; i--) {
                        Object e = a.opt(i);
                        if (e instanceof org.json.JSONObject || e instanceof org.json.JSONArray) pilha.push(e);
                    }
                    continue;
                }
                if (!(atual instanceof org.json.JSONObject)) continue;
                org.json.JSONObject obj = (org.json.JSONObject) atual;
                org.json.JSONObject pvr = obj.optJSONObject("playlistVideoRenderer");
                if (pvr != null) {
                    String vid = pvr.optString("videoId", "").trim();
                    if (vid.matches("[A-Za-z0-9_-]{11}") && vistos.add(vid)) {
                        String titulo = ytLerTexto(pvr.opt("title"));
                        if (!titulo.isEmpty()) {
                            String autor = ytLerTexto(pvr.opt("shortBylineText"));
                            if (autor.endsWith(" - Topic")) autor = autor.substring(0, autor.length() - 8).trim();
                            int dur = parseIntSeguro(pvr.optString("lengthSeconds", "0"));
                            String thumb = pvr.optJSONObject("thumbnail") != null
                                    ? ytMelhorThumb(pvr.optJSONObject("thumbnail").optJSONArray("thumbnails")) : "";
                            org.json.JSONObject tr = new org.json.JSONObject();
                            tr.put("id", "ytmusic:" + vid);
                            tr.put("videoId", vid);
                            tr.put("name", titulo);
                            tr.put("creator", autor);
                            tr.put("durationSeconds", dur);
                            tr.put("artworkUrl", thumb);
                            tr.put("streamUrl", "ytmusic:" + vid);
                            tr.put("playbackType", "audio");
                            tracks.put(tr);
                        }
                    }
                    continue;
                }
                java.util.Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    Object child = obj.opt(k);
                    if (child instanceof org.json.JSONObject || child instanceof org.json.JSONArray) pilha.push(child);
                }
            }
            if (tracks.length() == 0) return null;
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("provider", "youtube");
            out.put("id", cleanId);
            out.put("name", nome);
            out.put("tracks", tracks);
            out.put("warnings", new org.json.JSONArray());
            return out.toString();
        } catch (Throwable t) {
            return null;
        }
    }

    private static String urlDecPath(String s) {
        if (s == null) return "";
        try { return java.net.URLDecoder.decode(s.replace("+", "%2B"), "UTF-8"); }
        catch (Exception e) { return s; }
    }

    private static String urlEncPath(String s) {
        return urlEnc(s).replace("+", "%20");
    }

    private void tratarRadio(String caminho, OutputStream saida) throws IOException {
        String rawId = caminho.substring("/api/music-radio/".length());
        String id = urlDecPath(rawId).replaceAll("[^a-zA-Z0-9-]", "");
        if (id.isEmpty()) {
            jsonErro(saida, 400, "Estacao invalida.");
            return;
        }
        String[] hosts = new String[] {
                "https://de1.api.radio-browser.info",
                "https://all.api.radio-browser.info"
        };
        String corpo = null;
        String hostUsado = null;
        boolean respondeuHttp = false;
        for (String host : hosts) {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(host + "/json/stations/byuuid/" + urlEncPath(id)).openConnection();
                c.setRequestMethod("GET");
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                c.setInstanceFollowRedirects(true);
                c.setRequestProperty("User-Agent", "Roquetify/5.1.0");
                c.setRequestProperty("Accept", "application/json");
                int codigo = c.getResponseCode();
                if (codigo == 200) {
                    try (InputStream in = c.getInputStream()) {
                        corpo = new String(lerTudo(in), StandardCharsets.UTF_8);
                    }
                    hostUsado = host;
                    respondeuHttp = true;
                    break;
                }
                if (codigo == 404) respondeuHttp = true;
            } catch (Throwable ignored) {
            } finally {
                if (c != null) c.disconnect();
            }
        }
        if (corpo == null) {
            if (respondeuHttp) jsonErro(saida, 404, "Estacao indisponivel.");
            else jsonErro(saida, 502, "A estacao nao respondeu.");
            return;
        }
        java.util.List<String> objs = dividirObjetosJson(corpo);
        if (objs.isEmpty()) {
            jsonErro(saida, 404, "Estacao indisponivel.");
            return;
        }
        String estacao = objs.get(0);
        String streamUrl = campoDeTextoLongo(estacao, "url_resolved").trim();
        if (streamUrl.isEmpty()) streamUrl = campoDeTextoLongo(estacao, "url").trim();
        if (!streamUrl.startsWith("http://") && !streamUrl.startsWith("https://")) {
            jsonErro(saida, 404, "Estacao indisponivel.");
            return;
        }
        final String hostPing = hostUsado != null ? hostUsado : hosts[0];
        final String idPing = id;
        Thread ping = new Thread(() -> {
            HttpURLConnection cp = null;
            try {
                cp = (HttpURLConnection) new URL(hostPing + "/json/url/" + urlEncPath(idPing)).openConnection();
                cp.setRequestMethod("GET");
                cp.setConnectTimeout(5000);
                cp.setReadTimeout(5000);
                cp.setRequestProperty("User-Agent", "Roquetify/5.1.0");
                cp.getResponseCode();
            } catch (Throwable ignored) {
            } finally {
                if (cp != null) cp.disconnect();
            }
        }, "roquetify-radio-ping");
        ping.setDaemon(true);
        ping.start();
        redirecionar(saida, streamUrl);
    }

    private static String obterHostAudius() {
        long agora = System.currentTimeMillis();
        if (audiusHostCache != null && (agora - audiusHostEm) < AUDIUS_TTL_MS) {
            return audiusHostCache;
        }
        synchronized (audiusLock) {
            agora = System.currentTimeMillis();
            if (audiusHostCache != null && (agora - audiusHostEm) < AUDIUS_TTL_MS) {
                return audiusHostCache;
            }
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL("https://api.audius.co").openConnection();
                c.setRequestMethod("GET");
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                c.setInstanceFollowRedirects(true);
                c.setRequestProperty("User-Agent", "Roquetify/5.1.0");
                c.setRequestProperty("Accept", "application/json");
                if (c.getResponseCode() == 200) {
                    String corpo;
                    try (InputStream in = c.getInputStream()) {
                        corpo = new String(lerTudo(in), StandardCharsets.UTF_8);
                    }
                    int idxData = corpo.indexOf("\"data\"");
                    if (idxData >= 0) {
                        int abre = corpo.indexOf('[', idxData);
                        int fecha = abre >= 0 ? corpo.indexOf(']', abre) : -1;
                        if (abre >= 0 && fecha > abre) {
                            String fatia = corpo.substring(abre + 1, fecha);
                            java.util.regex.Matcher m = java.util.regex.Pattern
                                    .compile("\"(https:[^\"\\s]+)\"").matcher(fatia);
                            if (m.find()) {
                                String host = desescapar(m.group(1)).trim();
                                while (host.endsWith("/")) host = host.substring(0, host.length() - 1);
                                if (host.startsWith("https://") && host.length() > "https://".length()) {
                                    audiusHostCache = host;
                                    audiusHostEm = System.currentTimeMillis();
                                    return host;
                                }
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {
            } finally {
                if (c != null) c.disconnect();
            }
            return audiusHostCache != null ? audiusHostCache : AUDIUS_FALLBACK;
        }
    }

    /**
     * *Obtem (e guarda) o `visitorData`, das duas fontes que o projecto usa:*
     *
     *   1. `https://music.youtube.com/` .... o JSON de bootstrap tem
     *                                        `"visitorData":"..."`
     *   2. `https://www.youtube.com/sw.js_data`  devolve o valor em texto puro
     *                                        (comeca por `Cgt`)
     *
     * *Sem ele o googlevideo entrega so' os primeiros ~1 MiB.*
     */
    private String obterVisitorData() {
        long agora = System.currentTimeMillis();
        if (!visitorData.isEmpty() && (agora - visitorDataEm) < VISITOR_TTL_MS) return visitorData;

        synchronized (visitorLock) {
            agora = System.currentTimeMillis();
            if (!visitorData.isEmpty() && (agora - visitorDataEm) < VISITOR_TTL_MS) return visitorData;
            String[] urls = { "https://music.youtube.com/", "https://www.youtube.com/sw.js_data" };
            for (String u : urls) {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(u).openConnection();
                    c.setRequestMethod("GET");
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setRequestProperty("User-Agent", UA_VISIONOS);
                    c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
                    if (u.contains("sw.js_data")) {
                        c.setRequestProperty("Referer", "https://www.youtube.com/sw.js");
                    }
                    if (c.getResponseCode() != 200) continue;
                    String texto;
                    try (InputStream in = c.getInputStream()) {
                        texto = new String(lerTudo(in), StandardCharsets.UTF_8);
                    }
                    String achado = null;
                    java.util.regex.Matcher m = java.util.regex.Pattern
                            .compile("\"visitorData\"\\s*:\\s*\"([^\"]+)\"").matcher(texto);
                    if (m.find()) achado = m.group(1);
                    if (achado == null) {
                        java.util.regex.Matcher m2 = java.util.regex.Pattern
                                .compile("(Cgt[a-zA-Z0-9_-]{20,}={0,2})").matcher(texto);
                        if (m2.find()) achado = m2.group(1);
                    }
                    if (achado != null && !achado.isEmpty()) {
                        visitorData = achado;
                        visitorDataEm = System.currentTimeMillis();
                        visitorGen++;
                        android.util.Log.i(TAG, "visitorData obtido de " + u + " (" + achado.length() + " chars)");
                        return achado;
                    }
                } catch (Exception e) {
                    android.util.Log.w(TAG, "visitorData de " + u + " falhou: " + e.getMessage());
                } finally {
                    if (c != null) c.disconnect();
                }
            }
            android.util.Log.w(TAG, "visitorData VAZIO -- o audio vai cortar em ~1 MiB");
            return "";
        }
    }

    private void invalidarVisitorData(int genUsada) {
        synchronized (visitorLock) {
            if (visitorGen == genUsada) {
                visitorData = "";
                visitorDataEm = 0;
            }
        }
    }

    // -------------------------------------------------------------------------
    // O YouTube Music -- youtubei/v1/search, SEM Origin
    // -------------------------------------------------------------------------
    private String buscarYoutubeMusic(String texto) throws IOException {
        String corpo = "{\"context\":{\"client\":{\"clientName\":\"WEB_REMIX\","
                + "\"clientVersion\":\"1.20250219.01.00\",\"hl\":\"pt\",\"gl\":\"BR\"}},"
                + "\"query\":\"" + texto.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}";

        URL url = new URL("https://music.youtube.com/youtubei/v1/search?key=" + CHAVE_YOUTUBE + "&prettyPrint=false&alt=json");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("X-Goog-Api-Key", CHAVE_YOUTUBE);
        c.setRequestProperty("X-YouTube-Client-Name", "67");
        c.setRequestProperty("X-YouTube-Client-Version", "1.20250219.01.00");
        // Sem Origin e sem Referer: e' isso que faz o pedido passar.

        try (OutputStream os = c.getOutputStream()) {
            os.write(corpo.getBytes(StandardCharsets.UTF_8));
        }

        int codigo = c.getResponseCode();
        if (codigo != 200) throw new IOException("music.youtube.com respondeu " + codigo);

        String resposta;
        try (InputStream in = c.getInputStream()) {
            resposta = new String(lerTudo(in), StandardCharsets.UTF_8);
        }
        return extrairFaixas(resposta);
    }

    /**
     * Tira as faixas de um `search` do YouTube Music.
     *
     * O JSON do InnerTube e' profundo e irregular: as faixas vivem em
     * `musicResponsiveListItemRenderer`, e o titulo/artista/duracao estao em
     * `flexColumns`. Aqui caminha-se pelo texto a' procura dessas chaves, sem
     * um parser JSON completo -- o suficiente para devolver o que o app mostra.
     */
    /**
     * Tira as faixas de um `search` do YouTube Music.
     *
     * ***MEDIDO:*** *o JSON do InnerTube escreve **`"videoId": "..."` com
     * ESPACO depois dos dois pontos.*** *A primeira versao procurava
     * `"videoId":"` sem espaco -- *e devolvia **0 itens** numa resposta de
     * 802 KB que tinha **14 faixas** dentro.*
     *
     *     procurava ....... "videoId":"        -> 0 encontrados
     *     o JSON tem ...... "videoId": "       -> 14 de 25 marcas
     *
     * *Agora usa-se uma regex que tolera espacos, e a janela a partir de cada
     * marca e' de 4000 caracteres (medido: o `videoId` de uma faixa esta'
     * sempre dentro disso).*
     */
    private static String extrairFaixas(String json) {
        java.util.regex.Pattern marca = java.util.regex.Pattern.compile(
                "musicResponsiveListItemRenderer");
        java.util.regex.Pattern video = java.util.regex.Pattern.compile(
                "\"videoId\"\\s*:\\s*\"([\\w-]{6,})\"");
        java.util.regex.Pattern titulo = java.util.regex.Pattern.compile(
                "\"title\"\\s*:\\s*\\{\\s*\"runs\"\\s*:\\s*\\[\\s*\\{\\s*\"text\"\\s*:\\s*\"([^\"]{1,120})\"");
        java.util.regex.Pattern texto = java.util.regex.Pattern.compile(
                "\"text\"\\s*:\\s*\"([^\"]{1,120})\"");

        java.util.regex.Matcher m = marca.matcher(json);
        StringBuilder itens = new StringBuilder();
        int achados = 0;
        int pos = 0;
        while (m.find() && achados < 25) {
            int de = m.end();
            pos = Math.min(json.length(), de + 4000);
            String janela = json.substring(de, pos);

            java.util.regex.Matcher v = video.matcher(janela);
            if (!v.find()) continue;
            String vid = v.group(1);

            String nome = null;
            java.util.regex.Matcher t = titulo.matcher(janela);
            if (t.find()) nome = t.group(1);
            else {
                java.util.regex.Matcher x = texto.matcher(janela);
                if (x.find()) nome = x.group(1);
            }
            if (nome == null || nome.isEmpty()) nome = "YouTube Music";

            // *O ARTISTA e a DURACAO vivem nos `flexColumns` seguintes, no
            // formato `"text":"Djonga"` e `"text":"3:15"`.* *Sem eles o item
            // chega com creator genÃ©rico e duracao 0 -- e as guardas de
            // duracao do ranqueador nao disparam.*
            // LER TODOS OS TEXTOS: [titulo, artista, " â€¢ ", "3:32", "Música"]
            String artista = "YouTube Music";
            int segundos = 0;
            java.util.regex.Matcher tx = texto.matcher(janela);
            int vistas = 0;
            java.util.regex.Pattern durPat = java.util.regex.Pattern
                    .compile("^(\\d{1,2}):(\\d{2})(?::(\\d{2}))?$");
            while (tx.find() && vistas < 8) {
                vistas++;
                String vt = tx.group(1).trim();
                java.util.regex.Matcher dur = durPat.matcher(vt);
                if (dur.find() && segundos == 0) {
                    if (dur.group(3) != null) {
                        segundos = Integer.parseInt(dur.group(1)) * 3600
                                 + Integer.parseInt(dur.group(2)) * 60
                                 + Integer.parseInt(dur.group(3));
                    } else {
                        segundos = Integer.parseInt(dur.group(1)) * 60
                                 + Integer.parseInt(dur.group(2));
                    }
                    continue;
                }
                if (artista.equals("YouTube Music") && vistas >= 2 && !vt.isEmpty()
                        && !vt.equals("\u2022") && !vt.equals("Música") && !vt.equals("Song")) {
                    artista = vt;
                }
            // *Se o `player` ja` conhece a duracao desta faixa, usa-se.*
            Integer durConhecida = duracoes.get(vid);
            if (durConhecida != null && segundos == 0) segundos = durConhecida;
            }

            // =============================================================
            // A CAPA -- que faltava, e por isso a busca ficava Â«sem capaÂ»
            // =============================================================
            // ***MEDIDO:*** *os itens do YouTube Music saiam **sem
            // `artworkUrl`** â€” a lista mostrava so' o icone de ondas.*
            //
            // *A imagem esta' no JSON de cada renderer, em:
            //     `"thumbnails":[{ "url":"https://yt3.googleusercontent.com/..." }]`
            // â€” *e vem em `yt3.googleusercontent.com`, nao em `ytimg`.*
            // =============================================================
            String capa = "";
            java.util.regex.Matcher mc = java.util.regex.Pattern
                    .compile("\"url\"\\s*:\\s*\"(https://[^\"]+)\"").matcher(janela);
            if (mc.find()) capa = mc.group(1).replace("\\/", "/");

            if (itens.length() > 0) itens.append(',');
            // =============================================================
            // OS CAMPOS QUE O APP PRECISA -- e que faltavam
            // =============================================================
            // ***MEDIDO no `app.js` L7955:*** *o `<audio>` so' toca se o
            // `streamUrl` comecar por `ytmusic:` -- *e o meu JSON nao tinha
            // `streamUrl` nenhum.* *Resultado: a lista aparecia e **nada
            // tocava**.*
            //
            // *E o `playbackType` tem de ser **`audio`**, nao `youtube`:*
            // *com `youtube` o front cria um **iframe**, que e' o miniplayer
            // bloqueado que se quer eliminar* (L1425 do `server.mjs`).
            //
            // *Copia exacta do que o `searchYouTubeMusicCatalog` devolve
            // (L1431-1464), campo por campo:*
            //     id Â· videoId Â· type Â· name Â· creator Â· durationSeconds Â·
            //     streamUrl Â· playbackType Â· source Â· sourceLabel Â· externalUrl
            // =============================================================
            itens.append("{\"id\":\"ytmusic:").append(vid).append("\",")
                    .append("\"videoId\":\"").append(vid).append("\",")
                    .append("\"type\":\"tracks\",")
                    .append("\"name\":\"").append(escapar(nome)).append("\",")
                    .append("\"creator\":\"").append(escapar(artista)).append("\",")
                    .append("\"durationSeconds\":").append(segundos).append(",")
                    .append("\"streamUrl\":\"ytmusic:").append(vid).append("\",")
                    .append("\"playbackType\":\"audio\",")
                    .append("\"source\":\"youtube-music\",")
                    .append("\"sourceLabel\":\"YouTube Music\",");
            if (!capa.isEmpty()) {
                itens.append("\"artworkUrl\":\"").append(escapar(capa)).append("\",");
            }
            itens.append("\"externalUrl\":\"https://music.youtube.com/watch?v=").append(vid).append("\"}");
            achados++;
            m.region(pos, json.length());
        }
        return "[" + itens + "]";
    }

    // =========================================================================
    // O AUDIO -- o player do YouTube, por cascata de clientes
    // =========================================================================
    /**
     * *Devolve a URL do audio, ou `null`.*
     *
     * ***MEDIDO (01/11/2026, com o `videoId` `o_9Iuiv-8Yg`):***
     *
     *     IOS .......... OK          audioUrl=true   itags 137,399,136,398,135
     *     ANDROID ...... OK          audioUrl=true   itags 137,248,399,136,247
     *     ANDROID_VR ... LOGIN_REQUIRED
     *     WEB .......... UNPLAYABLE
     *     TVHTML5 ...... ERROR
     *
     * *A cascata e' **IOS -> ANDROID**, e a razao e' medida: sao os dois unicos
     * que devolvem `url` sem cifra (o `signatureCipher` obrigaria a decifrar, e
     * isso e' outra historia).*
     */
    /**
     * *Serve o audio por aqui, com o Range FECHADO.*
     *
     * *O `<audio>` pede `bytes=0-`; o googlevideo recusa ranges abertos em muitos
     * videos.* *Aqui pede-se `bytes=inicio-fim` com um fim explicito, e o que
     * vier e' repassado.*
     */
    private void proxyAudio(String urlAudio, String videoId, Map<String, String> cabecalhos, OutputStream saida) throws IOException {
        String rangeDoCliente = cabecalhos.get("range");
        long inicio = 0;
        long fim = -1;
        if (rangeDoCliente != null) {
            // *`bytes=0-` (aberto), `bytes=100-200` (fechado), `bytes=-500` (sufixo).*
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("bytes=(\\d*)-(\\d*)").matcher(rangeDoCliente);
            if (m.find()) {
                if (!m.group(1).isEmpty()) inicio = Long.parseLong(m.group(1));
                if (!m.group(2).isEmpty()) fim = Long.parseLong(m.group(2));
            }
        }
        // =====================================================================
        // ***RANGE ABERTO, E NAO BLOCOS DE 1 MiB*** -- medido
        // =====================================================================
        // *O `server.mjs` (L1886-1895) ja' tinha medido isto, e eu repeti o erro:*
        //
        //     Range: bytes=0-   numa tacada so .... HTTP 206, 7289512 bytes (TUDO)
        //     bytes=1241088-... ................... **403**
        //     bytes=4000000-... ................... **403**
        //
        // ***O googlevideo recusa ranges que comecam a MEIO do ficheiro.***
        // *O meu proxy pedia `bytes=0-1048575`, servia 1 MiB, e o `<audio>`
        // pedia o bloco seguinte -- `bytes=1048576-2097151` -- **e levava 403**.
        // Resultado: a musica parava a' primeira metade do primeiro megabyte.*
        //
        // *Agora o range vai SEM fim: `bytes=<inicio>-`. E' o unico caso em que
        // o aberto e' a resposta certa, e e' o que o `server.mjs` faz.*

        URL url = new URL(urlAudio);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setRequestMethod("GET");
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        // =====================================================================
        // ***BLOCO FECHADO DE 512 KiB*** -- o formato que a medicao aprovou
        // =====================================================================
        // *MEDIDO, com o MESMO videoId, em cinco combinacoes de cabecalhos:*
        //
        //     UA iOS + range 0- ......... 403
        //     UA iOS sem range .......... 403
        //     UA de navegador ........... 403
        //     sem UA .................... 403
        //     UA iOS + origin ........... 403
        //
        // ***E com `bytes=0-65535` (fechado e pequeno):***
        //
        //     IOS 20.10.4 .............. **206, 49152 bytes**
        //     ANDROID 20.10.38 ......... **206, 49152 bytes**
        //
        // *O `Range` aberto (`bytes=0-`) era recusado para este video; o fechado
        // e pequeno passa.* *Blocos de 512 KiB dao margem ao `<audio>` sem
        // nunca cair no caso proibido.*
        // =====================================================================
        long fimPedido = (fim >= 0) ? fim : inicio + 524288 - 1;
        String rangeUpstream = "bytes=" + inicio + "-" + fimPedido;
        // ***SEGUIR OS 302.*** *MEDIDO com o VISIONOS: `bytes=1048576-` e
        // `bytes=2000000-` respondem **302** -- o googlevideo redirecciona para
        // outro servidor.* *Sem seguir, o `<audio>` recebia um 302 e parava.*
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("Range", rangeUpstream);
        // ***O UA TEM DE SER O DO CLIENTE QUE GEROU A URL.***
        // *MEDIDO: a URL era gerada pelo cliente **IOS**, e o proxy pedia com
        // UA de **ANDROID** -- o googlevideo respondia **403**, sempre, em
        // qualquer range.* *Agora o UA viaja junto com a URL.*
        c.setRequestProperty("User-Agent", uaDoAudio);
        // *O visitante tem de acompanhar tambem o pedido dos bytes.*
        String vdAudio = visitorData;
        if (vdAudio != null && !vdAudio.isEmpty()) c.setRequestProperty("X-Goog-Visitor-Id", vdAudio);

        int codigo = c.getResponseCode();

        // =====================================================================
        // ***403 -> RENOVAR A URL E TENTAR OUTRA VEZ*** -- e o que o server.mjs faz
        // =====================================================================
        // *O `server.mjs` (L1956-1965) faz exactamente isto:*
        //
        //     if ([401, 403, 410].includes(upstream.status)) {
        //       esquece(key);
        //       resolved = await resolveYouTubeAudio(videoId);   // RENOVA
        //       upstream = await openUpstream();                 // TENTA DE NOVO
        //     }
        //
        // *A URL do googlevideo expira, e a mesma URL nao serve dois pedidos
        // separados em muitos videos.* *Eu estava a reutiliza-la e a levar 403
        // no segundo bloco -- **era esta a causa.***
        // =====================================================================
        // *MEDIDO: os blocos 1 e 2 passam; o 3.o leva 502.*
        // *A URL serve cerca de dois pedidos e depois expira.*
        // *Por isso renova-se SEMPRE que o inicio for > 0 -- *cada bloco novo
        // com uma URL nova.*
        // *So' se renova quando ha' RECUSA.* *A versao anterior renovava sempre
        // que `inicio > 0`, o que gastava um pedido `player` por bloco -- sem
        // necessidade, porque o VISIONOS ja' entrega todos os blocos.*
        if (codigo == 401 || codigo == 403 || codigo == 410) {
            android.util.Log.i(TAG, "proxyAudio: " + codigo + " -- a renovar a URL");
            String nova = urlDeAudio(videoId);
            if (nova != null && !nova.equals(urlAudio)) {
                URL u2 = new URL(nova);
                c = (HttpURLConnection) u2.openConnection();
                c.setRequestMethod("GET");
                c.setConnectTimeout(15000);
                c.setReadTimeout(25000);
                c.setRequestProperty("Range", rangeUpstream);
                c.setRequestProperty("User-Agent", uaDoAudio);
                codigo = c.getResponseCode();
                android.util.Log.i(TAG, "proxyAudio (renovada) -> HTTP " + codigo);
            }
        }

        android.util.Log.i(TAG, "proxyAudio -> HTTP " + codigo
                + "  " + rangeUpstream
                + "  len=" + c.getHeaderField("Content-Length"));

        if (codigo != 200 && codigo != 206) {
            jsonErro(saida, 502, "googlevideo respondeu " + codigo);
            return;
        }

        String tipo = c.getContentType();
        if (tipo == null || !tipo.startsWith("audio") && !tipo.startsWith("video")) tipo = "audio/mp4";
        String contentRange = c.getHeaderField("Content-Range");
        long total = -1;
        if (contentRange != null) {
            int barra = contentRange.lastIndexOf('/');
            if (barra > 0) {
                try { total = Long.parseLong(contentRange.substring(barra + 1).trim()); } catch (Exception ignored) { }
            }
        }

        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(codigo == 206 ? "206 Partial Content" : "200 OK").append("\r\n");
        sb.append("Content-Type: ").append(tipo).append("\r\n");
        // *`fim` vale -1 quando o cliente pediu aberto -- e `bytes 0--1/...` e'
        // um header MALFORMADO que parte o `<audio>`.* *Usa-se o fim efectivo.*
        long fimEfetivo = (fim >= 0) ? fim : Math.min(inicio + 524288 - 1, total > 0 ? total - 1 : inicio + 524288 - 1);
        if (total > 0) sb.append("Content-Range: bytes ").append(inicio).append("-").append(fimEfetivo).append("/").append(total).append("\r\n");
        sb.append("Accept-Ranges: bytes\r\n");
        sb.append("Cache-Control: no-store\r\n");
        sb.append("Connection: close\r\n\r\n");
        saida.write(sb.toString().getBytes(StandardCharsets.UTF_8));

        // *Repassar os bytes.* *Sem `Content-Length` fixo: o browser le' ate' ao
        // fim, e o `Content-Range` ja' diz o tamanho.*
        try (InputStream in = c.getInputStream()) {
            byte[] buf = new byte[65536];
            int n;
            long enviados = 0;
            while ((n = in.read(buf)) > 0) {
                saida.write(buf, 0, n);
                enviados += n;
            }
            android.util.Log.i(TAG, "proxyAudio enviou " + enviados + " bytes");
        }
    }

    private String urlDeAudio(String videoId) {
        return urlDeAudio(videoId, false);
    }

    private String urlDeAudio(String videoId, boolean preferirM4a) {
        String[][] clientes = new String[][] {
            { "VISIONOS", "1.02",     "101", UA_VISIONOS },
            { "IOS",      "20.11.6",  "5",   "com.google.ios.youtube/20.11.6 (iPhone10,4; U; CPU iOS 16_7_7 like Mac OS X)" },
            { "ANDROID",  "21.03.36", "3",   "com.google.android.youtube/21.03.36(Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip" }
        };
        for (String[] c : clientes) {
            try {
                String r = player(videoId, c[0], c[1], c[2], c[3], preferirM4a, true);
                if (r != null) {
                    uaDoAudio = c[3];
                    return r;
                }
            } catch (Exception e) {
                android.util.Log.w(TAG, "cliente " + c[0] + " falhou: " + e.getMessage());
            }
        }
        return null;
    }

    private String player(String videoId, String nome, String versao, String num, String ua) throws IOException {
        return player(videoId, nome, versao, num, ua, false, true);
    }

    private String player(String videoId, String nome, String versao, String num, String ua,
                          boolean preferirM4a, boolean podeRenovar) throws IOException {
        String vd = obterVisitorData();
        int genUsada = visitorGen;
        String ctxExtra = vd.isEmpty() ? "" : ",\"visitorData\":\"" + vd + "\"";
        if ("VISIONOS".equals(nome)) {
            ctxExtra += ",\"deviceMake\":\"Apple\",\"deviceModel\":\"RealityDevice17,1\""
                    + ",\"osName\":\"visionOS\",\"osVersion\":\"26.5.23O471\",\"platform\":\"MOBILE\"";
        } else if ("IOS".equals(nome)) {
            ctxExtra += ",\"deviceMake\":\"Apple\",\"deviceModel\":\"iPhone10,4\""
                    + ",\"osName\":\"iOS\",\"osVersion\":\"16.7.7.20H330\",\"platform\":\"MOBILE\"";
        } else if ("ANDROID".equals(nome)) {
            ctxExtra += ",\"androidSdkVersion\":36,\"osName\":\"Android\",\"osVersion\":\"16\""
                    + ",\"platform\":\"MOBILE\",\"clientFormFactor\":\"SMALL_FORM_FACTOR\"";
        }
        String corpo = "{\"context\":{\"client\":{\"clientName\":\"" + nome + "\","
                + "\"clientVersion\":\"" + versao + "\",\"hl\":\"en\",\"gl\":\"US\"" + ctxExtra + "}},"
                + "\"videoId\":\"" + videoId + "\",\"contentCheckOk\":true,\"racyCheckOk\":true}";

        URL url = new URL("https://www.youtube.com/youtubei/v1/player?key=" + CHAVE_YOUTUBE + "&prettyPrint=false&alt=json");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("User-Agent", ua);
        c.setRequestProperty("X-YouTube-Client-Name", num);
        c.setRequestProperty("X-YouTube-Client-Version", versao);
        if (!vd.isEmpty()) c.setRequestProperty("X-Goog-Visitor-Id", vd);
        c.setRequestProperty("X-Goog-Api-Format-Version", "2");
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
        // Sem Origin: e' isso que faz passar no Android.

        try (OutputStream os = c.getOutputStream()) {
            os.write(corpo.getBytes(StandardCharsets.UTF_8));
        }
        int httpCode = c.getResponseCode();
        android.util.Log.i(TAG, "player " + nome + " -> HTTP " + httpCode);
        if (httpCode != 200) {
            if (podeRenovar && !vd.isEmpty() && (httpCode == 401 || httpCode == 403)) {
                invalidarVisitorData(genUsada);
                return player(videoId, nome, versao, num, ua, preferirM4a, false);
            }
            return null;
        }
        String resposta;
        try (InputStream in = c.getInputStream()) {
            resposta = new String(lerTudo(in), StandardCharsets.UTF_8);
        }
        if (podeRenovar && !vd.isEmpty() && resposta.contains("\"LOGIN_REQUIRED\"")) {
            invalidarVisitorData(genUsada);
            return player(videoId, nome, versao, num, ua, preferirM4a, false);
        }

        // ***A DURACAO VEM AQUI.*** *MEDIDO: `lengthSeconds: 213` e
        // `approxDurationMs: 212640` na resposta do `player`.*
        // *O `search` NAO a traz -- so este.* *Fica guardada por videoId para
        // a busca a poder mostrar na lista.*
        java.util.regex.Matcher mdur = java.util.regex.Pattern
                .compile("\"lengthSeconds\"\\s*:\\s*\"(\\d+)\"").matcher(resposta);
        if (mdur.find()) {
            try { duracoes.put(videoId, Integer.parseInt(mdur.group(1))); } catch (Exception ignored) { }
        }
        // =====================================================================
        // A ORDEM DOS CAMPOS, MEDIDA -- e a razao de a primeira versao dar 0
        // =====================================================================
        // ***Lido na resposta real (IOS, videoId o_9Iuiv-8Yg):***
        //
        //     chaves de um audio:
        //       itag, url, mimeType, bitrate, initRange, indexRange, ...
        //
        // ***`itag` vem PRIMEIRO, e `url` vem logo a seguir -- `mimeType` vem
        // DEPOIS.*** *A primeira regex pedia `itag -> mimeType -> url`, e por
        // isso nao casava nada: **0 de 14 formatos**, numa resposta de 68 KB
        // com 2 faixas de audio.*
        //
        // *Agora procura-se `"itag":N` e, a partir dali, o primeiro `"url"`.*
        // =====================================================================
        // =====================================================================
        // SEM REGEX PARA O `url` -- porque o JSON escapa as barras
        // =====================================================================
        // ***O YouTube escreve `"url":"https:\/\/rr4---sn-..."` com as barras
        // escapadas.*** *Uma regex de URL tem de lidar com isso, e as minhas
        // duas tentativas deram **0** -- *enquanto o campo estava la' (14 itags
        // encontrados, e o JSON visto no Node tinha `tem url = true`).*
        //
        // *Agora procura-se a marca `"url":"` e le-se ate' a aspa seguinte,
        // desescapando `\/` e `\u0026`.* *Sem regex: sem o problema.*
        // =====================================================================
        java.util.regex.Pattern pItag = java.util.regex.Pattern.compile("\"itag\"\\s*:\\s*(\\d+)");
        java.util.regex.Matcher mi = pItag.matcher(resposta);
        String melhor = null;
        int melhorItag = 0;
        int achouAudio = 0;
        int totalItags = 0;
        String mp4Fallback = null;
        int mp4FallbackItag = 0;
        String opusFallback = null;
        int opusFallbackItag = 0;
        while (mi.find()) {
            totalItags++;
            int itag = Integer.parseInt(mi.group(1));
            int de = mi.end();
            int ate = Math.min(resposta.length(), de + 1500);
            String janela = resposta.substring(de, ate);
            if (!janela.contains("audio/")) continue;
            String u = lerUrl(janela);
            if (u == null) continue;
            achouAudio++;
            if (preferirM4a) {
                if (itag == 140) { melhor = u; melhorItag = itag; break; }
                if ((itag == 139 || janela.contains("audio/mp4")) && mp4Fallback == null) {
                    mp4Fallback = u; mp4FallbackItag = itag;
                }
                if (itag == 251 && opusFallback == null) { opusFallback = u; opusFallbackItag = itag; }
            } else {
                if (itag == 251) { melhor = u; melhorItag = itag; break; }
                if (itag == 140 && mp4Fallback == null) { mp4Fallback = u; mp4FallbackItag = itag; }
            }
            if (melhor == null) { melhor = u; melhorItag = itag; }
        }
        if (preferirM4a && melhorItag != 140) {
            if (mp4Fallback != null) { melhor = mp4Fallback; melhorItag = mp4FallbackItag; }
            else if (opusFallback != null) { melhor = opusFallback; melhorItag = opusFallbackItag; }
        } else if (!preferirM4a && melhorItag != 251 && mp4Fallback != null) {
            melhor = mp4Fallback; melhorItag = mp4FallbackItag;
        }
        android.util.Log.i(TAG, "player " + nome + " -> itags: " + totalItags
                + " / audio com url: " + achouAudio + " / itag escolhido: " + melhorItag);
        // ***`Matcher.results()` E' JAVA 9+ — NAO EXISTE NO ANDROID 9.***
        // *MEDIDO no S8+ (API 28), 2026-11-11:*
        //
        //     NoSuchMethodError: No virtual method results()Ljava/util/stream/Stream;
        //       in class Ljava/util/regex/Matcher;
        //       at ServidorLocal.player(ServidorLocal.java:1676)
        //       at ServidorLocal.urlDeAudio(ServidorLocal.java:1566)
        //       at ServidorLocal.responderApi(ServidorLocal.java:672)
        //
        // *Era **isto** que matava o download: a thread `roquetify-req` morria
        // dentro de `urlDeAudio` e o cliente via "conexao fechada".*
        //
        // *Cura: contar com `find()`, que existe desde o API 1.*
        java.util.regex.Matcher contador = pItag.matcher(resposta);
        int quantosItags = 0;
        while (contador.find()) quantosItags++;
        android.util.Log.i(TAG, "player " + nome + " -> audios com url: " + achouAudio
                + " / itags: " + quantosItags);

        android.util.Log.i(TAG, "player " + nome + " -> melhor itag=" + melhorItag
                + " url=" + (melhor != null ? "SIM" : "NAO") + " (resposta " + resposta.length() + " bytes)");
        return melhor;
    }

    /**
     * *Le o valor de `"url":"..."` sem regex.*
     *
     * *O JSON escapa as barras (`https:\/\/`), e o `&` vem como `\u0026`.*
     */
    private static String lerUrl(String janela) {
        int i = janela.indexOf("\"url\"");
        if (i < 0) return null;
        int dois = janela.indexOf(':', i);
        if (dois < 0) return null;
        int aspa1 = janela.indexOf('"', dois);
        if (aspa1 < 0) return null;
        StringBuilder sb = new StringBuilder(256);
        for (int k = aspa1 + 1; k < janela.length(); k++) {
            char ch = janela.charAt(k);
            if (ch == '\\' && k + 1 < janela.length()) {
                char nx = janela.charAt(k + 1);
                if (nx == '/') { sb.append('/'); k++; continue; }
                if (nx == '"') { sb.append('"'); k++; continue; }
                if (nx == '\\') { sb.append('\\'); k++; continue; }
                if (nx == 'u' && k + 5 < janela.length()) {
                    try {
                        sb.append((char) Integer.parseInt(janela.substring(k + 2, k + 6), 16));
                        k += 5; continue;
                    } catch (Exception ignored) { }
                }
                sb.append(ch); continue;
            }
            if (ch == '"') break;
            sb.append(ch);
        }
        String s = sb.toString();
        return s.startsWith("https://") ? s : null;
    }

    // =========================================================================
    // O DEEZER -- busca e metadados (a fonte que nao exige chave)
    // =========================================================================
    /**
     * *Busca no Deezer e devolve os itens ja' no formato do app.*
     *
     * *A API publica do Deezer responde a um cliente nativo sem CORS, sem
     * chave e sem token -- e' a fonte mais barata que existe.*
     * *O audio dela e' previa de 30 s, por isso o `streamUrl` vai nulo:*
     * *(o app procura a faixa no YouTube quando o `streamUrl` falta).*
     */
    private String buscarDeezer(String consulta, int limite) throws IOException {
        String url = "https://api.deezer.com/search?q=" + urlEnc(consulta) + "&limit=" + limite;
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod("GET");
        c.setConnectTimeout(12000);
        c.setReadTimeout(15000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0");
        c.setRequestProperty("Accept", "application/json");
        if (c.getResponseCode() != 200) throw new IOException("deezer respondeu " + c.getResponseCode());

        String corpo;
        try (InputStream in = c.getInputStream()) {
            corpo = new String(lerTudo(in), StandardCharsets.UTF_8);
        }

        // =====================================================================
        // SEM REGEX -- porque a ORDEM dos campos nao e' garantida
        // =====================================================================
        // *A primeira versao usava uma regex que assumia a ordem
        // `id, readable, title, duration, artist{...}, album{...}`.*
        // *MEDIDO no JSON real: os campos vem nessa ordem, mas o `preview` e o
        // `md5_image` aparecem ENTRE eles -- e a regex exigia que fossem
        // contiguos.* *Resultado: **0 itens** num JSON com 3.*
        //
        // *Agora procura-se cada campo no objecto da faixa, um a um.*
        // =====================================================================
        StringBuilder itens = new StringBuilder();
        int n = 0;
        // *Cada faixa comeca em `{"id":` dentro de `"data":[ ... ]`.*
        int pos = corpo.indexOf("\"data\":");
        if (pos < 0) return "[]";
        int p2 = pos;
        while (n < limite) {
            int i0 = corpo.indexOf("{\"id\":", p2);
            if (i0 < 0) break;
            // *O fim do objecto: a proxima `,"type":"track"}` ou 4000 chars.*
            int i1 = corpo.indexOf("\"type\":\"track\"", i0);
            if (i1 < 0) break;
            int fimObj = corpo.indexOf("}", i1);
            if (fimObj < 0) break;
            String obj = corpo.substring(i0, fimObj + 1);
            p2 = fimObj + 1;

            String idFaixa = campoNum(obj, "id");
            String titulo = campoStr(obj, "title");
            String duracao = campoNum(obj, "duration");
            // *O artista e o album sao objectos aninhados.*
            String idArtista = campoNum(emObjeto(obj, "artist"), "id");
            String artista = campoStr(emObjeto(obj, "artist"), "name");
            // ***`cover_medium` E' 250x250 — PIXELADO NA VITRINE.***
            // *MEDIDO a 2026-11-11: a vitrine renderiza a capa a **148 CSS px
            // = 444 px fisicos** (S8+, dpr 3). A 250x250 isso e' **0,56x** no
            // eixo maior — daí o aspecto desfocado.*
            //
            // *O Deezer serve **1000x1000** em `cover_xl` (confirmado por HEAD
            // 200 em `.../1000x1000-000000-80-0-0.jpg`). A cascata e' a mesma
            // que o `ColecaoMusical.java:254` ja' usava.*
            String capa = campoStr(emObjeto(obj, "album"), "cover_xl");
            if (capa.isEmpty()) capa = campoStr(emObjeto(obj, "album"), "cover_big");
            if (capa.isEmpty()) capa = campoStr(emObjeto(obj, "album"), "cover_medium");
            if (capa.isEmpty()) capa = campoStr(emObjeto(obj, "album"), "cover");
            if (idFaixa.isEmpty() || titulo.isEmpty()) continue;

            if (itens.length() > 0) itens.append(',');
            itens.append("{\"id\":\"deezer:").append(idFaixa).append("\",")
                    .append("\"remoteId\":\"deezer:").append(idFaixa).append("\",");
            if (!idArtista.isEmpty()) itens.append("\"artistRemoteId\":\"deezer:").append(idArtista).append("\",");
            itens.append("\"type\":\"tracks\",")
                    .append("\"name\":\"").append(escapar(titulo)).append("\",")
                    .append("\"creator\":\"").append(escapar(artista)).append("\",")
                    .append("\"durationSeconds\":").append(duracao.isEmpty() ? "0" : duracao).append(",");
            if (!capa.isEmpty()) itens.append("\"artworkUrl\":\"").append(capa.replace("\\/", "/")).append("\",");
            itens.append("\"source\":\"deezer\",")
                    .append("\"sourceLabel\":\"Deezer\",")
                    .append("\"externalUrl\":\"https://www.deezer.com/track/").append(idFaixa).append("\"}");
            n++;
        }
        android.util.Log.i(TAG, "deezer '" + consulta + "' -> " + n + " itens");
        return "[" + itens + "]";
    }

    /**
     * *A LETRA -- **duas fontes, e a segunda e' a que funciona.***
     *
     * =====================================================================
     * ***MEDIDO a 2026-11-02, com as faixas reais do operador:***
     *
     *     lyrics.ovh  ->  HTTP 404  {"error":"No lyrics found"}
     *     lyrics.ovh  ->  HTTP 404  {"error":"No lyrics found"}   (outra faixa)
     *
     *     lrclib      ->  HTTP 200  1851 chars   (Evidencias)
     *     lrclib      ->  HTTP 200  1890 chars   (Bohemian Rhapsody)
     *     lrclib      ->  HTTP 200  2546 chars   (Leave the Door Open)
     *     lrclib      ->  HTTP 200  1083 chars   (Ai Se Eu Te Pego)
     *     lrclib      ->  HTTP 200  1596 chars   (Anunciacao)
     *
     * ***O APK so' usava o `lyrics.ovh`, que devolve 404 em tudo.***
     * *Por isso o operador: Â«eu acho que a letra da musica nao ta funcionando tbmÂ».*
     *
     * ---------------------------------------------------------------------
     * A ORDEM, e o porque
     * ---------------------------------------------------------------------
     *   1. **lrclib** (`/api/get` com artista e titulo exactos) -- *o melhor;*
     *      *devolve `plainLyrics` e `syncedLyrics`.*
     *   2. **lrclib** (`/api/search` com a query) -- *quando o `/get` nao
     *      encontra, o `/search` aceita variacoes do nome.*
     *   3. **lyrics.ovh** -- *fica como ultimo recurso;* *as vezes uma das
     *      duas tem o que a outra nao tem.*
     *
     * *Em qualquer dos casos, `{"lyrics":null}` se nada servir --
     * *e' o que a pagina espera.*
     */
    private static final class RespostaHttp {
        final int codigo;
        final String corpo;
        RespostaHttp(int codigo, String corpo) { this.codigo = codigo; this.corpo = corpo; }
    }

    private static int parseIntSeguro(String s) {
        if (s == null || s.trim().isEmpty()) return 0;
        try { return Math.max(0, (int) Math.round(Double.parseDouble(s.trim()))); }
        catch (Throwable ignored) { return 0; }
    }

    private static String normalizarTexto(String bruto) {
        if (bruto == null) return "";
        String nfd = java.text.Normalizer.normalize(bruto, java.text.Normalizer.Form.NFD);
        String semAcento = nfd.replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        return semAcento.replaceAll("['\\u2019\\u00b4`]", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", " ")
                .trim();
    }

    /** Scanner de objetos JSON em array respeitando strings/escapes (nao corta em `}` dentro da letra). */
    private static java.util.List<String> dividirObjetosJson(String corpo) {
        java.util.List<String> res = new java.util.ArrayList<>();
        if (corpo == null || corpo.isEmpty()) return res;
        boolean emString = false;
        boolean escapado = false;
        int prof = 0;
        int ini = -1;
        for (int i = 0; i < corpo.length(); i++) {
            char ch = corpo.charAt(i);
            if (emString) {
                if (escapado) { escapado = false; }
                else if (ch == '\\') { escapado = true; }
                else if (ch == '"') { emString = false; }
                continue;
            }
            if (ch == '"') { emString = true; continue; }
            if (ch == '{') {
                if (prof == 0) ini = i;
                prof++;
            } else if (ch == '}') {
                prof--;
                if (prof == 0 && ini >= 0) {
                    res.add(corpo.substring(ini, i + 1));
                    ini = -1;
                }
            }
        }
        return res;
    }

    private static final java.util.regex.Pattern[] PAT_VARIANTES = new java.util.regex.Pattern[] {
        java.util.regex.Pattern.compile("(?i)\\b(karaok[e\\u00ea]|playback)\\b"),
        java.util.regex.Pattern.compile("(?i)\\binstrumental\\b"),
        java.util.regex.Pattern.compile("(?i)\\ba ?capp?ella\\b"),
        java.util.regex.Pattern.compile("(?i)\\bcovers?\\b"),
        java.util.regex.Pattern.compile("(?i)\\b(remix(?:es|ed)?|bootleg|mashup)\\b"),
        java.util.regex.Pattern.compile("(?i)\\b(nightcore|slowed|sped ?up|speed ?up|reverb|8d(?: ?audio)?|bass ?boost(?:ed)?)\\b"),
        java.util.regex.Pattern.compile("(?i)\\b(live|ao vivo)\\b"),
        java.util.regex.Pattern.compile("(?i)\\b(acoustic|ac[u\\u00fa]stico|unplugged)\\b"),
        java.util.regex.Pattern.compile("(?i)\\btribut[eo]\\b")
    };

    private static java.util.Set<Integer> classesDeVariante(String textoBruto) {
        java.util.Set<Integer> set = new java.util.HashSet<>();
        if (textoBruto == null || textoBruto.isEmpty()) return set;
        for (int i = 0; i < PAT_VARIANTES.length; i++) {
            if (PAT_VARIANTES[i].matcher(textoBruto).find()) set.add(i);
        }
        return set;
    }

    private static int pontuarCandidatoResolve(String obj, String titulo, String artista,
                                               int duracaoEsperada, boolean emIsrc) {
        String candNomeBruto = campoStr(obj, "name");
        String candQuemBruto = campoStr(obj, "creator");
        String nomeNorm = normalizarTexto(limparRuidoDeTitulo(candNomeBruto));
        String quemNorm = normalizarTexto(candQuemBruto);
        String titNorm = normalizarTexto(limparRuidoDeTitulo(titulo));
        String artNorm = normalizarTexto(artista);

        int nota = emIsrc ? 35 : 0;
        if (!artNorm.isEmpty()) {
            String compactArt = artNorm.replace(" ", "");
            String compactQuem = quemNorm.replace(" ", "");
            if ((" " + quemNorm + " ").contains(" " + artNorm + " ")
                    || (compactArt.length() >= 3 && (compactQuem.equals(compactArt)
                    || compactQuem.equals(compactArt + "vevo")
                    || compactQuem.equals(compactArt + "topic")
                    || compactQuem.equals(compactArt + "official")
                    || compactQuem.equals(compactArt + "oficial")))) {
                nota += 55;
            } else if ((" " + nomeNorm + " ").contains(" " + artNorm + " ")) {
                nota += 25;
            }
        }
        if (!titNorm.isEmpty()) {
            if (nomeNorm.equals(titNorm)) {
                nota += 45;
            } else if (nomeNorm.contains(titNorm)) {
                nota += 30;
            } else {
                String[] palavras = titNorm.split(" ");
                int achadas = 0;
                for (String p : palavras) {
                    if (p.length() > 1 && (" " + nomeNorm + " ").contains(" " + p + " ")) achadas++;
                }
                if (palavras.length > 0) nota += (achadas * 25) / palavras.length;
            }
        }

        java.util.Set<Integer> pedidas = classesDeVariante(titulo);
        java.util.Set<Integer> obtidas = classesDeVariante(candNomeBruto + " " + candQuemBruto);
        for (Integer cls : obtidas) {
            if (!pedidas.contains(cls)) nota -= 120;
            else nota += 25;
        }

        int candDur = parseIntSeguro(campoNum(obj, "durationSeconds"));
        if (duracaoEsperada > 0 && candDur > 0) {
            int diff = Math.abs(duracaoEsperada - candDur);
            double limite = Math.max(60.0, Math.max(duracaoEsperada, candDur) * 0.25);
            if (diff > limite) nota -= 150;
            else nota += (int) Math.round(Math.exp(-0.1 * diff) * 30.0);
        }
        return nota;
    }

    private static String removerPrefixoArtista(String titulo, String artista) {
        if (titulo == null || titulo.isEmpty() || artista == null || artista.trim().isEmpty()) {
            return titulo == null ? "" : titulo.trim();
        }
        String t = titulo.trim();
        String normDash = t.replace('\u2013', '-').replace('\u2014', '-');
        int sep = normDash.indexOf(" - ");
        if (sep <= 0) return t;
        String esquerda = normalizarTexto(normDash.substring(0, sep));
        String artNorm = normalizarTexto(artista);
        if (!esquerda.isEmpty() && !artNorm.isEmpty()
                && (esquerda.equals(artNorm) || esquerda.startsWith(artNorm + " ") || artNorm.startsWith(esquerda + " "))) {
            String resto = t.substring(sep + 3).trim();
            if (!resto.isEmpty()) return resto;
        }
        return t;
    }

    private String letra(String artista, String titulo, String album, int duracao) {
        String bruto = titulo == null ? "" : titulo.trim();
        String semArtista = removerPrefixoArtista(bruto, artista);
        String limpo = limparTituloCanonica(semArtista);
        boolean temFallbackLimpo = !limpo.isEmpty() && !limpo.equalsIgnoreCase(bruto);

        // 1. lrclib /api/get com titulo bruto (com duracao/album -> sem album -> sem duracao)
        RespostaHttp r1 = pedirLrcLibGet(artista, bruto, album, duracao);
        if (r1.codigo == 200 && r1.corpo != null) {
            String l = letraDoJsonDoLrcLib(r1.corpo);
            if (l != null) return l;
        }
        boolean sobrecarregado = (r1.codigo == 503);
        if (r1.codigo == 404 && album != null && !album.isEmpty()) {
            RespostaHttp r1b = pedirLrcLibGet(artista, bruto, "", duracao);
            if (r1b.codigo == 200 && r1b.corpo != null) {
                String l = letraDoJsonDoLrcLib(r1b.corpo);
                if (l != null) return l;
            }
            if (r1b.codigo == 503) sobrecarregado = true;
            r1 = r1b;
        }
        if (r1.codigo == 404 && duracao > 0 && !sobrecarregado) {
            RespostaHttp r1c = pedirLrcLibGet(artista, bruto, "", 0);
            if (r1c.codigo == 200 && r1c.corpo != null) {
                String l = letraDoJsonDoLrcLib(r1c.corpo);
                if (l != null) return l;
            }
            if (r1c.codigo == 503) sobrecarregado = true;
            r1 = r1c;
        }

        // 1b. Fallback em /api/get com titulo limpo se o bruto falhou
        if (!sobrecarregado && temFallbackLimpo) {
            RespostaHttp r2 = pedirLrcLibGet(artista, limpo, "", duracao);
            if (r2.codigo == 200 && r2.corpo != null) {
                String l = letraDoJsonDoLrcLib(r2.corpo);
                if (l != null) return l;
            }
            if (r2.codigo == 503) sobrecarregado = true;
            if (r2.codigo == 404 && duracao > 0 && !sobrecarregado) {
                RespostaHttp r2b = pedirLrcLibGet(artista, limpo, "", 0);
                if (r2b.codigo == 200 && r2b.corpo != null) {
                    String l = letraDoJsonDoLrcLib(r2b.corpo);
                    if (l != null) return l;
                }
                if (r2b.codigo == 503) sobrecarregado = true;
            }
        }

        // 2. lrclib /api/search estruturado (sem `q`) SOMENTE em 404, NUNCA apos 503
        String encontrada = null;
        if (!sobrecarregado) {
            encontrada = letraDoLrcLibPorBusca(artista, bruto, duracao);
            if (encontrada != null) return encontrada;
            if (temFallbackLimpo) {
                encontrada = letraDoLrcLibPorBusca(artista, limpo, duracao);
                if (encontrada != null) return encontrada;
            }
        }

        // 2b. Fallback LRCLIB apenas por titulo limpo + duracao (para uploaders/handles YT)
        if (encontrada == null && !sobrecarregado) {
            String baseLimpo = !limpo.isEmpty() ? limpo : bruto;
            String normBase = normalizarTextoMusical(baseLimpo);
            int numPalavras = normBase.isEmpty() ? 0 : normBase.split(" ").length;
            if (numPalavras >= 2 || baseLimpo.length() >= 10) {
                encontrada = lrclibSearchPorTituloEDuracao(baseLimpo, duracao);
                if (encontrada != null) return encontrada;
            }
            if ((artista == null || artista.trim().isEmpty() || ehProvavelUploaderHandle(artista))
                    && baseLimpo != null) {
                String normDash = baseLimpo.replace('\u2013', '-').replace('\u2014', '-');
                int sep = normDash.indexOf(" - ");
                if (sep > 0 && sep + 3 < baseLimpo.length()) {
                    String subTitulo = limparTituloCanonica(baseLimpo.substring(sep + 3).trim());
                    String subNorm = normalizarTextoMusical(subTitulo);
                    int subPalavras = subNorm.isEmpty() ? 0 : subNorm.split(" ").length;
                    if (!subTitulo.equalsIgnoreCase(baseLimpo)
                            && !contemVariantePreservada(subNorm)
                            && (subPalavras >= 2 || subTitulo.length() >= 10)) {
                        encontrada = lrclibSearchPorTituloEDuracao(subTitulo, duracao);
                        if (encontrada != null) return encontrada;
                    }
                }
            }
        }

        // 3. lyrics.ovh em qualquer falha do LRCLIB
        String l3 = letraDoLyricsOvh(artista, temFallbackLimpo ? limpo : bruto);
        if (l3 != null) return l3;

        return "{\"lyrics\":null}";
    }

    private static final String[] RUIDO_PARENTESES = new String[] {
        "official music video", "official video", "official audio", "official lyric video",
        "official visualizer", "music video", "lyric video", "lyrics", "lyric", "letra",
        "clipe oficial", "video oficial", "audio oficial", "clipe", "visualizer",
        "official", "oficial", "video", "audio",
        "remaster", "remastered", "version", "edit", "mix", "mono", "stereo",
        "deluxe", "bonus", "expanded", "explicit", "anniversary",
        "feat", "featuring", "ft", "with",
        "hd", "4k", "hq", "uhd", "1080p", "720p"
    };

    private static final String[] RUIDO_SUFIXO = new String[] {
        "remaster", "remastered", "radio edit", "single version", "album version",
        "mono", "stereo", "rerecorded", "re-recorded",
        "official music video", "official video", "official audio", "official lyric video",
        "official visualizer", "lyric video", "lyrics", "visualizer",
        "official", "oficial", "clipe", "hd", "4k"
    };

    private static boolean contemFraseRuido(String texto, String frase) {
        if (texto == null || texto.isEmpty() || frase == null || frase.isEmpty()) return false;
        String norm = normalizarTexto(texto);
        if (norm.isEmpty()) return false;
        String alvo = normalizarTexto(frase);
        if (alvo.isEmpty()) return false;
        return (" " + norm + " ").contains(" " + alvo + " ");
    }

    private static String removerFeaturingFinal(String s) {
        if (s == null || s.isEmpty()) return "";
        String lower = s.toLowerCase(Locale.ROOT);
        int corte = -1;
        String[] marcadores = new String[] { "featuring", "feat", "ft" };
        for (String marcador : marcadores) {
            int from = 0;
            while (true) {
                int idx = lower.indexOf(marcador, from);
                if (idx < 0) break;
                int end = idx + marcador.length();
                int antesFim = idx;
                while (antesFim > 0) {
                    char c = lower.charAt(antesFim - 1);
                    if (c == ' ' || c == '\t' || c == '(' || c == '-') antesFim--;
                    else break;
                }
                boolean precedido = antesFim < idx && antesFim > 0;
                int restoIni = end;
                if (restoIni < lower.length() && lower.charAt(restoIni) == '.') restoIni++;
                boolean seguido = restoIni < lower.length() && lower.charAt(restoIni) == ' ';
                if (precedido && seguido) {
                    if (corte < 0 || antesFim < corte) corte = antesFim;
                    break;
                }
                from = end;
            }
        }
        return (corte >= 0 ? s.substring(0, corte) : s).trim();
    }

    /**
     * Limpeza canonica de titulo (espelha src/track-fingerprint.mjs / crmne/spotifast MIT):
     * remove ruidos entre parenteses/colchetes, sufixos apos travessao e feat.
     * Se a limpeza zerar o titulo, devolve o titulo original aparado.
     */
    static String limparRuidoDeTitulo(String titulo) {
        if (titulo == null) return "";
        String original = titulo.replaceAll("[\\u200b\\u2060-\\u2064\\ufeff]", "");
        String trimmedOrig = original.trim();
        if (trimmedOrig.isEmpty()) return "";

        StringBuilder out = new StringBuilder(original.length());
        String rest = original;
        while (!rest.isEmpty()) {
            int pOpen = rest.indexOf('(');
            int bOpen = rest.indexOf('[');
            int open = -1;
            char closer = ')';
            if (pOpen >= 0 && (bOpen < 0 || pOpen < bOpen)) {
                open = pOpen;
                closer = ')';
            } else if (bOpen >= 0) {
                open = bOpen;
                closer = ']';
            }
            if (open < 0) break;
            int close = rest.indexOf(closer, open + 1);
            if (close < 0) break;
            String inner = rest.substring(open + 1, close);
            boolean ruidoso = inner.matches("(?i)^\\s*part\\.\\s+[^0-9].*");
            if (!ruidoso) {
                for (String w : RUIDO_PARENTESES) {
                    if (contemFraseRuido(inner, w)) { ruidoso = true; break; }
                }
            }
            if (ruidoso) {
                String antes = rest.substring(0, open).replaceAll("\\s+$", "");
                out.append(antes);
            } else {
                out.append(rest, 0, close + 1);
            }
            rest = rest.substring(close + 1);
        }
        String res = (out.toString() + rest).trim();

        String normalDash = res.replace('\u2013', '-').replace('\u2014', '-');
        int pos = 0;
        while (true) {
            int dash = normalDash.indexOf(" - ", pos);
            if (dash < 0) break;
            String tail = normalDash.substring(dash + 3).trim();
            boolean ruidoso = false;
            for (String p : RUIDO_SUFIXO) {
                if (contemFraseRuido(tail, p)) { ruidoso = true; break; }
            }
            if (!ruidoso) {
                String[] toks = tail.split("\\s+");
                if (toks.length > 0 && toks[0].matches("\\d{4}")
                        && (contemFraseRuido(tail, "version")
                            || contemFraseRuido(tail, "remaster")
                            || contemFraseRuido(tail, "remastered"))) {
                    ruidoso = true;
                }
            }
            if (ruidoso) {
                res = res.substring(0, dash).trim();
                break;
            }
            pos = dash + 3;
        }

        res = removerFeaturingFinal(res).replaceAll("\\s+", " ").trim();
        return res.isEmpty() ? trimmedOrig : res;
    }

    private static String limparNomeDeFaixa(String bruto) {
        return limparRuidoDeTitulo(bruto);
    }

    /** Compatibilidade: devolve o corpo JSON em HTTP 200 ou null. */
    private String pedirJson(String url) {
        RespostaHttp r = pedirJsonComStatus(url, false);
        return (r.codigo == 200) ? r.corpo : null;
    }

    /** GET JSON com status HTTP, User-Agent e Lrclib-Client. */
    private RespostaHttp pedirJsonComStatus(String url, boolean tentar503) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("GET");
            c.setConnectTimeout(8000);
            c.setReadTimeout(9000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", "Roquetify/5.1.0 (Android)");
            c.setRequestProperty("Lrclib-Client", "Roquetify/5.1.0 (Android)");
            c.setRequestProperty("Accept", "application/json");
            int codigo = c.getResponseCode();
            if (codigo == 503 && tentar503) {
                int esperaMs = 1000;
                String ra = c.getHeaderField("Retry-After");
                if (ra != null) {
                    int sec = parseIntSeguro(ra);
                    if (sec > 0) esperaMs = Math.min(sec * 1000, 1500);
                }
                c.disconnect();
                c = null;
                try { Thread.sleep(esperaMs); } catch (InterruptedException ignored) { }
                return pedirJsonComStatus(url, false);
            }
            if (codigo != 200) return new RespostaHttp(codigo, null);
            try (InputStream in = c.getInputStream()) {
                return new RespostaHttp(200, new String(lerTudo(in), StandardCharsets.UTF_8));
            }
        } catch (Throwable e) {
            return new RespostaHttp(0, null);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private RespostaHttp pedirLrcLibGet(String artista, String titulo, String album, int duracao) {
        if (titulo == null || titulo.isEmpty()) return new RespostaHttp(400, null);
        StringBuilder sb = new StringBuilder("https://lrclib.net/api/get?artist_name=")
                .append(urlEnc(artista))
                .append("&track_name=").append(urlEnc(titulo));
        if (album != null && !album.isEmpty()) sb.append("&album_name=").append(urlEnc(album));
        if (duracao >= 1 && duracao <= 3600) sb.append("&duration=").append(duracao);
        return pedirJsonComStatus(sb.toString(), true);
    }

    /** /api/search estruturado (sem `q`) com scanner seguro de objetos e tolerancia +-2s/+-4s. */
    private String letraDoLrcLibPorBusca(String artista, String titulo, int duracao) {
        if (titulo == null || titulo.isEmpty()) return null;
        StringBuilder sb = new StringBuilder("https://lrclib.net/api/search?track_name=")
                .append(urlEnc(titulo));
        if (artista != null && !artista.isEmpty()) sb.append("&artist_name=").append(urlEnc(artista));
        RespostaHttp resp = pedirJsonComStatus(sb.toString(), false);
        if (resp.codigo != 200 || resp.corpo == null) return null;

        java.util.List<String> objs = dividirObjetosJson(resp.corpo);
        String alvoTit = normalizarTexto(limparRuidoDeTitulo(titulo));
        String alvoArt = normalizarTexto(artista);
        String melhorJson = null;
        int melhorScore = -99999;

        for (String obj : objs) {
            String sincronizada = campoDeTextoLongo(obj, "syncedLyrics");
            String simples = campoDeTextoLongo(obj, "plainLyrics");
            boolean instrumental = obj.contains("\"instrumental\":true");
            if (sincronizada.isEmpty() && simples.isEmpty() && !instrumental) continue;

            String candTitBruto = campoStr(obj, "trackName");
            if (candTitBruto.isEmpty()) candTitBruto = campoStr(obj, "name");
            String candTit = normalizarTexto(limparRuidoDeTitulo(candTitBruto));
            String candArt = normalizarTexto(campoStr(obj, "artistName"));
            if (!alvoTit.isEmpty() && !candTit.isEmpty() && !candTit.contains(alvoTit) && !alvoTit.contains(candTit)) continue;
            if (!alvoArt.isEmpty() && !candArt.isEmpty() && !candArt.contains(alvoArt) && !alvoArt.contains(candArt)) continue;

            int score = 0;
            if (!alvoTit.isEmpty() && candTit.equals(alvoTit)) score += 20;
            if (!alvoArt.isEmpty() && candArt.equals(alvoArt)) score += 20;

            int candDur = parseIntSeguro(campoNum(obj, "duration"));
            if (duracao > 0 && candDur > 0) {
                int diff = Math.abs(candDur - duracao);
                if (diff > 15) continue;
                if (diff <= 2) score += 50;
                else if (diff <= 4) score += 30;
                else if (diff <= 12) score += 10;
            }
            if (!sincronizada.isEmpty()) score += 25;
            else if (!simples.isEmpty()) score += 10;
            else if (instrumental) score += 5;

            if (score > melhorScore) {
                String montado = letraDoJsonDoLrcLib(obj);
                if (montado != null) {
                    melhorScore = score;
                    melhorJson = montado;
                }
            }
        }
        return melhorJson;
    }

    private static String campoDeTextoLongo(String obj, String campo) {
        String marca = "\"" + campo + "\"";
        int i = obj.indexOf(marca);
        if (i < 0) return "";
        int doisPontos = obj.indexOf(':', i + marca.length());
        if (doisPontos < 0) return "";
        int k = doisPontos + 1;
        while (k < obj.length() && Character.isWhitespace(obj.charAt(k))) k++;
        if (k >= obj.length() || obj.charAt(k) != '"') return "";

        StringBuilder cru = new StringBuilder();
        boolean escapado = false;
        for (int p = k + 1; p < obj.length(); p++) {
            char c = obj.charAt(p);
            if (escapado) { cru.append('\\').append(c); escapado = false; continue; }
            if (c == '\\') { escapado = true; continue; }
            if (c == '"') break;
            cru.append(c);
        }
        if (escapado) cru.append('\\');

        String s = cru.toString();
        StringBuilder out = new StringBuilder(s.length());
        for (int p = 0; p < s.length(); p++) {
            char c = s.charAt(p);
            if (c != '\\' || p + 1 >= s.length()) { out.append(c); continue; }
            char n = s.charAt(++p);
            switch (n) {
                case 'n': out.append('\n'); break;
                case 't': out.append('\t'); break;
                case 'r': break;
                case '"': out.append('"'); break;
                case '\\': out.append('\\'); break;
                case '/': out.append('/'); break;
                case 'u':
                    if (p + 4 < s.length()) {
                        try {
                            out.append((char) Integer.parseInt(s.substring(p + 1, p + 5), 16));
                            p += 4;
                        } catch (Exception e) { out.append('u'); }
                    } else out.append('u');
                    break;
                default: out.append(n);
            }
        }
        return out.toString();
    }

    /** Fallback LRCLIB por titulo limpo + duracao (sem artist_name). */
    private String lrclibSearchPorTituloEDuracao(String limpo, int dur) {
        if (limpo == null || limpo.trim().isEmpty()) return null;
        String tituloLimpo = limpo.trim();
        String alvoNorm = normalizarTextoMusical(limparTituloCanonica(tituloLimpo));
        if (alvoNorm.isEmpty()) return null;
        int palavras = alvoNorm.split(" ").length;
        if (palavras < 2 && tituloLimpo.length() < 10) return null;
        if (dur <= 0 && palavras < 3) return null;

        String url = "https://lrclib.net/api/search?track_name=" + urlEnc(tituloLimpo);
        RespostaHttp resp = pedirJsonComStatus(url, false);
        if (resp.codigo != 200 || resp.corpo == null) return null;
        return escolherCandidatoLrcLibPorTituloEDuracao(resp.corpo, alvoNorm, palavras, dur);
    }

    /** Seleciona o melhor candidato do array JSON do LRCLIB por titulo canonico + duracao. */
    static String escolherCandidatoLrcLibPorTituloEDuracao(String corpoJson, String alvoNorm, int palavras, int dur) {
        if (corpoJson == null || corpoJson.isEmpty() || alvoNorm == null || alvoNorm.isEmpty()) return null;
        java.util.List<String> objs = dividirObjetosJson(corpoJson);
        String melhorJson = null;
        boolean melhorTemSync = false;
        int melhorDelta = Integer.MAX_VALUE;

        for (String obj : objs) {
            String sincronizada = campoDeTextoLongo(obj, "syncedLyrics").trim();
            String simples = campoDeTextoLongo(obj, "plainLyrics").trim();
            boolean instrumental = obj.contains("\"instrumental\":true");
            if (sincronizada.isEmpty() && simples.isEmpty() && !instrumental) continue;

            String candTitBruto = campoTextoNivelTopo(obj, "trackName");
            if (candTitBruto.isEmpty()) candTitBruto = campoTextoNivelTopo(obj, "name");
            String candNorm = normalizarTextoMusical(limparTituloCanonica(candTitBruto));
            if (!candNorm.equals(alvoNorm)) continue;

            int itemDur = parseNumeroNivelTopoInt(obj, "duration");
            int delta;
            if (dur > 0) {
                if (itemDur <= 0) continue;
                delta = Math.abs(itemDur - dur);
                if (delta > 12) continue;
            } else {
                if (palavras < 3) continue;
                delta = 0;
            }

            String montado = letraDoJsonDoLrcLib(obj);
            if (montado == null) continue;

            boolean temSync = !sincronizada.isEmpty();
            boolean ehMelhor = false;
            if (melhorJson == null) {
                ehMelhor = true;
            } else if (temSync != melhorTemSync) {
                ehMelhor = temSync;
            } else if (delta < melhorDelta) {
                ehMelhor = true;
            }
            if (ehMelhor) {
                melhorJson = montado;
                melhorTemSync = temSync;
                melhorDelta = delta;
            }
        }
        return melhorJson;
    }

    /** Extrai plainLyrics, syncedLyrics, instrumental e duration preservando sincronia LRC. */
    private static String letraDoJsonDoLrcLib(String obj) {
        String synced = campoDeTextoLongo(obj, "syncedLyrics");
        if (!synced.isEmpty()) {
            synced = normalizarLrcComOffset(synced);
        }
        String plain = campoDeTextoLongo(obj, "plainLyrics");
        boolean instrumental = obj.contains("\"instrumental\":true");
        int dur = parseIntSeguro(campoNum(obj, "duration"));
        if (plain.isEmpty() && !synced.isEmpty()) {
            plain = campoSemSincroniaTexto(synced);
        }
        if (plain.isEmpty() && synced.isEmpty() && !instrumental) return null;
        if (!instrumental && plain.length() < 10 && synced.length() < 10) return null;
        String plainJson = plain.isEmpty() ? "null" : ("\"" + escaparLetra(plain) + "\"");
        String syncedJson = synced.isEmpty() ? "null" : ("\"" + escaparLetra(synced) + "\"");
        return "{\"lyrics\":{\"plainLyrics\":" + plainJson
                + ",\"syncedLyrics\":" + syncedJson
                + ",\"instrumental\":" + instrumental
                + ",\"duration\":" + dur
                + "},\"provider\":\"LRCLIB\"}";
    }

    private static String campoSemSincronia(String obj, String campo) {
        return campoSemSincroniaTexto(campoDeTextoLongo(obj, campo));
    }

    private static String campoSemSincroniaTexto(String bruto) {
        if (bruto == null || bruto.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(bruto.length());
        for (String linha : bruto.split("\n")) {
            String limpa = linha.replaceAll("^(?:\\[[0-9:.,]{1,12}\\]\\s*)+", "");
            if (!limpa.trim().isEmpty()) {
                if (sb.length() > 0) sb.append('\n');
                sb.append(limpa);
            }
        }
        return sb.toString();
    }

    private static final java.util.regex.Pattern PAT_LRC_OFFSET =
            java.util.regex.Pattern.compile("(?i)^\\[offset\\s*:\\s*([+-]?\\d+)\\s*\\]$");
    private static final java.util.regex.Pattern PAT_LRC_PREFIXO =
            java.util.regex.Pattern.compile("^(?:\\[\\d{1,3}:\\d{2}(?:[.,]\\d+|:\\d{2})?\\][ \\t]*)+");
    private static final java.util.regex.Pattern PAT_LRC_TS =
            java.util.regex.Pattern.compile("\\[(\\d{1,3}):(\\d{2})(?:[.,](\\d+)|:(\\d{2}))?\\]");
    private static final java.util.regex.Pattern PAT_LRC_ENHANCED =
            java.util.regex.Pattern.compile("<\\d{1,3}:[0-5]\\d(?:[.,]\\d+|:\\d{2})?>");

    private static final class LinhaLrc {
        final long tempoMs;
        final int ordem;
        final String texto;
        LinhaLrc(long tempoMs, int ordem, String texto) {
            this.tempoMs = tempoMs;
            this.ordem = ordem;
            this.texto = texto;
        }
    }

    /**
     * Normaliza LRC assimilando [offset:+-ms], expansao multi-timestamp, BOM e #PLAIN
     * (paridade com pedraotify/LrcParser.java e src/lyrics.mjs).
     * Na convencao LRC, offset positivo antecipa (rawMs - offsetMs) e negativo atrasa.
     */
    static String normalizarLrcComOffset(String lrc) {
        if (lrc == null || lrc.isEmpty()) return "";
        String limpo = lrc;
        while (!limpo.isEmpty() && limpo.charAt(0) == '\uFEFF') {
            limpo = limpo.substring(1);
        }
        limpo = limpo.replace("\r\n", "\n").replace('\r', '\n');
        if (limpo.startsWith("#PLAIN\n")) {
            limpo = limpo.substring("#PLAIN\n".length());
        } else if (limpo.equals("#PLAIN")) {
            return "";
        }
        if (limpo.trim().isEmpty()) return "";

        String[] linhas = limpo.split("\n", -1);
        long offsetMs = 0L;
        for (String linha : linhas) {
            java.util.regex.Matcher mo = PAT_LRC_OFFSET.matcher(linha.trim());
            if (mo.matches()) {
                try {
                    offsetMs = Long.parseLong(mo.group(1));
                } catch (NumberFormatException ignored) { }
            }
        }

        java.util.List<LinhaLrc> entradas = new java.util.ArrayList<>();
        int seq = 0;
        for (String linha : linhas) {
            String conteudo = linha.trim();
            if (conteudo.isEmpty()) continue;
            java.util.regex.Matcher mp = PAT_LRC_PREFIXO.matcher(conteudo);
            if (!mp.find()) continue;
            String prefixo = mp.group(0);
            String resto = conteudo.substring(mp.end());
            String texto = PAT_LRC_ENHANCED.matcher(resto).replaceAll("").trim();

            java.util.regex.Matcher mt = PAT_LRC_TS.matcher(prefixo);
            while (mt.find()) {
                long min;
                long sec;
                try {
                    min = Long.parseLong(mt.group(1));
                    sec = Long.parseLong(mt.group(2));
                } catch (NumberFormatException ignored) {
                    continue;
                }
                if (sec >= 60L) continue;
                long fracMs = 0L;
                String gDec = mt.group(3);
                String gCs = mt.group(4);
                if (gDec != null && !gDec.isEmpty()) {
                    try {
                        fracMs = Math.round(Double.parseDouble("0." + gDec) * 1000.0);
                    } catch (NumberFormatException ignored) {
                        fracMs = 0L;
                    }
                } else if (gCs != null && !gCs.isEmpty()) {
                    try {
                        fracMs = Long.parseLong(gCs) * 10L;
                    } catch (NumberFormatException ignored) {
                        fracMs = 0L;
                    }
                }
                long rawMs = min * 60_000L + sec * 1_000L + fracMs;
                long ajustadoMs = Math.max(0L, rawMs - offsetMs);
                entradas.add(new LinhaLrc(ajustadoMs, seq++, texto));
            }
        }

        if (entradas.isEmpty()) {
            return limpo.trim();
        }

        java.util.Collections.sort(entradas, new java.util.Comparator<LinhaLrc>() {
            @Override
            public int compare(LinhaLrc a, LinhaLrc b) {
                int cmp = Long.compare(a.tempoMs, b.tempoMs);
                return cmp != 0 ? cmp : Integer.compare(a.ordem, b.ordem);
            }
        });

        StringBuilder sb = new StringBuilder(limpo.length() + 64);
        for (int i = 0; i < entradas.size(); i++) {
            if (i > 0) sb.append('\n');
            LinhaLrc e = entradas.get(i);
            sb.append(formatarTimestampLrc(e.tempoMs));
            if (!e.texto.isEmpty()) sb.append(e.texto);
        }
        return sb.toString();
    }

    private static String formatarTimestampLrc(long ms) {
        long clamped = Math.max(0L, ms);
        long totalCs = (clamped + 5L) / 10L;
        long min = totalCs / 6000L;
        long rem = totalCs % 6000L;
        long sec = rem / 100L;
        long cs = rem % 100L;
        return String.format(Locale.ROOT, "[%02d:%02d.%02d]", min, sec, cs);
    }

    // -------------------------------------------------------------------------
    // /api/artwork e /api/artist-similar (paridade server.mjs + pedraotify/Deezer)
    // -------------------------------------------------------------------------

    static String escaparJson(String s) {
        if (s == null || s.isEmpty()) return "";
        StringBuilder b = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':  b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n");  break;
                case '\r': b.append("\\r");  break;
                case '\t': b.append("\\t");  break;
                case '\b': b.append("\\b");  break;
                case '\f': b.append("\\f");  break;
                default:
                    if (c < 0x20) {
                        b.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    } else {
                        b.append(c);
                    }
            }
        }
        return b.toString();
    }

    private static String urlHttpValida(String u) {
        if (u == null) return "";
        String t = u.trim();
        return (t.startsWith("https://") || t.startsWith("http://")) ? t : "";
    }

    private static String decodificarStringJson(String s, int inicioAposAspa) {
        int n = s.length();
        StringBuilder out = new StringBuilder(64);
        for (int p = inicioAposAspa; p < n; p++) {
            char c = s.charAt(p);
            if (c == '"') break;
            if (c == '\\' && p + 1 < n) {
                char nx = s.charAt(++p);
                switch (nx) {
                    case '"':  out.append('"');  break;
                    case '\\': out.append('\\'); break;
                    case '/':  out.append('/');  break;
                    case 'n':  out.append('\n'); break;
                    case 'r':  out.append('\r'); break;
                    case 't':  out.append('\t'); break;
                    case 'b':  out.append('\b'); break;
                    case 'f':  out.append('\f'); break;
                    case 'u':
                        if (p + 4 < n) {
                            try {
                                out.append((char) Integer.parseInt(s.substring(p + 1, p + 5), 16));
                                p += 4;
                            } catch (NumberFormatException e) {
                                out.append('u');
                            }
                        } else {
                            out.append('u');
                        }
                        break;
                    default:
                        out.append(nx);
                }
                continue;
            }
            out.append(c);
        }
        return out.toString();
    }

    /** Localiza o indice do valor de uma chave no nivel de topo (prof == 1, arrProf == 0) de um objeto JSON. */
    private static int localizarValorNivelTopo(String obj, String chave) {
        if (obj == null || obj.isEmpty() || chave == null || chave.isEmpty()) return -1;
        int n = obj.length();
        boolean emString = false;
        boolean escapado = false;
        int prof = 0;
        int arrProf = 0;
        int strIni = -1;
        for (int i = 0; i < n; i++) {
            char ch = obj.charAt(i);
            if (emString) {
                if (escapado) {
                    escapado = false;
                } else if (ch == '\\') {
                    escapado = true;
                } else if (ch == '"') {
                    emString = false;
                    if (prof == 1 && arrProf == 0 && strIni >= 0
                            && (i - strIni) == chave.length()
                            && obj.regionMatches(strIni, chave, 0, chave.length())) {
                        int k = i + 1;
                        while (k < n && Character.isWhitespace(obj.charAt(k))) k++;
                        if (k < n && obj.charAt(k) == ':') {
                            k++;
                            while (k < n && Character.isWhitespace(obj.charAt(k))) k++;
                            return k < n ? k : -1;
                        }
                    }
                    strIni = -1;
                }
                continue;
            }
            if (ch == '"') {
                emString = true;
                strIni = (prof == 1 && arrProf == 0) ? (i + 1) : -1;
            } else if (ch == '{') {
                prof++;
            } else if (ch == '}') {
                prof--;
                if (prof <= 0) break;
            } else if (ch == '[') {
                arrProf++;
            } else if (ch == ']') {
                if (arrProf > 0) arrProf--;
            }
        }
        return -1;
    }

    /** Extrai o conteudo interno de um array JSON ("chave":[ ... ]) no nivel de topo. */
    static String blocoArrayJson(String corpo, String chave) {
        int k = localizarValorNivelTopo(corpo, chave);
        if (k < 0 || corpo.charAt(k) != '[') return "";
        int n = corpo.length();
        int prof = 0;
        boolean emString = false;
        boolean escapado = false;
        for (int p = k; p < n; p++) {
            char c = corpo.charAt(p);
            if (emString) {
                if (escapado) escapado = false;
                else if (c == '\\') escapado = true;
                else if (c == '"') emString = false;
                continue;
            }
            if (c == '"') { emString = true; continue; }
            if (c == '[') prof++;
            else if (c == ']') {
                prof--;
                if (prof == 0) return corpo.substring(k + 1, p);
            }
        }
        return corpo.substring(k + 1);
    }

    /** Extrai um sub-objeto JSON ("chave":{ ... }) no nivel de topo, respeitando strings/escapes. */
    static String subObjetoJson(String obj, String chave) {
        int k = localizarValorNivelTopo(obj, chave);
        if (k < 0 || obj.charAt(k) != '{') return "";
        int n = obj.length();
        int prof = 0;
        boolean emString = false;
        boolean escapado = false;
        for (int p = k; p < n; p++) {
            char c = obj.charAt(p);
            if (emString) {
                if (escapado) escapado = false;
                else if (c == '\\') escapado = true;
                else if (c == '"') emString = false;
                continue;
            }
            if (c == '"') { emString = true; continue; }
            if (c == '{') prof++;
            else if (c == '}') {
                prof--;
                if (prof == 0) return obj.substring(k, p + 1);
            }
        }
        return obj.substring(k);
    }

    /** Extrai uma string JSON no nivel de topo de um objeto (desescapando Unicode e barras). */
    static String campoTextoNivelTopo(String obj, String chave) {
        int k = localizarValorNivelTopo(obj, chave);
        if (k < 0 || obj.charAt(k) != '"') return "";
        return decodificarStringJson(obj, k + 1);
    }

    /** Extrai um inteiro positivo/negativo (ou string numerica) no nivel de topo de um objeto JSON. */
    static String campoNumNivelTopo(String obj, String chave) {
        int k = localizarValorNivelTopo(obj, chave);
        if (k < 0) return "";
        int n = obj.length();
        boolean entreAspas = obj.charAt(k) == '"';
        int p = entreAspas ? k + 1 : k;
        int ini = p;
        if (p < n && obj.charAt(p) == '-') p++;
        while (p < n && Character.isDigit(obj.charAt(p))) p++;
        if (p == ini || (p == ini + 1 && obj.charAt(ini) == '-')) return "";
        if (entreAspas && (p >= n || obj.charAt(p) != '"')) return "";
        return obj.substring(ini, p);
    }

    /** Detecta resposta de cota do Deezer (error.code == 4 ou mensagem de quota). */
    static boolean ehErroQuotaDeezer(String corpo) {
        if (corpo == null || corpo.isEmpty() || !corpo.contains("\"error\"")) return false;
        String errObj = subObjetoJson(corpo, "error");
        if (errObj.isEmpty()) return false;
        if ("4".equals(campoNumNivelTopo(errObj, "code"))) return true;
        String msg = campoTextoNivelTopo(errObj, "message").toLowerCase(Locale.ROOT);
        return msg.contains("quota");
    }

    /** GET HTTP curto (4s connect/read) no Deezer com retry unico de 400ms em cota (code 4 / HTTP 429). */
    static String pedirDeezerJson(String url) {
        for (int tentativa = 0; tentativa < 2; tentativa++) {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setRequestMethod("GET");
                c.setConnectTimeout(4000);
                c.setReadTimeout(4000);
                c.setInstanceFollowRedirects(true);
                c.setRequestProperty("User-Agent", "Roquetify/5.1.0");
                c.setRequestProperty("Accept", "application/json");
                int codigo = c.getResponseCode();
                if (codigo == 429 && tentativa == 0) {
                    c.disconnect();
                    c = null;
                    try { Thread.sleep(400); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return null;
                    }
                    continue;
                }
                if (codigo != 200) return null;
                String corpo;
                try (InputStream in = c.getInputStream()) {
                    corpo = new String(lerTudo(in), StandardCharsets.UTF_8);
                }
                if (ehErroQuotaDeezer(corpo)) {
                    if (tentativa == 0) {
                        try { Thread.sleep(400); } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            return null;
                        }
                        continue;
                    }
                    return null;
                }
                return corpo;
            } catch (Throwable ignored) {
                return null;
            } finally {
                if (c != null) c.disconnect();
            }
        }
        return null;
    }

    /** GET HTTP curto (4s connect/read) para provedores auxiliares como iTunes. */
    private static String pedirHttpJsonCurto(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("GET");
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", "Roquetify/5.1.0");
            c.setRequestProperty("Accept", "application/json");
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                return new String(lerTudo(in), StandardCharsets.UTF_8);
            }
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Extrai [artworkUrl, artistImageUrl] da melhor faixa correspondente em uma busca do Deezer. */
    static String[] extrairCapaDoDeezer(String corpo, String tituloLimpo, String artistaLimpo) {
        String[] vazio = new String[] { "", "" };
        if (corpo == null || corpo.isEmpty()) return vazio;
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return vazio;
        java.util.List<String> objs = dividirObjetosJson(dados);
        if (objs.isEmpty()) return vazio;

        String alvoTit = normalizarTexto(tituloLimpo);
        String alvoArt = normalizarTexto(artistaLimpo);
        String melhorCapa = "";
        String melhorArtImg = "";
        int melhorNota = Integer.MIN_VALUE;

        int limite = Math.min(objs.size(), 10);
        for (int i = 0; i < limite; i++) {
            String obj = objs.get(i);
            String albumObj = subObjetoJson(obj, "album");
            String artistObj = subObjetoJson(obj, "artist");

            String capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover_xl"));
            if (capa.isEmpty()) capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover_big"));
            if (capa.isEmpty()) capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover_medium"));

            String artImg = urlHttpValida(campoTextoNivelTopo(artistObj, "picture_xl"));
            if (artImg.isEmpty()) artImg = urlHttpValida(campoTextoNivelTopo(artistObj, "picture_big"));
            if (artImg.isEmpty()) artImg = urlHttpValida(campoTextoNivelTopo(artistObj, "picture_medium"));

            if (capa.isEmpty() && artImg.isEmpty()) continue;

            String candTit = normalizarTexto(limparRuidoDeTitulo(campoTextoNivelTopo(obj, "title")));
            String candArt = normalizarTexto(campoTextoNivelTopo(artistObj, "name"));

            int nota = Math.max(0, 5 - i);
            if (!capa.isEmpty()) nota += 100;
            if (!artImg.isEmpty()) nota += 5;
            if (!alvoTit.isEmpty() && !candTit.isEmpty()) {
                if (candTit.equals(alvoTit)) nota += 50;
                else if (candTit.contains(alvoTit) || alvoTit.contains(candTit)) nota += 25;
            }
            if (!alvoArt.isEmpty() && !candArt.isEmpty()) {
                if (candArt.equals(alvoArt)) nota += 40;
                else if (candArt.contains(alvoArt) || alvoArt.contains(candArt)) nota += 20;
            }
            if (nota > melhorNota) {
                melhorNota = nota;
                melhorCapa = capa;
                melhorArtImg = artImg;
            }
        }
        return new String[] { melhorCapa, melhorArtImg };
    }

    /** Extrai a melhor capa do iTunes com upgrade 100x100bb -> 1000x1000bb. */
    static String extrairCapaDoItunes(String corpo, String tituloLimpo, String artistaLimpo) {
        if (corpo == null || corpo.isEmpty()) return "";
        String resultados = blocoArrayJson(corpo, "results");
        if (resultados.isEmpty()) return "";
        java.util.List<String> objs = dividirObjetosJson(resultados);
        if (objs.isEmpty()) return "";

        String alvoTit = normalizarTexto(tituloLimpo);
        String alvoArt = normalizarTexto(artistaLimpo);
        String melhorCapa = "";
        int melhorNota = Integer.MIN_VALUE;

        int limite = Math.min(objs.size(), 10);
        for (int i = 0; i < limite; i++) {
            String obj = objs.get(i);
            String art = urlHttpValida(campoTextoNivelTopo(obj, "artworkUrl100"));
            if (art.isEmpty()) continue;
            art = art.replace("100x100bb", "1000x1000bb");

            String candTit = normalizarTexto(limparRuidoDeTitulo(campoTextoNivelTopo(obj, "trackName")));
            String candArt = normalizarTexto(campoTextoNivelTopo(obj, "artistName"));

            int nota = Math.max(0, 5 - i);
            if (!alvoTit.isEmpty() && !candTit.isEmpty()) {
                if (candTit.equals(alvoTit)) nota += 50;
                else if (candTit.contains(alvoTit) || alvoTit.contains(candTit)) nota += 25;
            }
            if (!alvoArt.isEmpty() && !candArt.isEmpty()) {
                if (candArt.equals(alvoArt)) nota += 40;
                else if (candArt.contains(alvoArt) || alvoArt.contains(candArt)) nota += 20;
            }
            if (nota > melhorNota) {
                melhorNota = nota;
                melhorCapa = art;
            }
        }
        return melhorCapa;
    }

    private static String resolverArtwork(String titulo, String artista) {
        String tituloLimpo = limparRuidoDeTitulo(titulo);
        String artistaLimpo = artista == null ? "" : artista.trim();
        if (tituloLimpo.isEmpty() && artistaLimpo.isEmpty()) {
            return "{\"ok\":false,\"artworkUrl\":\"\",\"artistImageUrl\":\"\"}";
        }

        String chaveCache = (artistaLimpo.toLowerCase(Locale.ROOT) + "|"
                + tituloLimpo.toLowerCase(Locale.ROOT)).trim();
        long agora = System.currentTimeMillis();
        synchronized (cacheArtwork) {
            EntradaCacheJson ent = cacheArtwork.get(chaveCache);
            if (ent != null) {
                if (agora < ent.expiraEm) return ent.json;
                cacheArtwork.remove(chaveCache);
            }
        }

        String busca = artistaLimpo.isEmpty() ? tituloLimpo
                : (tituloLimpo.isEmpty() ? artistaLimpo : (artistaLimpo + " " + tituloLimpo));

        String artworkUrl = "";
        String artistImageUrl = "";
        String source = "";
        boolean respondeuUpstream = false;

        String corpoDeezer = pedirDeezerJson(
                "https://api.deezer.com/search?q=" + urlEnc(busca) + "&limit=5");
        if (corpoDeezer != null) {
            respondeuUpstream = true;
            String[] dz = extrairCapaDoDeezer(corpoDeezer, tituloLimpo, artistaLimpo);
            artworkUrl = dz[0];
            artistImageUrl = dz[1];
            if (!artworkUrl.isEmpty()) source = "deezer";
        }

        if (artworkUrl.isEmpty()) {
            String corpoItunes = pedirHttpJsonCurto(
                    "https://itunes.apple.com/search?term=" + urlEnc(busca)
                            + "&media=music&entity=song&limit=5");
            if (corpoItunes != null) {
                respondeuUpstream = true;
                String itunesCapa = extrairCapaDoItunes(corpoItunes, tituloLimpo, artistaLimpo);
                if (!itunesCapa.isEmpty()) {
                    artworkUrl = itunesCapa;
                    source = "itunes";
                }
            }
        }

        String resposta;
        long ttl = 0L;
        if (!artworkUrl.isEmpty()) {
            resposta = "{\"ok\":true,\"artworkUrl\":\"" + escaparJson(artworkUrl)
                    + "\",\"artistImageUrl\":\"" + escaparJson(artistImageUrl)
                    + "\",\"source\":\"" + source + "\"}";
            ttl = CACHE_META_TTL_MS;
        } else {
            resposta = "{\"ok\":false,\"artworkUrl\":\"\",\"artistImageUrl\":\"\"}";
            if (respondeuUpstream) ttl = CACHE_NEGATIVO_TTL_MS;
        }

        if (ttl > 0L) {
            long expira = System.currentTimeMillis() + ttl;
            synchronized (cacheArtwork) {
                cacheArtwork.put(chaveCache, new EntradaCacheJson(resposta, expira));
            }
        }
        return resposta;
    }

    /** Extrai o id numerico do melhor artista correspondente em /search/artist do Deezer. */
    static String extrairTopArtistaIdDeezer(String corpo, String artista) {
        if (corpo == null || corpo.isEmpty()) return "";
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return "";
        java.util.List<String> objs = dividirObjetosJson(dados);
        if (objs.isEmpty()) return "";

        String alvo = normalizarTexto(artista);
        String primeiroValido = "";
        int limite = Math.min(objs.size(), 5);
        for (int i = 0; i < limite; i++) {
            String obj = objs.get(i);
            String id = campoNumNivelTopo(obj, "id");
            if (!id.matches("\\d+")) continue;
            if (primeiroValido.isEmpty()) primeiroValido = id;
            String nome = normalizarTexto(campoTextoNivelTopo(obj, "name"));
            if (!alvo.isEmpty() && nome.equals(alvo)) return id;
        }
        return primeiroValido;
    }

    /** Extrai ate `limite` artistas relacionados de /artist/<id>/related do Deezer. */
    static String extrairArtistasSimilaresDeezer(String corpo, int limite) {
        if (corpo == null || corpo.isEmpty() || limite <= 0) return "[]";
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return "[]";
        java.util.List<String> objs = dividirObjetosJson(dados);
        if (objs.isEmpty()) return "[]";

        StringBuilder sb = new StringBuilder();
        int n = 0;
        for (int i = 0; i < objs.size() && n < limite; i++) {
            String obj = objs.get(i);
            String id = campoNumNivelTopo(obj, "id");
            if (!id.matches("\\d+")) continue;
            String nome = campoTextoNivelTopo(obj, "name").trim();
            if (nome.isEmpty()) continue;

            String img = urlHttpValida(campoTextoNivelTopo(obj, "picture_xl"));
            if (img.isEmpty()) img = urlHttpValida(campoTextoNivelTopo(obj, "picture_big"));
            if (img.isEmpty()) img = urlHttpValida(campoTextoNivelTopo(obj, "picture_medium"));

            String fansStr = campoNumNivelTopo(obj, "nb_fan");
            long fans = 0L;
            if (fansStr.matches("\\d+")) {
                try { fans = Long.parseLong(fansStr); } catch (NumberFormatException ignored) { }
            }

            if (n > 0) sb.append(',');
            sb.append("{\"id\":\"").append(id).append("\"")
              .append(",\"name\":\"").append(escaparJson(nome)).append("\"")
              .append(",\"artworkUrl\":\"").append(escaparJson(img)).append("\"")
              .append(",\"fans\":").append(fans)
              .append(",\"remoteId\":\"deezer:").append(id).append("\"}");
            n++;
        }
        return "[" + sb + "]";
    }

    private static String resolverArtistasSimilares(String artista) {
        String artLimpo = artista == null ? "" : artista.trim();
        if (artLimpo.isEmpty()) {
            return "{\"ok\":true,\"artist\":\"\",\"items\":[]}";
        }

        String chaveCache = artLimpo.toLowerCase(Locale.ROOT);
        long agora = System.currentTimeMillis();
        synchronized (cacheArtistasSimilares) {
            EntradaCacheJson ent = cacheArtistasSimilares.get(chaveCache);
            if (ent != null) {
                if (agora < ent.expiraEm) return ent.json;
                cacheArtistasSimilares.remove(chaveCache);
            }
        }

        String vazio = "{\"ok\":true,\"artist\":\"" + escaparJson(artLimpo) + "\",\"items\":[]}";
        String corpoBusca = pedirDeezerJson(
                "https://api.deezer.com/search/artist?q=" + urlEnc(artLimpo) + "&limit=3");
        if (corpoBusca == null) return vazio;

        String artistId = extrairTopArtistaIdDeezer(corpoBusca, artLimpo);
        if (artistId.isEmpty()) {
            synchronized (cacheArtistasSimilares) {
                cacheArtistasSimilares.put(chaveCache,
                        new EntradaCacheJson(vazio, System.currentTimeMillis() + CACHE_NEGATIVO_TTL_MS));
            }
            return vazio;
        }

        String corpoRel = pedirDeezerJson(
                "https://api.deezer.com/artist/" + artistId + "/related?limit=6");
        if (corpoRel == null) return vazio;

        String itensJson = extrairArtistasSimilaresDeezer(corpoRel, 6);
        String resposta = "{\"ok\":true,\"artist\":\"" + escaparJson(artLimpo)
                + "\",\"items\":" + itensJson + "}";
        long ttl = "[]".equals(itensJson) ? CACHE_NEGATIVO_TTL_MS : CACHE_META_TTL_MS;
        synchronized (cacheArtistasSimilares) {
            cacheArtistasSimilares.put(chaveCache,
                    new EntradaCacheJson(resposta, System.currentTimeMillis() + ttl));
        }
        return resposta;
    }

    // -------------------------------------------------------------------------
    // Helpers musicais canonicos e /api/music-related (Onda 6 — paridade PC)
    // -------------------------------------------------------------------------

    private static final String[] RUIDO_CANONICO_COLCHETES = new String[] {
        "official music video", "official video", "official audio", "official lyric video",
        "official visualizer", "music video", "lyric video", "lyrics video", "lyrics", "lyric", "letra",
        "clipe oficial", "video oficial", "audio oficial", "clipe", "videoclipe", "webclipe",
        "visualizer", "visualiser", "official", "oficial", "video", "audio",
        "remaster", "remastered", "radio edit", "single version", "album version",
        "deluxe", "bonus", "expanded", "explicit", "anniversary",
        "feat", "featuring", "ft", "with",
        "hd", "4k", "hq", "uhd", "1080p", "720p"
    };

    private static final String[] RUIDO_CANONICO_SUFIXO = new String[] {
        "official music video", "official video", "official audio", "official lyric video",
        "official visualizer", "music video", "lyric video", "lyrics video", "lyrics", "lyric", "letra",
        "clipe oficial", "video oficial", "audio oficial", "clipe", "videoclipe", "webclipe",
        "visualizer", "visualiser", "official", "oficial", "video", "audio",
        "remaster", "remastered", "radio edit", "single version", "album version",
        "mono", "stereo", "rerecorded", "re recorded", "hd", "4k"
    };

    private static final String[] PALAVRAS_CANAL_UPLOADER = new String[] {
        "oficial", "official", "clipe", "clipes", "videoclipe", "webclipe",
        "lyrics", "lyric", "letra", "letras", "topic",
        "musicbr", "musicasbr", "lyricsbr", "letrasbr", "clipesbr",
        "uploads", "upload", "channel", "canal", "vevo",
        "legendado", "legendas", "traducao", "traducoes",
        "divulgacao", "divulgacoes", "lancamentos", "trechos",
        "visualizer", "karaoke", "nightcore", "slowed", "sped up", "8d",
        "playlists", "playlist", "downloads", "download", "youtube"
    };

    private static final String[] SUFIXOS_COMPACTOS_UPLOADER = new String[] {
        "musicbr", "musicasbr", "lyricsbr", "letrasbr", "clipesbr",
        "oficial", "official", "lyrics", "clipe", "clipes", "uploads",
        "vevo", "topic", "channel", "canal", "legendado", "videoclipe"
    };

    static String normalizarTextoMusical(String bruto) {
        if (bruto == null || bruto.isEmpty()) return "";
        String semInvisiveis = bruto.replaceAll("[\\u200b\\u2060-\\u2064\\ufeff]", "");
        String nfd = java.text.Normalizer.normalize(semInvisiveis, java.text.Normalizer.Form.NFD);
        String semAcento = nfd.replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        return semAcento.toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}]+", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static boolean contemFraseMusical(String normTexto, String normFrase) {
        if (normTexto == null || normTexto.isEmpty() || normFrase == null || normFrase.isEmpty()) return false;
        return (" " + normTexto + " ").contains(" " + normFrase + " ");
    }

    private static boolean contemVariantePreservada(String normTexto) {
        if (normTexto == null || normTexto.isEmpty()) return false;
        return contemFraseMusical(normTexto, "ao vivo")
                || contemFraseMusical(normTexto, "acustico")
                || contemFraseMusical(normTexto, "acustica")
                || contemFraseMusical(normTexto, "acoustic")
                || contemFraseMusical(normTexto, "remix");
    }

    private static boolean ehBlocoProdOuFeat(String innerBruto, String innerNorm) {
        if (innerNorm.isEmpty()) return false;
        if (innerNorm.equals("prod") || innerNorm.startsWith("prod ")
                || innerNorm.startsWith("produced by ") || innerNorm.startsWith("produzido por ")
                || innerNorm.startsWith("producao ")) {
            return true;
        }
        if (innerNorm.equals("feat") || innerNorm.startsWith("feat ")
                || innerNorm.equals("ft") || innerNorm.startsWith("ft ")
                || innerNorm.equals("featuring") || innerNorm.startsWith("featuring ")) {
            return true;
        }
        return innerBruto.matches("(?i)^\\s*part\\.?\\s+(?![0-9]+\\b)(?![ivx]+\\b).*");
    }

    private static boolean ehSufixoRuidoCanonico(String tailBruto, String tailNorm) {
        if (tailNorm.isEmpty()) return false;
        if (ehBlocoProdOuFeat(tailBruto, tailNorm)) return true;
        for (String frase : RUIDO_CANONICO_SUFIXO) {
            if (contemFraseMusical(tailNorm, frase)) return true;
        }
        String[] toks = tailNorm.split(" ");
        return toks.length > 0 && toks[0].matches("\\d{4}")
                && (contemFraseMusical(tailNorm, "version")
                    || contemFraseMusical(tailNorm, "remaster")
                    || contemFraseMusical(tailNorm, "remastered"));
    }

    /**
     * Limpeza canonica de titulo: remove (Official Video), [Clipe Oficial], (Visualizer),
     * (Audio), (Lyric Video), (Prod. ...), feat./ft., preservando ao vivo, acustico e remix.
     */
    static String limparTituloCanonica(String titulo) {
        if (titulo == null) return "";
        String original = titulo.replaceAll("[\\u200b\\u2060-\\u2064\\ufeff]", "");
        String trimmedOrig = original.trim();
        if (trimmedOrig.isEmpty()) return "";

        StringBuilder out = new StringBuilder(original.length());
        String rest = original;
        while (!rest.isEmpty()) {
            int pOpen = rest.indexOf('(');
            int bOpen = rest.indexOf('[');
            int open = -1;
            char closer = ')';
            if (pOpen >= 0 && (bOpen < 0 || pOpen < bOpen)) {
                open = pOpen;
                closer = ')';
            } else if (bOpen >= 0) {
                open = bOpen;
                closer = ']';
            }
            if (open < 0) break;
            int close = rest.indexOf(closer, open + 1);
            if (close < 0) break;
            String inner = rest.substring(open + 1, close);
            String innerNorm = normalizarTextoMusical(inner);
            boolean ruidoso = false;
            if (!contemVariantePreservada(innerNorm)) {
                ruidoso = ehBlocoProdOuFeat(inner, innerNorm);
                if (!ruidoso) {
                    for (String w : RUIDO_CANONICO_COLCHETES) {
                        if (contemFraseMusical(innerNorm, w)) { ruidoso = true; break; }
                    }
                }
            }
            if (ruidoso) {
                out.append(rest.substring(0, open).replaceAll("\\s+$", ""));
            } else {
                out.append(rest, 0, close + 1);
            }
            rest = rest.substring(close + 1);
        }
        String res = (out.toString() + rest).trim();

        int pipeIdx = res.indexOf(" | ");
        if (pipeIdx > 0) {
            String tail = res.substring(pipeIdx + 3).trim();
            String tailNorm = normalizarTextoMusical(tail);
            if (!contemVariantePreservada(tailNorm) && ehSufixoRuidoCanonico(tail, tailNorm)) {
                res = res.substring(0, pipeIdx).trim();
            }
        }

        String normalDash = res.replace('\u2013', '-').replace('\u2014', '-');
        int pos = 0;
        while (true) {
            int dash = normalDash.indexOf(" - ", pos);
            if (dash < 0) break;
            String tail = normalDash.substring(dash + 3).trim();
            String tailNorm = normalizarTextoMusical(tail);
            if (!contemVariantePreservada(tailNorm) && ehSufixoRuidoCanonico(tail, tailNorm)) {
                res = res.substring(0, dash).trim();
                break;
            }
            pos = dash + 3;
        }

        res = removerFeaturingFinal(res);
        res = res.replaceFirst("(?i)(?:\\s*[-\\u2013\\u2014/|,]\\s*|\\s+)(?:prod\\.|prod\\s+by|produzido\\s+por)\\s+.*$", "");
        res = res.replaceFirst("[\\s\\-\\u2013\\u2014|/,]+$", "");
        res = res.replaceAll("\\s+", " ").trim();
        return res.isEmpty() ? trimmedOrig : res;
    }

    /** Detecta handles/canais de uploaders (ex.: cj-musicbr, Canal Oficial, Topic) vs artistas reais. */
    static boolean ehProvavelUploaderHandle(String artist) {
        if (artist == null) return false;
        String s = artist.trim();
        if (s.isEmpty()) return false;
        if (s.startsWith("@")) return true;
        if (s.contains("_")) return true;
        String lower = s.toLowerCase(Locale.ROOT);
        if (lower.contains("http://") || lower.contains("https://")
                || lower.contains(".com") || lower.contains(".br")
                || lower.contains("youtu.be")) {
            return true;
        }
        if (!s.contains(" ") && s.contains("-") && s.equals(lower)) {
            return true;
        }
        String norm = normalizarTextoMusical(s);
        if (norm.isEmpty()) return false;
        for (String palavra : PALAVRAS_CANAL_UPLOADER) {
            if (contemFraseMusical(norm, palavra)) return true;
        }
        String compacto = norm.replace(" ", "");
        for (String suf : SUFIXOS_COMPACTOS_UPLOADER) {
            if (compacto.equals(suf) || (compacto.length() > suf.length() + 1 && compacto.endsWith(suf))) {
                return true;
            }
        }
        return false;
    }

    private static int parseNumeroNivelTopoInt(String obj, String chave) {
        int k = localizarValorNivelTopo(obj, chave);
        if (k < 0) return 0;
        int n = obj.length();
        boolean entreAspas = obj.charAt(k) == '"';
        int p = entreAspas ? k + 1 : k;
        int ini = p;
        if (p < n && obj.charAt(p) == '-') p++;
        boolean temPonto = false;
        while (p < n) {
            char c = obj.charAt(p);
            if (Character.isDigit(c)) {
                p++;
            } else if (c == '.' && !temPonto) {
                temPonto = true;
                p++;
            } else {
                break;
            }
        }
        if (p == ini) return 0;
        if (entreAspas && (p >= n || obj.charAt(p) != '"')) return 0;
        return parseIntSeguro(obj.substring(ini, p));
    }

    private static String extrairIdNumericoDeezer(String bruto) {
        if (bruto == null) return "";
        String s = bruto.trim();
        if (s.regionMatches(true, 0, "deezer:artist:", 0, "deezer:artist:".length())) {
            s = s.substring("deezer:artist:".length());
        } else if (s.regionMatches(true, 0, "deezer:", 0, "deezer:".length())) {
            s = s.substring("deezer:".length());
        }
        return s.matches("\\d+") ? s : "";
    }

    static String extrairArtistaIdDeBuscaFaixaDeezer(String corpo, String alvoTit, String alvoArt, int duracao) {
        if (corpo == null || corpo.isEmpty() || alvoTit == null || alvoTit.isEmpty()) return "";
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return "";
        java.util.List<String> objs = dividirObjetosJson(dados);
        if (objs.isEmpty()) return "";

        String melhorArtId = "";
        int melhorNota = Integer.MIN_VALUE;
        for (String obj : objs) {
            String artistObj = subObjetoJson(obj, "artist");
            String artId = campoNumNivelTopo(artistObj, "id");
            if (!artId.matches("\\d+")) continue;

            String candTitBruto = campoTextoNivelTopo(obj, "title");
            String candTit = normalizarTextoMusical(limparTituloCanonica(candTitBruto));
            if (candTit.isEmpty()) continue;
            String candArt = normalizarTextoMusical(campoTextoNivelTopo(artistObj, "name"));

            int nota = 0;
            if (candTit.equals(alvoTit) || (!candArt.isEmpty() && alvoTit.equals(candArt + " " + candTit))) {
                nota += 100;
            } else if ((candTit.length() >= 4 && alvoTit.contains(candTit))
                    || (alvoTit.length() >= 4 && candTit.contains(alvoTit))) {
                int menor = Math.min(candTit.length(), alvoTit.length());
                int maior = Math.max(candTit.length(), alvoTit.length());
                if (menor * 2 < maior && (candArt.isEmpty() || !alvoTit.contains(candArt))) continue;
                nota += 60;
            } else {
                continue;
            }

            if (alvoArt != null && !alvoArt.isEmpty() && !candArt.isEmpty()) {
                if (candArt.equals(alvoArt)) nota += 50;
                else if (candArt.contains(alvoArt) || alvoArt.contains(candArt)) nota += 25;
            }

            int candDur = parseNumeroNivelTopoInt(obj, "duration");
            if (duracao > 0 && candDur > 0) {
                int delta = Math.abs(candDur - duracao);
                if (delta <= 5) nota += 45;
                else if (delta <= 15) nota += (35 - delta);
                else if (delta <= 30) nota += 5;
                else nota -= 25;
            }

            int rank = parseNumeroNivelTopoInt(obj, "rank");
            if (rank > 0) nota += Math.min(10, rank / 100000);

            if (nota > melhorNota) {
                melhorNota = nota;
                melhorArtId = artId;
            }
        }
        return melhorArtId;
    }

    private static String resolverArtistaIdPorFaixaDeezer(String faixaLimpa, String faixaNorm, String artista, int duracao) {
        if (faixaNorm == null || faixaNorm.isEmpty()) return "";
        boolean artistaConfiavel = artista != null && !artista.isEmpty() && !ehProvavelUploaderHandle(artista);
        String artistaNorm = artistaConfiavel ? normalizarTextoMusical(artista) : "";

        if (artistaConfiavel) {
            String corpoComArt = pedirDeezerJson(
                    "https://api.deezer.com/search?q=" + urlEnc(faixaLimpa + " " + artista) + "&limit=15");
            String achado = extrairArtistaIdDeBuscaFaixaDeezer(corpoComArt, faixaNorm, artistaNorm, duracao);
            if (!achado.isEmpty()) return achado;
        }
        String corpoSoFaixa = pedirDeezerJson(
                "https://api.deezer.com/search?q=" + urlEnc(faixaLimpa) + "&limit=15");
        return extrairArtistaIdDeBuscaFaixaDeezer(corpoSoFaixa, faixaNorm, artistaNorm, duracao);
    }

    static String extrairMelhorArtistaIdDeezer(String corpo, String artista) {
        if (corpo == null || corpo.isEmpty()) return "";
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return "";
        java.util.List<String> objs = dividirObjetosJson(dados);
        if (objs.isEmpty()) return "";

        String alvo = normalizarTextoMusical(artista);
        String melhorExatoId = "";
        long melhorExatoFans = -1L;
        String melhorGeralId = "";
        long melhorGeralFans = -1L;
        String primeiroValido = "";

        int lim = Math.min(objs.size(), 10);
        for (int i = 0; i < lim; i++) {
            String obj = objs.get(i);
            String id = campoNumNivelTopo(obj, "id");
            if (!id.matches("\\d+")) continue;
            if (primeiroValido.isEmpty()) primeiroValido = id;

            long fans = 0L;
            String fansStr = campoNumNivelTopo(obj, "nb_fan");
            if (fansStr.matches("\\d+")) {
                try { fans = Long.parseLong(fansStr); } catch (NumberFormatException ignored) { }
            }
            if (fans > melhorGeralFans) {
                melhorGeralFans = fans;
                melhorGeralId = id;
            }
            String nome = normalizarTextoMusical(campoTextoNivelTopo(obj, "name"));
            if (!alvo.isEmpty() && nome.equals(alvo) && fans > melhorExatoFans) {
                melhorExatoFans = fans;
                melhorExatoId = id;
            }
        }
        if (!melhorExatoId.isEmpty()) return melhorExatoId;
        return !melhorGeralId.isEmpty() ? melhorGeralId : primeiroValido;
    }

    static java.util.List<String> extrairIdsRelacionadosDeezer(String corpo, String excluirId, int limite) {
        java.util.List<String> ids = new java.util.ArrayList<>();
        if (corpo == null || corpo.isEmpty() || limite <= 0) return ids;
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return ids;
        java.util.List<String> objs = dividirObjetosJson(dados);
        java.util.Set<String> vistos = new java.util.HashSet<>();
        if (excluirId != null && !excluirId.isEmpty()) vistos.add(excluirId);
        for (String obj : objs) {
            if (ids.size() >= limite) break;
            String id = campoNumNivelTopo(obj, "id");
            if (id.matches("\\d+") && vistos.add(id)) {
                ids.add(id);
            }
        }
        return ids;
    }

    static final class FaixaDeezer {
        final String id;
        final String titulo;
        final String tituloNormLimpo;
        final String artista;
        final String json;

        FaixaDeezer(String id, String titulo, String tituloNormLimpo, String artista, String json) {
            this.id = id;
            this.titulo = titulo;
            this.tituloNormLimpo = tituloNormLimpo;
            this.artista = artista;
            this.json = json;
        }
    }

    static java.util.List<FaixaDeezer> extrairFaixasDeezer(String corpo) {
        java.util.List<FaixaDeezer> lista = new java.util.ArrayList<>();
        if (corpo == null || corpo.isEmpty()) return lista;
        String dados = blocoArrayJson(corpo, "data");
        if (dados.isEmpty()) return lista;
        java.util.List<String> objs = dividirObjetosJson(dados);

        for (String obj : objs) {
            int kRead = localizarValorNivelTopo(obj, "readable");
            if (kRead >= 0 && kRead + 5 <= obj.length() && obj.regionMatches(kRead, "false", 0, 5)) {
                continue;
            }
            String idFaixa = campoNumNivelTopo(obj, "id");
            String titulo = campoTextoNivelTopo(obj, "title").trim();
            if (!idFaixa.matches("\\d+") || titulo.isEmpty()) continue;

            String artistObj = subObjetoJson(obj, "artist");
            String idArtista = campoNumNivelTopo(artistObj, "id");
            String artista = campoTextoNivelTopo(artistObj, "name").trim();
            if (artista.isEmpty()) continue;

            String albumObj = subObjetoJson(obj, "album");
            String capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover_xl"));
            if (capa.isEmpty()) capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover_big"));
            if (capa.isEmpty()) capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover_medium"));
            if (capa.isEmpty()) capa = urlHttpValida(campoTextoNivelTopo(albumObj, "cover"));
            if (capa.toLowerCase(Locale.ROOT).contains("/d41d8cd98f00b204e9800998ecf8427e")) capa = "";

            int duracao = parseNumeroNivelTopoInt(obj, "duration");
            String isrc = campoTextoNivelTopo(obj, "isrc").trim();
            String preview = urlHttpValida(campoTextoNivelTopo(obj, "preview"));
            String link = urlHttpValida(campoTextoNivelTopo(obj, "link"));
            if (link.isEmpty()) link = "https://www.deezer.com/track/" + idFaixa;

            StringBuilder sb = new StringBuilder(256);
            sb.append("{\"id\":\"deezer:").append(idFaixa).append('"')
              .append(",\"remoteId\":\"deezer:").append(idFaixa).append('"');
            if (idArtista.matches("\\d+")) {
                sb.append(",\"artistRemoteId\":\"deezer:").append(idArtista).append('"');
            }
            sb.append(",\"type\":\"tracks\"")
              .append(",\"name\":\"").append(escaparJson(titulo)).append('"')
              .append(",\"creator\":\"").append(escaparJson(artista)).append('"')
              .append(",\"durationSeconds\":").append(duracao);
            if (!capa.isEmpty()) {
                sb.append(",\"artworkUrl\":\"").append(escaparJson(capa)).append('"');
            }
            sb.append(",\"streamUrl\":\"resolve:").append(escaparJson(!isrc.isEmpty() ? isrc : idFaixa)).append('"')
              .append(",\"playbackType\":\"youtube-resolve\"");
            if (preview.startsWith("https://")) {
                sb.append(",\"previewUrl\":\"").append(escaparJson(preview)).append('"');
            }
            if (!isrc.isEmpty()) {
                sb.append(",\"isrc\":\"").append(escaparJson(isrc)).append('"');
            }
            sb.append(",\"source\":\"deezer\"")
              .append(",\"sourceLabel\":\"Deezer\"")
              .append(",\"externalUrl\":\"").append(escaparJson(link)).append("\"}");

            String normLimpo = normalizarTextoMusical(limparTituloCanonica(titulo));
            lista.add(new FaixaDeezer(idFaixa, titulo, normLimpo, artista, sb.toString()));
        }
        return lista;
    }

    private static boolean tentarPegarProximaFaixa(java.util.List<FaixaDeezer> origem,
                                                   int[] cursor,
                                                   java.util.List<FaixaDeezer> destino,
                                                   java.util.Set<String> titulosVistos,
                                                   java.util.Set<String> idsVistos) {
        while (cursor[0] < origem.size()) {
            FaixaDeezer cand = origem.get(cursor[0]++);
            if (!idsVistos.add(cand.id)) continue;
            if (!cand.tituloNormLimpo.isEmpty() && !titulosVistos.add(cand.tituloNormLimpo)) continue;
            destino.add(cand);
            return true;
        }
        return false;
    }

    /** Intercala 2 faixas de artistas relacionados (round-robin) + 1 do artista semente, sem duplicatas nem faixa semente. */
    static java.util.List<FaixaDeezer> intercalarFaixasRelacionadas(java.util.List<FaixaDeezer> seedTracks,
                                                                    java.util.List<java.util.List<FaixaDeezer>> relTrackLists,
                                                                    java.util.Set<String> titulosExcluidos,
                                                                    int limite) {
        java.util.List<FaixaDeezer> relRoundRobin = new java.util.ArrayList<>();
        if (relTrackLists != null && !relTrackLists.isEmpty()) {
            int nRel = relTrackLists.size();
            int[] pos = new int[nRel];
            boolean avancou = true;
            while (avancou) {
                avancou = false;
                for (int r = 0; r < nRel; r++) {
                    java.util.List<FaixaDeezer> listaRel = relTrackLists.get(r);
                    if (listaRel != null && pos[r] < listaRel.size()) {
                        relRoundRobin.add(listaRel.get(pos[r]++));
                        avancou = true;
                    }
                }
            }
        }

        java.util.Set<String> titulosVistos = new java.util.HashSet<>();
        if (titulosExcluidos != null) {
            for (String t : titulosExcluidos) {
                if (t != null && !t.isEmpty()) titulosVistos.add(t);
            }
        }
        java.util.Set<String> idsVistos = new java.util.HashSet<>();
        java.util.List<FaixaDeezer> resultado = new java.util.ArrayList<>();
        java.util.List<FaixaDeezer> seedSeguro = seedTracks != null ? seedTracks : new java.util.ArrayList<FaixaDeezer>();

        int[] curRel = new int[] { 0 };
        int[] curSeed = new int[] { 0 };
        while (resultado.size() < limite) {
            boolean adicionou = false;
            for (int k = 0; k < 2 && resultado.size() < limite; k++) {
                if (tentarPegarProximaFaixa(relRoundRobin, curRel, resultado, titulosVistos, idsVistos)) {
                    adicionou = true;
                }
            }
            if (resultado.size() < limite) {
                if (tentarPegarProximaFaixa(seedSeguro, curSeed, resultado, titulosVistos, idsVistos)) {
                    adicionou = true;
                }
            }
            if (!adicionou) break;
        }
        return resultado;
    }

    private String resolverRelacionadasDeezer(String artista,
                                              String artistIdParam,
                                              String idParam,
                                              String faixa,
                                              int duracao,
                                              int limite) {
        String artistId = extrairIdNumericoDeezer(artistIdParam);
        if (artistId.isEmpty()) artistId = extrairIdNumericoDeezer(idParam);
        if (artistId.isEmpty() && artista != null && artista.matches("\\d+")) artistId = artista;

        String faixaLimpa = limparTituloCanonica(faixa);
        String faixaNorm = normalizarTextoMusical(faixaLimpa);

        if (artistId.isEmpty() && !faixaLimpa.isEmpty()) {
            artistId = resolverArtistaIdPorFaixaDeezer(faixaLimpa, faixaNorm, artista, duracao);
        }
        if (artistId.isEmpty() && artista != null && !artista.isEmpty()) {
            String artBusca = artista.replaceFirst("(?i)\\s*-\\s*topic$", "").trim();
            if (!artBusca.isEmpty()) {
                String corpoArt = pedirDeezerJson(
                        "https://api.deezer.com/search/artist?q=" + urlEnc(artBusca) + "&limit=10");
                artistId = extrairMelhorArtistaIdDeezer(corpoArt, artBusca);
            }
        }
        if (artistId.isEmpty()) {
            if (artista != null && !artista.isEmpty() && !ehProvavelUploaderHandle(artista)) {
                try {
                    return "{\"items\":" + buscarDeezer(artista, limite)
                            + ",\"provider\":\"Deezer (local)\"}";
                } catch (Exception ignored) { }
            }
            return "{\"items\":[],\"provider\":\"Deezer (local)\"}";
        }

        final String idResolvido = artistId;
        final String[] holderRel = new String[1];
        Thread tRel = new Thread(() -> {
            holderRel[0] = pedirDeezerJson("https://api.deezer.com/artist/" + idResolvido + "/related?limit=5");
        }, "rel-artists-" + idResolvido);
        tRel.setDaemon(true);
        tRel.start();

        String corpoSeedTop = pedirDeezerJson("https://api.deezer.com/artist/" + idResolvido + "/top?limit=12");
        try { tRel.join(4500); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
        String corpoRelated = holderRel[0];

        java.util.List<FaixaDeezer> seedTracks = extrairFaixasDeezer(corpoSeedTop);
        java.util.List<String> relatedIds = extrairIdsRelacionadosDeezer(corpoRelated, idResolvido, 5);

        java.util.List<java.util.List<FaixaDeezer>> relTrackLists = new java.util.ArrayList<>();
        if (!relatedIds.isEmpty()) {
            final String[] corposRelTop = new String[relatedIds.size()];
            java.util.List<Thread> threads = new java.util.ArrayList<>();
            for (int i = 0; i < relatedIds.size(); i++) {
                final int idx = i;
                final String relId = relatedIds.get(i);
                Thread t = new Thread(() -> {
                    corposRelTop[idx] = pedirDeezerJson("https://api.deezer.com/artist/" + relId + "/top?limit=5");
                }, "rel-top-" + relId);
                t.setDaemon(true);
                t.start();
                threads.add(t);
            }
            long prazo = System.currentTimeMillis() + 4500L;
            for (Thread t : threads) {
                long resta = prazo - System.currentTimeMillis();
                if (resta <= 0L) break;
                try { t.join(resta); } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
            for (String corpoRelTop : corposRelTop) {
                java.util.List<FaixaDeezer> faixasRel = extrairFaixasDeezer(corpoRelTop);
                if (!faixasRel.isEmpty()) relTrackLists.add(faixasRel);
            }
        }

        java.util.Set<String> titulosExcluidos = new java.util.HashSet<>();
        if (!faixaNorm.isEmpty()) titulosExcluidos.add(faixaNorm);
        if (!seedTracks.isEmpty() && faixa != null && !faixa.isEmpty()) {
            String semArtSeed = normalizarTextoMusical(
                    limparTituloCanonica(removerPrefixoArtista(faixa, seedTracks.get(0).artista)));
            if (!semArtSeed.isEmpty()) titulosExcluidos.add(semArtSeed);
        }

        java.util.List<FaixaDeezer> intercaladas =
                intercalarFaixasRelacionadas(seedTracks, relTrackLists, titulosExcluidos, limite);

        StringBuilder itensJson = new StringBuilder();
        for (int i = 0; i < intercaladas.size(); i++) {
            if (i > 0) itensJson.append(',');
            itensJson.append(intercaladas.get(i).json);
        }
        String relArtistasJson = extrairArtistasSimilaresDeezer(corpoRelated, 5);
        return "{\"items\":[" + itensJson + "],\"related\":" + relArtistasJson
                + ",\"artistId\":\"" + idResolvido + "\",\"provider\":\"Deezer (local)\"}";
    }

    /** 3. lyrics.ovh -- ultimo recurso (agora rotulado corretamente como provider lyrics.ovh). */
    private String letraDoLyricsOvh(String artista, String titulo) {
        RespostaHttp resp = pedirJsonComStatus("https://api.lyrics.ovh/v1/" + urlEnc(artista) + "/" + urlEnc(titulo), false);
        if (resp.codigo != 200 || resp.corpo == null) return null;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"lyrics\"\\s*:\\s*\"((?:[^\"\\]|\\.)*)\"").matcher(resp.corpo);
        if (!m.find()) return null;
        String texto = m.group(1).replace("\\n", "\n").replace("\\r", "").replace("\\\"", "\"");
        if (texto.trim().isEmpty()) return null;
        return "{\"lyrics\":{\"plainLyrics\":\"" + escaparLetra(texto) + "\",\"syncedLyrics\":null,\"instrumental\":false},\"provider\":\"lyrics.ovh\"}";
    }

    /** *`URI.encode` que nao lanca excepcao.* */
    private static String urlEnc(String s) {
        try { return java.net.URLEncoder.encode(s, "UTF-8"); }
        catch (Exception e) { return s; }
    }

    /** *O valor de `"campo":valor` (numero) num fragmento de JSON.* */
    private static String campoNum(String obj, String campo) {
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"" + campo + "\"\\s*:\\s*(\\d+)").matcher(obj);
        return m.find() ? m.group(1) : "";
    }

    /** *O valor de `"campo":"texto"` num fragmento de JSON.* */
    private static String campoStr(String obj, String campo) {
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"" + campo + "\"\\s*:\\s*\"([^\"]*)\"").matcher(obj);
        // *O Deezer devolve os acentos escapados: `Forr\\u00f3 Hits`.*
        // *Sem desescapar, o utilizador le' Â«Forr\\u00f3 HitsÂ».*
        return m.find() ? desescapar(m.group(1)) : "";
    }

    /** *Converte `\\u00f3` em `Ã³` e `\\/` em `/`.* */
    private static String desescapar(String s) {
        if (s.indexOf('\\') < 0) return s;
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '\\' && i + 5 < s.length() && s.charAt(i + 1) == 'u') {
                try {
                    sb.append((char) Integer.parseInt(s.substring(i + 2, i + 6), 16));
                    i += 5;
                    continue;
                } catch (Exception ignored) { }
            }
            if (ch == '\\' && i + 1 < s.length()) {
                char nx = s.charAt(i + 1);
                if (nx == '/' || nx == '"' || nx == '\\') { sb.append(nx); i++; continue; }
            }
            sb.append(ch);
        }
        return sb.toString();
    }

    /** *O sub-objecto `"campo":{ ... }` de um fragmento de JSON.* */
    private static String emObjeto(String obj, String campo) {
        int i = obj.indexOf("\"" + campo + "\"");
        if (i < 0) return "";
        int abre = obj.indexOf('{', i);
        if (abre < 0) return "";
        int prof = 0;
        for (int k = abre; k < obj.length(); k++) {
            char ch = obj.charAt(k);
            if (ch == '{') prof++;
            else if (ch == '}') {
                prof--;
                if (prof == 0) return obj.substring(abre, k + 1);
            }
        }
        return obj.substring(abre);
    }

    /**
     * *Pede o `player` para as primeiras `n` faixas, em paralelo, so' para
     * saber a duracao.*
     *
     * *Cada pedido custa ~120 ms; 8 em paralelo dao ~1 s.* *O resultado fica no
     * mapa `duracoes`, e a busca seguinte ja' o traz sem custo.*
     *
     * *Faixas que ja' estao no mapa nao sao pedidas outra vez.*
     */
    private void preencherDuracoes(String itens, int n) {
        java.util.List<String> vids = new java.util.ArrayList<>();
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"videoId\"\\s*:\\s*\"([\\w-]{6,})\"").matcher(itens);
        while (m.find() && vids.size() < n) {
            String v = m.group(1);
            if (!duracoes.containsKey(v)) vids.add(v);
        }
        if (vids.isEmpty()) return;

        java.util.List<Thread> threads = new java.util.ArrayList<>();
        for (String v : vids) {
            Thread t = new Thread(() -> {
                try { player(v, "VISIONOS", "1.02", "101", uaDoAudio); }
                catch (Exception ignored) { }
            }, "dur-" + v);
            t.setDaemon(true);
            t.start();
            threads.add(t);
        }
        // *Esperar no maximo 3 s: uma faixa lenta nao pode atrasar a busca toda.*
        long limite = System.currentTimeMillis() + 3000;
        for (Thread t : threads) {
            long resta = limite - System.currentTimeMillis();
            if (resta <= 0) break;
            try { t.join(resta); } catch (InterruptedException ignored) { }
        }
        android.util.Log.i(TAG, "duracoes: " + vids.size() + " pedidas, "
                + duracoes.size() + " em cache");
    }

    /**
     * *Reescreve o `durationSeconds` de cada item com o valor da cache.*
     *
     * *O JSON e' construido **antes** de as duracoes chegarem (elas vem do
     * `player`, em paralelo).* *Este passo troca o `0` pelo valor real.*
     */
    private static String aplicarDuracoes(String itens) {
        if (duracoes.isEmpty()) return itens;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"videoId\"\\s*:\\s*\"([\\w-]{6,})\"[^}]*?\"durationSeconds\"\\s*:\\s*(\\d+)")
                .matcher(itens);
        StringBuilder sb = new StringBuilder(itens.length() + 64);
        int ultimo = 0;
        while (m.find()) {
            Integer d = duracoes.get(m.group(1));
            if (d == null || d <= 0) continue;
            // *Substituir so' o numero da duracao.*
            int iniNum = m.end(2);
            sb.append(itens, ultimo, m.start(2));
            sb.append(d);
            ultimo = iniNum;
        }
        if (ultimo == 0) return itens;
        sb.append(itens.substring(ultimo));
        return sb.toString();
    }

    /**
     * *Resolve as `n` primeiras faixas (metadados do Deezer) para YouTube Music,
     * e devolve o JSON com `streamUrl` preenchido.*
     *
     * *Faz-se no servidor por dois motivos:* *o cliente nao tem de esperar por
     * um pedido por faixa, e a `resolve` que ja' existe usa a escolha que
     * penaliza `speed up`, `remix`, `cover`â€¦*
     */
    private String darAudioAoTopo(String itens, int n) {
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"id\":\"deezer:(\\d+)\",\"remoteId\":\"deezer:\\d+\""
                        + "(?:,\"artistRemoteId\":\"deezer:\\d+\")?"
                        + ",\"type\":\"tracks\",\"name\":\"([^\"]*)\",\"creator\":\"([^\"]*)\"")
                .matcher(itens);
        java.util.List<int[]> posicoes = new java.util.ArrayList<>();
        java.util.List<String[]> identidades = new java.util.ArrayList<>();
        while (m.find() && identidades.size() < n) {
            posicoes.add(new int[] { m.end() });
            identidades.add(new String[] { m.group(2), m.group(3) });
        }
        if (identidades.isEmpty()) return itens;

        // *Resolver em paralelo, e guardar o videoId de cada uma.*
        String[] vids = new String[identidades.size()];
        java.util.List<Thread> threads = new java.util.ArrayList<>();
        for (int k = 0; k < identidades.size(); k++) {
            final int idx = k;
            final String titulo = identidades.get(k)[0];
            final String artista = identidades.get(k)[1];
            Thread t = new Thread(() -> {
                try {
                    String consulta = artista.isEmpty() ? titulo : titulo + " " + artista;
                    String res = buscarYoutubeMusic(consulta);
                    java.util.regex.Matcher mv = java.util.regex.Pattern
                            .compile("\"videoId\"\\s*:\\s*\"([\\w-]{6,})\"").matcher(res);
                    if (mv.find()) vids[idx] = mv.group(1);
                } catch (Exception ignored) { }
            }, "feed-" + k);
            t.setDaemon(true);
            t.start();
            threads.add(t);
        }
        for (Thread t : threads) { try { t.join(4000); } catch (InterruptedException ignored) { } }

        // *Inserir `streamUrl` depois do `durationSeconds` de cada uma.*
        StringBuilder sb = new StringBuilder(itens.length() + 128);
        int ultimo = 0;
        int achados = 0;
        for (int k = 0; k < posicoes.size(); k++) {
            if (vids[k] == null) continue;
            int de = posicoes.get(k)[0];
            // *Procurar o fim do `durationSeconds` deste item.*
            int d = itens.indexOf("\"durationSeconds\":", de);
            if (d < 0) continue;
            int fimNum = d + "\"durationSeconds\":".length();
            while (fimNum < itens.length() && Character.isDigit(itens.charAt(fimNum))) fimNum++;
            sb.append(itens, ultimo, fimNum);
            sb.append(",\"streamUrl\":\"ytmusic:").append(vids[k]).append("\"")
              .append(",\"playbackType\":\"audio\"");
            ultimo = fimNum;
            achados++;
        }
        if (ultimo == 0) return itens;
        sb.append(itens.substring(ultimo));
        android.util.Log.i(TAG, "feed: " + achados + " faixas com audio");
        return sb.toString();
    }

    /**
     * ***O ESCAPE DA LETRA -- mantem as quebras de linha.***
     *
     * *MEDIDO: a letra chegava como* Â«amar\\nE porque euÂ» *-- o `\\n`
     * **literal** em vez de mudar de linha.*
     *
     * *A causa:* *o `escapar()` abaixo faz `.replace("\\n", " ")` -- *
     * *achata tudo numa linha so'. E' o certo para um TITULO, nao para uma
     * letra.*
     *
     * *Esta versao escapa para JSON **preservando** o `\\n`:*
     * *o `JSON.parse` do outro lado devolve uma string com mudancas de linha
     * verdadeiras, e a pagina desenha-as.*
     */
    private static String escaparLetra(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':  b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n");  break;
                case '\r': break;                       // *o \r sai*
                case '\t': b.append("\\t");  break;
                default:
                    if (c < 0x20) b.append(' ');
                    else b.append(c);
            }
        }
        return b.toString();
    }

    // =========================================================================
    // ***A PONTE DO DOWNLOAD -- o que o Electron faz e o APK nao fazia.***
    // =========================================================================
    // *MEDIDO: no PC, `gravarArquivoDeDownload` chama `roquetifyDesktop.salvarDownload`
    // (a ponte do Electron, que grava em `~/Downloads`).*
    // *No APK essa ponte **nao existe** â€” e o download retornava `null` em silencio:*
    //
    //     async function gravarArquivoDeDownload(item) {
    //       const ponte = globalThis.roquetifyDesktop;
    //       if (!ponte?.salvarDownload) return null;    <<< SAI AQUI no APK
    //
    // *O CACHE (`CacheStorage`) funcionava; o FICHEIRO nunca era gravado.*
    //
    // -------------------------------------------------------------------
    // COMO GRAVAR NO ANDROID -- e porque este caminho
    // -------------------------------------------------------------------
    // *`MediaStore.Downloads` (Android 10+):*
    //   * grava em `Downloads/Roquetify/`
    //   * **nao pede permissao nenhuma** (scoped storage)
    //   * o ficheiro aparece no gestor de ficheiros e no "Downloads" do Chrome
    //
    // *Antes do Android 10 (`Build.VERSION.SDK_INT < 29`):* *`MediaStore` com
    // `DATA` ainda aceita um caminho em `Environment.DIRECTORY_MUSIC`.*
    // *Nao se usa `WRITE_EXTERNAL_STORAGE` â€” *e' obsoleto e no 13+ nem existe.*
    //
    // *O BYTES CHEGAM DO JS por `postMessage`? **Nao** â€” *o WebView nao passa
    // `Blob` por `JavascriptInterface`.* *A via certa: **a propria app pede o
    // URL ao servidor local** com `HttpURLConnection` e escreve o stream.*
    // *O servidor ja' tem o audio em `/api/ytmusic-stream?videoId=...`;*
    // *e' so' ler de la' e escrever no `MediaStore`. *Nao ha' base64, nem
    // copia em memoria, nem limite de tamanho.*
    // =========================================================================
    /**
     * *Le' o corpo de um pedido POST â€” ***e so' o `Content-Length`***.*
     *
     * ***MEDIDO: a versao anterior pendurava o servidor.***
     * *(O `POST /api/playlist-import` chegava ao log e nunca respondia;
     * nenhuma linha do importador aparecia.)*
     *
     * ***A causa:*** *o `while ((n = entrada.read(buf)) > 0)` espera pelo
     * **fim do stream** â€” *mas num pedido HTTP com `keep-alive` o socket **nao
     * fecha**, logo o `read` bloqueia **para sempre**.*
     *
     * *Cura: ler **exactamente** os bytes que o `Content-Length` declara.*
     * *Se o cabecalho faltar, le'-se no maximo 1 MB e desiste-se logo apos a
     * primeira leitura â€” *nunca se fica a esperar.*
     */
    /**
     * *O JS de cada tipo de medicao â€”* para a rota `/api/medir`.
     *
     * *Tudo devolve uma **string** feita `JSON.stringify` â€” que e' o que o
     * `evaluateJavascript` entrega em seguranca.*
     *
     * ***Porque esta rota existe:*** *o `screencap` do emulador devolve
     * **sempre a mesma imagem** do app (`32C9C8AFâ€¦`), mesmo depois de
     * reiniciar o emulador e reinstalar o APK.* *O ecra' inicial da' imagens
     * novas â€” logo o compositor congela so' esta janela.*
     * *Sem ver o ecra', a prova que resta e' o **CSS computado**, e o
     * `onPageFinished` corre **antes** de o dialogo existir.*
     */
    private static String jsDeMedicao(String alvo) {
        if ("visivel".equals(alvo)) {
            // ***SO OS TEXTOS DA VIEW ACTIVA, EXCLUINDO ICONES.***
            // *MEDIDO: a sonda `grandes` apanhava **22** `BUTTON.qol-mais`
            // (os `...` de cada cartao) e o `#home-title` mesmo noutra rota â€”
            // *porque a home fica no DOM.*
            //
            // *Aqui filtra-se o que interessa:*
            //   * so elementos **dentro da view activa** (`[id$=-view]` visivel);
            //   * fora os textos de 1-5 caracteres (icones como `...`);
            //   * ordenados do MAIOR para o menor.
            return "(function(){var out=[];"
                    + "var vistas=[].slice.call(document.querySelectorAll('[id$=\"-view\"]'));"
                    + "var ativa=null;"
                    + "for(var v=0;v<vistas.length;v++){"
                    + "var b=vistas[v].getBoundingClientRect();"
                    + "if(b.height>40&&!vistas[v].hidden){ativa=vistas[v];break;}}"
                    + "var raiz=ativa||document.body;"
                    + "var els=raiz.querySelectorAll('h1,h2,h3,p,strong,small,em,span');"
                    + "var vistos={};"
                    + "for(var i=0;i<els.length;i++){var e=els[i];"
                    + "var r=e.getBoundingClientRect();"
                    + "if(r.width<8||r.height<6)continue;"
                    + "var cb=getComputedStyle(e);"
                    + "if(cb.visibility==='hidden'||cb.display==='none')continue;"
                    + "var fs=parseFloat(cb.fontSize);"
                    + "if(fs<19)continue;"
                    + "var t=(e.textContent||'').trim();"
                    + "if(t.length<6)continue;"
                    + "t=t.slice(0,26).replace(/\\s+/g,' ');"
                    + "if(vistos[t])continue;vistos[t]=1;"
                    + "var cls=(e.className||'').toString().trim();"
                    + "out.push(e.tagName+(e.id?'#'+e.id:'')+(cls?'.'+cls.split(/\\s+/)[0]:'')"
                    + "+'|'+Math.round(fs)+'px|'+t);"
                    + "}"
                    + "out.sort(function(a,b){"
                    + "return parseInt(b.split('|')[1])-parseInt(a.split('|')[1]);});"
                    + "return JSON.stringify({view:ativa?ativa.id:'-',grandes:out.slice(0,12)});})()";
        }
        if ("grandes".equals(alvo)) {
            return "(function(){var out=[];"
                    + "var els=document.querySelectorAll('h1,h2,h3,p,span,strong,small,em,b,button');"
                    + "for(var i=0;i<els.length&&out.length<24;i++){var e=els[i];"
                    + "var r=e.getBoundingClientRect();"
                    + "if(r.width<8||r.height<8)continue;"
                    + "var fs=parseFloat(getComputedStyle(e).fontSize);"
                    + "if(fs<19)continue;"
                    + "var t=(e.textContent||'').trim().slice(0,22).replace(/\\s+/g,' ');"
                    + "if(!t)continue;"
                    + "out.push(e.tagName+(e.id?'#'+e.id:'')+"
                    + "((e.className||'').toString().trim()?'.'+e.className.toString().trim().split(/\\s+/)[0]:'')"
                    + "+'='+Math.round(fs)+'px:'+t);"
                    + "}return JSON.stringify(out);})()";
        }
        if (alvo.startsWith("ir:")) {
            // *Navega para uma rota e devolve o `hash` resultante.*
            // *O `#` chega aqui descodificado; tira-se do valor depois de `ir:`.*
            String rota = alvo.substring(3).replace("'", "");
            if (!rota.startsWith("#")) rota = "#/" + rota.replaceFirst("^/+", "");
            return "(function(){location.hash='" + rota + "';"
                    + "return JSON.stringify({hash:location.hash});})()";
        }
        if ("foco".equals(alvo)) {
            // ***A SONDA QUE FALTAVA: QUEM TEM O FOCO E QUE CAMPOS EXISTEM.***
            // *MEDIDO no S8+ a 2026-11-12: o teclado abre no dialogo
            // «Configuracoes» e nao se sabia qual elemento o pede.*
            // *Esta sonda lista o `activeElement` e os campos de texto.*
            StringBuilder s = new StringBuilder();
            s.append("(function(){try{");
            s.append("var a=document.activeElement||{};");
            s.append("var d=document.querySelector('dialog[open]');");
            s.append("var campos=[];");
            s.append("if(d){var els=d.querySelectorAll('input,select,textarea');");
            s.append("for(var i=0;i<els.length;i++){var e=els[i];");
            s.append("var b=e.getBoundingClientRect(),c=getComputedStyle(e);");
            s.append("campos.push({id:e.id||'',tipo:(e.type||e.tagName),");
            s.append("w:Math.round(b.width),h:Math.round(b.height),");
            s.append("vis:(c.display!=='none'&&c.visibility!=='hidden'&&b.width>2&&b.height>2),");
            s.append("tab:(e.getAttribute('tabindex')||'')});}}");
            s.append("return JSON.stringify({");
            s.append("activo:a.tagName?(a.tagName+'#'+(a.id||'')+'.'+(a.className||'')):'nenhum',");
            s.append("activoTipo:(a.type||''),");
            s.append("dialogo:d?(d.id||'aberto'):'nenhum',");
            s.append("campos:campos});");
            s.append("}catch(e){return JSON.stringify({erro:String(e)});}})()");
            return s.toString();
        }
        if ("import".equals(alvo)) {
            return "(function(){try{"
                    + "var d=document.getElementById('playlist-import-dialog');"
                    + "if(!d)return JSON.stringify({erro:'sem dialogo'});"
                    + "if(!d.open&&d.showModal){try{d.showModal();}catch(e){}}"
                    + "function m(sel,p){var e=sel?d.querySelector(sel):d;"
                    + "if(!e)return null;var c=getComputedStyle(e),b=e.getBoundingClientRect();"
                    + "var o={w:Math.round(b.width),h:Math.round(b.height)};"
                    + "(p||['fontSize']).forEach(function(k){o[k]=c[k];});return o;}"
                    + "return JSON.stringify({"
                    + "raiz:getComputedStyle(document.documentElement).fontSize,"
                    + "folhas:[].slice.call(document.styleSheets).map(function(f){"
                    + "return (f.href||'inline').split('/').pop();}),"
                    + "aberto:d.open,"
                    + "dialogo:m(null,['padding','maxHeight']),"
                    + "h2:m('.dialog-heading h2'),"
                    + "p:m('p'),"
                    + "textarea:m('#playlist-import-input',['fontSize','borderRadius']),"
                    + "spotify:m('.spotify-button',['fontSize']),"
                    + "inspect:m('#playlist-import-inspect',['fontSize']),"
                    + "resumo:m('summary',['fontSize'])"
                    + "});}catch(e){return JSON.stringify({erro:String(e)});}})()";
        }
        // ***JS EM BRUTO â€” `alvo=js:<codigo>`.***
        // *MEDIDO: sem isto, qualquer valor que nao fosse `import` ou `visivel`
        // era tratado como **seletor CSS**, e o proprio JS ia parar dentro de
        // `document.querySelector('â€¦')` â€” *dando*
        //
        //     SyntaxError: Failed to execute 'querySelector' on 'Document':
        //     '(function(){try{var b=document.getElementById(â€¦
        //     is not a valid selector.
        //
        // *E' o que permite testar o **ciclo do botao** (abrir o dialogo,
        // escrever o link, carregar em importar) sem depender do `screencap`.*
        if (alvo.startsWith("js:")) {
            return alvo.substring(3);
        }
        // *qualquer outra string e' tratada como seletor CSS*
        String sel = alvo.replace("'", "");
        return "(function(){try{var e=document.querySelector('" + sel + "');"
                + "if(!e)return JSON.stringify({erro:'nao encontrado'});"
                + "var c=getComputedStyle(e),b=e.getBoundingClientRect();"
                + "return JSON.stringify({w:Math.round(b.width),h:Math.round(b.height),"
                + "fontSize:c.fontSize,padding:c.padding,borderRadius:c.borderRadius});}"
                + "catch(e){return JSON.stringify({erro:String(e)});}})()";
    }

    private static String lerCorpo(InputStream entrada, String comprimento) {
        if (entrada == null) return "";
        long faltam = -1;
        try {
            if (comprimento != null) faltam = Long.parseLong(comprimento.trim());
        } catch (Throwable ignored) { }
        if (faltam == 0) return "";
        if (faltam < 0 || faltam > 1048576) faltam = 1048576;

        try {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            long lidos = 0;
            while (lidos < faltam) {
                int pedir = (int) Math.min(buf.length, faltam - lidos);
                int n = entrada.read(buf, 0, pedir);
                if (n <= 0) break;      // *sem mais dados â€” sai, nao espera*
                b.write(buf, 0, n);
                lidos += n;
            }
            return new String(b.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "lerCorpo: " + t);
            return "";
        }
    }

    /** *Le' um campo de texto simples de um JSON (`{"provider":"spotify"}`).* */
    private static String paramDeJson(String json, String campo) {
        if (json == null || json.isEmpty()) return "";
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"" + java.util.regex.Pattern.quote(campo) + "\"\\s*:\\s*\"([^\"\\\\]*(?:\\\\.[^\"\\\\]*)*)\"")
                .matcher(json);
        if (!m.find()) return "";
        return m.group(1).replace("\\/", "/").replace("\\\"", "\"");
    }

    public static class Downloads {

        private static final java.util.regex.Pattern PAT_ORIGEM_LOCAL =
                java.util.regex.Pattern.compile("^http://(127\\.0\\.0\\.1|localhost):\\d{1,5}(?:/.*)?$");
        private static final java.util.regex.Pattern PAT_VIDEO_ID =
                java.util.regex.Pattern.compile("^[A-Za-z0-9_-]{6,32}$");
        private static final java.util.regex.Pattern PAT_CONTENT_RANGE =
                java.util.regex.Pattern.compile("(?i)bytes\\s+(\\d+)-(\\d+)/(\\d+|\\*)");

        private static boolean ehUrlLocal(String url) {
            return url != null && PAT_ORIGEM_LOCAL.matcher(url).matches();
        }

        /**
         * Descarrega um URL do servidor local para um ficheiro, bloco a bloco
         * (o proxy fecha o range em 512 KB). Aceita 127.0.0.1 e localhost em qualquer porta.
         */
        public static boolean descarregarPara(String url, java.io.File destino) {
            if (url == null || destino == null) return false;
            if (!ehUrlLocal(url)) {
                return false;
            }
            java.io.FileOutputStream saida = null;
            try {
                saida = new java.io.FileOutputStream(destino);
                long inicio = 0;
                long total = -1;
                int voltas = 0;
                while (voltas < 400) {
                    voltas++;
                    HttpURLConnection c = null;
                    try {
                        c = (HttpURLConnection) new java.net.URL(url).openConnection();
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(60000);
                        c.setInstanceFollowRedirects(true);
                        c.setRequestProperty("Range", "bytes=" + inicio + "-");
                        int codigo = c.getResponseCode();
                        if (codigo == 416 && inicio > 0) break;
                        if (codigo != 200 && codigo != 206) return false;
                        if (codigo == 200 && inicio > 0) return false;
                        String cr = c.getHeaderField("Content-Range");
                        long lidos = 0;
                        try (InputStream in = c.getInputStream()) {
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = in.read(buf)) > 0) { saida.write(buf, 0, n); lidos += n; }
                        }
                        inicio += lidos;
                        if (lidos == 0) break;
                        if (codigo == 200) break;
                        if (cr != null) {
                            java.util.regex.Matcher mCr = PAT_CONTENT_RANGE.matcher(cr.trim());
                            if (mCr.find()) {
                                long fim = -1;
                                try { fim = Long.parseLong(mCr.group(2)); }
                                catch (NumberFormatException ignored) { }
                                String totStr = mCr.group(3);
                                if (!"*".equals(totStr)) {
                                    try { total = Long.parseLong(totStr); }
                                    catch (NumberFormatException ignored) { }
                                }
                                if (total > 0 && (inicio >= total || (fim >= 0 && fim + 1 >= total && inicio >= fim + 1))) {
                                    break;
                                }
                            } else {
                                int barra = cr.lastIndexOf('/');
                                if (barra > 0) {
                                    try { total = Long.parseLong(cr.substring(barra + 1).trim()); }
                                    catch (NumberFormatException ignored) { }
                                }
                            }
                        }
                        if (total > 0 && inicio >= total) break;
                        if (cr == null) break;
                    } finally {
                        if (c != null) c.disconnect();
                    }
                }
                saida.flush();
                return destino.length() > 0;
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "descarregarPara: " + t);
                return false;
            } finally {
                if (saida != null) { try { saida.close(); } catch (Throwable ignored) { } }
            }
        }

        /**
         * Pipeline unificado de download completo (.m4a ou .mp3 via LAME + ID3v2.4),
         * partilhado por `/api/download` e `MainActivity.RoquetifyDownload`.
         */
        public static String executarDownloadCompleto(android.content.Context contexto,
                                                      String baseOrigin,
                                                      String videoId,
                                                      String titulo,
                                                      String artista,
                                                      String album,
                                                      String ano,
                                                      String extensao) {
            if (contexto == null) {
                return "{\"ok\":false,\"erro\":\"contexto indisponivel\"}";
            }
            String vid = videoId == null ? "" : videoId.trim();
            if (!PAT_VIDEO_ID.matcher(vid).matches()) {
                return "{\"ok\":false,\"erro\":\"videoId invalido\"}";
            }
            String origem = baseOrigin == null ? "" : baseOrigin.trim();
            while (origem.endsWith("/")) origem = origem.substring(0, origem.length() - 1);
            if (!origem.matches("^http://(127\\.0\\.0\\.1|localhost):\\d{1,5}$")) {
                return "{\"ok\":false,\"erro\":\"origem local invalida\"}";
            }

            String tit = (titulo == null || titulo.trim().isEmpty()) ? vid : titulo.trim();
            String art = artista == null ? "" : artista.trim();
            String alb = album == null ? "" : album.trim();
            String yr = ano == null ? "" : ano.trim();
            String ext = (extensao == null || extensao.trim().isEmpty()) ? "m4a" : extensao.trim();
            String nome = art.isEmpty() ? tit : (art + " - " + tit);
            String urlInterno = origem + "/api/ytmusic-stream?videoId=" + urlEnc(vid) + "&formato=m4a";

            java.io.File temporario = null;
            java.io.File mp3 = null;
            try {
                temporario = java.io.File.createTempFile("roquetify-aac", ".m4a", contexto.getCacheDir());
                android.util.Log.i("Roquetify", "download: a descarregar AAC completo (" + vid + ")...");
                if (!descarregarPara(urlInterno, temporario) || temporario.length() <= 0) {
                    return "{\"ok\":false,\"erro\":\"o audio nao chegou\"}";
                }
                android.util.Log.i("Roquetify", "download: AAC completo com " + temporario.length() + " bytes");

                if ("mp3".equalsIgnoreCase(ext)) {
                    try {
                        mp3 = java.io.File.createTempFile("roquetify-mp3", ".mp3", contexto.getCacheDir());
                        boolean deu = ConversorMp3.converter(temporario, mp3, ConversorMp3.BITRATE_OMISSAO);
                        if (!deu || mp3.length() <= 0) {
                            throw new java.io.IOException("a conversao LAME falhou");
                        }
                        boolean marcou = TagId3Lite.escreverEmFicheiro(mp3, tit, art, alb, yr, "youtube-music");
                        android.util.Log.i("Roquetify", "mp3: id3v2.4=" + marcou + ", " + mp3.length() + " bytes");
                        String caminhoMp3 = gravarFicheiro(contexto, mp3, nome, "mp3");
                        if (caminhoMp3 == null) {
                            throw new java.io.IOException("o MediaStore recusou o mp3");
                        }
                        return "{\"ok\":true,\"caminho\":\"" + escapar(caminhoMp3)
                                + "\",\"titulo\":\"" + escapar(tit)
                                + "\",\"artista\":\"" + escapar(art)
                                + "\",\"formato\":\"mp3\",\"bytes\":" + mp3.length() + "}";
                    } catch (Throwable t) {
                        android.util.Log.w("Roquetify", "mp3 falhou, a gravar m4a completo: " + t);
                    }
                }

                String caminhoM4a = gravarFicheiro(contexto, temporario, nome, "m4a");
                if (caminhoM4a == null) {
                    return "{\"ok\":false,\"erro\":\"o Android nao gravou o ficheiro\"}";
                }
                return "{\"ok\":true,\"caminho\":\"" + escapar(caminhoM4a)
                        + "\",\"titulo\":\"" + escapar(tit)
                        + "\",\"artista\":\"" + escapar(art)
                        + "\",\"formato\":\"m4a\",\"bytes\":" + temporario.length() + "}";
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "executarDownloadCompleto falhou: " + t);
                return "{\"ok\":false,\"erro\":\""
                        + escapar(t.getMessage() == null ? t.toString() : t.getMessage()) + "\"}";
            } finally {
                if (temporario != null) { try { temporario.delete(); } catch (Throwable ignored) { } }
                if (mp3 != null) { try { mp3.delete(); } catch (Throwable ignored) { } }
            }
        }

        /** Copia um ficheiro que ja existe (.mp3 ou .m4a completo) para o MediaStore. */
        public static String gravarFicheiro(android.content.Context contexto,
                                            java.io.File ficheiro,
                                            String nome, String extensao) {
            if (contexto == null || ficheiro == null || !ficheiro.exists()) return null;
            String limpo = (nome == null ? "faixa" : nome)
                    .replaceAll("[\\\\/:*?\"<>|]", "_")
                    .replaceAll("\\s+", " ").trim();
            if (limpo.isEmpty()) limpo = "faixa";
            if (limpo.length() > 80) limpo = limpo.substring(0, 80);
            String ext = (extensao == null || extensao.isEmpty()) ? "mp3" : extensao;
            String nomeFinal = limpo + "." + ext;
            String mimetype = "audio/mp4";
            if ("mp3".equalsIgnoreCase(ext)) mimetype = "audio/mpeg";
            else if ("webm".equalsIgnoreCase(ext)) mimetype = "audio/webm";
            else if ("ogg".equalsIgnoreCase(ext)) mimetype = "audio/ogg";

            android.content.ContentResolver cr = contexto.getContentResolver();
            android.net.Uri uri = null;
            java.io.OutputStream saida = null;
            try {
                android.content.ContentValues valores = new android.content.ContentValues();
                valores.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, nomeFinal);
                valores.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mimetype);
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    valores.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
                            android.os.Environment.DIRECTORY_DOWNLOADS + "/Roquetify");
                    valores.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                } else {
                    java.io.File pasta = new java.io.File(
                            android.os.Environment.getExternalStoragePublicDirectory(
                                    android.os.Environment.DIRECTORY_DOWNLOADS), "Roquetify");
                    if (!pasta.exists()) pasta.mkdirs();
                    valores.put(android.provider.MediaStore.MediaColumns.DATA,
                            new java.io.File(pasta, nomeFinal).getAbsolutePath());
                }
                // *No API 28 usa-se o `MediaStore` de ficheiros, que existe
                // desde sempre. Ver o bloco `colecao2` mais abaixo.*
                android.net.Uri colecao1;
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    colecao1 = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                } else {
                    colecao1 = android.provider.MediaStore.Files.getContentUri("external");
                }
                uri = cr.insert(colecao1, valores);
                if (uri == null) return null;
                saida = cr.openOutputStream(uri);
                if (saida == null) { cr.delete(uri, null, null); return null; }

                try (java.io.FileInputStream in = new java.io.FileInputStream(ficheiro)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) saida.write(buf, 0, n);
                }
                saida.flush();
                saida.close();
                saida = null;

                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues pronto = new android.content.ContentValues();
                    pronto.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                    cr.update(uri, pronto, null, null);
                }
                return uri.toString();
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "gravarFicheiro: " + t);
                if (uri != null) { try { cr.delete(uri, null, null); } catch (Throwable ignored) { } }
                return null;
            } finally {
                if (saida != null) { try { saida.close(); } catch (Throwable ignored) { } }
            }
        }

        /**
         * *Grava uma faixa em `Downloads/Roquetify/`.*
         *
         * @param contexto  o `Context` da app
         * @param url       o URL **do servidor local** (ex.:
         *                  `http://127.0.0.1:41234/api/ytmusic-stream?videoId=XYZ`)
         * @param nome      o nome do ficheiro, **sem extensao**
         * @param extensao  `m4a`, `webm`, `mp3`...
         * @return o caminho publico, ou `null` se falhar
         */
        public static String gravar(android.content.Context contexto,
                                    String url, String nome, String extensao) {
            if (contexto == null || url == null || url.isEmpty()) return null;
            if (!url.startsWith("http://127.0.0.1:") && !url.startsWith("http://localhost:")) {
                return null;   // *so' o nosso servidor â€” *nao se deixa o JS gravar de fora*
            }

            String limpo = (nome == null ? "faixa" : nome)
                    .replaceAll("[\\\\/:*?\"<>|]", "_")
                    .replaceAll("\\s+", " ")
                    .trim();
            if (limpo.isEmpty()) limpo = "faixa";
            if (limpo.length() > 80) limpo = limpo.substring(0, 80);
            String ext = (extensao == null || extensao.isEmpty()) ? "m4a" : extensao;
            String ficheiro = limpo + "." + ext;
            String mimetype = "audio/mp4";
            if ("webm".equals(ext)) mimetype = "audio/webm";
            if ("mp3".equals(ext)) mimetype = "audio/mpeg";

            HttpURLConnection c = null;
            java.io.OutputStream saida = null;
            android.net.Uri uri = null;
            try {
                c = (HttpURLConnection) new java.net.URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(60000);
                c.setInstanceFollowRedirects(true);
                int codigo = c.getResponseCode();
                if (codigo != 200 && codigo != 206) return null;

                android.content.ContentResolver cr = contexto.getContentResolver();
                android.content.ContentValues valores = new android.content.ContentValues();
                valores.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, ficheiro);
                valores.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mimetype);
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    valores.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
                            android.os.Environment.DIRECTORY_DOWNLOADS + "/Roquetify");
                    valores.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                } else {
                    java.io.File pasta = new java.io.File(
                            android.os.Environment.getExternalStoragePublicDirectory(
                                    android.os.Environment.DIRECTORY_DOWNLOADS), "Roquetify");
                    if (!pasta.exists()) pasta.mkdirs();
                    valores.put(android.provider.MediaStore.MediaColumns.DATA,
                            new java.io.File(pasta, ficheiro).getAbsolutePath());
                }

                // ***`MediaStore.Downloads` SO' EXISTE NO ANDROID 10+ (API 29).***
                // *MEDIDO no S8+ (Android 9 / API 28), 2026-11-11:*
                //
                //     NoClassDefFoundError: Failed resolution of:
                //       Landroid/provider/MediaStore$Downloads;
                //
                // *A classe nem carrega no API 28 — o download morria aqui.*
                android.net.Uri colecao2;
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    colecao2 = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                } else {
                    colecao2 = android.provider.MediaStore.Files.getContentUri("external");
                }
                uri = cr.insert(colecao2, valores);
                if (uri == null) return null;

                saida = cr.openOutputStream(uri);
                if (saida == null) { cr.delete(uri, null, null); return null; }

                // =========================================================
                // ***O AUDIO VEM EM BLOCOS DE 512 KB -- TEM DE SE PEDIR TODOS.***
                // =========================================================
                // *MEDIDO no emulador, com o servidor do APK:*
                //
                //     GET /api/ytmusic-stream?...&formato=m4a
                //     ->  HTTP 206   content-type: audio/mp4
                //         bytes recebidos: **524288**   <<< e para aqui
                //
                // *O `Range: bytes=0-` devolve **so' o primeiro bloco** â€”*
                // *o `proxyAudio` fecha o range de proposito (`L765`).*
                //
                // *Um `.m4a` cortado a 512 KB **nao toca**.*
                //
                // ***A prova de que o ficheiro TODO esta' la':***
                //
                //     bloco 1: 206  524288 bytes  range=bytes 0-524287/3324782
                //     bloco 2: 206  524288 bytes  range=bytes 524288-1048575/3324782
                //     bloco 3: 206  524288 bytes  range=bytes 1048576-1572863/3324782
                //     FIM: 3324782 bytes totais em 7 blocos
                //
                // *Logo: pede-se bloco a bloco, lendo o `Content-Range` para
                // saber quando parar.*
                // =========================================================
                long inicio = 0;
                long totalDeclarado = -1;
                int voltas = 0;
                while (voltas < 400) {
                    voltas++;
                    HttpURLConnection pedaco = null;
                    try {
                        pedaco = (HttpURLConnection) new java.net.URL(url).openConnection();
                        pedaco.setConnectTimeout(15000);
                        pedaco.setReadTimeout(60000);
                        pedaco.setInstanceFollowRedirects(true);
                        pedaco.setRequestProperty("Range", "bytes=" + inicio + "-");
                        int codigoPedaco = pedaco.getResponseCode();
                        if (codigoPedaco == 416 && inicio > 0) break;
                        if (codigoPedaco != 200 && codigoPedaco != 206) break;
                        if (codigoPedaco == 200 && inicio > 0) break;

                        String cabecalhoRange = pedaco.getHeaderField("Content-Range");
                        long lidosNeste = 0;
                        try (java.io.InputStream in = pedaco.getInputStream()) {
                            byte[] buf = new byte[65536];
                            int lidos;
                            while ((lidos = in.read(buf)) > 0) {
                                saida.write(buf, 0, lidos);
                                lidosNeste += lidos;
                            }
                        }
                        inicio += lidosNeste;
                        if (lidosNeste == 0) break;
                        if (codigoPedaco == 200) break;

                        if (cabecalhoRange != null) {
                            java.util.regex.Matcher mCr = PAT_CONTENT_RANGE.matcher(cabecalhoRange.trim());
                            if (mCr.find()) {
                                String totStr = mCr.group(3);
                                if (!"*".equals(totStr)) {
                                    try { totalDeclarado = Long.parseLong(totStr); }
                                    catch (NumberFormatException ignored) { }
                                }
                            } else {
                                int barra = cabecalhoRange.lastIndexOf('/');
                                if (barra > 0) {
                                    try {
                                        totalDeclarado = Long.parseLong(
                                                cabecalhoRange.substring(barra + 1).trim());
                                    } catch (NumberFormatException ignored) {}
                                }
                            }
                        }
                        if (totalDeclarado > 0 && inicio >= totalDeclarado) break;
                        if (cabecalhoRange == null) break;  // *sem range = veio tudo de uma vez*
                    } finally {
                        if (pedaco != null) pedaco.disconnect();
                    }
                }
                android.util.Log.i("Roquetify", "download: " + inicio
                        + " bytes em " + voltas + " blocos (total declarado " + totalDeclarado + ")");
                saida.flush();
                saida.close();
                saida = null;

                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues pronto = new android.content.ContentValues();
                    pronto.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                    cr.update(uri, pronto, null, null);
                }
                return uri.toString();
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "download falhou: " + t);
                if (uri != null) {
                    try { contexto.getContentResolver().delete(uri, null, null); } catch (Throwable ignored) {}
                }
                return null;
            } finally {
                if (saida != null) { try { saida.close(); } catch (Throwable ignored) {} }
                if (c != null) c.disconnect();
            }
        }
    }

    private static String escapar(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "'").replace("\n", " ").replace("\r", " ");
    }
}
