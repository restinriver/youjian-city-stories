/* 本地轻社交自测（票 02）：node tests/test_local_social.cjs（由 test_core.cjs 接入） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function runtime() {
  const sandbox = {
    console, JSON, Math, Number, String, Array, Object, Map, Set, Date,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}, location: { search: '' },
    document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return {}; } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  ['storage', 'community'].forEach(name => {
    const filename = path.join(ROOT, 'js', name + '.js');
    vm.runInContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  });
  return sandbox;
}

const r = runtime();
const { Store, Community } = r;
const cats = Object.keys(Store.CAT).filter(cat => cat !== '打卡');
assert.strictEqual(cats.length, 10, '打卡地类别共 10 个');

// 1) 本地用户：10 个类别各 1 个，纯本机派生、不写 state
const before = JSON.stringify(Store.state);
const users = Community.localUsers();
assert.strictEqual(users.length, 10, '本地用户 10 个');
assert.deepStrictEqual(users.map(u => u.cat), cats, '每个地点类别各 1 个本地用户');
assert.strictEqual(new Set(users.map(u => u.id)).size, 10, '本地用户 id 唯一');
assert.strictEqual(new Set(users.map(u => u.name)).size, 10, '本地用户名唯一');
for (const u of users) {
  assert.strictEqual(u.id, 'local:' + u.cat);
  assert.ok(typeof u.name === 'string' && u.name.trim().length > 0, u.cat + ' 有名字');
  assert.ok(typeof u.tagline === 'string' && u.tagline.trim().length > 0, u.cat + ' 有一句 tagline');
  const icon = Store.CAT[u.cat].icon;
  assert.strictEqual(u.avatar, 'assets/pixel/ui/' + icon + '.png', u.cat + ' 头像走类别像素图');
  const file = path.join(ROOT, u.avatar);
  assert.ok(fs.existsSync(file), '头像文件存在：' + u.avatar);
  const buf = fs.readFileSync(file);
  assert.strictEqual(buf.readUInt32BE(16), 16, u.avatar + ' 宽 16');
  assert.strictEqual(buf.readUInt32BE(20), 16, u.avatar + ' 高 16');
}
assert.strictEqual(JSON.stringify(Store.state), before, 'localUsers 不写 state');
assert.deepStrictEqual(Community.localUsers(), users, 'localUsers 纯派生可重复调用');
assert.ok(!('localUsers' in Store.state.social), '本地用户不写入 social state');

// 2) 发现池：只来自 real 地点；随机抽 6 条本地用户打卡帖，无照片，有 tag/text/mood
const realPoints = cats.map((cat, i) => ({ id: 'real-' + i, name: cat + '真实地点', cat, real: true, lat: 31.2 + i * 0.001, lng: 121.4 + i * 0.001 }));
const fakePoint = { id: 'fake-1', name: '非真实地点', cat: '景点', real: false, lat: 31.3, lng: 121.5 };
Store.transaction(s => { s.pointsDB = [...realPoints, fakePoint]; });
const pool = Community.localPosts();
assert.strictEqual(pool.length, realPoints.length, '发现池只收 real 地点');
assert.ok(pool.every(p => p.place !== fakePoint.name), '非 real 地点不进发现池');
const localIds = new Set(users.map(u => u.id));
for (let round = 0; round < 20; round += 1) {
  const posts = Community.discoverPosts();
  assert.strictEqual(posts.length, 6, '发现每次抽 6 条');
  assert.strictEqual(new Set(posts.map(p => p.id)).size, 6, '同批 6 条不重复');
  for (const p of posts) {
    for (const banned of ['photo', 'photoId', 'img', 'art', 'coverId', 'demo']) assert.ok(!(banned in p), '发现帖无 ' + banned + ' 字段');
    assert.ok(localIds.has(p.author), '作者是本地用户：' + p.author);
    const user = users.find(u => u.id === p.author);
    assert.strictEqual(p.name, user.name);
    assert.strictEqual(p.avatar, user.avatar);
    assert.ok(p.tag.startsWith('#' + p.cat) && p.tag.split(/\s+/).length >= 2, 'tag 含类别与话题：' + p.tag);
    assert.ok(typeof p.text === 'string' && p.text.length > 0 && /[。！]$/.test(p.text), '描述是一句：' + p.text);
    assert.ok(typeof p.mood === 'string' && p.mood.length > 0, '有模拟心情');
    assert.ok(p.place !== fakePoint.name, '不会抽到非 real 地点');
  }
}

// 3) 空池 / 少于 3 条：不崩，返回可用条数
Store.transaction(s => { s.pointsDB = [fakePoint]; });
assert.deepStrictEqual(Array.from(Community.discoverPosts()), [], '没有可用 real 地点时返回空数组');
Store.transaction(s => { s.pointsDB = realPoints.slice(0, 2); });
Store.transaction(s => { s.pointsDB = realPoints.slice(0, 4); });
assert.strictEqual(Community.discoverPosts().length, 4, '池不足 6 条时返回全部可用');
Store.transaction(s => { s.pointsDB = []; });
assert.deepStrictEqual(Array.from(Community.localPosts()), [], '地点库为空时发现池为空');

// 3b) V1.4.0 起附近真实地点只在内存 POI.nearby（不写 state.pointsDB）：发现池要合并它，否则发现页没帖子可随机刷新。
Store.transaction(s => { s.pointsDB = [fakePoint]; });
r.POI = { nearby: realPoints.slice(0, 5) };
assert.strictEqual(Community.localPosts().length, 5, 'POI.nearby 的真地点进入发现池');
assert.strictEqual(Community.discoverPosts().length, 5, '发现页能从 nearby 抽到帖子');
r.POI = { nearby: [] };

// 4) 源码接缝：无已收藏 UI / 无 DEMOS / 无示例字样；发现卡 BOUNCE 动效 + reduced-motion 关闭；换一批与进入重抽
const html = read('index.html');
const community = read('js/community.js');
const app = read('js/app.js');
const style = read('css/style.css');
const shadcn = read('css/shadcn.css');
const storage = read('js/storage.js');
const tableStart = community.indexOf('const LOCAL_USERS = {');
const tableEnd = community.indexOf('const LOCAL_MOODS');
assert.ok(tableStart >= 0 && tableEnd > tableStart, 'LOCAL_USERS 表存在');
const tableKeys = [...community.slice(tableStart, tableEnd).matchAll(/^\s*'([^']+)':\s*\{/gm)].map(m => m[1]);
assert.deepStrictEqual(tableKeys.slice().sort(), cats.slice().sort(), '本地用户表键 === 10 个类别');
assert.ok(!/LOCAL_PROFILES|LOCAL_TOPICS|LOCAL_LINES/.test(community), '三张分表已合并为 LOCAL_USERS');
assert.ok(!/本地探索者/.test(html) && !/本地探索者/.test(community), '统一术语为「本地用户」');
assert.ok(!/text-shadow\s*:[^;}]*-\s*\d+px/.test(style + '\n' + shadcn), 'CSS 无左上（负偏移）text-shadow');
assert.ok(!/\.title\{[^}]*text-shadow/.test(style), 'style.css 不重复定义 .title 阴影，shadcn.css 是唯一来源');
assert.ok(/html\[data-theme="light"\] \.topbar \.title\{[^}]*text-shadow:none/.test(shadcn), '浅色标题无文字阴影');
assert.ok(/html\[data-theme="light"\] \.topbar \.brand-note\{[^}]*text-shadow:none/.test(shadcn), '浅色标题副标无文字阴影');
assert.ok(!/data-feed-filter="saved"/.test(html), '旅迹页无已收藏筛选');
assert.ok(!/示例动态|示例插画|示例账户|示例帖子/.test(html), 'index 无示例字样');
assert.ok(!/DEMOS/.test(community), 'community 无 DEMOS');
assert.ok(!/示例动态|示例插画|示例账户|示例帖子/.test(community), 'community 无示例字样');
assert.ok(!/savedPosts|data-save-post|已收藏|data-feed-filter="saved"/.test(community), 'community 无收藏 UI 路径');
assert.ok(!/demo-scene/.test(community) && !/demo-scene/.test(style), '无示例插画场景');
assert.ok(/savedPosts/.test(storage), 'social.savedPosts 字段保留在 state 归一化中');
assert.ok(/localUsers\(\)/.test(community) && /data-story="' \+ esc\(u\.id\)/.test(community), 'story-strip 用本地用户');
assert.ok(/data-shuffle-discover/.test(community) && /换一批/.test(community), '发现支持换一批');
assert.ok(/renderFeed\(true\)/.test(app), '进入旅迹页重抽发现');
assert.ok(/const DISCOVER_COUNT = 6;/.test(community), '发现条数常量 DISCOVER_COUNT = 6');
assert.ok(/心情：/.test(community), '发现帖显示心情');
assert.ok(/@keyframes discover-bounce/.test(shadcn) && /feed-card\.discover-card\{[^}]*animation:discover-bounce/.test(shadcn), '发现卡 BOUNCE 动效');
assert.ok(/prefers-reduced-motion:reduce\)\{[\s\S]*feed-card\.discover-card\{animation:none/.test(shadcn), 'reduced-motion 关闭 BOUNCE');

console.log('LOCAL SOCIAL TESTS PASSED: 10 local users / discover 6 posts without photo / tag+text+mood / no saved / no DEMOS');
