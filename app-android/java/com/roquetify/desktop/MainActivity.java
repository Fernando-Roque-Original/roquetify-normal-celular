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
        if (callbackArquivo != null) {
            try { callbackArquivo.onReceiveValue(null); } catch (Throwable ignored) { }
            callbackArquivo = null;
        }
        if (servidor != null) servidor.parar();
        super.onDestroy();
    }

    private static final int REQ_ESCOLHER_ARQUIVO = 4102;
    private android.webkit.ValueCallback<android.net.Uri[]> callbackArquivo;

    private static final String CHAVE = "roquetify:endereco";
    // ***O valor por omissao e o `127.0.0.1`, e nao o IP do PC.***
    // *Com `adb reverse tcp:4173 tcp:4173`, o celular ve o PC em `localhost`
    // — e isso vale tanto no emulador como num telefone ligado por USB, sem
    // depender da rede. Um IP fixo (`192.168.x.y`) so funciona naquela
    // rede e naquele dia.*
    private static final String PADRAO = "http://127.0.0.1:4175";

    private SharedPreferences guardado;
    private WebView vista;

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
        guardado = getSharedPreferences("roquetify", MODE_PRIVATE);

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
                final String js = "window.dispatchEvent(new CustomEvent('roquetify:media'," +
                        "{detail:{accao:" + aspasJs(evento) + "}}))";
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (vista != null) vista.evaluateJavascript(js, null);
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

        vista = new WebView(this);
        // *O objecto que a pagina ve como `window.RoquetifyMedia`.*
        vista.addJavascriptInterface(new RoquetifyMedia(), "RoquetifyMedia");
        // *E a ponte do DOWNLOAD — *a que faltava para o botao dizer a verdade.*
        vista.addJavascriptInterface(new RoquetifyDownload(), "RoquetifyDownload");
        // *Ponte nativa Onda 8: navegador externo (Custom Tabs), foco e exportacao de arquivos texto.*
        vista.addJavascriptInterface(new RoquetifyNativo(), "RoquetifyNativo");
        WebSettings s = vista.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " RoquetifyAndroid/5.1.0");

        // ***ECRA CHEIO IMERSIVO***  ·  o operador escolheu esta via.
        //
        // *MEDIDO no emulador, duas vezes:* o campo de busca do app ficava a
        // `y~60`, **atras** do relogio e da bateria do Android, e nenhum
        // toque lhe chegava.
        //
        // *Tentei primeiro `setFitsSystemWindows(true)` e **nao resolveu**:
        // funciona num `LinearLayout` (o ecra de ajuda corrigiu-se), mas num
        // `WebView` o conteudo HTML continua a ocupar o ecra inteiro.*
        //
        // ***A via certa e' nao ter barra para respeitar:*** *o app passa a
        // ocupar o ecra todo, e a barra do Android aparece **meio
        // transparente** se o utilizador deslizar do topo — *e some sozinha
        // ao fim de segundos.* *E' o comportamento do Spotify.*
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          | View.SYSTEM_UI_FLAG_FULLSCREEN
          | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
          | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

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
                String url = (request != null && request.getUrl() != null) ? request.getUrl().toString() : null;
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
            }
        });

        // =====================================================================
        // 2026-11-01 -- O SERVIDOR LOCAL ARRANCA ANTES DE TUDO
        // =====================================================================
        // *O apk deixa de precisar do PC.* *Os ficheiros do app vao dentro do
        // apk (`assets/`), e as rotas `/api/` sao respondidas aqui -- *incluindo
        // o YouTube Music, que recusa pedidos do browser (403 com `Origin`) mas
        // aceita os de um cliente nativo (200).*
        // =====================================================================
        // =====================================================================
        // ***A MIGRACAO PARA NODE (2026-11-04).***
        // =====================================================================
        // *O APK passa a trazer o `libnode.so` e o FFmpeg, e a correr o
        // `server.mjs` **de verdade** dentro do telemovel — o mesmo que corre
        // no PC.*
        //
        // *Ganhos:*
        //     - **letras** (o modulo vive no `server.mjs`)
        //     - **gapless** e MP3 via FFmpeg
        //     - o pathfinder completo, sem portes manuais
        //
        // *Se o Node nao arrancar (bibliotecas em falta, ABI errada), cai
        // para o servidor Java de antes — **a app nunca fica sem servidor**.*
        // =====================================================================
        ativa = this;
        String endereco = null;
        boolean nodeOk = false;
        try {
            Thread t = NodeRuntime.arrancar(this);
            if (t != null) {
                nodeOk = esperarNode(t);
            }
        } catch (Throwable e) {
            android.util.Log.w("Roquetify", "Node indisponivel: " + e);
        }

        if (nodeOk) {
            endereco = "http://127.0.0.1:" + NodeRuntime.PORTA + "/";
            guardado.edit().putString(CHAVE, endereco).apply();
            android.util.Log.i("Roquetify", "NODE PRONTO: " + endereco);
        } else {
            // *Fallback: o servidor Java, como antes.*
            servidor = new ServidorLocal(this);
            int porta = servidor.arrancar();
            if (porta > 0) {
                endereco = "http://127.0.0.1:" + porta + "/";
                guardado.edit().putString(CHAVE, endereco).apply();
                android.util.Log.i("Roquetify", "SERVIDOR LOCAL PRONTO: " + endereco);
            } else {
                endereco = guardado.getString(CHAVE, null);
                android.util.Log.e("Roquetify", "servidor local FALHOU - a usar o guardado");
            }
        }
        if (endereco == null) mostrarAjuda(null);
        else carregar(endereco);
    }

    /**
     * *Espera ate' 15 s (30 tentativas de 500 ms) que o Node responda em {@code 127.0.0.1:PORTA}.*
     *
     * @return {@code true} se respondeu
     */
    private boolean esperarNode(Thread threadNode) {
        for (int i = 0; i < 30; i++) {
            try {
                java.net.Socket s = new java.net.Socket();
                s.connect(new java.net.InetSocketAddress("127.0.0.1", NodeRuntime.PORTA), 350);
                s.close();
                android.util.Log.i("Roquetify", "Node aceitou ligacao apos " + (i * 500) + " ms");
                return true;
            } catch (Throwable ignored) {
                if (threadNode != null && !threadNode.isAlive() && i >= 1) {
                    android.util.Log.w("Roquetify", "Thread Node encerrou cedo; caindo para ServidorLocal");
                    break;
                }
                try { Thread.sleep(500); } catch (InterruptedException e) { return false; }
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

    /** *Carrega o app e fica com ele no ecrã.* */
    private void carregar(String endereco) {
        setContentView(vista);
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
        LinearLayout caixa = new LinearLayout(this);
        caixa.setOrientation(LinearLayout.VERTICAL);
        caixa.setPadding(48, 96, 48, 48);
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

        setContentView(caixa);
    }

    @Override
    public void onWindowFocusChanged(boolean focada) {
        super.onWindowFocusChanged(focada);
        // *O `IMMERSIVE_STICKY` perde-se quando a janela sai e volta
        // (teclado, notificacao, mudanca de app). Reaplica-se aqui — *e'
        // o que a documentacao do Android manda.*
        if (focada) getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          | View.SYSTEM_UI_FLAG_FULLSCREEN
          | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
          | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    protected void onStart() {
        super.onStart();
        notificarVisibilidade(false);
    }

    @Override
    protected void onStop() {
        notificarVisibilidade(true);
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

    @Override
    public void onBackPressed() {
        if (vista != null) {
            vista.evaluateJavascript(
                    "(function(){try{return Boolean(window.__roquetifyConsumirVoltar&&window.__roquetifyConsumirVoltar())}catch(e){return false}})()",
                    resultado -> {
                        if ("true".equals(resultado)) return;
                        if (vista != null && vista.canGoBack()) vista.goBack();
                        else moveTaskToBack(true);
                    });
            return;
        }
        moveTaskToBack(true);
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

    private static boolean deveAbrirNoNavegadorExterno(String url) {
        if (url == null) return false;
        String u = url.trim();
        return u.startsWith("https://accounts.google.com/")
                || u.equals("https://accounts.google.com")
                || u.startsWith("https://accounts.spotify.com/")
                || u.equals("https://accounts.spotify.com");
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
        @android.webkit.JavascriptInterface
        public void estado(String titulo, String artista, String capaUrl,
                           double duracaoMs, double posicaoMs, boolean aTocar) {
            ServicoDeMedia s = ServicoDeMedia.instancia();
            if (s == null) return;
            s.actualizar(titulo, artista, capaUrl, (long) duracaoMs, (long) posicaoMs, aTocar);
        }

        @android.webkit.JavascriptInterface
        public void parar() {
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
