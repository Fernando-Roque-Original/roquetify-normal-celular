# Third-Party Notices — Roquefity

Este documento registra os softwares, ativos, binários externos e referências de terceiros utilizados ou estudados pelo **Roquefity** (PC Electron/Node e Android Lite), verificados nos arquivos do repositório em **2026-12-04** (atualizado nas Ondas 3–5 em **2026-12-05**).

> **Nota prática de conformidade:** esta relação é uma triagem técnica de licenças, não parecer jurídico. Para distribuição comercial ou pública ampla — especialmente quanto à redistribuição de `ffmpeg.exe` (build GPL-3.0) e `jump3r` (LGPL em `classes.dex`) — validar os requisitos exatos com advogado.

---

## 1. Componentes distribuídos / empacotados

### Electron `44.9.1`
- **Fonte:** `https://github.com/electron/electron` (declarado em `roquefity-pc/package.json:18`)
- **Licença:** `MIT` (inclui Chromium, Node.js e V8 com avisos próprios empacotados em `LICENSES.chromium.html` e `LICENSE` na build distribuída)
- **Uso:** runtime desktop do aplicativo PC (`devDependencies` empacotado via `electron-builder ^26.15.3`, também MIT).

```text
MIT License

Copyright (c) Electron contributors
Copyright (c) 2013-2020 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

### Phosphor Icons
- **Fonte:** `https://github.com/phosphor-icons/core` (`https://phosphoricons.com`)
- **Licença:** `MIT`
- **Uso:** 31 ícones SVG (`regular` e `fill`) em `roquefity-pc/icons/phosphor/` (cópia local com aviso original em `roquefity-pc/icons/LICENSE.md`).

```text
MIT License

Copyright (c) Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

### jump3r / LAME MP3 Encoding Engine (Java port)
- **Fonte:** LAME (`https://lame.sourceforge.io/`) portado para Java via `jump3r` (`ru.wowa.jump3r`, `tsichevski/jump3r`), integrado em `_arquivo-originais/RoquetifyCelular-Supremo/app-android/java/ru/wowa/jump3r/` e invocado por `ConversorMp3.java` no Android Lite.
- **Licença:** `LGPL-2.0-or-later` (verificado no cabeçalho de `ru/wowa/jump3r/mp3/Lame.java:1-24`: *"GNU Lesser General Public License as published by the Free Software Foundation; either version 2 of the License, or (at your option) any later version"* — compatível com LGPL-2.1/3.0).
- **Uso:** codificação PCM -> MP3 em Java puro (77 arquivos-fonte, ~337 KB em `classes.dex`) dentro do APK Android Lite quando o usuário escolhe salvar em MP3.
- **Atenção de distribuição (LGPL):** ao compilar `ru.wowa.jump3r.*` dentro do mesmo `classes.dex` de um APK proprietário distribuído, a LGPL exige permitir ao usuário substituir/relinkar a biblioteca modificada e incluir o texto completo da LGPL + fonte correspondente do `jump3r` (ou isolar a conversão como módulo substituível).

```text
LAME MP3 encoding engine
Copyright (c) 1999-2000 Mark Taylor
Copyright (c) 2000-2005 Takehiro Tominaga
Copyright (c) 2000-2005 Robert Hegemann
Copyright (c) 2000-2005 Gabriel Bouvigne
Copyright (c) 2000-2004 Alexander Leidinger

This library is free software; you can redistribute it and/or modify it under
the terms of the GNU Lesser General Public License as published by the Free
Software Foundation; either version 2 of the License, or (at your option) any
later version. Full license text: https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html
```

---

