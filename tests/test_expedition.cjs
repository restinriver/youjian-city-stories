/* 异界远征 · 景点章（章节 / 节点 / 点亮 / 解锁大 BOSS / 战斗通关）自测(无浏览器): node tests/test_expedition.cjs */
const assert = require('assert');
const { runtime, photo, DAY, START } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }
const plain = v => JSON.parse(JSON.stringify(v));
const CATS = ['景点', '美食', '运动', '学习', '购物', '咖啡', '文化', '娱乐', '交通', '自然'];

const CENTER = { lat: 31.2335, lng: 121.4737 };
function ensureOw(r) {
  if (!r.Rewards.otherworldPoints().length) r.Rewards.ensureOtherworldPoints(r.Store.state.nearbyCenter || CENTER);
  return r;
}
function sights(r) {
  ensureOw(r);
  return r.Rewards.otherworldPoints().filter(p => p.cat === '景点');
}
function sightChapter(r) {
  ensureOw(r);
  return r.Rewards.expeditionChapters().find(c => c.cat === '景点');
}

// 1) 10 类别 = 10 章 = 10 册；第一版只开「景点」章；节点 = 当前地点库该类别异世界打卡点；5 个 BOSS（1 大 4 小）。
check('10 类别 = 10 章，仅「景点」章开放，节点取地点库异世界景点，5 个 BOSS 为 1 大 4 小', () => {
  const r = runtime();
  ensureOw(r);
  assert.strictEqual(r.Store.state.version, 7, 'state 仍为 version 7');
  assert.deepStrictEqual(plain(r.Store.state.expeditionClaimed), {}, '默认无已领标记');
  const chapters = r.Rewards.expeditionChapters();
  assert.strictEqual(chapters.length, 10, '10 类别 = 10 章');
  assert.deepStrictEqual(Array.from(chapters, c => c.cat), CATS);
  assert.ok(chapters.every(c => c.name === c.cat + '章'), '章名 = 类别 + 章');
  assert.deepStrictEqual(Array.from(chapters.filter(c => c.open), c => c.cat), ['景点'], '第一版只开景点章');
  assert.ok(chapters.filter(c => !c.open).every(c => c.open === false), '其余章显示未开放');
  assert.strictEqual(r.Rewards.EXPEDITION_REWARD, 200, '大 BOSS 首杀一次性 +200 金币');
  assert.strictEqual(r.Rewards.EXPEDITION_EXP, 50, '大 BOSS 首杀一次性 +50 经验');

  const ch = sightChapter(r);
  const realSights = sights(r);
  assert.strictEqual(ch.total, realSights.length, '节点总数 = 地点库 world=otherworld 景点数');
  assert.strictEqual(ch.total, 8, '生成 80 个异世界打卡点，景点 8 个');
  assert.strictEqual(ch.litCount, 0, '初始无点亮');
  assert.strictEqual(ch.remaining, 8);
  assert.strictEqual(ch.unlocked, false, '未全亮不解锁大 BOSS');
  assert.strictEqual(ch.cleared, false);
  assert.strictEqual(ch.complete, false);
  assert.strictEqual(ch.claimed, false);
  assert.deepStrictEqual(Array.from(ch.nodes, n => n.id), Array.from(realSights, p => p.id), '节点顺序同地点库');
  assert.deepStrictEqual(Array.from(ch.nodes, n => n.name), Array.from(realSights, p => p.name));
  assert.ok(ch.nodes.every(n => n.lit === false && !('boss' in n)), '未点亮节点且不再有旧「最后节点即 Boss」');

  const bosses = r.Rewards.bossNpcs();
  assert.strictEqual(bosses.length, 5, '景点章定点 5 个 BOSS NPC');
  assert.strictEqual(bosses.filter(b => b.kind === 'big').length, 1, '1 个大 BOSS');
  assert.strictEqual(bosses.filter(b => b.kind === 'small').length, 4, '4 个小 BOSS');
  const big = bosses.find(b => b.kind === 'big');
  assert.strictEqual(big.baseMinutes, 90, '大 BOSS 基础停留 90 分钟');
  assert.strictEqual(big.baseStrength, 18, '大 BOSS 基础强度 18');
  assert.deepStrictEqual(Array.from(bosses.filter(b => b.kind === 'small'), b => b.baseMinutes), [10, 20, 30, 45]);
  assert.deepStrictEqual(Array.from(bosses.filter(b => b.kind === 'small'), b => b.baseStrength), [2, 4, 6, 9]);
  assert.ok(bosses.every(b => b.chapter === '景点' && b.pointId && b.id === 'boss:' + b.pointId));
  assert.ok(new Set(bosses.map(b => b.pointId)).size === 5, '5 个 BOSS 定点互不重复');
  assert.strictEqual(ch.bigBoss.kind, 'big');
  assert.strictEqual(ch.bigBoss.unlocked, false, '初始大 BOSS 未解锁');

  const study = chapters.find(c => c.cat === '学习');
  assert.strictEqual(study.total, 8, '未开放章也按异世界打卡点显示节点数');
  assert.strictEqual(study.cleared, false, '未开放章不通关');
  assert.strictEqual(study.bigBoss, null, '未开放章无 BOSS');
});

