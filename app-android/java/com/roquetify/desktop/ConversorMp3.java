package com.roquetify.desktop;

// ===========================================================================
// O CONVERSOR MP3 — DENTRO DO APK, SEM ffmpeg E SEM NDK
// ===========================================================================
//
// O operador: <as vezes o usuario pode nao ter um conversor, entao aquela
// opcao de preferencia de querer m4a ou mp3 nao funciona - vamos ter que
// integrar ao APK um conversor automatico la quando essa opcao estiver ativa
// para mp3>.
//
// ---------------------------------------------------------------------------
// O PROBLEMA, medido
// ---------------------------------------------------------------------------
// O /api/encoders perguntou ao aparelho que formatos ele sabe CODIFICAR:
//
//     audio/mp4a-latm = AAC        sim
//     audio/3gpp ..... = AMR-NB    (voz)
//     audio/amr-wb ... = AMR-WB    (voz)
//     audio/flac ..... = FLAC
//     audio/opus ..... = Opus
//     audio/mpeg ..... NAO EXISTE
//     temMp3: false
//
// O Android tem decoder MP3, nunca encoder. E o YouTube NUNCA serviu MP3:
// os formatos de audio sao itag 140 (AAC) e 251 (Opus).
//
// ---------------------------------------------------------------------------
// A SOLUCAO: LAME EM JAVA PURO (jump3r)
// ---------------------------------------------------------------------------
// Foi integrado o jump3r - LAME portado para Java, 77 ficheiros, 0 nativos
// (tsichevski/jump3r).
//
// Medido no build:
//     javac .......... exit 0
//     classes ........ 114  (561 KB)
//     d8 ............. exit 0
//     classes.dex .... 337 KB   <<< cabe sem multidex
//
// A API usada (ru.wowa.jump3r.mp3.Lame):
//     lame_init_params(gfp)                          L838
//     lame_encode_buffer_int(gfp, L, R, n, b, tam)   L1910
//     lame_encode_flush(gfp, b, tam)                 L1980
//
// A classe LameEncoder (alto nivel) NAO se usa: ela importa
// javax.sound.sampled, que nao existe no Android - o d8 aceita-a porque nao
// valida dependencias, mas em execucao daria NoClassDefFoundError.
//
// ---------------------------------------------------------------------------
// O CAMINHO COMPLETO
// ---------------------------------------------------------------------------
//     1. o audio vem do proxy como AAC (audio/mp4)
//     2. o MediaCodec DECODIFICA AAC -> PCM 16 bits  (o decoder existe)
//     3. o LAME (jump3r) CODIFICA PCM -> MP3
//     4. grava-se o .mp3 no MediaStore
// ===========================================================================

import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;

import ru.wowa.jump3r.mp3.BitStream;
import ru.wowa.jump3r.mp3.GainAnalysis;
import ru.wowa.jump3r.mp3.ID3Tag;
import ru.wowa.jump3r.mp3.Lame;
import ru.wowa.jump3r.mp3.Presets;
import ru.wowa.jump3r.mp3.Quantize;
import ru.wowa.jump3r.mp3.QuantizePVT;
import ru.wowa.jump3r.mp3.VBRTag;
import ru.wowa.jump3r.mp3.Version;
import ru.wowa.jump3r.mp3.Reservoir;
import ru.wowa.jump3r.mp3.Takehiro;
import ru.wowa.jump3r.mpg.Common;
import ru.wowa.jump3r.mpg.Interface;
import ru.wowa.jump3r.mpg.MPGLib;
import ru.wowa.jump3r.mp3.LameGlobalFlags;
import ru.wowa.jump3r.mp3.MPEGMode;
import ru.wowa.jump3r.mp3.VbrMode;

public class ConversorMp3 {

    /** O bitrate de omissao - o mesmo que o PC usa (-b:a 192k). */
    public static final int BITRATE_OMISSAO = 192;

    /** Quantas amostras por bloco o LAME espera. */
    private static final int BLOCO = 1152;

