(() => {
  const api = window.auroraAPI;

  let state = { settings: {}, categories: [], items: [] };
  let activeView = 'cat_common'; // 'frequent' | 'all' | categoryId
  let linkedItemsCache = [];
  let searchQuery = '';
  let selectedIndex = -1;
  let draggedItemId = null;
  let scannedApps = [];
  let selectedScanTargets = new Set();
  const iconMemo = new Map();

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
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2400);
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
      iconSpan.textContent = cat.icon || (cat.type === 'linked' ? '🔗' : '📁');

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

      // Drag an item onto a normal category to move it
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
      const q = searchQuery.trim().toLowerCase();
      return state.items.filter(item => {
        const hay = `${item.name} ${item.remark || ''} ${item.target || ''}`.toLowerCase();
        return hay.includes(q);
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

    // Show items in this category + direct child categories if parent has none or show only own
    return state.items.filter(i => i.categoryId === activeView);
  }

  function getFallbackEmoji(type) {
    if (type === 'url') return '🌐';
    if (type === 'folder') return '📂';
    if (type === 'app') return '⚡';
    return '📄';
  }

  async function hydrateIcon(imgBox, item) {
    if (item.type === 'url') {
      imgBox.textContent = '🌐';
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
        imgBox.textContent = getFallbackEmoji(item.type);
      }
      return;
    }
    imgBox.textContent = getFallbackEmoji(item.type);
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
      currentViewTitleEl.textContent = `搜索：“${searchQuery.trim()}”`;
      refreshLinkedBtn.classList.add('hidden');
    } else if (activeView === 'frequent') {
      currentViewTitleEl.textContent = '⭐ 最常使用';
      refreshLinkedBtn.classList.add('hidden');
    } else if (activeView === 'all') {
      currentViewTitleEl.textContent = '🗂️ 全部项目';
      refreshLinkedBtn.classList.add('hidden');
    } else if (cat) {
      currentViewTitleEl.textContent = `${cat.icon || '📁'} ${cat.name}`;
      refreshLinkedBtn.classList.toggle('hidden', cat.type !== 'linked');
    }

    currentViewMetaEl.textContent = cat && cat.type === 'linked' && !searchQuery
      ? `${items.length} 项 · 同步自 ${cat.linkedPath}`
      : `${items.length} 项`;

    itemsContainerEl.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = `
        <div class="empty-emoji">${searchQuery ? '🔎' : '✨'}</div>
        <div class="empty-title">${searchQuery ? '没有匹配的启动项' : '这里还没有项目'}</div>
        <div class="empty-desc">${
          searchQuery
            ? '试试换个关键词，或按 Esc 返回分类'
            : '直接把桌面软件、.exe、文件夹拖到这里，或点击右上角 🧭 扫描开始菜单导入'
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
    showToast(`已启动：${item.name}`);
    renderAll();
  }

  // Context menus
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
      div.textContent = ent.label;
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
      { label: '▶ 打开 / 启动', action: () => triggerLaunch(item) }
    ];
    if (item.type === 'app') {
      entries.push({ label: '🛡️ 以管理员身份运行', action: () => triggerLaunch(item, { asAdmin: true }) });
    }
    if (item.type !== 'url') {
      entries.push({
        label: '📂 打开所在文件夹',
        action: async () => {
          const r = await api.showInFolder(item.target);
          if (!r.ok) showToast(r.error || '无法定位文件');
        }
      });
    }
    entries.push({
      label: '📋 复制路径 / 网址',
      action: async () => {
        await api.copyText(item.target);
        showToast('已复制到剪贴板');
      }
    });
    if (!item.isLinked) {
      entries.push({ type: 'sep' });
      entries.push({ label: '✏️ 编辑项目', action: () => openItemModal(item) });
      entries.push({
        label: '🗑️ 删除项目',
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
      { label: '✏️ 编辑分类', action: () => openCategoryModal(cat) },
      { label: '➕ 在此下新建子分类', action: () => openCategoryModal(null, cat.id) }
    ];
    if (cat.type === 'linked') {
      entries.push({
        label: '📂 打开关联文件夹',
        action: () => api.launchItem({ type: 'folder', target: cat.linkedPath })
      });
    }
    entries.push({ type: 'sep' });
    entries.push({
      label: '🗑️ 删除分类',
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
      opt.textContent = '（无 — 顶级分类）';
      selectEl.appendChild(opt);
    }
    for (const c of state.categories) {
      if (c.id === excludeId) continue;
      if (!includeNone && c.type === 'linked') continue;
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.parentId ? '↳ ' : ''}${c.icon || '📁'} ${c.name}`;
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
    $('catIcon').value = existing ? (existing.icon || '📁') : '📁';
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
    $('setHotkey').value = s.hotkey ?? 'Alt+Space';
    $('setOpacity').value = String(s.opacity || 98);
    $('opacityVal').textContent = `${s.opacity || 98}%`;
    $('setHideAfterLaunch').checked = Boolean(s.hideAfterLaunch);
    $('setHideOnBlur').checked = Boolean(s.hideOnBlur);
    openModal('settingsModal');
  }

  // Event bindings
  document.addEventListener('click', (e) => {
    if (!contextMenuEl.contains(e.target)) closeContextMenu();
    if (e.target.dataset.close) closeModal(e.target.dataset.close);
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

  // Keyboard navigation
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

  // Toolbar toggles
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

  // Titlebar controls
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

  // Item modal form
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

  // Category modal form
  $('catType').addEventListener('change', () => {
    const isLinked = $('catType').value === 'linked';
    $('catLinkedRow').classList.toggle('hidden', !isLinked);
    if (isLinked && $('catIcon').value === '📁') $('catIcon').value = '🔗';
    if (!isLinked && $('catIcon').value === '🔗') $('catIcon').value = '📁';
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
      icon: $('catIcon').value.trim() || '📁',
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

  // Start menu import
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

  // Settings & backup
  $('setOpacity').addEventListener('input', () => {
    $('opacityVal').textContent = `${$('setOpacity').value}%`;
  });

  $('saveSettingsBtn').addEventListener('click', async () => {
    const res = await api.updateSettings({
      theme: $('setTheme').value,
      hotkey: $('setHotkey').value,
      opacity: Number($('setOpacity').value),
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

  // External file Drag & Drop from Windows Explorer
  let dragDepth = 0;
  dropZoneEl.addEventListener('dragenter', (e) => {
    if (draggedItemId) return; // internal card drag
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

  // Main-process focus shortcut event
  api.onFocusSearch(() => {
    searchInputEl.focus();
    searchInputEl.select();
  });

  // Boot
  async function init() {
    state = await api.getState();
    activeView = state.categories[0]?.id || 'all';
    renderAll();
  }

  init();
})();
