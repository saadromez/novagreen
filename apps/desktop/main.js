const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { autoUpdater } = require('electron-updater');

let mainWindow = null;
let serverProc = null;
let blockmapUpdateDownloaded = false;
let blockmapDownloading = false;
let lastUpdateStatus = null;

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'desktop-config.json');
}

function getDeltaCacheDir() {
  return path.join(app.getPath('userData'), 'delta-cache');
}

function getDeltaHashesPath() {
  return path.join(getDeltaCacheDir(), 'hashes.json');
}

function loadDesktopConfig() {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function saveDesktopConfig(cfg) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function loadDeltaHashes() {
  try {
    return JSON.parse(fs.readFileSync(getDeltaHashesPath(), 'utf8'));
  } catch {
    return {};
  }
}

function saveDeltaHashes(hashes) {
  fs.mkdirSync(getDeltaCacheDir(), { recursive: true });
  fs.writeFileSync(getDeltaHashesPath(), JSON.stringify(hashes, null, 2), 'utf8');
}

function sendUpdateStatus(payload) {
  lastUpdateStatus = payload;
  if (payload && payload.stage === 'downloading') blockmapDownloading = true;
  if (payload && (payload.stage === 'ready' || payload.stage === 'error' || payload.stage === 'none')) {
    blockmapDownloading = false;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:update-status', payload);
  }
}

function downloadFileWithShaCheck(urlStr, destPath, expectedSha256) {
  return new Promise((resolve, reject) => {
    const client = urlStr.startsWith('https://') ? https : http;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });

    const req = client.get(urlStr, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return downloadFileWithShaCheck(res.headers.location, destPath, expectedSha256)
          .then(resolve)
          .catch(reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download failed (${res.statusCode})`));
      }

      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (expectedSha256) {
          const actual = crypto.createHash('sha256').update(buf).digest('hex');
          if (actual !== expectedSha256) {
            return reject(new Error(`SHA-256 verification mismatch for ${path.basename(destPath)}`));
          }
        }
        fs.writeFileSync(destPath, buf);
        resolve(buf.byteLength);
      });
    });

    req.on('error', reject);
  });
}

function postJson(urlStr, bodyObj) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const client = u.protocol === 'https:' ? https : http;
    const raw = JSON.stringify(bodyObj);
    const req = client.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(raw),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.write(raw);
    req.end();
  });
}

const GITHUB_OWNER = 'saadromez';
const GITHUB_REPO = 'novagreen';

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function getJsonUrl(urlStr, depth = 0) {
  return new Promise((resolve, reject) => {
    if (depth > 4) return reject(new Error('Too many redirects'));
    const client = urlStr.startsWith('https://') ? https : http;
    const req = client.get(
      urlStr,
      { headers: { 'User-Agent': 'NovaGreenZest-Desktop', Accept: 'application/vnd.github+json' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return getJsonUrl(res.headers.location, depth + 1).then(resolve).catch(reject);
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            const err = new Error(`HTTP ${res.statusCode}`);
            err.statusCode = res.statusCode;
            return reject(err);
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
  });
}

async function fetchLatestGithubRelease() {
  try {
    const rel = await getJsonUrl(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`);
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const exeAsset = assets.find((a) => /\.exe$/i.test(a.name));
    const apkAsset = assets.find((a) => /\.apk$/i.test(a.name));
    const cleanVer = String(rel.tag_name || rel.name || '1.0.0').replace(/^v/i, '').trim();
    return {
      feedStatus: 'connected',
      release: {
        version: cleanVer,
        tagName: rel.tag_name || `v${cleanVer}`,
        name: rel.name || '',
        notes: rel.body || '',
        publishedAt: rel.published_at || '',
        htmlUrl: rel.html_url || `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
        desktopInstaller: exeAsset
          ? { name: exeAsset.name, size: exeAsset.size, downloadUrl: exeAsset.browser_download_url }
          : null,
        androidApk: apkAsset
          ? { name: apkAsset.name, size: apkAsset.size, downloadUrl: apkAsset.browser_download_url }
          : null,
      },
    };
  } catch (err) {
    return {
      feedStatus: err && err.statusCode === 404 ? 'no_releases' : 'offline',
      release: null,
    };
  }
}

function findAvailablePort(startPort = 3456) {
  return new Promise((resolve) => {
    const srv = http.createServer();
    srv.listen(startPort, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', () => {
      resolve(findAvailablePort(startPort + 1));
    });
  });
}

function waitForServer(url, retries = 45) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (left <= 0) reject(new Error('Embedded NovaGreen Desktop server timed out'));
          else setTimeout(() => attempt(left - 1), 250);
        });
    };
    attempt(retries);
  });
}

function resolveStandaloneRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'standalone');
  }
  return path.join(__dirname, 'standalone');
}

async function resolveAppUrl() {
  const cfg = loadDesktopConfig();
  if (cfg.cloudUrl && cfg.cloudUrl.startsWith('http')) {
    return cfg.cloudUrl;
  }

  const devUrl = process.env.NOVAGREEN_DEV_URL || 'http://127.0.0.1:3000';
  if (!app.isPackaged) {
    try {
      await waitForServer(devUrl, 3);
      return devUrl;
    } catch {
      // Fall through to embedded standalone server
    }
  }

  const standaloneRoot = resolveStandaloneRoot();
  const standaloneServer = path.join(standaloneRoot, 'apps', 'web', 'server.js');
  const altStandaloneServer = path.join(standaloneRoot, 'server.js');
  const targetServer = fs.existsSync(standaloneServer) ? standaloneServer : altStandaloneServer;

  if (!fs.existsSync(targetServer)) {
    return null;
  }

  const port = await findAvailablePort(3456);
  const envVars = {
    ...process.env,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    NODE_ENV: 'production',
  };

  const envFile = path.join(path.dirname(targetServer), '.env.local');
  if (fs.existsSync(envFile)) {
    const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const idx = line.indexOf('=');
      if (idx > 0 && !line.trim().startsWith('#')) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (v) envVars[k] = v;
      }
    }
  }

  if (cfg.supabaseUrl && cfg.supabaseUrl.startsWith('https://')) {
    envVars.NEXT_PUBLIC_SUPABASE_URL = cfg.supabaseUrl;
  }

  serverProc = spawn(process.execPath, [targetServer], {
    cwd: path.dirname(targetServer),
    env: { ...envVars, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'ignore',
  });

  const url = `http://127.0.0.1:${port}`;
  await waitForServer(url, 45);
  return url;
}

// Configure differential binary autoUpdater events (HTTP Range blockmap diff)
autoUpdater.on('update-available', (info) => {
  sendUpdateStatus({
    stage: 'available',
    version: info?.version,
    message: `Update v${info?.version || ''} available — downloading...`,
  });
});

autoUpdater.on('download-progress', (p) => {
  sendUpdateStatus({
    stage: 'downloading',
    percent: Math.round(p.percent || 0),
    transferred: p.transferred,
    total: p.total,
    message: `Downloading update: ${Math.round(p.percent || 0)}%`,
  });
});

autoUpdater.on('update-downloaded', (info) => {
  blockmapUpdateDownloaded = true;
  sendUpdateStatus({
    stage: 'ready',
    version: info?.version,
    message: `Update v${info?.version || ''} downloaded and ready to install.`,
  });
});

autoUpdater.on('update-not-available', () => {
  sendUpdateStatus({
    stage: 'none',
    message: 'Application is on the latest version.',
  });
});

autoUpdater.on('error', (err) => {
  const msg = String(err?.message || '');
  const isNoRelease =
    msg.includes('404') ||
    msg.toLowerCase().includes('releases.atom') ||
    msg.toLowerCase().includes('no published version') ||
    msg.toLowerCase().includes('cannot find latest');
  if (isNoRelease) {
    sendUpdateStatus({
      stage: 'none',
      message: 'No newer release published on GitHub yet.',
    });
    return;
  }
  sendUpdateStatus({
    stage: 'error',
    message: 'Unable to check for updates. Please check your internet connection.',
  });
});

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    fullscreen: true,
    frame: false,
    autoHideMenuBar: true,
    title: 'Nova Green Zest (Pvt) Ltd. — Investment & Cultivation Suite',
    icon: path.join(__dirname, 'assets', 'app-icon.ico'),
    backgroundColor: '#082419',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setFullScreen(true);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  Menu.setApplicationMenu(null);

  mainWindow.webContents.on('did-finish-load', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
      mainWindow.webContents.focus();
    }
  });
  mainWindow.on('restore', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
      mainWindow.webContents.focus();
    }
  });
  mainWindow.on('show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
      mainWindow.webContents.focus();
    }
  });
  mainWindow.on('leave-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
      mainWindow.webContents.focus();
    }
  });

  try {
    const targetUrl = await resolveAppUrl();
    if (!targetUrl) {
      dialog.showErrorBox(
        'Application Bundle Missing',
        'Standalone server files were not found. Run npm run build:web and npm run build --workspace=apps/desktop.'
      );
      return;
    }
    await mainWindow.loadURL(targetUrl);
  } catch (err) {
    dialog.showErrorBox('Startup Error', err.message || 'Failed to start Nova Green Zest Desktop');
  }
}

