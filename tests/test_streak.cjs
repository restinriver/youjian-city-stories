/* 连签自测(无浏览器): node tests/test_streak.cjs */
const assert = require('assert');
const { runtime, photo, DAY, START } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }

// 1) 尚未完成任何每日任务：连签 0 天，今天未签到。
check('初始未完成每日任务：连签 0 天、今天未签到', () => {
  const r = runtime();
  const v = r.Rewards.dailyTasks();
  assert.ok(v.tasks.every(t => t.done === false));
  assert.strictEqual(v.streak.count, 0);
  assert.strictEqual(v.streak.signedToday, false);
});

// 2) 只有当天完成任意 1 条每日任务才算签到；到访不计每日任务，也不算签到。
check('没完成任何每日任务不算签到（到访不计）', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  r.Store.transaction(s => {
    s.arrivals = [{ id: 'arr-1', pointId: p.id, name: p.name, lat: p.lat, lng: p.lng,
      accuracy: 5, ts: r.now(), dwellMs: 20000, source: 'android-background' }];
  });
  const v = r.Rewards.dailyTasks();
  assert.ok(v.tasks.every(t => t.done === false));
  assert.strictEqual(v.streak.count, 0);
  assert.strictEqual(v.streak.signedToday, false);
  assert.strictEqual(r.Store.state.achievement.streak.count, 0);
});

// 3) 首次完成每日任务 → 连签 +1；同一天多次完成不重复加。
check('完成每日任务 → 连签 +1；同日多次不重复加', () => {
  const r = runtime();
  const [p0, p1] = r.Store.state.pointsDB;
  const first = r.Rewards.doCheckin(p0, photo(r, p0, 'streak-same-1'));
  assert.strictEqual(first.streak, 1);
  let v = r.Rewards.dailyTasks();
  assert.strictEqual(v.tasks.some(t => t.done), true);
  assert.strictEqual(v.streak.count, 1);
  assert.strictEqual(v.streak.signedToday, true);
  const second = r.Rewards.doCheckin(p1, photo(r, p1, 'streak-same-2'));
  assert.strictEqual(second.streak, 1, '同一天多次完成不重复加');
  v = r.Rewards.dailyTasks();
  assert.strictEqual(v.streak.count, 1);
  assert.strictEqual(v.streak.signedToday, true);
});

// 4) 连续两天完成每日任务 → 连签 2 天。
check('连续两天完成 → 连签 2 天', () => {
  const r = runtime();
  const [p0, p1] = r.Store.state.pointsDB;
  r.Rewards.doCheckin(p0, photo(r, p0, 'streak-cont-1'));
  r.advance(DAY);
  const nextDay = r.Rewards.dailyTasks();
  assert.strictEqual(nextDay.streak.signedToday, false, '新的一天尚未完成任务不算签到');
  assert.strictEqual(nextDay.streak.count, 1, '新的一天未完成前连签不推进');
  const result = r.Rewards.doCheckin(p1, photo(r, p1, 'streak-cont-2'));
  assert.strictEqual(result.streak, 2);
  const v = r.Rewards.dailyTasks();
  assert.strictEqual(v.streak.count, 2);
  assert.strictEqual(v.streak.signedToday, true);
});

// 5) 中断一天后重新从 1 开始；中断当天没完成任务不算签到。
check('中断一天后重新开始：连签从 1 起算', () => {
  const r = runtime();
  const [p0, p1] = r.Store.state.pointsDB;
  r.Rewards.doCheckin(p0, photo(r, p0, 'streak-gap-1'));
  r.advance(2 * DAY); // 跳过一整天未完成每日任务
  const idle = r.Rewards.dailyTasks();
  assert.strictEqual(idle.streak.signedToday, false, '断档当天未完成任务不算签到');
  assert.strictEqual(idle.streak.count, 0, '断档后当前连签归零');
  const result = r.Rewards.doCheckin(p1, photo(r, p1, 'streak-gap-2'));
  assert.strictEqual(result.streak, 1, '断档后重新从 1 开始');
  const v = r.Rewards.dailyTasks();
  assert.strictEqual(v.streak.count, 1);
  assert.strictEqual(v.streak.signedToday, true);
});

console.log('ALL STREAK TESTS PASSED:', checks, 'checks');
