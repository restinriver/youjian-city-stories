/* 异世界商店 · 3 件纯外观自测(无浏览器): node tests/test_shop.cjs */
const assert = require('assert');
const { runtime, photo } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }
const plain = v => JSON.parse(JSON.stringify(v));
const KEY = 'tudaka_state_v1';
const APPRENTICE = 'title:apprentice-mage';
const DRAGON = 'title:dragon-slayer';
const STARDUST = 'frame:stardust';

function rejected(r, action, pattern, label) {
  const before = JSON.stringify(r.Store.state), saved = r.disk.get(KEY);
  assert.throws(action, pattern, label);
  assert.strictEqual(JSON.stringify(r.Store.state), before, label + ': 内存状态不变');
  assert.strictEqual(r.disk.get(KEY), saved, label + ': 持久化状态不变');
}
function shopItem(view, id) { return view.items.find(item => item.id === id); }

// 1) 商店列出 3 件纯外观及价格；默认未购 / 未装备；无属性字段。
check('商店列出 3 件及价格：见习魔法师 50 / 屠龙者 200 / 头像框星尘 80，默认未购未装备', () => {
  const r = runtime();
  assert.strictEqual(r.Store.state.version, 7, 'state 仍为 version 7');
  assert.deepStrictEqual(plain(r.Store.state.shopOwned), {}, '默认无已购外观');
  assert.deepStrictEqual(plain(r.Store.state.shopEquipped), { title: '', frame: '' }, '默认无已装备外观');

  const view = r.Rewards.shopStatus();
  assert.strictEqual(view.items.length, 3, '第一版 3 件');
  assert.deepStrictEqual(plain(view.items).map(i => [i.kind, i.label, i.price]), [
    ['title', '称号「见习魔法师」', 50],
    ['title', '称号「屠龙者」', 200],
    ['frame', '头像框「星尘」', 80]
  ]);
  assert.ok(view.items.every(i => i.owned === false && i.equipped === false && i.affordable === false), '初始均未购、未装备、买不起');
  assert.deepStrictEqual(plain(view.owned), []);
  assert.strictEqual(view.equipped.title, null);
  assert.strictEqual(view.equipped.frame, null);
  assert.strictEqual(view.coins, 0);
  assert.ok(view.items.every(i => ['atk', 'def', 'luck', 'power', 'bonus'].every(k => plain(i)[k] === undefined)),
    '商品没有任何属性字段');
  assert.ok(view.items.every(i => i.kind === 'title' || i.kind === 'frame'), '只有称号与头像框两类别');
});

// 2) 购买扣金币、记为已购并持久；重复购买与未知商品被拒绝且不扣币。
check('购买扣金币并记为已购、重新加载仍在；重复购买 / 未知商品被拒绝', () => {
  const r = runtime({ version: 7, points: 120 });
  let view = r.Rewards.shopStatus();
  assert.strictEqual(view.coins, 120);
  assert.strictEqual(shopItem(view, APPRENTICE).affordable, true);
  assert.strictEqual(shopItem(view, DRAGON).affordable, false, '120 金币买不起 200');

  view = r.Rewards.buyShopItem(APPRENTICE);
  assert.strictEqual(r.Store.state.points, 70, '购买扣 50 金币');
  assert.strictEqual(view.coins, 70);
  assert.deepStrictEqual(plain(view.owned), [APPRENTICE]);
  assert.strictEqual(shopItem(view, APPRENTICE).owned, true);
  assert.strictEqual(shopItem(view, APPRENTICE).equipped, false, '购买后尚未装备');
  assert.ok(plain(r.Store.state.shopOwned)[APPRENTICE] > 0, '已购记录带时间戳');

  const reloaded = runtime(JSON.parse(r.disk.get(KEY)));
  const rv = reloaded.Rewards.shopStatus();
  assert.strictEqual(reloaded.Store.state.points, 70, '金币持久');
  assert.strictEqual(shopItem(rv, APPRENTICE).owned, true, '已购持久');
  assert.deepStrictEqual(plain(rv.owned), [APPRENTICE]);

  rejected(reloaded, () => reloaded.Rewards.buyShopItem(APPRENTICE), /已拥有/, '重复购买被拒绝');
  rejected(reloaded, () => reloaded.Rewards.buyShopItem('title:unknown'), /没有这件外观/, '未知商品被拒绝');
  rejected(reloaded, () => reloaded.Rewards.buyShopItem(''), /没有这件外观/, '空商品 id 被拒绝');
  assert.strictEqual(reloaded.Store.state.points, 70, '被拒绝的购买不扣金币');
});

