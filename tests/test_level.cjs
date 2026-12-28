/* 金币 / 经验 / 冒险者等级自测(无浏览器): node tests/test_level.cjs */
const assert = require('assert');
const { runtime, photo, DAY } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }

const LEVEL_MINS = [0, 50, 150, 300, 500];

// 1) 金币 1:1：旧 points 原样保留为金币；新 experience 默认 0；state 仍 version 7。
check('金币 1:1：旧 points 保留、experience 默认 0、version 仍 7', () => {
  const fresh = runtime();
  assert.strictEqual(fresh.Store.state.version, 7, '不升 v8');
  assert.strictEqual(fresh.Store.state.points, 0);
  assert.strictEqual(fresh.Store.state.experience, 0);
  assert.strictEqual(fresh.Rewards.adventurerLevel().cur.lv, 1);

  const old = runtime({ version: 7, points: 1234, totalCheckins: 3 });
  assert.strictEqual(old.Store.state.version, 7, '旧 v7 数据版本不变');
  assert.strictEqual(old.Store.state.points, 1234, '旧积分 1:1 即金币');
  assert.strictEqual(old.Store.state.experience, 0, '旧数据补默认经验 0');
  assert.strictEqual(old.Rewards.adventurerLevel().cur.lv, 1);
});

// 2) 经验来源：首次照片打卡 +10；重复照片打卡不加。
check('经验来源：首次照片打卡 +10、重复打卡不加', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  const first = r.Rewards.doCheckin(p, photo(r, p, 'exp-first'));
  assert.strictEqual(first.first, true);
  assert.strictEqual(first.reward, p.reward + 5, '金币来源照旧');
  assert.strictEqual(first.expReward, 10);
  assert.strictEqual(r.Store.state.experience, 10);

  r.advance(DAY);
  const repeat = r.Rewards.doCheckin(p, photo(r, p, 'exp-repeat'));
  assert.strictEqual(repeat.first, false);
  assert.strictEqual(repeat.reward, Math.max(3, Math.round(p.reward / 2)), '重复金币照旧');
  assert.strictEqual(repeat.expReward, 0, '重复打卡不加经验');
  assert.strictEqual(r.Store.state.experience, 10);
});

// 3) 经验来源：每日任务全清 +10（每条任务不给经验），与首次照片打卡叠加；跨日可再得。
check('经验来源：每日任务全清 +10（一次），与首次照片打卡叠加、跨日重置', () => {
  const r = runtime();
  const p0 = r.Store.state.pointsDB[0], p1 = r.Store.state.pointsDB[1], p2 = r.Store.state.pointsDB[2];
  const a = r.Rewards.doCheckin(p0, photo(r, p0, 'exp-d1'));
  assert.strictEqual(a.dailyReward, 30, '每日任务金币 10/20 照旧');
  assert.strictEqual(a.expReward, 10, '首次打卡 +10；每日未全清不加');
  assert.strictEqual(r.Store.state.experience, 10);

  const b = r.Rewards.doCheckin(p1, photo(r, p1, 'exp-d2'));
  assert.strictEqual(b.dailyReward, 30, '③ 10 + 全清 20 照旧');
  assert.strictEqual(b.expReward, 20, '首次打卡 +10 与每日全清 +10 叠加');
  assert.strictEqual(r.Store.state.experience, 30);

  const c = r.Rewards.doCheckin(p2, photo(r, p2, 'exp-d3'));
  assert.strictEqual(c.dailyReward, 0);
  assert.strictEqual(c.expReward, 10, '仅首次照片打卡 +10；每日全清经验不重复发');
  assert.strictEqual(r.Store.state.experience, 40);

  r.advance(DAY);
  const d = r.Rewards.doCheckin(p0, photo(r, p0, 'exp-d4'));
  assert.strictEqual(d.expReward, 0, '跨日重复打卡只完成①，不加经验');
  const e = r.Rewards.doCheckin(r.Store.state.pointsDB[3], photo(r, r.Store.state.pointsDB[3], 'exp-d5'));
  assert.strictEqual(e.dailyReward, 50, '新的一天：② 20 + ③ 10 + 全清 20 达成');
  assert.strictEqual(e.expReward, 20, '同一次打卡叠加首次照片 +10 与每日全清 +10');
  assert.strictEqual(r.Store.state.experience, 60);
  const f = r.Rewards.doCheckin(r.Store.state.pointsDB[4], photo(r, r.Store.state.pointsDB[4], 'exp-d6'));
  assert.strictEqual(f.expReward, 10, '每日全清经验一天只发一次，只剩首次照片 +10');
  assert.strictEqual(r.Store.state.experience, 70);
});

