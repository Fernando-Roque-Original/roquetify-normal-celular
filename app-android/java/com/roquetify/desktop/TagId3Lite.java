package com.roquetify.desktop;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * Gravador puro-Java de tag ID3v2.4 UTF-8 (syncsafe, 0 dependencias, API 21+).
 * Espelha o contrato de {@code src/tags-de-audio.mjs} para downloads MP3 do Android.
 */
public final class TagId3Lite {

    private TagId3Lite() { }

    /** Codifica um inteiro de 28 bits no formato syncsafe de 4 bytes do ID3v2.4. */
    public static byte[] syncsafe(int valor) {
        return new byte[] {
            (byte) ((valor >>> 21) & 0x7F),
            (byte) ((valor >>> 14) & 0x7F),
            (byte) ((valor >>> 7) & 0x7F),
            (byte) (valor & 0x7F)
        };
    }

    /** Decodifica um inteiro syncsafe de 4 bytes. */
    public static int lerSyncsafe(byte[] b, int off) {
        return ((b[off] & 0x7F) << 21)
             | ((b[off + 1] & 0x7F) << 14)
             | ((b[off + 2] & 0x7F) << 7)
             | (b[off + 3] & 0x7F);
    }

    /** Verifica se os bytes parecem MP3 cru (frame sync 0xFFE) e ainda nao tem ID3. */
    public static boolean podeEscrever(byte[] audio) {
        if (audio == null || audio.length < 4) return false;
        if (audio[0] == 'I' && audio[1] == 'D' && audio[2] == '3') return false;
        return (audio[0] & 0xFF) == 0xFF && (audio[1] & 0xE0) == 0xE0;
    }

    private static void adicionarFrameTexto(ByteArrayOutputStream corpo, String id, String valor) throws IOException {
        if (valor == null) return;
        String limpo = valor.trim();
        if (limpo.isEmpty()) return;
        byte[] utf8 = limpo.getBytes(StandardCharsets.UTF_8);
        byte[] payload = new byte[1 + utf8.length];
        payload[0] = 0x03; // UTF-8 em ID3v2.4
        System.arraycopy(utf8, 0, payload, 1, utf8.length);
        escreverFrame(corpo, id, payload);
    }

    private static void adicionarFrameComentario(ByteArrayOutputStream corpo, String valor) throws IOException {
        if (valor == null) return;
        String limpo = valor.trim();
        if (limpo.isEmpty()) return;
        byte[] utf8 = limpo.getBytes(StandardCharsets.UTF_8);
        // [encoding=0x03][lang="eng"][desc=""+0x00][text]
        byte[] payload = new byte[1 + 3 + 1 + utf8.length];
        payload[0] = 0x03;
        payload[1] = 'e';
        payload[2] = 'n';
        payload[3] = 'g';
        payload[4] = 0x00;
        System.arraycopy(utf8, 0, payload, 5, utf8.length);
        escreverFrame(corpo, "COMM", payload);
    }

    private static void escreverFrame(ByteArrayOutputStream corpo, String id, byte[] payload) throws IOException {
        corpo.write(id.getBytes(StandardCharsets.US_ASCII)); // 4 bytes
        corpo.write(syncsafe(payload.length));              // 4 bytes (ID3v2.4 syncsafe)
        corpo.write(0x00);                                  // flag 1
        corpo.write(0x00);                                  // flag 2
        corpo.write(payload);
    }

    /** Prefixa o MP3 com um bloco ID3v2.4 valido sem alterar os bytes de audio. */
    public static byte[] comTagId3(byte[] audio, String titulo, String artista,
                                   String album, String ano, String comentario) {
        if (!podeEscrever(audio)) return audio;
        try {
            ByteArrayOutputStream corpo = new ByteArrayOutputStream(256);
            adicionarFrameTexto(corpo, "TIT2", titulo);
            adicionarFrameTexto(corpo, "TPE1", artista);
            adicionarFrameTexto(corpo, "TALB", album);
            if (ano != null) {
                String a = ano.trim();
                if (a.length() >= 4 && Character.isDigit(a.charAt(0))) {
                    adicionarFrameTexto(corpo, "TDRC", a.substring(0, 4));
                }
            }
            adicionarFrameComentario(corpo, comentario);
            byte[] corpoBytes = corpo.toByteArray();
            if (corpoBytes.length == 0) return audio;

            byte[] out = new byte[10 + corpoBytes.length + audio.length];
            out[0] = 'I';
            out[1] = 'D';
            out[2] = '3';
            out[3] = 0x04; // ID3v2.4
            out[4] = 0x00;
            out[5] = 0x00;
            byte[] sz = syncsafe(corpoBytes.length);
            System.arraycopy(sz, 0, out, 6, 4);
            System.arraycopy(corpoBytes, 0, out, 10, corpoBytes.length);
            System.arraycopy(audio, 0, out, 10 + corpoBytes.length, audio.length);
            return out;
        } catch (Throwable t) {
            return audio;
        }
    }

    /** Aplica ID3v2.4 diretamente num ficheiro MP3 no disco (API 21+ compativel). */
    public static boolean escreverEmFicheiro(File mp3, String titulo, String artista,
                                             String album, String ano, String comentario) {
        if (mp3 == null || !mp3.isFile()) return false;
        try {
            byte[] audio = lerFicheiro(mp3);
            if (!podeEscrever(audio)) return false;
            byte[] marcado = comTagId3(audio, titulo, artista, album, ano, comentario);
            if (marcado == audio) return false;
            File tmp = new File(mp3.getParentFile(), mp3.getName() + ".id3tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(marcado);
                fos.flush();
            }
            if (!tmp.renameTo(mp3)) {
                try (FileOutputStream fos = new FileOutputStream(mp3)) {
                    fos.write(marcado);
                    fos.flush();
                }
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    private static byte[] lerFicheiro(File f) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream((int) Math.min(f.length(), 16 * 1024 * 1024));
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        return out.toByteArray();
    }
}