### FFmpeg `8.0-essentials_build-www.gyan.dev`
- **Fonte:** `https://ffmpeg.org/` · Build empacotada: `https://www.gyan.dev/ffmpeg/builds/` (`roquefity-pc/bin/ffmpeg.exe`, `98.730.496 bytes`, verificado via `ffmpeg.exe -version` em 2026-12-04).
- **Licença da build empacotada:** `GPL-3.0` (`configuration: --enable-gpl --enable-version3 --enable-static ... --enable-libmp3lame`).
- **Uso:** binário externo desempacotado fora do ASAR (`roquefity-pc/package.json:44-46`, `asarUnpack: ["bin/**/*"]`) e invocado exclusivamente em processo separado via CLI (`node:child_process` `spawn` em `roquefity-pc/electron/converter-audio.mjs:87`) para remux M4A (`-c copy`) ou transcodificação AAC -> MP3 (`-c:a libmp3lame -b:a 192k`).
- **Atenção de distribuição (GPL/LGPL):** a invocação via processo separado não torna o aplicativo Electron obra derivada, porém **redistribuir** o binário `ffmpeg.exe` compilado com `--enable-gpl --enable-version3` exige acompanhar o texto da GPL-3.0 e disponibilizar o código-fonte correspondente da build (ou substituir o binário por uma build **LGPL-2.1**, suficiente para `-c copy` e `libmp3lame`, acompanhada do texto LGPL e fonte).

```text
FFmpeg version 8.0-essentials_build-www.gyan.dev
Copyright (c) 2000-2025 the FFmpeg developers
Licensed under the GNU General Public License version 3 (GPL-3.0) because this
binary was built with --enable-gpl --enable-version3.
Full license text: https://www.gnu.org/licenses/gpl-3.0.html
```

---

## 2. Atribuições de cortesia — Ideias e protocolos assimilados (reimplementação limpa, zero código copiado)

Os projetos permissivos abaixo foram estudados na rodada de assimilação de **2026-12-04** (`ASSIMILACAO.md`). **Nenhum arquivo, dependência de runtime ou trecho de código foi copiado** para o Roquefity; apenas especificações de protocolo, contratos de API e heurísticas foram reimplementados de forma idiomática. Os avisos abaixo são mantidos por cortesia e rastreabilidade.

### LuanRT/YouTube.js `18.3.0`
- **Fonte:** `https://github.com/LuanRT/YouTube.js@77703fa` (2026-11-18)
- **Licença:** `MIT` — Copyright (c) 2021 LuanRT
- **Uso:** reimplementação limpa (sem código copiado) — referência de versões/cabeçalhos de clientes InnerTube (`VISIONOS`, `IOS`, `ANDROID`, `ANDROID_VR`, `WEB_REMIX`), `?prettyPrint=false&alt=json`, estrutura JSON de `/sw.js_data`, filtragem de trilha de áudio original e consulta pública de playlists de `@canal` (`ADR-A1`, `ADR-A18`).

### tranxuanthang/lrclib `0.1.0`
- **Fonte:** `https://github.com/tranxuanthang/lrclib@ffdfed4` (2026-11-11)
- **Licença:** `MIT` — Copyright (c) 2024 tranxuanthang
- **Uso:** reimplementação limpa (sem código copiado) — cliente HTTP direto contra a API pública do LRCLIB (`/api/get`, `/api/search`, tolerância `±2.0s`, cabeçalho `Lrclib-Client`, tratamento de `503 Retry-After`, schema JSON completo com `syncedLyrics` e fallback com limpeza de título/artista na Onda 5, `ADR-A2`).

### Regosen/Gapless-5 `1.6.2`
- **Fonte:** `https://github.com/Regosen/Gapless-5@98096ed` (2026-05-14)
- **Licença:** `MIT` — Copyright (c) 2014 Regaip Sen
- **Uso:** reimplementação limpa (sem código copiado) — referência para curva equal-power `sqrt(x)`, clamp `endpos/2`, tick 27 ms, janela de pré-carga limitada a 1 slot em `audioB` e handoff antecipado de fim de faixa sem FFmpeg, estendido na Onda 5 com sincronização de `preservesPitch` e `setSinkId` entre decks (`ADR-A3`).

### spotDL/spotify-downloader `4.6.0`
- **Fonte:** `https://github.com/spotDL/spotify-downloader@58ced9a` (2026-10-26)
- **Licença:** `MIT` — Copyright (c) 2021 spotDL Developers
- **Uso:** reimplementação limpa (sem código copiado) — referência para busca prioritária por ISRC (corroborada por identidade), pontuação contínua de duração `exp(-0.1 * |Δt|)` e palavras de edição condicionadas ao pedido (`8d`/`bassboost`, `ADR-A4`).

