(() => {
  const api = window.auroraAPI;
  const COLS = 5;
  const BASE_HEIGHT = 74;

  let allItems = [];
  let matches = [];
  let selectedIndex = 0;
  const iconMemo = new Map();

  const FALLBACK_SVG = {
    app: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
    url: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>'
  };

  const shellEl = document.getElementById('quickShell');
  const inputEl = document.getElementById('quickInput');
  const clearBtn = document.getElementById('clearBtn');
  const openMainBtn = document.getElementById('openMainBtn');
  const resultsWrapEl = document.getElementById('resultsWrap');
  const resultsGridEl = document.getElementById('resultsGrid');
  const selectedDetailEl = document.getElementById('selectedDetail');

  function renderFallback(box, type) {
    const t = FALLBACK_SVG[type] ? type : 'file';
    box.innerHTML = `<div class="q-fallback type-${t}">${FALLBACK_SVG[t]}</div>`;
  }

  async function hydrateIcon(box, item) {
    if (item.type === 'url') {
      renderFallback(box, 'url');
      return;
    }
    if (iconMemo.has(item.target)) {
      const cached = iconMemo.get(item.target);
      if (cached) {
        box.innerHTML = '';
        const img = document.createElement('img');
        img.src = cached;
        img.alt = '';
        box.appendChild(img);
      } else {
        renderFallback(box, item.type);
      }
      return;
    }
    renderFallback(box, item.type);
    const dataUrl = await api.getIcon(item.target);
    iconMemo.set(item.target, dataUrl);
    if (dataUrl && box.isConnected) {
      box.innerHTML = '';
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = '';
      box.appendChild(img);
    }
  }

  function isSubsequence(needle, haystack) {
    if (!needle || !haystack) return false;
    let i = 0;
    for (let j = 0; j < haystack.length && i < needle.length; j++) {
      if (haystack[j] === needle[i]) i++;
    }
    return i === needle.length;
  }

  function scoreItem(item, rawQ) {
    const q = rawQ.replace(/\s+/g, '');
    const name = (item.name || '').toLowerCase();
    const remark = (item.remark || '').toLowerCase();
    const target = (item.target || '').toLowerCase();
    const cat = (item.categoryName || '').toLowerCase();

    const pyFirst = item._pyNameFirst || '';
    const pyFull = item._pyNameFull || '';
    const pyRemarkFirst = item._pyRemarkFirst || '';
    const pyRemarkFull = item._pyRemarkFull || '';
    const pyCatFirst = item._pyCatFirst || '';
    const pyCatFull = item._pyCatFull || '';

    const boost = Math.min(80, item.launchCount || 0);

    if (name === rawQ || name === q) return 1000 + boost;
    if (name.startsWith(rawQ) || name.startsWith(q)) return 720 + boost;
    if (pyFirst && pyFirst.startsWith(q)) return 640 + boost;
    if (pyFull && pyFull.startsWith(q)) return 600 + boost;
    if (name.includes(rawQ) || name.includes(q)) return 460 + boost;
    if (pyFirst && pyFirst.includes(q)) return 390 + boost;
    if (pyFull && pyFull.includes(q)) return 350 + boost;
    if (q.length >= 2 && pyFirst && isSubsequence(q, pyFirst)) return 300 + boost;
    if (remark.includes(rawQ) || (pyRemarkFirst && pyRemarkFirst.includes(q)) || (pyRemarkFull && pyRemarkFull.includes(q))) {
      return 240 + boost;
    }
    if (cat.includes(rawQ) || (pyCatFirst && pyCatFirst.includes(q)) || (pyCatFull && pyCatFull.includes(q))) {
      return 180 + boost;
    }
    if (target.includes(rawQ)) return 120 + boost;
    return 0;
  }

  function syncWindowHeight() {
    requestAnimationFrame(() => {
      if (resultsWrapEl.classList.contains('hidden')) {
        api.quickResize(BASE_HEIGHT);
        return;
      }
      const rect = shellEl.getBoundingClientRect();
      api.quickResize(Math.ceil(rect.height) + 18);
    });
  }

  function updateFooter() {
    const sel = matches[selectedIndex];
    if (!sel) {
      selectedDetailEl.textContent = '未找到匹配项目';
      return;
    }
    const parts = [sel.name];
    if (sel.categoryName) parts.push(sel.categoryName);
    parts.push(sel.target);
    selectedDetailEl.textContent = parts.join('  ·  ');
  }

  function renderResults() {
    const q = inputEl.value.trim().toLowerCase();
    clearBtn.classList.toggle('hidden', !inputEl.value);

    if (!q) {
      matches = [];
      selectedIndex = 0;
      resultsWrapEl.classList.add('hidden');
      resultsGridEl.innerHTML = '';
      syncWindowHeight();
      return;
    }

    matches = allItems
      .map(item => ({ item, score: scoreItem(item, q) }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 30)
      .map(x => x.item);

    if (selectedIndex >= matches.length) selectedIndex = Math.max(0, matches.length - 1);

    resultsWrapEl.classList.remove('hidden');
    resultsGridEl.innerHTML = '';

    if (matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'q-empty';
      empty.textContent = `未找到与 “${inputEl.value.trim()}” 匹配的项目`;
      resultsGridEl.appendChild(empty);
      updateFooter();
      syncWindowHeight();
      return;
    }

    matches.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = `q-card${idx === selectedIndex ? ' selected' : ''}`;
      card.title = `${item.name}\n${item.target}`;

      const iconBox = document.createElement('div');
      iconBox.className = 'q-icon';
      hydrateIcon(iconBox, item);

      const nameEl = document.createElement('div');
      nameEl.className = 'q-name';
      nameEl.textContent = item.name;

      card.appendChild(iconBox);
      card.appendChild(nameEl);

      if (item.categoryName) {
        const catEl = document.createElement('div');
        catEl.className = 'q-cat';
        catEl.textContent = item.categoryName;
        card.appendChild(catEl);
      }

      card.addEventListener('mouseenter', () => {
        if (selectedIndex !== idx) {
          selectedIndex = idx;
          highlightSelected();
        }
      });

      card.addEventListener('click', () => {
        api.quickLaunchItem(item);
      });

      resultsGridEl.appendChild(card);
    });

    updateFooter();
    syncWindowHeight();
  }

  function highlightSelected() {
    const cards = resultsGridEl.querySelectorAll('.q-card');
    cards.forEach((c, idx) => {
      c.classList.toggle('selected', idx === selectedIndex);
      if (idx === selectedIndex) {
        c.scrollIntoView({ block: 'nearest' });
      }
    });
    updateFooter();
  }

  async function refreshData() {
    const payload = await api.getAllSearchableItems();
    if (payload) {
      document.body.dataset.theme = payload.theme || 'dawn-dark';
      allItems = Array.isArray(payload.items) ? payload.items : [];
    }
  }

  inputEl.addEventListener('input', () => {
    selectedIndex = 0;
    renderResults();
  });

  clearBtn.addEventListener('click', () => {
    inputEl.value = '';
    selectedIndex = 0;
    renderResults();
    inputEl.focus();
  });

  openMainBtn.addEventListener('click', () => {
    api.quickOpenMain();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (inputEl.value) {
        inputEl.value = '';
        renderResults();
      } else {
        api.quickHide();
      }
      return;
    }

    if (!matches.length) return;

    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % matches.length;
      highlightSelected();
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      selectedIndex = selectedIndex <= 0 ? matches.length - 1 : selectedIndex - 1;
      highlightSelected();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = Math.min(matches.length - 1, selectedIndex + COLS);
      highlightSelected();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIndex = Math.max(0, selectedIndex - COLS);
      highlightSelected();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const targetItem = matches[selectedIndex];
      if (!targetItem) return;
      if (e.ctrlKey && targetItem.type !== 'url') {
        api.showInFolder(targetItem.target);
        api.quickHide();
      } else {
        api.quickLaunchItem(targetItem, { asAdmin: e.altKey });
      }
    }
  });

  api.onQuickShow(async (opts) => {
    if (opts && opts.theme) {
      document.body.dataset.theme = opts.theme;
    }
    inputEl.value = '';
    selectedIndex = 0;
    resultsWrapEl.classList.add('hidden');
    resultsGridEl.innerHTML = '';
    clearBtn.classList.add('hidden');
    api.quickResize(BASE_HEIGHT);
    inputEl.focus();
    await refreshData();
  });

  refreshData();
})();
