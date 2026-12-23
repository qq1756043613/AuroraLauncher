const fs = require('fs');
const http = require('http');
const path = require('path');
const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  globalShortcut,
  dialog,
  shell,
  clipboard,
  nativeImage
} = require('electron');

const { Store, DATA_DIR } = require('./store');
const {
  classifyPath,
  getFileIconDataUrl,
  launchItem,
  scanLinkedFolder,
  scanStartMenu
} = require('./launcher');

let mainWindow = null;
let tray = null;
let store = null;
let controlServer = null;
let isQuitting = false;
let currentHotkey = null;
const SHUTDOWN_PORT = 47821;

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });
}

function createTrayIcon() {
  // Generate a crisp 16x16 PNG data URL icon for Windows tray (no external binary needed)
  const svgPath = path.resolve(__dirname, '..', '..', 'assets', 'icon.svg');
  let img = nativeImage.createFromPath(svgPath);
  if (img.isEmpty()) {
    // Fallback solid minimal icon
    img = nativeImage.createFromDataURL(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVR42mNgGGjACMR/GxgY/jMwMPxHF8PF/yMDXIDoAkwMDAwMzP///2f4//8/A7oYOv7/H5c5jDgN+Y/TgP///+MyB68B////x+sA3AZgG0D4AgYGAF1lH8nF4M9lAAAAAElFTkSuQmCC'
    );
  }
  return img.resize({ width: 16, height: 16 });
}

function registerHotkey(accelerator) {
  if (currentHotkey) {
    try {
      globalShortcut.unregister(currentHotkey);
    } catch { /* ignore */ }
    currentHotkey = null;
  }
  if (!accelerator || !accelerator.trim()) return { ok: true };
  try {
    const ok = globalShortcut.register(accelerator.trim(), () => {
      toggleWindow();
    });
    if (ok) {
      currentHotkey = accelerator.trim();
      return { ok: true, hotkey: currentHotkey };
    }
    return { ok: false, error: `快捷键 ${accelerator} 已被其他程序占用` };
  } catch (err) {
    return { ok: false, error: `无效快捷键: ${err.message}` };
  }
}

function showAndFocusWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('aurora:focus-search');
}

function toggleWindow() {
  if (!mainWindow) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showAndFocusWindow();
  }
}

