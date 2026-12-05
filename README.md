# Roquetify Normal Celular (v5.1.0)

Edição Android completa do **Roquetify** (`com.roquetify.desktop`), executando `libnode.so` + `server.mjs` embarcado com fallback automático para `ServidorLocal.java` (100% Java), em paridade SHA-256 total (`284` arquivos web + Ondas 2–6) com a edição PC.

- **APK assinado (v2 + v3):** `app-android/build/Roquetify-Normal-5.1.0-arm64.apk` (`73.845.861 bytes` / `70,42 MB`, `arm64-v8a`, `12 .so`)
- **Requisitos:** Android 8.0+ (`minSdkVersion 26`, `targetSdkVersion 35`, `arm64-v8a`) · compatível com WebView 72+ (Android 9 / Galaxy S8+)
- **Coexistência:** instala lado a lado com o **Roquetify Lite** (`com.roquetify.lite`)

## Principais Recursos e Correções (`2026-12-04`)

- **UI/UX Mobile + WebView 72+:** identidade **Obsidian Acoustic Console**, visualizador radial simétrico (`src/visualizador-desenho.mjs`), botões `outset` zerados (`#queue-clear` e `#queue-close` `44×44 px`), fallbacks `top/right/bottom/left` (`inset`), `vh` (`dvh`), `rgba` (`color-mix`) e `:has()` isolado.
- **Downloads via `MediaStore` (Scoped Storage API 26–35):** ponte nativa assíncrona `window.RoquetifyDownload.iniciarDownload/estadoDownload` operando tanto sobre `libnode.so` (`127.0.0.1:4173`) quanto sobre o fallback `ServidorLocal.java`, com download integral em blocos (`.m4a` sem truncamento em 512 KB, EOF `416` tratado), conversão MP3 via LAME `jump3r` e gravação ID3v2.4 (`TagId3Lite.java`).
- **Ciclo de vida & Bateria:** `onBackPressed()` fecha diálogos/Vitrine/fila via `window.__roquetifyConsumirVoltar()` e usa `moveTaskToBack(true)` na raiz (sem matar o áudio em segundo plano); `onStart`/`onStop` disparam `roquetify:visibilidade` pausando o canvas a `0 FPS` em segundo plano mantendo o `<audio>` ativo; `uiMode` adicionado a `configChanges`.
- **MediaSession completa:** controles `play`, `pause`, `next`, `prev`, `seekto`, `seekbackward` (`-10s`), `seekforward` (`+10s`), `stop`, sincronização de seek (`> 2,5 s`) na notificação e guarda `startForeground` para Android 14/15.
- **Módulos Ondas 2–6 conectados (zero ilhas):** `src/fila-inteligente.mjs`, `src/pedraotify-core.mjs`, `src/youtube-auth.mjs`, `src/barra-ondulada.mjs`, `src/vitrine-estudio.mjs`, `src/capa-resolver.mjs`, `src/espectro-perceptual.mjs`, `src/equalizador-dsp.mjs`, `src/track-fingerprint.mjs`, `src/brilho-e-onda.mjs`, `src/sombra-suave.mjs`, `src/fila-shuffle.mjs`, `src/lista-bloqueio.mjs`, `src/playlists-inteligentes.mjs`, `src/paleta-de-comandos.mjs`, `src/estudio-controles.mjs`, `src/ambiente-da-capa.mjs` (Vitrine Suprema sem colisão de Estúdio, rádio automática por gênero com 5 artistas relacionados + deduplicação de reuploads + fallback LRCLIB por título e duração, carrosséis somente com setas `<` `>`, Barra Ondulada Sinusoidal, Google/YouTube OAuth PKCE + `@canal`, 16 temas sem linha fantasma, Paleta `Ctrl+K`, True Shuffle, Loop A–B, Smart Playlists e Karaokê Enhanced LRC).

## Build e Instalação

```powershell
Set-Location "C:\Users\ferna\Desktop\03 - Projetos e Código\Roquefity tudo\roquefity-normal-celular"

# Compilar e assinar APK arm64-v8a
powershell -NoProfile -ExecutionPolicy Bypass -File app-android\build-apk.ps1

# Opcional: universal (arm64-v8a + x86_64)
powershell -NoProfile -ExecutionPolicy Bypass -File app-android\build-apk.ps1 -Abi universal

# Instalar via ADB
adb install -r app-android\build\Roquetify-Normal-5.1.0-arm64.apk
```