ipcMain.handle('desktop:refocus-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    // Workaround for Electron/Chromium frameless fullscreen Win32 focus lockup after native dialogs
    mainWindow.blur();
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
  return { ok: true };
});

ipcMain.handle('desktop:window-minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  return { ok: true };
});
ipcMain.handle('desktop:window-toggle-maximize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    } else {
      mainWindow.setFullScreen(true);
    }
  }
  return { ok: true, maximized: mainWindow?.isFullScreen() || false };
});
ipcMain.handle('desktop:window-close', () => {
  if (serverProc) {
    try {
      serverProc.kill();
    } catch {}
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  app.quit();
  return { ok: true };
});

ipcMain.handle('desktop:get-config', () => loadDesktopConfig());
ipcMain.handle('desktop:save-cloud-url', (_ev, url) => {
  const cfg = loadDesktopConfig();
  cfg.cloudUrl = url;
  saveDesktopConfig(cfg);
  return { ok: true };
});
ipcMain.handle('desktop:save-supabase-url', (_ev, url) => {
  const cfg = loadDesktopConfig();
  cfg.supabaseUrl = url;
  saveDesktopConfig(cfg);
  if (serverProc) {
    try {
      serverProc.kill();
    } catch {}
  }
  app.relaunch();
  app.exit();
  return { ok: true };
});

// Installed Windows Printers Lookup
ipcMain.handle('desktop:get-printers', async () => {
  if (!mainWindow) return [];
  const list = await mainWindow.webContents.getPrintersAsync();
  return list.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: p.isDefault,
    status: p.status,
  }));
});

