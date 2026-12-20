package com.roquetify.desktop;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * ===========================================================================
 * O ROQUETIFY NO ANDROID — um WebView que fala com o servidor do PC
 * ===========================================================================
 *
 * ***O que este Activity faz:*** *pergunta o endereço do PC uma vez, guarda-o,
 * e carrega o app dentro de um WebView.*
 *
 * ***Porque o endereço não vem fixo:*** *o IP do PC muda com a rede.* *Um valor
 * fixo no código seria um APK que funciona no dia em que foi compilado e falha
 * no dia seguinte — *e o utilizador não teria como saber porquê.*
 *
 * ---------------------------------------------------------------------------
 * AS TRÊS DECISÕES QUE ESTE FICHEIRO TOMA
 * ---------------------------------------------------------------------------
 *
 * 1. **`setDomStorageEnabled(true)` e `setJavaScriptEnabled(true)`**
 *    *O Roquetify guarda preferências em `localStorage` — *sem o DOM storage o
 *    tema, o destaque e a «busca expandida» perdiam-se a cada arranque.*
 *
 * 2. **`setMediaPlaybackRequiresUserGesture(false)`**
 *    *Sem isto, o `<audio>` do app só tocava **depois** de um toque no ecrã.*
 *    *O app já só toca depois de um toque no «Ouvir» — *logo esta opção não
 *    cria autoplay indesejado, e evita que o primeiro play falhe.*
 *
 * 3. **`onReceivedError` volta ao ecrã de ajuda**
 *    *Se o `server.mjs` não estiver a correr, o utilizador tem de **ver isso**,
 *    e não uma página em branco.* *É o estado mais provável de falhar.*
 * ===========================================================================
 */
public class MainActivity extends Activity {

    @Override
    protected void onDestroy() {
        destruida = true;
        removerTelaAberturaImediatamente();
        if (callbackArquivo != null) {
            try { callbackArquivo.onReceiveValue(null); } catch (Throwable ignored) { }
            callbackArquivo = null;
        }
        if (Build.VERSION.SDK_INT >= 33 && callbackVoltarApi33 != null) {
            try { Api33Voltar.desregistar(this, callbackVoltarApi33); } catch (Throwable ignored) { }
            callbackVoltarApi33 = null;
        }
        handlerPrincipal.removeCallbacksAndMessages(null);
        if (ativa == this) ativa = null;
        if (servidor != null) servidor.parar();
        super.onDestroy();
    }

    private static final int COR_FUNDO_NATIVO = 0xFF080A10;
    private static final int REQ_ESCOLHER_ARQUIVO = 4102;
    private android.webkit.ValueCallback<android.net.Uri[]> callbackArquivo;
    private android.widget.FrameLayout contentorRaiz;
    private TelaAberturaAnimada telaAbertura;
    private Object callbackVoltarApi33;
    private volatile boolean destruida = false;
    private volatile boolean aguardandoValidacaoCacheAbertura = false;
    private volatile boolean fechoAberturaAgendado = false;
    private volatile boolean musicaATocar = false;
    private volatile boolean atividadeVisivel = true;
    private volatile boolean manterV8AtivoTemporario = false;
    private final android.os.Handler handlerPrincipal =
            new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable tarefaSuspenderV8EmSegundoPlano = new Runnable() {
        @Override
        public void run() {
            manterV8AtivoTemporario = false;
            if (!atividadeVisivel && !musicaATocar && vista != null) {
                vista.liberarSuspensaoEmSegundoPlanoSeInativo();
            }
        }
    };
    private final Runnable tarefaFechoSuaveAbertura = new Runnable() {
        @Override
        public void run() {
            encerrarTelaAberturaSuavemente();
        }
    };
    private final Runnable tarefaFechoSegurancaAbertura = new Runnable() {
        @Override
        public void run() {
            aguardandoValidacaoCacheAbertura = false;
            encerrarTelaAberturaSuavemente();
        }
    };

    private void cancelarSuspensaoEmSegundoPlano() {
        handlerPrincipal.removeCallbacks(tarefaSuspenderV8EmSegundoPlano);
    }

    private void agendarSuspensaoEmSegundoPlano(long atrasoMs) {
        handlerPrincipal.removeCallbacks(tarefaSuspenderV8EmSegundoPlano);
        handlerPrincipal.postDelayed(tarefaSuspenderV8EmSegundoPlano, Math.max(100L, atrasoMs));
    }

    private static final String CHAVE = "roquetify:endereco";
    private static final String CHAVE_CARIMBO_CACHE_APK = "roquetify:apk_cache_stamp";
    private volatile boolean invalidarShellSwNoArranque = false;
    private volatile boolean restaurarModoCachePadrao = false;
    // ***O valor por omissao e o `127.0.0.1`, e nao o IP do PC.***
    // *Com `adb reverse tcp:4173 tcp:4173`, o celular ve o PC em `localhost`
    // — e isso vale tanto no emulador como num telefone ligado por USB, sem
    // depender da rede. Um IP fixo (`192.168.x.y`) so funciona naquela
    // rede e naquele dia.*
    private static final String PADRAO = "http://127.0.0.1:4175";

    private SharedPreferences guardado;
    private WebViewMusical vista;

    /**
     * Subclasse do WebView que impede o Chromium de congelar a thread V8 quando a Activity
     * vai para segundo plano (`View.GONE`) enquanto ha musica a tocar (`musicaATocar`),
     * permitindo que o Pause/Play/Seguinte da barra de notificacoes execute imediatamente.
     * Quando a musica pausa em segundo plano, liberta `View.GONE` apos 450-650 ms para poupar bateria.
     */
    private final class WebViewMusical extends WebView {
        WebViewMusical(android.content.Context contexto) {
            super(contexto);
        }

        @Override
        protected void onWindowVisibilityChanged(int visibility) {
            if (visibility != View.VISIBLE && (musicaATocar || manterV8AtivoTemporario)) {
                super.onWindowVisibilityChanged(View.VISIBLE);
                return;
            }
            super.onWindowVisibilityChanged(visibility);
        }

        void acordarParaComandoEmSegundoPlano() {
            manterV8AtivoTemporario = true;
            super.onWindowVisibilityChanged(View.VISIBLE);
        }

        void liberarSuspensaoEmSegundoPlanoSeInativo() {
            if (!atividadeVisivel && !musicaATocar && !manterV8AtivoTemporario) {
                super.onWindowVisibilityChanged(View.GONE);
            }
        }

