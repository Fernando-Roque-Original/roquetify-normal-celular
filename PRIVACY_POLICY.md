# Política de Privacidade — Roquetify

**Última atualização:** 7 de dezembro de 2026  
**Aplicativo:** Roquetify 5.1.0 (Desktop Windows / Web Local / Android Normal e Lite)  
**Página do projeto:** https://fernando-roque-original.github.io/

---

## 1. Arquitetura Local-First (Zero Servidor Central)

O **Roquetify** é um reprodutor de música **100% local-first**. Toda a aplicação — incluindo a interface, a biblioteca pessoal, os backups e o servidor HTTP auxiliar em `127.0.0.1` — executa **exclusivamente no dispositivo do próprio usuário**.

- O Roquetify **não possui servidor backend central** que receba, armazene, registre ou analise dados pessoais do usuário.
- O Roquetify **não exibe anúncios**, **não usa telemetria oculta** e **não vende ou compartilha dados com terceiros**.

---

## 2. Dados Acessados via Google / YouTube OAuth

Quando o usuário escolhe conectar opcionalmente sua conta Google/YouTube para importar suas playlists pessoais ou vídeos marcados com "Gostei", o Roquetify solicita **exclusivamente o escopo de somente leitura**:

- `https://www.googleapis.com/auth/youtube.readonly`

### O que o aplicativo faz com esse acesso:
1. Lê o nome público do canal conectado (`channels?mine=true`) apenas para exibir qual conta está conectada na interface local.
2. Lista as playlists da conta (`playlists?mine=true`) e lê os metadados das faixas/vídeos (`playlistItems` e `videos?myRating=like`) quando o usuário solicita explicitamente a importação.
3. **Nunca modifica, exclui, publica, curte, descurte ou escreve qualquer dado** na conta Google/YouTube do usuário.

### Uso Limitado (Google API Services User Data Policy):
O uso e a transferência de informações recebidas das APIs do Google pelo Roquetify seguem integralmente a [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), incluindo os requisitos de **Limited Use** (*Uso Limitado*). Os dados são utilizados estritamente para exibir e importar a biblioteca de playlists do próprio usuário em seu dispositivo local.

---

## 3. Dados Acessados via Spotify OAuth

Quando o usuário escolhe conectar opcionalmente sua conta Spotify via PKCE (RFC 7636 / RFC 8252), o Roquetify solicita exclusivamente escopos de somente leitura:

- `playlist-read-private`
- `playlist-read-collaborative`
- `user-library-read`

Os metadados de playlists e músicas curtidas são lidos apenas sob solicitação explícita do usuário para importação local. O aplicativo nunca altera a conta Spotify do usuário.

---

## 4. Armazenamento e Segurança de Tokens

- Os tokens OAuth (`access_token` e `refresh_token`) **nunca são expostos ao JavaScript da página**, `localStorage`, backups portáteis, URLs de diagnóstico ou servidores externos.
- O navegador/janela recebe apenas um cookie de sessão `HttpOnly; SameSite=Lax` restrito ao loopback local (`127.0.0.1` / `localhost`).
- Quando a persistência local de sessão está habilitada no aplicativo Desktop, os tokens são armazenados **exclusivamente no disco local do usuário** em arquivo cifrado com **AES-256-GCM** (`oauth-sessions.enc`), protegido por chave local gerada no dispositivo.

---

## 5. Arquivos Locais e Sincronização na Rede Wi-Fi (LAN)

- **Biblioteca Local:** O Roquetify só lê pastas de áudio que o próprio usuário autorizar explicitamente. Nenhum arquivo local é enviado para a internet.
- **Sincronização Wi-Fi (PC ↔ Celular):** Só é ativada manualmente pelo usuário, fica ativa por no máximo 5 minutos, exige um PIN aleatório de 6 dígitos + token efêmero e aceita conexões restritas à rede privada local (RFC 1918). Tokens OAuth e chaves nunca entram na sincronização.

---

## 6. Exclusão de Dados e Revogação de Acesso

O usuário tem controle total e imediato sobre seus dados:

1. **No aplicativo:** clique em **Desconectar** na integração Google/YouTube ou Spotify para apagar imediatamente a sessão e os tokens cifrados do dispositivo.
2. **Na conta Google:** revogue o acesso a qualquer momento em https://myaccount.google.com/permissions.
3. **Na conta Spotify:** revogue o acesso a qualquer momento em https://www.spotify.com/account/apps/.
4. **Remoção total:** apagar a pasta de dados local do aplicativo remove 100% das playlists, histórico e arquivos cifrados.

---

## 7. English Summary (Google OAuth Verification)

Roquetify is a local-first desktop and mobile music player running exclusively on the user's own device (`127.0.0.1`). It operates no central backend server, collects no analytics, and shares no user data with third parties. Optional Google/YouTube integration uses only the read-only scope `https://www.googleapis.com/auth/youtube.readonly` to display and import the user's own playlists and liked videos locally. OAuth tokens remain strictly on the user's device inside an AES-256-GCM encrypted local vault and are never sent to any third-party server or exposed to client-side storage. Roquetify's use of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. Users can disconnect at any time inside the app or via https://myaccount.google.com/permissions.

---

## 8. Contato

Para dúvidas sobre privacidade ou segurança, abra uma issue no repositório oficial do projeto:  
https://github.com/fernando-roque-original/roquetify-pc