// 3) 金币不足不能买，并有带差额的提示；状态与持久化不变。
check('金币不足买不了并提示差额、不扣币不改状态', () => {
  const r = runtime({ version: 7, points: 49 });
  const view = r.Rewards.shopStatus();
  assert.strictEqual(shopItem(view, APPRENTICE).affordable, false);
  let message = '';
  try { r.Rewards.buyShopItem(APPRENTICE); } catch (err) { message = err.message; }
  assert.ok(/金币不足/.test(message), '提示金币不足');
  assert.ok(/还差 1 金币/.test(message), '提示差额 1 金币');
  rejected(r, () => r.Rewards.buyShopItem(APPRENTICE), /金币不足/, '49 买 50');

  const frame = runtime({ version: 7, points: 79 });
  rejected(frame, () => frame.Rewards.buyShopItem(STARDUST), /金币不足/, '79 买 80');
  const dragon = runtime({ version: 7, points: 199 });
  rejected(dragon, () => dragon.Rewards.buyShopItem(DRAGON), /金币不足/, '199 买 200');
  const broke = runtime({ version: 7, points: 0 });
  rejected(broke, () => broke.Rewards.buyShopItem(STARDUST), /金币不足/, '0 买 80');

  // 买完便宜商品后余额不足，昂贵 / 其余商品仍买不了。
  const spent = runtime({ version: 7, points: 50 });
  spent.Rewards.buyShopItem(APPRENTICE);
  assert.strictEqual(spent.Store.state.points, 0);
  rejected(spent, () => spent.Rewards.buyShopItem(STARDUST), /金币不足/, '余额 0 买 80');
  rejected(spent, () => spent.Rewards.buyShopItem(APPRENTICE), /已拥有/, '已购商品不重复扣币');
});

// 4) 已购可装备；同类互相替换；已装备状态持久；未购 / 未知商品不能装备。
check('已购可装备并持久：称号互斥替换、头像框可同时装备；未购不能装备', () => {
  const r = runtime({ version: 7, points: 500 });
  rejected(r, () => r.Rewards.equipShopItem(DRAGON), /尚未拥有/, '未购称号不能装备');
  rejected(r, () => r.Rewards.equipShopItem(STARDUST), /尚未拥有/, '未购头像框不能装备');
  rejected(r, () => r.Rewards.equipShopItem('frame:unknown'), /没有这件外观/, '未知外观不能装备');

  r.Rewards.buyShopItem(APPRENTICE);
  r.Rewards.buyShopItem(DRAGON);
  r.Rewards.buyShopItem(STARDUST);
  assert.strictEqual(r.Store.state.points, 500 - 50 - 200 - 80);

  let view = r.Rewards.equipShopItem(APPRENTICE);
  assert.strictEqual(view.equipped.title.id, APPRENTICE);
  assert.strictEqual(view.equipped.frame, null, '未装备头像框');
  assert.strictEqual(shopItem(view, APPRENTICE).equipped, true);
  assert.strictEqual(shopItem(view, DRAGON).equipped, false);

  view = r.Rewards.equipShopItem(DRAGON);
  assert.strictEqual(view.equipped.title.id, DRAGON, '换称号：同类替换');
  assert.strictEqual(shopItem(view, APPRENTICE).equipped, false);
  assert.strictEqual(view.items.filter(i => i.kind === 'title' && i.equipped).length, 1, '同时只装备 1 个称号');
  assert.strictEqual(view.equipped.frame, null);

  view = r.Rewards.equipShopItem(STARDUST);
  assert.strictEqual(view.equipped.frame.id, STARDUST);
  assert.strictEqual(view.equipped.title.id, DRAGON, '称号与头像框互不影响');
  assert.strictEqual(view.items.filter(i => i.equipped).length, 2);
  assert.deepStrictEqual(plain(r.Store.state.shopEquipped), { title: DRAGON, frame: STARDUST });

  const reloaded = runtime(JSON.parse(r.disk.get(KEY)));
  const rv = reloaded.Rewards.shopStatus();
  assert.strictEqual(rv.equipped.title.id, DRAGON, '已装备称号持久');
  assert.strictEqual(rv.equipped.frame.id, STARDUST, '已装备头像框持久');
  assert.deepStrictEqual(plain(rv.owned).sort(), [APPRENTICE, DRAGON, STARDUST].sort());
  assert.strictEqual(reloaded.Store.state.points, 170, '购买扣币持久');
});

