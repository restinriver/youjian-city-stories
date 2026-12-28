/* 票 02 素材与像素图标自测：node tests/test_assets.cjs（由 test_core.cjs 接入） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const EMOJI = /\p{Extended_Pictographic}/u;
const SYMBOL = /\p{So}/u;
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// 1) UI 源码不再出现 emoji 字符（注释也算）
const UI_SOURCES = [
  'index.html', 'sw.js',
  'js/pixel-icons.js', 'js/app.js', 'js/rewards.js', 'js/storage.js', 'js/community.js',
  'js/map.js', 'js/art.js', 'js/theme.js', 'js/point-editor.js', 'js/background.js',
  'js/geo.js', 'js/poi.js', 'js/media.js', 'js/cloud.js', 'js/ui-motion.js'
];
for (const rel of UI_SOURCES) {
  const lines = read(rel).split('\n');
  lines.forEach((line, i) => {
    assert.ok(!EMOJI.test(line), rel + ':' + (i + 1) + ' 不应再含 emoji 字符：' + line.trim().slice(0, 80));
    assert.ok(!SYMBOL.test(line), rel + ':' + (i + 1) + ' 不应再含未像素化的符号字形：' + line.trim().slice(0, 80));
  });
}

// 2) PixelIcons 映射表：每个 key 都有 16×16 透明底 PNG、可读标签，且列入 sw.js 离线清单与素材清单
const sandbox = {};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInNewContext(read('js/pixel-icons.js'), sandbox, { filename: 'js/pixel-icons.js' });
const PI = sandbox.PixelIcons;
assert.ok(PI && Array.isArray(PI.keys) && PI.keys.length >= 50, 'PixelIcons 暴露统一映射表');
const sw = read('sw.js');
const doc = read('docs/素材清单.md');
for (const key of PI.keys) {
  const info = PI.ICONS[key];
  assert.ok(info && typeof info.label === 'string' && info.label.length > 0, key + ' 有可读中文名');
  assert.ok(/^assets\/pixel\/[A-Za-z0-9_./-]+\.png$/.test(info.src), key + ' 指向像素 PNG：' + info.src);
  const file = path.join(ROOT, info.src);
  assert.ok(fs.existsSync(file), '素材文件存在：' + info.src);
  const buf = fs.readFileSync(file);
  assert.deepStrictEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], info.src + ' 是 PNG');
  assert.strictEqual(buf.readUInt32BE(16), 16, info.src + ' 宽 16');
  assert.strictEqual(buf.readUInt32BE(20), 16, info.src + ' 高 16');
  assert.ok(sw.includes("'./" + info.src + "'"), 'sw.js ASSETS 列出 ' + info.src);
  assert.ok(doc.includes(info.src), 'docs/素材清单.md 记录 ' + info.src);
}
assert.ok(/youjian-v10-pixel-font/.test(sw), 'sw.js CACHE 已升级');
assert.ok(sw.includes("'./js/pixel-icons.js'"), 'sw.js 离线清单含 js/pixel-icons.js');

// 3) helper 输出：<img> 像素图标、可读 alt、纯装饰带 aria-hidden、未知/旧值兜底
const coin = PI.img('coin', { size: 16 });
assert.ok(/<img class="px-icon"/.test(coin) && /src="assets\/pixel\/ui\/coin\.png"/.test(coin), 'img 渲染像素图');
assert.ok(/alt="金币"/.test(coin) && /width="16" height="16"/.test(coin), 'img 带可读 alt 与尺寸');
const deco = PI.img('coin', { size: 16, alt: '' });
assert.ok(/alt=""/.test(deco) && /aria-hidden="true"/.test(deco), '装饰图标 alt 为空且 aria-hidden');
assert.strictEqual(PI.url('not-a-key'), PI.url('pin'), '未知 key 回退 pin');
assert.strictEqual(PI.url('\u{1F3DE}\u{FE0F}'), 'assets/pixel/ui/category-scenic.png', '旧数据 emoji 兜底映射到分类图标');
assert.strictEqual(PI.url('assets/pixel/ui/heart.png'), 'assets/pixel/ui/heart.png', '相对素材路径直接可用');
assert.strictEqual(PI.keyOf('assets/pixel/ui/heart.png'), 'heart', 'keyOf 对已知素材路径返回映射 key');
assert.strictEqual(PI.keyOf('assets/pixel/unknown.png'), 'pin', 'keyOf 未知路径也回退到有效 key');
assert.ok(PI.ICONS[PI.keyOf('assets/pixel/unknown.png')], 'keyOf 返回的始终是映射表 key');

// 4) 页面 / Android 同步接入
const index = read('index.html');
assert.ok(/<script src="js\/pixel-icons\.js"><\/script>/.test(index), 'index.html 引入 js/pixel-icons.js');
assert.ok(index.indexOf('js/pixel-icons.js') < index.indexOf('js/app.js'), 'pixel-icons.js 先于 app.js 加载');
assert.ok(index.indexOf('js/pixel-icons.js') < index.indexOf('js/art.js'), 'pixel-icons.js 先于 art.js 加载');
assert.ok(/assets\/pixel\/ui\/compass\.png/.test(index), 'index.html 静态图标使用像素 PNG');
assert.ok(/<img class="px-icon"[^>]+src="assets\/pixel\/ui\/[a-z-]+\.png"[^>]+alt="[^"]*"/.test(index), 'index.html 图标带 alt');
assert.ok(read('tools/sync_android.mjs').includes("'js/pixel-icons.js'"), 'sync_android 白名单含 js/pixel-icons.js');

// 5) 分类 / 异世界生物 / 商店 / 图鉴图标全部能解析到像素素材
const rt = {
  console, JSON, Math, Number, String, Array, Object, Map, Set, Date,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: {}, location: { search: '' },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } }
};
rt.window = rt;
rt.globalThis = rt;
vm.runInNewContext(read('js/storage.js'), rt, { filename: 'js/storage.js' });
vm.runInNewContext(read('js/rewards.js'), rt, { filename: 'js/rewards.js' });
const { Store, Rewards } = rt;
for (const [cat, meta] of Object.entries(Store.CAT)) {
  assert.ok(PI.ICONS[meta.icon], '分类「' + cat + '」图标 key 可解析：' + meta.icon);
}
const shop = Rewards.shopStatus();
shop.items.forEach(item => assert.ok(PI.ICONS[item.icon], '商店「' + item.id + '」图标 key 可解析：' + item.icon));
const creatureIcons = new Set();
for (let i = 0; i < 60; i++) creatureIcons.add(Rewards.otherworldCreature('point-' + i).icon);
assert.ok(creatureIcons.size >= 6, '异世界生物覆盖多种图标');
creatureIcons.forEach(icon => assert.ok(PI.ICONS[icon], '异世界生物图标 key 可解析：' + icon));
Rewards.codexBooks().forEach(book => {
  assert.ok(PI.ICONS[book.icon] && PI.ICONS[book.emblem.icon], '图鉴册图标 key 可解析：' + book.cat);
});

// 6) 票 03：15 个插画 SVG 全部换成像素画 PNG；头像占位 / 定位小人 / 纪念章生成图也走像素素材
const artSandbox = {};
artSandbox.window = artSandbox;
artSandbox.globalThis = artSandbox;
vm.runInNewContext(read('js/pixel-icons.js'), artSandbox, { filename: 'js/pixel-icons.js' });
vm.runInNewContext(read('js/art.js'), artSandbox, { filename: 'js/art.js' });
const Art = artSandbox.Art;
assert.ok(Art && Art.assets, 'art.js 暴露 assets 映射');
const REQUIRED_ART = [
  'brand-pin', 'category-scenic', 'category-food', 'category-sport', 'category-study', 'category-shopping',
  'category-coffee', 'category-culture', 'category-fun', 'category-transit', 'category-nature',
  'category-checkin', 'coin', 'empty-map', 'empty-collection', 'runner', 'medal'
];
for (const key of REQUIRED_ART) {
  const src = Art.assets[key];
  assert.ok(/^assets\/pixel\/art\/[a-z-]+\.png$/.test(src || ''), 'Art.assets[' + key + '] 指向像素画 PNG：' + src);
  const file = path.join(ROOT, src);
  assert.ok(fs.existsSync(file), '像素插画存在：' + src);
  const buf = fs.readFileSync(file);
  assert.deepStrictEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], src + ' 是 PNG');
  assert.strictEqual(buf.readUInt32BE(16), 16, src + ' 宽 16');
  assert.strictEqual(buf.readUInt32BE(20), 16, src + ' 高 16');
  assert.ok(sw.includes("'./" + src + "'"), 'sw.js ASSETS 列出 ' + src);
  assert.ok(doc.includes(src), 'docs/素材清单.md 记录 ' + src);
}
assert.ok(!sw.includes('./assets/illustrations/'), 'sw.js 不再缓存旧 SVG 插画');
for (const rel of ['index.html', 'js/app.js', 'js/community.js', 'js/map.js']) {
  assert.ok(!read(rel).includes('assets/illustrations/'), rel + ' 不再引用旧 SVG 插画');
}
for (const rel of ['index.html', 'js/app.js', 'js/community.js', 'js/map.js', 'js/art.js']) {
  assert.ok(!/<svg[\s>]/i.test(read(rel)), rel + ' 不再有内联 / 生成型 SVG 素材');
}
assert.ok(/rel="icon"[^>]+href="assets\/pixel\/art\/brand-pin\.png"/.test(index) && index.includes('class="logo" src="assets/pixel/art/brand-pin.png" alt="又见"'), 'favicon 与 logo 用像素品牌图钉并保留 alt');
assert.ok(index.includes('assets/pixel/art/coin.png'), '顶栏金币用像素金币 PNG');
assert.ok((index.match(/assets\/pixel\/ui\/user\.png/g) || []).length >= 4, 'index.html 头像占位用像素探索者图标');
assert.ok(/<img[^>]+src="assets\/pixel\/ui\/user\.png"[^>]+alt="探索者头像"/.test(index), '头像占位有可读 alt');
assert.ok(read('js/community.js').includes('src="assets/pixel/ui/user.png" alt="默认头像"'), 'community 默认头像用像素 PNG 并带 alt');
assert.ok(read('js/map.js').includes('src="assets/pixel/art/runner.png"'), '地图定位小人用像素小人 PNG');
const runnerCss = read('css/style.css');
assert.ok(/\.runner-sprite\{[^}]*animation:runner-gait/.test(runnerCss), '定位小人 PNG 有简化的步态弹跳动画');
assert.ok(/@keyframes runner-gait\{0%,100%\{[^}]*rotate\(-2deg\)\}50%\{[^}]*rotate\(2deg\)\}/.test(runnerCss), 'runner-gait 关键帧包含左右摆动');
assert.ok(read('js/app.js').includes('assets/pixel/art/empty-map.png') && read('js/app.js').includes('assets/pixel/art/empty-collection.png'), '空状态插画用像素 PNG');
const rewardHtml = Art.reward({ id: 'p1', name: '外滩纪念章', icon: 'category-scenic', code: 'EXP-ABC1234' });
assert.ok(/art-reward-pixel/.test(rewardHtml) && /src="assets\/pixel\/art\/medal\.png"/.test(rewardHtml), 'Art.reward 用像素纪念章底图');
assert.ok(/src="assets\/pixel\/ui\/category-scenic\.png"/.test(rewardHtml) && /EXP-ABC1234/.test(rewardHtml), 'Art.reward 叠加图标与唯一编号');
assert.ok(/role="img" aria-label="外滩纪念章 · EXP-ABC1234"/.test(rewardHtml), 'Art.reward 带可读 aria-label');
const sceneHtml = Art.scene({ id: 'p2', cat: '美食' });
assert.ok(/src="assets\/pixel\/art\/category-food\.png"/.test(sceneHtml) && /alt="美食地点插画"/.test(sceneHtml), 'Art.scene 走像素插画且保留可读 alt');
const brandHtml = Art.asset('brand-pin', '', '又见');
assert.ok(/src="assets\/pixel\/art\/brand-pin\.png"/.test(brandHtml) && /alt="又见"/.test(brandHtml), 'Art.asset 走像素插画且保留 alt');

console.log('ASSET TESTS PASSED: no emoji in UI / ' + PI.keys.length + ' pixel icons 16x16 / 17 pixel art 16x16 / sw + docs / helper alt / icon keys / Art pixel reward');