// Direct Thermal 80mm / 58mm or A4 Print Job
ipcMain.handle('desktop:print-html', async (_ev, payload) => {
  const { html, printerName, silent = true, paperWidthMm = 80 } = payload || {};
  if (!html) return { ok: false, error: 'Missing print HTML content' };

  const printWin = new BrowserWindow({
    show: false,
    width: paperWidthMm <= 85 ? 360 : 820,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  try {
    await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await new Promise((resolve) => {
      printWin.webContents.print(
        {
          silent: Boolean(silent),
          printBackground: true,
          deviceName: printerName || '',
          margins: { marginType: paperWidthMm <= 85 ? 'none' : 'default' },
        },
        (success, failureReason) => {
          printWin.destroy();
          resolve(success ? { ok: true } : { ok: false, error: failureReason || 'Print cancelled' });
        }
      );
    });
  } catch (err) {
    if (!printWin.isDestroyed()) printWin.destroy();
    return { ok: false, error: err.message || 'Print failed' };
  }
});

ipcMain.handle('desktop:open-external', async (_ev, targetUrl) => {
  if (typeof targetUrl === 'string' && targetUrl.startsWith('http')) {
    await shell.openExternal(targetUrl);
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle('desktop:get-app-version', () => app.getVersion());
ipcMain.handle('desktop:get-update-status', () => lastUpdateStatus);

// GitHub Releases & Differential Blockmap Update Checker (with Optional Delta Feed)
ipcMain.handle('desktop:check-delta-updates', async (_ev, payload) => {
  try {
    const apiOrigin = payload?.apiOrigin || '';
    const knownHashes = loadDeltaHashes();
    const currentVersion = app.getVersion() || '1.0.0';

    const ghResult = await fetchLatestGithubRelease();
    const githubRelease = ghResult.release;
    let feedStatus = ghResult.feedStatus;

    let checkRes = {
      updateAvailable: false,
      latestVersion: currentVersion,
      deltaFiles: [],
      deltaBytes: 0,
      skippedUnchangedCount: 0,
      fullPackageBytes: 0,
    };

    if (apiOrigin) {
      try {
        checkRes = await postJson(`${apiOrigin}/api/updates/check`, {
          platform: 'desktop',
          currentVersion,
          knownHashes,
        });
      } catch {
        // Offline or local-only mode: GitHub check still runs cleanly
      }
    }

    let blockmapAvailable = false;
    if (app.isPackaged) {
      try {
        if (checkRes.feedUrl) {
          autoUpdater.setFeedURL({ provider: 'generic', url: checkRes.feedUrl });
        } else {
          autoUpdater.setFeedURL({
            provider: 'github',
            owner: GITHUB_OWNER,
            repo: GITHUB_REPO,
            releaseType: 'release',
          });
        }
        const result = await autoUpdater.checkForUpdates();
        if (result?.updateInfo?.version && compareSemver(result.updateInfo.version, currentVersion) > 0) {
          blockmapAvailable = true;
          feedStatus = 'connected';
        }
      } catch {
        // Non-fatal: continue with GitHub release summary
      }
    }

    const ghNewer = Boolean(githubRelease && compareSemver(githubRelease.version, currentVersion) > 0);
    return {
      ...checkRes,
      currentVersion,
      feedStatus,
      updateAvailable: Boolean(checkRes.updateAvailable || ghNewer || blockmapAvailable),
      latestVersion: ghNewer ? githubRelease.version : checkRes.latestVersion || currentVersion,
      releaseNotes: ghNewer && githubRelease.notes ? githubRelease.notes : checkRes.releaseNotes,
      source: ghNewer || blockmapAvailable ? 'github' : 'delta',
      githubRelease,
      blockmapAvailable,
    };
  } catch (err) {
    return {
      updateAvailable: false,
      currentVersion: app.getVersion() || '1.0.0',
      feedStatus: 'offline',
      error: err.message || 'Unable to check updates',
    };
  }
});

// Download blockmap diff installer via electron-updater or open fallback installer
ipcMain.handle('desktop:download-delta-update', async (_ev, payload) => {
  try {
    const deltaFiles = payload?.deltaFiles || [];
    const latestVersion = payload?.latestVersion || app.getVersion() || '1.0.0';
    const knownHashes = loadDeltaHashes();

    if (blockmapUpdateDownloaded) {
      sendUpdateStatus({
        stage: 'ready',
        version: latestVersion,
        message: `Update v${latestVersion} is already downloaded and ready to install.`,
      });
      return { ok: true, downloadedBytes: 0, filesApplied: 0 };
    }

    if (blockmapDownloading) {
      return { ok: true, downloadedBytes: 0, filesApplied: 0 };
    }

    if (payload?.blockmapAvailable && app.isPackaged) {
      blockmapDownloading = true;
      await autoUpdater.downloadUpdate();
      return { ok: true, downloadedBytes: 0, filesApplied: 1 };
    }

    let downloadedBytes = 0;
    let totalBytes = deltaFiles.reduce((s, f) => s + (f.size || 0), 0);

    for (let i = 0; i < deltaFiles.length; i++) {
      const f = deltaFiles[i];
      const destPath = path.join(getDeltaCacheDir(), 'patches', latestVersion, f.path);
      const written = await downloadFileWithShaCheck(f.downloadUrl, destPath, f.sha256);
      downloadedBytes += written;
      knownHashes[f.path] = f.sha256;
      sendUpdateStatus({
        stage: 'downloading',
        percent: totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 100,
        transferred: downloadedBytes,
        total: totalBytes,
        message: `Downloaded file ${i + 1}/${deltaFiles.length}: ${f.path}`,
      });
    }

    if (deltaFiles.length > 0) {
      saveDeltaHashes(knownHashes);
      const cfg = loadDesktopConfig();
      cfg.appliedDeltaVersion = latestVersion;
      saveDesktopConfig(cfg);
    }

    if (payload?.installerUrl && typeof payload.installerUrl === 'string' && deltaFiles.length === 0) {
      await shell.openExternal(payload.installerUrl);
      sendUpdateStatus({
        stage: 'available',
        version: latestVersion,
        message: `Opened Windows installer v${latestVersion} in your browser.`,
      });
      return { ok: true, downloadedBytes: 0, filesApplied: 0 };
    }

    sendUpdateStatus({
      stage: 'ready',
      version: latestVersion,
      message: `Update v${latestVersion} prepared (${deltaFiles.length} file(s), ${(downloadedBytes / 1024).toFixed(1)} KB).`,
    });

    return { ok: true, downloadedBytes, filesApplied: deltaFiles.length };
  } catch (err) {
    sendUpdateStatus({ stage: 'error', message: err.message || 'Update download failed' });
    return { ok: false, error: err.message || 'Update download failed' };
  }
});

ipcMain.handle('desktop:apply-and-restart', () => {
  if (serverProc) {
    try {
      serverProc.kill();
    } catch {}
    serverProc = null;
  }
  if (blockmapUpdateDownloaded) {
    autoUpdater.quitAndInstall(true, true);
  } else {
    app.relaunch();
    app.exit();
  }
  return { ok: true };
});

app.whenReady().then(async () => {
  await createWindow();
  if (app.isPackaged) {
    try {
      autoUpdater.setFeedURL({
        provider: 'github',
        owner: GITHUB_OWNER,
        repo: GITHUB_REPO,
        releaseType: 'release',
      });
    } catch {}
    // Auto-check 15s after launch, then every 4 hours (matching lunibee POS pattern)
    setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 15000);
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
  }
});

app.on('window-all-closed', () => {
  if (serverProc) {
    try {
      serverProc.kill();
    } catch {}
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
