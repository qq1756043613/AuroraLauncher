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
  nativeImage,
  screen
} = require('electron');

const { Store, DATA_DIR } = require('./store');
const {
  classifyPath,
  getFileIconDataUrl,
  launchItem,
  scanLinkedFolder,
  scanStartMenu
} = require('./launcher');
const { enrichItemWithPinyin } = require('./pinyin');
const { FocusHelper } = require('./focus');

let mainWindow = null;
let quickWindow = null;
let tray = null;
let store = null;
let focusHelper = null;
let controlServer = null;
let isQuitting = false;
let suppressQuickBlur = false;
let currentHotkey = null;
const APP_ROOT = path.resolve(__dirname, '..', '..');
const IS_AUTOSTART_LAUNCH = process.argv.includes('--autostart');
const SHUTDOWN_PORT = 47821;
const QUICK_WIDTH = 640;
const QUICK_BASE_HEIGHT = 74;
const QUICK_MAX_HEIGHT = 460;

function getAutoStartArgs() {
  const quotedRoot = APP_ROOT.includes(' ') ? `"${APP_ROOT}"` : APP_ROOT;
  return [quotedRoot, '--autostart'];
}

function getSystemAutoStart() {
  if (process.platform !== 'win32') return false;
  try {
    const info = app.getLoginItemSettings({
      path: process.execPath,
      args: getAutoStartArgs()
    });
    if (!info) return false;
    if (Array.isArray(info.launchItems)) {
      const matched = info.launchItems.find(
        item => item && item.name === 'AuroraLauncher' && item.enabled
      );
      if (matched) return true;
    }
    return Boolean(info.openAtLogin);
  } catch {
    return false;
  }
}

function applySystemAutoStart(enabled) {
  if (process.platform !== 'win32') {
    return { ok: false, error: '仅 Windows 支持开机自启' };
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      name: 'AuroraLauncher',
      path: process.execPath,
      args: getAutoStartArgs()
    });
    return { ok: true, autoStart: getSystemAutoStart() };
  } catch (err) {
    return { ok: false, error: `设置开机自启失败: ${err.message}` };
  }
}

function getEnrichedState() {
  const raw = store.getState();
  const catMap = new Map(raw.categories.map(c => [c.id, c]));
  return {
    ...raw,
    settings: {
      ...raw.settings,
      autoStart: getSystemAutoStart()
    },
    items: raw.items.map(item => enrichItemWithPinyin(item, catMap.get(item.categoryId)?.name || ''))
  };
}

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
      toggleQuickSearch();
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

function getQuickWindowPosition() {
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const wa = display.workArea;
  const x = Math.round(wa.x + (wa.width - QUICK_WIDTH) / 2);
  const y = Math.round(wa.y + (wa.height - QUICK_BASE_HEIGHT) / 2);
  return { x, y };
}

function createQuickWindow() {
  quickWindow = new BrowserWindow({
    width: QUICK_WIDTH,
    height: QUICK_BASE_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    hasShadow: false,
    title: 'Aurora Quick Search',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  quickWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  quickWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  quickWindow.loadFile(path.join(__dirname, '..', 'renderer', 'quick.html'));

  quickWindow.on('blur', () => {
    if (suppressQuickBlur) return;
    if (quickWindow && quickWindow.isVisible()) {
      hideQuickSearch({ restoreFocus: false });
    }
  });

  quickWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hideQuickSearch({ restoreFocus: true });
    }
  });
}

async function showQuickSearch() {
  if (!quickWindow) createQuickWindow();
  // Capture previous foreground window (e.g. Antigravity / editor / browser) BEFORE showing popup
  if (focusHelper) {
    await focusHelper.saveForeground();
  }
  const { x, y } = getQuickWindowPosition();
  quickWindow.setBounds({ x, y, width: QUICK_WIDTH, height: QUICK_BASE_HEIGHT });
  quickWindow.show();
  quickWindow.focus();
  quickWindow.webContents.send('aurora:quick-show', {
    theme: store.getState().settings.theme || 'dawn-dark'
  });
}

async function hideQuickSearch({ restoreFocus = false } = {}) {
  if (!quickWindow) return;
  if (restoreFocus && focusHelper) {
    suppressQuickBlur = true;
    try {
      // Restore focus while quickWindow is still foreground so Windows allows SetForegroundWindow
      await focusHelper.restoreForeground();
    } catch { /* ignore */ }
    if (quickWindow.isVisible()) quickWindow.hide();
    setTimeout(() => { suppressQuickBlur = false; }, 120);
  } else {
    if (quickWindow.isVisible()) quickWindow.hide();
    if (focusHelper) focusHelper.clearSaved();
  }
}

async function toggleQuickSearch() {
  if (!quickWindow) {
    await showQuickSearch();
    return;
  }
  if (quickWindow.isVisible()) {
    await hideQuickSearch({ restoreFocus: true });
  } else {
    await showQuickSearch();
  }
}

