const { app, BrowserWindow, Menu, dialog, ipcMain, net, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PREFERRED_PORT = 49700;
const ENABLE_DEVTOOLS = process.argv.includes('--devtools') || process.env.MU_DEVTOOLS === '1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.musav': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

app.setName('MU Online Solo Classic');

// Keep 20 TPS server worker and AFK auto-attack running at full speed when minimized/unfocused
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

const hasSingleLock = app.requestSingleInstanceLock();
if (!hasSingleLock) {
  app.quit();
}

let mainWindow = null;
let httpServer = null;
let localOrigin = null;
let onQuitSaveDone = null;

function getWebDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'web')
    : path.resolve(__dirname, '..', 'web');
}

function getSavesDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'saves');
  }
  const exeDir = path.dirname(app.getPath('exe'));
  if (app.isPackaged && fs.existsSync(path.join(exeDir, 'portable.txt'))) {
    return path.join(exeDir, 'saves');
  }
  return path.join(app.getPath('userData'), 'saves');
}

function normalizeRealm(realm) {
  const num = Number.parseInt(realm, 10);
  if (!Number.isFinite(num) || num < 0 || num > 5) return 0;
  return num;
}

function getRealmSavePath(realm) {
  return path.join(getSavesDir(), `realm_${normalizeRealm(realm)}.musav`);
}

function ensureSavesDir() {
  const dir = getSavesDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function startLocalWebServer() {
  const webDir = path.resolve(getWebDir());

  const requestHandler = async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const rawPath = (req.url || '/').split('?')[0];
      let relPath = decodeURIComponent(rawPath).replace(/^\/+/, '');
      if (!relPath) relPath = 'index.html';

      let targetPath = path.resolve(webDir, relPath);
      if (targetPath !== webDir && !targetPath.startsWith(webDir + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      let stats;
      try {
        stats = await fs.promises.stat(targetPath);
        if (stats.isDirectory()) {
          targetPath = path.join(targetPath, 'index.html');
          stats = await fs.promises.stat(targetPath);
        }
      } catch (_err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const baseHeaders = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache'
      };

      if (req.method === 'HEAD') {
        res.writeHead(200, { ...baseHeaders, 'Content-Length': String(stats.size) });
        res.end();
        return;
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader && stats.size > 0) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
        if (match) {
          let start = match[1] ? Number.parseInt(match[1], 10) : 0;
          let end = match[2] ? Number.parseInt(match[2], 10) : stats.size - 1;
          if (!match[1] && match[2]) {
            const suffixLen = Number.parseInt(match[2], 10);
            start = Math.max(0, stats.size - suffixLen);
            end = stats.size - 1;
          }
          if (start >= 0 && end < stats.size && start <= end) {
            const chunkSize = end - start + 1;
            res.writeHead(206, {
              ...baseHeaders,
              'Content-Length': String(chunkSize),
              'Content-Range': `bytes ${start}-${end}/${stats.size}`
            });
            const stream = fs.createReadStream(targetPath, { start, end, highWaterMark: 256 * 1024 });
            res.on('close', () => stream.destroy());
            stream.on('error', () => res.destroy());
            stream.pipe(res);
            return;
          }
        }
      }

      res.writeHead(200, {
        ...baseHeaders,
        'Content-Length': String(stats.size)
      });
      const stream = fs.createReadStream(targetPath, { highWaterMark: 256 * 1024 });
      res.on('close', () => stream.destroy());
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (err) {
      console.error('[Desktop] Local server error:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    }
  };

  return new Promise((resolve, reject) => {
    const server = http.createServer(requestHandler);

    const onListening = () => {
      const addr = server.address();
      httpServer = server;
      localOrigin = `http://127.0.0.1:${addr.port}`;
      resolve(localOrigin);
    };

    server.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        const fallback = http.createServer(requestHandler);
        fallback.once('error', reject);
        fallback.listen(0, '127.0.0.1', () => {
          const addr = fallback.address();
          httpServer = fallback;
          localOrigin = `http://127.0.0.1:${addr.port}`;
          resolve(localOrigin);
        });
      } else {
        reject(err);
      }
    });

    server.listen(PREFERRED_PORT, '127.0.0.1', onListening);
  });
}

function setupAppMenu() {
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      {
        label: 'View',
        submenu: [
          { role: 'togglefullscreen' }
        ]
      },
      {
        label: 'Window',
        submenu: [
          { role: 'minimize' },
          { role: 'front' }
        ]
      }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }
}

