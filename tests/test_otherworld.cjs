/* 异世界图鉴 · 异世界生物（景点册）自测(无浏览器): node tests/test_otherworld.cjs */
const assert = require('assert');
const { runtime: baseRuntime, photo, DAY, START } = require('./helpers/sandbox.cjs');
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }
const plain = v => JSON.parse(JSON.stringify(v));
const CATS = ['景点', '美食', '运动', '学习', '购物', '咖啡', '文化', '娱乐', '交通', '自然'];
const CENTER = { lat: 31.2335, lng: 121.4737 };
function runtime(initial) {
  const r = baseRuntime(initial);
  if (!(initial && Array.isArray(initial.pointsDB))) r.Rewards.ensureOtherworldPoints(CENTER);
  return r;
}
function realSights(r) {
  if (!r.Rewards.otherworldPoints().length) r.Rewards.ensureOtherworldPoints(CENTER);
  return r.Rewards.otherworldPoints().filter(p => p.cat === '景点');
}
function sightBook(r) {
  if (!r.Rewards.otherworldPoints().length) r.Rewards.ensureOtherworldPoints(CENTER);
  return r.Rewards.otherworldCodex().find(b => b.cat === '景点');
}

// 1) 同地点固定得同种：只按地点 id 派生，重新加载 / 改名都不变。
check('同地点固定得同种异世界生物：按地点 id 派生，与地点名 / 类别无关', () => {
  const r = runtime();
  const id = realSights(r)[0].id;
  const a = r.Rewards.otherworldCreature(id);
  assert.ok(a && typeof a.id === 'string' && a.id && typeof a.name === 'string' && a.name, '生物有种 id 与名字');
  assert.ok(typeof a.icon === 'string' && a.icon, '生物有图标');
  assert.deepStrictEqual(r.Rewards.otherworldCreature(id), a, '同地点 id 每次派生同种');
  assert.deepStrictEqual(plain(runtime().Rewards.otherworldCreature(id)), plain(a), '重新加载后仍同种');

  const species = new Set();
  for (let i = 0; i < 40; i++) species.add(r.Rewards.otherworldCreature('seed-place-' + i).id);
  assert.ok(species.size > 1, '不同地点 id 可派生出不同种');
  assert.ok(Array.from(species).every(sid => sid !== 'undefined'));

  const item = sightBook(r).items.find(it => it.id === id);
  assert.strictEqual(item.species, a.id);
  assert.strictEqual(item.name, a.name);
  assert.strictEqual(item.icon, a.icon);
  assert.strictEqual(item.obtained, false);

  r.Store.transaction(s => {
    const p = s.pointsDB.find(p => p.id === id);
    p.name = '改过名的景点';
    p.cat = '文化';
  });
  const moved = sightBook(r).items.find(it => it.id === id);
  assert.strictEqual(moved, undefined, '改类别后不再属于景点册全集');
  r.Store.transaction(s => {
    const p = s.pointsDB.find(p => p.id === id);
    p.cat = '景点';
  });
  const renamed = sightBook(r).items.find(it => it.id === id);
  assert.strictEqual(renamed.name, a.name, '改地点名不改变物种');
  assert.strictEqual(renamed.species, a.id);
  assert.strictEqual(renamed.pointName, '改过名的景点');
});

