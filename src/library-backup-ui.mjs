import { exportLibraryBackup, prepareLibraryRestore, restoreLibraryBackup } from './library-backup.mjs?v=70';

export function setupLibraryBackup({ document = globalThis.document, storage = globalThis.localStorage, notify = () => {}, reload = () => globalThis.location.reload() } = {}) {
  const byId = (id) => document.getElementById(id);
  const file = byId('library-backup-file'), inspect = byId('library-backup-inspect');
  // `undefined` quando o rotulo nao existe — e a funcao acima confere.
  const fileLabel = byId('library-backup-file-label'), fileName = byId('library-backup-file-name');
  // O NOME DO ARQUIVO ESCOLHIDO — o nosso, e nao o do navegador.
  // O `<input>` ficou `hidden` e o `<label>` virou o botao: *sem mostrar o
  // nome, o usuario clica e nada muda na tela.*
  //
  // ---------------------------------------------------------------------------
  // E POR QUE ESTA FUNCAO NAO PODE ASSUMIR QUE OS ELEMENTOS EXISTEM
  // ---------------------------------------------------------------------------
  // A primeira versao fazia `fileName.textContent = ...` direto, e o teste
  // pegou:
  //
  //     TypeError: Cannot read properties of undefined (reading 'toggle')
  //         at mostrarArquivoEscolhido (library-backup-ui.mjs:14:25)
  //
  // **O teste monta um DOM sem o rotulo novo, e o codigo quebrou.**
  //
  // > *E isso nao e so problema de teste: se o HTML mudar e o rotulo sumir, o
  // > app para de restaurar backup — **o enfeite derrubando a funcao.***
  //
  // ===========================================================================
  // O ENFEITE NAO PODE DERRUBAR A FUNCAO
  // ===========================================================================
  // Duas versoes desta funcao, e as duas quebraram no teste — cada uma por um
  // motivo diferente:
  //
  //     1a: `fileName.textContent = ...` direto
  //         TypeError: Cannot read properties of undefined (reading 'toggle')
  //
  //     2a: guardei os ELEMENTOS (`if (!fileLabel || !fileName) return`)
  //         TypeError: Cannot read properties of undefined (reading 'toggle')
  //
  // **A segunda e mais instrutiva.** O teste monta um DOM onde TODO `id`
  // devolve um objeto com `textContent`, `files` e `disabled` — **e sem
  // `classList`.** Entao o guarda passou: os elementos existiam. *Metade deles
  // era real, e a metade que eu usava nao era.*
  //
  // > *Guardar a EXISTENCIA do objeto nao guarda o que eu faco com ele.*
  //
  // **A regra certa:** mostrar o nome e enfeite; ler o arquivo e a funcao. *O
  // enfeite fica dentro de um `try`, e a funcao segue de qualquer jeito.*
  //
  // E isto nao e sobre o teste: **um DOM sem `classList` e o que uma versao
  // futura do HTML pode virar** — e o backup continuaria funcionando.
  function mostrarArquivoEscolhido() {
    try {
      const escolhido = file.files?.[0];
      if (fileName) {
        fileName.textContent = escolhido ? escolhido.name : 'nenhum escolhido';
        fileName.title = escolhido ? escolhido.name : '';
      }
      fileLabel?.classList?.toggle('tem-arquivo', Boolean(escolhido));
    } catch {
      // O nome na tela e enfeite. **Nao ter o enfeite nao impede restaurar.**
    }
  }
  const acknowledge = byId('library-backup-ack'), restore = byId('library-backup-restore'), status = byId('library-backup-status');
  let generation = 0, plan = null;
  function invalidate() {
    generation++; plan = null; acknowledge.checked = false; restore.disabled = true; inspect.disabled = false;
    status.textContent = 'Backup de playlists, curtidas, aparência e escolhas de gravação. Não inclui chaves, sessões nem arquivos de áudio offline.';
  }
  invalidate();
  file.addEventListener('change', () => { mostrarArquivoEscolhido(); invalidate(); });
  byId('source-dialog').addEventListener('close', invalidate);
  acknowledge.addEventListener('change', () => { restore.disabled = !plan || !acknowledge.checked; });
  byId('library-backup-export').addEventListener('click', () => {
    try {
      const content = exportLibraryBackup(storage);
      const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
      try {
        const link = document.createElement('a');
        link.href = url; link.download = `roquetify-biblioteca-${new Date().toISOString().slice(0, 10)}.json`; link.click();
      } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
      status.textContent = 'Backup exportado. Guarde-o em local privado: contém seus nomes de playlists e músicas, mas não credenciais.';
    } catch { status.textContent = 'Não foi possível exportar. Verifique o armazenamento; dados inválidos não foram descartados nem sobrescritos.'; }
  });
  inspect.addEventListener('click', async () => {
    invalidate();
    const selected = file.files?.[0], current = generation;
    if (!selected) { status.textContent = 'Selecione um backup JSON exportado pelo Roquetify.'; return; }
    inspect.disabled = true; status.textContent = 'Conferindo o backup sem gravar dados…';
    try {
      const text = await selected.text();
      if (current !== generation) return;
      plan = prepareLibraryRestore(text);
      const summary = plan.summary;
      status.textContent = `${summary.playlists} playlists, ${summary.favorites} curtidas e ${summary.tracks} ocorrências de faixas. ${summary.recordingChoices ?? 0} escolhas de gravação incluídas. Restaurar substitui a biblioteca, a aparência e as escolhas incluídas no arquivo. Credenciais, sessão e áudio offline não são alterados. Faça um backup atual antes de confirmar. Feche as outras abas do Roquetify para evitar gravações concorrentes.`;
    } catch {
      if (current === generation) status.textContent = 'Backup inválido ou versão não suportada. Nada foi gravado. Selecione outro arquivo.';
    } finally { if (current === generation) inspect.disabled = false; }
  });
  restore.addEventListener('click', () => {
    if (!plan || !acknowledge.checked || restore.disabled) return;
    restore.disabled = true;
    try {
      restoreLibraryBackup(storage, plan);
    } catch (error) {
      plan = null; acknowledge.checked = false;
      status.textContent = error.rollbackComplete === false
        ? 'Falha ao restaurar e ao recuperar parte do estado anterior. Não tente de novo sem guardar seus backups; verifique o espaço e peça ajuda.'
        : 'A restauração falhou. Os valores anteriores foram preservados ou recuperados. Verifique espaço/permissões e confira o arquivo novamente.';
      return;
    }
    plan = null; acknowledge.checked = false;
    status.textContent = 'Biblioteca restaurada. Recarregue manualmente se a tela não atualizar.';
    // A failed UI callback must not imply the already committed storage was rolled back.
    try { notify('Biblioteca restaurada. Recarregando o app…'); } catch {}
    try { reload(); } catch {}
  });
}