// 2) 册全集随地点库重算：现实地点 / 自建不进异世界节点；新增或删除异世界景点后节点跟着变。
check('节点随地点库重算：现实 / 自建不计、新增 / 删除异世界打卡点节点跟着变', () => {
  const r = runtime();
  ensureOw(r);
  r.Store.addPoint({ name: '自建景点', lat: 31.23, lng: 121.47, cat: '景点' });
  assert.strictEqual(sightChapter(r).total, 8, '自建点不属于异世界不进节点');
  assert.ok(!sightChapter(r).nodes.some(n => n.name === '自建景点'));
  assert.ok(!r.Store.state.pointsDB.filter(p => p.world !== 'otherworld' && p.cat === '景点').some(p => sightChapter(r).nodes.some(n => n.id === p.id)), '现实景点不进异世界节点');

  const owPoint = sights(r)[0];
  r.Store.transaction(s => { s.pointsDB = s.pointsDB.filter(p => p.id !== owPoint.id); });
  assert.strictEqual(sightChapter(r).total, 7, '删除异世界打卡点后节点减少');
  assert.ok(!sightChapter(r).nodes.some(n => n.id === owPoint.id));

  r.Store.transaction(s => {
    s.pointsDB.push({ ...owPoint, id: 'extra-sight', name: '新景点', lat: 31.24, lng: 121.48, real: false, world: 'otherworld', cat: '景点' });
  });
  const ch = sightChapter(r);
  assert.strictEqual(ch.total, 8, '新增异世界打卡点后节点增加');
  const added = ch.nodes.find(n => n.id === 'extra-sight');
  assert.ok(added && added.name === '新景点' && added.lit === false, '新节点默认未点亮');
});

