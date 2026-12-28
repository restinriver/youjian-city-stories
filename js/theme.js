/* ========== theme.js · 双主题系统（深色 暗夜魔幻 / 浅色 羊皮纸亮调） ==========
 *  <html data-theme="dark|light"> 切换；选择只存 localStorage 的 youjian_theme，
 *  默认 dark，只看手动切换，不进 state（state 仍 version 7）。
 *  首屏由 index.html <head> 内联脚本先设 data-theme，本模块负责按钮与后续切换。
 * ========================================================================== */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'youjian_theme';
  var DEFAULT_THEME = 'dark';
  var THEMES = ['dark', 'light'];
  var LABELS = { dark: '深色', light: '浅色' };
  var COLORS = { dark: '#0c1124', light: '#f4e8cd' };
  var ICONS = { dark: 'assets/pixel/crescent-moon.png', light: 'assets/pixel/theme-light.png' };

  function normalize(value) {
    return value === 'light' ? 'light' : 'dark';
  }

  function toggle(theme) {
    return normalize(theme) === 'light' ? 'dark' : 'light';
  }

  function storageOf(storage) {
    if (storage) return storage;
    try { return global.localStorage; } catch (_) { return null; }
  }

  function read(storage) {
    var s = storageOf(storage);
    if (!s) return DEFAULT_THEME;
    try { return normalize(s.getItem(STORAGE_KEY)); } catch (_) { return DEFAULT_THEME; }
  }

  function write(theme, storage) {
    var value = normalize(theme);
    var s = storageOf(storage);
    if (s) {
      try { s.setItem(STORAGE_KEY, value); } catch (_) {}
    }
    return value;
  }

  function syncMeta(doc, theme) {
    if (!doc || !doc.querySelector) return;
    var meta = doc.querySelector('meta[name="theme-color"]');
    if (meta && meta.setAttribute) meta.setAttribute('content', COLORS[theme]);
  }

  function syncButton(doc, theme) {
    if (!doc || !doc.querySelector) return;
    var btn = doc.querySelector('#btn-theme');
    if (!btn) return;
    var label = LABELS[theme];
    btn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    btn.setAttribute('aria-label', '切换主题，当前：' + label);
    btn.setAttribute('title', '切换主题，当前：' + label);
    var text = doc.querySelector('#btn-theme-text');
    if (text) text.textContent = label;
    var icon = doc.querySelector('#btn-theme-icon') || doc.querySelector('#btn-theme .theme-toggle__icon') || doc.querySelector('.theme-toggle__icon');
    if (icon && icon.setAttribute) icon.setAttribute('src', ICONS[theme]);
  }

  function apply(theme, doc) {
    var value = normalize(theme);
    var d = doc || global.document;
    if (d && d.documentElement) {
      d.documentElement.setAttribute('data-theme', value);
      try { d.documentElement.style.colorScheme = value; } catch (_) {}
    }
    syncMeta(d, value);
    return value;
  }

  function init(doc) {
    var d = doc || global.document;
    if (!d || !d.documentElement) return DEFAULT_THEME;
    var current = read();
    apply(current, d);
    syncButton(d, current);
    var btn = d.querySelector ? d.querySelector('#btn-theme') : null;
    if (btn && !btn.__yjThemeBound) {
      btn.__yjThemeBound = true;
      btn.addEventListener('click', function () {
        var now = normalize(d.documentElement.getAttribute('data-theme'));
        var next = write(toggle(now));
        apply(next, d);
        syncButton(d, next);
      });
    }
    return current;
  }

  global.Theme = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_THEME: DEFAULT_THEME,
    THEMES: THEMES,
    LABELS: LABELS,
    COLORS: COLORS,
    ICONS: ICONS,
    normalize: normalize,
    toggle: toggle,
    read: read,
    write: write,
    apply: apply,
    init: init,
    syncButton: syncButton
  };

  var doc = global.document;
  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { init(doc); });
    else init(doc);
  }

})(typeof window !== 'undefined' ? window : globalThis);