---

## 3. Onda 2 — Atribuições de cortesia e referências permissivas auditadas (2026-12-04)

Os repositórios permissivos abaixo passaram por varredura formal via `license_scan.py --target proprietary --json` em **2026-12-04** (`scratch/assimilacao_v2/licenses_v2.json`). **Nenhum código-fonte ou dependência de runtime foi copiado literalmente**; apenas algoritmos, curvas calibradas de EQ, heurísticas e checklists de design foram especificados para reimplementação limpa (`ADR-A5` a `ADR-A8`).  
*(Nota de conformidade: `hvianna/audioMotion-analyzer@bd226d1` foi confirmado como `AGPL-3.0-or-later` e formalmente **vetado** sem leitura de código-fonte; não integra este projeto.)*

### crmne/spotifast `0.17.3`
- **Fonte:** `https://github.com/crmne/spotifast@1b4b5dd` (2026-12-01)
- **Licença:** `MIT` — `Copyright (c) 2026 Carmine Paolino` (ícones em `assets/icons/LICENSE.txt` sob `ISC`, não utilizados)
- **Uso:** reimplementação limpa (sem código copiado) — referência para passo fixo 60 Hz e gravidade de peak-hold (`src/vis.rs:36-46`), largura de banda em oitavas e preset `Night Listening` (`src/eq.rs:104-118,335-341`), parâmetros de limiter soft-knee (`src/limiter.rs:20-57`), limpeza/normalização canônica de título/artista/duração, cache stale-positive (`src/lyrics.rs:27,139-143,381-646`) e busca com debounce 280 ms + anti-race serial + coalescência de prefixo (`src/app.rs:48,8092-8155`) (`ADR-A5`, `ADR-A6`, `ADR-A7`).

### ChocoMeow/Vocard `2.7.3`
- **Fonte:** `https://github.com/ChocoMeow/Vocard@9447b0a` (2026-05-09)
- **Licença:** `MIT` — `Copyright (c) 2023 Choco` / `Copyright (c) 2023 - present Vocard Development`
- **Uso:** reimplementação limpa (sem código copiado) — referência para validação por escopo de filtros DSP (`_init_with_scope`), registro por tag e descritores de presets (`boost`, `metal`, `piano`, `nightcore`, `vaporwave`, `8d`, `lowpass`, `voicelink/filters.py:44-224,307-308,380-390`) (`ADR-A6`).

### Geoxor/Amethyst
- **Fonte:** `https://github.com/Geoxor/Amethyst@73bb10f` (2026-09-06)
- **Licença:** `MIT` — `Copyright (c) 2025 Geoxor`
- **Uso:** reimplementação limpa (sem código copiado) — referência para interpolação parabólica logarítmica de 3 pontos (`src/renderer/logic/math.ts:10-41`), pausa automática de renderização de visuais quando a janela perde foco (`DbMeter.vue:32-40`), inspiração de paleta do tema `Amethyst` (Onda 4), visualização de curva/espectro EQ e conceito de seletor de saída de áudio `setSinkId` (Onda 5) (`ADR-A5`, `ADR-A19`).

### Sandakan/Nora
- **Fonte:** `https://github.com/Sandakan/Nora@e8ef8ae` (2026-12-04)
- **Licença:** `MIT` — `Copyright (c) 2023 Sandakan Nipunajith`
- **Uso:** reimplementação limpa (sem código copiado) — referência de curvas calibradas para equalizador gráfico de 10 bandas ISO (`32..16000 Hz`, `src/renderer/src/other/equalizerData.ts:3-456`), snapshot de fila `queueBeforeShuffle`, lista de bloqueio local, playlists inteligentes, estatísticas e tratamento/exportação `.lrc` (Ondas 2, 4 e 5) (`ADR-A6`, `ADR-A13`).

