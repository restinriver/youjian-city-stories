/* 属性点自测(无浏览器): node tests/test_attributes.cjs */
const assert = require('assert');
const { runtime, photo, DAY } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }
// vm 沙盒里的对象原型与宿主不同，比较前统一转成纯 JSON 值。
const plain = v => JSON.parse(JSON.stringify(v));

const KEY = 'tudaka_state_v1';

// 1) 默认状态与旧 v7 兼容：三项属性初始 0、可用属性点 0、version 仍 7。
check('默认状态：攻 / 防 / 运 初始 0、可用属性点 0、version 仍 7；旧 v7 数据补默认属性', () => {
  const r = runtime();
  assert.strictEqual(r.Store.state.version, 7, '不升 v8');
  assert.deepStrictEqual(plain(r.Store.state.attributes), { atk: 0, def: 0, luck: 0 });
  const st = r.Rewards.attributeStatus();
  assert.deepStrictEqual(plain(st.attrs), { atk: 0, def: 0, luck: 0 });
  assert.strictEqual(st.earned, 0);
  assert.strictEqual(st.spent, 0);
  assert.strictEqual(st.free, 0);
  assert.deepStrictEqual(plain(st.items.map(i => [i.key, i.name, i.value])),
    [['atk', '攻', 0], ['def', '防', 0], ['luck', '运', 0]]);

  const old = runtime({ version: 7, points: 88, experience: 0 });
  assert.strictEqual(old.Store.state.version, 7, '旧 v7 数据版本不变');
  assert.strictEqual(old.Store.state.points, 88, '旧金币不动');
  assert.deepStrictEqual(plain(old.Store.state.attributes), { atk: 0, def: 0, luck: 0 }, '旧数据补默认属性');
  assert.strictEqual(old.Rewards.attributeStatus().free, 0);
});

// 2) 升级得点：Lv1–Lv5 累计 0 / 1 / 2 / 3 / 4 点；真实照片打卡升级也拿得到。
check('每升 1 级得 1 点属性点：Lv1–Lv5 累计 0/1/2/3/4 点；照片打卡升到 Lv2 得 1 点', () => {
  for (const [exp, earned] of [[0, 0], [49, 0], [50, 1], [149, 1], [150, 2], [299, 2], [300, 3], [499, 3], [500, 4], [999, 4]]) {
    const r = runtime();
    r.Store.transaction(s => { s.experience = exp; });
    const st = r.Rewards.attributeStatus();
    assert.strictEqual(st.earned, earned, `${exp} 经验应累计 ${earned} 点属性点`);
    assert.strictEqual(st.free, earned, '未分配时可用 = 累计');
    assert.strictEqual(r.Rewards.adventurerLevel().attributePoints.free, earned, '冒险者等级查询带属性点');
  }
  const r = runtime();
  r.Store.transaction(s => { s.experience = 40; });
  const p = r.Store.state.pointsDB[0];
  r.Rewards.doCheckin(p, photo(r, p, 'attr-lv2'));
  assert.strictEqual(r.Store.state.experience, 50);
  assert.strictEqual(r.Rewards.adventurerLevel().cur.lv, 2);
  assert.strictEqual(r.Rewards.attributeStatus().free, 1, '升到 Lv2 得到 1 点可用属性点');
});

// 3) 自由分配 攻 / 防 / 运，分配后数值持久（重新加载 localStorage 仍在）。
check('自由分配 攻 / 防 / 运、可用点数扣减、分配后持久', () => {
  const r = runtime();
  r.Store.transaction(s => { s.experience = 150; }); // Lv3 → 2 点
  assert.strictEqual(r.Rewards.attributeStatus().free, 2);

  let st = r.Rewards.allocateAttribute('atk');
  assert.strictEqual(st.attrs.atk, 1);
  assert.strictEqual(st.free, 1);
  st = r.Rewards.allocateAttribute('luck');
  assert.strictEqual(st.attrs.luck, 1);
  assert.strictEqual(st.free, 0);
  assert.strictEqual(st.spent, 2);
  assert.strictEqual(st.earned, 2);
  assert.throws(() => r.Rewards.allocateAttribute('def'), /属性点不足/);
  assert.deepStrictEqual(plain(r.Store.state.attributes), { atk: 1, def: 0, luck: 1 });

  const reloaded = runtime(JSON.parse(r.disk.get(KEY)));
  assert.strictEqual(reloaded.Store.state.version, 7);
  assert.deepStrictEqual(plain(reloaded.Store.state.attributes), { atk: 1, def: 0, luck: 1 }, '分配结果持久');
  assert.strictEqual(reloaded.Rewards.attributeStatus().free, 0);
  assert.strictEqual(reloaded.Rewards.attributeStatus().earned, 2);
});

// 4) 可累积、随时可加；非法输入被拒绝；第一版不可洗点 / 重置。
check('可累积随时加点、升级后继续分配；非法分配被拒绝、没有洗点入口', () => {
  const r = runtime();
  r.Store.transaction(s => { s.experience = 50; }); // Lv2 → 1 点
  r.Rewards.allocateAttribute('def');
  assert.strictEqual(r.Rewards.attributeStatus().free, 0);
  r.Store.transaction(s => { s.experience = 300; }); // Lv4 → 累计 3 点，已用 1
  assert.strictEqual(r.Rewards.attributeStatus().free, 2, '升级后可用点数累积');
  const st = r.Rewards.allocateAttribute('def', 2);
  assert.strictEqual(st.attrs.def, 3);
  assert.strictEqual(st.free, 0);
  assert.strictEqual(st.spent, 3);

  for (const bad of ['', 'hp', 'ATK', 'toString', null, undefined]) {
    assert.throws(() => r.Rewards.allocateAttribute(bad), /属性类型无效/);
  }
  for (const bad of [0, -1, 1.5, NaN, Infinity, '1']) {
    assert.throws(() => r.Rewards.allocateAttribute('atk', bad), /属性点分配数量无效/);
  }
  assert.deepStrictEqual(plain(r.Store.state.attributes), { atk: 0, def: 3, luck: 0 }, '被拒绝的分配不改状态');
  assert.strictEqual(r.Rewards.resetAttributes, undefined, '第一版不提供洗点接口');
  assert.strictEqual(r.Rewards.respecAttributes, undefined, '第一版不提供洗点接口');
});

