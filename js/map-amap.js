/* ========== map-amap.js · 高德 JS API 2.0 引擎适配（路线 B） ==========
 * 现实地图 = 高德 JS API 2.0（新容器 #map-amap）；异世界地图 = Leaflet + MapLibre（原 #map，原样）。
 * map.js 的 MapView façade 把「现实」调用转到这里（app.js 调用面不变）。
 * BYOK：配置只存 localStorage（youjian_amap_cfg_v1），开源版本不带任何 key。
 * 启动顺序：读 localStorage 配置 → 设 window._AMapSecurityConfig.serviceHost（加载脚本之前）
 *          → 注入 webapi.amap.com/maps?v=2.0&key=…（只一次，失败不重试）→ 初始化 AMap。
 * 无配置 / 加载失败 → map.js 继续用旧 Leaflet 免 key 瓦片兜底 + 一行提示。
 * ========================================================================== */
(function (global) {
  'use strict';

  const CFG_KEY = 'youjian_amap_cfg_v1';
  const SCRIPT_BASE = 'https://webapi.amap.com/maps?v=2.0';
  // 高德 Web 服务 API 的路径前缀 + 出行方式 → 服务接口（v3 步/驾，v4 骑行）。
  const ROUTE_PATHS = {
    walking: '/v3/direction/walking',
    riding: '/v4/direction/bicycling',
    driving: '/v3/direction/driving'
  };

  let AMapNS = null;                 // 高德命名空间（加载后）
  let amapMap = null;                // AMap.Map 实例
  let loadState = 'idle';            // idle | loading | ready | failed（失败不重试）
  let loading = null;
  let hooks = {};                    // 由 map.js 注入的 HTML/回调钩子
  const pins = new Map();            // id -> { marker, circle, p }
  let meMarker = null, simMarker = null;
  let infoWindow = null;
  let routeLines = [], routeDot = null, routeRaf = 0, routeSeq = 0;

  /* ---------- 配置（BYOK，localStorage） ---------- */
  function loadConfig() {
    let raw = {};
    try { raw = JSON.parse((global.localStorage && global.localStorage.getItem(CFG_KEY)) || '{}') || {}; } catch (_) { raw = {}; }
    return {
      jsKey: String(raw.jsKey || '').trim(),
      securityJsCode: String(raw.securityJsCode || '').trim(),
      serviceHost: String(raw.serviceHost || '').trim()
    };
  }
  function saveConfig(cfg) {
    const clean = {
      jsKey: String((cfg && cfg.jsKey) || '').trim(),
      securityJsCode: String((cfg && cfg.securityJsCode) || '').trim(),
      serviceHost: String((cfg && cfg.serviceHost) || '').trim()
    };
    try { global.localStorage.setItem(CFG_KEY, JSON.stringify(clean)); } catch (_) {}
    return clean;
  }
  function clearConfig() { try { global.localStorage.removeItem(CFG_KEY); } catch (_) {} }
  function isConfigured() { return !!loadConfig().jsKey; }
  function scriptUrl(cfg) { return SCRIPT_BASE + '&key=' + encodeURIComponent((cfg || loadConfig()).jsKey); }

  /* ---------- 启动加载：serviceHost → script → init（只一次，失败不重试） ---------- */
  function ensureLoaded() {
    if (loadState === 'ready') return Promise.resolve(true);
    if (loadState === 'failed') return Promise.resolve(false);
    if (loading) return loading;
    const cfg = loadConfig();
    if (!cfg.jsKey) return Promise.resolve(false);
    // 必须在注入脚本之前设置安全配置：代理模式只给 serviceHost（securityJsCode 只在服务端拼 jscode）。
    if (cfg.serviceHost) global._AMapSecurityConfig = { serviceHost: cfg.serviceHost };
    else if (cfg.securityJsCode) global._AMapSecurityConfig = { securityJsCode: cfg.securityJsCode };
    loadState = 'loading';
    loading = new Promise(resolve => {
      let el;
      try { el = document.createElement('script'); } catch (_) { loadState = 'failed'; resolve(false); return; }
      el.src = scriptUrl(cfg);
      el.async = true;
      el.onload = () => { AMapNS = global.AMap || null; loadState = AMapNS ? 'ready' : 'failed'; resolve(loadState === 'ready'); };
      el.onerror = () => { loadState = 'failed'; resolve(false); };
      (document.head || document.documentElement).appendChild(el);
    });
    return loading;
  }

  function setHooks(next) { hooks = Object.assign({}, hooks, next || {}); }

  /* ---------- 地图生命周期 ---------- */
  function init(center, zoom) {
    if (!AMapNS || amapMap) return !!amapMap;
    const el = document.getElementById('map-amap');
    if (!el) return false;
    const c = toDisplay(center.lat, center.lng);
    try {
      amapMap = new AMapNS.Map(el, {
        zoom: zoom || 15,
        center: [c[0], c[1]],
        viewMode: '2D',
        resizeEnable: true,
        showLabel: true
      });
    } catch (_) { amapMap = null; return false; }
    try { infoWindow = new AMapNS.InfoWindow({ offset: new AMapNS.Pixel(0, -30) }); } catch (_) { infoWindow = null; }
    bindControls();
    if (typeof hooks.afterInit === 'function') { try { hooks.afterInit(); } catch (_) {} }
    return true;
  }
  function isReady() { return !!(amapMap && AMapNS); }

  function bindControls() {
    if (!amapMap || typeof document === 'undefined') return;
    // 自绘 zoom 控件（+ / −），挂在容器角落，与 Leaflet 的 zoom 控件等价。
    const wrap = document.getElementById('map-amap');
    if (!wrap || document.getElementById('amap-zoom')) return;
    const box = document.createElement('div');
    box.id = 'amap-zoom'; box.className = 'amap-zoom';
    box.innerHTML = '<button type="button" data-amap-zoom="in" aria-label="放大">＋</button>' +
      '<button type="button" data-amap-zoom="out" aria-label="缩小">－</button>';
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-amap-zoom]'); if (!b) return;
      if (b.dataset.amapZoom === 'in') amapMap.zoomIn(); else amapMap.zoomOut();
    });
    wrap.appendChild(box);
  }

  // 入参 / 返回值一律 WGS-84；高德地图内部是 GCJ-02，在 toDisplay / gcj2wgs 收口。
  function getCenter() {
    const c = amapMap.getCenter();
    if (global.Geo && typeof global.Geo.gcj2wgs === 'function') {
      try { return global.Geo.gcj2wgs(c.lat, c.lng); } catch (_) {}
    }
    return { lat: c.lat, lng: c.lng };
  }
  function getZoom() { return amapMap.getZoom(); }
  function setView(center, zoom) { const p = toDisplay(center.lat, center.lng); amapMap.setZoomAndCenter(zoom || amapMap.getZoom(), [p[0], p[1]]); }
  function focus(loc, zoom) { const p = toDisplay(loc.lat, loc.lng); amapMap.setZoomAndCenter(zoom || 17, [p[0], p[1]]); }
  function resize() { try { amapMap.resize(); } catch (_) {} }

  function fitPoints(points) {
    if (!points || !points.length) return;
    const pts = points.map(p => toDisplay(p.lat, p.lng));
    const lngs = pts.map(p => p[0]), lats = pts.map(p => p[1]);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs), minLat = Math.min(...lats), maxLat = Math.max(...lats);
    amapMap.setBounds(new AMapNS.Bounds([minLng, minLat], [maxLng, maxLat]), true);
  }

  /* ---------- 覆盖物：像素图钉 + 分类色、签到半径圈、我的位置 / 模拟定位 ---------- */
  function toDisplay(lat, lng) {
    if (global.Geo && typeof global.Geo.wgs2gcj === 'function') {
      const g = global.Geo.wgs2gcj(lat, lng); return [g.lng, g.lat];
    }
    return [lng, lat];
  }
  function catMeta(p) {
    const CAT = global.Store && global.Store.CAT ? global.Store.CAT : {};
    return CAT[p.cat] || CAT['打卡'] || { color: 'var(--primary)', icon: 'pin' };
  }
  function pinHtml(p) {
    const meta = catMeta(p);
    const color = p.custom ? 'var(--accent)' : meta.color;
    const icon = global.PixelIcons && typeof global.PixelIcons.img === 'function'
      ? global.PixelIcons.img(meta.icon || 'pin', { size: 22, alt: '' }) : '';
    return '<div class="poi-ic" style="background:' + color + '">' + icon + '</div>';
  }
  function popupHtml(p) {
    if (typeof hooks.popupHtml === 'function') return hooks.popupHtml(p);
    return '<div class="popup-point"><div><div class="popup-title">' + String(p.name || '') + '</div></div></div>';
  }

  function upsertPoint(p) {
    if (!amapMap) return;
    const pos = toDisplay(p.lat, p.lng), meta = catMeta(p);
    const circleOpts = {
      center: pos, radius: p.radius || 60,
      strokeColor: meta.color, strokeWeight: 2, strokeOpacity: 0.9,
      fillColor: meta.color, fillOpacity: 0.3, strokeStyle: 'dashed', bubble: false
    };
    let hit = pins.get(p.id);
    if (hit) {
      hit.marker.setPosition(pos);
      hit.marker.setContent(pinHtml(p));
      hit.marker.setTitle(p.name || '');
      hit.circle.setCenter(pos);
      hit.circle.setOptions({ radius: p.radius || 60, strokeColor: meta.color, fillColor: meta.color });
      hit.p = p;
      return;
    }
    const marker = new AMapNS.Marker({
      position: pos, content: pinHtml(p), anchor: 'bottom-center', title: p.name || '',
      zIndex: p.custom ? 500 : 100
    });
    marker.on('click', () => openPoint(p.id));
    amapMap.add(marker);
    const circle = new AMapNS.Circle(circleOpts);
    amapMap.add(circle);
    pins.set(p.id, { marker, circle, p });
  }
  function removePoint(id) {
    const hit = pins.get(id); if (!hit) return;
    try { amapMap.remove(hit.marker); amapMap.remove(hit.circle); } catch (_) {}
    pins.delete(id);
  }
  function clearPoints() { Array.from(pins.keys()).forEach(removePoint); }
  function highlightPoint(id, on) {
    const hit = pins.get(id); if (!hit) return;
    try { hit.circle.setOptions({ fillOpacity: on ? 0.42 : 0.3, strokeWeight: on ? 3 : 2 }); } catch (_) {}
  }
  function openPoint(id) {
    const hit = pins.get(id); if (!hit || !infoWindow) return;
    infoWindow.setContent(popupHtml(hit.p));
    infoWindow.open(amapMap, hit.marker.getPosition());
  }
  function runnerHtml(simulated) {
    return '<div class="location-runner' + (simulated ? ' is-simulated' : '') + '" aria-hidden="true">' +
      '<span class="runner-ground"></span><span class="runner-shadow"></span>' +
      '<img class="runner-sprite" src="assets/pixel/art/runner.png" alt="" width="40" height="48" draggable="false">' +
      '<span class="runner-position"></span></div>';
  }
  function setMe(loc) {
    if (!amapMap || !loc) return;
    const pos = toDisplay(loc.lat, loc.lng);
    if (meMarker) { meMarker.setPosition(pos); return; }
    meMarker = new AMapNS.Marker({ position: pos, content: runnerHtml(false), anchor: 'bottom-center', zIndex: 1000, title: '我的位置', bubble: false });
    meMarker.on('click', () => {
      if (!infoWindow) return;
      infoWindow.setContent(typeof hooks.mePopupHtml === 'function' ? hooks.mePopupHtml() : '');
      infoWindow.open(amapMap, meMarker.getPosition());
    });
    amapMap.add(meMarker);
  }
  function setSim(loc) {
    if (!amapMap || !loc) return;
    const pos = toDisplay(loc.lat, loc.lng);
    if (simMarker) { simMarker.setPosition(pos); return; }
    simMarker = new AMapNS.Marker({ position: pos, content: runnerHtml(true), anchor: 'bottom-center', zIndex: 1100, draggable: true, title: '模拟位置：拖动小人测试', bubble: false });
    simMarker.on('dragend', e => {
      const p = e.target.getPosition();
      const w = global.Geo && global.Geo.gcj2wgs ? global.Geo.gcj2wgs(p.lat, p.lng) : p;
      if (typeof global.App !== 'undefined' && global.App.onSimDrag) global.App.onSimDrag(w.lat, w.lng);
    });
    amapMap.add(simMarker);
  }
  function clearSim() { if (amapMap && simMarker) { amapMap.remove(simMarker); simMarker = null; } }
  function getSimLatLng() { if (!simMarker) return null; const p = simMarker.getPosition(); return { lat: p.lat, lng: p.lng }; }

  /* ---------- 路线：高德 Web 服务 api（经 serviceHost 轻代理） ---------- */
  function serviceBase() {
    const cfg = loadConfig();
    return cfg.serviceHost ? cfg.serviceHost.replace(/\/+$/, '') : 'https://restapi.amap.com';
  }
  function restUrl(path, params) {
    const cfg = loadConfig();
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach(k => { if (params[k] !== undefined && params[k] !== null) q.set(k, String(params[k])); });
    if (!cfg.serviceHost) {
      q.set('key', cfg.jsKey || '');
      // 2021-12-02 后申请的「Web端 (JS API)」key 调 Web 服务必须带 jscode（= securityJsCode）
      if (cfg.securityJsCode) q.set('jscode', cfg.securityJsCode);
    }
    const sep = path.indexOf('?') >= 0 ? '&' : '?';
    return serviceBase() + path + sep + q.toString();
  }
  function parsePolyline(str) {
    return String(str || '').split(';').map(seg => {
      const it = seg.split(',');
      const lng = Number(it[0]), lat = Number(it[1]);
      return Number.isFinite(lng) && Number.isFinite(lat) ? { lng, lat } : null;
    }).filter(Boolean);
  }
  // 高德返回的 GCJ-02 折线 → WGS-84 点列（路线几何在业务层统一 WGS-84）。
  function toWgsPath(gcj) {
    return (gcj || []).map(pt => {
      if (global.Geo && global.Geo.gcj2wgs) { const w = global.Geo.gcj2wgs(pt.lat, pt.lng); return { lat: w.lat, lng: w.lng }; }
      return pt;
    });
  }
  function parseRoute(mode, json) {
    if (!json) return null;
    const m = mode === 'riding';
    const paths = m ? (json.data && json.data.paths) : (json.route && json.route.paths);
    if (!Array.isArray(paths) || !paths.length) return null;
    const p = paths[0], steps = Array.isArray(p.steps) ? p.steps : [];
    const gcj = [];
    steps.forEach(s => parsePolyline(s.polyline).forEach(pt => gcj.push(pt)));
    if (gcj.length < 2) return null;
    const distance = Number(p.distance), durationSec = Number(p.duration);
    if (!Number.isFinite(distance) || distance < 0) return null;
    return { points: toWgsPath(gcj), distance, durationSec: Number.isFinite(durationSec) ? durationSec : 0 };
  }
  // 仿照高德 JSAPI 官方 amap-skills（routing.md）：路线规划优先用 AMap.Walking / AMap.Riding / AMap.Driving 插件
  // （SDK 自己带 securityJsCode / serviceHost，不依赖额外 jscode 拼接）；插件不可用再退回 Web 服务 REST。
  const PLUGIN_CLASS = { walking: 'AMap.Walking', riding: 'AMap.Riding', driving: 'AMap.Driving' };
  function loadAmapPlugin(name) {
    return new Promise(resolve => {
      if (!AMapNS) return resolve(false);
      const short = name.split('.')[1];
      if (typeof AMapNS[short] === 'function') return resolve(true);
      if (typeof AMapNS.plugin !== 'function') return resolve(false);
      try { AMapNS.plugin([name], () => resolve(typeof AMapNS[short] === 'function')); } catch (_) { resolve(false); }
    });
  }
  function searchByPlugin(mode, from, to) {
    const name = PLUGIN_CLASS[mode] || PLUGIN_CLASS.walking;
    const short = name.split('.')[1];
    return loadAmapPlugin(name).then(ok => new Promise((resolve, reject) => {
      if (!ok) return reject(new Error('高德路线插件不可用'));
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('路线规划超时')); } }, 6000);
      try {
        const svc = new AMapNS[short]();
        svc.search(toDisplay(from.lat, from.lng), toDisplay(to.lat, to.lng), (status, result) => {
          if (settled) return; settled = true; clearTimeout(timer);
          if (status !== 'complete' || !result || !Array.isArray(result.routes) || !result.routes.length) return reject(new Error('路线规划失败：' + status));
          const route = result.routes[0];
          const steps = route.steps || route.rides || [];
          const pts = [];
          steps.forEach(step => (step.path || []).forEach(p => {
            if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) pts.push({ lat: p.lat, lng: p.lng });
          }));
          const distance = Number(route.distance);
          const rawTime = route.time != null ? route.time : route.duration;
          const durationSec = Number(rawTime);
          if (pts.length < 2 || !Number.isFinite(distance)) return reject(new Error('路线结果为空'));
          resolve({ points: toWgsPath(pts), distance, durationSec: Number.isFinite(durationSec) ? durationSec : 0 });
        });
      } catch (err) { clearTimeout(timer); if (!settled) { settled = true; reject(err); } }
    }));
  }
  async function requestRoute(mode, from, to, signal) {
    const m = ROUTE_PATHS[mode] ? mode : 'walking';
    if (AMapNS) {
      try { return await searchByPlugin(m, from, to); } catch (_) { /* 插件不可用 / 无结果 → 退回 Web 服务 REST */ }
    }
    const key = ROUTE_PATHS[m];
    const a = toDisplay(from.lat, from.lng), b = toDisplay(to.lat, to.lng);
    const url = restUrl(key, { origin: a[0].toFixed(6) + ',' + a[1].toFixed(6), destination: b[0].toFixed(6) + ',' + b[1].toFixed(6), output: 'json' });
    const res = await global.fetch(url, { signal, credentials: 'omit', redirect: 'error' });
    if (!res.ok) throw new Error('路线服务 HTTP ' + res.status);
    const json = await res.json();
    const plan = parseRoute(m, json);
    if (!plan) throw new Error('路线服务未返回可用路线');
    return plan;
  }

  function clearRoute() {
    routeSeq++;
    if (routeRaf) { cancelAnimationFrame(routeRaf); routeRaf = 0; }
    routeLines.forEach(line => { try { amapMap.remove(line); } catch (_) {} });
    routeLines = [];
    if (routeDot) { try { amapMap.remove(routeDot); } catch (_) {} routeDot = null; }
  }
  function drawRoute(plan) {
    if (!amapMap || !plan || !plan.points || plan.points.length < 2) return;
    clearRoute();
    const path = plan.points.map(pt => toDisplay(pt.lat, pt.lng));
    const ink = getCssVar('--route-ink') || '#2b2418';
    const pulse = getCssVar('--route-pulse') || '#ffd23f';
    const line = new AMapNS.Polyline({ path, strokeColor: ink, strokeWeight: 11, strokeOpacity: 0.95, lineJoin: 'round', bubble: false });
    const dash = new AMapNS.Polyline({ path, strokeColor: pulse, strokeWeight: 5, strokeOpacity: 1, strokeStyle: 'dashed', strokeDasharray: [10, 14], bubble: false });
    amapMap.add(line); amapMap.add(dash);
    routeLines = [line, dash];
    const dot = new AMapNS.Marker({ position: path[0], content: '<span class="route-pulse"></span>', anchor: 'center', zIndex: 1200, bubble: false });
    amapMap.add(dot); routeDot = dot;
    try { amapMap.setFitView([line], false, [40, 40, 40, 40]); } catch (_) {}
    animateRoute(path);
  }
  function animateRoute(path) {
    const cum = [0];
    for (let i = 1; i < path.length; i++) {
      const dx = (path[i][0] - path[i - 1][0]) * 111320, dy = (path[i][1] - path[i - 1][1]) * 111320;
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    const total = cum[cum.length - 1] || 1, loopMs = 4200, start = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const step = now => {
      const t = ((now - start) % loopMs) / loopMs, target = t * total;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid; }
      const i = Math.max(1, lo), seg = cum[i] - cum[i - 1] || 1, f = (target - cum[i - 1]) / seg;
      if (routeDot && routeDot.setPosition) {
        routeDot.setPosition([path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f]);
      }
      routeRaf = requestAnimationFrame(step);
    };
    routeRaf = requestAnimationFrame(step);
  }
  function getCssVar(name) {
    try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (_) { return ''; }
  }
  /* ---------- 行政区划 / 逆地理（AMap.Geocoder 优先，退回高德 Web 服务） ---------- */
  function reverseGeocode(loc) {
    return new Promise((resolve, reject) => {
      const done = ac => {
        if (!ac) { reject(new Error('逆地理无结果')); return; }
        resolve({ adcode: String(ac.adcode || ''), citycode: String(ac.citycode || ''),
          city: String(ac.city || ac.province || ''), district: String(ac.district || '') });
      };
      const viaGeocoder = () => {
        try {
          const geocoder = new AMapNS.Geocoder();
          geocoder.getAddress(toDisplay(loc.lat, loc.lng), (status, result) => {
            done(status === 'complete' && result && result.regeocode ? result.regeocode.addressComponent : null);
          });
        } catch (_) { viaRest(); }
      };
      const viaRest = () => {
        const g = toDisplay(loc.lat, loc.lng);
        const url = restUrl('/v3/geocode/regeo', { location: g[0].toFixed(6) + ',' + g[1].toFixed(6), extensions: 'base', output: 'json' });
        global.fetch(url, { credentials: 'omit', redirect: 'error' }).then(res => {
          if (!res.ok) throw new Error('逆地理 HTTP ' + res.status);
          return res.json();
        }).then(json => done(json && json.regeocode && json.regeocode.addressComponent)).catch(reject);
      };
      if (AMapNS) {
        if (typeof AMapNS.Geocoder === 'function') { viaGeocoder(); return; }
        if (typeof AMapNS.plugin === 'function') {
          // JS API 2.0 的 Geocoder 是插件，先 AMap.plugin 加载
          AMapNS.plugin('AMap.Geocoder', () => {
            if (typeof AMapNS.Geocoder === 'function') viaGeocoder(); else viaRest();
          });
          return;
        }
      }
      viaRest();
    });
  }
  async function districtBoundary(adcode) {
    const url = restUrl('/v3/config/district', { keywords: String(adcode), extensions: 'all', subdistrict: 0, output: 'json' });
    const res = await global.fetch(url, { credentials: 'omit', redirect: 'error' });
    if (!res.ok) throw new Error('行政区划 HTTP ' + res.status);
    const json = await res.json();
    const d = json && json.districts && json.districts[0];
    if (!d || typeof d.polyline !== 'string' || !d.polyline.trim()) return null;
    const rings = d.polyline.split('|').map(parsePolyline).filter(r => r.length >= 3);
    return { name: String(d.name || ''), adcode: String(d.adcode || adcode), rings: rings.map(toWgsPath) };
  }

  /* ---------- 兼容：把当前定位转成 adcode 的缓存（城市主触发用） ---------- */
  const ADCODE_KEY = 'youjian_amap_city_v1';
  function lastCity() {
    try { return JSON.parse((global.localStorage && global.localStorage.getItem(ADCODE_KEY)) || 'null'); } catch (_) { return null; }
  }
  function setLastCity(info) { try { global.localStorage.setItem(ADCODE_KEY, JSON.stringify(info || null)); } catch (_) {} }

  global.MapAmap = {
    CFG_KEY,
    loadConfig, saveConfig, clearConfig, isConfigured, scriptUrl,
    ensureLoaded, setHooks, init, isReady, bindControls,
    getCenter, getZoom, setView, focus, resize, fitPoints,
    upsertPoint, removePoint, clearPoints, highlightPoint, openPoint,
    setMe, setSim, clearSim, getSimLatLng,
    parseRoute, requestRoute, drawRoute, clearRoute,
    reverseGeocode, districtBoundary, lastCity, setLastCity
  };
})(window);
