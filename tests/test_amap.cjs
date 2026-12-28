/* 高德地图（路线 B）自测：node tests/test_amap.cjs
 * 覆盖：typecode 映射（含兜底丢弃）/ 城市触发预算 / nearby 不进 state 与备份 /
 *       showRoute mode（3 种，切换才发 1 次）/ 切 mapMode 不发请求。
 * 沿用 tests/helpers/sandbox.cjs 的 vm 沙盒 + 假时钟 + 内存 localStorage 接缝。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { runtime: baseRuntime } = require('./helpers/sandbox.cjs');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CENTER = { lat: 31.2335, lng: 121.4737 };
let checks = 0;
function check(label, fn) { fn(); checks += 1; console.log('PASS', label); }
const plain = v => JSON.parse(JSON.stringify(v));

// 在 baseRuntime 的沙盒里补上 POI 模块。
function runtime(initial) {
  const r = baseRuntime(initial);
  vm.runInContext(read('js/poi.js'), r, { filename: 'js/poi.js' });
  return r;
}

const RAW = {
  id: 'B0FF1234', name: '星巴克', typecode: '050500',
  location: '121.4737,31.2335', address: '南京路', type: '餐饮服务;咖啡厅;咖啡厅',
  business: { rating: '4.6', open_time: '07:00-22:00', area: '人民广场' }, adcode: '310101'
};

// 1) typecode → 现有 10 类映射（含兜底丢弃）
check('高德 typecode → 现有 10 类；映射不上丢弃', () => {
  const r = runtime();
  const { POI } = r;
  assert.strictEqual(POI.amapCatFor('050500'), '咖啡');
  assert.strictEqual(POI.amapCatFor('050100'), '美食');
  assert.strictEqual(POI.amapCatFor('060100'), '购物');
  assert.strictEqual(POI.amapCatFor('110000'), '景点');
  assert.strictEqual(POI.amapCatFor('110100'), '自然');
  assert.strictEqual(POI.amapCatFor('140500'), '学习');
  assert.strictEqual(POI.amapCatFor('150200'), '交通');
  assert.strictEqual(POI.amapCatFor('090000'), null, '医疗未命中 → null');
  assert.strictEqual(POI.amapCatFor('999999'), null);
  assert.strictEqual(POI.amapCatFor(''), null);

  const unmapped = POI.amapPoiToPoint({ ...RAW, typecode: '090100' }, CENTER);
  assert.strictEqual(unmapped, null, '未命中 typecode 的 POI 被丢弃');

  const p = POI.amapPoiToPoint(RAW, CENTER);
  assert.strictEqual(p.id, 'amap:B0FF1234', 'point.id = amap: + 高德 poi id');
  assert.strictEqual(p.cat, '咖啡');
  assert.strictEqual(p.rating, 4.6, 'rating 详情');
  assert.strictEqual(p.openHours, '07:00-22:00', 'openHours 详情');
  assert.strictEqual(p.area, '人民广场', 'area 商圈');
  assert.strictEqual(p.adcode, '310101');
  assert.ok(!('typecode' in p), 'typecode 只内部用');
  // GCJ-02 → WGS-84：反算回 GCJ 应贴近原输入
  const back = r.Geo.wgs2gcj(p.lat, p.lng);
  assert.ok(Math.abs(back.lat - 31.2335) < 0.0002 && Math.abs(back.lng - 121.4737) < 0.0002, '坐标按 WGS-84 存储');
});

// 2) 城市主触发预算：第一次进城市 1 次周边请求，同城不再发
check('城市主触发预算：新城市 1 轮 1 请求，同城不自动', () => {
  const r = runtime();
  const gate = r.POI.cityGate;
  gate.reset();
  assert.strictEqual(gate.enter('310000'), true, '新城市 → 允许 1 轮');
  assert.strictEqual(gate.nextPage(), 1, '第 1 页');
  assert.strictEqual(gate.requests, 1, '第 1 轮 = 1 次请求');
  assert.strictEqual(gate.enter('310000'), false, '同城 → 不自动');
  assert.strictEqual(gate.nextPage(), 2, '加载更多 → page_num+1（1 次）');
  assert.strictEqual(gate.requests, 2);
  assert.strictEqual(gate.enter('320000'), true, '换城市 → 重新 1 轮');
  // URL 契约：page_size=25 / page_num=1 / serviceHost 时不出现 key
  const url = r.POI.amapAroundUrl(CENTER, { serviceHost: 'https://x/_AMapService', page: 1 });
  assert.ok(/\/v5\/place\/around\?/.test(url), 'v5 place around');
  assert.ok(/page_size=25/.test(url) && /page_num=1/.test(url), '默认 1 页 25 条');
  assert.ok(!/key=/.test(url), 'serviceHost 模式前端不拿 key');
});

// 3) 高德 POI 只进内存 nearby：不进 state / 不进 exportBackup
check('高德 POI 只进内存 POI.nearby：不进 state、不进备份', () => {
  const r = runtime();
  const p = r.POI.amapPoiToPoint(RAW, CENTER);
  const before = JSON.stringify(r.Store.state);
  r.POI.setNearby([p]);
  assert.strictEqual(r.POI.nearby.length, 1);
  assert.strictEqual(JSON.stringify(r.Store.state), before, 'state 不变');
  assert.ok(!/amap:/.test(JSON.stringify(r.Store.state)), 'state 不含 amap 点');
  assert.ok(!/amap:/.test(JSON.stringify(r.Store.exportBackup())), '备份不含 amap 点');
  r.POI.clearNearby();
  assert.strictEqual(r.POI.nearby.length, 0);
});

// 4) showRoute mode：3 种（walking / riding / driving）+ 默认步行 + 切换才发 1 次请求
function mapAmapSandbox(fetchImpl) {
  const sb = { console, Math, JSON, Number, String, Array, Object, Map, Set, RegExp, Date,
    parseInt, parseFloat, isFinite, isNaN, URLSearchParams, encodeURIComponent, Promise };
  sb.window = sb; sb.globalThis = sb;
  sb.localStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
  sb.fetch = fetchImpl;
  vm.runInNewContext(read('js/geo.js'), sb, { filename: 'js/geo.js' });
  vm.runInNewContext(read('js/map-amap.js'), sb, { filename: 'js/map-amap.js' });
  return sb;
}
const V3 = mode => ({
  status: '1',
  route: { paths: [{ distance: '1234', duration: '900', steps: [{ polyline: '121.4737,31.2335;121.4740,31.2340' }] }] },
  data: mode === 'riding' ? { paths: [{ distance: '2000', duration: '600', steps: [{ polyline: '121.4737,31.2335;121.4742,31.2342' }] }] } : undefined
});
async function showRouteModes() {
  let calls = 0;
  const sb = mapAmapSandbox(async url => {
    calls += 1;
    const riding = /bicycling/.test(String(url));
    return { ok: true, status: 200, json: async () => (riding
      ? { status: '1', data: { paths: [{ distance: '2000', duration: '600', steps: [{ polyline: '121.4737,31.2335;121.4742,31.2342' }] }] } }
      : V3('walking')) };
  });
  sb.MapAmap.saveConfig({ jsKey: 'k', securityJsCode: '', serviceHost: '' });
  const from = { lat: 31.2335, lng: 121.4737 }, to = { lat: 31.2345, lng: 121.4745 };
  const walking = await sb.MapAmap.requestRoute('walking', from, to);
  assert.strictEqual(calls, 1, '默认步行 1 次请求');
  assert.ok(walking.points.length >= 2 && walking.distance === 1234, '步行路线几何 / 距离');
  await sb.MapAmap.requestRoute('riding', from, to);
  assert.strictEqual(calls, 2, '切骑行只再发 1 次');
  await sb.MapAmap.requestRoute('driving', from, to);
  assert.strictEqual(calls, 3, '切驾车只再发 1 次');
  checks += 1; console.log('PASS showRoute mode：3 种、切换才发 1 次请求');
}

// 5) 切 mapMode 不发请求（setMode 不调 fetch / requestRoute）
async function switchModeNoFetch() {
  let fetches = 0, routeCalls = 0;
  const sb = { console, Math, JSON, Number, String, Array, Object, Map, Set, RegExp, Date,
    parseInt, parseFloat, isFinite, isNaN, Promise,
    fetch: () => { fetches += 1; return Promise.reject(new Error('no fetch')); },
    MapAmap: { isReady: () => false, requestRoute: () => { routeCalls += 1; }, isConfigured: () => false } };
  sb.window = sb; sb.globalThis = sb;
  vm.runInNewContext(read('js/map.js'), sb, { filename: 'js/map.js' });
  assert.deepStrictEqual(Array.from(sb.MapView.ROUTE_MODES), ['walking', 'riding', 'driving'], '导出 3 种出行方式');
  assert.strictEqual(sb.MapView.normalizeRouteMode('bogus'), 'walking', '默认步行');
  await sb.MapView.setMode('otherworld');
  await sb.MapView.setMode('reality');
  assert.strictEqual(fetches, 0, '切 mapMode 不发 fetch');
  assert.strictEqual(routeCalls, 0, '切 mapMode 不发路线请求');
  checks += 1; console.log('PASS 切 mapMode 不发请求');
}

// 6) 旧版免 key 地图（未配置高德）仍有 OSRM 路线兜底，而不是永远直线
async function osrmFallback() {
  let seen = '';
  const sb = { console, Math, JSON, Number, String, Array, Object, Map, Set, RegExp, Date,
    parseInt, parseFloat, isFinite, isNaN, Promise,
    fetch: async url => { seen = String(url); return { ok: true, status: 200, json: async () => ({ routes: [{ distance: 1234, duration: 300, geometry: { coordinates: [[121.4737, 31.2335], [121.474, 31.234]] } }] }) }; } };
  sb.window = sb; sb.globalThis = sb;
  vm.runInNewContext(read('js/map.js'), sb, { filename: 'js/map.js' });
  const plan = await sb.MapView.osrmRoute('walking', { lat: 31.2335, lng: 121.4737 }, { lat: 31.234, lng: 121.474 });
  assert.ok(/routing\.openstreetmap\.de/.test(seen), 'OSRM 路由地址');
  assert.strictEqual(plan.distance, 1234);
  assert.strictEqual(plan.durationSec, 300);
  assert.strictEqual(plan.points.length, 2);
  // 三种出行方式时长各不相同（步行用 OSRM、骑行/驾车按现实时速估算）
  const est = sb.MapView.estimateDurationSec;
  assert.ok(est('walking', 1000) > est('riding', 1000) && est('riding', 1000) > est('driving', 1000), '步行 > 骑行 > 驾车 时长');
  assert.notStrictEqual(est('walking', 1000), est('riding', 1000));
  const ridePlan = await sb.MapView.osrmRoute('riding', { lat: 31.2335, lng: 121.4737 }, { lat: 31.234, lng: 121.474 });
  assert.strictEqual(ridePlan.durationSec, est('riding', 1234), '骑行时长 = 现实时速估算');
  const drivePlan = await sb.MapView.osrmRoute('driving', { lat: 31.2335, lng: 121.4737 }, { lat: 31.234, lng: 121.474 });
  assert.ok(drivePlan.durationSec < ridePlan.durationSec, '驾车快于骑行');
  // 远离异世界打卡点（5×5 无点）→ 不显示「荒野·xx」区块
  assert.deepStrictEqual(Array.from(sb.MapView.otherworldDistrictFeatures({ lat: 0, lng: 0 }, [])), [], '远处无点不显示区块');
  checks += 1; console.log('PASS 旧版免 key 地图 OSRM 路线兜底 + 三出行方式时长估算 + 远处无区块');
}

(async () => {
  await showRouteModes();
  await switchModeNoFetch();
  await osrmFallback();
  console.log('ALL AMAP TESTS PASSED:', checks, 'checks');
})().catch(err => { console.error(err); process.exitCode = 1; });
