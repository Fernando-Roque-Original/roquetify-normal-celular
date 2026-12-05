package com.roquetify.desktop;

// ===========================================================================
// NodeRuntime.java — o lado do app, que delega no JNI de verdade
// ===========================================================================
// *O simbolo nativo `Java_app_roquetify_android_NodeRuntime_start` obriga a
// classe nativa a viver no pacote `app.roquetify.android` (ver essa classe).*
//
// *Esta e' a parte pratica: copiar `assets/web` para o disco e arrancar a
// thread do Node.*
// ===========================================================================

import android.content.Context;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

public final class NodeRuntime {

    private static final String TAG = "RoquetifyNode";

    /** *Pasta onde o Node corre — o equivalente ao `runtime-v2` do original.* */
    public static final String PASTA_RUNTIME = "runtime-v2";
    /** *A porta fixa do Node — o ndroid-entry.cjs usa a mesma.* */
    public static final int PORTA = 4173;


    private static volatile Thread threadNode = null;

    private NodeRuntime() { }

    /**
     * *Prepara a pasta `runtime-v2` (copia `assets/web` se ainda nao existe)
     * e arranca o Node numa thread.*
     *
     * @return a thread do Node, ou `null` se falhou
     */
    public static synchronized Thread arrancar(Context ctx) {
        if (threadNode != null && threadNode.isAlive()) {
            Log.i(TAG, "Node ja' esta' a correr");
            return threadNode;
        }
        if (!app.roquetify.android.NodeRuntime.carregar()) {
            Log.e(TAG, "sem bibliotecas nativas — a app cai para o servidor Java");
            return null;
        }

        final File dir = new File(ctx.getFilesDir(), PASTA_RUNTIME);
        try {
            // *Copia so' da primeira vez, ou quando o APK muda.*
            File marca = new File(dir, ".versao");
            String versao = versaoDoApk(ctx);
            boolean precisa = !dir.exists() || !marca.exists()
                    || !versao.equals(lerTexto(marca));
            if (precisa) {
                Log.i(TAG, "a copiar assets/web -> " + dir);
                if (dir.exists()) apagar(dir);
                copiarAssets(ctx, "web", dir);
                escreverTexto(marca, versao);
                Log.i(TAG, "assets copiados");
            }
        } catch (Throwable e) {
            Log.e(TAG, "falhou a copiar os assets: " + e);
            return null;
        }

        final String script = new File(dir, "android-entry.cjs").getAbsolutePath();
        if (!new File(script).exists()) {
            Log.e(TAG, "nao existe " + script);
            return null;
        }

        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    Log.i(TAG, "a arrancar Node: " + script);
                    int r = app.roquetify.android.NodeRuntime.start(script);
                    Log.i(TAG, "Node saiu com " + r);
                } catch (Throwable e) {
                    Log.e(TAG, "Node rebentou: " + e);
                }
            }
        }, "Roquetify-Node");
        t.start();
        threadNode = t;
        return t;
    }

    // -----------------------------------------------------------------------
    // *Utilitarios*
    // -----------------------------------------------------------------------
    private static String versaoDoApk(Context ctx) {
        try {
            android.content.pm.PackageInfo info = ctx.getPackageManager()
                    .getPackageInfo(ctx.getPackageName(), 0);
            return info.versionCode + ":" + info.lastUpdateTime;
        } catch (Throwable t) {
            return "0";
        }
    }

    public static void copiarAssets(Context ctx, String de, File para) throws IOException {
        String[] filhos = ctx.getAssets().list(de);
        if (filhos == null || filhos.length == 0) {
            if (para.getParentFile() != null && !para.getParentFile().exists()
                    && !para.getParentFile().mkdirs()) {
                throw new IOException("nao criou " + para.getParent());
            }
            InputStream in = null;
            OutputStream out = null;
            try {
                in = ctx.getAssets().open(de);
                out = new FileOutputStream(para);
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            } finally {
                if (in != null) try { in.close(); } catch (IOException ignored) { }
                if (out != null) try { out.close(); } catch (IOException ignored) { }
            }
            return;
        }
        if (!para.exists() && !para.mkdirs()) throw new IOException("nao criou " + para);
        for (String f : filhos) copiarAssets(ctx, de + "/" + f, new File(para, f));
    }

    private static void apagar(File f) {
        if (f.isDirectory()) {
            File[] fs = f.listFiles();
            if (fs != null) for (File x : fs) apagar(x);
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static String lerTexto(File f) {
        try {
            byte[] b = new byte[(int) f.length()];
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            //noinspection ResultOfMethodCallIgnored
            in.read(b);
            in.close();
            return new String(b, "UTF-8");
        } catch (Throwable t) {
            return "";
        }
    }

    private static void escreverTexto(File f, String s) {
        try {
            FileOutputStream out = new FileOutputStream(f);
            out.write(s.getBytes("UTF-8"));
            out.close();
        } catch (Throwable ignored) { }
    }
}
