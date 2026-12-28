/* 异世界地图 + NPC 讨伐 + 酒馆 / 半径 / 版本自测(无浏览器): node tests/test_otherworld_map.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { runtime: baseRuntime, photo, DAY } = require('./helpers/sandbox.cjs');
const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }
const plain = v => JSON.parse(JSON.stringify(v));
const CENTER = { lat: 31.2335, lng: 121.4737 };
function runtime(initial) {
  const r = baseRuntime(initial);
  if (!(initial && Array.isArray(initial.pointsDB))) r.Rewards.ensureOtherworldPoints(r.Store.state.nearbyCenter || CENTER);
  return r;
}

// 1) 属性强度 = 攻×2 + 防×1 + 运×3；属性点可分配并决定属性强度；旧 v7 数据默认 0。
check('属性强度 = 攻×2 + 防×1 + 运×3；属性点分配即改变属性强度', () => {
  const r = runtime();
  assert.strictEqual(r.Store.state.version, 7);
  assert.strictEqual(r.Rewards.attributeStrength().total, 0);
  assert.deepStrictEqual(plain(r.Rewards.OTHERWORLD_RULES.attributeWeights), { atk: 2, def: 1, luck: 3 });
  r.Store.transaction(s => { s.experience = 300; }); // Lv4 → 3 点
  r.Rewards.allocateAttribute('atk');
  r.Rewards.allocateAttribute('def');
  r.Rewards.allocateAttribute('luck');
  const strength = r.Rewards.attributeStrength();
  assert.deepStrictEqual(plain({ atk: strength.atk, def: strength.def, luck: strength.luck }), { atk: 1, def: 1, luck: 1 });
  assert.strictEqual(strength.base, 1 * 2 + 1 * 1 + 1 * 3, '属性强度 = 2 + 1 + 3 = 6');
  assert.strictEqual(strength.total, 6);
  assert.strictEqual(r.Rewards.attributeStatus().strength.total, 6, '属性面板返回属性强度');
});

// 2) 盲打模糊提示：正确率 = 50% + 5%×运，封顶 95%；注入随机源可确定。
check('盲打提示正确率与运挂钩（50% + 5%×运，封顶 95%），提示文本随真话 / 反话切换', () => {
  const r = runtime();
  r.Store.transaction(s => { s.attributes = { atk: 20, def: 0, luck: 0 }; }); // 强度 40，肯定能打
  const small = r.Rewards.bosses().find(b => b.kind === 'small');
  let hint = r.Rewards.blindHint(small.id, { rng: () => 0.49 });
  assert.strictEqual(hint.accuracy, 0.5, '运 0 正确率 50%');
  assert.strictEqual(hint.truthWin, true);
  assert.strictEqual(hint.accurate, true);
  assert.strictEqual(hint.text, '感觉能打');
  hint = r.Rewards.blindHint(small.id, { rng: () => 0.5 });
  assert.strictEqual(hint.accurate, false, '50% 处反话');
  assert.strictEqual(hint.text, '悬');

  r.Store.transaction(s => { s.attributes = { atk: 0, def: 0, luck: 10 }; }); // 强度 30；正确率 95%
  hint = r.Rewards.blindHint(small.id, { rng: () => 0.94 });
  assert.strictEqual(hint.accuracy, 0.95);
  assert.strictEqual(hint.accurate, true);
  hint = r.Rewards.blindHint(small.id, { rng: () => 0.95 });
  assert.strictEqual(hint.accurate, false);

  r.Store.transaction(s => { s.attributes = { atk: 0, def: 0, luck: 50 }; }); // 封顶 95%
  assert.strictEqual(r.Rewards.blindHint(small.id, { rng: () => 0 }).accuracy, 0.95, '正确率封顶 95%');

  const weak = runtime();
  const smallWeak = weak.Rewards.bosses().find(b => b.kind === 'small');
  const falseHint = weak.Rewards.blindHint(smallWeak.id, { rng: () => 0 });
  assert.strictEqual(falseHint.truthWin, false);
  assert.strictEqual(falseHint.accurate, true);
  assert.strictEqual(falseHint.text, '悬', '打不过时正确提示为「悬」');
});

// 3) NPC 本地确定性派生：每个异世界打卡点 1 个（最多 160），带介绍 + 3–5 句轮换台词。
check('NPC 本地确定性派生：每个异世界打卡点 1 个（最多 160），含介绍 / 3-5 句轮换台词 / 类型分布稳定', () => {
  const r = runtime();
  const ow = r.Store.state.pointsDB.filter(p => p.world === 'otherworld');
  assert.strictEqual(ow.length, 80, '80 个异世界打卡点');
  const npcs = r.Rewards.npcs();
  assert.strictEqual(npcs.length, ow.length, '每个异世界打卡点 1 个 NPC');
  assert.strictEqual(new Set(npcs.map(n => n.id)).size, npcs.length, 'NPC id 唯一');
  npcs.forEach(n => {
    const p = ow.find(x => x.id === n.pointId);
    assert.ok(p, 'NPC 挂在异世界打卡点');
    assert.strictEqual(n.id, 'npc:' + p.id);
    assert.strictEqual(n.lat, p.lat);
    assert.strictEqual(n.lng, p.lng);
    assert.ok(['passerby', 'task', 'friend'].includes(n.type));
    assert.ok(n.name && n.line && n.typeName, '名字 / 台词 / 类型中文名齐全');
    assert.ok(n.intro && n.intro.includes('身份：') && n.intro.includes(n.role || ''), '每个 NPC 有身份 + 背景介绍');
    ['chat', 'task', 'friend'].forEach(k => {
      assert.ok(Array.isArray(n.lines[k]) && n.lines[k].length >= 3 && n.lines[k].length <= 5, k + ' 台词 3–5 句');
      assert.ok(n.lines[k].every(line => typeof line === 'string' && line.length > 4), k + ' 台词非空');
    });
  });
  const c = { passerby: 0, task: 0, friend: 0 };
  npcs.forEach(n => { c[n.type] += 1; });
  assert.ok(c.passerby > c.task && c.task > c.friend, '80 个点类型分布符合 60/30/10 趋势：' + JSON.stringify(c));

  const synthetic = runtime();
  synthetic.Store.transaction(s => {
    s.pointsDB = Array.from({ length: 200 }, (_, i) => ({
      id: 'synthetic-ow-' + i, name: '异世界地点' + i, cat: '景点', real: false, world: 'otherworld',
      lat: 31.2 + i * 0.00001, lng: 121.4, radius: 80, reward: 10
    }));
  });
  const many = synthetic.Rewards.npcs();
  assert.strictEqual(many.length, 160, '最多派生 160 个 NPC');
  const dist = { passerby: 0, task: 0, friend: 0 };
  many.forEach(n => { dist[n.type] += 1; });
  assert.strictEqual(dist.passerby + dist.task + dist.friend, 160);
  assert.ok(dist.passerby >= 70 && dist.passerby <= 125, '路人约 60%：' + JSON.stringify(dist));
  assert.ok(dist.task >= 25 && dist.task <= 80, '任务约 30%：' + JSON.stringify(dist));
  assert.ok(dist.friend >= 5 && dist.friend <= 35, '好友约 10%：' + JSON.stringify(dist));

  // 同地点同核心文案：重新加载稳定；改名不影响 NPC 名字 / 类型，显示名与介绍随地点更新。
  const id = ow[0].id, before = plain(r.Rewards.npcForPoint(id));
  const stable = n => plain({ id: n.id, pointId: n.pointId, type: n.type, typeName: n.typeName, name: n.name, role: n.role,
    lineCount: n.lines.chat.length, taskCount: n.lines.task.length, friendCount: n.lines.friend.length });
  assert.deepStrictEqual(plain(runtime().Rewards.npcForPoint(id)), before, '重新加载仍同文案');
  r.Store.transaction(s => { const p = s.pointsDB.find(p => p.id === id); p.name = '改过名的地点'; p.cat = '文化'; });
  assert.deepStrictEqual(stable(r.Rewards.npcForPoint(id)), stable(before), '改名 / 改类别不影响 NPC 名字、类型与台词数量');
  const renamed = r.Rewards.npcForPoint(id);
  assert.strictEqual(renamed.pointName, '改过名的地点', '地点显示名随地点更新');
  assert.ok(renamed.intro.includes('改过名的地点'), '介绍里的地名随地点更新');
  assert.strictEqual(r.Rewards.npcForPoint('not-an-otherworld-point'), null, '非异世界 / 不存在地点无 NPC');
});

// 4) 5 个 BOSS 定点：景点章 1 大 4 小；基础强度 2/4/6/9/18；只开景点章。
check('BOSS 定点 5 个（1 大 4 小），基础停留与强度 10/20/30/45/90 → 2/4/6/9/18', () => {
  const r = runtime();
  const bosses = r.Rewards.bossNpcs();
  assert.strictEqual(bosses.length, 5);
  assert.strictEqual(bosses.filter(b => b.kind === 'big').length, 1);
  assert.strictEqual(bosses.filter(b => b.kind === 'small').length, 4);
  assert.ok(bosses.every(b => b.chapter === '景点' && b.cat === '景点'));
  assert.deepStrictEqual(Array.from(bosses, b => b.id), Array.from(runtime().Rewards.bossNpcs(), b => b.id), '同地点库 BOSS 定点稳定');
  const big = bosses.find(b => b.kind === 'big');
  assert.strictEqual(big.baseMinutes, 90);
  assert.strictEqual(big.baseStrength, 18);
  assert.strictEqual(big.cooldownHours, 18);
  bosses.forEach(b => {
    assert.ok(b.intro && b.intro.includes('身份：'), 'BOSS 有身份介绍');
    assert.ok(Array.isArray(b.lines.boss) && b.lines.boss.length >= 3 && b.lines.boss.length <= 5, 'BOSS 有 3–5 句轮换台词');
  });
  const small = bosses.filter(b => b.kind === 'small');
  assert.deepStrictEqual(Array.from(small, b => b.baseMinutes), [10, 20, 30, 45]);
  assert.deepStrictEqual(Array.from(small, b => b.baseStrength), [2, 4, 6, 9]);
  assert.deepStrictEqual(Array.from(small, b => b.cooldownHours), [2, 4, 6, 9]);
  assert.strictEqual(r.Rewards.bossById(big.id).name, big.name);
  assert.strictEqual(r.Rewards.bossForPoint(big.pointId).id, big.id);
});

// 5) 战斗：挑战次数 → 系数 1 + 0.1×次（封顶 2.0），同系数拉长停留与冷却；有效强度 = 基础×系数 + floor(属性强度×0.2)。
check('BOSS 战斗：全节点解锁、停留 / 冷却随系数拉长、盲打随机与结算、打输扣 10% 最少 5、讨伐记录', () => {
  // 大 BOSS 未全点亮锁定；小 BOSS 无前置。
  const lock = runtime();
  const bigLock = lock.Rewards.bosses().find(b => b.kind === 'big');
  assert.strictEqual(bigLock.unlocked, false);
  assert.throws(() => lock.Rewards.startBattle(bigLock.id), /点亮本章全部节点/);
  assert.strictEqual(lock.Rewards.startBattle(lock.Rewards.bosses().find(b => b.kind === 'small').id).bossId.length > 0, true);

  // 打输：扣当前金币 10%（最少 5，不够扣到 0）、冷却 2 小时、记录讨伐、次数 +1。
  const r = runtime();
  const small = r.Rewards.bosses().find(b => b.kind === 'small' && b.baseMinutes === 10);
  r.Store.transaction(s => { s.points = 100; });
  let b = r.Rewards.startBattle(small.id);
  assert.strictEqual(b.stayMs, 10 * 60000, '首次停留 10 分钟');
  assert.strictEqual(b.coefficient, 1);
  assert.strictEqual(b.effectiveStrength, 2, '有效强度 = 2×1 + floor(0×0.2)');
  assert.throws(() => r.Rewards.settleBattle({ rng: () => 0 }), /停留时间尚未结束/);
  // 离开围栏作废：不记次数 / 冷却 / 扣钱 / 讨伐记录。
  const cancelled = r.Rewards.cancelBattle('left-range');
  assert.strictEqual(cancelled.cancelled, true);
  assert.strictEqual(r.Rewards.battleStatus(), null);
  assert.strictEqual(r.Store.state.points, 100);
  assert.deepStrictEqual(plain(r.Store.state.bossAttempts), {});
  assert.deepStrictEqual(plain(r.Store.state.huntLog), []);

  b = r.Rewards.startBattle(small.id);
  r.advance(Math.round(10 * 60000));
  const loss = r.Rewards.settleBattle({ rng: () => 0 });
  assert.strictEqual(loss.win, false);
  assert.strictEqual(loss.coinsLost, 10, '100 金币扣 10% = 10');
  assert.strictEqual(r.Store.state.points, 90);
  assert.strictEqual(loss.attempts, 1);
  assert.strictEqual(loss.cooldownUntil, r.now() + 2 * 3600 * 1000, '冷却基础 2 小时');
  assert.strictEqual(r.Store.state.huntLog.length, 1);
  assert.strictEqual(r.Store.state.huntLog[0].win, false);
  assert.strictEqual(r.Store.state.huntLog[0].bossId, small.id);
  assert.strictEqual(r.Store.state.huntLog[0].coinsLost, 10);
  assert.strictEqual(r.Rewards.huntLog()[0].bossName, small.name);
  assert.throws(() => r.Rewards.startBattle(small.id), /冷却中/);
  assert.strictEqual(r.Rewards.bossStatus(small.id).cooling, true);
  assert.strictEqual(r.Rewards.bossStatus(small.id).remainingCooldownMs, 2 * 3600 * 1000);

  // 冷却结束后再挑战：次数 1 → 系数 1.1，停留 11 分钟，冷却 2.2 小时。
  r.advance(2 * 3600 * 1000);
  const second = r.Rewards.startBattle(small.id);
  assert.strictEqual(second.coefficient, 1.1);
  assert.strictEqual(second.stayMs, Math.round(10 * 1.1 * 60000));
  assert.strictEqual(second.effectiveStrength, 2 * 1.1);
  r.advance(Math.round(10 * 1.1 * 60000));
  const loss2 = r.Rewards.settleBattle({ rng: () => 0 });
  assert.strictEqual(loss2.win, false);
  assert.strictEqual(loss2.coinsLost, 9, '90 金币扣 10% = 9');
  assert.strictEqual(loss2.cooldownUntil, r.now() + Math.round(2 * 1.1 * 3600 * 1000), '同系数拉长冷却');

  // 金币不够最少 5 时扣到 0。
  const poor = runtime();
  const pSmall = poor.Rewards.bosses().find(b => b.kind === 'small' && b.baseMinutes === 10);
  poor.Store.transaction(s => { s.points = 3; });
  const pb = poor.Rewards.startBattle(pSmall.id);
  poor.advance(pb.stayMs);
  const poorLoss = poor.Rewards.settleBattle({ rng: () => 0 });
  assert.strictEqual(poorLoss.coinsLost, 3);
  assert.strictEqual(poor.Store.state.points, 0);

  // 系数封顶 2.0。
  const capped = runtime();
  const cSmall = capped.Rewards.bosses().find(b => b.kind === 'small' && b.baseMinutes === 10);
  capped.Store.transaction(s => { s.bossAttempts = { [cSmall.id]: 20 }; });
  const cappedStart = capped.Rewards.startBattle(cSmall.id);
  assert.strictEqual(cappedStart.coefficient, 2, '系数封顶 2.0');
  assert.strictEqual(cappedStart.stayMs, 20 * 60000, '停留 = 10×2 = 20 分钟');
});

// 6) 战胜：盲打随机 random(0, 运×2) 计入有效属性强度；首杀小 BOSS 50/20/1；重复战胜不再发奖。
check('战胜结算：盲打随机计入有效属性强度，小 BOSS 首杀 +50 金币 +20 经验 +1 属性点，重复不再发奖', () => {
  const r = runtime();
  const small = r.Rewards.bosses().find(b => b.kind === 'small' && b.baseMinutes === 10);
  r.Store.transaction(s => { s.attributes = { atk: 5, def: 0, luck: 5 }; }); // 基础强度 10 + 5*3 = 25
  const strength = r.Rewards.attributeStrength();
  assert.strictEqual(strength.total, 25);
  const start = r.Rewards.startBattle(small.id);
  assert.strictEqual(start.effectiveStrength, 2 + Math.floor(25 * 0.2), '有效强度 = 2 + floor(5) = 7');
  r.advance(start.stayMs);
  const win = r.Rewards.settleBattle({ rng: () => 0.5 }); // 盲打随机 = 0.5 × (5×2) = 5
  assert.strictEqual(win.blindBonus, 5, '盲打随机 = 0.5 × 运×2');
  assert.strictEqual(win.heroStrength, 25);
  assert.strictEqual(win.playerStrength, 30);
  assert.strictEqual(win.win, true);
  assert.strictEqual(win.firstKill, true);
  assert.strictEqual(win.rewardCoins, 50);
  assert.strictEqual(win.rewardExp, 20);
  assert.strictEqual(win.rewardAttrPoints, 1);
  assert.strictEqual(win.coinsLost, 0);
  assert.strictEqual(r.Store.state.points, 50);
  assert.strictEqual(r.Store.state.experience, 20);
  assert.strictEqual(r.Store.state.attributeBonus, 1);
  assert.strictEqual(r.Rewards.bossStatus(small.id).defeated, true);
  assert.strictEqual(r.Store.state.bossClaimed[small.id], r.now());
  assert.strictEqual(r.Rewards.huntLog()[0].win, true);
  assert.strictEqual(r.Rewards.huntLog()[0].firstKill, true);

  const second = r.Rewards.startBattle(small.id);
  assert.strictEqual(second.coefficient, 1.1);
  r.advance(second.stayMs);
  const win2 = r.Rewards.settleBattle({ rng: () => 1 }); // 盲打最大 = 10
  assert.strictEqual(win2.win, true);
  assert.strictEqual(win2.firstKill, false);
  assert.strictEqual(win2.rewardCoins, 0);
  assert.strictEqual(win2.rewardExp, 0);
  assert.strictEqual(win2.rewardAttrPoints, 0);
  assert.strictEqual(r.Store.state.points, 50, '重复战胜不发金币');
  assert.strictEqual(r.Store.state.experience, 20);
  assert.strictEqual(r.Store.state.attributeBonus, 1);
  assert.strictEqual(r.Store.state.huntLog.length, 2);
});

// 7) 故事任务：任务 NPC 附近对话给 1 条一次性任务（目标是去指定异世界打卡点照片打卡），完成领 30 金币 +10 经验 +1 属性点并成为好友。
check('故事任务：附近对话领一次性任务 → 指定异世界打卡点照片打卡完成 → +30 金币 +10 经验 +1 属性点、NPC 成为好友', () => {
  const r = runtime();
  const taskNpc = r.Rewards.npcs().find(n => n.type === 'task');
  assert.ok(taskNpc, '异世界 NPC 里存在任务 NPC');
  const near = { location: { lat: taskNpc.lat, lng: taskNpc.lng } };
  assert.throws(() => r.Rewards.talkNpc(taskNpc.pointId), /定位/, '无定位不能对话');
  assert.throws(() => r.Rewards.talkNpc(taskNpc.pointId, { location: { lat: taskNpc.lat + 0.02, lng: taskNpc.lng } }), /半径/, '不在 NPC 半径内不能对话');
  const first = r.Rewards.talkNpc(taskNpc.pointId, near);
  assert.strictEqual(first.action, 'task-given');
  assert.strictEqual(first.npc.id, taskNpc.id);
  assert.ok(first.task && first.task.state === 'active');
  assert.strictEqual(first.task.npcId, taskNpc.id);
  assert.notStrictEqual(first.task.targetPointId, taskNpc.pointId, '目标是指定的另一处真实地点');
  assert.strictEqual(first.friend, null);
  const target = r.Store.state.pointsDB.find(p => p.id === first.task.targetPointId);
  assert.ok(target && target.world === 'otherworld', '任务目标是异世界打卡点');
  assert.strictEqual(first.intro, taskNpc.intro, '对话返回 NPC 介绍');
  assert.notStrictEqual(first.line, r.Rewards.talkNpc(taskNpc.pointId, near).line, '重复对话轮换台词');

  const second = r.Rewards.talkNpc(taskNpc.pointId, near);
  assert.strictEqual(second.action, 'task-active');
  assert.strictEqual(second.task.targetPointId, first.task.targetPointId, '重复对话不换目标');
  assert.strictEqual(Object.keys(r.Store.state.storyTasks).length, 1, '一次性任务只建一条');

  const before = r.Rewards.attributeStatus();
  const res = r.Rewards.doCheckin(target, photo(r, target, 'story-task-photo'));
  assert.strictEqual(res.storyReward, 30, '故事任务 +30 金币');
  assert.strictEqual(res.storyExp, 10, '故事任务 +10 经验');
  assert.strictEqual(res.storyAttrPoints, 1, '故事任务 +1 属性点');
  assert.strictEqual(res.storyDone.length, 1);
  assert.strictEqual(res.storyDone[0].npcId, taskNpc.id);
  assert.deepStrictEqual(Array.from(res.newFriends), [taskNpc.id]);
  const after = r.Rewards.attributeStatus();
  assert.strictEqual(after.bonus, before.bonus + 1, '奖励属性点入账');
  assert.strictEqual(after.earned, before.earned + 1, '累计可得属性点 +1');
  assert.strictEqual(after.free, before.free + 1, '可用属性点 +1');
  assert.ok(after.free >= 1);
  const st = r.Store.state;
  assert.ok(st.friends[taskNpc.id], 'NPC 成为好友');
  assert.strictEqual(st.friends[taskNpc.id].strength, 10, '好友伙伴强度初值 10');
  assert.strictEqual(r.Rewards.storyTasks()[0].state, 'done');
  assert.strictEqual(r.Rewards.friendsList().length, 1);
  // 奖励属性点可实际分配：加攻 1 点 → 属性强度 +2。
  const beforeAlloc = r.Rewards.attributeStrength();
  r.Rewards.allocateAttribute('atk');
  assert.strictEqual(r.Rewards.attributeStrength().base, beforeAlloc.base + 2, '故事任务属性点可用于加攻');

  const third = r.Rewards.talkNpc(taskNpc.pointId, near);
  assert.ok(third.friend, '再次对话已是好友');
  assert.strictEqual(third.task.done, true);
  r.advance(DAY);
  const repeat = r.Rewards.doCheckin(target, photo(r, target, 'story-task-photo-2'));
  assert.strictEqual(repeat.storyReward, 0, '已完成故事任务不重复发奖');
  assert.strictEqual(repeat.storyDone.length, 0);
  assert.strictEqual(Object.keys(r.Store.state.friends).length, 1);

  // 路人 NPC 只对话、不给任务。
  const passerby = r.Rewards.npcs().find(n => n.type === 'passerby');
  const chat = r.Rewards.talkNpc(passerby.pointId, { location: { lat: passerby.lat, lng: passerby.lng } });
  assert.strictEqual(chat.task, null);
  assert.ok(chat.line.length > 0 && chat.intro && chat.intro.includes('身份：'));
  // 非异世界 / 不存在地点不能对话。
  assert.throws(() => r.Rewards.talkNpc('missing-point'), /NPC/);
});

// 8) 好友同行：完成故事任务后可带 1 位，同行时属性强度 + 伙伴强度 10；可取消；非法同行被拒绝。
check('好友同行：完成故事任务后可带 1 位，属性强度 + 伙伴强度 10，可取消', () => {
  const r = runtime();
  const taskNpc = r.Rewards.npcs().find(n => n.type === 'task');
  const first = r.Rewards.talkNpc(taskNpc.pointId, { location: { lat: taskNpc.lat, lng: taskNpc.lng } });
  const target = r.Store.state.pointsDB.find(p => p.id === first.task.targetPointId);
  r.Rewards.doCheckin(target, photo(r, target, 'story-friend-photo'));
  r.Store.transaction(s => { s.attributes = { atk: 1, def: 2, luck: 1 }; }); // 2 + 2 + 3 = 7
  const base = r.Rewards.attributeStrength();
  assert.strictEqual(base.base, 7);
  assert.strictEqual(base.companionStrength, 0);
  const joined = r.Rewards.setCompanion(taskNpc.id);
  assert.strictEqual(joined.companion, taskNpc.id);
  assert.strictEqual(joined.companionStrength, 10);
  const withFriend = r.Rewards.attributeStrength();
  assert.strictEqual(withFriend.companion, taskNpc.id);
  assert.strictEqual(withFriend.total, 17, '同行时属性强度 + 伙伴强度 10');
  assert.strictEqual(r.Rewards.attributeStatus().strength.total, 17, '属性面板显示含伙伴强度的属性强度');

  const cleared = r.Rewards.setCompanion('');
  assert.strictEqual(cleared.companion, '');
  assert.strictEqual(r.Rewards.attributeStrength().total, 7);
  assert.throws(() => r.Rewards.setCompanion('npc:not-a-friend'), /故事任务/);
  const passerby = r.Rewards.npcs().find(n => n.type === 'passerby');
  assert.throws(() => r.Rewards.setCompanion(passerby.id), /故事任务/);
  // 未完成故事任务的任务 NPC 也不能同行。
  const other = runtime();
  const otherTask = other.Rewards.npcs().find(n => n.type === 'task');
  assert.throws(() => other.Rewards.setCompanion(otherTask.id), /故事任务/);
});

// 9) state 仍 version 7：新字段默认值、旧数据补齐、导出 / 导入覆盖、非法备份被拒绝、清空重置。
check('state 仍 version 7：新字段默认值 / 旧数据补齐 / 导出导入 / 非法备份拒绝 / 清空重置', () => {
  const old = runtime({ version: 7, points: 88, experience: 0 });
  const s = old.Store.state;
  assert.strictEqual(s.version, 7);
  assert.strictEqual(s.battle, null);
  assert.deepStrictEqual(plain(s.bossAttempts), {});
  assert.deepStrictEqual(plain(s.bossClaimed), {});
  assert.deepStrictEqual(plain(s.bossCooldown), {});
  assert.deepStrictEqual(plain(s.huntLog), []);
  assert.deepStrictEqual(plain(s.storyTasks), {});
  assert.deepStrictEqual(plain(s.friends), {});
  assert.deepStrictEqual(plain(s.npcTalks), {});
  assert.strictEqual(s.companion, '');
  assert.strictEqual(s.attributeBonus, 0);
  assert.strictEqual(old.Rewards.attributeStrength().total, 0);

  // 真实走一遍故事任务 + 小 BOSS 战斗后导出 / 导入。
  const r = runtime();
  const taskNpc = r.Rewards.npcs().find(n => n.type === 'task');
  const talk = r.Rewards.talkNpc(taskNpc.pointId, { location: { lat: taskNpc.lat, lng: taskNpc.lng } });
  const target = r.Store.state.pointsDB.find(p => p.id === talk.task.targetPointId);
  r.Rewards.doCheckin(target, photo(r, target, 'backup-story-photo'));
  r.Rewards.setCompanion(taskNpc.id);
  const small = r.Rewards.bosses().find(b => b.kind === 'small');
  r.Store.transaction(st => {
    st.attributes = { atk: 5, def: 0, luck: 0 }; st.points = 20;
    // 本测试只验证 state 新字段随备份往返，清掉照片引用以走无照片备份 JSON。
    st.checkins = []; st.souvenirs = {}; st.media = [];
    st.achievement.visited = {}; st.achievement.usedPhotos = {};
  });
  const started = r.Rewards.startBattle(small.id);
  const backup = r.Store.exportBackup();
  assert.deepStrictEqual(plain(backup.media), [], '无照片备份');
  assert.ok(backup.state.battle && backup.state.battle.bossId === small.id, '导出包含进行中的挑战');
  assert.ok(backup.state.friends[taskNpc.id], '导出包含好友');
  assert.strictEqual(backup.state.companion, taskNpc.id);
  assert.strictEqual(backup.state.storyTasks[taskNpc.id].state, 'done');
  const imported = runtime();
  imported.Store.importBackup(JSON.parse(JSON.stringify(backup)));
  assert.strictEqual(imported.Store.state.version, 7);
  assert.strictEqual(imported.Rewards.battleStatus().bossId, small.id);
  assert.strictEqual(imported.Store.state.companion, taskNpc.id);
  assert.strictEqual(imported.Rewards.attributeStrength().companionStrength, 10);
  assert.strictEqual(imported.Rewards.friendsList().length, 1);
  assert.strictEqual(imported.Rewards.storyTasks()[0].done, true);
  assert.strictEqual(imported.Store.state.friends[taskNpc.id].strength, 10);
  assert.strictEqual(started.stayMs > 0, true);

  const bads = [
    b => { b.state.bossAttempts = []; },
    b => { b.state.bossClaimed = { [small.id]: -1 }; },
    b => { b.state.bossCooldown = { [small.id]: 'soon' }; },
    b => { b.state.huntLog = [{ bossId: 'x', win: 'yes', ts: 1 }]; },
    b => { b.state.storyTasks = { [taskNpc.id]: { state: 'active' } }; },
    b => { b.state.friends = { [taskNpc.id]: { id: 3 } }; },
    b => { b.state.companion = 123; },
    b => { b.state.attributeBonus = -2; },
    b => { b.state.battle = { bossId: 'x' }; },
    b => { b.state.npcTalks = []; }
  ];
  bads.forEach((mutate, i) => {
    const bad = JSON.parse(JSON.stringify(backup));
    mutate(bad);
    assert.throws(() => runtime().Store.importBackup(bad), /备份/, '非法新字段备份被拒绝 #' + i);
  });

  imported.Store.clearHistory();
  assert.strictEqual(imported.Store.state.version, 7);
  assert.strictEqual(imported.Store.state.battle, null);
  assert.deepStrictEqual(plain(imported.Store.state.bossAttempts), {});
  assert.deepStrictEqual(plain(imported.Store.state.huntLog), []);
  assert.deepStrictEqual(plain(imported.Store.state.storyTasks), {});
  assert.deepStrictEqual(plain(imported.Store.state.friends), {});
  assert.strictEqual(imported.Store.state.companion, '');
  assert.strictEqual(imported.Store.state.attributeBonus, 0);
});

// 10) 页面 / 文档接缝：地图模式切换（MapLibre 懒加载 + 兜底）、酒馆、半径 5km / 240、V1.3.1 版本。
check('地图切换 / 酒馆 / 半径 5km + 240 / V1.3.1 版本与文档接缝', () => {
  const index = read('index.html');
  const mapJs = read('js/map.js');
  const appJs = read('js/app.js');
  const community = read('js/community.js');
  const poi = read('js/poi.js');
  const readme = read('README.md');
  const gradle = read('android/app/build.gradle');
  const shadcnDoc = read('docs/界面美化-shadcn.md');

  assert.ok(index.includes('id="btn-map-mode"'), '首页地图有一键切换按钮');
  assert.ok(index.indexOf('id="btn-map-mode"') < index.indexOf('id="checkin-panel"'), '切换按钮在首页地图内');
  assert.ok(/class="tab[^"]*" data-view="map"/.test(index), '不新增页签');
  assert.ok(index.includes('id="battle-modal"') && index.includes('id="npc-modal"'), '战斗 / NPC 对话弹窗存在');
  assert.ok(index.includes('id="panel-actions"') && index.includes('id="btn-challenge"'), '打卡面板含挑战入口');
  assert.ok(index.includes('id="btn-panel-nav"'), '打卡面板含「导航」按钮');
  assert.ok(index.includes('id="npc-intro"') && index.includes('id="btn-npc-nav"'), 'NPC 弹窗含介绍与「导航」按钮');
  assert.ok(index.includes('id="battle-intro"') && index.includes('id="btn-battle-nav"'), 'BOSS 弹窗含身份介绍与导航');
  assert.ok(index.includes('id="tavern-panels"') && index.includes('id="tavern-bounty"') && index.includes('id="tavern-regulars"'), '酒馆三块容器存在');

  assert.ok(/maplibre-gl/.test(mapJs) && /maplibre-gl-leaflet/.test(mapJs), 'MapLibre GL JS + @maplibre/maplibre-gl-leaflet');
  assert.ok(/tiles\.openfreemap\.org/.test(mapJs) && /OpenFreeMap/.test(mapJs) && /Data from OpenStreetMap/.test(mapJs), 'OpenFreeMap 矢量瓦片 + attribution');
  assert.ok(/getContext\(['"]webgl/.test(mapJs) && /otherworld-fallback/.test(mapJs), 'WebGL 检测与 CSS 滤镜兜底');
  assert.ok(/function otherworldStyle/.test(mapJs) && /background-color/.test(mapJs), '自定义 style JSON');
  assert.ok(/function otherworldNameExpr/.test(mapJs) && mapJs.includes('霜语') && mapJs.includes('风渡'), '架空地名按 feature id 派生');
  assert.ok(!/name:zh/.test(mapJs) && !/\[get',\s*'name'\]/.test(mapJs), '异世界 style 不读真实地名 / 路名');
  assert.ok(mapJs.includes("'source-layer': 'transportation'") && /road-casing/.test(mapJs), '保留真实路网几何');
  assert.ok(mapJs.includes("'ow-pin-") || mapJs.includes('otherworldPinIcon'), '异世界地图使用专版图钉');
  assert.ok(mapJs.includes('ow-npc-passerby') && mapJs.includes('ow-boss-big'), 'NPC / BOSS 使用专版素材');
  assert.ok(!/otherworld-deco/.test(mapJs), '已去掉遮挡的 deco 图标条');
  assert.ok(/ensureOtherworldPoints/.test(appJs) && /function mapPoints/.test(appJs), '生成入口挂定位 / 网络刷新之后');
  assert.ok(/mapPoints\(\)/.test(appJs) && /talkNpc\(pointId, \{ location: Geo\.loc \}\)/.test(appJs), '模式隔离打卡点 & app 传 Geo.loc 校验 NPC 对话');
  const css = read('css/style.css');
  assert.match(css, /\.leaflet-bottom\.leaflet-left\{margin-bottom:300px !important;margin-left:10px !important\}/, 'zoom 控件上移到 300px');
  assert.ok(mapJs.includes("L.control.zoom({ position: 'bottomleft' })"), 'zoom 仍保持 bottomleft');
  assert.ok(/ensureMaplibre/.test(mapJs) && /loadScriptOnce/.test(mapJs), '切异世界时才懒加载');
  assert.ok(!/setMode\(.*gcj/i.test(mapJs) && /!otherworldActive/.test(mapJs), '异世界矢量底图不做 GCJ 转换');
  assert.ok(/function setMode/.test(mapJs) && /setOtherworldNpcs/.test(mapJs), '异世界 NPC 叠加层');

  assert.ok(community.includes('酒馆') && community.includes('悬赏板') && community.includes('常客') && community.includes('故事墙'), '酒馆词条与三块');
  assert.ok(community.includes('故事任务') && community.includes('讨伐记录') && community.includes('我的冒险手记'), '故事任务 / 讨伐记录 / 词条表');
  assert.ok(/setMapMode/.test(community) && /setMapMode\(mapMode\)/.test(appJs), '现实 / 异世界模式联动旅迹与酒馆');

  assert.ok(/const QUERY_RADIUS = 5000;/.test(poi), '拉取半径 5000m');
  assert.ok(/loadAround\(base, 240, opts\)/.test(appJs), '拉取上限 240');
  assert.ok(/5 km/.test(appJs), '说明文字同步 5 km');

  assert.ok(/V1\.4\.0/.test(readme), 'README 对外版本 V1.4.0');
  assert.ok(/QUERY_RADIUS|5 ?km|5 ?公里/.test(readme), 'README 提及扩大半径');
  assert.match(gradle, /versionCode\s+10\b/, 'Android versionCode 10');
  assert.match(gradle, /versionName\s+['"]1\.4\.0['"]/, 'Android versionName 1.4.0');
  assert.ok(/6 条/.test(readme), 'README 修正发现 6 条');
  assert.ok(/6 条/.test(shadcnDoc), '界面美化文档修正发现 6 条');
  const sw = read('sw.js');
  assert.ok(sw.includes("'./js/map.js'") && sw.includes("'./js/community.js'"), 'sw.js 缓存清单含地图 / 酒馆模块');
  const owFiles = fs.readdirSync(path.join(ROOT, 'assets/pixel/otherworld')).filter(f => f.endsWith('.png'));
  assert.strictEqual(owFiles.length, 31, '异世界专版素材 31 张');
  ['ow-pin-scenic.png', 'ow-pin-food.png', 'ow-pin-sport.png', 'ow-pin-study.png', 'ow-pin-shopping.png',
    'ow-pin-coffee.png', 'ow-pin-culture.png', 'ow-pin-fun.png', 'ow-pin-transit.png', 'ow-pin-nature.png',
    'ow-npc-passerby.png', 'ow-npc-task.png', 'ow-npc-friend.png', 'ow-boss-big.png', 'ow-boss-small.png',
    'ow-tab-tavern.png', 'ow-landmark-capital.png', 'ow-landmark-town.png', 'ow-landmark-temple.png',
    'ow-landmark-ruin.png', 'ow-landmark-forest.png', 'ow-landmark-lake.png', 'ow-landmark-camp.png'
  ].forEach(f => {
    assert.ok(sw.includes("'./assets/pixel/otherworld/" + f + "'"), 'sw.js 缓存 ' + f);
  });
});

// 11) 异世界类别叫法 / 图钉映射 / 架空地图名称：10 类齐全且互不重复。
check('异世界类别叫法 / 图钉映射齐全；架空地图无真实地名', () => {
  const r = runtime();
  const names = r.Rewards.OTHERWORLD_CAT_NAMES;
  const cats = ['景点', '美食', '运动', '学习', '购物', '咖啡', '文化', '娱乐', '交通', '自然'];
  assert.deepStrictEqual(Object.keys(names).sort(), cats.slice().sort());
  assert.strictEqual(new Set(Object.values(names)).size, 10, '10 类异世界叫法互不重复');
  cats.forEach(cat => {
    assert.ok(typeof r.Rewards.otherworldCatName(cat) === 'string' && r.Rewards.otherworldCatName(cat).length > 0);
    const icon = r.Rewards.otherworldPinIcon(cat);
    assert.ok(/^ow-pin-/.test(icon), cat + ' 映射到异世界专版图钉');
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/pixel/otherworld/' + icon + '.png')), icon + '.png 存在');
  });
  const mapJs = read('js/map.js');
  const styleStart = mapJs.indexOf('function otherworldStyle');
  const styleEnd = mapJs.indexOf('function hasWebGL');
  const styleSrc = mapJs.slice(styleStart, styleEnd);
  assert.ok(!/name:zh/.test(styleSrc), 'otherworldStyle 不引用真实地名');
  assert.ok(/road-casing/.test(styleSrc) && /road-fill/.test(styleSrc) && /transportation/.test(styleSrc), '保留路网几何');
  assert.ok(/otherworldNameExpr/.test(styleSrc), '地名表达式派生架空名');
});

// 12) 异世界打卡点生成：80 个 / 10 类各 8 个 / 5 km 内 / 架空名 / 避开现实 POI / 固定落库 / 同区同结果。
check('异世界打卡点：80 个 10 类、5 km 内架空名、避开现实 POI、写入 pointsDB 固定且同区同结果', () => {
  const r = baseRuntime();
  const center = { lat: 31.2335, lng: 121.4737 };
  const realBefore = r.Store.state.pointsDB.filter(p => p.world !== 'otherworld');
  const generated = r.Rewards.ensureOtherworldPoints(center);
  assert.strictEqual(generated.length, 80, '生成 80 个');
  assert.strictEqual(r.Rewards.otherworldPoints().length, 80, '写入 state.pointsDB');
  const cats = ['景点', '美食', '运动', '学习', '购物', '咖啡', '文化', '娱乐', '交通', '自然'];
  const byCat = {};
  const names = new Set();
  generated.forEach(p => {
    assert.strictEqual(p.world, 'otherworld', 'world 标记');
    assert.strictEqual(p.real, false, '不是现实地点');
    assert.ok(cats.includes(p.cat), '10 类别之一');
    byCat[p.cat] = (byCat[p.cat] || 0) + 1;
    assert.ok(r.Geo.distanceMeters(center, p) <= 5000, '5 km 内：' + r.Geo.distanceMeters(center, p));
    assert.ok(/^[\u4e00-\u9fff]{2,}/.test(p.name) && !/现实|上海|人民/.test(p.name), '架空名字：' + p.name);
    names.add(p.name);
    realBefore.forEach(rp => {
      const d = r.Geo.distanceMeters(p, rp);
      assert.ok(d > Math.max(60, Number(rp.radius) || 0), '避开现实 POI：' + p.name + ' vs ' + rp.name);
    });
    assert.strictEqual(r.Store.normalizePoint(p).world, 'otherworld', 'normalizePoint 兼容 world');
  });
  assert.deepStrictEqual(cats.map(c => byCat[c]), cats.map(() => 8), '10 类别各 8 个');
  assert.strictEqual(names.size, 80, '80 个名字互不重复');
  assert.strictEqual(r.Store.state.pointsDB.filter(p => p.world !== 'otherworld').length, realBefore.length, '现实地点库保留');

  // 同区同结果且已生成后不重随：删除重建 / 直接再调都一样。
  const snapshot = plain(generated.map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, cat: p.cat })));
  r.Rewards.ensureOtherworldPoints(center);
  assert.deepStrictEqual(plain(r.Rewards.otherworldPoints().map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, cat: p.cat }))), snapshot, '再次调用不重随');
  r.Store.transaction(s => { s.pointsDB = s.pointsDB.filter(p => p.world !== 'otherworld'); });
  r.Rewards.ensureOtherworldPoints(center);
  assert.deepStrictEqual(plain(r.Rewards.otherworldPoints().map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, cat: p.cat }))), snapshot, '同区重建结果一致');

  // 现实图鉴册仍按 real 地点；异世界图鉴按 world === otherworld 景点。
  const owSights = generated.filter(p => p.cat === '景点');
  assert.strictEqual(r.Rewards.otherworldCodex().find(b => b.cat === '景点').total, 8, '异世界图鉴景点册 = 8 个异世界景点');
  assert.strictEqual(r.Rewards.otherworldCodex().find(b => b.cat === '景点').items.every(it => owSights.some(p => p.id === it.id)), true);
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').total, realBefore.filter(p => p.cat === '景点').length, '现实图鉴册仍按 real 地点');
});

// 13) 异世界地图：去掉遮挡的 deco 图标条；道路名用道路后缀；空白区块派生区块名。
check('异世界地图：无 deco 图标条；道路名用道路后缀；空白区块派生区块名', () => {
  const mapJs = read('js/map.js');
  const css = read('css/style.css');
  assert.ok(!/otherworld-deco/.test(mapJs), 'map.js 不再有 otherworld-deco 图标条');
  assert.ok(!/otherworld-deco/.test(css), 'style.css 无 otherworld-deco');
  assert.ok(/OTHERWORLD_ROAD_SUFFIXES/.test(mapJs) && /大道/.test(mapJs) && /小径/.test(mapJs), '道路名用道路后缀词表');
  assert.ok(/otherworldDistrictFeatures/.test(mapJs) && /ow-districts/.test(mapJs), '空白区块派生区块名');
});

// 14) 酒馆页签与浅色主题像素素材：按模式 / 主题切换，并进入离线缓存。
check('酒馆页签 / 浅色主题像素素材：按地图模式与 data-theme 切换且入缓存', () => {
  const appJs = read('js/app.js');
  const themeJs = read('js/theme.js');
  const index = read('index.html');
  const px = read('js/pixel-icons.js');
  const sw = read('sw.js');
  assert.ok(fs.existsSync(path.join(ROOT, 'assets/pixel/otherworld/ow-tab-tavern.png')), '酒馆页签素材存在');
  assert.ok(fs.existsSync(path.join(ROOT, 'assets/pixel/theme-light.png')), '浅色主题素材存在');
  assert.ok(px.includes("'ow-tab-tavern'"), 'PixelIcons 收录 ow-tab-tavern');
  assert.ok(appJs.includes('ow-tab-tavern') && appJs.includes('tab-social-icon'), '异世界模式切酒馆页签图标');
  assert.ok(appJs.includes('sparkle') && appJs.includes('assets/pixel/stardust.png'), '切回现实恢复星尘');
  assert.ok(themeJs.includes('assets/pixel/theme-light.png') && themeJs.includes('assets/pixel/crescent-moon.png'), '主题按钮按 data-theme 切图标');
  assert.ok(index.includes('id="btn-theme-icon"') && index.includes('id="tab-social-icon"'), 'index 标出主题 / 页签图标节点');
  assert.ok(sw.includes("'./assets/pixel/theme-light.png'") && sw.includes("'./assets/pixel/otherworld/ow-tab-tavern.png'"), 'sw.js 缓存新素材');
  const css = read('css/shadcn.css');
  assert.ok(!/html\[data-theme="light"\] \.theme-toggle__icon\{filter:/.test(css), '浅色主题不再用 filter 把日轮染黑');
});

// 15) 异世界地名 / 道路 / 区块 / 打卡点词表扩为 2 倍。
check('异世界地名 / 道路 / 区块 / 打卡点词表扩为 2 倍', () => {
  const mapJs = read('js/map.js');
  const rewardsJs = read('js/rewards.js');
  const countArr = (src, name) => {
    const m = src.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];'));
    assert.ok(m, '找到 ' + name);
    return (m[1].match(/'[^']+'/g) || []).length;
  };
  assert.ok(countArr(mapJs, 'OTHERWORLD_PREFIXES') >= 24, '地名前缀 ≥24');
  assert.ok(countArr(mapJs, 'OTHERWORLD_PLACE_SUFFIXES') >= 24, '地名后缀 ≥24');
  assert.ok(countArr(mapJs, 'OTHERWORLD_ROAD_SUFFIXES') >= 16, '道路后缀 ≥16');
  assert.ok(countArr(mapJs, 'OTHERWORLD_DISTRICT_SUFFIXES') >= 16, '区块后缀 ≥16');
  assert.ok(countArr(rewardsJs, 'OW_NAME_PREFIX') >= 80, '打卡点前缀 ≥80');
  const suffixBlock = rewardsJs.match(/const OW_NAME_SUFFIX = \{([\s\S]*?)\n  \};/);
  assert.ok(suffixBlock, '找到 OW_NAME_SUFFIX');
  const rows = suffixBlock[1].split('\n').filter(l => /^\s*'/.test(l));
  assert.strictEqual(rows.length, 10, '10 类后缀齐全');
  rows.forEach(row => {
    const arrPart = row.slice(row.indexOf(':'));
    assert.ok((arrPart.match(/'[^']+'/g) || []).length >= 12, '每类后缀 ≥12: ' + row.slice(0, 16));
  });
});

// 16) 异世界区块分档（王都 / 集镇 / 荒野）+ 地标像素建筑图标 + 切回现实清理。
check('异世界区块按打卡点密度分档并显示地标建筑，切回现实清理', () => {
  const mapCode = read('js/map.js');
  const sandbox = { console, Math, JSON, Number, String, Array, Object, Map, Set, RegExp, Date, parseInt, parseFloat, isFinite, isNaN };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.runInNewContext(mapCode, sandbox, { filename: 'js/map.js' });
  const MV = sandbox.MapView;
  assert.ok(typeof MV.otherworldDistrictFeatures === 'function' && typeof MV.otherworldDistrictTier === 'function', '导出区块分档函数');
  assert.strictEqual(MV.otherworldDistrictTier(4).key, 'capital');
  assert.strictEqual(MV.otherworldDistrictTier(4).label, '王都');
  assert.strictEqual(MV.otherworldDistrictTier(1).key, 'town');
  assert.strictEqual(MV.otherworldDistrictTier(3).label, '集镇');
  assert.strictEqual(MV.otherworldDistrictTier(0).key, 'wild');
  assert.strictEqual(MV.otherworldDistrictTier(0).label, '荒野');

  const center = { lat: 31.2335, lng: 121.4737 };
  const latStep = 0.012, lngStep = 0.014;
  const ci = Math.floor(center.lat / latStep), cj = Math.floor(center.lng / lngStep);
  const cellLat = (ci + 0.5) * latStep, cellLng = (cj + 0.5) * lngStep;
  const pts = [
    { world: 'otherworld', lat: cellLat, lng: cellLng },
    { world: 'otherworld', lat: cellLat + 0.001, lng: cellLng },
    { world: 'otherworld', lat: cellLat - 0.001, lng: cellLng },
    { world: 'otherworld', lat: cellLat, lng: cellLng + 0.001 },
    { world: 'otherworld', lat: cellLat, lng: cellLng + lngStep }
  ];
  const feats = MV.otherworldDistrictFeatures(center, pts);
  assert.strictEqual(feats.length, 25, '5×5 区块共 25 个');
  const capital = feats.find(f => f.properties.count >= 4);
  assert.ok(capital && capital.properties.tier === 'capital', '≥4 个打卡点为王都');
  assert.strictEqual(capital.properties.label, '王都·' + capital.properties.name, '显示「王都·区块名」');
  const towns = feats.filter(f => f.properties.tier === 'town');
  assert.strictEqual(towns.length, 1, '仅相邻 1 点区块为集镇');
  assert.ok(towns[0].properties.count >= 1 && towns[0].properties.count <= 3);
  assert.ok(towns[0].properties.label.startsWith('集镇·'), '显示「集镇·区块名」');
  const wild = feats.filter(f => f.properties.tier === 'wild');
  assert.strictEqual(wild.length, 23, '其余 0 点区块为荒野');
  assert.ok(wild.every(f => f.properties.count === 0 && f.properties.label.startsWith('荒野·')), '显示「荒野·区块名」');
  const allowed = ['ow-landmark-capital', 'ow-deco-castle', 'ow-deco-tower',
    'ow-landmark-town', 'ow-deco-tavern', 'ow-deco-windmill', 'ow-deco-signpost',
    'ow-landmark-forest', 'ow-landmark-lake', 'ow-landmark-ruin', 'ow-landmark-temple', 'ow-landmark-camp',
    'ow-deco-forest', 'ow-deco-compass', 'ow-deco-moon'];
  feats.forEach(f => {
    assert.ok(allowed.includes(f.properties.icon), '地标图标来自 ow-deco-* / ow-landmark-*：' + f.properties.icon);
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/pixel/otherworld/' + f.properties.icon + '.png')), f.properties.icon + '.png 存在');
  });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(MV.otherworldDistrictFeatures(center, pts))), JSON.parse(JSON.stringify(feats)), '同输入确定性派生');
  assert.ok(/gl\.addSource\('ow-districts'/.test(mapCode) && /ow-district-labels/.test(mapCode), 'MapLibre GeoJSON source + symbol layer');
  assert.ok(/renderOtherworldDistrictMarkers/.test(mapCode) && /ow-district-marker/.test(mapCode), 'Leaflet 地标建筑 marker');
  assert.ok(/clearOtherworldDistricts/.test(mapCode) && /map\.off\('moveend'/.test(mapCode), '切回现实清理地标与监听');
  assert.ok(/map\.getZoom\(\)\s*<\s*14/.test(mapCode), '缩小时不铺 25 个地标建筑图标（去掉扎堆图标 bug）');
  assert.ok(/tab-flip/.test(read('js/app.js')) && /@keyframes tab-flip/.test(read('css/style.css')), '旅迹↔酒馆 切换翻转动画');
  assert.ok(/building-outline/.test(mapCode) && /road-track/.test(mapCode) && /water-edge/.test(mapCode) && /mountain-peaks/.test(mapCode), '地图元素更丰富：建筑描边 / 小径 / 水边 / 山峰');
  assert.ok(/landcoverColor/.test(mapCode) && /landuseColor/.test(mapCode), '地表按 class 上色');
  assert.ok(/poi-labels/.test(mapCode) && /OTHERWORLD_SHOP_SUFFIXES/.test(mapCode) && /building-3d/.test(mapCode), '建筑物 / 店铺名更丰富');
  assert.ok(((mapCode.match(/const OTHERWORLD_SHOP_SUFFIXES = \[([\s\S]*?)\];/) || [,''])[1].match(/'[^']+'/g) || []).length >= 24, '店铺后缀 ≥24（×2）');
  assert.ok(/OTHERWORLD_POI_CLASS_SUFFIX/.test(mapCode) && /restaurant: '酒楼'/.test(mapCode), '店铺名按 OSM poi class 对到异世界叫法（不跟现实脱节）');
  assert.ok(/filter: \['match', \['get', 'class'\], Object\.keys\(OTHERWORLD_POI_CLASS_SUFFIX\)/.test(mapCode), 'poi 标签只画已知 class');
  assert.ok(mapCode.indexOf("id: 'road-minor-casing'") < mapCode.indexOf("id: 'road-fill'"), '所有道路描边先画、填色后画（路口不出现描边压主干填色的接缝）');
});

// 17) 异世界随机事件：触发率 / 好事率只按「运」的属性强度，60s 冷却，写 state 记录。
check('异世界随机事件按运属性强度触发 / 冷却 / 记录', () => {
  const r = runtime();
  assert.strictEqual(typeof r.Rewards.maybeOtherworldLuckEvent, 'function');
  assert.strictEqual(r.Rewards.luckEventChance(0), 0.05);
  assert.ok(r.Rewards.luckEventChance(10) > r.Rewards.luckEventChance(0), '运越高触发率越高');
  assert.ok(Math.abs(r.Rewards.luckEventChance(100) - 0.3) < 1e-9, '触发率封顶 30%');
  const seq = [0, 0, 0]; let i = 0;
  const ev = r.Rewards.maybeOtherworldLuckEvent({ rng: () => seq[Math.min(i++, seq.length - 1)], now: 1000 });
  assert.strictEqual(ev.triggered, true);
  assert.strictEqual(ev.name, '林间宝箱');
  assert.strictEqual(r.Store.state.points, 5, '好事件加金币');
  assert.strictEqual(r.Rewards.luckEventLog().length, 1);
  assert.strictEqual(r.Store.state.luckEventAt, 1000);
  const again = r.Rewards.maybeOtherworldLuckEvent({ rng: () => 0, now: 2000 });
  assert.strictEqual(again.triggered, false);
  assert.strictEqual(again.reason, 'cooldown');
  // 运 = 10：触发率 = 0.05 + 0.1 = 0.15；好事率 = 0.5 + 0.3 = 0.8
  r.Store.transaction(s => { s.attributes.luck = 10; });
  assert.ok(Math.abs(r.Rewards.luckEventChance(10) - 0.15) < 1e-9);
  const after = r.Rewards.maybeOtherworldLuckEvent({ rng: () => 0, now: 61000 });
  assert.strictEqual(after.triggered, true);
  assert.strictEqual(after.luck, 10);
  assert.ok(Math.abs(after.goodRate - 0.8) < 1e-9);
});
check('未配高德时 OSM 自动联网拉取恢复（6h/500m）', () => {
  const app = read('js/app.js');
  assert.ok(/if \(amapPoiConfigured\(\)\) \{ maybeDiscoverAmap\(loc\); return; \}/.test(app), '配了高德走城市 adcode 触发');
  assert.ok(/Geo\.distanceMeters\(center, loc\) <= 500/.test(app) && /6 \* 3600 \* 1000/.test(app), '未配高德走 6h/500m 的 OSM 自动触发');
});

check('安卓 APK 适配修复：CSP 放行 blob worker / viewport meta / 沉浸全屏 / 手机紧凑 + route-chip', () => {
  const act = read('android/app/src/main/java/com/youjian/app/MainActivity.java');
  assert.ok(/worker-src[^;]*blob:/.test(act), 'CSP worker-src 放行 blob（MapLibre 地图要）');
  assert.ok(/child-src[^;]*blob:/.test(act), 'CSP child-src 兜底 blob');
  assert.ok(/setUseWideViewPort\(true\)/.test(act) && /setLoadWithOverviewMode\(true\)/.test(act), 'WebView 吃 viewport meta');
  assert.ok(/applyImmersiveFullscreen/.test(act), '沉浸全屏');
  const css = read('css/style.css');
  assert.ok(/@media \(max-width:599\.98px\) and \(max-height:899\.98px\)\{/.test(css), '手机紧凑媒体查询');
  assert.ok(/\.route-chip\{top:96px;width:max-content/.test(css), 'route-chip 横向（不竖排）');
});

console.log('ALL OTHERWORLD MAP TESTS PASSED:', checks, 'checks');
