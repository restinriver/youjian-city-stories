/* 抓取上海人民广场周边真实 POI，生成 tests/fixtures/catalog.js 的 WGS-84 数据。
   仅供主代理离线预览使用；页面运行时仍走 POI.loadAround 实时抓取。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '..', 'tests', 'fixtures', 'catalog.js');

const LAT = 31.2335, LNG = 121.4737; // 上海人民广场（WGS-84）
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];

const RADIUS_BY_CAT = { '咖啡': 110, '美食': 150, '购物': 200, '文化': 160, '景点': 190, '自然': 240, '运动': 220, '学习': 150, '娱乐': 170, '交通': 170, '打卡': 150 };
const BASE_BY_CAT = { '咖啡': 12, '美食': 15, '购物': 18, '文化': 18, '景点': 16, '自然': 20, '运动': 18, '学习': 16, '娱乐': 16, '交通': 14, '打卡': 14 };

function catFor(tags) {
  const am = tags.amenity || '';
  if (am) {
    if (/^cafe$/.test(am)) return '咖啡';
    if (/^(fast_food|restaurant|food_court|bar|pub|biergarten|ice_cream)$/.test(am)) return '美食';
    if (/^(library|cinema|theatre|arts_centre|community_centre|events_venue)$/.test(am)) return '文化';
    if (/^(bus_station|subway_station|ferry_terminal|taxi)$/.test(am)) return '交通';
  }
  if (tags.leisure) {
    if (/^(park|garden|playground|dog_park|nature_reserve)$/.test(tags.leisure)) return '自然';
    if (/^(sports_centre|stadium|pitch|track|fitness_centre|swimming_pool)$/.test(tags.leisure)) return '运动';
  }
  if (tags.shop && /^(mall|department_store|supermarket|convenience|clothes|shoes|books)$/.test(tags.shop)) return '购物';
  if (tags.tourism) {
    if (/^(museum|gallery|artwork|monument|memorial|castle|ruins)$/.test(tags.tourism)) return '文化';
    if (/^(attraction|viewpoint|zoo|theme_park|aquarium)$/.test(tags.tourism)) return '景点';
  }
  if (tags.historic) return '文化';
  if (tags.natural && /^(wood|water|beach|peak|wetland|grass)$/.test(tags.natural)) return '自然';
  if (tags.shop) return '购物';
  return null;
}

function describe(tags) {
  if (tags.cuisine) return '供应：' + String(tags.cuisine).split(';').slice(0, 2).join('、');
  if (tags.amenity === 'cafe') return '咖啡馆 · 手冲与甜点';
  if (tags.amenity === 'restaurant') return '餐厅 · 堂食与外带';
  if (tags['amenity'] && /^(fast_food|food_court)$/.test(tags.amenity)) return '快餐与小食';
  if (tags.leisure === 'park') return '公园 · 绿地与步道';
  if (tags.leisure === 'garden') return '花园 · 休憩绿地';
  if (tags.leisure === 'playground') return '儿童游乐场';
  if (tags.shop === 'mall') return '购物中心 · 百货与品牌';
  if (tags.shop === 'department_store') return '百货商场';
  if (tags.shop === 'supermarket') return '大型超市';
  if (tags.tourism === 'museum') return '博物馆 · 常设展览';
  if (tags.tourism === 'gallery') return '美术馆 · 展览空间';
  if (tags.tourism === 'attraction') return '旅游景点';
  if (tags.tourism === 'viewpoint') return '观景台 · 城市景观';
  if (tags.historic) return '历史建筑 · 文保单位';
  if (tags.amenity === 'library') return '图书馆 · 阅览空间';
  if (tags.amenity === 'cinema') return '电影院';
  if (tags.amenity === 'theatre') return '剧院 · 演出场馆';
  if (tags.amenity === 'subway_station') return '地铁站';
  if (tags.amenity === 'bus_station') return '公交枢纽';
  if (tags.leisure === 'sports_centre') return '运动中心';
  if (tags.leisure === 'stadium') return '体育场';
  if (tags['addr:street']) return String(tags['addr:street']);
  return '来自 OpenStreetMap 的真实地点';
}

function buildQuery(lat, lng, r) {
  const around = (x) => `(around:${x},${lat.toFixed(6)},${lng.toFixed(6)})`;
  return `[out:json][timeout:30];(
    nwr["amenity"~"^(cafe|fast_food|restaurant|food_court|bar|pub|ice_cream|library|cinema|theatre|arts_centre|bus_station|subway_station|ferry_terminal)$"]${around(r)};
    nwr["leisure"~"^(park|garden|playground|dog_park|nature_reserve|sports_centre|stadium|pitch|fitness_centre|swimming_pool)$"]${around(r)};
    nwr["shop"~"^(mall|department_store|supermarket|convenience|clothes|shoes|books)$"]${around(r)};
    nwr["tourism"~"^(museum|gallery|artwork|attraction|viewpoint|zoo|theme_park|aquarium)$"]${around(r)};
    nwr["historic"]${around(r)};
    nwr["natural"~"^(wood|water|beach|peak|wetland|grass)$"]${around(r)};
  );out center 200;`;
}

function dist(lat, lng, la, ln) {
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(la - lat), dLng = toRad(ln - lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(la)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

function sectorOf(lat, lng, la, ln) {
  const dLatM = (la - lat) * 110540;
  const dLngM = (ln - lng) * 111320 * Math.cos(lat * Math.PI / 180);
  const ang = (Math.atan2(dLngM, dLatM) + 2 * Math.PI) % (2 * Math.PI);
  return Math.round(ang / (Math.PI / 4)) % 8;
}

function toPoint(el, lat, lng) {
  const tags = el.tags || {};
  if (!tags.name) return null;
  const la = el.lat != null ? el.lat : (el.center && el.center.lat);
  const ln = el.lon != null ? el.lon : (el.center && el.center.lon);
  if (la == null || ln == null) return null;
  const cat = catFor(tags);
  if (!cat) return null;
  const d = dist(lat, lng, la, ln);
  if (d < 40) return null; // 太近（广场中心本身）
  return {
    id: 'osm-' + el.type + '-' + el.id,
    name: tags.name, cat, desc: describe(tags),
    lat: la, lng: ln,
    radius: RADIUS_BY_CAT[cat] || 150,
    reward: (BASE_BY_CAT[cat] || 14) + Math.min(20, Math.round(d / 250)),
    real: true, demo: false, source: 'OpenStreetMap',
    sourceUrl: 'https://www.openstreetmap.org/' + (el.type === 'node' ? 'node' : el.type === 'way' ? 'way' : 'relation') + '/' + el.id,
    address: tags['addr:street'] ? (tags['addr:housenumber'] ? tags['addr:street'] + tags['addr:housenumber'] : tags['addr:street']) : ''
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchOverpass(q) {
  let lastErr;
  for (const url of ENDPOINTS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 30000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(q),
          signal: ctl.signal
        });
        clearTimeout(timer);
        if (res.status === 429) throw new Error('HTTP 429 限流');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch (e) {
        lastErr = e;
        if (e && /429/.test(e.message)) { await sleep(6000); continue; }
      }
      finally { clearTimeout(timer); }
      break;
    }
  }
  throw lastErr || new Error('所有 Overpass 节点不可用');
}

// 分环采集，先近后远，避免单次 out 造成方向截断
async function collect() {
  const all = [];
  const seen = new Set();
  for (const r of [1600, 3200, 4800]) {
    const data = await fetchOverpass(buildQuery(LAT, LNG, r));
    for (const el of (data.elements || [])) {
      const p = toPoint(el, LAT, LNG);
      if (!p) continue;
      const key = p.name + '|' + p.lat.toFixed(4) + '|' + p.lng.toFixed(4);
      if (seen.has(key)) continue;
      seen.add(key);
      p.dist = dist(LAT, LNG, p.lat, p.lng);
      all.push(p);
    }
  }
  if (!all.length) throw new Error('无地点');
  all.sort((a, b) => a.dist - b.dist);

  // 8 扇区 × 近/中/远分层，保证方位均衡
  const buckets = Array.from({ length: 8 }, () => []);
  all.forEach(p => buckets[sectorOf(LAT, LNG, p.lat, p.lng)].push(p));
  buckets.forEach(b => b.sort((a, x) => a.dist - x.dist));

  const picked = [];
  const pickFrom = (b, idx) => { if (b.length) picked.push(b[Math.min(idx, b.length - 1)]); };
  const max = 64;
  for (let round = 0; round < 3 && picked.length < max; round++) {
    for (const b of buckets) {
      if (picked.length >= max) break;
      pickFrom(b, round === 0 ? 0 : round === 1 ? Math.floor(b.length / 2) : b.length - 1);
    }
  }
  if (picked.length < max) {
    const chosen = new Set(picked.map(p => p.id));
    const rest = all.filter(p => !chosen.has(p.id));
    for (const p of rest) {
      if (picked.length >= max) break;
      picked.push(p);
    }
  }
  picked.forEach(p => delete p.dist);
  return picked;
}

const points = await collect();
const out = `/* 自动生成的上海真实地点目录（WGS-84）。由 tools/fetch_catalog.mjs 生成，勿手改。 */
(function (global) {
  global.PlaceCatalog = {
    city: '上海',
    center: { lat: ${LAT}, lng: ${LNG} },
    generatedAt: ${Date.now()},
    points: ${JSON.stringify(points, null, 2)}
  };
})(window);
`;
fs.writeFileSync(OUT, out, 'utf8');
console.log('wrote', OUT, points.length, 'points');
