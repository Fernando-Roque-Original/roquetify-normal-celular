package app.roquetify.android;

// ===========================================================================
// NodeRuntime.java — o pacote TEM de ser `app.roquetify.android`
// ===========================================================================
// ***E' ISTO QUE FAZ O SIMBOLO JNI BATER CERTO.***
//
// *MEDIDO no `libroquetify.so` do APK de referencia (62 232 bytes):*
//
//     $ strings libroquetify.so | grep Java_
//     Java_app_roquetify_android_NodeRuntime_start
//
// *O simbolo JNI de um metodo nativo e':*
//     Java_<pacote com _ em vez de .>_<Classe>_<metodo>
//
// *Logo `start` tem de ser `static` e nativo na classe `NodeRuntime` do
// pacote `app.roquetify.android`. **Qualquer outro pacote e' 404 do JNI.***
//
// *O resto (copiar assets, arrancar a thread) fica no `com.roquetify.desktop.
// NodeRuntime`, que delega aqui.*
// ===========================================================================

import android.util.Log;

public final class NodeRuntime {

    private static final String TAG = "RoquetifyNode";

    private NodeRuntime() { }

    /**
     * *Nativo, implementado no `libroquetify.so`. Bloqueia ate' o Node sair.*
     *
     * @param caminhoDoScript caminho absoluto do `android-entry.cjs`
     * @return o codigo de saida do Node
     */
    public static native int start(String caminhoDoScript);

    /**
     * *Carrega o `libnode.so` e o `libroquetify.so`, por esta ordem — o
     * `libroquetify` depende dos simbolos do `libnode`.*
     */
    public static synchronized boolean carregar() {
        try {
            System.loadLibrary("node");
            Log.i(TAG, "libnode carregado");
            System.loadLibrary("roquetify");
            Log.i(TAG, "libroquetify carregado");
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "FALHOU a carregar: " + t);
            return false;
        }
    }
}