        void restaurarVisibilidadeEmPrimeiroPlano() {
            manterV8AtivoTemporario = false;
            super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    // =====================================================================
    // ***DIAGNOSTICO POR HTTP -- para medir o DOM sem `screencap`.***
    // =====================================================================
    // *MEDIDO: o `screencap` do emulador devolve **sempre a mesma imagem**
    // do app (`32C9C8AF…`), mesmo depois de reiniciar o emulador e
    // reinstalar o APK.* *O ecra inicial da' imagens novas — *logo o
    // compositor congela so' esta janela.*
    //
    // *Sem conseguir ver o ecra', a unica prova que resta e' o **CSS
    // computado**. *O `onPageFinished` ja' o tenta, mas corre **antes** de o
    // utilizador abrir o dialogo de importar — *e depois nunca mais.*
    //
    // *Aqui guarda-se a instancia para uma rota (`/api/medir`) poder pedir
    // uma medicao **a pedido**, a qualquer momento.*
    private static MainActivity ativa;

    /** *Corre `js` no WebView e entrega o resultado a `cb` (na thread da UI).* */
    public static void avaliar(String js, android.webkit.ValueCallback<String> cb) {
        MainActivity m = ativa;
        if (m == null || m.vista == null) {
            if (cb != null) cb.onReceiveValue("sem atividade");
            return;
        }
        m.runOnUiThread(() -> {
            try {
                m.vista.evaluateJavascript(js, cb);
            } catch (Throwable t) {
                if (cb != null) cb.onReceiveValue("erro: " + t);
            }
        });
    }

    /**
     * O servidor que vive DENTRO da app.
     *
     * Sem isto o apk era uma janela para o `server.mjs` no PC -- e sem PC (ou
     * sem a mesma rede, ou sem `adb reverse`) dizia ERR_CONNECTION_REFUSED.
     */
    private ServidorLocal servidor;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                Api31Splash.dispensarImediatamente(this);
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "dispensarSplash: " + t);
            }
        }
        setVolumeControlStream(android.media.AudioManager.STREAM_MUSIC);
        guardado = getSharedPreferences("roquetify", MODE_PRIVATE);

        contentorRaiz = criarContentorComInsets();
        setContentView(contentorRaiz);
        configurarJanelaEBarras();
        garantirBarrasDoSistemaVisiveis();
        contentorRaiz.requestApplyInsets();
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                callbackVoltarApi33 = Api33Voltar.registar(this, this::processarVoltar);
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "OnBackInvokedCallback indisponivel: " + t);
            }
        }

        // =====================================================================
        // O PAINEL NA BARRA DE NOTIFICACOES
        // =====================================================================
        // ***O pedido:*** *«adicionar painel de musica igual do spotify quando
        // desce a barra de notificacoes».*
        //
        // *O WebView nao regista `MediaSession` — *sem ela o Android nao
        // desenha painel nenhum.* *O `ServicoDeMedia` cria-a, fica em primeiro
        // plano, e faz de ponte: *os botoes da notificacao voltam para a
        // pagina por `evaluateJavascript`.*
        //
        // *O servico arranca aqui, e a pagina avisa-o do que esta' a tocar
        // por `RoquetifyMedia.estado(...)`.*
        ServicoDeMedia.ligarPonte(new ServicoDeMedia.Ponte() {
            @Override
            public void enviarParaAPagina(String evento) {
                final String accao = evento == null ? "" : evento;
                if ("pausar".equals(accao) || "parar".equals(accao)) {
                    musicaATocar = false;
                } else if ("tocar".equals(accao)) {
                    musicaATocar = true;
                } else if ("alternar".equals(accao)) {
                    musicaATocar = !musicaATocar;
                }
                final boolean forcarPausaDireta = "pausar".equals(accao) || "parar".equals(accao);
                final String js = "(function(){try{"
                        + "window.dispatchEvent(new CustomEvent('roquetify:media',{detail:{accao:" + aspasJs(accao) + "}}));"
                        + (forcarPausaDireta
                            ? "var a1=document.getElementById('audio-player');if(a1&&!a1.paused){try{a1.pause();}catch(e){}}"
                              + "var a2=document.getElementById('audio-player-b');if(a2&&!a2.paused){try{a2.pause();}catch(e){}}"
                              + "var todos=document.querySelectorAll('audio');for(var i=0;i<todos.length;i++){if(!todos[i].paused){try{todos[i].pause();}catch(e){}}}"
                            : "")
                        + "}catch(e){}})()";
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (vista == null) return;
                        if (musicaATocar) {
                            cancelarSuspensaoEmSegundoPlano();
                        }
                        try {
                            vista.acordarParaComandoEmSegundoPlano();
                            vista.resumeTimers();
                            vista.evaluateJavascript(js, null);
                        } catch (Throwable t) {
                            android.util.Log.w("Roquetify", "enviarParaAPagina: " + t);
                        }
                        if (!musicaATocar && !atividadeVisivel) {
                            agendarSuspensaoEmSegundoPlano(650L);
                        }
                    }
                });
            }
        });
        try {
            Intent servico = new Intent(this, ServicoDeMedia.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(servico);
            else startService(servico);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "servico de media nao arrancou: " + t);
        }

        // =====================================================================
        // ***A PERMISSAO DE NOTIFICACOES — sem ela o painel nao aparece.***
        // =====================================================================
        // *MEDIDO: o app **nunca** chamava `requestPermissions`.*
        // *No emulador o painel apareceu porque eu dei a permissao por `adb`:*
        //
        //     adb shell pm grant com.roquetify.desktop android.permission.POST_NOTIFICATIONS
        //
        // ***Num telemovel real esse comando nao existe.*** *O Android 13+ pede
        // a permissao em tempo de execucao, e sem ela o servico fica em
        // primeiro plano mas **a notificacao nao e' desenhada** — *e o
        // utilizador nao ve painel nenhum.*
        //
        // *Pede-se aqui, no arranque, uma vez. Se o utilizador recusar, a musica
        // toca na mesma — *so' nao ha' painel.*
        pedirPermissaoDeNotificacoes();

        // *E a de armazenamento — sem ela o download nao grava no Android 9.*
        pedirPermissaoDeArmazenamento();

        vista = new WebViewMusical(this);
        vista.setBackgroundColor(COR_FUNDO_NATIVO);
        String carimboApkAtual = calcularCarimboCacheApk();
        String carimboApkAnterior = guardado.getString(CHAVE_CARIMBO_CACHE_APK, "");
        if (!carimboApkAtual.isEmpty() && !carimboApkAtual.equals(carimboApkAnterior)) {
            android.util.Log.i("Roquetify", "APK atualizado (" + carimboApkAnterior + " -> " + carimboApkAtual
                    + ") — limpando cache HTTP do WebView");
            try {
                vista.clearCache(true);
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "clearCache: " + t);
            }
            guardado.edit().putString(CHAVE_CARIMBO_CACHE_APK, carimboApkAtual).apply();
            invalidarShellSwNoArranque = true;
        }
        // *O objecto que a pagina ve como `window.RoquetifyMedia`.*
        vista.addJavascriptInterface(new RoquetifyMedia(), "RoquetifyMedia");
        // *E a ponte do DOWNLOAD — *a que faltava para o botao dizer a verdade.*
        vista.addJavascriptInterface(new RoquetifyDownload(), "RoquetifyDownload");
        // *Ponte nativa Onda 8: navegador externo (Custom Tabs), foco e exportacao de arquivos texto.*
        vista.addJavascriptInterface(new RoquetifyNativo(), "RoquetifyNativo");
        vista.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null || url.isEmpty()) return;
            final String mimeSeguro = mimetype == null ? "" : mimetype.trim();
            String sugerido = "";
            try {
                sugerido = android.webkit.URLUtil.guessFileName(url, contentDisposition, mimeSeguro);
            } catch (Throwable ignored) { }
            if (sugerido == null || sugerido.isEmpty()) {
                sugerido = "roquetify-export.txt";
            }
            final String nomeArq = sugerido;
            if (url.startsWith("blob:") || url.startsWith("data:")) {
                final String jsExport =
                        "(function(){try{"
                        + "var mapa=window.__roquetifyDownloadNomes;"
                        + "var nome=(mapa&&mapa[" + aspasJs(url) + "])||" + aspasJs(nomeArq) + ";"
                        + "fetch(" + aspasJs(url) + ").then(function(r){return r.text();}).then(function(t){"
                        + "if(window.RoquetifyNativo){"
                        + "var res=window.RoquetifyNativo.salvarArquivoTexto(nome," + aspasJs(mimeSeguro) + ",t);"
                        + "if(res&&res.indexOf('\"ok\":true')>=0&&window.RoquetifyNativo.notificarArquivoSalvo){"
                        + "window.RoquetifyNativo.notificarArquivoSalvo(nome);"
                        + "}"
                        + "}"
                        + "}).catch(function(){});"
                        + "}catch(e){}})()";
                try {
                    vista.evaluateJavascript(jsExport, null);
                } catch (Throwable t) {
                    android.util.Log.w("Roquetify", "DownloadListener blob/data: " + t);
                }
            } else if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
                Thread td = new Thread(() -> {
                    try {
                        int pt = nomeArq.lastIndexOf('.');
                        String base = pt > 0 ? nomeArq.substring(0, pt) : nomeArq;
                        String ext = pt > 0 ? nomeArq.substring(pt + 1) : "m4a";
                        String caminho = ServidorLocal.Downloads.gravar(MainActivity.this, url, base, ext);
                        if (caminho != null && !caminho.isEmpty()) {
                            runOnUiThread(() -> Toast.makeText(
                                    MainActivity.this,
                                    "Salvo em Downloads/Roquetify: " + nomeArq,
                                    Toast.LENGTH_SHORT).show());
                        }
                    } catch (Throwable t) {
                        android.util.Log.w("Roquetify", "DownloadListener local: " + t);
                    }
                }, "roquetify-webview-dl");
                td.setDaemon(true);
                td.start();
            }
        });
        WebSettings s = vista.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setCacheMode(invalidarShellSwNoArranque ? WebSettings.LOAD_NO_CACHE : WebSettings.LOAD_DEFAULT);
        // Imunidade a escala de fonte do sistema (Samsung One UI 115-135%) para nunca quebrar rem/px:
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " RoquetifyAndroid/5.1.0");

        // =====================================================================
        // ***O TECLADO FECHA-SE QUANDO A PAGINA PEDE — E A PAGINA CONTROLA.***
        // =====================================================================
        // *MEDIDO no S8+ a 2026-11-11 (`dumpsys input_method`): ao tocar no ⚙
        // do topo, o dialogo «Configuracoes» abria com o teclado em cima —
        // `mShowExplicitlyRequested=true`, `mInputShown=true` — a tapar ~350 px
        // de 846.*
        //
        // *A causa e' o `showModal()` do `<dialog>`: foca o primeiro elemento
        // focavel, e o WebView do Android 9 pede o IME mesmo para campos com
        // `tabindex="-1"` e `aria-hidden`.*
        //
        // *Do lado do JS ja' se tira o foco (`app.js`, `sourceDialog.showModal`),
        // mas o IME ja' foi pedido — **so' o lado nativo o consegue fechar**
        // depois de aberto.*
        //
        // *Este `JavascriptInterface` da' a pagina a unica accao que o browser
        // nao tem: fechar o teclado.*
        vista.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface
            public void fecharTeclado() {
                runOnUiThread(() -> {
                    try {
                        android.view.inputmethod.InputMethodManager imm =
                            (android.view.inputmethod.InputMethodManager)
                                getSystemService(INPUT_METHOD_SERVICE);
                        if (imm != null) {
                            imm.hideSoftInputFromWindow(vista.getWindowToken(), 0);
                        }
                    } catch (Throwable t) {
                        android.util.Log.w("Roquetify", "fecharTeclado: " + t);
                    }
                });
            }
        }, "RoquetifyTeclado");

        vista.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(android.webkit.PermissionRequest request) {
                if (request == null) return;
                try {
                    android.net.Uri origem = request.getOrigin();
                    String host = origem != null && origem.getHost() != null ? origem.getHost().toLowerCase() : "";
                    boolean confiavel = "127.0.0.1".equals(host)
                            || "localhost".equals(host)
                            || host.endsWith(".spotify.com")
                            || "spotify.com".equals(host);
                    String[] pedidos = request.getResources();
                    if (confiavel && pedidos != null) {
                        java.util.List<String> conceder = new java.util.ArrayList<>();
                        for (String r : pedidos) {
                            if (android.webkit.PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(r)) {
                                conceder.add(r);
                            }
                        }
                        if (!conceder.isEmpty()) {
                            request.grant(conceder.toArray(new String[0]));
                            return;
                        }
                    }
                    request.deny();
                } catch (Throwable t) {
                    try { request.deny(); } catch (Throwable ignored) { }
                }
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {
                // ***Tudo o que o app escrever na consola aparece no `logcat`.***
                // *Sem isto, um erro de JS deixa o ecrã preto e nao ha' pista nenhuma.*
                android.util.Log.i("RoquetifyJS", m.message() + "  (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView webView,
                                             android.webkit.ValueCallback<android.net.Uri[]> filePathCallback,
                                             WebChromeClient.FileChooserParams fileChooserParams) {
                if (callbackArquivo != null) {
                    try { callbackArquivo.onReceiveValue(null); } catch (Throwable ignored) { }
                    callbackArquivo = null;
                }
                callbackArquivo = filePathCallback;
                try {
                    Intent intent = null;
                    if (fileChooserParams != null) {
                        try { intent = fileChooserParams.createIntent(); } catch (Throwable ignored) { }
                    }
                    if (intent == null) {
                        intent = new Intent(Intent.ACTION_GET_CONTENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("*/*");
                    }
                    String[] accept = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
                    if (accept != null && accept.length > 0) {
                        java.util.List<String> mimes = new java.util.ArrayList<>();
                        for (String a : accept) {
                            if (a == null) continue;
                            String t = a.trim();
                            if (t.isEmpty()) continue;
                            if (t.contains("/")) {
                                mimes.add(t);
                            } else if (t.equalsIgnoreCase(".json")) {
                                mimes.add("application/json");
                                mimes.add("text/plain");
                            } else if (t.equalsIgnoreCase(".csv")) {
                                mimes.add("text/csv");
                                mimes.add("text/comma-separated-values");
                                mimes.add("text/plain");
                            } else if (t.equalsIgnoreCase(".lrc") || t.equalsIgnoreCase(".txt")) {
                                mimes.add("text/plain");
                                mimes.add("application/octet-stream");
                            } else {
                                mimes.add("*/*");
                            }
                        }
                        if (mimes.isEmpty() || mimes.contains("*/*")) {
                            intent.setType("*/*");
                        } else if (mimes.size() == 1) {
                            intent.setType(mimes.get(0));
                        } else {
                            intent.setType("*/*");
                            intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
                        }
                    } else {
                        intent.setType("*/*");
                    }
                    if (fileChooserParams != null
                            && fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(Intent.createChooser(intent, "Escolher arquivo"), REQ_ESCOLHER_ARQUIVO);
                    return true;
                } catch (Throwable t) {
                    android.util.Log.w("Roquetify", "onShowFileChooser falhou: " + t);
                    if (callbackArquivo != null) {
                        try { callbackArquivo.onReceiveValue(null); } catch (Throwable ignored) { }
                        callbackArquivo = null;
                    }
                    return false;
                }
            }
        });
        vista.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView v, String url, Bitmap icone) {
                // *nada: o carregamento é rápido na rede local*
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest request) {
                if (request == null || !request.isForMainFrame()) {
                    return false;
                }
                String url = request.getUrl() != null ? request.getUrl().toString() : null;
                if (deveAbrirNoNavegadorExterno(url)) {
                    abrirUrlExternaInterno(url);
                    return true;
                }
                return false;
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (deveAbrirNoNavegadorExterno(url)) {
                    abrirUrlExternaInterno(url);
                    return true;
                }
                return false;
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(WebView v, int codigo, String descricao, String url) {
                // ***Somente erro do servidor local 127.0.0.1 derruba para tela de ajuda.***
                if (url != null && url.startsWith("http://127.0.0.1:")) {
                    mostrarAjuda("Não consegui falar com o servidor.\n" + descricao);
                }
            }

            @Override
            public void onReceivedError(WebView v,
                                        android.webkit.WebResourceRequest request,
                                        android.webkit.WebResourceError error) {
                if (request == null || !request.isForMainFrame() || request.getUrl() == null) return;
                String url = request.getUrl().toString();
                if (url.startsWith("http://127.0.0.1:")) {
                    CharSequence desc = error != null ? error.getDescription() : "";
                    mostrarAjuda("Não consegui falar com o servidor.\n" + desc);
                }
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                android.util.Log.i("Roquetify", "PAGINA CARREGADA: " + url);
                try {
                    v.evaluateJavascript(
                            "try{var r=document.documentElement;if(r){r.style.setProperty('--android-inset-top','0px');r.style.setProperty('--android-inset-bottom','0px');}"
                            + "if(!window.__roquetifyDlHook){window.__roquetifyDlHook=1;window.__roquetifyDownloadNomes={};var oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){try{if(this.download&&this.href)window.__roquetifyDownloadNomes[this.href]=this.download;}catch(e){}return oc.apply(this,arguments);};}"
                            + "}catch(e){}",
                            null);
                } catch (Throwable ignored) { }
                boolean origemLocal = url != null
                        && (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:"));
                if (origemLocal && invalidarShellSwNoArranque) {
                    invalidarShellSwNoArranque = false;
                    restaurarModoCachePadrao = true;
                    aguardandoValidacaoCacheAbertura = true;
                    final String jsInvalidarShell =
                            "(function(){try{"
                            + "var avisar=function(rec){try{if(window.RoquetifyNativo&&window.RoquetifyNativo.sinalizarCacheShellPronto)window.RoquetifyNativo.sinalizarCacheShellPronto(Boolean(rec));}catch(e){}};"
                            + "if(navigator.serviceWorker&&navigator.serviceWorker.getRegistrations){"
                            + "navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){try{r.update();}catch(e){}});}).catch(function(){});"
                            + "}"
                            + "if(window.caches&&window.caches.keys){"
                            + "window.caches.keys().then(function(ks){"
                            + "var alvos=ks.filter(function(k){return String(k).indexOf('roquetify-shell-')===0;});"
                            + "if(!alvos.length){avisar(false);return;}"
                            + "Promise.all(alvos.map(function(k){return window.caches.delete(k);})).then(function(){"
                            + "avisar(true);"
                            + "window.location.reload();"
                            + "}).catch(function(){avisar(false);});"
                            + "}).catch(function(){avisar(false);});"
                            + "}else{avisar(false);}"
                            + "}catch(e){try{if(window.RoquetifyNativo&&window.RoquetifyNativo.sinalizarCacheShellPronto)window.RoquetifyNativo.sinalizarCacheShellPronto(false);}catch(x){}}})()";
                    try {
                        v.evaluateJavascript(jsInvalidarShell, null);
                    } catch (Throwable ignored) {
                        aguardandoValidacaoCacheAbertura = false;
                        agendarFechoSuaveTelaAbertura(180L);
                    }
                    handlerPrincipal.postDelayed(() -> {
                        if (restaurarModoCachePadrao && vista != null) {
                            restaurarModoCachePadrao = false;
                            try { vista.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); } catch (Throwable ignored) { }
                        }
                    }, 4000);
                } else if (origemLocal) {
                    if (restaurarModoCachePadrao) {
                        restaurarModoCachePadrao = false;
                        try { v.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); } catch (Throwable ignored) { }
                    }
                    aguardandoValidacaoCacheAbertura = false;
                    agendarFechoSuaveTelaAbertura(180L);
                }
            }
        });

        // =====================================================================
        // ARRANQUE ASSINCRONO + TELA DE ABERTURA ANIMADA (60/120 FPS)
        // =====================================================================
        // Monta o WebView por baixo e a TelaAberturaAnimada por cima em < 16 ms,
        // enquanto a extracao inicial do NodeRuntime / arranque do ServidorLocal
        // corre na thread "Roquetify-Boot" sem nunca bloquear a UI thread.
        ativa = this;
        contentorRaiz.addView(vista, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        final boolean temNodeRuntime = existeClasseNodeRuntime();
        final boolean extracaoInicial = (temNodeRuntime
                && !new java.io.File(getFilesDir(), "runtime-v2/.versao").exists())
                || invalidarShellSwNoArranque;
        telaAbertura = new TelaAberturaAnimada(this);
        telaAbertura.definirLegenda(extracaoInicial
                ? "Preparando seu palco musical…"
                : "Sintonizando sua música…");
        contentorRaiz.addView(telaAbertura, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        telaAbertura.iniciarAnimacao();

        Thread threadBoot = new Thread(
                () -> executarArranqueEmSegundoPlano(temNodeRuntime, extracaoInicial),
                "Roquetify-Boot");
        threadBoot.setDaemon(true);
        threadBoot.start();
    }

    private static boolean existeClasseNodeRuntime() {
        try {
            Class.forName("com.roquetify.desktop.NodeRuntime");
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static int obterPortaNodeViaReflexao() {
        try {
            Class<?> cls = Class.forName("com.roquetify.desktop.NodeRuntime");
            return cls.getField("PORTA").getInt(null);
        } catch (Throwable ignored) {
            return 4173;
        }
    }

    private Thread tentarArrancarNodeViaReflexao() {
        try {
            Class<?> cls = Class.forName("com.roquetify.desktop.NodeRuntime");
            Object res = cls.getMethod("arrancar", android.content.Context.class).invoke(null, this);
            return (res instanceof Thread) ? (Thread) res : null;
        } catch (Throwable e) {
            android.util.Log.w("Roquetify", "Node indisponivel: " + e);
            return null;
        }
    }

    private void atualizarLegendaAbertura(final String texto) {
        runOnUiThread(() -> {
            if (!destruida && telaAbertura != null) {
                telaAbertura.definirLegenda(texto);
            }
        });
    }

    private void executarArranqueEmSegundoPlano(boolean tentarNode, boolean extracaoInicial) {
        String endereco = null;
        boolean nodeOk = false;
        if (tentarNode && !destruida) {
            Thread t = tentarArrancarNodeViaReflexao();
            if (destruida) return;
            if (t != null) {
                atualizarLegendaAbertura("Iniciando motor de áudio…");
                int portaNode = obterPortaNodeViaReflexao();
                nodeOk = esperarNode(t, portaNode);
                if (nodeOk) {
                    endereco = "http://127.0.0.1:" + portaNode + "/";
                    guardado.edit().putString(CHAVE, endereco).apply();
                    android.util.Log.i("Roquetify", "NODE PRONTO: " + endereco);
                }
            }
        }
        if (!nodeOk && !destruida) {
            if (extracaoInicial) {
                atualizarLegendaAbertura("Iniciando motor de áudio…");
            }
            ServidorLocal srv = new ServidorLocal(this);
            int porta = srv.arrancar();
            if (destruida) {
                srv.parar();
                return;
            }
            servidor = srv;
            if (porta > 0) {
                endereco = "http://127.0.0.1:" + porta + "/";
                guardado.edit().putString(CHAVE, endereco).apply();
                android.util.Log.i("Roquetify", "SERVIDOR LOCAL PRONTO: " + endereco);
            } else {
                endereco = guardado.getString(CHAVE, null);
                android.util.Log.e("Roquetify", "servidor local FALHOU - a usar o guardado");
            }
        }
        if (destruida) return;
        final String enderecoFinal = endereco;
        runOnUiThread(() -> {
            if (destruida) return;
            if (enderecoFinal == null) {
                mostrarAjuda(null);
            } else {
                if (telaAbertura != null) {
                    telaAbertura.definirLegenda(extracaoInicial
                            ? "Carregando sua biblioteca…"
                            : "Sintonizando sua música…");
                }
                carregar(enderecoFinal);
            }
        });
    }

    /**
     * Espera ate ~15 s (84 tentativas de 180 ms) que o Node responda em {@code 127.0.0.1:portaNode}.
     */
    private boolean esperarNode(Thread threadNode, int portaNode) {
        for (int i = 0; i < 84; i++) {
            if (destruida) return false;
            try {
                java.net.Socket s = new java.net.Socket();
                s.connect(new java.net.InetSocketAddress("127.0.0.1", portaNode), 250);
                s.close();
                android.util.Log.i("Roquetify", "Node aceitou ligacao apos " + (i * 180) + " ms");
                return true;
            } catch (Throwable ignored) {
                if (threadNode != null && !threadNode.isAlive() && i >= 2) {
                    android.util.Log.w("Roquetify", "Thread Node encerrou cedo; caindo para ServidorLocal");
                    break;
                }
                try { Thread.sleep(180); } catch (InterruptedException e) { return false; }
            }
        }
        android.util.Log.w("Roquetify", "Node nao respondeu em 15 s; caindo para ServidorLocal");
        try {
            java.io.File lg = new java.io.File(getFilesDir(), "runtime-v2/node.log");
            if (lg.exists()) {
                try (java.io.BufferedReader br = new java.io.BufferedReader(
                        new java.io.InputStreamReader(new java.io.FileInputStream(lg), "UTF-8"))) {
                    String li;
                    while ((li = br.readLine()) != null) android.util.Log.i("RoquetifyNodeLog", li);
                }
            }
        } catch (Throwable ignored) { }
        return false;
    }

    private void agendarFechoSuaveTelaAbertura(long atrasoMs) {
        if (telaAbertura == null || fechoAberturaAgendado || aguardandoValidacaoCacheAbertura) return;
        fechoAberturaAgendado = true;
        handlerPrincipal.removeCallbacks(tarefaFechoSuaveAbertura);
        handlerPrincipal.postDelayed(tarefaFechoSuaveAbertura, Math.max(0L, atrasoMs));
    }

    private void agendarFechoSegurancaTelaAbertura(long atrasoMs) {
        if (telaAbertura == null) return;
        handlerPrincipal.removeCallbacks(tarefaFechoSegurancaAbertura);
        handlerPrincipal.postDelayed(tarefaFechoSegurancaAbertura, Math.max(500L, atrasoMs));
    }

    private void encerrarTelaAberturaSuavemente() {
        handlerPrincipal.removeCallbacks(tarefaFechoSuaveAbertura);
        handlerPrincipal.removeCallbacks(tarefaFechoSegurancaAbertura);
        final TelaAberturaAnimada overlay = telaAbertura;
        if (overlay == null) return;
        overlay.encerrarComAnimacao(this::removerTelaAberturaImediatamente);
    }

    private void removerTelaAberturaImediatamente() {
        handlerPrincipal.removeCallbacks(tarefaFechoSuaveAbertura);
        handlerPrincipal.removeCallbacks(tarefaFechoSegurancaAbertura);
        TelaAberturaAnimada overlay = telaAbertura;
        telaAbertura = null;
        fechoAberturaAgendado = false;
        aguardandoValidacaoCacheAbertura = false;
        if (overlay != null) {
            overlay.pararAnimacao();
            if (overlay.getParent() instanceof ViewGroup) {
                ((ViewGroup) overlay.getParent()).removeView(overlay);
            }
        }
    }

    /** *Carrega o app dentro do contentor com WindowInsets nativos.* */
    private void carregar(String endereco) {
        if (contentorRaiz == null) {
            contentorRaiz = criarContentorComInsets();
            setContentView(contentorRaiz);
        }
        if (vista.getParent() != contentorRaiz) {
            if (vista.getParent() instanceof ViewGroup) {
                ((ViewGroup) vista.getParent()).removeView(vista);
            }
            for (int i = contentorRaiz.getChildCount() - 1; i >= 0; i--) {
                View filho = contentorRaiz.getChildAt(i);
                if (filho != telaAbertura) {
                    contentorRaiz.removeViewAt(i);
                }
            }
            contentorRaiz.addView(vista, 0, new android.widget.FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));
        }
        if (telaAbertura != null && telaAbertura.getParent() == contentorRaiz) {
            telaAbertura.bringToFront();
            agendarFechoSegurancaTelaAbertura(5500L);
        }
        garantirBarrasDoSistemaVisiveis();
        contentorRaiz.requestApplyInsets();
        vista.loadUrl(endereco);
    }

    /**
     * *O ecrã de ajuda — *e é também o ecrã de configuração do endereço.*
     *
     * *Mostra-se:*
     *   - na primeira abertura (*não há endereço guardado*)
     *   - quando o servidor não responde
     *   - e sempre que o utilizador carrega em «Mudar endereço»
     */
    private void mostrarAjuda(String erro) {
        removerTelaAberturaImediatamente();
        LinearLayout caixa = new LinearLayout(this);
        caixa.setOrientation(LinearLayout.VERTICAL);
        caixa.setPadding(48, 72, 48, 48);
        caixa.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView titulo = new TextView(this);
        titulo.setText("Roquetify");
        titulo.setTextSize(28);
        titulo.setGravity(Gravity.CENTER);
        caixa.addView(titulo);

        TextView explicacao = new TextView(this);
        explicacao.setText(
            (erro == null ? "" : erro + "\n\n") +
            "O app no celular fala com o servidor que corre no seu computador.\n\n" +
            "No PC, abra a pasta do app e execute:\n\n" +
            "    node server.mjs\n\n" +
            "Depois escreva aqui o endereço que aparecer — normalmente\n" +
            "    http://<ip-do-pc>:4173\n\n" +
            "O celular tem de estar na MESMA rede Wi-Fi do PC.");
        explicacao.setTextSize(15);
        explicacao.setPadding(0, 32, 0, 24);
        caixa.addView(explicacao);

        EditText campo = new EditText(this);
        campo.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        campo.setHint(PADRAO);
        String actual = guardado.getString(CHAVE, null);
        campo.setText(actual == null ? PADRAO : actual);
        caixa.addView(campo, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button botao = new Button(this);
        botao.setText("Ligar");
        botao.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String texto = campo.getText().toString().trim();
                if (texto.isEmpty()) { Toast.makeText(MainActivity.this, "Escreva o endereço do PC.", Toast.LENGTH_SHORT).show(); return; }
                // *Aceita «192.168.1.8:4173» sem o esquema — *e o teclado do
                // celular não tem a barra inclinada fácil de encontrar.*
                if (!texto.startsWith("http://") && !texto.startsWith("https://")) texto = "http://" + texto;
                guardado.edit().putString(CHAVE, texto).apply();
                carregar(texto);
            }
        });
        caixa.addView(botao, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(COR_FUNDO_NATIVO);
        scroll.addView(caixa, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        if (contentorRaiz == null) {
            contentorRaiz = criarContentorComInsets();
            setContentView(contentorRaiz);
        }
        contentorRaiz.removeAllViews();
        contentorRaiz.addView(scroll, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        garantirBarrasDoSistemaVisiveis();
        contentorRaiz.requestApplyInsets();
    }

    @SuppressWarnings("deprecation")
    private void configurarJanelaEBarras() {
        try {
            android.view.Window janela = getWindow();
            if (janela == null) return;
            janela.getDecorView();
            janela.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(COR_FUNDO_NATIVO));
            janela.clearFlags(
                    android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN
                            | android.view.WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                            | android.view.WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            janela.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            janela.setStatusBarColor(COR_FUNDO_NATIVO);
            janela.setNavigationBarColor(COR_FUNDO_NATIVO);
            if (Build.VERSION.SDK_INT >= 29) {
                Api29Janela.desativarContrasteForcado(janela);
            }
            if (Build.VERSION.SDK_INT >= 30) {
                Api30Janela.configurar(janela);
            } else if (Build.VERSION.SDK_INT >= 28) {
                Api28Janela.configurarRecorte(janela);
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "configurarJanelaEBarras: " + t);
        }
    }

    @SuppressWarnings("deprecation")
    private void garantirBarrasDoSistemaVisiveis() {
        try {
            android.view.Window janela = getWindow();
            if (janela == null) return;
            if (Build.VERSION.SDK_INT >= 30) {
                Api30Janela.reaplicarBarrasVisiveis(janela);
            } else {
                View decor = janela.peekDecorView();
                if (decor != null) {
                    decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                }
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "garantirBarrasDoSistemaVisiveis: " + t);
        }
    }

    /**
     * Contentor raiz que absorve os WindowInsets reais (statusBars + displayCutout no topo,
     * navigationBars / teclado IME no fundo). Garante zero sobreposicao com o furo da camera
     * (S20 FE / One UI) e com a barra de gestos no Android 8-15 (targetSdkVersion=35).
     */
    @SuppressWarnings("deprecation")
    private android.widget.FrameLayout criarContentorComInsets() {
        android.widget.FrameLayout raiz = new android.widget.FrameLayout(this);
        raiz.setBackgroundColor(COR_FUNDO_NATIVO);
        raiz.setOnApplyWindowInsetsListener((v, insets) -> {
            if (insets == null) return null;
            try {
                if (Build.VERSION.SDK_INT >= 30) {
                    return Api30Janela.aplicarInsets(v, insets);
                }
                int esq = insets.getSystemWindowInsetLeft();
                int topo = insets.getSystemWindowInsetTop();
                int dir = insets.getSystemWindowInsetRight();
                int fundo = insets.getSystemWindowInsetBottom();
                if (Build.VERSION.SDK_INT >= 28) {
                    int[] ajustados = Api28Janela.somarRecorte(insets, esq, topo, dir, fundo);
                    esq = ajustados[0];
                    topo = ajustados[1];
                    dir = ajustados[2];
                    fundo = ajustados[3];
                }
                if (v.getPaddingLeft() != esq || v.getPaddingTop() != topo
                        || v.getPaddingRight() != dir || v.getPaddingBottom() != fundo) {
                    v.setPadding(esq, topo, dir, fundo);
                }
                return insets.consumeSystemWindowInsets();
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "aplicarInsets: " + t);
                return insets;
            }
        });
        return raiz;
    }

    @SuppressWarnings("deprecation")
    private String calcularCarimboCacheApk() {
        try {
            android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            long codigo = Build.VERSION.SDK_INT >= 28
                    ? Api28Janela.codigoVersaoLongo(pInfo)
                    : (long) pInfo.versionCode;
            long tamanhoApk = 0L;
            if (pInfo.applicationInfo != null && pInfo.applicationInfo.sourceDir != null) {
                tamanhoApk = new java.io.File(pInfo.applicationInfo.sourceDir).length();
            }
            return codigo + ":" + pInfo.lastUpdateTime + ":" + tamanhoApk;
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "calcularCarimboCacheApk: " + t);
            return "";
        }
    }

    private static final class Api28Janela {
        static long codigoVersaoLongo(android.content.pm.PackageInfo pInfo) {
            return pInfo.getLongVersionCode();
        }

        static void configurarRecorte(android.view.Window janela) {
            android.view.WindowManager.LayoutParams lp = janela.getAttributes();
            lp.layoutInDisplayCutoutMode =
                    android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            janela.setAttributes(lp);
        }

        static int[] somarRecorte(android.view.WindowInsets insets, int esq, int topo, int dir, int fundo) {
            android.view.DisplayCutout recorte = insets.getDisplayCutout();
            if (recorte != null) {
                esq = Math.max(esq, recorte.getSafeInsetLeft());
                topo = Math.max(topo, recorte.getSafeInsetTop());
                dir = Math.max(dir, recorte.getSafeInsetRight());
                fundo = Math.max(fundo, recorte.getSafeInsetBottom());
            }
            return new int[] { esq, topo, dir, fundo };
        }
    }

    private static final class Api29Janela {
        static void desativarContrasteForcado(android.view.Window janela) {
            janela.setStatusBarContrastEnforced(false);
            janela.setNavigationBarContrastEnforced(false);
        }
    }

    private static final class Api30Janela {
        static void configurar(android.view.Window janela) {
            View decor = janela.peekDecorView();
            if (decor == null) decor = janela.getDecorView();
            janela.setDecorFitsSystemWindows(false);
            android.view.WindowManager.LayoutParams lp = janela.getAttributes();
            lp.layoutInDisplayCutoutMode =
                    android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            janela.setAttributes(lp);
            if (decor != null) {
                reaplicarBarrasVisiveis(janela);
            }
        }

        static void reaplicarBarrasVisiveis(android.view.Window janela) {
            View decor = janela.peekDecorView();
            if (decor == null) return;
            android.view.WindowInsetsController ctrl = decor.getWindowInsetsController();
            if (ctrl != null) {
                ctrl.show(android.view.WindowInsets.Type.statusBars()
                        | android.view.WindowInsets.Type.navigationBars());
                ctrl.setSystemBarsAppearance(
                        0,
                        android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            }
        }

        static android.view.WindowInsets aplicarInsets(View v, android.view.WindowInsets insets) {
            android.graphics.Insets barras = insets.getInsets(
                    android.view.WindowInsets.Type.systemBars()
                            | android.view.WindowInsets.Type.displayCutout());
            android.graphics.Insets ime = insets.getInsets(
                    android.view.WindowInsets.Type.ime());
            int esq = barras.left;
            int topo = barras.top;
            int dir = barras.right;
            int fundo = Math.max(barras.bottom, ime.bottom);
            if (v.getPaddingLeft() != esq || v.getPaddingTop() != topo
                    || v.getPaddingRight() != dir || v.getPaddingBottom() != fundo) {
                v.setPadding(esq, topo, dir, fundo);
            }
            return android.view.WindowInsets.CONSUMED;
        }
    }

    private static final class Api31Splash {
        static void dispensarImediatamente(Activity atividade) {
            android.window.SplashScreen splash = atividade.getSplashScreen();
            if (splash != null) {
                splash.setOnExitAnimationListener(splashView -> {
                    try {
                        splashView.animate()
                                .alpha(0f)
                                .setDuration(160L)
                                .setInterpolator(new android.view.animation.DecelerateInterpolator())
                                .withEndAction(() -> {
                                    try {
                                        splashView.remove();
                                    } catch (Throwable ignored) { }
                                })
                                .start();
                    } catch (Throwable t) {
                        try {
                            splashView.remove();
                        } catch (Throwable ignored) { }
                    }
                });
            }
        }
    }

    private static final class Api33Voltar {
        static Object registar(Activity atividade, Runnable acao) {
            android.window.OnBackInvokedCallback cb = acao::run;
            atividade.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
            return cb;
        }

        static void desregistar(Activity atividade, Object token) {
            if (token instanceof android.window.OnBackInvokedCallback) {
                atividade.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(
                        (android.window.OnBackInvokedCallback) token);
            }
        }
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration novaConfig) {
        super.onConfigurationChanged(novaConfig);
        if (vista != null) {
            WebSettings ws = vista.getSettings();
            ws.setTextZoom(100);
            ws.setMediaPlaybackRequiresUserGesture(false);
        }
        garantirBarrasDoSistemaVisiveis();
        if (contentorRaiz != null) {
            contentorRaiz.requestApplyInsets();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focada) {
        super.onWindowFocusChanged(focada);
        if (focada) {
            garantirBarrasDoSistemaVisiveis();
            if (contentorRaiz != null) {
                contentorRaiz.requestApplyInsets();
            }
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        atividadeVisivel = true;
        cancelarSuspensaoEmSegundoPlano();
        if (vista != null) {
            try {
                vista.restaurarVisibilidadeEmPrimeiroPlano();
                vista.resumeTimers();
            } catch (Throwable ignored) { }
        }
        notificarVisibilidade(false);
    }

    @Override
    protected void onStop() {
        atividadeVisivel = false;
        notificarVisibilidade(true);
        if (!musicaATocar) {
            agendarSuspensaoEmSegundoPlano(400L);
        }
        super.onStop();
    }

    private void notificarVisibilidade(boolean oculta) {
        if (vista == null) return;
        final String js = "window.dispatchEvent(new CustomEvent('roquetify:visibilidade',{detail:{oculta:"
                + (oculta ? "true" : "false") + "}}))";
        try {
            vista.evaluateJavascript(js, null);
        } catch (Throwable ignored) { }
    }

    private static final String JS_VOLTAR_CELULAR =
            "(function(){"
            + "try{"
            + "if(typeof window.__roquetifyVoltarCelular==='function'){"
            + "if(window.__roquetifyVoltarCelular())return 'consumido';"
            + "}else{"
            + "if(typeof window.__roquetifyConsumirVoltar==='function'&&window.__roquetifyConsumirVoltar())return 'consumido';"
            + "var menu=document.querySelector('#track-context-menu:not([hidden]),.qol-menu-contexto:not([hidden]),.context-menu:not([hidden]),#context-menu:not([hidden])');"
            + "if(menu){menu.hidden=true;return 'consumido';}"
            + "var gavetas=['queue-panel','lyrics-panel','eq-panel','tools-panel','mais-ouvidos','ajuda-panel','menu-do-topo'];"
            + "for(var i=0;i<gavetas.length;i++){var g=document.getElementById(gavetas[i]);if(g&&!g.hidden){g.hidden=true;return 'consumido';}}"
            + "}"
            + "var dlgs=document.querySelectorAll('dialog[open]');"
            + "if(dlgs&&dlgs.length>0){var d=dlgs[dlgs.length-1];if(typeof d.close==='function')d.close();else d.removeAttribute('open');return 'consumido';}"
            + "var vtr=document.getElementById('vitrine');"
            + "if(vtr&&!vtr.hidden){var fc=document.getElementById('vitrine-close');if(fc)fc.click();else vtr.hidden=true;return 'consumido';}"
            + "if(typeof window.__roquetifyVoltarCelular!=='function'){"
            + "var h=String(window.location.hash||'');"
            + "if(h&&h!=='#'&&h!=='#/'&&h!=='#/home'&&h.indexOf('#/home?')!==0){window.location.hash='#/home';return 'consumido';}"
            + "}"
            + "var noApp=Boolean(document.querySelector('.desktop-shell,#main-content,#home-view'));"
            + "if(!noApp)return 'fora_do_app';"
            + "var aud=document.querySelector('audio');"
            + "return (aud&&!aud.paused)?'raiz_tocando':'raiz';"
            + "}catch(e){return 'erro';}"
            + "})()";

    private void processarVoltar() {
        if (vista != null && contentorRaiz != null && vista.getParent() == contentorRaiz) {
            try {
                vista.evaluateJavascript(JS_VOLTAR_CELULAR, resultado -> {
                    String estadoVoltar = resultado == null ? "" : resultado.replace("\"", "").trim();
                    if ("consumido".equals(estadoVoltar)) {
                        return;
                    }
                    if ("fora_do_app".equals(estadoVoltar) && vista != null && vista.canGoBack()) {
                        vista.goBack();
                        return;
                    }
                    // Na raiz (#/home), especialmente enquanto ha musica a tocar (musicaATocar / raiz_tocando),
                    // envia a tarefa para segundo plano em vez de finish() para nunca interromper o audio.
                    moveTaskToBack(true);
                });
                return;
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "processarVoltar erro: " + t);
            }
        }
        moveTaskToBack(true);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        processarVoltar();
    }

    // =========================================================================
    // A PONTE `window.RoquetifyMedia` — a pagina avisa o que esta' a tocar
    // =========================================================================
    /** *Escapa uma string para JavaScript. Devolve as aspas incluidas.* */
    private static String aspasJs(String s) {
        if (s == null) return "\"\"";
        StringBuilder b = new StringBuilder(s.length() + 2);
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c == '\n') b.append("\\n");
            else if (c == '\r') b.append("\\r");
            else if (c < 0x20) b.append(' ');
            else b.append(c);
        }
        b.append('"');
        return b.toString();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_ESCOLHER_ARQUIVO) return;
        android.webkit.ValueCallback<android.net.Uri[]> cb = callbackArquivo;
        callbackArquivo = null;
        if (cb == null) return;
        android.net.Uri[] resultado = null;
        try {
            if (resultCode == Activity.RESULT_OK && data != null) {
                android.content.ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    java.util.List<android.net.Uri> lista = new java.util.ArrayList<>();
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        android.net.Uri u = clip.getItemAt(i) != null ? clip.getItemAt(i).getUri() : null;
                        if (u != null) lista.add(u);
                    }
                    if (!lista.isEmpty()) resultado = lista.toArray(new android.net.Uri[0]);
                } else if (data.getData() != null) {
                    resultado = new android.net.Uri[] { data.getData() };
                } else {
                    resultado = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                }
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "onActivityResult arquivo: " + t);
        }
        try {
            cb.onReceiveValue(resultado);
        } catch (Throwable ignored) { }
    }

    /**
     * Tela de abertura nativa acelerada por hardware (60/120 FPS, zero GC em onDraw):
     * - Fundo aurora obsidian (#080A10) com brilhos radiais esmeralda (#1ED760) e indigo (#6366F1);
     * - Emblema squircle 92dp x 92dp (raio 26dp) com entrada OvershootInterpolator e halo pulsante;
     * - 5 barras sonoras arredondadas do Roquetify (proporcoes exatas de icons/roquetify.svg) em onda harmonica;
     * - Titulo "Roquetify", legenda viva do estagio de arranque e pilula shimmer esmeralda deslizante.
     */
    private static final class TelaAberturaAnimada extends View {
        private static final float[] ALTURA_MIN_FRAC = { 0.17f, 0.29f, 0.39f, 0.24f, 0.14f };
        private static final float[] ALTURA_MAX_FRAC = { 0.43f, 0.69f, 0.85f, 0.58f, 0.37f };
        private static final float[] VEL_BARRA = { 4.1f, 5.2f, 4.6f, 5.6f, 4.3f };
        private static final float[] FASE_BARRA = { 0.0f, 0.85f, 1.72f, 2.60f, 3.48f };

        private final float dp;
        private final float sp;
        private final android.view.animation.OvershootInterpolator interpoladorEntrada =
                new android.view.animation.OvershootInterpolator(1.16f);

        private final android.graphics.Paint tintaFundo =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaAuroraVerde =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaAuroraIndigo =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaHalo =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaSquircle =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaBordaSquircle =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaBarra =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaTitulo =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaLegenda =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaTrilha =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tintaShimmer =
                new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);

        private final android.graphics.RectF retSquircle = new android.graphics.RectF();
        private final android.graphics.RectF retHalo = new android.graphics.RectF();
        private final android.graphics.RectF retBarra = new android.graphics.RectF();
        private final android.graphics.RectF retTrilha = new android.graphics.RectF();
        private final android.graphics.Path caminhoTrilha = new android.graphics.Path();
        private final android.graphics.Matrix matrizShimmer = new android.graphics.Matrix();

        private android.graphics.LinearGradient shaderShimmer;
        private android.animation.ValueAnimator animadorOnda;
        private boolean encerrando = false;
        private long inicioUptimeMs = 0L;
        private float tempoSegundos = 0f;
        private float cx = 0f;
        private float cyEmblema = 0f;
        private float ladoSquircle = 0f;
        private float larguraTrilha = 0f;
        private float larguraCapsulaShimmer = 0f;
        private String legenda = "Sintonizando sua música…";

        TelaAberturaAnimada(android.content.Context contexto) {
            super(contexto);
            android.util.DisplayMetrics dm = contexto.getResources().getDisplayMetrics();
            this.dp = dm.density > 0f ? dm.density : 3f;
            this.sp = dm.scaledDensity > 0f ? dm.scaledDensity : this.dp;
            setClickable(true);
            setFocusable(false);

            tintaFundo.setStyle(android.graphics.Paint.Style.FILL);
            tintaFundo.setColor(0xFF080A10);

            tintaAuroraVerde.setStyle(android.graphics.Paint.Style.FILL);
            tintaAuroraIndigo.setStyle(android.graphics.Paint.Style.FILL);

            tintaHalo.setStyle(android.graphics.Paint.Style.STROKE);
            tintaHalo.setStrokeWidth(1.4f * dp);
            tintaHalo.setColor(0x361ED760);

            tintaSquircle.setStyle(android.graphics.Paint.Style.FILL);

            tintaBordaSquircle.setStyle(android.graphics.Paint.Style.STROKE);
            tintaBordaSquircle.setStrokeWidth(1.5f * dp);

            tintaBarra.setStyle(android.graphics.Paint.Style.FILL);

            tintaTitulo.setColor(0xFFF5F7FA);
            tintaTitulo.setTextSize(23f * sp);
            tintaTitulo.setTextAlign(android.graphics.Paint.Align.CENTER);
            tintaTitulo.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.BOLD));
            if (Build.VERSION.SDK_INT >= 21) {
                tintaTitulo.setLetterSpacing(0.015f);
            }

            tintaLegenda.setColor(0xFF98A2B3);
            tintaLegenda.setTextSize(13f * sp);
            tintaLegenda.setTextAlign(android.graphics.Paint.Align.CENTER);
            tintaLegenda.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.NORMAL));

            tintaTrilha.setStyle(android.graphics.Paint.Style.FILL);
            tintaTrilha.setColor(0xFF1B2230);

            tintaShimmer.setStyle(android.graphics.Paint.Style.FILL);
        }

        private static boolean animacoesAtivasNoSistema() {
            if (Build.VERSION.SDK_INT >= 26) {
                return android.animation.ValueAnimator.areAnimatorsEnabled();
            }
            return true;
        }

        void definirLegenda(String novoTexto) {
            if (novoTexto == null || novoTexto.isEmpty()) return;
            if (!novoTexto.equals(this.legenda)) {
                this.legenda = novoTexto;
                invalidate();
            }
        }

        void iniciarAnimacao() {
            inicioUptimeMs = android.os.SystemClock.uptimeMillis();
            if (!animacoesAtivasNoSistema()) {
                tempoSegundos = 0.35f;
                invalidate();
                return;
            }
            if (animadorOnda != null && animadorOnda.isRunning()) return;
            animadorOnda = android.animation.ValueAnimator.ofFloat(0f, 1f);
            animadorOnda.setDuration(1000L);
            animadorOnda.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            animadorOnda.setInterpolator(new android.view.animation.LinearInterpolator());
            animadorOnda.addUpdateListener(anim -> {
                long agora = android.os.SystemClock.uptimeMillis();
                tempoSegundos = Math.max(0f, (agora - inicioUptimeMs) / 1000f);
                invalidate();
            });
            animadorOnda.start();
        }

        void pararAnimacao() {
            if (animadorOnda != null) {
                try { animadorOnda.cancel(); } catch (Throwable ignored) { }
                animadorOnda = null;
            }
            animate().cancel();
        }

        void encerrarComAnimacao(final Runnable aoConcluir) {
            if (encerrando) return;
            encerrando = true;
            setClickable(false);
            if (!animacoesAtivasNoSistema()) {
                pararAnimacao();
                if (aoConcluir != null) aoConcluir.run();
                return;
            }
            animate()
                    .alpha(0f)
                    .scaleX(1.05f)
                    .scaleY(1.05f)
                    .setDuration(320L)
                    .setInterpolator(new android.view.animation.DecelerateInterpolator(1.5f))
                    .withEndAction(() -> {
                        pararAnimacao();
                        if (aoConcluir != null) aoConcluir.run();
                    })
                    .start();
        }

        @Override
        protected void onDetachedFromWindow() {
            pararAnimacao();
            super.onDetachedFromWindow();
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            if (w <= 0 || h <= 0) return;

            cx = w * 0.5f;
            float deslocTopo = Build.VERSION.SDK_INT >= 31
                    ? Math.min(12f * dp, h * 0.05f)
                    : Math.min(34f * dp, h * 0.11f);
            cyEmblema = h * 0.5f - deslocTopo;
            ladoSquircle = 92f * dp;
            float metade = ladoSquircle * 0.5f;

            retSquircle.set(cx - metade, cyEmblema - metade, cx + metade, cyEmblema + metade);

            float raioAuroraVerde = Math.max(210f * dp, Math.min(w, h) * 0.62f);
            tintaAuroraVerde.setShader(new android.graphics.RadialGradient(
                    cx, cyEmblema - 18f * dp, raioAuroraVerde,
                    new int[] { 0x331ED760, 0x121ED760, 0x00080A10 },
                    new float[] { 0f, 0.52f, 1f },
                    android.graphics.Shader.TileMode.CLAMP));

            float raioAuroraIndigo = Math.max(185f * dp, Math.min(w, h) * 0.54f);
            tintaAuroraIndigo.setShader(new android.graphics.RadialGradient(
                    cx + 58f * dp, cyEmblema + 84f * dp, raioAuroraIndigo,
                    new int[] { 0x206366F1, 0x0C6366F1, 0x00080A10 },
                    new float[] { 0f, 0.56f, 1f },
                    android.graphics.Shader.TileMode.CLAMP));

            tintaSquircle.setShader(new android.graphics.LinearGradient(
                    cx, retSquircle.top, cx, retSquircle.bottom,
                    0xFF131824, 0xFF0B0E15,
                    android.graphics.Shader.TileMode.CLAMP));

            tintaBordaSquircle.setShader(new android.graphics.LinearGradient(
                    retSquircle.left, retSquircle.top, retSquircle.right, retSquircle.bottom,
                    new int[] { 0x6E1ED760, 0x26FFFFFF, 0x2B6366F1 },
                    new float[] { 0f, 0.5f, 1f },
                    android.graphics.Shader.TileMode.CLAMP));

            float palcoMetade = 34f * dp;
            tintaBarra.setShader(new android.graphics.LinearGradient(
                    cx, cyEmblema - palcoMetade, cx, cyEmblema + palcoMetade,
                    new int[] { 0xFF6DF79E, 0xFF1ED760, 0xFF16A34A },
                    new float[] { 0f, 0.58f, 1f },
                    android.graphics.Shader.TileMode.CLAMP));

            larguraTrilha = 144f * dp;
            float alturaTrilha = 4f * dp;
            float topoTrilha = retSquircle.bottom + 76f * dp;
            if (topoTrilha + alturaTrilha > h - 18f * dp) {
                topoTrilha = Math.max(retSquircle.bottom + 54f * dp, h - 22f * dp);
            }
            retTrilha.set(
                    cx - larguraTrilha * 0.5f,
                    topoTrilha,
                    cx + larguraTrilha * 0.5f,
                    topoTrilha + alturaTrilha);
            caminhoTrilha.reset();
            float raioTrilha = alturaTrilha * 0.5f;
            caminhoTrilha.addRoundRect(retTrilha, raioTrilha, raioTrilha, android.graphics.Path.Direction.CW);

            larguraCapsulaShimmer = 62f * dp;
            shaderShimmer = new android.graphics.LinearGradient(
                    0f, 0f, larguraCapsulaShimmer, 0f,
                    new int[] { 0x001ED760, 0xD91ED760, 0xFF6DF79E, 0x001ED760 },
                    new float[] { 0f, 0.38f, 0.62f, 1f },
                    android.graphics.Shader.TileMode.CLAMP);
            tintaShimmer.setShader(shaderShimmer);
        }

        @Override
        protected void onDraw(android.graphics.Canvas canvas) {
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;

            canvas.drawRect(0f, 0f, w, h, tintaFundo);

            float t = tempoSegundos;
            int alfaVerde = (int) (215f + 40f * (float) Math.sin(t * 2.1f));
            tintaAuroraVerde.setAlpha(Math.max(140, Math.min(255, alfaVerde)));
            canvas.drawRect(0f, 0f, w, h, tintaAuroraVerde);
            canvas.drawRect(0f, 0f, w, h, tintaAuroraIndigo);

            float fracEntrada = inicioUptimeMs > 0L
                    ? Math.min(1f, Math.max(0f, (android.os.SystemClock.uptimeMillis() - inicioUptimeMs) / 460f))
                    : 1f;
            if (!animacoesAtivasNoSistema()) fracEntrada = 1f;
            float curvaMola = interpoladorEntrada.getInterpolation(fracEntrada);
            boolean herdaSplashSistema = Build.VERSION.SDK_INT >= 31;
            float escalaEntrada = herdaSplashSistema
                    ? (0.96f + 0.04f * curvaMola)
                    : (0.78f + 0.22f * curvaMola);
            int alfaEntrada = Math.max(0, Math.min(255, (int) (Math.min(1f, fracEntrada / 0.56f) * 255f)));
            int alfaEmblema = herdaSplashSistema ? 255 : alfaEntrada;

            canvas.save();
            canvas.scale(escalaEntrada, escalaEntrada, cx, cyEmblema);

            float pulso = 0.5f + 0.5f * (float) Math.sin(t * 2.8f);
            float expHalo = (3.5f + 7.5f * pulso) * dp;
            retHalo.set(
                    retSquircle.left - expHalo,
                    retSquircle.top - expHalo,
                    retSquircle.right + expHalo,
                    retSquircle.bottom + expHalo);
            int alfaHalo = (int) ((1f - 0.65f * pulso) * 76f * (alfaEmblema / 255f));
            tintaHalo.setAlpha(Math.max(0, Math.min(255, alfaHalo)));
            float raioSquircle = 26f * dp;
            canvas.drawRoundRect(retHalo, raioSquircle + expHalo * 0.45f, raioSquircle + expHalo * 0.45f, tintaHalo);

            tintaSquircle.setAlpha(alfaEmblema);
            tintaBordaSquircle.setAlpha(alfaEmblema);
            canvas.drawRoundRect(retSquircle, raioSquircle, raioSquircle, tintaSquircle);
            canvas.drawRoundRect(retSquircle, raioSquircle, raioSquircle, tintaBordaSquircle);

            float largBarra = 8.2f * dp;
            float raioBarra = largBarra * 0.5f;
            float passoBarra = 12.2f * dp;
            float palcoBarras = 64f * dp;
            tintaBarra.setAlpha(alfaEmblema);

            for (int i = 0; i < 5; i++) {
                float primaria = 0.5f + 0.5f * (float) Math.sin(t * VEL_BARRA[i] + FASE_BARRA[i]);
                float harmonica = 0.14f * (float) Math.sin(t * (VEL_BARRA[i] * 1.618f) - FASE_BARRA[i]);
                float nivel = Math.max(0f, Math.min(1f, primaria * 0.86f + 0.07f + harmonica));
                if (!animacoesAtivasNoSistema()) {
                    nivel = 0.62f;
                }
                float fracAltura = ALTURA_MIN_FRAC[i] + (ALTURA_MAX_FRAC[i] - ALTURA_MIN_FRAC[i]) * nivel;
                float altBarra = fracAltura * palcoBarras;
                float bx = cx + (i - 2) * passoBarra;
                retBarra.set(
                        bx - raioBarra,
                        cyEmblema - altBarra * 0.5f,
                        bx + raioBarra,
                        cyEmblema + altBarra * 0.5f);
                canvas.drawRoundRect(retBarra, raioBarra, raioBarra, tintaBarra);
            }
            canvas.restore();

            tintaTitulo.setAlpha(alfaEntrada);
            tintaLegenda.setAlpha(alfaEntrada);
            float yTitulo = retSquircle.bottom + 34f * dp;
            float yLegenda = yTitulo + 23f * dp;
            if (yLegenda > retTrilha.top - 10f * dp) {
                yTitulo = retSquircle.bottom + 26f * dp;
                yLegenda = yTitulo + 19f * dp;
            }
            canvas.drawText("Roquetify", cx, yTitulo, tintaTitulo);
            canvas.drawText(legenda, cx, yLegenda, tintaLegenda);

            tintaTrilha.setAlpha(alfaEntrada);
            canvas.drawPath(caminhoTrilha, tintaTrilha);

            if (shaderShimmer != null && larguraTrilha > 0f) {
                float ciclo = (t * 0.82f) % 1f;
                float percurso = larguraTrilha + larguraCapsulaShimmer;
                float xShimmer = (retTrilha.left - larguraCapsulaShimmer) + ciclo * percurso;
                matrizShimmer.reset();
                matrizShimmer.setTranslate(xShimmer, retTrilha.top);
                shaderShimmer.setLocalMatrix(matrizShimmer);
                tintaShimmer.setAlpha(alfaEntrada);
                canvas.save();
                canvas.clipPath(caminhoTrilha);
                canvas.drawRect(retTrilha, tintaShimmer);
                canvas.restore();
            }
        }
    }

    private static boolean deveAbrirNoNavegadorExterno(String url) {
        if (url == null) return false;
        String u = url.trim();
        if (!u.startsWith("https://")) {
            return false;
        }
        try {
            android.net.Uri uri = android.net.Uri.parse(u);
            String host = uri != null ? uri.getHost() : null;
            if (host == null || host.isEmpty()) return false;
            String h = host.toLowerCase(java.util.Locale.ROOT);
            if ("127.0.0.1".equals(h) || "localhost".equals(h) || "::1".equals(h) || "[::1]".equals(h)) {
                return false;
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean abrirUrlExternaInterno(String url) {
        if (url == null) return false;
        String limpa = url.trim();
        if (!limpa.startsWith("https://") || limpa.contains("\r") || limpa.contains("\n")) {
            return false;
        }
        android.net.Uri uri;
        try {
            uri = android.net.Uri.parse(limpa);
            if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())
                    || uri.getHost() == null || uri.getHost().isEmpty()) {
                return false;
            }
        } catch (Throwable ignored) {
            return false;
        }
        try {
            Intent customTab = new Intent(Intent.ACTION_VIEW, uri);
            Bundle extras = new Bundle();
            extras.putBinder("android.support.customtabs.extra.SESSION", null);
            customTab.putExtras(extras);
            customTab.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", 0xFF0A0A0D);
            customTab.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1);
            customTab.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(customTab);
            return true;
        } catch (Throwable t1) {
            android.util.Log.w("Roquetify", "Custom Tab indisponivel, usando navegador padrao: " + t1);
            try {
                Intent navegador = new Intent(Intent.ACTION_VIEW, uri);
                navegador.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(navegador);
                return true;
            } catch (Throwable t2) {
                android.util.Log.w("Roquetify", "abrirUrlExterna falhou: " + t2);
                return false;
            }
        }
    }

    /**
     * Ponte nativa `window.RoquetifyNativo` (Onda 8):
     * - `abrirUrlExterna(url)` (Custom Tabs com fallback para navegador padrao)
     * - `focarJanela()` (traz a Activity para frente)
     * - `salvarArquivoTexto(nomeArquivo, mime, conteudo)` (grava em Downloads/Roquetify)
     */
    public class RoquetifyNativo {
        @android.webkit.JavascriptInterface
        public boolean abrirUrlExterna(String url) {
            return abrirUrlExternaInterno(url);
        }

        @android.webkit.JavascriptInterface
        public void focarJanela() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(MainActivity.this, MainActivity.class);
                    i.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Throwable t) {
                    android.util.Log.w("Roquetify", "focarJanela falhou: " + t);
                }
            });
        }

        @android.webkit.JavascriptInterface
        public String salvarArquivoTexto(String nomeArquivo, String conteudo) {
            return salvarArquivoTexto(nomeArquivo, "", conteudo);
        }

        @android.webkit.JavascriptInterface
        public String salvarArquivoTexto(String nomeArquivo, String mime, String conteudo) {
            try {
                return ServidorLocal.Downloads.salvarArquivoTexto(
                        MainActivity.this, nomeArquivo, mime, conteudo);
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "salvarArquivoTexto falhou: " + t);
                String msg = t.getMessage() == null ? t.toString() : t.getMessage();
                return "{\"ok\":false,\"nome\":\""
                        + ServidorLocal.escaparJson(nomeArquivo == null ? "" : nomeArquivo)
                        + "\",\"erro\":\"" + ServidorLocal.escaparJson(msg) + "\"}";
            }
        }

        @android.webkit.JavascriptInterface
        public void sinalizarCacheShellPronto(boolean vaiRecarregar) {
            runOnUiThread(() -> {
                if (!vaiRecarregar) {
                    aguardandoValidacaoCacheAbertura = false;
                    agendarFechoSuaveTelaAbertura(180L);
                }
            });
        }

        @android.webkit.JavascriptInterface
        public void notificarArquivoSalvo(String nomeArquivo) {
            final String rotulo = (nomeArquivo == null || nomeArquivo.trim().isEmpty())
                    ? "arquivo"
                    : nomeArquivo.trim();
            runOnUiThread(() -> {
                try {
                    Toast.makeText(
                            MainActivity.this,
                            "Salvo em Downloads/Roquetify: " + rotulo,
                            Toast.LENGTH_SHORT).show();
                } catch (Throwable ignored) { }
            });
        }

        @android.webkit.JavascriptInterface
        public String instalarAtualizacaoApk() {
            try {
                java.io.File apk = AtualizacaoApkProvider.arquivoApkAtualizacao(MainActivity.this);
                if (!apk.isFile() || apk.length() < 512 * 1024L) {
                    return "{\"ok\":false,\"erro\":\"Nenhum APK de atualizacao baixado foi encontrado.\"}";
                }
                if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                    runOnUiThread(() -> {
                        try {
                            Toast.makeText(
                                    MainActivity.this,
                                    "Autorize 'Instalar apps desconhecidos' para atualizar o Roquetify e toque novamente em Instalar.",
                                    Toast.LENGTH_LONG
                            ).show();
                            Intent perm = new Intent(
                                    android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    android.net.Uri.parse("package:" + getPackageName())
                            );
                            perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(perm);
                        } catch (Throwable ignored) { }
                    });
                    return "{\"ok\":false,\"precisaPermissao\":true,\"erro\":\"Autorize a instalacao de apps desconhecidos nas configuracoes do Android e tente novamente.\"}";
                }
                final android.net.Uri contentUri = android.net.Uri.parse(
                        "content://" + getPackageName() + ".apkprovider/" + AtualizacaoApkProvider.NOME_APK
                );
                runOnUiThread(() -> {
                    try {
                        Intent install = new Intent(Intent.ACTION_VIEW);
                        install.setDataAndType(contentUri, "application/vnd.android.package-archive");
                        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(install);
                    } catch (Throwable ex) {
                        android.util.Log.w("Roquetify", "instalarAtualizacaoApk falhou: " + ex);
                        Toast.makeText(MainActivity.this, "Nao foi possivel abrir o instalador do APK.", Toast.LENGTH_LONG).show();
                    }
                });
                return "{\"ok\":true}";
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "instalarAtualizacaoApk erro: " + t);
                return "{\"ok\":false,\"erro\":\"" + ServidorLocal.escaparJson(t.getMessage() == null ? t.toString() : t.getMessage()) + "\"}";
            }
        }
    }

    /**
     * *O objecto que a pagina ve como `window.RoquetifyMedia`.*
     *
     * *Chamado do JavaScript:*
     *     RoquetifyMedia.estado(titulo, artista, capaUrl, duracaoMs, posicaoMs, aTocar)
     *     RoquetifyMedia.parar()
     */
    public class RoquetifyMedia {
        private long sanitizarTempoMediaMs(double valorMs) {
            if (!Double.isFinite(valorMs) || valorMs <= 0D || valorMs >= 86_400_000D) {
                return 0L;
            }
            return (long) valorMs;
        }

        @android.webkit.JavascriptInterface
        public void estado(String titulo, String artista, String capaUrl,
                           double duracaoMs, double posicaoMs, boolean aTocar) {
            boolean estavaATocar = musicaATocar;
            musicaATocar = aTocar;
            if (aTocar) {
                runOnUiThread(MainActivity.this::cancelarSuspensaoEmSegundoPlano);
            } else if (estavaATocar && !atividadeVisivel) {
                runOnUiThread(() -> agendarSuspensaoEmSegundoPlano(450L));
            }
            long durSegura = sanitizarTempoMediaMs(duracaoMs);
            long posSegura = sanitizarTempoMediaMs(posicaoMs);
            if (durSegura > 0L && posSegura > durSegura) {
                posSegura = durSegura;
            }
            ServicoDeMedia s = ServicoDeMedia.instancia();
            if (s == null) return;
            s.actualizar(titulo, artista, capaUrl, durSegura, posSegura, aTocar);
        }

        @android.webkit.JavascriptInterface
        public void parar() {
            musicaATocar = false;
            if (!atividadeVisivel) {
                runOnUiThread(() -> agendarSuspensaoEmSegundoPlano(450L));
            }
            ServicoDeMedia s = ServicoDeMedia.instancia();
            if (s != null) s.pararTudo();
        }
    }

    // =========================================================================
    // A PERMISSAO DE NOTIFICACOES (Android 13+)
    // =========================================================================
    private static final int PEDIDO_DE_NOTIFICACOES = 4711;

    // =========================================================================
    // ***A PERMISSAO DE ARMAZENAMENTO — O QUE FALTAVA PARA O DOWNLOAD.***
    // =========================================================================
    // *MEDIDO no S8+ (Android 9 / API 28), 2026-11-11, sem este pedido:*
    //
    //     SecurityException: Permission Denial: writing
    //       com.android.providers.media.MediaProvider uri ...
    //     download falhou
    //
    // *O `MediaStore` exige `WRITE_EXTERNAL_STORAGE` **concedida em runtime**
    // no API 23-28. O Android 10+ nao precisa (scoped storage).*
    //
    // *Esta funcao e' chamada no `onCreate`, depois do `setContentView`.*
    // =========================================================================
    private static final int PEDIDO_DE_ARMAZENAMENTO = 4712;

    private void pedirPermissaoDeArmazenamento() {
        try {
            // *No Android 10+ o `MediaStore.Downloads` grava sem permissao.*
            if (Build.VERSION.SDK_INT < 23 || Build.VERSION.SDK_INT >= 29) return;
            if (checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                android.util.Log.i("Roquetify", "armazenamento: ja concedido");
                return;
            }
            android.util.Log.i("Roquetify", "armazenamento: a pedir");
            requestPermissions(new String[]{
                    "android.permission.WRITE_EXTERNAL_STORAGE",
                    "android.permission.READ_EXTERNAL_STORAGE"
            }, PEDIDO_DE_ARMAZENAMENTO);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "armazenamento: " + t);
        }
    }

    private void pedirPermissaoDeNotificacoes() {
        if (Build.VERSION.SDK_INT < 33) return;   // *antes do 13 nao precisa*
        try {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                return;
            }
            // =================================================================
            // ***O DIALOGO BLOQUEAVA A APP — DESCOBERTO A 2026-11-03.***
            // =================================================================
            // *MEDIDO: com dados limpos, o sistema mostra*
            //
            //     «Allow Roquetify to send you notifications?»
            //
            // *E enquanto esse dialogo esta' no ecra:*
            //     - o `am force-stop` **nao pega**
            //     - o `pm clear` diz «Success» mas o processo fica
            //     - o `kill` do adb da «Operation not permitted»
            //
            // ***Ou seja, o dialogo tornava a app indestrutivel.***
            // *E o WebView ficava atras, sem carregar.*
            //
            // *Cura: pedir **depois** do WebView estar a' frente, com um
            // atraso — *e uma app que nao pede e' melhor que uma que nao
            // arranca.*
            // =================================================================
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                try {
                    requestPermissions(
                            new String[] { "android.permission.POST_NOTIFICATIONS" },
                            PEDIDO_DE_NOTIFICACOES);
                } catch (Throwable ignored) { }
            }, 4000);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "pedido de notificacoes: " + t);
        }
    }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permissoes, int[] resultados) {
        super.onRequestPermissionsResult(codigo, permissoes, resultados);
        if (codigo != PEDIDO_DE_NOTIFICACOES) return;
        boolean deu = resultados.length > 0
                && resultados[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
        android.util.Log.i("Roquetify", "permissao de notificacoes: " + deu);
        if (deu) {
            // *A permissao chegou depois do servico ter tentado publicar —*
            // *manda-o publicar de novo.*
            ServicoDeMedia s = ServicoDeMedia.instancia();
            if (s != null) s.republicar();
        }
    }

    // =========================================================================
    // ***A PONTE DO DOWNLOAD -- `window.RoquetifyDownload`***
    // =========================================================================
    // *MEDIDO: no APK o botao «baixar» dizia «baixado» e **nao gravava ficheiro
    // nenhum**:*
    //
    //     async function gravarArquivoDeDownload(item) {
    //       const ponte = globalThis.roquetifyDesktop;
    //       if (!ponte?.salvarDownload) return null;   <<< no APK nao existe
    //
    // *O `roquetifyDesktop` e' a ponte do Electron.*
    //
    // -------------------------------------------------------------------
    // PORQUE NAO SE PASSAM OS BYTES
    // -------------------------------------------------------------------
    // ***O `JavascriptInterface` nao passa binario.*** *Passar um `Uint8Array`
    // por base64 inflaria 33% e faria uma copia em memoria de uma faixa de
    // 4 MB — *e o Android matava o WebView por memoria.*
    //
    // ***O URL ja' e' do servidor local:***
    //     http://127.0.0.1:<porta>/api/ytmusic-stream?videoId=X&formato=m4a
    //
    // *Logo o **proprio Java** busca esse URL e escreve o stream no
    // `MediaStore` — *sem copia, sem base64, sem limite.*
    // =========================================================================
    public class RoquetifyDownload {

        private final java.util.concurrent.ConcurrentHashMap<String, String> downloadsAtivos =
                new java.util.concurrent.ConcurrentHashMap<>();
        private final java.util.ArrayDeque<String> ordemDownloads = new java.util.ArrayDeque<>();
        private final java.util.concurrent.atomic.AtomicInteger seqDownload =
                new java.util.concurrent.atomic.AtomicInteger(0);

        /**
         * Inicia download assincrono completo (.m4a ou .mp3 LAME + ID3v2.4) sem bloquear o WebView.
         * Devolve imediatamente o {@code jobId} para consulta via {@link #estadoDownload(String)}.
         */
        @android.webkit.JavascriptInterface
        public String iniciarDownload(String baseOrigin, String videoId, String titulo,
                                      String artista, String album, String ano, String extensao) {
            final String jobId = "dl-" + seqDownload.incrementAndGet();
            downloadsAtivos.put(jobId, "{\"pendente\":true}");
            synchronized (ordemDownloads) {
                ordemDownloads.addLast(jobId);
                while (downloadsAtivos.size() > 32 && !ordemDownloads.isEmpty()) {
                    String antigo = ordemDownloads.pollFirst();
                    if (antigo != null && !antigo.equals(jobId)) {
                        downloadsAtivos.remove(antigo);
                    }
                }
            }
            Thread t = new Thread(() -> {
                String resultado;
                try {
                    resultado = ServidorLocal.Downloads.executarDownloadCompleto(
                            MainActivity.this, baseOrigin, videoId,
                            titulo, artista, album, ano, extensao);
                } catch (Throwable ex) {
                    android.util.Log.w("Roquetify", "iniciarDownload erro: " + ex);
                    String msg = ex.getMessage() == null ? ex.toString() : ex.getMessage();
                    resultado = "{\"ok\":false,\"erro\":\""
                            + msg.replace("\\", "\\\\").replace("\"", "'").replace("\n", " ").replace("\r", " ")
                            + "\"}";
                }
                downloadsAtivos.put(jobId, resultado);
            }, "roquetify-dl-" + jobId);
            t.setDaemon(true);
            t.start();
            return jobId;
        }

        /** Consulta o estado de um download iniciado por {@link #iniciarDownload}. */
        @android.webkit.JavascriptInterface
        public String estadoDownload(String jobId) {
            if (jobId == null || jobId.isEmpty()) {
                return "{\"ok\":false,\"erro\":\"download desconhecido\"}";
            }
            String res = downloadsAtivos.get(jobId);
            if (res == null) {
                return "{\"ok\":false,\"erro\":\"download desconhecido\"}";
            }
            if (!res.contains("\"pendente\":true")) {
                downloadsAtivos.remove(jobId);
                synchronized (ordemDownloads) {
                    ordemDownloads.remove(jobId);
                }
            }
            return res;
        }

        /**
         * *Grava uma faixa em `Downloads/Roquetify/` (ponte legada).*
         * Extrai {@code baseOrigin} + {@code videoId} quando presentes para usar
         * {@code executarDownloadCompleto} (M4A completo / MP3 LAME + ID3v2.4).
         */
        @android.webkit.JavascriptInterface
        public String salvar(String url, String titulo, String artista, String extensao) {
            try {
                if (url != null && !url.isEmpty()) {
                    java.net.URL u = new java.net.URL(url);
                    String host = u.getHost();
                    int port = u.getPort();
                    String query = u.getQuery();
                    String videoId = extrairParamQuery(query, "videoId");
                    if (videoId.isEmpty()) videoId = extrairParamQuery(query, "id");
                    if ("http".equalsIgnoreCase(u.getProtocol())
                            && ("127.0.0.1".equals(host) || "localhost".equals(host))
                            && port > 0
                            && !videoId.isEmpty()) {
                        String baseOrigin = "http://" + host + ":" + port;
                        String res = ServidorLocal.Downloads.executarDownloadCompleto(
                                MainActivity.this, baseOrigin, videoId,
                                titulo, artista, "", "", extensao);
                        if (res != null && res.contains("\"ok\":true")) {
                            String caminho = extrairCampoJson(res, "caminho");
                            android.util.Log.i("Roquetify", "download -> " + caminho);
                            return caminho;
                        }
                        android.util.Log.w("Roquetify", "download falhou: " + res);
                        return "";
                    }
                }
                String nome = (artista == null || artista.isEmpty())
                        ? (titulo == null ? "faixa" : titulo)
                        : (artista + " - " + (titulo == null ? "faixa" : titulo));
                String caminho = ServidorLocal.Downloads.gravar(
                        MainActivity.this, url, nome, extensao);
                android.util.Log.i("Roquetify", "download -> " + caminho);
                return caminho == null ? "" : caminho;
            } catch (Throwable t) {
                android.util.Log.w("Roquetify", "download erro: " + t);
                return "";
            }
        }

        private String extrairParamQuery(String query, String chave) {
            if (query == null || query.isEmpty() || chave == null) return "";
            for (String par : query.split("&")) {
                int eq = par.indexOf('=');
                if (eq > 0 && par.substring(0, eq).equals(chave)) {
                    try { return java.net.URLDecoder.decode(par.substring(eq + 1), "UTF-8"); }
                    catch (Exception ex) { return par.substring(eq + 1); }
                }
            }
            return "";
        }

        private String extrairCampoJson(String json, String campo) {
            if (json == null || campo == null) return "";
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("\"" + campo + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
                    .matcher(json);
            if (!m.find()) return "";
            return m.group(1).replace("\\\\", "\\").replace("\\\"", "\"");
        }

        /** *Abre a pasta dos downloads no gestor de ficheiros.* */
        @android.webkit.JavascriptInterface
        public void abrirPasta() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW);
                        i.setType("resource/folder");
                        i.putExtra("android.content.extra.SHOW_ADVANCED", true);
                        startActivity(i);
                    } catch (Throwable t) {
                        android.util.Log.w("Roquetify", "sem gestor de ficheiros: " + t);
                    }
                }
            });
        }
    }

}
