package com.roquetify.desktop;

// ===========================================================================
// QUE ENCODERS DE AUDIO O APARELHO TEM
// ===========================================================================
// *O pedido do operador: «testar também se vai conseguir o mp3 não só o m4a».*
//
// *O YouTube **nunca serviu MP3** — *os formatos de áudio são:*
//     itag 140 .... audio/mp4  (AAC)      <-  o unico "compativel"
//     itag 251 .... audio/webm (Opus)     <-  melhor qualidade
//
// *Quem "baixa MP3" do YouTube **descarrega o AAC e converte**.*
//
// *No PC quem converte e' o `ffmpeg -c:a libmp3lame`
// (`electron/converter-audio.mjs` L72).* ***Nao ha' `ffmpeg` no Android.***
//
// *A alternativa nativa e' o `MediaCodec` — *e e' isso que esta classe mede:*
// *se o aparelho tem um **encoder** MP3, a conversao e' possivel sem ffmpeg.*
// ===========================================================================

import android.media.MediaCodecInfo;
import android.media.MediaCodecList;

public class TesteEncoders {

    /** *Devolve `audio/mp4=aac-encoder audio/mpeg=lame ...` ou `erro: ...`.* */
    public static String listar() {
        StringBuilder b = new StringBuilder();
        try {
            MediaCodecList lista = new MediaCodecList(MediaCodecList.ALL_CODECS);
            for (MediaCodecInfo info : lista.getCodecInfos()) {
                if (!info.isEncoder()) continue;
                for (String tipo : info.getSupportedTypes()) {
                    if (tipo.startsWith("audio/")) {
                        b.append(tipo).append("=").append(info.getName()).append(" ");
                    }
                }
            }
        } catch (Throwable t) {
            b.append("erro: ").append(t);
        }
        return b.toString();
    }

    /** *`true` se o aparelho tem um encoder MP3.* */
    public static boolean temEncoderMp3() {
        return listar().contains("audio/mpeg");
    }
}