// 5) 无属性加成、不影响打卡 / 经验 / 等级；不抽奖、不退款。
check('纯外观：购买 / 装备不改经验、等级、属性与打卡结算；无抽奖、无退款接口', () => {
  const a = runtime(), b = runtime();
  for (const r of [a, b]) r.Store.transaction(s => { s.points = 500; s.experience = 150; });
  b.Rewards.buyShopItem(APPRENTICE);
  b.Rewards.equipShopItem(APPRENTICE);
  b.Rewards.buyShopItem(STARDUST);
  b.Rewards.equipShopItem(STARDUST);

  assert.strictEqual(b.Store.state.experience, 150, '购买 / 装备不改经验');
  assert.deepStrictEqual(plain(b.Store.state.attributes), { atk: 0, def: 0, luck: 0 }, '不改属性');
  assert.deepStrictEqual(plain(b.Store.state.attributes), plain(a.Store.state.attributes));
  assert.strictEqual(b.Rewards.adventurerLevel().cur.lv, a.Rewards.adventurerLevel().cur.lv, '不改等级');
  assert.deepStrictEqual(plain(b.Rewards.attributeStatus()), plain(a.Rewards.attributeStatus()), '不改属性点');

  const pa = a.Store.state.pointsDB[0], pb = b.Store.state.pointsDB[0];
  const ra = a.Rewards.doCheckin(pa, photo(a, pa, 'shop-neutral-a'));
  const rb = b.Rewards.doCheckin(pb, photo(b, pb, 'shop-neutral-b'));
  const pick = o => plain({ reward: o.reward, first: o.first, expReward: o.expReward,
    dailyReward: o.dailyReward, codexReward: o.codexReward, expeditionReward: o.expeditionReward });
  assert.deepStrictEqual(pick(rb), pick(ra), '打卡结算完全一致');
  assert.strictEqual(b.Store.state.experience, a.Store.state.experience, '经验一致');
  assert.strictEqual(b.Store.state.points, a.Store.state.points - 50 - 80, '金币只差外观花费');

  for (const fn of ['refundShopItem', 'sellShopItem', 'drawShop', 'shopDraw', 'gacha', 'shopLootBox', 'resetShop']) {
    assert.strictEqual(b.Rewards[fn], undefined, `不提供 ${fn}`);
  }
  assert.ok(b.Rewards.SHOP_ITEMS.every(i => !('attrs' in i) && !('stat' in i) && !('dropRate' in i) && !('probability' in i)),
    '商品无属性 / 概率字段');
});

