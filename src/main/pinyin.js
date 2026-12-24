const { pinyin } = require('pinyin-pro');

const cache = new Map();

function buildPinyinFields(text) {
  const raw = String(text || '').trim();
  if (!raw) return { full: '', first: '' };
  if (cache.has(raw)) return cache.get(raw);

  let full = '';
  let first = '';
  try {
    // Strip spaces so "网易云音乐" -> full: "wangyiyunyinyue", first: "wyyy"
    // Also keeps ASCII letters/digits intact (e.g. "VS Code 编辑器" -> "vscodebianjiqi" / "vscodebjq")
    full = pinyin(raw, {
      toneType: 'none',
      separator: '',
      nonZh: 'consecutive',
      v: true
    }).toLowerCase().replace(/\s+/g, '');

    first = pinyin(raw, {
      pattern: 'first',
      toneType: 'none',
      separator: '',
      nonZh: 'consecutive',
      v: true
    }).toLowerCase().replace(/\s+/g, '');
  } catch {
    full = raw.toLowerCase();
    first = raw.toLowerCase();
  }

  const entry = { full, first };
  if (cache.size > 4000) cache.clear();
  cache.set(raw, entry);
  return entry;
}

function enrichItemWithPinyin(item, categoryName = '') {
  const namePy = buildPinyinFields(item.name || '');
  const remarkPy = buildPinyinFields(item.remark || '');
  const catPy = buildPinyinFields(categoryName || item.categoryName || '');
  return {
    ...item,
    categoryName: categoryName || item.categoryName || '',
    _pyNameFull: namePy.full,
    _pyNameFirst: namePy.first,
    _pyRemarkFull: remarkPy.full,
    _pyRemarkFirst: remarkPy.first,
    _pyCatFull: catPy.full,
    _pyCatFirst: catPy.first
  };
}

module.exports = { buildPinyinFields, enrichItemWithPinyin };