// 2) 10 类别 = 10 册；第一版只开放「景点」册；册全集 = 当前地点库该类别异世界打卡点。
check('异世界图鉴 10 类别 = 10 册，第一版只做「景点」册（册全集随地点库重算）', () => {
  const r = runtime();
  assert.strictEqual(r.Store.state.version, 7, 'state 仍为 version 7');
  assert.deepStrictEqual(plain(r.Rewards.OTHERWORLD_OPEN_CATS), ['景点'], '第一版只开放景点册');
  assert.ok(!Object.keys(r.Store.state).some(k => /otherworld/i.test(k)), '不另落第二套进度字段');

  const books = r.Rewards.otherworldCodex();
  assert.strictEqual(books.length, 10, '10 类别 = 10 册');
  assert.deepStrictEqual(Array.from(books, b => b.cat), CATS);
  assert.ok(books.every(b => b.name === b.cat + '册'), '册名 = 类别 + 册');
  assert.deepStrictEqual(Array.from(books.filter(b => b.open), b => b.cat), ['景点'], '第一版只做景点册');

  const study = books.find(b => b.cat === '学习');
  assert.strictEqual(study.open, false);
  assert.strictEqual(study.total, 0, '未开放册不列册全集');
  assert.strictEqual(study.collected, 0);
  assert.strictEqual(study.complete, false);
  assert.deepStrictEqual(plain(study.items), []);
  assert.deepStrictEqual(plain(study.obtained), []);
  assert.deepStrictEqual(plain(study.missing), []);
  const culture = books.find(b => b.cat === '文化');
  assert.strictEqual(culture.open, false);
  assert.strictEqual(culture.total, 0, '有地点但未开放册仍为空');

  const sight = books.find(b => b.cat === '景点');
  assert.strictEqual(sight.open, true);
  assert.strictEqual(sight.total, realSights(r).length, '册全集 = 当前地点库 world=otherworld 景点');
  assert.strictEqual(sight.total, 8);
  assert.strictEqual(sight.collected, 0);
  assert.strictEqual(sight.complete, false);
  assert.strictEqual(sight.obtained.length, 0);
  assert.strictEqual(sight.missing.length, 8);
  assert.deepStrictEqual(Array.from(sight.missing, it => it.id), Array.from(realSights(r), p => p.id));
  assert.ok(sight.missing.every(it => it.obtained === false && it.name && it.pointName && it.icon), '未获得也带名字（可显示灰色剪影 + 名字）');

  // 现实地点 / 自建不进册全集；新增异世界景点进册全集且初始未得；删除后跟着重算。
  r.Store.addPoint({ name: '自建景点', lat: 31.23, lng: 121.47, cat: '景点' });
  assert.strictEqual(sightBook(r).total, 8, '自建点不属于异世界，不进册全集');
  const src = realSights(r)[0];
  r.Store.transaction(s => {
    s.pointsDB.push({ ...src, id: 'ow-extra-sight', name: '新景点', lat: 31.241, lng: 121.481, real: false, world: 'otherworld', cat: '景点' });
  });
  const grown = sightBook(r);
  assert.strictEqual(grown.total, 9, '新增异世界景点后册全集增加');
  const added = grown.items.find(it => it.id === 'ow-extra-sight');
  assert.ok(added && added.obtained === false);
  assert.strictEqual(added.name, r.Rewards.otherworldCreature('ow-extra-sight').name);
  assert.strictEqual(grown.missing.length, 9);
  r.Store.transaction(s => { s.pointsDB = s.pointsDB.filter(p => p.id !== src.id); });
  assert.strictEqual(sightBook(r).total, 8, '删除异世界景点后册全集减少');
  assert.ok(!sightBook(r).items.some(it => it.id === src.id));
});