// 4) 冒险者等级 1–5 级，阈值 0 / 50 / 150 / 300 / 500。
check('冒险者等级 1–5 级，阈值 0 / 50 / 150 / 300 / 500', () => {
  const { Rewards } = runtime();
  assert.strictEqual(Rewards.ADVENTURER_LEVELS.length, 5, '共 5 级');
  Rewards.ADVENTURER_LEVELS.forEach((l, i) => {
    assert.strictEqual(l.lv, i + 1, '等级序号从 1 连续递增');
    assert.strictEqual(l.min, LEVEL_MINS[i], `第 ${i + 1} 级阈值为 ${LEVEL_MINS[i]} 经验`);
  });
});

// 5) 等级阈值边界：每个阈值前后正确切换；500 经验满级无下一级。
check('冒险者等级阈值边界', () => {
  const { Rewards } = runtime();
  const CASES = [
    [0, 1, 2, 50],
    [1, 1, 2, 49],
    [49, 1, 2, 1],
    [50, 2, 3, 100],
    [100, 2, 3, 50],
    [149, 2, 3, 1],
    [150, 3, 4, 150],
    [299, 3, 4, 1],
    [300, 4, 5, 200],
    [499, 4, 5, 1],
    [500, 5, null, 0],
    [999, 5, null, 0]
  ];
  for (const [exp, lv, nextLv, remaining] of CASES) {
    const res = Rewards.adventurerLevelFor(exp);
    assert.strictEqual(res.exp, exp);
    assert.strictEqual(res.cur.lv, lv, `${exp} 经验应为 Lv.${lv}`);
    assert.strictEqual(res.cur.min, LEVEL_MINS[lv - 1], '当前级阈值正确');
    assert.strictEqual(res.remaining, remaining, `${exp} 经验离下一级还差 ${remaining}`);
    if (nextLv === null) {
      assert.strictEqual(res.next, null, `${exp} 经验已满级`);
    } else {
      assert.strictEqual(res.next.lv, nextLv, `${exp} 经验的下一级应为 Lv.${nextLv}`);
      assert.strictEqual(res.next.min, LEVEL_MINS[nextLv - 1], '下一级阈值正确');
    }
  }

  const r = runtime();
  r.Store.transaction(s => { s.experience = 150; });
  const lv = r.Rewards.adventurerLevel();
  assert.strictEqual(lv.cur.lv, 3);
  assert.strictEqual(lv.next.lv, 4);
  assert.strictEqual(lv.remaining, 150, '状态查询按 experience 计算离下一级差额');
});

// 6) 旧「按纪念章数等级」退役：8 级沿用命名与 levelFor/LEVELS 不再提供。
check('旧按纪念章数的 8 级等级退役', () => {
  const r = runtime();
  assert.strictEqual(r.Rewards.LEVELS, undefined, '旧 LEVELS 已移除');
  assert.strictEqual(r.Rewards.levelFor, undefined, '旧 levelFor 已移除');
  const p = r.Store.state.pointsDB[0];
  r.Rewards.doCheckin(p, photo(r, p, 'retire-1'));
  assert.strictEqual(r.Rewards.collectedCount(r.Store.state), 1);
  assert.strictEqual(r.Rewards.adventurerLevel().cur.lv, 1, '1 枚纪念章不升冒险者等级');
});

// 7) 导出 / 导入 / 清空覆盖经验与金币；旧备份仍可读（experience 默认 0）。
check('导出 / 导入 / 清空覆盖经验与金币，旧备份仍可读', () => {
  const r = runtime();
  r.Store.transaction(s => { s.points = 35; s.experience = 20; });
  const backup = r.Store.exportBackup();
  assert.strictEqual(backup.state.experience, 20, '导出带经验');
  assert.strictEqual(backup.state.points, 35, '导出带金币');

  const imported = runtime();
  imported.Store.importBackup(JSON.parse(JSON.stringify(backup)));
  assert.strictEqual(imported.Store.state.version, 7);
  assert.strictEqual(imported.Store.state.experience, 20);
  assert.strictEqual(imported.Store.state.points, 35);

  const oldBackup = JSON.parse(JSON.stringify(backup));
  delete oldBackup.state.experience;
  const oldImported = runtime();
  oldImported.Store.importBackup(oldBackup);
  assert.strictEqual(oldImported.Store.state.version, 7);
  assert.strictEqual(oldImported.Store.state.experience, 0, '旧备份补默认经验 0');

  imported.Store.clearHistory();
  assert.strictEqual(imported.Store.state.experience, 0, '清空打卡记录同时清空经验');
  assert.strictEqual(imported.Store.state.points, 0);
  assert.strictEqual(imported.Store.state.version, 7);
});

console.log('ALL LEVEL TESTS PASSED:', checks, 'checks');
