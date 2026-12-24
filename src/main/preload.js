const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Hardened IPC bridge: strict allowlist, zero Node/shell primitives exposed to renderer
contextBridge.exposeInMainWorld('auroraAPI', {
  // State & Settings
  getState: () => ipcRenderer.invoke('store:getState'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

  // Categories
  addCategory: (payload) => ipcRenderer.invoke('category:add', payload),
  updateCategory: (id, patch) => ipcRenderer.invoke('category:update', id, patch),
  deleteCategory: (id) => ipcRenderer.invoke('category:delete', id),

  // Items
  addItem: (payload) => ipcRenderer.invoke('item:add', payload),
  addDroppedFiles: (categoryId, paths) => ipcRenderer.invoke('item:addDropped', categoryId, paths),
  updateItem: (id, patch) => ipcRenderer.invoke('item:update', id, patch),
  deleteItem: (id) => ipcRenderer.invoke('item:delete', id),
  reorderItems: (categoryId, orderedIds) => ipcRenderer.invoke('item:reorder', categoryId, orderedIds),

  // Execution & OS integration
  launchItem: (item, options) => ipcRenderer.invoke('item:launch', item, options),
  showInFolder: (targetPath) => ipcRenderer.invoke('os:showInFolder', targetPath),
  getIcon: (targetPath) => ipcRenderer.invoke('os:getIcon', targetPath),
  pickFile: () => ipcRenderer.invoke('dialog:pickFile'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  scanLinkedFolder: (folderPath) => ipcRenderer.invoke('os:scanLinkedFolder', folderPath),
  scanStartMenu: () => ipcRenderer.invoke('os:scanStartMenu'),
  copyText: (text) => ipcRenderer.invoke('os:copyText', text),

  // Backup / Restore
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),

  // Window controls
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:toggleMaximize'),
  hideWindow: () => ipcRenderer.send('win:hide'),
  togglePin: () => ipcRenderer.invoke('win:togglePin'),
  quitApp: () => ipcRenderer.send('app:quit'),

  // Quick-search popup controls
  quickResize: (height) => ipcRenderer.send('quick:resize', height),
  quickHide: () => ipcRenderer.send('quick:hide'),
  quickOpenMain: () => ipcRenderer.send('quick:openMain'),
  quickLaunchItem: (item, options) => ipcRenderer.invoke('quick:launch', item, options),
  getAllSearchableItems: () => ipcRenderer.invoke('quick:getAllItems'),

  // Electron 32+ safe drag-and-drop file path resolver
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  // Events from main process
  onFocusSearch: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('aurora:focus-search', handler);
    return () => ipcRenderer.removeListener('aurora:focus-search', handler);
  },
  onQuickShow: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('aurora:quick-show', handler);
    return () => ipcRenderer.removeListener('aurora:quick-show', handler);
  },
  onStateChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('aurora:state-changed', handler);
    return () => ipcRenderer.removeListener('aurora:state-changed', handler);
  }
});
