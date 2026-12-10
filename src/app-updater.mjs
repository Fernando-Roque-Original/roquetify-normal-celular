import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

export const APP_BUILD_INFO = Object.freeze({
  version: '5.2.0',
  builtAt: '2026-12-10T23:58:14Z',
});

const GITHUB_OWNER = 'Fernando-Roque-Original';
const MAX_OTA_ARCHIVE_BYTES = 40 * 1024 * 1024;
const MAX_BINARY_BYTES = 260 * 1024 * 1024;
const MIN_BINARY_BYTES = 512 * 1024;
const REQUEST_TIMEOUT_MS = 12_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;
const CLOCK_SKEW_MS = 60_000;

const ALLOWED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'codeload.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'objects-origin.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
  'raw.githubusercontent.com',
]);

const ALLOWED_GITHUB_S3_ASSET_RE = /^github-production-release-asset-[a-z0-9-]+\.s3\.amazonaws\.com$/;

const fail = (message, httpStatus = 400, code = 'APP_UPDATE_ERROR') =>
  Object.assign(new Error(message), { httpStatus, code });

export function compararSemver(a, b) {
  const parse = (v) => {
    const clean = String(v ?? '').trim().replace(/^v/i, '').split('-')[0];
    const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function ehUrlAtualizacaoPermitida(rawUrl, repoSlug = 'roquetify-pc') {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_GITHUB_HOSTS.has(host) && !ALLOWED_GITHUB_S3_ASSET_RE.test(host)) return false;
  const path = parsed.pathname;
  const ownerLower = GITHUB_OWNER.toLowerCase();
  const repoLower = String(repoSlug || 'roquetify-pc').toLowerCase();
  if (host === 'api.github.com') {
    return path.toLowerCase().startsWith(`/repos/${ownerLower}/${repoLower}/`);
  }
  if (host === 'github.com' || host === 'codeload.github.com' || host === 'raw.githubusercontent.com') {
    return path.toLowerCase().startsWith(`/${ownerLower}/${repoLower}/`);
  }
  // Signed CDN redirect hosts (objects/release-assets.githubusercontent.com)
  return true;
}

export function ehArquivoWebOtaPermitido(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return false;
  const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..') || clean.includes('\0')) return false;
  const segments = clean.split('/');
  if (segments.some((seg) => !seg || seg.startsWith('.'))) return false;
  // styles.css e imutavel por politica do projeto
  if (clean === 'styles.css') return false;
  if (['index.html', 'mobile.css', 'sw.js', 'manifest.webmanifest'].includes(clean)) return true;
  if (/^src\/[A-Za-z0-9_/-]+\.(?:m?js|css)$/.test(clean)) return true;
  if (/^icons\/(?:phosphor\/)?[A-Za-z0-9_-]+\.(?:png|svg|ico|woff2)$/.test(clean)) return true;
  if (/^presets\/[A-Za-z0-9_-]+\.json$/.test(clean)) return true;
  return false;
}

function parsePaxRecords(buf) {
  const out = {};
  const text = buf.toString('utf8');
  let pos = 0;
  while (pos < text.length) {
    const sp = text.indexOf(' ', pos);
    if (sp < 0) break;
    const recLen = Number.parseInt(text.slice(pos, sp), 10);
    if (!Number.isFinite(recLen) || recLen <= 0) break;
    const record = text.slice(sp + 1, pos + recLen);
    const eq = record.indexOf('=');
    if (eq > 0) {
      const k = record.slice(0, eq);
      const v = record.slice(eq + 1).replace(/\n$/, '');
      out[k] = v;
    }
    pos += recLen;
  }
  return out;
}

function readTarString(buf, start, length) {
  const slice = buf.subarray(start, start + length);
  const zero = slice.indexOf(0);
  return (zero >= 0 ? slice.subarray(0, zero) : slice).toString('utf8').trim();
}

export function extrairTarGzipParaMapa(gzBuffer) {
  const tar = gunzipSync(gzBuffer);
  const files = new Map();
  let offset = 0;
  let nextPaxPath = null;
  let nextLongName = null;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) { allZero = false; break; }
    }
    if (allZero) break;

    const rawName = readTarString(header, 0, 100);
    const rawPrefix = readTarString(header, 345, 155);
    const sizeOctal = readTarString(header, 124, 12).replace(/[^0-7]/g, '');
    const size = sizeOctal ? Number.parseInt(sizeOctal, 8) : 0;
    const typeFlag = String.fromCharCode(header[156] || 48);

    offset += 512;
    if (!Number.isFinite(size) || size < 0 || offset + size > tar.length) {
      throw fail('Arquivo de atualização corrompido (cabeçalho tar inválido).', 502, 'CORRUPT_ARCHIVE');
    }
    const content = tar.subarray(offset, offset + size);
    const padded = Math.ceil(size / 512) * 512;
    offset += padded;

    if (typeFlag === 'x') {
      const pax = parsePaxRecords(content);
      if (pax.path) nextPaxPath = pax.path;
      continue;
    }
    if (typeFlag === 'g') {
      continue;
    }
    if (typeFlag === 'L') {
      nextLongName = content.toString('utf8').replace(/\0+$/, '');
      continue;
    }

    const fullPath = nextPaxPath || nextLongName || (rawPrefix ? `${rawPrefix}/${rawName}` : rawName);
    nextPaxPath = null;
    nextLongName = null;

    if (typeFlag !== '0' && typeFlag !== '\0') continue;
    const normPath = fullPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const slashIdx = normPath.indexOf('/');
    const stripped = slashIdx >= 0 ? normPath.slice(slashIdx + 1) : normPath;
    if (!ehArquivoWebOtaPermitido(stripped)) continue;
    files.set(stripped, Buffer.from(content));
  }
  return files;
}