// 3) 首次照片打卡点亮；重复打卡不重复点亮；演示照常；到访与无照片旧到访不计。
check('首次照片打卡点亮、重复不点亮、演示照常、到访不计', () => {
  const r = runtime();
  const p = sights(r)[0];

  r.Store.mergeArrivalVisits([{ id: 'arrival-1', pointId: p.id, name: p.name, lat: p.lat, lng: p.lng,
    accuracy: 12, ts: r.now(), dwellMs: 30000, source: 'android-background' }]);
  assert.strictEqual(sightChapter(r).litCount, 0, '到访不计入点亮');
  r.Store.transaction(s => { s.visited[p.id] = { count: 1, firstTs: r.now(), lastTs: r.now() }; });
  assert.strictEqual(sightChapter(r).litCount, 0, '无照片旧到访不计入点亮');

  const firstRes = r.Rewards.doCheckin(p, photo(r, p, 'exp-demo-1', { simulated: true }));
  assert.strictEqual(firstRes.checkin.simulated, true, '演示打卡照常入账');
  assert.strictEqual(firstRes.expeditionReward, 0, '仅点亮节点不自动发通关奖励');
  let ch = sightChapter(r);
  assert.strictEqual(ch.litCount, 1, '首次照片打卡点亮 1 个节点');
  assert.strictEqual(ch.nodes.find(n => n.id === p.id).lit, true);
  assert.strictEqual(ch.unlocked, false);

  r.advance(DAY);
  const repeatRes = r.Rewards.doCheckin(p, photo(r, p, 'exp-demo-2'));
  assert.strictEqual(repeatRes.first, false);
  assert.strictEqual(repeatRes.expeditionReward, 0);
  assert.deepStrictEqual(Array.from(repeatRes.newExpeditionChapters), []);
  ch = sightChapter(r);
  assert.strictEqual(ch.litCount, 1, '重复打卡不增加点亮数');
  assert.strictEqual(ch.unlocked, false);
});