// 3) 每个地点首次照片打卡得一只；同地点重复不新增；演示照常、到访与无照片旧到访不计。
check('首次照片打卡得一只异世界生物；重复不新增；到访不计、演示照常', () => {
  const r = runtime();
  const sights = realSights(r);
  const p = sights[0];
  const creature = r.Rewards.otherworldCreature(p.id);

  // 到访（后台到达记录）不计；旧的无照片到访记录也不计。
  r.Store.mergeArrivalVisits([{ id: 'ow-arrival', pointId: p.id, name: p.name, lat: p.lat, lng: p.lng,
    accuracy: 10, ts: r.now(), dwellMs: 30000, source: 'android-background' }]);
  assert.strictEqual(sightBook(r).collected, 0, '到访不计入异世界图鉴');
  r.Store.transaction(s => { s.visited[p.id] = { count: 1, firstTs: r.now(), lastTs: r.now() }; });
  assert.strictEqual(sightBook(r).collected, 0, '无照片旧到访不计入异世界图鉴');

  // 首次照片打卡（演示照常）得一只。
  const res = r.Rewards.doCheckin(p, photo(r, p, 'ow-first', { simulated: true }));
  assert.strictEqual(res.first, true);
  assert.ok(res.otherworldCreature, '首次照片打卡返回获得的异世界生物');
  assert.strictEqual(res.otherworldCreature.id, creature.id);
  assert.strictEqual(res.otherworldCreature.name, creature.name);
  assert.strictEqual(res.otherworldCreature.icon, creature.icon);
  assert.strictEqual(res.otherworldCreature.pointId, p.id);
  assert.strictEqual(res.otherworldCreature.pointName, p.name);

  let book = sightBook(r);
  assert.strictEqual(book.collected, 1);
  assert.strictEqual(book.obtained.length, 1);
  const got = book.obtained[0];
  assert.strictEqual(got.id, p.id);
  assert.strictEqual(got.obtained, true);
  assert.strictEqual(got.name, creature.name);
  assert.strictEqual(book.missing.length, book.total - 1);
  assert.ok(!book.missing.some(it => it.id === p.id));
  assert.strictEqual(book.complete, false);

  // 同地点重复打卡不新增、不得第二只。
  r.advance(DAY);
  const repeat = r.Rewards.doCheckin(p, photo(r, p, 'ow-repeat'));
  assert.strictEqual(repeat.first, false);
  assert.strictEqual(repeat.otherworldCreature, null, '重复打卡不再得一只');
  book = sightBook(r);
  assert.strictEqual(book.collected, 1, '同地点只记一只');
  assert.strictEqual(book.obtained[0].name, creature.name, '同地点仍是同种');
  assert.strictEqual(book.obtained[0].species, got.species);

  // 另一个地点首访各得各的固定种。
  const p2 = sights[1];
  const res2 = r.Rewards.doCheckin(p2, photo(r, p2, 'ow-second'));
  assert.ok(res2.otherworldCreature);
  assert.strictEqual(res2.otherworldCreature.id, r.Rewards.otherworldCreature(p2.id).id);
  book = sightBook(r);
  assert.strictEqual(book.collected, 2);
  assert.strictEqual(book.obtained.length, 2);
  assert.strictEqual(book.missing.length, book.total - 2);
});

// 4) 独立于图鉴册：原图鉴册照旧不改名、原字段 / 已领 / 奖励语义不变；两套结果互不影响。
check('与原「图鉴册」相互独立：不改名、不共享已领 / 领奖、结果互不影响', () => {
  const r = runtime();
  const before = plain(r.Rewards.codexBooks());
  const sightBefore = before.find(b => b.cat === '景点');
  assert.strictEqual(sightBefore.name, '景点册', '原图鉴册册名照旧');
  assert.strictEqual(sightBefore.emblem.name, '景点册徽', '原图鉴册册徽照旧');
  assert.strictEqual(sightBefore.collected, 0);

  const p = realSights(r)[0];
  const res = r.Rewards.doCheckin(p, photo(r, p, 'ow-indep'));
  assert.ok(res.otherworldCreature);
  const codex = plain(r.Rewards.codexBooks());
  assert.deepStrictEqual(Array.from(codex, b => b.name), Array.from(before, b => b.name), '原图鉴册 10 册名称不变');
  assert.deepStrictEqual(Array.from(codex, b => b.emblem.name), Array.from(before, b => b.emblem.name));
  assert.strictEqual(codex.find(b => b.cat === '景点').collected, 0, '异世界打卡点不计入现实图鉴册');
  assert.strictEqual(codex.find(b => b.cat === '景点').claimed, false, '异世界图鉴不触发原图鉴册领奖');
  const realPoint = r.Store.state.pointsDB.find(x => x.real === true && x.cat === '景点');
  r.Rewards.doCheckin(realPoint, photo(r, realPoint, 'real-indep'));
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').collected, 1, '现实图鉴册照旧按 real 景点的纪念章收集');
  assert.strictEqual(sightBook(r).collected, 1, '现实地点打卡不进入异世界图鉴');
  assert.ok(!Object.prototype.hasOwnProperty.call(r.Store.state.codexClaimed, '景点'));
  const own = sightBook(r);
  assert.strictEqual(own.collected, 1);
  assert.ok(!('claimed' in own), '异世界图鉴不共享原图鉴册已领标记');
  assert.ok(!('emblem' in own), '异世界图鉴不共享原图鉴册册徽');

  // 两套结果互不影响（返回副本，改一套不改另一套）。
  const ow = r.Rewards.otherworldCodex();
  const cb = r.Rewards.codexBooks();
  ow.find(b => b.cat === '景点').name = '被改';
  ow.find(b => b.cat === '景点').items[0].name = '被改';
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').name, '景点册');
  assert.strictEqual(sightBook(r).name, '景点册');
  assert.notStrictEqual(sightBook(r).items[0].name, '被改');
  cb.find(b => b.cat === '景点').name = '被改';
  cb.find(b => b.cat === '景点').items[0].name = '被改';
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').name, '景点册');
  assert.strictEqual(sightBook(r).items[0].pointName, p.name, '原图鉴册改动不污染异世界图鉴');

  // 清空打卡记录：两套收集都从照片事实派生，一起清零；原图鉴册仍不改名。
  r.Store.clearHistory();
  assert.strictEqual(sightBook(r).collected, 0, '清空后异世界图鉴归零');
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').collected, 0);
  assert.strictEqual(r.Rewards.codexBooks().find(b => b.cat === '景点').name, '景点册');
  assert.strictEqual(r.Store.state.version, 7);
});