function collectAllSearchableItems() {
  const state = store.getState();
  const catMap = new Map(state.categories.map(c => [c.id, c]));
  const result = state.items.map(item =>
    enrichItemWithPinyin(item, catMap.get(item.categoryId)?.name || '')
  );

  for (const cat of state.categories) {
    if (cat.type === 'linked' && cat.linkedPath) {
      const scan = scanLinkedFolder(cat.linkedPath);
      if (scan.ok) {
        for (const li of scan.items) {
          result.push(enrichItemWithPinyin({
            ...li,
            categoryId: cat.id
          }, cat.name));
        }
      }
    }
  }
  return result;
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
    if (!IS_AUTOSTART_LAUNCH) {
      mainWindow.show();
      mainWindow.focus();
    }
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

function refreshTrayMenu() {
  if (!tray) return;
  const hk = store.getState().settings.hotkey || 'Ctrl+Space';
  const autoStartEnabled = getSystemAutoStart();
  tray.setToolTip(`Aurora Launcher (${hk} 快速搜索)`);
  const menu = Menu.buildFromTemplate([
    { label: `快速搜索框 (${hk})`, click: () => toggleQuickSearch() },
    { label: '显示 / 隐藏主管理窗口', click: () => toggleWindow() },
    { type: 'separator' },
    {
      label: '开机自动启动（静默托盘）',
      type: 'checkbox',
      checked: autoStartEnabled,
      click: (menuItem) => {
        const res = applySystemAutoStart(menuItem.checked);
        if (res.ok) {
          store.updateSettings({ autoStart: res.autoStart });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('aurora:state-changed', getEnrichedState());
          }
        }
        refreshTrayMenu();
      }
    },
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
}

function createTray() {
  tray = new Tray(createTrayIcon());
  refreshTrayMenu();
  tray.on('click', () => toggleWindow());
}

function setupIpc() {
  ipcMain.handle('store:getState', () => getEnrichedState());

  ipcMain.handle('settings:update', (_e, patch) => {
    const prevHotkey = store.getState().settings.hotkey;
    let hotkeyResult = { ok: true };
    if (patch && patch.hotkey !== undefined && patch.hotkey !== prevHotkey) {
      hotkeyResult = registerHotkey(patch.hotkey);
      if (!hotkeyResult.ok) {
        return { ok: false, error: hotkeyResult.error, settings: store.getState().settings };
      }
    }
    if (patch && patch.autoStart !== undefined) {
      const asRes = applySystemAutoStart(Boolean(patch.autoStart));
      if (!asRes.ok) {
        return { ok: false, error: asRes.error, settings: getEnrichedState().settings };
      }
      patch = { ...patch, autoStart: asRes.autoStart };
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
    refreshTrayMenu();
    return { ok: true, settings: { ...updated, autoStart: getSystemAutoStart() } };
  });

  ipcMain.handle('category:add', (_e, payload) => {
    try {
      const cat = store.addCategory(payload);
      return { ok: true, category: cat, state: getEnrichedState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('category:update', (_e, id, patch) => {
    try {
      const cat = store.updateCategory(id, patch);
      return { ok: true, category: cat, state: getEnrichedState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('category:delete', (_e, id) => {
    try {
      store.deleteCategory(id);
      return { ok: true, state: getEnrichedState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('item:add', (_e, payload) => {
    try {
      const item = store.addItem(payload);
      return { ok: true, item, state: getEnrichedState() };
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
    return { ok: true, added, state: getEnrichedState() };
  });

  ipcMain.handle('item:update', (_e, id, patch) => {
    try {
      const item = store.updateItem(id, patch);
      return { ok: true, item, state: getEnrichedState() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('item:delete', (_e, id) => {
    store.deleteItem(id);
    return { ok: true, state: getEnrichedState() };
  });

  ipcMain.handle('item:reorder', (_e, categoryId, orderedIds) => {
    store.reorderItems(categoryId, orderedIds);
    return { ok: true, state: getEnrichedState() };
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
    return { ...res, state: getEnrichedState() };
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
      return { ok: true, state: getEnrichedState() };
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

  // Quick-search popup IPC
  ipcMain.handle('quick:getAllItems', () => {
    return {
      theme: store.getState().settings.theme || 'dawn-dark',
      items: collectAllSearchableItems()
    };
  });

  ipcMain.on('quick:resize', (_e, height) => {
    if (!quickWindow) return;
    const clamped = Math.max(QUICK_BASE_HEIGHT, Math.min(QUICK_MAX_HEIGHT, Math.round(Number(height) || QUICK_BASE_HEIGHT)));
    const b = quickWindow.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    const maxY = Math.max(wa.y + 12, wa.y + wa.height - clamped - 12);
    const nextY = Math.min(b.y, maxY);
    if (b.height !== clamped || b.y !== nextY) {
      quickWindow.setBounds({ x: b.x, y: nextY, width: QUICK_WIDTH, height: clamped });
    }
  });

  ipcMain.on('quick:hide', () => {
    hideQuickSearch({ restoreFocus: true });
  });

  ipcMain.on('quick:openMain', () => {
    hideQuickSearch({ restoreFocus: false });
    showAndFocusWindow();
  });

  ipcMain.handle('quick:launch', async (_e, item, options) => {
    const res = await launchItem(item, options || {});
    if (res.ok) {
      if (item.id && !String(item.id).startsWith('linked_')) {
        store.recordLaunch(item.id);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('aurora:state-changed', getEnrichedState());
        }
      }
      hideQuickSearch({ restoreFocus: false });
    }
    return res;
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
  focusHelper = new FocusHelper();
  setupIpc();
  createWindow();
  createQuickWindow();
  createTray();
  startControlServer();
  const hkRes = registerHotkey(store.getState().settings.hotkey);
  if (!hkRes.ok) {
    console.error('[Hotkey]', hkRes.error);
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (focusHelper) focusHelper.dispose();
  if (controlServer) {
    try { controlServer.close(); } catch { /* ignore */ }
  }
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});