### pear-devs/pear-desktop
- **Fonte:** `https://github.com/pear-devs/pear-desktop@e41fbd3` (2026-12-01)
- **Licença:** `MIT` — `Copyright (c) th-ch <th-ch@users.noreply.github.com>`
- **Uso:** referência comparativa avaliada (confirmou superioridade da cascata em série do equalizador próprio do Roquefity frente à topologia paralela de `src/plugins/equalizer/index.ts:62-78`; plugins injetados em webview do YouTube Music descartados; conceitos de miniplayer flutuante, `setSinkId` e URLs `music.youtube.com/playlist?list=...` implementados de forma limpa na Onda 5).

### chayotic/Open-Source-Music-Streaming-Apps
- **Fonte:** `https://github.com/chayotic/Open-Source-Music-Streaming-Apps@8924528` (2026-11-28)
- **Licença:** `CC0-1.0` (Creative Commons Zero v1.0 Universal — domínio público)
- **Uso:** catálogo curado usado exclusivamente para descoberta de aplicativos desktop open source e triagem de licenças.

### vercel-labs/web-interface-guidelines
- **Fonte:** `https://github.com/vercel-labs/web-interface-guidelines@434b7f9` (2026-10-05)
- **Licença:** `MIT` — `Copyright (c) 2025 Vercel Labs`
- **Uso:** diretrizes de acessibilidade, foco visível, performance de lista e dark mode no Windows/Chromium incorporadas ao checklist de revisão em `roquefity-pc/RESEARCH_LEDGER.md` (`ADR-A8`).

### educlopez/ui-craft
- **Fonte:** `https://github.com/educlopez/ui-craft@70b19c6` (2026-12-01)
- **Licença:** `MIT` — `Copyright (c) 2026 Eduardo Calvo`
- **Uso:** metodologia de revisão (Finish Bar 10 passes, Evidence Gate, tokens OKLCH dark mode e orçamento de motion por frequência) incorporada ao checklist de design em `roquefity-pc/RESEARCH_LEDGER.md` (`ADR-A8`).

### Leonxlnx/taste-skill
- **Fonte:** `https://github.com/Leonxlnx/taste-skill@952435f` (2026-11-27)
- **Licença:** `MIT` — `Copyright (c) 2026 Leonxlnx`
- **Uso:** orçamento de performance (`CLS < 0.1`, prevenção de canvas vazio, `@media (hover: hover) and (pointer: fine)`) e padrão de gate de acabamento incorporados em `roquefity-pc/RESEARCH_LEDGER.md` (`ADR-A8`).

### microsoft/skills (`frontend-design-review` & `frontend-ui-dark-ts`)
- **Fonte:** `https://github.com/microsoft/skills@47eb388` (2026-11-20)
- **Licença:** `MIT` — `Copyright (c) Microsoft Corporation.`
- **Uso:** estrutura de revisão em 3 pilares (*Frictionless*, *Quality Craft*, *Trustworthy*) e disciplina de tokens dark mode incorporados em `roquefity-pc/RESEARCH_LEDGER.md` (`ADR-A8`).

---

## 4. Onda 3 — Atribuições de cortesia e referências permissivas auditadas (2026-12-05)

O repositório permissivo abaixo passou por varredura formal via `license_scan.py --target proprietary --json` em **2026-12-05** (`scratch/pedraotify-license.json`, veredito `OK` / `MIT` / `PERMISSIVE`, 38 arquivos-fonte analisados, 0 alertas). **Nenhum arquivo Java/Android, fonte tipográfica SIL OFL, mídia `.m4a` empacotada ou dependência de runtime foi copiado**; apenas algoritmos puros e padrões de UX foram reimplementados em sala limpa em JS/CSS (`ADR-A9` a `ADR-A12`, `ADR-A18`).  
*(Nota de conformidade: `Flow-Tube/Flow@d588d288` (`v3.0.5`, `GPL-3.0`), mencionado apenas como referência visual de capturas no `THIRD_PARTY_NOTICES.md:137-140` de `pdaugusto/pedraotify`, permanece **estritamente VETADO** para leitura/cópia de código ou dependência no Roquefity.)*