// 4) 全节点点亮 → 解锁大 BOSS NPC（不自动发奖）→ 战胜大 BOSS → 通关（原 +200/+50 此时发，只发一次）。
check('全节点点亮只解锁大 BOSS，不自动通关；战胜大 BOSS 才通关并一次性发 +200 金币 +50 经验 +2 属性点', () => {
  const r = runtime();
  const all = sights(r);
  const last = all[all.length - 1];
  for (let i = 0; i < all.length - 1; i++) {
    if (i) r.advance(DAY);
    const res = r.Rewards.doCheckin(all[i], photo(r, all[i], 'exp-node-' + i));
    const ch = sightChapter(r);
    assert.strictEqual(ch.litCount, i + 1);
    assert.strictEqual(ch.unlocked, false, '未全亮不解锁');
    assert.strictEqual(ch.cleared, false);
    assert.strictEqual(ch.claimed, false);
    assert.strictEqual(res.expeditionReward, 0, '未全亮无通关奖励');
  }
  const beforeLast = sightChapter(r);
  assert.strictEqual(beforeLast.litCount, 7);
  assert.strictEqual(beforeLast.remaining, 1);
  assert.strictEqual(beforeLast.bigBoss.unlocked, false, '差一个节点仍未解锁大 BOSS');

  // 点亮最后节点：解锁大 BOSS，但不再自动通关 / 自动发奖。
  r.advance(DAY);
  const lastRes = r.Rewards.doCheckin(last, photo(r, last, 'exp-last-node'));
  assert.strictEqual(lastRes.first, true);
  assert.strictEqual(lastRes.expeditionReward, 0, '点亮最后节点不再自动发 200 金币');
  assert.strictEqual(lastRes.expeditionExp, 0, '点亮最后节点不再自动发 50 经验');
  assert.deepStrictEqual(Array.from(lastRes.newExpeditionChapters), []);
  const unlocked = sightChapter(r);
  assert.strictEqual(unlocked.litCount, 8);
  assert.strictEqual(unlocked.remaining, 0);
  assert.strictEqual(unlocked.unlocked, true, '全节点点亮解锁大 BOSS');
  assert.strictEqual(unlocked.cleared, false, '尚未战胜大 BOSS，不算通关');
  assert.strictEqual(unlocked.claimed, false);
  assert.strictEqual(unlocked.bigBoss.unlocked, true);
  assert.strictEqual(r.Store.state.experience, 80, '8 次首访照片打卡各 +10 经验，未发通关经验');

  // 给足攻击力，原地停留 90 分钟后战胜大 BOSS。
  r.Store.transaction(s => { s.attributeBonus = 20; s.attributes = { atk: 20, def: 0, luck: 0 }; });
  const bonusBefore = r.Rewards.attributeStatus().bonus;
  const battle = r.Rewards.startBattle(unlocked.bigBoss.id);
  assert.strictEqual(battle.stayMs, 90 * 60000, '大 BOSS 首次停留 90 分钟');
  assert.throws(() => r.Rewards.settleBattle({ rng: () => 0 }), /停留时间尚未结束/);
  const coinsBefore = r.Store.state.points, expBefore = r.Store.state.experience;
  r.advance(90 * 60000);
  const win = r.Rewards.settleBattle({ rng: () => 0 });
  assert.strictEqual(win.win, true);
  assert.strictEqual(win.firstKill, true);
  assert.strictEqual(win.rewardCoins, 200, '首杀 +200 金币');
  assert.strictEqual(win.rewardExp, 50, '首杀 +50 经验');
  assert.strictEqual(win.rewardAttrPoints, 2, '首杀 +2 属性点');
  assert.strictEqual(win.chapterCleared, true);
  assert.strictEqual(r.Store.state.points, coinsBefore + 200);
  assert.strictEqual(r.Store.state.experience, expBefore + 50);
  assert.strictEqual(r.Rewards.attributeStatus().bonus, bonusBefore + 2, '属性点奖励入账');
  const cleared = sightChapter(r);
  assert.strictEqual(cleared.cleared, true);
  assert.strictEqual(cleared.complete, true);
  assert.strictEqual(cleared.claimed, true);
  assert.strictEqual(cleared.bigBoss.defeated, true);
  assert.ok(plain(r.Store.state.expeditionClaimed)['景点'] > 0, '记录已领标记');
  assert.deepStrictEqual(plain(r.Store.state.bossClaimed), { [unlocked.bigBoss.id]: r.now() }, '记录大 BOSS 首杀');

  // 再次挑战 / 打卡不重发奖励。
  const coinsAfter = r.Store.state.points, expAfter = r.Store.state.experience;
  r.advance(DAY);
  const repeatRes = r.Rewards.doCheckin(last, photo(r, last, 'exp-after-clear'));
  assert.strictEqual(repeatRes.expeditionReward, 0);
  assert.strictEqual(repeatRes.expeditionExp, 0);
  assert.strictEqual(r.Store.state.experience, expAfter, '不重发通关经验');
  assert.strictEqual(sightChapter(r).claimed, true);

  const beforeSecond = sightChapter(r);
  const again = r.Rewards.startBattle(beforeSecond.bigBoss.id);
  assert.strictEqual(again.coefficient, 1.1, '每挑战一次系数 +0.1');
  assert.strictEqual(again.stayMs, Math.round(90 * 1.1 * 60000), '同系数拉长停留');
  r.advance(again.stayMs);
  const second = r.Rewards.settleBattle({ rng: () => 0 });
  assert.strictEqual(second.win, true);
  assert.strictEqual(second.firstKill, false, '已首杀不再发奖');
  assert.strictEqual(second.rewardCoins, 0);
  assert.strictEqual(r.Store.state.points, coinsAfter + repeatRes.reward + repeatRes.codexReward + repeatRes.dailyReward, '不重发金币');

  // 地点库变大后已领奖励不收回；新节点点亮不会再次发通关奖励。
  r.Store.transaction(s => {
    s.pointsDB.push({ ...last, id: 'exp-extra-sight', name: '新景点', lat: 31.241, lng: 121.481, real: false, world: 'otherworld', cat: '景点' });
  });
  const grown = sightChapter(r);
  assert.strictEqual(grown.total, 9);
  assert.strictEqual(grown.litCount, 8);
  assert.strictEqual(grown.unlocked, false, '新节点未点亮时大 BOSS 重新锁住');
  assert.strictEqual(grown.unlocked, false);
  assert.strictEqual(grown.claimed, true, '已领标记保留');
  r.advance(DAY);
  const extra = r.Store.state.pointsDB.find(p => p.id === 'exp-extra-sight');
  const extraRes = r.Rewards.doCheckin(extra, photo(r, extra, 'exp-extra-node'));
  assert.strictEqual(extraRes.expeditionReward, 0, '已领章节不重发');
  assert.deepStrictEqual(Array.from(extraRes.newExpeditionChapters), []);
  assert.strictEqual(sightChapter(r).unlocked, true);
  assert.strictEqual(sightChapter(r).claimed, true);
});