function createWindow() {
  const settings = store.getState().settings;
  const bounds = settings.windowBounds || { width: 920, height: 600 };

  mainWindow = new BrowserWindow({
    width: Math.max(680, bounds.width || 920),
    height: Math.max(460, bounds.height || 600),
    minWidth: 680,
    minHeight: 460,
    frame: false,
    transparent: false,
    backgroundColor: '#131620',
    show: false,
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    opacity: Math.min(1, Math.max(0.7, (settings.opacity || 98) / 100)),
    title: 'Aurora Launcher',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  // Lock down navigation and popups (thick-client hardening)
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('blur', () => {
    const s = store.getState().settings;
    if (s.hideOnBlur && !s.alwaysOnTop && mainWindow && mainWindow.isVisible()) {
      mainWindow.hide();
    }
  });

  mainWindow.on('resize', () => {
    if (!mainWindow || mainWindow.isMaximized()) return;
    const [width, height] = mainWindow.getSize();
    store.updateSettings({ windowBounds: { width, height } });
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Aurora Launcher (Alt+Space 呼出)');
  const menu = Menu.buildFromTemplate([
    { label: '显示 / 隐藏主界面', click: () => toggleWindow() },
    { label: '打开数据目录', click: () => shell.openPath(DATA_DIR) },
    { type: 'separator' },
    {
      label: '退出 Aurora Launcher',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => toggleWindow());
}

function setupIpc() {
  ipcMain.handle('store:getState', () => store.getState());

  ipcMain.handle('settings:update', (_e, patch) => {
    const prevHotkey = store.getState().settings.hotkey;
    let hotkeyResult = { ok: true };
    if (patch && patch.hotkey !== undefined && patch.hotkey !== prevHotkey) {
      hotkeyResult = registerHotkey(patch.hotkey);
      if (!hotkeyResult.ok) {
        return { ok: false, error: hotkeyResult.error, settings: store.getState().settings };
      }
    }
    const updated = store.updateSettings(patch);
    if (mainWindow) {
      if (patch.alwaysOnTop !== undefined) {
        mainWindow.setAlwaysOnTop(Boolean(updated.alwaysOnTop));
      }
      if (patch.opacity !== undefined) {
        mainWindow.setOpacity(Math.min(1, Math.max(0.7, (updated.opacity || 98) / 100)));
      }
    }
    if (tray) {
      tray.setToolTip(`Aurora Launcher (${updated.hotkey || '无快捷键'} 呼出)`);
    }
    return { ok: true, settings: updated };
  });

  ipcMain.handle('category:add', (_e, payload) => {
    try {
      const cat = store.addCategory(payload);
      return { ok: true, category: cat, state: store.getState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('category:update', (_e, id, patch) => {
    try {
      const cat = store.updateCategory(id, patch);
      return { ok: true, category: cat, state: store.getState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('category:delete', (_e, id) => {
    try {
      const state = store.deleteCategory(id);
      return { ok: true, state };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('item:add', (_e, payload) => {
    try {
      const item = store.addItem(payload);
      return { ok: true, item, state: store.getState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('item:addDropped', (_e, categoryId, paths) => {
    const added = [];
    for (const p of Array.isArray(paths) ? paths : []) {
      if (!p || typeof p !== 'string') continue;
      const meta = classifyPath(p);
      try {
        const item = store.addItem({
          categoryId,
          name: meta.name,
          type: meta.type,
          target: meta.target,
          args: meta.args || ''
        });
        added.push(item);
      } catch { /* skip invalid */ }
    }
    return { ok: true, added, state: store.getState() };
  });

  ipcMain.handle('item:update', (_e, id, patch) => {
    try {
      const item = store.updateItem(id, patch);
      return { ok: true, item, state: store.getState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('item:delete', (_e, id) => {
    store.deleteItem(id);
    return { ok: true, state: store.getState() };
  });

  ipcMain.handle('item:reorder', (_e, categoryId, orderedIds) => {
    store.reorderItems(categoryId, orderedIds);
    return { ok: true, state: store.getState() };
  });

  ipcMain.handle('item:launch', async (_e, item, options) => {
    const res = await launchItem(item, options || {});
    if (res.ok) {
      if (item.id && !String(item.id).startsWith('linked_')) {
        store.recordLaunch(item.id);
      }
      const s = store.getState().settings;
      if (s.hideAfterLaunch && !s.alwaysOnTop && mainWindow) {
        mainWindow.hide();
      }
    }
    return { ...res, state: store.getState() };
  });

  ipcMain.handle('os:showInFolder', (_e, targetPath) => {
    if (targetPath && fs.existsSync(targetPath)) {
      shell.showItemInFolder(targetPath);
      return { ok: true };
    }
    return { ok: false, error: '路径不存在' };
  });

  ipcMain.handle('os:getIcon', async (_e, targetPath) => {
    return await getFileIconDataUrl(targetPath);
  });

  ipcMain.handle('os:scanLinkedFolder', (_e, folderPath) => {
    return scanLinkedFolder(folderPath);
  });

  ipcMain.handle('os:scanStartMenu', () => {
    return { ok: true, apps: scanStartMenu() };
  });

  ipcMain.handle('os:copyText', (_e, text) => {
    clipboard.writeText(String(text || ''));
    return { ok: true };
  });

  ipcMain.handle('dialog:pickFile', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择程序或文件',
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    return { canceled: false, ...classifyPath(res.filePaths[0]) };
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择文件夹',
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const folder = res.filePaths[0];
    return { canceled: false, type: 'folder', name: path.basename(folder) || folder, target: folder };
  });

  ipcMain.handle('backup:export', async () => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出 Aurora Launcher 配置备份',
      defaultPath: `aurora-launcher-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    try {
      store.exportToFile(res.filePath);
      return { ok: true, filePath: res.filePath };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('backup:import', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '导入 Aurora Launcher 配置备份',
      properties: ['openFile'],
      filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    try {
      const state = store.importFromFile(res.filePaths[0]);
      registerHotkey(state.settings.hotkey);
      return { ok: true, state };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.on('win:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('win:toggleMaximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('win:hide', () => mainWindow && mainWindow.hide());
  ipcMain.handle('win:togglePin', () => {
    const cur = Boolean(store.getState().settings.alwaysOnTop);
    const next = !cur;
    store.updateSettings({ alwaysOnTop: next });
    if (mainWindow) mainWindow.setAlwaysOnTop(next);
    return { alwaysOnTop: next };
  });
  ipcMain.on('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
}

function startControlServer() {
  // Loopback-only graceful shutdown endpoint for 更新程序.bat (avoids killing other Electron apps)
  controlServer = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/shutdown') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      isQuitting = true;
      setTimeout(() => app.quit(), 100);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  controlServer.on('error', () => { /* ignore if port busy */ });
  controlServer.listen(SHUTDOWN_PORT, '127.0.0.1');
}

app.whenReady().then(() => {
  store = new Store();
  setupIpc();
  createWindow();
  createTray();
  startControlServer();
  registerHotkey(store.getState().settings.hotkey);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (controlServer) {
    try { controlServer.close(); } catch { /* ignore */ }
  }
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});