### pdaugusto/pedraotify `3.3`
- **Fonte:** `https://github.com/pdaugusto/pedraotify@cc9ef7250b6190d9b0e3f2dd9c8e341a26c8d783` (2026-12-04)
- **Licença:** `MIT` — `Copyright (c) 2026 Pedro (pdaugusto)` (`LICENSE:1-21`, verificado via `license_scan.py --target proprietary --json`: `PERMISSIVE` / `OK`)
- **Uso:** reimplementação limpa (sem código copiado) — referência para matemática WCAG 2.1 (`ColorMath.java:14-114`) e forma de onda determinística de 48 barras (`ColorMath.java:154-198`, `StudioViews.java:404-607`), 8 paletas Studio Accent e bordas OLED (`ThemeTokens.java:38-47,192-214`), apresentação Cinema Flow Lyrics com máscara óptica/profundidade/auto-unblur e busca binária/progresso LRC (`StudioViews.java:762-1369`, `LrcParser.java:188-229`), opção "Fim da faixa" do Sleep Timer (`StudioPage.java:749-785`, `PlaybackService.java:643-661`), recuperação de capas HD e artistas parecidos inline (`Deezer.java:58-71,107`, `StreamEngine.java:1169-1213`, `AccountOnboardingDialogs.java:395-464`), algoritmo de estantes personalizadas (`TasteEngine.java:15-297`), regra de mosaico automático 2×2 para playlists (`MainActivity.java:643-703`) e conceito de login Google OAuth 2.0 para playlists YouTube implementado via PKCE loopback + `@canal` público na Onda 5 (`ADR-A9`, `ADR-A10`, `ADR-A11`, `ADR-A12`, `ADR-A18`).

```text
MIT License

Copyright (c) 2026 Pedro (pdaugusto)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 5. Onda 4 — Atribuições de cortesia, novos repositórios permissivos auditados e vetos formais (2026-12-05)

Os 3 novos repositórios permissivos abaixo passaram por clone raso sequencial (removido imediatamente após auditoria), varredura formal via `license_scan.py --target proprietary --json` e avaliação via `repo_health.py --json` em **2026-12-05** (`scratch/wave4-licenses.json`, todos com veredito `OK` / `MIT` / `PERMISSIVE` e 0 alertas). **Nenhum arquivo, componente React/Tauri/Spicetify ou dependência de runtime foi copiado**; apenas algoritmos puros e padrões de UX foram reimplementados em sala limpa (`ADR-A13` a `ADR-A17`). Também foram reavaliadas comparativamente nesta onda as referências `MIT` já listadas nas Seções 3 e 4 (`Sandakan/Nora@e8ef8ae`, `pear-devs/pear-desktop@e41fbd3`, `crmne/spotifast@1b4b5dd`, `Geoxor/Amethyst@73bb10f`, `ChocoMeow/Vocard@9447b0a`, `pdaugusto/pedraotify@cc9ef7250b6190d9b0e3f2dd9c8e341a26c8d783`).

> **Vetos formais registrados na Onda 4 (quarentena absoluta — ZERO código clonado, lido ou copiado):**
> - **`surfbryce/beautiful-lyrics`** (`v5.1.0`, commit `61ac582da092311e893423269ca7f09003108705`, `2025-11-05`) — **VETADO** por ausência total de licença (`NENHUMA` / `None` / `NOASSERTION` — All Rights Reserved; bloqueio confirmado por `repo_health.py` e GitHub REST API; também sob quarentena estrita contra `AGPL-3.0`). O suporte a karaokê Enhanced LRC palavra-a-palavra (`<mm:ss.xx>`) em `roquefity-pc/src/lyrics.mjs` foi implementado 100% em sala limpa pela especificação aberta Enhanced LRC.
> - **`spicetify/cli`** (`v2.46.7`, commit `d981fc30c3ca24b9ce0f34fcdf7011715b3ccad0`, `2026-12-04`) — **VETADO** por licença **`LGPL-2.1`** (risco copyleft para empacotamento/derivação direta em aplicativo proprietário fechado sem biblioteca dinamicamente substituível; inclui `loopyLoop.js`). O Loop de Seção A–B (`[ / ] / \`) em `roquefity-pc/src/estudio-controles.mjs` foi implementado 100% em sala limpa.

### victoralvesf/aonsoku `0.15.0`
- **Fonte:** `https://github.com/victoralvesf/aonsoku@13343e35a7d5bb8350f5a73655468524a6672349` (2026-07-20)
- **Licença:** `MIT` — `Copyright (c) 2026 Victor Alves` (`LICENSE.txt`, verificado via `license_scan.py --target proprietary --json`: `PERMISSIVE` / `OK`, 490 fontes, 0 flags)
- **Uso:** reimplementação limpa (sem código copiado) — referência comparativa para paleta de comandos por teclado (`src/app/components/command/command-menu.tsx:36-233`, `home.tsx:8-59`, reimplementada em `roquefity-pc/src/paleta-de-comandos.mjs` sem `cmdk`/React/Radix), shuffle Fisher-Yates + restauração de fila (`src/utils/songListFunctions.ts:1-32`, `src/store/player.store.ts:39-45,487-565`), listas automáticas de escuta (`src/app/hooks/use-home.tsx:6-56`), miniplayer desktop e exportação `.lrc` (Onda 5) (`ADR-A13`, `ADR-A14`, `ADR-A20`).

