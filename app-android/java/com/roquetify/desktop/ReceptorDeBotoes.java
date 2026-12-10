package com.roquetify.desktop;

// ===========================================================================
// OS BOTOES DO HEADSET E DO BLUETOOTH
// ===========================================================================
//
// *O Spotify tem `MediaButtonReceiver` no manifest, com
// `android.intent.action.MEDIA_BUTTON` (lido do APK 9.1.92.3058).*
//
// *Sem este receptor, o botao do fone de ouvido nao faz nada:* *o Android
// entrega a accao ao ultimo app que registou um `MediaButtonReceiver`, e
// sem um registado ele nao sabe para quem mandar.*
//
// *Aqui ele so' repassa para o `ServicoDeMedia`, que ja' sabe transformar
// isto num evento `roquetify:media` para a pagina.*
// ===========================================================================

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.KeyEvent;

public class ReceptorDeBotoes extends BroadcastReceiver {

    @Override
    public void onReceive(Context contexto, Intent intent) {
        if (intent == null) return;
        if (!Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) return;

        KeyEvent evento;
        if (Build.VERSION.SDK_INT >= 33) {
            evento = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent.class);
        } else {
            evento = (KeyEvent) intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
        }
        if (evento == null) return;

        // *So' no `DOWN` — *senao cada toque contava duas vezes.*
        if (evento.getAction() != KeyEvent.ACTION_DOWN) return;

        String accao = null;
        switch (evento.getKeyCode()) {
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                accao = "TOCAR";
                break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                accao = "ALTERNAR";
                break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                accao = "PAUSAR";
                break;
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                accao = "SEGUINTE";
                break;
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                accao = "ANTERIOR";
                break;
            default:
                break;
        }
        if (accao == null) return;

        android.util.Log.i("Roquetify", "botao de media: " + accao);
        try {
            Intent servico = new Intent(contexto, ServicoDeMedia.class)
                    .setAction("com.roquetify.desktop." + accao);
            // *`startService` e nao `startForegroundService`:* *o servico ja'
            // esta' em primeiro plano (arrancou no `onCreate` da Activity), e
            // um `startForegroundService` num servico **ja' em primeiro plano**
            // reinicia o relogio dos 5 segundos sem necessidade.*
            contexto.startService(servico);
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "botao sem servico: " + t);
        }
    }
}
