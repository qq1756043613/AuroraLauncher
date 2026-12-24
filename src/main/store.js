const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(APP_ROOT, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

function genId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function createDefaultData() {
  const catCommonId = 'cat_common';
  const catSysId = 'cat_system';
  const catWebId = 'cat_web';
  const catDevId = 'cat_dev';

  return {
    schemaVersion: 1,
    settings: {
      theme: 'dawn-dark',
      viewMode: 'grid',
      iconSize: 'medium',
      hotkey: 'Ctrl+Space',
      alwaysOnTop: false,
      hideOnBlur: false,
      hideAfterLaunch: false,
      autoStart: false,
      opacity: 98,
      windowBounds: { width: 920, height: 600 }
    },
    categories: [
      { id: catCommonId, name: '常用软件', icon: 'zap', parentId: null, type: 'normal', linkedPath: '' },
      { id: catDevId, name: '开发工具', icon: 'code', parentId: catCommonId, type: 'normal', linkedPath: '' },
      { id: catSysId, name: '系统工具', icon: 'monitor', parentId: null, type: 'normal', linkedPath: '' },
      { id: catWebId, name: '常用网址', icon: 'globe', parentId: null, type: 'normal', linkedPath: '' }
    ],
    items: [
      {
        id: genId('item'),
        categoryId: catSysId,
        name: '任务管理器',
        type: 'app',
        target: 'C:\\Windows\\System32\\Taskmgr.exe',
        args: '',
        remark: 'Task Manager 系统进程监控',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      },
      {
        id: genId('item'),
        categoryId: catSysId,
        name: '计算器',
        type: 'app',
        target: 'C:\\Windows\\System32\\calc.exe',
        args: '',
        remark: 'Calculator 计算',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      },
      {
        id: genId('item'),
        categoryId: catSysId,
        name: '记事本',
        type: 'app',
        target: 'C:\\Windows\\System32\\notepad.exe',
        args: '',
        remark: 'Notepad 文本编辑',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      },
      {
        id: genId('item'),
        categoryId: catSysId,
        name: 'PowerShell',
        type: 'app',
        target: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
        args: '',
        remark: '终端 命令行 Terminal',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      },
      {
        id: genId('item'),
        categoryId: catSysId,
        name: '控制面板',
        type: 'app',
        target: 'C:\\Windows\\System32\\control.exe',
        args: '',
        remark: 'Control Panel 系统设置',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      },
      {
        id: genId('item'),
        categoryId: catSysId,
        name: '资源管理器',
        type: 'app',
        target: 'C:\\Windows\\explorer.exe',
        args: '',
        remark: 'Explorer 文件夹',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      },
      {
        id: genId('item'),
        categoryId: catWebId,
        name: 'GitHub',
        type: 'url',
        target: 'https://github.com',
        args: '',
        remark: '代码托管 开源',
        launchCount: 0,
        lastLaunchedAt: 0,
        createdAt: Date.now()
      }
    ]
  };
}

class Store {
  constructor() {
    this.data = null;
    this.ensureDir();
    this.load();
  }

  ensureDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  load() {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        const defaults = createDefaultData();
        this.data = {
          schemaVersion: 1,
          settings: { ...defaults.settings, ...(parsed.settings || {}) },
          categories: Array.isArray(parsed.categories) && parsed.categories.length > 0
            ? parsed.categories
            : defaults.categories,
          items: Array.isArray(parsed.items) ? parsed.items : []
        };
        return this.data;
      }
    } catch (err) {
      console.error('[Store] Failed to parse store.json, creating fresh defaults:', err.message);
    }
    this.data = createDefaultData();
    this.save();
    return this.data;
  }

  save() {
    this.ensureDir();
    const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  }

  getState() {
    return this.data;
  }

  updateSettings(patch) {
    if (!patch || typeof patch !== 'object') return this.data.settings;
    const allowed = [
      'theme', 'viewMode', 'iconSize', 'hotkey',
      'alwaysOnTop', 'hideOnBlur', 'hideAfterLaunch', 'autoStart',
      'opacity', 'windowBounds'
    ];
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        this.data.settings[key] = patch[key];
      }
    }
    this.save();
    return this.data.settings;
  }

  addCategory({ name, icon = 'folder', parentId = null, type = 'normal', linkedPath = '' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('分类名称不能为空');
    const cat = {
      id: genId('cat'),
      name: cleanName,
      icon: String(icon || (type === 'linked' ? 'link' : 'folder')).slice(0, 16),
      parentId: parentId || null,
      type: type === 'linked' ? 'linked' : 'normal',
      linkedPath: type === 'linked' ? String(linkedPath || '').trim() : ''
    };
    this.data.categories.push(cat);
    this.save();
    return cat;
  }

  updateCategory(id, patch) {
    const cat = this.data.categories.find(c => c.id === id);
    if (!cat) throw new Error('分类不存在');
    if (patch.name !== undefined) {
      const cleanName = String(patch.name).trim();
      if (cleanName) cat.name = cleanName;
    }
    if (patch.icon !== undefined) cat.icon = String(patch.icon).slice(0, 16) || 'folder';
    if (patch.parentId !== undefined && patch.parentId !== id) {
      cat.parentId = patch.parentId || null;
    }
    if (patch.linkedPath !== undefined && cat.type === 'linked') {
      cat.linkedPath = String(patch.linkedPath).trim();
    }
    this.save();
    return cat;
  }

  deleteCategory(id) {
    const toRemove = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const c of this.data.categories) {
        if (c.parentId && toRemove.has(c.parentId) && !toRemove.has(c.id)) {
          toRemove.add(c.id);
          changed = true;
        }
      }
    }
    this.data.categories = this.data.categories.filter(c => !toRemove.has(c.id));
    this.data.items = this.data.items.filter(i => !toRemove.has(i.categoryId));
    if (this.data.categories.length === 0) {
      this.data.categories.push({
        id: 'cat_common',
        name: '常用软件',
        icon: '⚡',
        parentId: null,
        type: 'normal',
        linkedPath: ''
      });
    }
    this.save();
    return this.data;
  }

  addItem({ categoryId, name, type, target, args = '', remark = '' }) {
    const cleanTarget = String(target || '').trim();
    if (!cleanTarget) throw new Error('目标路径或网址不能为空');
    const targetCat = this.data.categories.find(c => c.id === categoryId)
      || this.data.categories.find(c => c.type !== 'linked')
      || this.data.categories[0];

    const cleanName = String(name || '').trim() || path.basename(cleanTarget);
    const item = {
      id: genId('item'),
      categoryId: targetCat.id,
      name: cleanName,
      type: ['app', 'file', 'folder', 'url'].includes(type) ? type : 'file',
      target: cleanTarget,
      args: String(args || ''),
      remark: String(remark || ''),
      launchCount: 0,
      lastLaunchedAt: 0,
      createdAt: Date.now()
    };
    this.data.items.push(item);
    this.save();
    return item;
  }

  updateItem(id, patch) {
    const item = this.data.items.find(i => i.id === id);
    if (!item) throw new Error('项目不存在');
    if (patch.name !== undefined) {
      const cleanName = String(patch.name).trim();
      if (cleanName) item.name = cleanName;
    }
    if (patch.target !== undefined) {
      const cleanTarget = String(patch.target).trim();
      if (cleanTarget) item.target = cleanTarget;
    }
    if (patch.type !== undefined && ['app', 'file', 'folder', 'url'].includes(patch.type)) {
      item.type = patch.type;
    }
    if (patch.categoryId !== undefined) {
      const exists = this.data.categories.some(c => c.id === patch.categoryId && c.type !== 'linked');
      if (exists) item.categoryId = patch.categoryId;
    }
    if (patch.args !== undefined) item.args = String(patch.args);
    if (patch.remark !== undefined) item.remark = String(patch.remark);
    this.save();
    return item;
  }

  deleteItem(id) {
    this.data.items = this.data.items.filter(i => i.id !== id);
    this.save();
    return true;
  }

  recordLaunch(id) {
    const item = this.data.items.find(i => i.id === id);
    if (!item) return null;
    item.launchCount = (item.launchCount || 0) + 1;
    item.lastLaunchedAt = Date.now();
    this.save();
    return item;
  }

  reorderItems(categoryId, orderedIds) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    const catItems = this.data.items.filter(i => i.categoryId === categoryId);
    const otherItems = this.data.items.filter(i => i.categoryId !== categoryId);
    catItems.sort((a, b) => {
      const ia = orderMap.has(a.id) ? orderMap.get(a.id) : 999999;
      const ib = orderMap.has(b.id) ? orderMap.get(b.id) : 999999;
      return ia - ib;
    });
    this.data.items = [...otherItems, ...catItems];
    this.save();
  }

  exportToFile(filePath) {
    fs.writeFileSync(filePath, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  importFromFile(filePath) {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.items)) {
      throw new Error('备份文件格式无效');
    }
    const defaults = createDefaultData();
    this.data = {
      schemaVersion: 1,
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      categories: parsed.categories,
      items: parsed.items
    };
    this.save();
    return this.data;
  }
}

module.exports = { Store, STORE_PATH, DATA_DIR };