### martpie/museeks `0.23.4`
- **Fonte:** `https://github.com/martpie/museeks@7163f6019a3184043c06352caeec0ed1bf6ccff5` (2026-05-26)
- **Licença:** `MIT` — `Copyright (c) 2015 Pierre de la Martinière` (`LICENSE` + `package.json`, verificado via `license_scan.py --target proprietary --json`: `PERMISSIVE` / `OK`, 148 fontes, 0 flags)
- **Uso:** reimplementação limpa (sem código copiado) — referência para algoritmo Fisher-Yates imutável fixando a faixa atual no índice 0 (`src/lib/utils-player.ts:7-27`), snapshot `oldQueue` / `queueOrigin` e comportamento `previous()` com limiar de 5 s (`src/lib/player.ts:335-356,365-399,505-535`), conceito de bloqueio de suspensão do sistema (observado na v0.23.4 em Tauri/Rust `src-tauri/src/plugins/sleepblocker.rs:13-68` e implementado no Roquefity PC via API nativa Electron `powerSaveBlocker`) e restauração fiel do estado maximizado/miniplayer na Onda 5 (`ADR-A13`, `ADR-A16`, `ADR-A20`).

### rxri/spicetify-extensions
- **Fonte:** `https://github.com/rxri/spicetify-extensions@5da6cf1bb723f9efd0177f5fa4f4673b9e0c0936` (2026-09-10)
- **Licença:** `MIT` — `Copyright (c) 2021-2023 CharlieS1103` / `Copyright (c) 2024 ririxi` (`LICENSE` + `package.json`, verificado via `license_scan.py --target proprietary --json`: `PERMISSIVE` / `OK`, 11 fontes, 0 flags)
- **Uso:** referência comparativa auditada (sem código copiado) — observados `manifest.json:1-63`, geração de playlists por atributos (`featureshuffle/featureshuffle.js:17-114`) e visualização de estatísticas de faixa (`songstats/songstats.js:157-200`). Constatação de auditoria: este repositório **não** contém `loopyLoop` (que vive em `spicetify/cli`, formalmente vetado por `LGPL-2.1`), e suas extensões acopladas ao cliente Spotify (`adblock/adblock.ts`, `Spicetify.CosmosAsync`) não foram absorvidas (`ADR-A16`, `ADR-A17`).

### spicetify/spicetify-themes (e paletas MIT Catppuccin / Dracula / Nord)
- **Fonte:** `https://github.com/spicetify/spicetify-themes` (paletas comunitárias de referência `MIT`)
- **Licença:** `MIT`
- **Uso:** referência de cortesia (sem código CSS/JS copiado) — inspiração cromática para os 16 temas implementados em `roquefity-pc/src/galeria-de-temas.mjs`, `roquefity-pc/src/theme-bootstrap.js` e `roquefity-pc/src/theme.css` (incluindo Catppuccin Mocha, Dracula, Nord Aurora, Fluent, Hazy, Galaxy e Retroblur), auditada e consolidada até a Onda 5.

---