// 6) 旧 v7 数据补默认；损坏数据归一化；导出 / 导入 / 清空覆盖新字段；非法备份被拒绝。
check('旧 v7 补默认、损坏字段归一化；导出 / 导入 / 清空覆盖商店字段；非法备份被拒绝', () => {
  const old = runtime({ version: 7, points: 33 });
  assert.strictEqual(old.Store.state.version, 7);
  assert.deepStrictEqual(plain(old.Store.state.shopOwned), {});
  assert.deepStrictEqual(plain(old.Store.state.shopEquipped), { title: '', frame: '' });
  assert.strictEqual(old.Rewards.shopStatus().coins, 33, '旧金币照旧');

  const bad = runtime({ version: 7, points: 10, shopOwned: ['title:apprentice-mage'], shopEquipped: { title: 123, frame: STARDUST } });
  assert.deepStrictEqual(plain(bad.Store.state.shopOwned), {}, '非对象已购归一化为空');
  assert.deepStrictEqual(plain(bad.Store.state.shopEquipped), { title: '', frame: '' }, '未拥有的装备记录被清掉');
  assert.strictEqual(bad.Rewards.shopStatus().equipped.frame, null);

  const mismatch = runtime({ version: 7, points: 10,
    shopOwned: { [STARDUST]: 1, [DRAGON]: 'oops', [APPRENTICE]: 123 },
    shopEquipped: { title: STARDUST, frame: DRAGON } });
  assert.deepStrictEqual(plain(mismatch.Store.state.shopOwned), { [STARDUST]: 1, [APPRENTICE]: 123 },
    '非法已购记录被丢弃、合法记录保留');
  assert.deepStrictEqual(plain(mismatch.Store.state.shopEquipped), { title: '', frame: '' },
    '装备类别不匹配 / 未拥有的记录被清掉');

  // 导出 / 导入往返。
  const r = runtime({ version: 7, points: 400 });
  r.Rewards.buyShopItem(DRAGON);
  r.Rewards.buyShopItem(STARDUST);
  r.Rewards.equipShopItem(DRAGON);
  r.Rewards.equipShopItem(STARDUST);
  const backup = r.Store.exportBackup();
  assert.deepStrictEqual(plain(backup.state.shopOwned), plain(r.Store.state.shopOwned), '导出带已购外观');
  assert.deepStrictEqual(plain(backup.state.shopEquipped), { title: DRAGON, frame: STARDUST }, '导出带已装备外观');
  const imported = runtime();
  imported.Store.importBackup(JSON.parse(JSON.stringify(backup)));
  const iv = imported.Rewards.shopStatus();
  assert.strictEqual(imported.Store.state.version, 7);
  assert.strictEqual(imported.Store.state.points, 120, '导入恢复扣币后余额');
  assert.strictEqual(iv.equipped.title.id, DRAGON, '导入恢复已装备称号');
  assert.strictEqual(iv.equipped.frame.id, STARDUST, '导入恢复已装备头像框');
  assert.deepStrictEqual(plain(iv.owned).sort(), [DRAGON, STARDUST].sort());

  // 非法备份被拒绝，本机数据保留。
  const badBackups = [
    s => { s.shopOwned = []; },
    s => { s.shopOwned = { [DRAGON]: 'bad' }; },
    s => { s.shopOwned = { [DRAGON]: -1 }; },
    s => { s.shopEquipped = 'bad'; },
    s => { s.shopEquipped = { title: 1 }; },
    s => { s.shopEquipped = { frame: {} }; }
  ];
  badBackups.forEach((mutate, i) => {
    const env = JSON.parse(JSON.stringify(backup));
    mutate(env.state);
    const target = runtime({ version: 7, points: 7 });
    assert.throws(() => target.Store.importBackup(env), /备份/, `非法商店备份 #${i + 1} 被拒绝`);
    assert.strictEqual(target.Store.state.points, 7, `非法商店备份 #${i + 1} 保留本机数据`);
    assert.deepStrictEqual(plain(target.Store.state.shopOwned), {});
  });

  // 清空记录覆盖商店字段。
  r.Store.clearHistory();
  assert.deepStrictEqual(plain(r.Store.state.shopOwned), {}, '清空已购外观');
  assert.deepStrictEqual(plain(r.Store.state.shopEquipped), { title: '', frame: '' }, '清空已装备外观');
  assert.deepStrictEqual(plain(r.Rewards.shopStatus().owned), []);
  assert.strictEqual(r.Rewards.shopStatus().equipped.title, null);
});

// 7) 旧「升级前金币」摘要：商店消费只减金币，加回消费额后摘要不缩水、不被隐藏。
check('legacyPoints 加回商店消费：购买外观后升级前金币摘要不变', () => {
  const r = runtime({ version: 7, points: 300,
    achievement: { visited: {}, total: 0, points: 100, usedPhotos: {}, streak: { count: 0, last: 0 } } });
  assert.strictEqual(r.Rewards.legacyPoints(), 200, '升级前金币 = 当前金币 300 − 新版所得 100');
  r.Rewards.buyShopItem(APPRENTICE);
  assert.strictEqual(r.Store.state.points, 250, '购买后当前金币减少 50');
  assert.strictEqual(r.Rewards.legacyPoints(), 200, '商店消费加回，升级前金币摘要不缩水');
  r.Rewards.buyShopItem(STARDUST);
  r.Rewards.equipShopItem(STARDUST);
  assert.strictEqual(r.Store.state.points, 170, '再次购买后当前金币 170');
  assert.strictEqual(r.Rewards.legacyPoints(r.Store.state), 200, '装备不影响摘要');
});

console.log('ALL SHOP TESTS PASSED:', checks, 'checks');
