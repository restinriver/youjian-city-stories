/* ========== map.js · Leaflet 地图封装 ========== */
(function (global) {
  const $ = s => document.querySelector(s);
  let map, meMarker, simMarker;
  const poiLayer = {};   // id -> marker
  const circleLayer = {}; // id -> circle
  let routeGroup = null, routeDot = null, routeRaf = 0;
  let routeRequestId = 0, routeAbort = null;

  // 现实地图引擎：高德 JS API 2.0（#map-amap）。异世界地图永远走原 Leaflet 容器（#map）。
  // amapReady=false（未配置 / 加载失败）时现实地图回退旧 Leaflet 免 key 瓦片。
  let amapReady = false, amapLoading = false;
  const amapOn = () => mapMode === 'reality' && amapReady && !!global.MapAmap && global.MapAmap.isReady();
  const metaOf = p => (global.Store.CAT[p.cat] || global.Store.CAT['打卡']);
  function applyAmapVisibility() {
    const frame = document.getElementById('app-frame');
    if (frame) frame.dataset.amap = amapReady ? 'on' : 'off';
  }
  // 提示改为 3 秒 toast 弹窗（原来常驻的 #amap-guide 会压住底部打卡弹窗，已删）。
  function showAmapGuide(text) {
    if (!text) return;
    if (global.App && typeof global.App.toast === 'function') {
      try { global.App.toast(text, 3000); return; } catch (_) {}
    }
    if (global.console) console.warn('[amap] ' + text);
  }
  function bootAmap(centerArg, zoomArg) {
    const M = global.MapAmap;
    if (!M || amapReady || amapLoading) return;
    if (!M.isConfigured()) { showAmapGuide('未配置高德地图密钥，正在使用旧版免 key 地图（可在「我的 → 高德地图密钥」填写）'); return; }
    amapLoading = true;
    M.setHooks({ popupHtml: p => pointPopup(p, metaOf(p)), mePopupHtml: myLocationHtml });
    M.ensureLoaded().then(ok => {
      amapLoading = false;
      if (!ok) { showAmapGuide('高德地图加载失败，已回退旧版免 key 地图'); return; }
      // 入参是 WGS-84（app 传进来的 center），MapAmap.init 内部再转 GCJ-02。
      const c = centerArg || (map ? map.getCenter() : { lat: 39.9042, lng: 116.4074 });
      const z = zoomArg || (map ? map.getZoom() : 15);
      if (!M.init({ lat: c.lat, lng: c.lng }, z)) { showAmapGuide('高德地图初始化失败，已回退旧版免 key 地图'); return; }
      amapReady = true; showAmapGuide(''); applyAmapVisibility();
      try { global.MapAmap.resize(); } catch (_) {}
      if (typeof global.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        try { global.dispatchEvent(new CustomEvent('mapamapready')); } catch (_) {}
      }
    }).catch(() => { amapLoading = false; showAmapGuide('高德地图加载失败，已回退旧版免 key 地图'); });
  }

  const TILE_LAYERS = {
    '高德': {
      url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
      subdomains: ['1', '2', '3', '4'], maxZoom: 18
    },
    '卫星': {
      url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
      subdomains: ['1', '2', '3', '4'], maxZoom: 18
    },
    'OSM': { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', subdomains: 'abc', maxZoom: 19 },
    '暗色': { url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png', subdomains: 'abcd', maxZoom: 19 }
  };
  let currentTile;
  // 异世界地图模式：'reality' 现实地图 / 'otherworld' 异世界地图（MapLibre GL 矢量瓦片，懒加载）。
  let mapMode = 'reality', otherworldLayer = null, otherworldActive = false, otherworldFallback = false, maplibreLoading = null;
  const npcMarkers = {};
  let npcLayer = null;
  let otherworldDistrictLayer = null, otherworldDistrictBound = false;
  const OTHERWORLD_ATTRIBUTION = 'OpenFreeMap \u00A9 OpenMapTiles · Data from OpenStreetMap';
  // 业务坐标统一 WGS-84；高德/腾讯瓦片为 GCJ-02，只在绘制时转换。OSM 瓦片直接使用。
  // 异世界底图直接用 WGS-84 矢量瓦片，不做 GCJ 转换；WebGL 不可用回退现有 CSS 滤镜皮时仍按原瓦片坐标系绘制。
  const needsGcj = () => (currentTile === '高德' || currentTile === '卫星') && !otherworldActive;
  const toDisplay = (lat, lng) => needsGcj() && global.Geo ? global.Geo.wgs2gcj(lat, lng) : { lat, lng };
  const toStorage = (lat, lng) => needsGcj() && global.Geo ? global.Geo.gcj2wgs(lat, lng) : { lat, lng };

  function init(center, zoom) {
    if (typeof L === 'undefined') { console.warn('[map] Leaflet 未加载,进入无地图模式'); return null; }
    map = L.map('map', { zoomControl: false, attributionControl: false });
    setTile('高德', true);
    map.setView([center.lat || 39.9, center.lng || 116.4], zoom || 15);
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    bootAmap(center, zoom);
    return map;
  }

  function setTile(name, force) {
    if (!map) return;
    if (currentTile === name && !force) return;
    const actual = TILE_LAYERS[name] ? name : '高德';
    const opts = TILE_LAYERS[actual];
    if (map._base) map.removeLayer(map._base);
    map._base = L.tileLayer(opts.url, { maxZoom: opts.maxZoom, subdomains: opts.subdomains, crossOrigin: true }).addTo(map);
    if (otherworldActive) map._base.setOpacity(0);
    currentTile = actual;
    map.getContainer().dataset.tile = actual;
    // 坐标系变了，重放所有图层
    Object.keys(poiLayer).forEach(id => {
      const m = poiLayer[id], c = circleLayer[id];
      if (m && m._wgs) { const d = toDisplay(m._wgs.lat, m._wgs.lng); m.setLatLng([d.lat, d.lng]); }
      if (c && c._wgs) { const d = toDisplay(c._wgs.lat, c._wgs.lng); c.setLatLng([d.lat, d.lng]); }
    });
    if (meMarker && meMarker._wgs) { const d = toDisplay(meMarker._wgs.lat, meMarker._wgs.lng); meMarker.setLatLng([d.lat, d.lng]); }
    if (simMarker && simMarker._wgs) { const d = toDisplay(simMarker._wgs.lat, simMarker._wgs.lng); simMarker.setLatLng([d.lat, d.lng]); }
  }

  function isOtherworldPoint(p) { return !!p && p.world === 'otherworld'; }
  function otherworldPinKey(cat) {
    if (global.Rewards && typeof global.Rewards.otherworldPinIcon === 'function') return global.Rewards.otherworldPinIcon(cat);
    return 'ow-pin-scenic';
  }
  function otherworldCatLabel(cat) {
    if (global.Rewards && typeof global.Rewards.otherworldCatName === 'function') return global.Rewards.otherworldCatName(cat);
    return cat;
  }
  function makeIcon(p) {
    const cat = p.cat, custom = !!p.custom, ow = isOtherworldPoint(p);
    const meta = (global.Store.CAT[cat] || global.Store.CAT['打卡']);
    const iconKey = ow ? otherworldPinKey(cat) : meta.icon;
    return L.divIcon({
      className: (custom ? 'poi-in custom-marker' : 'poi-in') + (ow ? ' otherworld-pin' : ''),
      html: `<div class="poi-ic${ow ? ' is-otherworld' : ''}" style="background:${custom ? 'var(--accent)' : (ow ? 'var(--primary)' : meta.color)}">${global.PixelIcons.img(iconKey, { size: 22, alt: '' })}</div>`,
      // 只将自建图标画在定位小人左侧，二者仍锚定相同的经纬度。
      iconSize: [38, 38], iconAnchor: custom ? [65, 39] : [19, 34], popupAnchor: custom ? [-33, -45] : [0, -32]
    });
  }

  function pointPopup(p, meta) {
    const ow = isOtherworldPoint(p);
    const iconKey = ow ? otherworldPinKey(p.cat) : meta.icon;
    const catLabel = ow ? otherworldCatLabel(p.cat) : p.cat;
    const photo = p.coverId ? `<button class="point-cover popup-cover" data-view-photo="${escapeHtml(p.coverId)}" aria-label="查看地点照片"><img class="real-photo" data-media="${escapeHtml(p.coverId)}" alt="地点照片"></button>` : '';
    return `<div class="popup-point">${photo}<div>
      <div class="popup-title">${global.PixelIcons.img(iconKey, { size: 16, alt: '' })} ${escapeHtml(p.name)}</div>
      <div class="muted point-description">${escapeHtml(ow ? catLabel + ' · ' : '')}${escapeHtml(p.desc || '')}</div>
      <div class="popup-reward">奖励 ${p.reward} ${global.PixelIcons.img('coin', { size: 14, alt: '金币' })} · 半径 ${p.radius}m</div>
      ${pointDetailHtml(p)}
      <div class="popup-actions"><button class="text-button" data-navigate="${escapeHtml(p.id)}">${global.PixelIcons.img('compass', { size: 14, alt: '' })} 导航到这里</button>${p.custom ? `<button class="text-button" data-edit-point="${escapeHtml(p.id)}">编辑打卡点</button>` : ''}</div>
    </div></div>`;
  }

  // 高德 POI 详情字段：评分 / 营业时间 / 商圈（只在内存对象上有，未打卡不落 pointsDB）。
  function pointDetailHtml(p) {
    const bits = [];
    if (p && Number(p.rating) > 0) bits.push('评分 ' + Number(p.rating));
    if (p && p.openHours) bits.push('营业 ' + escapeHtml(p.openHours));
    if (p && p.area) bits.push(escapeHtml(p.area));
    return bits.length ? `<div class="muted popup-detail">${bits.join(' · ')}</div>` : '';
  }

  function openPoint(id) {
    if (amapOn()) { global.MapAmap.openPoint(id); return; }
    if (map && poiLayer[id]) poiLayer[id].openPopup();
  }

  /* ---------- 异世界地图：MapLibre GL JS + OpenFreeMap 矢量瓦片 + 自定义 style JSON ---------- */
  // 异世界架空地名：只按 feature id 派生（霜语林 / 风渡岭…），不读真实地名 / 路名。
  const OTHERWORLD_PREFIXES = [
    '霜语', '风渡', '月见', '雾隐', '星落', '绯云', '苍岚', '白露', '幽篁', '赤羽', '银霜', '流霞',
    '玄霜', '青冥', '绛雪', '云岫', '扶摇', '听澜', '栖烟', '绛霄', '素月', '凌波', '孤鸿', '霁月'
  ];
  const OTHERWORLD_PLACE_SUFFIXES = [
    '林', '岭', '谷', '原', '渡', '城', '镇', '塔', '泉', '堡', '港', '峰',
    '洲', '屿', '崖', '涧', '坪', '坂', '坳', '汀', '台', '庭', '苑', '寨'
  ];
  const OTHERWORLD_ROAD_SUFFIXES = [
    '大道', '小径', '路', '街', '巷', '桥', '渡', '道',
    '长街', '石阶', '栈道', '廊桥', '驿道', '林径', '山道', '渡桥'
  ];
  const OTHERWORLD_DISTRICT_SUFFIXES = [
    '原野', '林地', '丘陵', '盆地', '谷地', '平原', '湿地', '高地',
    '荒原', '沼泽', '林海', '坡地', '雪原', '戈壁', '草原', '山麓'
  ];
  const OTHERWORLD_SHOP_SUFFIXES = ['酒馆', '茶坊', '药铺', '杂货铺', '客栈', '书坊', '当铺', '驿站', '钱庄', '铁匠铺', '神庙', '集市',
    '酒楼', '书院', '医馆', '戏台', '望楼', '磨坊', '马厩', '箭楼', '祠堂', '香铺', '布庄', '米行'];
  // 店铺 / 建筑名要跟现实里的 POI 类型对得上（OSM poi class → 异世界叫法），不再分配得跟现实脱节。
  const OTHERWORLD_POI_CLASS_SUFFIX = {
    restaurant: '酒楼', fast_food: '食肆', food_court: '食肆', ice_cream: '冰饮铺', cafe: '茶坊',
    bar: '酒馆', beer: '酒馆', pub: '酒馆', alcohol_shop: '酒坊',
    pharmacy: '药铺', chemist: '药铺', clinic: '医馆', hospital: '医馆', doctor: '医馆', dentists: '医馆',
    bank: '钱庄', atm: '钱庄', hotel: '客栈', lodging: '客栈', motel: '客栈', hostel: '客栈', guest_house: '客栈',
    library: '书坊', books: '书坊', college: '书院', university: '书院', school: '书院', kindergarten: '蒙馆',
    place_of_worship: '神庙', temple: '神庙', church: '神庙', mosque: '神庙', synagogue: '神庙',
    museum: '博物馆', art_gallery: '画廊', theatre: '戏台', cinema: '戏台', music: '戏台',
    marketplace: '集市', supermarket: '杂货铺', grocery: '杂货铺', shop: '杂货铺', mall: '商肆',
    post: '驿站', post_office: '驿站', post_box: '驿站', parcel_locker: '驿站',
    fuel: '油坊', charging_station: '油坊', parking: '车马场', toilets: '净房',
    town_hall: '官衙', police: '巡铺', prison: '牢城', castle: '城堡',
    park: '花园', garden: '花园', zoo: '兽园', camp_site: '营地', campsite: '营地',
    attraction: '胜景', viewpoint: '望楼', monument: '碑亭', stadium: '校场', swimming: '泳池',
    fitness_centre: '武馆', veterinary: '兽医铺', ferry_terminal: '渡口', harbor: '渡口',
    bus: '驿车', railway: '驿站', aerodrome: '飞艇坞', airport: '飞艇坞'
  };
  const OTHERWORLD_DISTRICT_LAT = 0.012, OTHERWORLD_DISTRICT_LNG = 0.014;
  const OTHERWORLD_DISTRICT_TIERS = {
    capital: { key: 'capital', label: '王都', min: 4 },
    town: { key: 'town', label: '集镇', min: 1 },
    wild: { key: 'wild', label: '荒野', min: 0 }
  };
  const OTHERWORLD_DISTRICT_ICONS = {
    capital: ['ow-landmark-capital', 'ow-deco-castle', 'ow-deco-tower'],
    town: ['ow-landmark-town', 'ow-deco-tavern', 'ow-deco-windmill', 'ow-deco-signpost'],
    wild: ['ow-landmark-forest', 'ow-landmark-lake', 'ow-landmark-ruin', 'ow-landmark-temple', 'ow-landmark-camp',
      'ow-deco-forest', 'ow-deco-compass', 'ow-deco-moon']
  };
  function otherworldNameExpr(salt, stride, suffixList) {
    const prefixes = OTHERWORLD_PREFIXES;
    const suffixes = suffixList && suffixList.length ? suffixList : OTHERWORLD_PLACE_SUFFIXES;
    const seed = ['abs', ['to-number', ['id'], 1]];
    const pick = (values, offset, mult) => {
      const idx = ['%', ['floor', ['/', ['+', seed, offset], mult]], values.length];
      const out = ['match', idx];
      values.forEach((v, i) => out.push(i, v));
      out.push(values[0]);
      return out;
    };
    return ['concat',
      pick(prefixes, salt, stride),
      pick(suffixes, salt * 5 + 17, stride * 3 || 1)];
  }

  // 自定义日漫中世纪异世界风（羊皮纸底 + 青绿水域 + 暖金道路 + 深棕地名），不写现有 CSS token 字面色。
  function otherworldStyle() {
    const roadFilter = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false];
    const minorFilter = ['match', ['get', 'class'], ['minor', 'service'], true, false];
    const trackFilter = ['match', ['get', 'class'], ['track', 'path', 'pedestrian', 'cycleway', 'steps'], true, false];
    const font = ['Noto Sans Regular'];
    const roadLabel = otherworldNameExpr(23, 7, OTHERWORLD_ROAD_SUFFIXES);
    const placeLabel = otherworldNameExpr(71, 11);
    const shopPrefix = otherworldNameExpr(909, 17, ['']);
    const shopSuffix = ['match', ['get', 'class']];
    Object.keys(OTHERWORLD_POI_CLASS_SUFFIX).forEach(k => shopSuffix.push(k, OTHERWORLD_POI_CLASS_SUFFIX[k]));
    shopSuffix.push('杂货铺');
    const shopLabel = ['concat', shopPrefix, shopSuffix];
    const landcoverColor = ['match', ['get', 'class'],
      'wood', '#7eb768', 'forest', '#7eb768', 'grass', '#c7dc91', 'grassland', '#c7dc91', 'meadow', '#c7dc91',
      'farmland', '#ead8a1', 'wetland', '#8fc2b1', 'sand', '#f1e2b2', 'rock', '#cbb99a', 'ice', '#eaf4f5',
      '#b0d291'];
    const landuseColor = ['match', ['get', 'class'],
      'residential', '#ecd9ae', 'commercial', '#e6c79b', 'industrial', '#d9c3a2', 'cemetery', '#c3c69b',
      'hospital', '#e8d2c0', 'school', '#e7d6ae', 'university', '#e7d6ae', 'farmland', '#e8d39a',
      'park', '#a7cd83', 'forest', '#9bc27e', 'pitch', '#bfd994', 'playground', '#bfd994', 'stadium', '#bfd994',
      '#e5cb8f'];
    return {
      version: 8,
      name: 'Youjian Otherworld Isekai',
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#e8d7a8' } },
        { id: 'landcover', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
          paint: { 'fill-color': landcoverColor, 'fill-opacity': 0.72 } },
        { id: 'landuse', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
          paint: { 'fill-color': landuseColor, 'fill-opacity': 0.5 } },
        { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
          paint: { 'fill-color': '#59a2c6' } },
        { id: 'water-edge', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
          paint: { 'line-color': '#2f7a94', 'line-width': 1.2, 'line-opacity': 0.8 } },
        { id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway',
          paint: { 'line-color': '#3f86ad', 'line-width': 1.3 } },
        { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park',
          paint: { 'fill-color': '#82bd6b', 'fill-opacity': 0.78 } },
        { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building',
          paint: { 'fill-color': '#cf9a5f', 'fill-opacity': 0.92 } },
        { id: 'building-outline', type: 'line', source: 'openmaptiles', 'source-layer': 'building',
          paint: { 'line-color': '#9a6a3e', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 17, 1.6], 'line-opacity': 0.8 } },
        { id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 15,
          paint: { 'fill-extrusion-color': '#c9915c', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-opacity': 0.55 } },
        { id: 'road-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
          filter: roadFilter, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#6d4c2a', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 16, 7.2] } },
        { id: 'road-minor-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
          filter: minorFilter, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#9d7a4f', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.2, 17, 3.4], 'line-opacity': 0.8 } },
        { id: 'road-fill', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
          filter: roadFilter, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#f3d38e', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 4.6] } },
        { id: 'road-minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
          filter: minorFilter, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#edd39a', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 17, 2.4] } },
        { id: 'road-track', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
          filter: trackFilter, layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#c9a86b', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 1.8], 'line-dasharray': [2, 2] } },
        { id: 'boundary', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary',
          paint: { 'line-color': '#7d5a38', 'line-width': 1, 'line-dasharray': [3, 2], 'line-opacity': 0.55 } },
        { id: 'mountain-peaks', type: 'symbol', source: 'openmaptiles', 'source-layer': 'mountain_peak',
          layout: { 'text-field': otherworldNameExpr(303, 13, ['峰', '岭', '山']), 'text-font': font, 'text-size': 12, 'text-offset': [0, -0.8] },
          paint: { 'text-color': '#6b5234', 'text-halo-color': '#fff3d0', 'text-halo-width': 1.4 } },
        { id: 'road-labels', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name',
          layout: { 'symbol-placement': 'line', 'text-field': roadLabel, 'text-font': font, 'text-size': 10 },
          paint: { 'text-color': '#3e2b1a', 'text-halo-color': '#fff0c4', 'text-halo-width': 1.5 } },
        { id: 'place-labels', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place',
          layout: { 'text-field': placeLabel, 'text-font': font,
            'text-size': ['interpolate', ['linear'], ['zoom'], 10, 12, 14, 16, 17, 19] },
          paint: { 'text-color': '#2f2115', 'text-halo-color': '#fff3d0', 'text-halo-width': 1.8 } },
        { id: 'poi-dots', type: 'circle', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 14,
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2, 18, 4], 'circle-color': '#a56d38', 'circle-opacity': 0.75, 'circle-stroke-width': 1, 'circle-stroke-color': '#ffe7b8' } },
        { id: 'poi-labels', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 14,
          filter: ['match', ['get', 'class'], Object.keys(OTHERWORLD_POI_CLASS_SUFFIX), true, false],
          layout: { 'text-field': shopLabel, 'text-font': font, 'text-size': 11, 'text-max-width': 8, 'text-offset': [0, 0.9], 'text-anchor': 'top' },
          paint: { 'text-color': '#5a3a1e', 'text-halo-color': '#fff1cf', 'text-halo-width': 1.4 } }
      ]
    };
  }

  // 异世界区块分档：按区块内异世界打卡点密度决定「王都 / 集镇 / 荒野」。
  function otherworldDistrictTier(count) {
    const n = Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0;
    if (n >= OTHERWORLD_DISTRICT_TIERS.capital.min) return OTHERWORLD_DISTRICT_TIERS.capital;
    if (n >= OTHERWORLD_DISTRICT_TIERS.town.min) return OTHERWORLD_DISTRICT_TIERS.town;
    return OTHERWORLD_DISTRICT_TIERS.wild;
  }
  function otherworldDistrictPoints() {
    const state = global.Store && global.Store.state;
    const list = state && Array.isArray(state.pointsDB) ? state.pointsDB : [];
    return list.filter(p => p && p.world === 'otherworld' && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  }
  // 异世界「区块名」：固定网格按视野中心取 5×5，区块名与档位 / 地标图标确定性派生（不读真实地名）。
  function otherworldDistrictFeatures(center, points) {
    const feats = [];
    if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) return feats;
    const pts = (Array.isArray(points) ? points : []).filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng));
    const latStep = OTHERWORLD_DISTRICT_LAT, lngStep = OTHERWORLD_DISTRICT_LNG;
    const baseI = Math.floor(center.lat / latStep), baseJ = Math.floor(center.lng / lngStep);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const ci = baseI + i, cj = baseJ + j;
      const lat = (ci + 0.5) * latStep, lng = (cj + 0.5) * lngStep;
      const key = ci + ',' + cj;
      let h = 2166136261;
      for (let k = 0; k < key.length; k++) { h ^= key.charCodeAt(k); h = Math.imul(h, 16777619); }
      h = h >>> 0;
      const name = OTHERWORLD_PREFIXES[h % OTHERWORLD_PREFIXES.length] +
        OTHERWORLD_DISTRICT_SUFFIXES[(h >>> 4) % OTHERWORLD_DISTRICT_SUFFIXES.length];
      let count = 0;
      for (let p = 0; p < pts.length; p++) {
        const pl = pts[p];
        if (pl.lat >= ci * latStep && pl.lat < (ci + 1) * latStep &&
          pl.lng >= cj * lngStep && pl.lng < (cj + 1) * lngStep) count += 1;
      }
      const tier = otherworldDistrictTier(count);
      const pool = OTHERWORLD_DISTRICT_ICONS[tier.key];
      const icon = pool[(h >>> 9) % pool.length];
      feats.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))] },
        properties: { name, label: tier.label + '·' + name, tier: tier.key, tierLabel: tier.label, count, icon }
      });
    }
    // 视野内 5×5 区块都没有异世界打卡点（放大到远离定位点的地方）→ 不铺 25 个「荒野·xx」区块名 / 地标。
    if (!feats.some(f => f.properties.count > 0)) return [];
    return feats;
  }
  function renderOtherworldDistrictMarkers(features) {
    if (otherworldDistrictLayer && map) map.removeLayer(otherworldDistrictLayer);
    otherworldDistrictLayer = null;
    if (!map || (!otherworldActive && !otherworldFallback) || typeof L === 'undefined') return;
    // 缩小地图时不要铺满 25 个地标建筑图标（会聚成一堆）：低于 14 级只留正中那 1 个地标 + MapLibre 区块文字。
    let markerFeatures = features || [];
    if (typeof map.getZoom === 'function' && map.getZoom() < 14) markerFeatures = markerFeatures.slice(12, 13);
    otherworldDistrictLayer = L.layerGroup().addTo(map);
    markerFeatures.forEach(f => {
      const p = f && f.properties || {};
      const coords = f && f.geometry && f.geometry.coordinates;
      if (!p.icon || !p.label || !Array.isArray(coords)) return;
      const src = global.PixelIcons && typeof global.PixelIcons.url === 'function' ? global.PixelIcons.url(p.icon) : '';
      const label = otherworldFallback ? '<span class="ow-district-marker__label">' + escapeHtml(p.label) + '</span>' : '';
      const html = '<div class="ow-district-marker is-' + escapeHtml(p.tier) + '" data-tier="' + escapeHtml(p.tier) + '">' +
        '<span class="ow-district-marker__icon"><img src="' + escapeHtml(src) + '" alt="" width="24" height="24" draggable="false"></span>' +
        label + '</div>';
      const d = toDisplay(coords[1], coords[0]);
      const marker = L.marker([d.lat, d.lng], {
        icon: L.divIcon({ className: 'ow-district-marker-wrap', html, iconSize: [34, 34], iconAnchor: [17, 17] }),
        interactive: false, keyboard: false, zIndexOffset: -40
      });
      marker._wgs = { lat: coords[1], lng: coords[0] };
      marker.addTo(otherworldDistrictLayer);
    });
  }
  function clearOtherworldDistricts() {
    if (otherworldDistrictLayer && map) map.removeLayer(otherworldDistrictLayer);
    otherworldDistrictLayer = null;
    if (map && otherworldDistrictBound) {
      map.off('moveend', onOtherworldDistrictMoveEnd);
      otherworldDistrictBound = false;
    }
  }
  function onOtherworldDistrictMoveEnd() {
    if (mapMode === 'otherworld' && (otherworldActive || otherworldFallback)) addOtherworldDistrictLabels();
  }
  function bindOtherworldDistrictRefresh() {
    if (map && !otherworldDistrictBound) {
      map.on('moveend', onOtherworldDistrictMoveEnd);
      otherworldDistrictBound = true;
    }
  }
  function addOtherworldDistrictLabels() {
    if (!map) return;
    const c = map.getCenter();
    const features = otherworldDistrictFeatures({ lat: c.lat, lng: c.lng }, otherworldDistrictPoints());
    const data = { type: 'FeatureCollection', features };
    if (otherworldLayer && typeof otherworldLayer.getMaplibreMap === 'function' && (otherworldActive || !otherworldFallback)) {
      const gl = otherworldLayer.getMaplibreMap();
      if (gl && typeof gl.addSource === 'function') {
        if (typeof gl.isStyleLoaded === 'function' && !gl.isStyleLoaded()) {
          gl.once('load', addOtherworldDistrictLabels);
        } else if (gl.getSource && gl.getSource('ow-districts')) {
          const src = gl.getSource('ow-districts');
          if (src && typeof src.setData === 'function') src.setData(data);
        } else {
          gl.addSource('ow-districts', { type: 'geojson', data });
          gl.addLayer({ id: 'ow-district-labels', type: 'symbol', source: 'ow-districts',
            layout: {
              'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'],
              'text-size': ['match', ['get', 'tier'], 'capital', 17, 'town', 14, 12],
              'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-padding': 4
            },
            paint: {
              'text-color': ['match', ['get', 'tier'], 'capital', '#7a3b1e', 'town', '#5c3d1f', '#9c7a4a'],
              'text-halo-color': '#f8e9c2', 'text-halo-width': 1.7, 'text-opacity': 0.92
            } });
        }
      }
    }
    renderOtherworldDistrictMarkers(features);
  }
  function repositionOtherworldDistricts() {
    if (!otherworldDistrictLayer) return;
    otherworldDistrictLayer.eachLayer(m => {
      if (m && m._wgs) {
        const d = toDisplay(m._wgs.lat, m._wgs.lng);
        m.setLatLng([d.lat, d.lng]);
      }
    });
  }

  /* ---------- 异世界领地：按行政区县 boundary（WGS-84）画的架空名领地 ---------- */
  let otherworldTerritoryLayer = null;
  let currentDistrict = '';
  function setCurrentDistrict(name) { currentDistrict = String(name || ''); }
  function otherworldTerritoryName(adcode) {
    const code = String(adcode || '');
    if (!code) return '未知之地';
    let h = 2166136261;
    for (let i = 0; i < code.length; i++) { h ^= code.charCodeAt(i); h = Math.imul(h, 16777619); }
    h = h >>> 0;
    return OTHERWORLD_PREFIXES[h % OTHERWORLD_PREFIXES.length] + OTHERWORLD_DISTRICT_SUFFIXES[(h >>> 4) % OTHERWORLD_DISTRICT_SUFFIXES.length];
  }
  function setOtherworldTerritory(territory) {
    if (otherworldTerritoryLayer && map) { map.removeLayer(otherworldTerritoryLayer); otherworldTerritoryLayer = null; }
    if (!map || !territory || !Array.isArray(territory.rings) || !territory.rings.length) return;
    otherworldTerritoryLayer = L.layerGroup().addTo(map);
    territory.rings.forEach(ring => {
      if (!Array.isArray(ring) || ring.length < 3) return;
      const latlngs = ring.map(pt => { const d = toDisplay(pt.lat, pt.lng); return [d.lat, d.lng]; });
      L.polygon(latlngs, { className: 'ow-territory', color: 'var(--primary)', weight: 2, opacity: 0.7, fillOpacity: 0.08, interactive: false }).addTo(otherworldTerritoryLayer);
    });
    const ring0 = territory.rings[0];
    if (ring0 && ring0.length) {
      const c = ring0.reduce((a, pt) => ({ lat: a.lat + pt.lat / ring0.length, lng: a.lng + pt.lng / ring0.length }), { lat: 0, lng: 0 });
      const d = toDisplay(c.lat, c.lng);
      L.marker([d.lat, d.lng], { icon: L.divIcon({ className: 'ow-territory-label', html: '<span>' + escapeHtml(territory.name || '') + '</span>', iconSize: [120, 20], iconAnchor: [60, 10] }), interactive: false, keyboard: false, zIndexOffset: -30 }).addTo(otherworldTerritoryLayer);
    }
  }
  function clearOtherworldTerritory() { if (otherworldTerritoryLayer && map) { map.removeLayer(otherworldTerritoryLayer); otherworldTerritoryLayer = null; } }
  function myLocationHtml() {
    return '<div class="popup-point"><div class="popup-title">我的位置</div>' +
      (currentDistrict ? '<div class="muted popup-detail">当前：' + escapeHtml(currentDistrict) + '</div>' : '') + '</div>';
  }

  function hasWebGL() {
    try {
      const canvas = document.createElement('canvas');
      return !!(canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
    } catch (_) { return false; }
  }
  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[src="' + src + '"]');
      if (existing && (existing.dataset.loaded === '1' || existing.readyState === 'loaded')) return resolve(true);
      const el = document.createElement('script');
      el.src = src; el.async = true; el.crossOrigin = 'anonymous';
      el.onload = () => { el.dataset.loaded = '1'; resolve(true); };
      el.onerror = () => reject(new Error('脚本加载失败：' + src));
      (document.head || document.body || document.documentElement).appendChild(el);
    });
  }
  function loadCssOnce(href) {
    return new Promise(resolve => {
      if (document.querySelector('link[href="' + href + '"]')) return resolve(true);
      const el = document.createElement('link');
      el.rel = 'stylesheet'; el.href = href; el.crossOrigin = 'anonymous';
      el.onload = () => resolve(true); el.onerror = () => resolve(false);
      (document.head || document.documentElement).appendChild(el);
    });
  }
  // 仅切到异世界地图时懒加载 MapLibre GL JS + @maplibre/maplibre-gl-leaflet；无 WebGL 直接走 CSS 滤镜兜底。
  function ensureMaplibre() {
    if (global.L && typeof global.L.maplibreGL === 'function' && global.maplibregl) return Promise.resolve(true);
    if (maplibreLoading) return maplibreLoading;
    maplibreLoading = (async () => {
      if (!hasWebGL()) return false;
      if (!global.maplibregl) {
        await loadCssOnce('https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css');
        await loadScriptOnce('https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js');
      }
      if (!(global.L && typeof global.L.maplibreGL === 'function')) {
        await loadScriptOnce('https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.0.20/leaflet-maplibre-gl.js');
      }
      return !!(global.L && typeof global.L.maplibreGL === 'function' && global.maplibregl);
    })().catch(() => false).then(ok => { if (!ok) maplibreLoading = null; return ok; });
    return maplibreLoading;
  }
  function attributionEl() {
    if (!map) return null;
    let el = document.getElementById('map-attribution');
    if (!el) {
      el = document.createElement('div');
      el.id = 'map-attribution'; el.className = 'map-attribution'; el.hidden = true;
      map.getContainer().appendChild(el);
    }
    el.textContent = OTHERWORLD_ATTRIBUTION;
    return el;
  }
  function repositionAll() {
    if (!map) return;
    Object.keys(poiLayer).forEach(id => {
      const m = poiLayer[id], c = circleLayer[id];
      if (m && m._wgs) { const d = toDisplay(m._wgs.lat, m._wgs.lng); m.setLatLng([d.lat, d.lng]); }
      if (c && c._wgs) { const d = toDisplay(c._wgs.lat, c._wgs.lng); c.setLatLng([d.lat, d.lng]); }
    });
    if (meMarker && meMarker._wgs) { const d = toDisplay(meMarker._wgs.lat, meMarker._wgs.lng); meMarker.setLatLng([d.lat, d.lng]); }
    if (simMarker && simMarker._wgs) { const d = toDisplay(simMarker._wgs.lat, simMarker._wgs.lng); simMarker.setLatLng([d.lat, d.lng]); }
    repositionOtherworldDistricts();
    Object.keys(npcMarkers).forEach(id => {
      const m = npcMarkers[id];
      if (m && m._wgs) { const d = toDisplay(m._wgs.lat, m._wgs.lng); m.setLatLng([d.lat, d.lng]); }
    });
  }
  function deactivateOtherworld() {
    otherworldActive = false; otherworldFallback = false;
    clearOtherworldDistricts();
    if (otherworldLayer && map) { map.removeLayer(otherworldLayer); otherworldLayer = null; }
    if (map && map._base) map._base.setOpacity(1);
    const attr = document.getElementById('map-attribution'); if (attr) attr.hidden = true;
    if (map) {
      const c = map.getContainer();
      c.classList.remove('otherworld-active', 'otherworld-fallback');
      c.dataset.mapMode = 'reality';
    }
  }
  function activateFallback() {
    otherworldActive = false; otherworldFallback = true;
    if (map) {
      const c = map.getContainer();
      c.classList.remove('otherworld-active'); c.classList.add('otherworld-fallback');
      c.dataset.mapMode = 'otherworld';
      if (map._base) map._base.setOpacity(1);
    }
    const attr = document.getElementById('map-attribution'); if (attr) attr.hidden = true;
    clearOtherworldDistricts();
    repositionAll();
    bindOtherworldDistrictRefresh();
    addOtherworldDistrictLabels();
  }
  function activateOtherworld() {
    if (!map || typeof L === 'undefined' || typeof L.maplibreGL !== 'function') throw new Error('MapLibre 未就绪');
    // @maplibre/maplibre-gl-leaflet 负责 Leaflet 与 MapLibre 的视图同步（两者瓦片缩放级别差 1 由插件处理）。
    otherworldLayer = L.maplibreGL({ style: otherworldStyle(), attribution: OTHERWORLD_ATTRIBUTION }).addTo(map);
    otherworldActive = true; otherworldFallback = false;
    if (map._base) map._base.setOpacity(0);
    const c = map.getContainer();
    c.classList.remove('otherworld-fallback'); c.classList.add('otherworld-active');
    c.dataset.mapMode = 'otherworld';
    const attr = attributionEl(); if (attr) attr.hidden = false;
    repositionAll();
    bindOtherworldDistrictRefresh();
    addOtherworldDistrictLabels();
  }
  // 首页地图一键切换：'reality' / 'otherworld'；返回 Promise<boolean> 表示矢量底图是否启用（false = CSS 滤镜兜底）。
  function setMode(mode) {
    const next = mode === 'otherworld' ? 'otherworld' : 'reality';
    if (!map) { mapMode = next; return Promise.resolve(false); }
    if (next === 'reality') {
      // 异世界 → 现实：把 Leaflet 的中心 / 缩放同步给高德引擎。
      if (mapMode === 'otherworld' && amapReady) {
        const c = map.getCenter();
        global.MapAmap.setView({ lat: c.lat, lng: c.lng }, map.getZoom());
        try { global.MapAmap.resize(); } catch (_) {}
      }
      mapMode = 'reality';
      deactivateOtherworld();
      repositionAll();
      return Promise.resolve(false);
    }
    if (mapMode === 'otherworld' && (otherworldActive || otherworldFallback)) return Promise.resolve(otherworldActive);
    // 现实 → 异世界：先把高德引擎的中心 / 缩放同步回 Leaflet，再激活 MapLibre。
    if (amapReady && mapMode === 'reality') {
      const ac = global.MapAmap.getCenter(), az = global.MapAmap.getZoom();
      map.setView([ac.lat, ac.lng], az || map.getZoom());
      map.invalidateSize();
    }
    mapMode = 'otherworld';
    const container = map.getContainer();
    container.dataset.mapMode = 'otherworld';
    return ensureMaplibre().then(ok => {
      if (mapMode !== 'otherworld' || !map) return false;
      if (!ok) { activateFallback(); return false; }
      try { activateOtherworld(); return true; } catch (_) { activateFallback(); return false; }
    });
  }
  function getMode() { return mapMode; }
  function isOtherworldActive() { return otherworldActive; }

  // 异世界地图 NPC / BOSS 标记（WGS-84 入参；仅在异世界模式展示）。
  function setOtherworldNpcs(list) {
    if (!map) return;
    clearOtherworldNpcs();
    if (!npcLayer) npcLayer = L.layerGroup().addTo(map);
    (Array.isArray(list) ? list : []).forEach(item => {
      if (!item || !Number.isFinite(item.lat) || !Number.isFinite(item.lng)) return;
      const boss = !!item.kind;
      const iconKey = boss ? (item.kind === 'big' ? 'ow-boss-big' : 'ow-boss-small')
        : (item.type === 'task' ? 'ow-npc-task' : item.type === 'friend' ? 'ow-npc-friend' : 'ow-npc-passerby');
      const src = global.PixelIcons ? global.PixelIcons.url(iconKey) : '';
      const d = toDisplay(item.lat, item.lng);
      const html = '<div class="npc-pin ' + (boss ? 'is-boss' : 'is-npc') + (item.kind === 'big' ? ' is-big' : '') + '">' +
        '<img class="npc-pin__icon" src="' + escapeHtml(src) + '" alt="" width="18" height="18" draggable="false"></div>';
      const marker = L.marker([d.lat, d.lng], {
        icon: L.divIcon({ className: 'npc-marker', html, iconSize: [26, 26], iconAnchor: [13, 13] }),
        zIndexOffset: boss ? 720 : 620, title: item.name || ''
      });
      marker._wgs = { lat: item.lat, lng: item.lng };
      const kindLabel = boss ? item.kindName : item.typeName;
      const action = boss
        ? '<button class="text-button" data-boss-challenge="' + escapeHtml(item.pointId) + '">挑战</button>'
        : '<button class="text-button" data-npc-talk="' + escapeHtml(item.pointId) + '">对话</button>';
      const nav = '<button class="text-button" data-navigate="' + escapeHtml(item.pointId) + '">导航</button>';
      const intro = item.intro ? '<div class="muted popup-intro">' + escapeHtml(item.intro) + '</div>' : '';
      marker.bindPopup('<div class="popup-point"><div><div class="popup-title">' + escapeHtml(item.name || '') + '</div>' +
        '<div class="popup-reward">' + escapeHtml(kindLabel || '') + (item.pointName ? ' · ' + escapeHtml(item.pointName) : '') + '</div>' + intro +
        '<div class="popup-actions">' + action + nav + '</div></div></div>');
      marker.addTo(npcLayer);
      npcMarkers[item.id || ('npc:' + item.pointId)] = marker;
    });
  }
  function clearOtherworldNpcs() {
    Object.keys(npcMarkers).forEach(id => {
      if (npcLayer) npcLayer.removeLayer(npcMarkers[id]);
      delete npcMarkers[id];
    });
  }

  // 添加/更新一个打卡点(入参为 WGS-84)
  function upsertPoint(p) {
    if (amapOn()) { global.MapAmap.upsertPoint(p); return; }
    if (!map) return;
    const meta = (global.Store.CAT[p.cat] || global.Store.CAT['打卡']);
    const d = toDisplay(p.lat, p.lng);
    if (poiLayer[p.id]) {
      poiLayer[p.id].options.title = p.name;
      poiLayer[p.id].setLatLng([d.lat, d.lng]).setIcon(makeIcon(p));
      poiLayer[p.id].setPopupContent(pointPopup(p, meta));
      const popup = poiLayer[p.id].getPopup();
      if (popup.isOpen()) global.Media.hydrate(popup.getElement());
      poiLayer[p.id]._wgs = { lat: p.lat, lng: p.lng };
      circleLayer[p.id].setLatLng([d.lat, d.lng]).setRadius(p.radius);
      circleLayer[p.id]._wgs = { lat: p.lat, lng: p.lng };
    } else {
      const m = L.marker([d.lat, d.lng], { icon: makeIcon(p), title: p.name, zIndexOffset: p.custom ? 500 : 0 }).addTo(map);
      m._wgs = { lat: p.lat, lng: p.lng };
      m.bindPopup(pointPopup(p, meta), { autoPanPaddingTopLeft: [12, 70], autoPanPaddingBottomRight: [12, 185] });
      m.on('popupopen', e => global.Media.hydrate(e.popup.getElement()));
      poiLayer[p.id] = m;
      circleLayer[p.id] = L.circle([d.lat, d.lng], {
        radius: p.radius, color: meta.color, weight: 2,
        fillColor: meta.color, fillOpacity: 0.3, dashArray: '4'
      }).addTo(map);
      circleLayer[p.id]._wgs = { lat: p.lat, lng: p.lng };
    }
  }

  function removePoint(id) {
    if (amapOn()) { global.MapAmap.removePoint(id); return; }
    if (!map) return;
    if (poiLayer[id]) { map.removeLayer(poiLayer[id]); delete poiLayer[id]; }
    if (circleLayer[id]) { map.removeLayer(circleLayer[id]); delete circleLayer[id]; }
  }

  function clearPoints() {
    if (global.MapAmap && global.MapAmap.isReady()) global.MapAmap.clearPoints();
    if (!map) return;
    Object.keys(poiLayer).forEach(id => {
      map.removeLayer(poiLayer[id]); delete poiLayer[id];
      if (circleLayer[id]) { map.removeLayer(circleLayer[id]); delete circleLayer[id]; }
    });
  }

  // 高亮某个点(范围内)
  function highlightPoint(id, on) {
    if (amapOn()) { global.MapAmap.highlightPoint(id, on); return; }
    const c = circleLayer[id];
    if (!c) return;
    c.setStyle({ fillOpacity: on ? 0.42 : 0.3, weight: on ? 3 : 2 });
  }

  // 图标只创建一次；更新坐标时保留 DOM，跑步动画不会被每次 GPS 更新重置。
  let runnerIcon, simulatedIcon;
  function makeRunnerIcon(simulated) {
    const html = `<div class="location-runner${simulated ? ' is-simulated' : ''}" aria-hidden="true">
      <span class="runner-ground"></span><span class="runner-shadow"></span>
      <img class="runner-sprite" src="assets/pixel/art/runner.png" alt="" width="40" height="48" draggable="false">
      <span class="runner-position"></span></div>`;
    return L.divIcon({ className: 'me-marker runner-marker', html, iconSize: [44, 56], iconAnchor: [22, 51] });
  }

  // 我的位置（WGS-84 入参；脚下圆点才是精确定位锚点）。
  function setMe(loc) {
    if (!map || !global.Geo.isValidCoordinate(loc)) return;
    if (amapReady) global.MapAmap.setMe(loc);
    const d = toDisplay(loc.lat, loc.lng), ll = [d.lat, d.lng];
    if (meMarker) meMarker.setLatLng(ll);
    else {
      runnerIcon = runnerIcon || makeRunnerIcon(false);
      meMarker = L.marker(ll, { icon: runnerIcon, zIndexOffset: 1000, title: '我的位置', alt: '我的位置：原地跑步的小人' }).addTo(map);
      meMarker.bindPopup(() => myLocationHtml());
    }
    meMarker._wgs = { lat: loc.lat, lng: loc.lng };
  }

  // 模拟位置同样显示小人，橙色脚点保留拖动能力。
  function setSim(loc) {
    if (!map || !global.Geo.isValidCoordinate(loc)) return;
    if (amapReady) global.MapAmap.setSim(loc);
    const d = toDisplay(loc.lat, loc.lng), ll = [d.lat, d.lng];
    if (simMarker) simMarker.setLatLng(ll);
    else {
      simulatedIcon = simulatedIcon || makeRunnerIcon(true);
      simMarker = L.marker(ll, { icon: simulatedIcon, zIndexOffset: 1100, draggable: true,
        title: '模拟位置：拖动小人测试', alt: '可拖动的模拟定位小人' }).addTo(map);
    }
    simMarker._wgs = { lat: loc.lat, lng: loc.lng };
    simMarker.off('dragend').on('dragend', e => {
      const p = e.target.getLatLng();
      // 拖动得到的是显示坐标(GCJ-02)，还原为 WGS-84 再交给业务层
      const w = toStorage(p.lat, p.lng);
      simMarker._wgs = { lat: w.lat, lng: w.lng };
      global.App.onSimDrag && global.App.onSimDrag(w.lat, w.lng);
    });
  }
  function clearSim() {
    if (global.MapAmap && global.MapAmap.isReady()) global.MapAmap.clearSim();
    if (map && simMarker) { map.removeLayer(simMarker); simMarker = null; }
  }

  function focus(loc, zoom) {
    if (!map) return;
    if (amapOn()) { global.MapAmap.focus(loc, zoom); return; }
    const d = toDisplay(loc.lat, loc.lng);
    map.setView([d.lat, d.lng], zoom || 17);
  }
  function fitPoints(points) {
    if (!map || !points.length) return;
    if (amapOn()) { global.MapAmap.fitPoints(points); return; }
    const bounds = L.latLngBounds(points.map(p => {
      const d = toDisplay(p.lat, p.lng);
      return [d.lat, d.lng];
    }));
    map.fitBounds(bounds.pad(0.25));
  }
  function getSimLatLng() {
    if (amapOn()) return global.MapAmap.getSimLatLng();
    return simMarker ? simMarker.getLatLng() : null;
  }
  function resize() {
    if (map) map.invalidateSize();
    if (amapReady && global.MapAmap && global.MapAmap.isReady()) global.MapAmap.resize();
  }

  /* 动画导航路径：高德路线（步行 / 骑行 / 驾车，默认步行），5 秒超时，失败回退直线；
     蚂蚁线 + 脉冲点沿路径循环移动；现实与异世界共用同一条高德路线几何（WGS-84）。 */
  const ROUTE_MODES = ['walking', 'riding', 'driving'];
  const ROUTE_LABELS = { walking: '步行', riding: '骑行', driving: '驾车' };
  function normalizeRouteMode(mode) { return ROUTE_MODES.indexOf(mode) >= 0 ? mode : 'walking'; }

  function clearRoute() {
    routeRequestId++;
    if (routeAbort) { routeAbort.abort(); routeAbort = null; }
    if (routeRaf) { cancelAnimationFrame(routeRaf); routeRaf = 0; }
    if (routeGroup && map) { map.removeLayer(routeGroup); routeGroup = null; }
    routeDot = null;
    if (global.MapAmap && global.MapAmap.isReady()) global.MapAmap.clearRoute();
  }

  // 旧版免 key 地图只有 OSRM 步行路由（公开端点没有骑行/驾车档）：用现实平均时速估算另两种出行方式的时间。
  // 步行 4.5 km/h、骑行 15 km/h、驾车 30 km/h（城市道路平均），三者互不相同。
  const OSRM_MODE_SPEED_MPS = { walking: 1.25, riding: 4.17, driving: 8.33 };
  function estimateDurationSec(mode, distanceMeters) {
    const speed = OSRM_MODE_SPEED_MPS[mode] || OSRM_MODE_SPEED_MPS.walking;
    const d = Math.max(0, Number(distanceMeters) || 0);
    return Math.max(1, Math.round(d / speed));
  }

  // 旧版免 key 地图（未配置高德 / 高德路线失败）的路线兜底：沿用 OSRM 步行路由（WGS-84 几何）。
  async function osrmRoute(mode, fromWgs, toWgs, signal) {
    const url = 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/' +
      fromWgs.lng + ',' + fromWgs.lat + ';' + toWgs.lng + ',' + toWgs.lat + '?overview=full&geometries=geojson';
    const res = await fetch(url, { signal, credentials: 'omit', redirect: 'error' });
    if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
    const js = await res.json();
    const r = js && js.routes && js.routes[0];
    const coords = r && r.geometry && Array.isArray(r.geometry.coordinates) ? r.geometry.coordinates : null;
    if (!coords || coords.length < 2 || coords.length > 2000 ||
        !coords.every(c => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) &&
          c[0] >= -180 && c[0] <= 180 && c[1] >= -90 && c[1] <= 90) ||
        !Number.isFinite(r.distance) || r.distance < 0 || !Number.isFinite(r.duration) || r.duration < 0) {
      throw new Error('OSRM 路线无效');
    }
    // 步行用 OSRM 返回的时长；骑行 / 驾车按现实时速估算。
    const modeName = normalizeRouteMode(mode);
    const durationSec = modeName === 'walking' ? r.duration : estimateDurationSec(modeName, r.distance);
    return { points: coords.map(c => ({ lat: c[1], lng: c[0] })), distance: r.distance, durationSec };
  }

  // 多段路线：stops = [{lat,lng}, ...]（WGS-84，按顺序）；每段调用一次高德路线（旧版免 key 地图走 OSRM 兜底），拼接几何 + 累加距离 / 时间。
  async function showRoutePath(stops, onUpdate, mode) {
    if (!map || !Array.isArray(stops) || stops.length < 2 || stops.some(s => !global.Geo.isValidCoordinate(s))) return null;
    const routeMode = normalizeRouteMode(mode);
    clearRoute();
    const requestId = routeRequestId;
    const publish = plan => {
      if (requestId !== routeRequestId || typeof onUpdate !== 'function') return;
      try { onUpdate({ distance: Math.round(plan.distance), durationSec: Math.round(plan.durationSec), source: plan.source, pending: plan.source === 'straight', mode: routeMode }); } catch (_) {}
    };
    const directDistance = stops.slice(1).reduce((sum, s, i) => sum + global.Geo.distanceMeters(stops[i], s), 0);
    const fallback = () => ({ points: stops.map(s => ({ lat: s.lat, lng: s.lng })), distance: directDistance, durationSec: directDistance / 1.33, source: 'straight' });
    // 先画直线参考，让点击后立即出现方向动画；联网路线回来后再替换。
    let plan = fallback();
    drawRoute(plan);
    publish(plan);
    let ctl = null, timer = null;
    try {
      ctl = new AbortController();
      routeAbort = ctl;
      timer = setTimeout(() => ctl.abort(), 5000 * Math.max(1, stops.length - 1));
      const useAmap = !!(global.MapAmap && typeof global.MapAmap.requestRoute === 'function' &&
        (typeof global.MapAmap.isConfigured !== 'function' || global.MapAmap.isConfigured()));
      const points = [];
      let distance = 0, durationSec = 0, source = '', usedOsrm = false;
      for (let i = 0; i < stops.length - 1; i++) {
        let leg = null;
        if (useAmap) {
          try { leg = await global.MapAmap.requestRoute(routeMode, stops[i], stops[i + 1], ctl.signal); } catch (_) { leg = null; }
        }
        if (!leg) { leg = await osrmRoute(routeMode, stops[i], stops[i + 1], ctl.signal); usedOsrm = true; }
        if (requestId !== routeRequestId) return null;
        if (!leg || !Array.isArray(leg.points) || leg.points.length < 2) throw new Error('路线段缺失');
        leg.points.forEach((pt, k) => { if (i > 0 && k === 0) return; points.push(pt); });
        distance += Number(leg.distance) || 0;
        durationSec += Number(leg.durationSec) || 0;
      }
      source = (usedOsrm ? 'osrm-' : 'amap-') + routeMode;
      clearTimeout(timer);
      if (requestId !== routeRequestId) return null;
      if (points.length >= 2) {
        plan = { points, distance, durationSec, source };
        clearRouteVisuals();
        drawRoute(plan);
        publish(plan);
      }
    } catch (_) { /* 路线服务不可用，保留已显示的直线参考 */ }
    finally { clearTimeout(timer); if (routeAbort === ctl) routeAbort = null; }
    return requestId === routeRequestId ? { distance: Math.round(plan.distance), durationSec: Math.round(plan.durationSec), source: plan.source } : null;
  }

  function showRoute(fromWgs, toWgs, onUpdate, mode) {
    return showRoutePath([fromWgs, toWgs], onUpdate, mode);
  }

  function clearRouteVisuals() {
    if (routeRaf) { cancelAnimationFrame(routeRaf); routeRaf = 0; }
    if (routeGroup && map) { map.removeLayer(routeGroup); routeGroup = null; }
    routeDot = null;
    if (global.MapAmap && global.MapAmap.isReady()) global.MapAmap.clearRoute();
  }

  function drawRoute(plan) {
    if (!plan || !Array.isArray(plan.points) || plan.points.length < 2) return;
    if (amapOn()) {
      global.MapAmap.drawRoute({ points: plan.points, distance: plan.distance, durationSec: plan.durationSec });
      return { distance: Math.round(plan.distance), durationSec: Math.round(plan.durationSec), source: plan.source };
    }
    if (!map) return;
    const latlngs = plan.points.map(pt => { const d = toDisplay(pt.lat, pt.lng); return [d.lat, d.lng]; });
    clearRouteVisuals();
    if (!map.getPane('routePane')) { map.createPane('routePane'); map.getPane('routePane').style.zIndex = 450; map.getPane('routePane').style.pointerEvents = 'none'; }
    // 路线颜色随主题 token 走：每次绘制时读当前 CSS 变量，浅色/深色都清晰。
    const rootStyle = getComputedStyle(document.documentElement);
    const routeInk = rootStyle.getPropertyValue('--route-ink').trim();
    const routePulse = rootStyle.getPropertyValue('--route-pulse').trim();
    routeGroup = L.layerGroup().addTo(map);
    L.polyline(latlngs, { pane: 'routePane', color: routeInk, weight: 11, opacity: 0.95, interactive: false, lineJoin: 'round' }).addTo(routeGroup);
    L.polyline(latlngs, { pane: 'routePane', className: 'route-dash', color: routePulse, weight: 5, opacity: 1,
      dashArray: '1 14', lineCap: 'round', interactive: false }).addTo(routeGroup);
    routeDot = L.marker(latlngs[0], {
      pane: 'markerPane', icon: L.divIcon({ className: 'route-pulse-wrap', html: '<span class="route-pulse"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      interactive: false, keyboard: false, zIndexOffset: 1200
    }).addTo(routeGroup);

    // 沿折线按弧长匀速循环移动脉冲点
    const pts = latlngs.map(ll => L.latLng(ll[0], ll[1]));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i - 1].distanceTo(pts[i]));
    const total = cum[cum.length - 1];
    const loopMs = 4200, start = performance.now();
    const step = now => {
      const t = ((now - start) % loopMs) / loopMs, target = t * total;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid; }
      const i = Math.max(1, lo), seg = cum[i] - cum[i - 1] || 1, f = (target - cum[i - 1]) / seg;
      routeDot.setLatLng([pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f, pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * f]);
      routeRaf = requestAnimationFrame(step);
    };
    routeRaf = requestAnimationFrame(step);
    map.fitBounds(L.latLngBounds(latlngs).pad(0.2), { animate: true });
    return { distance: Math.round(plan.distance), durationSec: Math.round(plan.durationSec), source: plan.source };
  }

  function escapeHtml(s) {
    const AMP = String.fromCharCode(38);
    return String(s).replace(/[&<>"']/g, function (c) {
      switch (c.charCodeAt(0)) {
        case 38: return AMP + '#38;';
        case 60: return AMP + '#60;';
        case 62: return AMP + '#62;';
        case 34: return AMP + '#34;';
        case 39: return AMP + '#39;';
      }
    });
  }

  global.MapView = {
    init, upsertPoint, openPoint, removePoint, clearPoints, highlightPoint,
    setMe, setSim, clearSim, focus, fitPoints, getSimLatLng, setTile, resize,
    showRoute, showRoutePath, osrmRoute, estimateDurationSec, clearRoute, setMode, getMode, isOtherworldActive, otherworldStyle,
    setOtherworldNpcs, clearOtherworldNpcs, OTHERWORLD_ATTRIBUTION,
    otherworldDistrictFeatures, otherworldDistrictTier,
    otherworldTerritoryName, setOtherworldTerritory, clearOtherworldTerritory, setCurrentDistrict,
    ROUTE_MODES, ROUTE_LABELS, normalizeRouteMode,
    isAmapReady: () => amapReady
  };
})(window);