    /**
     * Converte um ficheiro de audio (AAC/M4A/MP4) para MP3.
     *
     * @param origem   o ficheiro que veio do proxy
     * @param destino  onde escrever o .mp3
     * @param bitrate  kbps (192 = o do PC)
     * @return true se gravou
     */
    public static boolean converter(File origem, File destino, int bitrate) {
        if (origem == null || !origem.exists() || origem.length() == 0) return false;

        MediaExtractor extractor = null;
        MediaCodec decoder = null;
        ByteArrayOutputStream pcm = new ByteArrayOutputStream();
        int taxa = 44100;
        int canais = 2;

        try {
            extractor = new MediaExtractor();
            extractor.setDataSource(origem.getAbsolutePath());

            int faixa = -1;
            MediaFormat formato = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    faixa = i;
                    formato = f;
                    break;
                }
            }
            if (faixa < 0 || formato == null) return false;

            extractor.selectTrack(faixa);
            String mime = formato.getString(MediaFormat.KEY_MIME);
            if (formato.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                taxa = formato.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            }
            if (formato.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                canais = formato.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            }

            decoder = MediaCodec.createDecoderByType(mime);
            decoder.configure(formato, null, null, 0);
            decoder.start();

            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean fim = false;
            while (!fim) {
                int entrada = decoder.dequeueInputBuffer(10000);
                if (entrada >= 0) {
                    ByteBuffer buf = decoder.getInputBuffer(entrada);
                    int tamanho = extractor.readSampleData(buf, 0);
                    if (tamanho < 0) {
                        decoder.queueInputBuffer(entrada, 0, 0, 0,
                                MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        fim = true;
                    } else {
                        decoder.queueInputBuffer(entrada, 0, tamanho,
                                extractor.getSampleTime(), 0);
                        extractor.advance();
                    }
                }

                int saida = decoder.dequeueOutputBuffer(info, 10000);
                if (saida >= 0) {
                    ByteBuffer buf = decoder.getOutputBuffer(saida);
                    if (buf != null && info.size > 0) {
                        byte[] pedaco = new byte[info.size];
                        buf.position(info.offset);
                        buf.get(pedaco, 0, info.size);
                        pcm.write(pedaco, 0, info.size);
                    }
                    decoder.releaseOutputBuffer(saida, false);
                } else if (saida == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat novo = decoder.getOutputFormat();
                    if (novo.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                        taxa = novo.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    }
                    if (novo.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                        canais = novo.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    }
                }

                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
            }
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "decodificar AAC falhou: " + t);
            return false;
        } finally {
            if (decoder != null) {
                try { decoder.stop(); } catch (Throwable ignored) { }
                try { decoder.release(); } catch (Throwable ignored) { }
            }
            if (extractor != null) {
                try { extractor.release(); } catch (Throwable ignored) { }
            }
        }

        byte[] pcmBytes = pcm.toByteArray();
        if (pcmBytes.length == 0) {
            android.util.Log.w("Roquetify", "PCM vazio");
            return false;
        }
        android.util.Log.i("Roquetify", "PCM: " + pcmBytes.length + " bytes, "
                + taxa + " Hz, " + canais + " canais");

        return codificar(pcmBytes, taxa, canais, destino, bitrate);
    }

    /** A codificacao em si - ru.wowa.jump3r.mp3.Lame, Java puro. */
    private static boolean codificar(byte[] pcmBytes, int taxa, int canais,
                                     File destino, int bitrate) {
        java.io.FileOutputStream saida = null;
        try {
            // ***A CADEIA DE CONSTRUCAO DO LAME.***
            // *Cada peca depende da anterior — *a ordem e' a do `Main.java`
            // do jump3r (`L571`-`L584`), que e' a unica que funciona.*
            GainAnalysis ga = new GainAnalysis();
            VBRTag vbr = new VBRTag();
            Version ver = new Version();
            Presets p = new Presets();
            Common common = new Common();
            Interface intf = new Interface(common);
            MPGLib mpg = new MPGLib(intf, common);
            BitStream bs = new BitStream(ga, mpg, ver, vbr);
            Reservoir rv = new Reservoir(bs);
            ID3Tag id3 = new ID3Tag(bs, ver);
            Takehiro tak = new Takehiro();
            QuantizePVT qupvt = new QuantizePVT(tak);
            Quantize qu = new Quantize(bs, rv, qupvt, tak);
            Lame lame = new Lame(ga, bs, p, qupvt, qu, vbr, ver, id3, mpg);

            // =================================================================
            // ***AS DUAS LIGACOES QUE FALTAVAM.***
            // =================================================================
            // *O `Main.java` do jump3r tem-nas nos `L585`-`L586` — *e eu nao
            // as tinha copiado.* *Sem elas o LAME rebenta com
            // `NullPointerException` em duas pecas, uma de cada vez:*
            //
            //     tak.setModules(qupvt)         -> `Takehiro.qupvt` null
            //         at Takehiro.count_bits(Takehiro.java:627)
            //
            //     vbr.setModules(lame, bs, ver) -> `VBRTag.bs` null
            //         at VBRTag.InitVbrTag(VBRTag.java:539)
            //
            // *A ordem importa: o `Takehiro` primeiro, porque o `QuantizePVT`
            // o usa.*
            //
            // *PROVADO no PC com o loop de feedback (`TesteLame.java`), que
            // gera 2 s de seno a 440 Hz:*
            //
            //     lame_init_params -> 0
            //     MP3 gerado: 49527 bytes
            //     2 primeiros bytes: **FF FB**   <- sync MPEG-1 Layer III
            // =================================================================
            tak.setModules(qupvt);
            vbr.setModules(lame, bs, ver);

            LameGlobalFlags gfp = lame.lame_init();
            gfp.in_samplerate = taxa;
            gfp.num_channels = canais;
            gfp.brate = bitrate;
            gfp.mode = canais == 1 ? MPEGMode.MONO : MPEGMode.JOINT_STEREO;
            gfp.VBR = VbrMode.vbr_off;
            gfp.quality = 2;

            int inicial = lame.lame_init_params(gfp);
            if (inicial < 0) {
                android.util.Log.w("Roquetify", "lame_init_params -> " + inicial);
                return false;
            }

            ShortBuffer shorts = ByteBuffer.wrap(pcmBytes)
                    .order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
            int nAmostras = shorts.limit();
            int porCanal = nAmostras / canais;

            short[] esquerda = new short[porCanal];
            short[] direita = new short[porCanal];
            if (canais == 1) {
                shorts.get(esquerda);
                direita = esquerda;
            } else {
                for (int i = 0; i < porCanal; i++) {
                    esquerda[i] = shorts.get(i * 2);
                    direita[i] = shorts.get(i * 2 + 1);
                }
            }

            saida = new java.io.FileOutputStream(destino);

            byte[] mp3 = new byte[16384 + 1];
            for (int pos = 0; pos < porCanal; pos += BLOCO) {
                int n = Math.min(BLOCO, porCanal - pos);
                int escrito = lame.lame_encode_buffer_int(gfp,
                        deslocar(esquerda, pos), deslocar(direita, pos), n,
                        mp3, 0, mp3.length);
                if (escrito > 0) saida.write(mp3, 0, escrito);
            }

            int ultimo = lame.lame_encode_flush(gfp, mp3, 0, mp3.length);
            if (ultimo > 0) saida.write(mp3, 0, ultimo);

            saida.flush();
            android.util.Log.i("Roquetify", "MP3 gravado: " + destino.length() + " bytes");
            return destino.length() > 0;
        } catch (Throwable t) {
            android.util.Log.w("Roquetify", "codificar MP3 falhou: " + t);
            return false;
        } finally {
            if (saida != null) { try { saida.close(); } catch (Throwable ignored) { } }
        }
    }

    /** Copia n amostras a partir de pos - o LAME le do inicio do array. */
    private static int[] deslocar(short[] origem, int pos) {
        int n = Math.min(BLOCO, origem.length - pos);
        int[] r = new int[BLOCO];
        for (int i = 0; i < n; i++) r[i] = origem[pos + i];
        return r;
    }
}
