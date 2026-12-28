/* 收尾回归自测(无浏览器): node tests/test_wrapup.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { runtime, photo } = require('./helpers/sandbox.cjs');
const ROOT = path.resolve(__dirname, '..');
const plain = v => JSON.parse(JSON.stringify(v));
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }

check('v7 默认状态：version 7、daily/codexClaimed/experience 就位、无旧徽章写入', () => {
  const r = runtime();
  const s = r.Store.state;
  assert.strictEqual(s.version, 7);
  assert.ok(s.daily && typeof s.daily === 'object');
  assert.ok(s.codexClaimed && typeof s.codexClaimed === 'object');
  assert.strictEqual(s.experience, 0);
  assert.deepStrictEqual(s.badges, []);
  assert.strictEqual(r.Rewards.BADGES, undefined, '旧 BADGES 已移除');
});

check('照片打卡后：badges 仍为空、经验入账、冒险者等级与 collectedCount 就位', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  const result = r.Rewards.doCheckin(p, photo(r, p, 'wrap-1'));
  assert.deepStrictEqual(r.Store.state.badges, [], '无 badge 产出');
  assert.strictEqual(r.Store.state.experience, 10, '首次照片打卡 +10 经验');
  assert.strictEqual(result.expReward, 10);
  assert.strictEqual(r.Rewards.collectedCount(r.Store.state), 1);
  const lv = r.Rewards.adventurerLevel();
  assert.strictEqual(lv.cur.lv, 1);
  assert.strictEqual(lv.next.lv, 2);
  assert.strictEqual(lv.remaining, 40, '离下一级还差 40 经验');
});

check('冒险者等级只看经验：金币与纪念章再多也不改等级', () => {
  const r = runtime();
  r.Store.transaction(s => { s.points = 99999; s.achievement.points = 99999; });
  assert.strictEqual(r.Rewards.adventurerLevel().cur.lv, 1, '0 经验 → Lv.1，与金币无关');
  assert.strictEqual(r.Rewards.adventurerLevelFor.length, 1, 'adventurerLevelFor 只接收经验值一个参数');
});

check('V1.4.0 版本号：Android versionName 1.4.0 / versionCode 10', () => {
  const gradle = fs.readFileSync(path.join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
  assert.match(gradle, /versionCode\s+10\b/, 'versionCode = 10');
  assert.match(gradle, /versionName\s+['"]1\.4\.0['"]/, 'versionName = 1.4.0');
  assert.ok(!/versionName\s+['"]1\.3\.1['"]/.test(gradle), '旧 1.3.1 已更新');
  assert.strictEqual(runtime().Store.state.version, 7, 'state 仍 version 7');
});

check('6.67 寸手机紧凑适配：max-width:560px + min-height:900px 媒体查询缩小顶/底栏与整体 UI', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
  const m = css.match(/@media\s*\(\s*max-width\s*:\s*560px\s*\)\s*and\s*\(\s*min-height\s*:\s*900px\s*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(m, '存在 max-width:560px 且 min-height:900px 的紧凑媒体查询');
  const block = m[1];
  assert.match(block, /#app-frame\s*\{[^}]*zoom\s*:\s*\.9/, '整体 UI 以 zoom:.9 缩小');
  assert.match(block, /\.topbar\s*\{[^}]*padding\s*:\s*8px 12px/, '顶栏 padding 收紧');
  assert.match(block, /\.tabbar\s*\{[^}]*padding\s*:\s*4px 3px/, '底栏 padding 收紧');
  assert.match(block, /\.topbar \.title\s*\{[^}]*font-size\s*:\s*17px/, '标题字号缩小到 17px');
  assert.match(block, /\.tab\s*\{[^}]*font-size\s*:\s*9px/, '页签字号缩小到 9px');
  assert.match(block, /\.tab \.ic \.px-icon\s*\{[^}]*width\s*:\s*18px[^}]*height\s*:\s*18px/, '页签图标缩小到 18px');
  assert.match(block, /\.topbar \.points-pill\s*\{[^}]*font-size\s*:\s*11px/, '金币胶囊缩小');
  assert.match(block, /\.topbar \.mini-avatar\s*\{[^}]*width\s*:\s*30px/, '头像缩小');
  assert.match(block, /\.topbar \.brand-note\s*\{[^}]*font-size\s*:\s*7px/, '品牌小字缩小');
});

check('平板/大屏（≥600px）铺满：宽屏 @media 覆盖 #app-frame 限制并启用多列', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
  const m = css.match(/@media\s*\(\s*min-width\s*:\s*600px\s*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(m, '存在 min-width:600px 宽屏媒体查询');
  const block = m[1];
  const frame = (block.match(/#app-frame\s*\{[^}]*\}/) || [''])[0];
  assert.ok(frame, '宽屏媒体查询内覆盖 #app-frame');
  assert.match(frame, /max-width\s*:\s*none/, 'max-width:none');
  assert.match(frame, /width\s*:\s*100%/, 'width:100%');
  assert.match(frame, /height\s*:\s*100dvh/, 'height:100dvh');
  assert.match(frame, /max-height\s*:\s*none/, 'max-height:none');
  assert.match(frame, /border\s*:\s*0/, '去掉边框');
  assert.match(frame, /outline\s*:\s*none/, '去掉外描边');
  assert.match(block, /#souvenir-grid\s*\{[^}]*grid-template-columns/, '藏品宽屏多列');
  assert.match(block, /#social-feed\s*\{[^}]*grid-template-columns/, '旅迹宽屏多列');
  const shadcn = fs.readFileSync(path.join(ROOT, 'css', 'shadcn.css'), 'utf8');
  assert.ok(!/@media\s*\(\s*min-width\s*:\s*520px\s*\)\s*\{\s*#app-frame/.test(shadcn), 'shadcn.css 不再在 ≥520px 给外框加描边');
});

check('双主题存在：data-theme、主题切换按钮、js/theme.js 与浅色 token', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'css', 'shadcn.css'), 'utf8');
  assert.ok(/<html[^>]*\sdata-theme="dark"/.test(html), '默认 data-theme="dark"');
  assert.ok(/id="btn-theme"/.test(html) && /id="btn-theme-text"/.test(html), '顶栏存在主题切换按钮与状态文本');
  assert.ok(/<script src="js\/theme\.js"><\/script>/.test(html), 'index.html 引入 js/theme.js');
  assert.ok(/localStorage\.getItem\('youjian_theme'\)/.test(html), '首屏内联脚本读取 youjian_theme');
  assert.ok(/<meta name="theme-color"/.test(html), '存在 theme-color meta');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'theme.js')), 'js/theme.js 存在');
  assert.ok(/html\[data-theme="light"\]\s*\{/.test(css), '浅色主题 token 覆盖存在');
  const themeSrc = fs.readFileSync(path.join(ROOT, 'js', 'theme.js'), 'utf8');
  assert.ok(!/prefers-color-scheme/.test(themeSrc), '主题只手动切换、不跟随系统');
});

check('五个页签与品牌不变（双主题换皮不换骨）', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tabs = [...html.matchAll(/<button class="tab[^"]*" data-view="([^"]+)"><span class="ic">(?:<img[^>]*>|[^<]*)<\/span><span class="lb">([^<]+)<\/span><\/button>/g)]
    .map(m => [m[1], m[2]]);
  assert.deepStrictEqual(tabs, [['map', '地图'], ['points', '探索'], ['social', '旅迹'], ['rewards', '藏品'], ['me', '我的']]);
  assert.ok(html.includes('<div class="title">又见 '), '品牌「又见」保留');
});

check('旧 v7 数据补齐新字段默认值、新字段随备份导出、清空回到默认', () => {
  const old = runtime({ version: 7, points: 88, checkins: [], visited: {}, souvenirs: {} });
  const s = old.Store.state;
  assert.strictEqual(s.version, 7);
  assert.strictEqual(s.points, 88, '旧积分即金币 1:1');
  assert.strictEqual(s.experience, 0);
  assert.deepStrictEqual(plain(s.attributes), { atk: 0, def: 0, luck: 0 });
  assert.deepStrictEqual(plain(s.shopOwned), {});
  assert.deepStrictEqual(plain(s.shopEquipped), { title: '', frame: '' });
  assert.deepStrictEqual(plain(s.expeditionClaimed), {});
  assert.deepStrictEqual(plain(s.daily), { date: '', awarded: {} });
  assert.deepStrictEqual(plain(s.codexClaimed), {});
  assert.strictEqual(s.battle, null);
  assert.deepStrictEqual(plain(s.bossAttempts), {});
  assert.deepStrictEqual(plain(s.bossClaimed), {});
  assert.deepStrictEqual(plain(s.bossCooldown), {});
  assert.deepStrictEqual(plain(s.huntLog), []);
  assert.deepStrictEqual(plain(s.storyTasks), {});
  assert.deepStrictEqual(plain(s.friends), {});
  assert.strictEqual(s.companion, '');
  assert.strictEqual(s.attributeBonus, 0);
  const backup = old.Store.exportBackup();
  for (const key of ['experience', 'attributes', 'shopOwned', 'shopEquipped', 'expeditionClaimed', 'daily', 'codexClaimed',
    'battle', 'bossAttempts', 'bossClaimed', 'bossCooldown', 'huntLog', 'storyTasks', 'friends', 'companion', 'attributeBonus']) {
    assert.ok(key in backup.state, '导出包含 ' + key);
  }
  old.Store.clearHistory();
  assert.strictEqual(old.Store.state.version, 7, '清空后仍 version 7');
  assert.strictEqual(old.Store.state.points, 0);
  assert.strictEqual(old.Store.state.experience, 0);
  assert.deepStrictEqual(plain(old.Store.state.attributes), { atk: 0, def: 0, luck: 0 });
  assert.deepStrictEqual(plain(old.Store.state.shopEquipped), { title: '', frame: '' });
  assert.strictEqual(old.Store.state.battle, null);
  assert.strictEqual(old.Store.state.companion, '');
  assert.strictEqual(old.Store.state.attributeBonus, 0);
});

console.log('ALL WRAPUP TESTS PASSED:', checks, 'checks');