// 5) 未开放的章不结算通关奖励；仍显示节点与未开放状态。
check('未开放章不结算通关奖励', () => {
  const r = runtime();
  ensureOw(r);
  const culture = r.Rewards.otherworldPoints().filter(p => p.cat === '文化');
  assert.strictEqual(culture.length, 8);
  const ch0 = r.Rewards.expeditionChapters().find(c => c.cat === '文化');
  assert.strictEqual(ch0.open, false);
  assert.strictEqual(ch0.bigBoss, null, '未开放章不显示 BOSS');
  for (let i = 0; i < culture.length; i++) {
    if (i) r.advance(DAY);
    const res = r.Rewards.doCheckin(culture[i], photo(r, culture[i], 'exp-closed-cat-' + i));
    assert.strictEqual(res.expeditionReward, 0);
    assert.strictEqual(res.expeditionExp, 0);
    assert.deepStrictEqual(Array.from(res.newExpeditionChapters), []);
  }
  const ch = r.Rewards.expeditionChapters().find(c => c.cat === '文化');
  assert.strictEqual(ch.litCount, ch.total, '节点确实全亮');
  assert.strictEqual(ch.unlocked, false, '未开放章即使节点全亮也不解锁 / 不通关');
  assert.strictEqual(ch.cleared, false);
  assert.strictEqual(ch.claimed, false, '未开放章不发放 / 不记已领');
});

// 6) 旧 v7 数据补默认值；导出 / 导入 / 清空覆盖通关记录，非法备份被拒绝。
check('旧 v7 补默认已领记录；导出 / 导入 / 清空覆盖章节记录，非法备份被拒绝', () => {
  const old = runtime({ version: 7, points: 88, experience: 0 });
  ensureOw(old);
  assert.strictEqual(old.Store.state.version, 7);
  assert.deepStrictEqual(plain(old.Store.state.expeditionClaimed), {});
  assert.strictEqual(sightChapter(old).claimed, false);
  assert.strictEqual(sightChapter(old).bigBoss.unlocked, false);

  const r = runtime();
  ensureOw(r);
  r.Store.transaction(s => { s.points = 50; s.expeditionClaimed = { '景点': START }; });
  const backup = r.Store.exportBackup();
  assert.deepStrictEqual(plain(backup.state.expeditionClaimed), { '景点': START }, '导出带章节通关记录');

  const imported = runtime();
  imported.Store.importBackup(JSON.parse(JSON.stringify(backup)));
  assert.strictEqual(imported.Store.state.version, 7);
  assert.deepStrictEqual(plain(imported.Store.state.expeditionClaimed), { '景点': START });
  assert.strictEqual(sightChapter(imported).claimed, true);

  const oldBackup = JSON.parse(JSON.stringify(backup));
  delete oldBackup.state.expeditionClaimed;
  const oldImported = runtime();
  oldImported.Store.importBackup(oldBackup);
  assert.strictEqual(oldImported.Store.state.version, 7);
  assert.deepStrictEqual(plain(oldImported.Store.state.expeditionClaimed), {}, '旧备份补默认空记录');

  const badBackup = JSON.parse(JSON.stringify(backup));
  badBackup.state.expeditionClaimed = [];
  assert.throws(() => runtime().Store.importBackup(badBackup), /备份章节通关记录格式无效/);

  imported.Store.clearHistory();
  assert.strictEqual(imported.Store.state.version, 7);
  assert.deepStrictEqual(plain(imported.Store.state.expeditionClaimed), {}, '清空打卡记录同时清空章节通关记录');
  assert.strictEqual(imported.Store.state.battle, null);
  assert.deepStrictEqual(plain(imported.Store.state.bossAttempts), {});
  assert.deepStrictEqual(plain(imported.Store.state.bossClaimed), {});
  assert.deepStrictEqual(plain(imported.Store.state.huntLog), []);
});

