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
    private final Object oauth4173Lock = new Object();
    private volatile ServerSocket servidorOAuth4173;
    private Thread lacoOAuth4173;
    private volatile boolean aCorrer;
    volatile int porta;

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

    private static final long CACHE_LETRA_TTL_MS = 6L * 60L * 60L * 1000L;
    private static final long CACHE_LETRA_NEGATIVO_TTL_MS = 90L * 1000L;
    private static final Map<String, EntradaCacheJson> cacheLetras =
            new java.util.LinkedHashMap<String, EntradaCacheJson>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, EntradaCacheJson> eldest) {
                    return size() > 256;
                }
            };

    static void limparCacheLetrasParaTestes() {
        synchronized (cacheLetras) {
            cacheLetras.clear();
        }
    }

    private static final long URL_AUDIO_CACHE_TTL_MS = 90L * 1000L;
    private static final class UrlAudioCacheada {
        final String url;
        final String ua;
        final long expiraEm;
        UrlAudioCacheada(String url, String ua, long expiraEm) {
            this.url = url;
            this.ua = ua;
            this.expiraEm = expiraEm;
        }
    }
    private final Map<String, UrlAudioCacheada> cacheUrlAudio =
            new java.util.concurrent.ConcurrentHashMap<>();

    // *O `Context` da app, guardado â€” *a `Downloads.gravar` precisa dele para
    // falar com o `ContentResolver`.*
    private final Context contexto;

    // *O resultado do ultimo download -- *o JS consulta para saber se gravou.*
    private static volatile String estadoDoDownload = null;

    // =========================================================================
    // ONDA 5 / ONDA 7 / ONDA 8 — OAUTH PERMANENTE, POOL MULTI-OAUTH & PERSISTENCIA
    // =========================================================================
    private static final String OAUTH_PREFS_NOME = "roquetify_oauth";
    private static final String OAUTH_PREF_CONFIG = "oauth_config_json";
    private static final String OAUTH_PREF_YT_SESSOES = "yt_sessions_json";
    private static final String OAUTH_PREF_SP_SESSOES = "sp_sessions_json";
    private static final long OAUTH_COOKIE_MAX_AGE = 2592000L; // 30 dias
    private static final int OAUTH_MAX_POOL = 50;

    static final class GoogleOAuthClient {
        final String clientId;
        final String clientSecret;
        final String label;
        GoogleOAuthClient(String clientId, String clientSecret, String label) {
            this.clientId = clientId == null ? "" : clientId.trim();
            this.clientSecret = clientSecret == null ? "" : clientSecret.trim();
            this.label = label == null ? "" : label.trim();
        }
    }

    static final class SpotifyOAuthClient {
        final String clientId;
        final String label;
        SpotifyOAuthClient(String clientId, String label) {
            this.clientId = clientId == null ? "" : clientId.trim();
            this.label = label == null ? "" : label.trim();
        }
    }

    static volatile String oauthGoogleClientId = "";
    static volatile String oauthGoogleClientSecret = "";
    static volatile String oauthSpotifyClientId = "";
    static final java.util.List<GoogleOAuthClient> oauthGoogleClients =
            new java.util.concurrent.CopyOnWriteArrayList<>();
    static final java.util.List<SpotifyOAuthClient> oauthSpotifyClients =
            new java.util.concurrent.CopyOnWriteArrayList<>();
    static final java.util.concurrent.atomic.AtomicInteger oauthGoogleRr =
            new java.util.concurrent.atomic.AtomicInteger(0);
    static final java.util.concurrent.atomic.AtomicInteger oauthSpotifyRr =
            new java.util.concurrent.atomic.AtomicInteger(0);
    private static volatile Context oauthContextoPersist = null;

    static final String YT_COOKIE_NOME = "roquetify_yt_session";
    private static final long YT_PENDENTE_TTL_MS = 10L * 60L * 1000L;
    private static final long YT_REFRESH_MARGEM_MS = 60L * 1000L;
    private static final int YT_MAX_ENTRADAS = 32;
    private static final int YT_MAX_PLAYLISTS = 50;
    private static final int YT_MAX_NOS = 25000;
    private static final java.security.SecureRandom YT_RAND = new java.security.SecureRandom();
    static final String YT_DEFAULT_TOKEN_URL = "https://oauth2.googleapis.com/token";
    static volatile String ytTokenUrl = YT_DEFAULT_TOKEN_URL;
    static volatile String ytTokenProxyUrl = "https://roquetify-oauth.vercel.app/google/token";
    static volatile String ytChannelsMeUrl = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";
    static volatile String ytApiBaseUrl = "https://www.googleapis.com";
    static volatile String deezerApiBaseUrl = "https://api.deezer.com";
    static volatile String spProfileBaseUrl = "https://spclient.wg.spotify.com";

    static final class YtPendente {
        final String sessionId;
        final String codeVerifier;
        final String clientId;
        final String clientSecret;
        final String redirectUri;
        final boolean externalBrowser;
        final long expiraEm;
        YtPendente(String sessionId, String codeVerifier, String clientId,
                   String clientSecret, String redirectUri, boolean externalBrowser, long expiraEm) {
            this.sessionId = sessionId;
            this.codeVerifier = codeVerifier;
            this.clientId = clientId;
            this.clientSecret = clientSecret;
            this.redirectUri = redirectUri;
            this.externalBrowser = externalBrowser;
            this.expiraEm = expiraEm;
        }
    }

    static final class YtSessao {
        volatile String accessToken;
        volatile String refreshToken;
        final String clientId;
        final String clientSecret;
        volatile long expiraEm;
        volatile String channelTitle;
        final Object refreshLock = new Object();
        YtSessao(String accessToken, long expiraEm, String channelTitle) {
            this(accessToken, "", "", "", expiraEm, channelTitle);
        }
        YtSessao(String accessToken, String refreshToken, String clientId,
                 String clientSecret, long expiraEm, String channelTitle) {
            this.accessToken = accessToken == null ? "" : accessToken;
            this.refreshToken = refreshToken == null ? "" : refreshToken;
            this.clientId = clientId == null ? "" : clientId;
            this.clientSecret = clientSecret == null ? "" : clientSecret;
            this.expiraEm = expiraEm;
            this.channelTitle = channelTitle;
        }
    }

    static final java.util.Map<String, YtPendente> ytPendentes =
            new java.util.concurrent.ConcurrentHashMap<>();
    static final java.util.Map<String, YtSessao> ytSessoes =
            new java.util.concurrent.ConcurrentHashMap<>();

    // =========================================================================
    // ONDA 7 / ONDA 8 — SPOTIFY OAUTH PKCE (S256) + PLAYLISTS AUTENTICADAS
    // =========================================================================
    static final String SP_COOKIE_NOME = "roquetify_spotify";
    private static final long SP_PENDENTE_TTL_MS = 10L * 60L * 1000L;
    private static final long SP_IDLE_TTL_MS = 30L * 24L * 60L * 60L * 1000L;
    private static final long SP_REFRESH_MARGEM_MS = 30L * 1000L;
    private static final int SP_MAX_ENTRADAS = 32;
    private static final int SP_MAX_PLAYLISTS = 50;
    private static final java.util.regex.Pattern PAT_SP_CLIENT_ID =
            java.util.regex.Pattern.compile("^[a-fA-F0-9]{32}$");
    private static final java.util.regex.Pattern PAT_SP_PLAYLIST_ID =
            java.util.regex.Pattern.compile("^[A-Za-z0-9]{22}$");
    private static final java.util.regex.Pattern PAT_SP_ITEM_ID =
            java.util.regex.Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    static volatile String spTokenUrl = "https://accounts.spotify.com/api/token";
    static volatile String spApiBaseUrl = "https://api.spotify.com";

    static final class SpPendente {
        final String sessionId;
        final String codeVerifier;
        final String clientId;
        final String redirectUri;
        final boolean externalBrowser;
        final long expiraEm;
        SpPendente(String sessionId, String codeVerifier, String clientId,
                   String redirectUri, boolean externalBrowser, long expiraEm) {
            this.sessionId = sessionId;
            this.codeVerifier = codeVerifier;
            this.clientId = clientId;
            this.redirectUri = redirectUri;
            this.externalBrowser = externalBrowser;
            this.expiraEm = expiraEm;
        }
    }

    static final class SpSessao {
        volatile String accessToken;
        volatile String refreshToken;
        final String clientId;
        volatile long expiraEm;
        volatile long idleExpiraEm;
        volatile String accountName;
        final Object refreshLock = new Object();
        SpSessao(String accessToken, String refreshToken, String clientId,
                 long expiraEm, long idleExpiraEm) {
            this(accessToken, refreshToken, clientId, expiraEm, idleExpiraEm, "");
        }
        SpSessao(String accessToken, String refreshToken, String clientId,
                 long expiraEm, long idleExpiraEm, String accountName) {
            this.accessToken = accessToken;
            this.refreshToken = refreshToken == null ? "" : refreshToken;
            this.clientId = clientId;
            this.expiraEm = expiraEm;
            this.idleExpiraEm = idleExpiraEm;
            this.accountName = accountName == null ? "" : accountName;
        }
    }

    static final java.util.Map<String, SpPendente> spPendentes =
            new java.util.concurrent.ConcurrentHashMap<>();
    static final java.util.Map<String, SpSessao> spSessoes =
            new java.util.concurrent.ConcurrentHashMap<>();

    ServidorLocal(Context contexto) {
        this.contexto = contexto != null ? contexto.getApplicationContext() : null;
        this.assets = this.contexto != null ? this.contexto.getAssets() : null;
        if (this.contexto != null) {
            oauthContextoPersist = this.contexto;
            carregarOAuthPersistido(this.contexto);
        }
    }

    int porta() { return porta; }

    private static ServerSocket abrirServerSocketLoopback(int portaDesejada, InetAddress loopback) throws IOException {
        ServerSocket ss = new ServerSocket();
        try {
            ss.setReuseAddress(true);
            ss.bind(new java.net.InetSocketAddress(loopback, portaDesejada), 128);
            return ss;
        } catch (IOException e) {
            try { ss.close(); } catch (IOException ignored) { }
            throw e;
        }
    }

    int arrancar() {
        if (aCorrer) return porta;
        try {
            // =================================================================
            // PORTA FIXA 4173 -> FALLBACK 4174 -> FALLBACK 0 (COM SO_REUSEADDR)
            // =================================================================
            // Impede que o Android Lite zere localStorage/IndexedDB a cada abertura
            // e estabiliza o redirect_uri OAuth (http://127.0.0.1:4173/login e /api/...).
            InetAddress loopback = InetAddress.getByName("127.0.0.1");
            try {
                servidor = abrirServerSocketLoopback(4173, loopback);
            } catch (java.net.BindException e4173) {
                android.util.Log.w(TAG, "porta 4173 ocupada, tentando 4174: " + e4173.getMessage());
                try {
                    servidor = abrirServerSocketLoopback(4174, loopback);
                } catch (java.net.BindException e4174) {
                    android.util.Log.w(TAG, "porta 4174 ocupada, usando porta aleatoria: " + e4174.getMessage());
                    servidor = abrirServerSocketLoopback(0, loopback);
                }
            }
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
        pararLanSyncHostInterno();
        fecharEscutaOAuth4173();
        try { if (servidor != null) servidor.close(); } catch (IOException ignored) { }
        servidor = null;
        porta = 0;
    }

    /**
     * Garante um listener temporario em 127.0.0.1:4173 quando o servidor principal
     * arrancou numa porta de fallback (!= 4173) e o Spotify OAuth built-in exige
     * a porta registada 4173 (`http://127.0.0.1:4173/login`).
     */
    boolean garantirEscutaOAuth4173() {
        if (porta == 4173) return true;
        if (!aCorrer) return false;
        synchronized (oauth4173Lock) {
            if (servidorOAuth4173 != null && !servidorOAuth4173.isClosed()) {
                return true;
            }
            try {
                final ServerSocket ss = abrirServerSocketLoopback(4173, InetAddress.getByName("127.0.0.1"));
                servidorOAuth4173 = ss;
                lacoOAuth4173 = new Thread(() -> {
                    while (aCorrer && !ss.isClosed()) {
                        try {
                            Socket cliente = ss.accept();
                            Thread t = new Thread(() -> tratar(cliente), "roquetify-oauth4173-req");
                            t.setDaemon(true);
                            t.start();
                        } catch (IOException e) {
                            if (aCorrer && !ss.isClosed()) {
                                android.util.Log.w(TAG, "accept oauth 4173: " + e.getMessage());
                            }
                        }
                    }
                }, "roquetify-oauth-4173");
                lacoOAuth4173.setDaemon(true);
                lacoOAuth4173.start();
                android.util.Log.i(TAG, "listener auxiliar Spotify OAuth ativo em http://127.0.0.1:4173");
                return true;
            } catch (IOException e) {
                android.util.Log.w(TAG, "nao foi possivel abrir listener auxiliar 4173: " + e.getMessage());
                return false;
            }
        }
    }

    void fecharEscutaOAuth4173() {
        synchronized (oauth4173Lock) {
            ServerSocket ss = servidorOAuth4173;
            servidorOAuth4173 = null;
            lacoOAuth4173 = null;
            if (ss != null) {
                try { ss.close(); } catch (IOException ignored) { }
            }
        }
    }

    private void agendarFechoOAuth4173SeOcioso() {
        if (servidorOAuth4173 == null) return;
        Thread t = new Thread(() -> {
            try { Thread.sleep(15000L); } catch (InterruptedException ignored) { return; }
            spLimparExpirados();
            if (spPendentes.isEmpty()) {
                fecharEscutaOAuth4173();
            }
        }, "roquetify-oauth4173-close");
        t.setDaemon(true);
        t.start();
    }

    int portaCallbackSpotifyPara(String clientId, boolean iniciarEscutaSeNecessario) {
        if (porta == 4173) return 4173;
        if (clientId != null && SPOTIFY_DESKTOP_PKCE_CLIENT_ID.equalsIgnoreCase(clientId.trim())) {
            ServerSocket aux = servidorOAuth4173;
            if (aux != null && !aux.isClosed()) return 4173;
            if (iniciarEscutaSeNecessario && garantirEscutaOAuth4173()) return 4173;
        }
        return porta;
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

            if (alvo.startsWith("/api/")
                    || alvo.equals("/login")
                    || alvo.startsWith("/login?")
                    || alvo.startsWith("/login#")) {
                int hashIdx = alvo.indexOf('#');
                String alvoApi = hashIdx >= 0 ? alvo.substring(0, hashIdx) : alvo;
                responderApi(alvoApi, metodo, cabecalhos, entrada, saida);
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
        while (limpo.startsWith("/")) limpo = limpo.substring(1);
        if (limpo.isEmpty()) limpo = "index.html";
        if ("favicon.ico".equalsIgnoreCase(limpo)) limpo = "icons/roquetify.svg";
        byte[] corpo = null;
        boolean veioDoOta = false;
        java.io.File arqOta = obterArquivoOtaAndroid(limpo);
        if (arqOta != null) {
            try (InputStream in = new java.io.FileInputStream(arqOta)) {
                corpo = lerTudo(in);
                veioDoOta = true;
            } catch (IOException ignored) {
                corpo = null;
            }
        }
        if (corpo == null) {
            // *O `aapt2 -A assets` poe o CONTEUDO da pasta `assets` na raiz do
            // `assets/` do apk -- *logo o caminho aqui e' so' o relativo.*
            // *A primeira versao usava `"assets/" + limpo` e dava **404 em tudo**
            // (medido: `/`, `/styles.css`, `/src/app.js` -> 404).*
            if (assets == null) {
                byte[] erro = ("nao encontrado: " + limpo).getBytes(StandardCharsets.UTF_8);
                cabecalho(saida, "404 Not Found", "text/plain; charset=utf-8", erro.length);
                saida.write(erro);
                return;
            }
            try (InputStream in = assets.open(limpo)) {
                corpo = lerTudo(in);
            } catch (IOException naoExiste) {
                byte[] erro = ("nao encontrado: " + limpo).getBytes(StandardCharsets.UTF_8);
                cabecalho(saida, "404 Not Found", "text/plain; charset=utf-8", erro.length);
                saida.write(erro);
                return;
            }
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
        if (veioDoOta || baixo.endsWith(".html") || baixo.isEmpty()) {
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
    void responderApi(String alvo, String metodo, Map<String, String> cab,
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
            String provedor = paramDeJson(corpo, "provider").trim();
            String idPl = paramDeJson(corpo, "id").trim();
            String urlPl = paramDeJson(corpo, "url").trim();

            // Detectar Spotify Musicas Curtidas (`open.spotify.com/collection/tracks` / `spotify:collection:tracks`)
            boolean ehSpotifyCurtidas = (!urlPl.isEmpty()
                    && (urlPl.contains("open.spotify.com/collection/tracks")
                        || urlPl.contains("spotify:collection:tracks")))
                    || (provedor.equalsIgnoreCase("spotify")
                        && ("liked".equalsIgnoreCase(idPl)
                            || "collection".equalsIgnoreCase(idPl)
                            || "collection/tracks".equalsIgnoreCase(idPl)
                            || "tracks".equalsIgnoreCase(idPl)));
            if (ehSpotifyCurtidas) {
                String tokenSp = extrairBearerToken(cab.get("authorization"));
                if (tokenSp == null || tokenSp.isEmpty()) {
                    tokenSp = spObterTokenValido(cab.get("cookie"));
                }
                if (tokenSp == null || tokenSp.isEmpty()) {
                    jsonErroNoStore(saida, 401,
                            "Conecte sua conta Spotify para importar suas Musicas Curtidas.", "ACCESS_TOKEN_REQUIRED");
                    return;
                }
                SpImportResultado resCurt = importarSpotifyLiked(tokenSp);
                if (resCurt.sucesso) {
                    jsonNoStore(saida, resCurt.json);
                } else {
                    jsonErroNoStore(saida, resCurt.httpStatus, resCurt.erro, resCurt.codigoErro);
                }
                return;
            }

            // *O `id` pode vir vazio se o front mandar so' o `url`.*
            if (!urlPl.isEmpty() && (urlPl.contains("youtube.com") || urlPl.contains("youtu.be"))) {
                if (provedor.isEmpty()) provedor = "youtube";
                if (idPl.isEmpty()) {
                    java.util.regex.Matcher myt =
                            java.util.regex.Pattern.compile("[?&]list=([A-Za-z0-9_-]{2,128})").matcher(urlPl);
                    if (myt.find()) idPl = myt.group(1);
                }
            }
            if (!urlPl.isEmpty()
                    && (urlPl.contains("deezer.com") || urlPl.contains("deezer.page.link")
                        || urlPl.contains("link.deezer.com"))) {
                if (provedor.isEmpty()) provedor = "deezer";
                if (idPl.isEmpty()) {
                    idPl = extrairIdPlaylistDeezerDeUrl(urlPl);
                }
            }
            if (idPl.isEmpty() && !urlPl.isEmpty()) {
                java.util.regex.Matcher m =
                        java.util.regex.Pattern.compile("playlist/([A-Za-z0-9]{22})").matcher(urlPl);
                if (m.find()) {
                    idPl = m.group(1);
                } else {
                    java.util.regex.Matcher mEnt =
                            java.util.regex.Pattern.compile("(album|track|artist)/([A-Za-z0-9]{22})").matcher(urlPl);
                    if (mEnt.find()) idPl = mEnt.group(1).toLowerCase() + ":" + mEnt.group(2);
                }
            }
            if (provedor.isEmpty()) provedor = "spotify";

            if (provedor.equalsIgnoreCase("deezer")) {
                if (idPl.startsWith("deezer:playlist:")) idPl = idPl.substring("deezer:playlist:".length());
                else if (idPl.startsWith("deezer:")) idPl = idPl.substring("deezer:".length());
                if (idPl.isEmpty() && !urlPl.isEmpty()) {
                    idPl = extrairIdPlaylistDeezerDeUrl(urlPl);
                }
                if (idPl.isEmpty() || !idPl.matches("\\d+")) {
                    jsonErroNoStore(saida, 400, "Identificador de playlist do Deezer invalido.", "INVALID_PLAYLIST");
                    return;
                }
                SpImportResultado resDz = importarPlaylistDeezer(idPl);
                if (resDz.sucesso) {
                    jsonNoStore(saida, resDz.json);
                } else {
                    jsonErroNoStore(saida, resDz.httpStatus, resDz.erro, resDz.codigoErro);
                }
                return;
            }

            if (idPl.isEmpty()) {
                jsonErro(saida, 400, "sem id da playlist");
                return;
            }
            if (provedor.equalsIgnoreCase("youtube")) {
                String tokenYt = extrairBearerToken(cab.get("authorization"));
                if (tokenYt == null || tokenYt.isEmpty()) {
                    tokenYt = ytObterTokenValido(cab.get("cookie"));
                }
                if ("LL".equalsIgnoreCase(idPl)) {
                    if (tokenYt == null || tokenYt.isEmpty()) {
                        jsonErroNoStore(saida, 401,
                                "Conecte sua conta Google/YouTube para importar seus videos marcados com Gostei (list=LL).",
                                "ACCESS_TOKEN_REQUIRED");
                        return;
                    }
                    SpImportResultado resYtLiked = importarYoutubeLiked(tokenYt);
                    if (resYtLiked.sucesso) {
                        jsonNoStore(saida, resYtLiked.json);
                    } else {
                        jsonErroNoStore(saida, resYtLiked.httpStatus, resYtLiked.erro, resYtLiked.codigoErro);
                    }
                    return;
                }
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

            // Suporte zero-login a albuns, faixas e top faixas de artista do Spotify
            if (idPl.startsWith("album:") || idPl.startsWith("track:") || idPl.startsWith("artist:")) {
                String[] spEnt = idPl.split(":", 2);
                String tipoEnt = spEnt[0];
                String rawEntId = spEnt.length > 1 ? spEnt[1] : "";
                String respEnt = null;
                try {
                    if ("album".equals(tipoEnt)) respEnt = SpotifyPlaylistInteira.lerAlbum(rawEntId);
                    else if ("track".equals(tipoEnt)) respEnt = SpotifyPlaylistInteira.lerFaixa(rawEntId);
                } catch (Throwable t) {
                    android.util.Log.w(TAG, "pathfinder " + tipoEnt + " falhou: " + t);
                }
                if (respEnt == null) {
                    respEnt = PlaylistImportador.doEntidadeSpotify(tipoEnt, rawEntId);
                }
                if (respEnt == null) {
                    jsonErro(saida, 502, "o Spotify nao devolveu este item");
                    return;
                }
                json(saida, respEnt);
                return;
            }

            // Caminho autenticado Spotify (Onda 7): cookie de sessao ou Authorization: Bearer
            // quando !publicPreview -> metadados + paginacao /v1/playlists/{id}/items + snapshot_id.
            boolean publicPreview = paramBoolDeJson(corpo, "publicPreview");
            if (!publicPreview) {
                String tokenSp = extrairBearerToken(cab.get("authorization"));
                if (tokenSp == null || tokenSp.isEmpty()) {
                    tokenSp = spObterTokenValido(cab.get("cookie"));
                }
                if (tokenSp != null && !tokenSp.isEmpty()) {
                    SpImportResultado resSp = importarPlaylistSpotifyAutenticado(idPl, tokenSp);
                    if (resSp.sucesso) {
                        jsonNoStore(saida, resSp.json);
                        return;
                    }
                    // Failover Pathfinder autenticado (cobre listas privadas/colaborativas e /v1 403/429)
                    if (resSp.httpStatus == 403 || resSp.httpStatus == 429 || resSp.httpStatus == 502 || resSp.httpStatus == 0) {
                        try {
                            String pfAuth = SpotifyPlaylistInteira.lerComToken(idPl, tokenSp);
                            if (pfAuth != null) {
                                jsonNoStore(saida, pfAuth);
                                return;
                            }
                        } catch (Throwable ignored) { }
                    }
                    // Se o token estiver expirado/recusado (401/403/404/429), tenta o caminho público
                    // zero-login (Pathfinder/embed) antes de falhar playlists públicas.
                    if (resSp.httpStatus != 401 && resSp.httpStatus != 403 && resSp.httpStatus != 404 && resSp.httpStatus != 429) {
                        jsonErroNoStore(saida, resSp.httpStatus, resSp.erro, resSp.codigoErro);
                        return;
                    }
                }
            }

            // =================================================================
            // ***O `PATHFINDER` PRIMEIRO — ELE TRAZ A LISTA INTEIRA (ZERO-LOGIN).***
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
            String spTokProv = spObterTokenValido(cab.get("cookie"));
            boolean spOk = spTokProv != null && !spTokProv.isEmpty();
            json(saida, "{\"providers\":["
                    + "{\"id\":\"youtube-music\",\"label\":\"YouTube Music\",\"configured\":true,\"audio\":true,\"audioScope\":\"full\"},"
                    + "{\"id\":\"youtube-video\",\"label\":\"V\u00eddeos do YouTube\",\"configured\":true,\"audio\":true,\"audioScope\":\"full\"},"
                    + "{\"id\":\"spotify\",\"label\":\"Spotify\",\"configured\":" + spOk + ",\"audio\":false,\"audioScope\":\"preview\"},"
                    + "{\"id\":\"deezer\",\"label\":\"Deezer\",\"configured\":true,\"audio\":false,\"audioScope\":\"preview\"},"
                    + "{\"id\":\"audius\",\"label\":\"Audius\",\"configured\":true,\"audio\":true,\"audioScope\":\"full\"},"
                    + "{\"id\":\"hearthis\",\"label\":\"Hearthis.at\",\"configured\":true,\"audio\":true,\"audioScope\":\"full\"},"
                    + "{\"id\":\"itunes\",\"label\":\"iTunes\",\"configured\":true,\"audio\":false,\"audioScope\":\"preview\"},"
                    + "{\"id\":\"internet-archive\",\"label\":\"Internet Archive\",\"configured\":true,\"audio\":true,\"audioScope\":\"full\"},"
                    + "{\"id\":\"radio-browser\",\"label\":\"Radio Browser\",\"configured\":true,\"audio\":true,\"audioScope\":\"live\"}"
                    + "]}");
            return;
        }

        // Busca multi-plataforma com filtro ?sources= e paridade com o PC.
        if (caminho.equals("/api/music-search")) {
            String texto = param(query, "q");
            if (texto.isEmpty()) { json(saida, "{\"items\":[],\"nextOffset\":null,\"providers\":[]}"); return; }
            String categoria = param(query, "category");
            if (categoria.isEmpty()) categoria = "all";
            boolean expandida = "1".equals(param(query, "expandida"));
            String sourcesRaw = param(query, "sources");
            java.util.Set<String> fontesSel = parseFontesBuscaAndroid(sourcesRaw);
            String tokenSpBusca = spObterTokenValido(cab.get("cookie"));
            boolean spConectado = tokenSpBusca != null && !tokenSpBusca.isEmpty();

            try {
                if ("videos".equals(categoria) || (fontesSel.size() == 1 && fontesSel.contains("youtube-video"))) {
                    String videos = buscarYoutubeVideos(texto);
                    json(saida, "{\"items\":" + videos + ",\"nextOffset\":null,"
                            + "\"provider\":\"V\u00eddeos do YouTube\","
                            + "\"providers\":[{\"id\":\"youtube-video\",\"label\":\"V\u00eddeos do YouTube\",\"ok\":true}]}");
                    return;
                }
                boolean querTodos = fontesSel.isEmpty();
                boolean querYtm = querTodos || fontesSel.contains("youtube-music");
                boolean querYtv = (expandida && "all".equals(categoria) && querTodos) || fontesSel.contains("youtube-video");
                boolean querDeezer = querTodos || fontesSel.contains("deezer");
                boolean querAudius = querTodos || fontesSel.contains("audius");
                boolean querHearthis = querTodos || fontesSel.contains("hearthis");
                boolean querItunes = fontesSel.contains("itunes");
                boolean querSpotify = (querTodos && spConectado) || fontesSel.contains("spotify");

                final String consultaFinal = texto;
                final String categoriaFinal = categoria;
                final String tokenSpFinal = tokenSpBusca;
                final boolean spConectadoFinal = spConectado;
                final java.util.List<String[]> tarefasMeta = new java.util.ArrayList<>();
                final java.util.List<String[]> resultados = new java.util.ArrayList<>();
                final java.util.List<Thread> threads = new java.util.ArrayList<>();

                if (querYtm) tarefasMeta.add(new String[] { "youtube-music", "YouTube Music" });
                if (querSpotify) tarefasMeta.add(new String[] { "spotify", "Spotify" });
                if (querDeezer) tarefasMeta.add(new String[] { "deezer", "Deezer" });
                if (querAudius) tarefasMeta.add(new String[] { "audius", "Audius" });
                if (querHearthis) tarefasMeta.add(new String[] { "hearthis", "Hearthis.at" });
                if (querItunes) tarefasMeta.add(new String[] { "itunes", "iTunes" });
                if (querYtv) tarefasMeta.add(new String[] { "youtube-video", "V\u00eddeos do YouTube" });
                if (tarefasMeta.isEmpty()) tarefasMeta.add(new String[] { "youtube-music", "YouTube Music" });

                for (String[] meta : tarefasMeta) {
                    final String pid = meta[0];
                    final String plabel = meta[1];
                    final String[] holder = new String[] { pid, plabel, "[]", "0" };
                    resultados.add(holder);
                    Thread t = new Thread(() -> {
                        try {
                            String arr = "[]";
                            if ("youtube-music".equals(pid)) {
                                arr = buscarYoutubeMusic(consultaFinal);
                                preencherDuracoes(arr, 6);
                                arr = aplicarDuracoes(arr);
                            } else if ("youtube-video".equals(pid)) {
                                arr = buscarYoutubeVideos(consultaFinal);
                            } else if ("deezer".equals(pid)) {
                                arr = buscarDeezer(consultaFinal, querTodos ? 8 : 16);
                            } else if ("audius".equals(pid)) {
                                arr = buscarAudiusJava(consultaFinal, querTodos ? 6 : 16);
                            } else if ("hearthis".equals(pid)) {
                                arr = buscarHearthisJava(consultaFinal, querTodos ? 6 : 16);
                            } else if ("itunes".equals(pid)) {
                                arr = buscarItunesJava(consultaFinal, 12);
                            } else if ("spotify".equals(pid)) {
                                if (spConectadoFinal) {
                                    try {
                                        arr = buscarSpotifyJava(consultaFinal, tokenSpFinal, 10);
                                    } catch (Throwable spErr) {
                                        arr = SpotifyPlaylistInteira.buscarZeroLogin(consultaFinal, categoriaFinal, 12);
                                    }
                                } else {
                                    arr = SpotifyPlaylistInteira.buscarZeroLogin(consultaFinal, categoriaFinal, 12);
                                }
                            }
                            if (arr != null && arr.startsWith("[")) {
                                holder[2] = arr;
                                holder[3] = "1";
                            }
                        } catch (Exception ex) {
                            android.util.Log.w(TAG, "busca " + pid + " falhou: " + ex);
                        }
                    }, "roq-search-" + pid);
                    threads.add(t);
                    t.start();
                }

                long prazo = System.currentTimeMillis() + (fontesSel.size() == 1 ? 9000L : 6500L);
                for (Thread t : threads) {
                    long falta = Math.max(50L, prazo - System.currentTimeMillis());
                    try { t.join(falta); } catch (InterruptedException ignored) { }
                }

                String itens = "[]";
                StringBuilder provsJson = new StringBuilder("[");
                StringBuilder rotuloSb = new StringBuilder();
                int okCount = 0;
                for (int i = 0; i < resultados.size(); i++) {
                    String[] h = resultados.get(i);
                    boolean ok = "1".equals(h[3]);
                    if (ok) {
                        itens = juntarArraysJson(itens, h[2]);
                        okCount++;
                        if (rotuloSb.length() > 0) rotuloSb.append(" + ");
                        rotuloSb.append(h[1]);
                    }
                    if (i > 0) provsJson.append(',');
                    provsJson.append("{\"id\":\"").append(escaparJson(h[0]))
                            .append("\",\"label\":\"").append(escaparJson(h[1]))
                            .append("\",\"ok\":").append(ok).append('}');
                }
                provsJson.append(']');
                if (okCount == 0) {
                    jsonErro(saida, 502, "Cat\u00e1logos indispon\u00edveis no momento.");
                    return;
                }
                json(saida, "{\"items\":" + itens + ",\"nextOffset\":null,"
                        + "\"provider\":\"" + escaparJson(rotuloSb.toString()) + "\","
                        + "\"providers\":" + provsJson.toString() + "}");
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
        if (caminho.equals("/api/ytmusic-prewarm")) {
            String vid = param(query, "videoId");
            if (vid == null || !vid.matches("[A-Za-z0-9_-]{11}")) {
                jsonErro(saida, 400, "videoId invalido");
                return;
            }
            UrlAudioCacheada hit = cacheUrlAudio.get(chaveCacheUrlAudio(vid, false));
            boolean cached = hit != null && hit.expiraEm > System.currentTimeMillis()
                    && hit.url != null && !hit.url.isEmpty();
            if (!cached) {
                final String vidPre = vid;
                Thread tPre = new Thread(() -> {
                    try { urlDeAudio(vidPre, false); } catch (Throwable ignored) { }
                }, "rq-prewarm-" + vidPre);
                tPre.setDaemon(true);
                tPre.start();
            }
            json(saida, "{\"ok\":true,\"cached\":" + cached + "}");
            return;
        }

        if (caminho.equals("/api/ytmusic-stream")) {
            String vid = param(query, "videoId");
            if (vid.isEmpty()) { jsonErro(saida, 400, "falta videoId"); return; }
            boolean preferirM4a = "m4a".equalsIgnoreCase(param(query, "formato"));
            try {
                String alvo2 = urlDeAudio(vid, preferirM4a);
                if (alvo2 == null) { jsonErro(saida, 404, "sem audio para " + vid); return; }
                proxyAudio(alvo2, vid, preferirM4a, cab, saida);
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
            String artista = param(query, "artist").trim();
            String artistIdParam = param(query, "artistId").trim();
            String idParam = param(query, "id").trim();
            String faixa = param(query, "track").trim();
            if (faixa.isEmpty()) faixa = param(query, "title").trim();
            if (artista.isEmpty() && artistIdParam.isEmpty() && idParam.isEmpty() && faixa.isEmpty()) {
                json(saida, "{\"ok\":true,\"items\":[]}");
                return;
            }
            try {
                int duracao = parseIntSeguro(param(query, "duration"));
                String limites = param(query, "limit").trim();
                int limiteParsed = parseIntSeguro(limites);
                int limite = (limites.isEmpty() || limiteParsed <= 0) ? 12 : Math.min(50, limiteParsed);
                String sameArtistParam = param(query, "sameArtist").trim();
                boolean sameArtist = "1".equals(sameArtistParam)
                        || "true".equalsIgnoreCase(sameArtistParam)
                        || "yes".equalsIgnoreCase(sameArtistParam)
                        || "sim".equalsIgnoreCase(sameArtistParam);
                json(saida, resolverRelacionadasDeezer(artista, artistIdParam, idParam, faixa, duracao, limite, sameArtist));
            } catch (Exception e) {
                android.util.Log.w(TAG, "related falhou: " + e);
                json(saida, "{\"ok\":true,\"items\":[]}");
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
        // /api/oauth/config (Onda 8 — Config + Pool Multi-OAuth persistente)
        // =====================================================================
        if (caminho.equals("/api/oauth/config")) {
            if ("POST".equalsIgnoreCase(metodo)) {
                tratarOAuthConfigPost(lerCorpo(entrada, cab.get("content-length")), saida);
            } else {
                jsonNoStore(saida, oauthConfigJsonSanitizado());
            }
            return;
        }

        // =====================================================================
        // /api/app-update/* (Onda 16 — Atualizador In-App OTA + APK Release)
        // =====================================================================
        if (caminho.startsWith("/api/app-update/")) {
            if (caminho.equals("/api/app-update/check") && ("GET".equalsIgnoreCase(metodo) || "POST".equalsIgnoreCase(metodo))) {
                tratarAppUpdateCheck(saida);
                return;
            }
            if (caminho.equals("/api/app-update/status") && "GET".equalsIgnoreCase(metodo)) {
                tratarAppUpdateStatus(saida);
                return;
            }
            if (!"POST".equalsIgnoreCase(metodo)) {
                jsonErroNoStore(saida, 405, "Use POST para operar a atualizacao.");
                return;
            }
            if (caminho.equals("/api/app-update/apply-ota")) {
                tratarAppUpdateApplyOta(saida);
                return;
            }
            if (caminho.equals("/api/app-update/download-binary")) {
                tratarAppUpdateDownloadBinary(saida);
                return;
            }
            if (caminho.equals("/api/app-update/reset-ota")) {
                tratarAppUpdateResetOta(saida);
                return;
            }
            jsonErroNoStore(saida, 404, "Operacao de atualizacao desconhecida.");
            return;
        }

        // =====================================================================
        // /api/lan-sync/* (Onda 15 — Sincronizacao LAN bidirecional PC <-> Celular)
        // =====================================================================
        if (caminho.startsWith("/api/lan-sync/")) {
            if (caminho.equals("/api/lan-sync/status") && "GET".equalsIgnoreCase(metodo)) {
                tratarLanSyncStatus(saida);
                return;
            }
            if (!"POST".equalsIgnoreCase(metodo)) {
                jsonErroNoStore(saida, 405, "Use POST para operar a sincronizacao Wi-Fi.");
                return;
            }
            if (caminho.equals("/api/lan-sync/stop")) {
                tratarLanSyncStop(saida);
                return;
            }
            String corpoLan = lerCorpoLimite(entrada, cab.get("content-length"), LAN_SYNC_MAX_BODY_BYTES);
            if (corpoLan == null) {
                jsonErroNoStore(saida, 413, "Payload de sincronizacao grande demais (limite 5 MB).");
                return;
            }
            if (caminho.equals("/api/lan-sync/start")) {
                tratarLanSyncStart(corpoLan, saida);
                return;
            }
            if (caminho.equals("/api/lan-sync/pull")) {
                tratarLanSyncPull(corpoLan, saida);
                return;
            }
            jsonErroNoStore(saida, 404, "Operacao de sincronizacao Wi-Fi desconhecida.");
            return;
        }

        // =====================================================================
        // /api/spotify/auth/*, /login, /api/spotify/playlists, /liked, /user-playlists
        // =====================================================================
        if (caminho.equals("/api/spotify/auth/status")) {
            spLimparExpirados();
            SpSessao ses = spSessaoAtiva(cab.get("cookie"));
            java.util.List<SpotifyOAuthClient> sPool = spotifyPoolEfetivo();
            int poolSz = sPool.size();
            String spDefId = poolSz > 0 ? sPool.get(0).clientId : "";
            String spLabel = poolSz > 0 ? sPool.get(0).label : "";
            int portaSpStatus = portaCallbackSpotifyPara(spDefId, false);
            String redirect = "http://127.0.0.1:" + portaSpStatus + spCallbackPathPara(spDefId);
            String accName = (ses != null && ses.accountName != null) ? ses.accountName : "";
            String body = "{\"connected\":" + (ses != null)
                    + ",\"accountName\":\"" + escaparJson(accName) + "\""
                    + ",\"redirectUri\":\"" + escaparJson(redirect) + "\""
                    + ",\"hasDefaultClientId\":" + (poolSz > 0)
                    + ",\"defaultClientId\":\"" + escaparJson(spDefId) + "\""
                    + ",\"poolSize\":" + poolSz
                    + ",\"activeClientLabel\":\"" + escaparJson(spLabel) + "\"}";
            if (ses != null) {
                String sid = spLerCookieSessao(cab.get("cookie"));
                if (!sid.isEmpty()) {
                    String renewed = SP_COOKIE_NOME + "=" + sid
                            + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + OAUTH_COOKIE_MAX_AGE;
                    jsonComCookie(saida, "200 OK", body, renewed);
                    return;
                }
            }
            jsonNoStore(saida, body);
            return;
        }
        if (caminho.equals("/api/spotify/auth/start")) {
            tratarSpotifyAuthStart(lerCorpo(entrada, cab.get("content-length")), saida);
            return;
        }
        if (caminho.equals("/api/spotify/callback") || caminho.equals("/login")) {
            tratarSpotifyAuthCallback(query, cab.get("cookie"), saida);
            return;
        }
        if (caminho.equals("/api/spotify/auth/disconnect")) {
            String sid = spLerCookieSessao(cab.get("cookie"));
            if (!sid.isEmpty()) {
                spSessoes.remove(sid);
                for (Map.Entry<String, SpPendente> ent : spPendentes.entrySet()) {
                    if (sid.equals(ent.getValue().sessionId)) spPendentes.remove(ent.getKey());
                }
                salvarSessoesSpPersistidas(this.contexto);
            }
            jsonComCookie(saida, "200 OK", "{\"ok\":true,\"connected\":false}",
                    SP_COOKIE_NOME + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
            return;
        }
        if (caminho.equals("/api/spotify/playlists")) {
            tratarSpotifyListarPlaylists(cab, saida);
            return;
        }
        if (caminho.equals("/api/spotify/liked")) {
            tratarSpotifyLiked(cab, saida);
            return;
        }
        if (caminho.equals("/api/spotify/user-playlists")) {
            tratarSpotifyUserPlaylists(query, cab, saida);
            return;
        }

        // =====================================================================
        // /api/youtube/auth/*, /api/youtube/playlists, /api/youtube/liked
        // =====================================================================
        if (caminho.equals("/api/youtube/auth/status")) {
            ytLimparExpirados();
            YtSessao ses = ytSessaoAtiva(cab.get("cookie"));
            String redirect = "http://127.0.0.1:" + porta + "/api/youtube/callback";
            String canalJson = (ses != null && ses.channelTitle != null && !ses.channelTitle.isEmpty())
                    ? "\"" + escaparJson(ses.channelTitle) + "\""
                    : "null";
            java.util.List<GoogleOAuthClient> gPoolStatus = googlePoolEfetivo();
            int poolSz = gPoolStatus.size();
            String activeLabel = poolSz > 0 && gPoolStatus.get(0).label != null ? gPoolStatus.get(0).label : "";
            boolean temRefresh = ses != null && ses.refreshToken != null && !ses.refreshToken.isEmpty();
            jsonNoStore(saida, "{\"connected\":" + (ses != null)
                    + ",\"redirectUri\":\"" + escaparJson(redirect) + "\""
                    + ",\"channelTitle\":" + canalJson
                    + ",\"hasDefaultClientId\":" + (poolSz > 0)
                    + ",\"poolSize\":" + poolSz
                    + ",\"activeClientLabel\":\"" + escaparJson(activeLabel) + "\""
                    + ",\"hasRefreshToken\":" + temRefresh + "}");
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
                salvarSessoesYtPersistidas(this.contexto);
            }
            jsonComCookie(saida, "200 OK", "{\"ok\":true,\"connected\":false}",
                    YT_COOKIE_NOME + "=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
            return;
        }
        if (caminho.equals("/api/youtube/playlists")) {
            tratarYoutubeListarPlaylists(query, cab, saida);
            return;
        }
        if (caminho.equals("/api/youtube/liked")) {
            tratarYoutubeLiked(cab, saida);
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
                String artista = deduplicarCreditosArtista(param(query, "artist"));
                if (titulo.isEmpty()) {
                    jsonErro(saida, 400, "Faixa ou gravacao invalida.");
                    return;
                }
                String consulta = artista.isEmpty() ? titulo : (artista + " " + titulo);
                String faixas = buscarYoutubeMusic(consulta);
                java.util.List<String> compativeis = new java.util.ArrayList<>();
                for (String obj : dividirObjetosJson(faixas)) {
                    String candNome = campoStr(obj, "name");
                    if (ColecaoMusical.versoesCompativeis(titulo, candNome)
                            && temPalavrasObrigatoriasDeTitulo(titulo, candNome)) {
                        compativeis.add(obj);
                    }
                }
                if (compativeis.isEmpty()) {
                    try {
                        String vids = buscarYoutubeVideos(consulta);
                        for (String obj : dividirObjetosJson(vids)) {
                            String candNome = campoStr(obj, "name");
                            if (!obj.contains("\"isLive\":true")
                                    && ColecaoMusical.versoesCompativeis(titulo, candNome)
                                    && temPalavrasObrigatoriasDeTitulo(titulo, candNome)) {
                                compativeis.add(obj);
                            }
                        }
                    } catch (Exception ignored) { }
                }
                StringBuilder sbCand = new StringBuilder("[");
                for (int i = 0; i < compativeis.size(); i++) {
                    if (i > 0) sbCand.append(',');
                    sbCand.append(compativeis.get(i));
                }
                sbCand.append(']');
                json(saida, "{\"items\":" + sbCand + "}");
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
            String cru = param(query, "id").trim();
            if (cru.startsWith("spotify:")) {
                tratarColecaoSpotify(tipo, cru, cab, saida);
                return;
            }
            if (!cru.startsWith("deezer:")) {
                jsonErro(saida, 400,
                        "colecao suportada apenas para deezer: ou spotify: (" + (cru.isEmpty() ? "sem id" : cru) + ")");
                return;
            }
            String idPuro = cru.substring("deezer:".length());
            if (idPuro.contains(":")) {
                idPuro = idPuro.substring(idPuro.lastIndexOf(':') + 1);
            }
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
            String artista = deduplicarCreditosArtista(param(query, "artist"));
            String isrc = param(query, "isrc");
            int duracaoEsperada = parseIntSeguro(param(query, "durationSeconds"));
            if (duracaoEsperada <= 0) duracaoEsperada = parseIntSeguro(param(query, "duration"));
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
                if (melhorIsrc != null && melhorNotaIsrc >= 90
                        && ColecaoMusical.versoesCompativeis(titulo, campoStr(melhorIsrc, "name"))) {
                    android.util.Log.i(TAG, "resolve ISRC '" + titulo + "' -> nota " + melhorNotaIsrc
                            + " (" + campoStr(melhorIsrc, "name") + " / " + campoStr(melhorIsrc, "creator") + ")");
                    json(saida, "{\"item\":" + melhorIsrc + "}");
                    return;
                }

                String consulta = artista.isEmpty() ? titulo : (titulo + " " + artista);
                String itens = buscarYoutubeMusic(consulta);
                java.util.List<String> candidatos = dividirObjetosJson(itens);
                String melhor = null;
                int melhorNota = -99999;
                for (String obj : candidatos) {
                    if (!ColecaoMusical.versoesCompativeis(titulo, campoStr(obj, "name"))) continue;
                    String vid = campoStr(obj, "videoId");
                    boolean emIsrc = !vid.isEmpty() && isrcIds.contains(vid);
                    int nota = pontuarCandidatoResolve(obj, titulo, artista, duracaoEsperada, emIsrc);
                    if (nota > melhorNota) { melhorNota = nota; melhor = obj; }
                }
                if (melhor == null || melhorNota < 55) {
                    try {
                        String videos = buscarYoutubeVideos(consulta);
                        for (String obj : dividirObjetosJson(videos)) {
                            if (obj.contains("\"isLive\":true")) continue;
                            if (!ColecaoMusical.versoesCompativeis(titulo, campoStr(obj, "name"))) continue;
                            String vid = campoStr(obj, "videoId");
                            boolean emIsrc = !vid.isEmpty() && isrcIds.contains(vid);
                            int nota = pontuarCandidatoResolve(obj, titulo, artista, duracaoEsperada, emIsrc);
                            if (nota > melhorNota) { melhorNota = nota; melhor = obj; }
                        }
                    } catch (Exception eVid) {
                        android.util.Log.w(TAG, "resolve fallback videos falhou: " + eVid.getMessage());
                    }
                }
                if (melhorNota < 0) {
                    melhor = null;
                }
                if (melhor == null) {
                    if (melhorIsrc != null && melhorNotaIsrc >= 0
                            && ColecaoMusical.versoesCompativeis(titulo, campoStr(melhorIsrc, "name"))) {
                        json(saida, "{\"item\":" + melhorIsrc + "}");
                        return;
                    }
                    jsonErro(saida, 404, "nada compativel encontrado para " + consulta);
                    return;
                }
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

        if (caminho.equals("/api/hearthis-stream")) {
            tratarHearthisStream(param(query, "id"), cab.get("range"), saida);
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

    private static void redirecionarComCookie(OutputStream saida, String destino, String cookie) throws IOException {
        String limpo = destino.replace("\r", "").replace("\n", "").trim();
        String sb = "HTTP/1.1 302 Found\r\n"
                + "Location: " + limpo + "\r\n"
                + "Content-Length: 0\r\n"
                + "Cache-Control: no-store\r\n"
                + "Set-Cookie: " + cookie + "\r\n"
                + "Connection: close\r\n\r\n";
        saida.write(sb.getBytes(StandardCharsets.UTF_8));
    }

    private static void htmlNoStore(OutputStream saida, String estado, String html) throws IOException {
        byte[] b = html.getBytes(StandardCharsets.UTF_8);
        String sb = "HTTP/1.1 " + estado + "\r\n"
                + "Content-Type: text/html; charset=utf-8\r\n"
                + "Content-Length: " + b.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n\r\n";
        saida.write(sb.getBytes(StandardCharsets.UTF_8));
        saida.write(b);
    }

    private static void jsonNoStore(OutputStream saida, String corpo) throws IOException {
        byte[] b = corpo.getBytes(StandardCharsets.UTF_8);
        cabecalho(saida, "200 OK", "application/json; charset=utf-8", b.length, "no-store");
        saida.write(b);
    }

    private static void jsonErroNoStore(OutputStream saida, int codigo, String mensagem) throws IOException {
        jsonErroNoStore(saida, codigo, mensagem, null);
    }

    private static void jsonErroNoStore(OutputStream saida, int codigo, String mensagem, String errorCode) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"error\":\"").append(escaparJson(mensagem == null ? "Erro interno." : mensagem)).append('"');
        if (errorCode != null && !errorCode.isEmpty()) {
            sb.append(",\"code\":\"").append(escaparJson(errorCode)).append('"');
        }
        sb.append('}');
        byte[] b = sb.toString().getBytes(StandardCharsets.UTF_8);
        cabecalho(saida, codigo + " Erro", "application/json; charset=utf-8", b.length, "no-store");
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

    private static String escaparHtml(String s) {
        if (s == null || s.isEmpty()) return "";
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    private static String htmlOAuthConcluido(boolean ok, String titulo, String mensagem) {
        String cor = ok ? "#1db954" : "#f05252";
        String icone = ok ? "&#10003;" : "!";
        String t = escaparHtml(titulo);
        String m = escaparHtml(mensagem);
        return "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>" + t + " - Roquetify</title>"
                + "<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;"
                + "padding:24px;background:#0a0a0d;color:#f4f4f6;font-family:system-ui,-apple-system,sans-serif}"
                + "main{width:100%;max-width:420px;padding:28px 24px;border-radius:16px;background:#141419;"
                + "border:1px solid #262630;text-align:center}.badge{width:48px;height:48px;margin:0 auto 16px;"
                + "border-radius:999px;display:grid;place-items:center;font-size:22px;font-weight:700;color:#0a0a0d;"
                + "background:" + cor + "}h1{margin:0 0 10px;font-size:20px}p{margin:0;color:#c7c7d1;line-height:1.5}"
                + ".btn{margin-top:20px;display:inline-flex;align-items:center;justify-content:center;min-height:44px;"
                + "padding:0 20px;border-radius:999px;border:0;background:" + cor + ";color:#0a0a0d;"
                + "font-weight:700;font-size:15px;cursor:pointer}.hint{margin-top:12px;font-size:13px;color:#8e8ea0}</style>"
                + "</head><body><main><div class=\"badge\">" + icone + "</div><h1>" + t + "</h1><p>" + m + "</p>"
                + "<button type=\"button\" class=\"btn\" onclick=\"try{window.close();}catch(e){}\">Voltar ao Roquetify</button>"
                + "<p class=\"hint\">Se esta aba continuar aberta, toque no X no canto superior para voltar ao app.</p>"
                + "</main></body></html>";
    }

    static boolean paramBoolDeJson(String json, String campo) {
        if (json == null || json.isEmpty() || campo == null || campo.isEmpty()) return false;
        Boolean b = campoBoolNivelTopo(json, campo);
        if (b != null) return b.booleanValue();
        return java.util.regex.Pattern
                .compile("\"" + java.util.regex.Pattern.quote(campo) + "\"\\s*:\\s*true(?:\\s*[,}]|$)")
                .matcher(json)
                .find();
    }

    private static Boolean campoBoolNivelTopo(String obj, String chave) {
        int k = localizarValorNivelTopo(obj, chave);
        if (k < 0) return null;
        if (k + 4 <= obj.length() && obj.regionMatches(k, "true", 0, 4)) {
            int fim = k + 4;
            if (fim == obj.length() || !Character.isLetterOrDigit(obj.charAt(fim))) return Boolean.TRUE;
        }
        if (k + 5 <= obj.length() && obj.regionMatches(k, "false", 0, 5)) {
            int fim = k + 5;
            if (fim == obj.length() || !Character.isLetterOrDigit(obj.charAt(fim))) return Boolean.FALSE;
        }
        return null;
    }

    private static long parseNumeroNivelTopoLong(String obj, String chave) {
        int k = localizarValorNivelTopo(obj, chave);
        if (k < 0) return 0L;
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
        if (p == ini || (p == ini + 1 && obj.charAt(ini) == '-')) return 0L;
        if (entreAspas && (p >= n || obj.charAt(p) != '"')) return 0L;
        String raw = obj.substring(ini, p);
        try {
            if (temPonto) return (long) Double.parseDouble(raw);
            return Long.parseLong(raw);
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    private static String extrairBearerToken(String authHeader) {
        if (authHeader == null || authHeader.isEmpty()) return null;
        String t = authHeader.trim();
        if (t.length() <= 7 || !t.regionMatches(true, 0, "Bearer ", 0, 7)) return null;
        String tok = t.substring(7).trim();
        if (tok.isEmpty() || tok.contains("\r") || tok.contains("\n")) return null;
        return tok;
    }

    static String ytBase64UrlAleatorio(int nBytes) {
        byte[] buf = new byte[nBytes];
        YT_RAND.nextBytes(buf);
        return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
    }

    static String ytSha256Base64Url(String texto) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(texto.getBytes(StandardCharsets.UTF_8));
        return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
    }

    static boolean ytIgualSeguro(String a, String b) {
        if (a == null || b == null) return false;
        return java.security.MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private static String lerCookiePorNome(String cookieHeader, String nome) {
        if (cookieHeader == null || cookieHeader.isEmpty() || nome == null || nome.isEmpty()) return "";
        String prefix = nome + "=";
        for (String parte : cookieHeader.split(";")) {
            String t = parte.trim();
            if (t.startsWith(prefix)) return t.substring(prefix.length()).trim();
        }
        return "";
    }

    static String ytLerCookieSessao(String cookieHeader) {
        return lerCookiePorNome(cookieHeader, YT_COOKIE_NOME);
    }

    // =========================================================================
    // ONDA 8 — POOL MULTI-OAUTH & PERSISTENCIA EM SharedPreferences("roquetify_oauth")
    // =========================================================================
    static void resetarOAuthParaTestes() {
        oauthGoogleClientId = "";
        oauthGoogleClientSecret = "";
        oauthSpotifyClientId = "";
        oauthGoogleClients.clear();
        oauthSpotifyClients.clear();
        oauthGoogleRr.set(0);
        oauthSpotifyRr.set(0);
        ytPendentes.clear();
        ytSessoes.clear();
        spPendentes.clear();
        spSessoes.clear();
        oauthContextoPersist = null;
    }

    private static final String BUILTIN_GOOGLE_ID_XOR_HEX = "686e62686b6d636d6b6d6c6a773e382e2f623c3c2c2f3c68376e2b3f6a282f3e696f3c6f3e692e38316a6e3537743b2a2a29743d35353d363f2f293f283935342e3f342e74393537";
    private static final String BUILTIN_SPOTIFY_ID_XOR_HEX = "6c6f386d6a626a6d693c396a6e626a3f3b63683b6a6d6d686969393b626d383e";
    private static final String SPOTIFY_DESKTOP_PKCE_CLIENT_ID = "65b708073fc0480ea92a077233ca87bd";

    static String spCallbackPathPara(String clientId) {
        if (clientId != null && SPOTIFY_DESKTOP_PKCE_CLIENT_ID.equalsIgnoreCase(clientId.trim())) {
            return "/login";
        }
        return "/api/spotify/callback";
    }

    private static String decodificarXor5aHex(String hex) {
        if (hex == null || hex.isEmpty() || (hex.length() % 2) != 0) return "";
        int len = hex.length() / 2;
        byte[] out = new byte[len];
        for (int i = 0; i < len; i++) {
            int hi = Character.digit(hex.charAt(i * 2), 16);
            int lo = Character.digit(hex.charAt(i * 2 + 1), 16);
            if (hi < 0 || lo < 0) return "";
            out[i] = (byte) (((hi << 4) | lo) ^ 0x5A);
        }
        return new String(out, StandardCharsets.UTF_8);
    }

    private static GoogleOAuthClient obterGoogleClientEmbutido() {
        String cid = decodificarXor5aHex(BUILTIN_GOOGLE_ID_XOR_HEX).trim();
        if (cid.length() < 12 || cid.matches(".*\\s.*")) return null;
        return new GoogleOAuthClient(cid, "", "Roquetify Oficial");
    }

    static boolean ehGoogleClientEmbutido(String clientId) {
        if (clientId == null || clientId.isEmpty()) return false;
        GoogleOAuthClient embutido = obterGoogleClientEmbutido();
        return embutido != null && embutido.clientId.equals(clientId.trim());
    }

    static String ytUrlTokenPara(String clientId, String clientSecret) {
        if (!YT_DEFAULT_TOKEN_URL.equals(ytTokenUrl)) {
            return ytTokenUrl;
        }
        boolean semSegredo = (clientSecret == null || clientSecret.trim().isEmpty());
        if (semSegredo && ehGoogleClientEmbutido(clientId)
                && ytTokenProxyUrl != null && ytTokenProxyUrl.startsWith("https://")) {
            return ytTokenProxyUrl;
        }
        return ytTokenUrl;
    }

    private static SpotifyOAuthClient obterSpotifyClientEmbutido() {
        String cid = decodificarXor5aHex(BUILTIN_SPOTIFY_ID_XOR_HEX).trim();
        if (!spClientIdValido(cid)) return null;
        return new SpotifyOAuthClient(cid, "Roquetify Oficial");
    }

    static java.util.List<GoogleOAuthClient> googlePoolEfetivo() {
        java.util.List<GoogleOAuthClient> lista = new java.util.ArrayList<>();
        java.util.Set<String> vistos = new java.util.HashSet<>();
        for (GoogleOAuthClient c : oauthGoogleClients) {
            if (c != null && c.clientId.length() >= 12 && !c.clientId.matches(".*\\s.*")
                    && vistos.add(c.clientId)) {
                lista.add(c);
            }
        }
        String single = oauthGoogleClientId == null ? "" : oauthGoogleClientId.trim();
        if (single.length() >= 12 && !single.matches(".*\\s.*") && vistos.add(single)) {
            lista.add(new GoogleOAuthClient(single, oauthGoogleClientSecret, "Padrao"));
        }
        if (lista.isEmpty()) {
            GoogleOAuthClient embutido = obterGoogleClientEmbutido();
            if (embutido != null) {
                lista.add(embutido);
            }
        }
        return lista;
    }

    static java.util.List<SpotifyOAuthClient> spotifyPoolEfetivo() {
        java.util.List<SpotifyOAuthClient> lista = new java.util.ArrayList<>();
        java.util.Set<String> vistos = new java.util.HashSet<>();
        for (SpotifyOAuthClient c : oauthSpotifyClients) {
            if (c != null && spClientIdValido(c.clientId) && vistos.add(c.clientId)) {
                lista.add(c);
            }
        }
        String single = oauthSpotifyClientId == null ? "" : oauthSpotifyClientId.trim();
        if (spClientIdValido(single) && vistos.add(single)) {
            lista.add(new SpotifyOAuthClient(single, "Padrao"));
        }
        if (lista.isEmpty()) {
            SpotifyOAuthClient embutido = obterSpotifyClientEmbutido();
            if (embutido != null) {
                lista.add(embutido);
            }
        }
        return lista;
    }

    static GoogleOAuthClient escolherGoogleClientPool() {
        java.util.List<GoogleOAuthClient> lista = googlePoolEfetivo();
        if (lista.isEmpty()) return null;
        int idx = Math.floorMod(oauthGoogleRr.getAndIncrement(), lista.size());
        return lista.get(idx);
    }

    static SpotifyOAuthClient escolherSpotifyClientPool() {
        java.util.List<SpotifyOAuthClient> lista = spotifyPoolEfetivo();
        if (lista.isEmpty()) return null;
        int idx = Math.floorMod(oauthSpotifyRr.getAndIncrement(), lista.size());
        return lista.get(idx);
    }

    private static String encontrarGoogleSecretNoPool(String clientId) {
        if (clientId == null || clientId.isEmpty()) return "";
        if (clientId.equals(oauthGoogleClientId) && oauthGoogleClientSecret != null) {
            return oauthGoogleClientSecret;
        }
        for (GoogleOAuthClient c : oauthGoogleClients) {
            if (c != null && clientId.equals(c.clientId) && !c.clientSecret.isEmpty()) {
                return c.clientSecret;
            }
        }
        GoogleOAuthClient embutido = obterGoogleClientEmbutido();
        if (embutido != null && clientId.equals(embutido.clientId)) {
            return embutido.clientSecret;
        }
        return "";
    }

    static String oauthConfigJsonSanitizado() {
        java.util.List<GoogleOAuthClient> gPool = googlePoolEfetivo();
        java.util.List<SpotifyOAuthClient> sPool = spotifyPoolEfetivo();
        boolean temGoogleDefault = !gPool.isEmpty();
        boolean temSpotifyDefault = !sPool.isEmpty();
        StringBuilder sb = new StringBuilder(640);
        sb.append("{\"ok\":true")
          .append(",\"googleClientId\":\"").append(escaparJson(oauthGoogleClientId == null ? "" : oauthGoogleClientId)).append('"')
          .append(",\"hasGoogleClientSecret\":").append(oauthGoogleClientSecret != null && !oauthGoogleClientSecret.isEmpty())
          .append(",\"spotifyClientId\":\"").append(escaparJson(oauthSpotifyClientId == null ? "" : oauthSpotifyClientId)).append('"')
          .append(",\"hasGoogleDefault\":").append(temGoogleDefault)
          .append(",\"hasSpotifyDefault\":").append(temSpotifyDefault)
          .append(",\"hasDefaultGoogleClientId\":").append(temGoogleDefault)
          .append(",\"hasDefaultSpotifyClientId\":").append(temSpotifyDefault)
          .append(",\"activeGoogleIndex\":0")
          .append(",\"activeSpotifyIndex\":0")
          .append(",\"googlePoolSize\":").append(gPool.size())
          .append(",\"spotifyPoolSize\":").append(sPool.size())
          .append(",\"googleClients\":[");
        for (int i = 0; i < oauthGoogleClients.size(); i++) {
            GoogleOAuthClient gc = oauthGoogleClients.get(i);
            if (i > 0) sb.append(',');
            String cidEsc = escaparJson(gc.clientId);
            sb.append("{\"id\":\"").append(cidEsc).append('"')
              .append(",\"clientId\":\"").append(cidEsc).append('"')
              .append(",\"label\":\"").append(escaparJson(gc.label)).append('"')
              .append(",\"hasSecret\":").append(!gc.clientSecret.isEmpty()).append('}');
        }
        sb.append("],\"spotifyClients\":[");
        for (int i = 0; i < oauthSpotifyClients.size(); i++) {
            SpotifyOAuthClient sc = oauthSpotifyClients.get(i);
            if (i > 0) sb.append(',');
            String cidEsc = escaparJson(sc.clientId);
            sb.append("{\"id\":\"").append(cidEsc).append('"')
              .append(",\"clientId\":\"").append(cidEsc).append('"')
              .append(",\"label\":\"").append(escaparJson(sc.label)).append("\"}");
        }
        sb.append("]}");
        return sb.toString();
    }

    void tratarOAuthConfigPost(String corpo, OutputStream saida) throws IOException {
        if (corpo == null || !corpo.trim().startsWith("{")) {
            jsonErroNoStore(saida, 400, "Envie um JSON valido para configurar o OAuth.");
            return;
        }
        String acao = campoTextoNivelTopo(corpo, "action").trim();
        if (!acao.isEmpty()) {
            String prov = campoTextoNivelTopo(corpo, "provider").trim();
            String idAlvo = campoTextoNivelTopo(corpo, "id").trim();
            String cid = campoTextoNivelTopo(corpo, "clientId").trim();
            if (idAlvo.isEmpty()) idAlvo = cid;
            String lbl = campoTextoNivelTopo(corpo, "label").trim();

            if ("google".equalsIgnoreCase(prov)) {
                if ("add".equalsIgnoreCase(acao)) {
                    if (cid.length() < 12 || cid.matches(".*\\s.*")) {
                        jsonErroNoStore(saida, 400, "Google Client ID invalido (minimo 12 caracteres sem espacos).");
                        return;
                    }
                    String csec = localizarValorNivelTopo(corpo, "clientSecret") >= 0
                            ? campoTextoNivelTopo(corpo, "clientSecret").trim()
                            : encontrarGoogleSecretNoPool(cid);
                    if (csec.contains("\r") || csec.contains("\n")) {
                        jsonErroNoStore(saida, 400, "Google Client Secret contem caracteres invalidos.");
                        return;
                    }
                    for (int i = oauthGoogleClients.size() - 1; i >= 0; i--) {
                        GoogleOAuthClient ex = oauthGoogleClients.get(i);
                        if (ex != null && cid.equals(ex.clientId)) oauthGoogleClients.remove(i);
                    }
                    oauthGoogleClients.add(0, new GoogleOAuthClient(cid, csec, lbl));
                    while (oauthGoogleClients.size() > OAUTH_MAX_POOL) {
                        oauthGoogleClients.remove(oauthGoogleClients.size() - 1);
                    }
                    oauthGoogleRr.set(0);
                } else if ("select".equalsIgnoreCase(acao)) {
                    if (idAlvo.isEmpty()) {
                        jsonErroNoStore(saida, 400, "Informe o identificador da credencial Google.");
                        return;
                    }
                    GoogleOAuthClient achado = null;
                    for (int i = 0; i < oauthGoogleClients.size(); i++) {
                        GoogleOAuthClient ex = oauthGoogleClients.get(i);
                        if (ex != null && idAlvo.equals(ex.clientId)) {
                            achado = oauthGoogleClients.remove(i);
                            break;
                        }
                    }
                    if (achado == null) {
                        jsonErroNoStore(saida, 404, "Credencial Google nao encontrada no pool.");
                        return;
                    }
                    oauthGoogleClients.add(0, achado);
                    oauthGoogleRr.set(0);
                } else if ("remove".equalsIgnoreCase(acao)) {
                    for (int i = oauthGoogleClients.size() - 1; i >= 0; i--) {
                        GoogleOAuthClient ex = oauthGoogleClients.get(i);
                        if (ex != null && idAlvo.equals(ex.clientId)) oauthGoogleClients.remove(i);
                    }
                    if (!idAlvo.isEmpty() && idAlvo.equals(oauthGoogleClientId)) {
                        oauthGoogleClientId = "";
                        oauthGoogleClientSecret = "";
                    }
                    oauthGoogleRr.set(0);
                } else {
                    jsonErroNoStore(saida, 400, "Acao OAuth desconhecida.");
                    return;
                }
            } else if ("spotify".equalsIgnoreCase(prov)) {
                if ("add".equalsIgnoreCase(acao)) {
                    if (!spClientIdValido(cid)) {
                        jsonErroNoStore(saida, 400, "Spotify Client ID invalido (use 32 caracteres hexadecimais).");
                        return;
                    }
                    for (int i = oauthSpotifyClients.size() - 1; i >= 0; i--) {
                        SpotifyOAuthClient ex = oauthSpotifyClients.get(i);
                        if (ex != null && cid.equalsIgnoreCase(ex.clientId)) oauthSpotifyClients.remove(i);
                    }
                    oauthSpotifyClients.add(0, new SpotifyOAuthClient(cid, lbl));
                    while (oauthSpotifyClients.size() > OAUTH_MAX_POOL) {
                        oauthSpotifyClients.remove(oauthSpotifyClients.size() - 1);
                    }
                    oauthSpotifyRr.set(0);
                } else if ("select".equalsIgnoreCase(acao)) {
                    if (idAlvo.isEmpty()) {
                        jsonErroNoStore(saida, 400, "Informe o identificador da credencial Spotify.");
                        return;
                    }
                    SpotifyOAuthClient achado = null;
                    for (int i = 0; i < oauthSpotifyClients.size(); i++) {
                        SpotifyOAuthClient ex = oauthSpotifyClients.get(i);
                        if (ex != null && idAlvo.equalsIgnoreCase(ex.clientId)) {
                            achado = oauthSpotifyClients.remove(i);
                            break;
                        }
                    }
                    if (achado == null) {
                        jsonErroNoStore(saida, 404, "Credencial Spotify nao encontrada no pool.");
                        return;
                    }
                    oauthSpotifyClients.add(0, achado);
                    oauthSpotifyRr.set(0);
                } else if ("remove".equalsIgnoreCase(acao)) {
                    for (int i = oauthSpotifyClients.size() - 1; i >= 0; i--) {
                        SpotifyOAuthClient ex = oauthSpotifyClients.get(i);
                        if (ex != null && idAlvo.equalsIgnoreCase(ex.clientId)) oauthSpotifyClients.remove(i);
                    }
                    if (!idAlvo.isEmpty() && idAlvo.equalsIgnoreCase(oauthSpotifyClientId)) {
                        oauthSpotifyClientId = "";
                    }
                    oauthSpotifyRr.set(0);
                } else {
                    jsonErroNoStore(saida, 400, "Acao OAuth desconhecida.");
                    return;
                }
            } else {
                jsonErroNoStore(saida, 400, "Provedor OAuth desconhecido.");
                return;
            }
            salvarOAuthConfigPersistida(this.contexto);
            jsonNoStore(saida, oauthConfigJsonSanitizado());
            return;
        }
        String novoGoogleId = oauthGoogleClientId;
        String novoGoogleSecret = oauthGoogleClientSecret;
        String novoSpotifyId = oauthSpotifyClientId;

        if (localizarValorNivelTopo(corpo, "googleClientId") >= 0) {
            String v = campoTextoNivelTopo(corpo, "googleClientId").trim();
            if (!v.isEmpty() && (v.length() < 12 || v.matches(".*\\s.*"))) {
                jsonErroNoStore(saida, 400, "Google Client ID invalido (minimo 12 caracteres sem espacos).");
                return;
            }
            novoGoogleId = v;
        }
        if (localizarValorNivelTopo(corpo, "googleClientSecret") >= 0) {
            String v = campoTextoNivelTopo(corpo, "googleClientSecret").trim();
            if (v.contains("\r") || v.contains("\n")) {
                jsonErroNoStore(saida, 400, "Google Client Secret contem caracteres invalidos.");
                return;
            }
            novoGoogleSecret = v;
        }
        if (localizarValorNivelTopo(corpo, "spotifyClientId") >= 0) {
            String v = campoTextoNivelTopo(corpo, "spotifyClientId").trim();
            if (!v.isEmpty() && !spClientIdValido(v)) {
                jsonErroNoStore(saida, 400, "Spotify Client ID invalido (use 32 caracteres hexadecimais).");
                return;
            }
            novoSpotifyId = v;
        }

        java.util.List<GoogleOAuthClient> novosGooglePool = null;
        if (localizarValorNivelTopo(corpo, "googleClients") >= 0) {
            String arr = blocoArrayJson(corpo, "googleClients");
            java.util.List<String> objs = dividirObjetosJson(arr);
            novosGooglePool = new java.util.ArrayList<>();
            java.util.Set<String> vistos = new java.util.HashSet<>();
            for (String o : objs) {
                if (novosGooglePool.size() >= OAUTH_MAX_POOL) break;
                String cid = campoTextoNivelTopo(o, "clientId").trim();
                if (cid.length() < 12 || cid.matches(".*\\s.*")) continue;
                if (!vistos.add(cid)) continue;
                boolean temSecretNoJson = localizarValorNivelTopo(o, "clientSecret") >= 0;
                String csec = temSecretNoJson
                        ? campoTextoNivelTopo(o, "clientSecret").trim()
                        : encontrarGoogleSecretNoPool(cid);
                if (csec.contains("\r") || csec.contains("\n")) continue;
                String lbl = campoTextoNivelTopo(o, "label").trim();
                novosGooglePool.add(new GoogleOAuthClient(cid, csec, lbl));
            }
        }

        java.util.List<SpotifyOAuthClient> novosSpotifyPool = null;
        if (localizarValorNivelTopo(corpo, "spotifyClients") >= 0) {
            String arr = blocoArrayJson(corpo, "spotifyClients");
            java.util.List<String> objs = dividirObjetosJson(arr);
            novosSpotifyPool = new java.util.ArrayList<>();
            java.util.Set<String> vistos = new java.util.HashSet<>();
            for (String o : objs) {
                if (novosSpotifyPool.size() >= OAUTH_MAX_POOL) break;
                String cid = campoTextoNivelTopo(o, "clientId").trim();
                if (!spClientIdValido(cid)) continue;
                if (!vistos.add(cid)) continue;
                String lbl = campoTextoNivelTopo(o, "label").trim();
                novosSpotifyPool.add(new SpotifyOAuthClient(cid, lbl));
            }
        }

        oauthGoogleClientId = novoGoogleId;
        oauthGoogleClientSecret = novoGoogleSecret;
        oauthSpotifyClientId = novoSpotifyId;
        if (novosGooglePool != null) {
            oauthGoogleClients.clear();
            oauthGoogleClients.addAll(novosGooglePool);
        }
        if (novosSpotifyPool != null) {
            oauthSpotifyClients.clear();
            oauthSpotifyClients.addAll(novosSpotifyPool);
        }
        salvarOAuthConfigPersistida(this.contexto);
        jsonNoStore(saida, oauthConfigJsonSanitizado());
    }

    private static Context contextoOAuthAtivo(Context preferido) {
        return preferido != null ? preferido : oauthContextoPersist;
    }

    static void salvarOAuthConfigPersistida(Context ctx) {
        Context c = contextoOAuthAtivo(ctx);
        if (c == null) return;
        try {
            StringBuilder sb = new StringBuilder(512);
            sb.append("{\"googleClientId\":\"").append(escaparJson(oauthGoogleClientId == null ? "" : oauthGoogleClientId)).append('"')
              .append(",\"googleClientSecret\":\"").append(escaparJson(oauthGoogleClientSecret == null ? "" : oauthGoogleClientSecret)).append('"')
              .append(",\"spotifyClientId\":\"").append(escaparJson(oauthSpotifyClientId == null ? "" : oauthSpotifyClientId)).append('"')
              .append(",\"googleClients\":[");
            for (int i = 0; i < oauthGoogleClients.size(); i++) {
                GoogleOAuthClient gc = oauthGoogleClients.get(i);
                if (i > 0) sb.append(',');
                sb.append("{\"clientId\":\"").append(escaparJson(gc.clientId)).append('"')
                  .append(",\"clientSecret\":\"").append(escaparJson(gc.clientSecret)).append('"')
                  .append(",\"label\":\"").append(escaparJson(gc.label)).append("\"}");
            }
            sb.append("],\"spotifyClients\":[");
            for (int i = 0; i < oauthSpotifyClients.size(); i++) {
                SpotifyOAuthClient sc = oauthSpotifyClients.get(i);
                if (i > 0) sb.append(',');
                sb.append("{\"clientId\":\"").append(escaparJson(sc.clientId)).append('"')
                  .append(",\"label\":\"").append(escaparJson(sc.label)).append("\"}");
            }
            sb.append("]}");
            c.getSharedPreferences(OAUTH_PREFS_NOME, Context.MODE_PRIVATE)
             .edit().putString(OAUTH_PREF_CONFIG, sb.toString()).apply();
        } catch (Throwable ignored) { }
    }

    static void salvarSessoesYtPersistidas(Context ctx) {
        Context c = contextoOAuthAtivo(ctx);
        if (c == null) return;
        try {
            StringBuilder sb = new StringBuilder(512);
            sb.append("{\"items\":[");
            int n = 0;
            for (Map.Entry<String, YtSessao> ent : ytSessoes.entrySet()) {
                if (n >= YT_MAX_ENTRADAS) break;
                YtSessao s = ent.getValue();
                if (s == null) continue;
                if (n++ > 0) sb.append(',');
                sb.append("{\"sid\":\"").append(escaparJson(ent.getKey())).append('"')
                  .append(",\"accessToken\":\"").append(escaparJson(s.accessToken)).append('"')
                  .append(",\"refreshToken\":\"").append(escaparJson(s.refreshToken)).append('"')
                  .append(",\"clientId\":\"").append(escaparJson(s.clientId)).append('"')
                  .append(",\"clientSecret\":\"").append(escaparJson(s.clientSecret)).append('"')
                  .append(",\"expiraEm\":").append(s.expiraEm)
                  .append(",\"channelTitle\":\"").append(escaparJson(s.channelTitle == null ? "" : s.channelTitle)).append("\"}");
            }
            sb.append("]}");
            c.getSharedPreferences(OAUTH_PREFS_NOME, Context.MODE_PRIVATE)
             .edit().putString(OAUTH_PREF_YT_SESSOES, sb.toString()).apply();
        } catch (Throwable ignored) { }
    }

    static void salvarSessoesSpPersistidas(Context ctx) {
        Context c = contextoOAuthAtivo(ctx);
        if (c == null) return;
        try {
            StringBuilder sb = new StringBuilder(512);
            sb.append("{\"items\":[");
            int n = 0;
            for (Map.Entry<String, SpSessao> ent : spSessoes.entrySet()) {
                if (n >= SP_MAX_ENTRADAS) break;
                SpSessao s = ent.getValue();
                if (s == null) continue;
                if (n++ > 0) sb.append(',');
                sb.append("{\"sid\":\"").append(escaparJson(ent.getKey())).append('"')
                  .append(",\"accessToken\":\"").append(escaparJson(s.accessToken)).append('"')
                  .append(",\"refreshToken\":\"").append(escaparJson(s.refreshToken)).append('"')
                  .append(",\"clientId\":\"").append(escaparJson(s.clientId)).append('"')
                  .append(",\"expiraEm\":").append(s.expiraEm)
                  .append(",\"idleExpiraEm\":").append(s.idleExpiraEm)
                  .append(",\"accountName\":\"").append(escaparJson(s.accountName == null ? "" : s.accountName)).append("\"}");
            }
            sb.append("]}");
            c.getSharedPreferences(OAUTH_PREFS_NOME, Context.MODE_PRIVATE)
             .edit().putString(OAUTH_PREF_SP_SESSOES, sb.toString()).apply();
        } catch (Throwable ignored) { }
    }

    static void carregarOAuthPersistido(Context ctx) {
        if (ctx == null) return;
        try {
            android.content.SharedPreferences sp = ctx.getSharedPreferences(OAUTH_PREFS_NOME, Context.MODE_PRIVATE);
            if (sp == null) return;
            String cfgJson = sp.getString(OAUTH_PREF_CONFIG, "");
            if (cfgJson != null && cfgJson.trim().startsWith("{")) {
                String gId = campoTextoNivelTopo(cfgJson, "googleClientId").trim();
                String gSec = campoTextoNivelTopo(cfgJson, "googleClientSecret").trim();
                String sId = campoTextoNivelTopo(cfgJson, "spotifyClientId").trim();
                if (!gId.isEmpty()) oauthGoogleClientId = gId;
                if (!gSec.isEmpty()) oauthGoogleClientSecret = gSec;
                if (spClientIdValido(sId)) oauthSpotifyClientId = sId;

                String gArr = blocoArrayJson(cfgJson, "googleClients");
                if (!gArr.isEmpty()) {
                    java.util.List<GoogleOAuthClient> carregadosG = new java.util.ArrayList<>();
                    java.util.Set<String> vistosG = new java.util.HashSet<>();
                    for (String o : dividirObjetosJson(gArr)) {
                        String cid = campoTextoNivelTopo(o, "clientId").trim();
                        if (cid.length() < 12 || cid.matches(".*\\s.*") || !vistosG.add(cid)) continue;
                        carregadosG.add(new GoogleOAuthClient(cid,
                                campoTextoNivelTopo(o, "clientSecret").trim(),
                                campoTextoNivelTopo(o, "label").trim()));
                    }
                    if (!carregadosG.isEmpty()) {
                        oauthGoogleClients.clear();
                        oauthGoogleClients.addAll(carregadosG);
                    }
                }
                String sArr = blocoArrayJson(cfgJson, "spotifyClients");
                if (!sArr.isEmpty()) {
                    java.util.List<SpotifyOAuthClient> carregadosS = new java.util.ArrayList<>();
                    java.util.Set<String> vistosS = new java.util.HashSet<>();
                    for (String o : dividirObjetosJson(sArr)) {
                        String cid = campoTextoNivelTopo(o, "clientId").trim();
                        if (!spClientIdValido(cid) || !vistosS.add(cid)) continue;
                        carregadosS.add(new SpotifyOAuthClient(cid, campoTextoNivelTopo(o, "label").trim()));
                    }
                    if (!carregadosS.isEmpty()) {
                        oauthSpotifyClients.clear();
                        oauthSpotifyClients.addAll(carregadosS);
                    }
                }
            }

            long agora = System.currentTimeMillis();
            String ytJson = sp.getString(OAUTH_PREF_YT_SESSOES, "");
            if (ytJson != null && ytJson.trim().startsWith("{")) {
                for (String o : dividirObjetosJson(blocoArrayJson(ytJson, "items"))) {
                    String sid = campoTextoNivelTopo(o, "sid").trim();
                    String acc = campoTextoNivelTopo(o, "accessToken").trim();
                    String ref = campoTextoNivelTopo(o, "refreshToken").trim();
                    String cid = campoTextoNivelTopo(o, "clientId").trim();
                    String csec = campoTextoNivelTopo(o, "clientSecret").trim();
                    if (ehGoogleClientEmbutido(cid) || cid.startsWith("248217971760-l6atu")) {
                        csec = "";
                    }
                    long exp = parseNumeroNivelTopoLong(o, "expiraEm");
                    String ch = campoTextoNivelTopo(o, "channelTitle").trim();
                    if (sid.isEmpty() || (acc.isEmpty() && ref.isEmpty())) continue;
                    if (exp <= agora && ref.isEmpty()) continue;
                    ytSessoes.putIfAbsent(sid, new YtSessao(acc, ref, cid, csec, exp, ch.isEmpty() ? null : ch));
                }
            }

            String spJson = sp.getString(OAUTH_PREF_SP_SESSOES, "");
            if (spJson != null && spJson.trim().startsWith("{")) {
                for (String o : dividirObjetosJson(blocoArrayJson(spJson, "items"))) {
                    String sid = campoTextoNivelTopo(o, "sid").trim();
                    String acc = campoTextoNivelTopo(o, "accessToken").trim();
                    String ref = campoTextoNivelTopo(o, "refreshToken").trim();
                    String cid = campoTextoNivelTopo(o, "clientId").trim();
                    long exp = parseNumeroNivelTopoLong(o, "expiraEm");
                    long idle = parseNumeroNivelTopoLong(o, "idleExpiraEm");
                    if (sid.isEmpty() || (acc.isEmpty() && ref.isEmpty())) continue;
                    if (idle <= agora && ref.isEmpty()) continue;
                    long idleSeguro = idle > agora ? idle : (agora + SP_IDLE_TTL_MS);
                    String accNm = campoTextoNivelTopo(o, "accountName").trim();
                    spSessoes.putIfAbsent(sid, new SpSessao(acc, ref, cid, exp, idleSeguro, accNm));
                }
            }
        } catch (Throwable ignored) { }
    }

    static void ytLimparExpirados() {
        long agora = System.currentTimeMillis();
        for (Map.Entry<String, YtPendente> ent : ytPendentes.entrySet()) {
            if (ent.getValue().expiraEm < agora) ytPendentes.remove(ent.getKey());
        }
        boolean mudou = false;
        for (Map.Entry<String, YtSessao> ent : ytSessoes.entrySet()) {
            YtSessao s = ent.getValue();
            boolean temRefresh = s.refreshToken != null && !s.refreshToken.isEmpty();
            if (!temRefresh && s.expiraEm <= agora) {
                ytSessoes.remove(ent.getKey());
                mudou = true;
            }
        }
        if (mudou) salvarSessoesYtPersistidas(null);
    }

    static YtSessao ytSessaoAtiva(String cookieHeader) {
        ytLimparExpirados();
        String sid = ytLerCookieSessao(cookieHeader);
        if (sid.isEmpty()) return null;
        YtSessao ses = ytSessoes.get(sid);
        if (ses == null) return null;
        boolean temRefresh = ses.refreshToken != null && !ses.refreshToken.isEmpty();
        if (!temRefresh && ses.expiraEm <= System.currentTimeMillis()) {
            ytSessoes.remove(sid);
            salvarSessoesYtPersistidas(null);
            return null;
        }
        return ses;
    }

    static String ytObterTokenValido(String cookieHeader) {
        ytLimparExpirados();
        String sid = ytLerCookieSessao(cookieHeader);
        if (sid.isEmpty()) return null;
        YtSessao ses = ytSessoes.get(sid);
        if (ses == null) return null;
        long agora = System.currentTimeMillis();
        if (ses.accessToken != null && !ses.accessToken.isEmpty()
                && (ses.expiraEm - agora > YT_REFRESH_MARGEM_MS)) {
            return ses.accessToken;
        }
        synchronized (ses.refreshLock) {
            long agora2 = System.currentTimeMillis();
            if (ses.accessToken != null && !ses.accessToken.isEmpty()
                    && (ses.expiraEm - agora2 > YT_REFRESH_MARGEM_MS)) {
                return ses.accessToken;
            }
            String refTok = ses.refreshToken;
            if (refTok == null || refTok.isEmpty() || ses.clientId == null || ses.clientId.isEmpty()) {
                if (ses.expiraEm <= agora2) {
                    ytSessoes.remove(sid);
                    salvarSessoesYtPersistidas(null);
                    return null;
                }
                return ses.accessToken;
            }
            StringBuilder form = new StringBuilder();
            form.append("grant_type=refresh_token")
                .append("&refresh_token=").append(urlEnc(refTok))
                .append("&client_id=").append(urlEnc(ses.clientId));
            if (ses.clientSecret != null && !ses.clientSecret.isEmpty()) {
                form.append("&client_secret=").append(urlEnc(ses.clientSecret));
            }
            SpHttpResp resp = spHttpPostForm(ytUrlTokenPara(ses.clientId, ses.clientSecret), form.toString());
            if (resp.codigo == 400 || resp.codigo == 401) {
                ytSessoes.remove(sid);
                salvarSessoesYtPersistidas(null);
                return null;
            }
            if (resp.codigo != 200) {
                return (ses.expiraEm > agora2 && !ses.accessToken.isEmpty()) ? ses.accessToken : null;
            }
            String novoAccess = campoTextoNivelTopo(resp.corpo, "access_token");
            long expiresIn = parseNumeroNivelTopoLong(resp.corpo, "expires_in");
            if (novoAccess.isEmpty() || novoAccess.contains("\r") || novoAccess.contains("\n") || expiresIn <= 0) {
                return (ses.expiraEm > agora2 && !ses.accessToken.isEmpty()) ? ses.accessToken : null;
            }
            if (ytSessoes.get(sid) != ses) return null;
            String novoRefresh = campoTextoNivelTopo(resp.corpo, "refresh_token");
            ses.accessToken = novoAccess;
            ses.expiraEm = System.currentTimeMillis() + Math.max(60L, expiresIn - 60L) * 1000L;
            if (!novoRefresh.isEmpty() && !novoRefresh.contains("\r") && !novoRefresh.contains("\n")) {
                ses.refreshToken = novoRefresh;
            }
            salvarSessoesYtPersistidas(null);
            return ses.accessToken;
        }
    }

    private static String ytObterTokenDaSessao(String cookieHeader) {
        return ytObterTokenValido(cookieHeader);
    }

    void tratarYoutubeAuthStart(String corpo, OutputStream saida) throws IOException {
        ytLimparExpirados();
        String clientId = paramDeJson(corpo, "clientId").trim();
        String clientSecret = paramDeJson(corpo, "clientSecret").trim();
        boolean ext = paramBoolDeJson(corpo, "externalBrowser");
        if (clientId.isEmpty()) {
            GoogleOAuthClient escolhido = escolherGoogleClientPool();
            if (escolhido != null) {
                clientId = escolhido.clientId;
                if (clientSecret.isEmpty()) clientSecret = escolhido.clientSecret;
            }
        } else if (clientSecret.isEmpty()) {
            clientSecret = encontrarGoogleSecretNoPool(clientId);
        }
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
                    sessionId, codeVerifier, clientId, clientSecret, redirectUri, ext,
                    System.currentTimeMillis() + YT_PENDENTE_TTL_MS));

            String authUrl = "https://accounts.google.com/o/oauth2/v2/auth?"
                    + "client_id=" + urlEnc(clientId)
                    + "&redirect_uri=" + urlEnc(redirectUri)
                    + "&response_type=code"
                    + "&scope=" + urlEnc("https://www.googleapis.com/auth/youtube.readonly")
                    + "&code_challenge_method=S256"
                    + "&code_challenge=" + urlEnc(codeChallenge)
                    + "&state=" + urlEnc(state)
                    + "&access_type=offline&prompt=" + urlEnc("consent select_account");

            String cookie = YT_COOKIE_NOME + "=" + sessionId
                    + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + OAUTH_COOKIE_MAX_AGE;
            String urlJson = escaparJson(authUrl);
            jsonComCookie(saida, "200 OK",
                    "{\"url\":\"" + urlJson + "\",\"authorizeUrl\":\"" + urlJson + "\"}", cookie);
        } catch (Throwable t) {
            jsonErro(saida, 500, "Nao foi possivel iniciar a conexao Google OAuth.");
        }
    }

    void tratarYoutubeAuthCallback(String query, String cookieHeader, OutputStream saida) throws IOException {
        ytLimparExpirados();
        String err = param(query, "error");
        String state = param(query, "state");
        String code = param(query, "code");
        YtPendente pend = state.isEmpty() ? null : ytPendentes.remove(state);
        boolean ehExterno = pend != null && pend.externalBrowser;

        if (!err.isEmpty()) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Conexao Google cancelada",
                        "A autorizacao do Google foi cancelada ou recusada. Volte ao aplicativo Roquetify e tente novamente."));
            } else {
                redirecionar(saida, "/?youtube=error");
            }
            return;
        }

        long agora = System.currentTimeMillis();
        String cookieSid = ytLerCookieSessao(cookieHeader);
        boolean cookieOk = ehExterno || (!cookieSid.isEmpty() && pend != null && ytIgualSeguro(pend.sessionId, cookieSid));
        if (pend == null || pend.expiraEm < agora || !cookieOk
                || code.trim().isEmpty() || code.length() > 2048) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Autorizacao Google expirada",
                        "A autorizacao do Google e invalida ou expirou. Volte ao aplicativo Roquetify e inicie novamente."));
            } else {
                redirecionar(saida, "/?youtube=error");
            }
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
            c = (HttpURLConnection) new URL(ytUrlTokenPara(pend.clientId, pend.clientSecret)).openConnection();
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
                if (ehExterno) {
                    htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                            "Falha ao conectar Google",
                            "Nao foi possivel trocar o codigo de autorizacao Google. Volte ao aplicativo Roquetify e tente novamente."));
                } else {
                    redirecionar(saida, "/?youtube=error");
                }
                return;
            }
            String respJson;
            try (InputStream in = c.getInputStream()) {
                respJson = new String(lerTudo(in), StandardCharsets.UTF_8);
            }
            String accessToken = campoTextoNivelTopo(respJson, "access_token");
            String refreshToken = campoTextoNivelTopo(respJson, "refresh_token");
            if (refreshToken.contains("\r") || refreshToken.contains("\n")) refreshToken = "";
            long expiresIn = parseNumeroNivelTopoLong(respJson, "expires_in");
            if (accessToken.isEmpty() || accessToken.contains("\r") || accessToken.contains("\n") || expiresIn <= 0) {
                if (ehExterno) {
                    htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                            "Resposta Google invalida",
                            "O Google nao devolveu um token valido. Volte ao aplicativo Roquetify e tente novamente."));
                } else {
                    redirecionar(saida, "/?youtube=error");
                }
                return;
            }
            long expiraEm = System.currentTimeMillis() + Math.max(60L, expiresIn - 60L) * 1000L;
            String canalTitulo = null;
            try {
                String chJson = ytHttpGetJson(ytChannelsMeUrl, accessToken);
                if (chJson != null) {
                    String itensCh = blocoArrayJson(chJson, "items");
                    java.util.List<String> chObjs = dividirObjetosJson(itensCh);
                    if (!chObjs.isEmpty()) {
                        String sn = subObjetoJson(chObjs.get(0), "snippet");
                        if (!sn.isEmpty()) {
                            String t = campoTextoNivelTopo(sn, "title").trim();
                            if (!t.isEmpty()) canalTitulo = t;
                        }
                    }
                }
            } catch (Throwable ignored) { }

            ytSessoes.put(pend.sessionId, new YtSessao(
                    accessToken, refreshToken, pend.clientId, pend.clientSecret, expiraEm, canalTitulo));
            salvarSessoesYtPersistidas(this.contexto);
            if (ehExterno) {
                String tituloYtOk = (canalTitulo != null && !canalTitulo.isEmpty())
                        ? ("Conta Google conectada (" + canalTitulo + ")")
                        : "Conta Google conectada";
                htmlNoStore(saida, "200 OK", htmlOAuthConcluido(true,
                        tituloYtOk,
                        "Conta Google conectada ao Roquetify! Volte ao aplicativo."));
            } else {
                String cookie = YT_COOKIE_NOME + "=" + pend.sessionId
                        + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + OAUTH_COOKIE_MAX_AGE;
                redirecionarComCookie(saida, "/?youtube=connected", cookie);
            }
        } catch (Throwable t) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Falha ao conectar Google",
                        "Nao foi possivel concluir a conexao Google. Volte ao aplicativo Roquetify e tente novamente."));
            } else {
                redirecionar(saida, "/?youtube=error");
            }
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // =========================================================================
    // ONDA 7 — SPOTIFY OAUTH PKCE (S256), PLAYLISTS E IMPORTACAO AUTENTICADA
    // =========================================================================
    static boolean spClientIdValido(String clientId) {
        return clientId != null && PAT_SP_CLIENT_ID.matcher(clientId.trim()).matches();
    }

    static String spGerarCodeVerifier() {
        return ytBase64UrlAleatorio(64);
    }

    static String spCalcularCodeChallenge(String codeVerifier) throws Exception {
        return ytSha256Base64Url(codeVerifier);
    }

    static String spLerCookieSessao(String cookieHeader) {
        return lerCookiePorNome(cookieHeader, SP_COOKIE_NOME);
    }

    static void spLimparExpirados() {
        long agora = System.currentTimeMillis();
        for (Map.Entry<String, SpPendente> ent : spPendentes.entrySet()) {
            if (ent.getValue().expiraEm < agora) spPendentes.remove(ent.getKey());
        }
        for (Map.Entry<String, SpSessao> ent : spSessoes.entrySet()) {
            if (ent.getValue().idleExpiraEm <= agora) spSessoes.remove(ent.getKey());
        }
    }

    static SpSessao spSessaoAtiva(String cookieHeader) {
        spLimparExpirados();
        String sid = spLerCookieSessao(cookieHeader);
        if (sid.isEmpty()) return null;
        SpSessao ses = spSessoes.get(sid);
        if (ses == null) return null;
        if (ses.idleExpiraEm <= System.currentTimeMillis()) {
            spSessoes.remove(sid);
            return null;
        }
        return ses;
    }

    private static final class SpHttpResp {
        final int codigo;
        final String corpo;
        SpHttpResp(int codigo, String corpo) {
            this.codigo = codigo;
            this.corpo = corpo == null ? "" : corpo;
        }
    }

    private static SpHttpResp spHttpPostForm(String urlStr, String formBody) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(urlStr).openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            c.setRequestProperty("Accept", "application/json");
            byte[] payload = formBody.getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = c.getOutputStream()) { os.write(payload); }
            int cod = c.getResponseCode();
            InputStream in = (cod >= 200 && cod < 400) ? c.getInputStream() : c.getErrorStream();
            String corpo = "";
            if (in != null) {
                try (InputStream s = in) {
                    corpo = new String(lerTudo(s), StandardCharsets.UTF_8);
                }
            }
            return new SpHttpResp(cod, corpo);
        } catch (Throwable t) {
            return new SpHttpResp(0, "");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static SpHttpResp spHttpGet(String urlStr, String bearerToken) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(urlStr).openConnection();
            c.setRequestMethod("GET");
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setRequestProperty("Accept", "application/json");
            if (bearerToken != null && !bearerToken.isEmpty()) {
                c.setRequestProperty("Authorization", "Bearer " + bearerToken);
            }
            int cod = c.getResponseCode();
            InputStream in = (cod >= 200 && cod < 400) ? c.getInputStream() : c.getErrorStream();
            String corpo = "";
            if (in != null) {
                try (InputStream s = in) {
                    corpo = new String(lerTudo(s), StandardCharsets.UTF_8);
                }
            }
            return new SpHttpResp(cod, corpo);
        } catch (Throwable t) {
            return new SpHttpResp(0, "");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    static String spObterTokenValido(String cookieHeader) {
        spLimparExpirados();
        String sid = spLerCookieSessao(cookieHeader);
        if (sid.isEmpty()) return null;
        SpSessao ses = spSessoes.get(sid);
        if (ses == null) return null;
        long agora = System.currentTimeMillis();
        if (ses.idleExpiraEm <= agora) {
            spSessoes.remove(sid);
            return null;
        }
        ses.idleExpiraEm = agora + SP_IDLE_TTL_MS;
        if (ses.expiraEm - agora > SP_REFRESH_MARGEM_MS) {
            return ses.accessToken;
        }
        synchronized (ses.refreshLock) {
            long agora2 = System.currentTimeMillis();
            if (ses.expiraEm - agora2 > SP_REFRESH_MARGEM_MS) {
                return ses.accessToken;
            }
            String refTok = ses.refreshToken;
            if (refTok == null || refTok.isEmpty()) {
                spSessoes.remove(sid);
                return null;
            }
            String form = "grant_type=refresh_token"
                    + "&refresh_token=" + urlEnc(refTok)
                    + "&client_id=" + urlEnc(ses.clientId);
            SpHttpResp resp = spHttpPostForm(spTokenUrl, form);
            if (resp.codigo == 400 || resp.codigo == 401) {
                spSessoes.remove(sid);
                salvarSessoesSpPersistidas(null);
                return null;
            }
            if (resp.codigo != 200) {
                return (ses.expiraEm > agora2 && !ses.accessToken.isEmpty()) ? ses.accessToken : null;
            }
            String novoAccess = campoTextoNivelTopo(resp.corpo, "access_token");
            long expiresIn = parseNumeroNivelTopoLong(resp.corpo, "expires_in");
            if (novoAccess.isEmpty() || novoAccess.contains("\r") || novoAccess.contains("\n") || expiresIn <= 0) {
                spSessoes.remove(sid);
                salvarSessoesSpPersistidas(null);
                return null;
            }
            if (spSessoes.get(sid) != ses) return null;
            String novoRefresh = campoTextoNivelTopo(resp.corpo, "refresh_token");
            ses.accessToken = novoAccess;
            ses.expiraEm = System.currentTimeMillis() + expiresIn * 1000L;
            if (!novoRefresh.isEmpty() && !novoRefresh.contains("\r") && !novoRefresh.contains("\n")) {
                ses.refreshToken = novoRefresh;
            }
            salvarSessoesSpPersistidas(null);
            return ses.accessToken;
        }
    }

    void tratarSpotifyAuthStart(String corpo, OutputStream saida) throws IOException {
        spLimparExpirados();
        String clientId = paramDeJson(corpo, "clientId").trim();
        boolean ext = paramBoolDeJson(corpo, "externalBrowser");
        if (clientId.isEmpty()) {
            SpotifyOAuthClient escolhido = escolherSpotifyClientPool();
            if (escolhido != null) clientId = escolhido.clientId;
        }
        if (!spClientIdValido(clientId)) {
            jsonErroNoStore(saida, 400,
                    "Informe o Client ID publico de 32 caracteres hexadecimais do aplicativo Spotify (nao use Client Secret).");
            return;
        }
        if (spPendentes.size() >= SP_MAX_ENTRADAS || spSessoes.size() >= SP_MAX_ENTRADAS) {
            jsonErroNoStore(saida, 429, "Ha conexoes demais em andamento. Desconecte uma sessao ou tente mais tarde.");
            return;
        }
        try {
            String codeVerifier = spGerarCodeVerifier();
            String codeChallenge = spCalcularCodeChallenge(codeVerifier);
            String state = ytBase64UrlAleatorio(24);
            String sessionId = ytBase64UrlAleatorio(32);
            int portaSp = portaCallbackSpotifyPara(clientId, true);
            String redirectUri = "http://127.0.0.1:" + portaSp + spCallbackPathPara(clientId);
            String spScope = SPOTIFY_DESKTOP_PKCE_CLIENT_ID.equalsIgnoreCase(clientId)
                    ? "playlist-read-private playlist-read-collaborative user-library-read user-read-private"
                    : "playlist-read-private playlist-read-collaborative user-library-read";

            spPendentes.put(state, new SpPendente(
                    sessionId, codeVerifier, clientId, redirectUri, ext,
                    System.currentTimeMillis() + SP_PENDENTE_TTL_MS));

            String authUrl = "https://accounts.spotify.com/authorize?"
                    + "client_id=" + urlEnc(clientId)
                    + "&response_type=code"
                    + "&redirect_uri=" + urlEnc(redirectUri)
                    + "&scope=" + urlEnc(spScope)
                    + "&state=" + urlEnc(state)
                    + "&code_challenge_method=S256"
                    + "&code_challenge=" + urlEnc(codeChallenge);

            String cookie = SP_COOKIE_NOME + "=" + sessionId
                    + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + OAUTH_COOKIE_MAX_AGE;
            String urlJson = escaparJson(authUrl);
            jsonComCookie(saida, "200 OK",
                    "{\"url\":\"" + urlJson + "\",\"authorizeUrl\":\"" + urlJson + "\"}", cookie);
        } catch (Throwable t) {
            jsonErroNoStore(saida, 500, "Nao foi possivel iniciar a conexao Spotify OAuth.");
        }
    }

    void tratarSpotifyAuthCallback(String query, String cookieHeader, OutputStream saida) throws IOException {
        spLimparExpirados();
        String err = param(query, "error");
        String state = param(query, "state");
        String code = param(query, "code");
        SpPendente pend = state.isEmpty() ? null : spPendentes.remove(state);
        boolean ehExterno = pend != null && pend.externalBrowser;

        if (!err.isEmpty()) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Conexao Spotify cancelada",
                        "A autorizacao do Spotify foi cancelada ou recusada. Volte ao aplicativo Roquetify e tente novamente."));
            } else {
                redirecionar(saida, "/?spotify=error#/library");
            }
            return;
        }

        long agora = System.currentTimeMillis();
        String cookieSid = spLerCookieSessao(cookieHeader);
        boolean cookieOk = ehExterno || (!cookieSid.isEmpty() && pend != null && ytIgualSeguro(pend.sessionId, cookieSid));
        if (pend == null || pend.expiraEm < agora || !cookieOk
                || code.trim().isEmpty() || code.length() > 2048) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Autorizacao Spotify expirada",
                        "A autorizacao do Spotify e invalida ou expirou. Volte ao aplicativo Roquetify e inicie novamente."));
            } else {
                redirecionar(saida, "/?spotify=error#/library");
            }
            return;
        }

        String form = "grant_type=authorization_code"
                + "&code=" + urlEnc(code.trim())
                + "&redirect_uri=" + urlEnc(pend.redirectUri)
                + "&client_id=" + urlEnc(pend.clientId)
                + "&code_verifier=" + urlEnc(pend.codeVerifier);

        SpHttpResp resp = spHttpPostForm(spTokenUrl, form);
        if (resp.codigo != 200) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Falha ao conectar Spotify",
                        "Nao foi possivel trocar o codigo de autorizacao do Spotify. Volte ao aplicativo Roquetify e tente novamente."));
            } else {
                redirecionar(saida, "/?spotify=error#/library");
            }
            return;
        }

        String accessToken = campoTextoNivelTopo(resp.corpo, "access_token");
        String refreshToken = campoTextoNivelTopo(resp.corpo, "refresh_token");
        long expiresIn = parseNumeroNivelTopoLong(resp.corpo, "expires_in");
        if (accessToken.isEmpty() || accessToken.contains("\r") || accessToken.contains("\n") || expiresIn <= 0) {
            if (ehExterno) {
                htmlNoStore(saida, "400 Bad Request", htmlOAuthConcluido(false,
                        "Resposta Spotify invalida",
                        "O Spotify nao devolveu um token valido. Volte ao aplicativo Roquetify e tente novamente."));
            } else {
                redirecionar(saida, "/?spotify=error#/library");
            }
            return;
        }
        if (refreshToken.contains("\r") || refreshToken.contains("\n")) refreshToken = "";

        long agoraSalvo = System.currentTimeMillis();
        long expiraEm = agoraSalvo + expiresIn * 1000L;
        long idleExpiraEm = agoraSalvo + SP_IDLE_TTL_MS;
        String accName = "";
        if (SPOTIFY_DESKTOP_PKCE_CLIENT_ID.equalsIgnoreCase(pend.clientId)) {
            try {
                accName = SpotifyPlaylistInteira.lerPerfilAutenticado(accessToken);
            } catch (Throwable ignored) { }
            if (accName == null || accName.isEmpty()) {
                try {
                    SpHttpResp meResp = spHttpGet(spApiBaseUrl + "/v1/me", accessToken);
                    if (meResp.codigo == 200 && meResp.corpo.trim().startsWith("{")) {
                        String dn = campoTextoNivelTopo(meResp.corpo, "display_name").trim();
                        if (dn.isEmpty()) dn = campoTextoNivelTopo(meResp.corpo, "id").trim();
                        if (!dn.isEmpty()) accName = dn;
                    }
                } catch (Throwable ignored) { }
            }
        }
        spSessoes.put(pend.sessionId, new SpSessao(accessToken, refreshToken, pend.clientId, expiraEm, idleExpiraEm, accName));
        salvarSessoesSpPersistidas(this.contexto);
        agendarFechoOAuth4173SeOcioso();

        if (ehExterno) {
            String tituloOk = (accName != null && !accName.isEmpty())
                    ? ("Conta Spotify conectada (" + accName + ")")
                    : "Conta Spotify conectada";
            htmlNoStore(saida, "200 OK", htmlOAuthConcluido(true,
                    tituloOk,
                    "Conta Spotify conectada ao Roquetify! Volte ao aplicativo."));
        } else {
            String cookie = SP_COOKIE_NOME + "=" + pend.sessionId
                    + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + OAUTH_COOKIE_MAX_AGE;
            redirecionarComCookie(saida, "/?spotify=connected#/library", cookie);
        }
    }

    static String spMaiorImagem(String imagensArrayConteudo) {
        if (imagensArrayConteudo == null || imagensArrayConteudo.isEmpty()) return "";
        java.util.List<String> imgs = dividirObjetosJson(imagensArrayConteudo);
        String bestUrl = "";
        int bestSize = -1;
        for (String img : imgs) {
            String raw = campoTextoNivelTopo(img, "url").trim();
            if (!raw.startsWith("https://")) continue;
            try {
                java.net.URI u = new java.net.URI(raw);
                if (!"https".equalsIgnoreCase(u.getScheme()) || u.getUserInfo() != null) continue;
            } catch (Throwable ignored) {
                continue;
            }
            int w = parseNumeroNivelTopoInt(img, "width");
            int h = parseNumeroNivelTopoInt(img, "height");
            int size = w > 0 ? w : Math.max(0, h);
            if (size > bestSize) {
                bestSize = size;
                bestUrl = raw;
            }
        }
        return bestUrl;
    }

    static String spMapearPlaylistsJson(String corpoApi) {
        if (corpoApi == null) return null;
        String trimmed = corpoApi.trim();
        if (!trimmed.startsWith("{")) return null;
        String itemsConteudo = blocoArrayJson(trimmed, "items");
        java.util.List<String> objs = dividirObjetosJson(itemsConteudo);
        StringBuilder sb = new StringBuilder();
        sb.append("{\"items\":[");
        int count = 0;
        for (String obj : objs) {
            if (count >= SP_MAX_PLAYLISTS) break;
            String id = campoTextoNivelTopo(obj, "id").trim();
            if (!PAT_SP_ITEM_ID.matcher(id).matches()) continue;
            String title = campoTextoNivelTopo(obj, "name").trim();
            if (title.isEmpty()) title = "Playlist Spotify";

            int itemCount = 0;
            String itemsObj = subObjetoJson(obj, "items");
            if (!itemsObj.isEmpty() && localizarValorNivelTopo(itemsObj, "total") >= 0) {
                itemCount = Math.max(0, parseNumeroNivelTopoInt(itemsObj, "total"));
            } else {
                String tracksObj = subObjetoJson(obj, "tracks");
                if (!tracksObj.isEmpty()) {
                    itemCount = Math.max(0, parseNumeroNivelTopoInt(tracksObj, "total"));
                }
            }

            String thumb = spMaiorImagem(blocoArrayJson(obj, "images"));
            Boolean pub = campoBoolNivelTopo(obj, "public");
            Boolean col = campoBoolNivelTopo(obj, "collaborative");
            String privacy = Boolean.FALSE.equals(pub)
                    ? "private"
                    : (Boolean.TRUE.equals(col) ? "collaborative" : "public");
            String ownerObj = subObjetoJson(obj, "owner");
            String owner = ownerObj.isEmpty() ? "" : campoTextoNivelTopo(ownerObj, "display_name").trim();
            String url = "https://open.spotify.com/playlist/" + id;

            if (count > 0) sb.append(',');
            sb.append("{\"id\":\"").append(escaparJson(id)).append('"')
              .append(",\"title\":\"").append(escaparJson(title)).append('"')
              .append(",\"itemCount\":").append(itemCount)
              .append(",\"thumbnailUrl\":\"").append(escaparJson(thumb)).append('"')
              .append(",\"privacy\":\"").append(privacy).append('"')
              .append(",\"owner\":\"").append(escaparJson(owner)).append('"')
              .append(",\"url\":\"").append(escaparJson(url)).append("\"}");
            count++;
        }
        sb.append("]}");
        return sb.toString();
    }

    void tratarSpotifyListarPlaylists(Map<String, String> cab, OutputStream saida) throws IOException {
        String token = spObterTokenValido(cab.get("cookie"));
        if (token == null || token.isEmpty()) {
            jsonErroNoStore(saida, 401, "Conecte sua conta Spotify para listar suas playlists.");
            return;
        }
        SpHttpResp resp = spHttpGet(spApiBaseUrl + "/v1/me/playlists?limit=" + SP_MAX_PLAYLISTS, token);
        if (resp.codigo == 0 || resp.codigo == 403 || resp.codigo == 429 || resp.codigo >= 500) {
            String pfJson = SpotifyPlaylistInteira.listarPlaylistsAutenticado(token);
            if (pfJson != null) {
                jsonNoStore(saida, pfJson);
                return;
            }
        }
        if (resp.codigo == 0) {
            jsonErroNoStore(saida, 502, "Nao foi possivel consultar suas playlists do Spotify agora.");
            return;
        }
        if (resp.codigo == 401) {
            jsonErroNoStore(saida, 401, "Sessao do Spotify expirada ou recusada. Conecte novamente.");
            return;
        }
        if (resp.codigo == 403) {
            jsonErroNoStore(saida, 403, "Sem permissao para listar suas playlists do Spotify. Conecte novamente.");
            return;
        }
        if (resp.codigo == 429) {
            jsonErroNoStore(saida, 429, "Limite de requisicoes do Spotify atingido. Tente novamente depois.");
            return;
        }
        if (resp.codigo != 200) {
            jsonErroNoStore(saida, 502, "O Spotify recusou a consulta de playlists (HTTP " + resp.codigo + ").");
            return;
        }
        String mapped = spMapearPlaylistsJson(resp.corpo);
        if (mapped == null) {
            jsonErroNoStore(saida, 502, "Resposta invalida recebida da API do Spotify.");
            return;
        }
        jsonNoStore(saida, mapped);
    }

    // =========================================================================
    // ONDA 8 — SPOTIFY LIKED SONGS, @USUARIO PUBLICO, YOUTUBE LIKED, DEEZER IMPORT,
    // SPOTIFY MUSIC-COLLECTION & LAN SYNC PULL
    // =========================================================================

    void tratarSpotifyLiked(Map<String, String> cab, OutputStream saida) throws IOException {
        String token = extrairBearerToken(cab.get("authorization"));
        if (token == null || token.isEmpty()) {
            token = spObterTokenValido(cab.get("cookie"));
        }
        if (token == null || token.isEmpty()) {
            jsonErroNoStore(saida, 401, "Conecte sua conta Spotify para importar suas Musicas Curtidas.", "ACCESS_TOKEN_REQUIRED");
            return;
        }
        SpImportResultado res = importarSpotifyLiked(token);
        if (res.sucesso) {
            jsonNoStore(saida, res.json);
        } else {
            jsonErroNoStore(saida, res.httpStatus, res.erro, res.codigoErro);
        }
    }

    static SpImportResultado importarSpotifyLiked(String accessToken) {
        if (accessToken == null || accessToken.trim().isEmpty()
                || accessToken.contains("\r") || accessToken.contains("\n")) {
            return SpImportResultado.falha(401, "Autorize o Spotify para acessar suas Musicas Curtidas.", "ACCESS_TOKEN_REQUIRED");
        }
        String tok = accessToken.trim();
        String base = spApiBaseUrl;
        java.util.List<String> faixasJson = new java.util.ArrayList<>();
        java.util.List<String> avisosJson = new java.util.ArrayList<>();
        int offset = 0;
        int total = -1;
        for (int pag = 0; pag < 20; pag++) {
            SpHttpResp resp = spHttpGet(base + "/v1/me/tracks?limit=50&offset=" + offset, tok);
            if (pag == 0 && (resp.codigo == 0 || resp.codigo == 403 || resp.codigo == 429 || resp.codigo >= 500)) {
                String pfLiked = SpotifyPlaylistInteira.listarCurtidasAutenticado(tok);
                if (pfLiked != null) return SpImportResultado.ok(pfLiked);
            }
            if (resp.codigo == 403) {
                return SpImportResultado.falha(403,
                        "Permissao user-library-read necessaria. Desconecte e conecte sua conta Spotify novamente.",
                        "UPSTREAM_403");
            }
            if (resp.codigo != 200) return spMapearErroUpstream(resp.codigo);
            String corpo = resp.corpo.trim();
            if (!corpo.startsWith("{")) {
                return SpImportResultado.falha(502, "Resposta invalida do Spotify.", "INVALID_RESPONSE");
            }
            if (total < 0 && localizarValorNivelTopo(corpo, "total") >= 0) {
                total = Math.max(0, parseNumeroNivelTopoInt(corpo, "total"));
            }
            String itemsConteudo = blocoArrayJson(corpo, "items");
            java.util.List<String> entries = dividirObjetosJson(itemsConteudo);
            if (entries.isEmpty()) break;
            for (String entry : entries) {
                faixasJson.add(spMapearFaixaItem(entry, faixasJson.size(), avisosJson));
            }
            offset += entries.size();
            int kNext = localizarValorNivelTopo(corpo, "next");
            if (kNext < 0 || corpo.regionMatches(kNext, "null", 0, 4)) break;
            if (total >= 0 && offset >= total) break;
        }
        if (total < 0) total = faixasJson.size();
        StringBuilder out = new StringBuilder(1024);
        out.append("{\"provider\":\"spotify\",\"id\":\"liked\"")
           .append(",\"name\":\"Musicas Curtidas (Spotify)\"")
           .append(",\"total\":").append(total)
           .append(",\"tracks\":[").append(String.join(",", faixasJson)).append(']')
           .append(",\"warnings\":[").append(String.join(",", avisosJson)).append(']')
           .append(",\"importCompleteness\":{\"status\":\"complete\"")
           .append(",\"receivedCount\":").append(faixasJson.size())
           .append(",\"sourceCount\":").append(total)
           .append(",\"evidence\":\"provider-pagination\"}}");
        return SpImportResultado.ok(out.toString());
    }

    static String spExtrairUsuario(String bruto) {
        if (bruto == null) return "";
        String q = bruto.trim();
        if (q.isEmpty() || q.length() > 512 || q.contains("\r") || q.contains("\n")) return "";
        if (q.startsWith("@")) q = q.substring(1).trim();
        if (q.startsWith("spotify:user:")) {
            q = q.substring("spotify:user:".length()).trim();
        } else if (q.startsWith("http://") || q.startsWith("https://")) {
            try {
                java.net.URI u = new java.net.URI(q);
                String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
                if (!host.equals("open.spotify.com") && !host.equals("play.spotify.com")) return "";
                String path = u.getPath() == null ? "" : u.getPath();
                java.util.regex.Matcher m = java.util.regex.Pattern
                        .compile("^/user/([^/?#]+)").matcher(path);
                if (!m.find()) return "";
                q = java.net.URLDecoder.decode(m.group(1), "UTF-8").trim();
            } catch (Throwable ignored) {
                return "";
            }
        }
        if (q.isEmpty() || q.equals(".") || q.equals("..") || q.contains("..")
                || !q.matches("^[A-Za-z0-9._-]{1,128}$")) {
            return "";
        }
        return q;
    }

    void tratarSpotifyUserPlaylists(String query, Map<String, String> cab, OutputStream saida) throws IOException {
        String rawUser = param(query, "user");
        if (rawUser.isEmpty()) rawUser = param(query, "username");
        if (rawUser.isEmpty()) rawUser = param(query, "q");
        String userId = spExtrairUsuario(rawUser);
        if (userId.isEmpty()) {
            jsonErroNoStore(saida, 400, "Informe um usuario Spotify valido (@usuario, ID ou link open.spotify.com/user/...).");
            return;
        }

        // Caminho 1: OAuth autenticado (/v1/users/{id}/playlists)
        String token = extrairBearerToken(cab.get("authorization"));
        if (token == null || token.isEmpty()) {
            token = spObterTokenValido(cab.get("cookie"));
        }
        if (token != null && !token.isEmpty()) {
            SpHttpResp resp = spHttpGet(
                    spApiBaseUrl + "/v1/users/" + urlEncPath(userId) + "/playlists?limit=" + SP_MAX_PLAYLISTS,
                    token);
            if (resp.codigo == 200) {
                String mapped = spMapearPlaylistsJson(resp.corpo);
                if (mapped != null && mapped.startsWith("{")) {
                    jsonNoStore(saida, "{\"mode\":\"oauth\",\"user\":\"" + escaparJson(userId) + "\","
                            + mapped.substring(1));
                    return;
                }
            } else if (resp.codigo == 404) {
                jsonErroNoStore(saida, 404, "Usuario Spotify nao encontrado.");
                return;
            }
        }

        // Caminho 2: Perfil publico via token anonimo do Web Player (zero-login)
        try {
            String anon = SpotifyAux.tokenAnonimo();
            if (anon != null && !anon.isEmpty()) {
                SpHttpResp profResp = spHttpGet(
                        spProfileBaseUrl + "/user-profile-view/v3/profile/" + urlEncPath(userId)
                                + "?playlist_limit=" + SP_MAX_PLAYLISTS + "&artist_limit=0&episode_limit=0&market=from_token",
                        anon);
                if (profResp.codigo == 200 && profResp.corpo.trim().startsWith("{")) {
                    String displayName = campoTextoNivelTopo(profResp.corpo, "name").trim();
                    String pubArr = blocoArrayJson(profResp.corpo, "public_playlists");
                    java.util.List<String> objs = dividirObjetosJson(pubArr);
                    StringBuilder sb = new StringBuilder(512);
                    sb.append("{\"mode\":\"public-profile\",\"user\":\"").append(escaparJson(userId)).append('"')
                      .append(",\"displayName\":").append(displayName.isEmpty() ? "null" : ("\"" + escaparJson(displayName) + "\""))
                      .append(",\"items\":[");
                    int count = 0;
                    for (String o : objs) {
                        if (count >= SP_MAX_PLAYLISTS) break;
                        String uri = campoTextoNivelTopo(o, "uri").trim();
                        if (!uri.startsWith("spotify:playlist:")) continue;
                        String pid = uri.substring("spotify:playlist:".length());
                        if (!PAT_SP_PLAYLIST_ID.matcher(pid).matches()) continue;
                        String title = campoTextoNivelTopo(o, "name").trim();
                        if (title.isEmpty()) title = "Playlist Spotify";
                        String img = campoTextoNivelTopo(o, "image_url").trim();
                        if (img.startsWith("spotify:image:")) {
                            img = "https://i.scdn.co/image/" + img.substring("spotify:image:".length());
                        } else if (!img.startsWith("https://")) {
                            img = "";
                        }
                        String owner = campoTextoNivelTopo(o, "owner_name").trim();
                        if (owner.isEmpty()) owner = displayName.isEmpty() ? userId : displayName;
                        if (count > 0) sb.append(',');
                        sb.append("{\"id\":\"").append(escaparJson(pid)).append('"')
                          .append(",\"title\":\"").append(escaparJson(title)).append('"')
                          .append(",\"itemCount\":0")
                          .append(",\"thumbnailUrl\":\"").append(escaparJson(img)).append('"')
                          .append(",\"privacy\":\"public\"")
                          .append(",\"owner\":\"").append(escaparJson(owner)).append('"')
                          .append(",\"url\":\"https://open.spotify.com/playlist/").append(escaparJson(pid)).append("\"}");
                        count++;
                    }
                    sb.append("]}");
                    jsonNoStore(saida, sb.toString());
                    return;
                }
                if (profResp.codigo == 404) {
                    jsonErroNoStore(saida, 404, "Usuario Spotify nao encontrado.");
                    return;
                }
            }
        } catch (Throwable ignored) { }

        jsonErroNoStore(saida, 502, "Nao foi possivel listar as playlists publicas deste usuario no Spotify.");
    }

    static int parseDuracaoIso8601(String iso) {
        if (iso == null || iso.isEmpty()) return 0;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("^PT(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?$").matcher(iso.trim());
        if (!m.matches()) return 0;
        int h = m.group(1) != null ? parseIntSeguro(m.group(1)) : 0;
        int min = m.group(2) != null ? parseIntSeguro(m.group(2)) : 0;
        int s = m.group(3) != null ? parseIntSeguro(m.group(3)) : 0;
        return Math.max(0, h * 3600 + min * 60 + s);
    }

    void tratarYoutubeLiked(Map<String, String> cab, OutputStream saida) throws IOException {
        String token = extrairBearerToken(cab.get("authorization"));
        if (token == null || token.isEmpty()) {
            token = ytObterTokenValido(cab.get("cookie"));
        }
        if (token == null || token.isEmpty()) {
            jsonErroNoStore(saida, 401, "Conecte sua conta Google/YouTube para listar seus videos curtidos.", "ACCESS_TOKEN_REQUIRED");
            return;
        }
        SpImportResultado res = importarYoutubeLiked(token);
        if (res.sucesso) {
            jsonNoStore(saida, res.json);
        } else {
            jsonErroNoStore(saida, res.httpStatus, res.erro, res.codigoErro);
        }
    }

    static SpImportResultado importarYoutubeLiked(String bearerToken) {
        if (bearerToken == null || bearerToken.trim().isEmpty()
                || bearerToken.contains("\r") || bearerToken.contains("\n")) {
            return SpImportResultado.falha(401, "Autorize sua conta Google/YouTube para ler curtidas.", "ACCESS_TOKEN_REQUIRED");
        }
        String tok = bearerToken.trim();
        java.util.List<String> faixasJson = new java.util.ArrayList<>();
        java.util.Set<String> vistos = new java.util.HashSet<>();
        String pageToken = "";
        int total = -1;
        for (int pag = 0; pag < 10; pag++) {
            String url = ytApiBaseUrl + "/youtube/v3/videos?part=snippet,contentDetails&myRating=like&maxResults=50"
                    + (pageToken.isEmpty() ? "" : "&pageToken=" + urlEnc(pageToken));
            SpHttpResp resp = spHttpGet(url, tok);
            if (resp.codigo == 401) {
                return SpImportResultado.falha(401, "Autorizacao Google/YouTube expirada. Conecte novamente.", "UPSTREAM_401");
            }
            if (resp.codigo == 403 || resp.codigo == 429) {
                return SpImportResultado.falha(resp.codigo, "Limite ou permissao da API do YouTube atingido.", "UPSTREAM_" + resp.codigo);
            }
            if (resp.codigo != 200 || !resp.corpo.trim().startsWith("{")) {
                return SpImportResultado.falha(502, "Nao foi possivel consultar seus videos curtidos no YouTube.", "UPSTREAM_FAILURE");
            }
            String corpo = resp.corpo.trim();
            if (total < 0) {
                String pi = subObjetoJson(corpo, "pageInfo");
                if (!pi.isEmpty() && localizarValorNivelTopo(pi, "totalResults") >= 0) {
                    total = Math.max(0, parseNumeroNivelTopoInt(pi, "totalResults"));
                }
            }
            String itemsConteudo = blocoArrayJson(corpo, "items");
            java.util.List<String> objs = dividirObjetosJson(itemsConteudo);
            for (String obj : objs) {
                String vid = campoTextoNivelTopo(obj, "id").trim();
                if (!vid.matches("[A-Za-z0-9_-]{11}") || !vistos.add(vid)) continue;
                String sn = subObjetoJson(obj, "snippet");
                String cd = subObjetoJson(obj, "contentDetails");
                String titulo = sn.isEmpty() ? "" : campoTextoNivelTopo(sn, "title").trim();
                if (titulo.isEmpty() || "Deleted video".equalsIgnoreCase(titulo) || "Private video".equalsIgnoreCase(titulo)) continue;
                String autor = sn.isEmpty() ? "" : campoTextoNivelTopo(sn, "channelTitle").trim();
                if (autor.endsWith(" - Topic")) autor = autor.substring(0, autor.length() - 8).trim();
                int dur = cd.isEmpty() ? 0 : parseDuracaoIso8601(campoTextoNivelTopo(cd, "duration"));
                String thumb = "";
                if (!sn.isEmpty()) {
                    String th = subObjetoJson(sn, "thumbnails");
                    if (!th.isEmpty()) {
                        for (String k : new String[] { "maxres", "standard", "high", "medium", "default" }) {
                            String sub = subObjetoJson(th, k);
                            if (!sub.isEmpty()) {
                                String u = campoTextoNivelTopo(sub, "url").trim();
                                if (u.startsWith("https://")) { thumb = u; break; }
                            }
                        }
                    }
                }
                StringBuilder tr = new StringBuilder(256);
                tr.append("{\"id\":\"ytmusic:").append(escaparJson(vid)).append('"')
                  .append(",\"videoId\":\"").append(escaparJson(vid)).append('"')
                  .append(",\"type\":\"tracks\"")
                  .append(",\"name\":\"").append(escaparJson(titulo)).append('"')
                  .append(",\"creator\":\"").append(escaparJson(autor)).append('"')
                  .append(",\"durationSeconds\":").append(dur)
                  .append(",\"artworkUrl\":\"").append(escaparJson(thumb)).append('"')
                  .append(",\"streamUrl\":\"ytmusic:").append(escaparJson(vid)).append('"')
                  .append(",\"playbackType\":\"audio\"")
                  .append(",\"source\":\"youtube-music\"")
                  .append(",\"externalUrl\":\"https://music.youtube.com/watch?v=").append(escaparJson(vid)).append("\"}");
                faixasJson.add(tr.toString());
            }
            pageToken = campoTextoNivelTopo(corpo, "nextPageToken").trim();
            if (pageToken.isEmpty()) break;
        }
        if (total < 0) total = faixasJson.size();
        StringBuilder out = new StringBuilder(1024);
        out.append("{\"provider\":\"youtube\",\"id\":\"LL\"")
           .append(",\"name\":\"Videos Marcados com Gostei (YouTube)\"")
           .append(",\"total\":").append(total)
           .append(",\"tracks\":[").append(String.join(",", faixasJson)).append(']')
           .append(",\"warnings\":[]")
           .append(",\"importCompleteness\":{\"status\":\"complete\"")
           .append(",\"receivedCount\":").append(faixasJson.size())
           .append(",\"sourceCount\":").append(total)
           .append(",\"evidence\":\"provider-pagination\"}}");
        return SpImportResultado.ok(out.toString());
    }

    static String extrairIdPlaylistDeezerDeUrl(String url) {
        if (url == null || url.isEmpty()) return "";
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("playlist/(\\d+)").matcher(url);
        if (m.find()) return m.group(1);
        if (url.startsWith("https://deezer.page.link/") || url.startsWith("https://link.deezer.com/")) {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(6000);
                c.setReadTimeout(6000);
                c.setRequestProperty("User-Agent", "Roquetify/5.1.0");
                c.getResponseCode();
                URL fin = c.getURL();
                if (fin != null && fin.getHost() != null
                        && fin.getHost().toLowerCase(Locale.ROOT).endsWith("deezer.com")) {
                    java.util.regex.Matcher m2 = java.util.regex.Pattern
                            .compile("playlist/(\\d+)").matcher(fin.toString());
                    if (m2.find()) return m2.group(1);
                }
            } catch (Throwable ignored) {
            } finally {
                if (c != null) c.disconnect();
            }
        }
        return "";
    }

    static SpImportResultado importarPlaylistDeezer(String idPl) {
        if (idPl == null || !idPl.matches("\\d+")) {
            return SpImportResultado.falha(400, "Identificador de playlist do Deezer invalido.", "INVALID_PLAYLIST");
        }
        String base = deezerApiBaseUrl;
        SpHttpResp metaResp = spHttpGet(base + "/playlist/" + idPl, null);
        if (metaResp.codigo == 0) {
            return SpImportResultado.falha(502, "Falha ao consultar o Deezer.", "UPSTREAM_FAILURE");
        }
        if (metaResp.codigo == 404) {
            return SpImportResultado.falha(404, "Playlist do Deezer nao encontrada.", "PLAYLIST_NOT_FOUND");
        }
        if (metaResp.codigo != 200 || !metaResp.corpo.trim().startsWith("{")) {
            return SpImportResultado.falha(502, "O Deezer recusou a consulta da playlist (HTTP " + metaResp.codigo + ").", "UPSTREAM_" + metaResp.codigo);
        }
        String meta = metaResp.corpo.trim();
        if (localizarValorNivelTopo(meta, "error") >= 0) {
            String errObj = subObjetoJson(meta, "error");
            String code = campoNumNivelTopo(errObj, "code");
            if ("800".equals(code)) {
                return SpImportResultado.falha(404, "Playlist do Deezer nao encontrada ou privada.", "PLAYLIST_NOT_FOUND");
            }
            return SpImportResultado.falha(502, "O Deezer recusou a consulta da playlist.", "UPSTREAM_ERROR");
        }
        String nomePl = campoTextoNivelTopo(meta, "title").trim();
        if (nomePl.isEmpty()) nomePl = "Playlist Deezer";
        String userObj = subObjetoJson(meta, "creator");
        if (userObj.isEmpty()) userObj = subObjetoJson(meta, "user");
        String dono = userObj.isEmpty() ? "" : campoTextoNivelTopo(userObj, "name").trim();
        int totalDeclarado = parseNumeroNivelTopoInt(meta, "nb_tracks");

        java.util.List<String> faixasJson = new java.util.ArrayList<>();
        int index = 0;
        int totalApi = totalDeclarado;
        for (int pag = 0; pag < 20; pag++) {
            SpHttpResp pResp = spHttpGet(base + "/playlist/" + idPl + "/tracks?limit=100&index=" + index, null);
            if (pResp.codigo != 200 || !pResp.corpo.trim().startsWith("{")) {
                if (pag == 0) {
                    // Fallback para tracks.data embutido no objeto de metadados
                    String trObj = subObjetoJson(meta, "tracks");
                    if (!trObj.isEmpty()) {
                        adicionarFaixasDeezerImport(blocoArrayJson(trObj, "data"), faixasJson);
                    }
                }
                break;
            }
            String pCorpo = pResp.corpo.trim();
            if (localizarValorNivelTopo(pCorpo, "total") >= 0) {
                int t = parseNumeroNivelTopoInt(pCorpo, "total");
                if (t > 0) totalApi = t;
            }
            String dataArr = blocoArrayJson(pCorpo, "data");
            int antes = faixasJson.size();
            adicionarFaixasDeezerImport(dataArr, faixasJson);
            int adicionados = faixasJson.size() - antes;
            if (adicionados == 0) break;
            index += adicionados;
            int kNext = localizarValorNivelTopo(pCorpo, "next");
            boolean temNext = kNext >= 0 && pCorpo.charAt(kNext) == '"';
            if (!temNext && (totalApi <= 0 || index >= totalApi)) break;
        }
        if (faixasJson.isEmpty()) {
            return SpImportResultado.falha(404, "A playlist do Deezer esta vazia ou indisponivel.", "PLAYLIST_NOT_FOUND");
        }
        int sourceCount = totalApi > 0 ? totalApi : faixasJson.size();
        StringBuilder out = new StringBuilder(1024);
        out.append("{\"provider\":\"deezer\",\"id\":\"").append(escaparJson(idPl)).append('"')
           .append(",\"name\":\"").append(escaparJson(nomePl)).append('"')
           .append(",\"owner\":\"").append(escaparJson(dono)).append('"')
           .append(",\"tracks\":[").append(String.join(",", faixasJson)).append(']')
           .append(",\"warnings\":[]")
           .append(",\"importCompleteness\":{\"status\":\"complete\"")
           .append(",\"receivedCount\":").append(faixasJson.size())
           .append(",\"sourceCount\":").append(sourceCount)
           .append(",\"evidence\":\"provider-pagination\"}}");
        return SpImportResultado.ok(out.toString());
    }

    private static void adicionarFaixasDeezerImport(String dataArr, java.util.List<String> out) {
        if (dataArr == null || dataArr.isEmpty()) return;
        for (String o : dividirObjetosJson(dataArr)) {
            String tid = campoNumNivelTopo(o, "id");
            if (tid.isEmpty()) tid = campoTextoNivelTopo(o, "id").trim();
            String titulo = campoTextoNivelTopo(o, "title").trim();
            String artObj = subObjetoJson(o, "artist");
            String artista = artObj.isEmpty() ? "" : campoTextoNivelTopo(artObj, "name").trim();
            if (tid.isEmpty() || titulo.isEmpty()) continue;
            int dur = Math.max(0, parseNumeroNivelTopoInt(o, "duration"));
            String isrc = campoTextoNivelTopo(o, "isrc").trim();
            String preview = campoTextoNivelTopo(o, "preview").trim();
            String link = campoTextoNivelTopo(o, "link").trim();
            String albObj = subObjetoJson(o, "album");
            String capa = "";
            if (!albObj.isEmpty()) {
                for (String k : new String[] { "cover_xl", "cover_big", "cover_medium", "cover" }) {
                    String v = campoTextoNivelTopo(albObj, k).trim();
                    if (v.startsWith("http")) { capa = v; break; }
                }
            }
            int pos = out.size();
            String chaveResolve = !isrc.isEmpty() ? isrc : tid;
            StringBuilder sb = new StringBuilder(256);
            sb.append("{\"id\":\"deezer:").append(escaparJson(tid)).append('"')
              .append(",\"remoteId\":\"deezer:").append(escaparJson(tid)).append('"')
              .append(",\"type\":\"tracks\"")
              .append(",\"name\":\"").append(escaparJson(titulo)).append('"')
              .append(",\"creator\":\"").append(escaparJson(artista)).append('"')
              .append(",\"durationSeconds\":").append(dur)
              .append(",\"artworkUrl\":\"").append(escaparJson(capa)).append('"')
              .append(",\"streamUrl\":\"resolve:").append(escaparJson(chaveResolve)).append('"')
              .append(",\"playbackType\":\"youtube-resolve\"")
              .append(",\"fullOnly\":true")
              .append(",\"source\":\"deezer\"")
              .append(",\"sourceLabel\":\"Deezer · resolver ao tocar\"")
              .append(",\"externalUrl\":\"").append(escaparJson(link.isEmpty() ? ("https://www.deezer.com/track/" + tid) : link)).append('"')
              .append(",\"position\":").append(pos);
            if (!isrc.isEmpty()) sb.append(",\"isrc\":\"").append(escaparJson(isrc)).append('"');
            if (preview.startsWith("https://")) sb.append(",\"previewUrl\":\"").append(escaparJson(preview)).append('"');
            sb.append('}');
            out.add(sb.toString());
        }
    }

    void tratarColecaoSpotify(String tipo, String cru, Map<String, String> cab, OutputStream saida) throws IOException {
        if (!"artists".equals(tipo) && !"albums".equals(tipo) && !"playlists".equals(tipo)) {
            jsonErro(saida, 400, "Tipo de colecao invalido: " + tipo);
            return;
        }
        String idPuro = cru.contains(":") ? cru.substring(cru.lastIndexOf(':') + 1).trim() : "";
        if (!PAT_SP_PLAYLIST_ID.matcher(idPuro).matches()) {
            jsonErro(saida, 400, "Identificador Spotify invalido: " + cru);
            return;
        }
        String token = extrairBearerToken(cab.get("authorization"));
        if (token == null || token.isEmpty()) {
            token = spObterTokenValido(cab.get("cookie"));
        }

        // Caminho autenticado Spotify Web API (quando conectado via OAuth)
        if (token != null && !token.isEmpty()) {
            String base = spApiBaseUrl;
            if ("artists".equals(tipo)) {
                SpHttpResp rArt = spHttpGet(base + "/v1/artists/" + idPuro, token);
                if (rArt.codigo != 200 || !rArt.corpo.trim().startsWith("{")) {
                    jsonErroNoStore(saida, rArt.codigo == 404 ? 404 : 502, "O Spotify nao devolveu este artista.");
                    return;
                }
                SpHttpResp rTop = spHttpGet(base + "/v1/artists/" + idPuro + "/top-tracks?market=BR", token);
                SpHttpResp rAlb = spHttpGet(base + "/v1/artists/" + idPuro + "/albums?include_groups=album,single&market=BR&limit=24", token);
                SpHttpResp rRel = spHttpGet(base + "/v1/artists/" + idPuro + "/related-artists", token);

                String colJson = spMapearArtistaColecao(rArt.corpo);
                java.util.List<String> faixas = new java.util.ArrayList<>();
                if (rTop.codigo == 200) {
                    for (String t : dividirObjetosJson(blocoArrayJson(rTop.corpo, "tracks"))) {
                        faixas.add(spMapearTrackDireto(t, "", faixas.size()));
                    }
                }
                java.util.List<String> albuns = new java.util.ArrayList<>();
                if (rAlb.codigo == 200) {
                    for (String a : dividirObjetosJson(blocoArrayJson(rAlb.corpo, "items"))) {
                        String mapped = spMapearAlbumColecao(a);
                        if (mapped != null) albuns.add(mapped);
                    }
                }
                java.util.List<String> rels = new java.util.ArrayList<>();
                if (rRel.codigo == 200) {
                    for (String r : dividirObjetosJson(blocoArrayJson(rRel.corpo, "artists"))) {
                        if (rels.size() >= 8) break;
                        String mapped = spMapearArtistaColecao(r);
                        if (mapped != null) rels.add(mapped);
                    }
                }
                jsonNoStore(saida, "{\"provider\":\"Spotify\",\"collection\":" + colJson
                        + ",\"tracks\":[" + String.join(",", faixas) + "]"
                        + ",\"albums\":[" + String.join(",", albuns) + "]"
                        + ",\"related\":[" + String.join(",", rels) + "]}");
                return;
            }
            if ("albums".equals(tipo)) {
                SpHttpResp rAlb = spHttpGet(base + "/v1/albums/" + idPuro, token);
                if (rAlb.codigo != 200 || !rAlb.corpo.trim().startsWith("{")) {
                    jsonErroNoStore(saida, rAlb.codigo == 404 ? 404 : 502, "O Spotify nao devolveu este album.");
                    return;
                }
                String capaAlb = spMaiorImagem(blocoArrayJson(rAlb.corpo, "images"));
                String trObj = subObjetoJson(rAlb.corpo, "tracks");
                java.util.List<String> faixas = new java.util.ArrayList<>();
                for (String t : dividirObjetosJson(blocoArrayJson(trObj, "items"))) {
                    faixas.add(spMapearTrackDireto(t, capaAlb, faixas.size()));
                }
                jsonNoStore(saida, "{\"provider\":\"Spotify\",\"collection\":" + spMapearAlbumColecao(rAlb.corpo)
                        + ",\"tracks\":[" + String.join(",", faixas) + "]}");
                return;
            }
            if ("playlists".equals(tipo)) {
                SpImportResultado res = importarPlaylistSpotifyAutenticado(idPuro, token);
                if (res.sucesso) {
                    String nome = campoTextoNivelTopo(res.json, "name");
                    String tracksRaw = blocoArrayJson(res.json, "tracks");
                    String col = "{\"id\":\"spotify:playlist:" + escaparJson(idPuro)
                            + "\",\"remoteId\":\"" + escaparJson(idPuro)
                            + "\",\"type\":\"playlists\",\"name\":\"" + escaparJson(nome.isEmpty() ? "Playlist Spotify" : nome)
                            + "\",\"creator\":\"Spotify\",\"tags\":[],\"tone\":\"#1ed760\",\"artworkUrl\":\"\""
                            + ",\"externalUrl\":\"https://open.spotify.com/playlist/" + escaparJson(idPuro)
                            + "\",\"source\":\"spotify\",\"sourceLabel\":\"Spotify\"}";
                    jsonNoStore(saida, "{\"provider\":\"Spotify\",\"collection\":" + col
                            + ",\"tracks\":[" + tracksRaw + "]}");
                    return;
                }
            }
        }

        // Fallback zero-login para playlists, albuns e artistas do Spotify (Pathfinder -> Embed)
        if ("playlists".equals(tipo) || "albums".equals(tipo) || "artists".equals(tipo)) {
            String resp = null;
            String singular = "playlists".equals(tipo) ? "playlist" : ("albums".equals(tipo) ? "album" : "artist");
            try {
                if ("playlists".equals(tipo)) resp = SpotifyPlaylistInteira.ler(idPuro);
                else if ("albums".equals(tipo)) resp = SpotifyPlaylistInteira.lerAlbum(idPuro);
            } catch (Throwable ignored) { }
            if (resp == null) resp = PlaylistImportador.doEntidadeSpotify(singular, idPuro);
            if (resp != null && resp.trim().startsWith("{")) {
                String nome = campoTextoNivelTopo(resp, "name");
                String criador = campoTextoNivelTopo(resp, "creator");
                String capaCol = campoTextoNivelTopo(resp, "artworkUrl");
                String tracksRaw = blocoArrayJson(resp, "tracks");
                java.util.List<String> enriquecidas = new java.util.ArrayList<>();
                for (String t : dividirObjetosJson(tracksRaw)) {
                    if (!t.contains("\"playbackType\"")) {
                        String idT = campoTextoNivelTopo(t, "id");
                        String chave = idT.startsWith("spotify:") ? idT.substring(8) : idT;
                        int fim = t.lastIndexOf('}');
                        if (fim > 0) {
                            t = t.substring(0, fim)
                                    + ",\"streamUrl\":\"resolve:" + escaparJson(chave)
                                    + "\",\"playbackType\":\"youtube-resolve\",\"fullOnly\":true"
                                    + ",\"source\":\"spotify\",\"sourceLabel\":\"Spotify\"}";
                        }
                    }
                    enriquecidas.add(t);
                }
                String tituloPadrao = "albums".equals(tipo) ? "\u00c1lbum Spotify" : ("artists".equals(tipo) ? "Artista Spotify" : "Playlist Spotify");
                String col = "{\"id\":\"spotify:" + singular + ":" + escaparJson(idPuro)
                        + "\",\"remoteId\":\"" + escaparJson(idPuro)
                        + "\",\"type\":\"" + tipo + "\",\"name\":\"" + escaparJson(nome.isEmpty() ? tituloPadrao : nome)
                        + "\",\"creator\":\"" + escaparJson(criador.isEmpty() ? "Spotify" : criador)
                        + "\",\"tags\":[\"Spotify\"],\"tone\":\"#1ed760\",\"artworkUrl\":\"" + escaparJson(capaCol) + "\""
                        + ",\"externalUrl\":\"https://open.spotify.com/" + singular + "/" + escaparJson(idPuro)
                        + "\",\"source\":\"spotify\",\"sourceLabel\":\"Spotify\"}";
                json(saida, "{\"provider\":\"Spotify\",\"collection\":" + col
                        + ",\"tracks\":[" + String.join(",", enriquecidas) + "]}");
                return;
            }
        }

        jsonErroNoStore(saida, 401, "Conecte sua conta Spotify para abrir esta colecao.");
    }

    private static String spMapearArtistaColecao(String obj) {
        String id = campoTextoNivelTopo(obj, "id").trim();
        String nome = campoTextoNivelTopo(obj, "name").trim();
        if (id.isEmpty() || nome.isEmpty()) return null;
        String capa = spMaiorImagem(blocoArrayJson(obj, "images"));
        String folObj = subObjetoJson(obj, "followers");
        int fas = folObj.isEmpty() ? 0 : Math.max(0, parseNumeroNivelTopoInt(folObj, "total"));
        int pop = Math.max(0, parseNumeroNivelTopoInt(obj, "popularity"));
        return "{\"id\":\"spotify:artist:" + escaparJson(id) + "\",\"remoteId\":\"spotify:" + escaparJson(id)
                + "\",\"type\":\"artists\",\"name\":\"" + escaparJson(nome)
                + "\",\"creator\":\"" + (fas > 0 ? escaparJson(String.format("%,d", fas) + " seguidores") : "Spotify")
                + "\",\"tags\":[\"Spotify\"],\"tone\":\"#1ed760\",\"artworkUrl\":\"" + escaparJson(capa)
                + "\",\"externalUrl\":\"https://open.spotify.com/artist/" + escaparJson(id)
                + "\",\"source\":\"spotify\",\"sourceLabel\":\"Spotify\",\"popularity\":" + pop + "}";
    }

    private static String spMapearAlbumColecao(String obj) {
        String id = campoTextoNivelTopo(obj, "id").trim();
        String nome = campoTextoNivelTopo(obj, "name").trim();
        if (id.isEmpty() || nome.isEmpty()) return null;
        String capa = spMaiorImagem(blocoArrayJson(obj, "images"));
        String data = campoTextoNivelTopo(obj, "release_date").trim();
        String art = "Spotify";
        java.util.List<String> arts = dividirObjetosJson(blocoArrayJson(obj, "artists"));
        if (!arts.isEmpty()) {
            String n = campoTextoNivelTopo(arts.get(0), "name").trim();
            if (!n.isEmpty()) art = n;
        }
        return "{\"id\":\"spotify:album:" + escaparJson(id) + "\",\"remoteId\":\"spotify:" + escaparJson(id)
                + "\",\"type\":\"albums\",\"name\":\"" + escaparJson(nome)
                + "\",\"creator\":\"" + escaparJson(art)
                + "\",\"tags\":[" + (data.isEmpty() ? "" : ("\"" + escaparJson(data) + "\""))
                + "],\"tone\":\"#1ed760\",\"artworkUrl\":\"" + escaparJson(capa)
                + "\",\"externalUrl\":\"https://open.spotify.com/album/" + escaparJson(id)
                + "\",\"durationSeconds\":0,\"source\":\"spotify\",\"sourceLabel\":\"Spotify\"}";
    }

    private static String spMapearTrackDireto(String trackObj, String capaFallback, int position) {
        String remoteId = campoTextoNivelTopo(trackObj, "id").trim();
        String name = campoTextoNivelTopo(trackObj, "name").trim();
        java.util.List<String> artistas = new java.util.ArrayList<>();
        for (String artObj : dividirObjetosJson(blocoArrayJson(trackObj, "artists"))) {
            String nm = campoTextoNivelTopo(artObj, "name").trim();
            if (!nm.isEmpty()) artistas.add(nm);
        }
        String creator = artistas.isEmpty() ? "" : artistas.get(0);
        long durMs = parseNumeroNivelTopoLong(trackObj, "duration_ms");
        long durSec = durMs > 0 ? (durMs / 1000L) : 0L;
        String albumObj = subObjetoJson(trackObj, "album");
        String image = albumObj.isEmpty() ? "" : spMaiorImagem(blocoArrayJson(albumObj, "images"));
        if (image.isEmpty() && capaFallback != null) image = capaFallback;
        String extIds = subObjetoJson(trackObj, "external_ids");
        String isrc = extIds.isEmpty() ? "" : campoTextoNivelTopo(extIds, "isrc").trim();
        String chaveResolve = !isrc.isEmpty() ? isrc : (!remoteId.isEmpty() ? remoteId : String.valueOf(position));

        StringBuilder sb = new StringBuilder(256);
        sb.append("{\"id\":\"spotify:").append(escaparJson(remoteId.isEmpty() ? String.valueOf(position) : remoteId)).append('"')
          .append(",\"remoteId\":\"spotify:").append(escaparJson(remoteId)).append('"')
          .append(",\"type\":\"tracks\"")
          .append(",\"name\":\"").append(escaparJson(name)).append('"')
          .append(",\"creator\":\"").append(escaparJson(creator)).append('"')
          .append(",\"durationSeconds\":").append(durSec)
          .append(",\"artworkUrl\":\"").append(escaparJson(image)).append('"')
          .append(",\"streamUrl\":\"resolve:").append(escaparJson(chaveResolve)).append('"')
          .append(",\"playbackType\":\"youtube-resolve\"")
          .append(",\"fullOnly\":true")
          .append(",\"source\":\"spotify\"")
          .append(",\"sourceLabel\":\"Spotify\"")
          .append(",\"externalUrl\":\"https://open.spotify.com/track/").append(escaparJson(remoteId)).append('"');
        if (!isrc.isEmpty()) sb.append(",\"isrc\":\"").append(escaparJson(isrc)).append('"');
        sb.append('}');
        return sb.toString();
    }

    /**
     * Valida estritamente se o host e um IP privado RFC1918 (10/8, 172.16/12, 192.168/16)
     * ou loopback (127.0.0.0/8, localhost, ::1). Rejeita qualquer IP publico, link-local
     * (169.254/16 metadata), multicast ou dominio arbitrario.
     */
    static boolean ehIpLanOuLoopbackPermitido(String host) {
        if (host == null) return false;
        String h = host.trim().toLowerCase(Locale.ROOT);
        if (h.isEmpty() || h.contains("\r") || h.contains("\n") || h.contains("@")) return false;
        if (h.startsWith("[") && h.endsWith("]")) {
            h = h.substring(1, h.length() - 1);
        }
        if ("localhost".equals(h) || "::1".equals(h)) return true;
        String[] partes = h.split("\\.", -1);
        if (partes.length != 4) return false;
        int[] oct = new int[4];
        for (int i = 0; i < 4; i++) {
            String p = partes[i];
            if (p.isEmpty() || p.length() > 3) return false;
            if (p.length() > 1 && p.charAt(0) == '0') return false; // bloqueia octal
            for (int j = 0; j < p.length(); j++) {
                if (!Character.isDigit(p.charAt(j))) return false;
            }
            int v = Integer.parseInt(p);
            if (v < 0 || v > 255) return false;
            oct[i] = v;
        }
        int a = oct[0], b = oct[1];
        if (a == 127) return true;                          // 127.0.0.0/8 loopback
        if (a == 10) return true;                           // 10.0.0.0/8 RFC1918
        if (a == 172 && b >= 16 && b <= 31) return true;    // 172.16.0.0/12 RFC1918
        if (a == 192 && b == 168) return true;              // 192.168.0.0/16 RFC1918
        return false;
    }

    // =========================================================================
    // ONDA 16 — ATUALIZADOR IN-APP ANDROID (OTA ZIP + RELEASE APK)
    // =========================================================================
    private static final String APP_UPDATE_OWNER = "Fernando-Roque-Original";
    private static final String APP_UPDATE_VERSION = "5.2.9";
    private static final String APP_UPDATE_BUILT_AT = "2026-12-21T04:15:00Z";
    private static final long APP_UPDATE_CLOCK_SKEW_MS = 60_000L;
    private static final int APP_UPDATE_MAX_OTA_BYTES = 40 * 1024 * 1024;
    private static final long APP_UPDATE_MAX_APK_BYTES = 200L * 1024L * 1024L;

    private static volatile boolean appUpdDownloading = false;
    private static volatile String appUpdKind = null;
    private static volatile int appUpdPercent = 0;
    private static volatile long appUpdReceived = 0L;
    private static volatile long appUpdTotal = 0L;
    private static volatile String appUpdFileName = null;
    private static volatile String appUpdError = null;

    private String appUpdateRepoSlug() {
        String pkg = contexto != null ? contexto.getPackageName() : "";
        return "com.roquetify.lite".equals(pkg) ? "roquetify-lite-celular" : "roquetify-normal-celular";
    }

    private String appUpdateEdition() {
        String pkg = contexto != null ? contexto.getPackageName() : "";
        return "com.roquetify.lite".equals(pkg) ? "android-lite" : "android-normal";
    }

    private long appUpdateBaseStamp() {
        if (contexto == null) return 0L;
        try {
            android.content.pm.PackageInfo pi = contexto.getPackageManager().getPackageInfo(contexto.getPackageName(), 0);
            return pi.lastUpdateTime;
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    private String appUpdateCurrentVersion() {
        if (contexto == null) return APP_UPDATE_VERSION;
        try {
            android.content.pm.PackageInfo pi = contexto.getPackageManager().getPackageInfo(contexto.getPackageName(), 0);
            if (pi.versionName != null && !pi.versionName.trim().isEmpty()) return pi.versionName.trim();
        } catch (Throwable ignored) { }
        return APP_UPDATE_VERSION;
    }

    private java.io.File appUpdateOtaDir() {
        if (contexto == null) return null;
        return new java.io.File(contexto.getFilesDir(), "ota-web");
    }

    private static boolean ehArquivoOtaWebPermitidoAndroid(String rel) {
        if (rel == null) return false;
        String clean = rel.replace("\\", "/");
        while (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.isEmpty() || clean.contains("..") || clean.indexOf('\0') >= 0) return false;
        if (clean.equals("styles.css")) return false;
        String[] segs = clean.split("/");
        for (String s : segs) {
            if (s.isEmpty() || s.startsWith(".")) return false;
        }
        if (clean.equals("index.html") || clean.equals("mobile.css")
                || clean.equals("sw.js") || clean.equals("manifest.webmanifest")) return true;
        if (clean.matches("^src/[A-Za-z0-9_/-]+\\.(?:m?js|css)$")) return true;
        if (clean.matches("^icons/(?:phosphor/)?[A-Za-z0-9_-]+\\.(?:png|svg|ico|woff2)$")) return true;
        return clean.matches("^presets/[A-Za-z0-9_-]+\\.json$");
    }

    private static void apagarRecursivoAndroid(java.io.File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            java.io.File[] kids = f.listFiles();
            if (kids != null) {
                for (java.io.File k : kids) apagarRecursivoAndroid(k);
            }
        }
        try { f.delete(); } catch (Throwable ignored) { }
    }

    private org.json.JSONObject lerOtaMetaAndroid() {
        java.io.File dir = appUpdateOtaDir();
        if (dir == null) return null;
        java.io.File metaFile = new java.io.File(dir, "ota-meta.json");
        if (!metaFile.isFile()) return null;
        try (InputStream in = new java.io.FileInputStream(metaFile)) {
            org.json.JSONObject meta = new org.json.JSONObject(new String(lerTudo(in), StandardCharsets.UTF_8));
            String baseVer = meta.optString("baseVersion", "");
            long baseStamp = meta.optLong("baseStamp", 0L);
            long curStamp = appUpdateBaseStamp();
            if (!appUpdateCurrentVersion().equals(baseVer) || (curStamp > 0L && baseStamp > 0L && baseStamp != curStamp)) {
                apagarRecursivoAndroid(dir);
                return null;
            }
            return meta;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private java.io.File obterArquivoOtaAndroid(String relativo) {
        if (!ehArquivoOtaWebPermitidoAndroid(relativo)) return null;
        org.json.JSONObject meta = lerOtaMetaAndroid();
        if (meta == null) return null;
        java.io.File dir = appUpdateOtaDir();
        if (dir == null) return null;
        try {
            String baseCanon = dir.getCanonicalPath();
            java.io.File alvo = new java.io.File(dir, relativo);
            String alvoCanon = alvo.getCanonicalPath();
            if (!alvoCanon.startsWith(baseCanon + java.io.File.separator)) return null;
            return alvo.isFile() ? alvo : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static int compararSemverAndroid(String a, String b) {
        int[] pa = parseSemverAndroid(a);
        int[] pb = parseSemverAndroid(b);
        for (int i = 0; i < 3; i++) {
            if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
        }
        return 0;
    }

    private static int[] parseSemverAndroid(String v) {
        int[] out = new int[] { 0, 0, 0 };
        if (v == null) return out;
        String clean = v.trim();
        if (clean.startsWith("v") || clean.startsWith("V")) clean = clean.substring(1);
        int dash = clean.indexOf('-');
        if (dash >= 0) clean = clean.substring(0, dash);
        String[] parts = clean.split("\\.");
        for (int i = 0; i < Math.min(3, parts.length); i++) {
            try { out[i] = Integer.parseInt(parts[i].replaceAll("[^0-9]", "")); } catch (Throwable ignored) { }
        }
        return out;
    }

    private static long parseIsoDateMsAndroid(String iso) {
        if (iso == null || iso.trim().isEmpty()) return 0L;
        String s = iso.trim();
        String[] fmts = { "yyyy-MM-dd'T'HH:mm:ss'Z'", "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'" };
        for (String fmt : fmts) {
            try {
                java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat(fmt, Locale.US);
                sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                java.util.Date d = sdf.parse(s);
                if (d != null) return d.getTime();
            } catch (Throwable ignored) { }
        }
        return 0L;
    }

    private static boolean ehUrlGithubAtualizacaoPermitida(String rawUrl, String repoSlug) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            java.net.URI u = new java.net.URI(rawUrl.trim());
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getUserInfo() != null) return false;
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
            String path = u.getPath() == null ? "" : u.getPath().toLowerCase(Locale.ROOT);
            String owner = APP_UPDATE_OWNER.toLowerCase(Locale.ROOT);
            String repo = repoSlug.toLowerCase(Locale.ROOT);
            if (host.equals("api.github.com")) return path.startsWith("/repos/" + owner + "/" + repo + "/");
            if (host.equals("github.com") || host.equals("codeload.github.com") || host.equals("raw.githubusercontent.com")) {
                return path.startsWith("/" + owner + "/" + repo + "/");
            }
            return host.equals("objects.githubusercontent.com")
                    || host.equals("objects-origin.githubusercontent.com")
                    || host.equals("release-assets.githubusercontent.com")
                    || host.equals("github-releases.githubusercontent.com")
                    || host.matches("^github-production-release-asset-[a-z0-9-]+\\.s3\\.amazonaws\\.com$");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static HttpURLConnection abrirConexaoGithubSegura(String initialUrl, String repoSlug, String accept, int readTimeoutMs) throws IOException {
        String current = initialUrl;
        for (int hops = 0; hops < 6; hops++) {
            if (!ehUrlGithubAtualizacaoPermitida(current, repoSlug)) {
                throw new IOException("URL de atualizacao bloqueada por politica de origem GitHub.");
            }
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setRequestMethod("GET");
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(readTimeoutMs);
            c.setRequestProperty("User-Agent", "RoquetifyUpdater/" + APP_UPDATE_VERSION);
            if (accept != null && !accept.isEmpty()) c.setRequestProperty("Accept", accept);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.trim().isEmpty()) throw new IOException("Redirecionamento sem destino.");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return c;
        }
        throw new IOException("Muitos redirecionamentos ao baixar atualizacao.");
    }

    private org.json.JSONObject buscarReleaseAndroid(String repoSlug) {
        HttpURLConnection c = null;
        try {
            c = abrirConexaoGithubSegura(
                    "https://api.github.com/repos/" + APP_UPDATE_OWNER + "/" + repoSlug + "/releases/latest",
                    repoSlug, "application/vnd.github+json", 10000);
            if (c.getResponseCode() != 200) return null;
            String txt = new String(lerTudo(c.getInputStream()), StandardCharsets.UTF_8);
            org.json.JSONObject data = new org.json.JSONObject(txt);
            String tag = data.optString("tag_name", "").trim();
            if (tag.isEmpty()) return null;
            String ver = tag.startsWith("v") || tag.startsWith("V") ? tag.substring(1) : tag;
            org.json.JSONArray assets = data.optJSONArray("assets");
            String assetName = null;
            String downloadUrl = null;
            long assetSize = 0L;
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    org.json.JSONObject a = assets.optJSONObject(i);
                    if (a == null) continue;
                    String nm = a.optString("name", "");
                    String dl = a.optString("browser_download_url", "");
                    if (nm.toLowerCase(Locale.ROOT).endsWith(".apk") && ehUrlGithubAtualizacaoPermitida(dl, repoSlug)) {
                        assetName = nm;
                        downloadUrl = dl;
                        assetSize = a.optLong("size", 0L);
                        break;
                    }
                }
            }
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("tag", tag);
            out.put("version", ver);
            out.put("name", data.optString("name", tag));
            out.put("notes", data.optString("body", "").trim());
            out.put("publishedAt", data.optString("published_at", ""));
            out.put("htmlUrl", data.optString("html_url", "https://github.com/" + APP_UPDATE_OWNER + "/" + repoSlug + "/releases"));
            out.put("assetName", assetName != null ? assetName : org.json.JSONObject.NULL);
            out.put("assetSize", assetSize);
            out.put("downloadUrl", downloadUrl != null ? downloadUrl : org.json.JSONObject.NULL);
            return out;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private org.json.JSONObject buscarCommitMainAndroid(String repoSlug) throws IOException {
        HttpURLConnection c = null;
        try {
            c = abrirConexaoGithubSegura(
                    "https://api.github.com/repos/" + APP_UPDATE_OWNER + "/" + repoSlug + "/commits/main",
                    repoSlug, "application/vnd.github+json", 10000);
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("GitHub respondeu HTTP " + code);
            String txt = new String(lerTudo(c.getInputStream()), StandardCharsets.UTF_8);
            org.json.JSONObject data = new org.json.JSONObject(txt);
            String sha = data.optString("sha", "").trim();
            if (!sha.matches("^[a-fA-F0-9]{7,40}$")) throw new IOException("SHA de commit invalido.");
            org.json.JSONObject commitObj = data.optJSONObject("commit");
            org.json.JSONObject committer = commitObj != null ? commitObj.optJSONObject("committer") : null;
            String date = committer != null ? committer.optString("date", "").trim() : "";
            String rawMsg = commitObj != null ? commitObj.optString("message", "") : "";
            String firstLine = rawMsg.split("\\r?\\n")[0].trim();
            if (firstLine.length() > 180) firstLine = firstLine.substring(0, 180);
            org.json.JSONObject out = new org.json.JSONObject();
            out.put("sha", sha);
            out.put("shortSha", sha.substring(0, 7));
            out.put("date", date);
            out.put("message", firstLine);
            out.put("htmlUrl", data.optString("html_url", "https://github.com/" + APP_UPDATE_OWNER + "/" + repoSlug + "/commits/main"));
            return out;
        } catch (org.json.JSONException je) {
            throw new IOException("JSON invalido do GitHub.");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    void tratarAppUpdateCheck(OutputStream saida) throws IOException {
        String repo = appUpdateRepoSlug();
        String curVer = appUpdateCurrentVersion();
        org.json.JSONObject otaMeta = lerOtaMetaAndroid();
        org.json.JSONObject release = buscarReleaseAndroid(repo);
        org.json.JSONObject latestCommit = null;
        try {
            latestCommit = buscarCommitMainAndroid(repo);
        } catch (Throwable ignored) { }

        if (release == null && latestCommit == null) {
            jsonErroNoStore(saida, 502, "Nao foi possivel consultar o GitHub para verificar atualizacoes. Verifique sua internet.");
            return;
        }

        boolean hasBinaryUpdate = release != null
                && !release.isNull("downloadUrl")
                && compararSemverAndroid(release.optString("version", ""), curVer) > 0;

        long builtMs = parseIsoDateMsAndroid(APP_UPDATE_BUILT_AT);
        long remoteMs = latestCommit != null ? parseIsoDateMsAndroid(latestCommit.optString("date", "")) : 0L;
        boolean hasOtaUpdate = false;
        if (latestCommit != null && !latestCommit.optString("sha", "").isEmpty()) {
            String remoteSha = latestCommit.optString("sha", "");
            if (otaMeta != null && !otaMeta.optString("commitSha", "").isEmpty()) {
                hasOtaUpdate = !remoteSha.equals(otaMeta.optString("commitSha", ""));
            } else if (remoteMs > 0L && builtMs > 0L) {
                hasOtaUpdate = remoteMs > (builtMs + APP_UPDATE_CLOCK_SKEW_MS);
            }
        }

        org.json.JSONObject out = new org.json.JSONObject();
        try {
            out.put("ok", true);
            out.put("edition", appUpdateEdition());
            out.put("repo", APP_UPDATE_OWNER + "/" + repo);
            out.put("currentVersion", curVer);
            out.put("builtAt", APP_UPDATE_BUILT_AT);
            out.put("otaApplied", otaMeta != null);
            String activeSha = otaMeta != null ? otaMeta.optString("commitSha", "") : "";
            out.put("activeCommit", activeSha.length() >= 7 ? activeSha.substring(0, 7) : org.json.JSONObject.NULL);
            out.put("activeCommitMessage", otaMeta != null && !otaMeta.optString("commitMessage", "").isEmpty()
                    ? otaMeta.optString("commitMessage") : org.json.JSONObject.NULL);
            out.put("updateAvailable", hasBinaryUpdate || hasOtaUpdate);
            out.put("hasBinaryUpdate", hasBinaryUpdate);
            out.put("hasOtaUpdate", hasOtaUpdate);
            out.put("release", release != null ? release : org.json.JSONObject.NULL);
            out.put("latestCommit", latestCommit != null ? latestCommit : org.json.JSONObject.NULL);
        } catch (Throwable ignored) { }
        jsonNoStore(saida, out.toString());
    }

    void tratarAppUpdateStatus(OutputStream saida) throws IOException {
        org.json.JSONObject otaMeta = lerOtaMetaAndroid();
        org.json.JSONObject out = new org.json.JSONObject();
        try {
            out.put("ok", true);
            out.put("edition", appUpdateEdition());
            out.put("currentVersion", appUpdateCurrentVersion());
            out.put("otaApplied", otaMeta != null);
            String activeSha = otaMeta != null ? otaMeta.optString("commitSha", "") : "";
            out.put("activeCommit", activeSha.length() >= 7 ? activeSha.substring(0, 7) : org.json.JSONObject.NULL);
            out.put("downloading", appUpdDownloading);
            out.put("kind", appUpdKind != null ? appUpdKind : org.json.JSONObject.NULL);
            out.put("percent", appUpdPercent);
            out.put("receivedBytes", appUpdReceived);
            out.put("totalBytes", appUpdTotal);
            out.put("fileName", appUpdFileName != null ? appUpdFileName : org.json.JSONObject.NULL);
            out.put("error", appUpdError != null ? appUpdError : org.json.JSONObject.NULL);
        } catch (Throwable ignored) { }
        jsonNoStore(saida, out.toString());
    }

    void tratarAppUpdateResetOta(OutputStream saida) throws IOException {
        apagarRecursivoAndroid(appUpdateOtaDir());
        jsonNoStore(saida, "{\"ok\":true,\"otaApplied\":false}");
    }

    void tratarAppUpdateApplyOta(OutputStream saida) throws IOException {
        if (contexto == null) {
            jsonErroNoStore(saida, 500, "Contexto Android indisponivel para OTA.");
            return;
        }
        if (appUpdDownloading) {
            jsonErroNoStore(saida, 409, "Ja existe uma atualizacao em andamento.");
            return;
        }
        appUpdDownloading = true;
        appUpdKind = "ota";
        appUpdPercent = 5;
        appUpdReceived = 0L;
        appUpdTotal = 0L;
        appUpdFileName = "main.zip";
        appUpdError = null;

        String repo = appUpdateRepoSlug();
        java.io.File otaDir = appUpdateOtaDir();
        java.io.File staging = new java.io.File(contexto.getFilesDir(), "ota-web.tmp-" + System.currentTimeMillis());
        HttpURLConnection c = null;
        try {
            org.json.JSONObject commit = buscarCommitMainAndroid(repo);
            String zipUrl = "https://codeload.github.com/" + APP_UPDATE_OWNER + "/" + repo + "/zip/refs/heads/main";
            c = abrirConexaoGithubSegura(zipUrl, repo, "application/zip, application/octet-stream", 60000);
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("Falha ao baixar pacote de atualizacao (HTTP " + code + ").");
            long totalLen = c.getContentLengthLong();
            appUpdTotal = totalLen > 0L ? totalLen : 0L;

            ByteArrayOutputStream zipBuf = new ByteArrayOutputStream(256 * 1024);
            byte[] buf = new byte[16384];
            long received = 0L;
            try (InputStream in = c.getInputStream()) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    received += n;
                    if (received > APP_UPDATE_MAX_OTA_BYTES) throw new IOException("Pacote OTA excedeu limite de 40 MB.");
                    zipBuf.write(buf, 0, n);
                    appUpdReceived = received;
                    appUpdPercent = appUpdTotal > 0L ? (int) Math.min(85L, (received * 85L) / appUpdTotal) : 50;
                }
            }

            staging.mkdirs();
            String stagingCanon = staging.getCanonicalPath();
            int filesUpdated = 0;
            try (java.util.zip.ZipInputStream zin = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(zipBuf.toByteArray()))) {
                java.util.zip.ZipEntry ent;
                while ((ent = zin.getNextEntry()) != null) {
                    if (ent.isDirectory()) continue;
                    String rawName = ent.getName().replace("\\", "/");
                    int sl = rawName.indexOf('/');
                    String rel = sl >= 0 ? rawName.substring(sl + 1) : rawName;
                    if (!ehArquivoOtaWebPermitidoAndroid(rel)) continue;
                    java.io.File dest = new java.io.File(staging, rel);
                    String destCanon = dest.getCanonicalPath();
                    if (!destCanon.startsWith(stagingCanon + java.io.File.separator)) continue;
                    if (dest.getParentFile() != null) dest.getParentFile().mkdirs();
                    try (java.io.FileOutputStream fos = new java.io.FileOutputStream(dest)) {
                        int r;
                        while ((r = zin.read(buf)) > 0) fos.write(buf, 0, r);
                    }
                    filesUpdated++;
                }
            }

            java.io.File idx = new java.io.File(staging, "index.html");
            java.io.File appJs = new java.io.File(staging, "src/app.js");
            if (!idx.isFile() || idx.length() < 1000L || !appJs.isFile() || appJs.length() < 1000L) {
                throw new IOException("Pacote OTA incompleto ou corrompido.");
            }

            org.json.JSONObject meta = new org.json.JSONObject();
            meta.put("baseVersion", appUpdateCurrentVersion());
            meta.put("baseStamp", appUpdateBaseStamp());
            meta.put("commitSha", commit.optString("sha", ""));
            meta.put("commitDate", commit.optString("date", ""));
            meta.put("commitMessage", commit.optString("message", ""));
            meta.put("filesUpdated", filesUpdated);
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(new java.io.File(staging, "ota-meta.json"))) {
                fos.write(meta.toString().getBytes(StandardCharsets.UTF_8));
            }

            apagarRecursivoAndroid(otaDir);
            if (!staging.renameTo(otaDir)) {
                throw new IOException("Nao foi possivel ativar a pasta OTA.");
            }
            appUpdPercent = 100;
            appUpdDownloading = false;

            org.json.JSONObject out = new org.json.JSONObject();
            out.put("ok", true);
            out.put("appliedCommit", commit.optString("shortSha", ""));
            out.put("commitSha", commit.optString("sha", ""));
            out.put("message", commit.optString("message", ""));
            out.put("filesUpdated", filesUpdated);
            jsonNoStore(saida, out.toString());
        } catch (Throwable t) {
            apagarRecursivoAndroid(staging);
            appUpdDownloading = false;
            appUpdError = t.getMessage() == null ? "Falha ao aplicar atualizacao." : t.getMessage();
            jsonErroNoStore(saida, 502, appUpdError);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    void tratarAppUpdateDownloadBinary(OutputStream saida) throws IOException {
        if (contexto == null) {
            jsonErroNoStore(saida, 500, "Contexto Android indisponivel.");
            return;
        }
        if (appUpdDownloading) {
            jsonErroNoStore(saida, 409, "Ja existe um download de atualizacao em andamento.");
            return;
        }
        appUpdDownloading = true;
        appUpdKind = "binary";
        appUpdPercent = 0;
        appUpdReceived = 0L;
        appUpdTotal = 0L;
        appUpdFileName = AtualizacaoApkProvider.NOME_APK;
        appUpdError = null;

        String repo = appUpdateRepoSlug();
        HttpURLConnection c = null;
        java.io.File apkTmp = null;
        try {
            org.json.JSONObject release = buscarReleaseAndroid(repo);
            if (release == null || release.isNull("downloadUrl")) {
                appUpdDownloading = false;
                jsonErroNoStore(saida, 404, "Nenhum APK publicado nas Releases do GitHub ainda. Use 'Atualizar agora pelo app'.");
                return;
            }
            String dlUrl = release.optString("downloadUrl", "");
            long expectedSize = release.optLong("assetSize", 0L);
            c = abrirConexaoGithubSegura(dlUrl, repo, "application/octet-stream", 120000);
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("Falha ao baixar APK do GitHub (HTTP " + code + ").");
            long totalLen = c.getContentLengthLong();
            appUpdTotal = totalLen > 0L ? totalLen : expectedSize;

            java.io.File dest = AtualizacaoApkProvider.arquivoApkAtualizacao(contexto);
            if (dest.getParentFile() != null) dest.getParentFile().mkdirs();
            apkTmp = new java.io.File(dest.getParentFile(), "Roquetify-Update.apk.tmp");
            byte[] buf = new byte[32768];
            byte[] head = new byte[4];
            int headRead = 0;
            long received = 0L;
            try (InputStream in = c.getInputStream(); java.io.FileOutputStream fos = new java.io.FileOutputStream(apkTmp)) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (headRead < 4) {
                        int take = Math.min(4 - headRead, n);
                        System.arraycopy(buf, 0, head, headRead, take);
                        headRead += take;
                    }
                    received += n;
                    if (received > APP_UPDATE_MAX_APK_BYTES) throw new IOException("APK excedeu limite de seguranca.");
                    fos.write(buf, 0, n);
                    appUpdReceived = received;
                    appUpdPercent = appUpdTotal > 0L ? (int) Math.min(99L, (received * 100L) / appUpdTotal) : 50;
                }
            }
            if (received < 512L * 1024L || headRead < 4 || head[0] != 0x50 || head[1] != 0x4b) {
                throw new IOException("Arquivo APK baixado esta corrompido ou incompleto.");
            }
            if (dest.exists()) dest.delete();
            if (!apkTmp.renameTo(dest)) throw new IOException("Nao foi possivel salvar o APK baixado.");
            apkTmp = null;
            appUpdPercent = 100;
            appUpdDownloading = false;

            org.json.JSONObject out = new org.json.JSONObject();
            out.put("ok", true);
            out.put("fileName", release.optString("assetName", AtualizacaoApkProvider.NOME_APK));
            out.put("version", release.optString("version", ""));
            out.put("bytes", received);
            jsonNoStore(saida, out.toString());
        } catch (Throwable t) {
            if (apkTmp != null && apkTmp.exists()) apkTmp.delete();
            appUpdDownloading = false;
            appUpdError = t.getMessage() == null ? "Falha ao baixar APK." : t.getMessage();
            jsonErroNoStore(saida, 502, appUpdError);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // =========================================================================
    // ONDA 15 — SINCRONIZACAO LAN BIDIRECIONAL PC <-> CELULAR (PARIDADE lan-sync.mjs)
    // =========================================================================
    private static final long LAN_SYNC_MAX_TTL_MS = 5L * 60L * 1000L;
    private static final int LAN_SYNC_MAX_BODY_BYTES = 5 * 1024 * 1024;
    private static final int LAN_SYNC_MAX_FAILED_PIN = 12;
    private static final java.util.regex.Pattern LAN_SYNC_SENSITIVE_KEY = java.util.regex.Pattern.compile(
            "^(?:accessToken|refreshToken|clientSecret|apiKey|authorization|cookie|sessionKey|token|password|secret)$",
            java.util.regex.Pattern.CASE_INSENSITIVE);

    private static final int[] QR_GF_EXP = new int[512];
    private static final int[] QR_GF_LOG = new int[256];
    static {
        int x = 1;
        for (int i = 0; i < 255; i++) {
            QR_GF_EXP[i] = x;
            QR_GF_LOG[x] = i;
            x <<= 1;
            if ((x & 0x100) != 0) x ^= 0x11d;
        }
        for (int i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255];
    }

    private static final int[][] QR_VERSIONS_L = {
            null,
            { 1, 21, 19, 7, 1 },
            { 2, 25, 34, 10, 1, 6, 18 },
            { 3, 29, 55, 15, 1, 6, 22 },
            { 4, 33, 80, 20, 1, 6, 26 },
            { 5, 37, 108, 26, 1, 6, 30 },
            { 6, 41, 136, 18, 2, 6, 34 }
    };

    private static int qrGfMul(int a, int b) {
        if (a == 0 || b == 0) return 0;
        return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
    }

    private static int[] qrRsGenPoly(int ecCount) {
        int[] poly = new int[] { 1 };
        for (int i = 0; i < ecCount; i++) {
            int[] next = new int[poly.length + 1];
            int factor = QR_GF_EXP[i];
            for (int j = 0; j < poly.length; j++) {
                next[j] ^= poly[j];
                next[j + 1] ^= qrGfMul(poly[j], factor);
            }
            poly = next;
        }
        return poly;
    }

    private static int[] qrRsComputeEc(int[] dataBytes, int offset, int len, int ecCount) {
        int[] gen = qrRsGenPoly(ecCount);
        int[] rem = new int[ecCount];
        for (int i = 0; i < len; i++) {
            int factor = (dataBytes[offset + i] & 0xff) ^ rem[0];
            System.arraycopy(rem, 1, rem, 0, ecCount - 1);
            rem[ecCount - 1] = 0;
            if (factor != 0) {
                for (int j = 0; j < ecCount; j++) {
                    rem[j] ^= qrGfMul(gen[j + 1], factor);
                }
            }
        }
        return rem;
    }

    private static int qrFormatInfoBitsL(int maskIndex) {
        int data = (1 << 3) | (maskIndex & 7);
        int rem = data << 10;
        for (int i = 14; i >= 10; i--) {
            if (((rem >>> i) & 1) != 0) rem ^= (0x537 << (i - 10));
        }
        return ((data << 10) | rem) ^ 0x5412;
    }

    private static boolean qrMaskBit(int maskIndex, int r, int c) {
        switch (maskIndex) {
            case 0: return ((r + c) & 1) == 0;
            case 1: return (r & 1) == 0;
            case 2: return (c % 3) == 0;
            case 3: return ((r + c) % 3) == 0;
            case 4: return (((r / 2) + (c / 3)) & 1) == 0;
            case 5: return (((r * c) & 1) + ((r * c) % 3)) == 0;
            case 6: return ((((r * c) & 1) + ((r * c) % 3)) & 1) == 0;
            default: return ((((r + c) & 1) + ((r * c) % 3)) & 1) == 0;
        }
    }

    private static void qrWriteFormatInfo(byte[][] modules, int n, int formatBits) {
        int[] tlCols = { 0, 1, 2, 3, 4, 5, 7, 8 };
        for (int i = 0; i < tlCols.length; i++) modules[8][tlCols[i]] = (byte) ((formatBits >>> (14 - i)) & 1);
        int[] tlRows = { 7, 5, 4, 3, 2, 1, 0 };
        for (int i = 0; i < tlRows.length; i++) modules[tlRows[i]][8] = (byte) ((formatBits >>> (6 - i)) & 1);
        for (int i = 0; i < 7; i++) modules[n - 1 - i][8] = (byte) ((formatBits >>> (14 - i)) & 1);
        for (int i = 0; i < 8; i++) modules[8][n - 8 + i] = (byte) ((formatBits >>> (7 - i)) & 1);
    }

    private static int qrScorePenalty(byte[][] modules, int n) {
        int penalty = 0;
        for (int r = 0; r < n; r++) {
            int runRow = 1;
            int runCol = 1;
            for (int c = 1; c < n; c++) {
                if (modules[r][c] == modules[r][c - 1]) runRow++;
                else {
                    if (runRow >= 5) penalty += 3 + (runRow - 5);
                    runRow = 1;
                }
                if (modules[c][r] == modules[c - 1][r]) runCol++;
                else {
                    if (runCol >= 5) penalty += 3 + (runCol - 5);
                    runCol = 1;
                }
            }
            if (runRow >= 5) penalty += 3 + (runRow - 5);
            if (runCol >= 5) penalty += 3 + (runCol - 5);
        }
        for (int r = 0; r < n - 1; r++) {
            for (int c = 0; c < n - 1; c++) {
                byte v = modules[r][c];
                if (v == modules[r][c + 1] && v == modules[r + 1][c] && v == modules[r + 1][c + 1]) {
                    penalty += 3;
                }
            }
        }
        int dark = 0;
        for (int r = 0; r < n; r++) {
            for (int c = 0; c < n; c++) dark += modules[r][c];
        }
        int pct = (dark * 100) / (n * n);
        penalty += (Math.abs(pct - 50) / 5) * 10;
        return penalty;
    }

    static String gerarQrSvgLan(String texto) {
        byte[] bytes = (texto == null ? "" : texto).getBytes(StandardCharsets.UTF_8);
        if (bytes.length == 0) return "";
        int[] spec = null;
        for (int v = 1; v < QR_VERSIONS_L.length; v++) {
            if (bytes.length <= QR_VERSIONS_L[v][2] - 2) {
                spec = QR_VERSIONS_L[v];
                break;
            }
        }
        if (spec == null) return "";
        int version = spec[0];
        int n = spec[1];
        int dataCodewords = spec[2];
        int ecPerBlock = spec[3];
        int blocks = spec[4];

        int capacityBits = dataCodewords * 8;
        byte[] bits = new byte[capacityBits + 16];
        int bitLen = 0;
        // Mode 0100 (Byte), 8-bit length
        int[] modeAndLen = { 0, 1, 0, 0 };
        for (int b : modeAndLen) bits[bitLen++] = (byte) b;
        for (int i = 7; i >= 0; i--) bits[bitLen++] = (byte) ((bytes.length >>> i) & 1);
        for (byte raw : bytes) {
            int val = raw & 0xff;
            for (int i = 7; i >= 0; i--) bits[bitLen++] = (byte) ((val >>> i) & 1);
        }
        int termLen = Math.min(4, capacityBits - bitLen);
        for (int i = 0; i < termLen; i++) bits[bitLen++] = 0;
        while ((bitLen & 7) != 0) bits[bitLen++] = 0;

        int[] data = new int[dataCodewords];
        int byteIdx = 0;
        for (int i = 0; i < bitLen; i += 8) {
            int val = 0;
            for (int j = 0; j < 8; j++) val = (val << 1) | (bits[i + j] & 1);
            data[byteIdx++] = val;
        }
        int[] padBytes = { 0xec, 0x11 };
        int padPos = 0;
        while (byteIdx < dataCodewords) {
            data[byteIdx++] = padBytes[padPos & 1];
            padPos++;
        }

        int blockSize = dataCodewords / blocks;
        int[][] ecBlocks = new int[blocks][];
        for (int b = 0; b < blocks; b++) {
            ecBlocks[b] = qrRsComputeEc(data, b * blockSize, blockSize, ecPerBlock);
        }
        int[] codewords = new int[dataCodewords + blocks * ecPerBlock];
        int outIdx = 0;
        for (int i = 0; i < blockSize; i++) {
            for (int b = 0; b < blocks; b++) codewords[outIdx++] = data[b * blockSize + i];
        }
        for (int i = 0; i < ecPerBlock; i++) {
            for (int b = 0; b < blocks; b++) codewords[outIdx++] = ecBlocks[b][i];
        }

        byte[][] baseModules = new byte[n][n];
        byte[][] reserved = new byte[n][n];
        int[][] finderPos = { { 0, 0 }, { 0, n - 7 }, { n - 7, 0 } };
        for (int[] fp : finderPos) {
            for (int dr = -1; dr <= 7; dr++) {
                for (int dc = -1; dc <= 7; dc++) {
                    int r = fp[0] + dr;
                    int c = fp[1] + dc;
                    if (r < 0 || r >= n || c < 0 || c >= n) continue;
                    boolean inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                    boolean dark = inOuter && (dr == 0 || dr == 6 || dc == 0 || dc == 6
                            || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
                    baseModules[r][c] = (byte) (dark ? 1 : 0);
                    reserved[r][c] = 1;
                }
            }
        }
        for (int i = 8; i < n - 8; i++) {
            byte dark = (byte) (((i & 1) == 0) ? 1 : 0);
            if (reserved[6][i] == 0) { baseModules[6][i] = dark; reserved[6][i] = 1; }
            if (reserved[i][6] == 0) { baseModules[i][6] = dark; reserved[i][6] = 1; }
        }
        for (int ai = 5; ai < spec.length; ai++) {
            for (int aj = 5; aj < spec.length; aj++) {
                int rCenter = spec[ai];
                int cCenter = spec[aj];
                if (reserved[rCenter][cCenter] != 0) continue;
                for (int dr = -2; dr <= 2; dr++) {
                    for (int dc = -2; dc <= 2; dc++) {
                        int dist = Math.max(Math.abs(dr), Math.abs(dc));
                        baseModules[rCenter + dr][cCenter + dc] = (byte) (dist != 1 ? 1 : 0);
                        reserved[rCenter + dr][cCenter + dc] = 1;
                    }
                }
            }
        }
        baseModules[4 * version + 9][8] = 1;
        reserved[4 * version + 9][8] = 1;
        for (int i = 0; i <= 8; i++) {
            if (i != 6) { reserved[8][i] = 1; reserved[i][8] = 1; }
        }
        for (int i = 0; i < 8; i++) {
            reserved[8][n - 1 - i] = 1;
            if (i < 7) reserved[n - 1 - i][8] = 1;
        }

        byte[][] dataGrid = new byte[n][n];
        for (int r = 0; r < n; r++) System.arraycopy(baseModules[r], 0, dataGrid[r], 0, n);
        int bitIdx = 0;
        int totalBits = codewords.length * 8;
        boolean upward = true;
        for (int rightCol = n - 1; rightCol >= 1; rightCol -= 2) {
            if (rightCol == 6) rightCol = 5;
            for (int step = 0; step < n; step++) {
                int r = upward ? (n - 1 - step) : step;
                for (int dc = 0; dc < 2; dc++) {
                    int c = rightCol - dc;
                    if (reserved[r][c] != 0) continue;
                    byte bitVal = 0;
                    if (bitIdx < totalBits) {
                        bitVal = (byte) ((codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1);
                        bitIdx++;
                    }
                    dataGrid[r][c] = bitVal;
                }
            }
            upward = !upward;
        }

        byte[][] bestModules = null;
        int bestScore = Integer.MAX_VALUE;
        for (int m = 0; m < 8; m++) {
            byte[][] cand = new byte[n][n];
            for (int r = 0; r < n; r++) {
                System.arraycopy(dataGrid[r], 0, cand[r], 0, n);
                for (int c = 0; c < n; c++) {
                    if (reserved[r][c] == 0 && qrMaskBit(m, r, c)) cand[r][c] ^= 1;
                }
            }
            qrWriteFormatInfo(cand, n, qrFormatInfoBitsL(m));
            int score = qrScorePenalty(cand, n);
            if (score < bestScore) {
                bestScore = score;
                bestModules = cand;
            }
        }

        int quiet = 4;
        int viewSize = n + quiet * 2;
        StringBuilder path = new StringBuilder(1024);
        for (int r = 0; r < n; r++) {
            int c = 0;
            while (c < n) {
                if (bestModules[r][c] == 0) { c++; continue; }
                int start = c;
                while (c < n && bestModules[r][c] != 0) c++;
                int run = c - start;
                path.append('M').append(start + quiet).append(',').append(r + quiet)
                        .append('h').append(run).append("v1h-").append(run).append('z');
            }
        }
        return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 " + viewSize + " " + viewSize
                + "\" shape-rendering=\"crispEdges\" role=\"img\" aria-label=\"QR Code de sincronização\">"
                + "<rect width=\"" + viewSize + "\" height=\"" + viewSize + "\" fill=\"#ffffff\"/>"
                + "<path fill=\"#000000\" d=\"" + path + "\"/></svg>";
    }

    private static String detectarIpLanPrivadoAndroid() {
        String melhor = "127.0.0.1";
        int melhorPrio = Integer.MAX_VALUE;
        try {
            java.util.Enumeration<java.net.NetworkInterface> ifaces = java.net.NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                java.net.NetworkInterface ni = ifaces.nextElement();
                if (ni == null || !ni.isUp() || ni.isLoopback()) continue;
                String nome = ni.getName() == null ? "" : ni.getName().toLowerCase(Locale.ROOT);
                java.util.Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs != null && addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (!(addr instanceof java.net.Inet4Address) || addr.isLoopbackAddress()) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null || !ehIpLanOuLoopbackPermitido(ip) || ip.startsWith("127.")) continue;
                    int prio = 3;
                    if (ip.startsWith("192.168.")) prio = 1;
                    else if (ip.startsWith("10.")) prio = 2;
                    if (nome.startsWith("wlan") || nome.startsWith("wifi") || nome.startsWith("eth")) prio -= 1;
                    if (nome.contains("tun") || nome.contains("ppp") || nome.contains("rmnet")
                            || nome.contains("docker") || nome.contains("veth") || nome.contains("vir")) {
                        prio += 10;
                    }
                    if (prio < melhorPrio) {
                        melhorPrio = prio;
                        melhor = ip;
                    }
                }
            }
        } catch (Throwable ignored) { }
        return melhor;
    }

    private static Object stripSensitiveDeepLan(Object value, int depth) {
        if (depth > 8 || value == null || value == org.json.JSONObject.NULL) return value;
        if (value instanceof org.json.JSONArray) {
            org.json.JSONArray arr = (org.json.JSONArray) value;
            org.json.JSONArray out = new org.json.JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                out.put(stripSensitiveDeepLan(arr.opt(i), depth + 1));
            }
            return out;
        }
        if (value instanceof org.json.JSONObject) {
            org.json.JSONObject obj = (org.json.JSONObject) value;
            org.json.JSONObject out = new org.json.JSONObject();
            java.util.Iterator<String> it = obj.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (k == null || LAN_SYNC_SENSITIVE_KEY.matcher(k).matches()) continue;
                try {
                    out.put(k, stripSensitiveDeepLan(obj.opt(k), depth + 1));
                } catch (Throwable ignored) { }
            }
            return out;
        }
        return value;
    }

    private static String lanTrackKey(org.json.JSONObject track) {
        if (track == null) return "";
        String entryId = track.optString("entryId", "").trim();
        if (!entryId.isEmpty()) return "e:" + entryId;
        String id = track.optString("id", "").trim();
        if (!id.isEmpty()) return "i:" + id;
        String name = track.optString("name", "").trim();
        if (!name.isEmpty()) {
            return "n:" + name.toLowerCase(Locale.ROOT) + "|"
                    + track.optString("creator", "").trim().toLowerCase(Locale.ROOT);
        }
        return "";
    }

    private static org.json.JSONArray lanMergeTrackLists(org.json.JSONArray a, org.json.JSONArray b) {
        org.json.JSONArray result = new org.json.JSONArray();
        java.util.HashSet<String> seen = new java.util.HashSet<>();
        org.json.JSONArray[] lists = { a, b };
        for (org.json.JSONArray list : lists) {
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                org.json.JSONObject item = list.optJSONObject(i);
                if (item == null) continue;
                String k = lanTrackKey(item);
                if (k.isEmpty() || !seen.add(k)) continue;
                result.put(stripSensitiveDeepLan(item, 0));
            }
        }
        return result;
    }

    private static org.json.JSONObject lanCloneObj(org.json.JSONObject src) {
        org.json.JSONObject out = new org.json.JSONObject();
        if (src == null) return out;
        java.util.Iterator<String> it = src.keys();
        while (it.hasNext()) {
            String k = it.next();
            try { out.put(k, src.opt(k)); } catch (Throwable ignored) { }
        }
        return out;
    }

    private static void lanCopyInto(org.json.JSONObject dst, org.json.JSONObject src) {
        if (dst == null || src == null) return;
        java.util.Iterator<String> it = src.keys();
        while (it.hasNext()) {
            String k = it.next();
            try { dst.put(k, src.opt(k)); } catch (Throwable ignored) { }
        }
    }

    private static long lanOptTimestamp(org.json.JSONObject obj, String k1, String k2) {
        if (obj == null) return 0L;
        long v = obj.optLong(k1, 0L);
        if (v > 0L) return v;
        return obj.optLong(k2, 0L);
    }

    private static org.json.JSONArray lanMergePlaylists(org.json.JSONArray localPl, org.json.JSONArray remotePl) {
        java.util.LinkedHashMap<String, org.json.JSONObject> byKey = new java.util.LinkedHashMap<>();
        if (localPl != null) {
            for (int i = 0; i < localPl.length(); i++) {
                org.json.JSONObject pl = localPl.optJSONObject(i);
                if (pl == null) continue;
                String id = pl.optString("id", "").trim();
                String nome = pl.optString("nome", pl.optString("name", "")).trim().toLowerCase(Locale.ROOT);
                String key = !id.isEmpty() ? ("id:" + id) : (!nome.isEmpty() ? ("name:" + nome) : "");
                if (key.isEmpty()) continue;
                byKey.put(key, (org.json.JSONObject) stripSensitiveDeepLan(pl, 0));
            }
        }
        if (remotePl != null) {
            for (int i = 0; i < remotePl.length(); i++) {
                org.json.JSONObject pl = remotePl.optJSONObject(i);
                if (pl == null) continue;
                String id = pl.optString("id", "").trim();
                String nome = pl.optString("nome", pl.optString("name", "")).trim().toLowerCase(Locale.ROOT);
                String key = !id.isEmpty() ? ("id:" + id) : (!nome.isEmpty() ? ("name:" + nome) : "");
                if (key.isEmpty()) continue;
                org.json.JSONObject clean = (org.json.JSONObject) stripSensitiveDeepLan(pl, 0);
                org.json.JSONObject existing = byKey.get(key);
                if (existing == null) {
                    byKey.put(key, clean);
                    continue;
                }
                boolean localHasFaixas = existing.optJSONArray("faixas") != null;
                org.json.JSONArray localTracks = localHasFaixas ? existing.optJSONArray("faixas") : existing.optJSONArray("tracks");
                org.json.JSONArray remoteTracks = clean.optJSONArray("faixas") != null ? clean.optJSONArray("faixas") : clean.optJSONArray("tracks");
                org.json.JSONArray mergedTracks = lanMergeTrackLists(localTracks, remoteTracks);
                long localUpd = lanOptTimestamp(existing, "updatedAt", "atualizadoEm");
                long remoteUpd = lanOptTimestamp(clean, "updatedAt", "atualizadoEm");
                org.json.JSONObject base = new org.json.JSONObject();
                if (remoteUpd > localUpd) {
                    lanCopyInto(base, existing);
                    lanCopyInto(base, clean);
                } else {
                    lanCopyInto(base, clean);
                    lanCopyInto(base, existing);
                }
                try {
                    if (localHasFaixas || clean.optJSONArray("faixas") != null) {
                        base.put("faixas", mergedTracks);
                        if (base.has("tracks")) base.put("tracks", mergedTracks);
                    } else {
                        base.put("tracks", mergedTracks);
                    }
                } catch (Throwable ignored) { }
                byKey.put(key, base);
            }
        }
        org.json.JSONArray out = new org.json.JSONArray();
        for (org.json.JSONObject pl : byKey.values()) out.put(pl);
        return out;
    }

    private static org.json.JSONArray lanMergeFolders(org.json.JSONArray a, org.json.JSONArray b) {
        java.util.LinkedHashMap<String, org.json.JSONObject> byKey = new java.util.LinkedHashMap<>();
        org.json.JSONArray[] lists = { a, b };
        for (org.json.JSONArray list : lists) {
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                org.json.JSONObject f = list.optJSONObject(i);
                if (f == null) continue;
                String id = f.optString("id", "").trim();
                String nome = f.optString("nome", f.optString("name", "")).trim().toLowerCase(Locale.ROOT);
                String key = !id.isEmpty() ? ("id:" + id) : (!nome.isEmpty() ? ("name:" + nome) : "");
                if (key.isEmpty()) continue;
                org.json.JSONObject clean = (org.json.JSONObject) stripSensitiveDeepLan(f, 0);
                org.json.JSONObject existing = byKey.get(key);
                if (existing == null) {
                    byKey.put(key, clean);
                } else {
                    java.util.LinkedHashSet<String> ids = new java.util.LinkedHashSet<>();
                    org.json.JSONArray[] arrs = {
                            existing.optJSONArray("playlistIds"), existing.optJSONArray("playlists_internas"),
                            clean.optJSONArray("playlistIds"), clean.optJSONArray("playlists_internas")
                    };
                    for (org.json.JSONArray arr : arrs) {
                        if (arr == null) continue;
                        for (int j = 0; j < arr.length(); j++) {
                            String pid = arr.optString(j, "").trim();
                            if (!pid.isEmpty()) ids.add(pid);
                        }
                    }
                    org.json.JSONObject merged = lanCloneObj(existing);
                    lanCopyInto(merged, clean);
                    org.json.JSONArray mergedIds = new org.json.JSONArray();
                    for (String pid : ids) mergedIds.put(pid);
                    try {
                        merged.put("playlistIds", mergedIds);
                        if (merged.has("playlists_internas")) merged.put("playlists_internas", mergedIds);
                    } catch (Throwable ignored) { }
                    byKey.put(key, merged);
                }
            }
        }
        org.json.JSONArray out = new org.json.JSONArray();
        for (org.json.JSONObject f : byKey.values()) out.put(f);
        return out;
    }

    private static org.json.JSONArray lanMergeHistory(org.json.JSONArray a, org.json.JSONArray b) {
        java.util.HashMap<String, org.json.JSONObject> byId = new java.util.HashMap<>();
        org.json.JSONArray[] lists = { a, b };
        for (org.json.JSONArray list : lists) {
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                org.json.JSONObject entry = list.optJSONObject(i);
                if (entry == null) continue;
                String id = entry.optString("id", "").trim();
                String key = !id.isEmpty() ? id : lanTrackKey(entry);
                if (key.isEmpty()) continue;
                org.json.JSONObject clean = (org.json.JSONObject) stripSensitiveDeepLan(entry, 0);
                long ts = lanOptTimestamp(clean, "playedAt", "timestamp");
                org.json.JSONObject prev = byId.get(key);
                long prevTs = lanOptTimestamp(prev, "playedAt", "timestamp");
                if (prev == null || ts >= prevTs) byId.put(key, clean);
            }
        }
        java.util.ArrayList<org.json.JSONObject> sorted = new java.util.ArrayList<>(byId.values());
        sorted.sort((x, y) -> Long.compare(
                lanOptTimestamp(y, "playedAt", "timestamp"),
                lanOptTimestamp(x, "playedAt", "timestamp")));
        org.json.JSONArray out = new org.json.JSONArray();
        int lim = Math.min(200, sorted.size());
        for (int i = 0; i < lim; i++) out.put(sorted.get(i));
        return out;
    }

    private static org.json.JSONArray lanMergeBlocked(org.json.JSONArray a, org.json.JSONArray b) {
        java.util.HashSet<String> seen = new java.util.HashSet<>();
        org.json.JSONArray out = new org.json.JSONArray();
        org.json.JSONArray[] lists = { a, b };
        for (org.json.JSONArray list : lists) {
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                Object item = list.opt(i);
                if (item instanceof String) {
                    String s = ((String) item).trim();
                    if (!s.isEmpty() && seen.add("s:" + s)) out.put(s);
                } else if (item instanceof org.json.JSONObject) {
                    org.json.JSONObject obj = (org.json.JSONObject) item;
                    String k = lanTrackKey(obj);
                    if (k.isEmpty()) k = "chave:" + obj.optString("chave", "").trim();
                    if (!k.isEmpty() && !k.equals("chave:") && seen.add(k)) {
                        out.put(stripSensitiveDeepLan(obj, 0));
                    }
                }
            }
        }
        return out;
    }

    private static org.json.JSONObject lanMergePlainObject(org.json.JSONObject a, org.json.JSONObject b) {
        org.json.JSONObject cleanA = a != null ? (org.json.JSONObject) stripSensitiveDeepLan(a, 0) : new org.json.JSONObject();
        org.json.JSONObject cleanB = b != null ? (org.json.JSONObject) stripSensitiveDeepLan(b, 0) : new org.json.JSONObject();
        org.json.JSONObject merged = lanCloneObj(cleanA);
        java.util.Iterator<String> it = cleanB.keys();
        while (it.hasNext()) {
            String k = it.next();
            Object v = cleanB.opt(k);
            if (v == null || v == org.json.JSONObject.NULL) continue;
            try {
                if (!merged.has(k)) {
                    merged.put(k, v);
                } else if (v instanceof org.json.JSONObject && merged.optJSONObject(k) != null) {
                    org.json.JSONObject cur = merged.optJSONObject(k);
                    org.json.JSONObject inc = (org.json.JSONObject) v;
                    long tsA = lanOptTimestamp(cur, "updatedAt", "chosenAt");
                    long tsB = lanOptTimestamp(inc, "updatedAt", "chosenAt");
                    if (tsB >= tsA) {
                        org.json.JSONObject comb = lanCloneObj(cur);
                        lanCopyInto(comb, inc);
                        merged.put(k, comb);
                    }
                } else {
                    merged.put(k, v);
                }
            } catch (Throwable ignored) { }
        }
        return merged;
    }

    static org.json.JSONObject normalizarSnapshotLan(org.json.JSONObject raw) {
        org.json.JSONObject out = new org.json.JSONObject();
        try {
            org.json.JSONArray playlists = raw != null && raw.optJSONArray("playlists") != null
                    ? (org.json.JSONArray) stripSensitiveDeepLan(raw.optJSONArray("playlists"), 0) : new org.json.JSONArray();
            org.json.JSONArray favorites = raw != null && raw.optJSONArray("favorites") != null
                    ? (org.json.JSONArray) stripSensitiveDeepLan(raw.optJSONArray("favorites"), 0) : new org.json.JSONArray();
            org.json.JSONArray folders = raw != null && raw.optJSONArray("folders") != null
                    ? (org.json.JSONArray) stripSensitiveDeepLan(raw.optJSONArray("folders"), 0) : new org.json.JSONArray();
            org.json.JSONArray history = raw != null && raw.optJSONArray("history") != null
                    ? (org.json.JSONArray) stripSensitiveDeepLan(raw.optJSONArray("history"), 0) : new org.json.JSONArray();
            org.json.JSONArray blocked = raw != null && raw.optJSONArray("blocked") != null
                    ? (org.json.JSONArray) stripSensitiveDeepLan(raw.optJSONArray("blocked"), 0) : new org.json.JSONArray();
            org.json.JSONObject appearance = raw != null && raw.optJSONObject("appearance") != null
                    ? (org.json.JSONObject) stripSensitiveDeepLan(raw.optJSONObject("appearance"), 0) : new org.json.JSONObject();
            org.json.JSONObject recordingChoices = raw != null && raw.optJSONObject("recordingChoices") != null
                    ? (org.json.JSONObject) stripSensitiveDeepLan(raw.optJSONObject("recordingChoices"), 0) : new org.json.JSONObject();
            out.put("playlists", playlists);
            out.put("favorites", favorites);
            out.put("folders", folders);
            out.put("history", history);
            out.put("blocked", blocked);
            out.put("appearance", appearance);
            out.put("recordingChoices", recordingChoices);
        } catch (Throwable ignored) { }
        return out;
    }

    static org.json.JSONObject mesclarBibliotecasLan(org.json.JSONObject local, org.json.JSONObject remoto) {
        org.json.JSONObject a = normalizarSnapshotLan(local);
        org.json.JSONObject b = normalizarSnapshotLan(remoto);
        org.json.JSONObject out = new org.json.JSONObject();
        try {
            out.put("playlists", lanMergePlaylists(a.optJSONArray("playlists"), b.optJSONArray("playlists")));
            out.put("favorites", lanMergeTrackLists(a.optJSONArray("favorites"), b.optJSONArray("favorites")));
            out.put("folders", lanMergeFolders(a.optJSONArray("folders"), b.optJSONArray("folders")));
            out.put("history", lanMergeHistory(a.optJSONArray("history"), b.optJSONArray("history")));
            out.put("blocked", lanMergeBlocked(a.optJSONArray("blocked"), b.optJSONArray("blocked")));
            out.put("appearance", lanMergePlainObject(a.optJSONObject("appearance"), b.optJSONObject("appearance")));
            out.put("recordingChoices", lanMergePlainObject(a.optJSONObject("recordingChoices"), b.optJSONObject("recordingChoices")));
        } catch (Throwable ignored) { }
        return out;
    }

    private static final class LanSyncSession {
        ServerSocket server;
        volatile boolean active = true;
        String ip;
        int port;
        String url;
        String syncUrl;
        String pin;
        String token;
        String qrSvg;
        long expiresAt;
        volatile int syncCount = 0;
        volatile long lastSyncAt = 0L;
        volatile int failedAttempts = 0;
        volatile org.json.JSONObject snapshot;
        final Object lock = new Object();
    }

    private static final Object lanSyncLock = new Object();
    private static volatile LanSyncSession lanSyncSession = null;

    static void pararLanSyncHostInterno() {
        LanSyncSession ses;
        synchronized (lanSyncLock) {
            ses = lanSyncSession;
            lanSyncSession = null;
        }
        if (ses != null) {
            ses.active = false;
            try { if (ses.server != null) ses.server.close(); } catch (Throwable ignored) { }
        }
    }

    private static boolean lanSafeEqual(String a, String b) {
        if (a == null || b == null) return false;
        return java.security.MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8));
    }

    private static String lanEscapeHtml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&#39;");
    }

    private static String lanRenderHtmlPareamento(LanSyncSession ses, long remainingSec) {
        String safeUrl = lanEscapeHtml(ses.url);
        String safeSyncUrl = lanEscapeHtml(ses.syncUrl);
        String safePin = lanEscapeHtml(ses.pin);
        long mins = Math.max(1L, (remainingSec + 59L) / 60L);
        String jsSyncUrl = org.json.JSONObject.quote(ses.syncUrl == null ? "" : ses.syncUrl).replace("<", "\\u003c");
        return "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"/>"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/>"
                + "<title>Roquetify — Pareamento Wi-Fi</title>"
                + "<style>:root{color-scheme:dark}*{box-sizing:border-box}"
                + "body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:radial-gradient(circle at top,#182235 0%,#0b0c16 60%);color:#f3f5fa}"
                + ".card{width:min(460px,100%);background:#141628;border:1px solid #2b3050;border-radius:18px;padding:24px}"
                + "h1{margin:0 0 8px;font-size:1.3rem}p{margin:0 0 14px;color:#b5bdd6;font-size:.94rem;line-height:1.5}"
                + ".pin{font-size:2rem;font-weight:800;letter-spacing:.22em;text-align:center;padding:14px;margin:12px 0;border-radius:12px;background:#0d1020;border:1px solid #30375e;color:#38bdf8}"
                + ".addr{word-break:break-all;font-family:ui-monospace,Consolas,monospace;font-size:.85rem;padding:10px 12px;border-radius:10px;background:#0d1020;border:1px solid #282d4a;color:#dbeafe;margin-bottom:14px}"
                + "button{width:100%;border:0;border-radius:999px;padding:13px 18px;font-weight:700;font-size:.96rem;cursor:pointer;background:linear-gradient(135deg,#8b5cf6,#22d3ee);color:#090b16}"
                + ".status{margin-top:10px;text-align:center;font-size:.86rem;color:#67e8f9;min-height:1.2em}"
                + "</style></head><body><main class=\"card\">"
                + "<h1>Roquetify — Pareamento Wi-Fi</h1>"
                + "<p>Sessao ativa por ~" + mins + " min na rede local. Copie o codigo abaixo e cole no app Roquetify para mesclar PC e Celular.</p>"
                + "<div class=\"pin\">" + safePin + "</div>"
                + "<div class=\"addr\"><strong>Endereco:</strong> " + safeUrl + "<br/><strong>Link:</strong> " + safeSyncUrl + "</div>"
                + "<button id=\"copy-btn\" type=\"button\">Copiar codigo para colar no Roquetify</button>"
                + "<div id=\"status\" class=\"status\"></div></main>"
                + "<script>(function(){var t=" + jsSyncUrl + ";var b=document.getElementById('copy-btn');var s=document.getElementById('status');"
                + "b.addEventListener('click',function(){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(function(){s.textContent='Codigo copiado! Cole dentro do app Roquetify.';}).catch(fb);}else fb();});"
                + "function fb(){var ta=document.createElement('textarea');ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');s.textContent='Codigo copiado! Cole dentro do app Roquetify.';}catch(e){s.textContent='Copie o link acima manualmente.';}document.body.removeChild(ta);}})();</script>"
                + "</body></html>";
    }

    private static void lanSendHttp(OutputStream out, int code, String reason, String contentType, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String hdr = "HTTP/1.1 " + code + " " + reason + "\r\n"
                + "Content-Type: " + contentType + "\r\n"
                + "Content-Length: " + bytes.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "X-Content-Type-Options: nosniff\r\n"
                + "Connection: close\r\n\r\n";
        out.write(hdr.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    private static Map<String, String> lanParseQuery(String rawQuery) {
        Map<String, String> out = new HashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return out;
        String[] parts = rawQuery.split("&");
        for (String p : parts) {
            if (p.isEmpty()) continue;
            int eq = p.indexOf('=');
            String k = eq >= 0 ? p.substring(0, eq) : p;
            String v = eq >= 0 ? p.substring(eq + 1) : "";
            try {
                k = java.net.URLDecoder.decode(k, "UTF-8");
                v = java.net.URLDecoder.decode(v, "UTF-8");
            } catch (Throwable ignored) { }
            out.put(k, v);
        }
        return out;
    }

    private static String lerCorpoLimite(InputStream entrada, String comprimento, int maxBytes) {
        if (entrada == null) return "";
        long faltam = -1;
        try {
            if (comprimento != null) faltam = Long.parseLong(comprimento.trim());
        } catch (Throwable ignored) { }
        if (faltam == 0) return "";
        if (faltam > maxBytes) return null;
        long limite = faltam > 0 ? faltam : maxBytes;
        try {
            ByteArrayOutputStream b = new ByteArrayOutputStream(8192);
            byte[] buf = new byte[8192];
            long lidos = 0;
            while (lidos < limite) {
                int pedir = (int) Math.min(buf.length, limite - lidos);
                int n = entrada.read(buf, 0, pedir);
                if (n <= 0) break;
                b.write(buf, 0, n);
                lidos += n;
            }
            return new String(b.toByteArray(), StandardCharsets.UTF_8);
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static void tratarRequisicaoLanSyncHost(LanSyncSession ses, Socket cli) {
        try {
            cli.setSoTimeout(10000);
            InputStream in = new BufferedInputStream(cli.getInputStream());
            OutputStream out = cli.getOutputStream();
            String reqLine = lerLinha(in);
            if (reqLine == null || reqLine.isEmpty()) return;
            String[] parts = reqLine.split(" ");
            if (parts.length < 2) {
                lanSendHttp(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Requisicao invalida.\"}");
                return;
            }
            String method = parts[0].trim();
            String rawTarget = parts[1].trim();
            Map<String, String> headers = new HashMap<>();
            String hLine;
            while ((hLine = lerLinha(in)) != null && !hLine.isEmpty()) {
                int colon = hLine.indexOf(':');
                if (colon > 0) {
                    headers.put(hLine.substring(0, colon).trim().toLowerCase(Locale.ROOT), hLine.substring(colon + 1).trim());
                }
            }
            if (!ses.active || lanSyncSession != ses) {
                lanSendHttp(out, 410, "Gone", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Sessao de sincronizacao encerrada.\"}");
                return;
            }
            if (System.currentTimeMillis() >= ses.expiresAt) {
                pararLanSyncHostInterno();
                lanSendHttp(out, 410, "Gone", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Sessao de sincronizacao expirada.\"}");
                return;
            }
            String path = rawTarget;
            String rawQuery = "";
            int qIdx = rawTarget.indexOf('?');
            if (qIdx >= 0) {
                path = rawTarget.substring(0, qIdx);
                rawQuery = rawTarget.substring(qIdx + 1);
            }
            if (!"/sync".equals(path)) {
                lanSendHttp(out, 404, "Not Found", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Endpoint de sincronizacao nao encontrado.\"}");
                return;
            }
            Map<String, String> q = lanParseQuery(rawQuery);
            String providedPin = q.containsKey("pin") ? q.get("pin").trim() : "";
            String providedToken = q.containsKey("token") ? q.get("token").trim()
                    : (q.containsKey("t") ? q.get("t").trim()
                    : (headers.containsKey("x-roquetify-sync-token") ? headers.get("x-roquetify-sync-token").trim() : ""));
            boolean pinOk = lanSafeEqual(providedPin, ses.pin);
            boolean tokenOk = providedToken.isEmpty() || lanSafeEqual(providedToken, ses.token);
            if (!pinOk || !tokenOk) {
                int fails;
                synchronized (ses.lock) {
                    ses.failedAttempts++;
                    fails = ses.failedAttempts;
                }
                if (fails >= LAN_SYNC_MAX_FAILED_PIN) {
                    pararLanSyncHostInterno();
                    lanSendHttp(out, 429, "Too Many Requests", "application/json; charset=utf-8",
                            "{\"ok\":false,\"error\":\"Muitas tentativas invalidas. Sincronizacao encerrada por seguranca.\"}");
                    return;
                }
                lanSendHttp(out, 401, "Unauthorized", "application/json; charset=utf-8",
                        "{\"ok\":false,\"error\":\"PIN ou token de sincronizacao invalido.\"}");
                return;
            }
            if ("GET".equalsIgnoreCase(method)) {
                String accept = headers.containsKey("accept") ? headers.get("accept").toLowerCase(Locale.ROOT) : "";
                if (accept.contains("text/html") && !accept.contains("application/json")) {
                    long remSec = Math.max(0L, (ses.expiresAt - System.currentTimeMillis() + 999L) / 1000L);
                    lanSendHttp(out, 200, "OK", "text/html; charset=utf-8", lanRenderHtmlPareamento(ses, remSec));
                    return;
                }
                org.json.JSONObject resp = new org.json.JSONObject();
                try {
                    resp.put("ok", true);
                    resp.put("snapshot", ses.snapshot);
                    resp.put("updatedAt", ses.lastSyncAt > 0L ? ses.lastSyncAt : System.currentTimeMillis());
                } catch (Throwable ignored) { }
                lanSendHttp(out, 200, "OK", "application/json; charset=utf-8", resp.toString());
                return;
            }
            if ("POST".equalsIgnoreCase(method)) {
                String body = lerCorpoLimite(in, headers.get("content-length"), LAN_SYNC_MAX_BODY_BYTES);
                if (body == null) {
                    lanSendHttp(out, 413, "Payload Too Large", "application/json; charset=utf-8",
                            "{\"ok\":false,\"error\":\"Payload de sincronizacao grande demais.\"}");
                    return;
                }
                org.json.JSONObject parsed;
                try {
                    parsed = new org.json.JSONObject(body);
                } catch (Throwable badJson) {
                    lanSendHttp(out, 400, "Bad Request", "application/json; charset=utf-8",
                            "{\"ok\":false,\"error\":\"Envie um JSON valido para sincronizacao.\"}");
                    return;
                }
                org.json.JSONObject remoteSnap = parsed.optJSONObject("snapshot") != null ? parsed.optJSONObject("snapshot") : parsed;
                org.json.JSONObject merged;
                int count;
                synchronized (ses.lock) {
                    merged = mesclarBibliotecasLan(ses.snapshot, remoteSnap);
                    ses.snapshot = merged;
                    ses.syncCount++;
                    ses.lastSyncAt = System.currentTimeMillis();
                    count = ses.syncCount;
                }
                org.json.JSONObject resp = new org.json.JSONObject();
                try {
                    resp.put("ok", true);
                    resp.put("merged", merged);
                    resp.put("syncCount", count);
                } catch (Throwable ignored) { }
                lanSendHttp(out, 200, "OK", "application/json; charset=utf-8", resp.toString());
                return;
            }
            lanSendHttp(out, 405, "Method Not Allowed", "application/json; charset=utf-8",
                    "{\"ok\":false,\"error\":\"Metodo nao permitido.\"}");
        } catch (Throwable ignored) {
        } finally {
            try { cli.close(); } catch (Throwable ignored) { }
        }
    }

    static org.json.JSONObject lanSyncStatusObj() {
        LanSyncSession ses = lanSyncSession;
        org.json.JSONObject out = new org.json.JSONObject();
        try {
            if (ses == null || !ses.active) {
                out.put("ok", true);
                out.put("active", false);
                return out;
            }
            long remMs = ses.expiresAt - System.currentTimeMillis();
            if (remMs <= 0L) {
                pararLanSyncHostInterno();
                out.put("ok", true);
                out.put("active", false);
                return out;
            }
            out.put("ok", true);
            out.put("active", true);
            out.put("url", ses.url);
            out.put("syncUrl", ses.syncUrl);
            out.put("ip", ses.ip);
            out.put("port", ses.port);
            out.put("pin", ses.pin);
            out.put("expiresAt", ses.expiresAt);
            out.put("remainingSeconds", (remMs + 999L) / 1000L);
            out.put("syncCount", ses.syncCount);
            out.put("lastSyncAt", ses.lastSyncAt > 0L ? ses.lastSyncAt : org.json.JSONObject.NULL);
            out.put("qrSvg", ses.qrSvg);
            out.put("merged", ses.snapshot);
        } catch (Throwable ignored) { }
        return out;
    }

    void tratarLanSyncStatus(OutputStream saida) throws IOException {
        jsonNoStore(saida, lanSyncStatusObj().toString());
    }

    void tratarLanSyncStop(OutputStream saida) throws IOException {
        pararLanSyncHostInterno();
        jsonNoStore(saida, "{\"ok\":true,\"active\":false}");
    }

    static org.json.JSONObject iniciarLanSyncHostObj(String corpo) throws IOException {
        pararLanSyncHostInterno();
        org.json.JSONObject rawSnap = new org.json.JSONObject();
        if (corpo != null && corpo.trim().startsWith("{")) {
            try {
                org.json.JSONObject parsed = new org.json.JSONObject(corpo);
                rawSnap = parsed.optJSONObject("snapshot") != null ? parsed.optJSONObject("snapshot") : parsed;
            } catch (Throwable ignored) { }
        }
        LanSyncSession ses = new LanSyncSession();
        ses.pin = String.valueOf(100000 + YT_RAND.nextInt(900000));
        byte[] tokBytes = new byte[12];
        YT_RAND.nextBytes(tokBytes);
        StringBuilder tokHex = new StringBuilder(24);
        for (byte b : tokBytes) tokHex.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        ses.token = tokHex.toString();
        ses.ip = detectarIpLanPrivadoAndroid();
        ses.snapshot = normalizarSnapshotLan(rawSnap);
        ses.expiresAt = System.currentTimeMillis() + LAN_SYNC_MAX_TTL_MS;

        ServerSocket srv = new ServerSocket(0, 32, InetAddress.getByName("0.0.0.0"));
        ses.server = srv;
        ses.port = srv.getLocalPort();
        ses.url = "http://" + ses.ip + ":" + ses.port;
        ses.syncUrl = ses.url + "/sync?pin=" + ses.pin + "&t=" + ses.token;
        ses.qrSvg = gerarQrSvgLan(ses.syncUrl);

        synchronized (lanSyncLock) {
            lanSyncSession = ses;
        }
        Thread acceptThread = new Thread(() -> {
            while (ses.active && lanSyncSession == ses) {
                try {
                    Socket cli = srv.accept();
                    Thread worker = new Thread(() -> tratarRequisicaoLanSyncHost(ses, cli), "roquetify-lan-req");
                    worker.setDaemon(true);
                    worker.start();
                } catch (IOException ignored) {
                    if (!ses.active) break;
                }
            }
        }, "roquetify-lan-host");
        acceptThread.setDaemon(true);
        acceptThread.start();

        Thread ttlThread = new Thread(() -> {
            try { Thread.sleep(LAN_SYNC_MAX_TTL_MS); } catch (InterruptedException ignored) { }
            if (lanSyncSession == ses) pararLanSyncHostInterno();
        }, "roquetify-lan-ttl");
        ttlThread.setDaemon(true);
        ttlThread.start();

        org.json.JSONObject out = new org.json.JSONObject();
        try {
            out.put("ok", true);
            out.put("active", true);
            out.put("url", ses.url);
            out.put("syncUrl", ses.syncUrl);
            out.put("ip", ses.ip);
            out.put("port", ses.port);
            out.put("pin", ses.pin);
            out.put("token", ses.token);
            out.put("expiresAt", ses.expiresAt);
            out.put("remainingSeconds", LAN_SYNC_MAX_TTL_MS / 1000L);
            out.put("qrSvg", ses.qrSvg);
        } catch (Throwable ignored) { }
        return out;
    }

    void tratarLanSyncStart(String corpo, OutputStream saida) throws IOException {
        try {
            jsonNoStore(saida, iniciarLanSyncHostObj(corpo).toString());
        } catch (Throwable t) {
            jsonErroNoStore(saida, 500, "Nao foi possivel iniciar a sessao Wi-Fi neste aparelho.");
        }
    }

    static final class LanPullResultado {
        final int httpStatus;
        final String jsonBody;
        LanPullResultado(int httpStatus, String jsonBody) {
            this.httpStatus = httpStatus;
            this.jsonBody = jsonBody;
        }
    }

    static LanPullResultado executarLanSyncPullObj(String corpo) {
        if (corpo == null || !corpo.trim().startsWith("{")) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Informe o endereco do outro dispositivo na rede Wi-Fi.\"}");
        }
        org.json.JSONObject input;
        try {
            input = new org.json.JSONObject(corpo);
        } catch (Throwable t) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Envie um JSON valido para sincronizacao.\"}");
        }
        String rawAlvo = input.optString("url", "").trim();
        if (rawAlvo.isEmpty()) rawAlvo = input.optString("pcUrl", "").trim();
        if (rawAlvo.isEmpty()) rawAlvo = input.optString("host", "").trim();
        if (rawAlvo.isEmpty()) rawAlvo = input.optString("address", "").trim();
        if (rawAlvo.isEmpty() || rawAlvo.contains("\r") || rawAlvo.contains("\n")) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Informe o endereco LAN do outro dispositivo (ex.: 192.168.1.10:54321).\"}");
        }
        String pinInput = input.optString("pin", "").trim();
        if (pinInput.isEmpty()) pinInput = input.optString("code", "").trim();
        String tokenInput = input.optString("token", "").trim();
        if (pinInput.contains("\r") || pinInput.contains("\n") || tokenInput.contains("\r") || tokenInput.contains("\n")) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Codigo de sincronizacao invalido.\"}");
        }

        String urlNorm = rawAlvo.matches("^[A-Za-z][A-Za-z0-9+.-]*://.*$") ? rawAlvo : ("http://" + rawAlvo);
        java.net.URI uri;
        try {
            uri = new java.net.URI(urlNorm);
        } catch (Throwable t) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Endereco LAN invalido.\"}");
        }
        if (!"http".equalsIgnoreCase(uri.getScheme()) || uri.getUserInfo() != null) {
            return new LanPullResultado(403, "{\"ok\":false,\"error\":\"Use apenas HTTP na rede privada local (sem credenciais na URL).\"}");
        }
        String host = uri.getHost();
        if (!ehIpLanOuLoopbackPermitido(host)) {
            return new LanPullResultado(403,
                    "{\"ok\":false,\"error\":\"Endereco fora da rede privada local (permitido apenas 192.168.*, 10.*, 172.16-31.* ou 127.0.0.1).\"}");
        }
        int port = uri.getPort();
        if (port < 1 || port > 65535) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Informe uma porta valida (1-65535) no endereco LAN.\"}");
        }

        Map<String, String> urlQuery = lanParseQuery(uri.getRawQuery());
        String effectivePin = !pinInput.isEmpty() ? pinInput : (urlQuery.containsKey("pin") ? urlQuery.get("pin").trim() : "");
        if (!effectivePin.matches("^\\d{6}$")) {
            return new LanPullResultado(400, "{\"ok\":false,\"error\":\"Informe o PIN numerico de 6 digitos exibido no outro dispositivo.\"}");
        }
        String effectiveToken = !tokenInput.isEmpty() ? tokenInput
                : (urlQuery.containsKey("t") ? urlQuery.get("t").trim()
                : (urlQuery.containsKey("token") ? urlQuery.get("token").trim() : ""));

        org.json.JSONObject localSnapshot = normalizarSnapshotLan(input.optJSONObject("snapshot"));
        org.json.JSONObject payload = new org.json.JSONObject();
        try { payload.put("snapshot", localSnapshot); } catch (Throwable ignored) { }

        String hostFmt = (host.contains(":") && !host.startsWith("[")) ? ("[" + host + "]") : host;
        StringBuilder destino = new StringBuilder();
        destino.append("http://").append(hostFmt).append(':').append(port).append("/sync?pin=").append(effectivePin);
        if (!effectiveToken.isEmpty()) {
            try {
                destino.append("&t=").append(java.net.URLEncoder.encode(effectiveToken, "UTF-8"));
            } catch (Throwable ignored) { }
        }

        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(destino.toString()).openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(5000);
            c.setReadTimeout(10000);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "RoquetifyAndroid/5.1.0");
            if (!effectiveToken.isEmpty()) {
                c.setRequestProperty("X-Roquetify-Sync-Token", effectiveToken);
            }
            byte[] reqBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(reqBytes.length);
            try (OutputStream reqOut = c.getOutputStream()) {
                reqOut.write(reqBytes);
                reqOut.flush();
            }

            int cod = c.getResponseCode();
            InputStream respIn = (cod >= 200 && cod < 400) ? c.getInputStream() : c.getErrorStream();
            ByteArrayOutputStream bufOut = new ByteArrayOutputStream(16384);
            if (respIn != null) {
                byte[] buf = new byte[16384];
                int totalBytes = 0;
                final int maxBytes = 16 * 1024 * 1024;
                try (InputStream in = respIn) {
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        totalBytes += n;
                        if (totalBytes > maxBytes) {
                            return new LanPullResultado(413, "{\"ok\":false,\"error\":\"Snapshot LAN excedeu o limite de 16 MB.\"}");
                        }
                        bufOut.write(buf, 0, n);
                    }
                }
            }
            String respText = new String(bufOut.toByteArray(), StandardCharsets.UTF_8).trim();
            org.json.JSONObject respJson = null;
            if (respText.startsWith("{")) {
                try { respJson = new org.json.JSONObject(respText); } catch (Throwable ignored) { }
            }
            if (cod != 200 || respJson == null || !respJson.optBoolean("ok", false)) {
                int outStatus = (cod == 400 || cod == 401 || cod == 410 || cod == 413 || cod == 429) ? cod : 502;
                String errMsg = respJson != null && !respJson.optString("error", "").trim().isEmpty()
                        ? respJson.optString("error").trim()
                        : ("Falha na sincronizacao (HTTP " + cod + ").");
                org.json.JSONObject errObj = new org.json.JSONObject();
                try { errObj.put("ok", false); errObj.put("error", errMsg); } catch (Throwable ignored) { }
                return new LanPullResultado(outStatus, errObj.toString());
            }
            org.json.JSONObject remoteObj = respJson.optJSONObject("merged") != null
                    ? respJson.optJSONObject("merged")
                    : respJson.optJSONObject("snapshot");
            org.json.JSONObject merged = mesclarBibliotecasLan(localSnapshot, remoteObj);
            org.json.JSONObject okObj = new org.json.JSONObject();
            try { okObj.put("ok", true); okObj.put("merged", merged); } catch (Throwable ignored) { }
            return new LanPullResultado(200, okObj.toString());
        } catch (Throwable t) {
            return new LanPullResultado(502, "{\"ok\":false,\"error\":\"Nao foi possivel conectar ao outro dispositivo na rede Wi-Fi local.\"}");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    void tratarLanSyncPull(String corpo, OutputStream saida) throws IOException {
        LanPullResultado res = executarLanSyncPullObj(corpo);
        if (res.httpStatus == 200) {
            jsonNoStore(saida, res.jsonBody);
        } else {
            String msg = "Falha na sincronizacao Wi-Fi.";
            try {
                org.json.JSONObject o = new org.json.JSONObject(res.jsonBody);
                if (!o.optString("error", "").isEmpty()) msg = o.optString("error");
            } catch (Throwable ignored) { }
            jsonErroNoStore(saida, res.httpStatus, msg);
        }
    }

    static final class SpImportResultado {
        final boolean sucesso;
        final int httpStatus;
        final String json;
        final String erro;
        final String codigoErro;
        private SpImportResultado(boolean sucesso, int httpStatus, String json, String erro, String codigoErro) {
            this.sucesso = sucesso;
            this.httpStatus = httpStatus;
            this.json = json;
            this.erro = erro;
            this.codigoErro = codigoErro;
        }
        static SpImportResultado ok(String json) {
            return new SpImportResultado(true, 200, json, null, null);
        }
        static SpImportResultado falha(int status, String erro, String codigo) {
            return new SpImportResultado(false, status, null, erro, codigo);
        }
    }

    private static final class SpNextUrl {
        final String url;
        final int offset;
        SpNextUrl(String url, int offset) {
            this.url = url;
            this.offset = offset;
        }
    }

    static String spValidarNextUrl(String rawNext, String expectedPlaylistId) {
        SpNextUrl res = spValidarNextUrlInterno(rawNext, expectedPlaylistId, "https://api.spotify.com");
        return res == null ? null : res.url;
    }

    private static SpNextUrl spValidarNextUrlInterno(String rawNext, String expectedPlaylistId, String apiBase) {
        if (rawNext == null || rawNext.isEmpty() || expectedPlaylistId == null) return null;
        try {
            java.net.URI u = new java.net.URI(rawNext);
            java.net.URI base = new java.net.URI(apiBase);
            if (u.getScheme() == null || !u.getScheme().equalsIgnoreCase(base.getScheme())) return null;
            if (u.getHost() == null || !u.getHost().equalsIgnoreCase(base.getHost())) return null;
            if (u.getPort() != base.getPort()) return null;
            if (u.getUserInfo() != null || u.getFragment() != null) return null;
            String expectedPath = "/v1/playlists/" + expectedPlaylistId + "/items";
            if (!expectedPath.equals(u.getPath())) return null;
            String rawQuery = u.getRawQuery();
            if (rawQuery == null || rawQuery.isEmpty()) return null;
            java.util.Set<String> permitidos = new java.util.HashSet<>(
                    java.util.Arrays.asList("offset", "limit", "market", "additional_types", "fields"));
            java.util.Set<String> vistos = new java.util.HashSet<>();
            StringBuilder cleanQuery = new StringBuilder();
            int offsetVal = -1;
            for (String par : rawQuery.split("&")) {
                if (par.isEmpty()) continue;
                int eq = par.indexOf('=');
                if (eq <= 0) return null;
                String k = java.net.URLDecoder.decode(par.substring(0, eq), "UTF-8");
                String v = java.net.URLDecoder.decode(par.substring(eq + 1), "UTF-8");
                if (!permitidos.contains(k) || !vistos.add(k)) return null;
                if ("offset".equals(k) || "limit".equals(k)) {
                    if (!v.matches("^\\d{1,12}$")) return null;
                    if ("offset".equals(k)) {
                        long offL = Long.parseLong(v);
                        if (offL > Integer.MAX_VALUE) return null;
                        offsetVal = (int) offL;
                    }
                }
                if (cleanQuery.length() > 0) cleanQuery.append('&');
                cleanQuery.append(urlEnc(k)).append('=').append(urlEnc(v));
            }
            if (offsetVal < 0) return null;
            String limpa = apiBase + expectedPath + "?" + cleanQuery;
            return new SpNextUrl(limpa, offsetVal);
        } catch (Throwable ignored) {
            return null;
        }
    }

    static String spMapearFaixaItem(String entry, int position, java.util.List<String> warningsOut) {
        String trackObj;
        int kItem = localizarValorNivelTopo(entry, "item");
        if (kItem >= 0) {
            trackObj = (entry.charAt(kItem) == '{') ? subObjetoJson(entry, "item") : "";
        } else {
            trackObj = subObjetoJson(entry, "track");
        }

        String remoteId = trackObj.isEmpty() ? "" : campoTextoNivelTopo(trackObj, "id").trim();
        String name = trackObj.isEmpty() ? "" : campoTextoNivelTopo(trackObj, "name").trim();
        String type = trackObj.isEmpty() ? "" : campoTextoNivelTopo(trackObj, "type").trim();

        java.util.List<String> artistas = new java.util.ArrayList<>();
        if (!trackObj.isEmpty()) {
            String artConteudo = blocoArrayJson(trackObj, "artists");
            for (String artObj : dividirObjetosJson(artConteudo)) {
                String nm = campoTextoNivelTopo(artObj, "name").trim();
                if (!nm.isEmpty()) artistas.add(nm);
            }
        }
        String creator = artistas.isEmpty() ? "" : artistas.get(0);
        long durMs = trackObj.isEmpty() ? 0L : parseNumeroNivelTopoLong(trackObj, "duration_ms");
        long durSec = durMs > 0 ? (durMs / 1000L) : 0L;

        String albumObj = trackObj.isEmpty() ? "" : subObjetoJson(trackObj, "album");
        String image = albumObj.isEmpty() ? "" : spMaiorImagem(blocoArrayJson(albumObj, "images"));
        String extIds = trackObj.isEmpty() ? "" : subObjetoJson(trackObj, "external_ids");
        String isrc = extIds.isEmpty() ? "" : campoTextoNivelTopo(extIds, "isrc").trim();

        boolean entryLocal = Boolean.TRUE.equals(campoBoolNivelTopo(entry, "is_local"));
        boolean trackLocal = !trackObj.isEmpty() && Boolean.TRUE.equals(campoBoolNivelTopo(trackObj, "is_local"));
        boolean notPlayable = !trackObj.isEmpty() && Boolean.FALSE.equals(campoBoolNivelTopo(trackObj, "is_playable"));
        boolean unavailable = remoteId.isEmpty() || name.isEmpty()
                || "episode".equals(type) || entryLocal || trackLocal || notPlayable;

        if (unavailable && warningsOut != null) {
            warningsOut.add("{\"code\":\"UNAVAILABLE_TRACK\","
                    + "\"message\":\"Item indisponivel preservado na posicao original.\","
                    + "\"position\":" + position + "}");
        }

        String idCampo = "spotify:" + (remoteId.isEmpty() ? ("unavailable:" + position) : remoteId);
        String extUrl = remoteId.isEmpty() ? "" : ("https://open.spotify.com/track/" + urlEnc(remoteId));

        StringBuilder sb = new StringBuilder(256);
        sb.append("{\"id\":\"").append(escaparJson(idCampo)).append('"')
          .append(",\"name\":\"").append(escaparJson(name.isEmpty() ? "Faixa indisponivel" : name)).append('"')
          .append(",\"creator\":\"").append(escaparJson(creator)).append('"');
        if (artistas.size() > 1) {
            sb.append(",\"artistNames\":[");
            for (int i = 0; i < artistas.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append('"').append(escaparJson(artistas.get(i))).append('"');
            }
            sb.append(']');
        }
        sb.append(",\"source\":\"spotify\"")
          .append(",\"remoteId\":\"").append(escaparJson(remoteId)).append('"')
          .append(",\"externalUrl\":\"").append(escaparJson(extUrl)).append('"');
        if (!remoteId.isEmpty()) {
            sb.append(",\"spotifyUri\":\"spotify:track:").append(escaparJson(remoteId)).append('"');
        }
        sb.append(",\"durationSeconds\":").append(durSec)
          .append(",\"artworkUrl\":\"").append(escaparJson(image)).append('"')
          .append(",\"unavailable\":").append(unavailable)
          .append(",\"position\":").append(position);
        if (!isrc.isEmpty()) {
            sb.append(",\"isrc\":\"").append(escaparJson(isrc)).append('"');
        }
        if (unavailable) {
            sb.append(",\"streamUrl\":\"\",\"playbackType\":\"metadata\"");
        } else {
            String chaveResolve = !isrc.isEmpty() ? isrc : (!remoteId.isEmpty() ? remoteId : String.valueOf(position));
            sb.append(",\"streamUrl\":\"resolve:").append(escaparJson(chaveResolve)).append('"')
              .append(",\"playbackType\":\"youtube-resolve\"")
              .append(",\"fullOnly\":true");
        }
        sb.append('}');
        return sb.toString();
    }

    private static SpImportResultado spMapearErroUpstream(int status) {
        if (status == 401) {
            return SpImportResultado.falha(401, "Autorizacao do Spotify recusada.", "UPSTREAM_401");
        }
        if (status == 403) {
            return SpImportResultado.falha(403,
                    "O Spotify permite importar apenas playlists das quais voce e proprietario ou colaborador, com autorizacao valida.",
                    "UPSTREAM_403");
        }
        if (status == 404) {
            return SpImportResultado.falha(404, "Playlist do Spotify nao encontrada.", "UPSTREAM_404");
        }
        if (status == 429) {
            return SpImportResultado.falha(429, "Limite de requisicoes do Spotify atingido. Tente novamente depois.", "UPSTREAM_429");
        }
        return SpImportResultado.falha(502,
                status == 0 ? "Falha ao consultar o Spotify." : ("Nao foi possivel importar a playlist do Spotify (HTTP " + status + ")."),
                status == 0 ? "UPSTREAM_FAILURE" : ("UPSTREAM_" + status));
    }

    static SpImportResultado importarPlaylistSpotifyAutenticado(String idPl, String accessToken) {
        if (idPl == null || !PAT_SP_PLAYLIST_ID.matcher(idPl).matches()) {
            return SpImportResultado.falha(400, "Identificador de playlist do Spotify invalido.", "INVALID_PLAYLIST");
        }
        if (accessToken == null || accessToken.trim().isEmpty()
                || accessToken.contains("\r") || accessToken.contains("\n")) {
            return SpImportResultado.falha(401, "Autorize o Spotify para importar esta playlist.", "ACCESS_TOKEN_REQUIRED");
        }
        String tok = accessToken.trim();
        String base = spApiBaseUrl;

        SpHttpResp metaResp = spHttpGet(base + "/v1/playlists/" + idPl + "?fields=name,snapshot_id", tok);
        if (metaResp.codigo != 200) return spMapearErroUpstream(metaResp.codigo);
        if (!metaResp.corpo.trim().startsWith("{")) {
            return SpImportResultado.falha(502, "Resposta invalida do Spotify.", "INVALID_RESPONSE");
        }
        String nomePl = campoTextoNivelTopo(metaResp.corpo, "name").trim();
        if (nomePl.isEmpty()) nomePl = "Playlist Spotify";
        String snapshotInicial = campoTextoNivelTopo(metaResp.corpo, "snapshot_id").trim();
        if (snapshotInicial.isEmpty()) {
            return SpImportResultado.falha(409,
                    "O Spotify nao informou a versao da playlist. Nao foi possivel validar a leitura completa.",
                    "INCOMPLETE_PLAYLIST");
        }

        java.util.List<String> faixasJson = new java.util.ArrayList<>();
        java.util.List<String> avisosJson = new java.util.ArrayList<>();
        java.util.Set<String> visitados = new java.util.HashSet<>();
        String nextUrl = base + "/v1/playlists/" + idPl + "/items?limit=50&offset=0";
        int expectedOffset = 0;
        Integer totalEsperado = null;

        for (int pag = 0; pag < 200 && nextUrl != null; pag++) {
            if (!visitados.add(nextUrl)) {
                return SpImportResultado.falha(502, "O Spotify repetiu uma pagina da playlist.", "PAGINATION_LOOP");
            }
            SpHttpResp pageResp = spHttpGet(nextUrl, tok);
            if (pageResp.codigo != 200) return spMapearErroUpstream(pageResp.codigo);
            String pageCorpo = pageResp.corpo.trim();
            if (!pageCorpo.startsWith("{")) {
                return SpImportResultado.falha(502, "Resposta invalida do Spotify.", "INVALID_RESPONSE");
            }
            if (localizarValorNivelTopo(pageCorpo, "offset") >= 0) {
                int respOffset = parseNumeroNivelTopoInt(pageCorpo, "offset");
                if (respOffset != expectedOffset) {
                    return SpImportResultado.falha(409,
                            "A posicao da pagina recebida nao corresponde a solicitada. Consulte novamente.",
                            "INCOMPLETE_PLAYLIST");
                }
            }
            if (localizarValorNivelTopo(pageCorpo, "total") >= 0) {
                String totalStr = campoNumNivelTopo(pageCorpo, "total");
                if (totalStr.isEmpty()) {
                    return SpImportResultado.falha(409,
                            "O Spotify informou uma quantidade invalida. Nao foi possivel validar a lista completa.",
                            "INCOMPLETE_PLAYLIST");
                }
                int pageTotal;
                try { pageTotal = Integer.parseInt(totalStr); }
                catch (NumberFormatException nfe) {
                    return SpImportResultado.falha(409,
                            "O Spotify informou uma quantidade invalida. Nao foi possivel validar a lista completa.",
                            "INCOMPLETE_PLAYLIST");
                }
                if (pageTotal < 0) {
                    return SpImportResultado.falha(409,
                            "O Spotify informou uma quantidade invalida. Nao foi possivel validar a lista completa.",
                            "INCOMPLETE_PLAYLIST");
                }
                if (totalEsperado != null && totalEsperado.intValue() != pageTotal) {
                    return SpImportResultado.falha(409,
                            "A quantidade da playlist mudou durante a leitura. Consulte novamente.",
                            "PLAYLIST_CHANGED");
                }
                totalEsperado = pageTotal;
            }
            int kItems = localizarValorNivelTopo(pageCorpo, "items");
            if (kItems < 0 || pageCorpo.charAt(kItems) != '[') {
                return SpImportResultado.falha(502, "Lista de faixas invalida do Spotify.", "INVALID_RESPONSE");
            }
            String itemsConteudo = blocoArrayJson(pageCorpo, "items");
            java.util.List<String> entries = dividirObjetosJson(itemsConteudo);
            for (String entry : entries) {
                faixasJson.add(spMapearFaixaItem(entry, faixasJson.size(), avisosJson));
            }

            int kNext = localizarValorNivelTopo(pageCorpo, "next");
            if (kNext < 0 || pageCorpo.regionMatches(kNext, "null", 0, 4)) {
                nextUrl = null;
            } else if (pageCorpo.charAt(kNext) == '"') {
                String rawNext = campoTextoNivelTopo(pageCorpo, "next").trim();
                if (rawNext.isEmpty()) {
                    nextUrl = null;
                } else {
                    SpNextUrl prox = spValidarNextUrlInterno(rawNext, idPl, base);
                    if (prox == null) {
                        return SpImportResultado.falha(502, "Paginacao invalida do Spotify.", "UNSAFE_PAGINATION");
                    }
                    if (prox.offset != faixasJson.size()) {
                        return SpImportResultado.falha(409,
                                "A paginacao pulou ou repetiu posicoes da playlist. Consulte novamente.",
                                "INCOMPLETE_PLAYLIST");
                    }
                    expectedOffset = prox.offset;
                    nextUrl = prox.url;
                }
            } else {
                return SpImportResultado.falha(502, "Paginacao invalida do Spotify.", "UNSAFE_PAGINATION");
            }
        }

        SpHttpResp verResp = spHttpGet(base + "/v1/playlists/" + idPl + "?fields=snapshot_id", tok);
        if (verResp.codigo != 200) return spMapearErroUpstream(verResp.codigo);
        String snapshotFinal = campoTextoNivelTopo(verResp.corpo, "snapshot_id").trim();
        if (!snapshotInicial.equals(snapshotFinal)) {
            return SpImportResultado.falha(409,
                    "A playlist mudou durante a leitura. Consulte novamente; nenhuma lista foi substituida.",
                    "PLAYLIST_CHANGED");
        }
        if (totalEsperado == null || totalEsperado.intValue() < 0 || totalEsperado.intValue() != faixasJson.size()) {
            return SpImportResultado.falha(409,
                    "A quantidade de faixas recebida nao corresponde a playlist. Consulte novamente antes de importar ou sincronizar.",
                    "INCOMPLETE_PLAYLIST");
        }

        StringBuilder out = new StringBuilder(1024);
        out.append("{\"provider\":\"spotify\",\"id\":\"").append(escaparJson(idPl)).append('"')
           .append(",\"name\":\"").append(escaparJson(nomePl)).append('"')
           .append(",\"tracks\":[").append(String.join(",", faixasJson)).append(']')
           .append(",\"warnings\":[").append(String.join(",", avisosJson)).append(']')
           .append(",\"importCompleteness\":{\"status\":\"complete\"")
           .append(",\"receivedCount\":").append(faixasJson.size())
           .append(",\"sourceCount\":").append(totalEsperado.intValue())
           .append(",\"evidence\":\"spotify-snapshot\"}}");
        return SpImportResultado.ok(out.toString());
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
            String tokenYt = ytObterTokenValido(cab.get("cookie"));
            if (ses == null || tokenYt == null || tokenYt.isEmpty()) {
                jsonErro(saida, 401, "Conecte sua conta do YouTube ou informe um canal publico (@canal) para listar playlists.");
                return;
            }
            String corpoApi = ytHttpGetJson(
                    ytApiBaseUrl + "/youtube/v3/playlists?part=snippet,contentDetails,status&mine=true&maxResults=" + YT_MAX_PLAYLISTS,
                    tokenYt);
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
    static String decodificarVisitorDataBruto(String bruto) {
        if (bruto == null || bruto.isEmpty()) return "";
        String v = bruto.trim();
        if (v.contains("\\u") || v.contains("\\/")) {
            v = desescapar(v).trim();
        }
        if (v.contains("%")) {
            try {
                v = java.net.URLDecoder.decode(v.replace("+", "%2B"), "UTF-8").trim();
            } catch (Exception ignored) { }
        }
        return v;
    }

    private String obterVisitorDataViaWebRemix() {
        HttpURLConnection c = null;
        try {
            String corpo = "{\"context\":{\"client\":{\"clientName\":\"WEB_REMIX\","
                    + "\"clientVersion\":\"1.20250219.01.00\",\"hl\":\"en\",\"gl\":\"US\"}},"
                    + "\"params\":\"EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D\",\"query\":\"music\"}";
            URL url = new URL("https://music.youtube.com/youtubei/v1/search?key=" + CHAVE_YOUTUBE + "&prettyPrint=false&alt=json");
            c = (HttpURLConnection) url.openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setConnectTimeout(5000);
            c.setReadTimeout(6000);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("User-Agent", UA_VISIONOS);
            c.setRequestProperty("Origin", "https://music.youtube.com");
            c.setRequestProperty("X-Goog-Api-Format-Version", "2");
            c.setRequestProperty("X-YouTube-Client-Name", "67");
            c.setRequestProperty("X-YouTube-Client-Version", "1.20250219.01.00");
            c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
            try (OutputStream os = c.getOutputStream()) {
                os.write(corpo.getBytes(StandardCharsets.UTF_8));
            }
            if (c.getResponseCode() != 200) return "";
            String texto;
            try (InputStream in = c.getInputStream()) {
                texto = new String(lerTudo(in), StandardCharsets.UTF_8);
            }
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("\"visitorData\"\\s*:\\s*\"([^\"]+)\"").matcher(texto);
            if (m.find()) {
                String achado = decodificarVisitorDataBruto(m.group(1));
                if (achado != null && achado.length() >= 16 && achado.length() <= 600) {
                    return achado;
                }
            }
        } catch (Exception e) {
            android.util.Log.w(TAG, "visitorData via WEB_REMIX falhou: " + e.getMessage());
        } finally {
            if (c != null) c.disconnect();
        }
        return "";
    }

    private void registrarVisitorDataLimpoSeNecessario(String textoJson) {
        if (textoJson == null || textoJson.isEmpty()) return;
        long agora = System.currentTimeMillis();
        if (!visitorData.isEmpty() && visitorData.length() <= 120 && (agora - visitorDataEm) < VISITOR_TTL_MS) return;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"visitorData\"\\s*:\\s*\"([^\"]+)\"").matcher(textoJson);
        if (!m.find()) return;
        String achado = decodificarVisitorDataBruto(m.group(1));
        if (achado == null || achado.length() < 16 || achado.length() > 120) return;
        synchronized (visitorLock) {
            visitorData = achado;
            visitorDataEm = System.currentTimeMillis();
            visitorGen++;
        }
    }

    private String obterVisitorData() {
        long agora = System.currentTimeMillis();
        if (!visitorData.isEmpty() && (agora - visitorDataEm) < VISITOR_TTL_MS) return visitorData;

        synchronized (visitorLock) {
            agora = System.currentTimeMillis();
            if (!visitorData.isEmpty() && (agora - visitorDataEm) < VISITOR_TTL_MS) return visitorData;
            String viaWebRemix = obterVisitorDataViaWebRemix();
            if (!viaWebRemix.isEmpty()) {
                visitorData = viaWebRemix;
                visitorDataEm = System.currentTimeMillis();
                visitorGen++;
                android.util.Log.i(TAG, "visitorData obtido via WEB_REMIX (" + viaWebRemix.length() + " chars)");
                return viaWebRemix;
            }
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
                        achado = decodificarVisitorDataBruto(achado);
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
                + "\"params\":\"EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D\","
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
        registrarVisitorDataLimpoSeNecessario(resposta);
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
            java.util.regex.Matcher blocoThumbs = java.util.regex.Pattern
                    .compile("\"thumbnails\"\\s*:\\s*\\[([\\s\\S]{0,1200}?)\\]").matcher(janela);
            String fonteCapa = blocoThumbs.find() ? blocoThumbs.group(1) : janela;
            java.util.regex.Matcher mc = java.util.regex.Pattern
                    .compile("\"url\"\\s*:\\s*\"(https://[^\"]+)\"").matcher(fonteCapa);
            while (mc.find()) {
                capa = mc.group(1).replace("\\/", "/");
            }

            if (itens.length() > 0) itens.append(',');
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

    private static String juntarArraysJson(String a, String b) {
        String ca = a == null ? "" : a.trim();
        String cb = b == null ? "" : b.trim();
        String corpoA = (ca.startsWith("[") && ca.endsWith("]")) ? ca.substring(1, ca.length() - 1).trim() : "";
        String corpoB = (cb.startsWith("[") && cb.endsWith("]")) ? cb.substring(1, cb.length() - 1).trim() : "";
        if (corpoA.isEmpty()) return "[" + corpoB + "]";
        if (corpoB.isEmpty()) return "[" + corpoA + "]";
        return "[" + corpoA + "," + corpoB + "]";
    }

    // -------------------------------------------------------------------------
    // A BUSCA EXPANDIDA NO ANDROID -- YouTube WEB (videoRenderer, duracao, capa)
    // -------------------------------------------------------------------------
    private String buscarYoutubeVideos(String texto) throws IOException {
        String limpo = texto == null ? "" : texto.replaceAll("\\s+", " ").trim();
        if (limpo.length() < 2) return "[]";
        if (limpo.length() > 180) limpo = limpo.substring(0, 180);
        String corpo = "{\"context\":{\"client\":{\"clientName\":\"WEB\","
                + "\"clientVersion\":\"2.20240101.00.00\",\"hl\":\"pt\",\"gl\":\"BR\"}},"
                + "\"query\":\"" + limpo.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}";

        URL url = new URL("https://www.youtube.com/youtubei/v1/search?key=" + CHAVE_YOUTUBE + "&prettyPrint=false&alt=json");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setConnectTimeout(12000);
        c.setReadTimeout(20000);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("X-Goog-Api-Format-Version", "2");
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)");

        try (OutputStream os = c.getOutputStream()) {
            os.write(corpo.getBytes(StandardCharsets.UTF_8));
        }

        int codigo = c.getResponseCode();
        if (codigo != 200) throw new IOException("www.youtube.com respondeu " + codigo);

        String resposta;
        try (InputStream in = c.getInputStream()) {
            resposta = new String(lerTudo(in), StandardCharsets.UTF_8);
        }
        return extrairVideosYoutube(resposta);
    }

    private static int parseDuracaoVideoSegundos(String texto) {
        if (texto == null) return 0;
        String limpo = texto.trim();
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("^(\\d{1,3}):(\\d{2})(?::(\\d{2}))?$").matcher(limpo);
        if (!m.find()) return 0;
        if (m.group(3) != null) {
            return Integer.parseInt(m.group(1)) * 3600
                    + Integer.parseInt(m.group(2)) * 60
                    + Integer.parseInt(m.group(3));
        }
        return Integer.parseInt(m.group(1)) * 60 + Integer.parseInt(m.group(2));
    }

    private static String extrairVideosYoutube(String json) {
        if (json == null || json.isEmpty()) return "[]";
        java.util.regex.Pattern marca = java.util.regex.Pattern.compile("\"videoRenderer\"\\s*:\\s*\\{");
        java.util.regex.Pattern pVid = java.util.regex.Pattern.compile("\"videoId\"\\s*:\\s*\"([\\w-]{11})\"");
        java.util.regex.Pattern pTitRuns = java.util.regex.Pattern.compile(
                "\"title\"\\s*:\\s*\\{\\s*\"runs\"\\s*:\\s*\\[\\s*\\{\\s*\"text\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\]){1,180})\"");
        java.util.regex.Pattern pTitSimple = java.util.regex.Pattern.compile(
                "\"title\"\\s*:\\s*\\{\\s*\"simpleText\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\]){1,180})\"");
        java.util.regex.Pattern pCanal = java.util.regex.Pattern.compile(
                "\"(?:ownerText|longBylineText|shortBylineText)\"\\s*:\\s*\\{\\s*\"runs\"\\s*:\\s*\\[\\s*\\{\\s*\"text\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\]){1,120})\"");
        java.util.regex.Pattern pLenSimple = java.util.regex.Pattern.compile(
                "\"lengthText\"\\s*:\\s*\\{[\\s\\S]{0,240}?\"simpleText\"\\s*:\\s*\"([^\"]{1,24})\"");
        java.util.regex.Pattern pViews = java.util.regex.Pattern.compile(
                "\"shortViewCountText\"\\s*:\\s*\\{[\\s\\S]{0,180}?\"simpleText\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\]){1,48})\"");
        java.util.regex.Pattern pLive = java.util.regex.Pattern.compile(
                "\"style\"\\s*:\\s*\"LIVE\"|\"label\"\\s*:\\s*\"(?:AO VIVO|LIVE)\"",
                java.util.regex.Pattern.CASE_INSENSITIVE);

        java.util.regex.Matcher m = marca.matcher(json);
        java.util.HashSet<String> vistos = new java.util.HashSet<>();
        StringBuilder itens = new StringBuilder();
        int achados = 0;

        while (m.find() && achados < 25) {
            int de = m.end();
            int ate = Math.min(json.length(), de + 6000);
            String janela = json.substring(de, ate);

            java.util.regex.Matcher mv = pVid.matcher(janela);
            if (!mv.find()) continue;
            String vid = mv.group(1);
            if (!vistos.add(vid)) continue;

            String nome = "";
            java.util.regex.Matcher mt = pTitRuns.matcher(janela);
            if (mt.find()) nome = mt.group(1);
            else {
                java.util.regex.Matcher mts = pTitSimple.matcher(janela);
                if (mts.find()) nome = mts.group(1);
            }
            nome = nome.replace("\\\"", "\"").replace("\\/", "/").trim();
            if (nome.isEmpty()) continue;

            String canal = "YouTube";
            java.util.regex.Matcher mc = pCanal.matcher(janela);
            if (mc.find()) {
                String c = mc.group(1).replace("\\\"", "\"").replace("\\/", "/").trim();
                if (!c.isEmpty()) canal = c;
            }

            boolean aoVivo = pLive.matcher(janela).find();
            int segundos = 0;
            if (!aoVivo) {
                java.util.regex.Matcher ml = pLenSimple.matcher(janela);
                if (ml.find()) {
                    String txtLen = ml.group(1).trim();
                    if ("AO VIVO".equalsIgnoreCase(txtLen) || "LIVE".equalsIgnoreCase(txtLen)) {
                        aoVivo = true;
                    } else {
                        segundos = parseDuracaoVideoSegundos(txtLen);
                    }
                }
            }

            String views = "";
            java.util.regex.Matcher mvw = pViews.matcher(janela);
            if (mvw.find()) {
                views = mvw.group(1).replace("\\\"", "\"").replace("\\/", "/").trim();
            }

            String capa = "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg";

            if (itens.length() > 0) itens.append(',');
            itens.append("{\"id\":\"ytvideo:").append(vid).append("\",")
                    .append("\"videoId\":\"").append(vid).append("\",")
                    .append("\"type\":\"videos\",")
                    .append("\"name\":\"").append(escapar(nome)).append("\",")
                    .append("\"creator\":\"").append(escapar(canal)).append("\",")
                    .append("\"durationSeconds\":").append(segundos).append(",")
                    .append("\"isLive\":").append(aoVivo ? "true" : "false").append(",")
                    .append("\"artworkUrl\":\"").append(escapar(capa)).append("\",")
                    .append("\"viewCountText\":\"").append(escapar(views)).append("\",")
                    .append("\"streamUrl\":\"ytmusic:").append(vid).append("\",")
                    .append("\"playbackType\":\"audio\",")
                    .append("\"source\":\"youtube-video\",")
                    .append("\"sourceLabel\":\"YouTube \u00b7 v\u00eddeo\",")
                    .append("\"externalUrl\":\"https://www.youtube.com/watch?v=").append(vid).append("\"}");
            achados++;
            m.region(Math.min(json.length(), de + 400), json.length());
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
    void proxyAudio(String urlAudio, String videoId, Map<String, String> cabecalhos, OutputStream saida) throws IOException {
        proxyAudio(urlAudio, videoId, false, cabecalhos, saida);
    }

    private HttpURLConnection abrirConexaoAudioUpstream(String urlStr, String rangeUpstream) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setRequestMethod("GET");
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        c.setInstanceFollowRedirects(true);
        if (rangeUpstream != null && !rangeUpstream.isEmpty()) {
            c.setRequestProperty("Range", rangeUpstream);
        }
        c.setRequestProperty("User-Agent", uaDoAudio);
        String vdAudio = visitorData;
        if (vdAudio != null && !vdAudio.isEmpty()) {
            c.setRequestProperty("X-Goog-Visitor-Id", vdAudio);
        }
        return c;
    }

    private static long extrairTotalContentRange(String contentRange) {
        if (contentRange == null || contentRange.isEmpty()) return -1L;
        int barra = contentRange.lastIndexOf('/');
        if (barra > 0 && barra + 1 < contentRange.length()) {
            String resto = contentRange.substring(barra + 1).trim();
            if (!"*".equals(resto)) {
                try {
                    long t = Long.parseLong(resto);
                    return t > 0 ? t : -1L;
                } catch (NumberFormatException ignored) { }
            }
        }
        return -1L;
    }

    void proxyAudio(String urlAudio, String videoId, boolean preferirM4a,
                    Map<String, String> cabecalhos, OutputStream saida) throws IOException {
        String rangeDoCliente = cabecalhos != null ? cabecalhos.get("range") : null;
        if (rangeDoCliente == null && cabecalhos != null) {
            rangeDoCliente = cabecalhos.get("Range");
        }
        if (rangeDoCliente != null && rangeDoCliente.trim().isEmpty()) {
            rangeDoCliente = null;
        }

        // =====================================================================
        // PEDIDO SEM `Range` (ex.: `fetch('/api/ytmusic-stream')` em `offlineAudio.save`)
        // =====================================================================
        // O `offline-audio.mjs` faz `fetch()` sem cabecalho `Range` e exige o
        // ficheiro COMPLETO numa unica resposta HTTP 200 (recusando HTTP 206
        // parcial com `Download incompleto`). Como o googlevideo exige blocos
        // fechados de 512 KiB, buscamos todos os blocos internamente e
        // entregamos um unico stream continuo `HTTP/1.1 200 OK`.
        if (rangeDoCliente == null) {
            String urlAtual = urlAudio;
            long cursor = 0L;
            long total = -1L;
            boolean cabecalhoEnviado = false;
            byte[] buf = new byte[65536];
            int blocos = 0;

            while (blocos < 512) {
                blocos++;
                long fimBloco = (total > 0L)
                        ? Math.min(cursor + 524288L - 1L, total - 1L)
                        : (cursor + 524288L - 1L);
                if (total > 0L && cursor >= total) break;
                String rangeUpstream = "bytes=" + cursor + "-" + fimBloco;

                HttpURLConnection c = null;
                try {
                    c = abrirConexaoAudioUpstream(urlAtual, rangeUpstream);
                    int codigo = c.getResponseCode();
                    for (int tentRenov = 0; tentRenov < 6 && (codigo == 401 || codigo == 403 || codigo == 410); tentRenov++) {
                        android.util.Log.i(TAG, "proxyAudio(full): " + codigo + " em bloco " + blocos + " (tent " + (tentRenov + 1) + ") -- a renovar visitorData e URL");
                        if (c != null) { c.disconnect(); c = null; }
                        invalidarVisitorData(visitorGen);
                        cacheUrlAudio.clear();
                        String nova = urlDeAudio(videoId, preferirM4a);
                        if (nova == null || nova.isEmpty()) break;
                        urlAtual = nova;
                        c = abrirConexaoAudioUpstream(urlAtual, rangeUpstream);
                        codigo = c.getResponseCode();
                    }
                    if (codigo == 416 && cursor > 0L) {
                        break;
                    }
                    if (codigo != 200 && codigo != 206 || c == null) {
                        if (!cabecalhoEnviado) {
                            jsonErro(saida, 502, "googlevideo respondeu " + codigo);
                        }
                        return;
                    }

                    String cr = c.getHeaderField("Content-Range");
                    long totalCr = extrairTotalContentRange(cr);
                    if (totalCr > 0L) total = totalCr;

                    if (!cabecalhoEnviado) {
                        String tipo = c.getContentType();
                        if (tipo == null || (!tipo.startsWith("audio") && !tipo.startsWith("video"))) {
                            tipo = "audio/mp4";
                        }
                        if (total <= 0L && codigo == 200) {
                            long cl = c.getContentLengthLong();
                            if (cl > 0L) total = cl;
                        }
                        StringBuilder sb = new StringBuilder(192);
                        sb.append("HTTP/1.1 200 OK\r\n");
                        sb.append("Content-Type: ").append(tipo).append("\r\n");
                        if (total > 0L) {
                            sb.append("Content-Length: ").append(total).append("\r\n");
                        }
                        sb.append("Accept-Ranges: bytes\r\n");
                        sb.append("Cache-Control: no-store\r\n");
                        sb.append("Connection: close\r\n\r\n");
                        saida.write(sb.toString().getBytes(StandardCharsets.UTF_8));
                        cabecalhoEnviado = true;
                    }

                    long lidosNeste = 0L;
                    try (InputStream in = c.getInputStream()) {
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            saida.write(buf, 0, n);
                            lidosNeste += n;
                        }
                    }
                    long esperadoBloco = fimBloco - cursor + 1L;
                    cursor += lidosNeste;
                    if (lidosNeste <= 0L) break;
                    if (codigo == 200) break;
                    if (total > 0L && cursor >= total) break;
                    if (total <= 0L && cr == null) break;
                    if (total <= 0L && lidosNeste < esperadoBloco) break;
                } finally {
                    if (c != null) c.disconnect();
                }
            }
            android.util.Log.i(TAG, "proxyAudio(full) enviou " + cursor + " bytes em " + blocos + " blocos");
            return;
        }

        // =====================================================================
        // PEDIDO COM `Range` (`<audio>` tag ou `Downloads.descarregarPara`)
        // =====================================================================
        long inicio = 0L;
        long fim = -1L;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("bytes=(\\d*)-(\\d*)").matcher(rangeDoCliente);
        if (m.find()) {
            if (!m.group(1).isEmpty()) inicio = Long.parseLong(m.group(1));
            if (!m.group(2).isEmpty()) fim = Long.parseLong(m.group(2));
        }

        long fimPedido = (fim >= 0L) ? fim : (inicio + 524288L - 1L);
        String rangeUpstream = "bytes=" + inicio + "-" + fimPedido;
        HttpURLConnection c = null;
        try {
            c = abrirConexaoAudioUpstream(urlAudio, rangeUpstream);
            int codigo = c.getResponseCode();
            for (int tentRenov = 0; tentRenov < 6 && (codigo == 401 || codigo == 403 || codigo == 410); tentRenov++) {
                android.util.Log.i(TAG, "proxyAudio: " + codigo + " (tent " + (tentRenov + 1) + ") -- a renovar visitorData e URL");
                if (c != null) { c.disconnect(); c = null; }
                invalidarVisitorData(visitorGen);
                cacheUrlAudio.clear();
                String nova = urlDeAudio(videoId, preferirM4a);
                if (nova == null || nova.isEmpty()) break;
                c = abrirConexaoAudioUpstream(nova, rangeUpstream);
                codigo = c.getResponseCode();
                android.util.Log.i(TAG, "proxyAudio (renovada) -> HTTP " + codigo);
            }
            if (c == null) {
                jsonErro(saida, 502, "googlevideo indisponivel apos renovacao");
                return;
            }

            String lenHeader = c.getHeaderField("Content-Length");
            android.util.Log.i(TAG, "proxyAudio -> HTTP " + codigo
                    + "  " + rangeUpstream
                    + "  len=" + lenHeader);

            if (codigo != 200 && codigo != 206) {
                jsonErro(saida, 502, "googlevideo respondeu " + codigo);
                return;
            }

            String tipo = c.getContentType();
            if (tipo == null || (!tipo.startsWith("audio") && !tipo.startsWith("video"))) tipo = "audio/mp4";
            long total = extrairTotalContentRange(c.getHeaderField("Content-Range"));

            StringBuilder sb = new StringBuilder(192);
            sb.append("HTTP/1.1 ").append(codigo == 206 ? "206 Partial Content" : "200 OK").append("\r\n");
            sb.append("Content-Type: ").append(tipo).append("\r\n");
            long fimEfetivo = (fim >= 0L)
                    ? (total > 0L ? Math.min(fim, total - 1L) : fim)
                    : Math.min(inicio + 524288L - 1L, total > 0L ? total - 1L : inicio + 524288L - 1L);
            if (codigo == 206 && total > 0L) {
                sb.append("Content-Range: bytes ").append(inicio).append("-").append(fimEfetivo).append("/").append(total).append("\r\n");
            }
            long cl = c.getContentLengthLong();
            if (cl > 0L) {
                sb.append("Content-Length: ").append(cl).append("\r\n");
            }
            sb.append("Accept-Ranges: bytes\r\n");
            sb.append("Cache-Control: no-store\r\n");
            sb.append("Connection: close\r\n\r\n");
            saida.write(sb.toString().getBytes(StandardCharsets.UTF_8));

            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[65536];
                int n;
                long enviados = 0L;
                while ((n = in.read(buf)) > 0) {
                    saida.write(buf, 0, n);
                    enviados += n;
                }
                android.util.Log.i(TAG, "proxyAudio enviou " + enviados + " bytes");
            }
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String chaveCacheUrlAudio(String videoId, boolean preferirM4a) {
        return (videoId == null ? "" : videoId.trim()) + (preferirM4a ? "|m4a" : "|any");
    }

    void invalidarUrlDeAudioCache(String videoId, boolean preferirM4a) {
        if (videoId == null || videoId.isEmpty()) return;
        cacheUrlAudio.remove(chaveCacheUrlAudio(videoId, preferirM4a));
    }

    private String urlDeAudio(String videoId) {
        return urlDeAudio(videoId, false);
    }

    private String urlDeAudio(String videoId, boolean preferirM4a) {
        if (videoId == null || videoId.isEmpty()) return null;
        String chave = chaveCacheUrlAudio(videoId, preferirM4a);
        long agora = System.currentTimeMillis();
        UrlAudioCacheada cached = cacheUrlAudio.get(chave);
        if (cached != null && cached.expiraEm > agora && cached.url != null && !cached.url.isEmpty()) {
            uaDoAudio = cached.ua;
            return cached.url;
        }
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
                    if (cacheUrlAudio.size() > 64) {
                        cacheUrlAudio.clear();
                    }
                    cacheUrlAudio.put(chave, new UrlAudioCacheada(r, c[3], System.currentTimeMillis() + URL_AUDIO_CACHE_TTL_MS));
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

    /** POST do VISIONOS em music.youtube.com e www.youtube.com com Connection: close; devolve so resposta OK. */
    private String playerConexaoNova(String corpo, String versao, String num, String ua, String vd) {
        String[] hosts = new String[]{"music.youtube.com", "www.youtube.com"};
        for (int rodada = 0; rodada < 2; rodada++) {
            for (String host : hosts) {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL("https://" + host + "/youtubei/v1/player?key=" + CHAVE_YOUTUBE + "&prettyPrint=false&alt=json").openConnection();
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setRequestProperty("Connection", "close");
                    c.setRequestProperty("Content-Type", "application/json");
                    c.setRequestProperty("User-Agent", ua);
                    c.setRequestProperty("X-YouTube-Client-Name", num);
                    c.setRequestProperty("X-YouTube-Client-Version", versao);
                    c.setRequestProperty("Origin", "https://music.youtube.com");
                    if (!vd.isEmpty()) c.setRequestProperty("X-Goog-Visitor-Id", vd);
                    c.setRequestProperty("X-Goog-Api-Format-Version", "2");
                    c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
                    try (OutputStream os = c.getOutputStream()) {
                        os.write(corpo.getBytes(StandardCharsets.UTF_8));
                    }
                    if (c.getResponseCode() != 200) continue;
                    String r;
                    try (InputStream in = c.getInputStream()) {
                        r = new String(lerTudo(in), StandardCharsets.UTF_8);
                    }
                    boolean bloqueado = r.contains("\"LOGIN_REQUIRED\"");
                    android.util.Log.i(TAG, "player VISIONOS resgate conexao nova (" + host + ") -> " + (bloqueado ? "LOGIN_REQUIRED" : "ok"));
                    if (!bloqueado) return r;
                } catch (Exception e) {
                    android.util.Log.w(TAG, "resgate VISIONOS (" + host + ") falhou: " + e.getMessage());
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        }
        return null;
    }

    private String player(String videoId, String nome, String versao, String num, String ua,
                          boolean preferirM4a, boolean podeRenovar) throws IOException {
        String vd = obterVisitorData();
        int genUsada = visitorGen;
        String ctxExtra = vd.isEmpty() ? "" : ",\"visitorData\":\"" + escaparJson(vd) + "\"";
        if ("VISIONOS".equals(nome)) {
            ctxExtra += ",\"deviceMake\":\"Apple\",\"deviceModel\":\"RealityDevice17,1\""
                    + ",\"osName\":\"visionOS\",\"osVersion\":\"26.5.23O471\"";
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
        if ("VISIONOS".equals(nome)) {
            c.setRequestProperty("Origin", "https://music.youtube.com");
        }
        if (!vd.isEmpty()) c.setRequestProperty("X-Goog-Visitor-Id", vd);
        c.setRequestProperty("X-Goog-Api-Format-Version", "2");
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");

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
        // Conexao reutilizada marcada pelo BotGuard devolve LOGIN_REQUIRED em toda
        // chamada; outro host abre conexao nova (medido no PC: 31/32 resgatadas).
        if ("VISIONOS".equals(nome) && resposta.contains("\"LOGIN_REQUIRED\"")) {
            String resgate = playerConexaoNova(corpo, versao, num, ua, vd);
            if (resgate != null) resposta = resgate;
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
            int ate = Math.min(resposta.length(), de + 2600);
            int proxItag = resposta.indexOf("\"itag\"", de);
            if (proxItag > de && proxItag < ate) ate = proxItag;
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
    // ONDA 18 — FILTRO DE PLATAFORMAS, HEARTHIS, AUDIUS, ITUNES E SPOTIFY PKCE
    // =========================================================================
    private static final java.util.Map<String, String> hearthisStreamCache =
            new java.util.concurrent.ConcurrentHashMap<>();

    private static java.util.Set<String> parseFontesBuscaAndroid(String raw) {
        java.util.Set<String> out = new java.util.LinkedHashSet<>();
        if (raw == null || raw.trim().isEmpty()) return out;
        for (String part : raw.split("[,\\s]+")) {
            String k = part.trim().toLowerCase(Locale.ROOT).replaceAll("^@+", "");
            if (k.isEmpty()) continue;
            if ("all".equals(k) || "todas".equals(k) || "tudo".equals(k)) {
                out.clear();
                return out;
            }
            if ("yt".equals(k) || "ytm".equals(k) || "youtube-music".equals(k)) out.add("youtube-music");
            else if ("ytv".equals(k) || "video".equals(k) || "videos".equals(k) || "youtube-video".equals(k)) out.add("youtube-video");
            else if ("sp".equals(k) || "spotify".equals(k)) out.add("spotify");
            else if ("dz".equals(k) || "deezer".equals(k)) out.add("deezer");
            else if ("au".equals(k) || "audius".equals(k)) out.add("audius");
            else if ("ht".equals(k) || "hearthis".equals(k) || "hearthis.at".equals(k)) out.add("hearthis");
            else if ("it".equals(k) || "itunes".equals(k) || "apple".equals(k)) out.add("itunes");
            else if ("ia".equals(k) || "archive".equals(k) || "internet-archive".equals(k)) out.add("internet-archive");
            else if ("radio".equals(k) || "rd".equals(k) || "radio-browser".equals(k)) out.add("radio-browser");
            else if ("sc".equals(k) || "soundcloud".equals(k)) out.add("soundcloud");
            else if ("bc".equals(k) || "bandcamp".equals(k)) out.add("bandcamp");
        }
        return out;
    }

    private static boolean ehUrlHearthisSegura(String raw) {
        if (raw == null || raw.trim().isEmpty()) return false;
        try {
            java.net.URI u = new java.net.URI(raw.trim());
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getUserInfo() != null) return false;
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
            return host.matches("^(?:[a-z0-9-]+\\.)*hearthis\\.(?:at|cn)$");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private String httpGetJsonCurto(String urlStr, String authBearer, int timeoutMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
        c.setRequestMethod("GET");
        c.setConnectTimeout(timeoutMs);
        c.setReadTimeout(timeoutMs);
        c.setRequestProperty("User-Agent", "Roquetify/5.2.9");
        c.setRequestProperty("Accept", "application/json");
        if (authBearer != null && !authBearer.isEmpty()) {
            c.setRequestProperty("Authorization", "Bearer " + authBearer);
        }
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code);
            try (InputStream in = c.getInputStream()) {
                return new String(lerTudo(in), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    private String buscarAudiusJava(String consulta, int limite) throws IOException {
        String host = obterHostAudius();
        String corpo = httpGetJsonCurto(host + "/v1/tracks/search?query=" + urlEnc(consulta) + "&limit=" + limite + "&app_name=Roquetify", null, 5000);
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            org.json.JSONArray data = new org.json.JSONObject(corpo).optJSONArray("data");
            if (data != null) {
                for (int i = 0; i < data.length() && out.length() < limite; i++) {
                    org.json.JSONObject t = data.optJSONObject(i);
                    if (t == null) continue;
                    String id = t.optString("id", "").trim();
                    String title = t.optString("title", "").trim();
                    if (id.isEmpty() || title.isEmpty()) continue;
                    org.json.JSONObject user = t.optJSONObject("user");
                    String artist = user != null ? user.optString("name", "Audius").trim() : "Audius";
                    org.json.JSONObject art = t.optJSONObject("artwork");
                    String capa = art != null ? art.optString("480x480", art.optString("150x150", "")) : "";
                    int dur = t.optInt("duration", 0);
                    org.json.JSONObject item = new org.json.JSONObject();
                    item.put("id", "audius:" + id);
                    item.put("remoteId", id);
                    item.put("type", "tracks");
                    item.put("name", title);
                    item.put("creator", artist.isEmpty() ? "Audius" : artist);
                    item.put("artworkUrl", capa);
                    item.put("streamUrl", "/api/music-stream/" + urlEncPath(id));
                    item.put("playbackType", "audio");
                    item.put("playbackScope", "full");
                    item.put("seekable", true);
                    item.put("durationSeconds", Math.max(0, dur));
                    item.put("source", "audius");
                    item.put("sourceLabel", "Audius");
                    item.put("tone", "#cc0fe0");
                    out.put(item);
                }
            }
        } catch (Throwable ignored) { }
        return out.toString();
    }

    private String buscarHearthisJava(String consulta, int limite) throws IOException {
        String corpo = httpGetJsonCurto("https://api-v2.hearthis.at/search?t=" + urlEnc(consulta) + "&page=1&count=" + Math.min(20, Math.max(1, limite)), null, 5000);
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            org.json.JSONArray arr = new org.json.JSONArray(corpo);
            for (int i = 0; i < arr.length() && out.length() < limite; i++) {
                org.json.JSONObject t = arr.optJSONObject(i);
                if (t == null) continue;
                String id = t.optString("id", "").replaceAll("[^0-9]", "");
                String title = t.optString("title", "").trim();
                String sUrl = t.optString("stream_url", "").trim();
                if (id.isEmpty() || title.isEmpty() || !ehUrlHearthisSegura(sUrl)) continue;
                if ("1".equals(t.optString("private", "0"))) continue;
                int dur = 0;
                try { dur = Integer.parseInt(t.optString("duration", "0").trim()); } catch (Throwable ignored) { }
                if ("1".equals(t.optString("preview", "0")) && dur > 0 && dur <= 45) continue;
                org.json.JSONObject user = t.optJSONObject("user");
                String artist = user != null ? user.optString("username", "Hearthis").trim() : "Hearthis";
                String capa = t.optString("artwork_url_retina", t.optString("artwork_url", t.optString("thumb", "")));
                hearthisStreamCache.put(id, sUrl);
                org.json.JSONObject item = new org.json.JSONObject();
                item.put("id", "hearthis:" + id);
                item.put("remoteId", id);
                item.put("type", "tracks");
                item.put("name", title);
                item.put("creator", artist.isEmpty() ? "Hearthis" : artist);
                item.put("artworkUrl", capa);
                item.put("streamUrl", "/api/hearthis-stream?id=" + urlEnc(id));
                item.put("playbackType", "audio");
                item.put("playbackScope", "full");
                item.put("seekable", true);
                item.put("durationSeconds", Math.max(0, dur));
                item.put("source", "hearthis");
                item.put("sourceLabel", "Hearthis.at");
                item.put("tone", "#f05a28");
                out.put(item);
            }
        } catch (Throwable ignored) { }
        return out.toString();
    }

    private void tratarHearthisStream(String rawId, String rangeHeader, OutputStream saida) throws IOException {
        String id = rawId == null ? "" : rawId.replaceAll("[^0-9]", "");
        if (id.isEmpty()) { jsonErro(saida, 400, "Faixa Hearthis invalida."); return; }
        String sUrl = hearthisStreamCache.get(id);
        if (!ehUrlHearthisSegura(sUrl)) {
            try {
                String body = httpGetJsonCurto("https://api-v2.hearthis.at/" + id + "/", null, 5000);
                sUrl = new org.json.JSONObject(body).optString("stream_url", "").trim();
                if (ehUrlHearthisSegura(sUrl)) hearthisStreamCache.put(id, sUrl);
            } catch (Throwable ignored) { sUrl = null; }
        }
        if (!ehUrlHearthisSegura(sUrl)) { jsonErro(saida, 502, "Hearthis indisponivel."); return; }
        HttpURLConnection c = (HttpURLConnection) new URL(sUrl).openConnection();
        c.setRequestMethod("GET");
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "Roquetify/5.2.9");
        if (rangeHeader != null && !rangeHeader.trim().isEmpty()) {
            c.setRequestProperty("Range", rangeHeader.trim());
        }
        try {
            int code = c.getResponseCode();
            if (code != 200 && code != 206) { jsonErro(saida, 502, "Hearthis HTTP " + code); return; }
            String ct = c.getContentType();
            if (ct == null || ct.isEmpty()) ct = "audio/mpeg";
            String cr = c.getHeaderField("Content-Range");
            long cl = c.getContentLengthLong();
            StringBuilder hdr = new StringBuilder();
            hdr.append("HTTP/1.1 ").append(code == 206 ? "206 Partial Content" : "200 OK").append("\r\n");
            hdr.append("Content-Type: ").append(ct).append("\r\n");
            hdr.append("Accept-Ranges: bytes\r\n");
            if (cr != null && !cr.isEmpty()) hdr.append("Content-Range: ").append(cr).append("\r\n");
            if (cl >= 0) hdr.append("Content-Length: ").append(cl).append("\r\n");
            hdr.append("Connection: close\r\n\r\n");
            saida.write(hdr.toString().getBytes(StandardCharsets.UTF_8));
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) { saida.write(buf, 0, n); }
            }
            saida.flush();
        } finally {
            c.disconnect();
        }
    }

    private String buscarItunesJava(String consulta, int limite) throws IOException {
        String corpo = httpGetJsonCurto("https://itunes.apple.com/search?term=" + urlEnc(consulta) + "&media=music&entity=song&limit=" + limite, null, 5000);
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            org.json.JSONArray res = new org.json.JSONObject(corpo).optJSONArray("results");
            if (res != null) {
                for (int i = 0; i < res.length() && out.length() < limite; i++) {
                    org.json.JSONObject r = res.optJSONObject(i);
                    if (r == null) continue;
                    String id = String.valueOf(r.optLong("trackId", 0L));
                    String title = r.optString("trackName", "").trim();
                    String artist = r.optString("artistName", "").trim();
                    if ("0".equals(id) || title.isEmpty() || artist.isEmpty()) continue;
                    String art = r.optString("artworkUrl100", "").replace("100x100bb", "600x600bb");
                    org.json.JSONObject item = new org.json.JSONObject();
                    item.put("id", "itunes:" + id);
                    item.put("remoteId", id);
                    item.put("type", "tracks");
                    item.put("name", title);
                    item.put("creator", artist);
                    item.put("artworkUrl", art);
                    item.put("streamUrl", "resolve:" + id);
                    item.put("playbackType", "youtube-resolve");
                    item.put("fullOnly", true);
                    item.put("durationSeconds", Math.max(0, (int) Math.round(r.optLong("trackTimeMillis", 0L) / 1000.0)));
                    item.put("source", "itunes");
                    item.put("sourceLabel", "iTunes \u00b7 resolver ao tocar");
                    item.put("tone", "#fa57c1");
                    out.put(item);
                }
            }
        } catch (Throwable ignored) { }
        return out.toString();
    }

    private String buscarSpotifyJava(String consulta, String token, int limite) throws IOException {
        String corpo = httpGetJsonCurto("https://api.spotify.com/v1/search?q=" + urlEnc(consulta)
                + "&type=track&limit=" + Math.min(10, Math.max(1, limite)) + "&market=BR", token, 5000);
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            org.json.JSONObject tracks = new org.json.JSONObject(corpo).optJSONObject("tracks");
            org.json.JSONArray arr = tracks != null ? tracks.optJSONArray("items") : null;
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    org.json.JSONObject t = arr.optJSONObject(i);
                    if (t == null) continue;
                    String id = t.optString("id", "").trim();
                    String title = t.optString("name", "").trim();
                    org.json.JSONArray arts = t.optJSONArray("artists");
                    String firstArtist = "";
                    org.json.JSONArray artistNames = new org.json.JSONArray();
                    if (arts != null) {
                        for (int j = 0; j < arts.length(); j++) {
                            org.json.JSONObject a = arts.optJSONObject(j);
                            String nm = a != null ? a.optString("name", "").trim() : "";
                            if (!nm.isEmpty()) {
                                if (firstArtist.isEmpty()) firstArtist = nm;
                                artistNames.put(nm);
                            }
                        }
                    }
                    if (id.isEmpty() || title.isEmpty() || firstArtist.isEmpty()) continue;
                    org.json.JSONObject ext = t.optJSONObject("external_ids");
                    String isrc = ext != null ? ext.optString("isrc", "").trim() : "";
                    String capa = "";
                    org.json.JSONObject alb = t.optJSONObject("album");
                    org.json.JSONArray imgs = alb != null ? alb.optJSONArray("images") : null;
                    if (imgs != null && imgs.length() > 0) {
                        capa = imgs.optJSONObject(0) != null ? imgs.optJSONObject(0).optString("url", "") : "";
                    }
                    org.json.JSONObject item = new org.json.JSONObject();
                    item.put("id", "spotify:" + id);
                    item.put("remoteId", "spotify:track:" + id);
                    item.put("type", "tracks");
                    item.put("name", title);
                    item.put("creator", firstArtist);
                    if (artistNames.length() > 1) item.put("artistNames", artistNames);
                    item.put("artworkUrl", capa);
                    item.put("streamUrl", "resolve:" + (isrc.isEmpty() ? id : isrc));
                    item.put("playbackType", "youtube-resolve");
                    item.put("fullOnly", true);
                    item.put("durationSeconds", Math.max(0, (int) Math.round(t.optLong("duration_ms", 0L) / 1000.0)));
                    item.put("source", "spotify");
                    item.put("sourceLabel", "Spotify \u00b7 resolver ao tocar");
                    item.put("tone", "#1ed760");
                    if (!isrc.isEmpty()) item.put("isrc", isrc);
                    out.put(item);
                }
            }
        } catch (Throwable ignored) { }
        return out.toString();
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
        java.util.regex.Pattern.compile("(?i)\\btribut[eo]\\b"),
        ColecaoMusical.PAT_VERSAO_ESTILO_ALTERADA
    };

    private static java.util.Set<Integer> classesDeVariante(String textoBruto) {
        java.util.Set<Integer> set = new java.util.HashSet<>();
        if (textoBruto == null || textoBruto.isEmpty()) return set;
        for (int i = 0; i < PAT_VARIANTES.length; i++) {
            if (PAT_VARIANTES[i].matcher(textoBruto).find()) set.add(i);
        }
        return set;
    }

    private static final java.util.regex.Pattern PAT_MARCADORES_SEQUENCIA_TITULO =
            java.util.regex.Pattern.compile(
                    "(?iu)\\b(?:(?:original|album|single|deluxe)\\s+version"
                    + "|ver(?:s[a\\u00e3]o|sion|\\.)?\\s*[1-9]\\d*(?:\\.0)?"
                    + "|v\\.?\\s*[1-9]\\d*(?:\\.0)?"
                    + "|(?:pt\\.?|part(?:e)?)\\s*(?:[1-9]\\d*|x|ix|viii|vii|vi|v|iv|iii|ii|i))\\b"
                    + "|(?:^|[^.\\d])[2-9]\\.0\\b"
            );

    static String deduplicarCreditosArtista(String artista) {
        if (artista == null) return "";
        String t = artista.trim();
        if (t.isEmpty() || (t.indexOf(',') < 0 && t.indexOf(';') < 0)) return t;
        String[] partes = t.split("\\s*[,;]+\\s*");
        java.util.List<String> unicos = new java.util.ArrayList<>();
        java.util.Set<String> vistos = new java.util.HashSet<>();
        for (String p : partes) {
            String limpo = p.trim();
            String chave = normalizarTexto(limpo);
            if (!limpo.isEmpty() && !chave.isEmpty() && vistos.add(chave)) {
                unicos.add(limpo);
            }
        }
        if (unicos.isEmpty()) return t;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < unicos.size(); i++) {
            if (i > 0) sb.append(", ");
            sb.append(unicos.get(i));
        }
        return sb.toString();
    }

    static boolean temPalavrasObrigatoriasDeTitulo(String tituloPedido, String candNomeBruto) {
        String limpo = limparRuidoDeTitulo(tituloPedido);
        String trab = limpo;
        for (java.util.regex.Pattern pat : PAT_VARIANTES) {
            trab = pat.matcher(trab).replaceAll(" ");
        }
        trab = PAT_MARCADORES_SEQUENCIA_TITULO.matcher(trab).replaceAll(" ");
        String trabNorm = normalizarTexto(trab);
        String titNorm = normalizarTexto(limpo);
        if (trabNorm.isEmpty()) trabNorm = titNorm;
        if (trabNorm.isEmpty()) return true;

        String nomeNorm = normalizarTexto(limparRuidoDeTitulo(candNomeBruto));
        String brutoNorm = normalizarTexto(candNomeBruto);
        String espacoCand = " " + nomeNorm + " " + brutoNorm + " ";

        java.util.Set<String> palavrasSig = new java.util.LinkedHashSet<>();
        for (String p : trabNorm.split(" ")) {
            if (p.length() >= 2) palavrasSig.add(p);
        }
        if (palavrasSig.isEmpty()) {
            return espacoCand.contains(" " + trabNorm + " ");
        }
        int achadas = 0;
        for (String p : palavrasSig) {
            if (espacoCand.contains(" " + p + " ")) achadas++;
        }
        int total = palavrasSig.size();
        int minimo = (total <= 3) ? total : (int) Math.ceil(total * 0.75);
        return achadas >= minimo;
    }

    private static boolean artistaCasaComCanal(String artNorm, String quemNorm) {
        if (artNorm == null || artNorm.isEmpty() || quemNorm == null || quemNorm.isEmpty()) return false;
        String compactArt = artNorm.replace(" ", "");
        String compactQuem = quemNorm.replace(" ", "");
        return (" " + quemNorm + " ").contains(" " + artNorm + " ")
                || (compactArt.length() >= 3 && (compactQuem.equals(compactArt)
                || compactQuem.equals(compactArt + "vevo")
                || compactQuem.equals(compactArt + "topic")
                || compactQuem.equals(compactArt + "official")
                || compactQuem.equals(compactArt + "oficial")));
    }

    static int pontuarCandidatoResolve(String obj, String titulo, String artista,
                                       int duracaoEsperada, boolean emIsrc) {
        String candNomeBruto = campoStr(obj, "name");
        String candQuemBruto = campoStr(obj, "creator");
        String nomeNorm = normalizarTexto(limparRuidoDeTitulo(candNomeBruto));
        String quemNorm = normalizarTexto(candQuemBruto);
        String titNorm = normalizarTexto(limparRuidoDeTitulo(titulo));
        String artDedup = deduplicarCreditosArtista(artista);
        String artNorm = normalizarTexto(artDedup);
        String artLeadNorm = normalizarTexto(artistaPrincipalParaLetra(artDedup));

        int nota = emIsrc ? 35 : 0;
        if (!ColecaoMusical.versoesCompativeis(titulo, candNomeBruto)) {
            nota -= 260;
        } else if (!ColecaoMusical.extrairMarcadorDeSequencia(titulo).isEmpty()
                || ColecaoMusical.temVersaoEstiloAlterada(titulo)) {
            nota += 35;
        }
        if (!artNorm.isEmpty()) {
            if (artistaCasaComCanal(artNorm, quemNorm)
                    || (!artLeadNorm.isEmpty() && artistaCasaComCanal(artLeadNorm, quemNorm))) {
                nota += 55;
            } else if ((" " + nomeNorm + " ").contains(" " + artNorm + " ")
                    || (!artLeadNorm.isEmpty() && (" " + nomeNorm + " ").contains(" " + artLeadNorm + " "))) {
                nota += 25;
            }
        }
        if (!titNorm.isEmpty()) {
            if (!temPalavrasObrigatoriasDeTitulo(titulo, candNomeBruto)) {
                nota -= 200;
            }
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

    private static String limparArtistaParaLetra(String artista) {
        if (artista == null) return "";
        String t = artista.replaceAll("\\s+", " ").trim();
        if (t.isEmpty()) return "";
        if (t.matches("(?i)^@[a-z0-9._-]{2,}$")) {
            t = t.substring(1).replaceAll("[._-]+", " ").trim();
        }
        String ant = "";
        while (!t.equals(ant)) {
            ant = t;
            t = t.replaceAll("(?i)\\s*(?:[-\\u2013\\u2014|]\\s*topic|official\\s+artist\\s+channel|official\\s+channel|canal\\s+oficial|oficial|official)$", "").trim();
        }
        if (t.length() > 6 && t.matches("(?i)^[a-z0-9\\s]{3,}VEVO$")) {
            String semVevo = t.substring(0, t.length() - 4).trim();
            if (semVevo.length() >= 3) t = semVevo;
        }
        return t.replaceAll("\\s+", " ").trim();
    }

    private static String artistaPrincipalParaLetra(String artista) {
        String limpo = limparArtistaParaLetra(artista);
        if (limpo.isEmpty()) return "";
        String[] semFeat = limpo.split("(?i)\\s+(?:feat\\.?|ft\\.?|featuring|part\\.?|participa[c\\u00e7][a\\u00e3]o|with|vs\\.?)\\s+");
        String base = semFeat.length > 0 ? semFeat[0].trim() : limpo;
        String[] partes = base.split("\\s*[,;&/]\\s*");
        String principal = partes.length > 0 ? partes[0].trim() : base;
        return principal.length() >= 2 ? principal : limpo;
    }

    private static final java.util.regex.Pattern PAT_VARIANTE_AO_VIVO_PAREN =
            java.util.regex.Pattern.compile("(?iu)\\s*[\\(\\[]\\s*(?:ao\\s+vivo|live|ac[u\\u00fa]stico|acoustic|unplugged)[^\\)\\]]*[\\)\\]]");
    private static final java.util.regex.Pattern PAT_VARIANTE_AO_VIVO_SUFIXO =
            java.util.regex.Pattern.compile("(?iu)\\s+[-\\u2013\\u2014/:]\\s*(?:ao\\s+vivo|live|ac[u\\u00fa]stico|acoustic|unplugged)\\b.*$");

    /** Remove marcadores `(Ao Vivo)`, `(Live)`, `(Acustico)` para fallback de letra de estudio. */
    static String removerVarianteAoVivoParaLetra(String titulo) {
        if (titulo == null || titulo.isEmpty()) return "";
        String t = PAT_VARIANTE_AO_VIVO_PAREN.matcher(titulo).replaceAll(" ");
        t = PAT_VARIANTE_AO_VIVO_SUFIXO.matcher(t).replaceAll("");
        t = limparTituloCanonica(t).replaceAll("\\s+", " ").trim();
        return t;
    }

    private static String guardarCacheLetra(String chave, String json, boolean positiva) {
        if (chave == null || chave.isEmpty() || json == null) return json;
        long ttl = positiva ? CACHE_LETRA_TTL_MS : CACHE_LETRA_NEGATIVO_TTL_MS;
        synchronized (cacheLetras) {
            cacheLetras.put(chave, new EntradaCacheJson(json, System.currentTimeMillis() + ttl));
        }
        return json;
    }

    private static boolean lrclibJsonCompativelComSequencia(String corpoObj, String tituloPedido) {
        if (corpoObj == null || corpoObj.isEmpty()) return false;
        String candTit = campoStr(corpoObj, "trackName");
        if (candTit.isEmpty()) candTit = campoStr(corpoObj, "name");
        if (candTit.isEmpty()) return true;
        return ColecaoMusical.sequenciasCompativeis(tituloPedido, candTit);
    }

    private String letra(String artista, String titulo, String album, int duracao) {
        String bruto = titulo == null ? "" : titulo.trim();
        if (bruto.isEmpty()) return "{\"lyrics\":null}";
        String artChave = (artista == null ? "" : artista.trim()).toLowerCase(Locale.ROOT);
        String albChave = (album == null ? "" : album.trim()).toLowerCase(Locale.ROOT);
        int durNorm = Math.max(0, duracao);
        String chaveCache = artChave + "|" + bruto.toLowerCase(Locale.ROOT) + "|" + albChave + "|" + durNorm;
        long agoraInicio = System.currentTimeMillis();
        synchronized (cacheLetras) {
            EntradaCacheJson hit = cacheLetras.get(chaveCache);
            if (hit != null) {
                if (hit.expiraEm > agoraInicio) {
                    return hit.json;
                }
                cacheLetras.remove(chaveCache);
            }
        }

        String artistaLimpo = limparArtistaParaLetra(artista);
        String artistaUso = artistaLimpo.isEmpty() ? (artista == null ? "" : artista.trim()) : artistaLimpo;
        String artistaLead = artistaPrincipalParaLetra(artistaUso);
        String semArtista = removerPrefixoArtista(bruto, artistaUso);
        String limpo = limparTituloCanonica(semArtista);
        boolean temFallbackLimpo = !limpo.isEmpty() && !limpo.equalsIgnoreCase(bruto);
        String baseLimpo = !limpo.isEmpty() ? limpo : bruto;
        String estudio = removerVarianteAoVivoParaLetra(baseLimpo);
        boolean temFallbackEstudio = !estudio.isEmpty()
                && !estudio.equalsIgnoreCase(baseLimpo)
                && !estudio.equalsIgnoreCase(bruto);

        long prazoLrcLib = agoraInicio + 8500L;
        boolean houveRespostaHttp = false;
        boolean sobrecarregado = false;

        // 1. lrclib /api/get com titulo bruto (somente quando artista nao esta vazio)
        if (!artistaUso.isEmpty()) {
            RespostaHttp r1 = pedirLrcLibGet(artistaUso, bruto, album, durNorm);
            if (r1.codigo > 0) houveRespostaHttp = true;
            if (r1.codigo == 200 && r1.corpo != null && lrclibJsonCompativelComSequencia(r1.corpo, bruto)) {
                String l = letraDoJsonDoLrcLib(r1.corpo);
                if (l != null) return guardarCacheLetra(chaveCache, l, true);
            }
            sobrecarregado = (r1.codigo == 503);
            if ((r1.codigo == 404 || (r1.codigo == 200 && !lrclibJsonCompativelComSequencia(r1.corpo, bruto)))
                    && album != null && !album.isEmpty() && System.currentTimeMillis() < prazoLrcLib) {
                RespostaHttp r1b = pedirLrcLibGet(artistaUso, bruto, "", durNorm);
                if (r1b.codigo > 0) houveRespostaHttp = true;
                if (r1b.codigo == 200 && r1b.corpo != null && lrclibJsonCompativelComSequencia(r1b.corpo, bruto)) {
                    String l = letraDoJsonDoLrcLib(r1b.corpo);
                    if (l != null) return guardarCacheLetra(chaveCache, l, true);
                }
                if (r1b.codigo == 503) sobrecarregado = true;
                r1 = r1b;
            }
            if ((r1.codigo == 404 || (r1.codigo == 200 && !lrclibJsonCompativelComSequencia(r1.corpo, bruto)))
                    && durNorm > 0 && !sobrecarregado && System.currentTimeMillis() < prazoLrcLib) {
                RespostaHttp r1c = pedirLrcLibGet(artistaUso, bruto, "", 0);
                if (r1c.codigo > 0) houveRespostaHttp = true;
                if (r1c.codigo == 200 && r1c.corpo != null && lrclibJsonCompativelComSequencia(r1c.corpo, bruto)) {
                    String l = letraDoJsonDoLrcLib(r1c.corpo);
                    if (l != null) return guardarCacheLetra(chaveCache, l, true);
                }
                if (r1c.codigo == 503) sobrecarregado = true;
                r1 = r1c;
            }

            // 1b. Fallback em /api/get com titulo limpo se o bruto falhou
            if (!sobrecarregado && temFallbackLimpo && System.currentTimeMillis() < prazoLrcLib) {
                RespostaHttp r2 = pedirLrcLibGet(artistaUso, limpo, "", durNorm);
                if (r2.codigo > 0) houveRespostaHttp = true;
                if (r2.codigo == 200 && r2.corpo != null && lrclibJsonCompativelComSequencia(r2.corpo, bruto)) {
                    String l = letraDoJsonDoLrcLib(r2.corpo);
                    if (l != null) return guardarCacheLetra(chaveCache, l, true);
                }
                if (r2.codigo == 503) sobrecarregado = true;
                if (r2.codigo == 404 && durNorm > 0 && !sobrecarregado && System.currentTimeMillis() < prazoLrcLib) {
                    RespostaHttp r2b = pedirLrcLibGet(artistaUso, limpo, "", 0);
                    if (r2b.codigo > 0) houveRespostaHttp = true;
                    if (r2b.codigo == 200 && r2b.corpo != null && lrclibJsonCompativelComSequencia(r2b.corpo, bruto)) {
                        String l = letraDoJsonDoLrcLib(r2b.corpo);
                        if (l != null) return guardarCacheLetra(chaveCache, l, true);
                    }
                    if (r2b.codigo == 503) sobrecarregado = true;
                }
            }

            // 1c. Fallback de versao de estudio (sem `(Ao Vivo)` / `(Acustico)` / `(Live)`)
            if (!sobrecarregado && temFallbackEstudio && System.currentTimeMillis() < prazoLrcLib) {
                RespostaHttp rEst = pedirLrcLibGet(artistaUso, estudio, "", 0);
                if (rEst.codigo > 0) houveRespostaHttp = true;
                if (rEst.codigo == 200 && rEst.corpo != null && lrclibJsonCompativelComSequencia(rEst.corpo, estudio)) {
                    String l = letraDoJsonDoLrcLib(rEst.corpo);
                    if (l != null) return guardarCacheLetra(chaveCache, l, true);
                }
                if (rEst.codigo == 503) sobrecarregado = true;
            }
        }

        // 2. lrclib /api/search estruturado (sem `q`) SOMENTE quando nao houve 503
        String encontrada = null;
        if (!sobrecarregado && System.currentTimeMillis() < prazoLrcLib) {
            encontrada = letraDoLrcLibPorBusca(artistaUso, bruto, durNorm);
            if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
            if (temFallbackLimpo && System.currentTimeMillis() < prazoLrcLib) {
                encontrada = letraDoLrcLibPorBusca(artistaUso, limpo, durNorm);
                if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
            }
            if (!artistaLead.isEmpty() && !artistaLead.equalsIgnoreCase(artistaUso)
                    && System.currentTimeMillis() < prazoLrcLib) {
                encontrada = letraDoLrcLibPorBusca(artistaLead, temFallbackLimpo ? limpo : bruto, durNorm);
                if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
            }
            if (temFallbackEstudio && System.currentTimeMillis() < prazoLrcLib) {
                String artEst = !artistaLead.isEmpty() ? artistaLead : artistaUso;
                encontrada = letraDoLrcLibPorBusca(artEst, estudio, 0);
                if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
            }
        }

        // 2a. Split "Artista Real - Titulo Real" no titulo (uploaders/canais YT)
        String splitArtista = "";
        String splitTitulo = "";
        if (baseLimpo != null && !baseLimpo.isEmpty()) {
            String normDash = baseLimpo.replace('\u2013', '-').replace('\u2014', '-');
            int sep = normDash.indexOf(" - ");
            if (sep >= 2 && sep + 3 < baseLimpo.length()) {
                splitArtista = limparArtistaParaLetra(baseLimpo.substring(0, sep).trim());
                splitTitulo = limparTituloCanonica(baseLimpo.substring(sep + 3).trim());
            }
        }
        if (encontrada == null && !sobrecarregado && !splitArtista.isEmpty() && !splitTitulo.isEmpty()
                && !splitArtista.equalsIgnoreCase(splitTitulo) && System.currentTimeMillis() < prazoLrcLib) {
            encontrada = letraDoLrcLibPorBusca(splitArtista, splitTitulo, durNorm);
            if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
        }

        // 2b. Fallback LRCLIB apenas por titulo limpo + duracao (para uploaders/handles YT ou busca manual sem artista)
        if (encontrada == null && !sobrecarregado && System.currentTimeMillis() < prazoLrcLib) {
            String normBase = normalizarTextoMusical(baseLimpo);
            int numPalavras = normBase.isEmpty() ? 0 : normBase.split(" ").length;
            if (numPalavras >= 2 || baseLimpo.length() >= 10) {
                encontrada = lrclibSearchPorTituloEDuracao(baseLimpo, durNorm);
                if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
            }
            if ((artista == null || artista.trim().isEmpty() || ehProvavelUploaderHandle(artista))
                    && !splitTitulo.isEmpty() && System.currentTimeMillis() < prazoLrcLib) {
                String subNorm = normalizarTextoMusical(splitTitulo);
                int subPalavras = subNorm.isEmpty() ? 0 : subNorm.split(" ").length;
                if (!splitTitulo.equalsIgnoreCase(baseLimpo)
                        && !contemVariantePreservada(subNorm)
                        && (subPalavras >= 2 || splitTitulo.length() >= 10)) {
                    encontrada = lrclibSearchPorTituloEDuracao(splitTitulo, durNorm);
                    if (encontrada != null) return guardarCacheLetra(chaveCache, encontrada, true);
                }
            }
        }

        // 3. lyrics.ovh em qualquer falha do LRCLIB — com artista/titulo limpos + split/lead/estudio
        String tituloOvh = temFallbackLimpo ? limpo : bruto;
        if (!artistaUso.isEmpty()) {
            String l3 = letraDoLyricsOvh(artistaUso, tituloOvh);
            if (l3 != null) return guardarCacheLetra(chaveCache, l3, true);
        }
        if (!splitArtista.isEmpty() && !splitTitulo.isEmpty()) {
            String l3 = letraDoLyricsOvh(splitArtista, splitTitulo);
            if (l3 != null) return guardarCacheLetra(chaveCache, l3, true);
        }
        if (!artistaLead.isEmpty() && !artistaLead.equalsIgnoreCase(artistaUso)) {
            String l3 = letraDoLyricsOvh(artistaLead, tituloOvh);
            if (l3 != null) return guardarCacheLetra(chaveCache, l3, true);
        }
        if (temFallbackEstudio && !artistaUso.isEmpty()) {
            String artEst = !artistaLead.isEmpty() ? artistaLead : artistaUso;
            String l3 = letraDoLyricsOvh(artEst, estudio);
            if (l3 != null) return guardarCacheLetra(chaveCache, l3, true);
        }

        if (houveRespostaHttp) {
            guardarCacheLetra(chaveCache, "{\"lyrics\":null}", false);
        }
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
            boolean preservarInner = !ColecaoMusical.extrairMarcadorDeSequencia(inner).isEmpty()
                    || ColecaoMusical.temVersaoEstiloAlterada(inner);
            boolean ruidoso = !preservarInner && inner.matches("(?i)^\\s*part\\.\\s+[^0-9].*");
            if (!ruidoso && !preservarInner) {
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
            boolean preservarTail = !ColecaoMusical.extrairMarcadorDeSequencia(tail).isEmpty()
                    || ColecaoMusical.temVersaoEstiloAlterada(tail);
            boolean ruidoso = false;
            if (!preservarTail) {
                for (String p : RUIDO_SUFIXO) {
                    if (contemFraseRuido(tail, p)) { ruidoso = true; break; }
                }
            }
            if (!ruidoso && !preservarTail) {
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
        return pedirJsonComStatus(url, tentar503, 8000, 9000);
    }

    private RespostaHttp pedirJsonComStatus(String url, boolean tentar503, int connectTimeoutMs, int readTimeoutMs) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("GET");
            c.setConnectTimeout(connectTimeoutMs);
            c.setReadTimeout(readTimeoutMs);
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
                return pedirJsonComStatus(url, false, connectTimeoutMs, readTimeoutMs);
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
        return pedirJsonComStatus(sb.toString(), true, 4500, 5500);
    }

    /** /api/search estruturado (sem `q`) com scanner seguro de objetos e tolerancia +-2s/+-4s. */
    private String letraDoLrcLibPorBusca(String artista, String titulo, int duracao) {
        if (titulo == null || titulo.isEmpty()) return null;
        StringBuilder sb = new StringBuilder("https://lrclib.net/api/search?track_name=")
                .append(urlEnc(titulo));
        if (artista != null && !artista.isEmpty()) sb.append("&artist_name=").append(urlEnc(artista));
        RespostaHttp resp = pedirJsonComStatus(sb.toString(), false, 4500, 5500);
        if (resp.codigo != 200 || resp.corpo == null) return null;
        return escolherLetraLrcLibPorBuscaJson(resp.corpo, artista, titulo, duracao);
    }

    static String escolherLetraLrcLibPorBuscaJson(String corpoJson, String artista, String titulo, int duracao) {
        if (corpoJson == null || corpoJson.isEmpty() || titulo == null || titulo.isEmpty()) return null;
        java.util.List<String> objs = dividirObjetosJson(corpoJson);
        String alvoTit = normalizarTexto(limparRuidoDeTitulo(titulo));
        String alvoArt = normalizarTexto(artista);
        String melhorJson = null;
        int melhorScore = -99999;
        String resgatePlainJson = null;
        int resgateScore = -99999;

        for (String obj : objs) {
            String sincronizada = campoDeTextoLongo(obj, "syncedLyrics");
            String simples = campoDeTextoLongo(obj, "plainLyrics");
            boolean instrumental = obj.contains("\"instrumental\":true");
            if (sincronizada.isEmpty() && simples.isEmpty() && !instrumental) continue;

            String candTitBruto = campoStr(obj, "trackName");
            if (candTitBruto.isEmpty()) candTitBruto = campoStr(obj, "name");
            if (!ColecaoMusical.sequenciasCompativeis(titulo, candTitBruto)) continue;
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
                if (diff > 15) {
                    // Resgate de videoclipe com intro/outro longo quando titulo e artista casam exatamente
                    if (!alvoTit.isEmpty() && !alvoArt.isEmpty() && candTit.equals(alvoTit) && score > resgateScore) {
                        String plainTexto = !simples.isEmpty()
                                ? simples
                                : sincronizada.replaceAll("(?m)^(?:\\[\\d{1,3}:\\d{2}(?:[.,]\\d+|:\\d{2})?\\])+\\s*", "")
                                              .replaceAll("<\\d{1,3}:[0-5]\\d(?:[.,]\\d+|:\\d{2})?>", "")
                                              .trim();
                        if (!plainTexto.isEmpty()) {
                            resgateScore = score;
                            String nomeFaixaResg = candTitBruto.isEmpty() ? titulo : candTitBruto;
                            String nomeArtResg = campoStr(obj, "artistName").isEmpty() ? artista : campoStr(obj, "artistName");
                            resgatePlainJson = "{\"lyrics\":{\"id\":null,\"trackName\":\"" + escaparJson(nomeFaixaResg)
                                    + "\",\"artistName\":\"" + escaparJson(nomeArtResg)
                                    + "\",\"instrumental\":false,\"plainLyrics\":\"" + escaparLetra(plainTexto)
                                    + "\",\"syncedLyrics\":null,\"hasWordSync\":false},\"provider\":\"LRCLIB\"}";
                        }
                    }
                    continue;
                }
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
        return melhorJson != null ? melhorJson : resgatePlainJson;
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
        RespostaHttp resp = pedirJsonComStatus(url, false, 4500, 5500);
        if (resp.codigo != 200 || resp.corpo == null) return null;
        return escolherCandidatoLrcLibPorTituloEDuracao(resp.corpo, tituloLimpo, alvoNorm, palavras, dur);
    }

    static String escolherCandidatoLrcLibPorTituloEDuracao(String corpoJson, String alvoNorm, int palavras, int dur) {
        return escolherCandidatoLrcLibPorTituloEDuracao(corpoJson, "", alvoNorm, palavras, dur);
    }

    /** Seleciona o melhor candidato do array JSON do LRCLIB por titulo canonico + sequencia + duracao. */
    static String escolherCandidatoLrcLibPorTituloEDuracao(String corpoJson, String tituloPedidoBruto,
                                                           String alvoNorm, int palavras, int dur) {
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
            if (tituloPedidoBruto != null && !tituloPedidoBruto.isEmpty()
                    && !ColecaoMusical.sequenciasCompativeis(tituloPedidoBruto, candTitBruto)) {
                continue;
            }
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

    /** Extrai plainLyrics, syncedLyrics, instrumental, hasWordSync e duration preservando Enhanced LRC `<mm:ss.xx>`. */
    static String letraDoJsonDoLrcLib(String obj) {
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
        boolean hasWordSync = temSincroniaPorPalavra(synced);
        String plainJson = plain.isEmpty() ? "null" : ("\"" + escaparLetra(plain) + "\"");
        String syncedJson = synced.isEmpty() ? "null" : ("\"" + escaparLetra(synced) + "\"");
        return "{\"lyrics\":{\"plainLyrics\":" + plainJson
                + ",\"syncedLyrics\":" + syncedJson
                + ",\"instrumental\":" + instrumental
                + ",\"hasWordSync\":" + hasWordSync
                + ",\"duration\":" + dur
                + "},\"provider\":\"LRCLIB\"}";
    }

    static boolean temSincroniaPorPalavra(String synced) {
        return synced != null && !synced.isEmpty() && PAT_LRC_ENHANCED.matcher(synced).find();
    }

    private static String campoSemSincronia(String obj, String campo) {
        return campoSemSincroniaTexto(campoDeTextoLongo(obj, campo));
    }

    private static String campoSemSincroniaTexto(String bruto) {
        if (bruto == null || bruto.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(bruto.length());
        for (String linha : bruto.split("\n")) {
            String limpa = linha.replaceAll("^(?:\\[[0-9:.,]{1,12}\\]\\s*)+", "");
            limpa = PAT_LRC_ENHANCED.matcher(limpa).replaceAll("");
            if (!limpa.trim().isEmpty()) {
                if (sb.length() > 0) sb.append('\n');
                sb.append(limpa.trim());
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
            java.util.regex.Pattern.compile("<(\\d{1,3}):([0-5]\\d)(?:[.,](\\d+)|:(\\d{2}))?>");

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

    /** Ajusta tags Enhanced LRC `<mm:ss.xx>` quando `[offset:+-ms]` for diferente de zero, preservando-as intactas. */
    private static String ajustarTagsEnhancedComOffset(String resto, long offsetMs) {
        if (resto == null || resto.isEmpty()) return "";
        String trimmed = resto.trim();
        if (offsetMs == 0L || !PAT_LRC_ENHANCED.matcher(trimmed).find()) {
            return trimmed;
        }
        java.util.regex.Matcher me = PAT_LRC_ENHANCED.matcher(trimmed);
        StringBuffer sb = new StringBuffer(trimmed.length() + 16);
        while (me.find()) {
            try {
                long min = Long.parseLong(me.group(1));
                long sec = Long.parseLong(me.group(2));
                long fracMs = 0L;
                String gDec = me.group(3);
                String gCs = me.group(4);
                if (gDec != null && !gDec.isEmpty()) {
                    fracMs = Math.round(Double.parseDouble("0." + gDec) * 1000.0);
                } else if (gCs != null && !gCs.isEmpty()) {
                    fracMs = Long.parseLong(gCs) * 10L;
                }
                long rawMs = min * 60_000L + sec * 1_000L + fracMs;
                long ajustadoMs = Math.max(0L, rawMs - offsetMs);
                me.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(formatarTimestampEnhancedLrc(ajustadoMs)));
            } catch (NumberFormatException ignored) {
                me.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(me.group(0)));
            }
        }
        me.appendTail(sb);
        return sb.toString();
    }

    private static String formatarTimestampEnhancedLrc(long ms) {
        long clamped = Math.max(0L, ms);
        long totalCs = (clamped + 5L) / 10L;
        long min = totalCs / 6000L;
        long rem = totalCs % 6000L;
        long sec = rem / 100L;
        long cs = rem % 100L;
        return String.format(Locale.ROOT, "<%02d:%02d.%02d>", min, sec, cs);
    }

    /**
     * Normaliza LRC assimilando [offset:+-ms], expansao multi-timestamp, BOM e #PLAIN,
     * preservando tags Enhanced LRC `<mm:ss.xx>` para karaoke palavra-a-palavra.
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
            String texto = ajustarTagsEnhancedComOffset(resto, offsetMs);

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
            if (!contemVariantePreservada(innerNorm)
                    && ColecaoMusical.extrairMarcadorDeSequencia(inner).isEmpty()
                    && !ColecaoMusical.temVersaoEstiloAlterada(inner)) {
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
            if (!contemVariantePreservada(tailNorm)
                    && !ColecaoMusical.temVersaoEstiloAlterada(tail)
                    && ehSufixoRuidoCanonico(tail, tailNorm)) {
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
            if (!contemVariantePreservada(tailNorm)
                    && ColecaoMusical.extrairMarcadorDeSequencia(tail).isEmpty()
                    && !ColecaoMusical.temVersaoEstiloAlterada(tail)
                    && ehSufixoRuidoCanonico(tail, tailNorm)) {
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

    private static final java.util.regex.Pattern PADRAO_CANAL_COMPILACAO = java.util.regex.Pattern.compile(
            "^(?:exercito|central|canal|mundo|portal|acervo|arquivos?|divulgacao|divulgacoes|lancamentos?|playlist|playlists|conexao|familia|tropa|casa|point|bau|reliquias?)\\s+(?:d[aoe]s?\\s+)?(?:rap|funk|trap|hip\\s*hop|sertanejo|pagode|samba|forro|piseiro|arrocha|rock|pop|mpb|gospel|reggae|eletronica|musica|musicas|hits|ost|brasil|br)\\b"
    );

    /** Extrai { artistaExtraido, tituloExtraido } de titulos como "07 - Filipe Ret - Libertarios Nao Morrem". */
    static String[] extrairArtistaETituloEmbutidos(String titulo, String artista) {
        String bruto = titulo == null ? "" : titulo.replaceAll("[\\u200b\\u2060-\\u2064\\ufeff]", "").replaceAll("\\s+", " ").trim();
        String artBruto = artista == null ? "" : artista.replaceAll("[\\u200b\\u2060-\\u2064\\ufeff]", "").replaceAll("\\s+", " ").trim();
        if (bruto.isEmpty()) return new String[] { "", "" };
        String semNum = bruto.replaceFirst("(?i)^\\s*(?:faixa\\s*|track\\s*)?\\d{1,3}\\s*(?:[-\\u2013\\u2014.)]\\s+|\\s+[-\\u2013\\u2014]\\s*)", "").trim();
        String base = semNum.isEmpty() ? bruto : semNum;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("^([^-\\u2013\\u2014|]{2,60}?)\\s+[-\\u2013\\u2014]\\s+(.{2,160})$")
                .matcher(base);
        if (m.matches()) {
            String esq = m.group(1).trim();
            String dir = m.group(2).trim();
            String dirSemColchetes = dir.replaceAll("\\s*[\\(\\[][^\\)\\]]*[\\)\\]]\\s*", " ").replaceAll("\\s+", " ").trim();
            String dirNorm = normalizarTextoMusical(dirSemColchetes);
            boolean dirEhApenasVersaoOuRuido = dirNorm.isEmpty()
                    || dirNorm.matches("^(?:ao vivo|live|acustico|acustica|acoustic|remix|slowed|sped up|nightcore|instrumental|versao|version|karaoke).*")
                    || ehSufixoRuidoCanonico(dirSemColchetes, dirNorm);
            if (!dirEhApenasVersaoOuRuido && !esq.matches("\\d+")) {
                String artNorm = normalizarTextoMusical(artBruto);
                String esqNorm = normalizarTextoMusical(esq);
                boolean podeExtrair = artNorm.isEmpty() || ehProvavelUploaderHandle(artBruto) || (!esqNorm.isEmpty() && esqNorm.equals(artNorm));
                if (podeExtrair && !esqNorm.isEmpty()) {
                    return new String[] { esq, limparTituloCanonica(dir) };
                }
            }
        }
        return new String[] { "", limparTituloCanonica(base) };
    }

    /** Detecta handles/canais de uploaders (ex.: cj-musicbr, Canal Oficial, Exercito do RAP) vs artistas reais. */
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
        if (PADRAO_CANAL_COMPILACAO.matcher(norm).find()) return true;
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
        boolean multiPalavra = alvo.contains(" ");
        String melhorExatoId = "";
        long melhorExatoFans = -1L;
        String melhorParcialId = "";
        long melhorParcialFans = -1L;

        int lim = Math.min(objs.size(), 10);
        for (int i = 0; i < lim; i++) {
            String obj = objs.get(i);
            String id = campoNumNivelTopo(obj, "id");
            if (!id.matches("\\d+")) continue;

            long fans = 0L;
            String fansStr = campoNumNivelTopo(obj, "nb_fan");
            if (fansStr.matches("\\d+")) {
                try { fans = Long.parseLong(fansStr); } catch (NumberFormatException ignored) { }
            }
            String nome = normalizarTextoMusical(campoTextoNivelTopo(obj, "name"));
            if (!alvo.isEmpty() && nome.equals(alvo) && fans > melhorExatoFans) {
                melhorExatoFans = fans;
                melhorExatoId = id;
            } else if (!multiPalavra && alvo.length() >= 2 && !nome.isEmpty()
                    && (nome.startsWith(alvo) || alvo.startsWith(nome)) && fans > melhorParcialFans) {
                melhorParcialFans = fans;
                melhorParcialId = id;
            }
        }
        if (!melhorExatoId.isEmpty()) return melhorExatoId;
        return melhorParcialId;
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
                                              int limite,
                                              boolean sameArtist) {
        String artistId = extrairIdNumericoDeezer(artistIdParam);
        if (artistId.isEmpty()) artistId = extrairIdNumericoDeezer(idParam);
        if (artistId.isEmpty() && artista != null && artista.matches("\\d+")) artistId = artista;

        String[] embutido = extrairArtistaETituloEmbutidos(faixa, artista);
        String faixaLimpa = !embutido[1].isEmpty() ? embutido[1] : limparTituloCanonica(faixa);
        String faixaNorm = normalizarTextoMusical(faixaLimpa);
        String artistaEfetivo = !embutido[0].isEmpty()
                ? embutido[0]
                : (artista != null && !artista.isEmpty() && !ehProvavelUploaderHandle(artista) ? artista : "");

        if (artistId.isEmpty() && !faixaLimpa.isEmpty()) {
            artistId = resolverArtistaIdPorFaixaDeezer(faixaLimpa, faixaNorm, artistaEfetivo, duracao);
        }
        if (artistId.isEmpty() && !artistaEfetivo.isEmpty()) {
            String artBusca = artistaEfetivo.replaceFirst("(?i)\\s*-\\s*topic$", "").trim();
            if (!artBusca.isEmpty()) {
                String corpoArt = pedirDeezerJson(
                        "https://api.deezer.com/search/artist?q=" + urlEnc(artBusca) + "&limit=10");
                artistId = extrairMelhorArtistaIdDeezer(corpoArt, artBusca);
            }
        }
        if (artistId.isEmpty()) {
            if (!artistaEfetivo.isEmpty()) {
                try {
                    return "{\"items\":" + buscarDeezer(artistaEfetivo, limite)
                            + ",\"provider\":\"Deezer (local)\"}";
                } catch (Exception ignored) { }
            }
            return "{\"items\":[],\"provider\":\"Deezer (local)\"}";
        }

        final String idResolvido = artistId;
        if (sameArtist) {
            int topLim = Math.max(30, limite);
            String corpoSeedTop = pedirDeezerJson("https://api.deezer.com/artist/" + idResolvido + "/top?limit=" + topLim);
            java.util.List<FaixaDeezer> seedTracks = extrairFaixasDeezer(corpoSeedTop);
            java.util.Set<String> titulosExcluidos = new java.util.HashSet<>();
            if (!faixaNorm.isEmpty()) titulosExcluidos.add(faixaNorm);
            if (!seedTracks.isEmpty() && faixa != null && !faixa.isEmpty()) {
                String semArtSeed = normalizarTextoMusical(
                        limparTituloCanonica(removerPrefixoArtista(faixa, seedTracks.get(0).artista)));
                if (!semArtSeed.isEmpty()) titulosExcluidos.add(semArtSeed);
            }
            java.util.List<FaixaDeezer> soMesmo = intercalarFaixasRelacionadas(
                    seedTracks, new java.util.ArrayList<java.util.List<FaixaDeezer>>(), titulosExcluidos, limite);
            StringBuilder itensJson = new StringBuilder();
            for (int i = 0; i < soMesmo.size(); i++) {
                if (i > 0) itensJson.append(',');
                itensJson.append(soMesmo.get(i).json);
            }
            return "{\"items\":[" + itensJson + "],\"related\":[]"
                    + ",\"artistId\":\"" + idResolvido + "\",\"provider\":\"Deezer · mesmo artista (local)\"}";
        }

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

    /** Extrai e higieniza o payload JSON do lyrics.ovh sem regex fragil, decodificando escapes Unicode JSON e removendo cabecalho frances. */
    static String extrairLetraDeJsonLyricsOvh(String corpoJson) {
        if (corpoJson == null || corpoJson.isEmpty()) return null;
        String bruto = campoDeTextoLongo(corpoJson, "lyrics");
        if (bruto == null || bruto.isEmpty()) return null;
        String norm = bruto.replace("\r\n", "\n").replace('\r', '\n').trim();
        norm = norm.replaceFirst("(?iu)^paroles\\s+de\\s+la\\s+chanson\\b[^\\n]*\\n+", "").trim();
        if (norm.isEmpty()) return null;
        int linhasNaoVazias = 0;
        for (String ln : norm.split("\n")) {
            if (!ln.trim().isEmpty()) linhasNaoVazias++;
        }
        if (linhasNaoVazias < 3 && norm.length() < 60) return null;
        return "{\"lyrics\":{\"plainLyrics\":\"" + escaparLetra(norm)
                + "\",\"syncedLyrics\":null,\"instrumental\":false,\"hasWordSync\":false},\"provider\":\"lyrics.ovh\"}";
    }

    /** 3. lyrics.ovh -- ultimo recurso (rotulado corretamente como provider lyrics.ovh). */
    private String letraDoLyricsOvh(String artista, String titulo) {
        if (artista == null || artista.trim().isEmpty() || titulo == null || titulo.trim().isEmpty()) return null;
        RespostaHttp resp = pedirJsonComStatus(
                "https://api.lyrics.ovh/v1/" + urlEnc(artista.trim()) + "/" + urlEnc(titulo.trim()),
                false, 4500, 5000);
        if (resp.codigo != 200 || resp.corpo == null) return null;
        return extrairLetraDeJsonLyricsOvh(resp.corpo);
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
                try {
                    String u = player(v, "VISIONOS", "1.02", "101", UA_VISIONOS);
                    if (u != null && !u.isEmpty() && cacheUrlAudio.size() <= 64) {
                        cacheUrlAudio.put(chaveCacheUrlAudio(v, false),
                                new UrlAudioCacheada(u, UA_VISIONOS, System.currentTimeMillis() + URL_AUDIO_CACHE_TTL_MS));
                    }
                } catch (Exception ignored) { }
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
                    String melhorVid = null;
                    int melhorNota = -99999;
                    for (String obj : dividirObjetosJson(res)) {
                        if (!ColecaoMusical.versoesCompativeis(titulo, campoStr(obj, "name"))) continue;
                        int nota = pontuarCandidatoResolve(obj, titulo, artista, 0, false);
                        if (nota > melhorNota) {
                            melhorNota = nota;
                            melhorVid = campoStr(obj, "videoId");
                        }
                    }
                    if (melhorVid != null && !melhorVid.isEmpty() && melhorNota >= 55) {
                        vids[idx] = melhorVid;
                    }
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

        static String limparNomeBaseDownload(String nome) {
            String limpo = (nome == null ? "faixa" : nome)
                    .replaceAll("[\\\\/:*?\"<>|]", "_")
                    .replaceAll("\\s+", " ").trim();
            if (limpo.isEmpty()) limpo = "faixa";
            if (limpo.length() > 80) limpo = limpo.substring(0, 80);
            return limpo;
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
            String nomeBaseLimpo = limparNomeBaseDownload(nome);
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
                        String caminhoMp3 = gravarFicheiro(contexto, mp3, nomeBaseLimpo, "mp3");
                        if (caminhoMp3 == null) {
                            throw new java.io.IOException("o MediaStore recusou o mp3");
                        }
                        return "{\"ok\":true,\"nome\":\"" + escaparJson(nomeBaseLimpo + ".mp3")
                                + "\",\"caminho\":\"" + escaparJson(caminhoMp3)
                                + "\",\"titulo\":\"" + escaparJson(tit)
                                + "\",\"artista\":\"" + escaparJson(art)
                                + "\",\"formato\":\"mp3\",\"bytes\":" + mp3.length() + "}";
                    } catch (Throwable t) {
                        android.util.Log.w("Roquetify", "mp3 falhou, a gravar m4a completo: " + t);
                    }
                }

                String caminhoM4a = gravarFicheiro(contexto, temporario, nomeBaseLimpo, "m4a");
                if (caminhoM4a == null) {
                    return "{\"ok\":false,\"erro\":\"o Android nao gravou o ficheiro\"}";
                }
                return "{\"ok\":true,\"nome\":\"" + escaparJson(nomeBaseLimpo + ".m4a")
                        + "\",\"caminho\":\"" + escaparJson(caminhoM4a)
                        + "\",\"titulo\":\"" + escaparJson(tit)
                        + "\",\"artista\":\"" + escaparJson(art)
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
        /**
         * Grava um arquivo texto (.json backup, .lrc letra, .csv) em Downloads/Roquetify/
         * via MediaStore (API >= 29) ou Environment.DIRECTORY_DOWNLOADS (API < 29).
         * Retorna JSON `{ ok, nome, caminho, erro }`.
         */
        public static String salvarArquivoTexto(android.content.Context contexto,
                                                String nomeArquivo,
                                                String mime,
                                                String conteudo) {
            String limpo = (nomeArquivo == null ? "roquetify-arquivo.txt" : nomeArquivo)
                    .replace("..", "_")
                    .replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_")
                    .replaceAll("\\s+", " ")
                    .trim();
            if (limpo.isEmpty() || limpo.equals(".")) limpo = "roquetify-arquivo.txt";
            if (limpo.length() > 120) limpo = limpo.substring(0, 120);
            if (contexto == null) {
                return "{\"ok\":false,\"nome\":\"" + escaparJson(limpo)
                        + "\",\"erro\":\"contexto indisponivel\"}";
            }
            if (conteudo == null) {
                return "{\"ok\":false,\"nome\":\"" + escaparJson(limpo)
                        + "\",\"erro\":\"conteudo vazio\"}";
            }
            String mimeLimpo = (mime == null ? "" : mime.replace("\r", "").replace("\n", "").trim());
            if (mimeLimpo.isEmpty()) {
                String lower = limpo.toLowerCase(Locale.ROOT);
                if (lower.endsWith(".json")) mimeLimpo = "application/json";
                else if (lower.endsWith(".csv")) mimeLimpo = "text/csv";
                else mimeLimpo = "text/plain";
            }
            byte[] bytes = conteudo.getBytes(StandardCharsets.UTF_8);
            android.content.ContentResolver cr = contexto.getContentResolver();
            android.net.Uri uri = null;
            java.io.OutputStream saida = null;
            try {
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues valores = new android.content.ContentValues();
                    valores.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, limpo);
                    valores.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mimeLimpo);
                    valores.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
                            android.os.Environment.DIRECTORY_DOWNLOADS + "/Roquetify");
                    valores.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                    uri = cr.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores);
                    if (uri == null) {
                        return "{\"ok\":false,\"nome\":\"" + escaparJson(limpo)
                                + "\",\"erro\":\"nao foi possivel criar o arquivo em Downloads\"}";
                    }
                    saida = cr.openOutputStream(uri);
                    if (saida == null) {
                        cr.delete(uri, null, null);
                        return "{\"ok\":false,\"nome\":\"" + escaparJson(limpo)
                                + "\",\"erro\":\"nao foi possivel abrir o arquivo para escrita\"}";
                    }
                    saida.write(bytes);
                    saida.flush();
                    saida.close();
                    saida = null;
                    android.content.ContentValues pronto = new android.content.ContentValues();
                    pronto.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                    cr.update(uri, pronto, null, null);
                    return "{\"ok\":true,\"nome\":\"" + escaparJson(limpo)
                            + "\",\"caminho\":\"" + escaparJson(uri.toString())
                            + "\",\"erro\":null}";
                } else {
                    java.io.File pasta = new java.io.File(
                            android.os.Environment.getExternalStoragePublicDirectory(
                                    android.os.Environment.DIRECTORY_DOWNLOADS), "Roquetify");
                    if (!pasta.exists()) pasta.mkdirs();
                    java.io.File dest = new java.io.File(pasta, limpo);
                    try (java.io.FileOutputStream fos = new java.io.FileOutputStream(dest)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    return "{\"ok\":true,\"nome\":\"" + escaparJson(limpo)
                            + "\",\"caminho\":\"" + escaparJson(dest.getAbsolutePath())
                            + "\",\"erro\":null}";
                }
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "salvarArquivoTexto falhou: " + t);
                if (uri != null && cr != null) {
                    try { cr.delete(uri, null, null); } catch (Throwable ignored) { }
                }
                String msg = t.getMessage() == null ? t.toString() : t.getMessage();
                return "{\"ok\":false,\"nome\":\"" + escaparJson(limpo)
                        + "\",\"erro\":\"" + escaparJson(msg) + "\"}";
            } finally {
                if (saida != null) { try { saida.close(); } catch (Throwable ignored) { } }
            }
        }
    }

    private static String escapar(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "'").replace("\n", " ").replace("\r", " ");
    }
}