## 6. Onda 5 — Conformidade Clean-Room, Quarentena Estrita e Reauditoria Completa (2026-12-05)

Na **Onda 5 (2026-12-05)** foi realizada a reauditoria comparativa integral de todos os repositórios de referência das Ondas 1–5 (`ASSIMILACAO.md` e `roquefity-pc/RESEARCH_LEDGER.md`), mantendo-se `THIRD_PARTY_NOTICES.md` (raiz) e `roquefity-pc/THIRD_PARTY_NOTICES.md` **100% idênticos byte a byte** como documento canônico único de governança de licenças.

### Declaração explícita de conformidade da Onda 5
- **ZERO código `GPL`, `AGPL`, novo `LGPL` ou sem licença (`NOASSERTION`) entrou no repositório na Onda 5.** Nenhum repositório vetado foi clonado, lido ou copiado. *(O único binário `GPL-3.0` pré-existente permanece exclusivamente o executável CLI externo `roquefity-pc/bin/ffmpeg.exe`, invocado em processo separado e já documentado na Seção 1.)*
- **Quarentena estrita mantida (0 bytes clonados, lidos ou copiados):**
  - `swiftify-org/swiftify` (`GPL-3.0`) — **VETO FORMAL MANTIDO**;
  - `Flow-Tube/Flow` (`GPL-3.0`) — **VETO FORMAL MANTIDO**;
  - `surfbryce/beautiful-lyrics` (`AGPL-3.0` / `NOASSERTION` sem `LICENSE` em `@61ac582d`) — **VETO FORMAL MANTIDO**;
  - `spicetify/cli` (`LGPL-2.1`) e `spicetify/marketplace` (`GPL-3.0`) — **VETO FORMAL MANTIDO**;
  - `SpotX-Official/SpotX` (`MIT` / ad-blocker patcher para cliente Spotify) — **VETO FORMAL MANTIDO** (fora de escopo/política);
  - Repositórios sem licença (`NOASSERTION` / All Rights Reserved, ex.: `Festify/app`, `rvarunrathod/HiFidelity`) e demais clientes `GPL-3.0`/`AGPL-3.0` registrados nas Ondas 1–2 — **VETO FORMAL MANTIDO**.
- **Implementação 100% Clean-Room na Onda 5 (`ADR-A18`, `ADR-A19`, `ADR-A20`):**
  - Todos os recursos visuais e acústicos da Onda 5 inspirados na captura de referência enviada pelo usuário — **Barra de progresso ondulada senoidal** (`roquefity-pc/src/barra-ondulada.mjs`), **Estúdio Glass embutido na Vitrine** com espectro 48 bandas ao vivo + curva de resposta Biquad EQ 10 bandas (`roquefity-pc/src/vitrine-estudio.mjs`, `#vtr-estudio-card`), **Velocidade contínua (`0,50×–2,00×`) + `Manter tom original` (`preservesPitch` em `audio`/`audioB`)**, **halo fosco no disco**, **pílula glass no verso ativo da letra**, **barra de volume na Vitrine**, **paleta determinística de 5 cores anti-CORS**, **Miniplayer blindado (Electron frameless + Picture-in-Picture)**, **exportação `.lrc`**, **seletor `setSinkId`** e **correção da borda fantasma em `#source-dialog`** (`roquefity-pc/src/theme.css`) — são implementações **100% próprias em sala limpa** usando apenas matemática padrão, Canvas 2D, Web Audio API, `HTMLMediaElement`, Electron API e CSS próprio, com **0 novas dependências de runtime**.
  - O fluxo **Google OAuth 2.0 PKCE loopback** (`roquefity-pc/src/youtube-auth.mjs`, `/api/youtube/auth/*`, `/api/youtube/playlists`, `#google-connect-box`, `ServidorLocal.java`) e o **lookup público `@canal`** utilizam apenas padrões abertos (RFC 7636 PKCE / OAuth 2.0 / YouTube Data API v3) e referências `MIT` já auditadas (`pdaugusto/pedraotify@cc9ef725`, `LuanRT/YouTube.js@77703fa`), **sem embutir segredos ou chaves no código-fonte**.
