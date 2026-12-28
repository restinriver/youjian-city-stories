/* 图鉴册自测(无浏览器): node tests/test_codex.cjs */
const assert = require('assert');
const { runtime, photo, DAY, START } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }

const CATS = ['景点', '美食', '运动', '学习', '购物', '咖啡', '文化', '娱乐', '交通', '自然'];

// 1) 10 册按现有 10 个地点类别派生：册全集取当前地点库该类别 real 地点。
check('图鉴册按 10 个类别册派生，册全集按 real 过滤', () => {
  const r = runtime();
  const books = r.Rewards.codexBooks();
  assert.strictEqual(books.length, 10);
  assert.deepStrictEqual(Array.from(books, b => b.cat), CATS);
  assert.strictEqual(books.find(b => b.cat === '景点').total, 7);
  assert.strictEqual(books.find(b => b.cat === '文化').total, 11);
  assert.strictEqual(books.find(b => b.cat === '学习').total, 0);
  assert.strictEqual(books.find(b => b.cat === '学习').complete, false);
  assert.strictEqual(books.find(b => b.cat === '学习').items.length, 0);
  assert.ok(books.every(b => b.collected === 0));
  assert.ok(books.find(b => b.cat === '景点').items.every(it => it.collected === false && it.souvenir === null));
  assert.strictEqual(books.find(b => b.cat === '景点').emblem.name, '景点册徽', '每册有自己的一枚册徽');
  assert.strictEqual(books.find(b => b.cat === '文化').emblem.id, 'codex:文化');

  r.Store.addPoint({ name: '自建景点', lat: 31.23, lng: 121.47, cat: '景点' });
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').total, 7, '自建（real=false）不进册全集');
});

// 2) 照片打卡后已收集计数增加，收藏到的条目带纪念章。
check('照片打卡后已收集 +1 且该条目带纪念章', () => {
  const r = runtime();
  const p = r.Store.state.pointsDB.find(x => x.cat === '景点');
  r.Rewards.doCheckin(p, photo(r, p, 'codex-1'));
  const book = r.Rewards.codexBooks().find(b => b.cat === '景点');
  assert.strictEqual(book.collected, 1);
  const item = book.items.find(i => i.id === p.id);
  assert.strictEqual(item.collected, true);
  assert.ok(item.souvenir && typeof item.souvenir.code === 'string' && item.souvenir.code.startsWith('EXP-'));
});

// 3) 首次凑齐一册 → 一次性集齐奖励 +50 积分（只发一次）。
check('首次凑齐一册发一次性 +50 积分，重复不重发', () => {
  const r = runtime();
  r.Store.transaction(s => { s.pointsDB = [s.pointsDB.find(p => p.cat === '运动')]; });
  const mp = r.Store.state.pointsDB[0];
  const before = r.Store.state.points;
  const result = r.Rewards.doCheckin(mp, photo(r, mp, 'codex-complete'));
  assert.strictEqual(result.codexReward, 50);
  assert.deepStrictEqual(Array.from(result.newCodexCats), ['运动']);
  assert.strictEqual(r.Store.state.points, before + result.reward + 50 + result.dailyReward);
  const book = r.Rewards.codexBooks().find(b => b.cat === '运动');
  assert.strictEqual(book.total, 1);
  assert.strictEqual(book.collected, 1);
  assert.strictEqual(book.complete, true);
  assert.strictEqual(book.claimed, true);

  r.advance(DAY);
  const beforeAgain = r.Store.state.points;
  const again = r.Rewards.doCheckin(mp, photo(r, mp, 'codex-repeat'));
  assert.strictEqual(again.codexReward, 0);
  assert.deepStrictEqual(Array.from(again.newCodexCats), []);
  assert.strictEqual(r.Store.state.points, beforeAgain + again.reward + again.dailyReward);
});

// 4) 册全集变大、进度回退后：已领奖励不收回，claimed 仍为 true。
check('册全集变大回退后已领奖励不收回', () => {
  const r = runtime();
  r.Store.transaction(s => { s.pointsDB = [s.pointsDB.find(p => p.cat === '运动')]; });
  const mp = r.Store.state.pointsDB[0];
  r.Rewards.doCheckin(mp, photo(r, mp, 'codex-complete'));
  const pointsAfterAward = r.Store.state.points;
  r.Store.transaction(s => { s.pointsDB.push({ ...s.pointsDB[0], id: 'extra-sport', name: '新运动点' }); });
  const book = r.Rewards.codexBooks().find(b => b.cat === '运动');
  assert.strictEqual(book.total, 2);
  assert.strictEqual(book.collected, 1);
  assert.strictEqual(book.complete, false);
  assert.strictEqual(book.claimed, true);
  assert.strictEqual(r.Store.state.points, pointsAfterAward);
});

console.log('ALL CODEX TESTS PASSED:', checks, 'checks');