function registerIpcHandlers() {
  ipcMain.handle('mu:get-desktop-info', async () => ({
    isDesktop: true,
    platform: process.platform,
    arch: process.arch,
    version: app.getVersion(),
    savesDir: ensureSavesDir()
  }));

  ipcMain.handle('mu:load-realm-save', async (_event, realm) => {
    ensureSavesDir();
    const savePath = getRealmSavePath(realm);
    const bakPath = savePath + '.bak';

    for (const candidate of [savePath, bakPath]) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const raw = await fs.promises.readFile(candidate, 'utf8');
        if (!raw.trim()) continue;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch (err) {
        console.warn(`[Desktop] Failed to read save ${candidate}:`, err.message);
      }
    }
    return null;
  });

  ipcMain.handle('mu:save-realm-save', async (_event, realm, container) => {
    if (!container || typeof container !== 'object') {
      return { ok: false, error: 'Invalid save container' };
    }
    ensureSavesDir();
    const savePath = getRealmSavePath(realm);
    const tmpPath = savePath + '.tmp';
    const bakPath = savePath + '.bak';

    try {
      const payload = JSON.stringify(container, null, 2);
      await fs.promises.writeFile(tmpPath, payload, 'utf8');
      if (fs.existsSync(savePath)) {
        try {
          await fs.promises.copyFile(savePath, bakPath);
        } catch (_bakErr) {}
      }
      await fs.promises.rename(tmpPath, savePath);
      return { ok: true, path: savePath };
    } catch (err) {
      console.error('[Desktop] Failed to persist save:', err);
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('mu:export-save-dialog', async (_event, realm, container) => {
    if (!container || typeof container !== 'object') {
      return { saved: false, error: 'Invalid save container' };
    }
    const defaultName = `mu_solo_realm_${normalizeRealm(realm)}_save.musav`;
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export MU Online Solo Classic Save',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [
        { name: 'MU Solo Save (*.musav)', extensions: ['musav'] },
        { name: 'JSON (*.json)', extensions: ['json'] }
      ]
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    await fs.promises.writeFile(result.filePath, JSON.stringify(container, null, 2), 'utf8');
    return { saved: true, filePath: result.filePath };
  });

  ipcMain.handle('mu:open-saves-folder', async () => {
    const dir = ensureSavesDir();
    return shell.openPath(dir);
  });

  ipcMain.handle('mu:toggle-fullscreen', async () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('mu:probe-url', async (_event, targetUrl) => {
    if (typeof targetUrl !== 'string' || !/^https?:\/\//i.test(targetUrl)) {
      return { ok: false };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        let resp = await net.fetch(targetUrl, {
          method: 'HEAD',
          redirect: 'follow',
          signal: controller.signal
        });
        if (resp.status === 405 || resp.status === 501) {
          resp = await net.fetch(targetUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: controller.signal
          });
        }
        return { ok: resp.status >= 200 && resp.status < 400, status: resp.status };
      } finally {
        clearTimeout(timer);
      }
    } catch (_err) {
      return { ok: false };
    }
  });
}

function createMainWindow() {
  const iconPath = process.platform === 'win32'
    ? path.join(__dirname, 'build', 'icon.ico')
    : path.join(__dirname, 'build', 'icon.png');

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#08090d',
    title: 'MU Online Solo Classic',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      webgl: true
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  // External links open in the user's default browser instead of inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!localOrigin || !url.startsWith(localOrigin)) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) {
        shell.openExternal(url).catch(() => {});
      }
    }
  });

  win.webContents.on('did-fail-load', (_event, errorCode, _errorDesc, validatedURL, isMainFrame) => {
    if (!isMainFrame && errorCode !== -3 && validatedURL && /^https?:\/\//i.test(validatedURL)) {
      try {
        win.webContents.send('mu:embed-load-failed', validatedURL);
      } catch (_err) {}
    }
  });

  // Preserve MU in-game hotkeys (e.g. Ctrl+W sets potion hotkey)
  // and add F11 fullscreen toggle without accidentally reloading the window.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    if (input.key === 'F11') {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
      return;
    }

    if (ENABLE_DEVTOOLS && (input.key === 'F12' || ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))) {
      event.preventDefault();
      win.webContents.toggleDevTools();
      return;
    }

    if ((input.control || input.meta) && ['r', 'R'].includes(input.key)) {
      event.preventDefault();
    }
  });

  // Graceful Auto-Save on Quit
  let allowClose = false;
  let closeInFlight = false;
  let forceCloseTimer = null;

  const finalizeClose = () => {
    if (forceCloseTimer) {
      clearTimeout(forceCloseTimer);
      forceCloseTimer = null;
    }
    onQuitSaveDone = null;
    allowClose = true;
    closeInFlight = false;
    if (!win.isDestroyed()) {
      win.close();
    }
  };

  onQuitSaveDone = (ok) => {
    console.log(`[Desktop] Quit save handshake completed (ok=${!!ok})`);
    if (closeInFlight) finalizeClose();
  };

  win.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    if (closeInFlight) return;

    closeInFlight = true;
    forceCloseTimer = setTimeout(() => {
      console.warn('[Desktop] Quit save timed out, closing window.');
      finalizeClose();
    }, 4500);

    try {
      win.webContents.send('mu:request-quit-save');
    } catch (_err) {
      finalizeClose();
    }
  });

  win.on('closed', () => {
    if (forceCloseTimer) {
      clearTimeout(forceCloseTimer);
      forceCloseTimer = null;
    }
    onQuitSaveDone = null;
    mainWindow = null;
  });

  win.loadURL(`${localOrigin}/index.html`);

  if (ENABLE_DEVTOOLS) {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow = win;
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

if (hasSingleLock) {
  ipcMain.on('mu:quit-save-done', (_event, ok) => {
    if (typeof onQuitSaveDone === 'function') {
      onQuitSaveDone(ok);
    }
  });

  app.whenReady().then(async () => {
    const dataPack = path.join(getWebDir(), 'shell_login.data');
    if (!fs.existsSync(dataPack) || fs.statSync(dataPack).size < 10 * 1024 * 1024) {
      dialog.showErrorBox(
        'Missing Game Assets',
        'web/shell_login.data (~210 MB) is missing or is still a Git LFS pointer.\n\nPlease download assets first with "git lfs pull" or "node web/fetch-assets.cjs".'
      );
      app.quit();
      return;
    }

    ensureSavesDir();
    setupAppMenu();
    await startLocalWebServer();
    registerIpcHandlers();
    createMainWindow();
  });
}

app.on('will-quit', () => {
  if (httpServer) {
    try { httpServer.close(); } catch (_err) {}
    httpServer = null;
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