// 5) 属性不参与照片打卡 / 每日任务 / 等级判定（属性强度用于 BOSS 战斗，见 test_otherworld_map.cjs）。
check('属性不影响照片打卡奖励、每日任务与等级判定（战斗判定另测）', () => {
  const a = runtime(), b = runtime();
  for (const r of [a, b]) r.Store.transaction(s => { s.experience = 150; s.points = 0; }); // 同为 Lv3
  b.Rewards.allocateAttribute('atk', 2); // b 把 2 点全加攻
  assert.deepStrictEqual(plain(a.Store.state.attributes), { atk: 0, def: 0, luck: 0 });
  assert.deepStrictEqual(plain(b.Store.state.attributes), { atk: 2, def: 0, luck: 0 });
  assert.strictEqual(b.Store.state.points, 0, '加点不花金币');
  assert.strictEqual(b.Store.state.experience, 150, '加点不改经验');
  assert.strictEqual(b.Rewards.adventurerLevel().cur.lv, 3, '加点不改等级');
  assert.strictEqual(b.Rewards.adventurerLevel().remaining, 150);

  const pa = a.Store.state.pointsDB[0], pb = b.Store.state.pointsDB[0];
  const ra = a.Rewards.doCheckin(pa, photo(a, pa, 'attr-neutral-a'));
  const rb = b.Rewards.doCheckin(pb, photo(b, pb, 'attr-neutral-b'));
  const pick = o => plain({ reward: o.reward, first: o.first, streak: o.streak, codexReward: o.codexReward,
    dailyReward: o.dailyReward, expReward: o.expReward, newDaily: o.newDaily, newCodexCats: o.newCodexCats });
  assert.deepStrictEqual(pick(rb), pick(ra), '加点后打卡结果完全一致');
  assert.strictEqual(b.Store.state.points, a.Store.state.points, '金币一致');
  assert.strictEqual(b.Store.state.experience, a.Store.state.experience, '经验一致');
  assert.deepStrictEqual(plain(b.Rewards.pointStatus(pb, b.Geo.loc)), plain(a.Rewards.pointStatus(pa, a.Geo.loc)), '地点状态判定一致');
  assert.deepStrictEqual(plain(b.Rewards.dailyTasks()), plain(a.Rewards.dailyTasks()), '每日任务判定一致');
  const levelOnly = lv => plain({ exp: lv.exp, cur: lv.cur, next: lv.next, remaining: lv.remaining });
  assert.deepStrictEqual(levelOnly(b.Rewards.adventurerLevel()), levelOnly(a.Rewards.adventurerLevel()), '等级只由经验决定');
  assert.strictEqual(a.Rewards.adventurerLevelFor.length, 1, '等级函数只接收经验值');

  a.advance(DAY); b.advance(DAY);
  const ra2 = a.Rewards.doCheckin(pa, photo(a, pa, 'attr-neutral-a2'));
  const rb2 = b.Rewards.doCheckin(pb, photo(b, pb, 'attr-neutral-b2'));
  assert.deepStrictEqual(pick(rb2), pick(ra2), '重复打卡判定也不受属性影响');
});

// 6) 导出 / 导入 / 清空覆盖属性；旧备份默认 0；非法属性备份被拒绝。
check('导出 / 导入 / 清空覆盖属性点，旧备份默认 0，非法属性备份被拒绝', () => {
  const r = runtime();
  r.Store.transaction(s => { s.experience = 150; });
  r.Rewards.allocateAttribute('luck', 2);
  const backup = r.Store.exportBackup();
  assert.deepStrictEqual(plain(backup.state.attributes), { atk: 0, def: 0, luck: 2 }, '导出带属性分配');

  const imported = runtime();
  imported.Store.importBackup(JSON.parse(JSON.stringify(backup)));
  assert.strictEqual(imported.Store.state.version, 7);
  assert.deepStrictEqual(plain(imported.Store.state.attributes), { atk: 0, def: 0, luck: 2 });
  assert.strictEqual(imported.Rewards.attributeStatus().free, 0);

  const oldBackup = JSON.parse(JSON.stringify(backup));
  delete oldBackup.state.attributes;
  const oldImported = runtime();
  oldImported.Store.importBackup(oldBackup);
  assert.strictEqual(oldImported.Store.state.version, 7);
  assert.deepStrictEqual(plain(oldImported.Store.state.attributes), { atk: 0, def: 0, luck: 0 }, '旧备份补默认属性');
  assert.strictEqual(oldImported.Rewards.attributeStatus().earned, 2, '等级照常给点');

  const badBackup = JSON.parse(JSON.stringify(backup));
  badBackup.state.attributes = { atk: -1, def: 0, luck: 0 };
  assert.throws(() => runtime().Store.importBackup(badBackup), /备份属性点格式无效/);

  imported.Store.clearHistory();
  assert.strictEqual(imported.Store.state.version, 7);
  assert.strictEqual(imported.Store.state.experience, 0);
  assert.deepStrictEqual(plain(imported.Store.state.attributes), { atk: 0, def: 0, luck: 0 }, '清空记录同时清空属性分配');
});

console.log('ALL ATTRIBUTE TESTS PASSED:', checks, 'checks');
