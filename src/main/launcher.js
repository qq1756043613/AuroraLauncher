const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { app, shell } = require('electron');

const iconCache = new Map();

function isSafeHttpUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function classifyPath(filePath) {
  const clean = String(filePath || '').trim();
  if (isSafeHttpUrl(clean)) {
    return { type: 'url', name: new URL(clean).hostname, target: clean };
  }
  let stat = null;
  try {
    stat = fs.statSync(clean);
  } catch {
    return { type: 'file', name: path.basename(clean), target: clean };
  }
  if (stat.isDirectory()) {
    return { type: 'folder', name: path.basename(clean) || clean, target: clean };
  }
  const ext = path.extname(clean).toLowerCase();
  let name = path.basename(clean, ext);
  let target = clean;
  let args = '';
  let type = ['.exe', '.lnk', '.bat', '.cmd', '.msc', '.cpl', '.appref-ms'].includes(ext) ? 'app' : 'file';

  if (ext === '.lnk') {
    try {
      const link = shell.readShortcutLink(clean);
      if (link && link.target && fs.existsSync(link.target)) {
        target = link.target;
        args = link.args || '';
        const targetExt = path.extname(target).toLowerCase();
        if (fs.statSync(target).isDirectory()) {
          type = 'folder';
        } else {
          type = ['.exe', '.bat', '.cmd', '.msc'].includes(targetExt) ? 'app' : 'file';
        }
      }
    } catch {
      // Keep original .lnk path if shortcut cannot be resolved
    }
  }
  return { type, name, target, args };
}

async function getFileIconDataUrl(targetPath) {
  const key = String(targetPath || '').trim();
  if (!key || isSafeHttpUrl(key)) return null;
  if (iconCache.has(key)) return iconCache.get(key);

  if (!fs.existsSync(key)) {
    iconCache.set(key, null);
    return null;
  }
  try {
    // Request 'large' native Windows shell icon for crisp rendering on HiDPI displays
    const nativeImg = await app.getFileIcon(key, { size: 'large' });
    const dataUrl = nativeImg && !nativeImg.isEmpty() ? nativeImg.toDataURL() : null;
    iconCache.set(key, dataUrl);
    return dataUrl;
  } catch {
    iconCache.set(key, null);
    return null;
  }
}

function splitArgs(argsStr) {
  if (!argsStr || !argsStr.trim()) return [];
  const matches = argsStr.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  return matches.map(s => s.replace(/^"(.*)"$/, '$1'));
}

async function launchItem(item, { asAdmin = false } = {}) {
  const target = String(item.target || '').trim();
  if (!target) return { ok: false, error: '目标路径为空' };

  if (item.type === 'url' || isSafeHttpUrl(target)) {
    if (!isSafeHttpUrl(target)) {
      return { ok: false, error: '仅允许打开 http:// 或 https:// 网址' };
    }
    await shell.openExternal(target);
    return { ok: true };
  }

  if (!fs.existsSync(target)) {
    return { ok: false, error: `目标不存在: ${target}` };
  }

  if (asAdmin) {
    // Safe elevation without shell string interpolation: pass path via environment variables
    const argsList = splitArgs(item.args || '');
    const psScript = argsList.length > 0
      ? 'Start-Process -FilePath $env:AURORA_TARGET -ArgumentList ($env:AURORA_ARGS -split "`n") -Verb RunAs'
      : 'Start-Process -FilePath $env:AURORA_TARGET -Verb RunAs';
    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        AURORA_TARGET: target,
        AURORA_ARGS: argsList.join('\n')
      }
    });
    child.unref();
    return { ok: true };
  }

  const argsList = splitArgs(item.args || '');
  const ext = path.extname(target).toLowerCase();
  if (argsList.length > 0 && ['.exe', '.bat', '.cmd'].includes(ext)) {
    const child = spawn(target, argsList, {
      cwd: path.dirname(target),
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return { ok: true };
  }

  const errMsg = await shell.openPath(target);
  if (errMsg) return { ok: false, error: errMsg };
  return { ok: true };
}

function scanLinkedFolder(folderPath) {
  const clean = String(folderPath || '').trim();
  if (!clean || !fs.existsSync(clean)) {
    return { ok: false, error: '关联文件夹不存在', items: [] };
  }
  try {
    const entries = fs.readdirSync(clean, { withFileTypes: true });
    const items = [];
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name.toLowerCase() === 'desktop.ini') continue;
      const fullPath = path.join(clean, ent.name);
      const ext = path.extname(ent.name).toLowerCase();
      const isDir = ent.isDirectory();
      const type = isDir
        ? 'folder'
        : (['.exe', '.lnk', '.bat', '.cmd'].includes(ext) ? 'app' : 'file');
      const displayName = isDir ? ent.name : (ext === '.lnk' || ext === '.exe' ? path.basename(ent.name, ext) : ent.name);
      items.push({
        id: `linked_${Buffer.from(fullPath).toString('base64url').slice(0, 24)}`,
        name: displayName,
        type,
        target: fullPath,
        args: '',
        remark: '关联文件夹同步项',
        isLinked: true,
        launchCount: 0
      });
    }
    items.sort((a, b) => {
      if (a.type === 'folder' && b.type !== 'folder') return -1;
      if (a.type !== 'folder' && b.type === 'folder') return 1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    return { ok: true, items };
  } catch (err) {
    return { ok: false, error: err.message, items: [] };
  }
}

function scanStartMenu() {
  const roots = [
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  ].filter(p => p && fs.existsSync(p));

  const seen = new Set();
  const results = [];

  function walk(dir, depth = 0) {
    if (depth > 4) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.name.toLowerCase().endsWith('.lnk')) {
        const lower = ent.name.toLowerCase();
        if (lower.includes('uninstall') || lower.includes('卸载') || lower.includes('readme') || lower.includes('help')) {
          continue;
        }
        const name = path.basename(ent.name, path.extname(ent.name));
        let target = full;
        let args = '';
        try {
          const link = shell.readShortcutLink(full);
          if (link && link.target && fs.existsSync(link.target)) {
            if (link.target.toLowerCase().endsWith('.exe')) {
              target = link.target;
              args = link.args || '';
            }
          }
        } catch {
          // fallback to .lnk
        }
        const dedupeKey = `${name.toLowerCase()}::${target.toLowerCase()}`;
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          results.push({ name, target, args, type: 'app', sourceLnk: full });
        }
      }
    }
  }

  for (const r of roots) walk(r);
  results.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return results;
}

module.exports = {
  isSafeHttpUrl,
  classifyPath,
  getFileIconDataUrl,
  launchItem,
  scanLinkedFolder,
  scanStartMenu
};
