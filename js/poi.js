/* 真实地点网络层：WGS-84、固定范围命名查询、近邻缓存及明确的结果元数据。
 * 任一来源的地点都经由 generateFromMapData 的保守规则统一生成：筛掉受限通行、
 * 废弃/施工、危险或面中心不适宜等目标，并为每个点标注生成版本、坐标类别与
 * “尚未现场核验”的提示，绝不伪造公共可达性。 */
(function (global) {
  const Geo = global.Geo;
  const ENDPOINTS = [
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass-api.de/api/interpreter'
  ];
  const QUERY_RADIUS = 5000;
  const TOTAL_TIMEOUT_MS = 26000, NODE_TIMEOUT_MS = 8000, PROXY_TIMEOUT_MS = 30000;
  const CACHE_KEY = 'youjian_poi_cache_v3';
  const RULES_VERSION = 'osm-safe-v2';
  const CACHE_TTL_MS = 6 * 60 * 60 * 1000, CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const CACHE_DISTANCE = 500, CACHE_LIMIT = 12;
  let memoryCache = [];

  function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function validCoordinate(p) {
    return isObject(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
      p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180;
  }

  // 保持现有的公共可到访分类，不把医院、银行、学校当作景点。
  function catFor(tags) {
    const am = tags.amenity || '';
    if (am) {
      if (/^cafe$/.test(am)) return '咖啡';
      if (/^(fast_food|restaurant|food_court|bar|pub|biergarten|ice_cream)$/.test(am)) return '美食';
      if (/^(library|cinema|theatre|arts_centre|community_centre|events_venue|planetarium)$/.test(am)) return '文化';
      if (/^(bus_station|subway_station|ferry_terminal|taxi)$/.test(am)) return '交通';
      if (/^marketplace$/.test(am)) return '购物';
      if (/^(nightclub|public_bath)$/.test(am)) return '娱乐';
    }
    if (tags.leisure) {
      if (/^(park|garden|playground|dog_park|nature_reserve|recreation_ground)$/.test(tags.leisure)) return '自然';
      if (/^(sports_centre|stadium|pitch|track|fitness_centre|swimming_pool|golf_course)$/.test(tags.leisure)) return '运动';
      if (/^(water_park)$/.test(tags.leisure)) return '娱乐';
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

  const RADIUS_BY_CAT = { '咖啡': 55, '美食': 70, '购物': 90, '文化': 70, '景点': 80, '自然': 100, '运动': 90, '学习': 70, '娱乐': 70, '交通': 70, '打卡': 60 };
  const BASE_BY_CAT = { '咖啡': 12, '美食': 15, '购物': 18, '文化': 18, '景点': 16, '自然': 20, '运动': 18, '学习': 16, '娱乐': 16, '交通': 14, '打卡': 14 };

  function describe(tags) {
    if (tags.cuisine) return '供应：' + String(tags.cuisine).split(';').slice(0, 2).join('、');
    if (tags.amenity === 'cafe') return '咖啡馆 · 手冲与甜点';
    if (tags.amenity === 'restaurant') return '餐厅 · 堂食与外带';
    if (/^(fast_food|food_court)$/.test(tags.amenity || '')) return '快餐与小食';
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

  function buildQuery(lat, lng, radius) {
    const around = `(around:${radius},${lat.toFixed(6)},${lng.toFixed(6)})`;
    // 键正则同时覆盖只有 name:zh 的地点，所有分支都只查询有名字的元素。
    const named = '[~"^(name|name:zh)$"~"[^[:space:]]"]';
    const selectors = [
      '["amenity"~"^(cafe|fast_food|restaurant|food_court|bar|pub|biergarten|ice_cream|library|cinema|theatre|arts_centre|community_centre|events_venue|planetarium|bus_station|subway_station|ferry_terminal|taxi|marketplace|nightclub|public_bath)$"]',
      '["leisure"~"^(park|garden|playground|dog_park|nature_reserve|recreation_ground|sports_centre|stadium|pitch|track|fitness_centre|swimming_pool|golf_course|water_park)$"]',
      '["shop"]',
      '["tourism"]',
      '["historic"]', '["natural"~"^(wood|water|beach|peak|wetland|grass)$"]'
    ];
    // Apply the selective category predicate before the name regex so Overpass can reduce candidates earlier.
    return '[out:json][timeout:7];(' + selectors.map(s => 'nwr' + s + named + around + ';').join('') + ');out center;';
  }

  function validatePayload(data) {
    if (!isObject(data) || !Array.isArray(data.elements)) throw new Error('地点服务返回了无效的 JSON 结构');
    for (const el of data.elements) {
      if (!isObject(el) || !/^(node|way|relation)$/.test(el.type) || !Number.isSafeInteger(el.id) || el.id <= 0 ||
          (el.tags !== undefined && (!isObject(el.tags) || Object.values(el.tags).some(v => typeof v !== 'string')))) {
        throw new Error('地点服务返回了无效的元素');
      }
      const p = el.type === 'node' ? { lat: el.lat, lng: el.lon } :
        (isObject(el.center) ? { lat: el.center.lat, lng: el.center.lon } : null);
      if (!validCoordinate(p)) throw new Error('地点服务返回了无效的元素坐标');
    }
  }

  function validateResponse(data) {
    validatePayload(data);
    if (data.remark !== undefined && typeof data.remark !== 'string') throw new Error('地点服务返回了无效的状态');
    const warnings = Array.isArray(data.warnings) ? data.warnings.filter(w => typeof w === 'string').map(w => w.slice(0, 300)) : [];
    if (data.remark && data.remark.trim()) {
      if (!data.elements.length) throw new Error('地点查询未完成：' + data.remark.slice(0, 200));
      warnings.push(data.remark.slice(0, 300));
    }
    return { elements: data.elements, warnings, partial: data.partial === true || !!(data.remark && data.remark.trim()) };
  }

  // timeout 包含响应体及 JSON 解析；即使 mock 或网络实现不响应 abort，也有总时间上限。
  async function timedRequest(url, init, timeoutMs) {
    const ctl = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const res = await global.fetch(url, { ...init, signal: ctl.signal, redirect: 'error' });
          if (!res.ok) {
            // 保留云服务的结构化上游尝试信息；非 JSON 网关错误页也明确标注，避免误判为应用 JSON 错误。
            let body = null, raw = '';
            try {
              if (typeof res.text === 'function') {
                raw = (await res.text()).slice(0, 2000);
                try { body = JSON.parse(raw); } catch (_) { /* 网关常返回 HTML/纯文本 */ }
              } else if (typeof res.json === 'function') body = await res.json();
            } catch (_) { /* 错误体不可读时仍返回 HTTP 状态 */ }
            const payload = body && isObject(body.error) ? body.error : null;
            let detail = payload && typeof payload.message === 'string' && payload.message.trim()
              ? '：' + payload.message.trim().slice(0, 200) : '';
            const attempts = payload && Array.isArray(payload.details) ? payload.details :
              (payload && payload.details && Array.isArray(payload.details.attempts) ? payload.details.attempts : null);
            if (attempts && attempts.length) {
              const summary = attempts.slice(0, 3).map(a => {
                const host = typeof a.endpoint === 'string' ? (() => { try { return new URL(a.endpoint).host; } catch (_) { return '上游'; } })() : '上游';
                const state = a.status === 'timeout' ? '超时' : a.httpStatus ? 'HTTP ' + a.httpStatus : a.status === 'error' ? '失败' : String(a.status || '失败');
                const reason = typeof a.error === 'string' ? '（' + a.error.slice(0, 100) + '）' : '';
                return host + ' ' + state + reason;
              }).join('；');
              detail += '；上游尝试：' + summary;
            } else if (res.status === 502 && raw && !body) {
              detail += '（网关返回非 JSON 错误页）';
            }
            const err = new Error('HTTP ' + res.status + detail);
            err.httpStatus = res.status;
            if (attempts) err.details = attempts.slice(0, 3);
            throw err;
          }
          // Overpass 过载时会以 HTTP 200 返回 HTML 错误页（OSM3S Response），必须先看正文再解析 JSON。
          let text = null;
          if (typeof res.text === 'function') {
            text = await res.text();
            try { return validateResponse(JSON.parse(text)); } catch (parseErr) {
              if (/^\s*</.test(text)) {
                const err = new Error('地点服务返回了 HTML 错误页而非 JSON（Overpass 节点繁忙或数据源不可用）');
                err.code = 'POI_HTML_ERROR';
                throw err;
              }
              throw parseErr;
            }
          } else {
            return validateResponse(await res.json());
          }
        })(),
        new Promise((resolve, reject) => {
          timer = setTimeout(() => {
            const err = new Error('地点请求超时');
            err.code = 'POI_TIMEOUT';
            reject(err);
            ctl.abort();
          }, timeoutMs);
        })
      ]);
    } finally { clearTimeout(timer); }
  }

  function sectorOf(loc, p) {
    const dLatM = (p.lat - loc.lat) * 110540;
    const dLngM = (p.lng - loc.lng) * 111320 * Math.cos(loc.lat * Math.PI / 180);
    const ang = (Math.atan2(dLngM, dLatM) + 2 * Math.PI) % (2 * Math.PI);
    return Math.round(ang / (Math.PI / 4)) % 8;
  }

  /* ---------- 生成与安全过滤 ---------- */
  const ACCESS_DENIED = /^(private|no|permit|customers|employees|residents|staff)$/i;
  const DISUSED_KEYS = /^(abandoned|disused|demolished|construction|proposed|planned|ruins)$/;
  const DANGER_CENTERS = /^(water|wetland)$/; // 面中心可能落在水面/湿地内部
  const SWIM_DANGER = /^(swimming_pool|reservoir|basin)$/;
  const MILITARY_OR_HAZARD = /^(military|cemetery|quarry|landfill|industrial|waste|mine)$/;

  /** 返回该元素被排除的原因关键字，null 表示允许生成。仅作标签级保守过滤。 */
  function rejectionReason(tags, el) {
    if (!isObject(tags)) return 'no_tags';
    // 显式限制通行：任何人不可进入或在营业对象内才有意义，这里一律不生成。
    const access = tags.access || '';
    if (ACCESS_DENIED.test(access)) return 'access_denied';
    if (typeof tags['access:conditional'] === 'string' && ACCESS_DENIED.test(tags['access:conditional'].split('@')[0])) return 'access_denied';
    // 受管控的敏感公共设施，即使能到达也不适合作为打卡任务目标。
    if (/(prison|police|hospital|clinic|doctors|dentist|pharmacy|kindergarten|school|college|university|place_of_worship|mortuary|grave_yard|fire_station|social_facility|refugee_site|nursing_home|fuel|parking)/i.test(tags.amenity || '')) return 'sensitive';
    if (/(prison|mil_military)/i.test(tags.landuse || '')) return 'sensitive';
    if (typeof tags.military === 'string' && tags.military.trim()) return 'sensitive';
    // 废弃/在建/拟建等状态，位置或可达性不可靠。
    if (Object.keys(tags).some(key => DISUSED_KEYS.test(key))) return 'disused';
    if (tags.lifecycle && DISUSED_KEYS.test(tags.lifecycle)) return 'disused';
    // 住宿类酒店/民宿等，不参与公开打卡。
    if (/^(hotel|motel|guest_house|apartment|camp_site|hostel|chalet|caravan_site)$/.test(tags.tourism || '')) return 'lodging';
    // 具有明确危险提示的关键词。
    if (tags.hazard) return 'hazard';
    // 面状要素（way/relation）中心可能落在内部，判定其大类是否适合直接作为可达点。
    const isArea = el.type !== 'node';
    if (isArea) {
      if (DANGER_CENTERS.test(tags.natural || '') || SWIM_DANGER.test(tags.leisure || '') ||
          MILITARY_OR_HAZARD.test(tags.landuse || '') || /^(reservoir|basin|riverbank|water)$/.test(tags.waterway || '')) {
        return 'area_center_unsafe';
      }
      // 严格限制输入的 is_in/implicit_access 不做（取决于 provider）。
    } else {
      // 点状水域（喷泉/取水点）也不宜作为打卡点。
      if (SWIM_DANGER.test(tags.natural || '') || SWIM_DANGER.test(tags.man_made || '') || SWIM_DANGER.test(tags.leisure || '')) return 'area_center_unsafe';
    }
    return null;
  }

  /** 把单个元素转换为待生成的打卡点（WGS-84），标签级过滤已通过。 */
  function toPoint(el, loc) {
    if (!isObject(el) || !isObject(el.tags)) return null;
    const tags = el.tags;
    const name = (typeof tags['name:zh'] === 'string' && tags['name:zh'].trim()) ||
      (typeof tags.name === 'string' && tags.name.trim());
    if (!name) return null;
    const lat = el.lat != null ? el.lat : (el.center && el.center.lat);
    const lng = el.lon != null ? el.lon : (el.center && el.center.lon);
    if (!validCoordinate({ lat, lng })) return null;
    const cat = catFor(tags);
    if (!cat) return null;
    const dist = Geo.distanceMeters(loc, { lat, lng });
    if (!Number.isFinite(dist)) return null;
    const isArea = el.type !== 'node';
    return {
      id: 'osm-' + el.type + '-' + el.id,
      name, cat, desc: describe(tags), lat, lng,
      radius: RADIUS_BY_CAT[cat] || 150,
      reward: (BASE_BY_CAT[cat] || 14) + Math.min(20, Math.round(dist / 250)),
      real: true, demo: false, source: 'OpenStreetMap',
      sourceUrl: 'https://www.openstreetmap.org/' + el.type + '/' + el.id,
      address: tags['addr:street'] ? tags['addr:street'] + (tags['addr:housenumber'] || '') : '',
      coordinateSystem: 'WGS84',
      generated: true, generationVersion: RULES_VERSION,
      coordinateKind: isArea ? 'area-center' : 'node',
      entranceVerified: false, accessVerified: false,
      verification: '请在到访前确认开放时间、通行权限与安全到达路径',
      locationHint: isArea
        ? (tags.leisure === 'park' || tags.leisure === 'garden' ? '此为地图面中心，请沿开放步道抵达入口周边后再打卡' : '该点为区域中心，不代表入口或内部，可能无法直接到达')
        : ''
    };
  }

  function normalizedName(value) { return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ''); }

  function collectPoints(elements, center) {
    const ids = new Set(), byName = new Map(), groups = [];
    const rejectedByReason = {};
    let duplicateCount = 0, outOfRangeCount = 0;
    const countReason = key => { rejectedByReason[key] = (rejectedByReason[key] || 0) + 1; };
    for (const el of elements) {
      if (!isObject(el) || !isObject(el.tags)) { countReason('no_tags'); continue; }
      const reason = rejectionReason(el.tags, el);
      if (reason) { countReason(reason); continue; }
      const p = toPoint(el, center);
      if (!p) { countReason('unsupported_category'); continue; }
      if (Geo.distanceMeters(center, p) > QUERY_RADIUS) { outOfRangeCount++; continue; }
      if (ids.has(p.id)) { countReason('duplicate_id'); continue; }
      ids.add(p.id);
      const aliases = [...new Set([el.tags.name, el.tags['name:zh']].map(normalizedName).filter(Boolean))];
      let duplicate;
      for (const name of aliases) {
        duplicate = (byName.get(name) || []).find(g => Geo.distanceMeters(g.point, p) <= 80);
        if (duplicate) break;
      }
      if (duplicate) {
        // node / way / relation 或中英文名称对应同一地点时，只保留一个点并优先中文名。
        duplicateCount++;
        if (el.tags['name:zh'] && el.tags['name:zh'].trim()) duplicate.point.name = p.name;
        for (const name of aliases) {
          const list = byName.get(name) || [];
          if (!list.includes(duplicate)) list.push(duplicate);
          byName.set(name, list);
        }
        continue; // 重复点合并为同一地点
      }
      const group = { point: p };
      groups.push(group);
      aliases.forEach(name => {
        const list = byName.get(name) || [];
        list.push(group);
        byName.set(name, list);
      });
    }
    return { points: groups.map(g => g.point), counts: { rejectedByReason, duplicateCount, outOfRangeCount } };
  }

  /** 采样：优先在 8 个扇区内均匀覆盖，其次再按距离补充，保证分布稳定。 */
  function samplePoints(points, center, max) {
    const all = points.map(p => ({ ...p, dist: Geo.distanceMeters(center, p) }))
      .filter(p => p.dist <= QUERY_RADIUS).sort((a, b) => a.dist - b.dist);
    const buckets = Array.from({ length: 8 }, () => []);
    all.forEach(p => buckets[sectorOf(center, p)].push(p));
    const picked = [], chosen = new Set();
    function pick(p) {
      if (p && picked.length < max && !chosen.has(p.id)) { picked.push(p); chosen.add(p.id); }
    }
    // 每扇区内部先按类别通吃最近一个（类别多样），再整体轮次补齐，最后按距离兜底。
    const diversified = buckets.map(list => {
      const byCat = new Map();
      for (const p of list) { if (!byCat.has(p.cat)) byCat.set(p.cat, []); byCat.get(p.cat).push(p); }
      const heads = [...byCat.values()].map(seq => seq[0]);
      const rest = list.filter(p => !heads.includes(p));
      return [...heads, ...rest];
    });
    for (let i = 0; picked.length < max && i < all.length; i++) {
      for (const bucket of diversified) pick(bucket[i]);
    }
    all.forEach(pick);
    return picked.map(p => { const { dist, ...point } = p; return point; });
  }

  // 纯函数：给定 Overpass-like {elements} 与中心，返回 {points, report}。可被 UI 或测试直接驱动。
  function generateFromMapData(data, center, options = {}) {
    if (options == null || typeof options !== 'object') throw new TypeError('options 必须是对象');
    const max = options.max == null ? 64 : options.max;
    if (!Number.isSafeInteger(max) || max < 0) throw new RangeError('max 必须是非负整数');
    if (!validCoordinate(center)) throw new RangeError('需要有效的 WGS-84 中心坐标');
    validatePayload(data);
    if (!Array.isArray(data.elements)) throw new Error('地点数据缺少 elements 数组');
    return computeSelection(data.elements, center, max);
  }

  function makeReport(inputCount) {
    return { rulesVersion: RULES_VERSION, inputCount, candidateCount: 0, selectedCount: 0,
      rejectedCount: 0, duplicateCount: 0, outOfRangeCount: 0, omittedCount: 0,
      byCategory: {}, bySector: {}, rejectedByReason: {}, warnings: [] };
  }

  function computeSelection(elements, center, max) {
    const report = makeReport(elements.length);
    const collected = collectPoints(elements, center);
    const rejectedByReason = collected.counts.rejectedByReason;
    report.rejectedByReason = rejectedByReason;
    report.duplicateCount = collected.counts.duplicateCount;
    report.outOfRangeCount = collected.counts.outOfRangeCount;
    report.rejectedCount = Object.values(rejectedByReason).reduce((a, b) => a + b, 0) + collected.counts.duplicateCount + collected.counts.outOfRangeCount;
    const all = collected.points;
    report.candidateCount = all.length;
    const selected = samplePoints(all, center, max);
    report.selectedCount = selected.length;
    report.omittedCount = Math.max(0, all.length - selected.length);
    const byCat = {}, bySec = {};
    for (const p of selected) {
      byCat[p.cat] = (byCat[p.cat] || 0) + 1;
      const key = 'sect' + sectorOf(center, p); bySec[key] = (bySec[key] || 0) + 1;
    }
    report.byCategory = byCat;
    report.bySector = bySec;
    return { all, points: selected, report };
  }

  function validCacheEntry(entry, now) {
    if (!isObject(entry) || !validCoordinate(entry.center) || entry.radius !== QUERY_RADIUS ||
        entry.rulesVersion !== RULES_VERSION || typeof entry.fetchedAt !== 'string' ||
        !Array.isArray(entry.points) || entry.points.length > 20000) return false;
    const age = now - Date.parse(entry.fetchedAt);
    return Number.isFinite(age) && age >= 0 && age <= CACHE_MAX_AGE_MS && entry.points.every(p =>
      isObject(p) && validCoordinate(p) && typeof p.id === 'string' && /^osm-(node|way|relation)-\d+$/.test(p.id) &&
      typeof p.name === 'string' && p.name.trim() && Object.hasOwn(RADIUS_BY_CAT, p.cat) &&
      p.coordinateSystem === 'WGS84' && Number.isFinite(p.radius) && Number.isFinite(p.reward) &&
      p.generated === true && p.generationVersion === RULES_VERSION);
  }

  function readCache() {
    const now = Date.now();
    try { if (global.localStorage) global.localStorage.removeItem('youjian_poi_cache_v2'); } catch (_) {}
    let disk = [];
    try {
      const raw = global.localStorage && global.localStorage.getItem(CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (isObject(parsed) && parsed.version === 2 && parsed.rulesVersion === RULES_VERSION &&
          Array.isArray(parsed.entries)) disk = parsed.entries;
    } catch (_) { /* 隐私模式、损坏或不可用的持久层不阻止网络查询。 */ }
    const seen = new Set();
    memoryCache = [...memoryCache, ...disk].filter(e => {
      if (!validCacheEntry(e, now)) return false;
      const key = e.center.lat + '|' + e.center.lng + '|' + e.fetchedAt;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt)).slice(0, CACHE_LIMIT);
    return memoryCache;
  }

  function findCache(center, maxAge) {
    return readCache().filter(e => Date.now() - Date.parse(e.fetchedAt) <= maxAge &&
      Geo.distanceMeters(center, e.center) <= CACHE_DISTANCE)
      .sort((a, b) => Geo.distanceMeters(center, a.center) - Geo.distanceMeters(center, b.center) ||
        Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt))[0];
  }

  function saveCache(entry, warnings) {
    const stored = { ...entry, rulesVersion: RULES_VERSION };
    memoryCache = [stored, ...readCache().filter(e => Geo.distanceMeters(e.center, entry.center) > 30)].slice(0, CACHE_LIMIT);
    try {
      if (global.localStorage) global.localStorage.setItem(CACHE_KEY,
        JSON.stringify({ version: 2, rulesVersion: RULES_VERSION, entries: memoryCache }));
    } catch (_) { warnings.push('本地缓存无法写入，本次结果仍可使用'); }
  }

  function copyResult(result) {
    return { ...result, center: { ...result.center }, warnings: [...result.warnings], attempts: result.attempts.map(a => ({ ...a })) };
  }

  async function loadAround(loc, max = 64, options = {}) {
    if (!validCoordinate(loc)) throw new RangeError('需要有效的 WGS-84 经纬度');
    if (!Number.isSafeInteger(max) || max < 0) throw new RangeError('max 必须是非负整数');
    if (!isObject(options)) throw new TypeError('options 必须是对象');
    const center = { lat: loc.lat, lng: loc.lng };
    let proxyUrl = null;
    if (options.proxyUrl !== undefined && options.proxyUrl !== null && options.proxyUrl !== '') {
      if (typeof options.proxyUrl !== 'string') throw new TypeError('proxyUrl 必须是固定 HTTP(S) 接口');
      const url = new URL(options.proxyUrl, global.location && global.location.href);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash) throw new TypeError('proxyUrl 必须是固定 HTTP(S) 接口');
      proxyUrl = url.href;
    }
    if (options.token !== undefined && (typeof options.token !== 'string' || /[\r\n]/.test(options.token))) throw new TypeError('token 必须是合法字符串');
    const result = {
      source: proxyUrl ? 'proxy' : 'overpass', count: 0, center, radius: QUERY_RADIUS,
      fetchedAt: null, cacheAgeMs: 0, stale: false, partial: false, generation: null,
      warnings: [], endpoint: null, attempts: [], empty: false
    };
    function progress(phase, extra = {}) {
      if (typeof options.onProgress === 'function') {
        try { options.onProgress({ phase, ...copyResult(result), ...extra }); } catch (_) { /* UI 回调不能破坏请求。 */ }
      }
    }
    function finish(points, report) {
      result.count = points.length;
      result.empty = points.length === 0;
      if (report) result.generation = report;
      api.lastResult = copyResult(result);
      progress('complete');
      return points;
    }
    function fromCache(entry, fallback) {
      Object.assign(result, {
        source: 'cache', center: { ...entry.center }, fetchedAt: entry.fetchedAt,
        cacheAgeMs: Math.max(0, Date.now() - Date.parse(entry.fetchedAt)),
        stale: fallback || Date.now() - Date.parse(entry.fetchedAt) > CACHE_TTL_MS,
        partial: entry.partial === true, endpoint: entry.endpoint || null
      });
      if (Array.isArray(entry.warnings)) result.warnings.push(...entry.warnings.filter(w => typeof w === 'string'));
      if (fallback) result.warnings.push('联网失败，已使用七天内的附近缓存');
      progress('cache', { fallback });
      return finish(samplePoints(entry.points, center, max), entry.report || null);
    }
    if (!options.force) {
      const fresh = findCache(center, CACHE_TTL_MS);
      if (fresh) return fromCache(fresh, false);
    }
    // 阶段划分：专属代理一个阶段；useProxy 开启且 fallbackDirect 时，代理失败后再直连公共节点一个阶段。
    const fallbackDirect = proxyUrl && options.fallbackDirect === true;
    const stages = proxyUrl
      ? [{ urls: [proxyUrl], kind: 'proxy', budget: PROXY_TIMEOUT_MS },
         ...(fallbackDirect ? [{ urls: ENDPOINTS, kind: 'overpass', budget: TOTAL_TIMEOUT_MS }] : [])]
      : [{ urls: ENDPOINTS, kind: 'overpass', budget: TOTAL_TIMEOUT_MS }];
    const stageErrors = [];
    for (const stage of stages) {
      const deadline = Date.now() + stage.budget;
      let stageError = null;
      for (let i = 0; i < stage.urls.length; i++) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const endpoint = stage.urls[i], started = Date.now();
        const isProxy = stage.kind === 'proxy';
        result.endpoint = endpoint;
        const attempt = { endpoint, startedAt: new Date(started).toISOString(), durationMs: 0, status: 'pending' };
        result.attempts.push(attempt);
        progress('request', { index: i + 1, total: stage.urls.length, stage: stage.kind });
        try {
          const headers = { 'Content-Type': isProxy ? 'application/json' : 'application/x-www-form-urlencoded' };
          if (isProxy && options.token) headers.Authorization = 'Bearer ' + options.token;
          const body = isProxy ? JSON.stringify({ lat: center.lat, lng: center.lng, radius: QUERY_RADIUS }) :
            'data=' + encodeURIComponent(buildQuery(center.lat, center.lng, QUERY_RADIUS));
          const data = await timedRequest(endpoint, { method: 'POST', headers, body }, Math.min(remaining, isProxy ? PROXY_TIMEOUT_MS : NODE_TIMEOUT_MS));
          Object.assign(attempt, { durationMs: Date.now() - started, status: 'ok' });
          result.source = stage.kind;
          result.partial = data.partial;
          result.warnings.push(...data.warnings);
          result.fetchedAt = new Date().toISOString();
          const generation = computeSelection(data.elements, center, max);
          saveCache({ center, radius: QUERY_RADIUS, fetchedAt: result.fetchedAt, points: generation.all,
            partial: result.partial, warnings: [...result.warnings], endpoint, source: result.source,
            report: generation.report }, result.warnings);
          return finish(generation.points, generation.report);
        } catch (err) {
          stageError = err;
          Object.assign(attempt, { durationMs: Date.now() - started, status: err.code === 'POI_TIMEOUT' ? 'timeout' : 'error', error: String(err.message || err).slice(0, 300) });
          if (err.httpStatus) attempt.httpStatus = err.httpStatus;
          result.warnings.push(attempt.error);
          progress('retry', { index: i + 1, total: stage.urls.length, stage: stage.kind });
        }
      }
      stageErrors.push({ kind: stage.kind, message: stageError ? String(stageError.message || stageError) : '请求已超过总时限' });
      if (stages.length > 1 && stage.kind === 'proxy' && fallbackDirect) {
        progress('fallback', { message: '专属服务器不可用，正在尝试直连公共地图节点…' });
      }
    }
    const cached = findCache(center, CACHE_MAX_AGE_MS);
    if (cached) return fromCache(cached, true);
    const detail = stageErrors.length > 1
      ? '专属服务器失败（' + stageErrors[0].message + '），直连公共节点也失败：' + stageErrors[stageErrors.length - 1].message
      : (stageErrors[0] ? stageErrors[0].message : '请求已超过总时限');
    const error = new Error('附近地点加载失败：' + detail);
    error.code = 'POI_UNAVAILABLE';
    error.details = stageErrors;
    api.lastResult = copyResult(result);
    progress('error', { message: error.message });
    throw error;
  }

  /* ---------- 高德 POI 源（路线 B）：typecode 映射 / 归一化 / 城市主触发 / 内存 nearby ---------- */

  // 高德 POI typecode → 现有 10 类（册全集口径不变）。支持 2 / 4 / 6 位前缀，越具体的键优先。
  // 映射不上的返回 null → 调用方丢弃（不生成新类别）。
  const AMAP_TYPECODE_MAP = {
    '05': '美食', '0505': '咖啡', '0506': '咖啡',
    '06': '购物',
    '08': '运动', '0803': '娱乐', '0806': '文化', '0807': '文化',
    '11': '景点', '1101': '自然', '1102': '自然',
    '14': '文化', '1405': '学习', '1406': '学习',
    '15': '交通'
  };
  function amapCatFor(typecode) {
    const code = String(typecode == null ? '' : typecode).trim();
    if (!/^\d{2,6}$/.test(code)) return null;
    for (const len of [6, 4, 2]) {
      if (code.length >= len) {
        const hit = AMAP_TYPECODE_MAP[code.slice(0, len)];
        if (hit) return hit;
      }
    }
    return null;
  }

  function parseAmapLocation(location) {
    const m = String(location || '').split(',');
    const lng = Number(m[0]), lat = Number(m[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    return { lat, lng }; // 高德返回 GCJ-02
  }

  // 高德 POI（v5 place/around 单条）→ 又见打卡点（WGS-84 存储）。
  // 详情字段（rating / openHours / adcode·area）只进内存对象；typecode 只内部用（不写进 point）。
  function amapPoiToPoint(raw, center) {
    if (!isObject(raw)) return null;
    const id = String(raw.id || '').trim();
    if (!id) return null;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return null;
    const cat = amapCatFor(raw.typecode);
    if (!cat) return null; // 映射不上 → 丢弃
    const gcj = parseAmapLocation(raw.location);
    if (!gcj || !validCoordinate(gcj)) return null;
    let wgs = gcj;
    if (global.Geo && typeof global.Geo.gcj2wgs === 'function') {
      try { wgs = global.Geo.gcj2wgs(gcj.lat, gcj.lng); } catch (_) { return null; }
    }
    const business = isObject(raw.business) ? raw.business : (isObject(raw.biz_ext) ? raw.biz_ext : {});
    const dist = center ? Geo.distanceMeters(center, wgs) : 0;
    const ratingNum = Number(business.rating);
    const openHours = String(business.open_time || business.opentime || raw.opentime || '').trim();
    const area = String(business.area || '').trim();
    const typeName = String(raw.type || '').split(';').filter(Boolean).pop() || '';
    return {
      id: 'amap:' + id,
      name, cat,
      desc: [typeName, raw.address || ''].filter(Boolean).join(' · ') || '高德地图地点',
      lat: wgs.lat, lng: wgs.lng,
      radius: RADIUS_BY_CAT[cat] || 150,
      reward: (BASE_BY_CAT[cat] || 14) + Math.min(20, Math.round(dist / 250)),
      real: true, demo: false, source: '高德地图',
      address: String(raw.address || ''),
      adcode: String(raw.adcode || ''),
      area, rating: Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : 0,
      openHours,
      coordinateSystem: 'WGS84',
      generated: true, generationVersion: 'amap-v5'
    };
  }

  function amapAroundUrl(center, opts = {}) {
    const page = Math.max(1, Math.floor(Number(opts.page) || 1));
    const size = Math.min(25, Math.max(1, Math.floor(Number(opts.pageSize) || 25)));
    const g = global.Geo && global.Geo.wgs2gcj ? global.Geo.wgs2gcj(center.lat, center.lng) : center;
    const base = opts.serviceHost ? String(opts.serviceHost).replace(/\/+$/, '') : 'https://restapi.amap.com';
    const q = new URLSearchParams({
      location: g.lng.toFixed(6) + ',' + g.lat.toFixed(6),
      radius: String(opts.radius || QUERY_RADIUS),
      page_size: String(size), page_num: String(page), show_fields: 'business', output: 'json'
    });
    if (!opts.serviceHost) {
      q.set('key', String(opts.key || ''));
      if (opts.securityJsCode) q.set('jscode', String(opts.securityJsCode));
    }
    return base + '/v5/place/around?' + q.toString();
  }

  // 一轮高德周边搜索 = 1 次请求（page_size=25）。「加载更多」才 page_num+1（每次 1 请求）。
  async function amapAround(center, opts = {}) {
    if (!validCoordinate(center)) throw new RangeError('需要有效的 WGS-84 中心坐标');
    const page = Math.max(1, Math.floor(Number(opts.page) || 1));
    const size = Math.min(25, Math.max(1, Math.floor(Number(opts.pageSize) || 25)));
    const fetcher = typeof opts.fetcher === 'function' ? opts.fetcher : global.fetch;
    const res = await fetcher(amapAroundUrl(center, { ...opts, page, pageSize: size }), { credentials: 'omit', redirect: 'error', signal: opts.signal });
    if (!res || !res.ok) throw new Error('高德周边搜索 HTTP ' + (res && res.status));
    const json = await res.json();
    if (json && json.status !== undefined && String(json.status) !== '1') throw new Error('高德周边搜索失败：' + (json.info || json.status));
    const pois = Array.isArray(json && json.pois) ? json.pois : [];
    const points = pois.map(p => amapPoiToPoint(p, center)).filter(Boolean);
    const total = Number(json && json.count) || 0;
    return { points, total, page, pageSize: size, hasMore: points.length > 0 && page * size < total };
  }

  // 高德 POI 只进内存（POI.nearby），不进 state、不进 exportBackup。
  let nearby = [];
  function setNearby(points) { nearby = Array.isArray(points) ? points.slice() : []; return nearby; }
  function clearNearby() { nearby = []; }

  // 城市主触发预算：城市 adcode 变化才自动拉 1 轮；同城不再自动。
  const cityGate = {
    city: '', page: 0, requests: 0,
    reset() { this.city = ''; this.page = 0; this.requests = 0; return this; },
    restart() { this.page = 0; return this; },   // 手动「刷新附近」从第 1 页重新拉
    // 返回 true 表示「城市变了 → 应发 1 轮（第 1 页，共 1 次请求）」；同城返回 false。
    enter(adcode) {
      const code = String(adcode || '').trim();
      if (!code) return false;
      if (code === this.city) return false;
      this.city = code; this.page = 0; this.requests = 0;
      return true;
    },
    // 取下一次要发的页码（1 = 首轮自动；2+ = 手动「加载更多」），并记 1 次请求预算。
    nextPage() { this.page += 1; this.requests += 1; return this.page; }
  };

  const api = { loadAround, generateFromMapData, catFor, rejectionReason, RULES_VERSION, QUERY_RADIUS,
    RADIUS_BY_CAT, BASE_BY_CAT, sectorOf, toPoint, lastResult: null,
    AMAP_TYPECODE_MAP, amapCatFor, amapPoiToPoint, amapAroundUrl, amapAround,
    setNearby, clearNearby, cityGate,
    get nearby() { return nearby; } };
  global.POI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);