// 7) 异世界打卡点生成与固定落库（V1.3.1）：80 个 / 10 类各 8 / 5 km 内 / 架空名 / 避开现实 POI / 同区同结果。
check('异世界打卡点生成：80 个、10 类各 8、5km 内架空名、避开现实 POI、写入 pointsDB 固定', () => {
  const r = runtime();
  const center = { lat: 31.2335, lng: 121.4737 };
  const realBefore = r.Store.state.pointsDB.filter(p => p.world !== 'otherworld');
  const ow = r.Rewards.ensureOtherworldPoints(center);
  assert.strictEqual(ow.length, 80);
  assert.strictEqual(r.Rewards.otherworldPoints().length, 80);
  const cats = ['景点', '美食', '运动', '学习', '购物', '咖啡', '文化', '娱乐', '交通', '自然'];
  const counts = {};
  const names = new Set();
  ow.forEach(p => {
    assert.strictEqual(p.world, 'otherworld');
    assert.strictEqual(p.real, false);
    counts[p.cat] = (counts[p.cat] || 0) + 1;
    assert.ok(r.Geo.distanceMeters(center, p) <= 5000, '生成点在 5 km 内');
    assert.ok(p.name && p.name.length >= 2 && p.name.length <= 6, '架空地名：' + p.name);
    names.add(p.name);
    realBefore.forEach(rp => assert.ok(r.Geo.distanceMeters(p, rp) > Math.max(60, Number(rp.radius) || 0), '避开现实 POI'));
    assert.strictEqual(r.Store.normalizePoint(p).world, 'otherworld', 'normalizePoint 保留 world 标记');
  });
  assert.deepStrictEqual(cats.map(c => counts[c]), cats.map(() => 8), '10 类各 8 个');
  assert.strictEqual(names.size, 80, '名字互不重复');
  assert.strictEqual(r.Store.state.pointsDB.filter(p => p.world !== 'otherworld').length, realBefore.length, '现实地点库保留');

  const snap = plain(r.Rewards.otherworldPoints().map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, cat: p.cat })));
  r.Rewards.ensureOtherworldPoints(center);
  assert.deepStrictEqual(plain(r.Rewards.otherworldPoints().map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, cat: p.cat }))), snap, '再次调用不重随');
  r.Store.transaction(s => { s.pointsDB = s.pointsDB.filter(p => p.world !== 'otherworld'); });
  r.Rewards.ensureOtherworldPoints(center);
  assert.deepStrictEqual(plain(r.Rewards.otherworldPoints().map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, cat: p.cat }))), snap, '同区重建结果一致');

  // 现实地点进现实图鉴册，异世界景点进异世界图鉴册。
  assert.strictEqual(r.Rewards.otherworldCodex().find(b => b.cat === '景点').total, 8);
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').total, realBefore.filter(p => p.cat === '景点').length);

  // 联网刷新替换现实地点时保留已生成的异世界打卡点。
  const oneReal = realBefore.find(p => p.real) || realBefore[0];
  r.Store.replaceNearbyPoints([{ ...oneReal, id: 'fresh-real', name: '新现实地点', real: true, world: 'reality' }], center);
  assert.strictEqual(r.Rewards.otherworldPoints().length, 80, 'replaceNearbyPoints 保留异世界打卡点');
  assert.strictEqual(r.Store.state.pointsDB.filter(p => p.world === 'otherworld').length, 80);
});

console.log('ALL EXPEDITION TESTS PASSED:', checks, 'checks');
