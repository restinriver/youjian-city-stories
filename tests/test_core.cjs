/* 核心逻辑自测(无浏览器): node tests/test_core.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const KEY = 'tudaka_state_v1';
const DAY = 24 * 3600 * 1000;
const START = new Date(2026, 11, 12, 12).getTime();
let assertions = 0;

function runtime(initial) {
  let clock = START, failSave = false;
  const disk = new Map();
  if (initial) disk.set(KEY, JSON.stringify(initial));
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  const sandbox = {
    console, Date: ClockDate, Math, JSON, Number, String, Array, Object, Map, Set,
    Infinity, NaN, setTimeout, URLSearchParams,
    localStorage: {
      getItem: k => disk.has(k) ? disk.get(k) : null,
      setItem: (k, v) => {
        if (failSave) throw new Error('模拟 localStorage 配额不足');
        disk.set(k, String(v));
      },
      removeItem: k => disk.delete(k)
    },
    navigator: { geolocation: null }, location: { search: '' },
    document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return {}; }, body: {} }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  // catalog 已移出应用运行时，仅作为测试夹具（tests/fixtures/catalog.js）加载。
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.js'), 'utf8'), context, { filename: 'catalog.js' });
  ['storage', 'geo', 'rewards'].forEach(name => {
    const filename = path.join(__dirname, '..', 'js', name + '.js');
    vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  });
  sandbox.Store.initializeCatalog();
  return Object.assign(sandbox, {
    disk, now: () => clock,
    advance: ms => { clock += ms; },
    failSave: value => { failSave = value; }
  });
}

function photo(r, point, id, extra = {}) {
  r.Store.saveMedia({ id, kind: 'photo', mime: 'image/jpeg', createdAt: r.now(), pointId: point.id });
  assert.strictEqual(r.Store.isPhotoReady(id), true, '保存照片后有一次性授权');
  return { photoId: id, caption: '', shared: false, simulated: false,
    location: { lat: point.lat, lng: point.lng }, ...extra };
}

function rejected(r, action, pattern, label) {
  const before = JSON.stringify(r.Store.state), saved = r.disk.get(KEY);
  assert.throws(action, pattern, label);
  assert.strictEqual(JSON.stringify(r.Store.state), before, label + ': 内存状态不变');
  assert.strictEqual(r.disk.get(KEY), saved, label + ': 持久化状态不变');
  assertions += 1;
}

// 故意模拟外部凭证被重放，确认 Rewards 本身也检查持久使用记录。
function replayRejected(r, point, evidence, label) {
  const ready = r.Store.isPhotoReady;
  r.Store.isPhotoReady = id => id === evidence.photoId || ready(id);
  try { rejected(r, () => r.Rewards.doCheckin(point, evidence), /已经用于/, label); }
  finally { r.Store.isPhotoReady = ready; }
}

// 1) 目录、归一化、8 扇区与每地点收藏编号。
const r = runtime();
const { Store, Geo, Rewards, PlaceCatalog } = r;
const pts = Store.state.pointsDB;
assert.strictEqual(pts.length, PlaceCatalog.points.length, '目录应全部载入');
assert.ok(pts.every(p => p.coordinateSystem === 'WGS84'), '统一 WGS-84');
assert.ok(pts.every(p => p.lat >= 30.9 && p.lat <= 31.4 && p.lng >= 121.2 && p.lng <= 121.7), '坐标在上海范围内');
assert.ok(pts.every(p => p.radius >= 60 && p.radius <= 400 && p.reward >= 5 && p.reward <= 60), '半径/奖励夹取');
const c = PlaceCatalog.center;
const sec = new Set(pts.map(p => {
  const dLat = (p.lat - c.lat) * 110540;
  const dLng = (p.lng - c.lng) * 111320 * Math.cos(c.lat * Math.PI / 180);
  return Math.round(((Math.atan2(dLng, dLat) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8;
}));
assert.strictEqual(sec.size, 8, '8 个扇区均有真实地点');
const codes = new Set(pts.map(p => Rewards.souvenirCode(p.id)));
assert.strictEqual(codes.size, pts.length, '纪念章编号唯一');
assert.ok(pts.every(p => Rewards.souvenirCode(p.id).startsWith('EXP-')));

// 2) 未上传、未授权、无效定位、围栏外、伪造地点均不能获得任何奖励。
const p = pts[0];
rejected(r, () => Rewards.doCheckin(p), /照片/, '缺少照片证据');
rejected(r, () => Rewards.doCheckin(p, { photoId: '' }), /照片/, '空照片 ID');
rejected(r, () => Rewards.doCheckin(p, { photoId: 'not-saved', location: p }), /照片/, '不存在的照片');
Store.saveMedia({ id: 'not-authorized', kind: 'photo', mime: 'image/jpeg', createdAt: r.now() });
Store.consumePhoto('not-authorized');
rejected(r, () => Rewards.doCheckin(p, { photoId: 'not-authorized', location: p }), /授权|照片/, '已存储但未授权的照片');
const evidence = photo(r, p, 'first-photo', { caption: '照片说明'.repeat(100), shared: true, simulated: true });
rejected(r, () => Rewards.doCheckin(p, { ...evidence, location: null }), /定位/, '缺少定位');
rejected(r, () => Rewards.doCheckin(p, { ...evidence, location: { lat: NaN, lng: p.lng } }), /定位/, 'NaN 定位');
rejected(r, () => Rewards.doCheckin(p, { ...evidence, location: { lat: '31.23', lng: p.lng } }), /定位/, '字符串定位');
rejected(r, () => Rewards.doCheckin(p, { ...evidence, location: { lat: 91, lng: p.lng } }), /定位/, '越界纬度');
rejected(r, () => Rewards.doCheckin(p, { ...evidence, caption: {} }), /格式/, '无效说明');
rejected(r, () => Rewards.doCheckin(p, { ...evidence, shared: 'true' }), /格式/, '无效分享标记');
rejected(r, () => Rewards.doCheckin(p, { ...evidence, simulated: 'false' }), /格式/, '无效模拟标记');
const outside = { lat: p.lat + 0.01, lng: p.lng };
rejected(r, () => Rewards.doCheckin(p, { ...evidence, location: outside }), /围栏|范围/, '围栏外照片');
rejected(r, () => Rewards.doCheckin({ ...p, id: 'forged-id' }, evidence), /地点/, '伪造地点');
rejected(r, () => Rewards.doCheckin({ ...p, lat: outside.lat, radius: 999999 }, { ...evidence, location: outside }), /围栏|范围/, '不能扩大传入地点半径');
assert.strictEqual(Store.isPhotoReady(evidence.photoId), true, '校验失败不消费照片');

// 3) 成功事务返回完整记录，可信地点字段优先，只有提交成功才消费照片授权。
let consumed = 0;
const consume = Store.consumePhoto;
Store.consumePhoto = id => {
  assert.ok(Store.state.checkins.some(row => row.photoId === id), '消费时签到已提交');
  assert.ok(JSON.parse(r.disk.get(KEY)).checkins.some(row => row.photoId === id), '消费时签到已持久化');
  consumed += 1;
  return consume(id);
};
const first = Rewards.doCheckin({ ...p, reward: 99999, name: '伪造名称' }, evidence);
assert.strictEqual(typeof first.then, 'undefined', '打卡为同步接口');
assert.strictEqual(first.first, true);
assert.strictEqual(first.reward, p.reward + 5, '使用库内奖励');
assert.strictEqual(first.checkin.name, p.name, '使用库内名称');
assert.ok(first.checkin.id && first.checkin.id.startsWith('checkin-'));
assert.strictEqual(first.checkin.photoId, evidence.photoId);
assert.strictEqual(first.checkin.photoVerified, true);
assert.strictEqual(first.checkin.caption.length, 280, '说明最多 280 字符');
assert.strictEqual(first.checkin.shared, true);
assert.strictEqual(first.checkin.simulated, true);
assert.strictEqual(first.checkin.lat, evidence.location.lat);
assert.strictEqual(first.checkin.lng, evidence.location.lng);
assert.strictEqual(JSON.stringify(first.checkin), JSON.stringify(Store.state.checkins[0]), '返回已提交的签到');
assert.strictEqual(first.souvenir.photoId, evidence.photoId);
assert.strictEqual(first.souvenir.code, Rewards.souvenirCode(p.id));
assert.strictEqual(Store.state.points, first.reward + 30);
assert.strictEqual(Store.state.totalCheckins, 1);
assert.strictEqual(Store.state.achievement.total, 1);
assert.strictEqual(Store.state.achievement.points, first.reward + 30);
assert.strictEqual(Store.state.achievement.usedPhotos[evidence.photoId], true);
assert.deepStrictEqual(Store.state.badges, [], '照片打卡不再颁发旧徽章');
assert.strictEqual(Store.isPhotoReady(evidence.photoId), false);
assert.strictEqual(consumed, 1, '成功后消费一次');
const status = Rewards.pointStatus(p, evidence.location);
assert.strictEqual(status.visited, true);
assert.strictEqual(status.photoVerified, true);
assert.strictEqual(status.collected, true);
assert.strictEqual(status.inRange, true);
assert.strictEqual(status.repeatOk, false);
const second = Rewards.doCheckin(pts[1], photo(r, pts[1], 'second-photo'));
assert.notStrictEqual(first.souvenir.code, second.souvenir.code, '不同地点纪念章不同');
assert.strictEqual(Store.state.totalCheckins, 2);
assert.strictEqual(Store.state.achievement.total, 2);
assert.strictEqual(Store.state.achievement.streak.count, 1, '同一天只累计一天连续打卡');
assert.strictEqual(Object.keys(Store.state.souvenirs).length, 2);

// 4) 一张照片只能签到一次，即使重新授权、切换地点或跨过 24 小时。
rejected(r, () => Rewards.doCheckin(pts[2], { ...evidence, location: pts[2] }), /照片/, '消费后不能直接复用照片');
assert.strictEqual(Store.authorizePhoto(evidence.photoId), false, '已用照片不能再次授权');
replayRejected(r, pts[2], { ...evidence, location: pts[2] }, '凭证被重放也不能复用照片');
assert.strictEqual(consumed, 2, '拒绝重用不重复消费');
const repeatEvidence = photo(r, p, 'repeat-photo');
rejected(r, () => Rewards.doCheckin(p, repeatEvidence), /24 小时/, '同地点 24 小时冷却');
r.advance(DAY - 1);
rejected(r, () => Rewards.doCheckin(p, repeatEvidence), /24 小时/, '24 小时前一毫秒仍冷却');
assert.strictEqual(Rewards.repeatEligible(p), false);
r.advance(1);
assert.strictEqual(Rewards.repeatEligible(p), true, '正好 24 小时可以重复签到');
const repeat = Rewards.doCheckin(p, repeatEvidence);
assert.strictEqual(repeat.first, false);
assert.strictEqual(repeat.reward, Math.max(3, Math.round(p.reward / 2)));
assert.strictEqual(repeat.souvenir, null, '已有照片纪念章不会重复颁发');
assert.strictEqual(Store.state.totalCheckins, 3, '重复成功也增加总次数');
assert.strictEqual(Store.state.achievement.total, 3);
assert.strictEqual(Store.state.achievement.visited[p.id].count, 2);
assert.strictEqual(Store.state.achievement.streak.count, 2);
assert.strictEqual(Store.state.points, first.reward + second.reward + repeat.reward + 30 + 30 + 10);
replayRejected(r, pts[2], { ...evidence, location: pts[2] }, '跨 24 小时不能复用照片');
Store.consumePhoto = consume;

// 5) 连续 10 天的照片打卡累计总数、奖励、连续成就。
const daily = runtime();
const dp = daily.Store.state.pointsDB[0];
let expectedPoints = 0;
for (let i = 0; i < 10; i++) {
  if (i) daily.advance(DAY);
  const result = daily.Rewards.doCheckin(dp, photo(daily, dp, 'daily-' + i));
  expectedPoints += i ? Math.max(3, Math.round(dp.reward / 2)) : dp.reward + 5;
  expectedPoints += i ? 10 : 30;
  assert.strictEqual(daily.Store.state.totalCheckins, i + 1, '每次成功总次数 +1');
  assert.strictEqual(daily.Store.state.achievement.total, i + 1);
  assert.strictEqual(daily.Store.state.achievement.streak.count, i + 1);
  assert.strictEqual(daily.Store.state.achievement.points, expectedPoints);
  assert.strictEqual(result.checkin.photoVerified, true);
}
assert.deepStrictEqual(daily.Store.state.badges, [], '连续打卡不再写入旧徽章');
assert.strictEqual(daily.Store.state.points, expectedPoints);
daily.advance(2 * DAY);
daily.Rewards.doCheckin(dp, photo(daily, dp, 'after-gap'));
assert.strictEqual(daily.Store.state.achievement.streak.count, 1, '断签后重置连续天数');

// 6) 真正的保存失败回滚全部奖励，并可被 transaction stub 包装验证调用。
const rollback = runtime();
const rp = rollback.Store.state.pointsDB[0], re = photo(rollback, rp, 'rollback-photo');
const actualTransaction = rollback.Store.transaction, actualConsume = rollback.Store.consumePhoto;
let transactions = 0, rollbackConsumes = 0;
rollback.Store.transaction = fn => { transactions += 1; return actualTransaction(fn); };
rollback.Store.consumePhoto = id => { rollbackConsumes += 1; return actualConsume(id); };
const originalState = rollback.Store.state;
rollback.failSave(true);
rejected(rollback, () => rollback.Rewards.doCheckin(rp, re), /存储|保存/, '保存失败');
assert.strictEqual(transactions, 1, '奖励入口调用 Store.transaction stub');
assert.strictEqual(rollback.Store.state, originalState, '保存失败恢复原状态对象');
assert.strictEqual(rollback.Store.isPhotoReady(re.photoId), true, '保存失败保留一次性照片授权');
assert.strictEqual(rollbackConsumes, 0, '保存失败不消费照片');
rollback.failSave(false);
rollback.Rewards.doCheckin(rp, re);
assert.strictEqual(transactions, 2);
assert.strictEqual(rollbackConsumes, 1);
assert.strictEqual(rollback.Store.state.totalCheckins, 1, '重试只计一次成功');
assert.strictEqual(rollback.Store.isPhotoReady(re.photoId), false);

// 7) v4 无照片旧历史不计照片成就，同地点可立即补照片。
const legacyPoint = PlaceCatalog.points[0];
const legacy = runtime({ version: 4, points: 9000, totalCheckins: 100,
  visited: { [legacyPoint.id]: { count: 8, firstTs: START - 10 * DAY, lastTs: START - 1000 } },
  checkins: [{ pointId: legacyPoint.id, ts: START - 1000, reward: 9000 }],
  badges: ['first', 'three', 'ten', 'streak7', 'points1000', 'allplaces'],
  souvenirs: { ['souvenir:' + legacyPoint.id]: { id: 'souvenir:' + legacyPoint.id, collectedAt: START - DAY } },
  streak: { count: 30, last: START - DAY }
});
const lp = legacy.Store.state.pointsDB[0];
assert.strictEqual(legacy.Store.state.version, 7);
assert.strictEqual(legacy.Store.state.achievement.total, 0);
assert.strictEqual(legacy.Store.state.achievement.points, 0);
assert.strictEqual(Object.keys(legacy.Store.state.achievement.visited).length, 0);
const oldStatus = legacy.Rewards.pointStatus(lp, lp);
assert.strictEqual(oldStatus.visited, true, '旧到访仍可展示');
assert.strictEqual(oldStatus.photoVerified, false);
assert.strictEqual(oldStatus.repeatOk, true, '旧无照片到访不限制首次补照片');
assert.strictEqual(oldStatus.collected, false, '旧无照片纪念章不算照片收藏');
const upgradeEvidence = photo(legacy, lp, 'legacy-upgrade');
delete legacy.Store.state.achievement;
const upgraded = legacy.Rewards.doCheckin(lp, upgradeEvidence);
assert.strictEqual(upgraded.first, true);
assert.ok(upgraded.souvenir && upgraded.souvenir.photoId === 'legacy-upgrade');
assert.strictEqual(legacy.Store.state.achievement.total, 1);
assert.strictEqual(legacy.Store.state.achievement.points, lp.reward + 35);
assert.strictEqual(legacy.Store.state.achievement.streak.count, 1);
assert.strictEqual(legacy.Store.state.totalCheckins, 101);
assert.strictEqual(legacy.Store.state.points, 9000 + lp.reward + 35, '保留旧积分但不计照片成就');
assert.strictEqual(legacy.Store.state.visited[lp.id].count, 9, '保留累计到访展示');
assert.strictEqual(legacy.Store.state.checkins.length, 2, '旧无照片历史保留');
assert.ok(legacy.Store.state.legacyBadges.includes('ten'), '旧徽章归档');
assert.deepStrictEqual(legacy.Store.state.badges, [], '徽章退役：新打卡不再写入旧徽章');

// 8) 旧照片记录保留冷却；即使 achievement 临时缺失也只从照片历史恢复。
const historicalPhoto = { pointId: legacyPoint.id, photoId: 'historical-photo', ts: START - 3600000, reward: 21 };
const oldPhoto = runtime({ version: 4, points: 9000, totalCheckins: 50,
  checkins: [{ pointId: PlaceCatalog.points[1].id, ts: START - DAY, reward: 8000 }, historicalPhoto],
  visited: { [legacyPoint.id]: { count: 20, firstTs: START - 20 * DAY, lastTs: START - 3600000 } }
});
const op = oldPhoto.Store.state.pointsDB[0], oe = photo(oldPhoto, op, 'historical-next');
delete oldPhoto.Store.state.achievement;
assert.strictEqual(oldPhoto.Rewards.pointStatus(op, op).photoVerified, true);
assert.strictEqual(oldPhoto.Rewards.pointStatus(op, op).repeatOk, false);
rejected(oldPhoto, () => oldPhoto.Rewards.doCheckin(op, oe), /24 小时/, '旧照片也遵守冷却');
oldPhoto.advance(DAY - 3600000);
const afterOldPhoto = oldPhoto.Rewards.doCheckin(op, oe);
assert.strictEqual(afterOldPhoto.first, false);
assert.strictEqual(oldPhoto.Store.state.achievement.total, 2);
assert.strictEqual(oldPhoto.Store.state.achievement.points, 21 + Math.max(3, Math.round(op.reward / 2)) + 10);
assert.strictEqual(Object.keys(oldPhoto.Store.state.achievement.visited).length, 1, '无照片历史不算地点成就');
assert.strictEqual(oldPhoto.Store.state.totalCheckins, 51);

// 9) achievement 优先于旧 visited/旧积分/旧总次数，并且地点集合不会因附近目录缩小而通关。
const priority = runtime();
const pp = priority.Store.state.pointsDB[0];
priority.Store.transaction(s => {
  s.points = 9000; s.totalCheckins = 100; s.visited = {};
  s.achievement = { visited: { [pp.id]: { count: 9, firstTs: START - 10 * DAY, lastTs: START - DAY, photoId: 'priority-old' } },
    total: 9, points: 499, streak: { count: 2, last: START - DAY } };
  s.pointsDB = [pp];
});
assert.strictEqual(priority.Rewards.pointStatus(pp, pp).visited, true, '成就到访也可展示');
const pr = priority.Rewards.doCheckin(pp, photo(priority, pp, 'priority-new'));
assert.strictEqual(pr.first, false, '照片成就到访优先于缺少的旧 visited');
assert.strictEqual(priority.Store.state.achievement.total, 10);
assert.deepStrictEqual(priority.Store.state.badges, [], '徽章退役：旧积分/旧到访不写入旧徽章');

// 10) 照片使用记录跨历史截断和重新加载仍保留。
rollback.Store.transaction(s => {
  s.checkins = []; s.visited = {}; s.souvenirs = {}; s.achievement.visited = {};
});
const reloaded = runtime(JSON.parse(rollback.disk.get(KEY)));
const reloadPoint = reloaded.Store.state.pointsDB[1];
assert.strictEqual(reloaded.Store.authorizePhoto(re.photoId), false, '历史截断后的旧照片也不能再次授权');
assert.strictEqual(reloaded.Store.state.achievement.usedPhotos[re.photoId], true, '已用照片记录持久化');
rejected(reloaded, () => reloaded.Rewards.doCheckin(reloadPoint, { ...re, location: reloadPoint }), /照片/, '历史删除后照片无法直接使用');
replayRejected(reloaded, reloadPoint, { ...re, location: reloadPoint }, '历史删除后重放照片不能再次领奖');

// 11) 围栏边界是 <=，并保留原地理转换与目录重置检查。
const boundary = runtime();
const bp = boundary.Store.state.pointsDB[0], be = photo(boundary, bp, 'boundary-photo');
const distance = boundary.Geo.distanceMeters;
boundary.Geo.distanceMeters = () => bp.radius;
assert.strictEqual(boundary.Rewards.doCheckin(bp, be).checkin.photoVerified, true, '围栏边界允许打卡');
boundary.Geo.distanceMeters = distance;
const g = Geo.wgs2gcj(31.2335, 121.4737), w = Geo.gcj2wgs(g.lat, g.lng);
assert.ok(Geo.distanceMeters({ lat: 31.2335, lng: 121.4737 }, w) < 0.2, '坐标往返误差 < 0.2m');
assert.strictEqual(Geo.distanceMeters({ lat: null, lng: null }, pts[0]), Infinity);
Store.initializeCatalog();
assert.strictEqual(Store.state.pointsDB.length, pts.length, '初始化幂等');
Store.addPoint({ name: '我的点', lat: 31.23, lng: 121.47 });
Store.reseedFromCatalog();
assert.ok(Store.state.pointsDB.some(p => p.custom), '重置保留自定义地点');
assert.strictEqual(Store.state.pointsDB.filter(p => p.real).length, PlaceCatalog.points.length);

// 12) 自建点照片使用独立的媒体索引。模拟异步 IDB，让保存失败可以稳定复现。
async function testCustomPoints() {
  const r = runtime(), store = r.Store, files = new Map();
  r.indexedDB = { open() {
    const open = { result: { close() {}, transaction() {
      const tx = { objectStore: () => ({
        put(row) { files.set(row.id, row); queueMicrotask(() => tx.oncomplete()); },
        delete(id) { files.delete(id); queueMicrotask(() => tx.oncomplete()); },
        get(id) { const req = { result: files.get(id) }; queueMicrotask(() => req.onsuccess()); return req; }
      }) };
      return tx;
    } } };
    queueMicrotask(() => open.onsuccess());
    return open;
  } };
  const location = { lat: 30.2728523, lng: 120.1523852, simulating: true };
  const image = id => ({ id, mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,YWJj', createdAt: r.now() });
  const save = store.saveCustomPoint;
  await assert.rejects(save({ name: '未定位', location: { lat: null, lng: 0 } }), /定位/);
  await assert.rejects(save({ name: '   ', location }), /名称/);
  await assert.rejects(save({ original: store.state.pointsDB[0], name: '更改地标' }), /只能编辑/);
  const created = await save({ location, name: ' 河边 ', desc: '风'.repeat(280), cover: image('one') });
  assert.strictEqual(created.name, '河边');
  assert.ok(created.custom && created.demo && created.lat === location.lat && created.lng === location.lng);
  assert.strictEqual(created.desc.length, 280);
  assert.strictEqual(store.authorizePhoto('one'), false, '地点照片不能当作签到凭证');
  assert.strictEqual(store.state.checkins.length, 0);
  store.transaction(s => { s.social.savedPoints[created.id] = created; });
  const updated = await save({ original: created, location: { lat: 0, lng: 0 }, name: '桥边', desc: '日落' });
  assert.ok(updated.id === created.id && updated.lat === created.lat && updated.lng === created.lng);
  assert.strictEqual(updated.coverId, 'one', '修改描述保留照片');
  assert.strictEqual(store.state.social.savedPoints[created.id].desc, '日落');
  await assert.rejects(save({ original: created, name: '过期修改' }), /其他页面/);
  r.failSave(true);
  await assert.rejects(save({ original: updated, name: '修改', cover: image('two') }), /存储/);
  r.failSave(false);
  assert.deepStrictEqual([...files.keys()], ['one'], '失败只回收新图片');
  assert.strictEqual(store.state.pointsDB.at(-1).name, '桥边');
  await save({ original: updated, name: '修改', cover: image('two') });
  assert.deepStrictEqual([...files.keys()], ['two'], '提交成功后回收旧图');
  store.replaceNearbyPoints([], location);
  store.reseedFromCatalog();
  store.clearHistory();
  const backup = await store.exportBackupAsync();
  assert.strictEqual(backup.media[0].kind, 'cover');
  await assert.rejects(store.importBackupAsync({ ...backup, media: [] }), /缺少自建地点照片/);
  await store.importBackupAsync(backup);
  const restored = store.state.pointsDB.find(p => p.id === created.id);
  assert.notStrictEqual(restored.coverId, 'two');
  assert.strictEqual(store.state.social.savedPoints[created.id].coverId, restored.coverId);
  assert.strictEqual((await store.getMediaData(restored.coverId)).dataUrl, image('two').dataUrl);
  const removed = await save({ original: restored, name: '移除照片', cover: null });
  assert.strictEqual(removed.coverId, '');
  assert.ok(!files.size && !store.state.media.length);
  const legacy = runtime({ version: 5, pointsDB: [{ id: 'local', custom: true, name: '旧点', lat: 31, lng: 120 }] });
  const old = await legacy.Store.saveCustomPoint({ original: legacy.Store.state.pointsDB[0], name: '改名', desc: '补写' });
  assert.ok(old.id === 'local' && old.desc === '补写' && !old.coverId);
}

testCustomPoints().then(() => {
  console.log('ALL CORE TESTS PASSED:', pts.length, 'places;', codes.size,
    'unique souvenirs;', assertions, 'rejected/rollback cases; photo, cooldown, achievement, transaction and custom point checks');
}).catch(err => { console.error(err); process.exitCode = 1; });

require('./test_codex.cjs');
require('./test_daily.cjs');
require('./test_streak.cjs');
require('./test_level.cjs');
require('./test_attributes.cjs');
require('./test_expedition.cjs');
require('./test_otherworld.cjs');
require('./test_shop.cjs');
require('./test_wrapup.cjs');
require('./test_theme.cjs');
require('./test_assets.cjs');
require('./test_local_social.cjs');
require('./test_points_refresh.cjs');
require('./test_otherworld_map.cjs');
