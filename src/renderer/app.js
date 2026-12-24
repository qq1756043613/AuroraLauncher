(() => {
  const api = window.auroraAPI;

  let state = { settings: {}, categories: [], items: [] };
  let activeView = 'cat_common';
  let linkedItemsCache = [];
  let searchQuery = '';
  let selectedIndex = -1;
  let draggedItemId = null;
  let scannedApps = [];
  let selectedScanTargets = new Set();
  const iconMemo = new Map();

  // Crisp Lucide-style monochrome SVG icon set
  const SVG_ICONS = {
    folder: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
    zap: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    code: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
    monitor: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    globe: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    terminal: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    music: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    gamepad: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/><rect x="2" y="6" width="20" height="12" rx="2"/></svg>',
    book: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
    sparkles: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>',
    link: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    file: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
    play: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 20 12 6 21 6 3"/></svg>',
    shield: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    copy: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    edit: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
    trash: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
    plus: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
    search: '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>'
  };

  // Map legacy emoji category icons seamlessly to crisp vector icons
  const EMOJI_TO_KEY = {
    '⚡': 'zap', '🛠️': 'code', '🛠': 'code', '🖥️': 'monitor', '🖥': 'monitor',
    '🌐': 'globe', '📁': 'folder', '📂': 'folder', '🔗': 'link', '🎵': 'music', '🎮': 'gamepad'
  };

  function resolveCatIconKey(icon, type) {
    if (icon && SVG_ICONS[icon]) return icon;
    if (icon && EMOJI_TO_KEY[icon]) return EMOJI_TO_KEY[icon];
    return type === 'linked' ? 'link' : 'folder';
  }

  function renderFallbackBadge(box, type) {
    const key = type === 'url' ? 'globe' : type === 'folder' ? 'folder' : type === 'app' ? 'zap' : 'file';
    box.innerHTML = `<div class="fallback-badge type-${type || 'file'}">${SVG_ICONS[key]}</div>`;
  }

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const categoryTreeEl = $('categoryTree');
  const itemsContainerEl = $('itemsContainer');
  const searchInputEl = $('searchInput');
  const clearSearchBtn = $('clearSearchBtn');
  const currentViewTitleEl = $('currentViewTitle');
  const currentViewMetaEl = $('currentViewMeta');
  const refreshLinkedBtn = $('refreshLinkedBtn');
  const contextMenuEl = $('contextMenu');
  const dropZoneEl = $('dropZone');
  const dropOverlayEl = $('dropOverlay');
  const toastEl = $('toast');

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
  }

  function applySettingsToUI() {
    const s = state.settings || {};
    document.body.dataset.theme = s.theme || 'dawn-dark';
    $('hotkeyBadge').textContent = s.hotkey || '无快捷键';
    $('pinBtn').classList.toggle('active', Boolean(s.alwaysOnTop));

    const viewMode = s.viewMode || 'grid';
    const iconSize = s.iconSize || 'medium';
    itemsContainerEl.className = `items-container ${viewMode} size-${iconSize}`;

    document.querySelectorAll('[data-view-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.viewMode === viewMode);
    });
    document.querySelectorAll('[data-icon-size]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.iconSize === iconSize);
    });
  }

  function getActiveCategory() {
    return state.categories.find(c => c.id === activeView) || null;
  }

  function getFallbackNormalCategoryId() {
    const cur = getActiveCategory();
    if (cur && cur.type !== 'linked') return cur.id;
    const firstNormal = state.categories.find(c => c.type !== 'linked');
    return firstNormal ? firstNormal.id : (state.categories[0]?.id || '');
  }

  function renderSidebar() {
    $('countAll').textContent = state.items.length;
    const freqCount = state.items.filter(i => (i.launchCount || 0) > 0).length;
    $('countFrequent').textContent = freqCount;

    document.querySelectorAll('.sidebar-section .nav-item[data-view]').forEach(el => {
      el.classList.toggle('active', !searchQuery && el.dataset.view === activeView);
    });

    const countMap = new Map();
    for (const item of state.items) {
      countMap.set(item.categoryId, (countMap.get(item.categoryId) || 0) + 1);
    }

    const roots = state.categories.filter(c => !c.parentId);
    const childrenByParent = new Map();
    for (const c of state.categories) {
      if (c.parentId) {
        if (!childrenByParent.has(c.parentId)) childrenByParent.set(c.parentId, []);
        childrenByParent.get(c.parentId).push(c);
      }
    }

    categoryTreeEl.innerHTML = '';

    function appendCatNode(cat, isChild = false) {
      const el = document.createElement('div');
      el.className = `nav-item${isChild ? ' child' : ''}${!searchQuery && activeView === cat.id ? ' active' : ''}`;
      el.dataset.catId = cat.id;

      const iconSpan = document.createElement('span');
      iconSpan.className = 'nav-icon';
      iconSpan.innerHTML = SVG_ICONS[resolveCatIconKey(cat.icon, cat.type)];

      const titleSpan = document.createElement('span');
      titleSpan.className = 'nav-title';
      titleSpan.textContent = cat.name;

      el.appendChild(iconSpan);
      el.appendChild(titleSpan);

      if (cat.type === 'linked') {
        const tag = document.createElement('span');
        tag.className = 'nav-linked-tag';
        tag.textContent = '同步';
        el.appendChild(tag);
      } else {
        const cnt = document.createElement('span');
        cnt.className = 'nav-count';
        cnt.textContent = String(countMap.get(cat.id) || 0);
        el.appendChild(cnt);
      }

      el.addEventListener('click', () => selectView(cat.id));
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openCategoryContextMenu(e.clientX, e.clientY, cat);
      });

      if (cat.type !== 'linked') {
        el.addEventListener('dragover', (e) => {
          if (draggedItemId) {
            e.preventDefault();
            el.classList.add('drag-over');
          }
        });
        el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
        el.addEventListener('drop', async (e) => {
          el.classList.remove('drag-over');
          if (!draggedItemId) return;
          e.preventDefault();
          const res = await api.updateItem(draggedItemId, { categoryId: cat.id });
          draggedItemId = null;
          if (res.ok) {
            state = res.state;
            renderAll();
            showToast(`已移动到「${cat.name}」`);
          }
        });
      }

      categoryTreeEl.appendChild(el);

      const children = childrenByParent.get(cat.id) || [];
      for (const child of children) {
        appendCatNode(child, true);
      }
    }

    for (const root of roots) appendCatNode(root, false);
  }

  function getVisibleItems() {
    if (searchQuery.trim()) {
      const rawQ = searchQuery.trim().toLowerCase();
      const q = rawQ.replace(/\s+/g, '');
      return state.items.filter(item => {
        const hay = `${item.name} ${item.remark || ''} ${item.target || ''} ${item.categoryName || ''}`.toLowerCase();
        if (hay.includes(rawQ)) return true;
        const pyHay = `${item._pyNameFirst || ''} ${item._pyNameFull || ''} ${item._pyRemarkFirst || ''} ${item._pyRemarkFull || ''} ${item._pyCatFirst || ''} ${item._pyCatFull || ''}`;
        return pyHay.includes(q);
      });
    }

    if (activeView === 'frequent') {
      return [...state.items]
        .filter(i => (i.launchCount || 0) > 0)
        .sort((a, b) => (b.launchCount - a.launchCount) || (b.lastLaunchedAt - a.lastLaunchedAt));
    }

    if (activeView === 'all') {
      return [...state.items];
    }

    const cat = getActiveCategory();
    if (cat && cat.type === 'linked') {
      return linkedItemsCache;
    }

    return state.items.filter(i => i.categoryId === activeView);
  }

  async function hydrateIcon(imgBox, item) {
    if (item.type === 'url') {
      renderFallbackBadge(imgBox, 'url');
      return;
    }
    if (iconMemo.has(item.target)) {
      const cached = iconMemo.get(item.target);
      if (cached) {
        imgBox.innerHTML = '';
        const img = document.createElement('img');
        img.src = cached;
        img.alt = '';
        imgBox.appendChild(img);
      } else {
        renderFallbackBadge(imgBox, item.type);
      }
      return;
    }
    renderFallbackBadge(imgBox, item.type);
    const dataUrl = await api.getIcon(item.target);
    iconMemo.set(item.target, dataUrl);
    if (dataUrl && imgBox.isConnected) {
      imgBox.innerHTML = '';
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = '';
      imgBox.appendChild(img);
    }
  }

  function renderItems() {
    const items = getVisibleItems();
    const cat = getActiveCategory();

    if (searchQuery.trim()) {
      currentViewTitleEl.textContent = `搜索 “${searchQuery.trim()}”`;
      refreshLinkedBtn.classList.add('hidden');
    } else if (activeView === 'frequent') {
      currentViewTitleEl.textContent = '最常使用';
      refreshLinkedBtn.classList.add('hidden');
    } else if (activeView === 'all') {
      currentViewTitleEl.textContent = '全部项目';
      refreshLinkedBtn.classList.add('hidden');
    } else if (cat) {
      currentViewTitleEl.textContent = cat.name;
      refreshLinkedBtn.classList.toggle('hidden', cat.type !== 'linked');
    }

    currentViewMetaEl.textContent = cat && cat.type === 'linked' && !searchQuery
      ? `${items.length} 项 · ${cat.linkedPath}`
      : `${items.length} 项`;

    itemsContainerEl.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = `
        <div class="empty-icon-wrap">${searchQuery ? SVG_ICONS.search : SVG_ICONS.sparkles}</div>
        <div class="empty-title">${searchQuery ? '没有匹配的启动项' : '这里还没有项目'}</div>
        <div class="empty-desc">${
          searchQuery
            ? '试试输入拼音首字母或按 Esc 返回'
            : '直接拖入桌面软件、文件或文件夹，或点击右上角指南针扫描开始菜单导入'
        }</div>
      `;
      itemsContainerEl.appendChild(empty);
      selectedIndex = -1;
      return;
    }

    if (selectedIndex >= items.length) selectedIndex = items.length - 1;

    const canReorder = !searchQuery && cat && cat.type !== 'linked';

    items.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = `item-card${idx === selectedIndex ? ' selected' : ''}`;
      card.dataset.itemId = item.id;
      card.title = `${item.name}\n${item.target}${item.remark ? '\n备注: ' + item.remark : ''}`;

      const iconBox = document.createElement('div');
      iconBox.className = 'item-icon-box';
      hydrateIcon(iconBox, item);

      const info = document.createElement('div');
      info.className = 'item-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'item-name';
      nameEl.textContent = item.name;

      const subEl = document.createElement('div');
      subEl.className = 'item-sub';
      subEl.textContent = item.remark || item.target;

      info.appendChild(nameEl);
      info.appendChild(subEl);

      card.appendChild(iconBox);
      card.appendChild(info);

      if (item.launchCount > 0) {
        const badge = document.createElement('span');
        badge.className = 'item-badge';
        badge.textContent = String(item.launchCount);
        card.appendChild(badge);
      }

      card.addEventListener('click', () => {
        selectedIndex = idx;
        triggerLaunch(item);
      });

      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openItemContextMenu(e.clientX, e.clientY, item);
      });

      if (!item.isLinked) {
        card.draggable = true;
        card.addEventListener('dragstart', () => {
          draggedItemId = item.id;
          card.classList.add('dragging');
        });
        card.addEventListener('dragend', () => {
          draggedItemId = null;
          card.classList.remove('dragging');
          document.querySelectorAll('.drag-over').forEach(x => x.classList.remove('drag-over'));
        });
        if (canReorder) {
          card.addEventListener('dragover', (e) => {
            if (draggedItemId && draggedItemId !== item.id) {
              e.preventDefault();
              card.classList.add('drag-over');
            }
          });
          card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
          card.addEventListener('drop', async (e) => {
            card.classList.remove('drag-over');
            if (!draggedItemId || draggedItemId === item.id) return;
            e.preventDefault();
            const currentIds = items.map(x => x.id);
            const fromIdx = currentIds.indexOf(draggedItemId);
            const toIdx = currentIds.indexOf(item.id);
            if (fromIdx < 0 || toIdx < 0) return;
            currentIds.splice(fromIdx, 1);
            currentIds.splice(toIdx, 0, draggedItemId);
            const res = await api.reorderItems(cat.id, currentIds);
            if (res.ok) {
              state = res.state;
              renderItems();
            }
          });
        }
      }

      itemsContainerEl.appendChild(card);
    });
  }

  async function refreshLinkedFolderIfNeeded() {
    const cat = getActiveCategory();
    if (!cat || cat.type !== 'linked') return;
    const res = await api.scanLinkedFolder(cat.linkedPath);
    if (res.ok) {
      linkedItemsCache = res.items;
    } else {
      linkedItemsCache = [];
      showToast(`同步失败: ${res.error}`);
    }
  }

  async function selectView(viewId) {
    activeView = viewId;
    selectedIndex = -1;
    if (searchQuery) {
      searchQuery = '';
      searchInputEl.value = '';
      clearSearchBtn.classList.add('hidden');
    }
    await refreshLinkedFolderIfNeeded();
    renderAll();
  }

  function renderAll() {
    applySettingsToUI();
    renderSidebar();
    renderItems();
  }

  async function triggerLaunch(item, options = {}) {
    const res = await api.launchItem(item, options);
    if (!res.ok) {
      showToast(`启动失败: ${res.error || '未知错误'}`);
      return;
    }
    if (res.state) state = res.state;
    showToast(`已启动 ${item.name}`);
    renderAll();
  }

  // Context menus with crisp SVG icons
  function closeContextMenu() {
    contextMenuEl.classList.add('hidden');
  }

  function showContextMenu(x, y, entries) {
    contextMenuEl.innerHTML = '';
    for (const ent of entries) {
      if (ent.type === 'sep') {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        contextMenuEl.appendChild(sep);
        continue;
      }
      const div = document.createElement('div');
      div.className = `ctx-item${ent.danger ? ' danger' : ''}`;
      if (ent.icon && SVG_ICONS[ent.icon]) {
        const ic = document.createElement('span');
        ic.innerHTML = SVG_ICONS[ent.icon];
        div.appendChild(ic);
      }
      const lbl = document.createElement('span');
      lbl.textContent = ent.label;
      div.appendChild(lbl);
      div.addEventListener('click', () => {
        closeContextMenu();
        ent.action();
      });
      contextMenuEl.appendChild(div);
    }
    contextMenuEl.classList.remove('hidden');
    const rect = contextMenuEl.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 8);
    const top = Math.min(y, window.innerHeight - rect.height - 8);
    contextMenuEl.style.left = `${Math.max(6, left)}px`;
    contextMenuEl.style.top = `${Math.max(6, top)}px`;
  }

  function openItemContextMenu(x, y, item) {
    const entries = [
      { icon: 'play', label: '打开 / 启动', action: () => triggerLaunch(item) }
    ];
    if (item.type === 'app') {
      entries.push({ icon: 'shield', label: '以管理员身份运行', action: () => triggerLaunch(item, { asAdmin: true }) });
    }
    if (item.type !== 'url') {
      entries.push({
        icon: 'folder',
        label: '打开所在文件夹',
        action: async () => {
          const r = await api.showInFolder(item.target);
          if (!r.ok) showToast(r.error || '无法定位文件');
        }
      });
    }
    entries.push({
      icon: 'copy',
      label: '复制路径 / 网址',
      action: async () => {
        await api.copyText(item.target);
        showToast('已复制到剪贴板');
      }
    });
    if (!item.isLinked) {
      entries.push({ type: 'sep' });
      entries.push({ icon: 'edit', label: '编辑项目', action: () => openItemModal(item) });
      entries.push({
        icon: 'trash',
        label: '删除项目',
        danger: true,
        action: async () => {
          const res = await api.deleteItem(item.id);
          if (res.ok) {
            state = res.state;
            renderAll();
            showToast(`已删除「${item.name}」`);
          }
        }
      });
    }
    showContextMenu(x, y, entries);
  }

  function openCategoryContextMenu(x, y, cat) {
    const entries = [
      { icon: 'edit', label: '编辑分类', action: () => openCategoryModal(cat) },
      { icon: 'plus', label: '新建子分类', action: () => openCategoryModal(null, cat.id) }
    ];
    if (cat.type === 'linked') {
      entries.push({
        icon: 'folder',
        label: '打开关联文件夹',
        action: () => api.launchItem({ type: 'folder', target: cat.linkedPath })
      });
    }
    entries.push({ type: 'sep' });
    entries.push({
      icon: 'trash',
      label: '删除分类',
      danger: true,
      action: async () => {
        if (!confirm(`确定删除分类「${cat.name}」及其包含的项目吗？`)) return;
        const res = await api.deleteCategory(cat.id);
        if (res.ok) {
          state = res.state;
          if (!state.categories.some(c => c.id === activeView)) {
            activeView = state.categories[0]?.id || 'all';
          }
          renderAll();
          showToast(`已删除分类「${cat.name}」`);
        }
      }
    });
    showContextMenu(x, y, entries);
  }

  // Modals
  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModal(id) { $(id).classList.add('hidden'); }

  function populateCategorySelect(selectEl, selectedId, includeNone = false, excludeId = null) {
    selectEl.innerHTML = '';
    if (includeNone) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '无（顶级分类）';
      selectEl.appendChild(opt);
    }
    for (const c of state.categories) {
      if (c.id === excludeId) continue;
      if (!includeNone && c.type === 'linked') continue;
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.parentId ? '└ ' : ''}${c.name}`;
      if (c.id === selectedId) opt.selected = true;
      selectEl.appendChild(opt);
    }
  }

  function openItemModal(existing = null) {
    $('itemModalTitle').textContent = existing ? '编辑启动项' : '添加启动项';
    $('itemId').value = existing ? existing.id : '';
    $('itemType').value = existing ? existing.type : 'app';
    $('itemTarget').value = existing ? existing.target : '';
    $('itemName').value = existing ? existing.name : '';
    $('itemArgs').value = existing ? (existing.args || '') : '';
    $('itemRemark').value = existing ? (existing.remark || '') : '';
    populateCategorySelect($('itemCategory'), existing ? existing.categoryId : getFallbackNormalCategoryId());
    openModal('itemModal');
    $('itemTarget').focus();
  }

  function openCategoryModal(existing = null, defaultParentId = '') {
    $('categoryModalTitle').textContent = existing ? '编辑分类' : '新建分类';
    $('catId').value = existing ? existing.id : '';
    $('catType').value = existing ? existing.type : 'normal';
    $('catType').disabled = Boolean(existing);
    $('catName').value = existing ? existing.name : '';
    $('catIcon').value = existing ? resolveCatIconKey(existing.icon, existing.type) : 'folder';
    $('catLinkedPath').value = existing ? (existing.linkedPath || '') : '';
    populateCategorySelect($('catParent'), existing ? (existing.parentId || '') : defaultParentId, true, existing?.id);
    $('catLinkedRow').classList.toggle('hidden', $('catType').value !== 'linked');
    openModal('categoryModal');
    $('catName').focus();
  }

  async function openStartMenuModal() {
    populateCategorySelect($('scanTargetCategory'), getFallbackNormalCategoryId());
    $('scanFilterInput').value = '';
    selectedScanTargets.clear();
    $('scanList').innerHTML = '<div class="muted" style="padding:16px;text-align:center;">正在扫描 Windows 开始菜单…</div>';
    openModal('startMenuModal');
    const res = await api.scanStartMenu();
    scannedApps = res.ok ? res.apps : [];
    renderScanList();
  }

  function renderScanList() {
    const q = $('scanFilterInput').value.trim().toLowerCase();
    const filtered = scannedApps.filter(a => !q || a.name.toLowerCase().includes(q) || a.target.toLowerCase().includes(q));
    const listEl = $('scanList');
    listEl.innerHTML = '';
    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="muted" style="padding:16px;text-align:center;">没有找到匹配的应用</div>';
      return;
    }
    for (const app of filtered) {
      const row = document.createElement('label');
      row.className = 'scan-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selectedScanTargets.has(app.target);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedScanTargets.add(app.target);
        else selectedScanTargets.delete(app.target);
        $('scanSelectedInfo').textContent = `已选 ${selectedScanTargets.size} 项`;
      });

      const textWrap = document.createElement('div');
      textWrap.style.minWidth = '0';
      textWrap.style.flex = '1';
      const n = document.createElement('div');
      n.className = 'scan-row-name';
      n.textContent = app.name;
      const p = document.createElement('div');
      p.className = 'scan-row-path';
      p.textContent = app.target;
      textWrap.appendChild(n);
      textWrap.appendChild(p);

      row.appendChild(cb);
      row.appendChild(textWrap);
      listEl.appendChild(row);
    }
    $('scanSelectedInfo').textContent = `已选 ${selectedScanTargets.size} 项`;
  }

  function openSettingsModal() {
    const s = state.settings;
    $('setTheme').value = s.theme || 'dawn-dark';
    $('setHotkey').value = s.hotkey ?? 'Ctrl+Space';
    $('setOpacity').value = String(s.opacity || 98);
    $('opacityVal').textContent = `${s.opacity || 98}%`;
    $('setAutoStart').checked = Boolean(s.autoStart);
    $('setHideAfterLaunch').checked = Boolean(s.hideAfterLaunch);
    $('setHideOnBlur').checked = Boolean(s.hideOnBlur);
    openModal('settingsModal');
  }

  // Event bindings
  document.addEventListener('click', (e) => {
    if (!contextMenuEl.contains(e.target)) closeContextMenu();
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) closeModal(closeBtn.dataset.close);
    if (e.target.classList.contains('modal-backdrop')) e.target.classList.add('hidden');
  });

  document.querySelectorAll('.sidebar-section .nav-item[data-view]').forEach(el => {
    el.addEventListener('click', () => selectView(el.dataset.view));
  });

  searchInputEl.addEventListener('input', () => {
    searchQuery = searchInputEl.value;
    selectedIndex = searchQuery.trim() ? 0 : -1;
    clearSearchBtn.classList.toggle('hidden', !searchQuery);
    renderSidebar();
    renderItems();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchQuery = '';
    searchInputEl.value = '';
    selectedIndex = -1;
    clearSearchBtn.classList.add('hidden');
    renderSidebar();
    renderItems();
    searchInputEl.focus();
  });

  document.addEventListener('keydown', (e) => {
    const anyModalOpen = Array.from(document.querySelectorAll('.modal-backdrop')).some(m => !m.classList.contains('hidden'));
    if (anyModalOpen) {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.add('hidden'));
      }
      return;
    }

    if (e.key === 'Escape') {
      if (searchQuery) {
        clearSearchBtn.click();
      } else {
        api.hideWindow();
      }
      return;
    }

    const items = getVisibleItems();
    if (!items.length) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % items.length;
      renderItems();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      selectedIndex = selectedIndex <= 0 ? items.length - 1 : selectedIndex - 1;
      renderItems();
    } else if (e.key === 'Enter' && selectedIndex >= 0 && items[selectedIndex]) {
      e.preventDefault();
      triggerLaunch(items[selectedIndex]);
    }
  });

  document.querySelectorAll('[data-view-mode]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const res = await api.updateSettings({ viewMode: btn.dataset.viewMode });
      if (res.ok) { state.settings = res.settings; applySettingsToUI(); }
    });
  });

  document.querySelectorAll('[data-icon-size]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const res = await api.updateSettings({ iconSize: btn.dataset.iconSize });
      if (res.ok) { state.settings = res.settings; applySettingsToUI(); }
    });
  });

  refreshLinkedBtn.addEventListener('click', async () => {
    await refreshLinkedFolderIfNeeded();
    renderItems();
    showToast('已刷新关联文件夹');
  });

  $('minBtn').addEventListener('click', () => api.minimize());
  $('maxBtn').addEventListener('click', () => api.toggleMaximize());
  $('closeBtn').addEventListener('click', () => api.hideWindow());
  $('pinBtn').addEventListener('click', async () => {
    const res = await api.togglePin();
    state.settings.alwaysOnTop = res.alwaysOnTop;
    applySettingsToUI();
    showToast(res.alwaysOnTop ? '已开启窗口置顶' : '已取消窗口置顶');
  });
  $('scanStartMenuBtn').addEventListener('click', openStartMenuModal);
  $('settingsBtn').addEventListener('click', openSettingsModal);
  $('addCategoryBtn').addEventListener('click', () => openCategoryModal(null));
  $('quickAddItemBtn').addEventListener('click', () => openItemModal(null));

  $('pickFileBtn').addEventListener('click', async () => {
    const res = await api.pickFile();
    if (!res.canceled) {
      $('itemTarget').value = res.target;
      $('itemType').value = res.type;
      if (!$('itemName').value.trim()) $('itemName').value = res.name;
      if (res.args) $('itemArgs').value = res.args;
    }
  });

  $('pickFolderBtn').addEventListener('click', async () => {
    const res = await api.pickFolder();
    if (!res.canceled) {
      $('itemTarget').value = res.target;
      $('itemType').value = 'folder';
      if (!$('itemName').value.trim()) $('itemName').value = res.name;
    }
  });

  $('itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('itemId').value;
    const payload = {
      type: $('itemType').value,
      target: $('itemTarget').value.trim(),
      name: $('itemName').value.trim(),
      categoryId: $('itemCategory').value,
      args: $('itemArgs').value.trim(),
      remark: $('itemRemark').value.trim()
    };
    const res = id ? await api.updateItem(id, payload) : await api.addItem(payload);
    if (!res.ok) {
      showToast(res.error || '保存失败');
      return;
    }
    state = res.state;
    closeModal('itemModal');
    renderAll();
    showToast(id ? '已更新启动项' : '已添加启动项');
  });

  $('catType').addEventListener('change', () => {
    const isLinked = $('catType').value === 'linked';
    $('catLinkedRow').classList.toggle('hidden', !isLinked);
    if (isLinked && $('catIcon').value === 'folder') $('catIcon').value = 'link';
    if (!isLinked && $('catIcon').value === 'link') $('catIcon').value = 'folder';
  });

  $('pickLinkedFolderBtn').addEventListener('click', async () => {
    const res = await api.pickFolder();
    if (!res.canceled) {
      $('catLinkedPath').value = res.target;
      if (!$('catName').value.trim()) $('catName').value = res.name;
    }
  });

  $('categoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('catId').value;
    const type = $('catType').value;
    const payload = {
      name: $('catName').value.trim(),
      icon: $('catIcon').value || 'folder',
      parentId: $('catParent').value || null,
      type,
      linkedPath: $('catLinkedPath').value.trim()
    };
    if (type === 'linked' && !payload.linkedPath) {
      showToast('请选择要关联的本地文件夹');
      return;
    }
    const res = id ? await api.updateCategory(id, payload) : await api.addCategory(payload);
    if (!res.ok) {
      showToast(res.error || '保存失败');
      return;
    }
    state = res.state;
    closeModal('categoryModal');
    if (!id && res.category) {
      await selectView(res.category.id);
    } else {
      await refreshLinkedFolderIfNeeded();
      renderAll();
    }
    showToast(id ? '已更新分类' : '已新建分类');
  });

  $('scanFilterInput').addEventListener('input', renderScanList);
  $('importSelectedAppsBtn').addEventListener('click', async () => {
    if (selectedScanTargets.size === 0) {
      showToast('请先勾选至少一个应用');
      return;
    }
    const catId = $('scanTargetCategory').value;
    const toImport = scannedApps.filter(a => selectedScanTargets.has(a.target));
    let added = 0;
    for (const app of toImport) {
      const res = await api.addItem({
        categoryId: catId,
        name: app.name,
        type: 'app',
        target: app.target,
        args: app.args || ''
      });
      if (res.ok) {
        state = res.state;
        added++;
      }
    }
    closeModal('startMenuModal');
    await selectView(catId);
    showToast(`成功导入 ${added} 个应用`);
  });

  $('setOpacity').addEventListener('input', () => {
    $('opacityVal').textContent = `${$('setOpacity').value}%`;
  });

  $('saveSettingsBtn').addEventListener('click', async () => {
    const res = await api.updateSettings({
      theme: $('setTheme').value,
      hotkey: $('setHotkey').value,
      opacity: Number($('setOpacity').value),
      autoStart: $('setAutoStart').checked,
      hideAfterLaunch: $('setHideAfterLaunch').checked,
      hideOnBlur: $('setHideOnBlur').checked
    });
    if (!res.ok) {
      showToast(res.error || '设置更新失败');
      return;
    }
    state.settings = res.settings;
    applySettingsToUI();
    closeModal('settingsModal');
    showToast('设置已保存');
  });

  $('exportBackupBtn').addEventListener('click', async () => {
    const res = await api.exportBackup();
    if (res.canceled) return;
    showToast(res.ok ? '配置备份已导出' : `导出失败: ${res.error}`);
  });

  $('importBackupBtn').addEventListener('click', async () => {
    const res = await api.importBackup();
    if (res.canceled) return;
    if (res.ok) {
      state = res.state;
      activeView = state.categories[0]?.id || 'all';
      renderAll();
      closeModal('settingsModal');
      showToast('已从备份恢复配置');
    } else {
      showToast(`恢复失败: ${res.error}`);
    }
  });

  $('quitAppBtn').addEventListener('click', () => api.quitApp());

  let dragDepth = 0;
  dropZoneEl.addEventListener('dragenter', (e) => {
    if (draggedItemId) return;
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      dragDepth++;
      dropOverlayEl.classList.remove('hidden');
    }
  });

  dropZoneEl.addEventListener('dragover', (e) => {
    if (draggedItemId) return;
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
    }
  });

  dropZoneEl.addEventListener('dragleave', () => {
    if (draggedItemId) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlayEl.classList.add('hidden');
  });

  dropZoneEl.addEventListener('drop', async (e) => {
    if (draggedItemId) return;
    e.preventDefault();
    dragDepth = 0;
    dropOverlayEl.classList.add('hidden');

    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    const paths = files.map(f => api.getPathForFile(f)).filter(Boolean);
    if (!paths.length) {
      showToast('无法读取拖入文件路径');
      return;
    }
    const targetCatId = getFallbackNormalCategoryId();
    const res = await api.addDroppedFiles(targetCatId, paths);
    if (res.ok) {
      state = res.state;
      activeView = targetCatId;
      renderAll();
      showToast(`已添加 ${res.added.length} 个项目`);
    }
  });

  api.onFocusSearch(() => {
    searchInputEl.focus();
    searchInputEl.select();
  });

  api.onStateChanged((nextState) => {
    if (nextState) {
      state = nextState;
      renderAll();
    }
  });

  async function init() {
    state = await api.getState();
    activeView = state.categories[0]?.id || 'all';
    renderAll();
  }

  init();
})();
