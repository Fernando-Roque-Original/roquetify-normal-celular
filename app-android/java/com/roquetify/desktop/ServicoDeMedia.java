package com.roquetify.desktop;

// ===========================================================================
// O PAINEL NA BARRA DE NOTIFICACOES — o que o operador pediu
// ===========================================================================
//
// ***O pedido:*** *«adicionar painel de musica igual do spotify quando desce a
// barra de notificacoes».*
//
// ---------------------------------------------------------------------------
// PORQUE O WEBVIEW NAO BASTA
// ---------------------------------------------------------------------------
// *O audio toca num `<audio>` dentro do WebView. O Android **nao tem como
// saber** que ha musica a tocar:* *o WebView nao regista uma `MediaSession`,
// e sem `MediaSession` o sistema nao desenha painel nenhum na barra.*
//
// *Quem desenha o painel e' o **sistema**, a partir da `MediaSession` —*
// *o app so' tem de a criar e manter actualizada.*
//
// ---------------------------------------------------------------------------
// O QUE O SPOTIFY FAZ (lido do APK 9.1.92.3058)
// ---------------------------------------------------------------------------
//     SpotifyMediaBrowserService .... intent-filter MediaBrowserService
//     MediaButtonReceiver ........... android.intent.action.MEDIA_BUTTON
//     ForegroundKeeperService ....... FOREGROUND_SERVICE_MEDIA_PLAYBACK
//     MediaSessionCompat ............ (support-v4, nao media3)
//
// ---------------------------------------------------------------------------
// O QUE ESTE SERVICO FAZ
// ---------------------------------------------------------------------------
//   * Regista uma `MediaSession` com a capa, o titulo, o artista e a duracao.
//   * Fica em **primeiro plano** com uma notificacao (`MediaStyle`), que e'
//     a que o sistema mostra na barra.
//   * Recebe os botoes (play, pause, seguinte, anterior) e **avisa a pagina**
//     por `evaluateJavascript` — *a pagina e' que manda no audio.*
//
// ***A direccao do controlo e' ao contrario do normal:*** *normalmente o
// servico e' o dono do audio. Aqui o dono e' o `<audio>` do WebView, e o
// servico e' uma **ponte**.* *Por isso ele nao toca nada: *manda um evento
// `roquetify:media` para a pagina, e a pagina decide.*
// ===========================================================================

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class ServicoDeMedia extends Service {

    public static final String CANAL = "roquetify_media";
    public static final int ID_NOTA = 4711;

    private static final String ACao_TOCAR = "com.roquetify.desktop.TOCAR";
    private static final String ACAO_PAUSAR = "com.roquetify.desktop.PAUSAR";
    private static final String ACAO_ALTERNAR = "com.roquetify.desktop.ALTERNAR";
    private static final String ACAO_SEGUINTE = "com.roquetify.desktop.SEGUINTE";
    private static final String ACAO_ANTERIOR = "com.roquetify.desktop.ANTERIOR";
    private static final String ACAO_FECHAR = "com.roquetify.desktop.FECHAR";

    private MediaSession sessao;
    private final Handler principal = new Handler(Looper.getMainLooper());
    private AudioManager audioManager;
    private AudioFocusRequest pedidoFocoAudio;
    private boolean temFocoAudio = false;
    private boolean noisyRegistado = false;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private final AudioManager.OnAudioFocusChangeListener ouvinteFocoAudio =
            new AudioManager.OnAudioFocusChangeListener() {
                @Override
                public void onAudioFocusChange(int focusChange) {
                    if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                            || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                        temFocoAudio = false;
                        if (aTocar) {
                            aTocar = false;
                            ultimoATocar = false;
                            ultimoInstanteMs = android.os.SystemClock.elapsedRealtime();
                            libertarLocks();
                            mandarParaAPagina("pausar");
                            publicar();
                        }
                    }
                }
            };

    private final BroadcastReceiver receptorNoisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context contexto, Intent intent) {
            if (intent == null) return;
            if (!AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) return;
            android.util.Log.i("Roquetify", "audio becoming noisy — pausando");
            if (aTocar) {
                aTocar = false;
                ultimoATocar = false;
                ultimoInstanteMs = android.os.SystemClock.elapsedRealtime();
                libertarLocks();
                abandonarFocoAudio();
                mandarParaAPagina("pausar");
                publicar();
            }
        }
    };

    // *O que esta' a tocar. Vem da pagina, por `actualizar(...)`.*
    private String titulo = "";
    private String artista = "";
    private String capaUrl = "";
    private long duracaoMs = 0;
    private long posicaoMs = 0;
    private boolean aTocar = false;
    private boolean emPrimeiroPlano = false;

    // =========================================================================
    // ***O QUE JA' FOI PUBLICADO -- para nao repetir.***
    // =========================================================================
    // *MEDIDO no emulador:*
    //     W MediaPlayerWrapper: tried to update with no new data
    // *— a cada segundo, porque o `actualizar()` era chamado 4x/s e publicava
    // sempre. *Estes campos guardam o ultimo estado publicado, e o
    // `actualizar()` so' mexe quando algo muda de facto.*
    private String ultimoTitulo = null;
    private String ultimoArtista = null;
    private long ultimaDuracao = -1;
    private boolean ultimoATocar = false;
    private long ultimaPosicaoMs = 0;
    private long ultimoInstanteMs = 0;

    // *A capa ja' descarregada. `null` = ainda nao chegou — e nao «apaga».*
    private Bitmap capaBitmap = null;

    /** *A ligacao com a pagina. O `MainActivity` regista-se aqui.* */
    public interface Ponte {
        void enviarParaAPagina(String evento);
    }

    private static Ponte ponte = null;

    // ***A INSTANCIA VIVA.***
    // *MEDIDO: o painel mostrava «Roquetify» e nunca o titulo da faixa.*
    // *A causa nao era a ponte — era o `servicoDeMedia` da Activity, que
    // **nunca foi atribuido**:*
    //
    //     L70:  private ServicoDeMedia servicoDeMedia;   // declara
    //     L361: ServicoDeMedia s = servicoDeMedia;       // le -> null
    //     L362: if (s == null) return;                  // sai em silencio
    //
    // *O servico regista-se **ele proprio** aqui, no `onCreate`, e sai no
    // `onDestroy`. Assim a ponte nao depende de ninguem a atribuir.*
    private static volatile ServicoDeMedia instancia = null;

    /** *A instancia viva, ou `null`.* */
    public static ServicoDeMedia instancia() {
        return instancia;
    }

    public static void ligarPonte(Ponte p) {
        ponte = p;
    }

    public static void desligarPonte() {
        ponte = null;
    }

    /** *Avisa a pagina de uma accao. Se nao houver pagina, nao faz nada.* */
    private void mandarParaAPagina(String accao) {
        Ponte p = ponte;
        if (p != null) p.enviarParaAPagina(accao);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instancia = this;
        criarCanal();
        registarNoisy();

        sessao = new MediaSession(this, "Roquetify");
        sessao.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        sessao.setCallback(new MediaSession.Callback() {
            @Override public void onPlay()   { aTocar = true;  ultimoATocar = true;  ultimoInstanteMs = android.os.SystemClock.elapsedRealtime(); aplicarEstadoLocksEFoco(true);  mandarParaAPagina("tocar");    publicar(); }
            @Override public void onPause()  { aTocar = false; ultimoATocar = false; ultimoInstanteMs = android.os.SystemClock.elapsedRealtime(); aplicarEstadoLocksEFoco(false); mandarParaAPagina("pausar");   publicar(); }
            @Override public void onSkipToNext()     { mandarParaAPagina("seguinte"); }
            @Override public void onSkipToPrevious() { mandarParaAPagina("anterior"); }
            @Override public void onFastForward()    { mandarParaAPagina("avancar10"); }
            @Override public void onRewind()         { mandarParaAPagina("recuar"); }
            @Override public void onStop()   { aTocar = false; ultimoATocar = false; ultimoInstanteMs = android.os.SystemClock.elapsedRealtime(); aplicarEstadoLocksEFoco(false); mandarParaAPagina("parar");    publicar(); }
            @Override public void onSeekTo(long pos) {
                posicaoMs = pos;
                ultimaPosicaoMs = pos;
                ultimoInstanteMs = android.os.SystemClock.elapsedRealtime();
                mandarParaAPagina("procurar:" + pos);
                publicar();
            }
        });
        sessao.setActive(true);

        // *A Activity abre ao tocar na notificacao — *como o Spotify.*
        sessao.setSessionActivity(pendenteParaActivity());

        // =====================================================================
        // ***O `startForeground` TEM DE ACONTECER AQUI, EM SEGUNDOS.***
        // =====================================================================
        // *MEDIDO — o crash real no emulador:*
        //
        //     MainActivity.onCreate(MainActivity.java:112)
        //       -> startForegroundService
        //       -> **crash**
        //
        // ***O Android exige que um servico arrancado com
        // `startForegroundService` chame `startForeground` em 5 SEGUNDOS.***
        // *O meu so' o fazia no `publicar()`, que precisava de uma faixa a
        // tocar — *e no arranque não há nenhuma.*
        //
        // *A notificacao nasce ja', com «Roquetify» e sem faixa.*
        publicar();
    }

    // =========================================================================
    // O QUE A PAGINA MANDA
    // =========================================================================

    /**
     * *Actualiza o painel. Chamado do `MainActivity` a cada `timeupdate`.*
     *
     * @param titulo    o nome da faixa
     * @param artista   o criador
     * @param capaUrl   o URL da capa (pode ser vazio)
     * @param duracaoMs a duracao em milissegundos
     * @param posicaoMs a posicao actual
     * @param aTocar    se esta' a tocar
     */
    public void actualizar(String titulo, String artista, String capaUrl,
                           long duracaoMs, long posicaoMs, boolean aTocar) {
        this.titulo = titulo == null ? "" : titulo;
        this.artista = artista == null ? "" : artista;
        this.duracaoMs = duracaoMs;
        this.posicaoMs = posicaoMs;
        this.aTocar = aTocar;

        boolean capaMudou = capaUrl != null && !capaUrl.isEmpty() && !capaUrl.equals(this.capaUrl);
        this.capaUrl = capaUrl == null ? "" : capaUrl;

        if (capaMudou && !this.capaUrl.isEmpty()) {
            // *A capa desce numa thread propria — *a rede nao pode bloquear o
            // servico, senao o sistema mata-o por ANR.*
            final String urlDaVez = this.capaUrl;
            capaBitmap = null;   // *a nova capa ainda nao chegou*
            new Thread(() -> {
                Bitmap b = descarregarCapa(urlDaVez);
                if (b != null) {
                    principal.post(() -> {
                        // *So' aplica se a faixa nao mudou entretanto.*
                        if (sessao == null || !urlDaVez.equals(this.capaUrl)) return;
                        sessao.setMetadata(construirMetadata(b));
                        publicar();
                    });
                }
            }, "roquetify-capa").start();
        }

        // =====================================================================
        // ***SO' SE PUBLICA O QUE MUDOU.***
        // =====================================================================
        // ***MEDIDO no emulador, a cada segundo:***
        //
        //     W MediaPlayerWrapper: onPlaybackStateChanged():
        //       com.roquetify.desktop tried to update with no new data
        //
        // *A causa: o `MainActivity` chama `actualizar(...)` a **cada
        // `timeupdate`** (≈4× por segundo), e esta funcao fazia **sempre**:*
        //
        //     sessao.setMetadata(construirMetadata(null));   <- mesma metadata
        //     publicar();                                     <- notificacao NOVA
        //
        // *O Android reclama com razao — **nao havia dado novo nenhum**.*
        //
        // *Cura: compara-se com o que ja' esta' publicado, e so' se mexe no
        // que mudou de facto. *A posicao **nao** conta como mudanca: o
        // `PlaybackState` ja' leva `setState(..., posicaoMs, velocidade)` e o
        // sistema extrapola o tempo sozinho — *e' para isso que serve a
        // velocidade.*
        // =====================================================================
        boolean textoMudou = !this.titulo.equals(ultimoTitulo)
                || !this.artista.equals(ultimoArtista)
                || this.duracaoMs != ultimaDuracao;
        boolean tocarMudou = this.aTocar != ultimoATocar;

        long agora = android.os.SystemClock.elapsedRealtime();
        long esperada = ultimoATocar
                ? (ultimaPosicaoMs + Math.max(0, agora - ultimoInstanteMs))
                : ultimaPosicaoMs;
        boolean seekMudou = Math.abs(this.posicaoMs - esperada) > 2500;

        if (!textoMudou && !tocarMudou && !seekMudou) return;   // *nada de novo — nao incomoda o sistema*

        ultimaPosicaoMs = this.posicaoMs;
        ultimoInstanteMs = agora;

        if (!textoMudou && !tocarMudou) {
            // *So' a posicao saltou (seek): actualiza apenas o PlaybackState sem re-notificar.*
            principal.post(() -> atualizarEstadoReproducao());
            return;
        }

        ultimoTitulo = this.titulo;
        ultimoArtista = this.artista;
        ultimaDuracao = this.duracaoMs;
        ultimoATocar = this.aTocar;

        final boolean tocandoAgora = this.aTocar;
        principal.post(() -> {
            aplicarEstadoLocksEFoco(tocandoAgora);
            if (sessao != null) sessao.setMetadata(construirMetadata(null));
            publicar();
        });
    }

    /**
     * Monta a MediaMetadata.
     *
     * ***BUG CORRIGIDO a 2026-11-03:*** *a capa descia numa thread e era
     * guardada so' no `MediaSession` — *mas esta funcao era chamada **outra
     * vez com `null`** no `principal.post` logo abaixo:* 
     *
     *     L211  sessao.setMetadata(construirMetadata(null));   <- apagava a capa
     *
     * *Logo a capa **nunca** aparecia no painel: era pintada e apagada
     * 4 vezes por segundo.*
     *
     * *Agora a capa vive num campo (`capaBitmap`) e e' sempre incluida quando
     * existe — *`null` significa «ainda nao chegou», e nao «apaga».*
     */
    private MediaMetadata construirMetadata(Bitmap capa) {
        if (capa != null) capaBitmap = capa;
        Bitmap usar = capa != null ? capa : capaBitmap;
        MediaMetadata.Builder b = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, titulo)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artista)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, duracaoMs);
        if (usar != null) {
            b.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, usar);
            b.putBitmap(MediaMetadata.METADATA_KEY_ART, usar);
            b.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, usar);
        }
        return b.build();
    }

    /** *Descarrega a capa. Devolve `null` se falhar — *sem rebentar.* */
    private Bitmap descarregarCapa(String url) {
        HttpURLConnection c = null;
        try {
            URL u = new URL(url);
            if (!"http".equals(u.getProtocol()) && !"https".equals(u.getProtocol())) return null;
            c = (HttpURLConnection) u.openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", "Roquetify/1.0");
            try (InputStream in = c.getInputStream()) {
                return BitmapFactory.decodeStream(in);
            }
        } catch (Throwable t) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // =========================================================================
    // A NOTIFICACAO
    // =========================================================================

    private void atualizarEstadoReproducao() {
        if (sessao == null) return;
        PlaybackState.Builder pb = new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY
                        | PlaybackState.ACTION_PAUSE
                        | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT
                        | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                        | PlaybackState.ACTION_SEEK_TO
                        | PlaybackState.ACTION_FAST_FORWARD
                        | PlaybackState.ACTION_REWIND
                        | PlaybackState.ACTION_STOP)
                .setState(aTocar ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        posicaoMs, aTocar ? 1.0f : 0f);
        sessao.setPlaybackState(pb.build());
    }

    private void publicar() {
        if (sessao == null) return;

        atualizarEstadoReproducao();

        Notification.Builder nb = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CANAL)
                : new Notification.Builder(this);

        nb.setSmallIcon(android.R.drawable.ic_media_play)
          .setContentTitle(titulo.isEmpty() ? "Roquetify" : titulo)
          .setContentText(artista)
          .setContentIntent(pendenteParaActivity())
          .setVisibility(Notification.VISIBILITY_PUBLIC)
          .setOngoing(aTocar)
          .setShowWhen(false);

        // *`MediaStyle` e' o que faz o sistema desenhar o painel grande,
        // com a capa em baixo da barra de notificacoes.*
        Notification.MediaStyle estilo = new Notification.MediaStyle()
                .setMediaSession(sessao.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2);
        nb.setStyle(estilo);

        nb.addAction(acao(android.R.drawable.ic_media_previous, "Anterior", ACAO_ANTERIOR, 1));
        nb.addAction(aTocar
                ? acao(android.R.drawable.ic_media_pause, "Pausar", ACAO_PAUSAR, 2)
                : acao(android.R.drawable.ic_media_play, "Tocar", ACao_TOCAR, 2));
        nb.addAction(acao(android.R.drawable.ic_media_next, "Seguinte", ACAO_SEGUINTE, 3));

        Notification nota = nb.build();

        try {
            if (!emPrimeiroPlano) {
                try {
                    if (Build.VERSION.SDK_INT >= 29) {
                        startForeground(ID_NOTA, nota, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                    } else {
                        startForeground(ID_NOTA, nota);
                    }
                    emPrimeiroPlano = true;
                } catch (Throwable fgErr) {
                    // API 31+/34+ (ForegroundServiceStartNotAllowedException etc.):
                    // fallback gracioso para NotificationManager.notify.
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(ID_NOTA, nota);
                }
            } else {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(ID_NOTA, nota);
            }
        } catch (Throwable t) {
            // *Sem permissao de notificacao (Android 13+), a musica continua.
            // Nao ha' nada a fazer — *e nao se rebenta o servico por isso.*
        }
    }

    private Notification.Action acao(int icone, String titulo, String accao, int codigo) {
        Intent i = new Intent(this, ServicoDeMedia.class).setAction(accao);
        PendingIntent pi = PendingIntent.getService(this, codigo, i,
                Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return new Notification.Action.Builder(icone, titulo, pi).build();
    }

    private PendingIntent pendenteParaActivity() {
        Intent abre = new Intent(this, MainActivity.class);
        abre.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 0, abre,
                Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
    }

    private void criarCanal() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel canal = new NotificationChannel(
                CANAL, "Reprodução", NotificationManager.IMPORTANCE_LOW);
        canal.setDescription("Controles da música a tocar");
        canal.setShowBadge(false);
        canal.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(canal);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String a = intent.getAction();
            if (ACao_TOCAR.equals(a)) {
                aTocar = true;
                ultimoATocar = true;
                ultimoInstanteMs = android.os.SystemClock.elapsedRealtime();
                aplicarEstadoLocksEFoco(true);
                mandarParaAPagina("tocar");
                publicar();
            }
            if (ACAO_PAUSAR.equals(a)) {
                aTocar = false;
                ultimoATocar = false;
                ultimoInstanteMs = android.os.SystemClock.elapsedRealtime();
                aplicarEstadoLocksEFoco(false);
                mandarParaAPagina("pausar");
                publicar();
            }
            if (ACAO_ALTERNAR.equals(a)) {
                aTocar = !aTocar;
                ultimoATocar = aTocar;
                ultimoInstanteMs = android.os.SystemClock.elapsedRealtime();
                aplicarEstadoLocksEFoco(aTocar);
                mandarParaAPagina("alternar");
                publicar();
            }
            if (ACAO_SEGUINTE.equals(a))    { mandarParaAPagina("seguinte"); }
            if (ACAO_ANTERIOR.equals(a))    { mandarParaAPagina("anterior"); }
            if (ACAO_FECHAR.equals(a))      { pararTudo(); }
        }
        // *`START_STICKY`: *se o sistema matar o servico, ele volta.*
        return START_STICKY;
    }

    private void registarNoisy() {
        if (noisyRegistado) return;
        try {
            IntentFilter filtro = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(receptorNoisy, filtro, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(receptorNoisy, filtro);
            }
            noisyRegistado = true;
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "registarNoisy: " + t);
        }
    }

    private void desregistarNoisy() {
        if (!noisyRegistado) return;
        try {
            unregisterReceiver(receptorNoisy);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "desregistarNoisy: " + t);
        } finally {
            noisyRegistado = false;
        }
    }

    private void aplicarEstadoLocksEFoco(boolean tocando) {
        if (tocando) {
            pedirFocoAudio();
            adquirirLocks();
        } else {
            libertarLocks();
            abandonarFocoAudio();
        }
    }

    @SuppressWarnings("deprecation")
    private void pedirFocoAudio() {
        try {
            if (audioManager == null) {
                audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            }
            if (audioManager == null || temFocoAudio) return;
            int res;
            if (Build.VERSION.SDK_INT >= 26) {
                if (pedidoFocoAudio == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build();
                    pedidoFocoAudio = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(attrs)
                            .setAcceptsDelayedFocusGain(false)
                            .setOnAudioFocusChangeListener(ouvinteFocoAudio, principal)
                            .build();
                }
                res = audioManager.requestAudioFocus(pedidoFocoAudio);
            } else {
                res = audioManager.requestAudioFocus(
                        ouvinteFocoAudio,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN);
            }
            temFocoAudio = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "pedirFocoAudio: " + t);
        }
    }

    @SuppressWarnings("deprecation")
    private void abandonarFocoAudio() {
        try {
            if (audioManager == null || !temFocoAudio) return;
            if (Build.VERSION.SDK_INT >= 26) {
                if (pedidoFocoAudio != null) {
                    audioManager.abandonAudioFocusRequest(pedidoFocoAudio);
                }
            } else {
                audioManager.abandonAudioFocus(ouvinteFocoAudio);
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "abandonarFocoAudio: " + t);
        } finally {
            temFocoAudio = false;
        }
    }

    @SuppressWarnings("deprecation")
    private void adquirirLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Roquetify:MediaPlayback");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire();
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "wakeLock acquire: " + t);
        }
        try {
            if (wifiLock == null) {
                Context appCtx = getApplicationContext();
                WifiManager wm = appCtx != null
                        ? (WifiManager) appCtx.getSystemService(Context.WIFI_SERVICE)
                        : null;
                if (wm != null) {
                    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Roquetify:MediaWifi");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "wifiLock acquire: " + t);
        }
    }

    private void libertarLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "wakeLock release: " + t);
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "wifiLock release: " + t);
        }
    }

    /**
     * *Republica a notificacao.*
     *
     * *Chamado quando o utilizador **aceita** a permissao de notificacoes
     * depois do servico ja' ter tentado publicar:* *sem isto o painel so'
     * apareceria no proximo `play`.*
     */
    public void republicar() {
        emPrimeiroPlano = false;   // *forca o `startForeground` de novo*
        try {
            publicar();
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "republicar: " + t);
        }
    }

    public void pararTudo() {
        aTocar = false;
        ultimoATocar = false;
        libertarLocks();
        abandonarFocoAudio();
        if (sessao != null) {
            sessao.setActive(false);
            sessao.release();
            sessao = null;
        }
        if (Build.VERSION.SDK_INT >= 24) {
            stopForeground(Service.STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        emPrimeiroPlano = false;
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (instancia == this) instancia = null;
        aTocar = false;
        ultimoATocar = false;
        libertarLocks();
        abandonarFocoAudio();
        desregistarNoisy();
        if (sessao != null) {
            sessao.setActive(false);
            sessao.release();
            sessao = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