// 5) 集齐景点册：complete = 全册全集已得，未得清空；版本仍 7；不新增状态字段。
check('集齐景点册：已得 / 未得 / complete 正确，state 仍 version 7', () => {
  const r = runtime();
  const sights = realSights(r);
  for (let i = 0; i < sights.length; i++) {
    if (i) r.advance(DAY);
    const res = r.Rewards.doCheckin(sights[i], photo(r, sights[i], 'ow-all-' + i));
    assert.ok(res.otherworldCreature, '每个地点首访各得一只');
  }
  const book = sightBook(r);
  assert.strictEqual(book.collected, book.total);
  assert.strictEqual(book.obtained.length, book.total);
  assert.strictEqual(book.missing.length, 0);
  assert.strictEqual(book.complete, true);
  assert.deepStrictEqual(Array.from(book.obtained, it => it.id).sort(), Array.from(sights, p => p.id).sort());
  // 原图鉴册仍按现实地点独立统计，不被异世界打卡点触发。
  const codex = r.Rewards.codexBooks().find(b => b.cat === '景点');
  assert.strictEqual(codex.name, '景点册');
  assert.strictEqual(codex.complete, false);
  assert.strictEqual(codex.claimed, false);
  assert.strictEqual(r.Store.state.version, 7);
  assert.ok(!Object.keys(r.Store.state).some(k => /otherworld/i.test(k)), '状态结构未新增第二套进度字段');
});

// 6) 旧照片打卡事实也派生异世界生物；未开放类别首访得生物但不进景点册。
check('旧照片打卡事实照常派生；未开放类别不影响景点册', () => {
  const seed = baseRuntime();
  seed.Rewards.ensureOtherworldPoints(CENTER);
  const legacyPoint = seed.Rewards.otherworldPoints().find(p => p.cat === '景点');
  const legacy = baseRuntime({ version: 4, points: 0,
    checkins: [{ pointId: legacyPoint.id, name: legacyPoint.name, cat: '景点', ts: START - 3600000, reward: 11,
      photoId: 'legacy-photo', photoVerified: true }],
    visited: {} });
  legacy.Rewards.ensureOtherworldPoints(CENTER);
  assert.strictEqual(legacy.Store.state.version, 7);
  const legacyBook = sightBook(legacy);
  const legacyItem = legacyBook.items.find(it => it.id === legacyPoint.id);
  assert.ok(legacyItem && legacyItem.obtained === true, '旧照片打卡事实也算已得');
  assert.strictEqual(legacyBook.collected, 1);
  assert.strictEqual(legacyItem.name, legacy.Rewards.otherworldCreature(legacyPoint.id).name);

  const r = runtime();
  const culture = r.Rewards.otherworldPoints().find(p => p.cat === '文化');
  const res = r.Rewards.doCheckin(culture, photo(r, culture, 'ow-culture'));
  assert.strictEqual(res.first, true);
  assert.ok(res.otherworldCreature, '每个地点首访都得一只');
  assert.strictEqual(res.otherworldCreature.id, r.Rewards.otherworldCreature(culture.id).id);
  const cultureBook = r.Rewards.otherworldCodex().find(b => b.cat === '文化');
  assert.strictEqual(cultureBook.open, false, '第一版不开放文化册');
  assert.strictEqual(cultureBook.collected, 0);
  assert.strictEqual(sightBook(r).collected, 0, '未开放类别不影响景点册');
});

console.log('ALL OTHERWORLD CODEX TESTS PASSED:', checks, 'checks');
