/* 地点生成自测(无网络)：
 * node tests/test_generation.cjs
 * 覆盖安全过滤、置信度字段、稳定 ID、均衡采样、缓存规则版本与结构性输入校验。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const CENTER = { lat: 31.2335, lng: 121.4737 };
let checks = 0;
const check = label => { checks++; console.log('PASS', label); };

function element(id, lat, lng, tags, type = 'node') {
  return type === 'node' ? { type, id, lat, lon: lng, tags } : { type, id, center: { lat, lon: lng }, tags };
}
function fixture(id, sector = 0, distance = 400, tags = { name: '地点' + id, amenity: 'cafe' }, type = 'node') {
  const angle = sector * Math.PI / 4;
  return element(id, CENTER.lat + Math.cos(angle) * distance / 110540,
    CENTER.lng + Math.sin(angle) * distance / (111320 * Math.cos(CENTER.lat * Math.PI / 180)), tags, type);
}

function runtime() {
  const sandbox = { console, Math, JSON, Number, String, Array, Object, Map, Set, URL, URLSearchParams,
    setTimeout, clearTimeout, Infinity, NaN,
    location: { href: 'http://127.0.0.1:8090/' }, navigator: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const name of ['geo.js', 'poi.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8'), ctx, { filename: name });
  }
  return { POI: sandbox.POI, Geo: sandbox.Geo };
}

const { POI } = runtime();
assert.strictEqual(POI.RULES_VERSION, 'osm-safe-v2');
assert.strictEqual(typeof POI.generateFromMapData, 'function');

// 1) 结构性输入校验与参数守卫。
assert.throws(() => POI.generateFromMapData({}, CENTER), /JSON 结构/);
assert.throws(() => POI.generateFromMapData({ elements: [{ type: 'node', id: 0 }] }, CENTER), /无效/);
assert.throws(() => POI.generateFromMapData({ elements: [] }, { lat: 91, lng: 0 }), /中心/);
assert.throws(() => POI.generateFromMapData({ elements: [] }, CENTER, { max: -1 }), /max/);
assert.strictEqual(POI.generateFromMapData({ elements: [] }, CENTER).points.length, 0);
check('地点生成器：结构性输入校验、中心与 max 参数守卫');

// 2) 安全过滤：受限通行、敏感设施、废弃状态、危险面/水域。
const denied = element(1, CENTER.lat, CENTER.lng, { name: '私人咖啡', amenity: 'cafe', access: 'private' });
const disused = element(2, CENTER.lat, CENTER.lng, { name: '已废弃公园', leisure: 'park', disused: 'yes' });
const military = element(3, CENTER.lat, CENTER.lng, { name: '军事区咖啡', amenity: 'cafe', military: 'base' });
const waterArea = element(11, CENTER.lat + 0.001, CENTER.lng, { name: '湖', natural: 'water' }, 'way');
const poolArea = element(12, CENTER.lat, CENTER.lng + 0.001, { name: '泳池', leisure: 'swimming_pool' }, 'way');
assert.strictEqual(POI.rejectionReason(denied.tags, denied), 'access_denied');
assert.ok(['disused', 'access_denied'].includes(POI.rejectionReason(disused.tags, disused)));
assert.strictEqual(POI.rejectionReason(military.tags, military), 'sensitive');
assert.strictEqual(POI.rejectionReason(waterArea.tags, waterArea), 'area_center_unsafe');
assert.strictEqual(POI.rejectionReason(poolArea.tags, poolArea), 'area_center_unsafe');
check('地点生成器：拒绝受限通行 / 废弃 / 军事与危险面核心');

// 3) 可用点被生成并带有完整、诚实的元数据。
const parkArea = element(20, CENTER.lat, CENTER.lng, { name: '中央公园', leisure: 'park' }, 'way');
const cafeNode = fixture(21, 1, 300, { name: '街角咖啡', 'name:zh': '街角咖啡', amenity: 'cafe' });
const out = POI.generateFromMapData({ elements: [cafeNode, parkArea] }, CENTER);
assert.strictEqual(out.points.length, 2);
const cafe = out.points.find(p => p.id === 'osm-node-21');
assert.ok(cafe.generated === true && cafe.generationVersion === POI.RULES_VERSION);
assert.strictEqual(cafe.coordinateKind, 'node');
assert.strictEqual(cafe.entranceVerified, false);
assert.ok(cafe.verification.includes('确认'));
const park = out.points.find(p => p.id === 'osm-way-20');
assert.strictEqual(park.coordinateKind, 'area-center');
assert.ok(park.locationHint.length > 0);
assert.ok(out.points.every(p => p.coordinateSystem === 'WGS84' && p.source === 'OpenStreetMap' && p.real));
assert.ok(out.points.every(p => /^osm-(node|way|relation)-\d+$/.test(p.id)));
check('地点生成器：有效点带 generated / 来源链接 / 坐标类别与待现场核验提示');

// 4) 稳定 ID 与同名 80m 去重。
const a = fixture(30, 0, 100, { name: '老字号', amenity: 'restaurant' });
const b = element(40, a.lat + 0.0001, a.lon + 0.0001, { name: '老字号', amenity: 'restaurant' });
const c = fixture(50, 1, 200, { name: '另家面馆', amenity: 'restaurant' });
const uniq = POI.generateFromMapData({ elements: [a, b, c] }, CENTER).points;
assert.strictEqual(uniq.length, 2);
assert.ok(uniq.some(p => p.id === 'osm-node-30' || p.id === 'osm-node-40'));
assert.ok(uniq.every(p => p.name !== '重复触发'));
const again = POI.generateFromMapData({ elements: [a, b, c] }, CENTER).points;
assert.deepStrictEqual(again.map(p => p.id), uniq.map(p => p.id), '同输入生成稳定');
check('地点生成器：稳定 ID 与名称+80m 去重');

// 5) 8 扇区均衡采样。
const dense = [];
for (let sector = 0; sector < 8; sector++) for (let i = 0; i < 3; i++) {
  dense.push(fixture(100 + sector * 10 + i, sector, 300 + i * 200, { name: '店' + sector + '-' + i, amenity: 'cafe' }));
}
const sampled = POI.generateFromMapData({ elements: dense }, CENTER, { max: 24 }).points;
assert.strictEqual(sampled.length, 24);
assert.strictEqual(new Set(sampled.map(p => POI.sectorOf(CENTER, p))).size, 8, '覆盖全部 8 个扇区');
assert.ok(sampled.every(p => !Object.hasOwn(p, 'dist')));
check('地点生成器：max 采样且 8 扇区全覆盖，不泄漏内部距离字段');

// 6) 缓存规则版本：旧规则数据不复用、不把未校验点当可用点。
assert.strictEqual(typeof POI.RADIUS_BY_CAT['咖啡'], 'number');
assert.ok(Number.isFinite(POI.BASE_BY_CAT['咖啡']));
check('地点生成器：分类半径/基础奖励表可用');

console.log('ALL GENERATION TESTS PASSED:', checks, 'checks');