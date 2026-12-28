/* 双主题系统自测（票 01）：node tests/test_theme.cjs（由 test_core.cjs 接入） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const KEY = 'youjian_theme';
const themeSrc = fs.readFileSync(path.join(ROOT, 'js', 'theme.js'), 'utf8');

function fakeEl() {
  return {
    attrs: {}, style: {}, textContent: '', listeners: {}, __shCount: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); },
    click() { (this.listeners.click || []).forEach(fn => fn()); }
  };
}

function runtime(initial, opts = {}) {
  const disk = new Map(Object.entries(initial || {}));
  const documentElement = fakeEl();
  const meta = fakeEl();
  const btn = fakeEl();
  const text = fakeEl();
  const icon = fakeEl();
  const storage = {
    getItem: k => (disk.has(k) ? disk.get(k) : null),
    setItem: (k, v) => {
      if (opts.failWrite) throw new Error('quota');
      disk.set(k, String(v));
    },
    removeItem: k => disk.delete(k)
  };
  const sandbox = {
    console, JSON, String, Object, Array, Error,
    localStorage: opts.noStorage ? undefined : storage,
    document: {
      readyState: 'complete',
      documentElement,
      querySelector(sel) {
        if (sel === 'meta[name="theme-color"]') return meta;
        if (sel === '#btn-theme') return btn;
        if (sel === '#btn-theme-text') return text;
        if (sel === '#btn-theme-icon' || sel === '#btn-theme .theme-toggle__icon' || sel === '.theme-toggle__icon') return icon;
        return null;
      },
      getElementById(id) { return id === 'btn-theme' ? btn : null; },
      addEventListener() {}
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(themeSrc, context, { filename: 'js/theme.js' });
  return { Theme: sandbox.Theme, disk, documentElement, meta, btn, text, icon, storage };
}

// 1) 默认 dark，且首屏同步 meta 与按钮状态
{
  const r = runtime();
  assert.ok(r.Theme, 'Theme 模块应挂到全局');
  assert.strictEqual(r.Theme.STORAGE_KEY, KEY);
  assert.strictEqual(r.Theme.DEFAULT_THEME, 'dark');
  assert.strictEqual(r.documentElement.getAttribute('data-theme'), 'dark', '无存储时默认深色');
  assert.strictEqual(r.meta.getAttribute('content'), r.Theme.COLORS.dark, 'meta theme-color 同步深色');
  assert.strictEqual(r.text.textContent, '深色', '按钮状态文本为深色');
  assert.strictEqual(r.icon.getAttribute('src'), 'assets/pixel/crescent-moon.png', '深色主题用月牙图标');
  assert.strictEqual(r.btn.getAttribute('aria-pressed'), 'false');
  assert.ok(r.btn.getAttribute('aria-label').includes('深色'), 'aria-label 含当前主题');
}

// 2) 归一化与翻转纯逻辑
{
  const { Theme } = runtime();
  assert.strictEqual(Theme.normalize('light'), 'light');
  assert.strictEqual(Theme.normalize('dark'), 'dark');
  for (const bad of [null, undefined, '', 'auto', 'LIGHT', 'light ', 0, {}]) {
    assert.strictEqual(Theme.normalize(bad), 'dark', '非法主题回落 dark: ' + String(bad));
  }
  assert.strictEqual(Theme.toggle('dark'), 'light');
  assert.strictEqual(Theme.toggle('light'), 'dark');
  assert.strictEqual(Theme.toggle('garbage'), 'light');
}

// 3) localStorage 读写：默认 dark、记住 light、非法值回落、写入异常不崩
{
  const r = runtime();
  assert.strictEqual(r.Theme.read(), 'dark');
  assert.strictEqual(r.Theme.write('light'), 'light');
  assert.strictEqual(r.disk.get(KEY), 'light', '写入 youjian_theme');
  assert.strictEqual(r.Theme.read(), 'light');
  assert.strictEqual(r.Theme.write('nope'), 'dark', '非法值归一为 dark 后写入');
  assert.strictEqual(r.disk.get(KEY), 'dark');

  const bad = runtime({ [KEY]: 'neon' });
  assert.strictEqual(bad.Theme.read(), 'dark', '存储里非法值回落 dark');
  assert.strictEqual(bad.documentElement.getAttribute('data-theme'), 'dark');

  const broken = runtime({}, { failWrite: true });
  assert.doesNotThrow(() => broken.btn.click(), '存储写入失败时切换不抛错');
  assert.strictEqual(broken.documentElement.getAttribute('data-theme'), 'light', '写入失败仍在当前页生效');

  const noStorage = runtime({}, { noStorage: true });
  assert.strictEqual(noStorage.Theme.read(), 'dark', '无 localStorage 时默认 dark');
  assert.doesNotThrow(() => noStorage.btn.click());
  assert.strictEqual(noStorage.documentElement.getAttribute('data-theme'), 'light');
}

// 4) 点击按钮一键来回切换：DOM、meta、aria、状态文本、持久化全部同步
{
  const r = runtime();
  r.btn.click();
  assert.strictEqual(r.documentElement.getAttribute('data-theme'), 'light');
  assert.strictEqual(r.meta.getAttribute('content'), r.Theme.COLORS.light);
  assert.strictEqual(r.text.textContent, '浅色');
  assert.strictEqual(r.btn.getAttribute('aria-pressed'), 'true');
  assert.ok(r.btn.getAttribute('aria-label').includes('浅色'));
  assert.strictEqual(r.icon.getAttribute('src'), 'assets/pixel/theme-light.png', '浅色主题改用日轮图标');
  assert.strictEqual(r.disk.get(KEY), 'light', '切换后写入 localStorage');
  assert.strictEqual(r.documentElement.style.colorScheme, 'light', 'color-scheme 随动');

  r.btn.click();
  assert.strictEqual(r.documentElement.getAttribute('data-theme'), 'dark');
  assert.strictEqual(r.meta.getAttribute('content'), r.Theme.COLORS.dark);
  assert.strictEqual(r.text.textContent, '深色');
  assert.strictEqual(r.btn.getAttribute('aria-pressed'), 'false');
  assert.strictEqual(r.icon.getAttribute('src'), 'assets/pixel/crescent-moon.png', '切回深色恢复月牙图标');
  assert.strictEqual(r.disk.get(KEY), 'dark');
  assert.strictEqual(r.documentElement.style.colorScheme, 'dark');
}

// 5) 重新打开沿用上次选择
{
  const r = runtime({ [KEY]: 'light' });
  assert.strictEqual(r.documentElement.getAttribute('data-theme'), 'light', '启动时沿用浅色');
  assert.strictEqual(r.meta.getAttribute('content'), r.Theme.COLORS.light);
  assert.strictEqual(r.text.textContent, '浅色');
  assert.strictEqual(r.btn.getAttribute('aria-pressed'), 'true');
  assert.strictEqual(r.icon.getAttribute('src'), 'assets/pixel/theme-light.png', '重新打开浅色仍用日轮图标');
}

// 6) 只手动切换：不读取 prefers-color-scheme，也不写进 state 存储
{
  for (const [name, src] of [['js/theme.js', themeSrc], ['index.html', fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')]]) {
    assert.ok(!/prefers-color-scheme/.test(src), name + ' 不跟随系统配色');
  }
  assert.ok(!/tudaka_state_v1/.test(themeSrc), '主题不写入 state');
  const storageSrc = fs.readFileSync(path.join(ROOT, 'js', 'storage.js'), 'utf8');
  assert.ok(!/youjian_theme/.test(storageSrc), 'state 存储不管理主题');
  assert.ok(/version:\s*7\b/.test(storageSrc), 'state 仍为 version 7');
}

// 7) 页面接缝：按钮、aria、meta、首屏内联脚本先于样式表、脚本引用
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(/<html[^>]*\sdata-theme="dark"/.test(html), 'html 默认 data-theme="dark"');
  assert.ok(/<meta name="theme-color"/.test(head), '存在 meta theme-color');
  assert.ok(/id="btn-theme"/.test(html) && /aria-pressed=/.test(html), '顶栏存在主题切换按钮与 aria-pressed');
  const inlineIdx = head.indexOf(KEY);
  assert.ok(inlineIdx > -1, 'head 内联脚本读取 youjian_theme');
  assert.ok(inlineIdx < head.indexOf('<link rel="stylesheet"'), '内联脚本在样式表之前，首屏不闪');
  assert.ok(/setAttribute\('data-theme'/.test(head), '内联脚本先设 data-theme');
  assert.ok(/<script src="js\/theme\.js"><\/script>/.test(html), 'index.html 引入 js/theme.js');

  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("'./js/theme.js'"), 'sw.js 离线清单含 js/theme.js');
  const sync = fs.readFileSync(path.join(ROOT, 'tools', 'sync_android.mjs'), 'utf8');
  assert.ok(sync.includes("'js/theme.js'"), 'sync_android 白名单含 js/theme.js');
}

// 8) CSS 两套 token 对位 + 字面色基线归零
{
  const css = fs.readFileSync(path.join(ROOT, 'css', 'shadcn.css'), 'utf8');
  const darkMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  const lightMatch = css.match(/html\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
  assert.ok(darkMatch, '存在 :root 深色 token 块');
  assert.ok(lightMatch, '存在 html[data-theme="light"] 浅色 token 块');
  const decls = block => {
    const out = {};
    for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
    return out;
  };
  const dark = decls(darkMatch[1]);
  const light = decls(lightMatch[1]);
  const colorish = v => /#|rgba?\(|hsla?\(|gradient\(/.test(v);
  const missing = Object.keys(dark).filter(k => colorish(dark[k]) && !(k in light));
  assert.deepStrictEqual(missing, [], '浅色主题必须覆盖全部含色值的深色 token: ' + missing.join(', '));
  const missingDark = Object.keys(light).filter(k => colorish(light[k]) && !(k in dark));
  assert.deepStrictEqual(missingDark, [], '深色主题必须覆盖全部含色值的浅色 token: ' + missingDark.join(', '));
  const same = Object.keys(dark).filter(k => colorish(dark[k]) && k in light && light[k] === dark[k]);
  assert.deepStrictEqual(same, [], '浅色 token 不应与深色相同: ' + same.join(', '));
  assert.ok(/^#11131a$/i.test(dark['--border-hard'] || ''), '深色 --border-hard 恢复原色 #11131a');
  assert.ok(light['--border-hard'] && light['--border-hard'] !== dark['--border-hard'], '浅色 --border-hard 有对位色');
  const styleCss = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
  assert.ok((styleCss.match(/var\(--border-hard\)/g) || []).length >= 5, 'style.css 硬边框改用 --border-hard');

  const mapJs = fs.readFileSync(path.join(ROOT, 'js', 'map.js'), 'utf8');
  assert.ok(/getComputedStyle\(document\.documentElement\)/.test(mapJs), 'drawRoute 绘制时读取主题 CSS 变量');
  assert.ok(/getPropertyValue\(['"]--route-ink['"]\)/.test(mapJs) && /getPropertyValue\(['"]--route-pulse['"]\)/.test(mapJs), '路线折线使用 --route-ink / --route-pulse');
  assert.ok(!/#0b0e1c|#ffd23f/i.test(mapJs), 'map.js 不再写死路线色值');
  assert.ok(/color-scheme\s*:\s*light/.test(css), '浅色主题设 color-scheme: light');
  assert.ok(/color-scheme\s*:\s*dark/.test(css), '深色主题设 color-scheme: dark');

  const checker = fs.readFileSync(path.join(ROOT, 'tools', 'check_css_tokens.cjs'), 'utf8');
  assert.ok(/'css\/style\.css'\s*:\s*0\b/.test(checker), 'check_css_tokens style.css 基线降为 0');
  assert.ok(/'css\/shadcn\.css'\s*:\s*0\b/.test(checker), 'check_css_tokens shadcn.css 基线为 0');
}

// 9) 羊皮纸浅色调色板语义：米黄纸面 + 墨绿 + 蜡封红
{
  const css = fs.readFileSync(path.join(ROOT, 'css', 'shadcn.css'), 'utf8');
  const light = css.match(/html\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)[1];
  const pick = name => (light.match(new RegExp('--' + name + '\\s*:\\s*([^;]+);')) || [])[1];
  assert.ok(/^#f/i.test(pick('background') || ''), '浅色 --background 为米黄纸面');
  assert.ok(/^#1f6b4f/i.test(pick('primary') || ''), '浅色 --primary 为墨绿');
  assert.ok(/^#a8322a/i.test(pick('accent') || ''), '浅色 --accent 为蜡封红');
}

// 10) 浅色顶栏标题：墨字无文字阴影且对比度 >= 4.5；深色 .title 阴影保留
{
  const css = fs.readFileSync(path.join(ROOT, 'css', 'shadcn.css'), 'utf8');
  const light = css.match(/html\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)[1];
  const pick = name => (light.match(new RegExp('--' + name + '\\s*:\\s*([^;]+);')) || [])[1];
  const hex = s => { const m = /^#([0-9a-f]{6})$/i.exec((s || '').trim()); assert.ok(m, 'token 为 6 位十六进制色: ' + s); return m[1]; };
  const lum = h => { const c = hex(h).match(/../g).map(x => parseInt(x, 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const l1 = Math.max(lum(a), lum(b)), l2 = Math.min(lum(a), lum(b)); return (l1 + 0.05) / (l2 + 0.05); };
  const topbarBg = '#f7edd4';
  const rule = sel => { const m = css.match(new RegExp('html\\[data-theme="light"\\]\\s*\\.topbar\\s*' + sel + '\\s*\\{([^}]*)\\}')); assert.ok(m, '存在浅色 ' + sel + ' 规则'); return m[1]; };
  for (const sel of ['\\.title', '\\.brand-note']) {
    const body = rule(sel);
    const colorName = (body.match(/color\s*:\s*var\(--([\w-]+)\)/) || [])[1];
    assert.ok(colorName, sel + ' 文字色走主题 token');
    assert.ok(/text-shadow\s*:\s*none/.test(body), sel + ' 浅色主题无文字阴影');
    assert.ok(!/text-shadow\s*:\s*\d/.test(body), sel + ' 浅色主题不保留偏移阴影');
    assert.ok(contrast(pick(colorName), topbarBg) >= 4.5, sel + ' 文字对顶栏背景 #f7edd4 对比度 >= 4.5（实际 ' + contrast(pick(colorName), topbarBg).toFixed(2) + '）');
  }
  assert.ok(/\.title\{[^}]*text-shadow:2px 2px 0 var\(--shadow-ink\)/.test(css), '深色 .title 文字阴影保留');
}

console.log('THEME TESTS PASSED: default dark / normalize / storage / toggle / aria / token coverage / no flash');