function escolherAssetBinario(assets, edition) {
  if (!Array.isArray(assets)) return null;
  const valid = assets.filter((a) => a && typeof a.name === 'string' && typeof a.browser_download_url === 'string');
  if (edition === 'pc') {
    return valid.find((a) => /\.exe$/i.test(a.name))
      || valid.find((a) => /\.zip$/i.test(a.name))
      || null;
  }
  return valid.find((a) => /\.apk$/i.test(a.name)) || null;
}

async function fetchComRedirecionamentoSeguro(fetchImpl, initialUrl, repoSlug, options = {}) {
  let currentUrl = initialUrl;
  for (let hops = 0; hops < 6; hops += 1) {
    if (!ehUrlAtualizacaoPermitida(currentUrl, repoSlug)) {
      throw fail('URL de atualização bloqueada por política de origem GitHub.', 403, 'UNSAFE_UPDATE_URL');
    }
    const resp = await fetchImpl(currentUrl, {
      ...options,
      redirect: 'manual',
      headers: {
        'user-agent': `RoquetifyUpdater/${APP_BUILD_INFO.version}`,
        ...(options.headers || {}),
      },
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers?.get?.('location') || '';
      if (!loc) return resp;
      currentUrl = new URL(loc, currentUrl).href;
      continue;
    }
    return resp;
  }
  throw fail('Muitos redirecionamentos ao consultar a atualização.', 502, 'TOO_MANY_REDIRECTS');
}

export function createAppUpdater({
  dataDir = '',
  downloadsDir = '',
  edition,
  repoSlug,
  currentVersion = APP_BUILD_INFO.version,
  builtAt = APP_BUILD_INFO.builtAt,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  const isAndroidRuntime = process.platform === 'android' || existsSync(join(process.cwd(), 'android-entry.cjs'));
  const resolvedEdition = String(edition || '').trim() || (isAndroidRuntime ? 'android-normal' : 'pc');
  const resolvedRepoSlug = String(repoSlug || '').trim() || (isAndroidRuntime ? 'roquetify-normal-celular' : 'roquetify-pc');
  const effectiveDataDir = String(dataDir || '').trim()
    || (isAndroidRuntime ? resolve(process.cwd(), '..', 'roquetify-updater') : join(homedir(), '.roquetify'));
  const otaDir = resolve(join(effectiveDataDir, 'ota-web'));
  const updatesDir = resolve(
    String(downloadsDir || '').trim()
      ? join(downloadsDir, 'Updates')
      : join(effectiveDataDir, 'Downloads', 'Updates')
  );
  edition = resolvedEdition;
  repoSlug = resolvedRepoSlug;

  let downloadState = {
    downloading: false,
    kind: null,
    percent: 0,
    receivedBytes: 0,
    totalBytes: 0,
    savedPath: null,
    fileName: null,
    error: null,
  };
  let lastDownloadedBinaryPath = null;

  function readOtaMeta() {
    const metaPath = join(otaDir, 'ota-meta.json');
    try {
      const raw = readFileSync(metaPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      if (parsed.baseVersion !== currentVersion) {
        // Instalacao nativa mais nova invalida OTA antigo
        try { rmSync(otaDir, { recursive: true, force: true }); } catch { /* segue */ }
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function resolveOtaStaticFile(relativePath) {
    const clean = String(relativePath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!ehArquivoWebOtaPermitido(clean)) return null;
    const meta = readOtaMeta();
    if (!meta) return null;
    const candidate = resolve(join(otaDir, clean));
    const rel = relative(otaDir, candidate);
    if (!rel || rel.startsWith('..') || candidate === otaDir) return null;
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      return null;
    }
    return null;
  }

  async function fetchLatestRelease(signal) {
    const url = `https://api.github.com/repos/${GITHUB_OWNER}/${repoSlug}/releases/latest`;
    const resp = await fetchComRedirecionamentoSeguro(fetchImpl, url, repoSlug, {
      method: 'GET',
      headers: { accept: 'application/vnd.github+json' },
      signal,
    });
    if (resp.status === 404) return null;
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    if (!data || typeof data !== 'object' || !data.tag_name) return null;
    const asset = escolherAssetBinario(data.assets, edition);
    const version = String(data.tag_name).trim().replace(/^v/i, '');
    return {
      tag: String(data.tag_name).trim(),
      version,
      name: String(data.name || data.tag_name).trim(),
      notes: String(data.body || '').trim().slice(0, 1200),
      publishedAt: String(data.published_at || ''),
      htmlUrl: String(data.html_url || `https://github.com/${GITHUB_OWNER}/${repoSlug}/releases`),
      assetName: asset ? String(asset.name) : null,
      assetSize: asset ? Number(asset.size) || 0 : 0,
      downloadUrl: asset && ehUrlAtualizacaoPermitida(asset.browser_download_url, repoSlug)
        ? String(asset.browser_download_url)
        : null,
    };
  }

  async function fetchMainCommit(signal) {
    const url = `https://api.github.com/repos/${GITHUB_OWNER}/${repoSlug}/commits/main`;
    const resp = await fetchComRedirecionamentoSeguro(fetchImpl, url, repoSlug, {
      method: 'GET',
      headers: { accept: 'application/vnd.github+json' },
      signal,
    });
    if (!resp.ok) {
      throw fail(`GitHub respondeu HTTP ${resp.status} ao verificar atualizações.`, 502, 'UPSTREAM_GITHUB_ERROR');
    }
    const data = await resp.json().catch(() => null);
    const sha = String(data?.sha ?? '').trim();
    if (!/^[a-f0-9]{7,40}$/i.test(sha)) {
      throw fail('Resposta de versão inválida recebida do GitHub.', 502, 'INVALID_GITHUB_COMMIT');
    }
    const date = String(data?.commit?.committer?.date || data?.commit?.author?.date || '').trim();
    const message = String(data?.commit?.message || '').split(/\r?\n/)[0].trim().slice(0, 180);
    return {
      sha,
      shortSha: sha.slice(0, 7),
      date,
      message,
      htmlUrl: String(data?.html_url || `https://github.com/${GITHUB_OWNER}/${repoSlug}/commits/main`),
    };
  }

  async function check() {
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const otaMeta = readOtaMeta();
    const [releaseRes, commitRes] = await Promise.allSettled([
      fetchLatestRelease(signal),
      fetchMainCommit(signal),
    ]);

    const release = releaseRes.status === 'fulfilled' ? releaseRes.value : null;
    const latestCommit = commitRes.status === 'fulfilled' ? commitRes.value : null;

    if (!release && !latestCommit) {
      throw fail('Não foi possível consultar o GitHub para verificar atualizações. Verifique sua internet.', 502, 'UPDATE_CHECK_FAILED');
    }

    const hasBinaryUpdate = Boolean(
      release
      && release.downloadUrl
      && compararSemver(release.version, currentVersion) > 0
    );

    const builtMs = Date.parse(builtAt) || 0;
    const remoteCommitMs = latestCommit?.date ? (Date.parse(latestCommit.date) || 0) : 0;
    let hasOtaUpdate = false;
    if (latestCommit?.sha) {
      if (otaMeta?.commitSha) {
        hasOtaUpdate = otaMeta.commitSha !== latestCommit.sha;
      } else if (remoteCommitMs > 0 && builtMs > 0) {
        hasOtaUpdate = remoteCommitMs > builtMs + CLOCK_SKEW_MS;
      }
    }

    return {
      ok: true,
      edition,
      repo: `${GITHUB_OWNER}/${repoSlug}`,
      currentVersion,
      builtAt,
      otaApplied: Boolean(otaMeta),
      activeCommit: otaMeta?.commitSha ? String(otaMeta.commitSha).slice(0, 7) : null,
      activeCommitMessage: otaMeta?.commitMessage || null,
      updateAvailable: hasBinaryUpdate || hasOtaUpdate,
      hasBinaryUpdate,
      hasOtaUpdate,
      release,
      latestCommit,
      checkedAt: new Date().toISOString(),
    };
  }

  async function applyOta() {
    if (downloadState.downloading) {
      throw fail('Já existe uma atualização em andamento.', 409, 'UPDATE_BUSY');
    }
    downloadState = {
      downloading: true,
      kind: 'ota',
      percent: 5,
      receivedBytes: 0,
      totalBytes: 0,
      savedPath: null,
      fileName: null,
      error: null,
    };
    const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    const stagingDir = resolve(join(effectiveDataDir, `ota-web.tmp-${randomBytes(4).toString('hex')}`));
    try {
      const commit = await fetchMainCommit(signal);
      const archiveUrl = `https://codeload.github.com/${GITHUB_OWNER}/${repoSlug}/tar.gz/refs/heads/main`;
      const resp = await fetchComRedirecionamentoSeguro(fetchImpl, archiveUrl, repoSlug, {
        method: 'GET',
        headers: { accept: 'application/gzip, application/octet-stream' },
        signal,
      });
      if (!resp.ok) {
        throw fail(`Não foi possível baixar o pacote de atualização (HTTP ${resp.status}).`, 502, 'OTA_DOWNLOAD_FAILED');
      }
      const totalHeader = Number(resp.headers?.get?.('content-length') || 0);
      downloadState.totalBytes = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;

      const chunks = [];
      let received = 0;
      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > MAX_OTA_ARCHIVE_BYTES) {
            throw fail('Pacote OTA excedeu o limite seguro de 40 MB.', 413, 'OTA_TOO_LARGE');
          }
          chunks.push(Buffer.from(value));
          downloadState.receivedBytes = received;
          downloadState.percent = downloadState.totalBytes > 0
            ? Math.min(90, Math.round((received * 90) / downloadState.totalBytes))
            : Math.min(85, 10 + Math.round(received / 200_000));
        }
      } else {
        const arrBuf = await resp.arrayBuffer();
        if (arrBuf.byteLength > MAX_OTA_ARCHIVE_BYTES) {
          throw fail('Pacote OTA excedeu o limite seguro de 40 MB.', 413, 'OTA_TOO_LARGE');
        }
        chunks.push(Buffer.from(arrBuf));
        received = arrBuf.byteLength;
        downloadState.receivedBytes = received;
        downloadState.percent = 85;
      }

      const gzBuf = Buffer.concat(chunks);
      const filesMap = extrairTarGzipParaMapa(gzBuf);
      if (!filesMap.has('index.html') || !filesMap.has('src/app.js')) {
        throw fail('Pacote baixado está incompleto (faltam index.html ou src/app.js).', 502, 'OTA_INCOMPLETE');
      }
      if (filesMap.get('index.html').length < 1000 || filesMap.get('src/app.js').length < 1000) {
        throw fail('Pacote baixado contém arquivos corrompidos.', 502, 'OTA_CORRUPT');
      }

      mkdirSync(stagingDir, { recursive: true });
      for (const [relPath, buf] of filesMap.entries()) {
        const target = resolve(join(stagingDir, normalize(relPath)));
        const relCheck = relative(stagingDir, target);
        if (!relCheck || relCheck.startsWith('..')) continue;
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, buf);
      }

      const meta = {
        baseVersion: currentVersion,
        commitSha: commit.sha,
        commitDate: commit.date,
        commitMessage: commit.message,
        appliedAt: new Date().toISOString(),
        filesUpdated: filesMap.size,
      };
      writeFileSync(join(stagingDir, 'ota-meta.json'), JSON.stringify(meta, null, 2), 'utf8');

      rmSync(otaDir, { recursive: true, force: true });
      renameSync(stagingDir, otaDir);
      downloadState = {
        downloading: false,
        kind: 'ota',
        percent: 100,
        receivedBytes: received,
        totalBytes: received,
        savedPath: otaDir,
        fileName: `${commit.shortSha}.tar.gz`,
        error: null,
      };
      return {
        ok: true,
        appliedCommit: commit.shortSha,
        commitSha: commit.sha,
        message: commit.message,
        filesUpdated: filesMap.size,
      };
    } catch (err) {
      try { rmSync(stagingDir, { recursive: true, force: true }); } catch { /* segue */ }
      downloadState = {
        ...downloadState,
        downloading: false,
        error: err?.message || 'Falha ao aplicar atualização.',
      };
      throw err;
    }
  }

  function resetOta() {
    try { rmSync(otaDir, { recursive: true, force: true }); } catch { /* segue */ }
    return { ok: true, otaApplied: false };
  }

  async function downloadBinary() {
    if (downloadState.downloading) {
      throw fail('Já existe um download de atualização em andamento.', 409, 'UPDATE_BUSY');
    }
    downloadState = {
      downloading: true,
      kind: 'binary',
      percent: 0,
      receivedBytes: 0,
      totalBytes: 0,
      savedPath: null,
      fileName: null,
      error: null,
    };
    const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    try {
      const release = await fetchLatestRelease(signal);
      if (!release?.downloadUrl || !release?.assetName) {
        throw fail('Nenhum instalador binário publicado nas Releases do GitHub ainda. Use "Atualizar agora pelo app".', 404, 'NO_RELEASE_BINARY');
      }
      const safeName = release.assetName.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/\.{2,}/g, '.').trim() || `Roquetify-${release.version}.exe`;
      const resp = await fetchComRedirecionamentoSeguro(fetchImpl, release.downloadUrl, repoSlug, {
        method: 'GET',
        headers: { accept: 'application/octet-stream' },
        signal,
      });
      if (!resp.ok) {
        throw fail(`Falha ao baixar o instalador do GitHub (HTTP ${resp.status}).`, 502, 'BINARY_DOWNLOAD_FAILED');
      }
      const total = Number(resp.headers?.get?.('content-length') || release.assetSize || 0);
      downloadState.totalBytes = Number.isFinite(total) && total > 0 ? total : 0;
      downloadState.fileName = safeName;

      const chunks = [];
      let received = 0;
      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > MAX_BINARY_BYTES) {
            throw fail('Instalador excedeu o limite máximo permitido.', 413, 'BINARY_TOO_LARGE');
          }
          chunks.push(Buffer.from(value));
          downloadState.receivedBytes = received;
          downloadState.percent = downloadState.totalBytes > 0
            ? Math.min(99, Math.round((received * 100) / downloadState.totalBytes))
            : 50;
        }
      } else {
        const arrBuf = await resp.arrayBuffer();
        if (arrBuf.byteLength > MAX_BINARY_BYTES) {
          throw fail('Instalador excedeu o limite máximo permitido.', 413, 'BINARY_TOO_LARGE');
        }
        chunks.push(Buffer.from(arrBuf));
        received = arrBuf.byteLength;
        downloadState.receivedBytes = received;
      }

      const binBuf = Buffer.concat(chunks);
      if (binBuf.length < MIN_BINARY_BYTES) {
        throw fail('Arquivo de atualização baixado parece incompleto.', 502, 'BINARY_TOO_SMALL');
      }
      if (/\.exe$/i.test(safeName) && !(binBuf[0] === 0x4d && binBuf[1] === 0x5a)) {
        throw fail('O arquivo .exe baixado não possui assinatura PE válida (MZ).', 502, 'INVALID_EXE_MAGIC');
      }
      if (/\.(zip|apk)$/i.test(safeName) && !(binBuf[0] === 0x50 && binBuf[1] === 0x4b)) {
        throw fail('O arquivo .zip/.apk baixado não possui cabeçalho ZIP válido.', 502, 'INVALID_ZIP_MAGIC');
      }

      mkdirSync(updatesDir, { recursive: true });
      const destPath = resolve(join(updatesDir, safeName));
      const rel = relative(updatesDir, destPath);
      if (!rel || rel.startsWith('..')) {
        throw fail('Nome de arquivo de atualização inválido.', 400, 'INVALID_ASSET_NAME');
      }
      writeFileSync(destPath, binBuf);
      if (String(edition).startsWith('android') && /\.apk$/i.test(safeName)) {
        const androidUpdatesDir = resolve(effectiveDataDir, '..', 'updates');
        mkdirSync(androidUpdatesDir, { recursive: true });
        writeFileSync(join(androidUpdatesDir, 'Roquetify-Update.apk'), binBuf);
      }
      const sha256 = createHash('sha256').update(binBuf).digest('hex');
      writeFileSync(
        join(updatesDir, 'latest-downloaded.json'),
        JSON.stringify({ savedPath: destPath, fileName: safeName, version: release.version, sha256, bytes: binBuf.length }, null, 2),
        'utf8'
      );
      lastDownloadedBinaryPath = destPath;
      downloadState = {
        downloading: false,
        kind: 'binary',
        percent: 100,
        receivedBytes: binBuf.length,
        totalBytes: binBuf.length,
        savedPath: destPath,
        fileName: safeName,
        error: null,
      };
      return { ok: true, savedPath: destPath, fileName: safeName, version: release.version, bytes: binBuf.length, sha256 };
    } catch (err) {
      downloadState = {
        ...downloadState,
        downloading: false,
        error: err?.message || 'Falha ao baixar instalador.',
      };
      throw err;
    }
  }

  function status() {
    const otaMeta = readOtaMeta();
    return {
      ok: true,
      edition,
      currentVersion,
      otaApplied: Boolean(otaMeta),
      activeCommit: otaMeta?.commitSha ? String(otaMeta.commitSha).slice(0, 7) : null,
      ...downloadState,
    };
  }

  function getLastDownloadedBinaryPath() {
    if (lastDownloadedBinaryPath && existsSync(lastDownloadedBinaryPath)) return lastDownloadedBinaryPath;
    try {
      const meta = JSON.parse(readFileSync(join(updatesDir, 'latest-downloaded.json'), 'utf8'));
      if (meta?.savedPath && existsSync(meta.savedPath)) return meta.savedPath;
    } catch { /* sem download previo */ }
    return null;
  }

  return {
    check,
    status,
    applyOta,
    resetOta,
    downloadBinary,
    resolveOtaStaticFile,
    getLastDownloadedBinaryPath,
  };
}
