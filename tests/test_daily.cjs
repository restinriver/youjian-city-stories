/* 每日任务自测(无浏览器): node tests/test_daily.cjs */
const assert = require('assert');
const { runtime, photo, DAY, START } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }

function dayOf(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// 1) 新的一天：3 条每日任务、都没完成、date 为今天。
check('每日任务 3 条、初始未完成、date 为今天', () => {
  const r = runtime();
  const v = r.Rewards.dailyTasks();
  assert.strictEqual(v.tasks.length, 3);
  assert.ok(v.tasks.every(t => t.done === false && t.claimed === false));
  assert.strictEqual(v.allDone, false);
  assert.strictEqual(v.allClaimed, false);
  assert.strictEqual(v.allBonus, 20);
  assert.strictEqual(v.date, dayOf(START));
});

// 2) 第一次照片打卡：① ② 同时完成，+10 / +20。
check('第一次照片打卡：①② 完成并发 +10 / +20', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  const before = r.Store.state.points;
  const result = r.Rewards.doCheckin(p, photo(r, p, 'daily-1'));
  assert.strictEqual(result.dailyReward, 30);
  assert.deepStrictEqual(Array.from(result.newDaily).sort(), ['t1', 't2']);
  assert.strictEqual(r.Store.state.points, before + result.reward + 30);
  const v = r.Rewards.dailyTasks();
  assert.strictEqual(v.tasks[0].done, true);
  assert.strictEqual(v.tasks[0].claimed, true);
  assert.strictEqual(v.tasks[1].done, true);
  assert.strictEqual(v.tasks[1].claimed, true);
  assert.strictEqual(v.tasks[2].done, false);
  assert.strictEqual(v.allDone, false);
});

// 3) 第二个不同地点：③ 完成 → 三条全清（+10 +20），之后不再重复发。
check('第二个不同地点：③ 完成 + 三条全清奖励（一次性）', () => {
  const r = runtime();
  const p0 = r.Store.state.pointsDB[0], p1 = r.Store.state.pointsDB[1], p2 = r.Store.state.pointsDB[2];
  r.Rewards.doCheckin(p0, photo(r, p0, 'd-1'));
  const result = r.Rewards.doCheckin(p1, photo(r, p1, 'd-2'));
  assert.strictEqual(result.dailyReward, 30); // t3 10 + 全清 20
  assert.ok(Array.from(result.newDaily).includes('t3'));
  assert.ok(Array.from(result.newDaily).includes('all'));
  let v = r.Rewards.dailyTasks();
  assert.strictEqual(v.allDone, true);
  assert.strictEqual(v.allClaimed, true);
  const before = r.Store.state.points;
  const third = r.Rewards.doCheckin(p2, photo(r, p2, 'd-3'));
  assert.strictEqual(third.dailyReward, 0, '已领过不再发');
  assert.strictEqual(r.Store.state.points, before + third.reward);
});

// 4) 本地 0:00 跨日重置。
check('本地 0:00 跨日：每日任务清零重置', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  r.Rewards.doCheckin(p, photo(r, p, 'overnight-1'));
  assert.strictEqual(r.Rewards.dailyTasks().tasks[0].done, true);
  r.advance(12 * 3600 * 1000); // 正午 → 次日 00:00
  const v = r.Rewards.dailyTasks();
  assert.strictEqual(v.date, dayOf(START + 12 * 3600 * 1000));
  assert.ok(v.tasks.every(t => t.done === false && t.claimed === false));
  assert.strictEqual(v.allDone, false);
  const q = r.Store.state.pointsDB[1];
  const result = r.Rewards.doCheckin(q, photo(r, q, 'overnight-2'));
  assert.strictEqual(result.dailyReward, 30, '新的一天重新开始 ①②');
});

// 5) 「新地点」按本次打卡之前是否已去过判定。
check('② 新地点：已去过的地点不再算新地点', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  r.Rewards.doCheckin(p, photo(r, p, 'new-1'));
  r.advance(2 * DAY);
  const result = r.Rewards.doCheckin(p, photo(r, p, 'new-2'));
  assert.strictEqual(result.dailyReward, 10, '只剩 ① 的 +10');
  const v = r.Rewards.dailyTasks();
  assert.strictEqual(v.tasks[0].done, true);
  assert.strictEqual(v.tasks[1].done, false);
});

// 6) 「不同地点」按 pointId 去重。
check('③ 不同地点：按 pointId 去重', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0], q = r.Store.state.pointsDB[1];
  r.Rewards.doCheckin(p, photo(r, p, 'distinct-1'));
  r.Store.transaction(s => { s.checkins.unshift({ ...s.checkins[0], id: 'dupe-1' }); });
  assert.strictEqual(r.Rewards.dailyTasks().tasks[2].done, false, '同一地点两条不算两个不同地点');
  const result = r.Rewards.doCheckin(q, photo(r, q, 'distinct-2'));
  assert.strictEqual(result.dailyReward, 30, '第二个不同地点 → ③ + 全清');
  assert.strictEqual(r.Rewards.dailyTasks().tasks[2].done, true);
});

// 7) 演示照常计；到访不计。
check('演示照常计；到访不计', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  const result = r.Rewards.doCheckin(p, photo(r, p, 'sim-1', { simulated: true }));
  assert.strictEqual(result.checkin.simulated, true);
  assert.strictEqual(r.Rewards.dailyTasks().tasks[0].done, true);

  const r2 = runtime();
  r2.Store.transaction(s => { s.arrivals = [{ id: 'a1', pointId: p.id, name: p.name, lat: p.lat, lng: p.lng,
    accuracy: 5, ts: r2.now(), dwellMs: 20000, source: 'android-background' }]; });
  assert.ok(r2.Rewards.dailyTasks().tasks.every(t => t.done === false), '到访不计入每日任务');
});

// 8) 状态结构升到 version 7（默认 + 旧数据迁移），含 daily 默认结构。
check('状态结构 version 7（默认 + 旧数据迁移）', () => {
  const r = runtime();
  assert.strictEqual(r.Store.state.version, 7);
  assert.ok(r.Store.state.daily && typeof r.Store.state.daily === 'object');
  const old = runtime({ version: 6, points: 1 });
  assert.strictEqual(old.Store.state.version, 7);
  assert.ok(old.Store.state.daily);
});

// 9) 清空记录也复位 daily：不会占掉当日奖励。
check('清空记录后 daily 复位，当日还能拿每日任务奖励', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB[0];
  r.Rewards.doCheckin(p, photo(r, p, 'clear-1'));
  r.Store.clearHistory();
  const v = r.Rewards.dailyTasks();
  assert.ok(v.tasks.every(t => t.done === false && t.claimed === false));
  const q = r.Store.state.pointsDB[1];
  const result = r.Rewards.doCheckin(q, photo(r, q, 'clear-2'));
  assert.strictEqual(result.dailyReward, 30);
});

console.log('ALL DAILY TESTS PASSED:', checks, 'checks');
